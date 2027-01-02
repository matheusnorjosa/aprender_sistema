"""
AS v2 — Virada de ano (PR 3 de 7): a recusa de escrita sobre BLOQUEIO e DESLOCAMENTO de histórico (desenho §4.3, D4).

A visibilidade em si mora em `visibilidade_ano` (`q_visivel_vigente` no bloqueio e no deslocamento), aplicada pelo
`get_queryset` de cada view. Com a chave de reserva ligada, só o superusuário e o DAT (a classe HISTÓRICO) veem e escrevem o registro de
histórico; os demais, o Controle inclusive, não o veem (decisão de 22/12/2026, depois das 17h: não há liberação). A regra
segue a data de INÍCIO no evento; no bloqueio e no deslocamento, desde 28/12/2026 (opção B de Matheus), vale o FIM (abaixo).

- Quem NÃO é do histórico não chega à escrita: o `get_queryset` esconde o registro, e o `get_object` devolve o 404 de um id
  que não existe (a mesma resposta, sem 403 que revele que o id existe).
- Sobra a corrida: a pessoa leu o registro quando ele era corrente, e o corte passou antes de gravar. Sobre a linha lida,
  `exigir_registro_gravavel` devolve o mesmo 404. Nada é gravado.
- Criar um registro (ou mover a data de um) para dentro do histórico é recusado a quem não é do histórico: não há objeto a
  achar, então o erro é de validação (`historico_so_o_dat_grava`), no campo da data (`exigir_janela_gravavel`, o mesmo erro,
  código e mensagem de `solicitacao_historico.exigir_data_gravavel`, que é a do EVENTO).
- Com a chave de reserva ligada o superusuário e o DAT escrevem (desligada, nem eles); o interruptor desligado não
  recusa ninguém.

O predicado é um só (`visibilidade_ano.historico_so_leitura`, em Python, para valer também para o que ainda não foi salvo).

Ajustes A (R2, decisão de Matheus de 28/12/2026, opção B): a regra do bloqueio e do deslocamento deixou de ser só a data de
INÍCIO. O que COMEÇA em ano de histórico mas AINDA VALE (o fim é do primeiro ano visível em diante) continua visível e
gravável (encurtar, editar, excluir); só o que terminou antes é histórico (`historico_so_leitura(..., vigente=True)`). O
EVENTO segue pelo início.

Spec: `docs/specs/backend/virada-de-ano.spec.md`.
"""

from __future__ import annotations

from collections.abc import Mapping
from datetime import date, datetime
from typing import Any

from django.http import Http404

from apps.core.exceptions import ValidationAPIError
from apps.core.services.solicitacao_historico import CODIGO_HISTORICO_FECHADO, MENSAGEM_HISTORICO_FECHADO
from apps.core.services.visibilidade_ano import UsuarioOuNulo, historico_so_leitura, inicio_abaixo_do_piso


def exigir_janela_gravavel(
    user: UsuarioOuNulo,
    inicio: date | datetime | None,
    fim: date | datetime | None,
    *,
    campo: str,
    campo_do_fim: str | None = None,
    inicio_anterior: date | datetime | None = None,
) -> None:
    """Erro de validação se criar o bloqueio ou o deslocamento (ou levá-lo) para `inicio`/`fim` é escrever em histórico: só o que
    TERMINOU antes do primeiro ano visível é histórico (a licença que ainda vale é gravável).

    Quem chama passa o valor DEPOIS da mudança. O erro é o mesmo de `exigir_data_gravavel` (a do evento) e aponta `campo` (o início,
    como na criação). A janela só é histórica quando o FIM já passou, então na EDIÇÃO que mexeu no fim quem chama passa também
    `campo_do_fim` e o erro aponta o fim (A7 dos ajustes B: antes apontava o início, que a pessoa nem tinha mandado).

    Além da janela, o INÍCIO tem um piso (A2 do #2509, decisão de Matheus de 29/12/2026; `visibilidade_ano.inicio_abaixo_do_piso`): a
    criação (`inicio_anterior=None`) e a edição (`inicio_anterior` é o início que o registro já tinha) recusam, com o mesmo erro e no
    campo do início, o início anterior ao piso e, no registro que já começa no histórico, o início que volta para trás.
    """
    if historico_so_leitura(user, inicio, fim, vigente=True):
        raise ValidationAPIError(
            message=MENSAGEM_HISTORICO_FECHADO, field=campo_do_fim or campo, code=CODIGO_HISTORICO_FECHADO
        )
    if inicio is not None and inicio_abaixo_do_piso(user, inicio, inicio_anterior):
        raise ValidationAPIError(message=MENSAGEM_HISTORICO_FECHADO, field=campo, code=CODIGO_HISTORICO_FECHADO)


def so_o_fim_mudou(dados: Mapping[str, Any], instancia: Any, campo_do_inicio: str, campo_do_fim: str) -> bool:
    """A edição mexeu no FIM e não no início (`dados` são os `validated_data`; o que não veio fica como está). É o caso em que o
    erro de `exigir_janela_gravavel` aponta o fim: quem levou a janela inteira para o passado (os dois campos) leva o erro no início.
    """
    fim_mudou = dados.get(campo_do_fim, getattr(instancia, campo_do_fim)) != getattr(instancia, campo_do_fim)
    inicio_mudou = dados.get(campo_do_inicio, getattr(instancia, campo_do_inicio)) != getattr(
        instancia, campo_do_inicio
    )
    return fim_mudou and not inicio_mudou


def exigir_registro_gravavel(user: UsuarioOuNulo, inicio: date | datetime, fim: date | datetime | None = None) -> None:
    """404 (o de um id que não existe) se o registro de data `inicio`/`fim` é de histórico e `user` não é do histórico.

    Chamada sobre a linha lida, ANTES de qualquer outra recusa (a 403 de quem não delega, por exemplo): quem nunca viu o
    registro já levou o 404 do `get_object`, e chegar aqui é uma corrida (o corte passou entre a leitura e a gravação).
    Nada é gravado.
    """
    if historico_so_leitura(user, inicio, fim, vigente=True):
        raise Http404("Recurso não encontrado.")
