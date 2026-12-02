"""
LIB-64 PR 2: auditoria diária das funções do setor (tarefa agendada do Celery, plano de 23/11/2026).

Compara o que as tabelas dão com a última versão registrada (`FuncoesSetorVersao`). Diferença é mudança por
fora da tela (shell, script, `.update()`): sai no log como ERROR, só com o nome interno da gerência.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportAttributeAccessIssue=false

from __future__ import annotations

import logging

from rest_framework.test import APIClient

import pytest

from apps.core.models import FuncaoSetor, Gerencia, NotificacaoInterna, PermissaoFuncional
from apps.core.services.funcoes_setor import gravar_versao_se_mudou
from apps.core.tasks import auditar_funcoes_setor
from apps.core.tests.factories import UsuarioFactory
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


def _mexe_por_fora(g: Gerencia, codename: str = "view_map_metrics") -> None:
    FuncaoSetor.objects.get(gerencia=g, papel_base="FORMADOR").capacidades.add(
        PermissaoFuncional.objects.get(codename=codename)
    )


def test_notifica_cada_superusuario_ativo_sem_dado_pessoal():
    s1 = UsuarioFactory(superuser=True, first_name="Pessoa", last_name="Sigilosa")
    s2 = UsuarioFactory(superuser=True)
    inativo = UsuarioFactory(superuser=True, is_active=False)
    comum = UsuarioFactory()
    g = Gerencia.objects.create(nome="G DIARIA NOTIFICA", nome_setor="Diaria notifica")
    _mexe_por_fora(g)

    auditar_funcoes_setor()

    notas = NotificacaoInterna.objects.filter(titulo__contains="G DIARIA NOTIFICA")
    assert sorted(n.destinatario_id for n in notas) == sorted([s1.pk, s2.pk])
    assert not NotificacaoInterna.objects.filter(destinatario__in=[inativo, comum]).exists()
    nota = notas[0]
    assert "difere da versão 1" in nota.titulo
    texto = nota.titulo + nota.mensagem
    for pessoal in (s1.username, s1.email, "Sigilosa", s1.cpf):
        assert pessoal not in texto


def test_nao_repete_enquanto_a_mesma_divergencia_continua():
    su = UsuarioFactory(superuser=True)
    _mexe_por_fora(Gerencia.objects.create(nome="G DIARIA REPETE", nome_setor="Diaria repete"))

    auditar_funcoes_setor()
    auditar_funcoes_setor()

    assert NotificacaoInterna.objects.filter(destinatario=su).count() == 1


def test_avisa_de_novo_quando_aparece_outra_divergencia():
    su = UsuarioFactory(superuser=True)
    g = Gerencia.objects.create(nome="G DIARIA DE NOVO", nome_setor="Diaria de novo")
    _mexe_por_fora(g)
    auditar_funcoes_setor()
    gravar_versao_se_mudou(g, origem="tela")  # a diferença some: a versão 2 registra o estado
    auditar_funcoes_setor()
    _mexe_por_fora(g, "view_overview_dashboard")

    auditar_funcoes_setor()

    titulos = sorted(NotificacaoInterna.objects.filter(destinatario=su).values_list("titulo", flat=True))
    assert len(titulos) == 2
    assert "difere da versão 2" in titulos[1]


def test_quieta_nao_notifica():
    su = UsuarioFactory(superuser=True)
    Gerencia.objects.create(nome="G DIARIA SEM NOTA", nome_setor="Diaria sem nota")
    auditar_funcoes_setor()
    assert not NotificacaoInterna.objects.filter(destinatario=su).exists()


def test_superusuario_ve_a_notificacao_na_caixa():
    su = UsuarioFactory(superuser=True)
    _mexe_por_fora(Gerencia.objects.create(nome="G DIARIA CAIXA", nome_setor="Diaria caixa"))
    auditar_funcoes_setor()
    client = APIClient()
    client.force_authenticate(su)

    resp = client.get("/api/notificacoes-internas/")

    assert resp.status_code == 200, resp.content
    assert "G DIARIA CAIXA" in resp.content.decode()


@pytest.mark.parametrize(
    ("papel", "codename", "tipo"),
    [
        ("FORMADOR", "import_spreadsheet", "trava_tecnica"),
        ("COORDENADOR", "approve_solicitation", "trava_aprovar"),
        ("COORDENADOR", "access_integra", "trava_integra"),
        ("GERENTE", "publish_setor_solicitacao", "trava_publicar"),
    ],
)
def test_acusa_trava_gravada_por_fora_e_notifica(papel, codename, tipo):
    """Decisão A11 do dono (02/12/2026): a auditoria das 07:00 acusa também as travas, mesmo com a versão em dia."""
    su = UsuarioFactory(superuser=True)
    g = Gerencia.objects.create(nome="G DIARIA TRAVA", nome_setor="Diaria trava")
    FuncaoSetor.objects.get(gerencia=g, papel_base=papel).capacidades.add(
        PermissaoFuncional.objects.get(codename=codename)
    )
    gravar_versao_se_mudou(g, origem="seed")  # a versão bate: só a trava acusa

    resultado = auditar_funcoes_setor()

    assert [nome for nome, _ in resultado["divergencias"]] == ["G DIARIA TRAVA"]
    assert tipo in resultado["divergencias"][0][1]
    assert NotificacaoInterna.objects.filter(destinatario=su, titulo__contains="G DIARIA TRAVA").exists()


def test_trava_que_volta_avisa_de_novo_e_nao_culpa_a_versao():
    """A trava corrigida que volta (com versão nova) avisa de novo, mesmo com o aviso velho lido; e o texto diz que é
    trava, não divergência de versão."""
    su = UsuarioFactory(superuser=True)
    g = Gerencia.objects.create(nome="G DIARIA TRAVA VOLTA", nome_setor="Diaria trava volta")
    coord = FuncaoSetor.objects.get(gerencia=g, papel_base="COORDENADOR")
    aprovar = PermissaoFuncional.objects.get(codename="approve_solicitation")
    coord.capacidades.add(aprovar)
    gravar_versao_se_mudou(g, origem="seed")
    auditar_funcoes_setor()
    [nota] = NotificacaoInterna.objects.filter(destinatario=su)
    assert "trava" in nota.titulo.lower()
    assert "não batem com a última versão" not in nota.mensagem
    nota.marcar_lida()
    coord.capacidades.remove(aprovar)
    gravar_versao_se_mudou(g, origem="seed")
    assert auditar_funcoes_setor() == {"divergencias": []}
    coord.capacidades.add(aprovar)
    gravar_versao_se_mudou(g, origem="seed")

    auditar_funcoes_setor()

    assert NotificacaoInterna.objects.filter(destinatario=su, lida=False).count() == 1
