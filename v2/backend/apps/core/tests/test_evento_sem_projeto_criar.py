"""
Eventos sem projeto (contrato de 17/12/2026): CRIAR.

Quem cria: só quem tem a capacidade `create_solicitation_without_project` (ligada à função na tela Funções), com um
TIPO de evento que não exige projeto (`TipoEvento.exige_projeto=False`). O evento nasce aprovado, do setor de quem
criou, com quem criou como responsável. Tipo de formação nunca fica sem projeto.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false

from __future__ import annotations

from datetime import datetime
from datetime import timezone as dt_timezone

from django.core.cache import cache
from rest_framework.test import APIClient

import pytest

from apps.core.models import AuditLog, Participation, Solicitacao
from apps.core.tests.factories import (
    GerenciaFactory,
    MunicipioFactory,
    ProjetoFactory,
    TipoEventoFactory,
    UsuarioFactory,
    com_papel,
    liberar_par,
    liga_evento_sem_projeto,
    quem_cria_sem_projeto,
)

pytestmark = pytest.mark.django_db

URL = "/api/solicitacoes/"
LOTE = "/api/solicitacoes/lote/"
INICIO = datetime(2027, 4, 12, 12, 0, tzinfo=dt_timezone.utc)
FIM = datetime(2027, 4, 12, 15, 0, tzinfo=dt_timezone.utc)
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
def setor():
    return GerenciaFactory(nome_setor="Setor da Visita")


@pytest.fixture
def municipio():
    return MunicipioFactory(nome="Sobral", uf="CE")


@pytest.fixture
def visita():
    return TipoEventoFactory(nome="Visita comercial", exige_projeto=False)


@pytest.fixture
def criadora(setor):
    return quem_cria_sem_projeto(setor, "EQUIPE", first_name="Ana", last_name="Criadora")


def _corpo(municipio, tipo, **extra):
    corpo = {
        "municipio": municipio.pk,
        "tipo_evento": tipo.pk,
        "inicio": INICIO.isoformat(),
        "fim": FIM.isoformat(),
    }
    corpo.update(extra)
    return corpo


def _erros(resposta) -> dict:
    return resposta.json()["errors"]


class TestCriarSemProjeto:
    def test_nasce_aprovado_do_setor_de_quem_criou_e_deixa_registro(self, criadora, setor, municipio, visita):
        resposta = _client(criadora).post(URL, _corpo(municipio, visita), format="json")

        assert resposta.status_code == 201, resposta.json()
        evento = Solicitacao.objects.get(pk=resposta.json()["id"])
        assert (evento.status, evento.projeto_id, evento.gerencia_id) == ("aprovado", None, setor.pk)
        assert (evento.usuario_id, evento.coordenador_id, evento.coordenador_acompanha) == (
            criadora.pk,
            criadora.pk,
            True,
        )
        assert list(Participation.objects.filter(solicitacao=evento).values_list("usuario_id", "role")) == [
            (criadora.pk, "COORDENADOR")
        ]
        corpo = resposta.json()
        assert (corpo["sem_projeto"], corpo["gerencia"], corpo["gerencia_nome"]) == (True, setor.pk, "Setor da Visita")
        assert (corpo["tipo_evento_exige_projeto"], corpo["projetos"], corpo["projeto"]) == (False, [], None)
        log = AuditLog.objects.get(model_name="Solicitacao", action=AuditLog.Action.CREATE)
        assert log.usuario_id == criadora.pk
        assert log.details["solicitacao_id"] == evento.pk
        assert (log.details["sem_projeto"], log.details["gerencia_id"]) == (True, setor.pk)

    def test_lote_cria_e_marca_o_lote(self, criadora, setor, municipio, visita):
        resposta = _client(criadora).post(LOTE, {"eventos": [_corpo(municipio, visita)]}, format="json")

        assert resposta.status_code == 201, resposta.json()
        evento = Solicitacao.objects.get(pk=resposta.json()["eventos"][0]["id"])
        assert (evento.status, evento.gerencia_id) == ("aprovado", setor.pk)
        log = AuditLog.objects.get(model_name="Solicitacao", action=AuditLog.Action.CREATE)
        assert (log.details["sem_projeto"], log.details["lote"]) == (True, True)

    def test_projeto_nulo_vale_como_ausente(self, criadora, municipio, visita):
        resposta = _client(criadora).post(URL, _corpo(municipio, visita, projeto=None, projeto_2=None), format="json")

        assert resposta.status_code == 201, resposta.json()

    @pytest.mark.parametrize("campo", ["projeto", "projeto_2", "projeto_3"])
    def test_projeto_enviado_da_400(self, criadora, setor, municipio, visita, campo):
        projeto = ProjetoFactory(gerencia=setor)

        resposta = _client(criadora).post(URL, _corpo(municipio, visita, **{campo: projeto.pk}), format="json")

        assert resposta.status_code == 400
        assert _erros(resposta)[campo] == [NAO_LEVA_PROJETO]
        assert not Solicitacao.objects.exists()

    def test_municipio_continua_obrigatorio(self, criadora, municipio, visita):
        corpo = _corpo(municipio, visita)
        del corpo["municipio"]

        resposta = _client(criadora).post(URL, corpo, format="json")

        assert resposta.status_code == 400
        assert _erros(resposta)["municipio"] == ["Informe o município do evento."]

    @pytest.mark.parametrize("nome", ["Presencial", "Online", "Workshop", "workshop ", "ONLINE"])
    def test_tipo_de_formacao_nunca_fica_sem_projeto(self, criadora, setor, municipio, nome):
        """A flag errada (acerto por fora do admin) não abre a Superintendência: a formação segue como tipo que leva
        projeto, para quem tem a capacidade de sempre, e o evento sem projeto de formação não existe."""
        com_papel(criadora, "COORDENADOR", setor)  # as duas capacidades: o erro é do projeto, não da permissão
        tipo = TipoEventoFactory(nome=nome, exige_projeto=False)

        sem_projeto = _client(criadora).post(URL, _corpo(municipio, tipo, coordenador_acompanha=False), format="json")

        assert sem_projeto.status_code == 400
        assert _erros(sem_projeto)["projeto"] == ["Informe o projeto do evento."]
        assert not Solicitacao.objects.exists()

    def test_tipo_de_formacao_com_a_flag_errada_segue_criando_com_projeto(self, criadora, setor, municipio):
        com_papel(criadora, "COORDENADOR", setor)
        projeto = ProjetoFactory(gerencia=setor)
        liberar_par(municipio, projeto)
        tipo = TipoEventoFactory(nome="Presencial", exige_projeto=False)
        corpo = _corpo(municipio, tipo, projeto=projeto.pk, coordenador_acompanha=False, encontro="3")

        resposta = _client(criadora).post(URL, corpo, format="json")

        assert resposta.status_code == 201, resposta.json()
        assert resposta.json()["tipo_evento_exige_projeto"] is True
        assert resposta.json()["sem_projeto"] is False

    def test_quem_so_tem_a_capacidade_nova_nao_cria_formacao(self, criadora, municipio):
        tipo = TipoEventoFactory(nome="Online", exige_projeto=False)

        resposta = _client(criadora).post(URL, _corpo(municipio, tipo), format="json")

        assert resposta.status_code == 403
        assert not Solicitacao.objects.exists()

    def test_so_quem_cria_participa(self, criadora, municipio, visita):
        outra = UsuarioFactory()
        corpo = _corpo(municipio, visita, extra_participants={"formador_ids": [outra.pk]})

        resposta = _client(criadora).post(URL, corpo, format="json")

        assert resposta.status_code == 400
        assert "extra_participants" in _erros(resposta)
        assert not Solicitacao.objects.exists()

    def test_responsavel_e_quem_cria(self, criadora, municipio, visita):
        outra = UsuarioFactory()

        recusado = _client(criadora).post(URL, _corpo(municipio, visita, coordenador=outra.pk), format="json")
        aceito = _client(criadora).post(URL, _corpo(municipio, visita, coordenador=criadora.pk), format="json")

        assert recusado.status_code == 400
        assert "coordenador" in _erros(recusado)
        assert aceito.status_code == 201, aceito.json()

    def test_nao_pergunta_se_vai_avaliar_formador(self, criadora, municipio, visita):
        resposta = _client(criadora).post(URL, _corpo(municipio, visita, pretende_avaliar_formador=True), format="json")

        assert resposta.status_code == 400
        assert not Solicitacao.objects.exists()

    def test_gerencia_enviada_com_tipo_que_exige_projeto_da_400(self, setor, municipio):
        coordenadora = UsuarioFactory()
        com_papel(coordenadora, "COORDENADOR", setor)
        projeto = ProjetoFactory(gerencia=setor)
        liberar_par(municipio, projeto)
        tipo = TipoEventoFactory(nome="Reuniao com projeto")

        resposta = _client(coordenadora).post(
            URL,
            _corpo(municipio, tipo, projeto=projeto.pk, gerencia=setor.pk, coordenador_acompanha=False),
            format="json",
        )

        assert resposta.status_code == 400
        assert "gerencia" in _erros(resposta)

    def test_choque_de_horario_com_evento_sem_projeto_sempre_barra(self, criadora, municipio, visita):
        primeiro = _client(criadora).post(URL, _corpo(municipio, visita), format="json")
        segundo = _client(criadora).post(URL, _corpo(municipio, visita), format="json")

        assert primeiro.status_code == 201
        assert segundo.status_code in (400, 409)
        assert segundo.json()["code"] == "availability_conflict"
        assert Solicitacao.objects.count() == 1


class TestSetorDoEvento:
    def test_uma_lotacao_vira_o_setor_sozinha(self, criadora, setor, municipio, visita):
        resposta = _client(criadora).post(URL, _corpo(municipio, visita), format="json")

        assert resposta.json()["gerencia"] == setor.pk

    def test_varias_lotacoes_exigem_a_escolha(self, criadora, setor, municipio, visita):
        outro = GerenciaFactory(nome_setor="Outro Setor")
        liga_evento_sem_projeto(outro, "EQUIPE")
        com_papel(criadora, "EQUIPE", outro)

        sem_escolha = _client(criadora).post(URL, _corpo(municipio, visita), format="json")
        com_escolha = _client(criadora).post(URL, _corpo(municipio, visita, gerencia=outro.pk), format="json")

        assert sem_escolha.status_code == 400
        assert "gerencia" in _erros(sem_escolha)
        assert com_escolha.status_code == 201, com_escolha.json()
        assert com_escolha.json()["gerencia"] == outro.pk

    def test_setor_fora_das_lotacoes_da_400(self, criadora, municipio, visita):
        alheio = GerenciaFactory(nome_setor="Setor Alheio")

        resposta = _client(criadora).post(URL, _corpo(municipio, visita, gerencia=alheio.pk), format="json")

        assert resposta.status_code == 400
        assert "gerencia" in _erros(resposta)
        assert not Solicitacao.objects.exists()

    def test_vinculo_encerrado_ou_gerencia_inativa_nao_vira_opcao(self, criadora, setor, municipio, visita):
        encerrada = GerenciaFactory(nome_setor="Setor Encerrado")
        com_papel(criadora, "FORMADOR", encerrada, valid_to=datetime(2026, 1, 1).date())
        inativa = GerenciaFactory(nome_setor="Setor Inativo", ativo=False)
        com_papel(criadora, "COORDENADOR", inativa)

        for gerencia in (encerrada, inativa):
            resposta = _client(criadora).post(URL, _corpo(municipio, visita, gerencia=gerencia.pk), format="json")
            assert resposta.status_code == 400, gerencia.nome_setor
            assert "gerencia" in _erros(resposta)
        assert not Solicitacao.objects.exists()

    def test_sem_nenhuma_lotacao_nao_ha_setor(self, municipio, visita):
        # Superusuário sem lotação escolhe; quem só tem a capacidade por uma função e foi desligado não tem setor.
        gerencia = GerenciaFactory()
        liga_evento_sem_projeto(gerencia, "EQUIPE")
        sem_vinculo = UsuarioFactory()

        resposta = _client(sem_vinculo).post(URL, _corpo(municipio, visita), format="json")

        assert resposta.status_code == 403  # sem lotação, sem a capacidade

    def test_superusuario_escolhe_qualquer_setor_ativo(self, municipio, visita):
        alvo = GerenciaFactory(nome_setor="Setor Qualquer")
        GerenciaFactory(nome_setor="Setor Outro")
        inativo = GerenciaFactory(nome_setor="Setor Desligado", ativo=False)
        su = UsuarioFactory(superuser=True)

        sem_escolha = _client(su).post(URL, _corpo(municipio, visita), format="json")
        inativo_escolhido = _client(su).post(URL, _corpo(municipio, visita, gerencia=inativo.pk), format="json")
        escolhido = _client(su).post(URL, _corpo(municipio, visita, gerencia=alvo.pk), format="json")

        assert sem_escolha.status_code == 400
        assert inativo_escolhido.status_code == 400
        assert escolhido.status_code == 201, escolhido.json()
        assert escolhido.json()["gerencia"] == alvo.pk


class TestCapacidadeNoSetorEscolhido:
    """A capacidade vale por função de um setor: o evento só nasce no setor onde a função da pessoa a tem (S1-RBAC-01).

    A criadora tem a capacidade como EQUIPE do setor A e um vínculo sem ela (FORMADOR) no setor B.
    """

    @pytest.fixture
    def setor_b(self, criadora):
        b = GerenciaFactory(nome_setor="Setor B Sem Capacidade")
        com_papel(criadora, "FORMADOR", b)
        return b

    def test_no_setor_sem_a_capacidade_da_403_e_no_setor_com_ela_da_201(
        self, criadora, setor, setor_b, municipio, visita
    ):
        em_b = _client(criadora).post(URL, _corpo(municipio, visita, gerencia=setor_b.pk), format="json")
        assert em_b.status_code == 403
        assert not Solicitacao.objects.exists()

        em_a = _client(criadora).post(URL, _corpo(municipio, visita, gerencia=setor.pk), format="json")
        assert em_a.status_code == 201, em_a.json()
        assert em_a.json()["gerencia"] == setor.pk

    def test_sem_escolha_o_setor_com_a_capacidade_vale_sozinho(self, criadora, setor, setor_b, municipio, visita):
        resposta = _client(criadora).post(URL, _corpo(municipio, visita), format="json")

        assert resposta.status_code == 201, resposta.json()
        assert resposta.json()["gerencia"] == setor.pk

    def test_lote_misto_nao_cria_nenhum(self, criadora, setor, setor_b, municipio, visita):
        itens = [_corpo(municipio, visita, gerencia=setor.pk), _corpo(municipio, visita, gerencia=setor_b.pk)]

        resposta = _client(criadora).post(LOTE, {"eventos": itens}, format="json")

        assert resposta.status_code == 403
        assert not Solicitacao.objects.exists()

    def test_o_papel_com_a_capacidade_em_outra_gerencia_nao_serve(self, criadora, setor, municipio, visita):
        """A capacidade é da função DO setor: EQUIPE no B, cuja função não a tem, não herda a do A."""
        b = GerenciaFactory(nome_setor="Setor B Tambem EQUIPE")
        com_papel(criadora, "EQUIPE", b)

        resposta = _client(criadora).post(URL, _corpo(municipio, visita, gerencia=b.pk), format="json")

        assert resposta.status_code == 403

    def test_superusuario_segue_escolhendo_qualquer_setor_ativo(self, municipio, visita):
        alvo = GerenciaFactory(nome_setor="Setor Do Superusuario")
        su = UsuarioFactory(superuser=True)
        com_papel(su, "FORMADOR", GerenciaFactory(nome_setor="Setor Do Vinculo"))

        resposta = _client(su).post(URL, _corpo(municipio, visita, gerencia=alvo.pk), format="json")

        assert resposta.status_code == 201, resposta.json()

    def test_o_me_lista_so_os_setores_onde_ela_cria(self, criadora, setor, setor_b):
        resposta = _client(criadora).get("/api/me/")

        assert [item["id"] for item in resposta.json()["lotacoes"]] == [setor.pk]


class TestCapacidadeDeCriar:
    def test_quem_so_cria_com_projeto_toma_403_no_tipo_sem_projeto(self, setor, municipio, visita):
        coordenadora = UsuarioFactory()
        com_papel(coordenadora, "COORDENADOR", setor)

        resposta = _client(coordenadora).post(URL, _corpo(municipio, visita), format="json")

        assert resposta.status_code == 403
        assert not Solicitacao.objects.exists()

    def test_quem_so_tem_a_capacidade_nova_toma_403_no_tipo_que_exige_projeto(self, criadora, setor, municipio):
        projeto = ProjetoFactory(gerencia=setor)
        liberar_par(municipio, projeto)
        tipo = TipoEventoFactory(nome="Reuniao pedagogica")
        corpo = _corpo(municipio, tipo, projeto=projeto.pk, coordenador_acompanha=False)

        avulso = _client(criadora).post(URL, corpo, format="json")
        lote = _client(criadora).post(LOTE, {"eventos": [corpo]}, format="json")

        assert avulso.status_code == 403
        assert lote.status_code == 403
        assert not Solicitacao.objects.exists()

    def test_quem_nao_tem_nenhuma_das_duas_toma_403(self, municipio, visita):
        ninguem = UsuarioFactory()

        resposta = _client(ninguem).post(URL, _corpo(municipio, visita), format="json")

        assert resposta.status_code == 403

    def test_lote_com_um_item_sem_a_capacidade_nao_cria_nenhum(self, criadora, setor, municipio, visita):
        projeto = ProjetoFactory(gerencia=setor)
        liberar_par(municipio, projeto)
        tipo = TipoEventoFactory(nome="Reuniao do lote")
        itens = [
            _corpo(municipio, visita),
            _corpo(municipio, tipo, projeto=projeto.pk, coordenador_acompanha=False),
        ]

        resposta = _client(criadora).post(LOTE, {"eventos": itens}, format="json")

        assert resposta.status_code == 403
        assert not Solicitacao.objects.exists()

    def test_o_evento_com_projeto_de_sempre_segue_igual_para_quem_tem_as_duas(self, criadora, setor, municipio):
        com_papel(criadora, "COORDENADOR", setor)
        projeto = ProjetoFactory(gerencia=setor)
        liberar_par(municipio, projeto)
        tipo = TipoEventoFactory(nome="Reuniao das duas")

        resposta = _client(criadora).post(
            URL, _corpo(municipio, tipo, projeto=projeto.pk, coordenador_acompanha=False), format="json"
        )

        assert resposta.status_code == 201, resposta.json()
        evento = Solicitacao.objects.get(pk=resposta.json()["id"])
        assert (evento.projeto_id, evento.gerencia_id, evento.status) == (projeto.pk, None, "aprovado")
        assert resposta.json()["sem_projeto"] is False

    def test_aprovadora_restrita_da_superintendencia_cria_no_setor_dela(self, municipio, visita):
        from apps.core.rbac.helpers import GERENCIA_APROVADORA_NOME

        super_g = GerenciaFactory(nome=GERENCIA_APROVADORA_NOME, nome_setor="Superintendencia")
        aprovadora = quem_cria_sem_projeto(super_g, "GERENTE")

        resposta = _client(aprovadora).post(URL, _corpo(municipio, visita), format="json")

        assert resposta.status_code == 201, resposta.json()
        assert resposta.json()["gerencia"] == super_g.pk
