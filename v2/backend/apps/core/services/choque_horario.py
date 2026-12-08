"""
Choque de horário que avisa em vez de barrar (RD-01; decisões do dono de 02/12 e 07/12/2026).

SSOT de duas coisas, sem consultar a agenda:

- **quando o choque é aviso (`C`)**: `caso_de_aviso`;
- **quando uma confirmação ainda vale**: `impressao_do_par`, o retrato dos dois eventos (horário, cidade,
  online e projetos). A validade é sempre conferida na leitura, recalculando o retrato das linhas de
  hoje: admin, cópia do Google e carga mudam o evento sem passar pela tela, e um "limpar ao editar"
  deixaria esses caminhos passarem.

A chave que o cliente devolve em `confirmar_alertas` deriva do mesmo retrato (`chave_do_aviso`). O
evento avaliado não entra pelo id: na criação o rollback queima o id, e o reenvio nunca bateria.
"""

from __future__ import annotations

import hashlib
import json
from typing import Any, cast

from apps.core.models import Solicitacao
from apps.core.services.solicitacao_projetos import ids_dos_projetos

CASO_ONLINE = "online"
CASO_MESMA_CIDADE = "mesma_cidade"


def _sha(valor: Any) -> str:
    return hashlib.sha256(json.dumps(valor).encode()).hexdigest()[:32]


def _retrato(s: Solicitacao) -> str:
    return json.dumps(
        [
            int(s.inicio.timestamp()),
            int(s.fim.timestamp()),
            s.municipio_id,  # type: ignore[attr-defined]
            bool(s.is_online),
            sorted(ids_dos_projetos(s)),
        ]
    )


def impressao_do_par(a: Solicitacao, b: Solicitacao) -> str:
    """Retrato dos dois eventos, igual seja qual for o avaliado (ordem pelo conteúdo, nunca pelo id)."""
    return _sha(sorted([_retrato(a), _retrato(b)]))


def chave_do_aviso(usuario_id: int, ref_do_outro: int | str, impressao: str) -> str:
    """Chave de um aviso. `ref_do_outro`: id do evento existente, ou "lote:N" para o irmão do mesmo envio."""
    return _sha([usuario_id, ref_do_outro, impressao])


def entrada_valida(s: Solicitacao, usuario_id: int, outro_id: int, impressao: str) -> dict[str, Any] | None:
    """A confirmação gravada em `s` sobre este par que ainda vale, ou None."""
    gravadas = cast("list[dict[str, Any]]", s.alertas_confirmados or [])  # pyright: ignore[reportUnknownMemberType]
    for entrada in gravadas:
        if (
            entrada.get("usuario_id") == usuario_id
            and entrada.get("outro_id") == outro_id
            and entrada.get("impressao") == impressao
        ):
            return entrada
    return None


def caso_de_aviso(avaliado: Solicitacao, outro: Solicitacao) -> str | None:
    """Por que a sobreposição só avisa, ou None quando barra.

    - um ou os dois online, e o evento **avaliado** é SUPER (projeto principal): quem aprova decide;
    - os dois presenciais, na mesma cidade, com projetos sem nada em comum (parece um combo).

    Evento sem projeto, de qualquer lado, barra.
    """
    projetos, do_outro = ids_dos_projetos(avaliado), ids_dos_projetos(outro)
    if not projetos or not do_outro:
        return None
    if avaliado.is_online or outro.is_online:
        projeto = avaliado.projeto
        return CASO_ONLINE if projeto is not None and projeto.fluxo == "SUPER" else None
    cidade: int | None = avaliado.municipio_id  # type: ignore[attr-defined]
    if cidade is not None and cidade == outro.municipio_id and not projetos & do_outro:  # type: ignore[attr-defined]
        return CASO_MESMA_CIDADE
    return None
