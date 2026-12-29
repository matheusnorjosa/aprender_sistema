"""
Virada de ano, PR 5a de 7: criar, editar e excluir compra, registro, cadastro, ação e plano de ano de histórico só quem
é do histórico (o superusuário e o DAT, com a chave de reserva do histórico LIGADA, `historico_liberada=True` explícito) faz. Com a chave
desligada, o estado de produção, ninguém faz: ver `test_virada_dat_historico_fechado.py`. Interruptor desligado por padrão.

Hoje, nos testes, é 15/02/2027 (corte padrão 01/02): 2025 e 2026 são histórico.

- O id de histórico dá a quem não é do histórico o MESMO 404 de um id que não existe (a resposta inteira).
- Criar ou mover o ano para o histórico dá erro de validação no campo do ano (`historico_so_o_dat_grava`), com a MESMA resposta
  exista ou não a linha de histórico que a chave natural tomaria (senão o erro de duplicata diria que ela existe).
- O Controle segue lançando compra de ano corrente e do ano seguinte (a tela de uso diário `/controle/compras`).
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false, reportUnknownLambdaType=false

from __future__ import annotations

from types import SimpleNamespace
from typing import Any

from django.core.cache import cache
from django.http import Http404

import pytest

from apps.core.exceptions import ValidationAPIError
from apps.core.models import AuditLog, DATAcao, DATCompra, DATRegistro, Formacao, PlanoFormacoes
from apps.core.tests.factories import MunicipioFactory, ProjetoFactory
from apps.core.tests.virada_apoio import gravar_config, hoje
from apps.core.tests.virada_dat_apoio import (
    CODIGO_HISTORICO_FECHADO,
    URL_ACOES,
    URL_CADASTROS,
    URL_COMPRAS,
    URL_PLANOS,
    URL_REGISTROS,
    Mundo,
    Pessoas,
    cliente,
    com_capacidade,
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


def _recusado(resposta, campo: str) -> None:
    assert resposta.status_code == 400, resposta.content
    corpo = resposta.json()
    assert corpo["code"] == CODIGO_HISTORICO_FECHADO, corpo
    assert corpo["errors"] == {campo: ["O histórico está fechado."]}, corpo


# ---------------------------------------------------------------------------------------------------------------
# Compra: o que o Controle lança todo dia
# ---------------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize("ano", [2027, 2028, None])
def test_ligado_o_controle_lanca_compra_do_ano_corrente_do_seguinte_e_sem_ano(ligada, gente, mundo, ano):
    c = cliente(gente.controle)
    resposta = c.post(URL_COMPRAS, mundo.corpo_da_compra(ano), format="json")
    assert resposta.status_code == 201, resposta.content
    novo = resposta.json()["id"]
    assert c.get(f"{URL_COMPRAS}{novo}/").status_code == 200
    assert novo in {i["id"] for i in c.get(URL_COMPRAS, {"page_size": 100}).json()["results"]}


@pytest.mark.parametrize("ano", [2025, 2026])
def test_ligado_o_controle_nao_lanca_compra_de_historico_e_nada_e_gravado(ligada, gente, mundo, ano):
    antes = (DATCompra.objects.count(), DATRegistro.objects.count(), AuditLog.objects.count())
    resposta = cliente(gente.controle).post(URL_COMPRAS, mundo.corpo_da_compra(ano), format="json")
    _recusado(resposta, "ano_uso")
    assert (DATCompra.objects.count(), DATRegistro.objects.count(), AuditLog.objects.count()) == antes


@pytest.mark.parametrize("persona", ["superusuario", "dat"])
@pytest.mark.parametrize("ano", [2025, 2026, 2027])
def test_ligado_quem_e_do_historico_lanca_compra_de_qualquer_ano(ligada, gente, mundo, persona, ano):
    resposta = cliente(getattr(gente, persona)).post(URL_COMPRAS, mundo.corpo_da_compra(ano), format="json")
    assert resposta.status_code == 201, resposta.content


@pytest.mark.parametrize("estado", ["mestre_desligado", "campo_ativo_desligado"])
@pytest.mark.parametrize("ano", [2025, 2026])
def test_desligado_o_controle_lanca_compra_de_qualquer_ano(settings, gente, mundo, estado, ano):
    if estado == "campo_ativo_desligado":
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=False)
    resposta = cliente(gente.controle).post(URL_COMPRAS, mundo.corpo_da_compra(ano), format="json")
    assert resposta.status_code == 201, resposta.content


def test_na_carencia_o_controle_ainda_lanca_compra_do_ano_anterior_e_nao_a_do_retrasado(ligada, gente, mundo):
    with hoje(2027, 1, 15):
        c = cliente(gente.controle)
        assert c.post(URL_COMPRAS, mundo.corpo_da_compra(2026), format="json").status_code == 201
        _recusado(c.post(URL_COMPRAS, mundo.corpo_da_compra(2025), format="json"), "ano_uso")


def test_a_recusa_vale_a_partir_da_meia_noite_do_corte_em_fortaleza(ligada, gente, mundo):
    c = cliente(gente.controle)
    with hoje(2027, 1, 31, 23, 59):
        assert c.post(URL_COMPRAS, mundo.corpo_da_compra(2026), format="json").status_code == 201
    with hoje(2027, 2, 1, 0, 0):
        _recusado(c.post(URL_COMPRAS, mundo.corpo_da_compra(2026), format="json"), "ano_uso")


def test_ligado_o_controle_edita_a_compra_do_corrente_e_nao_a_leva_para_o_historico(ligada, gente, mundo):
    c = cliente(gente.controle)
    url = f"{URL_COMPRAS}{mundo.compras[2027].pk}/"
    assert c.patch(url, {"observacoes": "ok"}, format="json").status_code == 200
    assert c.patch(url, {"ano_uso": 2028}, format="json").status_code == 200
    _recusado(c.patch(url, {"ano_uso": 2026}, format="json"), "ano_uso")
    _recusado(c.patch(url, {"ano_uso": 2025}, format="json"), "ano_uso")
    mundo.compras[2027].refresh_from_db()
    assert mundo.compras[2027].ano_uso == 2028


def test_ligado_o_dat_leva_a_compra_para_o_historico(ligada, gente, mundo):
    resposta = cliente(gente.dat).patch(f"{URL_COMPRAS}{mundo.compras[2027].pk}/", {"ano_uso": 2026}, format="json")
    assert resposta.status_code == 200, resposta.content


@pytest.mark.parametrize("metodo", ["get", "patch", "put"])
@pytest.mark.parametrize(
    ("url", "tabela", "corpo"),
    [
        (URL_COMPRAS, "compras", {"observacoes": "x"}),
        (URL_ACOES, "acoes", {"observacao_carta": "x"}),
        (URL_PLANOS, "planos", {"observacoes": "x"}),
    ],
)
def test_ligado_editar_o_id_de_historico_da_o_404_de_um_id_que_nao_existe(
    ligada, gente, mundo, metodo, url, tabela, corpo
):
    c = cliente(gente.controle)
    linhas = getattr(mundo, tabela)
    inexistente = max(linha.pk for linha in linhas.values()) + 1000
    args: dict[str, Any] = {} if metodo == "get" else {"data": corpo, "format": "json"}
    esperado = getattr(c, metodo)(f"{url}{inexistente}/", **args)
    assert esperado.status_code == 404
    for ano in (2025, 2026):
        resposta = getattr(c, metodo)(f"{url}{linhas[ano].pk}/", **args)
        assert resposta.status_code == 404
        assert resposta.content == esperado.content


@pytest.mark.parametrize(
    ("url", "modelo", "tabela"),
    [
        (URL_COMPRAS, DATCompra, "compras"),
        (URL_REGISTROS, DATRegistro, "registros"),
        (URL_CADASTROS, None, "cadastros"),
        (URL_ACOES, DATAcao, "acoes"),
        (URL_PLANOS, PlanoFormacoes, "planos"),
    ],
)
def test_ligado_excluir_o_id_de_historico_da_o_404_de_um_id_que_nao_existe(ligada, gente, mundo, url, modelo, tabela):
    """Quem pode excluir sem ser do histórico (`execute_restricted_operations` sem `manage_admin_registries`)."""
    com_capacidade(gente.controle, "execute_restricted_operations")
    c = cliente(gente.controle)
    linhas = getattr(mundo, tabela)
    inexistente = max(linha.pk for linha in linhas.values()) + 1000
    esperado = c.delete(f"{url}{inexistente}/")
    assert esperado.status_code == 404
    for ano in (2025, 2026):
        resposta = c.delete(f"{url}{linhas[ano].pk}/")
        assert resposta.status_code == 404, ano
        assert resposta.content == esperado.content
        assert type(linhas[ano]).objects.filter(pk=linhas[ano].pk).exists()


@pytest.mark.parametrize("tabela", ["compras", "acoes", "planos"])
def test_ligado_o_dat_exclui_o_id_de_historico(ligada, gente, mundo, tabela):
    url = {"compras": URL_COMPRAS, "acoes": URL_ACOES, "planos": URL_PLANOS}[tabela]
    linha = getattr(mundo, tabela)[2026]
    if tabela == "planos":  # plano com formação concluída não se exclui (regra de hoje, 409): o do mundo tem uma
        Formacao.objects.filter(plano=linha).update(realizada=False)
    assert cliente(gente.dat).delete(f"{url}{linha.pk}/").status_code == 204
    assert not type(linha).objects.filter(pk=linha.pk).exists()


# ---------------------------------------------------------------------------------------------------------------
# Ação e plano (o Controle também os grava): mesma resposta, exista ou não a linha de histórico da chave natural
# ---------------------------------------------------------------------------------------------------------------


def _corpo_da_acao(municipio, projeto, ano) -> dict[str, Any]:
    return {"municipio": municipio.pk, "projeto": projeto.pk, "ano": ano}


def _corpo_do_plano(municipio, projeto, ano) -> dict[str, Any]:
    return {"municipio": municipio.pk, "projeto": projeto.pk, "ano": ano}


@pytest.mark.parametrize(
    ("url", "corpo_de"),
    [(URL_ACOES, _corpo_da_acao), (URL_PLANOS, _corpo_do_plano)],
    ids=["acao", "plano"],
)
@pytest.mark.parametrize("ano", [2025, 2026])
def test_ligado_criar_no_historico_da_a_mesma_resposta_exista_ou_nao_a_linha_da_chave_natural(
    ligada, gente, mundo, url, corpo_de, ano
):
    c = cliente(gente.controle)
    ja_existe = c.post(
        url, corpo_de(mundo.municipio, mundo.projeto, ano), format="json"
    )  # (município, projeto, ano) já tem linha
    nao_existe = c.post(url, corpo_de(MunicipioFactory(), ProjetoFactory(), ano), format="json")
    _recusado(ja_existe, "ano")
    _recusado(nao_existe, "ano")
    assert ja_existe.content == nao_existe.content


@pytest.mark.parametrize(
    ("url", "corpo_de", "modelo", "ano"),
    [
        (URL_ACOES, _corpo_da_acao, DATAcao, 2027),
        (URL_ACOES, _corpo_da_acao, DATAcao, 2028),
        (URL_ACOES, _corpo_da_acao, DATAcao, None),  # a ação aceita ano nulo (pendente de classificar); o plano não
        (URL_PLANOS, _corpo_do_plano, PlanoFormacoes, 2027),
        (URL_PLANOS, _corpo_do_plano, PlanoFormacoes, 2028),
    ],
)
def test_ligado_o_controle_cria_acao_e_plano_do_corrente(ligada, gente, mundo, url, corpo_de, modelo, ano):
    corpo = corpo_de(MunicipioFactory(), ProjetoFactory(), ano)
    resposta = cliente(gente.controle).post(url, corpo, format="json")
    assert resposta.status_code == 201, resposta.content
    assert modelo.objects.get(pk=resposta.json()["id"]).ano == ano


def test_ligado_o_plano_sem_ano_nasce_no_ano_vigente(ligada, gente, mundo):
    corpo = {"municipio": MunicipioFactory().pk, "projeto": ProjetoFactory().pk}
    resposta = cliente(gente.controle).post(URL_PLANOS, corpo, format="json")
    assert resposta.status_code == 201, resposta.content
    assert PlanoFormacoes.objects.get(pk=resposta.json()["id"]).ano == 2027


def test_ligado_o_plano_sem_ano_nasce_no_ano_fixado_e_nao_no_do_calendario(settings, gente, mundo):
    """O padrão do `ano` do plano é o ano VIGENTE da virada (`ano_vigente()`), que o `ano_fixado` do `Config` troca. Com o
    calendário em 2027 e o ano fixado em 2029, o 2027 é histórico: o padrão pelo calendário daria a recusa de histórico ao
    Controle, que não mandou ano nenhum (revisão independente do #2505, A9)."""
    settings.VIRADA_DE_ANO_ATIVA = True
    gravar_config(ativo=True, ano_fixado=2029, historico_liberada=True)
    corpo = {"municipio": MunicipioFactory().pk, "projeto": ProjetoFactory().pk}
    resposta = cliente(gente.controle).post(URL_PLANOS, corpo, format="json")
    assert resposta.status_code == 201, resposta.content
    assert PlanoFormacoes.objects.get(pk=resposta.json()["id"]).ano == 2029


@pytest.mark.parametrize(("url", "tabela"), [(URL_ACOES, "acoes"), (URL_PLANOS, "planos")], ids=["acao", "plano"])
def test_ligado_o_controle_nao_leva_a_acao_nem_o_plano_para_o_historico(ligada, gente, mundo, url, tabela):
    c = cliente(gente.controle)
    linha = getattr(mundo, tabela)[2027]
    _recusado(c.patch(f"{url}{linha.pk}/", {"ano": 2026}, format="json"), "ano")
    assert c.patch(f"{url}{linha.pk}/", {"ano": 2029}, format="json").status_code == 200


@pytest.mark.parametrize("sufixo", ["formacao/1/", "acompanhamento/primeiro/", "prova/1/"])
def test_ligado_as_edicoes_inline_do_plano_de_historico_dao_404_ao_controle(ligada, gente, mundo, sufixo):
    c = cliente(gente.controle)
    inexistente = max(p.pk for p in mundo.planos.values()) + 1000
    esperado = c.patch(f"{URL_PLANOS}{inexistente}/{sufixo}", {"observacoes": "x"}, format="json")
    assert esperado.status_code == 404
    resposta = c.patch(f"{URL_PLANOS}{mundo.planos[2026].pk}/{sufixo}", {"observacoes": "x"}, format="json")
    assert (resposta.status_code, resposta.content) == (404, esperado.content)


def test_ligado_a_edicao_inline_da_formacao_passa_para_o_controle_no_corrente_e_para_o_dat_no_historico(
    ligada, gente, mundo
):
    corpo = {"carga_horaria": "6.00"}
    controle = cliente(gente.controle).patch(f"{URL_PLANOS}{mundo.planos[2027].pk}/formacao/1/", corpo, format="json")
    assert controle.status_code == 200, controle.content
    dat = cliente(gente.dat).patch(f"{URL_PLANOS}{mundo.planos[2026].pk}/formacao/1/", corpo, format="json")
    assert dat.status_code == 200, dat.content


# ---------------------------------------------------------------------------------------------------------------
# Registro e cadastro: só quem tem a capacidade do DAT chega ao serializer; a recusa é testada nele e no viewset
# ---------------------------------------------------------------------------------------------------------------


def _contexto(usuario) -> dict[str, Any]:
    return {"request": SimpleNamespace(user=usuario)}


def test_o_serializer_de_registro_recusa_o_ano_de_historico_a_quem_nao_e_do_historico(ligada, gente, mundo):
    from apps.core.serializers import DATRegistroCreateSerializer, DATRegistroUpdateSerializer

    corpo = {
        "municipio": mundo.municipio.pk,
        "projeto_geral": mundo.colecao.pk,
        "projeto": mundo.projeto.pk,
        "ano": 2026,
    }
    with pytest.raises(ValidationAPIError) as erro:
        DATRegistroCreateSerializer(data=corpo, context=_contexto(gente.controle)).is_valid()
    assert erro.value.code == CODIGO_HISTORICO_FECHADO
    with pytest.raises(ValidationAPIError):
        DATRegistroUpdateSerializer(
            mundo.registros[2027], data={"ano": 2026}, partial=True, context=_contexto(gente.controle)
        ).is_valid()
    # o DAT e a máquina (declarada, `context={"maquina": True}`) não são recusados; o ano do corrente passa para todos. Os anos livres
    # (2020 é histórico, 2030 é do corrente) não colidem com os registros do mundo (o PATCH de um ano que existe dá 400, ajustes B).
    assert DATRegistroUpdateSerializer(
        mundo.registros[2027], data={"ano": 2020}, partial=True, context=_contexto(gente.dat)
    ).is_valid()
    assert DATRegistroUpdateSerializer(
        mundo.registros[2027], data={"ano": 2020}, partial=True, context={"maquina": True}
    ).is_valid()
    assert DATRegistroUpdateSerializer(
        mundo.registros[2027], data={"ano": 2030}, partial=True, context=_contexto(gente.controle)
    ).is_valid()


def test_o_serializer_de_cadastro_recusa_o_ano_de_historico_a_quem_nao_e_do_historico(ligada, gente, mundo):
    from apps.core.serializers import DATCadastroSerializer

    corpo = {"municipio": mundo.municipio.pk, "projeto_geral": mundo.colecao.pk, "plataforma": "AVALIAR", "ano": 2026}
    with pytest.raises(ValidationAPIError):
        DATCadastroSerializer(data=corpo, context=_contexto(gente.controle)).is_valid()
    assert DATCadastroSerializer(data=corpo, context=_contexto(gente.dat)).is_valid()


@pytest.mark.parametrize("ano", [2025, 2026, 2027, None])
def test_o_dat_cria_registro_e_cadastro_de_qualquer_ano_pela_api(ligada, gente, mundo, ano):
    c = cliente(gente.dat)
    outro = ProjetoFactory(projeto_geral=mundo.colecao)
    resposta = c.post(
        URL_REGISTROS,
        {"municipio": mundo.municipio.pk, "projeto_geral": mundo.colecao.pk, "projeto": outro.pk, "ano": ano},
        format="json",
    )
    assert resposta.status_code == 201, resposta.content
    resposta = c.post(
        URL_CADASTROS,
        {"municipio": MunicipioFactory().pk, "projeto_geral": mundo.colecao.pk, "plataforma": "FORMAR", "ano": ano},
        format="json",
    )
    assert resposta.status_code == 201, resposta.content


def test_o_dat_atualiza_etapa_do_cadastro_de_historico(ligada, gente, mundo):
    resposta = cliente(gente.dat).post(
        f"{URL_CADASTROS}{mundo.cadastros[2026].pk}/etapa/", {"etapa": "chaves", "status": "concluido"}, format="json"
    )
    assert resposta.status_code == 200, resposta.content


# ---------------------------------------------------------------------------------------------------------------
# A trava da corrida (o corte passa entre a leitura e a gravação) e o `get_queryset` sem passar pela permissão
# ---------------------------------------------------------------------------------------------------------------


def _viewset(classe, usuario, metodo: str = "GET"):
    view = classe()
    view.request = SimpleNamespace(user=usuario, method=metodo, query_params={})
    view.action = "list"
    view.format_kwarg = None
    return view


def _classes():
    from apps.core.views import (
        DATAcaoViewSet,
        DATCadastroViewSet,
        DATCompraViewSet,
        DATRegistroViewSet,
        PlanoFormacoesViewSet,
    )

    return [
        ("compras", DATCompraViewSet),
        ("registros", DATRegistroViewSet),
        ("cadastros", DATCadastroViewSet),
        ("acoes", DATAcaoViewSet),
        ("planos", PlanoFormacoesViewSet),
    ]


@pytest.mark.parametrize("metodo", ["GET", "PATCH", "DELETE"])
@pytest.mark.parametrize("tabela", ["compras", "registros", "cadastros", "acoes", "planos"])
def test_o_get_queryset_de_cada_viewset_esconde_o_historico_de_quem_nao_o_ve(ligada, gente, mundo, tabela, metodo):
    """Prova o filtro do `get_queryset` mesmo onde a permissão já barra quem não é do DAT (registro e cadastro)."""
    classe = dict(_classes())[tabela]
    linhas = getattr(mundo, tabela)
    from django.db import transaction

    with transaction.atomic():
        controle = {linha.pk for linha in _viewset(classe, gente.controle, metodo).get_queryset()}
        dat = {linha.pk for linha in _viewset(classe, gente.dat, metodo).get_queryset()}
    assert controle == mundo.ids(linhas, {2027, 2028, None})
    assert dat == mundo.ids(linhas, set(linhas))


@pytest.mark.parametrize("tabela", ["compras", "registros", "cadastros", "acoes", "planos"])
def test_a_escrita_sobre_a_linha_que_virou_historico_dentro_da_requisicao_da_o_404(ligada, gente, mundo, tabela):
    """A pessoa leu a linha quando ela era do corrente e o corte passou antes da gravação: a trava relida dá o 404."""
    classe = dict(_classes())[tabela]
    linha = getattr(mundo, tabela)[2026]
    view = _viewset(classe, gente.controle, "DELETE")
    with pytest.raises(Http404):
        view.perform_destroy(linha)
    assert type(linha).objects.filter(pk=linha.pk).exists()
    with pytest.raises(Http404):
        serializer = SimpleNamespace(instance=linha, validated_data={}, save=lambda **_k: None)
        view.perform_update(serializer)


def test_as_acoes_sobre_o_objeto_que_virou_historico_dentro_da_requisicao_dao_404(ligada, gente, mundo):
    """`etapa` do cadastro e as três edições inline do plano: o `get_object` achou a linha quando ela era do corrente e o corte
    passou antes da gravação (a linha lida é de 2026). Nenhuma delas grava."""
    from apps.core.views import DATCadastroViewSet, PlanoFormacoesViewSet

    controle = gente.controle
    cadastro = _viewset(DATCadastroViewSet, controle, "POST")
    cadastro.get_object = lambda: mundo.cadastros[2026]
    requisicao = SimpleNamespace(user=controle, data={"etapa": "chaves", "status": "concluido"})
    with pytest.raises(Http404):
        cadastro.etapa(requisicao, pk=mundo.cadastros[2026].pk)
    mundo.cadastros[2026].refresh_from_db()
    assert mundo.cadastros[2026].status_chaves != "concluido"

    plano = _viewset(PlanoFormacoesViewSet, controle, "PATCH")
    plano.get_object = lambda: mundo.planos[2026]
    for acao, argumento in (
        (plano.update_formacao, {"numero": "1"}),
        (plano.update_acompanhamento, {"tipo": "primeiro"}),
        (plano.update_prova, {"numero": "1"}),
    ):
        with pytest.raises(Http404):
            acao(SimpleNamespace(user=controle, data={"observacoes": "x"}), pk=mundo.planos[2026].pk, **argumento)


# ---------------------------------------------------------------------------------------------------------------
# A sugestão do tipo da compra não diz quantas compras de histórico existem
# ---------------------------------------------------------------------------------------------------------------


def test_ligado_a_sugestao_de_tipo_de_um_ano_de_historico_e_recusada_a_quem_nao_o_ve(ligada, gente, mundo):
    c = cliente(gente.controle)
    consulta = {
        "municipio": mundo.municipio.pk,
        "projeto": mundo.projeto.pk,
        "ano_uso": 2026,
        "data_compra": "2027-03-01",
    }
    com_compras = c.get(f"{URL_COMPRAS}sugestao-tipo/", consulta)
    consulta_vazia = c.get(f"{URL_COMPRAS}sugestao-tipo/", {**consulta, "municipio": MunicipioFactory().pk})
    _recusado(com_compras, "ano_uso")
    assert com_compras.content == consulta_vazia.content
    ok = c.get(f"{URL_COMPRAS}sugestao-tipo/", {**consulta, "ano_uso": 2027})
    assert ok.status_code == 200 and ok.json()["tipo_compra"] == "adicional_1"
    assert cliente(gente.dat).get(f"{URL_COMPRAS}sugestao-tipo/", consulta).status_code == 200
