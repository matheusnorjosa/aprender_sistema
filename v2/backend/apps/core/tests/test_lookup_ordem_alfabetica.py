"""
Listas de escolha da Nova Solicitação e da Edição em ordem alfabética (defeito de 21/12/2026).

`/api/lookup/usuarios/` (Formadores e Coordenador(es)) e `/api/lookup/projetos/` (Projeto) abriam fora de ordem:
os usuários vinham do id mais novo para o mais antigo, e com no máximo 20 pessoas sem busca; os combos de projeto
vinham na ordem de `COMBOS_DE_PROJETOS` e o banco ordenava os projetos pela collation do Postgres, que ignora o
espaço ("ACerta" antes de "A Cor da Gente").

A regra: ordem de dicionário, palavra por palavra, sem caixa nem acento (`norm_text`), desempate pelo id. Os combos
continuam no começo, ordenados entre si pelo rótulo. O teto de usuários sem busca é 200 (o mesmo dos projetos); com
busca, 50. A ordem vale ANTES do corte: com mais pessoas que o teto, entram as primeiras do alfabeto.

Os nomes são inventados (o repositório é público).
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportUnusedFunction=false

from __future__ import annotations

from typing import Any

from rest_framework.test import APIClient

import pytest

from apps.core.services.solicitacao_projetos import COMBOS_DE_PROJETOS
from apps.core.tests.factories import GerenciaFactory, ProjetoFactory, UsuarioFactory

pytestmark = pytest.mark.django_db

SOBRENOME = "Quimera"


def _get(user, rota: str, **params: str) -> list[dict[str, Any]]:
    client = APIClient()
    client.force_authenticate(user)
    resp = client.get(f"/api/lookup/{rota}/", params)
    assert resp.status_code == 200, resp.content
    return resp.json()


@pytest.fixture
def gerencia():
    return GerenciaFactory()


@pytest.fixture
def coord(gerencia):
    """Quem busca: coordenador da gerência. Com `role=Formador` ele mesmo não entra na lista."""
    return UsuarioFactory(first_name="Coord", last_name="Fixa", groups=["Coordenador"], groups__gerencia=gerencia)


def _formador(gerencia, nome: str):
    return UsuarioFactory(first_name=nome, last_name=SOBRENOME, groups=["Formador"], groups__gerencia=gerencia)


# =============================================================================
# Usuários (Formadores, Coordenador(es))
# =============================================================================

# Criados fora da ordem alfabética e da ordem inversa dela: nem o id crescente nem o decrescente (o que o código
# antigo devolvia) coincidem com a ordem certa.
NOMES_FORA_DE_ORDEM = ["Fernanda", "Isabel Hélia", "Eduardo", "ana", "Isabel Cora", "Érica"]
NOMES_EM_ORDEM = ["ana", "Eduardo", "Érica", "Fernanda", "Isabel Cora", "Isabel Hélia"]


def test_usuarios_sem_busca_em_ordem_alfabetica_sem_caixa_nem_acento(coord, gerencia):
    for nome in NOMES_FORA_DE_ORDEM:
        _formador(gerencia, nome)

    itens = _get(coord, "usuarios", role="Formador")

    # "Érica" entre "Eduardo" e "Fernanda"; "ana" (minúscula) primeiro; "Isabel Cora" antes de "Isabel Hélia".
    assert [i["label"] for i in itens] == [f"{n} {SOBRENOME}" for n in NOMES_EM_ORDEM]


def test_usuarios_com_busca_tambem_em_ordem_alfabetica(coord, gerencia):
    for nome in NOMES_FORA_DE_ORDEM:
        _formador(gerencia, nome)

    itens = _get(coord, "usuarios", role="Formador", q=SOBRENOME)

    assert [i["label"] for i in itens] == [f"{n} {SOBRENOME}" for n in NOMES_EM_ORDEM]


@pytest.mark.parametrize(
    ("params", "total", "esperado"),
    [
        pytest.param({}, 25, 25, id="sem-busca-acima-de-20-nao-corta"),
        pytest.param({}, 201, 200, id="sem-busca-teto-200"),
        pytest.param({"q": SOBRENOME}, 60, 50, id="com-busca-teto-50"),
    ],
)
def test_usuarios_o_teto_e_depois_da_ordem(coord, gerencia, params, total, esperado):
    # O de menor id é o 1º do alfabeto: cortar por id antes de ordenar deixaria "Aaa" de fora.
    _formador(gerencia, "Aaa")
    for i in range(1, total):
        _formador(gerencia, f"Zzz{i:03d}")

    itens = _get(coord, "usuarios", role="Formador", **params)

    labels = [i["label"] for i in itens]
    assert len(labels) == esperado
    assert labels[0] == f"Aaa {SOBRENOME}"
    assert labels == sorted(labels)


def test_usuarios_mesmo_nome_desempata_pelo_id(coord, gerencia):
    iguais = [_formador(gerencia, "Maria") for _ in range(3)]
    _formador(gerencia, "Ana")

    itens = _get(coord, "usuarios", role="Formador")

    assert [i["id"] for i in itens[1:]] == sorted(u.id for u in iguais)


# =============================================================================
# Projetos (e combos)
# =============================================================================

NOMES_DE_PROJETO = ["Projeto Zeta", "ACerta", "érico Alfa", "alfa Beta", "A Cor da Gente", "Beta Gama"]
# Palavra por palavra ("A Cor da Gente" antes de "ACerta": o espaço vem antes de qualquer letra), sem caixa nem
# acento ("érico" depois de "alfa" e antes de "Projeto").
PROJETOS_EM_ORDEM = ["A Cor da Gente", "ACerta", "alfa Beta", "Beta Gama", "érico Alfa", "Projeto Zeta"]


def test_projetos_em_ordem_de_dicionario(coord, gerencia):
    for nome in NOMES_DE_PROJETO:
        ProjetoFactory(nome=nome, gerencia=gerencia)

    itens = _get(coord, "projetos")

    assert [i["label"] for i in itens] == PROJETOS_EM_ORDEM


def test_projetos_com_busca_tambem_em_ordem(coord, gerencia):
    for nome in NOMES_DE_PROJETO:
        ProjetoFactory(nome=nome, gerencia=gerencia)

    itens = _get(coord, "projetos", q="a")

    assert [i["label"] for i in itens] == PROJETOS_EM_ORDEM


def test_projetos_de_mesmo_nome_desempatam_pelo_id(gerencia):
    # Nomes iguais sem caixa (dois cadastros): o de menor id vem primeiro, e não o "PROJETO" maiúsculo do banco.
    primeiro = ProjetoFactory(nome="Projeto Gama", gerencia=gerencia)
    segundo = ProjetoFactory(nome="PROJETO GAMA", gerencia=gerencia)
    ProjetoFactory(nome="Alfa", gerencia=gerencia)
    super_ = UsuarioFactory(superuser=True)

    itens = _get(super_, "projetos")

    assert [i["id"] for i in itens][1:] == [primeiro.id, segundo.id]


def test_combos_continuam_no_comeco_e_em_ordem_entre_si(coord, gerencia):
    # `COMBOS_DE_PROJETOS` não está em ordem alfabética: os combos têm de sair ordenados pelo rótulo mesmo assim.
    nomes = {nome for par in COMBOS_DE_PROJETOS for nome in par}
    for nome in sorted(nomes) + ["ACerta", "Zeta Sozinho"]:
        ProjetoFactory(nome=nome, gerencia=gerencia, fluxo="SUPER")

    itens = _get(coord, "projetos", para_criacao="true")

    tipos = [i["kind"] for i in itens]
    n_combos = tipos.count("combo")
    assert n_combos == len(COMBOS_DE_PROJETOS)
    assert tipos == ["combo"] * n_combos + ["projeto"] * (len(tipos) - n_combos)
    rotulos = [i["label"] for i in itens if i["kind"] == "combo"]
    assert rotulos == [
        "Novo Lendo + PROJETO AMMA",
        "Uni Duni Tê + Cataventos",
        "Uni Duni Tê + Projeto Miudezas e Descobertas",
    ]
    nomes_dos_projetos = [i["label"] for i in itens if i["kind"] == "projeto"]
    assert nomes_dos_projetos == [
        "ACerta",
        "Cataventos",
        "Novo Lendo",
        "PROJETO AMMA",
        "Projeto Miudezas e Descobertas",
        "Uni Duni Tê",
        "Zeta Sozinho",
    ]
