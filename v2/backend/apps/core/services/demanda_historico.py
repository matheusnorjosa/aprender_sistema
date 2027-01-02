"""
AS v2 — Virada de ano (PR 5b de 7): a recusa de escrita sobre a demanda do Relacionamento de HISTÓRICO (desenho §4.3, D4).

A demanda tem como referência a `data_contato`, e a demanda ABERTA (não concluída) nunca é histórico (D6): o Relacionamento a
conclui normalmente, e ela só vira histórico depois de concluída. A leitura em si mora em `visibilidade_ano.q_visivel_demanda`,
aplicada pelo `get_queryset` da view. Só o superusuário e o DAT (a classe HISTÓRICO) veem e escrevem o dado de histórico, e só com a
chave de reserva ligada; o DAT nem abre o Relacionamento.

- Quem NÃO é do histórico não chega à escrita: o `get_queryset` esconde a demanda, e o `get_object` devolve o 404 de um id que não
  existe (a mesma resposta, sem 403 que revele que o id existe).
- Sobra a corrida: a pessoa leu a demanda quando ela era visível (aberta, ou do corrente) e ela virou histórico antes da gravação.
  Sobre a linha lida, `exigir_demanda_gravavel` devolve o mesmo 404. Nada é gravado.
- CRIAR uma demanda com `data_contato` de histórico, ou LEVAR a data de uma demanda para o histórico, é recusado a quem não é do
  histórico: não há objeto a achar, então o erro é de validação (`historico_so_o_dat_grava`), no campo `data_contato`. Corrigir uma
  demanda aberta e antiga SEM mudar a data do contato é aceito: a tela de correção manda o corpo inteiro, e a demanda aberta de 2026
  se conclui em fevereiro de 2027 (D6).
- O superusuário e o DAT escrevem (com a chave ligada), e o interruptor desligado não recusa ninguém.

Spec: `docs/specs/backend/virada-de-ano.spec.md`.
"""

from __future__ import annotations

from datetime import date

from django.http import Http404

from apps.core.exceptions import ValidationAPIError
from apps.core.models import Demanda
from apps.core.services.solicitacao_historico import CODIGO_HISTORICO_FECHADO, MENSAGEM_HISTORICO_FECHADO
from apps.core.services.visibilidade_ano import UsuarioOuNulo, historico_so_leitura


def exigir_data_do_contato_gravavel(user: UsuarioOuNulo, data_contato: date, *, anterior: date | None = None) -> None:
    """Erro de validação em `data_contato` se criar a demanda (ou levá-la) para essa data é escrever em histórico.

    `anterior` é a data que a demanda já tem (a edição): repetir a mesma data não é "levar para o histórico".
    """
    if data_contato != anterior and historico_so_leitura(user, data_contato):
        raise ValidationAPIError(
            message=MENSAGEM_HISTORICO_FECHADO, field="data_contato", code=CODIGO_HISTORICO_FECHADO
        )


def exigir_demanda_gravavel(user: UsuarioOuNulo, demanda: Demanda) -> None:
    """404 (o de um id que não existe) se a demanda lida é de histórico (concluída, de contato antigo) e `user` não é do histórico.

    Chamada sobre a linha lida, ANTES de gravar: quem nunca viu a demanda já levou o 404 do `get_object`, e chegar aqui é uma corrida.
    """
    if historico_so_leitura(user, demanda.data_contato, aberta=demanda.situacao != Demanda.Situacao.CONCLUIDA):
        raise Http404("Recurso não encontrado.")
