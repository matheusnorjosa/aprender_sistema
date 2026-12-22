"""
AS v2 — Agenda Serializers

Serializers para AvailabilityBlock.
Clausulas Petreas: RD-02, RD-03.
Type-checked with Pyright (strict mode).
"""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false, reportAttributeAccessIssue=false, reportUntypedBaseClass=false

from __future__ import annotations

from typing import Any

from rest_framework import serializers  # type: ignore[attr-defined]

from apps.core.models import AvailabilityBlock


class AvailabilityBlockSerializer(serializers.ModelSerializer):
    """
    Serializer for AvailabilityBlock model.

    Status é auto-aprovado no ViewSet.perform_create().
    Usuario é preenchido automaticamente com request.user no ViewSet,
    salvo se o requester delegar via `usuario_id` (PR 13 hardening RBAC,
    2026-05-04). Validação de permissão de delegar fica no ViewSet
    (`perform_create`), não aqui — anti-enumeração: requester não
    autorizado recebe 403 ANTES de qualquer lookup do target.
    """

    # PR 13: write-only opcional para delegação. IntegerField (não
    # PrimaryKeyRelatedField) para evitar lookup de Usuario antes da
    # validação de permissão — vazaria enumeração de IDs por 400 vs 403.
    usuario_id = serializers.IntegerField(required=False, write_only=True)

    # Nome do dono do bloqueio (read-only): `usuario` sai como id, então a tela
    # precisa deste campo para exibir DE QUEM é o bloqueio (o FE já o consome).
    usuario_nome = serializers.SerializerMethodField()
    # Quem criou o bloqueio (17/12/2026): a lista mostra de quem é e quem lançou. Vazio no registro antigo (NULL).
    created_by_nome = serializers.SerializerMethodField()

    class Meta:
        model = AvailabilityBlock
        fields = [
            "id",
            "usuario",
            "usuario_id",
            "usuario_nome",
            "created_by_nome",
            "inicio",
            "fim",
            "tipo",
            "motivo",
            "status",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "usuario", "status", "created_at", "updated_at"]

    def get_usuario_nome(self, obj: AvailabilityBlock) -> str:
        u = getattr(obj, "usuario", None)
        if u is None:
            return ""
        return str(u)  # nome, ou "Usuario #id": nunca o login (CPF)

    def get_created_by_nome(self, obj: AvailabilityBlock) -> str:
        u = obj.created_by
        return str(u) if u is not None else ""  # mesmo critério do `usuario_nome`: nunca o login (CPF)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        """
        Aceita updates parciais sem estourar KeyError.
        """
        instance = getattr(self, "instance", None)
        inicio = attrs.get("inicio", getattr(instance, "inicio", None))
        fim = attrs.get("fim", getattr(instance, "fim", None))

        if inicio is not None and fim is not None:
            if fim <= inicio:
                raise serializers.ValidationError({"fim": "O fim do bloqueio deve ser posterior ao início."})

        return super().validate(attrs)
