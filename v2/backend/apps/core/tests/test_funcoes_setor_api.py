"""
LIB-64 PR 2: `GET /api/setores/<gerencia_id>/funcoes/`, só leitura (a edição é o PR 3).

Mesma capacidade da tela de Setores (`manage_admin_registries`): DAT e superusuário leem; Controle,
Coordenador e Formador não. POST, PATCH e DELETE são 405 (o PUT é a edição do PR 3, em
`test_funcoes_setor_edicao.py`). Os nomes `funcoes`, `setores` e `permissions` não aparecem na resposta (o lint do
front recusa lê-los).
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportAttributeAccessIssue=false

from __future__ import annotations

from rest_framework.test import APIClient

import pytest

from apps.core.models import Gerencia, Usuario
from apps.core.services.funcoes_setor import PAPEIS
from apps.core.services.rbac_pacotes import PACOTE
from apps.core.tests.factories import UsuarioFactory, com_pacote_do_controle, com_pacote_do_dat, com_papel, com_perfil

pytestmark = pytest.mark.django_db


def _cliente(usuario: Usuario) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=usuario)
    return client


def _url(g: Gerencia) -> str:
    return f"/api/setores/{g.pk}/funcoes/"


def _persona(nome: str) -> Usuario:
    user = UsuarioFactory(superuser=nome == "superusuario")
    if nome == "dat":
        com_pacote_do_dat(user)
    elif nome == "controle":
        com_pacote_do_controle(user)
    elif nome in ("COORDENADOR", "FORMADOR"):
        com_papel(user, nome, Gerencia.objects.create(nome=f"G API {nome}", nome_setor=f"Api {nome}"))
    return user


@pytest.mark.parametrize("persona", ["dat", "superusuario"])
def test_dat_e_superusuario_leem(persona):
    client = _cliente(_persona(persona))
    g = com_perfil(Gerencia.objects.create(nome="G API CONTROLE", nome_setor="Api Controle", ativo=False), "CONTROLE")

    resp = client.get(_url(g))

    assert resp.status_code == 200, resp.content
    dados = resp.json()
    assert dados["gerencia"] == {"id": g.pk, "nome": g.nome, "rotulo": g.rotulo, "ativo": False}
    assert dados["versao"] == 2  # criação (PADRAO) + o perfil CONTROLE
    assert [i["papel_base"] for i in dados["itens"]] == list(PAPEIS)
    equipe = next(i for i in dados["itens"] if i["papel_base"] == "EQUIPE")
    assert {c["codename"] for c in equipe["capacidades"]} == set(PACOTE["CONTROLE"])
    assert all(c["label"] for c in equipe["capacidades"])
    assert equipe["nome"] == "Equipe administrativa" and equipe["padrao"] and equipe["ativa"]
    assert not {"funcoes", "setores", "permissions"} & (set(dados) | set(equipe))


@pytest.mark.parametrize("persona", ["controle", "COORDENADOR", "FORMADOR"])
def test_outros_nao_leem(persona):
    client = _cliente(_persona(persona))
    g = Gerencia.objects.create(nome="G API OUTRO", nome_setor="Api Outro")
    assert client.get(_url(g)).status_code == 403


@pytest.mark.parametrize("metodo", ["post", "patch", "delete"])
def test_escrita_e_405(metodo):
    client = _cliente(_persona("superusuario"))
    g = Gerencia.objects.create(nome="G API ESCRITA", nome_setor="Api Escrita")
    assert getattr(client, metodo)(_url(g), {}, format="json").status_code == 405


def test_gerencia_que_nao_existe_e_404():
    assert _cliente(_persona("dat")).get("/api/setores/999999/funcoes/").status_code == 404
