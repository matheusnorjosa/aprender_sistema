"""
Virada de ano, ajustes A (R2, decisão de Matheus de 28/12/2026, opção B): o bloqueio e o deslocamento que COMEÇAM em ano de
histórico mas AINDA VALEM no ano corrente (a licença de 15/12/2026 a 31/03/2027) continuam visíveis e podem ser encurtados.

A regra: visível enquanto o FIM for do primeiro ano visível em diante (01/01 inclusive, meia-noite de Fortaleza); só o que
terminou antes disso é histórico. O EVENTO continua pela data de INÍCIO (um evento de 15/12 a 31/03 segue sendo histórico).

- LEITURA (lista, detalhe, filtros): a licença aparece para quem não é do histórico; o que já terminou, não; o id do que
  terminou dá o mesmo 404 de um id que não existe.
- ESCRITA: encurtar, editar e excluir a licença é permitido; levá-la inteira para o histórico é recusado (400); criar uma
  licença que começa no histórico e termina no corrente é permitido (a mesma regra da leitura).
- MÁSCARA do choque: o bloqueio vigente NÃO é histórico e não é mascarado.
- Os dois estados da chave de reserva do histórico (ligada: o DAT e o superusuário leem tudo; desligada, a de produção:
  ninguém) e o interruptor desligado nos dois níveis (variável desligada; variável ligada e `ativo` falso).
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportOptionalMemberAccess=false, reportArgumentType=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime
from typing import Any
from unittest import mock

from django.core.cache import cache

import pytest

from apps.core.models import AvailabilityBlock, Deslocamento
from apps.core.services import agenda_historico as ah
from apps.core.services import solicitacao_historico as sh
from apps.core.services import visibilidade_ano as va
from apps.core.services.availability_service import Conflict
from apps.core.tests.virada_agenda_apoio import (
    MOTIVO,
    PERSONAS_DO_ESCOPO,
    URL_BLOQUEIOS,
    URL_DESLOCAMENTOS,
    Agenda,
    inexistente,
)
from apps.core.tests.virada_apoio import FORTALEZA, em, hoje
from apps.core.tests.virada_eventos_apoio import (
    HOJE,
    cliente,
    desligar,
    ids,
    ligar,
    ligar_com_o_historico_fechado,
)

pytestmark = pytest.mark.django_db

# as janelas de cada registro, por nome: (início, fim) em Fortaleza
JANELAS_DO_BLOQUEIO: dict[str, tuple[datetime, datetime]] = {
    "licenca": (em(2026, 12, 15, 8), em(2027, 3, 31, 18)),
    "acaba_na_virada": (em(2026, 12, 10, 9), em(2027, 1, 1, 0, 0)),
    "acaba_antes_da_virada": (em(2026, 12, 10, 9), datetime(2026, 12, 31, 23, 59, 59, tzinfo=FORTALEZA)),
    "acabou_em_dezembro": (em(2026, 12, 10, 9), em(2026, 12, 10, 11)),
    "de_2025": (em(2025, 6, 10, 9), em(2025, 6, 10, 11)),
    "marco": (em(2027, 3, 10, 9), em(2027, 3, 10, 11)),
}
JANELAS_DO_DESLOCAMENTO: dict[str, tuple[date, date]] = {
    "licenca": (date(2026, 12, 15), date(2027, 3, 31)),
    "acaba_na_virada": (date(2026, 12, 10), date(2027, 1, 1)),
    "acaba_antes_da_virada": (date(2026, 12, 10), date(2026, 12, 31)),
    "acabou_em_dezembro": (date(2026, 12, 10), date(2026, 12, 12)),
    "de_2025": (date(2025, 6, 10), date(2025, 6, 10)),
    "marco": (date(2027, 3, 10), date(2027, 3, 12)),
}
VISIVEIS = ("licenca", "acaba_na_virada", "marco")
HISTORICO = ("acaba_antes_da_virada", "acabou_em_dezembro", "de_2025")


@dataclass(frozen=True)
class Tipo:
    nome: str
    url: str
    modelo: Any
    campo: str  # o campo da data de início no corpo (o erro de validação aponta para ele)
    campo_do_fim: str
    janelas: dict[str, Any]

    def criar(self, agenda: Agenda, nome: str) -> Any:
        inicio, fim = self.janelas[nome]
        if self.nome == "bloqueio":
            return AvailabilityBlock.objects.create(
                usuario=agenda.formador,
                created_by=agenda.formador,
                inicio=inicio,
                fim=fim,
                tipo="T",
                motivo=MOTIVO,
                status="aprovado",
            )
        return Deslocamento.objects.create(
            usuario=agenda.formador, origem="Origem", destino="Destino", start_date=inicio, end_date=fim
        )

    def tudo(self, agenda: Agenda) -> dict[str, Any]:
        return {nome: self.criar(agenda, nome) for nome in self.janelas}

    def corpo(self, inicio: Any, fim: Any) -> dict[str, Any]:
        if self.nome == "bloqueio":
            return Agenda.corpo_do_bloqueio(inicio, fim)
        return Agenda.corpo_do_deslocamento(inicio, fim)

    def so_o_fim(self, fim: Any) -> dict[str, Any]:
        return {self.campo_do_fim: fim.isoformat()}


TIPOS = {
    "bloqueio": Tipo("bloqueio", URL_BLOQUEIOS, AvailabilityBlock, "inicio", "fim", JANELAS_DO_BLOQUEIO),
    "deslocamento": Tipo(
        "deslocamento", URL_DESLOCAMENTOS, Deslocamento, "start_date", "end_date", JANELAS_DO_DESLOCAMENTO
    ),
}
porTipo = pytest.mark.parametrize("tipo", list(TIPOS.values()), ids=list(TIPOS))


def _chave_ligada(settings: Any) -> None:
    ligar(settings)


def _chave_desligada(settings: Any) -> None:
    ligar_com_o_historico_fechado(settings)


def _variavel_desligada(settings: Any) -> None:
    desligar(settings)


def _ativo_falso(settings: Any) -> None:
    """O estado real de produção hoje: variável mestra ligada e o `Config` sem linha ou com `ativo` falso."""
    from apps.core.tests.virada_apoio import gravar_config

    settings.VIRADA_DE_ANO_ATIVA = True
    gravar_config(ativo=False)


# os dois estados do interruptor LIGADO (o DAT e o superusuário só leem o histórico com a chave de reserva ligada)
LIGADOS = {"chave_ligada": _chave_ligada, "chave_desligada": _chave_desligada}
# os dois estados do interruptor DESLIGADO (= main)
DESLIGADOS = {"variavel_desligada": _variavel_desligada, "ativo_falso": _ativo_falso}
porLigado = pytest.mark.parametrize("estado", list(LIGADOS))
porDesligado = pytest.mark.parametrize("estado", list(DESLIGADOS))


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def agenda() -> Agenda:
    return Agenda()


def _detalhe(tipo: Tipo, pk: int) -> str:
    return f"{tipo.url}{pk}/"


def _igual_ao_inexistente(resposta: Any, de_um_id_que_nao_existe: Any) -> None:
    assert resposta.status_code == de_um_id_que_nao_existe.status_code == 404, resposta.data
    assert resposta.content == de_um_id_que_nao_existe.content


def _pks(registros: dict[str, Any], nomes: tuple[str, ...]) -> set[int]:
    return {registros[n].pk for n in nomes}


# ---------------------------------------------------------------------------------------------------------------
# Leitura
# ---------------------------------------------------------------------------------------------------------------


class TestLeitura:
    @porTipo
    @porLigado
    @pytest.mark.parametrize("persona", PERSONAS_DO_ESCOPO)
    def test_a_licenca_continua_na_lista_e_o_que_acabou_nao(self, agenda, settings, tipo, estado, persona):
        registros = tipo.tudo(agenda)
        LIGADOS[estado](settings)
        with hoje(*HOJE):
            vistos = ids(cliente(agenda.personas[persona]).get(tipo.url))
        assert vistos == _pks(registros, VISIVEIS)

    @porTipo
    @porLigado
    @pytest.mark.parametrize("persona", PERSONAS_DO_ESCOPO)
    def test_o_detalhe_da_licenca_abre_e_o_do_que_acabou_da_o_404_do_id_inexistente(
        self, agenda, settings, tipo, estado, persona
    ):
        registros = tipo.tudo(agenda)
        api = cliente(agenda.personas[persona])
        LIGADOS[estado](settings)
        with hoje(*HOJE):
            fantasma = api.get(_detalhe(tipo, inexistente(tipo.modelo)))
            for nome in VISIVEIS:
                assert api.get(_detalhe(tipo, registros[nome].pk)).status_code == 200, nome
            for nome in HISTORICO:
                _igual_ao_inexistente(api.get(_detalhe(tipo, registros[nome].pk)), fantasma)

    @porTipo
    def test_o_dat_e_o_superusuario_com_a_chave_ligada_veem_tudo(self, agenda, settings, tipo):
        registros = tipo.tudo(agenda)
        _chave_ligada(settings)
        with hoje(*HOJE):
            for persona in ("dat", "superusuario"):
                vistos = ids(cliente(agenda.personas[persona]).get(tipo.url))
                assert vistos == _pks(registros, tuple(registros)), persona

    @porTipo
    @pytest.mark.parametrize("persona", ["dat", "superusuario"])
    def test_com_a_chave_desligada_o_dat_e_o_superusuario_recebem_o_que_o_controle_recebe(
        self, agenda, settings, tipo, persona
    ):
        registros = tipo.tudo(agenda)
        _chave_desligada(settings)
        with hoje(*HOJE):
            vistos = ids(cliente(agenda.personas[persona]).get(tipo.url))
        assert vistos == _pks(registros, VISIVEIS)

    @porTipo
    @porDesligado
    @pytest.mark.parametrize("persona", ["controle", "formador", "dat"])
    def test_desligado_todos_veem_tudo_como_hoje(self, agenda, settings, tipo, estado, persona):
        registros = tipo.tudo(agenda)
        DESLIGADOS[estado](settings)
        with hoje(*HOJE):
            vistos = ids(cliente(agenda.personas[persona]).get(tipo.url))
        assert vistos == _pks(registros, tuple(registros))

    @porTipo
    def test_os_filtros_da_lista_so_estreitam(self, agenda, settings, tipo):
        registros = tipo.tudo(agenda)
        _chave_desligada(settings)
        filtros = {"usuario_id": agenda.formador.pk, "data_inicio": "2020-01-01"}
        if tipo.nome == "bloqueio":
            filtros["owner"] = "me"
        with hoje(*HOJE):
            vistos = ids(cliente(agenda.personas["formador"]).get(tipo.url, filtros))
        assert vistos == _pks(registros, VISIVEIS)

    @porTipo
    @pytest.mark.parametrize(
        ("quando", "fica"),
        [
            ((2026, 12, 31, 23, 59), True),  # ainda é 2026
            ((2027, 1, 31, 23, 59), True),  # carência
            ((2027, 2, 1, 0, 0), True),  # dia do corte padrão: o fim da licença é de 2027
            ((2027, 12, 31, 23, 59), True),  # ainda 2027
            ((2028, 1, 31, 23, 59), True),  # carência de 2028: 2027 ainda vale
            ((2028, 2, 1, 0, 0), False),  # corte de 2028: o primeiro ano visível é 2028 e a licença acabou em 2027
        ],
    )
    def test_a_licenca_segue_a_data_de_hoje(self, agenda, settings, tipo, quando, fica):
        registros = tipo.tudo(agenda)
        _chave_desligada(settings)
        with hoje(*quando):
            vistos = ids(cliente(agenda.personas["controle"]).get(tipo.url))
        assert (registros["licenca"].pk in vistos) is fica

    @porTipo
    def test_na_carencia_o_que_acabou_em_dezembro_ainda_aparece(self, agenda, settings, tipo):
        registros = tipo.tudo(agenda)
        _chave_desligada(settings)
        with hoje(2027, 1, 20):
            vistos = ids(cliente(agenda.personas["controle"]).get(tipo.url))
        assert _pks(registros, ("acabou_em_dezembro", "acaba_antes_da_virada")) <= vistos
        assert registros["de_2025"].pk not in vistos


# ---------------------------------------------------------------------------------------------------------------
# Escrita
# ---------------------------------------------------------------------------------------------------------------


class TestEscrita:
    @porTipo
    @porLigado
    @pytest.mark.parametrize("persona", ["formador", "controle", "dat"])
    def test_encurtar_a_licenca_e_permitido(self, agenda, settings, tipo, estado, persona):
        registros = tipo.tudo(agenda)
        alvo = registros["licenca"]
        LIGADOS[estado](settings)
        novo_fim = em(2027, 2, 20, 18) if tipo.nome == "bloqueio" else date(2027, 2, 20)
        with hoje(*HOJE):
            resposta = cliente(agenda.personas[persona]).patch(
                _detalhe(tipo, alvo.pk), tipo.so_o_fim(novo_fim), format="json"
            )
        assert resposta.status_code == 200, resposta.data
        alvo.refresh_from_db()
        assert (alvo.fim if tipo.nome == "bloqueio" else alvo.end_date) == novo_fim

    @porTipo
    @porLigado
    @pytest.mark.parametrize("persona", ["formador", "controle"])
    def test_excluir_a_licenca_e_permitido(self, agenda, settings, tipo, estado, persona):
        registros = tipo.tudo(agenda)
        alvo = registros["licenca"]
        LIGADOS[estado](settings)
        with hoje(*HOJE):
            resposta = cliente(agenda.personas[persona]).delete(_detalhe(tipo, alvo.pk))
        assert resposta.status_code == 204, resposta.data
        assert not tipo.modelo.objects.filter(pk=alvo.pk).exists()

    @porTipo
    @porLigado
    @pytest.mark.parametrize("persona", ["formador", "controle"])
    def test_levar_a_licenca_inteira_para_o_historico_e_recusado(self, agenda, settings, tipo, estado, persona):
        registros = tipo.tudo(agenda)
        alvo = registros["licenca"]
        antes = tipo.modelo.objects.filter(pk=alvo.pk).values().get()
        LIGADOS[estado](settings)
        fim_no_historico = em(2026, 12, 20, 18) if tipo.nome == "bloqueio" else date(2026, 12, 20)
        with hoje(*HOJE):
            resposta = cliente(agenda.personas[persona]).patch(
                _detalhe(tipo, alvo.pk), tipo.so_o_fim(fim_no_historico), format="json"
            )
        assert resposta.status_code == 400, resposta.data
        assert resposta.data["code"] == "historico_so_o_dat_grava"
        # A7 (ajustes B): quem encurtou foi o FIM, então o erro aponta o campo do fim (`fim` ou `end_date`), não o do início
        assert resposta.data["errors"] == {tipo.campo_do_fim: ["O histórico está fechado."]}
        depois = tipo.modelo.objects.filter(pk=alvo.pk).values().get()
        antes.pop("updated_at", None)
        depois.pop("updated_at", None)
        assert depois == antes, "nada foi gravado"

    @porTipo
    @porLigado
    @pytest.mark.parametrize("persona", ["formador", "controle"])
    @pytest.mark.parametrize(
        "so_o_fim", [True, False], ids=["corpo_inteiro_com_o_mesmo_inicio", "janela_inteira_movida"]
    )
    def test_o_erro_aponta_o_fim_so_quando_so_o_fim_mexeu(self, agenda, settings, tipo, estado, persona, so_o_fim):
        """A7: a janela só é histórica quando o FIM já passou. A edição que só mexeu no fim (mesmo mandando o corpo inteiro, com o
        início que já estava) leva o erro no campo do fim; quem moveu a janela inteira para o passado leva o erro no início.
        """
        alvo = tipo.tudo(agenda)["licenca"]
        LIGADOS[estado](settings)
        inicio_que_ja_estava = em(2026, 12, 15, 8) if tipo.nome == "bloqueio" else date(2026, 12, 15)
        inicio_novo = em(2026, 12, 1, 9) if tipo.nome == "bloqueio" else date(2026, 12, 1)
        fim_no_historico = em(2026, 12, 20, 18) if tipo.nome == "bloqueio" else date(2026, 12, 20)
        corpo = tipo.corpo(inicio_que_ja_estava if so_o_fim else inicio_novo, fim_no_historico)
        with hoje(*HOJE):
            resposta = cliente(agenda.personas[persona]).patch(_detalhe(tipo, alvo.pk), corpo, format="json")
        assert resposta.status_code == 400, resposta.data
        campo = tipo.campo_do_fim if so_o_fim else tipo.campo
        assert resposta.data["errors"] == {campo: ["O histórico está fechado."]}

    @porTipo
    @porLigado
    @pytest.mark.parametrize("persona", ["formador", "controle"])
    def test_mexer_so_no_inicio_de_uma_licenca_que_ainda_vale_nunca_e_recusado(
        self, agenda, settings, tipo, estado, persona
    ):
        """O início sozinho não põe a janela no histórico (ela só é histórica quando o FIM já passou): sem recusa e sem erro no início.
        (Para a FRENTE: para trás o piso de início recusa o que já começa no histórico, `test_virada_b_piso_do_inicio.py`.)
        """
        alvo = tipo.tudo(agenda)["licenca"]
        LIGADOS[estado](settings)
        novo_inicio = em(2026, 12, 20, 9) if tipo.nome == "bloqueio" else date(2026, 12, 20)
        with hoje(*HOJE):
            resposta = cliente(agenda.personas[persona]).patch(
                _detalhe(tipo, alvo.pk), {tipo.campo: novo_inicio.isoformat()}, format="json"
            )
        assert resposta.status_code == 200, resposta.data

    @porTipo
    @porLigado
    def test_criar_uma_licenca_que_comeca_no_historico_e_termina_no_corrente_e_permitido(
        self, agenda, settings, tipo, estado
    ):
        """A mesma regra da leitura: o que a pessoa criaria aparece para ela (senão a criação gravaria algo invisível)."""
        LIGADOS[estado](settings)
        inicio, fim = tipo.janelas["licenca"]
        with hoje(*HOJE):
            api = cliente(agenda.personas["formador"])
            criada = api.post(tipo.url, tipo.corpo(inicio, fim), format="json")
            assert criada.status_code == 201, criada.data
            assert criada.data["id"] in ids(api.get(tipo.url))

    @porTipo
    @porLigado
    def test_criar_janela_que_acaba_no_historico_e_recusado(self, agenda, settings, tipo, estado):
        LIGADOS[estado](settings)
        inicio, fim = tipo.janelas["acaba_antes_da_virada"]
        with hoje(*HOJE):
            resposta = cliente(agenda.personas["formador"]).post(tipo.url, tipo.corpo(inicio, fim), format="json")
        assert resposta.status_code == 400, resposta.data
        assert resposta.data["code"] == "historico_so_o_dat_grava"
        assert not tipo.modelo.objects.exists()

    @porTipo
    @pytest.mark.parametrize("metodo", ["patch", "delete"])
    def test_editar_ou_excluir_o_que_acabou_da_o_404_do_id_inexistente(self, agenda, settings, tipo, metodo):
        registros = tipo.tudo(agenda)
        api = cliente(agenda.personas["formador"])
        _chave_desligada(settings)
        corpo = tipo.so_o_fim(tipo.janelas["marco"][1]) if metodo == "patch" else None
        with hoje(*HOJE):
            fantasma = getattr(api, metodo)(_detalhe(tipo, inexistente(tipo.modelo)), corpo, format="json")
            for nome in HISTORICO:
                resposta = getattr(api, metodo)(_detalhe(tipo, registros[nome].pk), corpo, format="json")
                _igual_ao_inexistente(resposta, fantasma)
                assert tipo.modelo.objects.filter(pk=registros[nome].pk).exists()

    @porTipo
    @pytest.mark.parametrize("metodo", ["patch", "delete"])
    def test_a_corrida_a_licenca_lida_continua_gravavel_e_a_que_acabou_da_404(self, agenda, settings, tipo, metodo):
        """Sobre a linha lida (`exigir_registro_gravavel`): a licença passa; a que acabou é o 404 do id inexistente."""
        registros = tipo.tudo(agenda)
        api = cliente(agenda.personas["formador"])
        _chave_desligada(settings)
        caminho = (
            "apps.core.views_availability.AvailabilityBlockViewSet.get_object"
            if tipo.nome == "bloqueio"
            else "apps.core.views_deslocamento.DeslocamentoViewSet.get_object"
        )
        novo_fim = tipo.janelas["marco"][1]
        with hoje(*HOJE):
            fantasma = api.get(_detalhe(tipo, inexistente(tipo.modelo)))
            respostas = {}
            for nome in ("licenca", "acabou_em_dezembro"):
                velho = tipo.modelo.objects.get(pk=registros[nome].pk)
                with mock.patch(caminho, return_value=velho):
                    respostas[nome] = (
                        api.patch(_detalhe(tipo, velho.pk), tipo.so_o_fim(novo_fim), format="json")
                        if metodo == "patch"
                        else api.delete(_detalhe(tipo, velho.pk))
                    )
        assert respostas["licenca"].status_code in (200, 204), respostas["licenca"].data
        _igual_ao_inexistente(respostas["acabou_em_dezembro"], fantasma)
        assert tipo.modelo.objects.filter(pk=registros["acabou_em_dezembro"].pk).exists()

    @porTipo
    @porDesligado
    def test_desligado_grava_no_historico_como_hoje(self, agenda, settings, tipo, estado):
        DESLIGADOS[estado](settings)
        inicio, fim = tipo.janelas["acabou_em_dezembro"]
        with hoje(*HOJE):
            resposta = cliente(agenda.personas["formador"]).post(tipo.url, tipo.corpo(inicio, fim), format="json")
        assert resposta.status_code == 201, resposta.data


class TestPredicadoDeEscrita:
    """`exigir_registro_gravavel` e `exigir_janela_gravavel` (a recusa do bloqueio e do deslocamento) e o que NÃO mudou."""

    def test_o_evento_continua_pela_data_de_inicio(self, agenda, settings):
        """Um EVENTO de 15/12/2026 a 31/03/2027 segue sendo histórico (e recusado): só bloqueio e deslocamento mudaram."""
        _chave_desligada(settings)
        controle = agenda.personas["controle"]
        inicio, fim = em(2026, 12, 15, 8), em(2027, 3, 31, 18)
        with hoje(*HOJE):
            assert va.historico_so_leitura(controle, inicio, fim) is True
            assert va.historico_so_leitura(controle, inicio, fim, vigente=True) is False
            with pytest.raises(Exception) as recusa:
                sh.exigir_data_gravavel(controle, inicio, fim)
            assert getattr(recusa.value, "code", None) == "historico_so_o_dat_grava"
            sh.exigir_data_gravavel(controle, em(2027, 3, 1), em(2027, 3, 2))  # o corrente passa

    def test_o_evento_de_15_12_a_31_03_nao_aparece_na_lista_de_solicitacoes(self, agenda, settings):
        evento = agenda.cenario.evento(
            agenda.cenario.autor, (em(2026, 12, 15, 8), em(2027, 3, 31, 18)), "aprovado", agenda.cenario.projeto_a
        )
        atual = agenda.cenario.evento(
            agenda.cenario.autor, (em(2027, 3, 10, 9), em(2027, 3, 10, 11)), "aprovado", agenda.cenario.projeto_a
        )
        _chave_desligada(settings)
        with hoje(*HOJE):
            vistos = ids(cliente(agenda.personas["gerente"]).get("/api/solicitacoes/"))
        assert atual.pk in vistos
        assert evento.pk not in vistos, "o evento segue pela data de INÍCIO"

    def test_recusa_o_que_acaba_no_historico_e_aceita_o_que_acaba_no_corrente(self, agenda, settings):
        _chave_desligada(settings)
        controle = agenda.personas["controle"]
        with hoje(*HOJE):
            with pytest.raises(Exception) as recusa:
                ah.exigir_janela_gravavel(controle, em(2026, 12, 10, 9), em(2026, 12, 31, 23, 59), campo="inicio")
            assert getattr(recusa.value, "code", None) == "historico_so_o_dat_grava"
            assert getattr(recusa.value, "message", None) == sh.MENSAGEM_HISTORICO_FECHADO
            ah.exigir_janela_gravavel(controle, em(2026, 12, 10, 9), em(2027, 1, 1, 0, 0), campo="inicio")
            ah.exigir_registro_gravavel(controle, em(2026, 12, 15, 8), em(2027, 3, 31, 18))
            with pytest.raises(Exception) as nao_acha:
                ah.exigir_registro_gravavel(controle, em(2026, 12, 10, 9), em(2026, 12, 10, 11))
            assert nao_acha.value.__class__.__name__ == "Http404"

    @pytest.mark.parametrize("estado", list(DESLIGADOS))
    def test_desligado_nada_e_recusado(self, agenda, settings, estado):
        DESLIGADOS[estado](settings)
        controle = agenda.personas["controle"]
        with hoje(*HOJE):
            ah.exigir_janela_gravavel(controle, em(2025, 1, 1), em(2025, 1, 2), campo="inicio")
            ah.exigir_registro_gravavel(controle, em(2025, 1, 1), em(2025, 1, 2))


# ---------------------------------------------------------------------------------------------------------------
# A máscara do choque: o bloqueio vigente NÃO é histórico
# ---------------------------------------------------------------------------------------------------------------


class TestMascaraDoChoque:
    @porLigado
    def test_a_licenca_nao_e_escondida_e_o_que_acabou_e(self, agenda, settings, estado):
        registros = TIPOS["bloqueio"].tudo(agenda)
        controle = agenda.personas["controle"]
        itens = [
            Conflict("T", "Bloqueio total", "x", ref_id=registros["licenca"].pk),
            Conflict("T", "Bloqueio total", "x", ref_id=registros["acabou_em_dezembro"].pk),
            Conflict("P", "Bloqueio parcial", "x", ref_id=registros["acaba_antes_da_virada"].pk),
            Conflict("P", "Bloqueio parcial", "x", ref_id=registros["acaba_na_virada"].pk),
        ]
        LIGADOS[estado](settings)
        with hoje(*HOJE):
            escondidos = sh.ids_de_historico(controle, itens)
            mascarados = sh.ocultar_historico(controle, itens)
        assert escondidos == {
            ("bloqueio", registros["acabou_em_dezembro"].pk),
            ("bloqueio", registros["acaba_antes_da_virada"].pk),
        }
        assert [i.ref_id for i in mascarados] == [registros["licenca"].pk, None, None, registros["acaba_na_virada"].pk]

    @porLigado
    @pytest.mark.parametrize("rota", ["check", "check-many"])
    def test_o_check_cita_a_licenca_como_cita_o_bloqueio_corrente(self, agenda, settings, estado, rota):
        """Uma janela de fevereiro (do corrente) bate na licença, que o Controle vê na lista: o choque a cita inteira."""
        registros = TIPOS["bloqueio"].tudo(agenda)
        licenca = registros["licenca"]
        api = cliente(agenda.personas["controle"])
        inicio, fim = em(2027, 2, 20, 9), em(2027, 2, 20, 11)
        LIGADOS[estado](settings)
        with hoje(*HOJE):
            if rota == "check":
                resposta = api.get(
                    "/api/availability/check/",
                    {"usuario_id": agenda.formador.pk, "inicio": inicio.isoformat(), "fim": fim.isoformat()},
                )
                conflitos = resposta.data["conflicts"]
            else:
                resposta = api.post(
                    "/api/availability/check-many/",
                    {"usuarios_ids": [agenda.formador.pk], "inicio": inicio.isoformat(), "fim": fim.isoformat()},
                    format="json",
                )
                conflitos = resposta.data["results"][0]["conflicts"]
        assert resposta.status_code == 200, resposta.data
        assert [c["code"] for c in conflitos] == ["T"]
        assert conflitos[0]["ref_id"] == licenca.pk
        assert conflitos[0]["detail"].startswith("Conflita com bloqueio total")

    @porDesligado
    def test_desligado_a_resposta_e_a_de_hoje(self, agenda, settings, estado):
        registros = TIPOS["bloqueio"].tudo(agenda)
        api = cliente(agenda.personas["controle"])
        DESLIGADOS[estado](settings)
        with hoje(*HOJE):
            resposta = api.get(
                "/api/availability/check/",
                {
                    "usuario_id": agenda.formador.pk,
                    "inicio": em(2026, 12, 10, 9, 30).isoformat(),
                    "fim": em(2026, 12, 10, 10).isoformat(),
                },
            )
        assert resposta.status_code == 200, resposta.data
        assert {c["ref_id"] for c in resposta.data["conflicts"]} >= {registros["acabou_em_dezembro"].pk}
