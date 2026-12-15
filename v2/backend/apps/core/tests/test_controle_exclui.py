"""O Controle exclui como o DAT, nem mais nem menos (decisão de Matheus, 14/12/2026).

Antes, a EQUIPE do Controle só tirava o evento do Google; excluir o de outra pessoa dava 403. Agora quem
tem `operate_preagenda` (pacotes do Controle e do DAT) exclui, com as mesmas recusas do `perform_destroy`.
Editar não muda, e ninguém além do Controle ganha nada.

O Google é sempre simulado (cliente falso); nada sai da máquina.
"""

# pyright: reportUnknownLambdaType=false, reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false

from __future__ import annotations

from collections.abc import Iterator
from datetime import date, timedelta
from typing import Any
from unittest.mock import MagicMock, patch

from django.contrib.auth.models import Group
from django.utils import timezone
from rest_framework.test import APIClient

import pytest

from apps.core.models import AuditLog, Gerencia, Solicitacao
from apps.core.tests.factories import (
    MunicipioFactory,
    ProjetoFactory,
    SolicitacaoFactory,
    TipoEventoFactory,
    UsuarioFactory,
    com_pacote_do_controle,
    com_pacote_do_dat,
    com_papel,
)

pytestmark = pytest.mark.django_db

CALENDARIO = "org@group.calendar.google.com"


@pytest.fixture
def gerencia():
    return Gerencia.objects.create(nome="GERENCIA DO EVENTO", nome_setor="Vidas", ativo=True)


@pytest.fixture
def outra_gerencia():
    return Gerencia.objects.create(nome="GERENCIA DE OUTRO SETOR", nome_setor="Fluir", ativo=True)


@pytest.fixture
def dona(gerencia):
    """Quem criou os eventos."""
    user = UsuarioFactory()
    com_papel(user, "COORDENADOR", gerencia)
    return user


@pytest.fixture
def controle():
    """EQUIPE na gerência CONTROLE: o pacote do Controle, sem os direitos de evento de um papel de gestão."""
    user = UsuarioFactory()
    com_pacote_do_controle(user)
    return user


@pytest.fixture
def dat():
    user = UsuarioFactory()
    com_pacote_do_dat(user)
    return user


@pytest.fixture
def google() -> Iterator[MagicMock]:
    """Cliente Google falso (service account): acesso ao calendário e delete que dá certo."""
    client = MagicMock()
    client.calendar_accessible.return_value = True
    with (
        patch(
            "apps.core.services.gcal_client_factory.get_gcal_client_and_calendar_id",
            return_value=(client, CALENDARIO),
        ),
        patch(
            "apps.core.services.gcal.sync._retry_with_circuit_breaker",
            side_effect=lambda func, operation_name=None: func(),
        ),
    ):
        yield client


def _evento(dono, gerencia, *, fluxo="NAO_SUPER", **extra) -> Solicitacao:
    inicio = timezone.now() + timedelta(days=5)
    dados: dict[str, Any] = {
        "usuario": dono,
        "municipio": MunicipioFactory(),
        "projeto": ProjetoFactory(fluxo=fluxo, gerencia=gerencia),
        "tipo_evento": TipoEventoFactory(nome="Formacao Controle Exclui"),
        "inicio": inicio,
        "fim": inicio + timedelta(hours=2),
        "status": "aprovado",
        "gcal_status": "PUBLISHED",
        "external_event_id": "evt-controle-1",
        **extra,
    }
    return SolicitacaoFactory(**dados)


def _cliente(user) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def _delete(user, sol):
    return _cliente(user).delete(f"/api/solicitacoes/{sol.pk}/")


def _na_lista(user, sol) -> dict[str, Any]:
    response = _cliente(user).get("/api/solicitacoes/", {"page_size": 200})
    assert response.status_code == 200, response.data
    return next(r for r in response.data["results"] if r["id"] == sol.pk)


def _decidir(sol, acao) -> None:
    AuditLog.objects.create(
        usuario=sol.usuario, action=acao, model_name="Solicitacao", details={"solicitacao_id": sol.pk}
    )


FORA_DO_GOOGLE: dict[str, Any] = {"gcal_status": "NONE", "external_event_id": None}

# nome: (campos do evento, decisão registrada, status do DELETE, chama o Google)
CASOS: dict[str, tuple[dict[str, Any], str | None, int, bool]] = {
    "publicado": ({}, None, 204, True),
    "erro_com_id": ({"gcal_status": "ERROR"}, None, 204, True),
    "super_pendente_fora_do_google": ({"fluxo": "SUPER", "status": "pendente", **FORA_DO_GOOGLE}, None, 204, False),
    "aprovado_com_decisao": ({}, AuditLog.Action.APPROVE, 400, False),
    "reprovado_com_decisao": ({"status": "reprovado", **FORA_DO_GOOGLE}, AuditLog.Action.REJECT, 400, False),
    "super_aprovado": ({"fluxo": "SUPER"}, None, 400, False),
    "sincronizando": ({"gcal_status": "PENDING"}, None, 400, False),
    "pela_planilha": ({"publicado_fora_do_sistema": True, **FORA_DO_GOOGLE}, None, 400, False),
}


@pytest.mark.parametrize("ator", ["controle", "dat"])
@pytest.mark.parametrize("caso", list(CASOS))
def test_controle_e_dat_tem_os_mesmos_limites(request, ator, caso, dona, gerencia, google):
    campos, decisao, status, chama_google = CASOS[caso]
    quem = request.getfixturevalue(ator)
    sol = _evento(dona, gerencia, **campos)
    if decisao:
        _decidir(sol, decisao)
    assert _na_lista(quem, sol)["pode_excluir"] is (status == 204)

    response = _delete(quem, sol)

    assert response.status_code == status, response.data
    assert Solicitacao.objects.filter(pk=sol.pk).exists() is (status != 204)
    assert google.delete.called is chama_google


def test_gerente_do_controle_tambem_exclui(dona, gerencia, google):
    gerente = UsuarioFactory()
    com_pacote_do_controle(gerente, "GERENTE")
    sol = _evento(dona, gerencia)

    assert _delete(gerente, sol).status_code == 204


def test_controle_continua_sem_editar_o_evento_de_outra_pessoa(controle, dona, gerencia):
    sol = _evento(dona, gerencia, **FORA_DO_GOOGLE)

    response = _cliente(controle).patch(f"/api/solicitacoes/{sol.pk}/", {"observacoes": "outra"}, format="json")

    assert response.status_code == 403, response.data
    sol.refresh_from_db()
    assert sol.observacoes != "outra"


def _ator_sem_o_poder(nome: str, gerencia: Gerencia, outra: Gerencia):
    user = UsuarioFactory()
    controle = Gerencia.objects.filter(nome="CONTROLE")
    if not controle.exists():
        com_pacote_do_controle(UsuarioFactory())
    do_controle = Gerencia.objects.get(nome="CONTROLE")
    if nome == "apoio_de_outro_setor":
        com_papel(user, "APOIO", outra)
    elif nome == "apoio_do_setor":
        com_papel(user, "APOIO", gerencia)
    elif nome == "coordenador_do_setor":
        com_papel(user, "COORDENADOR", gerencia)
    elif nome == "formador_do_setor":
        com_papel(user, "FORMADOR", gerencia)
    elif nome == "gerente_de_outro_setor":
        com_papel(user, "GERENTE", outra)
    elif nome == "gerente_do_setor":
        com_papel(user, "GERENTE", gerencia)
    elif nome == "gerente_da_superintendencia":
        superintendencia, _ = Gerencia.objects.get_or_create(nome="SUPERINTENDENCIA", defaults={"nome_setor": "Super"})
        com_papel(user, "GERENTE", superintendencia)
    elif nome == "coordenador_no_controle":
        com_papel(user, "COORDENADOR", do_controle)
    elif nome == "apoio_no_controle":
        com_papel(user, "APOIO", do_controle)
    elif nome == "formador_no_controle":
        com_papel(user, "FORMADOR", do_controle)
    elif nome == "grupo_controle_sem_vinculo":
        user.groups.add(Group.objects.get_or_create(name="Controle")[0])
    elif nome == "vinculo_controle_encerrado":
        com_papel(user, "EQUIPE", do_controle, valid_to=date(2001, 1, 1))
    else:
        raise AssertionError(nome)
    return user


@pytest.mark.parametrize(
    ("nome", "status"),
    [
        ("apoio_de_outro_setor", 404),
        # A Apoio do setor vê o aprovado; fora do Google ela não exclui (decisão de 27/10).
        ("apoio_do_setor", 403),
        ("coordenador_do_setor", 404),
        ("formador_do_setor", 404),
        ("gerente_de_outro_setor", 404),
        # Vê tudo, mas só escreve no fluxo SUPER da Superintendência.
        ("gerente_da_superintendencia", 403),
        ("coordenador_no_controle", 404),
        ("apoio_no_controle", 404),
        ("formador_no_controle", 404),
        ("grupo_controle_sem_vinculo", 404),
        ("vinculo_controle_encerrado", 404),
    ],
)
def test_quem_nao_e_do_controle_nao_ganha_nada(nome, status, dona, gerencia, outra_gerencia, google):
    quem = _ator_sem_o_poder(nome, gerencia, outra_gerencia)
    sol = _evento(dona, gerencia, **FORA_DO_GOOGLE)

    response = _delete(quem, sol)

    assert response.status_code == status, response.data
    assert Solicitacao.objects.filter(pk=sol.pk).exists()
    google.delete.assert_not_called()


def test_gerente_do_setor_continua_sem_excluir_o_que_esta_no_google(dona, gerencia, outra_gerencia, google):
    gerente = _ator_sem_o_poder("gerente_do_setor", gerencia, outra_gerencia)
    sol = _evento(dona, gerencia)

    response = _delete(gerente, sol)

    assert response.status_code == 400, response.data
    assert "peça ao Controle ou ao DAT" in response.data["detail"]
    assert Solicitacao.objects.filter(pk=sol.pk).exists()
    google.delete.assert_not_called()
