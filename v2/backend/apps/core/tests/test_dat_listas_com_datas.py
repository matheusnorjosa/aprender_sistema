"""As listas de Ações e Cadastros mandam UF, ano, datas e quantidades (revisão das telas, 22/12/2026).

Sem eles, a tela mostrava "-", "0" ou "undefined" com o dado gravado no banco."""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false, reportArgumentType=false, reportAttributeAccessIssue=false

from __future__ import annotations

from datetime import date
from typing import Any

from django.db import connection
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

import pytest

from apps.core.models import DATAcao, DATCadastro, ProjetoGeral
from apps.core.tests.factories import MunicipioFactory, ProjetoFactory, UsuarioFactory

pytestmark = pytest.mark.django_db


def _cliente() -> tuple[APIClient, Any]:
    user = UsuarioFactory(superuser=True)
    client = APIClient()
    client.force_authenticate(user=user)
    return client, user


def _linhas(client: APIClient, url: str) -> tuple[list[dict[str, Any]], int]:
    with CaptureQueriesContext(connection) as consultas:
        resp = client.get(url)
    assert resp.status_code == 200, resp.data
    return resp.json()["results"], len(consultas)


def test_lista_de_acoes_manda_uf_e_data_de_cada_etapa() -> None:
    client, user = _cliente()

    def criar() -> None:
        DATAcao.objects.create(
            municipio=MunicipioFactory(uf="CE"), projeto=ProjetoFactory(), created_by=user, data_carta=date(2026, 3, 2)
        )

    criar()
    [linha], uma = _linhas(client, "/api/dat/acoes-ciclo/")
    assert linha["municipio_uf"] == "CE"
    assert str(linha["data_carta"]) == "2026-03-02"
    assert [linha[f"data_{e}"] for e in ("contato", "reuniao", "entrega")] == [None, None, None]

    criar()
    criar()
    linhas, tres = _linhas(client, "/api/dat/acoes-ciclo/")
    assert (len(linhas), tres) == (3, uma)


def test_lista_de_cadastros_manda_uf_ano_datas_e_quantidades() -> None:
    client, user = _cliente()

    def criar(nome: str) -> None:
        DATCadastro.objects.create(
            municipio=MunicipioFactory(uf="BA"),
            projeto_geral=ProjetoGeral.objects.create(nome=nome),
            plataforma="AVALIAR",
            ano=2026,
            data_envio=date(2026, 5, 4),
            quantidade_recebidos=120,
            created_by=user,
        )

    criar("Projeto A")
    [linha], uma = _linhas(client, "/api/dat/cadastros/")
    assert (linha["uf"], linha["ano"], linha["quantidade_recebidos"]) == ("BA", 2026, 120)
    assert str(linha["data_envio"]) == "2026-05-04"
    assert linha["quantidade_importados"] == 0

    criar("Projeto B")
    criar("Projeto C")
    linhas, tres = _linhas(client, "/api/dat/cadastros/")
    assert (len(linhas), tres) == (3, uma)
