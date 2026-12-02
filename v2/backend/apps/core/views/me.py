"""
AS v2 — Me Views

Endpoints `/api/me/*` para o usuário autenticado.

Issue #1224 (Epic 2 RBAC Access Policy Realignment): novo endpoint
`GET /api/me/events/` lista eventos onde o user é participante. Formador é
o caso primário (única página acessível por intent matrix); qualquer user
autenticado pode chamar.

Issue #1235 (Epic 4.4): `GET /api/me/policies/` expõe a lista ordenada de
PUBLIC_POLICY_KEYS que o usuário possui — contrato externo consumido pelo
frontend para menu condicional, redirects, mensagens de erro genéricas.

Type-checked with Pyright (strict mode).
"""

# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportUntypedBaseClass=false, reportMissingTypeArgument=false, reportOptionalSubscript=false, reportIndexIssue=false

from __future__ import annotations

from typing import cast

from django.contrib.auth import update_session_auth_hash
from django.db.models import Q, QuerySet
from django.http import JsonResponse
from rest_framework import generics, serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema, extend_schema_view, inline_serializer

from apps.core.api_schemas import COMMON_ERROR_RESPONSES
from apps.core.models import AuditLog, Participation, Solicitacao, Usuario
from apps.core.rbac.policies import resolve_public_policies
from apps.core.serializers.me import MeEventSerializer
from apps.core.serializers.usuario import ChangePasswordSerializer
from apps.core.services.audit import registrar_auditoria
from apps.core.services.lgpd_export_service import build_lgpd_export_data, export_counts
from apps.core.utils.net import get_client_ip

# Papéis que põem o evento em Meus Eventos de quem quer que seja; COORDENADOR só para o responsável.
_PAPEIS_QUE_CONTAM_SEMPRE = (
    Participation.Role.FORMADOR,
    Participation.Role.COORD_ACOMPANHA,
    Participation.Role.CONVIDADO,
)


@extend_schema_view(
    get=extend_schema(
        summary="Listar eventos do usuário autenticado",
        description=(
            "Retorna a lista paginada de eventos (Solicitacoes aprovadas) onde o "
            "usuário autenticado é formador, coordenador além do responsável, convidado "
            "ou o coordenador responsável (sem responsável gravado, quem criou). Quem só "
            "cadastrou o evento para outra pessoa não o vê. Qualquer user autenticado pode consumir."
        ),
        responses={
            200: MeEventSerializer(many=True),
            403: COMMON_ERROR_RESPONSES[403],
        },
        tags=["me"],
    )
)
class MeEventsListView(generics.ListAPIView):
    """
    Lista eventos em que o user autenticado é participante.

    GET /api/me/events/

    Filtros aplicados:
        - Participation do request.user como FORMADOR, COORD_ACOMPANHA ou CONVIDADO, ou como
          COORDENADOR sendo o responsável (`coordenador`; nulo, quem criou)
        - status = "aprovado" (eventos pendentes/reprovados não aparecem)

    Ordenação: -inicio (mais recente primeiro), id para desempatar (paginação estável).
    Paginação: padrão DRF (PageNumberPagination).
    """

    serializer_class = MeEventSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self) -> QuerySet[Solicitacao]:
        user = cast(Usuario, self.request.user)
        # Decisão do dono (05/11/2026): a linha COORDENADOR só conta para o responsável (FK
        # `coordenador`; nula, quem criou). Quem só cadastrou o evento para outra pessoa não o vê aqui.
        # Num único filter(): papel e pessoa valem para a MESMA Participation.
        e_responsavel = Q(coordenador=user) | Q(coordenador__isnull=True, usuario=user)
        return (
            Solicitacao.objects.filter(
                Q(participations__role__in=_PAPEIS_QUE_CONTAM_SEMPRE) | e_responsavel,
                participations__usuario=user,
                status="aprovado",
            )
            .select_related("municipio", "projeto", "projeto_2", "projeto_3", "tipo_evento", "coordenador", "usuario")
            .prefetch_related("participations__usuario")
            .order_by("-inicio", "id")
            .distinct()
        )


@extend_schema_view(
    get=extend_schema(
        summary="Listar policies do usuário autenticado",
        description=(
            "Retorna a lista ordenada das policy keys públicas que o usuário "
            "autenticado possui (subset de `PUBLIC_POLICY_KEYS`). Frontend usa "
            "esta lista para menu condicional, redirects e mensagens de erro "
            "genéricas (ex: `policies.includes('view_compras_dashboard')`).\n\n"
            "Semântica:\n"
            "- Anonymous → 403 (code NOT_AUTHENTICATED)\n"
            "- Authenticated sem capabilities → []\n"
            "- Superuser → todas as PUBLIC_POLICY_KEYS\n"
            "- User regular → subset baseado em capabilities (OR semantics)\n\n"
            "Contrato: response NUNCA contém capability codenames brutos — "
            "expõe apenas policy keys do registro público. Keys são imutáveis "
            "após release (renomear = breaking; ver `feedback_capability_policy_layer_pattern.md` §6)."
        ),
        # Schema drift (#1463 item #10): o runtime devolve um ARRAY de strings
        # (`Response(resolve_public_policies(...))`), nao `{policies: [...]}`.
        # ListSerializer(child=CharField) gera `{type: array, items: {type: string}}`.
        responses={
            200: serializers.ListSerializer(child=serializers.CharField()),
            403: COMMON_ERROR_RESPONSES[403],
        },
        tags=["me"],
    )
)
class MePoliciesView(APIView):
    """
    Lista policy keys públicas que o user autenticado possui.

    GET /api/me/policies/

    Response: JSON array de strings, ordenado alfabeticamente.
    Exemplo: `["access_audit_logs", "use_gcal", "view_compras_dashboard"]`

    Permission: `IsAuthenticated`. Anonymous → 403 (`NOT_AUTHENTICATED`). Superuser bypass.

    Implementação delega para `apps.core.rbac.policies.resolve_public_policies`
    (SSOT). Cache-aware via `user_has_any_perm` — ~15 lookups O(1) por request
    após primeiro hit.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        return Response(resolve_public_policies(request.user))


class ChangePasswordView(APIView):
    """Troca self-service da propria senha.

    POST /api/me/change-password/

    Login e por CPF + senha (SessionAuthentication). Qualquer usuario autenticado troca
    a propria senha: valida a senha atual + a nova (validadores do Django), atualiza o
    hash da sessao (mantem a atual viva; invalida as OUTRAS) e audita (PA-05,
    CHANGE_PASSWORD). Nunca loga a senha.

    E tambem a saida da troca OBRIGATORIA: desliga ``deve_trocar_senha`` (a unica rota de
    escrita que o ``TrocaDeSenhaObrigatoriaMiddleware`` deixa passar com a marca ligada).
    """

    permission_classes = [IsAuthenticated]
    throttle_scope = "change_password"

    @extend_schema(
        summary="Trocar a propria senha",
        request=ChangePasswordSerializer,
        responses={
            200: inline_serializer(
                name="ChangePasswordResponse",
                fields={"detail": serializers.CharField()},
            ),
            403: COMMON_ERROR_RESPONSES[403],
        },
        tags=["me"],
    )
    def post(self, request: Request) -> Response:
        serializer = ChangePasswordSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        user = cast(Usuario, request.user)
        new_password = cast(str, serializer.validated_data["new_password"])
        # Senha recebida de outra pessoa (primeiro acesso): escolher a propria desliga a marca.
        era_obrigatoria = user.deve_trocar_senha
        if era_obrigatoria:
            # Guarda so o hash da recebida: o serializer recusa a volta a ela nas proximas trocas.
            user.senha_recebida_hash = user.password
        user.set_password(new_password)
        user.deve_trocar_senha = False
        # F1: a pessoa já viu o aviso de "senha redefinida por outra pessoa" e escolheu a dela.
        user.senha_redefinida_por = None
        user.senha_redefinida_em = None
        user.save(
            update_fields=[
                "password",
                "deve_trocar_senha",
                "senha_recebida_hash",
                "senha_redefinida_por",
                "senha_redefinida_em",
            ]
        )
        # SessionAuthentication: mantem a sessao atual valida e invalida as demais.
        update_session_auth_hash(request, user)
        AuditLog.objects.create(
            usuario=user,
            action=AuditLog.Action.CHANGE_PASSWORD,
            model_name="Usuario",
            details={
                "ip_address": get_client_ip(request),
                "user_agent": request.META.get("HTTP_USER_AGENT", "")[:200],
                "primeiro_acesso": era_obrigatoria,
            },
        )
        return Response({"detail": "Senha alterada com sucesso."})


class MeExportView(APIView):
    """Exportação self-service dos próprios dados (LGPD art. 18-V, portabilidade).

    GET /api/me/export/

    Baixa o dossiê do titular autenticado como JSON (mesmo SSOT do command
    `lgpd_export`, via `build_lgpd_export_data`). Escopo é sempre `request.user` —
    não há como um titular exportar dados de outro. Audita o FATO (EXPORT: alvo=self,
    canal, contagens), nunca os valores de PII exportados.
    """

    permission_classes = [IsAuthenticated]

    @extend_schema(
        summary="Exportar os próprios dados (portabilidade LGPD)",
        description="Baixa o dossiê do titular autenticado como arquivo JSON (art. 18-V).",
        responses={
            (200, "application/json"): OpenApiTypes.BINARY,
            403: COMMON_ERROR_RESPONSES[403],
        },
        tags=["me"],
    )
    def get(self, request: Request) -> JsonResponse:
        user = cast(Usuario, request.user)
        # Metadados da credencial GCal (sem tokens) fazem parte do dossiê do titular.
        data = build_lgpd_export_data(user, include_audit=True, include_gcal=True)

        # LGPD art. 37 (accountability): a exportação é operação sensível -> trilha do
        # FATO. Leitura pura (sem mutação) -> imediato=True (não há commit a atrelar).
        registrar_auditoria(
            actor=user,
            action=AuditLog.Action.EXPORT,
            model_name="Usuario",
            details={
                "target_user_id": user.pk,
                "channel": "self-service",
                "counts": export_counts(data),
            },
            imediato=True,
        )

        response = JsonResponse(data, json_dumps_params={"ensure_ascii": False, "indent": 2})
        response["Content-Disposition"] = 'attachment; filename="meus-dados-aprender.json"'
        return response
