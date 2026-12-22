"""
Corrida do Excluir com a decisão de outra pessoa (auditoria de 08/12/2026, C1).

O `perform_destroy` checava `status` e "já decidida" sem trava e só depois travava a linha, relendo apenas os
campos do Google. Uma aprovação (ou reprovação) que commitava nesse intervalo era apagada junto com o registro da
decisão, contra a regra "já decidida não se exclui". Agora a decisão é relida sob a trava, no mesmo atomic do DELETE.

Sem threads: o gancho em `ids_ja_decididas` (a checagem sem trava) responde o estado de ANTES e, na sequência,
faz a decisão pela API, como se outra pessoa tivesse decidido no intervalo entre a checagem e a trava.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false, reportUnknownLambdaType=false

from __future__ import annotations

from datetime import datetime, timedelta
from unittest.mock import MagicMock, patch

from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

import pytest

from apps.core.models import AuditLog, Participation, Solicitacao
from apps.core.services.solicitacao_exclusao import ids_ja_decididas as ids_ja_decididas_real
from apps.core.services.solicitacao_exclusao import motivo_da_decisao_agora
from apps.core.tests.factories import (
    GerenciaFactory,
    MunicipioFactory,
    ProjetoFactory,
    SolicitacaoFactory,
    TipoEventoFactory,
    UsuarioFactory,
    liberar_par,
)
from apps.core.views_solicitacao import SolicitacaoViewSet

pytestmark = pytest.mark.django_db


@pytest.fixture
def gerencia():
    return GerenciaFactory()


@pytest.fixture
def coordenador(gerencia):
    return UsuarioFactory(groups=["Coordenador"], groups__gerencia=gerencia)


@pytest.fixture
def aprovador():
    return UsuarioFactory(is_superuser=True, is_staff=True)


@pytest.fixture
def municipio():
    return MunicipioFactory(nome="Municipio Corrida", uf="CE", ativo=True)


def _pendente(coordenador, municipio, fluxo, gerencia=None, sufixo=""):
    """SUPER usa a gerência padrão da fábrica (só vale na Superintendência); NAO_SUPER, a do coordenador.
    `sufixo` separa o projeto (o nome é único) quando o teste cria mais de uma solicitação do mesmo fluxo."""
    projeto = ProjetoFactory(nome=f"Projeto Corrida {fluxo}{sufixo}", fluxo=fluxo, gerencia=gerencia)
    liberar_par(municipio, projeto)
    inicio = (timezone.now() + timedelta(days=10)).replace(hour=12, minute=0, second=0, microsecond=0)
    sol = SolicitacaoFactory(
        usuario=coordenador,
        coordenador=coordenador,
        municipio=municipio,
        projeto=projeto,
        tipo_evento=TipoEventoFactory(nome="Formacao Corrida"),
        inicio=inicio,
        fim=inicio + timedelta(hours=3),
        status="pendente",
    )
    Participation.objects.create(solicitacao=sol, usuario=coordenador, role="COORDENADOR")
    formador = UsuarioFactory(groups=["Formador"], groups__gerencia=projeto.gerencia)
    Participation.objects.create(solicitacao=sol, usuario=formador, role="FORMADOR")
    return sol


def _client(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


def _decisao_no_intervalo(decidir):
    """Gancho: a 1ª chamada de `ids_ja_decididas` (a sem trava) devolve o estado de antes e depois `decidir()`."""
    chamadas = []

    def checagem_e_decisao(ids):
        antes = ids_ja_decididas_real(ids)
        chamadas.append(1)
        if len(chamadas) == 1:
            decidir()
        return antes

    return patch("apps.core.views_solicitacao.ids_ja_decididas", side_effect=checagem_e_decisao)


def test_aprovacao_no_intervalo_nao_e_apagada(coordenador, aprovador, municipio):
    sol = _pendente(coordenador, municipio, "SUPER")

    def aprovar():
        resp = _client(aprovador).patch(f"/api/solicitacoes/{sol.id}/approve/", {}, format="json")
        assert resp.status_code == 200, resp.data

    with _decisao_no_intervalo(aprovar):
        resp = _client(coordenador).delete(f"/api/solicitacoes/{sol.id}/")

    assert resp.status_code == 400, resp.data
    sol.refresh_from_db()  # a linha continua, com a decisão
    assert sol.status == "aprovado"
    assert AuditLog.objects.filter(action="APPROVE", details__solicitacao_id=sol.id).exists()
    assert not AuditLog.objects.filter(action="DELETE", model_name="Solicitacao").exists()


def test_reprovacao_no_intervalo_nao_e_apagada(coordenador, aprovador, municipio, gerencia):
    sol = _pendente(coordenador, municipio, "NAO_SUPER", gerencia)

    def reprovar():
        resp = _client(aprovador).patch(
            f"/api/solicitacoes/{sol.id}/reject/", {"justificativa": "Sem vaga na agenda."}, format="json"
        )
        assert resp.status_code == 200, resp.data

    with _decisao_no_intervalo(reprovar):
        resp = _client(coordenador).delete(f"/api/solicitacoes/{sol.id}/")

    assert resp.status_code == 400, resp.data
    sol.refresh_from_db()
    assert sol.status == "reprovado"
    assert AuditLog.objects.filter(action="REJECT", details__solicitacao_id=sol.id).exists()
    assert not AuditLog.objects.filter(action="DELETE", model_name="Solicitacao").exists()


def test_sem_decisao_no_intervalo_a_pendente_continua_excluivel(coordenador, municipio):
    """Controle: a releitura sob trava não pode barrar o Excluir comum."""
    sol = _pendente(coordenador, municipio, "SUPER")

    resp = _client(coordenador).delete(f"/api/solicitacoes/{sol.id}/")

    assert resp.status_code == 204, getattr(resp, "data", None)
    assert not Solicitacao.objects.filter(pk=sol.pk).exists()


# ----------------------------------------------------------------------------------------------------------
# Ajustes da revisão independente de 18/12 (C-1 e C-3)
# ----------------------------------------------------------------------------------------------------------


def test_outro_excluir_ja_apagou_a_linha_nao_grava_segundo_delete(coordenador, municipio):
    """C-3: duas exclusões ao mesmo tempo. A segunda acha a linha já apagada: nada a apagar e nada a auditar de novo."""
    sol = _pendente(coordenador, municipio, "SUPER")

    def outro_excluir_apaga():
        Solicitacao.objects.filter(pk=sol.pk).delete()

    with _decisao_no_intervalo(outro_excluir_apaga):
        resp = _client(coordenador).delete(f"/api/solicitacoes/{sol.id}/")

    assert resp.status_code == 204, getattr(resp, "data", None)
    assert not AuditLog.objects.filter(action="DELETE", model_name="Solicitacao").exists()


def test_decisao_no_intervalo_recusa_antes_de_chamar_o_google(coordenador, aprovador, municipio):
    """C-1: evento já no Google (ERROR com id) e a aprovação chega antes da chamada ao Google: recusa sem tocar nele."""
    sol = _pendente(coordenador, municipio, "SUPER")
    Solicitacao.objects.filter(pk=sol.pk).update(gcal_status="ERROR", external_event_id="evt-corrida-1")
    quem_exclui = UsuarioFactory(is_superuser=True, is_staff=True)

    def aprovar():
        outro = UsuarioFactory(is_superuser=True, is_staff=True)  # quem criou não aprova a própria; superuser decide
        resp = _client(outro).patch(f"/api/solicitacoes/{sol.id}/approve/", {}, format="json")
        assert resp.status_code == 200, resp.data

    google = MagicMock()
    google.calendar_accessible.return_value = True
    with (
        patch(
            "apps.core.services.gcal_client_factory.get_gcal_client_and_calendar_id",
            return_value=(google, "org@group.calendar.google.com"),
        ),
        patch(
            "apps.core.services.gcal.sync._retry_with_circuit_breaker",
            side_effect=lambda func, operation_name=None: func(),
        ),
        _decisao_no_intervalo(aprovar),
    ):
        resp = _client(quem_exclui).delete(f"/api/solicitacoes/{sol.id}/")

    assert resp.status_code == 400, resp.data
    assert not google.delete.called  # o Google não foi chamado: o evento continua lá
    sol.refresh_from_db()
    assert sol.status == "aprovado"
    assert not AuditLog.objects.filter(action="DELETE", model_name="Solicitacao").exists()


# ----------------------------------------------------------------------------------------------------------
# Achados da revisão independente de 18/12 (C-4, C-5, T1, T2, T5) e o lado oposto da corrida
# ----------------------------------------------------------------------------------------------------------


def _texto(resp):
    """O corpo do 400/404 como texto, qualquer que seja o formato do erro."""
    return str(resp.data)


def _motivo(sol) -> str:
    """O texto da recusa (`motivo_da_decisao_agora`), garantindo que houve recusa."""
    motivo = motivo_da_decisao_agora(sol)
    assert motivo is not None
    return motivo


def _auditar(sol, action, usuario):
    AuditLog.objects.create(
        usuario=usuario, action=action, model_name="Solicitacao", details={"solicitacao_id": sol.id}
    )


def test_retrato_do_delete_vem_da_linha_travada(coordenador, municipio):
    """C-4: o AuditLog(DELETE) guarda o estado da linha travada, não o da leitura sem trava. Alguém remarca o
    evento entre a checagem e a trava: a trilha de quem excluiu tem de dizer o horário que foi apagado."""
    sol = _pendente(coordenador, municipio, "SUPER")
    novo_inicio = sol.inicio + timedelta(days=3)

    def alguem_remarca():
        Solicitacao.objects.filter(pk=sol.pk).update(inicio=novo_inicio, fim=novo_inicio + timedelta(hours=3))

    with _decisao_no_intervalo(alguem_remarca):
        resp = _client(coordenador).delete(f"/api/solicitacoes/{sol.id}/")

    assert resp.status_code == 204, getattr(resp, "data", None)
    retrato = AuditLog.objects.get(action="DELETE", model_name="Solicitacao").details["solicitacao_data"]
    assert datetime.fromisoformat(retrato["inicio"]) == novo_inicio
    assert datetime.fromisoformat(retrato["fim"]) == novo_inicio + timedelta(hours=3)


def test_a_decisao_que_vale_e_lida_depois_da_trava(coordenador, municipio):
    """C-5: o teste de releitura passa mesmo se a trava sumir. Aqui a ORDEM das consultas: tem de haver um
    `SELECT ... FOR UPDATE` da linha e, depois dele, a leitura do `AuditLog` que decide."""
    sol = _pendente(coordenador, municipio, "SUPER")

    with CaptureQueriesContext(connection) as ctx:
        resp = _client(coordenador).delete(f"/api/solicitacoes/{sol.id}/")

    assert resp.status_code == 204, getattr(resp, "data", None)
    sqls = [q["sql"] for q in ctx.captured_queries]
    travas = [i for i, q in enumerate(sqls) if "FOR UPDATE" in q and '"core_solicitacao"' in q]
    leituras = [i for i, q in enumerate(sqls) if q.startswith("SELECT") and '"core_audit_log"' in q]
    assert travas, "a linha não foi travada com SELECT ... FOR UPDATE"
    assert leituras[0] < travas[0], "esperava a checagem sem trava antes da trava"
    assert leituras[-1] > travas[0], "a leitura da decisão que vale tem de vir depois da trava"


def test_naosuper_aprovada_no_intervalo_diz_que_ja_foi_aprovada(coordenador, aprovador, municipio, gerencia):
    """T1/T2: a NAO_SUPER é a que depende de `ids_ja_decididas` (a SUPER recusa só pelo `status`). O texto fixa
    qual recusa saiu."""
    sol = _pendente(coordenador, municipio, "NAO_SUPER", gerencia)

    def aprovar():
        resp = _client(aprovador).patch(f"/api/solicitacoes/{sol.id}/approve/", {}, format="json")
        assert resp.status_code == 200, resp.data

    with _decisao_no_intervalo(aprovar):
        resp = _client(coordenador).delete(f"/api/solicitacoes/{sol.id}/")

    assert resp.status_code == 400, resp.data
    assert "já foi aprovada e não pode ser excluída" in _texto(resp)
    assert not AuditLog.objects.filter(action="DELETE", model_name="Solicitacao").exists()


def test_recusas_do_intervalo_dizem_qual_foi(coordenador, aprovador, municipio, gerencia):
    """T2: os 400 dos testes de cima não distinguiam a recusa. SUPER aprovada: pelo fluxo; NAO_SUPER reprovada: pela
    decisão registrada."""
    sup = _pendente(coordenador, municipio, "SUPER")

    def aprovar():
        _client(aprovador).patch(f"/api/solicitacoes/{sup.id}/approve/", {}, format="json")

    with _decisao_no_intervalo(aprovar):
        resp = _client(coordenador).delete(f"/api/solicitacoes/{sup.id}/")
    assert resp.status_code == 400
    assert "fluxo SUPER só podem ser excluídas enquanto estiverem pendentes" in _texto(resp)

    nao_sup = _pendente(coordenador, municipio, "NAO_SUPER", gerencia)

    def reprovar():
        _client(aprovador).patch(
            f"/api/solicitacoes/{nao_sup.id}/reject/", {"justificativa": "Sem vaga na agenda."}, format="json"
        )

    with _decisao_no_intervalo(reprovar):
        resp = _client(coordenador).delete(f"/api/solicitacoes/{nao_sup.id}/")
    assert resp.status_code == 400
    assert "já foi reprovada e não pode ser excluída" in _texto(resp)


def test_motivo_da_decisao_agora_cada_ramo(coordenador, aprovador, municipio, gerencia):
    """T5: `motivo_da_decisao_agora` e o ramo "reprovada e reenviada", sem passar pela view."""
    livre = _pendente(coordenador, municipio, "NAO_SUPER", gerencia)
    assert motivo_da_decisao_agora(livre) is None

    reaprovacao = _pendente(
        coordenador, municipio, "NAO_SUPER", gerencia, sufixo=" a"
    )  # voltou a pendente depois de aprovada
    _auditar(reaprovacao, AuditLog.Action.APPROVE, aprovador)
    texto = _motivo(reaprovacao)
    assert "já foi aprovada e não pode ser excluída" in texto
    assert "peça a reprovação a quem aprova" in texto

    reenviada = _pendente(
        coordenador, municipio, "NAO_SUPER", gerencia, sufixo=" b"
    )  # reprovada por pessoa e reenviada
    _auditar(reenviada, AuditLog.Action.REJECT, aprovador)
    assert "foi reprovada e reenviada para aprovação" in _motivo(reenviada)

    aprovada = _pendente(coordenador, municipio, "NAO_SUPER", gerencia, sufixo=" c")
    Solicitacao.objects.filter(pk=aprovada.pk).update(status="aprovado")
    _auditar(aprovada, AuditLog.Action.APPROVE, aprovador)
    aprovada.refresh_from_db()
    assert "não há reprovação a pedir" in _motivo(aprovada)

    super_aprovada = _pendente(coordenador, municipio, "SUPER")
    Solicitacao.objects.filter(pk=super_aprovada.pk).update(status="aprovado")
    super_aprovada.refresh_from_db()
    assert "fluxo SUPER" in _motivo(super_aprovada)


# --- lado oposto da corrida: o Excluir ganha e a decisão (ou o reenvio) chega depois ---------------------------


def _outro_excluir_apaga_depois_do_get_object():
    """Gancho: a view acha a linha (`get_object`) e, antes de o serviço travá-la, outra pessoa a exclui."""
    real = SolicitacaoViewSet.get_object

    def get_object(self):
        obj = real(self)
        Solicitacao.objects.filter(pk=obj.pk).delete()
        return obj

    return patch.object(SolicitacaoViewSet, "get_object", get_object)


def test_aprovar_linha_excluida_no_intervalo_da_404(coordenador, aprovador, municipio):
    sol = _pendente(coordenador, municipio, "SUPER")

    with _outro_excluir_apaga_depois_do_get_object():
        resp = _client(aprovador).patch(f"/api/solicitacoes/{sol.id}/approve/", {}, format="json")

    assert resp.status_code == 404, getattr(resp, "data", None)
    assert not AuditLog.objects.filter(action="APPROVE").exists()


def test_reprovar_linha_excluida_no_intervalo_da_404(coordenador, aprovador, municipio, gerencia):
    sol = _pendente(coordenador, municipio, "NAO_SUPER", gerencia)

    with _outro_excluir_apaga_depois_do_get_object():
        resp = _client(aprovador).patch(
            f"/api/solicitacoes/{sol.id}/reject/", {"justificativa": "Sem vaga na agenda."}, format="json"
        )

    assert resp.status_code == 404, getattr(resp, "data", None)
    assert not AuditLog.objects.filter(action="REJECT").exists()


def test_reenviar_linha_excluida_no_intervalo_da_404(coordenador, aprovador, municipio, gerencia):
    sol = _pendente(coordenador, municipio, "NAO_SUPER", gerencia)
    resp = _client(aprovador).patch(
        f"/api/solicitacoes/{sol.id}/reject/", {"justificativa": "Sem vaga na agenda."}, format="json"
    )
    assert resp.status_code == 200, resp.data

    with _outro_excluir_apaga_depois_do_get_object():
        resp = _client(coordenador).post(f"/api/solicitacoes/{sol.id}/reenviar/", {}, format="json")

    assert resp.status_code == 404, getattr(resp, "data", None)


def test_travar_solicitacao(coordenador, municipio):
    """O ponto único dessas travas: devolve a linha travada, e a apagada vira 404 (não DoesNotExist, que é 500)."""
    from apps.core.exceptions import APIError
    from apps.core.services.solicitacao_trava import travar_solicitacao

    sol = _pendente(coordenador, municipio, "SUPER")
    assert travar_solicitacao(sol.pk).pk == sol.pk

    Solicitacao.objects.filter(pk=sol.pk).delete()
    with pytest.raises(APIError) as erro:
        travar_solicitacao(sol.pk)
    assert erro.value.status_code == 404
