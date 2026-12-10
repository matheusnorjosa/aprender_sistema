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
from apps.core.services.solicitacao_projetos import rotulo_dos_projetos

ABAS = ("Super", "Vidas", "Brincando", "ACerta", "Outros", "Fluir")
VIRADA = date(2027, 1, 2)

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

_SEM_PESSOA = ("", "")


def _eventos(aba: str, de: date, ate: date | None) -> QuerySet[Solicitacao]:
    # `__date` converte para o fuso do sistema (Fortaleza, RD-06).
    qs = Solicitacao.objects.filter(
        status__in=[Solicitacao.Status.PENDENTE, Solicitacao.Status.APROVADO],
        cancelado_na_agenda=False,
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


def _linha(s: Any, aba: str) -> dict[str, str]:
    equipe = list(s.participations.all())
    formadores = [_pessoa(p.usuario, p.guest_nome) for p in equipe if p.role == Participation.Role.FORMADOR]
    responsavel = s.coordenador or s.usuario
    tipo = s.tipo_evento.nome.strip()
    chave_do_tipo = norm_text(tipo)
    na_lista = chave_do_tipo in (_TIPOS_FLUIR if aba == "Fluir" else _TIPOS)
    inicio = timezone.localtime(s.inicio)

    linha = {
        "Municípios" if aba == "Fluir" else "município": (
            f"{s.municipio.nome.upper()} - {s.municipio.uf}" if s.municipio else ""
        ),
        "Encontro" if aba == "Vidas" else "encontro": s.encontro or "",
        "tipo": tipo if na_lista else f"{FORA_DA_LISTA}{tipo}",
        "data": f"{inicio:%d/%m/%Y}",
        "hora início": f"{inicio:%H:%M}",
        "hora fim": f"{timezone.localtime(s.fim):%H:%M}",
        "projeto": rotulo_dos_projetos(s) or "",
        "segmento": s.segmento or "",
        "ID Sistema": str(s.pk),
    }

    pessoas = {{"Brincando": "Gerente", "Fluir": "Coordenador 1"}.get(aba, "Coordenador"): _pessoa(responsavel)}
    if aba == "Fluir":
        # A planilha só lê o "Coordenador 2" na palestra, onde a palestrante pode estar nele.
        segundo = next(
            (p for p in equipe if p.role == Participation.Role.COORD_ACOMPANHA and p.usuario_id != responsavel.pk),
            None,
        )
        pessoas["Coordenador 2"] = (
            _pessoa(segundo.usuario, segundo.guest_nome) if segundo and "palestra" in chave_do_tipo else _SEM_PESSOA
        )
    # Sempre as cinco colunas; do 6º em diante saem também (o consumidor ainda não os lê, e o resumo conta).
    for i in range(max(5, len(formadores))):
        pessoas[f"Formador {i + 1}"] = formadores[i] if i < len(formadores) else _SEM_PESSOA

    for coluna, (nome, cpf) in pessoas.items():
        linha[coluna] = nome
        linha[f"CPF {coluna}"] = cpf
    return linha


def agenda_da_aba(aba: str, de: date, ate: date | None) -> tuple[list[dict[str, str]], dict[str, int]]:
    """As linhas da aba (uma por evento) e o resumo do que o consumidor vai descartar ou estranhar."""
    linhas = [_linha(s, aba) for s in _eventos(aba, de, ate)]
    municipio = "Municípios" if aba == "Fluir" else "município"
    resumo = {
        "linhas": len(linhas),
        "sem_municipio": sum(not linha[municipio] for linha in linhas),
        "sem_projeto": sum(not linha["projeto"] for linha in linhas),
        "sem_formador": sum(
            all(linha[f"Formador {n}"].upper() in ("", "SOLICITADO") for n in range(1, 6)) for linha in linhas
        ),
        "tipo_fora_da_lista": sum(linha["tipo"].startswith(FORA_DA_LISTA) for linha in linhas),
        "mais_de_5_formadores": sum("Formador 6" in linha for linha in linhas),
    }
    return linhas, resumo
