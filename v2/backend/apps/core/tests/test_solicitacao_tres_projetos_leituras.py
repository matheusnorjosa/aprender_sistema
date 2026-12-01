"""
VIR-17, entrega C — evento de três projetos: título e descrição no Google e exportação LGPD.

Plano aprovado pelo dono (23/11/2026): o trio sai no Google como o par, com os três nomes na ordem das vagas
(`[A / B / C segmento]` e "Projetos: A (COD) / B (COD) / C (COD)"). Com 1 ou 2 projetos, título, descrição e hash
ficam iguais byte a byte (fixados em `test_solicitacao_dois_projetos_leituras.py`). O payload não ganha chave nova.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false

from __future__ import annotations

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from django.utils import timezone

import pytest

from apps.core.models import Projeto, Solicitacao
from apps.core.services.gcal.sync import apply_one_solicitacao
from apps.core.services.gcal_fake_client import FakeCalendarClient
from apps.core.services.gcal_sync_service import build_event_payload, compute_payload_hash
from apps.core.services.lgpd_export_service import build_lgpd_export_data
from apps.core.tests.factories import (
    GerenciaFactory,
    MunicipioFactory,
    ProjetoFactory,
    SolicitacaoFactory,
    TipoEventoFactory,
    UsuarioFactory,
)

pytestmark = pytest.mark.django_db

FORTALEZA = ZoneInfo("America/Fortaleza")
TITULO_DO_TRIO = "CURVELO - MG 4º EF - Presencial [UNI DUNI TESTE / CATAVENTOS TESTE / MIUDEZAS TESTE]"


@pytest.fixture
def trio() -> tuple[Projeto, Projeto, Projeto]:
    """Três projetos SUPER da mesma gerência (grupo válido), na ordem das vagas."""
    gerencia = GerenciaFactory()
    return (
        ProjetoFactory(nome="Uni Duni Teste", codigo="UDT", gerencia=gerencia, super=True),
        ProjetoFactory(nome="Cataventos Teste", codigo="CTV", gerencia=gerencia, super=True),
        ProjetoFactory(nome="Miudezas Teste", codigo="MDZ", gerencia=gerencia, super=True),
    )


def _evento_do_trio(trio, **extra) -> Solicitacao:
    a, b, c = trio
    dados = {
        "municipio": MunicipioFactory(nome="Curvelo", uf="MG"),
        "tipo_evento": TipoEventoFactory(nome="Presencial"),
        "encontro": "4",
        "inicio": datetime(2026, 3, 10, 8, tzinfo=FORTALEZA),
        "fim": datetime(2026, 3, 10, 12, tzinfo=FORTALEZA),
        **extra,
    }
    return SolicitacaoFactory(projeto=a, projeto_2=b, projeto_3=c, **dados)


def test_descricao_e_titulo_do_google_do_trio_levam_os_tres_na_ordem_das_vagas(trio):
    s = _evento_do_trio(trio)

    payload = build_event_payload(s, enable_meet=False)

    assert payload["description"] == (
        f"📋 Solicitação #{s.pk} — AS v2\n\n"
        "📍 Município: Curvelo - MG\n"
        "📂 Projetos: Uni Duni Teste (UDT) / Cataventos Teste (CTV) / Miudezas Teste (MDZ)\n"
        "🎯 Tipo: Presencial\n"
        "🔢 Nº da formação: 4\n"
        "📅 Data: 10/03/2026 08:00 a 10/03/2026 12:00\n"
        "🌐 Modalidade: Presencial"
    )
    assert payload["summary"] == TITULO_DO_TRIO


def test_o_3o_projeto_entra_no_hash_do_payload(trio):
    """Trocar o 3º muda o hash: o drift acha o trio publicado sem ele e o Reapply o corrige."""
    s = _evento_do_trio(trio)
    hash_do_trio = compute_payload_hash(s)

    s.projeto_3 = None  # só em memória

    assert compute_payload_hash(s) != hash_do_trio


def test_nova_tentativa_do_google_cria_o_trio_com_os_tres_nomes(trio):
    """DEF-32: a nova tentativa automática (`somente_criar`) monta o payload na hora, com os três nomes."""
    inicio = timezone.now() + timedelta(days=30)  # o sistema não cria evento passado
    s = _evento_do_trio(trio, status=Solicitacao.Status.APROVADO, inicio=inicio, fim=inicio + timedelta(hours=4))
    client = FakeCalendarClient()

    outcome = apply_one_solicitacao(s, apply_blocked=True, client=client, somente_criar=True)

    assert outcome.action == "CREATE"
    s.refresh_from_db()
    evento = client.get("primary", s.external_event_id)
    assert evento is not None
    assert evento["summary"] == TITULO_DO_TRIO
    assert s.gcal_payload_hash == compute_payload_hash(s)


def test_lgpd_export_leva_o_3o_projeto(trio):
    a, b, c = trio
    titular = UsuarioFactory()
    SolicitacaoFactory(usuario=titular, projeto=a, projeto_2=b, projeto_3=c)

    linha = build_lgpd_export_data(titular, include_audit=False)["solicitations_created"][0]

    assert (linha["projeto__nome"], linha["projeto_2__nome"], linha["projeto_3__nome"]) == (a.nome, b.nome, c.nome)
