"""
LIB-64 PR 2 (decisão do dono de 30/11/2026): gerência inativa não dá poder, então o `ativo` liga e desliga poder.

- ativar ou desativar uma gerência reservada (DAT, Controle, Diretoria, SPE, Superintendência) é só do
  superusuário;
- toda troca de `ativo` grava registro (`AuditLog` UPDATE, `model_name="Gerencia"`), sem dado pessoal;
- nas outras gerências o DAT continua desativando; salvar a reservada sem mexer no `ativo` continua livre.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportAttributeAccessIssue=false

from __future__ import annotations

from typing import Any

from rest_framework.test import APIClient

import pytest

from apps.core.models import AuditLog, Gerencia, Usuario
from apps.core.tests.factories import UsuarioFactory, com_pacote_do_dat

pytestmark = pytest.mark.django_db

RESERVADAS = ("GERENCIA DAT", "CONTROLE", "DIRETORIA", "SPE", "SUPERINTENDENCIA")


def _cliente(usuario: Usuario) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=usuario)
    return client


def _dat() -> Usuario:
    user = UsuarioFactory()
    com_pacote_do_dat(user)
    return user


def _gerencia(nome: str, ativo: bool = True) -> Gerencia:
    g, _ = Gerencia.objects.get_or_create(nome=nome, defaults={"nome_setor": nome.title()})
    if g.ativo != ativo:
        g.ativo = ativo
        g.save(update_fields=["ativo"])
    return g


def _registros(g: Gerencia) -> list[dict[str, Any]]:
    return [
        log.details
        for log in AuditLog.objects.filter(model_name="Gerencia", action=AuditLog.Action.UPDATE)
        if log.details.get("gerencia_id") == g.pk
    ]


@pytest.mark.parametrize("nome", RESERVADAS)
@pytest.mark.parametrize("ativo_antes", [True, False])
def test_dat_nao_muda_o_ativo_da_reservada(nome, ativo_antes, django_capture_on_commit_callbacks):
    if nome == "GERENCIA DAT" and not ativo_antes:
        pytest.skip("com a gerência DAT inativa o DAT não tem poder nenhum (403 antes desta regra)")
    client = _cliente(_dat())
    g = _gerencia(nome, ativo=ativo_antes)

    with django_capture_on_commit_callbacks(execute=True):
        resp = client.patch(f"/api/gerencias/{g.id}/", {"ativo": not ativo_antes}, format="json")

    assert resp.status_code == 400, resp.content
    assert "superusuário" in str(resp.json()["errors"]["ativo"])
    g.refresh_from_db()
    assert g.ativo is ativo_antes
    assert _registros(g) == []


@pytest.mark.parametrize("nome", RESERVADAS)
def test_superusuario_desativa_a_reservada_com_registro(nome, django_capture_on_commit_callbacks):
    superusuario = UsuarioFactory(superuser=True)
    g = _gerencia(nome)

    with django_capture_on_commit_callbacks(execute=True):
        resp = _cliente(superusuario).patch(f"/api/gerencias/{g.id}/", {"ativo": False}, format="json")

    assert resp.status_code == 200, resp.content
    g.refresh_from_db()
    assert g.ativo is False
    assert _registros(g) == [{"gerencia_id": g.pk, "ativo": {"old": True, "new": False}}]
    log = AuditLog.objects.get(model_name="Gerencia", details__gerencia_id=g.pk)
    assert log.usuario_id == superusuario.pk


def test_dat_desativa_gerencia_comum_com_registro(django_capture_on_commit_callbacks):
    g = _gerencia("GERENCIA COMUM ATIVO")

    with django_capture_on_commit_callbacks(execute=True):
        resp = _cliente(_dat()).patch(f"/api/gerencias/{g.id}/", {"ativo": False}, format="json")

    assert resp.status_code == 200, resp.content
    assert _registros(g) == [{"gerencia_id": g.pk, "ativo": {"old": True, "new": False}}]


@pytest.mark.parametrize("nome", RESERVADAS)
def test_dat_salva_a_reservada_sem_mexer_no_ativo(nome, django_capture_on_commit_callbacks):
    g = _gerencia(nome)

    with django_capture_on_commit_callbacks(execute=True):
        resp = _cliente(_dat()).patch(f"/api/gerencias/{g.id}/", {"descricao": "x", "ativo": True}, format="json")

    assert resp.status_code == 200, resp.content
    assert _registros(g) == []


# Revisão adversarial de 01/12/2026: excluir a reservada é como desativar, só o superusuário e com registro.


@pytest.mark.parametrize("nome", RESERVADAS)
def test_dat_nao_exclui_gerencia_reservada(nome):
    client = _cliente(_dat())
    if nome == "GERENCIA DAT":
        g = Gerencia.objects.get(nome=nome)  # o DAT está lotado nela: a exclusão nem chegaria ao fim
    else:
        g = _gerencia(nome)

    resp = client.delete(f"/api/gerencias/{g.id}/")

    assert resp.status_code == 403, resp.content
    assert Gerencia.objects.filter(pk=g.pk).exists()


@pytest.mark.parametrize("nome", ["SPE", "DIRETORIA", "GERENCIA COMUM EXCLUIR"])
def test_exclusao_permitida_grava_registro(nome, django_capture_on_commit_callbacks):
    pessoa = UsuarioFactory(superuser=True) if nome != "GERENCIA COMUM EXCLUIR" else _dat()
    g = _gerencia(nome)

    with django_capture_on_commit_callbacks(execute=True):
        resp = _cliente(pessoa).delete(f"/api/gerencias/{g.id}/")

    assert resp.status_code == 204, resp.content
    log = AuditLog.objects.get(model_name="Gerencia", action=AuditLog.Action.DELETE)
    assert log.details == {"gerencia_id": g.pk, "nome": nome}
    assert log.usuario_id == pessoa.pk
