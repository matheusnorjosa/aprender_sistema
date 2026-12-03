"""
Integra: leitura do cadastro real para as telas da Integra.

`GET /api/integra/municipios-inativos/` (ajustes do ICA, decisão do dono de 03/12/2026): os municípios com
`ativo=False`, só id, nome e UF. É a fonte da marca "Município Inativo" (o ⚠️ ao lado do nome) e do status da
carteira do ICA. O lugar de informar é um só: Cadastros > Municípios (`MunicipioViewSet`, caixa "Município ativo").
Sem cache, para a troca feita no cadastro valer na próxima carga da tela.
"""

# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUntypedFunctionDecorator=false

from __future__ import annotations

from rest_framework.decorators import api_view, permission_classes
from rest_framework.request import Request
from rest_framework.response import Response

from drf_spectacular.utils import extend_schema

from .models import Municipio
from .rbac import CanAccessIntegra
from .serializers import MunicipioOptionSerializer


@extend_schema(
    methods=["GET"],
    summary="Municípios inativos no cadastro (Integra)",
    responses=MunicipioOptionSerializer(many=True),
    tags=["integra"],
)
@api_view(["GET"])
@permission_classes([CanAccessIntegra])
def municipios_inativos(request: Request) -> Response:
    """Só leitura; a mesma regra de acesso da Integra (`access_integra`)."""
    municipios = Municipio.objects.filter(ativo=False).order_by("nome", "uf")
    return Response(MunicipioOptionSerializer(municipios, many=True).data)
