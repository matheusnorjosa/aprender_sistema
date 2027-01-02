"""
Virada de ano, PR 5b de 7: a trilha de auditoria (`/api/audit-logs/`, Controle e DAT) esconde as linhas de ciclo, de instância de
ação interna e de demanda do Relacionamento (e dos encaminhamentos dela) de histórico para quem não é do histórico.

Hoje, nos testes, é 15/02/2027 (corte padrão 01/02): 2025 e 2026 são histórico. As linhas seguem o formato que as views gravam:

- `CicloAcoes` (criação): `ciclo_id` e `ano` (o retrato leva o ano);
- `AcaoInstancia` (âncora, conclusão): `acao_instancia_id` e `ciclo_id`, sem ano (vale o ano do ciclo da linha viva);
- `Demanda` e `EncaminhamentoDemanda`: `demanda_id`, sem data (vale a demanda viva: concluída e de contato antigo é histórico;
  a aberta nunca é);
- o resumo diário das notificações (`ACOES_NOTIFICACOES_DAILY`, sem usuário): só contagens e a `reference_date`, sem id.

Sem nenhuma fonte de ano (a linha viva não existe mais, e o retrato não traz o ano) a linha fecha: a falta de dado nega.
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
from apps.core.tests.factories import MunicipioFactory
from apps.core.tests.virada_5b_apoio import (
    URL_AUDITORIA,
    MundoDasAcoes,
    MundoDasDemandas,
    cliente,
    mesma_resposta,
)
from apps.core.tests.virada_apoio import fechar_o_historico, gravar_config, hoje
from apps.core.tests.virada_dat_apoio import Pessoas, pessoas

pytestmark = pytest.mark.django_db

INEXISTENTE = 987654  # id que não existe em nenhuma tabela do mundo
DIARIO = AuditLog.Action.ACOES_NOTIFICACOES_DAILY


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
def fechada(settings):
    settings.VIRADA_DE_ANO_ATIVA = True
    fechar_o_historico()


@pytest.fixture
def gente() -> Pessoas:
    return pessoas()


@pytest.fixture
def acoes(gente) -> MundoDasAcoes:
    return MundoDasAcoes(gente.superusuario, gente.controle)


@pytest.fixture
def demandas(gente) -> MundoDasDemandas:
    return MundoDasDemandas(MunicipioFactory(uf="CE"), gente.dat)


def _linha(modelo: str, acao: str = AuditLog.Action.CREATE, **detalhes: Any) -> AuditLog:
    return AuditLog.objects.create(action=acao, model_name=modelo, details=detalhes)


def _ids(c, **filtros: Any) -> set[int]:
    resposta = c.get(URL_AUDITORIA, {"page_size": 100, **filtros})
    assert resposta.status_code == 200, resposta.content
    corpo = resposta.json()
    return {i["id"] for i in (corpo["results"] if isinstance(corpo, dict) else corpo)}


# ---------------------------------------------------------------------------------------------------------------
# Ciclo: o retrato leva o ano, e a linha viva também
# ---------------------------------------------------------------------------------------------------------------


def test_ligado_a_linha_do_ciclo_segue_o_ano(ligada, gente, acoes):
    por_ano = {
        ano: _linha("CicloAcoes", ciclo_id=ciclo.pk, ano=ano, semestre="1S") for ano, ciclo in acoes.ciclos.items()
    }
    todas = {linha.pk for linha in por_ano.values()}
    visiveis = {por_ano[2027].pk, por_ano[2028].pk}
    for quem in ("superusuario", "dat"):
        assert _ids(cliente(getattr(gente, quem)), model_name="CicloAcoes") == todas
    assert _ids(cliente(gente.controle), model_name="CicloAcoes") == visiveis


@pytest.mark.parametrize(
    ("ano_no_retrato", "visivel"),
    [(2027, True), (2028, True), (2026, False), (2025, False), (None, True), (1900, False)],
)
def test_ligado_o_ano_do_retrato_do_ciclo_apagado_decide(ligada, gente, ano_no_retrato, visivel):
    """O ciclo apagado já não tem linha viva (a exclusão não é auditada): o ano do retrato da criação é a única fonte."""
    linha = _linha("CicloAcoes", ciclo_id=INEXISTENTE, ano=ano_no_retrato)
    assert (linha.pk in _ids(cliente(gente.controle))) is visivel
    assert linha.pk in _ids(cliente(gente.dat))


def test_ligado_a_linha_do_ciclo_apagado_sem_ano_fica_fechada(ligada, gente):
    linha = _linha("CicloAcoes", ciclo_id=INEXISTENTE)
    assert linha.pk not in _ids(cliente(gente.controle))
    assert linha.pk in _ids(cliente(gente.dat))


def test_ligado_o_ciclo_vivo_do_corrente_com_retrato_de_historico_some_e_a_inversa_tambem(ligada, gente, acoes):
    viva_corrente_retrato_velho = _linha("CicloAcoes", ciclo_id=acoes.ciclos[2027].pk, ano=2026)
    viva_velha_retrato_novo = _linha("CicloAcoes", ciclo_id=acoes.ciclos[2026].pk, ano=2028)
    ids = _ids(cliente(gente.controle))
    assert viva_corrente_retrato_velho.pk not in ids and viva_velha_retrato_novo.pk not in ids


# ---------------------------------------------------------------------------------------------------------------
# Instância de ação: o retrato só leva ids, e a linha viva dá o ano pelo ciclo
# ---------------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize("acao", [AuditLog.Action.ACAO_REGISTRAR_ANCORA, AuditLog.Action.ACAO_CONCLUIR])
def test_ligado_a_linha_da_acao_segue_o_ano_do_ciclo(ligada, gente, acoes, acao):
    por_ano = {
        ano: _linha("AcaoInstancia", acao, acao_instancia_id=a.pk, ciclo_id=a.ciclo_id, ordem=901)
        for ano, a in acoes.acoes.items()
    }
    todas = {linha.pk for linha in por_ano.values()}
    for quem in ("superusuario", "dat"):
        assert _ids(cliente(getattr(gente, quem)), model_name="AcaoInstancia") == todas
    assert _ids(cliente(gente.controle), model_name="AcaoInstancia") == {por_ano[2027].pk, por_ano[2028].pk}


def test_ligado_a_linha_da_acao_apagada_fica_fechada_e_o_dat_a_le(ligada, gente):
    """A ação some com o ciclo (cascata): a linha sem linha viva e sem ano no retrato fecha."""
    linha = _linha("AcaoInstancia", AuditLog.Action.ACAO_CONCLUIR, acao_instancia_id=INEXISTENTE, ciclo_id=INEXISTENTE)
    assert linha.pk not in _ids(cliente(gente.controle))
    assert linha.pk in _ids(cliente(gente.dat))


# ---------------------------------------------------------------------------------------------------------------
# O resumo diário das notificações: sem id, vale pelo dia da execução
# ---------------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("reference_date", "visivel"),
    [
        ("2027-02-15", True),
        ("2027-02-01", True),
        ("2027-01-01", True),  # a janela é por ano: do primeiro dia do primeiro ano visível em diante
        ("2026-12-31", False),
        ("2026-12-30", False),
        ("2025-06-10", False),
        ("2028-01-05", True),
    ],
)
def test_ligado_o_resumo_diario_vale_pelo_dia_da_execucao(ligada, gente, reference_date, visivel):
    linha = _linha("AcaoInstancia", DIARIO, reference_date=reference_date, actions_evaluated=3)
    assert (linha.pk in _ids(cliente(gente.controle))) is visivel
    assert linha.pk in _ids(cliente(gente.dat))


@pytest.mark.parametrize(
    "detalhes", [{}, {"reference_date": "ontem"}, {"reference_date": "2027-13-45"}, {"reference_date": 20270215}]
)
def test_ligado_o_resumo_diario_sem_data_legivel_fica_fechado_sem_derrubar_a_trilha(ligada, gente, detalhes):
    linha = _linha("AcaoInstancia", DIARIO, **detalhes)
    ids = _ids(cliente(gente.controle))
    assert linha.pk not in ids
    assert linha.pk in _ids(cliente(gente.dat))


def test_ligado_o_resumo_diario_que_pulou_o_dia_nao_util_tambem_segue_a_data(ligada, gente):
    corrente = _linha("AcaoInstancia", DIARIO, reference_date="2027-02-14", skipped_non_business_day=True)
    antigo = _linha("AcaoInstancia", DIARIO, reference_date="2026-02-14", skipped_non_business_day=True)
    ids = _ids(cliente(gente.controle))
    assert corrente.pk in ids and antigo.pk not in ids


def test_ligado_o_resumo_diario_nao_abre_a_linha_de_acao_de_historico(ligada, gente, acoes):
    """Só a ação `ACOES_NOTIFICACOES_DAILY` é o resumo: uma linha de âncora de ação de 2026 com `reference_date` de hoje fecha."""
    linha = _linha(
        "AcaoInstancia",
        AuditLog.Action.ACAO_REGISTRAR_ANCORA,
        acao_instancia_id=acoes.acoes[2026].pk,
        reference_date="2027-02-15",
    )
    assert linha.pk not in _ids(cliente(gente.controle))


# ---------------------------------------------------------------------------------------------------------------
# Demanda e encaminhamento: a linha viva decide (concluída e antiga é histórico; a aberta fica)
# ---------------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize("modelo", ["Demanda", "EncaminhamentoDemanda"])
def test_ligado_a_linha_da_demanda_segue_a_demanda_viva(ligada, gente, demandas, modelo):
    todas = [
        demandas.concluida_2025,
        demandas.concluida_2026,
        demandas.aberta_2025,
        demandas.aberta_2026,
        demandas.concluida_2027,
        demandas.aberta_2027,
    ]
    linhas = {d.pk: _linha(modelo, demanda_id=d.pk) for d in todas}
    for quem in ("superusuario", "dat"):
        assert _ids(cliente(getattr(gente, quem)), model_name=modelo) == {linha.pk for linha in linhas.values()}
    esperado = {linhas[pk].pk for pk in demandas.visiveis}
    assert _ids(cliente(gente.controle), model_name=modelo) == esperado


def test_ligado_a_demanda_aberta_antiga_fica_visivel_e_concluida_ela_some_junto_com_as_linhas_antigas(
    ligada, gente, demandas
):
    antiga = _linha("Demanda", demanda_id=demandas.aberta_2025.pk, situacao="ABERTA")
    c = cliente(gente.controle)
    assert antiga.pk in _ids(c)
    demandas.aberta_2025.situacao = "CONCLUIDA"
    demandas.aberta_2025.save(update_fields=["situacao"])
    assert antiga.pk not in _ids(c)


@pytest.mark.parametrize("modelo", ["Demanda", "EncaminhamentoDemanda"])
def test_ligado_a_linha_sem_a_demanda_viva_fica_fechada(ligada, gente, modelo):
    linha = _linha(modelo, demanda_id=INEXISTENTE)
    sem_id = _linha(modelo)
    ids = _ids(cliente(gente.controle))
    assert linha.pk not in ids and sem_id.pk not in ids
    assert {linha.pk, sem_id.pk} <= _ids(cliente(gente.dat))


@pytest.mark.parametrize("detalhes", [[], "texto", 5, ["demanda_id"]])
def test_ligado_o_retrato_que_nao_e_um_objeto_fecha_a_linha_sem_derrubar_a_trilha(ligada, gente, acoes, detalhes):
    for modelo in ("CicloAcoes", "AcaoInstancia", "Demanda", "EncaminhamentoDemanda"):
        AuditLog.objects.create(action=AuditLog.Action.UPDATE, model_name=modelo, details=detalhes)
    controle = _ids(cliente(gente.controle))
    assert not AuditLog.objects.filter(
        pk__in=controle, model_name__in=("CicloAcoes", "AcaoInstancia", "Demanda")
    ).exists()
    assert len(_ids(cliente(gente.dat))) == 4


def test_ligado_as_linhas_dos_outros_modelos_seguem_visiveis(ligada, gente, acoes):
    outras = {
        _linha("Usuario", usuario_id=1).pk,
        _linha("Gerencia", id=1).pk,
        _linha("CategoriaDemanda", categoria_id=1).pk,
    }
    assert outras <= _ids(cliente(gente.controle))


# ---------------------------------------------------------------------------------------------------------------
# Chave de reserva desligada, desligado, carência, 404, custo
# ---------------------------------------------------------------------------------------------------------------


def _uma_linha_de_cada(acoes: MundoDasAcoes, demandas: MundoDasDemandas) -> dict[str, set[int]]:
    """Uma linha de cada modelo para o ano 2026 (histórico) e uma para 2027 (corrente)."""
    historico = {
        _linha("CicloAcoes", ciclo_id=acoes.ciclos[2026].pk, ano=2026).pk,
        _linha("AcaoInstancia", AuditLog.Action.ACAO_CONCLUIR, acao_instancia_id=acoes.acoes[2026].pk).pk,
        _linha("AcaoInstancia", DIARIO, reference_date="2026-12-30").pk,
        _linha("Demanda", demanda_id=demandas.concluida_2026.pk).pk,
        _linha("EncaminhamentoDemanda", demanda_id=demandas.concluida_2026.pk).pk,
    }
    corrente = {
        _linha("CicloAcoes", ciclo_id=acoes.ciclos[2027].pk, ano=2027).pk,
        _linha("AcaoInstancia", AuditLog.Action.ACAO_CONCLUIR, acao_instancia_id=acoes.acoes[2027].pk).pk,
        _linha("AcaoInstancia", DIARIO, reference_date="2027-02-15").pk,
        _linha("Demanda", demanda_id=demandas.concluida_2027.pk).pk,
        _linha("EncaminhamentoDemanda", demanda_id=demandas.concluida_2027.pk).pk,
    }
    return {"historico": historico, "corrente": corrente}


def test_ligado_so_quem_e_do_historico_le_a_trilha_inteira(ligada, gente, acoes, demandas):
    linhas = _uma_linha_de_cada(acoes, demandas)
    todas = linhas["historico"] | linhas["corrente"]
    assert todas <= _ids(cliente(gente.dat)) and todas <= _ids(cliente(gente.superusuario))
    controle = _ids(cliente(gente.controle))
    assert linhas["corrente"] <= controle and not (linhas["historico"] & controle)


@pytest.mark.parametrize("persona", ["superusuario", "dat", "controle"])
def test_fechada_ninguem_le_a_trilha_de_historico_nem_o_superusuario_nem_o_dat(
    fechada, gente, acoes, demandas, persona
):
    linhas = _uma_linha_de_cada(acoes, demandas)
    ids = _ids(cliente(getattr(gente, persona)))
    assert linhas["corrente"] <= ids and not (linhas["historico"] & ids)


@pytest.mark.parametrize("estado", ["mestre_desligado", "campo_ativo_desligado"])
def test_desligado_o_controle_ve_a_trilha_inteira(settings, gente, acoes, demandas, estado):
    if estado == "campo_ativo_desligado":
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=False)
    linhas = _uma_linha_de_cada(acoes, demandas)
    assert linhas["historico"] | linhas["corrente"] <= _ids(cliente(gente.controle))


def test_na_carencia_o_controle_ve_as_linhas_do_ano_anterior(ligada, gente, acoes, demandas):
    linhas = _uma_linha_de_cada(acoes, demandas)
    with hoje(2027, 1, 31, 23, 59):
        ids = _ids(cliente(gente.controle))
    assert linhas["corrente"] <= ids
    ciclo_2026 = AuditLog.objects.get(model_name="CicloAcoes", details__ano=2026)
    assert ciclo_2026.pk in ids  # o ano anterior vale como corrente até a véspera do corte
    with hoje(2027, 2, 1, 0, 0):
        assert ciclo_2026.pk not in _ids(cliente(gente.controle))


def test_ligado_o_detalhe_da_linha_escondida_da_o_404_de_um_id_que_nao_existe(ligada, gente, acoes, demandas):
    escondidas = [
        _linha("CicloAcoes", ciclo_id=acoes.ciclos[2026].pk, ano=2026),
        _linha("AcaoInstancia", AuditLog.Action.ACAO_CONCLUIR, acao_instancia_id=acoes.acoes[2026].pk),
        _linha("Demanda", demanda_id=demandas.concluida_2026.pk),
        _linha("EncaminhamentoDemanda", demanda_id=demandas.concluida_2025.pk),
    ]
    c = cliente(gente.controle)
    inexistente = c.get(f"{URL_AUDITORIA}{AuditLog.objects.order_by('-id').first().pk + 1000}/")
    assert inexistente.status_code == 404
    for linha in escondidas:
        mesma_resposta(c.get(f"{URL_AUDITORIA}{linha.pk}/"), inexistente)
        assert cliente(gente.dat).get(f"{URL_AUDITORIA}{linha.pk}/").status_code == 200


@pytest.mark.parametrize("persona", ["superusuario", "dat", "controle"])
def test_fechada_o_detalhe_da_linha_escondida_da_o_404_de_um_id_que_nao_existe_para_todos(
    fechada, gente, acoes, demandas, persona
):
    """Chave desligada (a produção): nem o superusuário nem o DAT abrem a linha de histórico pelo id."""
    escondidas = _uma_linha_de_cada(acoes, demandas)["historico"]
    visiveis = _uma_linha_de_cada(acoes, demandas)["corrente"]
    c = cliente(getattr(gente, persona))
    inexistente = c.get(f"{URL_AUDITORIA}{AuditLog.objects.order_by('-id').first().pk + 1000}/")
    assert inexistente.status_code == 404
    for pk in escondidas:
        mesma_resposta(c.get(f"{URL_AUDITORIA}{pk}/"), inexistente)
    assert all(c.get(f"{URL_AUDITORIA}{pk}/").status_code == 200 for pk in visiveis)


_FILTROS_DA_TRILHA: list[dict[str, Any]] = [
    {"model_name": "CicloAcoes"},
    {"model_name": "AcaoInstancia"},
    {"model_name": "Demanda"},
    {"model_name": "EncaminhamentoDemanda"},
    {"action": AuditLog.Action.CREATE},
    {"action": AuditLog.Action.ACAO_CONCLUIR},
    {"search": "Demanda"},
    {"search": "AcaoInstancia"},
    {"ordering": "id"},
    {"ordering": "-id"},
    {"ordering": "action"},
    {"page_size": 2},
]


@pytest.mark.parametrize("filtro", _FILTROS_DA_TRILHA)
@pytest.mark.parametrize("estado", ["ligada", "fechada"])
def test_os_filtros_da_trilha_nao_alcancam_as_linhas_escondidas_e_o_total_sai_do_mesmo_recorte(
    request, gente, acoes, demandas, estado, filtro
):
    """Ampliar a busca (filtro, busca, ordem, página) não devolve a linha de histórico a quem não a vê, e o `count` da paginação
    conta só o que a pessoa lê. Com a chave ligada o DAT lê as duas; desligada, nem ele."""
    request.getfixturevalue(estado)
    linhas = _uma_linha_de_cada(acoes, demandas)

    def corpo(persona: str) -> dict[str, Any]:
        resposta = cliente(getattr(gente, persona)).get(URL_AUDITORIA, {"page_size": 100, **filtro})
        assert resposta.status_code == 200, resposta.content
        return resposta.json()

    controle = corpo("controle")
    achados = {linha["id"] for linha in controle["results"]}
    assert not (achados & linhas["historico"])
    assert controle["count"] == len(controle["results"]) or "page_size" in filtro
    dat = corpo("dat")
    achados_do_dat = {linha["id"] for linha in dat["results"]}
    if estado == "ligada":
        assert achados <= achados_do_dat
        if "page_size" not in filtro:
            assert dat["count"] >= controle["count"]
    else:
        assert not (achados_do_dat & linhas["historico"])
        assert dat["count"] == controle["count"]


def _consultas(c) -> tuple[int, int]:
    c.get(URL_AUDITORIA)  # aquece o cache de permissões
    with CaptureQueriesContext(connection) as contexto:
        assert c.get(URL_AUDITORIA, {"page_size": 100}).status_code == 200
    # o tamanho do SQL sem os números (ids, limites, data): é o que não pode crescer com as linhas
    return len(contexto), max(len(re.sub(r"[0-9]+", "N", q["sql"])) for q in contexto.captured_queries)


def test_ligado_o_numero_de_consultas_e_o_tamanho_do_sql_nao_crescem_com_as_linhas(ligada, gente, acoes, demandas):
    c = cliente(gente.controle)
    _linha("Demanda", demanda_id=demandas.aberta_2027.pk)
    pouco = _consultas(c)
    for i in range(60):
        _linha("CicloAcoes", ciclo_id=INEXISTENTE + i, ano=2025 + i % 4)
        _linha("AcaoInstancia", AuditLog.Action.ACAO_CONCLUIR, acao_instancia_id=acoes.acoes[2027].pk)
        _linha("AcaoInstancia", DIARIO, reference_date=f"2027-02-{1 + i % 14:02d}")
        _linha("Demanda", demanda_id=INEXISTENTE + i)
        _linha("EncaminhamentoDemanda", demanda_id=demandas.aberta_2027.pk)
    assert _consultas(c) == pouco
