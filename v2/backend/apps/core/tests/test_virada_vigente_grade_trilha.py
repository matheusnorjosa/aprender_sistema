"""
Virada de ano, ajustes A (R2, opção B de Matheus em 28/12/2026; R3 e R6 do #2501): a Grade, a trilha de auditoria e os
predicados do bloqueio e do deslocamento que ainda valem.

- GRADE: o bloqueio e o deslocamento que ainda valem marcam o mês aberto (fevereiro e março, janeiro) como qualquer
  corrente. O mês de histórico que TEM um registro assim (dezembro, com a licença de 15/12 a 31/03) abre com o que ainda
  vale; o que a pessoa não vê não marca. O mês de histórico sem nada que ainda valha segue fechado (grade vazia e o aviso).
  `build_monthly_grid` exige o parâmetro `para` (R6): a máquina escreve `para=None`.
- TRILHA: a linha de bloqueio e a de deslocamento seguem a mesma regra do `Q` (a janela é de histórico só se terminou antes
  do primeiro ano visível), em todas as formas legíveis do retrato, e a de antes conta como a de depois.
- PREDICADOS: o novo `Q`, o predicado em Python e a conta de texto da trilha são a mesma regra; o novo `Q` é um
  superconjunto do antigo (nada que era visível some), e desligado não filtra nem lê o `Config`.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportOptionalMemberAccess=false, reportArgumentType=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false

from __future__ import annotations

from collections.abc import Callable
from datetime import date, datetime, timedelta
from typing import Any
from unittest import mock

from django.core.cache import cache

import pytest

from apps.core.models import AuditLog, AvailabilityBlock, Deslocamento, Participation
from apps.core.services import visibilidade_ano as va
from apps.core.services.monthly_grid_service import build_monthly_grid
from apps.core.tests.factories import SolicitacaoFactory
from apps.core.tests.virada_agenda_apoio import URL_GRADE, Agenda
from apps.core.tests.virada_apoio import FORTALEZA, UTC, em, gravar_config, hoje
from apps.core.tests.virada_eventos_apoio import (
    HOJE,
    cliente,
    desligar,
    ids,
    ligar,
    ligar_com_o_historico_fechado,
)

pytestmark = pytest.mark.django_db

AVISO = "Mês do histórico"
URL_TRILHA = "/api/audit-logs/"
BLOCO, DESLOC = "AvailabilityBlock", "Deslocamento"


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


def _ativo_falso(settings: Any) -> None:
    settings.VIRADA_DE_ANO_ATIVA = True
    gravar_config(ativo=False)


LIGADOS = {"chave_ligada": ligar, "chave_desligada": ligar_com_o_historico_fechado}
DESLIGADOS = {"variavel_desligada": desligar, "ativo_falso": _ativo_falso}
porLigado = pytest.mark.parametrize("estado", list(LIGADOS))
porDesligado = pytest.mark.parametrize("estado", list(DESLIGADOS))
porEscopo = pytest.mark.parametrize("com_gerencia", [False, True], ids=["wide", "gerencia"])
porTipo = pytest.mark.parametrize("tipo", ["bloqueio", "deslocamento"])


# ---------------------------------------------------------------------------------------------------------------
# Grade
# ---------------------------------------------------------------------------------------------------------------


class Grade:
    """O formador da gerência A com um evento corrente de março (para entrar na lista da grade sem gerência) e a licença
    (bloqueio ou deslocamento) de 15/12/2026 a 31/03/2027. O que já acabou em dezembro é o contraste."""

    def __init__(self, tipo: str) -> None:
        self.tipo = tipo
        self.agenda = Agenda()
        self.formador = self.agenda.formador
        self.g_a = self.agenda.cenario.g_a
        cenario = self.agenda.cenario
        evento = SolicitacaoFactory(
            usuario=cenario.autor,
            projeto=cenario.projeto_super,
            municipio=cenario.municipio,
            tipo_evento=cenario.tipo,
            inicio=em(2027, 3, 10, 9),
            fim=em(2027, 3, 10, 11),
            status="aprovado",
        )
        Participation.objects.create(solicitacao=evento, usuario=self.formador, role="FORMADOR")
        self.licenca = self.registrar(em(2026, 12, 15, 8), em(2027, 3, 31, 18))
        self.acabou = self.registrar(em(2026, 12, 10, 9), em(2026, 12, 12, 18))

    def registrar(self, inicio: datetime, fim: datetime) -> Any:
        if self.tipo == "bloqueio":
            return AvailabilityBlock.objects.create(
                usuario=self.formador, created_by=self.formador, inicio=inicio, fim=fim, tipo="T", status="aprovado"
            )
        return Deslocamento.objects.create(
            usuario=self.formador,
            origem="Origem",
            destino="Destino",
            start_date=inicio.date(),
            end_date=fim.date(),
        )

    @property
    def codigo(self) -> str:
        return "T" if self.tipo == "bloqueio" else "D"

    def pedir(self, persona: str, ano: int, mes: int, *, gerencia: bool = False) -> Any:
        parametros: dict[str, Any] = {"year": ano, "month": mes, "role": "FORMADOR"}
        if gerencia:
            parametros["gerencia_id"] = self.g_a.pk
        return cliente(self.agenda.personas[persona]).get(URL_GRADE, parametros)

    def dias_marcados(self, resposta: Any) -> dict[int, str]:
        corpo = resposta.data
        if not corpo["people"]:
            return {}
        (linha,) = [i for i, p in enumerate(corpo["people"]) if p["id"] == self.formador.pk]
        return {dia + 1: codigo for dia, codigo in enumerate(corpo["cells"][linha]) if codigo}

    def itens(self, resposta: Any) -> set[tuple[str, int]]:
        return {(i["tipo_item"], i["id"]) for lista in resposta.data["details_index"].values() for i in lista}


def _marcas(grade: Grade, de: int, ate: int) -> dict[int, str]:
    return {dia: grade.codigo for dia in range(de, ate + 1)}


class TestGradeComALicenca:
    @porTipo
    @porLigado
    @porEscopo
    @pytest.mark.parametrize(("mes", "dias"), [(1, 31), (2, 28), (3, 31)])
    def test_o_mes_aberto_marca_a_licenca_inteira_para_o_controle(
        self, settings, tipo, estado, com_gerencia, mes, dias
    ):
        grade = Grade(tipo)
        LIGADOS[estado](settings)
        with hoje(*HOJE):
            resposta = grade.pedir("controle", 2027, mes, gerencia=com_gerencia)
        assert resposta.status_code == 200, resposta.data
        assert "aviso" not in resposta.data
        marcados = grade.dias_marcados(resposta)
        ate = 31 if mes == 3 else dias
        esperado = {d: grade.codigo for d in range(1, ate + 1)}
        if mes == 3:
            esperado[10] = {"bloqueio": "X", "deslocamento": "D1"}[tipo]  # o evento de 10/03 cai dentro da licença
        assert marcados == esperado
        assert (tipo, grade.licenca.pk) in grade.itens(resposta)

    @porTipo
    @porLigado
    @porEscopo
    def test_dezembro_de_historico_abre_com_o_que_ainda_vale_e_so_com_isso(self, settings, tipo, estado, com_gerencia):
        grade = Grade(tipo)
        LIGADOS[estado](settings)
        with hoje(*HOJE):
            resposta = grade.pedir("controle", 2026, 12, gerencia=com_gerencia)
        assert resposta.status_code == 200, resposta.data
        assert resposta.data["aviso"] == AVISO, "segue sendo um mês de histórico: o aviso fica"
        assert grade.dias_marcados(resposta) == _marcas(grade, 15, 31), "só a licença; o que acabou em 10 a 12/12 não"
        assert (tipo, grade.licenca.pk) in grade.itens(resposta)
        assert (tipo, grade.acabou.pk) not in grade.itens(resposta)

    @porTipo
    @porLigado
    @porEscopo
    def test_a_licenca_que_comeca_em_novembro_abre_novembro_com_o_aviso_e_so_com_ela(
        self, settings, tipo, estado, com_gerencia
    ):
        """Qualquer mês de histórico com marca que ainda vale abre (não só dezembro): a licença de 10/11 a 31/03 marca 10 a 30/11 para o
        Controle, com o aviso; o que acabou em dezembro não marca nada em novembro."""
        grade = Grade(tipo)
        grade.licenca.delete()
        longa = grade.registrar(em(2026, 11, 10, 8), em(2027, 3, 31, 18))
        LIGADOS[estado](settings)
        with hoje(*HOJE):
            resposta = grade.pedir("controle", 2026, 11, gerencia=com_gerencia)
        assert resposta.status_code == 200, resposta.data
        assert resposta.data["aviso"] == AVISO
        assert grade.dias_marcados(resposta) == _marcas(grade, 10, 30)
        assert (tipo, longa.pk) in grade.itens(resposta)
        assert (tipo, grade.acabou.pk) not in grade.itens(resposta)

    @porTipo
    @porLigado
    @porEscopo
    def test_o_mes_aberto_sem_nenhuma_marca_segue_com_as_pessoas_e_sem_aviso(
        self, settings, tipo, estado, com_gerencia
    ):
        """Abril de 2027 é aberto e a licença acabou em março: a grade não tem marca, mas é uma grade, não o aviso."""
        grade = Grade(tipo)
        LIGADOS[estado](settings)
        with hoje(*HOJE):
            resposta = grade.pedir("controle", 2027, 4, gerencia=com_gerencia)
        assert "aviso" not in resposta.data
        assert [p["id"] for p in resposta.data["people"]] == [grade.formador.pk]
        assert grade.dias_marcados(resposta) == {}

    @porTipo
    @porLigado
    @porEscopo
    def test_novembro_segue_fechado(self, settings, tipo, estado, com_gerencia):
        grade = Grade(tipo)
        LIGADOS[estado](settings)
        with hoje(*HOJE):
            resposta = grade.pedir("controle", 2026, 11, gerencia=com_gerencia)
        corpo = resposta.data
        assert corpo["aviso"] == AVISO
        assert corpo["people"] == [] and corpo["cells"] == [] and corpo["details_index"] == {}

    @porTipo
    @porEscopo
    def test_o_mes_de_historico_sem_nada_que_valha_segue_fechado(self, settings, tipo, com_gerencia):
        grade = Grade(tipo)
        grade.licenca.delete()  # só sobrou o que acabou em dezembro
        ligar_com_o_historico_fechado(settings)
        with hoje(*HOJE):
            resposta = grade.pedir("controle", 2026, 12, gerencia=com_gerencia)
        assert resposta.data["aviso"] == AVISO
        assert resposta.data["people"] == [] and resposta.data["details_index"] == {}

    @porTipo
    @porEscopo
    def test_a_gerente_e_igualmente_limitada(self, settings, tipo, com_gerencia):
        grade = Grade(tipo)
        ligar_com_o_historico_fechado(settings)
        with hoje(*HOJE):
            resposta = grade.pedir("gerente", 2026, 12, gerencia=True)
        assert grade.dias_marcados(resposta) == _marcas(grade, 15, 31)
        assert (tipo, grade.acabou.pk) not in grade.itens(resposta)

    @porTipo
    @porEscopo
    @pytest.mark.parametrize("persona", ["dat", "superusuario"])
    def test_o_dat_e_o_superusuario_abrem_dezembro_inteiro_com_a_chave_ligada(
        self, settings, tipo, com_gerencia, persona
    ):
        grade = Grade(tipo)
        ligar(settings)
        with hoje(*HOJE):
            resposta = grade.pedir(persona, 2026, 12, gerencia=com_gerencia)
        assert "aviso" not in resposta.data
        assert set(grade.dias_marcados(resposta)) == set(range(10, 13)) | set(range(15, 32))
        assert {(tipo, grade.licenca.pk), (tipo, grade.acabou.pk)} <= grade.itens(resposta)

    @porTipo
    @porEscopo
    @pytest.mark.parametrize("persona", ["dat", "superusuario"])
    def test_com_a_chave_desligada_o_dat_recebe_o_que_o_controle_recebe(self, settings, tipo, com_gerencia, persona):
        grade = Grade(tipo)
        ligar_com_o_historico_fechado(settings)
        with hoje(*HOJE):
            do_dat = grade.pedir(persona, 2026, 12, gerencia=com_gerencia)
            do_controle = grade.pedir("controle", 2026, 12, gerencia=com_gerencia)
        assert do_dat.data == do_controle.data

    @porTipo
    @porDesligado
    @porEscopo
    def test_desligado_o_controle_abre_novembro_e_dezembro_como_hoje(self, settings, tipo, estado, com_gerencia):
        grade = Grade(tipo)
        DESLIGADOS[estado](settings)
        with hoje(*HOJE):
            dezembro = grade.pedir("controle", 2026, 12, gerencia=com_gerencia)
            novembro = grade.pedir("controle", 2026, 11, gerencia=com_gerencia)
        assert "aviso" not in dezembro.data and "aviso" not in novembro.data
        assert set(grade.dias_marcados(dezembro)) == set(range(10, 13)) | set(range(15, 32))

    @porTipo
    def test_o_cache_nao_mistura_o_controle_e_o_dat_no_mes_de_historico(self, settings, tipo):
        grade = Grade(tipo)
        ligar(settings)
        with hoje(*HOJE):
            do_controle = grade.pedir("controle", 2026, 12, gerencia=True)
            do_dat = grade.pedir("dat", 2026, 12, gerencia=True)
            de_novo = grade.pedir("controle", 2026, 12, gerencia=True)
        assert set(grade.dias_marcados(do_controle)) == set(range(15, 32))
        assert set(grade.dias_marcados(do_dat)) == set(range(10, 13)) | set(range(15, 32))
        assert de_novo.data == do_controle.data


class TestParametroPara:
    """R6: `build_monthly_grid(para=None)` abria sem filtro. Agora `para` é obrigatório; a máquina escreve `para=None`."""

    def test_sem_para_e_erro_de_chamada(self):
        with pytest.raises(TypeError, match="para"):
            build_monthly_grid(year=2027, month=1, role="FORMADOR")  # type: ignore[call-arg]

    def test_a_maquina_escreve_para_none_e_nada_e_filtrado(self, settings):
        grade = Grade("bloqueio")
        ligar_com_o_historico_fechado(settings)
        with hoje(*HOJE):
            da_maquina = build_monthly_grid(year=2026, month=12, role="FORMADOR", gerencia_id=grade.g_a.pk, para=None)
            do_controle = build_monthly_grid(
                year=2026, month=12, role="FORMADOR", gerencia_id=grade.g_a.pk, para=grade.agenda.personas["controle"]
            )
        itens = {(i["tipo_item"], i["id"]) for lista in da_maquina["details_index"].values() for i in lista}
        assert ("bloqueio", grade.acabou.pk) in itens, "a máquina vê tudo"
        itens = {(i["tipo_item"], i["id"]) for lista in do_controle["details_index"].values() for i in lista}
        assert ("bloqueio", grade.acabou.pk) not in itens and ("bloqueio", grade.licenca.pk) in itens

    def test_o_bench_passa_para_explicitamente_e_roda(self, settings):
        import inspect
        from io import StringIO

        from django.core.management import call_command

        from apps.core.management.commands import bench_monthly_grid

        assert "para=None" in inspect.getsource(bench_monthly_grid)
        grade = Grade("bloqueio")
        ligar_com_o_historico_fechado(settings)
        saida = StringIO()
        with hoje(*HOJE):
            call_command(
                "bench_monthly_grid",
                year=2027,
                month=1,
                role="FORMADOR",
                gerencia_id=grade.g_a.pk,
                iterations=1,
                warmup=0,
                stdout=saida,
            )
        assert "benchmark" in saida.getvalue()


# ---------------------------------------------------------------------------------------------------------------
# Trilha de auditoria
# ---------------------------------------------------------------------------------------------------------------

INSTANTES = [
    em(2025, 12, 31, 23, 59),
    em(2026, 12, 30, 12),
    em(2026, 12, 31, 0, 0),
    em(2026, 12, 31, 22),
    em(2026, 12, 31, 23, 59),
    datetime(2026, 12, 31, 23, 59, 59, tzinfo=FORTALEZA),
    em(2027, 1, 1, 0, 0),
    datetime(2027, 1, 1, 0, 0, 1, tzinfo=FORTALEZA),
    em(2027, 1, 1, 2, 59),
    em(2027, 1, 1, 3, 0),
    em(2027, 1, 31, 23, 59),
    em(2027, 2, 1, 0, 0),
    em(2027, 3, 10, 9),
]
FINS = (timedelta(hours=1), None, "2027-03-31")  # `None`: 02/01/2027, para a cláusula de antes
FORMAS: dict[str, Callable[[datetime], Any]] = {
    "fortaleza": lambda d: d.astimezone(FORTALEZA).isoformat(),
    "utc": lambda d: d.astimezone(UTC).isoformat(),
    "utc_com_z": lambda d: d.astimezone(UTC).isoformat().replace("+00:00", "Z"),
}


def _fim(inicio: datetime, fim: Any) -> datetime:
    if isinstance(fim, timedelta):
        return inicio + fim
    if fim is None:
        return em(2027, 1, 2, 10)
    return em(2027, 3, 31, 18)


def _vistas(agenda: Agenda, persona: str = "controle") -> set[int]:
    return ids(cliente(agenda.personas[persona]).get(URL_TRILHA, {"page_size": 500}))


class TestTrilhaDoBloqueio:
    @pytest.mark.parametrize("forma", list(FORMAS))
    @porLigado
    def test_o_texto_do_retrato_vale_o_mesmo_que_o_predicado_em_python(self, settings, forma, estado):
        agenda = Agenda()
        LIGADOS[estado](settings)
        esperado: dict[int, bool] = {}
        with hoje(*HOJE):
            for inicio in INSTANTES:
                for fim_ in FINS:
                    fim = _fim(inicio, fim_)
                    if fim <= inicio:
                        continue
                    linha = AuditLog.objects.create(
                        action=AuditLog.Action.DELEGATE_BLOCK_CREATE,
                        model_name=BLOCO,
                        details={"inicio": FORMAS[forma](inicio), "fim": FORMAS[forma](fim)},
                    )
                    esperado[linha.id] = not va.historico_so_leitura(
                        agenda.personas["controle"], inicio, fim, vigente=True
                    )
            vistas = _vistas(agenda)
        erradas = {pk: ok for pk, ok in esperado.items() if (pk in vistas) is not ok}
        assert not erradas, f"{forma}: {len(erradas)} de {len(esperado)} linhas divergem do predicado"
        assert any(esperado.values()) and not all(esperado.values())

    @porLigado
    def test_a_linha_da_licenca_fica_e_a_do_que_acabou_some(self, settings, estado):
        agenda = Agenda()
        licenca = AuditLog.objects.create(
            action="DELEGATE_BLOCK_CREATE",
            model_name=BLOCO,
            details={
                "inicio": FORMAS["fortaleza"](em(2026, 12, 15, 8)),
                "fim": FORMAS["fortaleza"](em(2027, 3, 31, 18)),
            },
        )
        acabou = AuditLog.objects.create(
            action="DELEGATE_BLOCK_CREATE",
            model_name=BLOCO,
            details={
                "inicio": FORMAS["fortaleza"](em(2026, 12, 10, 9)),
                "fim": FORMAS["fortaleza"](em(2026, 12, 12, 9)),
            },
        )
        LIGADOS[estado](settings)
        with hoje(*HOJE):
            vistas = _vistas(agenda)
            do_dat = _vistas(agenda, "dat")
        assert licenca.id in vistas and acabou.id not in vistas
        assert (acabou.id in do_dat) is (estado == "chave_ligada")

    def test_a_janela_de_antes_tambem_conta(self, settings):
        agenda = Agenda()
        licenca = (FORMAS["fortaleza"](em(2026, 12, 15, 8)), FORMAS["fortaleza"](em(2027, 3, 31, 18)))
        encurtada = (FORMAS["fortaleza"](em(2026, 12, 15, 8)), FORMAS["fortaleza"](em(2027, 2, 20, 18)))
        acabou = (FORMAS["fortaleza"](em(2026, 12, 10, 9)), FORMAS["fortaleza"](em(2026, 12, 12, 9)))

        def linha(depois: tuple[str, str], antes: tuple[str, str]) -> int:
            return AuditLog.objects.create(
                action="DELEGATE_BLOCK_UPDATE",
                model_name=BLOCO,
                details={"inicio": depois[0], "fim": depois[1], "antes": {"inicio": antes[0], "fim": antes[1]}},
            ).id

        encurtou_a_licenca = linha(encurtada, licenca)
        levou_a_licenca_para_o_historico = linha(acabou, licenca)
        trouxe_do_historico_para_a_licenca = linha(licenca, acabou)
        ligar_com_o_historico_fechado(settings)
        with hoje(*HOJE):
            vistas = _vistas(agenda)
        assert encurtou_a_licenca in vistas
        assert levou_a_licenca_para_o_historico not in vistas
        assert trouxe_do_historico_para_a_licenca not in vistas

    def test_inicio_ilegivel_com_o_fim_corrente_abre_e_fim_ilegivel_com_inicio_corrente_tambem(self, settings):
        """Consequência declarada da regra (o que importa é o fim): o início torto não fecha a linha cujo fim é do corrente.
        E o contrário, como já era: o fim torto não fecha a linha cujo início é do corrente."""
        agenda = Agenda()
        corrente = FORMAS["fortaleza"](em(2027, 3, 10, 9))
        torto_com_fim_corrente = AuditLog.objects.create(
            action="DELEGATE_BLOCK_CREATE", model_name=BLOCO, details={"inicio": "lixo", "fim": corrente}
        )
        torto_com_inicio_corrente = AuditLog.objects.create(
            action="DELEGATE_BLOCK_CREATE", model_name=BLOCO, details={"inicio": corrente, "fim": "lixo"}
        )
        dois_tortos = AuditLog.objects.create(
            action="DELEGATE_BLOCK_CREATE", model_name=BLOCO, details={"inicio": "lixo", "fim": "lixo"}
        )
        sem_nada = AuditLog.objects.create(action="DELEGATE_BLOCK_CREATE", model_name=BLOCO, details={})
        ligar_com_o_historico_fechado(settings)
        with hoje(*HOJE):
            vistas = _vistas(agenda)
        assert torto_com_fim_corrente.id in vistas and torto_com_inicio_corrente.id in vistas
        assert dois_tortos.id not in vistas and sem_nada.id not in vistas

    @porDesligado
    def test_desligado_a_trilha_e_inteira(self, settings, estado):
        agenda = Agenda()
        linha = AuditLog.objects.create(
            action="DELEGATE_BLOCK_CREATE",
            model_name=BLOCO,
            details={"inicio": FORMAS["fortaleza"](em(2025, 1, 1, 9)), "fim": FORMAS["fortaleza"](em(2025, 1, 1, 10))},
        )
        DESLIGADOS[estado](settings)
        with hoje(*HOJE):
            assert linha.id in _vistas(agenda)


class TestTrilhaDoDeslocamento:
    @porLigado
    def test_a_data_do_retrato_vale_o_mesmo_que_o_predicado_em_python(self, settings, estado):
        agenda = Agenda()
        LIGADOS[estado](settings)
        esperado: dict[int, bool] = {}
        with hoje(*HOJE):
            for instante in INSTANTES:
                for fim_ in FINS:
                    inicio = instante.date()
                    fim = _fim(instante, fim_).date()
                    if fim < inicio:
                        continue
                    linha = AuditLog.objects.create(
                        action="CREATE_DESLOCAMENTO",
                        model_name=DESLOC,
                        details={"start_date": inicio.isoformat(), "end_date": fim.isoformat()},
                    )
                    esperado[linha.id] = not va.historico_so_leitura(
                        agenda.personas["controle"], inicio, fim, vigente=True
                    )
            vistas = _vistas(agenda)
        erradas = {pk: ok for pk, ok in esperado.items() if (pk in vistas) is not ok}
        assert not erradas, f"{len(erradas)} de {len(esperado)} linhas divergem do predicado"
        assert any(esperado.values()) and not all(esperado.values())

    def test_a_licenca_fica_o_que_acabou_some_e_o_prev_values_conta(self, settings):
        agenda = Agenda()
        licenca = {"start_date": "2026-12-15", "end_date": "2027-03-31"}
        encurtada = {"start_date": "2026-12-15", "end_date": "2027-02-20"}
        acabou = {"start_date": "2026-12-10", "end_date": "2026-12-12"}
        da_licenca = AuditLog.objects.create(action="CREATE_DESLOCAMENTO", model_name=DESLOC, details=licenca)
        do_que_acabou = AuditLog.objects.create(action="CREATE_DESLOCAMENTO", model_name=DESLOC, details=acabou)
        encurtou = AuditLog.objects.create(
            action="UPDATE_DESLOCAMENTO", model_name=DESLOC, details={**encurtada, "prev_values": licenca}
        )
        levou_para_o_historico = AuditLog.objects.create(
            action="UPDATE_DESLOCAMENTO", model_name=DESLOC, details={**acabou, "prev_values": licenca}
        )
        ligar_com_o_historico_fechado(settings)
        with hoje(*HOJE):
            vistas = _vistas(agenda)
        assert {da_licenca.id, encurtou.id} <= vistas
        assert not ({do_que_acabou.id, levou_para_o_historico.id} & vistas)


# ---------------------------------------------------------------------------------------------------------------
# Predicados: o Q, o Python e o desligado
# ---------------------------------------------------------------------------------------------------------------

# (início, fim) em Fortaleza: o conjunto que prova o superconjunto e a paridade
PARES = [
    (em(2025, 6, 10, 9), em(2025, 6, 10, 11)),
    (em(2025, 12, 31, 23, 59), em(2026, 1, 1, 0, 0)),
    (em(2026, 11, 10, 9), em(2026, 11, 10, 11)),
    (em(2026, 12, 15, 8), em(2027, 3, 31, 18)),
    (em(2026, 12, 10, 9), em(2026, 12, 31, 23, 59)),
    (em(2026, 12, 10, 9), datetime(2026, 12, 31, 23, 59, 59, tzinfo=FORTALEZA)),
    (em(2026, 12, 10, 9), em(2027, 1, 1, 0, 0)),
    (em(2026, 12, 10, 9), em(2027, 1, 1, 0, 1)),
    (em(2026, 12, 30, 8), em(2026, 12, 31, 23, 30)),
    (em(2026, 12, 31, 0, 0), em(2026, 12, 31, 23, 59)),
    (em(2026, 12, 31, 22), em(2027, 1, 1, 2)),
    (em(2026, 12, 31, 23, 59), em(2027, 1, 1, 0, 0)),
    (em(2027, 1, 1, 0, 0), em(2027, 1, 1, 0, 30)),
    (em(2027, 3, 10, 9), em(2027, 3, 10, 11)),
]
# (hoje, corte, ano fixado): o padrão de fevereiro, a carência, o corte configurado e o ano fixado
ESTADOS_DE_DATA = {
    "fevereiro": ((2027, 2, 15, 12, 0), None, None),
    "carencia": ((2027, 1, 20, 12, 0), None, None),
    "dia_do_corte": ((2027, 2, 1, 0, 0), None, None),
    "corte_configurado": ((2027, 1, 6, 0, 0), "2027-01-06", None),
    "ano_fixado_2026": ((2027, 2, 15, 12, 0), None, 2026),
    "ano_fixado_2028": ((2027, 2, 15, 12, 0), None, 2028),
}
porData = pytest.mark.parametrize("data", list(ESTADOS_DE_DATA))


def _criar_bloqueios(agenda: Agenda) -> list[tuple[AvailabilityBlock, datetime, datetime]]:
    return [
        (
            AvailabilityBlock.objects.create(
                usuario=agenda.formador, inicio=inicio, fim=fim, tipo="T", status="aprovado"
            ),
            inicio,
            fim,
        )
        for inicio, fim in PARES
    ]


def _criar_deslocamentos(agenda: Agenda) -> list[tuple[Deslocamento, date, date]]:
    out = []
    for inicio, fim in PARES:
        out.append(
            (
                Deslocamento.objects.create(
                    usuario=agenda.formador,
                    origem="Origem",
                    destino="Destino",
                    start_date=inicio.date(),
                    end_date=fim.date(),
                ),
                inicio.date(),
                fim.date(),
            )
        )
    return out


class TestPredicados:
    @porData
    def test_o_q_do_bloqueio_e_o_predicado_em_python_dizem_o_mesmo(self, settings, data):
        quando, corte, fixado = ESTADOS_DE_DATA[data]
        agenda = Agenda()
        controle = agenda.personas["controle"]
        linhas = _criar_bloqueios(agenda)
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, corte=corte, ano_fixado=fixado, historico_liberada=False)
        with hoje(*quando):
            visiveis = set(
                AvailabilityBlock.objects.filter(
                    va.q_visivel_vigente(controle, "inicio", "fim", com_hora=True)
                ).values_list("pk", flat=True)
            )
            for bloqueio, inicio, fim in linhas:
                assert (bloqueio.pk in visiveis) is (
                    not va.historico_so_leitura(controle, inicio, fim, vigente=True)
                ), (
                    data,
                    inicio,
                    fim,
                )

    @porData
    def test_o_q_do_deslocamento_e_o_predicado_em_python_dizem_o_mesmo(self, settings, data):
        quando, corte, fixado = ESTADOS_DE_DATA[data]
        agenda = Agenda()
        controle = agenda.personas["controle"]
        linhas = _criar_deslocamentos(agenda)
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, corte=corte, ano_fixado=fixado, historico_liberada=False)
        with hoje(*quando):
            visiveis = set(
                Deslocamento.objects.filter(
                    va.q_visivel_vigente(controle, "start_date", "end_date", com_hora=False)
                ).values_list("pk", flat=True)
            )
            for desloc, inicio, fim in linhas:
                assert (desloc.pk in visiveis) is (not va.historico_so_leitura(controle, inicio, fim, vigente=True)), (
                    data,
                    inicio,
                    fim,
                )

    @porData
    def test_o_novo_q_e_um_superconjunto_do_antigo_nada_que_era_visivel_some(self, settings, data):
        quando, corte, fixado = ESTADOS_DE_DATA[data]
        agenda = Agenda()
        controle = agenda.personas["controle"]
        _criar_bloqueios(agenda)
        _criar_deslocamentos(agenda)
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, corte=corte, ano_fixado=fixado, historico_liberada=False)
        with hoje(*quando):
            antigo_b = set(
                AvailabilityBlock.objects.filter(va.q_visivel_datado(controle, "inicio", "fim")).values_list(
                    "pk", flat=True
                )
            )
            novo_b = set(
                AvailabilityBlock.objects.filter(
                    va.q_visivel_vigente(controle, "inicio", "fim", com_hora=True)
                ).values_list("pk", flat=True)
            )
            antigo_d = set(
                Deslocamento.objects.filter(va.q_visivel_data(controle, "start_date", "end_date")).values_list(
                    "pk", flat=True
                )
            )
            novo_d = set(
                Deslocamento.objects.filter(
                    va.q_visivel_vigente(controle, "start_date", "end_date", com_hora=False)
                ).values_list("pk", flat=True)
            )
        assert antigo_b <= novo_b and antigo_d <= novo_d
        if data == "fevereiro":
            assert novo_b > antigo_b and novo_d > antigo_d, "a licença e o que acaba em 01/01 entram"

    @pytest.mark.parametrize("fuso", ["UTC", "Pacific/Auckland", "America/Fortaleza"])
    def test_o_q_do_bloqueio_nao_depende_do_fuso_ativo(self, settings, fuso):
        """O corte é a meia-noite de FORTALEZA, como no `q_visivel_datado`: um fuso ativo diferente (outra requisição, outro
        `timezone.activate`) não o desloca. (Trocar `_ponto` por uma data pura é um mutante EQUIVALENTE com `TIME_ZONE` de
        Fortaleza: o Django lê a data pura no fuso padrão, não no ativo; o SQL é o mesmo. O teste guarda a propriedade.)
        """
        from django.utils import timezone as dj_timezone

        agenda = Agenda()
        controle = agenda.personas["controle"]
        linhas = _criar_bloqueios(agenda)
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, historico_liberada=False)
        with hoje(*HOJE), dj_timezone.override(fuso):
            visiveis = set(
                AvailabilityBlock.objects.filter(
                    va.q_visivel_vigente(controle, "inicio", "fim", com_hora=True)
                ).values_list("pk", flat=True)
            )
            for bloqueio, inicio, fim in linhas:
                assert (bloqueio.pk in visiveis) is (
                    not va.historico_so_leitura(controle, inicio, fim, vigente=True)
                ), (
                    fuso,
                    inicio,
                    fim,
                )

    def test_o_deslocamento_de_fim_anterior_ao_inicio_segue_o_inicio(self, settings):
        """Linha torta que a API recusa mas um importador pode gravar (`end_date < start_date`): vale o início (como antes)."""
        agenda = Agenda()
        controle = agenda.personas["controle"]
        torta = Deslocamento.objects.create(
            usuario=agenda.formador,
            origem="Origem",
            destino="Destino",
            start_date=date(2027, 3, 1),
            end_date=date(2026, 12, 1),
        )
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, historico_liberada=False)
        with hoje(*HOJE):
            q = va.q_visivel_vigente(controle, "start_date", "end_date", com_hora=False)
            assert Deslocamento.objects.filter(q, pk=torta.pk).exists()
            assert va.historico_so_leitura(controle, date(2027, 3, 1), date(2026, 12, 1), vigente=True) is False

    def test_sem_o_fim_vale_o_inicio(self, settings):
        controle = Agenda().personas["controle"]
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, historico_liberada=False)
        with hoje(*HOJE):
            assert va.historico_so_leitura(controle, em(2026, 12, 15, 8), None, vigente=True) is True
            assert va.historico_so_leitura(controle, em(2027, 3, 1), None, vigente=True) is False

    def test_com_com_hora_obrigatorio(self):
        with pytest.raises(TypeError, match="com_hora"):
            va.q_visivel_vigente(None, "inicio", "fim")  # type: ignore[call-arg]

    @porDesligado
    def test_desligado_o_q_nao_filtra_e_o_sql_e_o_de_antes(self, settings, estado):
        agenda = Agenda()
        controle = agenda.personas["controle"]
        DESLIGADOS[estado](settings)
        with hoje(*HOJE):
            novo = AvailabilityBlock.objects.filter(va.q_visivel_vigente(controle, "inicio", "fim", com_hora=True))
            antigo = AvailabilityBlock.objects.filter(va.q_visivel_datado(controle, "inicio", "fim"))
            assert str(novo.query) == str(antigo.query) == str(AvailabilityBlock.objects.all().query)
            assert va.historico_so_leitura(controle, em(2025, 1, 1), em(2025, 1, 2), vigente=True) is False

    @pytest.mark.parametrize("persona", ["controle", "dat"])
    def test_com_o_mestre_desligado_nenhuma_rota_do_pr_le_o_config_da_virada(self, settings, persona):
        """Produção hoje liga a variável mestra e não tem linha; o estado desligado de verdade não pode custar leitura de
        `Config` nas rotas que este PR toca (a lista, o check, o check-many, a Grade e a trilha)."""
        grade = Grade("bloqueio")
        grade.registrar(em(2026, 12, 20, 9), em(2027, 1, 10, 9))
        api = cliente(grade.agenda.personas[persona])
        desligar(settings)
        formador = grade.formador.pk
        janela = {"inicio": em(2026, 12, 10, 9).isoformat(), "fim": em(2026, 12, 10, 11).isoformat()}
        with hoje(*HOJE), mock.patch.object(va, "get_cfg", side_effect=AssertionError("o Config não pode ser lido")):
            respostas = [
                api.get("/api/availability-blocks/"),
                api.get("/api/deslocamentos/"),
                api.get("/api/availability/check/", {"usuario_id": formador, **janela}),
                api.post("/api/availability/check-many/", {"usuarios_ids": [formador], **janela}, format="json"),
                api.get(URL_GRADE, {"year": 2026, "month": 11, "role": "FORMADOR", "gerencia_id": grade.g_a.pk}),
                api.get(URL_GRADE, {"year": 2026, "month": 12, "role": "FORMADOR", "gerencia_id": grade.g_a.pk}),
                api.get(URL_TRILHA),
            ]
        assert [r.status_code for r in respostas] == [200] * 7, [r.status_code for r in respostas]
        grades: list[dict[str, Any]] = [respostas[4].json(), respostas[5].json()]
        assert all("aviso" not in grade_do_mes for grade_do_mes in grades), "desligado, o mês de histórico abre"

    def test_com_o_mestre_desligado_o_config_nao_e_lido(self, settings):
        agenda = Agenda()
        controle = agenda.personas["controle"]
        desligar(settings)
        with mock.patch.object(va, "get_cfg", side_effect=AssertionError("o Config não pode ser lido")):
            va.q_visivel_vigente(controle, "inicio", "fim", com_hora=True)
            va.historico_so_leitura(controle, em(2025, 1, 1), em(2025, 1, 2), vigente=True)
            assert va.mes_visivel(controle, 2020, 1) is True
