"""
"Carregar de um evento que já aconteceu" (Nova Solicitação, decisões de 17/12/2026): a consulta de leitura.

Dado um município e o projeto da tela, devolve os eventos aprovados e já realizados que a pessoa pode repetir,
do mais novo para o mais antigo, com o necessário para preencher o formulário: tipo, segmento, online e as pessoas
(o local vem só para a pessoa reconhecer o evento: a tela não o carrega). O resto do evento (data, hora, Nº da
formação, Google, avaliação, observações) não sai daqui.

Escopo próprio, fora do `scope_solicitacoes` (que é o da lista e não filtra por município):
- só o projeto em que a pessoa PODE CRIAR (`projeto_fora_da_gerencia` e `projeto_fora_do_alcance_da_restrita`,
  as mesmas regras do salvar); fora disso a lista vem vazia, sem erro, para a resposta não dizer o que existe;
- o projeto casa em qualquer das vagas do evento (`q_tem_projeto`); o combo aparece na lista dos dois projetos;
- sem o cancelado na agenda; o `historico_marcado` entra com a marca.

O Nº da formação seguinte (`proximo_numero_por_tipo`) NÃO sai da lista: conta também o evento pendente e o que ainda vai
acontecer, porque quem agenda o 4º, o 5º e o 6º de uma vez não pode ouvir "4" de novo. É o maior número (pelo
`numero_da_formacao`) de cada tipo, neste município e projeto, mais um; só o número sai.

As pessoas seguem o que o SALVAR aceita (`_create_participants`), para a tela não levar a um 400 nem a um descarte
em silêncio: formador ativo e da gerência do projeto (`participantes_fora_da_gerencia`); coordenador ativo, com o
papel COORDENADOR vigente. Quem fica de fora vem com o motivo e o nome de exibição (decisão de 17/12/2026: quem monta
o evento precisa saber quem substituir): o nome da conta ou, sem nome cadastrado, "Usuario #id" (o id é aceito); do
convidado sem conta, o nome livre (`guest_nome`). Nunca o login, o CPF nem o e-mail.

Quem pode ver os nomes: quem pode CRIAR no projeto (acima), de qualquer evento aprovado e realizado dele naquele município,
seja de quem for. Não é o escopo da lista de solicitações (`scope_solicitacoes`): nada aqui confere se a
pessoa veria aquele evento na lista.

O coordenador responsável é `coordenador` ou, sem ele, quem criou; se ele não puder voltar, nenhum outro coordenador sobe
para o lugar dele. O motivo de um coordenador que não volta: `inativo`; `nao_e_coordenador` (ativo e com vínculo vigente
em algum setor, mas sem o papel COORDENADOR que o salvar pede: Gerente, Apoio, DAT); `fora_do_setor` (ativo e sem vínculo
vigente em lugar nenhum). Convidado sem cadastro (só e-mail ou nome) não volta: a tela não cria convidado.
"""

# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportMissingTypeArgument=false, reportAttributeAccessIssue=false

from __future__ import annotations

from typing import Any

from django.db.models import Prefetch, QuerySet
from django.utils import timezone

from apps.core.models import EquipeGerencia, Participation, Projeto, Solicitacao, Usuario
from apps.core.pii import redact_cpf
from apps.core.rbac.helpers import filtrar_formadores_avaliaveis
from apps.core.services.evento_de_formacao import eh_tipo_de_formacao, numero_da_formacao
from apps.core.services.solicitacao_projetos import projetos_do_evento, q_tem_projeto
from apps.core.services.solicitacao_scope import (
    participantes_fora_da_gerencia,
    projeto_fora_da_gerencia,
    projeto_fora_do_alcance_da_restrita,
)

# Quantos eventos a lista traz (os mais recentes). Um projeto num município faz poucas formações por ano.
LIMITE = 30

MOTIVO_INATIVO = "inativo"
MOTIVO_FORA_DO_SETOR = "fora_do_setor"
MOTIVO_NAO_E_COORDENADOR = "nao_e_coordenador"
MOTIVO_CONVIDADO = "convidado"
MOTIVO_SEM_RESPONSAVEL = "sem_responsavel"


def _pode_criar_em(user: Any, projeto: Projeto) -> bool:
    return not (projeto_fora_da_gerencia(user, projeto) or projeto_fora_do_alcance_da_restrita(user, projeto))


def _responsavel(s: Solicitacao) -> Usuario:
    """O coordenador responsável: o gravado ou, sem ele, quem criou (a regra do servidor, como no editar)."""
    return s.coordenador or s.usuario


def eventos_anteriores(
    user: Any, *, municipio_id: int, projeto_id: int, projeto_2_id: int | None = None
) -> dict[str, Any]:
    """`{"eventos": [...], "tem_mais": bool, "proximo_numero_por_tipo": {tipo_id: "n"}}`; ver o módulo para a regra."""
    achados = {p.id: p for p in Projeto.objects.filter(pk__in={projeto_id, projeto_2_id} - {None})}
    principal = achados.get(projeto_id)
    if principal is None or not _pode_criar_em(user, principal):
        return {"eventos": [], "tem_mais": False, "proximo_numero_por_tipo": {}}
    # O 2º projeto (a outra metade do combo) só conta se a pessoa também puder criar nele.
    outro = achados.get(projeto_2_id) if projeto_2_id else None
    ids = [principal.id] + ([outro.id] if outro is not None and _pode_criar_em(user, outro) else [])

    participacoes = (
        Participation.objects.filter(role__in=("FORMADOR", "COORD_ACOMPANHA")).select_related("usuario").order_by("id")
    )
    do_par = Solicitacao.objects.filter(q_tem_projeto(pk__in=ids), municipio_id=municipio_id, cancelado_na_agenda=False)
    achados_eventos = list(
        do_par.filter(status=Solicitacao.Status.APROVADO, fim__lt=timezone.now())
        .select_related("tipo_evento", "projeto", "projeto_2", "projeto_3", "coordenador", "usuario")
        .prefetch_related(Prefetch("participations", queryset=participacoes))
        .order_by("-inicio", "-id")[: LIMITE + 1]
    )
    eventos = achados_eventos[:LIMITE]
    pessoas = _pessoas_que_voltam(user, principal, eventos)
    return {
        "eventos": [_evento(s, pessoas) for s in eventos],
        "tem_mais": len(achados_eventos) > LIMITE,
        "proximo_numero_por_tipo": _proximo_numero_por_tipo(do_par),
    }


def _proximo_numero_por_tipo(do_par: QuerySet[Solicitacao]) -> dict[str, str]:
    """`{tipo_evento_id: "n"}`: o maior Nº da formação de cada tipo, entre o aprovado e o pendente de qualquer data
    (o reprovado não segura o número), mais um. Sem sugestão quando o número passaria de 999."""
    maiores: dict[int, int] = {}
    pedidos = do_par.filter(status__in=(Solicitacao.Status.APROVADO, Solicitacao.Status.PENDENTE))
    for tipo_id, encontro in pedidos.values_list("tipo_evento_id", "encontro"):
        numero = numero_da_formacao(encontro)
        if numero is not None:
            maiores[tipo_id] = max(maiores.get(tipo_id, 0), int(numero))
    return {str(tipo_id): str(maior + 1) for tipo_id, maior in maiores.items() if maior < 999}


class _Pessoas:
    """Quem pode voltar como formador e como coordenador, quem é avaliável e quem tem vínculo vigente em algum setor
    (uma conta por pessoa, por consulta)."""

    def __init__(
        self, formadores: set[int], coordenadores: set[int], avaliaveis: set[int], com_vinculo: set[int]
    ) -> None:
        self.formadores = formadores
        self.coordenadores = coordenadores
        self.avaliaveis = avaliaveis
        self.com_vinculo = com_vinculo


def _pessoas_que_voltam(user: Any, projeto: Projeto, eventos: list[Solicitacao]) -> _Pessoas:
    todas: dict[int, Usuario] = {}
    for s in eventos:
        todas[_responsavel(s).id] = _responsavel(s)
        for p in s.participations.all():
            if p.usuario is not None:
                todas[p.usuario.id] = p.usuario
    ativas = [u for u in todas.values() if u.is_active]
    ids = {u.id for u in ativas}
    fora_como_formador = {u.id for u in participantes_fora_da_gerencia(user, projeto, ativas)}
    fora_como_coordenador = {
        u.id for u in participantes_fora_da_gerencia(user, projeto, ativas, papeis=frozenset({"COORDENADOR"}))
    }
    vinculos = list(
        EquipeGerencia.vigentes_em().filter(gerencia__ativo=True, usuario_id__in=ids).values_list("usuario_id", "papel")
    )
    coordenam = {usuario_id for usuario_id, papel in vinculos if papel == "COORDENADOR"}
    formadores = ids - fora_como_formador
    avaliaveis = set(
        filtrar_formadores_avaliaveis(Usuario.objects.filter(id__in=formadores)).values_list("id", flat=True)
    )
    return _Pessoas(formadores, (ids - fora_como_coordenador) & coordenam, avaliaveis, {u for u, _ in vinculos})


def _nome(u: Usuario) -> str:
    return str(u)  # nome, ou "Usuario #id": nunca o login (CPF)


def _nome_do_convidado(p: Participation) -> str:
    """O nome livre de quem foi convidado sem conta; vazio se não há, ou se o "nome" é um e-mail. CPF no texto sai."""
    nome = (p.guest_nome or "").strip()
    return "" if "@" in nome else redact_cpf(nome)


def _motivo(u: Usuario | None, papel: str, pessoas: _Pessoas) -> str:
    if u is None:
        return MOTIVO_CONVIDADO
    if not u.is_active:
        return MOTIVO_INATIVO
    if papel == "coordenador" and u.id in pessoas.com_vinculo:
        return MOTIVO_NAO_E_COORDENADOR  # está em algum setor, mas não é coordenador: não "saiu do setor"
    return MOTIVO_FORA_DO_SETOR


def _de_fora(
    papel: str, pessoas: _Pessoas, u: Usuario | None, convidado: str = "", motivo: str | None = None
) -> dict[str, str]:
    """Quem não volta: o papel, o motivo e o nome de exibição (o da conta ou, sem conta, o nome livre do convidado).
    Nunca o login, o CPF nem o e-mail."""
    item = {"papel": papel, "motivo": motivo or _motivo(u, papel, pessoas)}
    nome = _nome(u) if u is not None else convidado
    if nome:
        item["nome"] = nome
    return item


def _evento(s: Solicitacao, pessoas: _Pessoas) -> dict[str, Any]:
    fora: list[dict[str, str]] = []
    formadores: list[dict[str, Any]] = []
    extras: list[Participation] = []
    for p in s.participations.all():
        if p.role == "COORD_ACOMPANHA":
            extras.append(p)
        elif p.usuario is not None and p.usuario.id in pessoas.formadores:
            formadores.append(
                {"id": p.usuario.id, "nome": _nome(p.usuario), "avaliavel": p.usuario.id in pessoas.avaliaveis}
            )
        else:
            fora.append(_de_fora("formador", pessoas, p.usuario, _nome_do_convidado(p)))
    quantidade_formadores = len(formadores) + len(fora)

    responsavel = _responsavel(s)
    # O responsável repetido entre os demais não conta duas vezes (o salvar o recusa).
    demais = [p for p in extras if p.usuario is None or p.usuario.id != responsavel.id]
    coordenadores: list[dict[str, Any]] = []
    if responsavel.id in pessoas.coordenadores:
        coordenadores.append({"id": responsavel.id, "nome": _nome(responsavel)})
        for p in demais:
            if p.usuario is not None and p.usuario.id in pessoas.coordenadores:
                coordenadores.append({"id": p.usuario.id, "nome": _nome(p.usuario)})
            else:
                fora.append(_de_fora("coordenador", pessoas, p.usuario, _nome_do_convidado(p)))
    else:
        fora.append(_de_fora("coordenador", pessoas, responsavel))
        fora.extend(
            _de_fora("coordenador", pessoas, p.usuario, _nome_do_convidado(p), MOTIVO_SEM_RESPONSAVEL) for p in demais
        )

    return {
        "id": s.id,
        "inicio": s.inicio.isoformat(),
        "encontro": s.encontro,
        "tipo_evento": {
            "id": s.tipo_evento_id,
            "nome": s.tipo_evento.nome,
            "de_formacao": eh_tipo_de_formacao(s.tipo_evento.nome),
        },
        "segmento": s.segmento or "",
        "local": s.local,
        "is_online": s.is_online,
        "projetos": [{"id": p.id, "nome": p.nome} for p in projetos_do_evento(s)],
        "historico": s.historico_marcado,
        "formadores": formadores,
        "coordenadores": coordenadores,
        "quantidade_formadores": quantidade_formadores,
        "quantidade_coordenadores": len(coordenadores) + sum(1 for x in fora if x["papel"] == "coordenador"),
        "fora": fora,
    }
