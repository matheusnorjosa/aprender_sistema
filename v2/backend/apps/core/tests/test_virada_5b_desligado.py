"""
Virada de ano, PR 5b de 7: com o interruptor DESLIGADO (a variável de ambiente ou o campo `ativo` do `Config`) as telas de ações
internas, notificações, Relacionamento, a taxa de retrabalho e a trilha respondem IGUAL a antes: a mesma resposta e as mesmas
consultas SQL, na ordem, do código sem o filtro (cada `q_visivel_*` das telas vira `Q()`, o escopo da trilha devolve o queryset
como veio e as recusas de escrita não existem), mesmo para o papel que seria filtrado se estivesse ligado.

É a prova DENTRO do repositório de que o filtro desligado é inerte. A prova contra a `main` de verdade (outro código, outro banco, os
mesmos ids) é feita à parte, com a `main` extraída por `git archive`, e o resultado vai na descrição do PR.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false, reportUnknownLambdaType=false

from __future__ import annotations

import re
from collections.abc import Iterator
from contextlib import ExitStack, contextmanager
from typing import Any
from unittest import mock

from django.core.cache import cache
from django.db import connection, transaction
from django.db.models import Q
from django.test.utils import CaptureQueriesContext

import pytest

from apps.core.models import AuditLog
from apps.core.tests.virada_5b_apoio import (
    URL_ACOES,
    URL_AUDITORIA,
    URL_CATEGORIAS,
    URL_CICLOS,
    URL_DEMANDAS,
    URL_MUNICIPIOS,
    URL_NOTIFICACOES,
    URL_QUALIDADE,
    MundoDasAcoes,
    MundoDasDemandas,
    Pessoas,
    cliente,
    pessoas,
)
from apps.core.tests.virada_apoio import gravar_config, hoje
from apps.core.tests.virada_dat_apoio import URL_COMPRAS, Mundo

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
    """O texto SQL sem o alias `U0` que o Django dá à subconsulta que parte de um queryset já filtrado (o `casa_tudo()` do núcleo é
    um filtro, o `Q()` de referência não é): `IN (SELECT U0."id" FROM "t" U0)` e `IN (SELECT "t"."id" FROM "t")` pedem o mesmo.
    """
    return _ALIAS_DE_SUBCONSULTA.sub(r'"\2"."\1" FROM "\2"', consulta["sql"])


def _sql_sem_numeros(consulta: dict[str, str]) -> str:
    """Para as escritas: os ids e as datas mudam de uma execução para a outra (a sequência do banco não volta com o rollback)."""
    return re.sub(r"[0-9]+", "N", _sql(consulta))


_FILTROS_DE_ANO = (
    "apps.core.views.acoes_notificacao.q_visivel_ano",
    "apps.core.views.relacionamento.q_visivel_demanda",
    "apps.core.services.relacionamento_historico.q_visivel_ano",
    "apps.core.services.relacionamento_historico.q_visivel_demanda",
    "apps.core.views.dat_module.q_visivel_solicitacao",
    "apps.core.views.dat_module.q_visivel_ano",
)
_SEM_RECUSA = (
    "apps.core.views.acoes_notificacao.exigir_linha_gravavel",
    "apps.core.views.relacionamento.exigir_demanda_gravavel",
    "apps.core.serializers.relacionamento.exigir_data_do_contato_gravavel",
)


@contextmanager
def _codigo_de_antes() -> Iterator[None]:
    """O código sem a virada de ano nestas telas: cada filtro vira `Q()` (não filtra nem consulta), a trilha e a taxa de retrabalho
    voltam como vieram, a contagem das categorias segue o ramo de sempre, e nenhuma recusa de escrita existe."""
    with ExitStack() as pilha:
        for alvo in _FILTROS_DE_ANO:
            pilha.enter_context(mock.patch(alvo, lambda *_args, **_kwargs: Q()))
        for alvo in _SEM_RECUSA:
            pilha.enter_context(mock.patch(alvo, lambda *_args, **_kwargs: None))
        pilha.enter_context(
            mock.patch("apps.core.serializers.acoes_notificacao.ano_gravavel", lambda _s, ano, *_a: ano)
        )
        pilha.enter_context(
            mock.patch("apps.core.services.relacionamento_historico.janela_visivel", lambda *_args: None)
        )
        pilha.enter_context(
            mock.patch("apps.core.services.solicitacao_scope.filtrar_linhas_do_dat", lambda qs, user: qs)
        )
        pilha.enter_context(
            mock.patch("apps.core.views.metrics.dashboard_metrics.scope_auditoria", lambda qs, user: qs)
        )
        yield


# (rota, quem a lê)
ROTAS: list[tuple[str, str]] = [
    (URL_CICLOS, "acoes"),
    (f"{URL_CICLOS}{{ciclo}}/", "acoes"),
    (f"{URL_CICLOS}{{ciclo}}/acoes/", "acoes"),
    (URL_ACOES, "acoes"),
    (f"{URL_ACOES}?ciclo={{ciclo}}", "acoes"),
    (f"{URL_ACOES}{{acao}}/", "acoes"),
    (URL_NOTIFICACOES, "acoes"),
    (f"{URL_NOTIFICACOES}{{notificacao}}/", "acoes"),
    (f"{URL_NOTIFICACOES}unread-count/", "acoes"),
    (URL_DEMANDAS, "relacionamento"),
    (URL_DEMANDAS + "?mes=2026-11", "relacionamento"),
    (f"{URL_DEMANDAS}{{demanda}}/", "relacionamento"),
    (f"{URL_DEMANDAS}{{demanda}}/", "diretoria"),
    (f"{URL_DEMANDAS}resumo/", "relacionamento"),
    (f"{URL_DEMANDAS}resumo/", "diretoria"),
    (f"{URL_DEMANDAS}relatorio/?mes=2026-12", "relacionamento"),
    (f"{URL_DEMANDAS}relatorio/?mes=2026-12", "diretoria"),
    (URL_CATEGORIAS, "relacionamento"),
    (URL_CATEGORIAS, "diretoria"),
    (URL_MUNICIPIOS, "relacionamento"),
    (f"{URL_MUNICIPIOS}{{municipio}}/", "relacionamento"),
    (f"{URL_MUNICIPIOS}{{municipio}}/", "diretoria"),
    (f"{URL_QUALIDADE}?days=30", "diretoria"),
    (f"{URL_COMPRAS}pendencias/", "controle"),
    (URL_AUDITORIA, "controle"),
]


class Mundo5b:
    def __init__(self, gente: Pessoas) -> None:
        self.dat = Mundo(gente.superusuario)
        self.acoes = MundoDasAcoes(gente.superusuario, gente.acoes)
        self.demandas = MundoDasDemandas(self.dat.municipio, gente.relacionamento)
        # a trilha: uma linha de cada modelo de histórico
        for ano, ciclo in self.acoes.ciclos.items():
            AuditLog.objects.create(
                action="CICLO_ACOES_CREATE", model_name="CicloAcoes", details={"ciclo_id": ciclo.pk, "ano": ano}
            )
            AuditLog.objects.create(
                action="ACAO_CONCLUIR",
                model_name="AcaoInstancia",
                details={"acao_instancia_id": self.acoes.acoes[ano].pk},
            )
        AuditLog.objects.create(
            action="ACOES_NOTIFICACOES_DAILY", model_name="AcaoInstancia", details={"reference_date": "2026-12-30"}
        )
        for demanda in (self.demandas.concluida_2026, self.demandas.aberta_2027):
            AuditLog.objects.create(action="CREATE", model_name="Demanda", details={"demanda_id": demanda.pk})
            AuditLog.objects.create(
                action="CREATE", model_name="EncaminhamentoDemanda", details={"demanda_id": demanda.pk}
            )
        AuditLog.objects.create(action="UPDATE", model_name="Solicitacao", details={"solicitacao_id": 1})


@pytest.fixture
def gente() -> Pessoas:
    return pessoas()


@pytest.fixture
def mundo(gente) -> Mundo5b:
    return Mundo5b(gente)


def _cliente_de(gente: Pessoas, perfil: str):
    """`controle` é a pessoa do Controle com ações internas: lê a trilha e as pendências de compra, e não é do histórico."""
    return cliente(gente.acoes if perfil == "controle" else getattr(gente, perfil))


@pytest.mark.parametrize("estado", ["mestre_desligado", "campo_ativo_desligado"])
@pytest.mark.parametrize(("rota", "perfil"), ROTAS)
def test_desligado_e_igual_ao_codigo_de_antes(settings, gente, mundo, estado, rota, perfil):
    if estado == "campo_ativo_desligado":
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=False)
    else:
        settings.VIRADA_DE_ANO_ATIVA = False
    url = rota.format(
        ciclo=mundo.acoes.ciclos[2026].pk,
        acao=mundo.acoes.acoes[2026].pk,
        notificacao=mundo.acoes.notificacoes[2026].pk,
        demanda=mundo.demandas.concluida_2026.pk,
        municipio=mundo.dat.municipio.pk,
    )
    c = _cliente_de(gente, perfil)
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


# As escritas: (método, rota, corpo, quem). Cada uma roda duas vezes, dentro de uma transação desfeita (antes e depois), e compara o
# status e a sequência de SQL sem os números (os ids e as datas não se repetem de uma execução para a outra).
def _escritas(mundo: Mundo5b) -> list[tuple[str, str, dict[str, Any], str]]:
    d = mundo.demandas
    corpo_da_demanda = {
        "municipio": d.municipio.pk,
        "categoria": d.categoria.pk,
        "tipo": "DUVIDA",
        "descricao": "Pergunta",
        "contato_cargo": "Secretaria",
    }
    return [
        ("post", f"{URL_ACOES}{mundo.acoes.acoes[2026].pk}/registrar-ancora/", {"data_ancora": "2027-03-01"}, "acoes"),
        (
            "post",
            f"{URL_ACOES}{mundo.acoes.acoes[2026].pk}/concluir/",
            {"data_realizacao": "2027-03-01", "observacao": "feito"},
            "acoes",
        ),
        (
            "post",
            URL_CICLOS,
            {
                "projeto_id": mundo.acoes.projeto.pk,
                "municipio_id": mundo.acoes.municipio.pk,
                "semestre": "2S",
                "ano": 2026,
            },
            "acoes",
        ),
        ("patch", f"{URL_CICLOS}{mundo.acoes.ciclos[2026].pk}/", {"semestre": "2S"}, "acoes"),
        ("delete", f"{URL_CICLOS}{mundo.acoes.ciclos[2025].pk}/", {}, "acoes"),
        ("post", f"{URL_NOTIFICACOES}marcar-todas-lidas/", {}, "acoes"),
        ("post", URL_DEMANDAS, {**corpo_da_demanda, "data_contato": "2026-11-20"}, "relacionamento"),
        ("patch", f"{URL_DEMANDAS}{d.concluida_2026.pk}/", {"situacao": "ABERTA"}, "relacionamento"),
        ("patch", f"{URL_DEMANDAS}{d.aberta_2025.pk}/", {"situacao": "CONCLUIDA"}, "relacionamento"),
        ("patch", f"{URL_DEMANDAS}{d.aberta_2027.pk}/", {"data_contato": "2026-11-20"}, "relacionamento"),
        ("post", f"{URL_DEMANDAS}{d.concluida_2026.pk}/encaminhamentos/", {"texto": "Retorno"}, "relacionamento"),
    ]


@pytest.mark.parametrize("indice", range(11))
@pytest.mark.parametrize("estado", ["mestre_desligado", "campo_ativo_desligado"])
def test_desligado_as_escritas_sao_as_de_antes(settings, gente, mundo, estado, indice):
    if estado == "campo_ativo_desligado":
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=False)
    else:
        settings.VIRADA_DE_ANO_ATIVA = False
    metodo, url, corpo, perfil = _escritas(mundo)[indice]
    c = _cliente_de(gente, perfil)

    def rodar() -> tuple[int, list[str]]:
        with transaction.atomic(), CaptureQueriesContext(connection) as contexto:
            resposta = getattr(c, metodo)(url, corpo, format="json")
            transaction.set_rollback(True)
        return resposta.status_code, [_sql_sem_numeros(q) for q in contexto.captured_queries]

    rodar()  # aquece os caches
    with _codigo_de_antes():
        status_antes, sql_antes = rodar()
    status_depois, sql_depois = rodar()
    assert status_antes == status_depois
    assert status_depois in (200, 201, 204), (metodo, url, status_depois)  # desligado ninguém é recusado
    assert sql_depois == sql_antes


@pytest.mark.parametrize("estado", ["mestre_desligado", "campo_ativo_desligado"])
def test_desligado_nao_le_o_config_a_mais(settings, gente, mundo, estado):
    """Com a variável desligada o `Config` nem é consultado; com ela ligada e `ativo=false` ele é lido uma vez (cache) e só."""
    if estado == "campo_ativo_desligado":
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=False)
    c = cliente(gente.relacionamento)
    c.get(URL_DEMANDAS)
    cache.clear()
    with CaptureQueriesContext(connection) as contexto:
        assert c.get(URL_DEMANDAS).status_code == 200
    de_config = [q for q in contexto.captured_queries if "core_config" in q["sql"]]
    assert len(de_config) == (0 if estado == "mestre_desligado" else 1)
