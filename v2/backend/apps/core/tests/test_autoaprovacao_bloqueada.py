"""
PR B1 — bloqueio de autoaprovação (PA-02, adendo de segregação).

Quem criou a solicitação (`Solicitacao.usuario`) e o coordenador responsável dela (a FK
`coordenador`, decisão de Matheus de 14/12/2026) não a aprovam nem reprovam, de qualquer setor.
A trava vive no SERVICE (`services/solicitacao_approval.py`), depois do
`select_for_update` e antes do check de status — fora do alcance de corrida.

- approve/reject de quem criou ou do responsável → 403 `self_approval_forbidden`; nada muda, nenhum AuditLog.
- lote: o item próprio vai para `errors[]` com o código; o resto do lote segue.
- superuser pode (break-glass), e o AuditLog marca `details.autoaprovacao = true`.
- toda decisão grava `details.autoridade` (base da autoridade do ator).
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false, reportUnusedFunction=false

from __future__ import annotations

import logging
from datetime import timedelta

from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

import pytest

from apps.core.models import AuditLog, EquipeGerencia, Gerencia, Solicitacao, Usuario
from apps.core.tests.factories import (
    MunicipioFactory,
    ProjetoFactory,
    SolicitacaoFactory,
    TipoEventoFactory,
    UsuarioFactory,
    com_pacote_do_dat,
    com_papel,
)

pytestmark = pytest.mark.django_db

_SERVICE_LOGGER = "apps.core.services.solicitacao_approval"


@pytest.fixture(autouse=True)
def _clear_rbac_cache(db):
    cache.clear()
    yield
    cache.clear()


def _g1() -> Gerencia:
    g1, _ = Gerencia.objects.get_or_create(nome="SUPERINTENDENCIA", defaults={"nome_setor": "Super"})
    return g1


@pytest.fixture
def aprovadora() -> Usuario:
    """GERENTE vigente na SUPERINTENDENCIA, sem grupos."""
    user = UsuarioFactory()
    EquipeGerencia.objects.create(usuario=user, gerencia=_g1(), papel="GERENTE")
    return user


def _pendente(dono: Usuario, responsavel: Usuario | None = None, gerencia: Gerencia | None = None) -> Solicitacao:
    """SUPER da SUPERINTENDENCIA, sem outra `gerencia`: no escopo da aprovadora (regra do dono, 30/09)."""
    inicio = timezone.now() + timedelta(days=5)
    return SolicitacaoFactory(
        usuario=dono,
        coordenador=responsavel,
        projeto=ProjetoFactory(fluxo="SUPER", gerencia=gerencia or _g1()),
        municipio=MunicipioFactory(),
        tipo_evento=TipoEventoFactory(nome="Formação B1 auto"),
        inicio=inicio,
        fim=inicio + timedelta(hours=2),
        status="pendente",
    )


def _client(user: Usuario) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def _audit(sol: Solicitacao) -> list[AuditLog]:
    return list(AuditLog.objects.filter(model_name="Solicitacao", details__solicitacao_id=sol.id))


def _recusa(verbo: str) -> str:
    return (
        f"Você não pode {verbo} a solicitação que você criou ou em que é o coordenador responsável. "
        "Outra pessoa aprovadora precisa decidir."
    )


# =============================================================================
# Decisão individual
# =============================================================================


@pytest.mark.parametrize(
    ("acao", "verbo"),
    [("approve", "aprovar"), ("reject", "reprovar")],
)
def test_decidir_a_propria_da_403_e_nada_muda(aprovadora, acao, verbo):
    propria = _pendente(aprovadora)

    resp = _client(aprovadora).patch(f"/api/solicitacoes/{propria.id}/{acao}/", {"reason": "x"}, format="json")

    assert resp.status_code == 403, resp.content
    body = resp.json()
    assert body["code"] == "self_approval_forbidden"
    assert body["detail"] == _recusa(verbo)
    propria.refresh_from_db()
    assert propria.status == "pendente"
    assert _audit(propria) == []


def test_bloqueio_emite_warning_sem_username(aprovadora, caplog):
    propria = _pendente(aprovadora)

    with caplog.at_level(logging.WARNING, logger=_SERVICE_LOGGER):
        _client(aprovadora).patch(f"/api/solicitacoes/{propria.id}/approve/", format="json")

    registros = [r for r in caplog.records if r.getMessage() == "solicitacao_self_decision_blocked"]
    assert len(registros) == 1
    assert registros[0].user_id == aprovadora.pk
    assert registros[0].solicitacao_id == propria.id
    assert not hasattr(registros[0], "username")


def test_decidir_a_alheia_grava_autoridade(aprovadora):
    alheia = _pendente(UsuarioFactory(groups=["Coordenador"]))

    resp = _client(aprovadora).patch(f"/api/solicitacoes/{alheia.id}/approve/", format="json")

    assert resp.status_code == 200, resp.content
    (log,) = _audit(alheia)
    assert log.details["autoridade"] == "gerente_superintendencia"
    assert "autoaprovacao" not in log.details


def test_logs_de_decisao_nao_levam_username(aprovadora, caplog):
    """Username é o CPF em produção: o log estruturado usa só `user_id`."""
    alheia = _pendente(UsuarioFactory(groups=["Coordenador"]))

    with caplog.at_level(logging.INFO, logger=_SERVICE_LOGGER):
        _client(aprovadora).patch(f"/api/solicitacoes/{alheia.id}/approve/", format="json")

    registros = [r for r in caplog.records if r.getMessage() == "solicitacao_approved"]
    assert len(registros) == 1
    assert registros[0].user_id == aprovadora.pk
    assert not hasattr(registros[0], "username")


@pytest.mark.parametrize("acao", ["approve", "reject"])
def test_superuser_decide_a_propria_e_fica_marcado(acao):
    superuser = UsuarioFactory(superuser=True)
    propria = _pendente(superuser)

    resp = _client(superuser).patch(f"/api/solicitacoes/{propria.id}/{acao}/", {"reason": "x"}, format="json")

    assert resp.status_code == 200, resp.content
    (log,) = _audit(propria)
    assert log.details["autoaprovacao"] is True
    assert log.details["autoridade"] == "superuser"


# =============================================================================
# Lote
# =============================================================================


@pytest.mark.parametrize(
    ("url", "contador", "status_final"),
    [
        ("/api/solicitacoes/batch-approve/", "approved", "aprovado"),
        ("/api/solicitacoes/batch-reject/", "rejected", "reprovado"),
    ],
)
def test_lote_com_propria_e_alheia(aprovadora, url, contador, status_final):
    propria = _pendente(aprovadora)
    alheia = _pendente(UsuarioFactory(groups=["Coordenador"]))

    resp = _client(aprovadora).post(
        url, {"ids": [propria.id, alheia.id], "justificativa": "Motivo de teste."}, format="json"
    )

    assert resp.status_code == 200, resp.content
    body = resp.json()
    assert body[contador] == 1
    erros = [e for e in body["errors"] if e["id"] == propria.id]
    assert len(erros) == 1
    assert erros[0]["code"] == "self_approval_forbidden"
    propria.refresh_from_db()
    alheia.refresh_from_db()
    assert propria.status == "pendente"
    assert alheia.status == status_final
    assert _audit(propria) == []
    (log,) = _audit(alheia)
    assert log.details["autoridade"] == "gerente_superintendencia"


def test_superuser_aprova_a_propria_em_lote_e_fica_marcado():
    superuser = UsuarioFactory(superuser=True)
    propria = _pendente(superuser)

    resp = _client(superuser).post("/api/solicitacoes/batch-approve/", {"ids": [propria.id]}, format="json")

    assert resp.status_code == 200, resp.content
    assert resp.json()["approved"] == 1
    (log,) = _audit(propria)
    assert log.details["autoaprovacao"] is True
    assert log.details["autoridade"] == "superuser"


# =============================================================================
# Coordenador responsável (FK `coordenador`)
# =============================================================================


@pytest.fixture(params=["gerente_superintendencia", "dat"])
def nomeada(request) -> tuple[Usuario, Gerencia]:
    """(aprovadora que é a responsável, gerência do projeto). A do DAT não tem papel nessa gerência."""
    if request.param == "gerente_superintendencia":
        return request.getfixturevalue("aprovadora"), _g1()
    dat = UsuarioFactory()
    com_pacote_do_dat(dat)
    return dat, Gerencia.objects.create(nome="GERENCIA DE OUTRO SETOR", nome_setor="Fluir")


@pytest.mark.parametrize(("acao", "verbo"), [("approve", "aprovar"), ("reject", "reprovar")])
def test_responsavel_nao_decide_o_evento_criado_em_nome_dele(nomeada, acao, verbo):
    user, gerencia = nomeada
    em_nome_dela = _pendente(UsuarioFactory(), responsavel=user, gerencia=gerencia)

    resp = _client(user).patch(f"/api/solicitacoes/{em_nome_dela.id}/{acao}/", {"reason": "x"}, format="json")

    assert resp.status_code == 403, resp.content
    assert resp.json()["code"] == "self_approval_forbidden"
    assert resp.json()["detail"] == _recusa(verbo)
    em_nome_dela.refresh_from_db()
    assert em_nome_dela.status == "pendente"
    assert _audit(em_nome_dela) == []


@pytest.mark.parametrize(
    ("url", "contador", "status_final"),
    [
        ("/api/solicitacoes/batch-approve/", "approved", "aprovado"),
        ("/api/solicitacoes/batch-reject/", "rejected", "reprovado"),
    ],
)
def test_lote_recusa_a_do_responsavel_e_segue(nomeada, url, contador, status_final):
    user, gerencia = nomeada
    em_nome_dela = _pendente(UsuarioFactory(), responsavel=user, gerencia=gerencia)
    alheia = _pendente(UsuarioFactory(), responsavel=UsuarioFactory(), gerencia=gerencia)

    resp = _client(user).post(
        url, {"ids": [em_nome_dela.id, alheia.id], "justificativa": "Motivo de teste."}, format="json"
    )

    assert resp.status_code == 200, resp.content
    assert resp.json()[contador] == 1
    assert [(e["id"], e["code"]) for e in resp.json()["errors"]] == [(em_nome_dela.id, "self_approval_forbidden")]
    em_nome_dela.refresh_from_db()
    alheia.refresh_from_db()
    assert em_nome_dela.status == "pendente"
    assert alheia.status == status_final
    assert _audit(em_nome_dela) == []


def test_lista_marca_e_card_da_home_nao_conta_a_do_responsavel(nomeada):
    user, gerencia = nomeada
    em_nome_dela = _pendente(UsuarioFactory(), responsavel=user, gerencia=gerencia)
    alheia = _pendente(UsuarioFactory(), gerencia=gerencia)

    lista = _client(user).get("/api/solicitacoes/", {"status": "pendente", "page_size": 200})
    marcas = {r["id"]: r["decisao_impedida"] for r in lista.json()["results"]}

    assert marcas[em_nome_dela.id] == "propria"
    assert marcas[alheia.id] is None
    assert _client(user).get("/api/stats/home/").json()["pending_approvals"] == 1


@pytest.mark.parametrize(("acao", "status_final"), [("approve", "aprovado"), ("reject", "reprovado")])
def test_outra_aprovadora_decide_a_do_responsavel(aprovadora, acao, status_final):
    dat = UsuarioFactory()
    com_pacote_do_dat(dat)
    em_nome_dela = _pendente(UsuarioFactory(), responsavel=aprovadora)

    resp = _client(dat).patch(f"/api/solicitacoes/{em_nome_dela.id}/{acao}/", {"reason": "x"}, format="json")

    assert resp.status_code == 200, resp.content
    em_nome_dela.refresh_from_db()
    assert em_nome_dela.status == status_final
    (log,) = _audit(em_nome_dela)
    assert "autoaprovacao" not in log.details


def test_quem_criou_segue_recusado_com_outro_responsavel(aprovadora):
    propria = _pendente(aprovadora, responsavel=UsuarioFactory())

    resp = _client(aprovadora).patch(f"/api/solicitacoes/{propria.id}/approve/", format="json")

    assert resp.status_code == 403, resp.content
    assert resp.json()["code"] == "self_approval_forbidden"
    assert _audit(propria) == []


@pytest.mark.parametrize("lote", [False, True], ids=["individual", "lote"])
def test_superuser_responsavel_decide_e_fica_marcado(lote):
    superuser = UsuarioFactory(superuser=True)
    em_nome_dele = _pendente(UsuarioFactory(), responsavel=superuser)

    if lote:
        resp = _client(superuser).post("/api/solicitacoes/batch-approve/", {"ids": [em_nome_dele.id]}, format="json")
    else:
        resp = _client(superuser).patch(f"/api/solicitacoes/{em_nome_dele.id}/approve/", format="json")

    assert resp.status_code == 200, resp.content
    (log,) = _audit(em_nome_dele)
    assert log.details["autoaprovacao"] is True


def test_responsavel_que_passa_o_evento_a_outro_segue_sem_decidir():
    """Tirar-se de responsável para aprovar cai em "quem editou não decide"."""
    dat = UsuarioFactory()
    com_pacote_do_dat(dat)
    gerencia = _g1()
    outro = UsuarioFactory()
    com_papel(outro, "COORDENADOR", gerencia)
    sol = _pendente(UsuarioFactory(), responsavel=dat)

    editou = _client(dat).patch(f"/api/solicitacoes/{sol.id}/", {"coordenador": outro.id}, format="json")
    assert editou.status_code == 200, editou.content

    resp = _client(dat).patch(f"/api/solicitacoes/{sol.id}/approve/", format="json")

    assert resp.status_code == 403, resp.content
    assert resp.json()["code"] == "edited_by_approver_forbidden"
    sol.refresh_from_db()
    assert sol.status == "pendente"
