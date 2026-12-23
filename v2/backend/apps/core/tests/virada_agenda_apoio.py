"""
Apoio dos testes de agenda da virada de ano (PR 3 de 7): o formador com bloqueios e deslocamentos de 2026 e de 2027 no
ESCOPO de cada persona, e o cliente da API.

Não é arquivo de teste. Os dados moram no escopo do papel de quem lê (o Controle, o DAT e o superusuário veem todos; a
gerente, a coordenadora e a Apoio da gerência do formador veem os dele; o formador vê os próprios), para provar que o "não
vê" vem do ano e não do escopo: com o interruptor desligado a persona vê o de 2026 (o teste confere).
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false

from __future__ import annotations

from datetime import date, datetime
from typing import Any

from apps.core.models import AvailabilityBlock, Deslocamento
from apps.core.tests.virada_apoio import em
from apps.core.tests.virada_eventos_apoio import Cenario

URL_BLOQUEIOS = "/api/availability-blocks/"
URL_DESLOCAMENTOS = "/api/deslocamentos/"
URL_GRADE = "/api/availability/monthly/"

# Quem lê os dados do formador pelo escopo do papel (e quem escreve neles: o dono, e quem delega para ele).
PERSONAS_DO_ESCOPO = ("controle", "gerente", "coordenadora", "apoio", "formador")
QUEM_NAO_E_DO_HISTORICO = PERSONAS_DO_ESCOPO
QUEM_VE_O_HISTORICO = ("superusuario", "dat")
MOTIVO = "motivo-so-do-bloqueio-de-historico"

# nome: (início, fim) em Fortaleza. Histórico em fevereiro de 2027: tudo que começa antes de 01/01/2027, menos o que
# começa em 31/12 e termina em 01/01 ou depois (a cláusula da virada).
BLOQUEIOS: dict[str, tuple[datetime, datetime]] = {
    "de_2025": (em(2025, 6, 10, 9), em(2025, 6, 10, 11)),
    "nov_2026": (em(2026, 11, 10, 9), em(2026, 11, 10, 11)),
    "dez_2026": (em(2026, 12, 10, 9), em(2026, 12, 10, 11)),
    "ultimo_minuto_de_2026": (em(2026, 12, 31, 23, 59), em(2027, 1, 1, 0, 0)),  # acaba às 00h00 de 01/01: ainda cruza
    "fim_de_2026": (em(2026, 12, 31, 20), em(2026, 12, 31, 23, 58)),
    "cruza_a_virada": (em(2026, 12, 31, 22), em(2027, 1, 1, 2)),
    "primeiro_minuto_de_2027": (em(2027, 1, 1, 0, 0), em(2027, 1, 1, 0, 30)),
    "marco_2027": (em(2027, 3, 10, 9), em(2027, 3, 10, 11)),
}
# (início, fim) em datas.
DESLOCAMENTOS: dict[str, tuple[date, date]] = {
    "de_2025": (date(2025, 6, 10), date(2025, 6, 10)),
    "nov_2026": (date(2026, 11, 10), date(2026, 11, 11)),
    "dez_2026": (date(2026, 12, 10), date(2026, 12, 12)),
    "fim_de_2026": (date(2026, 12, 31), date(2026, 12, 31)),
    "cruza_a_virada": (date(2026, 12, 31), date(2027, 1, 1)),
    "primeiro_dia_de_2027": (date(2027, 1, 1), date(2027, 1, 1)),
    "marco_2027": (date(2027, 3, 10), date(2027, 3, 12)),
}
# O que é histórico em 15/02/2027 (corte padrão 01/02).
BLOQUEIOS_DE_HISTORICO = ("de_2025", "nov_2026", "dez_2026", "fim_de_2026")
BLOQUEIOS_CORRENTES = ("ultimo_minuto_de_2026", "cruza_a_virada", "primeiro_minuto_de_2027", "marco_2027")
DESLOCAMENTOS_DE_HISTORICO = ("de_2025", "nov_2026", "dez_2026", "fim_de_2026")
DESLOCAMENTOS_CORRENTES = ("cruza_a_virada", "primeiro_dia_de_2027", "marco_2027")


class Agenda:
    """O formador, quem o enxerga, os bloqueios e os deslocamentos dele."""

    def __init__(self) -> None:
        self.cenario = Cenario()
        self.personas = self.cenario.personas
        self.formador = self.personas["formador"]
        self.bloqueios: dict[str, AvailabilityBlock] = {}
        self.deslocamentos: dict[str, Deslocamento] = {}

    def bloquear(self, nome: str, **extra: Any) -> AvailabilityBlock:
        inicio, fim = BLOQUEIOS[nome]
        bloqueio = AvailabilityBlock.objects.create(
            usuario=self.formador,
            created_by=self.formador,
            inicio=inicio,
            fim=fim,
            tipo="T",
            motivo=MOTIVO,
            status="aprovado",
            **extra,
        )
        self.bloqueios[nome] = bloqueio
        return bloqueio

    def deslocar(self, nome: str, **extra: Any) -> Deslocamento:
        inicio, fim = DESLOCAMENTOS[nome]
        desloc = Deslocamento.objects.create(
            usuario=self.formador,
            origem="CidadeOrigem",
            destino="CidadeDestino",
            start_date=inicio,
            end_date=fim,
            **extra,
        )
        self.deslocamentos[nome] = desloc
        return desloc

    def tudo(self) -> "Agenda":
        for nome in BLOQUEIOS:
            self.bloquear(nome)
        for nome in DESLOCAMENTOS:
            self.deslocar(nome)
        return self

    def ids_de_bloqueios(self, nomes: tuple[str, ...]) -> set[int]:
        return {self.bloqueios[n].pk for n in nomes}

    def ids_de_deslocamentos(self, nomes: tuple[str, ...]) -> set[int]:
        return {self.deslocamentos[n].pk for n in nomes}

    @staticmethod
    def corpo_do_bloqueio(inicio: datetime, fim: datetime, **extra: Any) -> dict[str, Any]:
        return {"inicio": inicio.isoformat(), "fim": fim.isoformat(), "tipo": "T", "motivo": "novo", **extra}

    @staticmethod
    def corpo_do_deslocamento(inicio: date, fim: date, **extra: Any) -> dict[str, Any]:
        return {
            "origem": "Cidade A",
            "destino": "Cidade B",
            "start_date": inicio.isoformat(),
            "end_date": fim.isoformat(),
            **extra,
        }


def inexistente(modelo: Any) -> int:
    """Um id que não existe no `modelo` (com folga, para não bater em nada criado depois)."""
    return (modelo.objects.order_by("-id").values_list("id", flat=True).first() or 0) + 1000
