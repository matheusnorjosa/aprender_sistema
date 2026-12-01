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

from django.apps import apps as django_apps
from rest_framework.test import APIClient

import pytest

from apps.core.models import FuncaoSetor, FuncoesSetorVersao, Gerencia, PermissaoFuncional
from apps.core.services.funcoes_setor import PAPEIS, capacidades_padrao, estado_canonico
from apps.core.services.rbac_pacotes import DIREITOS_PAPEL, PACOTE, PAPEIS_COM_PACOTE
from apps.core.tests.factories import UsuarioFactory, com_pacote_do_dat, com_perfil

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
