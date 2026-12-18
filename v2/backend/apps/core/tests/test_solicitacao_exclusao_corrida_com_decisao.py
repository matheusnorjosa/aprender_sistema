"""
Corrida do Excluir com a decisão de outra pessoa (auditoria de 08/12/2026, C1).

O `perform_destroy` checava `status` e "já decidida" sem trava e só depois travava a linha, relendo apenas os
campos do Google. Uma aprovação (ou reprovação) que commitava nesse intervalo era apagada junto com o registro da
decisão, contra a regra "já decidida não se exclui". Agora a decisão é relida sob a trava, no mesmo atomic do DELETE.

Sem threads: o gancho em `ids_ja_decididas` (a checagem sem trava) responde o estado de ANTES e, na sequência,
faz a decisão pela API, como se outra pessoa tivesse decidido no intervalo entre a checagem e a trava.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false

from __future__ import annotations

from datetime import timedelta
from unittest.mock import patch

from django.utils import timezone
from rest_framework.test import APIClient

import pytest

from apps.core.models import AuditLog, Participation, Solicitacao
from apps.core.services.solicitacao_exclusao import ids_ja_decididas as ids_ja_decididas_real
from apps.core.tests.factories import (
    GerenciaFactory,
    MunicipioFactory,
    ProjetoFactory,
    SolicitacaoFactory,
    TipoEventoFactory,
    UsuarioFactory,
    liberar_par,
)

pytestmark = pytest.mark.django_db


@pytest.fixture
def gerencia():
    return GerenciaFactory()


@pytest.fixture
def coordenador(gerencia):
    return UsuarioFactory(groups=["Coordenador"], groups__gerencia=gerencia)


@pytest.fixture
def aprovador():
    return UsuarioFactory(is_superuser=True, is_staff=True)


@pytest.fixture
def municipio():
    return MunicipioFactory(nome="Municipio Corrida", uf="CE", ativo=True)


def _pendente(coordenador, municipio, fluxo, gerencia=None):
    """SUPER usa a gerência padrão da fábrica (só vale na Superintendência); NAO_SUPER, a do coordenador."""
    projeto = ProjetoFactory(nome=f"Projeto Corrida {fluxo}", fluxo=fluxo, gerencia=gerencia)
    liberar_par(municipio, projeto)
    inicio = (timezone.now() + timedelta(days=10)).replace(hour=12, minute=0, second=0, microsecond=0)
    sol = SolicitacaoFactory(
        usuario=coordenador,
        coordenador=coordenador,
        municipio=municipio,
        projeto=projeto,
        tipo_evento=TipoEventoFactory(nome="Formacao Corrida"),
        inicio=inicio,
        fim=inicio + timedelta(hours=3),
        status="pendente",
    )
    Participation.objects.create(solicitacao=sol, usuario=coordenador, role="COORDENADOR")
    formador = UsuarioFactory(groups=["Formador"], groups__gerencia=projeto.gerencia)
    Participation.objects.create(solicitacao=sol, usuario=formador, role="FORMADOR")
    return sol


def _client(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


def _decisao_no_intervalo(decidir):
    """Gancho: a 1ª chamada de `ids_ja_decididas` (a sem trava) devolve o estado de antes e depois `decidir()`."""
    chamadas = []

    def checagem_e_decisao(ids):
        antes = ids_ja_decididas_real(ids)
        chamadas.append(1)
        if len(chamadas) == 1:
            decidir()
        return antes

    return patch("apps.core.views_solicitacao.ids_ja_decididas", side_effect=checagem_e_decisao)


def test_aprovacao_no_intervalo_nao_e_apagada(coordenador, aprovador, municipio):
    sol = _pendente(coordenador, municipio, "SUPER")

    def aprovar():
        resp = _client(aprovador).patch(f"/api/solicitacoes/{sol.id}/approve/", {}, format="json")
        assert resp.status_code == 200, resp.data

    with _decisao_no_intervalo(aprovar):
        resp = _client(coordenador).delete(f"/api/solicitacoes/{sol.id}/")

    assert resp.status_code == 400, resp.data
    sol.refresh_from_db()  # a linha continua, com a decisão
    assert sol.status == "aprovado"
    assert AuditLog.objects.filter(action="APPROVE", details__solicitacao_id=sol.id).exists()
    assert not AuditLog.objects.filter(action="DELETE", model_name="Solicitacao").exists()


def test_reprovacao_no_intervalo_nao_e_apagada(coordenador, aprovador, municipio, gerencia):
    sol = _pendente(coordenador, municipio, "NAO_SUPER", gerencia)

    def reprovar():
        resp = _client(aprovador).patch(
            f"/api/solicitacoes/{sol.id}/reject/", {"justificativa": "Sem vaga na agenda."}, format="json"
        )
        assert resp.status_code == 200, resp.data

    with _decisao_no_intervalo(reprovar):
        resp = _client(coordenador).delete(f"/api/solicitacoes/{sol.id}/")

    assert resp.status_code == 400, resp.data
    sol.refresh_from_db()
    assert sol.status == "reprovado"
    assert AuditLog.objects.filter(action="REJECT", details__solicitacao_id=sol.id).exists()
    assert not AuditLog.objects.filter(action="DELETE", model_name="Solicitacao").exists()


def test_sem_decisao_no_intervalo_a_pendente_continua_excluivel(coordenador, municipio):
    """Controle: a releitura sob trava não pode barrar o Excluir comum."""
    sol = _pendente(coordenador, municipio, "SUPER")

    resp = _client(coordenador).delete(f"/api/solicitacoes/{sol.id}/")

    assert resp.status_code == 204, getattr(resp, "data", None)
    assert not Solicitacao.objects.filter(pk=sol.pk).exists()
