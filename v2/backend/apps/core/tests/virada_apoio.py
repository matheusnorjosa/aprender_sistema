"""
Apoio dos testes da virada de ano: a data simulada e o `Config` do interruptor, num lugar só.

Não é arquivo de teste. O repositório não usa `freezegun`: a data é simulada em `django.utils.timezone.now`, e por isso o
serviço chama `timezone.localdate(...)` pelo módulo (nunca `from django.utils.timezone import now`).
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false

from __future__ import annotations

from datetime import datetime
from datetime import timezone as dt_timezone
from typing import Any
from unittest import mock
from zoneinfo import ZoneInfo

from apps.core.models import Config

FORTALEZA = ZoneInfo("America/Fortaleza")
UTC = dt_timezone.utc


def em(ano: int, mes: int, dia: int, hora: int = 12, minuto: int = 0) -> datetime:
    """Instante em Fortaleza."""
    return datetime(ano, mes, dia, hora, minuto, tzinfo=FORTALEZA)


def hoje(ano: int, mes: int, dia: int, hora: int = 12, minuto: int = 0):
    """Data simulada: o `now()` do Django devolve este instante de Fortaleza."""
    return mock.patch("django.utils.timezone.now", return_value=em(ano, mes, dia, hora, minuto))


def agora_utc(*args: int):
    """Data simulada dada em UTC (para provar a fronteira do fuso)."""
    return mock.patch("django.utils.timezone.now", return_value=datetime(*args, tzinfo=UTC))


def gravar_config(
    *, ativo: bool = True, ano_fixado: Any = None, corte: Any = None, historico_liberada: Any = False
) -> None:
    """Uma linha só (`update_or_create`) e com `effective_at`: o `get_cfg` ordena por `-effective_at` e, no
    Postgres, o NULL vem primeiro no decrescente. `corte` é o primeiro dia em que o ano anterior some (`AAAA-MM-DD`).

    `historico_liberada` é a CHAVE DE RESERVA do histórico. Em produção ela nasce desligada (o histórico fica escondido de
    todos), e aqui também: o padrão é o estado de produção, e um teste que quer a regra de 22/12 (o superusuário e o DAT
    leem e escrevem o histórico) pede `historico_liberada=True` ou `abrir_o_historico()`. Ajustes B (F7 da revisão do #2504): o padrão
    antigo (ligada) deixava o histórico aberto sem o teste dizer, e uma superfície que decidisse por capacidade, sem passar pela
    chave, ficava verde."""
    Config.objects.update_or_create(
        key="virada_de_ano",
        defaults={
            "value": {
                "ativo": ativo,
                "ano_fixado": ano_fixado,
                "corte": corte,
                "historico_liberada": historico_liberada,
            },
            "effective_at": datetime.now(UTC),
        },
    )


def fechar_o_historico(**config: Any) -> None:
    """O interruptor operacional ligado e a chave de reserva DESLIGADA: o estado de produção, em que ninguém (nem o
    superusuário, nem o DAT) lê ou escreve o histórico. O mestre (`settings.VIRADA_DE_ANO_ATIVA`) é do teste."""
    gravar_config(historico_liberada=False, **config)


def abrir_o_historico(**config: Any) -> None:
    """O interruptor operacional ligado e a chave de reserva LIGADA (só a pedido de Matheus): o superusuário e o DAT leem e
    escrevem o histórico (a regra de 22/12/2026). É o padrão antigo de `gravar_config`, agora dito no teste."""
    gravar_config(historico_liberada=True, **config)
