"""
Listas de escolha da Nova Solicitação e da Edição em ordem alfabética (defeito de 21/12/2026).

`/api/lookup/usuarios/` (Formadores e Coordenador(es)) e `/api/lookup/projetos/` (Projeto) abriam fora de ordem:
os usuários vinham do id mais novo para o mais antigo, e com no máximo 20 pessoas sem busca; os combos de projeto
vinham na ordem de `COMBOS_DE_PROJETOS` e o banco ordenava os projetos pela collation do Postgres, que ignora o
espaço ("ACerta" antes de "A Cor da Gente").

A regra: ordem de dicionário, palavra por palavra, sem caixa nem acento (`norm_text`), desempate pelo id. Os combos
continuam no começo, ordenados entre si pelo rótulo. O teto de usuários sem busca é 300 e o de projetos, 200; com
busca, 50 usuários. A ordem vale ANTES do corte: com mais itens que o teto, entram os primeiros do alfabeto.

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


# `antes` pessoas "Bbb###", 1 "Zzz" e `depois` pessoas "Ccc###", criadas nessa ordem: o último do alfabeto ("Zzz") fica com
# o id no MEIO. Cortar por id ANTES de ordenar, crescente ou decrescente, muda quem entra; só ordenar antes do corte
# devolve as primeiras do alfabeto e deixa o "Zzz" de fora quando passa do teto.
@pytest.mark.parametrize(
    ("params", "antes", "depois", "teto"),
    [
        pytest.param({}, 12, 12, 300, id="sem-busca-25-passa-do-teto-antigo-de-20"),
        pytest.param({}, 150, 149, 300, id="sem-busca-300-cabe-tudo"),
        pytest.param({}, 150, 150, 300, id="sem-busca-301-corta-o-ultimo-do-alfabeto"),
        pytest.param({"q": SOBRENOME}, 25, 24, 50, id="com-busca-50-cabe-tudo"),
        pytest.param({"q": SOBRENOME}, 25, 25, 50, id="com-busca-51-corta-o-ultimo-do-alfabeto"),
    ],
)
def test_usuarios_o_teto_e_depois_da_ordem(coord, gerencia, params, antes, depois, teto):
    bbb = [f"Bbb{i:03d}" for i in range(1, antes + 1)]
    ccc = [f"Ccc{i:03d}" for i in range(1, depois + 1)]
    for nome in [*bbb, "Zzz", *ccc]:
        _formador(gerencia, nome)

    itens = _get(coord, "usuarios", role="Formador", **params)

    assert [i["label"] for i in itens] == [f"{nome} {SOBRENOME}" for nome in [*bbb, *ccc, "Zzz"][:teto]]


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


# 205 projetos, todos com "Quimera" no fim (a busca acha todos). Em ordem de dicionário saem os 200 primeiros:
# "aaa", depois "Mm Zzz" (o espaço vem antes de qualquer letra), depois "Mmm###", e os 5 últimos "Mmm" ficam de fora.
# O banco ordena de outro jeito, e conforme a collation: no "C" a minúscula "aaa" vai para o fim; no glibc o espaço é
# ignorado e "Mm Zzz" vai para o fim. Cortar em 200 no banco antes de ordenar deixa de fora um desses dois grupos.
PROJETOS_MINUSCULOS = [f"aaa {i} {SOBRENOME}" for i in range(1, 6)]
PROJETOS_COM_ESPACO = [f"Mm Zzz {i} {SOBRENOME}" for i in range(1, 6)]
PROJETOS_COMUNS = [f"Mmm{i:03d} {SOBRENOME}" for i in range(1, 196)]


@pytest.mark.parametrize("params", [pytest.param({}, id="sem-busca"), pytest.param({"q": SOBRENOME}, id="com-busca")])
def test_projetos_o_teto_de_200_e_depois_da_ordem(coord, gerencia, params):
    for nome in [*PROJETOS_COMUNS, *PROJETOS_MINUSCULOS, *PROJETOS_COM_ESPACO]:
        ProjetoFactory(nome=nome, gerencia=gerencia)

    itens = _get(coord, "projetos", **params)

    assert [i["label"] for i in itens] == [*PROJETOS_MINUSCULOS, *PROJETOS_COM_ESPACO, *PROJETOS_COMUNS[:190]]


def test_projetos_de_mesmo_nome_desempatam_pelo_id(gerencia):
    # Três cadastros do mesmo nome, só na caixa. Sem o `p.pk` na chave, o `sorted` herda a ordem do banco (`Meta.ordering`),
    # então o id crescente tem de diferir da ordem do banco nas DUAS collations: no "C" (Postgres Alpine, stack local)
    # a maiúscula vem antes ("PROJETO GAMA", "Projeto Gama", "projeto gama"); no glibc (Postgres Debian, a CI) vem
    # depois ("projeto gama", "Projeto Gama", "PROJETO GAMA"). Criados como "Projeto", "PROJETO", "projeto", nenhuma
    # das duas coincide com a ordem dos ids. O glibc foi medido em SQL num contêiner `postgres:16.16`; a suíte roda no Alpine.
    primeiro = ProjetoFactory(nome="Projeto Gama", gerencia=gerencia)
    segundo = ProjetoFactory(nome="PROJETO GAMA", gerencia=gerencia)
    terceiro = ProjetoFactory(nome="projeto gama", gerencia=gerencia)
    ProjetoFactory(nome="Alfa", gerencia=gerencia)
    super_ = UsuarioFactory(superuser=True)

    itens = _get(super_, "projetos")

    assert [i["id"] for i in itens][1:] == [primeiro.id, segundo.id, terceiro.id]


def test_combos_continuam_no_comeco_e_em_ordem_entre_si(coord, gerencia):
    # `COMBOS_DE_PROJETOS` não está em ordem alfabética: os combos têm de sair ordenados pelo rótulo mesmo assim.
    # Acoplado de propósito a essa tabela: se um combo entrar ou sair, os rótulos esperados abaixo mudam junto.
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


def test_combos_ordenados_entre_si_sem_caixa_nem_acento(coord, gerencia):
    # Os nomes casam com o catálogo sem caixa nem acento (`norm_text`), mas o rótulo sai com a grafia do cadastro. Na
    # ordem crua "UNI..." (maiúscula) vem antes de "novo..." (minúscula); a ordem de dicionário põe "novo" antes de
    # "UNI". O teste acima usa a grafia do catálogo, onde a ordem crua e a normalizada coincidem, e não pega isso.
    for nome in ["UNI DUNI TÊ", "Cataventos", "Projeto Miudezas e Descobertas", "novo lendo", "PROJETO AMMA"]:
        ProjetoFactory(nome=nome, gerencia=gerencia, fluxo="SUPER")

    itens = _get(coord, "projetos", para_criacao="true")

    assert [i["label"] for i in itens if i["kind"] == "combo"] == [
        "novo lendo + PROJETO AMMA",
        "UNI DUNI TÊ + Cataventos",
        "UNI DUNI TÊ + Projeto Miudezas e Descobertas",
    ]
