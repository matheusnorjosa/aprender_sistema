"""
Virada de ano, PR 2 de 7: a RECUSA de criar, editar, aprovar e criar em lote por choque de agenda (RD-01) e o evento de
histórico.

O choque de horário lê todos os anos e continua barrando (400 `availability_conflict`) ou pedindo confirmação (409
`alertas_a_confirmar`). O que a resposta CONTA sobre o evento de histórico muda para quem não é do histórico (só o
superusuário e o DAT são; o Controle e a Superintendência não): sem `#id`, projeto, cidade, `ref_id` nem `caso`, só "já
há um compromisso aprovado nesse horário" (a mesma máscara do `check` e do `check-many`).

Três casos reais de evento de histórico que a recusa alcança (a spec dizia que só a folga de deslocamento):
- o evento NOVO cruza a virada (31/12 23h30 a 01/01 02h, corrente pela cláusula) e o de histórico termina em 31/12;
- o evento de histórico tem VÁRIOS DIAS e começa antes de 31/12 (28/12 a 05/01): é histórico inteiro, mas ocupa janeiro;
- o de histórico que passa do corte (20/12 a 20/02).

O que fica: a recusa continua (mesmo status e `code` do desligado), a `chave` do aviso segue valendo (o reenvio com ela
passa), quem é do histórico recebe a resposta de hoje, e a regra de quem decide o aviso (`caso`, `ref_id`) segue lendo o
evento real: só a RESPOSTA é mascarada.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportOptionalMemberAccess=false, reportArgumentType=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false

from __future__ import annotations

import re
from datetime import datetime
from typing import Any

from django.core.cache import cache

import pytest

from apps.core.models import Participation, Solicitacao
from apps.core.tests.factories import MunicipioFactory, ProjetoFactory, SolicitacaoFactory, liberar_par
from apps.core.tests.virada_apoio import em, hoje
from apps.core.tests.virada_eventos_apoio import HOJE, Cenario, cliente, desligar, ligar

pytestmark = pytest.mark.django_db

MUNICIPIO_DO_HISTORICO = "MunHistoricoMarca"
PROJETO_DO_HISTORICO = "ProjetoHistoricoMarca"

# nome: (o evento de histórico, o evento novo que bate nele)
SOBREPOSICOES = {
    "evento_novo_que_cruza_a_virada": (
        (em(2026, 12, 31, 22), em(2026, 12, 31, 23, 45)),
        (em(2026, 12, 31, 23, 30), em(2027, 1, 1, 2)),
    ),
    "historico_de_28_12_a_05_01": (
        (em(2026, 12, 28, 9), em(2027, 1, 5, 18)),
        (em(2027, 1, 3, 10), em(2027, 1, 3, 12)),
    ),
    "historico_de_20_12_a_20_02": (
        (em(2026, 12, 20, 9), em(2027, 2, 20, 18)),
        (em(2027, 2, 16, 10), em(2027, 2, 16, 12)),
    ),
}
# O de histórico é online e o novo é SUPER (outra cidade): choque que só avisa (C, 409), com `caso` "online".
AVISO_ONLINE = SOBREPOSICOES["evento_novo_que_cruza_a_virada"]

QUEM_NAO_E_DO_HISTORICO = ["controle", "gerente_superintendencia"]
QUEM_E_DO_HISTORICO = ["dat", "superusuario"]


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


class Mundo:
    """O formador, o evento de histórico (com nome, projeto e cidade que não podem vazar) e os projetos do evento novo."""

    def __init__(self) -> None:
        self.cenario = Cenario()
        self.formador = self.cenario.personas["formador"]
        self.projeto_do_historico = ProjetoFactory(gerencia=self.cenario.g_a, nome=PROJETO_DO_HISTORICO)
        self.municipio_do_historico = MunicipioFactory(nome=MUNICIPIO_DO_HISTORICO)
        self.municipio_novo = MunicipioFactory(nome="MunNovoB")
        self.projeto_novo = ProjetoFactory(gerencia=self.cenario.g_a, nome="ProjetoNovoB", fluxo="NAO_SUPER")
        self.projeto_super_novo = ProjetoFactory(super=True, gerencia=self.cenario.g_a, nome="ProjetoSuperB")
        for projeto in (self.projeto_novo, self.projeto_super_novo):
            liberar_par(self.municipio_novo, projeto)
            liberar_par(self.municipio_do_historico, projeto)

    def historico(self, quando: tuple[datetime, datetime], *, online: bool = False) -> Solicitacao:
        """O evento aprovado de histórico em que o formador está: ele ocupa a agenda dele."""
        evento = SolicitacaoFactory(
            usuario=self.cenario.autor,
            projeto=self.projeto_do_historico,
            municipio=self.municipio_do_historico,
            tipo_evento=self.cenario.tipo,
            inicio=quando[0],
            fim=quando[1],
            status="aprovado",
            is_online=online,
        )
        Participation.objects.create(solicitacao=evento, usuario=self.formador, role="FORMADOR")
        return evento

    def payload(self, projeto: Any, quando: tuple[datetime, datetime], **extra: Any) -> dict[str, Any]:
        return {
            "projeto": projeto.pk,
            "municipio": self.municipio_novo.pk,
            "tipo_evento": self.cenario.tipo.pk,
            "coordenador_acompanha": False,
            "inicio": quando[0].isoformat(),
            "fim": quando[1].isoformat(),
            "extra_participants": {"formador_ids": [self.formador.pk]},
            **extra,
        }

    def pendente_super(self, quando: tuple[datetime, datetime]) -> Solicitacao:
        """O evento SUPER pendente da Superintendência que quem aprova alcança, com o mesmo formador."""
        evento = SolicitacaoFactory(
            usuario=self.cenario.autor,
            projeto=self.cenario.projeto_super,
            municipio=self.municipio_novo,
            tipo_evento=self.cenario.tipo,
            inicio=quando[0],
            fim=quando[1],
            status="pendente",
        )
        Participation.objects.create(solicitacao=evento, usuario=self.formador, role="FORMADOR")
        return evento


@pytest.fixture
def mundo() -> Mundo:
    return Mundo()


def _vazou(resposta: Any, historico: Solicitacao) -> list[str]:
    """O que a resposta diz do evento de histórico: `#id`, `ref_id`, cidade, projeto e `caso` (o aviso do outro evento)."""
    texto = resposta.content.decode("utf-8")
    achados: list[str] = []
    if re.search(rf"#{historico.id}\b", texto):
        achados.append("#id")
    if re.search(rf'"ref_id":\s*{historico.id}\b', texto):
        achados.append("ref_id")
    if MUNICIPIO_DO_HISTORICO in texto:
        achados.append("cidade")
    if PROJETO_DO_HISTORICO in texto:
        achados.append("projeto")
    if '"caso"' in texto:
        achados.append("caso")
    return achados


def _mesma_recusa(desligado: Any, ligado: Any) -> None:
    assert ligado.status_code == desligado.status_code
    assert ligado.data["code"] == desligado.data["code"]


class TestCriar:
    @pytest.mark.parametrize("caso", list(SOBREPOSICOES))
    def test_a_recusa_barra_sem_citar_o_evento_de_historico(self, mundo, settings, caso):
        quando_historico, quando_novo = SOBREPOSICOES[caso]
        historico = mundo.historico(quando_historico)
        api = cliente(mundo.cenario.personas["coordenadora"])
        corpo = mundo.payload(mundo.projeto_novo, quando_novo)
        with hoje(*HOJE):
            desligar(settings)
            antes = api.post("/api/solicitacoes/", corpo, format="json")
            ligar(settings)
            depois = api.post("/api/solicitacoes/", corpo, format="json")
        assert antes.status_code == 400, antes.data
        assert antes.data["code"] == "availability_conflict"
        assert _vazou(antes, historico) == [
            "#id",
            "ref_id",
            "cidade",
            "projeto",
        ], "desligado é o de hoje: com o detalhe"
        _mesma_recusa(antes, depois)
        assert _vazou(depois, historico) == []
        assert "compromisso" in depois.data["errors"]["conflicts"][0]["detail"]
        assert [c["code"] for c in depois.data["errors"]["conflicts"]] == [
            c["code"] for c in antes.data["errors"]["conflicts"]
        ]
        assert depois.data["errors"]["blocked_participants"][0]["conflicts"][0]["ref_id"] is None
        assert not Solicitacao.objects.filter(municipio=mundo.municipio_novo).exists(), "nada foi gravado"

    def test_o_superusuario_recebe_a_recusa_de_hoje(self, mundo, settings):
        quando_historico, quando_novo = SOBREPOSICOES["evento_novo_que_cruza_a_virada"]
        historico = mundo.historico(quando_historico)
        api = cliente(mundo.cenario.personas["superusuario"])
        corpo = mundo.payload(mundo.projeto_novo, quando_novo, coordenador=mundo.cenario.personas["coordenadora"].pk)
        with hoje(*HOJE):
            desligar(settings)
            antes = api.post("/api/solicitacoes/", corpo, format="json")
            ligar(settings)
            depois = api.post("/api/solicitacoes/", corpo, format="json")
        assert antes.status_code == depois.status_code == 400, depois.data
        assert _vazou(depois, historico) == _vazou(antes, historico) == ["#id", "ref_id", "cidade", "projeto"]

    def test_o_aviso_a_confirmar_nao_cita_o_evento_nem_o_caso_e_a_chave_confirma(self, mundo, settings):
        quando_historico, quando_novo = AVISO_ONLINE
        historico = mundo.historico(quando_historico, online=True)
        api = cliente(mundo.cenario.personas["coordenadora"])
        corpo = mundo.payload(mundo.projeto_super_novo, quando_novo)
        with hoje(*HOJE):
            desligar(settings)
            antes = api.post("/api/solicitacoes/", corpo, format="json")
            ligar(settings)
            depois = api.post("/api/solicitacoes/", corpo, format="json")
            chave = depois.data["errors"]["alertas"][0]["chave"]
            reenviado = api.post("/api/solicitacoes/", {**corpo, "confirmar_alertas": [chave]}, format="json")
        assert antes.status_code == 409, antes.data
        assert antes.data["code"] == "alertas_a_confirmar"
        assert _vazou(antes, historico) == ["#id", "ref_id", "cidade", "projeto", "caso"], "desligado é o de hoje"
        _mesma_recusa(antes, depois)
        assert _vazou(depois, historico) == []
        assert chave == antes.data["errors"]["alertas"][0]["chave"], "a chave é a mesma, com ou sem a máscara"
        assert reenviado.status_code == 201, reenviado.data

    def test_o_aviso_guarda_o_caso_real_na_confirmacao(self, mundo, settings):
        """A máscara é só da resposta: o que a confirmação grava (`outro_id`, `caso`) é o do evento real."""
        quando_historico, quando_novo = AVISO_ONLINE
        historico = mundo.historico(quando_historico, online=True)
        api = cliente(mundo.cenario.personas["coordenadora"])
        corpo = mundo.payload(mundo.projeto_super_novo, quando_novo)
        ligar(settings)
        with hoje(*HOJE):
            primeira = api.post("/api/solicitacoes/", corpo, format="json")
            chave = primeira.data["errors"]["alertas"][0]["chave"]
            criado = api.post("/api/solicitacoes/", {**corpo, "confirmar_alertas": [chave]}, format="json")
        assert criado.status_code == 201, criado.data
        (confirmado,) = Solicitacao.objects.get(pk=criado.data["id"]).alertas_confirmados
        assert (confirmado["outro_id"], confirmado["caso"]) == (historico.id, "online")


class TestEditar:
    def test_a_recusa_da_edicao_nao_cita_o_evento_de_historico(self, mundo, settings):
        quando_historico, quando_novo = SOBREPOSICOES["historico_de_28_12_a_05_01"]
        historico = mundo.historico(quando_historico)
        coordenadora = mundo.cenario.personas["coordenadora"]
        evento = SolicitacaoFactory(
            usuario=coordenadora,
            projeto=mundo.projeto_novo,
            municipio=mundo.municipio_novo,
            tipo_evento=mundo.cenario.tipo,
            inicio=em(2027, 3, 10, 9),
            fim=em(2027, 3, 10, 11),
            status="pendente",
        )
        Participation.objects.create(solicitacao=evento, usuario=mundo.formador, role="FORMADOR")
        api = cliente(coordenadora)
        corpo = {"inicio": quando_novo[0].isoformat(), "fim": quando_novo[1].isoformat()}
        with hoje(*HOJE):
            desligar(settings)
            antes = api.patch(f"/api/solicitacoes/{evento.id}/", corpo, format="json")
            ligar(settings)
            depois = api.patch(f"/api/solicitacoes/{evento.id}/", corpo, format="json")
        assert antes.status_code == 400, antes.data
        assert _vazou(antes, historico) == ["#id", "ref_id", "cidade", "projeto"]
        _mesma_recusa(antes, depois)
        assert _vazou(depois, historico) == []


class TestCriarEmLote:
    def test_a_recusa_do_lote_nao_cita_o_evento_de_historico(self, mundo, settings):
        quando_historico, quando_novo = SOBREPOSICOES["evento_novo_que_cruza_a_virada"]
        historico = mundo.historico(quando_historico)
        api = cliente(mundo.cenario.personas["coordenadora"])
        corpo = {"eventos": [mundo.payload(mundo.projeto_novo, quando_novo)]}
        with hoje(*HOJE):
            desligar(settings)
            antes = api.post("/api/solicitacoes/lote/", corpo, format="json")
            ligar(settings)
            depois = api.post("/api/solicitacoes/lote/", corpo, format="json")
        assert antes.status_code == 400, antes.data
        assert _vazou(antes, historico) == ["#id", "ref_id", "cidade", "projeto"], "desligado é o de hoje"
        _mesma_recusa(antes, depois)
        assert _vazou(depois, historico) == []
        assert not Solicitacao.objects.filter(municipio=mundo.municipio_novo).exists()


class TestAprovar:
    @pytest.mark.parametrize("persona", QUEM_NAO_E_DO_HISTORICO)
    @pytest.mark.parametrize("caso", list(SOBREPOSICOES))
    def test_a_recusa_barra_sem_citar_o_evento_de_historico(self, mundo, settings, persona, caso):
        quando_historico, quando_novo = SOBREPOSICOES[caso]
        historico = mundo.historico(quando_historico)
        pendente = mundo.pendente_super(quando_novo)
        api = cliente(mundo.cenario.personas[persona])
        with hoje(*HOJE):
            desligar(settings)
            antes = api.patch(f"/api/solicitacoes/{pendente.id}/approve/", {}, format="json")
            ligar(settings)
            depois = api.patch(f"/api/solicitacoes/{pendente.id}/approve/", {}, format="json")
        assert antes.status_code == 400, antes.data
        assert antes.data["code"] == "availability_conflict"
        assert _vazou(antes, historico) == [
            "#id",
            "ref_id",
            "cidade",
            "projeto",
        ], "desligado é o de hoje: com o detalhe"
        _mesma_recusa(antes, depois)
        assert _vazou(depois, historico) == []
        pendente.refresh_from_db()
        assert pendente.status == "pendente"

    @pytest.mark.parametrize("persona", QUEM_E_DO_HISTORICO)
    @pytest.mark.parametrize("caso", list(SOBREPOSICOES))
    def test_quem_e_do_historico_recebe_a_recusa_de_hoje(self, mundo, settings, persona, caso):
        quando_historico, quando_novo = SOBREPOSICOES[caso]
        historico = mundo.historico(quando_historico)
        pendente = mundo.pendente_super(quando_novo)
        api = cliente(mundo.cenario.personas[persona])
        with hoje(*HOJE):
            desligar(settings)
            antes = api.patch(f"/api/solicitacoes/{pendente.id}/approve/", {}, format="json")
            ligar(settings)
            depois = api.patch(f"/api/solicitacoes/{pendente.id}/approve/", {}, format="json")
        assert antes.status_code == depois.status_code == 400, depois.data
        assert _vazou(depois, historico) == _vazou(antes, historico) == ["#id", "ref_id", "cidade", "projeto"]

    @pytest.mark.parametrize("persona", QUEM_NAO_E_DO_HISTORICO)
    def test_o_aviso_a_confirmar_nao_cita_o_evento_nem_o_caso_e_a_chave_aprova(self, mundo, settings, persona):
        quando_historico, quando_novo = AVISO_ONLINE
        historico = mundo.historico(quando_historico, online=True)
        pendente = mundo.pendente_super(quando_novo)
        api = cliente(mundo.cenario.personas[persona])
        with hoje(*HOJE):
            desligar(settings)
            antes = api.patch(f"/api/solicitacoes/{pendente.id}/approve/", {}, format="json")
            ligar(settings)
            depois = api.patch(f"/api/solicitacoes/{pendente.id}/approve/", {}, format="json")
            chave = depois.data["errors"]["alertas"][0]["chave"]
            aprovado = api.patch(
                f"/api/solicitacoes/{pendente.id}/approve/", {"confirmar_alertas": [chave]}, format="json"
            )
        assert antes.status_code == 409, antes.data
        assert _vazou(antes, historico) == ["#id", "ref_id", "cidade", "projeto", "caso"], "desligado é o de hoje"
        _mesma_recusa(antes, depois)
        assert _vazou(depois, historico) == []
        assert chave == antes.data["errors"]["alertas"][0]["chave"]
        assert aprovado.status_code == 200, aprovado.data

    @pytest.mark.parametrize("persona", QUEM_NAO_E_DO_HISTORICO)
    def test_o_lote_de_aprovar_nao_cita_o_evento_de_historico(self, mundo, settings, persona):
        quando_historico, quando_novo = SOBREPOSICOES["historico_de_28_12_a_05_01"]
        historico = mundo.historico(quando_historico)
        pendente = mundo.pendente_super(quando_novo)
        api = cliente(mundo.cenario.personas[persona])
        with hoje(*HOJE):
            desligar(settings)
            antes = api.post("/api/solicitacoes/batch-approve/", {"ids": [pendente.id]}, format="json")
            ligar(settings)
            depois = api.post("/api/solicitacoes/batch-approve/", {"ids": [pendente.id]}, format="json")
        assert antes.status_code == depois.status_code == 200, depois.data
        assert _vazou(antes, historico) == ["#id", "ref_id", "cidade", "projeto"], "desligado é o de hoje"
        assert [e["code"] for e in depois.data["errors"]] == [e["code"] for e in antes.data["errors"]]
        assert _vazou(depois, historico) == []
