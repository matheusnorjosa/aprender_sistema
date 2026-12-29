"""
Virada de ano, ajustes A (R1 e N1 do #2501): o `check` e o `check-many` não devolvem a ocupação do histórico.

Antes, quem não é do histórico reconstruía o calendário de 2025 e 2026 pelo `check` (91 chamadas por pessoa): a resposta
traz `ok: false`, o código e o título do conflito, e o `pendentes` do `check-many` traz o intervalo exato do pendente
escondido. A correção: uma janela que `historico_so_leitura(user, inicio, fim)` já considera histórica (criar e editar um
evento para ela dão 400) recebe, em `check` e `check-many`, a MESMA recusa fixa da escrita (400 `historico_so_o_dat_grava`,
"O histórico está fechado."), nunca `ok: true` com lista vazia. O choque segue inteiro para as janelas que a pessoa pode
gravar (as do corrente e a cláusula de 31/12), mascarado como já era.

- o `errors` do 400 segue o formato dos outros pontos (`{"field": "inicio"}`): o formato é do PR de ajustes B;
- `pendentes` não devolve o evento pendente que o ANO esconde (o que o escopo esconde segue como `oculto`);
- os dois estados da chave de reserva e os dois estados do interruptor desligado.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportOptionalMemberAccess=false, reportArgumentType=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false

from __future__ import annotations

from datetime import datetime
from typing import Any

from django.core.cache import cache

import pytest

from apps.core.models import AvailabilityBlock, Participation
from apps.core.tests.virada_apoio import em, gravar_config, hoje
from apps.core.tests.virada_eventos_apoio import (
    HOJE,
    Cenario,
    cliente,
    desligar,
    ligar,
    ligar_com_o_historico_fechado,
)

pytestmark = pytest.mark.django_db

URL_CHECK = "/api/availability/check/"
URL_CHECK_MANY = "/api/availability/check-many/"
QUEM_NAO_E_DO_HISTORICO = ["controle", "gerente_superintendencia"]
MENSAGEM = "O histórico está fechado."


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


def _variavel_desligada(settings: Any) -> None:
    desligar(settings)


def _ativo_falso(settings: Any) -> None:
    settings.VIRADA_DE_ANO_ATIVA = True
    gravar_config(ativo=False)


LIGADOS = {"chave_ligada": ligar, "chave_desligada": ligar_com_o_historico_fechado}
DESLIGADOS = {"variavel_desligada": _variavel_desligada, "ativo_falso": _ativo_falso}
porLigado = pytest.mark.parametrize("estado", list(LIGADOS))
porDesligado = pytest.mark.parametrize("estado", list(DESLIGADOS))
porRota = pytest.mark.parametrize("rota", ["check", "check-many"])


class Mundo:
    def __init__(self) -> None:
        self.cenario = Cenario()
        self.formador = self.cenario.personas["formador"]

    def aprovado(self, quando: tuple[datetime, datetime], **extra: Any) -> Any:
        evento = self.cenario.evento(self.cenario.autor, quando, "aprovado", self.cenario.projeto_super, **extra)
        Participation.objects.create(solicitacao=evento, usuario=self.formador, role="FORMADOR")
        return evento

    def pendente(self, quando: tuple[datetime, datetime], projeto: Any = None) -> Any:
        evento = self.cenario.evento(self.cenario.autor, quando, "pendente", projeto or self.cenario.projeto_super)
        Participation.objects.create(solicitacao=evento, usuario=self.formador, role="FORMADOR")
        return evento

    def bloqueio(self, inicio: datetime, fim: datetime, tipo: str = "T") -> AvailabilityBlock:
        return AvailabilityBlock.objects.create(
            usuario=self.formador, inicio=inicio, fim=fim, tipo=tipo, status="aprovado"
        )

    def chamar(self, persona: str, rota: str, inicio: str, fim: str, **extra: Any) -> Any:
        api = cliente(self.cenario.personas[persona])
        if rota == "check":
            return api.get(URL_CHECK, {"usuario_id": self.formador.pk, "inicio": inicio, "fim": fim, **extra})
        corpo = {"usuarios_ids": [self.formador.pk], "inicio": inicio, "fim": fim, **extra}
        return api.post(URL_CHECK_MANY, corpo, format="json")

    @staticmethod
    def conflitos(resposta: Any, rota: str) -> list[dict[str, Any]]:
        corpo = resposta.data if rota == "check" else resposta.data["results"][0]
        return corpo["conflicts"]


@pytest.fixture
def mundo() -> Mundo:
    return Mundo()


def _iso(quando: datetime) -> str:
    return quando.isoformat()


def _codigo(conflito: dict[str, Any]) -> str:
    return str(conflito["code"])


# janelas pedidas (em Fortaleza)
HISTORICA = (em(2026, 12, 10, 9), em(2026, 12, 10, 11))
HISTORICA_DE_2025 = (em(2025, 6, 10, 9), em(2025, 6, 10, 11))
ACABA_EM_31_12 = (em(2026, 12, 31, 0, 0), em(2026, 12, 31, 23, 59))
CRUZA_A_VIRADA = (em(2026, 12, 31, 22), em(2027, 1, 1, 2))
COMECA_EM_31_12 = (em(2026, 12, 31, 0, 0), em(2027, 1, 1, 0, 1))
CORRENTE = (em(2027, 3, 10, 9), em(2027, 3, 10, 11))


class TestJanelaDeHistoricoERecusada:
    @porRota
    @porLigado
    @pytest.mark.parametrize("persona", QUEM_NAO_E_DO_HISTORICO)
    @pytest.mark.parametrize("janela", [HISTORICA, HISTORICA_DE_2025, ACABA_EM_31_12], ids=["dez", "2025", "31_12"])
    def test_quem_nao_e_do_historico_leva_o_400_da_escrita(self, mundo, settings, rota, estado, persona, janela):
        mundo.aprovado(janela)  # o histórico tem ocupação de verdade: a recusa não pode ser "livre" nem "ocupado"
        LIGADOS[estado](settings)
        with hoje(*HOJE):
            resposta = mundo.chamar(persona, rota, _iso(janela[0]), _iso(janela[1]))
        assert resposta.status_code == 400, resposta.data
        assert resposta.data["code"] == "historico_so_o_dat_grava"
        assert resposta.data["detail"] == MENSAGEM
        assert resposta.data["errors"] == {
            "field": "inicio"
        }, "o formato é o dos outros pontos (A1 é do PR de ajustes B)"
        assert "ok" not in resposta.data and "results" not in resposta.data, "nunca `ok` nem lista vazia"

    @porRota
    @pytest.mark.parametrize("persona", QUEM_NAO_E_DO_HISTORICO)
    def test_a_resposta_e_a_mesma_com_ou_sem_ocupacao_no_historico(self, mundo, settings, rota, persona):
        """O 400 não diz se há alguém ocupado: janela vazia e janela ocupada dão a resposta idêntica."""
        mundo.aprovado(HISTORICA)
        mundo.bloqueio(*HISTORICA_DE_2025)
        ligar_com_o_historico_fechado(settings)
        with hoje(*HOJE):
            ocupada = mundo.chamar(persona, rota, _iso(HISTORICA[0]), _iso(HISTORICA[1]))
            bloqueada = mundo.chamar(persona, rota, _iso(HISTORICA_DE_2025[0]), _iso(HISTORICA_DE_2025[1]))
            vazia = mundo.chamar(persona, rota, _iso(em(2025, 1, 5, 9)), _iso(em(2025, 1, 5, 11)))
        assert ocupada.status_code == bloqueada.status_code == vazia.status_code == 400
        assert ocupada.content == bloqueada.content == vazia.content

    @porRota
    def test_a_janela_em_utc_e_lida_no_dia_de_fortaleza(self, mundo, settings, rota):
        """`2026-12-31T23:00Z` é 20h de 31/12 em Fortaleza e o fim, 02h do 01/01 em UTC, 23h do mesmo dia: histórico (em UTC
        parece cruzar a virada, em Fortaleza não)."""
        ligar_com_o_historico_fechado(settings)
        with hoje(*HOJE):
            resposta = mundo.chamar("controle", rota, "2026-12-31T23:00:00+00:00", "2027-01-01T02:00:00+00:00")
        assert resposta.status_code == 400, resposta.data
        assert resposta.data["code"] == "historico_so_o_dat_grava"

    @porRota
    @porLigado
    @pytest.mark.parametrize("persona", [*QUEM_NAO_E_DO_HISTORICO, "dat"])
    def test_janela_que_comeca_antes_de_31_12_e_termina_em_2027_leva_o_400_do_evento(
        self, mundo, settings, rota, estado, persona
    ):
        """A regra do `check` é a do EVENTO (início): a janela de 20/12 a 05/01 é de histórico para criar um evento, mesmo que um
        bloqueio igual a ela ainda valesse (a regra do bloqueio e do deslocamento olha o fim e a aceitaria). O 400 tem de sair.
        """
        janela = (em(2026, 12, 20, 9), em(2027, 1, 5, 18))
        mundo.aprovado((em(2026, 12, 28, 9), em(2027, 1, 5, 18)))
        LIGADOS[estado](settings)
        with hoje(*HOJE):
            resposta = mundo.chamar(persona, rota, _iso(janela[0]), _iso(janela[1]))
            ao_criar = cliente(mundo.cenario.personas["controle"]).post(
                "/api/availability-blocks/",
                {"inicio": _iso(janela[0]), "fim": _iso(janela[1]), "tipo": "T", "motivo": "x"},
                format="json",
            )
        if persona == "dat" and estado == "chave_ligada":
            assert resposta.status_code == 200, resposta.data
            return
        assert resposta.status_code == 400, resposta.data
        assert resposta.data["code"] == "historico_so_o_dat_grava"
        assert resposta.data["errors"] == {"field": "inicio"}
        assert ao_criar.status_code == 201, "o bloqueio de 20/12 a 05/01 ainda vale (regra do fim): criar é permitido"

    @porRota
    def test_o_corte_e_o_dia_da_recusa(self, mundo, settings, rota):
        ligar_com_o_historico_fechado(settings)
        with hoje(2027, 1, 31, 23, 59):  # carência: dezembro ainda vale
            na_carencia = mundo.chamar("controle", rota, _iso(HISTORICA[0]), _iso(HISTORICA[1]))
        with hoje(2027, 2, 1, 0, 0):
            no_corte = mundo.chamar("controle", rota, _iso(HISTORICA[0]), _iso(HISTORICA[1]))
        assert na_carencia.status_code == 200, na_carencia.data
        assert no_corte.status_code == 400, no_corte.data

    @porRota
    @porLigado
    @pytest.mark.parametrize("persona", ["dat", "superusuario"])
    def test_o_dat_e_o_superusuario_so_leem_o_historico_com_a_chave_ligada(
        self, mundo, settings, rota, estado, persona
    ):
        evento = mundo.aprovado(HISTORICA)
        LIGADOS[estado](settings)
        with hoje(*HOJE):
            resposta = mundo.chamar(persona, rota, _iso(HISTORICA[0]), _iso(HISTORICA[1]))
        if estado == "chave_ligada":
            assert resposta.status_code == 200, resposta.data
            assert [c["ref_id"] for c in mundo.conflitos(resposta, rota)] == [evento.pk], "a resposta de hoje, inteira"
        else:
            assert resposta.status_code == 400, resposta.data
            assert resposta.data["code"] == "historico_so_o_dat_grava"

    @porRota
    @porDesligado
    @pytest.mark.parametrize("persona", ["controle", "dat"])
    def test_desligado_a_resposta_e_a_de_hoje(self, mundo, settings, rota, estado, persona):
        evento = mundo.aprovado(HISTORICA)
        DESLIGADOS[estado](settings)
        with hoje(*HOJE):
            resposta = mundo.chamar(persona, rota, _iso(HISTORICA[0]), _iso(HISTORICA[1]))
        assert resposta.status_code == 200, resposta.data
        assert [c["ref_id"] for c in mundo.conflitos(resposta, rota)] == [evento.pk]

    @porRota
    def test_a_recusa_vem_antes_de_qualquer_consulta_de_agenda(self, mundo, settings, rota):
        """Quem não é do histórico nem dispara o choque para a janela de histórico (a recusa é anterior)."""
        mundo.aprovado(HISTORICA)
        ligar_com_o_historico_fechado(settings)
        alvo = (
            "apps.core.views_availability.check_conflicts"
            if rota == "check"
            else "apps.core.views_availability.check_conflicts_uncached"
        )
        from unittest import mock

        with hoje(*HOJE), mock.patch(alvo) as choque:
            resposta = mundo.chamar("controle", rota, _iso(HISTORICA[0]), _iso(HISTORICA[1]))
        assert resposta.status_code == 400
        choque.assert_not_called()


class TestJanelaQueAPessoaPodeGravar:
    """O choque segue inteiro para o que ela pode gravar: o corrente e a cláusula de 31/12."""

    @porRota
    @porLigado
    def test_a_janela_do_corrente_segue_inteira(self, mundo, settings, rota, estado):
        evento = mundo.aprovado(CORRENTE)
        LIGADOS[estado](settings)
        with hoje(*HOJE):
            resposta = mundo.chamar("controle", rota, _iso(CORRENTE[0]), _iso(CORRENTE[1]))
        assert resposta.status_code == 200, resposta.data
        (conflito,) = mundo.conflitos(resposta, rota)
        assert conflito["code"] == "X" and conflito["ref_id"] == evento.pk

    @porRota
    @porLigado
    @pytest.mark.parametrize("janela", [CRUZA_A_VIRADA, COMECA_EM_31_12], ids=["cruza", "comeca_em_31_12"])
    def test_a_clausula_de_31_12_abre_e_mascara_o_historico(self, mundo, settings, rota, estado, janela):
        """A janela que começa em 31/12 e termina em 01/01 é a que o criar aceita: o `check` responde, com o histórico
        (um evento e um bloqueio de 31/12) mascarado como no PR 2 e no PR 3, sem `ref_id`, horário, projeto nem cidade.
        """
        evento = mundo.aprovado((em(2026, 12, 31, 20), em(2026, 12, 31, 23, 30)))
        bloqueio = mundo.bloqueio(em(2026, 12, 31, 23, 30), em(2026, 12, 31, 23, 50), "P")
        LIGADOS[estado](settings)
        with hoje(*HOJE):
            resposta = mundo.chamar("controle", rota, _iso(janela[0]), _iso(janela[1]))
        assert resposta.status_code == 200, resposta.data
        por_codigo = {c["code"]: c for c in mundo.conflitos(resposta, rota)}
        assert por_codigo["X"]["ref_id"] is None and por_codigo["P"]["ref_id"] is None
        texto = resposta.content.decode("utf-8")
        assert f'"ref_id": {evento.pk}' not in texto and f'"ref_id": {bloqueio.pk}' not in texto
        assert "31/12" not in texto and mundo.cenario.municipio.nome not in texto

    @porRota
    @porLigado
    def test_a_folga_de_deslocamento_de_um_evento_escondido_sai_mascarada(self, mundo, settings, rota, estado):
        """Janela de 01/01 logo depois de um evento de 31/12 em outra cidade: a folga (D) aponta para o escondido."""
        evento = mundo.aprovado((em(2026, 12, 31, 20), em(2026, 12, 31, 23, 30)))
        LIGADOS[estado](settings)
        with hoje(*HOJE):
            resposta = mundo.chamar("controle", rota, _iso(em(2027, 1, 1, 0, 0)), _iso(em(2027, 1, 1, 2, 0)))
        assert resposta.status_code == 200, resposta.data
        (conflito,) = mundo.conflitos(resposta, rota)
        assert conflito["code"] == "D"
        assert conflito["ref_id"] is None
        assert "min" not in conflito["detail"] and "#" not in conflito["detail"], conflito["detail"]
        assert str(evento.pk) not in resposta.content.decode("utf-8")

    @porRota
    def test_o_titulo_do_bloqueio_escondido_fica_na_mascara_decisao_r5(self, mundo, settings, rota):
        """R5, decidido: o código (T ou P) e o título ("Bloqueio total" ou "parcial") ficam na máscara do que está
        escondido. Só a cláusula de 31/12 chega aqui (o bloqueio que ainda vale não é escondido). Sem id, horário nem dono.
        """
        mundo.bloqueio(em(2026, 12, 31, 8), em(2026, 12, 31, 20), "T")
        mundo.bloqueio(em(2026, 12, 31, 21), em(2026, 12, 31, 23), "P")
        ligar_com_o_historico_fechado(settings)
        with hoje(*HOJE):
            resposta = mundo.chamar("controle", rota, _iso(COMECA_EM_31_12[0]), _iso(COMECA_EM_31_12[1]))
        conflitos = sorted(mundo.conflitos(resposta, rota), key=_codigo)
        assert [(c["code"], c["title"], c["detail"], c["ref_id"]) for c in conflitos] == [
            ("P", "Bloqueio parcial", "Já há um bloqueio nesse horário.", None),
            ("T", "Bloqueio total", "Já há um bloqueio nesse horário.", None),
        ]


class TestPendentesDoCheckMany:
    """`pendentes`: informação só da prévia. O evento pendente que o ANO esconde não sai (trazia o intervalo exato dele)."""

    def _pendentes(self, mundo: Mundo, persona: str, inicio: datetime, fim: datetime) -> list[dict[str, Any]]:
        resposta = mundo.chamar(persona, "check-many", _iso(inicio), _iso(fim))
        assert resposta.status_code == 200, resposta.data
        return resposta.data["results"][0]["pendentes"]

    @porLigado
    def test_o_pendente_de_historico_que_ocupa_o_corrente_nao_aparece(self, mundo, settings, estado):
        # começa em 28/12/2026 (histórico) e acaba em 05/01/2027: ocupa janeiro, que o Controle pode consultar
        mundo.pendente((em(2026, 12, 28, 9), em(2027, 1, 5, 18)))
        LIGADOS[estado](settings)
        with hoje(*HOJE):
            assert self._pendentes(mundo, "controle", em(2027, 1, 2, 10), em(2027, 1, 2, 12)) == []

    def test_o_pendente_de_historico_aparece_para_quem_e_do_historico(self, mundo, settings):
        pendente = mundo.pendente((em(2026, 12, 28, 9), em(2027, 1, 5, 18)))
        ligar(settings)
        with hoje(*HOJE):
            itens = self._pendentes(mundo, "dat", em(2027, 1, 2, 10), em(2027, 1, 2, 12))
        assert [i["ref_id"] for i in itens] == [pendente.pk]

    @porLigado
    def test_o_pendente_que_o_escopo_esconde_segue_como_oculto(self, mundo, settings, estado):
        """O que `scope_solicitacoes` esconde (de outra pessoa) segue só com o horário: o ano não mudou isso."""
        mundo.pendente((em(2027, 1, 2, 9), em(2027, 1, 2, 18)), projeto=mundo.cenario.projeto_a)
        mundo.pendente((em(2026, 12, 28, 9), em(2027, 1, 5, 18)), projeto=mundo.cenario.projeto_a)
        LIGADOS[estado](settings)
        with hoje(*HOJE):
            itens = self._pendentes(mundo, "coordenadora", em(2027, 1, 2, 10), em(2027, 1, 2, 12))
        assert len(itens) == 1 and itens[0].get("oculto") is True, itens

    @porDesligado
    def test_desligado_o_pendente_de_historico_aparece_como_hoje(self, mundo, settings, estado):
        pendente = mundo.pendente((em(2026, 12, 28, 9), em(2027, 1, 5, 18)))
        DESLIGADOS[estado](settings)
        with hoje(*HOJE):
            itens = self._pendentes(mundo, "controle", em(2027, 1, 2, 10), em(2027, 1, 2, 12))
        assert [i["ref_id"] for i in itens] == [pendente.pk]
