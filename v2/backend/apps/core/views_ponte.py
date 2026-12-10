"""Ponte CON-11: `GET /api/ponte-planilha/agenda/`, só leitura, para o Apps Script do projeto.planilha.

Não é rota de pessoa: abre só com a senha de máquina `PONTE_PLANILHA_TOKEN` (`Authorization: Bearer ...`), e a
sessão de quem está logado não vale. Sem a variável, ou com menos de 32 caracteres nela, a rota não existe (404).
Devolve CPF, então cada leitura vira um AuditLog (sem CPF nem nomes). Contrato:
`v2/docs/specs/backend/ponte-planilha.spec.md`.
"""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportAttributeAccessIssue=false, reportIncompatibleVariableOverride=false, reportIncompatibleMethodOverride=false

from __future__ import annotations

import hmac
import json
import logging
from datetime import date
from typing import Any

from django.conf import settings
from django.http import Http404, HttpRequest
from rest_framework import serializers
from rest_framework.exceptions import Throttled
from rest_framework.permissions import BasePermission
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.throttling import SimpleRateThrottle
from rest_framework.views import APIView

from drf_spectacular.utils import extend_schema

from apps.core.models import AuditLog
from apps.core.services.audit import registrar_auditoria
from apps.core.services.ponte_planilha import ABAS, PRIMEIRO_DIA, VIRADA, agenda_da_aba
from apps.core.utils.net import get_client_ip

logger = logging.getLogger(__name__)

_TAMANHO_MINIMO_DA_SENHA = 32


def _senha_configurada() -> str:
    """A senha da ponte; "" (rota desligada) se estiver vazia ou curta demais para resistir a tentativa."""
    senha: str = getattr(settings, "PONTE_PLANILHA_TOKEN", "")
    return senha if len(senha) >= _TAMANHO_MINIMO_DA_SENHA else ""


def _senha_confere(request: Request) -> bool:
    senha = _senha_configurada()
    recebido = request.META.get("HTTP_AUTHORIZATION", "")
    # Tempo constante. Sem senha configurada nada confere (senão "Bearer " vazio passaria).
    return bool(senha) and hmac.compare_digest(recebido.encode(), f"Bearer {senha}".encode())


class SenhaDaPonte(BasePermission):
    def has_permission(self, request: Request, view: APIView) -> bool:
        return _senha_confere(request)


class LimiteDaPonte(SimpleRateThrottle):
    """A máquina tem um limite só (o Apps Script não tem IP fixo); quem erra a senha é contado à parte, por IP."""

    scope = "ponte_planilha"

    def get_cache_key(self, request: Request, view: APIView) -> str:
        # O `get_ident` vem do X-Forwarded-For: sem o prefixo, "maquina" no cabeçalho gastaria o limite da planilha.
        quem = "maquina" if _senha_confere(request) else f"ip:{self.get_ident(request)}"
        return self.cache_format % {"scope": self.scope, "ident": quem}


class _Parametros(serializers.Serializer[Any]):
    sheet = serializers.ChoiceField(choices=ABAS)
    de = serializers.DateField(default=VIRADA)
    ate = serializers.DateField(default=None)

    def validate_de(self, de: date) -> date:
        if de < PRIMEIRO_DIA:
            raise serializers.ValidationError(f"A leitura começa em {PRIMEIRO_DIA.isoformat()}.")
        return de

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        if attrs["ate"] is not None and attrs["ate"] < attrs["de"]:
            raise serializers.ValidationError({"ate": "A data final é anterior à inicial."})
        return attrs


@extend_schema(exclude=True)  # rota de máquina: fora do schema público
class AgendaPontePlanilhaView(APIView):
    authentication_classes: list[Any] = []
    permission_classes = [SenhaDaPonte]
    throttle_classes: list[Any] = []  # o limite roda em check_permissions, antes da senha

    def dispatch(self, request: HttpRequest, *args: Any, **kwargs: Any) -> Any:
        if not _senha_configurada():
            if getattr(settings, "PONTE_PLANILHA_TOKEN", ""):
                logger.warning(
                    "PONTE_PLANILHA_TOKEN tem menos de %d caracteres: a rota da ponte está desligada.",
                    _TAMANHO_MINIMO_DA_SENHA,
                )
            raise Http404  # antes do DRF: o mesmo 404 de um caminho que não existe
        return super().dispatch(request, *args, **kwargs)

    def check_permissions(self, request: Request) -> None:
        # O DRF só aplica o limite depois da permissão; aqui a tentativa com senha errada também conta.
        limite = LimiteDaPonte()
        if not limite.allow_request(request, self):
            # O mesmo que `self.throttled()`, que no tipo não aceita o `None` que `wait()` pode devolver.
            raise Throttled(limite.wait())
        super().check_permissions(request)

    def get(self, request: Request) -> Response:
        parametros = _Parametros(data=request.query_params)
        parametros.is_valid(raise_exception=True)
        aba, de, ate = (parametros.validated_data[campo] for campo in ("sheet", "de", "ate"))

        linhas, resumo = agenda_da_aba(aba, de, ate)
        registrar_auditoria(
            actor=None,
            action=AuditLog.Action.PONTE_PLANILHA_LEITURA,
            model_name="PontePlanilha",
            details={
                "quem": "projeto.planilha",
                "ip_address": get_client_ip(request),
                "aba": aba,
                "de": de.isoformat(),
                "ate": ate.isoformat() if ate else "",
                **resumo,
            },
            imediato=True,
        )
        return Response(linhas, headers={"Cache-Control": "no-store", "X-Ponte-Resumo": json.dumps(resumo)})
