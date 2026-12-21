"""
Eventos sem projeto (contrato de 17/12/2026): GOOGLE e PRÉ-AGENDA.

- Título no Google: "{MUNICÍPIO} - {UF} - {Tipo} [{SETOR}]", SEM o prefixo "EF -" (o DFF reconhece formação pelo
  título). Descrição com o setor e "Criado por {nome} em {data}". O legado sem projeto segue com "EF - …".
- Publicar: Controle/DAT (`use_gcal`), a Apoio do SETOR DO EVENTO e, por decisão do Projeto de 17/12/2026, QUEM CRIOU o
  evento sem projeto (autoria + a capacidade de criar no setor dele). A trava A7 da tela Funções (publicar só no tipo
  Apoio) não muda: a criadora publica por autoria, nunca por `publish_setor_solicitacao`. Outra pessoa do setor,
  mesmo com a capacidade de criar, não publica o evento que não é dela. Sem poder novo no evento COM projeto.
- Pré-agenda: `flow=SEM_PROJETO` é a 3ª lista; as listas SUPER e NAO_SUPER não mudam.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false, reportUnknownLambdaType=false

from __future__ import annotations

from collections.abc import Iterator
from datetime import datetime, timedelta
from datetime import timezone as dt_timezone
from unittest.mock import MagicMock, Mock, patch

from django.core.cache import cache
from django.utils import timezone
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
    com_pacote_do_dat,
    com_papel,
    liga_evento_sem_projeto,
    quem_cria_sem_projeto,
)

pytestmark = pytest.mark.django_db

URL = "/api/solicitacoes/"
# Datas relativas ao hoje: o painel conta os últimos 30 dias, a Home os próximos eventos e a publicação exige evento
# futuro. Data fixa em 2027 deixava a suíte vermelha sozinha a partir de abril de 2027.
INICIO = (timezone.now() + timedelta(days=10)).replace(hour=12, minute=0, second=0, microsecond=0)
FIM = INICIO + timedelta(hours=3)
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
    pessoas["dat"] = UsuarioFactory()
    com_pacote_do_dat(pessoas["dat"])
    pessoas["superusuario"] = UsuarioFactory(superuser=True)
    # Outra pessoa do mesmo setor, com a MESMA capacidade de criar, mas que não criou este evento.
    pessoas["colega"] = quem_cria_sem_projeto(a, "EQUIPE", first_name="Beto", last_name="Colega")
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
    def test_criadora_e_apoio_do_setor_publicam_e_as_outras_nao(self, mundo):
        evento, pessoas = mundo["evento"], mundo["pessoas"]

        pode = {nome: can_publish_solicitacao(user, evento) for nome, user in pessoas.items()}
        na_lista = {
            nome: evento.pk
            in set(scope_publishable_solicitacoes(Solicitacao.objects.all(), user).values_list("pk", flat=True))
            for nome, user in pessoas.items()
        }

        esperado = {
            "criadora": True,
            "colega": False,
            "apoio_a": True,
            "apoio_b": False,
            "gerente_a": False,
            "controle": True,
            "dat": True,
            "superusuario": True,
        }
        assert pode == esperado
        assert na_lista == esperado

    def test_a_criadora_perde_a_publicacao_se_perde_a_capacidade_no_setor(self, mundo):
        from apps.core.models import FuncaoSetor, PermissaoFuncional
        from apps.core.services.rbac_permissions import bump_functional_permissions_cache_version

        funcao = FuncaoSetor.objects.get(gerencia=mundo["a"], papel_base="EQUIPE", padrao=True)
        funcao.capacidades.remove(PermissaoFuncional.objects.get(codename="create_solicitation_without_project"))
        bump_functional_permissions_cache_version()

        assert not can_publish_solicitacao(mundo["pessoas"]["criadora"], mundo["evento"])

    def test_a_criadora_so_publica_no_setor_onde_ainda_cria(self, mundo):
        """A restrição é POR SETOR: ter a capacidade em outro setor não publica o evento deste."""
        from apps.core.models import FuncaoSetor, PermissaoFuncional
        from apps.core.services.rbac_permissions import bump_functional_permissions_cache_version

        criadora, a, b = mundo["pessoas"]["criadora"], mundo["a"], mundo["b"]
        liga_evento_sem_projeto(b, "EQUIPE")
        com_papel(criadora, "EQUIPE", b)
        no_outro_setor = SolicitacaoFactory(
            usuario=criadora, coordenador=criadora, projeto=None, gerencia=b, tipo_evento=mundo["visita"],
            municipio=mundo["municipio"], inicio=INICIO, fim=FIM, status="aprovado",
        )  # fmt: skip
        funcao = FuncaoSetor.objects.get(gerencia=a, papel_base="EQUIPE", padrao=True)
        funcao.capacidades.remove(PermissaoFuncional.objects.get(codename="create_solicitation_without_project"))
        bump_functional_permissions_cache_version()

        assert can_publish_solicitacao(criadora, no_outro_setor)
        assert not can_publish_solicitacao(criadora, mundo["evento"])
        lista = set(scope_publishable_solicitacoes(Solicitacao.objects.all(), criadora).values_list("pk", flat=True))
        assert lista == {no_outro_setor.pk}
        assert _client(criadora).post(f"{URL}{mundo['evento'].pk}/publish/").status_code == 404

    def test_o_evento_com_projeto_da_criadora_nao_ganha_publicacao(self, mundo):
        """A autoria só abre o evento sem projeto: o COM projeto, mesmo do mesmo setor e dela, segue fechado."""
        criadora = mundo["pessoas"]["criadora"]
        com_projeto = SolicitacaoFactory(
            usuario=criadora, coordenador=criadora, projeto=ProjetoFactory(gerencia=mundo["a"]),
            municipio=mundo["municipio"], tipo_evento=TipoEventoFactory(nome="Reuniao com projeto"),
            inicio=INICIO, fim=FIM, status="aprovado",
        )  # fmt: skip
        legado = SolicitacaoFactory(usuario=criadora, projeto=None, municipio=mundo["municipio"], status="aprovado")

        for evento in (com_projeto, legado):
            assert not can_publish_solicitacao(criadora, evento)
        lista = set(scope_publishable_solicitacoes(Solicitacao.objects.all(), criadora).values_list("pk", flat=True))
        assert lista == {mundo["evento"].pk}

    @patch("apps.core.tasks.task_publish_solicitacao_to_gcal.delay")
    @patch("django.conf.settings.GCAL_CLIENT", "fake")
    @patch("rest_framework.throttling.AnonRateThrottle.allow_request", return_value=True)
    @patch("rest_framework.throttling.UserRateThrottle.allow_request", return_value=True)
    def test_publicar_pela_api(self, _t1, _t2, mock_task, mundo):
        mock_task.return_value = Mock(id="fake-task-id")
        evento, pessoas = mundo["evento"], mundo["pessoas"]
        criadora = pessoas["criadora"]
        com_projeto = SolicitacaoFactory(
            usuario=criadora, coordenador=criadora, projeto=ProjetoFactory(gerencia=mundo["a"]),
            municipio=mundo["municipio"], tipo_evento=TipoEventoFactory(nome="Reuniao com projeto"),
            inicio=INICIO, fim=FIM, status="aprovado",
        )  # fmt: skip

        codigos = {}
        for nome in ("criadora", "colega", "apoio_b", "gerente_a", "apoio_a", "controle", "dat"):
            resposta = _client(pessoas[nome]).post(
                f"{URL}{evento.pk}/publish/", {"dry_run": False, "apply_blocked": True}, format="json"
            )
            codigos[nome] = resposta.status_code
            Solicitacao.objects.filter(pk=evento.pk).update(gcal_status="NONE")  # o pedido anterior deixou PENDING
        do_projeto = _client(criadora).post(
            f"{URL}{com_projeto.pk}/publish/", {"dry_run": False, "apply_blocked": True}, format="json"
        )

        assert codigos == {
            "criadora": 202,
            "colega": 404,
            "apoio_b": 404,
            "gerente_a": 403,
            "apoio_a": 202,
            "controle": 202,
            "dat": 202,
        }
        assert do_projeto.status_code == 404

    @patch("apps.core.tasks.task_publish_solicitacao_to_gcal.delay")
    @patch("django.conf.settings.GCAL_CLIENT", "fake")
    @patch("rest_framework.throttling.AnonRateThrottle.allow_request", return_value=True)
    @patch("rest_framework.throttling.UserRateThrottle.allow_request", return_value=True)
    def test_as_outras_acoes_da_agenda_seguem_a_mesma_guarda(self, _t1, _t2, mock_task, mundo):
        mock_task.return_value = Mock(id="fake-task-id")
        evento, pessoas = mundo["evento"], mundo["pessoas"]

        for acao in ("preview-gcal", "resync-gcal", "cancel-gcal"):
            codigos = {
                nome: _client(pessoas[nome]).post(f"{URL}{evento.pk}/{acao}/", {}, format="json").status_code
                for nome in ("criadora", "colega", "gerente_a")
            }
            Solicitacao.objects.filter(pk=evento.pk).update(gcal_status="NONE")
            assert codigos["colega"] == 404 and codigos["gerente_a"] == 403, acao
            # Passa da porta e da guarda de objeto (o resync pode recusar por regra própria do serviço: 400).
            assert codigos["criadora"] not in (403, 404), (acao, codigos)

    def test_a_lista_publicavel_da_apoio_e_da_criadora(self, mundo):
        for nome in ("apoio_a", "criadora"):
            corpo = _client(mundo["pessoas"][nome]).get(URL, {"publishable": "true", "page_size": 100}).json()

            assert {item["id"] for item in corpo.get("results", corpo)} == {mundo["evento"].pk}, nome
        corpo = _client(mundo["pessoas"]["colega"]).get(URL, {"publishable": "true", "page_size": 100}).json()
        assert corpo.get("results", corpo) == []


GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth?client_id=teste"


class TestCriadoraConectaOGoogle:
    """Em produção a publicação usa a credencial Google de quem age (`GCAL_AUTH_MODE=oauth`): sem poder conectar a
    própria conta, a criadora tomaria `google_not_connected` mesmo com a guarda de objeto aberta."""

    @patch("apps.core.views_oauth.build_authorization_url", return_value=GOOGLE_AUTH_URL)
    def test_start_status_e_disconnect_abrem_para_a_criadora(self, _build, mundo, settings):
        settings.GCAL_AUTH_MODE = "oauth"
        cliente = _client(mundo["pessoas"]["criadora"])

        start = cliente.get("/api/oauth/google/start/", {"return_to": "/solicitacoes/publicacao"})
        status = cliente.get("/api/integrations/google/status/")
        desconectar = cliente.post("/api/integrations/google/disconnect/")

        assert (start.status_code, start.url) == (302, GOOGLE_AUTH_URL)
        assert status.status_code == 200
        assert status.json()["publish_block_reason"] == "google_not_connected"
        assert desconectar.status_code == 404  # passou da porta; não há conexão a desfazer

    def test_quem_nao_publica_nada_segue_sem_o_google(self, mundo):
        cliente = _client(mundo["pessoas"]["gerente_a"])

        assert cliente.get("/api/integrations/google/status/").status_code == 403
        assert cliente.get("/api/oauth/google/start/").status_code == 403

    def test_o_calendario_e_o_da_organizacao_e_continua_fechado_para_ela(self, mundo):
        cliente = _client(mundo["pessoas"]["criadora"])

        assert cliente.get("/api/integrations/google/calendars/").status_code == 403
        assert cliente.get("/api/integrations/google/events/").status_code == 403
        assert cliente.post("/api/integrations/google/select-calendar/", {}, format="json").status_code == 403


CALENDARIO = "org@group.calendar.google.com"


@pytest.fixture
def google() -> Iterator[MagicMock]:
    """Cliente Google falso (service account): acesso ao calendário e delete que dá certo."""
    client = MagicMock()
    client.calendar_accessible.return_value = True
    with (
        patch(
            "apps.core.services.gcal_client_factory.get_gcal_client_and_calendar_id",
            return_value=(client, CALENDARIO),
        ),
        patch(
            "apps.core.services.gcal.sync._retry_with_circuit_breaker",
            side_effect=lambda func, operation_name=None: func(),
        ),
    ):
        yield client


class TestDepoisDePublicado:
    """Quem publica o evento sem projeto também o edita e o exclui, sem pedir ao Controle (D25)."""

    @pytest.fixture
    def no_google(self, mundo):
        Solicitacao.objects.filter(pk=mundo["evento"].pk).update(
            gcal_status="PUBLISHED", external_event_id="evt-sem-projeto-1"
        )
        return mundo["evento"]

    def test_a_criadora_exclui_o_que_publicou(self, mundo, no_google, google):
        resposta = _client(mundo["pessoas"]["criadora"]).delete(f"{URL}{no_google.pk}/")

        assert resposta.status_code == 204, resposta.json()
        assert not Solicitacao.objects.filter(pk=no_google.pk).exists()
        google.delete.assert_called_once_with(CALENDARIO, "evt-sem-projeto-1")

    def test_a_apoio_publica_e_depois_exclui(self, mundo, no_google, google):
        resposta = _client(mundo["pessoas"]["apoio_a"]).delete(f"{URL}{no_google.pk}/")

        assert resposta.status_code == 204, resposta.json()
        assert not Solicitacao.objects.filter(pk=no_google.pk).exists()

    @pytest.mark.parametrize("nome", ["controle", "dat", "superusuario"])
    def test_o_escopo_global_exclui_dos_dois_lados(self, mundo, no_google, google, nome):
        resposta = _client(mundo["pessoas"][nome]).delete(f"{URL}{no_google.pk}/")

        assert resposta.status_code == 204, resposta.json()
        assert not Solicitacao.objects.filter(pk=no_google.pk).exists()

    def test_a_criadora_edita_o_publicado_e_envia_a_atualizacao(self, mundo, no_google):
        """O publicado se edita (11/12/2026), e no evento sem projeto quem envia a mudança é a própria criadora."""
        cliente = _client(mundo["pessoas"]["criadora"])

        editou = cliente.patch(f"{URL}{no_google.pk}/", {"observacoes": "mudou"}, format="json")
        pendentes = cliente.get(URL, {"publishable": "true", "atualizacao_pendente": "true"}).json()
        with (
            patch("django.conf.settings.GCAL_CLIENT", "fake"),
            patch("apps.core.tasks.task_publish_solicitacao_to_gcal.delay", return_value=Mock(id="t")),
        ):
            enviou = cliente.post(f"{URL}{no_google.pk}/resync-gcal/", {}, format="json")

        assert editou.status_code == 200, editou.json()
        assert editou.json()["status"] == "aprovado" and editou.json()["atualizacao_pendente"] is True
        assert [item["id"] for item in pendentes.get("results", pendentes)] == [no_google.pk]
        assert enviou.status_code == 202, enviou.json()

    def test_no_publicado_o_tipo_nao_muda_e_a_criadora_tira_do_google_para_mudar(self, mundo, no_google):
        cliente = _client(mundo["pessoas"]["criadora"])
        outro = TipoEventoFactory(nome="Reunião interna", exige_projeto=False)
        mudanca = {"tipo_evento": outro.pk}
        bloqueada = cliente.patch(f"{URL}{no_google.pk}/", mudanca, format="json")

        with patch("apps.core.tasks.task_cancel_solicitacao_from_gcal.delay", return_value=Mock(id="t")):
            tirou = cliente.post(f"{URL}{no_google.pk}/cancel-gcal/", {}, format="json")
        Solicitacao.objects.filter(pk=no_google.pk).update(gcal_status="NONE", external_event_id=None)
        editou = cliente.patch(f"{URL}{no_google.pk}/", mudanca, format="json")

        assert bloqueada.status_code == 400 and "tipo_evento" in str(bloqueada.json()), bloqueada.json()
        assert tirou.status_code == 202, tirou.json()
        assert editou.status_code == 200, editou.json()

    def test_quem_nao_publica_nao_exclui_o_publicado(self, mundo, no_google, google):
        codigos = {
            nome: _client(mundo["pessoas"][nome]).delete(f"{URL}{no_google.pk}/").status_code
            for nome in ("colega", "apoio_b", "gerente_a")
        }

        assert codigos == {"colega": 404, "apoio_b": 404, "gerente_a": 400}, codigos
        assert Solicitacao.objects.filter(pk=no_google.pk).exists()

    def test_a_lista_diz_a_criadora_que_pode_tirar_do_google(self, mundo, no_google):
        corpo = _client(mundo["pessoas"]["criadora"]).get(URL, {"page_size": 100}).json()

        linha = next(item for item in corpo.get("results", corpo) if item["id"] == no_google.pk)
        assert linha["pode_tirar_do_google"] is True
        assert linha["pode_excluir"] is True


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


class TestOQueAsTelasLeem:
    """`pode_publicar` no JSON do evento e nas `acoes` de Meus Eventos, o setor no detalhe do painel e a busca."""

    def _lido(self, mundo, nome, evento) -> bool:
        resposta = _client(mundo["pessoas"][nome]).get(f"{URL}{evento.pk}/")
        assert resposta.status_code == 200, (nome, resposta.content)
        return resposta.json()["pode_publicar"]

    def _minha_linha(self, mundo):
        (linha,) = _client(mundo["pessoas"]["criadora"]).get("/api/me/events/").json()["results"]
        return linha

    def test_pode_publicar_segue_a_guarda_de_quem_le(self, mundo):
        evento = mundo["evento"]

        lidos = {nome: self._lido(mundo, nome, evento) for nome in ("criadora", "apoio_a", "gerente_a", "controle")}

        assert lidos == {"criadora": True, "apoio_a": True, "gerente_a": False, "controle": True}
        assert self._minha_linha(mundo)["acoes"]["pode_publicar"] is True

    def test_pode_publicar_e_falso_no_evento_com_projeto_de_quem_so_cria_sem_projeto(self, mundo):
        criadora = mundo["pessoas"]["criadora"]
        com_projeto = SolicitacaoFactory(
            usuario=criadora, coordenador=criadora, projeto=ProjetoFactory(gerencia=mundo["a"]),
            municipio=mundo["municipio"], tipo_evento=TipoEventoFactory(nome="Reuniao com projeto"),
            inicio=INICIO, fim=FIM, status="aprovado",
        )  # fmt: skip

        assert self._lido(mundo, "criadora", com_projeto) is False

    @pytest.mark.parametrize(
        ("estado", "pode"),
        [
            ({"gcal_status": "ERROR"}, True),
            ({"status": "pendente"}, False),
            ({"status": "reprovado"}, False),
            ({"gcal_status": "PENDING"}, False),
            ({"gcal_status": "PUBLISHED"}, False),
            ({"inicio": INICIO - timedelta(days=30), "fim": FIM - timedelta(days=30)}, False),
            ({"cancelado_na_agenda": True}, False),
            ({"publicado_fora_do_sistema": True}, False),
        ],
    )
    def test_pode_publicar_so_quando_o_publicar_daria_certo(self, mundo, estado, pode):
        Solicitacao.objects.filter(pk=mundo["evento"].pk).update(**estado)

        assert self._lido(mundo, "criadora", mundo["evento"]) is pode
        assert self._minha_linha(mundo)["acoes"]["pode_publicar"] is pode

    def test_o_detalhe_do_painel_traz_o_rotulo_do_setor(self, mundo):
        mundo["a"].nome_exibicao = "Superativar"
        mundo["a"].save()
        com_projeto = SolicitacaoFactory(projeto=ProjetoFactory(gerencia=mundo["b"]), status="aprovado")
        controle = _client(mundo["pessoas"]["controle"])

        def setor(evento):
            return controle.get(f"/api/gcal/dashboard/events/{evento.pk}/detail/").json()["gerencia_nome"]

        assert (setor(mundo["evento"]), setor(com_projeto)) == ("Superativar", None)

    @pytest.mark.parametrize("url", [URL, "/api/me/events/"])
    def test_a_busca_acha_pelo_rotulo_do_setor(self, mundo, url):
        criadora = _client(mundo["pessoas"]["criadora"])

        def achados(q):
            return [item["id"] for item in criadora.get(url, {"q": q}).json()["results"]]

        assert achados("setor da vis") == [mundo["evento"].pk]
        mundo["a"].nome_exibicao = "Superativar"
        mundo["a"].save()
        assert achados("superativ") == [mundo["evento"].pk]
        assert achados("setor da vis") == []  # o nome que a tela já não mostra não acha

    def test_o_resumo_do_google_busca_pelo_mesmo_rotulo_que_a_lista(self, mundo):
        """A Pré-agenda manda o mesmo `q` para a lista e para o resumo: os dois contam o mesmo conjunto."""
        mundo["a"].nome_exibicao = "Superativar"
        mundo["a"].save()
        controle = _client(mundo["pessoas"]["controle"])

        def total(q):
            return controle.get("/api/gcal/status-summary/", {"q": q}).json()["total"]

        assert (total("superativ"), total("setor da vis")) == (1, 0)
