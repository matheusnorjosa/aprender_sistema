"""
Apoio dos testes da virada de ano: a data simulada, o `Config` do interruptor e a liberação, num lugar só.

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

from apps.core.models import Config, LiberacaoHistorico, Usuario

FORTALEZA = ZoneInfo("America/Fortaleza")
UTC = dt_timezone.utc
MOTIVO = "Conferir o pagamento do período"


def em(ano: int, mes: int, dia: int, hora: int = 12, minuto: int = 0) -> datetime:
    """Instante em Fortaleza."""
    return datetime(ano, mes, dia, hora, minuto, tzinfo=FORTALEZA)


def hoje(ano: int, mes: int, dia: int, hora: int = 12, minuto: int = 0):
    """Data simulada: o `now()` do Django devolve este instante de Fortaleza."""
    return mock.patch("django.utils.timezone.now", return_value=em(ano, mes, dia, hora, minuto))


def agora_utc(*args: int):
    """Data simulada dada em UTC (para provar a fronteira do fuso)."""
    return mock.patch("django.utils.timezone.now", return_value=datetime(*args, tzinfo=UTC))


def gravar_config(*, ativo: bool = True, ano_fixado: Any = None, corte: Any = None) -> None:
    """Uma linha só (`update_or_create`) e com `effective_at`: o `get_cfg` ordena por `-effective_at` e, no
    Postgres, o NULL vem primeiro no decrescente. `corte` é o primeiro dia em que o ano anterior some (`AAAA-MM-DD`)."""
    Config.objects.update_or_create(
        key="virada_de_ano",
        defaults={
            "value": {"ativo": ativo, "ano_fixado": ano_fixado, "corte": corte},
            "effective_at": datetime.now(UTC),
        },
    )


def liberar(dat: Usuario, ano: int, mes: int | None = None, **extra: Any) -> LiberacaoHistorico:
    """Libera o `mes` de `ano` (`mes=None`: o ano inteiro)."""
    return LiberacaoHistorico.objects.create(ano=ano, mes=mes, **{"motivo": MOTIVO, "liberado_por": dat, **extra})


def retirar(liberacao: LiberacaoHistorico, por: Usuario) -> None:
    liberacao.revogado_por = por
    liberacao.revogado_em = datetime.now(UTC)
    liberacao.motivo_revogacao = "Conferência concluída"
    liberacao.save()
