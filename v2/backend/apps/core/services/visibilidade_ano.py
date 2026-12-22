"""
AS v2 — Visibilidade por ano (virada de ano, PR 1 de 7). Nasce DESLIGADA e não está ligada a nenhuma view.

Nada é apagado: o mecanismo só decide o que cada pessoa enxerga. Cada dado tem um ano de referência (o dia do início
para evento, bloqueio e deslocamento; `ano_uso` na compra; o campo `ano` nos registros, cadastros, ações, planos e
ciclos). Quem não é do histórico vê o ano vigente e os seguintes e, até a data de corte, o ano anterior (carência). A data
de corte é o primeiro dia em que o ano anterior some: padrão 01/02 do ano vigente, e o campo `corte` do `Config` a troca.

Quem lê o quê (as classes são exclusivas, e a primeira que valer ganha: HISTÓRICO antes de LIBERAÇÃO):
- HISTÓRICO: o superusuário e quem tem a capacidade `manage_admin_registries` (o DAT). Lê e escreve em tudo. Quem é
  do Controle e também tem a capacidade (ou o superusuário lotado no Controle) fica aqui, e continua escrevendo.
- LIBERAÇÃO: o Controle, por lotação (vínculo EQUIPE ou GERENTE vigente na gerência ativa `CONTROLE`; nunca por grupo).
  Além do corrente, lê só o que o DAT liberou (`LiberacaoHistorico`), e só para leitura.
- NENHUMA: todos os outros.

"Capacidade, nunca grupo" vale com `RBAC_FONTE=lotacao` (o padrão): o grupo é etiqueta e só a lotação dá o poder.
Com `RBAC_FONTE=uniao` (a volta de emergência) os grupos também dão capacidade, então quem tiver o grupo do DAT passa
a ver (e a escrever em) o histórico. A classe LIBERAÇÃO é sempre por lotação, nos dois modos.

Mecanismo desligado: `_classe` devolve HISTÓRICO para todos, o anônimo e o nulo incluídos, e nenhum `Q` filtra (quem
barra quem não entrou é a view). Já `ve_historico` e `ve_liberacao` respondem só por usuário autenticado: para o
anônimo e o nulo as duas são sempre falsas. `historico_so_leitura` é falso para todos.

Interruptor em dois níveis, os dois precisam estar ligados: a variável de ambiente `VIRADA_DE_ANO_ATIVA`
(`settings.VIRADA_DE_ANO_ATIVA`, padrão desligada, lida na hora da chamada) e o campo `ativo` do `Config`
`virada_de_ano` (`{"ativo": bool, "ano_fixado": int | None, "corte": "AAAA-MM-DD" | None}`). Desligado, `ano_fixado` e
`corte` também não valem e todo `Q` é o `casa_tudo()`, que não filtra nada.

Sobre o `Config` (`get_cfg` ordena por `-effective_at`, e no Postgres o NULL vem primeiro no decrescente): gravar
SEMPRE UMA linha só para esta chave (`update_or_create`) e com `effective_at` preenchido; nunca agendar por ele nem
duplicar a linha. Com uma linha só a ordem não importa; com duas, a de `effective_at` vazio passaria na frente.

Todo `Q` de visibilidade tem a versão `com_liberacao=False` (as condições 1, 2 e 3 do desenho: sem o que o DAT liberou),
que diz se um dado é histórico na hora de recusar uma escrita. `Q()` vazio NÃO serve como "não filtra": `Q() | Q(x)`
descarta o vazio, e `Q(usuario=u) | q_visivel(...)` viraria só `Q(usuario=u)` para o DAT. `casa_tudo()` sobrevive ao OR
e à negação.

Regra de ouro: o filtro NUNCA entra no `Manager`. Choque de horário, regra da compra, aprovação, importador, ponte,
Google e Celery leem todos os anos. Quem lê para pessoas aplica o `Q` explicitamente. A guarda estrutural é o script
`scripts/check_visibilidade_ano.py` (e `tests/test_visibilidade_ano_guarda.py`, que a prova).

Spec: `docs/specs/backend/virada-de-ano.spec.md`.
"""

from __future__ import annotations

import hashlib
import logging
import re
from datetime import date, datetime
from enum import Enum
from functools import lru_cache
from typing import Any, NamedTuple, cast
from zoneinfo import ZoneInfo

from django.conf import settings
from django.contrib.auth.models import AbstractBaseUser, AnonymousUser
from django.db.models import Q
from django.utils import timezone

from apps.core.models import Demanda, EquipeGerencia, LiberacaoHistorico
from apps.core.models.liberacao_historico import ANO_MAXIMO, ANO_MINIMO
from apps.core.rbac.helpers import user_has_any_perm
from apps.core.services.config_service import get_cfg
from apps.core.services.rbac_pacotes import PAPEIS_COM_PACOTE

logger = logging.getLogger(__name__)

FORTALEZA = ZoneInfo("America/Fortaleza")
CHAVE_CONFIG = "virada_de_ano"
# Data de corte quando o `Config` não traz uma válida para o ano: 01/02 (mês, dia). Até 31/01 o ano anterior ainda vale.
CORTE_PADRAO = (2, 1)
_FORMATO_DO_CORTE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
# Quem lê e escreve no histórico: a capacidade de administração do DAT, não o grupo.
CAPACIDADE_DO_HISTORICO = "manage_admin_registries"
# `Gerencia.nome` do Controle (a chave técnica, a mesma de `PERFIL_PERMITIDO` e `GERENCIAS_QUE_APROVAM`).
GERENCIA_DO_CONTROLE = "CONTROLE"

type UsuarioOuNulo = AbstractBaseUser | AnonymousUser | None


class _Classe(Enum):
    HISTORICO = "historico"
    LIBERACAO = "liberacao"
    NENHUMA = "nenhuma"


class Liberacoes(NamedTuple):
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


@lru_cache(maxsize=8)
def _avisar_ano_fixado_invalido(valor: str) -> None:
    """Um aviso por valor e por processo: `ano_vigente()` roda em toda leitura e inundaria o log."""
    logger.warning(
        "virada_de_ano: ano_fixado=%s ignorado (inteiro de %s a %s); vale o ano do calendário",
        valor,
        ANO_MINIMO,
        ANO_MAXIMO,
    )


def _descrever(fixado: Any) -> str:
    """O que vai para o log: o número, se for um inteiro de tamanho normal, senão só o TIPO. O `Config` é texto livre
    e o aviso nunca repete o que alguém digitou nele (pode ser nome, e-mail)."""
    return str(fixado) if type(fixado) is int and abs(fixado) < 10**9 else type(fixado).__name__


def ano_vigente() -> int:
    """O ano de hoje em Fortaleza. O ano fixado do `Config` o troca, mas só com o mecanismo ligado.

    O `Config` é JSON livre: um ano fixado que não seja inteiro de 1900 a 2200 não derruba leitura nenhuma. É ignorado
    (vale o calendário) e fica um aviso no log.
    """
    if interruptor_ligado():
        fixado = _config().get("ano_fixado")
        if fixado is not None:
            if type(fixado) is int and ANO_MINIMO <= fixado <= ANO_MAXIMO:  # não `isinstance`: `True` também é `int`
                return fixado
            _avisar_ano_fixado_invalido(_descrever(fixado))
    return timezone.localdate(timezone=FORTALEZA).year


@lru_cache(maxsize=8)
def _avisar_corte_invalido(tipo: str) -> None:
    """Um aviso por tipo e por processo (como o do ano fixado). Só o TIPO: o `Config` é texto livre e o log nunca
    repete o que alguém digitou nele."""
    logger.warning("virada_de_ano: corte do tipo %s ignorado (esperado AAAA-MM-DD); vale 01/02 do ano vigente", tipo)


def _corte_do_config() -> date | None:
    """O `corte` do `Config` como data, só com o mecanismo ligado. Ausente ou nulo: `None`, sem aviso. Torto (tipo
    errado, formato fora de `AAAA-MM-DD`, dia que não existe): `None` e um aviso."""
    if not interruptor_ligado():
        return None
    bruto = _config().get("corte")
    if bruto is None:
        return None
    if type(bruto) is str and _FORMATO_DO_CORTE.fullmatch(bruto):
        try:
            return date.fromisoformat(bruto)
        except ValueError:
            pass
    _avisar_corte_invalido(type(bruto).__name__)
    return None


def _corte(ano: int) -> date:
    """O primeiro dia em que o ano anterior a `ano` some. O `corte` do `Config` só vale no ano em que cai (um valor de
    outro ano, antigo ou ainda por vir, não muda este ano); fora isso vale o padrão, 01/02 de `ano`."""
    configurado = _corte_do_config()
    if configurado is not None and configurado.year == ano:
        return configurado
    return date(ano, *CORTE_PADRAO)


def _carencia(ano: int) -> bool:
    return timezone.localdate(timezone=FORTALEZA) < _corte(ano)


def data_de_corte() -> date:
    """O dia (Fortaleza) em que o ano anterior some para quem não é do histórico, no ano vigente. Para a tela do PR 6."""
    return _corte(ano_vigente())


def carencia_ativa() -> bool:
    """Hoje (Fortaleza) antes da data de corte: o ano anterior ainda vale como vigente para todos."""
    return _carencia(ano_vigente())


# ---------------------------------------------------------------------------------------------------------------
# Quem é de qual classe
# ---------------------------------------------------------------------------------------------------------------


def _autenticado(user: UsuarioOuNulo) -> bool:
    return bool(user and user.is_authenticated)


def ve_historico(user: UsuarioOuNulo) -> bool:
    """Lê e escreve em tudo: mecanismo desligado, superusuário ou capacidade de administração do DAT.

    Só para usuário autenticado: o anônimo e o nulo nunca são do histórico, nem com o mecanismo desligado.
    """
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
    """HISTÓRICO antes de LIBERAÇÃO: quem é do Controle e também do DAT (ou superusuário) continua escrevendo."""
    if not interruptor_ligado():
        return _Classe.HISTORICO  # desligado, ninguém é filtrado, nem o anônimo e o nulo: todo Q casa tudo
    if ve_historico(user):
        return _Classe.HISTORICO
    if ve_liberacao(user):
        return _Classe.LIBERACAO
    return _Classe.NENHUMA


def liberacoes() -> Liberacoes:
    """As liberações ATIVAS (as retiradas ficam como registro e não contam). Poucas dezenas de linhas, no máximo.

    Uma consulta por chamada, sem cache. Só a classe LIBERAÇÃO a usa para montar o `Q`; a tela de liberação (PR 6) a lê
    para mostrar o estado.
    """
    anos: set[int] = set()
    meses: set[tuple[int, int]] = set()
    for ano, mes in LiberacaoHistorico.objects.filter(revogado_em__isnull=True).values_list("ano", "mes"):
        if mes is None:
            anos.add(ano)
        else:
            meses.add((ano, mes))
    return Liberacoes(frozenset(anos), frozenset(meses))


def impressao_visibilidade(user: UsuarioOuNulo) -> str:
    """Identificador estável do que o usuário vê, para a chave de cache da Grade (PR 3).

    Classe, ano vigente, carência e, para a classe LIBERAÇÃO, um resumo das liberações ativas. Dois usuários com a mesma
    impressão veem o mesmo recorte do tempo. Determinística entre processos (nada de `hash()`, que muda por processo).
    """
    classe = _classe(user)
    partes = [classe.value, str(ano_vigente()), "carencia" if carencia_ativa() else "fechado"]
    if classe is _Classe.LIBERACAO:
        lib = liberacoes()
        ativas = [f"{ano}" for ano in sorted(lib.anos)] + [f"{ano}-{mes:02d}" for ano, mes in sorted(lib.meses)]
        partes.append(hashlib.sha256(",".join(ativas).encode()).hexdigest()[:12])
    return ":".join(partes)


# ---------------------------------------------------------------------------------------------------------------
# Os Q de visibilidade. Quem vê o histórico (e o mecanismo desligado) recebe `casa_tudo()`.
# ---------------------------------------------------------------------------------------------------------------


def casa_tudo() -> Q:
    """O `Q` que não filtra e sobrevive a OR e a negação (um `Q()` vazio não sobrevive; ver o módulo).

    `~Q(pk__in=[])`: o Django compila `pk IN ()` como "nada" e a negação como "tudo", e um OR com "tudo" tira o `WHERE`.
    Feito a cada chamada: o `Q` é mutável e uma constante de módulo seria compartilhada.
    """
    return ~Q(pk__in=[])


def _ponto(dia: date, com_hora: bool) -> date | datetime:
    """Meia-noite de `dia` em Fortaleza (`DateTimeField`: vale pelo índice, sem depender do fuso ativo) ou a própria data."""
    return datetime(dia.year, dia.month, dia.day, tzinfo=FORTALEZA) if com_hora else dia


def _primeiro_ano_visivel(ano_vigente_: int) -> int:
    """`>=` e não `==`: o ano seguinte nunca some. Na carência, o ano anterior também vale."""
    return ano_vigente_ - 1 if _carencia(ano_vigente_) else ano_vigente_


def _q_por_data(
    user: UsuarioOuNulo, campo_inicio: str, campo_fim: str | None, *, com_hora: bool, com_liberacao: bool
) -> Q:
    classe = _classe(user)
    if classe is _Classe.HISTORICO:
        return casa_tudo()
    primeiro = _primeiro_ano_visivel(ano_vigente())
    q = Q(**{f"{campo_inicio}__gte": _ponto(date(primeiro, 1, 1), com_hora)})
    if campo_fim is not None:
        # Cláusula estreita de quem cruza a virada: começa em 31/12 do ano anterior ao primeiro ano visível e termina
        # em 01/01 dele ou depois. Sem teto no início: o que começa em 01/01 ou depois já entrou pelo ramo de cima.
        # Na carência o ano anterior é tratado como vigente, então o "ano novo" é o dele.
        q |= Q(
            **{
                f"{campo_inicio}__gte": _ponto(date(primeiro - 1, 12, 31), com_hora),
                f"{campo_fim}__gte": _ponto(date(primeiro, 1, 1), com_hora),
            }
        )
    if classe is _Classe.LIBERACAO and com_liberacao:
        lib = liberacoes()
        janelas = [(date(a, 1, 1), date(a + 1, 1, 1)) for a in lib.anos]
        janelas += [(date(a, m, 1), date(a + (m == 12), m % 12 + 1, 1)) for a, m in lib.meses]
        for de, ate in janelas:
            q |= Q(**{f"{campo_inicio}__gte": _ponto(de, com_hora), f"{campo_inicio}__lt": _ponto(ate, com_hora)})
    return q


def q_visivel_datado(
    user: UsuarioOuNulo, campo_inicio: str, campo_fim: str | None = None, *, com_liberacao: bool = True
) -> Q:
    """Para `DateTimeField` (evento, bloqueio): o ano é o do início, no calendário de Fortaleza.

    Com `campo_fim`, soma a cláusula de quem cruza a virada. O mês liberado é o mês do início. `com_liberacao=False`
    devolve só as condições 1, 2 e 3 (o que é corrente), sem o que o DAT liberou.
    """
    return _q_por_data(user, campo_inicio, campo_fim, com_hora=True, com_liberacao=com_liberacao)


def q_visivel_data(
    user: UsuarioOuNulo, campo_inicio: str, campo_fim: str | None = None, *, com_liberacao: bool = True
) -> Q:
    """Para `DateField` (deslocamento, demanda): comparação por data simples, sem fuso."""
    return _q_por_data(user, campo_inicio, campo_fim, com_hora=False, com_liberacao=com_liberacao)


def q_visivel_ano(user: UsuarioOuNulo, campo: str, *, com_liberacao: bool = True) -> Q:
    """Para os dados que só têm o ano (compra, registro, cadastro, ação, plano, ciclo). `ano` nulo é sempre visível.

    Só o ano INTEIRO liberado alcança estes dados: liberar um mês não mostra nenhuma compra, plano ou ação.
    """
    classe = _classe(user)
    if classe is _Classe.HISTORICO:
        return casa_tudo()
    q = Q(**{f"{campo}__isnull": True}) | Q(**{f"{campo}__gte": _primeiro_ano_visivel(ano_vigente())})
    if classe is _Classe.LIBERACAO and com_liberacao:
        anos = liberacoes().anos
        if anos:
            q |= Q(**{f"{campo}__in": anos})
    return q


def q_visivel_demanda(user: UsuarioOuNulo, *, com_liberacao: bool = True) -> Q:
    """Demanda do Relacionamento: a data do contato, e a demanda aberta (não concluída) continua visível."""
    return q_visivel_data(user, "data_contato", com_liberacao=com_liberacao) | ~Q(situacao=Demanda.Situacao.CONCLUIDA)


def q_visivel_solicitacao(user: UsuarioOuNulo, *, com_liberacao: bool = True) -> Q:
    """Evento: o dia do início (Fortaleza) e a cláusula da virada. Sem exceção para o pendente de aprovação."""
    return q_visivel_datado(user, "inicio", "fim", com_liberacao=com_liberacao)


# ---------------------------------------------------------------------------------------------------------------
# Escrita: o predicado único
# ---------------------------------------------------------------------------------------------------------------


def _dia(momento: date | datetime) -> date:
    """O dia no calendário de Fortaleza (o `datetime` sem fuso já é tratado como de Fortaleza)."""
    if isinstance(momento, datetime):
        return (momento.astimezone(FORTALEZA) if momento.tzinfo else momento).date()
    return momento


def historico_so_leitura(
    user: UsuarioOuNulo,
    referencia: date | datetime | int | None,
    fim: date | datetime | None = None,
    *,
    aberta: bool = False,
) -> bool:
    """Verdadeiro quando o usuário NÃO pode escrever neste dado: ele é histórico e o usuário não é da classe HISTÓRICO.

    `referencia` é o dado de referência do `Q` correspondente, avaliado em Python para valer também para o que ainda
    não foi salvo (criar para dentro do histórico, ou mexer a data de um evento atual para lá; o chamador testa o valor
    de antes e o de depois): o ano (`int`: compra, registro, ação, plano, ciclo), o início (`date` ou `datetime`:
    evento, bloqueio, deslocamento, demanda) e, quando a cláusula da virada vale, o `fim`. `None` (ano nulo) nunca é
    histórico, e `aberta=True` é a demanda aberta (condição 3). É a versão em Python de `q_visivel_*(com_liberacao=False)`,
    e o teste de paridade trava as duas juntas.

    Só diz se pode escrever. Quem responde 404 ou 403 é a view: o `get_queryset` já esconde o dado de quem não o vê
    (404), e quem o vê só por liberação (classe LIBERAÇÃO) leva o 403 "somente leitura". Na criação, que não tem objeto
    a achar, o chamador devolve erro de validação. Superusuário e DAT (e o mecanismo desligado) nunca são recusados.
    """
    if _classe(user) is _Classe.HISTORICO or referencia is None or aberta:
        return False
    primeiro = _primeiro_ano_visivel(ano_vigente())
    if isinstance(referencia, int):
        return referencia < primeiro
    inicio = _dia(referencia)
    if inicio >= date(primeiro, 1, 1):
        return False
    cruza_a_virada = fim is not None and inicio >= date(primeiro - 1, 12, 31) and _dia(fim) >= date(primeiro, 1, 1)
    return not cruza_a_virada
