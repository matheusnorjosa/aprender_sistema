"""
Testes para MP4 - Query Optimization.

Valida que as otimizações implementadas eliminam N+1 queries em endpoints
críticos de dashboard e export.

Refs: Issue #168, PR #[TBD]
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false, reportUnknownLambdaType=false
from __future__ import annotations

from datetime import timedelta
from typing import TYPE_CHECKING

from django.contrib.auth.models import Group
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

import pytest

from apps.core.models import Solicitacao, Usuario
from apps.core.tests.factories import (
    GroupFactory,
    MunicipioFactory,
    ProjetoFactory,
    SolicitacaoFactory,
    TipoEventoFactory,
    UsuarioFactory,
    com_pacote_do_controle,
)

if TYPE_CHECKING:
    from django.contrib.auth.models import User


@pytest.fixture
def grupos(db: None) -> dict[str, Group]:
    """Cria grupos necessários."""
    controle = GroupFactory(name="Controle")
    superintendencia = GroupFactory(name="Superintendência")
    return {"controle": controle, "superintendencia": superintendencia}


@pytest.fixture
def usuario_controle(db: None, grupos: dict[str, Group]) -> Usuario:
    """Cria usuário com perfil Controle (xdist-safe: unique IDs)."""
    import uuid

    uid = uuid.uuid4().hex[:8]
    usuario = UsuarioFactory(
        username=f"controle_qopt_{uid}",
        email=f"controle_qopt_{uid}@test.com",
        password="senha123",
        cpf=f"111{uid.ljust(8, '0')}",
    )
    usuario.groups.add(grupos["controle"])
    com_pacote_do_controle(usuario)
    return usuario


@pytest.fixture
def usuario_super(db: None, grupos: dict[str, Group]) -> Usuario:
    """Cria usuário com perfil Superintendência (xdist-safe: unique IDs)."""
    import uuid

    uid = uuid.uuid4().hex[:8]
    usuario = UsuarioFactory(
        username=f"super_qopt_{uid}",
        email=f"super_qopt_{uid}@test.com",
        password="senha123",
        cpf=f"222{uid.ljust(8, '0')}",
    )
    usuario.groups.add(grupos["superintendencia"])
    return usuario


@pytest.fixture
def solicitacoes_published(db: None, usuario_controle: User, usuario_super: User) -> list[Solicitacao]:
    """Cria 10 solicitações PUBLISHED para testar N+1."""
    # Criar dependências
    municipio = MunicipioFactory(nome="Salvador", uf="BA", ibge_code="2927408")
    projeto = ProjetoFactory(nome="ACERTA", codigo="ACERTA", fluxo="NAO_SUPER")
    tipo_evento = TipoEventoFactory(nome="Formação")

    # Criar 10 solicitações
    solicitacoes = []
    now = timezone.now()
    for i in range(10):
        sol = SolicitacaoFactory(
            inicio=now + timedelta(hours=i),
            fim=now + timedelta(hours=i + 2),
            municipio=municipio,
            projeto=projeto,
            tipo_evento=tipo_evento,
            usuario=usuario_controle,
            coordenador=usuario_super,
            status="aprovado",
            gcal_status=Solicitacao.GCalStatus.PUBLISHED,
            external_event_id=f"gcal-event-{i}",
            gcal_payload_hash=f"hash-{i}",  # Diferente do hash atual para drift
        )
        solicitacoes.append(sol)

    return solicitacoes


@pytest.mark.django_db
class TestGCalDriftViewOptimization:
    """Testa otimização de GCalDriftView (Issue #168 - correção #1)."""

    def test_no_n_plus_1_with_select_related(
        self,
        solicitacoes_published: list[Solicitacao],
        usuario_controle: User,
    ) -> None:
        """
        Testa que GCalDriftView não tem N+1 queries em FKs (select_related).

        Antes da otimização (MP4):
        - 1 query base (Solicitacao.objects.filter)
        - 5N queries FK (municipio, projeto, tipo_evento, usuario, coordenador) no loop
        - 2N queries M2M (formadores via M2M, participations) no loop
        - Total: 1 + 5×10 + 2×10 = 71 queries

        Depois da otimização:
        - 1 query base com select_related('municipio', 'projeto', 'tipo_evento', 'usuario', 'coordenador')
        - 2N queries M2M (formadores, participations) - não elimináveis com select_related
        - Total: ~22 queries (70% reduction)

        Nota: M2M queries não são elimináveis com select_related.
        Para eliminar M2M seria necessário prefetch_related, mas compute_payload_hash
        acessa formadores de forma genérica e seria complexo otimizar.
        """
        client = APIClient()
        client.force_authenticate(user=usuario_controle)

        # Contar queries
        with CaptureQueriesContext(connection) as queries:
            response = client.get("/api/gcal/drift/")

        # Validar response OK
        assert response.status_code == 200
        assert response.data["count"] == 10  # Todas as 10 têm drift (hash diferente)

        # Validar número de queries (máximo 25):
        # 1-2. Auth/session
        # 3. Solicitacao base com select_related (5 FKs) - ✅ otimizado
        # 4-23. M2M formadores + participations (2N = 20) - não otimizado
        assert len(queries) <= 25, (
            f"Expected ≤25 queries (FK optimized, M2M acceptable), got {len(queries)}. "
            f"Queries: {[q['sql'][:100] + '...' for q in queries]}"
        )


@pytest.mark.django_db
class TestDashboardEventsExportOptimization:
    """Testa otimização de DashboardEventsExportView (Issue #168 - correção #2)."""

    def test_csv_export_no_n_plus_1_with_iterator(
        self,
        solicitacoes_published: list[Solicitacao],
        usuario_controle: User,
    ) -> None:
        """
        Testa que CSV export não tem N+1 queries com .iterator().

        Antes da otimização (MP4):
        - 1 query base
        - 5N queries (municipio, projeto, tipo_evento, usuario, coordenador) no loop
        - Total: 1 + 5×10 = 51 queries

        Depois da otimização:
        - 1 query com select_related('municipio', 'projeto', 'tipo_evento', 'usuario', 'coordenador')
        - Total: 1 query (98% reduction)
        """
        client = APIClient()
        client.force_authenticate(user=usuario_controle)

        # Contar queries
        with CaptureQueriesContext(connection) as queries:
            response = client.get("/api/gcal/dashboard/events/export/?export_format=csv")

        # Validar response OK (CSV)
        assert response.status_code == 200
        assert response["Content-Type"] == "text/csv; charset=utf-8"

        # Validar número de queries (máximo 4: as 2 da capacidade no cache miss — grupos e vínculos
        # que dão pacote, ADR-020 PR B — + a base com select_related + o prefetch de participações)
        assert len(queries) <= 4, (
            f"Expected ≤4 queries with select_related, got {len(queries)}. " f"Queries: {[q['sql'] for q in queries]}"
        )
