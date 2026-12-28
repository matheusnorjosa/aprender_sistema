"""
Availability Service - Verificação de conflitos (RD-01 a RD-08)

Serviço puro, sem efeitos colaterais. NÃO altera estado, NÃO aprova nada.
Apenas calcula conflitos e retorna lista estruturada.

RD-01: Não-sobreposição (overlap ≥ 1 min → X; adjacente OK). Com o evento avaliado informado, a
       sobreposição de online (avaliado SUPER) ou de presencial na mesma cidade com outro projeto
       vira aviso C, que salva com confirmação (02/12 e 07/12/2026; `services/choque_horario.py`)
RD-02: Bloqueio Total (T) impede qualquer evento
RD-03: Bloqueio Parcial (P) impede dentro do subintervalo
RD-04: Deslocamento (D) buffer configurável entre municípios
RD-05: deixou de ser checagem de agenda (decisão do dono, 05/10/2026): o parâmetro virou o teto
       da contagem de horas de formação (services/horas_formacao.py). O motor não emite M.
RD-06: Timezone-aware (UTC storage, America/Fortaleza comparison)
RD-07: Prioridade de checagem (reporta tudo: o que barra em `conflicts`, o aviso C em `warnings`)
RD-08: Mensagens com formador, intervalo, tipo, detalhe
"""

# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportMissingParameterType=false, reportOptionalMemberAccess=false, reportCallIssue=false, reportOptionalSubscript=false, reportArgumentType=false, reportMissingTypeStubs=false, reportAttributeAccessIssue=false, reportReturnType=false, reportGeneralTypeIssues=false

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from django.conf import settings
from django.db.models import Exists, OuterRef, Q, QuerySet
from django.utils import timezone

from apps.core.models import AvailabilityBlock, Municipio, Participation, Solicitacao, Usuario
from apps.core.services.choque_horario import (
    CASO_ONLINE,
    caso_de_aviso,
    chave_do_aviso,
    entrada_valida,
    impressao_do_par,
)
from apps.core.services.config_service import parametros_disponibilidade
from apps.core.services.solicitacao_projetos import VAGAS, rotulo_dos_projetos
from apps.core.types import ConflictCode
from apps.core.utils.cache_utils import cache_availability_check

# SSOT dos papéis OCUPANTES (RD): quem, participando de um evento aprovado, ocupa a
# agenda para efeito de conflito/capacidade. Usado tanto no enforcement
# (solicitacao_availability) quanto na query de eventos existentes aqui — um único
# predicado, sem lista de papéis duplicada fora deste módulo. (M08-07 / #1664)
# Decisão do dono (05/10/2026): COORDENADOR (quem criou) e CONVIDADO não ocupam; servem ao
# convite do Google. O coordenador responsável ocupa só quando acompanha: ver `ocupa_agenda_q` e
# `coordenador_ocupante`. Decisão do dono (03/11/2026): os coordenadores além do responsável
# (COORD_ACOMPANHA, da caixa "Coordenador(es)") ocupam SEMPRE, como o formador.
ENFORCED_ROLES: tuple[str, ...] = (Participation.Role.FORMADOR.value, Participation.Role.COORD_ACOMPANHA.value)


def cancelado_confirmado_q(prefixo: str = "") -> Q:
    """Evento cancelado na agenda com o Cancelar confirmado: não vai acontecer (CON-08 B, P6 e P7 do dono, 24/11/2026).

    Os leitores de ocupação (conflito, CH, Grade, eventos futuros, RD-02, compras do DAT) usam `.exclude(...)` com
    ele. A marca `cancelado_na_agenda` é gravada no pedido, antes do Google, e só a tarefa que termina volta a linha
    marcada a PUBLISHED. Marcada em PENDING (na fila) ou em ERROR (o Cancelar falhou antes de escrever: disjuntor,
    5xx, sem acesso, credencial), o evento segue ativo no Google e no DFF, então ocupa e conta como o sem marca
    (revisão da rodada 6). A linha ERROR marcada cujo Cancelar terminou antes (`cancelamento_confirmado` acha o
    registro) também ocupa: é rara, e o erro fica do lado seguro.

    `prefixo`: o caminho até a Solicitacao (por exemplo, `"solicitacao__"` a partir de Participation).
    """
    return Q(**{f"{prefixo}cancelado_na_agenda": True, f"{prefixo}gcal_status": Solicitacao.GCalStatus.PUBLISHED})


def cancelado_confirmado(solicitacao: Solicitacao) -> bool:
    """O mesmo de `cancelado_confirmado_q`, para uma linha já lida."""
    return solicitacao.cancelado_na_agenda and solicitacao.gcal_status == Solicitacao.GCalStatus.PUBLISHED


def ocupa_agenda_q(usuario: Usuario | int) -> Q:
    """Eventos (Solicitacao) que ocupam a agenda de `usuario` — SSOT do lado "evento existente".

    Ocupa se a pessoa é FORMADORA ou coordenadora além da responsável (COORD_ACOMPANHA, 03/11/2026)
    no evento, ou se é a coordenadora responsável e o evento tem `coordenador_acompanha=True` (sem
    `coordenador` gravado, a responsável é quem criou — mesma queda de `coordenador_ocupante` e da
    tela). Decisão do dono, 05/10/2026.
    """
    responsavel = Q(coordenador=usuario) | Q(coordenador__isnull=True, usuario=usuario)
    return Q(participations__usuario=usuario, participations__role__in=ENFORCED_ROLES) | (
        Q(coordenador_acompanha=True) & responsavel
    )


def coordenador_ocupante(solicitacao: Solicitacao) -> Usuario | None:
    """Coordenador responsável que este evento confere — só quando ele acompanha.

    SSOT do lado "evento novo/editado" (par de `ocupa_agenda_q`). Responsável =
    `solicitacao.coordenador`, ou quem criou quando a FK está vazia (eventos antigos).
    """
    if not solicitacao.coordenador_acompanha:
        return None
    return solicitacao.coordenador or solicitacao.usuario


@dataclass
class Conflict:
    """
    Representa um conflito de disponibilidade.

    code: Código do tipo de conflito (X/T/P/D)
    title: Título breve do conflito
    detail: Mensagem descritiva detalhada
    ref_id: ID do evento/bloqueio relacionado (opcional)
    """

    code: ConflictCode
    title: str
    detail: str
    ref_id: int | None = None


@dataclass
class Aviso(Conflict):
    """Sobreposição que só avisa (código C, RD-01): quem salva precisa confirmar.

    chave: o que o cliente devolve em `confirmar_alertas`
    caso: "online" ou "mesma_cidade"
    confirmado: alguém já confirmou este par e nada mudou desde então
    impressao: retrato dos dois eventos, para gravar a confirmação (não vai na resposta)
    outro_online: o outro evento é online
    """

    chave: str = ""
    caso: str = ""
    confirmado: bool = False
    impressao: str = ""
    outro_online: bool = False

    def publico(self) -> dict[str, object]:
        """O que sai na resposta da API. O `caso` vazio não sai: o aviso de um evento de histórico que quem lê não vê não diz
        se o outro evento é online ou da mesma cidade (`solicitacao_historico.sem_o_historico`)."""
        return {
            k: v
            for k, v in self.__dict__.items()
            if k not in ("impressao", "outro_online") and not (k == "caso" and not v)
        }


@dataclass
class CheckResult:
    """
    Resultado da verificação de disponibilidade.

    ok: True se não há conflitos (avisos não contam)
    conflicts: o que barra (X, T, P, D)
    warnings: o que só avisa (C, `Aviso`); nunca muda `ok`. Quem grava exige a confirmação
        (`solicitacao_availability`).
    """

    ok: bool
    conflicts: list[Conflict]
    warnings: list[Conflict] = field(default_factory=list)


def to_local(dt: datetime) -> datetime:
    """
    Converte datetime UTC para timezone local do projeto (RD-06).

    Args:
        dt: datetime em UTC

    Returns:
        datetime convertido para America/Fortaleza
    """
    tz_name: str = getattr(settings, "TZ_PROJECT", "America/Fortaleza")
    tz = ZoneInfo(tz_name)

    # Se naive, assume UTC
    if timezone.is_naive(dt):
        dt = timezone.make_aware(dt, timezone.utc)

    return dt.astimezone(tz)


def same_day_local(a: datetime, b: datetime) -> bool:
    """
    Verifica se dois datetimes são no mesmo dia (timezone local).

    Args:
        a, b: datetimes a comparar

    Returns:
        bool: True se mesma data local
    """
    la: datetime = to_local(a)
    lb: datetime = to_local(b)
    return la.date() == lb.date()


def _fmt_interval_local(start: datetime, end: datetime) -> str:
    """
    Formata intervalo para exibição (RD-08).

    Args:
        start, end: datetimes do intervalo

    Returns:
        str: Formato "HH:MM dd/mm–HH:MM dd/mm"
    """
    s: datetime = to_local(start)
    e: datetime = to_local(end)
    return f"{s:%H:%M %d/%m}–{e:%H:%M %d/%m}"


def _no_lote(ev: Solicitacao, lote: Mapping[int, int] | None) -> int | None:
    """Número do evento na lista do lote, ou None se o evento não é do lote."""
    return lote.get(ev.pk) if lote else None


def _rotulo_do_outro(ev: Solicitacao) -> str:
    """Projeto(s), cidade e "online" do outro evento (RD-08); o que falta fica de fora."""
    cidade = str(ev.municipio) if ev.municipio else None
    return ", ".join(p for p in (rotulo_dos_projetos(ev), cidade, "online" if ev.is_online else None) if p)


def _o_que_e(ev: Solicitacao) -> str:
    """O `_rotulo_do_outro` na frase do conflito (": A, cidade"); vazio quando não há o que dizer."""
    texto = _rotulo_do_outro(ev)
    return f": {texto}" if texto else ""


def _aviso(
    usuario_id: int, avaliado: Solicitacao, outro: Solicitacao, numero: int | None, detalhe: str
) -> Aviso | None:
    """O `Aviso` desta sobreposição, ou None quando ela barra.

    O par já confirmado (entrada válida em qualquer dos dois eventos) é aviso mesmo que a regra
    sozinha barrasse: o outro lado não pode ficar impossível de editar ou aprovar.
    """
    impressao = impressao_do_par(avaliado, outro)
    entrada = entrada_valida(avaliado, usuario_id, outro.pk, impressao)
    if entrada is None and avaliado.pk is not None:
        entrada = entrada_valida(outro, usuario_id, avaliado.pk, impressao)
    caso = str(entrada["caso"]) if entrada else caso_de_aviso(avaliado, outro)
    if caso is None:
        return None
    motivo = "Há evento online." if caso == CASO_ONLINE else "Mesma cidade e projetos diferentes: parece um combo."
    return Aviso(
        "C",
        "Choque de horário",
        f"{detalhe}. {motivo}",
        ref_id=outro.pk,
        chave=chave_do_aviso(usuario_id, f"lote:{numero}" if numero else outro.pk, impressao),
        caso=caso,
        confirmado=entrada is not None,
        impressao=impressao,
        outro_online=outro.is_online,
    )


def _mais_proximos(fontes: Iterable[Solicitacao | None]) -> list[Solicitacao]:
    """Os eventos vizinhos achados em cada fonte, sem None e sem repetir."""
    vistos: dict[int, Solicitacao] = {}
    for ev in fontes:
        if ev is not None:
            vistos.setdefault(ev.pk, ev)
    return list(vistos.values())


def _check_conflicts_impl(
    *,
    usuario: Usuario,
    inicio: datetime,
    fim: datetime,
    municipio: Municipio | None = None,
    exclude_solicitacao_id: int | None = None,
    lote: Mapping[int, int] | None = None,
    avaliado: Solicitacao | None = None,
) -> CheckResult:
    """
    Implementação pura da checagem RD-01..RD-08. Não usar diretamente.

    Público: `check_conflicts` (cacheado, consultivo) e `check_conflicts_uncached`
    (sem cache, para enforcement transacional).

    NÃO grava nada. NÃO aprova nada.

    Considera:
    - Solicitações aprovadas (eventos confirmados) → RD-01 (X)
    - AvailabilityBlock com status=aprovado → RD-02 (T), RD-03 (P)
    - Buffer de deslocamento entre municípios → RD-04 (D)

    Args:
        usuario: Usuário para verificar disponibilidade
        inicio: datetime início do intervalo (timezone-aware UTC)
        fim: datetime fim do intervalo (timezone-aware UTC)
        municipio: Município opcional (necessário para checagem RD-04)
        exclude_solicitacao_id: Ignora esta solicitação em TODOS os checks. Usado ao
            revalidar um evento já gravado (update/aprovação), para que ele não
            conflite consigo mesmo. Precisa ser aplicado na origem (`events_qs`) e não
            filtrado depois por `ref_id`.
        lote: {id gravado: número do evento na lista} dos eventos criados juntos (POST do lote).
            Eles se enxergam mesmo pendentes (X e D) e a mensagem cita "o evento N desta lista".
            Precisa ser o mapa COMPLETO do lote; o próprio evento sai por `exclude_solicitacao_id`.
            None (padrão): só evento aprovado ocupa a agenda, como sempre.
        avaliado: o evento que está sendo lançado, editado ou aprovado (na prévia, uma instância não
            gravada). Com ele a sobreposição pode virar aviso (C). None (padrão): toda sobreposição é X.

    Returns:
        CheckResult com ok=True/False, a lista de conflitos e a lista de avisos
    """
    # Validação básica
    if not inicio or not fim or fim <= inicio:
        return CheckResult(
            ok=False,
            conflicts=[Conflict("X", "Intervalo inválido", "fim deve ser > início")],
        )

    # Configurações (RD-04): a mesma fonte que a tela de Configurações mostra
    parametros = parametros_disponibilidade()
    buffer_min: int = int(parametros["TRAVEL_BUFFER_MINUTES"])

    conflicts: list[Conflict] = []
    warnings: list[Conflict] = []
    # M08-07 (#1664): só quem OCUPA bloqueia. Antes qualquer participação casava, então um
    # CONVIDADO bloqueava indevidamente o FORMADOR. Desde 05/10/2026 quem criou também não
    # ocupa por ter criado: `ocupa_agenda_q` (formador, ou responsável que acompanha). O
    # filtro vai na ORIGEM da query (events_qs), não em Python depois.
    # O evento cancelado na agenda (CON-08 B) segue aprovado, mas não vai acontecer: libera a agenda (decisão do
    # dono, 24/11/2026), com o Cancelar confirmado (`cancelado_confirmado_q`).
    aprovados_qs = (
        Solicitacao.objects.filter(status=Solicitacao.Status.APROVADO)
        .exclude(cancelado_confirmado_q())
        .filter(ocupa_agenda_q(usuario))
    )
    if exclude_solicitacao_id is not None:
        aprovados_qs = aprovados_qs.exclude(pk=exclude_solicitacao_id)
    # Lote: os irmãos gravados na mesma transação ocupam a agenda mesmo pendentes (decisão do dono, 28/10).
    events_qs = aprovados_qs
    if lote:
        events_qs = Solicitacao.objects.filter(Q(status=Solicitacao.Status.APROVADO) | Q(pk__in=list(lote)))
        events_qs = events_qs.exclude(cancelado_confirmado_q()).filter(ocupa_agenda_q(usuario))
        if exclude_solicitacao_id is not None:
            events_qs = events_qs.exclude(pk=exclude_solicitacao_id)

    # ================================================================
    # RD-02, RD-03: BLOQUEIOS aprovados
    # ================================================================
    blocks = AvailabilityBlock.objects.filter(usuario=usuario, status=AvailabilityBlock.Status.APROVADO).filter(
        Q(inicio__lt=fim) & Q(fim__gt=inicio)  # Interseção
    )

    for b in blocks:
        interval: str = _fmt_interval_local(b.inicio, b.fim)
        if b.tipo == "T":
            # RD-02: Bloqueio Total
            conflicts.append(
                Conflict(
                    "T",
                    "Bloqueio total",
                    f"Conflita com bloqueio total {interval}",
                    ref_id=b.id,
                )
            )
        else:
            # RD-03: Bloqueio Parcial
            conflicts.append(
                Conflict(
                    "P",
                    "Bloqueio parcial",
                    f"Conflita com bloqueio parcial {interval}",
                    ref_id=b.id,
                )
            )

    # ================================================================
    # RD-01: SOBREPOSIÇÃO com eventos aprovados
    # ================================================================
    events = events_qs.filter(Q(inicio__lt=fim) & Q(fim__gt=inicio)).select_related(*VAGAS, "municipio").distinct()

    for ev in events:
        interval: str = _fmt_interval_local(ev.inicio, ev.fim)
        numero = _no_lote(ev, lote)
        quem = f"o evento {numero} desta lista" if numero else f"evento aprovado #{ev.id}"
        detalhe = f"Conflita com {quem} ({interval}){_o_que_e(ev)}"
        aviso = _aviso(usuario.pk, avaliado, ev, numero, detalhe) if avaliado is not None else None
        if aviso is not None:
            warnings.append(aviso)
            continue
        conflicts.append(Conflict("X", "Sobreposição", f"{detalhe}.", ref_id=ev.id))

    # ================================================================
    # RD-04: BUFFER de deslocamento entre municípios
    # ================================================================
    # RD-04 sempre verifica buffer. Se municipio=None, trata como cidade diferente.
    # Evento imediatamente anterior e posterior. Com lote, o vizinho mais próximo pode ser um
    # irmão na mesma cidade: o aprovado mais próximo é conferido também, para não esconder o D
    # que o evento já teria sem o lote.
    fontes = [events_qs, aprovados_qs] if lote else [events_qs]
    prev_evs = _mais_proximos(qs.filter(fim__lte=inicio).order_by("-fim").distinct().first() for qs in fontes)
    next_evs = _mais_proximos(qs.filter(inicio__gte=fim).order_by("inicio").distinct().first() for qs in fontes)

    # Verificar buffer anterior
    for prev_ev in prev_evs:
        # RD-04: municipio=None é tratado como cidade diferente (fix #588)
        # Se qualquer lado é None, não podemos afirmar que são na mesma cidade → requer buffer.
        municipio_id: int | None = municipio.id if municipio else None
        prev_municipio_id: int | None = prev_ev.municipio_id

        same_city: bool = municipio_id is not None and municipio_id == prev_municipio_id
        prev_diff_city: bool = not same_city

        if prev_diff_city:
            delta: timedelta = inicio - prev_ev.fim
            mins: int = int(delta.total_seconds() // 60)
            # Buffer exato (==) deve passar, apenas < buffer conflita
            if mins < buffer_min:
                numero = _no_lote(prev_ev, lote)
                quem = f"o evento {numero} desta lista" if numero else f"evento #{prev_ev.id}"
                conflicts.append(
                    Conflict(
                        "D",
                        "Buffer deslocamento insuficiente",
                        f"Apenas {mins} min após {quem}. Exige ≥ {buffer_min} min entre cidades distintas.",
                        ref_id=prev_ev.id,
                    )
                )

    # Verificar buffer posterior
    for next_ev in next_evs:
        municipio_id = municipio.id if municipio else None
        next_municipio_id: int | None = next_ev.municipio_id

        same_city = municipio_id is not None and municipio_id == next_municipio_id
        next_diff_city: bool = not same_city

        if next_diff_city:
            delta: timedelta = next_ev.inicio - fim
            mins: int = int(delta.total_seconds() // 60)
            # Buffer exato (==) deve passar, apenas < buffer conflita
            if mins < buffer_min:
                numero = _no_lote(next_ev, lote)
                quem = f"do evento {numero} desta lista" if numero else f"de evento #{next_ev.id}"
                conflicts.append(
                    Conflict(
                        "D",
                        "Buffer deslocamento insuficiente",
                        f"Apenas {mins} min antes {quem}. Exige ≥ {buffer_min} min entre cidades distintas.",
                        ref_id=next_ev.id,
                    )
                )

    # ================================================================
    # RD-07: Retornar tudo o que foi encontrado. Só `conflicts` decide `ok`.
    # ================================================================
    return CheckResult(ok=(len(conflicts) == 0), conflicts=conflicts, warnings=warnings)


MAX_PENDENTES = 5


def pendentes_sobrepostos(
    usuario: Usuario,
    inicio: datetime,
    fim: datetime,
    *,
    visiveis: QuerySet[Solicitacao],
    no_ano: Q,
    exclude_solicitacao_id: int | None = None,
) -> list[dict[str, object]]:
    """Eventos PENDENTES de aprovação que ocupam a agenda de `usuario` no intervalo: só informação.

    Se os dois forem aprovados haverá choque, mas o pendente ainda não é evento: não entra em `conflicts` nem
    em `warnings`, não muda o `ok` e não pede confirmação. Por isso é uma leitura à parte, só da prévia
    (`check-many/`): o enforcement (criar, editar, aprovar, lote, import) e a checagem com cache
    (`check_conflicts`, cuja chave não conhece esta leitura) não a chamam.

    Mesmas regras de ocupação do evento aprovado (`ocupa_agenda_q`: quem criou e o convidado não contam) e
    o cancelado na agenda fica de fora (`cancelado_confirmado_q`). `exclude_solicitacao_id`: o evento em
    edição, que não conflita consigo. Uma consulta, com projetos e município junto (sem N+1), os `MAX_PENDENTES`
    primeiros pelo início.

    `visiveis`: as solicitações que QUEM CONSULTA enxerga (`scope_solicitacoes`), obrigatório de propósito: o
    resto do sistema esconde o pendente que o escopo não mostra, e a checagem é por evento, não pela pessoa
    consultada. Do evento que ele enxerga, o item traz `ref_id` e `detail` ("#id, projeto(s), cidade, horário"),
    o que o conflito com o aprovado já mostra. Do que o escopo esconde, seja de outra gerência ou de colega da
    mesma (decisão do Projeto, 17/12/2026), só `{"oculto": True, "detail": <horário>}`: nada de #id, projeto
    nem cidade. Em nenhum caso vêm quem criou, local, observações, e-mail ou CPF.

    `no_ano` (virada de ano, R1 do #2501): o `q_visivel_solicitacao` de QUEM CONSULTA, obrigatório de propósito (sem padrão
    que o esqueça). O pendente que o ANO esconde (o de histórico que ocupa o corrente) não sai, nem como `oculto`: o intervalo
    exato dele é dado do histórico. O que o escopo esconde segue como `oculto`. Desligado, `no_ano` não filtra.
    """
    qs = (
        Solicitacao.objects.filter(status=Solicitacao.Status.PENDENTE, inicio__lt=fim, fim__gt=inicio)
        .filter(no_ano)
        .exclude(cancelado_confirmado_q())
        .filter(ocupa_agenda_q(usuario))
    )
    if exclude_solicitacao_id is not None:
        qs = qs.exclude(pk=exclude_solicitacao_id)
    achados = (
        qs.annotate(visivel=Exists(visiveis.filter(pk=OuterRef("pk"))))
        .select_related(*VAGAS, "municipio")
        .order_by("inicio", "pk")
        .distinct()[:MAX_PENDENTES]
    )
    return [
        (
            {
                "ref_id": ev.pk,
                "detail": ", ".join(
                    p for p in (f"#{ev.pk}", _rotulo_do_outro(ev), _fmt_interval_local(ev.inicio, ev.fim)) if p
                ),
            }
            if ev.visivel
            else {"oculto": True, "detail": _fmt_interval_local(ev.inicio, ev.fim)}
        )
        for ev in achados
    ]


@cache_availability_check(timeout=300)  # CP3: Cache 5 min (TTL curto, dados mudam frequentemente)
def check_conflicts(
    *, usuario: Usuario, inicio: datetime, fim: datetime, municipio: Municipio | None = None
) -> CheckResult:
    """
    Checagem consultiva de disponibilidade (RD-01..RD-08), com cache de 5 min.

    Para leitura/preview: telas de disponibilidade, feedback antecipado no wizard.
    NÃO usar para enforcement — o resultado pode ter até 5 min de atraso.
    Enforcement usa `check_conflicts_uncached` dentro da transação.

    A assinatura não expõe `exclude_solicitacao_id` de propósito: a chave de cache
    (`cache_utils.py`) é montada a partir de uma whitelist fixa de campos, então um
    argumento extra alteraria o resultado sem alterar a chave — envenenando o cache.

    Args:
        usuario: Usuário para verificar disponibilidade
        inicio: datetime início do intervalo (timezone-aware UTC)
        fim: datetime fim do intervalo (timezone-aware UTC)
        municipio: Município opcional (necessário para checagem RD-04)

    Returns:
        CheckResult com ok=True/False e lista de conflitos
    """
    return _check_conflicts_impl(usuario=usuario, inicio=inicio, fim=fim, municipio=municipio)


def check_conflicts_uncached(
    *,
    usuario: Usuario,
    inicio: datetime,
    fim: datetime,
    municipio: Municipio | None = None,
    exclude_solicitacao_id: int | None = None,
    lote: Mapping[int, int] | None = None,
    avaliado: Solicitacao | None = None,
) -> CheckResult:
    """
    Mesma checagem de `check_conflicts`, sempre lendo do banco.

    Usar em enforcement (criação, edição, aprovação, publicação): dentro da transação,
    depois de travar os participantes, um resultado cacheado deixaria passar o
    double-booking que o lock existe para impedir.

    Args:
        usuario: Usuário para verificar disponibilidade
        inicio: datetime início do intervalo (timezone-aware UTC)
        fim: datetime fim do intervalo (timezone-aware UTC)
        municipio: Município opcional (necessário para checagem RD-04)
        exclude_solicitacao_id: Ignora esta solicitação (revalidar evento já gravado)
        lote: eventos criados juntos ({id: número na lista}); ver `_check_conflicts_impl`
        avaliado: o evento que está sendo gravado ou aprovado; ver `_check_conflicts_impl`

    Returns:
        CheckResult com ok=True/False e lista de conflitos
    """
    return _check_conflicts_impl(
        usuario=usuario,
        inicio=inicio,
        fim=fim,
        municipio=municipio,
        exclude_solicitacao_id=exclude_solicitacao_id,
        lote=lote,
        avaliado=avaliado,
    )
