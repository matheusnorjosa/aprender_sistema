"""
Apoio dos testes de eventos da virada de ano (PR 2 de 7): as personas, os eventos de 2026 e de 2027 no ESCOPO de cada
uma, e o cliente da API.

Não é arquivo de teste. O ponto de cada evento estar no escopo do papel é provar que o "não vê" vem do ano, não do
escopo: com o interruptor desligado a persona vê o evento de 2026 (o teste confere), e ligado ela deixa de ver.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false

from __future__ import annotations

from datetime import datetime
from typing import Any

from rest_framework.test import APIClient

from apps.core.models import Gerencia, Participation, Solicitacao, Usuario
from apps.core.tests.factories import (
    GerenciaFactory,
    MunicipioFactory,
    ProjetoFactory,
    SolicitacaoFactory,
    TipoEventoFactory,
    UsuarioFactory,
    com_pacote_do_controle,
    com_pacote_do_dat,
    com_papel,
)
from apps.core.tests.virada_apoio import em, fechar_o_historico, gravar_config

# A data do "hoje" da maioria dos testes: depois do corte padrão (01/02), com 2027 como ano vigente.
HOJE = (2027, 2, 15)

# (início, fim) de cada tipo de evento do cenário, em Fortaleza.
DEZEMBRO = (em(2026, 12, 10, 9), em(2026, 12, 10, 11))
NOVEMBRO = (em(2026, 11, 10, 9), em(2026, 11, 10, 11))
ATUAL = (em(2027, 3, 10, 9), em(2027, 3, 10, 11))
CRUZA_A_VIRADA = (em(2026, 12, 31, 22), em(2027, 1, 1, 2))

PERSONAS_DA_LISTA = (
    "superusuario",
    "dat",
    "controle",
    "gerente_superintendencia",
    "gerente",
    "apoio",
    "coordenadora",
    "sem_papel",
)
PERSONAS_DE_MEUS_EVENTOS = (
    "superusuario",
    "dat",
    "controle",
    "gerente",
    "apoio",
    "formador",
    "coordenadora",
    "sem_papel",
)
QUEM_VE_O_HISTORICO = ("superusuario", "dat")


def cliente(usuario: Usuario) -> APIClient:
    api = APIClient()
    api.force_authenticate(usuario)
    return api


def ids(resposta: Any) -> set[int]:
    """Os ids de uma lista da API (paginada ou não)."""
    assert resposta.status_code == 200, resposta.data
    corpo = resposta.data
    linhas = corpo["results"] if isinstance(corpo, dict) and "results" in corpo else corpo
    return {linha["id"] for linha in linhas}


def sem_resultado(resposta: Any) -> tuple[int, Any]:
    """O par (status, corpo) de uma resposta, para comparar duas respostas entre si."""
    return resposta.status_code, resposta.data


class Cenario:
    """As personas e os eventos. Cada evento mora no escopo do papel da persona que o lê."""

    def __init__(self) -> None:
        self.g1, _ = Gerencia.objects.get_or_create(
            nome="SUPERINTENDENCIA", defaults={"nome_setor": "Superintendência", "ativo": True}
        )
        self.g_a = GerenciaFactory(pergunta_avaliar_formador=False)
        self.projeto_super = ProjetoFactory(super=True, gerencia=self.g1)
        self.projeto_a = ProjetoFactory(gerencia=self.g_a)
        self.municipio = MunicipioFactory()
        self.tipo = TipoEventoFactory(nome="Reunião da virada")
        self.autor = self._com_papel(UsuarioFactory(), "COORDENADOR", self.g_a)
        self.personas: dict[str, Usuario] = {
            "superusuario": UsuarioFactory(is_superuser=True),
            "dat": self._pacote(UsuarioFactory(), com_pacote_do_dat),
            "controle": self._pacote(UsuarioFactory(), com_pacote_do_controle),
            "gerente_superintendencia": self._com_papel(UsuarioFactory(), "GERENTE", self.g1),
            "gerente": self._com_papel(UsuarioFactory(), "GERENTE", self.g_a),
            "apoio": self._com_papel(UsuarioFactory(), "APOIO", self.g_a),
            "formador": self._com_papel(UsuarioFactory(), "FORMADOR", self.g_a),
            "coordenadora": self._com_papel(UsuarioFactory(), "COORDENADOR", self.g_a),
            "sem_papel": UsuarioFactory(),
        }

    @staticmethod
    def _com_papel(usuario: Usuario, papel: str, gerencia: Gerencia) -> Usuario:
        com_papel(usuario, papel, gerencia)
        return usuario

    @staticmethod
    def _pacote(usuario: Usuario, pacote: Any) -> Usuario:
        pacote(usuario)
        return usuario

    def evento(
        self, autor: Usuario, quando: tuple[datetime, datetime], status: str, projeto: Any = None, **extra: Any
    ) -> Solicitacao:
        return SolicitacaoFactory(
            usuario=autor,
            projeto=projeto or self.projeto_super,
            municipio=self.municipio,
            tipo_evento=self.tipo,
            inicio=quando[0],
            fim=quando[1],
            status=status,
            **extra,
        )

    def eventos(self, persona: str, como: str = "lista") -> dict[str, Solicitacao]:
        """Os eventos que o ESCOPO do papel da `persona` alcança, por nome.

        `lista` é o escopo de `/api/solicitacoes/` (o global vê tudo; a gestora, a gerência; a Apoio, o aprovado da
        gerência; a coordenadora e quem não tem papel, os próprios). `meus` é o de `/api/me/events/`, que não dá a visão
        global: os próprios, a gerência da gestora, o aprovado da Apoio e o em que a pessoa participa.
        """
        proprios = persona in ("coordenadora", "sem_papel") or (
            como == "meus" and persona not in ("gerente", "apoio", "formador")
        )
        autor = self.personas[persona] if proprios else self.autor
        projeto = self.projeto_a if persona in ("gerente", "apoio", "formador", "coordenadora", "sem_papel") else None
        so_aprovados = persona in ("apoio", "formador")
        quais = {
            "dez_aprovado": (DEZEMBRO, "aprovado"),
            "dez_pendente": (DEZEMBRO, "pendente"),
            "dez_reprovado": (DEZEMBRO, "reprovado"),
            "nov_aprovado": (NOVEMBRO, "aprovado"),
            "atual_aprovado": (ATUAL, "aprovado"),
            "atual_pendente": (ATUAL, "pendente"),
            "cruza_a_virada": (CRUZA_A_VIRADA, "aprovado"),
        }
        eventos: dict[str, Solicitacao] = {}
        for nome, (quando, status) in quais.items():
            if so_aprovados and status != "aprovado":
                continue
            eventos[nome] = self.evento(autor, quando, status, projeto)
        if persona == "formador":
            for evento in eventos.values():
                Participation.objects.create(solicitacao=evento, usuario=self.personas["formador"], role="FORMADOR")
        return eventos


def historico(eventos: dict[str, Solicitacao]) -> set[int]:
    """Os ids do que é histórico em fevereiro de 2027: dezembro e novembro de 2026 (a cláusula da virada fica fora)."""
    return {e.id for nome, e in eventos.items() if nome.startswith(("dez_", "nov_"))}


def corrente(eventos: dict[str, Solicitacao]) -> set[int]:
    return {e.id for nome, e in eventos.items() if nome.startswith(("atual_", "cruza_"))}


def ligar(settings: Any) -> None:
    """Os dois níveis do interruptor ligados (variável de ambiente e `ativo` no Config), com a chave de reserva do
    histórico LIGADA (a regra de antes: o superusuário e o DAT leem e escrevem o histórico)."""
    settings.VIRADA_DE_ANO_ATIVA = True
    gravar_config(ativo=True, historico_liberada=True)


def ligar_com_o_historico_fechado(settings: Any) -> None:
    """Os dois níveis ligados e a chave de reserva DESLIGADA: o estado de produção (histórico escondido de todos)."""
    settings.VIRADA_DE_ANO_ATIVA = True
    fechar_o_historico()


def desligar(settings: Any) -> None:
    settings.VIRADA_DE_ANO_ATIVA = False


def inexistente() -> int:
    """Um id de solicitação que não existe."""
    return (Solicitacao.objects.order_by("-id").values_list("id", flat=True).first() or 0) + 1000
