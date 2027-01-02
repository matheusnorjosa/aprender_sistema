"""
Virada de ano, ajustes B (A10 do #2505): o PATCH do `ano` para um ano que já existe devolve 400, não 500.

O serializer de edição do registro (`DATRegistroUpdateSerializer`) não leva município e projeto (são imutáveis depois de criado), então
o DRF não monta o validador de unicidade e `unique_dat_registro_municipio_projeto_ano` estourava no banco: 500 `IntegrityError`. Pré-existente
(igual com o interruptor desligado). Cadastro, ação, plano e ciclo já respondiam 400 pelo validador de unicidade do DRF: o teste os trava
junto, para a próxima edição que tirar um campo do serializer não reabrir o buraco.

Hoje, nos testes, é 15/02/2027 (corte padrão 01/02). O alvo é o ano do corrente (2028), então a recusa de histórico não entra no caminho.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportArgumentType=false

from __future__ import annotations

from django.core.cache import cache
from rest_framework.test import APIClient

import pytest

from apps.core.models import DATRegistro
from apps.core.tests.virada_apoio import abrir_o_historico, fechar_o_historico, hoje
from apps.core.tests.virada_dat_apoio import (
    URL_ACOES,
    URL_CADASTROS,
    URL_PLANOS,
    URL_REGISTROS,
    Mundo,
    pessoas,
)

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture(autouse=True)
def _relogio():
    with hoje(2027, 2, 15):
        yield


@pytest.fixture(params=["desligado", "fechada", "aberta"])
def estado(request, settings):
    settings.VIRADA_DE_ANO_ATIVA = request.param != "desligado"
    if request.param == "fechada":
        fechar_o_historico()
    elif request.param == "aberta":
        abrir_o_historico()
    return request.param


def _api(usuario) -> APIClient:
    api = APIClient(raise_request_exception=False)  # um 500 volta como resposta, e o teste o diz
    api.force_authenticate(user=usuario)
    return api


@pytest.mark.parametrize(
    ("url", "tabela"),
    [(URL_REGISTROS, "registros"), (URL_CADASTROS, "cadastros"), (URL_ACOES, "acoes"), (URL_PLANOS, "planos")],
    ids=["registro", "cadastro", "acao", "plano"],
)
def test_patch_do_ano_para_um_ano_que_ja_existe_da_400(estado, url, tabela):
    gente = pessoas()
    mundo = Mundo(gente.dat)
    linha = getattr(mundo, tabela)[2027]
    antes = linha.ano
    resposta = _api(gente.dat).patch(f"{url}{linha.pk}/", {"ano": 2028}, format="json")
    assert resposta.status_code == 400, resposta.content
    linha.refresh_from_db()
    assert linha.ano == antes, "nada foi gravado"


def test_patch_do_ano_do_registro_traz_mensagem_clara_no_campo_ano(estado):
    gente = pessoas()
    mundo = Mundo(gente.dat)
    resposta = _api(gente.dat).patch(f"{URL_REGISTROS}{mundo.registros[2027].pk}/", {"ano": 2028}, format="json")
    assert resposta.status_code == 400, resposta.content
    corpo = resposta.json()
    assert corpo["errors"]["ano"] == ["Já existe um registro deste município e projeto para esse ano."], corpo


def test_patch_do_ano_do_registro_para_sem_ano_quando_ja_existe_um_sem_ano_da_400(estado):
    """`nulls_distinct=False`: dois registros sem ano do mesmo par também colidem."""
    gente = pessoas()
    mundo = Mundo(gente.dat)
    resposta = _api(gente.dat).patch(f"{URL_REGISTROS}{mundo.registros[2027].pk}/", {"ano": None}, format="json")
    assert resposta.status_code == 400, resposta.content


def test_patch_do_ano_do_registro_para_um_ano_livre_continua_dando_200(estado):
    gente = pessoas()
    mundo = Mundo(gente.dat)
    resposta = _api(gente.dat).patch(f"{URL_REGISTROS}{mundo.registros[2027].pk}/", {"ano": 2029}, format="json")
    assert resposta.status_code == 200, resposta.content
    assert DATRegistro.objects.get(pk=mundo.registros[2027].pk).ano == 2029


def test_patch_do_registro_com_o_mesmo_ano_nao_e_duplicata(estado):
    """Repetir o ano que o registro já tem não é mudar para um ano que existe (o corpo inteiro da tela de correção)."""
    gente = pessoas()
    mundo = Mundo(gente.dat)
    resposta = _api(gente.dat).patch(
        f"{URL_REGISTROS}{mundo.registros[2027].pk}/", {"ano": 2027, "obs_formar": "x"}, format="json"
    )
    assert resposta.status_code == 200, resposta.content


def test_ciclo_ja_responde_400_para_ano_que_existe(estado):
    from apps.core.tests.virada_5b_apoio import URL_CICLOS, MundoDasAcoes
    from apps.core.tests.virada_5b_apoio import pessoas as pessoas_5b

    gente = pessoas_5b()
    mundo = MundoDasAcoes(gente.superusuario, gente.superusuario)
    ciclo = mundo.ciclos[2027]
    resposta = _api(gente.superusuario).patch(f"{URL_CICLOS}{ciclo.pk}/", {"ano": 2028}, format="json")
    assert resposta.status_code == 400, resposta.content
    ciclo.refresh_from_db()
    assert ciclo.ano == 2027
