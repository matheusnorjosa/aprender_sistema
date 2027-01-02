"""
Virada de ano, PR 5b de 7: o Relacionamento (demandas, resumo, relatório, busca de municípios, histórico do município) lê e
escreve pelo filtro de ano. Interruptor desligado por padrão.

Hoje, nos testes, é 15/02/2027 (corte padrão 01/02). Regra de leitura (decisões de Matheus, 22/12/2026, #2458): só o superusuário
e o DAT veem o histórico, e só com a chave de reserva LIGADA; os demais veem o ano corrente em diante. A demanda ABERTA (não
concluída) continua visível até ser concluída (D6); a concluída segue o ano do contato. O DAT não abre o Relacionamento (403, com
a chave ligada ou desligada): quem se compara é o superusuário.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false, reportUnknownLambdaType=false

from __future__ import annotations

from datetime import date
from types import SimpleNamespace
from typing import Any

from django.core.cache import cache
from django.db import connection
from django.http import Http404
from django.test.utils import CaptureQueriesContext

import pytest

from apps.core.models import Demanda, EncaminhamentoDemanda
from apps.core.tests.factories import MunicipioFactory, ProjetoFactory, liberar_par
from apps.core.tests.virada_5b_apoio import (
    CODIGO_HISTORICO_FECHADO,
    URL_CATEGORIAS,
    URL_DEMANDAS,
    URL_MUNICIPIOS,
    MundoDasDemandas,
    Pessoas,
    cliente,
    ids,
    itens,
    mesma_resposta,
    pessoas,
)
from apps.core.tests.virada_apoio import abrir_o_historico, fechar_o_historico, gravar_config, hoje
from apps.core.tests.virada_dat_apoio import ANOS, Mundo

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture(autouse=True)
def _relogio():
    """15/02/2027, 12h em Fortaleza: depois do corte padrão (01/02), então 2026 já é histórico."""
    with hoje(2027, 2, 15):
        yield


@pytest.fixture
def ligada(settings):
    """Interruptor ligado e a chave de reserva LIGADA: o superusuário vê o histórico."""
    settings.VIRADA_DE_ANO_ATIVA = True
    gravar_config(ativo=True, historico_liberada=True)


@pytest.fixture
def fechada(settings):
    """Interruptor ligado e a chave de reserva DESLIGADA (a produção): ninguém vê o histórico."""
    settings.VIRADA_DE_ANO_ATIVA = True
    fechar_o_historico()


@pytest.fixture
def gente() -> Pessoas:
    return pessoas()


@pytest.fixture
def dat_mundo(gente) -> Mundo:
    """Compras, planos e formações de 2025 a 2028 (e sem ano) do município das demandas."""
    return Mundo(gente.superusuario)


@pytest.fixture
def demandas(gente, dat_mundo) -> MundoDasDemandas:
    return MundoDasDemandas(dat_mundo.municipio, gente.relacionamento)


# ---------------------------------------------------------------------------------------------------------------
# Lista, detalhe, filtros
# ---------------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize("persona", ["relacionamento", "diretoria"])
def test_ligada_quem_nao_e_do_historico_ve_so_o_que_o_recorte_deixa(ligada, gente, demandas, persona):
    resposta = cliente(getattr(gente, persona)).get(URL_DEMANDAS, {"page_size": 100})
    assert ids(resposta) == demandas.visiveis


def test_ligada_o_superusuario_ve_todas(ligada, gente, demandas):
    assert ids(cliente(gente.superusuario).get(URL_DEMANDAS, {"page_size": 100})) == demandas.todas


@pytest.mark.parametrize("persona", ["superusuario", "relacionamento", "diretoria"])
def test_fechada_ninguem_ve_o_historico_nem_o_superusuario(fechada, gente, demandas, persona):
    resposta = cliente(getattr(gente, persona)).get(URL_DEMANDAS, {"page_size": 100})
    assert ids(resposta) == demandas.visiveis


def test_o_dat_nao_abre_o_relacionamento_com_a_chave_ligada_ou_desligada(settings, gente, demandas):
    from apps.core.tests.factories import UsuarioFactory, com_pacote_do_dat

    dat = UsuarioFactory()
    com_pacote_do_dat(dat)
    settings.VIRADA_DE_ANO_ATIVA = True
    for preparar in (abrir_o_historico, fechar_o_historico):
        cache.clear()
        preparar()
        assert cliente(dat).get(URL_DEMANDAS).status_code == 403


def test_a_demanda_aberta_de_historico_segue_visivel_ate_ser_concluida(ligada, gente, demandas):
    c = cliente(gente.relacionamento)
    for aberta in (demandas.aberta_2025, demandas.aberta_2026):
        assert c.get(f"{URL_DEMANDAS}{aberta.pk}/").status_code == 200
    assert demandas.aberta_2025.pk in ids(c.get(URL_DEMANDAS, {"page_size": 100}))


@pytest.mark.parametrize("persona", ["relacionamento", "diretoria"])
def test_ligada_o_detalhe_de_historico_e_o_de_um_id_que_nao_existe(ligada, gente, demandas, persona):
    c = cliente(getattr(gente, persona))
    inexistente = max(demandas.todas) + 1000
    c.get(f"{URL_DEMANDAS}{inexistente}/")  # aquece os caches
    with CaptureQueriesContext(connection) as contexto_inexistente:
        esperado = c.get(f"{URL_DEMANDAS}{inexistente}/")
    assert esperado.status_code == 404
    for historica in (demandas.concluida_2025, demandas.concluida_2026):
        with CaptureQueriesContext(connection) as contexto:
            resposta = c.get(f"{URL_DEMANDAS}{historica.pk}/")
        mesma_resposta(resposta, esperado)
        assert len(contexto.captured_queries) == len(contexto_inexistente.captured_queries)
    assert c.get(f"{URL_DEMANDAS}{demandas.concluida_2027.pk}/").status_code == 200


@pytest.mark.parametrize("persona", ["superusuario", "relacionamento"])
def test_fechada_o_detalhe_de_historico_e_o_de_um_id_que_nao_existe(fechada, gente, demandas, persona):
    c = cliente(getattr(gente, persona))
    esperado = c.get(f"{URL_DEMANDAS}{max(demandas.todas) + 1000}/")
    assert esperado.status_code == 404
    mesma_resposta(c.get(f"{URL_DEMANDAS}{demandas.concluida_2026.pk}/"), esperado)


def test_ligada_o_superusuario_abre_o_detalhe_de_historico(ligada, gente, demandas):
    assert cliente(gente.superusuario).get(f"{URL_DEMANDAS}{demandas.concluida_2025.pk}/").status_code == 200


@pytest.mark.parametrize(
    ("filtro", "valor"),
    [
        ("mes", "2026-11"),
        ("mes", "2025-06"),
        ("q", "Demanda de 2026-11-20"),
        ("situacao", "CONCLUIDA"),
        ("tipo", "DUVIDA"),
    ],
)
def test_os_filtros_livres_nao_alcancam_o_historico(fechada, gente, demandas, filtro, valor):
    """O filtro de ano é um AND com o filtro da tela: pedir o mês ou o texto do histórico não o devolve."""
    resposta = cliente(gente.relacionamento).get(URL_DEMANDAS, {filtro: valor, "page_size": 100})
    assert ids(resposta) <= demandas.visiveis
    if filtro in ("mes", "q"):
        assert ids(resposta) == set()


def test_ligada_o_superusuario_acha_o_historico_pelos_filtros(ligada, gente, demandas):
    c = cliente(gente.superusuario)
    assert ids(c.get(URL_DEMANDAS, {"mes": "2026-11"})) == {demandas.concluida_2026.pk}
    assert ids(c.get(URL_DEMANDAS, {"q": "Demanda de 2025-06-10"})) == {demandas.concluida_2025.pk}


# ---------------------------------------------------------------------------------------------------------------
# Resumo e relatório mensal: o número sai do mesmo recorte da lista
# ---------------------------------------------------------------------------------------------------------------


def _resumo(usuario) -> dict[str, int]:
    resposta = cliente(usuario).get(f"{URL_DEMANDAS}resumo/")
    assert resposta.status_code == 200, resposta.content
    return resposta.json()


def _com_corte_em_janeiro(demandas: MundoDasDemandas) -> Demanda:
    """5 de janeiro de 2027, com o corte em 01/01: 2026 é histórico e a concluída de 20/12 cai nos 30 dias do resumo."""
    gravar_config(ativo=True, corte="2027-01-01", historico_liberada=True)
    return demandas.demanda(date(2026, 12, 20), "CONCLUIDA")


def test_ligada_o_resumo_conta_so_o_que_a_pessoa_ve(settings, gente, demandas):
    settings.VIRADA_DE_ANO_ATIVA = True
    _com_corte_em_janeiro(demandas)
    with hoje(2027, 1, 5):
        comum = _resumo(gente.relacionamento)
        historico = _resumo(gente.superusuario)
    assert comum["concluidas_30_dias"] == 1  # só a de 2027 (a de 20/12/2026 é histórico)
    assert historico["concluidas_30_dias"] == 2
    for campo in ("em_aberto", "prazo_vencido", "insatisfacoes_em_aberto"):
        assert comum[campo] == historico[campo]  # a demanda aberta nunca some (D6)


def test_fechada_o_resumo_do_superusuario_e_o_do_usuario_comum(settings, gente, demandas):
    settings.VIRADA_DE_ANO_ATIVA = True
    _com_corte_em_janeiro(demandas)
    fechar_o_historico(corte="2027-01-01")
    with hoje(2027, 1, 5):
        assert _resumo(gente.superusuario) == _resumo(gente.relacionamento) == _resumo(gente.diretoria)
        assert _resumo(gente.superusuario)["concluidas_30_dias"] == 1


def _relatorio(usuario, mes: str) -> dict[str, Any]:
    resposta = cliente(usuario).get(f"{URL_DEMANDAS}relatorio/", {"mes": mes})
    assert resposta.status_code == 200, resposta.content
    return resposta.json()


def test_ligada_o_relatorio_do_mes_e_do_mes_anterior_conta_so_o_que_a_pessoa_ve(ligada, gente, demandas):
    """Dezembro/2026 (a aberta, visível) com novembro/2026 de mês anterior (a concluída, histórico)."""
    comum = _relatorio(gente.relacionamento, "2026-12")
    historico = _relatorio(gente.superusuario, "2026-12")
    assert (comum["total"], comum["total_mes_anterior"]) == (1, 0)
    assert (historico["total"], historico["total_mes_anterior"]) == (1, 1)
    assert sum(c["total_mes_anterior"] for c in comum["por_categoria"]) == 0
    assert sum(c["total_mes_anterior"] for c in historico["por_categoria"]) == 1


def test_ligada_o_relatorio_de_um_mes_de_historico_so_tem_a_demanda_aberta(ligada, gente, demandas):
    comum = _relatorio(gente.relacionamento, "2025-06")
    historico = _relatorio(gente.superusuario, "2025-06")
    assert comum["total"] == 0 and historico["total"] == 1
    assert _relatorio(gente.relacionamento, "2025-03")["total"] == 1  # a aberta de março/2025 (D6)


def test_fechada_o_relatorio_do_superusuario_e_o_do_usuario_comum(fechada, gente, demandas):
    for mes in ("2026-12", "2025-06", "2027-02"):
        assert _relatorio(gente.superusuario, mes) == _relatorio(gente.relacionamento, mes)


# ---------------------------------------------------------------------------------------------------------------
# A busca de municípios
# ---------------------------------------------------------------------------------------------------------------


def _municipios(usuario) -> set[int]:
    resposta = cliente(usuario).get(URL_MUNICIPIOS)
    assert resposta.status_code == 200, resposta.content
    return {m["id"] for m in resposta.json()}


def test_ligada_o_municipio_so_com_demanda_de_historico_some_da_busca_de_quem_nao_o_ve(ligada, gente, demandas):
    so_historico = MunicipioFactory(uf="PE")
    demandas.demanda(date(2025, 8, 1), "CONCLUIDA", municipio=so_historico)
    com_aberta = MunicipioFactory(uf="PE")
    demandas.demanda(date(2025, 8, 1), "ABERTA", municipio=com_aberta)
    comum = _municipios(gente.relacionamento)
    assert so_historico.pk not in comum
    assert com_aberta.pk in comum  # a demanda aberta segue visível
    assert so_historico.pk in _municipios(gente.superusuario)


def test_fechada_a_busca_do_superusuario_e_a_do_usuario_comum(fechada, gente, demandas):
    demandas.demanda(date(2025, 8, 1), "CONCLUIDA", municipio=MunicipioFactory(uf="PE"))
    assert _municipios(gente.superusuario) == _municipios(gente.relacionamento)


@pytest.mark.parametrize("estado", ["ligada", "fechada"])
def test_a_busca_segue_listando_o_municipio_so_com_compra_de_historico(request, gente, estado):
    """Decisão da #2458, mantida: compra de QUALQUER ano libera o município na busca (a regra da compra lê todos os anos). Só o CONTEÚDO
    do histórico do município é filtrado por ano: a página dele não traz a compra de 2025."""
    request.getfixturevalue(estado)
    municipio = MunicipioFactory(uf="PE")
    liberar_par(municipio, ProjetoFactory(), ano_uso=2025)
    for persona in ("relacionamento", "diretoria"):
        assert municipio.pk in _municipios(getattr(gente, persona))
    assert _historico_do_municipio(gente.relacionamento, municipio)["compras"] == []


# ---------------------------------------------------------------------------------------------------------------
# O histórico do município: demandas, compras, formações e eventos
# ---------------------------------------------------------------------------------------------------------------

CORRENTE_DO_DAT = {2027, 2028, None}


def _historico_do_municipio(usuario, municipio) -> dict[str, Any]:
    resposta = cliente(usuario).get(f"{URL_MUNICIPIOS}{municipio.pk}/")
    assert resposta.status_code == 200, resposta.content
    return resposta.json()


def test_ligada_o_historico_do_municipio_traz_so_o_que_a_pessoa_ve(ligada, gente, dat_mundo, demandas):
    corpo = _historico_do_municipio(gente.relacionamento, dat_mundo.municipio)
    assert {d["id"] for d in corpo["demandas"]} == demandas.visiveis
    assert {c["ano_uso"] for c in corpo["compras"]} == CORRENTE_DO_DAT
    assert {c["ano"] for c in corpo["compras_por_ano"]} == CORRENTE_DO_DAT
    assert {f["ano"] for f in corpo["formacoes"]} == CORRENTE_DO_DAT
    assert {f["ano"] for f in corpo["formacoes_por_ano"]} == CORRENTE_DO_DAT
    # a linha do tempo nasce das listas já filtradas: uma linha por compra, formação e demanda que a pessoa vê
    por_tipo = [item["tipo"] for item in corpo["linha_do_tempo"]]
    assert por_tipo.count("compra") == len(CORRENTE_DO_DAT)
    assert por_tipo.count("formacao") == len(CORRENTE_DO_DAT)
    assert por_tipo.count("demanda") == len(demandas.visiveis)


def test_ligada_o_superusuario_ve_o_historico_inteiro_do_municipio(ligada, gente, dat_mundo, demandas):
    corpo = _historico_do_municipio(gente.superusuario, dat_mundo.municipio)
    assert {d["id"] for d in corpo["demandas"]} == demandas.todas
    assert {c["ano_uso"] for c in corpo["compras"]} == set(ANOS)
    assert {f["ano"] for f in corpo["formacoes"]} == set(ANOS)
    por_tipo = [item["tipo"] for item in corpo["linha_do_tempo"]]
    assert (por_tipo.count("compra"), por_tipo.count("formacao"), por_tipo.count("demanda")) == (5, 5, 6)


def test_fechada_o_historico_do_municipio_do_superusuario_e_o_do_usuario_comum(fechada, gente, dat_mundo, demandas):
    comum = _historico_do_municipio(gente.relacionamento, dat_mundo.municipio)
    assert _historico_do_municipio(gente.superusuario, dat_mundo.municipio) == comum
    assert {d["id"] for d in comum["demandas"]} == demandas.visiveis
    assert {c["ano_uso"] for c in comum["compras"]} == CORRENTE_DO_DAT
    assert {f["ano"] for f in comum["formacoes"]} == CORRENTE_DO_DAT


def test_o_historico_do_municipio_da_diretoria_tambem_leva_o_filtro(ligada, gente, dat_mundo, demandas):
    corpo = _historico_do_municipio(gente.diretoria, dat_mundo.municipio)
    assert {c["ano_uso"] for c in corpo["compras"]} == CORRENTE_DO_DAT
    assert {f["ano"] for f in corpo["formacoes"]} == CORRENTE_DO_DAT


def test_na_carencia_o_ano_anterior_ainda_vale_no_historico_do_municipio(ligada, gente, dat_mundo, demandas):
    with hoje(2027, 1, 15):
        corpo = _historico_do_municipio(gente.relacionamento, dat_mundo.municipio)
    assert {c["ano_uso"] for c in corpo["compras"]} == {2026, 2027, 2028, None}
    assert {f["ano"] for f in corpo["formacoes"]} == {2026, 2027, 2028, None}
    assert demandas.concluida_2026.pk in {d["id"] for d in corpo["demandas"]}
    assert demandas.concluida_2025.pk not in {d["id"] for d in corpo["demandas"]}


# ---------------------------------------------------------------------------------------------------------------
# Desligado e carência: nenhuma mudança
# ---------------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize("estado", ["mestre_desligado", "campo_ativo_desligado"])
def test_desligado_todo_mundo_ve_tudo(settings, gente, dat_mundo, demandas, estado):
    if estado == "campo_ativo_desligado":
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=False)
    c = cliente(gente.relacionamento)
    assert ids(c.get(URL_DEMANDAS, {"page_size": 100})) == demandas.todas
    assert c.get(f"{URL_DEMANDAS}{demandas.concluida_2025.pk}/").status_code == 200
    corpo = _historico_do_municipio(gente.relacionamento, dat_mundo.municipio)
    assert {c["ano_uso"] for c in corpo["compras"]} == set(ANOS)
    assert {f["ano"] for f in corpo["formacoes"]} == set(ANOS)


def test_na_carencia_a_concluida_do_ano_anterior_ainda_vale(ligada, gente, demandas):
    with hoje(2027, 1, 15):
        resposta = cliente(gente.relacionamento).get(URL_DEMANDAS, {"page_size": 100})
    assert ids(resposta) == demandas.visiveis | {demandas.concluida_2026.pk}


# ---------------------------------------------------------------------------------------------------------------
# Escrita
# ---------------------------------------------------------------------------------------------------------------


def _corpo(demandas: MundoDasDemandas, contato: date, **extra: Any) -> dict[str, Any]:
    corpo: dict[str, Any] = {
        "municipio": demandas.municipio.pk,
        "categoria": demandas.categoria.pk,
        "tipo": "DUVIDA",
        "descricao": "Pergunta sobre o calendário",
        "contato_cargo": "Secretaria de Educação",
        "data_contato": contato.isoformat(),
    }
    corpo.update(extra)
    return corpo


def _recusado(resposta) -> None:
    assert resposta.status_code == 400, resposta.content
    corpo = resposta.json()
    assert corpo["code"] == CODIGO_HISTORICO_FECHADO, corpo
    assert corpo["errors"] == {"data_contato": ["O histórico está fechado."]}, corpo


@pytest.mark.parametrize("estado", ["ligada", "fechada"])
def test_criar_demanda_com_data_de_historico_e_recusado_a_quem_nao_e_do_historico(request, gente, demandas, estado):
    request.getfixturevalue(estado)
    antes = Demanda.objects.count()
    for contato in (date(2026, 11, 20), date(2025, 1, 5)):
        _recusado(cliente(gente.relacionamento).post(URL_DEMANDAS, _corpo(demandas, contato), format="json"))
    assert Demanda.objects.count() == antes


@pytest.mark.parametrize("tipo", ["DUVIDA", "SATISFACAO"])
@pytest.mark.parametrize("estado", ["ligada", "fechada"])
def test_criar_demanda_do_corrente_segue_funcionando(request, gente, demandas, estado, tipo):
    request.getfixturevalue(estado)
    resposta = cliente(gente.relacionamento).post(
        URL_DEMANDAS, _corpo(demandas, date(2027, 2, 1), tipo=tipo), format="json"
    )
    assert resposta.status_code == 201, resposta.content


def test_ligada_o_superusuario_cria_demanda_com_data_de_historico(ligada, gente, demandas):
    resposta = cliente(gente.superusuario).post(URL_DEMANDAS, _corpo(demandas, date(2026, 11, 20)), format="json")
    assert resposta.status_code == 201, resposta.content


def test_fechada_nem_o_superusuario_cria_demanda_com_data_de_historico(fechada, gente, demandas):
    _recusado(cliente(gente.superusuario).post(URL_DEMANDAS, _corpo(demandas, date(2026, 11, 20)), format="json"))


def test_concluir_a_demanda_aberta_de_historico_continua_possivel_e_ela_some_depois(ligada, gente, demandas):
    """D6: a demanda aberta de 2025 se conclui normalmente; concluída, ela vira histórico e some da lista de quem não o vê."""
    c = cliente(gente.relacionamento)
    resposta = c.patch(f"{URL_DEMANDAS}{demandas.aberta_2025.pk}/", {"situacao": "CONCLUIDA"}, format="json")
    assert resposta.status_code == 200, resposta.content
    assert demandas.aberta_2025.pk not in ids(c.get(URL_DEMANDAS, {"page_size": 100}))
    assert c.get(f"{URL_DEMANDAS}{demandas.aberta_2025.pk}/").status_code == 404


def test_corrigir_a_demanda_aberta_antiga_sem_mudar_a_data_do_contato_e_aceito(ligada, gente, demandas):
    """A tela de correção manda o corpo inteiro, com a data do contato de antes."""
    corpo = _corpo(demandas, demandas.aberta_2026.data_contato, descricao="Texto corrigido")
    resposta = cliente(gente.relacionamento).patch(f"{URL_DEMANDAS}{demandas.aberta_2026.pk}/", corpo, format="json")
    assert resposta.status_code == 200, resposta.content


@pytest.mark.parametrize("estado", ["ligada", "fechada"])
def test_levar_a_data_do_contato_para_o_historico_e_recusado(request, gente, demandas, estado):
    request.getfixturevalue(estado)
    resposta = cliente(gente.relacionamento).patch(
        f"{URL_DEMANDAS}{demandas.aberta_2027.pk}/", {"data_contato": "2026-11-20"}, format="json"
    )
    _recusado(resposta)
    demandas.aberta_2027.refresh_from_db()
    assert demandas.aberta_2027.data_contato == date(2027, 2, 12)


def test_ligada_o_superusuario_leva_a_data_do_contato_para_o_historico(ligada, gente, demandas):
    resposta = cliente(gente.superusuario).patch(
        f"{URL_DEMANDAS}{demandas.aberta_2027.pk}/", {"data_contato": "2026-11-20"}, format="json"
    )
    assert resposta.status_code == 200, resposta.content


@pytest.mark.parametrize("estado", ["ligada", "fechada"])
def test_editar_e_encaminhar_a_demanda_de_historico_da_o_404_do_id_que_nao_existe(request, gente, demandas, estado):
    request.getfixturevalue(estado)
    c = cliente(gente.relacionamento)
    inexistente = max(demandas.todas) + 1000
    esperado_patch = c.patch(f"{URL_DEMANDAS}{inexistente}/", {"situacao": "ABERTA"}, format="json")
    esperado_post = c.post(f"{URL_DEMANDAS}{inexistente}/encaminhamentos/", {"texto": "x"}, format="json")
    assert esperado_patch.status_code == esperado_post.status_code == 404
    for historica in (demandas.concluida_2025, demandas.concluida_2026):
        mesma_resposta(c.patch(f"{URL_DEMANDAS}{historica.pk}/", {"situacao": "ABERTA"}, format="json"), esperado_patch)
        mesma_resposta(
            c.post(f"{URL_DEMANDAS}{historica.pk}/encaminhamentos/", {"texto": "x"}, format="json"), esperado_post
        )
        historica.refresh_from_db()
        assert historica.situacao == "CONCLUIDA"
        assert not EncaminhamentoDemanda.objects.filter(demanda=historica, texto="x").exists()


def test_encaminhar_a_demanda_aberta_antiga_continua_possivel(ligada, gente, demandas):
    resposta = cliente(gente.relacionamento).post(
        f"{URL_DEMANDAS}{demandas.aberta_2025.pk}/encaminhamentos/", {"texto": "Retornei o contato"}, format="json"
    )
    assert resposta.status_code == 201, resposta.content


def _viewset(usuario, metodo: str):
    from apps.core.views.relacionamento import DemandaViewSet

    view = DemandaViewSet()
    view.request = SimpleNamespace(user=usuario, method=metodo, query_params={})
    view.action = "list"
    view.format_kwarg = None
    return view


def test_o_corte_que_passa_entre_a_leitura_e_a_gravacao_da_o_404_na_demanda(ligada, gente, demandas):
    """A pessoa leu a demanda quando ela era visível e a linha lida já é de histórico antes da gravação (outra sessão a concluiu):
    o mesmo 404, nada é gravado."""
    concluida = demandas.concluida_2026
    view = _viewset(gente.relacionamento, "PATCH")
    gravou: list[int] = []
    serializer = SimpleNamespace(
        instance=concluida, validated_data={"situacao": "ABERTA"}, save=lambda: gravou.append(1)
    )
    with pytest.raises(Http404):
        view.perform_update(serializer)
    assert not gravou
    view.get_object = lambda: concluida
    requisicao = SimpleNamespace(user=gente.relacionamento, data={"texto": "x"})
    with pytest.raises(Http404):
        view.encaminhamentos(requisicao, pk=concluida.pk)
    assert not EncaminhamentoDemanda.objects.filter(demanda=concluida, texto="x").exists()


def test_o_get_queryset_esconde_o_historico_de_quem_nao_o_ve(ligada, gente, demandas):
    from django.db import transaction

    with transaction.atomic():
        comum = {d.pk for d in _viewset(gente.relacionamento, "PATCH").get_queryset()}
        historico = {d.pk for d in _viewset(gente.superusuario, "PATCH").get_queryset()}
    assert comum == demandas.visiveis
    assert historico == demandas.todas


def test_a_lista_traz_o_total_de_itens_igual_ao_da_lista(ligada, gente, demandas):
    """O número (`count` da paginação) e a lista saem do mesmo recorte."""
    corpo = cliente(gente.relacionamento).get(URL_DEMANDAS, {"page_size": 2}).json()
    assert corpo["count"] == len(demandas.visiveis)
    assert len(itens(cliente(gente.relacionamento).get(URL_DEMANDAS, {"page_size": 100}))) == corpo["count"]


# ---------------------------------------------------------------------------------------------------------------
# O total de demandas de cada categoria: um número que sai do mesmo recorte da lista
# ---------------------------------------------------------------------------------------------------------------


def _total_da_categoria(usuario, categoria) -> int:
    linhas = [c for c in itens(cliente(usuario).get(URL_CATEGORIAS, {"page_size": 100})) if c["id"] == categoria.pk]
    assert len(linhas) == 1
    return linhas[0]["total_demandas"]


def test_ligada_o_total_de_demandas_da_categoria_conta_so_o_que_a_pessoa_ve(ligada, gente, demandas):
    for persona in ("relacionamento", "diretoria"):
        assert _total_da_categoria(getattr(gente, persona), demandas.categoria) == len(demandas.visiveis)
    assert _total_da_categoria(gente.superusuario, demandas.categoria) == len(demandas.todas)


def test_fechada_o_total_da_categoria_do_superusuario_e_o_do_usuario_comum(fechada, gente, demandas):
    for persona in ("superusuario", "relacionamento", "diretoria"):
        assert _total_da_categoria(getattr(gente, persona), demandas.categoria) == len(demandas.visiveis)


@pytest.mark.parametrize("estado", ["mestre_desligado", "campo_ativo_desligado"])
def test_desligado_o_total_da_categoria_e_o_de_sempre(settings, gente, demandas, estado):
    if estado == "campo_ativo_desligado":
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=False)
    assert _total_da_categoria(gente.relacionamento, demandas.categoria) == len(demandas.todas)


def _sql_da_lista_de_categorias(usuario) -> list[str]:
    """As consultas da lista de categorias, sem o `LIMIT` da página, depois de aquecer os caches (permissões, `Config`)."""
    c = cliente(usuario)
    c.get(URL_CATEGORIAS)
    cache.clear()
    c.get(URL_CATEGORIAS)
    with CaptureQueriesContext(connection) as contexto:
        assert c.get(URL_CATEGORIAS).status_code == 200
    return [q["sql"].split(" LIMIT ")[0] for q in contexto.captured_queries if "core_categoriademanda" in q["sql"]]


def _sql_do_total_de_sempre() -> str:
    from django.db.models import Count
    from django.db.models.functions import Lower

    from apps.core.models import CategoriaDemanda

    base = CategoriaDemanda.objects.annotate(total_demandas=Count("demandas")).order_by(Lower("nome"))
    return base.query.get_compiler(connection=connection).as_sql()[0]


@pytest.mark.parametrize("estado", ["ligada", "mestre_desligado", "campo_ativo_desligado"])
def test_quem_ve_tudo_e_o_interruptor_desligado_recebem_o_sql_de_sempre_nas_categorias(
    request, settings, gente, demandas, estado
):
    """Achado A13 do #2507: nenhum teste travava o SQL da lista de categorias de quem vê tudo, e tirar o atalho
    (`janela_visivel(user) is None`) só mudava o SQL (a contagem ganhava a subconsulta de visibilidade), nunca a resposta.
    Desligado, ou para o superusuário com a chave ligada, a lista usa exatamente o `Count("demandas")` de sempre."""
    if estado == "ligada":
        request.getfixturevalue("ligada")
    elif estado == "campo_ativo_desligado":
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=False)
    quem = gente.superusuario if estado == "ligada" else gente.relacionamento
    selects = [sql for sql in _sql_da_lista_de_categorias(quem) if sql.startswith("SELECT") and "COUNT(*)" not in sql]
    assert selects == [_sql_do_total_de_sempre()]


def test_ligada_quem_nao_ve_tudo_leva_a_contagem_com_o_recorte_nas_categorias(ligada, gente, demandas):
    """O controle do teste acima: para quem NÃO é do histórico o SQL é outro (a subconsulta de visibilidade)."""
    selects = [
        sql
        for sql in _sql_da_lista_de_categorias(gente.relacionamento)
        if sql.startswith("SELECT") and "COUNT(*)" not in sql
    ]
    assert selects and selects != [_sql_do_total_de_sempre()]
