"""
Virada de ano, PR 2 de 7: os EVENTOS. As leituras de `Solicitacao` que as pessoas veem passam pelo filtro de ano, e o
evento de histórico não se escreve nem se acha por quem não é do histórico (só o superusuário e o DAT são; o Controle não).

Desenho: `docs/specs/backend/virada-de-ano.spec.md` (seção "Eventos") e a #2458. O que estes testes travam, sempre com o
interruptor LIGADO e a data simulada em 15/02/2027 (depois do corte padrão, 01/02), salvo quando dito:

- matriz de papéis (superusuário, DAT, Controle, gerente da Superintendência, gerente, apoio, coordenadora, formador,
  sem papel) x lista, detalhe, Meus Eventos, pré-agenda: com o interruptor desligado o evento de 2026 está no escopo do
  papel (o teste confere), e ligado só o superusuário e o DAT o veem (o Controle não);
- o evento de 2026 pendente NÃO é exceção (D1): some das Aprovações e do contador da Home;
- o detalhe do histórico dá 404 IGUAL ao de um id que não existe (a resposta inteira, não só o código);
- a escrita sobre o histórico: quem não o vê leva o 404 do `get_object` (nada é gravado); o DAT e o superusuário
  escrevem; criar ou editar para dentro do histórico é recusado;
- desligado, nada muda: a mesma consulta SQL, a mesma contagem de consultas;
- sem N+1: a contagem de consultas não cresce com o número de eventos.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportOptionalMemberAccess=false, reportArgumentType=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false

from __future__ import annotations

from typing import Any

from django.core.cache import cache
from django.db import connection
from django.db.models import Q
from django.http import Http404
from django.test.utils import CaptureQueriesContext
from rest_framework.request import Request
from rest_framework.test import APIRequestFactory

import pytest

from apps.core.exceptions import ValidationAPIError
from apps.core.models import AuditLog, Solicitacao
from apps.core.services.solicitacao_anteriores import eventos_anteriores
from apps.core.services.solicitacao_historico import exigir_data_gravavel, exigir_evento_gravavel
from apps.core.services.solicitacao_scope import scope_meus_eventos, scope_solicitacoes
from apps.core.tests.factories import (
    ProjetoFactory,
    SolicitacaoFactory,
    TipoEventoFactory,
    liberar_par,
)
from apps.core.tests.virada_apoio import em, gravar_config, hoje
from apps.core.tests.virada_eventos_apoio import (
    ATUAL,
    CRUZA_A_VIRADA,
    DEZEMBRO,
    HOJE,
    PERSONAS_DA_LISTA,
    PERSONAS_DE_MEUS_EVENTOS,
    QUEM_VE_O_HISTORICO,
    Cenario,
    cliente,
    corrente,
    desligar,
    historico,
    ids,
    inexistente,
    ligar,
    sem_resultado,
)
from apps.core.views_solicitacao import SolicitacaoViewSet

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def cenario() -> Cenario:
    return Cenario()


# ---------------------------------------------------------------------------------------------------------------
# Lista de solicitações (`scope_solicitacoes`, o `get_queryset`)
# ---------------------------------------------------------------------------------------------------------------


class TestListaDeSolicitacoes:
    @pytest.mark.parametrize("persona", PERSONAS_DA_LISTA)
    def test_ligado_so_o_corrente_e_desligado_igual_a_hoje(self, cenario, settings, persona):
        eventos = cenario.eventos(persona)
        api = cliente(cenario.personas[persona])
        with hoje(*HOJE):
            desligar(settings)
            antes = ids(api.get("/api/solicitacoes/"))
            ligar(settings)
            depois = ids(api.get("/api/solicitacoes/"))
        todos = {e.id for e in eventos.values()}
        assert todos <= antes, "o escopo do papel alcança todo o cenário, histórico incluído"
        if persona in QUEM_VE_O_HISTORICO:
            assert depois == antes
        else:
            assert depois == antes - historico(eventos)
            assert corrente(eventos) <= depois

    @pytest.mark.parametrize("persona", PERSONAS_DA_LISTA)
    def test_o_pendente_de_2026_nao_e_excecao(self, cenario, settings, persona):
        """D1: o pendente do ano anterior vira histórico com o resto, também nas Aprovações."""
        eventos = cenario.eventos(persona)
        if "dez_pendente" not in eventos:
            pytest.skip("a persona só enxerga o aprovado")
        api = cliente(cenario.personas[persona])
        ligar(settings)
        with hoje(*HOJE):
            pendentes = ids(api.get("/api/solicitacoes/?status=pendente"))
        assert (eventos["dez_pendente"].id in pendentes) == (persona in QUEM_VE_O_HISTORICO)
        assert eventos["atual_pendente"].id in pendentes

    @pytest.mark.parametrize("persona", ["controle", "apoio"])
    def test_publishable_nao_traz_o_historico(self, cenario, settings, persona):
        """`?publishable=true` (o que a pessoa pode publicar no Google) age sobre o escopo já filtrado por ano."""
        eventos = cenario.eventos(persona)
        api = cliente(cenario.personas[persona])
        with hoje(*HOJE):
            desligar(settings)
            antes = ids(api.get("/api/solicitacoes/?publishable=true"))
            ligar(settings)
            depois = ids(api.get("/api/solicitacoes/?publishable=true"))
        assert historico(eventos) <= antes
        assert depois == antes - historico(eventos)

    def test_a_pagina_de_aprovacoes_do_front_tambem_esconde(self, cenario, settings):
        """A tela de Aprovações pede `flow=SUPER,NAO_SUPER&status=pendente`."""
        eventos = cenario.eventos("gerente_superintendencia")
        api = cliente(cenario.personas["gerente_superintendencia"])
        ligar(settings)
        with hoje(*HOJE):
            pendentes = ids(api.get("/api/solicitacoes/?status=pendente&flow=SUPER,NAO_SUPER"))
        assert pendentes == {eventos["atual_pendente"].id}

    def test_a_busca_textual_nao_acha_o_historico(self, cenario, settings):
        """A busca age sobre o que o escopo já filtrou: o texto de um evento escondido não o revela."""
        eventos = cenario.eventos("gerente_superintendencia")
        Solicitacao.objects.filter(pk=eventos["dez_aprovado"].pk).update(observacoes="achaaqui oculto")
        Solicitacao.objects.filter(pk=eventos["atual_aprovado"].pk).update(observacoes="achaaqui visivel")
        api = cliente(cenario.personas["gerente_superintendencia"])
        ligar(settings)
        with hoje(*HOJE):
            achados = ids(api.get("/api/solicitacoes/?q=achaaqui"))
        assert achados == {eventos["atual_aprovado"].id}

    @pytest.mark.parametrize("persona", ["coordenadora", "sem_papel"])
    def test_minhas_solicitacoes_mine_true_tambem_filtra(self, cenario, settings, persona):
        """`?mine=true` não passa por `scope_solicitacoes`: o autor do evento de 2026 também deixa de vê-lo."""
        eventos = cenario.eventos(persona)
        api = cliente(cenario.personas[persona])
        with hoje(*HOJE):
            desligar(settings)
            antes = ids(api.get("/api/solicitacoes/?mine=true"))
            ligar(settings)
            depois = ids(api.get("/api/solicitacoes/?mine=true"))
        assert historico(eventos) <= antes
        assert depois == antes - historico(eventos)

    def test_a_data_real_do_negocio_4_de_janeiro(self, cenario, settings):
        """O corte de Matheus: o pendente de 2026 ainda aparece em 03/01/2027 e some em 04/01."""
        eventos = cenario.eventos("gerente_superintendencia")
        api = cliente(cenario.personas["gerente_superintendencia"])
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, corte="2027-01-04", historico_liberada=True)
        alvo = eventos["dez_pendente"].id
        with hoje(2027, 1, 3, 23, 59):
            assert alvo in ids(api.get("/api/solicitacoes/?status=pendente"))
        with hoje(2027, 1, 4, 0, 0):
            assert alvo not in ids(api.get("/api/solicitacoes/?status=pendente"))

    def test_na_carencia_o_ano_anterior_ainda_vale_para_todos(self, cenario, settings):
        eventos = cenario.eventos("coordenadora")
        api = cliente(cenario.personas["coordenadora"])
        ligar(settings)
        with hoje(2027, 1, 20):
            vistos = ids(api.get("/api/solicitacoes/"))
        assert {e.id for e in eventos.values()} <= vistos


# ---------------------------------------------------------------------------------------------------------------
# Detalhe: o histórico dá 404 IGUAL ao id que não existe
# ---------------------------------------------------------------------------------------------------------------


class TestDetalhe:
    @pytest.mark.parametrize("persona", [p for p in PERSONAS_DA_LISTA if p not in QUEM_VE_O_HISTORICO])
    @pytest.mark.parametrize("nome", ["dez_aprovado", "dez_pendente", "dez_reprovado", "nov_aprovado"])
    def test_404_identico_ao_do_id_inexistente(self, cenario, settings, persona, nome):
        eventos = cenario.eventos(persona)
        if nome not in eventos:
            pytest.skip("a persona só enxerga o aprovado")
        api = cliente(cenario.personas[persona])
        ligar(settings)
        with hoje(*HOJE):
            do_historico = api.get(f"/api/solicitacoes/{eventos[nome].id}/")
            que_nao_existe = api.get(f"/api/solicitacoes/{inexistente()}/")
            do_ano_corrente = api.get(f"/api/solicitacoes/{eventos['atual_aprovado'].id}/")
        assert do_historico.status_code == 404
        assert sem_resultado(do_historico) == sem_resultado(que_nao_existe)
        assert do_ano_corrente.status_code == 200

    @pytest.mark.parametrize("persona", QUEM_VE_O_HISTORICO)
    def test_o_dat_e_o_superusuario_veem_o_detalhe(self, cenario, settings, persona):
        eventos = cenario.eventos(persona)
        api = cliente(cenario.personas[persona])
        ligar(settings)
        with hoje(*HOJE):
            for nome in ("dez_aprovado", "dez_pendente", "nov_aprovado"):
                assert api.get(f"/api/solicitacoes/{eventos[nome].id}/").status_code == 200

    def test_o_evento_que_cruza_a_virada_continua_visivel(self, cenario, settings):
        eventos = cenario.eventos("coordenadora")
        api = cliente(cenario.personas["coordenadora"])
        ligar(settings)
        with hoje(*HOJE):
            assert api.get(f"/api/solicitacoes/{eventos['cruza_a_virada'].id}/").status_code == 200


# ---------------------------------------------------------------------------------------------------------------
# Meus Eventos e pré-agenda
# ---------------------------------------------------------------------------------------------------------------


class TestMeusEventos:
    @pytest.mark.parametrize("persona", PERSONAS_DE_MEUS_EVENTOS)
    def test_ligado_so_o_corrente_e_desligado_igual_a_hoje(self, cenario, settings, persona):
        eventos = cenario.eventos(persona, "meus")
        api = cliente(cenario.personas[persona])
        with hoje(*HOJE):
            desligar(settings)
            antes = ids(api.get("/api/me/events/"))
            ligar(settings)
            depois = ids(api.get("/api/me/events/"))
        assert {e.id for e in eventos.values()} <= antes, "o escopo do papel alcança o cenário inteiro"
        if persona in QUEM_VE_O_HISTORICO:
            assert depois == antes
        else:
            assert depois == antes - historico(eventos)

    def test_a_busca_em_observacoes_nao_acha_o_historico_proprio(self, cenario, settings):
        eventos = cenario.eventos("coordenadora", "meus")
        Solicitacao.objects.filter(pk=eventos["dez_aprovado"].pk).update(observacoes="buscaoculta")
        api = cliente(cenario.personas["coordenadora"])
        with hoje(*HOJE):
            desligar(settings)
            assert eventos["dez_aprovado"].id in ids(api.get("/api/me/events/?q=buscaoculta"))
            ligar(settings)
            assert ids(api.get("/api/me/events/?q=buscaoculta")) == set()


class TestPreAgenda:
    @pytest.mark.parametrize("persona", ["superusuario", "dat", "controle"])
    def test_ligado_so_o_corrente_e_desligado_igual_a_hoje(self, cenario, settings, persona):
        eventos = cenario.eventos(persona)
        aprovados = {e.id for e in eventos.values() if e.status == "aprovado"}
        api = cliente(cenario.personas[persona])
        with hoje(*HOJE):
            desligar(settings)
            antes = ids(api.get("/api/pre-agenda/"))
            ligar(settings)
            depois = ids(api.get("/api/pre-agenda/"))
        assert aprovados <= antes
        if persona in QUEM_VE_O_HISTORICO:
            assert depois == antes
        else:
            assert depois == antes - historico(eventos)


# ---------------------------------------------------------------------------------------------------------------
# Contadores da Home: o número tem que bater com a lista, senão revela que o histórico existe
# ---------------------------------------------------------------------------------------------------------------


def _home(api) -> dict[str, Any]:
    resposta = api.get("/api/stats/home/")
    assert resposta.status_code == 200
    return resposta.data


class TestContadoresDaHome:
    def test_aprovacoes_pendentes_batem_com_a_lista_de_aprovacoes(self, cenario, settings):
        eventos = cenario.eventos("gerente_superintendencia")
        api = cliente(cenario.personas["gerente_superintendencia"])
        with hoje(*HOJE):
            desligar(settings)
            antes = _home(api)["pending_approvals"]
            ligar(settings)
            contador = _home(api)["pending_approvals"]
            lista = ids(api.get("/api/solicitacoes/?status=pendente&flow=SUPER,NAO_SUPER"))
        assert antes == 2, "hoje o contador conta o pendente de 2026"
        assert contador == len(lista) == 1
        assert lista == {eventos["atual_pendente"].id}

    def test_o_dat_continua_contando_o_pendente_de_2026(self, cenario, settings):
        cenario.eventos("dat")
        api = cliente(cenario.personas["dat"])
        ligar(settings)
        with hoje(*HOJE):
            assert _home(api)["pending_approvals"] == 2

    def test_o_controle_conta_so_o_corrente_e_bate_com_a_lista(self, cenario, settings):
        """O pendente de 2026 não entra no contador do Controle nem na lista dele: o número nunca revela o histórico."""
        eventos = cenario.eventos("controle")
        api = cliente(cenario.personas["controle"])
        ligar(settings)
        with hoje(*HOJE):
            contador = _home(api)["pending_approvals"]
            lista = ids(api.get("/api/solicitacoes/?status=pendente&flow=SUPER,NAO_SUPER"))
        assert contador == len(lista) == 1
        assert lista == {eventos["atual_pendente"].id}

    @pytest.mark.parametrize("persona", ["coordenadora", "sem_papel"])
    def test_minhas_solicitacoes_batem_com_o_mine_true(self, cenario, settings, persona):
        if persona == "sem_papel":
            pytest.skip("sem papel não cria: o contador vem nulo")
        eventos = cenario.eventos(persona)
        api = cliente(cenario.personas[persona])
        with hoje(*HOJE):
            desligar(settings)
            antes = _home(api)["my_requests"]
            ligar(settings)
            contador = _home(api)["my_requests"]
            lista = ids(api.get("/api/solicitacoes/?mine=true"))
        assert antes == len(eventos)
        assert contador == len(lista) == len(eventos) - len(historico(eventos))

    def test_eventos_futuros_seguem_a_regra_do_ano_vigente(self, cenario, settings):
        cenario.eventos("dat")
        api = cliente(cenario.personas["dat"])
        ligar(settings)
        with hoje(*HOJE):
            assert _home(api)["upcoming_events"] is not None


# ---------------------------------------------------------------------------------------------------------------
# "Carregar de um evento anterior" e a regra do choque
# ---------------------------------------------------------------------------------------------------------------


class TestEventosAnteriores:
    def test_so_oferece_o_que_a_pessoa_ve(self, cenario, settings):
        projeto = cenario.projeto_a
        municipio = cenario.municipio
        liberar_par(municipio, projeto)
        eventos = cenario.eventos("coordenadora")
        recente = cenario.evento(cenario.autor, (em(2027, 1, 20, 9), em(2027, 1, 20, 11)), "aprovado", projeto)
        api = cliente(cenario.personas["coordenadora"])
        url = f"/api/solicitacoes/eventos-anteriores/?municipio_id={municipio.id}&projeto_id={projeto.id}"
        with hoje(*HOJE):
            desligar(settings)
            antes = {e["id"] for e in api.get(url).data["eventos"]}
            ligar(settings)
            depois = {e["id"] for e in api.get(url).data["eventos"]}
        assert {eventos["dez_aprovado"].id, eventos["nov_aprovado"].id, recente.id} <= antes
        assert depois == antes - historico(eventos)


# ---------------------------------------------------------------------------------------------------------------
# Escrita sobre o histórico
# ---------------------------------------------------------------------------------------------------------------

# nome da ação: (método, sufixo da URL, corpo, evento do cenário em que a ação se aplica)
ACOES: dict[str, tuple[str, str, dict[str, Any] | None, str]] = {
    "approve": ("patch", "approve/", {}, "dez_pendente"),
    "reject": ("patch", "reject/", {"justificativa": "Motivo de teste"}, "dez_pendente"),
    "excluir": ("delete", "", None, "dez_pendente"),
    "editar": ("patch", "", {"observacoes": "mexido"}, "dez_aprovado"),
    "publish": ("post", "publish/", {}, "dez_aprovado"),
    "resync": ("post", "resync-gcal/", {}, "dez_aprovado"),
    "cancel_gcal": ("post", "cancel-gcal/", {}, "dez_aprovado"),
    "cancelar_na_agenda": ("post", "cancelar-na-agenda/", {}, "dez_aprovado"),
    "preview": ("post", "preview-gcal/", {}, "dez_aprovado"),
    "reenviar": ("post", "reenviar/", {}, "dez_reprovado"),
}
# quem tem permissão para a ação (passa a porta) E o evento no escopo: a recusa que se prova é a do ANO
QUEM_FAZ = {
    "approve": ("gerente_superintendencia", "controle"),
    "reject": ("gerente_superintendencia", "controle"),
    "excluir": ("coordenadora", "controle"),
    "editar": ("coordenadora", "gerente"),
    "publish": ("controle", "apoio"),
    "resync": ("controle", "apoio"),
    "cancel_gcal": ("controle", "apoio"),
    "cancelar_na_agenda": ("controle", "apoio"),
    "preview": ("controle", "apoio"),
    "reenviar": ("coordenadora",),
}
CASOS_DE_ESCRITA = [(persona, acao) for acao, quem in QUEM_FAZ.items() for persona in quem]


def _chamar(api, pk: int, acao: str):
    metodo, sufixo, corpo, _ = ACOES[acao]
    url = f"/api/solicitacoes/{pk}/{sufixo}"
    if metodo == "delete":
        return api.delete(url)
    return getattr(api, metodo)(url, corpo, format="json")


def _gemeo(cenario: Cenario, evento: Solicitacao) -> Solicitacao:
    """Outro evento igual, para a chamada de controle com o interruptor desligado não mexer no original."""
    return SolicitacaoFactory(
        usuario=evento.usuario,
        projeto=evento.projeto,
        municipio=evento.municipio,
        tipo_evento=evento.tipo_evento,
        inicio=evento.inicio,
        fim=evento.fim,
        status=evento.status,
    )


class TestEscritaDoQueNaoSeVe:
    @pytest.mark.parametrize(("persona", "acao"), CASOS_DE_ESCRITA)
    def test_o_evento_de_historico_da_404_igual_ao_id_inexistente(self, cenario, settings, persona, acao):
        """Aprovar, reprovar, editar, excluir, reenviar, publicar...: para quem não vê o histórico é 404 (a resposta
        inteira igual à de um id que não existe), e nada é gravado."""
        eventos = cenario.eventos(persona)
        nome = ACOES[acao][3]
        if nome not in eventos:
            pytest.skip("a persona só enxerga o aprovado")
        evento = eventos[nome]
        api = cliente(cenario.personas[persona])
        gemeo = _gemeo(cenario, evento)
        with hoje(*HOJE):
            desligar(settings)
            controle = _chamar(api, gemeo.id, acao)
            assert controle.status_code != 404, "a persona pode fazer a ação: o 404 de baixo é do ano"
            ligar(settings)
            do_historico = _chamar(api, evento.id, acao)
            que_nao_existe = _chamar(api, inexistente(), acao)
        assert do_historico.status_code == 404
        assert sem_resultado(do_historico) == sem_resultado(que_nao_existe)
        evento.refresh_from_db()
        assert evento.status == (nome.split("_", 1)[1] if nome != "dez_aprovado" else "aprovado")
        assert evento.observacoes != "mexido"
        assert not AuditLog.objects.filter(model_name="Solicitacao", details__solicitacao_id=evento.id).exists()


class TestEscritaDoControle:
    """O Controle não vê o histórico: não o lê e não o escreve (404, igual ao id que não existe)."""

    def test_o_evento_do_ano_corrente_o_controle_escreve_como_hoje(self, cenario, settings):
        eventos = cenario.eventos("controle")
        api = cliente(cenario.personas["controle"])
        ligar(settings)
        with hoje(*HOJE):
            resposta = _chamar(api, eventos["atual_pendente"].id, "approve")
        assert resposta.status_code == 200, resposta.data

    def test_desligado_o_controle_escreve_no_historico_como_hoje(self, cenario, settings):
        eventos = cenario.eventos("controle")
        api = cliente(cenario.personas["controle"])
        with hoje(*HOJE):
            desligar(settings)
            resposta = _chamar(api, eventos["dez_pendente"].id, "approve")
        assert resposta.status_code == 200, resposta.data

    def test_o_controle_que_tambem_e_do_dat_escreve(self, cenario, settings):
        """A capacidade do DAT abre o histórico em qualquer lotação."""
        from apps.core.tests.factories import com_pacote_do_dat

        eventos = cenario.eventos("controle")
        com_pacote_do_dat(cenario.personas["controle"])
        api = cliente(cenario.personas["controle"])
        ligar(settings)
        with hoje(*HOJE):
            resposta = _chamar(api, eventos["dez_pendente"].id, "approve")
        assert resposta.status_code == 200, resposta.data


class TestEscritaDoDatEDoSuperusuario:
    @pytest.mark.parametrize("persona", QUEM_VE_O_HISTORICO)
    @pytest.mark.parametrize("acao", ["approve", "reject", "editar", "excluir"])
    def test_escrevem_no_historico(self, cenario, settings, persona, acao):
        eventos = cenario.eventos(persona)
        evento = eventos[ACOES[acao][3]]
        if acao == "editar":  # o autor do evento é outra pessoa: quem edita pelo escopo global é o DAT / superusuário
            pass
        api = cliente(cenario.personas[persona])
        ligar(settings)
        with hoje(*HOJE):
            resposta = _chamar(api, evento.id, acao)
        assert resposta.status_code in (200, 204), resposta.data
        if acao == "approve":
            evento.refresh_from_db()
            assert evento.status == "aprovado"
        if acao == "excluir":
            assert not Solicitacao.objects.filter(pk=evento.pk).exists()

    @pytest.mark.parametrize("acao", ["publish", "resync", "cancel_gcal", "cancelar_na_agenda", "preview"])
    def test_o_google_nao_recusa_por_ser_historico(self, cenario, settings, acao):
        """O DAT pode ter outras recusas (evento passado, Google desligado), mas nunca a do ano."""
        eventos = cenario.eventos("superusuario")
        api = cliente(cenario.personas["superusuario"])
        ligar(settings)
        with hoje(*HOJE):
            resposta = _chamar(api, eventos["dez_aprovado"].id, acao)
        assert resposta.status_code != 404


class TestEscritaNaCarenciaEDesligada:
    def test_na_carencia_a_gerente_da_superintendencia_aprova_o_pendente_de_2026(self, cenario, settings):
        eventos = cenario.eventos("gerente_superintendencia")
        api = cliente(cenario.personas["gerente_superintendencia"])
        ligar(settings)
        with hoje(2027, 1, 20):
            resposta = _chamar(api, eventos["dez_pendente"].id, "approve")
        assert resposta.status_code == 200, resposta.data

    def test_desligado_nenhuma_recusa(self, cenario, settings):
        eventos = cenario.eventos("gerente_superintendencia")
        api = cliente(cenario.personas["gerente_superintendencia"])
        with hoje(*HOJE):
            desligar(settings)
            resposta = _chamar(api, eventos["dez_pendente"].id, "approve")
        assert resposta.status_code == 200, resposta.data


# ---------------------------------------------------------------------------------------------------------------
# Criar ou editar para dentro do histórico
# ---------------------------------------------------------------------------------------------------------------


@pytest.fixture
def criadora(cenario) -> Any:
    """A coordenadora da gerência `g_a`, com um projeto SUPER dela e a compra do município: cria como hoje."""
    projeto = ProjetoFactory(super=True, gerencia=cenario.g_a)
    liberar_par(cenario.municipio, projeto)
    cenario.projeto_criar = projeto
    return cenario.personas["coordenadora"]


def _payload(cenario: Cenario, usuario: Any, quando) -> dict[str, Any]:
    return {
        "usuario": usuario.pk,
        "projeto": cenario.projeto_criar.pk,
        "tipo_evento": TipoEventoFactory(nome="Palestra").pk,
        "coordenador_acompanha": False,
        "municipio": cenario.municipio.pk,
        "inicio": quando[0].isoformat(),
        "fim": quando[1].isoformat(),
        "observacoes": "criado na virada",
    }


class TestCriarEEditarParaDentroDoHistorico:
    def test_criar_evento_de_historico_e_recusado_a_quem_nao_e_do_dat(self, cenario, settings, criadora):
        api = cliente(criadora)
        with hoje(*HOJE):
            desligar(settings)
            antes = api.post("/api/solicitacoes/", _payload(cenario, criadora, DEZEMBRO), format="json")
            Solicitacao.objects.filter(pk=antes.data["id"]).delete()
            ligar(settings)
            depois = api.post("/api/solicitacoes/", _payload(cenario, criadora, DEZEMBRO), format="json")
        assert antes.status_code == 201, antes.data
        assert depois.status_code == 400, depois.data
        assert depois.data["code"] == "historico_so_o_dat_grava"
        assert depois.data["detail"] == "O histórico está fechado."
        assert not Solicitacao.objects.filter(observacoes="criado na virada").exists()

    def test_criar_evento_do_ano_corrente_continua_igual(self, cenario, settings, criadora):
        api = cliente(criadora)
        ligar(settings)
        with hoje(*HOJE):
            resposta = api.post(
                "/api/solicitacoes/",
                _payload(cenario, criadora, (em(2027, 3, 10, 9), em(2027, 3, 10, 11))),
                format="json",
            )
        assert resposta.status_code == 201, resposta.data

    def test_o_dat_cria_evento_de_historico(self, cenario, settings, criadora):
        dat = cenario.personas["dat"]
        api = cliente(dat)
        ligar(settings)
        with hoje(*HOJE):
            payload = _payload(cenario, dat, DEZEMBRO) | {"coordenador": criadora.pk}
            resposta = api.post("/api/solicitacoes/", payload, format="json")
        assert resposta.status_code == 201, resposta.data

    def test_no_lote_o_evento_de_historico_e_recusado_e_nada_e_criado(self, cenario, settings, criadora):
        api = cliente(criadora)
        ligar(settings)
        corrente = (em(2027, 3, 10, 9), em(2027, 3, 10, 11))
        with hoje(*HOJE):
            resposta = api.post(
                "/api/solicitacoes/lote/",
                {"eventos": [_payload(cenario, criadora, corrente), _payload(cenario, criadora, DEZEMBRO)]},
                format="json",
            )
        assert resposta.status_code == 400, resposta.data
        assert resposta.data["code"] == "lote_invalido"
        assert [i["indice"] for i in resposta.data["errors"]["itens"]] == [1]
        assert not Solicitacao.objects.filter(observacoes="criado na virada").exists()

    def test_editar_a_data_para_dentro_do_historico_e_recusado(self, cenario, settings, criadora):
        evento = cenario.evento(criadora, (em(2027, 3, 10, 9), em(2027, 3, 10, 11)), "pendente", cenario.projeto_a)
        api = cliente(criadora)
        corpo = {"inicio": DEZEMBRO[0].isoformat(), "fim": DEZEMBRO[1].isoformat()}
        with hoje(*HOJE):
            desligar(settings)
            gemeo = cenario.evento(criadora, (em(2027, 3, 12, 9), em(2027, 3, 12, 11)), "pendente", cenario.projeto_a)
            antes = api.patch(f"/api/solicitacoes/{gemeo.id}/", corpo, format="json")
            ligar(settings)
            depois = api.patch(f"/api/solicitacoes/{evento.id}/", corpo, format="json")
        assert antes.status_code == 200, antes.data
        assert depois.status_code == 400, depois.data
        assert depois.data["code"] == "historico_so_o_dat_grava"
        evento.refresh_from_db()
        assert evento.inicio == em(2027, 3, 10, 9)

    def test_editar_o_horario_no_ano_corrente_continua_igual(self, cenario, settings, criadora):
        evento = cenario.evento(criadora, (em(2027, 3, 10, 9), em(2027, 3, 10, 11)), "pendente", cenario.projeto_a)
        api = cliente(criadora)
        ligar(settings)
        with hoje(*HOJE):
            resposta = api.patch(
                f"/api/solicitacoes/{evento.id}/",
                {"inicio": em(2027, 3, 10, 14).isoformat(), "fim": em(2027, 3, 10, 16).isoformat()},
                format="json",
            )
        assert resposta.status_code == 200, resposta.data


class TestExcluirSobATrava:
    """`perform_destroy` relê a linha com trava e confere a data de novo: o evento que ficou de histórico entre a leitura e
    a trava (outra sessão moveu a data, ou o corte passou) não se apaga por quem não é do histórico."""

    @staticmethod
    def _view(usuario):
        pedido = Request(APIRequestFactory().delete("/"))
        pedido.user = usuario
        view = SolicitacaoViewSet()
        view.request = pedido
        view.action = "destroy"
        view.format_kwarg = None
        return view

    def test_a_data_movida_para_o_historico_depois_da_leitura_impede_a_exclusao(self, cenario, settings, criadora):
        evento = cenario.evento(criadora, ATUAL, "pendente", cenario.projeto_a)
        lido_antes = Solicitacao.objects.select_related("municipio", "projeto").get(pk=evento.pk)
        Solicitacao.objects.filter(pk=evento.pk).update(inicio=DEZEMBRO[0], fim=DEZEMBRO[1])
        ligar(settings)
        with hoje(*HOJE), pytest.raises(Http404):
            self._view(criadora).perform_destroy(lido_antes)
        assert Solicitacao.objects.filter(pk=evento.pk).exists()
        assert not AuditLog.objects.filter(action=AuditLog.Action.DELETE, model_name="Solicitacao").exists()

    def test_o_dat_exclui_o_historico(self, cenario, settings):
        evento = cenario.evento(cenario.autor, DEZEMBRO, "pendente", cenario.projeto_a)
        lido_antes = Solicitacao.objects.select_related("municipio", "projeto").get(pk=evento.pk)
        ligar(settings)
        with hoje(*HOJE):
            self._view(cenario.personas["dat"]).perform_destroy(lido_antes)
        assert not Solicitacao.objects.filter(pk=evento.pk).exists()

    def test_o_evento_corrente_se_exclui_como_sempre(self, cenario, settings, criadora):
        evento = cenario.evento(criadora, ATUAL, "pendente", cenario.projeto_a)
        lido_antes = Solicitacao.objects.select_related("municipio", "projeto").get(pk=evento.pk)
        ligar(settings)
        with hoje(*HOJE):
            self._view(criadora).perform_destroy(lido_antes)
        assert not Solicitacao.objects.filter(pk=evento.pk).exists()


# ---------------------------------------------------------------------------------------------------------------
# O evento que começa em 31/12 e termina em 01/01 é do ano novo: o `fim` conta em toda recusa de escrita
# ---------------------------------------------------------------------------------------------------------------


class TestEventoQueCruzaAVirada:
    """A cláusula da virada precisa valer nos embrulhos de escrita, não só no filtro de leitura: ignorar o `fim` recusaria
    o que a pessoa vê e pode editar (casos positivos), e deixaria passar o que a edição leva para o histórico (negativo).
    """

    def test_a_pessoa_aprova_o_pendente_que_cruza_a_virada(self, cenario, settings):
        evento = cenario.evento(cenario.autor, CRUZA_A_VIRADA, "pendente")
        api = cliente(cenario.personas["gerente_superintendencia"])
        ligar(settings)
        with hoje(*HOJE):
            resposta = api.patch(f"/api/solicitacoes/{evento.id}/approve/", {}, format="json")
        assert resposta.status_code == 200, resposta.data
        assert Solicitacao.objects.get(pk=evento.pk).status == "aprovado"

    def test_a_pessoa_reprova_o_pendente_que_cruza_a_virada(self, cenario, settings):
        evento = cenario.evento(cenario.autor, CRUZA_A_VIRADA, "pendente")
        api = cliente(cenario.personas["gerente_superintendencia"])
        ligar(settings)
        with hoje(*HOJE):
            resposta = api.patch(
                f"/api/solicitacoes/{evento.id}/reject/", {"justificativa": "Motivo de teste"}, format="json"
            )
        assert resposta.status_code == 200, resposta.data

    def test_criar_o_evento_que_cruza_a_virada_vale(self, cenario, settings, criadora):
        api = cliente(criadora)
        ligar(settings)
        with hoje(*HOJE):
            resposta = api.post("/api/solicitacoes/", _payload(cenario, criadora, CRUZA_A_VIRADA), format="json")
        assert resposta.status_code == 201, resposta.data

    def test_editar_outro_campo_do_evento_que_cruza_a_virada_vale(self, cenario, settings, criadora):
        evento = cenario.evento(criadora, CRUZA_A_VIRADA, "pendente", cenario.projeto_a)
        api = cliente(criadora)
        ligar(settings)
        with hoje(*HOJE):
            resposta = api.patch(f"/api/solicitacoes/{evento.id}/", {"observacoes": "mexido"}, format="json")
        assert resposta.status_code == 200, resposta.data

    def test_encurtar_so_o_fim_para_31_de_dezembro_leva_para_o_historico_e_e_recusado(
        self, cenario, settings, criadora
    ):
        """Só o `fim` muda (de 01/01 02h para 31/12 23h): o evento deixa de cruzar a virada e vira histórico."""
        evento = cenario.evento(criadora, CRUZA_A_VIRADA, "pendente", cenario.projeto_a)
        api = cliente(criadora)
        ligar(settings)
        with hoje(*HOJE):
            resposta = api.patch(
                f"/api/solicitacoes/{evento.id}/", {"fim": em(2026, 12, 31, 23).isoformat()}, format="json"
            )
        assert resposta.status_code == 400, resposta.data
        assert resposta.data["code"] == "historico_so_o_dat_grava"
        assert Solicitacao.objects.get(pk=evento.pk).fim == CRUZA_A_VIRADA[1]

    def test_os_dois_embrulhos_leem_o_fim(self, cenario, settings):
        """`exigir_evento_gravavel` e `exigir_data_gravavel` direto: com o `fim` em 01/01 passa, com o `fim` em 31/12 recusa."""
        pessoa = cenario.personas["gerente_superintendencia"]
        cruza = cenario.evento(cenario.autor, CRUZA_A_VIRADA, "pendente")
        so_31 = cenario.evento(cenario.autor, (em(2026, 12, 31, 20), em(2026, 12, 31, 23)), "pendente")
        ligar(settings)
        with hoje(*HOJE):
            exigir_evento_gravavel(pessoa, cruza)
            exigir_data_gravavel(pessoa, *CRUZA_A_VIRADA)
            with pytest.raises(Http404):
                exigir_evento_gravavel(pessoa, so_31)
            with pytest.raises(ValidationAPIError):
                exigir_data_gravavel(pessoa, so_31.inicio, so_31.fim)


# ---------------------------------------------------------------------------------------------------------------
# Desligado é igual a hoje, e sem N+1
# ---------------------------------------------------------------------------------------------------------------


def _sem_filtro(*_args: Any, **_kwargs: Any) -> Q:
    """Troca do filtro de ano por um `Q()` que não faz nada: a referência de "como era antes da virada"."""
    return Q()


class TestDesligadoEDesempenho:
    @pytest.mark.parametrize("persona", ["superusuario", "controle", "gerente", "coordenadora", "sem_papel"])
    def test_desligado_o_sql_do_escopo_e_o_de_antes(self, cenario, settings, monkeypatch, persona):
        """Desligado, o filtro de ano não acrescenta nada à consulta (nem um `WHERE 1=1`): o SQL é o do escopo de antes
        da virada. A referência é o mesmo escopo com o filtro trocado por um `Q()` que não faz nada."""
        usuario = cenario.personas[persona]
        desligar(settings)
        real = str(scope_solicitacoes(Solicitacao.objects.all(), usuario).query)
        real_meus = str(scope_meus_eventos(Solicitacao.objects.all(), usuario).query)
        monkeypatch.setattr("apps.core.services.solicitacao_scope.q_visivel_solicitacao", _sem_filtro)
        assert real == str(scope_solicitacoes(Solicitacao.objects.all(), usuario).query)
        assert real_meus == str(scope_meus_eventos(Solicitacao.objects.all(), usuario).query)

    def test_ligado_o_dat_tambem_nao_ganha_where(self, cenario, settings):
        ligar(settings)
        with hoje(*HOJE):
            do_dat = str(scope_solicitacoes(Solicitacao.objects.all(), cenario.personas["dat"]).query)
        assert do_dat == str(Solicitacao.objects.all().query)

    @pytest.mark.parametrize(
        ("persona", "url"),
        [
            ("gerente_superintendencia", "/api/solicitacoes/"),
            ("controle", "/api/solicitacoes/"),
            ("controle", "/api/pre-agenda/"),
            ("coordenadora", "/api/me/events/"),
            ("coordenadora", "/api/solicitacoes/?mine=true"),
        ],
    )
    def test_sem_n_mais_1(self, cenario, settings, persona, url):
        """A contagem de consultas não cresce com o número de eventos: a classe do usuário é lida uma vez por
        requisição, não por linha."""
        api = cliente(cenario.personas[persona])
        ligar(settings)

        def consultas() -> int:
            with hoje(*HOJE), CaptureQueriesContext(connection) as capturadas:
                assert api.get(url).status_code == 200
            return len(capturadas)

        cenario.eventos(persona, "meus" if "me/" in url else "lista")
        consultas()  # esquenta o que é cache
        poucos = consultas()
        for _ in range(4):
            cenario.eventos(persona, "meus" if "me/" in url else "lista")
        assert consultas() == poucos

    def test_ligar_acrescenta_um_numero_fixo_de_consultas(self, cenario, settings):
        api = cliente(cenario.personas["coordenadora"])
        cenario.eventos("coordenadora")

        def consultas(com_interruptor: bool) -> int:
            desligar(settings)
            if com_interruptor:
                ligar(settings)
            with hoje(*HOJE), CaptureQueriesContext(connection) as capturadas:
                assert api.get("/api/solicitacoes/").status_code == 200
            return len(capturadas)

        consultas(False)  # esquenta o que é cache
        desligado = consultas(False)
        ligado = consultas(True)
        assert ligado - desligado <= 3, "a classe do usuário é lida uma vez, não por linha"
