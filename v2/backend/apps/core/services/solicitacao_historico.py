"""
AS v2 — Virada de ano (PR 2 de 7): a recusa de escrita sobre o EVENTO de histórico (desenho §4.3, D4).

A visibilidade em si mora em `visibilidade_ano.q_visivel_solicitacao`, aplicada por `scope_solicitacoes`,
`scope_meus_eventos` e pelos leitores de evento. Com a chave de reserva ligada, só o superusuário e o DAT (a classe
HISTÓRICO) veem e escrevem o evento de histórico; os demais, o Controle inclusive, não o veem (decisão de 22/12/2026, depois
das 17h: não há liberação). Com a chave desligada (o padrão, decisão de 23/12/2026) ninguém o vê nem o escreve, nem o
superusuário nem o DAT: a recusa abaixo vale para todos.

- Quem NÃO é do histórico não chega à escrita: o `get_queryset` esconde o evento, e o `get_object` devolve o 404 de um id
  que não existe (a mesma resposta, sem 403 que revele que o id existe).
- Sobra a corrida: a pessoa leu o evento quando ele era corrente, e a data dele mudou (ou o corte passou) antes da trava.
  Sob a trava, sobre a linha relida, `exigir_evento_gravavel` devolve o mesmo 404. Nada é gravado.
- Com a chave de reserva ligada o superusuário e o DAT escrevem; o interruptor desligado não recusa ninguém.
- Criar um evento (ou mover a data de um) para dentro do histórico é recusado a quem não é do histórico: não há objeto a
  achar, então o erro é de validação (`historico_so_o_dat_grava`, o código do contrato, que segue o mesmo), no campo
  `inicio`.

O predicado é um só (`visibilidade_ano.historico_so_leitura`, em Python, para valer também para o que ainda não foi
salvo).

A checagem de agenda (RD-01 a RD-03) lê todos os anos e continua barrando, mas não CONTA o evento nem o bloqueio de
histórico a quem não é do histórico: `ocultar_historico` troca o texto e tira o `ref_id` (o `#id`, o projeto e a cidade
viriam junto; no bloqueio, o horário dele) e, no aviso, o `caso` (diz se o evento escondido é online ou da mesma cidade).
Vale para a consulta (`check`, `check-many`) e para a recusa de criar, editar, aprovar e criar em lote
(`solicitacao_availability.raise_if_blocked`): a sobreposição direta com o histórico ocorre quando o evento novo cruza a
virada ou o de histórico tem vários dias. Os conflitos T e P (bloqueio, PR 3) entram na mesma máscara; o `ref_id` deles é de
outra tabela, e por isso o que se esconde é o par (origem, id). O bloqueio que ainda vale (ajustes A, R2) não entra nela.

Spec: `docs/specs/backend/virada-de-ano.spec.md`.
"""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from dataclasses import replace
from datetime import date, datetime
from typing import TypeVar

from django.http import Http404

from apps.core.exceptions import ValidationAPIError
from apps.core.models import AvailabilityBlock, Solicitacao
from apps.core.services.availability_service import Aviso, Conflict
from apps.core.services.visibilidade_ano import (
    UsuarioOuNulo,
    historico_so_leitura,
    q_visivel_solicitacao,
    q_visivel_vigente,
    ve_historico,
)

_C = TypeVar("_C", bound=Conflict)

# Os códigos de conflito que apontam para um EVENTO (`ref_id` é de `Solicitacao`): X sobreposição, D folga de deslocamento
# e C aviso de choque. T e P (PR 3) apontam para um BLOQUEIO (`ref_id` é de `AvailabilityBlock`, outra tabela: o número de
# um não é o do outro, por isso `ids_de_historico` guarda a origem junto do id).
CODIGOS_DE_EVENTO = frozenset({"X", "D", "C"})
CODIGOS_DE_BLOQUEIO = frozenset({"T", "P"})
ORIGEM_EVENTO = "evento"
ORIGEM_BLOQUEIO = "bloqueio"
TEXTOS_DO_HISTORICO = {
    "X": "Já há um compromisso aprovado nesse horário.",
    "D": "Já há um compromisso aprovado perto desse horário, e o intervalo entre cidades é curto demais.",
    "C": "Já há um compromisso aprovado nesse horário.",
    "T": "Já há um bloqueio nesse horário.",
    "P": "Já há um bloqueio nesse horário.",
}

# O VALOR do código é contrato da API e não muda (`historico_so_o_dat_grava` ficou de antes da chave de reserva); o NOME da constante diz a
# verdade (ajustes B, F9 do #2504): o histórico está fechado para quem não é do histórico, e com a chave desligada nem o DAT grava. A mensagem
# vale para todos: "só o DAT grava" seria falso.
CODIGO_HISTORICO_FECHADO = "historico_so_o_dat_grava"
MENSAGEM_HISTORICO_FECHADO = "O histórico está fechado."


def exigir_evento_gravavel(user: UsuarioOuNulo, evento: Solicitacao) -> None:
    """404 (o de um id que não existe) se o evento é de histórico e `user` não é do histórico.

    Chamada sob a trava, sobre a linha relida: quem nunca viu o evento já levou o 404 do `get_object`; chegar aqui é uma
    corrida (a data do evento mudou, ou o corte passou, entre a leitura e a trava). Nada é gravado.
    """
    if historico_so_leitura(user, evento.inicio, evento.fim):
        raise Http404("Recurso não encontrado.")


def exigir_data_gravavel(
    user: UsuarioOuNulo, inicio: date | datetime | None, fim: date | datetime | None = None, *, campo: str = "inicio"
) -> None:
    """Erro de validação em `campo` se criar o registro (ou levá-lo) para `inicio`/`fim` é escrever em histórico.

    Quem chama passa o valor DEPOIS da mudança: na criação o que veio, na edição o que veio ou o que já estava. `campo` é o
    nome da data no corpo (`inicio` no evento e no bloqueio, `start_date` no deslocamento).
    """
    if historico_so_leitura(user, inicio, fim):
        raise ValidationAPIError(message=MENSAGEM_HISTORICO_FECHADO, field=campo, code=CODIGO_HISTORICO_FECHADO)


type Escondidos = frozenset[tuple[str, int]]


def _origem(code: str) -> str | None:
    """De qual tabela é o `ref_id` do conflito: o número de um bloqueio e o de um evento podem ser iguais."""
    if code in CODIGOS_DE_EVENTO:
        return ORIGEM_EVENTO
    return ORIGEM_BLOQUEIO if code in CODIGOS_DE_BLOQUEIO else None


def ids_de_historico(user: UsuarioOuNulo, itens: Iterable[Conflict]) -> Escondidos:
    """Os eventos e os bloqueios que `itens` citam e são de histórico para `user` (que não os vê), como `(origem, id)`.

    Uma consulta por tabela, só sobre os citados (nenhuma se não há citado dela). Quem é do histórico, e o interruptor
    desligado, não escondem nada: sem consulta.
    """
    if ve_historico(user):
        return frozenset()
    citados: dict[str, set[int]] = {ORIGEM_EVENTO: set(), ORIGEM_BLOQUEIO: set()}
    for item in itens:
        origem = _origem(item.code)
        if origem is not None and item.ref_id is not None:
            citados[origem].add(item.ref_id)
    escondidos: set[tuple[str, int]] = set()
    if citados[ORIGEM_EVENTO]:
        eventos = Solicitacao.objects.filter(pk__in=citados[ORIGEM_EVENTO]).exclude(q_visivel_solicitacao(user))
        escondidos |= {(ORIGEM_EVENTO, pk) for pk in eventos.values_list("pk", flat=True)}
    if citados[ORIGEM_BLOQUEIO]:
        # O bloqueio que ainda vale (o fim é do primeiro ano visível em diante) NÃO é histórico: não se mascara.
        bloqueios = AvailabilityBlock.objects.filter(pk__in=citados[ORIGEM_BLOQUEIO]).exclude(
            q_visivel_vigente(user, "inicio", "fim", com_hora=True)
        )
        escondidos |= {(ORIGEM_BLOQUEIO, pk) for pk in bloqueios.values_list("pk", flat=True)}
    return frozenset(escondidos)


def sem_o_historico(item: _C, escondidos: Escondidos) -> _C:
    """`item` sem o texto, o `ref_id` e, no aviso, o `caso` do evento ou do bloqueio de histórico; o próprio `item` se ele não
    cita um dos `escondidos` (os de `ids_de_historico`). Devolve uma CÓPIA: o original segue com o dado real, que a
    confirmação grava.
    """
    origem = _origem(item.code)
    if origem is None or item.ref_id is None or (origem, item.ref_id) not in escondidos:
        return item
    mascarado = replace(item, detail=TEXTOS_DO_HISTORICO[item.code], ref_id=None)
    if isinstance(mascarado, Aviso):
        mascarado = replace(mascarado, caso="", outro_online=False)
    return mascarado


def ocultar_historico(user: UsuarioOuNulo, itens: Sequence[_C]) -> list[_C]:
    """Os conflitos e avisos de agenda, com o evento de histórico (que `user` não vê) sem nome, projeto, cidade, `ref_id` e `caso`.

    O item continua na lista (o choque segue barrando ou avisando, e a `chave` do aviso segue valendo para
    `confirmar_alertas`): só o texto vira "já há um compromisso" e o `ref_id` e o `caso` somem. Uma consulta, só sobre os
    ids citados. Quem é do histórico, e o interruptor desligado, recebem a lista como veio.
    """
    escondidos = ids_de_historico(user, itens)
    return [sem_o_historico(i, escondidos) for i in itens]


def sem_evento_de_historico(user: UsuarioOuNulo, excluir_id: int | None) -> int | None:
    """`exclude_solicitacao_id` da checagem de agenda, ou `None` se o id é de evento de histórico que `user` não vê.

    O evento em edição sai do choque; de um id de histórico isso viraria um oráculo (o `ok` mudaria para `true`).
    """
    if excluir_id is None or ve_historico(user):
        return excluir_id
    escondido = Solicitacao.objects.filter(pk=excluir_id).exclude(q_visivel_solicitacao(user)).exists()
    return None if escondido else excluir_id
