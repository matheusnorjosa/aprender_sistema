"""
Editar evento que já está no Google Agenda (decisão do dono, 11/12/2026).

Quem já edita o evento hoje edita e salva. A edição não escreve no Google: o evento ganha a marca
"atualização pendente", e quem publica envia a mudança com o Atualizar no Google (resync) que já existe.

"No Google" = `gcal_status` PUBLISHED, ou ERROR com o id de lá.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false, reportUnknownLambdaType=false

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any
from unittest.mock import Mock
from uuid import uuid4
from zoneinfo import ZoneInfo

from django.utils import timezone
from rest_framework.test import APIClient

import pytest

from apps.core.models import AuditLog, GCalCopiaCursor, Participation, Solicitacao
from apps.core.services.gcal.payload import build_attendees_for_solicitacao
from apps.core.tests.factories import (
    GerenciaFactory,
    MunicipioFactory,
    ProjetoFactory,
    SolicitacaoFactory,
    TipoEventoFactory,
    UsuarioFactory,
    com_pacote_do_controle,
    com_papel,
    liberar_par,
)

pytestmark = pytest.mark.django_db

FORTALEZA = ZoneInfo("America/Fortaleza")


def _as(hora: int, minuto: int = 0, *, dias: int = 10) -> datetime:
    """`hora:minuto` de Fortaleza, daqui a `dias` dias."""
    dia = datetime.now(FORTALEZA).date() + timedelta(days=dias)
    return datetime(dia.year, dia.month, dia.day, hora, minuto, tzinfo=FORTALEZA)


def _pessoa(papel: str | None = None, gerencia: Any = None):
    uid = uuid4().hex[:8]
    pessoa = UsuarioFactory(username=f"edg_{uid}", cpf=str(uuid4().int % 10**11).zfill(11), email=f"edg_{uid}@test.com")
    if papel:
        com_papel(pessoa, papel, gerencia)
    return pessoa


@pytest.fixture
def mundo() -> dict[str, Any]:
    gerencia = GerenciaFactory()
    m: dict[str, Any] = {
        "gerencia": gerencia,
        "coord": _pessoa("COORDENADOR", gerencia),
        "formador": _pessoa("FORMADOR", gerencia),
        "outro_formador": _pessoa("FORMADOR", gerencia),
        "municipio": MunicipioFactory(nome="Municipio Editar Um", uf="CE"),
        "outro_municipio": MunicipioFactory(nome="Municipio Editar Dois", uf="CE"),
        "projeto": ProjetoFactory(nome="Projeto Editar Um", gerencia=gerencia),
        "projeto_super": ProjetoFactory(nome="Projeto Editar Super", gerencia=gerencia, super=True),
        "outro_projeto": ProjetoFactory(nome="Projeto Editar Dois", gerencia=gerencia),
        "tipo": TipoEventoFactory(nome="Reunião de alinhamento"),
        "outro_tipo": TipoEventoFactory(nome="Visita técnica"),
    }
    for municipio in ("municipio", "outro_municipio"):
        for projeto in ("projeto", "projeto_super", "outro_projeto"):
            liberar_par(m[municipio], m[projeto])
    return m


@pytest.fixture(autouse=True)
def fila(monkeypatch, settings) -> Mock:
    """A fila do Celery falsa: editar nunca pode enfileirar escrita no Google."""
    from apps.core.tasks import task_cancel_solicitacao_from_gcal, task_publish_solicitacao_to_gcal

    settings.GCAL_AUTH_MODE = "service_account"
    settings.GCAL_CLIENT = "google"
    fila = Mock()
    fila.publicar.return_value = Mock(id="task-publicar")
    fila.tirar.return_value = Mock(id="task-tirar")
    monkeypatch.setattr(task_publish_solicitacao_to_gcal, "delay", fila.publicar)
    monkeypatch.setattr(task_cancel_solicitacao_from_gcal, "delay", fila.tirar)
    return fila


def _evento(
    m: dict[str, Any],
    *,
    projeto: str = "projeto",
    gcal_status: str = "PUBLISHED",
    external_event_id: str | None = "evt-editar-1",
    inicio: datetime | None = None,
    fim: datetime | None = None,
) -> Solicitacao:
    sol = SolicitacaoFactory(
        usuario=m["coord"],
        coordenador=m["coord"],
        municipio=m["municipio"],
        projeto=m[projeto],
        tipo_evento=m["tipo"],
        inicio=inicio or _as(9),
        fim=fim or _as(12),
        status="aprovado",
        observacoes="original",
    )
    Participation.objects.create(solicitacao=sol, usuario=m["coord"], role="COORDENADOR")
    Participation.objects.create(solicitacao=sol, usuario=m["formador"], role="FORMADOR")
    Solicitacao.objects.filter(pk=sol.pk).update(gcal_status=gcal_status, external_event_id=external_event_id)
    sol.refresh_from_db()
    return sol


def _cliente(usuario: Any) -> APIClient:
    cliente = APIClient()
    cliente.force_authenticate(usuario)
    return cliente


def _editar(usuario: Any, sol: Solicitacao, dados: dict[str, Any]):
    return _cliente(usuario).patch(f"/api/solicitacoes/{sol.pk}/", dados, format="json")


def _formadores(sol: Solicitacao) -> set[int]:
    return set(Participation.objects.filter(solicitacao=sol, role="FORMADOR").values_list("usuario_id", flat=True))


# ============================================================================
# Guarda de raiz: o evento no Google não deixa de estar aprovado por uma edição
# (o sync APAGA do Google a linha não aprovada que tem o id).
# ============================================================================


class TestNaoSaiDeAprovado:
    @pytest.mark.parametrize("gcal_status", ["PUBLISHED", "ERROR"])
    @pytest.mark.parametrize("mudanca", ["horario", "formador"])
    def test_edicao_que_voltaria_para_aprovacao_e_recusada_e_nada_muda(self, mundo, gcal_status, mudanca):
        sol = _evento(mundo, projeto="projeto_super", gcal_status=gcal_status)
        dados: dict[str, Any] = {"observacoes": "novo"}
        if mudanca == "horario":
            dados["inicio"] = _as(10).isoformat()
        else:
            dados["extra_participants"] = {"formador_ids": [mundo["outro_formador"].pk]}

        r = _editar(mundo["coord"], sol, dados)

        assert r.status_code == 400, r.data
        (mensagem,) = r.json()["errors"]["non_field_errors"]
        assert "voltaria para aprovação" in mensagem
        assert "tire o evento só do Google" in mensagem
        sol.refresh_from_db()
        assert (sol.status, sol.inicio, sol.observacoes) == ("aprovado", _as(9), "original")
        assert sol.gcal_atualizacao_pendente_em is None
        assert _formadores(sol) == {mundo["formador"].pk}

    def test_quem_ja_estava_pendente_no_google_segue_editavel(self, mundo):
        """O envio falhou e uma edição antiga já tinha rebaixado a linha: não há aprovação a perder agora."""
        sol = _evento(mundo, projeto="projeto_super", gcal_status="ERROR")
        Solicitacao.objects.filter(pk=sol.pk).update(status="pendente")

        r = _editar(mundo["coord"], sol, {"observacoes": "novo"})

        assert r.status_code == 200, r.data
        # Marca gravada, mas só aparece quando dá para enviar: o reenvio recusa o que não está aprovado.
        assert (r.json()["status"], r.json()["atualizacao_pendente"]) == ("pendente", False)
        assert _ids(mundo["coord"], atualizacao_pendente="true") == set()
        sol.refresh_from_db()
        assert sol.gcal_atualizacao_pendente_em is not None

        Solicitacao.objects.filter(pk=sol.pk).update(status="aprovado")
        assert _ids(mundo["coord"], atualizacao_pendente="true") == {sol.pk}
        assert _cliente(mundo["coord"]).get(f"/api/solicitacoes/{sol.pk}/").json()["atualizacao_pendente"] is True

    def test_no_mesmo_evento_a_mudanca_que_nao_pede_aprovacao_salva(self, mundo, fila):
        sol = _evento(mundo, projeto="projeto_super")

        r = _editar(mundo["coord"], sol, {"observacoes": "novo"})

        assert r.status_code == 200, r.data
        corpo = r.json()
        assert (corpo["status"], corpo["gcal_status"], corpo["atualizacao_pendente"]) == ("aprovado", "PUBLISHED", True)
        fila.publicar.assert_not_called()


# ============================================================================
# Campos travados no evento que está no Google (comparados por VALOR)
# ============================================================================


def _mudanca_travada(m: dict[str, Any], qual: str) -> dict[str, Any]:
    return {
        "data": {"inicio": _as(9, dias=11).isoformat(), "fim": _as(12, dias=11).isoformat()},
        "so_o_fim": {"fim": _as(10, dias=11).isoformat()},
        "municipio": {"municipio": m["outro_municipio"].pk},
        "projeto": {"projeto": m["outro_projeto"].pk},
        "projeto_2": {"projeto_2": m["outro_projeto"].pk},
        "tipo_evento": {"tipo_evento": m["outro_tipo"].pk},
        "is_online": {"is_online": True},
    }[qual]


class TestCamposTravados:
    @pytest.mark.parametrize("gcal_status", ["PUBLISHED", "ERROR"])
    @pytest.mark.parametrize(
        "qual, campos",
        [
            ("data", {"inicio", "fim"}),
            ("so_o_fim", {"fim"}),
            ("municipio", {"municipio"}),
            ("projeto", {"projeto"}),
            ("projeto_2", {"projeto_2"}),
            ("tipo_evento", {"tipo_evento"}),
            ("is_online", {"is_online"}),
        ],
    )
    def test_recusa_no_campo_e_nada_muda(self, mundo, gcal_status, qual, campos):
        sol = _evento(mundo, gcal_status=gcal_status)
        antes = Solicitacao.objects.filter(pk=sol.pk).values().get()

        r = _editar(mundo["coord"], sol, {"observacoes": "novo", **_mudanca_travada(mundo, qual)})

        assert r.status_code == 400, r.data
        erros = r.json()["errors"]
        assert set(erros) == campos
        for campo in campos:
            assert "está no Google Agenda" in erros[campo][0]
            assert "tire o evento só do Google" in erros[campo][0]
        assert Solicitacao.objects.filter(pk=sol.pk).values().get() == antes

    def test_a_tela_manda_todos_os_campos_com_o_mesmo_valor(self, mundo):
        """A tela de edição reenvia tudo em todo salvamento: salvar sem mudar nada passa e não marca."""
        sol = _evento(mundo, projeto="projeto_super")

        r = _editar(
            mundo["coord"],
            sol,
            {
                "municipio": sol.municipio_id,
                "projeto": sol.projeto_id,
                "projeto_2": None,
                "projeto_3": None,
                "tipo_evento": sol.tipo_evento_id,
                "inicio": sol.inicio.isoformat(),
                "fim": sol.fim.isoformat(),
                "is_online": False,
                "observacoes": "original",
                "local": "",
                "coordenador": sol.coordenador_id,
                "coordenador_acompanha": False,
                "extra_participants": {"formador_ids": [mundo["formador"].pk], "coord_acompanha_ids": []},
            },
        )

        assert r.status_code == 200, r.data
        assert r.json()["atualizacao_pendente"] is False

    def test_a_data_que_vale_e_a_de_fortaleza(self, mundo):
        """22:30 em Fortaleza já é o dia seguinte em UTC: continua o mesmo dia do evento."""
        sol = _evento(mundo, inicio=_as(20), fim=_as(20, 45))

        r = _editar(mundo["coord"], sol, {"inicio": _as(22, 30).isoformat(), "fim": _as(23, 30).isoformat()})

        assert r.status_code == 200, r.data
        assert r.json()["atualizacao_pendente"] is True


# ============================================================================
# O que continua editável, e quando a marca liga
# ============================================================================


class TestOQueMudaEAMarca:
    @pytest.mark.parametrize("qual", ["horario", "formadores", "segmento", "encontro", "observacoes"])
    def test_mudanca_que_o_google_mostra_marca_atualizacao_pendente(self, mundo, fila, qual):
        sol = _evento(mundo)
        dados = {
            "horario": {"inicio": _as(14).isoformat(), "fim": _as(17).isoformat()},
            "formadores": {"extra_participants": {"formador_ids": [mundo["outro_formador"].pk]}},
            "segmento": {"segmento": "4º ano"},
            "encontro": {"encontro": "3"},
            "observacoes": {"observacoes": "levar o projetor"},
        }[qual]

        r = _editar(mundo["coord"], sol, dados)

        assert r.status_code == 200, r.data
        assert r.json()["atualizacao_pendente"] is True
        assert r.json()["gcal_status"] == "PUBLISHED"
        fila.publicar.assert_not_called()

    def test_mudanca_que_o_google_nao_mostra_salva_sem_marcar(self, mundo):
        sol = _evento(mundo)

        r = _editar(mundo["coord"], sol, {"local": "Escola Municipal, sala 5"})

        assert r.status_code == 200, r.data
        assert r.json()["atualizacao_pendente"] is False

    def test_a_marca_nao_sai_com_uma_edicao_posterior_que_o_google_nao_mostra(self, mundo):
        sol = _evento(mundo)
        assert _editar(mundo["coord"], sol, {"observacoes": "novo"}).status_code == 200

        r = _editar(mundo["coord"], sol, {"local": "Sala 2"})

        assert r.json()["atualizacao_pendente"] is True


class TestEventoPassado:
    def test_evento_no_google_que_ja_terminou_nao_se_edita(self, mundo):
        sol = _evento(mundo, inicio=_as(9, dias=-3), fim=_as(12, dias=-3))

        r = _editar(mundo["coord"], sol, {"observacoes": "novo"})

        assert r.status_code == 400, r.data
        assert "já terminou" in r.json()["errors"]["non_field_errors"][0]
        sol.refresh_from_db()
        assert sol.observacoes == "original"

    def test_a_edicao_nao_pode_levar_o_fim_para_o_passado(self, mundo, monkeypatch):
        """Em andamento (agora = 10h): terminar às 9h30 deixaria a atualização sem como ser enviada."""
        sol = _evento(mundo)
        agora = _as(10)
        monkeypatch.setattr(timezone, "now", lambda: agora)

        r = _editar(mundo["coord"], sol, {"fim": _as(9, 30).isoformat()})

        assert r.status_code == 400, r.data
        assert "já teria terminado" in r.json()["errors"]["fim"][0]


class TestErroSemIdSegueComoAntes:
    def test_salva_inclusive_a_data_e_o_municipio_sem_marcar(self, mundo, fila):
        """A publicação que falhou sem criar o evento: nada a atualizar, e a edição nunca cria."""
        sol = _evento(mundo, gcal_status="ERROR", external_event_id=None)

        r = _editar(
            mundo["coord"],
            sol,
            {
                "municipio": mundo["outro_municipio"].pk,
                "inicio": _as(9, dias=11).isoformat(),
                "fim": _as(12, dias=11).isoformat(),
            },
        )

        assert r.status_code == 200, r.data
        assert (r.json()["gcal_status"], r.json()["atualizacao_pendente"]) == ("ERROR", False)
        fila.publicar.assert_not_called()


# ============================================================================
# A vida da marca: publicar, editar, reenviar que falha, reenviar que dá certo, tirar do Google
# ============================================================================


class _GoogleFalso:
    def __init__(self) -> None:
        self.eventos: dict[str, dict[str, Any]] = {}
        self.falha = False

    def get(self, calendar_id, event_id):  # noqa: ARG002
        return self.eventos.get(event_id)

    def insert(self, calendar_id, event_id, payload):  # noqa: ARG002
        self.eventos[event_id] = {**payload, "id": event_id}
        return self.eventos[event_id]

    def update(self, calendar_id, event_id, payload):  # noqa: ARG002
        if self.falha:
            raise RuntimeError("HttpError 500: backendError")
        return self.insert(calendar_id, event_id, payload)

    def delete(self, calendar_id, event_id):  # noqa: ARG002
        self.eventos.pop(event_id, None)


@pytest.fixture
def google(monkeypatch) -> _GoogleFalso:
    from apps.core.services import gcal_client_factory
    from apps.core.services.gcal import sync as sync_mod

    falso = _GoogleFalso()
    monkeypatch.setattr(gcal_client_factory, "get_gcal_client_and_calendar_id", lambda: (falso, "primary"))
    monkeypatch.setattr(sync_mod, "_retry_with_circuit_breaker", lambda f, **_: f())
    return falso


@pytest.fixture
def controle():
    pessoa = _pessoa()
    com_pacote_do_controle(pessoa)
    return pessoa


def _acao(quem: Any, sol: Solicitacao, acao: str, fila: Mock) -> None:
    """Chama a ação do Google pela API e roda a tarefa que ela enfileirou, como o worker faria."""
    from apps.core.tasks import task_cancel_solicitacao_from_gcal, task_publish_solicitacao_to_gcal

    tarefa, delay = (
        (task_cancel_solicitacao_from_gcal, fila.tirar)
        if acao == "cancel-gcal"
        else (task_publish_solicitacao_to_gcal, fila.publicar)
    )
    r = _cliente(quem).post(f"/api/solicitacoes/{sol.pk}/{acao}/", {}, format="json")
    assert r.status_code == 202, r.data
    chamada = delay.call_args
    tarefa(*chamada.args, **chamada.kwargs)
    sol.refresh_from_db()


class TestVidaDaMarca:
    def test_publicado_editado_reenvio_que_falha_e_reenvio_que_da_certo(self, mundo, google, controle, fila):
        sol = _evento(mundo, gcal_status="NONE", external_event_id=None)

        # 1) Recém-publicado: sem marca.
        _acao(controle, sol, "publish", fila)
        assert (sol.gcal_status, sol.gcal_atualizacao_pendente_em) == ("PUBLISHED", None)

        # 2) Editado: marca, e o Google segue com o conteúdo antigo.
        assert _editar(mundo["coord"], sol, {"observacoes": "levar o projetor"}).status_code == 200
        sol.refresh_from_db()
        assert sol.gcal_atualizacao_pendente_em is not None
        assert "projetor" not in google.eventos[sol.external_event_id]["description"]

        # 3) Reenvio que falha: a marca fica, e a linha vai para ERROR.
        google.falha = True
        _acao(controle, sol, "resync-gcal", fila)
        assert sol.gcal_status == "ERROR"
        assert sol.gcal_atualizacao_pendente_em is not None

        # 4) Reenvio que dá certo: o Google recebe a mudança e a marca sai.
        google.falha = False
        _acao(controle, sol, "resync-gcal", fila)
        assert (sol.gcal_status, sol.gcal_atualizacao_pendente_em) == ("PUBLISHED", None)
        assert "projetor" in google.eventos[sol.external_event_id]["description"]

    def test_tirar_do_google_apaga_a_marca(self, mundo, google, controle, fila):
        sol = _evento(mundo, gcal_status="NONE", external_event_id=None)
        _acao(controle, sol, "publish", fila)
        assert _editar(mundo["coord"], sol, {"observacoes": "novo"}).status_code == 200

        _acao(controle, sol, "cancel-gcal", fila)

        assert (sol.gcal_status, sol.gcal_atualizacao_pendente_em) == ("NONE", None)


# ============================================================================
# Apagado direto no Google com edição por enviar: o envio não o traz de volta
# ============================================================================


def _publicado(m: dict[str, Any], quem: Any, fila: Mock) -> Solicitacao:
    sol = _evento(m, gcal_status="NONE", external_event_id=None)
    _acao(quem, sol, "publish", fila)
    return sol


def _apagar_no_google(google: _GoogleFalso, sol: Solicitacao) -> dict[str, Any]:
    """O delete do Google é soft-delete: o GET segue achando o evento, com status cancelled."""
    lapide = {"id": sol.external_event_id, "status": "cancelled"}
    google.eventos[sol.external_event_id] = dict(lapide)
    return lapide


class TestApagadoDiretoNoGoogle:
    def test_atualizar_recusa_e_tirar_e_publicar_de_novo_traz_de_volta(
        self, mundo, google, controle, fila, monkeypatch
    ):
        sol = _publicado(mundo, controle, fila)
        eid = sol.external_event_id
        assert _editar(mundo["coord"], sol, {"observacoes": "levar o projetor"}).status_code == 200
        lapide = _apagar_no_google(google, sol)

        _acao(controle, sol, "resync-gcal", fila)

        assert google.eventos[eid] == lapide
        assert (sol.gcal_status, sol.external_event_id) == ("ERROR", eid)
        assert sol.gcal_atualizacao_pendente_em is not None
        erro = str(sol.gcal_last_error)
        assert "apagado direto no Google Agenda" in erro
        assert "Tirar só do Google" in erro
        assert "Remover do Google Agenda" in erro

        # A saída que a mensagem ensina. O Google responde 410 no delete do que já foi apagado.
        ja_apagado = RuntimeError("Gone")
        ja_apagado.resp = Mock(status=410)
        monkeypatch.setattr(google, "delete", Mock(side_effect=ja_apagado))
        _acao(controle, sol, "cancel-gcal", fila)
        assert (sol.gcal_status, sol.external_event_id, sol.gcal_atualizacao_pendente_em) == ("NONE", None, None)

        _acao(controle, sol, "publish", fila)

        assert (sol.gcal_status, sol.external_event_id) == ("PUBLISHED", eid)
        assert google.eventos[eid].get("status") != "cancelled"
        assert "projetor" in google.eventos[eid]["description"]

    def test_sem_saber_se_foi_apagado_nao_escreve(self, mundo, google, controle, fila, monkeypatch):
        """O GET falha: seguir daria no insert, que no Google volta 409 e vira PATCH do evento apagado."""
        sol = _publicado(mundo, controle, fila)
        assert _editar(mundo["coord"], sol, {"observacoes": "novo"}).status_code == 200
        lapide = _apagar_no_google(google, sol)
        monkeypatch.setattr(google, "get", Mock(side_effect=RuntimeError("HttpError 500: backendError")))

        _acao(controle, sol, "resync-gcal", fila)

        assert google.eventos[sol.external_event_id] == lapide
        assert sol.gcal_status == "ERROR"
        assert sol.gcal_atualizacao_pendente_em is not None

    def test_sem_atualizacao_pendente_o_atualizar_segue_como_antes(self, mundo, google, controle, fila):
        sol = _publicado(mundo, controle, fila)
        _apagar_no_google(google, sol)

        _acao(controle, sol, "resync-gcal", fila)

        assert sol.gcal_status == "PUBLISHED"
        assert google.eventos[sol.external_event_id].get("status") != "cancelled"


# ============================================================================
# API: o campo, o filtro e as duas telas de quem publica
# ============================================================================


def _ids(usuario: Any, **params: str) -> set[int]:
    r = _cliente(usuario).get("/api/solicitacoes/", params)
    assert r.status_code == 200, r.data
    return {linha["id"] for linha in r.json()["results"]}


class TestListaDePendentes:
    def test_filtro_traz_so_o_que_ainda_da_para_enviar(self, mundo, controle):
        pendente = _evento(mundo, external_event_id="evt-a")
        em_dia = _evento(mundo, external_event_id="evt-b", inicio=_as(9, dias=12), fim=_as(12, dias=12))
        passado = _evento(mundo, external_event_id="evt-c", inicio=_as(9, dias=-3), fim=_as(12, dias=-3))
        cancelado = _evento(mundo, external_event_id="evt-d", inicio=_as(9, dias=13), fim=_as(12, dias=13))
        Solicitacao.objects.filter(pk__in=[pendente.pk, passado.pk, cancelado.pk]).update(
            gcal_atualizacao_pendente_em=timezone.now()
        )
        Solicitacao.objects.filter(pk=cancelado.pk).update(cancelado_na_agenda=True)

        assert _ids(controle, atualizacao_pendente="true") == {pendente.pk}
        assert _ids(controle) >= {pendente.pk, em_dia.pk, passado.pk, cancelado.pk}
        lista = _cliente(controle).get("/api/solicitacoes/").json()["results"]
        assert {linha["id"] for linha in lista if linha["atualizacao_pendente"]} == {pendente.pk}
        assert _cliente(controle).get(f"/api/solicitacoes/{em_dia.pk}/").json()["atualizacao_pendente"] is False

    def test_o_campo_e_so_leitura(self, mundo):
        sol = _evento(mundo, gcal_status="NONE", external_event_id=None)

        r = _editar(mundo["coord"], sol, {"atualizacao_pendente": True, "local": "x"})

        assert r.status_code == 200, r.data
        assert r.json()["atualizacao_pendente"] is False


class TestTelasDeQuemPublica:
    """Os parâmetros que as duas telas mandam hoje já trazem o publicado futuro."""

    def test_pre_agenda_do_controle(self, mundo, controle):
        sol = _evento(mundo)

        params = {"status": "approved", "flow": "NAO_SUPER", "ordering": "proximidade", "page_size": "100"}

        assert sol.pk in _ids(controle, **params)

    def test_publicar_na_agenda_do_apoio(self, mundo):
        sol = _evento(mundo)
        apoio = _pessoa("APOIO", mundo["gerencia"])
        params = {
            "status": "aprovado",
            "publishable": "true",
            "date_from": datetime.now(FORTALEZA).date().isoformat(),
            "ordering": "inicio",
        }

        assert sol.pk in _ids(apoio, **params)
        assert _editar(mundo["coord"], sol, {"observacoes": "novo"}).status_code == 200
        assert _ids(apoio, **params, atualizacao_pendente="true") == {sol.pk}


# ============================================================================
# Convidados da planilha (papel CONVIDADO) seguem no convite; quem sai do evento sai também dele
# ============================================================================


def _convidar(sol: Solicitacao, pessoa: Any) -> None:
    Participation.objects.create(solicitacao=sol, usuario=pessoa, role="CONVIDADO")


def _convite(sol: Solicitacao) -> list[str]:
    sol.refresh_from_db()
    return [str(a["email"]) for a in build_attendees_for_solicitacao(sol)]


class TestConvidadosDaPlanilha:
    def test_convidado_a_mais_vai_no_convite_sem_repetir_e_sem_email_de_reserva(self, mundo):
        sol = _evento(mundo)
        coordenador_convidado = _pessoa("COORDENADOR", mundo["gerencia"])
        sem_email = _pessoa()
        sem_email.email = f"{sem_email.cpf}@placeholder.local"
        sem_email.save(update_fields=["email"])
        for pessoa in (coordenador_convidado, sem_email, mundo["formador"]):
            _convidar(sol, pessoa)

        assert _convite(sol) == sorted([mundo["coord"].email, mundo["formador"].email, coordenador_convidado.email])

    def test_convidado_com_conta_inativa_nao_vai_e_o_so_de_email_vai(self, mundo):
        sol = _evento(mundo)
        inativo = _pessoa()
        inativo.is_active = False
        inativo.save(update_fields=["is_active"])
        _convidar(sol, inativo)
        Participation.objects.create(solicitacao=sol, guest_email="externo@test.com", role="CONVIDADO")

        assert _convite(sol) == sorted([mundo["coord"].email, mundo["formador"].email, "externo@test.com"])

    @pytest.mark.parametrize("quem_sai", ["formador", "coordenador_extra", "responsavel"])
    def test_quem_sai_do_evento_nao_continua_convidado(self, mundo, quem_sai):
        sol = _evento(mundo)
        extra = _pessoa("COORDENADOR", mundo["gerencia"])
        novo_responsavel = _pessoa("COORDENADOR", mundo["gerencia"])
        so_convidado = _pessoa()
        Participation.objects.create(solicitacao=sol, usuario=extra, role="COORD_ACOMPANHA")
        todos = (mundo["formador"], extra, mundo["coord"], so_convidado)
        for pessoa in todos:
            _convidar(sol, pessoa)
        saiu, dados = {
            "formador": (mundo["formador"], {"extra_participants": {"formador_ids": [mundo["outro_formador"].pk]}}),
            "coordenador_extra": (extra, {"extra_participants": {"coord_acompanha_ids": []}}),
            "responsavel": (mundo["coord"], {"coordenador": novo_responsavel.pk}),
        }[quem_sai]

        r = _editar(mundo["coord"], sol, dados)

        assert r.status_code == 200, r.data
        assert r.json()["atualizacao_pendente"] is True
        assert saiu.email not in _convite(sol)
        convidados = Participation.objects.filter(solicitacao=sol, role="CONVIDADO")
        assert set(convidados.values_list("usuario_id", flat=True)) == {p.pk for p in todos if p != saiu}
        registro = AuditLog.objects.get(action="UPDATE", details__solicitacao_id=sol.pk)
        assert registro.details["changed_fields"]["convidados_removidos"] == {"old": [saiu.pk], "new": []}

    def test_quem_troca_de_papel_e_fica_no_evento_continua_com_a_linha(self, mundo):
        sol = _evento(mundo)
        Participation.objects.create(solicitacao=sol, usuario=mundo["coord"], role="FORMADOR")
        _convidar(sol, mundo["coord"])

        r = _editar(mundo["coord"], sol, {"extra_participants": {"formador_ids": [mundo["formador"].pk]}})

        assert r.status_code == 200, r.data
        assert Participation.objects.filter(solicitacao=sol, usuario=mundo["coord"], role="CONVIDADO").exists()

    def test_quem_so_cadastrou_segue_fora_pela_linha_de_coordenador(self, mundo):
        sol = _evento(mundo)
        cadastrou = _pessoa()
        Solicitacao.objects.filter(pk=sol.pk).update(usuario=cadastrou)
        Participation.objects.create(solicitacao=sol, usuario=cadastrou, role="COORDENADOR")

        assert cadastrou.email not in _convite(sol)


# ============================================================================
# Cópia Google → Sistema não passa por cima da edição que ainda não foi enviada
# ============================================================================


class TestCopiaNaoSobrescreve:
    def test_horario_novo_no_google_pula_com_motivo_proprio(self, mundo):
        from apps.core.services.gcal import copia

        sol = _evento(mundo)
        sol.gcal_atualizacao_pendente_em = timezone.now()
        evento = {
            "id": sol.external_event_id,
            "start": {"dateTime": _as(15).isoformat()},
            "end": {"dateTime": _as(16).isoformat()},
        }

        decisao = copia.decidir(evento, [sol], timezone.now())

        assert decisao.motivo == copia.ATUALIZACAO_PENDENTE == "atualizacao_pendente"

    def test_cancelamento_feito_no_google_vale_e_a_marca_sai(self, mundo, settings):
        """Pular o cancelamento o perderia para sempre: o syncToken não o devolve de novo."""
        from apps.core.services.gcal import copia

        settings.GCAL_OAUTH_CALENDAR_ID = "agenda@example.invalid"
        sol = _evento(mundo)
        Solicitacao.objects.filter(pk=sol.pk).update(gcal_atualizacao_pendente_em=timezone.now())
        cursor = GCalCopiaCursor.objects.create(
            calendar_id="agenda@example.invalid", ativo=True, modo="copiar", operador=mundo["coord"]
        )
        google = Mock()
        google.list_changes.return_value = ([{"id": sol.external_event_id, "status": "cancelled"}], "token-novo")

        resultado = copia.sincronizar(cursor, google, escrever=True)

        assert resultado.status == "OK", resultado.erro
        sol.refresh_from_db()
        assert (sol.status, sol.gcal_status, sol.external_event_id) == ("reprovado", "NONE", None)
        assert sol.gcal_atualizacao_pendente_em is None

    def test_o_ajuste_da_descricao_enfileirado_antes_tambem_pula(self, mundo, settings):
        """O PATCH da descrição regravaria o hash como se o Google já tivesse a edição inteira."""
        from apps.core.services.gcal.copia import atualizar_descricao_no_google

        settings.GCAL_OAUTH_CALENDAR_ID = "agenda@example.invalid"
        sol = _evento(mundo)
        Solicitacao.objects.filter(pk=sol.pk).update(gcal_atualizacao_pendente_em=timezone.now())
        google = Mock()

        assert atualizar_descricao_no_google(sol.pk, mundo["coord"].pk, client=google) == "pulado"
        google.patch_descricao.assert_not_called()
