"""
Virada de ano, PR 5a de 7: o total de compras do mapa (`/api/metrics/map/`: `totals.compras`, `compras` por estado e por
município) conta só as compras que a pessoa vê. Interruptor desligado por padrão.

Decisão de Matheus de 23/12/2026: o mapa conta só as compras do ano corrente para quem não é do histórico (a Diretoria
passa a ver 1 onde via 2); o DAT e o superusuário seguem vendo todas (com a chave de reserva LIGADA, `historico_liberada=True` explícito; desligada
contam o mesmo que a Diretoria: `test_virada_dat_historico_fechado.py`). "Do ano corrente" é o recorte de visibilidade da
própria compra (o `ano_uso`: o ano vigente, os seguintes e, até a data de corte, o anterior; ano nulo conta), o mesmo da
lista de compras. A regra da compra (`services/compra_elegibilidade.py`: quem pode criar evento onde) segue aceitando
compra de qualquer ano e NÃO muda.

Hoje, nos testes, é 15/02/2027 (corte padrão 01/02).
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false

from __future__ import annotations

from typing import Any, NamedTuple

from django.core.cache import cache

import pytest

from apps.core.models import DATCompra, Municipio, Projeto
from apps.core.services.compra_elegibilidade import municipios_liberados, par_liberado
from apps.core.tests.factories import MunicipioFactory, ProjetoFactory, SolicitacaoFactory
from apps.core.tests.virada_apoio import em, gravar_config, hoje
from apps.core.tests.virada_dat_apoio import URL_MAPA, Pessoas, cliente, pessoas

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


@pytest.fixture
def ligada(settings):
    settings.VIRADA_DE_ANO_ATIVA = True
    gravar_config(ativo=True, historico_liberada=True)


@pytest.fixture
def gente() -> Pessoas:
    return pessoas()


class Cenario(NamedTuple):
    projeto: Projeto
    a: Municipio  # CE: evento de 2027 e compra de 2027
    b: Municipio  # SP: evento de novembro de 2026 e compra de 2026
    c: Municipio  # CE: compra sem ano
    d: Municipio  # CE: compra de 2028
    e: Municipio  # CE: compras de 2026 e de 2027 do MESMO par (conta uma vez)


def _compra(gente: Pessoas, municipio: Municipio, projeto: Projeto, ano: int | None, **extra: Any) -> DATCompra:
    return DATCompra.objects.create(
        municipio=municipio,
        projeto=projeto,
        descricao_produto="Kit",
        quantidade=5,
        ano_uso=ano,
        data_compra=extra.pop("data_compra", None),
        created_by=gente.dat,
        **extra,
    )


@pytest.fixture
def cenario(gente) -> Cenario:
    projeto = ProjetoFactory()
    a = MunicipioFactory(uf="CE", latitude=-3.7, longitude=-38.5)
    b = MunicipioFactory(uf="SP", latitude=-23.5, longitude=-46.6)
    c, d, e = (MunicipioFactory(uf="CE", latitude=-4.0, longitude=-38.0) for _ in range(3))
    SolicitacaoFactory(
        status="aprovado", municipio=a, projeto=projeto, inicio=em(2027, 2, 20, 9), fim=em(2027, 2, 20, 11)
    )
    SolicitacaoFactory(
        status="aprovado", municipio=b, projeto=projeto, inicio=em(2026, 11, 5, 9), fim=em(2026, 11, 5, 11)
    )
    _compra(gente, a, projeto, 2027)
    _compra(gente, b, projeto, 2026)
    _compra(gente, c, projeto, None)
    _compra(gente, d, projeto, 2028)
    _compra(gente, e, projeto, 2026)
    _compra(gente, e, projeto, 2027)
    return Cenario(projeto, a, b, c, d, e)


def _mapa(c, **params: Any) -> dict[str, Any]:
    resposta = c.get(URL_MAPA, params)
    assert resposta.status_code == 200, resposta.content
    corpo = resposta.json()
    return {
        "total": corpo["totals"]["compras"],
        "eventos": corpo["totals"]["all"],
        "por_uf": {i["uf"]: i["compras"] for i in corpo["by_uf"]},
        "soma_por_uf": sum(i["compras"] for i in corpo["by_uf"]),
        "por_municipio": {i["municipio"]: i["compras"] for i in corpo["by_municipio"]},
    }


def test_ligado_a_diretoria_ve_1_evento_e_so_as_compras_do_corrente(ligada, gente, cenario):
    mapa = _mapa(cliente(gente.diretoria))
    assert mapa["eventos"] == 1
    assert mapa["total"] == 4  # a (2027), c (sem ano), d (2028) e e (2027); b e a compra de 2026 de e ficam de fora
    assert mapa["por_uf"] == {"CE": 4}
    assert mapa["soma_por_uf"] == mapa["total"], "o total nunca é maior que a soma por estado"
    assert mapa["por_municipio"][cenario.a.nome] == 1


@pytest.mark.parametrize("persona", ["superusuario", "dat"])
def test_ligado_quem_e_do_historico_ve_todas_as_compras(ligada, gente, cenario, persona):
    mapa = _mapa(cliente(getattr(gente, persona)))
    assert mapa["eventos"] == 2
    assert mapa["total"] == 5  # a, b, c, d, e (o par de e conta uma vez)
    assert mapa["por_uf"] == {"CE": 4, "SP": 1}


def test_na_carencia_a_diretoria_ainda_ve_a_compra_do_ano_anterior(ligada, gente, cenario):
    with hoje(2027, 1, 15):
        mapa = _mapa(cliente(gente.diretoria))
    assert mapa["total"] == 5
    assert mapa["eventos"] == 2


@pytest.mark.parametrize("estado", ["mestre_desligado", "campo_ativo_desligado"])
def test_desligado_a_diretoria_ve_todas_as_compras(settings, gente, cenario, estado):
    if estado == "campo_ativo_desligado":
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=False)
    assert _mapa(cliente(gente.diretoria))["total"] == 5


def test_ligado_os_filtros_do_mapa_somam_ao_recorte_e_nunca_o_ampliam(ligada, gente, cenario):
    c = cliente(gente.diretoria)
    assert _mapa(c, uf="CE")["total"] == 4
    assert _mapa(c, uf="SP")["total"] == 0  # a compra de SP é de 2026
    assert _mapa(c, projeto_id=cenario.projeto.pk)["total"] == 4
    assert _mapa(cliente(gente.dat), uf="SP")["total"] == 1


def test_ligado_o_filtro_de_datas_olha_a_data_da_compra_e_o_recorte_continua(ligada, gente, cenario):
    DATCompra.objects.filter(municipio=cenario.a).update(data_compra="2027-01-10")
    DATCompra.objects.filter(municipio=cenario.b).update(data_compra="2027-01-10")
    c = cliente(gente.diretoria)
    assert _mapa(c, data_inicio="2027-01-01", data_fim="2027-01-31")["total"] == 1
    assert _mapa(cliente(gente.dat), data_inicio="2027-01-01", data_fim="2027-01-31")["total"] == 2


def test_ligado_a_regra_da_compra_segue_aceitando_compra_de_qualquer_ano(ligada, gente, cenario):
    """A regra que libera criar evento no município NÃO é filtrada por ano (D2 da virada): o mapa é só leitura."""
    assert par_liberado(cenario.b.pk, cenario.projeto)
    assert municipios_liberados(Municipio.objects.filter(pk=cenario.b.pk), cenario.projeto).exists()
