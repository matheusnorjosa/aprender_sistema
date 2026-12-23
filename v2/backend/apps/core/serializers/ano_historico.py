"""
AS v2 — Virada de ano (PR 5a de 7): o validador do campo do ano nos serializers de compra, registro, cadastro, ação e plano.

A recusa de escrever em ano de histórico (`services/dat_historico.exigir_ano_gravavel`) tem de sair daqui, do validador do
CAMPO, e não do `perform_create` da view: o DRF roda os validadores de unicidade (município, projeto, ano) depois dos de campo
e antes de qualquer `validate()`. Com a recusa mais tarde, quem tenta gravar o ano de histórico de uma chave que já existe
receberia o erro de duplicata, e quem tenta uma chave nova receberia o de histórico: a diferença diria que a linha existe.

Sem `request` no contexto (o serializer usado por uma tarefa ou comando) é a máquina: não há recusa.
"""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false, reportAttributeAccessIssue=false, reportUnknownParameterType=false, reportUnknownArgumentType=false

from __future__ import annotations

from typing import Any

from rest_framework import serializers  # type: ignore[attr-defined]

from apps.core.services.dat_historico import exigir_ano_gravavel


def ano_gravavel(serializer: serializers.BaseSerializer[Any], ano: int | None, campo: str = "ano") -> int | None:
    """Devolve `ano`, ou levanta o erro de validação em `campo` se quem grava não é do histórico e o ano é de histórico."""
    request = serializer.context.get("request")
    if request is not None:
        exigir_ano_gravavel(request.user, ano, campo=campo)
    return ano
