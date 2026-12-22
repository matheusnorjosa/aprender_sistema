"""
PR16: Views de Autocomplete/Lookup para frontend

Endpoints:
- /api/lookup/municipios/?q=...
- /api/lookup/projetos/?q=...
- /api/lookup/tipos-evento/?q=...
- /api/lookup/usuarios/?q=...

Retorna: [{id, label, kind, alias?}]
"""

# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportMissingParameterType=false, reportAttributeAccessIssue=false, reportReturnType=false, reportArgumentType=false, reportUntypedBaseClass=false, reportMissingTypeArgument=false, reportOptionalMemberAccess=false, reportCallIssue=false, reportUntypedFunctionDecorator=false, reportMissingTypeStubs=false

from __future__ import annotations

import re
import unicodedata
from itertools import islice
from typing import Any

from django.db.models import Q, QuerySet
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.auth_normalize import normalize_login_identifier
from apps.core.permissions import HasPerm
from apps.core.pii import busca_por_nome
from apps.core.rbac.helpers import filtrar_formadores_avaliaveis, user_has_any_perm
from apps.core.services.compra_elegibilidade import (
    isento_da_regra_da_compra,
    municipios_com_marca_sem_compra,
    municipios_liberados,
    projeto_em_espera,
    projetos_liberados,
)
from apps.core.services.evento_de_formacao import eh_tipo_de_formacao
from apps.core.services.evento_sem_projeto import tipo_exige_projeto
from apps.core.services.normalize import norm_text
from apps.core.services.solicitacao_projetos import combos_entre, eh_combinado_antigo, parceiros_de_combo
from apps.core.services.solicitacao_scope import (
    scope_projetos_por_gerencia,
    scope_usuarios_por_gerencia,
    user_is_solicitacao_global,
)

from .models import EquipeGerencia, Municipio, Projeto, TipoEvento, Usuario

# PR 8 das permissões: o filtro `role` do picker é o papel vigente (gerência ativa), não o grupo.
# Nome aceito (sem caixa) → papel de `EquipeGerencia`. Nome fora daqui não casa ninguém.
_PAPEL_DO_ROLE: dict[str, str] = {
    "formador": "FORMADOR",
    "coordenador": "COORDENADOR",
    "apoio de coordenação": "APOIO",
    "gerente": "GERENTE",
}


def _chave_de_busca(texto: str) -> str:
    """O texto sem caixa nem acento, só letras e números, um espaço entre as palavras.

    "São Lourenço - MG", "São Lourenço-MG" e "SAO LOURENCO MG" dão "sao lourenco mg". O `icontains` do PostgreSQL não
    ignora acento e a extensão `unaccent` não está instalada: a busca dos lookups casa em Python, com esta chave nos dois lados.
    Todo caractere que não é letra nem número separa as palavras, inclusive os que não são ASCII (meia-risca, travessão,
    hífen não separável, apóstrofo tipográfico): por isso a chave não passa pelo `norm_text`, que os descartaria e juntaria
    "Lourenço–MG" em "lourencomg". Só as marcas de acento saem (NFKD), então o texto composto e o decomposto dão a mesma chave.
    """
    sem_marcas = "".join(c for c in unicodedata.normalize("NFKD", texto) if not unicodedata.combining(c))
    return " ".join(re.findall(r"[a-z0-9]+", sem_marcas.lower()))


def _casa(busca: str, *textos: str) -> bool:
    """`busca` (já passada por `_chave_de_busca`) está em algum dos textos. Busca sem letra nem número não casa ninguém."""
    return bool(busca) and any(busca in _chave_de_busca(texto) for texto in textos)


def _projeto_do_parametro(valor: str) -> Projeto | None:
    """`projeto_id` da query (P9-5: o seletor de pessoas do evento é o da gerência do projeto). Inválido → None."""
    try:
        projeto_id = int(valor)
    except ValueError:
        return None
    return Projeto.objects.filter(pk=projeto_id).first()


# Quantos projetos o lookup devolve com `incluir_inativos`: o catálogo todo, e não os 200 primeiros (o teto de sempre vale
# sem o parâmetro). O cadastro inteiro, ativo ou não, tem centenas de projetos.
_TETO_DE_PROJETOS = 200
_TETO_DE_PROJETOS_COM_INATIVOS = 1000


def _pede_inativos(request: Request) -> bool:
    """`incluir_inativos=true`: o projeto inativo e a pessoa desligada também vêm (tela "Todos os Eventos", 22/12/2026).

    Só vale para quem administra cadastros (`manage_admin_registries`, o DAT) e para o superusuário; para os demais é
    ignorado, sem erro e sem mudar a resposta. Mesma regra que já deixa o DAT achar a conta pelo CPF exato.
    """
    pedido = request.GET.get("incluir_inativos", "false").lower() in {"1", "true", "t", "yes", "y"}
    user = request.user
    return pedido and bool(user.is_superuser or user_has_any_perm(user, "manage_admin_registries"))


def dedup_by_id(items):
    """Remove duplicatas mantendo primeiro elemento por ID"""
    seen = set()
    result = []
    for item in items:
        if item["id"] not in seen:
            seen.add(item["id"])
            result.append(item)
    return result


class MunicipioLookup(APIView):
    """
    GET /api/lookup/municipios/?q=fortaleza

    `q` casa o nome e a UF juntos, sem caixa nem acento ("são lourenço - mg" acha São Lourenço-MG), antes do teto de 50.

    Query params adicionais:
    - com_compra=true|false: só municípios com alguma compra válida (regra única em
      `services/compra_elegibilidade`)
    - projeto_id=<id>: só municípios liberados para o projeto (mesmo projeto, coleção ou, se o
      projeto é nome geral, gerência); projeto inexistente devolve lista vazia
    - marcar_sem_compra=true (com projeto_id; Nova Solicitação e edição): em vez de filtrar, devolve
      também os municípios sem compra para o projeto, com compra primeiro, e cada item leva
      `sem_compra` (o evento ali vai para aprovação; pedido do dono, 03/11/2026) e `projeto_em_espera`
      (o projeto não tem compra em município nenhum: a criação e a edição o recusam)
    - municipio_id=<id>: só esse município (a edição reconfere a marca do par ao trocar o projeto)
    - projeto_2_id=<id> e projeto_3_id=<id> (com projeto_id): evento de até três projetos (#2036, VIR-17). O
      filtro pede compra que libere todos; com `marcar_sem_compra`, `sem_compra` e `projeto_em_espera` valem se
      valem para qualquer um deles. Projeto inexistente devolve lista vazia

    Os filtros de compra não valem para quem é isento da regra (superuser ou a capacidade); com
    `marcar_sem_compra`, o isento recebe `sem_compra: false` em tudo (ele cria sem aprovação).

    Retorna: [{id, label, kind: "municipio", sem_compra?}]
    """

    permission_classes = [IsAuthenticated]

    def get(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        q = request.GET.get("q", "").strip()
        com_compra = request.GET.get("com_compra", "false").lower() in {"1", "true", "t", "yes", "y"}
        include_hubs = request.GET.get("include_hubs", "false").lower() in {"1", "true", "t", "yes", "y"}
        projeto_id_raw = request.GET.get("projeto_id", "").strip()
        marcar_sem_compra = request.GET.get("marcar_sem_compra", "false").lower() in {"1", "true", "t", "yes", "y"}

        projeto_id: int | None = None
        try:
            if projeto_id_raw:
                projeto_id = int(projeto_id_raw)
        except ValueError:
            projeto_id = None
        # O 2º e o 3º projeto do evento (#2036, VIR-17): vaga vazia é None; id inválido devolve lista vazia.
        outros: list[Projeto] = []
        outro_invalido = False
        for chave in ("projeto_2_id", "projeto_3_id"):
            bruto = request.GET.get(chave, "").strip()
            outro = _projeto_do_parametro(bruto) if bruto else None
            outro_invalido = outro_invalido or (bool(bruto) and outro is None)
            if outro is not None:
                outros.append(outro)

        qs: QuerySet[Municipio] = Municipio.objects.filter(ativo=True)
        # Hubs de viagem têm UF vazia (origem/destino de deslocamento, não local de evento). Fora do
        # dropdown de solicitação por padrão; `include_hubs=true` reexpõe (fluxo de deslocamento).
        if not include_hubs:
            qs = qs.exclude(uf="")
        # Reconferir um município (o do evento gravado pode estar inativo ou ser hub): ele vem com a
        # marca mesmo fora da lista normal, porque o servidor confere o par do mesmo jeito no salvar.
        municipio_id_raw = request.GET.get("municipio_id", "").strip()
        if municipio_id_raw:
            qs = Municipio.objects.filter(pk=int(municipio_id_raw)) if municipio_id_raw.isdecimal() else qs.none()
        ordem: tuple[str, ...] = ("nome",)
        em_espera = False  # o projeto não recebe evento (sem compra em município nenhum): a tela avisa
        if marcar_sem_compra and projeto_id is not None:
            projeto = Projeto.objects.filter(pk=projeto_id).first()
            if projeto is None or outro_invalido:
                qs = qs.none()
            elif not isento_da_regra_da_compra(request.user):
                # Com compra primeiro: o teto da lista sem busca não esconde o município com compra.
                qs = municipios_com_marca_sem_compra(qs, projeto, *outros)
                ordem = ("sem_compra", "nome")
                em_espera = any(projeto_em_espera(p) for p in (projeto, *outros))
        elif (com_compra or projeto_id is not None) and not isento_da_regra_da_compra(request.user):
            if projeto_id is None:
                qs = municipios_liberados(qs, None)
            else:
                projeto = Projeto.objects.filter(pk=projeto_id).first()
                qs = municipios_liberados(qs, projeto) if projeto is not None and not outro_invalido else qs.none()
                for outro in outros:
                    qs = municipios_liberados(qs, outro)

        if not q:
            # Retornar municípios (max 100)
            qs = qs.order_by(*ordem)[:100]
        else:
            # Nome e UF juntos ("São Lourenço MG"), sem caixa nem acento, ANTES do teto de 50: casa em Python sobre os
            # candidatos, na ordem de sempre, e uma consulta a mais traz os escolhidos (com a marca `sem_compra`).
            busca = _chave_de_busca(q)
            linhas = qs.order_by(*ordem).values_list("pk", "nome", "uf")
            achados = list(islice((pk for pk, nome, uf in linhas if _casa(busca, f"{nome} {uf}")), 50))
            qs = qs.filter(pk__in=achados).order_by(*ordem)

        results = []
        for mun in qs:
            # Sem traço sobrando quando a UF é vazia (hub de viagem): "Fortaleza", não "Fortaleza-".
            label = f"{mun.nome}-{mun.uf}" if mun.uf else mun.nome
            item: dict[str, Any] = {"id": mun.id, "label": label, "kind": "municipio"}
            if marcar_sem_compra and projeto_id is not None:
                item["sem_compra"] = bool(getattr(mun, "sem_compra", False))
                item["projeto_em_espera"] = em_espera
            results.append(item)

        return Response(dedup_by_id(results))


class ProjetoLookup(APIView):
    """
    GET /api/lookup/projetos/?q=acerta

    `q` casa o nome ou o código (e o rótulo dos combos), sem caixa nem acento.

    Query params adicionais:
    - com_compra=true|false: esconde o projeto "em espera" (sem compra que o libere em município
      nenhum; regra única em `services/compra_elegibilidade`)
    - municipio_id=<id>: só projetos liberados no município informado
    - mesmo_grupo_de=<id>: o 2º campo do evento (#2036; combos do VIR-17 F, decisão do dono de 02/12/2026). Só
      o parceiro do combo do projeto (`parceiros_de_combo`), da mesma gerência e do mesmo fluxo
      (`grupo_de_projetos_invalido`). Projeto sem combo ou sem gerência, inexistente, id inválido ou mais de 1 id
      devolve lista vazia
    - para_criacao=true: o campo Projeto da Nova Solicitação (14/12/2026). Os combos entram, no começo, como
      `{id: "a+b", label: "A + B", kind: "combo", projetos: [item A, item B]}`, só quando os dois projetos
      passam pelos filtros (`combos_entre`); os cadastros antigos de `COMBINADOS_ANTIGOS` saem

    - incluir_inativos=true (tela "Todos os Eventos"): o projeto inativo também vem, com "(inativo)" no rótulo, e o teto
      sobe para `_TETO_DE_PROJETOS_COM_INATIVOS`. Só vale para `manage_admin_registries` e superusuário; para os demais é
      ignorado. A série (`eh_serie`) segue fora, ativa ou não.

    Os filtros de compra não valem para quem é isento da regra (superuser ou a capacidade).

    Retorna: [{id, label, kind: "projeto", fluxo, pergunta_avaliar_formador, responsavel_padrao}]

    Ordem de dicionário (sem caixa nem acento, desempate pelo id), com os combos no começo; o teto de 200 projetos
    vale depois da ordem.

    `pergunta_avaliar_formador` = a gerência do projeto usa a pergunta "Você pretende avaliar o
    formador?" (projeto sem gerência: True). Decisão do dono, 05/10/2026.

    `responsavel_padrao` = deixar o "Coordenador responsável" vazio faz de quem busca a responsável
    pelo evento do projeto (mesma regra de `SolicitacaoViewSet._resolver_coordenador_responsavel`):
    papel COORDENADOR vigente na gerência do projeto; global/privilegiado, em qualquer gerência (PR 9).
    """

    permission_classes = [IsAuthenticated]

    def get(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        q = request.GET.get("q", "").strip()
        com_compra = request.GET.get("com_compra", "false").lower() in {"1", "true", "t", "yes", "y"}
        include_kits = request.GET.get("include_kits", "false").lower() in {"1", "true", "t", "yes", "y"}
        municipio_id_raw = request.GET.get("municipio_id", "").strip()

        municipio_id: int | None = None
        try:
            if municipio_id_raw:
                municipio_id = int(municipio_id_raw)
        except ValueError:
            municipio_id = None

        incluir_inativos = _pede_inativos(request)
        qs: QuerySet[Projeto] = Projeto.objects.select_related("gerencia")
        if not incluir_inativos:
            qs = qs.filter(ativo=True)
        mesmo_grupo_raw = request.GET.get("mesmo_grupo_de", "").strip()
        if mesmo_grupo_raw:
            try:  # um id só: o evento tem no máximo dois projetos
                par = Projeto.objects.filter(pk=int(mesmo_grupo_raw)).first()
            except ValueError:
                par = None
            if par is None or par.gerencia_id is None or not (parceiros := parceiros_de_combo(par)):
                qs = qs.none()
            else:
                # O nome do combo compara sem caixa nem acento: o filtro fino é em Python, na gerência do projeto.
                qs = qs.filter(gerencia_id=par.gerencia_id, fluxo=par.fluxo).exclude(pk=par.pk)
                qs = qs.filter(pk__in=[pk for pk, nome in qs.values_list("pk", "nome") if norm_text(nome) in parceiros])
        if (com_compra or municipio_id is not None) and not isento_da_regra_da_compra(request.user):
            qs = projetos_liberados(qs, municipio_id)
        # Os EVENTOS usam o nome-família (ex.: "A COR DA GENTE"); as séries ("A COR DA GENTE 3") são
        # os kits das coleções e NÃO entram no dropdown de solicitação por padrão (decisão do dono).
        # Quem diz o que é série é a marca `Projeto.eh_serie` (editável na tela Projetos), não o
        # nome. `include_kits=true` reexpõe.
        if not include_kits:
            qs = qs.exclude(eh_serie=True)
        # PR 9: só projetos das gerências onde a pessoa tem papel G/C/A vigente (projeto sem
        # gerência nunca entra). Global/privilegiado isento.
        qs = scope_projetos_por_gerencia(qs, request.user)
        qs = qs.distinct()

        busca = _chave_de_busca(q)
        combos: list[tuple[Projeto, Projeto]] = []
        if request.GET.get("para_criacao", "false").lower() in {"1", "true", "t", "yes", "y"}:
            # Antes da busca `q` e do teto: o combo só existe quando os dois passaram pelos filtros acima.
            qs = qs.exclude(pk__in=[pk for pk, nome in qs.values_list("pk", "nome") if eh_combinado_antigo(nome)])
            combos = combos_entre(qs)
            if q:
                combos = [(a, b) for a, b in combos if _casa(busca, f"{a.nome} + {b.nome}")]

        # A busca `q` filtra ao digitar (nome ou código, sem caixa nem acento). Ordem e teto de 200 ficam abaixo, em
        # Python: com os kits fora, o catálogo de projetos-evento cabe na lista, e o banco não ordena como o dicionário.
        projetos = [proj for proj in qs if _casa(busca, proj.nome, proj.codigo)] if q else list(qs)

        coordena = EquipeGerencia.gerencias_com_papel(request.user, {"COORDENADOR"})
        coordena_em_qualquer = bool(coordena) and user_is_solicitacao_global(request.user)

        def item(proj: Projeto) -> dict[str, Any]:
            # Label = nome puro. O `codigo` do catálogo é um slug do próprio nome (Á/ç/ê→"_"), então
            # "A_COR_DA_GENTE - A COR DA GENTE" era ruído redundante — não desambigua nada.
            return {
                "id": proj.id,
                "label": proj.nome if proj.ativo else f"{proj.nome} (inativo)",
                "kind": "projeto",
                "fluxo": proj.fluxo,
                "pergunta_avaliar_formador": proj.gerencia is None or proj.gerencia.pergunta_avaliar_formador,
                "responsavel_padrao": coordena_em_qualquer or proj.gerencia_id in coordena,
            }

        # Combos no começo: são poucos e ficam à vista ao abrir a lista. Combos e projetos em ordem de dicionário (sem
        # caixa nem acento), desempate pelo id; o do combo é texto, então desempata pelos pks. Só os projetos têm teto,
        # e ele vale depois da ordem.
        # ponytail: os projetos ativos são carregados inteiros antes do corte (o catálogo tem centenas). Com milhares,
        # a ordenação teria de ir para o banco (a collation dele ignora o espaço, então não serve direto).
        results: list[dict[str, Any]] = [
            {"id": f"{a.pk}+{b.pk}", "label": f"{a.nome} + {b.nome}", "kind": "combo", "projetos": [item(a), item(b)]}
            for a, b in sorted(
                combos, key=lambda par: (norm_text(f"{par[0].nome} + {par[1].nome}"), par[0].pk, par[1].pk)
            )
        ]
        teto = _TETO_DE_PROJETOS_COM_INATIVOS if incluir_inativos else _TETO_DE_PROJETOS
        results += [item(proj) for proj in sorted(projetos, key=lambda p: (norm_text(p.nome), p.pk))[:teto]]

        return Response(dedup_by_id(results))


class TipoEventoLookup(APIView):
    """
    GET /api/lookup/tipos-evento/?q=formacao
    Retorna: [{id, label, kind: "tipo_evento", de_formacao, exige_projeto}]

    `de_formacao` (CON-09) = o tipo é de formação (`evento_de_formacao`): a Nova Solicitação e a edição
    exigem o Nº da formação com ele.

    `exige_projeto` (eventos sem projeto, 17/12/2026) = o evento deste tipo leva projeto. Falso: a tela esconde o
    projeto, o Nº da formação, o responsável e os formadores, e pede o setor. O tipo de formação leva sempre.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        q = request.GET.get("q", "").strip()

        tipos = TipoEvento.objects.order_by("nome")
        if q:  # sem caixa nem acento, antes do teto de 50 (são poucos tipos)
            busca = _chave_de_busca(q)
            tipos = [tipo for tipo in tipos if _casa(busca, tipo.nome)]

        results = []
        for tipo in tipos[:50]:
            results.append(
                {
                    "id": tipo.id,
                    "label": tipo.nome,
                    "kind": "tipo_evento",
                    "de_formacao": eh_tipo_de_formacao(tipo.nome),
                    "exige_projeto": tipo_exige_projeto(tipo),
                }
            )

        return Response(dedup_by_id(results))


class UsuarioLookup(APIView):
    """
    GET /api/lookup/usuarios/?q=maria&role=formador&projeto_id=12
    Retorna: [{id, label, kind: "usuario", avaliavel}], em ordem de dicionário (sem caixa nem acento, desempate pelo
    id); o teto (300 sem busca, 50 com busca) vale depois da ordem.

    `projeto_id` (PR 9, P9-5): só pessoas da gerência do projeto do evento. Sem ele, as das gerências
    onde quem busca tem papel G/C/A (`scope_usuarios_por_gerencia`).

    `role` aceita vários papéis separados por vírgula (`Formador,Coordenador,Gerente`): a lista de
    formadores da Nova Solicitação oferece também os coordenadores do setor (decisão do dono,
    05/10/2026: coordenador que atua no evento entra como formador) e os gerentes (11/11/2026). `avaliavel` = função
    Formador sem a função Coordenador (`filtrar_formadores_avaliaveis`).

    `incluir_inativos=true` (tela "Todos os Eventos", 22/12/2026): a pessoa desligada (`is_active=False`) também vem, com
    "(desligado)" no rótulo, para o evento antigo ser achável. Só vale para `manage_admin_registries` e superusuário; para os
    demais é ignorado, sem erro. O item segue sendo só id, rótulo, kind e avaliável: nunca CPF, e-mail nem telefone.

    PR 5 hardening RBAC (2026-04-30):
    - Capability gate: somente perfis com motivo legítimo (criar
      solicitação OU administrar cadastros) listam usuários.
    - Não usa hardcode de grupos.

    SEC-ENUM-01: email permanece fora do payload (anti-enumeração).
    SEC-ENUM-02 / S5 (auditoria 14/10, C6): o login é o CPF desde 29/09, então a busca
    é por nome para todos (e pelo e-mail só se o termo não tem dígito: acha "Conceição" por
    "conceicao" sem testar pedaço de CPF). Quem administra cadastros (`manage_admin_registries`) ou o
    superusuário acha também pelo CPF (cru ou formatado) ou pelo e-mail, mas só com o valor
    EXATO: pedaço de CPF ou de e-mail com dígito não casa ninguém (senão o lookup vira oráculo de CPF).

    Consumidores legítimos confirmados (auditoria 2026-04-30):
    - `NewSolicitacaoWizard` (Coord/Apoio/Gerente cria) →
      `create_solicitation`
    - `EditSolicitacaoPage` (owner ou privileged edita) →
      `create_solicitation`
    - DAT admin (admin geral / suporte) → `manage_admin_registries`

    Aprovações, Controle/Operação e dashboards executivos não consomem
    este endpoint, portanto as capacidades de aprovação e
    `operate_preagenda` ficam fora do gate.
    """

    permission_classes = [HasPerm("create_solicitation") | HasPerm("manage_admin_registries")]

    def get(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        q = request.GET.get("q", "").strip()
        role = request.GET.get("role", "").strip()

        # Começar com queryset base
        incluir_inativos = _pede_inativos(request)
        qs: QuerySet[Usuario] = Usuario.objects.all() if incluir_inativos else Usuario.objects.filter(is_active=True)

        # Aplicar filtro de busca: nome para todos (e e-mail se o termo não tem dígito); CPF/e-mail
        # exatos só para quem administra contas.
        if q:
            busca = busca_por_nome(q)
            if request.user.is_superuser or user_has_any_perm(request.user, "manage_admin_registries"):
                busca |= Q(username=normalize_login_identifier(q)) | Q(email__iexact=q)
            qs = qs.filter(busca)

        # Filtrar por papel vigente ANTES do slice (vários papéis separados por vírgula = OU)
        roles = [p.strip().lower() for p in role.split(",") if p.strip()]
        papeis: frozenset[str] = frozenset()
        if roles:
            papeis = frozenset(_PAPEL_DO_ROLE[r] for r in roles if r in _PAPEL_DO_ROLE)
            vigentes = EquipeGerencia.vigentes_em().filter(papel__in=papeis, gerencia__ativo=True)
            qs = qs.filter(id__in=vigentes.values("usuario_id"))

        # PR 9: só pessoas das gerências onde quem busca tem papel G/C/A vigente; com `projeto_id`,
        # só da gerência do projeto (P9-5), e o papel pedido tem que ser NESSA gerência (o mesmo
        # papel na mesma gerência que o write-path exige do responsável). O seletor da Nova
        # Solicitação consome este lookup → FE já filtrado, sem 400. Global/privilegiado
        # (superuser, Superintendência, Controle, DAT) isento.
        qs = scope_usuarios_por_gerencia(
            qs, request.user, _projeto_do_parametro(request.GET.get("projeto_id", "")), papeis
        )

        # Ordem de dicionário (sem caixa nem acento), desempate pelo id; o teto vale depois da ordem.
        # ponytail: a lista é carregada inteira antes do corte; o teto só apara a resposta. Com centenas de pessoas é
        # ok; com milhares, ordenar no banco (a collation dele ignora o espaço, então não serve direto).
        usuarios = sorted(qs, key=lambda u: (norm_text(str(u)), u.pk))[: 50 if q else 300]
        avaliaveis = set(
            filtrar_formadores_avaliaveis(Usuario.objects.filter(id__in=[u.id for u in usuarios])).values_list(
                "id", flat=True
            )
        )

        results = []
        for user in usuarios:
            label = str(user)  # nome, ou "Usuario #id": nunca o login (CPF)
            if not user.is_active:
                label = f"{label} (desligado)"
            results.append(
                {
                    "id": user.id,
                    "label": label,
                    "kind": "usuario",
                    "avaliavel": user.id in avaliaveis,
                }
            )

        return Response(dedup_by_id(results))
