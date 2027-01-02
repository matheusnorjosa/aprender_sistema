"""
Virada de ano, PR 5b de 7: a caixa de notificações internas (`/api/notificacoes-internas/`) não mostra as notificações das ações
de um ciclo de HISTÓRICO a quem não é do histórico: lista, detalhe, contador de não lidas e "marcar todas como lidas".

A notificação é da própria pessoa (`destinatario`), mas o título e a mensagem dela falam da ação e do município de um ciclo de 2026:
o texto é dado do histórico. A notificação sem ação (as de funções, por exemplo) não tem ano e nunca some. Decisão de 18/12/2026
(pergunta 10) dizia "fora do mecanismo"; o briefing do PR 5b pediu esconder. Se Matheus mantiver a decisão antiga, sai o filtro de
`NotificacaoInternaViewSet.get_queryset` (e a limpeza dos avisos ao apagar o ciclo de histórico, do achado A5 do #2507).

Hoje, nos testes, é 15/02/2027 (corte padrão 01/02): 2025 e 2026 são histórico.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false

from __future__ import annotations

from django.core.cache import cache

import pytest

from apps.core.models import NotificacaoInterna
from apps.core.tests.virada_5b_apoio import (
    CORRENTE_EM_FEVEREIRO,
    CORRENTE_EM_JANEIRO,
    HISTORICO_EM_FEVEREIRO,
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


@pytest.fixture
def mundo(gente) -> MundoDasAcoes:
    """Um ciclo, uma ação e uma notificação por ano, para `gente.acoes`."""
    return MundoDasAcoes(gente.superusuario, gente.acoes)


@pytest.fixture
def de_outros(gente, mundo) -> dict[str, dict[int, NotificacaoInterna]]:
    """As mesmas notificações, uma por ano, para o superusuário e para quem tem a capacidade do DAT."""
    return {
        nome: {
            ano: NotificacaoInterna.objects.create(
                destinatario=getattr(gente, nome),
                acao_instancia=acao,
                titulo=f"Aviso {ano}",
                mensagem="Mensagem",
                tipo="LEMBRETE",
                nivel="RESPONSAVEL",
                fase_disparo="D0",
            )
            for ano, acao in mundo.acoes.items()
        }
        for nome in ("superusuario", "acoes_e_dat")
    }


def _lista(usuario) -> set[int]:
    return ids(cliente(usuario).get(URL_NOTIFICACOES, {"page_size": 100}))


def _ids_de(notificacoes: dict[int, NotificacaoInterna], anos) -> set[int]:
    return {notificacoes[a].pk for a in anos}


@pytest.mark.parametrize("persona", ["acoes", "superusuario", "acoes_e_dat"])
def test_ligada_a_caixa_traz_so_as_notificacoes_que_a_pessoa_pode_ver(ligada, gente, mundo, de_outros, persona):
    minhas = mundo.notificacoes if persona == "acoes" else de_outros[persona]
    ve_tudo = persona != "acoes"
    esperado = _ids_de(minhas, mundo.acoes) if ve_tudo else _ids_de(minhas, CORRENTE_EM_FEVEREIRO)
    assert _lista(getattr(gente, persona)) == esperado


@pytest.mark.parametrize("persona", ["acoes", "superusuario", "acoes_e_dat"])
def test_fechada_ninguem_ve_as_notificacoes_de_historico_nem_o_superusuario_nem_o_dat(
    fechada, gente, mundo, de_outros, persona
):
    minhas = mundo.notificacoes if persona == "acoes" else de_outros[persona]
    assert _lista(getattr(gente, persona)) == _ids_de(minhas, CORRENTE_EM_FEVEREIRO)


@pytest.mark.parametrize("estado", ["ligada", "fechada"])
def test_o_detalhe_e_o_marcar_lida_de_historico_dao_o_404_de_um_id_que_nao_existe(request, gente, mundo, estado):
    request.getfixturevalue(estado)
    c = cliente(gente.acoes)
    inexistente = max(n.pk for n in NotificacaoInterna.objects.all()) + 1000
    esperado_get = c.get(f"{URL_NOTIFICACOES}{inexistente}/")
    esperado_post = c.post(f"{URL_NOTIFICACOES}{inexistente}/marcar-lida/")
    assert esperado_get.status_code == esperado_post.status_code == 404
    for ano in HISTORICO_EM_FEVEREIRO:
        notificacao = mundo.notificacoes[ano]
        mesma_resposta(c.get(f"{URL_NOTIFICACOES}{notificacao.pk}/"), esperado_get)
        mesma_resposta(c.post(f"{URL_NOTIFICACOES}{notificacao.pk}/marcar-lida/"), esperado_post)
        notificacao.refresh_from_db()
        assert notificacao.lida is False
    for ano in CORRENTE_EM_FEVEREIRO:
        assert c.get(f"{URL_NOTIFICACOES}{mundo.notificacoes[ano].pk}/").status_code == 200


def test_ligada_o_superusuario_abre_a_notificacao_de_historico_dele(ligada, gente, mundo, de_outros):
    notificacao = de_outros["superusuario"][2025]
    assert cliente(gente.superusuario).get(f"{URL_NOTIFICACOES}{notificacao.pk}/").status_code == 200


@pytest.mark.parametrize("estado", ["ligada", "fechada"])
def test_o_contador_de_nao_lidas_sai_do_mesmo_recorte_da_lista(request, gente, mundo, estado):
    request.getfixturevalue(estado)
    resposta = cliente(gente.acoes).get(f"{URL_NOTIFICACOES}unread-count/")
    assert resposta.status_code == 200 and resposta.json() == {"count": len(CORRENTE_EM_FEVEREIRO)}


def test_ligada_o_contador_de_quem_e_do_historico_conta_todas(ligada, gente, mundo, de_outros):
    resposta = cliente(gente.superusuario).get(f"{URL_NOTIFICACOES}unread-count/")
    assert resposta.json() == {"count": len(mundo.acoes)}


@pytest.mark.parametrize("estado", ["ligada", "fechada"])
def test_marcar_todas_como_lidas_nao_toca_as_de_historico(request, gente, mundo, de_outros, estado):
    request.getfixturevalue(estado)
    resposta = cliente(gente.acoes).post(f"{URL_NOTIFICACOES}marcar-todas-lidas/")
    assert resposta.status_code == 200 and resposta.json() == {"updated": len(CORRENTE_EM_FEVEREIRO)}
    for ano, notificacao in mundo.notificacoes.items():
        notificacao.refresh_from_db()
        assert notificacao.lida is (ano in CORRENTE_EM_FEVEREIRO), ano
    # as dos outros destinatários não são tocadas
    assert not NotificacaoInterna.objects.filter(destinatario=gente.superusuario, lida=True).exists()


def test_ligada_marcar_todas_como_lidas_de_quem_e_do_historico_marca_todas(ligada, gente, mundo, de_outros):
    resposta = cliente(gente.superusuario).post(f"{URL_NOTIFICACOES}marcar-todas-lidas/")
    assert resposta.json() == {"updated": len(mundo.acoes)}


@pytest.mark.parametrize("estado", ["ligada", "fechada"])
def test_a_notificacao_sem_acao_nunca_some(request, gente, mundo, estado):
    request.getfixturevalue(estado)
    sem_acao = NotificacaoInterna.objects.create(
        destinatario=gente.acoes,
        acao_instancia=None,
        titulo="Aviso de função",
        mensagem="Mensagem",
        tipo="LEMBRETE",
        nivel="RESPONSAVEL",
        fase_disparo="F1",
    )
    assert sem_acao.pk in _lista(gente.acoes)


@pytest.mark.parametrize("estado", ["mestre_desligado", "campo_ativo_desligado"])
def test_desligado_a_caixa_traz_tudo(settings, gente, mundo, estado):
    if estado == "campo_ativo_desligado":
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=False)
    assert _lista(gente.acoes) == _ids_de(mundo.notificacoes, mundo.acoes)


def test_na_carencia_a_notificacao_do_ano_anterior_ainda_aparece(ligada, gente, mundo):
    with hoje(2027, 1, 15):
        assert _lista(gente.acoes) == _ids_de(mundo.notificacoes, CORRENTE_EM_JANEIRO)
