"""
Cálculo de `DATRegistro.nr_codigos` por linha de compra (contrato v5).

Os 10% são bônus POR compra de professor, arredondando cada compra para cima e
só depois somando — difere do agregado quando uma variante tem 2+ compras de
professor. Kit de aluno usa `ceil(qtde / divisor)`, sem 10%. `conta_para_codigos`
exclui as compras que a planilha não conta (ex.: kits AVALIAR de GESTÃO ESCOLAR).

Aritmética `Decimal` (nunca `float`): `float(Decimal("1.1")) == 1.1000000000000001`
faz o `ceil` estourar +1. Ver `REGRA-10-PORCENTO-CODIGOS.md` §6.
"""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportOperatorIssue=false, reportCallIssue=false, reportUnnecessaryComparison=false

from __future__ import annotations

from datetime import date
from decimal import ROUND_CEILING, Decimal
from typing import TYPE_CHECKING

from django.db import IntegrityError, transaction
from django.db.models import Count, Q, Sum
from django.db.models.functions import Coalesce

if TYPE_CHECKING:
    from apps.core.models.dat_compra import DATCompra
    from apps.core.models.dat_registro import DATRegistro
    from apps.core.models.organizacao import Projeto, ProjetoGeral
    from apps.core.models.usuario import Usuario


def codigos_da_compra(compra: DATCompra, pg: ProjetoGeral) -> int:
    """Códigos gerados por UMA compra, segundo a regra do projeto_geral do registro."""
    if not compra.conta_para_codigos:
        return 0
    tipo_calc = pg.tipo_calculo_codigos
    if tipo_calc == "por_aluno":
        if compra.tipo != "Aluno" or not pg.divisor_aluno:
            return 0
        base = Decimal(compra.quantidade) / Decimal(pg.divisor_aluno)
    elif tipo_calc == "por_professor":
        if compra.tipo != "Professor" or not pg.multiplicador_professor:
            return 0
        base = Decimal(compra.quantidade) * pg.multiplicador_professor
    else:  # nao_aplicavel
        return 0
    return int(base.to_integral_value(rounding=ROUND_CEILING))


def calcular_nr_codigos(registro: DATRegistro) -> int | None:
    """
    Soma dos códigos das compras do registro (município × projeto, ativas).

    Cohort anual (decisão do dono): conta SÓ as compras cujo `ano_uso` bate com
    `registro.ano` — cada ano tem seu número, sem inflar o total somando 2026 + 2027 +
    sem-ano no mesmo balde. `registro.ano=None` é o bucket PENDENTE: conta só as compras
    `ano_uso IS NULL` (NÃO_CLASSIFICADO), via `filter(ano_uso=None)`.

    `None` quando o projeto_geral não gera códigos (`nao_aplicavel`) ou não existe —
    preserva a semântica de "em branco" da planilha. A regra vem SEMPRE do
    `registro.projeto_geral` (FK NOT NULL), nunca da compra.
    """
    if not registro.projeto_geral_id:
        return None
    pg = registro.projeto_geral
    if pg.tipo_calculo_codigos == "nao_aplicavel":
        return None

    from apps.core.models.dat_compra import DATCompra

    compras = DATCompra.objects.filter(
        municipio_id=registro.municipio_id,
        projeto_id=registro.projeto_id,
        ano_uso=registro.ano,  # ano=None → ano_uso IS NULL (bucket pendente/NÃO_CLASSIFICADO)
        ativo=True,
    )
    return sum(codigos_da_compra(c, pg) for c in compras)


def quantidades_compradas(registro: DATRegistro) -> tuple[int, int]:
    """
    Alunos e professores comprados do registro: soma de `quantidade` das compras ativas do mesmo
    município, projeto e `ano_uso = registro.ano`, separadas pelo lado do kit (`tipo`).

    Só o registro com `numeros_da_compra=True` usa isto; o digitado nunca é tocado. `ano=None` casa com
    `ano_uso IS NULL`, como em `calcular_nr_codigos`. `Sum` de zero linhas é `None`, daí o `Coalesce`.
    """
    from apps.core.models.dat_compra import DATCompra

    soma = DATCompra.objects.filter(
        municipio_id=registro.municipio_id,
        projeto_id=registro.projeto_id,
        ano_uso=registro.ano,
        ativo=True,
    ).aggregate(
        alunos=Coalesce(Sum("quantidade", filter=Q(tipo="Aluno")), 0),
        professores=Coalesce(Sum("quantidade", filter=Q(tipo="Professor")), 0),
    )
    return soma["alunos"], soma["professores"]


def garantir_registro(compra: DATCompra, usuario: Usuario) -> DATRegistro | None:
    """
    Cria o registro de chaves que a compra pede, marcado `numeros_da_compra=True`; devolve o criado.

    Devolve `None` (nada criado) quando a compra está desativada (a soma e o comando só contam compra ativa),
    o projeto não tem coleção ou já existe registro do par (município, projeto, ano) — procurado SEM a coleção, para não duplicar o registro de um par cuja
    coleção difere. `.exists()` + `create`, e não `get_or_create`: o `get` dele estoura
    `MultipleObjectsReturned` justamente nesse caso. Quem chama recalcula (`recompute_registros`).

    FC-07: outra requisição pode gravar o registro do mesmo par entre o `.exists()` e o `create`; a unique
    pega e o savepoint desfaz só a criação, sem derrubar a compra de quem chamou. Outro IntegrityError sobe.
    """
    from apps.core.models.dat_registro import DATRegistro

    if not compra.ativo:
        return None
    projeto_geral_id = compra.projeto.projeto_geral_id
    if projeto_geral_id is None:
        return None
    do_par = DATRegistro.objects.filter(
        municipio_id=compra.municipio_id, projeto_id=compra.projeto_id, ano=compra.ano_uso
    )
    if do_par.exists():
        return None
    try:
        with transaction.atomic():
            return DATRegistro.objects.create(
                municipio_id=compra.municipio_id,
                projeto_id=compra.projeto_id,
                projeto_geral_id=projeto_geral_id,
                ano=compra.ano_uso,
                numeros_da_compra=True,
                created_by=usuario,
            )
    except IntegrityError:
        if do_par.exists():
            return None
        raise


# Campos que só saem do padrão quando alguém digitou (ou a planilha trouxe): número, turma, etapa, data, observação.
_CAMPOS_DO_REGISTRO_VAZIO = (
    "aluno_qtde",
    "professor_qtde",
    "nr_codigos_planilha",
    "reuniao_dat",
    "turma_formar_id",
    "turma_formar_status",
    "chaves_inscricao_status",
    "chaves_inscricao_data",
    "instrucoes_status",
    "instrucoes_data",
    "envio_codigos_status",
    "envio_codigos_data",
    "obs_formar",
    "alunos_recebidos_status",
    "alunos_recebidos_datas",
    "alunos_validados_status",
    "alunos_validados_datas",
    "alunos_importados_status",
    "alunos_importados_datas",
    "obs_avaliar",
)


def registro_vazio_a_preencher(registro: DATRegistro) -> bool:
    """
    Registro sem a marca que ainda está como nasceu (o que o `split_dat_registros` deixa para o ano de compra
    que faltava): números nulos, sem turma e com todas as etapas, datas e observações no padrão do modelo.

    Não há dado digitado a proteger, então o comando `criar_registros_das_compras` o marca e o preenche com a
    soma das compras. Qualquer número, turma, etapa, data ou observação já gravados tiram o registro daqui.
    """
    if registro.numeros_da_compra:
        return False
    return all(
        getattr(registro, nome) == registro._meta.get_field(nome).get_default() for nome in _CAMPOS_DO_REGISTRO_VAZIO
    )


def tipo_de_compra_sugerido(municipio_id: int, projeto: Projeto, ano_uso: int, data_compra: date) -> str:
    """
    Tipo da compra que está para entrar: conta as DATAS distintas ANTERIORES de compras ativas do mesmo
    município e `ano_uso`, na mesma coleção do projeto (ou no mesmo projeto, se ele não tem coleção).

    Estritamente anterior: linhas da mesma nota, no mesmo dia, não contam umas às outras. 0 → primeira,
    1 → adicional_1, 2 → adicional_2, 3 ou mais → adicional_3. A coleção só entra no filtro quando não é
    nula: `projeto__projeto_geral_id=None` viraria `IS NULL` e juntaria todos os projetos sem coleção
    (mesma armadilha de `compra_elegibilidade`). Compra sem data some sozinha do `__lt`.
    """
    from apps.core.models.dat_compra import DATCompra

    projeto_geral_id = projeto.projeto_geral_id
    escopo = Q(projeto__projeto_geral_id=projeto_geral_id) if projeto_geral_id is not None else Q(projeto_id=projeto.pk)
    anteriores = DATCompra.objects.filter(
        escopo, municipio_id=municipio_id, ano_uso=ano_uso, ativo=True, data_compra__lt=data_compra
    ).aggregate(n=Count("data_compra", distinct=True))["n"]
    return ("primeira", "adicional_1", "adicional_2", "adicional_3")[min(anteriores, 3)]


def recompute_registros(municipio_id: int, projeto_id: int) -> int:
    """
    Recalcula `nr_codigos` dos registros do par (município, projeto) via `bulk_update`.

    Usado pela passada final do importer, pelos hooks do `DATCompraViewSet` e pelo
    command de backfill. `bulk_update` não re-dispara `save()` (sem recursão).
    Retorna quantos registros foram atualizados.
    """
    from apps.core.models.dat_registro import DATRegistro

    regs = list(
        DATRegistro.objects.filter(municipio_id=municipio_id, projeto_id=projeto_id).select_related("projeto_geral")
    )
    for reg in regs:
        reg.nr_codigos = calcular_nr_codigos(reg)
    if regs:
        DATRegistro.objects.bulk_update(regs, ["nr_codigos"])
    # Só os marcados têm alunos/professores recalculados; os digitados ficam como estão.
    marcados = [reg for reg in regs if reg.numeros_da_compra]
    for reg in marcados:
        reg.aluno_qtde, reg.professor_qtde = quantidades_compradas(reg)
    if marcados:
        DATRegistro.objects.bulk_update(marcados, ["aluno_qtde", "professor_qtde"])
    return len(regs)


def recompute_all() -> int:
    """
    Recalcula `nr_codigos` de TODOS os registros (e alunos/professores dos marcados `numeros_da_compra`).
    Retorna quantos tiveram o `nr_codigos` alterado.

    Usado pela passada final do importer (após dat_compra/dat_registro) e pelo command
    de backfill. `ponytail:` faz 1 query de compras por registro (N+1) — aceitável para
    um passo de import/backfill (rodado raramente, ~1000 registros).
    """
    from apps.core.models.dat_registro import DATRegistro

    regs = list(DATRegistro.objects.select_related("projeto_geral"))
    alterados = 0
    for reg in regs:
        novo = calcular_nr_codigos(reg)
        if reg.nr_codigos != novo:
            reg.nr_codigos = novo
            alterados += 1
    if regs:
        DATRegistro.objects.bulk_update(regs, ["nr_codigos"])
    # Só os marcados têm alunos/professores recalculados; os digitados ficam como estão.
    marcados = [reg for reg in regs if reg.numeros_da_compra]
    for reg in marcados:
        reg.aluno_qtde, reg.professor_qtde = quantidades_compradas(reg)
    if marcados:
        DATRegistro.objects.bulk_update(marcados, ["aluno_qtde", "professor_qtde"])
    return alterados
