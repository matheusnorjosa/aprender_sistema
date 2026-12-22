"""Corrigir e reenviar a solicitação reprovada por decisão de pessoa (decisão de 17/12/2026).

A reprovada POR PESSOA (`Q_DECISAO_HUMANA`; não a cópia do Google nem a planilha) se corrige e volta a `pendente`
por quem criou ou é o coordenador responsável: a coordenadora corrige, a gerência só decide (PA-02). Sem status novo:
`reprovado` → `pendente`, com um AuditLog `UPDATE` (`details.reenviada`). A reprovação fica no histórico, e o motivo
dela é lido do último AuditLog `REJECT` (dado de gestão: não vai para o log de aplicação).
"""

# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportMissingParameterType=false, reportAttributeAccessIssue=false, reportReturnType=false, reportArgumentType=false

from __future__ import annotations

import logging
from collections.abc import Collection, Iterable
from typing import Any

from django.db import transaction
from django.db.models import Q

from apps.core.exceptions import APIError, ValidationAPIError
from apps.core.models import AuditLog, Solicitacao, Usuario
from apps.core.pii import redact_cpf
from apps.core.services.db_retry import retry_on_deadlock
from apps.core.services.solicitacao_approval import ApprovalResult
from apps.core.services.solicitacao_availability import enforce_solicitacao_availability, resumo_das_confirmacoes
from apps.core.services.solicitacao_exclusao import Q_DECISAO_HUMANA
from apps.core.services.solicitacao_trava import travar_solicitacao
from apps.core.utils.net import get_client_ip

logger = logging.getLogger(__name__)

REENVIO_INDISPONIVEL_CODE = "reenvio_indisponivel"
REENVIO_SO_DE_QUEM_CRIOU_CODE = "reenvio_so_de_quem_criou"

MSG_REPROVADA_SEM_EDICAO = "Não é possível editar uma solicitação reprovada. Crie uma nova solicitação se necessário."
MSG_REPROVADA_SO_DE_QUEM_CRIOU = (
    "Só quem criou a solicitação, ou é o coordenador responsável, corrige e reenvia uma solicitação reprovada. "
    "A gerência só decide."
)
# O reenvio relê o responsável: quem só responde e o troca perderia o reenvio depois de gravar a edição.
MSG_REPROVADA_SO_QUEM_CRIOU_TROCA_O_RESPONSAVEL = "Só quem criou o evento pode trocar o responsável de uma reprovada."


def reprovadas_por_pessoa(ids: Iterable[int]) -> dict[int, str]:
    """{id: motivo} das solicitações de `ids` cujo ÚLTIMO `REJECT` foi decisão de pessoa (`Q_DECISAO_HUMANA`).

    O motivo é `details.justificativa` ("" na decisão antiga, que não o tinha), sem CPF (S5: é texto livre e chega a
    quem criou, ao responsável e à gerência, que não administram contas; o AuditLog guarda o texto como foi digitado).
    Quem não tem `REJECT`, ou cujo último `REJECT` é automático (cópia do Google, planilha), fica de fora. Duas
    consultas, qualquer que seja o tamanho.
    """
    ids = list(ids)
    if not ids:
        return {}
    ultimo: dict[int, int] = {}  # id da solicitação → pk do último REJECT dela
    for pk, sol_id in (
        AuditLog.objects.filter(
            model_name="Solicitacao", action=AuditLog.Action.REJECT, details__solicitacao_id__in=ids
        )
        .order_by("created_at", "pk")
        .values_list("pk", "details__solicitacao_id")
    ):
        ultimo[int(sol_id)] = pk
    humanos = dict(
        AuditLog.objects.filter(pk__in=ultimo.values())
        .filter(Q_DECISAO_HUMANA)
        .values_list("pk", "details__justificativa")
    )
    return {
        sol_id: redact_cpf(motivo).strip() if isinstance(motivo := humanos[pk], str) else ""
        for sol_id, pk in ultimo.items()
        if pk in humanos
    }


def reenviadas_com_motivo_anterior(ids: Iterable[int]) -> dict[int, str]:
    """{id: motivo da reprovação anterior} das solicitações de `ids` cujo ÚLTIMO fato do histórico é o reenvio
    (`AuditLog` `UPDATE` com `details.reenviada`; decisão do Projeto, 17/12/2026: quem decide de novo vê a marca e o
    último motivo).

    A marca é do ciclo em aberto: um `APPROVE` ou `REJECT` depois do reenvio a encerra. A aprovada que a edição
    material devolveu a `pendente` é uma pendente comum, sem a reprovação velha. Sem decisão depois do reenvio, o
    último `REJECT` é o que veio logo antes dele: o motivo é o de `reprovadas_por_pessoa` (sem CPF; "" na decisão
    antiga, que não tinha texto). Uma consulta, e mais duas só se houver reenviada, qualquer que seja o tamanho.
    """
    ids = list(ids)
    if not ids:
        return {}
    ultimo: dict[int, str] = {}  # id da solicitação → ação do último fato (reenvio ou decisão) dela
    for sol_id, action in (
        AuditLog.objects.filter(model_name="Solicitacao", details__solicitacao_id__in=ids)
        .filter(
            Q(action__in=(AuditLog.Action.APPROVE, AuditLog.Action.REJECT))
            | Q(action=AuditLog.Action.UPDATE, details__reenviada=True)
        )
        .order_by("created_at", "pk")
        .values_list("details__solicitacao_id", "action")
    ):
        ultimo[int(sol_id)] = action
    reenviadas = [sol_id for sol_id, action in ultimo.items() if action == AuditLog.Action.UPDATE]
    motivos = reprovadas_por_pessoa(reenviadas)
    return {sol_id: motivos.get(sol_id, "") for sol_id in reenviadas}


def motivo_que_impede_editar(sol: Any) -> str | None:
    """Por que `sol` não se edita pelo que se sabe do Google (texto do 400), ou None. SSOT do serializer e do reenvio.

    Vale em qualquer status: evento no Google pela planilha, cancelado na agenda, publicado ou com a
    sincronização em andamento.
    """
    if getattr(sol, "publicado_fora_do_sistema", False):
        return (
            "Este evento está no Google Agenda pela planilha e o sistema não o adotou: mudar aqui não "
            "muda a agenda. Ajuste no Google, ou peça a adoção."
        )
    if getattr(sol, "cancelado_na_agenda", False):
        return "Este evento foi cancelado na agenda: não se edita nem se publica de novo."
    if getattr(sol, "gcal_status", None) == "PUBLISHED":
        # D25: quem pediu não cancela o evento; quem publica o tira só do Google. Desde 14/12/2026 o Apoio só
        # publica no Fluir e na Gestão Escolar.
        return (
            "Este evento já está no Google Agenda. Para editar, peça a quem publica (Controle ou "
            "DAT; no Fluir e na Gestão Escolar, também o Apoio de Coordenação) que tire o evento "
            "só do Google; depois disso, você consegue editar aqui."
        )
    # M10-03 (#1625): PENDING = task Celery de publicação já enfileirada; editar nessa janela faz a task
    # publicar o conteúdo corrente em vez do aprovado.
    if getattr(sol, "gcal_status", None) == "PENDING":
        return (
            "Não é possível editar enquanto a sincronização com o Google Calendar está "
            "em andamento. Aguarde a conclusão da publicação."
        )
    return None


def e_de_quem_criou_ou_responde(user: Any, sol: Any) -> bool:
    """Quem criou o evento ou é o coordenador responsável (a "própria" da PA-02); o superusuário também."""
    return bool(getattr(user, "is_superuser", False)) or getattr(user, "pk", None) in (
        sol.usuario_id,
        sol.coordenador_id,
    )


@retry_on_deadlock(operation="solicitacao.reenviar")
def reenviar_solicitacao(
    solicitacao: Solicitacao,
    user: Usuario,
    request: Any,
    confirmar_alertas: Collection[str] = (),
) -> ApprovalResult:
    """Devolve a reprovada por pessoa à fila de aprovação (`pendente`), registrando quem reenviou.

    Raises:
        APIError: 403 `reenvio_so_de_quem_criou` — quem pede não criou nem é o coordenador responsável
        ValidationAPIError: 400 `reenvio_indisponivel` — não é reprovada por decisão de pessoa, ou há trava do
            Google (a mesma da edição); 400 `availability_conflict` e 409 `alertas_a_confirmar` — a
            checagem de agenda de quem cria (um evento pendente não nasce com formador ocupado)
    """
    client_ip = get_client_ip(request)
    with transaction.atomic():
        solicitacao = travar_solicitacao(solicitacao.pk)
        if not e_de_quem_criou_ou_responde(user, solicitacao):
            raise APIError(code=REENVIO_SO_DE_QUEM_CRIOU_CODE, message=MSG_REPROVADA_SO_DE_QUEM_CRIOU, status_code=403)
        if solicitacao.status != Solicitacao.Status.REPROVADO or solicitacao.pk not in reprovadas_por_pessoa(
            [solicitacao.pk]
        ):
            raise ValidationAPIError(
                message="Só a solicitação reprovada por decisão de uma pessoa se corrige e se reenvia.",
                code=REENVIO_INDISPONIVEL_CODE,
            )
        trava = motivo_que_impede_editar(solicitacao)
        if trava is not None:
            raise ValidationAPIError(message=trava, code=REENVIO_INDISPONIVEL_CODE)

        guarda = enforce_solicitacao_availability(
            solicitacao, action="reenviar", confirmar_alertas=confirmar_alertas, por=user.pk
        )
        prev_status = solicitacao.status
        solicitacao.status = Solicitacao.Status.PENDENTE
        solicitacao.save(update_fields=["status"])

        details: dict[str, Any] = {
            "solicitacao_id": solicitacao.pk,
            "prev_status": prev_status,
            "new_status": solicitacao.status,
            "reenviada": True,
            "ip_address": client_ip,
            "user_agent": request.META.get("HTTP_USER_AGENT", "")[:200],
        }
        if guarda.confirmados_agora:
            details["alertas_confirmados"] = resumo_das_confirmacoes(guarda.confirmados_agora)
        AuditLog.objects.create(usuario=user, action=AuditLog.Action.UPDATE, model_name="Solicitacao", details=details)
        logger.info(
            "solicitacao_reenviada",
            extra={
                "event": "solicitacao_reenviada",
                "user_id": user.pk,
                "solicitacao_id": solicitacao.pk,
                "ip_address": client_ip,
            },
        )

    return ApprovalResult(
        success=True,
        solicitacao=solicitacao,
        prev_status=prev_status,
        new_status=solicitacao.status,
        message="Solicitação reenviada para aprovação.",
    )
