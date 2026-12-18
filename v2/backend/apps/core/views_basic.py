"""
Basic Views (api_root, CurrentUser)
"""

# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportMissingParameterType=false, reportAttributeAccessIssue=false, reportReturnType=false, reportArgumentType=false, reportUntypedBaseClass=false, reportMissingTypeArgument=false, reportOptionalMemberAccess=false, reportCallIssue=false, reportUntypedFunctionDecorator=false, reportMissingTypeStubs=false

from __future__ import annotations

from datetime import timedelta
from typing import Any

from django.db import transaction
from django.http import HttpRequest, JsonResponse
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from drf_spectacular.utils import extend_schema

from .api_schemas import COMMON_ERROR_RESPONSES
from .models import AuditLog, EquipeGerencia
from .pii import email_sem_cpf
from .rbac.helpers import separar_setores_e_funcoes
from .rbac.policies import user_has_policy
from .serializers import CurrentUserSerializer, MeContactUpdateSerializer
from .services.audit import registrar_auditoria
from .services.evento_sem_projeto import lotacoes
from .services.rbac_permissions import get_user_functional_permissions


def api_root(request: HttpRequest) -> JsonResponse:
    """API root endpoint"""
    return JsonResponse(
        {
            "message": "AS v2 API",
            "version": "2.0.0",
            "endpoints": {
                "admin": "/admin/",
                "healthz": "/healthz/",
                "api": "/api/",
            },
        }
    )


def _gerencias_do_vinculo(user: Any) -> list[dict[str, Any]]:
    """`[{id, rotulo, papeis}]` dos vínculos vigentes com escopo (menos EQUIPE) em gerências ativas.

    Agrupa por gerência (dois papéis na mesma gerência viram um item) e ordena pelo
    rótulo. Uma query só (`select_related` da gerência).
    """
    vinculos = (
        EquipeGerencia.vigentes_com_escopo_em().filter(usuario=user, gerencia__ativo=True).select_related("gerencia")
    )
    por_gerencia: dict[int, dict[str, Any]] = {}
    for v in vinculos:
        item = por_gerencia.setdefault(v.gerencia_id, {"id": v.gerencia_id, "rotulo": v.gerencia.rotulo, "papeis": []})
        item["papeis"].append(v.papel)
    for item in por_gerencia.values():
        item["papeis"].sort()
    return sorted(por_gerencia.values(), key=lambda g: g["rotulo"].casefold())


def _setores_da_lotacao(user: Any) -> list[str]:
    """Só exibição (Perfil): rótulos das gerências ativas de TODOS os vínculos vigentes, EQUIPE inclusa.

    Quem fica lotado como EQUIPE (DAT, Controle) também vê onde trabalha. Não é escopo nem permissão:
    para isso é `gerencias`. Sem vínculo, lista vazia (nenhuma tela tira setor de grupo, D03).
    """
    vinculos = EquipeGerencia.vigentes_em().filter(usuario=user, gerencia__ativo=True).select_related("gerencia")
    return sorted({v.gerencia.rotulo for v in vinculos}, key=str.casefold)


# Pedido do dono (10/11/2026): a conta do superusuário não tem nome e aparecia como "Usuario #1".
ROTULO_ADMINISTRACAO = "Administração do sistema"


def _rotulo_de_quem_redefiniu(quem: Any) -> str:
    """Rótulo de quem redefiniu a senha: a administração (superusuário), o nome das telas, ou genérico."""
    if quem is None:
        return "uma pessoa da administração"
    if quem.is_superuser:
        return ROTULO_ADMINISTRACAO
    return str(quem)


def _aviso_senha_redefinida(user: Any) -> dict[str, str] | None:
    """F1 (scan 16/10/2026): quem redefiniu a senha desta conta e quando; None sem aviso.

    O rótulo é o das telas (`str(usuario)`: nome, ou "Usuario #id"), nunca CPF, login ou e-mail.
    Se a conta de quem redefiniu sumiu, o aviso continua, sem o nome.
    """
    quando = getattr(user, "senha_redefinida_em", None)
    if quando is None:
        return None
    quem = user.senha_redefinida_por
    return {
        "por": _rotulo_de_quem_redefiniu(quem),
        "em": timezone.localtime(quando).strftime("%d/%m/%Y"),
    }


# F1 (revisão): quantos dias de redefinições de senha por outra pessoa a dona da conta vê, e o teto da lista.
JANELA_REDEFINICOES_SENHA = timedelta(days=30)
MAX_REDEFINICOES_SENHA = 10


def _redefinicoes_senha(user: Any) -> list[dict[str, str]]:
    """F1 (revisão): redefinições da senha de `user` por OUTRA pessoa nos últimos 30 dias, da mais nova.

    Lido do AuditLog `RESET_PASSWORD` que `auditar_reset_senha` grava, e não dos campos do aviso: o aviso
    some quando a senha é trocada e é gravado por cima na redefinição seguinte, então quem toma a conta
    o apaga antes que a dona o veja. Fica de fora a criação da conta (`contexto="create"`) e a pessoa
    mudando a própria senha pela rota de administração. Rótulo como em `_aviso_senha_redefinida`.
    """
    linhas = (
        AuditLog.objects.filter(
            model_name="Usuario",
            action=AuditLog.Action.RESET_PASSWORD,
            details__target_user_id=user.pk,
            created_at__gte=timezone.now() - JANELA_REDEFINICOES_SENHA,
        )
        .exclude(details__contexto="create")
        .exclude(usuario_id=user.pk)
        .select_related("usuario")
        .order_by("-created_at", "-pk")[:MAX_REDEFINICOES_SENHA]
    )
    return [
        {
            "por": _rotulo_de_quem_redefiniu(linha.usuario),
            "em": timezone.localtime(linha.created_at).strftime("%d/%m/%Y"),
        }
        for linha in linhas
    ]


class CurrentUserView(APIView):
    """
    Endpoint que retorna informações do usuário autenticado.

    GET /api/me/
    Retorna:
        {
            "id": int,
            "username": str,
            "email": str,
            "first_name": str,
            "last_name": str,
            "name": str,
            "groups": list[str],        # Todos os grupos (compatibilidade)
            "setores": list[str],       # Grupos de SETOR (onde trabalha)
            "funcoes": list[str],       # Grupos de FUNÇÃO (o que pode fazer)
            "gerencias": [              # Vínculos EquipeGerencia vigentes em gerência ativa
                {"id": int, "rotulo": str, "papeis": list[str]}
            ],
            "setores_da_lotacao": list[str],  # Só exibição: gerências de todos os vínculos (EQUIPE inclusa)
            "lotacoes": [{"id": int, "rotulo": str}],  # Os mesmos setores, com o id (eventos sem projeto, 17/12/2026)
            "is_superuser": bool,
            "is_superintendencia": bool,
            "can_approve_super": bool,  # Legado: = policy access_solicitation_approvals (DAT aprova: PR 10)
            "permissions": list[str],   # Permissões funcionais efetivas (codenames)
            "deve_trocar_senha": bool,  # Senha definida por outra pessoa: só a troca é liberada
            "aviso_senha_redefinida": {"por": str, "em": "dd/mm/aaaa"} | null,  # F1
            "redefinicoes_senha": [{"por": str, "em": "dd/mm/aaaa"}]  # F1: últimos 30 dias, do AuditLog
        }
    """

    permission_classes = [IsAuthenticated]

    @extend_schema(
        summary="Retornar usuário autenticado",
        description="Retorna dados do usuário autenticado com grupos e flags RBAC.",
        responses={
            200: CurrentUserSerializer,
            403: COMMON_ERROR_RESPONSES[403],
        },
        tags=["auth"],
    )
    def get(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        user = request.user
        groups: list[str] = list(user.groups.values_list("name", flat=True))

        # Separar grupos em setores e funções (dinâmico com fallback legado).
        setores, funcoes = separar_setores_e_funcoes(groups)

        # Superusers sempre têm acesso completo
        is_superintendencia: bool = user.is_superuser or ("Superintendência" in setores)

        # Pode aprovar/reprovar solicitações?
        # PR 3 hardening RBAC (2026-04-29): regra alinhada à policy nova
        # `access_solicitation_approvals`. Frontend deve consumir a policy
        # via `/api/me/policies/`; este flag fica como **legado** durante a
        # transição (sem ser mais fonte de verdade). DAT removido.
        # Roteado pela SSOT `access_solicitation_approvals` (`solicitation_approval_basis`:
        # vínculo GERENTE na gerência aprovadora, composites ou superuser), não mais
        # re-implementado por string aqui — evita drift silencioso com policies/helpers.
        can_approve_super = user_has_policy(user, "access_solicitation_approvals")

        # PR A: gerências do vínculo vigente (EquipeGerencia), em gerência ativa — uma query.
        # É por aqui (não pelos grupos de setor) que a Grade escolhe a gerência: o backend
        # autoriza por vínculo (`HasSectorAccess`).
        gerencias = _gerencias_do_vinculo(user)

        # Nome de tela. Sem nome, o e-mail, menos o de reserva `<cpf>@placeholder.local` ou o que leva CPF.
        name: str = f"{user.first_name or ''} {user.last_name or ''}".strip()
        if not name:
            name = email_sem_cpf(user.email) or f"Usuario #{user.id}"

        return Response(
            {
                "id": user.id,
                "username": user.username,
                "email": user.email,
                "first_name": user.first_name,
                "last_name": user.last_name,
                "name": name,
                # LGPD art. 18-II (acesso): o titular confirma os próprios dados de cadastro.
                "cpf": user.cpf,
                "telefone": user.telefone,
                "cargo": user.cargo,
                "groups": groups,
                "setores": setores,
                "funcoes": funcoes,
                "gerencias": gerencias,
                "setores_da_lotacao": _setores_da_lotacao(user),
                "lotacoes": lotacoes(user),
                "is_superuser": user.is_superuser,
                "is_superintendencia": is_superintendencia,
                "can_approve_super": can_approve_super,
                "permissions": sorted(get_user_functional_permissions(user)),
                "deve_trocar_senha": user.deve_trocar_senha,
                "aviso_senha_redefinida": _aviso_senha_redefinida(user),
                "redefinicoes_senha": _redefinicoes_senha(user),
            },
            status=status.HTTP_200_OK,
        )

    @extend_schema(
        summary="Corrigir os próprios dados de contato",
        description=(
            "LGPD art. 18-III (correção). O titular corrige o próprio telefone. "
            "Campos de identidade (cpf), organização (cargo/grupos) e privilégio não "
            "são autocorrigíveis e são ignorados."
        ),
        request=MeContactUpdateSerializer,
        responses={
            200: CurrentUserSerializer,
            400: COMMON_ERROR_RESPONSES[400],
            403: COMMON_ERROR_RESPONSES[403],
        },
        tags=["me"],
    )
    def patch(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        serializer = MeContactUpdateSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        telefone = serializer.validated_data.get("telefone")
        if telefone is None:
            return self.get(request, *args, **kwargs)

        user = request.user
        # LGPD [[feedback-on-commit-needs-atomic-or-phantom]]: mutação + auditoria no
        # mesmo atomic(). Auditamos o FATO (campo alterado), nunca o valor de PII.
        with transaction.atomic():
            user.telefone = telefone
            user.save(update_fields=["telefone"])
            registrar_auditoria(
                actor=user,
                action=AuditLog.Action.USER_SELF_UPDATE,
                model_name="Usuario",
                details={"campos": ["telefone"]},
            )
        return self.get(request, *args, **kwargs)
