"""
AS v2 — Virada de ano (PR 5a de 7): a recusa de escrita sobre compra, registro, cadastro, ação e plano de HISTÓRICO
(desenho §4.3, D4), e a leitura das ações de um coordenador.

Estes cinco dados têm só o ANO como referência (a compra, o `ano_uso`; os demais, o `ano`), e `ano` nulo nunca é histórico.
A visibilidade em si mora em `visibilidade_ano.q_visivel_ano`, aplicada pelo `get_queryset` de cada view. Com a chave de reserva
ligada (`ve_historico`, decisão de 23/12/2026) só o superusuário e o DAT (a classe HISTÓRICO) veem e escrevem o dado de histórico;
com a chave desligada, o padrão, NINGUÉM o vê nem o escreve, nem o superusuário nem o DAT. Os demais, o Controle inclusive, nunca o
veem (decisão de 22/12/2026, depois das 17h: não há liberação).

- Quem NÃO é do histórico não chega à escrita: o `get_queryset` esconde a linha, e o `get_object` devolve o 404 de um id que
  não existe (a mesma resposta, sem 403 que revele que o id existe).
- Sobra a corrida: a pessoa leu a linha quando ela era do corrente, e o ano dela mudou (ou o corte passou) antes da gravação.
  Sobre a linha lida, `exigir_linha_gravavel` devolve o mesmo 404. Nada é gravado.
- Criar uma linha (ou mover o ano de uma) para dentro do histórico é recusado a quem não é do histórico: não há objeto a
  achar, então o erro é de validação (`historico_so_o_dat_grava`), no campo do ano. Ele sai do VALIDADOR DO CAMPO
  (`serializers/ano_historico.py`), que roda antes dos validadores de unicidade do DRF: com a recusa só no `perform_create`, a
  mesma chave natural (município, projeto, ano) de uma linha de histórico que existe daria o erro de duplicata, e a diferença
  entre os dois erros diria que a linha existe.
- Com a chave de reserva ligada o superusuário e o DAT escrevem; desligada, nem eles (a recusa vale para todos). O interruptor
  desligado não recusa ninguém.

O predicado é um só (`visibilidade_ano.historico_so_leitura`, em Python, para valer também para o que ainda não foi salvo).

A máquina (o importador, os comandos, as tarefas) não passa por aqui: não há filtro nem recusa quando ela se DECLARA (`maquina=True`; nos
serializers, `context={"maquina": True}`). Sem usuário e sem a declaração vale o usuário nulo, que só vê o corrente.

Spec: `docs/specs/backend/virada-de-ano.spec.md`.
"""

from __future__ import annotations

from typing import Any, cast

from django.db.models import QuerySet
from django.http import Http404

from apps.core.exceptions import ValidationAPIError
from apps.core.models import DATAcao, DATCoordenador
from apps.core.services.solicitacao_historico import CODIGO_HISTORICO_FECHADO, MENSAGEM_HISTORICO_FECHADO
from apps.core.services.visibilidade_ano import UsuarioOuNulo, casa_tudo, historico_so_leitura, q_visivel_ano


def exigir_ano_gravavel(user: UsuarioOuNulo, ano: int | None, *, campo: str = "ano") -> None:
    """Erro de validação em `campo` se criar a linha (ou levá-la) para o `ano` é escrever em histórico.

    Quem chama passa o ano DEPOIS da mudança: na criação o que veio, na edição o que veio. `campo` é o nome do ano no corpo
    (`ano_uso` na compra, `ano` nas demais).
    """
    if historico_so_leitura(user, ano):
        raise ValidationAPIError(message=MENSAGEM_HISTORICO_FECHADO, field=campo, code=CODIGO_HISTORICO_FECHADO)


def exigir_linha_gravavel(user: UsuarioOuNulo, ano: int | None) -> None:
    """404 (o de um id que não existe) se a linha de `ano` é de histórico e `user` não é do histórico.

    Chamada sobre a linha lida, ANTES de gravar: quem nunca viu a linha já levou o 404 do `get_object`, e chegar aqui é uma
    corrida (o ano da linha mudou, ou o corte passou, entre a leitura e a gravação). Nada é gravado.
    """
    if historico_so_leitura(user, ano):
        raise Http404("Recurso não encontrado.")


def acoes_do_coordenador(
    coordenador: DATCoordenador, user: UsuarioOuNulo, *, maquina: bool = False
) -> QuerySet[DATAcao]:
    """As ações do coordenador que `user` vê (`maquina`: a máquina, declarada, que lê todos os anos).

    Parte do manager reverso (`coordenador.dat_acoes`), e não de `DATAcao.objects.filter(coordenador=...)`: só o reverso entrega as
    linhas com o coordenador já guardado, e o serializer da lista lê o nome dele em cada uma (sem isso viraria uma consulta por
    linha; `test_dat_alocacoes_n_plus_1_1742`). A guarda estrutural não enxerga o manager reverso (limite declarado): o teste de
    comportamento da lista de alocações e dos totais do cartão protege esta leitura."""
    reverso: Any = coordenador.dat_acoes  # pyright: ignore[reportAttributeAccessIssue, reportUnknownMemberType]
    acoes = cast("QuerySet[DATAcao]", reverso)
    return acoes.filter(casa_tudo() if maquina else q_visivel_ano(user, "ano"))
