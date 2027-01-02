"""
Virada de ano, ajustes B (lacuna de auditoria do PR 5a): o ANO nas linhas NOVAS da trilha de compra e de plano.

A linha de trilha de uma compra ou de um plano APAGADOS sumia para TODOS, o DAT inclusive (com a chave de reserva desligada): nenhum
retrato trazia o ano e a linha viva já não existia (a falta de dado nega). Agora a compra grava `ano_uso` (criação, edição de/para e
exclusão) e o plano grava `ano` (a exclusão é a única linha dele) no `details`. `filtrar_linhas_do_dat` já lia essa chave quando a
linha viva não existe mais (`LINHAS_DO_DAT`); só faltava quem a gravasse. As linhas ANTIGAS (sem a chave) seguem fechadas.

Hoje, nos testes, é 15/02/2027 (corte padrão 01/02): 2025 e 2026 são histórico; o ano nulo é do corrente.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false

from __future__ import annotations

from typing import Any

from django.core.cache import cache

import pytest

from apps.core.models import AuditLog, DATCompra, PlanoFormacoes
from apps.core.tests.factories import MunicipioFactory, ProjetoFactory
from apps.core.tests.virada_apoio import abrir_o_historico, fechar_o_historico, hoje
from apps.core.tests.virada_dat_apoio import URL_AUDITORIA, URL_COMPRAS, URL_PLANOS, Mundo, Pessoas, cliente, pessoas

pytestmark = pytest.mark.django_db

INEXISTENTE = 987654


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture(autouse=True)
def _relogio():
    with hoje(2027, 2, 15):
        yield


@pytest.fixture
def gente() -> Pessoas:
    return pessoas()


@pytest.fixture
def mundo(gente) -> Mundo:
    return Mundo(gente.dat)


@pytest.fixture
def ligado(settings):
    settings.VIRADA_DE_ANO_ATIVA = True


def _ids(quem, modelo: str) -> set[int]:
    resposta = cliente(quem).get(URL_AUDITORIA, {"page_size": 100, "model_name": modelo})
    assert resposta.status_code == 200, resposta.content
    corpo = resposta.json()
    return {i["id"] for i in (corpo["results"] if isinstance(corpo, dict) else corpo)}


def _linhas_da_compra(compra_id: int) -> list[AuditLog]:
    return list(AuditLog.objects.filter(model_name="DATCompra", details__dat_compra_id=compra_id).order_by("id"))


def _linhas_do_plano(plano_id: int) -> list[AuditLog]:
    return list(AuditLog.objects.filter(model_name="PlanoFormacoes", details__plano_id=plano_id).order_by("id"))


def _compra_criada_editada_e_apagada(gente, mundo, ano: int | None) -> int:
    """Cria (Controle), edita o lado do kit (Controle) e apaga (DAT) uma compra de `ano` pela API; devolve o id que apagou."""
    corpo = mundo.corpo_da_compra(ano, tipo="Aluno", conta_para_codigos=True)
    criada = cliente(gente.controle).post(URL_COMPRAS, corpo, format="json")
    assert criada.status_code == 201, criada.content
    compra_id = criada.json()["id"]
    editada = cliente(gente.controle).patch(f"{URL_COMPRAS}{compra_id}/", {"tipo": "Professor"}, format="json")
    assert editada.status_code == 200, editada.content
    apagada = cliente(gente.dat).delete(f"{URL_COMPRAS}{compra_id}/")
    assert apagada.status_code == 204, apagada.content
    assert not DATCompra.objects.filter(pk=compra_id).exists()
    return compra_id


def _plano_criado_e_apagado(gente, mundo, ano: int, capturar) -> int:
    """Cria e apaga (DAT) um plano de `ano` pela API. A trilha dele passa por `registrar_auditoria`, que grava no `on_commit`:
    o teste executa os callbacks do commit que a transação do teste nunca faz."""
    corpo = {"municipio": MunicipioFactory().pk, "projeto": ProjetoFactory().pk, "ano": ano}
    criado = cliente(gente.dat).post(URL_PLANOS, corpo, format="json")
    assert criado.status_code == 201, criado.content
    plano_id = criado.json()["id"]
    with capturar(execute=True):
        apagado = cliente(gente.dat).delete(f"{URL_PLANOS}{plano_id}/")
    assert apagado.status_code == 204, apagado.content
    assert not PlanoFormacoes.objects.filter(pk=plano_id).exists()
    return plano_id


# ---------------------------------------------------------------------------------------------------------------
# O conteúdo das linhas novas
# ---------------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize("ano", [2027, None])
def test_a_compra_grava_o_ano_de_uso_na_criacao_na_edicao_e_na_exclusao(gente, mundo, ano):
    compra_id = _compra_criada_editada_e_apagada(gente, mundo, ano)
    linhas = _linhas_da_compra(compra_id)
    acoes = [linha.action for linha in linhas]
    assert acoes == [AuditLog.Action.CREATE, AuditLog.Action.UPDATE, AuditLog.Action.DELETE], acoes
    for linha in linhas:
        assert "ano_uso" in linha.details, linha.details
        assert linha.details["ano_uso"] == ano, linha.details


def test_o_plano_grava_o_ano_na_exclusao(gente, mundo, django_capture_on_commit_callbacks):
    plano_id = _plano_criado_e_apagado(gente, mundo, 2027, django_capture_on_commit_callbacks)
    (linha,) = _linhas_do_plano(plano_id)
    assert linha.action == AuditLog.Action.DELETE
    assert linha.details["ano"] == 2027, linha.details


def test_o_retrato_continua_sem_dado_pessoal(gente, mundo):
    """A chave nova é só um número: nada de nome, CPF ou e-mail entra no retrato."""
    compra_id = _compra_criada_editada_e_apagada(gente, mundo, 2027)
    for linha in _linhas_da_compra(compra_id):
        assert set(linha.details) <= {
            "dat_compra_id",
            "origem",
            "municipio_id",
            "projeto_id",
            "quantidade",
            "tipo",
            "conta_para_codigos",
            "registro_criado_id",
            "campo",
            "de",
            "para",
            "ano_uso",
        }, linha.details


# ---------------------------------------------------------------------------------------------------------------
# Quem lê a trilha de uma compra ou de um plano APAGADOS
# ---------------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize("ano", [2027, None])
@pytest.mark.parametrize("estado", ["fechada", "aberta"])
def test_compra_do_corrente_apagada_segue_na_trilha_para_o_controle_e_o_dat(ligado, gente, mundo, ano, estado):
    (fechar_o_historico if estado == "fechada" else abrir_o_historico)()
    compra_id = _compra_criada_editada_e_apagada(gente, mundo, ano)
    esperadas = {linha.pk for linha in _linhas_da_compra(compra_id)}
    assert len(esperadas) == 3
    for quem in (gente.controle, gente.dat, gente.superusuario):
        assert esperadas <= _ids(quem, "DATCompra"), quem


@pytest.mark.parametrize("estado", ["fechada", "aberta"])
def test_plano_do_corrente_apagado_segue_na_trilha_para_o_controle_e_o_dat(
    ligado, gente, mundo, estado, django_capture_on_commit_callbacks
):
    (fechar_o_historico if estado == "fechada" else abrir_o_historico)()
    plano_id = _plano_criado_e_apagado(gente, mundo, 2027, django_capture_on_commit_callbacks)
    esperadas = {linha.pk for linha in _linhas_do_plano(plano_id)}
    for quem in (gente.controle, gente.dat, gente.superusuario):
        assert esperadas <= _ids(quem, "PlanoFormacoes"), quem


def test_compra_de_historico_apagada_so_aparece_a_quem_ve_o_historico(ligado, gente, mundo):
    abrir_o_historico()  # só com a chave ligada alguém escreve em 2026
    compra_id = _compra_criada_editada_e_apagada_no_historico(gente, mundo)
    linhas = {linha.pk for linha in _linhas_da_compra(compra_id)}
    assert len(linhas) == 3
    assert linhas <= _ids(gente.dat, "DATCompra")
    assert linhas <= _ids(gente.superusuario, "DATCompra")
    assert not linhas & _ids(gente.controle, "DATCompra")
    fechar_o_historico()
    for quem in (gente.controle, gente.dat, gente.superusuario):
        assert not linhas & _ids(quem, "DATCompra"), "com a chave desligada ninguém lê o histórico, nem o DAT"


def _compra_criada_editada_e_apagada_no_historico(gente, mundo) -> int:
    corpo = mundo.corpo_da_compra(2026, tipo="Aluno", conta_para_codigos=True)
    criada = cliente(gente.dat).post(URL_COMPRAS, corpo, format="json")
    assert criada.status_code == 201, criada.content
    compra_id = criada.json()["id"]
    editada = cliente(gente.dat).patch(f"{URL_COMPRAS}{compra_id}/", {"tipo": "Professor"}, format="json")
    assert editada.status_code == 200, editada.content
    assert cliente(gente.dat).delete(f"{URL_COMPRAS}{compra_id}/").status_code == 204
    return compra_id


def test_plano_de_historico_apagado_so_aparece_a_quem_ve_o_historico(
    ligado, gente, mundo, django_capture_on_commit_callbacks
):
    abrir_o_historico()
    plano_id = _plano_criado_e_apagado(gente, mundo, 2026, django_capture_on_commit_callbacks)
    linhas = {linha.pk for linha in _linhas_do_plano(plano_id)}
    assert linhas and linhas <= _ids(gente.dat, "PlanoFormacoes")
    assert not linhas & _ids(gente.controle, "PlanoFormacoes")
    fechar_o_historico()
    for quem in (gente.controle, gente.dat, gente.superusuario):
        assert not linhas & _ids(quem, "PlanoFormacoes")


def test_linha_antiga_sem_o_ano_de_compra_ou_plano_apagados_continua_fechada(ligado, gente, mundo):
    """As linhas gravadas ANTES desta mudança não têm o ano e a linha viva não existe: seguem fechadas para quem não vê o histórico."""
    fechar_o_historico()
    antiga_compra = AuditLog.objects.create(
        action=AuditLog.Action.DELETE, model_name="DATCompra", details={"dat_compra_id": INEXISTENTE}
    )
    antigo_plano = AuditLog.objects.create(
        action=AuditLog.Action.DELETE, model_name="PlanoFormacoes", details={"plano_id": INEXISTENTE}
    )
    for quem in (gente.controle, gente.dat, gente.superusuario):
        assert antiga_compra.pk not in _ids(quem, "DATCompra")
        assert antigo_plano.pk not in _ids(quem, "PlanoFormacoes")
    abrir_o_historico()
    assert antiga_compra.pk in _ids(gente.dat, "DATCompra")
    assert antigo_plano.pk in _ids(gente.dat, "PlanoFormacoes")
    assert antiga_compra.pk not in _ids(gente.controle, "DATCompra")


def test_a_linha_nova_com_ano_de_historico_e_a_viva_do_corrente_fecha(ligado, gente, mundo):
    """A linha viva existe e é do corrente, mas o retrato diz histórico (o ano mudou depois): o retrato vale, a linha fecha."""
    fechar_o_historico()
    linha = AuditLog.objects.create(
        action=AuditLog.Action.UPDATE,
        model_name="DATCompra",
        details={"dat_compra_id": mundo.compras[2027].pk, "ano_uso": 2026},
    )
    assert linha.pk not in _ids(gente.controle, "DATCompra")


def test_desligado_as_linhas_novas_levam_a_chave_e_todos_leem_tudo(gente, mundo, settings):
    """Mecanismo desligado: ninguém é filtrado; a chave nova está lá do mesmo jeito (só o `details` das linhas novas muda)."""
    settings.VIRADA_DE_ANO_ATIVA = False
    compra_id = _compra_criada_editada_e_apagada(gente, mundo, 2027)
    linhas = _linhas_da_compra(compra_id)
    assert [linha.details["ano_uso"] for linha in linhas] == [2027, 2027, 2027]
    assert {linha.pk for linha in linhas} <= _ids(gente.controle, "DATCompra")


def _detalhes(linha: AuditLog) -> dict[str, Any]:
    return dict(linha.details)
