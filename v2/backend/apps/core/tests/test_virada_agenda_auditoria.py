"""
Virada de ano, PR 3 de 7: a trilha de auditoria (`/api/audit-logs/`) e o bloqueio e o deslocamento de histórico.

A linha de bloqueio e a de deslocamento carregam a janela do registro (início e fim, e na edição a de antes), o município
de origem e destino, a observação, o IP e o navegador. Quem lê a trilha (o Controle e o DAT) não pode ler por ela o que não
lê na lista: só o superusuário e o DAT veem as linhas dos registros de histórico.

- a linha some para o Controle se QUALQUER janela dela (a de depois e, na edição, a de antes) é de histórico; a janela
  segue a mesma regra do `Q` do banco (`q_visivel_vigente`, ajustes A: é de histórico só o que TERMINOU antes de 01/01/2027,
  e o que começa em 2027 vale), medida na data de Fortaleza;
- a conta é feita NO BANCO, sobre o texto do retrato JSON: nenhuma linha vai para o Python, nenhuma consulta a mais, o SQL
  não cresce com o número de linhas, e uma data torta ou fora do calendário fecha a linha em vez de derrubar a trilha;
- linha sem data, ou com data em formato que a conta não sabe ler (fuso estranho, texto solto), é fechada (a falta de dado
  nega); superusuário, DAT e interruptor desligado leem a trilha inteira.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportOptionalMemberAccess=false, reportArgumentType=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false

from __future__ import annotations

from collections.abc import Callable
from datetime import date, datetime, timedelta, timezone
from typing import Any

from django.core.cache import cache
from django.db import connection
from django.test.utils import CaptureQueriesContext

import pytest

from apps.core.models import AuditLog
from apps.core.services import visibilidade_ano as va
from apps.core.services.solicitacao_scope import scope_auditoria
from apps.core.tests.virada_agenda_apoio import (
    BLOQUEIOS,
    DESLOCAMENTOS,
    URL_BLOQUEIOS,
    URL_DESLOCAMENTOS,
    Agenda,
)
from apps.core.tests.virada_apoio import FORTALEZA, UTC, em, hoje
from apps.core.tests.virada_eventos_apoio import HOJE, cliente, desligar, ids, ligar

pytestmark = pytest.mark.django_db

URL = "/api/audit-logs/"
BLOCO, DESLOC = "AvailabilityBlock", "Deslocamento"


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def agenda() -> Agenda:
    return Agenda()


def _e_historico(agenda: Agenda, settings: Any, inicio: Any, fim: Any = None) -> bool:
    """O oráculo: o predicado de ESCRITA do núcleo (Python puro sobre a data), na regra do bloqueio e do deslocamento
    (`vigente=True`: é histórico só o que terminou antes do primeiro ano visível), para o Controle, na data de hoje do teste.
    """
    ligar(settings)
    with hoje(*HOJE):
        return va.historico_so_leitura(agenda.personas["controle"], inicio, fim, vigente=True)


def _ids_da_trilha(api: Any, **filtros: Any) -> set[int]:
    return ids(api.get(URL, {"page_size": 500, **filtros}))


# ---------------------------------------------------------------------------------------------------------------
# As linhas que as views de verdade gravam
# ---------------------------------------------------------------------------------------------------------------


def _gravar_pelas_views(agenda: Agenda, settings: Any) -> dict[str, list[tuple[int, list[tuple[Any, Any]]]]]:
    """Cria, edita e apaga bloqueios (em nome do formador, que é o que audita) e deslocamentos pela API, com o interruptor
    desligado (antes da virada), e devolve, por modelo, `(id da linha da trilha, [(início, fim) de cada janela dela])`.
    """
    desligar(settings)
    controle = cliente(agenda.personas["controle"])
    formador = cliente(agenda.formador)
    linhas: dict[str, list[tuple[int, list[tuple[Any, Any]]]]] = {BLOCO: [], DESLOC: []}

    def nova_linha(modelo: str, janelas: list[tuple[Any, Any]]) -> None:
        linha = AuditLog.objects.filter(model_name=modelo).order_by("-id").first()
        assert linha is not None and linha.id not in {i for i, _ in linhas[modelo]}
        linhas[modelo].append((linha.id, janelas))

    with hoje(2026, 12, 20):
        criados: dict[str, int] = {}
        for nome, (inicio, fim) in BLOQUEIOS.items():
            corpo = {**Agenda.corpo_do_bloqueio(inicio, fim), "usuario_id": agenda.formador.pk}
            resposta = controle.post(URL_BLOQUEIOS, corpo, format="json")
            assert resposta.status_code == 201, resposta.data
            criados[nome] = resposta.data["id"]
            nova_linha(BLOCO, [(inicio, fim)])
        # edições: a janela de antes e a de depois contam as duas
        for nome, (novo, antes) in {
            "mover_do_historico_para_o_corrente": ("marco_2027", "dez_2026"),
            "mover_do_corrente_para_o_historico": ("dez_2026", "marco_2027"),
        }.items():
            alvo = criados["dez_2026" if antes == "dez_2026" else "marco_2027"]
            ini, fim = BLOQUEIOS[novo]
            resposta = controle.patch(
                f"{URL_BLOQUEIOS}{alvo}/", {"inicio": ini.isoformat(), "fim": fim.isoformat()}, format="json"
            )
            assert resposta.status_code == 200, resposta.data
            nova_linha(BLOCO, [BLOQUEIOS[novo], BLOQUEIOS[antes]])
            # a próxima edição parte da janela em que este bloqueio ficou
            criados[novo] = alvo
        for nome in ("nov_2026", "primeiro_minuto_de_2027"):  # apagar guarda a janela do que foi apagado
            resposta = controle.delete(f"{URL_BLOQUEIOS}{criados[nome]}/")
            assert resposta.status_code == 204
            nova_linha(BLOCO, [BLOQUEIOS[nome]])

        desloc_criados: dict[str, int] = {}
        for nome, (inicio, fim) in DESLOCAMENTOS.items():
            resposta = formador.post(URL_DESLOCAMENTOS, Agenda.corpo_do_deslocamento(inicio, fim), format="json")
            assert resposta.status_code == 201, resposta.data
            desloc_criados[nome] = resposta.data["id"]
            nova_linha(DESLOC, [(inicio, fim)])
        # editar só uma ponta: a de antes vem de `prev_values`, a outra é a mesma
        resposta = formador.patch(
            f"{URL_DESLOCAMENTOS}{desloc_criados['cruza_a_virada']}/",
            {"end_date": date(2026, 12, 31).isoformat()},
            format="json",
        )
        assert resposta.status_code == 200, resposta.data
        nova_linha(DESLOC, [(DESLOCAMENTOS["cruza_a_virada"][0], date(2026, 12, 31)), DESLOCAMENTOS["cruza_a_virada"]])
        resposta = formador.patch(
            f"{URL_DESLOCAMENTOS}{desloc_criados['marco_2027']}/",
            {"start_date": date(2026, 12, 10).isoformat(), "end_date": date(2026, 12, 10).isoformat()},
            format="json",
        )
        assert resposta.status_code == 200, resposta.data
        nova_linha(DESLOC, [(date(2026, 12, 10), date(2026, 12, 10)), DESLOCAMENTOS["marco_2027"]])
        for nome in ("de_2025", "primeiro_dia_de_2027"):
            assert formador.delete(f"{URL_DESLOCAMENTOS}{desloc_criados[nome]}/").status_code == 204
            nova_linha(DESLOC, [DESLOCAMENTOS[nome]])
    return {modelo: [(i, janelas) for i, janelas in lista] for modelo, lista in linhas.items()}


def _fechada_para_o_controle(agenda: Agenda, settings: Any, janelas: list[tuple[Any, Any]]) -> bool:
    return any(_e_historico(agenda, settings, ini, fim) for ini, fim in janelas)


class TestLinhasGravadasPelasViews:
    def test_o_controle_so_ve_a_linha_cujas_janelas_sao_todas_do_corrente(self, agenda, settings):
        linhas = _gravar_pelas_views(agenda, settings)
        ligar(settings)
        with hoje(*HOJE):
            vistas = _ids_da_trilha(cliente(agenda.personas["controle"]))
            for modelo, lista in linhas.items():
                assert lista, modelo
                for pk, janelas in lista:
                    assert (pk in vistas) is (not _fechada_para_o_controle(agenda, settings, janelas)), (
                        modelo,
                        pk,
                        janelas,
                    )

    def test_a_trilha_tem_os_dois_lados_para_provar_o_filtro(self, agenda, settings):
        """Controle positivo: há linha visível e linha fechada em cada modelo (senão o teste acima não prova nada)."""
        linhas = _gravar_pelas_views(agenda, settings)
        for modelo, lista in linhas.items():
            fechadas = [pk for pk, janelas in lista if _fechada_para_o_controle(agenda, settings, janelas)]
            assert fechadas and len(fechadas) < len(lista), modelo

    @pytest.mark.parametrize("persona", ["dat", "superusuario"])
    def test_o_dat_e_o_superusuario_leem_a_trilha_inteira(self, agenda, settings, persona):
        linhas = _gravar_pelas_views(agenda, settings)
        todas = {pk for lista in linhas.values() for pk, _ in lista}
        ligar(settings)
        with hoje(*HOJE):
            assert todas <= _ids_da_trilha(cliente(agenda.personas[persona]))

    def test_desligado_o_controle_le_a_trilha_de_hoje(self, agenda, settings):
        linhas = _gravar_pelas_views(agenda, settings)
        todas = {pk for lista in linhas.values() for pk, _ in lista}
        desligar(settings)
        with hoje(*HOJE):
            assert todas <= _ids_da_trilha(cliente(agenda.personas["controle"]))

    def test_o_detalhe_da_linha_fechada_da_o_404_do_id_inexistente(self, agenda, settings):
        linhas = _gravar_pelas_views(agenda, settings)
        fechada = next(pk for pk, janelas in linhas[BLOCO] if _fechada_para_o_controle(agenda, settings, janelas))
        aberta = next(pk for pk, janelas in linhas[BLOCO] if not _fechada_para_o_controle(agenda, settings, janelas))
        ligar(settings)
        with hoje(*HOJE):
            api = cliente(agenda.personas["controle"])
            fantasma = api.get(f"{URL}{AuditLog.objects.order_by('-id').first().id + 1000}/")
            da_fechada = api.get(f"{URL}{fechada}/")
            assert api.get(f"{URL}{aberta}/").status_code == 200
        assert da_fechada.status_code == fantasma.status_code == 404
        assert da_fechada.content == fantasma.content

    def test_o_filtro_da_trilha_por_modelo_nao_alcanca_a_linha_fechada(self, agenda, settings):
        linhas = _gravar_pelas_views(agenda, settings)
        fechadas = {
            pk
            for lista in linhas.values()
            for pk, janelas in lista
            if _fechada_para_o_controle(agenda, settings, janelas)
        }
        ligar(settings)
        with hoje(*HOJE):
            api = cliente(agenda.personas["controle"])
            for filtro in (
                {"model_name": BLOCO},
                {"model_name": DESLOC},
                {"search": "Bloqueio"},
                {"action": "UPDATE_DESLOCAMENTO"},
            ):
                assert not (fechadas & _ids_da_trilha(api, **filtro)), filtro

    def test_as_outras_linhas_da_trilha_nao_mudam(self, agenda, settings):
        """Só `AvailabilityBlock` e `Deslocamento` entram no escopo novo: as demais (aqui, uma de login) seguem visíveis."""
        outra = AuditLog.objects.create(usuario=agenda.formador, action="LOGIN", model_name="Usuario", details={})
        sem_modelo = AuditLog.objects.create(action="CELERY_GCAL_SYNC", model_name=None, details={})
        ligar(settings)
        with hoje(*HOJE):
            vistas = _ids_da_trilha(cliente(agenda.personas["controle"]))
        assert {outra.id, sem_modelo.id} <= vistas


# ---------------------------------------------------------------------------------------------------------------
# A conta no texto: paridade com o predicado de Python, forma por forma
# ---------------------------------------------------------------------------------------------------------------

# instantes de borda, em Fortaleza: o que está a um segundo da virada e da carência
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
# o retrato de cada janela pode vir em Fortaleza (as views) ou em UTC (os importadores gravam `isoformat()` do instante)
FORMAS: dict[str, Callable[[datetime], Any]] = {
    "fortaleza": lambda d: d.astimezone(FORTALEZA).isoformat(),
    "utc": lambda d: d.astimezone(UTC).isoformat(),
    "utc_com_z": lambda d: d.astimezone(UTC).isoformat().replace("+00:00", "Z"),
}
# formas que a conta NÃO sabe ler com certeza: a linha é fechada (a falta de dado nega)
FORMAS_ILEGIVEIS: dict[str, Callable[[datetime], Any]] = {
    "fuso_estranho": lambda d: d.astimezone(timezone(timedelta(hours=9))).isoformat(),
    "sem_fuso": lambda d: d.astimezone(FORTALEZA).replace(tzinfo=None).isoformat(),
    "texto_solto": lambda d: "dia 31 de dezembro",
    "data_impossivel": lambda d: "2027-13-45T10:00:00-03:00",
    "mes_zero": lambda d: "2027-00-10T10:00:00-03:00",
    "vazio": lambda d: "",
    "numero": lambda d: 20270101,
    "nulo": lambda d: None,
}


def _linha_do_bloqueio(inicio: Any, fim: Any, **extra: Any) -> AuditLog:
    return AuditLog.objects.create(
        action=AuditLog.Action.DELEGATE_BLOCK_CREATE, model_name=BLOCO, details={"inicio": inicio, "fim": fim, **extra}
    )


def _vistas_pelo_controle(agenda: Agenda, settings: Any, quando: tuple[int, ...] = HOJE) -> set[int]:
    ligar(settings)
    with hoje(*quando):
        return _ids_da_trilha(cliente(agenda.personas["controle"]))


class TestContaNoTextoDoBloqueio:
    @pytest.mark.parametrize("forma", list(FORMAS))
    def test_o_texto_do_retrato_vale_o_mesmo_que_o_predicado_em_python(self, agenda, settings, forma):
        """Cada instante de borda como início, com o fim logo depois e com o fim em 02/01 (cláusula da virada)."""
        esperado: dict[int, bool] = {}
        for inicio in INSTANTES:
            for fim in (inicio + timedelta(hours=1), em(2027, 1, 2, 10)):
                if fim <= inicio:
                    continue
                linha = _linha_do_bloqueio(FORMAS[forma](inicio), FORMAS[forma](fim))
                esperado[linha.id] = not _e_historico(agenda, settings, inicio, fim)
        vistas = _vistas_pelo_controle(agenda, settings)
        erradas = {pk: ok for pk, ok in esperado.items() if (pk in vistas) is not ok}
        assert not erradas, f"{forma}: {len(erradas)} de {len(esperado)} linhas divergem do predicado"
        assert any(esperado.values()) and not all(esperado.values()), "o teste precisa ter linha dos dois lados"

    @pytest.mark.parametrize("forma", list(FORMAS_ILEGIVEIS))
    def test_forma_que_a_conta_nao_le_fecha_a_linha_sem_derrubar_a_trilha(self, agenda, settings, forma):
        torta = FORMAS_ILEGIVEIS[forma]
        a = _linha_do_bloqueio(torta(em(2027, 3, 10, 9)), torta(em(2027, 3, 10, 11)))  # as duas tortas
        b = _linha_do_bloqueio(torta(em(2027, 3, 10, 9)), FORMAS["fortaleza"](em(2027, 3, 10, 11)))
        c = _linha_do_bloqueio(FORMAS["fortaleza"](em(2027, 3, 10, 9)), torta(em(2027, 3, 10, 11)))
        ok = _linha_do_bloqueio(FORMAS["fortaleza"](em(2027, 3, 10, 9)), FORMAS["fortaleza"](em(2027, 3, 10, 11)))
        vistas = _vistas_pelo_controle(agenda, settings)
        assert ok.id in vistas
        # a linha vale pelo início OU pelo fim (ajustes A, R2): as duas tortas fecham (a falta de dado nega), e basta uma ponta
        # legível do corrente para a linha ficar (o início torto com o fim corrente abria só a cláusula da virada, que a lia)
        assert a.id not in vistas
        assert b.id in vistas and c.id in vistas

    def test_linha_sem_janela_e_fechada(self, agenda, settings):
        sem_nada = AuditLog.objects.create(action="DELEGATE_BLOCK_CREATE", model_name=BLOCO, details={})
        sem_details = AuditLog.objects.create(action="DELEGATE_BLOCK_CREATE", model_name=BLOCO, details="texto solto")
        lista = AuditLog.objects.create(action="DELEGATE_BLOCK_CREATE", model_name=BLOCO, details=[1, 2])
        vistas = _vistas_pelo_controle(agenda, settings)
        assert not ({sem_nada.id, sem_details.id, lista.id} & vistas)

    def test_a_janela_de_antes_tambem_conta(self, agenda, settings):
        corrente = (FORMAS["fortaleza"](em(2027, 3, 10, 9)), FORMAS["fortaleza"](em(2027, 3, 10, 11)))
        antigo = (FORMAS["fortaleza"](em(2026, 12, 10, 9)), FORMAS["fortaleza"](em(2026, 12, 10, 11)))
        de_corrente_para_corrente = _linha_do_bloqueio(*corrente, antes={"inicio": corrente[0], "fim": corrente[1]})
        de_historico_para_corrente = _linha_do_bloqueio(*corrente, antes={"inicio": antigo[0], "fim": antigo[1]})
        de_corrente_para_historico = _linha_do_bloqueio(*antigo, antes={"inicio": corrente[0], "fim": corrente[1]})
        antes_com_o_inicio_torto = _linha_do_bloqueio(*corrente, antes={"inicio": "lixo", "fim": corrente[1]})
        antes_com_as_duas_pontas_tortas = _linha_do_bloqueio(*corrente, antes={"inicio": "lixo", "fim": "lixo"})
        antes_vazio = _linha_do_bloqueio(*corrente, antes={})
        vistas = _vistas_pelo_controle(agenda, settings)
        assert de_corrente_para_corrente.id in vistas
        assert de_historico_para_corrente.id not in vistas
        assert de_corrente_para_historico.id not in vistas
        assert (
            antes_com_o_inicio_torto.id in vistas
        ), "uma ponta legível do corrente basta (a regra olha o início ou o fim)"
        assert antes_com_as_duas_pontas_tortas.id not in vistas
        assert antes_vazio.id in vistas, "`antes` sem a janela: vale a de depois (a mesma janela)"

    def test_o_dia_da_linha_segue_a_data_de_hoje(self, agenda, settings):
        """Na carência (03/01/2027) o ano anterior vale; no dia do corte, não."""
        dezembro = _linha_do_bloqueio(
            FORMAS["fortaleza"](em(2026, 12, 10, 9)), FORMAS["fortaleza"](em(2026, 12, 10, 11))
        )
        assert dezembro.id in _vistas_pelo_controle(agenda, settings, (2027, 1, 3))
        assert dezembro.id not in _vistas_pelo_controle(agenda, settings, (2027, 2, 1, 0, 0))


class TestContaNoTextoDoDeslocamento:
    @pytest.mark.parametrize(
        "inicio", [date(2025, 12, 31), date(2026, 12, 30), date(2026, 12, 31), date(2027, 1, 1), date(2027, 2, 1)]
    )
    @pytest.mark.parametrize("fim", [date(2026, 12, 31), date(2027, 1, 1), date(2027, 1, 2), date(2027, 3, 1)])
    def test_a_data_do_retrato_vale_o_mesmo_que_o_predicado_em_python(self, agenda, settings, inicio, fim):
        if fim < inicio:
            pytest.skip("fim antes do início não existe")
        linha = AuditLog.objects.create(
            action="CREATE_DESLOCAMENTO",
            model_name=DESLOC,
            details={"start_date": inicio.isoformat(), "end_date": fim.isoformat()},
        )
        esperado = not _e_historico(agenda, settings, inicio, fim)
        assert (linha.id in _vistas_pelo_controle(agenda, settings)) is esperado

    @pytest.mark.parametrize(
        "torta",
        ["2027-13-45", "2027-00-10", "", "texto", "20270101", None, 20270101, "2027-01-01T10:00:00", "2027-1-1"],
    )
    def test_data_torta_fecha_a_linha_sem_derrubar_a_trilha(self, agenda, settings, torta):
        duas_tortas = AuditLog.objects.create(
            action="CREATE_DESLOCAMENTO", model_name=DESLOC, details={"start_date": torta, "end_date": torta}
        )
        so_o_inicio_torto = AuditLog.objects.create(
            action="CREATE_DESLOCAMENTO", model_name=DESLOC, details={"start_date": torta, "end_date": "2027-03-10"}
        )
        ok = AuditLog.objects.create(
            action="CREATE_DESLOCAMENTO",
            model_name=DESLOC,
            details={"start_date": "2027-03-10", "end_date": "2027-03-10"},
        )
        vistas = _vistas_pelo_controle(agenda, settings)
        assert duas_tortas.id not in vistas and ok.id in vistas
        # a linha vale pelo início OU pelo fim (ajustes A, R2): o fim legível do corrente basta, o início torto não a fecha
        assert so_o_inicio_torto.id in vistas

    def test_a_data_de_antes_da_edicao_tambem_conta(self, agenda, settings):
        base = {"start_date": "2027-03-10", "end_date": "2027-03-10"}
        so_o_fim_mudou = AuditLog.objects.create(
            action="UPDATE_DESLOCAMENTO",
            model_name=DESLOC,
            details={**base, "prev_values": {"end_date": "2027-03-09"}},
        )
        veio_do_historico = AuditLog.objects.create(
            action="UPDATE_DESLOCAMENTO",
            model_name=DESLOC,
            details={**base, "prev_values": {"start_date": "2026-12-10", "end_date": "2026-12-10"}},
        )
        fim_de_antes_no_historico = AuditLog.objects.create(
            action="UPDATE_DESLOCAMENTO",
            model_name=DESLOC,
            details={"start_date": "2026-12-31", "end_date": "2027-01-01", "prev_values": {"end_date": "2026-12-31"}},
        )
        vistas = _vistas_pelo_controle(agenda, settings)
        assert so_o_fim_mudou.id in vistas
        assert veio_do_historico.id not in vistas
        assert fim_de_antes_no_historico.id not in vistas, "o registro de antes (31/12 a 31/12) era de histórico"


# ---------------------------------------------------------------------------------------------------------------
# O custo
# ---------------------------------------------------------------------------------------------------------------


class TestCusto:
    def _encher(self, quantas: int) -> None:
        AuditLog.objects.bulk_create(
            [
                AuditLog(
                    action="DELEGATE_BLOCK_CREATE",
                    model_name=BLOCO,
                    details={
                        "inicio": em(2026, 12, 1 + i % 28, 9).isoformat(),
                        "fim": em(2026, 12, 1 + i % 28, 10).isoformat(),
                    },
                )
                for i in range(quantas)
            ]
            + [
                AuditLog(
                    action="DELETE_DESLOCAMENTO",
                    model_name=DESLOC,
                    details={"start_date": f"2026-12-{1 + i % 28:02d}", "end_date": f"2026-12-{1 + i % 28:02d}"},
                )
                for i in range(quantas)
            ]
        )

    def _medir(self, agenda: Agenda, settings: Any) -> tuple[int, int]:
        ligar(settings)
        controle = agenda.personas["controle"]
        with hoje(*HOJE):
            cliente(controle).get(URL, {"page_size": 100})  # esquenta o cache de capacidades
            with CaptureQueriesContext(connection) as consultas:
                resposta = cliente(controle).get(URL, {"page_size": 100})
            assert resposta.status_code == 200
            tamanho = len(str(scope_auditoria(AuditLog.objects.all(), controle).query))
        return len(consultas), tamanho

    def test_o_custo_nao_cresce_com_as_linhas(self, agenda, settings):
        self._encher(5)
        poucas_consultas, poucas_letras = self._medir(agenda, settings)
        self._encher(3000)
        muitas_consultas, muitas_letras = self._medir(agenda, settings)
        assert muitas_consultas == poucas_consultas, "o número de consultas não depende das linhas"
        assert muitas_letras == poucas_letras, "o SQL não ganha um id por linha (nada de IN gigante)"

    def test_quem_ve_tudo_e_o_desligado_nao_mudam_a_consulta(self, agenda, settings):
        crua = str(AuditLog.objects.all().query)
        ligar(settings)
        with hoje(*HOJE):
            assert str(scope_auditoria(AuditLog.objects.all(), agenda.personas["dat"]).query) == crua
        desligar(settings)
        with hoje(*HOJE):
            assert str(scope_auditoria(AuditLog.objects.all(), agenda.personas["controle"]).query) == crua


# ---------------------------------------------------------------------------------------------------------------
# G2 da revisão do #2497: o retrato da exclusão de EVENTO com data nos extremos do calendário
# ---------------------------------------------------------------------------------------------------------------

EXTREMOS_DO_RETRATO = {
    "ano_0001": ("0001-01-01T00:00:00+00:00", "0001-01-01T01:00:00+00:00"),
    "ano_9999_com_fuso": ("9999-12-31T22:00:00-12:00", "9999-12-31T23:59:59-12:00"),
    "fim_extremo_com_inicio_na_faixa_da_clausula": ("2026-12-31T22:00:00-03:00", "9999-12-31T23:59:59-12:00"),
    "inicio_extremo": ("0001-01-01T00:00:00+00:00", "2027-03-10T12:00:00+00:00"),
}


class TestTrilhaDeEventoComDataExtrema:
    """A linha DELETE de evento com data que estoura em `astimezone` dava 500 na trilha do Controle (OverflowError, fora do
    `try`). O predicado fecha a linha (a falta de dado nega), e a trilha segue de pé; o DAT e o superusuário a leem."""

    def _linha(self, inicio: str, fim: str, pk: int) -> AuditLog:
        return AuditLog.objects.create(
            action=AuditLog.Action.DELETE,
            model_name="Solicitacao",
            details={"solicitacao_data": {"id": pk, "inicio": inicio, "fim": fim}},
        )

    @pytest.mark.parametrize("extremo", list(EXTREMOS_DO_RETRATO))
    def test_o_controle_recebe_200_sem_a_linha_e_o_dat_a_le(self, agenda, settings, extremo):
        extrema = self._linha(*EXTREMOS_DO_RETRATO[extremo], pk=990001)
        corrente = self._linha("2027-03-10T12:00:00+00:00", "2027-03-10T14:00:00+00:00", pk=990002)
        ligar(settings)
        with hoje(*HOJE):
            resposta = cliente(agenda.personas["controle"]).get(URL, {"page_size": 500})
            do_dat = cliente(agenda.personas["dat"]).get(URL, {"page_size": 500})
        vistas = ids(resposta)
        assert corrente.id in vistas and extrema.id not in vistas
        assert extrema.id in ids(do_dat)
