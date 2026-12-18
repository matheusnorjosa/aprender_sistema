"""
AS v2 — ICA: API da carteira (ICA-3a, 18/12/2026).

`GET /api/integra/ica/carteira/?data=AAAA-MM-DD` (a carteira vigente na data; padrão hoje), `POST` (cria o vínculo),
`POST <id>/encerrar/` (antecipa o fim) e `POST <id>/anular/` (digitado errado). Sem PUT, PATCH nem DELETE. Toda rota
exige `manage_ica_pesos` (SPE e superusuário), nunca `access_ica`: o recorte por pessoa é o ICA-13. Resposta sem cache.
Toda leitura e toda escrita ficam no AuditLog, só com ids. Spec: `docs/specs/backend/integra-ica.spec.md`.
"""

# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportMissingParameterType=false, reportAttributeAccessIssue=false, reportReturnType=false, reportArgumentType=false, reportUntypedBaseClass=false, reportMissingTypeArgument=false, reportCallIssue=false, reportUntypedFunctionDecorator=false, reportMissingTypeStubs=false, reportIncompatibleMethodOverride=false

from __future__ import annotations

import logging
from datetime import date
from typing import Any

from django.db import transaction
from django.db.models import QuerySet
from django.utils import timezone
from django.utils.cache import add_never_cache_headers
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.request import Request
from rest_framework.response import Response

from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema

from apps.core.models import AuditLog, CarteiraVinculo
from apps.core.rbac import CanManageIcaPesos
from apps.core.serializers.ica_carteira import (
    CarteiraVinculoCriadoSerializer,
    CarteiraVinculoEscritaSerializer,
    CarteiraVinculoSerializer,
    DataOpcionalSerializer,
)
from apps.core.services import ica_carteira
from apps.core.services.audit import registrar_auditoria

logger = logging.getLogger(__name__)

ROTA = "integra/ica/carteira/"
_RECUSAS = "non_field_errors"


class CarteiraViewSet(viewsets.GenericViewSet):
    """Só `manage_ica_pesos`, em toda rota: sem ela é 403 antes de olhar o método; com ela, PUT e companhia dão 405."""

    permission_classes = [CanManageIcaPesos]
    http_method_names = ["get", "post", "head", "options"]
    queryset = CarteiraVinculo.objects.select_related("coordenador", "municipio", "projeto__projeto_geral")
    serializer_class = CarteiraVinculoSerializer
    pagination_class = None  # a carteira cabe numa resposta só: a tela digita e confere várias linhas de uma vez

    def finalize_response(self, request: Request, response: Response, *args: Any, **kwargs: Any) -> Response:
        response = super().finalize_response(request, response, *args, **kwargs)
        add_never_cache_headers(response)
        return response

    @staticmethod
    def _para_tela(vinculos: QuerySet[CarteiraVinculo]) -> QuerySet[CarteiraVinculo]:
        return ica_carteira.com_co_lideranca(vinculos).select_related(
            "coordenador", "municipio", "projeto__projeto_geral"
        )

    def _um(self, vinculo: CarteiraVinculo) -> CarteiraVinculo:
        """O vínculo relido com a marca de co-liderança, para a resposta das escritas."""
        return self._para_tela(CarteiraVinculo.objects.filter(pk=vinculo.pk)).get()

    def _registrar_leitura(self, dia: date, quantidade: int) -> None:
        """Quem leu, a data consultada e quantos vínculos saíram (nunca quais). Falha ao gravar não derruba a leitura, mas vai para o log de erro."""
        try:
            with transaction.atomic():
                registrar_auditoria(
                    actor=self.request.user,
                    action=AuditLog.Action.ICA_CARTEIRA_LEITURA,
                    model_name=ica_carteira.MODELO,
                    details={"rota": ROTA, "data": dia.isoformat(), "quantidade": quantidade},
                    imediato=True,
                )
        except Exception:
            logger.exception("Não foi possível registrar a leitura da carteira do ICA.")

    @extend_schema(
        parameters=[
            OpenApiParameter("data", OpenApiTypes.DATE, description="Dia da consulta (AAAA-MM-DD); padrão: hoje.")
        ],
        responses=CarteiraVinculoSerializer(many=True),
        summary="Carteira vigente numa data (ICA)",
        tags=["integra"],
    )
    def list(self, request: Request) -> Response:
        consulta = DataOpcionalSerializer(data=request.query_params)
        consulta.is_valid(raise_exception=True)
        dia = consulta.validated_data.get("data") or timezone.localdate()
        vinculos = self._para_tela(ica_carteira.vigentes_em(dia)).order_by("municipio__nome", "projeto__nome", "id")
        dados = CarteiraVinculoSerializer(vinculos, many=True).data
        self._registrar_leitura(dia, len(dados))
        return Response(dados)

    @extend_schema(
        request=CarteiraVinculoEscritaSerializer,
        responses={201: CarteiraVinculoCriadoSerializer},
        summary="Pôr um coordenador na carteira (ICA)",
        tags=["integra"],
    )
    def create(self, request: Request) -> Response:
        entrada = CarteiraVinculoEscritaSerializer(data=request.data)
        entrada.is_valid(raise_exception=True)
        try:
            vinculo, anteriores = ica_carteira.vincular(por=request.user, **entrada.validated_data)
        except ica_carteira.CarteiraRecusada as recusa:
            raise ValidationError({_RECUSAS: [str(recusa)]}) from None
        aviso = None
        if anteriores:
            numeros = ", ".join(str(anterior.pk) for anterior in anteriores)
            aviso = (
                f"O vínculo anterior (nº {numeros}) passou a terminar em {anteriores[0].valid_to:%d/%m/%Y}, a véspera: "
                f"o fim é inclusive e o novo começa em {vinculo.valid_from:%d/%m/%Y}."
            )
        saida = CarteiraVinculoCriadoSerializer(self._um(vinculo), context={"aviso": aviso})
        return Response(saida.data, status=status.HTTP_201_CREATED)

    @extend_schema(
        request=DataOpcionalSerializer,
        responses={200: CarteiraVinculoSerializer},
        summary="Encerrar um vínculo da carteira (ICA): grava ou antecipa o fim; nunca apaga",
        tags=["integra"],
    )
    @action(detail=True, methods=["post"])
    def encerrar(self, request: Request, pk: str | None = None) -> Response:
        vinculo = self.get_object()
        entrada = DataOpcionalSerializer(data=request.data)
        entrada.is_valid(raise_exception=True)
        try:
            encerrado = ica_carteira.encerrar(vinculo, por=request.user, data=entrada.validated_data.get("data"))
        except ica_carteira.CarteiraRecusada as recusa:
            raise ValidationError({_RECUSAS: [str(recusa)]}) from None
        return Response(CarteiraVinculoSerializer(self._um(encerrado)).data)

    @extend_schema(
        request=None,
        responses={200: CarteiraVinculoSerializer},
        summary="Anular um vínculo digitado errado (ICA); nunca apaga",
        tags=["integra"],
    )
    @action(detail=True, methods=["post"])
    def anular(self, request: Request, pk: str | None = None) -> Response:
        try:
            anulado = ica_carteira.anular(self.get_object(), por=request.user)
        except ica_carteira.CarteiraRecusada as recusa:
            raise ValidationError({_RECUSAS: [str(recusa)]}) from None
        return Response(CarteiraVinculoSerializer(self._um(anulado)).data)
