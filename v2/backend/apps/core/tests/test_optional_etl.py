"""
Tests verifying ETL module removal (#967, #971).

Verifies that core services work independently.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false, reportUnknownLambdaType=false

from __future__ import annotations


class TestETLRemoved:
    """Core services keep working without the removed ETL module."""

    def test_core_services_work_without_dat_ingest(self):
        """Core services (normalize, resolvers) work independently."""
        from apps.core.services import norm_text, resolve_municipio

        assert norm_text("  Test  ") == "test"
        assert callable(resolve_municipio)
