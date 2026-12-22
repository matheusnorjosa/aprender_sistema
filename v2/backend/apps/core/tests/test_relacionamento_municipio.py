"""
Relacionamento: histórico do município (18/12/2026, decisão de Matheus): quem lê as demandas lê também as
compras, as formações e os eventos do município. Quem pode chamar a rota está em `test_relacionamento_rbac.py`;
aqui o que ela devolve, e o que nunca devolve.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportUnusedFunction=false, reportOptionalMemberAccess=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false, reportUnknownLambdaType=false

from __future__ import annotations

import json
from datetime import date, datetime, timedelta
from datetime import timezone as fuso
from decimal import Decimal
from typing import Any

from django.core.cache import cache
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

import pytest

from apps.core.models import (
    CategoriaDemanda,
    DATCompra,
    Demanda,
    Formacao,
    Participation,
    PlanoFormacoes,
    Produto,
    ProjetoGeral,
    Solicitacao,
    Usuario,
    VisitaExpedicao,
)
from apps.core.tests.factories import (
    GerenciaFactory,
    MunicipioFactory,
    ProjetoFactory,
    SolicitacaoFactory,
    TipoEventoFactory,
    UsuarioFactory,
    com_pacote_da_diretoria,
)

pytestmark = pytest.mark.django_db


LISTA = "/api/relacionamento/municipios/"


def _url(municipio) -> str:
    return f"/api/relacionamento/municipios/{municipio.pk}/"


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def api() -> APIClient:
    client = APIClient()
    client.force_authenticate(user=UsuarioFactory(superuser=True, first_name="Pessoa", last_name="Exemplo"))
    return client


@pytest.fixture
def leitor() -> APIClient:
    usuario = UsuarioFactory()
    com_pacote_da_diretoria(usuario)
    client = APIClient()
    client.force_authenticate(user=usuario)
    return client


@pytest.fixture
def municipio():
    return MunicipioFactory(nome="Vila Modelo", uf="CE")


@pytest.fixture
def autor() -> Usuario:
    """Quem gravou as compras e os planos: o nome dele não sai em nenhuma resposta."""
    return UsuarioFactory(first_name="Autora", last_name="Sigilosa")


def _compra(municipio, projeto, autor, **extra: Any) -> DATCompra:
    dados = {"quantidade": 1, "valor_unitario": Decimal("1.00"), "created_by": autor, **extra}
    return DATCompra.objects.create(municipio=municipio, projeto=projeto, **dados)


def _evento(municipio, projeto, **extra: Any) -> Solicitacao:
    dados = {"status": Solicitacao.Status.APROVADO, **extra}
    return SolicitacaoFactory(municipio=municipio, projeto=projeto, **dados)


@pytest.fixture
def cenario(municipio, autor):
    """Um município com um pouco de tudo, e o que NÃO deve entrar (outro município, inativo, pendente...)."""
    geral = ProjetoGeral.objects.create(nome="COLECAO GERAL")
    projeto_a = ProjetoFactory(nome="PROJETO A", projeto_geral=geral)
    projeto_b = ProjetoFactory(nome="PROJETO B")  # sem coleção
    kit = Produto.objects.create(codigo="KIT-1", nome="Kit do Professor", projeto=projeto_a)
    outro = MunicipioFactory(nome="Outra Vila", uf="BA")

    # Compras com valor antigo no banco (a tela não pede mais valor): nenhum deles pode sair na resposta.
    _compra(
        municipio,
        projeto_a,
        autor,
        produto=kit,
        quantidade=3,
        valor_unitario=Decimal("1234.50"),
        ano_uso=2026,
        data_compra=date(2026, 3, 10),
        tipo_compra="primeira",
        tipo="Professor",
        observacoes="OBS-COMPRA-SECRETA",
    )
    _compra(municipio, projeto_a, autor, produto=kit, quantidade=7, valor_unitario=Decimal("0.10"), ano_uso=2026)
    _compra(
        municipio,
        projeto_b,
        autor,
        descricao_produto="Caderno do aluno",
        quantidade=3,
        valor_unitario=Decimal("0.10"),
        tipo="Aluno",
    )
    _compra(municipio, projeto_a, autor, quantidade=99, ativo=False)  # inativa: fora
    _compra(outro, projeto_a, autor, quantidade=5, ano_uso=2026)  # outro município: fora

    # Formações: 2026 (F1 realizada, F2 agendada, F3 sem data) e 2025 (F1 realizada); plano inativo e de outro município fora.
    plano = PlanoFormacoes.objects.create(
        municipio=municipio, projeto=projeto_a, ano=2026, created_by=autor, observacoes="OBS-PLANO-SECRETA"
    )
    Formacao.objects.create(
        plano=plano,
        numero_formacao=1,
        data_formacao=date(2026, 4, 5),
        status="realizada",
        realizada=True,
        formador_nome="Formador Exemplo",
        local_formacao="LOCAL-SECRETO",
        carga_horaria=Decimal("4.50"),
    )
    Formacao.objects.create(plano=plano, numero_formacao=2, data_formacao=date(2026, 6, 1), status="agendada")
    Formacao.objects.create(plano=plano, numero_formacao=3)  # sem data: não agendada
    antigo = PlanoFormacoes.objects.create(municipio=municipio, projeto=projeto_b, ano=2025, created_by=autor)
    Formacao.objects.create(
        plano=antigo, numero_formacao=1, data_formacao=date(2025, 5, 5), status="realizada", realizada=True
    )
    inativo = PlanoFormacoes.objects.create(
        municipio=municipio, projeto=projeto_b, ano=2024, created_by=autor, ativo=False
    )
    Formacao.objects.create(plano=inativo, numero_formacao=1, data_formacao=date(2024, 5, 5), realizada=True)
    de_outro = PlanoFormacoes.objects.create(municipio=outro, projeto=projeto_a, ano=2026, created_by=autor)
    Formacao.objects.create(plano=de_outro, numero_formacao=1, data_formacao=date(2026, 4, 5), realizada=True)

    # Eventos
    tipo = TipoEventoFactory(nome="Formação")
    coordenador = UsuarioFactory(first_name="Coord", last_name="Exemplo")
    sem_nome = UsuarioFactory()  # sem nome: aparece como "Usuario #id", nunca pelo login
    evento = _evento(
        municipio,
        projeto_a,
        tipo_evento=tipo,
        coordenador=coordenador,
        inicio=datetime(2026, 12, 10, 12, 0, tzinfo=fuso.utc),
        fim=datetime(2026, 12, 10, 16, 0, tzinfo=fuso.utc),
        observacoes="OBS-EVENTO-SECRETA",
        local="LOCAL-SECRETO",
        historico_marcado=True,
    )
    Participation.objects.create(solicitacao=evento, usuario=sem_nome, role=Participation.Role.FORMADOR)
    Participation.objects.create(
        solicitacao=evento,
        usuario=UsuarioFactory(first_name="Formadora", last_name="Exemplo"),
        role=Participation.Role.FORMADOR,
    )
    Participation.objects.create(  # convidado externo e acompanhante: nunca entram
        solicitacao=evento,
        usuario=None,
        guest_email="convidada@exemplo.invalid",
        guest_nome="Convidada Externa",
        role="FORMADOR",
    )
    Participation.objects.create(
        solicitacao=evento, usuario=UsuarioFactory(first_name="Acompanha", last_name="Exemplo"), role="COORD_ACOMPANHA"
    )
    criador = UsuarioFactory(first_name="Criador", last_name="Exemplo")
    # 01:30Z de 20/11 ainda é 19/11 em Fortaleza; sem responsável, vale quem criou (como Meus Eventos)
    _evento(
        municipio,
        projeto_a,
        projeto_2=projeto_b,
        tipo_evento=tipo,
        usuario=criador,
        inicio=datetime(2026, 11, 20, 1, 30, tzinfo=fuso.utc),
        fim=datetime(2026, 11, 20, 3, 0, tzinfo=fuso.utc),
    )
    # Cancelado na agenda, mas o Cancelar ainda não terminou: o evento segue valendo
    _evento(
        municipio,
        projeto_b,
        tipo_evento=tipo,
        inicio=datetime(2026, 10, 1, 15, 0, tzinfo=fuso.utc),
        fim=datetime(2026, 10, 1, 17, 0, tzinfo=fuso.utc),
        cancelado_na_agenda=True,
        gcal_status=Solicitacao.GCalStatus.PENDING,
    )
    # Fora: cancelado confirmado, pendente, reprovado e de outro município
    _evento(municipio, projeto_a, cancelado_na_agenda=True, gcal_status=Solicitacao.GCalStatus.PUBLISHED)
    _evento(municipio, projeto_a, status=Solicitacao.Status.PENDENTE)
    _evento(municipio, projeto_a, status=Solicitacao.Status.REPROVADO)
    _evento(outro, projeto_a)

    # Demandas
    categoria = CategoriaDemanda.objects.create(nome="Material")
    demanda = Demanda.objects.create(
        municipio=municipio,
        categoria=categoria,
        tipo=Demanda.Tipo.INSATISFACAO,
        descricao="Descricao da demanda",
        contato_cargo="Secretaria de Educacao",
        contato_nome="Zulmira Exemplo",
        observacao_interna="OBS-INTERNA-SECRETA",
        data_contato=date(2026, 12, 5),
    )
    Demanda.objects.create(
        municipio=outro,
        categoria=categoria,
        tipo=Demanda.Tipo.DUVIDA,
        descricao="De outro municipio",
        contato_cargo="Secretaria",
    )
    return {"demanda": demanda, "outro": outro}


def _historico(cliente, municipio) -> dict[str, Any]:
    resposta = cliente.get(_url(municipio))
    assert resposta.status_code == 200, resposta.data
    return resposta.data


def test_traz_o_municipio_e_so_o_que_e_dele(api, municipio, cenario):
    corpo = _historico(api, municipio)

    assert set(corpo) == {
        "municipio",
        "demandas",
        "compras",
        "compras_por_ano",
        "formacoes",
        "formacoes_por_ano",
        "eventos",
        "linha_do_tempo",
    }
    assert corpo["municipio"] == {"id": municipio.pk, "nome": "Vila Modelo", "uf": "CE", "ativo": True}
    assert [d["id"] for d in corpo["demandas"]] == [cenario["demanda"].pk]
    assert corpo["demandas"][0]["municipio_rotulo"] == "Vila Modelo · CE"
    assert (len(corpo["compras"]), len(corpo["formacoes"]), len(corpo["eventos"])) == (3, 4, 3)


def test_compras_sem_valor_em_dinheiro_e_total_por_ano(api, municipio, cenario):
    corpo = _historico(api, municipio)

    kit = next(c for c in corpo["compras"] if c["data_compra"] == "2026-03-10")
    assert kit["produto"] == "Kit do Professor"
    assert (kit["ano_uso"], kit["quantidade"]) == (2026, 3)
    assert (kit["colecao"], kit["projeto"]) == ("COLECAO GERAL", "PROJETO A")
    assert (kit["tipo_compra"], kit["tipo"]) == ("Primeira compra", "Professor")
    # sem produto cadastrado vale a descrição; projeto sem coleção vem sem coleção
    caderno = next(c for c in corpo["compras"] if c["produto"] == "Caderno do aluno")
    assert caderno["colecao"] is None
    assert (caderno["ano_uso"], caderno["data_compra"]) == (None, None)
    assert corpo["compras_por_ano"] == [
        {"ano": 2026, "itens": 2, "quantidade": 10},
        {"ano": None, "itens": 1, "quantidade": 3},
    ]
    # A compra não registra valor desde 18/12/2026; o que sobrou no banco (1234,50 aqui) não sai na resposta.
    assert all("valor" not in campo for c in corpo["compras"] for campo in c)
    assert "1234.5" not in json.dumps(corpo)


def test_formacoes_do_municipio_e_contagem_por_ano(api, municipio, cenario):
    corpo = _historico(api, municipio)

    f1 = next(f for f in corpo["formacoes"] if f["ano"] == 2026 and f["numero_formacao"] == 1)
    assert f1 == {
        "ano": 2026,
        "projeto": "PROJETO A",
        "numero_formacao": 1,
        "data_formacao": "2026-04-05",
        "status": "realizada",
        "realizada": True,
        "modalidade": "presencial",
        "carga_horaria": "4.50",
        "formador_nome": "Formador Exemplo",
    }
    sem_data = next(f for f in corpo["formacoes"] if f["numero_formacao"] == 3)
    assert sem_data["data_formacao"] is None  # "não agendada"
    # previstas = as que têm data; o plano inativo e o de outro município ficam fora
    assert corpo["formacoes_por_ano"] == [
        {"ano": 2026, "previstas": 2, "realizadas": 1},
        {"ano": 2025, "previstas": 1, "realizadas": 1},
    ]


def test_eventos_aprovados_que_nao_foram_cancelados(api, municipio, cenario):
    corpo = _historico(api, municipio)

    # As datas saem com o fuso de Fortaleza (-03:00): 01:30 UTC de 20/11 é 22:30 de 19/11.
    assert [e["inicio"] for e in corpo["eventos"]] == [
        "2026-12-10T09:00:00-03:00",
        "2026-11-19T22:30:00-03:00",
        "2026-10-01T12:00:00-03:00",
    ]
    evento = corpo["eventos"][0]
    assert evento["titulo"] == "Formação · PROJETO A"
    assert (evento["tipo_evento"], evento["projetos"]) == ("Formação", "PROJETO A")
    assert evento["coordenador"] == "Coord Exemplo"
    assert sorted(f for f in evento["formadores"] if not f.startswith("Usuario #")) == ["Formadora Exemplo"]
    assert len(evento["formadores"]) == 2  # a pessoa sem nome entra como "Usuario #id"; convidado e acompanhante, não
    assert evento["historico_marcado"] is True
    assert corpo["eventos"][1]["projetos"] == "PROJETO A / PROJETO B"
    assert corpo["eventos"][1]["coordenador"] == "Criador Exemplo"
    assert corpo["eventos"][1]["historico_marcado"] is False
    assert set(evento) == {
        "id",
        "inicio",
        "fim",
        "titulo",
        "tipo_evento",
        "projetos",
        "coordenador",
        "formadores",
        "historico_marcado",
    }


def test_linha_do_tempo_mistura_os_quatro_do_mais_novo_ao_mais_antigo(api, municipio, cenario):
    linha = _historico(api, municipio)["linha_do_tempo"]

    assert [(i["data"], i["tipo"]) for i in linha] == [
        ("2026-12-10", "evento"),
        ("2026-12-05", "demanda"),
        ("2026-11-19", "evento"),  # 01:30Z do dia 20 ainda é dia 19 em Fortaleza
        ("2026-10-01", "evento"),
        ("2026-06-01", "formacao"),
        ("2026-04-05", "formacao"),
        ("2026-03-10", "compra"),
        ("2026-01-01", "compra"),  # sem data de compra: o dia 1º do ano de uso
        ("2025-05-05", "formacao"),
    ]
    titulos = {(i["data"], i["tipo"]): i["titulo"] for i in linha}
    assert titulos[("2026-12-05", "demanda")] == f"Demanda nº {cenario['demanda'].pk}: Insatisfação, Material"
    assert titulos[("2026-03-10", "compra")] == "Compra de Kit do Professor"
    assert titulos[("2026-01-01", "compra")] == "Compra de Kit do Professor (sem data; ano de uso 2026)"
    assert titulos[("2026-04-05", "formacao")] == "Formação 1 · PROJETO A · Realizada"
    # A data passou e ninguém marcou "realizada": não diz que ainda está agendada.
    assert titulos[("2026-06-01", "formacao")] == "Formação 2 · PROJETO A"
    # a compra sem data e sem ano (Caderno) e a formação sem data não entram
    assert not any("Caderno" in t or "Formação 3" in t for t in titulos.values())


def test_quem_so_le_nao_recebe_nome_nem_observacao_do_contato(api, leitor, municipio, cenario):
    visto = _historico(leitor, municipio)["demandas"][0]
    completo = _historico(api, municipio)["demandas"][0]

    assert "contato_nome" not in visto and "observacao_interna" not in visto
    assert visto["contato_cargo"] == "Secretaria de Educacao"
    assert (completo["contato_nome"], completo["observacao_interna"]) == ("Zulmira Exemplo", "OBS-INTERNA-SECRETA")


def test_nada_que_nao_seja_do_painel_sai_para_quem_so_le(leitor, api, municipio, cenario):
    texto = json.dumps(_historico(leitor, municipio), ensure_ascii=False)

    for proibido in (
        "Zulmira",
        "OBS-INTERNA",
        "OBS-COMPRA",
        "OBS-PLANO",
        "OBS-EVENTO",
        "LOCAL-SECRETO",
        "Convidada Externa",
        "Autora",  # quem gravou a compra e o plano
        "Sigilosa",
        "Acompanha",  # papel que não é de formador
        "@",  # nenhum e-mail
        "user_",  # nenhum login
        "000000",  # nenhum CPF
    ):
        assert proibido not in texto, proibido
    # e o corpo é o mesmo para quem escreve, fora o nome e a observação do contato
    escritor = _historico(api, municipio)
    assert {k: v for k, v in escritor.items() if k != "demandas"} == {
        k: v for k, v in _historico(leitor, municipio).items() if k != "demandas"
    }


def test_municipio_inativo_abre(api, leitor):
    inativo = MunicipioFactory(nome="Vila Antiga", uf="PE", ativo=False)

    for cliente in (api, leitor):
        corpo = _historico(cliente, inativo)
        assert corpo["municipio"]["ativo"] is False


def test_municipio_sem_nada_vem_com_listas_vazias(api, municipio):
    corpo = _historico(api, municipio)

    assert corpo["municipio"]["nome"] == "Vila Modelo"
    for secao in (
        "demandas",
        "compras",
        "compras_por_ano",
        "formacoes",
        "formacoes_por_ano",
        "eventos",
        "linha_do_tempo",
    ):
        assert corpo[secao] == []


@pytest.mark.parametrize("pk", ["999999", "abc"])
def test_municipio_que_nao_existe_da_404(api, leitor, pk: str):
    for cliente in (api, leitor):
        assert cliente.get(f"/api/relacionamento/municipios/{pk}/").status_code == 404


def test_so_leitura(api, leitor, municipio):
    assert api.post(_url(municipio), {}, format="json").status_code == 405
    assert api.patch(_url(municipio), {}, format="json").status_code == 405
    assert leitor.post(_url(municipio), {}, format="json").status_code == 403
    assert api.post(LISTA, {}, format="json").status_code == 405
    assert leitor.post(LISTA, {}, format="json").status_code == 403


def test_consultas_nao_crescem_com_o_numero_de_linhas(leitor, municipio, autor):
    geral = ProjetoGeral.objects.create(nome="COLECAO GERAL")
    projeto = ProjetoFactory(nome="PROJETO A", projeto_geral=geral)
    tipo = TipoEventoFactory(nome="Formação")
    categoria = CategoriaDemanda.objects.create(nome="Material")

    def crescer(vezes: int) -> None:
        base = Demanda.objects.count()
        for i in range(base, base + vezes):
            produto = Produto.objects.create(codigo=f"KIT-{i}", nome=f"Kit {i}", projeto=projeto)
            _compra(
                municipio, projeto, autor, produto=produto, ano_uso=2020 + i % 3, data_compra=date(2026, 1, 1 + i % 28)
            )
            plano = PlanoFormacoes.objects.create(
                municipio=municipio, projeto=ProjetoFactory(), ano=2000 + i, created_by=autor
            )
            Formacao.objects.create(plano=plano, numero_formacao=1, data_formacao=date(2026, 5, 1 + i % 28))
            evento = _evento(
                municipio,
                projeto,
                tipo_evento=tipo,
                coordenador=UsuarioFactory(first_name="Coord", last_name=str(i)),
                inicio=datetime(2026, 12, 1 + i % 28, 12, 0, tzinfo=fuso.utc),
                fim=datetime(2026, 12, 1 + i % 28, 14, 0, tzinfo=fuso.utc),
            )
            Participation.objects.create(
                solicitacao=evento, usuario=UsuarioFactory(first_name="Form", last_name=str(i)), role="FORMADOR"
            )
            Demanda.objects.create(
                municipio=municipio, categoria=categoria, tipo="DUVIDA", descricao="x", contato_cargo="Cargo"
            )

    crescer(2)
    _historico(leitor, municipio)  # a primeira chamada esquenta o cache das permissões
    with CaptureQueriesContext(connection) as com_2:
        assert len(_historico(leitor, municipio)["eventos"]) == 2
    crescer(10)
    with CaptureQueriesContext(connection) as com_12:
        assert len(_historico(leitor, municipio)["eventos"]) == 12

    # Seis vezes mais linhas de cada tipo, as mesmas consultas: nenhuma por linha.
    assert len(com_12) == len(com_2)
    assert len(com_2) <= 12


@pytest.mark.parametrize(
    ("dias", "status", "titulo"),
    [
        (0, "agendada", "Formação 1 · PROJETO C · Agendada"),
        (5, "agendada", "Formação 1 · PROJETO C · Agendada"),
        (-1, "agendada", "Formação 1 · PROJETO C"),
        (-1, "cancelada", "Formação 1 · PROJETO C · Cancelada"),
    ],
)
def test_linha_do_tempo_so_diz_agendada_ate_o_dia(api, municipio, autor, dias, status, titulo):
    plano = PlanoFormacoes.objects.create(
        municipio=municipio, projeto=ProjetoFactory(nome="PROJETO C"), ano=2026, created_by=autor
    )
    dia = timezone.localdate() + timedelta(days=dias)
    Formacao.objects.create(plano=plano, numero_formacao=1, data_formacao=dia, status=status)
    assert [i["titulo"] for i in api.get(_url(municipio)).json()["linha_do_tempo"]] == [titulo]


def test_ano_de_uso_absurdo_nao_derruba_a_pagina(api, municipio, autor):
    _compra(municipio, ProjetoFactory(nome="PROJETO D"), autor, descricao_produto="Livro", ano_uso=20260)
    resposta = api.get(_url(municipio))
    assert resposta.status_code == 200
    assert resposta.json()["compras"][0]["ano_uso"] == 20260
    assert resposta.json()["linha_do_tempo"] == []  # sem data e sem ano que vire data


def test_evento_sem_projeto_de_outro_setor_entra_no_historico(leitor, municipio):
    """Decisão de Matheus (20/12/2026): o evento sem projeto de qualquer setor aparece no histórico do município,
    para quem só lê também: data, hora, tipo e quem criou."""
    criador = UsuarioFactory(first_name="Quem", last_name="Criou")
    evento = SolicitacaoFactory(
        municipio=municipio,
        projeto=None,
        gerencia=GerenciaFactory(nome_setor="Comercial"),
        tipo_evento=TipoEventoFactory(nome="Visita comercial", exige_projeto=False),
        status=Solicitacao.Status.APROVADO,
        usuario=criador,
        coordenador=None,
    )
    corpo = leitor.get(_url(municipio)).json()

    [saida] = corpo["eventos"]
    assert (saida["id"], saida["titulo"], saida["tipo_evento"]) == (evento.pk, "Visita comercial", "Visita comercial")
    assert saida["projetos"] is None
    assert saida["coordenador"] == "Quem Criou"
    assert [i["titulo"] for i in corpo["linha_do_tempo"]] == ["Visita comercial"]
    assert "Comercial" not in json.dumps(corpo)  # o setor do evento não sai


def test_lista_so_municipios_com_compra_ou_demanda(leitor, autor):
    """21/12/2026, Matheus: a busca mostra só quem tem compra; quem tem demanda e nenhuma compra também."""
    projeto = ProjetoFactory()
    com_compra = MunicipioFactory(nome="Bela Vista", uf="CE")
    _compra(com_compra, projeto, autor)
    _compra(com_compra, projeto, autor)  # duas compras: o município sai uma vez só
    com_demanda = MunicipioFactory(nome="Alto Alegre", uf="BA", ativo=False)  # inativo também entra
    Demanda.objects.create(
        municipio=com_demanda,
        categoria=CategoriaDemanda.objects.create(nome="Material"),
        tipo=Demanda.Tipo.DUVIDA,
        descricao="Duvida",
        contato_cargo="Secretaria",
    )
    so_inativa = MunicipioFactory(nome="Compra Apagada", uf="CE")
    _compra(so_inativa, projeto, autor, ativo=False)
    zerada = MunicipioFactory(nome="Compra Zerada", uf="CE")
    _compra(zerada, projeto, autor, quantidade=0)
    MunicipioFactory(nome="Sem Nada", uf="CE")

    resposta = leitor.get(LISTA)

    assert resposta.status_code == 200
    assert resposta.json() == [
        {"id": com_demanda.pk, "nome": "Alto Alegre", "uf": "BA"},
        {"id": com_compra.pk, "nome": "Bela Vista", "uf": "CE"},
    ]


def test_lista_em_uma_consulta(leitor, autor):
    projeto = ProjetoFactory()
    for i in range(5):
        _compra(MunicipioFactory(nome=f"Cidade {i}", uf="CE"), projeto, autor)
    leitor.get(LISTA)  # aquece sessão e permissão

    with CaptureQueriesContext(connection) as consultas:
        assert len(leitor.get(LISTA).json()) == 5

    assert len([q for q in consultas.captured_queries if 'FROM "core_municipio"' in q["sql"]]) == 1


def test_linha_do_tempo_traz_as_visitas_da_expedicao(api, municipio, autor):
    """A que aconteceu e a marcada entram; a adiada, a cancelada, a sem data e a de outro município, não."""
    hoje = timezone.localdate()

    def visita(parceiro, data, *, de=municipio, suspensao="", aconteceu=False):
        v = VisitaExpedicao.objects.create(parceiro=parceiro, data=data, suspensao=suspensao, registrada_por=autor)
        v.municipios.create(municipio=de)
        if aconteceu:
            v.etapas.create(numero=9, concluida_em=data)

    visita("Parceiro A", hoje - timedelta(days=5), aconteceu=True)
    visita("Parceiro B", hoje + timedelta(days=5))
    visita("Adiada", hoje, suspensao="ADIADA")
    visita("Cancelada", hoje, suspensao="CANCELADA")
    visita("Sem data", None)
    visita("Outro município", hoje, de=MunicipioFactory())

    linha = api.get(_url(municipio)).json()["linha_do_tempo"]
    assert [(i["tipo"], i["titulo"]) for i in linha] == [
        ("visita", "Visita à Aprender com Parceiro B (marcada)"),
        ("visita", "Visita à Aprender com Parceiro A"),
    ]
    assert linha[1]["id"] == VisitaExpedicao.objects.get(parceiro="Parceiro A").pk
