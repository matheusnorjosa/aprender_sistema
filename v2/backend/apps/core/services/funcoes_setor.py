"""
Funções de cada setor (LIB-64 PR 2, ADR-020 emendado): o único lugar que grava `FuncaoSetor` e
`FuncoesSetorVersao` fora das migrações (lint V003/V004).

- `criar_funcoes_padrao`: as 5 funções padrão de uma gerência, com as capacidades do perfil (o pacote
  congelado de `rbac_pacotes` para EQUIPE e GERENTE mais os direitos do papel) e uma versão. Chamada pelo sinal
  de criação da gerência, pelos seeds e pelo ajudante de teste. Mudar o perfil depois não muda poder.
- `estado_canonico`: o retrato das funções de uma gerência, sem dado pessoal (é o que a versão guarda).
- `divergencias_de_versao`, `gerencias_sem_funcoes_padrao`, `travas_violadas`: o que `rbac_diff --auditar` e a
  auditoria diária acusam.
- `motivo_da_trava`, `pode_estar`, `aplicar_capacidades`, `itens_da_versao`: a edição pela tela (PR 3). A transação, a prévia e o
  registro ficam em `funcoes_setor_edicao`, que lê o poder pela `rbac`.
- `funcao_da_poder_administrativo`: o D3 como dado (decisão A3 do dono de 02/12/2026), lido pelas travas de lotação.

Não importa `apps.core.rbac`: `rbac/__init__` → `helpers` → `rbac_permissions` fecharia um ciclo de import.
"""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportAttributeAccessIssue=false
from __future__ import annotations

from collections.abc import Callable
from typing import Any

from django.db import transaction
from django.db.models import QuerySet

from apps.core.models import FuncaoSetor, FuncoesSetorVersao, Gerencia, NotificacaoInterna, PermissaoFuncional, Usuario
from apps.core.models.acoes_notificacao import (
    NivelNotificacaoChoices,
    PrioridadeNotificacaoChoices,
    TipoNotificacaoChoices,
)
from apps.core.services.rbac_pacotes import DIREITOS_PAPEL, PACOTE, PAPEIS_COM_PACOTE, TECNICAS

# Os 5 tipos (papéis do vínculo), com o nome padrão da função e a ordem na tela.
TIPOS: tuple[tuple[str, str], ...] = (
    ("GERENTE", "Gerente"),
    ("COORDENADOR", "Coordenador"),
    ("APOIO", "Apoio de Coordenação"),
    ("FORMADOR", "Formador"),
    ("EQUIPE", "Equipe administrativa"),
)
PAPEIS: tuple[str, ...] = tuple(papel for papel, _ in TIPOS)

# Trava da PA-02: aprovar só em EQUIPE e GERENTE destas gerências (pelo `nome`, que a tela não muda).
APROVAR = "approve_solicitation"
GERENCIAS_QUE_APROVAM: frozenset[str] = frozenset({"GERENCIA DAT", "CONTROLE"})
# Q9 de 24/11 e A2 de 02/12/2026: abrir a Integra só na EQUIPE e no GERENTE da Diretoria e da SPE.
INTEGRA = "access_integra"
GERENCIAS_COM_INTEGRA: frozenset[str] = frozenset({"DIRETORIA", "SPE"})
# A7: publicar no Google só vale no tipo APOIO (`solicitacao_scope`); em outro tipo a prévia mostraria ganho falso.
PUBLICAR = "publish_setor_solicitacao"
# A3 (regra estrita): fora destas, toda capacidade é poder administrativo, inclusive painel só de leitura.
# Eventos sem projeto (17/12/2026): criar evento de tipo sem projeto também é capacidade de evento.
CRIAR_SEM_PROJETO = "create_solicitation_without_project"
CAPACIDADES_DE_EVENTO: frozenset[str] = frozenset(
    {"create_solicitation", "edit_solicitation_as_owner_or_privileged", PUBLICAR, CRIAR_SEM_PROJETO}
)
# Escrevem na agenda do Google: a tela marca "mexe na agenda".
MEXEM_NA_AGENDA: frozenset[str] = frozenset(
    {"operate_preagenda", "run_daily_operations", PUBLICAR, CRIAR_SEM_PROJETO}  # quem cria publica o próprio evento
)

# Onde cada capacidade travada pode estar (nome da gerência, tipo); fora disso é trava violada. Chave → tipo da trava.
_ONDE_PODE: dict[str, tuple[str, Callable[[str, str], bool]]] = {
    APROVAR: ("trava_aprovar", lambda nome, papel: nome in GERENCIAS_QUE_APROVAM and papel in PAPEIS_COM_PACOTE),
    INTEGRA: ("trava_integra", lambda nome, papel: nome in GERENCIAS_COM_INTEGRA and papel in PAPEIS_COM_PACOTE),
    PUBLICAR: ("trava_publicar", lambda nome, papel: papel == "APOIO"),
}


def motivo_da_trava(papel: str, codename: str) -> str | None:
    """Por que a tela não muda esta caixa numa função deste tipo (None = livre). O servidor recusa pela mesma regra.

    Técnica nunca entra; aprovar (A1) e abrir a Integra (A2) não mudam pela tela em nenhum sentido; publicar no
    Google só no tipo APOIO (A7).
    """
    if codename in TECNICAS:
        return "Permissão técnica: nunca entra em função."
    if codename == APROVAR:
        return "Aprovar solicitações só muda por PR (regra da aprovação, PA-02)."
    if codename == INTEGRA:
        return "Abrir a Integra só muda por PR (só Diretoria e SPE)."
    if codename == PUBLICAR and papel != "APOIO":
        return "Publicar no Google só vale na função Apoio."
    return None


def pode_estar(gerencia_nome: str, papel: str, codename: str) -> bool:
    """A capacidade pode estar nesta função? Técnica nunca; travada só onde `_ONDE_PODE` deixa; o resto, sempre.

    Tirar de onde ela não pode estar desfaz uma trava violada (gravada por fora): a tela sempre deixa.
    """
    if codename in TECNICAS:
        return False
    onde = _ONDE_PODE.get(codename)
    return onde is None or onde[1](gerencia_nome, papel)


class EdicaoRecusada(ValueError):
    """Pedido de edição inválido (400): a mensagem vai para a tela."""


class ConflitoDeEdicao(Exception):
    """Outra pessoa salvou antes, a prévia mudou ou a edição está congelada (409): a mensagem vai para a tela."""


def capacidades_padrao(perfil: str, papel: str) -> frozenset[str]:
    """Capacidades da função padrão do `papel` numa gerência de `perfil`: a conta de antes do PR 2."""
    pacote = PACOTE.get(perfil, frozenset()) if papel in PAPEIS_COM_PACOTE else frozenset()
    return pacote | DIREITOS_PAPEL.get(papel, frozenset())


def estado_canonico(gerencia: Gerencia) -> dict[str, Any]:
    """As funções da gerência como JSON estável (ordem fixa, capacidades ordenadas), sem dado pessoal."""
    funcoes: list[dict[str, Any]] = []
    for funcao in (
        FuncaoSetor.objects.filter(gerencia=gerencia)
        .prefetch_related("capacidades")
        .order_by("ordem", "papel_base", "nome")
    ):
        funcoes.append(
            {
                "nome": funcao.nome,
                "papel_base": funcao.papel_base,
                "padrao": funcao.padrao,
                "ativa": funcao.ativa,
                "ordem": funcao.ordem,
                "capacidades": sorted(c.codename for c in funcao.capacidades.all()),
            }
        )
    return {"funcoes": funcoes}


def ultima_versao(gerencia: Gerencia) -> FuncoesSetorVersao | None:
    return FuncoesSetorVersao.objects.filter(gerencia=gerencia).order_by("-numero").first()


def gravar_versao_se_mudou(
    gerencia: Gerencia,
    *,
    origem: str,
    motivo: str = "",
    autor: Any = None,
    restaura_versao: int | None = None,
    forcar: bool = False,
) -> bool:
    """Grava a próxima versão se o estado difere da última (ou se não há versão). Devolve se gravou.

    `forcar`: grava mesmo com o estado igual. É o conserto pela tela da mudança por fora (voltar para a última
    versão): ele entra no histórico com autor e motivo, e a próxima mudança por fora avisa com outro número.
    """
    estado = estado_canonico(gerencia)
    ultima = ultima_versao(gerencia)
    if ultima is not None and ultima.estado == estado and not forcar:
        return False
    FuncoesSetorVersao.objects.create(
        gerencia=gerencia,
        numero=(ultima.numero + 1) if ultima is not None else 1,
        estado=estado,
        autor=autor,
        motivo=motivo,
        origem=origem,
        restaura_versao=restaura_versao,
    )
    return True


def itens_da_versao(gerencia: Gerencia, numero: int) -> list[dict[str, Any]]:
    """O estado da versão `numero` como itens da edição, casando cada função pelo (tipo, nome) de hoje."""
    versao = FuncoesSetorVersao.objects.filter(gerencia=gerencia, numero=numero).first()
    if versao is None:
        raise EdicaoRecusada(f"A versão {numero} não existe nesta gerência.")
    hoje = {(f.papel_base, f.nome): f.pk for f in FuncaoSetor.objects.filter(gerencia=gerencia)}
    itens: list[dict[str, Any]] = []
    for funcao in versao.estado.get("funcoes", []):
        pk = hoje.get((funcao["papel_base"], funcao["nome"]))
        if pk is None:
            raise EdicaoRecusada(f"A função {funcao['nome']} da versão {numero} não existe mais.")
        itens.append({"id": pk, "capacidades": list(funcao["capacidades"])})
    return itens


def aplicar_capacidades(
    gerencia: Gerencia, itens: list[dict[str, Any]], *, repoe_registrado: bool = False
) -> list[dict[str, Any]]:
    """Valida e grava as capacidades pedidas para funções da gerência; devolve o que mudou em cada uma.

    Sem versão nem registro: quem chama (`funcoes_setor_edicao`) abre a transação, faz a prévia e grava. A trava
    olha a caixa que muda (`motivo_da_trava`), menos a que sai de onde não pode estar (`pode_estar`); função fora
    do pedido fica como está. `repoe_registrado` (voltar para a última versão, que desfaz a mudança por fora): repor
    o estado registrado não é dar nem tirar a capacidade travada, então só vale `pode_estar`.
    """
    funcoes = {f.pk: f for f in FuncaoSetor.objects.filter(gerencia=gerencia).prefetch_related("capacidades")}
    pedidos: dict[int, set[str]] = {}
    for item in itens:
        pk = item.get("id")
        if not isinstance(pk, int) or pk not in funcoes or pk in pedidos:
            raise EdicaoRecusada("Função que não é desta gerência ou repetida no pedido.")
        capacidades = item.get("capacidades")
        if not isinstance(capacidades, list):  # sem a lista não é "tirar todas": é pedido malformado
            raise EdicaoRecusada("Mande a lista de permissões de cada função (vazia para tirar todas).")
        pedidos[pk] = {str(c) for c in capacidades}
    todos: set[str] = set().union(*pedidos.values())
    existentes = {p.codename: p for p in PermissaoFuncional.objects.filter(codename__in=todos)}
    faltam = todos - set(existentes)
    if faltam:
        raise EdicaoRecusada(f"Permissão que não existe: {', '.join(sorted(faltam))}.")
    mudancas: list[dict[str, Any]] = []
    for pk, alvo in pedidos.items():
        funcao = funcoes[pk]
        atual = {c.codename for c in funcao.capacidades.all()}
        for codename in sorted(alvo ^ atual):
            pode = pode_estar(gerencia.nome, funcao.papel_base, codename)
            if codename in atual and not pode:
                continue  # tirar do lugar errado: a trava recusa só criar a violação
            if repoe_registrado and (codename in atual or pode):
                continue  # repor o que a versão registrou (ex.: aprovar tirado do DAT por fora)
            motivo = motivo_da_trava(funcao.papel_base, codename)
            if motivo:
                raise EdicaoRecusada(f"{funcao.nome}: {motivo}")
        if alvo != atual:
            funcao.capacidades.set([existentes[c] for c in sorted(alvo)])
            mudancas.append(
                {"funcao_id": pk, "nome": funcao.nome, "ganha": sorted(alvo - atual), "perde": sorted(atual - alvo)}
            )
    return mudancas


def funcoes_com_poder_administrativo() -> QuerySet[FuncaoSetor]:
    """Funções que dão poder (padrão e ativa) com alguma capacidade fora de `CAPACIDADES_DE_EVENTO` (A3)."""
    return FuncaoSetor.objects.filter(
        padrao=True,
        ativa=True,
        capacidades__in=PermissaoFuncional.objects.exclude(codename__in=CAPACIDADES_DE_EVENTO),
    )


def funcao_da_poder_administrativo(gerencia: Gerencia, papel: str | None = None) -> bool:
    """A função do `papel` desta gerência (sem papel: qualquer uma) dá poder administrativo? O D3 como dado."""
    qs = funcoes_com_poder_administrativo().filter(gerencia=gerencia)
    return (qs.filter(papel_base=papel) if papel else qs).exists()


@transaction.atomic
def criar_funcoes_padrao(gerencia: Gerencia, *, origem: str = FuncoesSetorVersao.Origem.CRIACAO) -> None:
    """Grava as 5 funções padrão com as capacidades do perfil de agora e a versão, se mudou.

    Capacidade que falte no banco é erro, não pula calado: a função nasceria com menos poder.
    """
    perfil = str(gerencia.perfil)
    alvo = {papel: capacidades_padrao(perfil, papel) for papel in PAPEIS}
    precisa = set().union(*alvo.values())
    perms = {p.codename: p for p in PermissaoFuncional.objects.filter(codename__in=precisa)}
    faltam = precisa - set(perms)
    if faltam:
        raise RuntimeError(f"funções do setor: capacidade(s) ausente(s) no banco: {sorted(faltam)}")
    for ordem, (papel, nome) in enumerate(TIPOS):
        funcao, _ = FuncaoSetor.objects.update_or_create(
            gerencia=gerencia, papel_base=papel, padrao=True, defaults={"nome": nome, "ativa": True, "ordem": ordem}
        )
        funcao.capacidades.set([perms[c] for c in sorted(alvo[papel])])
    gravar_versao_se_mudou(gerencia, origem=origem, motivo=f"funções padrão do perfil {perfil}")


def divergencias_de_versao() -> list[list[str]]:
    """Gerência cujas funções diferem da última versão (ou sem versão): mudança por fora."""
    saida: list[list[str]] = []
    for gerencia in Gerencia.objects.order_by("nome"):
        ultima = ultima_versao(gerencia)
        if ultima is None:
            saida.append([gerencia.nome, "sem versão"])
        elif ultima.estado != estado_canonico(gerencia):
            saida.append([gerencia.nome, f"difere da versão {ultima.numero}"])
    return saida


def notificar_superusuarios(divergencias: list[list[str]], travas: list[list[str]] | None = None) -> int:
    """Uma notificação interna por divergência ou trava violada para cada superusuário ativo (decisões do dono de
    01/12 e A11 de 02/12/2026).

    Mesmo caminho das notificações de ações (`NotificacaoInterna`, `get_or_create`), sem canal novo. A chave é o
    título, que leva o nome interno da gerência e o número da versão ("difere da versão N"; na trava, "versão N"):
    enquanto a mesma diferença continuar, não repete; registrada a versão nova, a próxima diferença traz outro número
    e avisa de novo. Sem dado pessoal. Devolve quantas criou.
    """
    avisos = [
        (
            f"Funções do setor mudaram por fora: {nome} ({motivo})",
            f"As funções da gerência {nome} não batem com a última versão registrada ({motivo}). "
            "Confira com rbac_diff --auditar.",
        )
        for nome, motivo in divergencias
    ] + [
        (
            f"Trava violada nas funções do setor: {nome} ({motivo})",
            f"Uma função da gerência {nome} tem permissão travada onde ela não pode estar ({motivo}). "
            "Confira com rbac_diff --auditar.",
        )
        for nome, motivo in travas or []
    ]
    criadas = 0
    superusuarios = list(Usuario.objects.filter(is_superuser=True, is_active=True))
    for titulo, mensagem in avisos:
        for usuario in superusuarios:
            _, criada = NotificacaoInterna.objects.get_or_create(
                destinatario=usuario,
                titulo=titulo,
                defaults={
                    "mensagem": mensagem,
                    "tipo": TipoNotificacaoChoices.ESCALONAMENTO,
                    "nivel": NivelNotificacaoChoices.DAT,
                    "prioridade": PrioridadeNotificacaoChoices.ALTA,
                },
            )
            criadas += int(criada)
    return criadas


def gerencias_sem_funcoes_padrao() -> list[list[str]]:
    """Gerência sem alguma das 5 funções padrão."""
    tem: dict[int, set[str]] = {}
    for gid, papel in FuncaoSetor.objects.filter(padrao=True).values_list("gerencia_id", "papel_base"):
        tem.setdefault(gid, set()).add(papel)
    return [
        [nome, ", ".join(p for p in PAPEIS if p not in tem.get(gid, set()))]
        for gid, nome in Gerencia.objects.order_by("nome").values_list("id", "nome")
        if set(PAPEIS) - tem.get(gid, set())
    ]


def travas_violadas() -> dict[str, list[list[str]]]:
    """Capacidade travada onde não pode estar (o que a tela recusa, gravado por fora): técnica em qualquer função;
    aprovar fora de EQUIPE/GERENTE do DAT e do Controle (PA-02); abrir a Integra fora de EQUIPE/GERENTE da Diretoria
    e da SPE; publicar fora do tipo APOIO."""
    saida: dict[str, list[list[str]]] = {"trava_tecnica": [], **{tipo: [] for tipo, _ in _ONDE_PODE.values()}}
    pares = FuncaoSetor.objects.filter(capacidades__codename__in=TECNICAS | set(_ONDE_PODE)).values_list(
        "gerencia__nome", "papel_base", "nome", "capacidades__codename"
    )
    for gerencia_nome, papel, nome, codename in pares.order_by("gerencia__nome", "papel_base", "nome"):
        linha = [gerencia_nome, f"{nome} ({papel}): {codename}"]
        if codename in TECNICAS:
            saida["trava_tecnica"].append(linha)
        else:
            tipo, pode = _ONDE_PODE[codename]
            if not pode(gerencia_nome, papel):
                saida[tipo].append(linha)
    return saida
