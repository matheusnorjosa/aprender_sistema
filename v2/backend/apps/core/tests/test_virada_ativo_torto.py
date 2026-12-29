"""
Virada de ano, ajustes A (F3 do #2504): o `ativo` torto no `Config` falha ABERTO (tudo visível) e agora AVISA no log.

`interruptor_ligado()` só liga com o booleano `True`. `"true"` entre aspas, `1`, lista e nulo desligam o mecanismo em
silêncio, e o histórico aparece para todos (a chave de reserva nem é lida). O padrão NÃO muda (falta de linha, `ativo`
ausente e `false` seguem desligados); o que muda é o aviso: um por TIPO e por processo, só o tipo, nunca o que foi digitado
(o `Config` é texto livre e pode ter nome ou e-mail), como já se faz com `ano_fixado` e `corte`.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false

from __future__ import annotations

import logging
from datetime import datetime
from typing import Any
from unittest import mock

from django.core.cache import cache

import pytest

from apps.core.models import Config
from apps.core.services import visibilidade_ano as va
from apps.core.tests.virada_apoio import UTC, hoje

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _avisos_zerados():
    cache.clear()
    va._avisar_ativo_invalido.cache_clear()
    yield
    va._avisar_ativo_invalido.cache_clear()
    cache.clear()


def _gravar(valor: Any) -> None:
    Config.objects.update_or_create(key="virada_de_ano", defaults={"value": valor, "effective_at": datetime.now(UTC)})


def _avisos(caplog: Any) -> list[str]:
    return [r.getMessage() for r in caplog.records if r.name == va.__name__ and r.levelno == logging.WARNING]


@pytest.mark.parametrize(
    ("ativo", "tipo"),
    [
        ("true", "str"),
        ("sim", "str"),
        (1, "int"),
        (0, "int"),
        (1.0, "float"),
        ([True], "list"),
        ({"a": 1}, "dict"),
        (None, "NoneType"),
    ],
)
def test_ativo_que_nao_e_booleano_avisa_o_tipo_e_continua_desligado(settings, caplog, ativo, tipo):
    settings.VIRADA_DE_ANO_ATIVA = True
    _gravar({"ativo": ativo, "historico_liberada": True})
    with hoje(2027, 2, 15), caplog.at_level(logging.WARNING, logger=va.__name__):
        assert va.interruptor_ligado() is False
    avisos = _avisos(caplog)
    assert len(avisos) == 1, avisos
    assert "ativo" in avisos[0] and tipo in avisos[0]


@pytest.mark.parametrize("ativo", [True, False])
def test_ativo_booleano_nao_avisa(settings, caplog, ativo):
    settings.VIRADA_DE_ANO_ATIVA = True
    _gravar({"ativo": ativo})
    with hoje(2027, 2, 15), caplog.at_level(logging.WARNING, logger=va.__name__):
        assert va.interruptor_ligado() is ativo
    assert _avisos(caplog) == []


@pytest.mark.parametrize("valor", [{}, {"corte": None, "historico_liberada": True}])
def test_ativo_ausente_nao_avisa_e_e_desligado(settings, caplog, valor):
    """Falta de linha e `ativo` ausente são o padrão: desligado, sem aviso."""
    settings.VIRADA_DE_ANO_ATIVA = True
    _gravar(valor)
    with hoje(2027, 2, 15), caplog.at_level(logging.WARNING, logger=va.__name__):
        assert va.interruptor_ligado() is False
    assert _avisos(caplog) == []


def test_sem_a_linha_do_config_nao_avisa_e_e_desligado(settings, caplog):
    """O estado de produção hoje: a variável mestra ligada e nenhuma linha `virada_de_ano`."""
    settings.VIRADA_DE_ANO_ATIVA = True
    assert not Config.objects.filter(key="virada_de_ano").exists()
    with hoje(2027, 2, 15), caplog.at_level(logging.WARNING, logger=va.__name__):
        assert va.interruptor_ligado() is False
    assert _avisos(caplog) == []


def test_o_mestre_desligado_nem_le_o_config_nem_avisa(settings, caplog):
    settings.VIRADA_DE_ANO_ATIVA = False
    _gravar({"ativo": "true"})
    with mock.patch.object(va, "get_cfg", side_effect=AssertionError("o Config não pode ser lido")):
        with caplog.at_level(logging.WARNING, logger=va.__name__):
            assert va.interruptor_ligado() is False
    assert _avisos(caplog) == []


def test_o_aviso_diz_so_o_tipo_e_nunca_o_que_foi_digitado(settings, caplog):
    settings.VIRADA_DE_ANO_ATIVA = True
    digitado = "valor-torto-para-o-teste"
    _gravar({"ativo": digitado})
    with hoje(2027, 2, 15), caplog.at_level(logging.WARNING, logger=va.__name__):
        va.interruptor_ligado()
    mensagem = _avisos(caplog)[0]
    assert digitado not in mensagem and "torto" not in mensagem and "str" in mensagem


def test_avisa_uma_vez_por_tipo_e_nao_a_cada_leitura(settings, caplog):
    settings.VIRADA_DE_ANO_ATIVA = True
    _gravar({"ativo": "true"})
    with hoje(2027, 2, 15), caplog.at_level(logging.WARNING, logger=va.__name__):
        for _ in range(5):
            va.interruptor_ligado()
        _gravar({"ativo": "false"})  # outro valor do MESMO tipo: o aviso é por tipo
        cache.clear()
        va.interruptor_ligado()
    assert len(_avisos(caplog)) == 1
    caplog.clear()
    _gravar({"ativo": 1})
    cache.clear()
    with hoje(2027, 2, 15), caplog.at_level(logging.WARNING, logger=va.__name__):
        va.interruptor_ligado()
    assert len(_avisos(caplog)) == 1, "outro tipo avisa de novo"


def test_o_padrao_nao_mudou_o_ativo_torto_mostra_o_historico_a_todos(settings):
    """Controle positivo de que o aviso é só aviso: com `ativo` torto, nenhum `Q` filtra (como antes do ajuste)."""
    settings.VIRADA_DE_ANO_ATIVA = True
    _gravar({"ativo": "true", "historico_liberada": False})
    with hoje(2027, 2, 15):
        assert va.interruptor_ligado() is False
        assert va.historico_so_leitura(None, 2020) is False
