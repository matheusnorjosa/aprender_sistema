"""
Virada de ano, PR 4 de 7: painéis, relatórios, mapa e telas do Google para pessoas respeitam o ano (interruptor
desligado por padrão).

Cenário: hoje é 10/01/2027 e a data de corte é 06/01/2027 (campo `corte` do `Config`), então o ano de 2026 já é histórico
para quem não é do DAT nem superusuário. O "mundo" tem quatro eventos aprovados: novembro de 2026 e dezembro de 2026
(histórico), o que começa em 31/12 e termina em 01/01 (cláusula da virada, visível) e o de 08/01/2027 (corrente).

Regra (decisão de Matheus, 22/12/2026, #2458): só o superusuário e o DAT veem o histórico. O Controle NUNCA o vê, e não
existe liberação por mês.

O que estes testes travam:

- ligado, quem é do histórico (superusuário e DAT) vê tudo; o Controle e a Diretoria veem só o corrente;
- o número e a lista nunca divergem: contador, painel, exportação CSV e JSON, detalhe por id e lista saem do mesmo recorte
  (um número maior que a lista revelaria o histórico), e o evento escondido dá a mesma resposta do id que não existe;
- desligado (variável de ambiente ou campo `ativo`), o sistema é IGUAL ao de antes: mesma resposta e mesmas consultas SQL
  do código sem o filtro (o filtro vira `Q()` nos testes de identidade);
- quem levava 403 segue levando 403; o custo de consultas do mecanismo ligado é constante (sem N+1).

O ranking de formadores (`/api/metrics/team/formadores/`) é do PR 2 e tem teste lá. Nenhuma destas rotas usa cache de
resposta: não há chave de cache a separar por papel (um teste prova que a resposta de quem vê o histórico não vaza para
quem não vê, em seguida, no mesmo processo).
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false, reportUnknownLambdaType=false

from __future__ import annotations

import csv
import io
import re
from collections.abc import Callable, Iterator
from contextlib import ExitStack, contextmanager
from typing import Any, NamedTuple
from unittest import mock

from django.core.cache import cache
from django.db import connection
from django.db.models import Q
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

import pytest

from apps.core.models import Gerencia, Municipio, Participation, Solicitacao, Usuario
from apps.core.tests.factories import (
    MunicipioFactory,
    SolicitacaoFactory,
    UsuarioFactory,
    com_pacote_da_diretoria,
    com_pacote_do_controle,
    com_pacote_do_dat,
    com_papel,
)
from apps.core.tests.virada_apoio import em, gravar_config, hoje

pytestmark = pytest.mark.django_db

CORTE = "2027-01-06"  # o 2026 vira histórico a partir de 06/01/2027; "hoje" nos testes é 10/01/2027


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture(autouse=True)
def _relogio():
    """10/01/2027, 12h em Fortaleza, para o teste inteiro: o `created_at` dos eventos e o `now()` das telas valem isto."""
    with hoje(2027, 1, 10):
        yield


@pytest.fixture
def ligada(settings):
    """Os dois níveis ligados, com a data de corte de 06/01/2027."""
    settings.VIRADA_DE_ANO_ATIVA = True
    gravar_config(ativo=True, corte=CORTE, historico_liberada=True)


# ---------------------------------------------------------------------------------------------------------------
# O mundo e as pessoas
# ---------------------------------------------------------------------------------------------------------------


class Mundo(NamedTuple):
    nov: Solicitacao  # 05/11/2026: histórico
    dez: Solicitacao  # 15/12/2026: histórico
    virada: Solicitacao  # 31/12/2026 22h a 01/01/2027 02h: cruza a virada, visível
    jan: Solicitacao  # 08/01/2027: corrente
    municipio: Municipio

    @property
    def todos(self) -> set[int]:
        return {self.nov.pk, self.dez.pk, self.virada.pk, self.jan.pk}

    @property
    def corrente(self) -> set[int]:
        return {self.virada.pk, self.jan.pk}

    @property
    def nos_ultimos_30_dias(self) -> set[int]:
        """A janela fixa de 30 dias de `top-projects` e `by-uf` (de 11/12/2026 a 10/01/2027): sem novembro."""
        return self.todos - {self.nov.pk}


def _evento(municipio: Municipio, inicio, fim, **extra: Any) -> Solicitacao:
    return SolicitacaoFactory(status="aprovado", municipio=municipio, inicio=inicio, fim=fim, **extra)


@pytest.fixture
def mundo() -> Mundo:
    municipio = MunicipioFactory(uf="CE")
    return Mundo(
        nov=_evento(municipio, em(2026, 11, 5, 9), em(2026, 11, 5, 11)),
        dez=_evento(municipio, em(2026, 12, 15, 9), em(2026, 12, 15, 11)),
        virada=_evento(municipio, em(2026, 12, 31, 22), em(2027, 1, 1, 2)),
        jan=_evento(municipio, em(2027, 1, 8, 9), em(2027, 1, 8, 11)),
        municipio=municipio,
    )


def _dat() -> Usuario:
    usuario = UsuarioFactory()
    com_pacote_do_dat(usuario)
    return usuario


def _controle() -> Usuario:
    usuario = UsuarioFactory()
    com_pacote_do_controle(usuario)
    return usuario


def _diretoria() -> Usuario:
    usuario = UsuarioFactory()
    com_pacote_da_diretoria(usuario)
    return usuario


def _cliente(usuario: Usuario) -> APIClient:
    cliente = APIClient()
    cliente.force_authenticate(user=usuario)
    return cliente


def _json(resposta) -> Any:
    assert resposta.status_code == 200, resposta.content
    return resposta.json()


class Ator(NamedTuple):
    usuario: Usuario
    ve: str  # "tudo" (histórico: superusuário e DAT) ou "corrente" (todos os outros, o Controle inclusive)


@pytest.fixture(params=["superusuario", "dat", "controle"])
def ator_do_google(request, ligada) -> Ator:
    """Quem passa pela permissão das telas do Google e dos relatórios (superusuário, DAT, Controle), ligado."""
    nome = request.param
    if nome == "superusuario":
        return Ator(UsuarioFactory(superuser=True), "tudo")
    if nome == "dat":
        return Ator(_dat(), "tudo")
    return Ator(_controle(), "corrente")


def esperado(mundo: Mundo, ator: Ator) -> set[int]:
    return mundo.todos if ator.ve == "tudo" else mundo.corrente


# ---------------------------------------------------------------------------------------------------------------
# O que cada rota devolve: o conjunto de eventos (ids) ou a contagem
# ---------------------------------------------------------------------------------------------------------------

URL_GCAL = "/api/gcal"


def _ids_lista_de_eventos(c: APIClient) -> set[int]:
    return {e["id"] for e in _json(c.get(f"{URL_GCAL}/dashboard/events/?page_size=100"))["results"]}


def _ids_exportacao_json(c: APIClient) -> set[int]:
    return {e["id"] for e in _json(c.get(f"{URL_GCAL}/dashboard/events/export/?export_format=json"))["results"]}


def _ids_exportacao_csv(c: APIClient) -> set[int]:
    resposta = c.get(f"{URL_GCAL}/dashboard/events/export/?export_format=csv")
    assert resposta.status_code == 200, resposta.content
    linhas = list(csv.reader(io.StringIO(resposta.content.decode("utf-8-sig"))))
    assert linhas[0][0] == "id"
    return {int(linha[0]) for linha in linhas[1:]}


def _ids_lista_do_google(c: APIClient) -> set[int]:
    return {e["id"] for e in _json(c.get(f"{URL_GCAL}/list/?page_size=100"))["results"]}


def _ids_por_detalhe(mundo: Mundo) -> Callable[[APIClient], set[int]]:
    def _ler(c: APIClient) -> set[int]:
        return {
            e.pk
            for e in (mundo.nov, mundo.dez, mundo.virada, mundo.jan)
            if c.get(f"{URL_GCAL}/dashboard/events/{e.pk}/detail/").status_code == 200
        }

    return _ler


def _soma(corpo: dict[str, Any], *chaves: str) -> int:
    return sum(corpo[chave] for chave in chaves)


LEITORES_DE_IDS: dict[str, Callable[[APIClient], set[int]]] = {
    "gcal: lista de eventos": _ids_lista_de_eventos,
    "gcal: exportação JSON": _ids_exportacao_json,
    "gcal: exportação CSV": _ids_exportacao_csv,
    "gcal: lista": _ids_lista_do_google,
}

# (nome, leitor da contagem, `True` se a janela é a fixa de 30 dias, sem novembro)
LEITORES_DE_CONTAGEM: dict[str, tuple[Callable[[APIClient], int], bool]] = {
    "gcal: resumo por status": (lambda c: _json(c.get(f"{URL_GCAL}/status-summary/"))["total"], False),
    "gcal: alertas": (
        lambda c: _soma(
            _json(c.get(f"{URL_GCAL}/dashboard/alerts/summary/")), "errors", "pending", "published", "none"
        ),
        False,
    ),
    "gcal: taxa de sucesso": (
        lambda c: _soma(
            _json(c.get(f"{URL_GCAL}/dashboard/insights/success-rate/")), "published", "error", "pending", "none"
        ),
        False,
    ),
    "gcal: métricas": (lambda c: sum(_json(c.get(f"{URL_GCAL}/dashboard/metrics/"))["counts"].values()), False),
    "gcal: top por município": (
        lambda c: sum(
            i["count"] for i in _json(c.get(f"{URL_GCAL}/dashboard/insights/top/?metric=municipios"))["items"]
        ),
        False,
    ),
    "gcal: top por projeto": (
        lambda c: sum(i["count"] for i in _json(c.get(f"{URL_GCAL}/dashboard/insights/top/?metric=projetos"))["items"]),
        False,
    ),
    "relatório: eventos por status": (
        lambda c: _json(c.get("/api/reports/status-counts/?start=2026-01-01&end=2027-12-31"))["data"]["total"],
        False,
    ),
    "relatório: aprovados por semana": (
        lambda c: sum(i["count"] for i in _json(c.get("/api/reports/weekly-approved/?weeks=52"))["data"]["items"]),
        False,
    ),
    "relatório: top projetos": (
        lambda c: sum(i["count"] for i in _json(c.get("/api/reports/top-projects/?limit=20"))["data"]["items"]),
        True,
    ),
    "relatório: por UF": (
        lambda c: sum(i["count"] for i in _json(c.get("/api/reports/by-uf/"))["data"]["items"]),
        True,
    ),
}


# ---------------------------------------------------------------------------------------------------------------
# Ligado: o recorte de cada papel, em todas as rotas do Google e dos relatórios
# ---------------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize("nome", sorted(LEITORES_DE_IDS))
def test_ligado_as_listas_do_google_mostram_so_o_que_o_papel_ve(ator_do_google, mundo, nome):
    assert LEITORES_DE_IDS[nome](_cliente(ator_do_google.usuario)) == esperado(mundo, ator_do_google)


def test_ligado_o_detalhe_por_id_so_abre_o_que_o_papel_ve(ator_do_google, mundo):
    cliente = _cliente(ator_do_google.usuario)
    assert _ids_por_detalhe(mundo)(cliente) == esperado(mundo, ator_do_google)


def test_ligado_o_evento_escondido_responde_igual_ao_id_que_nao_existe(ligada, mundo):
    """404 com o mesmo corpo: a resposta não revela que o evento do histórico existe."""
    cliente = _cliente(_controle())
    inexistente = cliente.get(f"{URL_GCAL}/dashboard/events/999999999/detail/")
    escondido = cliente.get(f"{URL_GCAL}/dashboard/events/{mundo.dez.pk}/detail/")
    assert inexistente.status_code == escondido.status_code == 404
    assert inexistente.json() == escondido.json()


@pytest.mark.parametrize("nome", sorted(LEITORES_DE_CONTAGEM))
def test_ligado_os_numeros_dos_paineis_e_relatorios_batem_com_a_lista(ator_do_google, mundo, nome):
    """O contador sai do mesmo recorte da lista: nenhum número maior que a lista, que revelaria o histórico."""
    leitor, so_30_dias = LEITORES_DE_CONTAGEM[nome]
    visiveis = esperado(mundo, ator_do_google)
    if so_30_dias:
        visiveis &= mundo.nos_ultimos_30_dias
    assert leitor(_cliente(ator_do_google.usuario)) == len(visiveis)


def test_ligado_a_deriva_do_google_lista_so_o_que_o_papel_ve(ator_do_google, mundo):
    Solicitacao.objects.update(gcal_status=Solicitacao.GCalStatus.PUBLISHED, gcal_payload_hash="velho")
    itens = _json(_cliente(ator_do_google.usuario).get(f"{URL_GCAL}/drift/"))["items"]
    assert {i["id"] for i in itens} == esperado(mundo, ator_do_google)


def test_ligado_os_erros_recentes_do_google_so_mostram_o_que_o_papel_ve(ator_do_google, mundo):
    Solicitacao.objects.update(gcal_status=Solicitacao.GCalStatus.ERROR, gcal_last_error="falhou")
    corpo = _json(_cliente(ator_do_google.usuario).get(f"{URL_GCAL}/dashboard/metrics/"))
    visiveis = esperado(mundo, ator_do_google)
    assert corpo["counts"]["ERROR"] == len(visiveis)
    assert {e["id"] for e in corpo["recent_errors"]} == visiveis


def test_ligado_o_filtro_de_janela_livre_nao_alcanca_o_historico_escondido(ligada, mundo):
    """`start` e `end` livres (e o `date_from`) continuam dentro do recorte do papel."""
    cliente = _cliente(_controle())
    por_data = _json(cliente.get(f"{URL_GCAL}/dashboard/events/?start=2020-01-01&end=2030-12-31&page_size=100"))
    por_data_google = _json(cliente.get(f"{URL_GCAL}/list/?date_from=2020-01-01&date_to=2030-12-31&page_size=100"))
    assert {e["id"] for e in por_data["results"]} == mundo.corrente
    assert {e["id"] for e in por_data_google["results"]} == mundo.corrente


def test_ligado_a_resposta_de_quem_ve_o_historico_nao_vaza_para_quem_nao_ve(ligada, mundo):
    """Sem cache de resposta nestas rotas: o DAT abre primeiro e o Controle, logo depois, não herda o que ele viu."""
    dat, controle = _cliente(_dat()), _cliente(_controle())
    assert _ids_lista_de_eventos(dat) == mundo.todos
    assert _ids_lista_de_eventos(controle) == mundo.corrente
    leitor, _ = LEITORES_DE_CONTAGEM["relatório: eventos por status"]
    assert leitor(dat) == 4
    assert leitor(controle) == 2


def test_ligado_o_contador_do_resumo_por_status_e_igual_ao_tamanho_da_lista(ator_do_google, mundo):
    cliente = _cliente(ator_do_google.usuario)
    total = _json(cliente.get(f"{URL_GCAL}/status-summary/"))["total"]
    assert total == len(_ids_lista_do_google(cliente)) == len(_ids_lista_de_eventos(cliente))


# ---------------------------------------------------------------------------------------------------------------
# Ligado: painel geral, mapa e painel de equipe (Diretoria, Controle e DAT)
# ---------------------------------------------------------------------------------------------------------------


def _pessoa() -> Usuario:
    return UsuarioFactory()


@pytest.fixture
def formadores(mundo) -> dict[str, Usuario]:
    """F em dezembro e em janeiro, G só em dezembro, H só no evento da virada (todos no papel de formador)."""
    pessoas: dict[str, Usuario] = {"F": _pessoa(), "G": _pessoa(), "H": _pessoa()}
    for evento, quem in [(mundo.dez, "F"), (mundo.jan, "F"), (mundo.dez, "G"), (mundo.virada, "H")]:
        Participation.objects.create(solicitacao=evento, usuario=pessoas[quem], role=Participation.Role.FORMADOR)
    return pessoas


@pytest.fixture(params=["superusuario", "dat", "diretoria"])
def ator_do_painel(request, ligada) -> Ator:
    """Quem lê o mapa e o painel de equipe: o histórico (superusuário, DAT) e a Diretoria (só o corrente). O Controle não
    abre essas rotas (403 pela permissão; ver `test_o_controle_nao_abre_o_mapa_nem_os_paineis_de_equipe_e_geral`)."""
    nome = request.param
    if nome == "superusuario":
        return Ator(UsuarioFactory(superuser=True), "tudo")
    if nome == "dat":
        return Ator(_dat(), "tudo")
    return Ator(_diretoria(), "corrente")


def test_ligado_o_mapa_conta_so_o_que_o_papel_ve(ator_do_painel, mundo):
    cliente = _cliente(ator_do_painel.usuario)
    visiveis = esperado(mundo, ator_do_painel)
    corpo = _json(cliente.get("/api/metrics/map/"))
    assert corpo["totals"]["all"] == len(visiveis)
    assert sum(corpo["totals"]["by_status"].values()) == len(visiveis)
    assert sum(u["eventos"] for u in corpo["by_uf"]) == len(visiveis)


def test_ligado_os_coordenadores_do_mapa_contam_so_o_que_o_papel_ve(ator_do_painel, mundo):
    """O mapa dos coordenadores é outra rota (`metrics_map_coordinators`): o recorte tem de valer sozinho nela."""
    visiveis = esperado(mundo, ator_do_painel)
    corpo = _json(_cliente(ator_do_painel.usuario).get("/api/metrics/map/coordinators/?uf=CE"))
    assert sum(c["eventos"] for c in corpo["coordenadores"]) == len(visiveis)


def test_ligado_os_filtros_livres_do_mapa_nao_alcancam_o_historico(ator_do_painel, mundo):
    """`data_inicio` e `data_fim` livres abrangem 2026, e mesmo assim só entra o que o papel vê."""
    cliente = _cliente(ator_do_painel.usuario)
    visiveis = esperado(mundo, ator_do_painel)
    corpo = _json(cliente.get("/api/metrics/map/?data_inicio=2020-01-01&data_fim=2030-12-31&status=aprovado"))
    assert corpo["totals"]["all"] == len(visiveis)


def test_ligado_o_painel_de_equipe_conta_so_o_que_o_papel_ve(ator_do_painel, mundo):
    cliente = _cliente(ator_do_painel.usuario)
    visiveis = esperado(mundo, ator_do_painel)
    corpo = _json(cliente.get("/api/metrics/team/productivity/?days=60"))
    assert corpo["events_created"] == corpo["events_approved"] == len(visiveis)


def test_ligado_a_taxa_de_reprovacao_conta_so_o_que_o_papel_ve(ator_do_painel, mundo):
    """1 evento reprovado de dezembro: o DAT o vê (1 em 5 = 20%); quem não vê o histórico, não (0 em 2)."""
    SolicitacaoFactory(
        status="reprovado", municipio=mundo.municipio, inicio=em(2026, 12, 20, 9), fim=em(2026, 12, 20, 11)
    )
    taxa = _json(_cliente(ator_do_painel.usuario).get("/api/metrics/team/quality/?days=60"))["rejection_rate"]
    assert taxa == (20.0 if ator_do_painel.ve == "tudo" else 0.0)


def test_ligado_o_painel_geral_conta_so_o_que_o_papel_ve(ligada, mundo, formadores):
    """Superusuário vê tudo; a Diretoria, só o corrente. O total de formadores sai do mesmo recorte dos eventos."""
    historico = _json(_cliente(UsuarioFactory(superuser=True)).get("/api/dashboard/overview/"))["kpis"]
    corrente = _json(_cliente(_diretoria()).get("/api/dashboard/overview/"))["kpis"]
    # F, G e H no histórico; F (janeiro) e H (virada) no corrente, G só tinha dezembro. Cada número é conferido sozinho:
    # o total de formadores sai da consulta de participação, não da de eventos.
    assert historico["total_formadores"] == 3
    assert corrente["total_formadores"] == 2
    assert historico["eventos_aprovados"] == 4
    assert corrente["eventos_aprovados"] == 2


@pytest.mark.parametrize("rota", ["/api/metrics/map/", "/api/metrics/team/productivity/", "/api/dashboard/overview/"])
def test_o_controle_nao_abre_o_mapa_nem_os_paineis_de_equipe_e_geral(ligada, mundo, rota):
    """O Controle não vê o histórico, e nesses três painéis nem o corrente: a permissão o barra (403), como antes."""
    assert _cliente(_controle()).get(rota).status_code == 403


# ---------------------------------------------------------------------------------------------------------------
# Quem levava 403 segue levando 403
# ---------------------------------------------------------------------------------------------------------------

ROTAS_COM_PERMISSAO: dict[str, str] = {
    "gcal": f"{URL_GCAL}/dashboard/events/",
    "gcal-export": f"{URL_GCAL}/dashboard/events/export/?export_format=json",
    "gcal-lista": f"{URL_GCAL}/list/",
    "relatorio": "/api/reports/status-counts/",
    "mapa": "/api/metrics/map/",
    "equipe": "/api/metrics/team/formadores/",
    "geral": "/api/dashboard/overview/",
}


def _sem_permissao(papel: str) -> Usuario:
    """Quem não tem nenhuma das capacidades destas rotas: o gerente (de gerência comum e o da Superintendência, que
    aprova pelo vínculo e não por capacidade), a coordenadora e o formador."""
    if papel == "gerente":
        usuario = UsuarioFactory()
        com_papel(usuario, "GERENTE")
        return usuario
    if papel == "gerente_da_superintendencia":
        usuario = UsuarioFactory()
        superintendencia, _ = Gerencia.objects.get_or_create(
            nome="SUPERINTENDENCIA", defaults={"nome_setor": "Superintendência", "ativo": True}
        )
        com_papel(usuario, "GERENTE", superintendencia)
        return usuario
    return UsuarioFactory(groups=["Coordenador" if papel == "coordenadora" else "Formador"])


@pytest.mark.parametrize("estado", ["ligada", "desligada"])
@pytest.mark.parametrize("papel", ["coordenadora", "formador", "gerente", "gerente_da_superintendencia"])
@pytest.mark.parametrize("rota", sorted(ROTAS_COM_PERMISSAO))
def test_quem_nao_tinha_permissao_segue_com_403(settings, mundo, estado, papel, rota):
    if estado == "ligada":
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=True, corte=CORTE, historico_liberada=True)
    assert _cliente(_sem_permissao(papel)).get(ROTAS_COM_PERMISSAO[rota]).status_code == 403


# ---------------------------------------------------------------------------------------------------------------
# Desligado: IGUAL a antes (mesma resposta e mesmas consultas SQL do código sem o filtro)
# ---------------------------------------------------------------------------------------------------------------

_FILTROS_DAS_TELAS = (
    "apps.core.views_reports.q_visivel_solicitacao",
    "apps.core.views_dashboard.q_visivel_solicitacao",
    "apps.core.views_dashboard.q_visivel_datado",
    "apps.core.views_gcal.helpers.q_visivel_solicitacao",
    "apps.core.views_gcal.detail.q_visivel_solicitacao",
    "apps.core.views_gcal.summary.q_visivel_solicitacao",
    "apps.core.views.metrics.map_metrics.q_visivel_solicitacao",
    "apps.core.views.metrics.dashboard_metrics.q_visivel_solicitacao",
)


_CURSOR_DO_SERVIDOR = re.compile(r"_django_curs_\d+_sync_\d+")
_ALIAS_DE_SUBCONSULTA = re.compile(r'\bU\d+\."(\w+)" FROM "(\w+)" U\d+')


def _sql(consulta: dict[str, str]) -> str:
    """O texto SQL sem o que muda por si só entre duas chamadas: o nome do cursor do servidor (o CSV lê em
    fluxo) e o alias `U0` que o Django dá à subconsulta que parte de um queryset já filtrado (o `casa_tudo()` do
    núcleo é um filtro, o `Q()` de referência não é). `IN (SELECT U0."id" FROM "t" U0)` e `IN (SELECT "t"."id" FROM "t")`
    pedem o mesmo ao banco."""
    texto = _CURSOR_DO_SERVIDOR.sub("_django_curs_N", consulta["sql"])
    return _ALIAS_DE_SUBCONSULTA.sub(r'"\2"."\1" FROM "\2"', texto)


@contextmanager
def _codigo_de_antes() -> Iterator[None]:
    """O código sem a virada de ano: cada `q_visivel_*` das telas vira `Q()`, que não filtra nem consulta."""
    with ExitStack() as pilha:
        for alvo in _FILTROS_DAS_TELAS:
            pilha.enter_context(mock.patch(alvo, lambda *_args, **_kwargs: Q()))
        yield


# (rota, quem a lê)
ROTAS_DE_IDENTIDADE: list[tuple[str, str]] = [
    (f"{URL_GCAL}/dashboard/events/?page_size=100", "controle"),
    (f"{URL_GCAL}/dashboard/events/export/?export_format=json", "controle"),
    (f"{URL_GCAL}/dashboard/events/export/?export_format=csv", "controle"),
    (f"{URL_GCAL}/dashboard/events/{{dez}}/detail/", "controle"),
    (f"{URL_GCAL}/status-summary/", "controle"),
    (f"{URL_GCAL}/list/?page_size=100", "controle"),
    (f"{URL_GCAL}/drift/", "controle"),
    (f"{URL_GCAL}/dashboard/metrics/", "controle"),
    (f"{URL_GCAL}/dashboard/alerts/summary/", "controle"),
    (f"{URL_GCAL}/dashboard/insights/success-rate/", "controle"),
    (f"{URL_GCAL}/dashboard/insights/top/?metric=municipios", "controle"),
    (f"{URL_GCAL}/dashboard/insights/top/?metric=projetos", "controle"),
    ("/api/reports/status-counts/?start=2026-01-01&end=2027-12-31", "controle"),
    ("/api/reports/weekly-approved/?weeks=52", "controle"),
    ("/api/reports/top-projects/", "controle"),
    ("/api/reports/by-uf/", "controle"),
    ("/api/dashboard/overview/", "diretoria"),
    ("/api/metrics/map/", "diretoria"),
    ("/api/metrics/map/coordinators/?uf=CE", "diretoria"),
    ("/api/metrics/team/productivity/?days=60", "diretoria"),
    ("/api/metrics/team/quality/?days=60", "diretoria"),
]


@pytest.mark.parametrize("estado", ["mestre_desligado", "campo_ativo_desligado"])
@pytest.mark.parametrize(("rota", "perfil"), ROTAS_DE_IDENTIDADE)
def test_desligado_e_igual_ao_codigo_de_antes(settings, mundo, formadores, estado, rota, perfil):
    """Mesma resposta e as mesmas consultas SQL, na ordem, do código sem o filtro. É a prova de que desligado não muda
    nada (nem uma consulta a mais), mesmo para o papel que seria filtrado se estivesse ligado."""
    if estado == "campo_ativo_desligado":
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=False, corte=CORTE)
    else:
        settings.VIRADA_DE_ANO_ATIVA = False
    cliente = _cliente(_controle() if perfil == "controle" else _diretoria())
    url = rota.format(dez=mundo.dez.pk)
    cliente.get(url)  # aquece os caches (permissões, `Config`), para a comparação ser justa
    with _codigo_de_antes(), CaptureQueriesContext(connection) as antes:
        resposta_antes = cliente.get(url)
    with CaptureQueriesContext(connection) as depois:
        resposta_depois = cliente.get(url)
    assert resposta_antes.status_code == resposta_depois.status_code == 200
    assert resposta_depois.content == resposta_antes.content
    assert [_sql(q) for q in depois.captured_queries] == [_sql(q) for q in antes.captured_queries]


@pytest.mark.parametrize("estado", ["mestre_desligado", "campo_ativo_desligado"])
@pytest.mark.parametrize("nome", sorted(LEITORES_DE_IDS))
def test_desligado_o_controle_ve_todos_os_anos(settings, mundo, estado, nome):
    if estado == "campo_ativo_desligado":
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=False, corte=CORTE)
    assert LEITORES_DE_IDS[nome](_cliente(_controle())) == mundo.todos


@pytest.mark.parametrize("nome", sorted(LEITORES_DE_CONTAGEM))
def test_desligado_os_numeros_contam_todos_os_anos(settings, mundo, nome):
    leitor, so_30_dias = LEITORES_DE_CONTAGEM[nome]
    visiveis = mundo.nos_ultimos_30_dias if so_30_dias else mundo.todos
    assert leitor(_cliente(_controle())) == len(visiveis)


# ---------------------------------------------------------------------------------------------------------------
# Custo de consultas: o mecanismo ligado custa o mesmo com 2 ou com 12 eventos (sem N+1)
# ---------------------------------------------------------------------------------------------------------------

ROTAS_DE_CUSTO_CONSTANTE = [
    f"{URL_GCAL}/status-summary/",
    f"{URL_GCAL}/dashboard/alerts/summary/",
    f"{URL_GCAL}/dashboard/metrics/",
    "/api/reports/status-counts/?start=2026-01-01&end=2027-12-31",
]


@pytest.mark.parametrize("rota", ROTAS_DE_CUSTO_CONSTANTE)
def test_ligado_o_custo_de_consultas_nao_cresce_com_o_numero_de_eventos(ligada, mundo, rota):
    cliente = _cliente(_controle())

    def _consultas() -> int:
        cliente.get(rota)  # aquece
        with CaptureQueriesContext(connection) as contexto:
            assert cliente.get(rota).status_code == 200
        return len(contexto)

    com_poucos = _consultas()
    for dia in range(1, 9):
        _evento(mundo.municipio, em(2027, 1, dia, 9), em(2027, 1, dia, 11))
    assert _consultas() == com_poucos
