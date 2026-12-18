"""
Evento sem projeto (17/12/2026) que já está no Google e é editado (11/12/2026): as duas frentes juntas.

Google sempre simulado. A fila do Celery é falsa e a tarefa roda no teste, como o worker faria.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false, reportUnknownLambdaType=false

from __future__ import annotations

import io
from datetime import datetime, timedelta
from datetime import timezone as dt_timezone
from typing import Any
from unittest.mock import Mock, patch
from zoneinfo import ZoneInfo

from django.core.cache import cache
from django.core.management import call_command
from django.core.management.base import CommandError
from django.utils.dateparse import parse_datetime
from rest_framework.test import APIClient

import pytest

from apps.core.models import FuncaoSetor, GCalCopiaCursor, PermissaoFuncional, Solicitacao
from apps.core.services.rbac_permissions import bump_functional_permissions_cache_version
from apps.core.tests.factories import (
    GerenciaFactory,
    MunicipioFactory,
    ProjetoFactory,
    TipoEventoFactory,
    UsuarioFactory,
    com_pacote_do_controle,
    com_pacote_do_dat,
    com_papel,
    quem_cria_sem_projeto,
)

pytestmark = pytest.mark.django_db

URL = "/api/solicitacoes/"
FORTALEZA = ZoneInfo("America/Fortaleza")
TITULO = "SOBRAL - CE - Visita comercial [SETOR DA VISITA]"


def _as(hora: int, *, dias: int = 10) -> datetime:
    """`hora`h de Fortaleza, daqui a `dias` dias."""
    dia = datetime.now(FORTALEZA).date() + timedelta(days=dias)
    return datetime(dia.year, dia.month, dia.day, hora, tzinfo=FORTALEZA)


def _utc(instante: datetime) -> str:
    """Como a tela manda (`dayjs().utc().format()`)."""
    return instante.astimezone(dt_timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


class _Google:
    """Cliente Google falso: guarda o que foi escrito e o corpo de cada escrita."""

    def __init__(self) -> None:
        self.eventos: dict[str, dict[str, Any]] = {}
        self.escritas: list[tuple[str, dict[str, Any]]] = []
        self.falha = False

    def calendar_accessible(self, *_args, **_kw):
        return True

    def get(self, calendar_id, event_id):  # noqa: ARG002
        return self.eventos.get(event_id)

    def insert(self, calendar_id, event_id, payload):  # noqa: ARG002
        self.escritas.append(("insert", payload))
        self.eventos[event_id] = {**payload, "id": event_id}
        return self.eventos[event_id]

    def update(self, calendar_id, event_id, payload):  # noqa: ARG002
        if self.falha:
            raise RuntimeError("HttpError 500: backendError")
        self.escritas.append(("update", payload))
        self.eventos[event_id] = {**payload, "id": event_id}
        return self.eventos[event_id]

    def delete(self, calendar_id, event_id):  # noqa: ARG002
        self.eventos.pop(event_id, None)


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture(autouse=True)
def _sem_throttle():
    with (
        patch("rest_framework.throttling.AnonRateThrottle.allow_request", return_value=True),
        patch("rest_framework.throttling.UserRateThrottle.allow_request", return_value=True),
    ):
        yield


@pytest.fixture(autouse=True)
def fila(monkeypatch, settings) -> Mock:
    from apps.core.tasks import task_cancel_solicitacao_from_gcal, task_publish_solicitacao_to_gcal

    settings.GCAL_AUTH_MODE = "service_account"
    settings.GCAL_CLIENT = "google"
    fila = Mock()
    fila.publicar.return_value = Mock(id="task-publicar")
    fila.tirar.return_value = Mock(id="task-tirar")
    monkeypatch.setattr(task_publish_solicitacao_to_gcal, "delay", fila.publicar)
    monkeypatch.setattr(task_cancel_solicitacao_from_gcal, "delay", fila.tirar)
    return fila


@pytest.fixture(autouse=True)
def google(monkeypatch) -> _Google:
    from apps.core.services import gcal_client_factory
    from apps.core.services.gcal import sync as sync_mod

    falso = _Google()
    monkeypatch.setattr(gcal_client_factory, "get_gcal_client_and_calendar_id", lambda: (falso, "primary"))
    monkeypatch.setattr(sync_mod, "_retry_with_circuit_breaker", lambda f, **_: f())
    return falso


@pytest.fixture
def mundo() -> dict[str, Any]:
    a, b = GerenciaFactory(nome_setor="Setor da Visita"), GerenciaFactory(nome_setor="Setor de Fora")
    m: dict[str, Any] = {
        "a": a,
        "b": b,
        "visita": TipoEventoFactory(nome="Visita comercial", exige_projeto=False),
        "reuniao": TipoEventoFactory(nome="Reunião interna", exige_projeto=False),
        "com_projeto": TipoEventoFactory(nome="Alinhamento com projeto"),
        "projeto": ProjetoFactory(nome="Projeto Um", gerencia=a),
        "municipio": MunicipioFactory(nome="Sobral", uf="CE"),
        "outro_municipio": MunicipioFactory(nome="Crato", uf="CE"),
    }
    p = {"criadora": quem_cria_sem_projeto(a, "EQUIPE", first_name="Ana", last_name="Criadora")}
    p["colega"] = quem_cria_sem_projeto(a, "EQUIPE", first_name="Beto", last_name="Colega")
    for nome, papel, gerencia in (
        ("apoio_a", "APOIO", a),
        ("apoio_b", "APOIO", b),
        ("coordenador_a", "COORDENADOR", a),
        ("gerente_a", "GERENTE", a),
        ("gerente_b", "GERENTE", b),
    ):
        p[nome] = UsuarioFactory()
        com_papel(p[nome], papel, gerencia)
    p["controle"] = UsuarioFactory()
    com_pacote_do_controle(p["controle"])
    p["dat"] = UsuarioFactory()
    com_pacote_do_dat(p["dat"])
    p["superusuario"] = UsuarioFactory(superuser=True)
    p["sem_vinculo"] = UsuarioFactory()
    m["p"] = p
    return m


def _cliente(usuario: Any) -> APIClient:
    cliente = APIClient()
    cliente.force_authenticate(usuario)
    return cliente


def _acao(quem: Any, pk: int, acao: str, fila: Mock) -> None:
    """Chama a ação do Google pela API e roda a tarefa que ela enfileirou."""
    from apps.core.tasks import task_cancel_solicitacao_from_gcal, task_publish_solicitacao_to_gcal

    tarefa, delay = (
        (task_cancel_solicitacao_from_gcal, fila.tirar)
        if acao == "cancel-gcal"
        else (task_publish_solicitacao_to_gcal, fila.publicar)
    )
    r = _cliente(quem).post(f"{URL}{pk}/{acao}/", {}, format="json")
    assert r.status_code == 202, r.data
    chamada = delay.call_args
    tarefa(*chamada.args, **chamada.kwargs)


def _criar(m: dict[str, Any]) -> Solicitacao:
    r = _cliente(m["p"]["criadora"]).post(
        URL,
        {
            "tipo_evento": m["visita"].pk,
            "municipio": m["municipio"].pk,
            "inicio": _utc(_as(9)),
            "fim": _utc(_as(12)),
            "observacoes": "original",
        },
        format="json",
    )
    assert r.status_code == 201, r.data
    sol = Solicitacao.objects.get(pk=r.json()["id"])
    assert (sol.status, sol.projeto_id, sol.gerencia_id) == ("aprovado", None, m["a"].pk)
    return sol


@pytest.fixture
def publicado(mundo, fila) -> Solicitacao:
    """Criado pela API e publicado pela própria criadora."""
    sol = _criar(mundo)
    _acao(mundo["p"]["criadora"], sol.pk, "publish", fila)
    sol.refresh_from_db()
    assert (sol.gcal_status, sol.gcal_atualizacao_pendente_em) == ("PUBLISHED", None)
    return sol


def _payload_da_tela(m: dict[str, Any], **mudancas: Any) -> dict[str, Any]:
    """O que a Edição manda no evento sem projeto (`payloadSemProjeto`): todos os campos, em todo salvar."""
    base = {
        "municipio": m["municipio"].pk,
        "tipo_evento": m["visita"].pk,
        "inicio": _utc(_as(9)),
        "fim": _utc(_as(12)),
        "segmento": None,
        "observacoes": "original",
        "is_online": False,
    }
    return {**base, **mudancas}


def _editar(quem: Any, sol: Solicitacao, dados: dict[str, Any]):
    return _cliente(quem).patch(f"{URL}{sol.pk}/", dados, format="json")


def _ids(quem: Any, **params: str) -> set[int]:
    r = _cliente(quem).get(URL, params)
    assert r.status_code == 200, r.data
    return {linha["id"] for linha in r.json()["results"]}


def _foto(sol: Solicitacao) -> dict[str, Any]:
    return Solicitacao.objects.filter(pk=sol.pk).values().get()


class TestCicloDaCriadora:
    def test_publica_edita_e_envia_a_atualizacao(self, mundo, publicado, google, fila):
        criadora, eid = mundo["p"]["criadora"], publicado.external_event_id
        assert google.eventos[eid]["summary"] == TITULO
        detalhe = _cliente(criadora).get(f"{URL}{publicado.pk}/").json()
        # A tela decide o texto ("atualize em Publicar na agenda") por estes três.
        assert (detalhe["sem_projeto"], detalhe["pode_tirar_do_google"], detalhe["atualizacao_pendente"]) == (
            True,
            True,
            False,
        )
        escritas, envios = len(google.escritas), fila.publicar.call_count

        r = _editar(criadora, publicado, _payload_da_tela(mundo, inicio=_utc(_as(10)), observacoes="levar o material"))

        assert r.status_code == 200, r.data
        assert (r.json()["status"], r.json()["atualizacao_pendente"]) == ("aprovado", True)
        assert (len(google.escritas), fila.publicar.call_count, fila.tirar.call_count) == (escritas, envios, 0)
        assert _ids(criadora, publishable="true", atualizacao_pendente="true", status="aprovado") == {publicado.pk}

        _acao(criadora, publicado.pk, "resync-gcal", fila)

        operacao, corpo = google.escritas[-1]
        assert operacao == "update"
        assert corpo["summary"] == TITULO and "EF -" not in corpo["summary"]
        assert parse_datetime(corpo["start"]["dateTime"]) == _as(10)
        assert "levar o material" in corpo["description"]
        assert "Setor: Setor da Visita" in corpo["description"]
        assert "Criado por Ana Criadora em " in corpo["description"]
        assert "Projeto" not in corpo["description"]
        publicado.refresh_from_db()
        assert (publicado.gcal_status, publicado.gcal_atualizacao_pendente_em) == ("PUBLISHED", None)
        assert publicado.external_event_id == eid and list(google.eventos) == [eid]

    def test_o_que_o_google_nao_mostra_nao_marca(self, mundo, publicado):
        """Segmento não entra no título nem na descrição do evento sem projeto."""
        criadora = mundo["p"]["criadora"]

        mesmos = _editar(criadora, publicado, _payload_da_tela(mundo))
        segmento = _editar(criadora, publicado, _payload_da_tela(mundo, segmento="Fundamental I"))

        assert (mesmos.status_code, segmento.status_code) == (200, 200), (mesmos.data, segmento.data)
        publicado.refresh_from_db()
        assert publicado.segmento == "Fundamental I"
        assert publicado.gcal_atualizacao_pendente_em is None

    def test_reenvio_que_falha_guarda_a_pendencia_e_a_trava(self, mundo, publicado, google, fila):
        criadora = mundo["p"]["criadora"]
        assert _editar(criadora, publicado, {"observacoes": "novo"}).status_code == 200
        google.falha = True

        _acao(criadora, publicado.pk, "resync-gcal", fila)

        publicado.refresh_from_db()
        assert publicado.gcal_status == "ERROR" and publicado.gcal_atualizacao_pendente_em is not None
        assert _ids(criadora, publishable="true", atualizacao_pendente="true") == {publicado.pk}
        travado = _editar(criadora, publicado, {"municipio": mundo["outro_municipio"].pk})
        assert travado.status_code == 400 and "municipio" in travado.json()["errors"], travado.data

        google.falha = False
        _acao(criadora, publicado.pk, "resync-gcal", fila)

        publicado.refresh_from_db()
        assert (publicado.gcal_status, publicado.gcal_atualizacao_pendente_em) == ("PUBLISHED", None)

    def test_tira_do_google_muda_o_campo_travado_e_publica_de_novo(self, mundo, publicado, google, fila):
        criadora = mundo["p"]["criadora"]
        _acao(criadora, publicado.pk, "cancel-gcal", fila)

        r = _editar(criadora, publicado, {"municipio": mundo["outro_municipio"].pk, "tipo_evento": mundo["reuniao"].pk})
        assert r.status_code == 200, r.data
        assert r.json()["atualizacao_pendente"] is False
        _acao(criadora, publicado.pk, "publish", fila)

        publicado.refresh_from_db()
        assert (
            google.eventos[publicado.external_event_id]["summary"] == "CRATO - CE - Reunião interna [SETOR DA VISITA]"
        )

    def test_meus_eventos_deixa_editar_o_publicado(self, mundo, publicado):
        linhas = _cliente(mundo["p"]["criadora"]).get("/api/me/events/").json()["results"]

        (linha,) = [x for x in linhas if x["id"] == publicado.pk]
        assert linha["sem_projeto"] is True and linha["gcal_status"] == "PUBLISHED"
        assert linha["acoes"]["pode_editar"] is True
        assert linha["acoes"]["pode_tirar_do_google"] is True
        assert linha["acoes"]["pode_publicar"] is False
        assert linha["acoes"]["external_event_id"] == publicado.external_event_id

    def test_sem_a_capacidade_ainda_edita_e_quem_envia_passa_a_ser_o_controle(self, mundo, publicado, google, fila):
        criadora, controle = mundo["p"]["criadora"], mundo["p"]["controle"]
        funcao = FuncaoSetor.objects.get(gerencia=mundo["a"], papel_base="EQUIPE", padrao=True)
        funcao.capacidades.remove(PermissaoFuncional.objects.get(codename="create_solicitation_without_project"))
        bump_functional_permissions_cache_version()

        assert _editar(criadora, publicado, {"observacoes": "novo"}).status_code == 200
        assert _cliente(criadora).post(f"{URL}{publicado.pk}/resync-gcal/", {}, format="json").status_code in (403, 404)

        _acao(controle, publicado.pk, "resync-gcal", fila)

        assert "novo" in google.eventos[publicado.external_event_id]["description"]


# Campo travado no publicado: o que se manda, e o campo em que o erro tem que sair.
TRAVADOS = {
    "data": (lambda m: {"inicio": _utc(_as(9, dias=11)), "fim": _utc(_as(12, dias=11))}, {"inicio", "fim"}),
    "municipio": (lambda m: {"municipio": m["outro_municipio"].pk}, {"municipio"}),
    "tipo_sem_projeto": (lambda m: {"tipo_evento": m["reuniao"].pk}, {"tipo_evento"}),
    "tipo_com_projeto": (lambda m: {"tipo_evento": m["com_projeto"].pk}, {"tipo_evento"}),
    "online": (lambda m: {"is_online": True}, {"is_online"}),
    "projeto": (lambda m: {"projeto": m["projeto"].pk}, {"projeto"}),
}


class TestTravasNoPublicado:
    @pytest.mark.parametrize("qual", list(TRAVADOS))
    def test_recusa_no_campo_e_nada_muda(self, mundo, publicado, qual):
        monta, campos = TRAVADOS[qual]
        antes = _foto(publicado)

        r = _editar(mundo["p"]["criadora"], publicado, monta(mundo))

        assert r.status_code == 400, r.data
        assert set(r.json()["errors"]) == campos
        assert _foto(publicado) == antes

    @pytest.mark.parametrize("campo", ["extra_participants", "coordenador", "gerencia"])
    def test_quem_participa_e_o_setor_nao_mudam(self, mundo, publicado, campo):
        colega = mundo["p"]["colega"]
        dados = {
            "extra_participants": {"extra_participants": {"formador_ids": [colega.pk]}},
            "coordenador": {"coordenador": colega.pk},
            "gerencia": {"gerencia": mundo["b"].pk},
        }[campo]
        antes = _foto(publicado)

        r = _editar(mundo["p"]["criadora"], publicado, dados)

        assert r.status_code == 400, r.data
        assert _foto(publicado) == antes

    @pytest.mark.xfail(
        strict=True,
        reason=(
            "A trava do Google (#2350) roda antes da Regra 8 (#2414) e manda tirar o evento do Google e editar; "
            "depois de tirado, a troca com/sem projeto continua recusada."
        ),
    )
    @pytest.mark.parametrize("qual", ["tipo_com_projeto", "projeto"])
    def test_a_saida_que_a_mensagem_ensina_existe(self, mundo, publicado, fila, qual):
        criadora = mundo["p"]["criadora"]
        monta, campos = TRAVADOS[qual]
        primeira = _editar(criadora, publicado, monta(mundo))
        (frase,) = primeira.json()["errors"][next(iter(campos))]
        assert "tire o evento só do Google e depois edite aqui" in frase

        _acao(criadora, publicado.pk, "cancel-gcal", fila)

        assert _editar(criadora, publicado, monta(mundo)).status_code == 200

    @pytest.mark.xfail(
        strict=True,
        reason="A mensagem do campo travado (#2350) manda a criadora, que publica o próprio, pedir a quem publica.",
    )
    def test_a_mensagem_nao_manda_a_criadora_pedir_a_outro(self, mundo, publicado):
        r = _editar(mundo["p"]["criadora"], publicado, {"municipio": mundo["outro_municipio"].pk})

        (frase,) = r.json()["errors"]["municipio"]
        assert "peça a quem publica" not in frase


# persona -> resposta do PATCH e do PUT no publicado: 403 para quem vê e não edita, 404 para quem nem vê.
QUEM_EDITA = {
    "criadora": 200,
    "gerente_a": 200,
    "dat": 200,
    "superusuario": 200,
    "controle": 403,
    "apoio_a": 403,
    "coordenador_a": 404,
    "colega": 404,
    "apoio_b": 404,
    "gerente_b": 404,
    "sem_vinculo": 404,
}


class TestPermissaoNoPublicado:
    @pytest.mark.parametrize("metodo", ["patch", "put"])
    @pytest.mark.parametrize("persona", list(QUEM_EDITA))
    def test_quem_edita(self, mundo, publicado, google, persona, metodo):
        esperado = QUEM_EDITA[persona]
        antes, escritas = _foto(publicado), len(google.escritas)
        corpo = _payload_da_tela(mundo, observacoes=f"por {persona}")

        r = getattr(_cliente(mundo["p"][persona]), metodo)(f"{URL}{publicado.pk}/", corpo, format="json")

        assert r.status_code == esperado, (persona, metodo, r.status_code, getattr(r, "data", None))
        assert len(google.escritas) == escritas
        if esperado == 200:
            publicado.refresh_from_db()
            assert publicado.observacoes == f"por {persona}"
            assert publicado.gcal_atualizacao_pendente_em is not None
        else:
            assert _foto(publicado) == antes

    def test_sem_login_nao_edita(self, publicado):
        antes = _foto(publicado)

        r = APIClient().patch(f"{URL}{publicado.pk}/", {"observacoes": "x"}, format="json")

        assert r.status_code in (401, 403)
        assert _foto(publicado) == antes

    # persona -> resposta do reenvio; 202 só para quem já publicava antes.
    @pytest.mark.parametrize(
        ("persona", "esperado"),
        [
            ("criadora", 202),
            ("apoio_a", 202),
            ("controle", 202),
            ("dat", 202),
            ("superusuario", 202),
            ("gerente_a", 403),
            ("coordenador_a", 403),
            ("gerente_b", 403),
            ("sem_vinculo", 403),
            ("colega", 404),
            ("apoio_b", 404),
        ],
    )
    def test_quem_envia_a_atualizacao(self, mundo, publicado, fila, persona, esperado):
        assert _editar(mundo["p"]["criadora"], publicado, {"observacoes": "novo"}).status_code == 200
        antes, envios = _foto(publicado), fila.publicar.call_count

        r = _cliente(mundo["p"][persona]).post(f"{URL}{publicado.pk}/resync-gcal/", {}, format="json")

        assert r.status_code == esperado, (persona, r.status_code, getattr(r, "data", None))
        assert fila.publicar.call_count == envios + (1 if esperado == 202 else 0)
        if esperado != 202:
            assert _foto(publicado) == antes

    def test_a_gestora_edita_e_quem_envia_e_a_criadora(self, mundo, publicado, google, fila):
        criadora, gerente = mundo["p"]["criadora"], mundo["p"]["gerente_a"]

        assert _editar(gerente, publicado, _payload_da_tela(mundo, observacoes="da gerente")).status_code == 200

        assert _ids(criadora, publishable="true", atualizacao_pendente="true") == {publicado.pk}
        assert _ids(gerente, publishable="true", atualizacao_pendente="true") == set()
        _acao(criadora, publicado.pk, "resync-gcal", fila)
        assert "da gerente" in google.eventos[publicado.external_event_id]["description"]


class TestOndeAPendenciaAparece:
    def test_na_terceira_lista_da_pre_agenda_e_so_nela(self, mundo, publicado):
        controle = mundo["p"]["controle"]
        assert _editar(mundo["p"]["criadora"], publicado, {"observacoes": "novo"}).status_code == 200
        base = {"status": "approved", "atualizacao_pendente": "true", "ordering": "proximidade"}

        por_fluxo = {f: _ids(controle, flow=f, **base) for f in ("SUPER", "NAO_SUPER", "SEM_PROJETO")}

        assert por_fluxo == {"SUPER": set(), "NAO_SUPER": set(), "SEM_PROJETO": {publicado.pk}}
        assert _ids(mundo["p"]["colega"], publishable="true", atualizacao_pendente="true") == set()

    def test_conferir_agenda_trata_como_informativo(self, mundo, publicado, google, settings):
        settings.GCAL_OAUTH_CALENDAR_ID = "agenda@example.invalid"
        eid = publicado.external_event_id
        no_google = {**google.eventos[eid], "organizer": {"email": "agenda@example.invalid", "self": True}}
        google.eventos[eid] = no_google

        def _conferir() -> tuple[str, int]:
            saida = io.StringIO()
            with patch(
                "apps.core.management.commands.conferir_agenda.get_oauth_client_for_user",
                return_value=(google, "agenda@example.invalid"),
            ):
                try:
                    call_command("conferir_agenda", "--operador", str(mundo["p"]["controle"].pk), stdout=saida)
                except CommandError as erro:
                    return saida.getvalue(), erro.returncode
            return saida.getvalue(), 0

        antes, codigo_antes = _conferir()
        assert codigo_antes == 0, antes
        assert _editar(mundo["p"]["criadora"], publicado, {"inicio": _utc(_as(10))}).status_code == 200

        depois, codigo = _conferir()

        assert codigo == 0, depois
        assert f"atualizacao_pendente: 1 [s{publicado.pk}]" in depois, depois
        assert "horario_diferente: 0" in depois, depois


class TestCopiaDoGoogle:
    def _copiar(self, mundo, google, settings, evento: dict[str, Any]) -> None:
        from apps.core.services.gcal import copia

        settings.GCAL_OAUTH_CALENDAR_ID = "agenda@example.invalid"
        cursor, _ = GCalCopiaCursor.objects.get_or_create(
            calendar_id="agenda@example.invalid",
            defaults={"ativo": True, "modo": "copiar", "operador": mundo["p"]["controle"]},
        )
        google.list_changes = Mock(return_value=([evento], "token-novo"))
        resultado = copia.sincronizar(cursor, google, escrever=True)
        assert resultado.status == "OK", resultado.erro

    def test_horario_do_google_nao_passa_por_cima_da_edicao_por_enviar(self, mundo, publicado, google, settings):
        assert _editar(mundo["p"]["criadora"], publicado, {"inicio": _utc(_as(10))}).status_code == 200
        movido = {
            "id": publicado.external_event_id,
            "start": {"dateTime": _as(15).isoformat()},
            "end": {"dateTime": _as(16).isoformat()},
        }

        self._copiar(mundo, google, settings, movido)

        publicado.refresh_from_db()
        assert publicado.inicio == _as(10) and publicado.gcal_atualizacao_pendente_em is not None

    def test_cancelado_no_google_reprova_limpa_a_marca_e_a_criadora_nao_edita(self, mundo, publicado, google, settings):
        criadora = mundo["p"]["criadora"]
        assert _editar(criadora, publicado, {"observacoes": "novo"}).status_code == 200

        self._copiar(mundo, google, settings, {"id": publicado.external_event_id, "status": "cancelled"})

        publicado.refresh_from_db()
        assert (publicado.status, publicado.gcal_status, publicado.gcal_atualizacao_pendente_em) == (
            "reprovado",
            "NONE",
            None,
        )
        assert _editar(criadora, publicado, {"observacoes": "de novo"}).status_code == 400
