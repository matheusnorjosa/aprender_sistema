"""Arquivo descartável: prova da guarda da virada no modo "afetados" (PR que só muda uma view). Não mesclar."""

from apps.core.models import Solicitacao


def total_de_solicitacoes_sem_filtro() -> int:
    return Solicitacao.objects.count()
