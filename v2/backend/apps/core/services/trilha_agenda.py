"""
AS v2 — Virada de ano (PR 3, PR 5a e PR 5b de 7): o escopo da trilha de auditoria para as linhas de BLOQUEIO e de DESLOCAMENTO
(`filtrar_linhas_da_agenda`) e para as de COMPRA, REGISTRO, CADASTRO, AÇÃO e PLANO (`filtrar_linhas_do_dat`, depois da seção
da agenda). Desde o PR 5b o `filtrar_linhas_do_dat` leva também as de CICLO e INSTÂNCIA de ação interna e de DEMANDA do
Relacionamento (e os encaminhamentos dela): o nome ficou, a regra é a mesma, e cada modelo tem o seu `Q` de visibilidade.

A linha de bloqueio e a de deslocamento levam a janela do registro (início e fim, e na edição a de antes), o município de
origem e destino, a observação, o IP e o navegador. Quem lê a trilha (o Controle e o DAT) não pode ler por ela o que não lê
na lista: para quem não é do histórico a linha cuja janela é de histórico some (`filtrar_linhas_da_agenda`), com a mesma
regra do `Q` do banco (`visibilidade_ano.q_visivel_vigente`): o dia do início ou do fim (Fortaleza) no primeiro ano visível
em diante. A janela é de histórico só se TERMINOU antes disso (a licença que começou em dezembro e vai até março fica).

A conta é feita NO BANCO, sobre o TEXTO do retrato JSON (`details`), sem trazer linha nenhuma para o Python:

- o número de consultas e o tamanho do SQL não crescem com as linhas (nenhum `IN` com um id por linha, nenhuma consulta a
  mais): é uma condição no `WHERE`, e nenhuma linha vai para o Python. O TEMPO ainda cresce com a varredura da tabela (cerca de
  5 µs por linha de bloqueio ou de deslocamento, medido com dados de fábrica: 100 mil linhas levaram 0,47 s para o Controle e
  0,04 s para o DAT, que não filtra);
- o retrato de uma linha nunca derruba a trilha: texto que não tem a forma de uma data ou de um instante conhecido (data
  impossível como `2027-13-45`, fuso estranho, número, vazio) não casa com nenhuma das formas e a linha é FECHADA (a falta
  de dado nega). Nada é convertido para data no banco, então nenhum valor torto vira erro de SQL;
- o instante vem como as views o gravam (`isoformat()` em Fortaleza) ou como os importadores (em UTC, `+00:00` ou `Z`): cada
  forma é comparada com a meia-noite de Fortaleza no próprio fuso dela. Outro fuso não é lido: a linha é fechada.

Uma linha vale pela janela de DEPOIS e, na edição, pela de ANTES (`antes` no bloqueio, `prev_values` no deslocamento): a
linha que mostra a data de histórico em qualquer das duas some. O superusuário, o DAT e o interruptor desligado recebem a
trilha inteira.

Spec: `docs/specs/backend/virada-de-ano.spec.md`.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from datetime import date, datetime, timezone
from functools import reduce
from operator import or_
from typing import Any, NamedTuple

from django.db.models import Expression, Model, Q, QuerySet, TextField, Value
from django.db.models.fields.json import KeyTextTransform, KeyTransform
from django.db.models.functions import Cast, Coalesce, Collate, Substr
from django.db.models.lookups import GreaterThanOrEqual, Regex

from apps.core.models import (
    AcaoInstancia,
    AuditLog,
    CicloAcoes,
    DATAcao,
    DATCadastro,
    DATCompra,
    DATRegistro,
    Demanda,
    PlanoFormacoes,
)
from apps.core.services.visibilidade_ano import (
    FORTALEZA,
    Janela,
    UsuarioOuNulo,
    janela_visivel,
    q_visivel_ano,
    q_visivel_demanda,
)

MODELO_DO_BLOQUEIO = "AvailabilityBlock"
MODELO_DO_DESLOCAMENTO = "Deslocamento"

# Uma data só (`YYYY-MM-DD`, como o deslocamento grava `start_date` e `end_date`): mês de 01 a 12 e dia de 01 a 31.
_DATA = r"[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])"
# O instante (`isoformat()` de um datetime com fuso), sem o fuso.
_INSTANTE = rf"{_DATA}T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](\.[0-9]{{1,6}})?"


def _texto(chave: str, dentro: str | None = None) -> Expression:
    """`details -> dentro ->> chave`: o valor como texto (NULL se a chave não existe, ou `details` não é um objeto)."""
    return KeyTextTransform(chave, KeyTransform(dentro, "details") if dentro else "details")


def _c(texto: Expression) -> Expression:
    """A comparação de texto em ordem de bytes (`COLLATE "C"`): não depende da ordenação do banco."""
    return Collate(texto, "C")


def _meia_noite_de_fortaleza(dia: date) -> tuple[str, str]:
    """(o fuso de Fortaleza em `dia` como `-03:00`, a meia-noite de `dia` em Fortaleza escrita em UTC sem o fuso)."""
    local = datetime(dia.year, dia.month, dia.day, tzinfo=FORTALEZA)
    fuso = local.strftime("%z")
    return f"{fuso[:3]}:{fuso[3:]}", local.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S")


def _a_partir_de(texto: Expression, dia: date, *, so_data: bool) -> Q:
    """O retrato `texto` é um dia (ou instante) de Fortaleza que não vem antes da meia-noite de `dia`.

    Só conta o que tem a forma esperada; o resto não casa com nada (NULL no `WHERE` é falso) e a linha fica fechada.
    """
    if so_data:
        return Q(Regex(texto, rf"^{_DATA}$"), GreaterThanOrEqual(_c(texto), Value(dia.isoformat())))
    fuso, meia_noite_em_utc = _meia_noite_de_fortaleza(dia)
    em_fortaleza = Q(
        Regex(texto, rf"^{_INSTANTE}{re.escape(fuso)}$"),
        GreaterThanOrEqual(_c(Substr(texto, 1, 10)), Value(dia.isoformat())),
    )
    em_utc = Q(
        Regex(texto, rf"^{_INSTANTE}(\+00:00|Z)$"),
        GreaterThanOrEqual(_c(Substr(texto, 1, 19)), Value(meia_noite_em_utc)),
    )
    return em_fortaleza | em_utc


def _janela_do_corrente(janela: Janela, inicio: Expression, fim: Expression, *, so_data: bool) -> Q:
    """A janela (`inicio`, `fim`) é do corrente: o início OU o fim no primeiro ano visível em diante (o bloqueio e o
    deslocamento que ainda valem, ajustes A, R2). É o `q_visivel_vigente` sobre o texto: nada que o `q_visivel_datado` e o
    `q_visivel_data` deixavam ver (a cláusula da virada cabe no fim) some."""
    return _a_partir_de(inicio, janela.primeiro, so_data=so_data) | _a_partir_de(fim, janela.primeiro, so_data=so_data)


def _linha_do_corrente(janela: Janela, campo_inicio: str, campo_fim: str, onde_estava: str, *, so_data: bool) -> Q:
    """A linha mostra só janela do corrente: a de depois (`campo_inicio` e `campo_fim` de `details`) e a de antes
    (`onde_estava`: `antes` no bloqueio, `prev_values` no deslocamento; o que a edição não mudou vale o de depois)."""
    inicio, fim = _texto(campo_inicio), _texto(campo_fim)
    inicio_antes = Coalesce(_texto(campo_inicio, onde_estava), inicio)
    fim_antes = Coalesce(_texto(campo_fim, onde_estava), fim)
    return _janela_do_corrente(janela, inicio, fim, so_data=so_data) & _janela_do_corrente(
        janela, inicio_antes, fim_antes, so_data=so_data
    )


def filtrar_linhas_da_agenda(qs: QuerySet[AuditLog], user: UsuarioOuNulo) -> QuerySet[AuditLog]:
    """`qs` sem as linhas de bloqueio e de deslocamento cuja janela é de histórico, para quem não é do histórico.

    Quem vê tudo (o superusuário, o DAT) e o interruptor desligado recebem `qs` como veio, sem condição nova.
    """
    janela = janela_visivel(user)
    if janela is None:
        return qs
    outras: Any = ~Q(model_name__in=(MODELO_DO_BLOQUEIO, MODELO_DO_DESLOCAMENTO))
    bloqueio = Q(model_name=MODELO_DO_BLOQUEIO) & _linha_do_corrente(janela, "inicio", "fim", "antes", so_data=False)
    deslocamento = Q(model_name=MODELO_DO_DESLOCAMENTO) & _linha_do_corrente(
        janela, "start_date", "end_date", "prev_values", so_data=True
    )
    return qs.filter(outras | bloqueio | deslocamento)


# ---------------------------------------------------------------------------------------------------------------
# PR 5a: compra, registro, cadastro, ação e plano (o ano é só um número, e o retrato nem sempre o traz)
# ---------------------------------------------------------------------------------------------------------------


class _LinhaDoDat(NamedTuple):
    """Um modelo cuja linha de trilha vale pelo ano. `chave_do_ano` é a chave de `details` com o ano, quando o retrato o traz
    (`None`: ele nunca traz, e só a linha viva decide). `campo_do_ano` é o campo da tabela que decide a visibilidade, e
    `q_visivel`, quando o modelo não segue só o ano (a demanda), é o `Q` que a decide: sem ele vale `q_visivel_ano`."""

    modelo_da_trilha: str  # `AuditLog.model_name`
    tabela: type[Model]  # onde mora a linha viva
    chave_do_id: str  # a chave de `details` com o id da linha viva
    chave_do_ano: str | None
    campo_do_ano: str
    q_visivel: Callable[[UsuarioOuNulo], Q] | None = None


LINHAS_DO_DAT: tuple[_LinhaDoDat, ...] = (
    _LinhaDoDat("DATCompra", DATCompra, "dat_compra_id", "ano_uso", "ano_uso"),
    _LinhaDoDat("DATRegistro", DATRegistro, "registro_id", "ano", "ano"),
    _LinhaDoDat("DATCadastro", DATCadastro, "dat_cadastro_id", "ano", "ano"),
    _LinhaDoDat("DATAcao", DATAcao, "dat_acao_id", "ano", "ano"),
    _LinhaDoDat("PlanoFormacoes", PlanoFormacoes, "plano_id", "ano", "ano"),
    # PR 5b. O ciclo grava o `ano` no retrato da criação (e o resto das linhas dele não existe: a edição e a exclusão não auditam).
    _LinhaDoDat("CicloAcoes", CicloAcoes, "ciclo_id", "ano", "ano"),
    # A ação não tem ano: é o do ciclo dela (`ciclo__ano`), e o retrato dela (âncora, conclusão) só leva os ids.
    _LinhaDoDat("AcaoInstancia", AcaoInstancia, "acao_instancia_id", None, "ciclo__ano"),
    # A demanda vale pelo contato e fica visível enquanto aberta (D6): o `Q` é o dela, e o retrato nunca leva a data. O
    # encaminhamento segue a demanda (o retrato leva `demanda_id`).
    _LinhaDoDat("Demanda", Demanda, "demanda_id", None, "data_contato", q_visivel_demanda),
    _LinhaDoDat("EncaminhamentoDemanda", Demanda, "demanda_id", None, "data_contato", q_visivel_demanda),
)
MODELOS_DO_DAT_NA_TRILHA = tuple(linha.modelo_da_trilha for linha in LINHAS_DO_DAT)
MODELO_DO_RESUMO_DIARIO = "AcaoInstancia"  # o `model_name` que a tarefa diária das notificações grava

# O ano em texto: quatro algarismos ASCII. Fora disso (cinco algarismos, sinal, decimal, letra, lista, booleano) o retrato é
# ilegível e a linha fica fechada. Com `primeiro` entre 1900 e 2200 a comparação de texto em ordem de bytes é a numérica.
_ANO = r"^[0-9]{4}$"


def _ano_do_retrato_nao_e_de_historico(chave_do_ano: str, primeiro: int) -> Q:
    """O retrato não diz o ano (a chave não existe, como na compra e no plano que a tela grava hoje), diz que não tem ano (JSON
    nulo: o ano nulo é do corrente) ou diz um ano legível que não vem antes de `primeiro`."""
    texto = _texto(chave_do_ano)
    legivel = Q(Regex(texto, _ANO), GreaterThanOrEqual(_c(texto), Value(str(primeiro))))
    sem_a_chave = Q(**{f"details__{chave_do_ano}__isnull": True})
    ano_nulo = Q(**{f"details__{chave_do_ano}": None})
    return sem_a_chave | ano_nulo | legivel


def _q_da_linha_do_dat(linha: _LinhaDoDat, user: UsuarioOuNulo, primeiro: int, alvo: str) -> Q:
    """A linha de trilha deste modelo que `user` vê: o retrato não é de histórico E (a linha viva existe e é do corrente, ou ela
    não existe mais e o retrato traz o ano). Sem as duas fontes, ou com a linha viva de histórico, a linha some."""
    visivel = linha.q_visivel(user) if linha.q_visivel else q_visivel_ano(user, linha.campo_do_ano)
    do_corrente = linha.tabela.objects.filter(visivel)
    existentes = linha.tabela.objects.all()
    viva_do_corrente = Q(**{f"{alvo}__in": do_corrente.annotate(chave=Cast("pk", TextField())).values("chave")})
    chave_do_ano = linha.chave_do_ano
    if chave_do_ano is None:  # o retrato nunca traz o ano: só vale a linha viva (apagada, a linha fecha)
        return Q(model_name=linha.modelo_da_trilha) & viva_do_corrente
    fora_da_tabela = Q(**{f"{alvo}__isnull": True}) | ~Q(
        **{f"{alvo}__in": existentes.annotate(chave=Cast("pk", TextField())).values("chave")}
    )
    o_retrato_traz_o_ano = Q(**{f"details__{chave_do_ano}__isnull": False})
    return (
        Q(model_name=linha.modelo_da_trilha)
        & _ano_do_retrato_nao_e_de_historico(chave_do_ano, primeiro)
        & (viva_do_corrente | (fora_da_tabela & o_retrato_traz_o_ano))
    )


def filtrar_linhas_do_dat(qs: QuerySet[AuditLog], user: UsuarioOuNulo) -> QuerySet[AuditLog]:
    """`qs` sem as linhas de compra, registro, cadastro, ação, plano, ciclo, instância de ação e demanda de histórico, para quem não é
    do histórico.

    O ano de uma linha vem do retrato (`details`), quando o traz, e da linha viva da tabela (achada pelo id do retrato); a linha só
    fica se NENHUMA das duas fontes é de histórico. Sem nenhuma (a compra ou o plano apagados, cujo retrato não leva o ano) a
    linha fecha: a falta de dado nega. O retrato torto (texto, lista, número sem forma de ano) não derruba a trilha: nada é
    convertido para número no banco, a forma que a conta não lê só não casa. Quem vê tudo (o superusuário e o DAT, com a chave de reserva ligada) e o
    interruptor desligado recebem `qs` como veio, sem condição nova. SQL de tamanho fixo (subconsultas, nenhum `IN` por linha).

    A linha do RESUMO DIÁRIO das notificações (`ACOES_NOTIFICACOES_DAILY`, gravada pela tarefa, sem usuário, só com contagens)
    não tem id de ação: vale pelo dia da execução (`reference_date`), como uma data de bloqueio. A de um dia de histórico, ou sem
    a data em forma legível, fecha. Assim a tela continua mostrando que a tarefa rodou, e só os dias que a pessoa já não vê somem.
    """
    janela = janela_visivel(user)
    if janela is None:
        return qs
    anotacoes: dict[str, Expression] = {}
    condicoes: list[Q] = []
    for linha in LINHAS_DO_DAT:
        alvo = f"alvo_{linha.modelo_da_trilha.lower()}"
        anotacoes[alvo] = _texto(linha.chave_do_id)
        condicoes.append(_q_da_linha_do_dat(linha, user, janela.primeiro.year, alvo))
    resumo_diario = Q(
        model_name=MODELO_DO_RESUMO_DIARIO, action=AuditLog.Action.ACOES_NOTIFICACOES_DAILY
    ) & _a_partir_de(_texto("reference_date"), janela.primeiro, so_data=True)
    outras: Any = ~Q(model_name__in=MODELOS_DO_DAT_NA_TRILHA)
    return qs.annotate(**anotacoes).filter(outras | reduce(or_, condicoes) | resumo_diario)
