"""
API View para grade mensal de disponibilidade.

Endpoint: GET /api/availability/monthly
Query params:
    - year: int (YYYY) - obrigatório
    - month: int (1..12) - obrigatório
    - role: str ("FORMADOR" | "COORDENADOR") - obrigatório
    - gerencia_id: int (opcional)
    - sector: str (opcional) - Filtro por nome do projeto
    - q: str (opcional) - Filtro por nome (e e-mail só se o termo não tem dígito: o e-mail pode levar o CPF)

Permissões (Bug 1 fix pós RBAC Access Policy Realignment, 2026-04-27):
    - Superusers: acesso a todas as gerências
    - Capability `view_all_availability` (grupos atribuídos por seed — SSOT em
      `functional_permissions_seed.py`; não duplicar a lista aqui p/ evitar drift):
      acesso a todas as gerências
    - Sem capability + sem gerencia_id: comportamento SUPER (permitido)
    - Sem capability + com gerencia_id: verifica EquipeGerencia

Cache Redis 5 minutos por (year, month, role, escopo, sector, q, teto de horas, visibilidade por ano).

Virada de ano (PR 3): o mês de histórico dá a grade vazia com `aviso` (só o DAT e o superusuário o abrem, com a chave de reserva ligada), e cada linha
(evento, bloqueio, deslocamento) passa pelo filtro de ano de quem pede.
"""

# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportMissingParameterType=false, reportAttributeAccessIssue=false, reportReturnType=false, reportArgumentType=false, reportUntypedBaseClass=false, reportMissingTypeArgument=false, reportOptionalMemberAccess=false, reportCallIssue=false, reportUntypedFunctionDecorator=false, reportMissingTypeStubs=false

from __future__ import annotations

import hashlib
import json
import logging
from typing import Any

from django.core.cache import cache
from django.db.models import QuerySet
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from drf_spectacular.utils import OpenApiParameter, extend_schema

from apps.core.models import EquipeGerencia
from apps.core.permissions import HasSectorAccess
from apps.core.rbac.policies import CanViewAllAvailability
from apps.core.serializers.openapi_critical_contract import (
    MonthlyAvailabilityErrorResponseSerializer,
    MonthlyAvailabilityResponseSerializer,
)
from apps.core.services import visibilidade_ano
from apps.core.services.config_service import parametros_disponibilidade
from apps.core.services.monthly_grid_service import build_monthly_grid, com_o_aviso_do_historico

logger = logging.getLogger(__name__)


def chave_cache_grade(
    *,
    monthly_ver: int,
    year: int,
    month: int,
    role: str,
    escopo: str,
    sector: str | None,
    q: str | None,
    teto: Any,
    visibilidade: str,
    mes_visivel: bool,
) -> str:
    """Chave de cache da Grade: hash do JSON dos parâmetros (F8, scan 16/10/2026).

    Virada de ano (PR 3): `visibilidade` (`impressao_visibilidade(user)`: a classe de quem lê, o ano vigente e a carência) e
    `mes_visivel` entram na chave de TODOS os escopos. Os baldes `wide` (superusuário, DAT e Controle) e `gerencia:{id}` (o DAT
    que filtra a gerência e quem tem papel nela) juntam quem vê o histórico e quem não vê: sem isto a grade que o DAT guardou
    seria servida ao Controle ou à gerente. A impressão muda sozinha na meia-noite de 01/01 e do corte.

    Antes a chave juntava a entrada crua com ':' e trocava o setor ausente por '*': `sector=*`
    caía na chave da grade sem filtro (e a envenenava com uma grade vazia) e um ':' no setor ou na
    busca deslocava os campos. No JSON cada valor fica no seu lugar e o setor ausente é `null`.
    Normaliza como a grade: setor sem espaço nas pontas (vazio = sem filtro), busca sem caixa.
    """
    setor = (sector or "").strip() or None
    busca = (q or "").strip().lower()
    parametros = json.dumps(
        [year, month, role, escopo, setor, busca, str(teto), visibilidade, mes_visivel], ensure_ascii=False
    )
    return f"monthly:v14:{monthly_ver}:{hashlib.sha256(parametros.encode('utf-8')).hexdigest()}"


class MonthlyAvailabilityView(APIView):
    """
    API para consultar grade mensal de disponibilidade.

    GET /api/availability/monthly?year=2025&month=10&role=FORMADOR[&gerencia_id=2][&sector=...][&q=...]

    Permissões (conforme PLAN_multi_sector_availability.md):
        - Superusers: acesso a todas as gerências
        - Controle: BLOQUEADO
        - Com gerencia_id: verifica se usuário pertence à gerência
        - Sem gerencia_id: escopo filtrado por gerências vinculadas do usuário

    Returns:
        {
            "days": int,
            "legend": {...},
            "people": [...],
            "cells": {...},
            "details_index": {...}
        }
    """

    # Bug 1 fix (2026-04-27): camada de tradução semântica.
    # Quem tem capability `view_all_availability` (grupos por seed — SSOT em
    # functional_permissions_seed.py; Coord/Apoio ficam scoped por setor vinculado,
    # não recebem a cap) bypassa scope. Quem não tem cai em HasSectorAccess
    # (verificação por gerencia_id via EquipeGerencia).
    permission_classes = [IsAuthenticated, CanViewAllAvailability | HasSectorAccess]  # type: ignore[list-item]

    @extend_schema(
        summary="Grade mensal de disponibilidade",
        parameters=[
            OpenApiParameter(
                name="year",
                location=OpenApiParameter.QUERY,
                required=True,
                type=int,
            ),
            OpenApiParameter(
                name="month",
                location=OpenApiParameter.QUERY,
                required=True,
                type=int,
            ),
            OpenApiParameter(
                name="role",
                location=OpenApiParameter.QUERY,
                required=True,
                type=str,
                enum=["FORMADOR", "COORDENADOR"],
            ),
            OpenApiParameter(
                name="gerencia_id",
                location=OpenApiParameter.QUERY,
                required=False,
                type=int,
            ),
            OpenApiParameter(
                name="sector",
                location=OpenApiParameter.QUERY,
                required=False,
                type=str,
            ),
            OpenApiParameter(
                name="q",
                location=OpenApiParameter.QUERY,
                required=False,
                type=str,
            ),
        ],
        responses={
            200: MonthlyAvailabilityResponseSerializer,
            400: MonthlyAvailabilityErrorResponseSerializer,
            500: MonthlyAvailabilityErrorResponseSerializer,
        },
        tags=["availability"],
    )
    def get(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        # Validação de parâmetros básicos
        try:
            year = int(request.GET.get("year", 0))
            month = int(request.GET.get("month", 0))
        except (ValueError, TypeError):
            return Response(
                {"error": "Parâmetros 'year' e 'month' devem ser inteiros válidos."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if year < 1900 or year > 2100:
            return Response(
                {"error": "Ano inválido (deve estar entre 1900 e 2100)."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if month < 1 or month > 12:
            return Response(
                {"error": "Mês inválido (deve estar entre 1 e 12)."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        role = request.GET.get("role", "").upper()
        if role not in ["FORMADOR", "COORDENADOR"]:
            return Response(
                {"error": "Parâmetro 'role' deve ser 'FORMADOR' ou 'COORDENADOR'."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Virada de ano (PR 3): o mês que acaba antes do primeiro dia visível é histórico. Desligado, `mes_visivel` é sempre
        # verdadeiro. Ajustes A (R3 e R2): o mês de histórico também é montado, só com o que a pessoa vê (o bloqueio e o
        # deslocamento que ainda valem, o que cruza a virada), e vira a grade vazia com o aviso se não sobrar nenhuma marca
        # (`com_o_aviso_do_historico`); a decisão é do que a própria grade devolveu, nunca de registro de outro escopo.
        visivel = visibilidade_ano.mes_visivel(request.user, year, month)

        sector = request.GET.get("sector", None)
        q = request.GET.get("q", None)

        # Obter gerencia_id (opcional - se omitido, assume SUPER)
        gerencia_id_str = request.GET.get("gerencia_id", None)
        gerencia_id: int | None = None

        if gerencia_id_str:
            try:
                gerencia_id = int(gerencia_id_str)
            except (ValueError, TypeError):
                return Response(
                    {"error": "Parâmetro 'gerencia_id' deve ser um inteiro válido."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        # Sem gerencia_id, restringir escopo para evitar vazamento global:
        # - Perfis amplos (super/capability view_all_availability): visão ampla
        # - Demais perfis: limitar aos usuários das gerências vinculadas
        #
        # Epic 3.2 RBAC Refactor (2026-04-23): hardcoded
        # `groups.filter(name__in=["Superintendência", "Gerência", "Diretoria"])`
        # substituído por capability. user_has_any_perm trata superuser bypass
        # internamente.
        from apps.core.rbac_helpers import user_has_any_perm

        allowed_user_ids: list[int] | None = None
        cache_scope = "global"
        if gerencia_id is None:
            has_wide_scope = user_has_any_perm(request.user, "view_all_availability")
            if has_wide_scope:
                cache_scope = "wide"
            else:
                # PR 9: as gerências onde a pessoa tem papel G/C/A (as mesmas do `HasSectorAccess`).
                user_gerencia_ids = list(EquipeGerencia.gerencias_de_atuacao(request.user))
                if user_gerencia_ids:
                    # PERF-SQL-04: filter nulls at DB level instead of Python
                    allowed_user_ids = list(
                        EquipeGerencia.vigentes_com_escopo_em()
                        .filter(
                            gerencia_id__in=user_gerencia_ids,
                            usuario_id__isnull=False,
                        )
                        .values_list("usuario_id", flat=True)
                        .distinct()
                    )
                else:
                    # Usuário sem vínculo explícito: restringe ao próprio usuário
                    user_id: int = request.user.id  # type: ignore[assignment]
                    allowed_user_ids = [user_id]
                cache_scope = f"user:{request.user.id}"
        else:
            cache_scope = f"gerencia:{gerencia_id}"

        # ASQ-007: versão da grade na chave. Item 38: a versão é uma só para todos que olham — a
        # mudança na agenda de qualquer pessoa invalida a grade de quem a vê.
        from apps.core.utils.cache_utils import get_monthly_cache_version

        monthly_ver = get_monthly_cache_version()
        # Vigência (EquipeGerencia) NÃO entra na chave: o TTL curto (_ttl_with_jitter,
        # ~5min) já limita a defasagem de uma expiração de vínculo exatamente como
        # já limita o toggle de `ativo` (não há signal EquipeGerencia→cache). Pôr
        # `localdate()` aqui só criaria um burst diário de cache-miss sem ganho real.
        # O teto da contagem de horas (Configurações) entra na chave: salvar um teto novo
        # vale já na consulta seguinte. v6: CH com teto por evento (05/10/2026). v7: S5, sem CPF
        # no nome nem no e-mail e `q` sem e-mail se tem dígito (16/10/2026): a grade em cache levava os dois.
        # v8: chave por hash dos parâmetros (F8). v9: aba Coordenadores pela regra de ocupação
        # (`ocupa_agenda_q`; item 38, 20/10/2026): a grade em cache marcava quem não acompanha. v10:
        # detalhe em toda célula. v11: Gerente/Apoio formador nos Coordenadores da Superintendência. v12: `pendentes` e
        # o `pendente` do detalhe na Superintendência (17/12/2026): a grade guardada antes não leva a marca. v14: a visibilidade
        # por ano (impressão e mês visível) entra na chave (virada de ano, PR 3): a grade do DAT não serve ao Controle.
        teto = parametros_disponibilidade()["AVAILABILITY_DAILY_LIMIT_HOURS"]
        visibilidade = visibilidade_ano.impressao_visibilidade(request.user)
        cache_key = chave_cache_grade(
            monthly_ver=monthly_ver,
            year=year,
            month=month,
            role=role,
            escopo=cache_scope,
            sector=sector,
            q=q,
            teto=teto,
            visibilidade=visibilidade,
            mes_visivel=visivel,
        )

        # Tentar buscar do cache
        cached_data = cache.get(cache_key)
        if cached_data is not None:
            return Response(com_o_aviso_do_historico(cached_data, year, month, mes_aberto=visivel))

        # Compor grade
        try:
            data = build_monthly_grid(
                year=year,
                month=month,
                role=role,
                gerencia_id=gerencia_id,
                sector=sector,
                q=q,
                allowed_user_ids=allowed_user_ids,
                para=request.user,
            )
        except Exception as e:
            logger.exception("Erro ao compor grade mensal: %s", e)
            return Response(
                {"error": "Erro ao compor grade mensal."},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        # Virada de ano (F4 do #2504): a chave de reserva pode virar ENQUANTO a grade é montada (o `save()` do `Config` no meio da
        # requisição). A chave do cache saiu da impressão de antes e a montagem pode ter lido a de depois: guardar assim serviria a
        # grade do histórico a quem não o vê (ou a podada a quem o vê). Relê a impressão; se mudou, responde e não guarda. A impressão
        # (classe, ano vigente e carência) carrega tudo o que decide `mes_visivel`, então reler o mês seria redundante.
        if visibilidade_ano.impressao_visibilidade(request.user) != visibilidade:
            return Response(data)

        # ASQ-007: TTL with jitter to prevent cache stampede
        from apps.core.utils.cache_utils import _ttl_with_jitter

        cache.set(cache_key, data, _ttl_with_jitter())

        return Response(com_o_aviso_do_historico(data, year, month, mes_aberto=visivel))
