"""
Virada de ano, PR 5b de 7 (decisão de Matheus de 28/12/2026): na pendência de compra
(`/api/dat/compras-materiais/pendencias/`) o evento de HISTÓRICO não atende a compra do corrente para quem não vê o histórico.

Sem a regra, a compra de 2027 do município A e só um evento de novembro de 2026 do mesmo projeto davam "com evento" para o
Controle, e o número dependia de um dado que ele não pode ver (achado F2 da revisão da chave de reserva). Com a regra o evento
passa por `q_visivel_solicitacao`: quem vê o histórico (o superusuário e o DAT, só com a chave de reserva ligada) segue
vendo "com evento"; quem não vê, e todos com a chave desligada (a produção), leem o par como pendente. A regra veio num commit à
parte, fácil de reverter se a decisão mudar.

Hoje, nos testes, é 15/02/2027 (corte padrão 01/02): 2025 e 2026 são histórico.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false

from __future__ import annotations

from typing import NamedTuple

from django.core.cache import cache

import pytest

from apps.core.models import Municipio, Projeto
from apps.core.tests.factories import MunicipioFactory, ProjetoFactory, SolicitacaoFactory, liberar_par
from apps.core.tests.virada_apoio import em, fechar_o_historico, gravar_config, hoje
from apps.core.tests.virada_dat_apoio import URL_COMPRAS, Pessoas, cliente, pessoas

pytestmark = pytest.mark.django_db

URL_PENDENCIAS = f"{URL_COMPRAS}pendencias/"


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
def ligada(settings):
    settings.VIRADA_DE_ANO_ATIVA = True
    gravar_config(ativo=True)


@pytest.fixture
def fechada(settings):
    settings.VIRADA_DE_ANO_ATIVA = True
    fechar_o_historico()


@pytest.fixture
def gente() -> Pessoas:
    return pessoas()


class Pares(NamedTuple):
    com_evento_de_historico: Municipio
    com_evento_do_corrente: Municipio
    sem_evento: Municipio
    projeto: Projeto


@pytest.fixture
def pares() -> Pares:
    """Três municípios com a compra de 2027 do mesmo projeto: um só com evento de novembro de 2026, um com evento de 2027 e
    um sem evento nenhum."""
    projeto = ProjetoFactory()
    historico, corrente, sem = MunicipioFactory(), MunicipioFactory(), MunicipioFactory()
    for municipio in (historico, corrente, sem):
        liberar_par(municipio, projeto, ano_uso=2027)
    SolicitacaoFactory(
        municipio=historico, projeto=projeto, status="aprovado", inicio=em(2026, 11, 10, 9), fim=em(2026, 11, 10, 11)
    )
    SolicitacaoFactory(
        municipio=corrente, projeto=projeto, status="aprovado", inicio=em(2027, 3, 10, 9), fim=em(2027, 3, 10, 11)
    )
    return Pares(historico, corrente, sem, projeto)


def _pendentes(usuario) -> set[str]:
    resposta = cliente(usuario).get(URL_PENDENCIAS)
    assert resposta.status_code == 200, resposta.content
    return {linha["municipio"] for linha in resposta.json()["pendentes"]}


def test_ligada_o_evento_de_historico_nao_atende_a_compra_para_quem_nao_o_ve(ligada, gente, pares):
    assert _pendentes(gente.controle) == {pares.com_evento_de_historico.nome, pares.sem_evento.nome}


@pytest.mark.parametrize("persona", ["superusuario", "dat"])
def test_ligada_quem_e_do_historico_segue_vendo_o_evento_de_historico_atender(ligada, gente, pares, persona):
    assert _pendentes(getattr(gente, persona)) == {pares.sem_evento.nome}


@pytest.mark.parametrize("persona", ["superusuario", "dat", "controle"])
def test_fechada_ninguem_ve_o_evento_de_historico_atender_a_compra(fechada, gente, pares, persona):
    assert _pendentes(getattr(gente, persona)) == {pares.com_evento_de_historico.nome, pares.sem_evento.nome}


@pytest.mark.parametrize("estado", ["mestre_desligado", "campo_ativo_desligado"])
def test_desligado_o_evento_de_qualquer_ano_atende_a_compra(settings, gente, pares, estado):
    if estado == "campo_ativo_desligado":
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=False)
    assert _pendentes(gente.controle) == {pares.sem_evento.nome}


def test_na_carencia_o_evento_do_ano_anterior_ainda_atende_a_compra(ligada, gente, pares):
    with hoje(2027, 1, 15):
        assert _pendentes(gente.controle) == {pares.sem_evento.nome}


def test_ligada_os_totais_saem_do_mesmo_recorte_da_lista(ligada, gente, pares):
    corpo = cliente(gente.controle).get(URL_PENDENCIAS).json()
    assert (corpo["total_com_compra"], corpo["total_com_evento"], corpo["total_pendentes"]) == (3, 1, 2)
    corpo = cliente(gente.superusuario).get(URL_PENDENCIAS).json()
    assert (corpo["total_com_compra"], corpo["total_com_evento"], corpo["total_pendentes"]) == (3, 2, 1)
