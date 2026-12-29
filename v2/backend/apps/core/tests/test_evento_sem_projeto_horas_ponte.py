"""
Eventos sem projeto (contrato de 17/12/2026): FORA das horas do pagamento e FORA da ponte da planilha.

O evento sem projeto (visita comercial e afins) não é formação: não conta na CH nem no ranking de formadores e não sai
pela ponte do projeto.planilha (nem na aba "Outros"). O evento legado sem projeto (importadores) segue como hoje: conta
na CH e vai para "Outros". A Grade continua mostrando a pessoa ocupada no dia.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false

from __future__ import annotations

from datetime import date, datetime
from zoneinfo import ZoneInfo

from django.core.cache import cache
from rest_framework.test import APIClient

import pytest

from apps.core.models import Participation, Solicitacao
from apps.core.services.config_service import bust_cfg
from apps.core.services.horas_formacao import horas_formacao, ocupacoes_aprovadas
from apps.core.services.monthly_grid_service import build_monthly_grid
from apps.core.tests.factories import (
    GerenciaFactory,
    MunicipioFactory,
    ProjetoFactory,
    SolicitacaoFactory,
    TipoEventoFactory,
    UsuarioFactory,
    com_papel,
    liga_evento_sem_projeto,
)

pytestmark = pytest.mark.django_db

TZ = ZoneInfo("America/Fortaleza")
DIA = date(2027, 3, 10)
SENHA = "senha-de-maquina-so-de-teste-0123456789"


@pytest.fixture(autouse=True)
def _ambiente(settings):
    settings.AVAILABILITY_DAILY_LIMIT_HOURS = 8
    settings.PONTE_PLANILHA_TOKEN = SENHA
    bust_cfg("availability")
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def setor():
    return GerenciaFactory(nome_setor="Setor da Visita")


@pytest.fixture
def pessoa(setor):
    """Coordenadora do setor, com a capacidade de criar evento sem projeto pela função dela."""
    liga_evento_sem_projeto(setor, "COORDENADOR")
    usuario = UsuarioFactory(first_name="Bia", last_name="Visitadora", cpf="22222222222")
    com_papel(usuario, "COORDENADOR", setor)
    return usuario


def _quando(hora: int) -> datetime:
    return datetime(DIA.year, DIA.month, DIA.day, hora, 0, tzinfo=TZ)


@pytest.fixture
def visita(setor, pessoa):
    """Evento sem projeto (4 h, 8h às 12h), aprovado, em que `pessoa` é a responsável que acompanha."""
    tipo = TipoEventoFactory(nome="Visita comercial", exige_projeto=False)
    s = SolicitacaoFactory(
        usuario=pessoa,
        coordenador=pessoa,
        coordenador_acompanha=True,
        projeto=None,
        gerencia=setor,
        tipo_evento=tipo,
        municipio=MunicipioFactory(nome="Crato", uf="CE"),
        inicio=_quando(8),
        fim=_quando(12),
        status="aprovado",
    )
    Participation.objects.create(solicitacao=s, usuario=pessoa, role="COORDENADOR")
    return s


def _legado_com_formador(formador, hora_ini=13, hora_fim=16) -> Solicitacao:
    s = SolicitacaoFactory(
        projeto=None,
        municipio=MunicipioFactory(nome="Iguatu", uf="CE"),
        tipo_evento=TipoEventoFactory(nome="Presencial"),
        inicio=_quando(hora_ini),
        fim=_quando(hora_fim),
        status="aprovado",
    )
    Participation.objects.create(solicitacao=s, usuario=formador, role="FORMADOR")
    return s


class TestHoras:
    def test_o_evento_sem_projeto_nao_conta_a_ch_de_quem_acompanha(self, pessoa, visita):
        horas = horas_formacao([pessoa.pk], de=date(2027, 3, 1), ate=date(2027, 3, 31))

        assert (horas[pessoa.pk].total, horas[pessoa.pk].por_dia) == (0.0, {})
        assert ocupacoes_aprovadas(de=date(2027, 3, 1), ate=date(2027, 3, 31), usuario_ids=[pessoa.pk]) == {}

    def test_o_evento_sem_projeto_nao_conta_nem_do_formador_quando_ha(self, pessoa, visita):
        # Mesmo que alguém grave um formador no evento (por fora da API), ele não é formação.
        outro = UsuarioFactory()
        Participation.objects.create(solicitacao=visita, usuario=outro, role="FORMADOR")

        horas = horas_formacao([outro.pk], de=date(2027, 3, 1), ate=date(2027, 3, 31))

        assert horas[outro.pk].total == 0.0

    def test_o_legado_sem_projeto_continua_contando(self, pessoa, visita):
        legado = _legado_com_formador(pessoa)

        horas = horas_formacao([pessoa.pk], de=date(2027, 3, 1), ate=date(2027, 3, 31))

        assert horas[pessoa.pk].total == 3.0
        assert legado.gerencia_id is None

    def test_o_ranking_de_formadores_nao_conta(self, pessoa, visita):
        """O ranking lê a mesma população da CH (`ocupacoes_aprovadas`)."""
        ocupacoes = ocupacoes_aprovadas(de=date(2027, 3, 1), ate=date(2027, 3, 31))

        assert (pessoa.pk, visita.pk) not in ocupacoes

    def test_a_grade_mostra_a_pessoa_ocupada_e_sem_horas(self, setor, pessoa, visita):
        grade = build_monthly_grid(year=2027, month=3, role="COORDENADOR", gerencia_id=setor.pk, para=None)

        linha = next(i for i, p in enumerate(grade["people"]) if p["id"] == pessoa.pk)
        assert grade["cells"][linha][DIA.day - 1] == "E"
        assert grade["people"][linha]["ch_month"] == 0.0
        assert grade["people"][linha]["ch_year"] == 0.0


class TestPonte:
    def _ler(self, aba):
        resposta = APIClient().get("/api/ponte-planilha/agenda/", {"sheet": aba}, HTTP_AUTHORIZATION=f"Bearer {SENHA}")
        assert resposta.status_code == 200, resposta.content
        return {linha["ID Sistema"] for linha in resposta.json()}

    def test_o_evento_sem_projeto_nao_sai_em_aba_nenhuma(self, pessoa, visita):
        legado = _legado_com_formador(pessoa)
        for aba in ("Super", "Vidas", "Brincando", "ACerta", "Fluir", "Outros"):
            assert str(visita.pk) not in self._ler(aba), aba
        assert str(legado.pk) in self._ler("Outros")

    def test_o_resumo_da_ponte_nao_conta_o_evento_sem_projeto(self, pessoa, visita):
        import json

        resposta = APIClient().get(
            "/api/ponte-planilha/agenda/", {"sheet": "Outros"}, HTTP_AUTHORIZATION=f"Bearer {SENHA}"
        )

        assert json.loads(resposta["X-Ponte-Resumo"])["eventos"] == 0
