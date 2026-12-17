"""
Test backwards compatibility for modular views_gcal package.

Ensures all views and helpers are importable from apps.core.views_gcal
after refactoring from views_gcal.py + views_gcal_dashboard.py to views_gcal/ package.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false, reportUnknownLambdaType=false

from __future__ import annotations

import pytest


class TestViewsGCalBackwardsCompatibility:
    """Test that all views_gcal exports remain accessible."""

    def test_dashboard_events_pagination_importable(self):
        """DashboardEventsPagination should be importable from views_gcal."""
        from apps.core.views_gcal import DashboardEventsPagination

        assert DashboardEventsPagination is not None

    def test_filter_events_queryset_helper_importable(self):
        """_filter_events_queryset should be importable from views_gcal."""
        from apps.core.views_gcal import _filter_events_queryset

        assert callable(_filter_events_queryset)

    def test_apply_common_filters_helper_importable(self):
        """_apply_common_filters should be importable from views_gcal."""
        from apps.core.views_gcal import _apply_common_filters

        assert callable(_apply_common_filters)


class TestViewsGCalModuleStructure:
    """Test that views_gcal package has correct structure."""

    def test_package_has_all_attribute(self):
        """views_gcal package should have __all__ attribute."""
        import apps.core.views_gcal as views_gcal

        assert hasattr(views_gcal, "__all__")
        assert (
            len(views_gcal.__all__) == 19
        )  # 3 core (calendars/health/circuit-breaker) + 3 helpers + 4 summary + 3 batch + 4 detail + 2 insights
