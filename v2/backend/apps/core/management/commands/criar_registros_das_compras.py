"""
Cria os registros de chaves (`DATRegistro`, marcados `numeros_da_compra`) que faltam para as compras ativas e
preenche os registros vazios que o `split_dat_registros_por_ano` deixou. Roda DEPOIS da carga da virada (e do split dela),
com backup de menos de 24 h, dry-run e o OK de Matheus; a carga em si não muda.

- Dry-run por padrão: só números (nenhum nome de município ou de pessoa), por município+projeto+ano.
- `--apply --as-user <cpf> --esperado N`: grava, na mesma transação, só se a lista recalculada (criar + preencher)
  tiver o tamanho N que o dry-run mostrou em "A gravar"; senão aborta sem gravar.
- Criar: pela mesma `garantir_registro` da tela de Compras; `AuditLog` CREATE por registro.
- Preencher: registro sem a marca, sem número, sem turma e com as etapas no estado inicial vira marcado e recebe a
  soma das compras (`registro_vazio_a_preencher`); `AuditLog` UPDATE por registro. O que tem dado digitado não muda.
  No `--apply` o registro é relido com trava (`select_for_update(of=("self",))`, sem JOIN) e conferido de novo antes
  de gravar, e só marca se o trio ainda tem compra ativa; cada criação relê a compra (ainda ativa?) e roda num
  savepoint. O que mudou nesse intervalo (digitado, apagado, compra desativada, par que ganhou registro,
  `IntegrityError` da unique) é pulado e contado em "Mudou
  durante a gravação"; com esse número acima de 0 o comando grava o resto, confirma a transação e só então termina
  com `CommandError` de código de saída 3 (o 2 é do argparse, para argumento errado, e o 1 é o erro que não grava).
  A causa de cada `IntegrityError` vai para o log (só ids e a mensagem do banco).
- Município+projeto+ano com mais de um registro (coleções diferentes) não é criado nem preenchido: só é contado.
- Idempotente: rodar de novo grava 0.
"""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportAttributeAccessIssue=false

from __future__ import annotations

import logging
from collections import Counter
from typing import Any

from django.core.management.base import BaseCommand, CommandError, CommandParser
from django.db import IntegrityError, transaction

from apps.core.imports.normalization import normalize_cpf_digits
from apps.core.models import AuditLog, DATCompra, DATRegistro, Usuario
from apps.core.services.dat_codigos import garantir_registro, recompute_registros, registro_vazio_a_preencher

ORIGEM = "criar_registros_das_compras"
# 3, e não 2: o argparse sai com 2 quando um argumento está errado, e aí nada foi gravado.
CODIGO_DE_SAIDA_MUDOU = 3

logger = logging.getLogger(__name__)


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
        ja_existiam = sem_colecao = com_varios = 0
        for chave, trio in trios.items():
            if trio["compra"].projeto.projeto_geral_id is None:
                sem_colecao += 1
                continue
            registros = list(
                DATRegistro.objects.filter(municipio_id=chave[0], projeto_id=chave[1], ano=chave[2]).order_by("id")[:2]
            )
            if len(registros) > 1:  # a unique inclui a coleção: só coexistem com coleções diferentes; ninguém mexe
                com_varios += 1
            elif not registros:
                criar.append((chave, trio))
            elif registro_vazio_a_preencher(registros[0]):
                preencher.append((registros[0], trio))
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

        escrever = self.stdout.write
        criados = preenchidos = mudaram = 0
        if apply and ator is not None:
            if com_plano_ao_lado:  # antes de qualquer gravação; avisa e segue, não aborta
                aviso = f"Atenção, antes de gravar: {com_plano_ao_lado} a criar têm registro sem ano no mesmo "
                aviso += "município+projeto; o split_dat_registros_por_ano parece não ter rodado. Gravando mesmo assim."
                escrever(self.style.WARNING(aviso))
            with transaction.atomic():
                for (mid, pid, ano), trio in criar:
                    # A compra do dry-run pode ter sido desativada: vale a primeira ainda ativa do trio, se houver.
                    compra = (
                        DATCompra.objects.filter(municipio_id=mid, projeto_id=pid, ano_uso=ano, ativo=True)
                        .select_related("projeto")
                        .order_by("id")
                        .first()
                    )
                    registro = None
                    try:
                        with transaction.atomic():  # savepoint: a unique que pegar uma corrida desfaz só esta criação
                            if compra is not None:
                                registro = garantir_registro(compra, ator)
                            if registro is not None:
                                _trilha(ator, AuditLog.Action.CREATE, registro)
                                recompute_registros(mid, pid)
                    except IntegrityError as erro:
                        logger.warning(
                            "criar_registros_das_compras: IntegrityError no trio municipio=%s projeto=%s ano=%s, "
                            "não gravado: %s",
                            mid,
                            pid,
                            ano,
                            erro,
                        )
                        registro = None
                    if registro is None:  # sem compra ativa, criado por outro entre a contagem e aqui, ou corrida
                        mudaram += 1
                        continue
                    criados += 1
                for lido, _ in preencher:
                    # A leitura do dry-run pode estar velha: relê com trava e confere de novo antes de regravar a linha.
                    # `of=("self",)` e `order_by()`: sem eles o `Meta.ordering` juntaria `core_municipio` e o trava também.
                    registro = DATRegistro.objects.select_for_update(of=("self",)).order_by().filter(pk=lido.pk).first()
                    # Também a compra: marcar o registro sem compra ativa gravaria 0/0, que a tela não corrige.
                    if (
                        registro is None
                        or not registro_vazio_a_preencher(registro)
                        or not DATCompra.objects.filter(
                            municipio_id=registro.municipio_id,
                            projeto_id=registro.projeto_id,
                            ano_uso=registro.ano,
                            ativo=True,
                        ).exists()
                    ):
                        mudaram += 1
                        continue
                    registro.numeros_da_compra = True
                    registro.updated_by = ator
                    registro.save()  # a soma das compras e o nr_codigos saem do save() dos marcados
                    _trilha(ator, AuditLog.Action.UPDATE, registro)
                    recompute_registros(registro.municipio_id, registro.projeto_id)
                    preenchidos += 1

        escrever(f"Município+projeto+ano com compra ativa: {len(trios)}")
        escrever(f"Sem coleção: {sem_colecao}")
        escrever(f"Já existiam: {ja_existiam}")
        escrever(f"Vazios a preencher: {len(preencher)}")
        escrever(f"Município+projeto+ano sem registro: {len(criar)}")
        escrever(f"Município+projeto+ano com mais de um registro (não mexido): {com_varios}")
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
        escrever(f"Mudou durante a gravação (não gravado): {mudaram}")
        if not apply:
            if com_plano_ao_lado:
                aviso = f"PARE: {com_plano_ao_lado} a criar têm registro sem ano no mesmo município+projeto; o split "
                aviso += "parece não ter rodado. Rode primeiro split_dat_registros_por_ano --dry-run; só grave (ele "
                aviso += "grava por padrão e não deixa AuditLog) com backup do dia e OK de Matheus; depois refaça este dry-run."
                escrever(self.style.WARNING(aviso))
            escrever(f"Dry-run: nada foi gravado. Para gravar: --apply --as-user <cpf> --esperado {len(a_gravar)}.")
        if mudaram:
            # Depois do `with transaction.atomic()`: o que foi gravado já está confirmado. O código 3 só avisa o operador.
            aviso = (
                f"ATENÇÃO: {mudaram} NÃO GRAVADOS PORQUE MUDARAM DURANTE A GRAVAÇÃO; O RESTO FOI GRAVADO E CONFIRMADO."
            )
            escrever(self.style.WARNING(aviso))
            escrever('Não repita o --apply: refaça o dry-run, leia o novo "A gravar" e só grave com o OK de Matheus.')
            raise CommandError(
                f"{mudaram} não gravados (mudaram durante a gravação); o resto foi gravado e confirmado.",
                returncode=CODIGO_DE_SAIDA_MUDOU,
            )
