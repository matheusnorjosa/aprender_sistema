"""
Virada de ano, PR 2 de 7: as leituras de evento que chegam à Diretoria (e ao DAT) fora das telas de evento.

Duas leituras de `Solicitacao` ficavam fora da guarda: o histórico do município (Relacionamento) e a população do
ranking de formadores (`ocupacoes_aprovadas`). A Diretoria não é do histórico (só o superusuário e o DAT são), então ela não
pode ver por aí o evento de 2026.

- `/api/relacionamento/municipios/<id>/`: os eventos e a linha do tempo sem o evento de histórico;
- `/api/metrics/team/formadores/`: o ranking conta só os eventos que a pessoa vê;
- sem usuário (a Grade, até o PR 3, e a máquina), `ocupacoes_aprovadas` e `horas_formacao` não filtram: é o de hoje;
- desligado, o DAT e o superusuário: o de hoje.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportOptionalMemberAccess=false, reportArgumentType=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false

from __future__ import annotations

from datetime import date
from typing import Any

from django.core.cache import cache
from rest_framework.test import APIClient

import pytest

from apps.core.models import Participation
from apps.core.services.horas_formacao import horas_formacao, ocupacoes_aprovadas
from apps.core.tests.factories import (
    MunicipioFactory,
    ProjetoFactory,
    SolicitacaoFactory,
    UsuarioFactory,
    com_pacote_da_diretoria,
    com_pacote_do_dat,
)
from apps.core.tests.virada_apoio import em, hoje
from apps.core.tests.virada_eventos_apoio import desligar, ligar

pytestmark = pytest.mark.django_db

HOJE = (2027, 2, 15)
DE, ATE = date(2026, 1, 1), date(2027, 2, 15)


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


class Mundo:
    """Um município com um evento de 2026 (histórico) e um de março de 2027, e um formador nos dois."""

    def __init__(self) -> None:
        self.municipio = MunicipioFactory()
        self.projeto = ProjetoFactory()
        self.formador = UsuarioFactory()
        self.antigo = self._evento(em(2026, 12, 10, 9), em(2026, 12, 10, 11))
        self.atual = self._evento(em(2027, 2, 10, 9), em(2027, 2, 10, 11))

    def _evento(self, inicio, fim):
        evento = SolicitacaoFactory(
            municipio=self.municipio, projeto=self.projeto, inicio=inicio, fim=fim, status="aprovado"
        )
        Participation.objects.create(solicitacao=evento, usuario=self.formador, role="FORMADOR")
        return evento


@pytest.fixture
def mundo() -> Mundo:
    return Mundo()


def _cliente(usuario) -> APIClient:
    api = APIClient()
    api.force_authenticate(usuario)
    return api


@pytest.fixture
def diretoria() -> Any:
    usuario = UsuarioFactory()
    com_pacote_da_diretoria(usuario)
    return usuario


@pytest.fixture
def dat() -> Any:
    usuario = UsuarioFactory()
    com_pacote_do_dat(usuario)
    return usuario


class TestHistoricoDoMunicipio:
    def _ids(self, usuario, mundo) -> tuple[set[int], int]:
        resposta = _cliente(usuario).get(f"/api/relacionamento/municipios/{mundo.municipio.pk}/")
        assert resposta.status_code == 200, resposta.data
        eventos = {e["id"] for e in resposta.data["eventos"]}
        return eventos, sum(1 for item in resposta.data["linha_do_tempo"] if item["tipo"] == "evento")

    def test_a_diretoria_nao_ve_o_evento_de_historico(self, mundo, diretoria, settings):
        with hoje(*HOJE):
            desligar(settings)
            antes, no_tempo_antes = self._ids(diretoria, mundo)
            ligar(settings)
            depois, no_tempo_depois = self._ids(diretoria, mundo)
        assert antes == {mundo.antigo.id, mundo.atual.id} and no_tempo_antes == 2, "desligado é o de hoje"
        assert depois == {mundo.atual.id}
        assert no_tempo_depois == 1, "a linha do tempo sai do mesmo filtro"

    def test_o_superusuario_ve_tudo(self, mundo, settings):
        """(O DAT não tem a tela do Relacionamento; quem é do histórico e a tem é o superusuário.)"""
        ligar(settings)
        with hoje(*HOJE):
            eventos, no_tempo = self._ids(UsuarioFactory(superuser=True), mundo)
        assert eventos == {mundo.antigo.id, mundo.atual.id} and no_tempo == 2


class TestRankingDeFormadores:
    def _linha_do_formador(self, usuario, mundo) -> dict[str, Any] | None:
        resposta = _cliente(usuario).get("/api/metrics/team/formadores/", {"days": 900})
        assert resposta.status_code == 200, resposta.data
        achados = [f for f in resposta.data["formadores"] if f["id"] == mundo.formador.id]
        return achados[0] if achados else None

    def _eventos_do_formador(self, usuario, mundo) -> int | None:
        linha = self._linha_do_formador(usuario, mundo)
        return linha["eventos"] if linha else None

    def test_a_diretoria_conta_so_os_eventos_que_ve(self, mundo, diretoria, settings):
        with hoje(*HOJE):
            desligar(settings)
            antes = self._eventos_do_formador(diretoria, mundo)
            ligar(settings)
            depois = self._eventos_do_formador(diretoria, mundo)
        assert antes == 2, "desligado é o de hoje"
        assert depois == 1

    def test_o_dat_conta_tudo(self, mundo, dat, settings):
        ligar(settings)
        with hoje(*HOJE):
            assert self._eventos_do_formador(dat, mundo) == 2

    def test_a_diretoria_soma_so_as_horas_dos_eventos_que_ve(self, mundo, diretoria, dat, settings):
        """Os dois eventos têm 2 h. As horas saem de `horas_formacao`, que também recebe quem lê: não basta contar certo."""
        with hoje(*HOJE):
            desligar(settings)
            antes = self._linha_do_formador(diretoria, mundo)
            ligar(settings)
            depois = self._linha_do_formador(diretoria, mundo)
            do_dat = self._linha_do_formador(dat, mundo)
        assert antes["horas_trabalhadas"] == 4.0, "desligado é o de hoje"
        assert depois["horas_trabalhadas"] == 2.0
        assert do_dat["horas_trabalhadas"] == 4.0


class TestOcupacoesSemUsuario:
    """Sem `para`, a população da CH é a de hoje (a Grade e a máquina; a Grade passa o usuário no PR 3)."""

    def test_sem_usuario_nao_filtra_mesmo_ligado(self, mundo, settings):
        ligar(settings)
        with hoje(*HOJE):
            todas = ocupacoes_aprovadas(de=DE, ate=ATE)
            horas = horas_formacao([mundo.formador.id], de=DE, ate=ATE)
        assert {sol for (_uid, sol) in todas} == {mundo.antigo.id, mundo.atual.id}
        assert horas[mundo.formador.id].total == 4.0

    def test_com_o_usuario_que_nao_e_do_historico_so_o_corrente(self, mundo, diretoria, settings):
        ligar(settings)
        with hoje(*HOJE):
            vistas = ocupacoes_aprovadas(de=DE, ate=ATE, para=diretoria)
            horas = horas_formacao([mundo.formador.id], de=DE, ate=ATE, para=diretoria)
        assert {sol for (_uid, sol) in vistas} == {mundo.atual.id}
        assert horas[mundo.formador.id].total == 2.0

    def test_o_coordenador_que_acompanha_tambem_passa_pelo_filtro(self, mundo, diretoria, settings):
        coordenador = UsuarioFactory()
        for evento in (mundo.antigo, mundo.atual):
            evento.coordenador = coordenador
            evento.coordenador_acompanha = True
            evento.save()
        ligar(settings)
        with hoje(*HOJE):
            vistas = ocupacoes_aprovadas(de=DE, ate=ATE, usuario_ids=[coordenador.id], para=diretoria)
        assert {sol for (_uid, sol) in vistas} == {mundo.atual.id}
