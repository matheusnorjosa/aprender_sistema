"""
Núcleo da visibilidade por ano (virada de ano, PR 1): nasce DESLIGADO e não está ligado a nenhuma tela.

Desenho: `docs/specs/backend/virada-de-ano.spec.md`. O que estes testes travam, com a data simulada em
`django.utils.timezone.now` (o repositório não tem freezegun):

- o ano vigente vem do calendário de Fortaleza (31/12 às 23h30 em Fortaleza ainda é o ano velho, mesmo já sendo
  01/01 em UTC) e só o ano fixado do Config o troca, com os dois interruptores ligados;
- a carência vai até a data de corte (padrão 01/02 do ano vigente; o campo `corte` do Config a troca, só no ano em que
  cai), pela meia-noite de Fortaleza;
- o interruptor tem dois níveis (variável de ambiente e campo `ativo` do Config): desligado em qualquer um, nada
  é filtrado e ninguém é "do histórico";
- quem lê o histórico é só o superusuário e quem tem a capacidade `manage_admin_registries` (o DAT): nunca grupo, e
  nem o Controle, por liberação ou por papel (decisão de 22/12/2026, depois das 17h; não há "liberar mês");
- os `Q` valem pelo ORM, com linhas reais: a regra `>=` (o ano seguinte nunca some), a carência, o ano nulo sempre
  visível, a demanda aberta e a cláusula estreita de quem cruza a virada.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportPrivateUsage=false

from __future__ import annotations

import inspect
import logging
from datetime import date, datetime, timedelta
from typing import Any
from unittest import mock

from django.apps import apps as django_apps
from django.contrib.auth.models import AnonymousUser
from django.core.cache import cache
from django.core.exceptions import ImproperlyConfigured
from django.db.models import Q
from django.test import override_settings

import pytest

from apps.core.models import (
    AvailabilityBlock,
    Config,
    DATCompra,
    Demanda,
    Deslocamento,
    Gerencia,
    PlanoFormacoes,
    Solicitacao,
    Usuario,
)
from apps.core.services import visibilidade_ano as va
from apps.core.tests.factories import (
    GerenciaFactory,
    MunicipioFactory,
    ProjetoFactory,
    SolicitacaoFactory,
    UsuarioFactory,
    com_pacote_do_controle,
    com_pacote_do_dat,
    com_papel,
)
from apps.core.tests.virada_apoio import UTC, agora_utc, em, gravar_config, hoje
from config.settings import ler_virada_de_ano_ativa

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def ligada(settings):
    """Os dois níveis ligados (variável de ambiente e `ativo` no Config), sem ano fixado."""
    settings.VIRADA_DE_ANO_ATIVA = True
    gravar_config(ativo=True, historico_liberada=True)


@pytest.fixture
def dat() -> Usuario:
    usuario = UsuarioFactory()
    com_pacote_do_dat(usuario)
    return usuario


@pytest.fixture
def controle() -> Usuario:
    usuario = UsuarioFactory()
    com_pacote_do_controle(usuario)
    return usuario


@pytest.fixture
def gerente_da_superintendencia() -> Usuario:
    usuario = UsuarioFactory()
    com_papel(usuario, "GERENTE", GerenciaFactory(nome="SUPERINTENDENCIA", nome_setor="Superintendência"))
    return usuario


@pytest.fixture
def coordenadora() -> Usuario:
    return UsuarioFactory(groups=["Coordenador"])


def _no_controle(usuario: Usuario, papel: str, **extra: Any) -> None:
    """Vínculo de `papel` na gerência `CONTROLE`, sem o pacote do perfil: só a lotação."""
    gerencia, _ = Gerencia.objects.get_or_create(nome="CONTROLE", defaults={"nome_setor": "Controle"})
    com_papel(usuario, papel, gerencia, **extra)


# ---------------------------------------------------------------------------------------------------------------
# Interruptor
# ---------------------------------------------------------------------------------------------------------------


class TestInterruptor:
    def test_nasce_desligado(self):
        """O padrão do código é desligado: a CI e a produção só ligam por decisão. Não lê o ambiente do processo: o
        valor do `settings` é o que o parser devolve sem a variável, e sem a chave no `Config` nada liga."""
        assert ler_virada_de_ano_ativa(None) is False
        with override_settings(VIRADA_DE_ANO_ATIVA=ler_virada_de_ano_ativa(None)):
            assert va.interruptor_ligado() is False

    @pytest.mark.parametrize("valor", ["", "   ", "false", "FALSE", " 0 "])
    def test_valores_que_desligam(self, valor):
        assert ler_virada_de_ano_ativa(valor) is False

    @pytest.mark.parametrize("valor", ["true", "TRUE", " True ", "1"])
    def test_valores_que_ligam(self, valor):
        assert ler_virada_de_ano_ativa(valor) is True

    @pytest.mark.parametrize("valor", ["sim", "ture", "2", "ligado"])
    def test_valor_invalido_derruba_a_subida(self, valor):
        """Um erro de digitação no kill switch não pode ficar calado: antes de 01/02 ele não ligaria."""
        with pytest.raises(ImproperlyConfigured):
            ler_virada_de_ano_ativa(valor)

    @pytest.mark.parametrize(
        ("mestre", "ativo", "esperado"),
        [(False, False, False), (False, True, False), (True, False, False), (True, True, True)],
    )
    def test_so_filtra_com_os_dois_niveis_ligados(self, settings, mestre, ativo, esperado):
        settings.VIRADA_DE_ANO_ATIVA = mestre
        gravar_config(ativo=ativo, historico_liberada=True)
        assert va.interruptor_ligado() is esperado

    def test_sem_a_chave_no_config_fica_desligado(self, settings):
        settings.VIRADA_DE_ANO_ATIVA = True
        assert va.interruptor_ligado() is False

    def test_ativo_precisa_ser_verdadeiro_de_fato(self, settings):
        """`"false"` (texto) é verdadeiro em Python: o campo só vale se for o booleano."""
        settings.VIRADA_DE_ANO_ATIVA = True
        Config.objects.update_or_create(
            key="virada_de_ano", defaults={"value": {"ativo": "false"}, "effective_at": datetime.now(UTC)}
        )
        assert va.interruptor_ligado() is False

    def test_mestre_desligado_nem_consulta_o_config(self, settings):
        settings.VIRADA_DE_ANO_ATIVA = False
        with mock.patch.object(va, "get_cfg") as get_cfg:
            assert va.interruptor_ligado() is False
        get_cfg.assert_not_called()


# ---------------------------------------------------------------------------------------------------------------
# Ano vigente e carência
# ---------------------------------------------------------------------------------------------------------------


class TestAnoVigente:
    def test_vem_do_calendario(self, ligada):
        with hoje(2027, 6, 15):
            assert va.ano_vigente() == 2027

    def test_fronteira_do_fuso_de_fortaleza(self, ligada):
        """01/01 02h30 UTC ainda é 31/12 23h30 em Fortaleza: o ano velho. 03h30 UTC já é o ano novo."""
        with agora_utc(2027, 1, 1, 2, 30):
            assert va.ano_vigente() == 2026
        with agora_utc(2027, 1, 1, 3, 30):
            assert va.ano_vigente() == 2027

    def test_nao_depende_do_fuso_ativo(self, ligada):
        """O ano é o de Fortaleza mesmo com outro fuso ativo na requisição."""
        from django.utils import timezone

        with agora_utc(2027, 1, 1, 2, 30), timezone.override("UTC"):
            assert va.ano_vigente() == 2026

    def test_ano_fixado_vale_com_os_dois_niveis_ligados(self, settings):
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, ano_fixado=2030, historico_liberada=True)
        with hoje(2027, 6, 15):
            assert va.ano_vigente() == 2030

    def test_ano_fixado_sem_o_campo_ativo_e_ignorado(self, settings):
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=False, ano_fixado=2030)
        with hoje(2027, 6, 15):
            assert va.ano_vigente() == 2027

    def test_ano_fixado_sem_o_mestre_e_ignorado(self, settings):
        settings.VIRADA_DE_ANO_ATIVA = False
        gravar_config(ativo=True, ano_fixado=2030, historico_liberada=True)
        with hoje(2027, 6, 15):
            assert va.ano_vigente() == 2027

    @pytest.mark.parametrize("lixo", ["2030", None, True, 2030.5, [2030]])
    def test_ano_fixado_malformado_cai_no_calendario(self, settings, lixo):
        """O que está no Config é JSON livre: um valor torto não pode derrubar toda lista."""
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, ano_fixado=lixo, historico_liberada=True)
        with hoje(2027, 6, 15):
            assert va.ano_vigente() == 2027


class TestCarencia:
    @pytest.mark.parametrize(
        ("quando", "esperado"),
        [
            ((2027, 1, 1, 12), True),
            ((2027, 1, 31, 12), True),
            ((2027, 2, 15, 12), False),
            ((2027, 6, 15, 12), False),
        ],
    )
    def test_vai_ate_31_de_janeiro(self, ligada, quando, esperado):
        with hoje(*quando):
            assert va.carencia_ativa() is esperado

    def test_o_dia_31_vai_ate_a_meia_noite_de_fortaleza(self, ligada):
        """01/02 02h59 UTC é 31/01 23h59 em Fortaleza (ainda carência); 03h00 UTC já é 01/02."""
        with agora_utc(2027, 2, 1, 2, 59):
            assert va.carencia_ativa() is True
        with agora_utc(2027, 2, 1, 3, 0):
            assert va.carencia_ativa() is False

    def test_no_fim_de_dezembro_nao_ha_carencia_do_ano_que_acaba(self, ligada):
        with hoje(2026, 12, 31, 23, 59):
            assert va.carencia_ativa() is False

    def test_segue_o_ano_fixado(self, settings):
        """Fixar 2026 em fevereiro de 2027 desliga a carência (e 2026 e 2027 seguem visíveis pelo `>=`)."""
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, ano_fixado=2026, historico_liberada=True)
        with hoje(2027, 2, 15):
            assert va.ano_vigente() == 2026
            assert va.carencia_ativa() is False
        gravar_config(ativo=True, ano_fixado=2027, historico_liberada=True)
        with hoje(2027, 1, 15):
            assert va.carencia_ativa() is True


class TestCorteConfiguravel:
    """A data de corte é o primeiro dia em que o ano anterior some para quem não é do histórico (decisão de Matheus,
    #2458). O padrão é 01/02 do ano vigente (a carência de sempre, até 31/01); o campo `corte` do `Config` o troca."""

    @pytest.fixture(autouse=True)
    def _avisos_zerados(self):
        va._avisar_corte_invalido.cache_clear()
        yield
        va._avisar_corte_invalido.cache_clear()

    @pytest.fixture
    def corte_6_de_janeiro(self, settings):
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, corte="2027-01-06", historico_liberada=True)

    def test_sem_corte_o_padrao_e_primeiro_de_fevereiro_do_ano_vigente(self, ligada):
        with hoje(2027, 3, 1):
            assert va.data_de_corte() == date(2027, 2, 1)
        with hoje(2028, 1, 10):
            assert va.data_de_corte() == date(2028, 2, 1)

    def test_config_antigo_sem_a_chave_corte_usa_o_padrao(self, settings):
        """O `Config` gravado antes do campo existir (`{"ativo": true}`) segue valendo, sem aviso."""
        settings.VIRADA_DE_ANO_ATIVA = True
        Config.objects.update_or_create(
            key="virada_de_ano", defaults={"value": {"ativo": True}, "effective_at": datetime.now(UTC)}
        )
        with hoje(2027, 3, 1):
            assert va.data_de_corte() == date(2027, 2, 1)

    def test_o_corte_configurado_vale_no_ano_em_que_cai(self, corte_6_de_janeiro):
        with hoje(2027, 1, 15):
            assert va.data_de_corte() == date(2027, 1, 6)

    @pytest.mark.parametrize(
        ("quando", "esperado"),
        [
            ((2027, 1, 1, 12), True),
            ((2027, 1, 5, 23, 59), True),
            ((2027, 1, 6, 0, 0), False),
            ((2027, 1, 6, 12), False),
            ((2027, 1, 31, 12), False),
        ],
    )
    def test_a_carencia_acaba_no_dia_do_corte(self, corte_6_de_janeiro, quando, esperado):
        with hoje(*quando):
            assert va.carencia_ativa() is esperado

    def test_o_dia_do_corte_comeca_a_meia_noite_de_fortaleza(self, corte_6_de_janeiro):
        """06/01 02h59 UTC é 05/01 23h59 em Fortaleza (ainda carência); 03h00 UTC já é 06/01."""
        with agora_utc(2027, 1, 6, 2, 59):
            assert va.carencia_ativa() is True
        with agora_utc(2027, 1, 6, 3, 0):
            assert va.carencia_ativa() is False

    def test_corte_depois_de_primeiro_de_fevereiro_alonga_a_carencia(self, settings):
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, corte="2027-03-01", historico_liberada=True)
        with hoje(2027, 2, 15):
            assert va.carencia_ativa() is True
        with hoje(2027, 3, 1):
            assert va.carencia_ativa() is False

    def test_corte_em_primeiro_de_janeiro_nao_deixa_carencia(self, settings):
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, corte="2027-01-01", historico_liberada=True)
        with hoje(2027, 1, 1, 0, 0):
            assert va.carencia_ativa() is False

    def test_corte_de_outro_ano_nao_vale_e_nao_avisa(self, corte_6_de_janeiro, caplog):
        """Só vale no ano em que cai: em 2028 o padrão volta (01/02/2028), e em dezembro de 2026 ele ainda não vale."""
        with caplog.at_level(logging.WARNING, logger=va.__name__):
            with hoje(2028, 1, 15):
                assert va.data_de_corte() == date(2028, 2, 1)
                assert va.carencia_ativa() is True
            with hoje(2026, 12, 20):
                assert va.data_de_corte() == date(2026, 2, 1)
                assert va.carencia_ativa() is False
        assert caplog.records == []

    def test_configurado_em_dezembro_vale_em_janeiro(self, corte_6_de_janeiro):
        with hoje(2026, 12, 20):
            assert va.carencia_ativa() is False
        with hoje(2027, 1, 3):
            assert va.carencia_ativa() is True
        with hoje(2027, 1, 8):
            assert va.carencia_ativa() is False

    def test_segue_o_ano_fixado(self, settings):
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, ano_fixado=2028, corte="2028-01-10", historico_liberada=True)
        with hoje(2027, 6, 15):
            assert va.data_de_corte() == date(2028, 1, 10)
            assert va.carencia_ativa() is True
        gravar_config(ativo=True, ano_fixado=2027, corte="2028-01-10", historico_liberada=True)
        with hoje(2027, 6, 15):
            assert va.data_de_corte() == date(2027, 2, 1)

    @pytest.mark.parametrize(
        "lixo",
        [
            "2027-1-6",
            "20270106",
            "06/01/2027",
            "2027-02-30",
            "2027-01-06T10:00:00",
            " 2027-01-06",
            "2027-W01-3",
            "",
            20270106,
            True,
            1.5,
            ["2027-01-06"],
            {"dia": "2027-01-06"},
        ],
    )
    def test_corte_malformado_cai_no_padrao_e_avisa(self, settings, caplog, lixo):
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, corte=lixo, historico_liberada=True)
        with hoje(2027, 1, 15), caplog.at_level(logging.WARNING, logger=va.__name__):
            assert va.data_de_corte() == date(2027, 2, 1)
            assert va.carencia_ativa() is True
        avisos = [r for r in caplog.records if r.name == va.__name__ and r.levelno == logging.WARNING]
        assert len(avisos) == 1
        assert "corte" in avisos[0].getMessage()

    def test_o_aviso_diz_o_tipo_e_nunca_o_texto_digitado(self, settings, caplog):
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, corte="maria@exemplo.org", historico_liberada=True)
        with hoje(2027, 1, 15), caplog.at_level(logging.WARNING, logger=va.__name__):
            va.data_de_corte()
        mensagem = caplog.records[0].getMessage()
        assert "maria" not in mensagem and "@" not in mensagem
        assert "str" in mensagem

    def test_avisa_uma_vez_por_valor_e_nao_a_cada_leitura(self, settings, caplog):
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, corte="2027-1-6", historico_liberada=True)
        with hoje(2027, 1, 15), caplog.at_level(logging.WARNING, logger=va.__name__):
            for _ in range(5):
                va.data_de_corte()
        assert len([r for r in caplog.records if r.name == va.__name__]) == 1

    def test_corte_nulo_nao_avisa(self, settings, caplog):
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, corte=None, historico_liberada=True)
        with hoje(2027, 1, 15), caplog.at_level(logging.WARNING, logger=va.__name__):
            assert va.data_de_corte() == date(2027, 2, 1)
        assert caplog.records == []

    @pytest.mark.parametrize(("mestre", "ativo"), [(False, True), (True, False)])
    def test_desligado_o_corte_nao_muda_nada(self, settings, coordenadora, mestre, ativo):
        """Desligado em qualquer nível o `corte` do `Config` é ignorado e nenhum `Q` filtra."""
        settings.VIRADA_DE_ANO_ATIVA = mestre
        gravar_config(ativo=ativo, corte="2027-01-06", historico_liberada=True)
        SolicitacaoFactory(inicio=em(2026, 12, 10, 9), fim=em(2026, 12, 10, 11), status="aprovado")
        with hoje(2027, 1, 15):
            assert va.data_de_corte() == date(2027, 2, 1)
            assert Solicitacao.objects.filter(va.q_visivel_solicitacao(coordenadora)).count() == 1
            assert va.historico_so_leitura(coordenadora, em(2026, 12, 10)) is False

    def test_o_corte_antecipado_esconde_2026_de_quem_nao_e_do_historico(
        self, corte_6_de_janeiro, eventos, controle, coordenadora, dat
    ):
        com_2026 = CORRENTES | TODOS_DE_2026 | {"cruza_a_virada_de_2025"}
        for usuario in (controle, coordenadora):
            with hoje(2027, 1, 5, 23, 59):
                assert visiveis(eventos, usuario) == com_2026
            with hoje(2027, 1, 6, 0, 0):
                assert visiveis(eventos, usuario) == CORRENTES | {"cruza_a_virada"}
        with hoje(2027, 1, 6, 12):
            assert visiveis(eventos, dat) == set(eventos)
            assert visiveis(eventos, UsuarioFactory(superuser=True)) == set(eventos)

    def test_o_controle_nao_ve_o_historico_depois_do_corte(self, corte_6_de_janeiro, eventos, controle, coordenadora):
        with hoje(2027, 1, 6, 12):
            assert visiveis(eventos, controle) == CORRENTES | {"cruza_a_virada"}
            assert visiveis(eventos, coordenadora) == CORRENTES | {"cruza_a_virada"}

    def test_a_escrita_no_historico_segue_o_corte(self, corte_6_de_janeiro, coordenadora, controle, dat):
        """Antes do corte todos escrevem em 2026; depois, só o histórico (o DAT e o superusuário) escreve."""
        with hoje(2027, 1, 5):
            assert va.historico_so_leitura(coordenadora, em(2026, 12, 10)) is False
        with hoje(2027, 1, 6):
            assert va.historico_so_leitura(coordenadora, em(2026, 12, 10)) is True
            assert va.historico_so_leitura(controle, em(2026, 12, 10)) is True
            assert va.historico_so_leitura(dat, em(2026, 12, 10)) is False

    def test_a_impressao_de_visibilidade_muda_no_dia_do_corte(self, corte_6_de_janeiro, coordenadora):
        with hoje(2027, 1, 5):
            antes = va.impressao_visibilidade(coordenadora)
        with hoje(2027, 1, 6):
            depois = va.impressao_visibilidade(coordenadora)
        assert antes != depois


# ---------------------------------------------------------------------------------------------------------------
# Quem é de qual classe
# ---------------------------------------------------------------------------------------------------------------


class TestVeHistorico:
    def test_superusuario_ve(self, ligada):
        assert va.ve_historico(UsuarioFactory(superuser=True)) is True

    def test_dat_ve_pela_capacidade(self, ligada, dat):
        assert va.ve_historico(dat) is True

    def test_o_criterio_e_a_capacidade_de_administracao_do_dat(self, ligada):
        """O acoplamento registrado no desenho: quem receber `manage_admin_registries`, em qualquer gerência,
        passa a ver o histórico. O critério é a capacidade, não a gerência DAT nem o grupo."""
        usuario = UsuarioFactory()
        with mock.patch.object(va, "user_has_any_perm", return_value=True) as tem_capacidade:
            assert va.ve_historico(usuario) is True
        tem_capacidade.assert_called_once_with(usuario, "manage_admin_registries")

    def test_controle_nao_ve_por_capacidade(self, ligada, controle):
        """O Controle aprova, mas não tem `manage_admin_registries`: não vê o histórico."""
        assert va.ve_historico(controle) is False

    def test_gerente_da_superintendencia_nao_ve(self, ligada, gerente_da_superintendencia):
        assert va.ve_historico(gerente_da_superintendencia) is False

    def test_coordenadora_nao_ve(self, ligada, coordenadora):
        assert va.ve_historico(coordenadora) is False

    def test_grupo_sozinho_nao_da_o_historico(self, ligada):
        """Grupo é etiqueta: sem o vínculo do DAT, o grupo DAT não abre o histórico."""
        so_o_grupo = UsuarioFactory(groups=["DAT"], groups__vinculo=False)
        assert so_o_grupo.groups.filter(name="DAT").exists()
        assert va.ve_historico(so_o_grupo) is False

    def test_anonimo_e_nulo_nao_veem(self, ligada):
        assert va.ve_historico(AnonymousUser()) is False
        assert va.ve_historico(None) is False

    @pytest.mark.parametrize("mestre", [False, True])
    def test_com_o_mecanismo_desligado_todo_mundo_ve_tudo(self, settings, coordenadora, mestre):
        """Desligado, o sistema é o de hoje: ninguém é escondido, então todos estão na classe do histórico."""
        settings.VIRADA_DE_ANO_ATIVA = mestre
        gravar_config(ativo=False)
        assert va.ve_historico(coordenadora) is True

    def test_anonimo_nao_ve_nem_desligado(self, settings):
        settings.VIRADA_DE_ANO_ATIVA = False
        assert va.ve_historico(AnonymousUser()) is False


# ---------------------------------------------------------------------------------------------------------------
# Q de visibilidade, pelo ORM
# ---------------------------------------------------------------------------------------------------------------


def _evento(inicio: datetime, fim: datetime | None = None, status: str = "aprovado") -> Solicitacao:
    return SolicitacaoFactory(inicio=inicio, fim=fim or inicio + timedelta(hours=2), status=status)


@pytest.fixture
def eventos() -> dict[str, Solicitacao]:
    return {
        "marco_2027": _evento(em(2027, 3, 10, 10)),
        "janeiro_2027": _evento(em(2027, 1, 20, 9)),
        "ano_novo": _evento(em(2027, 1, 1, 0, 0), em(2027, 1, 1, 2, 0)),
        "futuro_2028": _evento(em(2028, 5, 5, 9)),
        "dezembro_2026": _evento(em(2026, 12, 10, 9)),
        "pendente_dezembro_2026": _evento(em(2026, 12, 10, 14), status="pendente"),
        "novembro_2026": _evento(em(2026, 11, 20, 9)),
        "cruza_a_virada": _evento(em(2026, 12, 31, 22), em(2027, 1, 1, 2)),
        "so_31_de_dezembro": _evento(em(2026, 12, 31, 8), em(2026, 12, 31, 10)),
        "noite_de_30_de_novembro": _evento(em(2026, 11, 30, 22)),
        "madrugada_de_1_de_dezembro": _evento(em(2026, 12, 1, 0, 30)),
        "de_2025": _evento(em(2025, 6, 10, 9)),
        "cruza_a_virada_de_2025": _evento(em(2025, 12, 31, 22), em(2026, 1, 1, 2)),
    }


def visiveis(eventos: dict[str, Solicitacao], usuario: Usuario) -> set[str]:
    achados = set(Solicitacao.objects.filter(va.q_visivel_solicitacao(usuario)).values_list("pk", flat=True))
    return {nome for nome, evento in eventos.items() if evento.pk in achados}


CORRENTES = {"marco_2027", "janeiro_2027", "ano_novo", "futuro_2028"}
TODOS_DE_2026 = {
    "dezembro_2026",
    "pendente_dezembro_2026",
    "novembro_2026",
    "cruza_a_virada",
    "so_31_de_dezembro",
    "noite_de_30_de_novembro",
    "madrugada_de_1_de_dezembro",
}


class TestQSolicitacao:
    def test_na_carencia_o_ano_anterior_continua_visivel_para_todos(
        self, ligada, eventos, controle, coordenadora, gerente_da_superintendencia
    ):
        for usuario in (controle, coordenadora, gerente_da_superintendencia):
            with hoje(2027, 1, 15):
                assert visiveis(eventos, usuario) == CORRENTES | TODOS_DE_2026 | {"cruza_a_virada_de_2025"}

    def test_na_carencia_o_ano_retrasado_nao_aparece(self, ligada, eventos, coordenadora):
        with hoje(2027, 1, 15):
            achados = visiveis(eventos, coordenadora)
        assert "de_2025" not in achados
        assert achados == CORRENTES | TODOS_DE_2026 | {"cruza_a_virada_de_2025"}

    def test_depois_da_carencia_o_ano_anterior_vira_historico(self, ligada, eventos, controle, coordenadora):
        for usuario in (controle, coordenadora):
            with hoje(2027, 2, 15):
                achados = visiveis(eventos, usuario)
            assert CORRENTES <= achados
            assert achados == CORRENTES | {"cruza_a_virada"}

    def test_o_pendente_do_ano_anterior_tambem_vira_historico(self, ligada, eventos, controle):
        """D1: sem exceção para o evento pendente."""
        with hoje(2027, 1, 15):
            assert "pendente_dezembro_2026" in visiveis(eventos, controle)
        with hoje(2027, 2, 15):
            achados = visiveis(eventos, controle)
        assert "pendente_dezembro_2026" not in achados
        assert achados == CORRENTES | {"cruza_a_virada"}

    def test_o_ano_seguinte_nunca_some(self, ligada, eventos, coordenadora):
        """`>=` e não `==`: o evento de 2028 aparece em 2027, e em 2029 ele já é histórico."""
        with hoje(2027, 6, 1):
            assert visiveis(eventos, coordenadora) == CORRENTES | {"cruza_a_virada"}
        with hoje(2029, 6, 1):
            assert "futuro_2028" not in visiveis(eventos, coordenadora)
            assert visiveis(eventos, coordenadora) == set()

    def test_evento_que_cruza_a_virada_aparece_no_ano_novo(self, ligada, eventos, coordenadora):
        with hoje(2027, 2, 15):
            achados = visiveis(eventos, coordenadora)
        assert "cruza_a_virada" in achados
        assert "so_31_de_dezembro" not in achados
        assert achados == CORRENTES | {"cruza_a_virada"}

    def test_na_carencia_a_virada_e_a_do_ano_anterior_tratado_como_vigente(self, ligada, eventos, coordenadora):
        """Na carência o ano anterior vale como vigente, então o evento que passou de 2025 para 2026 aparece em janeiro
        de 2027 (é do "ano novo" da janela visível) e vira histórico em 01/02, com o resto de 2026 e de 2025."""
        with hoje(2027, 1, 15):
            assert "cruza_a_virada_de_2025" in visiveis(eventos, coordenadora)
        with hoje(2027, 2, 15):
            achados = visiveis(eventos, coordenadora)
        assert "cruza_a_virada_de_2025" not in achados
        assert achados == CORRENTES | {"cruza_a_virada"}

    def test_o_primeiro_instante_do_ano_conta_como_do_ano_novo(self, ligada, coordenadora):
        meia_noite = _evento(em(2027, 1, 1, 0, 0), em(2027, 1, 1, 1, 0))
        um_minuto_antes = _evento(em(2026, 12, 31, 23, 58), em(2026, 12, 31, 23, 59))
        with hoje(2027, 2, 15):
            achados = set(
                Solicitacao.objects.filter(va.q_visivel_solicitacao(coordenadora)).values_list("pk", flat=True)
            )
        assert meia_noite.pk in achados
        assert um_minuto_antes.pk not in achados
        assert achados == {meia_noite.pk}

    def test_termina_exatamente_a_meia_noite_da_virada_ainda_cruza(self, ligada, coordenadora):
        """A cláusula é `fim >= 01/01 00:00`, como no desenho: inclusive."""
        encosta = _evento(em(2026, 12, 31, 23, 0), em(2027, 1, 1, 0, 0))
        with hoje(2027, 2, 15):
            achados = set(
                Solicitacao.objects.filter(va.q_visivel_solicitacao(coordenadora)).values_list("pk", flat=True)
            )
        assert encosta.pk in achados

    def test_dat_e_superusuario_veem_tudo(self, ligada, eventos, dat):
        for usuario in (dat, UsuarioFactory(superuser=True)):
            with hoje(2027, 2, 15):
                assert visiveis(eventos, usuario) == set(eventos)

    def test_ano_fixado_para_tras_reabre_o_ano_e_a_virada_dele(self, settings, eventos, coordenadora):
        """Fixar 2026 em fevereiro de 2027: 2026 e 2027 visíveis, e a cláusula da virada passa a ser a de 2025 para 2026."""
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, ano_fixado=2026, historico_liberada=True)
        with hoje(2027, 2, 15):
            assert visiveis(eventos, coordenadora) == CORRENTES | TODOS_DE_2026 | {"cruza_a_virada_de_2025"}

    def test_ano_fixado_para_frente_mantem_o_ano_de_hoje_pela_carencia(self, settings, eventos, coordenadora):
        """Fixar 2028 em junho de 2027: a carência de 2028 mantém 2027 (com a virada de 2026 para 2027), e o resto de
        2026 é histórico."""
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, ano_fixado=2028, historico_liberada=True)
        with hoje(2027, 6, 15):
            assert visiveis(eventos, coordenadora) == CORRENTES | {"cruza_a_virada"}

    @pytest.mark.parametrize(("mestre", "ativo"), [(False, False), (False, True), (True, False)])
    def test_desligado_em_qualquer_nivel_nada_e_filtrado(self, settings, eventos, coordenadora, mestre, ativo):
        settings.VIRADA_DE_ANO_ATIVA = mestre
        gravar_config(ativo=ativo, historico_liberada=True)
        with hoje(2027, 2, 15):
            assert visiveis(eventos, coordenadora) == set(eventos)

    def test_mestre_desligado_nao_consulta_nada(self, settings, coordenadora):
        settings.VIRADA_DE_ANO_ATIVA = False
        with mock.patch.object(va, "get_cfg") as get_cfg:
            va.q_visivel_solicitacao(coordenadora)
        get_cfg.assert_not_called()


class TestControleNaoVeOHistorico:
    """Decisão de 22/12/2026, depois das 17h: o Controle NUNCA vê o histórico, nem por liberação. Só o superusuário e o
    DAT veem (e escrevem). Qualquer vínculo vigente no Controle, de qualquer papel, vê só o corrente."""

    PAPEIS = ["EQUIPE", "GERENTE", "COORDENADOR", "APOIO", "FORMADOR"]

    def test_nao_ha_liberacao_de_historico(self):
        """A liberação mês a mês saiu: sem modelo, sem função e sem o parâmetro dos `Q`."""
        with pytest.raises(LookupError):
            django_apps.get_model("core", "LiberacaoHistorico")
        for nome in ("ve_liberacao", "liberacoes", "Liberacoes", "GERENCIA_DO_CONTROLE"):
            assert not hasattr(va, nome)
        for funcao in (va.q_visivel_solicitacao, va.q_visivel_datado, va.q_visivel_data, va.q_visivel_ano):
            assert "com_liberacao" not in inspect.signature(funcao).parameters

    @pytest.mark.parametrize("papel", PAPEIS)
    def test_qualquer_papel_vigente_no_controle_ve_so_o_corrente(self, ligada, eventos, papel):
        pessoa = UsuarioFactory()
        _no_controle(pessoa, papel)
        with hoje(2027, 2, 15):
            assert visiveis(eventos, pessoa) == CORRENTES | {"cruza_a_virada"}

    @pytest.mark.parametrize("papel", PAPEIS)
    def test_quem_e_do_controle_nao_escreve_no_historico(self, ligada, dat, papel):
        pessoa = UsuarioFactory()
        _no_controle(pessoa, papel)
        with hoje(2027, 2, 15):
            assert va.historico_so_leitura(pessoa, em(2026, 12, 10)) is True
            assert va.historico_so_leitura(pessoa, 2026) is True
            assert va.historico_so_leitura(pessoa, em(2027, 3, 10)) is False
            assert va.historico_so_leitura(dat, em(2026, 12, 10)) is False

    def test_quem_e_do_controle_e_tambem_do_dat_continua_vendo_e_escrevendo(self, ligada):
        """A capacidade do DAT vale em qualquer lotação: o histórico é de quem a tem."""
        pessoa = UsuarioFactory()
        com_pacote_do_dat(pessoa)
        _no_controle(pessoa, "COORDENADOR")
        _evento(em(2020, 1, 1, 9))
        with hoje(2027, 2, 15):
            assert va.ve_historico(pessoa) is True
            assert Solicitacao.objects.filter(va.q_visivel_solicitacao(pessoa)).count() == 1
            assert va.historico_so_leitura(pessoa, em(2026, 12, 10)) is False


def _bloqueio(inicio: datetime, fim: datetime) -> AvailabilityBlock:
    return AvailabilityBlock.objects.create(usuario=UsuarioFactory(), inicio=inicio, fim=fim)


class TestQBloqueio:
    def test_bloqueio_que_comeca_antes_do_ano_e_historico(self, ligada, coordenadora):
        longo = _bloqueio(em(2026, 12, 20, 8), em(2027, 1, 10, 18))
        passa_de_um_ano_para_outro = _bloqueio(em(2026, 12, 31, 20), em(2027, 1, 2, 8))
        de_2027 = _bloqueio(em(2027, 1, 5, 8), em(2027, 1, 6, 8))
        with hoje(2027, 2, 15):
            achados = set(
                AvailabilityBlock.objects.filter(va.q_visivel_datado(coordenadora, "inicio", "fim")).values_list(
                    "pk", flat=True
                )
            )
        assert achados == {passa_de_um_ano_para_outro.pk, de_2027.pk}
        assert longo.pk not in achados

    def test_dat_ve_todos(self, ligada, dat):
        antigo = _bloqueio(em(2024, 3, 1, 8), em(2024, 3, 2, 8))
        with hoje(2027, 2, 15):
            assert antigo.pk in set(
                AvailabilityBlock.objects.filter(va.q_visivel_datado(dat, "inicio", "fim")).values_list("pk", flat=True)
            )


def _deslocamento(inicio: date, fim: date) -> Deslocamento:
    return Deslocamento.objects.create(
        usuario=UsuarioFactory(), origem="Fortaleza", destino="Sobral", start_date=inicio, end_date=fim
    )


class TestQDeslocamento:
    def test_compara_por_data_sem_fuso(self, ligada, coordenadora):
        so_31 = _deslocamento(date(2026, 12, 31), date(2026, 12, 31))
        passa_a_virada = _deslocamento(date(2026, 12, 31), date(2027, 1, 1))
        antes = _deslocamento(date(2026, 12, 20), date(2027, 1, 5))
        primeiro_dia = _deslocamento(date(2027, 1, 1), date(2027, 1, 1))
        with hoje(2027, 2, 15):
            achados = set(
                Deslocamento.objects.filter(va.q_visivel_data(coordenadora, "start_date", "end_date")).values_list(
                    "pk", flat=True
                )
            )
        assert achados == {passa_a_virada.pk, primeiro_dia.pk}
        assert so_31.pk not in achados and antes.pk not in achados


def _compra(ano_uso: int | None) -> DATCompra:
    from apps.core.tests.factories import liberar_par

    return liberar_par(MunicipioFactory(), ProjetoFactory(), ano_uso=ano_uso)


class TestQAno:
    @pytest.fixture
    def compras(self) -> dict[str, DATCompra]:
        return {
            "2025": _compra(2025),
            "2026": _compra(2026),
            "2027": _compra(2027),
            "2028": _compra(2028),
            "sem_ano": _compra(None),
        }

    def achados(self, compras, usuario) -> set[str]:
        pks = set(DATCompra.objects.filter(va.q_visivel_ano(usuario, "ano_uso")).values_list("pk", flat=True))
        return {nome for nome, compra in compras.items() if compra.pk in pks}

    def test_compra_para_o_ano_seguinte_aparece_e_a_sem_ano_tambem(self, ligada, compras, coordenadora):
        with hoje(2027, 2, 15):
            assert self.achados(compras, coordenadora) == {"2027", "2028", "sem_ano"}

    def test_na_carencia_o_ano_anterior_aparece(self, ligada, compras, coordenadora):
        with hoje(2027, 1, 15):
            assert self.achados(compras, coordenadora) == {"2026", "2027", "2028", "sem_ano"}

    def test_compra_de_2026_para_usar_em_2027_aparece_em_2026(self, ligada, compras, coordenadora):
        """Prova do `>=`: durante 2026, a compra de `ano_uso=2027` já aparece."""
        with hoje(2026, 6, 1):
            assert self.achados(compras, coordenadora) == {"2026", "2027", "2028", "sem_ano"}

    def test_o_controle_ve_so_o_corrente_tambem_nos_dados_so_com_ano(self, ligada, compras, controle):
        with hoje(2027, 2, 15):
            assert self.achados(compras, controle) == {"2027", "2028", "sem_ano"}

    def test_dat_ve_todas(self, ligada, compras, dat):
        with hoje(2027, 2, 15):
            assert self.achados(compras, dat) == set(compras)

    def test_serve_a_qualquer_campo_de_ano(self, ligada, coordenadora):
        """O plano de formação segue o `ano` dele."""
        projeto, municipio = ProjetoFactory(), MunicipioFactory()
        criador = UsuarioFactory()
        antigo = PlanoFormacoes.objects.create(municipio=municipio, projeto=projeto, ano=2026, created_by=criador)
        novo = PlanoFormacoes.objects.create(municipio=municipio, projeto=projeto, ano=2027, created_by=criador)
        with hoje(2027, 2, 15):
            pks = set(PlanoFormacoes.objects.filter(va.q_visivel_ano(coordenadora, "ano")).values_list("pk", flat=True))
        assert pks == {novo.pk}
        assert antigo.pk not in pks


class TestQDemanda:
    @pytest.fixture
    def demandas(self) -> dict[str, Demanda]:
        from apps.core.models import CategoriaDemanda

        categoria = CategoriaDemanda.objects.create(nome="Material")
        municipio = MunicipioFactory()

        def criar(contato: date, situacao: str) -> Demanda:
            return Demanda.objects.create(
                municipio=municipio,
                categoria=categoria,
                tipo=Demanda.Tipo.DUVIDA,
                descricao="Dúvida",
                contato_cargo="Secretaria",
                data_contato=contato,
                situacao=situacao,
            )

        return {
            "aberta_2026": criar(date(2026, 12, 10), "ABERTA"),
            "andamento_2026": criar(date(2026, 3, 10), "EM_ANDAMENTO"),
            "aguardando_2025": criar(date(2025, 3, 10), "AGUARDANDO_AREA"),
            "concluida_2026": criar(date(2026, 12, 10), "CONCLUIDA"),
            "concluida_2027": criar(date(2027, 1, 10), "CONCLUIDA"),
        }

    def achados(self, demandas, usuario) -> set[str]:
        pks = set(Demanda.objects.filter(va.q_visivel_demanda(usuario)).values_list("pk", flat=True))
        return {nome for nome, demanda in demandas.items() if demanda.pk in pks}

    def test_demanda_aberta_continua_visivel_ate_ser_concluida(self, ligada, demandas, coordenadora):
        """D6: aberta de qualquer ano segue visível; a concluída vira histórico pelo ano do contato."""
        with hoje(2027, 2, 15):
            assert self.achados(demandas, coordenadora) == {
                "aberta_2026",
                "andamento_2026",
                "aguardando_2025",
                "concluida_2027",
            }

    def test_na_carencia_a_concluida_do_ano_anterior_aparece(self, ligada, demandas, coordenadora):
        with hoje(2027, 1, 15):
            assert self.achados(demandas, coordenadora) == set(demandas)

    def test_dat_ve_a_concluida_do_historico(self, ligada, demandas, dat):
        """A exceção da demanda aberta não pode estreitar quem vê tudo."""
        with hoje(2027, 2, 15):
            assert self.achados(demandas, dat) == set(demandas)

    def test_o_controle_nao_ve_a_concluida_do_historico(self, ligada, demandas, controle):
        with hoje(2027, 2, 15):
            assert "concluida_2026" not in self.achados(demandas, controle)


@pytest.mark.parametrize("pessoa", [AnonymousUser(), None], ids=["anonimo", "nulo"])
@pytest.mark.parametrize(("mestre", "ativo"), [(False, False), (False, True), (True, False)])
def test_desligado_nenhum_q_filtra_nem_para_anonimo_e_nulo(settings, pessoa, mestre, ativo):
    """Desligado, nenhuma função filtra nada: o anônimo e o nulo não são exceção (a view barra quem não entrou)."""
    settings.VIRADA_DE_ANO_ATIVA = mestre
    gravar_config(ativo=ativo, historico_liberada=True)
    antigo = _evento(em(2020, 3, 10, 9))
    with hoje(2027, 2, 15):
        assert antigo.pk in set(
            Solicitacao.objects.filter(va.q_visivel_solicitacao(pessoa)).values_list("pk", flat=True)
        )


@pytest.mark.parametrize("pessoa", [AnonymousUser(), None], ids=["anonimo", "nulo"])
def test_ligado_anonimo_e_nulo_nao_ganham_nada(ligada, pessoa):
    """Ligado, quem não é de classe nenhuma só vê o corrente."""
    antigo = _evento(em(2020, 3, 10, 9))
    atual = _evento(em(2027, 3, 10, 9))
    with hoje(2027, 2, 15):
        achados = set(Solicitacao.objects.filter(va.q_visivel_solicitacao(pessoa)).values_list("pk", flat=True))
    assert achados == {atual.pk}
    assert antigo.pk not in achados


# ---------------------------------------------------------------------------------------------------------------
# O "casa tudo": `Q()` vazio some quando combinado com `|`, e o DAT passaria a ver só o que o outro lado do OR diz
# ---------------------------------------------------------------------------------------------------------------


@pytest.fixture
def uma_linha_antiga_de_cada() -> list[tuple[Any, Any]]:
    """(modelo, linha de 2020 ou sem ano) por natureza de dado: o que NENHUM filtro de corrente deixaria passar."""
    from apps.core.models import CategoriaDemanda

    municipio = MunicipioFactory()
    demanda = Demanda.objects.create(
        municipio=municipio,
        categoria=CategoriaDemanda.objects.create(nome="Material"),
        tipo=Demanda.Tipo.DUVIDA,
        descricao="Dúvida",
        contato_cargo="Secretaria",
        data_contato=date(2020, 3, 10),
        situacao="CONCLUIDA",
    )
    return [
        (Solicitacao, _evento(em(2020, 3, 10, 9))),
        (AvailabilityBlock, _bloqueio(em(2020, 3, 10, 8), em(2020, 3, 10, 9))),
        (Deslocamento, _deslocamento(date(2020, 3, 10), date(2020, 3, 11))),
        (DATCompra, _compra(2020)),
        (Demanda, demanda),
    ]


def _q_de(modelo: Any, pessoa: Any) -> Q:
    return {
        Solicitacao: lambda: va.q_visivel_solicitacao(pessoa),
        AvailabilityBlock: lambda: va.q_visivel_datado(pessoa, "inicio", "fim"),
        Deslocamento: lambda: va.q_visivel_data(pessoa, "start_date", "end_date"),
        DATCompra: lambda: va.q_visivel_ano(pessoa, "ano_uso"),
        Demanda: lambda: va.q_visivel_demanda(pessoa),
    }[modelo]()


class TestCasaTudo:
    """Quem vê o histórico (ou o mecanismo desligado) recebe um `Q` que não filtra e SOBREVIVE a OR e à negação."""

    @pytest.fixture(params=["dat", "superusuario", "desligado_coordenadora", "desligado_anonimo"])
    def quem_nao_e_filtrado(self, request, settings, dat, coordenadora):
        if request.param == "dat":
            settings.VIRADA_DE_ANO_ATIVA = True
            gravar_config(ativo=True, historico_liberada=True)
            return dat
        if request.param == "superusuario":
            settings.VIRADA_DE_ANO_ATIVA = True
            gravar_config(ativo=True, historico_liberada=True)
            return UsuarioFactory(superuser=True)
        settings.VIRADA_DE_ANO_ATIVA = False
        return coordenadora if request.param == "desligado_coordenadora" else AnonymousUser()

    def test_o_ou_com_outro_filtro_devolve_tudo(self, quem_nao_e_filtrado, uma_linha_antiga_de_cada):
        """O defeito: `Q(usuario=u) | Q()` vira `Q(usuario=u)`, e o DAT só veria o que é dele."""
        with hoje(2027, 2, 15):
            for modelo, _linha in uma_linha_antiga_de_cada:
                q = _q_de(modelo, quem_nao_e_filtrado)
                assert modelo.objects.filter(Q(pk=0) | q).count() == modelo.objects.count() == 1
                assert modelo.objects.filter(q | Q(pk=0)).count() == 1

    def test_o_e_com_outro_filtro_so_estreita_o_outro_lado(self, quem_nao_e_filtrado, uma_linha_antiga_de_cada):
        with hoje(2027, 2, 15):
            for modelo, linha in uma_linha_antiga_de_cada:
                q = _q_de(modelo, quem_nao_e_filtrado)
                assert list(modelo.objects.filter(q & Q(pk=linha.pk))) == [linha]
                assert modelo.objects.filter(q & Q(pk=0)).count() == 0

    def test_a_negacao_nao_devolve_nada(self, quem_nao_e_filtrado, uma_linha_antiga_de_cada):
        with hoje(2027, 2, 15):
            for modelo, _linha in uma_linha_antiga_de_cada:
                assert modelo.objects.exclude(_q_de(modelo, quem_nao_e_filtrado)).count() == 0

    def test_nao_deixa_where_na_consulta(self, quem_nao_e_filtrado):
        assert "WHERE" not in str(Solicitacao.objects.filter(Q(pk=0) | va.casa_tudo()).query)
        with hoje(2027, 2, 15):
            assert "WHERE" not in str(
                Solicitacao.objects.filter(Q(pk=0) | va.q_visivel_solicitacao(quem_nao_e_filtrado)).query
            )

    def test_quem_e_filtrado_continua_somando_o_que_e_dele(self, ligada, coordenadora, uma_linha_antiga_de_cada):
        """A coordenadora: `Q(pk=linha) | q` devolve a linha própria (que o filtro esconderia) e nenhuma outra de 2020."""
        propria = _evento(em(2020, 5, 5, 9))
        with hoje(2027, 2, 15):
            achados = set(
                Solicitacao.objects.filter(Q(pk=propria.pk) | va.q_visivel_solicitacao(coordenadora)).values_list(
                    "pk", flat=True
                )
            )
            assert achados == {propria.pk}
            assert Solicitacao.objects.filter(va.q_visivel_solicitacao(coordenadora)).count() == 0

    def test_o_casa_tudo_e_novo_a_cada_chamada(self):
        assert va.casa_tudo() is not va.casa_tudo()
        assert va.casa_tudo() == va.casa_tudo()


# ---------------------------------------------------------------------------------------------------------------
# A escrita: `historico_so_leitura`
# ---------------------------------------------------------------------------------------------------------------


@pytest.fixture
def controle_e_dat() -> Usuario:
    """Do Controle (lotação) E com a capacidade do DAT: a precedência é do histórico (T6)."""
    usuario = UsuarioFactory()
    com_pacote_do_controle(usuario)
    com_pacote_do_dat(usuario)
    return usuario


@pytest.fixture
def superusuario_do_controle() -> Usuario:
    usuario = UsuarioFactory(superuser=True)
    com_pacote_do_controle(usuario)
    return usuario


class TestHistoricoSoLeitura:
    def test_quem_escreve_em_historico_e_so_o_superusuario_e_o_dat(
        self, ligada, dat, controle, coordenadora, gerente_da_superintendencia
    ):
        dezembro = em(2026, 12, 10, 9)
        with hoje(2027, 2, 15):
            assert va.historico_so_leitura(UsuarioFactory(superuser=True), dezembro) is False
            assert va.historico_so_leitura(dat, dezembro) is False
            for quem in (controle, coordenadora, gerente_da_superintendencia):
                assert va.historico_so_leitura(quem, dezembro) is True

    def test_o_superusuario_lotado_no_controle_e_quem_tem_a_capacidade_continuam_escrevendo(
        self, ligada, controle_e_dat, superusuario_do_controle
    ):
        """T6: quem é do Controle e também tem `manage_admin_registries`, ou o superusuário lotado no Controle,
        continua escrevendo (e vendo tudo): o histórico é de quem tem a capacidade ou é superusuário."""
        _evento(em(2020, 1, 1, 9))
        with hoje(2027, 2, 15):
            for quem in (controle_e_dat, superusuario_do_controle):
                assert va.ve_historico(quem) is True
                assert va.historico_so_leitura(quem, em(2026, 12, 10, 9)) is False
                assert va.historico_so_leitura(quem, em(2026, 5, 10, 9)) is False
                assert va.historico_so_leitura(quem, 2026) is False
                assert Solicitacao.objects.filter(va.q_visivel_solicitacao(quem)).count() == 1  # vê o de 2020

    def test_quem_nao_ve_o_historico_tambem_nao_o_escreve(self, ligada, eventos, controle, coordenadora, dat):
        """O predicado só diz "não pode escrever". Quem responde é a view, pelo `get_queryset`: o histórico não aparece
        para quem não é do histórico (404, igual a um id que não existe), e o DAT vê e escreve."""
        dezembro = eventos["dezembro_2026"]
        with hoje(2027, 2, 15):

            def situacao(quem, evento):
                vê = Solicitacao.objects.filter(va.q_visivel_solicitacao(quem), pk=evento.pk).exists()
                return vê, va.historico_so_leitura(quem, evento.inicio, evento.fim)

            assert situacao(dat, dezembro) == (True, False)  # vê e escreve
            assert situacao(controle, dezembro) == (False, True)  # 404: nem vê
            assert situacao(coordenadora, dezembro) == (False, True)  # 404

    def test_o_corrente_qualquer_um_escreve(self, ligada, coordenadora, controle):
        with hoje(2027, 2, 15):
            for quem in (coordenadora, controle):
                assert va.historico_so_leitura(quem, em(2027, 3, 10, 9)) is False
                assert va.historico_so_leitura(quem, 2027) is False
                assert va.historico_so_leitura(quem, 2028) is False

    def test_na_carencia_todos_escrevem_no_ano_anterior(self, ligada, coordenadora, controle):
        with hoje(2027, 1, 15):
            for quem in (coordenadora, controle):
                assert va.historico_so_leitura(quem, em(2026, 12, 10, 9)) is False
                assert va.historico_so_leitura(quem, 2026) is False
                assert va.historico_so_leitura(quem, 2025) is True

    def test_ano_nulo_nao_e_historico(self, ligada, coordenadora):
        with hoje(2027, 2, 15):
            assert va.historico_so_leitura(coordenadora, None) is False

    def test_demanda_aberta_nao_e_historico(self, ligada, coordenadora):
        with hoje(2027, 2, 15):
            assert va.historico_so_leitura(coordenadora, date(2026, 12, 10)) is True
            assert va.historico_so_leitura(coordenadora, date(2026, 12, 10), aberta=True) is False

    def test_a_clausula_da_virada_vale_para_escrever_tambem(self, ligada, coordenadora):
        with hoje(2027, 2, 15):
            assert va.historico_so_leitura(coordenadora, em(2026, 12, 31, 22), em(2027, 1, 1, 2)) is False
            assert va.historico_so_leitura(coordenadora, em(2026, 12, 31, 8), em(2026, 12, 31, 10)) is True
            assert va.historico_so_leitura(coordenadora, date(2026, 12, 31), date(2027, 1, 1)) is False
            assert va.historico_so_leitura(coordenadora, date(2026, 12, 31), date(2026, 12, 31)) is True
            assert va.historico_so_leitura(coordenadora, em(2026, 12, 31, 22)) is True  # sem `fim` não há cláusula

    def test_o_instante_e_lido_no_calendario_de_fortaleza(self, ligada, coordenadora):
        """01/01 02h30 UTC é 31/12 23h30 em Fortaleza: histórico. Sem fuso, o relógio é o de Fortaleza: 01/01."""
        with hoje(2027, 2, 15):
            assert va.historico_so_leitura(coordenadora, datetime(2027, 1, 1, 2, 30, tzinfo=UTC)) is True
            assert va.historico_so_leitura(coordenadora, datetime(2027, 1, 1, 3, 30, tzinfo=UTC)) is False
            assert va.historico_so_leitura(coordenadora, datetime(2027, 1, 1, 2, 30)) is False

    def test_anonimo_e_nulo_nao_escrevem_em_historico_quando_ligado(self, ligada):
        with hoje(2027, 2, 15):
            assert va.historico_so_leitura(AnonymousUser(), em(2026, 12, 10, 9)) is True
            assert va.historico_so_leitura(None, 2026) is True
            assert va.historico_so_leitura(None, em(2027, 3, 10, 9)) is False

    @pytest.mark.parametrize(("mestre", "ativo"), [(False, False), (False, True), (True, False)])
    def test_desligado_ninguem_e_recusado_nem_o_anonimo(self, settings, coordenadora, controle, mestre, ativo):
        settings.VIRADA_DE_ANO_ATIVA = mestre
        gravar_config(ativo=ativo, historico_liberada=True)
        with hoje(2027, 2, 15):
            for quem in (coordenadora, controle, AnonymousUser(), None):
                assert va.historico_so_leitura(quem, em(2020, 1, 1, 9)) is False
                assert va.historico_so_leitura(quem, 2020) is False

    def test_o_ano_fixado_vale_para_a_escrita(self, settings, coordenadora):
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, ano_fixado=2026, historico_liberada=True)
        with hoje(2027, 2, 15):
            assert va.historico_so_leitura(coordenadora, em(2026, 12, 10, 9)) is False
            assert va.historico_so_leitura(coordenadora, 2025) is True


class TestHistoricoSoLeituraEmLote:
    """`historico_so_leitura_em_lote(user)` é `historico_so_leitura(user, ...)` com o que depende de `user` lido uma vez."""

    REFERENCIAS = (
        (em(2025, 6, 10, 9), em(2025, 6, 10, 11)),
        (em(2026, 12, 10, 9), em(2026, 12, 10, 11)),
        (em(2026, 12, 31, 8), em(2026, 12, 31, 10)),
        (em(2026, 12, 31, 22), em(2027, 1, 1, 2)),
        (em(2026, 12, 31, 22), None),
        (em(2026, 12, 28, 9), em(2027, 1, 5, 18)),
        (em(2027, 1, 1, 0), em(2027, 1, 1, 2)),
        (em(2027, 3, 10, 9), em(2027, 3, 10, 11)),
        (date(2026, 12, 31), date(2027, 1, 1)),
        (datetime(2027, 1, 1, 2, 30, tzinfo=UTC), None),
        (datetime(2027, 1, 1, 2, 30), None),
        (2025, None),
        (2026, None),
        (2027, None),
        (None, None),
    )

    @pytest.mark.parametrize("hoje_", [(2027, 1, 15), (2027, 2, 15), (2027, 12, 31)])
    def test_responde_igual_a_funcao_de_uma_chamada(self, ligada, dat, controle, coordenadora, hoje_):
        with hoje(*hoje_):
            for quem in (dat, controle, coordenadora, UsuarioFactory(superuser=True), AnonymousUser(), None):
                em_lote = va.historico_so_leitura_em_lote(quem)
                for referencia, fim in self.REFERENCIAS:
                    assert em_lote(referencia, fim) is va.historico_so_leitura(quem, referencia, fim), (
                        quem,
                        referencia,
                        fim,
                    )

    @pytest.mark.parametrize(("mestre", "ativo"), [(False, False), (False, True), (True, False)])
    def test_desligado_nunca_recusa(self, settings, coordenadora, mestre, ativo):
        settings.VIRADA_DE_ANO_ATIVA = mestre
        gravar_config(ativo=ativo, historico_liberada=True)
        with hoje(2027, 2, 15):
            em_lote = va.historico_so_leitura_em_lote(coordenadora)
            assert all(em_lote(referencia, fim) is False for referencia, fim in self.REFERENCIAS)

    def test_le_o_config_uma_vez_e_nao_a_cada_chamada(self, ligada, controle):
        with hoje(2027, 2, 15), mock.patch.object(va, "get_cfg", wraps=va.get_cfg) as leituras:
            em_lote = va.historico_so_leitura_em_lote(controle)
            depois_de_montar = leituras.call_count
            for _ in range(50):
                for referencia, fim in self.REFERENCIAS:
                    em_lote(referencia, fim)
        assert depois_de_montar > 0
        assert leituras.call_count == depois_de_montar

    def test_vale_o_ano_fixado_no_momento_de_montar(self, settings, coordenadora):
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, ano_fixado=2026, historico_liberada=True)
        with hoje(2027, 2, 15):
            em_lote = va.historico_so_leitura_em_lote(coordenadora)
            assert em_lote(em(2026, 12, 10, 9), em(2026, 12, 10, 11)) is False
            assert em_lote(2025, None) is True


class TestParidadeDaEscritaComOQ:
    """`historico_so_leitura` é a versão em Python do `Q` de visibilidade: as duas não podem discordar."""

    @pytest.fixture
    def tudo(self, eventos):
        bloqueios = {
            "longo": _bloqueio(em(2026, 12, 20, 8), em(2027, 1, 10, 18)),
            "cruza": _bloqueio(em(2026, 12, 31, 20), em(2027, 1, 2, 8)),
            "so_31": _bloqueio(em(2026, 12, 31, 8), em(2026, 12, 31, 9)),
            "de_2027": _bloqueio(em(2027, 1, 5, 8), em(2027, 1, 6, 8)),
            "primeiro_instante": _bloqueio(em(2027, 1, 1, 0, 0), em(2027, 1, 1, 1, 0)),
            "de_2025": _bloqueio(em(2025, 6, 1, 8), em(2025, 6, 1, 9)),
            "comeca_um_dia_antes_da_virada": _bloqueio(em(2026, 12, 30, 22), em(2027, 1, 2, 8)),
        }
        deslocamentos = {
            "so_31": _deslocamento(date(2026, 12, 31), date(2026, 12, 31)),
            "cruza": _deslocamento(date(2026, 12, 31), date(2027, 1, 1)),
            "antes": _deslocamento(date(2026, 12, 20), date(2027, 1, 5)),
            "primeiro_dia": _deslocamento(date(2027, 1, 1), date(2027, 1, 1)),
            "de_2025": _deslocamento(date(2025, 6, 1), date(2025, 6, 2)),
            "comeca_um_dia_antes_da_virada": _deslocamento(date(2026, 12, 30), date(2027, 1, 2)),
        }
        compras = {ano: _compra(ano) for ano in (2025, 2026, 2027, 2028)}
        return eventos, bloqueios, deslocamentos, compras

    @pytest.mark.parametrize("quando", [(2027, 1, 15), (2027, 2, 15), (2027, 6, 15), (2029, 6, 1)])
    @pytest.mark.parametrize("quem", ["coordenadora", "controle", "dat", "anonimo"])
    def test_o_predicado_e_o_q_concordam(self, ligada, tudo, request, quem, quando):
        eventos, bloqueios, deslocamentos, compras = tudo
        usuario = AnonymousUser() if quem == "anonimo" else request.getfixturevalue(quem)
        with hoje(*quando):

            def visivel(modelo, linha, q):
                return modelo.objects.filter(q, pk=linha.pk).exists()

            for ev in eventos.values():
                q = va.q_visivel_solicitacao(usuario)
                assert va.historico_so_leitura(usuario, ev.inicio, ev.fim) is (not visivel(Solicitacao, ev, q))
            for b in bloqueios.values():
                q = va.q_visivel_datado(usuario, "inicio", "fim")
                assert va.historico_so_leitura(usuario, b.inicio, b.fim) is (not visivel(AvailabilityBlock, b, q))
            for d in deslocamentos.values():
                q = va.q_visivel_data(usuario, "start_date", "end_date")
                assert va.historico_so_leitura(usuario, d.start_date, d.end_date) is (not visivel(Deslocamento, d, q))
            for ano, c in compras.items():
                q = va.q_visivel_ano(usuario, "ano_uso")
                assert va.historico_so_leitura(usuario, ano) is (not visivel(DATCompra, c, q))


# ---------------------------------------------------------------------------------------------------------------
# Impressão de visibilidade (chave do cache da Grade)
# ---------------------------------------------------------------------------------------------------------------


class TestImpressaoDeVisibilidade:
    def test_muda_com_a_classe(self, ligada, dat, controle, coordenadora):
        with hoje(2027, 2, 15):
            impressoes = {
                "historico": va.impressao_visibilidade(dat),
                "corrente": va.impressao_visibilidade(coordenadora),
            }
            assert va.impressao_visibilidade(controle) == impressoes["corrente"]  # o Controle não é do histórico
        assert len(set(impressoes.values())) == 2
        assert impressoes["historico"].startswith("historico:2027:")
        assert impressoes["corrente"].startswith("corrente:2027:")

    def test_quem_e_da_mesma_classe_tem_a_mesma_impressao(self, ligada, coordenadora, gerente_da_superintendencia, dat):
        with hoje(2027, 2, 15):
            assert va.impressao_visibilidade(coordenadora) == va.impressao_visibilidade(gerente_da_superintendencia)
            assert va.impressao_visibilidade(coordenadora) == va.impressao_visibilidade(AnonymousUser())
            assert va.impressao_visibilidade(dat) == va.impressao_visibilidade(UsuarioFactory(superuser=True))

    def test_muda_com_o_ano_e_com_a_carencia(self, ligada, coordenadora):
        with hoje(2027, 1, 15):
            carencia = va.impressao_visibilidade(coordenadora)
        with hoje(2027, 2, 15):
            fechado = va.impressao_visibilidade(coordenadora)
        with hoje(2028, 2, 15):
            outro_ano = va.impressao_visibilidade(coordenadora)
        assert len({carencia, fechado, outro_ano}) == 3

    def test_desligado_e_ligado_nao_se_confundem(self, settings, coordenadora):
        settings.VIRADA_DE_ANO_ATIVA = False
        with hoje(2027, 2, 15):
            desligado = va.impressao_visibilidade(coordenadora)
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, historico_liberada=True)
        with hoje(2027, 2, 15):
            ligado = va.impressao_visibilidade(coordenadora)
        assert desligado != ligado

    def test_e_deterministica_entre_processos(self, ligada, coordenadora):
        """Sem `hash()` do Python (aleatório por processo): o mesmo estado dá a mesma string, e ela é conhecida."""
        with hoje(2027, 2, 15):
            assert va.impressao_visibilidade(coordenadora) == "corrente:2027:fechado"
        with hoje(2027, 1, 15):
            assert va.impressao_visibilidade(coordenadora) == "corrente:2027:carencia"


# ---------------------------------------------------------------------------------------------------------------
# Ano fixado torto não derruba leitura nenhuma
# ---------------------------------------------------------------------------------------------------------------


class TestAnoFixadoInvalido:
    @pytest.fixture(autouse=True)
    def _avisos_zerados(self):
        va._avisar_ano_fixado_invalido.cache_clear()
        yield
        va._avisar_ano_fixado_invalido.cache_clear()

    @pytest.mark.parametrize("fixado", [0, -1, 1899, 2201, 10000, 99999999999999999999, "2030", True, 2030.5, [2030]])
    def test_fora_da_faixa_ou_nao_inteiro_cai_no_calendario_e_avisa(self, settings, caplog, fixado, coordenadora):
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, ano_fixado=fixado, historico_liberada=True)
        with hoje(2027, 6, 15), caplog.at_level(logging.WARNING, logger=va.__name__):
            assert va.ano_vigente() == 2027
            assert va.carencia_ativa() is False
            # a leitura inteira funciona: nenhum `date(...)` estoura
            assert Solicitacao.objects.filter(va.q_visivel_solicitacao(coordenadora)).count() == 0
        avisos = [r for r in caplog.records if r.name == va.__name__ and r.levelno == logging.WARNING]
        assert len(avisos) == 1
        assert "ano_fixado" in avisos[0].getMessage()

    def test_avisa_uma_vez_por_valor_e_nao_a_cada_leitura(self, settings, caplog):
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, ano_fixado=3000, historico_liberada=True)
        with hoje(2027, 6, 15), caplog.at_level(logging.WARNING, logger=va.__name__):
            for _ in range(5):
                va.ano_vigente()
        assert len([r for r in caplog.records if r.name == va.__name__]) == 1

    @pytest.mark.parametrize("fixado", [1900, 2026, 2200])
    def test_os_extremos_da_faixa_valem(self, settings, caplog, fixado, coordenadora):
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, ano_fixado=fixado, historico_liberada=True)
        with hoje(2027, 6, 15), caplog.at_level(logging.WARNING, logger=va.__name__):
            assert va.ano_vigente() == fixado
            Solicitacao.objects.filter(va.q_visivel_solicitacao(coordenadora)).count()  # `date(ano + 1)` não estoura
            va.historico_so_leitura(coordenadora, em(2027, 1, 1))
        assert caplog.records == []

    def test_sem_ano_fixado_nao_avisa(self, ligada, caplog):
        with hoje(2027, 6, 15), caplog.at_level(logging.WARNING, logger=va.__name__):
            assert va.ano_vigente() == 2027
        assert caplog.records == []

    @pytest.mark.parametrize("texto", ["ano 2030 da Maria", "maria@exemplo.org", ["Maria"], {"nome": "Maria"}])
    def test_o_aviso_nao_leva_o_texto_digitado_no_config(self, settings, caplog, texto):
        """O `Config` é texto livre: o aviso diz o TIPO do que veio, nunca o que alguém digitou (pode ser nome)."""
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, ano_fixado=texto, historico_liberada=True)
        with hoje(2027, 6, 15), caplog.at_level(logging.WARNING, logger=va.__name__):
            va.ano_vigente()
        assert len(caplog.records) == 1
        mensagem = caplog.records[0].getMessage()
        assert "Maria" not in mensagem and "maria" not in mensagem and "@" not in mensagem
        assert type(texto).__name__ in mensagem

    def test_o_aviso_de_um_inteiro_fora_da_faixa_diz_o_numero(self, settings, caplog):
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, ano_fixado=3000, historico_liberada=True)
        with hoje(2027, 6, 15), caplog.at_level(logging.WARNING, logger=va.__name__):
            va.ano_vigente()
        assert "ano_fixado=3000 " in caplog.records[0].getMessage()

    def test_inteiro_gigante_nao_estoura_o_aviso(self, settings, caplog):
        """`str(10**5000)` estoura no Python 3.12 (limite de dígitos): o aviso diz só o tipo."""
        settings.VIRADA_DE_ANO_ATIVA = True
        Config.objects.update_or_create(
            key="virada_de_ano",
            defaults={"value": {"ativo": True, "ano_fixado": 10**30}, "effective_at": datetime.now(UTC)},
        )
        with hoje(2027, 6, 15), caplog.at_level(logging.WARNING, logger=va.__name__):
            assert va.ano_vigente() == 2027
        assert "ano_fixado=int " in caplog.records[0].getMessage()


# ---------------------------------------------------------------------------------------------------------------
# "Nunca por grupo": vale com RBAC_FONTE=lotacao; com uniao (a volta de emergência) o grupo dá a capacidade
# ---------------------------------------------------------------------------------------------------------------


class TestGrupoEFonteDoPoder:
    def test_com_lotacao_o_grupo_do_dat_sozinho_nao_abre_o_historico(self, ligada, settings):
        settings.RBAC_FONTE = "lotacao"
        so_o_grupo = UsuarioFactory(groups=["DAT"], groups__vinculo=False)
        with hoje(2027, 2, 15):
            assert va.ve_historico(so_o_grupo) is False
            assert va.historico_so_leitura(so_o_grupo, em(2026, 12, 10, 9)) is True

    def test_com_uniao_o_grupo_do_dat_sozinho_da_a_capacidade_e_portanto_o_historico(self, ligada, modo_uniao):
        """Registrado na spec: a volta de emergência soma os grupos, e o grupo do DAT traz `manage_admin_registries`."""
        so_o_grupo = UsuarioFactory(groups=["DAT"], groups__vinculo=False)
        with hoje(2027, 2, 15):
            assert va.ve_historico(so_o_grupo) is True
            assert va.historico_so_leitura(so_o_grupo, em(2026, 12, 10, 9)) is False

    def test_com_uniao_o_grupo_do_controle_sozinho_continua_sem_o_historico(self, ligada, modo_uniao):
        """O Controle não tem `manage_admin_registries`: nem o grupo dele, nem o vínculo, abrem o histórico."""
        so_o_grupo = UsuarioFactory(groups=["Controle"], groups__vinculo=False)
        assert va.ve_historico(so_o_grupo) is False
