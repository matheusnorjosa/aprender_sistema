"""
GET /api/solicitacoes/eventos-anteriores/ — "Carregar de um evento que já aconteceu" (17/12/2026).

Só leitura. A regra de escopo e de pessoas está em `services/solicitacao_anteriores`.
"""

# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportMissingParameterType=false, reportAttributeAccessIssue=false, reportReturnType=false, reportArgumentType=false, reportUntypedBaseClass=false, reportMissingTypeArgument=false, reportOptionalMemberAccess=false, reportCallIssue=false, reportUntypedFunctionDecorator=false, reportMissingTypeStubs=false

from __future__ import annotations

from typing import Any

from rest_framework import serializers
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema

from apps.core.services.solicitacao_anteriores import eventos_anteriores

from .permissions import HasPerm

# O maior inteiro do banco: um id maior não existe, e não pode virar erro do banco.
_MAX_ID = 2**31 - 1


class _ParametrosSerializer(serializers.Serializer):
    municipio_id = serializers.IntegerField(min_value=1, max_value=_MAX_ID)
    projeto_id = serializers.IntegerField(min_value=1, max_value=_MAX_ID)
    projeto_2_id = serializers.IntegerField(min_value=1, max_value=_MAX_ID, required=False)


class EventosAnterioresView(APIView):
    """
    GET /api/solicitacoes/eventos-anteriores/?municipio_id=&projeto_id=[&projeto_2_id=]

    Os eventos aprovados e já realizados daquele município e projeto (em qualquer vaga; `projeto_2_id` é a
    outra metade do combo), do mais novo para o mais antigo, com o que preenche a Nova Solicitação.

    Permissão: a de criar solicitação (`create_solicitation`), como o salvar. Projeto fora do que a pessoa
    pode criar: lista vazia, não erro.
    """

    permission_classes = [HasPerm("create_solicitation")]

    @extend_schema(
        parameters=[_ParametrosSerializer],
        responses={200: OpenApiTypes.OBJECT},
        summary="Eventos que já aconteceram, para repetir na Nova Solicitação",
        description=(
            "`{eventos: [{id, inicio, encontro, tipo_evento{id,nome,de_formacao}, segmento, local, "
            "is_online, projetos[{id,nome}], historico, formadores[{id,nome,avaliavel}], "
            "coordenadores[{id,nome}], quantidade_formadores, quantidade_coordenadores, "
            'fora[{papel,motivo,nome?}]}], tem_mais, proximo_numero_por_tipo{tipo_id: "n"}}`. O primeiro coordenador é o responsável.'
        ),
        tags=["solicitacoes"],
    )
    def get(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        parametros = _ParametrosSerializer(data=request.query_params)
        parametros.is_valid(raise_exception=True)
        dados = parametros.validated_data
        return Response(
            eventos_anteriores(
                request.user,
                municipio_id=dados["municipio_id"],
                projeto_id=dados["projeto_id"],
                projeto_2_id=dados.get("projeto_2_id"),
            )
        )
