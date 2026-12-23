"""
Stats API — Estatísticas para HomePage.

GET /api/stats/home/ retorna métricas personalizadas por perfil:
- pending_approvals: para quem tem a policy de aprovação (`access_solicitation_approvals`);
  conta as pendentes SUPER e NAO_SUPER (o NAO_SUPER pendente é o evento sem compra) e, para
  não-superuser, exclui as próprias (PR B1 / M11-16) e as impedidas (PA-02); quem aprova vem da
  regra `solicitation_approval_basis` (superuser, GERENTE vigente da Superintendência, pacote do
  DAT ou do Controle). A aprovadora por vínculo conta só o escopo da Superintendência (regra do
  dono, 30/09)
- upcoming_events: scope explícito por capability + ownership + EquipeGerencia (fail-safe);
  null para quem não tem escopo de eventos (só papel EQUIPE, gerente da Diretoria), como
  my_requests: o 0 de segurança parecia número real
- my_requests: as solicitações do usuário (`q_das_proprias`: criadas e de que é o responsável)

Onda 2A — refactor coeso (#1284 + #1260, 2026-04-27):

1. **#1284 (P0)** — `upcoming_events` ganha fail-safe explícito. Antes, o `else`
   implícito permitia que user sem capability global, não-Formador-puro e sem
   `EquipeGerencia` (Apoio/Gerente/Coord recém-criado) visse TODOS os eventos
   aprovados nacionais. Agora `else: upcoming_qs.none()` zera fail-safe.

2. **#1260** — detecção de papel migrada de strings de grupo (`"DAT" in user_groups`)
   para capabilities (`user_has_any_perm(user, "manage_admin_registries")`).
   Único hardcode remanescente: detecção de Formador puro (papel sem capability;
   data-scope, não autorização — whitelisted no rbac_lint).

Capability mapping aplicado:
- `manage_admin_registries` → DAT (validar/suportar — ator transversal)
- `approve_solicitation`     → DAT e Controle (pacote do perfil; decisão cross-org de aprovação)
- `create_solicitation`      → Coordenador / Apoio de Coordenação / Gerente
"""

# pyright: reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportUnknownVariableType=false, reportUnknownArgumentType=false

from __future__ import annotations

from typing import cast

from django.db.models import Q
from django.utils import timezone
from rest_framework import status as http_status
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from drf_spectacular.utils import extend_schema

from apps.core.models import EquipeGerencia, Projeto, Solicitacao, Usuario
from apps.core.rbac.constants import FORMADOR_ROLE_GROUPS
from apps.core.rbac.helpers import user_has_any_perm
from apps.core.rbac.policies import (
    ESCOPO_SUPERINTENDENCIA_Q,
    aprovadora_restrita_a_superintendencia,
    user_has_policy,
)
from apps.core.serializers.openapi_critical_contract import HomeStatsResponseSerializer
from apps.core.services.availability_service import cancelado_confirmado_q
from apps.core.services.evento_sem_projeto import q_gerencia_do_evento_in
from apps.core.services.solicitacao_approval import decisoes_impedidas
from apps.core.services.solicitacao_scope import q_das_proprias
from apps.core.services.visibilidade_ano import q_visivel_solicitacao


class HomeStatsView(APIView):
    """
    GET /api/stats/home/

    Retorna estatísticas personalizadas para a HomePage baseado em capabilities
    do usuário (capability-driven; sem nome de grupo hardcoded).

    Response (shape estável — contrato com frontend):
    {
        "pending_approvals": int | null,  // null se não pode aprovar
        "upcoming_events": int | null,    // null se não tem escopo de eventos
        "upcoming_events_escopo": "organizacao" | "gerencias" | "proprios" | null,
        "my_requests": int | null,        // null se não pode criar
    }
    """

    permission_classes = [IsAuthenticated]

    @extend_schema(
        responses={200: HomeStatsResponseSerializer},
        tags=["stats"],
        summary="Estatísticas da home por perfil",
    )
    def get(self, request: Request) -> Response:
        user = request.user
        now = timezone.now()

        # Capability-driven role detection. Superuser bypass é embutido em
        # `user_has_any_perm` (retorna True quando is_superuser).
        can_create = user_has_any_perm(
            user,
            "create_solicitation",  # Coordenador / Apoio / Gerente
            "manage_admin_registries",  # DAT (mantém paridade comportamental anterior)
            "create_solicitation_without_project",  # evento sem projeto (17/12/2026): conta as próprias
        )

        # "Vê eventos cross-organização" — capabilities transversais.
        can_view_global_events = user_has_any_perm(
            user,
            "manage_admin_registries",  # DAT
            "approve_solicitation",  # DAT e Controle (pacote do perfil, PR 10 e PR 11)
        )

        # Formador é a única função sem capability própria (acessa /meus-eventos
        # via IsAuthenticated). Aqui é data-scope de queryset, não autorização —
        # whitelisted no rbac_lint guard.
        has_formador_group = user.groups.filter(name__in=FORMADOR_ROLE_GROUPS).exists()  # noqa: RBAC-data-scope-allowed
        # PR 9 (P9-1): o papel FORMADOR vigente também faz dela formadora; sem isso, quem tem só o
        # vínculo (sem o grupo) cairia no fail-safe abaixo e veria 0 eventos, nem os dela.
        e_formadora = has_formador_group or bool(EquipeGerencia.gerencias_com_papel(user, {"FORMADOR"}))
        is_formador_only = e_formadora and not user_has_any_perm(
            user,
            "create_solicitation",
            "approve_solicitation",
            "manage_admin_registries",
        )

        # PR 9 (P9-6): o painel conta só as gerências onde a pessoa tem papel G/C/A vigente.
        user_gerencias = list(EquipeGerencia.gerencias_de_atuacao(user))

        # === APROVAÇÕES PENDENTES ===
        # M11-16 (PR B1): mesmo gate dos endpoints de aprovação e mesmo recorte da
        # ApprovalsPage (`flow=SUPER,NAO_SUPER&status=pendente`; o NAO_SUPER pendente é o sem compra,
        # pedido do dono de 03/11/2026). Não-superuser não decide as próprias (PA-02 segregação) →
        # não entram na contagem.
        pending_approvals = None
        if user_has_policy(user, "access_solicitation_approvals"):
            # Virada de ano: só o que ela vê. O pendente do histórico não entra: o número nunca é maior do que a lista
            # de Aprovações deixa achar.
            pending_qs = Solicitacao.objects.filter(
                q_visivel_solicitacao(user),
                status="pendente",
                projeto__fluxo__in=("SUPER", "NAO_SUPER"),
            )
            if not user.is_superuser:
                pending_qs = pending_qs.exclude(usuario=user)
            # Regra do dono (30/09): conta só o que ela decide (não restringe o que ela vê).
            if aprovadora_restrita_a_superintendencia(user):
                pending_qs = pending_qs.filter(ESCOPO_SUPERINTENDENCIA_Q)
            # PA-02 (PR 10): nem a de autor cuja conta ela alterou, nem a que ela editou.
            impedidas = decisoes_impedidas(cast(Usuario, user), pending_qs)
            pending_approvals = pending_qs.exclude(id__in=impedidas).count()

        # === EVENTOS FUTUROS (com fail-safe explícito — fix #1284) ===
        # O cancelado na agenda (CON-08 B) segue aprovado, mas não vai acontecer (decisão do dono, 24/11/2026).
        upcoming_qs = Solicitacao.objects.filter(
            q_visivel_solicitacao(user), status="aprovado", inicio__gte=now
        ).exclude(cancelado_confirmado_q())
        upcoming_events: int | None = None
        # De quem são os eventos contados: a Página Inicial diz isso no rótulo.
        upcoming_events_escopo: str | None = None

        if can_view_global_events:
            # Superuser, DAT e Controle: cross-org por capability legítima.
            upcoming_events_escopo = "organizacao"
        elif is_formador_only:
            # Formador: ownership (organizador OU participante).
            upcoming_qs = upcoming_qs.filter(Q(usuario=user) | Q(participations__usuario=user)).distinct()
            upcoming_events_escopo = "proprios"
        elif user_gerencias and Projeto.objects.filter(gerencia_id__in=user_gerencias).exists():
            # Coordenador / Apoio / Gerente: eventos da(s) gerência(s) vinculada(s).
            upcoming_qs = upcoming_qs.filter(q_gerencia_do_evento_in(user_gerencias))
            upcoming_events_escopo = "gerencias"
        else:
            # FAIL-SAFE: user sem capability global, sem Formador puro e sem
            # EquipeGerencia → nenhum evento. Fix #1284 — antes vazava globalmente. Devolve null
            # (B#5): o 0 parecia número real para quem só tem papel EQUIPE e para quem atua só em
            # gerência sem projeto (o gerente da Diretoria).
            upcoming_qs = None

        if upcoming_qs is not None:
            upcoming_events = upcoming_qs.count()

        # === MINHAS SOLICITAÇÕES === (as mesmas da lista `?mine=true`; filtro de gerência
        # legacy era redundante e podia zerar indevidamente — removido).
        my_requests = None
        if can_create:
            # As mesmas da lista `?mine=true`, que também esconde o histórico: o contador não revela que ele existe.
            my_requests = Solicitacao.objects.filter(q_das_proprias(user), q_visivel_solicitacao(user)).count()

        return Response(
            {
                "pending_approvals": pending_approvals,
                "upcoming_events": upcoming_events,
                "upcoming_events_escopo": upcoming_events_escopo,
                "my_requests": my_requests,
            },
            status=http_status.HTTP_200_OK,
        )
