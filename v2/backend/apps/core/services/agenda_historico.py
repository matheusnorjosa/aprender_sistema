"""
AS v2 — Virada de ano (PR 3 de 7): a recusa de escrita sobre BLOQUEIO e DESLOCAMENTO de histórico (desenho §4.3, D4).

A visibilidade em si mora em `visibilidade_ano` (`q_visivel_datado` no bloqueio, `q_visivel_data` no deslocamento),
aplicada pelo `get_queryset` de cada view. Com a chave de reserva ligada, só o superusuário e o DAT (a classe HISTÓRICO) veem e escrevem o registro de
histórico; os demais, o Controle inclusive, não o veem (decisão de 22/12/2026, depois das 17h: não há liberação). A regra
segue a data de INÍCIO (decisão de 22/12/2026: o bloqueio ou deslocamento que começa antes de 31/12 e segue em 2027 não
tem tratamento especial; a única cláusula é a de quem começa em 31/12 e termina em 01/01 ou depois).

- Quem NÃO é do histórico não chega à escrita: o `get_queryset` esconde o registro, e o `get_object` devolve o 404 de um id
  que não existe (a mesma resposta, sem 403 que revele que o id existe).
- Sobra a corrida: a pessoa leu o registro quando ele era corrente, e o corte passou antes de gravar. Sobre a linha lida,
  `exigir_registro_gravavel` devolve o mesmo 404. Nada é gravado.
- Criar um registro (ou mover a data de um) para dentro do histórico é recusado a quem não é do histórico: não há objeto a
  achar, então o erro é de validação (`historico_so_o_dat_grava`), no campo da data (`solicitacao_historico.exigir_data_gravavel`).
- Com a chave de reserva ligada o superusuário e o DAT escrevem (desligada, nem eles); o interruptor desligado não
  recusa ninguém.

O predicado é um só (`visibilidade_ano.historico_so_leitura`, em Python, para valer também para o que ainda não foi salvo).

Spec: `docs/specs/backend/virada-de-ano.spec.md`.
"""

from __future__ import annotations

from datetime import date, datetime

from django.http import Http404

from apps.core.services.visibilidade_ano import UsuarioOuNulo, historico_so_leitura


def exigir_registro_gravavel(user: UsuarioOuNulo, inicio: date | datetime, fim: date | datetime | None = None) -> None:
    """404 (o de um id que não existe) se o registro de data `inicio`/`fim` é de histórico e `user` não é do histórico.

    Chamada sobre a linha lida, ANTES de qualquer outra recusa (a 403 de quem não delega, por exemplo): quem nunca viu o
    registro já levou o 404 do `get_object`, e chegar aqui é uma corrida (o corte passou entre a leitura e a gravação).
    Nada é gravado.
    """
    if historico_so_leitura(user, inicio, fim):
        raise Http404("Recurso não encontrado.")
