"""
AS v2 — Auditoria Serializers

Serializers para AuditLog.
Clausula Petrea: PA-05 (registro de aprovacoes/reprovacoes).
Type-checked with Pyright (strict mode).
"""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false, reportAttributeAccessIssue=false, reportUntypedBaseClass=false

from __future__ import annotations

import re
from typing import Any

from rest_framework import serializers  # type: ignore[attr-defined]

from apps.core.models import AuditLog
from apps.core.pii import redact_cpf_deep, redact_login_identifier

# SEC-AUDIT-01: PII fields to redact for non-superuser access
_PII_KEYS_TO_REMOVE = {"user_agent"}
# `target_username` pode ser um CPF (username=cpf no import de usuarios) — mascarar
# para nao-superuser na trilha de privilegio (#1672).
_PII_KEYS_TO_MASK = {"ip_address", "google_email", "target_username"}
# Carteira do ICA: quem lê o AuditLog (DAT e Controle) não abre a carteira, então não a remonta pela trilha
# (quem cuida de qual município e projeto). Fica o id do vínculo, quais campos mudaram e, na leitura, a contagem.
_CARTEIRA_SO_IDS = ("vinculo_id", "campos", "rota", "data", "quantidade")


def _mask_ip(ip: str) -> str:
    """Mask last octet of IPv4 address: 192.168.1.100 → 192.168.1.***"""
    parts = ip.split(".")
    if len(parts) == 4:
        return f"{parts[0]}.{parts[1]}.{parts[2]}.***"
    return "***"


def _mask_email(email: str) -> str:
    """Mask email: user@example.com → u***@example.com"""
    match = re.match(r"^(.)", email)
    at_pos = email.find("@")
    if match and at_pos > 0:
        return f"{email[0]}***{email[at_pos:]}"
    return "***"


def _redact_details(details: Any) -> Any:
    """Recursively redact PII from details dict."""
    if not isinstance(details, dict):
        return details

    redacted = {}
    for key, value in details.items():
        if key in _PII_KEYS_TO_REMOVE:
            continue  # Remove entirely
        if key in _PII_KEYS_TO_MASK and isinstance(value, str):
            if key == "ip_address":
                redacted[key] = _mask_ip(value)
            elif key == "google_email":
                redacted[key] = _mask_email(value)
            else:
                redacted[key] = "***"
        elif key == "username" and isinstance(value, str):
            # M03-10 (#1657): 'username' de login pode ser um CPF -> redigir POR VALOR
            # (nao por chave: 'admin'/username real devem passar). Cobre linhas legadas
            # gravadas antes da redacao na escrita (views_auth.py). S5: mesma regra da escrita
            # (qualquer grafia e CPF digitado com digito a menos ou a mais).
            redacted[key] = redact_login_identifier(value)
        elif isinstance(value, dict):
            redacted[key] = _redact_details(value)
        else:
            # S5: texto livre (ex.: `error` do GCal em linha antiga) pode levar o login, que é o CPF.
            redacted[key] = redact_cpf_deep(value)

    return redacted


class AuditLogSerializer(serializers.ModelSerializer):
    """
    Serializer for AuditLog model (read-only).
    PA-05: Usado para rastrear aprovações/reprovações.
    SEC-AUDIT-01: PII redacted for non-superuser; superuser sees full details.
    """

    details = serializers.SerializerMethodField()

    class Meta:
        model = AuditLog
        fields = [
            "id",
            "usuario",
            "action",
            "details",
            "created_at",
        ]
        read_only_fields = ["id", "usuario", "action", "details", "created_at"]

    def to_representation(self, instance: AuditLog) -> dict[str, Any]:
        dados = super().to_representation(instance)
        request: Any = self.context.get("request")
        eh_superusuario = bool(getattr(getattr(request, "user", None), "is_superuser", False))
        if instance.action == AuditLog.Action.FUNCOES_SETOR_ALTERADAS and not eh_superusuario:
            dados["usuario"] = None  # A8: quem salvou, como o motivo, fica só para o superusuário.
        return dados

    def get_details(self, obj: AuditLog) -> Any:
        """Return details with PII redacted for non-superuser."""
        raw = obj.details
        if raw is None:
            return None

        request = self.context.get("request")
        if request and hasattr(request, "user") and request.user.is_superuser:  # type: ignore[union-attr]
            return raw  # Superuser sees everything

        redigido = _redact_details(raw)
        if obj.model_name == "CarteiraVinculo" and isinstance(redigido, dict):
            return {k: v for k, v in redigido.items() if k in _CARTEIRA_SO_IDS}
        if obj.action == AuditLog.Action.FUNCOES_SETOR_ALTERADAS and isinstance(redigido, dict):
            # A8: o motivo e quem ganhou ou perdeu, como o histórico de versões, ficam só para o superusuário.
            return {k: v for k, v in redigido.items() if k not in ("motivo", "pessoas")}
        return redigido
