"""
LIB-64 PR 2: auditoria diária das funções do setor (tarefa agendada do Celery, plano de 23/11/2026).

Compara o que as tabelas dão com a última versão registrada (`FuncoesSetorVersao`). Diferença é mudança por
fora da tela (shell, script, `.update()`): sai no log como ERROR, só com o nome interno da gerência.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportAttributeAccessIssue=false

from __future__ import annotations

import logging

import pytest

from apps.core.models import FuncaoSetor, Gerencia, PermissaoFuncional
from apps.core.tasks import auditar_funcoes_setor
from config.celery import app

pytestmark = pytest.mark.django_db


def test_agendada_todo_dia():
    entrada = app.conf.beat_schedule["funcoes-setor-auditoria-diaria"]
    assert entrada["task"] == "apps.core.tasks.auditar_funcoes_setor"


def test_quieta_quando_bate_com_a_versao(caplog):
    Gerencia.objects.create(nome="G DIARIA OK", nome_setor="Diaria ok")
    with caplog.at_level(logging.INFO, logger="apps.core.tasks"):
        resultado = auditar_funcoes_setor()
    assert resultado == {"divergencias": []}
    assert not [r for r in caplog.records if r.levelno >= logging.ERROR]


def test_acusa_mudanca_por_fora(caplog):
    g = Gerencia.objects.create(nome="G DIARIA FORA", nome_setor="Diaria fora")
    funcao = FuncaoSetor.objects.get(gerencia=g, papel_base="FORMADOR")
    funcao.capacidades.add(PermissaoFuncional.objects.get(codename="view_map_metrics"))

    with caplog.at_level(logging.INFO, logger="apps.core.tasks"):
        resultado = auditar_funcoes_setor()

    assert resultado == {"divergencias": [["G DIARIA FORA", "difere da versão 1"]]}
    erros = [r.getMessage() for r in caplog.records if r.levelno >= logging.ERROR]
    assert erros and "G DIARIA FORA" in erros[0]
