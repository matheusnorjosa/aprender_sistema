"""
AS v2 — Virada de ano (ajustes B, R2-12 do #2507): a DECISÃO por par (município, projeto) da pendência de compra.

A pendência (`/api/dat/compras-materiais/pendencias/`, `views/dat_module.py`) junta as compras de anos diferentes num par. Com o
interruptor ligado o ano da compra entra como CONTAGEM (`compras_do_corrente`) e o veredito sai em Python, depois da consulta: um termo por
`ano_uso` dentro do `GROUP BY` partiria o par em um por ano. Esta regra, pura e sem banco, mora aqui (a consulta, que monta as anotações
`evento_do_corrente` e `evento_de_qualquer_ano`, continua na view: mover a consulta mexeria no SQL e na entrada da guarda).

- O par com ao menos uma compra do corrente (com ano de uso) só é atendido por evento do corrente.
- O par só com compra de histórico, ou sem ano de uso, é atendido por evento de qualquer ano.
- O evento do corrente é também um evento de qualquer ano.

Spec: `docs/specs/backend/virada-de-ano.spec.md` ("Pendência de compra").
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any


def par_atendido_por_evento(
    *, evento_do_corrente: bool, compras_do_corrente: int, evento_de_qualquer_ano: bool
) -> bool:
    """O par (município, projeto) tem evento que atenda as compras dele? Ver o módulo."""
    return bool(evento_do_corrente or (compras_do_corrente == 0 and evento_de_qualquer_ano))


def marcar_pares_com_evento(pares: Iterable[dict[str, Any]]) -> None:
    """Grava `possui_evento` em cada par lido (as chaves `evento_do_corrente`, `compras_do_corrente` e `evento_de_qualquer_ano`)."""
    for par in pares:
        par["possui_evento"] = par_atendido_por_evento(
            evento_do_corrente=par["evento_do_corrente"],
            compras_do_corrente=par["compras_do_corrente"],
            evento_de_qualquer_ano=par["evento_de_qualquer_ano"],
        )
