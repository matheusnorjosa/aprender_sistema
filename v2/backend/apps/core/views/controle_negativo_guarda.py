"""Arquivo TEMPORÁRIO: controle negativo da guarda da visibilidade por ano (#2458, PR de CI). Será revertido."""

from apps.core.models import Solicitacao


def leitura_de_controle_da_guarda() -> int:
    return Solicitacao.objects.filter(pk=0).count()
