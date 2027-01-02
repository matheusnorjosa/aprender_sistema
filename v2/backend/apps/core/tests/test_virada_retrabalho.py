"""
Virada de ano, PR 5b de 7: a taxa de retrabalho do painel de qualidade (`/api/metrics/team/quality/`) conta só o que quem lê
enxerga, no numerador e no denominador (decisão de Matheus, 23/12/2026, #2458).

O cenário é o do achado F1 da revisão do #2500: 4 eventos de 2027 criados na janela, 3 deles editados, e mais 5 eventos de
dezembro de 2026 (histórico) editados. Sem a regra o numerador conta os 8 (200%); com ela a Diretoria vê 3 de 4 (75%). O DAT e o
superusuário seguem vendo tudo (8 de 4) quando a chave de reserva está ligada e, desligada, recebem o que a Diretoria recebe.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false

from __future__ import annotations

from typing import NamedTuple

from django.core.cache import cache

import pytest

from apps.core.models import AuditLog, Solicitacao, Usuario
from apps.core.tests.factories import (
    MunicipioFactory,
    SolicitacaoFactory,
    UsuarioFactory,
    com_pacote_da_diretoria,
    com_pacote_do_dat,
)
from apps.core.tests.virada_5b_apoio import URL_QUALIDADE, cliente
from apps.core.tests.virada_apoio import em, fechar_o_historico, gravar_config, hoje

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture(autouse=True)
def _relogio():
    """10/02/2027: a janela de 30 dias começa em 11/01/2027, e o corte padrão (01/02) já passou."""
    with hoje(2027, 2, 10):
        yield


@pytest.fixture
def ligada(settings):
    settings.VIRADA_DE_ANO_ATIVA = True
    gravar_config(ativo=True, historico_liberada=True)


@pytest.fixture
def fechada(settings):
    settings.VIRADA_DE_ANO_ATIVA = True
    fechar_o_historico()


class Cenario(NamedTuple):
    atuais: list[Solicitacao]
    historicos: list[Solicitacao]
    superusuario: Usuario
    dat: Usuario
    diretoria: Usuario


def _evento(inicio, **extra) -> Solicitacao:
    """Um evento criado dentro da janela de 30 dias (o `auto_now_add` não segue a data simulada)."""
    evento = SolicitacaoFactory(municipio=MunicipioFactory(), inicio=inicio, fim=inicio.replace(hour=11), **extra)
    Solicitacao.objects.filter(pk=evento.pk).update(created_at=em(2027, 2, 1))
    return evento


def _linha(**campos) -> AuditLog:
    """Uma linha de trilha gravada dentro da janela de 30 dias."""
    linha = AuditLog.objects.create(model_name="Solicitacao", **campos)
    AuditLog.objects.filter(pk=linha.pk).update(created_at=em(2027, 2, 5))
    return linha


def _editou(evento: Solicitacao) -> None:
    _linha(action=AuditLog.Action.UPDATE, details={"solicitacao_id": evento.pk, "campos": ["local"]})


@pytest.fixture
def cenario() -> Cenario:
    atuais = [_evento(em(2027, 3, 10 + i, 9)) for i in range(4)]
    historicos = [_evento(em(2026, 12, 10 + i, 9)) for i in range(5)]
    # criados antes da janela de 30 dias: só a edição deles cai nela (o numerador conta o evento editado, o denominador o criado)
    Solicitacao.objects.filter(pk__in=[e.pk for e in historicos]).update(created_at=em(2026, 12, 1))
    for evento in atuais[:3] + historicos:
        _editou(evento)
    dat, diretoria = UsuarioFactory(), UsuarioFactory()
    com_pacote_do_dat(dat)
    com_pacote_da_diretoria(diretoria)
    return Cenario(atuais, historicos, UsuarioFactory(superuser=True), dat, diretoria)


def _taxa(usuario: Usuario) -> float:
    resposta = cliente(usuario).get(URL_QUALIDADE, {"days": 30})
    assert resposta.status_code == 200, resposta.content
    return resposta.json()["rework_rate"]


def test_o_cenario_sem_o_mecanismo_conta_os_oito_de_quatro(cenario):
    """O achado F1 existe já hoje (desligado): 8 de 4 = 200%. É o ponto de partida do que a regra muda."""
    assert _taxa(cenario.diretoria) == 200.0


def test_ligada_a_diretoria_ve_tres_de_quatro_e_quem_e_do_historico_segue_vendo_tudo(ligada, cenario):
    assert _taxa(cenario.diretoria) == 75.0
    assert _taxa(cenario.dat) == 200.0
    assert _taxa(cenario.superusuario) == 200.0


@pytest.mark.parametrize("persona", ["diretoria", "dat", "superusuario"])
def test_fechada_todos_recebem_o_que_a_diretoria_recebe(fechada, cenario, persona):
    assert _taxa(getattr(cenario, persona)) == 75.0


@pytest.mark.parametrize("estado", ["mestre_desligado", "campo_ativo_desligado"])
def test_desligado_a_taxa_e_a_de_sempre(settings, cenario, estado):
    if estado == "campo_ativo_desligado":
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=False)
    assert _taxa(cenario.diretoria) == 200.0


def test_ligada_a_linha_de_trilha_de_um_evento_apagado_do_corrente_continua_contando(ligada, cenario):
    """A trilha de um evento já apagado vale pelo retrato da exclusão: o do corrente conta (como no escopo da trilha)."""
    apagado = _evento(em(2027, 4, 1, 9))
    _editou(apagado)
    _linha(
        action=AuditLog.Action.DELETE,
        details={
            "solicitacao_data": {"id": apagado.pk, "inicio": apagado.inicio.isoformat(), "fim": apagado.fim.isoformat()}
        },
    )
    apagado.delete()
    assert _taxa(cenario.diretoria) == 100.0  # 4 de 4: o apagado de 2027 entra no numerador, não no denominador


def test_ligada_a_linha_de_trilha_sem_id_nao_conta_para_quem_nao_e_do_historico(ligada, cenario):
    """Linha UPDATE sem o id do evento (importador antigo): a falta de dado nega. O numerador não passa a contá-la."""
    _linha(action=AuditLog.Action.UPDATE, details={})
    assert _taxa(cenario.diretoria) == 75.0
    assert _taxa(cenario.superusuario) == 225.0  # 9 de 4: quem vê tudo conta como sempre


def test_ligada_na_carencia_ninguem_e_escondido(ligada, cenario):
    """Em 15/01/2027 (antes do corte) o ano anterior vale como corrente para todos: a Diretoria vê o mesmo que o superusuário."""
    with hoje(2027, 1, 15):
        assert _taxa(cenario.diretoria) == _taxa(cenario.superusuario) == 200.0
