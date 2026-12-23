"""
AS v2 — Virada de ano (PR 2 de 7): a recusa de escrita sobre o EVENTO de histórico (desenho §4.3, D4).

A visibilidade em si mora em `visibilidade_ano.q_visivel_solicitacao`, aplicada por `scope_solicitacoes`,
`scope_meus_eventos` e pelos leitores de evento. Só o superusuário e o DAT (a classe HISTÓRICO) veem e escrevem o evento
de histórico; os demais, o Controle inclusive, não o veem (decisão de 22/12/2026, depois das 17h: não há liberação).

- Quem NÃO é do histórico não chega à escrita: o `get_queryset` esconde o evento, e o `get_object` devolve o 404 de um id
  que não existe (a mesma resposta, sem 403 que revele que o id existe).
- Sobra a corrida: a pessoa leu o evento quando ele era corrente, e a data dele mudou (ou o corte passou) antes da trava.
  Sob a trava, sobre a linha relida, `exigir_evento_gravavel` devolve o mesmo 404. Nada é gravado.
- O superusuário e o DAT escrevem, e o interruptor desligado não recusa ninguém.
- Criar um evento (ou mover a data de um) para dentro do histórico é recusado a quem não é do histórico: não há objeto a
  achar, então o erro é de validação (`historico_so_o_dat_grava`), no campo `inicio`.

O predicado é um só (`visibilidade_ano.historico_so_leitura`, em Python, para valer também para o que ainda não foi
salvo).

A checagem de agenda (RD-01) lê todos os anos e continua barrando, mas não CONTA o evento de histórico a quem não é do
histórico: `ocultar_historico` troca o texto e tira o `ref_id` (o `#id`, o projeto e a cidade viriam junto) e, no aviso, o
`caso` (diz se o evento escondido é online ou da mesma cidade). Vale para a consulta (`check`, `check-many`) e para a
recusa de criar, editar, aprovar e criar em lote (`solicitacao_availability.raise_if_blocked`): a sobreposição direta com o
histórico ocorre quando o evento novo cruza a virada ou o de histórico tem vários dias.

Spec: `docs/specs/backend/virada-de-ano.spec.md`.
"""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from dataclasses import replace
from datetime import date, datetime
from typing import TypeVar

from django.http import Http404

from apps.core.exceptions import ValidationAPIError
from apps.core.models import Solicitacao
from apps.core.services.availability_service import Aviso, Conflict
from apps.core.services.visibilidade_ano import (
    UsuarioOuNulo,
    historico_so_leitura,
    q_visivel_solicitacao,
    ve_historico,
)

_C = TypeVar("_C", bound=Conflict)

# Os códigos de conflito que apontam para um EVENTO (`ref_id` é de `Solicitacao`): X sobreposição, D folga de deslocamento
# e C aviso de choque. T e P são de bloqueio: o `ref_id` deles é de outra tabela e não se confere aqui.
CODIGOS_DE_EVENTO = frozenset({"X", "D", "C"})
TEXTOS_DO_HISTORICO = {
    "X": "Já há um compromisso aprovado nesse horário.",
    "D": "Já há um compromisso aprovado perto desse horário, e o intervalo entre cidades é curto demais.",
    "C": "Já há um compromisso aprovado nesse horário.",
}

CODIGO_SO_O_DAT_GRAVA = "historico_so_o_dat_grava"
MENSAGEM_SO_O_DAT_GRAVA = "Dado do histórico: só o DAT grava."


def exigir_evento_gravavel(user: UsuarioOuNulo, evento: Solicitacao) -> None:
    """404 (o de um id que não existe) se o evento é de histórico e `user` não é do histórico.

    Chamada sob a trava, sobre a linha relida: quem nunca viu o evento já levou o 404 do `get_object`; chegar aqui é uma
    corrida (a data do evento mudou, ou o corte passou, entre a leitura e a trava). Nada é gravado.
    """
    if historico_so_leitura(user, evento.inicio, evento.fim):
        raise Http404("Recurso não encontrado.")


def exigir_data_gravavel(
    user: UsuarioOuNulo, inicio: date | datetime | None, fim: date | datetime | None = None
) -> None:
    """Erro de validação no `inicio` se criar o evento (ou levá-lo) para `inicio`/`fim` é escrever em histórico.

    Quem chama passa o valor DEPOIS da mudança: na criação o que veio, na edição o que veio ou o que já estava.
    """
    if historico_so_leitura(user, inicio, fim):
        raise ValidationAPIError(message=MENSAGEM_SO_O_DAT_GRAVA, field="inicio", code=CODIGO_SO_O_DAT_GRAVA)


def ids_de_historico(user: UsuarioOuNulo, itens: Iterable[Conflict]) -> set[int]:
    """Os ids dos eventos que `itens` citam e são de histórico para `user` (que não os vê). Uma consulta, só sobre os citados.

    Quem é do histórico, e o interruptor desligado, não escondem nada: sem consulta.
    """
    if ve_historico(user):
        return set()
    citados = {i.ref_id for i in itens if i.code in CODIGOS_DE_EVENTO and i.ref_id is not None}
    if not citados:
        return set()
    return set(
        Solicitacao.objects.filter(pk__in=citados).exclude(q_visivel_solicitacao(user)).values_list("pk", flat=True)
    )


def sem_o_historico(item: _C, escondidos: set[int]) -> _C:
    """`item` sem o texto, o `ref_id` e, no aviso, o `caso` do evento de histórico; o próprio `item` se ele não cita um dos
    `escondidos` (os de `ids_de_historico`). Devolve uma CÓPIA: o original segue com o dado real, que a confirmação grava.
    """
    if item.code not in CODIGOS_DE_EVENTO or item.ref_id not in escondidos:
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
