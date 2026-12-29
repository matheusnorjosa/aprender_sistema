"""
Testes de retrocompatibilidade para arquitetura modular de serializers.

Garante que todos os imports antigos continuam funcionando
apos a modularizacao dos serializers.

Type-checked with Pyright (strict mode).
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false, reportUnknownLambdaType=false

from __future__ import annotations

import pytest


class TestSerializersBackwardsCompatibility:
    """Verifica que imports de serializers continuam funcionando."""

    def test_serializers_are_same_class(self) -> None:
        """Verifica que e a mesma classe em ambos imports."""
        from apps.core.serializers import SolicitacaoSerializer as Serializer1
        from apps.core.serializers.solicitacao import SolicitacaoSerializer as Serializer2

        assert Serializer1 is Serializer2

        from apps.core.serializers import UsuarioAdminSerializer as Usuario1
        from apps.core.serializers.usuario import UsuarioAdminSerializer as Usuario2

        assert Usuario1 is Usuario2

        from apps.core.serializers import MunicipioSerializer as Mun1
        from apps.core.serializers.organizacao import MunicipioSerializer as Mun2

        assert Mun1 is Mun2
