"""
Celery task test suite — validates task execution, retry, and error handling.

Tests use celery.contrib.pytest fixtures for realistic task execution
(not CELERY_TASK_ALWAYS_EAGER which hides real issues).

Refs: Issue #846, TESTING_POLICY.md
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false, reportUnknownLambdaType=false

from __future__ import annotations

import logging
from datetime import timedelta
from functools import partial
from typing import Any
from unittest.mock import patch
from uuid import uuid4

from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

import pytest

from apps.core.models import AuditLog, Solicitacao
from apps.core.tests.factories import (
    GroupFactory,
    MunicipioFactory,
    ProjetoFactory,
    SolicitacaoFactory,
    TipoEventoFactory,
    UsuarioFactory,
)

pytestmark = [pytest.mark.django_db]


@pytest.fixture
def task_solicitacao(db):
    """Create a published solicitacao for task tests."""
    uid = uuid4().hex[:8]
    user = UsuarioFactory(
        username=f"task_user_{uid}",
        email=f"task_{uid}@test.com",
        password="testpass",
        cpf=f"888{uid.ljust(8, '0')}",
    )
    GroupFactory(name="Controle")
    municipio = MunicipioFactory(nome=f"TaskCity_{uid}", uf="CE")
    projeto = ProjetoFactory(nome=f"TaskProj_{uid}", fluxo="SUPER")
    tipo = TipoEventoFactory(nome=f"TaskType_{uid}")

    now = timezone.now()
    sol = SolicitacaoFactory(
        usuario=user,
        municipio=municipio,
        projeto=projeto,
        tipo_evento=tipo,
        inicio=now + timedelta(days=1),
        fim=now + timedelta(days=1, hours=2),
        status="aprovado",
        gcal_status=Solicitacao.GCalStatus.PUBLISHED,
        external_event_id=f"asv2task{uid}",
    )
    return sol


class TestPublishTask:
    """Tests for task_publish_solicitacao_to_gcal."""

    def test_publish_task_returns_outcome_dict(self, task_solicitacao):
        """Task returns dict with action, solicitation_id, etc."""
        from apps.core.tasks import task_publish_solicitacao_to_gcal

        # Reset to approved (not published) for publish test
        task_solicitacao.gcal_status = Solicitacao.GCalStatus.NONE
        task_solicitacao.external_event_id = None
        task_solicitacao.save()

        with patch("apps.core.services.gcal_sync_service.apply_one_solicitacao") as mock_apply:
            from apps.core.services.gcal.sync import SyncOutcome

            mock_apply.return_value = SyncOutcome(
                action="CREATE",
                solicitation_id=task_solicitacao.id,
                external_event_id=f"asv2{task_solicitacao.id}",
                summary=f"Solicitação #{task_solicitacao.id}",
            )

            result = task_publish_solicitacao_to_gcal(task_solicitacao.id, dry_run=True)

            assert result["action"] == "CREATE"
            assert result["solicitation_id"] == task_solicitacao.id
            assert result["error"] is None

    def test_publish_task_handles_not_found(self):
        """Task returns ERROR dict when solicitacao doesn't exist."""
        from apps.core.tasks import task_publish_solicitacao_to_gcal

        result = task_publish_solicitacao_to_gcal(999999, dry_run=True)

        assert result["action"] == "ERROR"
        assert "999999" in result["summary"]

    def test_publish_task_usa_select_for_update(self, task_solicitacao):
        """#1726: a task deve reler a Solicitacao com select_for_update() (dentro de atomic())
        antes de mutar/persistir — evita lost-update entre publish/cancel concorrentes do
        mesmo evento.

        RED: hoje a task faz `Solicitacao.objects.get(id=...)` puro (sem lock).
        """
        from apps.core.services.gcal.sync import SyncOutcome
        from apps.core.tasks import task_publish_solicitacao_to_gcal

        task_solicitacao.gcal_status = Solicitacao.GCalStatus.NONE
        task_solicitacao.external_event_id = None
        task_solicitacao.save()

        with (
            patch("apps.core.services.gcal_sync_service.apply_one_solicitacao") as mock_apply,
            patch.object(
                Solicitacao.objects, "select_for_update", wraps=Solicitacao.objects.select_for_update
            ) as spy_lock,
        ):
            mock_apply.return_value = SyncOutcome(
                action="CREATE",
                solicitation_id=task_solicitacao.id,
                external_event_id=f"asv2{task_solicitacao.id}",
                summary=f"Solicitação #{task_solicitacao.id}",
            )
            # Publicação real: é ela que persiste. A prévia não trava a linha (#2068,
            # test_so_a_publicacao_real_trava_a_linha_da_solicitacao cobre os dois lados).
            result = task_publish_solicitacao_to_gcal(task_solicitacao.id, dry_run=False)

        assert result["error"] is None
        spy_lock.assert_called()  # a task travou a linha antes de operar


class TestCancelTask:
    """Tests for task_cancel_solicitacao_from_gcal."""

    def test_cancel_task_returns_outcome(self, task_solicitacao):
        """Task returns DELETE action on success."""
        from apps.core.tasks import task_cancel_solicitacao_from_gcal

        with patch("apps.core.services.gcal_sync_service.cancel_solicitacao") as mock_cancel:
            from apps.core.services.gcal.sync import SyncOutcome

            mock_cancel.return_value = SyncOutcome(
                action="DELETE",
                solicitation_id=task_solicitacao.id,
                external_event_id=None,
                summary=f"Solicitação #{task_solicitacao.id} (cancelada)",
            )

            result = task_cancel_solicitacao_from_gcal(task_solicitacao.id)

            assert result["action"] == "DELETE"
            assert result["error"] is None

    def test_cancel_task_usa_select_for_update(self, task_solicitacao):
        """#1726: idem publish — a task de cancel deve travar a linha (select_for_update
        dentro de atomic()) antes de deletar o evento e limpar os campos de sync.

        RED: hoje faz `Solicitacao.objects.get(id=...)` puro (sem lock).
        """
        from apps.core.services.gcal.sync import SyncOutcome
        from apps.core.tasks import task_cancel_solicitacao_from_gcal

        with (
            patch("apps.core.services.gcal_sync_service.cancel_solicitacao") as mock_cancel,
            patch.object(
                Solicitacao.objects, "select_for_update", wraps=Solicitacao.objects.select_for_update
            ) as spy_lock,
        ):
            mock_cancel.return_value = SyncOutcome(
                action="DELETE",
                solicitation_id=task_solicitacao.id,
                external_event_id=None,
                summary=f"Solicitação #{task_solicitacao.id} (cancelada)",
            )
            result = task_cancel_solicitacao_from_gcal(task_solicitacao.id)

        assert result["error"] is None
        spy_lock.assert_called()

    def test_cancel_task_creates_audit_log(self, task_solicitacao):
        """Task creates AuditLog entry on success."""
        from apps.core.tasks import task_cancel_solicitacao_from_gcal

        with patch("apps.core.services.gcal_sync_service.cancel_solicitacao") as mock_cancel:
            from apps.core.services.gcal.sync import SyncOutcome

            mock_cancel.return_value = SyncOutcome(
                action="DELETE",
                solicitation_id=task_solicitacao.id,
                external_event_id=None,
                summary="cancelled",
            )

            task_cancel_solicitacao_from_gcal(task_solicitacao.id)

            audit = AuditLog.objects.filter(
                action="CANCEL_GCAL",
                details__solicitacao_id=task_solicitacao.id,
            ).first()
            assert audit is not None

    def test_cancel_task_handles_not_found(self):
        """Task returns ERROR when solicitacao doesn't exist."""
        from apps.core.tasks import task_cancel_solicitacao_from_gcal

        result = task_cancel_solicitacao_from_gcal(999999)

        assert result["action"] == "ERROR"
        assert result["error"] == "DoesNotExist"

    def test_cancel_task_handles_exception(self, task_solicitacao):
        """Task returns ERROR on unexpected exception."""
        from apps.core.tasks import task_cancel_solicitacao_from_gcal

        with patch("apps.core.services.gcal_sync_service.cancel_solicitacao") as mock_cancel:
            mock_cancel.side_effect = RuntimeError("GCal API down")

            result = task_cancel_solicitacao_from_gcal(task_solicitacao.id)

            assert result["action"] == "ERROR"
            assert "GCal API down" in result["error"]


_APPLY = "apps.core.services.gcal_sync_service.apply_one_solicitacao"
_CAMPOS_GCAL = ("gcal_status", "gcal_payload_hash", "gcal_last_error", "gcal_last_sync_at")


def _estado_gcal(sol):
    return Solicitacao.objects.filter(pk=sol.pk).values(*_CAMPOS_GCAL).get()


def _travou_a_solicitacao(consultas) -> bool:
    return any("FOR UPDATE" in q["sql"] and 'FROM "core_solicitacao"' in q["sql"] for q in consultas)


def _sincronizou(sol):
    from apps.core.services.gcal.sync import SyncOutcome

    return SyncOutcome(
        action="UPDATE",
        solicitation_id=sol.id,
        external_event_id=sol.external_event_id,
        summary=f"Solicitação #{sol.id}",
    )


def _http_error_do_google(status_code: int, motivo: str | None = None):
    """HttpError de verdade, com o corpo no formato do Calendar v3 (`error.errors[0].reason`)."""
    import json

    import httplib2
    from googleapiclient.errors import HttpError

    erro: dict[str, Any] = {"code": status_code, "message": "x"}
    if motivo:
        erro["errors"] = [{"reason": motivo, "domain": "usageLimits"}]
    return HttpError(httplib2.Response({"status": str(status_code)}), json.dumps({"error": erro}).encode())


def _grava_e_levanta(erro):
    """Imita o apply_one_solicitacao que falha: marca ERROR na linha e relança."""

    def aplicar(s, **_kwargs):
        s.mark_gcal(status=Solicitacao.GCalStatus.ERROR, error="gravação parcial")
        raise erro

    return aplicar


_ERRO_DO_PUBLISH = "O Google Agenda falhou várias vezes seguidas."
_ESTAVA_FORA_DO_AR = "O Google Agenda estava fora do ar. Confira o evento e publique de novo pela tela."
_DESISTIU = "O Google Agenda seguiu falhando e o sistema parou de tentar sozinho. Publique de novo mais tarde."
_EVENTO_MUDOU = (
    "A nova tentativa automática não foi feita porque o evento mudou. Confira o evento e publique de novo pela tela."
)
_EVENTO_TERMINOU = "A nova tentativa automática não foi feita: o evento já terminou e não vai mais ao Google."
_EVENTO_CANCELADO_NA_AGENDA = (
    "A nova tentativa automática não foi feita: o evento foi cancelado na agenda e não vai mais ao Google."
)


@pytest.fixture
def retry_solicitacao(task_solicitacao):
    """O estado em que a nova tentativa age: a 1ª publicação (sem id no Google) caiu no breaker aberto, enfileirou a
    tentativa e marcou ERROR (`_mark_gcal_error`). Com id gravado, ela não chama o Google (recorte da rodada 3 da
    revisão do DEF-32 PR 2; `test_com_o_evento_ja_no_google_nao_chama_o_google`)."""
    task_solicitacao.external_event_id = None
    task_solicitacao.save(update_fields=["external_event_id"])
    task_solicitacao.mark_gcal(status=Solicitacao.GCalStatus.ERROR, payload_hash=None, error=_ERRO_DO_PUBLISH)
    return task_solicitacao


class TestGcalSyncRetryTask:
    """ART-01: a nova tentativa depois do circuit breaker aberto (queue_gcal_sync_retry) grava como o
    publish e o cancel do #1726: linha travada dentro de atomic(), com o except fora do bloco. Sob a trava,
    ela só segue se a linha continua em ERROR, o estado que o publish deixou ao enfileirá-la."""

    @pytest.mark.parametrize("dry_run", [True, False], ids=["previa", "publicacao"])
    def test_retry_trava_a_linha_so_fora_do_dry_run(self, retry_solicitacao, dry_run):
        """A prévia não escreve na linha e não trava, como no publish.

        RED (publicacao): antes do ART-01 a task fazia `Solicitacao.objects.get(id=...)` puro, fora de atomic().
        Este teste só vê o FOR UPDATE no SQL; que a trava dura a chamada ao Google é o TestTravaDuraAChamadaAoGoogle.
        """
        from apps.core.tasks import queue_gcal_sync_retry

        with (
            patch(_APPLY, return_value=_sincronizou(retry_solicitacao)),
            CaptureQueriesContext(connection) as consultas,
        ):
            resultado = queue_gcal_sync_retry(retry_solicitacao.id, dry_run=dry_run)

        assert resultado["error"] is None
        assert _travou_a_solicitacao(consultas.captured_queries) is not dry_run

    def test_retry_confere_o_erro_na_linha_travada(self, retry_solicitacao):
        """A conferência do ERROR é feita na linha travada (revisão do DEF-16, R2T-1). Simula o cancel que termina
        entre uma leitura sem trava e o FOR UPDATE: logo antes do SELECT ... FOR UPDATE, a mesma conexão grava o
        estado que o cancel deixa. Quem conferisse antes da trava veria ERROR e traria o evento de volta ao Google.
        """
        from apps.core.tasks import queue_gcal_sync_retry

        def cancel_termina_antes_da_trava(execute, sql, params, many, context):
            if _travou_a_solicitacao([{"sql": sql}]):
                Solicitacao.objects.filter(pk=retry_solicitacao.pk).update(
                    gcal_status=Solicitacao.GCalStatus.NONE, external_event_id=None
                )
            return execute(sql, params, many, context)

        with connection.execute_wrapper(cancel_termina_antes_da_trava), patch(_APPLY) as aplicar:
            resultado = queue_gcal_sync_retry(retry_solicitacao.id)

        aplicar.assert_not_called()
        assert resultado["action"] == "SKIP"

    @pytest.mark.parametrize(
        "gcal_status, external_event_id",
        [
            (Solicitacao.GCalStatus.NONE, None),
            (Solicitacao.GCalStatus.PUBLISHED, "asv2outro"),
            (Solicitacao.GCalStatus.PENDING, "asv2outro"),
        ],
        ids=["tirado_do_google", "outro_publish_ja_fez", "publish_ou_cancel_mais_novo_na_fila"],
    )
    def test_retry_nao_age_se_a_linha_mudou_desde_a_falha(self, retry_solicitacao, gcal_status, external_event_id):
        """CT-01 da revisão: a tentativa roda 60 s ou mais depois da falha. Se, sob a trava, a linha já não está em
        ERROR, alguém agiu depois: tirou do Google, outro publish deu certo, ou há publish ou cancel mais novo na
        fila. Ela devolve SKIP sem chamar o Google e sem gravar nada.

        RED: a tentativa chamava o apply em qualquer estado e trazia de volta ao Google o evento tirado.
        """
        from apps.core.tasks import queue_gcal_sync_retry

        Solicitacao.objects.filter(pk=retry_solicitacao.pk).update(
            gcal_status=gcal_status, external_event_id=external_event_id
        )
        antes = _estado_gcal(retry_solicitacao)
        with patch(_APPLY) as aplicar:
            resultado = queue_gcal_sync_retry(retry_solicitacao.id)

        aplicar.assert_not_called()
        assert resultado["action"] == "SKIP"
        assert resultado["external_event_id"] == external_event_id
        assert resultado["error"] is None
        assert _estado_gcal(retry_solicitacao) == antes
        assert not AuditLog.objects.filter(details__solicitacao_id=retry_solicitacao.id).exists()

    def test_retry_atrasado_nao_traz_de_volta_o_evento_tirado_do_google(self, settings):
        """CT-01 de ponta a ponta, com o cliente fake: publicado → "Atualizar" cai no breaker aberto (a tentativa
        fica na fila e a linha em ERROR) → "Tirar do Google" apaga e desvincula → a tentativa roda.

        RED: a tentativa fazia ADOPT do evento apagado, que voltava a "confirmed" no Google, e a linha voltava a
        PUBLISHED. Latente em produção até a tentativa ganhar o cliente OAuth (#2051, DEF-32 PR 2).
        """
        from apps.core.services.gcal.circuit_breaker import gcal_breaker
        from apps.core.services.gcal_fake_client import FakeCalendarClient
        from apps.core.tasks import (
            queue_gcal_sync_retry,
            task_cancel_solicitacao_from_gcal,
            task_publish_solicitacao_to_gcal,
        )

        settings.GCAL_AUTH_MODE = "service_account"
        fabrica = "apps.core.services.gcal_client_factory.get_gcal_client_and_calendar_id"
        fake = FakeCalendarClient()
        agora = timezone.now()
        sol = SolicitacaoFactory(
            status="aprovado", inicio=agora + timedelta(days=2), fim=agora + timedelta(days=2, hours=2)
        )
        eid = f"asv2{sol.id}"

        def linha():
            return Solicitacao.objects.filter(pk=sol.pk).values("gcal_status", "external_event_id").get()

        with patch(fabrica, return_value=(fake, "primary")):
            assert task_publish_solicitacao_to_gcal(sol.id)["action"] == "CREATE"
            # "Atualizar" pela tela marca PENDING; o publish cai no breaker aberto e enfileira a tentativa.
            Solicitacao.objects.get(pk=sol.pk).mark_gcal(status=Solicitacao.GCalStatus.PENDING, error="")
            gcal_breaker.open()
            try:
                with patch.object(queue_gcal_sync_retry, "apply_async") as enfileirou:
                    assert task_publish_solicitacao_to_gcal(sol.id)["action"] == "ERROR"
            finally:
                gcal_breaker.close()
            enfileirou.assert_called_once()
            assert linha() == {"gcal_status": "ERROR", "external_event_id": eid}
            # "Tirar do Google": a tela marca PENDING; a task apaga o evento e desvincula a linha.
            Solicitacao.objects.get(pk=sol.pk).mark_gcal(status=Solicitacao.GCalStatus.PENDING, error="")
            assert task_cancel_solicitacao_from_gcal(sol.id)["action"] == "DELETE"
            assert fake.get("primary", eid)["status"] == "cancelled"

            resultado = queue_gcal_sync_retry(sol.id)

        assert resultado["action"] == "SKIP"
        assert fake.get("primary", eid)["status"] == "cancelled"
        assert linha() == {"gcal_status": "NONE", "external_event_id": None}
        assert not AuditLog.objects.filter(
            action=AuditLog.Action.GCAL_RETRY_SUCCESS, details__solicitacao_id=sol.id
        ).exists()

    def test_retry_que_da_certo_grava_o_audit_log(self, retry_solicitacao):
        from apps.core.tasks import queue_gcal_sync_retry

        with patch(_APPLY, return_value=_sincronizou(retry_solicitacao)):
            resultado = queue_gcal_sync_retry(retry_solicitacao.id)

        assert resultado == {
            "action": "UPDATE",
            "solicitation_id": retry_solicitacao.id,
            "external_event_id": retry_solicitacao.external_event_id,
            "summary": f"Solicitação #{retry_solicitacao.id}",
            "retry_attempt": 1,
            "error": None,
        }
        audit = AuditLog.objects.get(
            action=AuditLog.Action.GCAL_RETRY_SUCCESS, details__solicitacao_id=retry_solicitacao.id
        )
        assert audit.details == {
            "solicitacao_id": retry_solicitacao.id,
            "action": "UPDATE",
            "external_event_id": retry_solicitacao.external_event_id,
            "retry_attempt": 1,
            "pedido": None,  # chamada direta, sem identificador (DEF-32)
        }

    def test_retry_de_solicitacao_que_sumiu_devolve_does_not_exist(self):
        from apps.core.tasks import queue_gcal_sync_retry

        assert queue_gcal_sync_retry(999_999_999) == {
            "action": "ERROR",
            "solicitation_id": 999_999_999,
            "external_event_id": None,
            "summary": "Solicitação #999999999 não encontrada",
            "error": "DoesNotExist",
        }

    def test_retry_que_falha_marca_o_proprio_erro_e_registra(self, retry_solicitacao):
        """ART-22 (e): o except roda fora do bloco e devolve o mesmo ERROR de antes. O rollback desfaz o que o
        apply_one_solicitacao gravou antes de levantar; depois a marca da tentativa relê a linha sob a trava e, se o
        pedido ainda vale em ERROR, grava o erro novo em `gcal_last_error` e no `PUBLISH_GCAL_ERROR` (operation
        `retry`).

        RED: o except só gravava o AuditLog, e a tela seguia com o texto do publicar.
        """
        from apps.core.tasks import queue_gcal_sync_retry

        pedido = _com_pedido(retry_solicitacao, gcal_status=_ERROR)
        assert _estado_gcal(retry_solicitacao)["gcal_last_error"] == _ERRO_DO_PUBLISH
        antes = _linha_do_google(retry_solicitacao)
        grava_e_levanta = _grava_e_levanta(RuntimeError("Google fora do ar"))

        def grava_campo_que_a_marca_nao_toca_e_levanta(s, **kwargs):
            # A marca da tentativa regrava status e texto; o rollback é o que desfaz o resto da gravação parcial.
            Solicitacao.objects.filter(pk=s.pk).update(meet_link="https://meet.google.com/gravacao-parcial")
            return grava_e_levanta(s, **kwargs)

        with patch(_APPLY, side_effect=grava_campo_que_a_marca_nao_toca_e_levanta):
            resultado = queue_gcal_sync_retry(retry_solicitacao.id, pedido=pedido)

        assert _linha_do_google(retry_solicitacao)["meet_link"] == antes["meet_link"]

        assert resultado == {
            "action": "ERROR",
            "solicitation_id": retry_solicitacao.id,
            "external_event_id": None,
            "summary": "Erro ao sincronizar: Google fora do ar",
            "error": "Google fora do ar",
        }
        depois = _estado_gcal(retry_solicitacao)
        assert (depois["gcal_status"], depois["gcal_last_error"]) == (_ERROR, "Google fora do ar")
        registro = AuditLog.objects.get(
            action=AuditLog.Action.PUBLISH_GCAL_ERROR, details__solicitacao_id=retry_solicitacao.id
        )
        assert registro.usuario is None
        assert registro.details == {
            "solicitacao_id": retry_solicitacao.id,
            "operation": "retry",
            "error": "Google fora do ar",
            "dry_run": False,
            "apply_blocked": False,
            "pedido": pedido,
        }

    def test_skip_da_nova_tentativa_regrava_o_texto_e_nao_grava_o_registro_verde(self, retry_solicitacao):
        """O sync devolve SKIP sem gravar (aprovado, sem id, e o Google não confirmou): a linha seguiria em ERROR com
        o texto do disjuntor, que manda tentar de novo, e a linha do tempo diria em verde que a tentativa concluiu.
        A tentativa regrava o texto como o publicar e registra o erro dela.

        RED: gravava GCAL_RETRY_SUCCESS e deixava o texto antigo."""
        from apps.core.tasks import queue_gcal_sync_retry

        sol = retry_solicitacao
        pedido = _com_pedido(sol, gcal_status=_ERROR, external_event_id=None)

        with patch(_APPLY, return_value=_pulou(sol)):
            resultado = queue_gcal_sync_retry(sol.id, pedido=pedido)

        assert resultado["action"] == "SKIP"
        linha = _linha_do_google(sol)
        assert (linha["gcal_status"], linha["gcal_last_error"]) == (
            _ERROR,
            "O Google não confirmou a publicação. Publique de novo.",
        )
        assert not AuditLog.objects.filter(action=AuditLog.Action.GCAL_RETRY_SUCCESS, details__solicitacao_id=sol.id)
        assert _erros_auditados(sol).get().details["operation"] == "retry"

    def test_com_o_evento_ja_no_google_nao_chama_o_google(self, settings):
        """Recorte da rodada 3 da revisão do DEF-32 PR 2: a nova tentativa só age na 1ª publicação. Com id gravado
        (reenviar, reaplicar, atualização), o evento já está no Google, e escrever nele sozinho, minutos depois, é o que
        três rodadas de revisão acharam com defeito (evento apagado ou rebaixado na espera, conta sem acesso, cópia
        Google→sistema). A tentativa marca ERROR, sem chamar o Google e sem o registro verde.

        RED: a tentativa lia e atualizava o evento no Google."""
        from apps.core.tasks import queue_gcal_sync_retry

        settings.GCAL_AUTH_MODE = "oauth"
        google = _google_do_operador()
        sol = _evento_futuro()
        eid = f"asv2{sol.id}"
        google.insert("primary", eid, {"summary": "Evento no Google"})
        pedido = _com_pedido(sol, gcal_status=_ERROR, external_event_id=eid, gcal_last_error=_ERRO_DO_PUBLISH)

        with (
            patch(_CLIENTE_DO_OPERADOR, return_value=(google, "primary")),
            patch.object(google, "get", wraps=google.get) as leu,
            patch.object(google, "insert", wraps=google.insert) as inseriu,
            patch.object(google, "update", wraps=google.update) as atualizou,
            patch.object(google, "delete", wraps=google.delete) as apagou,
        ):
            resultado = queue_gcal_sync_retry(sol.id, operator_user_id=UsuarioFactory().pk, pedido=pedido)

        for chamada in (leu, inseriu, atualizou, apagou):
            chamada.assert_not_called()
        assert resultado["action"] == "ERROR"
        linha = _linha_do_google(sol)
        assert (linha["gcal_status"], linha["external_event_id"], linha["gcal_last_error"]) == (
            _ERROR,
            eid,
            "O Google Agenda estava fora do ar. Confira o evento e publique de novo pela tela.",
        )
        assert _erros_auditados(sol).get().details["operation"] == "retry"
        assert not AuditLog.objects.filter(action=AuditLog.Action.GCAL_RETRY_SUCCESS, details__solicitacao_id=sol.id)

    @pytest.mark.parametrize(
        "erro",
        [
            pytest.param(lambda: _http_error_do_google(503), id="503"),
            pytest.param(lambda: _http_error_do_google(429), id="429"),
            pytest.param(lambda: _http_error_do_google(403, "rateLimitExceeded"), id="403-cota-curta"),
            pytest.param(lambda: TimeoutError("timed out"), id="timeout"),
            pytest.param(lambda: ConnectionResetError("reset"), id="queda-de-conexao"),
        ],
    )
    @pytest.mark.parametrize("repeticoes", [0, 10], ids=["pede_nova_execucao", "na_ultima_desiste"])
    def test_falha_passageira_do_google_no_corpo_repete_como_o_disjuntor(self, retry_solicitacao, erro, repeticoes):
        """Rodada 2 da revisão: o disjuntor vive na memória de cada processo do worker. A tentativa que cai num processo
        com o disjuntor fechado chama o Google, que segue fora, e recebe o erro cru (503, timeout), não o
        CircuitBreakerError. O que o disjuntor conta como falha do Google repete no mesmo limite; na última, desiste
        com registro.

        RED: encerrava na 1ª execução, com o texto cru do erro na tela."""
        from celery.exceptions import Retry

        nova_tentativa = _tarefa("nova_tentativa")
        sol = retry_solicitacao
        pedido = _com_pedido(sol, gcal_status=_ERROR, gcal_last_error=_ERRO_DO_PUBLISH)
        resultado = None

        nova_tentativa.push_request(retries=repeticoes)
        try:
            with (
                patch(_APPLY, side_effect=erro()),
                patch.object(nova_tentativa, "retry", side_effect=Retry()) as nova_execucao,
            ):
                try:
                    resultado = nova_tentativa.run(sol.id, pedido=pedido)
                except Retry:
                    pass
        finally:
            nova_tentativa.pop_request()

        linha = _linha_do_google(sol)
        if repeticoes == 0:
            nova_execucao.assert_called_once()
            assert nova_execucao.call_args.kwargs["countdown"] == 60
            assert linha["gcal_last_error"] == _ERRO_DO_PUBLISH
        else:
            nova_execucao.assert_not_called()
            assert resultado is not None and resultado["action"] == "ERROR"
            assert linha["gcal_last_error"] == _DESISTIU

    def test_limite_de_uso_do_google_no_corpo_encerra_sem_prometer_minutos(self, retry_solicitacao):
        """O limite de uso (cota diária) só volta em horas: repetir por 11 min só gasta cota. Encerra na hora, com o
        texto do limite de uso."""
        from celery.exceptions import Retry

        nova_tentativa = _tarefa("nova_tentativa")
        sol = retry_solicitacao
        pedido = _com_pedido(sol, gcal_status=_ERROR)

        with (
            patch(_APPLY, side_effect=_http_error_do_google(403, "dailyLimitExceeded")),
            patch.object(nova_tentativa, "retry", side_effect=Retry()) as nova_execucao,
        ):
            resultado = nova_tentativa(sol.id, pedido=pedido)

        nova_execucao.assert_not_called()
        assert resultado["action"] == "ERROR"
        assert _linha_do_google(sol)["gcal_last_error"] == (
            "O Google Agenda atingiu o limite de uso; tente de novo mais tarde ou amanhã."
        )

    def test_falha_da_nova_tentativa_nao_marca_linha_de_outro_pedido(self, retry_solicitacao):
        """Outro pedido (um "Tirar do Google" que também falhou, por exemplo) commita entre o rollback da tentativa e a
        marca do erro: logo antes do FOR UPDATE da marca, a mesma conexão troca o identificador. A marca relê sob a
        trava e não grava por cima do pedido mais novo."""
        from apps.core.tasks import queue_gcal_sync_retry

        sol = retry_solicitacao
        pedido = _com_pedido(sol, gcal_status=_ERROR)
        mais_novo = uuid4().hex
        travas = []

        def outro_pedido_antes_da_trava_da_marca(execute, sql, params, many, context):
            if _travou_a_solicitacao([{"sql": sql}]):
                travas.append(sql)
                if len(travas) == 2:  # a 1ª é a da tentativa; a 2ª, a da marca
                    Solicitacao.objects.filter(pk=sol.pk).update(gcal_pedido=mais_novo)
            return execute(sql, params, many, context)

        with (
            connection.execute_wrapper(outro_pedido_antes_da_trava_da_marca),
            patch(_APPLY, side_effect=RuntimeError("Google fora do ar")),
        ):
            resultado = queue_gcal_sync_retry(sol.id, pedido=pedido)

        assert resultado["action"] == "ERROR"
        assert len(travas) == 2
        linha = _linha_do_google(sol)
        assert (linha["gcal_pedido"], linha["gcal_last_error"]) == (mais_novo, _ERRO_DO_PUBLISH)
        assert not AuditLog.objects.filter(
            action=AuditLog.Action.PUBLISH_GCAL_ERROR, details__solicitacao_id=sol.id
        ).exists()

    @pytest.mark.parametrize("onde", ["disjuntor_ainda_em_pausa", "disjuntor_abre_de_novo"])
    def test_nova_tentativa_que_desiste_marca_e_registra(self, retry_solicitacao, onde):
        """ART-22 (f): na última repetição a tentativa não pede outra e não some em silêncio: marca ERROR com o texto
        da desistência e grava `PUBLISH_GCAL_ERROR` (operation `retry`), sob a mesma guarda do pedido.

        RED: o `self.retry` da 11ª execução levantava (MaxRetriesExceeded, ou o próprio erro do disjuntor), sem
        registro e sem mexer na linha."""
        from apps.core.services.gcal.circuit_breaker import CircuitBreakerError, gcal_breaker

        nova_tentativa = _tarefa("nova_tentativa")
        sol = retry_solicitacao
        pedido = _com_pedido(sol, gcal_status=_ERROR)

        # `run`, e não a chamada: a chamada empilha um pedido novo, com zero repetições.
        nova_tentativa.push_request(retries=nova_tentativa.max_retries)
        try:
            with (
                patch(
                    "apps.core.services.gcal.circuit_breaker.bloqueado_agora",
                    return_value=onde == "disjuntor_ainda_em_pausa",
                ),
                patch(_APPLY, side_effect=CircuitBreakerError(gcal_breaker)),
                patch.object(nova_tentativa, "retry", side_effect=AssertionError("pediu outra repetição")),
            ):
                resultado = nova_tentativa.run(sol.id, pedido=pedido)
        finally:
            nova_tentativa.pop_request()

        assert resultado["action"] == "ERROR"
        linha = _linha_do_google(sol)
        assert (linha["gcal_status"], linha["gcal_last_error"]) == (
            _ERROR,
            _DESISTIU,
        )
        registro = AuditLog.objects.get(action=AuditLog.Action.PUBLISH_GCAL_ERROR, details__solicitacao_id=sol.id)
        assert (registro.details["operation"], registro.details["pedido"]) == ("retry", pedido)

    def test_retry_que_falha_sem_conseguir_registrar_devolve_o_erro(self, retry_solicitacao, caplog):
        """Se o registro da falha também falha (banco fora do ar), a task devolve o ERROR de sempre em vez de
        levantar (revisão do DEF-16, R2C-6).

        RED: o AuditLog do except não tinha try, e o DatabaseError subia.
        """
        from django.db import DatabaseError

        from apps.core.tasks import queue_gcal_sync_retry

        with (
            caplog.at_level(logging.ERROR, logger="apps.core.tasks"),
            patch(_APPLY, side_effect=_grava_e_levanta(RuntimeError("Google fora do ar"))),
            patch.object(AuditLog.objects, "create", side_effect=DatabaseError("banco fora do ar")),
        ):
            resultado = queue_gcal_sync_retry(retry_solicitacao.id)

        assert resultado["action"] == "ERROR"
        assert resultado["error"] == "Google fora do ar"
        assert any(
            r.name == "apps.core.tasks" and r.exc_info and isinstance(r.exc_info[1], DatabaseError)
            for r in caplog.records
        ), "a falha do registro não foi para o log"

    def test_retry_com_breaker_aberto_desfaz_a_gravacao_parcial_e_pede_nova_tentativa(self, retry_solicitacao):
        """CircuitBreakerError segue pedindo nova tentativa em 60 s, sem deixar gravação parcial nem registro de
        erro (a tentativa ainda vai rodar de novo).

        RED: antes do ART-01 a task rodava fora de atomic() e a gravação parcial ficava.
        """
        from celery.exceptions import Retry

        from apps.core.services.gcal.circuit_breaker import CircuitBreakerError, gcal_breaker
        from apps.core.tasks import queue_gcal_sync_retry

        erro = CircuitBreakerError(gcal_breaker)
        antes = _estado_gcal(retry_solicitacao)
        with (
            patch(_APPLY, side_effect=_grava_e_levanta(erro)),
            patch.object(queue_gcal_sync_retry, "retry", side_effect=Retry()) as nova_tentativa,
            pytest.raises(Retry),
        ):
            queue_gcal_sync_retry(retry_solicitacao.id)

        nova_tentativa.assert_called_once_with(countdown=60, exc=erro)
        assert _estado_gcal(retry_solicitacao) == antes
        assert not AuditLog.objects.filter(
            action=AuditLog.Action.PUBLISH_GCAL_ERROR, details__solicitacao_id=retry_solicitacao.id
        ).exists()


_CANCEL = "apps.core.services.gcal_sync_service.cancel_solicitacao"


def _rodar_e_guardar_os_atomics(chamar_task, alvo, resposta):
    """Roda a task e guarda a pilha de blocos atomic em dois momentos: no SELECT ... FOR UPDATE da Solicitacao e na
    chamada ao Google (o alvo do patch). Compara por identidade: um atomic(savepoint=False) entra na pilha de
    savepoints como None e não se distinguiria de outro (revisão do DEF-16, R2T-5). Guarda também os savepoints, que
    distinguem o mesmo objeto Atomic aberto duas vezes, e se a trava veio antes da chamada (R3-codigo-testes-1)."""
    blocos = {}

    def espiar(execute, sql, params, many, context):
        if "google" not in blocos and _travou_a_solicitacao([{"sql": sql}]):
            blocos["trava"] = list(connection.atomic_blocks)
            blocos["trava_sids"] = list(connection.savepoint_ids)
        return execute(sql, params, many, context)

    def chamar_o_google(*_args, **_kwargs):
        blocos["google"] = list(connection.atomic_blocks)
        blocos["google_sids"] = list(connection.savepoint_ids)
        blocos["travou_antes"] = "trava" in blocos
        return resposta

    fora = list(connection.atomic_blocks)
    fora_sids = list(connection.savepoint_ids)
    with connection.execute_wrapper(espiar), patch(alvo, side_effect=chamar_o_google):
        resultado = chamar_task()
    return fora, fora_sids, blocos, resultado


class TestTravaDuraAChamadaAoGoogle:
    """#1726 e ART-01: as 3 tasks do Google travam a linha num atomic aberto por elas e chamam o Google ainda dentro
    dele. O teste roda dentro da transação do pytest, onde nenhum FOR UPDATE se solta e o select_for_update nunca
    levanta; por isso compara a pilha de blocos atomic. Pega o que o teste do SQL não vê (revisão do DEF-16, F1 e
    R2T-2): travar num atomic que fecha antes da chamada ao Google, e a trava cai antes dela; e travar fora de atomic,
    que em produção dá TransactionManagementError. Um atomic interno em volta da chamada continua aceito."""

    @pytest.mark.parametrize("task", ["publish", "cancel", "retry"])
    def test_a_chamada_ao_google_roda_no_atomic_que_travou_a_linha(self, task_solicitacao, task):
        from apps.core.services.gcal.sync import SyncOutcome
        from apps.core.tasks import (
            queue_gcal_sync_retry,
            task_cancel_solicitacao_from_gcal,
            task_publish_solicitacao_to_gcal,
        )

        sol = task_solicitacao
        if task == "publish":
            Solicitacao.objects.filter(pk=sol.pk).update(
                gcal_status=Solicitacao.GCalStatus.NONE, external_event_id=None
            )
            alvo = _APPLY
            resposta = SyncOutcome(
                action="CREATE", solicitation_id=sol.id, external_event_id=f"asv2{sol.id}", summary=""
            )
            chamar = partial(task_publish_solicitacao_to_gcal, sol.id, dry_run=False)
        elif task == "cancel":
            alvo = _CANCEL
            resposta = SyncOutcome(action="DELETE", solicitation_id=sol.id, external_event_id=None, summary="")
            chamar = partial(task_cancel_solicitacao_from_gcal, sol.id)
        else:
            sol.external_event_id = None  # a nova tentativa só age na 1ª publicação
            sol.save(update_fields=["external_event_id"])
            sol.mark_gcal(status=Solicitacao.GCalStatus.ERROR, payload_hash=None, error=_ERRO_DO_PUBLISH)
            alvo = _APPLY
            resposta = _sincronizou(sol)
            chamar = partial(queue_gcal_sync_retry, sol.id)

        fora, fora_sids, blocos, resultado = _rodar_e_guardar_os_atomics(chamar, alvo, resposta)

        assert resultado["error"] is None
        assert "trava" in blocos, "a task não travou a linha"
        assert "google" in blocos, "a task não chamou o Google"
        assert len(blocos["trava"]) > len(fora), "travou fora de um atomic aberto pela task"
        ate_o_atomic_da_task = len(fora) + 1
        assert len(blocos["google"]) >= ate_o_atomic_da_task and all(
            a is b for a, b in zip(blocos["google"][:ate_o_atomic_da_task], blocos["trava"][:ate_o_atomic_da_task])
        ), "o atomic da trava fechou antes da chamada ao Google"
        assert blocos["travou_antes"], "a task chamou o Google antes de travar a linha"
        ate_o_savepoint_da_task = len(fora_sids) + 1
        assert (
            len(blocos["trava_sids"]) >= ate_o_savepoint_da_task
        ), "sem savepoint da task: a comparação não prova nada"
        assert (
            blocos["google_sids"][:ate_o_savepoint_da_task] == blocos["trava_sids"][:ate_o_savepoint_da_task]
        ), "a chamada ao Google rodou num outro bloco aberto pelo mesmo Atomic"


_PENDING = Solicitacao.GCalStatus.PENDING
_ERROR = Solicitacao.GCalStatus.ERROR
_CAMPOS_DO_GOOGLE = (
    *_CAMPOS_GCAL,
    "gcal_pedido",
    "external_event_id",
    "meet_link",
    "last_synced_at",
    "last_sync_action",
    "last_sync_error",
)
_TRES_TAREFAS = pytest.mark.parametrize("tarefa", ["publicar", "cancelar", "nova_tentativa"])


def _linha_do_google(sol):
    return Solicitacao.objects.filter(pk=sol.pk).values(*_CAMPOS_DO_GOOGLE).get()


def _com_pedido(sol, *, gcal_status=_PENDING, **campos) -> str:
    """Deixa a linha como a entrada deixa: identificador novo gravado e PENDING (ou o `gcal_status` dado)."""
    pedido = uuid4().hex
    Solicitacao.objects.filter(pk=sol.pk).update(gcal_pedido=pedido, gcal_status=gcal_status, **campos)
    return pedido


def _estado_em_que_age(tarefa: str) -> str:
    """A nova tentativa age sobre ERROR (o publish que falhou deixou assim); publicar e cancelar, sobre PENDING."""
    return _ERROR if tarefa == "nova_tentativa" else _PENDING


def _pedido_em_que_age(sol, tarefa: str) -> str:
    """O pedido no estado em que a tarefa age. A nova tentativa só age na 1ª publicação, sem id no Google (recorte da
    rodada 3 da revisão do DEF-32 PR 2)."""
    extra = {"external_event_id": None} if tarefa == "nova_tentativa" else {}
    return _com_pedido(sol, gcal_status=_estado_em_que_age(tarefa), **extra)


def _tarefa(nome: str) -> Any:
    from apps.core.tasks import (
        queue_gcal_sync_retry,
        task_cancel_solicitacao_from_gcal,
        task_cancelar_na_agenda,
        task_publish_solicitacao_to_gcal,
    )

    tarefas = {
        "publicar": task_publish_solicitacao_to_gcal,
        "cancelar": task_cancel_solicitacao_from_gcal,
        "cancelar_na_agenda": task_cancelar_na_agenda,
        "nova_tentativa": queue_gcal_sync_retry,
    }
    return tarefas[nome]


def _rodar(tarefa: str, sol_id: int, **kwargs):
    return _tarefa(tarefa)(sol_id, **kwargs)


def _apagou(sol):
    from apps.core.services.gcal.sync import SyncOutcome

    return SyncOutcome(action="DELETE", solicitation_id=sol.id, external_event_id=None, summary="")


class TestGuardaDoPedido:
    """DEF-32: a tarefa só chama o Google e só grava se, sob a trava, o identificador da mensagem é o da linha e
    a linha está no estado em que o pedido a deixou (PENDING; ERROR para a nova tentativa). Fora disso devolve
    SKIP sem chamar a Agenda do Google, sem AuditLog e sem tocar a linha: pedido superado por outro mais novo,
    pedido desfeito (rollback da entrada), mensagem entregue de novo depois de concluída, mensagem sem
    identificador."""

    @_TRES_TAREFAS
    def test_pedido_superado_nao_chama_o_google_nem_grava(self, task_solicitacao, tarefa):
        sol = task_solicitacao
        _com_pedido(sol, gcal_status=_estado_em_que_age(tarefa))  # o pedido mais novo
        antes = _linha_do_google(sol)

        with patch(_APPLY) as aplicar, patch(_CANCEL) as cancelar:
            resultado = _rodar(tarefa, sol.id, pedido=uuid4().hex)  # a mensagem do pedido antigo

        aplicar.assert_not_called()
        cancelar.assert_not_called()
        assert resultado["action"] == "SKIP"
        assert resultado["error"] is None
        assert _linha_do_google(sol) == antes
        assert not AuditLog.objects.filter(details__solicitacao_id=sol.id).exists()

    @pytest.mark.parametrize(
        "tarefa, gcal_status",
        [
            ("publicar", "PUBLISHED"),
            ("publicar", "ERROR"),
            ("publicar", "NONE"),
            ("cancelar", "PUBLISHED"),
            ("cancelar", "ERROR"),
            ("nova_tentativa", "PUBLISHED"),
            ("nova_tentativa", "PENDING"),
        ],
    )
    def test_mesmo_pedido_com_a_linha_fora_do_estado_em_que_age_nao_faz_nada(
        self, task_solicitacao, tarefa, gcal_status
    ):
        """A mensagem entregue de novo depois que o pedido terminou (ou falhou e foi marcado) não repete nada."""
        sol = task_solicitacao
        pedido = _com_pedido(sol, gcal_status=gcal_status)
        antes = _linha_do_google(sol)

        with patch(_APPLY) as aplicar, patch(_CANCEL) as cancelar:
            resultado = _rodar(tarefa, sol.id, pedido=pedido)

        aplicar.assert_not_called()
        cancelar.assert_not_called()
        assert resultado["action"] == "SKIP"
        assert _linha_do_google(sol) == antes
        assert not AuditLog.objects.filter(details__solicitacao_id=sol.id).exists()

    def test_cancelamento_entregue_de_novo_sobre_linha_ja_desvinculada_nao_vira_erro(self, task_solicitacao):
        """O cancelamento terminou (NONE, sem id) e a mensagem volta. Sem a guarda, o `cancel_solicitacao` de
        verdade levantava "não possui evento publicado" e a linha ia para ERROR."""
        sol = task_solicitacao
        pedido = _com_pedido(sol, gcal_status="NONE", external_event_id=None)
        antes = _linha_do_google(sol)

        resultado = _rodar("cancelar", sol.id, pedido=pedido)

        assert resultado["action"] == "SKIP"
        assert _linha_do_google(sol) == antes
        assert not AuditLog.objects.filter(details__solicitacao_id=sol.id).exists()

    @_TRES_TAREFAS
    def test_mesmo_pedido_no_estado_em_que_age_segue(self, task_solicitacao, tarefa):
        sol = task_solicitacao
        pedido = _pedido_em_que_age(sol, tarefa)

        with (
            patch(_APPLY, return_value=_sincronizou(sol)) as aplicar,
            patch(_CANCEL, return_value=_apagou(sol)) as cancelar,
        ):
            resultado = _rodar(tarefa, sol.id, pedido=pedido)

        assert resultado["error"] is None
        if tarefa == "cancelar":
            cancelar.assert_called_once()
            assert resultado["action"] == "DELETE"
        else:
            aplicar.assert_called_once()
            assert resultado["action"] == "UPDATE"

    @_TRES_TAREFAS
    def test_guarda_confere_o_identificador_na_linha_travada(self, task_solicitacao, tarefa):
        """Outro pedido commita entre a entrega da mensagem e o FOR UPDATE: logo antes dele, a mesma conexão
        troca o identificador. Quem conferisse antes da trava seguiria com o pedido antigo."""
        sol = task_solicitacao
        pedido = _com_pedido(sol, gcal_status=_estado_em_que_age(tarefa))

        def outro_pedido_antes_da_trava(execute, sql, params, many, context):
            if _travou_a_solicitacao([{"sql": sql}]):
                Solicitacao.objects.filter(pk=sol.pk).update(gcal_pedido=uuid4().hex)
            return execute(sql, params, many, context)

        with (
            connection.execute_wrapper(outro_pedido_antes_da_trava),
            patch(_APPLY) as aplicar,
            patch(_CANCEL) as cancelar,
        ):
            resultado = _rodar(tarefa, sol.id, pedido=pedido)

        aplicar.assert_not_called()
        cancelar.assert_not_called()
        assert resultado["action"] == "SKIP"

    @_TRES_TAREFAS
    def test_mensagem_sem_identificador_nao_age_em_linha_que_ja_teve_pedido(self, task_solicitacao, tarefa):
        """Mensagem antiga (enfileirada antes do campo existir) ou chamada direta: só vale para linha que nunca
        teve pedido, que é como as chamadas diretas dos outros testes deste arquivo seguem funcionando."""
        sol = task_solicitacao
        _com_pedido(sol, gcal_status=_estado_em_que_age(tarefa))
        antes = _linha_do_google(sol)

        with patch(_APPLY) as aplicar, patch(_CANCEL) as cancelar:
            resultado = _rodar(tarefa, sol.id)

        aplicar.assert_not_called()
        cancelar.assert_not_called()
        assert resultado["action"] == "SKIP"
        assert _linha_do_google(sol) == antes

    def test_previa_nao_passa_pela_guarda(self, task_solicitacao):
        """A prévia não grava e não leva identificador: roda mesmo em linha que tem pedido."""
        sol = task_solicitacao
        _com_pedido(sol)

        with patch(_APPLY, return_value=_sincronizou(sol)) as aplicar:
            resultado = _rodar("publicar", sol.id, dry_run=True)

        aplicar.assert_called_once()
        assert resultado["action"] == "UPDATE"

    def test_cancelamento_atrasado_nao_apaga_a_publicacao_mais_nova(self, settings):
        """De ponta a ponta, com o cliente fake: publicado → "Tirar do Google" (a tarefa fica na fila) →
        "Reenviar" (pedido mais novo) publica → a tarefa do cancelamento antigo roda.

        RED: o cancelamento atrasado apagava o evento no Google e desvinculava a linha, por cima do reenvio."""
        from django.db import transaction

        from apps.core.services.gcal_fake_client import FakeCalendarClient
        from apps.core.services.solicitacao_publish import pedir_operacao_gcal

        settings.GCAL_AUTH_MODE = "service_account"
        fabrica = "apps.core.services.gcal_client_factory.get_gcal_client_and_calendar_id"
        fake = FakeCalendarClient()
        agora = timezone.now()
        sol = SolicitacaoFactory(
            status="aprovado", inicio=agora + timedelta(days=2), fim=agora + timedelta(days=2, hours=2)
        )
        eid = f"asv2{sol.id}"

        with patch(fabrica, return_value=(fake, "primary")):
            assert _rodar("publicar", sol.id)["action"] == "CREATE"
            with transaction.atomic():
                cancelamento = pedir_operacao_gcal(sol.id, "cancelar")
            with transaction.atomic():
                reenvio = pedir_operacao_gcal(sol.id, "reenviar")
            assert _rodar("publicar", sol.id, pedido=reenvio)["action"] == "UPDATE"

            resultado = _rodar("cancelar", sol.id, pedido=cancelamento)

        assert resultado["action"] == "SKIP"
        assert fake.get("primary", eid)["status"] == "confirmed"
        linha = Solicitacao.objects.filter(pk=sol.pk).values("gcal_status", "external_event_id").get()
        assert linha == {"gcal_status": "PUBLISHED", "external_event_id": eid}


def _erros_auditados(sol):
    return AuditLog.objects.filter(action=AuditLog.Action.PUBLISH_GCAL_ERROR, details__solicitacao_id=sol.id)


class TestMarcaDeErroSobTrava:
    """DEF-32: a marca de ERROR (`_mark_gcal_error`) trava a linha e só grava, na linha e no AuditLog, se o
    pedido da tarefa ainda é o da linha e ela segue PENDING. Antes era um save cego, fora de trava: a falha de
    um pedido antigo apagava o resultado de outro mais novo (ERROR por cima de PUBLISHED, ou de NONE)."""

    def _marcar(self, sol, **kwargs):
        from apps.core.tasks import _mark_gcal_error  # pyright: ignore[reportPrivateUsage]

        _mark_gcal_error(sol.id, "O Google recusou.", raw_error="HttpError 500", dry_run=False, **kwargs)

    def test_pedido_superado_nao_marca_nem_audita(self, task_solicitacao):
        sol = task_solicitacao
        _com_pedido(sol)  # o pedido mais novo, ainda por fazer
        antes = _linha_do_google(sol)

        self._marcar(sol, pedido=uuid4().hex)

        assert _linha_do_google(sol) == antes
        assert not _erros_auditados(sol).exists()

    @pytest.mark.parametrize("gcal_status", ["PUBLISHED", "NONE", "ERROR"])
    def test_mesmo_pedido_com_a_linha_fora_de_pending_nao_marca(self, task_solicitacao, gcal_status):
        """A mesma mensagem, entregue de novo, falha depois que a primeira entrega concluiu: não regrava."""
        sol = task_solicitacao
        pedido = _com_pedido(sol, gcal_status=gcal_status, gcal_payload_hash="hash-publicado")
        antes = _linha_do_google(sol)

        self._marcar(sol, pedido=pedido)

        assert _linha_do_google(sol) == antes
        assert not _erros_auditados(sol).exists()

    def test_mesmo_pedido_em_pending_marca_e_audita(self, task_solicitacao):
        sol = task_solicitacao
        pedido = _com_pedido(sol, gcal_payload_hash="hash-publicado")

        self._marcar(sol, pedido=pedido, operation="cancel")

        linha = _linha_do_google(sol)
        assert linha["gcal_status"] == _ERROR
        assert linha["gcal_last_error"] == "O Google recusou."
        assert linha["gcal_payload_hash"] is None
        assert linha["gcal_pedido"] == pedido
        assert linha["external_event_id"] == sol.external_event_id  # a linha segue re-tentável
        registro = _erros_auditados(sol).get()
        assert registro.details["operation"] == "cancel"
        assert registro.details["error"] == "HttpError 500"

    def test_sem_identificador_em_linha_sem_pedido_marca_como_antes(self, task_solicitacao):
        """Mensagem antiga ou chamada direta: marca em qualquer estado, como sempre fez."""
        sol = task_solicitacao  # PUBLISHED, sem pedido

        self._marcar(sol)

        assert _linha_do_google(sol)["gcal_status"] == _ERROR
        assert _erros_auditados(sol).count() == 1

    def test_marca_trava_a_linha(self, task_solicitacao):
        with CaptureQueriesContext(connection) as consultas:
            self._marcar(task_solicitacao)

        assert _travou_a_solicitacao(consultas.captured_queries)

    def test_marca_confere_o_pedido_na_linha_travada(self, task_solicitacao):
        """Outro pedido (por exemplo, "Tirar do Google") commita enquanto a marca espera a trava: logo antes do
        FOR UPDATE da própria marca, a mesma conexão troca o identificador. Quem conferisse o pedido antes da trava
        gravaria ERROR por cima do pedido mais novo, e a tarefa dele, achando ERROR, não faria nada."""
        sol = task_solicitacao
        pedido = _com_pedido(sol)
        mais_novo = uuid4().hex

        def outro_pedido_antes_da_trava(execute, sql, params, many, context):
            if _travou_a_solicitacao([{"sql": sql}]):
                Solicitacao.objects.filter(pk=sol.pk).update(gcal_pedido=mais_novo)
            return execute(sql, params, many, context)

        with connection.execute_wrapper(outro_pedido_antes_da_trava):
            self._marcar(sol, pedido=pedido)

        linha = _linha_do_google(sol)
        assert (linha["gcal_status"], linha["gcal_pedido"]) == (_PENDING, mais_novo)
        assert not _erros_auditados(sol).exists()

    @pytest.mark.parametrize("gcal_status", ["PUBLISHED", "NONE", "PENDING"])
    def test_marca_da_nova_tentativa_so_grava_sobre_erro(self, task_solicitacao, gcal_status):
        """A nova tentativa só age sobre ERROR, também na mensagem sem identificador (`pedido` None), em que a guarda
        de publicar e cancelar não confere o estado. Sem isso, a marca dela apagaria o PUBLISHED de outra operação."""
        sol = task_solicitacao  # sem pedido
        Solicitacao.objects.filter(pk=sol.pk).update(gcal_status=gcal_status)
        antes = _linha_do_google(sol)

        self._marcar(sol, operation="retry", estado=_ERROR)

        assert _linha_do_google(sol) == antes
        assert not _erros_auditados(sol).exists()

    def test_marca_da_nova_tentativa_grava_sobre_o_erro_do_mesmo_pedido(self, task_solicitacao):
        sol = task_solicitacao
        pedido = _com_pedido(sol, gcal_status=_ERROR, gcal_last_error=_ERRO_DO_PUBLISH)

        self._marcar(sol, pedido=pedido, operation="retry", estado=_ERROR)

        assert _linha_do_google(sol)["gcal_last_error"] == "O Google recusou."
        assert _erros_auditados(sol).get().details["operation"] == "retry"

    def test_previa_segue_sem_gravar(self, task_solicitacao):
        from apps.core.tasks import _mark_gcal_error  # pyright: ignore[reportPrivateUsage]

        antes = _linha_do_google(task_solicitacao)

        _mark_gcal_error(task_solicitacao.id, "O Google recusou.", raw_error="HttpError 500", dry_run=True)

        assert _linha_do_google(task_solicitacao) == antes
        assert not _erros_auditados(task_solicitacao).exists()

    @pytest.mark.parametrize("tarefa", ["publicar", "cancelar"])
    def test_falha_da_tarefa_nao_marca_por_cima_de_pedido_que_chegou_depois(self, task_solicitacao, tarefa):
        """A tarefa passa pela guarda, o Google falha e o rollback solta a linha. Antes da marca de erro, outro
        pedido commita (aqui, na hora em que a tarefa monta o texto do erro). A marca relê sob a trava e não
        grava por cima do pedido mais novo."""
        sol = task_solicitacao
        pedido = _com_pedido(sol)
        mais_novo = uuid4().hex

        def outro_pedido_commita(_erro):
            Solicitacao.objects.filter(pk=sol.pk).update(gcal_pedido=mais_novo)
            return "O Google recusou."

        with (
            patch(_APPLY, side_effect=RuntimeError("Google fora do ar")),
            patch(_CANCEL, side_effect=RuntimeError("Google fora do ar")),
            patch("apps.core.tasks._friendly_gcal_error", side_effect=outro_pedido_commita),
        ):
            resultado = _rodar(tarefa, sol.id, pedido=pedido)

        assert resultado["action"] == "ERROR"
        linha = _linha_do_google(sol)
        assert linha["gcal_status"] == _PENDING
        assert linha["gcal_pedido"] == mais_novo
        assert not _erros_auditados(sol).exists()

    @pytest.mark.parametrize(
        "tarefa, operador",
        [
            ("publicar", "sem_credencial"),
            ("publicar", "ausente"),
            ("publicar", "inexistente"),
            ("cancelar", "sem_credencial"),
        ],
    )
    def test_saida_cedo_do_oauth_com_pedido_superado_nao_muda_a_linha(
        self, task_solicitacao, settings, tarefa, operador
    ):
        """As saídas cedo do modo OAuth (sem operador, operador que não existe, sem credencial Google) marcam
        ERROR antes da trava da tarefa. Com o pedido superado, não mudam a linha.

        Desde o DEF-32 PR 2 o pedido superado nem chega a montar o cliente (TestGuardaAntesDoClienteOAuth). Aqui o
        pedido mais novo chega depois dessa guarda (trocada para dizer que o antigo ainda valia): é a marca que
        segura."""
        settings.GCAL_AUTH_MODE = "oauth"
        sol = task_solicitacao
        _com_pedido(sol)  # o pedido mais novo
        antes = _linha_do_google(sol)
        operadores = {"sem_credencial": UsuarioFactory().pk, "ausente": None, "inexistente": 999_999_999}
        operator_user_id = operadores[operador]

        with patch("apps.core.tasks._pedido_superado", return_value=None):
            resultado = _rodar(tarefa, sol.id, operator_user_id=operator_user_id, pedido=uuid4().hex)

        assert resultado["action"] == "ERROR"
        assert _linha_do_google(sol) == antes
        assert not _erros_auditados(sol).exists()

    @pytest.mark.parametrize("tarefa", ["publicar", "cancelar"])
    def test_falha_ao_gravar_o_erro_faz_a_tarefa_levantar(self, task_solicitacao, tarefa):
        """RED: o `mark_gcal` que falhava era engolido e a tarefa devolvia ERROR com a linha ainda em PENDING,
        para sempre. Agora a falha sobe e a tarefa termina em falha (ou roda de novo, se for de conexão)."""
        from django.db import DatabaseError

        sol = task_solicitacao
        pedido = _com_pedido(sol)

        with (
            patch(_APPLY, side_effect=RuntimeError("Google fora do ar")),
            patch(_CANCEL, side_effect=RuntimeError("Google fora do ar")),
            patch.object(Solicitacao, "mark_gcal", side_effect=DatabaseError("banco fora do ar")),
            pytest.raises(DatabaseError),
        ):
            _rodar(tarefa, sol.id, pedido=pedido)


_FABRICA_DO_CLIENTE = "apps.core.services.gcal_client_factory.get_gcal_client_and_calendar_id"


def _evento_futuro():
    agora = timezone.now()
    return SolicitacaoFactory(
        status="aprovado", inicio=agora + timedelta(days=2), fim=agora + timedelta(days=2, hours=2)
    )


def _pedir(sol, operacao: str) -> str:
    from django.db import transaction

    from apps.core.services.solicitacao_publish import pedir_operacao_gcal

    with transaction.atomic():
        return pedir_operacao_gcal(sol.id, operacao)


def _publicar_com_o_disjuntor_aberto(sol, pedido: str, **kwargs):
    """Roda o publicar com o disjuntor aberto. Devolve (resultado, mock do `apply_async` da nova tentativa)."""
    from apps.core.services.gcal.circuit_breaker import gcal_breaker
    from apps.core.tasks import queue_gcal_sync_retry

    gcal_breaker.open()
    try:
        with patch.object(queue_gcal_sync_retry, "apply_async") as enfileirou:
            resultado = _rodar("publicar", sol.id, pedido=pedido, **kwargs)
    finally:
        gcal_breaker.close()
    return resultado, enfileirou


def _rodar_a_nova_tentativa(enfileirou):
    """Roda a nova tentativa com os argumentos que o publicar mandou para a fila."""
    from apps.core.tasks import queue_gcal_sync_retry

    args, opcoes = enfileirou.call_args
    return queue_gcal_sync_retry(*args[0], **opcoes["kwargs"])


class TestErroDoPublicarENovaTentativa:
    """DEF-32: no erro do publicar, a marca de ERROR vem antes de enfileirar a nova tentativa (que só age sobre
    linha em ERROR), a fila fora do ar não impede a marca, e a nova tentativa leva o identificador do pedido."""

    def test_linha_ja_esta_em_erro_quando_a_nova_tentativa_vai_para_a_fila(self, task_solicitacao):
        """RED: a tentativa era enfileirada com a linha ainda em PENDING; com a fila fora, a exceção saía do
        `except` e a marca de ERROR nem rodava."""
        from apps.core.services.gcal.circuit_breaker import CircuitBreakerError, gcal_breaker
        from apps.core.tasks import queue_gcal_sync_retry

        sol = task_solicitacao
        pedido = _com_pedido(sol)
        visto = {}

        def enfileirar(*_args, **_kwargs):
            visto["gcal_status"] = _linha_do_google(sol)["gcal_status"]

        with (
            patch(_APPLY, side_effect=CircuitBreakerError(gcal_breaker)),
            patch.object(queue_gcal_sync_retry, "apply_async", side_effect=enfileirar) as enfileirou,
        ):
            resultado = _rodar("publicar", sol.id, pedido=pedido)

        assert resultado["action"] == "ERROR"
        assert visto == {"gcal_status": _ERROR}
        enfileirou.assert_called_once_with(
            (sol.id,),
            kwargs={"dry_run": False, "apply_blocked": False, "operator_user_id": None, "pedido": pedido},
            countdown=60,
        )

    def test_fila_fora_ao_enfileirar_a_nova_tentativa_nao_impede_a_marca_de_erro(self, task_solicitacao, caplog):
        from kombu.exceptions import OperationalError as FilaForaDoAr

        from apps.core.services.gcal.circuit_breaker import CircuitBreakerError, gcal_breaker
        from apps.core.tasks import queue_gcal_sync_retry

        sol = task_solicitacao
        pedido = _com_pedido(sol)

        with (
            caplog.at_level(logging.ERROR, logger="apps.core.tasks"),
            patch(_APPLY, side_effect=CircuitBreakerError(gcal_breaker)),
            patch.object(queue_gcal_sync_retry, "apply_async", side_effect=FilaForaDoAr("redis fora do ar")),
        ):
            resultado = _rodar("publicar", sol.id, pedido=pedido)

        assert resultado["action"] == "ERROR"
        assert _linha_do_google(sol)["gcal_status"] == _ERROR
        assert any(
            r.name == "apps.core.tasks" and r.exc_info and isinstance(r.exc_info[1], FilaForaDoAr)
            for r in caplog.records
        ), "a falha ao enfileirar a nova tentativa não foi para o log"

    def test_nova_tentativa_enfileirada_pelo_publicar_publica_quando_o_disjuntor_fecha(self, settings):
        """De ponta a ponta, com o cliente fake: "Publicar" cai no disjuntor aberto (linha em ERROR, tentativa
        na fila com o identificador) → o disjuntor fecha → a tentativa publica.

        RED: a tentativa ia para a fila sem o identificador e, numa linha que tem pedido, não agia nunca."""
        from apps.core.services.gcal_fake_client import FakeCalendarClient

        settings.GCAL_AUTH_MODE = "service_account"
        fake = FakeCalendarClient()
        sol = _evento_futuro()
        eid = f"asv2{sol.id}"

        with patch(_FABRICA_DO_CLIENTE, return_value=(fake, "primary")):
            resultado, enfileirou = _publicar_com_o_disjuntor_aberto(sol, _pedir(sol, "publicar"))
            assert resultado["action"] == "ERROR"
            assert _linha_do_google(sol)["gcal_status"] == _ERROR

            resultado = _rodar_a_nova_tentativa(enfileirou)

        assert resultado["action"] == "CREATE"
        assert fake.get("primary", eid)["status"] == "confirmed"
        linha = _linha_do_google(sol)
        assert (linha["gcal_status"], linha["external_event_id"]) == ("PUBLISHED", eid)

    def test_nova_tentativa_nao_age_depois_de_um_cancelamento_que_falhou(self, settings):
        """De ponta a ponta: publicado → "Reenviar" cai no disjuntor aberto (ERROR, tentativa na fila) → "Tirar
        do Google" também cai (ERROR de novo, agora com o identificador do cancelamento) → o disjuntor fecha e a
        tentativa do reenvio roda. A linha está em ERROR, mas por outro pedido: a tentativa não reenvia o evento
        que a pessoa mandou tirar."""
        from apps.core.services.gcal.circuit_breaker import gcal_breaker
        from apps.core.services.gcal_fake_client import FakeCalendarClient

        settings.GCAL_AUTH_MODE = "service_account"
        fake = FakeCalendarClient()
        sol = _evento_futuro()

        with patch(_FABRICA_DO_CLIENTE, return_value=(fake, "primary")):
            assert _rodar("publicar", sol.id)["action"] == "CREATE"
            resultado, enfileirou = _publicar_com_o_disjuntor_aberto(sol, _pedir(sol, "reenviar"))
            assert resultado["action"] == "ERROR"
            cancelamento = _pedir(sol, "cancelar")
            gcal_breaker.open()
            try:
                assert _rodar("cancelar", sol.id, pedido=cancelamento)["action"] == "ERROR"
            finally:
                gcal_breaker.close()
            antes = _linha_do_google(sol)
            assert (antes["gcal_status"], antes["gcal_pedido"]) == (_ERROR, cancelamento)

            resultado = _rodar_a_nova_tentativa(enfileirou)

        assert resultado["action"] == "SKIP"
        assert _linha_do_google(sol) == antes


_CLIENTE_DO_OPERADOR = "apps.core.services.gcal_client_factory.get_oauth_client_for_user"
_SEM_OPERADOR = "Publicação sem operador identificado. Publique de novo pela tela."


def _google_do_operador():
    """O Google falso no papel do cliente OAuth do operador (o publicar lê `credential.google_email`)."""
    from types import SimpleNamespace

    from apps.core.services.gcal_fake_client import FakeCalendarClient

    google = FakeCalendarClient()
    google.credential = SimpleNamespace(google_email="operadora@example.invalid")
    return google


class TestNovaTentativaOAuth:
    """#2051 (DEF-32 PR 2): no modo OAuth, o de produção, a nova tentativa usa a conta Google de quem pediu a
    publicação, como o publicar, e monta o cliente fora da transação. Antes ela não recebia o operador e caía na
    service account, que não existe em produção: toda tentativa falhava."""

    def test_usa_o_cliente_do_operador(self, settings):
        """De ponta a ponta, com o Google falso: "Publicar" cai no disjuntor aberto e enfileira a tentativa com o
        operador; o disjuntor fecha e a tentativa publica com o cliente dele, sem chamar a service account.

        RED: a tentativa não aceitava o operador (TypeError)."""
        settings.GCAL_AUTH_MODE = "oauth"
        google = _google_do_operador()
        operador = UsuarioFactory()
        sol = _evento_futuro()

        with (
            patch(_CLIENTE_DO_OPERADOR, return_value=(google, "primary")) as cliente_do_operador,
            patch(_FABRICA_DO_CLIENTE) as service_account,
        ):
            resultado, enfileirou = _publicar_com_o_disjuntor_aberto(
                sol, _pedir(sol, "publicar"), operator_user_id=operador.pk
            )
            assert resultado["action"] == "ERROR"
            resultado = _rodar_a_nova_tentativa(enfileirou)

        assert resultado["action"] == "CREATE"
        assert enfileirou.call_args.kwargs["kwargs"]["operator_user_id"] == operador.pk
        service_account.assert_not_called()
        assert [c.args for c in cliente_do_operador.call_args_list] == [(operador,), (operador,)]
        assert google.get("primary", f"asv2{sol.id}")["status"] == "confirmed"
        assert _linha_do_google(sol)["gcal_status"] == "PUBLISHED"
        sucesso = AuditLog.objects.get(action=AuditLog.Action.GCAL_RETRY_SUCCESS, details__solicitacao_id=sol.id)
        assert sucesso.usuario == operador

    def test_monta_o_cliente_fora_da_transacao(self, task_solicitacao, settings):
        """Montar o cliente pode renovar o token; com `invalid_grant`, a renovação apaga a credencial e grava o
        GOOGLE_DISCONNECT antes de levantar (M12-10). Dentro do atomic da tarefa, o rollback desfaria as duas."""
        from apps.core.tasks import queue_gcal_sync_retry

        settings.GCAL_AUTH_MODE = "oauth"
        sol = task_solicitacao
        pedido = _com_pedido(sol, gcal_status=_ERROR, external_event_id=None)
        visto = {}

        def montar(_operador):
            visto["blocos"] = list(connection.atomic_blocks)
            return _google_do_operador(), "primary"

        fora = list(connection.atomic_blocks)
        with patch(_CLIENTE_DO_OPERADOR, side_effect=montar), patch(_APPLY, return_value=_sincronizou(sol)) as aplicar:
            resultado = queue_gcal_sync_retry(sol.id, operator_user_id=UsuarioFactory().pk, pedido=pedido)

        assert resultado["error"] is None
        assert "blocos" in visto, "a tentativa não montou o cliente do operador"
        assert len(visto["blocos"]) == len(fora) and all(
            a is b for a, b in zip(visto["blocos"], fora)
        ), "o cliente foi montado dentro de uma transação aberta pela tentativa"
        assert aplicar.call_args.kwargs["client"] is not None

    def test_sem_credencial_marca_erro_de_reconexao(self, task_solicitacao, settings):
        """Operador sem conta Google conectada (ou com o acesso revogado): a tela pede para reconectar (#2046), sem
        chamar o Google nem a service account."""
        from apps.core.tasks import _MSG_CREDENCIAL_GOOGLE, queue_gcal_sync_retry

        settings.GCAL_AUTH_MODE = "oauth"
        sol = task_solicitacao
        pedido = _com_pedido(sol, gcal_status=_ERROR, gcal_last_error=_ERRO_DO_PUBLISH)
        operador = UsuarioFactory()  # sem GoogleOAuthCredential

        with patch(_APPLY) as aplicar, patch(_FABRICA_DO_CLIENTE) as service_account:
            resultado = queue_gcal_sync_retry(sol.id, operator_user_id=operador.pk, pedido=pedido)

        aplicar.assert_not_called()
        service_account.assert_not_called()
        assert resultado["action"] == "ERROR"
        linha = _linha_do_google(sol)
        assert (linha["gcal_status"], linha["gcal_last_error"]) == (_ERROR, _MSG_CREDENCIAL_GOOGLE)
        registro = _erros_auditados(sol).get()
        assert (registro.details["operation"], registro.details["pedido"]) == ("retry", pedido)
        assert registro.usuario == operador

    def test_mensagem_antiga_sem_operador_nao_cai_na_service_account(self, task_solicitacao, settings):
        """Mensagem enfileirada antes desta mudança, sem o operador: marca ERROR e não publica.

        RED: a tentativa chamava o sync sem cliente, que caía na service account ("Service Account credentials not
        found" em produção)."""
        from apps.core.tasks import queue_gcal_sync_retry

        settings.GCAL_AUTH_MODE = "oauth"
        sol = task_solicitacao
        pedido = _com_pedido(sol, gcal_status=_ERROR, gcal_last_error=_ERRO_DO_PUBLISH)

        with patch(_APPLY) as aplicar, patch(_FABRICA_DO_CLIENTE) as service_account:
            resultado = queue_gcal_sync_retry(sol.id, pedido=pedido)

        aplicar.assert_not_called()
        service_account.assert_not_called()
        assert resultado["action"] == "ERROR"
        linha = _linha_do_google(sol)
        assert (linha["gcal_status"], linha["gcal_last_error"]) == (_ERROR, _SEM_OPERADOR)
        assert _erros_auditados(sol).get().details["operation"] == "retry"

    @pytest.mark.parametrize(
        "mudanca, texto",
        [
            ("edicao_que_rebaixa", _EVENTO_MUDOU),
            ("evento_ja_terminou", _EVENTO_TERMINOU),
            ("cancelado_na_agenda", _EVENTO_CANCELADO_NA_AGENDA),
        ],
    )
    def test_nao_apaga_do_google_o_evento_que_deixou_de_poder_ser_reenviado(self, settings, mudanca, texto):
        """Revisão do PR 2: evento aprovado no Google; o "Reenviar" cai no disjuntor (ERROR, tentativa na fila com o
        operador); na espera, a edição devolve o evento para aprovação. A tentativa achava o pedido e o ERROR e
        mandava o DELETE com a conta do operador: o evento sumia da agenda sem ninguém pedir. Sob a trava ela exige o
        que a entrada exigiu (aprovado e `motivo_nao_publicavel(reenvio=True)` vazio) e não chama o Google. O texto
        segue a causa: só manda publicar de novo quando a tela aceita (rodada 2 da revisão).

        RED: `client.delete` era chamado."""
        from apps.core.tasks import queue_gcal_sync_retry

        settings.GCAL_AUTH_MODE = "oauth"
        google = _google_do_operador()
        sol = _evento_futuro()
        eid = f"asv2{sol.id}"
        google.insert("primary", eid, {"summary": "Evento no Google"})
        pedido = _com_pedido(sol, gcal_status=_ERROR, external_event_id=eid, gcal_last_error=_ERRO_DO_PUBLISH)
        if mudanca == "edicao_que_rebaixa":
            Solicitacao.objects.filter(pk=sol.pk).update(status="pendente")
        elif mudanca == "evento_ja_terminou":
            Solicitacao.objects.filter(pk=sol.pk).update(
                inicio=timezone.now() - timedelta(hours=3), fim=timezone.now() - timedelta(hours=1)
            )
        else:
            Solicitacao.objects.filter(pk=sol.pk).update(cancelado_na_agenda=True)

        with (
            patch(_CLIENTE_DO_OPERADOR, return_value=(google, "primary")),
            patch.object(google, "delete", wraps=google.delete) as apagou,
            patch.object(google, "update", wraps=google.update) as atualizou,
        ):
            resultado = queue_gcal_sync_retry(sol.id, operator_user_id=UsuarioFactory().pk, pedido=pedido)

        apagou.assert_not_called()
        atualizou.assert_not_called()
        assert google.get("primary", eid)["status"] == "confirmed"
        assert resultado["action"] == "ERROR"
        linha = _linha_do_google(sol)
        assert (linha["gcal_status"], linha["external_event_id"]) == (_ERROR, eid)
        assert linha["gcal_last_error"] == texto
        assert _erros_auditados(sol).get().details["operation"] == "retry"
        assert not AuditLog.objects.filter(action=AuditLog.Action.GCAL_RETRY_SUCCESS, details__solicitacao_id=sol.id)

    def _rodar_so_criar(self, settings, google, sol, pedido, repeticoes=0):
        """Roda a nova tentativa OAuth com o Google falso dado; devolve (resultado, mock do `retry`)."""
        from celery.exceptions import Retry

        settings.GCAL_AUTH_MODE = "oauth"
        nova_tentativa = _tarefa("nova_tentativa")
        resultado = None
        nova_tentativa.push_request(retries=repeticoes)
        try:
            with (
                patch(_CLIENTE_DO_OPERADOR, return_value=(google, "primary")),
                patch.object(nova_tentativa, "retry", side_effect=Retry()) as nova_execucao,
            ):
                try:
                    resultado = nova_tentativa.run(sol.id, operator_user_id=UsuarioFactory().pk, pedido=pedido)
                except Retry:
                    pass
        finally:
            nova_tentativa.pop_request()
        return resultado, nova_execucao

    @pytest.mark.parametrize("status_no_google", ["cancelled", "confirmed"])
    def test_evento_que_ja_existe_no_google_nao_e_escrito(self, settings, status_no_google):
        """Rodada 4 da revisão do DEF-32 PR 2: a nova tentativa só cria. O `asv2{id}` que o GET acha, apagado
        (`cancelled`) ou não, pode ter sido criado pela 1ª publicação (a resposta se perdeu) e depois apagado ou
        editado no Google, ou tirado pelo próprio sistema antes. Nenhum desses casos se decide sozinho: ela não escreve
        e devolve para a pessoa.

        RED: o ADOPT mandava o UPDATE (cancelled voltava a confirmed; a edição feita no Google se perdia)."""
        google = _google_do_operador()
        sol = _evento_futuro()
        eid = f"asv2{sol.id}"
        google.insert("primary", eid, {"summary": "Editado no Google"})
        if status_no_google == "cancelled":
            google.delete("primary", eid)
        pedido = _com_pedido(sol, gcal_status=_ERROR, gcal_last_error=_ERRO_DO_PUBLISH)

        with (
            patch.object(google, "update", wraps=google.update) as atualizou,
            patch.object(google, "insert", wraps=google.insert) as inseriu,
        ):
            resultado, _ = self._rodar_so_criar(settings, google, sol, pedido)

        atualizou.assert_not_called()
        inseriu.assert_not_called()
        assert google.get("primary", eid)["status"] == status_no_google
        assert google.get("primary", eid)["summary"] == "Editado no Google"
        assert resultado is not None and resultado["action"] == "ERROR"
        linha = _linha_do_google(sol)
        assert (linha["gcal_status"], linha["external_event_id"], linha["gcal_last_error"]) == (
            _ERROR,
            None,
            _ESTAVA_FORA_DO_AR,
        )
        assert not AuditLog.objects.filter(action=AuditLog.Action.GCAL_RETRY_SUCCESS, details__solicitacao_id=sol.id)

    def test_insert_que_volta_409_nao_vira_adopt(self, settings):
        """O GET não acha o evento, mas o insert volta 409 (o id já existe: o GET falhou antes, ou a conta não o via).
        O `_executar_uma_vez` devolve None e o publicar faria ADOPT com o UPDATE. A nova tentativa não: devolve para a
        pessoa.

        RED: o `update` era chamado."""
        google = _google_do_operador()
        sol = _evento_futuro()
        pedido = _com_pedido(sol, gcal_status=_ERROR, gcal_last_error=_ERRO_DO_PUBLISH)

        with (
            patch.object(google, "insert", side_effect=_http_error_do_google(409)),
            patch.object(google, "update", wraps=google.update) as atualizou,
        ):
            resultado, _ = self._rodar_so_criar(settings, google, sol, pedido)

        atualizou.assert_not_called()
        assert resultado is not None and resultado["action"] == "ERROR"
        assert _linha_do_google(sol)["gcal_last_error"] == _ESTAVA_FORA_DO_AR
        assert not AuditLog.objects.filter(action=AuditLog.Action.GCAL_RETRY_SUCCESS, details__solicitacao_id=sol.id)

    def test_get_que_falha_nao_segue_para_o_insert(self, settings):
        """O GET do `asv2{id}` que levanta (503) sobe: a falha é passageira e a tentativa repete, sem o insert que
        poderia voltar 409 e virar ADOPT de um evento apagado.

        RED: o erro do GET era engolido, o insert voltava 409 e o UPDATE trazia o evento de volta."""
        google = _google_do_operador()
        sol = _evento_futuro()
        pedido = _com_pedido(sol, gcal_status=_ERROR, gcal_last_error=_ERRO_DO_PUBLISH)

        with (
            patch.object(google, "get", side_effect=_http_error_do_google(503)),
            patch.object(google, "insert", side_effect=_http_error_do_google(409)) as inseriu,
            patch.object(google, "update", wraps=google.update) as atualizou,
        ):
            _, nova_execucao = self._rodar_so_criar(settings, google, sol, pedido)

        inseriu.assert_not_called()
        atualizou.assert_not_called()
        nova_execucao.assert_called_once()
        assert _linha_do_google(sol)["gcal_last_error"] == _ERRO_DO_PUBLISH

    def test_evento_que_o_get_nao_acha_e_criado(self, settings):
        """O caso que a nova tentativa resolve sozinha: o evento não existe, o insert cria, e só aí vale o registro
        verde."""
        google = _google_do_operador()
        sol = _evento_futuro()
        pedido = _com_pedido(sol, gcal_status=_ERROR, gcal_last_error=_ERRO_DO_PUBLISH)

        resultado, _ = self._rodar_so_criar(settings, google, sol, pedido)

        assert resultado is not None and resultado["action"] == "CREATE"
        assert google.get("primary", f"asv2{sol.id}")["status"] == "confirmed"
        assert _linha_do_google(sol)["gcal_status"] == "PUBLISHED"
        sucesso = AuditLog.objects.get(action=AuditLog.Action.GCAL_RETRY_SUCCESS, details__solicitacao_id=sol.id)
        assert sucesso.details["action"] == "CREATE"

    @pytest.mark.parametrize("repeticoes", [0, 10], ids=["pede_nova_execucao", "na_ultima_desiste"])
    def test_falha_passageira_ao_renovar_o_token_repete_como_o_disjuntor(self, task_solicitacao, settings, repeticoes):
        """Revisão do PR 2: na queda em que a tentativa existe para esperar, o token do operador (1 h) pode vencer, e a
        renovação falha pela rede ou com 5xx (`FalhaPassageiraAoRenovarToken`, do token_manager). Isso é passageiro: a
        tentativa pede nova execução, no mesmo limite, e na última desiste com registro.

        RED: a tentativa encerrava na 1ª execução, com o texto cru do erro de rede na tela."""
        from apps.core.services.oauth.token_manager import FalhaPassageiraAoRenovarToken

        resultado, nova_execucao, linha, sol = self._renovar_e_rodar(
            task_solicitacao, settings, repeticoes, FalhaPassageiraAoRenovarToken("oauth2.googleapis.com fora do ar")
        )

        if repeticoes == 0:
            nova_execucao.assert_called_once()
            assert nova_execucao.call_args.kwargs["countdown"] == 60
            assert linha["gcal_last_error"] == _ERRO_DO_PUBLISH
            assert not _erros_auditados(sol).exists()
        else:
            nova_execucao.assert_not_called()
            assert resultado is not None and resultado["action"] == "ERROR"
            assert linha["gcal_last_error"] == _DESISTIU
            assert _erros_auditados(sol).get().details["operation"] == "retry"

    def test_erro_de_configuracao_ao_renovar_o_token_encerra_na_hora(self, task_solicitacao, settings):
        """Rodada 2 da revisão: o 401 `invalid_client` (segredo do OAuth trocado, cliente desativado) não passa com o
        tempo. A tentativa encerra na hora, sem culpar o Google.

        RED: repetia por ~11 min e terminava dizendo que o Google seguiu falhando."""
        resultado, nova_execucao, linha, sol = self._renovar_e_rodar(
            task_solicitacao,
            settings,
            0,
            Exception("Falha ao atualizar token Google: 401 Client Error: Unauthorized (invalid_client)"),
        )

        nova_execucao.assert_not_called()
        assert resultado is not None and resultado["action"] == "ERROR"
        assert linha["gcal_last_error"] == "Não foi possível renovar o acesso ao Google. Avise o suporte."
        assert _erros_auditados(sol).get().details["operation"] == "retry"

    def _renovar_e_rodar(self, sol, settings, repeticoes, erro):
        """Roda a nova tentativa OAuth com o token do operador vencido e a renovação levantando `erro`."""
        from celery.exceptions import Retry

        from apps.core.models import GoogleOAuthCredential
        from apps.core.services.google_oauth import _encrypt_token

        settings.GCAL_AUTH_MODE = "oauth"
        pedido = _com_pedido(sol, gcal_status=_ERROR, gcal_last_error=_ERRO_DO_PUBLISH)
        operador = UsuarioFactory()
        GoogleOAuthCredential.objects.create(
            user=operador,
            google_email="operadora@example.invalid",
            access_token_encrypted=_encrypt_token("vencido"),
            refresh_token_encrypted=_encrypt_token("refresh"),
            token_expiry=timezone.now() - timedelta(minutes=5),
        )
        nova_tentativa = _tarefa("nova_tentativa")
        resultado = None

        nova_tentativa.push_request(retries=repeticoes)
        try:
            with (
                patch("apps.core.services.google_oauth.refresh_access_token_safe", side_effect=erro),
                patch(_APPLY) as aplicar,
                patch.object(nova_tentativa, "retry", side_effect=Retry()) as nova_execucao,
            ):
                try:
                    resultado = nova_tentativa.run(sol.id, operator_user_id=operador.pk, pedido=pedido)
                except Retry:
                    pass
        finally:
            nova_tentativa.pop_request()

        aplicar.assert_not_called()
        return resultado, nova_execucao, _linha_do_google(sol), sol


def test_publicar_com_falha_passageira_ao_renovar_o_token_tem_texto_proprio(task_solicitacao, settings):
    """Rodada 2 da revisão: no Publicar com o token do operador vencido, a renovação falha pela rede ou com 5xx (fora
    do disjuntor). A tela mostrava o erro cru ("HTTPSConnectionPool(host='oauth2.googleapis.com'..."). Agora tem
    texto próprio, que manda publicar de novo.

    RED: `gcal_last_error` era o `str(e)` do erro de rede."""
    from apps.core.models import GoogleOAuthCredential
    from apps.core.services.google_oauth import _encrypt_token
    from apps.core.services.oauth.token_manager import FalhaPassageiraAoRenovarToken

    settings.GCAL_AUTH_MODE = "oauth"
    sol = task_solicitacao
    pedido = _com_pedido(sol)
    operador = UsuarioFactory()
    GoogleOAuthCredential.objects.create(
        user=operador,
        google_email="operadora@example.invalid",
        access_token_encrypted=_encrypt_token("vencido"),
        refresh_token_encrypted=_encrypt_token("refresh"),
        token_expiry=timezone.now() - timedelta(minutes=5),
    )

    with (
        patch(
            "apps.core.services.google_oauth.refresh_access_token_safe",
            side_effect=FalhaPassageiraAoRenovarToken("HTTPSConnectionPool(host='oauth2.googleapis.com')"),
        ),
        patch(_APPLY) as aplicar,
    ):
        resultado = _rodar("publicar", sol.id, operator_user_id=operador.pk, pedido=pedido)

    aplicar.assert_not_called()
    assert resultado["action"] == "ERROR"
    assert _linha_do_google(sol)["gcal_last_error"] == (
        "Não foi possível falar com o Google para renovar o acesso. Publique de novo daqui a pouco."
    )


# As três tarefas que as entradas enfileiram com o pedido; a nova tentativa fica de fora.
_TAREFAS_DAS_ENTRADAS = pytest.mark.parametrize("tarefa", ["publicar", "cancelar", "cancelar_na_agenda"])
_MARCAR = "apps.core.services.gcal_sync_service.marcar_cancelado_no_google"


class TestGuardaAntesDoClienteOAuth:
    """TD-N1 (DEF-32 PR 2): no modo OAuth, a guarda do pedido roda também antes de montar o cliente do operador, que
    pode renovar o token (chamada ao Google, credencial gravada, `GOOGLE_REFRESH_TOKEN`). Pedido superado e mensagem
    entregue de novo depois de concluída devolvem SKIP sem montar o cliente. A leitura é sob trava, como a do corpo
    (a tarefa que chega antes do commit da entrada espera; ver test_gcal_pedido_de_operacao)."""

    @pytest.mark.parametrize("situacao", ["superado", "ja_concluido"])
    @pytest.mark.parametrize("tarefa", ["publicar", "cancelar", "cancelar_na_agenda", "nova_tentativa"])
    def test_pedido_superado_nao_monta_o_cliente_oauth(self, task_solicitacao, settings, tarefa, situacao):
        """RED: o cliente era montado antes da trava e da guarda."""
        settings.GCAL_AUTH_MODE = "oauth"
        settings.CON08_CANCELAR_NA_AGENDA = True
        sol = task_solicitacao
        if situacao == "superado":
            _com_pedido(sol, gcal_status=_estado_em_que_age(tarefa))  # o pedido mais novo
            pedido = uuid4().hex  # a mensagem do pedido antigo
        else:
            pedido = _com_pedido(sol, gcal_status="PUBLISHED")  # a mesma mensagem, depois de concluída
        antes = _linha_do_google(sol)

        with (
            patch(_CLIENTE_DO_OPERADOR) as cliente_do_operador,
            patch(_APPLY) as aplicar,
            patch(_CANCEL) as cancelar,
            patch(_MARCAR) as marcar,
        ):
            resultado = _rodar(tarefa, sol.id, operator_user_id=UsuarioFactory().pk, pedido=pedido)

        cliente_do_operador.assert_not_called()
        aplicar.assert_not_called()
        cancelar.assert_not_called()
        marcar.assert_not_called()
        assert resultado["action"] == "SKIP"
        assert _linha_do_google(sol) == antes
        assert not AuditLog.objects.filter(details__solicitacao_id=sol.id).exists()

    @pytest.mark.parametrize("tarefa", ["publicar", "cancelar", "cancelar_na_agenda", "nova_tentativa"])
    def test_guarda_antes_do_cliente_trava_a_linha(self, task_solicitacao, settings, tarefa):
        """A guarda antes do cliente lê a linha com FOR UPDATE: sem a trava, a tarefa que chega antes do commit da
        entrada veria a linha sem o pedido e daria SKIP."""
        settings.GCAL_AUTH_MODE = "oauth"
        settings.CON08_CANCELAR_NA_AGENDA = True
        sol = task_solicitacao
        pedido = _pedido_em_que_age(sol, tarefa)
        travou_antes_do_cliente = {}

        def montar(_operador):
            travou_antes_do_cliente["sim"] = _travou_a_solicitacao(consultas.captured_queries)
            return _google_do_operador(), "primary"

        with (
            CaptureQueriesContext(connection) as consultas,
            patch(_CLIENTE_DO_OPERADOR, side_effect=montar),
            patch(_APPLY, return_value=_sincronizou(sol)),
            patch(_CANCEL, return_value=_apagou(sol)),
            patch(_MARCAR, return_value=_marcou(sol)),
        ):
            resultado = _rodar(tarefa, sol.id, operator_user_id=UsuarioFactory().pk, pedido=pedido)

        assert resultado["error"] is None
        assert travou_antes_do_cliente == {"sim": True}


def _marcou(sol):
    from apps.core.services.gcal.sync import SyncOutcome

    return SyncOutcome(action="UPDATE", solicitation_id=sol.id, external_event_id=sol.external_event_id, summary="")


class TestFalhaDeBancoPedeNovaExecucao:
    """DEF-32: OperationalError ou InterfaceError que escapa da tarefa (na prática, a marca de ERROR que falha) faz
    o Celery rodar a tarefa de novo, e a nova execução passa pela guarda do pedido. DEF-32 PR 2: as esperas crescem
    (60, 120, 240, 480, 600 e 600 s, cerca de 35 min) e a tarefa não grava STARTED, que falhava antes do corpo com o
    banco fora e fazia o Celery confirmar a mensagem sem rodar a tarefa (CO-1 da revisão do PR 1). Os testes trocam
    o `retry`: o pedido de nova execução aparece sem um worker de verdade."""

    @_TAREFAS_DAS_ENTRADAS
    def test_tarefa_repete_em_falha_de_conexao_com_o_banco(self, tarefa):
        from django.db import InterfaceError, OperationalError

        assert {OperationalError, InterfaceError} <= set(getattr(_tarefa(tarefa), "autoretry_for", ()))

    @_TAREFAS_DAS_ENTRADAS
    def test_tarefas_com_pedido_nao_gravam_started_e_repetem_com_espera_crescente(self, tarefa):
        """O ajuste por tarefa vence o `CELERY_TASK_TRACK_STARTED` global, que segue ligado para as outras."""
        tarefa_ = _tarefa(tarefa)

        assert tarefa_.track_started is False
        assert (tarefa_.retry_backoff, tarefa_.retry_backoff_max, tarefa_.retry_jitter, tarefa_.max_retries) == (
            60,
            600,
            False,
            6,
        )

    @_TAREFAS_DAS_ENTRADAS
    def test_conexao_que_cai_ao_gravar_o_erro_pede_nova_execucao(self, task_solicitacao, settings, tarefa):
        """O Google falha e, na hora de marcar ERROR, o banco está fora: a tarefa pede nova execução ao Celery
        com o erro do banco."""
        from django.db import OperationalError

        from celery.exceptions import Retry

        settings.CON08_CANCELAR_NA_AGENDA = True
        sol = task_solicitacao
        pedido = _com_pedido(sol)

        with (
            patch(_APPLY, side_effect=RuntimeError("Google fora do ar")),
            patch(_CANCEL, side_effect=RuntimeError("Google fora do ar")),
            patch(_MARCAR, side_effect=RuntimeError("Google fora do ar")),
            patch.object(Solicitacao, "mark_gcal", side_effect=OperationalError("conexão com o banco caiu")),
            patch.object(_tarefa(tarefa), "retry", side_effect=Retry()) as nova_execucao,
            pytest.raises(Retry),
        ):
            _rodar(tarefa, sol.id, pedido=pedido)

        nova_execucao.assert_called_once()
        assert isinstance(nova_execucao.call_args.kwargs["exc"], OperationalError)

    @pytest.mark.parametrize("repeticoes, espera", [(0, 60), (1, 120), (2, 240), (3, 480), (4, 600), (5, 600)])
    def test_espera_entre_as_execucoes_cresce_ate_dez_minutos(self, task_solicitacao, repeticoes, espera):
        """Sem sorteio: a 1ª nova execução vem 60 s depois, e a espera dobra até o teto de 600 s."""
        from django.db import OperationalError

        from celery.exceptions import Retry

        tarefa_ = _tarefa("publicar")
        sol = task_solicitacao
        pedido = _com_pedido(sol)

        tarefa_.push_request(retries=repeticoes)  # `run`, e não a chamada, para a tarefa ver as repetições
        try:
            with (
                patch(_APPLY, side_effect=RuntimeError("Google fora do ar")),
                patch.object(Solicitacao, "mark_gcal", side_effect=OperationalError("conexão com o banco caiu")),
                patch.object(tarefa_, "retry", side_effect=Retry()) as nova_execucao,
                pytest.raises(Retry),
            ):
                tarefa_.run(sol.id, pedido=pedido)
        finally:
            tarefa_.pop_request()

        assert nova_execucao.call_args.kwargs["countdown"] == espera

    def test_reexecucao_do_publicar_nao_ressuscita_o_evento_apagado(self, settings):
        """Rodada 5 da revisão do DEF-32 PR 2: a 1ª execução cria o evento no Google, mas o commit falha
        (OperationalError) e a marca de ERROR também; o Celery reexecuta. Entre as execuções alguém apaga o evento no
        Google. A reexecução achava o `asv2{id}` cancelado e fazia o ADOPT (UPDATE com status confirmed). Agora ela
        segue a regra da nova tentativa: só cria; o que já existe volta para a pessoa.

        RED: o `update` era chamado e o evento voltava a `confirmed`."""
        from django.db import OperationalError

        from celery.exceptions import Retry

        from apps.core.services.gcal_fake_client import FakeCalendarClient

        settings.GCAL_AUTH_MODE = "service_account"
        fake = FakeCalendarClient()
        sol = _evento_futuro()
        eid = f"asv2{sol.id}"
        pedido = _pedir(sol, "publicar")
        publicar = _tarefa("publicar")
        marca_original = Solicitacao.mark_gcal
        registro_original = AuditLog.objects.create

        def marca_falha_no_erro(s, *args, **kwargs):
            if kwargs.get("status") == _ERROR:
                raise OperationalError("conexão com o banco caiu")
            return marca_original(s, *args, **kwargs)

        def commit_falha(*args, **kwargs):
            if kwargs.get("action") == AuditLog.Action.PUBLISH_GCAL:
                raise OperationalError("conexão com o banco caiu")
            return registro_original(*args, **kwargs)

        with patch(_FABRICA_DO_CLIENTE, return_value=(fake, "primary")):
            with (
                patch.object(Solicitacao, "mark_gcal", autospec=True, side_effect=marca_falha_no_erro),
                patch.object(AuditLog.objects, "create", side_effect=commit_falha),
                patch.object(publicar, "retry", side_effect=Retry()),
                pytest.raises(Retry),
            ):
                _rodar("publicar", sol.id, pedido=pedido)
            assert fake.get("primary", eid)["status"] == "confirmed", "a 1ª execução criou o evento"
            assert _linha_do_google(sol)["external_event_id"] is None, "o commit falhou"
            fake.delete("primary", eid)  # apagado no Google entre as execuções

            publicar.push_request(retries=1)
            try:
                with patch.object(fake, "update", wraps=fake.update) as atualizou:
                    resultado = publicar.run(sol.id, pedido=pedido)
            finally:
                publicar.pop_request()

        atualizou.assert_not_called()
        assert fake.get("primary", eid)["status"] == "cancelled"
        assert resultado["action"] == "ERROR"
        linha = _linha_do_google(sol)
        assert (linha["gcal_status"], linha["gcal_last_error"]) == (_ERROR, _ESTAVA_FORA_DO_AR)

    def test_reexecucao_do_publicar_com_o_evento_ja_no_google_nao_chama_o_google(self, task_solicitacao):
        """Na reexecução, a linha com id (reenviar, reaplicar) já está no Google: nada de UPDATE sozinho, minutos
        depois; marca ERROR e devolve para a pessoa."""
        sol = task_solicitacao  # tem external_event_id
        pedido = _com_pedido(sol)
        publicar = _tarefa("publicar")

        publicar.push_request(retries=1)
        try:
            with patch(_APPLY) as aplicar:
                resultado = publicar.run(sol.id, pedido=pedido)
        finally:
            publicar.pop_request()

        aplicar.assert_not_called()
        assert resultado["action"] == "ERROR"
        linha = _linha_do_google(sol)
        assert (linha["gcal_status"], linha["external_event_id"], linha["gcal_last_error"]) == (
            _ERROR,
            sol.external_event_id,
            _ESTAVA_FORA_DO_AR,
        )
        assert _erros_auditados(sol).get().details["operation"] == "publish"

    @_TAREFAS_DAS_ENTRADAS
    def test_banco_fora_quando_a_mensagem_chega_nao_impede_a_tarefa_de_rodar(self, task_solicitacao, settings, tarefa):
        """Com o tracer de verdade do worker e o resultado no banco fora do ar só na gravação de STARTED.

        RED: a gravação de STARTED vinha antes do corpo da tarefa; falhando, o Celery confirmava a mensagem sem rodar
        a tarefa (o `autoretry_for` só envolve o corpo), e a linha ficava em PENDING."""
        from django.db import OperationalError

        from celery import states
        from celery.app.trace import build_tracer  # pyright: ignore[reportMissingImports]

        settings.CON08_CANCELAR_NA_AGENDA = True
        sol = task_solicitacao
        pedido = _com_pedido(sol)
        tarefa_ = _tarefa(tarefa)

        def gravar_resultado(_task_id, _result, state, *_args, **_kwargs):
            if state == states.STARTED:
                raise OperationalError("banco fora do ar")

        tracer = build_tracer(tarefa_.name, tarefa_, eager=False, propagate=False, app=tarefa_.app)
        with (
            patch.object(tarefa_.backend, "store_result", side_effect=gravar_resultado),
            patch(_APPLY, return_value=_sincronizou(sol)) as aplicar,
            patch(_CANCEL, return_value=_apagou(sol)) as cancelar,
            patch(_MARCAR, return_value=_marcou(sol)) as marcar,
        ):
            tracer("id-da-mensagem", (sol.id,), {"pedido": pedido}, {"delivery_info": {}})

        chamou_o_google = {"publicar": aplicar, "cancelar": cancelar, "cancelar_na_agenda": marcar}[tarefa]
        chamou_o_google.assert_called_once()
        desfecho = {"publicar": "PUBLISH_GCAL", "cancelar": "CANCEL_GCAL", "cancelar_na_agenda": "CANCELAR_NA_AGENDA"}
        assert AuditLog.objects.filter(action=desfecho[tarefa], details__pedido=pedido).exists()


def _pulou(sol):
    from apps.core.services.gcal.sync import SyncOutcome

    return SyncOutcome(action="SKIP", solicitation_id=sol.id, external_event_id=sol.external_event_id, summary="")


class TestPublicarNaoTerminaEmPending:
    """DEF-32: a tarefa de publicar que agiu sobre um pedido não deixa a linha em PENDING. O `apply` não grava
    nada quando devolve SKIP (evento que deixou de estar aprovado e não tem id; reaplicar sem mudança): a tarefa
    fecha o pedido, com PUBLISHED se o evento segue aprovado e no Google, com ERROR e o motivo se não."""

    def test_evento_que_deixou_de_estar_aprovado_termina_em_erro_com_o_motivo(self, settings):
        """Com o cliente fake: "Publicar" é pedido, a aprovação é desfeita e só então a tarefa roda.

        RED: o sync devolvia SKIP sem gravar e a linha ficava em PENDING para sempre."""
        from apps.core.services.gcal_fake_client import FakeCalendarClient

        settings.GCAL_AUTH_MODE = "service_account"
        fake = FakeCalendarClient()
        sol = _evento_futuro()
        pedido = _pedir(sol, "publicar")
        Solicitacao.objects.filter(pk=sol.pk).update(status="pendente")

        with patch(_FABRICA_DO_CLIENTE, return_value=(fake, "primary")):
            resultado = _rodar("publicar", sol.id, pedido=pedido)

        assert resultado["action"] == "SKIP"
        assert fake.list_events("primary") == []
        linha = _linha_do_google(sol)
        assert linha["gcal_status"] == _ERROR
        assert linha["gcal_last_error"] == (
            "A publicação não foi feita porque o evento deixou de estar aprovado. Aprove de novo e publique."
        )
        assert linha["external_event_id"] is None

    def test_reaplicar_sem_mudanca_termina_publicado_com_o_mesmo_hash(self, settings):
        """Com o cliente fake: publicado → "Reaplicar" sem nada ter mudado. O hash é o mesmo, o sync devolve
        SKIP sem gravar no Google (uma leitura do evento) e a linha volta a PUBLISHED com o hash que tinha.

        RED: o lote de reaplicar não marcava nada; marcando PENDING, o SKIP deixaria a linha presa."""
        from apps.core.services.gcal_fake_client import FakeCalendarClient

        settings.GCAL_AUTH_MODE = "service_account"
        fake = FakeCalendarClient()
        sol = _evento_futuro()

        with patch(_FABRICA_DO_CLIENTE, return_value=(fake, "primary")):
            assert _rodar("publicar", sol.id)["action"] == "CREATE"
            publicado = _linha_do_google(sol)
            pedido = _pedir(sol, "reaplicar")
            with patch.object(fake, "update", wraps=fake.update) as atualizou:
                resultado = _rodar("publicar", sol.id, pedido=pedido)

        assert resultado["action"] == "SKIP"
        atualizou.assert_not_called()
        linha = _linha_do_google(sol)
        assert linha["gcal_status"] == "PUBLISHED"
        assert linha["gcal_payload_hash"] == publicado["gcal_payload_hash"]
        assert linha["gcal_payload_hash"]
        assert linha["gcal_last_error"] == ""
        assert linha["external_event_id"] == publicado["external_event_id"]

    def test_pedido_nao_muda_updated_at_e_por_isso_o_reaplicar_sem_mudanca_da_skip(self, settings):
        """O hash do payload inclui `updated_at` (`extendedProperties.private.last_updated`). Se o pedido
        gravasse `updated_at`, todo reaplicar viraria UPDATE e, com `GCAL_SEND_UPDATES=all`, mandaria o convite
        de novo a todos sem mudança nenhuma. É por isso que `pedir_operacao_gcal` não grava `updated_at`, e que
        os lotes de publicar e de reenviar, que gravavam, deixaram de gravar."""
        from apps.core.services.gcal_fake_client import FakeCalendarClient

        settings.GCAL_AUTH_MODE = "service_account"
        fake = FakeCalendarClient()
        sol = _evento_futuro()

        def updated_at():
            return Solicitacao.objects.values_list("updated_at", flat=True).get(pk=sol.pk)

        with patch(_FABRICA_DO_CLIENTE, return_value=(fake, "primary")):
            assert _rodar("publicar", sol.id)["action"] == "CREATE"
            antes = updated_at()
            pedido = _pedir(sol, "reaplicar")
            assert updated_at() == antes
            with patch.object(fake, "update", wraps=fake.update) as atualizou:
                resultado = _rodar("publicar", sol.id, pedido=pedido)

        assert resultado["action"] == "SKIP"
        atualizou.assert_not_called()

    def test_skip_de_evento_aprovado_sem_id_termina_em_erro(self, task_solicitacao):
        """Aprovado, sem id do evento e o sync não fez nada: o Google não confirmou; a linha não fica em PENDING."""
        sol = task_solicitacao
        pedido = _com_pedido(sol, external_event_id=None)

        with patch(_APPLY, return_value=_pulou(sol)):
            resultado = _rodar("publicar", sol.id, pedido=pedido)

        assert resultado["action"] == "SKIP"
        linha = _linha_do_google(sol)
        assert linha["gcal_status"] == _ERROR
        assert linha["gcal_last_error"] == "O Google não confirmou a publicação. Publique de novo."

    def test_skip_em_que_o_sync_ja_marcou_erro_fica_com_o_erro_do_sync(self, task_solicitacao):
        """Sem `GCAL_CLIENT`, o sync marca ERROR e devolve SKIP: a linha já saiu de PENDING e a tarefa não regrava."""
        sol = task_solicitacao
        pedido = _com_pedido(sol)

        def marca_erro_e_pula(s, **_kwargs):
            s.mark_gcal(status=_ERROR, error="GCAL_CLIENT não configurado")
            return _pulou(s)

        with patch(_APPLY, side_effect=marca_erro_e_pula):
            _rodar("publicar", sol.id, pedido=pedido)

        linha = _linha_do_google(sol)
        assert (linha["gcal_status"], linha["gcal_last_error"]) == (_ERROR, "GCAL_CLIENT não configurado")

    @pytest.mark.parametrize("chamada", ["sem_pedido", "previa"])
    def test_skip_sem_pedido_ou_na_previa_nao_grava(self, task_solicitacao, chamada):
        """Mensagem antiga, chamada direta e prévia seguem como antes: o SKIP não toca a linha."""
        sol = task_solicitacao
        Solicitacao.objects.filter(pk=sol.pk).update(gcal_status=_PENDING)
        antes = _linha_do_google(sol)
        kwargs = {"dry_run": True} if chamada == "previa" else {}

        with patch(_APPLY, return_value=_pulou(sol)):
            resultado = _rodar("publicar", sol.id, **kwargs)

        assert resultado["action"] == "SKIP"
        assert _linha_do_google(sol) == antes


class TestDesfechoRegistraOPedido:
    """DEF-32: o AuditLog do desfecho leva o identificador do pedido (`details.pedido`), como o `*_REQUESTED`. O
    lote não grava `*_REQUESTED`: é pelo desfecho que se casa o pedido com o que aconteceu com ele."""

    @pytest.mark.parametrize(
        "tarefa, google_falha, acao",
        [
            ("publicar", False, "PUBLISH_GCAL"),
            ("cancelar", False, "CANCEL_GCAL"),
            ("nova_tentativa", False, "GCAL_RETRY_SUCCESS"),
            ("publicar", True, "PUBLISH_GCAL_ERROR"),
            ("cancelar", True, "PUBLISH_GCAL_ERROR"),
            ("nova_tentativa", True, "PUBLISH_GCAL_ERROR"),
        ],
    )
    def test_desfecho_leva_o_pedido(self, task_solicitacao, tarefa, google_falha, acao):
        sol = task_solicitacao
        pedido = _pedido_em_que_age(sol, tarefa)
        if google_falha:
            aplicar = cancelar = {"side_effect": RuntimeError("Google fora do ar")}
        else:
            aplicar, cancelar = {"return_value": _sincronizou(sol)}, {"return_value": _apagou(sol)}

        with patch(_APPLY, **aplicar), patch(_CANCEL, **cancelar):
            _rodar(tarefa, sol.id, pedido=pedido)

        registro = AuditLog.objects.get(action=acao, details__solicitacao_id=sol.id)
        assert registro.details["pedido"] == pedido


class TestNotificacoesTask:
    """Tests for processar_notificacoes_acoes_diarias."""

    def test_notificacoes_task_returns_result(self, db):
        """Task returns dict with counts."""
        from apps.core.tasks import processar_notificacoes_acoes_diarias

        result = processar_notificacoes_acoes_diarias()

        assert "notifications_created" in result or "actions_evaluated" in result


def test_limite_brando_global_abaixo_do_duro():
    """#1968: aos 25 min a task recebe SoftTimeLimitExceeded e registra a falha; aos 30 min o SIGKILL não limpa nada."""
    from django.conf import settings

    from config.celery import app

    brando = getattr(settings, "CELERY_TASK_SOFT_TIME_LIMIT", None)
    assert brando is not None
    assert brando < settings.CELERY_TASK_TIME_LIMIT
    assert app.conf.task_soft_time_limit == brando


@_TAREFAS_DAS_ENTRADAS
def test_publicar_e_cancelar_voltam_a_fila_se_o_processo_morre(tarefa):
    """DEF-32 (ISS-1970): a mensagem só é confirmada depois que a tarefa termina (`acks_late`), e o processo do
    worker que morre no meio a devolve à fila na hora (`reject_on_worker_lost`). A segunda entrega passa pela
    guarda do pedido: não regrava o que já foi gravado e, se o processo morreu entre o Google e o commit, escreve
    de novo no mesmo evento, sem duplicar."""
    task = _tarefa(tarefa)

    assert task.acks_late is True
    assert task.reject_on_worker_lost is True


def test_entrega_de_novo_vale_so_para_publicar_e_cancelar():
    """Ligado para todas, qualquer tarefa repetiria ao ser entregue de novo; só as duas com a guarda do pedido
    estão preparadas. A nova tentativa agenda a si mesma (`self.retry`) e fica de fora."""
    from config.celery import app

    assert not app.conf.task_acks_late
    assert not app.conf.task_reject_on_worker_lost
    nova_tentativa = _tarefa("nova_tentativa")
    assert not nova_tentativa.acks_late
    assert not nova_tentativa.reject_on_worker_lost


def test_prazo_de_reentrega_do_redis_passa_do_limite_de_tempo_da_tarefa():
    """Se o servidor inteiro cai, o Redis devolve a mensagem não confirmada depois do `visibility_timeout`
    (1 h quando não configurado). Menor que o limite duro da tarefa, ele entregaria de novo uma tarefa que
    ainda está rodando."""
    from config.celery import app

    prazo = app.conf.broker_transport_options.get("visibility_timeout", 3600)

    assert prazo > app.conf.task_time_limit
