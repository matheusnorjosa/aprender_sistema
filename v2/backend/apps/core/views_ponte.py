"""Ponte CON-11: `GET /api/ponte-planilha/agenda/`, só leitura, para o Apps Script do projeto.planilha.

Não é rota de pessoa: abre só com a senha de máquina `PONTE_PLANILHA_TOKEN` (`Authorization: Bearer ...`), e a
sessão de quem está logado não vale. Sem a variável, ou com menos de 32 caracteres nela, a rota não existe (404).
Devolve CPF, então cada leitura vira um AuditLog (sem CPF nem nomes).

Ponte FC-19: `GET /api/ponte/municipios-com-compra/`, a lista de municípios com compra para o DFF e o FRV. Cada
consumidor tem a sua senha (`PONTE_DFF_TOKEN`; o FRV usa a `PONTE_PLANILHA_TOKEN`) e a do DFF nunca abre a agenda.

Contrato: `v2/docs/specs/backend/ponte-planilha.spec.md`.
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

from apps.core.models import AuditLog, Municipio
from apps.core.services.audit import registrar_auditoria
from apps.core.services.compra_elegibilidade import municipios_liberados
from apps.core.services.ponte_planilha import ABAS, PRIMEIRO_DIA, VIRADA, agenda_da_aba
from apps.core.utils.net import get_client_ip

logger = logging.getLogger(__name__)

_TAMANHO_MINIMO_DA_SENHA = 32
_TODAS_AS_SENHAS = ("PONTE_DFF_TOKEN", "PONTE_PLANILHA_TOKEN")


def _quem_confere(request: Request, senhas: dict[str, str]) -> str | None:
    """Quem é o dono da senha enviada (`{quem: senha}`), ou None. Senha vazia ou curta nunca confere."""
    recebido = request.META.get("HTTP_AUTHORIZATION", "").encode()
    achado = None
    for quem, senha in senhas.items():
        # Tempo constante, e sem parar na primeira: o tempo não diz qual das senhas existe nem qual casou.
        confere = len(senha) >= _TAMANHO_MINIMO_DA_SENHA and hmac.compare_digest(recebido, f"Bearer {senha}".encode())
        if confere and achado is None:
            achado = quem
    return achado


class SenhaDaPonte(BasePermission):
    def has_permission(self, request: Request, view: APIView) -> bool:
        return view.quem_leu(request) is not None


class LimiteDaPonte(SimpleRateThrottle):
    """Um limite por consumidor (o Apps Script não tem IP fixo); quem erra a senha é contado à parte, por IP."""

    scope = "ponte_planilha"

    def get_cache_key(self, request: Request, view: APIView) -> str:
        # O `get_ident` vem do X-Forwarded-For: o prefixo "ip:" impede que um nome no cabeçalho gaste o limite de um consumidor.
        quem = view.quem_leu(request) or f"ip:{self.get_ident(request)}"
        return self.cache_format % {"scope": self.scope, "ident": quem}


class LimiteDosMunicipios(LimiteDaPonte):
    scope = "ponte_municipios"  # separado: a leitura do FRV e do DFF não gasta o limite da agenda


class _PonteDeMaquinaView(APIView):
    """Rota de máquina: sem sessão, desligada sem senha válida e com o limite contado antes da permissão."""

    authentication_classes: list[Any] = []
    permission_classes = [SenhaDaPonte]
    throttle_classes: list[Any] = []  # o limite roda em check_permissions, antes da senha
    variaveis: dict[str, str] = {}  # quem -> variável de ambiente da senha dele
    classe_do_limite: type[LimiteDaPonte] = LimiteDaPonte

    def quem_leu(self, request: Request) -> str | None:
        return _quem_confere(request, {quem: getattr(settings, var, "") for quem, var in self.variaveis.items()})

    def dispatch(self, request: HttpRequest, *args: Any, **kwargs: Any) -> Any:
        valida = False
        for variavel in self.variaveis.values():
            tamanho = len(getattr(settings, variavel, ""))
            valida = valida or tamanho >= _TAMANHO_MINIMO_DA_SENHA
            if 0 < tamanho < _TAMANHO_MINIMO_DA_SENHA:
                logger.warning("%s tem menos de %d caracteres: a senha não vale.", variavel, _TAMANHO_MINIMO_DA_SENHA)
        senhas = [getattr(settings, variavel, "") for variavel in _TODAS_AS_SENHAS]
        if senhas[0] and senhas[0] == senhas[1]:
            # Com a mesma senha, o DFF abriria a agenda, que devolve CPF. O valor nunca vai para o log.
            logger.warning("PONTE_DFF_TOKEN e PONTE_PLANILHA_TOKEN são iguais: os valores têm de ser diferentes.")
        if not valida:
            raise Http404  # antes do DRF: o mesmo 404 de um caminho que não existe
        return super().dispatch(request, *args, **kwargs)

    def check_permissions(self, request: Request) -> None:
        # O DRF só aplica o limite depois da permissão; aqui a tentativa com senha errada também conta.
        limite = self.classe_do_limite()
        if not limite.allow_request(request, self):
            # O mesmo que `self.throttled()`, que no tipo não aceita o `None` que `wait()` pode devolver.
            raise Throttled(limite.wait())
        super().check_permissions(request)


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
class AgendaPontePlanilhaView(_PonteDeMaquinaView):
    variaveis = {"projeto.planilha": "PONTE_PLANILHA_TOKEN"}  # a agenda tem CPF: só a senha da planilha abre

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


@extend_schema(exclude=True)  # rota de máquina: fora do schema público
class MunicipiosComCompraPonteView(_PonteDeMaquinaView):
    """Os municípios com alguma compra válida, no formato que o DFF e o FRV já leem da aba COMPRAS."""

    variaveis = {"projeto.planilha": "PONTE_PLANILHA_TOKEN", "dff": "PONTE_DFF_TOKEN"}
    classe_do_limite = LimiteDosMunicipios

    def get(self, request: Request) -> Response:
        municipios = municipios_liberados(Municipio.objects.all(), None).order_by("uf", "nome")
        # Em MAIÚSCULAS e com acento, como a aba COMPRAS e a ponte da agenda: o DFF grava o nome como veio, e
        # "Acopiara" ao lado do "ACOPIARA" já gravado viraria outro município.
        pares = dict.fromkeys((nome.upper(), uf) for nome, uf in municipios.values_list("nome", "uf"))
        lista = [{"Município": nome, "UF": uf} for nome, uf in pares]
        registrar_auditoria(
            actor=None,
            action=AuditLog.Action.PONTE_MUNICIPIOS_LEITURA,
            model_name="PonteMunicipios",
            details={"quem": self.quem_leu(request), "ip_address": get_client_ip(request), "total": len(lista)},
            imediato=True,
        )
        return Response(
            lista, headers={"Cache-Control": "no-store", "X-Ponte-Resumo": json.dumps({"total": len(lista)})}
        )
