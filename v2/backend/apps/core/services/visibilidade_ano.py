"""
AS v2 — Visibilidade por ano (virada de ano, PR 1 de 7). Nasce DESLIGADA e não está ligada a nenhuma view.

Nada é apagado: o mecanismo só decide o que cada pessoa enxerga. Cada dado tem um ano de referência (o dia do início
para evento, bloqueio e deslocamento; `ano_uso` na compra; o campo `ano` nos registros, cadastros, ações, planos e
ciclos). Quem não é do histórico vê o ano vigente e os seguintes e, até a data de corte, o ano anterior (carência). A data
de corte é o primeiro dia em que o ano anterior some: padrão 01/02 do ano vigente, e o campo `corte` do `Config` a troca.

Quem lê o quê (decisão de Matheus, 22/12/2026, depois das 17h: ninguém vê o histórico por liberação, nem o Controle; e
de 23/12/2026: o histórico fica escondido de TODOS, a chave de reserva o reabre):
- Com a CHAVE DE RESERVA desligada (o padrão: o campo `historico_liberada` do `Config` ausente ou diferente de `True`):
  ninguém é do histórico, nem o superusuário nem o DAT. O histórico segue guardado no banco, só não aparece nem se grava.
- Com a chave LIGADA (só a pedido de Matheus): o HISTÓRICO é só do superusuário e de quem tem a capacidade
  `manage_admin_registries` (o DAT), que leem e escrevem em tudo.
- Todos os outros, o Controle inclusive, e todos quando a chave está desligada: só o corrente (o ano vigente, os seguintes
  e, até a data de corte, o anterior). Não há "liberar mês": quem não é do histórico não vê o histórico, e o id de um
  dado de histórico dá a eles o mesmo 404 de um id que não existe.

Bloqueio e deslocamento (ajustes A, decisão de Matheus de 28/12/2026, opção B): a regra deles NÃO é a do início. O que
COMEÇA em ano de histórico mas AINDA VALE (o fim é do primeiro ano visível em diante) continua visível e gravável
(`q_visivel_vigente`, e `historico_so_leitura(..., vigente=True)` na escrita); só o que já terminou antes é histórico. O
evento segue pelo dia do início.

"Capacidade, nunca grupo" vale com `RBAC_FONTE=lotacao` (o padrão): o grupo é etiqueta e só a lotação dá o poder.
Com `RBAC_FONTE=uniao` (a volta de emergência) os grupos também dão capacidade, então quem tiver o grupo do DAT passa
a ver (e a escrever em) o histórico.

Mecanismo desligado: `_ve_tudo` é verdadeiro para todos, o anônimo e o nulo incluídos, e nenhum `Q` filtra (quem barra
quem não entrou é a view). Já `ve_historico` responde só por usuário autenticado: para o anônimo e o nulo é sempre
falsa. `historico_so_leitura` é falso para todos. A chave de reserva só vale COM o mecanismo ligado: desligado, ela é
ignorada e o `Config` nem é lido a mais por causa dela.

Interruptor em dois níveis, os dois precisam estar ligados: a variável de ambiente `VIRADA_DE_ANO_ATIVA`
(`settings.VIRADA_DE_ANO_ATIVA`, padrão desligada, lida na hora da chamada) e o campo `ativo` do `Config`
`virada_de_ano` (`{"ativo": bool, "ano_fixado": int | None, "corte": "AAAA-MM-DD" | None, "historico_liberada": bool}`).
Desligado, `ano_fixado`, `corte` e `historico_liberada` também não valem e todo `Q` é o `casa_tudo()`, que não filtra nada.

Sobre o `Config` (`get_cfg` ordena por `-effective_at`, e no Postgres o NULL vem primeiro no decrescente): gravar
SEMPRE UMA linha só para esta chave (`update_or_create`) e com `effective_at` preenchido; nunca agendar por ele nem
duplicar a linha. Com uma linha só a ordem não importa; com duas, a de `effective_at` vazio passaria na frente.

`Q()` vazio NÃO serve como "não filtra": `Q() | Q(x)` descarta o vazio, e `Q(usuario=u) | q_visivel(...)` viraria só
`Q(usuario=u)` para o DAT. `casa_tudo()` sobrevive ao OR e à negação.

Regra de ouro: o filtro NUNCA entra no `Manager`. Choque de horário, regra da compra, aprovação, importador, ponte,
Google e Celery leem todos os anos. Quem lê para pessoas aplica o `Q` explicitamente. A guarda estrutural é o script
`scripts/check_visibilidade_ano.py` (e `tests/test_visibilidade_ano_guarda.py`, que a prova).

Spec: `docs/specs/backend/virada-de-ano.spec.md`.
"""

from __future__ import annotations

import calendar
import logging
import re
from collections.abc import Callable
from datetime import date, datetime
from functools import lru_cache
from typing import Any, NamedTuple, cast
from zoneinfo import ZoneInfo

from django.conf import settings
from django.contrib.auth.models import AbstractBaseUser, AnonymousUser
from django.db.models import Q
from django.utils import timezone

from apps.core.models import Demanda
from apps.core.rbac.helpers import user_has_any_perm
from apps.core.services.config_service import get_cfg

logger = logging.getLogger(__name__)

FORTALEZA = ZoneInfo("America/Fortaleza")
CHAVE_CONFIG = "virada_de_ano"
# Data de corte quando o `Config` não traz uma válida para o ano: 01/02 (mês, dia). Até 31/01 o ano anterior ainda vale.
CORTE_PADRAO = (2, 1)
# Faixa do ano fixado no `Config`: fora dela `date(ano + 1, 1, 1)` estoura numa leitura qualquer.
ANO_MINIMO = 1900
ANO_MAXIMO = 2200
_FORMATO_DO_CORTE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
# Quem lê e escreve no histórico, com a chave de reserva ligada: a capacidade de administração do DAT, não o grupo.
CAPACIDADE_DO_HISTORICO = "manage_admin_registries"
# A chave de reserva do histórico, no `Config` `virada_de_ano`: ausente ou diferente de `True` = desligada (o histórico fica
# escondido de todos). Só quem tem gravação em produção (e o OK de Matheus), ou a rota do superusuário do PR 6, a liga.
CHAVE_DO_HISTORICO = "historico_liberada"

type UsuarioOuNulo = AbstractBaseUser | AnonymousUser | None


# ---------------------------------------------------------------------------------------------------------------
# Interruptor, ano vigente e carência
# ---------------------------------------------------------------------------------------------------------------


def _config() -> dict[str, Any]:
    cfg = get_cfg(CHAVE_CONFIG, {})
    return cast("dict[str, Any]", cfg) if isinstance(cfg, dict) else {}


@lru_cache(maxsize=8)
def _avisar_ativo_invalido(tipo: str) -> None:
    """Um aviso por tipo e por processo (como o do `corte`): `interruptor_ligado()` roda em toda leitura. Só o TIPO: o
    `Config` é texto livre e o log nunca repete o que alguém digitou nele."""
    logger.warning(
        "virada_de_ano: ativo do tipo %s ignorado (esperado true ou false); o mecanismo fica desligado e todo o histórico aparece",
        tipo,
    )


def interruptor_ligado() -> bool:
    """Os dois níveis ligados. Com o mestre desligado, nem o `Config` é consultado.

    Só o booleano `True` em `ativo` liga. `ativo` presente e de outro tipo (`"true"` entre aspas, `1`, lista, nulo) falha
    ABERTO, como a falta da linha (o mecanismo fica desligado e o histórico aparece a todos), mas deixa um aviso no log;
    ausente não avisa (é o padrão).
    """
    if not settings.VIRADA_DE_ANO_ATIVA:
        return False
    cfg = _config()
    ativo = cfg.get("ativo")
    if "ativo" in cfg and type(ativo) is not bool:
        _avisar_ativo_invalido(type(ativo).__name__)
    return ativo is True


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
# Quem é do histórico
# ---------------------------------------------------------------------------------------------------------------


def _autenticado(user: UsuarioOuNulo) -> bool:
    return bool(user and user.is_authenticated)


def _chave_do_historico_ligada() -> bool:
    """A chave de reserva no `Config`. O `Config` é JSON livre: só o booleano `True` liga (`"sim"`, `1`, lista, nulo e
    ausente são desligada) e nenhum valor derruba uma leitura. Só chamar com o interruptor ligado (o `Config` já foi lido).
    """
    return _config().get(CHAVE_DO_HISTORICO) is True


def ve_historico(user: UsuarioOuNulo) -> bool:
    """Lê e escreve em tudo: mecanismo desligado, ou (chave de reserva ligada E superusuário ou capacidade do DAT).

    Com o mecanismo ligado e a chave desligada (o padrão) ninguém é do histórico, nem o superusuário nem o DAT: o histórico
    fica escondido de todos. Só para usuário autenticado: o anônimo e o nulo nunca são do histórico, nem com o mecanismo
    desligado. A chave só vale com o mecanismo ligado: desligado, ela é ignorada (e nem é lida).
    """
    if not _autenticado(user):
        return False
    if not interruptor_ligado():
        return True
    return _chave_do_historico_ligada() and user_has_any_perm(user, CAPACIDADE_DO_HISTORICO)


def _ve_tudo(user: UsuarioOuNulo) -> bool:
    """Mecanismo desligado (ninguém é filtrado, nem o anônimo e o nulo: todo Q casa tudo) ou do histórico."""
    return not interruptor_ligado() or ve_historico(user)


def impressao_visibilidade(user: UsuarioOuNulo) -> str:
    """Identificador estável do que o usuário vê, para a chave de cache da Grade (PR 3).

    Classe (vê tudo ou só o corrente), ano vigente e carência. Dois usuários com a mesma impressão veem o mesmo recorte do
    tempo. Determinística entre processos (nada de `hash()`, que muda por processo). A chave de reserva entra pela classe
    (`_ve_tudo`): com ela desligada o superusuário e o DAT têm a impressão `corrente`, a de qualquer usuário, e virar a chave
    muda a impressão deles na hora, então a grade guardada para uma visão nunca é servida à outra.
    """
    classe = "historico" if _ve_tudo(user) else "corrente"
    return ":".join([classe, str(ano_vigente()), "carencia" if carencia_ativa() else "fechado"])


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


def _q_por_data(user: UsuarioOuNulo, campo_inicio: str, campo_fim: str | None, *, com_hora: bool) -> Q:
    if _ve_tudo(user):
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
    return q


def q_visivel_datado(user: UsuarioOuNulo, campo_inicio: str, campo_fim: str | None = None) -> Q:
    """Para `DateTimeField` do EVENTO (e das leituras por participação nele): o ano é o do início, no calendário de Fortaleza.
    O bloqueio (`DateTimeField`) NÃO usa este: segue `q_visivel_vigente`.

    Com `campo_fim`, soma a cláusula de quem cruza a virada.
    """
    return _q_por_data(user, campo_inicio, campo_fim, com_hora=True)


def q_visivel_data(user: UsuarioOuNulo, campo_inicio: str, campo_fim: str | None = None) -> Q:
    """Para `DateField` da demanda: comparação por data simples, sem fuso. O deslocamento (`DateField`) NÃO usa este: segue
    `q_visivel_vigente`."""
    return _q_por_data(user, campo_inicio, campo_fim, com_hora=False)


def q_visivel_vigente(user: UsuarioOuNulo, campo_inicio: str, campo_fim: str, *, com_hora: bool) -> Q:
    """Para o bloqueio (`DateTimeField`, `com_hora=True`) e o deslocamento (`DateField`, `com_hora=False`) que AINDA VALEM
    (R2 do #2501, decisão de Matheus de 28/12/2026, opção B): visível enquanto o FIM for do primeiro ano visível em diante.

    A licença de 15/12/2026 a 31/03/2027 continua visível (e encurtável) depois do corte; só o que já terminou antes do
    primeiro dia do primeiro ano visível (meia-noite de Fortaleza, inclusive) é histórico. O que COMEÇA no primeiro ano
    visível em diante também vale (o `inicio`: o fim vem depois dele, mas o deslocamento não tem essa trava no banco, e a
    linha torta que um importador grave segue o início, como antes). É sempre um SUPERCONJUNTO do `q_visivel_datado` e do
    `q_visivel_data` (a cláusula da virada cabe aqui). O EVENTO não usa esta regra: segue o dia do início. `com_hora` é
    obrigatório de propósito: o tipo do campo decide como comparar.
    """
    if _ve_tudo(user):
        return casa_tudo()
    primeiro = _ponto(date(_primeiro_ano_visivel(ano_vigente()), 1, 1), com_hora)
    return Q(**{f"{campo_inicio}__gte": primeiro}) | Q(**{f"{campo_fim}__gte": primeiro})


def q_visivel_ano(user: UsuarioOuNulo, campo: str) -> Q:
    """Para os dados que só têm o ano (compra, registro, cadastro, ação, plano, ciclo). `ano` nulo é sempre visível."""
    if _ve_tudo(user):
        return casa_tudo()
    return Q(**{f"{campo}__isnull": True}) | Q(**{f"{campo}__gte": _primeiro_ano_visivel(ano_vigente())})


def q_visivel_demanda(user: UsuarioOuNulo) -> Q:
    """Demanda do Relacionamento: a data do contato, e a demanda aberta (não concluída) continua visível."""
    return q_visivel_data(user, "data_contato") | ~Q(situacao=Demanda.Situacao.CONCLUIDA)


def q_visivel_solicitacao(user: UsuarioOuNulo) -> Q:
    """Evento: o dia do início (Fortaleza) e a cláusula da virada. Sem exceção para o pendente de aprovação."""
    return q_visivel_datado(user, "inicio", "fim")


class Janela(NamedTuple):
    """As duas datas do `Q` de data de quem não vê tudo: `primeiro` (01/01 do primeiro ano visível) e `clausula` (31/12
    do ano anterior a ele, de onde começa a cláusula da virada do EVENTO; a trilha do bloqueio e do deslocamento usa só
    `primeiro`: o fim em `primeiro` em diante é a regra deles)."""

    primeiro: date
    clausula: date


def janela_visivel(user: UsuarioOuNulo) -> Janela | None:
    """A janela do `q_visivel_datado` e do `q_visivel_data` de `user`, ou `None` para quem vê tudo (histórico ou desligado).

    Existe para o escopo que compara a data como TEXTO dentro do retrato JSON da trilha (`scope_auditoria`): as duas datas
    vêm da mesma conta do `Q` (`_primeiro_ano_visivel`), nunca de uma segunda cópia da regra.
    """
    if _ve_tudo(user):
        return None
    primeiro = _primeiro_ano_visivel(ano_vigente())
    return Janela(primeiro=date(primeiro, 1, 1), clausula=date(primeiro - 1, 12, 31))


def mes_visivel(user: UsuarioOuNulo, ano: int, mes: int) -> bool:
    """O mês (`ano`, `mes`) é de quem vê? Para a Grade: o mês que acaba antes do primeiro dia visível é histórico.

    Só olha o mês consultado, não as linhas dele: cada linha ainda passa pelo `Q` dela. Quem vê tudo e o mecanismo
    desligado abrem qualquer mês.
    """
    janela = janela_visivel(user)
    if janela is None:
        return True
    return date(ano, mes, calendar.monthrange(ano, mes)[1]) >= janela.primeiro


# ---------------------------------------------------------------------------------------------------------------
# Escrita: o predicado único
# ---------------------------------------------------------------------------------------------------------------


def _dia(momento: date | datetime) -> date:
    """O dia no calendário de Fortaleza (o `datetime` sem fuso já é tratado como de Fortaleza)."""
    if isinstance(momento, datetime):
        return (momento.astimezone(FORTALEZA) if momento.tzinfo else momento).date()
    return momento


def inicio_abaixo_do_piso(user: UsuarioOuNulo, novo: date | datetime, anterior: date | datetime | None = None) -> bool:
    """O PISO do início do bloqueio e do deslocamento (A2 da revisão do #2509; decisão de Matheus de 29/12/2026).

    A licença que ainda vale (`q_visivel_vigente`) pode começar no histórico, mas não em qualquer ponto dele: quem NÃO é do histórico (e com o
    interruptor ligado) não grava um início anterior a 01/01 do ano anterior ao primeiro ano visível (depois do corte: 01/01 do ano
    passado; na carência, um ano antes ainda). `novo` é o início DEPOIS da mudança; `anterior` é o que a edição já tinha (`None` na
    criação).

    - Criação: `novo` não pode ser anterior ao piso.
    - Edição com o início igual (mesmo dia): nunca é recusada (o corpo inteiro da tela de correção manda o início que já estava).
    - Edição de registro que já começa ANTES do primeiro ano visível: o início só fica igual ou vai para a frente, nunca para trás.
    - Edição de registro que começa no primeiro ano visível em diante: vale o piso.

    Quem é do histórico (a chave de reserva ligada) e o interruptor desligado nunca são recusados. Data que não cabe no calendário é
    recusada (a falta de dado nega).
    """
    if _ve_tudo(user):
        return False
    primeiro = _primeiro_ano_visivel(ano_vigente())
    try:
        novo_dia = _dia(novo)
        if anterior is None:
            return novo_dia < date(primeiro - 1, 1, 1)
        antigo = _dia(anterior)
    except (ValueError, OverflowError):
        return True
    if novo_dia == antigo:
        return False
    if antigo < date(primeiro, 1, 1):
        return novo_dia < antigo
    return novo_dia < date(primeiro - 1, 1, 1)


def historico_so_leitura(
    user: UsuarioOuNulo,
    referencia: date | datetime | int | None,
    fim: date | datetime | None = None,
    *,
    aberta: bool = False,
    vigente: bool = False,
) -> bool:
    """Verdadeiro quando o usuário NÃO pode escrever neste dado: ele é histórico e o usuário não é do histórico.

    `referencia` é o dado de referência do `Q` correspondente, avaliado em Python para valer também para o que ainda
    não foi salvo (criar para dentro do histórico, ou mexer a data de um evento atual para lá; o chamador testa o valor
    de antes e o de depois): o ano (`int`: compra, registro, ação, plano, ciclo), o início (`date` ou `datetime`:
    evento, bloqueio, deslocamento, demanda) e, quando a cláusula da virada vale, o `fim`. `None` (ano nulo) nunca é
    histórico, e `aberta=True` é a demanda aberta (condição 3). É a versão em Python de `q_visivel_*`, e o teste de
    paridade trava as duas juntas. `vigente=True` é a regra do bloqueio e do deslocamento (`q_visivel_vigente`): é histórico
    só o que TERMINOU antes do primeiro ano visível; sem `fim` vale o início. O evento nunca a usa.

    Só diz se pode escrever. Quem responde é a view: o `get_queryset` já esconde o dado de quem não o vê (404, o mesmo
    de um id que não existe). Na criação, que não tem objeto a achar, o chamador devolve erro de validação, e na escrita
    sob trava, sobre a linha relida, a view devolve o mesmo 404. Quem é do histórico (o superusuário e o DAT, com a chave de
    reserva ligada) e o mecanismo desligado nunca são recusados; com a chave desligada, o superusuário e o DAT são recusados
    como qualquer um.
    """
    if _ve_tudo(user) or referencia is None or aberta:
        return False
    return _antes_do_corrente(_primeiro_ano_visivel(ano_vigente()), referencia, fim, vigente=vigente)


def _antes_do_corrente(
    primeiro: int, referencia: date | datetime | int, fim: date | datetime | None, *, vigente: bool = False
) -> bool:
    """A parte pura de `historico_so_leitura`: o dado é anterior ao `primeiro` ano visível e não cruza a virada para ele
    (ou, com `vigente`, não termina nele em diante)."""
    if isinstance(referencia, int):
        return referencia < primeiro
    try:
        inicio = _dia(referencia)
        if inicio >= date(primeiro, 1, 1):
            return False
        if vigente:
            return fim is None or _dia(fim) < date(primeiro, 1, 1)
        cruza_a_virada = fim is not None and inicio >= date(primeiro - 1, 12, 31) and _dia(fim) >= date(primeiro, 1, 1)
    except (ValueError, OverflowError):
        # Data aware nos extremos (ano 0001, ou 9999 com fuso de -12h) estoura em `astimezone`: não dá para provar que o dado
        # é do corrente, e a falta de dado nega. É histórico para quem não é do histórico (a recusa), nunca um 500.
        return True
    return not cruza_a_virada


type _Referencia = date | datetime | int | None


def historico_so_leitura_em_lote(user: UsuarioOuNulo) -> Callable[[_Referencia, date | datetime | None], bool]:
    """`historico_so_leitura(user, referencia, fim)` para quem testa MUITAS linhas de uma vez (o laço da trilha de auditoria).

    O interruptor, o `Config`, o ano vigente, a carência e a capacidade de `user` são lidos UMA vez, aqui; a função devolvida
    só compara datas, sem tocar no cache nem no banco. Vale para a requisição em curso: chame de novo na seguinte.
    Mesma regra, mesma função pura (`_antes_do_corrente`): o teste de paridade trava as duas juntas.
    """
    if _ve_tudo(user):

        def nunca(referencia: _Referencia, fim: date | datetime | None = None) -> bool:
            return False

        return nunca
    primeiro = _primeiro_ano_visivel(ano_vigente())

    def so_leitura(referencia: _Referencia, fim: date | datetime | None = None) -> bool:
        return referencia is not None and _antes_do_corrente(primeiro, referencia, fim)

    return so_leitura
