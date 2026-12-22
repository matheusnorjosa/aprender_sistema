"""
Relacionamento, fatia 3 (21/12/2026): a Expedição Aprender, visita de municípios à Aprender.

Quem pode cada rota está em `test_relacionamento_rbac.py`; aqui ficam as regras. Nomes e municípios são fictícios.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportUnusedFunction=false, reportOptionalMemberAccess=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false

from __future__ import annotations

import json
from datetime import datetime, timedelta
from datetime import timezone as fuso
from typing import Any
from unittest.mock import patch

from django.conf import settings
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

import pytest

from apps.core.models import AuditLog, ProjetoGeral, VisitaExpedicao
from apps.core.tasks import apagar_nomes_de_visitantes
from apps.core.tests.factories import MunicipioFactory, UsuarioFactory, com_pacote_da_diretoria

pytestmark = pytest.mark.django_db

URL = "/api/relacionamento/expedicoes/"
NOME = "Visitante Exemplo"


def _dia(deslocamento: int = 0) -> str:
    return (timezone.localdate() + timedelta(days=deslocamento)).isoformat()


@pytest.fixture
def api() -> APIClient:
    client = APIClient()
    client.force_authenticate(user=UsuarioFactory(superuser=True, first_name="Pessoa", last_name="Exemplo"))
    return client


@pytest.fixture
def leitor() -> APIClient:
    usuario = UsuarioFactory()
    com_pacote_da_diretoria(usuario)
    client = APIClient()
    client.force_authenticate(user=usuario)
    return client


@pytest.fixture
def vila():
    return MunicipioFactory(nome="Vila Modelo", uf="CE")


@pytest.fixture
def serra():
    return MunicipioFactory(nome="Serra Modelo", uf="BA")


def _visitante(municipio, **extra: Any) -> dict[str, Any]:
    return {"nome": NOME, "cargo": "Secretaria de Educacao", "municipio": municipio.pk, **extra}


def _criar(api, *municipios, **extra: Any) -> dict[str, Any]:
    corpo = {"parceiro": "Parceiro Exemplo", "municipios": [m.pk for m in municipios], **extra}
    resposta = api.post(URL, corpo, format="json")
    assert resposta.status_code == 201, resposta.data
    return resposta.json()


def _patch(api, visita: dict[str, Any], **corpo: Any):
    return api.patch(f"{URL}{visita['id']}/", corpo, format="json")


def _etapa(api, visita: dict[str, Any], numero: int, dia: str | None = "hoje"):
    corpo = {"numero": numero, "concluida_em": _dia() if dia == "hoje" else dia}
    return api.post(f"{URL}{visita['id']}/etapa/", corpo, format="json")


def _resultado(api, visita: dict[str, Any], municipio, resultado: str, dia: str | None = None):
    corpo = {"municipio": municipio.pk, "resultado": resultado, "resultado_em": dia}
    return api.post(f"{URL}{visita['id']}/resultado/", corpo, format="json")


def _realizada(api, *municipios, dias: int = -10, **extra: Any) -> dict[str, Any]:
    visita = _criar(api, *municipios, data=_dia(dias), **extra)
    resposta = _etapa(api, visita, 9)
    assert resposta.status_code == 200, resposta.data
    return visita


def _erros(resposta) -> dict[str, Any]:
    assert resposta.status_code == 400, resposta.data
    return resposta.data["errors"]


# ---------------------------------------------------------------------------- Registrar


def test_registrar_sem_data_e_com_municipio_que_nunca_comprou(api, vila, serra):
    colecao = ProjetoGeral.objects.create(nome="COLECAO EXEMPLO")

    visita = _criar(
        api,
        vila,
        serra,
        colecoes=[colecao.pk],
        visitantes=[_visitante(vila, funcao="Tecnica", transporte="AEREO")],
    )

    assert visita["data"] is None
    assert visita["situacao"] == "EM_PREPARACAO"
    assert visita["colecoes"] == [{"id": colecao.pk, "nome": "COLECAO EXEMPLO"}]
    assert [m["rotulo"] for m in visita["municipios"]] == ["Serra Modelo · BA", "Vila Modelo · CE"]
    (visitante,) = visita["visitantes"]
    assert (visitante["nome"], visitante["funcao"], visitante["transporte"]) == (NOME, "Tecnica", "AEREO")
    assert [e["numero"] for e in visita["etapas"]] == list(range(1, 11))
    assert all(e["titulo"] and e["responsavel"] and e["concluida_em"] is None for e in visita["etapas"])
    assert visita["registrada_por"] == "Pessoa Exemplo"


@pytest.mark.parametrize(
    ("mudanca", "campo"),
    [
        ({"parceiro": " "}, "parceiro"),
        ({"parceiro": "Parceiro 85 99999-0000"}, "parceiro"),
        ({"municipios": []}, "municipios"),
        ({"relatorio": "Falar com fulano@exemplo.com"}, "relatorio"),
        ({"suspensao": "OUTRA"}, "suspensao"),
    ],
)
def test_registrar_recusa(api, vila, mudanca, campo):
    corpo = {"parceiro": "Parceiro Exemplo", "municipios": [vila.pk], **mudanca}
    assert campo in _erros(api.post(URL, corpo, format="json"))
    assert not VisitaExpedicao.objects.exists()


@pytest.mark.parametrize(
    "mudanca",
    [{"nome": ""}, {"cargo": ""}, {"nome": "Fulano 000.000.000-00"}, {"cargo": "a@b.com"}, {"funcao": "85999990000"}],
)
def test_visitante_exige_nome_e_cargo_e_recusa_contato(api, vila, mudanca):
    corpo = {"parceiro": "P", "municipios": [vila.pk], "visitantes": [_visitante(vila, **mudanca)]}
    assert "visitantes" in _erros(api.post(URL, corpo, format="json"))
    assert not VisitaExpedicao.objects.exists()


def test_visitante_so_de_municipio_da_visita(api, vila, serra):
    corpo = {"parceiro": "P", "municipios": [vila.pk], "visitantes": [_visitante(serra)]}
    assert "visitantes" in _erros(api.post(URL, corpo, format="json"))


# ---------------------------------------------------------------------------- Corrigir


def test_corrigir_troca_municipios_e_visitantes(api, vila, serra):
    visita = _criar(api, vila, visitantes=[_visitante(vila)])

    # Sair com o município leva junto os visitantes dele: sem a lista nova, recusa.
    assert "visitantes" in _erros(_patch(api, visita, municipios=[serra.pk]))
    resposta = _patch(api, visita, municipios=[serra.pk], visitantes=[_visitante(serra)], data=_dia(5))

    assert resposta.status_code == 200, resposta.data
    corpo = resposta.json()
    assert [m["municipio"] for m in corpo["municipios"]] == [serra.pk]
    assert [v["municipio"] for v in corpo["visitantes"]] == [serra.pk]
    assert corpo["data"] == _dia(5)


@pytest.mark.parametrize("falta", ["nome", "cargo", "municipio"])
def test_corrigir_visitante_exige_os_mesmos_campos_do_registro(api, vila, falta):
    """No PATCH o DRF não cobra campo obrigatório de item aninhado."""
    visita = _criar(api, vila, visitantes=[_visitante(vila)])
    incompleto = {k: v for k, v in _visitante(vila).items() if k != falta}

    assert "visitantes" in _erros(_patch(api, visita, visitantes=[incompleto]))
    assert list(VisitaExpedicao.objects.get().visitantes.values_list("nome", flat=True)) == [NOME]


def test_corrigir_a_data_nao_vence_os_nomes(api, vila):
    """Ano digitado errado: a tarefa da madrugada apagaria os nomes, sem volta."""
    visita = _criar(api, vila, data=_dia(5), visitantes=[_visitante(vila)])

    assert "data" in _erros(_patch(api, visita, data=_dia(-365)))
    assert _patch(api, visita, data=_dia(-364)).status_code == 200
    # Sem nomes guardados, a data antiga vale.
    assert _patch(api, visita, data=_dia(-365), visitantes=[]).status_code == 200
    assert _patch(api, visita, data=_dia(-400)).status_code == 200


def test_corrigir_tirar_a_data_de_visita_antiga_nao_vence_os_nomes(api, vila):
    visita = _criar(api, vila, data=_dia(5), visitantes=[_visitante(vila)])
    VisitaExpedicao.objects.update(created_at=timezone.now() - timedelta(days=400))

    assert "data" in _erros(_patch(api, visita, data=None))


def test_corrigir_sem_mudanca_nao_audita(api, vila, django_capture_on_commit_callbacks):
    visita = _criar(api, vila, visitantes=[_visitante(vila)])
    igual = {"parceiro": "Parceiro Exemplo", "municipios": [vila.pk], "visitantes": [_visitante(vila)], "colecoes": []}
    with django_capture_on_commit_callbacks(execute=True):
        assert _patch(api, visita, **igual).status_code == 200
    assert not AuditLog.objects.filter(model_name="VisitaExpedicao").exists()
    with django_capture_on_commit_callbacks(execute=True):
        assert _patch(api, visita, **{**igual, "parceiro": "Outro"}).status_code == 200
    assert AuditLog.objects.get(model_name="VisitaExpedicao").details["campos"] == ["parceiro"]


def test_nao_tira_municipio_com_resultado(api, vila, serra):
    visita = _realizada(api, vila, serra)
    assert _resultado(api, visita, vila, "EM_NEGOCIACAO").status_code == 200
    assert "municipios" in _erros(_patch(api, visita, municipios=[serra.pk]))
    assert _patch(api, visita, municipios=[vila.pk]).status_code == 200


def test_auditoria_nao_guarda_nome_nem_texto(api, vila, django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks(execute=True):
        visita = _criar(api, vila, visitantes=[_visitante(vila)])
        _patch(api, visita, relatorio="Texto do relatorio", parceiro="Outro Parceiro")
        _etapa(api, visita, 1)
    registros = json.dumps(list(AuditLog.objects.values_list("details", flat=True)), default=str)
    assert AuditLog.objects.filter(model_name="VisitaExpedicao").count() == 3
    for texto in (NOME, "Texto do relatorio", "Outro Parceiro", "Parceiro Exemplo"):
        assert texto not in registros


# ---------------------------------------------------------------------------- Etapas


def test_etapas_marcam_e_desmarcam_em_qualquer_ordem(api, vila):
    visita = _criar(api, vila)
    assert _etapa(api, visita, 3).status_code == 200
    corpo = _etapa(api, visita, 1, _dia(-2)).json()
    assert {e["numero"]: e["concluida_em"] for e in corpo["etapas"] if e["concluida_em"]} == {1: _dia(-2), 3: _dia()}
    assert corpo["etapa_atual"] == 2
    corpo = _etapa(api, visita, 1, None).json()
    assert corpo["etapa_atual"] == 1


@pytest.mark.parametrize("corpo", [{"numero": 0}, {"numero": 11}, {}, {"numero": 1, "concluida_em": "amanha"}])
def test_etapa_invalida(api, vila, corpo):
    visita = _criar(api, vila)
    if corpo.get("concluida_em") == "amanha":
        corpo = {**corpo, "concluida_em": _dia(1)}
    else:
        corpo = {"concluida_em": _dia(), **corpo}
    assert api.post(f"{URL}{visita['id']}/etapa/", corpo, format="json").status_code == 400


@pytest.mark.parametrize("data", [None, 1])
def test_visita_so_acontece_com_data_que_ja_chegou(api, vila, data):
    visita = _criar(api, vila, data=_dia(data) if data else None)
    assert "numero" in _erros(_etapa(api, visita, 9))
    assert _patch(api, visita, data=_dia()).status_code == 200
    assert _etapa(api, visita, 9).json()["situacao"] == "REALIZADA"


def test_relatorio_fecha_a_visita(api, vila):
    visita = _criar(api, vila, data=_dia(-3))
    assert "numero" in _erros(_etapa(api, visita, 10))  # antes da visita
    _etapa(api, visita, 9)
    assert "numero" in _erros(_etapa(api, visita, 10))  # sem o relatório
    _patch(api, visita, relatorio="A visita correu bem.")
    assert _etapa(api, visita, 10).json()["situacao"] == "CONCLUIDA"
    assert "relatorio" in _erros(_patch(api, visita, relatorio=""))
    assert "numero" in _erros(_etapa(api, visita, 9, None))


def test_visita_realizada_nao_perde_a_data_nem_e_suspensa(api, vila):
    visita = _realizada(api, vila)
    assert "data" in _erros(_patch(api, visita, data=None))
    assert "data" in _erros(_patch(api, visita, data=_dia(1)))
    assert "suspensao" in _erros(_patch(api, visita, suspensao="CANCELADA"))


def test_adiar_cancelar_e_retomar(api, vila):
    visita = _criar(api, vila, data=_dia(-1))
    assert _patch(api, visita, suspensao="ADIADA").json()["situacao"] == "ADIADA"
    assert _etapa(api, visita, 2).status_code == 200  # a preparação continua
    assert "numero" in _erros(_etapa(api, visita, 9))
    assert _patch(api, visita, suspensao="CANCELADA").json()["situacao"] == "CANCELADA"
    assert "numero" in _erros(_etapa(api, visita, 3))
    assert _patch(api, visita, suspensao="").json()["situacao"] == "EM_PREPARACAO"


# ---------------------------------------------------------------------------- Resultado e boletim


def test_resultado_regras(api, vila, serra):
    antes_da_visita = _criar(api, vila)
    assert "resultado" in _erros(_resultado(api, antes_da_visita, vila, "EM_NEGOCIACAO"))

    visita = _realizada(api, vila, dias=-10)
    assert "municipio" in _erros(_resultado(api, visita, serra, "EM_NEGOCIACAO"))
    assert "resultado_em" in _erros(_resultado(api, visita, vila, "FECHADO"))
    assert "resultado_em" in _erros(_resultado(api, visita, vila, "FECHADO", _dia(1)))
    assert "resultado_em" in _erros(_resultado(api, visita, vila, "FECHADO", _dia(-11)))
    (linha,) = _resultado(api, visita, vila, "FECHADO", _dia(-5)).json()["municipios"]
    assert (linha["resultado"], linha["resultado_em"]) == ("FECHADO", _dia(-5))
    assert "data" in _erros(_patch(api, visita, data=_dia(-4)))  # a visita passaria para depois do contrato
    assert "numero" in _erros(_etapa(api, visita, 9, None))
    (linha,) = _resultado(api, visita, vila, "NAO_FECHOU", _dia(-5)).json()["municipios"]
    assert (linha["resultado"], linha["resultado_em"]) == ("NAO_FECHOU", None)


def test_boletim_conta_so_o_que_fechou_em_ate_um_ano(api):
    muns = [MunicipioFactory(nome=f"Modelo {n}", uf="CE") for n in range(5)]
    # 11/06/2025 → prazo 11/06/2026; "hoje" é 21/12/2026.
    with patch("django.utils.timezone.now", return_value=datetime(2026, 12, 21, 15, tzinfo=fuso.utc)):
        visita = _criar(api, *muns, data="2025-06-11")
        assert _etapa(api, visita, 9, "2025-06-11").status_code == 200
        _resultado(api, visita, muns[0], "FECHADO", "2026-06-11")
        _resultado(api, visita, muns[1], "FECHADO", "2026-06-12")
        _resultado(api, visita, muns[2], "EM_NEGOCIACAO")
        _resultado(api, visita, muns[3], "NAO_FECHOU")
        _criar(api, muns[0], data="2025-07-01")  # não aconteceu: fora do boletim
        outro_ano = _criar(api, muns[0], data="2026-02-01")
        _etapa(api, outro_ano, 9)

        corpo = api.get(f"{URL}boletim/?ano=2025").json()
        padrao = api.get(f"{URL}boletim/").json()

    contagem = {
        "municipios": 5,
        "fechados": 1,
        "fechados_depois": 1,
        "em_negociacao": 1,
        "nao_fecharam": 1,
        "sem_resultado": 1,
        "conversao": 20,
    }
    (linha,) = corpo["visitas"]
    assert {campo: linha[campo] for campo in contagem} == contagem
    assert linha["apuracao_ate"] == "2026-06-11"
    assert corpo["total"] == {"visitas": 1, **contagem}
    assert (padrao["ano"], padrao["total"]["visitas"]) == (2026, 1)


def test_boletim_vazio_e_ano_invalido(api):
    corpo = api.get(f"{URL}boletim/?ano=2024").json()
    assert corpo["visitas"] == []
    assert corpo["total"]["conversao"] is None
    for ano in ("abc", "1999", "99999"):
        assert api.get(f"{URL}boletim/?ano={ano}").status_code == 400


# ---------------------------------------------------------------------------- Listar


def test_lista_ordem_e_consultas_constantes(api, vila, serra):
    antiga = _criar(api, vila, data=_dia(-30), visitantes=[_visitante(vila)])
    with CaptureQueriesContext(connection) as uma:
        assert len(api.get(URL).json()) == 1
    nova = _criar(api, vila, serra, data=_dia(10), visitantes=[_visitante(serra), _visitante(vila)])
    sem_data = _criar(api, serra)
    with CaptureQueriesContext(connection) as tres:
        corpo = api.get(URL).json()
    assert [v["id"] for v in corpo] == [sem_data["id"], nova["id"], antiga["id"]]
    assert [v["total_visitantes"] for v in corpo] == [0, 2, 1]
    assert len(tres) == len(uma)
    assert "visitantes" not in corpo[0]  # a lista não leva nomes


def test_parceiros_ja_usados(api, vila):
    for nome in ("Beta", "Alfa", "Beta"):
        _criar(api, vila, parceiro=nome)
    assert api.get(f"{URL}parceiros/").json() == ["Alfa", "Beta"]


# ---------------------------------------------------------------------------- Dado pessoal


def test_quem_so_le_nao_recebe_o_nome(api, leitor, vila):
    visita = _criar(api, vila, visitantes=[_visitante(vila)])
    resposta = leitor.get(f"{URL}{visita['id']}/")
    assert resposta.status_code == 200
    (visitante,) = resposta.json()["visitantes"]
    assert "nome" not in visitante
    assert visitante["cargo"] == "Secretaria de Educacao"
    assert NOME not in resposta.content.decode()


def test_nome_some_um_ano_depois_da_visita(api, vila):
    no_limite = _criar(api, vila, data=_dia(-364), visitantes=[_visitante(vila)])
    vencida = _criar(api, vila, data=_dia(-364), visitantes=[_visitante(vila)])
    VisitaExpedicao.objects.filter(pk=vencida["id"]).update(data=timezone.localdate() - timedelta(days=365))
    sem_data = _criar(api, vila, visitantes=[_visitante(vila)])
    sem_data_antiga = _criar(api, vila, visitantes=[_visitante(vila)])
    VisitaExpedicao.objects.filter(pk=sem_data_antiga["id"]).update(created_at=timezone.now() - timedelta(days=366))

    assert apagar_nomes_de_visitantes() == {"apagados": 2}
    assert apagar_nomes_de_visitantes() == {"apagados": 0}

    def visitante(visita):
        return api.get(f"{URL}{visita['id']}/").json()["visitantes"][0]

    assert visitante(no_limite)["nome"] == visitante(sem_data)["nome"] == NOME
    for visita in (vencida, sem_data_antiga):
        assert (visitante(visita)["nome"], visitante(visita)["cargo"]) == ("", "Secretaria de Educacao")


def test_nao_entra_nome_em_visita_de_mais_de_um_ano(api, vila):
    corpo = {"parceiro": "P", "municipios": [vila.pk], "data": _dia(-365), "visitantes": [_visitante(vila)]}
    assert "visitantes" in _erros(api.post(URL, corpo, format="json"))
    assert api.post(URL, {**corpo, "visitantes": []}, format="json").status_code == 201


def test_a_limpeza_dos_nomes_esta_agendada():
    tarefas = [item["task"] for item in settings.CELERY_BEAT_SCHEDULE.values()]
    assert "apps.core.tasks.apagar_nomes_de_visitantes" in tarefas
