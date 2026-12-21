"""Comando `criar_registros_das_compras`: depois da carga da virada, cria os registros de chaves (marcados
"números da compra") que faltam para as compras ativas e preenche os registros vazios que o split deixou.

Dry-run por padrão e só com números (nenhum nome de município ou de pessoa). `--apply` exige `--as-user`
(CPF) e `--esperado N` (o "A gravar" que o dry-run mostrou): se a lista recalculada tiver outro tamanho,
aborta sem gravar. Grava `AuditLog` CREATE (registro criado) ou UPDATE (registro vazio preenchido), só com ids.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportOptionalMemberAccess=false, reportPrivateUsage=false

from __future__ import annotations

import re
from datetime import date
from io import StringIO
from unittest.mock import patch

from django.core.management import call_command, get_commands
from django.core.management.base import CommandError
from django.db import connection
from django.test.utils import CaptureQueriesContext

import pytest

from apps.core.management.commands.criar_registros_das_compras import _trilha as trilha_real
from apps.core.models import AuditLog, DATCompra, DATRegistro, ProjetoGeral
from apps.core.services.dat_codigos import (
    _CAMPOS_DO_REGISTRO_VAZIO,
)
from apps.core.services.dat_codigos import garantir_registro as garantir_registro_real
from apps.core.services.dat_codigos import registro_vazio_a_preencher as vazio_real
from apps.core.tests.factories import MunicipioFactory, ProjetoFactory, UsuarioFactory

pytestmark = pytest.mark.django_db

CPF = "11144477735"
CPF_COM_MASCARA = "111.444.777-35"
ORIGEM = "criar_registros_das_compras"
COMANDO = "apps.core.management.commands.criar_registros_das_compras"
COMANDO_DO_SPLIT = "split_dat_registros_por_ano"  # o management command; `split_dat_registros` é só a função do serviço

# Um valor fora do padrão do modelo para CADA campo que `registro_vazio_a_preencher` confere.
NAO_VAZIO = {
    "aluno_qtde": 5,
    "professor_qtde": 3,
    "nr_codigos_planilha": 10,
    "reuniao_dat": date(2026, 5, 2),
    "turma_formar_id": 99,
    "turma_formar_status": "criada",
    "chaves_inscricao_status": "concluido",
    "chaves_inscricao_data": date(2026, 5, 2),
    "instrucoes_status": "em_andamento",
    "instrucoes_data": date(2026, 5, 2),
    "envio_codigos_status": "concluido",
    "envio_codigos_data": date(2026, 5, 2),
    "obs_formar": "falei com a secretaria",
    "alunos_recebidos_status": "concluido",
    "alunos_recebidos_datas": ["2026-05-02"],
    "alunos_validados_status": "concluido",
    "alunos_validados_datas": ["2026-05-02"],
    "alunos_importados_status": "concluido",
    "alunos_importados_datas": ["2026-05-02"],
    "obs_avaliar": "conferir com a escola",
}


@pytest.fixture
def ator():
    return UsuarioFactory(username=CPF, password="x", cpf=CPF, first_name="Fulana", last_name="Operadora")


@pytest.fixture
def cenario(ator):
    """Dois municípios, uma coleção com 2 projetos, um projeto sem coleção e uma coleção sem cálculo."""
    pg = ProjetoGeral.objects.create(
        nome="PG Comando", usa_avaliar=False, tipo_calculo_codigos="por_aluno", divisor_aluno=20
    )
    pg_na = ProjetoGeral.objects.create(nome="PG Sem Calculo", usa_avaliar=False, tipo_calculo_codigos="nao_aplicavel")
    return {
        "ator": ator,
        "pg": pg,
        "mun_a": MunicipioFactory(nome="Cidade Sigilosa A", uf="CE", ativo=True),
        "mun_b": MunicipioFactory(nome="Cidade Sigilosa B", uf="CE", ativo=True),
        "proj": ProjetoFactory(nome="Proj Comando 1", codigo="CM01", projeto_geral=pg),
        "proj2": ProjetoFactory(nome="Proj Comando 2", codigo="CM02", projeto_geral=pg),
        "solto": ProjetoFactory(nome="Proj Solto", codigo="CM03"),
        "proj_na": ProjetoFactory(nome="Proj Sem Calculo", codigo="CM04", projeto_geral=pg_na),
    }


def _compra(c, municipio, projeto, quantidade, tipo: str | None = "Aluno", ano: int | None = 2026, **kw):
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


def _registro(c, municipio, projeto, ano: int | None = 2026, **kw):
    return DATRegistro.objects.create(
        municipio=c[municipio], projeto_geral=c["pg"], projeto=c[projeto], ano=ano, created_by=c["ator"], **kw
    )


def _roda(*args):
    out = StringIO()
    call_command("criar_registros_das_compras", *args, stdout=out)
    return out.getvalue()


def _aplica(esperado, *extra):
    return _roda("--apply", "--as-user", CPF_COM_MASCARA, "--esperado", str(esperado), *extra)


def _aplica_que_sai_com_erro(esperado):
    """`--apply` que grava o que pôde e termina com CommandError (algo mudou durante a gravação)."""
    out = StringIO()
    with pytest.raises(CommandError) as erro:
        call_command(
            "criar_registros_das_compras",
            "--apply",
            "--as-user",
            CPF_COM_MASCARA,
            "--esperado",
            str(esperado),
            stdout=out,
        )
    return out.getvalue(), erro.value


def _numero(saida, rotulo):
    achou = re.search(rf"^{re.escape(rotulo)}: (\d+)$", saida, flags=re.MULTILINE)
    assert achou, f"linha '{rotulo}' ausente na saída:\n{saida}"
    return int(achou.group(1))


# --- dry-run ------------------------------------------------------------------------------------------------


def test_dry_run_nao_grava_e_conta(cenario):
    c = cenario
    _compra(c, "mun_a", "proj", 40)
    _compra(c, "mun_b", "proj", 20)
    saida = _roda()
    assert DATRegistro.objects.count() == 0
    assert AuditLog.objects.filter(model_name="DATRegistro").count() == 0
    assert _numero(saida, "Município+projeto+ano com compra ativa") == 2
    assert _numero(saida, "Município+projeto+ano sem registro") == 2
    assert _numero(saida, "A gravar (criar + preencher)") == 2
    assert _numero(saida, "Criados") == 0
    assert _numero(saida, "Preenchidos") == 0
    assert _numero(saida, "Já existiam") == 0
    assert _numero(saida, "Vazios a preencher") == 0
    assert _numero(saida, "Sem coleção") == 0


def test_dry_run_explicito_com_as_user_tambem_nao_grava(cenario):
    _compra(cenario, "mun_a", "proj", 40)
    _roda("--as-user", CPF)
    assert DATRegistro.objects.count() == 0


def test_dry_run_mostra_os_numeros_que_o_dono_precisa_ver(cenario):
    c = cenario
    _compra(c, "mun_a", "proj", 40)  # normal, 2026
    _compra(c, "mun_b", "proj", 20, ano=None)  # sem ano
    _compra(c, "mun_a", "proj2", 0, ano=2027)  # soma 0 (quantidade 0)
    _compra(c, "mun_b", "proj2", 10, tipo=None)  # lado vazio: soma 0
    _compra(c, "mun_b", "proj", 15, ano=2027, conta_para_codigos=False)  # só compra que não conta para códigos
    _compra(c, "mun_a", "proj_na", 30)  # coleção sem cálculo de códigos
    _compra(c, "mun_a", "proj", 9, ano=2028)
    _registro(c, "mun_a", "proj", ano=2028, aluno_qtde=7)  # já existe, digitado
    _compra(c, "mun_b", "proj2", 5, ano=2027)
    _registro(c, "mun_b", "proj2", ano=2027)  # vazio deixado pelo split
    _compra(c, "mun_a", "solto", 8)  # sem coleção

    saida = _roda()

    assert _numero(saida, "Município+projeto+ano com compra ativa") == 9
    assert _numero(saida, "Sem coleção") == 1
    assert _numero(saida, "Já existiam") == 1
    assert _numero(saida, "Vazios a preencher") == 1
    assert _numero(saida, "Município+projeto+ano sem registro") == 6
    assert _numero(saida, "A criar em 2026") == 3  # normal, lado vazio, coleção sem cálculo
    assert _numero(saida, "A criar em 2027") == 2  # soma 0, só não contam
    assert _numero(saida, "A criar sem ano") == 1
    assert _numero(saida, "A gravar (criar + preencher)") == 7
    assert _numero(saida, "A gravar com soma 0") == 2
    assert _numero(saida, "A gravar com compra de lado vazio") == 1
    assert _numero(saida, "A gravar só com compras que não contam para códigos") == 1
    assert _numero(saida, "A gravar em coleção sem cálculo de códigos") == 1
    assert DATRegistro.objects.count() == 2  # os dois que já existiam; o dry-run não grava


def test_sem_ano_aparece_sempre_mesmo_zerado_e_ano_ausente_nao_ganha_linha(cenario):
    """Zero em "sem ano" é um número que Matheus precisa ver; ano que não tem compra sem registro não ganha linha."""
    _compra(cenario, "mun_a", "proj", 40, ano=2026)
    saida = _roda()
    assert _numero(saida, "A criar em 2026") == 1
    assert _numero(saida, "A criar sem ano") == 0
    assert "A criar em 2027" not in saida


# --- --apply: criar ----------------------------------------------------------------------------------------


def test_apply_cria_so_os_que_faltam_marcados_e_com_as_somas(cenario):
    c = cenario
    _compra(c, "mun_a", "proj", 40, tipo="Aluno")
    _compra(c, "mun_a", "proj", 15, tipo="Professor", data_compra=date(2026, 4, 1))
    _compra(c, "mun_b", "proj", 20, tipo="Aluno")
    # já existe (digitado, sem marca): não se toca
    existente = _registro(c, "mun_b", "proj2", aluno_qtde=7, professor_qtde=3)
    _compra(c, "mun_b", "proj2", 500)

    saida = _aplica(2)

    assert _numero(saida, "Município+projeto+ano sem registro") == 2
    assert _numero(saida, "Criados") == 2
    assert _numero(saida, "Preenchidos") == 0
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


def test_apply_cria_tambem_os_casos_de_borda_que_o_dry_run_mostrou(cenario):
    """Ano vazio, quantidade 0 e compra sem lado viram registro marcado (decisão de Matheus, no dry-run)."""
    c = cenario
    _compra(c, "mun_b", "proj", 20, ano=None)
    _compra(c, "mun_a", "proj2", 0, ano=2027)
    _compra(c, "mun_b", "proj2", 10, tipo=None)
    _aplica(3)
    sem_ano = DATRegistro.objects.get(municipio=c["mun_b"], projeto=c["proj"])
    zero = DATRegistro.objects.get(municipio=c["mun_a"], projeto=c["proj2"])
    sem_lado = DATRegistro.objects.get(municipio=c["mun_b"], projeto=c["proj2"])
    assert (sem_ano.ano, sem_ano.numeros_da_compra, sem_ano.aluno_qtde) == (None, True, 20)
    assert (zero.ano, zero.numeros_da_compra, zero.aluno_qtde, zero.professor_qtde) == (2027, True, 0, 0)
    assert (sem_lado.numeros_da_compra, sem_lado.aluno_qtde, sem_lado.professor_qtde) == (True, 0, 0)


def test_segunda_execucao_cria_zero(cenario):
    c = cenario
    _compra(c, "mun_a", "proj", 40)
    _aplica(1)
    assert DATRegistro.objects.count() == 1
    saida = _aplica(0)
    assert DATRegistro.objects.count() == 1
    assert _numero(saida, "Criados") == 0
    assert _numero(saida, "Preenchidos") == 0
    assert _numero(saida, "Município+projeto+ano sem registro") == 0
    assert _numero(saida, "Já existiam") == 1
    assert AuditLog.objects.filter(model_name="DATRegistro").count() == 1


def test_projeto_sem_colecao_e_ignorado(cenario):
    c = cenario
    _compra(c, "mun_a", "solto", 40)
    saida = _aplica(0)
    assert DATRegistro.objects.count() == 0
    assert _numero(saida, "Sem coleção") == 1
    assert _numero(saida, "Criados") == 0
    assert _numero(saida, "Município+projeto+ano sem registro") == 0


def test_compra_inativa_nao_gera_registro(cenario):
    _compra(cenario, "mun_a", "proj", 40, ativo=False)
    saida = _aplica(0)
    assert DATRegistro.objects.count() == 0
    assert _numero(saida, "Município+projeto+ano sem registro") == 0


def test_registro_do_par_com_outra_colecao_conta_como_ja_existia(cenario):
    c = cenario
    outra = ProjetoGeral.objects.create(nome="PG Outra", usa_avaliar=False)
    DATRegistro.objects.create(
        municipio=c["mun_a"], projeto_geral=outra, projeto=c["proj"], ano=2026, aluno_qtde=3, created_by=c["ator"]
    )
    _compra(c, "mun_a", "proj", 40)
    saida = _aplica(0)
    assert DATRegistro.objects.filter(municipio=c["mun_a"], projeto=c["proj"]).count() == 1
    assert _numero(saida, "Já existiam") == 1
    assert _numero(saida, "Criados") == 0


def test_anos_diferentes_geram_um_registro_por_ano(cenario):
    c = cenario
    _compra(c, "mun_a", "proj", 40, ano=2026)
    _compra(c, "mun_a", "proj", 60, ano=2027)
    _aplica(2)
    assert sorted(DATRegistro.objects.values_list("ano", "aluno_qtde")) == [(2026, 40), (2027, 60)]


# --- --apply: preencher o registro vazio ---------------------------------------------------------------------


def test_apply_marca_e_preenche_o_registro_vazio_do_split(cenario):
    c = cenario
    vazio = _registro(c, "mun_a", "proj", ano=2027)  # como o split o deixa: sem número, sem turma, tudo pendente
    assert (vazio.aluno_qtde, vazio.professor_qtde, vazio.numeros_da_compra) == (None, None, False)
    _compra(c, "mun_a", "proj", 40, ano=2027, tipo="Aluno")
    _compra(c, "mun_a", "proj", 15, ano=2027, tipo="Professor", data_compra=date(2027, 2, 1))

    saida = _aplica(1)

    assert _numero(saida, "Vazios a preencher") == 1
    assert _numero(saida, "Preenchidos") == 1
    assert _numero(saida, "Criados") == 0
    assert _numero(saida, "Já existiam") == 0
    vazio.refresh_from_db()
    assert (vazio.numeros_da_compra, vazio.aluno_qtde, vazio.professor_qtde) == (True, 40, 15)
    assert vazio.nr_codigos == 2  # ceil(40/20)
    assert vazio.created_by_id == c["ator"].id
    assert DATRegistro.objects.count() == 1  # preencheu, não criou outro
    log = AuditLog.objects.get(model_name="DATRegistro", action=AuditLog.Action.UPDATE)
    assert log.usuario_id == c["ator"].id
    assert log.details == {
        "registro_id": vazio.id,
        "municipio_id": c["mun_a"].id,
        "projeto_id": c["proj"].id,
        "ano": 2027,
        "origem": ORIGEM,
    }
    assert not AuditLog.objects.filter(model_name="DATRegistro", action=AuditLog.Action.CREATE).exists()


def test_a_tabela_de_campos_nao_vazios_cobre_todos_os_campos_que_o_servico_confere():
    """Campo novo na tupla do serviço sem caso aqui deixa de ser provado; valor igual ao padrão não prova nada."""
    assert set(NAO_VAZIO) == set(_CAMPOS_DO_REGISTRO_VAZIO)
    for campo, valor in NAO_VAZIO.items():
        assert valor != DATRegistro._meta.get_field(campo).get_default(), campo


@pytest.mark.parametrize(
    ("campo", "valor"),
    [*NAO_VAZIO.items(), pytest.param("aluno_qtde", 0, id="aluno_qtde_zero")],
)
def test_registro_com_qualquer_campo_digitado_nao_muda(cenario, campo, valor):
    c = cenario
    reg = _registro(c, "mun_a", "proj")
    # `update` e não o `create(**campo)`: o `save()` força "nao_aplicavel" nas etapas do AVALIAR desta coleção.
    DATRegistro.objects.filter(pk=reg.pk).update(**{campo: valor})
    reg.refresh_from_db()
    assert not vazio_real(reg)
    digitado = {campo: valor}
    _compra(c, "mun_a", "proj", 40)
    campos = ["numeros_da_compra", "aluno_qtde", "professor_qtde", "turma_formar_id", "turma_formar_status", *digitado]
    antes = {k: getattr(reg, k) for k in campos}

    saida = _aplica(0)

    reg.refresh_from_db()
    assert {k: getattr(reg, k) for k in campos} == antes
    assert reg.numeros_da_compra is False
    assert _numero(saida, "Já existiam") == 1
    assert _numero(saida, "Vazios a preencher") == 0
    assert _numero(saida, "Preenchidos") == 0
    assert not AuditLog.objects.filter(model_name="DATRegistro").exists()


def test_registro_ja_marcado_nao_e_tocado_de_novo(cenario):
    c = cenario
    _compra(c, "mun_a", "proj", 40)
    _aplica(1)
    saida = _aplica(0)
    assert _numero(saida, "Já existiam") == 1
    assert _numero(saida, "Vazios a preencher") == 0
    assert AuditLog.objects.filter(model_name="DATRegistro").count() == 1


def test_registro_digitado_depois_da_contagem_nao_e_sobrescrito_pelo_apply(cenario):
    """O vazio foi contado, alguém digitou nele, e só então o apply chegou nele: a leitura velha não vale."""
    c = cenario
    vazio = _registro(c, "mun_b", "proj")
    _compra(c, "mun_b", "proj", 10)
    _compra(c, "mun_a", "proj", 40)  # a criar: o apply grava este e só depois chega no vazio
    contou = []

    def digita_depois_de_contar(registro):
        resultado = vazio_real(registro)
        if registro.pk == vazio.pk and not contou:  # a primeira conferência é a da contagem
            contou.append(True)
            DATRegistro.objects.filter(pk=vazio.pk).update(obs_formar="digitado depois do dry-run")
        return resultado

    with patch(f"{COMANDO}.registro_vazio_a_preencher", digita_depois_de_contar):
        saida, erro = _aplica_que_sai_com_erro(2)

    assert contou
    assert erro.returncode == 3  # gravou o resto e termina diferente de zero: ninguém lê "ok" sem querer
    vazio.refresh_from_db()
    assert vazio.obs_formar == "digitado depois do dry-run"
    assert (vazio.numeros_da_compra, vazio.aluno_qtde, vazio.professor_qtde) == (False, None, None)
    assert (_numero(saida, "Criados"), _numero(saida, "Preenchidos")) == (1, 0)
    assert _numero(saida, "Mudou durante a gravação (não gravado)") == 1
    assert not AuditLog.objects.filter(model_name="DATRegistro", action=AuditLog.Action.UPDATE).exists()
    assert DATRegistro.objects.filter(municipio=c["mun_a"], numeros_da_compra=True).count() == 1  # o resto ficou
    avisos = [linha for linha in saida.splitlines() if linha.startswith("ATENÇÃO")]
    assert len(avisos) == 1  # destaque em maiúsculas
    assert avisos[0] == avisos[0].upper()
    assert "1" in avisos[0] and "Sigilosa" not in avisos[0]
    assert "1" in str(erro)


def test_mudou_durante_a_gravacao_aparece_zerado_e_sem_erro_quando_nada_mudou(cenario):
    _compra(cenario, "mun_a", "proj", 40)
    assert _numero(_aplica(1), "Mudou durante a gravação (não gravado)") == 0  # e não levanta CommandError


def test_o_select_for_update_trava_so_o_registro_e_nao_junta_o_municipio(cenario):
    """Sem `of=("self",)` e com o `Meta.ordering` do modelo, o FOR UPDATE juntaria e travaria o município."""
    c = cenario
    _registro(c, "mun_a", "proj")
    _compra(c, "mun_a", "proj", 40)
    with CaptureQueriesContext(connection) as consultas:
        _aplica(1)
    travas = [q["sql"] for q in consultas.captured_queries if "FOR UPDATE" in q["sql"]]
    assert travas, "o apply tem de reler o registro com select_for_update"
    for sql in travas:
        assert 'FOR UPDATE OF "core_dat_registro"' in sql, sql
        assert "core_municipio" not in sql, sql


def test_par_que_ganhou_registro_durante_a_gravacao_conta_em_mudou_e_a_soma_fecha(cenario):
    c = cenario
    _compra(c, "mun_a", "proj", 40)  # a criar; vem antes na ordem das compras
    vazio = _registro(c, "mun_b", "proj")
    _compra(c, "mun_b", "proj", 10)  # a preencher
    criou = []

    def outro_cria_o_registro_do_par_a_criar(registro):
        resultado = vazio_real(registro)
        if registro.pk == vazio.pk and not criou:  # a contagem já viu o par de mun_a sem registro
            criou.append(_registro(c, "mun_a", "proj"))
        return resultado

    with patch(f"{COMANDO}.registro_vazio_a_preencher", outro_cria_o_registro_do_par_a_criar):
        saida, erro = _aplica_que_sai_com_erro(2)

    assert criou
    criados, preenchidos = _numero(saida, "Criados"), _numero(saida, "Preenchidos")
    mudaram = _numero(saida, "Mudou durante a gravação (não gravado)")
    assert (criados, preenchidos, mudaram) == (0, 1, 1)
    assert criados + preenchidos + mudaram == 2  # o N do --esperado
    assert erro.returncode == 3
    assert DATRegistro.objects.filter(municipio=c["mun_a"]).count() == 1  # o do outro; nenhum duplicado


def test_registro_apagado_durante_a_gravacao_conta_em_mudou_e_a_soma_fecha(cenario):
    c = cenario
    _compra(c, "mun_a", "proj", 40)  # a criar
    vazio = _registro(c, "mun_b", "proj")
    _compra(c, "mun_b", "proj", 10)  # a preencher
    apagou = []

    def apaga_o_vazio_depois_de_contar(registro):
        resultado = vazio_real(registro)
        if registro.pk == vazio.pk and not apagou:
            apagou.append(True)
            DATRegistro.objects.filter(pk=vazio.pk).delete()
        return resultado

    with patch(f"{COMANDO}.registro_vazio_a_preencher", apaga_o_vazio_depois_de_contar):
        saida, _ = _aplica_que_sai_com_erro(2)

    assert apagou
    criados, preenchidos = _numero(saida, "Criados"), _numero(saida, "Preenchidos")
    mudaram = _numero(saida, "Mudou durante a gravação (não gravado)")
    assert (criados, preenchidos, mudaram) == (1, 0, 1)
    assert criados + preenchidos + mudaram == 2
    assert not DATRegistro.objects.filter(municipio=c["mun_b"]).exists()  # apagado e não recriado


def test_compra_desativada_durante_a_gravacao_nao_cria_registro_e_conta_em_mudou(cenario):
    c = cenario
    compra_a_criar = _compra(c, "mun_a", "proj", 40)
    vazio = _registro(c, "mun_b", "proj")
    _compra(c, "mun_b", "proj", 10)
    desativou = []

    def desativa_a_compra_depois_de_contar(registro):
        resultado = vazio_real(registro)
        if registro.pk == vazio.pk and not desativou:
            desativou.append(True)
            DATCompra.objects.filter(pk=compra_a_criar.pk).update(ativo=False)
        return resultado

    with patch(f"{COMANDO}.registro_vazio_a_preencher", desativa_a_compra_depois_de_contar):
        saida, _ = _aplica_que_sai_com_erro(2)

    assert desativou
    assert (_numero(saida, "Criados"), _numero(saida, "Preenchidos")) == (0, 1)
    assert _numero(saida, "Mudou durante a gravação (não gravado)") == 1
    assert not DATRegistro.objects.filter(municipio=c["mun_a"]).exists()
    assert AuditLog.objects.filter(model_name="DATRegistro", action=AuditLog.Action.CREATE).count() == 0


def test_vazio_cuja_unica_compra_foi_desativada_durante_a_gravacao_nao_e_marcado(cenario):
    """Marcar sem compra ativa gravaria 0/0 e a tela não corrige número marcado: tem de ficar de fora."""
    c = cenario
    vazio = _registro(c, "mun_a", "proj")
    unica = _compra(c, "mun_a", "proj", 10)
    desativou = []

    def desativa_a_unica_compra_depois_de_contar(registro):
        resultado = vazio_real(registro)
        if registro.pk == vazio.pk and not desativou:
            desativou.append(True)
            DATCompra.objects.filter(pk=unica.pk).update(ativo=False)
        return resultado

    with patch(f"{COMANDO}.registro_vazio_a_preencher", desativa_a_unica_compra_depois_de_contar):
        saida, erro = _aplica_que_sai_com_erro(1)

    assert desativou
    vazio.refresh_from_db()
    assert (vazio.numeros_da_compra, vazio.aluno_qtde, vazio.professor_qtde) == (False, None, None)
    assert (_numero(saida, "Criados"), _numero(saida, "Preenchidos")) == (0, 0)
    assert _numero(saida, "Mudou durante a gravação (não gravado)") == 1
    assert erro.returncode == 3
    assert not AuditLog.objects.filter(model_name="DATRegistro", action=AuditLog.Action.UPDATE).exists()


def test_corrida_na_criacao_desfaz_so_aquele_registro_e_o_resto_e_gravado(cenario):
    """A unique do banco recusa a segunda criação do mesmo trio: o savepoint desfaz só essa, não a transação."""
    c = cenario
    _compra(c, "mun_a", "proj", 40)
    _compra(c, "mun_b", "proj", 20)
    chamadas = []

    def outra_requisicao_cria_o_mesmo_trio(compra, usuario):
        registro = garantir_registro_real(compra, usuario)
        chamadas.append(compra.pk)
        if len(chamadas) == 1:
            DATRegistro.objects.create(  # o IntegrityError é do banco, não simulado
                municipio_id=registro.municipio_id,
                projeto_geral_id=registro.projeto_geral_id,
                projeto_id=registro.projeto_id,
                ano=registro.ano,
                created_by=usuario,
            )
        return registro

    with patch(f"{COMANDO}.garantir_registro", outra_requisicao_cria_o_mesmo_trio):
        saida, erro = _aplica_que_sai_com_erro(2)

    assert len(chamadas) == 2  # a segunda criação veio depois do IntegrityError: a transação seguiu viva
    assert (_numero(saida, "Criados"), _numero(saida, "Preenchidos")) == (1, 0)
    assert _numero(saida, "Mudou durante a gravação (não gravado)") == 1
    assert erro.returncode == 3
    assert DATRegistro.objects.count() == 1
    assert AuditLog.objects.filter(model_name="DATRegistro", action=AuditLog.Action.CREATE).count() == 1


def test_o_codigo_de_saida_de_mudou_nao_e_o_do_argparse():
    """O argparse sai com 2 em argumento errado (nada gravado); "gravou e pulou" precisa de outro número."""
    from apps.core.management.commands.criar_registros_das_compras import CODIGO_DE_SAIDA_MUDOU

    assert CODIGO_DE_SAIDA_MUDOU not in (0, 1, 2)


def test_a_mensagem_de_mudou_manda_refazer_o_dry_run_e_nao_repetir_o_apply(cenario):
    c = cenario
    vazio = _registro(c, "mun_a", "proj")
    unica = _compra(c, "mun_a", "proj", 10)

    def desativa_a_unica_compra_depois_de_contar(registro):
        resultado = vazio_real(registro)
        if registro.pk == vazio.pk:
            DATCompra.objects.filter(pk=unica.pk).update(ativo=False)
        return resultado

    with patch(f"{COMANDO}.registro_vazio_a_preencher", desativa_a_unica_compra_depois_de_contar):
        saida, _ = _aplica_que_sai_com_erro(1)

    assert "Não repita o --apply: refaça o dry-run" in saida


def test_a_causa_do_integrity_error_vai_para_o_log_so_com_ids(cenario, caplog):
    c = cenario
    _compra(c, "mun_a", "proj", 40)

    def outra_requisicao_cria_o_mesmo_trio(compra, usuario):
        registro = garantir_registro_real(compra, usuario)
        DATRegistro.objects.create(
            municipio_id=registro.municipio_id,
            projeto_geral_id=registro.projeto_geral_id,
            projeto_id=registro.projeto_id,
            ano=registro.ano,
            created_by=usuario,
        )
        return registro

    with patch(f"{COMANDO}.garantir_registro", outra_requisicao_cria_o_mesmo_trio):
        _aplica_que_sai_com_erro(1)

    [linha] = [r for r in caplog.records if "IntegrityError" in r.getMessage()]
    assert f"municipio={c['mun_a'].pk} projeto={c['proj'].pk} ano=2026" in linha.getMessage()
    assert "Cidade Sigilosa" not in linha.getMessage()  # só ids: nome de município não vai para o log


def test_a_criacao_usa_a_primeira_compra_ainda_ativa_do_trio(cenario):
    """A compra do dry-run desativada entre a contagem e a gravação: vale a primeira ainda ativa do mesmo trio."""
    c = cenario
    primeira = _compra(c, "mun_a", "proj", 40)
    segunda = _compra(c, "mun_a", "proj", 20, data_compra=date(2026, 4, 1))
    terceira = _compra(c, "mun_a", "proj", 10, data_compra=date(2026, 5, 1))
    vazio = _registro(c, "mun_b", "proj")  # o gancho da contagem: o vazio é conferido antes de gravar
    _compra(c, "mun_b", "proj", 5)
    usadas = []

    def desativa_a_primeira_depois_de_contar(registro):
        resultado = vazio_real(registro)
        if registro.pk == vazio.pk:
            DATCompra.objects.filter(pk=primeira.pk).update(ativo=False)
        return resultado

    def espia(compra, usuario):
        usadas.append(compra.pk)
        return garantir_registro_real(compra, usuario)

    with (
        patch(f"{COMANDO}.registro_vazio_a_preencher", desativa_a_primeira_depois_de_contar),
        patch(f"{COMANDO}.garantir_registro", espia),
    ):
        saida = _aplica(2)

    assert usadas == [segunda.pk]  # nem a desativada nem a terceira
    assert terceira.pk > segunda.pk
    assert (_numero(saida, "Criados"), _numero(saida, "Mudou durante a gravação (não gravado)")) == (1, 0)
    registro = DATRegistro.objects.get(municipio=c["mun_a"], projeto=c["proj"], ano=2026)
    assert registro.aluno_qtde == 30  # a soma só das ativas


# --- município+projeto+ano com mais de um registro -----------------------------------------------------------


def test_trio_com_mais_de_um_registro_nao_e_criado_nem_preenchido(cenario):
    """A unique do banco inclui a coleção: dois registros do mesmo trio só existem com coleções diferentes."""
    c = cenario
    outra = ProjetoGeral.objects.create(nome="PG Outra", usa_avaliar=False)
    primeiro = _registro(c, "mun_a", "proj")  # vazio: sozinho, seria preenchido
    segundo = DATRegistro.objects.create(
        municipio=c["mun_a"], projeto_geral=outra, projeto=c["proj"], ano=2026, created_by=c["ator"]
    )
    _compra(c, "mun_a", "proj", 40)
    _compra(c, "mun_b", "proj", 20)  # trio normal: este é criado
    rotulo = "Município+projeto+ano com mais de um registro (não mexido)"

    dry = _roda()
    assert _numero(dry, rotulo) == 1
    assert _numero(dry, "Vazios a preencher") == 0
    assert _numero(dry, "Já existiam") == 0
    assert _numero(dry, "Município+projeto+ano sem registro") == 1
    assert _numero(dry, "A gravar (criar + preencher)") == 1

    saida = _aplica(1)

    assert _numero(saida, rotulo) == 1
    assert (_numero(saida, "Criados"), _numero(saida, "Preenchidos")) == (1, 0)
    for registro in (primeiro, segundo):
        registro.refresh_from_db()
        assert registro.numeros_da_compra is False
    assert DATRegistro.objects.filter(municipio=c["mun_a"], projeto=c["proj"]).count() == 2
    assert not AuditLog.objects.filter(model_name="DATRegistro", action=AuditLog.Action.UPDATE).exists()


def test_o_trio_com_mais_de_um_registro_aparece_zerado_quando_nao_ha(cenario):
    _compra(cenario, "mun_a", "proj", 40)
    saida = _roda()
    assert _numero(saida, "Município+projeto+ano com mais de um registro (não mexido)") == 0


# --- --esperado e --as-user ----------------------------------------------------------------------------------


def test_apply_sem_as_user_falha_e_nao_grava(cenario):
    _compra(cenario, "mun_a", "proj", 40)
    with pytest.raises(CommandError, match="--as-user"):
        _roda("--apply", "--esperado", "1")
    assert DATRegistro.objects.count() == 0


def test_as_user_inexistente_falha_alto(cenario):
    _compra(cenario, "mun_a", "proj", 40)
    with pytest.raises(CommandError, match="não encontrado"):
        _roda("--apply", "--as-user", "00000000191", "--esperado", "1")
    assert DATRegistro.objects.count() == 0


def test_apply_sem_esperado_falha_e_nao_grava(cenario):
    _compra(cenario, "mun_a", "proj", 40)
    with pytest.raises(CommandError, match="--esperado"):
        _roda("--apply", "--as-user", CPF)
    assert DATRegistro.objects.count() == 0
    assert not AuditLog.objects.filter(model_name="DATRegistro").exists()


@pytest.mark.parametrize("esperado", [0, 1, 3])
def test_esperado_diferente_da_lista_recalculada_aborta_sem_gravar(cenario, esperado):
    c = cenario
    _compra(c, "mun_a", "proj", 40)  # criar
    _registro(c, "mun_b", "proj")  # vazio a preencher
    _compra(c, "mun_b", "proj", 10)
    with pytest.raises(CommandError) as erro:
        _aplica(esperado)
    mensagem = str(erro.value)
    assert "2" in mensagem and str(esperado) in mensagem  # só números: o que a lista tem e o que se esperava
    for proibido in ("Sigilosa", "Fulana", "Operadora", "Proj Comando", CPF, CPF_COM_MASCARA):
        assert proibido not in mensagem
    assert DATRegistro.objects.count() == 1  # só o vazio de antes
    assert DATRegistro.objects.get().numeros_da_compra is False
    assert not AuditLog.objects.filter(model_name="DATRegistro").exists()


def test_esperado_igual_a_soma_de_criar_e_preencher_grava_os_dois(cenario):
    c = cenario
    _compra(c, "mun_a", "proj", 40)
    vazio = _registro(c, "mun_b", "proj")
    _compra(c, "mun_b", "proj", 10)
    saida = _aplica(2)
    assert (_numero(saida, "Criados"), _numero(saida, "Preenchidos")) == (1, 1)
    vazio.refresh_from_db()
    assert (vazio.numeros_da_compra, vazio.aluno_qtde) == (True, 10)


def test_o_dry_run_diz_o_numero_que_o_apply_vai_pedir(cenario):
    c = cenario
    _compra(c, "mun_a", "proj", 40)
    _compra(c, "mun_b", "proj", 20)
    esperado = _numero(_roda(), "A gravar (criar + preencher)")
    assert _numero(_aplica(esperado), "Criados") == esperado


# --- split que parece não ter rodado -----------------------------------------------------------------------


def test_avisa_sem_abortar_quando_o_split_parece_nao_ter_rodado(cenario):
    """Registro plano (sem ano) no mesmo município+projeto das compras: o split ainda reataria o ano dele."""
    c = cenario
    plano = _registro(c, "mun_a", "proj", ano=None, aluno_qtde=30, turma_formar_id=123)
    _compra(c, "mun_a", "proj", 40, ano=2026)

    dry = _roda()
    assert _numero(dry, "Com registro sem ano ao lado (split pendente?)") == 1
    assert COMANDO_DO_SPLIT in dry
    assert "PARE" in dry  # o dry-run manda parar e rodar o split antes

    saida = _aplica(1)  # avisa, mas não aborta
    assert COMANDO_DO_SPLIT in saida
    assert _numero(saida, "Criados") == 1
    plano.refresh_from_db()
    assert (plano.ano, plano.aluno_qtde, plano.turma_formar_id, plano.numeros_da_compra) == (None, 30, 123, False)


def test_o_aviso_do_split_cita_um_comando_que_existe(cenario):
    c = cenario
    _registro(c, "mun_a", "proj", ano=None)
    _compra(c, "mun_a", "proj", 40, ano=2026)
    for saida in (_roda(), _aplica(1)):
        citados = set(re.findall(r"split_dat_registros\w*", saida))
        assert citados == {COMANDO_DO_SPLIT}, citados  # nem o nome do serviço, nem outro
    assert COMANDO_DO_SPLIT in get_commands()


def test_o_pare_manda_rodar_o_split_primeiro_com_dry_run_e_so_gravar_com_backup_e_ok(cenario):
    """O split GRAVA por padrão e não deixa AuditLog: o aviso não pode mandar "rode o split" sem a ressalva."""
    c = cenario
    _registro(c, "mun_a", "proj", ano=None)
    _compra(c, "mun_a", "proj", 40, ano=2026)
    pare = next(linha for linha in _roda().splitlines() if linha.startswith("PARE"))
    assert f"{COMANDO_DO_SPLIT} --dry-run" in pare
    assert "backup do dia" in pare
    assert "OK de Matheus" in pare


def test_o_dry_run_do_split_nao_grava(cenario):
    """O `--dry-run` que o aviso manda usar existe no comando do split e não grava nada."""
    c = cenario
    plano = _registro(c, "mun_a", "proj", ano=None, aluno_qtde=30)
    _compra(c, "mun_a", "proj", 40, ano=2026)
    _compra(c, "mun_a", "proj", 15, ano=2027, data_compra=date(2027, 2, 1))
    out = StringIO()
    call_command(COMANDO_DO_SPLIT, "--dry-run", stdout=out)
    assert "DRY-RUN" in out.getvalue()
    plano.refresh_from_db()
    assert (plano.ano, plano.aluno_qtde) == (None, 30)  # sem --dry-run ele iria para 2026
    assert DATRegistro.objects.count() == 1  # e criaria o de 2027


def test_aviso_do_split_sai_antes_da_primeira_gravacao_e_uma_vez_so(cenario):
    c = cenario
    _registro(c, "mun_a", "proj", ano=None, aluno_qtde=30)
    _compra(c, "mun_a", "proj", 40, ano=2026)
    out = StringIO()
    saida_na_gravacao = []

    def espia_a_saida(compra, usuario):
        saida_na_gravacao.append(out.getvalue())
        return garantir_registro_real(compra, usuario)

    with patch(f"{COMANDO}.garantir_registro", espia_a_saida):
        call_command("criar_registros_das_compras", "--apply", "--as-user", CPF, "--esperado", "1", stdout=out)

    assert len(saida_na_gravacao) == 1
    assert COMANDO_DO_SPLIT in saida_na_gravacao[0]
    assert "antes de gravar" in saida_na_gravacao[0]
    assert out.getvalue().count(COMANDO_DO_SPLIT) == 1  # não repete no fim
    assert _numero(out.getvalue(), "Criados") == 1  # avisa e segue: não aborta


def test_sem_registro_plano_nao_avisa_do_split(cenario):
    _compra(cenario, "mun_a", "proj", 40)
    saida = _roda()
    assert _numero(saida, "Com registro sem ano ao lado (split pendente?)") == 0
    assert COMANDO_DO_SPLIT not in saida


# --- trilha, saída e falha no meio ---------------------------------------------------------------------------


def test_apply_grava_auditlog_create_por_registro_so_com_ids(cenario):
    c = cenario
    _compra(c, "mun_a", "proj", 40)
    _compra(c, "mun_b", "proj", 20, ano=2027)
    _aplica(2)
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
            "origem": ORIGEM,
        }


def test_falha_no_meio_do_apply_desfaz_tudo(cenario):
    c = cenario
    _compra(c, "mun_a", "proj", 40)
    _compra(c, "mun_b", "proj", 20)
    chamadas = []

    def falha_na_segunda(compra, usuario):
        chamadas.append(compra.pk)
        if len(chamadas) == 2:
            raise RuntimeError("boom")
        return garantir_registro_real(compra, usuario)

    with patch("apps.core.management.commands.criar_registros_das_compras.garantir_registro", falha_na_segunda):
        with pytest.raises(RuntimeError):
            _aplica(2)
    assert len(chamadas) == 2
    assert DATRegistro.objects.count() == 0
    assert not AuditLog.objects.filter(model_name="DATRegistro").exists()


def test_falha_ao_preencher_desfaz_o_que_ja_foi_criado_e_preenchido(cenario):
    """A falha vem na fase de preencher, depois de uma criação e de um preenchimento já feitos."""
    c = cenario
    _compra(c, "mun_a", "proj", 40)  # criar
    vazios = [_registro(c, "mun_b", "proj"), _registro(c, "mun_b", "proj2")]
    _compra(c, "mun_b", "proj", 10)
    _compra(c, "mun_b", "proj2", 5)
    atualizacoes = []

    def falha_na_segunda_atualizacao(ator, acao, registro):
        if acao == AuditLog.Action.UPDATE:
            atualizacoes.append(registro.pk)
            if len(atualizacoes) == 2:
                raise RuntimeError("boom")
        return trilha_real(ator, acao, registro)

    with patch(f"{COMANDO}._trilha", falha_na_segunda_atualizacao):
        with pytest.raises(RuntimeError):
            _aplica(3)

    assert len(atualizacoes) == 2  # a primeira passou e foi desfeita junto
    assert DATRegistro.objects.count() == 2  # o criado se foi; sobraram os dois vazios de antes
    for vazio in vazios:
        vazio.refresh_from_db()
        assert (vazio.numeros_da_compra, vazio.aluno_qtde, vazio.professor_qtde) == (False, None, None)
    assert not AuditLog.objects.filter(model_name="DATRegistro").exists()


def test_saida_so_tem_numeros_sem_nome_de_municipio_nem_de_pessoa(cenario):
    c = cenario
    _compra(c, "mun_a", "proj", 40)
    _compra(c, "mun_b", "solto", 20)
    _registro(c, "mun_b", "proj2")
    _compra(c, "mun_b", "proj2", 5)
    for args in ((), ("--apply", "--as-user", CPF, "--esperado", "2")):
        saida = _roda(*args)
        for proibido in ("Sigilosa", "Fulana", "Operadora", "Proj Comando", CPF, CPF_COM_MASCARA):
            assert proibido not in saida, f"'{proibido}' vazou na saída ({args}):\n{saida}"
        for linha in saida.splitlines():
            assert re.match(r"^[^:]+: \d+$", linha) or COMANDO_DO_SPLIT in linha or linha.startswith("Dry-run"), linha
