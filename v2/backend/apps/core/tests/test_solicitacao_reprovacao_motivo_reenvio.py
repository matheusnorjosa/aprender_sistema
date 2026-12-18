"""
Reprovar com motivo e reenviar o evento reprovado (decisões de 17/12/2026).

- O motivo é obrigatório na reprovação de pessoa, individual e em lote, e vai para o AuditLog REJECT
  (`details.justificativa`). O texto é dado de gestão: não vai para o log de aplicação.
- Quem criou (ou responde pelo evento) lê o motivo em Meus Eventos e no detalhe; quem não vê o evento, não.
- O evento reprovado POR DECISÃO DE PESSOA (`Q_DECISAO_HUMANA`) se corrige e se reenvia: volta a `pendente`,
  com AuditLog, só por quem criou ou é a coordenadora responsável. A reprovação automática (cópia do Google,
  planilha) segue sem edição. A PA-02 segue valendo: quem criou não decide a própria.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false

from __future__ import annotations

import itertools
import logging
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from django.core.cache import cache
from django.db import connection
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

import pytest

from apps.core.models import AuditLog, Gerencia, Solicitacao
from apps.core.services.solicitacao_reenvio import (
    MSG_REPROVADA_SO_DE_QUEM_CRIOU,
    MSG_REPROVADA_SO_QUEM_CRIOU_TROCA_O_RESPONSAVEL,
    reenviadas_com_motivo_anterior,
)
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

_TZ = ZoneInfo("America/Fortaleza")
_N = itertools.count(1)
_DIA = itertools.count(1)
MOTIVO = "Troque o formador: ele já tem outro compromisso nesse dia."


@pytest.fixture(autouse=True)
def _cache_limpo(db):
    cache.clear()
    yield
    cache.clear()


def _pessoa(**kwargs):
    n = next(_N)
    return UsuarioFactory(
        username=f"reprova_{n}", email=f"reprova_{n}@example.invalid", first_name=f"Pessoa{n}", **kwargs
    )


def _client(user=None) -> APIClient:
    cl = APIClient()
    if user is not None:
        cl.force_authenticate(user)
    return cl


@pytest.fixture
def c():
    g = Gerencia.objects.create(nome="G-REPROVA", nome_setor="Setor Reprova", pergunta_avaliar_formador=False)
    outra = Gerencia.objects.create(nome="G-OUTRA", nome_setor="Setor Outra", pergunta_avaliar_formador=False)
    coord = _pessoa()
    com_papel(coord, "COORDENADOR", g)
    colega = _pessoa()
    com_papel(colega, "COORDENADOR", g)
    forasteira = _pessoa()
    com_papel(forasteira, "COORDENADOR", outra)
    aprovadora = _pessoa()
    com_pacote_do_controle(aprovadora)
    dat = _pessoa()
    com_pacote_do_dat(dat)
    return {
        "dat": dat,
        "g": g,
        "coord": coord,
        "colega": colega,
        "forasteira": forasteira,
        "aprovadora": aprovadora,
        "municipio": MunicipioFactory(nome="Municipio Reprova", uf="CE"),
        "tipo": TipoEventoFactory(nome="Formacao Reprova"),
        "projeto": ProjetoFactory(nome="Ficticio Super Reprova", gerencia=g, fluxo="SUPER"),
    }


def _evento(c, **extra) -> Solicitacao:
    inicio = datetime(2031, 4, 7, 9, tzinfo=_TZ) + timedelta(weeks=next(_DIA))
    dados = {
        "usuario": c["coord"],
        "coordenador": c["coord"],
        "municipio": c["municipio"],
        "projeto": c["projeto"],
        "tipo_evento": c["tipo"],
        "inicio": inicio,
        "fim": inicio.replace(hour=11),
        "status": "pendente",
        "gcal_status": "NONE",
    }
    return SolicitacaoFactory(**{**dados, **extra})


def _reprovada(c, motivo: str = MOTIVO, **extra) -> Solicitacao:
    """Pendente de quem criou, reprovada de verdade pela aprovadora (pelo endpoint)."""
    sol = _evento(c, **extra)
    r = _client(c["aprovadora"]).patch(f"/api/solicitacoes/{sol.id}/reject/", {"justificativa": motivo}, format="json")
    assert r.status_code == 200, r.content
    sol.refresh_from_db()
    assert sol.status == "reprovado"
    return sol


def _reprovada_pelo_google(c) -> Solicitacao:
    """Reprovada que não foi decisão de pessoa: a cópia Google → sistema grava `origem` e o motivo."""
    sol = _evento(c, status="reprovado")
    AuditLog.objects.create(
        usuario=None,
        action=AuditLog.Action.REJECT,
        model_name="Solicitacao",
        details={"solicitacao_id": sol.id, "origem": "gcal_copia", "motivo": "cancelado_no_google"},
    )
    return sol


def _motivo_no_log(caplog) -> bool:
    """O texto do motivo aparece na mensagem ou em algum `extra` de algum registro do log de aplicação?"""
    return any(MOTIVO in str(valor) for registro in caplog.records for valor in vars(registro).values())


def _rejects(sol_id: int) -> list[AuditLog]:
    return list(AuditLog.objects.filter(model_name="Solicitacao", action="REJECT", details__solicitacao_id=sol_id))


# ============================================================================ motivo obrigatório


class TestMotivoObrigatorioIndividual:
    @pytest.mark.parametrize("corpo", [{}, {"justificativa": ""}, {"reason": "   "}, {"justificativa": None}])
    def test_sem_motivo_400_e_nada_muda(self, c, corpo):
        sol = _evento(c)
        r = _client(c["aprovadora"]).patch(f"/api/solicitacoes/{sol.id}/reject/", corpo, format="json")
        assert r.status_code == 400, r.content
        assert r.json()["code"] == "justificativa_obrigatoria"
        sol.refresh_from_db()
        assert sol.status == "pendente"
        assert _rejects(sol.id) == []

    @pytest.mark.parametrize("valor", [["a"], {"a": 1}, 7])
    def test_motivo_que_nao_e_texto_400_sem_500(self, c, valor):
        sol = _evento(c)
        r = _client(c["aprovadora"]).patch(
            f"/api/solicitacoes/{sol.id}/reject/", {"justificativa": valor}, format="json"
        )
        assert r.status_code == 400, r.content
        assert r.json()["code"] == "justificativa_obrigatoria"
        assert _rejects(sol.id) == []

    def test_motivo_longo_demais_400(self, c):
        sol = _evento(c)
        r = _client(c["aprovadora"]).patch(
            f"/api/solicitacoes/{sol.id}/reject/", {"justificativa": "x" * 501}, format="json"
        )
        assert r.status_code == 400, r.content
        assert r.json()["code"] == "justificativa_longa_demais"
        assert _rejects(sol.id) == []

    @pytest.mark.parametrize("chave", ["justificativa", "reason"])
    def test_motivo_vai_para_o_auditlog_sem_as_pontas_em_branco(self, c, chave):
        sol = _evento(c)
        r = _client(c["aprovadora"]).patch(
            f"/api/solicitacoes/{sol.id}/reject/", {chave: f"  {MOTIVO}\n"}, format="json"
        )
        assert r.status_code == 200, r.content
        (log,) = _rejects(sol.id)
        assert log.details["justificativa"] == MOTIVO
        assert log.usuario == c["aprovadora"]

    def test_o_texto_do_motivo_nao_vai_para_o_log_de_aplicacao(self, c, caplog):
        sol = _evento(c)
        with caplog.at_level(logging.DEBUG):
            r = _client(c["aprovadora"]).patch(
                f"/api/solicitacoes/{sol.id}/reject/", {"justificativa": MOTIVO}, format="json"
            )
        assert r.status_code == 200, r.content
        assert not _motivo_no_log(caplog)
        assert any(getattr(rec, "event", None) == "solicitacao_rejected" for rec in caplog.records)

    def test_quem_nao_aprova_toma_403_e_o_evento_segue_pendente(self, c):
        sol = _evento(c)
        r = _client(c["colega"]).patch(f"/api/solicitacoes/{sol.id}/reject/", {"justificativa": MOTIVO}, format="json")
        assert r.status_code == 403, r.content
        sol.refresh_from_db()
        assert sol.status == "pendente"

    def test_anonimo_nao_reprova(self, c):
        sol = _evento(c)
        r = _client().patch(f"/api/solicitacoes/{sol.id}/reject/", {"justificativa": MOTIVO}, format="json")
        assert r.status_code in (401, 403), r.content

    def test_o_texto_da_aprovacao_tambem_nao_vai_para_o_log_de_aplicacao(self, c, caplog):
        sol = _evento(c)
        with caplog.at_level(logging.DEBUG):
            r = _client(c["aprovadora"]).patch(
                f"/api/solicitacoes/{sol.id}/approve/", {"justificativa": MOTIVO}, format="json"
            )
        assert r.status_code == 200, r.content
        assert not _motivo_no_log(caplog)
        (log,) = AuditLog.objects.filter(model_name="Solicitacao", action="APPROVE", details__solicitacao_id=sol.id)
        assert log.details["justificativa"] == MOTIVO

    def test_a_propria_segue_403_com_motivo(self, c):
        """PA-02: a aprovadora que criou o evento não o reprova, mesmo com motivo."""
        sol = _evento(c, usuario=c["aprovadora"])
        r = _client(c["aprovadora"]).patch(
            f"/api/solicitacoes/{sol.id}/reject/", {"justificativa": MOTIVO}, format="json"
        )
        assert r.status_code == 403, r.content
        assert r.json()["code"] == "self_approval_forbidden"


class TestMotivoObrigatorioEmLote:
    URL = "/api/solicitacoes/batch-reject/"

    @pytest.mark.parametrize("corpo", [{}, {"justificativa": ""}, {"reason": "  "}, {"justificativa": ["a"]}])
    def test_sem_motivo_400_e_ninguem_e_reprovado(self, c, corpo):
        a, b = _evento(c), _evento(c)
        r = _client(c["aprovadora"]).post(self.URL, {"ids": [a.id, b.id], **corpo}, format="json")
        assert r.status_code == 400, r.content
        assert r.json()["code"] == "justificativa_obrigatoria"
        assert set(Solicitacao.objects.filter(pk__in=[a.id, b.id]).values_list("status", flat=True)) == {"pendente"}

    def test_com_motivo_cada_item_leva_o_motivo_no_auditlog(self, c):
        a, b = _evento(c), _evento(c)
        r = _client(c["aprovadora"]).post(self.URL, {"ids": [a.id, b.id], "justificativa": MOTIVO}, format="json")
        assert r.status_code == 200, r.content
        assert r.json()["rejected"] == 2
        for sol in (a, b):
            (log,) = _rejects(sol.id)
            assert log.details["justificativa"] == MOTIVO
            assert log.details["batch"] is True

    def test_o_texto_do_motivo_nao_vai_para_o_log_de_aplicacao(self, c, caplog):
        a = _evento(c)
        with caplog.at_level(logging.DEBUG):
            r = _client(c["aprovadora"]).post(self.URL, {"ids": [a.id], "justificativa": MOTIVO}, format="json")
        assert r.status_code == 200, r.content
        assert not _motivo_no_log(caplog)

    def test_a_propria_vai_para_errors_com_motivo(self, c):
        propria, outra = _evento(c, usuario=c["aprovadora"]), _evento(c)
        r = _client(c["aprovadora"]).post(
            self.URL, {"ids": [propria.id, outra.id], "justificativa": MOTIVO}, format="json"
        )
        assert r.status_code == 200, r.content
        corpo = r.json()
        assert corpo["rejected"] == 1
        assert [e["code"] for e in corpo["errors"]] == ["self_approval_forbidden"]
        assert _rejects(propria.id) == []

    def test_quem_nao_aprova_toma_403(self, c):
        a = _evento(c)
        r = _client(c["colega"]).post(self.URL, {"ids": [a.id], "justificativa": MOTIVO}, format="json")
        assert r.status_code == 403, r.content


# ============================================================================ quem lê o motivo


class TestLeituraDoMotivo:
    def test_quem_criou_le_o_motivo_em_meus_eventos(self, c):
        sol = _reprovada(c)
        r = _client(c["coord"]).get("/api/me/events/")
        assert r.status_code == 200, r.content
        linha = next(e for e in r.json()["results"] if e["id"] == sol.id)
        assert linha["status"] == "reprovado"
        assert linha["motivo_reprovacao"] == MOTIVO
        assert linha["acoes"]["pode_reenviar"] is True

    def test_a_responsavel_que_nao_criou_tambem_le(self, c):
        sol = _reprovada(c, usuario=c["colega"], coordenador=c["coord"])
        linha = next(e for e in _client(c["coord"]).get("/api/me/events/").json()["results"] if e["id"] == sol.id)
        assert linha["motivo_reprovacao"] == MOTIVO

    def test_quem_nao_ve_o_evento_nao_o_encontra_nem_le_o_motivo(self, c):
        sol = _reprovada(c)
        cl = _client(c["forasteira"])
        assert sol.id not in [e["id"] for e in cl.get("/api/me/events/").json()["results"]]
        assert cl.get(f"/api/solicitacoes/{sol.id}/").status_code == 404
        assert cl.get("/api/solicitacoes/").json()["count"] == 0

    def test_o_formador_do_evento_reprovado_nao_o_ve(self, c):
        """O participante só vê o aprovado (`scope_meus_eventos`): o motivo não chega a ele."""
        from apps.core.models import Participation

        sol = _reprovada(c)
        formador = _pessoa()
        Participation.objects.create(solicitacao=sol, usuario=formador, role="FORMADOR")
        assert sol.id not in [e["id"] for e in _client(formador).get("/api/me/events/").json()["results"]]
        assert _client(formador).get(f"/api/solicitacoes/{sol.id}/").status_code == 404

    def test_o_detalhe_traz_o_motivo_e_a_flag_de_reenvio_para_quem_criou(self, c):
        sol = _reprovada(c)
        corpo = _client(c["coord"]).get(f"/api/solicitacoes/{sol.id}/").json()
        assert corpo["motivo_reprovacao"] == MOTIVO
        assert corpo["pode_reenviar"] is True

    def test_a_aprovadora_ve_o_motivo_mas_nao_reenvia(self, c):
        sol = _reprovada(c)
        corpo = _client(c["aprovadora"]).get(f"/api/solicitacoes/{sol.id}/").json()
        assert corpo["motivo_reprovacao"] == MOTIVO
        assert corpo["pode_reenviar"] is False

    def test_o_ultimo_motivo_vence(self, c):
        sol = _reprovada(c, motivo="Primeiro motivo")
        assert _client(c["coord"]).post(f"/api/solicitacoes/{sol.id}/reenviar/", format="json").status_code == 200
        r = _client(c["aprovadora"]).patch(
            f"/api/solicitacoes/{sol.id}/reject/", {"justificativa": "Segundo motivo"}, format="json"
        )
        assert r.status_code == 200, r.content
        assert _client(c["coord"]).get(f"/api/solicitacoes/{sol.id}/").json()["motivo_reprovacao"] == "Segundo motivo"

    def test_pendente_e_aprovado_nao_trazem_motivo(self, c):
        pendente = _evento(c)
        corpo = _client(c["coord"]).get(f"/api/solicitacoes/{pendente.id}/").json()
        assert corpo["motivo_reprovacao"] is None
        assert corpo["pode_reenviar"] is False

    def test_reprovada_pelo_google_nao_tem_motivo_nem_reenvio(self, c):
        sol = _reprovada_pelo_google(c)
        corpo = _client(c["coord"]).get(f"/api/solicitacoes/{sol.id}/").json()
        assert corpo["motivo_reprovacao"] is None
        assert corpo["pode_reenviar"] is False
        linha = next(e for e in _client(c["coord"]).get("/api/me/events/").json()["results"] if e["id"] == sol.id)
        assert linha["motivo_reprovacao"] is None
        assert linha["acoes"]["pode_reenviar"] is False

    def test_cpf_digitado_no_motivo_nao_sai_inteiro_em_nenhuma_leitura(self, c):
        """O motivo é texto livre: CPF nele sai como `<cpf>` para quem criou, para quem aprova e na fila (S5)."""
        sol = _reprovada(c, motivo="Ligue ao formador (CPF 000.000.000-00 ou 00000000000) e troque.")
        esperado = "Ligue ao formador (CPF <cpf> ou <cpf>) e troque."

        em_meus_eventos = next(
            e for e in _client(c["coord"]).get("/api/me/events/").json()["results"] if e["id"] == sol.id
        )
        assert em_meus_eventos["motivo_reprovacao"] == esperado
        assert _client(c["coord"]).get(f"/api/solicitacoes/{sol.id}/").json()["motivo_reprovacao"] == esperado
        assert _client(c["aprovadora"]).get(f"/api/solicitacoes/{sol.id}/").json()["motivo_reprovacao"] == esperado
        na_fila = next(
            e
            for e in _client(c["aprovadora"]).get("/api/solicitacoes/?status=reprovado").json()["results"]
            if e["id"] == sol.id
        )
        assert na_fila["motivo_reprovacao"] == esperado

    def test_decisao_antiga_sem_texto_reenvia_sem_motivo(self, c):
        sol = _evento(c, status="reprovado")
        AuditLog.objects.create(
            usuario=c["aprovadora"],
            action=AuditLog.Action.REJECT,
            model_name="Solicitacao",
            details={"solicitacao_id": sol.id, "justificativa": ""},
        )
        corpo = _client(c["coord"]).get(f"/api/solicitacoes/{sol.id}/").json()
        assert corpo["motivo_reprovacao"] is None
        assert corpo["pode_reenviar"] is True


# ============================================================================ corrigir (editar a reprovada)


class TestCorrigirAReprovada:
    def test_quem_criou_edita_a_reprovada_por_pessoa_e_ela_segue_reprovada(self, c):
        sol = _reprovada(c)
        r = _client(c["coord"]).patch(f"/api/solicitacoes/{sol.id}/", {"observacoes": "corrigido"}, format="json")
        assert r.status_code == 200, r.content
        sol.refresh_from_db()
        assert (sol.status, sol.observacoes) == ("reprovado", "corrigido")

    def test_a_reprovada_pelo_google_segue_sem_edicao(self, c):
        sol = _reprovada_pelo_google(c)
        r = _client(c["coord"]).patch(f"/api/solicitacoes/{sol.id}/", {"observacoes": "x"}, format="json")
        assert r.status_code == 400, r.content
        assert "reprovada" in r.json()["errors"]["non_field_errors"][0]

    def test_a_responsavel_que_nao_criou_nao_troca_o_responsavel_e_nao_perde_o_reenvio(self, c):
        """A cria, B responde, reprovada: B trocar o responsável para C faria o reenvio dar 403 depois de gravar a
        edição (o reenvio relê o responsável novo). O PATCH recusa antes, o evento fica como estava e B reenvia."""
        outra = _pessoa()
        com_papel(outra, "COORDENADOR", c["g"])
        sol = _reprovada(c, usuario=c["colega"], coordenador=c["coord"])
        antes = sol.observacoes
        cl = _client(c["coord"])

        r = cl.patch(f"/api/solicitacoes/{sol.id}/", {"coordenador": outra.id, "observacoes": "x"}, format="json")
        assert r.status_code == 400, r.content
        assert r.json()["errors"]["coordenador"] == [MSG_REPROVADA_SO_QUEM_CRIOU_TROCA_O_RESPONSAVEL]
        sol.refresh_from_db()
        assert (sol.coordenador_id, sol.observacoes, sol.status) == (c["coord"].id, antes, "reprovado")
        assert cl.get(f"/api/solicitacoes/{sol.id}/").json()["pode_reenviar"] is True
        assert cl.post(f"/api/solicitacoes/{sol.id}/reenviar/", format="json").status_code == 200

    def test_a_responsavel_que_nao_criou_segue_editando_o_resto_com_o_mesmo_responsavel(self, c):
        """A tela manda `coordenador` em todo salvamento: o mesmo responsável não é troca."""
        sol = _reprovada(c, usuario=c["colega"], coordenador=c["coord"])
        r = _client(c["coord"]).patch(
            f"/api/solicitacoes/{sol.id}/", {"coordenador": c["coord"].id, "observacoes": "ok"}, format="json"
        )
        assert r.status_code == 200, r.content
        sol.refresh_from_db()
        assert (sol.coordenador_id, sol.observacoes) == (c["coord"].id, "ok")

    def test_quem_criou_troca_o_responsavel_da_reprovada_e_reenvia(self, c):
        outra = _pessoa()
        com_papel(outra, "COORDENADOR", c["g"])
        sol = _reprovada(c, usuario=c["colega"], coordenador=c["coord"])
        cl = _client(c["colega"])
        r = cl.patch(f"/api/solicitacoes/{sol.id}/", {"coordenador": outra.id}, format="json")
        assert r.status_code == 200, r.content
        sol.refresh_from_db()
        assert sol.coordenador_id == outra.id
        assert cl.post(f"/api/solicitacoes/{sol.id}/reenviar/", format="json").status_code == 200

    def test_o_superusuario_troca_o_responsavel_da_reprovada(self, c):
        outra = _pessoa()
        com_papel(outra, "COORDENADOR", c["g"])
        sol = _reprovada(c, usuario=c["colega"], coordenador=c["coord"])
        r = _client(_pessoa(is_superuser=True)).patch(
            f"/api/solicitacoes/{sol.id}/", {"coordenador": outra.id}, format="json"
        )
        assert r.status_code == 200, r.content
        sol.refresh_from_db()
        assert sol.coordenador_id == outra.id

    def test_quem_aprova_sem_privilegio_de_edicao_toma_403(self, c):
        sol = _reprovada(c)
        r = _client(c["aprovadora"]).patch(f"/api/solicitacoes/{sol.id}/", {"observacoes": "x"}, format="json")
        assert r.status_code == 403, r.content
        sol.refresh_from_db()
        assert sol.observacoes != "x"

    def test_quem_edita_por_privilegio_nao_corrige_a_reprovada_dos_outros(self, c):
        """O DAT edita o pendente do setor, mas a reprovada é de quem pediu: a gerência só decide (PA-02)."""
        sol = _reprovada(c)
        r = _client(c["dat"]).patch(f"/api/solicitacoes/{sol.id}/", {"observacoes": "x"}, format="json")
        assert r.status_code == 400, r.content
        assert r.json()["errors"]["non_field_errors"] == [MSG_REPROVADA_SO_DE_QUEM_CRIOU]
        sol.refresh_from_db()
        assert sol.observacoes != "x"

    def test_a_colega_do_setor_que_nao_criou_nem_responde_toma_404(self, c):
        sol = _reprovada(c)
        r = _client(c["colega"]).patch(f"/api/solicitacoes/{sol.id}/", {"observacoes": "x"}, format="json")
        assert r.status_code == 404, r.content
        sol.refresh_from_db()
        assert sol.observacoes != "x"

    def test_a_forasteira_toma_404(self, c):
        sol = _reprovada(c)
        r = _client(c["forasteira"]).patch(f"/api/solicitacoes/{sol.id}/", {"observacoes": "x"}, format="json")
        assert r.status_code == 404, r.content

    @pytest.mark.parametrize(
        "trava", [{"cancelado_na_agenda": True}, {"publicado_fora_do_sistema": True}, {"gcal_status": "PENDING"}]
    )
    def test_as_travas_do_google_valem_na_reprovada(self, c, trava):
        sol = _reprovada(c)
        Solicitacao.objects.filter(pk=sol.pk).update(**trava)
        r = _client(c["coord"]).patch(f"/api/solicitacoes/{sol.id}/", {"observacoes": "x"}, format="json")
        assert r.status_code == 400, r.content


# ============================================================================ reenviar


class TestReenviar:
    def url(self, sol) -> str:
        return f"/api/solicitacoes/{sol.id}/reenviar/"

    def test_quem_criou_reenvia_e_o_evento_volta_a_pendente_com_auditlog(self, c):
        sol = _reprovada(c)
        r = _client(c["coord"]).post(self.url(sol), format="json")
        assert r.status_code == 200, r.content
        assert r.json()["solicitacao"]["status"] == "pendente"
        sol.refresh_from_db()
        assert sol.status == "pendente"
        (log,) = AuditLog.objects.filter(
            model_name="Solicitacao", action="UPDATE", details__solicitacao_id=sol.id, details__reenviada=True
        )
        assert log.usuario == c["coord"]
        assert (log.details["prev_status"], log.details["new_status"]) == ("reprovado", "pendente")

    def test_a_reprovacao_fica_no_historico(self, c):
        sol = _reprovada(c)
        _client(c["coord"]).post(self.url(sol), format="json")
        assert len(_rejects(sol.id)) == 1

    def test_a_responsavel_que_nao_criou_reenvia(self, c):
        sol = _reprovada(c, usuario=c["colega"], coordenador=c["coord"])
        r = _client(c["coord"]).post(self.url(sol), format="json")
        assert r.status_code == 200, r.content

    def test_corrigir_e_reenviar_a_aprovadora_decide_de_novo(self, c):
        """A coordenadora corrige, a gerência só decide: quem reprovou aprova o evento corrigido."""
        sol = _reprovada(c)
        assert (
            _client(c["coord"]).patch(f"/api/solicitacoes/{sol.id}/", {"observacoes": "ok"}, format="json").status_code
            == 200
        )
        assert _client(c["coord"]).post(self.url(sol), format="json").status_code == 200
        r = _client(c["aprovadora"]).patch(f"/api/solicitacoes/{sol.id}/approve/", format="json")
        assert r.status_code == 200, r.content
        sol.refresh_from_db()
        assert sol.status == "aprovado"

    def test_pa02_quem_criou_e_aprova_nao_aprova_o_proprio_reenviado(self, c):
        sol = _evento(c, usuario=c["aprovadora"], coordenador=c["coord"])
        outra = _pessoa()
        com_pacote_do_controle(outra)
        r = _client(outra).patch(f"/api/solicitacoes/{sol.id}/reject/", {"justificativa": MOTIVO}, format="json")
        assert r.status_code == 200, r.content
        assert _client(c["aprovadora"]).post(self.url(sol), format="json").status_code == 200
        r = _client(c["aprovadora"]).patch(f"/api/solicitacoes/{sol.id}/approve/", format="json")
        assert r.status_code == 403, r.content
        assert r.json()["code"] == "self_approval_forbidden"

    def test_a_aprovadora_sem_privilegio_de_edicao_toma_403(self, c):
        sol = _reprovada(c)
        r = _client(c["aprovadora"]).post(self.url(sol), format="json")
        assert r.status_code == 403, r.content
        sol.refresh_from_db()
        assert sol.status == "reprovado"

    def test_quem_edita_por_privilegio_mas_nao_criou_toma_403_do_servico(self, c):
        sol = _reprovada(c)
        r = _client(c["dat"]).post(self.url(sol), format="json")
        assert r.status_code == 403, r.content
        assert r.json()["code"] == "reenvio_so_de_quem_criou"
        sol.refresh_from_db()
        assert sol.status == "reprovado"

    def test_a_colega_do_setor_que_nao_criou_nem_responde_toma_404(self, c):
        sol = _reprovada(c)
        r = _client(c["colega"]).post(self.url(sol), format="json")
        assert r.status_code == 404, r.content
        sol.refresh_from_db()
        assert sol.status == "reprovado"

    def test_a_forasteira_toma_404(self, c):
        sol = _reprovada(c)
        r = _client(c["forasteira"]).post(self.url(sol), format="json")
        assert r.status_code == 404, r.content
        sol.refresh_from_db()
        assert sol.status == "reprovado"

    def test_anonimo_nao_reenvia(self, c):
        sol = _reprovada(c)
        assert _client().post(self.url(sol), format="json").status_code in (401, 403)

    def test_a_reprovada_pelo_google_nao_se_reenvia(self, c):
        sol = _reprovada_pelo_google(c)
        r = _client(c["coord"]).post(self.url(sol), format="json")
        assert r.status_code == 400, r.content
        assert r.json()["code"] == "reenvio_indisponivel"
        sol.refresh_from_db()
        assert sol.status == "reprovado"

    @pytest.mark.parametrize("status", ["pendente", "aprovado"])
    def test_so_a_reprovada_se_reenvia(self, c, status):
        sol = _evento(c, status=status)
        r = _client(c["coord"]).post(self.url(sol), format="json")
        assert r.status_code == 400, r.content
        assert r.json()["code"] == "reenvio_indisponivel"
        sol.refresh_from_db()
        assert sol.status == status
        assert not AuditLog.objects.filter(details__reenviada=True, details__solicitacao_id=sol.id).exists()

    @pytest.mark.parametrize(
        "trava",
        [
            {"cancelado_na_agenda": True},
            {"publicado_fora_do_sistema": True},
            {"gcal_status": "PENDING"},
            {"gcal_status": "PUBLISHED"},
        ],
    )
    def test_as_travas_do_google_barram_o_reenvio(self, c, trava):
        sol = _reprovada(c)
        Solicitacao.objects.filter(pk=sol.pk).update(**trava)
        r = _client(c["coord"]).post(self.url(sol), format="json")
        assert r.status_code == 400, r.content
        sol.refresh_from_db()
        assert sol.status == "reprovado"

    def test_conflito_de_agenda_barra_o_reenvio(self, c):
        """Como na criação: a pendente com formador ocupado em outro evento aprovado não nasce."""
        from apps.core.models import Participation

        formador = _pessoa()
        com_papel(formador, "FORMADOR", c["g"])
        sol = _reprovada(c)
        Participation.objects.create(solicitacao=sol, usuario=formador, role="FORMADOR")
        ocupado = _evento(c, status="aprovado", inicio=sol.inicio, fim=sol.fim)
        Participation.objects.create(solicitacao=ocupado, usuario=formador, role="FORMADOR")
        r = _client(c["coord"]).post(self.url(sol), format="json")
        assert r.status_code == 400, r.content
        assert r.json()["code"] == "availability_conflict"
        sol.refresh_from_db()
        assert sol.status == "reprovado"

    def test_o_reenvio_nao_loga_o_motivo(self, c, caplog):
        sol = _reprovada(c)
        with caplog.at_level(logging.DEBUG):
            r = _client(c["coord"]).post(self.url(sol), format="json")
        assert r.status_code == 200, r.content
        assert not _motivo_no_log(caplog)

    def test_a_reenviada_nao_se_exclui_e_o_texto_nao_diz_que_foi_aprovada(self, c):
        """A decisão registrada é só a reprovação: a trava da exclusão fica, e o texto diz a verdade."""
        sol = _reprovada(c)
        assert _client(c["coord"]).post(self.url(sol), format="json").status_code == 200

        r = _client(c["coord"]).delete(f"/api/solicitacoes/{sol.id}/")
        assert r.status_code == 400, r.content
        assert "reprovada" in r.json()["detail"]
        assert "já foi aprovada" not in r.json()["detail"]
        assert Solicitacao.objects.filter(pk=sol.pk).exists()
        linha = _client(c["coord"]).get(f"/api/solicitacoes/{sol.id}/").json()
        assert linha["pode_excluir"] is False
        assert linha["motivo_de_nao_excluir"] == r.json()["detail"]
        na_lista = next(
            e for e in _client(c["coord"]).get("/api/solicitacoes/?mine=true").json()["results"] if e["id"] == sol.id
        )
        assert na_lista["motivo_de_nao_excluir"] == r.json()["detail"]

    def test_a_aprovada_que_voltou_a_pendente_segue_com_o_texto_de_aprovada(self, c):
        sol = _evento(c)
        assert _client(c["aprovadora"]).patch(f"/api/solicitacoes/{sol.id}/approve/", format="json").status_code == 200
        Solicitacao.objects.filter(pk=sol.pk).update(status="pendente")
        r = _client(c["coord"]).delete(f"/api/solicitacoes/{sol.id}/")
        assert r.status_code == 400, r.content
        assert "já foi aprovada" in r.json()["detail"]

    def test_duas_vezes_seguidas_a_segunda_toma_400(self, c):
        sol = _reprovada(c)
        assert _client(c["coord"]).post(self.url(sol), format="json").status_code == 200
        r = _client(c["coord"]).post(self.url(sol), format="json")
        assert r.status_code == 400, r.content
        assert len(AuditLog.objects.filter(details__reenviada=True, details__solicitacao_id=sol.id)) == 1


# ============================================================================ a reenviada na fila de aprovação
# Decisão do Projeto, 17/12/2026: quem decide de novo vê a marca "Reenviada" e o último motivo da reprovação anterior.


def _reenviada(c, motivo: str = MOTIVO, **extra) -> Solicitacao:
    """Reprovada de verdade pela aprovadora e reenviada de verdade por quem criou: volta à fila de pendentes."""
    sol = _reprovada(c, motivo, **extra)
    r = _client(c["coord"]).post(f"/api/solicitacoes/{sol.id}/reenviar/", format="json")
    assert r.status_code == 200, r.content
    sol.refresh_from_db()
    assert sol.status == "pendente"
    return sol


def _na_fila(c, sol: Solicitacao, quem: str = "aprovadora") -> dict:
    r = _client(c[quem]).get("/api/solicitacoes/?status=pendente")
    assert r.status_code == 200, r.content
    return next(e for e in r.json()["results"] if e["id"] == sol.id)


class TestMarcaDaReenviadaNaFila:
    def test_a_aprovadora_ve_a_marca_e_o_motivo_anterior_na_fila_e_no_detalhe(self, c):
        sol = _reenviada(c)
        na_fila = _na_fila(c, sol)
        no_detalhe = _client(c["aprovadora"]).get(f"/api/solicitacoes/{sol.id}/").json()
        for corpo in (na_fila, no_detalhe):
            assert corpo["status"] == "pendente"
            assert corpo["reenviada"] is True
            assert corpo["motivo_reprovacao_anterior"] == MOTIVO

    def test_os_campos_que_ja_existiam_nao_mudam_na_reenviada(self, c):
        """O motivo só aparece como `motivo_reprovacao` na reprovada, e o reenvio só se oferece nela."""
        sol = _reenviada(c)
        for quem in ("aprovadora", "coord"):
            corpo = _client(c[quem]).get(f"/api/solicitacoes/{sol.id}/").json()
            assert corpo["motivo_reprovacao"] is None
            assert corpo["pode_reenviar"] is False

    def test_quem_criou_o_evento_tambem_le_a_marca_e_o_motivo(self, c):
        sol = _reenviada(c)
        corpo = _client(c["coord"]).get(f"/api/solicitacoes/{sol.id}/").json()
        assert corpo["reenviada"] is True
        assert corpo["motivo_reprovacao_anterior"] == MOTIVO

    def test_pendente_comum_nao_traz_a_marca(self, c):
        sol = _evento(c)
        for corpo in (_na_fila(c, sol), _client(c["aprovadora"]).get(f"/api/solicitacoes/{sol.id}/").json()):
            assert corpo["reenviada"] is False
            assert corpo["motivo_reprovacao_anterior"] is None

    def test_a_reprovada_nao_reenviada_segue_so_com_o_motivo_de_sempre(self, c):
        sol = _reprovada(c)
        corpo = _client(c["aprovadora"]).get(f"/api/solicitacoes/{sol.id}/").json()
        assert corpo["motivo_reprovacao"] == MOTIVO
        assert corpo["reenviada"] is False
        assert corpo["motivo_reprovacao_anterior"] is None

    def test_a_marca_sai_quando_a_reenviada_e_decidida(self, c):
        """A marca é da pendente: aprovada ou reprovada de novo, o campo volta ao vazio (e o motivo é o de sempre)."""
        aprovada = _reenviada(c)
        assert (
            _client(c["aprovadora"]).patch(f"/api/solicitacoes/{aprovada.id}/approve/", format="json").status_code
            == 200
        )
        corpo = _client(c["aprovadora"]).get(f"/api/solicitacoes/{aprovada.id}/").json()
        assert (corpo["status"], corpo["reenviada"], corpo["motivo_reprovacao_anterior"]) == ("aprovado", False, None)
        # Não é só o status: a consulta em lote também solta a reenviada que já foi decidida.
        assert reenviadas_com_motivo_anterior([aprovada.id]) == {}

        reprovada = _reenviada(c)
        r = _client(c["aprovadora"]).patch(
            f"/api/solicitacoes/{reprovada.id}/reject/", {"justificativa": "Outro"}, format="json"
        )
        assert r.status_code == 200, r.content
        corpo = _client(c["aprovadora"]).get(f"/api/solicitacoes/{reprovada.id}/").json()
        assert (corpo["status"], corpo["reenviada"], corpo["motivo_reprovacao_anterior"]) == ("reprovado", False, None)
        assert corpo["motivo_reprovacao"] == "Outro"
        assert reenviadas_com_motivo_anterior([reprovada.id]) == {}

    def _aprovada_e_editada_de_novo(self, c) -> Solicitacao:
        """Reprovada, reenviada, aprovada e depois editada por quem criou em campo material (a data): volta a
        `pendente` pela regra de reaprovação, de verdade, pelo PATCH."""
        sol = _reenviada(c)
        assert _client(c["aprovadora"]).patch(f"/api/solicitacoes/{sol.id}/approve/", format="json").status_code == 200
        corpo = {
            "inicio": (sol.inicio + timedelta(days=1)).isoformat(),
            "fim": (sol.fim + timedelta(days=1)).isoformat(),
        }
        r = _client(c["coord"]).patch(f"/api/solicitacoes/{sol.id}/", corpo, format="json")
        assert r.status_code == 200, r.content
        sol.refresh_from_db()
        assert sol.status == "pendente"
        return sol

    def test_aprovada_e_editada_de_novo_volta_a_pendente_sem_a_marca_da_reprovacao_velha(self, c):
        """O reenvio e o motivo são de um ciclo que a aprovação já decidiu: a pendente de agora é uma pendente comum."""
        sol = self._aprovada_e_editada_de_novo(c)
        for corpo in (_na_fila(c, sol), _client(c["aprovadora"]).get(f"/api/solicitacoes/{sol.id}/").json()):
            assert corpo["status"] == "pendente"
            assert corpo["reenviada"] is False
            assert corpo["motivo_reprovacao_anterior"] is None
        assert reenviadas_com_motivo_anterior([sol.id]) == {}

    def test_depois_da_aprovacao_o_novo_ciclo_de_reprovacao_e_reenvio_volta_a_ter_a_marca_com_o_motivo_dele(self, c):
        sol = self._aprovada_e_editada_de_novo(c)
        r = _client(c["aprovadora"]).patch(
            f"/api/solicitacoes/{sol.id}/reject/", {"justificativa": "Motivo do segundo ciclo"}, format="json"
        )
        assert r.status_code == 200, r.content
        assert _client(c["coord"]).post(f"/api/solicitacoes/{sol.id}/reenviar/", format="json").status_code == 200
        corpo = _na_fila(c, sol)
        assert corpo["reenviada"] is True
        assert corpo["motivo_reprovacao_anterior"] == "Motivo do segundo ciclo"
        assert reenviadas_com_motivo_anterior([sol.id]) == {sol.id: "Motivo do segundo ciclo"}

    def test_depois_de_dois_ciclos_vale_o_ultimo_motivo(self, c):
        sol = _reenviada(c, "Primeiro motivo")
        r = _client(c["aprovadora"]).patch(
            f"/api/solicitacoes/{sol.id}/reject/", {"justificativa": "Segundo motivo"}, format="json"
        )
        assert r.status_code == 200, r.content
        assert _client(c["coord"]).post(f"/api/solicitacoes/{sol.id}/reenviar/", format="json").status_code == 200
        corpo = _na_fila(c, sol)
        assert corpo["reenviada"] is True
        assert corpo["motivo_reprovacao_anterior"] == "Segundo motivo"

    def test_cpf_no_motivo_anterior_sai_como_cpf_entre_sinais(self, c):
        sol = _reenviada(c, "Ligue ao formador (CPF 000.000.000-00 ou 00000000000) e troque.")
        esperado = "Ligue ao formador (CPF <cpf> ou <cpf>) e troque."
        assert _na_fila(c, sol)["motivo_reprovacao_anterior"] == esperado
        assert (
            _client(c["aprovadora"]).get(f"/api/solicitacoes/{sol.id}/").json()["motivo_reprovacao_anterior"]
            == esperado
        )

    def test_decisao_antiga_sem_texto_reenvia_com_a_marca_e_sem_motivo(self, c):
        sol = _evento(c, status="reprovado")
        AuditLog.objects.create(
            usuario=c["aprovadora"],
            action=AuditLog.Action.REJECT,
            model_name="Solicitacao",
            details={"solicitacao_id": sol.id, "justificativa": ""},
        )
        assert _client(c["coord"]).post(f"/api/solicitacoes/{sol.id}/reenviar/", format="json").status_code == 200
        corpo = _na_fila(c, sol)
        assert corpo["reenviada"] is True
        assert corpo["motivo_reprovacao_anterior"] is None

    def test_quem_nao_ve_o_evento_nao_le_a_marca(self, c):
        sol = _reenviada(c)
        cl = _client(c["forasteira"])
        assert cl.get(f"/api/solicitacoes/{sol.id}/").status_code == 404
        assert cl.get("/api/solicitacoes/?status=pendente").json()["count"] == 0

    def test_a_fila_inteira_le_a_marca_sem_n_mais_1(self, c):
        """Uma consulta para a página, e mais duas só se houver reenviada: o total não cresce com as linhas."""
        _reenviada(c)
        url = "/api/solicitacoes/?status=pendente"
        cl = _client(c["aprovadora"])
        cl.get(url)  # aquece caches de sessão e de permissão

        with CaptureQueriesContext(connection) as com_uma:
            assert cl.get(url).status_code == 200
        outras = [_reenviada(c), _reenviada(c)]
        with CaptureQueriesContext(connection) as com_tres:
            r = cl.get(url)
        assert r.status_code == 200, r.content

        linhas = r.json()["results"]
        assert len(linhas) == 3
        assert all(e["reenviada"] is True and e["motivo_reprovacao_anterior"] == MOTIVO for e in linhas)
        assert {e["id"] for e in linhas} >= {s.id for s in outras}
        assert len(com_tres) == len(com_uma)

    def test_meus_eventos_nao_ganha_a_marca_nem_a_consulta(self, c):
        """Sem caminho novo de leitura em Meus Eventos: a linha não traz os campos e a lista não os calcula."""
        sol = _reenviada(c)
        cl = _client(c["coord"])
        with CaptureQueriesContext(connection) as consultas:
            r = cl.get("/api/me/events/")
        assert r.status_code == 200, r.content
        linha = next(e for e in r.json()["results"] if e["id"] == sol.id)
        assert linha["status"] == "pendente"
        assert linha["motivo_reprovacao"] is None
        assert "reenviada" not in linha and "motivo_reprovacao_anterior" not in linha
        assert not [q for q in consultas.captured_queries if "reenviada" in q["sql"]]


class TestCorrigirComEventoNoGoogle:
    """Junção do #2350 (editar o evento publicado) com o #2409 (corrigir e reenviar a reprovada).

    A reprovada publicada não se corrige: o reenvio a recusaria depois, com a correção já gravada.
    A reprovada em ERROR com id se corrige dentro dos limites do evento no Google e se reenvia.
    A aprovada publicada edita e fica com a atualização pendente.
    """

    def test_reprovada_publicada_nao_se_corrige(self, c):
        sol = _reprovada(c)
        Solicitacao.objects.filter(pk=sol.pk).update(gcal_status="PUBLISHED", external_event_id="evt-x")
        r = _client(c["coord"]).patch(f"/api/solicitacoes/{sol.id}/", {"observacoes": "x"}, format="json")
        assert r.status_code == 400, r.content
        assert "já está no Google Agenda" in r.json()["errors"]["non_field_errors"][0]
        sol.refresh_from_db()
        assert sol.observacoes != "x"
        assert _client(c["coord"]).get(f"/api/solicitacoes/{sol.id}/").json()["pode_reenviar"] is False

    def test_reprovada_em_error_com_id_corrige_e_reenvia(self, c):
        sol = _reprovada(c)
        Solicitacao.objects.filter(pk=sol.pk).update(gcal_status="ERROR", external_event_id="evt-y")
        assert _client(c["coord"]).get(f"/api/solicitacoes/{sol.id}/").json()["pode_reenviar"] is True
        r = _client(c["coord"]).patch(f"/api/solicitacoes/{sol.id}/", {"observacoes": "ok"}, format="json")
        assert r.status_code == 200, r.content
        outro = MunicipioFactory(nome="Outro Municipio Reprova", uf="CE")
        r = _client(c["coord"]).patch(f"/api/solicitacoes/{sol.id}/", {"municipio": outro.id}, format="json")
        assert r.status_code == 400, r.content
        assert "municipio" in r.json()["errors"]
        r = _client(c["coord"]).post(f"/api/solicitacoes/{sol.id}/reenviar/", format="json")
        assert r.status_code == 200, r.content
        sol.refresh_from_db()
        assert (sol.status, sol.observacoes) == ("pendente", "ok")

    def test_aprovada_publicada_edita(self, c):
        sol = _evento(c, status="aprovado", gcal_status="PUBLISHED", external_event_id="evt-z")
        r = _client(c["coord"]).patch(f"/api/solicitacoes/{sol.id}/", {"observacoes": "nova"}, format="json")
        assert r.status_code == 200, r.content
        sol.refresh_from_db()
        assert (sol.observacoes, sol.status) == ("nova", "aprovado")
