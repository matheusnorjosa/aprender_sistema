"""
Test backwards compatibility for modular views package.

Ensures all views are importable from both:
- apps.core.views (new modular package)
- apps.core.views (legacy facade at views.py)
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false, reportUnknownLambdaType=false

from __future__ import annotations


class TestViewsBackwardsCompatibility:
    """Test that all views.py exports remain accessible via legacy import."""

    def test_get_client_ip_importable_from_legacy(self):
        """_get_client_ip should be importable from views (facade)."""
        from apps.core.views import _get_client_ip

        assert callable(_get_client_ip)

    def test_solicitacao_viewset_importable_from_legacy(self):
        """SolicitacaoViewSet should be importable from views (facade)."""
        from apps.core.views import SolicitacaoViewSet

        assert SolicitacaoViewSet is not None

    def test_current_user_view_importable_from_legacy(self):
        """CurrentUserView should be importable from views (facade)."""
        from apps.core.views import CurrentUserView

        assert CurrentUserView is not None


class TestViewsPackageDirectImports:
    """Test that new modular package imports work correctly."""

    def test_solicitacao_module_uses_canonical_viewset(self):
        """views.solicitacao should re-export the active canonical ViewSet."""
        from apps.core.views.solicitacao import SolicitacaoViewSet as ModularViewSet
        from apps.core.views_solicitacao import SolicitacaoViewSet as CanonicalViewSet

        assert ModularViewSet is CanonicalViewSet


class TestViewsPackageStructure:
    """Test that views package has correct structure."""

    def test_package_has_all_attribute(self):
        """views package should have __all__ attribute."""
        from apps.core import views

        assert hasattr(views, "__all__")
        # __all__ pode crescer com novos endpoints/viewsets.
        assert len(views.__all__) >= 30
        assert len(views.__all__) == len(set(views.__all__))
