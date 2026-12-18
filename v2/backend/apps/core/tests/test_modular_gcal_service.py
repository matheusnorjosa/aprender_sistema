"""
Test backwards compatibility for modular gcal service package.

Ensures all functions and classes are importable from both:
- apps.core.services.gcal (new modular package)
- apps.core.services.gcal_sync_service (legacy facade)
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false, reportUnknownLambdaType=false

from __future__ import annotations

import pytest


class TestGCalServiceBackwardsCompatibility:
    """Test that all gcal_sync_service exports remain accessible."""

    def test_action_type_importable_from_legacy(self):
        """Action type alias should be importable from gcal_sync_service."""
        from apps.core.services.gcal_sync_service import Action

        assert Action is not None

    def test_payload_hash_importable_from_legacy(self):
        """_payload_hash should be importable from gcal_sync_service."""
        from apps.core.services.gcal_sync_service import _payload_hash

        assert callable(_payload_hash)

    def test_validate_event_id_importable_from_legacy(self):
        """_validate_event_id should be importable from gcal_sync_service."""
        from apps.core.services.gcal_sync_service import _validate_event_id

        assert callable(_validate_event_id)


class TestGCalPackageStructure:
    """Test that gcal package has correct structure."""

    def test_package_has_all_attribute(self):
        """gcal package should have __all__ attribute."""
        import apps.core.services.gcal as gcal

        assert hasattr(gcal, "__all__")
        assert (
            len(gcal.__all__) == 15
        )  # All exports (_retry_with_backoff saiu no FER-60; CON-08 trouxe marcar_cancelado_no_google)
