"""
Cria os registros de chaves (`DATRegistro`, marcados `numeros_da_compra`) que faltam para as compras ativas e
preenche os registros vazios que o `split_dat_registros` deixou. Roda DEPOIS da carga da virada (e do split dela),
com backup de menos de 24 h, dry-run e o OK de Matheus; a carga em si não muda.

- Dry-run por padrão: só números (nenhum nome de município ou de pessoa), por município+projeto+ano.
- `--apply --as-user <cpf> --esperado N`: grava, na mesma transação, só se a lista recalculada (criar + preencher)
  tiver o tamanho N que o dry-run mostrou em "A gravar"; senão aborta sem gravar.
- Criar: pela mesma `garantir_registro` da tela de Compras; `AuditLog` CREATE por registro.
- Preencher: registro sem a marca, sem número, sem turma e com as etapas no estado inicial vira marcado e recebe a
  soma das compras (`registro_vazio_a_preencher`); `AuditLog` UPDATE por registro. O que tem dado digitado não muda.
- Idempotente: rodar de novo grava 0.
"""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportAttributeAccessIssue=false

from __future__ import annotations

from collections import Counter
from typing import Any

from django.core.management.base import BaseCommand, CommandError, CommandParser
from django.db import transaction

from apps.core.imports.normalization import normalize_cpf_digits
from apps.core.models import AuditLog, DATCompra, DATRegistro, Usuario
from apps.core.services.dat_codigos import garantir_registro, recompute_registros, registro_vazio_a_preencher

ORIGEM = "criar_registros_das_compras"


def _trilha(ator: Usuario, acao: Any, registro: DATRegistro) -> None:
    """AuditLog do registro criado ou preenchido: só ids e a origem."""
    AuditLog.objects.create(
        usuario=ator,
        action=acao,
        model_name="DATRegistro",
        details={
            "registro_id": registro.id,
            "municipio_id": registro.municipio_id,
            "projeto_id": registro.projeto_id,
            "ano": registro.ano,
            "origem": ORIGEM,
        },
    )


class Command(BaseCommand):
    help = (
        "Cria os DATRegistro (números da compra) que faltam e preenche os vazios do split. "
        "Dry-run por padrão; --apply exige --as-user e --esperado."
    )

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument("--apply", action="store_true", default=False, help="Grava. Exige --as-user e --esperado.")
        parser.add_argument(
            "--as-user", dest="as_user", default=None, help="CPF do usuário-ator (created_by) do --apply."
        )
        parser.add_argument(
            "--esperado",
            dest="esperado",
            type=int,
            default=None,
            help='O "A gravar (criar + preencher)" do dry-run. Se a lista recalculada tiver outro tamanho, aborta.',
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
        esperado: int | None = opts.get("esperado")
        ator = self._ator(opts.get("as_user")) if apply else None
        if apply and esperado is None:
            raise CommandError('--apply exige --esperado <N> (o "A gravar (criar + preencher)" do dry-run).')

        # ponytail: carga única (~milhares de compras): uma passada em Python e 1 consulta de existência por
        # município+projeto+ano. Se virar rotina, trocar por um `Exists`/anti-join no banco e `bulk_create`.
        trios: dict[tuple[int, int, int | None], dict[str, Any]] = {}
        for compra in DATCompra.objects.filter(ativo=True).select_related("projeto__projeto_geral").order_by("id"):
            trio = trios.setdefault(
                (compra.municipio_id, compra.projeto_id, compra.ano_uso),
                {"compra": compra, "soma": 0, "lado_vazio": False, "conta": False},
            )
            if compra.tipo in (DATCompra.Tipo.ALUNO, DATCompra.Tipo.PROFESSOR):
                trio["soma"] += compra.quantidade
            else:
                trio["lado_vazio"] = True
            trio["conta"] = trio["conta"] or compra.conta_para_codigos

        criar: list[tuple[tuple[int, int, int | None], dict[str, Any]]] = []
        preencher: list[tuple[DATRegistro, dict[str, Any]]] = []
        ja_existiam = sem_colecao = 0
        for chave, trio in trios.items():
            if trio["compra"].projeto.projeto_geral_id is None:
                sem_colecao += 1
                continue
            registro = (
                DATRegistro.objects.filter(municipio_id=chave[0], projeto_id=chave[1], ano=chave[2])
                .order_by("id")
                .first()
            )
            if registro is None:
                criar.append((chave, trio))
            elif registro_vazio_a_preencher(registro):
                preencher.append((registro, trio))
            else:
                ja_existiam += 1

        a_gravar = [trio for _, trio in criar] + [trio for _, trio in preencher]
        # O split já reatribui o registro sem ano que é o único do par: se ele ainda está ao lado do ano que falta,
        # o split provavelmente não rodou e o marcado nasceria ao lado do registro plano.
        com_plano_ao_lado = sum(
            1
            for (mid, pid, ano), _ in criar
            if ano is not None
            and DATRegistro.objects.filter(municipio_id=mid, projeto_id=pid, ano__isnull=True).exists()
        )
        por_ano = Counter(ano for (_, _, ano), _ in criar)

        if apply and len(a_gravar) != esperado:
            raise CommandError(
                f"A lista recalculada tem {len(a_gravar)} para gravar ({len(criar)} a criar e {len(preencher)} a "
                + f"preencher), e o esperado era {esperado}. Nada foi gravado."
            )

        criados = preenchidos = 0
        if apply and ator is not None:
            with transaction.atomic():
                for (mid, pid, _), trio in criar:
                    registro = garantir_registro(trio["compra"], ator)
                    if registro is None:  # criado entre a contagem e aqui
                        continue
                    _trilha(ator, AuditLog.Action.CREATE, registro)
                    recompute_registros(mid, pid)
                    criados += 1
                for registro, _ in preencher:
                    registro.numeros_da_compra = True
                    registro.updated_by = ator
                    registro.save()  # a soma das compras e o nr_codigos saem do save() dos marcados
                    _trilha(ator, AuditLog.Action.UPDATE, registro)
                    recompute_registros(registro.municipio_id, registro.projeto_id)
                    preenchidos += 1

        escrever = self.stdout.write
        escrever(f"Município+projeto+ano com compra ativa: {len(trios)}")
        escrever(f"Sem coleção: {sem_colecao}")
        escrever(f"Já existiam: {ja_existiam}")
        escrever(f"Vazios a preencher: {len(preencher)}")
        escrever(f"Município+projeto+ano sem registro: {len(criar)}")
        for ano in sorted(a for a in por_ano if a is not None):
            escrever(f"A criar em {ano}: {por_ano[ano]}")
        escrever(f"A criar sem ano: {por_ano[None]}")  # sempre: zero é um número que o dry-run precisa mostrar
        escrever(f"A gravar com soma 0: {sum(1 for t in a_gravar if t['soma'] == 0)}")
        escrever(f"A gravar com compra de lado vazio: {sum(1 for t in a_gravar if t['lado_vazio'])}")
        escrever(f"A gravar só com compras que não contam para códigos: {sum(1 for t in a_gravar if not t['conta'])}")
        sem_calculo = sum(
            1 for t in a_gravar if t["compra"].projeto.projeto_geral.tipo_calculo_codigos == "nao_aplicavel"
        )
        escrever(f"A gravar em coleção sem cálculo de códigos: {sem_calculo}")
        escrever(f"Com registro sem ano ao lado (split pendente?): {com_plano_ao_lado}")
        escrever(f"A gravar (criar + preencher): {len(a_gravar)}")
        escrever(f"Criados: {criados}")
        escrever(f"Preenchidos: {preenchidos}")
        if com_plano_ao_lado:
            aviso = f"Atenção: {com_plano_ao_lado} a criar têm registro sem ano no mesmo município+projeto; o "
            aviso += "split_dat_registros parece não ter rodado. Rode o split antes de gravar."
            escrever(self.style.WARNING(aviso))
        if not apply:
            escrever(f"Dry-run: nada foi gravado. Para gravar: --apply --as-user <cpf> --esperado {len(a_gravar)}.")
