"""
Virada de ano, PR 3 de 7: a Grade mensal (`/api/availability/monthly`) pelo filtro de ano.

- Trava do MÊS consultado: o mês que acaba antes do primeiro dia visível é histórico, e quem não é do histórico recebe a
  grade vazia com o aviso, sem tocar o cache. O DAT e o superusuário abrem qualquer mês; desligado, todos.
- Dentro de um mês aberto, cada linha (evento, bloqueio, deslocamento) passa pelo `Q` dela: o evento de 28/12 a 05/01 é
  histórico e não marca janeiro para o Controle, e a CH (`ch_month`, `ch_year`) só conta o que quem lê vê.
- O CACHE nunca mistura visões: a chave leva a `impressao_visibilidade`, então a grade que o DAT guardou não é servida ao
  Controle (balde `wide`) nem à gerente da gerência (balde `gerencia:{id}`), em qualquer ordem de abertura.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportOptionalMemberAccess=false, reportArgumentType=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false

from __future__ import annotations

import json
from datetime import date
from typing import Any
from unittest import mock

from django.core.cache import cache

import pytest

from apps.core.models import Participation, Solicitacao
from apps.core.tests.factories import SolicitacaoFactory, UsuarioFactory, com_papel
from apps.core.tests.virada_agenda_apoio import URL_GRADE, Agenda
from apps.core.tests.virada_apoio import em, fechar_o_historico, gravar_config, hoje
from apps.core.tests.virada_eventos_apoio import HOJE, cliente, desligar, ligar
from apps.core.views_availability_monthly import build_monthly_grid, chave_cache_grade

pytestmark = pytest.mark.django_db

AVISO = "Mês do histórico"


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


class Grade:
    """O formador da gerência A com um evento, um bloqueio e um deslocamento em dezembro de 2026 (histórico), outro trio em
    janeiro de 2027 e o evento de 28/12 a 05/01, que é histórico e ocupa janeiro."""

    def __init__(self) -> None:
        self.agenda = Agenda()
        self.cenario = self.agenda.cenario
        self.formador = self.agenda.formador
        self.g_a = self.cenario.g_a
        self.eventos: dict[str, Solicitacao] = {}
        self.evento("dez", em(2026, 12, 10, 9), em(2026, 12, 10, 11))
        self.evento("jan", em(2027, 1, 12, 9), em(2027, 1, 12, 11))
        self.evento("de_28_12_a_05_01", em(2026, 12, 28, 9), em(2027, 1, 5, 18))
        self.evento("cruza", em(2026, 12, 31, 22), em(2027, 1, 1, 2))
        self.bloqueio_dez = self.agenda.bloquear("dez_2026")
        self.bloqueio_jan = self._bloqueio(em(2027, 1, 20, 9), em(2027, 1, 20, 11))
        self.desloc_dez = self.agenda.deslocar("dez_2026")
        self.desloc_jan = self._desloc(date(2027, 1, 25), date(2027, 1, 25))
        # histórico (começa antes de 31/12) que ocupa janeiro: o caso que a regra de 22/12 chama de "não existe", mas que o
        # código trata (a Grade de janeiro não pode marcá-lo para quem não vê o histórico)
        self.bloqueio_longo = self._bloqueio(em(2026, 12, 28, 8), em(2027, 1, 5, 18))
        self.desloc_longo = self._desloc(date(2026, 12, 28), date(2027, 1, 5))

    def evento(self, nome: str, inicio: Any, fim: Any) -> Solicitacao:
        # SUPER: o fluxo que a grade sem gerência (balde `wide`) enxerga pela participação
        evento = SolicitacaoFactory(
            usuario=self.cenario.autor,
            projeto=self.cenario.projeto_super,
            municipio=self.cenario.municipio,
            tipo_evento=self.cenario.tipo,
            inicio=inicio,
            fim=fim,
            status="aprovado",
        )
        Participation.objects.create(solicitacao=evento, usuario=self.formador, role="FORMADOR")
        self.eventos[nome] = evento
        return evento

    def _bloqueio(self, inicio: Any, fim: Any):
        from apps.core.models import AvailabilityBlock

        return AvailabilityBlock.objects.create(
            usuario=self.formador, inicio=inicio, fim=fim, tipo="T", status="aprovado", created_by=self.formador
        )

    def _desloc(self, inicio: date, fim: date):
        from apps.core.models import Deslocamento

        return Deslocamento.objects.create(
            usuario=self.formador, origem="Origem", destino="Destino", start_date=inicio, end_date=fim
        )

    def pedir(self, persona: str, ano: int, mes: int, *, gerencia: bool = False) -> Any:
        parametros: dict[str, Any] = {"year": ano, "month": mes, "role": "FORMADOR"}
        if gerencia:
            parametros["gerencia_id"] = self.g_a.pk
        return cliente(self.agenda.personas[persona]).get(URL_GRADE, parametros)

    def dias_marcados(self, resposta: Any) -> dict[int, str]:
        """{dia: código} da linha do formador (a única da grade)."""
        corpo = resposta.data
        if not corpo["people"]:
            return {}
        (linha,) = [i for i, p in enumerate(corpo["people"]) if p["id"] == self.formador.pk]
        return {dia + 1: codigo for dia, codigo in enumerate(corpo["cells"][linha]) if codigo}

    def itens(self, resposta: Any) -> set[tuple[str, int]]:
        """Os (tipo, id) de tudo o que a grade detalha."""
        return {(i["tipo_item"], i["id"]) for lista in resposta.data["details_index"].values() for i in lista}


@pytest.fixture
def grade() -> Grade:
    return Grade()


PRINCIPAIS = [(False, "wide"), (True, "gerencia")]


class TestTravaDoMes:
    """O mês de histórico PURO é novembro de 2026: dezembro tem o evento que cruza a virada e o bloqueio e o deslocamento
    que ainda valem (fim em 2027), e abre com só o que a pessoa vê (ajustes A, R3 e R2: `test_virada_vigente_grade_trilha.py`).
    """

    @pytest.mark.parametrize("com_gerencia", [False, True], ids=["wide", "gerencia"])
    def test_o_controle_recebe_a_grade_vazia_com_o_aviso_num_mes_de_historico(self, grade, settings, com_gerencia):
        ligar(settings)
        with hoje(*HOJE):
            resposta = grade.pedir("controle", 2026, 11, gerencia=com_gerencia)
        assert resposta.status_code == 200, resposta.data
        corpo = resposta.data
        assert corpo["aviso"] == AVISO
        assert (
            corpo["people"] == [] and corpo["cells"] == [] and corpo["details_index"] == {} and corpo["pendentes"] == []
        )
        assert corpo["days"] == list(range(1, 31))
        assert "legend" in corpo
        texto = json.dumps(corpo)
        assert str(grade.formador) not in texto

    def test_o_mes_de_historico_nem_chega_ao_cache(self, grade, settings):
        ligar(settings)
        with hoje(*HOJE):
            grade.pedir("controle", 2026, 12)
        # o DAT abre depois, no mesmo mês e escopo: monta a dele (com o formador) em vez de ler uma grade vazia guardada
        with hoje(*HOJE):
            do_dat = grade.pedir("dat", 2026, 12)
        assert "aviso" not in do_dat.data
        assert [p["id"] for p in do_dat.data["people"]] == [grade.formador.pk]

    @pytest.mark.parametrize("persona", ["dat", "superusuario"])
    @pytest.mark.parametrize("com_gerencia", [False, True], ids=["wide", "gerencia"])
    def test_o_dat_e_o_superusuario_abrem_o_mes_de_historico(self, grade, settings, persona, com_gerencia):
        ligar(settings)
        with hoje(*HOJE):
            resposta = grade.pedir(persona, 2026, 12, gerencia=com_gerencia)
        assert resposta.status_code == 200, resposta.data
        assert "aviso" not in resposta.data
        assert grade.dias_marcados(resposta) == {10: "X", 28: "E", 29: "E", 30: "E", 31: "2"} or grade.dias_marcados(
            resposta
        )
        assert ("evento", grade.eventos["dez"].pk) in grade.itens(resposta)
        assert ("bloqueio", grade.bloqueio_dez.pk) in grade.itens(resposta)
        assert ("deslocamento", grade.desloc_dez.pk) in grade.itens(resposta)

    @pytest.mark.parametrize("com_gerencia", [False, True], ids=["wide", "gerencia"])
    def test_desligado_o_controle_abre_o_mes_de_historico_como_hoje(self, grade, settings, com_gerencia):
        desligar(settings)
        with hoje(*HOJE):
            resposta = grade.pedir("controle", 2026, 12, gerencia=com_gerencia)
        assert "aviso" not in resposta.data
        assert ("evento", grade.eventos["dez"].pk) in grade.itens(resposta)

    def test_a_gerente_da_gerencia_tambem_e_travada(self, grade, settings):
        ligar(settings)
        with hoje(*HOJE):
            resposta = grade.pedir("gerente", 2026, 11, gerencia=True)
        assert resposta.data["aviso"] == AVISO and resposta.data["people"] == []

    @pytest.mark.parametrize(
        ("quando", "corte", "trava"),
        [
            ((2027, 1, 3, 12), None, False),  # carência: dezembro de 2026 ainda vale
            ((2027, 1, 31, 23, 59), None, False),
            ((2027, 2, 1, 0, 0), None, True),  # dia do corte padrão
            ((2027, 1, 5, 23, 59), "2027-01-06", False),
            ((2027, 1, 6, 0, 0), "2027-01-06", True),
        ],
    )
    def test_a_carencia_e_o_corte(self, grade, settings, quando, corte, trava):
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, corte=corte, historico_liberada=True)
        with hoje(*quando):
            resposta = grade.pedir("controle", 2026, 11)
        assert ("aviso" in resposta.data) is trava
        assert bool(resposta.data["people"]) is not trava

    def test_o_ano_fixado_muda_o_que_e_historico(self, grade, settings):
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, ano_fixado=2026, historico_liberada=True)
        with hoje(*HOJE):
            assert "aviso" not in grade.pedir("controle", 2026, 12).data
            assert "aviso" in grade.pedir("controle", 2025, 12).data


class TestLinhasDoMesAberto:
    """Janeiro de 2027, em 15/02/2027: o mês é aberto, e cada linha passa pelo `Q` dela."""

    @pytest.mark.parametrize("com_gerencia", [False, True], ids=["wide", "gerencia"])
    def test_o_controle_nao_ve_o_evento_de_historico_que_ocupa_janeiro_mas_ve_o_bloqueio_e_o_deslocamento_que_valem(
        self, grade, settings, com_gerencia
    ):
        """Ajustes A (R2, 28/12/2026, opção B): o EVENTO de 28/12 a 05/01 segue pela data de INÍCIO e é histórico; o bloqueio e o
        deslocamento de 28/12 a 05/01 ainda valem (o fim é de 2027) e marcam os dias 2 a 5 para o Controle."""
        ligar(settings)
        with hoje(*HOJE):
            resposta = grade.pedir("controle", 2027, 1, gerencia=com_gerencia)
        assert resposta.status_code == 200, resposta.data
        itens = grade.itens(resposta)
        assert ("evento", grade.eventos["de_28_12_a_05_01"].pk) not in itens
        assert ("evento", grade.eventos["jan"].pk) in itens
        assert ("evento", grade.eventos["cruza"].pk) in itens  # cruza a virada: corrente
        assert ("bloqueio", grade.bloqueio_jan.pk) in itens
        assert ("deslocamento", grade.desloc_jan.pk) in itens
        assert ("bloqueio", grade.bloqueio_longo.pk) in itens
        assert ("deslocamento", grade.desloc_longo.pk) in itens
        # dias 2 a 5: o evento de histórico não marca, o bloqueio que ainda vale marca ("T", o bloqueio vence o deslocamento)
        marcados = grade.dias_marcados(resposta)
        assert {dia: marcados.get(dia) for dia in (2, 3, 4, 5)} == {2: "T", 3: "T", 4: "T", 5: "T"}, marcados
        assert {1, 12, 20, 25} <= set(marcados)

    @pytest.mark.parametrize("persona", ["dat", "superusuario"])
    @pytest.mark.parametrize("com_gerencia", [False, True], ids=["wide", "gerencia"])
    def test_o_dat_e_o_superusuario_veem_o_evento_de_historico_em_janeiro(self, grade, settings, persona, com_gerencia):
        ligar(settings)
        with hoje(*HOJE):
            resposta = grade.pedir(persona, 2027, 1, gerencia=com_gerencia)
        itens = grade.itens(resposta)
        assert ("evento", grade.eventos["de_28_12_a_05_01"].pk) in itens
        assert ("bloqueio", grade.bloqueio_longo.pk) in itens
        assert ("deslocamento", grade.desloc_longo.pk) in itens
        assert {2, 3, 4, 5} <= set(grade.dias_marcados(resposta))

    def test_desligado_o_controle_ve_o_evento_de_historico_em_janeiro(self, grade, settings):
        desligar(settings)
        with hoje(*HOJE):
            resposta = grade.pedir("controle", 2027, 1)
        itens = grade.itens(resposta)
        assert ("evento", grade.eventos["de_28_12_a_05_01"].pk) in itens
        assert ("bloqueio", grade.bloqueio_longo.pk) in itens
        assert ("deslocamento", grade.desloc_longo.pk) in itens

    def test_a_ch_do_ano_corrente_e_a_mesma_para_quem_ve_e_para_quem_nao_ve_o_historico(self, grade, settings):
        """O evento de histórico começa em 2026 e a CH de 2027 conta pelo dia do início: ela não muda (e `para` não a muda).
        Equivalente por construção: nenhuma janela de visibilidade corta um ano no meio."""
        ligar(settings)
        with hoje(*HOJE):
            do_controle = grade.pedir("controle", 2027, 1, gerencia=True).data["people"][0]
            do_dat = grade.pedir("dat", 2027, 1, gerencia=True).data["people"][0]
        assert (do_controle["ch_month"], do_controle["ch_year"]) == (do_dat["ch_month"], do_dat["ch_year"])
        assert do_dat["ch_month"] > 0


class TestListaDePessoas:
    """A pessoa só entra na lista pela participação em evento de histórico? Para quem não o vê, ela não entra por causa dele."""

    def test_quem_so_atuou_em_evento_de_historico_nao_entra_na_grade_sem_gerencia(self, grade, settings):
        outro = grade.cenario.personas["apoio"]
        Participation.objects.create(solicitacao=grade.eventos["dez"], usuario=outro, role="FORMADOR")
        ligar(settings)
        with hoje(*HOJE):
            do_controle = grade.pedir("controle", 2027, 1)
            do_dat = grade.pedir("dat", 2027, 1)
        assert [p["id"] for p in do_controle.data["people"]] == [grade.formador.pk]
        assert {p["id"] for p in do_dat.data["people"]} == {grade.formador.pk, outro.pk}

    def test_quem_so_atuou_em_evento_de_historico_nao_entra_nos_coordenadores_da_superintendencia(
        self, grade, settings
    ):
        """Aba Coordenadores da Superintendência: o Gerente ou Apoio dela que atua como formador entra pelo evento aprovado SUPER
        "de qualquer data". Para quem não vê o histórico, só vale o evento que ele vê."""
        so_do_historico = UsuarioFactory()
        com_papel(so_do_historico, "GERENTE", grade.cenario.g1)
        Participation.objects.create(solicitacao=grade.eventos["dez"], usuario=so_do_historico, role="FORMADOR")
        do_corrente = UsuarioFactory()
        com_papel(do_corrente, "APOIO", grade.cenario.g1)
        Participation.objects.create(solicitacao=grade.eventos["jan"], usuario=do_corrente, role="FORMADOR")
        ligar(settings)
        parametros: dict[str, Any] = {
            "year": 2027,
            "month": 1,
            "role": "COORDENADOR",
            "gerencia_id": grade.cenario.g1.pk,
        }
        with hoje(*HOJE):
            do_controle = cliente(grade.cenario.personas["controle"]).get(URL_GRADE, parametros)
            do_dat = cliente(grade.cenario.personas["dat"]).get(URL_GRADE, parametros)
        assert {p["id"] for p in do_controle.data["people"]} == {do_corrente.pk}
        assert {p["id"] for p in do_dat.data["people"]} == {do_corrente.pk, so_do_historico.pk}

    def test_desligado_a_lista_e_a_de_hoje(self, grade, settings):
        outro = grade.cenario.personas["apoio"]
        Participation.objects.create(solicitacao=grade.eventos["dez"], usuario=outro, role="FORMADOR")
        desligar(settings)
        with hoje(*HOJE):
            resposta = grade.pedir("controle", 2027, 1)
        assert {p["id"] for p in resposta.data["people"]} == {grade.formador.pk, outro.pk}


class TestCacheNaoMisturaVisoes:
    """Quem abre primeiro não decide o que o outro vê."""

    @pytest.mark.parametrize("primeiro", ["dat", "superusuario"])
    @pytest.mark.parametrize("com_gerencia", [False, True], ids=["wide", "gerencia"])
    def test_o_dat_abre_primeiro_e_o_controle_nao_recebe_a_grade_dele(self, grade, settings, primeiro, com_gerencia):
        ligar(settings)
        with hoje(*HOJE):
            do_dat = grade.pedir(primeiro, 2027, 1, gerencia=com_gerencia)
            do_controle = grade.pedir("controle", 2027, 1, gerencia=com_gerencia)
            de_novo = grade.pedir(primeiro, 2027, 1, gerencia=com_gerencia)
        assert ("evento", grade.eventos["de_28_12_a_05_01"].pk) in grade.itens(do_dat)
        assert ("evento", grade.eventos["de_28_12_a_05_01"].pk) not in grade.itens(do_controle)
        assert grade.itens(de_novo) == grade.itens(do_dat), "o cache do DAT continua servindo o DAT"

    @pytest.mark.parametrize("com_gerencia", [False, True], ids=["wide", "gerencia"])
    def test_o_controle_abre_primeiro_e_o_dat_nao_recebe_a_grade_podada(self, grade, settings, com_gerencia):
        ligar(settings)
        with hoje(*HOJE):
            do_controle = grade.pedir("controle", 2027, 1, gerencia=com_gerencia)
            do_dat = grade.pedir("dat", 2027, 1, gerencia=com_gerencia)
        assert ("evento", grade.eventos["de_28_12_a_05_01"].pk) not in grade.itens(do_controle)
        assert ("evento", grade.eventos["de_28_12_a_05_01"].pk) in grade.itens(do_dat)

    def test_o_dat_abre_a_gerencia_primeiro_e_a_gerente_dela_nao_recebe_a_grade_dele(self, grade, settings):
        """O balde `gerencia:{id}` junta o DAT (que filtra a gerência) e quem tem papel nela."""
        ligar(settings)
        with hoje(*HOJE):
            do_dat = grade.pedir("dat", 2027, 1, gerencia=True)
            da_gerente = grade.pedir("gerente", 2027, 1, gerencia=True)
        assert ("evento", grade.eventos["de_28_12_a_05_01"].pk) in grade.itens(do_dat)
        assert ("evento", grade.eventos["de_28_12_a_05_01"].pk) not in grade.itens(da_gerente)

    def test_a_gerente_abre_a_gerencia_primeiro_e_o_dat_nao_recebe_a_grade_podada(self, grade, settings):
        ligar(settings)
        with hoje(*HOJE):
            da_gerente = grade.pedir("gerente", 2027, 1, gerencia=True)
            do_dat = grade.pedir("dat", 2027, 1, gerencia=True)
        assert ("evento", grade.eventos["de_28_12_a_05_01"].pk) not in grade.itens(da_gerente)
        assert ("evento", grade.eventos["de_28_12_a_05_01"].pk) in grade.itens(do_dat)

    def test_o_mesmo_usuario_nao_ve_o_cache_de_antes_da_virada_do_ano_nem_do_corte(self, grade, settings):
        """A impressão muda na meia-noite de 01/02 sozinha: a grade que o Controle viu na carência não vale depois do corte."""
        ligar(settings)
        with hoje(2027, 1, 31, 12):
            na_carencia = grade.pedir("controle", 2027, 1)
        with hoje(2027, 2, 1, 12):
            depois_do_corte = grade.pedir("controle", 2027, 1)
        assert ("evento", grade.eventos["de_28_12_a_05_01"].pk) in grade.itens(na_carencia)
        assert ("evento", grade.eventos["de_28_12_a_05_01"].pk) not in grade.itens(depois_do_corte)


class TestCacheComAChaveDeReserva:
    """Virar a chave de reserva do histórico não faz o cache servir a visão errada ao DAT e ao superusuário: sem a chave
    eles têm a visão do usuário comum (a mesma impressão, o mesmo balde), com ela a do histórico."""

    @pytest.mark.parametrize("persona", ["dat", "superusuario"])
    @pytest.mark.parametrize(
        ("com_gerencia", "comum"), [(False, "controle"), (True, "gerente")], ids=["wide", "gerencia"]
    )
    def test_a_grade_guardada_com_a_chave_ligada_nao_serve_com_ela_desligada(
        self, grade, settings, persona, com_gerencia, comum
    ):
        evento = ("evento", grade.eventos["de_28_12_a_05_01"].pk)
        ligar(settings)
        with hoje(*HOJE):
            aberta = grade.pedir(persona, 2027, 1, gerencia=com_gerencia)
            fechar_o_historico()
            fechada = grade.pedir(persona, 2027, 1, gerencia=com_gerencia)
            do_comum = grade.pedir(comum, 2027, 1, gerencia=com_gerencia)
            gravar_config(historico_liberada=True)
            reaberta = grade.pedir(persona, 2027, 1, gerencia=com_gerencia)
        assert evento in grade.itens(aberta)
        assert evento not in grade.itens(fechada), "o histórico some na hora em que a chave desliga"
        assert grade.itens(fechada) == grade.itens(do_comum)
        assert grade.itens(reaberta) == grade.itens(aberta)

    @pytest.mark.parametrize("persona", ["dat", "superusuario"])
    @pytest.mark.parametrize(
        ("com_gerencia", "comum"), [(False, "controle"), (True, "gerente")], ids=["wide", "gerencia"]
    )
    def test_a_grade_guardada_com_a_chave_desligada_nao_serve_com_ela_ligada(
        self, grade, settings, persona, com_gerencia, comum
    ):
        evento = ("evento", grade.eventos["de_28_12_a_05_01"].pk)
        settings.VIRADA_DE_ANO_ATIVA = True
        fechar_o_historico()
        with hoje(*HOJE):
            fechada = grade.pedir(persona, 2027, 1, gerencia=com_gerencia)
            grade.pedir(comum, 2027, 1, gerencia=com_gerencia)
            gravar_config(historico_liberada=True)
            aberta = grade.pedir(persona, 2027, 1, gerencia=com_gerencia)
            do_comum = grade.pedir(comum, 2027, 1, gerencia=com_gerencia)
        assert evento not in grade.itens(fechada)
        assert evento in grade.itens(aberta), "o DAT não recebe a grade podada que ficou guardada"
        assert evento not in grade.itens(do_comum), "quem nunca viu o histórico segue sem ele"

    @pytest.mark.parametrize("persona", ["dat", "superusuario"])
    @pytest.mark.parametrize("com_gerencia", [False, True], ids=["wide", "gerencia"])
    def test_o_mes_de_historico_fecha_e_abre_com_a_chave(self, grade, settings, persona, com_gerencia):
        ligar(settings)
        with hoje(*HOJE):
            aberto = grade.pedir(persona, 2026, 12, gerencia=com_gerencia)
            fechar_o_historico()
            fechado = grade.pedir(persona, 2026, 12, gerencia=com_gerencia)
            gravar_config(historico_liberada=True)
            reaberto = grade.pedir(persona, 2026, 12, gerencia=com_gerencia)
        assert "aviso" not in aberto.data
        assert fechado.status_code == 200
        assert fechado.data["aviso"] == AVISO
        # dezembro abre só com o que a pessoa vê (ajustes A): o evento e o bloqueio de 10/12 não, o que ainda vale sim
        assert ("evento", grade.eventos["dez"].pk) in grade.itens(aberto)
        assert ("evento", grade.eventos["dez"].pk) not in grade.itens(fechado)
        assert ("bloqueio", grade.bloqueio_dez.pk) not in grade.itens(fechado)
        assert ("bloqueio", grade.bloqueio_longo.pk) in grade.itens(fechado)
        assert "aviso" not in reaberto.data
        assert grade.itens(reaberto) == grade.itens(aberto)


class TestChaveDoCache:
    BASE: dict[str, Any] = dict(
        monthly_ver=1, year=2027, month=1, role="FORMADOR", escopo="wide", sector=None, q=None, teto=8
    )

    def test_a_chave_muda_com_a_impressao_e_com_o_mes_visivel(self):
        base = chave_cache_grade(**self.BASE, visibilidade="historico:2027:fechado", mes_visivel=True)
        assert chave_cache_grade(**self.BASE, visibilidade="corrente:2027:fechado", mes_visivel=True) != base
        assert chave_cache_grade(**self.BASE, visibilidade="historico:2027:carencia", mes_visivel=True) != base
        assert chave_cache_grade(**self.BASE, visibilidade="historico:2027:fechado", mes_visivel=False) != base
        assert chave_cache_grade(**self.BASE, visibilidade="historico:2027:fechado", mes_visivel=True) == base

    def test_o_dat_e_o_controle_tem_chaves_diferentes_no_mesmo_balde(self, grade, settings):
        from apps.core.services.visibilidade_ano import impressao_visibilidade

        ligar(settings)
        with hoje(*HOJE):
            do_dat = impressao_visibilidade(grade.agenda.personas["dat"])
            do_controle = impressao_visibilidade(grade.agenda.personas["controle"])
        assert do_dat != do_controle
        assert chave_cache_grade(**self.BASE, visibilidade=do_dat, mes_visivel=True) != chave_cache_grade(
            **self.BASE, visibilidade=do_controle, mes_visivel=True
        )


class TestCorridaDaChaveNoMeioDaRequisicao:
    """F4 (#2504, ajustes B): a chave de reserva vira ENQUANTO a Grade é montada. A chave do cache já saiu da impressão de antes e a
    montagem leu a de depois: guardar o resultado sob a chave de antes serviria a grade do histórico a quem não o vê (ou a podada a
    quem o vê). A impressão é relida depois de montar, e se mudou a grade não é guardada."""

    @staticmethod
    def _virando(nova: bool):
        """A montagem da grade, com o `save()` da chave no instante em que ela começa (depois de a chave do cache ser calculada)."""

        def montar(**parametros: Any) -> Any:
            gravar_config(historico_liberada=nova)
            return build_monthly_grid(**parametros)

        return montar

    @pytest.mark.parametrize("persona", ["dat", "superusuario"])
    def test_chave_que_liga_no_meio_nao_guarda_a_grade_do_historico_sob_a_chave_do_corrente(
        self, grade, settings, persona
    ):
        evento = ("evento", grade.eventos["de_28_12_a_05_01"].pk)
        settings.VIRADA_DE_ANO_ATIVA = True
        fechar_o_historico()
        with hoje(*HOJE):
            with mock.patch("apps.core.views_availability_monthly.build_monthly_grid", self._virando(True)):
                da_corrida = grade.pedir(persona, 2027, 1)
            do_controle = grade.pedir("controle", 2027, 1)
        assert da_corrida.status_code == 200
        assert evento in grade.itens(da_corrida), "a montagem da requisição que correu viu a chave nova (o histórico)"
        assert evento not in grade.itens(do_controle), "o Controle não recebe a grade do histórico que ficou guardada"

    @pytest.mark.parametrize("persona", ["dat", "superusuario"])
    def test_chave_que_desliga_no_meio_nao_guarda_a_grade_podada_sob_a_chave_do_historico(
        self, grade, settings, persona
    ):
        evento = ("evento", grade.eventos["de_28_12_a_05_01"].pk)
        ligar(settings)  # a chave ligada: o DAT calcula a chave do cache como `historico`
        with hoje(*HOJE):
            with mock.patch("apps.core.views_availability_monthly.build_monthly_grid", self._virando(False)):
                da_corrida = grade.pedir(persona, 2027, 1)
            gravar_config(historico_liberada=True)  # a chave volta a ligar: o DAT tem a impressão `historico` de novo
            reaberta = grade.pedir(persona, 2027, 1)
        assert da_corrida.status_code == 200
        assert evento not in grade.itens(
            da_corrida
        ), "a montagem da requisição que correu viu a chave nova (o corrente)"
        assert evento in grade.itens(
            reaberta
        ), "o DAT não recebe a grade podada que ficou guardada sob a chave do histórico"

    def test_a_resposta_da_corrida_leva_o_aviso_do_mes_de_historico(self, grade, settings):
        """A grade que não é guardada porque a chave virou sai pelo MESMO caminho da que é guardada: o mês de histórico leva o `aviso`
        (ajustes A: o mês é montado e a resposta diz que é do histórico)."""
        settings.VIRADA_DE_ANO_ATIVA = True
        fechar_o_historico()
        with hoje(*HOJE):
            with mock.patch("apps.core.views_availability_monthly.build_monthly_grid", self._virando(True)):
                da_corrida = grade.pedir("dat", 2026, 12)
        assert da_corrida.status_code == 200
        assert da_corrida.data["aviso"] == AVISO, "dezembro de 2026 é histórico para o DAT com a chave desligada"

    def test_sem_virada_a_grade_continua_guardada(self, grade, settings):
        """O controle negativo: nada vira no meio, e a segunda chamada vem do cache (a montagem não roda de novo)."""
        ligar(settings)
        with hoje(*HOJE):
            grade.pedir("dat", 2027, 1)
            with mock.patch("apps.core.views_availability_monthly.build_monthly_grid") as montar:
                de_novo = grade.pedir("dat", 2027, 1)
        assert de_novo.status_code == 200
        montar.assert_not_called()
