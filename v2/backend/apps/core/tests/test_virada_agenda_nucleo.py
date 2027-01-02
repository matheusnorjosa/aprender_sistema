"""
Virada de ano (PR 3 de 7): o que o núcleo ganhou para a agenda (bloqueio, deslocamento e Grade).

- `mes_visivel(user, ano, mes)`: a Grade trava o mês consultado. Quem não é do histórico só abre os meses do primeiro ano
  visível em diante (o ano vigente e, na carência, o anterior); o mês que acaba antes do primeiro dia visível é histórico.
  Paridade com o `Q` do banco: um bloqueio que começa no primeiro e no último dia do mês é visível se e só se o mês é.
- `janela_visivel(user)`: as duas datas que o escopo da trilha compara como texto (o primeiro dia visível e o dia em
  que a cláusula da virada começa). `None` para quem vê tudo.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false

from __future__ import annotations

import calendar
from datetime import date, datetime, timedelta, timezone

from django.contrib.auth.models import AnonymousUser
from django.core.cache import cache

import pytest

from apps.core.models import AvailabilityBlock, Deslocamento
from apps.core.services import visibilidade_ano as va
from apps.core.tests.factories import UsuarioFactory, com_pacote_do_controle, com_pacote_do_dat
from apps.core.tests.virada_apoio import UTC, em, gravar_config, hoje

pytestmark = pytest.mark.django_db

# "hoje" nas fronteiras: antes do ano novo, carência, véspera e dia do corte padrão, e já fechado.
DIAS = [
    (2026, 12, 22),
    (2026, 12, 31),
    (2027, 1, 1),
    (2027, 1, 31),
    (2027, 2, 1),
    (2027, 2, 15),
    (2028, 1, 1),
]


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def ligada(settings):
    settings.VIRADA_DE_ANO_ATIVA = True
    gravar_config(ativo=True, historico_liberada=True)


@pytest.fixture
def dat():
    usuario = UsuarioFactory()
    com_pacote_do_dat(usuario)
    return usuario


@pytest.fixture
def controle():
    usuario = UsuarioFactory()
    com_pacote_do_controle(usuario)
    return usuario


def _primeiro_ano_visivel_independente(dia: tuple[int, int, int]) -> int:
    """O oráculo, escrito aqui da spec e não do código: o ano de hoje, ou o anterior até 31/01."""
    ano, mes, _ = dia
    return ano - 1 if mes == 1 else ano


class TestMesVisivel:
    @pytest.mark.parametrize("dia", DIAS)
    def test_o_controle_so_abre_os_meses_do_primeiro_ano_visivel_em_diante(self, ligada, controle, dia):
        primeiro = _primeiro_ano_visivel_independente(dia)
        with hoje(*dia):
            for ano in range(primeiro - 2, primeiro + 3):
                for mes in range(1, 13):
                    assert va.mes_visivel(controle, ano, mes) is (ano >= primeiro), (dia, ano, mes)

    @pytest.mark.parametrize("dia", DIAS)
    def test_o_dat_e_o_superusuario_abrem_qualquer_mes(self, ligada, dat, dia):
        super_ = UsuarioFactory(is_superuser=True)
        with hoje(*dia):
            for quem in (dat, super_):
                assert all(va.mes_visivel(quem, ano, mes) for ano in (2020, 2025, 2026, 2027) for mes in (1, 6, 12))

    def test_desligado_ninguem_e_barrado_nem_o_anonimo_nem_o_nulo(self, settings, controle):
        settings.VIRADA_DE_ANO_ATIVA = False
        with hoje(2027, 2, 15):
            for quem in (controle, AnonymousUser(), None):
                assert va.mes_visivel(quem, 2020, 1) is True

    def test_com_o_mestre_ligado_e_o_campo_ativo_desligado_ninguem_e_barrado(self, settings, controle):
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=False)
        with hoje(2027, 2, 15):
            assert va.mes_visivel(controle, 2020, 1) is True

    def test_o_anonimo_e_o_nulo_so_veem_o_corrente_ligado(self, ligada):
        with hoje(2027, 2, 15):
            for quem in (AnonymousUser(), None):
                assert va.mes_visivel(quem, 2026, 12) is False
                assert va.mes_visivel(quem, 2027, 1) is True

    def test_segue_o_ano_fixado_e_o_corte_configurado(self, settings, controle):
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, corte="2027-01-06", historico_liberada=True)
        with hoje(2027, 1, 5, 23, 59):
            assert va.mes_visivel(controle, 2026, 12) is True  # ainda na carência
        with hoje(2027, 1, 6, 0, 0):
            assert va.mes_visivel(controle, 2026, 12) is False  # dia do corte
        gravar_config(ativo=True, ano_fixado=2026, historico_liberada=True)
        with hoje(2027, 2, 15):
            assert va.mes_visivel(controle, 2026, 12) is True  # o ano fixado vira o vigente
            assert va.mes_visivel(controle, 2025, 12) is False

    @pytest.mark.parametrize("dia", DIAS)
    def test_paridade_com_o_q_do_banco(self, ligada, controle, dia):
        """Um bloqueio e um deslocamento que começam no primeiro dia do mês, e outros no último, são visíveis para quem
        não é do histórico exatamente quando o mês é. Mutante: um mês que acaba um dia antes do primeiro dia visível."""
        dono = UsuarioFactory()
        achados: dict[tuple[int, int, str], tuple[AvailabilityBlock, Deslocamento]] = {}
        for ano in range(2024, 2030):
            for mes in (1, 2, 11, 12):
                for ponta, dia_do_mes in (("primeiro", 1), ("ultimo", calendar.monthrange(ano, mes)[1])):
                    inicio = em(ano, mes, dia_do_mes, 9)
                    bloqueio = AvailabilityBlock.objects.create(
                        usuario=dono, inicio=inicio, fim=em(ano, mes, dia_do_mes, 10), tipo="T"
                    )
                    desloc = Deslocamento.objects.create(
                        usuario=dono,
                        origem="A",
                        destino="B",
                        start_date=date(ano, mes, dia_do_mes),
                        end_date=date(ano, mes, dia_do_mes),
                    )
                    achados[(ano, mes, ponta)] = (bloqueio, desloc)
        with hoje(*dia):
            vistos_b = set(
                AvailabilityBlock.objects.filter(va.q_visivel_datado(controle, "inicio")).values_list("pk", flat=True)
            )
            vistos_d = set(
                Deslocamento.objects.filter(va.q_visivel_data(controle, "start_date")).values_list("pk", flat=True)
            )
            for (ano, mes, ponta), (bloqueio, desloc) in achados.items():
                # só o "primeiro dia do mês" decide a paridade; o "último dia" de dezembro cai no ano que some
                esperado = va.mes_visivel(controle, ano, mes)
                assert (bloqueio.pk in vistos_b) is esperado, (dia, ano, mes, ponta)
                assert (desloc.pk in vistos_d) is esperado, (dia, ano, mes, ponta)


class TestJanelaVisivel:
    def test_quem_ve_tudo_nao_tem_janela(self, ligada, dat):
        with hoje(2027, 2, 15):
            assert va.janela_visivel(dat) is None
            assert va.janela_visivel(UsuarioFactory(is_superuser=True)) is None

    def test_desligado_ninguem_tem_janela(self, settings, controle):
        settings.VIRADA_DE_ANO_ATIVA = False
        with hoje(2027, 2, 15):
            assert va.janela_visivel(controle) is None
            assert va.janela_visivel(None) is None

    @pytest.mark.parametrize(
        ("dia", "primeiro", "clausula"),
        [
            ((2027, 2, 15), date(2027, 1, 1), date(2026, 12, 31)),
            ((2027, 1, 31), date(2026, 1, 1), date(2025, 12, 31)),  # carência: o ano anterior vale
            ((2026, 12, 22), date(2026, 1, 1), date(2025, 12, 31)),  # antes do ano novo: ainda é o vigente
            ((2028, 1, 1), date(2027, 1, 1), date(2026, 12, 31)),
        ],
    )
    def test_o_corrente_tem_as_duas_datas(self, ligada, controle, dia, primeiro, clausula):
        with hoje(*dia):
            janela = va.janela_visivel(controle)
            assert janela is not None
            assert (janela.primeiro, janela.clausula) == (primeiro, clausula)

    def test_o_anonimo_so_ve_o_corrente_ligado(self, ligada):
        with hoje(2027, 2, 15):
            janela = va.janela_visivel(AnonymousUser())
            assert janela is not None and janela.primeiro == date(2027, 1, 1)


class TestDataQueNaoCabeNoCalendario:
    """Data aware nos extremos (ano 0001, ou 9999 com fuso de -12h) levanta `OverflowError` em `astimezone`: a falta de dado
    nega. Para quem não é do histórico o registro é histórico (recusa), nunca 500; quem é do histórico segue como hoje.
    """

    EXTREMOS = [
        datetime(1, 1, 1, tzinfo=UTC),
        datetime(9999, 12, 31, 23, 59, 59, tzinfo=timezone(timedelta(hours=-12))),
    ]

    @pytest.mark.parametrize("extremo", EXTREMOS)
    def test_e_historico_para_quem_nao_e_do_historico(self, ligada, controle, extremo):
        with hoje(2027, 2, 15):
            assert va.historico_so_leitura(controle, extremo) is True
            # o `fim` extremo, com o `inicio` na faixa da cláusula da virada (31/12): só aí o `fim` é lido
            assert va.historico_so_leitura(controle, em(2026, 12, 31, 22), extremo) is True
            assert va.historico_so_leitura(controle, em(2027, 3, 1), extremo) is False  # corrente: o `fim` nem é lido
            assert va.historico_so_leitura_em_lote(controle)(extremo, None) is True

    @pytest.mark.parametrize("extremo", EXTREMOS)
    def test_quem_e_do_historico_nao_e_recusado(self, ligada, dat, extremo):
        with hoje(2027, 2, 15):
            assert va.historico_so_leitura(dat, extremo) is False
            assert va.historico_so_leitura_em_lote(dat)(extremo, None) is False
