"""
Google Calendar Sync Service - Re-export Facade

This file provides backwards-compatible re-exports from the modular
apps.core.services.gcal package.

For new code, prefer importing directly from:
- apps.core.services.gcal.types (Action, SyncOutcome)
- apps.core.services.gcal.utils (_payload_hash)
- apps.core.services.gcal.client (CalendarClientAdapter)
- apps.core.services.gcal.validation (_validate_event_id, _event_id_for)
- apps.core.services.gcal.payload (build_*, compute_payload_hash)
- apps.core.services.gcal.sync (apply_one_solicitacao, upsert_one, etc.)
"""

# pyright: reportUnusedImport=false, reportPrivateUsage=false

from __future__ import annotations

from apps.core.services.gcal import (  # Types; Client; Validation; Payload; Sync
    CalendarClientAdapter,
    SyncOutcome,
    _event_id_for,
    apply_one_solicitacao,
    build_attendees_for_solicitacao,
    build_event_payload,
    build_preview_for_solicitacao,
    cancel_solicitacao,
    compute_payload_hash,
    marcar_cancelado_no_google,
    resync_solicitacao,
    upsert_one,
)

__all__ = [
    # Types
    "SyncOutcome",
    # Client
    "CalendarClientAdapter",
    # Validation
    "_event_id_for",
    # Payload
    "build_attendees_for_solicitacao",
    "build_event_payload",
    "build_preview_for_solicitacao",
    "compute_payload_hash",
    # Sync
    "apply_one_solicitacao",
    "cancel_solicitacao",
    "marcar_cancelado_no_google",
    "resync_solicitacao",
    "upsert_one",
]
