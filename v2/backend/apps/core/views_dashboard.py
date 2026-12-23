"""
AS v2 - Dashboard Overview API

Endpoint consolidado para métricas do dashboard principal.
Ref: Issue #311
"""

# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportMissingParameterType=false, reportAttributeAccessIssue=false, reportReturnType=false, reportArgumentType=false, reportUntypedBaseClass=false, reportMissingTypeArgument=false, reportOptionalMemberAccess=false, reportCallIssue=false, reportUntypedFunctionDecorator=false, reportMissingTypeStubs=false

from __future__ import annotations

from datetime import timedelta

from django.db.models import Count, Q
from django.db.models.functions import Coalesce
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.request import Request
from rest_framework.response import Response

from drf_spectacular.utils import extend_schema

from apps.core.permissions import HasPerm
from apps.core.serializers.gcal_dashboard_contract import DashboardOverviewResponseSerializer
from apps.core.services.visibilidade_ano import q_visivel_datado, q_visivel_solicitacao


@extend_schema(
    responses=DashboardOverviewResponseSerializer,
    tags=["Dashboard"],
)
@api_view(["GET"])
@permission_classes([HasPerm("view_overview_dashboard")])
def dashboard_overview(request: Request) -> Response:
    """
    GET /api/dashboard/overview/

    Retorna métricas consolidadas para o dashboard principal.

    Response:
    {
        "kpis": {
            "eventos_futuros": int,
            "eventos_aprovados": int,
            "total_participantes": int,
            "aprovacoes_pendentes": int
        },
        "por_fluxo": [
            {"fluxo": "SUPER", "quantidade": int},
            {"fluxo": "NAO_SUPER", "quantidade": int}
        ],
        "por_gerencia": [
            {"gerencia": str, "quantidade": int, "porcentagem": float},
            ...
        ],
        "top_coordenadores": [
            {"nome": str, "eventos": int},
            ...
        ]
    }

    Permissions: HasPerm("view_overview_dashboard")
    """
    from .models import Participation, Solicitacao
    from .services.availability_service import cancelado_confirmado_q

    now = timezone.now()
    # O dia de Fortaleza (RD-06): o filtro `inicio__date` usa o fuso local; o dia UTC vira às 21h (#1900).
    hoje = timezone.localdate(now)

    # Base querysets. Virada de ano: todos os números saem do que a pessoa vê pelo ano, para o KPI e a lista
    # não divergirem (um número maior que a lista revelaria que o histórico existe).
    qs_all = Solicitacao.objects.filter(q_visivel_solicitacao(request.user))
    qs_aprovadas = qs_all.filter(status="aprovado")

    # KPIs
    # O cancelado na agenda (CON-08 B) segue aprovado, mas não vai acontecer (decisão do dono, 24/11/2026).
    eventos_futuros = qs_aprovadas.filter(inicio__date__gte=hoje).exclude(cancelado_confirmado_q()).count()
    eventos_aprovados = qs_aprovadas.count()

    # Total formadores distintos em solicitações aprovadas (fix #594); só o papel FORMADOR (G20)
    total_formadores = (
        Participation.objects.filter(
            q_visivel_datado(request.user, "solicitacao__inicio", "solicitacao__fim"),
            solicitacao__status="aprovado",
            usuario__isnull=False,
            role=Participation.Role.FORMADOR,
        )
        .values("usuario_id")
        .distinct()
        .count()
    )

    aprovacoes_pendentes = qs_all.filter(status="pendente").count()

    kpis = {
        "eventos_futuros": eventos_futuros,
        "eventos_aprovados": eventos_aprovados,
        "total_formadores": total_formadores,
        "aprovacoes_pendentes": aprovacoes_pendentes,
    }

    # Por Fluxo (últimos 30 dias)
    start_30d = hoje - timedelta(days=30)
    qs_30d = qs_aprovadas.filter(inicio__date__gte=start_30d)

    por_fluxo_raw = (
        qs_30d.exclude(projeto__isnull=True)
        .values("projeto__fluxo")
        .annotate(quantidade=Count("id"))
        .order_by("-quantidade")
    )

    por_fluxo = [
        {
            "fluxo": item["projeto__fluxo"] or "N/A",
            "quantidade": item["quantidade"],
        }
        for item in por_fluxo_raw
    ]

    # Por Gerência (últimos 30 dias). PR A: agrupa pela gerência (id, não funde rótulos
    # iguais) e mostra o rótulo (`nome_exibicao or nome_setor`), nunca o `nome` técnico.
    # O setor do evento: o do projeto ou, no evento sem projeto (17/12/2026), o próprio (`Solicitacao.gerencia`).
    por_gerencia_raw = (
        qs_30d.annotate(
            gerencia_do_evento=Coalesce("projeto__gerencia_id", "gerencia_id"),
            nome_exibicao=Coalesce("projeto__gerencia__nome_exibicao", "gerencia__nome_exibicao"),
            nome_setor=Coalesce("projeto__gerencia__nome_setor", "gerencia__nome_setor"),
        )
        .values("gerencia_do_evento", "nome_exibicao", "nome_setor")
        .annotate(quantidade=Count("id"))
        .order_by("-quantidade")
    )

    total_gerencia = sum(item["quantidade"] for item in por_gerencia_raw)

    # Top 5 gerências; o evento sem gerência entra na conta e fica por último, sem disputar o Top 5.
    linhas_por_gerencia = [item for item in por_gerencia_raw if item["gerencia_do_evento"]][:5] + [
        item for item in por_gerencia_raw if not item["gerencia_do_evento"]
    ]

    por_gerencia = [
        {
            "gerencia": item["nome_exibicao"] or item["nome_setor"] or "Sem gerência",
            "quantidade": item["quantidade"],
            "porcentagem": round((item["quantidade"] / total_gerencia * 100) if total_gerencia > 0 else 0, 1),
        }
        for item in linhas_por_gerencia
    ]

    # Top Coordenadores (por eventos criados nos últimos 30 dias). S5: agrupa pela conta
    # (id) e, sem nome, mostra "Usuario #id"; o login é o CPF e não sai daqui.
    top_coord_raw = (
        qs_30d.exclude(usuario__isnull=True)
        .values("usuario", "usuario__first_name", "usuario__last_name")
        .annotate(eventos=Count("id"))
        .order_by("-eventos")[:5]
    )

    top_coordenadores = []
    for item in top_coord_raw:
        first = item["usuario__first_name"] or ""
        last = item["usuario__last_name"] or ""
        nome_completo = f"{first} {last}".strip()
        top_coordenadores.append(
            {
                "nome": nome_completo or f"Usuario #{item['usuario']}",
                "eventos": item["eventos"],
            }
        )

    return Response(
        {
            "kpis": kpis,
            "por_fluxo": por_fluxo,
            "por_gerencia": por_gerencia,
            "top_coordenadores": top_coordenadores,
        }
    )
