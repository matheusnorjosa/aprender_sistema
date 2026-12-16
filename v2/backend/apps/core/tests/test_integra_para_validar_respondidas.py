"""
Integra: `GET /api/integra/para-validar/respondidas/` (pedido de 16/12/2026).

Na tela "Para validar no dia 21", a pergunta já respondida sai para todo mundo. A resposta segue sendo um `Feedback`
(`RespostaDoPonto.tsx`: "[Para validar] <título>\\n<texto>"). O endpoint devolve SÓ os títulos, sem texto, autor,
data nem id, a quem abre a Integra (`CanAccessIntegra`).
"""

# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportAttributeAccessIssue=false

from __future__ import annotations

from django.core.cache import cache
from django.urls import reverse
from rest_framework.test import APIClient

import pytest

from apps.core.models import EquipeGerencia, Feedback, Gerencia, Usuario
from apps.core.rbac.helpers import GERENCIA_APROVADORA_NOME
from apps.core.tests.factories import UsuarioFactory

pytestmark = pytest.mark.django_db

URL = reverse("core:integra-para-validar-respondidas")


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


def _gerente_da_superintendencia() -> Usuario:
    usuario = UsuarioFactory()
    gerencia, _ = Gerencia.objects.get_or_create(
        nome=GERENCIA_APROVADORA_NOME, defaults={"nome_setor": "Superintendência"}
    )
    EquipeGerencia.objects.create(usuario=usuario, gerencia=gerencia, papel="GERENTE", ativo=True)
    return usuario


def _resposta(comentario: str, pagina: str = "/integra/para-validar", tipo: str = Feedback.Tipo.SUGESTAO) -> Feedback:
    return Feedback.objects.create(usuario=UsuarioFactory(), nota=5, tipo=tipo, comentario=comentario, pagina=pagina)


def _get(usuario: Usuario | None):
    client = APIClient()
    if usuario is not None:
        client.force_authenticate(user=usuario)
    return client.get(URL)


def test_devolve_so_os_titulos_mesmo_com_a_resposta_em_varias_linhas():
    _resposta("[Para validar] Indicador 3: tem teto?\nSim.\n[Para validar] Isto é texto da resposta\nfim")

    resposta = _get(UsuarioFactory(is_superuser=True))

    assert resposta.status_code == 200
    assert resposta.json() == ["Indicador 3: tem teto?"]


def test_cada_titulo_uma_vez():
    _resposta("[Para validar] B?\num")
    _resposta("[Para validar] A?\ndois")
    _resposta("[Para validar] B?\ntrês")

    assert _get(UsuarioFactory(is_superuser=True)).json() == ["A?", "B?"]


def test_so_conta_a_resposta_desta_tela():
    _resposta("[Para validar] Vale?\nsim")
    _resposta("[Para validar] De outra tela?\nx", pagina="/aprovacoes")
    _resposta("[Para validar] De outro tipo?\nx", tipo=Feedback.Tipo.PROBLEMA)
    # O botão "Dar feedback" desta mesma tela grava a mesma `pagina`, com texto livre.
    _resposta("Gostei da pauta")
    _resposta("Sobre o [Para validar] no meio\nx")

    assert _get(UsuarioFactory(is_superuser=True)).json() == ["Vale?"]


def test_quem_abre_a_integra_le():
    _resposta("[Para validar] A?\nx")
    assert _get(_gerente_da_superintendencia()).json() == ["A?"]


def test_quem_nao_abre_a_integra_recebe_403():
    _resposta("[Para validar] A?\nx")
    assert _get(UsuarioFactory()).status_code == 403


def test_anonimo_recebe_403():
    assert _get(None).status_code == 403


def test_so_leitura():
    client = APIClient()
    client.force_authenticate(user=UsuarioFactory(is_superuser=True))
    assert client.post(URL, {}).status_code == 405
