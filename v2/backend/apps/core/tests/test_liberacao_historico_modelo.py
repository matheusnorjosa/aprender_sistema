"""
`LiberacaoHistorico` (virada de ano, PR 1): o registro do que o DAT liberou para o Controle ler.

O que o banco garante (a API e a tela vêm no PR 6):
- uma liberação ATIVA por (ano, mês), e uma só por ano inteiro (`mes` nulo conta como igual a nulo);
- revogar não apaga: a linha vira registro, e a mesma janela pode ser liberada de novo;
- mês de 1 a 12, motivo obrigatório (mínimo de 10 caracteres), e a retirada completa (quem, quando e por quê);
- quem liberou ou retirou não some do banco (`PROTECT`).
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false

from __future__ import annotations

from datetime import datetime
from datetime import timezone as dt_timezone
from typing import Any

from django.db import IntegrityError, transaction
from django.db.models import ProtectedError

import pytest

from apps.core.models import LiberacaoHistorico, Usuario
from apps.core.tests.factories import UsuarioFactory

pytestmark = pytest.mark.django_db

MOTIVO = "Conferir o pagamento do período"


@pytest.fixture
def dat() -> Usuario:
    return UsuarioFactory()


def liberar(dat: Usuario, ano: int = 2026, mes: int | None = 12, **extra: Any) -> LiberacaoHistorico:
    dados = {"motivo": MOTIVO, "liberado_por": dat, **extra}
    return LiberacaoHistorico.objects.create(ano=ano, mes=mes, **dados)


def retirar(liberacao: LiberacaoHistorico, por: Usuario) -> None:
    liberacao.revogado_por = por
    liberacao.revogado_em = datetime.now(dt_timezone.utc)
    liberacao.motivo_revogacao = "Conferência concluída"
    liberacao.save()


def test_nasce_ativa_e_com_a_hora_de_quem_liberou(dat):
    liberacao = liberar(dat)
    liberacao.refresh_from_db()
    assert liberacao.revogado_em is None
    assert liberacao.revogado_por is None
    assert liberacao.motivo_revogacao == ""
    assert liberacao.liberado_por == dat
    assert liberacao.liberado_em is not None


class TestUmaAtivaPorJanela:
    def test_mesmo_mes_duas_vezes_e_recusado(self, dat):
        liberar(dat, 2026, 12)
        with pytest.raises(IntegrityError), transaction.atomic():
            liberar(dat, 2026, 12)

    def test_ano_inteiro_duas_vezes_e_recusado(self, dat):
        """`mes` nulo conta como igual: sem `nulls_distinct=False` o Postgres deixaria duplicar."""
        liberar(dat, 2026, None)
        with pytest.raises(IntegrityError), transaction.atomic():
            liberar(dat, 2026, None)

    def test_meses_e_anos_diferentes_convivem(self, dat):
        liberar(dat, 2026, 12)
        liberar(dat, 2026, 11)
        liberar(dat, 2026, None)
        liberar(dat, 2025, 12)
        liberar(dat, 2025, None)
        assert LiberacaoHistorico.objects.count() == 5

    def test_depois_de_retirar_a_mesma_janela_pode_ser_liberada_de_novo(self, dat):
        primeira = liberar(dat, 2026, 12)
        retirar(primeira, dat)
        segunda = liberar(dat, 2026, 12)
        assert LiberacaoHistorico.objects.filter(ano=2026, mes=12).count() == 2
        assert LiberacaoHistorico.objects.filter(ano=2026, mes=12, revogado_em__isnull=True).get() == segunda

    def test_depois_de_retirar_o_ano_inteiro_pode_ser_liberado_de_novo(self, dat):
        retirar(liberar(dat, 2026, None), dat)
        liberar(dat, 2026, None)
        assert LiberacaoHistorico.objects.filter(ano=2026, mes__isnull=True).count() == 2


class TestCamposObrigatorios:
    @pytest.mark.parametrize("mes", [0, 13, 99])
    def test_mes_fora_de_1_a_12_e_recusado(self, dat, mes):
        with pytest.raises(IntegrityError), transaction.atomic():
            liberar(dat, 2026, mes)

    @pytest.mark.parametrize("motivo", ["", "curto", "123456789"])
    def test_motivo_precisa_ter_10_caracteres(self, dat, motivo):
        with pytest.raises(IntegrityError), transaction.atomic():
            liberar(dat, 2026, 12, motivo=motivo)

    def test_motivo_com_10_caracteres_vale(self, dat):
        assert liberar(dat, 2026, 12, motivo="1234567890").pk

    def test_a_retirada_precisa_dizer_quem_quando_e_por_que(self, dat):
        liberacao = liberar(dat)
        agora = datetime.now(dt_timezone.utc)
        for campos in (
            {"revogado_em": agora},
            {"revogado_em": agora, "revogado_por": dat},
            {"revogado_em": agora, "motivo_revogacao": "Conferência concluída"},
            {"revogado_por": dat, "motivo_revogacao": "Conferência concluída"},
        ):
            for nome, valor in campos.items():
                setattr(liberacao, nome, valor)
            with pytest.raises(IntegrityError), transaction.atomic():
                liberacao.save()
            liberacao.refresh_from_db()

    def test_retirada_completa_vale(self, dat):
        liberacao = liberar(dat)
        retirar(liberacao, dat)
        liberacao.refresh_from_db()
        assert liberacao.revogado_por == dat


class TestQuemFezNaoSome:
    def test_usuario_que_liberou_nao_pode_ser_apagado(self, dat):
        liberar(dat)
        with pytest.raises(ProtectedError):
            dat.delete()

    def test_usuario_que_retirou_nao_pode_ser_apagado(self, dat):
        quem_retirou = UsuarioFactory()
        retirar(liberar(dat), quem_retirou)
        with pytest.raises(ProtectedError):
            quem_retirou.delete()
