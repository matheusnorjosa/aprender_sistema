"""
Busca dos lookups sem acento, sem caixa e com a UF junto do nome (defeito de 21/12/2026, issue #2457).

`/api/lookup/municipios/`, `/api/lookup/projetos/` (nome, código e os combos) e `/api/lookup/tipos-evento/` usavam
`icontains` do PostgreSQL, que ignora a caixa mas não o acento, e a extensão `unaccent` não está instalada. Quem digitava
`lourenco`, `sao lourenco` ou `são lourenço - mg` não achava "São Lourenço-MG"; `lourenço` achava. Agora o texto digitado e
o do cadastro passam pela mesma chave (`norm_text`, só letras e números, um espaço entre as palavras): "São Lourenço - MG",
"São Lourenço-MG", "são lourenço/mg" e "SAO LOURENCO MG" dão "sao lourenco mg".

O que NÃO muda e está guardado aqui: o escopo de cada papel, os filtros de compra (`com_compra`, `projeto_id`,
`marcar_sem_compra`), a ordem, o teto (50 municípios com busca, 100 sem; 200 projetos; 50 tipos) e a busca vazia.
O filtro roda ANTES do teto: o acerto que está depois dos 50 primeiros do alfabeto aparece.

Os nomes de município reais são geografia pública; os demais são inventados (o repositório é público). Nos testes de ordem e
de teto os nomes diferem já na primeira letra ou só no número, para valer igual na collation "C" (stack local) e no glibc (CI).
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportUnusedFunction=false

from __future__ import annotations

import unicodedata
from typing import Any

from django.db import connection
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

import pytest

from apps.core.tests.factories import (
    GerenciaFactory,
    MunicipioFactory,
    ProjetoFactory,
    TipoEventoFactory,
    UsuarioFactory,
    com_papel,
    liberar_par,
)

pytestmark = pytest.mark.django_db


def _get(user, rota: str, **params: Any) -> list[dict[str, Any]]:
    client = APIClient()
    client.force_authenticate(user)
    resp = client.get(f"/api/lookup/{rota}/", params)
    assert resp.status_code == 200, resp.content
    return resp.json()


def _labels(user, rota: str, **params: Any) -> list[str]:
    return [i["label"] for i in _get(user, rota, **params)]


def _consultas(user, rota: str, **params: Any) -> int:
    _get(user, rota, **params)  # a 1ª chamada aquece o cache de permissões e tem uma consulta a mais
    with CaptureQueriesContext(connection) as ctx:
        _get(user, rota, **params)
    return len(ctx)


@pytest.fixture
def gerencia():
    return GerenciaFactory()


@pytest.fixture
def coord(gerencia):
    """Quem busca: coordenador da gerência (não isento da regra da compra)."""
    return com_papel(UsuarioFactory(first_name="Coord", last_name="Fixa"), "COORDENADOR", gerencia).usuario


# =============================================================================
# Municípios: acento, caixa e UF junto do nome
# =============================================================================

SLM = "São Lourenço-MG"
SLM_PE = "São Lourenço da Mata-PE"
LOUREIRO = "São Loureiro-MG"
SO_CE = "Lourenço Alvo-CE"  # não é o município da busca: só entra quando o termo é só "lourenço"


@pytest.fixture
def lourencos():
    MunicipioFactory(nome="São Lourenço", uf="MG")
    MunicipioFactory(nome="São Lourenço da Mata", uf="PE")
    MunicipioFactory(nome="São Loureiro", uf="MG")  # parecido, não casa "lourenco"
    MunicipioFactory(nome="Lourenço Alvo", uf="CE")
    MunicipioFactory(nome="Fortaleza", uf="CE")


# Todos os que têm "lourenco" no nome, de qualquer jeito de digitar.
TODOS_LOURENCO = sorted([SLM, SLM_PE, SO_CE])


@pytest.mark.parametrize(
    "q",
    [
        "lourenco",
        "Lourenço",
        "LOURENÇO",
        "LOURENCO",
        "  lourenço  ",
        "ourenc",
    ],
)
def test_municipio_acha_sem_acento_e_sem_caixa(coord, lourencos, q):
    assert sorted(_labels(coord, "municipios", q=q)) == TODOS_LOURENCO


@pytest.mark.parametrize(
    "q",
    [
        "sao lourenco",
        "São Lourenço",
        "SAO LOURENCO",
        "são   lourenço",
    ],
)
def test_municipio_acha_o_nome_com_mais_de_uma_palavra_sem_acento(coord, lourencos, q):
    assert sorted(_labels(coord, "municipios", q=q)) == sorted([SLM, SLM_PE])


@pytest.mark.parametrize(
    "q",
    [
        "são lourenço - mg",
        "São Lourenço-MG",
        "São Lourenço MG",
        "sao lourenco - mg",
        "sao lourenco-mg",
        "SAO LOURENCO MG",
        "são lourenço/mg",
        "são lourenço – mg",  # travessão, de quem cola a lista
        "são lourenço  -  mg",
        "lourenco mg",
        "lourenço-mg",
    ],
)
def test_municipio_aceita_a_uf_junto_do_nome(coord, lourencos, q):
    # Só o de MG: o "São Lourenço da Mata" é de PE e o "Lourenço Alvo", de CE.
    assert _labels(coord, "municipios", q=q) == [SLM]


def test_municipio_uf_certa_e_nome_errado_nao_casa(coord, lourencos):
    assert _labels(coord, "municipios", q="lourenco - sp") == []
    assert _labels(coord, "municipios", q="lourenzo - mg") == []


def test_municipio_parecido_nao_casa_errado(coord, lourencos):
    assert _labels(coord, "municipios", q="loureiro") == [LOUREIRO]
    assert LOUREIRO not in _labels(coord, "municipios", q="lourenco")


def test_municipio_so_a_uf_continua_listando_a_uf(coord, lourencos):
    assert sorted(_labels(coord, "municipios", q="mg")) == sorted([SLM, LOUREIRO])
    assert sorted(_labels(coord, "municipios", q="PE")) == [SLM_PE]


def test_municipio_com_hifen_no_nome_acha_com_hifen_ou_com_espaco(coord):
    MunicipioFactory(nome="Mogi-Guaçu", uf="SP")
    MunicipioFactory(nome="Mogi das Cruzes", uf="SP")

    assert _labels(coord, "municipios", q="mogi-guacu") == ["Mogi-Guaçu-SP"]
    assert _labels(coord, "municipios", q="mogi guacu") == ["Mogi-Guaçu-SP"]
    assert _labels(coord, "municipios", q="mogi guaçu - sp") == ["Mogi-Guaçu-SP"]


TRACOS_UNICODE = [
    pytest.param("\u2010", id="hifen-U+2010"),
    pytest.param("\u2011", id="hifen-nao-separavel-U+2011"),
    pytest.param("\u2013", id="meia-risca"),
    pytest.param("\u2014", id="travessao"),
    pytest.param("\u2212", id="sinal-de-menos"),
]


@pytest.mark.parametrize("traco", TRACOS_UNICODE)
def test_municipio_traco_unicode_sem_espaco_separa_nome_e_uf(coord, lourencos, traco):
    # "São Lourenço–MG", colado de um texto: o traço que não é ASCII separa como o hífen, não junta as palavras.
    assert _labels(coord, "municipios", q=f"são lourenço{traco}mg") == [SLM]
    assert _labels(coord, "municipios", q=f"SAO LOURENCO {traco} MG") == [SLM]


@pytest.mark.parametrize("traco", TRACOS_UNICODE)
def test_municipio_traco_unicode_no_nome_acha_o_nome_com_hifen(coord, traco):
    MunicipioFactory(nome="Mogi-Guaçu", uf="SP")
    MunicipioFactory(nome="Mogi das Cruzes", uf="SP")

    assert _labels(coord, "municipios", q=f"mogi{traco}guaçu") == ["Mogi-Guaçu-SP"]
    assert _labels(coord, "municipios", q=f"mogi{traco}guacu{traco}sp") == ["Mogi-Guaçu-SP"]


def test_municipio_apostrofo_tipografico_e_reto_valem_igual(coord):
    MunicipioFactory(nome="Pau d'Arco", uf="PA")  # apóstrofo reto no cadastro
    MunicipioFactory(nome="Santa Bárbara d\u2019Oeste", uf="SP")  # apóstrofo tipográfico no cadastro
    MunicipioFactory(nome="Pau Brasil", uf="BA")

    for q in ["d'arco", "d\u2019arco", "pau d arco", "PAU D\u2019ARCO - PA"]:
        assert _labels(coord, "municipios", q=q) == ["Pau d'Arco-PA"], q
    for q in ["d'oeste", "d\u2019oeste", "barbara d oeste", "bárbara d\u2019oeste-sp"]:
        assert _labels(coord, "municipios", q=q) == ["Santa Bárbara d\u2019Oeste-SP"], q


def test_municipio_acento_decomposto_vale_igual_ao_composto(coord, lourencos):
    # NFD: "a" + til combinante, "c" + cedilha combinante (como alguns teclados e planilhas entregam).
    decomposto = unicodedata.normalize("NFD", "são lourenço - mg")
    assert decomposto != "são lourenço - mg"

    assert _labels(coord, "municipios", q=decomposto) == [SLM]
    # E o cadastro decomposto também casa com o texto composto.
    MunicipioFactory(nome=unicodedata.normalize("NFD", "Ágata Decomposta"), uf="CE")
    assert _labels(coord, "municipios", q="agata decomposta") == [
        f"{unicodedata.normalize('NFD', 'Ágata Decomposta')}-CE"
    ]


@pytest.mark.parametrize("q", ["-", " - ", "/", "–"])
def test_municipio_termo_so_de_pontuacao_nao_casa_ninguem(coord, lourencos, q):
    assert _labels(coord, "municipios", q=q) == []


def test_municipio_inativo_e_hub_continuam_de_fora(coord):
    MunicipioFactory(nome="Ágata Velha", uf="CE", ativo=False)
    MunicipioFactory(nome="Ágata Hub", uf="")
    MunicipioFactory(nome="Ágata Nova", uf="CE")

    assert _labels(coord, "municipios", q="agata") == ["Ágata Nova-CE"]
    # `include_hubs=true` (fluxo de deslocamento) devolve o hub sem o traço sobrando.
    assert sorted(_labels(coord, "municipios", q="agata", include_hubs="true")) == ["Ágata Hub", "Ágata Nova-CE"]


def test_municipio_ordem_e_por_nome_com_a_busca(coord):
    # A ordem do banco continua: por nome. Criados fora de ordem; difere já na primeira letra.
    for nome in ["Zeta Ábaco", "Beta Ábaco", "Gama Ábaco"]:
        MunicipioFactory(nome=nome, uf="CE")

    assert _labels(coord, "municipios", q="abaco") == ["Beta Ábaco-CE", "Gama Ábaco-CE", "Zeta Ábaco-CE"]


def test_municipio_o_acerto_depois_dos_50_primeiros_do_alfabeto_aparece(coord):
    # 60 municípios antes do alvo no alfabeto, nenhum casa. Se o corte de 50 viesse antes do filtro, o alvo sumiria.
    for i in range(1, 61):
        MunicipioFactory(nome=f"Aaa {i:03d}", uf="CE")
    MunicipioFactory(nome="Zeta Ácido", uf="CE")

    assert _labels(coord, "municipios", q="acido") == ["Zeta Ácido-CE"]


def test_municipio_o_teto_com_busca_continua_50_e_vale_depois_da_ordem(coord):
    for i in range(1, 56):
        MunicipioFactory(nome=f"Ábaco {i:02d}", uf="CE")

    assert _labels(coord, "municipios", q="abaco") == [f"Ábaco {i:02d}-CE" for i in range(1, 51)]


def test_municipio_busca_vazia_continua_igual_com_teto_de_100(coord):
    for i in range(1, 106):
        MunicipioFactory(nome=f"Ábaco {i:03d}", uf="CE")

    esperado = [f"Ábaco {i:03d}-CE" for i in range(1, 101)]
    assert _labels(coord, "municipios") == esperado
    assert _labels(coord, "municipios", q="") == esperado
    assert _labels(coord, "municipios", q="   ") == esperado


def test_municipio_a_busca_custa_uma_consulta_a_mais_so(coord, lourencos):
    # Sem busca: a consulta da lista. Com busca: a que escolhe os acertos e a que traz os escolhidos.
    sem_busca = _consultas(coord, "municipios")
    assert _consultas(coord, "municipios", q="lourenco") == sem_busca + 1
    assert _consultas(coord, "municipios", q="zzz") <= sem_busca + 1  # sem acerto, a 2ª nem chega ao banco


# --- os filtros de compra continuam valendo com a busca sem acento ---------------------------------------------------


@pytest.fixture
def compras(gerencia):
    """Três municípios com "lourenco": com compra do projeto P, com compra de outro projeto Q e sem compra."""
    p = ProjetoFactory(nome="Projeto Lourenço P", gerencia=gerencia)
    q = ProjetoFactory(nome="Projeto Lourenço Q", gerencia=gerencia)
    m_p = MunicipioFactory(nome="São Lourenço", uf="MG")
    m_q = MunicipioFactory(nome="Lourenço Velho", uf="CE")
    m_sem = MunicipioFactory(nome="Zé Lourenço", uf="CE")
    liberar_par(m_p, p)
    liberar_par(m_q, q)
    return {"p": p, "q": q, "m_p": m_p, "m_q": m_q, "m_sem": m_sem}


def _ids(user, **params: Any) -> list[int]:
    return [i["id"] for i in _get(user, "municipios", **params)]


def test_municipio_com_compra_e_busca_sem_acento(coord, compras):
    assert sorted(_ids(coord, q="lourenco", com_compra="true")) == sorted([compras["m_p"].id, compras["m_q"].id])


def test_municipio_projeto_id_e_busca_sem_acento(coord, compras):
    assert _ids(coord, q="sao lourenco - mg", projeto_id=compras["p"].id) == [compras["m_p"].id]
    assert _ids(coord, q="lourenco", projeto_id=compras["p"].id) == [compras["m_p"].id]
    assert _ids(coord, q="lourenco", projeto_id=compras["q"].id) == [compras["m_q"].id]
    assert _ids(coord, q="lourenco", projeto_id=999_999) == []  # projeto que não existe: lista vazia


def test_municipio_marcar_sem_compra_com_busca_sem_acento_mantem_a_marca_e_a_ordem(coord, compras):
    itens = _get(coord, "municipios", q="lourenco", projeto_id=compras["p"].id, marcar_sem_compra="true")

    # Com compra primeiro; entre os sem compra, por nome.
    assert [(i["id"], i["sem_compra"]) for i in itens] == [
        (compras["m_p"].id, False),
        (compras["m_q"].id, True),
        (compras["m_sem"].id, True),
    ]
    assert all(i["projeto_em_espera"] is False for i in itens)


def test_municipio_marcar_sem_compra_o_acerto_sem_compra_depois_do_corte_aparece(coord, gerencia):
    p = ProjetoFactory(nome="Projeto Teto", gerencia=gerencia)
    for i in range(1, 61):  # 60 com compra, não casam: ocupam os 50 primeiros da lista com compra primeiro
        liberar_par(MunicipioFactory(nome=f"Aaa {i:03d}", uf="CE"), p)
    alvo = MunicipioFactory(nome="Zeta Ácido", uf="CE")

    itens = _get(coord, "municipios", q="acido", projeto_id=p.id, marcar_sem_compra="true")

    assert [(i["id"], i["sem_compra"]) for i in itens] == [(alvo.id, True)]


def test_municipio_isento_da_regra_ve_todos_com_a_busca_sem_acento(compras):
    isento = UsuarioFactory(superuser=True)

    todos = {compras["m_p"].id, compras["m_q"].id, compras["m_sem"].id}
    assert set(_ids(isento, q="lourenco", com_compra="true")) == todos
    assert set(_ids(isento, q="lourenco", projeto_id=compras["p"].id)) == todos
    itens = _get(isento, "municipios", q="lourenco", projeto_id=compras["p"].id, marcar_sem_compra="true")
    assert {i["id"] for i in itens} == todos
    assert all(i["sem_compra"] is False for i in itens)  # o isento cria sem aprovação


def test_municipio_id_reconfere_o_par_mesmo_com_busca(coord, compras):
    # `municipio_id` troca a lista pelo município gravado; a busca continua valendo sobre ele.
    achou = _ids(coord, q="sao lourenco", municipio_id=compras["m_p"].id)
    assert achou == [compras["m_p"].id]
    assert _ids(coord, q="zzz", municipio_id=compras["m_p"].id) == []


# =============================================================================
# Projetos: nome, código e combos
# =============================================================================


@pytest.fixture
def projetos(gerencia):
    return {
        "lp": ProjetoFactory(nome="Língua Portuguesa Alfa", codigo="LP_ALFA", gerencia=gerencia),
        "sem_acento": ProjetoFactory(nome="Lingua Sem Acento Gama", codigo="LSA_GAMA", gerencia=gerencia),
        "mat": ProjetoFactory(nome="Matemática Beta", codigo="MAT_BETA_2027", gerencia=gerencia),
    }


@pytest.mark.parametrize(
    ("q", "esperados"),
    [
        ("lingua", ["Língua Portuguesa Alfa", "Lingua Sem Acento Gama"]),
        ("LÍNGUA", ["Língua Portuguesa Alfa", "Lingua Sem Acento Gama"]),
        ("língua", ["Língua Portuguesa Alfa", "Lingua Sem Acento Gama"]),
        ("lingua portuguesa", ["Língua Portuguesa Alfa"]),
        ("LÍNGUA   PORTUGUESA", ["Língua Portuguesa Alfa"]),
        ("lingua - portuguesa", ["Língua Portuguesa Alfa"]),
        ("matematica", ["Matemática Beta"]),
        ("MATEMÁTICA BETA", ["Matemática Beta"]),
        ("matematica gama", []),  # parecido, não casa
        ("lingua beta", []),
    ],
)
def test_projeto_acha_sem_acento_e_sem_caixa(coord, projetos, q, esperados):
    assert sorted(_labels(coord, "projetos", q=q)) == sorted(esperados)


@pytest.mark.parametrize("q", ["mat_beta", "MAT_BETA_2027", "mat beta", "mat-beta"])
def test_projeto_acha_pelo_codigo(coord, projetos, q):
    # O código "MAT_BETA_2027" não está no nome ("Matemática Beta"): só ele casa.
    assert _labels(coord, "projetos", q=q) == ["Matemática Beta"]


@pytest.mark.parametrize("traco", TRACOS_UNICODE)
def test_projeto_traco_unicode_sem_espaco_separa_as_palavras(coord, projetos, traco):
    assert _labels(coord, "projetos", q=f"língua{traco}portuguesa") == ["Língua Portuguesa Alfa"]


def test_projeto_apostrofo_tipografico_e_reto_valem_igual(coord, gerencia):
    ProjetoFactory(nome="Vozes d'Alma", codigo="VOZES", gerencia=gerencia)

    assert _labels(coord, "projetos", q="d\u2019alma") == ["Vozes d'Alma"]
    assert _labels(coord, "projetos", q="d'alma") == ["Vozes d'Alma"]


def test_projeto_termo_so_de_pontuacao_nao_casa_ninguem(coord, projetos):
    assert _labels(coord, "projetos", q=" - ") == []


def test_projeto_sem_codigo_nao_casa_por_codigo_vazio(coord, gerencia):
    ProjetoFactory(nome="Sem Código Delta", codigo="", gerencia=gerencia)

    assert _labels(coord, "projetos", q="alfa") == []
    assert _labels(coord, "projetos", q="codigo delta") == ["Sem Código Delta"]


@pytest.mark.parametrize(
    ("papel", "ve_a_gerencia"),
    [
        pytest.param("COORDENADOR", True, id="coordenador"),
        pytest.param("APOIO", True, id="apoio"),
        pytest.param("GERENTE", True, id="gerente"),
        pytest.param("FORMADOR", False, id="formador"),
        pytest.param(None, False, id="sem-papel"),
    ],
)
def test_projeto_o_escopo_por_papel_nao_muda_com_a_busca_sem_acento(gerencia, projetos, papel, ve_a_gerencia):
    # Quem só tem papel G/C/A numa gerência vê os projetos DELA; formador e quem não tem papel não veem nenhum, com ou sem
    # acento na busca. Os projetos de outra gerência e os sem gerência nunca entram.
    outra = GerenciaFactory()
    ProjetoFactory(nome="Língua de Outra Gerência", gerencia=outra)
    ProjetoFactory(nome="Língua Sem Gerência", gerencia=None)
    pessoa = UsuarioFactory(first_name="Pessoa", last_name="Escopo")
    if papel is not None:
        com_papel(pessoa, papel, gerencia)

    esperado = ["Lingua Sem Acento Gama", "Língua Portuguesa Alfa"] if ve_a_gerencia else []
    for q in ["lingua", "Língua", "LINGUA"]:
        assert sorted(_labels(pessoa, "projetos", q=q)) == esperado, q


def test_projeto_o_escopo_por_gerencia_nao_muda_com_a_busca_sem_acento(coord, projetos):
    outra = GerenciaFactory()
    ProjetoFactory(nome="Língua de Outra Gerência", gerencia=outra)
    ProjetoFactory(nome="Língua Sem Gerência", gerencia=None)

    assert sorted(_labels(coord, "projetos", q="lingua")) == ["Lingua Sem Acento Gama", "Língua Portuguesa Alfa"]

    super_ = UsuarioFactory(superuser=True)
    achados = _labels(super_, "projetos", q="lingua")
    assert "Língua de Outra Gerência" in achados
    assert "Língua Portuguesa Alfa" in achados


def test_projeto_inativo_e_serie_continuam_de_fora(coord, gerencia):
    ProjetoFactory(nome="Língua Inativa", gerencia=gerencia, ativo=False)
    ProjetoFactory(nome="Língua Série 3", gerencia=gerencia, eh_serie=True)
    ProjetoFactory(nome="Língua Normal", gerencia=gerencia)

    assert _labels(coord, "projetos", q="lingua") == ["Língua Normal"]
    assert sorted(_labels(coord, "projetos", q="lingua", include_kits="true")) == ["Língua Normal", "Língua Série 3"]


def test_projeto_com_compra_e_municipio_id_com_a_busca_sem_acento(coord, projetos):
    municipio = MunicipioFactory(nome="Cidade Teste", uf="CE")
    liberar_par(municipio, projetos["lp"])

    assert _labels(coord, "projetos", q="lingua", municipio_id=municipio.id) == ["Língua Portuguesa Alfa"]
    assert _labels(coord, "projetos", q="lingua", com_compra="true") == ["Língua Portuguesa Alfa"]
    # Sem os filtros de compra, o outro projeto também aparece.
    assert len(_labels(coord, "projetos", q="lingua")) == 2


def test_projeto_mesmo_grupo_de_com_a_busca_sem_acento(coord, gerencia):
    # O 2º campo do evento: só o parceiro do combo do projeto, e a busca se aplica a ele.
    uni = ProjetoFactory(nome="Uni Duni Tê", gerencia=gerencia, fluxo="SUPER")
    ProjetoFactory(nome="Cataventos", gerencia=gerencia, fluxo="SUPER")

    assert _labels(coord, "projetos", q="catav", mesmo_grupo_de=uni.id) == ["Cataventos"]
    assert _labels(coord, "projetos", q="zzz", mesmo_grupo_de=uni.id) == []


def test_projeto_o_teto_de_200_vale_depois_do_filtro_e_da_ordem(coord, gerencia):
    for i in range(1, 206):
        ProjetoFactory(nome=f"Quimérica {i:03d}", gerencia=gerencia)
    ProjetoFactory(nome="Outro Nome", gerencia=gerencia)

    assert _labels(coord, "projetos", q="quimerica") == [f"Quimérica {i:03d}" for i in range(1, 201)]


def test_projeto_a_busca_nao_custa_consulta_a_mais(coord, projetos):
    sem_busca = _consultas(coord, "projetos")
    assert _consultas(coord, "projetos", q="lingua") == sem_busca
    assert _consultas(coord, "projetos", q="lingua", para_criacao="true") == _consultas(
        coord, "projetos", para_criacao="true"
    )


def test_projeto_busca_vazia_continua_igual(coord, projetos):
    esperado = ["Língua Portuguesa Alfa", "Lingua Sem Acento Gama", "Matemática Beta"]
    assert _labels(coord, "projetos") == esperado
    assert _labels(coord, "projetos", q="") == esperado
    assert _labels(coord, "projetos", q="  ") == esperado


# --- combos da Nova Solicitação (`para_criacao=true`) -----------------------------------------------------------------


@pytest.fixture
def combos(coord, gerencia):
    for nome in ["Uni Duni Tê", "Cataventos", "Projeto Miudezas e Descobertas", "Zeta Sozinho"]:
        ProjetoFactory(nome=nome, gerencia=gerencia, fluxo="SUPER")


def test_combo_acha_sem_acento_e_sem_caixa(coord, combos):
    itens = _get(coord, "projetos", para_criacao="true", q="uni duni te")

    assert [(i["kind"], i["label"]) for i in itens] == [
        ("combo", "Uni Duni Tê + Cataventos"),
        ("combo", "Uni Duni Tê + Projeto Miudezas e Descobertas"),
        ("projeto", "Uni Duni Tê"),
    ]


def test_combo_acha_pelo_rotulo_inteiro_com_o_mais(coord, combos):
    itens = _get(coord, "projetos", para_criacao="true", q="UNI DUNI TE + cataventos")

    assert [(i["kind"], i["label"]) for i in itens] == [("combo", "Uni Duni Tê + Cataventos")]


def test_combo_nome_que_nao_casa_nao_traz_combo(coord, combos):
    assert _get(coord, "projetos", para_criacao="true", q="zzz") == []
    assert _labels(coord, "projetos", para_criacao="true", q="zeta") == ["Zeta Sozinho"]


# =============================================================================
# Tipos de evento
# =============================================================================


def test_tipo_evento_acha_sem_acento_e_sem_caixa(coord):
    for nome in ["Reunião de Formação", "Formação", "Acompanhamento"]:
        TipoEventoFactory(nome=nome)

    assert _labels(coord, "tipos-evento", q="formacao") == ["Formação", "Reunião de Formação"]
    assert _labels(coord, "tipos-evento", q="FORMAÇÃO") == ["Formação", "Reunião de Formação"]
    assert _labels(coord, "tipos-evento", q="reuniao de") == ["Reunião de Formação"]
    assert _labels(coord, "tipos-evento", q="zzz") == []
    assert _labels(coord, "tipos-evento") == ["Acompanhamento", "Formação", "Reunião de Formação"]


def test_tipo_evento_o_teto_de_50_vale_depois_do_filtro(coord):
    for i in range(1, 56):
        TipoEventoFactory(nome=f"Oficina Única {i:02d}")

    assert _labels(coord, "tipos-evento", q="unica") == [f"Oficina Única {i:02d}" for i in range(1, 51)]


def test_tipo_evento_o_acerto_depois_dos_50_primeiros_do_alfabeto_aparece(coord):
    # 60 tipos antes do alvo no alfabeto, nenhum casa. Se o corte de 50 viesse antes do filtro, o alvo sumiria.
    for i in range(1, 61):
        TipoEventoFactory(nome=f"Aaa {i:03d}")
    TipoEventoFactory(nome="Zeta Única")

    assert _labels(coord, "tipos-evento", q="unica") == ["Zeta Única"]
