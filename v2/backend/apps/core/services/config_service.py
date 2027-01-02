"""
Config Service — Cache layer para Config model (5min TTL)

Funções:
- get_cfg(key, default): Busca config com cache (5min TTL)
- parametros_disponibilidade(): Buffer (RD-04) e teto de horas por evento (RD-05) vigentes
- bust_cfg(key): Invalida cache para key específica

Uso:
    from apps.core.services.config_service import parametros_disponibilidade

    # Buffer de deslocamento (RD-04) e teto de horas por evento (RD-05): Config gravado ou settings
    parametros = parametros_disponibilidade()
    buffer_min = parametros["TRAVEL_BUFFER_MINUTES"]
    teto_h = parametros["AVAILABILITY_DAILY_LIMIT_HOURS"]

Invalidação automática:
    - Via signal post_save e post_delete em apps/core/signals.py
    - Chama bust_cfg(key) quando Config é salvo ou apagado, na hora E de novo no `on_commit` (a limpeza só de antes do
      commit deixava uma leitura concorrente repor a linha velha por 5 min; fora de `atomic()` o `on_commit` roda já)
    - NÃO passam por sinal: `QuerySet.update()`, `bulk_update` e SQL cru. Quem os usa chama bust_cfg(key) DEPOIS da
      gravação (e confere pela API): o valor velho vale até o TTL
"""

# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportMissingParameterType=false, reportOptionalMemberAccess=false, reportCallIssue=false, reportOptionalSubscript=false, reportArgumentType=false, reportMissingTypeStubs=false, reportAttributeAccessIssue=false, reportReturnType=false, reportGeneralTypeIssues=false

from __future__ import annotations

from typing import Any

from django.conf import settings
from django.core.cache import cache

_PREFIX: str = "cfg:v1:"
_TTL: int = 300  # 5 minutos


def get_cfg(key: str, default: Any = None) -> Any:
    """
    Busca config com cache (5min TTL).

    Args:
        key: Chave da configuração (ex: "availability", "gcal_sync")
        default: Valor padrão se key não existir (default: None)

    Returns:
        Valor da configuração ou default

    Exemplos:
        >>> cfg = get_cfg("availability", {})
        >>> buffer_min = cfg.get("TRAVEL_BUFFER_MINUTES", 120)
        120

        >>> cfg = get_cfg("gcal_sync", {})
        >>> batch_size = cfg.get("BATCH_SIZE", 200)
        200
    """
    ck: str = f"{_PREFIX}{key}"
    val: Any = cache.get(ck)

    if val is not None:
        return val

    # Import local para evitar circular import
    from apps.core.models import Config

    # Buscar no DB (ordem: effective_at DESC, updated_at DESC)
    row = Config.objects.filter(key=key).order_by("-effective_at", "-updated_at").first()

    val = row.value if row else default

    # Armazenar em cache
    cache.set(ck, val, _TTL)

    return val


def parametros_disponibilidade() -> dict[str, Any]:
    """
    Buffer de deslocamento (RD-04) e teto de horas por evento (RD-05, contagem de horas) vigentes.

    Fonte única da tela de Configurações (GET /api/config/) e do motor de disponibilidade
    (auditoria UX 30/09): vale o Config gravado; sem a chave, o settings (env). Antes a tela
    completava com 120/8 fixos enquanto o motor caía no settings. `is None`, e não `or`:
    Buffer 0 gravado é valor válido.
    """
    cfg: dict[str, Any] = get_cfg("availability", {}) or {}
    buffer_min = cfg.get("TRAVEL_BUFFER_MINUTES")
    limite_h = cfg.get("AVAILABILITY_DAILY_LIMIT_HOURS")
    return {
        "TRAVEL_BUFFER_MINUTES": settings.TRAVEL_BUFFER_MINUTES if buffer_min is None else buffer_min,
        "AVAILABILITY_DAILY_LIMIT_HOURS": settings.AVAILABILITY_DAILY_LIMIT_HOURS if limite_h is None else limite_h,
    }


def bust_cfg(key: str) -> None:
    """
    Invalida cache para key específica.

    Args:
        key: Chave da configuração a invalidar

    Uso:
        # Manual (normalmente via signal)
        bust_cfg("availability")

    Note:
        - Chamado automaticamente pelo signal post_save em signals.py
        - Não precisa ser chamado manualmente na maioria dos casos
    """
    ck: str = f"{_PREFIX}{key}"
    cache.delete(ck)
