"""
Solicitacao Approval Service - §1 Epic #459

Service layer for approval/rejection operations.
Extracted from views_solicitacao.py to follow Single Responsibility Principle.
"""

# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportMissingParameterType=false, reportAttributeAccessIssue=false, reportReturnType=false, reportArgumentType=false

from __future__ import annotations

import logging
from collections.abc import Collection
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from django.db import transaction
from django.db.models import CharField, Exists, Max, OuterRef, Q, QuerySet
from django.db.models.fields.json import KeyTextTransform
from django.db.models.functions import Cast
from django.utils import timezone

from apps.core.exceptions import AlertasAConfirmarError, APIError, ValidationAPIError
from apps.core.models import AuditLog, Participation, Solicitacao, Usuario
from apps.core.rbac.policies import (
    ESCOPO_SUPERINTENDENCIA_Q,
    aprovadora_restrita_a_superintendencia,
    solicitation_approval_basis,
    solicitation_approval_basis_for,
)
from apps.core.services.compra_elegibilidade import solicitacoes_com_par_liberado
from apps.core.services.db_retry import retry_on_deadlock
from apps.core.services.solicitacao_availability import (
    GuardResult,
    enforce_solicitacao_availability,
    resumo_das_confirmacoes,
)
from apps.core.services.solicitacao_create import resolve_initial_status
from apps.core.utils.cache_utils import invalidate_availability_cache
from apps.core.utils.net import get_client_ip

logger = logging.getLogger(__name__)


def _invalidate_participants_availability_cache(solicitacao: Solicitacao) -> None:
    """
    Decisão do dono (2026-09-14): ao APROVAR, o evento passa a OCUPAR a agenda dos
    participantes (`check_conflicts` conta evento aprovado via Participation com role
    ocupante — RD-07). O signal de Solicitacao só bumpa o cache do CRIADOR
    (`instance.usuario_id`); os demais participantes ficariam com `avail_ver`/
    `monthly_ver` obsoletos — um preview cacheado diria "livre" para quem acabou de
    ser alocado. Bump explícito aqui (o #1556 só cobre a MUDANÇA de Participation,
    não a mudança de status). Convidados externos (`usuario_id=None`) não têm
    disponibilidade — são naturalmente excluídos pelo filtro.
    """
    participantes_ids = (
        Participation.objects.filter(solicitacao=solicitacao, usuario_id__isnull=False)
        .values_list("usuario_id", flat=True)
        .distinct()
    )
    for usuario_id in participantes_ids:
        invalidate_availability_cache(usuario_id=usuario_id)


@dataclass
class ApprovalResult:
    """Result of an approval/rejection operation."""

    success: bool
    solicitacao: Solicitacao
    prev_status: str
    new_status: str
    message: str


@dataclass
class BatchApprovalResult:
    """Result of a batch approval/rejection operation."""

    approved_count: int
    rejected_count: int
    errors: list[dict[str, Any]]


SELF_APPROVAL_CODE = "self_approval_forbidden"
ALTERED_ACCOUNT_CODE = "altered_account_approval_forbidden"
ALTERED_BY_AUTHOR_CODE = "approver_account_altered_by_author_forbidden"
EDITED_BY_APPROVER_CODE = "edited_by_approver_forbidden"
SAME_ALTERER_CODE = "accounts_altered_by_same_person_forbidden"

# PA-02, segregação por histórico (D2, PR 10; decisão do dono de 16/10: qualquer alteração pela tela
# de Usuários conta, inclusive corrigir o nome e criar a conta). Filtro: `model_name="Usuario"`, ator =
# `AuditLog.usuario`, alvo = `details.target_user_id`. `DELEGATE_BLOCK_*` também tem alvo, mas não é conta.
ACOES_QUE_ALTERAM_CONTA: frozenset[str] = frozenset(
    {
        AuditLog.Action.CREATE,
        AuditLog.Action.UPDATE,
        AuditLog.Action.RESET_PASSWORD,
        AuditLog.Action.USER_PRIVILEGE_CHANGED,
        AuditLog.Action.ASSIGN_GROUPS,
        AuditLog.Action.USER_ANONYMIZE,
    }
)
# Do lado da aprovadora (D2 ao contrário, dois fantoches e o fantoche ao contrário de "quem editou") só
# conta o que dá a conta a outra pessoa: a senha definida por ela (`RESET_PASSWORD`, que também registra a
# senha dada na criação, `contexto=create`). O login é CPF ou usuário + senha, sem recuperação por e-mail,
# então corrigir nome, e-mail ou CPF da aprovadora não deixa ninguém decidir pela conta dela.
ACOES_QUE_DAO_A_CONTA: frozenset[str] = frozenset({AuditLog.Action.RESET_PASSWORD})
JANELA_SEGREGACAO = timedelta(days=30)

# PA-02, quem editou não decide (PR 10): chave de `changed_fields` no AuditLog `UPDATE` da solicitação
# → campo material do adendo da PA-04 (`views_solicitacao._campos_materiais`). Paridade por teste.
CAMPOS_MATERIAIS_NO_AUDITLOG: dict[str, str] = {
    # Evento de até três projetos (#2036, VIR-17): as vagas são o material `projetos` (conjunto). A chave
    # `projeto_id` segue no mapa, e os AuditLogs dos últimos 30 dias continuam valendo. Teste por chave.
    "projeto_id": "projetos",
    "projeto_2_id": "projetos",
    "projeto_3_id": "projetos",
    "municipio_id": "municipio",
    "inicio": "inicio",
    "fim": "fim",
    "formador_ids": "formadores",
    "coord_acompanha_ids": "coordenadores",
    # O responsável que acompanha (04/11/2026): trocar o responsável ou a resposta "acompanha?" pode mudar
    # quem fica ocupado. Conservador: a troca do responsável que não acompanha também conta como edição.
    "coordenador_id": "responsavel_que_acompanha",
    "coordenador_acompanha": "responsavel_que_acompanha",
}

OUT_OF_SCOPE_CODE = "out_of_approval_scope"

# Código do impedimento → valor de `decisao_impedida` na lista (tela de Aprovações).
DECISAO_IMPEDIDA: dict[str, str] = {
    SELF_APPROVAL_CODE: "propria",
    ALTERED_ACCOUNT_CODE: "conta_alterada",
    ALTERED_BY_AUTHOR_CODE: "conta_alterada_pelo_autor",
    SAME_ALTERER_CODE: "contas_alteradas_pela_mesma_pessoa",
    EDITED_BY_APPROVER_CODE: "editada_pelo_ator",
    OUT_OF_SCOPE_CODE: "fora_do_escopo",
}


def mensagem_impedida(code: str, acao: str) -> str:
    """Mensagem do 403 (e do item em `errors[]` no lote) para cada impedimento."""
    if code == SELF_APPROVAL_CODE:
        return (
            f"Você não pode {acao} a solicitação que você criou ou em que é o coordenador responsável. "
            "Outra pessoa aprovadora precisa decidir."
        )
    if code == ALTERED_ACCOUNT_CODE:
        return (
            "Você alterou a conta de quem pediu esta solicitação nos últimos 30 dias. "
            "Outra pessoa aprovadora precisa decidir."
        )
    if code == ALTERED_BY_AUTHOR_CODE:
        return (
            "Quem pediu esta solicitação alterou a sua conta nos últimos 30 dias. "
            "Outra pessoa aprovadora precisa decidir."
        )
    if code == SAME_ALTERER_CODE:
        return (
            "A mesma pessoa alterou a sua conta e a de quem pediu esta solicitação nos últimos 30 dias. "
            "Outra pessoa aprovadora precisa decidir."
        )
    return (
        "Você mudou data, horário, município, projeto, formadores, coordenadores ou se o responsável acompanha nesta solicitação. "
        "Outra pessoa aprovadora precisa decidir."
    )


def contas_alteradas_por(user: Usuario) -> dict[int, datetime]:
    """D2: {id da conta: última vez que `user` a alterou} (uma consulta; índice `usuario, created_at`)."""
    if not getattr(user, "pk", None):
        return {}
    linhas = (
        AuditLog.objects.filter(usuario_id=user.pk, model_name="Usuario", action__in=ACOES_QUE_ALTERAM_CONTA)
        .order_by()
        .values("details__target_user_id")
        .annotate(ultima=Max("created_at"))
    )
    return {
        int(linha["details__target_user_id"]): linha["ultima"]
        for linha in linhas
        if isinstance(linha["details__target_user_id"], int)
    }


def quem_alterou_a_conta_de(user: Usuario, desde: datetime) -> dict[int, datetime]:
    """{id de quem redefiniu a senha de `user` desde `desde`: última vez} (uma consulta).

    Só `ACOES_QUE_DAO_A_CONTA`: é o que deixa outra pessoa decidir pela conta de `user`. Serve à D2 ao
    contrário (o autor redefine a senha de uma aprovadora e decide pela conta dela), aos dois fantoches (a
    mesma pessoa alterou a conta do autor e redefiniu a senha da aprovadora) e ao fantoche ao contrário de
    "quem editou não decide" (quem editou faz o mesmo). O superusuário fica de fora: ele já decide
    tudo (break-glass), então tomar uma conta não lhe dá nada, e ele lota e corrige as contas de todos.
    """
    if not getattr(user, "pk", None):
        return {}
    return dict(
        AuditLog.objects.filter(
            model_name="Usuario",
            action__in=ACOES_QUE_DAO_A_CONTA,
            details__target_user_id=user.pk,
            created_at__gte=desde,
        )
        .exclude(usuario_id=None)
        .exclude(usuario__is_superuser=True)
        .order_by()
        .values("usuario_id")
        .annotate(ultima=Max("created_at"))
        .values_list("usuario_id", "ultima")
    )


def _autores_alterados_por(alteradores: set[int], autores: set[int], desde: datetime) -> dict[int, dict[int, datetime]]:
    """{autor: {quem alterou a conta dele desde `desde`: última vez}}, só entre `alteradores` (uma consulta)."""
    pares: dict[int, dict[int, datetime]] = {}
    if not alteradores or not autores:
        return pares
    for alterador_id, autor_id, ultima in (
        AuditLog.objects.filter(
            model_name="Usuario",
            action__in=ACOES_QUE_ALTERAM_CONTA,
            usuario_id__in=alteradores,
            details__target_user_id__in=list(autores),
            created_at__gte=desde,
        )
        .order_by()
        .values("usuario_id", "details__target_user_id")
        .annotate(ultima=Max("created_at"))
        .values_list("usuario_id", "details__target_user_id", "ultima")
    ):
        if isinstance(autor_id, int):
            pares.setdefault(autor_id, {})[alterador_id] = ultima
    return pares


def _corte(criada_em: datetime | None, agora: datetime) -> datetime:
    """Decisão 6(b) do dono: a janela conta da decisão ou da criação do evento, o que vier antes."""
    return min(agora, criada_em or agora) - JANELA_SEGREGACAO


def _ultima_aprovacao(ids: list[int]) -> dict[int, datetime]:
    """{id: último AuditLog APPROVE} (uma consulta)."""
    ultima: dict[int, datetime] = {}
    for sol_id, quando in (
        AuditLog.objects.filter(
            model_name="Solicitacao",
            action=AuditLog.Action.APPROVE,
            details__solicitacao_id__in=ids,
        )
        .order_by()
        .values_list("details__solicitacao_id", "created_at")
    ):
        if sol_id not in ultima or quando > ultima[sol_id]:
            ultima[sol_id] = quando
    return ultima


def _editadas_pelo_ator(
    user: Usuario,
    cortes: dict[int, datetime],
    alteradas: dict[int, datetime],
    alteraram_a_minha: dict[int, datetime],
) -> set[int]:
    """Quem editou não decide: ids de `cortes` em que um editor ligado a `user` mudou campo material
    (ou criou o choque online que devolveu a aprovada para pendente) depois do último APPROVE, ou desde
    a criação. Até 3 consultas.

    O editor é `user`, uma conta que ele alterou nos 30 dias anteriores à edição (o fantoche: só conta
    a alteração em [edição − 30 dias, edição]; a feita depois não faz a edição virar do ator), quem
    redefiniu a senha de `user` desde o corte da solicitação (o fantoche ao contrário: o editor redefine
    a senha da aprovadora e decide pela conta dela), ou uma conta alterada, nos 30 dias anteriores à
    edição, por quem redefiniu a senha de `user` desde o corte (dois fantoches: A edita pela conta de um
    e decide pela de outro).
    """
    alteradores = set(alteraram_a_minha) - {user.pk}
    # {editor: [(quem redefiniu a senha de `user` e alterou a conta do editor, quando)]}
    editores_alterados: dict[int, list[tuple[int, datetime]]] = {}
    if alteradores:
        for alterador_id, alvo_id, alterada_em in AuditLog.objects.filter(
            model_name="Usuario",
            action__in=ACOES_QUE_ALTERAM_CONTA,
            usuario_id__in=alteradores,
            created_at__gte=min(cortes.values()),
        ).values_list("usuario_id", "details__target_user_id", "created_at"):
            if isinstance(alvo_id, int) and alvo_id != user.pk:
                editores_alterados.setdefault(alvo_id, []).append((alterador_id, alterada_em))
    fantoche = AuditLog.objects.alias(alvo=KeyTextTransform("target_user_id", "details")).filter(
        usuario_id=user.pk,
        model_name="Usuario",
        action__in=ACOES_QUE_ALTERAM_CONTA,
        alvo=Cast(OuterRef("usuario_id"), CharField()),
        created_at__gte=OuterRef("created_at") - JANELA_SEGREGACAO,
        created_at__lte=OuterRef("created_at"),
    )
    edicoes = (
        AuditLog.objects.filter(
            # `choque_online`: `is_online` não é campo material, mas a edição que criou o choque conta.
            Q(details__changed_fields__has_any_keys=list(CAMPOS_MATERIAIS_NO_AUDITLOG))
            | Q(details__reaprovacao__campos__contains=["choque_online"]),
            model_name="Solicitacao",
            action=AuditLog.Action.UPDATE,
            usuario_id__in={user.pk, *alteradas, *alteraram_a_minha, *editores_alterados},
        )
        .annotate(eh_fantoche=Exists(fantoche))
        .filter(
            Q(usuario_id=user.pk)
            | Q(eh_fantoche=True)
            | Q(usuario_id__in=list(alteraram_a_minha))
            | Q(usuario_id__in=list(editores_alterados))
        )
        .order_by()
        .values_list("details__solicitacao_id", "created_at", "usuario_id", "eh_fantoche")
    )
    candidatas: dict[int, datetime] = {}
    for sol_id, quando, editor_id, eh_fantoche in edicoes:
        if sol_id not in cortes:
            continue
        if editor_id != user.pk and not eh_fantoche:
            corte = cortes[sol_id]
            alterou_a_minha = alteraram_a_minha.get(editor_id)
            dois_fantoches = any(
                quando - JANELA_SEGREGACAO <= alterada_em <= quando and alteraram_a_minha[alterador_id] >= corte
                for alterador_id, alterada_em in editores_alterados.get(editor_id, [])
            )
            if (alterou_a_minha is None or alterou_a_minha < corte) and not dois_fantoches:
                continue
        if sol_id not in candidatas or quando > candidatas[sol_id]:
            candidatas[sol_id] = quando
    if not candidatas:
        return set()
    ultima = _ultima_aprovacao(list(candidatas))
    return {sol_id for sol_id, quando in candidatas.items() if sol_id not in ultima or quando > ultima[sol_id]}


def impedimentos(user: Usuario, solicitacoes: QuerySet[Solicitacao]) -> dict[int, str]:
    """PA-02 (segregação): {id: código} das solicitações de `solicitacoes` que `user` não decide.

    Própria = `user` criou ou é o coordenador responsável (FK `coordenador`; decisão de Matheus de
    14/12/2026), de qualquer setor.

    Ordem: própria, conta do autor alterada pelo ator (D2), conta do ator alterada pelo autor (D2 ao
    contrário), as duas contas alteradas pela mesma pessoa (dois fantoches), editada pelo ator (ou por
    quem alterou a conta dele). Calcula também para o superusuário (o AuditLog dele marca o
    break-glass); quem bloqueia é `decisoes_impedidas`. Número de consultas constante (sem consulta
    por item).
    """
    if not getattr(user, "pk", None):
        return {}
    agora = timezone.now()
    linhas = list(solicitacoes.order_by().values_list("id", "usuario_id", "coordenador_id", "created_at"))
    if not linhas:
        return {}
    cortes = {sol_id: _corte(criada_em, agora) for sol_id, _, _, criada_em in linhas}
    alteradas = contas_alteradas_por(user)
    alteraram_a_minha = quem_alterou_a_conta_de(user, min(cortes.values()))
    autores_alterados = _autores_alterados_por(
        set(alteraram_a_minha) - {user.pk}, {autor_id for _, autor_id, _, _ in linhas}, min(cortes.values())
    )
    resultado: dict[int, str] = {}
    for sol_id, autor_id, responsavel_id, _ in linhas:
        corte = cortes[sol_id]
        if user.pk in (autor_id, responsavel_id):
            resultado[sol_id] = SELF_APPROVAL_CODE
        elif autor_id in alteradas and alteradas[autor_id] >= corte:
            resultado[sol_id] = ALTERED_ACCOUNT_CODE
        elif autor_id in alteraram_a_minha and alteraram_a_minha[autor_id] >= corte:
            resultado[sol_id] = ALTERED_BY_AUTHOR_CODE
        elif any(
            min(quando, alteraram_a_minha[alterador_id]) >= corte
            for alterador_id, quando in autores_alterados.get(autor_id, {}).items()
        ):
            resultado[sol_id] = SAME_ALTERER_CODE
    restantes = {sol_id: corte for sol_id, corte in cortes.items() if sol_id not in resultado}
    if restantes:
        for sol_id in _editadas_pelo_ator(user, restantes, alteradas, alteraram_a_minha):
            resultado[sol_id] = EDITED_BY_APPROVER_CODE
    return resultado


def decisoes_impedidas(user: Usuario, solicitacoes: QuerySet[Solicitacao]) -> dict[int, str]:
    """Impedimentos que barram a decisão: o superusuário decide tudo (break-glass registrado)."""
    if getattr(user, "is_superuser", False):
        return {}
    return impedimentos(user, solicitacoes)


def decisoes_impedidas_na_lista(user: Usuario, solicitacoes: QuerySet[Solicitacao]) -> dict[int, str]:
    """`decisoes_impedidas` mais o escopo da aprovadora por vínculo (regra do dono, 30/09: ver não muda).

    Para quem só aprova pelo vínculo GERENTE na Superintendência, a linha fora de
    `ESCOPO_SUPERINTENDENCIA_Q` (ex.: o NAO_SUPER sem compra, 03/11/2026) leva `OUT_OF_SCOPE_CODE`, que o
    `approve`/`reject` recusaria com 403. A segregação vem antes, como no individual. Duas consultas a mais.
    """
    impedidas = decisoes_impedidas(user, solicitacoes)
    if aprovadora_restrita_a_superintendencia(user):
        no_escopo = set(solicitacoes.filter(ESCOPO_SUPERINTENDENCIA_Q).values_list("pk", flat=True))
        for sol_id in solicitacoes.values_list("pk", flat=True):
            if sol_id not in no_escopo:
                impedidas.setdefault(sol_id, OUT_OF_SCOPE_CODE)
    return impedidas


def _log_decisao_impedida(solicitacao: Solicitacao, user: Usuario, code: str) -> None:
    """Loga o bloqueio sem username (username é o CPF em produção)."""
    # O bloqueio da própria mantém o nome do evento do PR B1 (alertas e testes o leem).
    evento = "solicitacao_self_decision_blocked" if code == SELF_APPROVAL_CODE else "solicitacao_decision_blocked"
    logger.warning(
        evento,
        extra={
            "event": evento,
            "code": code,
            "user_id": user.pk,
            "solicitacao_id": solicitacao.pk,
        },
    )


def _marcas(code: str | None) -> dict[str, bool]:
    """Marcas do AuditLog da decisão; só podem ser True no break-glass do superusuário."""
    return {
        "conta_alterada_pelo_ator": code == ALTERED_ACCOUNT_CODE,
        "conta_do_ator_alterada_pelo_autor": code == ALTERED_BY_AUTHOR_CODE,
        "contas_alteradas_pela_mesma_pessoa": code == SAME_ALTERER_CODE,
        "editada_pelo_ator": code == EDITED_BY_APPROVER_CODE,
    }


def _bloquear_decisao_impedida(solicitacao: Solicitacao, user: Usuario, acao: str) -> dict[str, bool]:
    """Decisão individual: 403 com o código do impedimento (própria, conta alterada, editada).

    Devolve as marcas do AuditLog da decisão.
    """
    code = impedimentos(user, Solicitacao.objects.filter(pk=solicitacao.pk)).get(solicitacao.pk)
    if code is not None and not user.is_superuser:
        _log_decisao_impedida(solicitacao, user, code)
        raise APIError(code=code, message=mensagem_impedida(code, acao), status_code=403)
    return _marcas(code)


def _mensagem_fora_do_escopo(acao: str) -> str:
    return f"Você só pode {acao} solicitações do fluxo SUPER da Superintendência."


def _log_fora_do_escopo(solicitacao: Solicitacao, user: Usuario) -> None:
    """Loga o bloqueio de escopo sem username (username é o CPF em produção)."""
    logger.warning(
        "solicitacao_out_of_scope_blocked",
        extra={
            "event": "solicitacao_out_of_scope_blocked",
            "user_id": user.pk,
            "solicitacao_id": solicitacao.pk,
        },
    )


def _autoridade_no_escopo(solicitacao: Solicitacao, user: Usuario, acao: str) -> str | None:
    """Regra do dono (30/09): base da autoridade para ESTA solicitação; fora do escopo → 403.

    A aprovadora por vínculo (GERENTE em g1) só decide projeto do fluxo SUPER da Superintendência.
    Quem chama sem base nenhuma (serviço interno, sem ator aprovador) continua confiando na view.
    """
    autoridade = solicitation_approval_basis_for(user, solicitacao)
    if autoridade is None and solicitation_approval_basis(user) is not None:
        _log_fora_do_escopo(solicitacao, user)
        raise APIError(code=OUT_OF_SCOPE_CODE, message=_mensagem_fora_do_escopo(acao), status_code=403)
    return autoridade


def _autoridades_do_lote(user: Usuario, ids: set[int]) -> tuple[str | None, str | None, set[int]]:
    """Lote: (autoridade no escopo, autoridade fora do escopo, ids no escopo) sem query por item.

    Só a aprovadora por vínculo tem as duas autoridades diferentes; para ela, 1 query separa os ids
    do escopo (sem `select_related` no `select_for_update`: FK nula dá NotSupportedError no Postgres).
    """
    autoridade = solicitation_approval_basis(user)
    if autoridade != "gerente_superintendencia":
        return autoridade, autoridade, set()
    fora = solicitation_approval_basis_for(user, None)
    no_escopo = set(
        Solicitacao.objects.filter(id__in=ids).filter(ESCOPO_SUPERINTENDENCIA_Q).values_list("id", flat=True)
    )
    return autoridade, fora, no_escopo


def _decision_details(
    solicitacao: Solicitacao, user: Usuario, autoridade: str | None, marcas: dict[str, bool]
) -> dict[str, Any]:
    """Autoria comum a todo AuditLog de decisão (PR B1): base da autoridade + autoaprovação.

    PR 10: `conta_alterada_pelo_ator` e `editada_pelo_ator` vão em toda decisão (True só no break-glass
    do superusuário); a presença da chave separa a decisão tomada com a trava da anterior a ela.
    """
    details: dict[str, Any] = {"autoridade": autoridade, **marcas}
    if user.pk in (solicitacao.usuario_id, solicitacao.coordenador_id):
        details["autoaprovacao"] = True
    return details


JUSTIFICATIVA_OBRIGATORIA_CODE = "justificativa_obrigatoria"
JUSTIFICATIVA_LONGA_CODE = "justificativa_longa_demais"
# O motivo cabe no AuditLog e na tela de quem corrige; o texto vem de quem reprova, então tem teto.
MAX_JUSTIFICATIVA = 500


def exigir_justificativa(texto: str) -> str:
    """O motivo de quem reprova (PA-05): obrigatório em decisão de pessoa, sem as pontas em branco e com teto.

    Vale para o individual e para o lote. O texto é dado de gestão e pode citar gente: o erro não o repete
    e ele não vai para o log de aplicação, só para o AuditLog.
    """
    motivo = texto.strip()
    if not motivo:
        raise ValidationAPIError(
            message="Informe o motivo da reprovação: quem pediu o evento lê o motivo para corrigir.",
            field="justificativa",
            code=JUSTIFICATIVA_OBRIGATORIA_CODE,
        )
    if len(motivo) > MAX_JUSTIFICATIVA:
        raise ValidationAPIError(
            message=f"O motivo da reprovação tem no máximo {MAX_JUSTIFICATIVA} caracteres.",
            field="justificativa",
            code=JUSTIFICATIVA_LONGA_CODE,
        )
    return motivo


def _raise_invalid_status_error(solicitacao: Solicitacao) -> None:
    """Raise ValidationAPIError for non-pending solicitacao status."""
    if solicitacao.status == "aprovado":
        raise ValidationAPIError(
            message="Solicitação já está aprovada.",
            code="already_approved",
        )
    if solicitacao.status == "reprovado":
        raise ValidationAPIError(
            message="Solicitação já está reprovada.",
            code="already_rejected",
        )
    raise ValidationAPIError(
        message="Solicitação não está pendente.",
        code="invalid_status",
        extra={"status": solicitacao.status},
    )


def _detalhes_dos_choques(guarda: GuardResult) -> dict[str, Any]:
    """RD-01: no AuditLog da aprovação, os choques que quem aprovou confirmou agora."""
    if not guarda.confirmados_agora:
        return {}
    return {"alertas_confirmados": resumo_das_confirmacoes(guarda.confirmados_agora)}


def _build_batch_status_errors(ids: list[int], found_ids: set[int]) -> list[dict[str, Any]]:
    """
    Build per-ID errors for batch actions without N+1 queries.

    Strategy:
    - Pending/locked IDs are in `found_ids` and will be processed.
    - For the remaining IDs, fetch status in a single query and emit:
      - \"Status já é 'X'\" when record exists but is not pending
      - code `busy` when still pending but locked by another decision (`skip_locked` skipped it)
      - \"Solicitação não encontrada\" when record does not exist
    """
    status_by_id: dict[int, str] = dict(Solicitacao.objects.filter(id__in=ids).values_list("id", "status"))
    errors: list[dict[str, Any]] = []

    for sol_id in ids:
        if sol_id in found_ids:
            continue

        existing_status = status_by_id.get(sol_id)
        if existing_status is None:
            errors.append({"id": sol_id, "detail": "Solicitação não encontrada"})
        elif existing_status == "pendente":
            # A#9: pendente e fora dos travados = outra decisão em curso segura a linha.
            errors.append(
                {
                    "id": sol_id,
                    "code": "busy",
                    "detail": "Outra pessoa está decidindo esta solicitação agora; atualize a lista e tente de novo.",
                }
            )
        else:
            errors.append({"id": sol_id, "detail": f"Status já é '{existing_status}'"})

    return errors


@retry_on_deadlock(operation="solicitacao.approve")
def approve_solicitacao(
    solicitacao: Solicitacao,
    user: Usuario,
    request: Any,
    justificativa: str = "",
    confirmar_alertas: Collection[str] = (),
) -> ApprovalResult:
    """
    Approve a single solicitacao.

    Args:
        solicitacao: The solicitacao to approve
        user: The user performing the approval
        request: The HTTP request (for IP/user-agent logging)
        justificativa: Optional justification text

    Returns:
        ApprovalResult with operation details

    Raises:
        ValidationAPIError: If solicitacao is not pending, or if any participant has a
            conflict (#1452)
        AlertasAConfirmarError: 409, falta confirmar um choque de horário (RD-01). Só é pedido o que
            ninguém confirmou ou mudou desde a confirmação (`confirmar_alertas`, as chaves)
    """
    client_ip = get_client_ip(request)
    with transaction.atomic():
        solicitacao = Solicitacao.objects.select_for_update().get(pk=solicitacao.pk)
        marcas = _bloquear_decisao_impedida(solicitacao, user, "aprovar")
        autoridade = _autoridade_no_escopo(solicitacao, user, "aprovar")
        if solicitacao.status != "pendente":
            _raise_invalid_status_error(solicitacao)

        # #1452: aprovar é o momento em que o evento passa a ocupar a agenda, e pode ter
        # ficado pendente por dias. Revalidar aqui — o `select_for_update` acima tranca só
        # esta linha, então quem garante exclusão entre solicitações distintas do mesmo
        # formador é o advisory lock por participante dentro do guard.
        guarda = enforce_solicitacao_availability(
            solicitacao, action="approve", confirmar_alertas=confirmar_alertas, por=user.pk
        )

        prev_status = solicitacao.status
        solicitacao.status = "aprovado"
        solicitacao.save()

        # #GAP-5: aprovar torna o evento ocupante — invalida o cache consultivo dos
        # participantes (o signal de Solicitacao só bumpa o criador).
        _invalidate_participants_availability_cache(solicitacao)

        # Persist AuditLog
        AuditLog.objects.create(
            usuario=user,
            action=AuditLog.Action.APPROVE,
            model_name="Solicitacao",
            details={
                "solicitacao_id": solicitacao.id,
                "prev_status": prev_status,
                "new_status": solicitacao.status,
                "justificativa": justificativa,
                "ip_address": client_ip,
                "user_agent": request.META.get("HTTP_USER_AGENT", "")[:200],
                **_decision_details(solicitacao, user, autoridade, marcas),
                **_detalhes_dos_choques(guarda),
            },
        )

        logger.info(
            "solicitacao_approved",
            extra={
                "event": "solicitacao_approved",
                "user_id": user.id,
                "solicitation_id": solicitacao.id,
                "action": "approve",
                "ip_address": client_ip,
                "user_agent": request.META.get("HTTP_USER_AGENT", "")[:200],
                "timestamp": timezone.now().isoformat(),
            },
        )

    return ApprovalResult(
        success=True,
        solicitacao=solicitacao,
        prev_status=prev_status,
        new_status="aprovado",
        message="Solicitação aprovada com sucesso.",
    )


def aprovar_se_a_compra_chegou(solicitacao: Solicitacao) -> bool:
    """Decisão do Projeto (17/12/2026): o pendente que só esperava por falta de compra aprova sozinho.

    Chamar na edição, dentro da transação e depois da checagem de agenda, só para o evento que estava
    pendente num projeto NAO_SUPER antes dela. Aprova quando, com o evento já gravado: o par município+projeto
    está liberado (a regra de hoje, não só a do par que a edição mudou), a última marca `sem_compra` do
    registro é verdadeira (a causa do pendente era a compra), ninguém decidiu (sem `APPROVE` nem `REJECT`: a
    reprovada reenviada fica de fora) e o evento nunca esteve em projeto SUPER. Essa última prova vem do
    `fluxo_do_projeto` que o `AuditLog` grava na criação (obrigatório: o `CREATE` sem ele é de evento antigo ou
    importado) e, nas edições, no `fluxo_do_projeto_antes` e no `fluxo_do_projeto`; qualquer `SUPER` recusa
    (PA-01: o pendente por ser SUPER não aprova por esta regra). O status vem da mesma regra da criação
    (`resolve_initial_status`).

    É decisão do sistema, como a do evento que nasce aprovado: nenhum `APPROVE`, ninguém vira "quem decidiu"
    (PA-02 segue a olhar só as decisões de pessoa). Quem chama grava `auto_aprovada_por_compra_corrigida` no
    `AuditLog` da edição. Devolve True se aprovou.
    """
    if solicitacao.status != Solicitacao.Status.PENDENTE:
        return False
    liberado = solicitacoes_com_par_liberado(Solicitacao.objects.filter(pk=solicitacao.pk)).exists()
    if resolve_initial_status(projeto=solicitacao.projeto, sem_compra=not liberado).status != "aprovado":
        return False
    registros = AuditLog.objects.filter(model_name="Solicitacao", details__solicitacao_id=solicitacao.pk)
    if registros.filter(action__in=(AuditLog.Action.APPROVE, AuditLog.Action.REJECT)).exists():
        return False
    marcas = registros.filter(action__in=(AuditLog.Action.CREATE, AuditLog.Action.UPDATE))
    ultima_marca = (
        marcas.filter(details__has_key="sem_compra")
        .order_by("-created_at", "-pk")
        .values_list("details__sem_compra", flat=True)
        .first()
    )
    if ultima_marca is not True:
        return False
    if not marcas.filter(action=AuditLog.Action.CREATE, details__has_key="fluxo_do_projeto").exists():
        return False
    if marcas.filter(Q(details__fluxo_do_projeto="SUPER") | Q(details__fluxo_do_projeto_antes="SUPER")).exists():
        return False
    solicitacao.status = Solicitacao.Status.APROVADO
    solicitacao.save(update_fields=["status"])
    _invalidate_participants_availability_cache(solicitacao)
    return True


@retry_on_deadlock(operation="solicitacao.reject")
def reject_solicitacao(
    solicitacao: Solicitacao,
    user: Usuario,
    request: Any,
    justificativa: str = "",
) -> ApprovalResult:
    """
    Reject a single solicitacao.

    Args:
        solicitacao: The solicitacao to reject
        user: The user performing the rejection
        request: The HTTP request (for IP/user-agent logging)
        justificativa: The reason (required, up to `MAX_JUSTIFICATIVA` characters); goes to the AuditLog

    Returns:
        ApprovalResult with operation details

    Raises:
        ValidationAPIError: If the reason is missing or too long, or the solicitacao is not pending
    """
    justificativa = exigir_justificativa(justificativa)
    client_ip = get_client_ip(request)
    with transaction.atomic():
        solicitacao = Solicitacao.objects.select_for_update().get(pk=solicitacao.pk)
        marcas = _bloquear_decisao_impedida(solicitacao, user, "reprovar")
        autoridade = _autoridade_no_escopo(solicitacao, user, "reprovar")
        if solicitacao.status != "pendente":
            _raise_invalid_status_error(solicitacao)

        prev_status = solicitacao.status
        solicitacao.status = "reprovado"
        solicitacao.save()

        # Persist AuditLog
        AuditLog.objects.create(
            usuario=user,
            action=AuditLog.Action.REJECT,
            model_name="Solicitacao",
            details={
                "solicitacao_id": solicitacao.id,
                "prev_status": prev_status,
                "new_status": solicitacao.status,
                "justificativa": justificativa,
                "ip_address": client_ip,
                "user_agent": request.META.get("HTTP_USER_AGENT", "")[:200],
                **_decision_details(solicitacao, user, autoridade, marcas),
            },
        )

        logger.info(
            "solicitacao_rejected",
            extra={
                "event": "solicitacao_rejected",
                "user_id": user.id,
                "solicitation_id": solicitacao.id,
                "action": "reject",
                "ip_address": client_ip,
                "user_agent": request.META.get("HTTP_USER_AGENT", "")[:200],
                "timestamp": timezone.now().isoformat(),
            },
        )

    return ApprovalResult(
        success=True,
        solicitacao=solicitacao,
        prev_status=prev_status,
        new_status="reprovado",
        message="Solicitação reprovada.",
    )


@retry_on_deadlock(operation="solicitacao.batch_approve")
def batch_approve_solicitacoes(
    ids: list[int],
    user: Usuario,
    request: Any,
    confirmar_alertas: Collection[str] = (),
) -> BatchApprovalResult:
    """
    Approve multiple solicitacoes in batch.

    Args:
        ids: List of solicitacao IDs to approve
        user: The user performing the approval
        request: The HTTP request (for IP/user-agent logging)

    Returns:
        BatchApprovalResult with counts and errors

    Raises:
        ValidationAPIError: If ids is empty or exceeds limit
    """
    if not ids:
        raise ValidationAPIError(
            message="O campo 'ids' é obrigatório.",
            code="ids_required",
        )

    if len(ids) > 100:
        raise ValidationAPIError(
            message="Máximo 100 solicitações por vez.",
            code="batch_limit_exceeded",
        )

    approved = 0
    errors: list[dict[str, Any]] = []
    client_ip = get_client_ip(request)

    with transaction.atomic():
        # Fetch and lock pending solicitacoes to avoid double-approval races
        solicitacoes = list(
            Solicitacao.objects.filter(id__in=ids, status="pendente").select_for_update(skip_locked=True).order_by("id")
        )
        found_ids = {sol.id for sol in solicitacoes}
        autoridade_global, autoridade_fora, no_escopo = _autoridades_do_lote(user, found_ids)
        impedidos = impedimentos(user, Solicitacao.objects.filter(id__in=found_ids))

        errors.extend(_build_batch_status_errors(ids, found_ids))

        # Approve in batch
        for sol in solicitacoes:
            # PA-02 (segregação): item próprio, de autor com conta alterada pelo ator ou editado pelo ator
            # vai para errors[]; o resto do lote segue.
            code = impedidos.get(sol.id)
            if code is not None and not user.is_superuser:
                _log_decisao_impedida(sol, user, code)
                errors.append({"id": sol.id, "code": code, "detail": mensagem_impedida(code, "aprovar")})
                continue

            # Regra do dono (30/09): fora do escopo da aprovadora por vínculo vai para errors[].
            autoridade = autoridade_global if sol.id in no_escopo else autoridade_fora
            if autoridade is None and autoridade_global is not None:
                _log_fora_do_escopo(sol, user)
                errors.append({"id": sol.id, "code": OUT_OF_SCOPE_CODE, "detail": _mensagem_fora_do_escopo("aprovar")})
                continue

            # #1452: cada solicitação é revalidada imediatamente antes de ser aprovada.
            # Como aprovamos em sequência dentro da mesma transação, a checagem da
            # próxima já enxerga as anteriores como aprovadas — é isso que impede um
            # lote de aprovar dois eventos conflitantes do mesmo formador de uma vez.
            # Conflito reprova só aquele item; o resto do lote segue.
            try:
                guarda = enforce_solicitacao_availability(
                    sol, action="batch_approve", confirmar_alertas=confirmar_alertas, por=user.pk
                )
            except (ValidationAPIError, AlertasAConfirmarError) as exc:
                # RD-01: o choque a confirmar (inclusive o que nasce com um aprovado deste mesmo lote) sai
                # com a lista; o resto do lote segue.
                lista = "alertas" if isinstance(exc, AlertasAConfirmarError) else "blocked_participants"
                errors.append(
                    {"id": sol.id, "code": exc.code, "detail": exc.message, lista: exc.details.get(lista, [])}
                )
                continue

            prev_status = sol.status
            sol.status = "aprovado"
            sol.save()

            # #GAP-5: idem approve single — invalida cache consultivo dos participantes.
            _invalidate_participants_availability_cache(sol)

            # PA-05: Individual AuditLog with batch=true
            AuditLog.objects.create(
                usuario=user,
                action=AuditLog.Action.APPROVE,
                model_name="Solicitacao",
                details={
                    "solicitacao_id": sol.id,
                    "prev_status": prev_status,
                    "new_status": "aprovado",
                    "batch": True,
                    "ip_address": client_ip,
                    "user_agent": request.META.get("HTTP_USER_AGENT", "")[:200],
                    **_decision_details(sol, user, autoridade, _marcas(impedidos.get(sol.id))),
                    **_detalhes_dos_choques(guarda),
                },
            )

            logger.info(
                "solicitacao_batch_approved",
                extra={
                    "event": "solicitacao_batch_approved",
                    "user_id": user.id,
                    "solicitacao_id": sol.id,
                    "batch": True,
                    "ip_address": client_ip,
                    "timestamp": timezone.now().isoformat(),
                },
            )

            approved += 1

    return BatchApprovalResult(
        approved_count=approved,
        rejected_count=0,
        errors=errors,
    )


@retry_on_deadlock(operation="solicitacao.batch_reject")
def batch_reject_solicitacoes(
    ids: list[int],
    user: Usuario,
    request: Any,
    justificativa: str = "",
) -> BatchApprovalResult:
    """
    Reject multiple solicitacoes in batch.

    Args:
        ids: List of solicitacao IDs to reject
        user: The user performing the rejection
        request: The HTTP request (for IP/user-agent logging)
        justificativa: The reason (required); the same text goes to the AuditLog of each item

    Returns:
        BatchApprovalResult with counts and errors

    Raises:
        ValidationAPIError: If ids is empty or exceeds limit, or the reason is missing or too long
    """
    if not ids:
        raise ValidationAPIError(
            message="O campo 'ids' é obrigatório.",
            code="ids_required",
        )

    if len(ids) > 100:
        raise ValidationAPIError(
            message="Máximo 100 solicitações por vez.",
            code="batch_limit_exceeded",
        )
    justificativa = exigir_justificativa(justificativa)

    rejected = 0
    errors: list[dict[str, Any]] = []
    client_ip = get_client_ip(request)

    with transaction.atomic():
        # Fetch and lock pending solicitacoes to avoid double-reject races
        solicitacoes = list(
            Solicitacao.objects.filter(id__in=ids, status="pendente").select_for_update(skip_locked=True).order_by("id")
        )
        found_ids = {sol.id for sol in solicitacoes}
        autoridade_global, autoridade_fora, no_escopo = _autoridades_do_lote(user, found_ids)
        impedidos = impedimentos(user, Solicitacao.objects.filter(id__in=found_ids))

        errors.extend(_build_batch_status_errors(ids, found_ids))

        # Reject in batch
        for sol in solicitacoes:
            # PA-02 (segregação): item próprio, de autor com conta alterada pelo ator ou editado pelo ator
            # vai para errors[]; o resto do lote segue.
            code = impedidos.get(sol.id)
            if code is not None and not user.is_superuser:
                _log_decisao_impedida(sol, user, code)
                errors.append({"id": sol.id, "code": code, "detail": mensagem_impedida(code, "reprovar")})
                continue

            # Regra do dono (30/09): fora do escopo da aprovadora por vínculo vai para errors[].
            autoridade = autoridade_global if sol.id in no_escopo else autoridade_fora
            if autoridade is None and autoridade_global is not None:
                _log_fora_do_escopo(sol, user)
                errors.append({"id": sol.id, "code": OUT_OF_SCOPE_CODE, "detail": _mensagem_fora_do_escopo("reprovar")})
                continue

            prev_status = sol.status
            sol.status = "reprovado"
            sol.save()

            # PA-05: Individual AuditLog with batch=true
            AuditLog.objects.create(
                usuario=user,
                action=AuditLog.Action.REJECT,
                model_name="Solicitacao",
                details={
                    "solicitacao_id": sol.id,
                    "prev_status": prev_status,
                    "new_status": "reprovado",
                    "justificativa": justificativa,
                    "batch": True,
                    "ip_address": client_ip,
                    "user_agent": request.META.get("HTTP_USER_AGENT", "")[:200],
                    **_decision_details(sol, user, autoridade, _marcas(impedidos.get(sol.id))),
                },
            )

            logger.info(
                "solicitacao_batch_rejected",
                extra={
                    "event": "solicitacao_batch_rejected",
                    "user_id": user.id,
                    "solicitacao_id": sol.id,
                    "batch": True,
                    "ip_address": client_ip,
                    "timestamp": timezone.now().isoformat(),
                },
            )

            rejected += 1

    return BatchApprovalResult(
        approved_count=0,
        rejected_count=rejected,
        errors=errors,
    )
