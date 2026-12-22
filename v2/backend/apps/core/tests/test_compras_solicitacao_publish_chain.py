"""
Issue #723 - Cadeia funcional compras -> solicitacao -> publish gcal.

Regra da compra (14/10/2026): a compra que libera o par é a `DATCompra`, lançada pela tela de
Compras do DAT (`/api/dat/compras-materiais/`), não mais o import da lista antiga.

Objetivo:
- Cobrir o fluxo feliz ponta-a-ponta usando endpoints reais do backend.
- Cobrir o fluxo invalido sem compra elegivel (municipio + projeto).
- Manter execucao deterministica no CI (sem dependencia externa real).
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false, reportUnknownLambdaType=false

from __future__ import annotations

from datetime import timedelta
from unittest.mock import MagicMock, patch
from uuid import uuid4

from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

import pytest

from apps.core.models import AuditLog, DATCompra, Solicitacao, Usuario
from apps.core.tests.factories import (
    GerenciaFactory,
    MunicipioFactory,
    ProjetoFactory,
    TipoEventoFactory,
    UsuarioFactory,
    com_pacote_do_controle,
    com_papel,
)

pytestmark = pytest.mark.django_db


def _create_user_in_group(*, prefix: str, group_name: str, gerencia=None) -> Usuario:
    """`gerencia`: onde o papel da função vale (PR 9: o coordenador cria só em projeto da gerência dele)."""
    uid = uuid4().hex[:8]
    user = UsuarioFactory(
        username=f"{prefix}_{uid}",
        email=f"{prefix}_{uid}@example.com",
        password="testpass",
        cpf=str(uuid4().int % 10**11).zfill(11),
        groups=[group_name],
        groups__gerencia=gerencia,
    )
    return user


def _lancar_compra(client: APIClient, *, municipio, projeto, descricao: str) -> None:
    """Lança a compra pela tela de Compras do DAT (endpoint real)."""
    response = client.post(
        "/api/dat/compras-materiais/",
        {
            "municipio": municipio.id,
            "projeto": projeto.id,
            "descricao_produto": descricao,
            "tipo": "Professor",
            "quantidade": 10,
            "ano_uso": 2026,
            "data_compra": "2026-03-10",
        },
        format="json",
        secure=True,
    )
    assert response.status_code == 201, getattr(response, "data", response.content)


@override_settings(GCAL_CLIENT="google")
def test_happy_path_import_compra_create_solicitacao_approve_and_publish():
    """
    Fluxo feliz esperado:
    lança compra -> cria solicitacao valida -> aprova -> publish retorna sucesso.
    """
    client = APIClient()

    # O Controle lança a compra (policy `view_compras_stats`) e publica.
    gerencia = GerenciaFactory()
    user_controle = _create_user_in_group(prefix="controle_chain", group_name="Controle")
    user_coordenador = _create_user_in_group(prefix="coord_chain", group_name="Coordenador", gerencia=gerencia)
    # PR 11: aprova pelo vínculo no Controle (o par Superintendência + Gerente não aprova).
    user_super = _create_user_in_group(prefix="super_chain", group_name="Superintendência")
    com_papel(user_super, "GERENTE")
    com_pacote_do_controle(user_super)

    municipio = MunicipioFactory(nome="Fortaleza", uf="CE", ativo=True)
    projeto = ProjetoFactory(nome="Novo Lendo", codigo="NL", fluxo="SUPER", ativo=True, gerencia=gerencia)
    tipo_evento = TipoEventoFactory(nome="Formacao")

    # 1) Compra lançada via endpoint real.
    client.force_authenticate(user=user_controle)
    _lancar_compra(client, municipio=municipio, projeto=projeto, descricao="LIVRO NOVO LENDO")
    assert DATCompra.objects.filter(municipio=municipio, projeto=projeto).exists()

    # 2) Criacao da solicitacao (projeto SUPER => pendente).
    client.force_authenticate(user=user_coordenador)
    inicio = timezone.now() + timedelta(days=5)
    fim = inicio + timedelta(hours=2)
    create_response = client.post(
        "/api/solicitacoes/",
        {
            "municipio": municipio.id,
            "projeto": projeto.id,
            "tipo_evento": tipo_evento.id,
            "coordenador_acompanha": False,
            "tipo": "evento",
            "inicio": inicio.isoformat(),
            "fim": fim.isoformat(),
        },
        format="json",
        secure=True,
    )
    assert create_response.status_code == 201, create_response.data
    solicitacao_id = int(create_response.data["id"])
    assert create_response.data["status"] == "pendente"

    # 3) Transicao de estado pendente -> aprovado.
    client.force_authenticate(user=user_super)
    approve_response = client.patch(f"/api/solicitacoes/{solicitacao_id}/approve/", format="json", secure=True)
    assert approve_response.status_code == 200, approve_response.data
    assert approve_response.data["solicitacao"]["status"] == "aprovado"

    # 4) Publish com task mockada (deterministico, sem dependencia externa real).
    mock_task_result = MagicMock()
    mock_task_result.id = "task-chain-001"

    with patch("apps.core.tasks.task_publish_solicitacao_to_gcal.delay", return_value=mock_task_result) as mock_delay:
        client.force_authenticate(user=user_controle)
        publish_response = client.post(f"/api/solicitacoes/{solicitacao_id}/publish/", format="json", secure=True)

    assert publish_response.status_code == 202, publish_response.data
    assert publish_response.data["task_id"] == "task-chain-001"
    mock_delay.assert_called_once()

    solicitacao = Solicitacao.objects.get(pk=solicitacao_id)
    assert solicitacao.status == "aprovado"
    assert solicitacao.gcal_status == Solicitacao.GCalStatus.PENDING

    logs = AuditLog.objects.filter(action="PUBLISH_GCAL_REQUESTED", model_name="Solicitacao")
    assert any((log.details or {}).get("solicitacao_id") == solicitacao_id for log in logs)


def test_pair_municipio_projeto_without_compra_goes_to_approval():
    """
    Município/projeto sem compra elegível: cria, mas vai para aprovação (pedido do dono, 03/11/2026).
    """
    client = APIClient()

    # Tudo na mesma gerência: o escopo de gerência (PR 9) não interfere.
    gerencia = GerenciaFactory()
    user_controle = _create_user_in_group(prefix="controle_invalid", group_name="Controle")
    user_coordenador = _create_user_in_group(prefix="coord_invalid", group_name="Coordenador", gerencia=gerencia)

    municipio = MunicipioFactory(nome="Sobral", uf="CE", ativo=True)
    projeto_com_compra = ProjetoFactory(nome="Novo Lendo", codigo="NL2", fluxo="SUPER", ativo=True, gerencia=gerencia)
    projeto_sem_compra = ProjetoFactory(nome="ACerta", codigo="AC", fluxo="SUPER", ativo=True, gerencia=gerencia)
    tipo_evento = TipoEventoFactory(nome="Acompanhamento")

    # Compra lançada somente para "Novo Lendo".
    client.force_authenticate(user=user_controle)
    _lancar_compra(client, municipio=municipio, projeto=projeto_com_compra, descricao="LIVRO NOVO LENDO")
    # compra em outro município: sem compra aqui, mas não "em espera" (que segue recusado)
    outro = MunicipioFactory(nome="Crato", uf="CE", ativo=True)
    _lancar_compra(client, municipio=outro, projeto=projeto_sem_compra, descricao="LIVRO ACERTA")
    assert DATCompra.objects.filter(municipio=municipio, projeto=projeto_com_compra).exists()
    assert not DATCompra.objects.filter(municipio=municipio, projeto=projeto_sem_compra).exists()

    # Cria solicitacao para projeto sem compra => pendente, marcada sem compra.
    client.force_authenticate(user=user_coordenador)
    inicio = timezone.now() + timedelta(days=3)
    fim = inicio + timedelta(hours=2)
    create_response = client.post(
        "/api/solicitacoes/",
        {
            "municipio": municipio.id,
            "projeto": projeto_sem_compra.id,
            "tipo_evento": tipo_evento.id,
            "coordenador_acompanha": False,
            "tipo": "evento",
            "inicio": inicio.isoformat(),
            "fim": fim.isoformat(),
        },
        format="json",
        secure=True,
    )

    assert create_response.status_code == 201, create_response.data
    assert create_response.data["status"] == "pendente"
    assert create_response.data["sem_compra"] is True
