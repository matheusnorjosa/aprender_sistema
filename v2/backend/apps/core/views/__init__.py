"""
AS v2 — Core Views Package

Re-exports all views for backwards compatibility.
"""

# pyright: reportUnusedImport=false

from __future__ import annotations

from apps.core.views.acoes_notificacao import AcaoInstanciaViewSet, CicloAcoesViewSet, NotificacaoInternaViewSet
from apps.core.views.admin import (
    AuditLogViewSet,
    FuncoesDoSetorHistoricoView,
    FuncoesDoSetorPreviaView,
    FuncoesDoSetorView,
    GerenciaViewSet,
    GroupViewSet,
    MunicipioViewSet,
    PermissaoFuncionalViewSet,
    ProdutoViewSet,
    ProjetoViewSet,
    RBACMetaView,
    UsuarioAdminViewSet,
)
from apps.core.views.availability import AvailabilityBlockViewSet, AvailabilityCheckManyView, AvailabilityCheckView
from apps.core.views.dat import DATRegistroViewSet, ProjetoGeralViewSet
from apps.core.views.dat_module import (
    DATAcaoViewSet,
    DATAreaViewSet,
    DATCadastroViewSet,
    DATCompraViewSet,
    DATCoordenadorViewSet,
)
from apps.core.views.imports import ImportJobBloqueiosUploadView, ImportJobDetailView, ImportJobListView
from apps.core.views.me import MeEventsListView
from apps.core.views.plano_formacoes import PlanoFormacoesViewSet
from apps.core.views.stats import HomeStatsView

__all__ = [
    # Acoes/Notificacoes internas
    "CicloAcoesViewSet",
    "AcaoInstanciaViewSet",
    "NotificacaoInternaViewSet",
    # Availability
    "AvailabilityBlockViewSet",
    "AvailabilityCheckView",
    "AvailabilityCheckManyView",
    # Admin
    "MunicipioViewSet",
    "ProjetoViewSet",
    "ProdutoViewSet",
    "GerenciaViewSet",
    "UsuarioAdminViewSet",
    "GroupViewSet",
    "PermissaoFuncionalViewSet",
    "FuncoesDoSetorView",
    "FuncoesDoSetorPreviaView",
    "FuncoesDoSetorHistoricoView",
    "RBACMetaView",
    "AuditLogViewSet",
    # DAT Registros
    "DATRegistroViewSet",
    "ProjetoGeralViewSet",
    # DAT Module
    "DATAreaViewSet",
    "DATCoordenadorViewSet",
    "DATAcaoViewSet",
    "DATCompraViewSet",
    "DATCadastroViewSet",
    # Plano Formacoes
    "PlanoFormacoesViewSet",
    # Stats
    "HomeStatsView",
    # Imports (ASQ-005)
    "ImportJobBloqueiosUploadView",
    "ImportJobDetailView",
    "ImportJobListView",
]
