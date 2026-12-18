"""Comando `criar_registros_das_compras`: cria os registros de chaves (marcados "números da compra") que
faltam para as compras ativas já gravadas, depois da carga da virada.

Dry-run por padrão. `--apply` exige `--as-user` (CPF) e grava um `AuditLog` CREATE por registro criado,
só com ids. A saída traz só números: nenhum nome de município ou de pessoa.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportOptionalMemberAccess=false

from __future__ import annotations

import re
from datetime import date
from io import StringIO

from django.core.management import call_command
from django.core.management.base import CommandError

import pytest

from apps.core.models import AuditLog, DATCompra, DATRegistro, ProjetoGeral
from apps.core.tests.factories import MunicipioFactory, ProjetoFactory, UsuarioFactory

pytestmark = pytest.mark.django_db

CPF = "11144477735"
CPF_COM_MASCARA = "111.444.777-35"


@pytest.fixture
def ator():
    return UsuarioFactory(username=CPF, password="x", cpf=CPF, first_name="Fulana", last_name="Operadora")


@pytest.fixture
def cenario(ator):
    """Dois municípios, uma coleção com 2 projetos e um projeto sem coleção."""
    pg = ProjetoGeral.objects.create(
        nome="PG Comando", usa_avaliar=False, tipo_calculo_codigos="por_aluno", divisor_aluno=20
    )
    return {
        "ator": ator,
        "pg": pg,
        "mun_a": MunicipioFactory(nome="Cidade Sigilosa A", uf="CE", ativo=True),
        "mun_b": MunicipioFactory(nome="Cidade Sigilosa B", uf="CE", ativo=True),
        "proj": ProjetoFactory(nome="Proj Comando 1", codigo="CM01", projeto_geral=pg),
        "proj2": ProjetoFactory(nome="Proj Comando 2", codigo="CM02", projeto_geral=pg),
        "solto": ProjetoFactory(nome="Proj Solto", codigo="CM03"),
    }


def _compra(c, municipio, projeto, quantidade, tipo="Aluno", ano=2026, **kw):
    dados = {
        "municipio": c[municipio],
        "projeto": c[projeto],
        "descricao_produto": "Kit",
        "tipo": tipo,
        "quantidade": quantidade,
        "ano_uso": ano,
        "data_compra": date(2026, 3, 10),
        "created_by": c["ator"],
    }
    dados.update(kw)
    return DATCompra.objects.create(**dados)


def _roda(*args):
    out = StringIO()
    call_command("criar_registros_das_compras", *args, stdout=out)
    return out.getvalue()


def _numero(saida, rotulo):
    achou = re.search(rf"^{re.escape(rotulo)}: (\d+)$", saida, flags=re.MULTILINE)
    assert achou, f"linha '{rotulo}' ausente na saída:\n{saida}"
    return int(achou.group(1))


def test_dry_run_nao_grava_e_conta(cenario):
    c = cenario
    _compra(c, "mun_a", "proj", 40)
    _compra(c, "mun_b", "proj", 20)
    saida = _roda()
    assert DATRegistro.objects.count() == 0
    assert AuditLog.objects.filter(model_name="DATRegistro").count() == 0
    assert _numero(saida, "Pares sem registro") == 2
    assert _numero(saida, "Criados") == 0
    assert _numero(saida, "Já existiam") == 0
    assert _numero(saida, "Sem coleção") == 0


def test_dry_run_explicito_com_as_user_tambem_nao_grava(cenario):
    _compra(cenario, "mun_a", "proj", 40)
    _roda("--as-user", CPF)
    assert DATRegistro.objects.count() == 0


def test_apply_cria_so_os_que_faltam_marcados_e_com_as_somas(cenario):
    c = cenario
    _compra(c, "mun_a", "proj", 40, tipo="Aluno")
    _compra(c, "mun_a", "proj", 15, tipo="Professor", data_compra=date(2026, 4, 1))
    _compra(c, "mun_b", "proj", 20, tipo="Aluno")
    # já existe (digitado, sem marca): não se toca
    existente = DATRegistro.objects.create(
        municipio=c["mun_b"],
        projeto_geral=c["pg"],
        projeto=c["proj2"],
        ano=2026,
        aluno_qtde=7,
        professor_qtde=3,
        created_by=c["ator"],
    )
    _compra(c, "mun_b", "proj2", 500)

    saida = _roda("--apply", "--as-user", CPF_COM_MASCARA)

    assert _numero(saida, "Pares sem registro") == 2
    assert _numero(saida, "Criados") == 2
    assert _numero(saida, "Já existiam") == 1
    assert _numero(saida, "Sem coleção") == 0
    criados = DATRegistro.objects.exclude(pk=existente.pk)
    assert criados.count() == 2
    a = criados.get(municipio=c["mun_a"])
    b = criados.get(municipio=c["mun_b"])
    assert (a.numeros_da_compra, a.aluno_qtde, a.professor_qtde, a.ano, a.projeto_geral_id) == (
        True,
        40,
        15,
        2026,
        c["pg"].id,
    )
    assert (b.numeros_da_compra, b.aluno_qtde, b.professor_qtde) == (True, 20, 0)
    assert a.created_by_id == c["ator"].id
    assert a.nr_codigos == 2  # ceil(40/20)
    existente.refresh_from_db()
    assert (existente.numeros_da_compra, existente.aluno_qtde, existente.professor_qtde) == (False, 7, 3)


def test_segunda_execucao_cria_zero(cenario):
    c = cenario
    _compra(c, "mun_a", "proj", 40)
    _roda("--apply", "--as-user", CPF)
    assert DATRegistro.objects.count() == 1
    saida = _roda("--apply", "--as-user", CPF)
    assert DATRegistro.objects.count() == 1
    assert _numero(saida, "Criados") == 0
    assert _numero(saida, "Pares sem registro") == 0
    assert _numero(saida, "Já existiam") == 1
    assert AuditLog.objects.filter(model_name="DATRegistro").count() == 1


def test_projeto_sem_colecao_e_ignorado(cenario):
    c = cenario
    _compra(c, "mun_a", "solto", 40)
    saida = _roda("--apply", "--as-user", CPF)
    assert DATRegistro.objects.count() == 0
    assert _numero(saida, "Sem coleção") == 1
    assert _numero(saida, "Criados") == 0
    assert _numero(saida, "Pares sem registro") == 0


def test_compra_inativa_nao_gera_registro(cenario):
    _compra(cenario, "mun_a", "proj", 40, ativo=False)
    saida = _roda("--apply", "--as-user", CPF)
    assert DATRegistro.objects.count() == 0
    assert _numero(saida, "Pares sem registro") == 0


def test_registro_do_par_com_outra_colecao_conta_como_ja_existia(cenario):
    c = cenario
    outra = ProjetoGeral.objects.create(nome="PG Outra", usa_avaliar=False)
    DATRegistro.objects.create(
        municipio=c["mun_a"], projeto_geral=outra, projeto=c["proj"], ano=2026, created_by=c["ator"]
    )
    _compra(c, "mun_a", "proj", 40)
    saida = _roda("--apply", "--as-user", CPF)
    assert DATRegistro.objects.filter(municipio=c["mun_a"], projeto=c["proj"]).count() == 1
    assert _numero(saida, "Já existiam") == 1
    assert _numero(saida, "Criados") == 0


def test_anos_diferentes_geram_um_registro_por_ano(cenario):
    c = cenario
    _compra(c, "mun_a", "proj", 40, ano=2026)
    _compra(c, "mun_a", "proj", 60, ano=2027)
    _roda("--apply", "--as-user", CPF)
    assert sorted(DATRegistro.objects.values_list("ano", "aluno_qtde")) == [(2026, 40), (2027, 60)]


def test_apply_sem_as_user_falha_e_nao_grava(cenario):
    _compra(cenario, "mun_a", "proj", 40)
    with pytest.raises(CommandError, match="--as-user"):
        _roda("--apply")
    assert DATRegistro.objects.count() == 0


def test_as_user_inexistente_falha_alto(cenario):
    _compra(cenario, "mun_a", "proj", 40)
    with pytest.raises(CommandError, match="não encontrado"):
        _roda("--apply", "--as-user", "00000000191")
    assert DATRegistro.objects.count() == 0


def test_apply_grava_auditlog_create_por_registro_so_com_ids(cenario):
    c = cenario
    _compra(c, "mun_a", "proj", 40)
    _compra(c, "mun_b", "proj", 20, ano=2027)
    _roda("--apply", "--as-user", CPF)
    logs = AuditLog.objects.filter(model_name="DATRegistro", action=AuditLog.Action.CREATE)
    assert logs.count() == 2
    for log in logs:
        reg = DATRegistro.objects.get(pk=log.details["registro_id"])
        assert log.usuario_id == c["ator"].id
        assert log.details == {
            "registro_id": reg.id,
            "municipio_id": reg.municipio_id,
            "projeto_id": reg.projeto_id,
            "ano": reg.ano,
            "origem": "criar_registros_das_compras",
        }


def test_saida_so_tem_numeros_sem_nome_de_municipio_nem_de_pessoa(cenario):
    c = cenario
    _compra(c, "mun_a", "proj", 40)
    _compra(c, "mun_b", "solto", 20)
    for args in ((), ("--apply", "--as-user", CPF)):
        saida = _roda(*args)
        for proibido in ("Sigilosa", "Fulana", "Operadora", "Proj Comando", CPF, CPF_COM_MASCARA):
            assert proibido not in saida, f"'{proibido}' vazou na saída ({args}):\n{saida}"
