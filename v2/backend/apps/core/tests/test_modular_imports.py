"""
Testes de retrocompatibilidade para arquitetura modular.

Garante que todos os imports antigos continuam funcionando
apos a modularizacao dos models.

Type-checked with Pyright (strict mode).
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false, reportUnknownLambdaType=false

from __future__ import annotations

import pytest


class TestModelsBackwardsCompatibility:
    """Verifica que imports de models continuam funcionando."""

    def test_direct_import_usuario(self) -> None:
        """Import direto: from apps.core.models.usuario import Usuario"""
        from apps.core.models.usuario import Usuario

        assert Usuario is not None
        assert Usuario._meta.db_table == "core_usuario"

    def test_direct_import_solicitacao(self) -> None:
        """Import direto: from apps.core.models.solicitacao import X"""
        from apps.core.models.solicitacao import Participation, Solicitacao

        assert Solicitacao is not None
        assert Participation is not None
        assert Solicitacao._meta.db_table == "core_solicitacao"

    def test_direct_import_agenda(self) -> None:
        """Import direto: from apps.core.models.agenda import X"""
        from apps.core.models.agenda import AvailabilityBlock

        assert AvailabilityBlock is not None
        assert AvailabilityBlock._meta.db_table == "core_availability_block"

    def test_direct_import_config(self) -> None:
        """Import direto: from apps.core.models.config import X"""
        from apps.core.models.config import Config

        assert Config is not None
        assert Config._meta.db_table == "core_config"

    def test_direct_import_auditoria(self) -> None:
        """Import direto: from apps.core.models.auditoria import X"""
        from apps.core.models.auditoria import AuditLog

        assert AuditLog is not None
        assert AuditLog._meta.db_table == "core_audit_log"

    def test_direct_import_integracao(self) -> None:
        """Import direto: from apps.core.models.integracao import X"""
        from apps.core.models.integracao import GoogleOAuthCredential

        assert GoogleOAuthCredential is not None
        assert GoogleOAuthCredential._meta.db_table == "core_google_oauth_credential"

    def test_all_exports_defined(self) -> None:
        """Verifica que __all__ esta definido corretamente."""
        from apps.core import models

        assert hasattr(models, "__all__")
        exports = models.__all__
        exports_set = set(exports)

        # Sem nomes duplicados no contrato de export
        assert len(exports) == len(exports_set)

        # Exports essenciais para retrocompatibilidade
        assert {"Usuario", "Projeto", "Solicitacao", "Participation", "EquipeGerencia"}.issubset(exports_set)
