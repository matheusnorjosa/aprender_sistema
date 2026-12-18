"""
`LiberacaoHistorico` (virada de ano, PR 1): o registro do que o DAT liberou para o Controle ler.

O que o banco garante (a API e a tela vêm no PR 6):
- uma liberação ATIVA por (ano, mês), e uma só por ano inteiro (`mes` nulo conta como igual a nulo);
- revogar não apaga: a linha vira registro, e a mesma janela pode ser liberada de novo;
- ano de 1900 a 2200 (fora disso `date(ano + 1, 1, 1)` estoura numa leitura qualquer) e mês de 1 a 12;
- motivo obrigatório, com no mínimo 10 caracteres fora os espaços das pontas, e a retirada completa (quem, quando e
  por quê);
- quem liberou ou retirou não some do banco (`PROTECT`);
- a janela (ano e mês) não muda depois de criada: o `save()` recusa (sem trigger: `QuerySet.update()` passa por fora).
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false

from __future__ import annotations

from datetime import datetime
from datetime import timezone as dt_timezone

from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.db.models import ProtectedError

import pytest

from apps.core.models import LiberacaoHistorico, Usuario
from apps.core.tests.factories import UsuarioFactory
from apps.core.tests.virada_apoio import liberar, retirar

pytestmark = pytest.mark.django_db


@pytest.fixture
def dat() -> Usuario:
    return UsuarioFactory()


def test_nasce_ativa_e_com_a_hora_de_quem_liberou(dat):
    liberacao = liberar(dat, 2026, 12)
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

    @pytest.mark.parametrize("ano", [0, 1899, 2201, 9999])
    def test_ano_fora_de_1900_a_2200_e_recusado(self, dat, ano):
        with pytest.raises(IntegrityError), transaction.atomic():
            liberar(dat, ano, 12)
        assert LiberacaoHistorico.objects.count() == 0

    @pytest.mark.parametrize("ano", [1900, 2026, 2200])
    def test_ano_dentro_da_faixa_vale(self, dat, ano):
        assert liberar(dat, ano, 12).pk

    @pytest.mark.parametrize("motivo", ["", "curto", "123456789", " " * 10, "  curto   ", "   123456789   "])
    def test_motivo_precisa_ter_10_caracteres_fora_os_espacos_das_pontas(self, dat, motivo):
        with pytest.raises(IntegrityError), transaction.atomic():
            liberar(dat, 2026, 12, motivo=motivo)
        assert LiberacaoHistorico.objects.count() == 0

    @pytest.mark.parametrize("motivo", ["1234567890", "  1234567890  ", "uma razão com espaços no meio"])
    def test_motivo_com_10_caracteres_uteis_vale(self, dat, motivo):
        assert liberar(dat, 2026, 12, motivo=motivo).pk

    def test_a_retirada_precisa_dizer_quem_quando_e_por_que(self, dat):
        liberacao = liberar(dat, 2026, 12)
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
        liberacao = liberar(dat, 2026, 12)
        retirar(liberacao, dat)
        liberacao.refresh_from_db()
        assert liberacao.revogado_por == dat


class TestJanelaNaoMuda:
    """O ano e o mês são a trilha do que foi liberado: para liberar outra janela, retira-se esta e cria-se outra."""

    @pytest.mark.parametrize(("ano", "mes"), [(2025, 12), (2026, 11), (2026, None)])
    def test_mudar_o_ano_ou_o_mes_e_recusado(self, dat, ano, mes):
        liberacao = liberar(dat, 2026, 12)
        liberacao.ano, liberacao.mes = ano, mes
        with pytest.raises(ValidationError):
            liberacao.save()
        liberacao.refresh_from_db()
        assert (liberacao.ano, liberacao.mes) == (2026, 12)

    def test_do_ano_inteiro_para_um_mes_tambem_e_recusado(self, dat):
        liberacao = liberar(dat, 2026, None)
        liberacao.mes = 12
        with pytest.raises(ValidationError):
            liberacao.save()
        liberacao.refresh_from_db()
        assert liberacao.mes is None

    def test_salvar_sem_mudar_a_janela_vale(self, dat):
        liberacao = liberar(dat, 2026, 12)
        liberacao.save()
        retirar(liberacao, dat)
        liberacao.refresh_from_db()
        assert (liberacao.ano, liberacao.mes, liberacao.revogado_por) == (2026, 12, dat)

    def test_a_janela_retirada_tambem_nao_muda(self, dat):
        liberacao = liberar(dat, 2026, 12)
        retirar(liberacao, dat)
        liberacao.mes = 11
        with pytest.raises(ValidationError):
            liberacao.save()


class TestQuemFezNaoSome:
    def test_usuario_que_liberou_nao_pode_ser_apagado(self, dat):
        liberar(dat, 2026, 12)
        with pytest.raises(ProtectedError):
            dat.delete()

    def test_usuario_que_retirou_nao_pode_ser_apagado(self, dat):
        quem_retirou = UsuarioFactory()
        retirar(liberar(dat, 2026, 12), quem_retirou)
        with pytest.raises(ProtectedError):
            quem_retirou.delete()
