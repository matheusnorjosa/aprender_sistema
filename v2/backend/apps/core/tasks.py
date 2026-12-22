"""
Celery Tasks — Google Calendar Sync

preview_then_apply_gcal: Task assíncrono que:
  1. Roda --dry-run --json para preview
  2. Se total > 0, roda efetivo sem --dry-run
  3. Retorna resultado final

Agendamento via CELERY_BEAT_SCHEDULE no settings.py:
  - Executar a cada 5 minutos
  - Janela padrão: 90 dias atrás até 180 dias à frente
"""

# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportMissingParameterType=false, reportAttributeAccessIssue=false, reportReturnType=false, reportArgumentType=false, reportUntypedBaseClass=false, reportMissingTypeArgument=false, reportOptionalMemberAccess=false, reportCallIssue=false, reportUntypedFunctionDecorator=false, reportMissingTypeStubs=false, reportGeneralTypeIssues=false, reportFunctionMemberAccess=false

from __future__ import annotations

import json
import logging
import sys
from datetime import date
from functools import partial
from io import StringIO
from typing import Any

from django.core.management import call_command
from django.db import InterfaceError, OperationalError

from celery import shared_task  # type: ignore[attr-defined]

logger = logging.getLogger(__name__)


@shared_task(bind=True)
def debug_task(self: Any) -> str:
    """
    Debug task para testar o setup do Celery.

    Uso:
        from apps.core.tasks import debug_task
        debug_task.delay()

    Returns:
        str: "ok"
    """
    logger.debug(f"Request: {self.request!r}")
    return "ok"


@shared_task
def purge_import_job_artifacts() -> dict[str, Any]:
    """LGPD retencao/minimizacao (arts. 6-III/16): expurga os artefatos de PII de
    ImportJobs antigos.

    Apos `IMPORT_JOB_ARTIFACT_RETENTION_DAYS` (default 90), remove do storage o
    arquivo submetido e limpa `pendencias` + `error_traceback` (que podem carregar
    CPF/e-mail/nome de linhas rejeitadas), MANTENDO a linha do job — a metadata
    operacional (quem/quando/status/contagens) fica para a trilha (art. 37).
    Idempotente. Registrada no CELERY_BEAT_SCHEDULE (diaria, 03:00).
    """
    from datetime import timedelta

    from django.conf import settings
    from django.utils import timezone

    from apps.core.models import AuditLog, ImportJob
    from apps.core.services.audit import registrar_auditoria

    days = int(getattr(settings, "IMPORT_JOB_ARTIFACT_RETENTION_DAYS", 90))
    cutoff = timezone.now() - timedelta(days=days)

    purged = 0
    for job in ImportJob.objects.filter(created_at__lt=cutoff).iterator():
        tem_pii = bool(job.file) or bool(job.pendencias) or bool(job.error_traceback)
        if not tem_pii:
            continue  # ja expurgado — idempotente
        if job.file:
            job.file.delete(save=False)  # apaga do storage e limpa o FileField
        job.pendencias = {}
        job.error_traceback = ""
        job.save(update_fields=["file", "pendencias", "error_traceback", "updated_at"])
        purged += 1

    if purged:
        registrar_auditoria(
            actor=None,
            action=AuditLog.Action.IMPORT_ARTIFACT_PURGE,
            model_name="ImportJob",
            details={"purged": purged, "retention_days": days, "cutoff": cutoff.isoformat()},
            imediato=True,
        )

    logger.info("purge_import_job_artifacts: %d job(s) expurgado(s) (retencao=%dd)", purged, days)
    return {"purged": purged, "retention_days": days}


@shared_task
def purge_old_audit_logs() -> dict[str, Any]:
    """LGPD retencao/minimizacao (arts. 6-III/16): expurga entradas de AuditLog mais
    antigas que AUDITLOG_RETENTION_DAYS.

    A trilha acumula ip_address/user_agent/CPF-as-username indefinidamente; manter para
    sempre tensiona a minimizacao. O prazo (default 5 anos; Marco Civil exige >= 6 meses
    p/ logs de acesso) equilibra accountability e minimizacao. NAO se auto-audita (seria
    recursivo) — registra o resultado no log do servidor. Agendada semanalmente.
    """
    from datetime import timedelta

    from django.conf import settings
    from django.utils import timezone

    from apps.core.models import AuditLog

    days = int(getattr(settings, "AUDITLOG_RETENTION_DAYS", 1825))
    cutoff = timezone.now() - timedelta(days=days)
    deleted, _ = AuditLog.objects.filter(created_at__lt=cutoff).delete()
    logger.info("purge_old_audit_logs: %d registro(s) expurgado(s) (retencao=%dd)", deleted, days)
    return {"deleted": deleted, "retention_days": days}


@shared_task
def apagar_nomes_de_visitantes() -> dict[str, int]:
    """LGPD (decisão de 21/12/2026): um ano depois da visita da Expedição, o nome do visitante some; ficam o cargo e
    o município. Visita sem data conta do dia em que foi registrada. Idempotente. Diária, 03:30."""
    from django.db.models import Q
    from django.utils import timezone

    from apps.core.models import VisitanteExpedicao
    from apps.core.serializers.relacionamento import GUARDA_DO_NOME

    limite = timezone.localdate() - GUARDA_DO_NOME
    vencidas = Q(visita__data__lte=limite) | Q(visita__data__isnull=True, visita__created_at__date__lte=limite)
    apagados = VisitanteExpedicao.objects.filter(vencidas).exclude(nome="").update(nome="")
    logger.info("apagar_nomes_de_visitantes: %d nome(s) apagado(s)", apagados)
    return {"apagados": apagados}


@shared_task(name="apps.core.tasks.probe_google_credentials")
def probe_google_credentials() -> dict[str, int]:
    """Verificação DIÁRIA das credenciais Google (#2039): força o refresh de cada uma.

    Credencial morta (refresh token revogado/vencido) só aparecia quando um publish falhava — em
    prod, 2 de 3 estavam mortas havia meses. Aqui: sucesso → mantém; `invalid_grant` → o refresh
    remove a credencial e audita (`GOOGLE_DISCONNECT`, `status=auto_removed`), e a pessoa passa a
    ver `reconnect_required` no status; rede/5xx → só loga, mantém (não prova que morreu).
    Registrada no beat (config/celery.py, 05:00).
    """
    from apps.core.models import GoogleOAuthCredential
    from apps.core.services.oauth.token_manager import refresh_access_token_safe

    resumo = {"ok": 0, "removed": 0, "errors": 0}
    # Pessoa desligada: o refresh diário só manteria vivo um token sem uso (e ela não entra no aviso).
    for cred in GoogleOAuthCredential.objects.filter(user__is_active=True):
        try:
            refresh_access_token_safe(cred, force=True)
            resumo["ok"] += 1
        except Exception as exc:
            if GoogleOAuthCredential.objects.filter(pk=cred.pk).exists():
                resumo["errors"] += 1
                # Sem e-mail nem token no log: só ids e o tipo do erro.
                logger.warning(
                    "probe_google_credentials: credencial #%s (usuario #%s) mantida; refresh falhou (%s)",
                    cred.pk,
                    cred.user_id,
                    type(exc).__name__,
                )
            else:
                resumo["removed"] += 1

    nivel = logging.WARNING if resumo["removed"] or resumo["errors"] else logging.INFO
    logger.log(nivel, "probe_google_credentials: %s", resumo)
    return resumo


@shared_task(name="apps.core.tasks.auditar_funcoes_setor")
def auditar_funcoes_setor() -> dict[str, list[list[str]]]:
    """Auditoria DIÁRIA das funções do setor (LIB-64 PR 2): acusa mudança por fora da tela.

    Compara as funções de cada gerência com a última versão registrada (`FuncoesSetorVersao`). Diferença,
    ou gerência sem versão, sai como ERROR no log (e no Sentry, quando há DSN) e vira notificação interna para
    cada superusuário ativo (`notificar_superusuarios`, uma por divergência), só com o nome interno da gerência. Quem muda as funções grava a versão junto (serviço `funcoes_setor`, migração com versão).
    Registrada no beat (config/celery.py, 07:00). O `rbac_diff --auditar` faz a mesma conta.

    LIB-64 PR 3 (decisão A11 do dono, 02/12/2026): acusa também as travas violadas (`travas_violadas`: técnica,
    aprovar, Integra e publicar onde não podem estar), com aviso próprio. A trava leva o número da versão: corrigida
    e gravada de novo (outra versão), avisa de novo.
    """
    from django.db.models import Max

    from apps.core.models import Gerencia
    from apps.core.services.funcoes_setor import divergencias_de_versao, notificar_superusuarios, travas_violadas

    versoes = dict(Gerencia.objects.annotate(n=Max("versoes_funcoes__numero")).values_list("nome", "n"))
    divergencias = divergencias_de_versao()
    travas = [
        [nome, f"{tipo}, {detalhe}, versão {versoes.get(nome)}"]
        for tipo, linhas in travas_violadas().items()
        for nome, detalhe in linhas
    ]
    if divergencias:
        logger.error(
            "auditar_funcoes_setor: funções do setor mudaram por fora da versão registrada: %s",
            "; ".join(f"{nome} ({motivo})" for nome, motivo in divergencias),
        )
    if travas:
        logger.error(
            "auditar_funcoes_setor: permissão travada onde não pode estar: %s",
            "; ".join(f"{nome} ({motivo})" for nome, motivo in travas),
        )
    if divergencias or travas:
        notificar_superusuarios(divergencias, travas)
    else:
        logger.info("auditar_funcoes_setor: funções de todas as gerências batem com a última versão")
    return {"divergencias": divergencias + travas}


@shared_task
def gcal_sync_task() -> None:
    """
    DEPRECATED: Tarefa stub para sincronização com Google Calendar.

    Esta task não está em uso. A sincronização real é feita via:
    - preview_then_apply_gcal (Celery beat automático)
    - task_publish_solicitacao_to_gcal (publicação individual)
    - /pre-agenda UI (governança manual)

    Mantida para backwards compatibility. Não implementar lógica aqui.

    Returns:
        None
    """
    logger.warning("gcal_sync_task is deprecated and does nothing. Use preview_then_apply_gcal instead.")
    pass


# Mensagens de erro GCal gravadas na Solicitacao (a pessoa lê na tela): dizem COMO resolver.
_MSG_CREDENCIAL_GOOGLE = "Sua conexão com o Google expirou ou foi removida. Conecte sua conta Google de novo."
_MSG_SEM_ACESSO_CALENDARIO = (
    "O Google recusou o acesso ao calendário da organização (sem permissão de edição ou calendário "
    "não compartilhado com sua conta). Peça ao Controle o compartilhamento com «Fazer alterações nos eventos»."
)
_MSG_ADOTADO_NAO_ACHADO_NO_CANCELAR = (
    "O evento não foi achado no Google pelo Event ID guardado (pode ter sido apagado de vez ou estar em outro "
    "calendário). Nada foi marcado e o evento não foi cancelado na agenda. Confira no Google Agenda; se ele não "
    "existe mais, use Tirar só do Google (na Pré-agenda, o botão Remover do Google Agenda)."
)
# Sem prazo curto: o limite de uso diário também abre o disjuntor (rodada 2 da revisão do DEF-32 PR 2).
_MSG_DISJUNTOR_ABERTO = (
    "O Google Agenda falhou várias vezes seguidas, e o sistema pausou as chamadas. Tente de novo mais tarde."
)
_MSG_LIMITE_DO_GOOGLE = "O Google Agenda limitou os pedidos por um tempo. Tente de novo em alguns minutos."
_MSG_LIMITE_DE_USO_DO_GOOGLE = "O Google Agenda atingiu o limite de uso; tente de novo mais tarde ou amanhã."
_MSG_PUBLICACAO_SEM_APROVACAO = (
    "A publicação não foi feita porque o evento deixou de estar aprovado. Aprove de novo e publique."
)
_MSG_PUBLICACAO_NAO_CONFIRMADA = "O Google não confirmou a publicação. Publique de novo."
_MSG_SEM_OPERADOR = "Publicação sem operador identificado. Publique de novo pela tela."
_MSG_NOVA_TENTATIVA_EVENTO_MUDOU = (
    "A nova tentativa automática não foi feita porque o evento mudou. Confira o evento e publique de novo pela tela."
)
_MSG_NOVA_TENTATIVA_EVENTO_TERMINOU = (
    "A nova tentativa automática não foi feita: o evento já terminou e não vai mais ao Google."
)
_MSG_NOVA_TENTATIVA_CANCELADO_NA_AGENDA = (
    "A nova tentativa automática não foi feita: o evento foi cancelado na agenda e não vai mais ao Google."
)
_MSG_NOVA_TENTATIVA_DESISTIU = (
    "O Google Agenda seguiu falhando e o sistema parou de tentar sozinho. Publique de novo mais tarde."
)
_MSG_NOVA_TENTATIVA_EVENTO_JA_NO_GOOGLE = (
    "O Google Agenda estava fora do ar. Confira o evento e publique de novo pela tela."
)
_MSG_RENOVACAO_PASSAGEIRA = "Não foi possível falar com o Google para renovar o acesso. Tente de novo daqui a pouco."
_MSG_RENOVACAO_PASSAGEIRA_NO_PUBLICAR = (
    "Não foi possível falar com o Google para renovar o acesso. Publique de novo daqui a pouco."
)
_MSG_RENOVACAO_SEM_SAIDA = "Não foi possível renovar o acesso ao Google. Avise o suporte."


def _friendly_gcal_error(error: BaseException) -> str:
    """Texto acionável para `gcal_last_error`; o erro cru vai para o AuditLog."""
    from apps.core.services.gcal.circuit_breaker import (
        CircuitBreakerError,
        limite_de_uso_do_google,
        limite_do_google,
    )
    from apps.core.services.oauth.token_manager import FalhaPassageiraAoRenovarToken

    if isinstance(error, CircuitBreakerError):
        return _MSG_DISJUNTOR_ABERTO
    if isinstance(error, FalhaPassageiraAoRenovarToken):  # rede ou 5xx do endpoint de token: o cru não diz nada
        return _MSG_RENOVACAO_PASSAGEIRA
    from apps.core.services.gcal.sync import CriacaoNaoFeita

    if isinstance(error, CriacaoNaoFeita):  # reexecução que só cria achou o evento já no Google
        return _MSG_NOVA_TENTATIVA_EVENTO_JA_NO_GOOGLE
    if limite_de_uso_do_google(error):  # cota diária ou limite de uso: volta em horas, não em minutos
        return _MSG_LIMITE_DE_USO_DO_GOOGLE
    if limite_do_google(error):  # 403 de cota ou 429: esperar resolve; pedir compartilhamento, não
        return _MSG_LIMITE_DO_GOOGLE
    status = getattr(getattr(error, "resp", None), "status", None)
    if str(status) in ("403", "404"):
        return _MSG_SEM_ACESSO_CALENDARIO
    return str(error)[:500]


def _pedido_ainda_vale(s: Any, pedido: str | None, estado: str) -> bool:
    """A tarefa pode agir sobre a linha `s`, lida sob a trava? (DEF-32)

    Só se o identificador da mensagem é o que a entrada gravou na linha (`pedir_operacao_gcal`) e a linha está
    no `estado` em que o pedido a deixou. Outro identificador = pedido superado por um mais novo, ou desfeito
    pelo rollback da entrada. Mesmo identificador em outro estado = a mensagem foi entregue de novo depois de
    concluída.

    Sem identificador (mensagem antiga ou chamada direta), só linha que nunca teve pedido. Aí publicar e cancelar
    (PENDING) agem em qualquer estado, como antes do campo; a nova tentativa (ERROR) sempre exigiu a linha em ERROR.
    """
    if pedido is None:
        return not s.gcal_pedido and (estado == "PENDING" or s.gcal_status == estado)
    return s.gcal_pedido == pedido and s.gcal_status == estado


def _pedido_superado(solicitation_id: int, pedido: str | None, estado: str) -> Any | None:
    """A guarda do pedido antes de montar o cliente OAuth (TD-N1, DEF-32 PR 2), que pode renovar o token do operador.

    Lê a linha sob trava, como a guarda do corpo: a mensagem pode chegar antes do commit da entrada (o `.delay` roda
    dentro da transação dela), e uma leitura sem trava daria SKIP falso. Devolve a linha quando o pedido não vale
    mais; None quando vale ou quando a linha sumiu. A guarda que decide continua sob a trava do corpo.
    """
    from django.db import transaction

    from apps.core.models import Solicitacao

    with transaction.atomic():
        s = Solicitacao.objects.select_for_update().filter(id=solicitation_id).first()
    if s is None or _pedido_ainda_vale(s, pedido, estado):
        return None
    return s


def _pedido_sem_efeito(s: Any) -> dict[str, Any]:
    """Resultado da tarefa que não agiu: sem chamar a Agenda do Google e sem gravar na linha.

    No modo OAuth a guarda roda também antes de montar o cliente (`_pedido_superado`); só o pedido que chega entre
    as duas leituras deixa o cliente montado, e isso pode ter renovado o token do operador.
    """
    logger.info(
        "gcal: pedido superado ou já concluído para a Solicitacao #%s (gcal_status=%s); nada a fazer",
        s.id,
        s.gcal_status,
    )
    return {
        "action": "SKIP",
        "solicitation_id": s.id,
        "external_event_id": s.external_event_id,
        "summary": f"Solicitação #{s.id}: pedido superado ou já concluído ({s.gcal_status}), nada a fazer",
        "error": None,
    }


def _mark_gcal_error(
    solicitation_id: int,
    message: str,
    *,
    raw_error: str,
    operator: Any = None,
    operation: str = "publish",
    dry_run: bool,
    apply_blocked: bool = False,
    pedido: str | None = None,
    desfaz_cancelado_na_agenda: bool = False,
    estado: str = "PENDING",
) -> None:
    """Tira a linha de PENDING: marca ERROR com `message` e audita o erro cru.

    `estado`: onde o pedido deixou a linha. PENDING para publicar e cancelar; ERROR para a nova tentativa, que
    regrava o texto do erro da linha que o publicar já marcou (ART-22 e).

    `desfaz_cancelado_na_agenda` (CON-08): o Cancelar não escreveu nada no Google, então a marca gravada no pedido
    sai junto, sob a mesma trava e a mesma guarda do pedido (`details.cancelado_na_agenda_desfeito`). A ocupação da
    agenda não muda: a marca sem o Cancelar confirmado nunca a liberou (`cancelado_confirmado_q`, revisão da
    rodada 6).

    publish/resync/cancel marcam PENDING antes de enfileirar; se a task sai sem marcar, a linha
    fica PENDING para sempre (publicar some da tela e a edição fica bloqueada). `mark_gcal` não
    toca em `external_event_id`, então a linha segue re-tentável.

    DEF-32: a marca relê a linha sob trava, em transação própria, e só grava (a linha e o AuditLog) se o
    `pedido` da tarefa ainda vale em PENDING (`_pedido_ainda_vale`). A falha de um pedido superado, ou de
    uma mensagem entregue de novo depois de concluída, não escreve por cima do resultado de outra operação.
    Se a gravação falha, o erro sobe: engolido, deixava a linha em PENDING sem ninguém para tirá-la de lá.

    No dry-run não grava nada: a prévia não marca PENDING, e ERROR (ou AuditLog) numa linha que
    pode estar publicada seria efeito colateral de uma simulação. O erro volta só no resultado.
    `dry_run` é obrigatório: esquecê-lo numa saída nova vira TypeError, não uma escrita silenciosa.
    """
    from django.db import transaction

    from apps.core.models import AuditLog, Solicitacao

    # Todas as saídas com erro da publicação, do cancelamento e da nova tentativa passam por aqui. A task
    # devolve o erro em vez de levantá-lo (o Celery a conta como sucesso e `task_failure` não dispara), então o
    # log é o único aviso fora do banco. Só o id: o erro cru já vai no traceback e no AuditLog.
    logger.error(
        "gcal %s falhou na Solicitacao #%s", operation, solicitation_id, exc_info=sys.exc_info()[0] is not None
    )
    if dry_run:
        return
    with transaction.atomic():
        try:
            s = Solicitacao.objects.select_for_update().get(id=solicitation_id)
        except Solicitacao.DoesNotExist:
            return
        if not _pedido_ainda_vale(s, pedido, estado):
            return
        details: dict[str, Any] = {
            "solicitacao_id": s.id,
            "operation": operation,
            "error": raw_error[:500],
            "dry_run": dry_run,
            "apply_blocked": apply_blocked,
            "pedido": pedido,
        }
        if desfaz_cancelado_na_agenda:
            s.cancelado_na_agenda = False
            s.save(update_fields=["cancelado_na_agenda"])
            details["cancelado_na_agenda_desfeito"] = True
        s.mark_gcal(status=Solicitacao.GCalStatus.ERROR, payload_hash=None, error=message)
        AuditLog.objects.create(
            usuario=operator,
            action=AuditLog.Action.PUBLISH_GCAL_ERROR,
            model_name="Solicitacao",
            details=details,
        )


# DEF-32: OperationalError ou InterfaceError que escapa da tarefa (na prática, a marca de ERROR que falha por queda
# de conexão ou statement timeout de 30 s em produção; deadlock é raro) faz o Celery rodar a tarefa de novo, e a
# nova execução passa pela guarda do pedido. DEF-32 PR 2: as esperas crescem sem sorteio (60, 120, 240, 480, 600 e
# 600 s, cerca de 35 min), e a tarefa não grava STARTED: a gravação vinha antes do corpo e, com o banco fora, o
# Celery confirmava a mensagem sem rodar a tarefa. Agora o primeiro acesso ao banco é o da tarefa, e a falha vira
# repetição. Outro erro de banco na marca termina em falha e deixa a linha PENDING, como o banco fora além das
# repetições. Limites em gcal.spec.md.
_FALHAS_DE_BANCO_QUE_REPETEM = (OperationalError, InterfaceError)
_REPETICAO_EM_FALHA_DE_BANCO: dict[str, Any] = {
    "track_started": False,
    "retry_backoff": 60,
    "retry_backoff_max": 600,
    "retry_jitter": False,
    "max_retries": 6,
}


# ISS-1970: publicar, cancelar e cancelar na agenda (CON-08) só confirmam a mensagem depois de terminar
# (`acks_late`), e o processo do worker que morre no meio a devolve à fila na hora (`reject_on_worker_lost`). Se o
# servidor inteiro cai, a mensagem volta quando vence o prazo do Redis (`visibility_timeout`, 1 h). Só nestas três,
# que têm a guarda do pedido: a segunda entrega não regrava o que já foi gravado; se o processo morreu entre a
# escrita no Google e o commit, ela escreve de novo no mesmo evento (sem duplicar; o e-mail pode se repetir; no
# cancelar na agenda, o título já marcado dá SKIP). Global segue desligado.
@shared_task(
    name="apps.core.tasks.task_publish_solicitacao_to_gcal",
    autoretry_for=_FALHAS_DE_BANCO_QUE_REPETEM,
    acks_late=True,
    reject_on_worker_lost=True,
    **_REPETICAO_EM_FALHA_DE_BANCO,
)
def task_publish_solicitacao_to_gcal(
    solicitation_id: int,
    dry_run: bool = False,
    apply_blocked: bool = False,
    operator_user_id: int | None = None,
    pedido: str | None = None,
) -> dict[str, Any]:
    """
    Publica uma Solicitacao no Google Calendar (via Celery).

    OAuth Phase 3: Aceita operator_user_id para autenticação OAuth.

    Args:
        solicitation_id: ID da Solicitacao a publicar
        dry_run: Se True, não persiste mudanças no DB/Calendar
        apply_blocked: Se True, aplica mesmo sem GCAL_CLIENT configurado
        operator_user_id: ID do usuário operador (OAuth mode)
        pedido: identificador gravado pela entrada (`pedir_operacao_gcal`); a tarefa só age se ele ainda
            for o da linha e ela estiver PENDING (`_pedido_ainda_vale`). Sem ele, só linha que nunca teve pedido.

    Returns:
        dict: {
            "action": str (CREATE/UPDATE/DELETE/ADOPT/SKIP/ERROR),
            "solicitation_id": int,
            "external_event_id": str | None,
            "summary": str,
            "error": str | None
        }
    """
    from django.conf import settings

    from apps.core.models import AuditLog, Solicitacao, Usuario
    from apps.core.services.gcal_sync_service import apply_one_solicitacao

    # OAuth Phase 3: Verificar modo OAuth e criar cliente se necessário
    auth_mode = getattr(settings, "GCAL_AUTH_MODE", "service_account")
    client = None
    operator = None
    google_email = None

    if auth_mode == "oauth":
        # OAuth mode requer operator_user_id — também no dry-run, que só não ESCREVE: sem o cliente
        # do operador ele caía na service account, que não existe em prod. Toda saída cedo marca
        # ERROR (nunca PENDING eterno), exceto no dry-run (ver _mark_gcal_error).
        if operator_user_id is None:
            _mark_gcal_error(
                solicitation_id,
                _MSG_SEM_OPERADOR,
                raw_error="missing_operator_user_id",
                dry_run=dry_run,
                apply_blocked=apply_blocked,
                pedido=pedido,
            )
            return {
                "action": "ERROR",
                "solicitation_id": solicitation_id,
                "external_event_id": None,
                "summary": "OAuth mode requer operator_user_id",
                "error": "missing_operator_user_id",
            }

        # TD-N1: montar o cliente pode renovar o token; o pedido que não vale mais não chega lá. A prévia não passa
        # pela guarda.
        if not dry_run and (superado := _pedido_superado(solicitation_id, pedido, Solicitacao.GCalStatus.PENDING)):
            return _pedido_sem_efeito(superado)

        try:
            # Carregar usuário operador
            operator = Usuario.objects.get(id=operator_user_id)

            # Criar cliente OAuth
            from apps.core.services.gcal_client_factory import get_oauth_client_for_user

            client, _ = get_oauth_client_for_user(operator)
            google_email = client.credential.google_email

        except Usuario.DoesNotExist:
            _mark_gcal_error(
                solicitation_id,
                f"Usuário operador #{operator_user_id} não encontrado.",
                raw_error="operator_not_found",
                dry_run=dry_run,
                apply_blocked=apply_blocked,
                pedido=pedido,
            )
            return {
                "action": "ERROR",
                "solicitation_id": solicitation_id,
                "external_event_id": None,
                "summary": f"Usuário operador #{operator_user_id} não encontrado",
                "error": "operator_not_found",
            }
        except ValueError as e:
            # Sem credencial, ou refresh token revogado (invalid_grant)
            _mark_gcal_error(
                solicitation_id,
                _MSG_CREDENCIAL_GOOGLE,
                raw_error=str(e),
                operator=operator,
                dry_run=dry_run,
                apply_blocked=apply_blocked,
                pedido=pedido,
            )
            return {
                "action": "ERROR",
                "solicitation_id": solicitation_id,
                "external_event_id": None,
                "summary": str(e),
                "error": "oauth_credential_missing",
            }
        except Exception as e:
            from apps.core.services.oauth.token_manager import FalhaPassageiraAoRenovarToken

            # Rede ou 5xx ao renovar o token (FalhaPassageiraAoRenovarToken): texto próprio, que manda publicar de novo
            _mark_gcal_error(
                solicitation_id,
                (
                    _MSG_RENOVACAO_PASSAGEIRA_NO_PUBLICAR
                    if isinstance(e, FalhaPassageiraAoRenovarToken)
                    else _friendly_gcal_error(e)
                ),
                raw_error=str(e),
                operator=operator,
                dry_run=dry_run,
                apply_blocked=apply_blocked,
                pedido=pedido,
            )
            return {
                "action": "ERROR",
                "solicitation_id": solicitation_id,
                "external_event_id": None,
                "summary": str(e),
                "error": "oauth_client_error",
            }

    try:
        from django.db import transaction

        # #1726: lock de linha + atomic — evita lost-update entre publish/cancel concorrentes
        # do mesmo evento (o corpo re-lê a Solicitacao e persiste os campos de sync). O
        # `except` de erro fica FORA deste bloco, para marcar ERROR mesmo após rollback.
        with transaction.atomic():
            # Buscar solicitação (com lock de linha). A prévia não escreve na linha: sem lock, ela
            # não segura publish/cancel/edição reais enquanto espera o Google.
            qs = Solicitacao.objects.all() if dry_run else Solicitacao.objects.select_for_update()
            s = qs.get(id=solicitation_id)

            # DEF-32: a prévia não grava e não passa pela guarda.
            if not dry_run and not _pedido_ainda_vale(s, pedido, Solicitacao.GCalStatus.PENDING):
                return _pedido_sem_efeito(s)

            # Rodada 5 da revisão do DEF-32 PR 2: a reexecução automática (banco fora, até ~35 min depois) segue a
            # regra da nova tentativa. O evento que já está no Google volta para a pessoa; sem id, só cria.
            reexecucao = not dry_run and bool(task_publish_solicitacao_to_gcal.request.retries)
            if reexecucao and s.external_event_id:
                s.mark_gcal(status=Solicitacao.GCalStatus.ERROR, error=_MSG_NOVA_TENTATIVA_EVENTO_JA_NO_GOOGLE)
                AuditLog.objects.create(
                    usuario=operator,
                    action=AuditLog.Action.PUBLISH_GCAL_ERROR,
                    model_name="Solicitacao",
                    details={
                        "solicitacao_id": s.id,
                        "operation": "publish",
                        "error": "reexecucao_com_evento_no_google",
                        "dry_run": dry_run,
                        "apply_blocked": apply_blocked,
                        "pedido": pedido,
                    },
                )
                return {
                    "action": "ERROR",
                    "solicitation_id": s.id,
                    "external_event_id": s.external_event_id,
                    "summary": f"Solicitação #{s.id}: reexecução com o evento já no Google, nada escrito",
                    "error": "reexecucao_com_evento_no_google",
                }

            # Aplicar publicação (com cliente OAuth se disponível)
            outcome = apply_one_solicitacao(
                s, dry_run=dry_run, apply_blocked=apply_blocked, client=client, somente_criar=reexecucao
            )

            # DEF-32: a tarefa que agiu sobre um pedido não deixa a linha em PENDING. O SKIP do sync não grava
            # nada: o reaplicar sem mudança (hash igual) volta a PUBLISHED com o mesmo hash; o evento que
            # deixou de estar aprovado e não tem id, ou que o Google não confirmou, vira ERROR com o motivo.
            if (
                pedido is not None
                and not dry_run
                and outcome.action == "SKIP"
                and s.gcal_status == Solicitacao.GCalStatus.PENDING
            ):
                if s.status == "aprovado" and s.external_event_id:
                    s.mark_gcal(status=Solicitacao.GCalStatus.PUBLISHED, payload_hash=s.gcal_payload_hash, error="")
                else:
                    s.mark_gcal(
                        status=Solicitacao.GCalStatus.ERROR,
                        error=(
                            _MSG_PUBLICACAO_NAO_CONFIRMADA if s.status == "aprovado" else _MSG_PUBLICACAO_SEM_APROVACAO
                        ),
                    )

            # Criar AuditLog (apenas se não for dry_run)
            if not dry_run:
                audit_details = {
                    "solicitacao_id": s.id,
                    "action": outcome.action,
                    "external_event_id": outcome.external_event_id,
                    "summary": outcome.summary,
                    "dry_run": dry_run,
                    "apply_blocked": apply_blocked,
                    "pedido": pedido,
                }

                # OAuth Phase 3: Incluir google_email no AuditLog se disponível
                if google_email:
                    audit_details["google_email"] = google_email
                    audit_details["operator_user_id"] = operator_user_id

                AuditLog.objects.create(
                    usuario=operator,  # OAuth: registrar operador; service_account: None
                    action=AuditLog.Action.PUBLISH_GCAL,
                    model_name="Solicitacao",
                    details=audit_details,
                )

        return {
            "action": outcome.action,
            "solicitation_id": outcome.solicitation_id,
            "external_event_id": outcome.external_event_id,
            "summary": outcome.summary,
            "error": None,
        }

    except Solicitacao.DoesNotExist:
        return {
            "action": "ERROR",
            "solicitation_id": solicitation_id,
            "external_event_id": None,
            "summary": f"Solicitação #{solicitation_id} não encontrada",
            "error": "DoesNotExist",
        }
    except Exception as e:
        from apps.core.services.gcal.circuit_breaker import CircuitBreakerError

        # Marca ERROR com texto acionável (403/404 do Google = sem acesso ao calendário);
        # o erro cru vai para o AuditLog. No dry-run, nenhum dos dois. Vem ANTES de enfileirar a nova
        # tentativa (DEF-32): ela só age sobre linha em ERROR, e a fila fora do ar não pode impedir a marca.
        _mark_gcal_error(
            solicitation_id,
            _friendly_gcal_error(e),
            raw_error=str(e),
            operator=operator,
            dry_run=dry_run,
            apply_blocked=apply_blocked,
            pedido=pedido,
        )

        # #1541: se o publish caiu porque o circuit breaker do GCal está ABERTO,
        # enfileira o auto-retry que espera o breaker fechar. A task
        # queue_gcal_sync_retry existia (Gap 6) mas NUNCA era enfileirada — a sync
        # derrubada pelo breaker ficava perdida até re-disparo MANUAL, em silêncio.
        # A tentativa leva o identificador do pedido (só age se ele ainda for o da linha) e o operador, para usar
        # a conta Google dele no modo OAuth (#2051).
        if isinstance(e, CircuitBreakerError) and not dry_run:
            try:
                queue_gcal_sync_retry.apply_async(
                    (solicitation_id,),
                    kwargs={
                        "dry_run": dry_run,
                        "apply_blocked": apply_blocked,
                        "operator_user_id": operator_user_id,
                        "pedido": pedido,
                    },
                    countdown=60,
                )
            except Exception:
                logger.exception("Falha ao enfileirar a nova tentativa da Solicitacao #%s", solicitation_id)

        return {
            "action": "ERROR",
            "solicitation_id": solicitation_id,
            "external_event_id": None,
            "summary": f"Erro ao publicar: {str(e)}",
            "error": str(e)[:500],
        }


@shared_task(
    name="apps.core.tasks.task_cancel_solicitacao_from_gcal",
    autoretry_for=_FALHAS_DE_BANCO_QUE_REPETEM,
    acks_late=True,  # ISS-1970: ver o comentário do publicar
    reject_on_worker_lost=True,
    **_REPETICAO_EM_FALHA_DE_BANCO,
)
def task_cancel_solicitacao_from_gcal(
    solicitation_id: int,
    operator_user_id: int | None = None,
    pedido: str | None = None,
) -> dict[str, Any]:
    """
    Cancela evento de uma Solicitacao no Google Calendar (via Celery) - Fase 4.

    Deleta evento do Calendar e limpa campos relacionados (external_event_id,
    meet_link, gcal_payload_hash). Trata 404 como sucesso (idempotência).

    Args:
        solicitation_id: ID da Solicitacao a cancelar
        operator_user_id: ID do usuário operador (OAuth mode, fix #572)
        pedido: identificador gravado pela entrada; mesma regra do publish (`_pedido_ainda_vale`)

    Returns:
        dict: {
            "action": "DELETE" | "SKIP" | "ERROR",
            "solicitation_id": int,
            "external_event_id": str | None,
            "summary": str,
            "error": str | None
        }
    """
    from django.conf import settings

    from apps.core.models import AuditLog, Solicitacao, Usuario
    from apps.core.services.gcal_sync_service import cancel_solicitacao

    # OAuth: create OAuth client if needed (fix #572)
    auth_mode = getattr(settings, "GCAL_AUTH_MODE", "service_account")
    client = None
    operator = None

    if auth_mode == "oauth" and operator_user_id is not None:
        if superado := _pedido_superado(solicitation_id, pedido, Solicitacao.GCalStatus.PENDING):  # TD-N1
            return _pedido_sem_efeito(superado)
        try:
            operator = Usuario.objects.get(id=operator_user_id)
            from apps.core.services.gcal_client_factory import get_oauth_client_for_user

            client, _ = get_oauth_client_for_user(operator)
        except Exception as e:
            # Sem credencial / token revogado / operador inexistente / rede: marca ERROR e
            # MANTÉM external_event_id — o evento continua no Google e o cancel é re-tentável.
            if isinstance(e, Usuario.DoesNotExist):
                mensagem = f"Usuário operador #{operator_user_id} não encontrado."
            elif isinstance(e, ValueError):
                mensagem = _MSG_CREDENCIAL_GOOGLE
            else:
                mensagem = _friendly_gcal_error(e)
            _mark_gcal_error(
                solicitation_id,
                mensagem,
                raw_error=str(e),
                operator=operator,
                operation="cancel",
                dry_run=False,
                pedido=pedido,
            )
            return {
                "action": "ERROR",
                "solicitation_id": solicitation_id,
                "external_event_id": None,
                "summary": f"OAuth credential error: {e}",
                "error": str(e)[:500],
            }

    try:
        from django.db import transaction

        # #1726: lock de linha + atomic — evita lost-update entre cancel/publish concorrentes
        # do mesmo evento (cancel_solicitacao deleta no Google e limpa os campos de sync).
        with transaction.atomic():
            # Buscar solicitação (com lock de linha)
            s = Solicitacao.objects.select_for_update().get(id=solicitation_id)

            if not _pedido_ainda_vale(s, pedido, Solicitacao.GCalStatus.PENDING):
                return _pedido_sem_efeito(s)

            # Cancelar evento no Calendar e limpar campos
            outcome = cancel_solicitacao(s, client=client)

            # Criar AuditLog
            AuditLog.objects.create(
                usuario=None,  # Task assíncrona, sem usuário direto
                action=AuditLog.Action.CANCEL_GCAL,
                model_name="Solicitacao",
                details={
                    "solicitacao_id": s.id,
                    "action": outcome.action,
                    "external_event_id": outcome.external_event_id,
                    "summary": outcome.summary,
                    "pedido": pedido,
                },
            )

        return {
            "action": outcome.action,
            "solicitation_id": outcome.solicitation_id,
            "external_event_id": outcome.external_event_id,
            "summary": outcome.summary,
            "error": None,
        }

    except Solicitacao.DoesNotExist:
        return {
            "action": "ERROR",
            "solicitation_id": solicitation_id,
            "external_event_id": None,
            "summary": f"Solicitação #{solicitation_id} não encontrada",
            "error": "DoesNotExist",
        }
    except Exception as e:
        # Tira a linha de PENDING; external_event_id fica (o evento segue no Google).
        _mark_gcal_error(
            solicitation_id,
            _friendly_gcal_error(e),
            raw_error=str(e),
            operator=operator,
            operation="cancel",
            dry_run=False,
            pedido=pedido,
        )
        return {
            "action": "ERROR",
            "solicitation_id": solicitation_id,
            "external_event_id": None,
            "summary": f"Erro ao cancelar: {str(e)}",
            "error": str(e)[:500],
        }


_MSG_CANCELAR_NA_AGENDA_DESLIGADO_NA_FILA = (
    "O Cancelar evento foi desligado no sistema antes de chegar ao Google Agenda. Nada foi escrito lá: o evento "
    "continua como estava."
)


def _cancelar_na_agenda_desligado(solicitation_id: int, pedido: str | None) -> dict[str, Any]:
    """`task_cancelar_na_agenda` com a chave do CON-08 B desligada: ERROR sem chamar o Google.

    A marca do pedido sai (`desfaz_cancelado_na_agenda`) só quando foi este pedido que a pôs: nenhum Cancelar
    anterior desta linha (`cancelar_anterior_registrado`). Com um Cancelar anterior confirmado
    (`cancelamento_confirmado`), o título lá já tem "(CANCELADO)"; com um que falhou ou ficou sem desfecho, pode ter
    (o PATCH chegou e a resposta se perdeu). Sem a marca, a linha voltaria a ser publicável e o Reenviar tiraria o
    "(CANCELADO)" do título; na dúvida, a marca fica (triagem dos baixos da revisão da chave).
    O pedido superado (ou a mensagem entregue de novo) não grava nada: a guarda está aqui e no `_mark_gcal_error`.
    """
    from django.db import transaction

    from apps.core.models import Solicitacao
    from apps.core.services.solicitacao_publish import cancelamento_confirmado, cancelar_anterior_registrado

    with transaction.atomic():
        s = Solicitacao.objects.select_for_update().filter(id=solicitation_id).first()
        if s is None or not _pedido_ainda_vale(s, pedido, Solicitacao.GCalStatus.PENDING):
            return {
                "action": "SKIP",
                "solicitation_id": solicitation_id,
                "external_event_id": None,
                "summary": "cancelar na agenda desligado; pedido superado ou linha apagada, nada a fazer",
                "error": None,
            }
        desfaz = not cancelamento_confirmado(s) and not cancelar_anterior_registrado(s, pedido)
    _mark_gcal_error(
        solicitation_id,
        _MSG_CANCELAR_NA_AGENDA_DESLIGADO_NA_FILA,
        raw_error="CON08_CANCELAR_NA_AGENDA desligada",
        operation="cancelar_na_agenda",
        dry_run=False,
        pedido=pedido,
        desfaz_cancelado_na_agenda=desfaz,
    )
    return {
        "action": "ERROR",
        "solicitation_id": solicitation_id,
        "external_event_id": None,
        "summary": "cancelar na agenda desligado: nada foi escrito no Google",
        "error": "CON08_CANCELAR_NA_AGENDA desligada",
    }


@shared_task(
    name="apps.core.tasks.task_cancelar_na_agenda",
    autoretry_for=_FALHAS_DE_BANCO_QUE_REPETEM,
    acks_late=True,  # ISS-1970: ver o comentário do publicar
    reject_on_worker_lost=True,
    **_REPETICAO_EM_FALHA_DE_BANCO,
)
def task_cancelar_na_agenda(
    solicitation_id: int,
    operator_user_id: int | None = None,
    pedido: str | None = None,
) -> dict[str, Any]:
    """Cancela na agenda um evento de formação: põe "(CANCELADO) " no título dele no Google (CON-08).

    Cópia estrutural de `task_cancel_solicitacao_from_gcal`: guarda do pedido e cliente OAuth antes da trava; trava,
    guarda do pedido (`_pedido_ainda_vale`) e chamada ao Google dentro do mesmo atomic. Em todo desfecho sem erro (título
    marcado, já marcado, evento que já saiu do Google) a linha volta a PUBLISHED com o mesmo hash e o mesmo id; a
    marca `cancelado_na_agenda` já veio do pedido. O AuditLog `CANCELAR_NA_AGENDA` não leva o título (pode ter
    nome de pessoa).

    Falha: ERROR pela `_mark_gcal_error` (`operation="cancelar_na_agenda"`), com a marca. Nunca enfileira o
    `queue_gcal_sync_retry`, que publica: refazer é pedir o Cancelar de novo. Exceção: o id adotado que o Google
    não acha (`EventoAdotadoNaoAchado`). Nada foi escrito lá e refazer daria o mesmo erro, então a marca sai junto
    com o ERROR, e o Tirar só do Google volta a ser a saída (revisão da rodada 4). Mas, se um Cancelar anterior da
    linha já terminou (`cancelamento_confirmado`), o evento sumiu depois de cancelado: a marca fica e a linha volta
    a PUBLISHED com `resultado=nao_achado`, como o Excluir da P5 (revisão da rodada 5).

    Entregue de novo depois de uma queda entre o PATCH e o commit, relê o título, acha o marcador e não repete.

    Chave do CON-08 B desligada (`CON08_CANCELAR_NA_AGENDA`): a mensagem que ficou na fila não fala com o Google.
    Sob a guarda do pedido, a linha vai para ERROR com o aviso e a marca do pedido sai, porque nada foi escrito lá.
    Exceção: com um Cancelar anterior da linha (confirmado, que falhou ou sem desfecho) o "(CANCELADO)" está ou pode
    estar no Google, e a marca fica.
    """
    from django.conf import settings
    from django.db import transaction

    from apps.core.models import AuditLog, Solicitacao, Usuario
    from apps.core.services.gcal.sync import EventoAdotadoNaoAchado
    from apps.core.services.gcal.types import SyncOutcome
    from apps.core.services.gcal_sync_service import marcar_cancelado_no_google
    from apps.core.services.solicitacao_publish import cancelamento_confirmado, cancelar_na_agenda_ligado

    if not cancelar_na_agenda_ligado():
        return _cancelar_na_agenda_desligado(solicitation_id, pedido)

    client = None
    operator = None
    if getattr(settings, "GCAL_AUTH_MODE", "service_account") == "oauth" and operator_user_id is not None:
        if superado := _pedido_superado(solicitation_id, pedido, Solicitacao.GCalStatus.PENDING):  # TD-N1
            return _pedido_sem_efeito(superado)
        try:
            operator = Usuario.objects.get(id=operator_user_id)
            from apps.core.services.gcal_client_factory import get_oauth_client_for_user

            client, _ = get_oauth_client_for_user(operator)
        except Exception as e:
            if isinstance(e, Usuario.DoesNotExist):
                mensagem = f"Usuário operador #{operator_user_id} não encontrado."
            elif isinstance(e, ValueError):
                mensagem = _MSG_CREDENCIAL_GOOGLE
            else:
                mensagem = _friendly_gcal_error(e)
            _mark_gcal_error(
                solicitation_id,
                mensagem,
                raw_error=str(e),
                operator=operator,
                operation="cancelar_na_agenda",
                dry_run=False,
                pedido=pedido,
            )
            return {
                "action": "ERROR",
                "solicitation_id": solicitation_id,
                "external_event_id": None,
                "summary": f"OAuth credential error: {e}",
                "error": str(e)[:500],
            }

    try:
        with transaction.atomic():
            s = Solicitacao.objects.select_for_update().get(id=solicitation_id)
            if not _pedido_ainda_vale(s, pedido, Solicitacao.GCalStatus.PENDING):
                return _pedido_sem_efeito(s)

            try:
                outcome = marcar_cancelado_no_google(s, client=client)
            except EventoAdotadoNaoAchado:
                # Um Cancelar anterior já terminou (o registro dele está aqui): o evento sumiu do Google depois de
                # cancelado. Desfazer a marca faria o evento cancelado voltar a ocupar a agenda e a ser publicável;
                # conclui como o Excluir da P5 (revisão da rodada 5). Sem essa prova, a marca sai (abaixo).
                if not cancelamento_confirmado(s):
                    raise
                outcome = SyncOutcome("SKIP", s.id, s.external_event_id, "nao_achado")

            s.mark_gcal(status=Solicitacao.GCalStatus.PUBLISHED, payload_hash=s.gcal_payload_hash, error="")
            AuditLog.objects.create(
                usuario=None,  # tarefa assíncrona; quem pediu está no CANCELAR_NA_AGENDA_REQUESTED
                action=AuditLog.Action.CANCELAR_NA_AGENDA,
                model_name="Solicitacao",
                details={
                    "solicitacao_id": s.id,
                    "action": outcome.action,
                    "resultado": outcome.summary,  # marcado, ja_marcado, ja_saiu ou nao_achado
                    "external_event_id": outcome.external_event_id,
                    "pedido": pedido,
                },
            )

        return {
            "action": outcome.action,
            "solicitation_id": outcome.solicitation_id,
            "external_event_id": outcome.external_event_id,
            "summary": outcome.summary,
            "error": None,
        }

    except Solicitacao.DoesNotExist:
        return {
            "action": "ERROR",
            "solicitation_id": solicitation_id,
            "external_event_id": None,
            "summary": f"Solicitação #{solicitation_id} não encontrada",
            "error": "DoesNotExist",
        }
    except Exception as e:
        nao_achado = isinstance(e, EventoAdotadoNaoAchado)
        _mark_gcal_error(
            solicitation_id,
            _MSG_ADOTADO_NAO_ACHADO_NO_CANCELAR if nao_achado else _friendly_gcal_error(e),
            raw_error=str(e),
            operator=operator,
            operation="cancelar_na_agenda",
            dry_run=False,
            pedido=pedido,
            desfaz_cancelado_na_agenda=nao_achado,
        )
        return {
            "action": "ERROR",
            "solicitation_id": solicitation_id,
            "external_event_id": None,
            "summary": f"Erro ao cancelar na agenda: {str(e)}",
            "error": str(e)[:500],
        }


@shared_task(name="apps.core.tasks.task_gcal_copia_descricao", ignore_result=True)
def task_gcal_copia_descricao(solicitation_id: int, operator_user_id: int) -> str:
    """Cópia Google → Sistema: PATCH só da descrição depois de copiar o horário (sem convite por e-mail).

    Falha não marca ERROR: a linha segue PUBLISHED com o hash antigo, e o próximo Reapply manda tudo.
    """
    from apps.core.services.gcal.copia import atualizar_descricao_no_google

    try:
        return atualizar_descricao_no_google(solicitation_id, operator_user_id)
    except Exception as e:
        logger.warning("gcal_copia: PATCH da descrição de s%s falhou (%s)", solicitation_id, type(e).__name__)
        return "erro"


@shared_task(name="apps.core.tasks.copiar_mudancas_do_google", ignore_result=True, soft_time_limit=1500)
def copiar_mudancas_do_google() -> str:
    """Cópia Google → Sistema pelo beat (a cada 10 min). Liga e desliga pelo `GCalCopiaCursor.ativo`.

    As guardas vêm antes de montar o cliente, porque montar o cliente renova o token do operador.
    Nunca libera o freio de massa: isso é só do dono, pelo `gcal_copia --apply --liberar-freio`.
    Escreve uma linha por rodada (`copiar_mudancas_do_google: status=...`), além da linha
    `gcal_copia:` do serviço; as duas só com status e contagens. No `observar` o `resumo` soma as
    rodadas, então o nível e as contagens do log vêm de `falhas_rodada` e `contagens_rodada`.
    Devolve OK | SKIPPED | ERROR.
    """
    from django.conf import settings
    from django.utils import timezone

    from celery.exceptions import SoftTimeLimitExceeded

    from apps.core.models import AuditLog, GCalCopiaCursor, GoogleOAuthCredential
    from apps.core.services import gcal_client_factory
    from apps.core.services.gcal import copia

    nome = "copiar_mudancas_do_google"
    pino = str(getattr(settings, "GCAL_OAUTH_CALENDAR_ID", "") or "")
    pino_ok = bool(pino) and pino != "primary"
    # Pino quebrado: vale qualquer cursor ligado, para a cópia ligada não parar em silêncio.
    cursores = GCalCopiaCursor.objects.select_related("operador")
    cursor = cursores.filter(calendar_id=pino).first() if pino_ok else cursores.filter(ativo=True).first()
    if cursor is None or not cursor.ativo:
        logger.debug("%s: desligada", nome)
        return "SKIPPED"
    if not pino_ok:
        logger.error("%s: status=ERROR GCAL_OAUTH_CALENDAR_ID vazio ou 'primary' com a cópia ligada", nome)
        return "ERROR"
    if cursor.operador is None:
        logger.error("%s: status=ERROR cursor ligado sem operador", nome)
        return "ERROR"
    if not GoogleOAuthCredential.objects.filter(user_id=cursor.operador_id).exists():
        logger.error("%s: status=ERROR u%s sem credencial Google", nome, cursor.operador_id)
        return "ERROR"

    inicio = timezone.now()
    try:
        try:
            client, _ = gcal_client_factory.get_oauth_client_for_user(cursor.operador)
        except SoftTimeLimitExceeded:
            raise
        except Exception as e:
            # Só o tipo: a mensagem do Google ou do refresh pode trazer e-mail.
            logger.error(
                "%s: status=ERROR sem cliente Google para u%s (%s)", nome, cursor.operador_id, type(e).__name__
            )
            return "ERROR"
        r = copia.sincronizar(cursor, client, escrever=True)
    except SoftTimeLimitExceeded:
        logger.error("%s: status=ERROR passou do tempo (soft_time_limit)", nome)
        return "ERROR"

    falhas = int(r.resumo.get("falhas_rodada", 0))
    choques = (
        AuditLog.objects.filter(
            action=AuditLog.Action.GCAL_COPIA_GOOGLE, created_at__gte=inicio, details__campo="horario"
        )
        .exclude(details__choque=[])
        .count()
    )
    freio = bool(r.resumo.get("freio"))
    if r.status == "ERROR":
        nivel = logging.ERROR
    elif falhas or choques or freio:
        nivel = logging.WARNING
    else:
        nivel = logging.INFO
    # `r.erro` não traz dado pessoal: é texto fixo ou o tipo do erro (ver copia._erro_curto).
    logger.log(
        nivel,
        "%s: status=%s modo=%s lidos=%s contagens=%s falhas=%s choques=%s cancelamentos=%s freio=%s erro=%s",
        nome,
        r.status,
        cursor.modo,
        r.resumo.get("lidos", 0),
        r.resumo.get("contagens_rodada", {}),
        falhas,
        choques,
        len(r.resumo.get("cancelamentos", [])),
        freio,
        r.erro or "-",
    )
    return r.status


@shared_task(name="apps.core.tasks.processar_notificacoes_acoes_diarias")
def processar_notificacoes_acoes_diarias(reference_date_iso: str | None = None) -> dict[str, Any]:
    """
    Processa notificacoes de acoes internas (D-7/D-3/D-1/D0 e D+1/D+3).

    Args:
        reference_date_iso: data de referencia no formato YYYY-MM-DD (opcional).
            Quando vazio, usa timezone.localdate().

    Returns:
        dict com metricas da execucao (acoes avaliadas/disparadas, criadas, deduplicadas, fases).
    """
    from apps.core.services.notificacoes_acoes_service import AcoesNotificacaoDailyService

    parsed_date: date | None = None
    if reference_date_iso:
        parsed_date = date.fromisoformat(reference_date_iso)
    return AcoesNotificacaoDailyService.run(reference_date=parsed_date)


@shared_task(name="apps.core.tasks.preview_then_apply_gcal")
def preview_then_apply_gcal() -> dict[str, Any]:
    """
    Preview-then-apply pattern para sync com Google Calendar.

    Workflow:
    0. Verifica FEATURE_AUTO_APPLY_ENABLED (Fase 3 - Governança GCal)
    1. Verifica feature flags (GCAL_MODE, GCAL_CALENDAR_ID)
    2. Roda dry-run (preview) com --json
    3. Se preview retornar erro, aborta sem apply
    4. Se total > 0 (há mudanças):
       - Se PREVIEW_ONLY não estiver ativo, roda efetivo (apply) com --json
       - Retorna resultado do apply
    5. Se total == 0 (sem mudanças):
       - Retorna resultado do preview (noop)
    6. Registra AuditLog em todos os fluxos

    Returns:
        dict: Resultado JSON (meta + totals + status)
    """
    from django.conf import settings

    from apps.core.models import AuditLog

    # ================================================================
    # GUARDA 0: Verificar FEATURE_AUTO_APPLY_ENABLED (Fase 3)
    # ================================================================
    # Governança GCal consolidada: publicações ocorrem SOMENTE via /pre-agenda
    # Auto-apply do Celery desativado por padrão (FEATURE_AUTO_APPLY_ENABLED=0)
    auto_apply_enabled = getattr(settings, "FEATURE_AUTO_APPLY_ENABLED", False)

    if not auto_apply_enabled:
        result = {
            "status": "SKIPPED",
            "reason": "FEATURE_AUTO_APPLY_ENABLED=False (auto-apply desativado, governança via /pre-agenda)",
        }
        AuditLog.objects.create(
            usuario=None,
            action=AuditLog.Action.CELERY_GCAL_SYNC,
            model_name=None,
            details=result,
        )
        return result

    # ================================================================
    # GUARDA 1: Verificar GCAL_MODE
    # ================================================================
    feature_flags = getattr(settings, "FEATURE_FLAGS", {})
    gcal_mode = feature_flags.get("GCAL_MODE", "google")

    if gcal_mode != "google":
        result = {
            "status": "SKIPPED",
            "reason": f"GCAL_MODE={gcal_mode} (esperado: 'google')",
        }
        AuditLog.objects.create(
            usuario=None,
            action=AuditLog.Action.CELERY_GCAL_SYNC,
            model_name=None,
            details=result,
        )
        return result

    # ================================================================
    # GUARDA 2: Verificar GCAL_CALENDAR_ID
    # ================================================================
    gcal_calendar_id = getattr(settings, "GCAL_CALENDAR_ID", "")

    if not gcal_calendar_id:
        result = {
            "status": "SKIPPED",
            "reason": "GCAL_CALENDAR_ID não configurado",
        }
        AuditLog.objects.create(
            usuario=None,
            action=AuditLog.Action.CELERY_GCAL_SYNC,
            model_name=None,
            details=result,
        )
        return result

    # ================================================================
    # PASSO 1: PREVIEW (dry-run)
    # ================================================================
    preview_stdout = StringIO()
    call_command(
        "preagenda_to_gcal",
        "--dry-run",
        "--json",
        stdout=preview_stdout,
    )
    preview_output = preview_stdout.getvalue()
    preview_result = json.loads(preview_output)

    # Verificar se preview retornou erro
    if preview_result.get("error") is True:
        result = {
            "status": "ERROR",
            "phase": "preview",
            "error": True,
            "message": preview_result.get("message", "Erro desconhecido no preview"),
        }
        AuditLog.objects.create(
            usuario=None,
            action=AuditLog.Action.CELERY_GCAL_SYNC,
            model_name=None,
            details=result,
        )
        return result

    # Verificar se há mudanças
    totals = preview_result.get("totals", {})
    total_changes = totals.get("CREATE", 0) + totals.get("UPDATE", 0) + totals.get("ADOPT", 0) + totals.get("DELETE", 0)

    # Se sem mudanças, retornar preview (noop)
    if total_changes == 0:
        result = {
            "status": "NOOP",
            "preview": preview_result,
            "applied": False,
            "reason": "No changes detected (total_changes == 0)",
        }
        AuditLog.objects.create(
            usuario=None,
            action=AuditLog.Action.CELERY_GCAL_SYNC,
            model_name=None,
            details=result,
        )
        return result

    # ================================================================
    # GUARDA 3: Verificar PREVIEW_ONLY
    # ================================================================
    preview_only = feature_flags.get("PREVIEW_ONLY", False)

    if preview_only:
        result = {
            "status": "SUCCESS",
            "preview": preview_result,
            "applied": False,
            "total_changes": total_changes,
            "reason": f"{total_changes} mudanças detectadas, mas PREVIEW_ONLY bloqueou apply",
        }
        AuditLog.objects.create(
            usuario=None,
            action=AuditLog.Action.CELERY_GCAL_SYNC,
            model_name=None,
            details=result,
        )
        return result

    # ================================================================
    # PASSO 2: APPLY (efetivo)
    # ================================================================
    apply_stdout = StringIO()
    call_command(
        "preagenda_to_gcal",
        "--json",
        stdout=apply_stdout,
    )
    apply_output = apply_stdout.getvalue()
    apply_result = json.loads(apply_output)

    # Verificar se apply retornou erro
    if apply_result.get("error") is True:
        result = {
            "status": "ERROR",
            "phase": "apply",
            "error": True,
            "applied": False,
            "message": apply_result.get("message", "Erro desconhecido no apply"),
            "preview": preview_result,
        }
        AuditLog.objects.create(
            usuario=None,
            action=AuditLog.Action.CELERY_GCAL_SYNC,
            model_name=None,
            details=result,
        )
        return result

    result = {
        "status": "APPLIED",
        "preview": preview_result,
        "apply": apply_result,
        "applied": True,
        "total_changes": total_changes,
        "reason": f"Applied {total_changes} changes",
    }
    AuditLog.objects.create(
        usuario=None,
        action=AuditLog.Action.CELERY_GCAL_SYNC,
        model_name=None,
        details=result,
    )
    return result


@shared_task(
    bind=True,
    name="apps.core.tasks.task_run_import_job",
    acks_late=True,
)
def task_run_import_job(self: Any, import_job_id: int) -> dict[str, Any]:
    """
    Executa um ImportJob assincronamente (ASQ-005 fase 1).

    Reentrance-safe via guard de status: se o job nao estiver em QUEUED,
    retorna SKIPPED sem reexecutar o service. Isso protege contra re-enqueues
    apos crash de worker (acks_late=True).

    Args:
        import_job_id: ID do ImportJob a executar

    Returns:
        dict com:
            - action: "SUCCESS" | "FAILED" | "SKIPPED" | "NOT_FOUND"
            - import_job_id: int
            - import_type: str (quando aplicavel)
            - status: str (estado final do job)
            - stats: dict (quando SUCCESS)
            - error: str | None
    """
    import traceback

    from django.db import transaction

    from celery.exceptions import SoftTimeLimitExceeded

    from apps.core.models import AuditLog, ImportJob
    from apps.core.services.bloqueios_import import import_bloqueios_from_file

    # ================================================================
    # GUARDA: Job existe?
    # ================================================================
    try:
        job = ImportJob.objects.get(id=import_job_id)
    except ImportJob.DoesNotExist:
        logger.warning(f"task_run_import_job: ImportJob #{import_job_id} nao encontrado")
        return {
            "action": "NOT_FOUND",
            "import_job_id": import_job_id,
            "error": "DoesNotExist",
        }

    # ================================================================
    # GUARDA: idempotencia (previne duplo-run apos re-enqueue)
    # ================================================================
    with transaction.atomic():
        locked = ImportJob.objects.select_for_update().get(id=import_job_id)
        if locked.status != ImportJob.Status.QUEUED:
            logger.info(f"task_run_import_job: job #{import_job_id} ja estava em status={locked.status}, skipping")
            return {
                "action": "SKIPPED",
                "import_job_id": import_job_id,
                "status": locked.status,
                "reason": f"status={locked.status}",
            }
        # Transicao QUEUED -> RUNNING atomica
        locked.mark_running(celery_task_id=self.request.id or "")
        job = locked

    # ================================================================
    # EXECUCAO: despacho por tipo
    # ================================================================
    try:
        file_path = job.file.path

        if job.import_type == ImportJob.ImportType.BLOQUEIOS:
            report = import_bloqueios_from_file(path=file_path, dry_run=job.dry_run, actor=job.user)
        else:
            # Fase 2 adicionara: usuarios, compras, etc.
            raise NotImplementedError(f"import_type={job.import_type} nao suportado nesta fase")

        stats = report.get("stats", {})
        pendencias = report.get("pendencias", {})

        job.mark_success(stats=stats, pendencias=pendencias)

        AuditLog.objects.create(
            usuario=job.user,
            action=AuditLog.Action.IMPORT_JOB_COMPLETED,
            model_name="ImportJob",
            details={
                "import_job_id": job.id,
                "import_type": job.import_type,
                "dry_run": job.dry_run,
                "stats": stats,
                "pendencias_counts": {k: len(v) for k, v in pendencias.items() if isinstance(v, list)},
            },
        )

        return {
            "action": "SUCCESS",
            "import_job_id": job.id,
            "import_type": job.import_type,
            "status": job.status,
            "stats": stats,
            "error": None,
        }

    except Exception as exc:
        tb = traceback.format_exc()
        if isinstance(exc, SoftTimeLimitExceeded):
            # str() daria "SoftTimeLimitExceeded()". O service desfaz o arquivo inteiro antes de chegar aqui (#1968).
            err_msg = "Tempo esgotado: o import passou do limite de tempo e foi interrompido."
        else:
            err_msg = str(exc)
        logger.exception(f"task_run_import_job: erro ao executar job #{import_job_id}")

        try:
            job.refresh_from_db()
            job.mark_failed(error_message=err_msg, error_traceback=tb)
        except Exception:
            # Se falhar ate marcar o job, pelo menos registra no AuditLog abaixo
            logger.exception(f"task_run_import_job: falha ao marcar job #{import_job_id} como FAILED")

        try:
            AuditLog.objects.create(
                usuario=job.user if job.user_id else None,
                action=AuditLog.Action.IMPORT_JOB_FAILED,
                model_name="ImportJob",
                details={
                    "import_job_id": import_job_id,
                    "import_type": job.import_type,
                    "dry_run": job.dry_run,
                    "error": err_msg[:500],
                },
            )
        except Exception:
            logger.exception(f"task_run_import_job: falha ao criar AuditLog para #{import_job_id}")

        return {
            "action": "FAILED",
            "import_job_id": import_job_id,
            "import_type": job.import_type,
            "status": ImportJob.Status.FAILED,
            "error": err_msg[:500],
        }


# A tela só manda publicar de novo quando ela aceita. Evento que terminou e evento cancelado na agenda, a entrada
# recusa sempre (rodada 2 da revisão do DEF-32 PR 2); o resto (não aprovado, sem Nº da formação) tem como corrigir.
_TEXTO_DA_RECUSA_DA_NOVA_TENTATIVA = {
    "evento_passado": _MSG_NOVA_TENTATIVA_EVENTO_TERMINOU,
    "cancelado_na_agenda": _MSG_NOVA_TENTATIVA_CANCELADO_NA_AGENDA,
}


def _motivo_para_nao_reenviar(s: Any) -> str | None:
    """O que a entrada recusaria agora, para a nova tentativa: não aprovado, ou `motivo_nao_publicavel` do reenvio."""
    from apps.core.services.solicitacao_publish import motivo_nao_publicavel

    if s.status != "aprovado":
        return "nao_aprovado"
    return motivo_nao_publicavel(s, reenvio=True)


def _nova_tentativa_falhou(
    solicitation_id: int,
    message: str,
    *,
    raw_error: str,
    summary: str,
    dry_run: bool,
    apply_blocked: bool,
    pedido: str | None,
    operator: Any = None,
) -> dict[str, Any]:
    """A nova tentativa terminou sem publicar (ART-22 e, f): marca ERROR com `message` e grava `PUBLISH_GCAL_ERROR`
    (`operation=retry`), sob a trava e só se o pedido ainda vale em ERROR. Se nem isso grava (banco fora), só vai para o
    log: a linha já está em ERROR, como o publicar a deixou, e não fica presa."""
    try:
        _mark_gcal_error(
            solicitation_id,
            message,
            raw_error=raw_error,
            operator=operator,
            operation="retry",
            dry_run=dry_run,
            apply_blocked=apply_blocked,
            pedido=pedido,
            estado="ERROR",
        )
    except Exception:
        logger.exception("Falha ao registrar o erro da nova tentativa da Solicitacao #%s", solicitation_id)
    return {
        "action": "ERROR",
        "solicitation_id": solicitation_id,
        "external_event_id": None,
        "summary": summary,
        "error": raw_error[:500],
    }


@shared_task(
    bind=True,
    name="apps.core.tasks.queue_gcal_sync_retry",
    max_retries=10,
    default_retry_delay=300,  # 5 minutes
)
def queue_gcal_sync_retry(
    self: Any,
    solicitation_id: int,
    *,
    dry_run: bool = False,
    apply_blocked: bool = False,
    operator_user_id: int | None = None,
    pedido: str | None = None,
) -> dict[str, Any]:
    """
    Retry GCal sync when circuit breaker closes (Gap 6 - PLAN_maturity_gaps.md).

    This task is queued when the circuit breaker is open. It waits for the
    circuit to close before attempting to sync.

    Args:
        solicitation_id: ID of the Solicitacao to sync
        dry_run: If True, don't persist changes
        apply_blocked: If True, apply even without GCAL_CLIENT configured
        operator_user_id: quem pediu a publicação. No modo OAuth a tentativa usa a conta Google dessa pessoa, como
            o publicar (#2051); sem ele, marca ERROR, porque a service account não existe em produção.
        pedido: identificador do pedido que falhou no publish; a tentativa só age se ele ainda for o da linha
            e ela estiver em ERROR (`_pedido_ainda_vale`)

    A falha, a desistência (repetições esgotadas com o disjuntor ainda aberto) e as saídas cedo do OAuth marcam ERROR
    com o texto da tela e gravam `PUBLISH_GCAL_ERROR` com `operation=retry` (`_nova_tentativa_falhou`).

    Returns:
        dict: Result with action, status, and any errors
    """
    from django.conf import settings

    from apps.core.models import AuditLog, Solicitacao, Usuario
    from apps.core.services.gcal.circuit_breaker import bloqueado_agora

    falhou = partial(
        _nova_tentativa_falhou, solicitation_id, dry_run=dry_run, apply_blocked=apply_blocked, pedido=pedido
    )
    oauth = getattr(settings, "GCAL_AUTH_MODE", "service_account") == "oauth"
    if oauth and operator_user_id is None:
        # Mensagem enfileirada antes do #2051, sem o operador: nunca a service account.
        return falhou(
            _MSG_SEM_OPERADOR, raw_error="missing_operator_user_id", summary="OAuth mode requer operator_user_id"
        )

    # ART-21: só espera enquanto a pausa do disjuntor não venceu. Vencida, segue: o `gcal_breaker.call` deixa
    # esta chamada passar como teste (half-open). Ler só `current_state` deixava a tentativa presa para sempre.
    if bloqueado_agora():
        if self.request.retries >= self.max_retries:  # ART-22 (f): o `retry` levantaria; desiste com registro
            return falhou(
                _MSG_NOVA_TENTATIVA_DESISTIU,
                raw_error="max_retries_exceeded",
                summary=f"Nova tentativa desistiu depois de {self.max_retries} repetições",
            )
        logger.info(
            f"Circuit breaker still open for Solicitacao #{solicitation_id}, "
            f"retrying in 60s (attempt {self.request.retries + 1}/{self.max_retries})"
        )
        raise self.retry(countdown=60)

    # #2051: o cliente do operador, montado fora da transação, como no publicar. Montar pode renovar o token e, com
    # `invalid_grant`, apagar a credencial e gravar GOOGLE_DISCONNECT antes de levantar (M12-10): dentro do atomic,
    # o rollback desfaria as duas.
    client = None
    operator = None
    if oauth:
        # TD-N1: o pedido que não vale mais não monta o cliente. A prévia não passa pela guarda.
        if not dry_run and (superado := _pedido_superado(solicitation_id, pedido, Solicitacao.GCalStatus.ERROR)):
            return _pedido_sem_efeito(superado)
        try:
            operator = Usuario.objects.get(id=operator_user_id)
            from apps.core.services.gcal_client_factory import get_oauth_client_for_user

            client, _ = get_oauth_client_for_user(operator)
        except Usuario.DoesNotExist as e:
            mensagem = f"Usuário operador #{operator_user_id} não encontrado."
            return falhou(mensagem, raw_error=str(e), summary=f"OAuth credential error: {e}", operator=operator)
        except ValueError as e:  # sem credencial, ou refresh token revogado (invalid_grant): esperar não resolve
            return falhou(
                _MSG_CREDENCIAL_GOOGLE, raw_error=str(e), summary=f"OAuth credential error: {e}", operator=operator
            )
        except Exception as e:
            from apps.core.services.oauth.token_manager import FalhaPassageiraAoRenovarToken

            if not isinstance(e, FalhaPassageiraAoRenovarToken):
                # Configuração (401 invalid_client, chave trocada) ou defeito de código: esperar não resolve, e o
                # Google não tem culpa (rodada 2 da revisão).
                logger.exception("queue_gcal_sync_retry: renovação do token sem saída (#%s)", solicitation_id)
                return falhou(
                    _MSG_RENOVACAO_SEM_SAIDA,
                    raw_error=str(e),
                    summary=f"OAuth credential error: {e}",
                    operator=operator,
                )
            # Rede ou 5xx ao renovar o token (o token endpoint não passa pelo disjuntor): é a mesma queda que a
            # tentativa existe para esperar. Repete no mesmo limite e desiste com registro (revisão do DEF-32 PR 2).
            if self.request.retries < self.max_retries:
                logger.warning(
                    "queue_gcal_sync_retry: renovação do token falhou para a Solicitacao #%s (%s); nova execução em 60s",
                    solicitation_id,
                    type(e).__name__,
                )
                raise self.retry(countdown=60, exc=e)
            return falhou(
                _MSG_NOVA_TENTATIVA_DESISTIU,
                raw_error=f"max_retries_exceeded: {str(e)[:400]}",
                summary=f"Nova tentativa desistiu depois de {self.max_retries} repetições",
                operator=operator,
            )

    # Circuit is closed or half-open, attempt sync
    try:
        from django.db import transaction

        # ART-01: lock de linha + atomic, como o publish e o cancel (#1726): a trava dura a chamada ao
        # Google, e o `except` fica FORA deste bloco. Se a tentativa falha, o rollback desfaz o que ela gravou, e o
        # except marca o erro dela pela `_mark_gcal_error`, que relê a linha sob a trava e só grava se o pedido ainda
        # vale em ERROR: não apaga o PUBLISHED de um publish concorrente.
        with transaction.atomic():
            # A prévia não escreve na linha: sem lock, como no publish.
            qs = Solicitacao.objects.all() if dry_run else Solicitacao.objects.select_for_update()
            s = qs.get(id=solicitation_id)

            # O publish que caiu no breaker enfileirou esta tentativa e deixou a linha em ERROR. Outro
            # estado, lido sob a trava, quer dizer que alguém agiu depois: NONE = tiraram do Google (seguir
            # traria o evento de volta), PUBLISHED = outro publish já fez, PENDING = há publish ou cancel
            # mais novo na fila. A tentativa então não chama o Google. DEF-32: nem quando o ERROR é de outro
            # pedido, mais novo que o que enfileirou esta tentativa (a prévia não passa por esta guarda).
            if s.gcal_status != Solicitacao.GCalStatus.ERROR or (
                not dry_run and not _pedido_ainda_vale(s, pedido, Solicitacao.GCalStatus.ERROR)
            ):
                logger.info(
                    "queue_gcal_sync_retry: Solicitacao #%s mudou desde a falha (gcal_status=%s); nada a fazer",
                    s.id,
                    s.gcal_status,
                )
                return {
                    "action": "SKIP",
                    "solicitation_id": s.id,
                    "external_event_id": s.external_event_id,
                    "summary": f"Solicitação #{s.id}: mudou desde a falha ({s.gcal_status}), nada a fazer",
                    "retry_attempt": self.request.retries + 1,
                    "error": None,
                }

            # Revisão do DEF-32 PR 2: sob a trava, o que a entrada exigiu (aprovado e reenviável). A edição que devolve
            # o evento para aprovação, ou o evento que terminou, não muda o pedido nem o ERROR; sem esta guarda o sync
            # apagaria do Google, com a conta do operador, o evento que ninguém mandou tirar.
            if not dry_run and (recusa := _motivo_para_nao_reenviar(s)):
                return falhou(
                    _TEXTO_DA_RECUSA_DA_NOVA_TENTATIVA.get(recusa, _MSG_NOVA_TENTATIVA_EVENTO_MUDOU),
                    raw_error=f"nao_reenviavel: {recusa}",
                    summary=f"Solicitação #{s.id}: {recusa}, nova tentativa não feita",
                    operator=operator,
                )
            # Recorte da rodada 3 da revisão do DEF-32 PR 2: a tentativa só age na 1ª publicação. Com id gravado
            # (reenviar, reaplicar, atualização) o evento já está no Google, e escrever nele sozinho, minutos depois do
            # clique, foi o que três rodadas de revisão acharam com defeito. Quem decide é a pessoa, pela tela.
            if not dry_run and s.external_event_id:
                return falhou(
                    _MSG_NOVA_TENTATIVA_EVENTO_JA_NO_GOOGLE,
                    raw_error="evento_ja_no_google",
                    summary=f"Solicitação #{s.id}: o evento já está no Google, nova tentativa não feita",
                    operator=operator,
                )

            from apps.core.services.gcal_sync_service import apply_one_solicitacao

            # Automática: só cria evento novo. O evento que já existe no Google volta para a pessoa (rodada 4).
            outcome = apply_one_solicitacao(
                s, dry_run=dry_run, apply_blocked=apply_blocked, client=client, somente_criar=True
            )
            registra_sucesso = not dry_run

            # O SKIP do sync não grava: a linha seguiria em ERROR com o texto do disjuntor, e a linha do tempo diria em
            # verde que a tentativa concluiu. Fecha como o publicar (revisão do DEF-32 PR 2).
            # (Aprovado e sem id chegam aqui: as guardas acima recusaram o resto.)
            if not dry_run and outcome.action == "SKIP" and s.gcal_status == Solicitacao.GCalStatus.ERROR:
                s.mark_gcal(status=Solicitacao.GCalStatus.ERROR, error=_MSG_PUBLICACAO_NAO_CONFIRMADA)
                AuditLog.objects.create(
                    usuario=operator,
                    action=AuditLog.Action.PUBLISH_GCAL_ERROR,
                    model_name="Solicitacao",
                    details={
                        "solicitacao_id": s.id,
                        "operation": "retry",
                        "error": f"SKIP: {outcome.summary}"[:500],
                        "dry_run": dry_run,
                        "apply_blocked": apply_blocked,
                        "pedido": pedido,
                    },
                )
                registra_sucesso = False

            # Log successful retry
            if registra_sucesso:
                AuditLog.objects.create(
                    usuario=operator,  # OAuth: em nome de quem pediu; service account: None
                    action=AuditLog.Action.GCAL_RETRY_SUCCESS,
                    model_name="Solicitacao",
                    details={
                        "solicitacao_id": s.id,
                        "action": outcome.action,
                        "external_event_id": outcome.external_event_id,
                        "retry_attempt": self.request.retries + 1,
                        "pedido": pedido,
                    },
                )

        return {
            "action": outcome.action,
            "solicitation_id": outcome.solicitation_id,
            "external_event_id": outcome.external_event_id,
            "summary": outcome.summary,
            "retry_attempt": self.request.retries + 1,
            "error": None,
        }

    except Solicitacao.DoesNotExist:
        return {
            "action": "ERROR",
            "solicitation_id": solicitation_id,
            "external_event_id": None,
            "summary": f"Solicitação #{solicitation_id} não encontrada",
            "error": "DoesNotExist",
        }
    except Exception as e:
        # Check if it's a circuit breaker error
        from apps.core.services.gcal.circuit_breaker import CircuitBreakerError, falha_passageira_do_google
        from apps.core.services.gcal.sync import CriacaoNaoFeita

        if isinstance(e, CriacaoNaoFeita):
            return falhou(
                _MSG_NOVA_TENTATIVA_EVENTO_JA_NO_GOOGLE,
                raw_error=str(e),
                summary=f"Erro ao sincronizar: {e}",
                operator=operator,
            )
        # O disjuntor vive em cada processo do worker: no processo com ele fechado, a queda do Google chega crua
        # (503, timeout). O que é a queda que a tentativa espera repete como o disjuntor (rodada 2 da revisão).
        passageira = isinstance(e, CircuitBreakerError) or falha_passageira_do_google(e)
        desistiu = passageira and self.request.retries >= self.max_retries
        if passageira and not desistiu:
            logger.warning(
                f"Circuit breaker triggered during retry for #{solicitation_id}, "
                f"requeing (attempt {self.request.retries + 1}/{self.max_retries})"
            )
            raise self.retry(countdown=60, exc=e)

        # Outro erro, ou o disjuntor de novo na última repetição (ART-22 f): o rollback desfez o que o apply gravou,
        # e a marca grava o erro desta tentativa na linha e no AuditLog (ART-22 e).
        logger.exception(f"Error during GCal retry for #{solicitation_id}")
        if desistiu:
            return falhou(
                _MSG_NOVA_TENTATIVA_DESISTIU,
                raw_error="max_retries_exceeded",
                summary=f"Nova tentativa desistiu depois de {self.max_retries} repetições",
                operator=operator,
            )
        return falhou(
            _friendly_gcal_error(e), raw_error=str(e), summary=f"Erro ao sincronizar: {str(e)}", operator=operator
        )
