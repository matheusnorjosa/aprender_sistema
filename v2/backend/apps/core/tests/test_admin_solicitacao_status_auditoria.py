"""
Mudar o `status` da Solicitação pelo Django admin deixa registro (PA-05).

O admin é a saída de emergência do superusuário e fica liberado, mas editava o `status` sem deixar
rastro no AuditLog do sistema (sobrava só o `LogEntry` genérico do Django). O registro é um `UPDATE`
com `changed_fields.status` (antes e depois) e `via="django_admin"`, na mesma transação da mudança.

Não é `APPROVE` nem `REJECT`: esses valem como decisão de pessoa (`ids_ja_decididas`, que trava o
Excluir, e os contadores de aprovação). Mudar só outro campo não grava nada.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportMissingTypeStubs=false, reportIndexIssue=false

from __future__ import annotations

from django.forms import MultiWidget
from django.test import Client
from rest_framework.test import APIClient

import pytest

from apps.core.models import AuditLog, Solicitacao
from apps.core.services.solicitacao_exclusao import ids_ja_decididas
from apps.core.tests.factories import ProjetoFactory, SolicitacaoFactory, UsuarioFactory

pytestmark = pytest.mark.django_db


@pytest.fixture
def admin_client() -> tuple[Client, object]:
    superuser = UsuarioFactory(is_superuser=True, is_staff=True)
    client = Client()
    client.force_login(superuser)
    return client, superuser


def _salvar_no_admin(client: Client, sol: Solicitacao, **mudancas) -> int:
    """Abre a tela de edição do admin, reaproveita os valores do form e salva com `mudancas` por cima."""
    url = f"/admin/core/solicitacao/{sol.pk}/change/"
    form = client.get(url).context["adminform"].form
    dados = {}
    for nome, campo in form.fields.items():
        valor = form[nome].value()
        if valor is None:
            continue
        if isinstance(campo.widget, MultiWidget):  # data e hora vêm em dois inputs
            for i, parte in enumerate(campo.widget.decompress(valor)):
                dados[f"{nome}_{i}"] = "" if parte is None else parte
        else:
            dados[nome] = valor
    dados.update(mudancas)
    return client.post(url, dados).status_code


def _auditorias_da(sol: Solicitacao):
    return AuditLog.objects.filter(model_name="Solicitacao", details__solicitacao_id=sol.pk)


def test_mudar_status_no_admin_grava_auditoria_de_update(admin_client):
    client, superuser = admin_client
    sol = SolicitacaoFactory(status=Solicitacao.Status.PENDENTE)

    assert _salvar_no_admin(client, sol, status=Solicitacao.Status.APROVADO) == 302

    sol.refresh_from_db()
    assert sol.status == Solicitacao.Status.APROVADO
    log = _auditorias_da(sol).get()  # exatamente um
    assert log.action == AuditLog.Action.UPDATE
    assert log.usuario_id == superuser.pk
    assert log.details["via"] == "django_admin"
    assert log.details["changed_fields"] == {"status": {"old": "pendente", "new": "aprovado"}}
    # Registro da mudança, não decisão de pessoa: continua excluível pela regra do Excluir.
    assert ids_ja_decididas([sol.pk]) == set()


def test_mudar_outro_campo_no_admin_nao_grava_auditoria(admin_client):
    client, _ = admin_client
    sol = SolicitacaoFactory(status=Solicitacao.Status.PENDENTE, observacoes="antes")

    assert _salvar_no_admin(client, sol, observacoes="depois") == 302

    sol.refresh_from_db()
    assert sol.observacoes == "depois"
    assert not _auditorias_da(sol).exists()


# ----------------------------------------------------------------------------------------------------------
# A SUPER que sai de `aprovado` pelo admin, e o Excluir pelo admin (sugestões da auditoria de 08/12/2026)
# ----------------------------------------------------------------------------------------------------------


def _super(status: str, **campos) -> Solicitacao:
    return SolicitacaoFactory(projeto=ProjetoFactory(fluxo="SUPER"), status=status, **campos)


def test_tirar_super_de_aprovado_no_admin_deixa_a_prova_e_o_excluir_recusa(admin_client):
    """Aprovada sem `APPROVE` (carga antiga, data-fix) e devolvida a `pendente` pelo admin: sem a marca, ela voltava a
    ser excluível pela API. A edição pela API já grava `aprovada_como_super`; o admin passa a gravar também."""
    client, _ = admin_client
    sol = _super(Solicitacao.Status.APROVADO)

    assert _salvar_no_admin(client, sol, status=Solicitacao.Status.PENDENTE) == 302

    log = _auditorias_da(sol).get()
    assert log.details["aprovada_como_super"] is True
    assert ids_ja_decididas([sol.pk]) == {sol.pk}
    api = APIClient()
    api.force_authenticate(sol.usuario)
    resp = api.delete(f"/api/solicitacoes/{sol.pk}/")
    assert resp.status_code == 400, getattr(resp, "data", None)
    assert Solicitacao.objects.filter(pk=sol.pk).exists()


@pytest.mark.parametrize(
    ("fluxo", "antes", "depois"),
    [
        ("NAO_SUPER", Solicitacao.Status.APROVADO, Solicitacao.Status.PENDENTE),  # não é SUPER
        ("SUPER", Solicitacao.Status.PENDENTE, Solicitacao.Status.APROVADO),  # não saiu de aprovado
        ("SUPER", Solicitacao.Status.PENDENTE, Solicitacao.Status.REPROVADO),
    ],
)
def test_so_a_super_que_sai_de_aprovado_ganha_a_marca(admin_client, fluxo, antes, depois):
    client, _ = admin_client
    sol = SolicitacaoFactory(projeto=ProjetoFactory(fluxo=fluxo), status=antes)

    assert _salvar_no_admin(client, sol, status=depois) == 302

    assert "aprovada_como_super" not in _auditorias_da(sol).get().details
    assert ids_ja_decididas([sol.pk]) == set()


def test_excluir_no_admin_grava_auditoria_de_delete(admin_client):
    """Sem o registro a carga da virada recriava o evento apagado: ela lê `solicitacao_data.external_hash`."""
    client, superuser = admin_client
    sol = SolicitacaoFactory(status=Solicitacao.Status.PENDENTE, external_hash="hash-admin-1")

    resp = client.post(f"/admin/core/solicitacao/{sol.pk}/delete/", {"post": "yes"})

    assert resp.status_code == 302
    assert not Solicitacao.objects.filter(pk=sol.pk).exists()
    log = AuditLog.objects.get(model_name="Solicitacao", action=AuditLog.Action.DELETE)
    assert log.usuario_id == superuser.pk
    assert log.details["via"] == "django_admin"
    assert log.details["solicitacao_id"] == sol.pk
    retrato = log.details["solicitacao_data"]
    assert retrato["id"] == sol.pk
    assert retrato["external_hash"] == "hash-admin-1"
    assert retrato["status"] == "pendente"


def test_excluir_em_massa_no_admin_grava_uma_auditoria_por_linha(admin_client):
    client, _ = admin_client
    a = SolicitacaoFactory(status=Solicitacao.Status.PENDENTE, external_hash="hash-massa-a")
    b = SolicitacaoFactory(status=Solicitacao.Status.PENDENTE, external_hash="hash-massa-b")
    fica = SolicitacaoFactory(status=Solicitacao.Status.PENDENTE, external_hash="hash-fica")

    resp = client.post(
        "/admin/core/solicitacao/",
        {"action": "delete_selected", "_selected_action": [a.pk, b.pk], "post": "yes"},
    )

    assert resp.status_code == 302
    assert Solicitacao.objects.filter(pk=fica.pk).exists()
    assert not Solicitacao.objects.filter(pk__in=[a.pk, b.pk]).exists()
    hashes = {
        log.details["solicitacao_data"]["external_hash"]
        for log in AuditLog.objects.filter(model_name="Solicitacao", action=AuditLog.Action.DELETE)
    }
    assert hashes == {"hash-massa-a", "hash-massa-b"}
