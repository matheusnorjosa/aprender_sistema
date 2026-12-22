"""
Google Calendar Client - OAuth implementation

Cliente OAuth para Google Calendar API usando credenciais de usuário.
Permite que usuários do grupo Controle publiquem eventos usando suas próprias contas Google.
"""

# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportMissingParameterType=false, reportOptionalMemberAccess=false, reportCallIssue=false, reportOptionalSubscript=false, reportArgumentType=false, reportMissingTypeStubs=false, reportAttributeAccessIssue=false, reportReturnType=false, reportGeneralTypeIssues=false, reportIndexIssue=false, reportOperatorIssue=false, reportUnknownLambdaType=false, reportMissingTypeArgument=false, reportUndefinedVariable=false

from __future__ import annotations

import logging
import os
from datetime import timedelta
from typing import TYPE_CHECKING, Any

from django.conf import settings
from django.utils import timezone

import httplib2
from google.oauth2.credentials import Credentials
from google_auth_httplib2 import AuthorizedHttp
from googleapiclient.discovery import build
from googleapiclient.errors import HttpError

from apps.core.services.gcal.client import SyncTokenExpirado
from apps.core.services.gcal.utils import NUM_RETRIES_GOOGLE
from apps.core.services.gcal_sync_service import CalendarClientAdapter
from apps.core.types import CalendarId, EventId, JsonDict

if TYPE_CHECKING:
    from apps.core.models import GoogleOAuthCredential

logger: logging.Logger = logging.getLogger(__name__)

# Só o que a cópia Google → Sistema precisa: nada de título, descrição ou convidados (LGPD).
CAMPOS_LIST_CHANGES = "items(id,status,start,end,updated,recurringEventId,recurrence),nextPageToken,nextSyncToken"


def resolve_publish_calendar_id(credential: Any) -> str:
    """Calendário onde as escritas OAuth acontecem: o pino da organização, senão a escolha da credencial.

    Nunca o calendário pessoal da conta (e-mail → 'primary'): devolve '' quando não há pino nem
    escolha, e quem chama falha fechado. O pino (`GCAL_OAUTH_CALENDAR_ID`) vale para TODO operador,
    então resync/cancel de outra pessoa miram o mesmo calendário do evento (#1656, F4).

    Sem pino, a escolha da credencial só vale para quem opera o GCal (`use_gcal`). A Apoio de
    Coordenação publica só no calendário da organização — nunca num calendário que ela não pode
    escolher (p.ex. herdado de quando tinha outro papel).
    """
    pino = str(getattr(settings, "GCAL_OAUTH_CALENDAR_ID", "") or "")
    if pino:
        return pino
    from apps.core.rbac.policies import user_has_policy

    if not user_has_policy(getattr(credential, "user", None), "use_gcal"):
        return ""
    return str(credential.default_calendar_id or "")


class OAuthCalendarClient(CalendarClientAdapter):
    """
    Cliente OAuth de Google Calendar API.

    Autenticação via OAuth 2.0 (user credentials):
    - Usa GoogleOAuthCredential (access_token, refresh_token)
    - Refresh automático antes de construir service
    - Token refresh thread-safe via refresh_access_token_safe()

    Características:
    - sendUpdates configurável via GCAL_SEND_UPDATES
    - Repetição da própria biblioteca do Google (`execute(num_retries=...)`, FER-60)
    - Tratamento de 404 como None/idempotente
    - Idempotência via event.id

    Sprint 1 (Issue #1): OAuth Phase 1 - Cliente OAuth
    """

    SCOPES = ["https://www.googleapis.com/auth/calendar"]

    def __init__(self, credential: GoogleOAuthCredential) -> None:
        """
        Inicializa cliente Google Calendar com OAuth credentials.

        Args:
            credential: Instância de GoogleOAuthCredential

        Raises:
            ValueError: Se client_id/client_secret não configurados
            Exception: Se refresh falhar
        """
        # Validar que credential é uma instância de GoogleOAuthCredential
        # Importar aqui para evitar circular import
        from apps.core.models import GoogleOAuthCredential
        from apps.core.services.google_oauth import _decrypt_token, refresh_access_token_safe

        if not isinstance(credential, GoogleOAuthCredential):
            raise TypeError(f"Expected GoogleOAuthCredential instance, got {type(credential)}")

        # Refresh token se expirado (thread-safe com select_for_update)
        if credential.is_expired():
            logger.info(f"🔄 Access token expired for u{credential.user_id}, refreshing...")
            credential = refresh_access_token_safe(credential)
        else:
            logger.debug(
                f"✅ Access token still valid for u{credential.user_id}, " f"expires at {credential.token_expiry}"
            )

        # Obter client_id e client_secret do env
        client_id = os.getenv("GCAL_OAUTH_CLIENT_ID")
        client_secret = os.getenv("GCAL_OAUTH_CLIENT_SECRET")

        if not client_id or not client_secret:
            from apps.core.services.oauth.token_manager import OAuthNaoConfiguradoError

            raise OAuthNaoConfiguradoError("❌ GCAL_OAUTH_CLIENT_ID e GCAL_OAUTH_CLIENT_SECRET não configuradas")

        # Descriptografar tokens
        access_token = _decrypt_token(credential.access_token_encrypted)
        refresh_token = _decrypt_token(credential.refresh_token_encrypted)

        # Criar google.oauth2.credentials.Credentials
        self.credentials = Credentials(
            token=access_token,
            refresh_token=refresh_token,
            token_uri="https://oauth2.googleapis.com/token",
            client_id=client_id,
            client_secret=client_secret,
            scopes=self.SCOPES,
        )

        # Build service com timeout explicito no transporte httplib2 (GCAL_HTTP_TIMEOUT,
        # default 10s) em vez do default de 60s do googleapiclient -> num stall de rede a
        # chamada .execute() falha ~6x mais rapido e libera o worker do gunicorn (incidente
        # 2026-07-06). AuthorizedHttp reaplica as credenciais sobre o http com timeout.
        authorized_http = AuthorizedHttp(self.credentials, http=httplib2.Http(timeout=settings.GCAL_HTTP_TIMEOUT))
        self.service = build("calendar", "v3", http=authorized_http, cache_discovery=False)

        # Armazenar referência ao credential para logging
        self.credential = credential

        logger.info(f"✅ OAuthCalendarClient initialized for u{credential.user_id}")

    def get_default_calendar_id(self) -> str:
        """
        Calendário onde este cliente escreve: o pino da organização, senão a escolha da credencial.

        Nunca o calendário pessoal (o antigo fallback e-mail → 'primary' foi removido: uma conta
        recém-conectada publicaria no calendário dela). Ver `resolve_publish_calendar_id`.

        Raises:
            ValueError: sem pino e sem escolha — a escrita falha fechada (a task marca ERROR).
        """
        calendar_id = resolve_publish_calendar_id(self.credential)
        if not calendar_id:
            raise ValueError("Calendário de publicação da organização não configurado")
        return calendar_id

    def calendar_accessible(self, calendar_id: str) -> bool:
        """
        True se esta conta enxerga o calendário (`calendars.get` 200); False em 404 e no 403 de acesso.

        No `delete`, o Google devolve 404 tanto para "evento já removido" quanto para "esta conta
        não vê o calendário" — e o cancel trata 404 como sucesso. Conferir o acesso antes separa os
        dois casos e evita limpar os campos deixando o evento órfão. Outros erros propagam.
        """
        try:
            self.service.calendars().get(calendarId=self._resolve_calendar_id(calendar_id)).execute(
                num_retries=settings.GCAL_REQUEST_MAX_RETRIES
            )
            return True
        except HttpError as e:
            from apps.core.services.gcal.circuit_breaker import limite_do_google

            # O 403 de cota (e o 429) não é falta de acesso: sobe, para a tela dizer "tente de novo" e não
            # "peça o compartilhamento" (revisão do DEF-32 PR 2).
            if e.resp.status == 404 or (e.resp.status == 403 and not limite_do_google(e)):
                return False
            raise

    def _resolve_calendar_id(self, calendar_id: str) -> str:
        """
        Resolve calendar_id para OAuth.

        Com OAuth, se o calendar_id for o email principal do usuário OAuth,
        devemos usar "primary" em vez do email.

        Args:
            calendar_id: ID do calendário ("primary" ou email)

        Returns:
            "primary" para calendário principal, ou calendar_id original para outros
        """
        # Se for o email principal do usuário OAuth, usar "primary"
        if calendar_id == self.credential.google_email:
            # Não logar o valor: aqui ele é o e-mail da conta (PII) — CodeQL py/clear-text-logging.
            logger.debug("📧 Calendário principal da conta OAuth resolvido para 'primary'")
            return "primary"
        # Caso contrário, usar o calendar_id original
        return calendar_id

    def get(self, calendar_id: CalendarId, event_id: EventId) -> JsonDict | None:
        """
        Busca evento por ID.

        Args:
            calendar_id: ID do calendário
            event_id: ID do evento

        Returns:
            dict com evento ou None se não encontrado
        """
        calendar_id = self._resolve_calendar_id(calendar_id)

        def _get():
            return (
                self.service.events()
                .get(calendarId=calendar_id, eventId=event_id)
                .execute(num_retries=NUM_RETRIES_GOOGLE)
            )

        try:
            return _get()
        except HttpError as e:
            if e.resp.status == 404:
                # Evento não existe
                return None
            raise

    def insert(self, calendar_id: str, event_id: str, payload: dict) -> dict:
        """
        Cria novo evento.

        Args:
            calendar_id: ID do calendário
            event_id: ID do evento (idempotência)
            payload: Dados do evento

        Returns:
            dict com evento criado
        """
        calendar_id = self._resolve_calendar_id(calendar_id)

        # Garantir que o payload tenha o event_id
        body = {**payload, "id": event_id}

        logger.debug(
            f"🔍 OAuthClient.insert() - calendar_id={calendar_id}, "
            f"event_id={event_id}, body_has_id={'id' in body}, body_id={body.get('id')}"
        )

        # RF05/RF06: Ler sendUpdates do settings (configurável via env)
        send_updates = getattr(settings, "GCAL_SEND_UPDATES", "none")

        def _insert():
            try:
                return (
                    self.service.events()
                    .insert(
                        calendarId=calendar_id,
                        body=body,
                        sendUpdates=send_updates,
                        conferenceDataVersion=1,  # RF06: Necessário para criar Google Meet
                    )
                    .execute(num_retries=NUM_RETRIES_GOOGLE)
                )
            except Exception as e:
                logger.error(
                    f"❌ Google Calendar API error - calendar_id={calendar_id}, "
                    f"event_id={body.get('id')}, error={str(e)}"
                )
                raise

        return _insert()

    def update(self, calendar_id: str, event_id: str, payload: dict) -> dict:
        """
        Atualiza evento existente (usa PATCH para atualização parcial).

        Args:
            calendar_id: ID do calendário
            event_id: ID do evento
            payload: Dados do evento

        Returns:
            dict com evento atualizado
        """
        calendar_id = self._resolve_calendar_id(calendar_id)

        # Garantir que o payload tenha o event_id
        body = {**payload, "id": event_id}

        # RF05/RF06: Ler sendUpdates do settings (configurável via env)
        send_updates = getattr(settings, "GCAL_SEND_UPDATES", "none")

        def _update():
            return (
                self.service.events()
                .patch(
                    calendarId=calendar_id,
                    eventId=event_id,
                    body=body,
                    sendUpdates=send_updates,
                    conferenceDataVersion=1,  # RF06: Necessário para atualizar Google Meet
                )
                .execute(num_retries=NUM_RETRIES_GOOGLE)
            )

        return _update()

    def patch_descricao(self, calendar_id: CalendarId, event_id: EventId, descricao: str) -> JsonDict:
        """
        PATCH só da descrição, com `sendUpdates='none'` qualquer que seja o GCAL_SEND_UPDATES.

        Usado depois da cópia Google → Sistema para acertar a linha "📅 Data" da descrição. Não manda
        início, fim, convidados nem conferenceData: o horário veio do Google, e mandá-lo de volta
        desfaria uma edição mais nova feita lá; convite atualizado por e-mail seria ruído.
        """
        calendar_id = self._resolve_calendar_id(calendar_id)

        def _patch():
            return (
                self.service.events()
                .patch(calendarId=calendar_id, eventId=event_id, body={"description": descricao}, sendUpdates="none")
                .execute(num_retries=NUM_RETRIES_GOOGLE)
            )

        return _patch()

    def patch_titulo(self, calendar_id: CalendarId, event_id: EventId, titulo: str) -> JsonDict:
        """
        PATCH só do título, com o `sendUpdates` do GCAL_SEND_UPDATES (CON-08).

        Usado pelo Cancelar evento de formação, que põe "(CANCELADO) " na frente do título: com a chave ligada,
        os convidados recebem o aviso de evento atualizado com o título novo. Não manda `status` (o `confirmed`
        traria de volta um evento apagado) nem horário, descrição ou convidados.
        """
        calendar_id = self._resolve_calendar_id(calendar_id)
        send_updates = getattr(settings, "GCAL_SEND_UPDATES", "none")

        def _patch():
            return (
                self.service.events()
                .patch(calendarId=calendar_id, eventId=event_id, body={"summary": titulo}, sendUpdates=send_updates)
                .execute(num_retries=NUM_RETRIES_GOOGLE)
            )

        return _patch()

    def delete(self, calendar_id: str, event_id: str) -> None:
        """
        Deleta evento.

        Args:
            calendar_id: ID do calendário
            event_id: ID do evento
        """
        calendar_id = self._resolve_calendar_id(calendar_id)

        # RF05/RF06: Ler sendUpdates do settings (configurável via env)
        send_updates = getattr(settings, "GCAL_SEND_UPDATES", "none")

        def _delete():
            return (
                self.service.events()
                .delete(calendarId=calendar_id, eventId=event_id, sendUpdates=send_updates)
                .execute(num_retries=NUM_RETRIES_GOOGLE)
            )

        try:
            _delete()
        except HttpError as e:
            if e.resp.status in (404, 410):
                # Evento já não existe (404) ou foi apagado direto no Google (410) → idempotente
                logger.debug(f"Event {event_id} already deleted ({e.resp.status}) [user: u{self.credential.user_id}]")
                return
            raise

    def list_calendars(self) -> list[JsonDict]:
        """
        Lista calendários disponíveis via Calendar API.

        Returns:
            Lista de dicts com informações dos calendários:
            [{"id": str, "summary": str, "primary": bool, "accessRole": str}, ...]
        """

        def _list_calendars():
            # Usando calendarList API para listar calendários do usuário
            calendar_list = self.service.calendarList().list().execute(num_retries=settings.GCAL_REQUEST_MAX_RETRIES)
            items = calendar_list.get("items", [])

            # Formatar para estrutura consistente
            return [
                {
                    "id": cal.get("id"),
                    "summary": cal.get("summary", ""),
                    "primary": cal.get("primary", False),
                    "accessRole": cal.get("accessRole", ""),  # owner, writer, reader, freeBusyReader
                }
                for cal in items
            ]

        return _list_calendars()

    def list_events(
        self,
        calendar_id: CalendarId,
        *,
        time_min: str | None = None,
        time_max: str | None = None,
        max_results: int = 100,
    ) -> list[JsonDict]:
        """
        Lista eventos de um calendário via Google Calendar API.

        Args:
            calendar_id: ID do calendário
            time_min: Início do intervalo (RFC3339, ex: 2026-04-01T00:00:00-03:00)
            time_max: Fim do intervalo (RFC3339)
            max_results: Máximo de eventos (default 100, max 2500)

        Returns:
            Lista de eventos formatados
        """
        calendar_id = self._resolve_calendar_id(calendar_id)

        def _list_events():
            params: dict[str, Any] = {
                "calendarId": calendar_id,
                "maxResults": min(max_results, 2500),
                "singleEvents": True,
                "orderBy": "startTime",
            }
            if time_min:
                params["timeMin"] = time_min
            if time_max:
                params["timeMax"] = time_max

            result = self.service.events().list(**params).execute(num_retries=settings.GCAL_REQUEST_MAX_RETRIES)
            items = result.get("items", [])

            return [
                {
                    "id": evt.get("id", ""),
                    "summary": evt.get("summary", "(sem título)"),
                    "start": evt.get("start", {}).get("dateTime") or evt.get("start", {}).get("date", ""),
                    "end": evt.get("end", {}).get("dateTime") or evt.get("end", {}).get("date", ""),
                    "status": evt.get("status", ""),
                    "htmlLink": evt.get("htmlLink", ""),
                    "location": evt.get("location", ""),
                    "creator": evt.get("creator", {}).get("email", ""),
                }
                for evt in items
            ]

        return _list_events()

    def list_changes(self, calendar_id: CalendarId, sync_token: str | None) -> tuple[list[JsonDict], str]:
        """
        Lê o que mudou no calendário desde `sync_token` (None = leitura completa), com cancelados.

        Sem `singleEvents`, `orderBy`, `timeMin` ou `updatedMin`: o Google não os aceita junto do
        `syncToken`. Cada página passa pela repetição da biblioteca do Google (5xx, 429, limite de velocidade, rede); o 410 não repete.

        Returns:
            (itens crus de todas as páginas, nextSyncToken da última página)

        Raises:
            SyncTokenExpirado: o Google recusou o token (410)
            RuntimeError: a última página veio sem nextSyncToken
        """
        calendar_id = self._resolve_calendar_id(calendar_id)
        itens: list[JsonDict] = []
        page_token: str | None = None
        while True:
            params: dict[str, Any] = {
                "calendarId": calendar_id,
                "showDeleted": True,
                "maxResults": 2500,
                "fields": CAMPOS_LIST_CHANGES,
            }
            if sync_token:
                params["syncToken"] = sync_token
            if page_token:
                params["pageToken"] = page_token
            try:
                pagina = self.service.events().list(**params).execute(num_retries=NUM_RETRIES_GOOGLE)
            except HttpError as e:
                if e.resp.status == 410:
                    raise SyncTokenExpirado("syncToken recusado pelo Google (410)") from e
                raise
            itens.extend(pagina.get("items", []))
            page_token = pagina.get("nextPageToken")
            if not page_token:
                break

        next_sync_token = pagina.get("nextSyncToken")
        if not next_sync_token:
            raise RuntimeError("Google não devolveu nextSyncToken na última página")
        return itens, next_sync_token

    def health_check(self) -> JsonDict:
        """
        Verifica saúde da integração com Google Calendar API.

        Tenta listar calendários para validar autenticação e conectividade.

        Returns:
            dict com status: {"status": "healthy"|"unhealthy", "details": str}
        """
        try:
            # Tentar listar calendários como health check
            calendars = self.list_calendars()
            return {
                "status": "healthy",
                "client_type": "oauth",
                "google_email": self.credential.google_email,
                "user_id": self.credential.user_id,
                "details": f"Successfully connected to Google Calendar API. {len(calendars)} calendars found.",
            }
        except Exception as e:
            logger.error(f"Google Calendar OAuth health check failed for " f"u{self.credential.user_id}: {e}")
            return {
                "status": "unhealthy",
                "client_type": "oauth",
                "google_email": self.credential.google_email,
                "user_id": self.credential.user_id,
                "details": "Health check failed.",
            }
