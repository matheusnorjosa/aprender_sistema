"""
AS v2 — Virada de ano (PR 5a de 7): o validador do campo do ano nos serializers de compra, registro, cadastro, ação e plano.

A recusa de escrever em ano de histórico (`services/dat_historico.exigir_ano_gravavel`) tem de sair daqui, do validador do
CAMPO, e não do `perform_create` da view: o DRF roda os validadores de unicidade (município, projeto, ano) depois dos de campo
e antes de qualquer `validate()`. Com a recusa mais tarde, quem tenta gravar o ano de histórico de uma chave que já existe
receberia o erro de duplicata, e quem tenta uma chave nova receberia o de histórico: a diferença diria que a linha existe.

A MÁQUINA (uma tarefa, um comando) se declara: `context={"maquina": True}`, e só ela não é recusada. Antes a máquina era a ausência do
`request` (A6 do #2505, A10 do #2507), e um chamador novo que o esquecesse contava e gravava o histórico inteiro. Sem o `request` e sem a
marca vale o usuário nulo: só o corrente, e a escrita no histórico é recusada (com o interruptor desligado, nada é recusado).
"""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false, reportAttributeAccessIssue=false, reportUnknownParameterType=false, reportUnknownArgumentType=false

from __future__ import annotations

from typing import Any

from rest_framework import serializers  # type: ignore[attr-defined]

from apps.core.services.dat_historico import exigir_ano_gravavel
from apps.core.services.visibilidade_ano import UsuarioOuNulo

CONTEXTO_DA_MAQUINA = "maquina"


def e_a_maquina(serializer: serializers.BaseSerializer[Any]) -> bool:
    """O chamador se declarou máquina (`context={"maquina": True}`). Só o booleano `True` vale."""
    return serializer.context.get(CONTEXTO_DA_MAQUINA) is True


def usuario_do_contexto(serializer: serializers.BaseSerializer[Any]) -> UsuarioOuNulo:
    """Quem lê ou grava: o `request.user`, ou `None` (o usuário nulo, que só vê o corrente) quando o contexto não tem `request`."""
    request = serializer.context.get("request")
    return request.user if request is not None else None


def ano_gravavel(serializer: serializers.BaseSerializer[Any], ano: int | None, campo: str = "ano") -> int | None:
    """Devolve `ano`, ou levanta o erro de validação em `campo` se quem grava não é do histórico e o ano é de histórico."""
    if not e_a_maquina(serializer):
        exigir_ano_gravavel(usuario_do_contexto(serializer), ano, campo=campo)
    return ano
