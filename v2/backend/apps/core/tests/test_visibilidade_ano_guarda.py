"""
Guarda estrutural da visibilidade por ano (virada de ano; desenho §4.1).

Duas garantias:

1. O filtro NUNCA entra no `Manager`. As regras de domínio (choque de horário, regra da compra, aprovação), o
   importador, a ponte, o Google e o Celery leem o gerenciador padrão e precisam ver todos os anos. Quem lê para
   pessoas passa pelo `Q` de `visibilidade_ano`, explicitamente.
2. A catraca contra o "leitor esquecido": toda leitura direta (`Modelo.objects`) dos modelos com ano, nas views e nos
   serviços de leitura para pessoas, ou está coberta pelo filtro (por instrução, não por import) ou consta na
   `ALLOWLIST` de `scripts/check_visibilidade_ano.py` com rótulo e comentário. A lista foi semeada com TODAS as leituras
   de 18/12 como `pendente`; o PR 2 (eventos) cobriu as suas e reclassificou 7 como `regra`. O teste reprova quando alguém
   acrescenta uma leitura sem rótulo, ou cobre uma leitura e esquece de tirar a entrada.

O scanner mora no script, que roda sozinho (`python scripts/check_visibilidade_ano.py`). Este arquivo prova o
mecanismo e roda o mesmo script sobre a árvore real. Ele NÃO basta como trava na CI: o testmon só liga a um teste as
linhas que ele executa, e este teste lê as views com `ast` sem executar nenhuma. Um PR que só acrescenta uma leitura
numa view não seleciona este arquivo e fica verde; quem pega é o script, no job de lint (PR de CI à parte).
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportMissingTypeStubs=false

from __future__ import annotations

import ast
import inspect
import shutil
import subprocess
import sys
import textwrap
from datetime import datetime
from datetime import timezone as dt_timezone
from pathlib import Path
from unittest import mock

from django.apps import apps
from django.db import models

import pytest

from apps.core.models import Solicitacao
from apps.core.services import trilha_agenda
from apps.core.services.solicitacao_scope import scope_auditoria
from apps.core.services.trilha_agenda import filtrar_linhas_da_agenda
from apps.core.tests.factories import SolicitacaoFactory
from apps.core.tests.virada_apoio import em, gravar_config

# parents[0]=tests, [1]=core, [2]=apps, [3]=raiz do backend (local: v2/backend; no container: /app)
RAIZ = Path(__file__).resolve().parents[3]
APPS_CORE = RAIZ / "apps" / "core"
SCRIPT = RAIZ / "scripts" / "check_visibilidade_ano.py"
if str(SCRIPT.parent) not in sys.path:
    sys.path.insert(0, str(SCRIPT.parent))

import check_visibilidade_ano as guarda  # noqa: E402

MODELOS_SEM_FILTRO_NO_MANAGER: tuple[str, ...] = tuple(guarda.MODELOS_COM_ANO)


# ---------------------------------------------------------------------------------------------------------------
# 1. O filtro nunca entra no Manager
# ---------------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize("nome", MODELOS_SEM_FILTRO_NO_MANAGER)
def test_o_manager_do_banco_e_o_padrao_do_django(nome):
    modelo = apps.get_model("core", nome)
    assert [type(m) for m in modelo._meta.managers] == [models.Manager]
    assert type(modelo._default_manager) is models.Manager
    assert type(modelo._base_manager) is models.Manager
    assert "WHERE" not in str(modelo.objects.all().query)


# Referência permanente (decisão de 21/12/2026, #2458): nunca some com a virada. Nenhum deles tem ano de referência nem
# entra no filtro; a guarda só vigia os 12 modelos com ano.
REFERENCIA_PERMANENTE: tuple[str, ...] = (
    "Usuario",
    "Produto",
    "Projeto",
    "Municipio",
    "Gerencia",
    "FuncaoSetor",
    "PermissaoFuncional",
    "TipoEvento",
    "CategoriaDemanda",
)


@pytest.mark.django_db
@pytest.mark.parametrize("nome", REFERENCIA_PERMANENTE)
def test_a_referencia_permanente_nao_tem_ano_nem_filtro_com_o_mecanismo_ligado(settings, nome):
    settings.VIRADA_DE_ANO_ATIVA = True
    gravar_config(ativo=True, historico_liberada=True)
    assert nome not in guarda.MODELOS_COM_ANO
    modelo = apps.get_model("core", nome)
    agora = datetime(2027, 2, 15, 12, tzinfo=dt_timezone.utc)
    with mock.patch("django.utils.timezone.now", return_value=agora):
        assert "WHERE" not in str(modelo.objects.all().query)


def test_nenhum_model_importa_a_visibilidade():
    """A dependência é de cima para baixo: serviços e views conhecem o model, o model não conhece o filtro."""
    nomes = [
        arquivo.name
        for arquivo in sorted((APPS_CORE / "models").glob("*.py"))
        if guarda.MODULO_DA_VISIBILIDADE in arquivo.read_text(encoding="utf-8")
    ]
    assert nomes == []


@pytest.mark.django_db
def test_o_manager_continua_vendo_todos_os_anos_com_o_mecanismo_ligado(settings):
    """Com os dois níveis ligados e a data de 2027, o evento de 2020 segue em `Solicitacao.objects`."""
    settings.VIRADA_DE_ANO_ATIVA = True
    gravar_config(ativo=True, historico_liberada=True)
    antigo = SolicitacaoFactory(inicio=em(2020, 3, 10, 9), status="aprovado")
    agora = datetime(2027, 2, 15, 12, tzinfo=dt_timezone.utc)
    with mock.patch("django.utils.timezone.now", return_value=agora):
        assert antigo.pk in set(Solicitacao.objects.values_list("pk", flat=True))
        assert Solicitacao.objects.filter(pk=antigo.pk).exists()


# ---------------------------------------------------------------------------------------------------------------
# 2. A árvore de hoje
# ---------------------------------------------------------------------------------------------------------------


def test_a_arvore_de_hoje_passa_com_a_lista_semeada():
    achados = guarda.verificar(APPS_CORE)
    assert achados.fora_da_lista == []
    assert achados.obsoletas == []
    assert achados.invalidas == []


# As leituras que o PR 2 (eventos) COBRIU com o filtro: saíram da lista, e a guarda reprova se alguma voltar a ficar sem ele.
COBERTAS_PELO_PR_2: tuple[str, ...] = (
    "views_solicitacao.py::SolicitacaoViewSet.get_queryset::Solicitacao",
    "views_solicitacao.py::SolicitacaoViewSet.get_queryset::Solicitacao#2",
    "views_solicitacao.py::SolicitacaoViewSet.get_queryset::Solicitacao#3",
    "views/me.py::MeEventsListView.get_queryset::Solicitacao",
    "views/stats.py::HomeStatsView.get::Solicitacao",
    "views/stats.py::HomeStatsView.get::Solicitacao#2",
    "views/stats.py::HomeStatsView.get::Solicitacao#3",
    "views_preagenda.py::PreAgendaListView.get_queryset::Solicitacao",
    "views_availability.py::AvailabilityCheckManyView.post::Solicitacao",
    "services/solicitacao_anteriores.py::eventos_anteriores::Solicitacao",
    "services/solicitacao_approval.py::_build_batch_status_errors::Solicitacao",
    "services/solicitacao_approval.py::batch_approve_solicitacoes::Solicitacao#2",
    "services/solicitacao_approval.py::batch_reject_solicitacoes::Solicitacao#2",
    "views_gcal/batch.py::GCalPublishBatchView.post::Solicitacao",
    "views_gcal/batch.py::GCalBatchReapplyView.post::Solicitacao",
    "views_gcal/batch.py::GCalBatchResyncView.post::Solicitacao",
)
# E as que ele reclassificou como `regra`: releem uma linha (ou ids) que o ator já passou pelo filtro.
REGRAS_DO_PR_2: tuple[str, ...] = (
    "services/solicitacao_approval.py::_autoridades_do_lote::Solicitacao",
    "services/solicitacao_approval.py::_bloquear_decisao_impedida::Solicitacao",
    "services/solicitacao_approval.py::approve_solicitacao::Solicitacao",
    "services/solicitacao_approval.py::reject_solicitacao::Solicitacao",
    "services/solicitacao_approval.py::batch_approve_solicitacoes::Solicitacao",
    "services/solicitacao_approval.py::batch_reject_solicitacoes::Solicitacao",
    "views_solicitacao.py::SolicitacaoViewSet.perform_destroy::Solicitacao",
)


def test_o_pr_2_cobriu_os_eventos_e_tirou_as_entradas():
    """As leituras de evento que o PR 2 cobriu não estão mais na lista (a guarda as acha cobertas), e as que ele
    reclassificou estão como `regra` com o porquê escrito."""
    for chave in COBERTAS_PELO_PR_2:
        assert chave not in guarda.ALLOWLIST, chave
    for chave in REGRAS_DO_PR_2:
        rotulo, texto = guarda.ALLOWLIST[chave]
        assert rotulo == "regra", chave
        assert "filtro de ano" in texto or "filtrou por ano" in texto, chave
    # desde o PR 5b nenhuma leitura de evento é `pendente`: só as que releem uma linha já filtrada (`regra`)
    assert {guarda.ALLOWLIST[c][0] for c in guarda.ALLOWLIST if c.endswith("::Solicitacao")} == {"regra"}
    assert guarda.escopos_que_aplicam_o_filtro(APPS_CORE) == guarda.ESCOPOS, "as duas funções de escopo estão vivas"


# As leituras que o PR 5b COBRIU com o filtro (ciclo e ação internos, demandas, histórico do município e a trilha da taxa de
# retrabalho): saíram da lista, e a guarda reprova se alguma voltar a ficar sem ele.
COBERTAS_PELO_PR_5B: tuple[str, ...] = (
    "views/acoes_notificacao.py::_visible_actions_queryset_for_user::AcaoInstancia",
    "views/acoes_notificacao.py::_visible_cycles_queryset_for_user::CicloAcoes",
    "views/relacionamento.py::DemandaViewSet.get_queryset::Demanda",
    "views/relacionamento.py::DemandaViewSet.relatorio::Demanda",
    "views/relacionamento.py::DemandaViewSet.resumo::Demanda",
    "views/relacionamento.py::MunicipioHistoricoViewSet.list::Demanda",
    "services/relacionamento_historico.py::historico_do_municipio::DATCompra",
    "services/relacionamento_historico.py::historico_do_municipio::Demanda",
    "services/relacionamento_historico.py::historico_do_municipio::Formacao",
    "views/metrics/dashboard_metrics.py::quality_metrics::AuditLog",
)


def test_o_pr_5b_cobriu_as_acoes_o_relacionamento_e_a_taxa_de_retrabalho_e_tirou_as_entradas():
    assert len(set(COBERTAS_PELO_PR_5B)) == 10
    for chave in COBERTAS_PELO_PR_5B:
        assert chave not in guarda.ALLOWLIST, chave
    assert guarda.verificar(APPS_CORE).vazio()
    # a releitura sob trava da âncora é regra (a view já filtrou pelo `get_object`), com o porquê escrito
    rotulo, texto = guarda.ALLOWLIST["views/acoes_notificacao.py::AcaoInstanciaViewSet.registrar_ancora::AcaoInstancia"]
    assert rotulo == "regra" and "exigir_linha_gravavel" in texto
    # a pendência de compra (decisão de Matheus de 28/12/2026): a leitura do evento do CORRENTE passa por `q_visivel_solicitacao(None)` e a
    # do evento de QUALQUER ano (que só atende a compra de histórico) é `regra`, com o porquê escrito
    rotulo, texto = guarda.ALLOWLIST["views/dat_module.py::DATCompraViewSet.pendencias::Solicitacao"]
    assert rotulo == "regra" and "compra de histórico" in texto and "q_visivel_solicitacao(None)" in texto
    # o escopo da trilha cobre a leitura de `AuditLog` da taxa de retrabalho: a guarda nem a vê como achado
    assert "views/metrics/dashboard_metrics.py::quality_metrics::AuditLog" not in guarda.leituras_da_arvore(APPS_CORE)


def test_nenhuma_leitura_fica_pendente_depois_do_pr_5b():
    """Todo rótulo é conhecido, e a lista só tem `regra` e `maquina`: o PR 7 não herda nenhuma leitura sem filtro."""
    assert guarda.ALLOWLIST
    assert {rotulo for rotulo, _ in guarda.ALLOWLIST.values()} <= guarda.ROTULOS
    assert [chave for chave, (rotulo, _) in guarda.ALLOWLIST.items() if rotulo == "pendente"] == []


# As 10 leituras da Grade, de bloqueio e de deslocamento que o PR 3 COBRIU com o filtro: saíram da lista, e a guarda
# reprova se alguma voltar a ficar sem ele.
COBERTAS_PELO_PR_3: tuple[str, ...] = (
    "services/monthly_grid_service.py::build_monthly_grid::AvailabilityBlock",
    "services/monthly_grid_service.py::build_monthly_grid::Deslocamento",
    "services/monthly_grid_service.py::build_monthly_grid::Solicitacao",
    "services/monthly_grid_service.py::build_monthly_grid::Solicitacao#2",
    "views_availability.py::AvailabilityBlockViewSet.get_queryset::AvailabilityBlock",
    "views_availability.py::AvailabilityBlockViewSet.get_queryset::AvailabilityBlock#2",
    "views_availability.py::AvailabilityBlockViewSet.get_queryset::AvailabilityBlock#3",
    "views_availability.py::AvailabilityBlockViewSet.get_queryset::AvailabilityBlock#4",
    "views_availability.py::AvailabilityBlockViewSet.get_queryset::AvailabilityBlock#5",
    "views_deslocamento.py::DeslocamentoViewSet.get_queryset::Deslocamento",
)


def test_o_pr_3_cobriu_a_grade_os_bloqueios_e_os_deslocamentos_e_tirou_as_entradas():
    assert len(set(COBERTAS_PELO_PR_3)) == 10
    for chave in COBERTAS_PELO_PR_3:
        assert chave not in guarda.ALLOWLIST, chave
    assert guarda.verificar(APPS_CORE).vazio()
    # o que sobra de `pendente` não é da Grade, dos bloqueios nem do deslocamento
    pendentes = {c for c, (rotulo, _) in guarda.ALLOWLIST.items() if rotulo == "pendente"}
    for chave in pendentes:
        assert not chave.startswith(
            ("services/monthly_grid_service.py", "views_availability.py", "views_deslocamento.py")
        )


# As 19 leituras dos painéis, relatórios, mapa e telas do Google para pessoas que o PR 4 COBRIU com o filtro: saíram da
# lista, e a guarda reprova se alguma voltar a ficar sem ele.
COBERTAS_PELO_PR_4: tuple[str, ...] = (
    "views_dashboard.py::dashboard_overview::Solicitacao",
    "views_gcal/detail.py::DashboardEventsExportView.get::Solicitacao",
    "views_gcal/detail.py::DashboardEventsView.get::Solicitacao",
    "views_gcal/detail.py::EventDetailAPIView.get::Solicitacao",
    "views_gcal/detail.py::GCalDriftView.get::Solicitacao",
    "views_gcal/insights.py::SuccessRateView.get::Solicitacao",
    "views_gcal/insights.py::TopInsightsView.get::Solicitacao",
    "views_gcal/summary.py::AlertsSummaryView.get::Solicitacao",
    "views_gcal/summary.py::DashboardMetricsView.get::Solicitacao",
    "views_gcal/summary.py::GCalListView.get::Solicitacao",
    "views_gcal/summary.py::GCalStatusSummaryView.get::Solicitacao",
    "views_reports.py::reports_by_uf::Solicitacao",
    "views_reports.py::reports_status_counts::Solicitacao",
    "views_reports.py::reports_top_projects::Solicitacao",
    "views_reports.py::reports_weekly_approved::Solicitacao",
    "views/metrics/dashboard_metrics.py::productivity_metrics::Solicitacao",
    "views/metrics/dashboard_metrics.py::quality_metrics::Solicitacao",
    "views/metrics/map_metrics.py::metrics_map::Solicitacao",
    "views/metrics/map_metrics.py::metrics_map_coordinators::Solicitacao",
)


def test_o_pr_4_cobriu_os_paineis_e_tirou_as_entradas():
    """As 19 leituras de evento dos painéis saíram da lista (a guarda as acha cobertas); a árvore inteira passa."""
    assert len(set(COBERTAS_PELO_PR_4)) == 19
    for chave in COBERTAS_PELO_PR_4:
        assert chave not in guarda.ALLOWLIST, chave
    assert guarda.verificar(APPS_CORE).vazio()


# As 6 leituras do DAT que o PR 5a COBRIU com o filtro (`q_visivel_ano` sobre o `ano_uso` da compra e o `ano` das demais): saíram
# da lista, e a guarda reprova se alguma voltar a ficar sem ele.
COBERTAS_PELO_PR_5A: tuple[str, ...] = (
    "views/dat.py::DATRegistroViewSet.get_queryset::DATRegistro",
    "views/dat_module.py::DATAcaoViewSet.get_queryset::DATAcao",
    "views/dat_module.py::DATCadastroViewSet.get_queryset::DATCadastro",
    "views/dat_module.py::DATCompraViewSet.get_queryset::DATCompra",
    "views/plano_formacoes.py::PlanoFormacoesViewSet.get_queryset::PlanoFormacoes",
    "views_options.py::_projetos_options_data::PlanoFormacoes",
)


def test_o_pr_5a_cobriu_o_dat_o_plano_e_o_mapa_de_compras_e_tirou_as_entradas():
    assert len(set(COBERTAS_PELO_PR_5A)) == 6
    for chave in COBERTAS_PELO_PR_5A:
        assert chave not in guarda.ALLOWLIST, chave
    assert guarda.verificar(APPS_CORE).vazio()
    # a leitura de compras do mapa passou a ser VISTA pela guarda (e está coberta): sem entrada na lista e sem achado
    assert "views/metrics/map_metrics.py::_pares_de_compra::DATCompra" not in guarda.leituras_da_arvore(APPS_CORE)


def test_os_escopos_dos_paineis_existem_e_aplicam_o_filtro_na_arvore_real():
    """Se alguém tirar o filtro de um helper compartilhado, as leituras que passam por ele reaparecem como achados."""
    assert guarda.escopos_fora_do_arquivo_que_aplicam_o_filtro(APPS_CORE) == frozenset(guarda.ESCOPOS_FORA_DO_ARQUIVO)


def test_a_selecao_de_arquivos_cobre_views_e_servicos_de_leitura():
    arquivos = {arquivo.relative_to(APPS_CORE).as_posix() for arquivo in guarda.arquivos_de_leitura(APPS_CORE)}
    assert "views_solicitacao.py" in arquivos
    assert "views_availability_monthly.py" in arquivos
    assert any(a.startswith("views_gcal/") for a in arquivos)
    assert any(a.startswith("views/") for a in arquivos)
    assert "views/metrics/formador_metrics.py" in arquivos
    assert not any(a.startswith("tests/") for a in arquivos)
    for nome in guarda.SERVICOS_DE_LEITURA:
        assert any(a.endswith(nome) for a in arquivos), f"{nome} não existe mais: atualize SERVICOS_DE_LEITURA"


def test_os_modelos_da_guarda_existem():
    for nome in MODELOS_SEM_FILTRO_NO_MANAGER:
        assert apps.get_model("core", nome)


# ---------------------------------------------------------------------------------------------------------------
# 3. O mecanismo (código sintético): cobertura por instrução
# ---------------------------------------------------------------------------------------------------------------

VIEW_QUE_ESQUECEU = """\
from apps.core.models import Solicitacao


def listar(request):
    return Solicitacao.objects.filter(status="aprovado")


class Painel:
    def total(self):
        return Solicitacao.objects.count()
"""


IMPORTS = """\
from apps.core.models import Solicitacao, Outra
from apps.core.services import visibilidade_ano as va
from apps.core.services.visibilidade_ano import ano_vigente, casa_tudo, q_visivel_solicitacao, ve_historico


"""
SO_O_MODELO = "from apps.core.models import Solicitacao\n\n\n"


def achar(fonte: str, escopos: frozenset[str] = frozenset()) -> list[str]:
    return guarda.achar_leituras(fonte, "views_x.py", escopos)


def listar(corpo: str, cabecalho: str = IMPORTS) -> str:
    """Uma `listar(request)` com este corpo (as linhas seguintes do corpo levam 4 espaços)."""
    return cabecalho + "def listar(request):\n    " + corpo + "\n"


def test_leitura_nova_fora_da_lista_e_achada():
    assert achar(VIEW_QUE_ESQUECEU) == ["views_x.py::Painel.total::Solicitacao", "views_x.py::listar::Solicitacao"]


@pytest.mark.parametrize(
    "corpo",
    [
        # o Q aplicado na própria cadeia
        "return Solicitacao.objects.filter(q_visivel_solicitacao(request.user))",
        "return Solicitacao.objects.filter(status='x').filter(Q(a=1) | q_visivel_solicitacao(request.user)).count()",
        "return Solicitacao.objects.filter(q_visivel_solicitacao(request.user))[:10]",
        "return Solicitacao.objects.filter(va.q_visivel_solicitacao(request.user))",
        "return list(Solicitacao.objects.select_related('a').filter(q_visivel_solicitacao(request.user)))",
        # a cadeia é argumento direto de uma função da visibilidade (ou de escopo vivo)
        "return scope_solicitacoes(Solicitacao.objects.all(), request.user)",
        "return scope_solicitacoes(qs=Solicitacao.objects.all(), user=request.user)",
        # a leitura vai para uma variável e uma instrução seguinte usa a variável COM o filtro
        "qs = Solicitacao.objects.all()\n    qs = qs.filter(q_visivel_solicitacao(request.user))\n    return qs",
        "qs = Solicitacao.objects.all()\n    if request.GET:\n        qs = qs.filter(q_visivel_solicitacao(request.user))\n    return qs",
        "qs = Solicitacao.objects.all()\n    return scope_solicitacoes(qs, request.user)",
        "for e in Solicitacao.objects.filter(q_visivel_solicitacao(request.user)):\n        yield e",
        # `exclude` em outra condição não tira a cobertura de quem filtra por `q_visivel_*`
        "return Solicitacao.objects.exclude(a=1).filter(q_visivel_solicitacao(request.user))",
        "return Solicitacao.objects.filter(q_visivel_solicitacao(request.user)).exclude(a=1)",
    ],
)
def test_leitura_coberta_pela_instrucao_nao_e_achada(corpo):
    assert achar(listar(corpo), frozenset({"scope_solicitacoes"})) == []


@pytest.mark.parametrize(
    "corpo",
    [
        # importou, mas a leitura não passa pelo filtro (outra instrução usa o filtro)
        "q = q_visivel_solicitacao(request.user)\n    return Solicitacao.objects.all()",
        "return Solicitacao.objects.all(), Outra.objects.filter(q_visivel_solicitacao(request.user))",
        # a variável usa o filtro, mas não é a da leitura
        "qs = Solicitacao.objects.all()\n    outra = Outra.objects.filter(q_visivel_solicitacao(request.user))\n    return qs",
        # o filtro é aplicado ANTES da leitura, em outra coisa
        "limite = q_visivel_solicitacao(request.user)\n    qs = Solicitacao.objects.all()\n    return qs",
        # a função de escopo não está viva (não aplica o filtro por dentro)
        "return scope_solicitacoes(Solicitacao.objects.all(), request.user)",
        "return Solicitacao.objects.filter(a=1).count()",
        # nomes do módulo que NÃO montam o filtro não cobrem (só os `q_visivel_*` cobrem)
        "return Solicitacao.objects.filter(inicio__year=ano_vigente())",
        "return Solicitacao.objects.filter(casa_tudo())",
        "return Solicitacao.objects.filter(pk__in=[1] if ve_historico(request.user) else [])",
        "return Solicitacao.objects.filter(va.casa_tudo())",
        "return Solicitacao.objects.filter(a=va.ano_vigente())",
        # `exclude(q_visivel_*)` e `~q_visivel_*` leem SÓ o histórico: não cobrem (a leitura vaza o que o filtro esconde)
        "return Solicitacao.objects.exclude(q_visivel_solicitacao(request.user))",
        "return Solicitacao.objects.exclude(Q(a=1) | va.q_visivel_solicitacao(request.user))",
        "return Solicitacao.objects.filter(~q_visivel_solicitacao(request.user))",
        "return Solicitacao.objects.filter(a=1).exclude(q_visivel_solicitacao(request.user)).count()",
        "qs = Solicitacao.objects.all()\n    qs = qs.exclude(q_visivel_solicitacao(request.user))\n    return qs",
    ],
)
def test_importar_ou_usar_o_filtro_em_outra_instrucao_nao_cobre(corpo):
    assert achar(listar(corpo)) == ["views_x.py::listar::Solicitacao"]


COMPRAS_SEM_FILTRO = (
    "from apps.core.services.compra_elegibilidade import _compras_validas\n\n\n"
    "def pares(request):\n    return {c.pk for c in _compras_validas().filter(uf='CE')}\n"
)


def test_a_chamada_de_compras_validas_vale_como_leitura_de_compra():
    """`_compras_validas()` devolve `DATCompra.objects.filter(...)`: sem o filtro de ano a leitura é achada."""
    assert achar(COMPRAS_SEM_FILTRO) == ["views_x.py::pares::DATCompra"]
    modulo = (
        "from apps.core.services import compra_elegibilidade as ce\n\n\ndef f():\n    return ce._compras_validas()\n"
    )
    assert achar(modulo) == ["views_x.py::f::DATCompra"]


@pytest.mark.parametrize(
    "corpo",
    [
        "return _compras_validas().filter(q_visivel_ano(request.user, 'ano_uso'))",
        "compras = _compras_validas()\n    compras = compras.filter(q_visivel_ano(request.user, 'ano_uso'))\n    return compras",
        "return _compras_validas().filter(uf='CE').filter(q_visivel_ano(request.user, 'ano_uso')).count()",
    ],
)
def test_compras_validas_com_o_filtro_de_ano_nao_e_achada(corpo):
    cabecalho = (
        "from apps.core.services.compra_elegibilidade import _compras_validas\n"
        "from apps.core.services.visibilidade_ano import q_visivel_ano\n\n\n"
    )
    assert achar(cabecalho + "def listar(request):\n    " + corpo + "\n") == []


@pytest.mark.parametrize(
    "corpo",
    [
        "return _compras_validas().exclude(q_visivel_ano(request.user, 'ano_uso'))",
        "return _compras_validas().filter(ano_uso__gte=ano_vigente())",
        "return _compras_validas().count()",
    ],
)
def test_compras_validas_sem_o_filtro_de_ano_e_achada(corpo):
    cabecalho = (
        "from apps.core.services.compra_elegibilidade import _compras_validas\n"
        "from apps.core.services.visibilidade_ano import ano_vigente, q_visivel_ano\n\n\n"
    )
    assert achar(cabecalho + "def listar(request):\n    " + corpo + "\n") == ["views_x.py::listar::DATCompra"]


# ---------------------------------------------------------------------------------------------------------------
# A trilha de auditoria (`AuditLog`) só é guardada nas VIEWS: as leituras dela nos serviços são regra de aprovação
# ---------------------------------------------------------------------------------------------------------------

LEITURA_DA_TRILHA = (
    "from apps.core.models import AuditLog\n\n\ndef listar(request):\n    return AuditLog.objects.filter(a=1)\n"
)


def test_a_leitura_da_trilha_numa_view_e_achada():
    assert guarda.achar_leituras(LEITURA_DA_TRILHA, "views_x.py") == ["views_x.py::listar::AuditLog"]
    assert guarda.achar_leituras(LEITURA_DA_TRILHA, "views/admin.py") == ["views/admin.py::listar::AuditLog"]


def test_a_leitura_da_trilha_num_servico_nao_e_achada():
    assert guarda.achar_leituras(LEITURA_DA_TRILHA, "services/solicitacao_approval.py") == []


def test_o_escopo_da_trilha_cobre_a_leitura_da_trilha():
    fonte = (
        "from apps.core.models import AuditLog\n\n\n"
        "def listar(request):\n"
        "    return scope_auditoria(AuditLog.objects.all(), request.user)\n"
    )
    assert guarda.achar_leituras(fonte, "views_x.py") == ["views_x.py::listar::AuditLog"]
    assert guarda.achar_leituras(fonte, "views_x.py", frozenset({"scope_auditoria"})) == []


def test_a_trilha_do_admin_passa_pelo_escopo_vivo():
    """`AuditLogViewSet` lê `AuditLog.objects` e o `get_queryset` aplica `scope_auditoria`, que usa o filtro de ano."""
    escopos = guarda.escopos_que_aplicam_o_filtro(APPS_CORE)
    assert "scope_auditoria" in escopos
    leituras = guarda.leituras_da_arvore(APPS_CORE)
    assert not [chave for chave in leituras if chave.startswith("views/admin.py::AuditLogViewSet")]


# Os modelos cujas linhas `scope_auditoria` filtra: o evento (PR 2, por id), o bloqueio e o deslocamento (PR 3, pela janela do
# retrato), a compra, o registro, o cadastro, a ação e o plano (PR 5a, pelo ano do retrato e da linha viva) e o ciclo, a instância de
# ação e a demanda (PR 5b, pela linha viva e, no ciclo, pelo ano do retrato), em `services/trilha_agenda.py`.
FILTRADOS_NA_TRILHA = {
    "Solicitacao",
    "AvailabilityBlock",
    "Deslocamento",
    "DATCompra",
    "DATRegistro",
    "DATCadastro",
    "DATAcao",
    "PlanoFormacoes",
    "CicloAcoes",
    "AcaoInstancia",
    "Demanda",
}
# `Formacao` (o ano é o do plano) não grava linha na trilha: nenhum código escreve `model_name="Formacao"` (a exclusão do plano audita o
# `PlanoFormacoes`, e a trilha dele já é filtrada). O teste abaixo trava isso: se um dia gravar, entra na trilha ou na lista de pendentes.
SEM_LINHA_NA_TRILHA = {"Formacao"}


def test_a_formacao_nao_grava_linha_na_trilha():
    for arquivo in APPS_CORE.rglob("*.py"):
        if {"tests", "migrations"} & set(arquivo.parts):
            continue
        assert 'model_name="Formacao"' not in arquivo.read_text(encoding="utf-8"), arquivo


def test_a_trilha_filtra_todo_modelo_com_ano_e_nenhum_esta_pendente():
    """Cobertura da leitura não é cobertura de cada modelo: `scope_auditoria` tira as linhas de `Solicitacao`, de
    `AvailabilityBlock`, de `Deslocamento`, dos cinco modelos do DAT e (PR 5b) de ciclo, instância de ação e demanda. Todo modelo
    com ano é filtrado: a lista de pendentes está vazia (um modelo novo com ano que esqueça a trilha entra nela com o PR que a fecha).
    """
    pendentes = guarda.TRILHA_DOS_OUTROS_MODELOS_PENDENTE
    assert (
        set(pendentes) == set(guarda.MODELOS_COM_ANO) - FILTRADOS_NA_TRILHA - SEM_LINHA_NA_TRILHA
    ), "todo modelo com ano ou é filtrado, ou não grava linha, ou é pendente"
    assert pendentes == {}
    funcao = ast.parse(textwrap.dedent(inspect.getsource(scope_auditoria))).body[0]
    assert isinstance(funcao, ast.FunctionDef)
    fonte = "\n".join(ast.unparse(no) for no in funcao.body[1:])  # sem o docstring, que cita os modelos pendentes
    assert "model_name='Solicitacao'" in fonte
    assert "filtrar_linhas_da_agenda" in fonte, "o escopo chama o filtro de bloqueio e de deslocamento"
    assert "filtrar_linhas_do_dat" in fonte, "o escopo chama o filtro de compra, registro, cadastro, ação e plano"
    filtrados = sorted(modelo for modelo in pendentes if modelo in fonte)
    assert not filtrados, f"o escopo da trilha já filtra {filtrados}: tire o nome de TRILHA_DOS_OUTROS_MODELOS_PENDENTE"
    agenda = ast.parse(textwrap.dedent(inspect.getsource(filtrar_linhas_da_agenda))).body[0]
    texto_agenda = ast.unparse(agenda)
    assert "MODELO_DO_BLOQUEIO" in texto_agenda and "MODELO_DO_DESLOCAMENTO" in texto_agenda
    assert (trilha_agenda.MODELO_DO_BLOQUEIO, trilha_agenda.MODELO_DO_DESLOCAMENTO) == (
        "AvailabilityBlock",
        "Deslocamento",
    )
    # `EncaminhamentoDemanda` não é um modelo com ano: a linha dele segue a demanda
    assert set(trilha_agenda.MODELOS_DO_DAT_NA_TRILHA) - {"EncaminhamentoDemanda"} == FILTRADOS_NA_TRILHA - {
        "Solicitacao",
        "AvailabilityBlock",
        "Deslocamento",
    }
    for (
        linha
    ) in (
        trilha_agenda.LINHAS_DO_DAT
    ):  # cada modelo da trilha aponta para um modelo que existe e para o campo do ano dele
        assert linha.tabela._meta.get_field(linha.campo_do_ano.split("__")[0])


def test_os_servicos_de_evento_que_chegam_a_diretoria_estao_na_guarda():
    assert {"relacionamento_historico.py", "horas_formacao.py"} <= set(guarda.SERVICOS_DE_LEITURA)


def test_a_cobertura_de_uma_leitura_nao_cobre_a_outra_da_mesma_funcao():
    fonte = (
        "from apps.core.models import Solicitacao\n"
        "from apps.core.services.visibilidade_ano import q_visivel_solicitacao\n\n\n"
        "def listar(request):\n"
        "    a = Solicitacao.objects.filter(q_visivel_solicitacao(request.user))\n"
        "    b = Solicitacao.objects.count()\n"
        "    return a, b\n"
    )
    assert achar(fonte) == ["views_x.py::listar::Solicitacao"]


def test_a_segunda_leitura_da_mesma_funcao_tem_chave_propria():
    """Sem isso, uma leitura nova numa função já listada passaria na chave da primeira."""
    fonte = (
        "from apps.core.models import Solicitacao\n\n\n"
        "def listar(request):\n"
        "    a = Solicitacao.objects.all()\n"
        "    b = Solicitacao.objects.count()\n"
        "    c = Solicitacao.objects.first()\n"
        "    return a, b, c\n"
    )
    assert achar(fonte) == [
        "views_x.py::listar::Solicitacao",
        "views_x.py::listar::Solicitacao#2",
        "views_x.py::listar::Solicitacao#3",
    ]


@pytest.mark.parametrize(
    "cabecalho",
    [
        "import apps.core.services.visibilidade_ano as va",
        "from apps.core.services import visibilidade_ano as va",
    ],
)
def test_visibilidade_importada_com_apelido_ou_pelo_modulo_cobre(cabecalho):
    corpo = "return Solicitacao.objects.filter(va.q_visivel_solicitacao(request.user))"
    assert achar(listar(corpo, "from apps.core.models import Solicitacao\n" + cabecalho + "\n\n\n")) == []


def test_nome_importado_com_apelido_cobre():
    fonte = (
        "from apps.core.models import Solicitacao\n"
        "from apps.core.services.visibilidade_ano import q_visivel_solicitacao as visivel\n\n\n"
        "def listar(request):\n    return Solicitacao.objects.filter(visivel(request.user))\n"
    )
    assert achar(fonte) == []


def test_import_pelo_caminho_completo_cobre():
    fonte = (
        "import apps.core.services.visibilidade_ano\n"
        "from apps.core.models import Solicitacao\n\n\n"
        "def listar(request):\n"
        "    return Solicitacao.objects.filter(apps.core.services.visibilidade_ano.q_visivel_solicitacao(request.user))\n"
    )
    assert achar(fonte) == []


def test_modelo_importado_com_apelido_ou_pelo_modulo_tambem_e_achado():
    apelido = "from apps.core.models import Solicitacao as Evento\n\n\ndef f():\n    return Evento.objects.all()\n"
    modulo = "from apps.core import models\n\n\ndef f():\n    return models.Solicitacao.objects.all()\n"
    assert achar(apelido) == ["views_x.py::f::Solicitacao"]
    assert achar(modulo) == ["views_x.py::f::Solicitacao"]


def test_outros_modelos_e_o_que_nao_e_o_gerenciador_nao_contam():
    fonte = "from x import Municipio\n\ndef f():\n    Municipio.objects.all()\n    return Solicitacao.por_fora\n"
    assert achar(fonte) == []


def test_leitura_no_nivel_do_modulo_tem_chave_propria():
    assert achar("X = Solicitacao.objects.all()\n") == ["views_x.py::<modulo>::Solicitacao"]


@pytest.mark.parametrize(
    "escrita",
    [
        "Solicitacao.objects.create(a=1)",
        "Solicitacao.objects.bulk_create([])",
        "Solicitacao.objects.bulk_update([], ['a'])",
        "Solicitacao.objects.filter(pk=1).update(a=1)",
        "Solicitacao.objects.filter(pk=1).delete()",
        "Solicitacao.objects.get_or_create(a=1)",
        "Solicitacao.objects.update_or_create(a=1)",
        "Solicitacao.objects.filter(pk__in=ids).exclude(a=1).update(a=2)",
    ],
)
def test_escrita_nao_conta_como_leitura(escrita):
    assert achar(f"def f(ids):\n    {escrita}\n") == []


def test_select_for_update_e_leitura_nao_escrita():
    """É o lock do lote de aprovar, que o desenho manda filtrar."""
    fonte = "def f(ids):\n    return Solicitacao.objects.select_for_update().filter(id__in=ids)\n"
    assert achar(fonte) == ["views_x.py::f::Solicitacao"]


def test_o_queryset_de_classe_tem_o_mesmo_rotulo_do_get_queryset():
    so_o_atributo = "class V:\n    queryset = Solicitacao.objects.all()\n"
    so_o_metodo = "class V:\n    def get_queryset(self):\n        return Solicitacao.objects.all()\n"
    assert achar(so_o_atributo) == achar(so_o_metodo) == ["views_x.py::V.get_queryset::Solicitacao"]


def test_o_queryset_de_classe_coberto_pelo_get_queryset_da_mesma_classe():
    fonte = (
        "from apps.core.services.visibilidade_ano import q_visivel_solicitacao\n\n\n"
        "class V:\n"
        "    queryset = Solicitacao.objects.all()\n\n"
        "    def get_queryset(self):\n"
        "        return super().get_queryset().filter(q_visivel_solicitacao(self.request.user))\n"
    )
    assert achar(fonte) == []


def test_o_queryset_de_classe_sem_filtro_no_get_queryset_e_achado():
    fonte = (
        "from apps.core.services.visibilidade_ano import q_visivel_solicitacao\n\n\n"
        "class V:\n"
        "    queryset = Solicitacao.objects.all()\n\n"
        "    def get_queryset(self):\n        return super().get_queryset()\n\n"
        "    def outro(self):\n        return q_visivel_solicitacao(self.request.user)\n"
    )
    assert achar(fonte) == ["views_x.py::V.get_queryset::Solicitacao"]


def test_o_queryset_com_o_filtro_na_propria_cadeia_nao_e_achado():
    fonte = (
        "from apps.core.services.visibilidade_ano import q_visivel_solicitacao\n\n\n"
        "class V:\n    queryset = Solicitacao.objects.filter(q_visivel_solicitacao(None))\n"
    )
    assert achar(fonte) == []


def test_funcao_aninhada_e_classe_dentro_de_funcao_tem_o_caminho_completo():
    fonte = "def a():\n    def b():\n        return Solicitacao.objects.all()\n    return b\n"
    assert achar(fonte) == ["views_x.py::a.b::Solicitacao"]


def test_leitura_em_metodo_assincrono():
    fonte = "class V:\n    async def get(self):\n        return Solicitacao.objects.all()\n"
    assert achar(fonte) == ["views_x.py::V.get::Solicitacao"]


# ---------------------------------------------------------------------------------------------------------------
# 4. A lista: rótulo, comentário e entradas vencidas
# ---------------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "entrada",
    [("", "sem rótulo"), ("talvez", "rótulo que não existe"), ("regra", ""), ("pendente", "   ")],
)
def test_entrada_sem_rotulo_conhecido_ou_sem_comentario_reprova(entrada):
    assert guarda.entradas_invalidas({"a.py::f::Solicitacao": entrada}) == ["a.py::f::Solicitacao"]


def test_so_os_tres_rotulos_do_pr_1_valem():
    """`vaza_aceito` só nasce no PR 7, com tela, motivo e data do aceite de Matheus."""
    assert guarda.ROTULOS == {"maquina", "regra", "pendente"}


@pytest.fixture
def arvore_sintetica(tmp_path):
    """Uma árvore mínima no formato de `apps/core`, com uma view que lê `Solicitacao` sem filtro."""
    raiz = tmp_path / "core"
    raiz.mkdir()
    (raiz / "views_x.py").write_text(VIEW_QUE_ESQUECEU, encoding="utf-8")
    return raiz


CHAVES_DA_VIEW = ["views_x.py::Painel.total::Solicitacao", "views_x.py::listar::Solicitacao"]


def test_leitura_nova_numa_arvore_sem_lista_reprova_e_nomeia_a_leitura(arvore_sintetica):
    achados = guarda.verificar(arvore_sintetica, allowlist={})
    assert achados.fora_da_lista == CHAVES_DA_VIEW
    assert achados.obsoletas == [] and achados.invalidas == []
    assert not achados.vazio()


def test_leitura_listada_com_rotulo_e_comentario_passa(arvore_sintetica):
    lista = {
        "views_x.py::listar::Solicitacao": ("pendente", "PR 2 aplica o filtro"),
        "views_x.py::Painel.total::Solicitacao": ("maquina", "contagem da rota de máquina"),
    }
    assert guarda.verificar(arvore_sintetica, allowlist=lista).vazio()


def test_so_uma_das_duas_leituras_listada_continua_reprovando_a_outra(arvore_sintetica):
    lista = {"views_x.py::listar::Solicitacao": ("regra", "choque de horário")}
    assert guarda.verificar(arvore_sintetica, allowlist=lista).fora_da_lista == [
        "views_x.py::Painel.total::Solicitacao"
    ]


def test_entrada_vencida_reprova(arvore_sintetica):
    """Cobriu ou apagou a leitura? A entrada tem de sair, senão a lista guarda lixo."""
    lista = {chave: ("pendente", "x") for chave in CHAVES_DA_VIEW}
    lista["views_x.py::antiga::Solicitacao"] = ("pendente", "a função não existe mais")
    achados = guarda.verificar(arvore_sintetica, allowlist=lista)
    assert achados.obsoletas == ["views_x.py::antiga::Solicitacao"]
    assert achados.fora_da_lista == []


def test_leitura_coberta_com_entrada_na_lista_reprova_como_vencida(arvore_sintetica):
    corpo = "return Solicitacao.objects.filter(q_visivel_solicitacao(request.user))"
    (arvore_sintetica / "views_x.py").write_text(listar(corpo), encoding="utf-8")
    lista = {"views_x.py::listar::Solicitacao": ("pendente", "x")}
    assert guarda.verificar(arvore_sintetica, allowlist=lista).obsoletas == ["views_x.py::listar::Solicitacao"]


ESCOPO_VIVO = """\
from apps.core.services.visibilidade_ano import q_visivel_solicitacao


def scope_solicitacoes(qs, user):
    return qs.filter(q_visivel_solicitacao(user))


def scope_meus_eventos(qs, user):
    return qs
"""


def test_a_funcao_de_escopo_so_cobre_quando_a_definicao_dela_usa_a_visibilidade(tmp_path):
    raiz = tmp_path / "core"
    (raiz / "services").mkdir(parents=True)
    corpo = "return scope_solicitacoes(Solicitacao.objects.all(), request.user)"
    (raiz / "views_x.py").write_text(listar(corpo, SO_O_MODELO), encoding="utf-8")
    escopo = raiz / "services" / "solicitacao_scope.py"
    escopo.write_text("def scope_solicitacoes(qs, user):\n    return qs\n", encoding="utf-8")
    assert guarda.escopos_que_aplicam_o_filtro(raiz) == frozenset()
    assert guarda.verificar(raiz, allowlist={}).fora_da_lista == ["views_x.py::listar::Solicitacao"]
    # o PR 2 põe o filtro por dentro: as leituras que passam por ela ficam cobertas, e as entradas dela vencem
    escopo.write_text(ESCOPO_VIVO, encoding="utf-8")
    assert guarda.escopos_que_aplicam_o_filtro(raiz) == frozenset({"scope_solicitacoes"})
    assert guarda.verificar(raiz, allowlist={}).vazio()


def test_a_funcao_de_escopo_fora_do_arquivo_so_cobre_quando_a_definicao_dela_usa_a_visibilidade(tmp_path):
    """Os helpers dos painéis (Google e mapa) valem como escopo vivo só quando o filtro mora dentro deles."""
    raiz = tmp_path / "core"
    (raiz / "views_gcal").mkdir(parents=True)
    corpo = "return _filter_events_queryset(request, Solicitacao.objects.all())"
    (raiz / "views_x.py").write_text(listar(corpo, SO_O_MODELO), encoding="utf-8")
    helper = raiz / "views_gcal" / "helpers.py"
    helper.write_text("def _filter_events_queryset(request, base_qs):\n    return base_qs\n", encoding="utf-8")
    assert guarda.escopos_fora_do_arquivo_que_aplicam_o_filtro(raiz) == frozenset()
    assert guarda.verificar(raiz, allowlist={}).fora_da_lista == ["views_x.py::listar::Solicitacao"]
    # o filtro entra por dentro do helper: as leituras que passam por ele ficam cobertas
    helper.write_text(
        "from apps.core.services.visibilidade_ano import q_visivel_solicitacao\n\n\n"
        "def _filter_events_queryset(request, base_qs):\n"
        "    return base_qs.filter(q_visivel_solicitacao(request.user))\n",
        encoding="utf-8",
    )
    assert guarda.escopos_fora_do_arquivo_que_aplicam_o_filtro(raiz) == frozenset({"_filter_events_queryset"})
    assert guarda.verificar(raiz, allowlist={}).vazio()


def test_sem_o_arquivo_declarado_o_helper_de_mesmo_nome_nao_vale_como_escopo(tmp_path):
    """Limite declarado: o scanner reconhece o escopo pelo NOME, na árvore inteira. Sem o arquivo declarado
    (`ESCOPOS_FORA_DO_ARQUIVO`) ele não existe como escopo vivo; com o arquivo canônico vivo, um homônimo sem filtro em
    outro arquivo seria tomado como coberto (revisão humana, não o scanner, pega isso)."""
    raiz = tmp_path / "core"
    raiz.mkdir()
    (raiz / "views_x.py").write_text(
        "from apps.core.models import Solicitacao\n"
        "from apps.core.services.visibilidade_ano import q_visivel_solicitacao\n\n\n"
        "def _filter_events_queryset(request, base_qs):\n"
        "    return base_qs.filter(q_visivel_solicitacao(request.user))\n\n\n"
        "def listar(request):\n"
        "    return _filter_events_queryset(request, Solicitacao.objects.all())\n",
        encoding="utf-8",
    )
    assert guarda.escopos_fora_do_arquivo_que_aplicam_o_filtro(raiz) == frozenset()
    assert guarda.verificar(raiz, allowlist={}).fora_da_lista == ["views_x.py::listar::Solicitacao"]


# ---------------------------------------------------------------------------------------------------------------
# 5. Leitura nova na árvore REAL e o script de linha de comando
# ---------------------------------------------------------------------------------------------------------------


@pytest.fixture
def copia_da_arvore(tmp_path):
    """Os arquivos que a guarda varre, copiados para fora do repositório (nada é escrito na árvore real)."""
    raiz = tmp_path / "core"
    for arquivo in [*guarda.arquivos_de_leitura(APPS_CORE), APPS_CORE / guarda.ARQUIVO_DOS_ESCOPOS]:
        destino = raiz / arquivo.relative_to(APPS_CORE)
        destino.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(arquivo, destino)
    return raiz


def test_a_copia_da_arvore_passa(copia_da_arvore):
    assert guarda.verificar(copia_da_arvore).vazio()


def test_leitura_nova_numa_view_real_reprova_sem_rotulo(copia_da_arvore):
    view = copia_da_arvore / "views_solicitacao.py"
    view.write_text(
        view.read_text(encoding="utf-8")
        + "\n\ndef leitor_esquecido(request):\n    return Solicitacao.objects.filter(status='aprovado')\n",
        encoding="utf-8",
    )
    achados = guarda.verificar(copia_da_arvore)
    assert achados.fora_da_lista == ["views_solicitacao.py::leitor_esquecido::Solicitacao"]
    assert achados.obsoletas == [] and achados.invalidas == []


def test_segunda_leitura_numa_funcao_ja_listada_reprova(copia_da_arvore):
    view = copia_da_arvore / "views_dashboard.py"
    fonte = view.read_text(encoding="utf-8")
    assert "def dashboard_overview" in fonte
    view.write_text(
        fonte + "\n\ndef dashboard_overview_extra(request):\n    return Solicitacao.objects.count()\n", encoding="utf-8"
    )
    assert guarda.verificar(copia_da_arvore).fora_da_lista == [
        "views_dashboard.py::dashboard_overview_extra::Solicitacao"
    ]


def test_leitura_nova_num_arquivo_novo_de_view_reprova(copia_da_arvore):
    (copia_da_arvore / "views_novo.py").write_text(VIEW_QUE_ESQUECEU, encoding="utf-8")
    novas = ["views_novo.py::Painel.total::Solicitacao", "views_novo.py::listar::Solicitacao"]
    assert guarda.verificar(copia_da_arvore).fora_da_lista == novas


@pytest.mark.parametrize(
    ("arquivo", "filtro", "leituras"),
    [
        (
            "views_gcal/helpers.py",
            'base_qs.filter(q_visivel_solicitacao(request.user), status="aprovado")',
            {
                "views_gcal/detail.py::DashboardEventsExportView.get::Solicitacao",
                "views_gcal/detail.py::DashboardEventsView.get::Solicitacao",
                "views_gcal/insights.py::SuccessRateView.get::Solicitacao",
                "views_gcal/insights.py::TopInsightsView.get::Solicitacao",
                "views_gcal/summary.py::AlertsSummaryView.get::Solicitacao",
            },
        ),
        (
            "views_gcal/helpers.py",
            "    qs = qs.filter(q_visivel_solicitacao(request.user))\n",
            {
                "views_gcal/summary.py::GCalListView.get::Solicitacao",
                "views_gcal/summary.py::GCalStatusSummaryView.get::Solicitacao",
            },
        ),
        (
            "views/metrics/map_metrics.py",
            "    queryset = queryset.filter(q_visivel_solicitacao(user))\n",
            {
                "views/metrics/map_metrics.py::metrics_map::Solicitacao",
                "views/metrics/map_metrics.py::metrics_map_coordinators::Solicitacao",
            },
        ),
    ],
)
def test_helper_dos_paineis_sem_o_filtro_reprova_as_leituras_que_passam_por_ele(
    copia_da_arvore, arquivo, filtro, leituras
):
    """Mutante: tirar o filtro do helper compartilhado reprova TODAS as leituras que contam com ele."""
    alvo = copia_da_arvore / arquivo
    fonte = alvo.read_text(encoding="utf-8")
    assert filtro in fonte
    sem = "" if filtro.startswith("    ") else filtro.replace("q_visivel_solicitacao(request.user), ", "")
    alvo.write_text(fonte.replace(filtro, sem), encoding="utf-8")
    assert set(guarda.verificar(copia_da_arvore).fora_da_lista) == leituras


@pytest.mark.parametrize(
    ("arquivo", "filtro", "sem", "leitura"),
    [
        (
            "views_gcal/detail.py",
            "Solicitacao.objects.filter(q_visivel_solicitacao(request.user))\n",
            "Solicitacao.objects\n",
            "views_gcal/detail.py::EventDetailAPIView.get::Solicitacao",
        ),
        (
            "views_dashboard.py",
            "qs_all = Solicitacao.objects.filter(q_visivel_solicitacao(request.user))",
            "qs_all = Solicitacao.objects.all()",
            "views_dashboard.py::dashboard_overview::Solicitacao",
        ),
        (
            "views/metrics/dashboard_metrics.py",
            "qs = Solicitacao.objects.filter(q_visivel_solicitacao(request.user), created_at__gte=cutoff)",
            "qs = Solicitacao.objects.filter(created_at__gte=cutoff)",
            "views/metrics/dashboard_metrics.py::productivity_metrics::Solicitacao",
        ),
    ],
)
def test_leitura_dos_paineis_sem_o_filtro_na_propria_cadeia_reprova(copia_da_arvore, arquivo, filtro, sem, leitura):
    alvo = copia_da_arvore / arquivo
    fonte = alvo.read_text(encoding="utf-8")
    assert filtro in fonte
    alvo.write_text(fonte.replace(filtro, sem, 1), encoding="utf-8")
    assert leitura in guarda.verificar(copia_da_arvore).fora_da_lista


@pytest.mark.parametrize(
    ("arquivo", "filtro", "sem", "leituras"),
    [
        (
            "views_availability.py",
            '        qs = qs.filter(q_visivel_vigente(user, "inicio", "fim", com_hora=True))\n',
            "",
            {
                "views_availability.py::AvailabilityBlockViewSet.get_queryset::AvailabilityBlock",
                "views_availability.py::AvailabilityBlockViewSet.get_queryset::AvailabilityBlock#2",
                "views_availability.py::AvailabilityBlockViewSet.get_queryset::AvailabilityBlock#3",
                "views_availability.py::AvailabilityBlockViewSet.get_queryset::AvailabilityBlock#4",
                "views_availability.py::AvailabilityBlockViewSet.get_queryset::AvailabilityBlock#5",
            },
        ),
        (
            "views_deslocamento.py",
            '        queryset = queryset.filter(q_visivel_vigente(user, "start_date", "end_date", com_hora=False))\n',
            "",
            {"views_deslocamento.py::DeslocamentoViewSet.get_queryset::Deslocamento"},
        ),
        (
            "services/monthly_grid_service.py",
            '        blocks_q = blocks_q.filter(q_visivel_vigente(para, "inicio", "fim", com_hora=True))\n',
            "        pass\n",
            {"services/monthly_grid_service.py::build_monthly_grid::AvailabilityBlock"},
        ),
        (
            "services/monthly_grid_service.py",
            '        deslocamentos_q = deslocamentos_q.filter(q_visivel_vigente(para, "start_date", "end_date", com_hora=False))\n',
            "        pass\n",
            {"services/monthly_grid_service.py::build_monthly_grid::Deslocamento"},
        ),
        (
            "services/monthly_grid_service.py",
            "        events_q = events_q.filter(q_visivel_solicitacao(para))\n",
            "        pass\n",
            {
                "services/monthly_grid_service.py::build_monthly_grid::Solicitacao",
                "services/monthly_grid_service.py::build_monthly_grid::Solicitacao#2",
            },
        ),
    ],
)
def test_leitura_da_agenda_sem_o_filtro_reprova(copia_da_arvore, arquivo, filtro, sem, leituras):
    """Mutante do PR 3: tirar o filtro de bloqueio, de deslocamento ou de evento (na Grade) reprova as leituras dele."""
    alvo = copia_da_arvore / arquivo
    fonte = alvo.read_text(encoding="utf-8")
    assert filtro in fonte, filtro
    alvo.write_text(fonte.replace(filtro, sem, 1), encoding="utf-8")
    assert set(guarda.verificar(copia_da_arvore).fora_da_lista) == leituras


@pytest.mark.parametrize(
    ("arquivo", "filtro", "sem", "ocorrencia", "leitura"),
    [
        (
            "views/dat_module.py",
            'return super().get_queryset().filter(q_visivel_ano(self.request.user, "ano_uso"))',
            "return super().get_queryset()",
            1,
            "views/dat_module.py::DATCompraViewSet.get_queryset::DATCompra",
        ),
        (
            "views/dat_module.py",
            'return super().get_queryset().filter(q_visivel_ano(self.request.user, "ano"))',
            "return super().get_queryset()",
            1,
            "views/dat_module.py::DATAcaoViewSet.get_queryset::DATAcao",
        ),
        (
            "views/dat_module.py",
            'return super().get_queryset().filter(q_visivel_ano(self.request.user, "ano"))',
            "return super().get_queryset()",
            2,
            "views/dat_module.py::DATCadastroViewSet.get_queryset::DATCadastro",
        ),
        (
            "views/dat.py",
            'return super().get_queryset().filter(q_visivel_ano(self.request.user, "ano"))',
            "return super().get_queryset()",
            1,
            "views/dat.py::DATRegistroViewSet.get_queryset::DATRegistro",
        ),
        (
            "views/plano_formacoes.py",
            'return super().get_queryset().filter(q_visivel_ano(self.request.user, "ano"))',
            "return super().get_queryset()",
            1,
            "views/plano_formacoes.py::PlanoFormacoesViewSet.get_queryset::PlanoFormacoes",
        ),
        (
            "views_options.py",
            'PlanoFormacoes.objects.filter(q_visivel_ano(user, "ano"), projeto=OuterRef("pk"))',
            'PlanoFormacoes.objects.filter(projeto=OuterRef("pk"))',
            1,
            "views_options.py::_projetos_options_data::PlanoFormacoes",
        ),
        (
            "views/metrics/map_metrics.py",
            '_compras_validas().filter(q_visivel_ano(user, "ano_uso"))',
            "_compras_validas()",
            1,
            "views/metrics/map_metrics.py::_pares_de_compra::DATCompra",
        ),
    ],
)
def test_leitura_do_dat_sem_o_filtro_reprova(copia_da_arvore, arquivo, filtro, sem, ocorrencia, leitura):
    """Mutante do PR 5a: tirar o filtro de ano de compra, registro, cadastro, ação, plano ou do mapa de compras reprova a leitura."""
    alvo = copia_da_arvore / arquivo
    fonte = alvo.read_text(encoding="utf-8")
    assert fonte.count(filtro) >= ocorrencia, filtro
    partes = fonte.split(filtro)
    alvo.write_text(filtro.join(partes[:ocorrencia]) + sem + filtro.join(partes[ocorrencia:]), encoding="utf-8")
    assert guarda.verificar(copia_da_arvore).fora_da_lista == [leitura]


@pytest.mark.parametrize(
    ("arquivo", "filtro", "sem", "leitura"),
    [
        (
            "views/acoes_notificacao.py",
            '.filter(q_visivel_ano(user, "ano"))',
            "",
            "views/acoes_notificacao.py::_visible_cycles_queryset_for_user::CicloAcoes",
        ),
        (
            "views/acoes_notificacao.py",
            '.filter(q_visivel_ano(user, "ciclo__ano"))',
            "",
            "views/acoes_notificacao.py::_visible_actions_queryset_for_user::AcaoInstancia",
        ),
        (
            "views/relacionamento.py",
            "super().get_queryset().filter(q_visivel_demanda(self.request.user))",
            "super().get_queryset()",
            "views/relacionamento.py::DemandaViewSet.get_queryset::Demanda",
        ),
        (
            "views/relacionamento.py",
            "Demanda.objects.filter(q_visivel_demanda(request.user)).aggregate(",
            "Demanda.objects.aggregate(",
            "views/relacionamento.py::DemandaViewSet.resumo::Demanda",
        ),
        (
            "views/relacionamento.py",
            "q_visivel_demanda(request.user), data_contato__gte=anterior",
            "data_contato__gte=anterior",
            "views/relacionamento.py::DemandaViewSet.relatorio::Demanda",
        ),
        (
            "views/relacionamento.py",
            'Demanda.objects.filter(q_visivel_demanda(request.user), municipio_id=OuterRef("pk"))',
            'Demanda.objects.filter(municipio_id=OuterRef("pk"))',
            "views/relacionamento.py::MunicipioHistoricoViewSet.list::Demanda",
        ),
        (
            "services/relacionamento_historico.py",
            "Demanda.objects.filter(q_visivel_demanda(user), municipio=municipio)",
            "Demanda.objects.filter(municipio=municipio)",
            "services/relacionamento_historico.py::historico_do_municipio::Demanda",
        ),
        (
            "services/relacionamento_historico.py",
            'DATCompra.objects.filter(q_visivel_ano(user, "ano_uso"), municipio=municipio, ativo=True)',
            "DATCompra.objects.filter(municipio=municipio, ativo=True)",
            "services/relacionamento_historico.py::historico_do_municipio::DATCompra",
        ),
        (
            "services/relacionamento_historico.py",
            'Formacao.objects.filter(q_visivel_ano(user, "plano__ano"), plano__municipio=municipio, plano__ativo=True)',
            "Formacao.objects.filter(plano__municipio=municipio, plano__ativo=True)",
            "services/relacionamento_historico.py::historico_do_municipio::Formacao",
        ),
        (
            "views/metrics/dashboard_metrics.py",
            "        scope_auditoria(\n",
            "        tuple(\n",
            "views/metrics/dashboard_metrics.py::quality_metrics::AuditLog",
        ),
    ],
)
def test_leitura_do_pr_5b_sem_o_filtro_reprova(copia_da_arvore, arquivo, filtro, sem, leitura):
    """Mutante do PR 5b: tirar o filtro de ano do ciclo, da ação, da demanda, do histórico do município ou o escopo da trilha da
    taxa de retrabalho reprova a leitura."""
    alvo = copia_da_arvore / arquivo
    fonte = alvo.read_text(encoding="utf-8")
    assert fonte.count(filtro) == 1, filtro
    alvo.write_text(fonte.replace(filtro, sem, 1), encoding="utf-8")
    assert guarda.verificar(copia_da_arvore).fora_da_lista == [leitura]


def test_leitura_nova_num_servico_de_leitura_reprova(copia_da_arvore):
    servico = copia_da_arvore / "services" / "solicitacao_approval.py"
    servico.write_text(
        servico.read_text(encoding="utf-8")
        + "\n\ndef lote_novo(ids):\n    return Solicitacao.objects.filter(id__in=ids)\n",
        encoding="utf-8",
    )
    assert guarda.verificar(copia_da_arvore).fora_da_lista == [
        "services/solicitacao_approval.py::lote_novo::Solicitacao"
    ]


def _rodar_o_script(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run([sys.executable, str(SCRIPT), *args], capture_output=True, text=True, check=False)


def test_o_script_passa_na_arvore_de_hoje():
    resultado = _rodar_o_script()
    assert resultado.returncode == 0, resultado.stdout + resultado.stderr
    assert "nenhuma fora da lista" in resultado.stdout


def test_o_script_reprova_e_nomeia_a_leitura_nova(copia_da_arvore):
    view = copia_da_arvore / "views_solicitacao.py"
    view.write_text(
        view.read_text(encoding="utf-8") + "\n\ndef leitor_esquecido(request):\n    return Solicitacao.objects.all()\n",
        encoding="utf-8",
    )
    resultado = _rodar_o_script(str(copia_da_arvore))
    assert resultado.returncode == 1
    assert (
        "leitura sem o filtro de visibilidade e fora da lista: views_solicitacao.py::leitor_esquecido::Solicitacao"
        in resultado.stdout
    )
    assert resultado.stdout.count("fora da lista:") == 1  # nada além da leitura injetada


def test_o_script_reprova_a_entrada_vencida(copia_da_arvore):
    """A leitura some (função apagada): a entrada da lista passa a ser lixo e o script diz qual.

    Escolhe a entrada na própria lista (a primeira): cada PR de leitura tira as suas, e uma entrada fixa quebraria o
    teste do PR seguinte.
    """
    chave = sorted(guarda.ALLOWLIST)[0]
    arquivo = chave.partition("::")[0]
    modelo = chave.rsplit("::", 1)[1].split("#")[0]
    view = copia_da_arvore / arquivo
    fonte = view.read_text(encoding="utf-8")
    assert f"{modelo}.objects" in fonte
    view.write_text(fonte.replace(f"{modelo}.objects", "Outra.objects"), encoding="utf-8")
    resultado = _rodar_o_script(str(copia_da_arvore))
    assert resultado.returncode == 1
    assert chave in resultado.stdout
    assert "sem leitura correspondente" in resultado.stdout


# ---------------------------------------------------------------------------------------------------------------
# 6. Ajustes B (F6 do #2504, R2-10 do #2507): a decisão por capacidade junto da leitura filtrada, `NotificacaoInterna` e a chave posicional
# ---------------------------------------------------------------------------------------------------------------

VIEW_QUE_DECIDE_POR_CAPACIDADE = """\
from apps.core.models import Solicitacao
from apps.core.services.visibilidade_ano import q_visivel_solicitacao


def listar(request):
    qs = Solicitacao.objects.filter(q_visivel_solicitacao(request.user))
    if request.user.is_superuser:
        return qs
    return qs.filter(usuario=request.user)


class Painel:
    def total(self, request):
        if user_has_any_perm(request.user, "manage_admin_registries"):
            return Solicitacao.objects.filter(q_visivel_solicitacao(request.user)).count()
        return 0
"""


def test_a_regra_da_capacidade_acusa_a_funcao_que_mistura_a_leitura_filtrada_com_is_superuser_ou_a_capacidade_do_dat():
    achadas = guarda.capacidade_na_leitura(VIEW_QUE_DECIDE_POR_CAPACIDADE, "views_x.py")
    assert sorted(achadas) == ["views_x.py::Painel.total", "views_x.py::listar"]


@pytest.mark.parametrize(
    "fonte",
    [
        # o controle negativo: só a leitura filtrada
        "from apps.core.services.visibilidade_ano import q_visivel_solicitacao\n"
        "def f(request):\n    return Solicitacao.objects.filter(q_visivel_solicitacao(request.user))\n",
        # só a capacidade, sem leitura filtrada
        "def f(request):\n    return request.user.is_superuser or user_has_any_perm(request.user, 'manage_admin_registries')\n",
        # outra capacidade qualquer junto da leitura filtrada
        "from apps.core.services.visibilidade_ano import q_visivel_solicitacao\n"
        "def f(request):\n    if user_has_any_perm(request.user, 'view_all_availability'):\n"
        "        return Solicitacao.objects.filter(q_visivel_solicitacao(request.user))\n",
    ],
    ids=["so_a_leitura", "so_a_capacidade", "outra_capacidade"],
)
def test_a_regra_da_capacidade_nao_acusa_o_que_nao_mistura(fonte):
    assert guarda.capacidade_na_leitura(fonte, "views_x.py") == []


def test_a_funcao_que_mistura_reprova_a_arvore_e_a_lista_de_capacidade_a_libera(tmp_path):
    raiz = tmp_path / "core"
    raiz.mkdir()
    (raiz / "views_x.py").write_text(VIEW_QUE_DECIDE_POR_CAPACIDADE, encoding="utf-8")
    achados = guarda.verificar(raiz, allowlist={}, capacidade={})
    assert achados.capacidade == ("views_x.py::Painel.total", "views_x.py::listar")
    assert not achados.vazio()
    liberadas = {"views_x.py::Painel.total": "outra decisão", "views_x.py::listar": "outra decisão"}
    assert guarda.verificar(raiz, allowlist={}, capacidade=liberadas).capacidade == ()
    assert guarda.capacidade_obsoleta(raiz, liberadas) == []
    assert guarda.capacidade_obsoleta(raiz, {**liberadas, "views_x.py::sumiu": "x"}) == ["views_x.py::sumiu"]


def test_a_regra_da_capacidade_nao_da_falso_positivo_na_arvore_de_hoje():
    """Rodada na árvore real: as três funções que misturam estão na lista (cada uma com o porquê) e nenhuma entrada da lista é lixo."""
    assert set(guarda.capacidade_da_arvore(APPS_CORE)) == set(guarda.CAPACIDADE_NA_LEITURA)
    assert guarda.capacidade_obsoleta(APPS_CORE) == []
    assert all(texto.strip() for texto in guarda.CAPACIDADE_NA_LEITURA.values())
    assert guarda.verificar(APPS_CORE).capacidade == ()


def test_uma_leitura_filtrada_que_passa_a_decidir_por_capacidade_numa_view_real_reprova(copia_da_arvore):
    """Mutante: a view real ganha `if request.user.is_superuser` na mesma função de uma leitura com `q_visivel_*`."""
    view = copia_da_arvore / "views_dashboard.py"
    fonte = view.read_text(encoding="utf-8")
    assert fonte.count("q_visivel_solicitacao") >= 1
    view.write_text(
        fonte + "\n\ndef painel_do_superusuario(request):\n"
        "    if request.user.is_superuser:\n"
        "        return Solicitacao.objects.filter(q_visivel_solicitacao(request.user)).count()\n"
        "    return 0\n",
        encoding="utf-8",
    )
    achados = guarda.verificar(copia_da_arvore)
    assert achados.capacidade == ("views_dashboard.py::painel_do_superusuario",)
    resultado = _rodar_o_script(str(copia_da_arvore))
    assert resultado.returncode == 1
    assert "views_dashboard.py::painel_do_superusuario" in resultado.stdout
    assert "quem vê o histórico é só `ve_historico`" in resultado.stdout


def test_tirar_o_filtro_das_notificacoes_reprova_a_leitura():
    """`NotificacaoInterna` não está em `MODELOS_COM_ANO` (não tem ano), mas a guarda a LÊ: tirar o filtro do `get_queryset` passava calado."""
    assert "NotificacaoInterna" in guarda.MODELOS_LIDOS_ALEM_DOS_COM_ANO
    assert "NotificacaoInterna" not in guarda.MODELOS_COM_ANO


def test_tirar_o_filtro_de_notificacoes_numa_copia_da_arvore_reprova(copia_da_arvore):
    alvo = copia_da_arvore / "views" / "acoes_notificacao.py"
    fonte = alvo.read_text(encoding="utf-8")
    filtro = 'q_visivel_ano(self.request.user, "acao_instancia__ciclo__ano")'
    assert fonte.count(filtro) == 1, "o filtro de ano do `get_queryset` das notificações mudou: ajuste o mutante"
    alvo.write_text(fonte.replace(filtro, "Q()", 1), encoding="utf-8")
    achados = guarda.verificar(copia_da_arvore)
    assert achados.fora_da_lista == [
        "views/acoes_notificacao.py::NotificacaoInternaViewSet.get_queryset::NotificacaoInterna"
    ]


def test_o_script_avisa_que_a_chave_posicional_pode_estar_na_leitura_errada(copia_da_arvore):
    """R2-10: tirar o `q_visivel_solicitacao(None)` de `eventos_do_corrente` na pendência faz a guarda acusar `#2` (a leitura que está certa);
    a mensagem agora diz que a chave é posicional e que a quebrada pode ser a que ficou sem sufixo."""
    alvo = copia_da_arvore / "views" / "dat_module.py"
    fonte = alvo.read_text(encoding="utf-8")
    filtro = "q_visivel_solicitacao(None),\n            municipio_id=OuterRef"
    assert fonte.count(filtro) == 1
    alvo.write_text(fonte.replace(filtro, "municipio_id=OuterRef", 1), encoding="utf-8")
    resultado = _rodar_o_script(str(copia_da_arvore))
    assert resultado.returncode == 1
    assert "views/dat_module.py::DATCompraViewSet.pendencias::Solicitacao#2" in resultado.stdout
    assert "é POSICIONAL" in resultado.stdout and "SEM sufixo" in resultado.stdout
