"""
Virada de ano, PR 5b de 7: ciclo e instância de ação (`views/acoes_notificacao.py`) leem e escrevem pelo filtro de ano.
Interruptor desligado por padrão.

Hoje, nos testes, é 15/02/2027 (corte padrão 01/02): 2025 e 2026 são histórico. O módulo "Ações Internas" só abre para o
superusuário e para quem recebeu `manage_internal_actions`. Cada ciclo tem uma ação, e o ano da ação é o do ciclo dela.

Dois estados da chave de reserva (#2504): LIGADA (a regra de 22/12: superusuário e DAT veem o histórico) e DESLIGADA (o
estado de produção: ninguém vê, nem o superusuário nem o DAT, que recebem o que um usuário comum recebe).
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false, reportUnknownLambdaType=false

from __future__ import annotations

from types import SimpleNamespace

from django.core.cache import cache
from django.db import connection
from django.http import Http404
from django.test.utils import CaptureQueriesContext

import pytest

from apps.core.models import AcaoInstancia, AuditLog, CicloAcoes, NotificacaoInterna
from apps.core.tests.virada_5b_apoio import (
    ANOS_DO_CICLO,
    CODIGO_HISTORICO_FECHADO,
    CORRENTE_EM_FEVEREIRO,
    CORRENTE_EM_JANEIRO,
    HISTORICO_EM_FEVEREIRO,
    URL_ACOES,
    URL_CICLOS,
    URL_NOTIFICACOES,
    MundoDasAcoes,
    Pessoas,
    cliente,
    ids,
    mesma_resposta,
    pessoas,
)
from apps.core.tests.virada_apoio import fechar_o_historico, gravar_config, hoje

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
    """Interruptor ligado e a chave de reserva LIGADA: superusuário e DAT veem o histórico."""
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
def mundo(gente) -> MundoDasAcoes:
    return MundoDasAcoes(gente.superusuario, gente.acoes)


TODOS = set(ANOS_DO_CICLO)
CORRENTE = set(CORRENTE_EM_FEVEREIRO)

# (url da lista, tabela do mundo)
TELAS = [(URL_CICLOS, "ciclos"), (URL_ACOES, "acoes")]


# ---------------------------------------------------------------------------------------------------------------
# Leitura: lista e detalhe
# ---------------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize(("url", "tabela"), TELAS)
@pytest.mark.parametrize(
    ("persona", "ve_tudo"),
    [("superusuario", True), ("acoes_e_dat", True), ("acoes", False)],
)
def test_ligada_a_lista_traz_so_o_que_a_pessoa_ve(ligada, gente, mundo, url, tabela, persona, ve_tudo):
    resposta = cliente(getattr(gente, persona)).get(url, {"page_size": 100})
    assert ids(resposta) == mundo.ids(getattr(mundo, tabela), TODOS if ve_tudo else CORRENTE)


@pytest.mark.parametrize(("url", "tabela"), TELAS)
@pytest.mark.parametrize("persona", ["superusuario", "acoes_e_dat", "acoes"])
def test_fechada_ninguem_ve_o_historico_nem_o_superusuario_nem_o_dat(fechada, gente, mundo, url, tabela, persona):
    """Chave desligada: o superusuário e quem tem a capacidade do DAT recebem o que o usuário comum recebe."""
    resposta = cliente(getattr(gente, persona)).get(url, {"page_size": 100})
    assert ids(resposta) == mundo.ids(getattr(mundo, tabela), CORRENTE)


@pytest.mark.parametrize(("url", "tabela"), TELAS)
@pytest.mark.parametrize("persona", ["superusuario", "acoes_e_dat", "acoes"])
def test_fechada_o_detalhe_de_historico_e_o_de_um_id_que_nao_existe(fechada, gente, mundo, url, tabela, persona):
    c = cliente(getattr(gente, persona))
    linhas = getattr(mundo, tabela)
    inexistente = max(linha.pk for linha in linhas.values()) + 1000
    esperado = c.get(f"{url}{inexistente}/")
    assert esperado.status_code == 404
    for ano in HISTORICO_EM_FEVEREIRO:
        mesma_resposta(c.get(f"{url}{linhas[ano].pk}/"), esperado)
    for ano in CORRENTE_EM_FEVEREIRO:
        assert c.get(f"{url}{linhas[ano].pk}/").status_code == 200


@pytest.mark.parametrize(("url", "tabela"), TELAS)
def test_ligada_o_detalhe_de_historico_para_quem_nao_o_ve_e_o_de_um_id_que_nao_existe(
    ligada, gente, mundo, url, tabela
):
    c = cliente(gente.acoes)
    linhas = getattr(mundo, tabela)
    inexistente = max(linha.pk for linha in linhas.values()) + 1000
    c.get(f"{url}{inexistente}/")  # aquece os caches (permissões, `Config`): a comparação tem de ser justa
    with CaptureQueriesContext(connection) as contexto_inexistente:
        esperado = c.get(f"{url}{inexistente}/")
    assert esperado.status_code == 404
    for ano in HISTORICO_EM_FEVEREIRO:
        with CaptureQueriesContext(connection) as contexto:
            resposta = c.get(f"{url}{linhas[ano].pk}/")
        mesma_resposta(resposta, esperado)
        assert len(contexto.captured_queries) == len(contexto_inexistente.captured_queries)


@pytest.mark.parametrize(("url", "tabela"), TELAS)
@pytest.mark.parametrize("persona", ["superusuario", "acoes_e_dat"])
def test_ligada_quem_e_do_historico_abre_todos_os_anos_no_detalhe(ligada, gente, mundo, url, tabela, persona):
    c = cliente(getattr(gente, persona))
    for ano, linha in getattr(mundo, tabela).items():
        assert c.get(f"{url}{linha.pk}/").status_code == 200, ano


def test_as_acoes_de_um_ciclo_de_historico_dao_o_404_do_id_que_nao_existe(fechada, gente, mundo):
    c = cliente(gente.superusuario)
    inexistente = max(ciclo.pk for ciclo in mundo.ciclos.values()) + 1000
    esperado = c.get(f"{URL_CICLOS}{inexistente}/acoes/")
    assert esperado.status_code == 404
    for ano in HISTORICO_EM_FEVEREIRO:
        mesma_resposta(c.get(f"{URL_CICLOS}{mundo.ciclos[ano].pk}/acoes/"), esperado)
    assert c.get(f"{URL_CICLOS}{mundo.ciclos[2027].pk}/acoes/").status_code == 200


@pytest.mark.parametrize("filtro", ["ordem", "estado"])
def test_os_filtros_livres_nao_alcancam_o_historico(fechada, gente, mundo, filtro):
    """Ampliar a busca não devolve o que o recorte esconde (o filtro de ano é um AND)."""
    valores = {"ordem": 901, "estado": "EM_ANDAMENTO"}
    resposta = cliente(gente.superusuario).get(URL_ACOES, {filtro: valores[filtro], "page_size": 100})
    assert ids(resposta) == mundo.ids(mundo.acoes, CORRENTE)


def _filtrar_por_ciclo(c, ciclo_id: int):
    """`GET /api/acoes-instancia/?ciclo=<id>` com a resposta e o número de consultas."""
    with CaptureQueriesContext(connection) as contexto:
        resposta = c.get(URL_ACOES, {"ciclo": ciclo_id, "page_size": 100})
    return resposta, len(contexto.captured_queries)


@pytest.mark.parametrize(
    ("estado", "persona"),
    [
        ("fechada", "superusuario"),
        ("fechada", "acoes_e_dat"),
        ("fechada", "acoes"),
        ("ligada", "acoes"),
    ],
)
def test_o_filtro_de_ciclo_de_historico_e_o_de_um_ciclo_que_nao_existe(request, gente, mundo, estado, persona):
    """Achado A1 do #2507: o filtro `?ciclo=` validava o id contra TODOS os ciclos, e o id de histórico dava 200 vazio enquanto o id
    que não existe dava 400: dizia se um ciclo escondido existe. Agora quem não vê o histórico leva a MESMA resposta (status,
    corpo, cabeçalhos e número de consultas) para os dois."""
    request.getfixturevalue(estado)
    c = cliente(getattr(gente, persona))
    inexistente = max(ciclo.pk for ciclo in mundo.ciclos.values()) + 1000
    _filtrar_por_ciclo(c, inexistente)  # aquece os caches (permissões, `Config`): a comparação tem de ser justa
    esperado, consultas = _filtrar_por_ciclo(c, inexistente)
    assert esperado.status_code == 400
    for ano in HISTORICO_EM_FEVEREIRO:
        resposta, consultas_do_historico = _filtrar_por_ciclo(c, mundo.ciclos[ano].pk)
        mesma_resposta(resposta, esperado)
        assert consultas_do_historico == consultas, ano
    for ano in CORRENTE_EM_FEVEREIRO:
        assert ids(_filtrar_por_ciclo(c, mundo.ciclos[ano].pk)[0]) == {mundo.acoes[ano].pk}, ano


@pytest.mark.parametrize("persona", ["superusuario", "acoes_e_dat"])
def test_ligada_quem_e_do_historico_filtra_por_ciclo_de_qualquer_ano(ligada, gente, mundo, persona):
    c = cliente(getattr(gente, persona))
    for ano in ANOS_DO_CICLO:
        assert ids(_filtrar_por_ciclo(c, mundo.ciclos[ano].pk)[0]) == {mundo.acoes[ano].pk}, ano


@pytest.mark.parametrize("url", [URL_CICLOS, URL_ACOES])
def test_a_busca_e_a_ordem_nao_alcancam_o_historico(fechada, gente, mundo, url):
    c = cliente(gente.superusuario)
    resposta = c.get(url, {"search": mundo.projeto.nome, "ordering": "-ano" if url == URL_CICLOS else "ordem"})
    assert resposta.status_code == 200
    por_ano = mundo.ciclos if url == URL_CICLOS else mundo.acoes
    assert ids(resposta) == mundo.ids(por_ano, CORRENTE)


# ---------------------------------------------------------------------------------------------------------------
# Desligado e carência: nenhuma mudança
# ---------------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize("estado", ["mestre_desligado", "campo_ativo_desligado"])
@pytest.mark.parametrize(("url", "tabela"), TELAS)
def test_desligado_todo_mundo_ve_todos_os_anos(settings, gente, mundo, estado, url, tabela):
    if estado == "campo_ativo_desligado":
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=False)
    resposta = cliente(gente.acoes).get(url, {"page_size": 100})
    assert ids(resposta) == mundo.ids(getattr(mundo, tabela), TODOS)


@pytest.mark.parametrize(("url", "tabela"), TELAS)
def test_na_carencia_o_ano_anterior_ainda_vale_e_so_ele(ligada, gente, mundo, url, tabela):
    with hoje(2027, 1, 15):
        resposta = cliente(gente.acoes).get(url, {"page_size": 100})
    assert ids(resposta) == mundo.ids(getattr(mundo, tabela), set(CORRENTE_EM_JANEIRO))


def test_a_virada_do_corte_acontece_a_meia_noite_de_fortaleza(ligada, gente, mundo):
    c = cliente(gente.acoes)
    with hoje(2027, 1, 31, 23, 59):
        assert mundo.ciclos[2026].pk in ids(c.get(URL_CICLOS, {"page_size": 100}))
    with hoje(2027, 2, 1, 0, 0):
        assert mundo.ciclos[2026].pk not in ids(c.get(URL_CICLOS, {"page_size": 100}))


# ---------------------------------------------------------------------------------------------------------------
# Escrita sobre a ação: âncora e conclusão
# ---------------------------------------------------------------------------------------------------------------

ANCORA = {"data_ancora": "2027-03-01", "observacao": "x"}
CONCLUSAO = {"data_realizacao": "2027-03-01", "observacao": "feito"}


@pytest.mark.parametrize(("rota", "corpo"), [("registrar-ancora", ANCORA), ("concluir", CONCLUSAO)])
@pytest.mark.parametrize("estado", ["ligada", "fechada"])
def test_a_escrita_no_id_de_historico_da_o_404_do_id_que_nao_existe_e_nada_e_gravado(
    request, gente, mundo, rota, corpo, estado
):
    request.getfixturevalue(estado)
    c = cliente(gente.acoes)
    inexistente = max(a.pk for a in mundo.acoes.values()) + 1000
    esperado = c.post(f"{URL_ACOES}{inexistente}/{rota}/", corpo, format="json")
    assert esperado.status_code == 404
    for ano in HISTORICO_EM_FEVEREIRO:
        resposta = c.post(f"{URL_ACOES}{mundo.acoes[ano].pk}/{rota}/", corpo, format="json")
        mesma_resposta(resposta, esperado)
        mundo.acoes[ano].refresh_from_db()
        assert mundo.acoes[ano].estado == "EM_ANDAMENTO" and mundo.acoes[ano].data_ancora is None
    assert not AuditLog.objects.filter(model_name="AcaoInstancia").exists()


@pytest.mark.parametrize(("rota", "corpo"), [("registrar-ancora", ANCORA), ("concluir", CONCLUSAO)])
def test_ligada_quem_e_do_historico_escreve_na_acao_de_historico(ligada, gente, mundo, rota, corpo):
    for persona, ano in (("superusuario", 2025), ("acoes_e_dat", 2026)):
        resposta = cliente(getattr(gente, persona)).post(
            f"{URL_ACOES}{mundo.acoes[ano].pk}/{rota}/", corpo, format="json"
        )
        assert resposta.status_code == 200, resposta.content


@pytest.mark.parametrize(("rota", "corpo"), [("registrar-ancora", ANCORA), ("concluir", CONCLUSAO)])
@pytest.mark.parametrize("estado", ["ligada", "fechada"])
def test_a_escrita_na_acao_do_corrente_segue_funcionando(request, gente, mundo, rota, corpo, estado):
    request.getfixturevalue(estado)
    for ano in CORRENTE_EM_FEVEREIRO:
        resposta = cliente(gente.acoes).post(f"{URL_ACOES}{mundo.acoes[ano].pk}/{rota}/", corpo, format="json")
        assert resposta.status_code == 200, resposta.content


def _viewset(classe, usuario, metodo: str):
    view = classe()
    view.request = SimpleNamespace(user=usuario, method=metodo, query_params={})
    view.action = "list"
    view.format_kwarg = None
    return view


def test_as_acoes_sobre_a_acao_que_virou_historico_dentro_da_requisicao_dao_404(ligada, gente, mundo):
    """O `get_object` achou a ação quando ela era do corrente e o corte passou antes da gravação (o ano do ciclo da linha lida é
    o de 2026): a âncora e a conclusão dão o mesmo 404 e nada é gravado."""
    from apps.core.views import AcaoInstanciaViewSet

    acao = AcaoInstancia.objects.select_related("ciclo").get(pk=mundo.acoes[2026].pk)
    view = _viewset(AcaoInstanciaViewSet, gente.acoes, "POST")
    view.get_object = lambda: acao
    requisicao = SimpleNamespace(user=gente.acoes, data=ANCORA)
    with pytest.raises(Http404):
        view.registrar_ancora(requisicao, pk=acao.pk)
    requisicao = SimpleNamespace(user=gente.acoes, data=CONCLUSAO)
    with pytest.raises(Http404):
        view.concluir(requisicao, pk=acao.pk)
    acao.refresh_from_db()
    assert acao.estado == "EM_ANDAMENTO"
    assert not AuditLog.objects.filter(model_name="AcaoInstancia").exists()


# ---------------------------------------------------------------------------------------------------------------
# Escrita sobre o ciclo: criar, mover o ano, editar, excluir
# ---------------------------------------------------------------------------------------------------------------


def _corpo_do_ciclo(mundo: MundoDasAcoes, ano: int, semestre: str = "2S") -> dict[str, object]:
    return {"projeto_id": mundo.projeto.pk, "municipio_id": mundo.municipio.pk, "semestre": semestre, "ano": ano}


@pytest.mark.parametrize("estado", ["ligada", "fechada"])
def test_criar_ciclo_de_historico_e_recusado_a_quem_nao_e_do_historico_e_nada_e_gravado(request, gente, mundo, estado):
    request.getfixturevalue(estado)
    antes = CicloAcoes.objects.count()
    resposta = cliente(gente.acoes).post(URL_CICLOS, _corpo_do_ciclo(mundo, 2026), format="json")
    assert resposta.status_code == 400
    assert resposta.json()["code"] == CODIGO_HISTORICO_FECHADO
    assert resposta.json()["errors"] == {"ano": ["O histórico está fechado."]}
    assert CicloAcoes.objects.count() == antes
    assert not AuditLog.objects.filter(action="CICLO_ACOES_CREATE").exists()


def test_criar_ciclo_de_historico_da_a_mesma_resposta_exista_ou_nao_a_chave_natural(fechada, gente, mundo):
    """O ciclo (projeto, município, semestre, 2026) já existe (a chave natural é única); o (…, 2S, 2026) não. As duas respostas
    são iguais: o validador do campo do ano roda antes do de unicidade, e a diferença não diria que a linha de histórico existe.
    """
    c = cliente(gente.acoes)
    existe = c.post(URL_CICLOS, _corpo_do_ciclo(mundo, 2026, "1S"), format="json")
    nao_existe = c.post(URL_CICLOS, _corpo_do_ciclo(mundo, 2026, "2S"), format="json")
    assert existe.status_code == nao_existe.status_code == 400
    assert existe.content == nao_existe.content


@pytest.mark.parametrize("ano", CORRENTE_EM_FEVEREIRO)
@pytest.mark.parametrize("estado", ["ligada", "fechada"])
def test_criar_ciclo_do_corrente_segue_funcionando(request, gente, mundo, estado, ano):
    request.getfixturevalue(estado)
    resposta = cliente(gente.acoes).post(URL_CICLOS, _corpo_do_ciclo(mundo, ano), format="json")
    assert resposta.status_code == 201, resposta.content


@pytest.mark.parametrize("persona", ["superusuario", "acoes_e_dat"])
def test_ligada_quem_e_do_historico_cria_ciclo_de_historico(ligada, gente, mundo, persona):
    resposta = cliente(getattr(gente, persona)).post(URL_CICLOS, _corpo_do_ciclo(mundo, 2025), format="json")
    assert resposta.status_code == 201, resposta.content


@pytest.mark.parametrize("persona", ["superusuario", "acoes_e_dat"])
def test_fechada_nem_o_superusuario_nem_o_dat_criam_ciclo_de_historico(fechada, gente, mundo, persona):
    resposta = cliente(getattr(gente, persona)).post(URL_CICLOS, _corpo_do_ciclo(mundo, 2025), format="json")
    assert resposta.status_code == 400 and resposta.json()["code"] == CODIGO_HISTORICO_FECHADO


@pytest.mark.parametrize("estado", ["ligada", "fechada"])
def test_levar_o_ano_do_ciclo_para_o_historico_e_recusado(request, gente, mundo, estado):
    request.getfixturevalue(estado)
    resposta = cliente(gente.acoes).patch(f"{URL_CICLOS}{mundo.ciclos[2027].pk}/", {"ano": 2026}, format="json")
    assert resposta.status_code == 400 and resposta.json()["code"] == CODIGO_HISTORICO_FECHADO
    mundo.ciclos[2027].refresh_from_db()
    assert mundo.ciclos[2027].ano == 2027


@pytest.mark.parametrize("metodo", ["patch", "delete"])
@pytest.mark.parametrize("estado", ["ligada", "fechada"])
def test_editar_e_excluir_o_ciclo_de_historico_da_o_404_do_id_que_nao_existe(request, gente, mundo, metodo, estado):
    request.getfixturevalue(estado)
    c = cliente(gente.acoes)
    corpo = {"semestre": "2S"} if metodo == "patch" else None
    inexistente = max(ciclo.pk for ciclo in mundo.ciclos.values()) + 1000
    esperado = getattr(c, metodo)(f"{URL_CICLOS}{inexistente}/", corpo, format="json")
    assert esperado.status_code == 404
    for ano in HISTORICO_EM_FEVEREIRO:
        resposta = getattr(c, metodo)(f"{URL_CICLOS}{mundo.ciclos[ano].pk}/", corpo, format="json")
        mesma_resposta(resposta, esperado)
        assert CicloAcoes.objects.filter(pk=mundo.ciclos[ano].pk, semestre="1S").exists()


def test_ligada_quem_e_do_historico_edita_e_exclui_o_ciclo_de_historico(ligada, gente, mundo):
    c = cliente(gente.superusuario)
    assert c.patch(f"{URL_CICLOS}{mundo.ciclos[2025].pk}/", {"semestre": "2S"}, format="json").status_code == 200
    assert c.delete(f"{URL_CICLOS}{mundo.ciclos[2026].pk}/").status_code == 204


def _avisos_do_ciclo(mundo, gente, ano: int):
    """As notificações (do mundo) que a coordenadora `gente.acoes` recebeu pela ação do ciclo de `ano`."""
    return NotificacaoInterna.objects.filter(destinatario=gente.acoes, titulo=f"Aviso {ano}")


def test_ligada_apagar_o_ciclo_de_historico_apaga_os_avisos_dele_e_a_caixa_nao_cresce(ligada, gente, mundo):
    """Achado A5 do #2507: `NotificacaoInterna.acao_instancia` é `SET_NULL` e a notificação sem ação nunca some da caixa. Apagar o
    ciclo de histórico devolvia os avisos dele à caixa de quem não vê o histórico, sem ação e com o texto (município e projeto de um
    ciclo que a pessoa já não abre). Agora os avisos do ciclo de histórico saem junto com ele; os dos outros ciclos ficam.
    """
    caixa_antes = ids(cliente(gente.acoes).get(URL_NOTIFICACOES, {"page_size": 100}))
    assert cliente(gente.acoes_e_dat).delete(f"{URL_CICLOS}{mundo.ciclos[2025].pk}/").status_code == 204
    assert not CicloAcoes.objects.filter(pk=mundo.ciclos[2025].pk).exists()
    assert not _avisos_do_ciclo(mundo, gente, 2025).exists()
    for ano in (2026, 2027, 2028):
        assert _avisos_do_ciclo(mundo, gente, ano).exists(), ano
    assert ids(cliente(gente.acoes).get(URL_NOTIFICACOES, {"page_size": 100})) == caixa_antes


def test_ligada_apagar_o_ciclo_do_corrente_segue_como_antes_e_o_aviso_fica_sem_acao(ligada, gente, mundo):
    """O ciclo do corrente não é de histórico: o aviso dele segue `SET_NULL` (o comportamento de sempre)."""
    assert cliente(gente.superusuario).delete(f"{URL_CICLOS}{mundo.ciclos[2027].pk}/").status_code == 204
    aviso = _avisos_do_ciclo(mundo, gente, 2027).get()
    assert aviso.acao_instancia_id is None


def test_fechada_apagar_o_ciclo_de_historico_da_404_e_nao_apaga_nada(fechada, gente, mundo):
    antes = NotificacaoInterna.objects.count()
    for persona in ("superusuario", "acoes_e_dat"):
        assert cliente(getattr(gente, persona)).delete(f"{URL_CICLOS}{mundo.ciclos[2025].pk}/").status_code == 404
    assert CicloAcoes.objects.filter(pk=mundo.ciclos[2025].pk).exists()
    assert NotificacaoInterna.objects.count() == antes


@pytest.mark.parametrize("estado", ["mestre_desligado", "campo_ativo_desligado"])
def test_desligado_apagar_o_ciclo_segue_como_antes_e_o_aviso_fica_sem_acao(settings, gente, mundo, estado):
    if estado == "campo_ativo_desligado":
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=False)
    assert cliente(gente.superusuario).delete(f"{URL_CICLOS}{mundo.ciclos[2025].pk}/").status_code == 204
    assert _avisos_do_ciclo(mundo, gente, 2025).get().acao_instancia_id is None


def test_o_corte_que_passa_entre_a_leitura_e_a_gravacao_da_o_404_no_ciclo(ligada, gente, mundo):
    """`perform_update` e `perform_destroy` sobre o ciclo lido quando ainda era do corrente: o mesmo 404, nada é gravado."""
    from apps.core.views import CicloAcoesViewSet

    ciclo = mundo.ciclos[2026]
    view = _viewset(CicloAcoesViewSet, gente.acoes, "DELETE")
    with pytest.raises(Http404):
        view.perform_destroy(ciclo)
    assert CicloAcoes.objects.filter(pk=ciclo.pk).exists()
    gravou = []
    serializer = SimpleNamespace(instance=ciclo, validated_data={}, save=lambda **_k: gravou.append(1))
    with pytest.raises(Http404):
        view.perform_update(serializer)
    assert not gravou


def test_o_serializer_do_ciclo_da_maquina_declarada_nao_recusa(ligada, gente, mundo):
    """A máquina (uma tarefa, um comando) se declara (`context={"maquina": True}`) e não é recusada. Sem `request` e sem a marca vale o
    usuário nulo, que é recusado (ajustes B: `test_virada_b_maquina_explicita.py`)."""
    from apps.core.serializers import CicloAcoesSerializer

    serializer = CicloAcoesSerializer(data=_corpo_do_ciclo(mundo, 2025), context={"maquina": True})
    assert serializer.is_valid(), serializer.errors


def test_o_get_queryset_de_cada_viewset_esconde_o_historico_de_quem_nao_o_ve(ligada, gente, mundo):
    from django.db import transaction

    from apps.core.views import AcaoInstanciaViewSet, CicloAcoesViewSet

    with transaction.atomic():
        ciclos = {c.pk for c in _viewset(CicloAcoesViewSet, gente.acoes, "GET").get_queryset()}
        acoes = {a.pk for a in _viewset(AcaoInstanciaViewSet, gente.acoes, "GET").get_queryset()}
    assert ciclos == mundo.ids(mundo.ciclos, CORRENTE)
    assert acoes == mundo.ids(mundo.acoes, CORRENTE)
