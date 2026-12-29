"""
AS v2 — Admin ViewSets

CRUD ViewSets for admin entities (DAT permissions).
"""

# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportMissingParameterType=false, reportAttributeAccessIssue=false, reportReturnType=false, reportArgumentType=false, reportUntypedBaseClass=false, reportMissingTypeArgument=false, reportOptionalMemberAccess=false, reportCallIssue=false, reportUntypedFunctionDecorator=false, reportMissingTypeStubs=false

from __future__ import annotations

from typing import Any

from django.contrib.auth.models import Group
from django.db import transaction
from django.db.models import Count, Prefetch, Q, QuerySet, Value
from django.db.models.functions import Coalesce, NullIf
from django.shortcuts import get_object_or_404
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.filters import OrderingFilter, SearchFilter
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from django_filters.rest_framework import DjangoFilterBackend
from drf_spectacular.utils import extend_schema

from apps.core.constants import RESERVED_GROUPS, SETOR_GROUPS, SETORES_PRODUTO
from apps.core.models import (
    AuditLog,
    FuncaoSetor,
    FuncoesSetorVersao,
    Gerencia,
    GroupClassificacao,
    Municipio,
    MunicipioReferencia,
    PermissaoFuncional,
    Produto,
    Projeto,
    Usuario,
)
from apps.core.pagination import LargePagination
from apps.core.permissions import HasPerm, SuperuserOnly
from apps.core.rbac.policies import CanAccessAuditLogs, can_admin_mutate_target, resolve_public_policies
from apps.core.serializers import (
    AuditLogSerializer,
    GerenciaSerializer,
    GroupSerializer,
    MunicipioSerializer,
    PermissaoFuncionalSerializer,
    ProdutoSerializer,
    ProjetoSerializer,
    UsuarioAdminSerializer,
)
from apps.core.services.anonimizacao import anonimizar_usuario
from apps.core.services.audit import (
    auditar_assign_groups,
    auditar_user_delete,
    registrar_auditoria,
)
from apps.core.services.equipe_gerencia_import import gerencia_so_do_superusuario, travar_gerencia
from apps.core.services.funcoes_setor import (
    MEXEM_NA_AGENDA,
    ConflitoDeEdicao,
    EdicaoRecusada,
    motivo_da_trava,
    pode_estar,
    ultima_versao,
)
from apps.core.services.funcoes_setor_edicao import congelamento_ativo, editar_funcoes, motivo_curto
from apps.core.services.options_cache import invalidate_municipios_options_cache
from apps.core.services.rbac_service import get_assignable_group_names, nomes_grupos_funcao
from apps.core.services.solicitacao_scope import scope_auditoria


class MunicipioViewSet(viewsets.ModelViewSet):
    """
    ViewSet para CRUD de Municípios (apenas DAT).

    Filtros disponíveis:
    - uf: exato (BA, CE, PE, etc.)
    - ativo: booleano (true/false)
    - search: busca textual em nome
    - ordering: nome, uf, id
    """

    queryset = Municipio.objects.all()
    serializer_class = MunicipioSerializer
    # Issue #1222 (Epic 1): cadastro admin DAT puro
    permission_classes = [HasPerm("manage_admin_registries")]

    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_fields = ["uf", "ativo"]
    search_fields = ["nome", "ibge_code"]
    ordering_fields = ["nome", "uf", "id"]
    ordering = ["nome"]

    def perform_create(self, serializer: MunicipioSerializer) -> None:
        serializer.save()
        transaction.on_commit(invalidate_municipios_options_cache)

    def perform_update(self, serializer: MunicipioSerializer) -> None:
        serializer.save()
        transaction.on_commit(invalidate_municipios_options_cache)

    def perform_destroy(self, instance: Municipio) -> None:
        instance.delete()
        transaction.on_commit(invalidate_municipios_options_cache)

    @action(detail=False, methods=["get"], url_path="autocomplete")
    def autocomplete(self, request: Request) -> Response:
        """
        Autocomplete assistido para Admin DAT (nome + UF + IBGE).

        Query params:
        - q: termo de busca (mínimo 2 chars)
        - uf: filtro opcional de UF
        - limit: quantidade máxima (default=20, max=50)
        """

        q = str(request.query_params.get("q", "")).strip()
        uf = str(request.query_params.get("uf", "")).strip().upper()
        raw_limit = str(request.query_params.get("limit", "20")).strip()

        try:
            limit = int(raw_limit)
        except ValueError as exc:
            raise ValidationError({"limit": "limit deve ser um inteiro válido."}) from exc

        limit = max(1, min(limit, 50))
        if uf and len(uf) != 2:
            raise ValidationError({"uf": "UF deve ter exatamente 2 caracteres."})

        if len(q) < 2:
            return Response({"results": []}, status=status.HTTP_200_OK)

        ref_qs = MunicipioReferencia.objects.filter(ativo=True, nome__icontains=q)
        cad_qs = Municipio.objects.filter(ativo=True, nome__icontains=q)
        if uf:
            ref_qs = ref_qs.filter(uf__iexact=uf)
            cad_qs = cad_qs.filter(uf__iexact=uf)

        # Fallback de IBGE para referências sem código confiável.
        fallback_ibge: dict[tuple[str, str], str] = {}
        for nome, municipio_uf, ibge_code in cad_qs.filter(ibge_code__isnull=False).values_list(
            "nome", "uf", "ibge_code"
        ):
            if not ibge_code:
                continue
            fallback_ibge[(nome.casefold(), municipio_uf.upper())] = ibge_code

        by_key: dict[tuple[str, str], dict[str, str | None]] = {}

        def upsert(item: dict[str, str | None]) -> None:
            key = (str(item["nome"]).casefold(), str(item["uf"]).upper())
            current = by_key.get(key)
            if current is None:
                by_key[key] = item
                return

            current_score = (
                1 if current.get("ibge_code") else 0,
                1 if current.get("source") == "referencia" else 0,
            )
            new_score = (
                1 if item.get("ibge_code") else 0,
                1 if item.get("source") == "referencia" else 0,
            )
            if new_score > current_score:
                by_key[key] = item

        for ref in ref_qs.order_by("nome", "uf")[: limit * 2]:
            ref_code = (ref.codigo_externo or "").strip()
            ibge_code = ref_code if ref_code.isdigit() and len(ref_code) == 7 else None
            if ibge_code is None:
                ibge_code = fallback_ibge.get((ref.nome.casefold(), ref.uf.upper()))

            upsert(
                {
                    "nome": ref.nome,
                    "uf": ref.uf.upper(),
                    "ibge_code": ibge_code,
                    "source": "referencia",
                    "confidence": "high" if ibge_code else "low",
                }
            )

        for municipio in cad_qs.order_by("nome", "uf")[: limit * 2]:
            upsert(
                {
                    "nome": municipio.nome,
                    "uf": municipio.uf.upper(),
                    "ibge_code": municipio.ibge_code,
                    "source": "cadastro",
                    "confidence": "high" if municipio.ibge_code else "low",
                }
            )

        results = sorted(by_key.values(), key=lambda item: (str(item["nome"]), str(item["uf"])))[:limit]
        return Response({"results": results}, status=status.HTTP_200_OK)


class ProjetoViewSet(viewsets.ModelViewSet):
    """
    ViewSet para CRUD de Projetos (apenas DAT).

    Filtros disponíveis:
    - ativo: booleano (true/false)
    - is_test: booleano (oculto por padrão, use ?include_test=true para exibir)
    - search: busca textual em nome, codigo, descricao
    - ordering: nome, id

    Issue #153: Projetos de teste (is_test=True) são ocultos por padrão.
    Para incluir projetos de teste, use query param ?include_test=true
    """

    queryset = Projeto.objects.all()
    serializer_class = ProjetoSerializer
    # Issue #1222 (Epic 1): cadastro admin DAT puro
    permission_classes = [HasPerm("manage_admin_registries")]

    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_fields = ["ativo"]
    search_fields = ["nome", "codigo", "descricao"]
    ordering_fields = ["nome", "id"]
    ordering = ["nome"]

    def get_queryset(self) -> QuerySet[Projeto]:
        """
        Filtra projetos.

        Default: exclude is_test=True (produção)
        Query param ?include_test=true: mostra todos (incluindo projetos de teste)

        Issue #153: Isolamento de projetos de teste da visualização padrão
        """
        qs = super().get_queryset()
        include_test = self.request.query_params.get("include_test", "false").lower() == "true"
        if not include_test:
            qs = qs.filter(is_test=False)
        return qs


class ProdutoViewSet(viewsets.ModelViewSet):  # type: ignore[misc]
    """
    ViewSet para CRUD de Produtos (Issue #146).

    Endpoints:
        - GET /api/produtos/ - Listar produtos
        - POST /api/produtos/ - Criar produto
        - GET /api/produtos/{id}/ - Detalhe
        - PUT/PATCH /api/produtos/{id}/ - Atualizar
        - DELETE /api/produtos/{id}/ - Deletar

    Leitura e escrita: quem tem `manage_admin_registries`, a mesma capacidade da tela
    /dat/admin/produtos — hoje só o pacote ADMIN_OPERACIONAL (DAT), pelo vínculo EQUIPE/GERENTE
    (`services/rbac_pacotes.py`), e o superusuário. O CONTROLE saiu (decisão do dono, 05/11/2026):
    lia e escrevia pela API sem ter a tela.

    Filtros:
        - ativo (bool)
        - projeto (FK)
        - codigo (icontains via search)
    """

    queryset = Produto.objects.select_related("projeto").order_by("codigo")
    serializer_class = ProdutoSerializer
    # Dropdowns/selects de formulário seguem em /api/options/produtos/ (IsAuthenticated).
    permission_classes = [HasPerm("manage_admin_registries")]
    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_fields = ["ativo", "projeto"]
    search_fields = ["codigo", "nome"]
    ordering_fields = ["codigo", "nome"]
    ordering = ["codigo"]


class GerenciaViewSet(viewsets.ModelViewSet):  # type: ignore[misc]
    """
    ViewSet para CRUD de Gerências (Issue #145).

    Endpoints:
        - GET /api/gerencias/ - Listar gerências
        - POST /api/gerencias/ - Criar gerência (manage_admin_registries)
        - GET /api/gerencias/{id}/ - Detalhe de gerência
        - PUT/PATCH /api/gerencias/{id}/ - Atualizar (manage_admin_registries)
        - DELETE /api/gerencias/{id}/ - Deletar (manage_admin_registries)

    Escrita: quem tem `manage_admin_registries` — hoje só o pacote ADMIN_OPERACIONAL (DAT),
    pelo vínculo EQUIPE/GERENTE (`services/rbac_pacotes.py`), e o superusuário. O CONTROLE
    não escreve (decisão do dono, 19/10/2026).

    Filtros:
        - ativo (bool)
        - nome, nome_setor, nome_exibicao (search)
        - ordering=rotulo_ordem: pelo nome de tela (`nome_exibicao` ou, vazio, `nome_setor`)
    """

    queryset = Gerencia.objects.annotate(
        projetos_count=Count("projetos", filter=Q(projetos__ativo=True)),
        # PR A: mesmo fallback da property `Gerencia.rotulo`, para ordenar no banco.
        rotulo_ordem=Coalesce(NullIf("nome_exibicao", Value("")), "nome_setor"),
    ).order_by("nome_setor")
    serializer_class = GerenciaSerializer
    permission_classes = [IsAuthenticated]
    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_fields = ["ativo"]
    search_fields = ["nome", "nome_setor", "nome_exibicao"]
    ordering_fields = ["nome", "nome_setor", "rotulo_ordem"]
    ordering = ["nome_setor"]

    def get_permissions(self) -> list:  # type: ignore[type-arg]
        """Escrita com `manage_admin_registries`, a capacidade da tela /dat/admin/gerencias (decisão
        do dono, 19/10/2026: o Controle deixa de escrever). Leitura para qualquer autenticado."""
        if self.action in ["create", "update", "partial_update", "destroy"]:
            return [IsAuthenticated(), HasPerm("manage_admin_registries")()]
        return [IsAuthenticated()]

    @transaction.atomic
    def perform_destroy(self, instance: Gerencia) -> None:
        """LIB-64 PR 2 (decisão do dono de 01/12/2026): excluir gerência reservada (DAT, Controle, Diretoria, SPE,
        Superintendência) é só do superusuário, como ativar ou desativar. Toda exclusão grava `AuditLog`
        DELETE (`model_name="Gerencia"`): ela leva junto as funções e o histórico de versões da gerência.

        LIB-64 PR 3: também a gerência com funções editadas pela tela (versão de origem TELA ou RESTAURACAO), cujo
        histórico é só do superusuário (A8). O DAT decide com a gerência travada, a mesma linha que `editar_funcoes`
        trava, para não ler a função antes de a edição confirmar."""
        user: Any = self.request.user
        if not user.is_superuser:
            travar_gerencia(instance)
            editada_pela_tela = FuncoesSetorVersao.objects.filter(
                gerencia=instance,
                origem__in=[FuncoesSetorVersao.Origem.TELA, FuncoesSetorVersao.Origem.RESTAURACAO],
            ).exists()
            if gerencia_so_do_superusuario(instance) or editada_pela_tela:
                raise PermissionDenied(
                    "Só o superusuário exclui esta gerência: ela define permissões de acesso ou tem funções "
                    "editadas pela tela, e o histórico iria junto."
                )
        details = {"gerencia_id": instance.pk, "nome": instance.nome}
        instance.delete()
        AuditLog.objects.create(usuario=user, action=AuditLog.Action.DELETE, model_name="Gerencia", details=details)


class UsuarioAdminViewSet(viewsets.ModelViewSet):
    """
    ViewSet para CRUD de Usuários (apenas DAT).

    Permite criar/atualizar usuários, atribuir grupos, setar senhas.

    Filtros disponíveis:
    - is_active: booleano
    - is_staff: booleano
    - search: busca em username, email, first_name, last_name, cpf
    - ordering: username, email, date_joined, id, first_name, last_name (a tela de Usuários
      ordena pelo nome: em prod o username é o CPF)

    GAP-001 (resolvido): Endpoint reativado em Fase 1 Iteração 2.
    """

    queryset = Usuario.objects.prefetch_related("groups").all()
    serializer_class = UsuarioAdminSerializer
    # M01-07 (#1612): o paginador global (PageNumberPagination) ignora ?page_size
    # e capa em 100. A tela de grupos deriva a membership da lista de usuários e
    # salva por full-replace (sync-members) — com a lista truncada, membros além
    # dos 100 primeiros (por username) eram revogados em silêncio. LargePagination
    # honra ?page_size (até 1000), destravando a carga completa que o frontend pede.
    pagination_class = LargePagination
    # Issue #1222 (Epic 1): admin usuários é cadastro admin DAT puro
    permission_classes = [HasPerm("manage_admin_registries")]

    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_fields = ["is_active", "is_staff", "is_superuser"]
    search_fields = ["username", "email", "first_name", "last_name", "cpf"]
    ordering_fields = ["username", "email", "date_joined", "id", "first_name", "last_name"]
    ordering = ["username"]

    def get_queryset(self) -> QuerySet[Usuario]:
        """
        P0-0 (Tier-0, auditoria 2026-07-17): contas superuser são invisíveis e
        inalcançáveis para não-superusers.

        Efeito único e transversal: `list`/filtro as omitem; `retrieve`,
        `update`, `destroy` e `assign_groups` chamam `get_object()` sobre esta
        queryset → **404** (inacessível == inexistente, não distinguível de não
        existir). O DAT segue administrando contas comuns normalmente.
        """
        qs = super().get_queryset()
        if not getattr(self.request.user, "is_superuser", False):
            qs = qs.exclude(is_superuser=True)
        return qs

    def get_object(self) -> Usuario:
        """
        M07-01/M07-02 (#1616/#1617; S4 do PR 10): guard ator×alvo nas ações de MUTAÇÃO
        (senha/e-mail/is_active/delete/anonimizar) → 403. SSOT da regra:
        `can_admin_mutate_target`. Desde a decisão do dono de 16/10/2026 só a conta de
        superusuário é protegida, e ela já vira 404-invisível em `get_queryset` (P0-0):
        o DAT administra todas as demais, inclusive as aprovadoras, com AuditLog e troca
        obrigatória da senha redefinida. O guard fica como defesa em profundidade.
        """
        obj = super().get_object()
        mutating = {"update", "partial_update", "destroy", "anonimizar"}
        if self.action in mutating and not can_admin_mutate_target(self.request.user, obj):
            raise PermissionDenied("Você não tem permissão para alterar esta conta.")
        return obj

    def perform_destroy(self, instance: Usuario) -> None:
        """
        P0-0: anti-lockout — impede remover o último superuser ativo. Não-
        superusers já recebem 404 (via `get_queryset`) antes de chegar aqui.
        """
        if instance.is_superuser:
            has_other_active_superuser = (
                Usuario.objects.filter(is_superuser=True, is_active=True).exclude(pk=instance.pk).exists()
            )
            if not has_other_active_superuser:
                raise ValidationError({"detail": "Não é possível remover o último superusuário ativo."})
        # #1672: auditoria + delete no MESMO atomic. Sem isso, em autocommit
        # (ATOMIC_REQUESTS off) o on_commit dispararia ANTES do delete e um
        # ProtectedError (Solicitacao/AvailabilityBlock/dat_* referenciam Usuario
        # com PROTECT) deixaria trilha-fantasma de uma exclusao que nao ocorreu.
        # O helper trata auto-exclusao (FK None, ator preservado em details).
        with transaction.atomic():
            auditar_user_delete(actor=self.request.user, target_user=instance)
            instance.delete()

    @action(detail=True, methods=["post"], permission_classes=[HasPerm("manage_admin_registries")])
    def anonimizar(self, request: Request, pk: str | None = None) -> Response:
        """
        LGPD art. 18-VI (direito ao esquecimento) — anonimiza a PII do usuário,
        preservando o histórico.

        Alternativa ao hard-delete (`perform_destroy`) quando FKs PROTECT
        (Solicitacao/AvailabilityBlock/dat_*) barram a exclusão: em vez de falhar
        com ProtectedError, remove a PII e mantém a linha. Idempotente.

        Segurança: superuser-alvo já recebe 404 via `get_queryset` (P0-0); além
        disso o último superusuário ativo não pode ser anonimizado (anti-lockout,
        espelha `perform_destroy`).

        Endpoint: POST /api/usuarios-admin/{id}/anonimizar/
        """
        usuario = self.get_object()
        if usuario.is_superuser:
            has_other_active_superuser = (
                Usuario.objects.filter(is_superuser=True, is_active=True).exclude(pk=usuario.pk).exists()
            )
            if not has_other_active_superuser:
                raise ValidationError({"detail": "Não é possível anonimizar o último superusuário ativo."})
        anonimizado = anonimizar_usuario(usuario=usuario, actor=request.user)
        return Response(
            {"detail": "Usuário anonimizado.", "id": usuario.pk, "anonimizado": anonimizado},
            status=status.HTTP_200_OK,
        )

    @extend_schema(responses={200: serializers.ListSerializer(child=serializers.CharField())})
    @action(detail=True, methods=["get"])
    def policies(self, request: Request, pk: str | None = None) -> Response:
        """
        O que a pessoa vê no menu: as policies públicas dela, pela mesma regra de
        `GET /api/me/policies/` (`resolve_public_policies`). Alimenta o "Resumo do perfil de
        acesso" do form de Usuários (ensaio r3, 28/10/2026). Só leitura; a permissão é a do
        ViewSet, e a conta de superusuário segue 404 para quem não é superusuário (P0-0).

        Endpoint: GET /api/usuarios-admin/{id}/policies/
        """
        return Response(resolve_public_policies(self.get_object()))

    @action(detail=True, methods=["post"], permission_classes=[SuperuserOnly])
    def assign_groups(self, request, pk=None):
        """
        Atribui grupos a um usuário.

        Endpoint: POST /api/usuarios-admin/{id}/assign_groups/
        Payload: {"group_ids": [1, 2, 3]}

        Security (Issue #561 C-04):
        - Users cannot modify their own groups (self-modification blocked); LIB-64 (23/11/2026): reenviar
          para si mesmo exatamente os grupos que já tem é no-op (200, sem auditoria)
        - Only groups in ALLOWED_USER_GROUPS whitelist can be assigned
        - Reuses validation logic from UsuarioAdminSerializer (P1.1)

        GAP-003 (resolvido): Endpoint para vincular usuários a grupos.
        Iteração 3 - Fase 1 Plano DAT/GCal.
        """
        usuario = self.get_object()
        group_ids = request.data.get("group_ids", [])

        # Validar tipo de dados
        if not isinstance(group_ids, list):
            return Response(
                {"error": "group_ids must be a list of integers"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Validar que são inteiros
        try:
            group_ids = [int(gid) for gid in group_ids]
        except (ValueError, TypeError):
            return Response(
                {"error": "group_ids must contain only integers"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Remover duplicados
        group_ids = list(set(group_ids))

        # Security (C-04): Block self-modification of groups. LIB-64: os mesmos grupos não são modificação.
        if usuario.id == request.user.id:
            if set(group_ids) != set(usuario.groups.values_list("id", flat=True)):
                return Response(
                    {"error": "Você não pode modificar seus próprios grupos."},
                    status=status.HTTP_403_FORBIDDEN,
                )
            return Response(self.get_serializer(usuario).data, status=status.HTTP_200_OK)

        # PERF-SQL-05: single query instead of count() + values_list()
        groups = Group.objects.filter(id__in=group_ids)
        found_ids = set(groups.values_list("id", flat=True))
        if len(found_ids) != len(group_ids):
            missing_ids = set(group_ids) - found_ids
            return Response(
                {"error": f"Groups not found with IDs: {sorted(missing_ids)}"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Security (C-04): Validate groups against dynamic whitelist (P1.1/#832)
        allowed_groups = get_assignable_group_names()
        for group in groups:
            if group.name not in allowed_groups:
                allowed_list = ", ".join(sorted(allowed_groups))
                return Response(
                    {"error": f"Grupo '{group.name}' não permitido. Grupos válidos: {allowed_list}"},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        # Atribuir grupos (substitui grupos existentes)
        before_group_ids = set(usuario.groups.values_list("id", flat=True))
        usuario.groups.set(groups)
        # #1672: mudanca de membership (privilegio) auditada.
        auditar_assign_groups(
            actor=request.user,
            target_user=usuario,
            before_group_ids=before_group_ids,
            after_group_ids=set(usuario.groups.values_list("id", flat=True)),
        )

        # Retornar usuário atualizado com grupos
        serializer = self.get_serializer(usuario)
        return Response(serializer.data, status=status.HTTP_200_OK)


class GroupViewSet(viewsets.ModelViewSet):
    """
    ViewSet para CRUD de Grupos Django (apenas DAT).

    Gerencia grupos/setores do sistema (Superintendência, Coordenador, Formador, etc.).

    Filtros disponíveis:
    - search: busca textual em name
    - ordering: name, id

    GAP-002 (resolvido): Endpoint criado em Fase 1 Iteração 2.
    """

    queryset = Group.objects.prefetch_related("permissions", "permissoes_funcionais").all()
    serializer_class = GroupSerializer
    permission_classes = [HasPerm("manage_purchases_and_materials")]

    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    search_fields = ["name"]
    ordering_fields = ["name", "id"]
    ordering = ["name"]

    def get_permissions(self):  # type: ignore[override]
        # P0-1 Tier-0 (D-1=2a): leitura fica com quem administra cadastros (a
        # tela vira read-only p/ não-superuser); TODA escrita — create/update/
        # destroy e a ação sync_members — é superuser-only.
        if self.action in ("list", "retrieve"):
            return [HasPerm("manage_purchases_and_materials")()]
        return [SuperuserOnly()]

    def perform_destroy(self, instance: Group) -> None:
        is_reserved = instance.name in RESERVED_GROUPS
        confirmed = str(self.request.query_params.get("confirm_reserved", "")).lower() == "true"
        if is_reserved and not confirmed:
            raise ValidationError(
                {"detail": "Grupo reservado. Para excluir, use ?confirm_reserved=true na requisição."}
            )
        # #1672: auditoria + delete no MESMO atomic (ver perform_destroy de Usuario):
        # o on_commit só grava se o delete commitar, evitando trilha-fantasma quando
        # um ProtectedError (ex.: AcaoTemplateExecutor.group) impede a remoção.
        # Registra as capabilities que o grupo carregava no momento da remoção.
        with transaction.atomic():
            registrar_auditoria(
                actor=self.request.user,
                action=AuditLog.Action.DELETE,
                model_name="Group",
                details={
                    "group_id": instance.pk,
                    "group_name": instance.name,
                    "capabilities": list(instance.permissoes_funcionais.values_list("codename", flat=True)),
                },
            )
            super().perform_destroy(instance)

    @action(
        detail=True,
        methods=["post"],
        url_path="sync-members",
    )
    def sync_members(self, request: Request, pk: str | None = None) -> Response:
        """
        Sincroniza membros de um grupo em lote.

        Endpoint: POST /api/grupos/{id}/sync-members/
        Payload: {"user_ids": [1, 2, 3]}
        """

        group = self.get_object()
        user_ids = request.data.get("user_ids", [])

        if not isinstance(user_ids, list):
            return Response(
                {"error": "user_ids must be a list of integers"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            user_ids = [int(user_id) for user_id in user_ids]
        except (TypeError, ValueError):
            return Response(
                {"error": "user_ids must contain only integers"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        dedup_user_ids = sorted(set(user_ids))
        users = Usuario.objects.filter(id__in=dedup_user_ids)
        found_ids = set(users.values_list("id", flat=True))
        missing_ids = sorted(set(dedup_user_ids) - found_ids)
        if missing_ids:
            return Response(
                {"error": f"Users not found with IDs: {missing_ids}"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        current_member_ids = set(group.user_set.values_list("id", flat=True))
        target_member_ids = set(dedup_user_ids)
        added_ids = sorted(target_member_ids - current_member_ids)
        removed_ids = sorted(current_member_ids - target_member_ids)

        with transaction.atomic():
            group.user_set.set(users)

            AuditLog.objects.create(
                usuario=request.user if request.user.is_authenticated else None,
                action=AuditLog.Action.SYNC_GROUP_MEMBERS,
                model_name="Group",
                details={
                    "group_id": group.id,
                    "group_name": group.name,
                    "target_user_ids": dedup_user_ids,
                    "added_user_ids": added_ids,
                    "removed_user_ids": removed_ids,
                },
            )

        return Response(
            {
                "group_id": group.id,
                "members_count": len(dedup_user_ids),
                "member_ids": dedup_user_ids,
                "added": len(added_ids),
                "removed": len(removed_ids),
            },
            status=status.HTTP_200_OK,
        )


class PermissaoFuncionalViewSet(viewsets.ReadOnlyModelViewSet):
    """
    Endpoint read-only para listar permissões funcionais de negócio.
    """

    queryset = PermissaoFuncional.objects.prefetch_related("groups").all()
    serializer_class = PermissaoFuncionalSerializer
    # Issue #1222 (Epic 1): admin de permissões funcionais é DAT puro
    permission_classes = [HasPerm("manage_admin_registries")]
    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_fields = ["category", "is_system"]
    search_fields = ["codename", "label", "description"]
    ordering_fields = ["category", "label", "codename"]
    ordering = ["category", "label"]


class RBACMetaView(APIView):
    """
    Metadados de RBAC para telas admin.
    """

    # Issue #1222 (Epic 1): admin RBAC é DAT puro
    permission_classes = [HasPerm("manage_admin_registries")]

    def get(self, request: Request, *args: object, **kwargs: object) -> Response:
        classificacoes = list(GroupClassificacao.objects.select_related("group").values_list("group__name", "tipo"))
        dynamic_setor_groups = {
            group_name for group_name, tipo in classificacoes if tipo == GroupClassificacao.Tipo.SETOR
        }

        categories = list(PermissaoFuncional.objects.values_list("category", flat=True).distinct().order_by("category"))
        return Response(
            {
                "setor_groups": sorted(set(SETOR_GROUPS) | dynamic_setor_groups),
                # #2071: mesma lista que o save do formulário de Usuários substitui.
                "funcao_groups": sorted(nomes_grupos_funcao()),
                # #1914: vocabulário canônico de setor-de-produto (Gerencia.setor_canonico) —
                # DISTINTO dos setor_groups (RBAC). O FE monta um Select FECHADO na conferência.
                "setores_produto": sorted(SETORES_PRODUTO),
                "categories": categories,
            },
            status=status.HTTP_200_OK,
        )


class _EdicaoDeFuncoesSerializer(serializers.Serializer):  # type: ignore[type-arg]
    """Corpo da prévia: as capacidades pedidas por função (`itens`) ou a versão a que se volta (`restaura_versao`)."""

    itens = serializers.ListField(child=serializers.DictField(), required=False)
    restaura_versao = serializers.IntegerField(required=False, min_value=1)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        if ("itens" in attrs) == ("restaura_versao" in attrs):
            raise serializers.ValidationError("Mande `itens` ou `restaura_versao`, um dos dois.")
        return attrs


class _SalvarFuncoesSerializer(_EdicaoDeFuncoesSerializer):
    """Corpo do salvar: o da prévia, a versão que a tela leu, o `hash` da prévia mostrada e o motivo (A9)."""

    versao_esperada = serializers.IntegerField(allow_null=True)
    hash_previa = serializers.CharField()
    motivo = serializers.CharField(allow_blank=True, max_length=500)

    def validate_motivo(self, value: str) -> str:
        if motivo_curto(value):
            raise serializers.ValidationError("Escreva o motivo com pelo menos 10 letras, sem nome nem CPF.")
        return value


def _editar(request: Request, gerencia_id: int, *, gravar: bool) -> Response:
    """Prévia ou salvar (LIB-64 PR 3): 400 para pedido inválido ou trava; 409 para conflito ou congelamento."""
    get_object_or_404(Gerencia, pk=gerencia_id)
    corpo = (_SalvarFuncoesSerializer if gravar else _EdicaoDeFuncoesSerializer)(data=request.data)
    corpo.is_valid(raise_exception=True)
    dados: dict[str, Any] = dict(corpo.validated_data)
    try:
        resultado = editar_funcoes(gerencia_id, gravar=gravar, autor=request.user, **dados)
    except EdicaoRecusada as exc:
        return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    except ConflitoDeEdicao as exc:
        return Response({"detail": str(exc)}, status=status.HTTP_409_CONFLICT)
    return Response(resultado)


class FuncoesDoSetorView(APIView):
    """`GET` e `PUT /api/setores/<gerencia_id>/funcoes/` (LIB-64 PR 2 e 3): as funções da gerência.

    GET com a capacidade da tela de Setores (`manage_admin_registries`). Para o superusuário vêm também as
    capacidades que a tela oferece e as travas de cada função: a regra fica só no servidor. PUT (salvar a edição ou
    voltar para uma versão) é só do superusuário (decisão de 23/11/2026). A resposta evita os nomes `funcoes`,
    `setores` e `permissions` (o lint do front recusa lê-los).
    """

    def get_permissions(self) -> list[Any]:
        if self.request.method == "PUT":
            return [SuperuserOnly()]
        return [HasPerm("manage_admin_registries")()]

    def get(self, request: Request, gerencia_id: int) -> Response:
        gerencia = get_object_or_404(Gerencia, pk=gerencia_id)
        ultima = ultima_versao(gerencia)
        edita = bool(getattr(request.user, "is_superuser", False))
        todas = list(PermissaoFuncional.objects.order_by("label").values_list("codename", "label"))
        itens: list[dict[str, Any]] = []
        for funcao in (
            FuncaoSetor.objects.filter(gerencia=gerencia)
            .prefetch_related(Prefetch("capacidades", queryset=PermissaoFuncional.objects.order_by("label")))
            .order_by("ordem", "nome")
        ):
            marcadas = {c.codename for c in funcao.capacidades.all()}
            item: dict[str, Any] = {
                "id": funcao.pk,
                "nome": funcao.nome,
                "papel_base": funcao.papel_base,
                "padrao": funcao.padrao,
                "ativa": funcao.ativa,
                "ordem": funcao.ordem,
                "capacidades": [{"codename": c.codename, "label": c.label} for c in funcao.capacidades.all()],
            }
            if edita:
                # A caixa marcada onde não pode estar (trava violada por fora) fica livre: desmarcar a desfaz.
                travas = {
                    c: motivo_da_trava(funcao.papel_base, c)
                    for c, _ in todas
                    if not (c in marcadas and not pode_estar(gerencia.nome, funcao.papel_base, c))
                }
                item["travas"] = {c: m for c, m in travas.items() if m}
            itens.append(item)
        resposta: dict[str, Any] = {
            "gerencia": {
                "id": gerencia.pk,
                "nome": gerencia.nome,
                "rotulo": gerencia.rotulo,
                "ativo": gerencia.ativo,
            },
            "versao": ultima.numero if ultima is not None else None,
            "itens": itens,
            "congelada": congelamento_ativo(),
        }
        if edita:
            resposta["capacidades_disponiveis"] = [
                {"codename": c, "label": label, "mexe_na_agenda": c in MEXEM_NA_AGENDA} for c, label in todas
            ]
        return Response(resposta)

    def put(self, request: Request, gerencia_id: int) -> Response:
        return _editar(request, gerencia_id, gravar=True)


class FuncoesDoSetorPreviaView(APIView):
    """`POST /api/setores/<gerencia_id>/funcoes/previa/` (LIB-64 PR 3): quem ganha e quem perde, sem gravar nada.

    Só o superusuário. A resposta traz o nome de cada pessoa (só para a tela, decisão A4) e o `hash` que o PUT confere.
    """

    permission_classes = [SuperuserOnly]

    def post(self, request: Request, gerencia_id: int) -> Response:
        return _editar(request, gerencia_id, gravar=False)


class FuncoesDoSetorHistoricoView(APIView):
    """`GET /api/setores/<gerencia_id>/funcoes/historico/` (LIB-64 PR 3): as versões, da mais nova para a mais velha.

    Só o superusuário (decisão A8). Quem salvou aparece pelo nome, nunca pelo username (que é o CPF).
    """

    permission_classes = [SuperuserOnly]

    def get(self, request: Request, gerencia_id: int) -> Response:
        gerencia = get_object_or_404(Gerencia, pk=gerencia_id)
        versoes = FuncoesSetorVersao.objects.filter(gerencia=gerencia).select_related("autor").order_by("-numero")
        return Response(
            [
                {
                    "numero": v.numero,
                    "criada_em": v.criada_em,
                    "autor": (v.autor.get_full_name() or f"u{v.autor_id}") if v.autor is not None else None,
                    "motivo": v.motivo,
                    "origem": v.origem,
                    "origem_label": v.get_origem_display(),
                    "restaura_versao": v.restaura_versao,
                }
                for v in versoes
            ]
        )


class AuditLogViewSet(viewsets.ReadOnlyModelViewSet):
    """
    ViewSet para consulta de Logs de Auditoria (read-only).

    PA-05: Apenas leitura, para rastreamento de ações críticas.

    Filtros disponíveis:
    - action: tipo de ação (CREATE, UPDATE, DELETE, APPROVE, REJECT, IMPORT, etc.)
    - usuario: FK (ID do usuário)
    - model_name: nome do modelo afetado
    - search: busca em justificativa, details
    - ordering: timestamp, action, id
    """

    queryset = AuditLog.objects.select_related("usuario").all()
    serializer_class = AuditLogSerializer
    # Issue #1233 (Epic 4.2.a): logs visíveis por motivo legítimo de acesso.
    # Policy `access_audit_logs` = DAT (`manage_admin_registries`) + Controle
    # (`operate_preagenda`), pelo pacote da lotação. A gerente da Superintendência
    # e o Gerente não leem o log (PR 6 do hardening RBAC).
    permission_classes = [CanAccessAuditLogs]

    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_fields = ["action", "usuario", "model_name"]
    search_fields = ["action", "model_name"]
    ordering_fields = ["created_at", "action", "id"]
    ordering = ["-created_at"]

    def get_queryset(self) -> QuerySet[AuditLog]:
        """Virada de ano: a linha do evento de histórico (justificativa, retrato da exclusão) só o superusuário e o DAT leem, com a chave de reserva ligada."""
        return scope_auditoria(super().get_queryset(), self.request.user)
