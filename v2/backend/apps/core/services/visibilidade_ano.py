"""
AS v2 — Visibilidade por ano (virada de ano, PR 1 de 7). Nasce DESLIGADA e não está ligada a nenhuma view.

Nada é apagado: o mecanismo só decide o que cada pessoa enxerga. Cada dado tem um ano de referência (o dia do início
para evento, bloqueio e deslocamento; `ano_uso` na compra; o campo `ano` nos registros, cadastros, ações, planos e
ciclos). Quem não é do histórico vê o ano vigente e os seguintes e, até 31/01, o ano anterior (carência).

Quem lê o quê (as classes são exclusivas, e a primeira que valer ganha):
- HISTÓRICO: o superusuário e quem tem a capacidade `manage_admin_registries` (o DAT). Lê e escreve em tudo. É
  capacidade, nunca grupo. Com o mecanismo desligado, todo usuário autenticado cai aqui (nada é filtrado).
- LIBERAÇÃO: o Controle, por lotação (vínculo EQUIPE ou GERENTE vigente na gerência ativa `CONTROLE`). Além do corrente,
  lê só o que o DAT liberou (`LiberacaoHistorico`), e só para leitura.
- NENHUMA: todos os outros.

Interruptor em dois níveis, os dois precisam estar ligados: a variável de ambiente `VIRADA_DE_ANO_ATIVA`
(`settings.VIRADA_DE_ANO_ATIVA`, padrão desligada, lida na hora da chamada) e o campo `ativo` do `Config`
`virada_de_ano` (`{"ativo": bool, "ano_fixado": int | None}`). Desligado, `ano_fixado` também não vale e todo `Q`
volta vazio, que não filtra nada.

Sobre o `Config` (`get_cfg` ordena por `-effective_at`, e no Postgres o NULL vem primeiro no decrescente): gravar
SEMPRE UMA linha só para esta chave (`update_or_create`) e com `effective_at` preenchido; nunca agendar por ele nem
duplicar a linha. Com uma linha só a ordem não importa; com duas, a de `effective_at` vazio passaria na frente.

Regra de ouro: o filtro NUNCA entra no `Manager`. Choque de horário, regra da compra, aprovação, importador, ponte,
Google e Celery leem todos os anos. Quem lê para pessoas aplica o `Q` explicitamente. A guarda estrutural está em
`tests/test_visibilidade_ano_guarda.py`.

Spec: `docs/specs/backend/virada-de-ano.spec.md`.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import date, datetime
from enum import Enum
from typing import Any, NamedTuple, cast
from zoneinfo import ZoneInfo

from django.conf import settings
from django.contrib.auth.models import AbstractBaseUser, AnonymousUser
from django.db.models import Q
from django.utils import timezone

from apps.core.models import Demanda, EquipeGerencia, LiberacaoHistorico
from apps.core.rbac.helpers import user_has_any_perm
from apps.core.services.config_service import get_cfg
from apps.core.services.rbac_pacotes import PAPEIS_COM_PACOTE

FORTALEZA = ZoneInfo("America/Fortaleza")
CHAVE_CONFIG = "virada_de_ano"
# Quem lê e escreve no histórico: a capacidade de administração do DAT, não o grupo.
CAPACIDADE_DO_HISTORICO = "manage_admin_registries"
# `Gerencia.nome` do Controle (a chave técnica, a mesma de `PERFIL_PERMITIDO` e `GERENCIAS_QUE_APROVAM`).
GERENCIA_DO_CONTROLE = "CONTROLE"

type UsuarioOuNulo = AbstractBaseUser | AnonymousUser | None


class _Classe(Enum):
    HISTORICO = "historico"
    LIBERACAO = "liberacao"
    NENHUMA = "nenhuma"


class _Liberacoes(NamedTuple):
    anos: frozenset[int]  # ano inteiro liberado (inclui os dados que só têm "ano")
    meses: frozenset[tuple[int, int]]  # (ano, mês) liberado


# ---------------------------------------------------------------------------------------------------------------
# Interruptor, ano vigente e carência
# ---------------------------------------------------------------------------------------------------------------


def _config() -> dict[str, Any]:
    cfg = get_cfg(CHAVE_CONFIG, {})
    return cast("dict[str, Any]", cfg) if isinstance(cfg, dict) else {}


def interruptor_ligado() -> bool:
    """Os dois níveis ligados. Com o mestre desligado, nem o `Config` é consultado."""
    return bool(settings.VIRADA_DE_ANO_ATIVA) and _config().get("ativo") is True


def ano_vigente() -> int:
    """O ano de hoje em Fortaleza. O ano fixado do `Config` o troca, mas só com o mecanismo ligado."""
    if interruptor_ligado():
        fixado = _config().get("ano_fixado")
        if type(fixado) is int:  # não `isinstance`: `True` também é `int`
            return fixado
    return timezone.localdate(timezone=FORTALEZA).year


def _carencia(ano: int) -> bool:
    return timezone.localdate(timezone=FORTALEZA) <= date(ano, 1, 31)


def carencia_ativa() -> bool:
    """Hoje (Fortaleza) até 31/01 do ano vigente, inclusive: o ano anterior ainda vale como vigente para todos."""
    return _carencia(ano_vigente())


# ---------------------------------------------------------------------------------------------------------------
# Quem é de qual classe
# ---------------------------------------------------------------------------------------------------------------


def _autenticado(user: UsuarioOuNulo) -> bool:
    return bool(user and user.is_authenticated)


def ve_historico(user: UsuarioOuNulo) -> bool:
    """Lê e escreve em tudo: mecanismo desligado, superusuário ou capacidade de administração do DAT."""
    if not _autenticado(user):
        return False
    return not interruptor_ligado() or user_has_any_perm(user, CAPACIDADE_DO_HISTORICO)


def ve_liberacao(user: UsuarioOuNulo) -> bool:
    """O Controle: vínculo vigente na gerência ativa `CONTROLE`, por lotação (nunca por grupo).

    Só lê, e só o que o DAT liberou. O gerente da Superintendência, que aprova, fica de fora. Entram EQUIPE e GERENTE,
    os papéis que recebem o pacote da gerência (`PAPEIS_COM_PACOTE`).
    """
    if not _autenticado(user) or not interruptor_ligado():
        return False
    return (
        EquipeGerencia.vigentes_em()
        .filter(
            usuario=user,
            papel__in=PAPEIS_COM_PACOTE,
            gerencia__nome=GERENCIA_DO_CONTROLE,
            gerencia__ativo=True,
        )
        .exists()
    )


def _classe(user: UsuarioOuNulo) -> _Classe:
    if not interruptor_ligado():
        return _Classe.HISTORICO  # desligado, ninguém é filtrado (nem anônimo): todo Q volta vazio
    if ve_historico(user):
        return _Classe.HISTORICO
    if ve_liberacao(user):
        return _Classe.LIBERACAO
    return _Classe.NENHUMA


def _liberacoes() -> _Liberacoes:
    """As liberações ATIVAS (as retiradas ficam como registro e não contam). Poucas dezenas de linhas, no máximo."""
    anos: set[int] = set()
    meses: set[tuple[int, int]] = set()
    for ano, mes in LiberacaoHistorico.objects.filter(revogado_em__isnull=True).values_list("ano", "mes"):
        if mes is None:
            anos.add(ano)
        else:
            meses.add((ano, mes))
    return _Liberacoes(frozenset(anos), frozenset(meses))


# ---------------------------------------------------------------------------------------------------------------
# Os Q de visibilidade. Quem vê o histórico (e o mecanismo desligado) recebe `Q()`, que não filtra nada.
# ---------------------------------------------------------------------------------------------------------------


def _como_datetime(dia: date) -> datetime:
    """Meia-noite de `dia` em Fortaleza: o intervalo vale pelo índice e não depende do fuso ativo na consulta."""
    return datetime(dia.year, dia.month, dia.day, tzinfo=FORTALEZA)


def _como_data(dia: date) -> date:
    return dia


def _primeiro_ano_visivel(ano_vigente_: int) -> int:
    """`>=` e não `==`: o ano seguinte nunca some. Na carência, o ano anterior também vale."""
    return ano_vigente_ - 1 if _carencia(ano_vigente_) else ano_vigente_


def _q_por_data(user: UsuarioOuNulo, campo_inicio: str, campo_fim: str | None, converter: Callable[[date], Any]) -> Q:
    classe = _classe(user)
    if classe is _Classe.HISTORICO:
        return Q()
    primeiro = _primeiro_ano_visivel(ano_vigente())
    q = Q(**{f"{campo_inicio}__gte": converter(date(primeiro, 1, 1))})
    if campo_fim is not None:
        # Cláusula estreita de quem cruza a virada: começa em 31/12 do ano anterior ao primeiro ano visível e termina
        # em 01/01 dele ou depois. Na carência o ano anterior é tratado como vigente, então o "ano novo" é o dele.
        q |= Q(
            **{
                f"{campo_inicio}__gte": converter(date(primeiro - 1, 12, 31)),
                f"{campo_inicio}__lt": converter(date(primeiro, 1, 1)),
                f"{campo_fim}__gte": converter(date(primeiro, 1, 1)),
            }
        )
    if classe is _Classe.LIBERACAO:
        liberacoes = _liberacoes()
        janelas = [(date(a, 1, 1), date(a + 1, 1, 1)) for a in liberacoes.anos]
        janelas += [(date(a, m, 1), date(a + (m == 12), m % 12 + 1, 1)) for a, m in liberacoes.meses]
        for de, ate in janelas:
            q |= Q(**{f"{campo_inicio}__gte": converter(de), f"{campo_inicio}__lt": converter(ate)})
    return q


def q_visivel_datado(user: UsuarioOuNulo, campo_inicio: str, campo_fim: str | None = None) -> Q:
    """Para `DateTimeField` (evento, bloqueio): o ano é o do início, no calendário de Fortaleza.

    Com `campo_fim`, soma a cláusula de quem cruza a virada. O mês liberado é o mês do início.
    """
    return _q_por_data(user, campo_inicio, campo_fim, _como_datetime)


def q_visivel_data(user: UsuarioOuNulo, campo_inicio: str, campo_fim: str | None = None) -> Q:
    """Para `DateField` (deslocamento, demanda): comparação por data simples, sem fuso."""
    return _q_por_data(user, campo_inicio, campo_fim, _como_data)


def q_visivel_ano(user: UsuarioOuNulo, campo: str) -> Q:
    """Para os dados que só têm o ano (compra, registro, cadastro, ação, plano, ciclo). `ano` nulo é sempre visível.

    Só o ano INTEIRO liberado alcança estes dados: liberar um mês não mostra nenhuma compra, plano ou ação.
    """
    classe = _classe(user)
    if classe is _Classe.HISTORICO:
        return Q()
    q = Q(**{f"{campo}__isnull": True}) | Q(**{f"{campo}__gte": _primeiro_ano_visivel(ano_vigente())})
    if classe is _Classe.LIBERACAO:
        anos = _liberacoes().anos
        if anos:
            q |= Q(**{f"{campo}__in": anos})
    return q


def q_visivel_demanda(user: UsuarioOuNulo) -> Q:
    """Demanda do Relacionamento: a data do contato, e a demanda aberta (não concluída) continua visível."""
    q = q_visivel_data(user, "data_contato")
    return q if not q else q | ~Q(situacao=Demanda.Situacao.CONCLUIDA)


def q_visivel_solicitacao(user: UsuarioOuNulo) -> Q:
    """Evento: o dia do início (Fortaleza) e a cláusula da virada. Sem exceção para o pendente de aprovação."""
    return q_visivel_datado(user, "inicio", "fim")
