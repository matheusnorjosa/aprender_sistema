"""VIR-17 D PR 1: a marca de histórico (dados até 31/12/2026, plano mestre de 30/11/2026).

- o evento nasce sem a marca; os três campos ficam fora dos formulários e são só de leitura na API;
- `HISTORICO_ATE` é a data que o roteiro de produção usa (a carga da virada passa a usar no VIR-17 D PR 2);
- a ação `MARCAR_HISTORICO` existe e não trava a virada (o teste da virada está em
  `test_export_contract_importer_virada.py`);
- guardas (verdes já antes da mudança): marcar por `.update()` não mexe em `updated_at` nem no hash do Google, e o
  histórico aprovado continua ocupando a agenda (RD-01);
- a migração 0144 só acrescenta as colunas, com valor padrão no banco.

Fixtures sintéticos, sem dado pessoal.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportPrivateUsage=false, reportArgumentType=false, reportIndexIssue=false

from __future__ import annotations

import importlib
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from django.db import connection, models
from django.db.migrations.operations import AddField, RunPython
from django.utils import timezone
from rest_framework.test import APIClient

import pytest

from apps.core.models import AuditLog, Participation, Solicitacao
from apps.core.services.availability_service import check_conflicts_uncached
from apps.core.services.gcal.payload import compute_payload_hash
from apps.core.tests.factories import SolicitacaoFactory, TipoEventoFactory, UsuarioFactory

pytestmark = pytest.mark.django_db

_CAMPOS = ("historico_marcado", "historico_marcado_em", "historico_marcado_motivo")
TZ = ZoneInfo("America/Fortaleza")


def _evento(**extra) -> Solicitacao:
    inicio = timezone.now() + timedelta(days=3)
    dados = {
        "status": "aprovado",
        "tipo_evento": TipoEventoFactory(nome="Presencial"),
        "encontro": "3",
        "inicio": inicio,
        "fim": inicio + timedelta(hours=2),
        **extra,
    }
    return SolicitacaoFactory(**dados)


def _marcar(s: Solicitacao) -> None:
    """Como o roteiro de produção marca: `.update()`, sem `save()`."""
    Solicitacao.objects.filter(pk=s.pk).update(
        historico_marcado=True, historico_marcado_em=timezone.now(), historico_marcado_motivo="dados_2026"
    )


def test_evento_novo_nasce_sem_a_marca():
    s = _evento()
    s.refresh_from_db()
    assert (s.historico_marcado, s.historico_marcado_em, s.historico_marcado_motivo) == (False, None, "")


def test_data_do_historico():
    from apps.core.models.solicitacao import HISTORICO_ATE

    assert HISTORICO_ATE == date(2026, 12, 31)


@pytest.mark.parametrize("campo", _CAMPOS)
def test_campos_fora_dos_formularios(campo):
    """Mexer pelo admin gravaria um LogEntry, e a virada passaria a ver o evento como tocado por pessoa."""
    assert Solicitacao._meta.get_field(campo).editable is False


def test_api_mostra_a_marca_e_nao_deixa_gravar():
    s = _evento(gcal_status="NONE", external_event_id=None)
    _marcar(s)
    api = APIClient()
    api.force_authenticate(UsuarioFactory(superuser=True))

    lida = api.get(f"/api/solicitacoes/{s.pk}/")
    assert lida.status_code == 200, lida.data
    assert lida.data["historico_marcado"] is True
    assert lida.data["historico_marcado_motivo"] == "dados_2026"
    assert lida.data["historico_marcado_em"]

    Solicitacao.objects.filter(pk=s.pk).update(
        historico_marcado=False, historico_marcado_em=None, historico_marcado_motivo=""
    )
    resposta = api.patch(
        f"/api/solicitacoes/{s.pk}/",
        {"historico_marcado": True, "historico_marcado_motivo": "x", "observacoes": "y"},
        format="json",
    )
    assert resposta.status_code == 200, resposta.data
    s.refresh_from_db()
    assert (s.observacoes, s.historico_marcado, s.historico_marcado_motivo) == ("y", False, "")


def test_acao_marcar_historico_nao_trava_a_virada():
    from apps.core.services import export_contract_importer as importer

    assert AuditLog.Action.MARCAR_HISTORICO == "MARCAR_HISTORICO"
    assert "MARCAR_HISTORICO" in importer._ACOES_SEM_TRAVA


def test_guarda_marcar_por_update_nao_muda_updated_at_nem_o_hash():
    """O hash do Google usa `updated_at`: um `save()` mudaria o hash de todo evento publicado."""
    s = _evento()
    s.refresh_from_db()
    antes = (s.updated_at, compute_payload_hash(s))

    _marcar(s)

    s.refresh_from_db()
    assert s.historico_marcado is True
    assert (s.updated_at, compute_payload_hash(s)) == antes


def test_guarda_historico_aprovado_continua_ocupando_a_agenda():
    """RD-01: a marca não libera a agenda (decisão do dono, 30/11/2026)."""
    formador = UsuarioFactory(username="formador_historico", email="formador_historico@example.invalid")
    dia = date(2026, 3, 10)
    s = _evento(
        inicio=datetime(dia.year, dia.month, dia.day, 8, tzinfo=TZ),
        fim=datetime(dia.year, dia.month, dia.day, 12, tzinfo=TZ),
    )
    Participation.objects.create(solicitacao=s, usuario=formador, role=Participation.Role.FORMADOR)
    _marcar(s)

    resultado = check_conflicts_uncached(
        usuario=formador,
        inicio=datetime(dia.year, dia.month, dia.day, 9, tzinfo=TZ),
        fim=datetime(dia.year, dia.month, dia.day, 11, tzinfo=TZ),
    )

    assert [(c.code, c.ref_id) for c in resultado.conflicts] == [("X", s.pk)]


@pytest.mark.migrations
def test_migracao_0144_so_schema():
    """Só AddField com `db_default`: a versão anterior do código segue gravando durante a troca."""
    migracao = importlib.import_module("apps.core.migrations.0144_solicitacao_historico_marcado").Migration
    ops = migracao.operations

    assert not any(isinstance(op, RunPython) for op in ops)
    assert all(isinstance(op, AddField) for op in ops)
    por_nome = {op.name: op.field for op in ops}
    assert sorted(por_nome) == sorted(_CAMPOS)
    assert por_nome["historico_marcado"].db_default is False
    assert por_nome["historico_marcado_motivo"].db_default == ""
    assert por_nome["historico_marcado_em"].null
    assert por_nome["historico_marcado_em"].db_default is models.NOT_PROVIDED
    assert all(f.editable is False for f in por_nome.values())

    with connection.cursor() as cursor:
        colunas = {c.name for c in connection.introspection.get_table_description(cursor, Solicitacao._meta.db_table)}
    assert set(_CAMPOS) <= colunas
