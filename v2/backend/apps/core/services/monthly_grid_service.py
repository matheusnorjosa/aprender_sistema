"""
Service para compor grade mensal de disponibilidade.

Retorna uma grade mensal (ano/mês) com códigos por dia/pessoa:
- E: 1 evento
- 2: ≥2 eventos
- P: bloqueio parcial (sem evento, sem deslocamento)
- T: bloqueio total (sem evento, sem deslocamento)
- X: evento + bloqueio (com ou sem deslocamento)
- D: deslocamento apenas (sem eventos, sem bloqueios)
- D1: evento + deslocamento (sem bloqueio)

Precedência: X > D1 > 2 > E > T/P > D

Na visão da Superintendência (`gerencia_id` da gerência `GERENCIA_APROVADORA_NOME`), o evento PENDENTE de aprovação
do fluxo SUPER de alguém da lista marca o dia à parte (`pendentes`, as células "linha:coluna"), sem mexer no código
nem em horas ou choque; o detalhe da célula o lista com `pendente: true` (decisão de 17/12/2026). Quem abre
a grade da Superintendência (Gerente, Coordenador e Apoio vigentes lá) vê todos os pendentes: exceção consciente
à regra de escopo das solicitações, só nesta grade.

Calcula CH mês/ano (services/horas_formacao.py, teto por evento). Não há ranking de pessoas.
Details_index para toda célula com código: eventos, depois deslocamentos, depois bloqueios, cada
item com `tipo_item`. Nunca leva o motivo do bloqueio nem a observação do deslocamento (podem ser
pessoais).
"""

# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportMissingParameterType=false, reportOptionalMemberAccess=false, reportCallIssue=false, reportOptionalSubscript=false, reportArgumentType=false, reportMissingTypeStubs=false, reportAttributeAccessIssue=false, reportReturnType=false, reportGeneralTypeIssues=false, reportIndexIssue=false, reportOperatorIssue=false, reportUnknownLambdaType=false, reportMissingTypeArgument=false, reportUndefinedVariable=false

from __future__ import annotations

import calendar
from collections import defaultdict
from datetime import date, datetime, timedelta
from functools import reduce
from operator import or_
from typing import Any

from django.db.models import Q
from django.utils import timezone

from apps.core.models import (
    AvailabilityBlock,
    Deslocamento,
    EquipeGerencia,
    Gerencia,
    Participation,
    Solicitacao,
    Usuario,
)
from apps.core.pii import busca_por_nome, email_sem_cpf
from apps.core.rbac.helpers import GERENCIA_APROVADORA_NOME
from apps.core.rbac.policies import ESCOPO_SUPERINTENDENCIA_Q
from apps.core.services.availability_service import (
    ENFORCED_ROLES,
    cancelado_confirmado_q,
    coordenador_ocupante,
    ocupa_agenda_q,
)
from apps.core.services.horas_formacao import horas_formacao
from apps.core.services.solicitacao_projetos import q_tem_projeto
from apps.core.services.visibilidade_ano import (
    UsuarioOuNulo,
    janela_visivel,
    q_visivel_datado,
    q_visivel_solicitacao,
    q_visivel_vigente,
)
from apps.core.types import UserId


def build_monthly_grid(
    *,
    year: int,
    month: int,
    role: str,
    gerencia_id: int | None = None,
    sector: str | None = None,
    q: str | None = None,
    allowed_user_ids: list[UserId] | None = None,
    para: UsuarioOuNulo,
) -> dict[str, Any]:
    """
    Compõe grade mensal de disponibilidade por pessoa (role).

    Args:
        year: Ano (YYYY)
        month: Mês (1..12)
        role: "FORMADOR" ou "COORDENADOR". Na aba COORDENADOR o dia marca os eventos que
            ocupam a agenda pela regra do motor de conflito (`ocupa_agenda_q`): formador,
            coordenador além do responsável (03/11/2026), ou responsável que acompanha (decisão do
            dono, 05/10/2026)
        gerencia_id: ID da gerência para filtrar. Quando especificado, filtra
            participações e eventos apenas dessa gerência. Quando None, mantém
            comportamento legado (apenas fluxo SUPER).
        sector: Filtro opcional pelo nome de um dos projetos do evento (#2036: qualquer vaga)
        q: Filtro opcional por nome (icontains); o e-mail só entra quando o termo não tem
            dígito (acha "Conceição" por "conceicao" sem virar oráculo de CPF). Só filtra as
            linhas: a CH de quem sobra é a mesma.
        allowed_user_ids: Lista de IDs de usuários permitidos (None = todos)
        para: quem VÊ a grade (virada de ano, PR 3). OBRIGATÓRIO, sem valor padrão (R6 do #2501: o padrão `None` abria sem
            filtro e um chamador novo que o esquecesse entregava o histórico). Com ele (e o interruptor ligado), o evento, o
            bloqueio e o deslocamento de histórico que ele não vê saem da grade, das pessoas listadas por participação e da
            CH. `para=None` escrito de propósito é a máquina (o `bench_monthly_grid`): nada é filtrado, como hoje. O mês de
            histórico sem nada que ainda valha é da view (`mes_visivel`, `com_o_aviso_do_historico`).

    Returns:
        {
            "days": [1, 2, 3, ..., ND] (lista de dias do mês),
            "legend": {...},
            "people": [{"id", "name", "email", "ch_month", "ch_year"}],
            "cells": [[code_row0_day1, ...], [code_row1_day1, ...]] (matriz 2D),
            "details_index": {"row:day": [{"tipo_item": "evento"|"deslocamento"|"bloqueio", ...}]},
            "pendentes": ["row:day", ...] (células com evento pendente; só na Superintendência)
        }
    """
    tz = timezone.get_current_timezone()
    # Só na visão da Superintendência o evento pendente (SUPER) entra, como marca à parte.
    com_pendentes = (
        gerencia_id is not None and Gerencia.objects.filter(pk=gerencia_id, nome=GERENCIA_APROVADORA_NOME).exists()
    )

    # Limites do mês em TZ local
    first_day = date(year, month, 1)
    if month == 12:
        last_day = date(year + 1, 1, 1) - timedelta(days=1)
    else:
        last_day = date(year, month + 1, 1) - timedelta(days=1)

    days_in_month = last_day.day

    # Limites do ano em TZ local
    year_start = date(year, 1, 1)
    year_end = date(year, 12, 31)

    # Converter para datetime aware (início/fim do mês)
    month_start = timezone.make_aware(datetime.combine(first_day, datetime.min.time()), tz)
    month_end = timezone.make_aware(datetime.combine(last_day, datetime.max.time()), tz)

    # 1. Pessoas - estratégia depende de gerencia_id
    if gerencia_id is not None:
        # Quando gerencia_id especificado: buscar membros da equipe via EquipeGerencia
        # Mapear role para papel no EquipeGerencia
        papel_map = {"FORMADOR": "FORMADOR", "COORDENADOR": "COORDENADOR"}
        papel = papel_map.get(role, role)

        da_tabela = Q(papel=papel)
        if role == "COORDENADOR":
            # Só na Superintendência: o Gerente ou Apoio dela que atua como formador também entra aqui
            # (decisão de produto, 14/12/2026). Evento de qualquer data; o cancelado na agenda não conta.
            formadores_super = Participation.objects.filter(
                role=Participation.Role.FORMADOR,
                solicitacao__status="aprovado",
                solicitacao__projeto__fluxo="SUPER",
            ).exclude(cancelado_confirmado_q("solicitacao__"))
            if para is not None:  # a pessoa que só atuou em evento de histórico não entra por causa dele
                formadores_super = formadores_super.filter(
                    q_visivel_datado(para, "solicitacao__inicio", "solicitacao__fim")
                )
            da_tabela |= Q(
                gerencia__nome=GERENCIA_APROVADORA_NOME,
                papel__in=("GERENTE", "APOIO"),
                usuario_id__in=formadores_super.values("usuario_id"),
            )

        equipe_qs = EquipeGerencia.vigentes_em().filter(da_tabela, gerencia_id=gerencia_id)

        user_ids = list(set(equipe_qs.values_list("usuario_id", flat=True)))
    else:
        # Fallback para comportamento anterior (via Participation, apenas fluxo SUPER). Na aba
        # Coordenadores entra também o coordenador além do responsável (COORD_ACOMPANHA, 03/11/2026).
        participations_qs = Participation.objects.filter(
            role__in=(role, Participation.Role.COORD_ACOMPANHA) if role == "COORDENADOR" else (role,)
        )
        participations_qs = participations_qs.filter(solicitacao__projeto__fluxo="SUPER")
        da_aba = participations_qs  # quem já é da aba, de qualquer ano: o universo da licença abaixo
        if para is not None:  # a pessoa que só atuou em evento de histórico não entra por causa dele
            participations_qs = participations_qs.filter(
                q_visivel_datado(para, "solicitacao__inicio", "solicitacao__fim")
            )

        user_ids = list(set(participations_qs.values_list("usuario_id", flat=True)))
        if para is not None and janela_visivel(para) is not None:
            # A8 (decisão de Matheus, 29/12/2026): quem não vê o histórico deixaria de ver na aba a pessoa que só aparecia por um evento de
            # histórico, mesmo com licença que ainda vale. A licença vigente no mês (o mesmo `q_visivel_vigente` que marca o dia) mantém a
            # pessoa na aba, mas só quem já era dela (participação no papel da aba, de qualquer ano): a licença de quem nunca esteve ali não a
            # põe lá. Quem vê tudo e o interruptor desligado seguem a consulta de sempre (sem estas duas consultas).
            do_universo = da_aba.values("usuario_id")
            com_bloqueio = AvailabilityBlock.objects.filter(
                status="aprovado", usuario_id__in=do_universo, inicio__lt=month_end, fim__gt=month_start
            ).filter(q_visivel_vigente(para, "inicio", "fim", com_hora=True))
            com_deslocamento = Deslocamento.objects.filter(
                usuario_id__in=do_universo, start_date__lte=last_day, end_date__gte=first_day
            ).filter(q_visivel_vigente(para, "start_date", "end_date", com_hora=False))
            user_ids = list(
                set(user_ids)
                | set(com_bloqueio.values_list("usuario_id", flat=True))
                | set(com_deslocamento.values_list("usuario_id", flat=True))
            )

    # Filtrar por IDs permitidos (se fornecido). Converter para set torna a
    # intersecção O(U) ao invés de O(U × len(allowed)).
    if allowed_user_ids is not None:
        allowed_set = set(allowed_user_ids)
        user_ids = [uid for uid in user_ids if uid in allowed_set]

    if not user_ids:
        return _grade_vazia(days_in_month, com_pendentes)

    # 1.5. CH mês e ano por usuário: a contagem única de horas de formação (teto por
    # evento, dia do início, formador + responsável que acompanha, qualquer projeto;
    # decisão do dono, 05/10/2026). Vale para as duas abas e não segue o filtro `sector`:
    # é a CH da pessoa, a mesma do painel de Equipe. Uma chamada para o ano inteiro; o mês
    # sai dos dias dele.
    ch_month_by_user: dict[int, float] = {}
    ch_year_by_user: dict[int, float] = {}
    horas = horas_formacao(user_ids, de=year_start, ate=year_end, para=para)
    for uid, ch in horas.items():
        ch_year_by_user[uid] = round(ch.total, 2)
        ch_month_by_user[uid] = round(sum(h for dia, h in ch.por_dia.items() if dia.month == month), 2)

    # 1.7. Busca por nome: só agora, e só tira linhas.
    if q and q.strip():
        user_ids = list(
            Usuario.objects.filter(id__in=user_ids)
            .filter(busca_por_nome(q.strip().lower()))
            .values_list("id", flat=True)
        )
        if not user_ids:
            return _grade_vazia(days_in_month, com_pendentes)

    # 2. Eventos aprovados do mês (por pessoa) e, na Superintendência, os pendentes do fluxo SUPER, que só marcam o
    # dia (`pendentes_by_user_day`). Coordenadores: só o que ocupa a agenda, a mesma regra do motor de conflito
    # (o responsável que não acompanha não ocupa).
    status_q = Q(status="aprovado")
    if com_pendentes:
        status_q |= Q(status="pendente") & ESCOPO_SUPERINTENDENCIA_Q
    if role == "COORDENADOR":
        events_q = Solicitacao.objects.filter(status_q).filter(reduce(or_, (ocupa_agenda_q(uid) for uid in user_ids)))
    else:
        # Formadores: o dia marca o que ocupa a agenda, como a CH (`horas_formacao`): o papel
        # (`ENFORCED_ROLES`: formador e coordenador além do responsável, 03/11/2026) ou ser o
        # responsável que acompanha (sem a FK, quem criou). A lista de pessoas da aba não muda. É o
        # `ocupa_agenda_q` em lote (um `IN` em vez de um OR por pessoa).
        responsavel_da_lista = Q(coordenador_id__in=user_ids) | Q(coordenador__isnull=True, usuario_id__in=user_ids)
        events_q = Solicitacao.objects.filter(status_q).filter(
            Q(participations__role__in=ENFORCED_ROLES, participations__usuario_id__in=user_ids)
            | (Q(coordenador_acompanha=True) & responsavel_da_lista)
        )
    events_q = events_q.filter(
        # Interseção com o mês: evento.inicio < month_end AND evento.fim > month_start
        inicio__lt=month_end,
        fim__gt=month_start,
    ).exclude(
        # O evento cancelado na agenda (CON-08 B) não vai acontecer: não marca o dia (decisão do dono, 24/11/2026).
        cancelado_confirmado_q()
    )
    if para is not None:  # virada de ano: o evento de histórico que `para` não vê não marca o dia nem entra no detalhe
        events_q = events_q.filter(q_visivel_solicitacao(para))

    if sector and sector.strip():
        events_q = events_q.filter(q_tem_projeto(nome__iexact=sector.strip()))

    # Nota: NÃO filtrar eventos por gerência aqui.
    # Quando gerencia_id é especificado, mostramos os MEMBROS daquela gerência,
    # mas exibimos TODOS os seus eventos (de qualquer projeto) para ter visão
    # completa da disponibilidade.

    # Select FKs directly but skip prefetch of Participations. We will
    # fetch participant ids in a single batched values_list query below,
    # which is cheaper than materializing the RelatedManager for each
    # event (#777 phase 2).
    # `.distinct()`: o filtro por `participations__...` faz JOIN com Participation
    # e materializa uma linha por participante. Sem o DISTINCT, o mesmo evento
    # apareceria N vezes em `events` e seria redistribuído N vezes abaixo,
    # inflando CH, contagem de eventos (código "2" em vez de "E") e detalhes.
    # As colunas do SELECT (Solicitacao + municipio/tipo_evento via select_related)
    # são determinísticas por evento, então o DISTINCT colapsa só as cópias. (#1630)
    events_q = events_q.select_related("municipio", "tipo_evento", "coordenador", "usuario").distinct()
    events = list(events_q)

    # Batch fetch participants for every event in one query. Returns a flat
    # list of (solicitacao_id, usuario_id) tuples, indexed below.
    event_ids = [e.id for e in events]
    # set: a mesma pessoa em dois papéis ocupantes do mesmo evento conta um evento só.
    event_to_users: dict[int, set[int]] = defaultdict(set)
    if event_ids:
        for sol_id, uid in Participation.objects.filter(
            solicitacao_id__in=event_ids,
            role__in=ENFORCED_ROLES,
            usuario_id__in=user_ids,
        ).values_list("solicitacao_id", "usuario_id"):
            event_to_users[sol_id].add(uid)
    # O responsável que acompanha (nas duas abas, para quem está na lista dela).
    ids = set(user_ids)
    for event in events:
        ocupante = coordenador_ocupante(event)
        if ocupante is not None and ocupante.pk in ids:
            event_to_users[event.id].add(ocupante.pk)

    # 3. Bloqueios aprovados
    blocks_q = AvailabilityBlock.objects.filter(
        status="aprovado",
        usuario_id__in=user_ids,
        inicio__lt=month_end,
        fim__gt=month_start,
    ).select_related("usuario")
    if (
        para is not None
    ):  # virada de ano: o bloqueio de histórico que `para` não vê não marca o dia (o que ainda vale marca)
        blocks_q = blocks_q.filter(q_visivel_vigente(para, "inicio", "fim", com_hora=True))
    blocks = list(blocks_q)

    # 3.5. Deslocamentos do mês
    deslocamentos_q = Deslocamento.objects.filter(
        usuario_id__in=user_ids,
        start_date__lte=last_day,
        end_date__gte=first_day,
    ).select_related("usuario")
    if (
        para is not None
    ):  # virada de ano: o deslocamento de histórico que `para` não vê não marca o dia (o que ainda vale marca)
        deslocamentos_q = deslocamentos_q.filter(q_visivel_vigente(para, "start_date", "end_date", com_hora=False))
    deslocamentos = list(deslocamentos_q)

    # 4. Acumuladores — dicts flat, chaveados por (uid, day_num). Cheaper
    # than triple-nested dict access, especially on hot paths (#777 phase 2).
    user_ids_set = set(user_ids)
    events_by_user_day: dict[tuple[int, int], list[Any]] = defaultdict(list)
    pendentes_by_user_day: dict[tuple[int, int], list[Any]] = defaultdict(list)
    blocks_by_user_day: dict[tuple[int, int], list[Any]] = defaultdict(list)
    desloc_by_user_day: dict[tuple[int, int], list[Any]] = defaultdict(list)

    month_last_day = last_day  # local date, end-of-month clamp

    # 5. Distribuir eventos por dia/pessoa. Pré-filtramos o intervalo por dia
    # para o mês corrente uma única vez, eliminando o `if current.month == month`
    # do inner loop.
    for event in events:
        event_start_local = event.inicio.astimezone(tz).date()
        event_end_local = event.fim.astimezone(tz).date()

        # Clamp no intervalo do mês.
        day_start = event_start_local if event_start_local > first_day else first_day
        day_end = event_end_local if event_end_local < month_last_day else month_last_day
        if day_start > day_end:
            # Evento que toca apenas meses adjacentes — sem distribuição.
            continue

        event_users = event_to_users.get(event.id, ())
        destino = pendentes_by_user_day if event.status == "pendente" else events_by_user_day
        current = day_start
        while current <= day_end:
            day_num = current.day
            for uid in event_users:
                destino[(uid, day_num)].append(event)
            current += timedelta(days=1)

    # 6. Distribuir bloqueios por dia/pessoa
    for block in blocks:
        uid = block.usuario_id
        if uid not in user_ids_set:
            continue

        block_start_local = block.inicio.astimezone(tz).date()
        block_end_local = block.fim.astimezone(tz).date()

        day_start = block_start_local if block_start_local > first_day else first_day
        day_end = block_end_local if block_end_local < month_last_day else month_last_day
        if day_start > day_end:
            continue

        current = day_start
        while current <= day_end:
            blocks_by_user_day[(uid, current.day)].append(block)
            current += timedelta(days=1)

    # 6.5. Distribuir deslocamentos por dia/pessoa
    for desloc in deslocamentos:
        uid = desloc.usuario_id
        if uid not in user_ids_set:
            continue

        day_start = desloc.start_date if desloc.start_date > first_day else first_day
        day_end = desloc.end_date if desloc.end_date < month_last_day else month_last_day
        if day_start > day_end:
            continue

        current = day_start
        while current <= day_end:
            desloc_by_user_day[(uid, current.day)].append(desloc)
            current += timedelta(days=1)

    # 7. People com CH mês/ano. Usar values() evita hidratação completa do
    # modelo Usuario (os únicos campos usados são nome/email).
    user_rows = Usuario.objects.filter(id__in=user_ids).values("id", "first_name", "last_name", "email")

    people = []
    for row in user_rows:
        uid = row["id"]
        # Replica `str(usuario)`: nome, ou "Usuario #id". Nunca o login nem o e-mail de reserva (CPF).
        full = f"{row['first_name']} {row['last_name']}".strip()
        name = full or f"Usuario #{uid}"
        people.append(
            {
                "id": uid,
                "name": name,
                "email": email_sem_cpf(row["email"]),
                "ch_month": ch_month_by_user.get(uid, 0.0),
                "ch_year": ch_year_by_user.get(uid, 0.0),
            }
        )

    # Ordenar por nome (DETERMINÍSTICO)
    people.sort(key=lambda p: p["name"])

    # 8. Derivar user_id_to_row DE people (já ordenado)
    user_id_to_row = {p["id"]: idx for idx, p in enumerate(people)}

    # 9. Gerar códigos por dia/pessoa (precedência) - MATRIZ 2D.
    # Iteramos somente sobre os users que efetivamente têm algum evento/bloqueio/
    # deslocamento naquele dia; o resto permanece "" (já pré-alocado).
    num_rows = len(people)
    cells: list[list[str]] = [["" for _ in range(days_in_month)] for _ in range(num_rows)]
    details_index: dict[str, Any] = {}
    pendentes: list[str] = []

    for p in people:
        uid = p["id"]
        row_idx = user_id_to_row[uid]

        for day_num in range(1, days_in_month + 1):
            events_day = events_by_user_day.get((uid, day_num), [])
            blocks_day = blocks_by_user_day.get((uid, day_num), [])
            deslocamentos_day = desloc_by_user_day.get((uid, day_num), [])
            pendentes_day = pendentes_by_user_day.get((uid, day_num), [])

            n_events = len(events_day)
            has_event = n_events > 0
            has_block = bool(blocks_day)
            has_desloc = bool(deslocamentos_day)

            # Precedência: X > D1 > 2 > E > T/P > D
            if has_event and has_block:
                code = "X"
            elif has_event and has_desloc:
                code = "D1"
            elif n_events >= 2:
                code = "2"
            elif n_events == 1:
                code = "E"
            elif has_block:
                code = "T" if any(b.tipo == "T" for b in blocks_day) else "P"
            elif has_desloc:
                code = "D"
            elif pendentes_day:
                code = ""  # só o evento pendente: a marca abre o detalhe, sem código
            else:
                continue  # cell already ""

            col_idx = day_num - 1
            cells[row_idx][col_idx] = code

            # Todo quadradinho abre detalhe (27/11/2026): eventos, os pendentes (17/12/2026), deslocamentos, bloqueios.
            details_index[f"{row_idx}:{col_idx}"] = (
                [_event_to_detail(e, tz) for e in events_day]
                + [_event_to_detail(e, tz) for e in pendentes_day]
                + [_desloc_to_detail(d) for d in deslocamentos_day]
                + [_block_to_detail(b, tz) for b in blocks_day]
            )
            if pendentes_day:
                pendentes.append(f"{row_idx}:{col_idx}")

    return {
        "days": list(range(1, days_in_month + 1)),
        "legend": _build_legend(com_pendentes),
        "people": people,
        "cells": cells,
        "details_index": details_index,
        "pendentes": pendentes,
    }


AVISO_MES_DO_HISTORICO = "Mês do histórico"


def grade_do_mes_de_historico(year: int, month: int) -> dict[str, Any]:
    """A grade de um mês que quem pede não vê (virada de ano, `mes_visivel`): os dias e a legenda, sem linha nenhuma, com o aviso.

    Não consulta o banco: não monta pessoa, evento, bloqueio nem deslocamento.
    """
    return {**_grade_vazia(calendar.monthrange(year, month)[1]), "aviso": AVISO_MES_DO_HISTORICO}


def com_o_aviso_do_historico(grade: dict[str, Any], year: int, month: int, *, mes_aberto: bool) -> dict[str, Any]:
    """A grade já montada (por `build_monthly_grid(para=quem pede)`, que só marca o que a pessoa vê) de um mês que
    `mes_visivel` conta como histórico (R3 e R2 do #2501, ajustes A).

    Mês aberto (`mes_aberto`): a grade como veio. Mês de histórico SEM nenhuma marca visível (nada que ainda valha, nenhum
    evento da cláusula de 31/12): a grade vazia com o aviso, como antes (nem a lista de pessoas sai). COM marca (a licença
    de 15/12 a 31/03, o bloqueio de 31/12 a 01/01): a grade montada, que só tem o que a pessoa vê, e o aviso, que diz que o
    resto do mês é histórico. Só decide pelo que a própria grade devolveu, que já é o recorte de quem pede: não depende de
    registro de outro escopo.
    """
    if mes_aberto:
        return grade
    if not grade["details_index"]:
        return grade_do_mes_de_historico(year, month)
    return {**grade, "aviso": AVISO_MES_DO_HISTORICO}


def _grade_vazia(days_in_month: int, com_pendentes: bool = False) -> dict[str, Any]:
    """Grade sem ninguém: os dias e a legenda, sem linhas."""
    return {
        "days": list(range(1, days_in_month + 1)),
        "legend": _build_legend(com_pendentes),
        "people": [],
        "cells": [],
        "details_index": {},
        "pendentes": [],
    }


def _event_to_detail(event: Solicitacao, tz) -> dict[str, Any]:
    """
    Converte evento para formato de detalhe.

    Args:
        event: Solicitacao
        tz: Timezone local

    Returns:
        {
            "id": int,
            "municipio": str,
            "data": str (YYYY-MM-DD local),
            "inicio": str (HH:MM local),
            "fim": str (HH:MM local),
            "tipo": str
        }
    """
    start_local = event.inicio.astimezone(tz)
    end_local = event.fim.astimezone(tz)

    detalhe = {
        "tipo_item": "evento",
        "id": event.id,
        "municipio": event.municipio.nome if event.municipio else "",
        "data": start_local.strftime("%Y-%m-%d"),
        "inicio": start_local.strftime("%H:%M"),
        "fim": end_local.strftime("%H:%M"),
        "tipo": event.tipo_evento.nome,
    }
    if event.status == "pendente":
        detalhe["pendente"] = True  # a tela escreve "Pendente de aprovação" (só na Superintendência)
    return detalhe


def _desloc_to_detail(desloc: Deslocamento) -> dict[str, Any]:
    """Deslocamento no detalhe da célula: datas em YYYY-MM-DD. Sem `observacao` (pode ser pessoal)."""
    return {
        "tipo_item": "deslocamento",
        "id": desloc.pk,
        "origem": desloc.origem,
        "destino": desloc.destino,
        "inicio": desloc.start_date.isoformat(),
        "fim": desloc.end_date.isoformat(),
        "meio_transporte": desloc.get_meio_transporte_display() or "",
    }


def _block_to_detail(block: AvailabilityBlock, tz) -> dict[str, Any]:
    """Bloqueio no detalhe da célula: "Total"/"Parcial", datas e horário locais. Sem `motivo` (pode ser pessoal).

    As datas vão junto porque o bloqueio pode durar vários dias: no dia do meio, só HH:MM enganaria.
    """
    inicio = block.inicio.astimezone(tz)
    fim = block.fim.astimezone(tz)
    return {
        "tipo_item": "bloqueio",
        "id": block.pk,
        "tipo": block.get_tipo_display(),
        "data_inicio": inicio.strftime("%Y-%m-%d"),
        "data_fim": fim.strftime("%Y-%m-%d"),
        "inicio": inicio.strftime("%H:%M"),
        "fim": fim.strftime("%H:%M"),
    }


def _build_legend(com_pendentes: bool = False) -> dict[str, Any]:
    """Constrói legenda de códigos; `pendente` (a bolinha cinza) só na visão da Superintendência."""
    legenda = {
        "E": "1 evento",
        "2": "≥2 eventos",
        "P": "Bloqueio parcial",
        "T": "Bloqueio total",
        "X": "Evento + bloqueio",
        "D": "Deslocamento",
        "D1": "Evento + deslocamento",
    }
    if com_pendentes:
        legenda["pendente"] = "Pendente de aprovação"
    return legenda
