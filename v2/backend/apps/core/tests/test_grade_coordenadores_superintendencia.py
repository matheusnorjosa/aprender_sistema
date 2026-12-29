"""
Grade Mensal da Superintendência: quem é Gerente ou Apoio nela e atua como formador aparece na
tabela de Coordenadores (decisão de produto, 14/12/2026).

Sem a opção "Participantes de projetos SUPER" na tela, essas pessoas não apareciam em tabela nenhuma:
a lista da gerência é pelo papel da lotação (FORMADOR ou COORDENADOR).
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportArgumentType=false

from __future__ import annotations

from datetime import date, datetime, timedelta
from itertools import count

from django.utils import timezone

import pytest

from apps.core.models import EquipeGerencia, Gerencia, Participation, Solicitacao
from apps.core.rbac.helpers import GERENCIA_APROVADORA_NOME
from apps.core.services.monthly_grid_service import build_monthly_grid
from apps.core.tests.factories import ProjetoFactory, SolicitacaoFactory, UsuarioFactory

pytestmark = pytest.mark.django_db

DIA = date(2026, 3, 10)
_SEQ = count(1)


@pytest.fixture
def superintendencia():
    return Gerencia.objects.get_or_create(
        nome=GERENCIA_APROVADORA_NOME,
        defaults={"nome_setor": "Super", "setor_canonico": "Superintendência", "ativo": True},
    )[0]


@pytest.fixture
def outra_gerencia():
    return Gerencia.objects.create(nome="G VIDAS GRADE", nome_setor="Vidas", setor_canonico="Vidas", ativo=True)


def _pessoa(*papeis: str, gerencia: Gerencia):
    n = next(_SEQ)
    pessoa = UsuarioFactory(username=f"grade_sup_{n}", email=f"grade_sup_{n}@example.invalid", first_name=f"P{n}")
    for papel in papeis:
        EquipeGerencia.objects.create(usuario=pessoa, gerencia=gerencia, papel=papel, ativo=True)
    return pessoa


def _atua(pessoa, *, fluxo: str = "SUPER", status: str = "aprovado", dia: date = DIA, **campos) -> Solicitacao:
    """Evento em que `pessoa` é FORMADOR."""
    inicio = timezone.make_aware(datetime.combine(dia, datetime.min.time()).replace(hour=8))
    evento = SolicitacaoFactory(
        projeto=ProjetoFactory(fluxo=fluxo),
        status=status,
        inicio=inicio,
        fim=inicio + timedelta(hours=4),
        **campos,
    )
    Participation.objects.create(solicitacao=evento, usuario=pessoa, role=Participation.Role.FORMADOR)
    return evento


def _ids(gerencia, role: str = "COORDENADOR", **filtros) -> list[int]:
    grade = build_monthly_grid(year=2026, month=3, role=role, gerencia_id=gerencia.pk, **filtros, para=None)
    return [p["id"] for p in grade["people"]]


@pytest.mark.parametrize("papel", ["GERENTE", "APOIO"])
def test_gerente_ou_apoio_formador_aparece_nos_coordenadores_com_o_dia_marcado(superintendencia, papel):
    pessoa = _pessoa(papel, gerencia=superintendencia)
    _atua(pessoa)

    grade = build_monthly_grid(year=2026, month=3, role="COORDENADOR", gerencia_id=superintendencia.pk, para=None)

    assert [p["id"] for p in grade["people"]] == [pessoa.id]
    assert grade["cells"][0][DIA.day - 1] == "E"
    assert grade["people"][0]["ch_month"] == 4.0


def test_evento_de_qualquer_data_vale(superintendencia):
    pessoa = _pessoa("GERENTE", gerencia=superintendencia)
    _atua(pessoa, dia=date(2024, 5, 2))

    assert _ids(superintendencia) == [pessoa.id]


@pytest.mark.parametrize("papel", ["GERENTE", "APOIO"])
def test_sem_evento_como_formador_nao_aparece(superintendencia, papel):
    _pessoa(papel, gerencia=superintendencia)

    assert _ids(superintendencia) == []


@pytest.mark.parametrize(
    "evento",
    [
        {"fluxo": "NAO_SUPER"},
        {"status": "pendente"},
        {"cancelado_na_agenda": True, "gcal_status": Solicitacao.GCalStatus.PUBLISHED},
    ],
    ids=["outro_fluxo", "nao_aprovado", "cancelado_na_agenda"],
)
def test_evento_que_nao_conta(superintendencia, evento):
    pessoa = _pessoa("GERENTE", gerencia=superintendencia)
    _atua(pessoa, **evento)

    assert _ids(superintendencia) == []


def test_coordenador_que_tambem_e_gerente_aparece_uma_vez(superintendencia):
    pessoa = _pessoa("COORDENADOR", "GERENTE", "APOIO", gerencia=superintendencia)
    _atua(pessoa)
    _atua(pessoa, dia=date(2026, 3, 11))

    assert _ids(superintendencia) == [pessoa.id]


def test_tabela_de_formadores_nao_muda(superintendencia):
    pessoa = _pessoa("GERENTE", gerencia=superintendencia)
    _atua(pessoa)

    assert _ids(superintendencia, role="FORMADOR") == []


def test_outra_gerencia_nao_muda(superintendencia, outra_gerencia):
    pessoa = _pessoa("GERENTE", gerencia=outra_gerencia)
    _atua(pessoa)
    coordenador = _pessoa("COORDENADOR", gerencia=outra_gerencia)

    assert _ids(outra_gerencia) == [coordenador.id]


def test_lotacao_encerrada_nao_conta(superintendencia):
    pessoa = _pessoa("GERENTE", gerencia=superintendencia)
    _atua(pessoa)
    ontem = timezone.localdate() - timedelta(days=1)
    EquipeGerencia.objects.filter(usuario=pessoa).update(valid_from=ontem - timedelta(days=30), valid_to=ontem)

    assert _ids(superintendencia) == []


def test_escopo_de_dados_continua_valendo(superintendencia):
    dentro = _pessoa("GERENTE", gerencia=superintendencia)
    fora = _pessoa("APOIO", gerencia=superintendencia)
    _atua(dentro)
    _atua(fora)

    assert _ids(superintendencia, allowed_user_ids=[dentro.id]) == [dentro.id]
