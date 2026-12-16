"""
Integra: leitura do cadastro real para as telas da Integra.

`GET /api/integra/municipios-inativos/` (ajustes do ICA, decisão do dono de 03/12/2026): os municípios com
`ativo=False`, só id, nome e UF. É a fonte da marca "Município Inativo" (o ⚠️ ao lado do nome) e do status da
carteira do ICA. O lugar de informar é um só: Cadastros > Municípios (`MunicipioViewSet`, caixa "Município ativo").
Sem cache, para a troca feita no cadastro valer na próxima carga da tela.

`GET /api/integra/para-validar/respondidas/` (16/12/2026): os títulos das perguntas já respondidas na tela "Para
validar no dia 21", para elas saírem da pauta de todos. Só os títulos, sem texto, autor, data nem id; as respostas
continuam no `Feedback`, lidas por quem já lia. Sem cache: a resposta enviada vale na próxima carga.
"""

# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUntypedFunctionDecorator=false

from __future__ import annotations

from rest_framework.decorators import api_view, permission_classes
from rest_framework.request import Request
from rest_framework.response import Response

from drf_spectacular.utils import extend_schema

from .models import Feedback, Municipio
from .rbac import CanAccessIntegra
from .serializers import MunicipioOptionSerializer

# Os mesmos que `RespostaDoPonto.tsx` grava.
PAGINA_PARA_VALIDAR = "/integra/para-validar"
PREFIXO_RESPOSTA = "[Para validar] "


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


@extend_schema(
    methods=["GET"],
    summary="Perguntas já respondidas do Para validar (Integra)",
    responses={(200, "application/json"): {"type": "array", "items": {"type": "string"}}},
    tags=["integra"],
)
@api_view(["GET"])
@permission_classes([CanAccessIntegra])
def para_validar_respondidas(request: Request) -> Response:
    """Só os títulos: a primeira linha de cada resposta, sem o prefixo. O "Dar feedback" da mesma tela não tem o prefixo."""
    comentarios = Feedback.objects.filter(
        pagina=PAGINA_PARA_VALIDAR, tipo=Feedback.Tipo.SUGESTAO, comentario__startswith=PREFIXO_RESPOSTA
    ).values_list("comentario", flat=True)
    return Response(sorted({c.partition("\n")[0].removeprefix(PREFIXO_RESPOSTA) for c in comentarios}))
