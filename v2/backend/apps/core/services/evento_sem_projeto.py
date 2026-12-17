"""
Eventos sem projeto (visita comercial e outros; contrato de 17/12/2026). SSOT das leituras e da regra de criação.

O TIPO de evento diz se leva projeto (`TipoEvento.exige_projeto`, padrão True). O evento de tipo que não leva é do SETOR
de quem criou (`Solicitacao.gerencia`, FK por id: o lint V006 proíbe texto de setor), nasce aprovado, e só participa
quem criou. Quem pode criar: a capacidade `create_solicitation_without_project`, ligada à função na tela Funções.

A marca do evento novo é `gerencia IS NOT NULL` (com o CHECK `gerencia IS NULL OR projeto IS NULL`). O evento legado
sem projeto, gravado pelos importadores, tem as duas vagas vazias: **nenhum filtro usa `projeto__isnull=True`**.

Leituras (todo ponto de escopo, filtro e lista passa por aqui):

- `sem_projeto(s)`: o evento é do tipo novo (projeto vazio e setor preenchido);
- `gerencia_do_evento_id(s)`: o setor do evento, venha do projeto ou do próprio evento;
- `q_gerencia_do_evento_in(ids)`: o mesmo, como filtro (`Q(projeto__gerencia_id__in) | Q(gerencia_id__in)`).

Regra de criação: `opcoes_de_setor`, `setor_do_evento` (uma opção vale sozinha; várias exigem a escolha), `lotacoes`
(a lista que o `/api/me/` entrega) e `eh_tipo_sem_projeto`.
"""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportAttributeAccessIssue=false

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from django.db.models import Q

from apps.core.models import EquipeGerencia, Gerencia
from apps.core.services.evento_de_formacao import eh_tipo_de_formacao

CAPACIDADE = "create_solicitation_without_project"

MSG_NAO_LEVA_PROJETO = "Este tipo de evento não leva projeto."
MSG_SO_QUEM_CRIA = "Evento sem projeto leva só quem criou: não escolha formadores nem outro responsável."
MSG_ESCOLHA_O_SETOR = "Escolha o setor do evento."
MSG_SETOR_FORA_DA_LISTA = "Escolha um dos seus setores."
MSG_SEM_SETOR = "Você não tem setor para registrar este evento."
MSG_SETOR_NAO_MUDA = "O setor do evento não muda."
MSG_GERENCIA_COM_PROJETO = "Este tipo de evento leva projeto: o setor é o do projeto."
MSG_TROCA_DE_TIPO = "Não dá para trocar entre tipo que leva projeto e tipo que não leva."


def sem_projeto(s: Any) -> bool:
    """O evento é do tipo sem projeto: projeto vazio e setor próprio preenchido. O legado sem projeto não é."""
    return getattr(s, "projeto_id", None) is None and getattr(s, "gerencia_id", None) is not None


def gerencia_do_evento_id(s: Any) -> int | None:
    """O setor do evento: o do projeto (`projeto.gerencia_id`) ou, sem projeto, o do próprio evento."""
    projeto = getattr(s, "projeto", None)
    if projeto is not None:
        return getattr(projeto, "gerencia_id", None)
    return getattr(s, "gerencia_id", None)


def q_gerencia_do_evento_in(ids: Iterable[int], prefixo: str = "") -> Q:
    """Filtro: eventos cujo setor (do projeto, ou do evento sem projeto) está em `ids`. `prefixo` para quem filtra por
    relação (`"solicitacao__"`). Vazio não acha nada."""
    ids = set(ids)
    return Q(**{f"{prefixo}projeto__gerencia_id__in": ids}) | Q(
        **{f"{prefixo}projeto__isnull": True, f"{prefixo}gerencia_id__in": ids}
    )


def tipo_exige_projeto(tipo: Any) -> bool:
    """O tipo (instância de `TipoEvento`) leva projeto. A formação leva SEMPRE, qualquer que seja a flag: o banco pode
    ter a flag errada por um acerto por fora do admin, e o evento de formação não pode ficar sem projeto nem parar."""
    return bool(tipo.exige_projeto) or eh_tipo_de_formacao(tipo.nome)


def eh_tipo_sem_projeto(tipo: Any) -> bool:
    """O tipo não leva projeto (e não é de formação)."""
    return tipo is not None and not tipo_exige_projeto(tipo)


def opcoes_de_setor(user: Any) -> list[Gerencia]:
    """Os setores onde `user` pode registrar evento sem projeto: as gerências ATIVAS dos vínculos vigentes dele (o
    papel EQUIPE conta: exceção deliberada, decisão do contrato de 17/12/2026). O superusuário escolhe qualquer ativa.
    Ordem do rótulo, sem repetir."""
    ativas = Gerencia.objects.filter(ativo=True)
    if getattr(user, "is_superuser", False):
        gerencias = list(ativas)
    else:
        vigentes = EquipeGerencia.vigentes_em().filter(usuario=user).values("gerencia_id")
        gerencias = list(ativas.filter(id__in=vigentes))
    return sorted(gerencias, key=lambda g: g.rotulo.casefold())


def lotacoes(user: Any) -> list[dict[str, Any]]:
    """`[{id, rotulo}]` dos vínculos vigentes do próprio `user` em gerência ativa, EQUIPE inclusa: a chave `lotacoes` do
    `/api/me/`. Não é a lista do superusuário (que escolhe qualquer setor ativo): é o setor onde ele trabalha."""
    vinculos = EquipeGerencia.vigentes_em().filter(usuario=user, gerencia__ativo=True).select_related("gerencia")
    gerencias = {v.gerencia_id: v.gerencia for v in vinculos}  # uma consulta; dois papéis na mesma gerência, um item
    return [{"id": g.pk, "rotulo": g.rotulo} for g in sorted(gerencias.values(), key=lambda g: g.rotulo.casefold())]


def setor_do_evento(user: Any, escolhida: Gerencia | None) -> tuple[Gerencia | None, str | None]:
    """(setor, erro) de quem cria o evento sem projeto. Uma opção vale sozinha; várias exigem a escolha; a escolha
    fora da lista é recusada; sem opção nenhuma não há setor."""
    opcoes = opcoes_de_setor(user)
    if escolhida is not None:
        return (escolhida, None) if escolhida in opcoes else (None, MSG_SETOR_FORA_DA_LISTA)
    if len(opcoes) == 1:
        return opcoes[0], None
    return None, (MSG_ESCOLHA_O_SETOR if opcoes else MSG_SEM_SETOR)
