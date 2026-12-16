"""
AS v2 — Relacionamento: demandas dos municípios e categorias (1ª entrega, 16/12/2026).

Ler: `access_demandas_municipio` (quem registra e a Diretoria). Escrever: `manage_demandas_municipio`. Não há
exclusão. Toda regra roda no servidor, dentro de uma transação, e o AuditLog guarda só ids, escolhas e nomes de
campos (nunca nome, descrição ou texto). Spec: `docs/specs/backend/relacionamento.spec.md`.
"""

# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportMissingParameterType=false, reportAttributeAccessIssue=false, reportReturnType=false, reportArgumentType=false, reportUntypedBaseClass=false, reportMissingTypeArgument=false, reportOptionalMemberAccess=false, reportCallIssue=false, reportUntypedFunctionDecorator=false, reportMissingTypeStubs=false, reportIncompatibleVariableOverride=false, reportIncompatibleMethodOverride=false

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime, timedelta
from typing import Any

from django.db import IntegrityError, transaction
from django.db.models import Count, Q, QuerySet
from django.db.models.functions import Lower
from django.utils import timezone
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.request import Request
from rest_framework.response import Response

from django_filters import rest_framework as filters
from django_filters.rest_framework import DjangoFilterBackend
from drf_spectacular.utils import extend_schema, inline_serializer

from apps.core.models import AuditLog, CategoriaDemanda, Demanda, EncaminhamentoDemanda
from apps.core.rbac import CanAccessDemandasMunicipio, CanManageDemandasMunicipio
from apps.core.rbac.policies import user_has_policy
from apps.core.serializers.relacionamento import (
    CATEGORIA_REPETIDA,
    CategoriaDemandaSerializer,
    DemandaDetalheSerializer,
    DemandaEscritaSerializer,
    DemandaSerializer,
    EncaminhamentoDemandaSerializer,
    linha_do_tempo,
)
from apps.core.services.audit import registrar_auditoria
from apps.core.views.mixins import LockOnWriteMixin


class DemandaFilter(filters.FilterSet):
    """categoria, tipo, situacao, colecao, municipio, mes (AAAA-MM, pela data do contato) e q."""

    mes = filters.CharFilter(method="filtrar_mes")
    q = filters.CharFilter(method="filtrar_q")

    class Meta:  # type: ignore[misc]
        model = Demanda
        fields = ["categoria", "tipo", "situacao", "colecao", "municipio"]

    def filtrar_mes(self, queryset: QuerySet[Demanda], name: str, value: str) -> QuerySet[Demanda]:
        try:
            mes = datetime.strptime(value, "%Y-%m")
        except ValueError:
            raise ValidationError({"mes": ["Use o formato AAAA-MM."]}) from None
        return queryset.filter(data_contato__year=mes.year, data_contato__month=mes.month)

    def filtrar_q(self, queryset: QuerySet[Demanda], name: str, value: str) -> QuerySet[Demanda]:
        # ponytail: `icontains` não ignora acento; se fizer falta, extensão `unaccent` do PostgreSQL.
        condicao = Q(municipio__nome__icontains=value) | Q(descricao__icontains=value)
        if value.isdecimal() and len(value) < 19:  # o número da demanda; além disso estoura o bigint
            condicao |= Q(pk=int(value))
        return queryset.filter(condicao)


class _RelacionamentoViewSet(viewsets.GenericViewSet):
    """Leitura para as ações de `LEITURA`; qualquer outra (inclusive método sem rota) exige escrever."""

    http_method_names = ["get", "post", "patch", "head", "options"]
    LEITURA = frozenset({"list", "retrieve", "resumo"})

    def get_permissions(self) -> list[Any]:
        # Os @action não declaram permission_classes: quem decide é só este método.
        if self.action in self.LEITURA:
            return [CanAccessDemandasMunicipio()]
        return [CanManageDemandasMunicipio()]

    def _auditar(self, acao: str, modelo: str, **detalhes: Any) -> None:
        registrar_auditoria(actor=self.request.user, action=acao, model_name=modelo, details=detalhes)


class DemandaViewSet(
    LockOnWriteMixin,
    mixins.CreateModelMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    _RelacionamentoViewSet,
):
    queryset = Demanda.objects.select_related("municipio", "categoria", "colecao", "registrada_por").order_by(
        "-data_contato", "-id"
    )
    filter_backends = [DjangoFilterBackend]
    filterset_class = DemandaFilter

    def get_queryset(self) -> QuerySet[Demanda]:
        queryset = super().get_queryset()  # PATCH trava a linha (LockOnWriteMixin)
        if self.action == "retrieve":
            queryset = queryset.prefetch_related(linha_do_tempo())
        return queryset

    def get_serializer_class(self) -> Any:
        if self.action in ("create", "partial_update"):
            return DemandaEscritaSerializer
        return DemandaDetalheSerializer if self.action == "retrieve" else DemandaSerializer

    def get_serializer_context(self) -> dict[str, Any]:
        contexto = super().get_serializer_context()
        contexto["pode_escrever"] = user_has_policy(self.request.user, "manage_demandas_municipio")
        return contexto

    def _anotar(self, demanda: Demanda, *textos: str) -> None:
        for texto in textos:
            EncaminhamentoDemanda.objects.create(demanda=demanda, texto=texto, autor=self.request.user)

    @transaction.atomic
    def perform_create(self, serializer: DemandaEscritaSerializer) -> None:
        concluida = serializer.validated_data["tipo"] == Demanda.Tipo.SATISFACAO
        demanda: Demanda = serializer.save(
            registrada_por=self.request.user,
            origem=Demanda.Origem.RELACIONAMENTO,
            situacao=Demanda.Situacao.CONCLUIDA if concluida else Demanda.Situacao.ABERTA,
        )
        self._anotar(
            demanda,
            f"Demanda registrada por {self.request.user} ({demanda.get_canal_display()}).",
            *(f"Encaminhada para {Demanda.Area(area).label}." for area in demanda.areas),
        )
        self._auditar(
            AuditLog.Action.CREATE,
            "Demanda",
            demanda_id=demanda.pk,
            municipio_id=demanda.municipio_id,
            categoria_id=demanda.categoria_id,
            tipo=demanda.tipo,
            canal=demanda.canal,
            situacao=demanda.situacao,
        )

    def perform_update(self, serializer: DemandaEscritaSerializer) -> None:
        """Mudar a situação e corrigir. Sem mudança real, não grava nada. Já vem em transação (LockOnWriteMixin)."""
        demanda: Demanda = serializer.instance
        mudados = [campo for campo, valor in serializer.validated_data.items() if getattr(demanda, campo) != valor]
        if not mudados:
            return
        serializer.save()
        if "situacao" in mudados:
            self._anotar(demanda, f"Situação alterada para “{demanda.get_situacao_display()}”.")
            self._auditar(AuditLog.Action.UPDATE, "Demanda", demanda_id=demanda.pk, situacao=demanda.situacao)
        corrigidos = [campo for campo in mudados if campo != "situacao"]
        if corrigidos:
            self._anotar(demanda, f"Demanda corrigida por {self.request.user}.")
            self._auditar(AuditLog.Action.UPDATE, "Demanda", demanda_id=demanda.pk, campos=corrigidos)

    @extend_schema(
        request=EncaminhamentoDemandaSerializer,
        responses={201: EncaminhamentoDemandaSerializer},
        summary="Acrescentar um encaminhamento à demanda",
    )
    @action(detail=True, methods=["post"])
    def encaminhamentos(self, request: Request, pk: str | None = None) -> Response:
        demanda = self.get_object()
        serializer = EncaminhamentoDemandaSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            criado = serializer.save(demanda=demanda, autor=request.user)
            self._auditar(
                AuditLog.Action.CREATE,
                "EncaminhamentoDemanda",
                demanda_id=demanda.pk,
                encaminhamento_id=criado.pk,
            )
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    @extend_schema(
        responses=inline_serializer(
            "ResumoDemandas",
            {
                nome: serializers.IntegerField()
                for nome in ("em_aberto", "prazo_vencido", "insatisfacoes_em_aberto", "concluidas_30_dias")
            },
        ),
        summary="Os quatro indicadores das demandas",
    )
    @action(detail=False, methods=["get"])
    def resumo(self, request: Request) -> Response:
        """Sempre sobre todas as demandas (os filtros da lista não valem aqui). Dia de Fortaleza."""
        hoje = timezone.localdate()
        aberta = ~Q(situacao=Demanda.Situacao.CONCLUIDA)
        return Response(
            Demanda.objects.aggregate(
                em_aberto=Count("id", filter=aberta),
                prazo_vencido=Count("id", filter=aberta & Q(prazo__lt=hoje)),
                insatisfacoes_em_aberto=Count("id", filter=aberta & Q(tipo=Demanda.Tipo.INSATISFACAO)),
                concluidas_30_dias=Count(
                    "id",
                    filter=Q(situacao=Demanda.Situacao.CONCLUIDA, data_contato__gte=hoje - timedelta(days=30)),
                ),
            )
        )


@contextmanager
def _nome_unico() -> Iterator[None]:
    """A conferência do serializer não vê a categoria que outra pessoa grava ao mesmo tempo: quem segura é a
    constraint do banco, e a resposta é o mesmo 400."""
    try:
        with transaction.atomic():
            yield
    except IntegrityError as erro:
        if "categoria_demanda_nome_unico" not in str(erro):
            raise
        raise ValidationError({"nome": [CATEGORIA_REPETIDA]}) from None


class CategoriaDemandaViewSet(
    mixins.CreateModelMixin,
    mixins.ListModelMixin,
    mixins.UpdateModelMixin,
    _RelacionamentoViewSet,
):
    queryset = CategoriaDemanda.objects.annotate(total_demandas=Count("demandas")).order_by(Lower("nome"))
    serializer_class = CategoriaDemandaSerializer

    def perform_create(self, serializer: CategoriaDemandaSerializer) -> None:
        with _nome_unico():
            categoria = serializer.save()
            self._auditar(AuditLog.Action.CREATE, "CategoriaDemanda", categoria_id=categoria.pk, ativa=categoria.ativa)

    def perform_update(self, serializer: CategoriaDemandaSerializer) -> None:
        categoria: CategoriaDemanda = serializer.instance
        mudados = [campo for campo, valor in serializer.validated_data.items() if getattr(categoria, campo) != valor]
        if not mudados:
            return
        with _nome_unico():
            serializer.save()
            self._auditar(
                AuditLog.Action.UPDATE,
                "CategoriaDemanda",
                categoria_id=categoria.pk,
                campos=mudados,
                ativa=categoria.ativa,
            )
