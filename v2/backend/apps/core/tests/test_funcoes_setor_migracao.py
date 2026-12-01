"""
LIB-64 PR 2: carga congelada (migração 0143) e sinal de criação da gerência dão as mesmas funções.

- a cópia literal da 0143 é igual a `PACOTE` e `DIREITOS_PAPEL` (sai no PR 5);
- apagar as funções e rodar a 0143 reproduz o que o sinal grava, com a versão 1 (`origem="migracao"`);
- a 0143 é idempotente, a reversão apaga funções e versões, e capacidade ausente é erro;
- gerência nova nasce com as 5 funções padrão e a versão 1 (`origem="criacao"`), também pela API.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false

from __future__ import annotations

import importlib
from io import StringIO

from django.apps import apps as django_apps
from django.core.management import call_command
from rest_framework.test import APIClient

import pytest

from apps.core.models import FuncaoSetor, FuncoesSetorVersao, Gerencia, PermissaoFuncional
from apps.core.services.funcoes_setor import PAPEIS, capacidades_padrao, estado_canonico
from apps.core.services.rbac_pacotes import DIREITOS_PAPEL, PACOTE, PAPEIS_COM_PACOTE
from apps.core.tests.factories import GerenciaFactory, UsuarioFactory, com_pacote_do_dat, com_perfil

pytestmark = [pytest.mark.django_db, pytest.mark.migrations]


def _migration_0143():
    return importlib.import_module("apps.core.migrations.0143_funcoes_setor_carga_inicial")


def _gerencias_de_todo_perfil() -> list[Gerencia]:
    gerencias = []
    for perfil in Gerencia.Perfil.values:
        for ativo in (True, False):
            g = Gerencia.objects.create(nome=f"G MIG {perfil} {ativo}", nome_setor=f"Mig {perfil} {ativo}", ativo=ativo)
            gerencias.append(com_perfil(g, perfil))
    return gerencias


def test_copia_congelada_igual_as_constantes():
    m = _migration_0143()
    assert m.PACOTE_CONGELADO == PACOTE
    assert m.DIREITOS_PAPEL_CONGELADO == DIREITOS_PAPEL
    assert m.PAPEIS_COM_PACOTE_CONGELADO == PAPEIS_COM_PACOTE
    assert tuple(p for p, _ in m.TIPOS) == PAPEIS


def test_carga_usa_16_codenames():
    m = _migration_0143()
    usados = {c for perfil in PACOTE for papel in PAPEIS for c in m._capacidades(perfil, papel)}
    assert len(usados) == 16
    assert {"import_spreadsheet", "manage_internal_actions"}.isdisjoint(usados)


def test_gerencia_nova_nasce_com_as_5_funcoes_e_a_versao_1():
    g = Gerencia.objects.create(nome="G MIG NOVA", nome_setor="Mig Nova")
    funcoes = FuncaoSetor.objects.filter(gerencia=g, padrao=True, ativa=True)
    assert sorted(funcoes.values_list("papel_base", flat=True)) == sorted(PAPEIS)
    for f in funcoes:
        assert set(f.capacidades.values_list("codename", flat=True)) == capacidades_padrao("PADRAO", f.papel_base)
    versao = FuncoesSetorVersao.objects.get(gerencia=g)
    assert (versao.numero, versao.origem) == (1, "criacao")
    assert versao.estado == estado_canonico(g)


def test_migracao_reproduz_o_sinal_em_todo_perfil():
    gerencias = _gerencias_de_todo_perfil()
    pelo_sinal = {g.pk: estado_canonico(g) for g in gerencias}
    FuncoesSetorVersao.objects.all().delete()
    FuncaoSetor.objects.all().delete()

    _migration_0143().forwards(django_apps, None)

    for g in gerencias:
        assert estado_canonico(g) == pelo_sinal[g.pk], g.nome
        versao = FuncoesSetorVersao.objects.get(gerencia=g)
        assert (versao.numero, versao.origem) == (1, "migracao")
        assert versao.estado == pelo_sinal[g.pk]


def test_migracao_idempotente_e_reversa():
    gerencias = _gerencias_de_todo_perfil()
    m = _migration_0143()
    FuncoesSetorVersao.objects.all().delete()
    FuncaoSetor.objects.all().delete()
    m.forwards(django_apps, None)
    antes = {g.pk: estado_canonico(g) for g in gerencias}
    m.forwards(django_apps, None)
    assert {g.pk: estado_canonico(g) for g in gerencias} == antes
    assert FuncoesSetorVersao.objects.count() == Gerencia.objects.count()

    m.backwards(django_apps, None)
    assert not FuncaoSetor.objects.exists()
    assert not FuncoesSetorVersao.objects.exists()


def test_capacidade_ausente_e_erro():
    Gerencia.objects.create(nome="G MIG FALTA", nome_setor="Mig Falta")
    FuncaoSetor.objects.all().delete()
    PermissaoFuncional.objects.filter(codename="publish_setor_solicitacao").delete()
    with pytest.raises(RuntimeError, match="publish_setor_solicitacao"):
        _migration_0143().forwards(django_apps, None)


def test_post_de_gerencia_cria_as_funcoes_padrao():
    """`POST /api/gerencias/` (DAT) cria a gerência com as 5 funções padrão e a versão 1."""
    dat = UsuarioFactory()
    com_pacote_do_dat(dat)
    client = APIClient()
    client.force_authenticate(dat)
    resp = client.post("/api/gerencias/", {"nome": "G MIG API", "nome_setor": "Mig API"}, format="json")
    assert resp.status_code == 201, resp.content
    g = Gerencia.objects.get(pk=resp.json()["id"])
    assert FuncaoSetor.objects.filter(gerencia=g, padrao=True).count() == 5
    assert FuncoesSetorVersao.objects.filter(gerencia=g, numero=1).exists()


def test_mudar_o_perfil_depois_nao_muda_as_funcoes():
    """O perfil só semeia na criação: gravá-lo depois, sem o ajudante, não mexe nas funções."""
    g = Gerencia.objects.create(nome="G MIG PERFIL", nome_setor="Mig Perfil")
    antes = estado_canonico(g)
    g.perfil = Gerencia.Perfil.ADMIN_OPERACIONAL
    g.save()
    assert estado_canonico(g) == antes


# Revisão adversarial de 01/12/2026.


def test_post_de_gerencia_e_atomico_com_as_funcoes():
    """Se as funções falham, a gerência não fica gravada sem elas (a criação é uma transação só)."""
    superusuario = UsuarioFactory(superuser=True)
    client = APIClient()
    client.force_authenticate(superusuario)
    PermissaoFuncional.objects.filter(codename="publish_setor_solicitacao").delete()
    with pytest.raises(RuntimeError, match="publish_setor_solicitacao"):
        client.post("/api/gerencias/", {"nome": "G MIG ATOMICA", "nome_setor": "Mig Atomica"}, format="json")
    assert not Gerencia.objects.filter(nome="G MIG ATOMICA").exists()


def _sem_funcoes(nome: str) -> Gerencia:
    g = Gerencia.objects.create(nome=nome, nome_setor=nome.title())
    FuncoesSetorVersao.objects.filter(gerencia=g).delete()
    FuncaoSetor.objects.filter(gerencia=g).delete()
    return g


def test_semear_funcoes_setor_ensaia_por_padrao():
    g = _sem_funcoes("G MIG SEMEAR ENSAIO")
    com = Gerencia.objects.create(nome="G MIG SEMEAR JA TEM", nome_setor="Ja tem")
    antes = estado_canonico(com)
    out = StringIO()
    call_command("semear_funcoes_setor", stdout=out)
    assert "G MIG SEMEAR ENSAIO" in out.getvalue()
    assert "ensaio" in out.getvalue()
    assert not FuncaoSetor.objects.filter(gerencia=g).exists()
    assert estado_canonico(com) == antes


def test_semear_funcoes_setor_aplica_so_onde_falta():
    g = com_perfil(_sem_funcoes("G MIG SEMEAR DAT"), "ADMIN_OPERACIONAL")
    FuncoesSetorVersao.objects.filter(gerencia=g).delete()
    FuncaoSetor.objects.filter(gerencia=g).delete()
    com = Gerencia.objects.create(nome="G MIG SEMEAR OUTRA", nome_setor="Outra")
    versoes_da_outra = FuncoesSetorVersao.objects.filter(gerencia=com).count()

    call_command("semear_funcoes_setor", "--aplicar", stdout=StringIO())

    equipe = FuncaoSetor.objects.get(gerencia=g, papel_base="EQUIPE")
    assert set(equipe.capacidades.values_list("codename", flat=True)) == capacidades_padrao(
        "ADMIN_OPERACIONAL", "EQUIPE"
    )
    versao = FuncoesSetorVersao.objects.get(gerencia=g)
    assert (versao.numero, versao.origem) == (1, "migracao")
    assert FuncoesSetorVersao.objects.filter(gerencia=com).count() == versoes_da_outra


def test_fabricas_repoem_o_seed_quando_o_banco_foi_limpo():
    """xdist: um teste transaction=True limpa o banco no meio do worker, e o setUpTestData da classe seguinte
    roda antes do `ensure_rbac_seed`. As fábricas repõem o seed antes de criar a gerência."""
    PermissaoFuncional.objects.all().delete()
    com_pacote_do_dat(UsuarioFactory())
    GerenciaFactory()
    assert FuncaoSetor.objects.filter(gerencia__nome="GERENCIA DAT", papel_base="EQUIPE").exists()
