"""
Virada de ano, PR 5b de 7 (decisão de Matheus de 28/12/2026): na pendência de compra
(`/api/dat/compras-materiais/pendencias/`) o evento de HISTÓRICO não atende a compra do corrente, PARA TODOS.

Sem a regra, a compra de 2027 do município A e só um evento de novembro de 2026 do mesmo projeto davam "com evento" para o
Controle, e o número dependia de um dado que ele não pode ver (achado F2 da revisão da chave de reserva). Com a regra a compra do
corrente só é atendida por evento que uma pessoa comum vê, e isso vale também para o superusuário e o DAT com a chave de reserva
ligada (achado A2 da revisão do #2507): a mesma tela não dá números diferentes por pessoa. A compra de histórico, que só eles veem, é
atendida por evento de qualquer ano; a compra sem ano de uso, também (achado A3, prevenção: ver `test_a_compra_sem_ano...`).

Hoje, nos testes, é 15/02/2027 (corte padrão 01/02): 2025 e 2026 são histórico.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false

from __future__ import annotations

from typing import NamedTuple

from django.core.cache import cache
from django.db import connection
from django.test.utils import CaptureQueriesContext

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
    gravar_config(ativo=True, historico_liberada=True)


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


@pytest.mark.parametrize("persona", ["superusuario", "dat", "controle"])
def test_ligada_o_evento_de_historico_nao_atende_a_compra_do_corrente_para_ninguem(ligada, gente, pares, persona):
    """Achado A2 do #2507: nem o superusuário nem o DAT (que veem o evento de 2026) o contam para a compra de 2027."""
    assert _pendentes(getattr(gente, persona)) == {pares.com_evento_de_historico.nome, pares.sem_evento.nome}


@pytest.mark.parametrize("persona", ["superusuario", "dat", "controle"])
def test_fechada_ninguem_ve_o_evento_de_historico_atender_a_compra(fechada, gente, pares, persona):
    assert _pendentes(getattr(gente, persona)) == {pares.com_evento_de_historico.nome, pares.sem_evento.nome}


@pytest.fixture
def compra_de_historico() -> Municipio:
    """Município com a compra de 2025 e um evento aprovado de 2025: só quem vê o histórico vê a compra."""
    municipio, projeto = MunicipioFactory(), ProjetoFactory()
    liberar_par(municipio, projeto, ano_uso=2025)
    SolicitacaoFactory(
        municipio=municipio, projeto=projeto, status="aprovado", inicio=em(2025, 6, 10, 9), fim=em(2025, 6, 10, 11)
    )
    return municipio


@pytest.mark.parametrize("persona", ["superusuario", "dat"])
def test_ligada_o_evento_de_historico_atende_a_compra_de_historico_de_quem_a_ve(
    ligada, gente, pares, compra_de_historico, persona
):
    """A troca simples do filtro marcaria como pendente a compra de 2025 que tem evento de 2025 (medido na revisão do #2507):
    o evento de histórico atende a compra de histórico."""
    corpo = cliente(getattr(gente, persona)).get(URL_PENDENCIAS).json()
    assert compra_de_historico.nome not in {linha["municipio"] for linha in corpo["pendentes"]}
    assert (corpo["total_com_compra"], corpo["total_com_evento"], corpo["total_pendentes"]) == (4, 2, 2)


def test_ligada_o_controle_nem_ve_a_compra_de_historico(ligada, gente, pares, compra_de_historico):
    corpo = cliente(gente.controle).get(URL_PENDENCIAS).json()
    assert (corpo["total_com_compra"], corpo["total_com_evento"], corpo["total_pendentes"]) == (3, 1, 2)


@pytest.mark.parametrize("persona", ["superusuario", "dat", "controle"])
def test_fechada_a_compra_de_historico_nao_aparece_para_ninguem(fechada, gente, pares, compra_de_historico, persona):
    corpo = cliente(getattr(gente, persona)).get(URL_PENDENCIAS).json()
    assert (corpo["total_com_compra"], corpo["total_com_evento"], corpo["total_pendentes"]) == (3, 1, 2)


@pytest.mark.parametrize("persona", ["superusuario", "dat", "controle"])
def test_ligada_o_par_com_compra_de_historico_e_do_corrente_precisa_de_evento_do_corrente(ligada, gente, persona):
    """Par misto: a compra de 2026 (histórico) tem o evento de 2026, a de 2027 não tem evento nenhum. A de 2027 precisa de evento do
    corrente, então o par é pendente para quem vê as duas compras (DAT) e para quem só vê a de 2027 (Controle)."""
    municipio, projeto = MunicipioFactory(), ProjetoFactory()
    liberar_par(municipio, projeto, ano_uso=2026)
    liberar_par(municipio, projeto, ano_uso=2027)
    SolicitacaoFactory(
        municipio=municipio, projeto=projeto, status="aprovado", inicio=em(2026, 11, 10, 9), fim=em(2026, 11, 10, 11)
    )
    assert _pendentes(getattr(gente, persona)) == {municipio.nome}


@pytest.fixture
def compras_sem_ano() -> dict[str, Municipio]:
    """Três municípios, cada um com UMA compra SEM ano de uso (sempre visível: o DAT classifica) do mesmo projeto: um só com o evento
    de novembro de 2026, um com o evento de 2027 e um sem evento nenhum."""
    projeto = ProjetoFactory()
    municipios: dict[str, Municipio] = {
        "so_de_historico": MunicipioFactory(),
        "do_corrente": MunicipioFactory(),
        "sem_evento": MunicipioFactory(),
    }
    for municipio in municipios.values():
        liberar_par(municipio, projeto, ano_uso=None)
    SolicitacaoFactory(
        municipio=municipios["so_de_historico"],
        projeto=projeto,
        status="aprovado",
        inicio=em(2026, 11, 10, 9),
        fim=em(2026, 11, 10, 11),
    )
    SolicitacaoFactory(
        municipio=municipios["do_corrente"],
        projeto=projeto,
        status="aprovado",
        inicio=em(2027, 3, 10, 9),
        fim=em(2027, 3, 10, 11),
    )
    return municipios


@pytest.mark.parametrize("estado", ["ligada", "fechada"])
@pytest.mark.parametrize("persona", ["superusuario", "dat", "controle"])
def test_a_compra_sem_ano_e_atendida_por_evento_de_qualquer_ano(request, gente, compras_sem_ano, estado, persona):
    """Achado A3 do #2507 (prevenção): a compra SEM ano de uso fica sempre na lista; se o evento antigo que a atende sumisse da conta,
    toda compra velha sem ano viraria pendência no dia do corte. Ela é atendida por evento de qualquer ano; sem evento nenhum,
    segue pendente."""
    request.getfixturevalue(estado)
    assert _pendentes(getattr(gente, persona)) == {compras_sem_ano["sem_evento"].nome}


@pytest.mark.parametrize("estado", ["ligada", "fechada"])
def test_o_par_com_compra_sem_ano_e_compra_do_corrente_precisa_de_evento_do_corrente(request, gente, estado):
    """A compra sem ano não afrouxa a do corrente do mesmo par: com só o evento de 2026, a de 2027 segue sem atender."""
    request.getfixturevalue(estado)
    municipio, projeto = MunicipioFactory(), ProjetoFactory()
    liberar_par(municipio, projeto, ano_uso=None)
    liberar_par(municipio, projeto, ano_uso=2027)
    SolicitacaoFactory(
        municipio=municipio, projeto=projeto, status="aprovado", inicio=em(2026, 11, 10, 9), fim=em(2026, 11, 10, 11)
    )
    assert _pendentes(gente.controle) == {municipio.nome}


@pytest.mark.parametrize("persona", ["superusuario", "dat", "controle"])
def test_ligada_o_evento_cancelado_na_agenda_nao_atende_nem_a_compra_de_historico_nem_a_do_corrente(
    ligada, gente, persona
):
    """O evento cancelado na agenda com o Cancelar confirmado não vai acontecer (CON-08 B): não atende a compra, nem a de histórico
    (que olha o evento de qualquer ano) nem a do corrente."""
    projeto = ProjetoFactory()
    do_historico, do_corrente = MunicipioFactory(), MunicipioFactory()
    liberar_par(do_historico, projeto, ano_uso=2025)
    liberar_par(do_corrente, projeto, ano_uso=2027)
    for municipio, inicio in ((do_historico, em(2025, 6, 10, 9)), (do_corrente, em(2027, 3, 10, 9))):
        SolicitacaoFactory(
            municipio=municipio,
            projeto=projeto,
            status="aprovado",
            inicio=inicio,
            fim=inicio.replace(hour=11),
            cancelado_na_agenda=True,
            gcal_status="PUBLISHED",
        )
    esperados = {do_corrente.nome} | ({do_historico.nome} if persona != "controle" else set())
    assert _pendentes(getattr(gente, persona)) == esperados


@pytest.mark.parametrize("estado", ["mestre_desligado", "campo_ativo_desligado"])
def test_desligado_a_consulta_das_pendencias_e_a_de_sempre(settings, gente, pares, estado):
    """Desligado a conta não divide o par por ano: a consulta tem o `possui_evento` de sempre e nenhuma das três anotações da virada.
    Só este teste e o registrador contra a `main` veem isso: a resposta é a mesma."""
    if estado == "campo_ativo_desligado":
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=False)
    c = cliente(gente.controle)
    c.get(URL_PENDENCIAS)
    cache.clear()
    with CaptureQueriesContext(connection) as contexto:
        assert c.get(URL_PENDENCIAS).status_code == 200
    sql = " ".join(q["sql"] for q in contexto.captured_queries)
    assert '"possui_evento"' in sql
    assert not any(nome in sql for nome in ("compras_do_corrente", "evento_do_corrente", "evento_de_qualquer_ano"))


def test_ligada_a_consulta_das_pendencias_tem_as_tres_anotacoes(ligada, gente, pares):
    """O controle do teste acima: ligada, o ano da compra entra como contagem e a decisão sai em Python."""
    c = cliente(gente.controle)
    c.get(URL_PENDENCIAS)
    cache.clear()
    with CaptureQueriesContext(connection) as contexto:
        assert c.get(URL_PENDENCIAS).status_code == 200
    sql = " ".join(q["sql"] for q in contexto.captured_queries)
    assert all(nome in sql for nome in ("compras_do_corrente", "evento_do_corrente", "evento_de_qualquer_ano"))


@pytest.mark.parametrize("estado", ["mestre_desligado", "campo_ativo_desligado"])
def test_desligado_o_evento_de_qualquer_ano_atende_a_compra(settings, gente, pares, estado):
    if estado == "campo_ativo_desligado":
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=False)
    assert _pendentes(gente.controle) == {pares.sem_evento.nome}


def test_na_carencia_o_evento_do_ano_anterior_ainda_atende_a_compra(ligada, gente, pares):
    with hoje(2027, 1, 15):
        assert _pendentes(gente.controle) == {pares.sem_evento.nome}


@pytest.mark.parametrize("persona", ["superusuario", "dat", "controle"])
def test_ligada_os_totais_saem_do_mesmo_recorte_da_lista(ligada, gente, pares, persona):
    corpo = cliente(getattr(gente, persona)).get(URL_PENDENCIAS).json()
    assert (corpo["total_com_compra"], corpo["total_com_evento"], corpo["total_pendentes"]) == (3, 1, 2)
