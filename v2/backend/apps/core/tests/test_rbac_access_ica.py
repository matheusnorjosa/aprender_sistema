"""
ICA da Integra: trava de acesso de verdade (decisão do dono de 03/12/2026, saída A, para a apresentação de 07/12).

Duas policies públicas compostas, sem grupo nem dado novo:

- `access_ica` (as telas do ICA: Painel, Ficha do coordenador, Simulador, Por gerência, Histórico e Alertas):
  o superusuário, a SPE e as gerentes da Superintendência (vínculo GERENTE vigente). São 5 gerentes, e o sistema
  não sabe qual é a Gerente Operacional, quais são as Gerentes Pedagógicas e qual é a Líder do NFP: a marca de
  cargo (decisão 87) ainda não existe, então a Líder do NFP continua vendo até depois de 07/12. A Diretoria segue
  a Líder do NFP (decisão do dono de 04/12/2026): quem tem vínculo EQUIPE ou GERENTE vigente na gerência
  `DIRETORIA` ativa abre o ICA, mas não abre Pesos, Comparativo nem Configurações.
- `manage_ica_pesos` (Pesos e faixas e Comparativo): o superusuário e a SPE.

A SPE é quem tem vínculo EQUIPE ou GERENTE vigente na gerência `SPE` ativa e a capacidade `access_integra` (que
vem da função dela). Ninguém ganha: quem tem uma das duas já abria a Integra (`access_integra`).
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportUnusedFunction=false

from __future__ import annotations

from datetime import timedelta
from typing import Any

from django.contrib.auth.models import AnonymousUser
from django.core.cache import cache
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

import pytest

from apps.core.models import EquipeGerencia, Gerencia, Usuario
from apps.core.rbac import CanAccessIca, CanManageIcaPesos
from apps.core.rbac.helpers import GERENCIA_APROVADORA_NOME
from apps.core.rbac.policies import (
    ACCESS_POLICIES,
    COMPOSITE_POLICY_KEYS,
    PUBLIC_POLICY_KEYS,
    resolve_public_policies,
    user_has_policy,
)
from apps.core.tests.factories import UsuarioFactory, com_perfil

pytestmark = pytest.mark.django_db

ICA = "access_ica"
PESOS = "manage_ica_pesos"
INTEGRA = "access_integra"


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


def _gerencia(nome: str, perfil: str = Gerencia.Perfil.PADRAO) -> Gerencia:
    gerencia, _ = Gerencia.objects.get_or_create(nome=nome, defaults={"nome_setor": nome.title()})
    com_perfil(gerencia, perfil)
    return gerencia


def _com_vinculo(nome: str, papel: str, perfil: str = Gerencia.Perfil.PADRAO, **extra: Any) -> Usuario:
    usuario = UsuarioFactory()
    extra.setdefault("ativo", True)
    gerencia = _gerencia(nome, perfil)
    if papel == "APOIO":
        supervisor = UsuarioFactory()
        EquipeGerencia.objects.create(usuario=supervisor, gerencia=gerencia, papel="COORDENADOR", ativo=True)
        extra["coordenador_supervisor"] = supervisor
    EquipeGerencia.objects.create(usuario=usuario, gerencia=gerencia, papel=papel, **extra)
    return usuario


def _poder(usuario: Any) -> tuple[bool, bool, bool]:
    """(Integra, ICA, Pesos e Comparativo)."""
    return (user_has_policy(usuario, INTEGRA), user_has_policy(usuario, ICA), user_has_policy(usuario, PESOS))


# ----------------------------------------------------------------------------
# A matriz de poder: (abre a Integra, abre o ICA, abre Pesos e Comparativo)
# ----------------------------------------------------------------------------

# Cada linha: (quem, fábrica do usuário, Integra, ICA, Pesos).
MATRIZ: list[tuple[str, Any, bool, bool, bool]] = [
    ("superusuário", lambda: UsuarioFactory(superuser=True), True, True, True),
    ("SPE, Equipe", lambda: _com_vinculo("SPE", "EQUIPE", Gerencia.Perfil.SPE), True, True, True),
    ("SPE, Gerente", lambda: _com_vinculo("SPE", "GERENTE", Gerencia.Perfil.SPE), True, True, True),
    # As 3 marcas de cargo são a mesma coisa para o sistema hoje: o vínculo GERENTE na Superintendência.
    ("Gerente Operacional", lambda: _com_vinculo(GERENCIA_APROVADORA_NOME, "GERENTE"), True, True, False),
    ("Gerente Pedagógica", lambda: _com_vinculo(GERENCIA_APROVADORA_NOME, "GERENTE"), True, True, False),
    (
        "Líder do NFP (até a marca de cargo)",
        lambda: _com_vinculo(GERENCIA_APROVADORA_NOME, "GERENTE"),
        True,
        True,
        False,
    ),
    ("Superintendência, Equipe", lambda: _com_vinculo(GERENCIA_APROVADORA_NOME, "EQUIPE"), False, False, False),
    (
        "Superintendência, Coordenador",
        lambda: _com_vinculo(GERENCIA_APROVADORA_NOME, "COORDENADOR"),
        False,
        False,
        False,
    ),
    ("Diretoria, Equipe", lambda: _com_vinculo("DIRETORIA", "EQUIPE", Gerencia.Perfil.DIRETORIA), True, True, False),
    ("Diretoria, Gerente", lambda: _com_vinculo("DIRETORIA", "GERENTE", Gerencia.Perfil.DIRETORIA), True, True, False),
    ("coordenador de outra gerência", lambda: _com_vinculo("GERENCIA 2", "COORDENADOR"), False, False, False),
    ("gerente de outra gerência", lambda: _com_vinculo("GERENCIA 2", "GERENTE"), False, False, False),
    ("usuário sem vínculo", lambda: UsuarioFactory(), False, False, False),
    ("anônimo", lambda: AnonymousUser(), False, False, False),
]


@pytest.mark.parametrize(("quem", "fabrica", "integra", "ica", "pesos"), MATRIZ, ids=[linha[0] for linha in MATRIZ])
def test_matriz_de_poder(quem, fabrica, integra, ica, pesos):
    assert _poder(fabrica()) == (integra, ica, pesos), quem


@pytest.mark.parametrize(("quem", "fabrica", "integra", "ica", "pesos"), MATRIZ, ids=[linha[0] for linha in MATRIZ])
def test_ninguem_ganha(quem, fabrica, integra, ica, pesos):
    """Quem abre o ICA já abria a Integra, e quem abre Pesos já abre o ICA: as duas policies só tiram."""
    pessoa = fabrica()
    tem_integra, tem_ica, tem_pesos = _poder(pessoa)
    assert not tem_ica or tem_integra, quem
    assert not tem_pesos or tem_ica, quem


@pytest.mark.parametrize("papel", ["FORMADOR", "COORDENADOR", "APOIO"])
def test_spe_sem_ser_equipe_ou_gerente_nao_abre(papel):
    assert _poder(_com_vinculo("SPE", papel, Gerencia.Perfil.SPE)) == (False, False, False)


def test_spe_com_vinculo_encerrado_nao_abre():
    ontem = timezone.localdate() - timedelta(days=1)
    pessoa = _com_vinculo("SPE", "EQUIPE", Gerencia.Perfil.SPE, valid_from=ontem - timedelta(days=30), valid_to=ontem)
    assert _poder(pessoa) == (False, False, False)


def test_spe_com_gerencia_inativa_nao_abre():
    """Gerência inativa não dá poder (LIB-64 PR 2): sem a capacidade, a SPE não abre nem a Integra."""
    pessoa = _com_vinculo("SPE", "EQUIPE", Gerencia.Perfil.SPE)
    Gerencia.objects.filter(nome="SPE").update(ativo=False)
    cache.clear()
    assert _poder(pessoa) == (False, False, False)


@pytest.mark.parametrize("papel_spe", ["FORMADOR", "COORDENADOR"])
def test_diretoria_com_vinculo_fraco_na_spe_nao_ganha_pesos(papel_spe):
    """A Diretoria abre o ICA; o vínculo na SPE sem pacote (`papel__in`) não faz dela a SPE: não ganha Pesos."""
    pessoa = _com_vinculo("DIRETORIA", "EQUIPE", Gerencia.Perfil.DIRETORIA)
    EquipeGerencia.objects.create(
        usuario=pessoa, gerencia=_gerencia("SPE", Gerencia.Perfil.SPE), papel=papel_spe, ativo=True
    )
    cache.clear()
    assert _poder(pessoa) == (True, True, False)


def test_diretoria_com_vinculo_em_spe_inativa_nao_ganha_pesos():
    """A Diretoria abre o ICA; o vínculo numa SPE inativa (`gerencia__ativo`) não faz dela a SPE: não ganha Pesos."""
    pessoa = _com_vinculo("DIRETORIA", "EQUIPE", Gerencia.Perfil.DIRETORIA)
    EquipeGerencia.objects.create(
        usuario=pessoa, gerencia=_gerencia("SPE", Gerencia.Perfil.SPE), papel="EQUIPE", ativo=True
    )
    Gerencia.objects.filter(nome="SPE").update(ativo=False)
    cache.clear()
    assert _poder(pessoa) == (True, True, False)


def test_diretoria_com_vinculo_encerrado_nao_abre_o_ica():
    ontem = timezone.localdate() - timedelta(days=1)
    pessoa = _com_vinculo(
        "DIRETORIA", "EQUIPE", Gerencia.Perfil.DIRETORIA, valid_from=ontem - timedelta(days=30), valid_to=ontem
    )
    assert user_has_policy(pessoa, ICA) is False
    assert user_has_policy(pessoa, PESOS) is False


def test_diretoria_com_gerencia_inativa_nao_abre_o_ica():
    pessoa = _com_vinculo("DIRETORIA", "EQUIPE", Gerencia.Perfil.DIRETORIA)
    Gerencia.objects.filter(nome="DIRETORIA").update(ativo=False)
    cache.clear()
    assert user_has_policy(pessoa, ICA) is False
    assert user_has_policy(pessoa, PESOS) is False


def test_gerente_da_superintendencia_com_vinculo_encerrado_nao_abre():
    ontem = timezone.localdate() - timedelta(days=1)
    pessoa = _com_vinculo(GERENCIA_APROVADORA_NOME, "GERENTE", valid_from=ontem - timedelta(days=30), valid_to=ontem)
    assert _poder(pessoa) == (False, False, False)


def test_gerente_da_superintendencia_e_da_diretoria_abre_o_ica_mas_nao_pesos():
    """A Diretoria não tira o ICA de quem também é gerente da Superintendência."""
    pessoa = _com_vinculo(GERENCIA_APROVADORA_NOME, "GERENTE")
    EquipeGerencia.objects.create(
        usuario=pessoa, gerencia=_gerencia("DIRETORIA", Gerencia.Perfil.DIRETORIA), papel="EQUIPE", ativo=True
    )
    cache.clear()
    assert _poder(pessoa) == (True, True, False)


def test_grupo_diretoria_sem_vinculo_nao_abre_nem_no_modo_uniao(modo_uniao):
    """Na volta de emergência o grupo Diretoria abre a Integra, mas não é a SPE: o ICA continua fechado."""
    pessoa = UsuarioFactory(groups=["Diretoria"], groups__vinculo=False)
    assert _poder(pessoa) == (True, False, False)


# ----------------------------------------------------------------------------
# Registro, classes DRF, contrato público e simulador
# ----------------------------------------------------------------------------


def test_registro_das_policies():
    for chave in (ICA, PESOS):
        assert chave in COMPOSITE_POLICY_KEYS
        assert chave in PUBLIC_POLICY_KEYS
        # Sentinela das compostas: nenhuma capacidade sozinha abre (a SPE precisa do vínculo E de `access_integra`).
        assert ACCESS_POLICIES[chave] == frozenset()
    assert CanAccessIca.policy == ICA
    assert CanManageIcaPesos.policy == PESOS


def _request(usuario: Usuario) -> Any:
    class _Req:
        user = usuario

    return _Req()


def test_classes_drf_seguem_as_policies():
    gerente = _request(_com_vinculo(GERENCIA_APROVADORA_NOME, "GERENTE"))
    spe = _request(_com_vinculo("SPE", "EQUIPE", Gerencia.Perfil.SPE))
    diretoria = _request(_com_vinculo("DIRETORIA", "EQUIPE", Gerencia.Perfil.DIRETORIA))
    assert CanAccessIca().has_permission(gerente, None) is True
    assert CanAccessIca().has_permission(diretoria, None) is True
    assert CanManageIcaPesos().has_permission(diretoria, None) is False
    assert CanManageIcaPesos().has_permission(spe, None) is True
    assert CanManageIcaPesos().has_permission(gerente, None) is False


def test_me_policies_entrega_as_chaves_so_a_quem_tem():
    def policies(usuario: Usuario) -> list[str]:
        cache.clear()
        client = APIClient()
        client.force_authenticate(user=usuario)
        return client.get(reverse("core:me-policies")).json()

    spe = policies(_com_vinculo("SPE", "EQUIPE", Gerencia.Perfil.SPE))
    assert spe == [ICA, INTEGRA, PESOS]
    gerente = policies(_com_vinculo(GERENCIA_APROVADORA_NOME, "GERENTE"))
    assert ICA in gerente and PESOS not in gerente
    diretoria = policies(_com_vinculo("DIRETORIA", "EQUIPE", Gerencia.Perfil.DIRETORIA))
    assert INTEGRA in diretoria and ICA in diretoria and PESOS not in diretoria


@pytest.mark.usefixtures("modo_uniao")
def test_so_a_capacidade_nao_abre():
    """O grupo Diretoria dá `access_integra` no modo `uniao`, sem vínculo: não abre nenhuma das duas."""
    pessoa = UsuarioFactory(groups=["Diretoria"], groups__vinculo=False)
    assert user_has_policy(pessoa, INTEGRA) is True
    assert user_has_policy(pessoa, ICA) is False
    assert user_has_policy(pessoa, PESOS) is False


def test_simulador_le_capacidades_e_o_vinculo_de_hoje():
    """`rbac_diff` passa `capacidades=`: a SPE de hoje sem a capacidade simulada perde as duas; o vínculo GERENTE na
    Superintendência abre o ICA sem capacidade nenhuma."""
    spe = _com_vinculo("SPE", "EQUIPE", Gerencia.Perfil.SPE)
    assert {ICA, PESOS} <= set(resolve_public_policies(spe, capacidades={INTEGRA}))
    assert {ICA, PESOS}.isdisjoint(resolve_public_policies(spe, capacidades=set()))
    comum = UsuarioFactory()
    assert {ICA, PESOS}.isdisjoint(resolve_public_policies(comum, capacidades={INTEGRA}))
    gerente = _com_vinculo(GERENCIA_APROVADORA_NOME, "GERENTE")
    simuladas = set(resolve_public_policies(gerente, capacidades=set()))
    assert ICA in simuladas and PESOS not in simuladas
