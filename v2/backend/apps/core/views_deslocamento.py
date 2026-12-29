"""
Deslocamento CRUD API — Issue #188

Endpoints:
- GET /api/deslocamentos/ - List with filters
- GET /api/deslocamentos/{id}/ - Retrieve
- POST /api/deslocamentos/ - Create (AuditLog)
- PUT /api/deslocamentos/{id}/ - Update (AuditLog)
- DELETE /api/deslocamentos/{id}/ - Delete (AuditLog)

Permissions (#1454):
- IsAuthenticated. Escrita é owner-forced: cada usuário registra a própria
  viagem. Registrar/transferir em nome de outro exige delegação
  (`user_can_delegate_deslocamento`: operate_preagenda | view_all_availability, ou
  o P16 do PR 8 — GERENTE/COORDENADOR/APOIO para o formador ou coordenador da própria gerência).
  Leitura escopada por EquipeGerencia + próprio (owner).
- GET /api/deslocamentos/alvos/?papel=formador|coordenador - Quem o usuário pode pôr no campo (seletor)

Filters:
- usuario_id: Filter by usuario ID
- data_inicio: Filter by start_date >= value (YYYY-MM-DD)
- data_fim: Filter by end_date <= value (YYYY-MM-DD)
- origem: Case-insensitive partial match
- destino: Case-insensitive partial match

Ordering:
- Default: -start_date (most recent first)
- Available: start_date, end_date, origem, destino

Pagination:
- 50 per page
"""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportMissingParameterType=false, reportAttributeAccessIssue=false, reportReturnType=false, reportArgumentType=false, reportUntypedBaseClass=false, reportMissingTypeArgument=false, reportOptionalMemberAccess=false, reportCallIssue=false, reportUntypedFunctionDecorator=false, reportMissingTypeStubs=false

from __future__ import annotations

from typing import Any

from django.db import transaction
from django.db.models import Exists, OuterRef, Q, QuerySet
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.filters import OrderingFilter
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import SAFE_METHODS, BasePermission, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response

from django_filters.rest_framework import DjangoFilterBackend
from drf_spectacular.utils import OpenApiParameter, extend_schema

from .models import AuditLog, Deslocamento, EquipeGerencia, Usuario
from .rbac.helpers import user_has_any_perm
from .rbac.policies import (
    user_can_delegate_deslocamento,
    user_delega_deslocamento_de_qualquer_um,
    vinculos_alvo_deslocamento,
)
from .serializers import DeslocamentoSerializer, UsuarioOptionSerializer
from .services.agenda_historico import exigir_janela_gravavel, exigir_registro_gravavel, so_o_fim_mudou
from .services.visibilidade_ano import q_visivel_vigente
from .utils.net import get_client_ip
from .views_options import formadores_do_setor

# `?papel=` do seletor `alvos` → papel do vínculo. Sem o parâmetro vale `formador` (contrato de antes de 21/12/2026).
PAPEL_DO_ALVO = {"formador": "FORMADOR", "coordenador": "COORDENADOR"}

# Campos que a edição compara para o rastro (`usuario` à parte: guarda o id de antes e o de depois).
CAMPOS_DO_DIFF = ("origem", "destino", "start_date", "end_date", "observacao", "meio_transporte")


def _valor_no_log(valor: Any) -> Any:
    """Como o diff do AuditLog guarda um valor: id continua número, data vira ISO, vazio vira texto vazio."""
    if isinstance(valor, int):
        return valor
    if hasattr(valor, "isoformat"):
        return valor.isoformat()
    return str(valor) if valor else ""


def _detalhes_do_deslocamento(
    request: Request, deslocamento: Deslocamento, *, delegated: bool, **extra: Any
) -> dict[str, Any]:
    """`details` do AuditLog de criar, editar e apagar deslocamento: as mesmas chaves nos três.

    Só ids, datas, municípios e o meio de transporte: sem nome, e-mail nem login de ninguém. A observação segue como
    sempre foi (decisão de Matheus, 21/12/2026): criar e apagar a gravam em `observacao` (via `extra`); a edição a
    grava só no diff, quando ela muda. `usuario_id` é o nome histórico (já gravado e documentado) e fica como alias de
    `target_user_id`: a pessoa do registro (na edição, depois de salvar). Quem agiu é o `usuario` do próprio AuditLog.
    """
    return {
        "deslocamento_id": deslocamento.id,
        "usuario_id": deslocamento.usuario_id,
        "target_user_id": deslocamento.usuario_id,
        "origem": deslocamento.origem,
        "destino": deslocamento.destino,
        "start_date": deslocamento.start_date.isoformat(),
        "end_date": deslocamento.end_date.isoformat(),
        "meio_transporte": deslocamento.meio_transporte or "",
        "delegated": delegated,
        "ip_address": get_client_ip(request),
        "user_agent": request.META.get("HTTP_USER_AGENT", "")[:200],
        **extra,
    }


class PodeColocarEssaPessoa(BasePermission):
    """Escrita com `usuario` de outra pessoa: 403 para quem não delega para ela, antes de qualquer validação.

    Olha o `usuario` cru do corpo e pergunta à policy só pelo id, sem buscar o usuário. Por isso id que não
    existe, conta inativa, outra gerência, vínculo vencido e papel errado recebem o MESMO 403 (nada revela
    quais contas existem) e quem não delega leva 403 até para um id inventado. Valor ausente ou mal formado
    segue para o serializer (400). As checagens de `perform_create`/`perform_update` ficam como segunda trava,
    sobre o usuário já resolvido pelo serializer.
    """

    message = "Você não tem permissão para registrar deslocamento em nome de outro usuário."

    def has_permission(self, request: Request, view: Any) -> bool:
        if request.method in SAFE_METHODS:
            return True
        try:
            alvo_id = int(request.data.get("usuario"))
        except (AttributeError, TypeError, ValueError):  # corpo que não é objeto, ou `usuario` ausente ou torto
            return True
        return alvo_id == request.user.id or user_can_delegate_deslocamento(request.user, alvo_id)


class DeslocamentoPagination(PageNumberPagination):
    """Pagination for Deslocamento list (50 per page)."""

    page_size = 50
    page_size_query_param = "page_size"
    max_page_size = 100


class DeslocamentoViewSet(viewsets.ModelViewSet):
    """
    CRUD ViewSet for Deslocamento model (Issue #188).

    Provides full CRUD operations for travel records between municipalities.

    Permissions (#1454):
        - IsAuthenticated. Escrita owner-forced (self-service); delegação
          (registrar/transferir p/ outro) exige `user_can_delegate_deslocamento`
          (operate_preagenda | view_all_availability, ou o P16 do PR 8 para o
          formador ou coordenador da gerência). Leitura escopada por EquipeGerencia + owner.

    Filters:
        - usuario_id: Filter by usuario ID
        - data_inicio: Filter by start_date >= value (YYYY-MM-DD)
        - data_fim: Filter by end_date <= value (YYYY-MM-DD)
        - origem: Case-insensitive partial match
        - destino: Case-insensitive partial match

    Ordering:
        - Default: -start_date (most recent first)
        - Available: start_date, end_date, origem, destino

    Pagination:
        - 50 per page

    AuditLog:
        - CREATE: Records creation with usuario, IP, and details
        - UPDATE: Records update with changed fields
        - DELETE: Records deletion with original data
    """

    queryset = Deslocamento.objects.select_related("usuario").all()
    serializer_class = DeslocamentoSerializer
    # Onda 1 C2 (2026-04-27): camada de tradução semântica.
    # Quem tem capability `view_all_availability` (Controle e DAT, pelo pacote
    # do perfil da gerência — `services/rbac_pacotes.py`) bypassa scope. Quem não
    # tem cai em filtro por gerência via `EquipeGerencia` (aplicado em `get_queryset`). Gerente/Coord/Apoio
    # veem os próprios e os de usuários das gerências onde têm o papel (PR 9).
    # A formadora vê só os próprios (P9-1).
    permission_classes = [IsAuthenticated, PodeColocarEssaPessoa]
    pagination_class = DeslocamentoPagination
    filter_backends = [DjangoFilterBackend, OrderingFilter]
    ordering_fields = ["start_date", "end_date", "origem", "destino"]
    ordering = ["-start_date"]  # Default: most recent first

    def get_queryset(self) -> QuerySet:
        """
        Apply scope filter (RBAC) + query param filters.

        Scope (Onda 1 C2, 2026-04-27):
        - Superuser: vê tudo (bypass)
        - Capability `view_all_availability` (Controle e DAT, pelo pacote do perfil da gerência): vê tudo
        - Demais autenticados: os próprios, mais os de usuários com vínculo vigente
          nas gerências onde têm papel G/C/A (PR 9, P9-1: a formadora vê só os próprios).

        Query param filters:
        - usuario_id, data_inicio, data_fim, origem, destino
        """
        queryset = super().get_queryset()
        user = self.request.user

        # Scope filter — aplicar APÓS auth (IsAuthenticated em permission_classes)
        # mas antes dos filtros de query params (não filtra duas vezes).
        if not getattr(user, "is_superuser", False) and not user_has_any_perm(user, "view_all_availability"):
            user_gerencia_ids = list(EquipeGerencia.gerencias_de_atuacao(user))
            # #1454: o próprio dono sempre vê/edita os próprios deslocamentos
            # (self-service), além dos de usuários com vínculo VIGENTE na(s)
            # gerência(s) do solicitante. Exists correlaciona a vigência do
            # membro-alvo — o join reverso `usuario__equipes__` não compõe com o
            # helper de vigência `vigentes_em()` (e o Exists já dispensa o .distinct()).
            vinculo_vigente = EquipeGerencia.vigentes_com_escopo_em().filter(
                usuario_id=OuterRef("usuario_id"),
                gerencia_id__in=user_gerencia_ids,
            )
            queryset = queryset.filter(Q(usuario=user) | Exists(vinculo_vigente))

        # Virada de ano (PR 3): quem não é do histórico vê só o deslocamento corrente, também nas ações de escrita (o id de
        # histórico dá o 404 de um id que não existe). É um AND: o ano só tira, nunca dá alcance. Data simples, sem fuso.
        # Ajustes A (R2, 28/12/2026): o que começou em ano de histórico mas ainda vale (o fim é do primeiro ano visível em
        # diante) segue visível; só o que terminou antes é histórico.
        queryset = queryset.filter(q_visivel_vigente(user, "start_date", "end_date", com_hora=False))

        # Filter by usuario_id
        usuario_id = self.request.query_params.get("usuario_id")
        if usuario_id:
            queryset = queryset.filter(usuario_id=usuario_id)

        # Filter by data_inicio (start_date >= value)
        data_inicio = self.request.query_params.get("data_inicio")
        if data_inicio:
            queryset = queryset.filter(start_date__gte=data_inicio)

        # Filter by data_fim (end_date <= value)
        data_fim = self.request.query_params.get("data_fim")
        if data_fim:
            queryset = queryset.filter(end_date__lte=data_fim)

        # Filter by origem (case-insensitive partial match)
        origem = self.request.query_params.get("origem")
        if origem:
            queryset = queryset.filter(origem__icontains=origem)

        # Filter by destino (case-insensitive partial match)
        destino = self.request.query_params.get("destino")
        if destino:
            queryset = queryset.filter(destino__icontains=destino)

        return queryset

    def _ensure_owner_or_delegate(self, instance: Deslocamento) -> None:
        """#1454 (audit 2026-07-10): a ESCRITA é owner-forced.

        A leitura é escopada por EquipeGerencia (o usuário vê os deslocamentos dos
        colegas da gerência, para o mapa de disponibilidade), mas editar ou remover
        a viagem de outro exige delegação (`user_can_delegate_deslocamento`). Sem
        este gate objeto-nível, `get_queryset` entrega o registro do colega e
        `perform_update`/`perform_destroy` o alterariam sem 403 — a mesma família do
        IDOR do CREATE, só que na mutação/remoção.
        """
        user = self.request.user
        if instance.usuario_id != user.id and not user_can_delegate_deslocamento(user, instance.usuario):
            raise PermissionDenied("Você não tem permissão para alterar deslocamento de outro usuário.")

    @extend_schema(
        summary="Quem posso pôr no campo Formador ou Coordenador do deslocamento",
        description=(
            "Usuários (além de si) para quem o usuário registra deslocamento, do papel pedido em `papel` "
            "(`formador`, o padrão, ou `coordenador`): os de todas as gerências ativas para Controle, DAT e "
            "superusuário; os da gerência onde é GERENTE, COORDENADOR ou APOIO vigente (P16); vazio para os "
            "demais (registram só a própria viagem). Nunca inclui o próprio usuário."
        ),
        parameters=[OpenApiParameter("papel", str, enum=sorted(PAPEL_DO_ALVO), required=False)],
        responses=UsuarioOptionSerializer(many=True),
    )
    @action(detail=False, methods=["get"], pagination_class=None)
    def alvos(self, request: Request) -> Response:
        """Seletor da tela de Deslocamentos: só quem `user_can_delegate_deslocamento` aceita (P16, O8-5)."""
        user = request.user
        papel = request.query_params.get("papel", "formador")
        if papel not in PAPEL_DO_ALVO:
            raise ValidationError({"papel": "Use formador ou coordenador."})
        de_qualquer_um = user_delega_deslocamento_de_qualquer_um(user)
        if de_qualquer_um and papel == "formador":
            usuarios = formadores_do_setor(user)
        else:
            vinculos = (
                EquipeGerencia.vigentes_em().filter(papel=PAPEL_DO_ALVO[papel], gerencia__ativo=True)
                if de_qualquer_um
                else vinculos_alvo_deslocamento(user, {PAPEL_DO_ALVO[papel]})
            )
            usuarios = Usuario.objects.filter(is_active=True, id__in=vinculos.values("usuario_id"))
        usuarios = usuarios.exclude(pk=user.pk).order_by("first_name", "last_name")
        return Response(UsuarioOptionSerializer(usuarios, many=True).data)

    def perform_create(self, serializer: DeslocamentoSerializer) -> None:
        """
        Cria Deslocamento (owner-forced) e registra AuditLog.

        #1454 (2026-07-09): self-service por padrão — cada pessoa registra a
        própria viagem. `usuario` omitido ou == request.user → grava para o
        próprio. `usuario` != request.user → exige capability de delegação
        (`user_can_delegate_deslocamento`); caso contrário 403 (IDOR bloqueado).
        Delegação registra AuditLog com `delegated=True`.

        AuditLog records:
        - action: CREATE_DESLOCAMENTO
        - details: `_detalhes_do_deslocamento` (as mesmas chaves de editar e apagar)
        """
        request_user = self.request.user
        target = serializer.validated_data.get("usuario")
        # Virada de ano: criar para dentro do histórico é escrever nele (só o DAT e o superusuário gravam, com a chave de reserva ligada).
        exigir_janela_gravavel(
            request_user,
            serializer.validated_data["start_date"],
            serializer.validated_data["end_date"],
            campo="start_date",
        )

        # Anti-IDOR: delegação (alvo != próprio) exige capability explícita.
        if target is None or target.id == request_user.id:
            deslocamento = serializer.save(usuario=request_user)
            delegated = False
        else:
            if not user_can_delegate_deslocamento(request_user, target):
                raise PermissionDenied("Você não tem permissão para registrar deslocamento em nome de outro usuário.")
            deslocamento = serializer.save()
            delegated = True

        # Create AuditLog
        AuditLog.objects.create(
            usuario=self.request.user,
            action=AuditLog.Action.CREATE_DESLOCAMENTO,
            model_name="Deslocamento",
            details=_detalhes_do_deslocamento(
                self.request, deslocamento, delegated=delegated, observacao=deslocamento.observacao or ""
            ),
        )

    def perform_update(self, serializer: DeslocamentoSerializer) -> None:
        """
        Update Deslocamento and log to AuditLog.

        AuditLog records:
        - action: UPDATE_DESLOCAMENTO
        - details: `_detalhes_do_deslocamento` (depois de salvar) mais o diff: changed_fields, prev_values e
          new_values. A troca de `usuario` é um campo do diff (ids de antes e de depois) e basta para gravar.
        """
        instance = self.get_object()
        # Virada de ano: a data lida (o corte pode ter passado desde o `get_object`: 404) e a de depois da edição (levar a
        # data para dentro do histórico: 400).
        exigir_registro_gravavel(self.request.user, instance.start_date, instance.end_date)

        # #1454 (audit 2026-07-10): editar viagem de outro exige delegação, mesmo
        # que o escopo de leitura entregue o registro do colega.
        self._ensure_owner_or_delegate(instance)
        exigir_janela_gravavel(
            self.request.user,
            serializer.validated_data.get("start_date", instance.start_date),
            serializer.validated_data.get("end_date", instance.end_date),
            campo="start_date",
            campo_do_fim=(
                "end_date" if so_o_fim_mudou(serializer.validated_data, instance, "start_date", "end_date") else None
            ),
            inicio_anterior=instance.start_date,
        )

        # #1454: bloqueia reatribuição do dono para terceiro sem delegação.
        request_user = self.request.user
        reassign_target = serializer.validated_data.get("usuario")
        if (
            reassign_target is not None
            and reassign_target.id != instance.usuario_id
            and reassign_target.id != request_user.id
            and not user_can_delegate_deslocamento(request_user, reassign_target)
        ):
            raise PermissionDenied("Você não tem permissão para transferir deslocamento para outro usuário.")

        # Track changed fields (`usuario` leva o id de antes e o de depois)
        antes_e_depois = {
            "usuario": (
                instance.usuario_id,
                reassign_target.id if reassign_target is not None else instance.usuario_id,
            ),
            **{
                campo: (getattr(instance, campo), serializer.validated_data.get(campo, getattr(instance, campo)))
                for campo in CAMPOS_DO_DIFF
            },
        }
        changed_fields: list[str] = []
        prev_values: dict[str, Any] = {}
        new_values: dict[str, Any] = {}
        for campo, (antes, depois) in antes_e_depois.items():
            antes_no_log, depois_no_log = _valor_no_log(antes), _valor_no_log(depois)
            if antes_no_log != depois_no_log:
                changed_fields.append(campo)
                prev_values[campo], new_values[campo] = antes_no_log, depois_no_log

        deslocamento = serializer.save()

        # Create AuditLog if there are changes
        if changed_fields:
            delegated = not (instance.usuario_id == request_user.id == deslocamento.usuario_id)
            AuditLog.objects.create(
                usuario=self.request.user,
                action=AuditLog.Action.UPDATE_DESLOCAMENTO,
                model_name="Deslocamento",
                details=_detalhes_do_deslocamento(
                    self.request,
                    deslocamento,
                    delegated=delegated,
                    changed_fields=changed_fields,
                    prev_values=prev_values,
                    new_values=new_values,
                ),
            )

    def perform_destroy(self, instance: Deslocamento) -> None:
        """
        Delete Deslocamento and log to AuditLog.

        AuditLog records:
        - action: DELETE_DESLOCAMENTO
        - details: `_detalhes_do_deslocamento` (as mesmas chaves de criar e editar)
        """
        # Virada de ano: a data lida (o corte pode ter passado desde o `get_object`): 404.
        exigir_registro_gravavel(self.request.user, instance.start_date, instance.end_date)
        # #1454 (audit 2026-07-10): só o dono (ou delegado) remove a viagem.
        self._ensure_owner_or_delegate(instance)

        # AuditLog + delete no MESMO atomic(): se o delete falhar, o AuditLog
        # (DELETE_DESLOCAMENTO) é desfeito junto (senão sobra trilha "excluído" para
        # um registro que continua existindo — ATOMIC_REQUESTS=False → a request não
        # é atômica por si).
        with transaction.atomic():
            # Create AuditLog before deletion
            AuditLog.objects.create(
                usuario=self.request.user,
                action=AuditLog.Action.DELETE_DESLOCAMENTO,
                model_name="Deslocamento",
                details=_detalhes_do_deslocamento(
                    self.request,
                    instance,
                    delegated=instance.usuario_id != self.request.user.id,
                    observacao=instance.observacao or "",
                ),
            )

            # Delete instance
            instance.delete()
