"""
Testes para modelo e seed de PermissaoFuncional (issue #827).
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false, reportUnknownLambdaType=false

from __future__ import annotations

from django.core.management import call_command
from django.db import IntegrityError

import pytest

from apps.core.models import PermissaoFuncional
from apps.core.services.functional_permissions_seed import FUNCTIONAL_PERMISSIONS_SEED, seed_functional_permissions
from apps.core.tests.factories import GroupFactory

pytestmark = pytest.mark.django_db


def _snapshot() -> list[tuple[str, str, tuple[str, ...]]]:
    rows: list[tuple[str, str, tuple[str, ...]]] = []
    for perm in PermissaoFuncional.objects.order_by("codename").prefetch_related("groups"):
        groups = tuple(sorted(perm.groups.values_list("name", flat=True)))
        rows.append((perm.codename, perm.category, groups))
    return rows


def test_permissao_funcional_unique_codename():
    PermissaoFuncional.objects.create(
        codename="permissao_unica",
        label="Permissão Única",
        category="teste",
    )

    with pytest.raises(IntegrityError):
        PermissaoFuncional.objects.create(
            codename="permissao_unica",
            label="Duplicada",
            category="teste",
        )


def test_permissao_funcional_is_system_default_true():
    perm = PermissaoFuncional.objects.create(
        codename="permissao_default",
        label="Permissão Default",
        category="teste",
    )
    assert perm.is_system is True


def test_permissao_funcional_groups_m2m():
    g1 = GroupFactory(name="Grupo Teste 1")
    g2 = GroupFactory(name="Grupo Teste 2")
    perm = PermissaoFuncional.objects.create(
        codename="permissao_m2m",
        label="Permissão M2M",
        category="teste",
    )

    perm.groups.set([g1, g2])

    assert set(perm.groups.values_list("name", flat=True)) == {"Grupo Teste 1", "Grupo Teste 2"}


def test_seed_functional_permissions_idempotent():
    first = seed_functional_permissions()
    snapshot_first = _snapshot()

    second = seed_functional_permissions()
    snapshot_second = _snapshot()

    # Onda 1 C3 (2026-04-27): +1 `manage_internal_actions`. #1656 Feature 2:
    # +1 `publish_setor_solicitacao`. Regra da compra (14/10/2026): +1
    # `create_solicitation_without_purchase`. Total: 18. PR 8 (15/10/2026): -1
    # `approve_solicitation_batch`. Total: 17. Integra (24/11/2026): +1 `access_integra`. Total: 18.
    # Relacionamento (16/12/2026): +1 `create_demanda_municipio`. Total: 19.
    # Eventos sem projeto (17/12/2026): +1 `create_solicitation_without_project`. Total: 20.
    assert len(snapshot_first) == 20
    assert snapshot_first == snapshot_second
    assert first["permissions_created"] + first["permissions_updated"] == 20
    assert second["permissions_created"] == 0
    assert second["permissions_updated"] == 20


def test_seed_functional_permissions_has_no_default_group_links():
    seed_functional_permissions()

    for item in FUNCTIONAL_PERMISSIONS_SEED:
        perm = PermissaoFuncional.objects.get(codename=item.codename)
        groups = tuple(sorted(perm.groups.values_list("name", flat=True)))
        assert groups == ()


def test_seed_functional_permissions_can_assign_groups_in_legacy_mode():
    seed_functional_permissions(assign_default_groups=True)

    for item in FUNCTIONAL_PERMISSIONS_SEED:
        perm = PermissaoFuncional.objects.get(codename=item.codename)
        groups = tuple(sorted(perm.groups.values_list("name", flat=True)))
        assert groups == tuple(sorted(item.group_names))


def test_seed_rbac_includes_functional_permissions():
    call_command("seed_rbac")

    # +manage_internal_actions +publish_setor_solicitacao +create_solicitation_without_purchase
    # -approve_solicitation_batch (PR 8) +access_integra (Integra, 24/11/2026) +create_demanda_municipio
    # +create_solicitation_without_project (eventos sem projeto, 17/12/2026)
    assert PermissaoFuncional.objects.count() == 20
    expected = {item.codename for item in FUNCTIONAL_PERMISSIONS_SEED}
    assert set(PermissaoFuncional.objects.values_list("codename", flat=True)) == expected


def test_seed_functional_permissions_fixture_autouse():
    """
    Fixture autouse de apps.core/tests/conftest.py deve manter baseline disponível.
    """

    assert PermissaoFuncional.objects.count() >= 15  # Post-Epic 4.3
