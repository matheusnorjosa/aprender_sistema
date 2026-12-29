"""
Virada de ano, ajustes B (A2 da revisão do #2509; decisão de Matheus de 29/12/2026): o PISO do início do bloqueio e do deslocamento.

Com a regra da licença que ainda vale (`q_visivel_vigente`), quem não é do histórico podia criar uma licença que começa em 01/01/2020, ou
em 1901, desde que termine no corrente. Agora, com o interruptor LIGADO e para quem NÃO é do histórico (`ve_historico` falso):

- na criação e na edição o início não pode ser anterior a 01/01 do ano anterior ao primeiro ano visível (depois do corte de 04/01/2027, o
  piso é 01/01/2026; na carência de janeiro de 2027 o primeiro ano visível é 2026, e o piso é 01/01/2025);
- na edição de um registro cujo início já é anterior ao primeiro ano visível, o início só pode ficar IGUAL ou ir para a FRENTE, nunca
  para trás;
- a recusa é a de sempre (400 `historico_so_o_dat_grava`, "O histórico está fechado.") no campo do início (`inicio`, `start_date`).

Quem é do histórico (a chave de reserva ligada: o superusuário e o DAT) não tem piso. Desligado (variável ou `ativo`), nada é recusado.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportArgumentType=false

from __future__ import annotations

from datetime import date
from typing import Any

from django.core.cache import cache

import pytest

from apps.core.models import AvailabilityBlock, Deslocamento
from apps.core.tests.test_virada_vigente import DESLIGADOS, LIGADOS, TIPOS, Tipo, _detalhe
from apps.core.tests.virada_agenda_apoio import Agenda
from apps.core.tests.virada_apoio import em, hoje
from apps.core.tests.virada_eventos_apoio import HOJE, cliente

pytestmark = pytest.mark.django_db

MENSAGEM = "O histórico está fechado."
CARENCIA = (2027, 1, 2)  # antes do corte (01/02): o primeiro ano visível é 2026 e o piso, 01/01/2025


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def agenda() -> Agenda:
    return Agenda()


porTipo = pytest.mark.parametrize("tipo", list(TIPOS.values()), ids=list(TIPOS))
porLigado = pytest.mark.parametrize("estado", list(LIGADOS))
porDesligado = pytest.mark.parametrize("estado", list(DESLIGADOS))


def _quando(tipo: Tipo, ano: int, mes: int, dia: int, hora: int = 9) -> Any:
    return em(ano, mes, dia, hora) if tipo.nome == "bloqueio" else date(ano, mes, dia)


FIM = (2027, 3, 31)  # a licença termina no corrente: nunca é histórica


def _registro(tipo: Tipo, agenda: Agenda, inicio: tuple[int, int, int]) -> Any:
    """Uma licença do formador que começa em `inicio` e termina em 31/03/2027."""
    ini, fim = _quando(tipo, *inicio), _quando(tipo, *FIM, 18)
    if tipo.nome == "bloqueio":
        return AvailabilityBlock.objects.create(
            usuario=agenda.formador,
            created_by=agenda.formador,
            inicio=ini,
            fim=fim,
            tipo="T",
            motivo="m",
            status="aprovado",
        )
    return Deslocamento.objects.create(
        usuario=agenda.formador, origem="Origem", destino="Destino", start_date=ini, end_date=fim
    )


def _criar(tipo: Tipo, agenda: Agenda, persona: str, inicio: tuple[int, int, int], data: tuple[int, int, int]) -> Any:
    corpo = tipo.corpo(_quando(tipo, *inicio), _quando(tipo, *FIM, 18))
    with hoje(*data):
        return cliente(agenda.personas[persona]).post(tipo.url, corpo, format="json")


def _editar(
    tipo: Tipo, agenda: Agenda, persona: str, alvo: Any, inicio: tuple[int, int, int], data: tuple[int, int, int]
) -> Any:
    with hoje(*data):
        return cliente(agenda.personas[persona]).patch(
            _detalhe(tipo, alvo.pk), {tipo.campo: _quando(tipo, *inicio).isoformat()}, format="json"
        )


def _recusada(tipo: Tipo, resposta: Any) -> None:
    assert resposta.status_code == 400, resposta.data
    assert resposta.data["code"] == "historico_so_o_dat_grava"
    assert resposta.data["errors"] == {tipo.campo: [MENSAGEM]}


# ---------------------------------------------------------------------------------------------------------------
# Criação: o piso e as bordas (31/12 do ano antes do piso e 01/01 do piso)
# ---------------------------------------------------------------------------------------------------------------


class TestCriar:
    @porTipo
    @porLigado
    @pytest.mark.parametrize("persona", ["formador", "controle"])
    def test_antes_do_piso_e_recusado_e_no_dia_do_piso_passa(self, agenda, settings, tipo, estado, persona):
        """Hoje é 15/02/2027: o piso é 01/01/2026. 31/12/2025 é recusado; 01/01/2026 passa."""
        LIGADOS[estado](settings)
        _recusada(tipo, _criar(tipo, agenda, persona, (2025, 12, 31), HOJE))
        assert not tipo.modelo.objects.exists(), "nada foi gravado"
        assert _criar(tipo, agenda, persona, (2026, 1, 1), HOJE).status_code == 201

    @porTipo
    @porLigado
    @pytest.mark.parametrize(("antes", "no_piso"), [((2024, 12, 31), (2025, 1, 1))], ids=["carencia"])
    def test_na_carencia_o_piso_e_um_ano_antes(self, agenda, settings, tipo, estado, antes, no_piso):
        """Em janeiro de 2027 (até o corte) o primeiro ano visível é 2026, e o piso, 01/01/2025."""
        LIGADOS[estado](settings)
        _recusada(tipo, _criar(tipo, agenda, "formador", antes, CARENCIA))
        assert _criar(tipo, agenda, "formador", no_piso, CARENCIA).status_code == 201

    @porTipo
    @pytest.mark.parametrize("persona", ["superusuario", "dat"])
    def test_quem_e_do_historico_nao_tem_piso(self, agenda, settings, tipo, persona):
        LIGADOS["chave_ligada"](settings)
        assert _criar(tipo, agenda, persona, (2020, 1, 1), HOJE).status_code == 201

    @porTipo
    @pytest.mark.parametrize("persona", ["superusuario", "dat"])
    def test_com_a_chave_desligada_nem_o_dat_nem_o_superusuario_escapam_do_piso(self, agenda, settings, tipo, persona):
        LIGADOS["chave_desligada"](settings)
        _recusada(tipo, _criar(tipo, agenda, persona, (2020, 1, 1), HOJE))

    @porTipo
    @porDesligado
    @pytest.mark.parametrize("persona", ["formador", "controle", "dat"])
    def test_desligado_nao_recusa_nada(self, agenda, settings, tipo, estado, persona):
        DESLIGADOS[estado](settings)
        assert _criar(tipo, agenda, persona, (2020, 1, 1), HOJE).status_code == 201


# ---------------------------------------------------------------------------------------------------------------
# Edição: o piso vale para o início que mudou; o que já começava no histórico só vai para a frente
# ---------------------------------------------------------------------------------------------------------------


class TestEditar:
    @porTipo
    @porLigado
    @pytest.mark.parametrize("persona", ["formador", "controle"])
    def test_licenca_do_corrente_nao_volta_para_antes_do_piso(self, agenda, settings, tipo, estado, persona):
        """A licença começa em 10/01/2027 (não é anterior ao primeiro ano visível): vale o piso. 31/12/2025 é recusado, 01/01/2026 passa."""
        alvo = _registro(tipo, agenda, (2027, 1, 10))
        LIGADOS[estado](settings)
        _recusada(tipo, _editar(tipo, agenda, persona, alvo, (2025, 12, 31), HOJE))
        assert _editar(tipo, agenda, persona, alvo, (2026, 1, 1), HOJE).status_code == 200

    @porTipo
    @porLigado
    @pytest.mark.parametrize("persona", ["formador", "controle"])
    def test_o_que_ja_comeca_no_historico_so_vai_para_a_frente_ou_fica(self, agenda, settings, tipo, estado, persona):
        """Começa em 01/03/2026 (antes do primeiro ano visível, depois do piso): para a frente e igual passam; para trás é recusado,
        mesmo dentro do piso."""
        alvo = _registro(tipo, agenda, (2026, 3, 1))
        LIGADOS[estado](settings)
        _recusada(tipo, _editar(tipo, agenda, persona, alvo, (2026, 2, 28), HOJE))
        assert _editar(tipo, agenda, persona, alvo, (2026, 3, 1), HOJE).status_code == 200, "igual"
        assert _editar(tipo, agenda, persona, alvo, (2026, 3, 2), HOJE).status_code == 200, "para a frente"
        _recusada(tipo, _editar(tipo, agenda, persona, alvo, (2026, 3, 1), HOJE))

    @porTipo
    @porLigado
    def test_a_licenca_antiga_abaixo_do_piso_pode_ser_editada_sem_mexer_no_inicio(self, agenda, settings, tipo, estado):
        """O registro que já começava abaixo do piso (de antes desta regra): o início igual passa, para a frente passa, para trás não."""
        alvo = _registro(tipo, agenda, (2025, 6, 1))
        LIGADOS[estado](settings)
        assert _editar(tipo, agenda, "formador", alvo, (2025, 6, 1), HOJE).status_code == 200, "o mesmo início"
        assert _editar(tipo, agenda, "formador", alvo, (2025, 6, 2), HOJE).status_code == 200, "para a frente"
        _recusada(tipo, _editar(tipo, agenda, "formador", alvo, (2025, 5, 31), HOJE))

    @porTipo
    @pytest.mark.parametrize("persona", ["superusuario", "dat"])
    def test_quem_e_do_historico_edita_sem_piso(self, agenda, settings, tipo, persona):
        alvo = _registro(tipo, agenda, (2026, 3, 1))
        LIGADOS["chave_ligada"](settings)
        assert _editar(tipo, agenda, persona, alvo, (2020, 1, 1), HOJE).status_code == 200

    @porTipo
    @porDesligado
    def test_desligado_nao_recusa_nada(self, agenda, settings, tipo, estado):
        alvo = _registro(tipo, agenda, (2026, 3, 1))
        DESLIGADOS[estado](settings)
        assert _editar(tipo, agenda, "formador", alvo, (2020, 1, 1), HOJE).status_code == 200

    @porTipo
    @porLigado
    def test_o_corpo_inteiro_com_o_mesmo_inicio_nao_e_recusado(self, agenda, settings, tipo, estado):
        """A tela de correção manda o corpo inteiro: o início que já estava, mesmo abaixo do piso, não conta como mudança."""
        alvo = _registro(tipo, agenda, (2025, 6, 1))
        LIGADOS[estado](settings)
        corpo = tipo.corpo(_quando(tipo, 2025, 6, 1), _quando(tipo, 2027, 4, 15, 18))
        with hoje(*HOJE):
            resposta = cliente(agenda.personas["formador"]).patch(_detalhe(tipo, alvo.pk), corpo, format="json")
        assert resposta.status_code == 200, resposta.data
