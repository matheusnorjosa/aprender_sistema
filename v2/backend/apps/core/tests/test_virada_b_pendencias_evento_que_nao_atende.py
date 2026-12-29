"""
Virada de ano, ajustes B (R2-1 da rodada 2 do #2507): o evento REPROVADO, ou cancelado na agenda, NÃO atende a compra.

O `status__in=["pendente", "aprovado"]` e o `exclude(cancelado_confirmado_q())` da pendência de compra
(`/api/dat/compras-materiais/pendencias/`) eram herdados da `main` e nenhum teste os travava nas duas contas da virada: a do evento do
corrente (`eventos_do_corrente`) e a do evento de qualquer ano (`eventos_de_qualquer_ano`, que atende a compra de histórico e a sem ano).
Tirar o filtro de qualquer uma das duas dava "com evento" a quem só tem evento reprovado, e a suíte ficava verde.

Cada compra tem SÓ um evento reprovado (ou cancelado) do mesmo município e projeto, e continua PENDENTE para o Controle e para o DAT, no
interruptor desligado e nos dois estados da chave de reserva. A compra de histórico só aparece a quem a vê (e a todos com o interruptor
desligado, que não filtra). Hoje, nos testes, é 15/02/2027 (corte padrão 01/02): 2025 e 2026 são histórico.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportArgumentType=false

from __future__ import annotations

from typing import Any

from django.core.cache import cache

import pytest

from apps.core.models import Municipio
from apps.core.tests.factories import MunicipioFactory, ProjetoFactory, SolicitacaoFactory, liberar_par
from apps.core.tests.virada_apoio import abrir_o_historico, em, fechar_o_historico, gravar_config, hoje
from apps.core.tests.virada_dat_apoio import URL_COMPRAS, Pessoas, cliente, pessoas

pytestmark = pytest.mark.django_db

URL_PENDENCIAS = f"{URL_COMPRAS}pendencias/"

# (ano de uso da compra, ano do evento que NÃO atende)
CASOS = {"corrente": (2027, 2027), "historico": (2025, 2025), "sem_ano": (None, 2027)}

MOTIVOS: dict[str, dict[str, Any]] = {
    "reprovado": {"status": "reprovado"},
    "cancelado_na_agenda": {"status": "aprovado", "cancelado_na_agenda": True, "gcal_status": "PUBLISHED"},
}


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture(autouse=True)
def _relogio():
    with hoje(2027, 2, 15):
        yield


@pytest.fixture
def gente() -> Pessoas:
    return pessoas()


@pytest.fixture(params=["mestre_desligado", "campo_ativo_desligado", "fechada", "aberta"])
def estado(request, settings) -> str:
    if request.param != "mestre_desligado":
        settings.VIRADA_DE_ANO_ATIVA = True
        if request.param == "campo_ativo_desligado":
            gravar_config(ativo=False)
        elif request.param == "fechada":
            fechar_o_historico()
        else:
            abrir_o_historico()
    return request.param


def _municipios_com_so_um_evento_que_nao_atende(motivo: str) -> dict[str, Municipio]:
    projeto = ProjetoFactory()
    municipios: dict[str, Municipio] = {}
    for caso, (ano_da_compra, ano_do_evento) in CASOS.items():
        municipio = MunicipioFactory()
        liberar_par(municipio, projeto, ano_uso=ano_da_compra)
        inicio = em(ano_do_evento, 3, 10, 9)
        SolicitacaoFactory(
            municipio=municipio, projeto=projeto, inicio=inicio, fim=inicio.replace(hour=11), **MOTIVOS[motivo]
        )
        municipios[caso] = municipio
    return municipios


def _pendentes(usuario) -> set[str]:
    resposta = cliente(usuario).get(URL_PENDENCIAS)
    assert resposta.status_code == 200, resposta.content
    return {linha["municipio"] for linha in resposta.json()["pendentes"]}


def _quem_ve_a_compra_de_historico(estado: str, persona: str) -> bool:
    if estado in ("mestre_desligado", "campo_ativo_desligado"):
        return True  # o interruptor desligado não filtra ninguém
    return estado == "aberta" and persona != "controle"


@pytest.mark.parametrize("motivo", sorted(MOTIVOS))
@pytest.mark.parametrize("persona", ["superusuario", "dat", "controle"])
def test_o_evento_reprovado_ou_cancelado_nao_atende_a_compra(estado, gente, motivo, persona):
    municipios = _municipios_com_so_um_evento_que_nao_atende(motivo)
    esperados = {municipios["corrente"].nome, municipios["sem_ano"].nome}
    if _quem_ve_a_compra_de_historico(estado, persona):
        esperados.add(municipios["historico"].nome)
    assert _pendentes(getattr(gente, persona)) == esperados


@pytest.mark.parametrize("persona", ["superusuario", "dat", "controle"])
def test_o_controle_do_teste_o_evento_aprovado_atende_a_compra(estado, gente, persona):
    """Controle negativo: com o MESMO desenho, o evento aprovado atende, então os pares saem da lista (a conta mede o status)."""
    projeto = ProjetoFactory()
    for ano_da_compra, ano_do_evento in CASOS.values():
        municipio = MunicipioFactory()
        liberar_par(municipio, projeto, ano_uso=ano_da_compra)
        inicio = em(ano_do_evento, 3, 10, 9)
        SolicitacaoFactory(
            municipio=municipio, projeto=projeto, inicio=inicio, fim=inicio.replace(hour=11), status="aprovado"
        )
    assert _pendentes(getattr(gente, persona)) == set()


# --- a decisão por par, pura (R2-12: mora em `services/compra_pendencias.py`) -----------------------------------------------


@pytest.mark.parametrize(
    ("do_corrente", "compras_do_corrente", "de_qualquer_ano", "esperado"),
    [
        (True, 1, True, True),  # o evento do corrente atende o par com compra do corrente
        (False, 1, True, False),  # só o evento de histórico: não atende a compra do corrente
        (False, 2, False, False),
        (False, 0, True, True),  # par só com compra de histórico ou sem ano: evento de qualquer ano atende
        (False, 0, False, False),  # e sem evento nenhum fica pendente
        (
            True,
            0,
            False,
            True,
        ),  # o evento do corrente é também de qualquer ano (a consulta nunca devolve isto, mas a regra o diz)
    ],
)
def test_a_decisao_por_par(do_corrente, compras_do_corrente, de_qualquer_ano, esperado):
    from apps.core.services.compra_pendencias import marcar_pares_com_evento, par_atendido_por_evento

    assert (
        par_atendido_por_evento(
            evento_do_corrente=do_corrente,
            compras_do_corrente=compras_do_corrente,
            evento_de_qualquer_ano=de_qualquer_ano,
        )
        is esperado
    )
    par = {
        "evento_do_corrente": do_corrente,
        "compras_do_corrente": compras_do_corrente,
        "evento_de_qualquer_ano": de_qualquer_ano,
    }
    marcar_pares_com_evento([par])
    assert par["possui_evento"] is esperado
