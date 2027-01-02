"""
Virada de ano, ajustes B (A8 da revisão do #2509; decisão de Matheus de 29/12/2026): a aba GERAL da Grade (sem `gerencia_id`) mostra quem
tem licença vigente.

A lista de pessoas da aba geral vinha só da participação em evento. Com o interruptor ligado, quem não é do histórico deixa de ver o evento de
dezembro, e a Bia (licença de 15/12/2026 a 31/03/2027, um evento em dezembro) sumia da aba depois do corte, embora a licença dela ainda valha
e continue na lista de licenças, na trilha e na Grade da gerência. Agora a lista é a participação em evento VISÍVEL unida a quem tem bloqueio ou
deslocamento VIGENTE no mês (`q_visivel_vigente`, o mesmo que marca o dia), restrita a quem já era da aba (a participação, de qualquer ano, no papel
da aba): a licença de quem nunca esteve na aba não a faz entrar.

Quem vê tudo (a chave de reserva ligada: o superusuário e o DAT) e o interruptor desligado seguem a consulta de sempre (mesmas pessoas, mesmo SQL).
Hoje, nos testes, é 15/02/2027 (corte padrão 01/02).
"""

# pyright: reportIndexIssue=false, reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportArgumentType=false

from __future__ import annotations

from datetime import date
from typing import Any

from django.core.cache import cache

import pytest

from apps.core.models import AvailabilityBlock, Deslocamento, Participation
from apps.core.tests.factories import UsuarioFactory
from apps.core.tests.virada_agenda_apoio import URL_GRADE, Agenda
from apps.core.tests.virada_apoio import em, fechar_o_historico, hoje
from apps.core.tests.virada_eventos_apoio import HOJE, cliente, desligar, ligar

pytestmark = pytest.mark.django_db

DEZEMBRO = (em(2026, 12, 10, 9), em(2026, 12, 10, 11))
JANEIRO = (em(2027, 1, 12, 9), em(2027, 1, 12, 11))


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


class Mundo:
    """Quem está na aba geral e por quê."""

    def __init__(self) -> None:
        self.agenda = Agenda()
        c = self.agenda.cenario
        self.bia = self._formador("Bia", DEZEMBRO)  # evento em dezembro (histórico) + bloqueio vigente
        self.caio = self._formador("Caio", DEZEMBRO)  # evento em dezembro + deslocamento vigente
        self.dani = self._formador("Dani", DEZEMBRO)  # evento em dezembro + licença que JÁ ACABOU (histórico)
        self.fabio = self._formador("Fabio", JANEIRO)  # evento visível em janeiro, sem licença
        self.eva = UsuarioFactory()  # licença vigente, mas nunca esteve na aba (nenhum evento de formador)
        AvailabilityBlock.objects.create(
            usuario=self.bia,
            created_by=self.bia,
            inicio=em(2026, 12, 15, 8),
            fim=em(2027, 3, 31, 18),
            tipo="T",
            motivo="m",
            status="aprovado",
        )
        Deslocamento.objects.create(
            usuario=self.caio, origem="A", destino="B", start_date=date(2026, 12, 15), end_date=date(2027, 3, 31)
        )
        AvailabilityBlock.objects.create(
            usuario=self.dani,
            created_by=self.dani,
            inicio=em(2026, 12, 15, 8),
            fim=em(2026, 12, 20, 18),
            tipo="T",
            motivo="m",
            status="aprovado",
        )
        AvailabilityBlock.objects.create(
            usuario=self.eva,
            created_by=self.eva,
            inicio=em(2026, 12, 15, 8),
            fim=em(2027, 3, 31, 18),
            tipo="T",
            motivo="m",
            status="aprovado",
        )
        self.personas = c.personas

    def _formador(self, nome: str, quando: Any) -> Any:
        c = self.agenda.cenario
        usuario = UsuarioFactory(first_name=nome)
        evento = c.evento(c.autor, quando, "aprovado")
        Participation.objects.create(solicitacao=evento, usuario=usuario, role="FORMADOR")
        return usuario

    def pessoas(self, persona: str, ano: int, mes: int, papel: str = "FORMADOR") -> set[int]:
        resposta = cliente(self.personas[persona]).get(URL_GRADE, {"year": ano, "month": mes, "role": papel})
        assert resposta.status_code == 200, resposta.content
        return {p["id"] for p in resposta.data["people"]}


@pytest.fixture
def mundo() -> Mundo:
    return Mundo()


MESES_DA_LICENCA = [(2026, 12), (2027, 1), (2027, 2), (2027, 3)]


def _ligado(settings: Any, estado: str) -> None:
    """O interruptor ligado, com a chave de reserva ligada ou desligada."""
    if estado == "chave_ligada":
        ligar(settings)
    else:
        settings.VIRADA_DE_ANO_ATIVA = True
        fechar_o_historico()


@pytest.mark.parametrize("estado", ["chave_ligada", "chave_desligada"])
@pytest.mark.parametrize(("ano", "mes"), MESES_DA_LICENCA)
def test_quem_tem_licenca_vigente_aparece_na_aba_geral_mesmo_sem_evento_visivel(settings, mundo, estado, ano, mes):
    _ligado(settings, estado)
    with hoje(*HOJE):
        listadas = mundo.pessoas("controle", ano, mes)
    assert {
        mundo.bia.pk,
        mundo.caio.pk,
    } <= listadas, "a licença que ainda vale mantém a pessoa na aba (bloqueio e deslocamento)"
    assert mundo.dani.pk not in listadas, "a licença que já acabou, com o evento de histórico escondido: some"
    assert mundo.eva.pk not in listadas, "a licença de quem nunca esteve na aba não a faz entrar"


@pytest.mark.parametrize("estado", ["chave_ligada", "chave_desligada"])
def test_fora_do_mes_da_licenca_a_pessoa_nao_entra(settings, mundo, estado):
    _ligado(settings, estado)
    with hoje(*HOJE):
        listadas = mundo.pessoas("controle", 2027, 4)
    assert mundo.bia.pk not in listadas and mundo.caio.pk not in listadas


def test_quem_ja_estava_pelo_evento_visivel_continua_na_aba(settings, mundo):
    ligar(settings)
    with hoje(*HOJE):
        assert mundo.fabio.pk in mundo.pessoas("controle", 2027, 1)


def test_com_a_chave_ligada_o_dat_e_o_superusuario_veem_todos_pelo_evento(settings, mundo):
    """Quem vê tudo segue a consulta de sempre: Bia, Caio e Dani estão na aba pelo evento de dezembro (visível para eles)."""
    ligar(settings)
    with hoje(*HOJE):
        for persona in ("dat", "superusuario"):
            listadas = mundo.pessoas(persona, 2026, 12)
            assert {mundo.bia.pk, mundo.caio.pk, mundo.dani.pk} <= listadas
            assert mundo.eva.pk not in listadas


def test_com_a_chave_desligada_o_dat_recebe_o_que_o_controle_recebe(settings, mundo):
    settings.VIRADA_DE_ANO_ATIVA = True
    fechar_o_historico()
    with hoje(*HOJE):
        for ano, mes in MESES_DA_LICENCA:
            assert mundo.pessoas("dat", ano, mes) == mundo.pessoas("controle", ano, mes)


def test_desligado_a_aba_e_a_de_sempre(settings, mundo):
    """Interruptor desligado: as mesmas pessoas de antes (a participação em evento de qualquer ano), e a licença sozinha não põe ninguém."""
    desligar(settings)
    with hoje(*HOJE):
        listadas = mundo.pessoas("controle", 2027, 2)
    assert {mundo.bia.pk, mundo.caio.pk, mundo.dani.pk, mundo.fabio.pk} <= listadas
    assert mundo.eva.pk not in listadas


@pytest.mark.parametrize("papel", ["COORDENADOR"])
def test_a_aba_de_coordenadores_nao_ganha_formador_so_por_licenca(settings, mundo, papel):
    """A união é no papel da aba: o formador com licença não vira coordenador."""
    ligar(settings)
    with hoje(*HOJE):
        assert mundo.bia.pk not in mundo.pessoas("controle", 2027, 2, papel)
