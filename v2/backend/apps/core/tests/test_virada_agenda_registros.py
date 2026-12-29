"""
Virada de ano, PR 3 de 7: bloqueio (`/api/availability-blocks/`) e deslocamento (`/api/deslocamentos/`) pelo filtro de ano.

Os dois seguem a mesma regra, e por isso os testes rodam para os dois (`TIPOS`):

- LEITURA: quem não é do histórico (o Controle, a gerente, a coordenadora, a Apoio e o formador) vê só o corrente (o ano
  vigente e os seguintes, o anterior até a data de corte, e o que começa em 31/12 e termina em 01/01 ou depois); o DAT e o
  superusuário veem tudo; desligado todos veem tudo. O id de histórico dá o MESMO 404 de um id que não existe.
- ESCRITA: criar ou mover a data para dentro do histórico é recusado a quem não é do histórico (400
  `historico_so_o_dat_grava`, no campo da data); editar e excluir o registro de histórico dá o 404 do id que não existe;
  o DAT e o superusuário escrevem como hoje. A regra segue a data de INÍCIO (decisão de 22/12/2026).
- a recusa e o 404 não carregam id, cidade, horário nem motivo do registro de histórico.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportOptionalMemberAccess=false, reportArgumentType=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from typing import Any
from unittest import mock

from django.core.cache import cache

import pytest

from apps.core.models import AvailabilityBlock, Deslocamento
from apps.core.tests.virada_agenda_apoio import (
    BLOQUEIOS_CORRENTES,
    BLOQUEIOS_DE_HISTORICO,
    DESLOCAMENTOS_CORRENTES,
    DESLOCAMENTOS_DE_HISTORICO,
    MOTIVO,
    PERSONAS_DO_ESCOPO,
    QUEM_VE_O_HISTORICO,
    URL_BLOQUEIOS,
    URL_DESLOCAMENTOS,
    Agenda,
    inexistente,
)
from apps.core.tests.virada_apoio import em, gravar_config, hoje
from apps.core.tests.virada_eventos_apoio import HOJE, cliente, desligar, ids, ligar

pytestmark = pytest.mark.django_db


@dataclass(frozen=True)
class Tipo:
    nome: str
    url: str
    modelo: Any
    campo: str  # o campo da data no corpo (o erro de validação aponta para ele)
    historico: tuple[str, ...]
    correntes: tuple[str, ...]
    caminho_do_get_object: str

    def tudo(self, agenda: Agenda) -> None:
        for nome in self.historico + self.correntes:
            (agenda.bloquear if self.nome == "bloqueio" else agenda.deslocar)(nome)

    def ids(self, agenda: Agenda, nomes: tuple[str, ...]) -> set[int]:
        guardados = agenda.bloqueios if self.nome == "bloqueio" else agenda.deslocamentos
        return {guardados[n].pk for n in nomes}

    def corpo(self, quando: str, **extra: Any) -> dict[str, Any]:
        """O corpo de criar ou de editar a data: `historico` (10/12/2026), `corrente` (20/03/2027) ou `cruza` (31/12 a 01/01)."""
        datas = {
            "bloqueio": {
                "historico": (em(2026, 12, 10, 14), em(2026, 12, 10, 15)),
                "corrente": (em(2027, 3, 20, 14), em(2027, 3, 20, 15)),
                "cruza": (em(2026, 12, 31, 22), em(2027, 1, 1, 2)),
                "cruza_que_acaba_em_31": (em(2026, 12, 31, 22), em(2026, 12, 31, 23)),
            },
            "deslocamento": {
                "historico": (date(2026, 12, 10), date(2026, 12, 10)),
                "corrente": (date(2027, 3, 20), date(2027, 3, 20)),
                "cruza": (date(2026, 12, 31), date(2027, 1, 1)),
                "cruza_que_acaba_em_31": (date(2026, 12, 31), date(2026, 12, 31)),
            },
        }[self.nome][quando]
        if self.nome == "bloqueio":
            return Agenda.corpo_do_bloqueio(*datas, **extra)
        return Agenda.corpo_do_deslocamento(*datas, **extra)

    def corpo_parcial(self, campo: str, quando: str) -> dict[str, Any]:
        """Só `inicio`/`fim` (ou `start_date`/`end_date`) de `corpo(quando)`: o PATCH que muda uma ponta."""
        completo = self.corpo(quando)
        chave = {"inicio": self.campo, "fim": "fim" if self.nome == "bloqueio" else "end_date"}[campo]
        return {chave: completo[chave]}

    def pk_do_dono(self, agenda: Agenda) -> int:
        return agenda.formador.pk

    def dono(self, agenda: Agenda) -> dict[str, Any]:
        """O campo que põe o registro em nome do formador (a escrita delegada)."""
        return {"usuario_id": agenda.formador.pk} if self.nome == "bloqueio" else {"usuario": agenda.formador.pk}


TIPOS = {
    "bloqueio": Tipo(
        "bloqueio",
        URL_BLOQUEIOS,
        AvailabilityBlock,
        "inicio",
        BLOQUEIOS_DE_HISTORICO,
        BLOQUEIOS_CORRENTES,
        "apps.core.views_availability.AvailabilityBlockViewSet.get_object",
    ),
    "deslocamento": Tipo(
        "deslocamento",
        URL_DESLOCAMENTOS,
        Deslocamento,
        "start_date",
        DESLOCAMENTOS_DE_HISTORICO,
        DESLOCAMENTOS_CORRENTES,
        "apps.core.views_deslocamento.DeslocamentoViewSet.get_object",
    ),
}
porTipo = pytest.mark.parametrize("tipo", list(TIPOS.values()), ids=list(TIPOS))


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def agenda() -> Agenda:
    return Agenda()


def _com_tudo(tipo: Tipo, agenda: Agenda) -> None:
    tipo.tudo(agenda)


def _detalhe(tipo: Tipo, pk: int) -> str:
    return f"{tipo.url}{pk}/"


def _igual_ao_inexistente(resposta: Any, de_um_id_que_nao_existe: Any) -> None:
    assert resposta.status_code == de_um_id_que_nao_existe.status_code == 404, resposta.data
    assert resposta.data == de_um_id_que_nao_existe.data
    assert resposta.content == de_um_id_que_nao_existe.content


# ---------------------------------------------------------------------------------------------------------------
# Leitura
# ---------------------------------------------------------------------------------------------------------------


class TestLista:
    @porTipo
    @pytest.mark.parametrize("persona", PERSONAS_DO_ESCOPO)
    def test_desligado_a_persona_ve_tudo_e_ligado_so_o_corrente(self, agenda, settings, tipo, persona):
        """O controle positivo: com o interruptor desligado a persona vê o de 2026 (é o escopo do papel, não o ano)."""
        _com_tudo(tipo, agenda)
        api = cliente(agenda.personas[persona])
        todos = tipo.ids(agenda, tipo.historico + tipo.correntes)
        with hoje(*HOJE):
            desligar(settings)
            antes = ids(api.get(tipo.url))
            ligar(settings)
            depois = ids(api.get(tipo.url))
        assert antes == todos
        assert depois == tipo.ids(agenda, tipo.correntes)

    @porTipo
    @pytest.mark.parametrize("persona", QUEM_VE_O_HISTORICO)
    def test_o_dat_e_o_superusuario_veem_tudo_ligado(self, agenda, settings, tipo, persona):
        _com_tudo(tipo, agenda)
        ligar(settings)
        with hoje(*HOJE):
            vistos = ids(cliente(agenda.personas[persona]).get(tipo.url))
        assert vistos == tipo.ids(agenda, tipo.historico + tipo.correntes)

    @porTipo
    def test_os_filtros_da_lista_so_estreitam(self, agenda, settings, tipo):
        """`?owner=me`, `?usuario_id=` e `?data_inicio=` são AND com o ano: nunca alcançam o histórico."""
        _com_tudo(tipo, agenda)
        ligar(settings)
        api = cliente(agenda.personas["formador"])
        filtros = {"usuario_id": agenda.formador.pk, "data_inicio": "2020-01-01"}
        if tipo.nome == "bloqueio":
            filtros["owner"] = "me"
        with hoje(*HOJE):
            vistos = ids(api.get(tipo.url, filtros))
        assert vistos == tipo.ids(agenda, tipo.correntes)


class TestDetalhe:
    @porTipo
    @pytest.mark.parametrize("persona", PERSONAS_DO_ESCOPO)
    def test_o_id_de_historico_da_o_mesmo_404_do_id_que_nao_existe(self, agenda, settings, tipo, persona):
        _com_tudo(tipo, agenda)
        api = cliente(agenda.personas[persona])
        ligar(settings)
        with hoje(*HOJE):
            fantasma = api.get(_detalhe(tipo, inexistente(tipo.modelo)))
            for nome in tipo.historico:
                resposta = api.get(_detalhe(tipo, tipo.ids(agenda, (nome,)).pop()))
                _igual_ao_inexistente(resposta, fantasma)
            for nome in tipo.correntes:
                assert api.get(_detalhe(tipo, tipo.ids(agenda, (nome,)).pop())).status_code == 200, nome

    @porTipo
    @pytest.mark.parametrize("persona", QUEM_VE_O_HISTORICO)
    def test_o_dat_e_o_superusuario_abrem_o_detalhe_de_historico(self, agenda, settings, tipo, persona):
        _com_tudo(tipo, agenda)
        ligar(settings)
        with hoje(*HOJE):
            api = cliente(agenda.personas[persona])
            for nome in tipo.historico:
                assert api.get(_detalhe(tipo, tipo.ids(agenda, (nome,)).pop())).status_code == 200, nome

    @porTipo
    def test_desligado_o_detalhe_de_historico_abre(self, agenda, settings, tipo):
        _com_tudo(tipo, agenda)
        desligar(settings)
        with hoje(*HOJE):
            api = cliente(agenda.personas["controle"])
            for nome in tipo.historico:
                assert api.get(_detalhe(tipo, tipo.ids(agenda, (nome,)).pop())).status_code == 200, nome


# (hoje, corte, ano fixado) -> o que o Controle ainda vê de histórico (o resto de 2026 e de 2025 some)
FRONTEIRAS = {
    "antes_do_ano_novo": ((2026, 12, 31, 23, 59), None, None, ("nov_2026", "dez_2026", "fim_de_2026")),
    "carencia_01_01": ((2027, 1, 1, 0, 0), None, None, ("nov_2026", "dez_2026", "fim_de_2026")),
    "carencia_ultimo_minuto": ((2027, 1, 31, 23, 59), None, None, ("nov_2026", "dez_2026", "fim_de_2026")),
    "dia_do_corte_padrao": ((2027, 2, 1, 0, 0), None, None, ()),
    "corte_configurado_na_vespera": ((2027, 1, 5, 23, 59), "2027-01-06", None, ("nov_2026", "dez_2026", "fim_de_2026")),
    "corte_configurado_no_dia": ((2027, 1, 6, 0, 0), "2027-01-06", None, ()),
    "ano_fixado": ((2027, 2, 15, 12, 0), None, 2026, ("nov_2026", "dez_2026", "fim_de_2026")),
}


class TestFronteirasDeData:
    @porTipo
    @pytest.mark.parametrize("fronteira", list(FRONTEIRAS))
    def test_o_controle_ve_o_que_a_data_manda(self, agenda, settings, tipo, fronteira):
        quando, corte, fixado, historico_visivel = FRONTEIRAS[fronteira]
        _com_tudo(tipo, agenda)
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, corte=corte, ano_fixado=fixado, historico_liberada=True)
        # o registro de 2025 some em todas as datas desta tabela (é mais antigo que o ano anterior)
        esperado = tuple(n for n in tipo.historico if n in historico_visivel) + tipo.correntes
        with hoje(*quando):
            vistos = ids(cliente(agenda.personas["controle"]).get(tipo.url))
        assert vistos == tipo.ids(agenda, esperado)


# ---------------------------------------------------------------------------------------------------------------
# Escrita
# ---------------------------------------------------------------------------------------------------------------


class TestCriar:
    @porTipo
    @pytest.mark.parametrize("persona", ["formador", "controle", "coordenadora"])
    def test_criar_para_dentro_do_historico_e_recusado(self, agenda, settings, tipo, persona):
        api = cliente(agenda.personas[persona])
        ligar(settings)
        with hoje(*HOJE):
            resposta = api.post(tipo.url, tipo.corpo("historico"), format="json")
        assert resposta.status_code == 400, resposta.data
        assert resposta.data["code"] == "historico_so_o_dat_grava"
        assert resposta.data["detail"] == "O histórico está fechado."
        assert resposta.data["errors"] == {
            tipo.campo: ["O histórico está fechado."]
        }, "o erro aponta para o campo da data"
        assert not tipo.modelo.objects.exists(), "nada foi gravado"

    @porTipo
    @pytest.mark.parametrize("persona", ["gerente", "controle"])
    def test_criar_em_nome_do_formador_para_o_historico_e_recusado(self, agenda, settings, tipo, persona):
        api = cliente(agenda.personas[persona])
        ligar(settings)
        with hoje(*HOJE):
            resposta = api.post(tipo.url, tipo.corpo("historico", **tipo.dono(agenda)), format="json")
        assert resposta.status_code == 400, resposta.data
        assert resposta.data["code"] == "historico_so_o_dat_grava"
        assert not tipo.modelo.objects.exists()

    @porTipo
    @pytest.mark.parametrize("persona", QUEM_VE_O_HISTORICO)
    def test_o_dat_e_o_superusuario_gravam_no_historico(self, agenda, settings, tipo, persona):
        api = cliente(agenda.personas[persona])
        ligar(settings)
        with hoje(*HOJE):
            resposta = api.post(tipo.url, tipo.corpo("historico"), format="json")
        assert resposta.status_code == 201, resposta.data
        assert tipo.modelo.objects.count() == 1

    @porTipo
    def test_desligado_grava_no_historico_como_hoje(self, agenda, settings, tipo):
        api = cliente(agenda.personas["formador"])
        desligar(settings)
        with hoje(*HOJE):
            resposta = api.post(tipo.url, tipo.corpo("historico"), format="json")
        assert resposta.status_code == 201, resposta.data

    @porTipo
    @pytest.mark.parametrize("quando", ["corrente", "cruza"])
    def test_o_corrente_e_o_que_cruza_a_virada_gravam_como_hoje(self, agenda, settings, tipo, quando):
        api = cliente(agenda.personas["formador"])
        ligar(settings)
        with hoje(*HOJE):
            resposta = api.post(tipo.url, tipo.corpo(quando), format="json")
        assert resposta.status_code == 201, resposta.data

    @porTipo
    def test_na_carencia_o_ano_anterior_ainda_grava(self, agenda, settings, tipo):
        api = cliente(agenda.personas["formador"])
        ligar(settings)
        with hoje(2027, 1, 20):
            resposta = api.post(tipo.url, tipo.corpo("historico"), format="json")
        assert resposta.status_code == 201, resposta.data

    @porTipo
    def test_no_dia_do_corte_a_carencia_acaba_para_quem_cria(self, agenda, settings, tipo):
        api = cliente(agenda.personas["formador"])
        ligar(settings)
        with hoje(2027, 2, 1, 0, 0):
            resposta = api.post(tipo.url, tipo.corpo("historico"), format="json")
        assert resposta.status_code == 400, resposta.data


class TestEditar:
    @porTipo
    @pytest.mark.parametrize("persona", ["formador", "controle", "gerente"])
    def test_levar_a_data_do_corrente_para_o_historico_e_recusado(self, agenda, settings, tipo, persona):
        _com_tudo(tipo, agenda)
        alvo = tipo.ids(agenda, ("marco_2027",)).pop()
        antes = tipo.modelo.objects.filter(pk=alvo).values().get()
        api = cliente(agenda.personas[persona])
        ligar(settings)
        with hoje(*HOJE):
            resposta = api.patch(_detalhe(tipo, alvo), tipo.corpo("historico"), format="json")
        assert resposta.status_code == 400, resposta.data
        assert resposta.data["code"] == "historico_so_o_dat_grava"
        assert resposta.data["errors"] == {tipo.campo: ["O histórico está fechado."]}
        antes.pop("updated_at", None)
        depois = tipo.modelo.objects.filter(pk=alvo).values().get()
        depois.pop("updated_at", None)
        assert depois == antes, "nada foi gravado"

    @porTipo
    def test_encurtar_o_que_cruza_a_virada_ate_ficar_historico_e_recusado(self, agenda, settings, tipo):
        """O `fim` conta: o registro que cruza a virada vale como corrente, e ao perder o `fim` em 01/01 vira histórico."""
        _com_tudo(tipo, agenda)
        alvo = tipo.ids(agenda, ("cruza_a_virada",)).pop()
        ligar(settings)
        with hoje(*HOJE):
            resposta = cliente(agenda.personas["formador"]).patch(
                _detalhe(tipo, alvo), tipo.corpo_parcial("fim", "cruza_que_acaba_em_31"), format="json"
            )
        assert resposta.status_code == 400, resposta.data
        assert resposta.data["code"] == "historico_so_o_dat_grava"

    @porTipo
    def test_editar_o_corrente_dentro_do_corrente_continua_igual(self, agenda, settings, tipo):
        _com_tudo(tipo, agenda)
        alvo = tipo.ids(agenda, ("marco_2027",)).pop()
        ligar(settings)
        with hoje(*HOJE):
            resposta = cliente(agenda.personas["formador"]).patch(
                _detalhe(tipo, alvo), tipo.corpo("corrente"), format="json"
            )
        assert resposta.status_code == 200, resposta.data

    @porTipo
    @pytest.mark.parametrize("persona", QUEM_VE_O_HISTORICO)
    def test_o_dat_e_o_superusuario_levam_a_data_para_o_historico(self, agenda, settings, tipo, persona):
        _com_tudo(tipo, agenda)
        alvo = tipo.ids(agenda, ("marco_2027",)).pop()
        ligar(settings)
        with hoje(*HOJE):
            resposta = cliente(agenda.personas[persona]).patch(
                _detalhe(tipo, alvo), tipo.corpo("historico"), format="json"
            )
        assert resposta.status_code == 200, resposta.data

    @porTipo
    @pytest.mark.parametrize("persona", ["formador", "controle", "gerente"])
    @pytest.mark.parametrize("metodo", ["patch", "put", "delete"])
    def test_editar_ou_excluir_o_registro_de_historico_da_o_404_do_id_inexistente(
        self, agenda, settings, tipo, persona, metodo
    ):
        _com_tudo(tipo, agenda)
        api = cliente(agenda.personas[persona])
        antes = tipo.modelo.objects.count()
        corpo = tipo.corpo("corrente", **tipo.dono(agenda)) if metodo != "delete" else None
        ligar(settings)
        with hoje(*HOJE):
            fantasma = getattr(api, metodo)(_detalhe(tipo, inexistente(tipo.modelo)), corpo, format="json")
            for nome in tipo.historico:
                alvo = tipo.ids(agenda, (nome,)).pop()
                resposta = getattr(api, metodo)(_detalhe(tipo, alvo), corpo, format="json")
                _igual_ao_inexistente(resposta, fantasma)
                assert tipo.modelo.objects.filter(pk=alvo).exists(), "nada foi apagado"
        assert tipo.modelo.objects.count() == antes

    @porTipo
    @pytest.mark.parametrize("persona", QUEM_VE_O_HISTORICO)
    @pytest.mark.parametrize("metodo", ["patch", "delete"])
    def test_o_dat_e_o_superusuario_editam_e_excluem_o_historico(self, agenda, settings, tipo, persona, metodo):
        _com_tudo(tipo, agenda)
        ligar(settings)
        with hoje(*HOJE):
            api = cliente(agenda.personas[persona])
            alvo = tipo.ids(agenda, ("dez_2026",)).pop()
            resposta = (
                api.patch(_detalhe(tipo, alvo), tipo.corpo("historico"), format="json")
                if metodo == "patch"
                else api.delete(_detalhe(tipo, alvo))
            )
        assert resposta.status_code in (200, 204), resposta.data
        assert tipo.modelo.objects.filter(pk=alvo).exists() is (metodo == "patch")

    @porTipo
    @pytest.mark.parametrize("metodo", ["patch", "delete"])
    def test_a_corrida_o_corte_passa_entre_a_leitura_e_a_gravacao(self, agenda, settings, tipo, metodo):
        """A pessoa leu o registro quando era corrente e o corte passou antes de gravar: a data relida manda (404)."""
        _com_tudo(tipo, agenda)
        velho = tipo.modelo.objects.get(pk=tipo.ids(agenda, ("dez_2026",)).pop())
        api = cliente(agenda.personas["formador"])
        ligar(settings)
        with hoje(*HOJE):
            fantasma = api.get(_detalhe(tipo, inexistente(tipo.modelo)))
            with mock.patch(tipo.caminho_do_get_object, return_value=velho):
                resposta = (
                    api.patch(_detalhe(tipo, velho.pk), tipo.corpo("corrente"), format="json")
                    if metodo == "patch"
                    else api.delete(_detalhe(tipo, velho.pk))
                )
        _igual_ao_inexistente(resposta, fantasma)
        assert tipo.modelo.objects.filter(pk=velho.pk).exists()
        if tipo.nome == "bloqueio":
            assert tipo.modelo.objects.get(pk=velho.pk).motivo == MOTIVO


class TestNadaVaza:
    @porTipo
    def test_a_recusa_e_o_404_nao_trazem_id_cidade_horario_nem_motivo_do_historico(self, agenda, settings, tipo):
        _com_tudo(tipo, agenda)
        historico = tipo.modelo.objects.get(pk=tipo.ids(agenda, ("dez_2026",)).pop())
        api = cliente(agenda.personas["formador"])
        ligar(settings)
        with hoje(*HOJE):
            respostas = [
                api.get(_detalhe(tipo, historico.pk)),
                api.patch(_detalhe(tipo, historico.pk), tipo.corpo("corrente"), format="json"),
                api.delete(_detalhe(tipo, historico.pk)),
                api.post(tipo.url, tipo.corpo("historico"), format="json"),
                api.patch(
                    _detalhe(tipo, tipo.ids(agenda, ("marco_2027",)).pop()), tipo.corpo("historico"), format="json"
                ),
            ]
        sinais = [MOTIVO, "CidadeOrigem", "CidadeDestino", "2026-12-10", "10/12"]
        for resposta in respostas:
            texto = resposta.content.decode("utf-8")
            assert not [s for s in sinais if s in texto], (resposta.status_code, texto)
            assert f'"id": {historico.pk}' not in texto and f'"id":{historico.pk}' not in texto


class TestDatasExtremas:
    """Data aware no ano 0001, ou 9999 com fuso de -12h: o serializer já a recusa (400 "fora do intervalo") antes de qualquer
    regra da virada, e por isso a API nunca chega a `astimezone` com ela. O que protege o resto (a trilha, o lote) é o
    predicado, que fecha a data que não cabe no calendário (`test_virada_agenda_nucleo`). Aqui fica só o contrato: 400, nunca
    500, para quem é do histórico ou não."""

    CORPOS = {
        "ano_0001": {"inicio": "0001-01-01T00:00:00Z", "fim": "0001-01-01T01:00:00Z"},
        "ano_9999_com_fuso": {"inicio": "9999-12-31T22:00:00-12:00", "fim": "9999-12-31T23:59:59-12:00"},
    }

    @pytest.mark.parametrize("extremo", list(CORPOS))
    @pytest.mark.parametrize("persona", ["formador", "dat"])
    def test_criar_e_mover_para_data_extrema_da_400_e_nao_500(self, agenda, settings, extremo, persona):
        alvo = agenda.bloquear("marco_2027")
        ligar(settings)
        api = cliente(agenda.personas[persona])
        with hoje(*HOJE):
            criado = api.post(URL_BLOQUEIOS, {"tipo": "T", "motivo": "x", **self.CORPOS[extremo]}, format="json")
            movido = api.patch(f"{URL_BLOQUEIOS}{alvo.pk}/", self.CORPOS[extremo], format="json")
        assert criado.status_code == movido.status_code == 400, (criado.data, movido.data)
        assert AvailabilityBlock.objects.count() == 1
