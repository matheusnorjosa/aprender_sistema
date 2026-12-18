"""Carga da virada (`--mode virada`, plano do importador da virada, 16/10/2026, §1-§3 e §9).

Princípio do dono: a carga é uma só. O que foi mexido pela tela vence; o resto recebe o estado da
planilha do dia. Regras cobertas (numeração da §6.1 do plano):

- "tocado" (§2, R2 + decisões 1 e 6): pessoa = AuditLog com ip (texto) numa ação de edição/Google pela
  tela, ou LogEntry do admin; aprovação pela tela NÃO conta; publicado pelo sistema = qualquer rastro do
  Google; script = trava só os campos de dado que ele mudou (status nunca trava); o próprio importador não
  conta.
- Por evento: projeto (só pela disciplina) → data e hora → formadores → status (cancelado → reprovado;
  senão mudança material em SUPER aprovado → pendente; nunca aprova, nunca tira de reprovado) → AuditLog.
- Participantes: só FORMADOR troca; CONVIDADO só acrescenta (salvo o do formador que sai); COORDENADOR e
  COORD_ACOMPANHA nunca mudam.
- Passado novo é criado. Evento apagado no sistema não é recriado. Linha incompleta não esconde o evento.
- Marca `publicado_fora_do_sistema` em quem está no Google pela planilha. A carga nunca chama o Google.

Fixtures sintéticos, sem dado pessoal.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportOptionalMemberAccess=false, reportPrivateUsage=false, reportArgumentType=false

from __future__ import annotations

import csv
import io
import json
from datetime import date, datetime, time
from decimal import Decimal
from typing import Any
from unittest.mock import patch
from zoneinfo import ZoneInfo

from django.contrib.admin.models import CHANGE, LogEntry
from django.contrib.contenttypes.models import ContentType
from django.core.management import call_command
from django.core.management.base import CommandError
from django.utils import timezone
from rest_framework.test import APIClient

import pytest

from apps.core.models import AuditLog, Gerencia, Municipio, TipoEvento, Usuario
from apps.core.models.solicitacao import Participation, Solicitacao
from apps.core.services import export_contract_importer
from apps.core.services.export_contract_importer import ExportContractImporter
from apps.core.services.solicitacao_publish import motivo_nao_publicavel
from apps.core.tests.factories import (
    GerenciaFactory,
    MunicipioFactory,
    ProjetoFactory,
    TipoEventoFactory,
    UsuarioFactory,
    liberar_par,
)

pytestmark = pytest.mark.django_db

_FORTALEZA = ZoneInfo("America/Fortaleza")
HOJE = date(2026, 10, 16)
FUTURO = date(2026, 11, 5)
FUTURO_ISO = FUTURO.isoformat()
PASSADO = date(2026, 9, 10)
PASSADO_ISO = PASSADO.isoformat()

_SOL_COLS = [
    "evento_id",
    "municipio",
    "uf",
    "projeto",
    "disciplina",
    "tipo_evento",
    "data",
    "hora_inicio",
    "hora_fim",
    "segmento",
    "solicitante_cpf",
    "cancelado",
    "evento_ids_anteriores",
    "segmento_norm",
    "linha_completa",
    "aprovado",
    "na_agenda_google",
    "external_event_id",
    "external_event_id_confianca",
    "projetos",
    "encontro",
]
_PART_COLS = ["evento_id", "usuario", "usuario_cpf", "usuario_email", "role", "match_procedencia"]
_CPF_COORD = "11144477735"
_CPF_F1 = "52998224725"
_CPF_F2 = "39053344705"
_CPF_F3 = "86288366757"
_CPF_INATIVO = "71428793860"
_ADMIN_IP = "10.0.0.7"


@pytest.fixture(autouse=True)
def hoje_fixo(monkeypatch):
    monkeypatch.setattr(export_contract_importer, "_hoje", lambda: HOJE)


@pytest.fixture
def m():
    """Mestres sintéticos. `m.nao_super`, `m.super`, agrupador Superativar e os dois irmãos de disciplina."""
    MunicipioFactory(nome="Cidade X", uf="CE", ativo=True)
    MunicipioFactory(nome="Cidade Y", uf="CE", ativo=True)
    TipoEventoFactory(nome="Formacao")

    class _M:
        coord = UsuarioFactory(username="coord1", cpf=_CPF_COORD, email="coord1@example.invalid")
        f1 = UsuarioFactory(username="form1", cpf=_CPF_F1, email="form1@example.invalid")
        f2 = UsuarioFactory(username="form2", cpf=_CPF_F2, email="form2@example.invalid")
        f3 = UsuarioFactory(username="form3", cpf=_CPF_F3, email="form3@example.invalid")
        inativo = UsuarioFactory(
            username="form_inativo", cpf=_CPF_INATIVO, email="inativo@example.invalid", is_active=False
        )
        nao_super = ProjetoFactory(nome="Projeto X", fluxo="NAO_SUPER")
        super = ProjetoFactory(nome="Projeto S", fluxo="SUPER")
        outro = ProjetoFactory(nome="Projeto Y", fluxo="NAO_SUPER")
        superativar = ProjetoFactory(nome="Superativar", fluxo="SUPER")
        sup_ling = ProjetoFactory(nome="Superativar Linguagens", fluxo="SUPER")
        sup_mat = ProjetoFactory(nome="Superativar Matemática", fluxo="SUPER")

    return _M


@pytest.fixture
def g():
    """#2036: projetos SUPER da Superintendência (os pares da planilha), a série do Catavento e um de outra
    gerência (par inválido)."""
    sup, _ = Gerencia.objects.get_or_create(nome="SUPERINTENDENCIA", defaults={"nome_setor": "Super"})

    class _G:
        uni = ProjetoFactory(nome="UNI DUNI TÊ", fluxo="SUPER", gerencia=sup)
        cat = ProjetoFactory(nome="Cataventos", fluxo="SUPER", gerencia=sup)
        miu = ProjetoFactory(nome="Projeto Miudezas e Descobertas", fluxo="SUPER", gerencia=sup)
        serie = ProjetoFactory(nome="PROJETO CATAVENTO 2", fluxo="SUPER", gerencia=sup)
        fora = ProjetoFactory(nome="Projeto Outra Gerencia", fluxo="SUPER", gerencia=GerenciaFactory())

    return _G


def _par(*nomes: str) -> str:
    """Coluna `projetos` do solicitacao.csv: array JSON com os nomes da planilha."""
    return json.dumps(list(nomes), ensure_ascii=False)


def _sol(**kw: str) -> dict[str, str]:
    base = {
        "evento_id": "EV1",
        "municipio": "Cidade X",
        "uf": "CE",
        "projeto": "Projeto X",
        "disciplina": "",
        "tipo_evento": "Formacao",
        "data": FUTURO_ISO,
        "hora_inicio": "08:00",
        "hora_fim": "12:00",
        "segmento": "3º ano",
        "solicitante_cpf": _CPF_COORD,
        "cancelado": "",
        "evento_ids_anteriores": "[]",
        "segmento_norm": "",
        "linha_completa": "true",
        "aprovado": "",
        "na_agenda_google": "",
        "external_event_id": "",
        "external_event_id_confianca": "",
        "projetos": "",
    }
    base.update(kw)
    return base


def _part(
    evento_id: str, cpf: str = _CPF_F1, role: str = "FORMADOR", nome: str = "", email: str = ""
) -> dict[str, str]:
    return {
        "evento_id": evento_id,
        "usuario": nome,
        "usuario_cpf": cpf,
        "usuario_email": email,
        "role": role,
        "match_procedencia": "cpf" if cpf else "",
    }


def _csv(cols: list[str], rows: list[dict[str, str]]) -> str:
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=cols)
    w.writeheader()
    w.writerows(rows)
    return buf.getvalue()


_seq = iter(range(1, 10_000))


def _export(tmp_path, sols: list[dict[str, str]], parts: list[dict[str, str]] | None = None) -> str:
    d = tmp_path / f"x{next(_seq)}"
    d.mkdir()
    parts = parts if parts is not None else []
    (d / "solicitacao.csv").write_text(_csv(_SOL_COLS, sols), encoding="utf-8")
    (d / "participation.csv").write_text(_csv(_PART_COLS, parts), encoding="utf-8")
    entities = {
        "solicitacao": {"file_csv": "solicitacao.csv", "rows": len(sols)},
        "participation": {"file_csv": "participation.csv", "rows": len(parts)},
    }
    (d / "manifest.json").write_text(json.dumps({"entities": entities}), encoding="utf-8")
    return str(d)


def _virada(path: str) -> dict[str, Any]:
    return ExportContractImporter(path=path, mode="virada", apply=True, allow=("solicitacao", "participation")).run()


def _dry(path: str) -> dict[str, Any]:
    return ExportContractImporter(path=path, mode="virada").run()["por_entidade"]["solicitacao"]["virada"]


def _aware(dia: date, h: int, mi: int = 0) -> datetime:
    return timezone.make_aware(datetime.combine(dia, time(h, mi)), _FORTALEZA)


def _existente(
    m,
    ext: str = "EV1",
    *,
    projeto=None,
    dia: date = FUTURO,
    horas: tuple[int, int] = (8, 12),
    status: str = "aprovado",
    formadores: tuple[Usuario, ...] = (),
    **kw: Any,
) -> Solicitacao:
    s = Solicitacao.objects.create(
        usuario=m.coord,
        coordenador=m.coord,
        municipio=Municipio.objects.get(nome="Cidade X"),
        projeto=projeto or m.nao_super,
        tipo_evento=TipoEvento.objects.get(),
        inicio=_aware(dia, horas[0]),
        fim=_aware(dia, horas[1]),
        status=status,
        external_hash=ext,
        segmento="3º ano",
        **kw,
    )
    Participation.objects.create(solicitacao=s, usuario=m.coord, role="COORDENADOR")
    for f in formadores:
        Participation.objects.create(solicitacao=s, usuario=f, role="FORMADOR")
    return s


def _formadores(s: Solicitacao) -> set[str]:
    return set(Participation.objects.filter(solicitacao=s, role="FORMADOR").values_list("usuario__username", flat=True))


def _log_tela(s: Solicitacao, action: str = "UPDATE", sid: Any = None, **details: Any) -> None:
    AuditLog.objects.create(
        usuario=None,
        action=action,
        model_name="Solicitacao",
        details={"solicitacao_id": s.id if sid is None else sid, "ip_address": _ADMIN_IP, **details},
    )


def _hora(s: Solicitacao) -> tuple[int, int]:
    s.refresh_from_db()
    ini = timezone.localtime(s.inicio, _FORTALEZA)
    fim = timezone.localtime(s.fim, _FORTALEZA)
    return ini.hour, fim.hour


# ---------- 1. create-only não mexe em evento existente ----------
def test_01_create_only_com_csv_divergente_nao_muda_nada(tmp_path, m):
    s = _existente(m, formadores=(m.f1,))
    path = _export(
        tmp_path,
        [_sol(hora_inicio="09:00", cancelado="true", na_agenda_google="true")],
        [_part("EV1", _CPF_F2)],
    )
    ExportContractImporter(path=path, apply=True, allow=("solicitacao", "participation")).run()
    assert _hora(s) == (8, 12)
    assert s.status == "aprovado"
    assert _formadores(s) == {"form1"}
    assert s.publicado_fora_do_sistema is False


# ---------- 2. dry-run espelha o apply ----------
def test_02_dry_run_nao_escreve_e_conta_igual_ao_apply(tmp_path, m):
    a = _existente(m, "EV1", formadores=(m.f1,))
    b = _existente(m, "EV2", projeto=m.super)
    c = _existente(m, "EV3", status="pendente")
    _log_tela(c)
    rows = [
        _sol(evento_id="EV1", hora_inicio="09:00"),
        _sol(evento_id="EV2", projeto="Projeto S", cancelado="true"),
        _sol(evento_id="EV3", hora_inicio="10:00"),
        _sol(evento_id="EV9", na_agenda_google="true"),
    ]
    path = _export(tmp_path, rows, [_part("EV1", _CPF_F2)])
    n_logs = AuditLog.objects.count()

    dry = _dry(path)
    assert AuditLog.objects.count() == n_logs
    assert _hora(a) == (8, 12) and _formadores(a) == {"form1"}
    b.refresh_from_db()
    assert b.status == "aprovado"
    assert Solicitacao.objects.count() == 3

    report = _virada(path)
    assert report["virada_aplicada"] == dry
    assert dry["tocado_pessoa"] == 1
    assert dry["cancelado_vira_reprovado"] == 1
    assert dry["would_update_virada"]["horario"] == 1
    assert dry["would_update_virada"]["formadores"] == 1


# ---------- 3. não tocado recebe a planilha ----------
def test_03_nao_tocado_hora_mudada_atualiza_com_auditlog_sem_ip(tmp_path, m):
    s = _existente(m)
    report = _virada(_export(tmp_path, [_sol(hora_inicio="09:00", hora_fim="11:00")]))
    assert _hora(s) == (9, 11)
    assert report["applied"]["solicitacao__virada_atualizada"] == 1
    log = AuditLog.objects.get(action="UPDATE", details__modo="virada")
    assert log.details["origem"] == "import_export_contract"
    assert log.details["solicitacao_id"] == s.id
    assert set(log.details["changed_fields"]) == {"inicio", "fim"}
    assert "ip_address" not in log.details


# ---------- 4/5. tocado por pessoa ----------
def test_04_auditlog_de_edicao_com_ip_trava(tmp_path, m):
    s = _existente(m)
    _log_tela(s)
    path = _export(tmp_path, [_sol(hora_inicio="09:00")])
    assert _dry(path)["tocado_pessoa"] == 1
    _virada(path)
    assert _hora(s) == (8, 12)


def test_05_logentry_do_admin_trava(tmp_path, m):
    s = _existente(m)
    LogEntry.objects.create(
        user=UsuarioFactory(username="admin_x", email="admin_x@example.invalid"),
        content_type=ContentType.objects.get_for_model(Solicitacao),
        object_id=str(s.id),
        object_repr="x",
        action_flag=CHANGE,
    )
    _virada(_export(tmp_path, [_sol(hora_inicio="09:00")]))
    assert _hora(s) == (8, 12)


def test_05b_logentry_do_admin_numa_participacao_do_evento_trava(tmp_path, m):
    s = _existente(m, formadores=(m.f1,))
    p = Participation.objects.get(solicitacao=s, role="FORMADOR")
    LogEntry.objects.create(
        user=UsuarioFactory(username="admin_y", email="admin_y@example.invalid"),
        content_type=ContentType.objects.get_for_model(Participation),
        object_id=str(p.id),
        object_repr="x",
        action_flag=CHANGE,
    )
    _virada(_export(tmp_path, [_sol(hora_inicio="09:00")]))
    assert _hora(s) == (8, 12)


def test_06_auditlog_do_proprio_importador_nao_conta(tmp_path, m):
    s = _existente(m)
    for action, extra in (("UPDATE", {"campo": "external_hash", "de": "EV0", "para": "EV1"}), ("REJECT", {})):
        AuditLog.objects.create(
            action=action,
            model_name="Solicitacao",
            details={"solicitacao_id": s.id, "origem": "import_export_contract", **extra},
        )
    _virada(_export(tmp_path, [_sol(hora_inicio="09:00")]))
    assert _hora(s) == (9, 12)


def test_06b_aprovacao_pela_tela_nao_trava_os_dados(tmp_path, m):
    """Decisão 6 do dono: só edição pela tela trava. A aprovação com ip não conta como 'mexeu'."""
    s = _existente(m, projeto=m.super)
    _log_tela(s, action="APPROVE")
    _virada(_export(tmp_path, [_sol(projeto="Projeto S", hora_inicio="09:00")]))
    assert _hora(s) == (9, 12)
    assert s.status == "pendente", "SUPER aprovado com data mudada volta para pendente (decisão 2)"


# ---------- 7. script trava só os campos que mudou ----------
def test_07_script_que_mudou_o_projeto_trava_so_o_projeto(tmp_path, m):
    s = _existente(m, projeto=m.superativar)
    AuditLog.objects.create(
        action="UPDATE",
        model_name="Solicitacao",
        details={"script": "acerta_normalizar", "solicitacao_id": s.id, "campo": "projeto_id", "de": 1, "para": 2},
    )
    _virada(_export(tmp_path, [_sol(projeto="Superativar", disciplina="LING", hora_inicio="09:00")]))
    assert _hora(s) == (9, 12), "horário não foi mexido pelo script: recebe a planilha"
    assert s.projeto_id == m.superativar.id, "projeto foi mexido pelo script: fica"


def test_07b_script_sem_campo_trava_todos_os_dados_mas_nao_o_status(tmp_path, m):
    s = _existente(m)
    AuditLog.objects.create(
        action="UPDATE", model_name="Solicitacao", details={"script": "x", "motivo": "y", "solicitacao_id": s.id}
    )
    path = _export(tmp_path, [_sol(hora_inicio="09:00", cancelado="true")])
    assert _dry(path)["tocado_script"] == 1
    _virada(path)
    assert _hora(s) == (8, 12)
    assert s.status == "reprovado", "o script não trava o status: cancelado vira reprovado"


def test_07c_marca_de_historico_nao_toca_o_evento(tmp_path, m):
    """VIR-17 D: o roteiro que marca o histórico (por evento e no resumo, com `campos`) não trava nada e não tira
    o evento de `nao_tocado`; data, hora e formadores ainda entram."""
    s = _existente(m)
    Solicitacao.objects.filter(pk=s.pk).update(historico_marcado=True, historico_marcado_motivo="dados_2026")
    script = {"script": "historico_2026_marcar", "campos": ["historico_marcado"], "ip_address": None}
    AuditLog.objects.create(
        action="MARCAR_HISTORICO", model_name="Solicitacao", details={"solicitacao_id": s.id, **script}
    )
    AuditLog.objects.create(
        action="MARCAR_HISTORICO", model_name="Solicitacao", details={"solicitacoes": [s.id], **script}
    )
    path = _export(tmp_path, [_sol(hora_inicio="09:00")], [_part("EV1", _CPF_F2)])

    dry = _dry(path)
    assert (dry["nao_tocado"], dry["tocado_script"]) == (1, 0)
    _virada(path)
    assert _hora(s) == (9, 12)
    assert _formadores(s) == {"form2"}
    assert s.historico_marcado is True, "a carga não tira a marca"


# ---------- 8/28. publicado pelo sistema ----------
@pytest.mark.parametrize(
    "rastro",
    [
        {"gcal_status": "PUBLISHED"},
        {"external_event_id": "asv2x"},
        {"last_sync_action": "DELETE"},
        {"gcal_last_sync_at": timezone.make_aware(datetime(2026, 10, 1, 10, 0))},
    ],
)
def test_08_28_publicado_pelo_sistema_nao_muda(tmp_path, m, rastro):
    s = _existente(m, **rastro)
    path = _export(tmp_path, [_sol(hora_inicio="09:00", cancelado="true")])
    assert _dry(path)["publicado_pelo_sistema"] == 1
    _virada(path)
    assert _hora(s) == (8, 12)
    assert s.status == "aprovado"
    assert s.publicado_fora_do_sistema is False


# ---------- 9. cancelado ----------
def test_09_cancelado_vira_reprovado_e_descancelado_so_conta(tmp_path, m):
    pend = _existente(m, "EV1", status="pendente", projeto=m.super)
    apr = _existente(m, "EV2")
    rep = _existente(m, "EV3", status="reprovado")
    AuditLog.objects.create(
        action="REJECT",
        model_name="Solicitacao",
        details={"solicitacao_id": rep.id, "origem": "import_export_contract", "motivo": "cancelado_na_planilha"},
    )
    rows = [
        _sol(evento_id="EV1", projeto="Projeto S", cancelado="true"),
        _sol(evento_id="EV2", cancelado="true"),
        _sol(evento_id="EV3", cancelado="false"),
    ]
    path = _export(tmp_path, rows)
    assert _dry(path)["descancelado"] == 1
    _virada(path)
    for s, antes in ((pend, "pendente"), (apr, "aprovado")):
        s.refresh_from_db()
        assert s.status == "reprovado"
        log = AuditLog.objects.get(action="REJECT", details__solicitacao_id=s.id)
        assert log.details["motivo"] == "cancelado_na_planilha"
        assert log.details["status_anterior"] == antes
    rep.refresh_from_db()
    assert rep.status == "reprovado"


# ---------- 10/11/23. PA-01 e mudança material ----------
def test_10_super_pendente_com_aprovado_true_segue_pendente(tmp_path, m):
    s = _existente(m, status="pendente", projeto=m.super)
    _virada(_export(tmp_path, [_sol(projeto="Projeto S", aprovado="true", hora_inicio="09:00")]))
    s.refresh_from_db()
    assert s.status == "pendente"
    assert not AuditLog.objects.filter(action="APPROVE").exists()


def test_11_super_aprovado_com_data_mudada_volta_para_pendente(tmp_path, m):
    s = _existente(m, projeto=m.super)
    _virada(_export(tmp_path, [_sol(projeto="Projeto S", aprovado="true", data="2026-11-06")]))
    s.refresh_from_db()
    assert s.status == "pendente"
    log = AuditLog.objects.get(action="UPDATE", details__modo="virada")
    assert log.details["changed_fields"]["status"] == {"old": "aprovado", "new": "pendente"}
    assert set(log.details["reaprovacao"]["campos"]) >= {"inicio", "fim"}
    assert log.details["aprovada_como_super"] is True


def test_11b_nao_super_aprovado_com_data_mudada_segue_aprovado(tmp_path, m):
    s = _existente(m)
    _virada(_export(tmp_path, [_sol(data="2026-11-06")]))
    s.refresh_from_db()
    assert s.status == "aprovado"


def test_23_super_aprovado_so_com_formador_trocado_volta_para_pendente(tmp_path, m):
    s = _existente(m, projeto=m.super, formadores=(m.f1,))
    _virada(_export(tmp_path, [_sol(projeto="Projeto S")], [_part("EV1", _CPF_F2)]))
    s.refresh_from_db()
    assert s.status == "pendente"
    log = AuditLog.objects.get(action="UPDATE", details__modo="virada")
    assert "formador_ids" in log.details["changed_fields"]
    assert set(log.details["changed_fields"]["formador_ids"]["new"]) == {m.f2.id}


# ---------- 12/29. projeto só pela disciplina ----------
def test_12_disciplina_move_do_agrupador_para_o_irmao(tmp_path, m):
    s = _existente(m, projeto=m.superativar, status="pendente")
    _virada(_export(tmp_path, [_sol(projeto="Superativar", disciplina="LING")]))
    s.refresh_from_db()
    assert s.projeto_id == m.sup_ling.id


def test_12b_disciplina_troca_entre_irmaos(tmp_path, m):
    s = _existente(m, projeto=m.sup_mat, status="pendente")
    _virada(_export(tmp_path, [_sol(projeto="Superativar", disciplina="LING")]))
    s.refresh_from_db()
    assert s.projeto_id == m.sup_ling.id


def test_12c_projeto_diferente_sem_disciplina_nao_troca_e_conta(tmp_path, m):
    s = _existente(m)
    path = _export(tmp_path, [_sol(projeto="Projeto Y")])
    assert _dry(path)["projeto_diverge"] == 1
    _virada(path)
    s.refresh_from_db()
    assert s.projeto_id == m.nao_super.id


@pytest.mark.parametrize(
    "log",
    [
        None,
        # o script de Petrolina (#1288-1290) grava `de`/`para` com projeto_id e horário: trava os dois
        {"de": {"projeto_id": 1, "inicio": "a"}, "para": {"projeto_id": 2, "inicio": "b"}},
        {"motivo": "sem dizer o campo"},  # log sem campos: trava todos os dados
    ],
    ids=["sem_log", "script_mudou_o_projeto", "log_sem_campos"],
)
def test_29_petrolina_fica_com_os_dois_projetos(tmp_path, m, g, log):
    """Decisão 5 do dono (#2036): o evento mantém Miudezas, que ele escolheu, e ganha UNI DUNI TÊ na outra vaga.
    A trava de projeto do script não segura o 2º; o evento fica visível no ensaio por evento."""
    s = _existente(m, projeto=g.miu)
    if log is not None:
        AuditLog.objects.create(
            action="UPDATE", model_name="Solicitacao", details={"script": "x", "solicitacao_id": s.id, **log}
        )
    path = _export(tmp_path, [_sol(projeto="UNI DUNI TÊ", projetos=_par("UNI DUNI TÊ", "MIUDEZAS E DESCOBERTAS"))])
    dry = _dry(path)
    assert dry["projeto_diverge"] == 0, "linha de dois projetos não passa pelo ramo da disciplina"
    assert dry["conjunto_preenchido"] == 1
    assert dry["conjunto_preenchido_sobre_trava"] == ({} if log is None else {f"s{s.id}": 1})
    assert dry["vaga_1_difere_da_planilha"] == {f"s{s.id}": 1}
    assert _virada(path)["virada_aplicada"] == dry
    s.refresh_from_db()
    assert (s.projeto_id, s.projeto_2_id) == (g.miu.id, g.uni.id)
    assert s.status == "aprovado"


def test_29b_disciplina_que_casa_nao_tira_o_evento_de_projeto_fora_do_agrupador(tmp_path, m):
    s = _existente(m)
    path = _export(tmp_path, [_sol(projeto="Superativar", disciplina="MAT")])
    assert _dry(path)["projeto_diverge"] == 1
    _virada(path)
    s.refresh_from_db()
    assert s.projeto_id == m.nao_super.id, "projeto atual fora do agrupador (decisão do dono) não muda"


# ---------- 13/24/25. formadores ----------
def test_13_formador_trocado_sai_o_antigo_entra_o_novo(tmp_path, m):
    s = _existente(m, formadores=(m.f1, m.f3))
    Participation.objects.filter(solicitacao=s, usuario=m.f3).update(ch_horas=Decimal("4.00"))
    path = _export(tmp_path, [_sol()], [_part("EV1", _CPF_F2), _part("EV1", _CPF_COORD, "COORDENADOR")])
    assert _dry(path)["remocao_bloqueada"] == 1
    _virada(path)
    assert _formadores(s) == {"form2", "form3"}, "f1 sai, f2 entra, f3 tem horas lançadas e fica"
    assert Participation.objects.filter(solicitacao=s, usuario=m.coord, role="COORDENADOR").exists()


def test_13b_formador_avaliado_nao_sai(tmp_path, m):
    s = _existente(m, formadores=(m.f1,), pretende_avaliar_formador=True)
    s.formador_avaliado = m.f1
    s.save(update_fields=["formador_avaliado"])
    _virada(_export(tmp_path, [_sol()], [_part("EV1", _CPF_F2)]))
    assert _formadores(s) == {"form1", "form2"}


def test_13c_convidado_so_acrescenta(tmp_path, m):
    s = _existente(m, formadores=(m.f1,))
    Participation.objects.create(solicitacao=s, usuario=m.f3, role="CONVIDADO")
    _virada(_export(tmp_path, [_sol()], [_part("EV1", _CPF_F1), _part("EV1", _CPF_F2, "CONVIDADO")]))
    convidados = set(
        Participation.objects.filter(solicitacao=s, role="CONVIDADO").values_list("usuario__username", flat=True)
    )
    assert convidados == {"form2", "form3"}


@pytest.mark.parametrize("ainda_convidado", [False, True], ids=["so_era_formador", "planilha_ainda_o_convida"])
def test_13e_formador_que_sai_perde_o_convite_salvo_se_a_planilha_ainda_o_convida(tmp_path, m, ainda_convidado):
    """A linha CONVIDADO dele o manteria no convite do Google (11/12/2026)."""
    s = _existente(m, formadores=(m.f1,))
    for pessoa in (m.f1, m.f3):
        Participation.objects.create(solicitacao=s, usuario=pessoa, role="CONVIDADO")
    parts = [_part("EV1", _CPF_F2)] + ([_part("EV1", _CPF_F1, "CONVIDADO")] if ainda_convidado else [])
    path = _export(tmp_path, [_sol()], parts)

    dry = _dry(path)
    assert dry["would_update_virada"].get("convidados_removidos", 0) == (0 if ainda_convidado else 1)
    assert _virada(path)["virada_aplicada"] == dry

    assert _formadores(s) == {"form2"}
    convidados = Participation.objects.filter(solicitacao=s, role="CONVIDADO")
    assert set(convidados.values_list("usuario__username", flat=True)) == (
        {"form1", "form3"} if ainda_convidado else {"form3"}
    )
    registro = AuditLog.objects.get(action="UPDATE", details__solicitacao_id=s.id)
    assert registro.details["changed_fields"].get("convidados_removidos") == (
        None if ainda_convidado else {"old": [m.f1.id], "new": []}
    )


def test_13d_formador_inativo_nao_entra_em_evento_futuro(tmp_path, m):
    s = _existente(m, formadores=(m.f1,))
    path = _export(tmp_path, [_sol()], [_part("EV1", _CPF_F1), _part("EV1", _CPF_INATIVO)])
    assert _dry(path)["formador_inativo"] == 1
    _virada(path)
    assert _formadores(s) == {"form1"}


def test_24_coord_acompanha_continua(tmp_path, m):
    s = _existente(m, formadores=(m.f1,))
    Participation.objects.create(solicitacao=s, usuario=m.f3, role="COORD_ACOMPANHA")
    _virada(_export(tmp_path, [_sol()], [_part("EV1", _CPF_F2)]))
    assert Participation.objects.filter(solicitacao=s, usuario=m.f3, role="COORD_ACOMPANHA").exists()


def test_25_sem_linha_formador_ninguem_sai(tmp_path, m):
    s = _existente(m, formadores=(m.f1,))
    _virada(_export(tmp_path, [_sol()], [_part("EV1", _CPF_COORD, "COORDENADOR")]))
    assert _formadores(s) == {"form1"}


def test_25b_formador_que_nao_resolve_bloqueia_a_saida(tmp_path, m):
    s = _existente(m, formadores=(m.f1,))
    parts = [_part("EV1", _CPF_F2), _part("EV1", "", nome="Pessoa Sem Cadastro")]
    path = _export(tmp_path, [_sol()], parts)
    assert _dry(path)["remocao_bloqueada_resolucao"] == 1
    _virada(path)
    assert _formadores(s) == {"form1", "form2"}, "ninguém sai; o nome solto não entra"
    assert not Participation.objects.filter(solicitacao=s, guest_nome="Pessoa Sem Cadastro").exists()


# ---------- #2035 / #1658(C): pessoa pelo CPF (decisão do dono, 07/11/2026) ----------
_CPF_SEM_CADASTRO = "12345678909"


def test_virada_formador_com_email_do_ex_titular_entra_pelo_cpf(tmp_path, m):
    """E-mail de cargo troca de dono: a linha traz o e-mail de quem saiu e o CPF de quem está. Vale o CPF."""
    s = _existente(m, formadores=(m.f1,))
    path = _export(tmp_path, [_sol()], [_part("EV1", _CPF_F2, email="inativo@example.invalid")])
    assert _dry(path)["formador_inativo"] == 0
    _virada(path)
    assert _formadores(s) == {"form2"}


def test_virada_dry_run_conta_participante_email_cpf_divergente(tmp_path, m):
    _existente(m, formadores=(m.f1,))
    path = _export(tmp_path, [_sol()], [_part("EV1", _CPF_F2, email="inativo@example.invalid")])
    report = ExportContractImporter(path=path, mode="virada").run()
    assert report["participante_email_cpf_divergente"] == 1
    texto = json.dumps(report, default=str)
    assert _CPF_F2 not in texto
    assert "inativo@" not in texto


def test_virada_formador_com_cpf_sem_match_nao_troca_por_homonimo(tmp_path, m):
    """CPF válido que não existe no sistema não cai para e-mail nem nome: ninguém sai, ninguém entra."""
    s = _existente(m, formadores=(m.f1,))
    homonimo = UsuarioFactory(username="u2", first_name="Pessoa", last_name="Homonima")
    linha = _part("EV1", _CPF_SEM_CADASTRO, nome="Pessoa Homonima", email="form3@example.invalid")
    path = _export(tmp_path, [_sol()], [linha])
    assert _dry(path)["remocao_bloqueada_resolucao"] == 1
    _virada(path)
    assert _formadores(s) == {"form1"}
    assert not Participation.objects.filter(solicitacao=s, usuario__in=(homonimo, m.f3)).exists()


def test_virada_formador_com_cpf_de_dv_errado_entra_pelo_email(tmp_path, m):
    """Sem CPF válido vale o e-mail: o form1 continua resolvido e o form3, que a planilha tirou, sai."""
    s = _existente(m, formadores=(m.f1, m.f3))
    dv_errado = _CPF_F1[:-1] + str((int(_CPF_F1[-1]) + 1) % 10)
    path = _export(tmp_path, [_sol()], [_part("EV1", dv_errado, email="form1@example.invalid"), _part("EV1", _CPF_F2)])
    assert _dry(path)["remocao_bloqueada_resolucao"] == 0
    _virada(path)
    assert _formadores(s) == {"form1", "form2"}


def test_virada_convidado_com_cpf_sem_cadastro_nao_entra(tmp_path, m):
    """Ninguém entra pela linha de CPF sem cadastro: nem em dobro de quem já é convidado, nem como nome solto."""
    s = _existente(m)
    Participation.objects.create(solicitacao=s, usuario=m.f2, role="CONVIDADO")
    linhas = [
        _part("EV1", _CPF_SEM_CADASTRO, role="CONVIDADO", nome="Form Dois", email="form2@example.invalid"),
        _part("EV1", "98765432100", role="CONVIDADO", nome="Outra Pessoa"),  # válido, sem cadastro
    ]
    _virada(_export(tmp_path, [_sol()], linhas))
    convidados = Participation.objects.filter(solicitacao=s, role="CONVIDADO")
    assert list(convidados.values_list("usuario__username", "guest_nome")) == [("form2", "")]


def test_virada_texto_do_comando_mostra_a_divergencia(tmp_path, m):
    _existente(m, formadores=(m.f1,))
    path = _export(tmp_path, [_sol()], [_part("EV1", _CPF_F2, email="inativo@example.invalid")])
    out = io.StringIO()
    call_command("import_export_contract", "--path", path, "--mode", "virada", stdout=out)
    assert f"participante_email_cpf_divergente=1 pares=['u{m.inativo.id}→u{m.f2.id}']" in out.getvalue()


def test_virada_evento_novo_de_dono_sem_cadastro_nao_nasce_e_o_existente_segue(tmp_path, m):
    """Decisão do dono (07/11/2026): o evento NOVO de dono com CPF válido sem cadastro não nasce e vai para a
    lista; o existente do mesmo dono segue o caminho de antes (linha que só acha o evento)."""
    _existente(m)
    linhas = [
        _sol(solicitante_cpf=_CPF_SEM_CADASTRO),
        _sol(evento_id="EV-N", solicitante_cpf=_CPF_SEM_CADASTRO),
    ]
    path = _export(tmp_path, linhas)
    tally = ExportContractImporter(path=path, mode="virada").run()["por_entidade"]["solicitacao"]
    assert tally["solicitante_cpf_sem_cadastro_eventos"] == ["EV-N"]
    assert tally["virada"]["existente_linha_incompleta"] == {"chave_sem_par": 1}
    _virada(path)
    assert list(Solicitacao.objects.values_list("external_hash", flat=True)) == ["EV1"]


# ---------- 14. passado novo ----------
def test_14_passado_novo_e_criado_no_modo_virada(tmp_path, m):
    rows = [
        _sol(evento_id="EVS", projeto="Projeto S", data=PASSADO_ISO),
        _sol(evento_id="EVN", data=PASSADO_ISO),
        _sol(evento_id="EVC", data=PASSADO_ISO, cancelado="true"),
    ]
    report = _virada(_export(tmp_path, rows, [_part("EVN", _CPF_F1)]))
    assert report["applied"]["solicitacao"] == 3
    status = dict(Solicitacao.objects.values_list("external_hash", "status"))
    assert status == {"EVS": "pendente", "EVN": "aprovado", "EVC": "reprovado"}
    assert _formadores(Solicitacao.objects.get(external_hash="EVN")) == {"form1"}


# ---------- 15. segunda execução ----------
def test_15_segunda_execucao_nao_muda_nada(tmp_path, m):
    s = _existente(m, projeto=m.super, formadores=(m.f1,))
    rows = [_sol(projeto="Projeto S", hora_inicio="09:00", na_agenda_google="true"), _sol(evento_id="EVN")]
    path = _export(tmp_path, rows, [_part("EV1", _CPF_F2), _part("EVN", _CPF_F1)])
    _virada(path)
    n_logs, n_part = AuditLog.objects.count(), Participation.objects.count()
    s.refresh_from_db()
    antes = (s.inicio, s.status, s.projeto_id, s.publicado_fora_do_sistema)
    report = _virada(path)
    s.refresh_from_db()
    assert (s.inicio, s.status, s.projeto_id, s.publicado_fora_do_sistema) == antes
    assert (AuditLog.objects.count(), Participation.objects.count()) == (n_logs, n_part)
    assert report["applied"].get("solicitacao__virada_atualizada", 0) == 0
    assert report["applied"]["solicitacao"] == 0


# ---------- 18. a carga não chama o Google ----------
def test_18_carga_nao_chama_o_google(tmp_path, m):
    _existente(m, projeto=m.super, formadores=(m.f1,))
    rows = [_sol(projeto="Projeto S", hora_inicio="09:00", na_agenda_google="true"), _sol(evento_id="EVN")]
    path = _export(tmp_path, rows, [_part("EV1", _CPF_F2)])
    with (
        patch("apps.core.tasks.task_publish_solicitacao_to_gcal.delay") as task,
        patch("apps.core.services.gcal_client_factory.get_gcal_client_and_calendar_id") as factory,
    ):
        _virada(path)
    assert task.call_count == 0 and factory.call_count == 0


# ---------- 22. rollback ----------
def test_22_erro_no_meio_desfaz_tudo(tmp_path, m, monkeypatch):
    s = _existente(m)
    path = _export(tmp_path, [_sol(hora_inicio="09:00"), _sol(evento_id="EVN")])

    def _explode(self, rows):
        raise RuntimeError("falha no meio")

    monkeypatch.setattr(ExportContractImporter, "_apply_participation", _explode)
    with pytest.raises(RuntimeError):
        _virada(path)
    assert _hora(s) == (8, 12)
    assert not Solicitacao.objects.filter(external_hash="EVN").exists()
    assert not AuditLog.objects.filter(details__modo="virada").exists()


# ---------- 26. linha incompleta ----------
def test_26_linha_incompleta_e_cancelada_reprova_sem_mudar_o_resto(tmp_path, m):
    s = _existente(m)
    linha = _sol(linha_completa="false", hora_inicio="", hora_fim="", cancelado="true", projeto="Projeto Y")
    path = _export(tmp_path, [linha])
    assert _dry(path)["existente_linha_incompleta"] == {"linha_incompleta": 1}
    _virada(path)
    assert _hora(s) == (8, 12)
    assert s.status == "reprovado"
    assert s.projeto_id == m.nao_super.id


# ---------- 27. regra do ip ----------
def test_27_ip_none_e_script(tmp_path, m):
    s = _existente(m)
    AuditLog.objects.create(
        action="APPROVE",
        model_name="Solicitacao",
        details={"solicitacao_id": s.id, "ip_address": None, "script": "pendentes16_resolver"},
    )
    AuditLog.objects.create(
        action="UPDATE",
        model_name="Solicitacao",
        details={"solicitacao_id": s.id, "ip_address": None, "script": "x"},
    )
    path = _export(tmp_path, [_sol(hora_inicio="09:00")])
    dry = _dry(path)
    assert dry["tocado_script"] == 1 and dry["tocado_pessoa"] == 0
    _virada(path)
    assert _hora(s) == (8, 12), "UPDATE de script sem campo trava os dados"


def test_27b_preview_com_ip_nao_trava(tmp_path, m):
    s = _existente(m)
    _log_tela(s, action="PREVIEW_GCAL")
    _virada(_export(tmp_path, [_sol(hora_inicio="09:00")]))
    assert _hora(s) == (9, 12)


def test_27c_solicitacao_id_em_texto_trava(tmp_path, m):
    s = _existente(m)
    _log_tela(s, sid=str(s.id))
    _virada(_export(tmp_path, [_sol(hora_inicio="09:00")]))
    assert _hora(s) == (8, 12)


def test_27d_resumo_com_lista_de_solicitacoes_trava(tmp_path, m):
    s = _existente(m)
    AuditLog.objects.create(
        action="UPDATE", model_name="Solicitacao", details={"script": "y", "solicitacoes": [s.id], "motivo": "z"}
    )
    _virada(_export(tmp_path, [_sol(hora_inicio="09:00")]))
    assert _hora(s) == (8, 12)


# ---------- 30. não recria apagado ----------
@pytest.mark.parametrize("modo", ["virada", "create-only"])
def test_30_evento_apagado_no_sistema_nao_volta(tmp_path, m, modo):
    AuditLog.objects.create(
        action="DELETE",
        model_name="Solicitacao",
        details={"solicitacao_data": {"id": 1, "external_hash": "EVT"}, "ip_address": _ADMIN_IP},
    )
    AuditLog.objects.create(
        action="DELETE",
        model_name="Solicitacao",
        details={"script": "pendentes16_resolver", "evento_id": "EVS", "backup": {"external_hash": "EVS"}},
    )
    AuditLog.objects.create(
        action="DELETE", model_name="Solicitacao", details={"script": "z", "backup": {"external_hash": "EVP"}}
    )
    rows = [_sol(evento_id="EVT"), _sol(evento_id="EVS"), _sol(evento_id="EVP", data=PASSADO_ISO)]
    path = _export(tmp_path, rows)
    tally = ExportContractImporter(path=path, mode=modo).run()["por_entidade"]["solicitacao"]
    assert tally["skip_reasons"]["apagado_no_sistema"] == 3
    ExportContractImporter(path=path, mode=modo, apply=True, allow=("solicitacao", "participation")).run()
    assert Solicitacao.objects.count() == 0


def _apagar_pela_tela_retrato_antigo(m, ext: str, dia: date) -> None:
    """DELETE pela tela antes do retrato com `external_hash`: só id, município, projeto, início, fim e status."""
    s = _existente(m, ext, dia=dia)
    AuditLog.objects.create(
        action="DELETE",
        model_name="Solicitacao",
        details={
            "solicitacao_data": {
                "id": s.id,
                "municipio_id": s.municipio_id,
                "projeto_id": s.projeto_id,
                "inicio": s.inicio.isoformat(),
                "fim": s.fim.isoformat(),
                "status": s.status,
            },
            "ip_address": _ADMIN_IP,
        },
    )
    s.delete()


@pytest.mark.parametrize(
    "modo,dia",
    [("virada", FUTURO), ("virada", PASSADO), ("create-only", FUTURO)],
)
def test_30b_retrato_antigo_sem_external_hash_nao_recria(tmp_path, m, modo, dia):
    _apagar_pela_tela_retrato_antigo(m, "EVDEL", dia)
    rows = [
        _sol(evento_id="EVDEL", data=dia.isoformat()),
        _sol(evento_id="EVOUTRO", hora_inicio="13:00", hora_fim="17:00"),
    ]
    path = _export(tmp_path, rows)
    tally = ExportContractImporter(path=path, mode=modo).run()["por_entidade"]["solicitacao"]
    assert tally["skip_reasons"]["apagado_no_sistema"] == 1
    ExportContractImporter(path=path, mode=modo, apply=True, allow=("solicitacao", "participation")).run()
    assert set(Solicitacao.objects.values_list("external_hash", flat=True)) == {"EVOUTRO"}


def test_30c_apagado_pelo_admin_entra_num_contador(tmp_path, m):
    from django.contrib.admin.models import DELETION

    s = _existente(m, "EVADM")
    LogEntry.objects.create(
        user_id=m.coord.id,
        content_type_id=ContentType.objects.get_for_model(Solicitacao).id,
        object_id=str(s.id),
        object_repr=str(Solicitacao.objects.get(id=s.id)),  # como o admin: lido do banco, início em UTC
        action_flag=DELETION,
    )
    s.delete()
    rows = [_sol(evento_id="EVADM"), _sol(evento_id="EVOUTRO", hora_inicio="13:00", hora_fim="17:00")]
    tally = ExportContractImporter(path=_export(tmp_path, rows), mode="virada").run()["por_entidade"]["solicitacao"]
    assert tally["possivel_apagado_pelo_admin"] == 1


# ---------- 31. remarcado por script ----------
def test_31_remarcado_por_script_recebe_formadores_e_fica_com_data(tmp_path, m):
    s = _existente(m, "EVNOVO", formadores=(m.f1,), horas=(13, 17))
    AuditLog.objects.create(
        action="UPDATE",
        model_name="Solicitacao",
        details={
            "script": "remarcados_v38_acertar",
            "solicitacao_id": s.id,
            "de": {"external_hash": "EVVELHO", "inicio": "x", "fim": "y", "projeto_id": 1},
            "para": {"external_hash": "EVNOVO", "inicio": "x2", "fim": "y2", "projeto_id": 2},
        },
    )
    _virada(_export(tmp_path, [_sol(evento_id="EVNOVO", projeto="Projeto Y")], [_part("EVNOVO", _CPF_F2)]))
    assert _formadores(s) == {"form2"}
    assert _hora(s) == (13, 17)
    assert s.projeto_id == m.nao_super.id


# ---------- 32. cache ----------
def test_32_apply_invalida_o_cache_de_disponibilidade_no_commit(tmp_path, m, django_capture_on_commit_callbacks):
    _existente(m)
    path = _export(tmp_path, [_sol(data="2026-11-06")])
    with patch.object(export_contract_importer, "invalidate_availability_cache") as inval:
        with django_capture_on_commit_callbacks(execute=True):
            _virada(path)
    inval.assert_called_with(None)


# ---------- 34. comando ----------
def test_34_comando_virada_com_allowlist_aplica(tmp_path, m):
    s = _existente(m)
    path = _export(tmp_path, [_sol(hora_inicio="09:00")])
    out = io.StringIO()
    call_command(
        "import_export_contract",
        "--path",
        path,
        "--mode",
        "virada",
        "--apply",
        "--allow-entity",
        "solicitacao",
        "--allow-entity",
        "participation",
        "--json",
        stdout=out,
    )
    report = json.loads(out.getvalue())
    assert report["applied"], "o modo virada tem de gravar e dizer o que gravou"
    assert report["applied"]["solicitacao__virada_atualizada"] == 1
    assert _hora(s) == (9, 12)


@pytest.mark.parametrize(
    "args",
    [
        ["--mode", "virada", "--apply", "--allow-entity", "solicitacao"],
        ["--mode", "virada", "--apply", "--allow-entity", "participation", "--allow-entity", "solicitacao"]
        + ["--allow-entity", "gcal_adocao"],
        ["--apply", "--allow-entity", "gcal_adocao"],
    ],
)
def test_34b_comando_recusa_allowlist_invalida(tmp_path, m, args):
    with pytest.raises(CommandError):
        call_command("import_export_contract", "--path", _export(tmp_path, [_sol()]), *args)


# ---------- 35. marca publicado_fora_do_sistema ----------
def test_35_na_agenda_google_sem_event_id_marca_e_publicar_recusa(tmp_path, m):
    tocado = _existente(m, "EV1")
    _log_tela(tocado)
    rows = [
        _sol(evento_id="EV1", na_agenda_google="true"),
        _sol(evento_id="EVN", na_agenda_google="true"),
        _sol(evento_id="EVE", external_event_id="0a1b2c3d4e5f6g7h8i9j0k1l2m", external_event_id_confianca="media"),
        _sol(evento_id="EVF"),
    ]
    _virada(_export(tmp_path, rows))
    marca = dict(Solicitacao.objects.values_list("external_hash", "publicado_fora_do_sistema"))
    assert marca == {"EV1": True, "EVN": True, "EVE": True, "EVF": False}, "a marca vale mesmo no tocado por pessoa"
    assert motivo_nao_publicavel(Solicitacao.objects.get(external_hash="EVN")) == "publicado_fora_do_sistema"


# ---------- extras ----------
def test_fim_antes_do_inicio_nao_muda_o_horario(tmp_path, m):
    s = _existente(m)
    path = _export(tmp_path, [_sol(hora_inicio="12:00", hora_fim="09:00")])
    assert _dry(path)["fim_antes_do_inicio"] == 1
    _virada(path)
    assert _hora(s) == (8, 12)


def test_fora_do_escopo_so_conta(tmp_path, m):
    s = _existente(m)
    path = _export(tmp_path, [_sol(municipio="Cidade Y", segmento="5º ano")])
    assert _dry(path)["fora_do_escopo"] == {"municipio": 1, "segmento": 1}
    _virada(path)
    s.refresh_from_db()
    assert s.municipio.nome == "Cidade X" and s.segmento == "3º ano"


def test_existente_fora_do_csv_conta(tmp_path, m):
    _existente(m, "EVSUMIU", status="pendente")
    _existente(m, "EVVELHO")
    rows = [_sol(evento_id="EVNOVO", evento_ids_anteriores='["EVVELHO"]')]
    tally = ExportContractImporter(path=_export(tmp_path, rows), mode="virada").run()["por_entidade"]["solicitacao"]
    assert tally["existente_fora_do_csv"] == {"futuro:pendente:nao_tocado": 1}


def test_34c_comando_virada_em_texto_mostra_os_contadores(tmp_path, m):
    _existente(m)
    path = _export(tmp_path, [_sol(hora_inicio="09:00", external_event_id="x" * 26)])
    out = io.StringIO()
    call_command("import_export_contract", "--path", path, "--mode", "virada", stdout=out)
    texto = out.getvalue()
    assert "[solicitacao] virada=" in texto
    assert "[gcal_adocao] rows=1" in texto


# ---------- revisão: furos do "tocado" e do "apagado" ----------
def test_admin_apagou_a_participacao_a_carga_nao_devolve_o_formador(tmp_path, m):
    from django.contrib.admin.models import DELETION

    s = _existente(m, formadores=(m.f1, m.f2))
    p2 = Participation.objects.get(solicitacao=s, usuario=m.f2)
    LogEntry.objects.create(
        user=UsuarioFactory(username="admin_z", email="admin_z@example.invalid"),
        content_type=ContentType.objects.get_for_model(Participation),
        object_id=str(p2.id),
        object_repr=str(p2),  # como o admin: "<solicitacao_id> - ..."
        action_flag=DELETION,
    )
    p2.delete()
    path = _export(tmp_path, [_sol()], [_part("EV1", _CPF_F1), _part("EV1", _CPF_F2)])
    assert _dry(path)["tocado_pessoa"] == 1
    _virada(path)
    assert _formadores(s) == {"form1"}


@pytest.mark.parametrize("modo", ["virada", "create-only"])
def test_apagado_com_id_antigo_nao_volta_pelo_codigo_novo(tmp_path, m, modo):
    s = _existente(m, "EV_OLD")
    AuditLog.objects.create(
        action="DELETE",
        model_name="Solicitacao",
        details={"solicitacao_data": {"id": s.id, "external_hash": "EV_OLD"}, "ip_address": _ADMIN_IP},
    )
    s.delete()
    path = _export(tmp_path, [_sol(evento_id="EV_NEW", evento_ids_anteriores='["EV_OLD"]', data="2026-11-06")])
    tally = ExportContractImporter(path=path, mode=modo).run()["por_entidade"]["solicitacao"]
    assert tally["skip_reasons"]["apagado_no_sistema"] == 1
    ExportContractImporter(path=path, mode=modo, apply=True, allow=("solicitacao", "participation")).run()
    assert Solicitacao.objects.count() == 0


@pytest.mark.parametrize(
    "rastro",
    [
        {"gcal_status": "ERROR"},
        {"gcal_status": "PENDING"},
        {"last_sync_action": "DELETE"},
    ],
)
def test_no_google_pela_planilha_sem_evento_vivo_do_sistema_recebe_a_marca(tmp_path, m, rastro):
    s = _existente(m, **rastro)
    path = _export(
        tmp_path,
        [
            _sol(
                na_agenda_google="true",
                external_event_id="0a1b2c3d4e5f6g7h8i9j0k1l2m",
                external_event_id_confianca="alta",
            )
        ],
    )
    assert _dry(path)["marca_fora_do_sistema"] == 1
    _virada(path)
    s.refresh_from_db()
    assert s.publicado_fora_do_sistema is True
    assert (s.gcal_status, s.last_sync_action) == (rastro.get("gcal_status", "NONE"), rastro.get("last_sync_action"))
    assert motivo_nao_publicavel(s) == "publicado_fora_do_sistema"
    assert motivo_nao_publicavel(s, reenvio=True) == "publicado_fora_do_sistema"


def test_publicado_pelo_sistema_com_evento_vivo_nao_recebe_a_marca(tmp_path, m):
    s = _existente(m, gcal_status="PUBLISHED", external_event_id="asv2x")
    _virada(_export(tmp_path, [_sol(na_agenda_google="true")]))
    s.refresh_from_db()
    assert s.publicado_fora_do_sistema is False


@pytest.mark.parametrize("modo", ["virada", "create-only"])
def test_apagado_pela_tela_sem_external_hash_nao_bloqueia_a_vaga(tmp_path, m, modo):
    s = _existente(m, None)
    AuditLog.objects.create(
        action="DELETE",
        model_name="Solicitacao",
        details={
            "solicitacao_data": {
                "id": s.id,
                "municipio_id": s.municipio_id,
                "projeto_id": s.projeto_id,
                "inicio": s.inicio.isoformat(),
                "fim": s.fim.isoformat(),
                "status": s.status,
                "external_hash": None,
            },
            "ip_address": _ADMIN_IP,
        },
    )
    s.delete()
    path = _export(tmp_path, [_sol(evento_id="EVNOVO")])
    tally = ExportContractImporter(path=path, mode=modo).run()["por_entidade"]["solicitacao"]
    assert tally["skip_reasons"]["apagado_no_sistema"] == 0
    ExportContractImporter(path=path, mode=modo, apply=True, allow=("solicitacao", "participation")).run()
    assert set(Solicitacao.objects.values_list("external_hash", flat=True)) == {"EVNOVO"}


# ---------- relay 65, ação 4: mudança de data absurda não entra ----------
@pytest.mark.parametrize(
    ("dia", "nova"),
    [
        (FUTURO, "2016-03-10"),  # Filadélfia: a linha do EV002608 traz 2016 para um evento de 2026
        (FUTURO, "2029-01-10"),  # ano depois de hoje + 2
        (date(2025, 1, 10), "2026-10-01"),  # anos plausíveis, salto de mais de 400 dias
        (date(2018, 3, 1), "2016-03-10"),  # evento histórico: o salto ainda barra
    ],
)
def test_data_suspeita_pula_a_linha_e_conta(tmp_path, m, dia, nova):
    s = _existente(m, dia=dia, formadores=(m.f1,), segmento_norm="ANTIGO")
    path = _export(
        tmp_path,
        [_sol(data=nova, hora_inicio="09:00", cancelado="true", segmento_norm="NOVO_DE_OUTRO")],
        [_part("EV1", _CPF_F2)],
    )
    dry = _dry(path)
    assert dry["data_suspeita"] == {str(s.id): 1}
    assert dry["evento_atualizado"] == 0
    report = _virada(path)
    assert report["applied"].get("solicitacao__virada_atualizada", 0) == 0
    assert report["applied"].get("solicitacao__segmento_norm_reconciled", 0) == 0
    s.refresh_from_db()
    assert timezone.localtime(s.inicio, _FORTALEZA).date() == dia, "a data não muda"
    assert _hora(s) == (8, 12)
    assert s.status == "aprovado", "o resto da linha também não entra"
    assert _formadores(s) == {"form1"}
    assert s.segmento_norm == "ANTIGO", "nem o segmento_norm de outro evento"
    assert not AuditLog.objects.filter(details__modo="virada").exists()


@pytest.mark.parametrize("rastro", [{}, {"gcal_status": "ERROR"}, {"gcal_status": "PENDING"}])
def test_data_suspeita_ainda_recebe_a_marca(tmp_path, m, rastro):
    """A marca só segura o Publicar: sem ela, o evento que o sheet2gcal já pôs no Google ganha um duplicado."""
    s = _existente(m, **rastro)
    path = _export(tmp_path, [_sol(data="2029-01-10", hora_inicio="09:00", na_agenda_google="true")])
    dry = _dry(path)
    assert dry["data_suspeita"] == {str(s.id): 1}
    assert dry["marca_fora_do_sistema"] == 1
    _virada(path)
    s.refresh_from_db()
    assert s.publicado_fora_do_sistema is True
    assert motivo_nao_publicavel(s) == "publicado_fora_do_sistema"
    assert timezone.localtime(s.inicio, _FORTALEZA).date() == FUTURO, "a data não muda"
    assert _hora(s) == (8, 12), "o resto da linha também não entra"


def test_data_suspeita_pelo_id_antigo_nao_rechaveia(tmp_path, m):
    """A linha achada pelo id antigo com data suspeita é de outro evento: o id dela não vira a chave do evento
    (senão a carga seguinte, com o id antigo de volta como linha própria, criaria um segundo evento)."""
    s = _existente(m, "EV100")
    path = _export(tmp_path, [_sol(evento_id="EV200", evento_ids_anteriores='["EV100"]', data="2016-03-10")])
    tally = ExportContractImporter(path=path, mode="virada").run()["por_entidade"]["solicitacao"]
    assert tally["would_rekey"] == 0
    assert tally["would_create"] == 0
    assert tally["virada"]["data_suspeita"] == {str(s.id): 1}
    report = _virada(path)
    assert report["applied"].get("solicitacao__rechaveada", 0) == 0
    assert list(Solicitacao.objects.values_list("external_hash", flat=True)) == ["EV100"]
    assert not AuditLog.objects.filter(details__campo="external_hash").exists()
    # carga seguinte: o EV100 volta como linha própria e casa com o mesmo evento
    path2 = _export(tmp_path, [_sol(evento_id="EV100")])
    _virada(path2)
    assert Solicitacao.objects.count() == 1


def test_data_suspeita_pelo_id_antigo_ainda_recebe_a_marca(tmp_path, m):
    """Achada pelo id antigo, a linha com data suspeita não re-chaveia, mas a marca entra: se é a única linha do
    evento, sem ela o Publicar cria um segundo evento ao lado do que o sheet2gcal já pôs no Google."""
    s = _existente(m, "EV100")
    path = _export(
        tmp_path,
        [_sol(evento_id="EV200", evento_ids_anteriores='["EV100"]', data="2016-03-10", na_agenda_google="true")],
    )
    dry = _dry(path)
    assert dry["data_suspeita"] == {str(s.id): 1}
    assert dry["marca_fora_do_sistema"] == 1
    _virada(path)
    s.refresh_from_db()
    assert s.publicado_fora_do_sistema is True
    assert motivo_nao_publicavel(s) == "publicado_fora_do_sistema"
    assert s.external_hash == "EV100", "não re-chaveia"
    assert timezone.localtime(s.inicio, _FORTALEZA).date() == FUTURO, "a data não muda"


def test_data_suspeita_pelo_id_antigo_libera_o_id_para_a_linha_seguinte(tmp_path, m):
    """A linha com data suspeita não gasta o id antigo: a linha certa que vem depois, com o mesmo id antigo,
    re-chaveia o evento (senão nasce um segundo evento aprovado no mesmo horário)."""
    s = _existente(m, "EV100")
    path = _export(
        tmp_path,
        [
            _sol(evento_id="EV200", evento_ids_anteriores='["EV100"]', data="2016-03-10"),
            _sol(evento_id="EV300", evento_ids_anteriores='["EV100"]'),
        ],
    )
    tally = ExportContractImporter(path=path, mode="virada").run()["por_entidade"]["solicitacao"]
    assert tally["would_rekey"] == 1
    assert tally["would_create"] == 0
    assert tally["virada"]["data_suspeita"] == {str(s.id): 1}
    _virada(path)
    assert list(Solicitacao.objects.values_list("id", "external_hash")) == [(s.id, "EV300")]


def test_data_suspeita_no_primeiro_id_antigo_tenta_os_seguintes(tmp_path, m):
    """Com vários ids antigos, a data suspeita contra o primeiro não encerra a busca: o id seguinte, do evento
    certo, re-chaveia e recebe a marca (senão o Publicar dele cria um segundo evento no Google)."""
    velho = _existente(m, "EV100", dia=date(2016, 5, 5))
    certo = _existente(m, "EV200")
    path = _export(
        tmp_path,
        [_sol(evento_id="EV300", evento_ids_anteriores='["EV100", "EV200"]', na_agenda_google="true")],
    )
    tally = ExportContractImporter(path=path, mode="virada").run()["por_entidade"]["solicitacao"]
    assert tally["would_rekey"] == 1
    assert tally["would_create"] == 0
    assert tally["virada"]["data_suspeita"] == {}
    assert tally["virada"]["marca_fora_do_sistema"] == 1
    _virada(path)
    certo.refresh_from_db()
    velho.refresh_from_db()
    assert certo.external_hash == "EV300"
    assert motivo_nao_publicavel(certo) == "publicado_fora_do_sistema"
    assert velho.external_hash == "EV100"
    assert timezone.localtime(velho.inicio, _FORTALEZA).date() == date(2016, 5, 5)
    assert Solicitacao.objects.count() == 2


def test_data_plausivel_dentro_do_limite_muda(tmp_path, m):
    s = _existente(m, dia=date(2025, 12, 1))
    path = _export(tmp_path, [_sol(data="2026-12-20")])  # 384 dias, dentro de 400
    assert _dry(path)["data_suspeita"] == {}
    _virada(path)
    s.refresh_from_db()
    assert timezone.localtime(s.inicio, _FORTALEZA).date() == date(2026, 12, 20)


def test_evento_historico_com_data_corrigida_nao_e_suspeito(tmp_path, m):
    """A faixa de ano vale para evento dentro dela; um evento de 2024 corrigido em 2024 não é de outro evento."""
    s = _existente(m, dia=date(2024, 5, 1), formadores=(m.f1,))
    path = _export(tmp_path, [_sol(data="2024-05-08", cancelado="true")], [_part("EV1", _CPF_F2)])
    assert _dry(path)["data_suspeita"] == {}
    _virada(path)
    s.refresh_from_db()
    assert timezone.localtime(s.inicio, _FORTALEZA).date() == date(2024, 5, 8)
    assert s.status == "reprovado", "cancelado na planilha vira reprovado"
    assert _formadores(s) == {"form2"}


def test_campos_do_google_lidos_nao_aparecem_como_ignorados(tmp_path, m):
    """O relatório de campos ignorados fica honesto: o que a marca e a adoção leem não sai como ignorado."""
    tally = ExportContractImporter(path=_export(tmp_path, [_sol()]), mode="virada").run()["por_entidade"]["solicitacao"]
    for lido in ("external_event_id", "external_event_id_confianca", "na_agenda_google"):
        assert lido not in tally["ignored_fields"]
    assert "aprovado" in tally["ignored_fields"], "coluna que ninguém lê continua listada"


# ---------- #2036: evento de dois projetos (coluna `projetos`) ----------
def _combo_existente(m, g, ext: str = "EV1", **kw: Any) -> Solicitacao:
    return _existente(m, ext, projeto=g.uni, **kw)


def _linha_combo(*nomes: str, **kw: str) -> dict[str, str]:
    nomes = nomes or ("UNI DUNI TÊ", "Cataventos")
    return _sol(projeto=nomes[0], projetos=_par(*nomes), **kw)


def test_2036_linha_de_dois_projetos_cria_as_duas_vagas(tmp_path, m, g):
    path = _export(tmp_path, [_linha_combo(evento_id="EVC")])
    tally = ExportContractImporter(path=path, mode="virada").run()["por_entidade"]["solicitacao"]
    assert "projetos" not in tally["ignored_fields"], "a coluna `projetos` é lida"
    assert tally["virada"]["conjunto_criado"] == 1
    assert tally["conjunto_incompleto_eventos"] == []
    report = _virada(path)
    assert report["virada_aplicada"]["conjunto_criado"] == 1
    s = Solicitacao.objects.get(external_hash="EVC")
    assert (s.projeto_id, s.projeto_2_id) == (g.uni.id, g.cat.id)
    assert s.status == "pendente", "SUPER nasce pendente (PA-01)"


def test_2036_nome_com_virgula_nao_se_parte(tmp_path, m, g):
    sup = Gerencia.objects.get(nome="SUPERINTENDENCIA")
    ecs = ProjetoFactory(nome="ESCREVER, COMUNICAR E SER", fluxo="SUPER", gerencia=sup)
    loc = ProjetoFactory(nome="LER, OUVIR E CONTAR", fluxo="SUPER", gerencia=sup)
    rows = [
        _linha_combo("ESCREVER, COMUNICAR E SER", "LER, OUVIR E CONTAR", evento_id="EVC"),
        _linha_combo("ESCREVER, COMUNICAR E SER", evento_id="EVU"),
    ]
    report = _virada(_export(tmp_path, rows))
    par = Solicitacao.objects.get(external_hash="EVC")
    assert (par.projeto_id, par.projeto_2_id) == (ecs.id, None), "o par não é combo: um projeto"
    assert par.observacoes == "Projetos na planilha: ESCREVER, COMUNICAR E SER / LER, OUVIR E CONTAR"
    unico = Solicitacao.objects.get(external_hash="EVU")
    assert (unico.projeto_id, unico.projeto_2_id, unico.observacoes) == (ecs.id, None, "")
    assert loc.id not in (par.projeto_id, par.projeto_2_id)
    # `conjunto_invalido`, e não `conjunto_nao_resolve`: os dois nomes com vírgula resolveram
    assert report["apply_conjunto_fora_dos_combos"] == [
        {
            "evento": "EVC",
            "motivo": "conjunto_invalido",
            "projetos": "ESCREVER, COMUNICAR E SER / LER, OUVIR E CONTAR",
        }
    ]
    assert report["apply_conjunto_incompleto_eventos"] == []


def test_2036_cataventos_nao_vira_a_serie(tmp_path, m, g):
    _virada(_export(tmp_path, [_linha_combo(evento_id="EVC")]))
    s = Solicitacao.objects.get(external_hash="EVC")
    assert s.projeto_2_id == g.cat.id
    assert s.projeto_2_id != g.serie.id, "Cataventos é o projeto Cataventos, não PROJETO CATAVENTO 2"


def test_2036_super_aprovado_que_ganha_o_segundo_continua_aprovado(tmp_path, m, g):
    """Decisão do dono: o 2º que a carga recupera da planilha não volta o evento para aprovação (como o D4 da
    cópia do Google), e a carga conta à parte."""
    s = _combo_existente(m, g)
    path = _export(tmp_path, [_linha_combo()])
    dry = _dry(path)
    assert dry["conjunto_preenchido"] == 1
    assert dry["conjunto_sem_reaprovacao"] == 1
    assert dry["super_volta_pendente"] == 0
    _virada(path)
    s.refresh_from_db()
    assert (s.projeto_id, s.projeto_2_id, s.status) == (g.uni.id, g.cat.id, "aprovado")
    log = AuditLog.objects.get(action="UPDATE", details__modo="virada")
    assert log.details["changed_fields"] == {"projeto_2_id": {"old": None, "new": g.cat.id}}
    assert log.details["mudou_material_sem_reaprovacao"] is True
    assert "reaprovacao" not in log.details


def test_2036_super_aprovado_com_data_mudada_volta_pelo_horario_e_nao_pelo_segundo(tmp_path, m, g):
    s = _combo_existente(m, g)
    path = _export(tmp_path, [_linha_combo(hora_inicio="09:00")])
    dry = _dry(path)
    assert (dry["super_volta_pendente"], dry["conjunto_sem_reaprovacao"]) == (1, 0)
    _virada(path)
    s.refresh_from_db()
    assert (s.projeto_2_id, s.status) == (g.cat.id, "pendente")
    log = AuditLog.objects.get(action="UPDATE", details__modo="virada")
    assert set(log.details["reaprovacao"]["campos"]) == {"inicio"}


@pytest.mark.parametrize(
    ("preparo", "motivo"),
    [
        ("pessoa", "conjunto_nao_aplicado:pessoa"),
        ("publicado", "conjunto_nao_aplicado:publicado"),
        ("data_suspeita", "conjunto_nao_aplicado:data_suspeita"),
    ],
)
def test_2036_evento_que_a_carga_nao_completa_vai_para_a_lista(tmp_path, m, g, preparo, motivo):
    s = _combo_existente(m, g, **({"gcal_status": "PUBLISHED"} if preparo == "publicado" else {}))
    if preparo == "pessoa":
        _log_tela(s)
    data = "2029-01-10" if preparo == "data_suspeita" else FUTURO_ISO
    path = _export(tmp_path, [_linha_combo(data=data)])
    esperado = [{"evento": f"s{s.id}", "motivo": motivo}]
    tally = ExportContractImporter(path=path, mode="virada").run()["por_entidade"]["solicitacao"]
    assert tally["conjunto_incompleto_eventos"] == esperado
    assert tally["virada"]["conjunto_preenchido"] == 0
    report = _virada(path)
    assert report["apply_conjunto_incompleto_eventos"] == esperado
    s.refresh_from_db()
    assert s.projeto_2_id is None


def test_2036_evento_que_ja_tem_os_dois_nao_vai_para_a_lista(tmp_path, m, g):
    s = _combo_existente(m, g, projeto_2=g.cat)
    _log_tela(s)
    tally = ExportContractImporter(path=_export(tmp_path, [_linha_combo()]), mode="virada").run()
    assert tally["por_entidade"]["solicitacao"]["conjunto_incompleto_eventos"] == []


def test_2036_projeto_do_evento_fora_do_par_vai_para_a_lista(tmp_path, m, g):
    s = _existente(m, projeto=m.super)
    path = _export(tmp_path, [_linha_combo()])
    tally = ExportContractImporter(path=path, mode="virada").run()["por_entidade"]["solicitacao"]
    assert tally["conjunto_incompleto_eventos"] == [
        {"evento": f"s{s.id}", "motivo": "conjunto_nao_aplicado:projeto_fora_do_conjunto"}
    ]
    assert tally["virada"]["projeto_diverge"] == 0
    _virada(path)
    s.refresh_from_db()
    assert (s.projeto_id, s.projeto_2_id) == (m.super.id, None)


def test_2036_segundo_fora_do_catalogo_entra_com_um_e_vai_para_a_lista(tmp_path, m, g):
    path = _export(tmp_path, [_linha_combo("UNI DUNI TÊ", "Projeto Que Nao Existe", evento_id="EVC")])
    texto = "UNI DUNI TÊ / Projeto Que Nao Existe"
    esperado = [{"evento": "EVC", "motivo": "conjunto_nao_resolve", "projetos": texto}]
    tally = ExportContractImporter(path=path, mode="virada").run()["por_entidade"]["solicitacao"]
    report = _virada(path)
    s = Solicitacao.objects.get(external_hash="EVC")
    assert (s.projeto_id, s.projeto_2_id) == (g.uni.id, None)
    assert s.observacoes == f"Projetos na planilha: {texto}"
    assert tally["virada"]["conjunto_criado"] == 0
    assert tally["conjunto_fora_dos_combos"] == report["apply_conjunto_fora_dos_combos"] == esperado
    assert tally["conjunto_incompleto_eventos"] == report["apply_conjunto_incompleto_eventos"] == []


def test_2036_par_invalido_entra_com_um_e_vai_para_a_lista(tmp_path, m, g):
    """Regra 2: os dois da mesma gerência e do mesmo fluxo. Evento novo nasce com o 1º; o existente não muda."""
    s = _combo_existente(m, g)
    rows = [
        _linha_combo("UNI DUNI TÊ", "Projeto Outra Gerencia"),
        _linha_combo("UNI DUNI TÊ", "Projeto Outra Gerencia", evento_id="EVC"),
    ]
    path = _export(tmp_path, rows)
    texto = "UNI DUNI TÊ / Projeto Outra Gerencia"
    esperado = [
        {"evento": "EVC", "motivo": "conjunto_invalido", "projetos": texto},
        {"evento": f"s{s.id}", "motivo": "conjunto_invalido", "projetos": texto},
    ]
    tally = ExportContractImporter(path=path, mode="virada").run()["por_entidade"]["solicitacao"]
    report = _virada(path)
    novo = Solicitacao.objects.get(external_hash="EVC")
    assert (novo.projeto_id, novo.projeto_2_id) == (g.uni.id, None)
    assert novo.observacoes == f"Projetos na planilha: {texto}"
    s.refresh_from_db()
    assert (s.projeto_2_id, s.observacoes) == (None, ""), "o existente não muda"
    assert tally["conjunto_fora_dos_combos"] == report["apply_conjunto_fora_dos_combos"] == esperado
    assert tally["conjunto_incompleto_eventos"] == []


def test_2036_linha_incompleta_preenche_o_evento_existente(tmp_path, m, g):
    s = _combo_existente(m, g, status="pendente")
    path = _export(tmp_path, [_linha_combo(linha_completa="false", hora_inicio="")])
    dry = _dry(path)
    assert dry["existente_linha_incompleta"] == {"linha_incompleta": 1}
    assert dry["conjunto_preenchido"] == 1
    _virada(path)
    s.refresh_from_db()
    assert s.projeto_2_id == g.cat.id


def test_2036_dry_run_igual_ao_apply_e_segunda_execucao_idempotente(tmp_path, m, g):
    a = _combo_existente(m, g, "EV1")
    b = _combo_existente(m, g, "EV2", status="pendente")
    _log_tela(b)
    rows = [
        _linha_combo(evento_id="EV1"),
        _linha_combo(evento_id="EV2"),
        _linha_combo(evento_id="EVC"),
        _linha_combo("UNI DUNI TÊ", "Projeto Que Nao Existe", evento_id="EVX"),
    ]
    path = _export(tmp_path, rows)
    n_logs = AuditLog.objects.count()
    tally = ExportContractImporter(path=path, mode="virada").run()["por_entidade"]["solicitacao"]
    assert AuditLog.objects.count() == n_logs
    a.refresh_from_db()
    assert a.projeto_2_id is None, "o dry-run não escreve"
    report = _virada(path)
    assert report["virada_aplicada"] == tally["virada"]
    assert report["apply_conjunto_incompleto_eventos"] == tally["conjunto_incompleto_eventos"]
    assert report["apply_conjunto_fora_dos_combos"] == tally["conjunto_fora_dos_combos"]
    assert [i["evento"] for i in tally["conjunto_fora_dos_combos"]] == ["EVX"]
    assert (tally["virada"]["conjunto_preenchido"], tally["virada"]["conjunto_criado"]) == (1, 1)

    estado = sorted(Solicitacao.objects.values_list("external_hash", "projeto_id", "projeto_2_id", "status"))
    n_logs = AuditLog.objects.count()
    segundo = _virada(path)
    assert sorted(Solicitacao.objects.values_list("external_hash", "projeto_id", "projeto_2_id", "status")) == estado
    assert AuditLog.objects.count() == n_logs
    assert segundo["virada_aplicada"]["conjunto_preenchido"] == 0
    assert segundo["applied"]["solicitacao"] == 0


def test_2036_disciplina_nao_leva_o_projeto_para_a_outra_vaga(tmp_path, m):
    """Linha de um projeto num evento que já tem dois: o ramo da disciplina não põe nas duas vagas o mesmo
    projeto (a constraint daria IntegrityError e desfaria a carga inteira)."""
    s = _existente(m, projeto=m.superativar, projeto_2=m.sup_ling, status="pendente")
    _virada(_export(tmp_path, [_sol(projeto="Superativar", disciplina="LING")]))
    s.refresh_from_db()
    assert (s.projeto_id, s.projeto_2_id) == (m.superativar.id, m.sup_ling.id)


def _sem_compra_na_lista(s: Solicitacao) -> bool:
    client = APIClient()
    client.force_authenticate(user=UsuarioFactory(superuser=True))
    return client.get(f"/api/solicitacoes/{s.pk}/").json()["sem_compra"]


@pytest.mark.parametrize(
    ("marca_antes", "cobre_o_2", "esperado"),
    [(False, False, True), (True, True, False)],
    ids=["2o_sem_compra", "os_dois_cobertos"],
)
def test_2036_carga_que_poe_o_2o_grava_a_marca_sem_compra_com_os_dois(tmp_path, m, g, marca_antes, cobre_o_2, esperado):
    """A marca "sem compra" da lista é o último AuditLog com `sem_compra`, e a de antes da carga conferiu só a
    vaga 1. O UPDATE da carga que põe o 2º grava a marca com os dois projetos, para ela vencer."""
    s = _combo_existente(m, g)
    liberar_par(s.municipio, g.uni)
    if cobre_o_2:
        liberar_par(s.municipio, g.cat)
    AuditLog.objects.create(
        action="CREATE",
        model_name="Solicitacao",
        details={"solicitacao_id": s.id, "projeto_id": g.uni.id, "sem_compra": marca_antes},
    )
    _virada(_export(tmp_path, [_linha_combo()]))
    s.refresh_from_db()
    assert s.projeto_2_id == g.cat.id
    assert _sem_compra_na_lista(s) is esperado


def test_2036_combo_criado_pela_carga_com_o_2o_sem_compra_sai_marcado(tmp_path, m, g):
    """A criação pela carga não grava marca: a lista lê o par de hoje, que confere os dois projetos."""
    liberar_par(Municipio.objects.get(nome="Cidade X"), g.uni)
    _virada(_export(tmp_path, [_linha_combo(evento_id="EVC")]))
    assert _sem_compra_na_lista(Solicitacao.objects.get(external_hash="EVC")) is True


def test_2036_comando_em_texto_mostra_a_lista(tmp_path, m, g):
    s = _combo_existente(m, g)
    _log_tela(s)
    path = _export(tmp_path, [_linha_combo()])
    out = io.StringIO()
    call_command("import_export_contract", "--path", path, "--mode", "virada", stdout=out)
    assert f"conjunto_incompleto_eventos=[{{'evento': 's{s.id}'" in out.getvalue()
    out = io.StringIO()
    call_command(
        "import_export_contract",
        *("--path", path, "--mode", "virada", "--apply"),
        *("--allow-entity", "solicitacao", "--allow-entity", "participation"),
        stdout=out,
    )
    assert f"apply_conjunto_incompleto_eventos=[{{'evento': 's{s.id}'" in out.getvalue()


# ---------- VIR-17 D PR 2: combos só nos 3 pares, histórico na criação e as listas do ensaio (B4, B6, B9) ----------
def _tally(path: str, mode: str = "virada") -> dict[str, Any]:
    return ExportContractImporter(path=path, mode=mode).run()["por_entidade"]["solicitacao"]


@pytest.mark.parametrize("mode", ["virada", "create-only"])
@pytest.mark.parametrize(
    "nomes",
    [("Cataventos", "MIUDEZAS E DESCOBERTAS"), ("UNI DUNI TÊ", "Cataventos", "MIUDEZAS E DESCOBERTAS")],
    ids=["par_fora_dos_combos", "trio"],
)
def test_vir17d_fora_dos_combos_entra_com_o_projeto_da_coluna(tmp_path, m, g, nomes, mode):
    """Par da mesma gerência e fluxo que não é combo, e trio: um evento com o projeto da coluna `projeto`, o texto
    da planilha nas observações e a linha na lista nova, nos dois modos."""
    path = _export(tmp_path, [_sol(evento_id="EVC", projeto=nomes[-1], projetos=_par(*nomes))])
    tally = _tally(path, mode)
    report = ExportContractImporter(path=path, mode=mode, apply=True, allow=("solicitacao", "participation")).run()
    s = Solicitacao.objects.get(external_hash="EVC")
    assert (s.projeto_id, s.projeto_2_id, s.projeto_3_id) == (g.miu.id, None, None)
    texto = " / ".join(nomes)
    assert s.observacoes == f"Projetos na planilha: {texto}"
    esperado = [{"evento": "EVC", "motivo": "conjunto_invalido", "projetos": texto}]
    assert tally["conjunto_fora_dos_combos"] == report["apply_conjunto_fora_dos_combos"] == esperado
    assert tally["conjunto_incompleto_eventos"] == report["apply_conjunto_incompleto_eventos"] == []


def test_vir17d_combo_que_fere_a_regra_2_continua_fora(tmp_path, m, g):
    sup = Gerencia.objects.get(nome="SUPERINTENDENCIA")
    lendo = ProjetoFactory(nome="Novo Lendo", fluxo="SUPER", gerencia=sup)
    ProjetoFactory(nome="PROJETO AMMA", fluxo="SUPER", gerencia=GerenciaFactory())
    path = _export(tmp_path, [_linha_combo("Novo Lendo", "PROJETO AMMA", evento_id="EVC")])
    tally = _tally(path)
    _virada(path)
    s = Solicitacao.objects.get(external_hash="EVC")
    assert (s.projeto_id, s.projeto_2_id) == (lendo.id, None)
    assert [i["motivo"] for i in tally["conjunto_fora_dos_combos"]] == ["conjunto_invalido"]


def test_vir17d_existente_com_par_fora_dos_combos_nao_ganha_o_segundo(tmp_path, m, g):
    livre = _existente(m, "EV1", projeto=g.cat)
    tocado = _existente(m, "EV2", projeto=g.cat)
    _log_tela(tocado)
    rows = [_linha_combo("Cataventos", "MIUDEZAS E DESCOBERTAS", evento_id=e) for e in ("EV1", "EV2")]
    path = _export(tmp_path, rows)
    tally = _tally(path)
    report = _virada(path)
    livre.refresh_from_db()
    assert (livre.projeto_id, livre.projeto_2_id, livre.observacoes) == (g.cat.id, None, "")
    assert tally["virada"]["conjunto_preenchido"] == 0
    assert tally["conjunto_fora_dos_combos"] == report["apply_conjunto_fora_dos_combos"]
    assert [i["evento"] for i in tally["conjunto_fora_dos_combos"]] == sorted([f"s{livre.id}", f"s{tocado.id}"])
    assert tally["conjunto_incompleto_eventos"] == [], "cada linha entra numa lista só"


def test_vir17d_comando_em_texto_mostra_a_lista_fora_dos_combos(tmp_path, m, g):
    path = _export(tmp_path, [_linha_combo("Cataventos", "MIUDEZAS E DESCOBERTAS", evento_id="EVC")])
    out = io.StringIO()
    call_command("import_export_contract", "--path", path, "--mode", "virada", stdout=out)
    assert "    conjunto_fora_dos_combos=[{'evento': 'EVC'" in out.getvalue()
    out = io.StringIO()
    call_command(
        "import_export_contract",
        *("--path", path, "--mode", "virada", "--apply"),
        *("--allow-entity", "solicitacao", "--allow-entity", "participation"),
        stdout=out,
    )
    assert "apply_conjunto_fora_dos_combos=[{'evento': 'EVC'" in out.getvalue()


def _linhas_historico() -> list[dict[str, str]]:
    return [
        # 31/12/2026 22h em Fortaleza já é 01/01/2027 em UTC: vale a data local
        _sol(evento_id="EVULT", data="2026-12-31", hora_inicio="22:00", hora_fim="23:00"),
        _sol(evento_id="EVCANC", data=PASSADO_ISO, cancelado="true"),
        _sol(evento_id="EV2027", data="2027-01-02"),
    ]


def test_vir17d_evento_criado_ate_2026_nasce_historico(tmp_path, m):
    antigo = _existente(m, "EVJA", dia=PASSADO)
    path = _export(tmp_path, [*_linhas_historico(), _sol(evento_id="EVJA", data=PASSADO_ISO)])
    dry = _dry(path)
    report = _virada(path)
    marcados = {s.external_hash: s for s in Solicitacao.objects.filter(historico_marcado=True)}
    assert set(marcados) == {"EVULT", "EVCANC"}, "B1: qualquer status; o de 2027 e o existente ficam sem a marca"
    for s in marcados.values():
        assert s.historico_marcado_motivo == "carga_da_virada"
        assert s.historico_marcado_em is not None
    assert marcados["EVCANC"].status == "reprovado"
    novo = Solicitacao.objects.get(external_hash="EV2027")
    assert (novo.historico_marcado_em, novo.historico_marcado_motivo) == (None, "")
    antigo.refresh_from_db()
    assert antigo.historico_marcado is False, "o evento que já existe é marcado pelo roteiro, não pela carga"
    assert dry["historico_criado"] == 2
    assert report["virada_aplicada"] == dry


def test_vir17d_create_only_nao_marca_historico(tmp_path, m):
    path = _export(tmp_path, [_sol(evento_id="EVC")])
    ExportContractImporter(path=path, apply=True, allow=("solicitacao", "participation")).run()
    assert Solicitacao.objects.get(external_hash="EVC").historico_marcado is False


def test_vir17d_historico_movido_para_2027_continua_marcado_e_vai_para_a_lista(tmp_path, m):
    """B4: a carga não tira a marca; o ensaio lista o evento marcado que ela leva para depois de 31/12/2026."""
    dez = date(2026, 12, 20)
    movido = _existente(m, "EV1", dia=dez, historico_marcado=True)
    fica_em_2026 = _existente(m, "EV2", dia=dez, historico_marcado=True)
    tocado = _existente(m, "EV3", dia=dez, historico_marcado=True)
    _log_tela(tocado)
    _existente(m, "EV4", dia=dez)  # sem a marca
    rows = [
        _sol(evento_id="EV1", data="2027-01-05"),
        _sol(evento_id="EV2", data="2026-12-21"),
        _sol(evento_id="EV3", data="2027-01-05"),
        _sol(evento_id="EV4", data="2027-01-05"),
    ]
    path = _export(tmp_path, rows)
    dry = _dry(path)
    assert dry["historico_movido_para_depois_de_2026"] == {f"s{movido.id}": 1}
    assert _virada(path)["virada_aplicada"] == dry
    movido.refresh_from_db()
    assert timezone.localtime(movido.inicio, _FORTALEZA).date() == date(2027, 1, 5)
    assert movido.historico_marcado is True
    fica_em_2026.refresh_from_db()
    assert fica_em_2026.historico_marcado is True


@pytest.mark.parametrize("preparo", ["nao_tocado", "pessoa", "publicado"])
def test_vir17d_vaga_1_diferente_do_1o_nome_fica_e_vai_para_a_lista(tmp_path, m, g, preparo):
    """B6: o combo em outra ordem não é reordenado; sai na lista, também no evento que a carga não toca."""
    s = _existente(
        m, projeto=g.cat, projeto_2=g.uni, **({"gcal_status": "PUBLISHED"} if preparo == "publicado" else {})
    )
    if preparo == "pessoa":
        _log_tela(s)
    path = _export(tmp_path, [_linha_combo()])
    dry = _dry(path)
    assert dry["vaga_1_difere_da_planilha"] == {f"s{s.id}": 1}
    assert _virada(path)["virada_aplicada"] == dry
    s.refresh_from_db()
    assert (s.projeto_id, s.projeto_2_id) == (g.cat.id, g.uni.id)


def test_vir17d_vaga_1_na_linha_de_um_projeto_e_nas_que_nao_entram_na_lista(tmp_path, m, g):
    diverge = _existente(m, "EV1")  # Projeto X no sistema, Projeto Y na linha
    _existente(m, "EV2")  # igual à linha
    pela_disciplina = _existente(m, "EV3", projeto=m.superativar)  # a carga troca: não fica diferente
    _existente(m, "EV4", projeto=g.cat)  # data suspeita: a linha é de outro evento
    _existente(m, "EV5", projeto=g.uni)  # 1º nome igual
    rows = [
        _sol(evento_id="EV1", projeto="Projeto Y"),
        _sol(evento_id="EV2"),
        _sol(evento_id="EV3", projeto="Superativar", disciplina="MAT"),
        _linha_combo(evento_id="EV4", data="2029-01-10"),
        _linha_combo(evento_id="EV5"),
    ]
    path = _export(tmp_path, rows)
    dry = _dry(path)
    assert dry["vaga_1_difere_da_planilha"] == {f"s{diverge.id}": 1}
    assert _virada(path)["virada_aplicada"] == dry
    pela_disciplina.refresh_from_db()
    assert pela_disciplina.projeto_id == m.sup_mat.id


def test_vir17d_vaga_1_compara_com_o_1o_nome_e_nao_com_a_coluna_projeto(tmp_path, m, g):
    """B6 é pelo 1º nome da linha (o principal que o DFF lê do título), mesmo fora dos combos e com a coluna
    `projeto` apontando o outro nome."""
    no_primeiro = _existente(m, "EV1", projeto=g.cat)
    na_coluna = _existente(m, "EV2", projeto=g.miu)
    nomes = _par("Cataventos", "MIUDEZAS E DESCOBERTAS")
    rows = [_sol(evento_id=e, projeto="MIUDEZAS E DESCOBERTAS", projetos=nomes) for e in ("EV1", "EV2")]
    dry = _dry(_export(tmp_path, rows))
    assert dry["vaga_1_difere_da_planilha"] == {f"s{na_coluna.id}": 1}
    assert no_primeiro.projeto_id == g.cat.id


def test_vir17d_coluna_projetos_em_texto_avisa_e_entra_com_um_projeto(tmp_path, m, g):
    """B9: `projetos` preenchida que não é lista JSON ("A / B / C") conta no ensaio, na linha nova e na existente."""
    _combo_existente(m, g, "EV1")
    texto = "UNI DUNI TÊ / Cataventos"
    rows = [
        _sol(evento_id="EV1", projeto="UNI DUNI TÊ", projetos=texto),
        _sol(evento_id="EVTXT", projeto="UNI DUNI TÊ", projetos=texto),
        _sol(
            evento_id="EVSTR", projeto="UNI DUNI TÊ", projetos=json.dumps(texto), hora_inicio="13:00", hora_fim="14:00"
        ),
        _sol(evento_id="EVVAZ", projetos="[]", hora_inicio="15:00", hora_fim="16:00"),
        _sol(evento_id="EVSEM", hora_inicio="17:00", hora_fim="18:00"),
        _sol(evento_id="EVUM", projeto="UNI DUNI TÊ", projetos=_par(texto), hora_inicio="19:00", hora_fim="20:00"),
    ]
    path = _export(tmp_path, rows)
    dry = _dry(path)
    assert dry["projetos_ilegivel"] == 4
    assert _virada(path)["virada_aplicada"] == dry
    novo = Solicitacao.objects.get(external_hash="EVTXT")
    assert (novo.projeto_id, novo.projeto_2_id, novo.observacoes) == (g.uni.id, None, "")


def test_vir17d_evento_novo_em_duas_linhas_conta_a_repetida(tmp_path, m, g):
    """Só a 1ª linha cria o evento; a 2ª não some sem registro, no ensaio e na gravação."""
    rows = [
        _linha_combo("UNI DUNI TÊ", "Cataventos", "MIUDEZAS E DESCOBERTAS", evento_id="EVC"),
        _linha_combo(evento_id="EVC"),
    ]
    path = _export(tmp_path, rows)
    dry = _dry(path)
    assert dry["repetido_no_arquivo"] == 1
    assert _virada(path)["virada_aplicada"] == dry
    s = Solicitacao.objects.get(external_hash="EVC")
    assert (s.projeto_id, s.projeto_2_id) == (g.uni.id, None)


def test_vir17d_mesmo_projeto_repetido_e_linha_de_um_projeto(tmp_path, m, g):
    path = _export(tmp_path, [_linha_combo("UNI DUNI TÊ", "Uni Duni Tê", evento_id="EVC")])
    tally = _tally(path)
    report = _virada(path)
    s = Solicitacao.objects.get(external_hash="EVC")
    assert (s.projeto_id, s.projeto_2_id, s.observacoes) == (g.uni.id, None, "")
    assert tally["conjunto_fora_dos_combos"] == report["apply_conjunto_fora_dos_combos"] == []
    assert tally["virada"]["conjunto_criado"] == 0
    assert report["virada_aplicada"] == tally["virada"]


def test_vir17d_observacoes_da_carga_cabem_no_limite_da_tela(tmp_path, m, g):
    _virada(_export(tmp_path, [_linha_combo("UNI DUNI TÊ", "x" * 6000, evento_id="EVC")]))
    observacoes = Solicitacao.objects.get(external_hash="EVC").observacoes
    assert observacoes.startswith("Projetos na planilha: UNI DUNI TÊ / x")
    assert len(observacoes) == 5000


# ---------- CON-09: evento de formação sem Nº da formação vai para a lista do ensaio, sem barrar ----------
def _linhas_con09() -> list[dict[str, str]]:
    return [
        _sol(evento_id="EVSEM", tipo_evento="Presencial"),
        _sol(evento_id="EVTXT", tipo_evento="Presencial", encontro="Encontro 1", hora_inicio="13:00", hora_fim="15:00"),
        _sol(evento_id="EVCOM", tipo_evento="Presencial", encontro="3º", hora_inicio="16:00", hora_fim="17:00"),
        _sol(evento_id="EVOUT", hora_inicio="18:00", hora_fim="19:00"),  # tipo que não é de formação
        _sol(evento_id="EVPAS", tipo_evento="Presencial", data=PASSADO_ISO),  # já terminou: não vai ao Google
        _sol(evento_id="EVCAN", tipo_evento="Presencial", cancelado="true", hora_inicio="19:00", hora_fim="20:00"),
    ]


@pytest.mark.parametrize("modo", ["create-only", "virada"])
def test_con09_formacao_sem_numero_vai_para_a_lista_e_entra(tmp_path, m, modo):
    TipoEventoFactory(nome="Presencial")
    path = _export(tmp_path, _linhas_con09())
    tally = ExportContractImporter(path=path, mode=modo).run()["por_entidade"]["solicitacao"]
    assert tally["formacao_sem_numero"] == 2
    assert tally["formacao_sem_numero_eventos"] == ["EVSEM", "EVTXT"]
    ExportContractImporter(path=path, mode=modo, apply=True, allow=("solicitacao", "participation")).run()
    numeros = dict(Solicitacao.objects.values_list("external_hash", "encontro"))
    assert numeros["EVSEM"] is None, "a carga não barra: o evento entra e fica na lista"
    assert numeros["EVTXT"] == "Encontro 1"
    assert numeros["EVCOM"] == "3", "o número do evento de formação entra só com algarismos"


@pytest.mark.parametrize("modo", ["create-only", "virada"])
def test_con09_evento_que_ja_existe_fica_fora_da_lista(tmp_path, m, modo):
    """Decisão 7: a carga não muda o `encontro` de evento que já existe, então corrigir na planilha não teria
    efeito; ele não entra na lista. Vale também para o achado pelo id antigo (`evento_ids_anteriores`)."""
    existe = _existente(m, "EVEXI")
    velho = _existente(m, "EVVELHO", horas=(13, 15))
    presencial = TipoEventoFactory(nome="Presencial")
    Solicitacao.objects.filter(pk__in=[existe.pk, velho.pk]).update(tipo_evento=presencial)
    linhas = [
        *_linhas_con09(),
        _sol(evento_id="EVEXI", tipo_evento="Presencial"),
        _sol(
            evento_id="EVNOVO",
            tipo_evento="Presencial",
            hora_inicio="13:00",
            hora_fim="15:00",
            evento_ids_anteriores='["EVVELHO"]',
        ),
    ]
    path = _export(tmp_path, linhas)
    tally = ExportContractImporter(path=path, mode=modo).run()["por_entidade"]["solicitacao"]
    assert tally["formacao_sem_numero_eventos"] == ["EVSEM", "EVTXT"]
    assert tally["formacao_sem_numero"] == 2
    ExportContractImporter(path=path, mode=modo, apply=True, allow=("solicitacao", "participation")).run()
    existe.refresh_from_db()
    velho.refresh_from_db()
    assert existe.encontro is None and velho.encontro is None


def test_con09_comando_em_texto_mostra_a_lista(tmp_path, m):
    TipoEventoFactory(nome="Presencial")
    out = io.StringIO()
    call_command("import_export_contract", "--path", _export(tmp_path, _linhas_con09()), "--mode", "virada", stdout=out)
    assert "formacao_sem_numero=2 formacao_sem_numero_eventos=['EVSEM', 'EVTXT']" in out.getvalue()


# ---------- eventos sem projeto (contrato de 17/12/2026) ----------
def _sem_projeto_da_tela(m) -> Solicitacao:
    """O evento que a API cria: sem `external_hash`, sem projeto, do setor, de tipo que não leva projeto. Criado DEPOIS
    de `_existente`, que lê o único tipo do banco (`TipoEvento.objects.get()`)."""
    return Solicitacao.objects.create(
        usuario=m.coord,
        coordenador=m.coord,
        municipio=Municipio.objects.get(nome="Cidade X"),
        projeto=None,
        gerencia=GerenciaFactory(nome_setor="Setor Sem Projeto"),
        tipo_evento=TipoEventoFactory(nome="Visita comercial", exige_projeto=False),
        inicio=_aware(FUTURO, 8),
        fim=_aware(FUTURO, 12),
        status="aprovado",
    )


@pytest.mark.parametrize("modo", ["create-only", "virada"])
def test_a_carga_nao_toca_no_evento_sem_projeto_da_tela(tmp_path, m, modo):
    """A carga só lê o que tem `external_hash`; o evento do setor, sem projeto, fica como está e sem erro."""
    com_projeto = _existente(m)
    sem_projeto = _sem_projeto_da_tela(m)
    antes = AuditLog.objects.count()
    path = _export(tmp_path, [_sol(hora_inicio="09:00", hora_fim="11:00")])

    ExportContractImporter(path=path, mode=modo, apply=True, allow=("solicitacao", "participation")).run()

    assert _hora(com_projeto) == ((9, 11) if modo == "virada" else (8, 12))
    sem_projeto.refresh_from_db()
    assert (sem_projeto.inicio, sem_projeto.fim, sem_projeto.status) == (
        _aware(FUTURO, 8),
        _aware(FUTURO, 12),
        "aprovado",
    )
    assert not AuditLog.objects.filter(details__solicitacao_id=sem_projeto.id).exists()
    assert AuditLog.objects.count() - antes == (1 if modo == "virada" else 0)  # só o UPDATE da virada no com projeto


@pytest.mark.parametrize("modo", ["create-only", "virada"])
def test_a_carga_recusa_linha_de_tipo_que_nao_leva_projeto(tmp_path, m, modo):
    """A planilha sempre traz projeto. Linha de tipo que não leva projeto não vira evento COM projeto de um tipo que a
    API trata como sem projeto (e recusaria na edição): entra como tipo desconhecido, em `would_reject`."""
    TipoEventoFactory(nome="Visita comercial", exige_projeto=False)
    path = _export(tmp_path, [_sol(evento_id="EVSEM", tipo_evento="Visita comercial")])

    tally = ExportContractImporter(path=path, mode=modo).run()["por_entidade"]["solicitacao"]
    ExportContractImporter(path=path, mode=modo, apply=True, allow=("solicitacao", "participation")).run()

    assert (tally["would_reject"], tally["would_create"]) == (1, 0)
    assert not Solicitacao.objects.exists()
