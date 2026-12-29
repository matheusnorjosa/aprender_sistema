"""
Virada de ano, PR 3 de 7: o choque de agenda com BLOQUEIO de histórico (RD-02 e RD-03, códigos T e P).

O choque lê todos os anos e continua barrando. O que a resposta CONTA sobre o bloqueio de histórico muda para quem não é
do histórico (só o superusuário e o DAT são; o Controle, a Superintendência e a coordenadora não): sem `ref_id` e sem o
horário do bloqueio, só "já há um bloqueio nesse horário". É a mesma máscara que o PR 2 pôs nos eventos (X, D e C), agora
também nos conflitos T e P, que citam o id e o intervalo de um bloqueio.

O caso real: o bloqueio de histórico (30/12 a 31/12 às 23h30, histórico porque começa antes de 31/12 e não passa para
01/01) bate no evento novo que cruza a virada (31/12 às 23h a 01/01 às 2h, corrente pela cláusula da virada).
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportOptionalMemberAccess=false, reportArgumentType=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false

from __future__ import annotations

import re
from typing import Any

from django.core.cache import cache

import pytest

from apps.core.models import AvailabilityBlock, Solicitacao
from apps.core.services import solicitacao_historico as sh
from apps.core.tests.factories import MunicipioFactory, ProjetoFactory, liberar_par
from apps.core.tests.virada_apoio import em, hoje
from apps.core.tests.virada_eventos_apoio import HOJE, Cenario, cliente, desligar, ligar

pytestmark = pytest.mark.django_db

NOVO = (em(2026, 12, 31, 23), em(2027, 1, 1, 2))
QUEM_NAO_E_DO_HISTORICO = ["controle", "gerente_superintendencia"]


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


class Mundo:
    def __init__(self) -> None:
        self.cenario = Cenario()
        self.formador = self.cenario.personas["formador"]
        self.municipio = MunicipioFactory(nome="MunDoNovo")
        self.projeto = ProjetoFactory(gerencia=self.cenario.g_a, nome="ProjetoDoNovo", fluxo="NAO_SUPER")
        liberar_par(self.municipio, self.projeto)

    def bloqueio(self, inicio, fim, tipo: str = "T") -> AvailabilityBlock:
        return AvailabilityBlock.objects.create(
            usuario=self.formador, inicio=inicio, fim=fim, tipo=tipo, status="aprovado"
        )

    def historico(self, tipo: str = "T") -> AvailabilityBlock:
        return self.bloqueio(em(2026, 12, 30, 8), em(2026, 12, 31, 23, 30), tipo)

    def payload(self) -> dict[str, Any]:
        return {
            "projeto": self.projeto.pk,
            "municipio": self.municipio.pk,
            "tipo_evento": self.cenario.tipo.pk,
            "coordenador_acompanha": False,
            "inicio": NOVO[0].isoformat(),
            "fim": NOVO[1].isoformat(),
            "extra_participants": {"formador_ids": [self.formador.pk]},
        }

    def consulta(self) -> dict[str, str]:
        return {"usuario_id": str(self.formador.pk), "inicio": NOVO[0].isoformat(), "fim": NOVO[1].isoformat()}


@pytest.fixture
def mundo() -> Mundo:
    return Mundo()


def _vazou(resposta: Any, bloqueio: AvailabilityBlock) -> list[str]:
    """O que a resposta diz do bloqueio de histórico: o id (`ref_id` e `#`) e o horário dele."""
    texto = resposta.content.decode("utf-8")
    achados: list[str] = []
    if re.search(rf'"ref_id":\s*{bloqueio.id}\b', texto):
        achados.append("ref_id")
    if re.search(r"30/12", texto):
        achados.append("horario")
    return achados


class TestConsulta:
    @pytest.mark.parametrize("tipo", ["T", "P"])
    @pytest.mark.parametrize("persona", QUEM_NAO_E_DO_HISTORICO)
    def test_o_check_barra_sem_citar_o_bloqueio_de_historico(self, mundo, settings, tipo, persona):
        bloqueio = mundo.historico(tipo)
        api = cliente(mundo.cenario.personas[persona])
        with hoje(*HOJE):
            desligar(settings)
            antes = api.get("/api/availability/check/", mundo.consulta())
            ligar(settings)
            depois = api.get("/api/availability/check/", mundo.consulta())
        assert antes.status_code == depois.status_code == 200, depois.data
        assert _vazou(antes, bloqueio) == ["ref_id", "horario"], "desligado é o de hoje: com o detalhe"
        assert depois.data["ok"] is False and antes.data["ok"] is False, "o choque segue barrando"
        assert [c["code"] for c in depois.data["conflicts"]] == [tipo]
        assert _vazou(depois, bloqueio) == []
        assert depois.data["conflicts"][0]["ref_id"] is None
        assert "bloqueio" in depois.data["conflicts"][0]["detail"]

    @pytest.mark.parametrize("persona", ["dat", "superusuario"])
    def test_quem_e_do_historico_recebe_a_resposta_de_hoje(self, mundo, settings, persona):
        bloqueio = mundo.historico()
        api = cliente(mundo.cenario.personas[persona])
        with hoje(*HOJE):
            desligar(settings)
            antes = api.get("/api/availability/check/", mundo.consulta())
            ligar(settings)
            depois = api.get("/api/availability/check/", mundo.consulta())
        assert antes.data == depois.data
        assert _vazou(depois, bloqueio) == ["ref_id", "horario"]

    def test_o_bloqueio_corrente_continua_citado_a_quem_nao_e_do_historico(self, mundo, settings):
        """Controle positivo da máscara: ela é seletiva (só o que a pessoa não vê)."""
        corrente = mundo.bloqueio(em(2026, 12, 31, 22), em(2027, 1, 1, 1))  # cruza a virada: visível pela cláusula
        api = cliente(mundo.cenario.personas["controle"])
        ligar(settings)
        with hoje(*HOJE):
            resposta = api.get("/api/availability/check/", mundo.consulta())
        assert resposta.data["conflicts"][0]["ref_id"] == corrente.id
        assert "Conflita com bloqueio" in resposta.data["conflicts"][0]["detail"]

    def test_o_check_many_mascara_o_bloqueio_de_historico(self, mundo, settings):
        bloqueio = mundo.historico()
        api = cliente(mundo.cenario.personas["controle"])
        corpo = {"usuarios_ids": [mundo.formador.pk], "inicio": NOVO[0].isoformat(), "fim": NOVO[1].isoformat()}
        with hoje(*HOJE):
            desligar(settings)
            antes = api.post("/api/availability/check-many/", corpo, format="json")
            ligar(settings)
            depois = api.post("/api/availability/check-many/", corpo, format="json")
        assert _vazou(antes, bloqueio) == ["ref_id", "horario"]
        assert _vazou(depois, bloqueio) == []
        assert depois.data["results"][0]["ok"] is False
        assert depois.data["results"][0]["conflicts"][0]["code"] == "T"

    def test_o_mesmo_id_de_bloqueio_e_de_evento_nao_se_confundem(self, mundo, settings):
        """`ref_id` de T e de X são de tabelas diferentes: o id do bloqueio escondido não esconde o evento de mesmo número."""
        from apps.core.models import Participation
        from apps.core.tests.factories import SolicitacaoFactory

        evento = SolicitacaoFactory(
            usuario=mundo.cenario.autor,
            projeto=mundo.cenario.projeto_super,
            municipio=mundo.municipio,
            tipo_evento=mundo.cenario.tipo,
            inicio=em(2027, 1, 1, 0, 30),
            fim=em(2027, 1, 1, 1, 30),
            status="aprovado",
        )
        Participation.objects.create(solicitacao=evento, usuario=mundo.formador, role="FORMADOR")
        # o bloqueio de histórico ganha o mesmo número do evento corrente
        bloqueio = AvailabilityBlock.objects.create(
            pk=evento.pk,
            usuario=mundo.formador,
            inicio=em(2026, 12, 30, 8),
            fim=em(2026, 12, 31, 23, 30),
            tipo="T",
            status="aprovado",
        )
        assert bloqueio.pk == evento.pk
        api = cliente(mundo.cenario.personas["controle"])
        ligar(settings)
        with hoje(*HOJE):
            resposta = api.get("/api/availability/check/", mundo.consulta())
        por_codigo = {c["code"]: c for c in resposta.data["conflicts"]}
        assert por_codigo["T"]["ref_id"] is None, "o bloqueio de histórico está escondido"
        assert por_codigo["X"]["ref_id"] == evento.pk, "o evento corrente de mesmo número continua citado"


class TestRecusa:
    def test_criar_o_evento_recusa_sem_citar_o_bloqueio_de_historico(self, mundo, settings):
        bloqueio = mundo.historico()
        api = cliente(mundo.cenario.personas["coordenadora"])
        corpo = mundo.payload()
        with hoje(*HOJE):
            desligar(settings)
            antes = api.post("/api/solicitacoes/", corpo, format="json")
            ligar(settings)
            depois = api.post("/api/solicitacoes/", corpo, format="json")
        assert antes.status_code == depois.status_code == 400, depois.data
        assert antes.data["code"] == depois.data["code"] == "availability_conflict"
        assert _vazou(antes, bloqueio) == ["ref_id", "horario"], "desligado é o de hoje: com o detalhe"
        assert _vazou(depois, bloqueio) == []
        assert depois.data["errors"]["blocked_participants"][0]["conflicts"][0]["ref_id"] is None
        assert not Solicitacao.objects.filter(municipio=mundo.municipio).exists(), "nada foi gravado"

    def test_o_superusuario_recebe_a_recusa_de_hoje(self, mundo, settings):
        bloqueio = mundo.historico()
        api = cliente(mundo.cenario.personas["superusuario"])
        corpo = {**mundo.payload(), "coordenador": mundo.cenario.personas["coordenadora"].pk}
        with hoje(*HOJE):
            ligar(settings)
            depois = api.post("/api/solicitacoes/", corpo, format="json")
        assert depois.status_code == 400, depois.data
        assert _vazou(depois, bloqueio) == ["ref_id", "horario"]


class TestMascaraNoServico:
    def test_quem_e_do_historico_e_o_desligado_nao_fazem_consulta(self, mundo, settings, django_assert_num_queries):
        from apps.core.services.availability_service import Conflict

        itens = [Conflict("T", "Bloqueio total", "x", ref_id=1), Conflict("X", "Sobreposição", "y", ref_id=2)]
        dat = mundo.cenario.personas["dat"]
        controle = mundo.cenario.personas["controle"]
        desligar(settings)
        with django_assert_num_queries(0):
            assert sh.ocultar_historico(controle, itens) == itens
        ligar(settings)
        with hoje(*HOJE):
            sh.ve_historico(dat)  # esquenta o cache de capacidades: o que se conta é a máscara, não o RBAC
            with django_assert_num_queries(0):
                assert sh.ocultar_historico(dat, itens) == itens
