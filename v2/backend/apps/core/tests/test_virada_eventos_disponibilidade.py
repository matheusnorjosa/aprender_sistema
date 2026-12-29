"""
Virada de ano, PR 2 de 7: a checagem de agenda (`check-many` e `check`) e o evento de histórico.

O choque de horário (RD-01) lê todos os anos, e continua barrando. O que muda é o que a resposta CONTA sobre o evento
de histórico para quem não é do histórico (só o superusuário e o DAT são): sem `#id`, sem projeto, sem cidade e sem
`ref_id`, só "já há compromisso nesse horário". Senão, varrer datas de 2026 listaria os eventos do ano que some.

- os três códigos que citam um evento (X sobreposição, D folga de deslocamento, C aviso de choque) vêm mascarados;
- o aviso (C) guarda a `chave`, senão `confirmar_alertas` quebra, e perde o `caso` (online ou mesma cidade do evento escondido);
- desligado, superusuário e DAT: a resposta é a de hoje, com o detalhe;
- o evento corrente continua com o detalhe de sempre;
- `exclude_solicitacao_id` de um evento de histórico não o tira do choque (senão viraria um oráculo de ids).

Ajustes A (R1 e N1 do #2501): uma janela de histórico (dezembro de 2026) já não chega ao choque, é recusada com 400 (ver
`test_virada_check_recusa.py`). A máscara vale para as janelas que a pessoa PODE gravar e que batem num evento de histórico
que ocupa o corrente: o evento de 28/12/2026 a 05/01/2027 contra uma janela de janeiro.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportOptionalMemberAccess=false, reportArgumentType=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false

from __future__ import annotations

from datetime import timedelta
from typing import Any

from django.core.cache import cache

import pytest

from apps.core.models import Participation
from apps.core.tests.virada_apoio import em, hoje
from apps.core.tests.virada_eventos_apoio import (
    ATUAL,
    DEZEMBRO,
    HOJE,
    Cenario,
    cliente,
    desligar,
    ligar,
)

pytestmark = pytest.mark.django_db

QUEM_CONSULTA = ["controle", "gerente", "gerente_superintendencia", "coordenadora"]
URL = "/api/availability/check-many/"
# O evento de histórico que ocupa janeiro (começa em 28/12/2026 e acaba em 05/01/2027) e a janela de janeiro que bate nele:
# a pessoa pode gravar a janela (é do corrente), e o choque segue inteiro, só mascarado.
LONGO = (em(2026, 12, 28, 9), em(2027, 1, 5, 18))
JANEIRO = (em(2027, 1, 2, 10), em(2027, 1, 2, 12))


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def cenario() -> Cenario:
    return Cenario()


def _ocupar(cenario: Cenario, evento) -> Any:
    """O formador participa do evento aprovado: a agenda dele fica ocupada naquele horário."""
    formador = cenario.personas["formador"]
    Participation.objects.create(solicitacao=evento, usuario=formador, role="FORMADOR")
    return formador


def _longo(cenario: Cenario, status: str = "aprovado") -> Any:
    """O evento de histórico que ocupa janeiro, com o formador nele."""
    evento = cenario.evento(cenario.autor, LONGO, status, cenario.projeto_super)
    _ocupar(cenario, evento)
    return evento


def _consulta(formador, quando=JANEIRO, **extra: Any) -> dict[str, Any]:
    return {"usuarios_ids": [formador.id], "inicio": quando[0].isoformat(), "fim": quando[1].isoformat(), **extra}


def _citados(item: dict[str, Any]) -> str:
    return str(item)


def _nao_cita(item: dict[str, Any], evento, cenario: Cenario) -> None:
    texto = _citados(item)
    assert f"#{evento.id}" not in texto
    assert cenario.municipio.nome not in texto
    assert cenario.projeto_super.nome not in texto
    assert item.get("ref_id") is None
    assert "caso" not in item, "o `caso` (online ou mesma cidade) também é dado do evento escondido"


class TestCheckMany:
    @pytest.mark.parametrize("persona", QUEM_CONSULTA)
    def test_a_sobreposicao_com_o_historico_continua_barrando_sem_citar_o_evento(self, cenario, settings, persona):
        evento = _longo(cenario)
        formador = cenario.personas["formador"]
        api = cliente(cenario.personas[persona])
        with hoje(*HOJE):
            desligar(settings)
            antes = api.post(URL, _consulta(formador), format="json")
            ligar(settings)
            depois = api.post(URL, _consulta(formador), format="json")
        assert antes.status_code == depois.status_code == 200, depois.data
        assert antes.data["results"][0]["ok"] is False
        assert f"#{evento.id}" in str(antes.data), "desligado é o de hoje: com o detalhe"
        resultado = depois.data["results"][0]
        assert resultado["ok"] is False
        assert [c["code"] for c in resultado["conflicts"]] == [c["code"] for c in antes.data["results"][0]["conflicts"]]
        for conflito in resultado["conflicts"]:
            _nao_cita(conflito, evento, cenario)
            assert "compromisso" in conflito["detail"]

    def test_a_folga_de_deslocamento_com_o_historico_tambem_nao_cita_o_evento(self, cenario, settings):
        """Código D: o evento de histórico logo antes do horário consultado, em outra cidade."""
        evento = _longo(cenario)
        formador = cenario.personas["formador"]
        api = cliente(cenario.personas["controle"])
        depois_do_evento = (LONGO[1] + timedelta(minutes=5), LONGO[1] + timedelta(hours=2))
        with hoje(*HOJE):
            desligar(settings)
            antes = api.post(URL, _consulta(formador, depois_do_evento), format="json")
            ligar(settings)
            depois = api.post(URL, _consulta(formador, depois_do_evento), format="json")
        codigos = [c["code"] for c in antes.data["results"][0]["conflicts"]]
        assert codigos == ["D"], antes.data
        assert f"#{evento.id}" in str(antes.data)
        resultado = depois.data["results"][0]
        assert resultado["ok"] is False
        assert [c["code"] for c in resultado["conflicts"]] == ["D"]
        _nao_cita(resultado["conflicts"][0], evento, cenario)

    def test_o_aviso_de_choque_nao_cita_o_evento_e_guarda_a_chave(self, cenario, settings):
        """Código C: mesma cidade, projetos sem nada em comum. O aviso só pede confirmação, mas também diz o evento."""
        evento = _longo(cenario)
        formador = cenario.personas["formador"]
        api = cliente(cenario.personas["controle"])
        corpo = _consulta(formador, municipio_id=cenario.municipio.id, projetos_ids=[cenario.projeto_a.id])
        with hoje(*HOJE):
            desligar(settings)
            antes = api.post(URL, corpo, format="json")
            ligar(settings)
            depois = api.post(URL, corpo, format="json")
        (aviso_antes,) = antes.data["results"][0]["warnings"]
        assert aviso_antes["code"] == "C" and f"#{evento.id}" in str(aviso_antes), antes.data
        assert aviso_antes["caso"] == "mesma_cidade", "desligado é o de hoje: o aviso diz o caso"
        (aviso,) = depois.data["results"][0]["warnings"]
        assert aviso["code"] == "C"
        assert aviso["chave"] == aviso_antes["chave"], "a chave segue valendo para `confirmar_alertas`"
        _nao_cita(aviso, evento, cenario)

    def test_o_pendente_de_2026_nao_aparece_nem_como_oculto(self, cenario, settings):
        """O pendente de 2026 que ocupa janeiro não sai nem como `oculto`: o intervalo exato dele é dado do histórico (R1 do
        #2501; antes saía só com o horário e `oculto`). O pendente CORRENTE que o escopo esconde segue como `oculto`
        (`test_virada_check_recusa.py`)."""
        pendente = _longo(cenario, "pendente")
        formador = cenario.personas["formador"]
        api = cliente(cenario.personas["controle"])
        ligar(settings)
        with hoje(*HOJE):
            resposta = api.post(URL, _consulta(formador), format="json")
        assert resposta.status_code == 200, resposta.data
        assert resposta.data["results"][0]["pendentes"] == []
        assert f"#{pendente.id}" not in str(resposta.data)

    @pytest.mark.parametrize("persona", ["superusuario", "dat"])
    def test_quem_e_do_historico_ve_o_detalhe(self, cenario, settings, persona):
        eventos = cenario.eventos("controle")
        formador = _ocupar(cenario, eventos["dez_aprovado"])
        api = cliente(cenario.personas[persona])
        ligar(settings)
        with hoje(*HOJE):
            resposta = api.post(URL, _consulta(formador, DEZEMBRO), format="json")
        (conflito,) = resposta.data["results"][0]["conflicts"]
        assert f"#{eventos['dez_aprovado'].id}" in conflito["detail"]
        assert conflito["ref_id"] == eventos["dez_aprovado"].id

    def test_o_evento_corrente_segue_com_o_detalhe(self, cenario, settings):
        eventos = cenario.eventos("controle")
        formador = _ocupar(cenario, eventos["atual_aprovado"])
        api = cliente(cenario.personas["controle"])
        ligar(settings)
        with hoje(*HOJE):
            resposta = api.post(URL, _consulta(formador, ATUAL), format="json")
        (conflito,) = resposta.data["results"][0]["conflicts"]
        assert f"#{eventos['atual_aprovado'].id}" in conflito["detail"]
        assert conflito["ref_id"] == eventos["atual_aprovado"].id

    def test_excluir_um_evento_de_historico_nao_o_tira_do_choque(self, cenario, settings):
        """`exclude_solicitacao_id` de um id que a pessoa não vê é ignorado: senão `ok` virar `true` entregaria o id."""
        evento = _longo(cenario)
        formador = cenario.personas["formador"]
        api = cliente(cenario.personas["controle"])
        corpo = _consulta(formador, exclude_solicitacao_id=evento.id)
        with hoje(*HOJE):
            desligar(settings)
            antes = api.post(URL, corpo, format="json")
            ligar(settings)
            depois = api.post(URL, corpo, format="json")
        assert antes.data["results"][0]["ok"] is True, "desligado é o de hoje: o evento sai do choque"
        assert depois.data["results"][0]["ok"] is False


class TestCheckSimples:
    """`GET /api/availability/check/`: o mesmo resultado, a mesma máscara."""

    def test_nao_cita_o_evento_de_historico(self, cenario, settings):
        evento = _longo(cenario)
        formador = cenario.personas["formador"]
        api = cliente(cenario.personas["controle"])
        url = (
            f"/api/availability/check/?usuario_id={formador.id}"
            f"&inicio={JANEIRO[0].isoformat().replace('+', '%2B')}&fim={JANEIRO[1].isoformat().replace('+', '%2B')}"
        )
        with hoje(*HOJE):
            desligar(settings)
            antes = api.get(url)
            ligar(settings)
            depois = api.get(url)
        assert antes.status_code == depois.status_code == 200, depois.data
        assert f"#{evento.id}" in str(antes.data)
        assert depois.data["ok"] is False
        for conflito in depois.data["conflicts"]:
            _nao_cita(conflito, evento, cenario)
