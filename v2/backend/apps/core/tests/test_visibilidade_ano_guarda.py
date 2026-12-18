"""
Guarda estrutural da visibilidade por ano (virada de ano, PR 1; desenho §4.1).

Duas garantias, nenhuma delas ligada a tela:

1. O filtro NUNCA entra no `Manager`. As regras de domínio (choque de horário, regra da compra, aprovação), o
   importador, a ponte, o Google e o Celery leem o gerenciador padrão e precisam ver todos os anos. Quem lê para
   pessoas passa pelo `Q` de `visibilidade_ano`, explicitamente.
2. O mecanismo da catraca contra o "leitor esquecido": toda leitura direta (`Modelo.objects`) dos modelos com ano,
   nas views e nos serviços de leitura para pessoas, precisa passar por uma função de `visibilidade_ano` ou estar
   na `ALLOWLIST` com um rótulo (`maquina`, `regra` ou `pendente`) e um comentário.

A `ALLOWLIST` parte VAZIA neste PR: nada está ligado, então o teste prova que o mecanismo existe (o leitor novo é
achado; a leitura listada com rótulo passa; rótulo ou comentário errado reprova), e não varre a árvore real. O primeiro
passo do PR 2 é semear a lista com as leituras de hoje (`pendente`, `maquina`, `regra`) e passar a varrer a árvore.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false

from __future__ import annotations

import ast
from datetime import datetime
from datetime import timezone as dt_timezone
from pathlib import Path
from unittest import mock
from zoneinfo import ZoneInfo

from django.apps import apps
from django.db import models

import pytest

from apps.core.models import Config, Solicitacao
from apps.core.tests.factories import SolicitacaoFactory

# parents[0]=tests, [1]=core, [2]=apps, [3]=raiz do backend (local: v2/backend; no container: /app)
RAIZ = Path(__file__).resolve().parents[3]
APPS_CORE = RAIZ / "apps" / "core"

MODELOS_COM_ANO: tuple[str, ...] = (
    "Solicitacao",
    "AvailabilityBlock",
    "Deslocamento",
    "DATCompra",
    "DATAcao",
    "DATRegistro",
    "DATCadastro",
    "PlanoFormacoes",
    "CicloAcoes",
    "AcaoInstancia",
    "Demanda",
)
# Fora da lista dos 11 de propósito: a tabela de liberações não tem ano de referência, mas também não pode ter
# filtro no gerenciador.
MODELOS_SEM_FILTRO_NO_MANAGER: tuple[str, ...] = (*MODELOS_COM_ANO, "LiberacaoHistorico")

ROTULOS: frozenset[str] = frozenset({"maquina", "regra", "pendente"})
# Serviços de leitura para pessoas (os demais ficam de fora: são de máquina ou de regra).
SERVICOS_DE_LEITURA: tuple[str, ...] = (
    "monthly_grid_service.py",
    "solicitacao_anteriores.py",
    "map_metrics.py",
    "dashboard_metrics.py",
    "formador_metrics.py",
)
MODULO_DA_VISIBILIDADE = "visibilidade_ano"

# "caminho/relativo/a/apps/core::funcao::Modelo": (rótulo, comentário).
#   maquina:  leitura de rota de máquina (sincronização, payload e `conferir_agenda` do Google, ponte, Celery,
#             importador). Fica para sempre.
#   regra:    regra de domínio (choque, compra, aprovação). Fica para sempre.
#   pendente: leitura para pessoas ainda sem o filtro. Cada PR de leitura (2 a 5) tira as suas.
ALLOWLIST: dict[str, tuple[str, str]] = {}


# ---------------------------------------------------------------------------------------------------------------
# O mecanismo
# ---------------------------------------------------------------------------------------------------------------


def achar_leituras(fonte: str, caminho: str) -> list[str]:
    """Chaves ("caminho::função::Modelo") das leituras `Modelo.objects` sem a visibilidade por perto.

    Leitura "coberta" = a função onde ela está (ou uma que a contém) usa um nome importado de `visibilidade_ano`.
    Limite declarado: só enxerga `Modelo.objects` escrito com o nome do modelo (não o manager reverso nem o
    `apps.get_model`).
    """
    arvore = ast.parse(fonte)
    importados: set[str] = set()
    for no in ast.walk(arvore):
        if isinstance(no, ast.ImportFrom):
            do_modulo = (no.module or "").endswith(MODULO_DA_VISIBILIDADE)  # from ...visibilidade_ano import a, b
            for alias in no.names:
                if do_modulo or alias.name == MODULO_DA_VISIBILIDADE:  # from ... import visibilidade_ano
                    importados.add(alias.asname or alias.name)
        elif isinstance(no, ast.Import):
            for alias in no.names:
                if alias.name.endswith(MODULO_DA_VISIBILIDADE):
                    importados.add(alias.asname or alias.name.split(".")[0])

    def usa_a_visibilidade(funcao: ast.AST) -> bool:
        return any(isinstance(no, ast.Name) and no.id in importados for no in ast.walk(funcao))

    achadas: list[str] = []

    def visitar(no: ast.AST, pilha: list[ast.AST]) -> None:
        if (
            isinstance(no, ast.Attribute)
            and no.attr == "objects"
            and isinstance(no.value, ast.Name)
            and no.value.id in MODELOS_COM_ANO
            and not any(usa_a_visibilidade(f) for f in pilha if isinstance(f, (ast.FunctionDef, ast.AsyncFunctionDef)))
        ):
            nomes = [f.name for f in pilha]
            achadas.append(f"{caminho}::{'.'.join(nomes) or '<modulo>'}::{no.value.id}")
        if isinstance(no, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            pilha = [*pilha, no]
        for filho in ast.iter_child_nodes(no):
            visitar(filho, pilha)

    visitar(arvore, [])
    return sorted(set(achadas))


def entradas_invalidas(allowlist: dict[str, tuple[str, str]]) -> list[str]:
    """Entradas da lista sem rótulo conhecido ou sem comentário (a lista só vale com o porquê escrito)."""
    return sorted(
        chave for chave, (rotulo, comentario) in allowlist.items() if rotulo not in ROTULOS or not comentario.strip()
    )


def leituras_fora_da_lista(fonte: str, caminho: str, allowlist: dict[str, tuple[str, str]]) -> list[str]:
    return [chave for chave in achar_leituras(fonte, caminho) if chave not in allowlist]


def arquivos_de_leitura(raiz: Path = APPS_CORE) -> list[Path]:
    """Views (`views*.py`, `views/**`, `views_gcal/**`) e os serviços de leitura para pessoas."""
    arquivos = set(raiz.glob("views*.py"))
    for pasta in raiz.glob("views*"):
        if pasta.is_dir():
            arquivos |= set(pasta.rglob("*.py"))
    for nome in SERVICOS_DE_LEITURA:
        arquivos |= set(raiz.rglob(nome))
    return sorted(arquivos)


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


def test_nenhum_model_importa_a_visibilidade():
    """A dependência é de cima para baixo: serviços e views conhecem o model, o model não conhece o filtro."""
    nomes = [
        arquivo.name
        for arquivo in sorted((APPS_CORE / "models").glob("*.py"))
        if MODULO_DA_VISIBILIDADE in arquivo.read_text(encoding="utf-8")
    ]
    assert nomes == []


@pytest.mark.django_db
def test_o_manager_continua_vendo_todos_os_anos_com_o_mecanismo_ligado(settings):
    """Com os dois níveis ligados e a data de 2027, o evento de 2020 segue em `Solicitacao.objects`."""
    settings.VIRADA_DE_ANO_ATIVA = True
    Config.objects.update_or_create(
        key="virada_de_ano", defaults={"value": {"ativo": True}, "effective_at": datetime.now(dt_timezone.utc)}
    )
    antigo = SolicitacaoFactory(
        inicio=datetime(2020, 3, 10, 9, tzinfo=ZoneInfo("America/Fortaleza")), status="aprovado"
    )
    agora = datetime(2027, 2, 15, 12, tzinfo=dt_timezone.utc)
    with mock.patch("django.utils.timezone.now", return_value=agora):
        assert antigo.pk in set(Solicitacao.objects.values_list("pk", flat=True))
        assert Solicitacao.objects.filter(pk=antigo.pk).exists()


# ---------------------------------------------------------------------------------------------------------------
# 2. A catraca contra o leitor esquecido
# ---------------------------------------------------------------------------------------------------------------

VIEW_QUE_ESQUECEU = """\
from apps.core.models import Solicitacao


def listar(request):
    return Solicitacao.objects.filter(status="aprovado")


class Painel:
    def total(self):
        return Solicitacao.objects.count()
"""

VIEW_COM_FILTRO = """\
from apps.core.models import Solicitacao
from apps.core.services.visibilidade_ano import q_visivel_solicitacao


def listar(request):
    return Solicitacao.objects.filter(q_visivel_solicitacao(request.user))
"""

VIEW_COM_O_MODULO = """\
from apps.core.models import Solicitacao
from apps.core.services import visibilidade_ano


def listar(request):
    return Solicitacao.objects.filter(visibilidade_ano.q_visivel_solicitacao(request.user))
"""


def test_leitura_nova_fora_da_lista_e_achada():
    achadas = achar_leituras(VIEW_QUE_ESQUECEU, "views_x.py")
    assert achadas == ["views_x.py::Painel.total::Solicitacao", "views_x.py::listar::Solicitacao"]
    assert leituras_fora_da_lista(VIEW_QUE_ESQUECEU, "views_x.py", {}) == achadas


def test_leitura_que_passa_pela_visibilidade_nao_e_achada():
    assert achar_leituras(VIEW_COM_FILTRO, "views_x.py") == []
    assert achar_leituras(VIEW_COM_O_MODULO, "views_x.py") == []


def test_leitura_listada_com_rotulo_e_comentario_passa():
    lista = {
        "views_x.py::listar::Solicitacao": ("pendente", "PR 2 aplica o filtro"),
        "views_x.py::Painel.total::Solicitacao": ("maquina", "contagem da rota de máquina"),
    }
    assert entradas_invalidas(lista) == []
    assert leituras_fora_da_lista(VIEW_QUE_ESQUECEU, "views_x.py", lista) == []


def test_so_uma_das_duas_leituras_listada_continua_reprovando_a_outra():
    lista = {"views_x.py::listar::Solicitacao": ("regra", "choque de horário")}
    assert leituras_fora_da_lista(VIEW_QUE_ESQUECEU, "views_x.py", lista) == ["views_x.py::Painel.total::Solicitacao"]


@pytest.mark.parametrize(
    "entrada",
    [("", "sem rótulo"), ("talvez", "rótulo que não existe"), ("regra", ""), ("pendente", "   ")],
)
def test_entrada_sem_rotulo_conhecido_ou_sem_comentario_reprova(entrada):
    assert entradas_invalidas({"a.py::f::Solicitacao": entrada}) == ["a.py::f::Solicitacao"]


def test_outros_modelos_e_o_que_nao_e_objects_nao_contam():
    fonte = "from x import Municipio\n\ndef f():\n    Municipio.objects.all()\n    return Solicitacao.por_fora\n"
    assert achar_leituras(fonte, "views_x.py") == []


def test_leitura_no_nivel_do_modulo_tem_chave_propria():
    assert achar_leituras("X = Solicitacao.objects.all()\n", "views_x.py") == ["views_x.py::<modulo>::Solicitacao"]


def test_a_lista_de_hoje_esta_bem_formada():
    assert entradas_invalidas(ALLOWLIST) == []


def test_a_selecao_de_arquivos_cobre_views_e_servicos_de_leitura():
    arquivos = {arquivo.relative_to(APPS_CORE).as_posix() for arquivo in arquivos_de_leitura()}
    assert "views_solicitacao.py" in arquivos
    assert "views_availability_monthly.py" in arquivos
    assert any(a.startswith("views_gcal/") for a in arquivos)
    assert any(a.startswith("views/") for a in arquivos)
    assert not any(a.startswith("tests/") for a in arquivos)
    for nome in SERVICOS_DE_LEITURA:
        assert any(a.endswith(nome) for a in arquivos), f"{nome} não existe mais: atualize SERVICOS_DE_LEITURA"


def test_os_modelos_da_guarda_existem():
    for nome in MODELOS_SEM_FILTRO_NO_MANAGER:
        assert apps.get_model("core", nome)
