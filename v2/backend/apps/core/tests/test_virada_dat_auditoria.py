"""
Virada de ano, PR 5a de 7: a trilha de auditoria (`/api/audit-logs/`, Controle e DAT) esconde as linhas de compra, registro,
cadastro, ação e plano cujo ano é de histórico para quem não é do histórico (o superusuário e o DAT, só com a chave de reserva LIGADA, o
`historico_liberada=True` explícito nos testes deste arquivo; a trilha com a chave desligada está em `test_virada_dat_historico_fechado.py`). Interruptor desligado por padrão.

Hoje, nos testes, é 15/02/2027 (corte padrão 01/02): 2025 e 2026 são histórico.

O ano de cada linha vem de duas fontes, e a linha só fica se NENHUMA delas é de histórico:

- o retrato (`details`), quando traz o ano: `ano` no registro; `ano_uso` na compra, se algum dia entrar. A compra e o plano
  que a tela grava hoje NÃO levam o ano (só o id);
- a linha viva da tabela, achada pelo id do retrato.

Sem nenhuma das duas (linha de compra ou de plano apagados, sem ano no retrato) a linha é fechada para quem não é do
histórico: a falta de dado nega. A conta é feita no banco, sobre o texto do retrato, com SQL de tamanho fixo, e nenhum valor
torto derruba a trilha.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false

from __future__ import annotations

import re
from typing import Any

from django.core.cache import cache
from django.db import connection
from django.test.utils import CaptureQueriesContext

import pytest

from apps.core.models import AuditLog
from apps.core.services.visibilidade_ano import historico_so_leitura
from apps.core.tests.virada_apoio import gravar_config, hoje
from apps.core.tests.virada_dat_apoio import (
    CORRENTE_EM_FEVEREIRO,
    CORRENTE_EM_JANEIRO,
    URL_AUDITORIA,
    Mundo,
    Pessoas,
    cliente,
    pessoas,
)

pytestmark = pytest.mark.django_db

INEXISTENTE = 987654  # id de linha que não existe em nenhuma tabela do mundo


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
def ligada(settings):
    settings.VIRADA_DE_ANO_ATIVA = True
    gravar_config(ativo=True, historico_liberada=True)


@pytest.fixture
def gente() -> Pessoas:
    return pessoas()


@pytest.fixture
def mundo(gente) -> Mundo:
    return Mundo(gente.dat)


def _linha(modelo: str, **detalhes: Any) -> AuditLog:
    return AuditLog.objects.create(action=AuditLog.Action.CREATE, model_name=modelo, details=detalhes)


def _ids(c, **filtros: Any) -> set[int]:
    resposta = c.get(URL_AUDITORIA, {"page_size": 100, **filtros})
    assert resposta.status_code == 200, resposta.content
    corpo = resposta.json()
    return {i["id"] for i in (corpo["results"] if isinstance(corpo, dict) else corpo)}


# ---------------------------------------------------------------------------------------------------------------
# Linhas dos modelos que a tela grava hoje: o id aponta para a linha viva, e é o ano dela que vale
# ---------------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("modelo", "chave", "tabela"),
    [
        ("DATCompra", "dat_compra_id", "compras"),
        ("DATRegistro", "registro_id", "registros"),
        ("PlanoFormacoes", "plano_id", "planos"),
        ("DATCadastro", "dat_cadastro_id", "cadastros"),
        ("DATAcao", "dat_acao_id", "acoes"),
    ],
)
def test_ligado_a_linha_da_trilha_segue_o_ano_da_linha_viva(ligada, gente, mundo, modelo, chave, tabela):
    por_ano = {ano: _linha(modelo, **{chave: linha.pk}) for ano, linha in getattr(mundo, tabela).items()}
    visiveis = {por_ano[ano].pk for ano in CORRENTE_EM_FEVEREIRO}
    todas = {linha.pk for linha in por_ano.values()}
    for quem in ("superusuario", "dat"):
        assert _ids(cliente(getattr(gente, quem)), model_name=modelo) == todas
    assert _ids(cliente(gente.controle), model_name=modelo) == visiveis


def test_ligado_a_linha_de_um_modelo_sem_ano_segue_visivel_ao_controle(ligada, gente, mundo):
    outras = {
        _linha("Usuario", usuario_id=1).pk,
        _linha("Gerencia", id=1).pk,
        _linha("CategoriaDemanda", categoria_id=1).pk,
    }
    assert outras <= _ids(cliente(gente.controle))


def test_ligado_a_linha_de_compra_apagada_sem_ano_no_retrato_fica_fechada_e_o_dat_a_le(ligada, gente, mundo):
    apagada = _linha("DATCompra", dat_compra_id=INEXISTENTE, origem="tela_compras", quantidade=3)
    assert apagada.pk not in _ids(cliente(gente.controle))
    assert apagada.pk in _ids(cliente(gente.dat))


# ---------------------------------------------------------------------------------------------------------------
# O ano no retrato: quando está, vale (junto com o da linha viva)
# ---------------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("ano_no_retrato", "visivel"),
    [
        (2027, True),
        (2028, True),
        (2026, False),
        (2025, False),
        (None, True),  # ano nulo é do corrente
        (9999, True),
        (1900, False),
    ],
)
def test_ligado_o_ano_do_retrato_da_linha_apagada_decide(ligada, gente, mundo, ano_no_retrato, visivel):
    for modelo, chave, ano in (
        ("DATRegistro", "registro_id", "ano"),
        ("DATCompra", "dat_compra_id", "ano_uso"),
        ("PlanoFormacoes", "plano_id", "ano"),
    ):
        linha = _linha(modelo, **{chave: INEXISTENTE, ano: ano_no_retrato})
        assert (linha.pk in _ids(cliente(gente.controle))) is visivel, (modelo, ano_no_retrato)
        assert linha.pk in _ids(cliente(gente.dat))


@pytest.mark.parametrize(
    "ano_do_retrato", ["abc", "2027.5", True, [2027], {"x": 1}, 12345, 999, "", "20 27", -2027, "٢٠٢٧"]
)
def test_ligado_um_ano_ilegivel_no_retrato_fecha_a_linha_sem_derrubar_a_trilha(ligada, gente, mundo, ano_do_retrato):
    fechada = _linha("DATRegistro", registro_id=mundo.registros[2027].pk, ano=ano_do_retrato)
    outra = _linha("DATRegistro", registro_id=mundo.registros[2027].pk, ano=2027)  # a boa continua lá
    ids = _ids(cliente(gente.controle))
    assert fechada.pk not in ids and outra.pk in ids
    assert fechada.pk in _ids(cliente(gente.dat))


@pytest.mark.parametrize("detalhes", [[], "texto", 5, ["registro_id"]])
def test_ligado_o_retrato_que_nao_e_um_objeto_fecha_a_linha_sem_derrubar_a_trilha(ligada, gente, mundo, detalhes):
    for modelo in ("DATCompra", "DATRegistro", "DATCadastro", "DATAcao", "PlanoFormacoes"):
        AuditLog.objects.create(action=AuditLog.Action.UPDATE, model_name=modelo, details=detalhes)
    ids = _ids(cliente(gente.controle))
    assert not AuditLog.objects.filter(pk__in=ids, model_name__in=("DATCompra", "DATRegistro")).exists()
    assert len(_ids(cliente(gente.dat))) == 5


def test_ligado_a_linha_viva_do_corrente_com_retrato_de_historico_some_e_a_inversa_tambem(ligada, gente, mundo):
    """Qualquer um dos dois anos de historico fecha a linha (como o `antes` do bloqueio no PR 3)."""
    viva_corrente_retrato_velho = _linha("DATRegistro", registro_id=mundo.registros[2027].pk, ano=2026)
    viva_velha_retrato_novo = _linha("DATRegistro", registro_id=mundo.registros[2026].pk, ano=2028)
    ids = _ids(cliente(gente.controle))
    assert viva_corrente_retrato_velho.pk not in ids
    assert viva_velha_retrato_novo.pk not in ids


def test_ligado_o_id_do_retrato_ilegivel_ou_ausente_com_ano_valido_vale_pelo_ano(ligada, gente, mundo):
    sem_id = _linha("DATRegistro", ano=2027)
    id_torto = _linha("DATRegistro", registro_id="não é número", ano=2027)
    sem_id_velho = _linha("DATRegistro", ano=2026)
    ids = _ids(cliente(gente.controle))
    assert sem_id.pk in ids and id_torto.pk in ids
    assert sem_id_velho.pk not in ids


# ---------------------------------------------------------------------------------------------------------------
# Datas: carência, dia do corte; o interruptor desligado
# ---------------------------------------------------------------------------------------------------------------


def test_na_carencia_o_controle_ve_a_linha_do_ano_anterior(ligada, gente, mundo):
    linhas = {ano: _linha("DATRegistro", registro_id=r.pk, ano=ano) for ano, r in mundo.registros.items()}
    with hoje(2027, 1, 31, 23, 59):
        ids = _ids(cliente(gente.controle), model_name="DATRegistro")
    assert ids == {linhas[a].pk for a in CORRENTE_EM_JANEIRO}
    with hoje(2027, 2, 1, 0, 0):
        ids = _ids(cliente(gente.controle), model_name="DATRegistro")
    assert ids == {linhas[a].pk for a in CORRENTE_EM_FEVEREIRO}


@pytest.mark.parametrize("estado", ["mestre_desligado", "campo_ativo_desligado"])
def test_desligado_o_controle_ve_a_trilha_inteira(settings, gente, mundo, estado):
    if estado == "campo_ativo_desligado":
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=False)
    linhas = [_linha("DATCompra", dat_compra_id=c.pk) for c in mundo.compras.values()]
    linhas.append(_linha("DATCompra", dat_compra_id=INEXISTENTE))
    linhas.append(_linha("PlanoFormacoes", plano_id=INEXISTENTE, municipio="X"))
    assert {linha.pk for linha in linhas} <= _ids(cliente(gente.controle))


def test_ligado_o_detalhe_da_linha_escondida_da_o_404_de_um_id_que_nao_existe(ligada, gente, mundo):
    escondida = _linha("DATCompra", dat_compra_id=mundo.compras[2026].pk)
    c = cliente(gente.controle)
    inexistente = c.get(f"{URL_AUDITORIA}{AuditLog.objects.order_by('-id').first().pk + 1000}/")
    resposta = c.get(f"{URL_AUDITORIA}{escondida.pk}/")
    assert resposta.status_code == 404 == inexistente.status_code
    assert resposta.content == inexistente.content
    assert cliente(gente.dat).get(f"{URL_AUDITORIA}{escondida.pk}/").status_code == 200


# ---------------------------------------------------------------------------------------------------------------
# O custo não cresce com as linhas, e a conta de texto concorda com o predicado em Python
# ---------------------------------------------------------------------------------------------------------------


def _consultas(c) -> tuple[int, int]:
    c.get(URL_AUDITORIA)  # aquece o cache de permissões
    with CaptureQueriesContext(connection) as contexto:
        assert c.get(URL_AUDITORIA, {"page_size": 100}).status_code == 200
    # o tamanho do SQL sem os números (ids, limites, data): é o que não pode crescer com as linhas
    return len(contexto), max(len(re.sub(r"[0-9]+", "N", q["sql"])) for q in contexto.captured_queries)


def test_ligado_o_numero_de_consultas_e_o_tamanho_do_sql_nao_crescem_com_as_linhas(ligada, gente, mundo):
    c = cliente(gente.controle)
    _linha("DATCompra", dat_compra_id=mundo.compras[2027].pk)
    pouco = _consultas(c)
    for i in range(60):
        _linha("DATCompra", dat_compra_id=INEXISTENTE + i, ano_uso=2025 + i % 4)
        _linha("DATRegistro", registro_id=mundo.registros[2027].pk, ano=2027)
        _linha("PlanoFormacoes", plano_id=INEXISTENTE + i)
    assert _consultas(c) == pouco


@pytest.mark.parametrize("ano", [1900, 1999, 2024, 2025, 2026, 2027, 2028, 2099, 2200, 9999])
def test_a_conta_do_banco_sobre_o_texto_concorda_com_o_predicado_em_python(ligada, gente, mundo, ano):
    linha = _linha("DATCadastro", dat_cadastro_id=INEXISTENTE, ano=ano)
    escondida_no_banco = linha.pk not in _ids(cliente(gente.controle))
    assert escondida_no_banco is historico_so_leitura(gente.controle, ano)
    assert linha.pk in _ids(cliente(gente.dat))
    assert not escondida_no_banco or ano in {1900, 1999, 2024, 2025, 2026}
