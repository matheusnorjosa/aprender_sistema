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
from datetime import date, datetime, timedelta
from typing import Any

from django.db import IntegrityError, transaction
from django.db.models import Count, Exists, OuterRef, Q, QuerySet
from django.db.models.functions import Lower
from django.utils import timezone
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.request import Request
from rest_framework.response import Response

from django_filters import rest_framework as filters
from django_filters.rest_framework import DjangoFilterBackend
from drf_spectacular.utils import OpenApiParameter, extend_schema, inline_serializer

from apps.core.models import AuditLog, CategoriaDemanda, Demanda, EncaminhamentoDemanda, Municipio
from apps.core.rbac import CanAccessDemandasMunicipio, CanManageDemandasMunicipio
from apps.core.rbac.policies import user_has_policy
from apps.core.serializers.organizacao import MunicipioOptionSerializer
from apps.core.serializers.relacionamento import (
    CATEGORIA_REPETIDA,
    CategoriaDemandaSerializer,
    DemandaDetalheSerializer,
    DemandaEscritaSerializer,
    DemandaSerializer,
    EncaminhamentoDemandaSerializer,
    HistoricoMunicipioSerializer,
    linha_do_tempo,
)
from apps.core.services.audit import registrar_auditoria
from apps.core.services.compra_elegibilidade import municipios_liberados
from apps.core.services.demanda_historico import exigir_demanda_gravavel
from apps.core.services.relacionamento_historico import historico_do_municipio
from apps.core.services.visibilidade_ano import janela_visivel, q_visivel_demanda
from apps.core.views.mixins import LockOnWriteMixin

MES_INVALIDO = "Use o formato AAAA-MM."
SEM_CATEGORIA = "Sem categoria"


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
            raise ValidationError({"mes": [MES_INVALIDO]}) from None
        return queryset.filter(data_contato__year=mes.year, data_contato__month=mes.month)

    def filtrar_q(self, queryset: QuerySet[Demanda], name: str, value: str) -> QuerySet[Demanda]:
        # ponytail: `icontains` não ignora acento; se fizer falta, extensão `unaccent` do PostgreSQL.
        condicao = Q(municipio__nome__icontains=value) | Q(descricao__icontains=value)
        if value.isdecimal() and len(value) < 19:  # o número da demanda; além disso estoura o bigint
            condicao |= Q(pk=int(value))
        return queryset.filter(condicao)


def _ler_mes(valor: str | None) -> date:
    """`AAAA-MM` do relatório, como o dia 1 do mês. O ano fica entre 2000 e 2100 para o mês anterior e o seguinte existirem."""
    if not valor:
        raise ValidationError({"mes": ["Informe o mês no formato AAAA-MM."]})
    try:
        inicio = datetime.strptime(valor, "%Y-%m").date()
    except ValueError:
        raise ValidationError({"mes": [MES_INVALIDO]}) from None
    if not 2000 <= inicio.year <= 2100:
        raise ValidationError({"mes": ["Informe um mês entre 2000 e 2100."]})
    return inicio


class RelatorioContagemDoTipoSerializer(serializers.Serializer):
    """Só para o esquema da API. Uma instância por tipo: a mesma em quatro campos deixava só o último."""

    total = serializers.IntegerField()
    total_mes_anterior = serializers.IntegerField()


RELATORIO_SCHEMA = inline_serializer(
    "RelatorioDemandas",
    {
        "mes": serializers.CharField(),
        "mes_anterior": serializers.CharField(),
        "total": serializers.IntegerField(),
        "total_mes_anterior": serializers.IntegerField(),
        "por_tipo": inline_serializer(
            "RelatorioPorTipo", {tipo: RelatorioContagemDoTipoSerializer() for tipo in Demanda.Tipo.values}
        ),
        "por_categoria": inline_serializer(
            "RelatorioPorCategoria",
            {
                "categoria_id": serializers.IntegerField(allow_null=True),
                "nome": serializers.CharField(),
                "total": serializers.IntegerField(),
                "total_mes_anterior": serializers.IntegerField(),
            },
            many=True,
        ),
        "por_colecao": inline_serializer(
            "RelatorioPorColecao",
            {
                "colecao_id": serializers.IntegerField(),
                "nome": serializers.CharField(),
                "total": serializers.IntegerField(),
                "insatisfacoes": serializers.IntegerField(),
            },
            many=True,
        ),
        "por_municipio": inline_serializer(
            "RelatorioPorMunicipio",
            {
                "municipio_id": serializers.IntegerField(),
                "rotulo": serializers.CharField(),
                "total": serializers.IntegerField(),
                "insatisfacoes": serializers.IntegerField(),
            },
            many=True,
        ),
        "por_area": inline_serializer(
            "RelatorioPorArea",
            {"area": serializers.CharField(), "total": serializers.IntegerField()},
            many=True,
        ),
    },
)


class _RelacionamentoViewSet(viewsets.GenericViewSet):
    """Leitura para as ações de `LEITURA`; qualquer outra (inclusive método sem rota) exige escrever."""

    http_method_names = ["get", "post", "patch", "head", "options"]
    LEITURA = frozenset({"list", "retrieve", "resumo", "relatorio"})

    def get_permissions(self) -> list[Any]:
        # Os @action não declaram permission_classes: quem decide é só este método.
        if self.action in self.LEITURA:
            return [CanAccessDemandasMunicipio()]
        return [CanManageDemandasMunicipio()]

    def get_serializer_context(self) -> dict[str, Any]:
        contexto = super().get_serializer_context()
        contexto["pode_escrever"] = user_has_policy(self.request.user, "manage_demandas_municipio")
        return contexto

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
        # PATCH trava a linha (LockOnWriteMixin). Virada de ano: a demanda de histórico (concluída, contato antes do primeiro ano
        # visível) só aparece a quem é do histórico, e o id dela dá o 404 de um id que não existe; a aberta nunca some (D6).
        queryset = super().get_queryset().filter(q_visivel_demanda(self.request.user))
        if self.action == "retrieve":
            queryset = queryset.prefetch_related(linha_do_tempo())
        return queryset

    def get_serializer_class(self) -> Any:
        if self.action in ("create", "partial_update"):
            return DemandaEscritaSerializer
        return DemandaDetalheSerializer if self.action == "retrieve" else DemandaSerializer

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
        exigir_demanda_gravavel(self.request.user, demanda)  # virada de ano: 404 da corrida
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
        exigir_demanda_gravavel(request.user, demanda)  # virada de ano: 404 da corrida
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
            Demanda.objects.filter(q_visivel_demanda(request.user)).aggregate(
                em_aberto=Count("id", filter=aberta),
                prazo_vencido=Count("id", filter=aberta & Q(prazo__lt=hoje)),
                insatisfacoes_em_aberto=Count("id", filter=aberta & Q(tipo=Demanda.Tipo.INSATISFACAO)),
                concluidas_30_dias=Count(
                    "id",
                    filter=Q(situacao=Demanda.Situacao.CONCLUIDA, data_contato__gte=hoje - timedelta(days=30)),
                ),
            )
        )

    @extend_schema(
        parameters=[OpenApiParameter("mes", str, required=True, description="AAAA-MM, pela data do contato.")],
        responses=RELATORIO_SCHEMA,
        summary="Relatório mensal das demandas, com o mês anterior",
    )
    @action(detail=False, methods=["get"])
    def relatorio(self, request: Request) -> Response:
        """Só contagens, sem texto nem pessoa. Agrupa pela data do contato (não há data de conclusão); os filtros
        da lista não valem aqui."""
        inicio = _ler_mes(request.query_params.get("mes"))
        anterior = (inicio - timedelta(days=1)).replace(day=1)
        seguinte = (inicio + timedelta(days=31)).replace(day=1)
        no_mes = Q(data_contato__gte=inicio)
        insatisfacao = Q(tipo=Demanda.Tipo.INSATISFACAO)
        janela = Demanda.objects.filter(
            q_visivel_demanda(request.user), data_contato__gte=anterior, data_contato__lt=seguinte
        ).order_by()
        mes = janela.filter(no_mes)
        contagem = {"total": Count("id", filter=no_mes), "total_mes_anterior": Count("id", filter=~no_mes)}

        por_tipo = {tipo: {"total": 0, "total_mes_anterior": 0} for tipo in Demanda.Tipo.values}
        for linha in janela.values("tipo").annotate(**contagem):
            por_tipo[linha["tipo"]] = {campo: linha[campo] for campo in contagem}
        categorias = sorted(
            janela.values("categoria_id", "categoria__nome").annotate(**contagem),
            key=lambda linha: (-linha["total"], (linha["categoria__nome"] or SEM_CATEGORIA).casefold()),
        )
        colecoes = (
            mes.filter(colecao__isnull=False)
            .values("colecao_id", "colecao__nome")
            .annotate(total=Count("id"), insatisfacoes=Count("id", filter=insatisfacao))
            .order_by("-total", Lower("colecao__nome"), "colecao_id")
        )
        municipios = (
            mes.values("municipio_id", "municipio__nome", "municipio__uf")
            .annotate(total=Count("id"), insatisfacoes=Count("id", filter=insatisfacao))
            .order_by("-total", Lower("municipio__nome"), "municipio__uf", "municipio_id")[:8]
        )
        # Cada área da demanda conta uma vez: a soma pode passar do total.
        contagem_de_areas = mes.aggregate(
            **{area: Count("id", filter=Q(areas__contains=[area])) for area in Demanda.Area.values}
        )
        areas = sorted(((area, n) for area, n in contagem_de_areas.items() if n), key=lambda par: (-par[1], par[0]))

        return Response(
            {
                "mes": inicio.strftime("%Y-%m"),
                "mes_anterior": anterior.strftime("%Y-%m"),
                "total": sum(t["total"] for t in por_tipo.values()),
                "total_mes_anterior": sum(t["total_mes_anterior"] for t in por_tipo.values()),
                "por_tipo": por_tipo,
                "por_categoria": [
                    {
                        "categoria_id": c["categoria_id"],
                        "nome": c["categoria__nome"] or SEM_CATEGORIA,
                        "total": c["total"],
                        "total_mes_anterior": c["total_mes_anterior"],
                    }
                    for c in categorias
                ],
                "por_colecao": [
                    {
                        "colecao_id": c["colecao_id"],
                        "nome": c["colecao__nome"],
                        "total": c["total"],
                        "insatisfacoes": c["insatisfacoes"],
                    }
                    for c in colecoes
                ],
                "por_municipio": [
                    {
                        "municipio_id": m["municipio_id"],
                        "rotulo": f"{m['municipio__nome']} · {m['municipio__uf']}",
                        "total": m["total"],
                        "insatisfacoes": m["insatisfacoes"],
                    }
                    for m in municipios
                ],
                "por_area": [{"area": area, "total": total} for area, total in areas],
            }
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

    def get_queryset(self) -> QuerySet[CategoriaDemanda]:
        """Virada de ano: o total de demandas da categoria conta só as que a pessoa vê (o número sai do mesmo recorte da lista).
        Quem vê tudo, e o interruptor desligado, recebem a contagem de sempre."""
        if janela_visivel(self.request.user) is None:
            return super().get_queryset()
        visiveis = Demanda.objects.filter(q_visivel_demanda(self.request.user)).values("pk")
        return CategoriaDemanda.objects.annotate(
            total_demandas=Count("demandas", filter=Q(demandas__in=visiveis))
        ).order_by(Lower("nome"))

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


class MunicipioHistoricoViewSet(mixins.RetrieveModelMixin, _RelacionamentoViewSet):
    """Tudo do município num lugar: demandas, compras, formações e eventos (só leitura).

    18/12/2026, decisão de Matheus: quem lê as demandas lê também as compras, as formações e os eventos do
    município. Vale o município inativo.
    """

    queryset = Municipio.objects.all()
    pagination_class = None

    @extend_schema(responses=MunicipioOptionSerializer(many=True), summary="Os municípios da busca")
    def list(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        """Só quem tem compra válida, ou alguma demanda (Matheus, 21/12/2026); o inativo também entra."""
        com_compra = municipios_liberados(Municipio.objects.all(), None)
        municipios = Municipio.objects.filter(
            Q(pk__in=com_compra.values("pk"))
            | Q(Exists(Demanda.objects.filter(q_visivel_demanda(request.user), municipio_id=OuterRef("pk"))))
        ).order_by("nome", "uf")
        return Response(MunicipioOptionSerializer(municipios, many=True).data)

    @extend_schema(responses=HistoricoMunicipioSerializer, summary="O histórico do município")
    def retrieve(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        historico = historico_do_municipio(self.get_object(), request.user)
        return Response(HistoricoMunicipioSerializer(historico, context=self.get_serializer_context()).data)
