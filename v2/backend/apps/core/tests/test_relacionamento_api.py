"""
Relacionamento (1ª entrega, 16/12/2026): regras da API de Demandas e Categorias.

Quem pode cada coisa está em `test_relacionamento_rbac.py`; aqui quem chama é sempre quem registra (superusuário
com nome, para a linha do tempo) ou a Diretoria, onde o que importa é o que o leitor recebe.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportUnusedFunction=false, reportOptionalMemberAccess=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false, reportUnknownLambdaType=false

from __future__ import annotations

import json
from datetime import date, datetime, timedelta
from datetime import timezone as fuso
from typing import Any
from unittest.mock import patch

from django.core.cache import cache
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

import pytest

from apps.core.models import (
    AuditLog,
    CategoriaDemanda,
    Demanda,
    EncaminhamentoDemanda,
    ProjetoGeral,
    Usuario,
)
from apps.core.serializers.relacionamento import CategoriaDemandaSerializer
from apps.core.tests.factories import MunicipioFactory, UsuarioFactory, com_pacote_da_diretoria

pytestmark = pytest.mark.django_db

DEMANDAS = "/api/relacionamento/demandas/"
CATEGORIAS = "/api/relacionamento/categorias/"


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def pessoa() -> Usuario:
    return UsuarioFactory(superuser=True, first_name="Pessoa", last_name="Exemplo")


@pytest.fixture
def api(pessoa) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=pessoa)
    return client


@pytest.fixture
def leitor() -> APIClient:
    usuario = UsuarioFactory()
    com_pacote_da_diretoria(usuario)
    client = APIClient()
    client.force_authenticate(user=usuario)
    return client


@pytest.fixture
def categoria() -> CategoriaDemanda:
    return CategoriaDemanda.objects.create(nome="Material")


@pytest.fixture
def municipio():
    return MunicipioFactory(nome="Vila Modelo", uf="CE")


@pytest.fixture
def payload(municipio, categoria) -> dict[str, Any]:
    return {
        "municipio": municipio.pk,
        "categoria": categoria.pk,
        "tipo": "INSATISFACAO",
        "descricao": "O kit chegou incompleto.",
        "contato_cargo": "Secretaria de Educacao",
    }


def _demanda(municipio, categoria, **extra: Any) -> Demanda:
    dados = {
        "municipio": municipio,
        "categoria": categoria,
        "tipo": Demanda.Tipo.DUVIDA,
        "descricao": "Duvida sobre o calendario",
        "contato_cargo": "Secretaria de Educacao",
        **extra,
    }
    return Demanda.objects.create(**dados)


def _erros(resposta) -> dict[str, list[str]]:
    assert resposta.status_code == 400, resposta.data
    return resposta.data["errors"]


def _linhas(demanda_id: int) -> list[str]:
    return list(
        EncaminhamentoDemanda.objects.filter(demanda_id=demanda_id).order_by("id").values_list("texto", flat=True)
    )


# ----------------------------------------------------------------------------
# Registrar
# ----------------------------------------------------------------------------


def test_criar_grava_rotulos_e_linha_do_tempo(api, payload, municipio, categoria, pessoa):
    colecao = ProjetoGeral.objects.create(nome="COLECAO EXEMPLO")

    resposta = api.post(
        DEMANDAS,
        {**payload, "colecao": colecao.pk, "canal": "EMAIL", "areas": ["GALPAO", "LOGISTICA", "GALPAO"]},
        format="json",
    )

    assert resposta.status_code == 201, resposta.data
    corpo = resposta.data
    demanda = Demanda.objects.get(pk=corpo["id"])
    assert demanda.registrada_por == pessoa
    assert corpo["municipio"] == municipio.pk
    assert corpo["municipio_rotulo"] == "Vila Modelo · CE"
    assert corpo["categoria"] == categoria.pk
    assert corpo["categoria_nome"] == "Material"
    assert corpo["colecao"] == colecao.pk
    assert corpo["colecao_nome"] == "COLECAO EXEMPLO"
    assert corpo["registrada_por"] == "Pessoa Exemplo"
    assert corpo["situacao"] == "ABERTA"
    assert corpo["origem"] == "RELACIONAMENTO"
    assert corpo["data_contato"] == timezone.localdate().isoformat()
    assert corpo["prazo"] is None
    assert corpo["areas"] == ["LOGISTICA", "GALPAO"]  # sem repetir, na ordem da lista de áreas
    assert [e["texto"] for e in corpo["encaminhamentos"]] == [
        "Demanda registrada por Pessoa Exemplo (E-mail).",
        "Encaminhada para Logística.",
        "Encaminhada para Galpão.",
    ]
    assert {e["autor"] for e in corpo["encaminhamentos"]} == {"Pessoa Exemplo"}
    assert set(corpo["encaminhamentos"][0]) == {"id", "texto", "autor", "criado_em"}


def test_satisfacao_nasce_concluida_e_o_canal_padrao_e_whatsapp(api, payload):
    resposta = api.post(DEMANDAS, {**payload, "tipo": "SATISFACAO"}, format="json")

    assert resposta.status_code == 201, resposta.data
    assert resposta.data["situacao"] == "CONCLUIDA"
    assert resposta.data["canal"] == "WHATSAPP"
    assert resposta.data["encaminhamentos"][0]["texto"] == "Demanda registrada por Pessoa Exemplo (WhatsApp)."


def test_origem_situacao_e_autor_vem_do_servidor(api, payload, pessoa):
    outra = UsuarioFactory()

    resposta = api.post(
        DEMANDAS,
        {**payload, "origem": "COMERCIAL", "situacao": "CONCLUIDA", "registrada_por": outra.pk},
        format="json",
    )

    demanda = Demanda.objects.get(pk=resposta.data["id"])
    assert (demanda.origem, demanda.situacao, demanda.registrada_por) == ("RELACIONAMENTO", "ABERTA", pessoa)


def test_autor_sem_nome_nunca_aparece_pelo_login(payload):
    sem_nome = UsuarioFactory(superuser=True, username="12345678901")
    cliente = APIClient()
    cliente.force_authenticate(user=sem_nome)

    resposta = cliente.post(DEMANDAS, payload, format="json")

    assert resposta.status_code == 201, resposta.data
    assert resposta.data["registrada_por"] == f"Usuario #{sem_nome.pk}"
    assert "12345678901" not in json.dumps(resposta.data, default=str)


@pytest.mark.parametrize(
    ("campo", "mensagem"),
    [
        ("municipio", "Escolha o município."),
        ("tipo", "Escolha o tipo da demanda."),
        ("categoria", "Escolha a categoria."),
        ("descricao", "Descreva o que o município pediu ou relatou."),
        ("contato_cargo", "Informe o cargo do contato no município."),
    ],
)
@pytest.mark.parametrize("vazio", ["ausente", "", None])
def test_campos_obrigatorios(api, payload, campo: str, mensagem: str, vazio):
    corpo = dict(payload)
    if vazio == "ausente":
        del corpo[campo]
    else:
        corpo[campo] = vazio

    erros = _erros(api.post(DEMANDAS, corpo, format="json"))

    assert erros == {campo: [mensagem]}
    assert not Demanda.objects.exists()


def test_categoria_inativa_nao_entra(api, payload, categoria):
    CategoriaDemanda.objects.filter(pk=categoria.pk).update(ativa=False)

    erros = _erros(api.post(DEMANDAS, payload, format="json"))

    assert list(erros) == ["categoria"]
    assert not Demanda.objects.exists()


@pytest.mark.parametrize("campo", ["contato_nome", "contato_cargo"])
@pytest.mark.parametrize(
    "valor",
    [
        "fulano@exemplo.invalid",
        "(85) 9 9999-9999",
        "85999999999",
        "Diretora 3333-4444",
        "123.456.789-09",
    ],
)
def test_contato_recusa_telefone_email_e_cpf(api, payload, campo: str, valor: str):
    erros = _erros(api.post(DEMANDAS, {**payload, campo: valor}, format="json"))

    assert list(erros) == [campo]
    assert not Demanda.objects.exists()


def test_contato_com_poucos_numeros_passa(api, payload):
    resposta = api.post(
        DEMANDAS,
        {**payload, "contato_cargo": "Diretora da Escola 1234567", "contato_nome": "Contato Exemplo"},
        format="json",
    )

    assert resposta.status_code == 201, resposta.data


@pytest.mark.parametrize(
    ("campo", "valor"),
    [
        ("descricao", "x" * 2001),
        ("contato_cargo", "x" * 121),
        ("contato_nome", "x" * 121),
        ("observacao_interna", "x" * 1001),
        ("areas", ["MARKETING"]),
        ("areas", "LOGISTICA"),
        ("canal", "CARTA"),
        ("tipo", "OUTRO"),
        ("prazo", "31/12/2026"),
        ("municipio", 999999),
        ("categoria", 999999),
        ("colecao", 999999),
    ],
)
def test_valores_invalidos(api, payload, campo: str, valor):
    erros = _erros(api.post(DEMANDAS, {**payload, campo: valor}, format="json"))

    assert list(erros) == [campo]
    assert not Demanda.objects.exists()


# ----------------------------------------------------------------------------
# Lista, detalhe e filtros
# ----------------------------------------------------------------------------


def test_lista_vem_da_mais_recente_para_a_mais_antiga_e_pagina(api, municipio, categoria):
    antiga = _demanda(municipio, categoria, data_contato=date(2026, 10, 1))
    nova = _demanda(municipio, categoria, data_contato=date(2026, 12, 1))
    empate = _demanda(municipio, categoria, data_contato=date(2026, 12, 1))

    resposta = api.get(DEMANDAS, {"page_size": 2})

    assert resposta.data["count"] == 3
    assert [d["id"] for d in resposta.data["results"]] == [empate.pk, nova.pk]
    assert [d["id"] for d in api.get(DEMANDAS, {"page_size": 2, "page": 2}).data["results"]] == [antiga.pk]
    assert "encaminhamentos" not in resposta.data["results"][0]


def test_filtros(api, municipio, categoria):
    outro_municipio = MunicipioFactory(nome="Porto Exemplo", uf="PI")
    outra_categoria = CategoriaDemanda.objects.create(nome="Formacao")
    colecao = ProjetoGeral.objects.create(nome="COLECAO EXEMPLO")
    primeira = _demanda(municipio, categoria, data_contato=date(2026, 11, 30), descricao="Kit incompleto")
    segunda = _demanda(
        outro_municipio,
        outra_categoria,
        data_contato=date(2026, 12, 1),
        tipo=Demanda.Tipo.INSATISFACAO,
        situacao=Demanda.Situacao.EM_ANDAMENTO,
        colecao=colecao,
    )

    def ids(**parametros: Any) -> list[int]:
        resposta = api.get(DEMANDAS, parametros)
        assert resposta.status_code == 200, resposta.data
        return [d["id"] for d in resposta.data["results"]]

    assert ids(categoria=outra_categoria.pk) == [segunda.pk]
    assert ids(tipo="INSATISFACAO") == [segunda.pk]
    assert ids(situacao="EM_ANDAMENTO") == [segunda.pk]
    assert ids(colecao=colecao.pk) == [segunda.pk]
    assert ids(municipio=municipio.pk) == [primeira.pk]
    assert ids(mes="2026-11") == [primeira.pk]
    assert ids(mes="2026-12") == [segunda.pk]
    assert ids(q="porto") == [segunda.pk]
    assert ids(q="incompleto") == [primeira.pk]
    assert ids(q=str(primeira.pk)) == [primeira.pk]
    assert ids(q="nada disso") == []
    assert ids(q="²") == []
    assert ids(q="9" * 30) == []
    assert ids(mes="2026-11", tipo="INSATISFACAO") == []


def test_filtro_vencida_conta_o_mesmo_que_o_indicador(api, municipio, categoria):
    hoje = timezone.localdate()
    ontem = hoje - timedelta(days=1)
    vencida = _demanda(municipio, categoria, prazo=ontem)
    outras = {
        _demanda(municipio, categoria, prazo=hoje).pk,
        _demanda(municipio, categoria, prazo=None).pk,
        _demanda(municipio, categoria, prazo=ontem, situacao="CONCLUIDA").pk,
    }

    assert [d["id"] for d in api.get(DEMANDAS, {"vencida": "true"}).data["results"]] == [vencida.pk]
    assert {d["id"] for d in api.get(DEMANDAS, {"vencida": "false"}).data["results"]} == outras
    assert api.get(f"{DEMANDAS}resumo/").data["prazo_vencido"] == 1


@pytest.mark.parametrize(
    ("parametro", "valor"),
    [("mes", "11/2026"), ("mes", "2026-13"), ("tipo", "OUTRO"), ("situacao", "X"), ("categoria", "999999")],
)
def test_filtro_invalido_da_400(api, parametro: str, valor: str):
    assert api.get(DEMANDAS, {parametro: valor}).status_code == 400


def test_leitor_nao_recebe_nome_do_contato_nem_observacao(api, leitor, municipio, categoria):
    demanda = _demanda(municipio, categoria, contato_nome="Contato Exemplo", observacao_interna="So da equipe")

    for url in (DEMANDAS, f"{DEMANDAS}{demanda.pk}/"):
        visto = leitor.get(url).data
        item = visto["results"][0] if "results" in visto else visto
        assert "contato_nome" not in item
        assert "observacao_interna" not in item
        assert item["contato_cargo"] == "Secretaria de Educacao"

        completo = api.get(url).data
        item = completo["results"][0] if "results" in completo else completo
        assert item["contato_nome"] == "Contato Exemplo"
        assert item["observacao_interna"] == "So da equipe"


def test_lista_nao_faz_consulta_por_linha(api, municipio, categoria, pessoa, django_assert_max_num_queries):
    for _ in range(5):
        _demanda(
            MunicipioFactory(),
            categoria,
            registrada_por=pessoa,
            colecao=ProjetoGeral.objects.create(nome=f"COLECAO {ProjetoGeral.objects.count()}"),
        )

    with django_assert_max_num_queries(6):
        assert api.get(DEMANDAS).data["count"] == 5


# ----------------------------------------------------------------------------
# Situação, correção e encaminhamentos
# ----------------------------------------------------------------------------


def test_mudar_situacao_grava_a_linha(api, municipio, categoria):
    demanda = _demanda(municipio, categoria)

    resposta = api.patch(f"{DEMANDAS}{demanda.pk}/", {"situacao": "AGUARDANDO_AREA"}, format="json")

    assert resposta.status_code == 200, resposta.data
    assert resposta.data["situacao"] == "AGUARDANDO_AREA"
    assert [e["texto"] for e in resposta.data["encaminhamentos"]] == ["Situação alterada para “Aguardando outra área”."]
    demanda.refresh_from_db()
    assert demanda.situacao == "AGUARDANDO_AREA"


def test_corrigir_grava_os_campos_e_uma_linha(api, municipio, categoria, pessoa):
    autor = UsuarioFactory()
    demanda = _demanda(municipio, categoria, registrada_por=autor, origem="COMERCIAL", areas=["SUPORTE"])
    outro = MunicipioFactory()

    resposta = api.patch(
        f"{DEMANDAS}{demanda.pk}/",
        {
            "municipio": outro.pk,
            "descricao": "Texto corrigido",
            "areas": ["DAT", "SUPORTE"],
            "prazo": "2026-12-20",
            "contato_nome": "Contato Exemplo",
            # mandado junto, sem mudar: não conta como correção
            "categoria": categoria.pk,
            # nunca mudam
            "origem": "RELACIONAMENTO",
            "registrada_por": pessoa.pk,
        },
        format="json",
    )

    assert resposta.status_code == 200, resposta.data
    demanda.refresh_from_db()
    assert demanda.municipio == outro
    assert demanda.descricao == "Texto corrigido"
    assert demanda.areas == ["SUPORTE", "DAT"]
    assert demanda.prazo == date(2026, 12, 20)
    assert (demanda.origem, demanda.registrada_por) == ("COMERCIAL", autor)
    assert demanda.situacao == "ABERTA"
    assert _linhas(demanda.pk) == ["Demanda corrigida por Pessoa Exemplo."]


def test_corrigir_para_satisfacao_nao_conclui(api, municipio, categoria):
    demanda = _demanda(municipio, categoria)

    resposta = api.patch(f"{DEMANDAS}{demanda.pk}/", {"tipo": "SATISFACAO"}, format="json")

    assert resposta.data["situacao"] == "ABERTA"
    assert _linhas(demanda.pk) == ["Demanda corrigida por Pessoa Exemplo."]


def test_situacao_e_correcao_juntas_gravam_as_duas_linhas(api, municipio, categoria):
    demanda = _demanda(municipio, categoria)

    api.patch(f"{DEMANDAS}{demanda.pk}/", {"situacao": "CONCLUIDA", "canal": "VISITA"}, format="json")

    assert _linhas(demanda.pk) == ["Situação alterada para “Concluída”.", "Demanda corrigida por Pessoa Exemplo."]


def test_sem_mudanca_real_nao_grava_nada(api, municipio, categoria, django_capture_on_commit_callbacks):
    demanda = _demanda(municipio, categoria, areas=["LOGISTICA", "GALPAO"])
    antes = Demanda.objects.values().get(pk=demanda.pk)

    with django_capture_on_commit_callbacks(execute=True):
        resposta = api.patch(
            f"{DEMANDAS}{demanda.pk}/",
            {
                "situacao": "ABERTA",
                "municipio": municipio.pk,
                "tipo": "DUVIDA",
                "areas": ["GALPAO", "LOGISTICA"],
                "data_contato": demanda.data_contato.isoformat(),
                "contato_nome": "",
                "colecao": None,
            },
            format="json",
        )

    assert resposta.status_code == 200, resposta.data
    assert resposta.data["id"] == demanda.pk
    assert Demanda.objects.values().get(pk=demanda.pk) == antes
    assert _linhas(demanda.pk) == []
    assert not AuditLog.objects.filter(model_name="Demanda").exists()


def test_correcao_aceita_a_categoria_que_ja_tem_mesmo_inativa(api, municipio, categoria):
    demanda = _demanda(municipio, categoria)
    CategoriaDemanda.objects.filter(pk=categoria.pk).update(ativa=False)
    outra_inativa = CategoriaDemanda.objects.create(nome="Antiga", ativa=False)

    erros = _erros(api.patch(f"{DEMANDAS}{demanda.pk}/", {"categoria": outra_inativa.pk}, format="json"))
    assert list(erros) == ["categoria"]

    resposta = api.patch(
        f"{DEMANDAS}{demanda.pk}/", {"categoria": categoria.pk, "descricao": "Outro texto"}, format="json"
    )
    assert resposta.status_code == 200, resposta.data


@pytest.mark.parametrize(
    ("campo", "valor"),
    [
        ("municipio", None),
        ("categoria", None),
        ("descricao", ""),
        ("contato_cargo", ""),
        ("contato_cargo", "85999999999"),
        ("contato_nome", "fulano@exemplo.invalid"),
        ("situacao", "OUTRA"),
    ],
)
def test_correcao_tem_as_mesmas_validacoes(api, municipio, categoria, campo: str, valor):
    demanda = _demanda(municipio, categoria)
    antes = Demanda.objects.values().get(pk=demanda.pk)

    erros = _erros(api.patch(f"{DEMANDAS}{demanda.pk}/", {campo: valor}, format="json"))

    assert list(erros) == [campo]
    assert Demanda.objects.values().get(pk=demanda.pk) == antes
    assert _linhas(demanda.pk) == []


def test_encaminhamento_entra_no_fim_da_linha_do_tempo(api, payload):
    criada = api.post(DEMANDAS, payload, format="json").data

    resposta = api.post(f"{DEMANDAS}{criada['id']}/encaminhamentos/", {"texto": "  Pedi o rastreio.  "}, format="json")

    assert resposta.status_code == 201, resposta.data
    assert resposta.data["texto"] == "Pedi o rastreio."
    assert resposta.data["autor"] == "Pessoa Exemplo"
    detalhe = api.get(f"{DEMANDAS}{criada['id']}/").data
    assert [e["texto"] for e in detalhe["encaminhamentos"]][-1] == "Pedi o rastreio."
    assert len(detalhe["encaminhamentos"]) == 2


@pytest.mark.parametrize("corpo", [{}, {"texto": ""}, {"texto": "   "}, {"texto": "x" * 2001}])
def test_encaminhamento_vazio_ou_grande_demais(api, municipio, categoria, corpo):
    demanda = _demanda(municipio, categoria)

    erros = _erros(api.post(f"{DEMANDAS}{demanda.pk}/encaminhamentos/", corpo, format="json"))

    assert list(erros) == ["texto"]
    assert _linhas(demanda.pk) == []


def test_encaminhamento_de_demanda_inexistente_da_404(api):
    assert api.post(f"{DEMANDAS}999999/encaminhamentos/", {"texto": "x"}, format="json").status_code == 404


# ----------------------------------------------------------------------------
# Indicadores
# ----------------------------------------------------------------------------


def test_resumo_conta_os_quatro_indicadores_no_dia_de_fortaleza(api, municipio, categoria):
    # 02:30 UTC de 17/12 ainda é 23:30 de 16/12 em Fortaleza.
    agora = datetime(2026, 12, 17, 2, 30, tzinfo=fuso.utc)
    hoje = date(2026, 12, 16)
    ontem = hoje - timedelta(days=1)

    def cria(**extra: Any) -> None:
        _demanda(municipio, categoria, **{"data_contato": hoje, **extra})

    cria(prazo=hoje)  # aberta, vence hoje: ainda não venceu
    cria(prazo=ontem, tipo="INSATISFACAO")  # aberta, vencida, insatisfação
    cria(prazo=None, situacao="EM_ANDAMENTO")  # sem prazo não vence
    cria(prazo=ontem, situacao="CONCLUIDA", tipo="INSATISFACAO")  # concluída não vence nem conta em aberto
    cria(situacao="CONCLUIDA", data_contato=hoje - timedelta(days=30))  # no limite dos 30 dias
    cria(situacao="CONCLUIDA", data_contato=hoje - timedelta(days=31))  # fora

    with patch("django.utils.timezone.now", return_value=agora):
        resposta = api.get(f"{DEMANDAS}resumo/")

    assert resposta.status_code == 200, resposta.data
    assert resposta.data == {
        "em_aberto": 3,
        "prazo_vencido": 1,
        "insatisfacoes_em_aberto": 1,
        "concluidas_30_dias": 2,
    }


def test_data_do_contato_padrao_e_o_dia_de_fortaleza(api, payload):
    with patch("django.utils.timezone.now", return_value=datetime(2026, 12, 17, 2, 30, tzinfo=fuso.utc)):
        resposta = api.post(DEMANDAS, payload, format="json")

    assert resposta.data["data_contato"] == "2026-12-16"


def test_resumo_vazio(api):
    assert api.get(f"{DEMANDAS}resumo/").data == {
        "em_aberto": 0,
        "prazo_vencido": 0,
        "insatisfacoes_em_aberto": 0,
        "concluidas_30_dias": 0,
    }


# ----------------------------------------------------------------------------
# Auditoria (sem texto, sem nome)
# ----------------------------------------------------------------------------


def _auditoria() -> list[tuple[str, str, dict[str, Any]]]:
    return list(
        AuditLog.objects.filter(model_name__in=["Demanda", "CategoriaDemanda", "EncaminhamentoDemanda"]).values_list(
            "action", "model_name", "details"
        )
    )


def test_auditoria_so_guarda_ids_escolhas_e_nomes_de_campos(api, pessoa, municipio, django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks(execute=True):
        categoria_id = api.post(CATEGORIAS, {"nome": "Segredo da categoria"}, format="json").data["id"]
        criada = api.post(
            DEMANDAS,
            {
                "municipio": municipio.pk,
                "categoria": categoria_id,
                "tipo": "DUVIDA",
                "descricao": "Segredo da descricao",
                "contato_cargo": "Segredo do cargo",
                "contato_nome": "Segredo do nome",
                "observacao_interna": "Segredo da observacao",
            },
            format="json",
        ).data
        url = f"{DEMANDAS}{criada['id']}/"
        api.patch(url, {"situacao": "CONCLUIDA"}, format="json")
        api.patch(url, {"descricao": "Segredo corrigido", "contato_nome": "Outro segredo"}, format="json")
        enc = api.post(f"{url}encaminhamentos/", {"texto": "Segredo do encaminhamento"}, format="json").data
        api.patch(f"{CATEGORIAS}{categoria_id}/", {"nome": "Outro segredo de categoria"}, format="json")
        api.patch(f"{CATEGORIAS}{categoria_id}/", {"nome": "Outro segredo de categoria"}, format="json")

    registros = _auditoria()

    assert sorted((acao, modelo) for acao, modelo, _ in registros) == [
        ("CREATE", "CategoriaDemanda"),
        ("CREATE", "Demanda"),
        ("CREATE", "EncaminhamentoDemanda"),
        ("UPDATE", "CategoriaDemanda"),
        ("UPDATE", "Demanda"),
        ("UPDATE", "Demanda"),
    ]
    assert "segredo" not in json.dumps(registros, ensure_ascii=False).lower()
    assert set(AuditLog.objects.filter(model_name="Demanda").values_list("usuario_id", flat=True)) == {pessoa.pk}
    detalhes = {(acao, modelo, tuple(sorted(d))): d for acao, modelo, d in registros}
    criacao = detalhes[
        ("CREATE", "Demanda", ("canal", "categoria_id", "demanda_id", "municipio_id", "situacao", "tipo"))
    ]
    assert criacao["demanda_id"] == criada["id"]
    assert detalhes[("UPDATE", "Demanda", ("demanda_id", "situacao"))]["situacao"] == "CONCLUIDA"
    assert sorted(detalhes[("UPDATE", "Demanda", ("campos", "demanda_id"))]["campos"]) == ["contato_nome", "descricao"]
    assert (
        detalhes[("CREATE", "EncaminhamentoDemanda", ("demanda_id", "encaminhamento_id"))]["encaminhamento_id"]
        == enc["id"]
    )


# ----------------------------------------------------------------------------
# Categorias
# ----------------------------------------------------------------------------


def test_categorias_em_ordem_alfabetica_com_o_total_de_demandas(api, municipio, categoria):
    CategoriaDemanda.objects.create(nome="acesso", ativa=False)
    _demanda(municipio, categoria)
    _demanda(municipio, categoria)

    resultados = api.get(CATEGORIAS).data["results"]

    assert [(c["nome"], c["ativa"], c["total_demandas"]) for c in resultados] == [
        ("acesso", False, 0),
        ("Material", True, 2),
    ]


def test_criar_renomear_e_desativar_categoria(api, municipio):
    criada = api.post(CATEGORIAS, {"nome": "  Elogios  "}, format="json")
    assert criada.status_code == 201, criada.data
    assert (criada.data["nome"], criada.data["ativa"], criada.data["total_demandas"]) == ("Elogios", True, 0)
    url = f"{CATEGORIAS}{criada.data['id']}/"
    _demanda(municipio, CategoriaDemanda.objects.get(pk=criada.data["id"]))

    renomeada = api.patch(url, {"nome": "Elogios e sugestões"}, format="json")
    desativada = api.patch(url, {"ativa": False}, format="json")

    assert renomeada.data["nome"] == "Elogios e sugestões"
    assert (desativada.data["ativa"], desativada.data["total_demandas"]) == (False, 1)


@pytest.mark.parametrize("nome", ["Material", "material", "  MATERIAL "])
def test_categoria_com_nome_repetido(api, categoria, nome: str):
    erros = _erros(api.post(CATEGORIAS, {"nome": nome}, format="json"))

    assert list(erros) == ["nome"]
    assert CategoriaDemanda.objects.count() == 1


def test_renomear_para_o_nome_de_outra_nao_entra_mas_para_o_proprio_entra(api, categoria):
    outra = CategoriaDemanda.objects.create(nome="Formacao")

    erros = _erros(api.patch(f"{CATEGORIAS}{outra.pk}/", {"nome": "MATERIAL"}, format="json"))
    assert list(erros) == ["nome"]

    assert api.patch(f"{CATEGORIAS}{outra.pk}/", {"nome": "FORMACAO"}, format="json").status_code == 200


@pytest.mark.parametrize("nome", ["", "   ", "x" * 81])
def test_categoria_sem_nome_ou_grande_demais(api, nome: str):
    erros = _erros(api.post(CATEGORIAS, {"nome": nome}, format="json"))

    assert list(erros) == ["nome"]


# ----------------------------------------------------------------------------
# Telefone, e-mail e CPF também fora dos textos livres
# ----------------------------------------------------------------------------

SEM_CONTATO = "Não escreva telefone, e-mail ou CPF."

COM_CONTATO = [
    "Ligar para (85) 9 9999-9999",
    "Número 85999999999",
    "+55 85 99999-9999",
    "Retornar no 3333-4444",
    "Retornar no 3333 4444",
    "Falar no 99999.9999",
    "CPF 123.456.789-09",
    "CPF 12345678909",
    "Mandar para fulano@exemplo.invalid",
    "Mandar para fulano\uff20exemplo.invalid",
    "Ligar \uff18\uff15\uff19\uff19\uff19\uff19\uff19\uff0d\uff19\uff19\uff19\uff19",
    "Ligar \u202a+55 85 99999\u20119999\u202c",  # marcas de direção e hífen do WhatsApp
    "Ligar 8599\u200b999999",  # espaço de largura zero
    "Ligar 85 \u2013 99999 \u2013 9999",
]

SEM_CONTATO_PESSOAL = [
    "Reunião em 12/12/2026 às 14:00",
    "Datas 12.12.2026, 12-12-2026 e 2026-12-12",
    "Entrega de 12/12/2026 - 15/12/2026",
    "Das 08:00 às 12:00 e das 13h30 às 17h00",
    "Valor de R$ 12.345.678,90 ou R$ 1.500,00",
    "Orçamento de R$ 12345678 para 2027",
    "Saldo de 1.234.567,89 reais",
    "Ano letivo 2025-2026",
    "São 1.250 alunos nas turmas 101, 102 e 103",
    "Kit do 3º ano: 30 unidades em 10/12, turno 1",
]


def _manda_texto(api, campo: str, texto: str, payload: dict[str, Any], municipio, categoria):
    """Manda `texto` no campo pela criação ou pelo encaminhamento; devolve a resposta."""
    if campo == "texto":
        demanda = _demanda(municipio, categoria)
        return api.post(f"{DEMANDAS}{demanda.pk}/encaminhamentos/", {"texto": texto}, format="json")
    return api.post(DEMANDAS, {**payload, campo: texto}, format="json")


@pytest.mark.parametrize("campo", ["descricao", "observacao_interna", "texto"])
@pytest.mark.parametrize("texto", COM_CONTATO)
def test_texto_livre_recusa_telefone_email_e_cpf(api, payload, municipio, categoria, campo: str, texto: str):
    erros = _erros(_manda_texto(api, campo, texto, payload, municipio, categoria))

    assert erros == {campo: [SEM_CONTATO]}
    assert not EncaminhamentoDemanda.objects.exists()


@pytest.mark.parametrize("campo", ["descricao", "observacao_interna", "texto"])
@pytest.mark.parametrize("texto", SEM_CONTATO_PESSOAL)
def test_texto_livre_aceita_datas_horarios_e_valores(api, payload, municipio, categoria, campo: str, texto: str):
    resposta = _manda_texto(api, campo, texto, payload, municipio, categoria)

    assert resposta.status_code == 201, resposta.data
    assert resposta.data[campo] == texto  # grava o que a pessoa escreveu, não a forma normalizada


def test_correcao_tambem_recusa_telefone_no_texto(api, municipio, categoria):
    demanda = _demanda(municipio, categoria)
    url = f"{DEMANDAS}{demanda.pk}/"

    for campo in ("descricao", "observacao_interna"):
        erros = _erros(api.patch(url, {campo: "Ligar para (85) 9 9999-9999"}, format="json"))
        assert erros == {campo: [SEM_CONTATO]}
    assert _linhas(demanda.pk) == []


@pytest.mark.parametrize("campo", ["contato_nome", "contato_cargo"])
def test_contato_normaliza_antes_de_conferir(api, payload, campo: str):
    erros = _erros(api.post(DEMANDAS, {**payload, campo: "fulano\uff20exemplo"}, format="json"))

    assert list(erros) == [campo]


# ----------------------------------------------------------------------------
# Data do contato
# ----------------------------------------------------------------------------


def test_data_do_contato_no_futuro_nao_entra(api, payload, municipio, categoria):
    demanda = _demanda(municipio, categoria, data_contato=date(2026, 12, 1))
    # 02:30 UTC de 17/12: em Fortaleza ainda é 16/12, então 17/12 é futuro.
    with patch("django.utils.timezone.now", return_value=datetime(2026, 12, 17, 2, 30, tzinfo=fuso.utc)):
        criar = api.post(DEMANDAS, {**payload, "data_contato": "2026-12-17"}, format="json")
        corrigir = api.patch(f"{DEMANDAS}{demanda.pk}/", {"data_contato": "2026-12-17"}, format="json")
        hoje = api.post(DEMANDAS, {**payload, "data_contato": "2026-12-16"}, format="json")

    assert _erros(criar) == {"data_contato": ["A data do contato não pode ser no futuro."]}
    assert _erros(corrigir) == {"data_contato": ["A data do contato não pode ser no futuro."]}
    assert hoje.status_code == 201, hoje.data
    demanda.refresh_from_db()
    assert demanda.data_contato == date(2026, 12, 1)


# ----------------------------------------------------------------------------
# A resposta de criar e corrigir não faz uma consulta por linha
# ----------------------------------------------------------------------------


def _consultas_de_leitura(chamada) -> int:
    with CaptureQueriesContext(connection) as consultas:
        resposta = chamada()
    assert resposta.status_code in (200, 201), resposta.data
    return sum(1 for c in consultas.captured_queries if c["sql"].startswith("SELECT"))


def test_resposta_do_post_le_a_linha_do_tempo_de_uma_vez(api, payload):
    sem_area = _consultas_de_leitura(lambda: api.post(DEMANDAS, payload, format="json"))
    todas = _consultas_de_leitura(lambda: api.post(DEMANDAS, {**payload, "areas": Demanda.Area.values}, format="json"))

    assert todas == sem_area


def test_resposta_do_patch_le_a_linha_do_tempo_de_uma_vez(api, municipio, categoria):
    def demanda_com_linhas(quantas: int) -> int:
        demanda = _demanda(municipio, categoria)
        for i in range(quantas):
            EncaminhamentoDemanda.objects.create(demanda=demanda, texto=f"Linha {i}", autor=UsuarioFactory())
        return demanda.pk

    curta, longa = demanda_com_linhas(1), demanda_com_linhas(6)
    corrige = {"descricao": "Texto corrigido"}

    consultas_curta = _consultas_de_leitura(lambda: api.patch(f"{DEMANDAS}{curta}/", corrige, format="json"))
    consultas_longa = _consultas_de_leitura(lambda: api.patch(f"{DEMANDAS}{longa}/", corrige, format="json"))

    assert consultas_longa == consultas_curta


# ----------------------------------------------------------------------------
# Categoria repetida em corrida
# ----------------------------------------------------------------------------


@pytest.mark.parametrize("metodo", ["post", "patch"])
def test_categoria_repetida_em_corrida_da_400(api, categoria, metodo: str):
    """Duas pessoas ao mesmo tempo: a conferência passa nas duas e quem segura é a constraint do banco."""
    outra = CategoriaDemanda.objects.create(nome="Formacao")
    url = CATEGORIAS if metodo == "post" else f"{CATEGORIAS}{outra.pk}/"

    with patch.object(CategoriaDemandaSerializer, "validate_nome", lambda self, value: value):
        erros = _erros(getattr(api, metodo)(url, {"nome": "MATERIAL"}, format="json"))

    assert erros == {"nome": ["Já existe uma categoria com esse nome."]}
    assert sorted(CategoriaDemanda.objects.values_list("nome", flat=True)) == ["Formacao", "Material"]


def test_leitor_nao_acha_demanda_pelo_nome_do_contato(api, leitor, municipio, categoria):
    """O nome do contato não entra na busca: senão o leitor, que não o vê, o descobriria perguntando."""
    _demanda(municipio, categoria, contato_nome="Zulmira Exemplo", observacao_interna="Sigilo interno")

    for termo in ("Zulmira", "Sigilo"):
        for cliente in (leitor, api):
            resposta = cliente.get(DEMANDAS, {"q": termo})
            assert resposta.status_code == 200
            assert resposta.data["count"] == 0


# ----------------------------------------------------------------------------
# Relatório mensal (sempre pela data do contato)
# ----------------------------------------------------------------------------

RELATORIO = f"{DEMANDAS}relatorio/"


def _relatorio(cliente: APIClient, mes: str = "2026-12") -> Any:
    resposta = cliente.get(RELATORIO, {"mes": mes})
    assert resposta.status_code == 200, resposta.data
    return resposta.data


def test_relatorio_conta_por_tipo_no_mes_e_no_anterior(api, municipio, categoria):
    def cria(dia: date, tipo: str, vezes: int = 1) -> None:
        for _ in range(vezes):
            _demanda(municipio, categoria, data_contato=dia, tipo=tipo)

    cria(date(2026, 12, 1), "SATISFACAO", 2)  # primeiro dia do mês
    cria(date(2026, 12, 31), "INSATISFACAO", 3)  # último dia do mês
    cria(date(2026, 12, 15), "PEDIDO_EXTRA")
    cria(date(2026, 12, 15), "DUVIDA")
    cria(date(2026, 11, 30), "INSATISFACAO", 2)
    cria(date(2026, 11, 1), "DUVIDA")
    cria(date(2026, 10, 31), "DUVIDA", 5)  # dois meses antes: fora
    cria(date(2027, 1, 1), "DUVIDA", 5)  # mês seguinte: fora

    corpo = _relatorio(api)

    assert (corpo["mes"], corpo["mes_anterior"]) == ("2026-12", "2026-11")
    assert (corpo["total"], corpo["total_mes_anterior"]) == (7, 3)
    assert corpo["por_tipo"] == {
        "SATISFACAO": {"total": 2, "total_mes_anterior": 0},
        "INSATISFACAO": {"total": 3, "total_mes_anterior": 2},
        "PEDIDO_EXTRA": {"total": 1, "total_mes_anterior": 0},
        "DUVIDA": {"total": 1, "total_mes_anterior": 1},
    }


def test_relatorio_de_janeiro_compara_com_dezembro_do_ano_anterior(api, municipio, categoria):
    _demanda(municipio, categoria, data_contato=date(2025, 12, 31))
    _demanda(municipio, categoria, data_contato=date(2026, 1, 1))

    corpo = _relatorio(api, "2026-01")

    assert (corpo["mes_anterior"], corpo["total"], corpo["total_mes_anterior"]) == ("2025-12", 1, 1)


def test_relatorio_agrupa_pela_data_do_contato_e_nao_pela_situacao(api, municipio, categoria):
    # Concluída no mês, mas o contato foi em novembro: não há data de conclusão, conta em novembro.
    _demanda(municipio, categoria, data_contato=date(2026, 11, 20), situacao="CONCLUIDA")

    assert _relatorio(api)["total"] == 0
    assert _relatorio(api, "2026-11")["total"] == 1


def test_relatorio_por_categoria(api, municipio, categoria):
    formacao = CategoriaDemanda.objects.create(nome="Formação")
    antiga = CategoriaDemanda.objects.create(nome="Antiga", ativa=False)
    CategoriaDemanda.objects.create(nome="Nunca usada")
    dezembro, novembro = date(2026, 12, 10), date(2026, 11, 10)
    for _ in range(2):
        _demanda(municipio, categoria, data_contato=dezembro)
    _demanda(municipio, formacao, data_contato=dezembro)
    _demanda(municipio, None, data_contato=dezembro)
    _demanda(municipio, categoria, data_contato=novembro)
    _demanda(municipio, antiga, data_contato=novembro)
    for _ in range(2):
        _demanda(municipio, formacao, data_contato=novembro)

    assert _relatorio(api)["por_categoria"] == [
        {"categoria_id": categoria.pk, "nome": "Material", "total": 2, "total_mes_anterior": 1},
        {"categoria_id": formacao.pk, "nome": "Formação", "total": 1, "total_mes_anterior": 2},
        {"categoria_id": None, "nome": "Sem categoria", "total": 1, "total_mes_anterior": 0},
        # sem demanda no mês, mas teve no anterior: aparece com 0
        {"categoria_id": antiga.pk, "nome": "Antiga", "total": 0, "total_mes_anterior": 1},
    ]


def test_relatorio_por_colecao_ignora_demanda_sem_colecao(api, municipio, categoria):
    colecao_a = ProjetoGeral.objects.create(nome="COLECAO A")
    colecao_b = ProjetoGeral.objects.create(nome="COLECAO B")
    dezembro = date(2026, 12, 10)
    _demanda(municipio, categoria, data_contato=dezembro, colecao=colecao_a, tipo="SATISFACAO")
    for _ in range(2):
        _demanda(municipio, categoria, data_contato=dezembro, colecao=colecao_a, tipo="INSATISFACAO")
    _demanda(municipio, categoria, data_contato=dezembro, colecao=colecao_b, tipo="INSATISFACAO")
    for _ in range(3):
        _demanda(municipio, categoria, data_contato=dezembro)  # sem coleção
    for _ in range(5):
        _demanda(municipio, categoria, data_contato=date(2026, 11, 10), colecao=colecao_b)  # mês anterior

    assert _relatorio(api)["por_colecao"] == [
        {"colecao_id": colecao_a.pk, "nome": "COLECAO A", "total": 3, "insatisfacoes": 2},
        {"colecao_id": colecao_b.pk, "nome": "COLECAO B", "total": 1, "insatisfacoes": 1},
    ]


def test_relatorio_municipios_top_8_com_desempate_por_nome_e_uf(api, categoria):
    dezembro = date(2026, 12, 10)

    def cria(nome: str, uf: str, vezes: int, insatisfacoes: int = 0) -> None:
        local = MunicipioFactory(nome=nome, uf=uf)
        for i in range(vezes):
            tipo = "INSATISFACAO" if i < insatisfacoes else "DUVIDA"
            _demanda(local, categoria, data_contato=dezembro, tipo=tipo)

    cria("Zeta", "CE", 3, insatisfacoes=1)
    for nome, uf in [("Kappa", "CE"), ("Iota", "CE"), ("Gama", "CE"), ("Alfa", "CE"), ("Alfa", "BA"), ("Beta", "CE")]:
        cria(nome, uf, 2)
    cria("Eta", "CE", 2)
    cria("Delta", "CE", 2)  # 9 municípios com 2 ou mais: o último do desempate (Kappa) fica de fora
    cria("Teta", "CE", 1)
    local_so_do_mes_anterior = MunicipioFactory(nome="Omega", uf="CE")
    _demanda(local_so_do_mes_anterior, categoria, data_contato=date(2026, 11, 10))

    municipios = _relatorio(api)["por_municipio"]

    assert [m["rotulo"] for m in municipios] == [
        "Zeta · CE",
        "Alfa · BA",
        "Alfa · CE",
        "Beta · CE",
        "Delta · CE",
        "Eta · CE",
        "Gama · CE",
        "Iota · CE",
    ]
    assert municipios[0] == {
        "municipio_id": municipios[0]["municipio_id"],
        "rotulo": "Zeta · CE",
        "total": 3,
        "insatisfacoes": 1,
    }
    assert [m["total"] for m in municipios] == [3, 2, 2, 2, 2, 2, 2, 2]


def test_relatorio_por_area_conta_cada_area_da_demanda(api, municipio, categoria):
    dezembro = date(2026, 12, 10)
    _demanda(municipio, categoria, data_contato=dezembro, areas=["LOGISTICA", "GALPAO", "SUPORTE"])
    _demanda(municipio, categoria, data_contato=dezembro, areas=["LOGISTICA", "GALPAO"])
    _demanda(municipio, categoria, data_contato=dezembro, areas=[])
    _demanda(municipio, categoria, data_contato=date(2026, 11, 10), areas=["DAT"])  # mês anterior: não conta

    corpo = _relatorio(api)

    # Cinco áreas contadas para três demandas: a soma passa do total, e o desempate é pelo código da área.
    assert corpo["total"] == 3
    assert corpo["por_area"] == [
        {"area": "GALPAO", "total": 2},
        {"area": "LOGISTICA", "total": 2},
        {"area": "SUPORTE", "total": 1},
    ]


def test_relatorio_do_mes_vazio_vem_zerado(api, municipio, categoria):
    _demanda(municipio, categoria, data_contato=date(2026, 10, 10))  # fora da janela

    assert _relatorio(api) == {
        "mes": "2026-12",
        "mes_anterior": "2026-11",
        "total": 0,
        "total_mes_anterior": 0,
        "por_tipo": {tipo: {"total": 0, "total_mes_anterior": 0} for tipo in Demanda.Tipo.values},
        "por_categoria": [],
        "por_colecao": [],
        "por_municipio": [],
        "por_area": [],
    }


@pytest.mark.parametrize(
    ("valor", "mensagem"),
    [
        (None, "Informe o mês no formato AAAA-MM."),
        ("", "Informe o mês no formato AAAA-MM."),
        ("11/2026", "Use o formato AAAA-MM."),
        ("2026-13", "Use o formato AAAA-MM."),
        ("dezembro", "Use o formato AAAA-MM."),
        ("0001-01", "Informe um mês entre 2000 e 2100."),  # o mês anterior não existiria
        ("9999-12", "Informe um mês entre 2000 e 2100."),  # o mês seguinte não existiria
    ],
)
def test_relatorio_exige_o_mes_no_formato_aaaa_mm(api, valor: str | None, mensagem: str):
    parametros = {} if valor is None else {"mes": valor}

    assert _erros(api.get(RELATORIO, parametros)) == {"mes": [mensagem]}


def test_relatorio_normaliza_o_mes(api):
    assert _relatorio(api, "2026-1")["mes"] == "2026-01"


def test_relatorio_para_quem_so_le_nao_traz_dado_pessoal(api, leitor, municipio, categoria, pessoa):
    colecao = ProjetoGeral.objects.create(nome="COLECAO A")
    _demanda(
        municipio,
        categoria,
        data_contato=date(2026, 12, 10),
        colecao=colecao,
        areas=["SUPORTE"],
        descricao="Descricao marcante da demanda",
        contato_cargo="Cargo marcante",
        contato_nome="Zulmira Exemplo",
        observacao_interna="Sigilo interno",
        registrada_por=pessoa,
    )

    corpo = _relatorio(leitor)

    assert corpo == _relatorio(api)
    texto = json.dumps(corpo, ensure_ascii=False)
    for proibido in ("Descricao marcante", "Cargo marcante", "Zulmira", "Sigilo", "Pessoa", "Exemplo", pessoa.username):
        assert proibido not in texto
    assert set(corpo) == {
        "mes",
        "mes_anterior",
        "total",
        "total_mes_anterior",
        "por_tipo",
        "por_categoria",
        "por_colecao",
        "por_municipio",
        "por_area",
    }
    assert set(corpo["por_municipio"][0]) == {"municipio_id", "rotulo", "total", "insatisfacoes"}


def test_relatorio_nao_faz_consulta_por_linha(leitor, categoria, django_assert_max_num_queries):
    colecao = ProjetoGeral.objects.create(nome="COLECAO A")
    for i in range(12):
        _demanda(
            MunicipioFactory(),
            categoria if i % 2 else CategoriaDemanda.objects.create(nome=f"Outra {i}"),
            data_contato=date(2026, 12 if i % 3 else 11, 10),
            colecao=colecao if i % 2 else None,
            tipo=Demanda.Tipo.values[i % 4],
            areas=["SUPORTE", "DAT"] if i % 2 else [],
        )

    _relatorio(leitor)  # a primeira chamada aquece o que a permissão guarda em cache
    with CaptureQueriesContext(connection) as consultas:
        assert _relatorio(leitor)["total"] == 8
    # A spec promete cinco consultas às demandas, qualquer que seja o mês; o resto é da permissão.
    das_demandas = [c["sql"] for c in consultas.captured_queries if 'FROM "core_demanda"' in c["sql"]]
    assert len(das_demandas) == 5, das_demandas
    with django_assert_max_num_queries(7):
        _relatorio(leitor)


def test_esquema_do_relatorio_tem_os_quatro_tipos():
    from drf_spectacular.generators import SchemaGenerator

    por_tipo = SchemaGenerator().get_schema(request=None, public=True)["components"]["schemas"]["RelatorioPorTipo"]
    assert set(por_tipo["properties"]) == set(Demanda.Tipo.values)
