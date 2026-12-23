"""
AS v2 — Virada de ano (PR 3 de 7): o escopo da trilha de auditoria para as linhas de BLOQUEIO e de DESLOCAMENTO.

A linha de bloqueio e a de deslocamento levam a janela do registro (início e fim, e na edição a de antes), o município de
origem e destino, a observação, o IP e o navegador. Quem lê a trilha (o Controle e o DAT) não pode ler por ela o que não lê
na lista: para quem não é do histórico a linha cuja janela é de histórico some (`filtrar_linhas_da_agenda`), com a mesma
regra do `Q` do banco (`visibilidade_ano.q_visivel_datado` e `q_visivel_data`): o dia do início em Fortaleza ou, para quem
começa em 31/12, o fim em 01/01 ou depois.

A conta é feita NO BANCO, sobre o TEXTO do retrato JSON (`details`), sem trazer linha nenhuma para o Python:

- o número de consultas e o tamanho do SQL não crescem com as linhas (nenhum `IN` com um id por linha, nenhuma consulta a
  mais): é uma condição no `WHERE`, e nenhuma linha vai para o Python. O TEMPO ainda cresce com a varredura da tabela (cerca de
  5 µs por linha de bloqueio ou de deslocamento, medido com dados de fábrica: 100 mil linhas levaram 0,47 s para o Controle e
  0,04 s para o DAT, que não filtra);
- o retrato de uma linha nunca derruba a trilha: texto que não tem a forma de uma data ou de um instante conhecido (data
  impossível como `2027-13-45`, fuso estranho, número, vazio) não casa com nenhuma das formas e a linha é FECHADA (a falta
  de dado nega). Nada é convertido para data no banco, então nenhum valor torto vira erro de SQL;
- o instante vem como as views o gravam (`isoformat()` em Fortaleza) ou como os importadores (em UTC, `+00:00` ou `Z`): cada
  forma é comparada com a meia-noite de Fortaleza no próprio fuso dela. Outro fuso não é lido: a linha é fechada.

Uma linha vale pela janela de DEPOIS e, na edição, pela de ANTES (`antes` no bloqueio, `prev_values` no deslocamento): a
linha que mostra a data de histórico em qualquer das duas some. O superusuário, o DAT e o interruptor desligado recebem a
trilha inteira.

Spec: `docs/specs/backend/virada-de-ano.spec.md`.
"""

from __future__ import annotations

import re
from datetime import date, datetime, timezone
from typing import Any

from django.db.models import Expression, Q, QuerySet, Value
from django.db.models.fields.json import KeyTextTransform, KeyTransform
from django.db.models.functions import Coalesce, Collate, Substr
from django.db.models.lookups import GreaterThanOrEqual, Regex

from apps.core.models import AuditLog
from apps.core.services.visibilidade_ano import FORTALEZA, Janela, UsuarioOuNulo, janela_visivel

MODELO_DO_BLOQUEIO = "AvailabilityBlock"
MODELO_DO_DESLOCAMENTO = "Deslocamento"

# Uma data só (`YYYY-MM-DD`, como o deslocamento grava `start_date` e `end_date`): mês de 01 a 12 e dia de 01 a 31.
_DATA = r"[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])"
# O instante (`isoformat()` de um datetime com fuso), sem o fuso.
_INSTANTE = rf"{_DATA}T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](\.[0-9]{{1,6}})?"


def _texto(chave: str, dentro: str | None = None) -> Expression:
    """`details -> dentro ->> chave`: o valor como texto (NULL se a chave não existe, ou `details` não é um objeto)."""
    return KeyTextTransform(chave, KeyTransform(dentro, "details") if dentro else "details")


def _c(texto: Expression) -> Expression:
    """A comparação de texto em ordem de bytes (`COLLATE "C"`): não depende da ordenação do banco."""
    return Collate(texto, "C")


def _meia_noite_de_fortaleza(dia: date) -> tuple[str, str]:
    """(o fuso de Fortaleza em `dia` como `-03:00`, a meia-noite de `dia` em Fortaleza escrita em UTC sem o fuso)."""
    local = datetime(dia.year, dia.month, dia.day, tzinfo=FORTALEZA)
    fuso = local.strftime("%z")
    return f"{fuso[:3]}:{fuso[3:]}", local.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S")


def _a_partir_de(texto: Expression, dia: date, *, so_data: bool) -> Q:
    """O retrato `texto` é um dia (ou instante) de Fortaleza que não vem antes da meia-noite de `dia`.

    Só conta o que tem a forma esperada; o resto não casa com nada (NULL no `WHERE` é falso) e a linha fica fechada.
    """
    if so_data:
        return Q(Regex(texto, rf"^{_DATA}$"), GreaterThanOrEqual(_c(texto), Value(dia.isoformat())))
    fuso, meia_noite_em_utc = _meia_noite_de_fortaleza(dia)
    em_fortaleza = Q(
        Regex(texto, rf"^{_INSTANTE}{re.escape(fuso)}$"),
        GreaterThanOrEqual(_c(Substr(texto, 1, 10)), Value(dia.isoformat())),
    )
    em_utc = Q(
        Regex(texto, rf"^{_INSTANTE}(\+00:00|Z)$"),
        GreaterThanOrEqual(_c(Substr(texto, 1, 19)), Value(meia_noite_em_utc)),
    )
    return em_fortaleza | em_utc


def _janela_do_corrente(janela: Janela, inicio: Expression, fim: Expression, *, so_data: bool) -> Q:
    """A janela (`inicio`, `fim`) é do corrente: o início no primeiro ano visível em diante, ou a cláusula da virada
    (começa em 31/12 e termina em 01/01 ou depois). É o `q_visivel_datado`/`q_visivel_data` sobre o texto."""
    return _a_partir_de(inicio, janela.primeiro, so_data=so_data) | (
        _a_partir_de(inicio, janela.clausula, so_data=so_data) & _a_partir_de(fim, janela.primeiro, so_data=so_data)
    )


def _linha_do_corrente(janela: Janela, campo_inicio: str, campo_fim: str, onde_estava: str, *, so_data: bool) -> Q:
    """A linha mostra só janela do corrente: a de depois (`campo_inicio` e `campo_fim` de `details`) e a de antes
    (`onde_estava`: `antes` no bloqueio, `prev_values` no deslocamento; o que a edição não mudou vale o de depois)."""
    inicio, fim = _texto(campo_inicio), _texto(campo_fim)
    inicio_antes = Coalesce(_texto(campo_inicio, onde_estava), inicio)
    fim_antes = Coalesce(_texto(campo_fim, onde_estava), fim)
    return _janela_do_corrente(janela, inicio, fim, so_data=so_data) & _janela_do_corrente(
        janela, inicio_antes, fim_antes, so_data=so_data
    )


def filtrar_linhas_da_agenda(qs: QuerySet[AuditLog], user: UsuarioOuNulo) -> QuerySet[AuditLog]:
    """`qs` sem as linhas de bloqueio e de deslocamento cuja janela é de histórico, para quem não é do histórico.

    Quem vê tudo (o superusuário, o DAT) e o interruptor desligado recebem `qs` como veio, sem condição nova.
    """
    janela = janela_visivel(user)
    if janela is None:
        return qs
    outras: Any = ~Q(model_name__in=(MODELO_DO_BLOQUEIO, MODELO_DO_DESLOCAMENTO))
    bloqueio = Q(model_name=MODELO_DO_BLOQUEIO) & _linha_do_corrente(janela, "inicio", "fim", "antes", so_data=False)
    deslocamento = Q(model_name=MODELO_DO_DESLOCAMENTO) & _linha_do_corrente(
        janela, "start_date", "end_date", "prev_values", so_data=True
    )
    return qs.filter(outras | bloqueio | deslocamento)
