"""
`semear_funcoes_setor` (LIB-64 PR 2, decisão do dono de 01/12/2026): grava as 5 funções padrão e a versão 1 nas
gerências que não têm função nenhuma. Ensaio por padrão; `--aplicar` grava.

Para que serve: a gerência criada por uma versão de antes do PR 2 (volta de imagem, `DEPLOY_CHECKLIST.md`) nasce
sem funções, e a migração 0143 já aplicada não roda de novo. Depois de repromover, se o `rbac_diff --auditar`
mostrar "sem versão", rode este comando. A regra é a da 0143: capacidades do perfil (`criar_funcoes_padrao`) e
`origem="migracao"`. Gerência que já tem alguma função não é tocada. Sem dado pessoal na saída.
"""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from django.core.management.base import BaseCommand

from apps.core.models import Gerencia
from apps.core.services.funcoes_setor import criar_funcoes_padrao

if TYPE_CHECKING:
    from argparse import ArgumentParser


class Command(BaseCommand):
    help = "Grava as funções padrão nas gerências sem função (ensaio por padrão; --aplicar grava)"

    def add_arguments(self, parser: ArgumentParser) -> None:
        parser.add_argument("--aplicar", action="store_true", help="Grava (sem isto, só mostra o que faria)")

    def handle(self, *args: Any, **options: Any) -> None:
        sem_funcao = list(Gerencia.objects.filter(funcoes_setor__isnull=True).order_by("nome"))
        modo = "aplicado" if options["aplicar"] else "ensaio, nada gravado"
        for gerencia in sem_funcao:
            self.stdout.write(f"  g{gerencia.pk} {gerencia.nome} (perfil {gerencia.perfil})")
            if options["aplicar"]:
                criar_funcoes_padrao(gerencia, origem="migracao")
        self.stdout.write(f"semear_funcoes_setor: {len(sem_funcao)} gerência(s) sem função ({modo})")
