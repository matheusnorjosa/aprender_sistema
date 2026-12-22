"""Travas de excluir uma Solicitacao que se sabem sem falar com o Google.

SSOT das recusas do `SolicitacaoViewSet.perform_destroy` (que as levanta como 400) e do campo
`pode_excluir` da lista (que avisa a tela). Quem pode excluir (o objeto) é outra regra:
`EscritaEmSolicitacao.exclui`, em `solicitacao_scope.py`.
"""

# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false

from __future__ import annotations

from collections.abc import Collection, Iterable
from typing import Any

from django.db.models import CharField, Exists, OuterRef, Q
from django.db.models.fields.json import KeyTextTransform
from django.db.models.functions import Cast

from apps.core.models import AuditLog
from apps.core.services.solicitacao_publish import excluir_marca_cancelado

# Reprovação que não é decisão de pessoa: a cópia Google → sistema (`gcal/copia.py`) e a carga da
# planilha (`export_contract_importer`), que gravam `details.origem` e o motivo do cancelamento.
MOTIVOS_DE_CANCELAMENTO_AUTOMATICO = ("cancelado_no_google", "cancelado_na_planilha")

# AuditLog de decisão de pessoa: APPROVE, ou REJECT sem origem automática (filtro de `AuditLog`).
Q_DECISAO_HUMANA = Q(action=AuditLog.Action.APPROVE) | (
    Q(action=AuditLog.Action.REJECT)
    & ~Q(details__has_key="origem")
    & (Q(details__motivo__isnull=True) | ~Q(details__motivo__in=MOTIVOS_DE_CANCELAMENTO_AUTOMATICO))
)


def esta_no_google(sol: Any) -> bool:
    """O sistema pôs (ou pode ter posto) o evento no Google: `PUBLISHED`, `ERROR` ou com o id de lá.

    `ERROR` sem id conta: a publicação que falhou pode ter criado o evento com o id determinístico.
    """
    return getattr(sol, "gcal_status", None) in ("PUBLISHED", "ERROR") or bool(getattr(sol, "external_event_id", None))


def tem_decisao_humana() -> Exists:
    """Subconsulta (sobre `Solicitacao`): ela teve decisão de pessoa (`Q_DECISAO_HUMANA`). Uma por consulta."""
    return Exists(
        AuditLog.objects.filter(Q_DECISAO_HUMANA, model_name="Solicitacao")
        .alias(sol=KeyTextTransform("solicitacao_id", "details"))
        .filter(sol=Cast(OuterRef("pk"), CharField()))
    )


def ids_ja_decididas(ids: Iterable[int]) -> set[int]:
    """Das solicitações `ids`, as que já tiveram decisão registrada, numa consulta só.

    A prova é a decisão de pessoa (`Q_DECISAO_HUMANA`: APPROVE ou REJECT, individual ou em lote; o REJECT
    vale em qualquer fluxo desde 03/11/2026, quando o NAO_SUPER sem compra passou a ir para aprovação; o
    cancelamento automático, do Google ou da planilha, não conta) ou o UPDATE de uma edição que partiu
    de SUPER `aprovado` (`aprovada_como_super`, que cobre a aprovada sem APPROVE: carga antiga, admin
    Django, data-fix). A auto-aprovação da NAO_SUPER não grava nenhum deles.
    """
    ids = list(ids)
    if not ids:
        return set()
    achados = (
        AuditLog.objects.filter(model_name="Solicitacao", details__solicitacao_id__in=ids)
        .filter(Q_DECISAO_HUMANA | Q(action=AuditLog.Action.UPDATE, details__aprovada_como_super=True))
        .values_list("details__solicitacao_id", flat=True)
    )
    return {int(sol_id) for sol_id in achados}


def ids_so_reprovadas_antes(decididas: Collection[int]) -> set[int]:
    """Das já decididas (`ids_ja_decididas`), as que só têm decisão de reprovação: nenhum `APPROVE` nem edição
    de SUPER aprovada. É a reprovada que voltou a `pendente` pelo reenvio (17/12/2026): a decisão fica
    registrada e ela não se exclui, mas o texto não pode dizer que foi aprovada. Uma consulta; nenhuma sem decididas.
    """
    ids = list(decididas)
    if not ids:
        return set()
    aprovadas = (
        AuditLog.objects.filter(model_name="Solicitacao", details__solicitacao_id__in=ids)
        .filter(Q(action=AuditLog.Action.APPROVE) | Q(action=AuditLog.Action.UPDATE, details__aprovada_como_super=True))
        .values_list("details__solicitacao_id", flat=True)
    )
    return set(ids) - {int(sol_id) for sol_id in aprovadas}


def motivo_por_decisao(sol: Any, *, ja_decidida: bool, so_reprovada_antes: bool = False) -> str | None:
    """Só a parte da DECISÃO das recusas: SUPER fora de `pendente` e "já decidida" (texto do 400), ou None.

    É o que `motivo_que_impede_excluir` aplica nessa posição e o que o `perform_destroy` relê sob a trava.
    """
    projeto_fluxo = sol.projeto.fluxo if sol.projeto else None
    if projeto_fluxo == "SUPER" and sol.status != "pendente":
        return (
            "Solicitações do fluxo SUPER só podem ser excluídas enquanto estiverem pendentes. "
            "Esta solicitação já foi aprovada ou reprovada."
        )
    if ja_decidida:
        # A reprovada (NAO_SUPER: a SUPER parou acima) fica com a decisão registrada.
        if sol.status == "reprovado":
            return (
                "Esta solicitação já foi reprovada e não pode ser excluída: a decisão fica registrada. "
                "Para tirar o evento, fale com a administração do sistema."
            )
        # Pendente sai pela reprovação; aprovada não pendente: só a administração.
        if sol.status == "pendente":
            saida = "Para tirar o evento, peça a reprovação a quem aprova: assim a saída fica registrada."
            if so_reprovada_antes:
                return f"Esta solicitação foi reprovada e reenviada para aprovação: a decisão fica registrada e ela não pode ser excluída. {saida}"
        else:
            saida = (
                "Como ela não está pendente, não há reprovação a pedir: para tirar o evento, "
                "fale com a administração do sistema."
            )
        return f"Esta solicitação já foi aprovada e não pode ser excluída. {saida}"
    return None


def e_so_reprovada_antes(sol: Any, ja_decidida: bool) -> bool:
    """`ids_so_reprovadas_antes` para uma linha. Só vale para a decidida que voltou a `pendente`: é o que muda o texto."""
    return ja_decidida and sol.status == "pendente" and sol.pk in ids_so_reprovadas_antes([sol.pk])


def motivo_da_decisao_agora(sol: Any) -> str | None:
    """`motivo_por_decisao` com a decisão lida do banco neste instante. Chamar com a linha já TRAVADA
    (`select_for_update`): uma aprovação ou reprovação que commitou depois da checagem sem trava aparece aqui."""
    ja_decidida = sol.pk in ids_ja_decididas([sol.pk])
    return motivo_por_decisao(sol, ja_decidida=ja_decidida, so_reprovada_antes=e_so_reprovada_antes(sol, ja_decidida))


def motivo_que_impede_excluir(
    sol: Any, *, ja_decidida: bool, pode_tirar_do_google: bool, so_reprovada_antes: bool = False
) -> str | None:
    """Por que `sol` não se exclui (texto do 400), ou None. Na ordem em que o `perform_destroy` recusa.

    `ja_decidida`: `sol.pk in ids_ja_decididas(...)`. `pode_tirar_do_google`: `can_publish_solicitacao` de
    quem exclui (só conta se o evento está no Google, e a exclusão o tira de lá). `so_reprovada_antes`:
    `sol.pk in ids_so_reprovadas_antes(...)`, só muda o texto da pendente decidida.
    """
    if sol.publicado_fora_do_sistema:
        return (
            "Este evento está no Google Agenda pela planilha e o sistema não o adotou: "
            "excluir aqui deixaria o evento no Google. Ajuste no Google, ou peça a adoção."
        )
    # M10-03 (#1625): PENDING = task Celery de sincronização já enfileirada;
    # excluir nessa janela deixa a task operar sobre um registro removido.
    if sol.gcal_status == "PENDING":
        return (
            "Não é possível excluir enquanto a sincronização com o Google Calendar está "
            "em andamento. Aguarde a conclusão."
        )
    motivo = motivo_por_decisao(sol, ja_decidida=ja_decidida, so_reprovada_antes=so_reprovada_antes)
    if motivo:
        return motivo
    if esta_no_google(sol) and not pode_tirar_do_google:
        # D25: exclui dos dois lados o Controle e o DAT (Pré-agenda) ou o Apoio que publica (Publicar na agenda;
        # desde 14/12/2026, Fluir e Gestão Escolar). Com a chave
        # CON08_CANCELAR_NA_AGENDA ligada, o de formação (CON-08) não sai do Google: o Excluir marca "(CANCELADO) " no
        # título dele. Quem decide é `excluir_marca_cancelado` (gcal.spec, "A chave").
        efeito = (
            "excluir aqui também o marcaria como cancelado lá, com (CANCELADO) no título"
            if excluir_marca_cancelado(sol)
            else "excluir aqui também o tiraria de lá"
        )
        return (
            f"Este evento está no Google Agenda, ou pode estar, e {efeito}. "
            "Para excluir, peça ao Controle ou ao DAT (no Fluir e na Gestão Escolar, também ao Apoio de "
            "Coordenação) que exclua o evento. Se não der, fale com a administração do sistema."
        )
    return None
