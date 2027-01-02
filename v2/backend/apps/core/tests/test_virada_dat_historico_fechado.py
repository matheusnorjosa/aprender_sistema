"""
Virada de ano, PR 5a de 7, com a CHAVE DE RESERVA do histórico DESLIGADA (#2504, decisão de Matheus de 23/12/2026).

Os testes dos outros arquivos `test_virada_dat_*` rodam com a chave LIGADA (`historico_liberada=True`, explícito: o padrão do apoio `gravar_config` é DESLIGADA, o estado de produção): ali o
superusuário e o DAT veem e escrevem o histórico. Este arquivo cobre o estado em que o interruptor liga em produção: a chave
DESLIGADA, e ninguém, nem o superusuário nem o DAT, lê ou escreve o histórico. Em cada tela do DAT, o superusuário e o DAT têm
de receber EXATAMENTE o que recebe quem não é do histórico (o Controle, quando ele abre a tela; senão, só o corrente):

- listas, detalhe (o id de histórico dá o 404 do id que não existe, com a resposta inteira igual), contagens, exportação;
- escrita: criar ou mover o ano para o histórico dá 400 com o MESMO corpo que o Controle recebe, e editar ou excluir o id de
  histórico dá o 404 do id que não existe; nada é gravado;
- as travas da corrida (`exigir_linha_gravavel`, `exigir_ano_gravavel`), que só aqui ficam ao alcance do DAT;
- mapa de compras, trilha de auditoria dos cinco modelos, opções de projeto do Plano Anual (com o cache em tudo quanto é ordem),
  cartão do coordenador e `sugestao-tipo`.

Hoje, nos testes, é 15/02/2027 (corte padrão 01/02): 2025 e 2026 são histórico; o ano nulo conta como corrente.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false, reportUnknownLambdaType=false

from __future__ import annotations

from types import SimpleNamespace
from typing import Any

from django.core.cache import cache
from django.db import transaction
from django.http import Http404

import pytest

from apps.core.exceptions import ValidationAPIError
from apps.core.models import AuditLog, DATAcao, DATCompra, DATRegistro, PlanoFormacoes
from apps.core.services import visibilidade_ano as va
from apps.core.services.dat_historico import exigir_ano_gravavel, exigir_linha_gravavel
from apps.core.tests.factories import MunicipioFactory, ProjetoFactory
from apps.core.tests.virada_apoio import fechar_o_historico, gravar_config, hoje
from apps.core.tests.virada_dat_apoio import (
    CODIGO_HISTORICO_FECHADO,
    CORRENTE_EM_FEVEREIRO,
    CORRENTE_EM_JANEIRO,
    TODOS,
    URL_ACOES,
    URL_AUDITORIA,
    URL_CADASTROS,
    URL_COMPRAS,
    URL_COORDENADORES,
    URL_MAPA,
    URL_PLANOS,
    URL_REGISTROS,
    Mundo,
    Pessoas,
    cliente,
    pessoas,
)

pytestmark = pytest.mark.django_db

# Quem a chave desligada passa a tratar como um usuário comum no histórico.
QUEM = ["superusuario", "dat"]
MENSAGEM_FECHADO = "O histórico está fechado."
OPCOES_DE_PROJETO = "/api/options/projetos/?exclude_kits=true"

# (tela, url da lista, tabela do mundo, quem a abre além do superusuário e do DAT)
TELAS = [
    ("compras", URL_COMPRAS, "compras", ("controle",)),
    ("registros", URL_REGISTROS, "registros", ()),
    ("cadastros", URL_CADASTROS, "cadastros", ()),
    ("ações", URL_ACOES, "acoes", ("controle",)),
    ("planos", URL_PLANOS, "planos", ("controle",)),
]
TELAS_DO_CONTROLE = [tela for tela in TELAS if "controle" in tela[3]]
TELAS_SEM_COMPRA = [
    tela for tela in TELAS if tela[2] != "compras"
]  # a compra tem o campo `ano_uso`, e os testes dela à parte
# Corpo mínimo de um PATCH válido em cada tabela (só para a escrita chegar ao `get_object`).
CORPO_DO_PATCH = {
    "compras": {"observacoes": "x"},
    "registros": {"obs_formar": "x"},
    "cadastros": {"plataforma": "FORMAR"},
    "acoes": {"observacao_carta": "x"},
    "planos": {"observacoes": "x"},
}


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
def fechada(settings):
    """O estado de produção quando o interruptor ligar: mestre ligado, `ativo` ligado e a chave de reserva DESLIGADA."""
    settings.VIRADA_DE_ANO_ATIVA = True
    fechar_o_historico()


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


def _inexistente(linhas: dict) -> int:
    return max(linha.pk for linha in linhas.values()) + 1000


def _recusado(resposta, campo: str) -> None:
    assert resposta.status_code == 400, resposta.content
    corpo = resposta.json()
    assert corpo["code"] == CODIGO_HISTORICO_FECHADO, corpo
    assert corpo["detail"] == MENSAGEM_FECHADO, corpo
    assert corpo["errors"] == {campo: [MENSAGEM_FECHADO]}, corpo


def _banco() -> tuple[int, int, int, int, int, int]:
    from apps.core.models import DATCadastro

    return (
        DATCompra.objects.count(),
        DATRegistro.objects.count(),
        DATCadastro.objects.count(),
        DATAcao.objects.count(),
        PlanoFormacoes.objects.count(),
        AuditLog.objects.count(),
    )


# ---------------------------------------------------------------------------------------------------------------
# O que "ninguém é do histórico" quer dizer: a mesma regra do usuário comum, para o superusuário e o DAT
# ---------------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize("persona", QUEM)
def test_com_a_chave_desligada_o_superusuario_e_o_dat_nao_sao_do_historico_e_tem_a_impressao_do_controle(
    fechada, gente, persona
):
    usuario = getattr(gente, persona)
    assert va.ve_historico(usuario) is False
    assert va.impressao_visibilidade(usuario) == va.impressao_visibilidade(gente.controle)
    assert va.historico_so_leitura(usuario, 2026) is True
    assert va.historico_so_leitura(usuario, 2027) is False
    assert va.historico_so_leitura(usuario, None) is False


# ---------------------------------------------------------------------------------------------------------------
# Leitura: listas, detalhes, contagens e exportação
# ---------------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize(("tela", "url", "tabela", "outros"), TELAS)
@pytest.mark.parametrize("persona", QUEM)
def test_a_lista_do_superusuario_e_do_dat_traz_so_o_corrente(fechada, gente, mundo, tela, url, tabela, outros, persona):
    resposta = cliente(getattr(gente, persona)).get(url, {"page_size": 100})
    assert _ids(resposta) == mundo.ids(getattr(mundo, tabela), CORRENTE_EM_FEVEREIRO)
    assert resposta.json()["count"] == len(CORRENTE_EM_FEVEREIRO)


@pytest.mark.parametrize(("tela", "url", "tabela", "outros"), TELAS_DO_CONTROLE)
@pytest.mark.parametrize("persona", QUEM)
def test_a_lista_do_superusuario_e_do_dat_e_a_do_controle(fechada, gente, mundo, tela, url, tabela, outros, persona):
    do_controle = cliente(gente.controle).get(url, {"page_size": 100})
    dele = cliente(getattr(gente, persona)).get(url, {"page_size": 100})
    assert _ids(dele) == _ids(do_controle)
    assert dele.json()["count"] == do_controle.json()["count"]


@pytest.mark.parametrize(("tela", "url", "tabela", "outros"), TELAS)
@pytest.mark.parametrize("persona", QUEM)
def test_o_id_de_historico_da_o_404_do_id_que_nao_existe_e_o_do_corrente_abre(
    fechada, gente, mundo, tela, url, tabela, outros, persona
):
    c = cliente(getattr(gente, persona))
    linhas = getattr(mundo, tabela)
    esperado = c.get(f"{url}{_inexistente(linhas)}/")
    assert esperado.status_code == 404
    for ano in (2025, 2026):
        resposta = c.get(f"{url}{linhas[ano].pk}/")
        assert resposta.status_code == 404, ano
        assert resposta.content == esperado.content, ano
        assert resposta.headers["Content-Type"] == esperado.headers["Content-Type"], ano
    for ano in (2027, 2028, None):
        assert c.get(f"{url}{linhas[ano].pk}/").status_code == 200, ano


@pytest.mark.parametrize("persona", QUEM)
def test_as_estatisticas_de_compras_acoes_e_plano_sao_as_do_controle(fechada, gente, mundo, persona):
    c, controle = cliente(getattr(gente, persona)), cliente(gente.controle)
    for sufixo in (
        f"{URL_COMPRAS}stats/",
        f"{URL_COMPRAS}pendencias/",
        f"{URL_ACOES}stats/",
        f"{URL_PLANOS}stats/",
        f"{URL_PLANOS}calendario/",
        f"{URL_PLANOS}resumo-projeto/",
    ):
        dele, do_controle = c.get(sufixo), controle.get(sufixo)
        assert dele.status_code == do_controle.status_code == 200, sufixo
        assert dele.json() == do_controle.json(), sufixo
    assert c.get(f"{URL_COMPRAS}stats/").json()["total"] == len(CORRENTE_EM_FEVEREIRO)


@pytest.mark.parametrize("persona", QUEM)
def test_o_dashboard_de_compras_e_o_da_diretoria(fechada, gente, mundo, persona):
    dele = cliente(getattr(gente, persona)).get(f"{URL_COMPRAS}dashboard/")
    da_diretoria = cliente(gente.diretoria).get(f"{URL_COMPRAS}dashboard/")
    assert dele.status_code == da_diretoria.status_code == 200
    assert dele.json()["kpis"] == da_diretoria.json()["kpis"]
    assert dele.json()["kpis"]["total_itens"] == len(CORRENTE_EM_FEVEREIRO) * 10
    assert {linha["ano_uso"] for linha in dele.json()["por_ano"]} == CORRENTE_EM_FEVEREIRO


@pytest.mark.parametrize("persona", QUEM)
def test_as_estatisticas_e_a_exportacao_de_registros_e_cadastros_contam_so_o_corrente(fechada, gente, mundo, persona):
    c = cliente(getattr(gente, persona))
    assert c.get(f"{URL_REGISTROS}stats/").json()["total"] == len(CORRENTE_EM_FEVEREIRO)
    assert c.get(f"{URL_CADASTROS}stats/").json()["total"] == len(CORRENTE_EM_FEVEREIRO)
    exportacao = c.get(f"{URL_REGISTROS}export/")
    assert exportacao.status_code == 200
    assert len(exportacao.content.decode("utf-8-sig").strip().splitlines()) == 1 + len(CORRENTE_EM_FEVEREIRO)


@pytest.mark.parametrize("persona", QUEM)
def test_na_carencia_o_superusuario_e_o_dat_veem_o_ano_anterior_como_qualquer_um_e_nada_alem_dele(
    fechada, gente, mundo, persona
):
    c = cliente(getattr(gente, persona))
    with hoje(2027, 1, 31, 23, 59):
        for url, tabela in ((URL_COMPRAS, "compras"), (URL_REGISTROS, "registros"), (URL_PLANOS, "planos")):
            assert _ids(c.get(url, {"page_size": 100})) == mundo.ids(getattr(mundo, tabela), CORRENTE_EM_JANEIRO)
    with hoje(2027, 2, 1, 0, 0):
        assert _ids(c.get(URL_COMPRAS, {"page_size": 100})) == mundo.ids(mundo.compras, CORRENTE_EM_FEVEREIRO)


@pytest.mark.parametrize("persona", QUEM)
def test_com_o_interruptor_operacional_desligado_a_chave_e_ignorada_e_todos_veem_tudo(settings, gente, mundo, persona):
    """A chave só vale com os dois níveis ligados: `ativo=false` é o sistema de hoje, e o histórico aparece."""
    settings.VIRADA_DE_ANO_ATIVA = True
    gravar_config(ativo=False, historico_liberada=False)
    resposta = cliente(getattr(gente, persona)).get(URL_COMPRAS, {"page_size": 100})
    assert _ids(resposta) == mundo.ids(mundo.compras, TODOS)


@pytest.mark.parametrize("persona", QUEM)
def test_a_chave_ligada_devolve_o_historico_so_ao_superusuario_e_ao_dat(settings, gente, mundo, persona):
    """O contraste: sem este teste, os de cima passariam também se a chave nunca tivesse existido."""
    settings.VIRADA_DE_ANO_ATIVA = True
    gravar_config(historico_liberada=True)
    assert _ids(cliente(getattr(gente, persona)).get(URL_COMPRAS, {"page_size": 100})) == mundo.ids(
        mundo.compras, TODOS
    )
    assert _ids(cliente(gente.controle).get(URL_COMPRAS, {"page_size": 100})) == mundo.ids(
        mundo.compras, CORRENTE_EM_FEVEREIRO
    )
    for ano in (2025, 2026):
        assert cliente(getattr(gente, persona)).get(f"{URL_COMPRAS}{mundo.compras[ano].pk}/").status_code == 200


# ---------------------------------------------------------------------------------------------------------------
# Escrita: criar e mover o ano para o histórico dá 400 com o corpo do Controle; editar e excluir o id de histórico, 404
# ---------------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize("persona", QUEM)
@pytest.mark.parametrize("ano", [2025, 2026])
def test_criar_compra_de_historico_da_o_400_do_controle_e_nada_e_gravado(fechada, gente, mundo, persona, ano):
    corpo = mundo.corpo_da_compra(ano)
    do_controle = cliente(gente.controle).post(URL_COMPRAS, corpo, format="json")
    antes = _banco()
    dele = cliente(getattr(gente, persona)).post(URL_COMPRAS, corpo, format="json")
    _recusado(dele, "ano_uso")
    assert dele.content == do_controle.content
    assert _banco() == antes


@pytest.mark.parametrize("persona", QUEM)
@pytest.mark.parametrize("ano", [2027, 2028, None])
def test_criar_compra_do_corrente_continua_valendo_para_o_superusuario_e_o_dat(fechada, gente, mundo, persona, ano):
    c = cliente(getattr(gente, persona))
    resposta = c.post(URL_COMPRAS, mundo.corpo_da_compra(ano), format="json")
    assert resposta.status_code == 201, resposta.content
    assert c.get(f"{URL_COMPRAS}{resposta.json()['id']}/").status_code == 200


@pytest.mark.parametrize("persona", QUEM)
def test_mover_o_ano_da_compra_para_o_historico_da_o_400_e_a_linha_nao_muda(fechada, gente, mundo, persona):
    c = cliente(getattr(gente, persona))
    url = f"{URL_COMPRAS}{mundo.compras[2027].pk}/"
    _recusado(c.patch(url, {"ano_uso": 2026}, format="json"), "ano_uso")
    _recusado(c.patch(url, {"ano_uso": 2025}, format="json"), "ano_uso")
    assert c.patch(url, {"ano_uso": 2028}, format="json").status_code == 200
    mundo.compras[2027].refresh_from_db()
    assert mundo.compras[2027].ano_uso == 2028


@pytest.mark.parametrize("persona", QUEM)
@pytest.mark.parametrize("ano", [2025, 2026])
@pytest.mark.parametrize(
    ("url", "corpo_de"),
    [
        (URL_ACOES, lambda m, p, c, ano: {"municipio": m.pk, "projeto": p.pk, "ano": ano}),
        (URL_PLANOS, lambda m, p, c, ano: {"municipio": m.pk, "projeto": p.pk, "ano": ano}),
        (
            URL_REGISTROS,
            lambda m, p, c, ano: {"municipio": m.pk, "projeto_geral": c.pk, "projeto": p.pk, "ano": ano},
        ),
        (
            URL_CADASTROS,
            lambda m, p, c, ano: {"municipio": m.pk, "projeto_geral": c.pk, "plataforma": "FORMAR", "ano": ano},
        ),
    ],
    ids=["acao", "plano", "registro", "cadastro"],
)
def test_criar_no_historico_da_o_400_e_a_mesma_resposta_exista_ou_nao_a_linha_da_chave_natural(
    fechada, gente, mundo, persona, ano, url, corpo_de
):
    c = cliente(getattr(gente, persona))
    ja_existe = c.post(url, corpo_de(mundo.municipio, mundo.projeto, mundo.colecao, ano), format="json")
    outro = ProjetoFactory(projeto_geral=mundo.colecao)
    nao_existe = c.post(url, corpo_de(MunicipioFactory(), outro, mundo.colecao, ano), format="json")
    _recusado(ja_existe, "ano")
    _recusado(nao_existe, "ano")
    assert ja_existe.content == nao_existe.content
    if url in (URL_ACOES, URL_PLANOS):  # o Controle também as grava: o corpo é o dele
        do_controle = cliente(gente.controle).post(
            url, corpo_de(mundo.municipio, mundo.projeto, mundo.colecao, ano), format="json"
        )
        assert do_controle.content == ja_existe.content


@pytest.mark.parametrize("persona", QUEM)
@pytest.mark.parametrize("ano", [2027, 2028])
def test_criar_registro_e_cadastro_do_corrente_continua_valendo(fechada, gente, mundo, persona, ano):
    c = cliente(getattr(gente, persona))
    outro = ProjetoFactory(projeto_geral=mundo.colecao)
    registro = c.post(
        URL_REGISTROS,
        {"municipio": mundo.municipio.pk, "projeto_geral": mundo.colecao.pk, "projeto": outro.pk, "ano": ano},
        format="json",
    )
    assert registro.status_code == 201, registro.content
    cadastro = c.post(
        URL_CADASTROS,
        {"municipio": MunicipioFactory().pk, "projeto_geral": mundo.colecao.pk, "plataforma": "FORMAR", "ano": ano},
        format="json",
    )
    assert cadastro.status_code == 201, cadastro.content


@pytest.mark.parametrize("persona", QUEM)
@pytest.mark.parametrize(("tela", "url", "tabela", "outros"), TELAS_SEM_COMPRA)
def test_mover_o_ano_de_registro_cadastro_acao_e_plano_para_o_historico_da_o_400(
    fechada, gente, mundo, persona, tela, url, tabela, outros
):
    """Inclui o registro, que na `main` dá 500 quando o ano novo já existe (A10): aqui o 400 sai antes do banco."""
    c = cliente(getattr(gente, persona))
    linha = getattr(mundo, tabela)[2027]
    antes = _banco()
    for ano in (2025, 2026):  # 2026 é o ano de uma linha que já existe (a chave natural), 2025 também
        _recusado(c.patch(f"{url}{linha.pk}/", {"ano": ano}, format="json"), "ano")
    assert _banco() == antes
    assert type(linha).objects.get(pk=linha.pk).ano == 2027
    assert c.patch(f"{url}{linha.pk}/", {"ano": 2029}, format="json").status_code == 200


@pytest.mark.parametrize("persona", QUEM)
@pytest.mark.parametrize("metodo", ["patch", "put", "delete"])
@pytest.mark.parametrize(("tela", "url", "tabela", "outros"), TELAS)
def test_editar_e_excluir_o_id_de_historico_da_o_404_do_id_que_nao_existe_e_nada_e_gravado(
    fechada, gente, mundo, persona, metodo, tela, url, tabela, outros
):
    c = cliente(getattr(gente, persona))
    linhas = getattr(mundo, tabela)
    args: dict[str, Any] = {} if metodo == "delete" else {"data": CORPO_DO_PATCH[tabela], "format": "json"}
    esperado = getattr(c, metodo)(f"{url}{_inexistente(linhas)}/", **args)
    assert esperado.status_code == 404, esperado.content
    antes = _banco()
    for ano in (2025, 2026):
        resposta = getattr(c, metodo)(f"{url}{linhas[ano].pk}/", **args)
        assert resposta.status_code == 404, (metodo, ano)
        assert resposta.content == esperado.content, (metodo, ano)
        assert type(linhas[ano]).objects.filter(pk=linhas[ano].pk).exists()
    assert _banco() == antes


@pytest.mark.parametrize("persona", QUEM)
@pytest.mark.parametrize("tabela", ["compras", "registros", "cadastros", "acoes"])
def test_excluir_o_id_do_corrente_continua_valendo(fechada, gente, mundo, persona, tabela):
    url = {
        "compras": URL_COMPRAS,
        "registros": URL_REGISTROS,
        "cadastros": URL_CADASTROS,
        "acoes": URL_ACOES,
    }[tabela]
    linha = getattr(mundo, tabela)[2027]
    assert cliente(getattr(gente, persona)).delete(f"{url}{linha.pk}/").status_code == 204
    assert not type(linha).objects.filter(pk=linha.pk).exists()


@pytest.mark.parametrize("persona", QUEM)
def test_a_etapa_do_cadastro_e_as_edicoes_inline_do_plano_de_historico_dao_404_e_nada_e_gravado(
    fechada, gente, mundo, persona
):
    c = cliente(getattr(gente, persona))
    esperado = c.post(f"{URL_CADASTROS}{_inexistente(mundo.cadastros)}/etapa/", {"etapa": "chaves"}, format="json")
    assert esperado.status_code == 404
    resposta = c.post(
        f"{URL_CADASTROS}{mundo.cadastros[2026].pk}/etapa/", {"etapa": "chaves", "status": "concluido"}, format="json"
    )
    assert (resposta.status_code, resposta.content) == (404, esperado.content)
    mundo.cadastros[2026].refresh_from_db()
    assert mundo.cadastros[2026].status_chaves != "concluido"
    assert (
        c.post(
            f"{URL_CADASTROS}{mundo.cadastros[2027].pk}/etapa/",
            {"etapa": "chaves", "status": "concluido"},
            format="json",
        ).status_code
        == 200
    )
    for sufixo in ("formacao/1/", "acompanhamento/primeiro/", "prova/1/"):
        esperado = c.patch(f"{URL_PLANOS}{_inexistente(mundo.planos)}/{sufixo}", {"observacoes": "x"}, format="json")
        assert esperado.status_code == 404
        resposta = c.patch(f"{URL_PLANOS}{mundo.planos[2026].pk}/{sufixo}", {"observacoes": "x"}, format="json")
        assert (resposta.status_code, resposta.content) == (404, esperado.content), sufixo


@pytest.mark.parametrize("persona", QUEM)
def test_a_sugestao_de_tipo_de_um_ano_de_historico_e_recusada_como_ao_controle(fechada, gente, mundo, persona):
    consulta = {
        "municipio": mundo.municipio.pk,
        "projeto": mundo.projeto.pk,
        "ano_uso": 2026,
        "data_compra": "2027-03-01",
    }
    c = cliente(getattr(gente, persona))
    com_compras = c.get(f"{URL_COMPRAS}sugestao-tipo/", consulta)
    sem_compras = c.get(f"{URL_COMPRAS}sugestao-tipo/", {**consulta, "municipio": MunicipioFactory().pk})
    do_controle = cliente(gente.controle).get(f"{URL_COMPRAS}sugestao-tipo/", consulta)
    _recusado(com_compras, "ano_uso")
    assert com_compras.content == sem_compras.content == do_controle.content
    ok = c.get(f"{URL_COMPRAS}sugestao-tipo/", {**consulta, "ano_uso": 2027})
    assert ok.status_code == 200 and ok.json()["tipo_compra"] == "adicional_1"


# ---------------------------------------------------------------------------------------------------------------
# A corrida e o `get_queryset`, que só com a chave desligada ficam ao alcance do superusuário e do DAT
# ---------------------------------------------------------------------------------------------------------------


def _viewset(classe, usuario, metodo: str = "GET"):
    view = classe()
    view.request = SimpleNamespace(user=usuario, method=metodo, query_params={})
    view.action = "list"
    view.format_kwarg = None
    return view


def _classes() -> dict[str, Any]:
    from apps.core.views import (
        DATAcaoViewSet,
        DATCadastroViewSet,
        DATCompraViewSet,
        DATRegistroViewSet,
        PlanoFormacoesViewSet,
    )

    return {
        "compras": DATCompraViewSet,
        "registros": DATRegistroViewSet,
        "cadastros": DATCadastroViewSet,
        "acoes": DATAcaoViewSet,
        "planos": PlanoFormacoesViewSet,
    }


@pytest.mark.parametrize("persona", QUEM)
@pytest.mark.parametrize("tabela", ["compras", "registros", "cadastros", "acoes", "planos"])
def test_o_get_queryset_de_cada_viewset_esconde_o_historico_do_superusuario_e_do_dat(
    fechada, gente, mundo, persona, tabela
):
    linhas = getattr(mundo, tabela)
    with transaction.atomic():
        visiveis = {linha.pk for linha in _viewset(_classes()[tabela], getattr(gente, persona)).get_queryset()}
    assert visiveis == mundo.ids(linhas, CORRENTE_EM_FEVEREIRO)


@pytest.mark.parametrize("persona", QUEM)
@pytest.mark.parametrize("tabela", ["compras", "registros", "cadastros", "acoes", "planos"])
def test_a_escrita_sobre_a_linha_que_virou_historico_dentro_da_requisicao_da_o_404_ao_superusuario_e_ao_dat(
    fechada, gente, mundo, persona, tabela
):
    """A linha foi lida quando era do corrente e o ano dela mudou (ou o corte passou) antes da gravação: a trava relida dá o 404.
    Com a chave ligada o DAT passaria; desligada, ele e o superusuário levam o 404 como qualquer um."""
    linha = getattr(mundo, tabela)[2026]
    view = _viewset(_classes()[tabela], getattr(gente, persona), "DELETE")
    with pytest.raises(Http404):
        view.perform_destroy(linha)
    assert type(linha).objects.filter(pk=linha.pk).exists()
    with pytest.raises(Http404):
        view.perform_update(SimpleNamespace(instance=linha, validated_data={}, save=lambda **_k: None))


@pytest.mark.parametrize("persona", QUEM)
def test_as_acoes_sobre_o_objeto_que_virou_historico_dentro_da_requisicao_dao_404_ao_superusuario_e_ao_dat(
    fechada, gente, mundo, persona
):
    usuario = getattr(gente, persona)
    cadastro = _viewset(_classes()["cadastros"], usuario, "POST")
    cadastro.get_object = lambda: mundo.cadastros[2026]
    requisicao = SimpleNamespace(user=usuario, data={"etapa": "chaves", "status": "concluido"})
    with pytest.raises(Http404):
        cadastro.etapa(requisicao, pk=mundo.cadastros[2026].pk)
    mundo.cadastros[2026].refresh_from_db()
    assert mundo.cadastros[2026].status_chaves != "concluido"

    plano = _viewset(_classes()["planos"], usuario, "PATCH")
    plano.get_object = lambda: mundo.planos[2026]
    for acao, argumento in (
        (plano.update_formacao, {"numero": "1"}),
        (plano.update_acompanhamento, {"tipo": "primeiro"}),
        (plano.update_prova, {"numero": "1"}),
    ):
        with pytest.raises(Http404):
            acao(SimpleNamespace(user=usuario, data={"observacoes": "x"}), pk=mundo.planos[2026].pk, **argumento)


@pytest.mark.parametrize("persona", QUEM)
def test_as_travas_do_servico_recusam_o_historico_ao_superusuario_e_ao_dat(fechada, gente, persona):
    usuario = getattr(gente, persona)
    for ano in (2025, 2026):
        with pytest.raises(Http404):
            exigir_linha_gravavel(usuario, ano)
        with pytest.raises(ValidationAPIError) as erro:
            exigir_ano_gravavel(usuario, ano, campo="ano_uso")
        assert erro.value.code == CODIGO_HISTORICO_FECHADO
    for ano in (2027, 2028, None):
        exigir_linha_gravavel(usuario, ano)
        exigir_ano_gravavel(usuario, ano)


@pytest.mark.parametrize("persona", QUEM)
def test_os_serializers_de_registro_e_cadastro_recusam_o_historico_ao_superusuario_e_ao_dat_e_a_maquina_nao_e_recusada(
    fechada, gente, mundo, persona
):
    from apps.core.serializers import DATCadastroSerializer, DATRegistroCreateSerializer, DATRegistroUpdateSerializer

    contexto = {"request": SimpleNamespace(user=getattr(gente, persona))}
    registro = {
        "municipio": mundo.municipio.pk,
        "projeto_geral": mundo.colecao.pk,
        "projeto": mundo.projeto.pk,
        "ano": 2026,
    }
    cadastro = {
        "municipio": mundo.municipio.pk,
        "projeto_geral": mundo.colecao.pk,
        "plataforma": "AVALIAR",
        "ano": 2026,
    }
    with pytest.raises(ValidationAPIError):
        DATRegistroCreateSerializer(data=registro, context=contexto).is_valid()
    with pytest.raises(ValidationAPIError):
        DATRegistroUpdateSerializer(
            mundo.registros[2027], data={"ano": 2026}, partial=True, context=contexto
        ).is_valid()
    with pytest.raises(ValidationAPIError):
        DATCadastroSerializer(data=cadastro, context=contexto).is_valid()
    # a máquina (declarada: `context={"maquina": True}`; importador, comando, tarefa) segue gravando em qualquer ano
    maquina = {"maquina": True}
    assert DATRegistroUpdateSerializer(
        mundo.registros[2027],
        data={"ano": 2020},
        partial=True,
        context=maquina,  # 2020: histórico e sem registro (2026 existe)
    ).is_valid()
    assert DATCadastroSerializer(data=cadastro, context=maquina).is_valid()


# ---------------------------------------------------------------------------------------------------------------
# Mapa de compras
# ---------------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize("persona", QUEM)
def test_o_mapa_de_compras_do_superusuario_e_do_dat_e_o_da_diretoria(fechada, gente, persona):
    alvo = ProjetoFactory()
    for uf, ano in (("CE", 2027), ("CE", 2026), ("SP", 2026), ("CE", None), ("CE", 2028)):
        municipio = MunicipioFactory(uf=uf, latitude=-3.7, longitude=-38.5)
        DATCompra.objects.create(
            municipio=municipio, projeto=alvo, descricao_produto="Kit", quantidade=5, ano_uso=ano, created_by=gente.dat
        )

    def total(usuario) -> int:
        return cliente(usuario).get(URL_MAPA).json()["totals"]["compras"]

    assert total(gente.diretoria) == 3  # 2027, sem ano e 2028; as duas de 2026 ficam de fora
    assert total(getattr(gente, persona)) == 3


# ---------------------------------------------------------------------------------------------------------------
# Trilha de auditoria dos cinco modelos
# ---------------------------------------------------------------------------------------------------------------


def _linha(modelo: str, **detalhes: Any) -> AuditLog:
    return AuditLog.objects.create(action=AuditLog.Action.CREATE, model_name=modelo, details=detalhes)


def _ids_da_trilha(c, **filtros: Any) -> set[int]:
    resposta = c.get(URL_AUDITORIA, {"page_size": 100, **filtros})
    assert resposta.status_code == 200, resposta.content
    corpo = resposta.json()
    return {i["id"] for i in (corpo["results"] if isinstance(corpo, dict) else corpo)}


@pytest.mark.parametrize("persona", QUEM)
@pytest.mark.parametrize(
    ("modelo", "chave", "tabela"),
    [
        ("DATCompra", "dat_compra_id", "compras"),
        ("DATRegistro", "registro_id", "registros"),
        ("PlanoFormacoes", "plano_id", "planos"),
        ("DATCadastro", "dat_cadastro_id", "cadastros"),
        ("DATAcao", "dat_acao_id", "acoes"),
    ],
)
def test_a_trilha_do_superusuario_e_do_dat_esconde_a_linha_de_historico_dos_cinco_modelos(
    fechada, gente, mundo, persona, modelo, chave, tabela
):
    por_ano = {ano: _linha(modelo, **{chave: linha.pk}) for ano, linha in getattr(mundo, tabela).items()}
    visiveis = {por_ano[ano].pk for ano in CORRENTE_EM_FEVEREIRO}
    assert _ids_da_trilha(cliente(getattr(gente, persona)), model_name=modelo) == visiveis
    assert _ids_da_trilha(cliente(gente.controle), model_name=modelo) == visiveis


@pytest.mark.parametrize("persona", QUEM)
def test_a_trilha_do_superusuario_e_do_dat_fecha_a_compra_apagada_e_o_retrato_de_historico(
    fechada, gente, mundo, persona
):
    c = cliente(getattr(gente, persona))
    apagada = _linha("DATCompra", dat_compra_id=987654, origem="tela_compras", quantidade=3)
    plano_apagado = _linha("PlanoFormacoes", plano_id=987654, municipio="X")
    retrato_de_2026 = _linha("DATRegistro", registro_id=987654, ano=2026)
    retrato_de_2027 = _linha("DATRegistro", registro_id=987654, ano=2027)
    ids = _ids_da_trilha(c)
    assert not {apagada.pk, plano_apagado.pk, retrato_de_2026.pk} & ids
    assert retrato_de_2027.pk in ids


@pytest.mark.parametrize("persona", QUEM)
def test_o_detalhe_da_linha_escondida_da_trilha_da_o_404_do_id_que_nao_existe(fechada, gente, mundo, persona):
    escondida = _linha("DATCompra", dat_compra_id=mundo.compras[2026].pk)
    c = cliente(getattr(gente, persona))
    inexistente = c.get(f"{URL_AUDITORIA}{AuditLog.objects.order_by('-id').first().pk + 1000}/")
    resposta = c.get(f"{URL_AUDITORIA}{escondida.pk}/")
    assert resposta.status_code == 404 == inexistente.status_code
    assert resposta.content == inexistente.content


@pytest.mark.parametrize("chave_ligada", [True, False])
def test_a_compra_do_corrente_lancada_e_apagada_deixa_rastro_a_quem_le_a_trilha(settings, gente, mundo, chave_ligada):
    """Ajustes B: a linha nova da compra leva o `ano_uso`, então a criação e a exclusão de uma compra do corrente que foi apagada
    seguem na trilha do Controle, do DAT e do superusuário, com a chave ligada ou desligada (antes sumiam para todos com a chave
    desligada: o retrato não levava o ano e a linha viva já não existia). `test_virada_b_trilha_compra_plano.py` cobre o resto.
    """
    settings.VIRADA_DE_ANO_ATIVA = True
    gravar_config(historico_liberada=chave_ligada)
    resposta = cliente(gente.controle).post(URL_COMPRAS, mundo.corpo_da_compra(2027), format="json")
    assert resposta.status_code == 201, resposta.content
    novo = resposta.json()["id"]
    assert cliente(gente.dat).delete(f"{URL_COMPRAS}{novo}/").status_code == 204
    linhas = set(
        AuditLog.objects.filter(model_name="DATCompra", details__dat_compra_id=novo).values_list("pk", flat=True)
    ) | set(
        AuditLog.objects.filter(model_name="DATCompra", details__dat_compra_id=str(novo)).values_list("pk", flat=True)
    )
    assert len(linhas) >= 2, "a criação e a exclusão foram gravadas"
    for persona in ("superusuario", "dat", "controle"):
        vistas = linhas & _ids_da_trilha(cliente(getattr(gente, persona)), model_name="DATCompra")
        assert vistas == linhas, persona


# ---------------------------------------------------------------------------------------------------------------
# Opções de projeto do Plano Anual: a série que só tem plano de histórico, e o cache nas duas direções
# ---------------------------------------------------------------------------------------------------------------


def _serie_com_plano_so_de(gente, ano: int):
    serie = ProjetoFactory(eh_serie=True)
    PlanoFormacoes.objects.create(municipio=MunicipioFactory(), projeto=serie, ano=ano, created_by=gente.dat)
    return serie


def _na_lista(gente, persona: str, serie) -> bool:
    return serie.pk in {p["id"] for p in cliente(getattr(gente, persona)).get(OPCOES_DE_PROJETO).json()}


@pytest.mark.parametrize("persona", QUEM)
def test_a_serie_com_plano_so_de_historico_some_para_o_superusuario_e_o_dat(fechada, gente, mundo, persona):
    historica = _serie_com_plano_so_de(gente, 2026)
    corrente = _serie_com_plano_so_de(gente, 2027)
    assert not _na_lista(gente, persona, historica)
    assert not _na_lista(gente, "controle", historica)
    assert _na_lista(gente, persona, corrente)


@pytest.mark.parametrize("persona", QUEM)
def test_o_cache_das_opcoes_nao_mistura_a_chave_ligada_com_a_desligada(settings, gente, mundo, persona):
    """O cache do endpoint guarda a lista por visão. O superusuário e o DAT aquecem o cache com a chave LIGADA (veem a série só de
    histórico), a chave desliga SEM limpar o cache, e a lista a seguir não pode vir da visão anterior; e na ordem inversa.
    """
    settings.VIRADA_DE_ANO_ATIVA = True
    historica = _serie_com_plano_so_de(gente, 2026)
    gravar_config(historico_liberada=True)
    assert _na_lista(gente, persona, historica)  # aquece com a chave ligada
    assert not _na_lista(gente, "controle", historica)
    gravar_config(historico_liberada=False)
    assert not _na_lista(gente, persona, historica), "a lista do cache de antes da chave desligar"
    assert not _na_lista(gente, "controle", historica)
    gravar_config(historico_liberada=True)
    assert _na_lista(gente, persona, historica), "a lista do cache de com a chave desligada"
    assert not _na_lista(gente, "controle", historica)


def test_com_a_chave_desligada_o_dat_e_o_controle_dividem_a_mesma_chave_de_cache_e_a_mesma_lista(fechada, gente, mundo):
    historica = _serie_com_plano_so_de(gente, 2026)
    for primeiro in ("dat", "controle", "superusuario"):
        cache.clear()
        for quem in (primeiro, "dat", "controle", "superusuario"):
            assert not _na_lista(gente, quem, historica), (primeiro, quem)


# ---------------------------------------------------------------------------------------------------------------
# Cartão do coordenador
# ---------------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize("persona", QUEM)
def test_o_cartao_e_as_alocacoes_do_coordenador_do_superusuario_e_do_dat_sao_os_do_controle(
    fechada, gente, mundo, persona
):
    DATAcao.objects.create(
        municipio=MunicipioFactory(),
        projeto=ProjetoFactory(),
        coordenador=mundo.coordenador,
        ano=2026,
        created_by=gente.dat,
    )
    pk = mundo.coordenador.pk
    dele, do_controle = cliente(getattr(gente, persona)), cliente(gente.controle)
    assert dele.get(f"{URL_COORDENADORES}{pk}/").json()["total_municipios"] == 1
    assert dele.get(f"{URL_COORDENADORES}{pk}/").json()["total_projetos"] == 1
    linha = next(i for i in _itens(dele.get(URL_COORDENADORES)) if i["id"] == pk)
    assert (linha["total_municipios"], linha["total_projetos"]) == (1, 1)
    alocacoes = dele.get(f"{URL_COORDENADORES}{pk}/alocacoes/").json()
    assert alocacoes == do_controle.get(f"{URL_COORDENADORES}{pk}/alocacoes/").json()
    assert {a["id"] for a in alocacoes["acoes"]} == mundo.ids(mundo.acoes, CORRENTE_EM_FEVEREIRO)
    assert alocacoes["total_acoes"] == len(CORRENTE_EM_FEVEREIRO)


def test_a_maquina_declarada_segue_contando_todos_os_anos_mesmo_com_a_chave_desligada(fechada, gente, mundo):
    """`maquina=True` não passa por `ve_historico`: a máquina declarada (tarefa, comando, exportação) lê e conta todos os anos, com ou sem
    a chave. É a divergência declarada na spec; o teste a trava no estado de produção. Sem a declaração vale o usuário nulo (só o
    corrente: `test_virada_b_maquina_explicita.py`)."""
    from apps.core.serializers import DATCoordenadorSerializer

    DATAcao.objects.create(
        municipio=MunicipioFactory(),
        projeto=ProjetoFactory(),
        coordenador=mundo.coordenador,
        ano=2026,
        created_by=gente.dat,
    )
    dados = DATCoordenadorSerializer(mundo.coordenador, context={"maquina": True}).data
    assert (dados["total_municipios"], dados["total_projetos"]) == (2, 2)
