"""Ponte CON-11: a agenda no formato que o projeto.planilha lê hoje da sheets.banco.

Contrato em `v2/docs/specs/backend/ponte-planilha.spec.md`. O consumidor compara nome de coluna byte a byte e faz
as contas de horas e pagamento pelo texto de `tipo` e `projeto`. Cada linha é montada campo a campo, de propósito:
sai CPF e nome, e mais nada da pessoa (nunca e-mail, telefone, login, observações ou local).
"""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportAttributeAccessIssue=false

from __future__ import annotations

from datetime import date
from typing import Any

from django.db.models import Prefetch, QuerySet
from django.utils import timezone

from apps.core.imports.normalization import norm_text
from apps.core.models import Participation, Solicitacao
from apps.core.rbac.helpers import GERENCIA_APROVADORA_NOME
from apps.core.services.solicitacao_projetos import SEPARADOR_DOS_PROJETOS, projetos_do_evento

ABAS = ("Super", "Vidas", "Brincando", "ACerta", "Outros", "Fluir")
VIRADA = date(2027, 1, 2)
# Nada antes disto sai pela rota: o consumidor só precisa de outubro/2026 (a conferência) em diante.
PRIMEIRO_DIA = date(2026, 10, 1)

# `Gerencia.nome` (código interno, ninguém altera pela tela) → aba da agenda. Gerência fora daqui, projeto sem
# gerência e evento sem projeto vão para "Outros". A aba define o teto de horas do lado de lá.
ABA_POR_GERENCIA = {
    GERENCIA_APROVADORA_NOME: "Super",
    "GERENCIA 2": "Vidas",
    "GERENCIA 3": "Fluir",
    "GERENCIA 4": "ACerta",
    "GERENCIA 5": "Brincando",
    "GERENCIA BRINCANDO": "Brincando",
}

# Listas fechadas, sem acento e em minúsculas. O consumidor decide horas e valor por palavras do nome do tipo; no
# Fluir, nome sem uma destas seis paga R$ 0 sem aviso.
_TIPOS = frozenset(
    {
        "presencial",
        "online",
        "acompanhamento",
        "estudo",
        "reuniao",
        "workshop",
        "aulao",
        "seminario",
        "curadoria",
    }
)
_TIPOS_FLUIR = frozenset({"estudo", "online", "fluircast", "presencial", "workshop", "palestra"})
FORA_DA_LISTA = "TIPO FORA DA LISTA: "

# Projeto que o painel conhece por outro nome (decisão do dono, 10/12/2026): ele paga as horas exatas ao que
# contém "ideb10". Chave sem acento e em minúsculas, nome inteiro: a série ("Gestão Escolar 4") não muda.
_NOME_NA_PLANILHA = {"gestao escolar": "IDEB10"}

_SEM_PESSOA = ("", "")


def _eventos(aba: str, de: date, ate: date | None) -> QuerySet[Solicitacao]:
    # `__date` converte para o fuso do sistema (Fortaleza, RD-06).
    # O evento sem projeto (17/12/2026, `gerencia` preenchida) não é formação e não vai para a planilha, nem na "Outros".
    qs = Solicitacao.objects.filter(
        status__in=[Solicitacao.Status.PENDENTE, Solicitacao.Status.APROVADO],
        cancelado_na_agenda=False,
        gerencia__isnull=True,
        inicio__date__gte=de,
    )
    if ate is not None:
        qs = qs.filter(inicio__date__lte=ate)
    if aba == "Outros":
        qs = qs.exclude(projeto__gerencia__nome__in=ABA_POR_GERENCIA)
    else:
        qs = qs.filter(projeto__gerencia__nome__in=[g for g, a in ABA_POR_GERENCIA.items() if a == aba])
    equipe = (
        Participation.objects.filter(role__in=[Participation.Role.FORMADOR, Participation.Role.COORD_ACOMPANHA])
        .select_related("usuario")
        .order_by("id")
    )
    return (
        qs.select_related("municipio", "tipo_evento", "projeto", "projeto_2", "projeto_3", "coordenador", "usuario")
        .prefetch_related(Prefetch("participations", queryset=equipe))
        .order_by("inicio", "id")
    )


def _pessoa(usuario: Any, nome_de_convidado: str = "") -> tuple[str, str]:
    """(nome, CPF). `str(usuario)` nunca é o login, que para muita gente é o próprio CPF."""
    if usuario is None:
        nome = nome_de_convidado.strip()
        # O nome livre do convidado pode ser um e-mail digitado no lugar do nome.
        return (nome if nome and "@" not in nome else "(convidado sem nome)"), ""
    cpf = usuario.cpf or ""
    return str(usuario), cpf if cpf.isdigit() else ""


def _linhas_do_evento(s: Any, aba: str) -> list[dict[str, str]]:
    """Uma linha por evento; com mais de 5 formadores, uma a mais por grupo de 5, com o mesmo "ID Sistema"."""
    equipe = list(s.participations.all())
    formadores = [_pessoa(p.usuario, p.guest_nome) for p in equipe if p.role == Participation.Role.FORMADOR]
    responsavel = s.coordenador or s.usuario
    tipo = s.tipo_evento.nome.strip()
    chave_do_tipo = norm_text(tipo)
    na_lista = chave_do_tipo in (_TIPOS_FLUIR if aba == "Fluir" else _TIPOS)
    inicio = timezone.localtime(s.inicio)

    dados = {
        "Municípios" if aba == "Fluir" else "município": (
            f"{s.municipio.nome.upper()} - {s.municipio.uf}" if s.municipio else ""
        ),
        "Encontro" if aba == "Vidas" else "encontro": s.encontro or "",
        "tipo": tipo if na_lista else f"{FORA_DA_LISTA}{tipo}",
        "data": f"{inicio:%d/%m/%Y}",
        "hora início": f"{inicio:%H:%M}",
        "hora fim": f"{timezone.localtime(s.fim):%H:%M}",
        "projeto": SEPARADOR_DOS_PROJETOS.join(
            _NOME_NA_PLANILHA.get(norm_text(p.nome), p.nome) for p in projetos_do_evento(s)
        ),
        "segmento": s.segmento or "",
        "ID Sistema": str(s.pk),
    }

    coordenacao = {{"Brincando": "Gerente", "Fluir": "Coordenador 1"}.get(aba, "Coordenador"): _pessoa(responsavel)}
    palestra_no_fluir = aba == "Fluir" and "palestra" in chave_do_tipo
    if aba == "Fluir":
        # A planilha só lê o "Coordenador 2" na palestra, onde a palestrante pode estar nele.
        segundo = next(
            (p for p in equipe if p.role == Participation.Role.COORD_ACOMPANHA and p.usuario_id != responsavel.pk),
            None,
        )
        coordenacao["Coordenador 2"] = (
            _pessoa(segundo.usuario, segundo.guest_nome) if segundo and palestra_no_fluir else _SEM_PESSOA
        )

    linhas: list[dict[str, str]] = []
    # O consumidor só lê "Formador 1" a "Formador 5": do 6º em diante, o evento se repete em outra linha.
    for comeco in range(0, max(len(formadores), 1), 5):
        grupo = formadores[comeco : comeco + 5]
        quem_coordena = coordenacao
        if comeco and palestra_no_fluir:
            # Na palestra o consumidor paga também quem coordena, uma vez por linha: repetir pagaria em dobro.
            grupo = [pessoa for pessoa in grupo if pessoa not in coordenacao.values()]
            quem_coordena = dict.fromkeys(coordenacao, _SEM_PESSOA)
        grupo += [_SEM_PESSOA] * (5 - len(grupo))
        pessoas = quem_coordena | {f"Formador {n}": pessoa for n, pessoa in enumerate(grupo, start=1)}

        linha = dict(dados)
        for coluna, (nome, cpf) in pessoas.items():
            linha[coluna] = nome
            linha[f"CPF {coluna}"] = cpf
        linhas.append(linha)
    return linhas


def agenda_da_aba(aba: str, de: date, ate: date | None) -> tuple[list[dict[str, str]], dict[str, int]]:
    """As linhas da aba e o resumo (em eventos) do que o consumidor vai descartar ou estranhar."""
    eventos = [_linhas_do_evento(s, aba) for s in _eventos(aba, de, ate)]
    linhas = [linha for do_evento in eventos for linha in do_evento]
    primeiras = [do_evento[0] for do_evento in eventos]
    municipio = "Municípios" if aba == "Fluir" else "município"
    resumo = {
        "eventos": len(eventos),
        "linhas": len(linhas),
        "sem_municipio": sum(not linha[municipio] for linha in primeiras),
        "sem_projeto": sum(not linha["projeto"] for linha in primeiras),
        "sem_formador": sum(
            all(linha[f"Formador {n}"].upper() in ("", "SOLICITADO") for n in range(1, 6)) for linha in primeiras
        ),
        "tipo_fora_da_lista": sum(linha["tipo"].startswith(FORA_DA_LISTA) for linha in primeiras),
        "mais_de_5_formadores": sum(len(do_evento) > 1 for do_evento in eventos),
    }
    return linhas, resumo
