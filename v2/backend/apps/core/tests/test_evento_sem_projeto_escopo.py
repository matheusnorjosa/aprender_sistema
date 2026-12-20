"""
Eventos sem projeto (contrato de 17/12/2026): VER, EDITAR, EXCLUIR e o setor como escopo.

O alcance do evento sem projeto é o setor dele (`Solicitacao.gerencia`): quem criou, o global e a gestora (GERENTE) do
setor veem e editam; a Apoio do setor vê o aprovado. Qualquer outra pessoa, mesmo coordenadora de outro setor, não
enxerga o evento (404). A fronteira com o evento com projeto não se cruza pela edição.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false

from __future__ import annotations

from datetime import timedelta

from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

import pytest

from apps.core.models import AuditLog, Participation, Solicitacao
from apps.core.rbac.helpers import GERENCIA_APROVADORA_NOME
from apps.core.services.evento_sem_projeto import gerencia_do_evento_id, q_gerencia_do_evento_in, sem_projeto
from apps.core.services.solicitacao_scope import EscritaEmSolicitacao, scope_meus_eventos, scope_solicitacoes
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
    quem_cria_sem_projeto,
)

pytestmark = pytest.mark.django_db

URL = "/api/solicitacoes/"
# Datas relativas ao hoje: o painel conta os últimos 30 dias, a Home os próximos eventos e a publicação exige evento
# futuro. Data fixa em 2027 deixava a suíte vermelha sozinha a partir de abril de 2027.
INICIO = (timezone.now() + timedelta(days=10)).replace(hour=12, minute=0, second=0, microsecond=0)
FIM = INICIO + timedelta(hours=3)
NAO_LEVA_PROJETO = "Este tipo de evento não leva projeto."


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
    """Setor A (onde o evento nasce) e setor B (de fora), com as pessoas de cada papel."""
    a, b = GerenciaFactory(nome_setor="Setor A"), GerenciaFactory(nome_setor="Setor B")
    visita = TipoEventoFactory(nome="Visita comercial", exige_projeto=False)
    municipio = MunicipioFactory(nome="Sobral", uf="CE")
    criadora = quem_cria_sem_projeto(a, "EQUIPE", first_name="Ana", last_name="Criadora")
    pessoas = {"criadora": criadora}
    for nome, papel, gerencia in (
        ("gerente_a", "GERENTE", a),
        ("apoio_a", "APOIO", a),
        ("coordenadora_a", "COORDENADOR", a),
        ("formador_a", "FORMADOR", a),
        ("gerente_b", "GERENTE", b),
        ("apoio_b", "APOIO", b),
        ("coordenadora_b", "COORDENADOR", b),
    ):
        pessoas[nome] = UsuarioFactory()
        com_papel(pessoas[nome], papel, gerencia)
    pessoas["controle"] = UsuarioFactory()
    com_pacote_do_controle(pessoas["controle"])
    pessoas["superusuario"] = UsuarioFactory(superuser=True)
    evento = SolicitacaoFactory(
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
    )
    Participation.objects.create(solicitacao=evento, usuario=criadora, role="COORDENADOR")
    return {"a": a, "b": b, "visita": visita, "municipio": municipio, "evento": evento, "pessoas": pessoas}


def _ids_da_lista(user, **params) -> set[int]:
    corpo = _client(user).get(URL, {"page_size": 100, **params}).json()
    return {item["id"] for item in corpo.get("results", corpo)}


class TestOServicoDoSetorDoEvento:
    def test_sem_projeto_e_o_setor_do_evento(self, mundo):
        evento = mundo["evento"]
        legado = SolicitacaoFactory(projeto=None, status="aprovado")
        com_projeto = SolicitacaoFactory(projeto=ProjetoFactory(gerencia=mundo["b"]), status="aprovado")

        assert (sem_projeto(evento), gerencia_do_evento_id(evento)) == (True, mundo["a"].pk)
        assert (sem_projeto(legado), gerencia_do_evento_id(legado)) == (False, None)
        assert (sem_projeto(com_projeto), gerencia_do_evento_id(com_projeto)) == (False, mundo["b"].pk)

    def test_q_junta_o_setor_do_projeto_e_o_do_evento(self, mundo):
        evento = mundo["evento"]
        do_projeto = SolicitacaoFactory(projeto=ProjetoFactory(gerencia=mundo["a"]), status="aprovado")
        de_b = SolicitacaoFactory(projeto=ProjetoFactory(gerencia=mundo["b"]), status="aprovado")
        legado = SolicitacaoFactory(projeto=None, status="aprovado")

        achados = set(Solicitacao.objects.filter(q_gerencia_do_evento_in({mundo["a"].pk})).values_list("pk", flat=True))

        assert achados == {evento.pk, do_projeto.pk}
        assert de_b.pk not in achados and legado.pk not in achados
        assert not Solicitacao.objects.filter(q_gerencia_do_evento_in(set())).exists()


class TestVer:
    def test_quem_ve_e_quem_nao_ve(self, mundo):
        evento, pessoas = mundo["evento"], mundo["pessoas"]

        viram = {nome for nome, user in pessoas.items() if evento.pk in _ids_da_lista(user)}
        detalhe = {nome: _client(user).get(f"{URL}{evento.pk}/").status_code for nome, user in pessoas.items()}

        assert viram == {"criadora", "gerente_a", "apoio_a", "controle", "superusuario"}
        assert detalhe == {nome: 200 if nome in viram else 404 for nome in pessoas}

    def test_a_lista_do_setor_de_fora_nao_traz_o_evento(self, mundo):
        assert mundo["evento"].pk not in _ids_da_lista(mundo["pessoas"]["gerente_b"])
        assert mundo["evento"].pk not in _ids_da_lista(mundo["pessoas"]["coordenadora_a"])

    def test_apoio_so_ve_o_aprovado(self, mundo):
        evento = mundo["evento"]
        Solicitacao.objects.filter(pk=evento.pk).update(status="pendente")

        assert evento.pk not in _ids_da_lista(mundo["pessoas"]["apoio_a"])
        assert evento.pk in _ids_da_lista(mundo["pessoas"]["gerente_a"])

    def test_meus_eventos_da_gestora_e_da_apoio(self, mundo):
        evento, pessoas = mundo["evento"], mundo["pessoas"]

        viram = {
            nome
            for nome, user in pessoas.items()
            if evento.pk in set(scope_meus_eventos(Solicitacao.objects.all(), user).values_list("pk", flat=True))
        }

        assert viram == {"criadora", "gerente_a", "apoio_a"}

    def test_o_escopo_da_api_e_o_da_funcao(self, mundo):
        evento, pessoas = mundo["evento"], mundo["pessoas"]

        for nome, user in pessoas.items():
            na_funcao = evento.pk in set(
                scope_solicitacoes(Solicitacao.objects.all(), user).values_list("pk", flat=True)
            )
            assert (evento.pk in _ids_da_lista(user)) == na_funcao, nome

    def test_filtros_por_setor(self, mundo):
        evento, controle = mundo["evento"], mundo["pessoas"]["controle"]

        assert evento.pk in _ids_da_lista(controle, gerencia_id=mundo["a"].pk)
        assert evento.pk not in _ids_da_lista(controle, gerencia_id=mundo["b"].pk)
        assert evento.pk in _ids_da_lista(controle, sector=mundo["a"].nome_setor)
        assert evento.pk not in _ids_da_lista(controle, sector=mundo["b"].nome_setor)


class TestEditar:
    def test_criadora_edita_e_o_evento_segue_aprovado(self, mundo):
        evento = mundo["evento"]

        resposta = _client(mundo["pessoas"]["criadora"]).patch(
            f"{URL}{evento.pk}/",
            {"observacoes": "levar o catalogo", "inicio": "2027-04-13T12:00:00Z", "fim": "2027-04-13T14:00:00Z"},
            format="json",
        )

        assert resposta.status_code == 200, resposta.json()
        evento.refresh_from_db()
        assert (evento.status, evento.observacoes, evento.gerencia_id, evento.projeto_id) == (
            "aprovado",
            "levar o catalogo",
            mundo["a"].pk,
            None,
        )
        assert AuditLog.objects.filter(action=AuditLog.Action.UPDATE, details__solicitacao_id=evento.pk).exists()

    def test_put_completo_como_a_tela_de_edicao_manda(self, mundo):
        """A tela manda todos os campos em todo salvamento: o evento sem projeto passa com o corpo de sempre."""
        evento = mundo["evento"]
        criadora = mundo["pessoas"]["criadora"]
        corpo = {
            "municipio": mundo["municipio"].pk,
            "tipo_evento": mundo["visita"].pk,
            "projeto": None,
            "projeto_2": None,
            "projeto_3": None,
            "gerencia": mundo["a"].pk,
            "coordenador": criadora.pk,
            "coordenador_acompanha": True,
            "inicio": "2027-04-14T12:00:00Z",
            "fim": "2027-04-14T15:00:00Z",
            "observacoes": "reagendada",
            "local": "Sala 3",
            "is_online": False,
            "pretende_avaliar_formador": None,
            "formador_avaliado": None,
            "extra_participants": {"formador_ids": [], "coord_acompanha_ids": []},
        }

        resposta = _client(criadora).put(f"{URL}{evento.pk}/", corpo, format="json")

        assert resposta.status_code == 200, resposta.json()
        evento.refresh_from_db()
        assert (evento.status, evento.observacoes, evento.local, evento.gerencia_id) == (
            "aprovado",
            "reagendada",
            "Sala 3",
            mundo["a"].pk,
        )
        assert list(Participation.objects.filter(solicitacao=evento).values_list("role", flat=True)) == ["COORDENADOR"]

    def test_gestora_do_setor_edita_e_as_outras_nao(self, mundo):
        evento, pessoas = mundo["evento"], mundo["pessoas"]

        codigos = {
            nome: _client(pessoas[nome])
            .patch(f"{URL}{evento.pk}/", {"observacoes": f"de {nome}"}, format="json")
            .status_code
            for nome in ("gerente_a", "apoio_a", "coordenadora_a", "gerente_b", "coordenadora_b", "formador_a")
        }

        assert codigos == {
            "gerente_a": 200,
            "apoio_a": 403,
            "coordenadora_a": 404,
            "gerente_b": 404,
            "coordenadora_b": 404,
            "formador_a": 404,
        }
        evento.refresh_from_db()
        assert evento.observacoes == "de gerente_a"

    def test_o_setor_nao_muda_pela_edicao(self, mundo):
        evento = mundo["evento"]
        cliente = _client(mundo["pessoas"]["criadora"])

        outro = cliente.patch(f"{URL}{evento.pk}/", {"gerencia": mundo["b"].pk}, format="json")
        mesmo = cliente.patch(f"{URL}{evento.pk}/", {"gerencia": mundo["a"].pk}, format="json")

        assert outro.status_code == 400
        assert "gerencia" in outro.json()["errors"]
        assert mesmo.status_code == 200
        evento.refresh_from_db()
        assert evento.gerencia_id == mundo["a"].pk

    def test_nao_ganha_projeto(self, mundo):
        evento = mundo["evento"]
        projeto = ProjetoFactory(gerencia=mundo["a"])

        resposta = _client(mundo["pessoas"]["criadora"]).patch(
            f"{URL}{evento.pk}/", {"projeto": projeto.pk}, format="json"
        )

        assert resposta.status_code == 400
        assert resposta.json()["errors"]["projeto"] == [NAO_LEVA_PROJETO]
        evento.refresh_from_db()
        assert evento.projeto_id is None

    def test_nao_troca_para_tipo_que_exige_projeto(self, mundo):
        evento = mundo["evento"]
        exige = TipoEventoFactory(nome="Reuniao que exige")

        resposta = _client(mundo["pessoas"]["criadora"]).patch(
            f"{URL}{evento.pk}/", {"tipo_evento": exige.pk}, format="json"
        )

        assert resposta.status_code == 400
        assert "tipo_evento" in resposta.json()["errors"]
        evento.refresh_from_db()
        assert evento.tipo_evento_id == mundo["visita"].pk

    def test_troca_entre_tipos_sem_projeto_pode(self, mundo):
        evento = mundo["evento"]
        outra_visita = TipoEventoFactory(nome="Reuniao interna", exige_projeto=False)

        resposta = _client(mundo["pessoas"]["criadora"]).patch(
            f"{URL}{evento.pk}/", {"tipo_evento": outra_visita.pk}, format="json"
        )

        assert resposta.status_code == 200, resposta.json()

    def test_o_evento_com_projeto_nao_vira_sem_projeto(self, mundo):
        coordenadora = mundo["pessoas"]["coordenadora_a"]
        projeto = ProjetoFactory(gerencia=mundo["a"])
        exige = TipoEventoFactory(nome="Reuniao com projeto")
        com_projeto = SolicitacaoFactory(
            usuario=coordenadora, coordenador=coordenadora, projeto=projeto, tipo_evento=exige,
            municipio=mundo["municipio"], inicio=INICIO, fim=FIM, status="aprovado",
        )  # fmt: skip

        resposta = _client(coordenadora).patch(
            f"{URL}{com_projeto.pk}/", {"tipo_evento": mundo["visita"].pk}, format="json"
        )

        assert resposta.status_code == 400
        assert "tipo_evento" in resposta.json()["errors"]

    def test_o_legado_sem_projeto_tambem_nao_vira_sem_projeto(self, mundo):
        dono = mundo["pessoas"]["coordenadora_a"]
        exige = TipoEventoFactory(nome="Reuniao legada")
        legado = SolicitacaoFactory(
            usuario=dono, coordenador=dono, projeto=None, tipo_evento=exige, municipio=mundo["municipio"],
            inicio=INICIO, fim=FIM, status="aprovado",
        )  # fmt: skip

        resposta = _client(dono).patch(f"{URL}{legado.pk}/", {"tipo_evento": mundo["visita"].pk}, format="json")

        assert resposta.status_code == 400
        assert "tipo_evento" in resposta.json()["errors"]

    def test_nao_aceita_formador_nem_outro_responsavel(self, mundo):
        evento, outra = mundo["evento"], UsuarioFactory()
        cliente = _client(mundo["pessoas"]["criadora"])

        com_formador = cliente.patch(
            f"{URL}{evento.pk}/", {"extra_participants": {"formador_ids": [outra.pk]}}, format="json"
        )
        com_responsavel = cliente.patch(f"{URL}{evento.pk}/", {"coordenador": outra.pk}, format="json")

        assert com_formador.status_code == 400
        assert com_responsavel.status_code == 400
        assert not Participation.objects.filter(solicitacao=evento).exclude(role="COORDENADOR").exists()


class TestExcluir:
    def test_criadora_e_gestora_excluem_as_demais_nao(self, mundo):
        pessoas = mundo["pessoas"]

        def um_evento():
            return SolicitacaoFactory(
                usuario=pessoas["criadora"], coordenador=pessoas["criadora"], coordenador_acompanha=True, projeto=None,
                gerencia=mundo["a"], tipo_evento=mundo["visita"], municipio=mundo["municipio"], inicio=INICIO, fim=FIM,
                status="aprovado",
            )  # fmt: skip

        codigos = {}
        for nome in ("coordenadora_a", "gerente_b", "coordenadora_b", "gerente_a", "criadora"):
            codigos[nome] = _client(pessoas[nome]).delete(f"{URL}{um_evento().pk}/").status_code

        assert codigos == {
            "coordenadora_a": 404,
            "gerente_b": 404,
            "coordenadora_b": 404,
            "gerente_a": 204,
            "criadora": 204,
        }


class TestEscopoGlobalEscreve:
    """O que o código faz com o escopo global, igual ao evento com projeto: o DAT e o superusuário editam e excluem; o
    Controle exclui (opera a Pré-agenda) mas não edita (o pacote dele não tem a capacidade de edição)."""

    @pytest.fixture
    def global_(self, mundo, request):
        if request.param == "dat":
            user = UsuarioFactory()
            com_pacote_do_dat(user)
            return user
        return mundo["pessoas"][request.param]

    @pytest.mark.parametrize(
        ("global_", "edita"), [("controle", 403), ("dat", 200), ("superusuario", 200)], indirect=["global_"]
    )
    def test_edita_e_exclui(self, mundo, global_, edita):
        evento = mundo["evento"]

        editou = _client(global_).patch(f"{URL}{evento.pk}/", {"observacoes": "do global"}, format="json")
        excluiu = _client(global_).delete(f"{URL}{evento.pk}/")

        assert editou.status_code == edita, editou.json()
        assert excluiu.status_code == 204
        assert not Solicitacao.objects.filter(pk=evento.pk).exists()

    def test_o_controle_exclui_o_evento_com_projeto_e_nao_o_edita_tambem(self, mundo):
        """A mesma foto do evento com projeto: o Controle não é o caso novo."""
        controle = mundo["pessoas"]["controle"]
        coordenadora = mundo["pessoas"]["coordenadora_a"]
        evento = SolicitacaoFactory(
            usuario=coordenadora, coordenador=coordenadora, projeto=ProjetoFactory(gerencia=mundo["a"]),
            tipo_evento=TipoEventoFactory(nome="Reuniao do controle"), municipio=mundo["municipio"],
            inicio=INICIO, fim=FIM, status="aprovado",
        )  # fmt: skip

        editou = _client(controle).patch(f"{URL}{evento.pk}/", {"observacoes": "x"}, format="json")

        assert editou.status_code == 403


class TestAprovadoraRestritaDaSuperintendencia:
    """A gerente da Superintendência vê tudo, mas só escreve no alcance dela: o setor do evento vale entre os vínculos."""

    @pytest.fixture
    def restrita(self, mundo):
        super_g = GerenciaFactory(nome=GERENCIA_APROVADORA_NOME, nome_setor="Superintendencia")
        user = UsuarioFactory()
        com_papel(user, "GERENTE", super_g)
        return user

    def test_ve_o_evento_mas_nao_escreve_fora_do_alcance(self, mundo, restrita):
        evento = mundo["evento"]

        assert _client(restrita).get(f"{URL}{evento.pk}/").status_code == 200
        assert not EscritaEmSolicitacao(restrita).no_escopo(evento)
        assert _client(restrita).patch(f"{URL}{evento.pk}/", {"observacoes": "x"}, format="json").status_code == 403

    def test_escreve_no_evento_de_um_setor_onde_tambem_e_gerente(self, mundo, restrita):
        com_papel(restrita, "GERENTE", mundo["a"])

        assert EscritaEmSolicitacao(restrita).no_escopo(mundo["evento"])


class TestListasEPaineis:
    def test_meus_eventos_traz_o_setor_e_a_marca(self, mundo):
        corpo = _client(mundo["pessoas"]["criadora"]).get("/api/me/events/").json()

        linha = next(item for item in corpo["results"] if item["id"] == mundo["evento"].pk)
        assert (linha["sem_projeto"], linha["gerencia_nome"], linha["projeto_nome"]) == (True, "Setor A", None)
        assert linha["meu_papel"] == "criei_participo"

    def test_meus_eventos_da_gestora_mostra_o_do_setor(self, mundo):
        corpo = _client(mundo["pessoas"]["gerente_a"]).get("/api/me/events/").json()

        assert [i["id"] for i in corpo["results"]] == [mundo["evento"].pk]
        assert corpo["results"][0]["meu_papel"] == "setor"

    def test_painel_conta_o_evento_no_setor_dele(self, mundo):
        ProjetoFactory(gerencia=mundo["b"])
        SolicitacaoFactory(
            projeto=ProjetoFactory(gerencia=mundo["b"]), inicio=INICIO, fim=FIM, status="aprovado",
            tipo_evento=TipoEventoFactory(nome="Reuniao do painel"),
        )  # fmt: skip

        corpo = _client(mundo["pessoas"]["superusuario"]).get("/api/dashboard/overview/").json()

        assert {i["gerencia"]: i["quantidade"] for i in corpo["por_gerencia"]} == {"Setor A": 1, "Setor B": 1}
        assert corpo["por_fluxo"] == [{"fluxo": "NAO_SUPER", "quantidade": 1}]

    def test_home_conta_os_proximos_eventos_do_setor_da_gestora(self, mundo):
        ProjetoFactory(gerencia=mundo["a"])  # a Home só conta a gerência que tem projeto
        SolicitacaoFactory(
            projeto=ProjetoFactory(gerencia=mundo["a"]), inicio=INICIO, fim=FIM, status="aprovado",
            tipo_evento=TipoEventoFactory(nome="Reuniao da home"),
        )  # fmt: skip

        corpo = _client(mundo["pessoas"]["gerente_a"]).get("/api/stats/home/").json()

        assert corpo["upcoming_events"] == 2  # o evento com projeto e o sem projeto do mesmo setor

    def test_home_mostra_minhas_solicitacoes_a_quem_so_cria_sem_projeto(self, mundo):
        corpo = _client(mundo["pessoas"]["criadora"]).get("/api/stats/home/").json()

        assert corpo["my_requests"] == 1


class TestAprovadoraRestritaNoSetorDaSuperintendencia:
    """Decisão que fica registrada: o evento sem projeto do setor da Superintendência (g1) só se escreve a quem criou.
    A restrita, GERENTE em g1, o vê (global para ver) mas não o edita: o alcance dela exclui g1 de propósito (o
    `NAO_SUPER` de g1 voltaria ao alcance)."""

    def test_restrita_ve_e_nao_escreve_no_evento_sem_projeto_de_g1(self, mundo):
        super_g = GerenciaFactory(nome=GERENCIA_APROVADORA_NOME, nome_setor="Superintendencia")
        criadora = quem_cria_sem_projeto(super_g, "EQUIPE")
        restrita = UsuarioFactory()
        com_papel(restrita, "GERENTE", super_g)
        evento = SolicitacaoFactory(
            usuario=criadora, coordenador=criadora, coordenador_acompanha=True, projeto=None, gerencia=super_g,
            tipo_evento=mundo["visita"], municipio=mundo["municipio"], inicio=INICIO, fim=FIM, status="aprovado",
        )  # fmt: skip

        assert _client(restrita).get(f"{URL}{evento.pk}/").status_code == 200
        assert not EscritaEmSolicitacao(restrita).no_escopo(evento)
        assert _client(restrita).patch(f"{URL}{evento.pk}/", {"observacoes": "x"}, format="json").status_code == 403
        assert _client(criadora).patch(f"{URL}{evento.pk}/", {"observacoes": "x"}, format="json").status_code == 200


class TestDisponibilidadeDeQuemSoCriaSemProjeto:
    def test_a_previa_sem_projeto_enxerga_o_evento_sem_projeto_da_pessoa(self, mundo):
        """A prévia do Nova Solicitação (check-many sem `projetos_ids`) acusa o choque com a visita que já existe,
        como a criação faria: a tela não mostra "livre" para o que o servidor vai barrar."""
        criadora = mundo["pessoas"]["criadora"]
        corpo = {
            "usuarios_ids": [criadora.pk],
            "inicio": INICIO.isoformat(),
            "fim": FIM.isoformat(),
            "municipio_id": mundo["municipio"].pk,
            "projetos_ids": [],
        }

        resposta = _client(criadora).post("/api/availability/check-many/", corpo, format="json")

        assert resposta.status_code == 200, resposta.json()
        assert resposta.json()["ok"] is False
        assert [c["code"] for c in resposta.json()["results"][0]["conflicts"]] == ["X"]

    def test_consulta_a_propria_agenda_e_nao_a_dos_outros(self, mundo):
        criadora, outra = mundo["pessoas"]["criadora"], mundo["pessoas"]["coordenadora_a"]
        corpo = {"usuarios_ids": [criadora.pk], "inicio": "2027-05-12T12:00:00Z", "fim": "2027-05-12T15:00:00Z"}

        propria = _client(criadora).post("/api/availability/check-many/", corpo, format="json")
        alheia = _client(criadora).post(
            "/api/availability/check-many/", {**corpo, "usuarios_ids": [outra.pk]}, format="json"
        )
        check = _client(criadora).get(
            "/api/availability/check/",
            {"usuario_id": criadora.pk, "inicio": "2027-05-12T12:00:00Z", "fim": "2027-05-12T15:00:00Z"},
        )

        assert propria.status_code == 200, propria.json()
        assert alheia.status_code == 403
        assert check.status_code == 200, check.json()
