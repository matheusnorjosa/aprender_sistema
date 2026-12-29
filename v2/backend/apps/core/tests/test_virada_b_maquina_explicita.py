"""
Virada de ano, ajustes B (A6 do #2505, A10 do #2507): "a máquina vê tudo" deixa de ser a AUSÊNCIA do `request`.

Quatro pontos decidiam "é a máquina, não recusa nem filtra" por `request is None`: o validador do ano (`serializers/ano_historico.py`), a
`validate_data_contato` da demanda, o cartão do coordenador (`serializers/dat_module/dat_coordenador.py`) e o
`acoes_do_coordenador(sem_usuario=True)` (`services/dat_historico.py`). Um chamador novo que esquecesse o `request` contava o histórico
inteiro, com a chave de reserva ligada ou não. Agora a máquina se DECLARA: `context["maquina"] = True` nos serializers e `maquina=True` no
serviço. Sem o `request` e sem a marca vale o fechado: é um usuário nulo, que só vê o corrente e não escreve no histórico.

Desligado (variável de ambiente ou `ativo`), o usuário nulo vê tudo e nada é recusado: igual à `main`.
"""

# pyright: reportUnknownLambdaType=false, reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportCallIssue=false

from __future__ import annotations

from typing import Any

from django.core.cache import cache

import pytest

from apps.core.exceptions import ValidationAPIError
from apps.core.models import CategoriaDemanda, DATAcao
from apps.core.serializers import (
    CicloAcoesSerializer,
    DATAcaoSerializer,
    DATCadastroSerializer,
    DATCoordenadorSerializer,
    DATRegistroUpdateSerializer,
    PlanoFormacoesSerializer,
)
from apps.core.serializers.dat_module.dat_compra import DATCompraSerializer
from apps.core.serializers.relacionamento import DemandaEscritaSerializer
from apps.core.services.dat_historico import acoes_do_coordenador
from apps.core.tests.factories import MunicipioFactory, ProjetoFactory
from apps.core.tests.virada_apoio import abrir_o_historico, fechar_o_historico, hoje
from apps.core.tests.virada_dat_apoio import Mundo, pessoas

pytestmark = pytest.mark.django_db

CODIGO = "historico_so_o_dat_grava"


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
def mundo() -> Mundo:
    return Mundo(pessoas().dat)


@pytest.fixture(params=["fechada", "aberta"])
def ligado(request, settings):
    """O interruptor ligado nos dois estados da chave de reserva: o usuário nulo é recusado nos dois."""
    settings.VIRADA_DE_ANO_ATIVA = True
    (fechar_o_historico if request.param == "fechada" else abrir_o_historico)()


def _corpo_do_ciclo(mundo: Mundo, ano: int) -> dict[str, Any]:
    return {"projeto_id": mundo.projeto.pk, "municipio_id": mundo.municipio.pk, "semestre": "2S", "ano": ano}


def _recusa_o_historico(serializer) -> None:
    """A recusa sai do validador do campo como `ValidationAPIError` (o handler da API a vira 400), não como erro de campo do DRF."""
    with pytest.raises(ValidationAPIError) as erro:
        serializer.is_valid()
    assert erro.value.code == CODIGO


def _serializers_do_ano(mundo: Mundo, ano: int):
    """(rótulo, fábrica do serializer sem contexto) para cada serializer que valida o ano com `ano_gravavel`."""
    municipio, projeto = MunicipioFactory(), ProjetoFactory()
    return {
        "ciclo": lambda ctx: CicloAcoesSerializer(data=_corpo_do_ciclo(mundo, ano), context=ctx),
        "compra": lambda ctx: DATCompraSerializer(data=mundo.corpo_da_compra(ano), context=ctx),
        "acao": lambda ctx: DATAcaoSerializer(
            data={"municipio": municipio.pk, "projeto": projeto.pk, "ano": ano}, context=ctx
        ),
        "cadastro": lambda ctx: DATCadastroSerializer(
            data={
                "municipio": municipio.pk,
                "projeto_geral": mundo.colecao.pk,
                "plataforma": "FORMAR",
                "ano": ano,
            },
            context=ctx,
        ),
        "plano": lambda ctx: PlanoFormacoesSerializer(
            data={"municipio": municipio.pk, "projeto": projeto.pk, "ano": ano}, context=ctx
        ),
        # o registro do mundo já existe em 2025 a 2028: o ano livre mais próximo (2020, histórico; 2030, do corrente) não colide
        "registro_edicao": lambda ctx: DATRegistroUpdateSerializer(
            mundo.registros[2027], data={"ano": 2020 if ano < 2027 else 2030}, partial=True, context=ctx
        ),
    }


@pytest.mark.parametrize("rotulo", ["ciclo", "compra", "acao", "cadastro", "plano", "registro_edicao"])
def test_serializer_do_ano_sem_request_e_sem_a_marca_recusa_o_historico(ligado, mundo, rotulo):
    _recusa_o_historico(_serializers_do_ano(mundo, 2026)[rotulo]({}))


@pytest.mark.parametrize("rotulo", ["ciclo", "compra", "acao", "cadastro", "plano", "registro_edicao"])
def test_serializer_do_ano_com_a_marca_da_maquina_nao_recusa(ligado, mundo, rotulo):
    serializer = _serializers_do_ano(mundo, 2026)[rotulo]({"maquina": True})
    assert serializer.is_valid(), serializer.errors


@pytest.mark.parametrize("rotulo", ["ciclo", "compra", "acao", "cadastro", "plano"])
def test_serializer_do_ano_sem_request_aceita_o_ano_do_corrente(ligado, mundo, rotulo):
    serializer = _serializers_do_ano(mundo, 2028)[rotulo]({})
    assert serializer.is_valid(), serializer.errors


@pytest.mark.parametrize("rotulo", ["ciclo", "compra", "acao", "cadastro", "plano", "registro_edicao"])
def test_serializer_do_ano_desligado_nao_recusa_sem_request(settings, mundo, rotulo):
    settings.VIRADA_DE_ANO_ATIVA = False
    serializer = _serializers_do_ano(mundo, 2026)[rotulo]({})
    assert serializer.is_valid(), serializer.errors


def _corpo_da_demanda(data_contato: str) -> dict[str, Any]:
    categoria = CategoriaDemanda.objects.create(nome="Categoria de teste", ativa=True)
    return {
        "municipio": MunicipioFactory().pk,
        "tipo": "DUVIDA",
        "categoria": categoria.pk,
        "descricao": "Pedido",
        "contato_cargo": "Secretaria",
        "data_contato": data_contato,
    }


def test_demanda_sem_request_e_sem_a_marca_recusa_a_data_de_historico(ligado):
    _recusa_o_historico(DemandaEscritaSerializer(data=_corpo_da_demanda("2026-06-10"), context={}))


def test_demanda_com_a_marca_da_maquina_aceita_a_data_de_historico(ligado):
    serializer = DemandaEscritaSerializer(data=_corpo_da_demanda("2026-06-10"), context={"maquina": True})
    assert serializer.is_valid(), serializer.errors


def test_demanda_sem_request_aceita_a_data_do_corrente(ligado):
    serializer = DemandaEscritaSerializer(data=_corpo_da_demanda("2027-02-10"), context={})
    assert serializer.is_valid(), serializer.errors


def test_demanda_desligado_nao_recusa_sem_request(settings):
    settings.VIRADA_DE_ANO_ATIVA = False
    serializer = DemandaEscritaSerializer(data=_corpo_da_demanda("2026-06-10"), context={})
    assert serializer.is_valid(), serializer.errors


# --- o cartão do coordenador e o serviço -------------------------------------------------------------------------------------


def _com_uma_acao_de_historico(mundo: Mundo) -> None:
    """O mundo já tem uma ação por ano para o coordenador (todas do mesmo município e projeto); mais uma de 2026, em outro par."""
    DATAcao.objects.create(
        municipio=MunicipioFactory(),
        projeto=ProjetoFactory(),
        coordenador=mundo.coordenador,
        ano=2026,
        created_by=mundo.criador,
    )


def test_cartao_do_coordenador_sem_request_e_sem_a_marca_conta_so_o_corrente(ligado, mundo):
    _com_uma_acao_de_historico(mundo)
    sem_marca = DATCoordenadorSerializer(mundo.coordenador).data
    da_maquina = DATCoordenadorSerializer(mundo.coordenador, context={"maquina": True}).data
    assert (sem_marca["total_municipios"], sem_marca["total_projetos"]) == (1, 1), "só o par do corrente"
    assert (da_maquina["total_municipios"], da_maquina["total_projetos"]) == (2, 2), "a máquina conta todos os anos"


def test_cartao_do_coordenador_desligado_conta_tudo_sem_request(settings, mundo):
    settings.VIRADA_DE_ANO_ATIVA = False
    _com_uma_acao_de_historico(mundo)
    dados = DATCoordenadorSerializer(mundo.coordenador).data
    assert (dados["total_municipios"], dados["total_projetos"]) == (2, 2)


def test_acoes_do_coordenador_so_le_todos_os_anos_com_maquina_explicito(ligado, mundo):
    _com_uma_acao_de_historico(mundo)
    assert (
        acoes_do_coordenador(mundo.coordenador, None, maquina=True).count() == 6
    )  # 5 anos do mundo + a de 2026 a mais
    assert acoes_do_coordenador(mundo.coordenador, None).count() == 3  # 2027, 2028 e sem ano
    with pytest.raises(TypeError):
        acoes_do_coordenador(mundo.coordenador, None, sem_usuario=True)
