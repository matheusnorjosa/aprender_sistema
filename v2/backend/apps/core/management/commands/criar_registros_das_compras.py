"""
Cria os registros de chaves (`DATRegistro`, marcados `numeros_da_compra`) que faltam para as compras ativas
já gravadas. Roda DEPOIS da carga da virada, com dry-run e o OK de Matheus; a carga em si não muda
(`export_contract_importer` não cria registro).

Dry-run por padrão: só conta. `--apply --as-user <cpf>` cria pela mesma `garantir_registro` da tela de
Compras, grava um `AuditLog` CREATE por registro (só ids) e recalcula os pares afetados. Idempotente.
A saída traz só números: nenhum nome de município ou de pessoa.
"""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportAttributeAccessIssue=false

from __future__ import annotations

from typing import Any

from django.core.management.base import BaseCommand, CommandError, CommandParser
from django.db import transaction

from apps.core.imports.normalization import normalize_cpf_digits
from apps.core.models import AuditLog, DATCompra, DATRegistro, Usuario
from apps.core.services.dat_codigos import garantir_registro, recompute_registros


class Command(BaseCommand):
    help = "Cria os DATRegistro (números da compra) que faltam para as compras ativas. Dry-run por padrão."

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument("--apply", action="store_true", default=False, help="Grava. Exige --as-user.")
        parser.add_argument(
            "--as-user", dest="as_user", default=None, help="CPF do usuário-ator (created_by) do --apply."
        )

    def _ator(self, cpf_raw: str | None) -> Usuario:
        """Mesma resolução do `import_export_contract`: CPF em `username` ou `cpf`; falha alto se não achar."""
        if not cpf_raw:
            raise CommandError("--apply exige --as-user <cpf>.")
        digits = normalize_cpf_digits(cpf_raw)
        ator = Usuario.objects.filter(username=digits).first() or Usuario.objects.filter(cpf=digits).first()
        if ator is None:
            raise CommandError("--as-user: usuário não encontrado.")
        return ator

    def handle(self, *args: Any, **opts: Any) -> None:
        apply: bool = opts["apply"]
        ator = self._ator(opts.get("as_user")) if apply else None

        # ponytail: carga única (~milhares de compras): uma passada em Python, 1 consulta de existência por
        # par. Se virar rotina, trocar por um `Exists`/anti-join no banco e `bulk_create`.
        vistos: set[tuple[int, int, int | None]] = set()
        faltam: list[DATCompra] = []
        ja_existiam = sem_colecao = 0
        for compra in DATCompra.objects.filter(ativo=True).select_related("projeto").order_by("id"):
            par = (compra.municipio_id, compra.projeto_id, compra.ano_uso)
            if par in vistos:
                continue
            vistos.add(par)
            if compra.projeto.projeto_geral_id is None:
                sem_colecao += 1
            elif DATRegistro.objects.filter(municipio_id=par[0], projeto_id=par[1], ano=par[2]).exists():
                ja_existiam += 1
            else:
                faltam.append(compra)

        criados = 0
        if apply and ator is not None:
            with transaction.atomic():
                for compra in faltam:
                    registro = garantir_registro(compra, ator)
                    if registro is None:  # criado entre a contagem e aqui
                        continue
                    AuditLog.objects.create(
                        usuario=ator,
                        action=AuditLog.Action.CREATE,
                        model_name="DATRegistro",
                        details={
                            "registro_id": registro.id,
                            "municipio_id": registro.municipio_id,
                            "projeto_id": registro.projeto_id,
                            "ano": registro.ano,
                            "origem": "criar_registros_das_compras",
                        },
                    )
                    recompute_registros(registro.municipio_id, registro.projeto_id)
                    criados += 1

        self.stdout.write(f"Pares sem registro: {len(faltam)}")
        self.stdout.write(f"Criados: {criados}")
        self.stdout.write(f"Já existiam: {ja_existiam}")
        self.stdout.write(f"Sem coleção: {sem_colecao}")
        if not apply:
            self.stdout.write("Dry-run: nada foi gravado. Para criar: --apply --as-user <cpf>.")
