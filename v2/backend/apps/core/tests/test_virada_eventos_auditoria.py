"""
Virada de ano, PR 2 de 7: a trilha de auditoria (`/api/audit-logs/`) e o evento de histórico.

A trilha guarda a justificativa de quem decidiu e, na exclusão, o retrato inteiro do evento apagado (município, projeto,
datas). Quem lê a trilha (o Controle e o DAT) não pode ler, por ela, o que não lê no evento: só o superusuário e o DAT
veem as linhas dos eventos de histórico.

- as linhas de evento de histórico somem para o Controle: a lista e o detalhe por id (404 igual ao de um id que não existe);
- vale também para o evento que já foi apagado (o retrato da exclusão, e as demais linhas dele);
- a linha de evento corrente, e as de outros modelos, seguem como sempre;
- a linha de evento sem nenhum id que a ligue a um evento é fechada para quem não é do histórico (falta de dado nega);
- o DAT e o superusuário veem tudo, e desligado a trilha é a de hoje;
- o retrato da exclusão que cruza a virada vale como corrente (o `fim` conta), o de data impossível é fechado sem
  derrubar a trilha, e o custo da trilha não cresce com as linhas de exclusão.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportOptionalMemberAccess=false, reportArgumentType=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false

from __future__ import annotations

from datetime import timedelta
from typing import Any
from unittest import mock

from django.core.cache import cache
from django.db import connection
from django.test.utils import CaptureQueriesContext

import pytest

from apps.core.models import AuditLog, Solicitacao
from apps.core.services import visibilidade_ano
from apps.core.tests.virada_apoio import em, hoje
from apps.core.tests.virada_eventos_apoio import (
    CRUZA_A_VIRADA,
    HOJE,
    Cenario,
    cliente,
    desligar,
    ligar,
)

pytestmark = pytest.mark.django_db

URL = "/api/audit-logs/"
SEGREDO = "justificativa-que-so-o-historico-le"


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def cenario() -> Cenario:
    return Cenario()


def _linha(usuario, evento_id: int | None, action: str = AuditLog.Action.APPROVE, **detalhes: Any) -> AuditLog:
    """Uma linha de evento como `approve_solicitacao` (padrão) ou a edição grava: o id vem em `solicitacao_id`."""
    return AuditLog.objects.create(
        usuario=usuario,
        action=action,
        model_name="Solicitacao",
        details={"solicitacao_id": evento_id, "prev_status": "pendente", "new_status": "aprovado", **detalhes},
    )


def _ids_da_trilha(api, **filtros: str) -> set[int]:
    resposta = api.get(URL, {"page_size": 500, **filtros})
    assert resposta.status_code == 200, resposta.data
    corpo = resposta.data
    linhas = corpo["results"] if isinstance(corpo, dict) and "results" in corpo else corpo
    return {linha["id"] for linha in linhas}


class TestTrilhaDeAuditoria:
    def test_o_controle_nao_le_a_decisao_de_um_evento_de_historico(self, cenario, settings):
        eventos = cenario.eventos("controle")
        dat = cenario.personas["dat"]
        do_historico = _linha(dat, eventos["dez_pendente"].id, justificativa=SEGREDO)
        do_corrente = _linha(dat, eventos["atual_pendente"].id, justificativa="justificativa do corrente")
        de_outro_modelo = AuditLog.objects.create(usuario=dat, action="UPDATE", model_name="Usuario", details={})
        api = cliente(cenario.personas["controle"])
        with hoje(*HOJE):
            desligar(settings)
            antes = _ids_da_trilha(api)
            ligar(settings)
            depois = _ids_da_trilha(api)
        assert {do_historico.id, do_corrente.id, de_outro_modelo.id} <= antes, "desligado é a trilha de hoje"
        assert do_historico.id not in depois
        assert {do_corrente.id, de_outro_modelo.id} <= depois
        assert depois == antes - {do_historico.id}

    def test_o_texto_da_justificativa_nao_sai_na_resposta(self, cenario, settings):
        eventos = cenario.eventos("controle")
        _linha(cenario.personas["dat"], eventos["dez_pendente"].id, justificativa=SEGREDO)
        api = cliente(cenario.personas["controle"])
        ligar(settings)
        with hoje(*HOJE):
            resposta = api.get(URL, {"model_name": "Solicitacao", "page_size": 500})
        assert resposta.status_code == 200
        assert SEGREDO not in str(resposta.data)

    def test_o_detalhe_por_id_da_linha_de_historico_da_404_igual_ao_de_um_id_que_nao_existe(self, cenario, settings):
        eventos = cenario.eventos("controle")
        escondida = _linha(cenario.personas["dat"], eventos["dez_pendente"].id, justificativa=SEGREDO)
        api = cliente(cenario.personas["controle"])
        ligar(settings)
        with hoje(*HOJE):
            da_linha = api.get(f"{URL}{escondida.id}/")
            que_nao_existe = api.get(f"{URL}{AuditLog.objects.order_by('-id').first().id + 1000}/")
        assert da_linha.status_code == 404
        assert (da_linha.status_code, da_linha.data) == (que_nao_existe.status_code, que_nao_existe.data)

    @pytest.mark.parametrize("persona", ["dat", "superusuario"])
    def test_quem_e_do_historico_ve_tudo(self, cenario, settings, persona):
        eventos = cenario.eventos("controle")
        do_historico = _linha(cenario.personas["dat"], eventos["dez_pendente"].id, justificativa=SEGREDO)
        sem_id = _linha(cenario.personas["dat"], None)
        api = cliente(cenario.personas[persona])
        ligar(settings)
        with hoje(*HOJE):
            vistas = _ids_da_trilha(api)
            detalhe = api.get(f"{URL}{do_historico.id}/")
        assert {do_historico.id, sem_id.id} <= vistas
        assert detalhe.status_code == 200

    def test_linha_de_evento_sem_id_e_fechada_para_quem_nao_e_do_historico(self, cenario, settings):
        """Sem um id que a ligue a um evento não dá para provar que é do ano corrente: a falta de dado nega."""
        sem_id = _linha(cenario.personas["dat"], None)
        api = cliente(cenario.personas["controle"])
        with hoje(*HOJE):
            desligar(settings)
            assert sem_id.id in _ids_da_trilha(api)
            ligar(settings)
            assert sem_id.id not in _ids_da_trilha(api)


class TestTrilhaDoEventoApagado:
    """As linhas de um evento que já não existe: o retrato da exclusão diz a data, e as outras linhas seguem o id dele."""

    def _excluir_pela_api(self, cenario, evento) -> None:
        api = cliente(cenario.personas["dat"])
        resposta = api.delete(f"/api/solicitacoes/{evento.id}/")
        assert resposta.status_code in (200, 204), resposta.data
        assert not Solicitacao.objects.filter(pk=evento.pk).exists()

    def test_o_retrato_do_evento_de_historico_apagado_e_as_decisoes_dele_somem_para_o_controle(self, cenario, settings):
        eventos = cenario.eventos("controle")
        evento = eventos["dez_pendente"]
        # a edição, e não a decisão: o evento que já foi decidido por gente não se exclui
        decisao = _linha(cenario.personas["dat"], evento.id, AuditLog.Action.UPDATE, justificativa=SEGREDO)
        ligar(settings)
        with hoje(*HOJE):
            self._excluir_pela_api(cenario, evento)
            exclusao = AuditLog.objects.get(action=AuditLog.Action.DELETE, model_name="Solicitacao")
            assert exclusao.details["solicitacao_data"]["id"] == evento.id
            vistas = _ids_da_trilha(cliente(cenario.personas["controle"]))
            do_dat = _ids_da_trilha(cliente(cenario.personas["dat"]))
            retrato = cliente(cenario.personas["controle"]).get(f"{URL}{exclusao.id}/")
        assert {exclusao.id, decisao.id} <= do_dat
        assert not ({exclusao.id, decisao.id} & vistas)
        assert retrato.status_code == 404

    def test_o_retrato_do_evento_corrente_apagado_segue_visivel_ao_controle(self, cenario, settings):
        eventos = cenario.eventos("controle")
        evento = eventos["atual_pendente"]
        decisao = _linha(cenario.personas["dat"], evento.id, AuditLog.Action.UPDATE, justificativa="edição do corrente")
        ligar(settings)
        with hoje(*HOJE):
            self._excluir_pela_api(cenario, evento)
            exclusao = AuditLog.objects.get(action=AuditLog.Action.DELETE, model_name="Solicitacao")
            vistas = _ids_da_trilha(cliente(cenario.personas["controle"]))
        assert {exclusao.id, decisao.id} <= vistas

    def test_o_retrato_do_evento_que_cruza_a_virada_apagado_segue_visivel_ao_controle(self, cenario, settings):
        """O `fim` do retrato conta: o evento de 31/12 22h a 01/01 02h é corrente, e a linha da exclusão não some."""
        evento = cenario.evento(cenario.autor, CRUZA_A_VIRADA, "pendente", cenario.projeto_a)
        ligar(settings)
        with hoje(*HOJE):
            self._excluir_pela_api(cenario, evento)
            exclusao = AuditLog.objects.get(action=AuditLog.Action.DELETE, model_name="Solicitacao")
            assert exclusao.details["solicitacao_data"]["fim"] is not None
            vistas = _ids_da_trilha(cliente(cenario.personas["controle"]))
        assert exclusao.id in vistas


def _apagado(usuario: Any, evento_id: int, inicio: str | None, fim: str | None) -> AuditLog:
    """A linha de exclusão de um evento que já não existe, com o retrato que `perform_destroy` grava."""
    return AuditLog.objects.create(
        usuario=usuario,
        action=AuditLog.Action.DELETE,
        model_name="Solicitacao",
        details={"solicitacao_data": {"id": evento_id, "inicio": inicio, "fim": fim}},
    )


class TestRetratoDaExclusaoMalformado:
    """A data do retrato vem de `isoformat()`, mas o JSON também nasce de importação e do admin: lixo não derruba a trilha."""

    def test_data_impossivel_no_retrato_fecha_a_linha_e_nao_derruba_a_trilha(self, cenario, settings):
        dat = cenario.personas["dat"]
        inicio_ruim = _apagado(dat, 9_001, "2027-13-45T00:00:00+00:00", None)
        fim_ruim = _apagado(dat, 9_002, "2027-03-10T09:00:00-03:00", "2027-02-30T11:00:00-03:00")
        boa = _apagado(dat, 9_003, "2027-03-10T09:00:00-03:00", "2027-03-10T11:00:00-03:00")
        ligar(settings)
        with hoje(*HOJE):
            do_controle = _ids_da_trilha(cliente(cenario.personas["controle"]))
            do_dat = _ids_da_trilha(cliente(cenario.personas["dat"]))
        assert boa.id in do_controle, "a linha boa segue visível"
        assert not ({inicio_ruim.id, fim_ruim.id} & do_controle), "a falta de dado nega"
        assert {inicio_ruim.id, fim_ruim.id, boa.id} <= do_dat


class TestCustoDaTrilhaDoControle:
    """O Controle lê a data do retrato de cada linha de exclusão; o que a leitura custa não pode crescer com o nº de linhas.

    Cada linha lia o `Config` do cache ~6 vezes (o interruptor, o ano vigente e a data de corte): 10.000 linhas de
    exclusão custavam 13 s por requisição. Conta as leituras e as consultas, e não o relógio, que oscila.
    """

    def _apagados_correntes(self, usuario: Any, quantos: int, *, a_partir_de: int) -> None:
        inicio = em(2027, 3, 1, 9)
        linhas = [
            AuditLog(
                usuario=usuario,
                action=AuditLog.Action.DELETE,
                model_name="Solicitacao",
                details={
                    "solicitacao_data": {
                        "id": 7_000_000 + a_partir_de + i,
                        "inicio": (inicio + timedelta(days=i)).isoformat(),
                        "fim": (inicio + timedelta(days=i, hours=2)).isoformat(),
                    }
                },
            )
            for i in range(quantos)
        ]
        AuditLog.objects.bulk_create(linhas)

    def _medir(self, api: Any) -> tuple[int, int, int]:
        """(leituras do `Config`, consultas ao banco, linhas que a trilha devolve) de uma requisição do Controle."""
        cache.clear()
        with (
            mock.patch.object(visibilidade_ano, "get_cfg", wraps=visibilidade_ano.get_cfg) as leituras,
            CaptureQueriesContext(connection) as consultas,
        ):
            resposta = api.get(URL, {"page_size": 100})
        assert resposta.status_code == 200, resposta.data
        return leituras.call_count, len(consultas), resposta.data["count"]

    def test_leituras_e_consultas_nao_crescem_com_as_linhas_de_exclusao(self, cenario, settings):
        dat = cenario.personas["dat"]
        api = cliente(cenario.personas["controle"])
        ligar(settings)
        with hoje(*HOJE):
            self._apagados_correntes(dat, 3, a_partir_de=0)
            leituras_poucas, consultas_poucas, linhas_poucas = self._medir(api)
            self._apagados_correntes(dat, 60, a_partir_de=100)
            leituras_muitas, consultas_muitas, linhas_muitas = self._medir(api)
        assert linhas_muitas - linhas_poucas == 60, "a trilha de fato leu as 60 linhas novas"
        assert leituras_muitas == leituras_poucas
        assert consultas_muitas == consultas_poucas
