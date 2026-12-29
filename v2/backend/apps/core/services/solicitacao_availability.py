"""
Solicitacao Availability Guard — enforcement de RD-01..RD-08 por participante (#1452).

SSOT dos call-sites que gravam/aprovam/publicam evento. O cálculo dos conflitos continua
em `availability_service.check_conflicts_uncached` (RD-01..RD-08); aqui decidimos QUEM é
checado, garantimos exclusão mútua entre transações e traduzimos o resultado em bloqueio.

Motivo: `check_conflicts` era chamado apenas para o criador da solicitação. Como o
coordenador que cria tipicamente não é o formador que atende, as regras rodavam na pessoa
errada e o formador podia ser alocado em dois eventos simultâneos.
"""

# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportAttributeAccessIssue=false, reportArgumentType=false

from __future__ import annotations

import logging
from collections.abc import Callable, Collection, Mapping
from dataclasses import dataclass, field, replace
from typing import Any

from django.db import connection
from django.utils import timezone

from apps.core.exceptions import AlertasAConfirmarError, ValidationAPIError
from apps.core.models import Participation, Solicitacao, Usuario
from apps.core.pii import email_sem_cpf
from apps.core.services.availability_service import (
    ENFORCED_ROLES,
    Aviso,
    Conflict,
    cancelado_confirmado_q,
    check_conflicts_uncached,
    coordenador_ocupante,
)
from apps.core.services.choque_horario import impressao_do_par
from apps.core.services.solicitacao_historico import ids_de_historico, sem_o_historico
from apps.core.services.visibilidade_ano import UsuarioOuNulo

logger = logging.getLogger(__name__)

# ENFORCED_ROLES (papéis ocupantes; CONVIDADO fica de fora — é audiência, não recurso
# alocado) é SSOT do motor: definido em availability_service e importado acima, para o
# enforcement e a query de eventos existentes usarem o MESMO predicado (M08-07 / #1664).

# Namespace do advisory lock (classid), para não colidir com outros locks da aplicação.
_LOCK_NAMESPACE = 1452

# S5: na resposta, o convidado cujo e-mail é o de reserva (`<cpf>@placeholder.local`) ou leva CPF.
_CONVIDADO_SEM_EMAIL = "Convidado sem e-mail"


@dataclass
class ParticipantConflicts:
    """Conflitos de um participante específico."""

    usuario_id: int
    usuario_nome: str
    conflicts: list[Conflict]


@dataclass
class ParticipantAlerts:
    """Avisos (C) de um participante específico."""

    usuario_id: int
    usuario_nome: str
    avisos: list[Aviso]


@dataclass
class GuardResult:
    """
    Resultado da checagem de todos os participantes de uma solicitação.

    ok: True se nenhum participante tem conflito
    blocked: participantes com conflito (vazio se ok)
    skipped_guests: e-mails de convidados externos que não puderam ser checados
    checked_usuario_ids: ids efetivamente checados (já deduplicados)
    lote: o `lote` da checagem ({id: número na lista}); a mensagem não chama de aprovado o irmão do lote
    avisos: choques que só avisam (C), por participante, já confirmados ou não; não mudam `ok`
    confirmados_agora: as entradas que `gravar_confirmacoes` acrescentou (vão para o AuditLog)
    """

    ok: bool
    blocked: list[ParticipantConflicts]
    skipped_guests: list[str]
    checked_usuario_ids: list[int]
    lote: Mapping[int, int] | None = None
    avisos: list[ParticipantAlerts] = field(default_factory=list)
    confirmados_agora: list[dict[str, Any]] = field(default_factory=list)

    @property
    def alertas_pendentes(self) -> list[dict[str, Any]]:
        """Os avisos sem confirmação válida, como saem na resposta."""
        return [
            {**a.publico(), "usuario_id": p.usuario_id, "usuario_nome": p.usuario_nome}
            for p in self.avisos
            for a in p.avisos
            if not a.confirmado
        ]


def _display_name(usuario: Usuario) -> str:
    """Nome legível do participante para as mensagens de conflito (RD-08); nunca o login (CPF)."""
    return str(usuario)


def collect_participants(solicitacao: Solicitacao) -> tuple[list[Usuario], list[str]]:
    """
    Lê do banco quem deve ser checado nesta solicitação.

    A fonte é a tabela `Participation` já gravada — não o payload da requisição. Resolver
    o payload de novo aqui abriria espaço para checar pessoas diferentes das que foram
    salvas, que é exatamente a falha que este guard existe para fechar.

    Entram os FORMADORES e os coordenadores além do responsável (papéis de `ENFORCED_ROLES`;
    COORD_ACOMPANHA desde 03/11/2026) e, só quando o evento tem
    `coordenador_acompanha=True`, o coordenador responsável (`coordenador_ocupante`). Quem
    criou não entra por ter criado (decisão do dono, 05/10/2026; antes entrava sempre).

    Convidado externo sem cadastro (`usuario=NULL` + `guest_email`) é fisicamente
    não-checável: não tem `AvailabilityBlock` nem casa com `Q(participations__usuario=)`.
    Volta em `skipped_guests` para ser reportado — nunca ignorado em silêncio.

    Returns:
        (usuarios a checar, deduplicados por id; e-mails de convidados pulados)
    """
    participations = Participation.objects.filter(solicitacao=solicitacao, role__in=ENFORCED_ROLES).select_related(
        "usuario"
    )

    # Dedup por id é obrigatório: o responsável que acompanha pode também estar em
    # formador_ids. Sem dedup a mesma pessoa seria checada (e listada como bloqueada) 2x.
    usuarios_by_id: dict[int, Usuario] = {}
    skipped_guests: list[str] = []

    responsavel = coordenador_ocupante(solicitacao)
    if responsavel is not None:
        usuarios_by_id[responsavel.id] = responsavel

    for p in participations:
        if p.usuario_id:
            usuarios_by_id.setdefault(p.usuario_id, p.usuario)
        elif p.guest_email and p.guest_email not in skipped_guests:
            skipped_guests.append(p.guest_email)

    usuarios = [usuarios_by_id[uid] for uid in sorted(usuarios_by_id)]
    return usuarios, skipped_guests


def lock_participants(usuario_ids: list[int]) -> None:
    """
    Trava os participantes até o fim da transação (`pg_advisory_xact_lock`).

    Sem isto o fix é apenas metade: `select_for_update` nas rotinas de aprovação tranca a
    própria linha da solicitação. Duas solicitações distintas do mesmo formador trancam
    linhas disjuntas, e como `pendente` é invisível para a checagem (que só olha eventos
    aprovados), cada transação lê a outra como inexistente e ambas commitam — o formador
    acaba com dois eventos no mesmo horário.

    Travando por `usuario_id`, a segunda transação espera a primeira e enxerga o evento
    recém-aprovado. A ordem ASC fixa evita deadlock quando duas solicitações compartilham
    mais de um participante.

    Requer transação aberta: `pg_advisory_xact_lock` libera no commit/rollback.
    """
    if not usuario_ids:
        return

    with connection.cursor() as cursor:
        for usuario_id in sorted(usuario_ids):
            cursor.execute("SELECT pg_advisory_xact_lock(%s, %s)", [_LOCK_NAMESPACE, usuario_id])


def check_solicitacao_availability(
    solicitacao: Solicitacao, *, lock: bool = True, lote: Mapping[int, int] | None = None
) -> GuardResult:
    """
    Checa RD-01..RD-08 para cada participante da solicitação.

    Deve rodar dentro de `transaction.atomic()`: o lock é por transação e o resultado só
    vale enquanto ele estiver mantido.

    A própria solicitação é excluída da checagem (`exclude_solicitacao_id`) — senão um
    evento já gravado conflitaria consigo mesmo. A exclusão acontece na origem da query e
    não como filtro por `ref_id` depois.

    Só `conflicts` (X, T, P, D) bloqueia; o limite diário (M) saiu em 05/10/2026.

    Args:
        solicitacao: evento já gravado (precisa de pk, inicio, fim)
        lock: trava os participantes antes de ler. False só para leitura consultiva ou quando
            quem chama já travou (o lote trava a união dos participantes uma vez).
        lote: mapa COMPLETO {id gravado: número na lista} dos eventos criados juntos; ver
            `availability_service._check_conflicts_impl`. None: checagem de sempre.

    Returns:
        GuardResult com ok/blocked/skipped_guests
    """
    usuarios, skipped_guests = collect_participants(solicitacao)

    if lock:
        lock_participants([u.id for u in usuarios])

    blocked: list[ParticipantConflicts] = []
    avisos: list[ParticipantAlerts] = []
    for usuario in usuarios:
        result = check_conflicts_uncached(
            usuario=usuario,
            inicio=solicitacao.inicio,
            fim=solicitacao.fim,
            municipio=solicitacao.municipio,
            exclude_solicitacao_id=solicitacao.pk,
            lote=lote,
            avaliado=solicitacao,
        )
        if result.warnings:
            avisos.append(
                ParticipantAlerts(
                    usuario_id=usuario.id,
                    usuario_nome=_display_name(usuario),
                    avisos=[a for a in result.warnings if isinstance(a, Aviso)],
                )
            )
        if not result.ok:
            blocked.append(
                ParticipantConflicts(
                    usuario_id=usuario.id,
                    usuario_nome=_display_name(usuario),
                    conflicts=result.conflicts,
                )
            )

    return GuardResult(
        ok=not blocked,
        blocked=blocked,
        skipped_guests=skipped_guests,
        checked_usuario_ids=[u.id for u in usuarios],
        lote=lote,
        avisos=avisos,
    )


# Texto da ação barrada, por call-site (`action` de `enforce_solicitacao_availability`).
_ACAO_TEXTO: dict[str, str] = {
    "create": "criar o evento",
    "update": "salvar a alteração",
    "approve": "aprovar a solicitação",
    "reenviar": "reenviar a solicitação",
    "batch_approve": "aprovar a solicitação",
}
_ACAO_GENERICA = "concluir a ação"

# Motivo em linguagem de quem usa, por código de conflito do motor (X/T/P/D). É só
# apresentação: quem decide o conflito continua sendo `check_conflicts_uncached`. Sempre
# consultado com `.get` — código fora do mapa cai no texto genérico, nunca em KeyError.
# O limite diário (M) não está aqui: o motor não o emite desde 05/10/2026.
_MOTIVO_TEXTO: dict[str, str] = {
    "X": "tem outro evento aprovado neste horário",
    "T": "tem bloqueio de agenda no período",
    "P": "tem bloqueio parcial de agenda no período",
    "D": "não tem o intervalo de deslocamento entre cidades",
}
_MOTIVO_GENERICO = "tem conflito de agenda"
# O motor usa o código X também para "Intervalo inválido" (fim <= início): só a
# sobreposição de fato pode dizer "outro evento".
_TITULO_SOBREPOSICAO = "Sobreposição"
# Lote (28/10): o irmão do mesmo envio pode estar pendente; "aprovado" seria falso.
_MOTIVO_X_LOTE = "tem outro evento desta lista neste horário"


def _motivo(conflict: Conflict, lote: Mapping[int, int] | None = None) -> str:
    """Motivo legível de um conflito; texto genérico (com o título, se houver) fora do mapa."""
    code = str(getattr(conflict, "code", "") or "")
    titulo = str(getattr(conflict, "title", "") or "").strip()
    texto = _MOTIVO_TEXTO.get(code)
    if code == "X" and titulo == _TITULO_SOBREPOSICAO and lote and getattr(conflict, "ref_id", None) in lote:
        return _MOTIVO_X_LOTE
    if texto is not None and (code != "X" or titulo == _TITULO_SOBREPOSICAO):
        return texto
    return f"{_MOTIVO_GENERICO} ({titulo.lower()})" if titulo else _MOTIVO_GENERICO


def _build_message(guard: GuardResult, *, action: str = "create") -> str:
    """Mensagem de bloqueio: a ação barrada, quem está bloqueado e por quê (RD-08)."""
    partes: list[str] = []
    for p in guard.blocked:
        motivos = list(dict.fromkeys(_motivo(c, guard.lote) for c in p.conflicts)) or [_MOTIVO_GENERICO]
        partes.append(f"{p.usuario_nome} {' e '.join(motivos)}")
    return f"Não é possível {_ACAO_TEXTO.get(action, _ACAO_GENERICA)}: {'; '.join(partes)}."


def _mensagem_dos_avisos(alertas: list[dict[str, Any]], *, action: str) -> str:
    """Mensagem do 409: quem tem o choque e o que falta fazer."""
    nomes = list(dict.fromkeys(str(a["usuario_nome"]) for a in alertas))
    tem = "tem" if len(nomes) == 1 else "têm"
    return (
        f"Confirme o choque de horário antes de {_ACAO_TEXTO.get(action, _ACAO_GENERICA)}: "
        f"{', '.join(nomes)} {tem} outro evento no mesmo horário."
    )


def _guarda_para(guard: GuardResult, usuario: UsuarioOuNulo) -> GuardResult:
    """Uma CÓPIA de `guard` para a resposta, com o evento de histórico que `usuario` não vê sem texto, `ref_id` e `caso`.

    Só a cópia é mascarada: o `guard` segue com o dado real, que `gravar_confirmacoes` (`outro_id`, `caso`) e a regra de
    "virou online com choque" leem depois. Sem evento de histórico entre os citados (ou com `usuario` do histórico, ou o
    interruptor desligado), devolve o próprio `guard`.
    """
    citados = [c for p in guard.blocked for c in p.conflicts] + [a for p in guard.avisos for a in p.avisos]
    escondidos = ids_de_historico(usuario, citados)
    if not escondidos:
        return guard
    return replace(
        guard,
        blocked=[replace(p, conflicts=[sem_o_historico(c, escondidos) for c in p.conflicts]) for p in guard.blocked],
        avisos=[replace(p, avisos=[sem_o_historico(a, escondidos) for a in p.avisos]) for p in guard.avisos],
    )


def raise_if_blocked(
    guard: GuardResult, *, usuario: UsuarioOuNulo, action: str = "create", confirmar_alertas: Collection[str] = ()
) -> None:
    """
    Converte um GuardResult em erro da API.

    - Conflito (X, T, P, D): 400 `availability_conflict`, bloqueio duro, sem override. Vale para todos
      os fluxos (decisão de negócio, 2026-07-16). Os avisos pendentes vão junto, só para informar.
    - Só avisos (C): 409 `alertas_a_confirmar` enquanto houver aviso sem confirmação válida cuja chave
      não veio em `confirmar_alertas`. A lista é sempre a atual inteira: um aviso novo nunca é aceito
      às cegas. Chave a mais é ignorada.

    O payload do 400 mantém `conflicts` achatado como antes do #1452 (clientes existentes leem
    essa chave) e acrescenta `blocked_participants` com a atribuição por pessoa.

    `usuario` é quem recebe a resposta (virada de ano): o evento de histórico que ele não vê aparece sem `#id`, projeto,
    cidade, `ref_id` e `caso` (`_guarda_para`). A recusa e a `chave` do aviso não mudam. Obrigatório de propósito: quem
    esquecesse de passar entregaria o evento de histórico.
    """
    alertas = guard.alertas_pendentes
    if guard.ok:
        if any(a["chave"] not in confirmar_alertas for a in alertas):
            raise AlertasAConfirmarError(
                _mensagem_dos_avisos(alertas, action=action), _guarda_para(guard, usuario).alertas_pendentes
            )
        return

    visto = _guarda_para(guard, usuario)
    todos: list[Conflict] = [c for p in visto.blocked for c in p.conflicts]
    raise ValidationAPIError(
        message=_build_message(guard, action=action),
        code="availability_conflict",
        extra={
            "conflicts": [c.__dict__ for c in todos],
            "blocked_participants": [
                {
                    "usuario_id": p.usuario_id,
                    "usuario_nome": p.usuario_nome,
                    "conflicts": [c.__dict__ for c in p.conflicts],
                }
                for p in visto.blocked
            ],
            # S5: o log registra o e-mail (mascarado pelo filtro de PII); a resposta, só o seguro.
            "skipped_guests": [email_sem_cpf(e) or _CONVIDADO_SEM_EMAIL for e in guard.skipped_guests],
            **({"alertas": visto.alertas_pendentes} if alertas else {}),
        },
    )


def gravar_confirmacoes(solicitacao: Solicitacao, guard: GuardResult, *, por: int | None) -> None:
    """
    Regrava `alertas_confirmados` do evento avaliado: o que ainda vale mais o que foi confirmado agora.

    Chamar só depois de `raise_if_blocked` passar, na mesma transação e depois do lock. Grava no mesmo
    objeto (o `save()` completo que a aprovação faz em seguida não pode devolver o valor antigo) e nunca
    escreve na linha do outro evento.

    Uma entrada continua valendo enquanto a pessoa estiver no evento, o outro evento existir sem estar
    reprovado nem cancelado na agenda, e o retrato dos dois for o mesmo (mesmo que o outro ainda esteja
    pendente e por isso não apareça na checagem de hoje).
    """
    atuais: list[dict[str, Any]] = list(solicitacao.alertas_confirmados or [])
    outros: dict[int, Solicitacao] = {}
    if atuais:
        outros = (
            Solicitacao.objects.exclude(status=Solicitacao.Status.REPROVADO)
            .exclude(cancelado_confirmado_q())
            .in_bulk([e["outro_id"] for e in atuais])
        )
    pessoas = set(guard.checked_usuario_ids)
    agora = timezone.now().isoformat()
    novas = [
        {
            "usuario_id": p.usuario_id,
            "outro_id": a.ref_id,
            "caso": a.caso,
            "impressao": a.impressao,
            "por": por,
            "em": agora,
        }
        for p in guard.avisos
        for a in p.avisos
        if not a.confirmado
    ]
    pares_novos = {(e["usuario_id"], e["outro_id"]) for e in novas}
    mantidas = [
        e
        for e in atuais
        if e["usuario_id"] in pessoas
        and (e["usuario_id"], e["outro_id"]) not in pares_novos
        and e["outro_id"] in outros
        and impressao_do_par(solicitacao, outros[e["outro_id"]]) == e["impressao"]
    ]
    guard.confirmados_agora = novas
    if mantidas + novas != atuais:
        solicitacao.alertas_confirmados = mantidas + novas
        solicitacao.save(update_fields=["alertas_confirmados"])


def resumo_das_confirmacoes(entradas: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """O que vai no AuditLog de quem confirmou (quem e quando são os do próprio registro)."""
    return [{k: e[k] for k in ("usuario_id", "outro_id", "caso")} for e in entradas]


def enforce_solicitacao_availability(
    solicitacao: Solicitacao,
    *,
    action: str,
    usuario: UsuarioOuNulo,
    confirmar_alertas: Collection[str] = (),
    por: int | None = None,
    antes_de_confirmar: Callable[[GuardResult], None] | None = None,
) -> GuardResult:
    """
    Checa, bloqueia e grava as confirmações. Ponto de entrada de quem salva (create, update, approve).

    Requer transação aberta.

    Args:
        solicitacao: evento já gravado
        action: rótulo do call-site (create/update/approve/batch_approve): vai para o log e
            escolhe o verbo da mensagem de bloqueio. Não muda o que é checado nem a decisão.
        usuario: quem recebe a resposta de recusa (`raise_if_blocked`): o evento de histórico que ele não vê sai mascarado
        confirmar_alertas: chaves dos avisos (C) que quem salva confirmou
        por: id de quem confirmou
        antes_de_confirmar: recusa de quem chama, avaliada sem conflito e antes de pedir a confirmação

    Returns:
        GuardResult (ok=True) quando passa

    Raises:
        ValidationAPIError: `availability_conflict` quando algum participante tem conflito
        AlertasAConfirmarError: `alertas_a_confirmar` (409) quando falta confirmar um aviso
    """
    guard = check_solicitacao_availability(solicitacao)

    if guard.skipped_guests:
        # PA-05: convidado externo não é checável. Registrar sempre — a ausência de
        # checagem precisa ser visível, não presumida.
        logger.warning(
            "availability_guest_check_skipped",
            extra={
                "event": "availability_guest_check_skipped",
                "action": action,
                "solicitacao_id": solicitacao.pk,
                "skipped_guests": guard.skipped_guests,
            },
        )

    if not guard.ok:
        logger.info(
            "availability_blocked",
            extra={
                "event": "availability_blocked",
                "action": action,
                "solicitacao_id": solicitacao.pk,
                "blocked_usuario_ids": [p.usuario_id for p in guard.blocked],
            },
        )

    if guard.ok and antes_de_confirmar is not None:
        antes_de_confirmar(guard)
    raise_if_blocked(guard, usuario=usuario, action=action, confirmar_alertas=confirmar_alertas)
    gravar_confirmacoes(solicitacao, guard, por=por)
    return guard
