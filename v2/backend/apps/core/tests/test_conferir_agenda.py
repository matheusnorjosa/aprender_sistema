"""`conferir_agenda`: conferência diária "sistema x agenda do Google", só leitura e só avisando.

Para cada evento aprovado, publicado e com Event ID, de hoje (America/Fortaleza) em diante, o comando faz um GET
na agenda da organização e compara início e fim (instantes em UTC). Conta também, dentro do sistema, o publicado
sem Event ID (diferença) e o aprovado de hoje em diante que não foi ao Google (só informativo). Saída 0 = tudo
igual; 1 = achou diferença; 2 = não deu para conferir (erro de leitura em algum item ou falha geral); com os dois,
vale o 2. Nunca grava no banco nem no Google; a saída só traz contagens por motivo e s<id>: nada de título, nome,
e-mail ou link. Cliente Google falso: nada de rede.

Gotcha: o logger `apps` tem propagate=False, então o caplog não escuta; o log é lido por handler direto (mesmo
padrão de test_gcal_copia.py).

Fixtures sintéticos, sem dado pessoal.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownLambdaType=false, reportAttributeAccessIssue=false, reportOptionalMemberAccess=false, reportPrivateUsage=false, reportArgumentType=false, reportCallIssue=false

from __future__ import annotations

import io
import json
import logging
import re
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime, timedelta
from datetime import timezone as dt_timezone
from typing import Any
from unittest.mock import MagicMock, patch

from django.core.management import call_command
from django.core.management.base import CommandError, SystemCheckError
from django.db import connection
from django.test import override_settings
from django.test.utils import CaptureQueriesContext

import httplib2
import pytest
from googleapiclient.errors import HttpError

from apps.core.management.commands import conferir_agenda as comando
from apps.core.models import AuditLog, Solicitacao
from apps.core.services.gcal_oauth_client import OAuthCalendarClient
from apps.core.tests.factories import MunicipioFactory, ProjetoFactory, SolicitacaoFactory, UsuarioFactory

pytestmark = pytest.mark.django_db

AGENDA = "formacoes@group.calendar.google.invalid"
FORTALEZA = dt_timezone(timedelta(hours=-3))
# 12h em Fortaleza; a meia-noite de hoje em Fortaleza é 03h UTC.
AGORA = datetime(2027, 1, 10, 15, 0, tzinfo=dt_timezone.utc)
MEIA_NOITE = datetime(2027, 1, 10, 3, 0, tzinfo=dt_timezone.utc)
TITULO_SECRETO = "Formação com Fulana Secreta"
NOME_SECRETO = "Fulana"
SOBRENOME_SECRETO = "Secreta"
EMAIL_SECRETO = "fulana.secreta@example.invalid"
LINK_SECRETO = "https://calendar.example.invalid/evento-secreto"
CIDADE_SECRETA = "Cidadezinha Secreta"
PROJETO_SECRETO = "Projeto Secreto"
PROIBIDOS = (
    TITULO_SECRETO,
    NOME_SECRETO,
    SOBRENOME_SECRETO,
    EMAIL_SECRETO,
    LINK_SECRETO,
    CIDADE_SECRETA,
    PROJETO_SECRETO,
    "@",
)


@pytest.fixture(autouse=True)
def _agora_fixo(monkeypatch):
    monkeypatch.setattr(comando, "_agora", lambda: AGORA)


@pytest.fixture
def ator():
    """Quem cria os eventos e onde ocorrem: tudo com nome reconhecível, para provar que nada vaza."""

    class _A:
        usuario = UsuarioFactory(first_name=NOME_SECRETO, last_name=SOBRENOME_SECRETO, email=EMAIL_SECRETO)
        municipio = MunicipioFactory(nome=CIDADE_SECRETA, uf="CE")
        projeto = ProjetoFactory(nome=PROJETO_SECRETO)
        operador = UsuarioFactory()

    return _A


def _sol(ator, event_id: str | None, inicio: datetime | None = None, **kw: Any) -> Solicitacao:
    """Evento aprovado, publicado e com Event ID, amanhã de manhã (dentro do escopo), salvo o que `kw` mudar."""
    inicio = inicio or AGORA + timedelta(days=1)
    dados: dict[str, Any] = {
        "usuario": ator.usuario,
        "municipio": ator.municipio,
        "projeto": ator.projeto,
        "status": "aprovado",
        "gcal_status": "PUBLISHED",
        "external_event_id": event_id,
        "inicio": inicio,
        "fim": inicio + timedelta(hours=2),
    }
    dados.update(kw)
    return SolicitacaoFactory(**dados)


def _horario(instante: datetime) -> dict[str, str]:
    return {"dateTime": instante.astimezone(FORTALEZA).isoformat()}


def _evento(s: Solicitacao, status: str = "confirmed", **kw: Any) -> dict[str, Any]:
    """O que o Google devolve para `s`: igual ao sistema, com título, convidado e link que não podem vazar."""
    base: dict[str, Any] = {
        "id": s.external_event_id,
        "status": status,
        "summary": TITULO_SECRETO,
        "description": f"Falar com {NOME_SECRETO}",
        "htmlLink": LINK_SECRETO,
        "attendees": [{"email": EMAIL_SECRETO}],
        "start": _horario(s.inicio),
        "end": _horario(s.fim),
    }
    base.update(kw)
    return base


def _http(status: int) -> HttpError:
    return HttpError(resp=httplib2.Response({"status": status}), content=f"erro para {EMAIL_SECRETO}".encode())


def _google(eventos: dict[str, Any], acessivel: bool = True) -> MagicMock:
    """Cliente falso com a interface do OAuthCalendarClient: `get` responde de `eventos` (exceção = erro)."""
    client = MagicMock(spec=OAuthCalendarClient)
    client.calendar_accessible.return_value = acessivel

    def _get(calendar_id: str, event_id: str) -> Any:
        assert calendar_id == AGENDA
        v = eventos.get(event_id)
        if isinstance(v, BaseException):
            raise v
        return v

    client.get.side_effect = _get
    return client


def _rodar(ator, client: MagicMock, *args: str) -> tuple[str, int]:
    """(stdout, código de saída). O `CommandError` do comando carrega o código em `returncode`."""
    out = io.StringIO()
    codigo = 0
    with (
        override_settings(GCAL_OAUTH_CALENDAR_ID=AGENDA),
        patch("apps.core.management.commands.conferir_agenda.get_oauth_client_for_user", return_value=(client, AGENDA)),
    ):
        try:
            call_command("conferir_agenda", "--operador", str(ator.operador.id), *args, stdout=out)
        except CommandError as e:
            codigo = e.returncode
    return out.getvalue(), codigo


@contextmanager
def _logs() -> Iterator[list[logging.LogRecord]]:
    capturados: list[logging.LogRecord] = []

    class _Cap(logging.Handler):
        def emit(self, record: logging.LogRecord) -> None:
            capturados.append(record)

    handler = _Cap(level=logging.DEBUG)
    comando.logger.addHandler(handler)
    nivel = comando.logger.level
    comando.logger.setLevel(logging.DEBUG)
    try:
        yield capturados
    finally:
        comando.logger.removeHandler(handler)
        comando.logger.setLevel(nivel)


def _linha(out: str, motivo: str) -> str:
    achadas = [ln for ln in out.splitlines() if ln.strip().startswith(f"{motivo}:")]
    assert len(achadas) == 1, (motivo, out)
    return achadas[0].strip()


def _ids(*solicitacoes: Solicitacao) -> str:
    return " ".join(f"s{i}" for i in sorted(s.id for s in solicitacoes))


@pytest.fixture
def cenario(ator):
    """Um evento por motivo, mais o que o comando não deve ler. Devolve (linhas por nome, o que o Google responde)."""
    s: dict[str, Solicitacao] = {}
    google: dict[str, Any] = {}

    def novo(nome: str, evento: Any = "igual", **kw: Any) -> Solicitacao:
        linha = _sol(ator, f"g-{nome}", **kw)
        s[nome] = linha
        google[f"g-{nome}"] = _evento(linha) if evento == "igual" else evento
        return linha

    novo("igual")
    z = novo("igual_utc")  # mesmo instante escrito em UTC com Z: igual
    google["g-igual_utc"].update(
        start={"dateTime": z.inicio.strftime("%Y-%m-%dT%H:%M:%SZ")},
        end={"dateTime": z.fim.strftime("%Y-%m-%dT%H:%M:%SZ")},
    )
    # 00h30 de hoje em Fortaleza: o evento mais cedo de hoje entra no escopo.
    novo("hoje_cedo", inicio=MEIA_NOITE + timedelta(minutes=30))
    novo("ausente", None)
    linha = novo("cancelado")
    google["g-cancelado"] = {"id": "g-cancelado", "status": "cancelled"}
    linha = novo("inicio_diferente")
    google["g-inicio_diferente"] = _evento(linha, start=_horario(linha.inicio + timedelta(hours=1)))
    linha = novo("fim_diferente")
    google["g-fim_diferente"] = _evento(linha, end=_horario(linha.fim + timedelta(minutes=30)))
    linha = novo("sem_fuso")
    google["g-sem_fuso"] = _evento(linha, start={"dateTime": "2027-01-11T12:00:00"})
    linha = novo("dia_inteiro")
    google["g-dia_inteiro"] = _evento(linha, start={"date": "2027-01-11"}, end={"date": "2027-01-12"})
    novo("erro_5xx", _http(503))
    novo("timeout", TimeoutError(f"timed out para {EMAIL_SECRETO}"))
    s["dup_a"] = _sol(ator, "g-dup")
    s["dup_b"] = _sol(ator, "g-dup")
    google["g-dup"] = _evento(s["dup_a"])
    s["sem_id_nulo"] = _sol(ator, None)
    s["sem_id_vazio"] = _sol(ator, "")
    s["sem_publicar"] = _sol(ator, None, gcal_status="NONE")

    # Não entram na conferência (nem no Google, nem nas contagens do sistema):
    _sol(ator, None, gcal_status="NONE", publicado_fora_do_sistema=True)  # a planilha o publicou
    _sol(ator, None, gcal_status="NONE", cancelado_na_agenda=True)
    _sol(ator, None, gcal_status="NONE", status="pendente")
    _sol(ator, None, gcal_status="PENDING")
    _sol(ator, None, gcal_status="ERROR")
    _sol(ator, "g-passado", inicio=MEIA_NOITE - timedelta(minutes=1))  # 23h59 de ontem em Fortaleza
    _sol(ator, "g-erro-gcal", gcal_status="ERROR")
    _sol(ator, "g-pendente-gcal", gcal_status="PENDING")
    _sol(ator, "g-reprovado", status="reprovado")
    _sol(ator, "g-pendente", status="pendente")
    return s, google


LIDOS = {
    "g-igual",
    "g-igual_utc",
    "g-hoje_cedo",
    "g-ausente",
    "g-cancelado",
    "g-inicio_diferente",
    "g-fim_diferente",
    "g-sem_fuso",
    "g-dia_inteiro",
    "g-erro_5xx",
    "g-timeout",
}


def test_cada_motivo_sai_com_contagem_e_ids(ator, cenario):
    s, google = cenario
    out, _ = _rodar(ator, _google(google))

    esperado = {
        "igual": 3,
        "ausente_no_google": 1,
        "cancelado_no_google": 1,
        "horario_diferente": 2,
        "horario_nao_confiavel": 2,
        "erro_de_leitura": 2,
        "id_duplicado": 2,
        "publicado_sem_event_id": 2,
        "aprovado_futuro_sem_publicar": 1,
    }
    for motivo, n in esperado.items():
        assert _linha(out, motivo).startswith(f"{motivo}: {n}"), out
    assert _linha(out, "igual") == f"igual: 3 [{_ids(s['igual'], s['igual_utc'], s['hoje_cedo'])}]"
    assert _linha(out, "ausente_no_google") == f"ausente_no_google: 1 [{_ids(s['ausente'])}]"
    assert _linha(out, "cancelado_no_google") == f"cancelado_no_google: 1 [{_ids(s['cancelado'])}]"
    assert _linha(out, "horario_diferente") == (
        f"horario_diferente: 2 [{_ids(s['inicio_diferente'], s['fim_diferente'])}]"
    )
    assert _linha(out, "horario_nao_confiavel") == (
        f"horario_nao_confiavel: 2 [{_ids(s['sem_fuso'], s['dia_inteiro'])}]"
    )
    assert _linha(out, "erro_de_leitura") == f"erro_de_leitura: 2 [{_ids(s['erro_5xx'], s['timeout'])}]"
    assert _linha(out, "id_duplicado") == f"id_duplicado: 2 [{_ids(s['dup_a'], s['dup_b'])}]"
    assert _linha(out, "publicado_sem_event_id") == (
        f"publicado_sem_event_id: 2 [{_ids(s['sem_id_nulo'], s['sem_id_vazio'])}]"
    )
    assert _linha(out, "aprovado_futuro_sem_publicar").startswith(
        f"aprovado_futuro_sem_publicar: 1 [{_ids(s['sem_publicar'])}]"
    )
    assert "informativo" in _linha(out, "aprovado_futuro_sem_publicar")


def test_so_le_o_que_esta_no_escopo_e_so_com_get(ator, cenario):
    _, google = cenario
    client = _google(google)
    _rodar(ator, client)

    assert {c[0] for c in client.method_calls} == {"calendar_accessible", "get"}, client.method_calls
    lidos = [c.args[1] for c in client.get.call_args_list]
    # Fora do escopo (passado, ERROR, PENDING, reprovado, pendente) e o id duplicado não são lidos; ninguém é lido 2 vezes.
    assert sorted(lidos) == sorted(LIDOS), lidos


def test_a_meia_noite_de_hoje_em_fortaleza_e_o_corte(ator):
    dentro = _sol(ator, "g-dentro", inicio=MEIA_NOITE)  # 00h00 de hoje
    _sol(ator, "g-fora", inicio=MEIA_NOITE - timedelta(seconds=1))  # 23h59min59s de ontem
    client = _google({"g-dentro": _evento(dentro)})
    out, codigo = _rodar(ator, client)

    assert [c.args[1] for c in client.get.call_args_list] == ["g-dentro"]
    assert _linha(out, "igual") == f"igual: 1 [s{dentro.id}]"
    assert codigo == 0


def test_tudo_igual_sai_0_mesmo_com_o_informativo(ator):
    a = _sol(ator, "g-a")
    b = _sol(ator, "g-b", inicio=AGORA + timedelta(days=3))
    s = _sol(ator, None, gcal_status="NONE")  # aprovado de hoje em diante que não foi ao Google: só informa
    out, codigo = _rodar(ator, _google({"g-a": _evento(a), "g-b": _evento(b)}))

    assert codigo == 0, out
    assert _linha(out, "igual") == f"igual: 2 [s{a.id} s{b.id}]"
    assert _linha(out, "aprovado_futuro_sem_publicar").startswith(f"aprovado_futuro_sem_publicar: 1 [s{s.id}]")


@pytest.mark.parametrize(
    "google_diz",
    [
        pytest.param(lambda s: None, id="ausente"),
        pytest.param(lambda s: {"id": s.external_event_id, "status": "cancelled"}, id="cancelado"),
        pytest.param(lambda s: _evento(s, start=_horario(s.inicio + timedelta(minutes=1))), id="inicio_diferente"),
        pytest.param(lambda s: _evento(s, end=_horario(s.fim - timedelta(minutes=1))), id="fim_diferente"),
        pytest.param(lambda s: _evento(s, start={"dateTime": "2027-01-11T09:00:00"}), id="sem_fuso"),
        pytest.param(lambda s: _evento(s, start={"date": "2027-01-11"}, end={"date": "2027-01-12"}), id="dia_inteiro"),
        pytest.param(lambda s: _evento(s, start={}, end={}), id="sem_horario"),
    ],
)
def test_cada_diferenca_do_google_sozinha_sai_1(ator, google_diz):
    s = _sol(ator, "g-a")
    out, codigo = _rodar(ator, _google({"g-a": google_diz(s)}))

    assert codigo == 1, out
    assert _linha(out, "igual") == "igual: 0"


def test_so_erro_de_leitura_sai_2(ator):
    a = _sol(ator, "g-a")
    b = _sol(ator, "g-b")
    out, codigo = _rodar(ator, _google({"g-a": _evento(a), "g-b": _http(503)}))

    assert codigo == 2, out
    assert _linha(out, "erro_de_leitura") == f"erro_de_leitura: 1 [s{b.id}]"


def test_diferenca_junto_com_erro_de_leitura_sai_2_e_mostra_as_duas(ator):
    ausente = _sol(ator, "g-ausente")
    erro = _sol(ator, "g-erro")
    out, codigo = _rodar(ator, _google({"g-ausente": None, "g-erro": TimeoutError("timed out")}))

    assert codigo == 2, out  # a conferência ficou incompleta; a diferença achada continua no resumo
    assert _linha(out, "ausente_no_google") == f"ausente_no_google: 1 [s{ausente.id}]"
    assert _linha(out, "erro_de_leitura") == f"erro_de_leitura: 1 [s{erro.id}]"


@pytest.mark.parametrize("agenda", ["", "primary"])
def test_agenda_vazia_ou_primary_e_falha_geral(ator, agenda):
    with override_settings(GCAL_OAUTH_CALENDAR_ID=agenda), pytest.raises(CommandError, match="GCAL_OAUTH") as e:
        call_command("conferir_agenda", "--operador", str(ator.operador.id))
    assert e.value.returncode == 2


def test_operador_que_nao_existe_e_falha_geral(ator):
    with override_settings(GCAL_OAUTH_CALENDAR_ID=AGENDA), pytest.raises(CommandError, match="não existe") as e:
        call_command("conferir_agenda", "--operador", "999999999")
    assert e.value.returncode == 2


@pytest.mark.parametrize(
    "falha",
    [ValueError("sem credencial"), RuntimeError("rede"), HttpError(httplib2.Response({"status": 500}), b"")],
)
def test_sem_cliente_google_e_falha_geral(ator, falha):
    with (
        override_settings(GCAL_OAUTH_CALENDAR_ID=AGENDA),
        patch("apps.core.management.commands.conferir_agenda.get_oauth_client_for_user", side_effect=falha),
        pytest.raises(CommandError, match="Sem cliente Google") as e,
    ):
        call_command("conferir_agenda", "--operador", str(ator.operador.id))
    assert e.value.returncode == 2


def test_conta_sem_acesso_a_agenda_e_falha_geral(ator):
    client = _google({}, acessivel=False)
    with (
        override_settings(GCAL_OAUTH_CALENDAR_ID=AGENDA),
        patch("apps.core.management.commands.conferir_agenda.get_oauth_client_for_user", return_value=(client, AGENDA)),
        pytest.raises(CommandError, match="não enxerga") as e,
    ):
        call_command("conferir_agenda", "--operador", str(ator.operador.id))
    assert e.value.returncode == 2
    client.get.assert_not_called()


def test_erro_inesperado_e_falha_geral_e_nao_diferenca(ator):
    """Um bug não pode sair como 1 ("achou diferença"): traceback do Python também sai com 1."""
    client = _google({})
    client.calendar_accessible.side_effect = HttpError(httplib2.Response({"status": 500}), b"")
    with (
        override_settings(GCAL_OAUTH_CALENDAR_ID=AGENDA),
        patch("apps.core.management.commands.conferir_agenda.get_oauth_client_for_user", return_value=(client, AGENDA)),
        pytest.raises(CommandError) as e,
    ):
        call_command("conferir_agenda", "--operador", str(ator.operador.id))
    assert e.value.returncode == 2
    assert "HttpError" in str(e.value)


def test_falha_de_system_check_e_falha_geral(ator):
    """O `SystemCheckError` sai com 1 por padrão, e aqui o 1 é "achou diferença"."""
    with (
        override_settings(GCAL_OAUTH_CALENDAR_ID=AGENDA),
        patch.object(comando.Command, "check", side_effect=SystemCheckError("core.E003: configuração incompleta")),
        pytest.raises(CommandError) as e,
    ):
        call_command("conferir_agenda", "--operador", str(ator.operador.id), skip_checks=False)
    assert e.value.returncode == 2


def test_nada_e_gravado_no_banco(ator, cenario):
    _, google = cenario
    antes_linhas = list(Solicitacao.objects.order_by("pk").values())
    antes_auditoria = AuditLog.objects.count()

    with CaptureQueriesContext(connection) as consultas:
        out, codigo = _rodar(ator, _google(google))

    assert codigo == 2, out
    escritas = [
        q["sql"]
        for q in consultas.captured_queries
        if q["sql"].lstrip().upper().startswith(("INSERT", "UPDATE", "DELETE"))
    ]
    assert escritas == []
    assert list(Solicitacao.objects.order_by("pk").values()) == antes_linhas
    assert AuditLog.objects.count() == antes_auditoria


def test_saida_e_log_nao_trazem_dado_pessoal(ator, cenario, tmp_path):
    _, google = cenario
    arquivo = tmp_path / "conferencia.json"
    with _logs() as registros:
        out, _ = _rodar(ator, _google(google), "--saida", str(arquivo))

    textos = [out, arquivo.read_text(encoding="utf-8"), *(r.getMessage() for r in registros)]
    assert registros, "o erro de leitura deixa rastro no log"
    for texto in textos:
        for proibido in PROIBIDOS:
            assert proibido not in texto, (proibido, texto)
    # O log diz qual linha e que tipo de erro, nada mais.
    avisos = sorted(r.getMessage() for r in registros)
    assert all(
        re.fullmatch(r"conferir_agenda: s\d+ não lido \((HttpError 503|TimeoutError)\)", a) for a in avisos
    ), avisos


def test_saida_grava_o_relatorio_em_json_inclusive_com_diferenca_e_erro(ator, cenario, tmp_path):
    s, google = cenario
    arquivo = tmp_path / "conferencia.json"
    out, codigo = _rodar(ator, _google(google), "--saida", str(arquivo))

    assert codigo == 2
    dados = json.loads(arquivo.read_text(encoding="utf-8"))
    assert dados["codigo_de_saida"] == 2
    assert dados["contagens"]["igual"] == 3
    assert dados["contagens"]["ausente_no_google"] == 1
    assert dados["ids"]["ausente_no_google"] == [f"s{s['ausente'].id}"]
    assert dados["ids"]["id_duplicado"] == [f"s{i}" for i in sorted((s["dup_a"].id, s["dup_b"].id))]
    assert dados["ids"]["igual"] == [f"s{i}" for i in sorted(s[n].id for n in ("igual", "igual_utc", "hoje_cedo"))]
    assert datetime.fromisoformat(dados["gerado_em"]).tzinfo is not None
    assert f"saida={arquivo}" in out
    assert [p.name for p in tmp_path.iterdir()] == ["conferencia.json"], "nenhum temporário sobra"


def test_saida_com_tudo_igual_grava_codigo_0(ator, tmp_path):
    a = _sol(ator, "g-a")
    arquivo = tmp_path / "ok.json"
    _, codigo = _rodar(ator, _google({"g-a": _evento(a)}), "--saida", str(arquivo))

    assert codigo == 0
    assert json.loads(arquivo.read_text(encoding="utf-8"))["codigo_de_saida"] == 0


def test_sem_saida_nao_grava_arquivo(ator, tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    a = _sol(ator, "g-a")
    out, _ = _rodar(ator, _google({"g-a": _evento(a)}))

    assert _linha(out, "igual") == f"igual: 1 [s{a.id}]"
    assert list(tmp_path.iterdir()) == []
    assert "saida=" not in out


def test_saida_que_nao_e_json_e_recusada_sem_apagar_nada(ator, tmp_path):
    outro = tmp_path / "outro.txt"
    outro.write_text("não é da conferência", encoding="utf-8")
    with override_settings(GCAL_OAUTH_CALENDAR_ID=AGENDA), pytest.raises(CommandError, match=r"\.json") as e:
        call_command("conferir_agenda", "--operador", str(ator.operador.id), "--saida", str(outro))
    assert e.value.returncode == 2
    assert outro.read_text(encoding="utf-8") == "não é da conferência"


def test_falha_geral_nao_deixa_o_arquivo_de_ontem(ator, tmp_path):
    """O 'tudo igual' de ontem não pode passar por o de hoje quando a conferência de hoje nem rodou."""
    a = _sol(ator, "g-a")
    arquivo = tmp_path / "c.json"
    _rodar(ator, _google({"g-a": _evento(a)}), "--saida", str(arquivo))
    assert arquivo.exists()

    with override_settings(GCAL_OAUTH_CALENDAR_ID="primary"), pytest.raises(CommandError):
        call_command("conferir_agenda", "--operador", str(ator.operador.id), "--saida", str(arquivo))
    assert not arquivo.exists()


def test_o_resumo_corta_em_50_ids_e_o_arquivo_traz_todos(ator, tmp_path):
    linhas = [_sol(ator, f"g-{i}") for i in range(52)]
    arquivo = tmp_path / "c.json"
    out, codigo = _rodar(ator, _google({}), "--saida", str(arquivo))  # o Google não acha nenhum

    assert codigo == 1
    linha = _linha(out, "ausente_no_google")
    assert linha.startswith("ausente_no_google: 52 [")
    assert len(re.findall(r"\bs\d+\b", linha)) == 50
    assert linha.endswith("e mais 2")
    dados = json.loads(arquivo.read_text(encoding="utf-8"))
    assert dados["ids"]["ausente_no_google"] == [f"s{s.id}" for s in sorted(linhas, key=lambda s: s.id)]


def test_id_duplicado_vale_tambem_contra_linha_de_fora_do_escopo(ator):
    """O mesmo Event ID em duas linhas é defeito mesmo que a outra seja de outro status (como na cópia)."""
    a = _sol(ator, "g-a")
    _sol(ator, "g-a", status="reprovado")
    client = _google({"g-a": _evento(a)})
    out, codigo = _rodar(ator, client)

    assert codigo == 1
    assert _linha(out, "id_duplicado") == f"id_duplicado: 1 [s{a.id}]"
    client.get.assert_not_called()


def test_publicado_sem_event_id_so_conta_de_hoje_em_diante(ator):
    _sol(ator, None, inicio=MEIA_NOITE - timedelta(hours=1))
    dentro = _sol(ator, "", inicio=MEIA_NOITE)
    out, codigo = _rodar(ator, _google({}))

    assert codigo == 1
    assert _linha(out, "publicado_sem_event_id") == f"publicado_sem_event_id: 1 [s{dentro.id}]"
