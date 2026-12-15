"""O coordenador responsável edita e exclui o evento criado em nome dele (decisão de Matheus, 14/12/2026).

Responsável é a FK `coordenador` da solicitação. Com a capacidade de editar e o papel COORDENADOR vigente na
gerência do projeto, ele tem o mesmo que teria se tivesse criado o evento (lista, detalhe, editar, excluir,
`pode_excluir`), com os mesmos limites. Os demais coordenadores do evento não ganham nada, e quem criou não
perde nada. Quem cria com alcance global pode nomear qualquer pessoa: o nome é aceito, o acesso não.

O Google é sempre simulado (cliente falso); nada sai da máquina.
"""

# pyright: reportUnknownLambdaType=false, reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false, reportOptionalOperand=false

from __future__ import annotations

from collections.abc import Iterator
from datetime import date, timedelta
from typing import Any
from unittest.mock import MagicMock, patch

from django.utils import timezone
from rest_framework.test import APIClient

import pytest

from apps.core.models import AuditLog, EquipeGerencia, Gerencia, Participation, Solicitacao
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


@pytest.fixture
def gerencia():
    return Gerencia.objects.create(nome="GERENCIA DO RESPONSAVEL", nome_setor="Vidas", ativo=True)


def _pessoa(papel: str, gerencia: Gerencia, **extra: Any):
    user = UsuarioFactory()
    com_papel(user, papel, gerencia, **extra)
    return user


@pytest.fixture
def outra_gerencia():
    return Gerencia.objects.create(nome="GERENCIA DE OUTRO SETOR", nome_setor="Fluir", ativo=True)


@pytest.fixture
def apoio(gerencia):
    """Quem cria em nome do coordenador."""
    return _pessoa("APOIO", gerencia)


@pytest.fixture
def responsavel(gerencia):
    return _pessoa("COORDENADOR", gerencia)


@pytest.fixture
def google() -> Iterator[MagicMock]:
    client = MagicMock()
    client.calendar_accessible.return_value = True
    with patch(
        "apps.core.services.gcal_client_factory.get_gcal_client_and_calendar_id",
        return_value=(client, "org@group.calendar.google.com"),
    ):
        yield client


def _evento(criador, responsavel, gerencia, *, fluxo="NAO_SUPER", **extra) -> Solicitacao:
    inicio = timezone.now() + timedelta(days=5)
    dados: dict[str, Any] = {
        "usuario": criador,
        "coordenador": responsavel,
        "municipio": MunicipioFactory(),
        "projeto": ProjetoFactory(fluxo=fluxo, gerencia=gerencia),
        "tipo_evento": TipoEventoFactory(nome="Reuniao Responsavel"),
        "inicio": inicio,
        "fim": inicio + timedelta(hours=2),
        "status": "aprovado",
        "gcal_status": "NONE",
        "external_event_id": None,
        **extra,
    }
    return SolicitacaoFactory(**dados)


def _cliente(user) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def _lista(user, **params) -> dict[int, dict[str, Any]]:
    response = _cliente(user).get("/api/solicitacoes/", {"page_size": 200, **params})
    assert response.status_code == 200, response.data
    return {r["id"]: r for r in response.data["results"]}


def _detalhe(user, sol):
    return _cliente(user).get(f"/api/solicitacoes/{sol.pk}/")


def _editar(user, sol, **campos):
    return _cliente(user).patch(f"/api/solicitacoes/{sol.pk}/", campos or {"observacoes": "mudou"}, format="json")


def _excluir(user, sol):
    return _cliente(user).delete(f"/api/solicitacoes/{sol.pk}/")


def test_responsavel_ve_na_lista_e_no_detalhe_edita_e_exclui(apoio, responsavel, gerencia):
    sol = _evento(apoio, responsavel, gerencia)

    for params in ({}, {"mine": "true"}):
        linha = _lista(responsavel, **params)[sol.pk]
        assert linha["pode_excluir"] is True
        assert linha["motivo_de_nao_excluir"] is None
    assert _detalhe(responsavel, sol).data["pode_excluir"] is True

    response = _editar(responsavel, sol)
    assert response.status_code == 200, response.data
    sol.refresh_from_db()
    assert sol.observacoes == "mudou"
    assert sol.usuario == apoio
    assert AuditLog.objects.filter(usuario=responsavel, action=AuditLog.Action.UPDATE).exists()

    assert _excluir(responsavel, sol).status_code == 204
    assert not Solicitacao.objects.filter(pk=sol.pk).exists()
    assert AuditLog.objects.filter(usuario=responsavel, action=AuditLog.Action.DELETE).exists()


@pytest.mark.parametrize("acao", [_editar, _excluir])
def test_quem_criou_nao_perde_nada(acao, apoio, responsavel, gerencia):
    sol = _evento(apoio, responsavel, gerencia)

    assert sol.pk in _lista(apoio, mine="true")
    assert acao(apoio, sol).status_code in (200, 204)


def _ja_decidido(sol) -> None:
    AuditLog.objects.create(
        usuario=sol.usuario,
        action=AuditLog.Action.APPROVE,
        model_name="Solicitacao",
        details={"solicitacao_id": sol.pk},
    )


# nome: (campos do evento, decisão registrada, status do PATCH, status do DELETE)
LIMITES: dict[str, tuple[dict[str, Any], bool, int, int]] = {
    "livre": ({}, False, 200, 204),
    # Desde 11/12/2026 o evento no Google se edita (fica com a atualização pendente); excluir segue com quem publica.
    "no_google": ({"gcal_status": "PUBLISHED", "external_event_id": "evt-r-1"}, False, 200, 400),
    "sincronizando": ({"gcal_status": "PENDING"}, False, 400, 400),
    "reprovado": ({"status": "reprovado"}, True, 400, 400),
    "decidido": ({}, True, 200, 400),
    "super_pendente": ({"fluxo": "SUPER", "status": "pendente"}, False, 200, 204),
    "pela_planilha": ({"publicado_fora_do_sistema": True}, False, 400, 400),
}


@pytest.mark.parametrize("ator", ["criou_e_responde", "so_responde"])
@pytest.mark.parametrize("caso", list(LIMITES))
def test_responsavel_tem_os_limites_de_quem_criou(caso, ator, apoio, responsavel, gerencia, google):
    """`criou_e_responde` é o coordenador que criou o próprio evento (a regra de antes, a régua)."""
    campos, decidido, status_editar, status_excluir = LIMITES[caso]
    criador = responsavel if ator == "criou_e_responde" else apoio
    sol = _evento(criador, responsavel, gerencia, **campos)
    if decidido:
        _ja_decidido(sol)
    assert _lista(responsavel)[sol.pk]["pode_excluir"] is (status_excluir == 204)

    assert _editar(responsavel, sol).status_code == status_editar
    assert _excluir(responsavel, sol).status_code == status_excluir
    google.delete.assert_not_called()


def test_mudanca_material_do_responsavel_na_super_volta_para_aprovacao(apoio, responsavel, gerencia):
    sol = _evento(apoio, responsavel, gerencia, fluxo="SUPER")

    inicio = sol.inicio + timedelta(days=1)
    response = _editar(responsavel, sol, inicio=inicio.isoformat(), fim=(inicio + timedelta(hours=2)).isoformat())

    assert response.status_code == 200, response.data
    sol.refresh_from_db()
    assert sol.status == "pendente"


def _ator_sem_o_poder(nome: str, sol: Solicitacao, gerencia: Gerencia):
    if nome == "outro_coordenador":
        return _pessoa("COORDENADOR", gerencia)
    if nome == "coordenador_alem_do_responsavel":
        user = _pessoa("COORDENADOR", gerencia)
        Participation.objects.create(solicitacao=sol, usuario=user, role="COORD_ACOMPANHA")
        return user
    if nome == "responsavel_de_outro_evento":
        user = _pessoa("COORDENADOR", gerencia)
        _evento(sol.usuario, user, gerencia)
        return user
    if nome == "formador_do_evento":
        user = _pessoa("FORMADOR", gerencia)
        Participation.objects.create(solicitacao=sol, usuario=user, role="FORMADOR")
        return user
    # Os dois são a FK `coordenador` do evento, mas sem a capacidade de editar.
    if nome == "responsavel_so_formador":
        user = _pessoa("FORMADOR", gerencia)
    elif nome == "responsavel_com_vinculo_encerrado":
        user = _pessoa("COORDENADOR", gerencia, valid_to=date(2001, 1, 1))
    else:
        raise AssertionError(nome)
    sol.coordenador = user
    sol.save(update_fields=["coordenador"])
    return user


@pytest.mark.parametrize(
    "nome",
    [
        "outro_coordenador",
        "coordenador_alem_do_responsavel",
        "responsavel_de_outro_evento",
        "formador_do_evento",
        "responsavel_so_formador",
        "responsavel_com_vinculo_encerrado",
    ],
)
def test_quem_nao_e_o_responsavel_com_a_capacidade_nao_ganha_nada(nome, apoio, responsavel, gerencia):
    sol = _evento(apoio, responsavel, gerencia)
    quem = _ator_sem_o_poder(nome, sol, gerencia)

    assert sol.pk not in _lista(quem)
    assert sol.pk not in _lista(quem, mine="true")
    assert _detalhe(quem, sol).status_code == 404
    assert _editar(quem, sol).status_code == 404
    assert _excluir(quem, sol).status_code == 404
    sol.refresh_from_db()
    assert sol.observacoes != "mudou"


def test_responsavel_sem_a_capacidade_que_ja_via_nao_edita(apoio, gerencia):
    """A EQUIPE do Controle vê tudo e exclui pela regra dela; ser o responsável não lhe dá a edição."""
    user = UsuarioFactory()
    com_pacote_do_controle(user)
    sol = _evento(apoio, user, gerencia)

    assert sol.pk not in _lista(user, mine="true")
    assert _editar(user, sol).status_code == 403


def test_trocar_o_responsavel_passa_o_poder(apoio, responsavel, gerencia):
    sol = _evento(apoio, responsavel, gerencia)
    novo = _pessoa("COORDENADOR", gerencia)

    assert _editar(apoio, sol, coordenador=novo.pk).status_code == 200

    assert _detalhe(responsavel, sol).status_code == 404
    assert _editar(novo, sol).status_code == 200


def _criar_pelo_dat(gerencia: Gerencia, coordenador) -> Solicitacao:
    """O DAT cria pela API nomeando `coordenador`: quem tem alcance global pode nomear qualquer pessoa."""
    dat = UsuarioFactory()
    com_pacote_do_dat(dat)
    inicio = timezone.now() + timedelta(days=5)
    payload = {
        "municipio": MunicipioFactory().pk,
        "projeto": ProjetoFactory(fluxo="NAO_SUPER", gerencia=gerencia).pk,
        "tipo_evento": TipoEventoFactory(nome="Reuniao Responsavel").pk,
        "inicio": inicio.isoformat(),
        "fim": (inicio + timedelta(hours=2)).isoformat(),
        "coordenador": coordenador.pk,
        "coordenador_acompanha": False,
        "pretende_avaliar_formador": False,
        "extra_participants": {"formador_ids": [_pessoa("FORMADOR", gerencia).pk]},
    }
    response = _cliente(dat).post("/api/solicitacoes/", payload, format="json")
    assert response.status_code == 201, response.data
    return Solicitacao.objects.get(pk=response.data["id"])


@pytest.mark.parametrize("papel", ["COORDENADOR", "GERENTE", "APOIO"])
def test_nomeado_pelo_dat_que_nao_e_do_setor_nao_ganha_nada(papel, gerencia, outra_gerencia):
    quem = _pessoa(papel, outra_gerencia)
    sol = _criar_pelo_dat(gerencia, quem)

    assert sol.coordenador == quem  # a criação aceita o nome
    assert sol.pk not in _lista(quem)
    assert sol.pk not in _lista(quem, mine="true")
    assert _detalhe(quem, sol).status_code == 404
    assert _editar(quem, sol).status_code == 404
    assert _excluir(quem, sol).status_code == 404
    assert Solicitacao.objects.filter(pk=sol.pk).exclude(observacoes="mudou").exists()
    assert _cliente(quem).get("/api/stats/home/").data["my_requests"] == 0


def test_coordenador_do_setor_nomeado_pelo_dat_ganha(gerencia, responsavel):
    sol = _criar_pelo_dat(gerencia, responsavel)

    assert sol.pk in _lista(responsavel, mine="true")
    assert _editar(responsavel, sol).status_code == 200
    assert _excluir(responsavel, sol).status_code == 204


def test_apoio_do_setor_nomeado_responsavel_nao_ganha_a_edicao(gerencia):
    """Só o COORDENADOR é responsável: o Apoio do setor segue vendo o aprovado, sem editar nem excluir."""
    quem = _pessoa("APOIO", gerencia)
    sol = _criar_pelo_dat(gerencia, quem)

    assert sol.pk not in _lista(quem, mine="true")
    assert _lista(quem)[sol.pk]["pode_excluir"] is False
    assert _editar(quem, sol).status_code == 403
    assert _excluir(quem, sol).status_code == 403


def test_coordenador_que_mudou_de_setor_perde(apoio, responsavel, gerencia, outra_gerencia):
    sol = _evento(apoio, responsavel, gerencia)
    assert _detalhe(responsavel, sol).status_code == 200

    for vinculo in EquipeGerencia.objects.filter(usuario=responsavel, gerencia=gerencia):
        vinculo.valid_to = date(2001, 1, 1)
        vinculo.save()
    com_papel(responsavel, "COORDENADOR", outra_gerencia)  # segue com a capacidade, pelo setor novo

    assert sol.pk not in _lista(responsavel)
    assert sol.pk not in _lista(responsavel, mine="true")
    assert _detalhe(responsavel, sol).status_code == 404
    assert _editar(responsavel, sol).status_code == 404
    assert _excluir(responsavel, sol).status_code == 404


def test_coordenador_de_dois_setores_mantem(apoio, responsavel, gerencia, outra_gerencia):
    com_papel(responsavel, "COORDENADOR", outra_gerencia)
    sol = _evento(apoio, responsavel, gerencia)

    assert sol.pk in _lista(responsavel, mine="true")
    assert _editar(responsavel, sol).status_code == 200


def test_card_da_home_conta_as_mesmas_da_lista(apoio, responsavel, gerencia):
    _evento(apoio, responsavel, gerencia)
    _evento(responsavel, responsavel, gerencia)

    response = _cliente(responsavel).get("/api/stats/home/")

    assert response.status_code == 200, response.data
    assert response.data["my_requests"] == len(_lista(responsavel, mine="true")) == 2
