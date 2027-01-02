"""
Virada de ano, PR 2 de 7: os LOTES de aprovar e reprovar (`batch-approve`, `batch-reject`) e o id de histórico no meio.

O lote recebe ids da pessoa, não uma lista que ela leu: o filtro de ano é a autorização dela sobre cada id.

- Quem NÃO vê o evento de histórico (só o superusuário e o DAT veem; o Controle não) recebe, para o id dele, a MESMA
  resposta de um id que não existe ({"id", "detail": "Solicitação não encontrada"}, sem `code`): nunca "Status já é ...",
  nunca `busy`; nada é gravado e o resto do lote segue.
- O DAT e o superusuário decidem o histórico.
- O `skip_locked` não vaza: o histórico escondido que outra sessão está decidindo também volta como inexistente.
- Sem N+1: recusar mais ids não custa mais consultas.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportOptionalMemberAccess=false, reportArgumentType=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false

from __future__ import annotations

import threading
from typing import Any

from django.core.cache import cache
from django.db import close_old_connections, connection, transaction
from django.http import Http404
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIRequestFactory

import pytest

from apps.core.models import AuditLog, Solicitacao
from apps.core.services.solicitacao_approval import approve_solicitacao, reject_solicitacao
from apps.core.tests.virada_apoio import gravar_config, hoje
from apps.core.tests.virada_eventos_apoio import (
    DEZEMBRO,
    HOJE,
    NOVEMBRO,
    Cenario,
    cliente,
    desligar,
    inexistente,
    ligar,
)

pytestmark = pytest.mark.django_db

ACOES = {
    "approve": ("/api/solicitacoes/batch-approve/", {}, "aprovado", "approved"),
    "reject": ("/api/solicitacoes/batch-reject/", {"justificativa": "Motivo de teste"}, "reprovado", "rejected"),
}


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def cenario() -> Cenario:
    return Cenario()


def _lote(api, acao: str, ids: list[int]) -> Any:
    url, extra, _, _ = ACOES[acao]
    resposta = api.post(url, {"ids": ids, **extra}, format="json")
    assert resposta.status_code == 200, resposta.data
    return resposta.data


def _erro_de(corpo: dict[str, Any], pk: int) -> dict[str, Any]:
    (erro,) = [e for e in corpo["errors"] if e["id"] == pk]
    return erro


def _mais_pendentes(cenario: Cenario, quantos: int, quando=DEZEMBRO) -> list[Solicitacao]:
    return [cenario.evento(cenario.autor, quando, "pendente") for _ in range(quantos)]


@pytest.mark.parametrize("acao", ACOES)
class TestLoteDeQuemNaoVeOHistorico:
    @pytest.mark.parametrize("persona", ["gerente_superintendencia", "controle"])
    def test_id_de_historico_no_meio_volta_como_inexistente_e_o_resto_segue(self, cenario, settings, acao, persona):
        eventos = cenario.eventos(persona)
        api = cliente(cenario.personas[persona])
        outro_atual = cenario.evento(
            cenario.autor, (eventos["atual_pendente"].inicio, eventos["atual_pendente"].fim), "pendente"
        )
        ordem = [
            eventos["atual_pendente"].id,
            eventos["dez_pendente"].id,  # histórico pendente, no meio do lote
            eventos["dez_aprovado"].id,  # histórico já decidido
            outro_atual.id,
            inexistente(),
        ]
        ligar(settings)
        with hoje(*HOJE):
            corpo = _lote(api, acao, ordem)
        chave = ACOES[acao][3]
        assert corpo[chave] == 2
        inexistentes = [_erro_de(corpo, pk) for pk in (ordem[1], ordem[2], ordem[4])]
        for erro in inexistentes:
            assert set(erro) == {"id", "detail"}, "sem `code`: nada de `busy` nem de status"
            assert erro["detail"] == "Solicitação não encontrada"
        assert len(corpo["errors"]) == 3
        alvo = ACOES[acao][2]
        assert Solicitacao.objects.get(pk=eventos["dez_pendente"].pk).status == "pendente"
        assert Solicitacao.objects.get(pk=eventos["atual_pendente"].pk).status == alvo
        assert Solicitacao.objects.get(pk=outro_atual.pk).status == alvo

    def test_desligado_o_lote_decide_o_historico_como_hoje(self, cenario, settings, acao):
        eventos = cenario.eventos("gerente_superintendencia")
        api = cliente(cenario.personas["gerente_superintendencia"])
        with hoje(*HOJE):
            desligar(settings)
            corpo = _lote(api, acao, [eventos["dez_pendente"].id, eventos["dez_aprovado"].id])
        assert corpo[ACOES[acao][3]] == 1
        assert _erro_de(corpo, eventos["dez_aprovado"].id)["detail"] == "Status já é 'aprovado'"
        assert Solicitacao.objects.get(pk=eventos["dez_pendente"].pk).status == ACOES[acao][2]

    def test_na_carencia_o_lote_decide_o_ano_anterior_como_hoje(self, cenario, settings, acao):
        eventos = cenario.eventos("gerente_superintendencia")
        api = cliente(cenario.personas["gerente_superintendencia"])
        ligar(settings)
        with hoje(2027, 1, 20):
            corpo = _lote(api, acao, [eventos["dez_pendente"].id])
        assert corpo[ACOES[acao][3]] == 1

    def test_o_dat_e_o_superusuario_decidem_o_historico(self, cenario, settings, acao):
        ligar(settings)
        for persona in ("dat", "superusuario"):
            eventos = cenario.eventos(persona)
            api = cliente(cenario.personas[persona])
            with hoje(*HOJE):
                corpo = _lote(api, acao, [eventos["dez_pendente"].id, eventos["dez_aprovado"].id])
            assert corpo[ACOES[acao][3]] == 1, persona
            assert Solicitacao.objects.get(pk=eventos["dez_pendente"].pk).status == ACOES[acao][2]
            assert _erro_de(corpo, eventos["dez_aprovado"].id)["detail"] == "Status já é 'aprovado'"


@pytest.mark.parametrize("acao", ACOES)
class TestLoteDoControleQueTambemEDoDat:
    def test_decide_o_historico(self, cenario, settings, acao):
        """A capacidade do DAT abre o histórico em qualquer lotação."""
        from apps.core.tests.factories import com_pacote_do_dat

        eventos = cenario.eventos("controle")
        com_pacote_do_dat(cenario.personas["controle"])
        api = cliente(cenario.personas["controle"])
        ligar(settings)
        with hoje(*HOJE):
            corpo = _lote(api, acao, [eventos["dez_pendente"].id])
        assert corpo[ACOES[acao][3]] == 1


@pytest.mark.parametrize("acao", ACOES)
class TestLoteSemNMais1:
    @pytest.mark.parametrize("persona", ["gerente_superintendencia", "controle"])
    def test_recusar_mais_ids_nao_custa_mais_consultas(self, cenario, settings, acao, persona):
        """Os ids de histórico (escondidos) são recusados em lote, não um a um."""
        api = cliente(cenario.personas[persona])
        ligar(settings)

        def consultas(n: int) -> int:
            ids = [e.id for e in _mais_pendentes(cenario, n)] + [e.id for e in _mais_pendentes(cenario, n, NOVEMBRO)]
            with hoje(*HOJE), CaptureQueriesContext(connection) as capturadas:
                _lote(api, acao, ids)
            return len(capturadas)

        consultas(1)  # esquenta o que é cache
        assert consultas(2) == consultas(12)


@pytest.mark.django_db(transaction=True)
class TestLoteComTravaDeOutraSessao:
    @pytest.mark.parametrize("acao", ACOES)
    def test_o_historico_escondido_que_outra_sessao_decide_nao_vira_busy(self, cenario, settings, acao):
        """O `skip_locked` pula a linha travada: para o id ESCONDIDO a resposta continua a de um id inexistente (nunca
        `busy`, que diria que ele existe e está pendente), e para o id VISÍVEL travado o `busy` segue como sempre."""
        eventos = cenario.eventos("gerente_superintendencia")
        escondido = eventos["dez_pendente"]
        visivel = eventos["atual_pendente"]
        api = cliente(cenario.personas["gerente_superintendencia"])
        ligar(settings)

        travadas, solte, terminou = threading.Event(), threading.Event(), threading.Event()
        falhas: list[BaseException] = []

        def segura_a_trava() -> None:
            try:
                with transaction.atomic():
                    list(Solicitacao.objects.select_for_update().filter(pk__in=[escondido.pk, visivel.pk]))
                    travadas.set()
                    solte.wait(timeout=30)
            except BaseException as exc:  # noqa: BLE001 - o teste principal precisa saber que a thread caiu
                falhas.append(exc)
                travadas.set()
            finally:
                close_old_connections()
                terminou.set()

        thread = threading.Thread(target=segura_a_trava)
        thread.start()
        try:
            assert travadas.wait(timeout=30)
            assert not falhas, falhas
            with hoje(*HOJE):
                corpo = _lote(api, acao, [escondido.id, visivel.id, inexistente()])
        finally:
            solte.set()
            thread.join(timeout=30)
        assert corpo[ACOES[acao][3]] == 0
        assert _erro_de(corpo, escondido.id) == {"id": escondido.id, "detail": "Solicitação não encontrada"}
        assert _erro_de(corpo, visivel.id)["code"] == "busy"


class TestDecisaoIndividualSobTrava:
    """A data é relida sob a trava: o serviço recusa (404, o de um id que não existe) mesmo se o `get_object` já tinha
    deixado passar, porque o evento era corrente quando a pessoa o leu."""

    @pytest.mark.parametrize("servico", [approve_solicitacao, reject_solicitacao])
    def test_a_data_movida_para_o_historico_depois_da_leitura_e_recusada(self, cenario, settings, servico):
        """Outra sessão leva o evento corrente para dezembro de 2026 entre a leitura e a trava: instância velha, 404."""
        evento = cenario.eventos("gerente_superintendencia")["atual_pendente"]
        lido_antes = Solicitacao.objects.get(pk=evento.pk)
        Solicitacao.objects.filter(pk=evento.pk).update(inicio=DEZEMBRO[0], fim=DEZEMBRO[1])
        ligar(settings)
        pedido = APIRequestFactory().patch("/")
        extra = {"justificativa": "Motivo de teste"} if servico is reject_solicitacao else {}
        with hoje(*HOJE), pytest.raises(Http404):
            servico(solicitacao=lido_antes, user=cenario.personas["gerente_superintendencia"], request=pedido, **extra)
        assert Solicitacao.objects.get(pk=evento.pk).status == "pendente"
        assert not AuditLog.objects.filter(model_name="Solicitacao", details__solicitacao_id=evento.id).exists()

    @pytest.mark.parametrize("servico", [approve_solicitacao, reject_solicitacao])
    def test_o_corte_que_passa_entre_a_leitura_e_a_trava_recusa(self, cenario, settings, servico):
        """Lido na carência (03/01, corte em 04/01) e decidido à meia-noite do corte: o evento de dezembro virou histórico."""
        evento = cenario.eventos("gerente_superintendencia")["dez_pendente"]
        lido_antes = Solicitacao.objects.get(pk=evento.pk)
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, corte="2027-01-04", historico_liberada=True)
        pedido = APIRequestFactory().patch("/")
        extra = {"justificativa": "Motivo de teste"} if servico is reject_solicitacao else {}
        gerente = cenario.personas["gerente_superintendencia"]
        with hoje(2027, 1, 4, 0, 0), pytest.raises(Http404):
            servico(solicitacao=lido_antes, user=gerente, request=pedido, **extra)
        assert Solicitacao.objects.get(pk=evento.pk).status == "pendente"
        assert not AuditLog.objects.filter(model_name="Solicitacao", details__solicitacao_id=evento.id).exists()


# ---------------------------------------------------------------------------------------------------------------
# Lotes do Google (publicar, reaplicar, reenviar): escrita sobre o evento, por ids que a pessoa mandou
# ---------------------------------------------------------------------------------------------------------------

LOTES_DO_GOOGLE = {
    "publicar": ("/api/gcal/publish-batch/", "solicitacao_ids"),
    "reaplicar": ("/api/gcal/dashboard/batch/reapply/", "ids"),
    "reenviar": ("/api/gcal/dashboard/batch/resync/", "ids"),
}


def _lote_google(api, lote: str, ids: list[int]) -> dict[str, Any]:
    """`dry_run`: a fila não é tocada, mas todas as recusas por id (inclusive a do ano) valem como no envio de verdade."""
    url, campo = LOTES_DO_GOOGLE[lote]
    resposta = api.post(url, {campo: ids, "dry_run": True}, format="json")
    assert resposta.status_code == 202, resposta.data
    return resposta.data


@pytest.mark.parametrize("lote", LOTES_DO_GOOGLE)
class TestLotesDoGoogle:
    def test_o_historico_que_a_pessoa_nao_ve_volta_como_inexistente(self, cenario, settings, lote):
        eventos = cenario.eventos("controle")
        api = cliente(cenario.personas["controle"])
        ligar(settings)
        with hoje(*HOJE):
            corpo = _lote_google(api, lote, [eventos["dez_aprovado"].id, inexistente(), eventos["nov_aprovado"].id])
        assert corpo["queued"] == 0
        assert {tuple(sorted(e.items())) for e in corpo["errors"]} == {
            (("detail", "Solicitação não encontrada"), ("id", pk))
            for pk in (eventos["dez_aprovado"].id, eventos["nov_aprovado"].id, corpo["errors"][1]["id"])
        }

    def test_desligado_o_historico_segue_como_hoje(self, cenario, settings, lote):
        eventos = cenario.eventos("controle")
        api = cliente(cenario.personas["controle"])
        with hoje(*HOJE):
            desligar(settings)
            corpo = _lote_google(api, lote, [eventos["dez_aprovado"].id])
        (erro,) = corpo["errors"]
        assert erro["detail"] != "Solicitação não encontrada"

    def test_o_dat_nao_leva_a_recusa_do_ano(self, cenario, settings, lote):
        eventos = cenario.eventos("dat")
        api = cliente(cenario.personas["dat"])
        ligar(settings)
        with hoje(*HOJE):
            corpo = _lote_google(api, lote, [eventos["dez_aprovado"].id])
        (erro,) = corpo["errors"]
        assert erro["detail"] != "Solicitação não encontrada"

    def test_recusar_mais_ids_nao_custa_mais_consultas(self, cenario, settings, lote):
        api = cliente(cenario.personas["controle"])
        ligar(settings)

        def consultas(n: int) -> int:
            ids = [e.id for e in _mais_aprovados(cenario, n)] + [e.id for e in _mais_aprovados(cenario, n, NOVEMBRO)]
            with hoje(*HOJE), CaptureQueriesContext(connection) as capturadas:
                _lote_google(api, lote, ids)
            return len(capturadas)

        consultas(1)  # esquenta o que é cache
        assert consultas(2) == consultas(12)


def _mais_aprovados(cenario: Cenario, quantos: int, quando=DEZEMBRO) -> list[Solicitacao]:
    return [cenario.evento(cenario.autor, quando, "aprovado") for _ in range(quantos)]
