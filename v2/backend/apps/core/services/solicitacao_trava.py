"""Trava de linha da `Solicitacao` para quem decide ou muda o estado dela."""

from __future__ import annotations

from apps.core.exceptions import APIError
from apps.core.models import Solicitacao


def travar_solicitacao(pk: int) -> Solicitacao:
    """`select_for_update` da linha, dentro do `atomic` de quem chama.

    A view já achou a linha (`get_object`); se outro Excluir a apagou antes da trava, a ação chega aqui sem linha.
    Sem este tratamento seria `DoesNotExist`, que vira 500: o certo é 404, como se a view tivesse chegado depois.
    """
    try:
        return Solicitacao.objects.select_for_update().get(pk=pk)
    except Solicitacao.DoesNotExist:
        raise APIError(
            code="NOT_FOUND",
            message="Esta solicitação foi excluída enquanto você agia. Recarregue a lista.",
            status_code=404,
        ) from None
