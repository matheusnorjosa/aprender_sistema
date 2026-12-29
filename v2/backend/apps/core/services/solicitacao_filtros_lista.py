"""
Filtros da lista de eventos (`GET /api/solicitacoes/`) para a tela "Todos os Eventos" (22/12/2026).

Cada filtro responde a uma coluna da lista, e a regra é a que a coluna mostra:

- `projeto`: o evento tem o projeto em qualquer das três vagas (a coluna Projeto mostra "A / B").
- `municipio` e `uf`: o município do evento (a UF sem diferença de caixa).
- `tipo_evento`: o tipo do evento.
- `formador`: a pessoa está no evento como FORMADOR (a coluna Formadores).
- `coordenador`: a pessoa é a responsável (FK `coordenador`) ou está como COORD_ACOMPANHA (a coluna
  Coordenador(es) mostra os dois).
- `gcal`: o que as etiquetas da lista dizem. `sim` é "Na agenda" (publicado pelo sistema ou pela planilha, e
  não cancelado), `cancelado` é "Cancelado na agenda", `nao` é o que está fora da agenda e `pendente` é a edição que
  o Google ainda não mostra (a mesma regra do filtro `atualizacao_pendente` de Publicar na agenda). `sim`, `nao` e
  `cancelado` repartem a lista sem sobrepor.
- `online`: `true` ou `false` (a coluna Local mostra a etiqueta "Online").

Quem chama é o `get_queryset` do `SolicitacaoViewSet`, DEPOIS do escopo (`scope_solicitacoes`): estes filtros só
restringem o que o escopo já deixou ver, nunca ampliam. Nenhum faz junção que multiplique linha (participação entra por
`Exists`), então a lista não repete evento e o total da paginação confere.

Só o formato é validado: id não inteiro, fora de 1..2147483647 (o inteiro do banco), UF que não são duas letras ou valor
fora da lista é 400 (`ValidationAPIError`). Id que não existe NÃO é erro: devolve lista vazia, senão cada parâmetro
diria quem existe (oráculo de id). Valor vazio vale como ausente (o formulário manda o campo vazio).

Só a ação `list` lê os parâmetros: detalhe, edição, exclusão e as ações de aprovar e publicar seguem como eram.
"""

from __future__ import annotations

import re
from typing import Final

from django.db.models import Exists, OuterRef, Q, QuerySet
from django.http import QueryDict

from apps.core.exceptions import ValidationAPIError
from apps.core.models import Participation, Solicitacao
from apps.core.services.solicitacao_projetos import q_tem_projeto
from apps.core.services.solicitacao_publish import atualizacao_pendente_q

# O maior inteiro do PostgreSQL: acima disso a consulta estoura em vez de não achar nada.
MAIOR_ID: Final = 2_147_483_647
# `[0-9]` e não `\d`: o `\d` aceita dígito de outro alfabeto ("٣") e o `int()` o converte.
_ID = re.compile(r"[1-9][0-9]{0,9}")
_UF = re.compile(r"[A-Za-z]{2}")

VALORES_DE_GCAL: Final = ("sim", "nao", "cancelado", "pendente")
_VALORES_DE_ONLINE: Final = ("true", "false")


def _recusa(nome: str, o_que: str) -> ValidationAPIError:
    return ValidationAPIError(message=f"O filtro '{nome}' {o_que}.", details={nome: [f"O filtro {o_que}."]})


def _texto(params: QueryDict, nome: str) -> str | None:
    """O valor do parâmetro, ou None quando ele não veio ou veio vazio."""
    valor = params.get(nome)
    return valor if valor else None


def _id(params: QueryDict, nome: str) -> int | None:
    valor = _texto(params, nome)
    if valor is None:
        return None
    numero = int(valor) if _ID.fullmatch(valor) else 0
    if not 1 <= numero <= MAIOR_ID:
        raise _recusa(nome, f"deve ser um número inteiro de 1 a {MAIOR_ID}")
    return numero


def _participa(papel: str, pessoa_id: int) -> Exists:
    return Exists(Participation.objects.filter(solicitacao=OuterRef("pk"), role=papel, usuario_id=pessoa_id))


def _na_agenda() -> Q:
    """A etiqueta "Na agenda" da lista: publicado pelo sistema ou no Google pela planilha."""
    return Q(gcal_status=Solicitacao.GCalStatus.PUBLISHED) | Q(publicado_fora_do_sistema=True)


def _q_do_google(valor: str) -> Q:
    if valor == "pendente":
        return atualizacao_pendente_q()
    if valor == "cancelado":
        return Q(cancelado_na_agenda=True)
    # O cancelado tem a etiqueta dele no lugar de "Na agenda": fica fora de `sim` e de `nao`.
    nao_cancelado = Q(cancelado_na_agenda=False)
    return _na_agenda() & nao_cancelado if valor == "sim" else ~_na_agenda() & nao_cancelado


def filtrar_lista_de_eventos(
    qs: QuerySet[Solicitacao], params: QueryDict, *, acao: str | None
) -> QuerySet[Solicitacao]:
    """Aplica os filtros novos da lista a `qs`, que já passou pelo escopo. Fora da ação `list`, devolve `qs` como veio."""
    if acao != "list":
        return qs

    # Tudo é validado antes de montar qualquer filtro: um parâmetro ruim é 400 mesmo com os outros certos.
    projeto = _id(params, "projeto")
    municipio = _id(params, "municipio")
    tipo_evento = _id(params, "tipo_evento")
    formador = _id(params, "formador")
    coordenador = _id(params, "coordenador")
    uf = _texto(params, "uf")
    if uf is not None and not _UF.fullmatch(uf):
        raise _recusa("uf", "deve ter as duas letras da UF")
    gcal = _texto(params, "gcal")
    if gcal is not None and gcal not in VALORES_DE_GCAL:
        raise _recusa("gcal", f"deve ser um de: {', '.join(VALORES_DE_GCAL)}")
    online = _texto(params, "online")
    if online is not None and online not in _VALORES_DE_ONLINE:
        raise _recusa("online", "deve ser 'true' ou 'false'")

    if projeto is not None:
        qs = qs.filter(q_tem_projeto(pk=projeto))
    if municipio is not None:
        qs = qs.filter(municipio_id=municipio)
    if uf is not None:
        qs = qs.filter(municipio__uf__iexact=uf)
    if tipo_evento is not None:
        qs = qs.filter(tipo_evento_id=tipo_evento)
    if formador is not None:
        qs = qs.filter(_participa(Participation.Role.FORMADOR, formador))
    if coordenador is not None:
        qs = qs.filter(Q(coordenador_id=coordenador) | Q(_participa(Participation.Role.COORD_ACOMPANHA, coordenador)))
    if gcal is not None:
        qs = qs.filter(_q_do_google(gcal))
    if online is not None:
        qs = qs.filter(is_online=online == "true")
    return qs
