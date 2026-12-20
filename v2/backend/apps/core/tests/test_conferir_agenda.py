"""`conferir_agenda`: conferência diária "sistema x agenda do Google", só leitura e só avisando.

Lê toda linha de hoje (America/Fortaleza) em diante com Event ID, de qualquer situação. A aprovada é comparada
(início e fim, marca "(CANCELADO)", agenda dona do evento); a não aprovada não pode estar viva no Google. Conta
também as situações do próprio sistema (publicado sem Event ID, sincronização com erro ou pendente, aprovado que
não foi ao Google). Saída 0 = nenhuma diferença; 1 = achou diferença; 2 = não deu para conferir (erro de leitura,
sincronização pendente, nada lido ou falha geral); com os dois, vale o 2. Nunca grava no banco nem no Google; a
saída só traz contagens por motivo e s<id>: nada de título, nome, e-mail ou link. Cliente Google falso.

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
# Exatamente um destes por linha lida no Google (a soma deles é o `conferidos`).
MOTIVOS_DE_LEITURA = (
    "horario_igual",
    "horario_diferente",
    "atualizacao_pendente",
    "horario_nao_confiavel",
    "ausente_no_google",
    "cancelado_no_google",
    "fora_da_agenda",
    "vivo_no_google_sem_aprovacao",
    "nao_aprovado_fora_do_google",
    "erro_de_leitura",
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
    return {"dateTime": instante.astimezone(FORTALEZA).isoformat(timespec="seconds")}


def _evento(s: Solicitacao, status: str = "confirmed", **kw: Any) -> dict[str, Any]:
    """O que o Google devolve para `s`: igual ao sistema, com título, convidado e link que não podem vazar."""
    base: dict[str, Any] = {
        "id": s.external_event_id,
        "status": status,
        "summary": TITULO_SECRETO,
        "description": f"Falar com {NOME_SECRETO}",
        "htmlLink": LINK_SECRETO,
        "organizer": {"email": AGENDA, "self": True},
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


def _contagem(out: str, motivo: str) -> int:
    return int(_linha(out, motivo).split(":")[1].split()[0])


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
    # Começou ontem e termina hoje: entra (o corte é pelo fim).
    novo("varios_dias", inicio=MEIA_NOITE - timedelta(days=1), fim=MEIA_NOITE + timedelta(hours=15))
    linha = novo("tentativo")
    google["g-tentativo"] = _evento(linha, status="tentative")  # conta como confirmado
    novo("ausente", None)
    novo("apagado_410", _http(410))
    novo("cancelado")
    google["g-cancelado"] = {"id": "g-cancelado", "status": "cancelled"}
    linha = novo("inicio_diferente")
    google["g-inicio_diferente"] = _evento(linha, start=_horario(linha.inicio + timedelta(hours=1)))
    linha = novo("fim_diferente")
    google["g-fim_diferente"] = _evento(linha, end=_horario(linha.fim + timedelta(minutes=30)))
    linha = novo("sem_fuso")
    google["g-sem_fuso"] = _evento(linha, start={"dateTime": "2027-01-11T12:00:00"})
    linha = novo("dia_inteiro")
    google["g-dia_inteiro"] = _evento(linha, start={"date": "2027-01-11"}, end={"date": "2027-01-12"})
    linha = novo("marcado_ok", cancelado_na_agenda=True)
    google["g-marcado_ok"] = _evento(linha, summary=f"(CANCELADO) {TITULO_SECRETO}")
    novo("marcado_sem_titulo", cancelado_na_agenda=True)  # o sistema diz cancelado; o título no Google não
    linha = novo("titulo_sem_marca")
    google["g-titulo_sem_marca"] = _evento(linha, summary=f"(CANCELADO) {TITULO_SECRETO}")
    linha = novo("outra_agenda")
    google["g-outra_agenda"] = _evento(linha, organizer={"email": EMAIL_SECRETO})
    novo("com_erro", gcal_status="ERROR")
    novo("pendente_gcal", gcal_status="PENDING")
    linha = novo("reprovado_vivo", status="reprovado", gcal_status="NONE")
    linha = novo("pendente_vivo", status="pendente", gcal_status="PUBLISHED")
    google["g-pendente_vivo"] = _evento(linha, status="tentative")
    novo("reprovado_cancelado", status="reprovado")
    google["g-reprovado_cancelado"] = {"id": "g-reprovado_cancelado", "status": "cancelled"}
    novo("pendente_ausente", None, status="pendente")
    novo("erro_5xx", _http(503))
    novo("timeout", TimeoutError(f"timed out para {EMAIL_SECRETO}"))
    s["dup_a"] = _sol(ator, "g-dup")
    s["dup_b"] = _sol(ator, "g-dup")
    google["g-dup"] = _evento(s["dup_a"])
    s["sem_id_nulo"] = _sol(ator, None)
    s["sem_id_vazio"] = _sol(ator, "")
    s["erro_sem_id"] = _sol(ator, None, gcal_status="ERROR")
    s["pendente_sem_id"] = _sol(ator, "", gcal_status="PENDING")
    s["sem_publicar"] = _sol(ator, None, gcal_status="NONE")

    # Não entram na conferência (nem no Google, nem nas contagens do sistema):
    _sol(ator, None, gcal_status="NONE", publicado_fora_do_sistema=True)  # a planilha o publicou
    _sol(ator, None, gcal_status="NONE", cancelado_na_agenda=True)
    _sol(ator, None, gcal_status="NONE", status="pendente")
    _sol(ator, None, gcal_status="ERROR", status="pendente")  # não aprovada sem Event ID
    # Terminou antes da meia-noite de hoje.
    _sol(ator, "g-passado", inicio=MEIA_NOITE - timedelta(hours=3), fim=MEIA_NOITE - timedelta(seconds=1))
    _sol(ator, None, inicio=MEIA_NOITE - timedelta(hours=3), gcal_status="ERROR")
    return s, google


def _nomes(s: dict[str, Solicitacao], *nomes: str) -> str:
    return _ids(*(s[n] for n in nomes))


ESPERADO: dict[str, tuple[str, ...]] = {
    "horario_igual": (
        "igual",
        "igual_utc",
        "hoje_cedo",
        "varios_dias",
        "tentativo",
        "marcado_ok",
        "marcado_sem_titulo",
        "titulo_sem_marca",
        "com_erro",
        "pendente_gcal",
    ),
    "horario_diferente": ("inicio_diferente", "fim_diferente"),
    "horario_nao_confiavel": ("sem_fuso", "dia_inteiro"),
    "ausente_no_google": ("ausente", "apagado_410"),
    "cancelado_no_google": ("cancelado",),
    "fora_da_agenda": ("outra_agenda",),
    "marca_cancelado_diferente": ("marcado_sem_titulo", "titulo_sem_marca"),
    "vivo_no_google_sem_aprovacao": ("reprovado_vivo", "pendente_vivo"),
    "nao_aprovado_fora_do_google": ("reprovado_cancelado", "pendente_ausente"),
    "id_duplicado": ("dup_a", "dup_b"),
    "publicado_sem_event_id": ("sem_id_nulo", "sem_id_vazio"),
    "sincronizacao_com_erro": ("com_erro", "erro_sem_id"),
    "sincronizacao_pendente": ("pendente_gcal", "pendente_sem_id"),
    "erro_de_leitura": ("erro_5xx", "timeout"),
    "aprovado_futuro_sem_publicar": ("sem_publicar",),
}


def test_cada_motivo_sai_com_contagem_e_ids(ator, cenario):
    s, google = cenario
    out, codigo = _rodar(ator, _google(google))

    assert codigo == 2, out
    for motivo, nomes in ESPERADO.items():
        assert _linha(out, motivo).startswith(f"{motivo}: {len(nomes)} [{_nomes(s, *nomes)}]"), out
    assert "informativo" in _linha(out, "aprovado_futuro_sem_publicar")
    assert out.startswith("conferir_agenda: conferidos=24 ")
    assert sum(_contagem(out, m) for m in MOTIVOS_DE_LEITURA) == 24, "um motivo de leitura por linha lida"


def test_so_le_o_que_tem_event_id_de_hoje_em_diante_e_so_com_get(ator, cenario):
    _, google = cenario
    client = _google(google)
    _rodar(ator, client)

    assert {c[0] for c in client.method_calls} == {"calendar_accessible", "get"}, client.method_calls
    lidos = [c.args[1] for c in client.get.call_args_list]
    # O passado e o id duplicado não são lidos; ninguém é lido duas vezes.
    assert sorted(lidos) == sorted(set(google) - {"g-dup"}), lidos


def test_o_corte_e_o_fim_a_partir_da_meia_noite_de_hoje_em_fortaleza(ator):
    antes = MEIA_NOITE - timedelta(hours=2)
    dentro = _sol(ator, "g-dentro", inicio=antes, fim=MEIA_NOITE)  # termina 00h00 de hoje
    _sol(ator, "g-fora", inicio=antes, fim=MEIA_NOITE - timedelta(seconds=1))  # termina 23h59min59s de ontem
    client = _google({"g-dentro": _evento(dentro)})
    out, codigo = _rodar(ator, client)

    assert [c.args[1] for c in client.get.call_args_list] == ["g-dentro"]
    assert _linha(out, "horario_igual") == f"horario_igual: 1 [s{dentro.id}]"
    assert codigo == 0


def test_tudo_igual_sai_0_mesmo_com_o_informativo(ator):
    a = _sol(ator, "g-a")
    b = _sol(ator, "g-b", inicio=AGORA + timedelta(days=3))
    s = _sol(ator, None, gcal_status="NONE")  # aprovado de hoje em diante que não foi ao Google: só informa
    out, codigo = _rodar(ator, _google({"g-a": _evento(a), "g-b": _evento(b)}))

    assert codigo == 0, out
    assert out.startswith("conferir_agenda: conferidos=2 ")
    assert _linha(out, "horario_igual") == f"horario_igual: 2 [s{a.id} s{b.id}]"
    assert _linha(out, "aprovado_futuro_sem_publicar").startswith(f"aprovado_futuro_sem_publicar: 1 [s{s.id}]")


def test_evento_sem_projeto_e_conferido_como_os_outros(ator):
    """Eventos sem projeto (17/12/2026): a conferência lê horário e Event ID, nunca o projeto; o evento do setor, sem
    projeto, entra na contagem sem erro e sem vazar o nome do setor."""
    from apps.core.tests.factories import GerenciaFactory, TipoEventoFactory

    sem_projeto = _sol(
        ator,
        "g-sem-projeto",
        projeto=None,
        gerencia=GerenciaFactory(nome_setor="Setor Secreto"),
        tipo_evento=TipoEventoFactory(nome="Visita comercial", exige_projeto=False),
    )
    com_projeto = _sol(ator, "g-com-projeto")
    out, codigo = _rodar(ator, _google({"g-sem-projeto": _evento(sem_projeto), "g-com-projeto": _evento(com_projeto)}))

    assert codigo == 0, out
    assert out.startswith("conferir_agenda: conferidos=2 ")
    assert _linha(out, "horario_igual") == f"horario_igual: 2 [{_ids(sem_projeto, com_projeto)}]"
    assert "Setor Secreto" not in out


@pytest.mark.parametrize(
    "google_diz",
    [
        pytest.param(lambda s: None, id="ausente"),
        pytest.param(lambda s: _http(410), id="apagado_410"),
        pytest.param(lambda s: {"id": s.external_event_id, "status": "cancelled"}, id="cancelado"),
        pytest.param(lambda s: _evento(s, start=_horario(s.inicio + timedelta(minutes=1))), id="inicio_diferente"),
        pytest.param(lambda s: _evento(s, end=_horario(s.fim - timedelta(minutes=1))), id="fim_diferente"),
        pytest.param(lambda s: _evento(s, start={"dateTime": "2027-01-11T09:00:00"}), id="sem_fuso"),
        pytest.param(lambda s: _evento(s, start={"date": "2027-01-11"}, end={"date": "2027-01-12"}), id="dia_inteiro"),
        pytest.param(lambda s: _evento(s, start={}, end={}), id="sem_horario"),
        pytest.param(lambda s: _evento(s, organizer={"email": "outra@group.calendar.google.invalid"}), id="fora"),
        pytest.param(lambda s: _evento(s, summary=f"(CANCELADO) {TITULO_SECRETO}"), id="titulo_cancelado"),
    ],
)
def test_cada_diferenca_do_google_sozinha_sai_1(ator, google_diz):
    s = _sol(ator, "g-a")
    out, codigo = _rodar(ator, _google({"g-a": google_diz(s)}))

    assert codigo == 1, out


# --- sincronização com erro ou pendente (a linha continua com o Event ID) ---


def test_linha_com_erro_de_sincronizacao_e_comparada_e_sai_1(ator):
    s = _sol(ator, "g-a", gcal_status="ERROR")
    out, codigo = _rodar(ator, _google({"g-a": _evento(s)}))

    assert codigo == 1, out
    assert _linha(out, "horario_igual") == f"horario_igual: 1 [s{s.id}]"
    assert _linha(out, "sincronizacao_com_erro") == f"sincronizacao_com_erro: 1 [s{s.id}]"


def test_linha_com_sincronizacao_pendente_e_comparada_e_sai_2(ator):
    s = _sol(ator, "g-a", gcal_status="PENDING")
    out, codigo = _rodar(ator, _google({"g-a": _evento(s)}))

    assert codigo == 2, out  # não conclusivo: a tarefa ainda pode mudar o Google
    assert _linha(out, "horario_igual") == f"horario_igual: 1 [s{s.id}]"
    assert _linha(out, "sincronizacao_pendente") == f"sincronizacao_pendente: 1 [s{s.id}]"


@pytest.mark.parametrize(
    ("estado", "motivo", "esperado"), [("ERROR", "sincronizacao_com_erro", 1), ("PENDING", "sincronizacao_pendente", 2)]
)
def test_erro_e_pendente_sem_event_id_entram_na_contagem(ator, estado, motivo, esperado):
    certo = _sol(ator, "g-certo")
    s = _sol(ator, None, gcal_status=estado)
    out, codigo = _rodar(ator, _google({"g-certo": _evento(certo)}))

    assert codigo == esperado, out
    assert _linha(out, motivo) == f"{motivo}: 1 [s{s.id}]"


# --- linha não aprovada que ainda tem Event ID ---


@pytest.mark.parametrize("status", ["pendente", "reprovado"])
@pytest.mark.parametrize("no_google", ["confirmed", "tentative"])
def test_nao_aprovada_viva_no_google_sai_1(ator, status, no_google):
    s = _sol(ator, "g-a", status=status)
    out, codigo = _rodar(ator, _google({"g-a": _evento(s, status=no_google)}))

    assert codigo == 1, out
    assert _linha(out, "vivo_no_google_sem_aprovacao") == f"vivo_no_google_sem_aprovacao: 1 [s{s.id}]"


@pytest.mark.parametrize("resposta", [None, {"status": "cancelled"}, _http(410)], ids=["404", "cancelled", "410"])
def test_nao_aprovada_fora_do_google_e_o_esperado(ator, resposta):
    s = _sol(ator, "g-a", status="reprovado")
    client = _google({"g-a": resposta})
    out, codigo = _rodar(ator, client)

    assert codigo == 0, out
    client.get.assert_called_once()
    assert _linha(out, "nao_aprovado_fora_do_google") == f"nao_aprovado_fora_do_google: 1 [s{s.id}]"


def test_nao_aprovada_que_nao_deu_para_ler_sai_2(ator):
    _sol(ator, "g-a", status="pendente")
    out, codigo = _rodar(ator, _google({"g-a": _http(403)}))

    assert codigo == 2, out


# --- marca "(CANCELADO)" ---


@pytest.mark.parametrize(
    "titulo",
    [
        f"(CANCELADO) {TITULO_SECRETO}",
        # Formas que o sistema já conta como marcadas (`titulo_ja_marcado`) e não remarca.
        f"CANCELADA - {TITULO_SECRETO}",
        f"{TITULO_SECRETO} (CANCELADO)",
    ],
    ids=["a_nossa", "a_mao_no_comeco", "a_mao_no_fim"],
)
def test_linha_marcada_com_titulo_marcado_sai_0(ator, titulo):
    s = _sol(ator, "g-a", cancelado_na_agenda=True)
    out, codigo = _rodar(ator, _google({"g-a": _evento(s, summary=titulo)}))

    assert codigo == 0, out
    assert _contagem(out, "marca_cancelado_diferente") == 0


@pytest.mark.parametrize(
    ("marcada", "titulo"),
    [(True, TITULO_SECRETO), (False, f"(CANCELADO) {TITULO_SECRETO}"), (False, f"{TITULO_SECRETO} (CANCELADA)")],
    ids=["sistema_cancelou_google_nao", "google_cancelou_sistema_nao", "cancelado_no_fim_do_titulo"],
)
def test_marca_diferente_sai_1(ator, marcada, titulo):
    s = _sol(ator, "g-a", cancelado_na_agenda=marcada)
    out, codigo = _rodar(ator, _google({"g-a": _evento(s, summary=titulo)}))

    assert codigo == 1, out
    assert _linha(out, "marca_cancelado_diferente") == f"marca_cancelado_diferente: 1 [s{s.id}]"


# --- agenda dona do evento ---


@pytest.mark.parametrize(
    "organizador",
    [
        {"email": AGENDA},
        {"email": AGENDA.upper()},
        {"email": "outro@example.invalid", "self": True},
        {},
        None,
    ],
    ids=["o_id_da_agenda", "maiusculas", "self", "sem_email", "sem_organizer"],
)
def test_organizador_da_propria_agenda_ou_nao_informado_nao_acusa(ator, organizador):
    s = _sol(ator, "g-a")
    out, codigo = _rodar(ator, _google({"g-a": _evento(s, organizer=organizador)}))

    assert codigo == 0, out
    assert _contagem(out, "fora_da_agenda") == 0


@pytest.mark.parametrize("self_", [False, None])
def test_evento_de_outro_organizador_e_fora_da_agenda(ator, self_):
    s = _sol(ator, "g-a")
    out, codigo = _rodar(ator, _google({"g-a": _evento(s, organizer={"email": EMAIL_SECRETO, "self": self_})}))

    assert codigo == 1, out
    assert _linha(out, "fora_da_agenda") == f"fora_da_agenda: 1 [s{s.id}]"
    assert EMAIL_SECRETO not in out


# --- horário ---


def test_tentative_conta_como_confirmado(ator):
    s = _sol(ator, "g-a")
    out, codigo = _rodar(ator, _google({"g-a": _evento(s, status="tentative")}))

    assert codigo == 0, out
    assert _linha(out, "horario_igual") == f"horario_igual: 1 [s{s.id}]"


def test_o_horario_e_comparado_ate_o_segundo(ator):
    """O Google devolve até o segundo; os microssegundos que o banco guarda não são diferença."""
    s = _sol(ator, "g-a", inicio=AGORA + timedelta(days=1, microseconds=654321))
    out, codigo = _rodar(ator, _google({"g-a": _evento(s)}))

    assert codigo == 0, out


# --- nada a conferir ---


@pytest.mark.parametrize("sem_id", [False, True], ids=["banco_vazio", "so_sem_event_id"])
def test_nada_lido_no_google_nao_e_tudo_igual(ator, sem_id):
    if sem_id:
        _sol(ator, None, gcal_status="NONE")
    client = _google({})
    out, codigo = _rodar(ator, client)

    assert codigo == 2, out
    assert out.startswith("conferir_agenda: conferidos=0 codigo=2")
    assert "não havia nada a conferir" in out
    client.get.assert_not_called()


def test_com_algo_lido_nao_diz_que_nao_havia_nada(ator):
    s = _sol(ator, "g-a")
    out, _ = _rodar(ator, _google({"g-a": _evento(s)}))

    assert "não havia nada a conferir" not in out


# --- erro, falha geral, gravação e privacidade ---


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
    out = io.StringIO()
    with override_settings(GCAL_OAUTH_CALENDAR_ID=agenda), pytest.raises(CommandError, match="GCAL_OAUTH") as e:
        call_command("conferir_agenda", "--operador", str(ator.operador.id), stdout=out)
    assert e.value.returncode == 2
    assert "conferir_agenda: conferidos=" not in out.getvalue(), "sem a linha, a conferência não rodou"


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
    padrao = r"conferir_agenda: s\d+ não lido \((HttpError 503|TimeoutError)\)"
    assert all(re.fullmatch(padrao, a) for a in avisos), avisos


def test_saida_grava_o_relatorio_em_json_inclusive_com_diferenca_e_erro(ator, cenario, tmp_path):
    s, google = cenario
    arquivo = tmp_path / "conferencia.json"
    out, codigo = _rodar(ator, _google(google), "--saida", str(arquivo))

    assert codigo == 2
    dados = json.loads(arquivo.read_text(encoding="utf-8"))
    assert dados["codigo_de_saida"] == 2
    assert dados["conferidos"] == 24
    for motivo, nomes in ESPERADO.items():
        assert dados["contagens"][motivo] == len(nomes), motivo
        assert dados["ids"][motivo] == _nomes(s, *nomes).split(), motivo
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

    assert _linha(out, "horario_igual") == f"horario_igual: 1 [s{a.id}]"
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
    """O mesmo Event ID em duas linhas é defeito mesmo que a outra seja do passado (como na cópia)."""
    a = _sol(ator, "g-a")
    _sol(ator, "g-a", inicio=MEIA_NOITE - timedelta(days=5), status="reprovado")
    certo = _sol(ator, "g-certo")
    client = _google({"g-a": _evento(a), "g-certo": _evento(certo)})
    out, codigo = _rodar(ator, client)

    assert codigo == 1, out
    assert _linha(out, "id_duplicado") == f"id_duplicado: 1 [s{a.id}]"
    assert [c.args[1] for c in client.get.call_args_list] == ["g-certo"]


def test_publicado_sem_event_id_so_conta_de_hoje_em_diante(ator):
    certo = _sol(ator, "g-certo")
    _sol(ator, None, inicio=MEIA_NOITE - timedelta(hours=3))  # terminou ontem
    dentro = _sol(ator, "", inicio=MEIA_NOITE)
    out, codigo = _rodar(ator, _google({"g-certo": _evento(certo)}))

    assert codigo == 1, out
    assert _linha(out, "publicado_sem_event_id") == f"publicado_sem_event_id: 1 [s{dentro.id}]"


# --- evento editado no sistema que ainda espera o reenvio ao Google (#2350) ---


def test_horario_diferente_com_atualizacao_pendente_so_informa_e_sai_0(ator):
    s = _sol(ator, "g-a", gcal_atualizacao_pendente_em=AGORA)
    out, codigo = _rodar(ator, _google({"g-a": _evento(s, start=_horario(s.inicio + timedelta(hours=1)))}))

    assert codigo == 0, out
    assert _linha(out, "atualizacao_pendente").startswith(f"atualizacao_pendente: 1 [s{s.id}]")
    assert "informativo" in _linha(out, "atualizacao_pendente")
    assert _contagem(out, "horario_diferente") == 0


def test_horario_igual_com_atualizacao_pendente_continua_igual(ator):
    s = _sol(ator, "g-a", gcal_atualizacao_pendente_em=AGORA)
    out, codigo = _rodar(ator, _google({"g-a": _evento(s)}))

    assert codigo == 0, out
    assert _linha(out, "horario_igual") == f"horario_igual: 1 [s{s.id}]"
    assert _contagem(out, "atualizacao_pendente") == 0


def test_sem_atualizacao_pendente_horario_diferente_continua_diferenca(ator):
    s = _sol(ator, "g-a")
    out, codigo = _rodar(ator, _google({"g-a": _evento(s, start=_horario(s.inicio + timedelta(hours=1)))}))

    assert codigo == 1, out
    assert _linha(out, "horario_diferente") == f"horario_diferente: 1 [s{s.id}]"
