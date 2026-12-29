"""
Virada de ano, PR 5a de 7: com o interruptor DESLIGADO (a variável de ambiente ou o campo `ativo` do `Config`) as telas do DAT, o
plano, o mapa de compras e a trilha respondem IGUAL a antes: a mesma resposta e as mesmas consultas SQL, na ordem, do código sem o
filtro (cada `q_visivel_ano` das telas vira `Q()`, o escopo da trilha devolve o queryset como veio e as recusas de escrita não
existem), mesmo para o papel que seria filtrado se estivesse ligado.

É a prova DENTRO do repositório de que o filtro desligado é inerte. A prova contra a `main` de verdade (outro código, outro banco,
os mesmos ids) é feita à parte pelo gravador do revisor, e o resultado vai na descrição do PR.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false, reportUnknownLambdaType=false

from __future__ import annotations

import re
from collections.abc import Iterator
from contextlib import ExitStack, contextmanager
from unittest import mock

from django.core.cache import cache
from django.db import connection
from django.db.models import Q
from django.test.utils import CaptureQueriesContext

import pytest

from apps.core.models import AuditLog
from apps.core.tests.virada_apoio import gravar_config, hoje
from apps.core.tests.virada_dat_apoio import (
    URL_ACOES,
    URL_AUDITORIA,
    URL_CADASTROS,
    URL_COMPRAS,
    URL_COORDENADORES,
    URL_MAPA,
    URL_PLANOS,
    URL_REGISTROS,
    Mundo,
    Pessoas,
    cliente,
    pessoas,
)

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture(autouse=True)
def _relogio():
    with hoje(2027, 2, 15):
        yield


_ALIAS_DE_SUBCONSULTA = re.compile(r'\bU\d+\."(\w+)" FROM "(\w+)" U\d+')


def _sql(consulta: dict[str, str]) -> str:
    """O texto SQL sem o alias `U0` que o Django dá à subconsulta que parte de um queryset já filtrado (o `casa_tudo()` do
    núcleo é um filtro, o `Q()` de referência não é): `IN (SELECT U0."id" FROM "t" U0)` e `IN (SELECT "t"."id" FROM "t")`
    pedem o mesmo ao banco."""
    return _ALIAS_DE_SUBCONSULTA.sub(r'"\2"."\1" FROM "\2"', consulta["sql"])


_FILTROS_DE_ANO = (
    "apps.core.views.dat_module.q_visivel_ano",
    "apps.core.views.dat_module.q_visivel_solicitacao",
    "apps.core.views.dat.q_visivel_ano",
    "apps.core.views.plano_formacoes.q_visivel_ano",
    "apps.core.views.metrics.map_metrics.q_visivel_ano",
    "apps.core.views.metrics.map_metrics.q_visivel_solicitacao",
    "apps.core.views_options.q_visivel_ano",
    "apps.core.services.dat_historico.q_visivel_ano",
)
_SEM_RECUSA = (
    "apps.core.views.dat_module.exigir_linha_gravavel",
    "apps.core.views.dat_module.exigir_ano_gravavel",
    "apps.core.views.dat.exigir_linha_gravavel",
    "apps.core.views.plano_formacoes.exigir_linha_gravavel",
)


@contextmanager
def _codigo_de_antes() -> Iterator[None]:
    """O código sem a virada de ano nas telas do DAT: cada filtro vira `Q()` (não filtra nem consulta), a trilha volta como veio e
    nenhuma recusa de escrita existe."""
    with ExitStack() as pilha:
        for alvo in _FILTROS_DE_ANO:
            pilha.enter_context(mock.patch(alvo, lambda *_args, **_kwargs: Q()))
        for alvo in _SEM_RECUSA:
            pilha.enter_context(mock.patch(alvo, lambda *_args, **_kwargs: None))
        pilha.enter_context(
            mock.patch("apps.core.services.solicitacao_scope.filtrar_linhas_do_dat", lambda qs, user: qs)
        )
        yield


# (rota, quem a lê)
ROTAS: list[tuple[str, str]] = [
    (URL_COMPRAS, "controle"),
    (f"{URL_COMPRAS}{{compra}}/", "controle"),
    (f"{URL_COMPRAS}stats/", "controle"),
    (f"{URL_COMPRAS}pendencias/", "controle"),
    (f"{URL_COMPRAS}pendencias/", "diretoria"),
    (f"{URL_COMPRAS}dashboard/", "diretoria"),
    (f"{URL_COMPRAS}dashboard/", "dat"),
    (
        f"{URL_COMPRAS}sugestao-tipo/?municipio={{municipio}}&projeto={{projeto}}&ano_uso=2026&data_compra=2027-03-01",
        "controle",
    ),
    (URL_REGISTROS, "dat"),
    (f"{URL_REGISTROS}{{registro}}/", "dat"),
    (f"{URL_REGISTROS}stats/", "dat"),
    (f"{URL_REGISTROS}export/", "dat"),
    (URL_CADASTROS, "dat"),
    (f"{URL_CADASTROS}{{cadastro}}/", "dat"),
    (f"{URL_CADASTROS}stats/", "dat"),
    (URL_ACOES, "controle"),
    (f"{URL_ACOES}{{acao}}/", "controle"),
    (f"{URL_ACOES}stats/", "controle"),
    (URL_PLANOS, "controle"),
    (f"{URL_PLANOS}{{plano}}/", "controle"),
    (f"{URL_PLANOS}stats/", "controle"),
    (f"{URL_PLANOS}calendario/", "controle"),
    (f"{URL_PLANOS}resumo-projeto/", "controle"),
    (URL_COORDENADORES, "controle"),
    (f"{URL_COORDENADORES}{{coordenador}}/", "controle"),
    (f"{URL_COORDENADORES}{{coordenador}}/alocacoes/", "controle"),
    ("/api/options/projetos/?exclude_kits=true", "controle"),
    (URL_MAPA, "diretoria"),
    (f"{URL_MAPA}?uf=CE", "diretoria"),
    (URL_AUDITORIA, "controle"),
]


@pytest.fixture
def gente() -> Pessoas:
    return pessoas()


@pytest.fixture
def mundo(gente) -> Mundo:
    mundo = Mundo(gente.dat)
    for ano, compra in mundo.compras.items():
        AuditLog.objects.create(action="CREATE", model_name="DATCompra", details={"dat_compra_id": compra.pk})
        AuditLog.objects.create(
            action="CREATE", model_name="DATRegistro", details={"registro_id": mundo.registros[ano].pk, "ano": ano}
        )
    AuditLog.objects.create(action="DELETE", model_name="PlanoFormacoes", details={"plano_id": 999999})
    return mundo


@pytest.mark.parametrize("estado", ["mestre_desligado", "campo_ativo_desligado"])
@pytest.mark.parametrize(("rota", "perfil"), ROTAS)
def test_desligado_e_igual_ao_codigo_de_antes(settings, gente, mundo, estado, rota, perfil):
    if estado == "campo_ativo_desligado":
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=False)
    else:
        settings.VIRADA_DE_ANO_ATIVA = False
    url = rota.format(
        compra=mundo.compras[2026].pk,
        registro=mundo.registros[2026].pk,
        cadastro=mundo.cadastros[2026].pk,
        acao=mundo.acoes[2026].pk,
        plano=mundo.planos[2026].pk,
        coordenador=mundo.coordenador.pk,
        municipio=mundo.municipio.pk,
        projeto=mundo.projeto.pk,
    )
    c = cliente(getattr(gente, perfil))
    c.get(url)  # aquece os caches (permissões, `Config`), para a comparação ser justa
    cache.clear()
    c.get(url)
    with _codigo_de_antes(), CaptureQueriesContext(connection) as antes:
        resposta_antes = c.get(url)
    cache.clear()
    c.get(url)
    with CaptureQueriesContext(connection) as depois:
        resposta_depois = c.get(url)
    assert resposta_antes.status_code == resposta_depois.status_code == 200, resposta_depois.content
    assert resposta_depois.content == resposta_antes.content
    assert [_sql(q) for q in depois.captured_queries] == [_sql(q) for q in antes.captured_queries]
    assert len(depois.captured_queries) == len(antes.captured_queries)


@pytest.mark.parametrize("estado", ["mestre_desligado", "campo_ativo_desligado"])
def test_desligado_nao_le_o_config_nem_consulta_a_mais_para_o_filtro(settings, gente, mundo, estado):
    """Com a variável desligada o `Config` nem é consultado; com ela ligada e `ativo=false` ele é lido uma vez (cache) e só."""
    if estado == "campo_ativo_desligado":
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=False)
    c = cliente(gente.controle)
    c.get(URL_PLANOS)
    cache.clear()
    with CaptureQueriesContext(connection) as contexto:
        assert c.get(URL_PLANOS).status_code == 200
    de_config = [q for q in contexto.captured_queries if "core_config" in q["sql"]]
    assert len(de_config) == (0 if estado == "mestre_desligado" else 1)
