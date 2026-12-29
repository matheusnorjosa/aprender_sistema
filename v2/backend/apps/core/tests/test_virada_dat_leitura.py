"""
Virada de ano, PR 5a de 7: as telas do DAT (compras, registros, cadastros, ações, plano de formações e coordenadores)
leem pelo filtro de ano. Interruptor desligado por padrão.

Hoje, nos testes, é 15/02/2027 (corte padrão 01/02): 2025 e 2026 são histórico. Regra (decisão de Matheus, 22/12/2026,
#2458): só o superusuário e o DAT veem o histórico; o Controle e todos os outros veem só o corrente (o ano vigente, os
seguintes e, até a data de corte, o anterior), e o ano nulo conta como corrente. O número e a lista saem do mesmo recorte.
Estes testes rodam com a chave de reserva do histórico LIGADA (`historico_liberada=True`, explícito); com ela desligada, que é o estado de
produção, vale `test_virada_dat_historico_fechado.py`.

Cada tabela tem uma linha por ano (2025, 2026, 2027, 2028 e sem ano), todas do mesmo município e do mesmo projeto.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false

from __future__ import annotations

from typing import Any

from django.core.cache import cache

import pytest

from apps.core.tests.virada_apoio import gravar_config, hoje
from apps.core.tests.virada_dat_apoio import (
    CORRENTE_EM_FEVEREIRO,
    CORRENTE_EM_JANEIRO,
    TODOS,
    URL_ACOES,
    URL_CADASTROS,
    URL_COMPRAS,
    URL_COORDENADORES,
    URL_PLANOS,
    URL_REGISTROS,
    Mundo,
    Pessoas,
    cliente,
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
    """15/02/2027, 12h em Fortaleza: depois do corte padrão (01/02), então 2026 já é histórico."""
    with hoje(2027, 2, 15):
        yield


@pytest.fixture
def ligada(settings):
    settings.VIRADA_DE_ANO_ATIVA = True
    gravar_config(ativo=True, historico_liberada=True)


@pytest.fixture
def gente() -> Pessoas:
    return pessoas()


@pytest.fixture
def mundo(gente) -> Mundo:
    return Mundo(gente.dat)


def _itens(resposta) -> Any:
    assert resposta.status_code == 200, resposta.content
    corpo = resposta.json()
    return corpo["results"] if isinstance(corpo, dict) and "results" in corpo else corpo


def _ids(resposta) -> set[int]:
    return {item["id"] for item in _itens(resposta)}


# ---------------------------------------------------------------------------------------------------------------
# Listas e detalhes: cada tela traz só o que a pessoa vê
# ---------------------------------------------------------------------------------------------------------------

# (tela, url da lista, quem a abre, tabela do mundo). Registro e cadastro exigem a capacidade do DAT em tudo, então só
# o superusuário e o DAT chegam lá: para o Controle a resposta é 403, ligado ou desligado.
TELAS = [
    ("compras", URL_COMPRAS, ("superusuario", "dat", "controle"), "compras"),
    ("registros", URL_REGISTROS, ("superusuario", "dat"), "registros"),
    ("cadastros", URL_CADASTROS, ("superusuario", "dat"), "cadastros"),
    ("ações", URL_ACOES, ("superusuario", "dat", "controle"), "acoes"),
    ("planos", URL_PLANOS, ("superusuario", "dat", "controle"), "planos"),
]
HISTORICO = ("superusuario", "dat")
TELAS_DO_CONTROLE = [tela for tela in TELAS if "controle" in tela[2]]


@pytest.mark.parametrize(("tela", "url", "quem", "tabela"), TELAS)
@pytest.mark.parametrize("persona", ["superusuario", "dat", "controle"])
def test_ligado_a_lista_traz_so_o_que_a_pessoa_ve(ligada, gente, mundo, tela, url, quem, tabela, persona):
    resposta = cliente(getattr(gente, persona)).get(url, {"page_size": 100})
    if persona not in quem:
        assert resposta.status_code == 403
        return
    esperado = TODOS if persona in HISTORICO else CORRENTE_EM_FEVEREIRO
    assert _ids(resposta) == mundo.ids(getattr(mundo, tabela), esperado)


@pytest.mark.parametrize(("tela", "url", "quem", "tabela"), TELAS_DO_CONTROLE)
def test_ligado_o_detalhe_de_historico_para_quem_nao_o_ve_e_o_de_um_id_que_nao_existe(
    ligada, gente, mundo, tela, url, quem, tabela
):
    c = cliente(gente.controle)
    linhas = getattr(mundo, tabela)
    inexistente = max(linha.pk for linha in linhas.values()) + 1000
    esperado = c.get(f"{url}{inexistente}/")
    assert esperado.status_code == 404
    for ano in (2025, 2026):
        resposta = c.get(f"{url}{linhas[ano].pk}/")
        assert resposta.status_code == 404
        assert resposta.content == esperado.content
    for ano in (2027, 2028, None):
        assert c.get(f"{url}{linhas[ano].pk}/").status_code == 200


@pytest.mark.parametrize(("tela", "url", "quem", "tabela"), TELAS)
@pytest.mark.parametrize("persona", ["superusuario", "dat"])
def test_ligado_quem_e_do_historico_abre_todos_os_anos_no_detalhe(
    ligada, gente, mundo, tela, url, quem, tabela, persona
):
    c = cliente(getattr(gente, persona))
    for ano, linha in getattr(mundo, tabela).items():
        assert c.get(f"{url}{linha.pk}/").status_code == 200, ano


# ---------------------------------------------------------------------------------------------------------------
# Desligado: todo mundo vê todos os anos (a tela é a de hoje)
# ---------------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize("estado", ["mestre_desligado", "campo_ativo_desligado"])
@pytest.mark.parametrize(("tela", "url", "quem", "tabela"), TELAS_DO_CONTROLE)
def test_desligado_o_controle_ve_todos_os_anos(settings, gente, mundo, estado, tela, url, quem, tabela):
    if estado == "campo_ativo_desligado":
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=False)
    resposta = cliente(gente.controle).get(url, {"page_size": 100})
    assert _ids(resposta) == mundo.ids(getattr(mundo, tabela), TODOS)


# ---------------------------------------------------------------------------------------------------------------
# Fronteiras de data: carência (o ano anterior ainda vale), dia do corte, ano fixado
# ---------------------------------------------------------------------------------------------------------------


def test_na_carencia_o_controle_ainda_ve_o_ano_anterior_e_so_ele(ligada, gente, mundo):
    with hoje(2027, 1, 15):
        c = cliente(gente.controle)
        for url, tabela in ((URL_COMPRAS, "compras"), (URL_ACOES, "acoes"), (URL_PLANOS, "planos")):
            esperado = mundo.ids(getattr(mundo, tabela), CORRENTE_EM_JANEIRO)
            assert _ids(c.get(url, {"page_size": 100})) == esperado, tabela
            assert getattr(mundo, tabela)[2025].pk not in esperado


@pytest.mark.parametrize(
    ("dia", "hora", "minuto", "ve_2026"),
    [(31, 23, 59, True), (1, 0, 0, False)],
    ids=["ultimo_minuto_da_carencia", "dia_do_corte"],
)
def test_a_virada_do_corte_acontece_a_meia_noite_de_fortaleza(ligada, gente, mundo, dia, hora, minuto, ve_2026):
    mes = 1 if dia == 31 else 2
    with hoje(2027, mes, dia, hora, minuto):
        ids = _ids(cliente(gente.controle).get(URL_COMPRAS, {"page_size": 100}))
    assert (mundo.compras[2026].pk in ids) is ve_2026


def test_o_corte_do_config_vale_no_ano_em_que_cai(settings, gente, mundo):
    settings.VIRADA_DE_ANO_ATIVA = True
    gravar_config(ativo=True, corte="2027-03-01", historico_liberada=True)
    with hoje(2027, 2, 15):  # antes do corte de 01/03: 2026 ainda vale
        ids = _ids(cliente(gente.controle).get(URL_COMPRAS, {"page_size": 100}))
    assert mundo.compras[2026].pk in ids
    with hoje(2027, 3, 1, 0, 0):
        ids = _ids(cliente(gente.controle).get(URL_COMPRAS, {"page_size": 100}))
    assert mundo.compras[2026].pk not in ids


def test_o_ano_fixado_muda_o_corrente(settings, gente, mundo):
    """Fixado 2029 com a data real em 15/02/2027: a carência de 2029 ainda não acabou (corte em 01/02/2029), então 2028 vale."""
    settings.VIRADA_DE_ANO_ATIVA = True
    gravar_config(ativo=True, ano_fixado=2029, historico_liberada=True)
    ids = _ids(cliente(gente.controle).get(URL_COMPRAS, {"page_size": 100}))
    assert ids == mundo.ids(mundo.compras, {2028, None})


# ---------------------------------------------------------------------------------------------------------------
# Os números derivados saem do mesmo recorte da lista
# ---------------------------------------------------------------------------------------------------------------


def _soma(itens: list[dict[str, Any]], campo: str) -> int:
    return sum(item[campo] for item in itens)


@pytest.mark.parametrize("persona", ["superusuario", "dat", "controle"])
def test_ligado_as_estatisticas_de_compras_contam_so_o_que_a_pessoa_ve(ligada, gente, mundo, persona):
    esperado = TODOS if persona in HISTORICO else CORRENTE_EM_FEVEREIRO
    corpo = cliente(getattr(gente, persona)).get(f"{URL_COMPRAS}stats/").json()
    assert corpo["total"] == len(esperado)
    assert corpo["valor_total"] == len(esperado) * 50
    assert {linha["ano_uso"] for linha in corpo["por_ano"]} == esperado
    assert sum(corpo["por_status"].values()) == len(esperado)


@pytest.mark.parametrize("persona", ["superusuario", "dat", "diretoria"])
def test_ligado_o_dashboard_de_compras_conta_so_o_que_a_pessoa_ve(ligada, gente, mundo, persona):
    esperado = TODOS if persona in HISTORICO else CORRENTE_EM_FEVEREIRO
    corpo = cliente(getattr(gente, persona)).get(f"{URL_COMPRAS}dashboard/").json()
    assert corpo["kpis"]["total_itens"] == len(esperado) * 10
    assert corpo["kpis"]["valor_total"] == len(esperado) * 50
    assert {linha["ano_uso"] for linha in corpo["por_ano"]} == esperado
    assert sum(linha["quantidade"] for linha in corpo["por_tipo_compra"]) == len(esperado) * 10
    assert sum(linha["quantidade"] for linha in corpo["por_colecao"]) == len(esperado) * 10
    assert sum(linha["quantidade"] for linha in corpo["top_produtos"]) == len(esperado) * 10
    assert sum(linha["compras"] for linha in corpo["top_municipios"]) == len(esperado)
    assert sum(linha["compras"] for linha in corpo["top_frequencia"]) == len(esperado)


def test_o_controle_nao_abre_o_dashboard_de_compras_e_a_diretoria_nao_abre_a_lista(ligada, gente, mundo):
    assert cliente(gente.controle).get(f"{URL_COMPRAS}dashboard/").status_code == 403
    assert cliente(gente.diretoria).get(URL_COMPRAS).status_code == 403


@pytest.mark.parametrize("persona", ["superusuario", "dat", "controle", "diretoria"])
def test_ligado_as_pendencias_de_compras_contam_so_as_compras_que_a_pessoa_ve(ligada, gente, mundo, persona):
    """Um par (município, projeto) só entra se tiver uma compra que a pessoa vê: com a compra de 2027 ele entra, e as compras
    de 2025 e de 2026 não somam no total de itens nem no de compras do par."""
    corpo = cliente(getattr(gente, persona)).get(f"{URL_COMPRAS}pendencias/").json()
    esperado = len(TODOS if persona in HISTORICO else CORRENTE_EM_FEVEREIRO)
    assert corpo["total_com_compra"] == 1
    assert corpo["total_pendentes"] == 1
    par = corpo["pendentes"][0]
    assert par["total_compras"] == esperado
    assert par["total_itens"] == esperado * 10


def test_ligado_o_par_so_com_compra_de_historico_some_das_pendencias(ligada, gente, mundo):
    """Um segundo projeto com compra só de 2026: o Controle não o vê (nem como par); o DAT sim."""
    from apps.core.tests.factories import ProjetoFactory

    outro = ProjetoFactory()
    mundo.compra(2026, projeto=outro)
    por_persona = {
        p: cliente(getattr(gente, p)).get(f"{URL_COMPRAS}pendencias/").json()["total_com_compra"]
        for p in ("dat", "controle")
    }
    assert por_persona == {"dat": 2, "controle": 1}


def test_a_pendencia_nao_casa_o_evento_de_historico_com_a_compra_do_corrente_para_ninguem(ligada, gente, mundo):
    """Decisão de Matheus de 28/12/2026 (PR 5b): o evento de 2026 do par não atende a compra de 2027, nem para o DAT, que o vê; os dois
    leem o par como pendente (`test_virada_pendencias.py` tem o contrato inteiro, nos dois estados da chave de reserva).
    """
    from apps.core.tests.factories import SolicitacaoFactory
    from apps.core.tests.virada_apoio import em

    SolicitacaoFactory(
        status="aprovado",
        municipio=mundo.municipio,
        projeto=mundo.projeto,
        inicio=em(2026, 11, 5, 9),
        fim=em(2026, 11, 5, 11),
    )
    for persona in ("controle", "dat"):
        corpo = cliente(getattr(gente, persona)).get(f"{URL_COMPRAS}pendencias/").json()
        assert (corpo["total_com_evento"], corpo["total_pendentes"]) == (0, 1), persona


@pytest.mark.parametrize("persona", ["superusuario", "dat", "controle"])
def test_ligado_as_estatisticas_das_acoes_contam_so_o_que_a_pessoa_ve(ligada, gente, mundo, persona):
    esperado = len(TODOS if persona in HISTORICO else CORRENTE_EM_FEVEREIRO)
    corpo = cliente(getattr(gente, persona)).get(f"{URL_ACOES}stats/").json()
    assert corpo["total"] == esperado
    assert sum(corpo["por_etapa"]["carta"].values()) == esperado
    assert _soma(corpo["por_projeto"], "count") == esperado
    assert _soma(corpo["por_coordenador"], "count") == esperado


@pytest.mark.parametrize("persona", ["superusuario", "dat"])
def test_ligado_as_estatisticas_dos_registros_e_dos_cadastros_contam_o_que_o_dat_ve(ligada, gente, mundo, persona):
    corpo = cliente(getattr(gente, persona)).get(f"{URL_REGISTROS}stats/").json()
    assert corpo["total"] == len(TODOS)
    corpo = cliente(getattr(gente, persona)).get(f"{URL_CADASTROS}stats/").json()
    assert corpo["total"] == len(TODOS)


def test_ligado_a_exportacao_de_registros_so_traz_o_que_o_dat_ve(ligada, gente, mundo):
    resposta = cliente(gente.dat).get(f"{URL_REGISTROS}export/")
    assert resposta.status_code == 200
    assert len(resposta.content.decode("utf-8-sig").strip().splitlines()) == 1 + len(TODOS)


@pytest.mark.parametrize("persona", ["superusuario", "dat", "controle"])
def test_ligado_as_estatisticas_do_plano_contam_so_o_que_a_pessoa_ve(ligada, gente, mundo, persona):
    """`Formacao` não passa pela guarda: o total de formações e o de realizadas saem dos planos que a pessoa vê."""
    esperado = len(TODOS if persona in HISTORICO else CORRENTE_EM_FEVEREIRO)
    corpo = cliente(getattr(gente, persona)).get(f"{URL_PLANOS}stats/").json()
    assert corpo["total_planos"] == esperado
    assert corpo["total_formacoes"] == esperado
    assert corpo["total_realizadas"] == esperado
    assert _soma(corpo["por_projeto"], "count") == esperado
    assert _soma(corpo["por_uf"], "count") == esperado
    assert corpo["total_municipios"] == 1


@pytest.mark.parametrize("persona", ["superusuario", "dat", "controle"])
def test_ligado_o_calendario_e_o_resumo_do_plano_contam_so_o_que_a_pessoa_ve(ligada, gente, mundo, persona):
    esperado = TODOS if persona in HISTORICO else CORRENTE_EM_FEVEREIRO
    c = cliente(getattr(gente, persona))
    eventos = c.get(f"{URL_PLANOS}calendario/").json()
    assert {e["plano_id"] for e in eventos} == mundo.ids(mundo.planos, esperado)
    resumo = c.get(f"{URL_PLANOS}resumo-projeto/").json()
    assert _soma(resumo, "total_planos") == len(esperado)
    assert _soma(resumo, "total_formacoes") == len(esperado)


# ---------------------------------------------------------------------------------------------------------------
# Coordenadores: as ações que ele coordena e os totais do cartão
# ---------------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize("persona", ["superusuario", "dat", "controle"])
def test_ligado_as_alocacoes_do_coordenador_so_trazem_as_acoes_que_a_pessoa_ve(ligada, gente, mundo, persona):
    esperado = TODOS if persona in HISTORICO else CORRENTE_EM_FEVEREIRO
    corpo = cliente(getattr(gente, persona)).get(f"{URL_COORDENADORES}{mundo.coordenador.pk}/alocacoes/").json()
    assert {a["id"] for a in corpo["acoes"]} == mundo.ids(mundo.acoes, esperado)
    assert corpo["total_acoes"] == len(esperado)


@pytest.mark.parametrize("persona", ["superusuario", "dat", "controle"])
def test_ligado_os_totais_do_coordenador_contam_so_as_acoes_que_a_pessoa_ve(ligada, gente, mundo, persona):
    """Um município e um projeto só: com uma ação visível ele conta 1; o DAT também conta 1. Com o município e o projeto
    das ações de 2025 e 2026 diferentes dos de 2027, o Controle vê o total menor."""
    from apps.core.models import DATAcao
    from apps.core.tests.factories import MunicipioFactory, ProjetoFactory

    DATAcao.objects.create(
        municipio=MunicipioFactory(),
        projeto=ProjetoFactory(),
        coordenador=mundo.coordenador,
        ano=2026,
        created_by=gente.dat,
    )
    corpo = cliente(getattr(gente, persona)).get(f"{URL_COORDENADORES}{mundo.coordenador.pk}/").json()
    esperado = 2 if persona in HISTORICO else 1
    assert corpo["total_municipios"] == esperado
    assert corpo["total_projetos"] == esperado
    linha = next(
        i for i in _itens(cliente(getattr(gente, persona)).get(URL_COORDENADORES)) if i["id"] == mundo.coordenador.pk
    )
    assert linha["total_municipios"] == esperado
    assert linha["total_projetos"] == esperado


def test_o_cartao_do_coordenador_da_maquina_conta_todos_os_anos_e_com_request_so_o_que_a_pessoa_ve(
    ligada, gente, mundo
):
    """Com `context={"maquina": True}` (a máquina: tarefa, comando, exportação) o cartão conta todas as ações; com `request`, só as que
    quem lê vê. É a divergência declarada na spec (a máquina declarada conta todas): sem este teste, trocar o ramo da máquina
    pelo filtro (ou o contrário) passava calado (achado A3 da revisão independente do #2505; mutação M57)."""
    from types import SimpleNamespace

    from apps.core.models import DATAcao
    from apps.core.serializers import DATCoordenadorListSerializer, DATCoordenadorSerializer
    from apps.core.tests.factories import MunicipioFactory, ProjetoFactory

    DATAcao.objects.create(
        municipio=MunicipioFactory(),
        projeto=ProjetoFactory(),
        coordenador=mundo.coordenador,
        ano=2026,
        created_by=gente.dat,
    )

    def contagem(serializador, contexto: dict[str, Any]) -> tuple[int, int]:
        dados = serializador(mundo.coordenador, context=contexto).data
        return dados["total_municipios"], dados["total_projetos"]

    for serializador in (DATCoordenadorSerializer, DATCoordenadorListSerializer):
        assert contagem(serializador, {"maquina": True}) == (2, 2), "a máquina (declarada) conta todos os anos"
        assert contagem(serializador, {}) == (1, 1), "sem request e sem a declaração vale o usuário nulo: só o corrente"
        assert contagem(serializador, {"request": SimpleNamespace(user=gente.controle)}) == (1, 1)
        assert contagem(serializador, {"request": SimpleNamespace(user=gente.dat)}) == (2, 2)


# ---------------------------------------------------------------------------------------------------------------
# Opções do Plano Anual: a série que só tem plano de histórico some para quem não o vê
# ---------------------------------------------------------------------------------------------------------------


def _serie_com_plano_so_de(gente, ano: int):
    from apps.core.models import PlanoFormacoes
    from apps.core.tests.factories import MunicipioFactory, ProjetoFactory

    serie = ProjetoFactory(eh_serie=True)
    PlanoFormacoes.objects.create(municipio=MunicipioFactory(), projeto=serie, ano=ano, created_by=gente.dat)
    return serie


@pytest.mark.parametrize(("ano", "controle_ve"), [(2026, False), (2027, True)])
def test_ligado_a_serie_com_plano_so_de_historico_some_do_filtro_do_controle_e_fica_para_o_dat(
    ligada, gente, mundo, ano, controle_ve
):
    serie = _serie_com_plano_so_de(gente, ano)
    url = "/api/options/projetos/?exclude_kits=true"
    ids_do_controle = {p["id"] for p in cliente(gente.controle).get(url).json()}
    ids_do_dat = {p["id"] for p in cliente(gente.dat).get(url).json()}
    assert (serie.pk in ids_do_controle) is controle_ve
    assert serie.pk in ids_do_dat


def test_o_cache_das_opcoes_nao_mistura_o_dat_com_o_controle(ligada, gente, mundo):
    serie = _serie_com_plano_so_de(gente, 2026)
    url = "/api/options/projetos/?exclude_kits=true"
    for quem in ("dat", "controle", "dat", "controle"):  # o do DAT aquece o cache antes do do Controle, e vice-versa
        ids = {p["id"] for p in cliente(getattr(gente, quem)).get(url).json()}
        assert (serie.pk in ids) is (quem == "dat"), quem
    cache.clear()
    for quem in ("controle", "dat"):  # e na ordem contrária, a frio
        ids = {p["id"] for p in cliente(getattr(gente, quem)).get(url).json()}
        assert (serie.pk in ids) is (quem == "dat"), quem


def test_a_invalidacao_dos_endpoints_estaticos_alcanca_a_chave_com_a_visibilidade(ligada, gente, mundo):
    """A invalidação dos endpoints estáticos apaga `static_endpoint:*` por padrão de chave (o sinal do município, do projeto e do
    tipo de evento): a chave nova, com o sufixo da visibilidade, é alcançada. Gravar o plano em si não invalida nada (vale o TTL
    de 5 minutos, como na `main`); aqui a invalidação vem do município criado junto."""
    from apps.core.models import PlanoFormacoes
    from apps.core.tests.factories import MunicipioFactory, ProjetoFactory

    serie = ProjetoFactory(eh_serie=True)
    url = "/api/options/projetos/?exclude_kits=true"
    c = cliente(gente.controle)
    assert serie.pk not in {p["id"] for p in c.get(url).json()}  # aquece a chave do Controle
    PlanoFormacoes.objects.create(municipio=MunicipioFactory(), projeto=serie, ano=2027, created_by=gente.dat)
    assert serie.pk in {p["id"] for p in c.get(url).json()}


def test_desligado_a_serie_com_plano_de_historico_fica_no_filtro(gente, mundo):
    serie = _serie_com_plano_so_de(gente, 2026)
    ids = {p["id"] for p in cliente(gente.controle).get("/api/options/projetos/?exclude_kits=true").json()}
    assert serie.pk in ids
