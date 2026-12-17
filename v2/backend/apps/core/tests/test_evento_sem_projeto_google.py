"""
Eventos sem projeto (contrato de 17/12/2026): GOOGLE e PRÉ-AGENDA.

- Título no Google: "{MUNICÍPIO} - {UF} - {Tipo} [{SETOR}]", SEM o prefixo "EF -" (o DFF reconhece formação pelo
  título). Descrição com o setor e "Criado por {nome} em {data}". O legado sem projeto segue com "EF - …".
- Publicar: Controle/DAT (`use_gcal`) e a Apoio do SETOR DO EVENTO, que publica o dela pela mesma guarda de objeto.
  A criadora sem o papel de Apoio não publica: a capacidade de publicar só vale no tipo Apoio (trava A7 da tela Funções).
- Pré-agenda: `flow=SEM_PROJETO` é a 3ª lista; as listas SUPER e NAO_SUPER não mudam.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false, reportUnknownLambdaType=false

from __future__ import annotations

from datetime import datetime
from datetime import timezone as dt_timezone
from unittest.mock import Mock, patch

from django.core.cache import cache
from rest_framework.test import APIClient

import pytest

from apps.core.models import Solicitacao
from apps.core.services.gcal.payload import build_event_payload
from apps.core.services.solicitacao_scope import can_publish_solicitacao, scope_publishable_solicitacoes
from apps.core.tests.factories import (
    GerenciaFactory,
    MunicipioFactory,
    ProjetoFactory,
    SolicitacaoFactory,
    TipoEventoFactory,
    UsuarioFactory,
    com_pacote_do_controle,
    com_papel,
    quem_cria_sem_projeto,
)

pytestmark = pytest.mark.django_db

URL = "/api/solicitacoes/"
INICIO = datetime(2027, 4, 12, 12, 0, tzinfo=dt_timezone.utc)
FIM = datetime(2027, 4, 12, 15, 0, tzinfo=dt_timezone.utc)
CRIADO_EM = datetime(2026, 12, 17, 18, 30, tzinfo=dt_timezone.utc)


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


def _client(user) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=user)
    return client


@pytest.fixture
def mundo():
    a, b = GerenciaFactory(nome_setor="Setor da Visita"), GerenciaFactory(nome_setor="Setor de Fora")
    visita = TipoEventoFactory(nome="Visita comercial", exige_projeto=False)
    municipio = MunicipioFactory(nome="Sobral", uf="CE")
    criadora = quem_cria_sem_projeto(a, "EQUIPE", first_name="Ana", last_name="Criadora", email="ana@example.invalid")
    evento = SolicitacaoFactory(
        id=987101,
        usuario=criadora,
        coordenador=criadora,
        coordenador_acompanha=True,
        municipio=municipio,
        projeto=None,
        gerencia=a,
        tipo_evento=visita,
        inicio=INICIO,
        fim=FIM,
        status="aprovado",
        created_at=CRIADO_EM,
    )
    pessoas = {"criadora": criadora}
    for nome, papel, gerencia in (("apoio_a", "APOIO", a), ("apoio_b", "APOIO", b), ("gerente_a", "GERENTE", a)):
        pessoas[nome] = UsuarioFactory()
        com_papel(pessoas[nome], papel, gerencia)
    pessoas["controle"] = UsuarioFactory()
    com_pacote_do_controle(pessoas["controle"])
    return {"a": a, "b": b, "visita": visita, "municipio": municipio, "evento": evento, "pessoas": pessoas}


class TestTituloEDescricao:
    def test_titulo_sem_o_prefixo_ef_e_com_o_setor(self, mundo):
        payload = build_event_payload(mundo["evento"])

        assert payload["summary"] == "SOBRAL - CE - Visita comercial [SETOR DA VISITA]"

    def test_descricao_traz_o_setor_e_quem_criou(self, mundo):
        descricao = build_event_payload(mundo["evento"])["description"]

        assert "Setor: Setor da Visita" in descricao
        assert "Criado por Ana Criadora em 17/12/2026" in descricao
        assert "📂 Projeto" not in descricao and "Nº da formação" not in descricao

    def test_o_titulo_do_legado_sem_projeto_segue_com_ef(self, mundo):
        legado = SolicitacaoFactory(
            projeto=None, municipio=mundo["municipio"], tipo_evento=TipoEventoFactory(nome="Presencial"),
            inicio=INICIO, fim=FIM, status="aprovado",
        )  # fmt: skip

        assert build_event_payload(legado)["summary"] == "SOBRAL - CE EF - Presencial"
        assert "Setor:" not in build_event_payload(legado)["description"]

    def test_o_titulo_nao_depende_do_nome_do_tipo_ser_de_formacao(self, mundo):
        """Só a gerência preenchida liga o ramo novo; o tipo de formação com projeto fica como sempre."""
        com_projeto = SolicitacaoFactory(
            projeto=ProjetoFactory(nome="Projeto Um", gerencia=mundo["b"]), municipio=mundo["municipio"],
            tipo_evento=TipoEventoFactory(nome="Presencial"), inicio=INICIO, fim=FIM, status="aprovado",
        )  # fmt: skip

        assert build_event_payload(com_projeto)["summary"] == "SOBRAL - CE EF - Presencial [PROJETO UM]"


class TestQuemPublica:
    def test_apoio_do_setor_do_evento_publica_e_as_outras_nao(self, mundo):
        evento, pessoas = mundo["evento"], mundo["pessoas"]

        pode = {nome: can_publish_solicitacao(user, evento) for nome, user in pessoas.items()}
        na_lista = {
            nome: evento.pk
            in set(scope_publishable_solicitacoes(Solicitacao.objects.all(), user).values_list("pk", flat=True))
            for nome, user in pessoas.items()
        }

        esperado = {"criadora": False, "apoio_a": True, "apoio_b": False, "gerente_a": False, "controle": True}
        assert pode == esperado
        assert na_lista == esperado

    @patch("apps.core.tasks.task_publish_solicitacao_to_gcal.delay")
    @patch("django.conf.settings.GCAL_CLIENT", "fake")
    @patch("rest_framework.throttling.AnonRateThrottle.allow_request", return_value=True)
    @patch("rest_framework.throttling.UserRateThrottle.allow_request", return_value=True)
    def test_publicar_pela_api(self, _t1, _t2, mock_task, mundo):
        mock_task.return_value = Mock(id="fake-task-id")
        evento, pessoas = mundo["evento"], mundo["pessoas"]

        codigos = {}
        for nome in ("criadora", "apoio_b", "gerente_a", "apoio_a", "controle"):
            resposta = _client(pessoas[nome]).post(
                f"{URL}{evento.pk}/publish/", {"dry_run": False, "apply_blocked": True}, format="json"
            )
            codigos[nome] = resposta.status_code
            Solicitacao.objects.filter(pk=evento.pk).update(gcal_status="NONE")  # o pedido anterior deixou PENDING

        assert codigos == {
            "criadora": 403,
            "apoio_b": 404,
            "gerente_a": 403,
            "apoio_a": 202,
            "controle": 202,
        }

    def test_a_lista_publicavel_da_apoio(self, mundo):
        corpo = _client(mundo["pessoas"]["apoio_a"]).get(URL, {"publishable": "true", "page_size": 100}).json()

        assert {item["id"] for item in corpo.get("results", corpo)} == {mundo["evento"].pk}


class TestPreAgenda:
    def _ids(self, user, **params) -> set[int]:
        corpo = _client(user).get(URL, {"status": "approved", "page_size": 100, **params}).json()
        return {item["id"] for item in corpo.get("results", corpo)}

    def test_flow_sem_projeto_e_a_terceira_lista(self, mundo):
        controle, evento = mundo["pessoas"]["controle"], mundo["evento"]
        e_super = SolicitacaoFactory(projeto=ProjetoFactory(super=True), status="aprovado")
        e_nao_super = SolicitacaoFactory(projeto=ProjetoFactory(), status="aprovado")
        legado = SolicitacaoFactory(projeto=None, status="aprovado")

        assert self._ids(controle, flow="SEM_PROJETO") == {evento.pk}
        assert self._ids(controle, flow="SUPER") == {e_super.pk}
        assert self._ids(controle, flow="NAO_SUPER") == {e_nao_super.pk}
        assert self._ids(controle, flow="SUPER,NAO_SUPER") == {e_super.pk, e_nao_super.pk}
        assert self._ids(controle, flow="SUPER,NAO_SUPER,SEM_PROJETO") == {e_super.pk, e_nao_super.pk, evento.pk}
        assert legado.pk not in self._ids(controle, flow="SEM_PROJETO")

    def test_o_resumo_do_google_conta_o_evento_do_setor(self, mundo):
        controle = mundo["pessoas"]["controle"]

        def total(**params):
            return _client(controle).get("/api/gcal/status-summary/", params).json()["total"]

        assert total(gerencia_id=mundo["a"].pk) == 1
        assert total(gerencia_id=mundo["b"].pk) == 0

    def test_a_pessoa_so_ve_a_propria_lista_sem_projeto(self, mundo):
        assert self._ids(mundo["pessoas"]["apoio_b"], flow="SEM_PROJETO") == set()
        assert self._ids(mundo["pessoas"]["criadora"], flow="SEM_PROJETO") == {mundo["evento"].pk}
