"""
AS v2 — Me Views

Endpoints `/api/me/*` para o usuário autenticado.

Issue #1224 (Epic 2 RBAC Access Policy Realignment): novo endpoint
`GET /api/me/events/` lista os eventos da pessoa (a tela "Meus Eventos"; desde
14/12/2026, uma lista só — quem vê o quê: `scope_meus_eventos`). Qualquer user
autenticado pode chamar.

Issue #1235 (Epic 4.4): `GET /api/me/policies/` expõe a lista ordenada de
PUBLIC_POLICY_KEYS que o usuário possui — contrato externo consumido pelo
frontend para menu condicional, redirects, mensagens de erro genéricas.

Type-checked with Pyright (strict mode).
"""

# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportUntypedBaseClass=false, reportMissingTypeArgument=false, reportOptionalSubscript=false, reportIndexIssue=false

from __future__ import annotations

from typing import Any, cast

from django.contrib.auth import update_session_auth_hash
from django.db.models import Prefetch, Q, QuerySet
from django.http import JsonResponse
from rest_framework import generics, serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view, inline_serializer

from apps.core.api_schemas import COMMON_ERROR_RESPONSES
from apps.core.models import AuditLog, Participation, Solicitacao, Usuario
from apps.core.rbac.permissions import IsOwnerOrPrivileged
from apps.core.rbac.policies import resolve_public_policies
from apps.core.serializers.me import CAMPOS_DAS_ACOES, MeEventSerializer
from apps.core.serializers.solicitacao import SolicitacaoSerializer
from apps.core.serializers.usuario import ChangePasswordSerializer
from apps.core.services.audit import registrar_auditoria
from apps.core.services.evento_sem_projeto import q_rotulo_do_setor
from apps.core.services.lgpd_export_service import build_lgpd_export_data, export_counts
from apps.core.services.solicitacao_projetos import q_tem_projeto
from apps.core.services.solicitacao_reenvio import reprovadas_por_pessoa
from apps.core.services.solicitacao_scope import EscritaEmSolicitacao, q_das_proprias, scope_meus_eventos
from apps.core.utils.net import get_client_ip


@extend_schema_view(
    get=extend_schema(
        summary="Listar eventos do usuário autenticado",
        description=(
            "Lista paginada, sem repetir evento: o que a pessoa criou (qualquer status); o em que é o "
            "coordenador responsável (qualquer status se é COORDENADOR vigente na gerência do projeto e "
            "pode editar; só aprovado se foi apenas nomeada); o em que participa (formador, coordenador "
            "além do responsável ou convidado; só aprovado); os da gerência onde é GERENTE (qualquer "
            "status) e os aprovados da gerência onde é APOIO. Superusuário, Controle e DAT não recebem o sistema "
            "inteiro. `meu_papel` diz por que a linha está na lista; `acoes` só vem no que a pessoa "
            "criou ou é responsável. `q` e `status` filtram a lista inteira, sem mostrar nada a mais."
        ),
        parameters=[
            OpenApiParameter(
                "q", str, description="Busca em município, projeto, setor, tipo de evento e nome de quem criou"
            ),
            OpenApiParameter("status", str, enum=["pendente", "aprovado", "reprovado"]),
        ],
        responses={
            200: MeEventSerializer(many=True),
            403: COMMON_ERROR_RESPONSES[403],
        },
        tags=["me"],
    )
)
class MeEventsListView(generics.ListAPIView):
    """
    "Meus Eventos" do user autenticado: quem vê o quê está em `scope_meus_eventos`.

    GET /api/me/events/

    Ordenação: -inicio (mais recente primeiro), id para desempatar (paginação estável).
    Paginação: padrão DRF (PageNumberPagination).
    """

    serializer_class = MeEventSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self) -> QuerySet[Solicitacao]:
        base = Solicitacao.objects.select_related(
            "usuario",
            "municipio",
            "tipo_evento",
            "projeto",
            "projeto_2",
            "projeto_3",
            "projeto__projeto_geral",
            "projeto__gerencia",
            "gerencia",
            "coordenador",
            "formador_avaliado",
        ).prefetch_related(
            # A ordem dos nomes é do banco (formadores e participantes saem na mesma): o serializer só filtra.
            Prefetch(
                "participations",
                queryset=Participation.objects.select_related("usuario").order_by(
                    "role", "usuario__first_name", "usuario__last_name", "guest_nome", "guest_email", "id"
                ),
            )
        )
        return scope_meus_eventos(base, cast(Usuario, self.request.user)).order_by("-inicio", "id")

    def filter_queryset(self, queryset: QuerySet[Solicitacao]) -> QuerySet[Solicitacao]:
        """A busca e o status que Minhas Solicitações tinha, sobre a lista inteira: só restringem."""
        qs = super().filter_queryset(queryset)
        status = self.request.query_params.get("status")
        if status:
            qs = qs.filter(status=status)
        q = cast("str | None", self.request.query_params.get("q"))
        if q:
            user = cast(Usuario, self.request.user)
            qs = qs.filter(
                Q(municipio__nome__icontains=q)
                | q_tem_projeto(nome__icontains=q)
                | Q(tipo_evento__nome__icontains=q)
                | Q(usuario__first_name__icontains=q)
                | Q(usuario__last_name__icontains=q)
                | q_rotulo_do_setor(q)
                # As linhas de quem só participa, só foi nomeado ou só acompanha não mostram as observações:
                # procurar nelas só no que é da pessoa (`q_das_proprias`), senão a busca vira oráculo.
                | Q(observacoes__icontains=q) & q_das_proprias(user)
            )
        return qs

    def list(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        pagina = cast("list[Solicitacao]", self.paginate_queryset(self.filter_queryset(self.get_queryset())))
        # Os motivos das reprovadas por pessoa, uma vez para a página: a lista e as ações leem o mesmo dicionário.
        motivos = reprovadas_por_pessoa(e.pk for e in pagina if e.status == Solicitacao.Status.REPROVADO)
        contexto: dict[str, Any] = {**self.get_serializer_context(), "motivos": motivos}
        # `_reenviadas` vazio: as ações só leem `CAMPOS_DAS_ACOES`, e a marca da reenviada não vai a Meus Eventos.
        contexto["acoes"] = self._acoes(pagina, {**contexto, "_reprovadas_por_pessoa": motivos, "_reenviadas": {}})
        return self.get_paginated_response(MeEventSerializer(pagina, many=True, context=contexto).data)

    def _acoes(self, pagina: list[Solicitacao], contexto: dict[str, Any]) -> dict[int, dict[str, Any]]:
        """Editar e excluir, só no que a pessoa criou ou em que é a coordenadora responsável.

        Quem decide é o servidor, com as mesmas regras da escrita: `pode_editar` é o teste do PATCH
        (`IsOwnerOrPrivileged.permite`) e `pode_excluir`, o da lista de solicitações (o do DELETE).
        """
        user = cast(Usuario, self.request.user)
        dela = [e for e in pagina if user.pk in (e.usuario_id, e.coordenador_id)]
        serializer = SolicitacaoSerializer(dela, many=True, context=contexto)
        linhas = cast("list[dict[str, Any]]", serializer.data)
        escrita = EscritaEmSolicitacao(user)
        regra = IsOwnerOrPrivileged()
        return {
            evento.pk: {
                **{campo: linha[campo] for campo in CAMPOS_DAS_ACOES},
                "pode_editar": regra.permite(user, evento, escrita),
            }
            for evento, linha in zip(dela, linhas, strict=True)
        }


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
