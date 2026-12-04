"""
Integra: `GET /api/integra/municipios-inativos/` (ajustes do ICA, decisão do dono de 03/12/2026).

A marca "Município Inativo" das telas da Integra vem do cadastro real (`Municipio.ativo`, editado em
Cadastros > Municípios). O endpoint é só de leitura, devolve só id, nome e UF dos inativos e abre para quem abre a
Integra (`CanAccessIntegra`, a mesma policy da rota `/integra/*`).
"""

# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportAttributeAccessIssue=false

from __future__ import annotations

from django.core.cache import cache
from django.urls import reverse
from rest_framework.test import APIClient

import pytest

from apps.core.models import EquipeGerencia, Gerencia, Usuario
from apps.core.rbac.helpers import GERENCIA_APROVADORA_NOME
from apps.core.tests.factories import MunicipioFactory, UsuarioFactory

pytestmark = pytest.mark.django_db

URL = reverse("core:integra-municipios-inativos")


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


def _gerente_da_superintendencia() -> Usuario:
    usuario = UsuarioFactory()
    gerencia, _ = Gerencia.objects.get_or_create(
        nome=GERENCIA_APROVADORA_NOME, defaults={"nome_setor": "Superintendência"}
    )
    EquipeGerencia.objects.create(usuario=usuario, gerencia=gerencia, papel="GERENTE", ativo=True)
    return usuario


def _get(usuario: Usuario | None):
    client = APIClient()
    if usuario is not None:
        client.force_authenticate(user=usuario)
    return client.get(URL)


def test_devolve_so_os_inativos_com_id_nome_e_uf():
    inativo = MunicipioFactory(nome="Itagi", uf="BA", ativo=False)
    MunicipioFactory(nome="Fortaleza", uf="CE", ativo=True)

    resposta = _get(UsuarioFactory(is_superuser=True))

    assert resposta.status_code == 200
    assert resposta.json() == [{"id": inativo.pk, "nome": "Itagi", "uf": "BA"}]


def test_reflete_a_troca_feita_no_cadastro_sem_esperar_cache():
    municipio = MunicipioFactory(nome="Capivari", uf="SP", ativo=True)
    superusuario = UsuarioFactory(is_superuser=True)
    assert _get(superusuario).json() == []

    municipio.ativo = False
    municipio.save(update_fields=["ativo"])

    assert [m["nome"] for m in _get(superusuario).json()] == ["Capivari"]


def test_quem_abre_a_integra_le():
    MunicipioFactory(ativo=False)
    assert _get(_gerente_da_superintendencia()).status_code == 200


def test_quem_nao_abre_a_integra_recebe_403():
    MunicipioFactory(ativo=False)
    assert _get(UsuarioFactory()).status_code == 403


def test_anonimo_recebe_403():
    assert _get(None).status_code == 403


def test_so_leitura():
    client = APIClient()
    client.force_authenticate(user=UsuarioFactory(is_superuser=True))
    assert client.post(URL, {}).status_code == 405
