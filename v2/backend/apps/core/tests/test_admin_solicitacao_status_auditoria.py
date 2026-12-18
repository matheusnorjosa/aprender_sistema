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

import pytest

from apps.core.models import AuditLog, Solicitacao
from apps.core.services.solicitacao_exclusao import ids_ja_decididas
from apps.core.tests.factories import SolicitacaoFactory, UsuarioFactory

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
