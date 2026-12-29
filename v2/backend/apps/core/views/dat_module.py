"""
AS v2 — DAT Module ViewSets

ViewSets para DATArea, DATCoordenador, DATAcao, DATCompra, DATCadastro.

Endpoints:
    - /api/dat/areas/ (ReadOnly)
    - /api/dat/coordenadores/ (CRUD + alocacoes)
    - /api/dat/acoes/ (CRUD + stats)
    - /api/dat/compras/ (CRUD + stats)
    - /api/dat/cadastros/ (CRUD + stats + etapa)

Type-checked with Pyright (strict mode).
"""

# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportMissingParameterType=false, reportAttributeAccessIssue=false, reportReturnType=false, reportArgumentType=false, reportUntypedBaseClass=false, reportMissingTypeArgument=false, reportOptionalMemberAccess=false, reportCallIssue=false, reportUntypedFunctionDecorator=false, reportMissingTypeStubs=false

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from django.db import transaction
from django.db.models import BooleanField, Count, Exists, ExpressionWrapper, F, Max, OuterRef, Q, QuerySet, Sum, Value
from django.db.models.functions import Coalesce, Greatest, NullIf
from django.utils.dateparse import parse_date
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.filters import OrderingFilter, SearchFilter
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from django_filters import rest_framework as filters
from django_filters.rest_framework import DjangoFilterBackend

from apps.core.models import (
    AuditLog,
    DATAcao,
    DATArea,
    DATCadastro,
    DATCompra,
    DATCoordenador,
    MunicipioReferencia,
    Projeto,
    Solicitacao,
)
from apps.core.permissions import HasPerm
from apps.core.rbac.policies import CanViewComprasDashboard, CanViewComprasPendencias, CanViewComprasStats
from apps.core.serializers import (
    DATAcaoListSerializer,
    DATAcaoSerializer,
    DATAreaOptionSerializer,
    DATAreaSerializer,
    DATCadastroListSerializer,
    DATCadastroSerializer,
    DATCompraListSerializer,
    DATCompraSerializer,
    DATCoordenadorListSerializer,
    DATCoordenadorOptionSerializer,
    DATCoordenadorSerializer,
)
from apps.core.services.availability_service import cancelado_confirmado_q
from apps.core.services.compra_elegibilidade import COMBOS
from apps.core.services.dat_codigos import garantir_registro, recompute_registros, tipo_de_compra_sugerido
from apps.core.services.dat_historico import acoes_do_coordenador, exigir_ano_gravavel, exigir_linha_gravavel
from apps.core.services.solicitacao_projetos import q_tem_projeto
from apps.core.services.visibilidade_ano import interruptor_ligado, q_visivel_ano, q_visivel_solicitacao
from apps.core.views.mixins import LockOnWriteMixin

if TYPE_CHECKING:
    from rest_framework.request import Request

# ============================================================
# DATArea ViewSet
# ============================================================


class DATAreaViewSet(viewsets.ReadOnlyModelViewSet):
    """
    ViewSet ReadOnly para DATArea (tabela de referência).

    Endpoints:
        - GET /api/dat/areas/ - Listar áreas
        - GET /api/dat/areas/{id}/ - Detalhe

    Permissões: Qualquer usuário autenticado
    """

    queryset = DATArea.objects.filter(ativo=True).order_by("ordem", "nome")
    permission_classes = [IsAuthenticated]

    def get_serializer_class(self):
        """Return appropriate serializer."""
        if self.request.query_params.get("minimal") == "true":
            return DATAreaOptionSerializer
        return DATAreaSerializer


# ============================================================
# DATCoordenador ViewSet
# ============================================================


class DATCoordenadorFilter(filters.FilterSet):
    """FilterSet para DATCoordenador."""

    area = filters.CharFilter(lookup_expr="icontains")

    class Meta:
        model = DATCoordenador
        fields = ["area", "ativo"]


class DATCoordenadorViewSet(viewsets.ModelViewSet):
    """
    ViewSet para CRUD de Coordenadores DAT.

    Endpoints:
        - GET /api/dat/coordenadores/ - Listar
        - POST /api/dat/coordenadores/ - Criar
        - GET /api/dat/coordenadores/{id}/ - Detalhe
        - PATCH /api/dat/coordenadores/{id}/ - Atualizar
        - DELETE /api/dat/coordenadores/{id}/ - Excluir (Superintendência only)
        - GET /api/dat/coordenadores/{id}/alocacoes/ - Ver alocações

    Permissões:
        - list, retrieve: DAT ou Superintendência
        - create, update: DAT ou Superintendência
        - destroy: apenas Superintendência
    """

    queryset = DATCoordenador.objects.select_related("created_by", "updated_by").order_by("nome")

    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_class = DATCoordenadorFilter
    search_fields = ["nome", "email", "area", "cargo"]
    ordering_fields = ["nome", "area", "created_at"]
    ordering = ["nome"]

    def get_serializer_class(self):
        """Return appropriate serializer based on action."""
        if self.action == "list":
            if self.request.query_params.get("minimal") == "true":
                return DATCoordenadorOptionSerializer
            return DATCoordenadorListSerializer
        return DATCoordenadorSerializer

    def get_permissions(self):
        """Permissões baseadas na ação.

        Issue #1220 (Epic 1): setor Controle também edita coordenadores
        via `run_daily_operations` — não apenas DAT. Composition OR cobre
        ambos os papéis.
        """
        if self.action == "destroy":
            return [HasPerm("execute_restricted_operations")()]
        return [(HasPerm("manage_admin_registries") | HasPerm("run_daily_operations"))()]

    def perform_create(self, serializer: Any) -> None:
        """Set created_by on create."""
        serializer.save(created_by=self.request.user)

    def perform_update(self, serializer: Any) -> None:
        """Set updated_by on update."""
        serializer.save(updated_by=self.request.user)

    @action(
        detail=True,
        methods=["get"],
        permission_classes=[HasPerm("manage_admin_registries") | HasPerm("run_daily_operations")],
    )
    def alocacoes(self, request: Request, pk: int | None = None) -> Response:
        """
        Lista alocações (ações) do coordenador.

        GET /api/dat/coordenadores/{id}/alocacoes/

        Returns: {acoes: [...], total_acoes: N}
        """
        coordenador = self.get_object()
        # Virada de ano (PR 5a): o manager reverso não passa pela guarda estrutural; só as ações que quem lê vê.
        visiveis = acoes_do_coordenador(coordenador, request.user).filter(ativo=True)

        acoes = DATAcaoListSerializer(
            visiveis.select_related("municipio", "projeto", "created_by")[:10], many=True
        ).data

        return Response(
            {
                "acoes": acoes,
                "total_acoes": visiveis.count(),
            }
        )


# ============================================================
# DATAcao ViewSet
# ============================================================


class DATAcaoFilter(filters.FilterSet):
    """FilterSet para DATAcao."""

    uf = filters.CharFilter(field_name="municipio__uf", lookup_expr="iexact")

    class Meta:
        model = DATAcao
        fields = [
            "municipio",
            "projeto",
            "coordenador",
            "status_carta",
            "status_contato",
            "status_reuniao",
            "status_entrega",
            "ativo",
            "uf",
        ]


class DATAcaoViewSet(viewsets.ModelViewSet):
    """
    ViewSet para CRUD de Ações DAT.

    Endpoints:
        - GET /api/dat/acoes/ - Listar
        - POST /api/dat/acoes/ - Criar
        - GET /api/dat/acoes/{id}/ - Detalhe
        - PATCH /api/dat/acoes/{id}/ - Atualizar
        - DELETE /api/dat/acoes/{id}/ - Excluir (Superintendência only)
        - GET /api/dat/acoes/stats/ - Estatísticas

    Permissões:
        - list, retrieve, stats: DAT ou Superintendência
        - create, update: DAT ou Superintendência
        - destroy: apenas Superintendência
    """

    queryset = DATAcao.objects.select_related(
        "municipio", "projeto", "projeto__projeto_geral", "coordenador", "created_by"
    ).order_by("-prioridade", "municipio__nome")

    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_class = DATAcaoFilter
    search_fields = ["municipio__nome", "projeto__nome", "coordenador__nome"]
    ordering_fields = ["municipio__nome", "projeto__nome", "prioridade", "created_at"]
    ordering = ["-prioridade", "municipio__nome"]

    def get_serializer_class(self):
        """Return appropriate serializer based on action."""
        if self.action == "list":
            return DATAcaoListSerializer
        return DATAcaoSerializer

    def get_permissions(self):
        """Permissões baseadas na ação.

        Issue #1220 (Epic 1): setor Controle também edita ações DAT via
        `run_daily_operations` — não apenas DAT. Composition OR cobre ambos.
        """
        if self.action == "destroy":
            return [HasPerm("execute_restricted_operations")()]
        return [(HasPerm("manage_admin_registries") | HasPerm("run_daily_operations"))()]

    def get_queryset(self):
        """Virada de ano (PR 5a): quem não é do histórico vê só a ação do corrente (o id de histórico dá o 404 de um id
        que não existe), também nas ações de escrita."""
        return super().get_queryset().filter(q_visivel_ano(self.request.user, "ano"))

    def perform_create(self, serializer: Any) -> None:
        """Set created_by on create."""
        serializer.save(created_by=self.request.user)

    def perform_update(self, serializer: Any) -> None:
        """Set updated_by on update."""
        exigir_linha_gravavel(self.request.user, serializer.instance.ano)  # virada de ano: 404 da corrida
        serializer.save(updated_by=self.request.user)

    def perform_destroy(self, instance: Any) -> None:
        exigir_linha_gravavel(self.request.user, instance.ano)  # virada de ano: 404 da corrida
        super().perform_destroy(instance)

    @action(
        detail=False,
        methods=["get"],
        # NOTA: com get_permissions() override, o DRF NAO consulta este permission_classes
        # (feedback_drf_get_permissions_override). O efetivo e o modelo "DAT | Controle" do
        # #1220 devolvido por get_permissions; declarado igual aqui para nao enganar o leitor.
        permission_classes=[HasPerm("manage_admin_registries") | HasPerm("run_daily_operations")],
    )
    def stats(self, request: Request) -> Response:
        """
        Estatísticas agregadas das ações.

        GET /api/dat/acoes/stats/

        Returns: {
            total, por_etapa, por_projeto, por_coordenador
        }
        """
        qs = self.filter_queryset(self.get_queryset())

        total = qs.count()

        # `.order_by()` clears the listing ordering before aggregation.
        # The base queryset is ordered by ("-prioridade", "municipio__nome").
        # Django would add those columns to GROUP BY when combined with
        # values/values_list + annotate, producing fragmented counts
        # (e.g. status_carta grouped by (status, prioridade, municipio) so
        # `sum(por_etapa.carta.values()) << total`).
        stats_qs = qs.order_by()

        # Por status de cada etapa
        por_etapa = {
            "carta": dict(stats_qs.values_list("status_carta").annotate(c=Count("id"))),
            "contato": dict(stats_qs.values_list("status_contato").annotate(c=Count("id"))),
            "reuniao": dict(stats_qs.values_list("status_reuniao").annotate(c=Count("id"))),
            "entrega": dict(stats_qs.values_list("status_entrega").annotate(c=Count("id"))),
        }

        # Por projeto (top 10)
        por_projeto = list(stats_qs.values("projeto__nome").annotate(count=Count("id")).order_by("-count")[:10])

        # Por coordenador (top 10)
        por_coordenador = list(
            stats_qs.filter(coordenador__isnull=False)
            .values("coordenador__nome")
            .annotate(count=Count("id"))
            .order_by("-count")[:10]
        )

        return Response(
            {
                "total": total,
                "por_etapa": por_etapa,
                "por_projeto": por_projeto,
                "por_coordenador": por_coordenador,
            }
        )


# ============================================================
# DATCompra ViewSet
# ============================================================


class DATCompraFilter(filters.FilterSet):
    """FilterSet para DATCompra."""

    uf = filters.CharFilter(field_name="municipio__uf", lookup_expr="iexact")
    ano_min = filters.NumberFilter(field_name="ano_uso", lookup_expr="gte")
    ano_max = filters.NumberFilter(field_name="ano_uso", lookup_expr="lte")
    municipio_id = filters.NumberFilter(field_name="municipio_id")
    projeto_id = filters.NumberFilter(field_name="projeto_id")
    produto_id = filters.NumberFilter(field_name="produto_id")

    class Meta:
        model = DATCompra
        fields = [
            "municipio",
            "projeto",
            "produto",
            "ano_uso",
            "status_uso",
            "tipo_compra",
            "ativo",
            "uf",
        ]


def _grava_trilha(usuario: Any, acao: Any, compra: Any, registro_criado_id: int | None = None) -> None:
    """AuditLog da compra criada/apagada pela tela, só com ids e números (LGPD: sem nome, CPF ou e-mail).

    Leva o `ano_uso` (virada de ano, ajustes B): sem ele a linha de uma compra APAGADA não tem de onde tirar o ano e some para todos.
    """
    details: dict[str, Any] = {
        "dat_compra_id": compra.id,
        "origem": "tela_compras",
        "ano_uso": compra.ano_uso,
        "municipio_id": compra.municipio_id,
        "projeto_id": compra.projeto_id,
        "quantidade": compra.quantidade,
        "tipo": compra.tipo,
        "conta_para_codigos": compra.conta_para_codigos,
    }
    if registro_criado_id is not None:
        details["registro_criado_id"] = registro_criado_id
    AuditLog.objects.create(usuario=usuario, action=acao, model_name="DATCompra", details=details)


class DATCompraViewSet(LockOnWriteMixin, viewsets.ModelViewSet):
    """
    ViewSet para CRUD de Compras DAT.

    Endpoints:
        - GET /api/dat/compras/ - Listar
        - POST /api/dat/compras/ - Criar
        - GET /api/dat/compras/{id}/ - Detalhe
        - PATCH /api/dat/compras/{id}/ - Atualizar
        - DELETE /api/dat/compras/{id}/ - Excluir (Superintendência only)
        - GET /api/dat/compras/stats/ - Estatísticas

    Permissões:
        - list, retrieve, stats: DAT ou Superintendência
        - create, update: DAT ou Superintendência
        - destroy: apenas Superintendência
    """

    queryset = DATCompra.objects.select_related(
        "municipio", "projeto", "projeto__projeto_geral", "produto", "created_by"
    ).order_by("-ano_uso", "municipio__nome")

    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_class = DATCompraFilter
    search_fields = [
        "municipio__nome",
        "projeto__nome",
        "produto__nome",
        "descricao_produto",
    ]
    ordering_fields = ["municipio__nome", "ano_uso", "valor_unitario", "created_at"]
    ordering = ["-ano_uso", "municipio__nome"]

    def get_queryset(self):
        """Virada de ano (PR 5a): a compra conta pelo `ano_uso` (o ano em que a coleção será usada, não a data da compra).
        Quem não é do histórico vê só a do corrente; `ano_uso` nulo é sempre visível. Vale para a lista, o detalhe, as
        estatísticas, o dashboard, as pendências e as ações de escrita (o id de histórico dá o 404 de um id que não existe).
        """
        return super().get_queryset().filter(q_visivel_ano(self.request.user, "ano_uso"))

    def get_serializer_class(self):
        """Return appropriate serializer based on action."""
        if self.action == "list":
            return DATCompraListSerializer
        return DATCompraSerializer

    def get_permissions(self):
        """Permissões baseadas na ação.

        Issue #1233 (Epic 4.2.b1): cada action mapeada para Policy
        nomeada. Capabilities idênticas à composição OR anterior
        (paridade exata) — encapsulamento arquitetural na Policy.
        """
        if self.action == "destroy":
            return [HasPerm("execute_restricted_operations")()]
        if self.action == "dashboard":
            return [CanViewComprasDashboard()]
        if self.action == "pendencias":
            return [CanViewComprasPendencias()]
        return [CanViewComprasStats()]

    def perform_create(self, serializer: Any) -> None:
        """Set created_by, cria o registro de chaves que falta e recalcula nr_codigos do par.

        Mutação + registro + recompute + trilha no mesmo `atomic()`: se o recompute do valor derivado
        (`DATRegistro.nr_codigos`) falhar, a Compra não fica persistida sem o recompute
        (ATOMIC_REQUESTS=False → a request não é atômica por si).
        """
        with transaction.atomic():
            serializer.save(created_by=self.request.user)
            c = serializer.instance
            registro = garantir_registro(c, self.request.user)
            recompute_registros(c.municipio_id, c.projeto_id)
            _grava_trilha(
                self.request.user,
                AuditLog.Action.CREATE,
                c,
                registro_criado_id=registro.id if registro else None,
            )

    def perform_update(self, serializer: Any) -> None:
        """Set updated_by e recalcula nr_codigos (par novo e, se mudou, o antigo).

        DEF-02: o lado do kit (`tipo`) e a marca `conta_para_codigos` mudam o nr_codigos; cada troca fica no
        AuditLog (de/para).
        A compra que passa para um par sem registro cria o registro dele (marcado).
        """
        exigir_linha_gravavel(self.request.user, serializer.instance.ano_uso)  # virada de ano: 404 da corrida
        with transaction.atomic():
            old_pair = (serializer.instance.municipio_id, serializer.instance.projeto_id)
            campos = ("tipo", "conta_para_codigos")
            antes = {campo: getattr(serializer.instance, campo) for campo in campos}
            serializer.save(updated_by=self.request.user)
            c = serializer.instance
            for campo, de in antes.items():
                if getattr(c, campo) != de:
                    AuditLog.objects.create(
                        usuario=self.request.user,
                        action=AuditLog.Action.UPDATE,
                        model_name="DATCompra",
                        details={
                            "dat_compra_id": c.id,
                            "origem": "tela_compras",
                            "ano_uso": c.ano_uso,
                            "campo": campo,
                            "de": de,
                            "para": getattr(c, campo),
                        },
                    )
            registro = garantir_registro(c, self.request.user)
            if registro is not None:
                AuditLog.objects.create(
                    usuario=self.request.user,
                    action=AuditLog.Action.CREATE,
                    model_name="DATRegistro",
                    details={
                        "registro_id": registro.id,
                        "dat_compra_id": c.id,
                        "municipio_id": registro.municipio_id,
                        "projeto_id": registro.projeto_id,
                        "ano": registro.ano,
                        "origem": "tela_compras",
                    },
                )
            recompute_registros(c.municipio_id, c.projeto_id)
            if (c.municipio_id, c.projeto_id) != old_pair:
                recompute_registros(*old_pair)

    def perform_destroy(self, instance: Any) -> None:
        """Deleta e recalcula nr_codigos do par afetado. O registro de chaves fica: nunca é apagado."""
        exigir_linha_gravavel(self.request.user, instance.ano_uso)  # virada de ano: 404 da corrida
        with transaction.atomic():
            # A trilha vai antes do `delete()` (que zera o pk) e, se a exclusão falhar, o `atomic()` a desfaz.
            _grava_trilha(self.request.user, AuditLog.Action.DELETE, instance)
            municipio_id, projeto_id = instance.municipio_id, instance.projeto_id
            instance.delete()
            recompute_registros(municipio_id, projeto_id)

    @action(
        detail=False,
        methods=["get"],
        url_path="sugestao-tipo",
        # NOTA: get_permissions() do ViewSet decide (CanViewComprasStats); declarado igual aqui.
        permission_classes=[CanViewComprasStats],
    )
    def sugestao_tipo(self, request: Request) -> Response:
        """
        Tipo de compra sugerido para a compra que a pessoa está lançando.

        GET /api/dat/compras-materiais/sugestao-tipo/?municipio=&projeto=&ano_uso=&data_compra=YYYY-MM-DD

        Returns: {"tipo_compra": "primeira" | "adicional_1" | "adicional_2" | "adicional_3"}
        A regra e o porquê da data estritamente anterior estão em `dat_codigos.tipo_de_compra_sugerido`.
        """
        params = request.query_params
        erros: dict[str, str] = {}
        ids: dict[str, int] = {}
        for campo in ("municipio", "projeto", "ano_uso"):
            try:
                ids[campo] = int(params.get(campo, ""))
            except ValueError:
                erros[campo] = "Informe um número."
        try:
            data = parse_date(params.get("data_compra", ""))
        except ValueError:  # formato certo, dia impossível (2026-02-30)
            data = None
        if data is None:
            erros["data_compra"] = "Informe a data no formato AAAA-MM-DD."
        projeto = Projeto.objects.filter(pk=ids["projeto"]).first() if "projeto" in ids else None
        if "projeto" in ids and projeto is None:
            erros["projeto"] = "Projeto não encontrado."
        if erros:
            raise ValidationError(erros)
        # Virada de ano: contar as compras de um ano de histórico diria quantas existem (`adicional_N`); quem não o vê leva a
        # mesma recusa de criar a compra nele.
        exigir_ano_gravavel(request.user, ids["ano_uso"], campo="ano_uso")
        return Response({"tipo_compra": tipo_de_compra_sugerido(ids["municipio"], projeto, ids["ano_uso"], data)})

    @action(
        detail=False,
        methods=["get"],
        # NOTA: get_permissions() do ViewSet decide; este permission_classes é
        # informativo. Ambos apontam para CanViewComprasStats (paridade).
        permission_classes=[CanViewComprasStats],
    )
    def stats(self, request: Request) -> Response:
        """
        Estatísticas agregadas das compras.

        GET /api/dat/compras/stats/

        Returns: {
            total, valor_total, por_status, por_ano, por_projeto
        }
        """
        qs = self.filter_queryset(self.get_queryset())

        total = qs.count()
        valor_total = qs.aggregate(total=Sum(F("valor_unitario") * F("quantidade")))["total"] or 0

        # Same fix as DATAcao stats (PR #1361): clear listing ordering before
        # aggregation. Base queryset orders by ("-ano_uso", "municipio__nome"),
        # which Django would otherwise inject into the GROUP BY clause and
        # fragment the per-status/per-ano/per-projeto counts.
        stats_qs = qs.order_by()

        # Por status de uso
        por_status = dict(stats_qs.values_list("status_uso").annotate(c=Count("id")))

        # Por ano (últimos 5)
        por_ano = list(stats_qs.values("ano_uso").annotate(count=Count("id")).order_by("-ano_uso")[:5])

        # Por projeto (top 10)
        por_projeto = list(stats_qs.values("projeto__nome").annotate(count=Count("id")).order_by("-count")[:10])

        return Response(
            {
                "total": total,
                "valor_total": valor_total,
                "por_status": por_status,
                "por_ano": por_ano,
                "por_projeto": por_projeto,
            }
        )

    @action(
        detail=False,
        methods=["get"],
        # NOTA: get_permissions() do ViewSet decide; este permission_classes é
        # informativo. Ambos apontam para CanViewComprasDashboard (paridade).
        permission_classes=[CanViewComprasDashboard],
    )
    def dashboard(self, request: Request) -> Response:
        """
        Dashboard de compras com métricas agregadas.

        GET /api/dat/compras-materiais/dashboard/

        Returns:
            {
                "kpis": {...},
                "por_colecao": [...],
                "top_produtos": [...],
                "top_municipios": [...],
                "top_frequencia": [...],
                "por_ano": [...],
                "por_tipo_compra": [...]
            }
        """
        qs = self.filter_queryset(self.get_queryset())

        total_itens = qs.aggregate(total=Sum("quantidade"))["total"] or 0
        total_entregue = qs.aggregate(total=Sum("quantidade_utilizada"))["total"] or 0
        # M15-02 (#1632): clamp por linha via Greatest para a agregação concordar com a
        # property DATCompra.disponivel (= max(0, quantidade - utilizada)). Sem o clamp,
        # uma linha com sobreuso (utilizada > quantidade) puxava o KPI para negativo.
        total_disponivel = (
            qs.aggregate(total=Sum(Greatest(F("quantidade") - Coalesce(F("quantidade_utilizada"), 0), Value(0))))[
                "total"
            ]
            or 0
        )

        municipios_atendidos = qs.values("municipio_id").distinct().count()
        total_municipios_referencia = MunicipioReferencia.objects.filter(ativo=True).count()
        cobertura_percentual = (
            round((municipios_atendidos / total_municipios_referencia) * 100, 1)
            if total_municipios_referencia > 0
            else 0
        )
        produtos_diferentes = qs.values("produto_id").distinct().count()
        # Coleção = família (ProjetoGeral) do projeto da compra (P1, decisão do dono 05/10/2026).
        colecoes_diferentes = (
            qs.exclude(projeto__projeto_geral__isnull=True).values("projeto__projeto_geral_id").distinct().count()
        )
        valor_total = qs.aggregate(total=Sum(F("valor_unitario") * F("quantidade")))["total"] or 0

        colecao_raw = (
            qs.annotate(colecao_nome=Coalesce("projeto__projeto_geral__nome", Value("Sem coleção")))
            .values("colecao_nome")
            .annotate(quantidade=Sum("quantidade"))
            .order_by("-quantidade")
        )
        por_colecao = []
        for item in colecao_raw[:10]:
            quantidade = item["quantidade"] or 0
            por_colecao.append(
                {
                    "colecao": item["colecao_nome"],
                    "quantidade": quantidade,
                    "percentual": round((quantidade / total_itens * 100) if total_itens > 0 else 0, 1),
                }
            )

        produtos_raw = (
            qs.annotate(produto_nome=Coalesce("produto__nome", "descricao_produto", Value("Sem produto")))
            .values("produto_nome")
            .annotate(quantidade=Sum("quantidade"))
            .order_by("-quantidade")
        )
        top_produtos = []
        for item in produtos_raw[:10]:
            quantidade = item["quantidade"] or 0
            top_produtos.append(
                {
                    "produto": item["produto_nome"],
                    "quantidade": quantidade,
                    "percentual": round((quantidade / total_itens * 100) if total_itens > 0 else 0, 1),
                }
            )

        municipios_raw = (
            qs.values("municipio__nome", "municipio__uf")
            .annotate(quantidade=Sum("quantidade"), compras=Count("id"), entregues=Sum("quantidade_utilizada"))
            .order_by("-quantidade", "-compras")
        )
        top_municipios = [
            {
                "municipio": item["municipio__nome"],
                "uf": item["municipio__uf"],
                "quantidade": item["quantidade"] or 0,
                "compras": item["compras"],
                "entregues": item["entregues"] or 0,
            }
            for item in municipios_raw[:10]
        ]

        frequencia_raw = (
            qs.values("municipio__nome", "municipio__uf")
            .annotate(compras=Count("id"), quantidade=Sum("quantidade"))
            .order_by("-compras", "-quantidade")
        )
        top_frequencia = [
            {
                "municipio": item["municipio__nome"],
                "uf": item["municipio__uf"],
                "compras": item["compras"],
                "quantidade": item["quantidade"] or 0,
            }
            for item in frequencia_raw[:10]
        ]

        por_ano = list(qs.values("ano_uso").annotate(quantidade=Sum("quantidade")).order_by("-ano_uso")[:6])

        tipo_labels = {
            "primeira": "Primeira compra",
            "adicional_1": "Compra adicional 1",
            "adicional_2": "Compra adicional 2",
            "adicional_3": "Compra adicional 3",
            None: "Não informado",
        }
        # O campo aceita nulo e texto vazio; os dois são "Não informado" e somam numa linha só.
        tipo_raw = (
            qs.values(tipo_informado=NullIf("tipo_compra", Value("")))
            .annotate(quantidade=Sum("quantidade"))
            .order_by("-quantidade")
        )
        por_tipo_compra = [
            {
                "tipo_compra": tipo_labels.get(item["tipo_informado"], item["tipo_informado"]),
                "quantidade": item["quantidade"] or 0,
            }
            for item in tipo_raw
        ]

        return Response(
            {
                "kpis": {
                    "municipios_atendidos": municipios_atendidos,
                    "total_municipios_referencia": total_municipios_referencia,
                    "cobertura_percentual": cobertura_percentual,
                    "total_itens": total_itens,
                    "total_entregue": total_entregue,
                    "total_disponivel": total_disponivel,
                    "produtos_diferentes": produtos_diferentes,
                    "colecoes_diferentes": colecoes_diferentes,
                    "valor_total": valor_total,
                },
                "por_colecao": por_colecao,
                "top_produtos": top_produtos,
                "top_municipios": top_municipios,
                "top_frequencia": top_frequencia,
                "por_ano": por_ano,
                "por_tipo_compra": por_tipo_compra,
            }
        )

    @action(
        detail=False,
        methods=["get"],
        # NOTA: get_permissions() do ViewSet decide; este permission_classes é
        # informativo. Ambos apontam para CanViewComprasPendencias (paridade).
        permission_classes=[CanViewComprasPendencias],
    )
    def pendencias(self, request: Request) -> Response:
        """
        Pares (município, projeto) da lista atual de compras sem evento que a compra libere.

        Parte da `DATCompra` ativa com quantidade > 0, a mesma lista da regra da compra
        (`services/compra_elegibilidade.py`). O par tem evento quando há solicitação
        pendente ou aprovada no município cujo projeto a compra libera: o mesmo projeto, a
        mesma coleção, o projeto de nome geral da mesma gerência ou a coleção que o combo
        da compra libera.

        GET /api/dat/compras-materiais/pendencias/

        Issue #1222 (Epic 1): pendências é operacional (gestão de compras),
        não dashboard executivo. Acessível por DAT/Controle/Super; dashboard
        agregado mantém `view_compras_dashboard` (Diretoria).

        Query params opcionais: os mesmos filtros do `dashboard` (`DATCompraFilter`:
        uf, projeto_id, produto_id, ano_uso, tipo_compra...).
        """
        compras_qs = self.filter_queryset(self.get_queryset()).filter(ativo=True, quantidade__gt=0)
        ligado = interruptor_ligado()

        # As COMPRAS saem de `get_queryset` (só as que a pessoa vê). O EVENTO que atende a compra do corrente é o que uma PESSOA COMUM vê
        # (`q_visivel_solicitacao(None)`, para todos: também para o superusuário e o DAT, que o veem): o evento de histórico não atende a
        # compra do corrente (decisão de Matheus de 28/12/2026; spec da virada, "Pendência de compra"). Só a compra de histórico, que só
        # eles veem, é atendida por evento de qualquer ano (mais abaixo).
        # O cancelado na agenda (CON-08 B) não vai acontecer: não atende a compra (decisão do dono, 24/11/2026).
        eventos_do_corrente = Solicitacao.objects.filter(
            q_visivel_solicitacao(None),
            municipio_id=OuterRef("municipio_id"),
            status__in=["pendente", "aprovado"],
        ).exclude(cancelado_confirmado_q())

        def atendida_por(eventos: QuerySet[Solicitacao]) -> Q | Exists:
            # O evento de dois projetos atende pelos dois (#2036): cada termo olha as duas vagas.
            atendida = (
                Exists(eventos.filter(q_tem_projeto(pk=OuterRef("projeto_id"))))
                | Exists(eventos.filter(q_tem_projeto(projeto_geral_id=OuterRef("projeto__projeto_geral_id"))))
                | Exists(
                    eventos.filter(q_tem_projeto(eh_nome_geral=True, gerencia_id=OuterRef("projeto__gerencia_id")))
                )
            )
            # `isnull=False` faz o termo dar FALSE, não NULL, quando a compra não tem coleção (LEFT JOIN
            # nulo): com NULL o par sairia das duas contas (com evento e pendente).
            for combo, colecoes in COMBOS.items():
                atendida |= Q(projeto__projeto_geral__isnull=False, projeto__projeto_geral__nome=combo) & Exists(
                    eventos.filter(q_tem_projeto(projeto_geral__nome__in=colecoes))
                )
            return atendida

        if ligado:
            # Virada de ano LIGADA. A conta é por par (município, projeto), e o par junta compras de anos diferentes: nenhum termo que
            # dependa do `ano_uso` de UMA compra pode entrar no `GROUP BY` (partiria o par em um por ano). Por isso o ano entra como
            # contagem (`compras_do_corrente`) e a decisão é tomada em Python, depois. Desligada, o `annotate` abaixo é o de sempre.
            eventos_de_qualquer_ano = Solicitacao.objects.filter(
                municipio_id=OuterRef("municipio_id"),
                status__in=["pendente", "aprovado"],
            ).exclude(cancelado_confirmado_q())
            # A compra SEM ano de uso (sempre visível: o DAT classifica) não conta como do corrente: seria "pendente" no dia do corte só
            # porque o evento antigo que a atendia deixou de contar (achado A3 do #2507, prevenção). Ela é atendida por evento de qualquer ano.
            do_corrente = Count("id", filter=Q(ano_uso__isnull=False) & q_visivel_ano(None, "ano_uso"))
            anotacoes: dict[str, Any] = {
                "evento_do_corrente": ExpressionWrapper(atendida_por(eventos_do_corrente), output_field=BooleanField()),
                "evento_de_qualquer_ano": ExpressionWrapper(
                    atendida_por(eventos_de_qualquer_ano), output_field=BooleanField()
                ),
                "compras_do_corrente": do_corrente,
            }
        else:
            anotacoes = {
                "possui_evento": ExpressionWrapper(atendida_por(eventos_do_corrente), output_field=BooleanField())
            }

        base_pairs = (
            compras_qs.values(
                "municipio_id",
                "municipio__nome",
                "municipio__uf",
                "projeto_id",
                "projeto__nome",
            )
            .annotate(
                total_itens=Sum("quantidade"),
                total_compras=Count("id"),
                ultima_compra=Max("data_compra"),
                **anotacoes,
            )
            .order_by("municipio__nome", "projeto__nome")
        )

        # DEF-22: uma leitura só dos pares; os totais saem dela (antes eram 4 consultas pesadas iguais).
        pares = list(base_pairs)
        if ligado:
            # O par com compra do corrente só é atendido por evento do corrente; o par só com compra de histórico (que só o DAT e o
            # superusuário veem, com a chave de reserva ligada), por evento de qualquer ano. O evento do corrente é também de qualquer ano.
            for par in pares:
                par["possui_evento"] = par["evento_do_corrente"] or (
                    par["compras_do_corrente"] == 0 and par["evento_de_qualquer_ano"]
                )
        total_com_compra = len(pares)
        total_com_evento = sum(1 for p in pares if p["possui_evento"])
        pendentes_pairs = [p for p in pares if not p["possui_evento"]]
        total_pendentes = len(pendentes_pairs)
        percentual_pendentes = round((total_pendentes / total_com_compra) * 100, 1) if total_com_compra > 0 else 0

        pendentes = [
            {
                "municipio_id": item["municipio_id"],
                "municipio": item["municipio__nome"],
                "uf": item["municipio__uf"],
                "projeto_id": item["projeto_id"],
                "projeto": item["projeto__nome"],
                "total_itens": item["total_itens"] or 0,
                "total_compras": item["total_compras"],
                "ultima_compra": item["ultima_compra"],
            }
            for item in pendentes_pairs
        ]

        return Response(
            {
                "total_com_compra": total_com_compra,
                "total_com_evento": total_com_evento,
                "total_pendentes": total_pendentes,
                "percentual_pendentes": percentual_pendentes,
                "pendentes": pendentes,
            }
        )


# ============================================================
# DATCadastro ViewSet
# ============================================================


_ETAPAS_DA_PLATAFORMA = {
    "FORMAR": ("status_criacao_curso", "status_chaves", "status_instrucoes", "status_envio"),
    "AVALIAR": ("status_recebidos", "status_validados", "status_importados"),
}


def _data_iso(valor: object) -> bool:
    """`valor` é uma data AAAA-MM-DD que existe."""
    try:
        return isinstance(valor, str) and parse_date(valor) is not None
    except ValueError:  # formato certo, data impossível (2025-02-30)
        return False


def _todas_as_etapas(valor: str) -> Q:
    """Cadastro com todas as etapas da sua plataforma em `valor`."""
    formar = Q(plataforma="FORMAR", **dict.fromkeys(_ETAPAS_DA_PLATAFORMA["FORMAR"], valor))
    return formar | Q(plataforma="AVALIAR", **dict.fromkeys(_ETAPAS_DA_PLATAFORMA["AVALIAR"], valor))


class DATCadastroFilter(filters.FilterSet):
    """FilterSet para DATCadastro."""

    uf = filters.CharFilter(field_name="municipio__uf", lookup_expr="iexact")
    # Concluído: todas as etapas da plataforma concluídas; pendente: todas pendentes; em andamento: o resto.
    status_etapa = filters.ChoiceFilter(
        choices=[("pendente", "Pendentes"), ("em_andamento", "Em andamento"), ("concluido", "Concluídos")],
        method="filtrar_status_etapa",
    )

    def filtrar_status_etapa(self, queryset, name: str, value: str):
        if value == "em_andamento":
            return queryset.exclude(_todas_as_etapas("concluido") | _todas_as_etapas("pendente"))
        return queryset.filter(_todas_as_etapas(value))

    class Meta:
        model = DATCadastro
        fields = [
            "municipio",
            "projeto_geral",
            "plataforma",
            "status_criacao_curso",
            "status_chaves",
            "status_instrucoes",
            "status_envio",
            "status_recebidos",
            "status_validados",
            "status_importados",
            "ativo",
            "uf",
        ]


class DATCadastroViewSet(viewsets.ModelViewSet):
    """
    ViewSet para CRUD de Cadastros DAT (FORMAR/AVALIAR).

    Endpoints:
        - GET /api/dat/cadastros/ - Listar
        - POST /api/dat/cadastros/ - Criar
        - GET /api/dat/cadastros/{id}/ - Detalhe
        - PATCH /api/dat/cadastros/{id}/ - Atualizar
        - DELETE /api/dat/cadastros/{id}/ - Excluir (Superintendência only)
        - GET /api/dat/cadastros/stats/ - Estatísticas
        - POST /api/dat/cadastros/{id}/etapa/ - Atualizar etapa específica

    Permissões:
        - list, retrieve, stats: DAT ou Superintendência
        - create, update, etapa: DAT ou Superintendência
        - destroy: apenas Superintendência
    """

    queryset = DATCadastro.objects.select_related("municipio", "projeto_geral", "created_by").order_by(
        "plataforma", "municipio__nome"
    )

    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_class = DATCadastroFilter
    search_fields = ["municipio__nome", "projeto_geral__nome"]
    ordering_fields = ["municipio__nome", "projeto_geral__nome", "plataforma", "created_at"]
    ordering = ["plataforma", "municipio__nome"]

    def get_queryset(self):
        """Virada de ano (PR 5a): o id de histórico dá a quem não o vê o 404 de um id que não existe."""
        return super().get_queryset().filter(q_visivel_ano(self.request.user, "ano"))

    def get_serializer_class(self):
        """Return appropriate serializer based on action."""
        if self.action == "list":
            return DATCadastroListSerializer
        return DATCadastroSerializer

    def get_permissions(self):
        """Permissões baseadas na ação."""
        if self.action == "destroy":
            return [HasPerm("execute_restricted_operations")()]
        return [HasPerm("manage_admin_registries")()]

    def perform_create(self, serializer: Any) -> None:
        """Set created_by on create."""
        serializer.save(created_by=self.request.user)

    def perform_update(self, serializer: Any) -> None:
        """Set updated_by on update."""
        exigir_linha_gravavel(self.request.user, serializer.instance.ano)  # virada de ano: 404 da corrida
        serializer.save(updated_by=self.request.user)

    def perform_destroy(self, instance: Any) -> None:
        exigir_linha_gravavel(self.request.user, instance.ano)  # virada de ano: 404 da corrida
        super().perform_destroy(instance)

    @action(detail=False, methods=["get"], permission_classes=[HasPerm("manage_admin_registries")])
    def stats(self, request: Request) -> Response:
        """
        Estatísticas agregadas dos cadastros.

        GET /api/dat/cadastros/stats/

        Returns: {
            total, por_plataforma, formar_completos, avaliar_completos
        }
        """
        qs = self.filter_queryset(self.get_queryset())

        total = qs.count()

        # Same fix as DATAcao stats (PR #1361): clear listing ordering before
        # aggregation. Base queryset orders by ("plataforma", "municipio__nome"),
        # which Django would otherwise inject into the GROUP BY.
        stats_qs = qs.order_by()

        # Por plataforma
        por_plataforma = dict(stats_qs.values_list("plataforma").annotate(c=Count("id")))

        # FORMAR completos
        formar_completos = stats_qs.filter(
            plataforma="FORMAR",
            status_criacao_curso="concluido",
            status_chaves="concluido",
            status_instrucoes="concluido",
            status_envio="concluido",
        ).count()

        # AVALIAR completos
        avaliar_completos = stats_qs.filter(
            plataforma="AVALIAR",
            status_recebidos="concluido",
            status_validados="concluido",
            status_importados="concluido",
        ).count()

        # Por projeto geral (top 10)
        por_projeto = list(stats_qs.values("projeto_geral__nome").annotate(count=Count("id")).order_by("-count")[:10])

        return Response(
            {
                "total": total,
                "por_plataforma": por_plataforma,
                "formar_completos": formar_completos,
                "avaliar_completos": avaliar_completos,
                "por_projeto": por_projeto,
            }
        )

    @action(detail=True, methods=["post"], permission_classes=[HasPerm("manage_admin_registries")])
    def etapa(self, request: Request, pk: int | None = None) -> Response:
        """
        Atualiza uma etapa específica do cadastro.

        POST /api/dat/cadastros/{id}/etapa/
        Body: {etapa: "chaves", status: "concluido", data: "2025-01-15"}

        Etapas FORMAR: criacao_curso, chaves, instrucoes, envio
        Etapas AVALIAR: recebidos, validados, importados
        """
        cadastro = self.get_object()
        exigir_linha_gravavel(request.user, cadastro.ano)  # virada de ano: 404 da corrida
        etapa = request.data.get("etapa")
        novo_status = request.data.get("status")
        data = request.data.get("data")

        etapas_validas = {
            "criacao_curso": ("status_criacao_curso", "data_criacao_curso"),
            "chaves": ("status_chaves", "data_chaves"),
            "instrucoes": ("status_instrucoes", "data_instrucoes"),
            "envio": ("status_envio", "data_envio"),
            "recebidos": ("status_recebidos", "data_recebidos"),
            "validados": ("status_validados", "data_validados"),
            "importados": ("status_importados", "data_importados"),
        }

        if etapa not in etapas_validas:
            return Response(
                {"detail": f"Etapa inválida. Válidas: {', '.join(etapas_validas)}."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if novo_status and novo_status not in DATCadastro.StatusEtapa.values:
            return Response(
                {"detail": f"Status inválido. Válidos: {', '.join(DATCadastro.StatusEtapa.values)}."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if data and not _data_iso(data):
            return Response(
                {"detail": "Data inválida. Use o formato AAAA-MM-DD."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        campo_status, campo_data = etapas_validas[etapa]

        if novo_status:
            setattr(cadastro, campo_status, novo_status)
        if data:
            setattr(cadastro, campo_data, data)

        cadastro.updated_by = request.user
        cadastro.save()

        return Response(DATCadastroSerializer(cadastro).data)
