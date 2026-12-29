"""
Virada de ano, ajustes B (A1 do #2505, A4 do #2507): a recusa de escrita no histórico chega LEGÍVEL à tela.

`ValidationAPIError(field=..., message=...)` publicava `errors: {"field": "ano_uso"}`: as telas (`errosDosCampos` e
`mensagemDoErro`, `utils/errors.ts`) liam o valor como mensagem e mostravam só o nome do campo. Corrigido NA ORIGEM
(`apps/core/exceptions.py`): `errors: {campo: [mensagem]}`, o mesmo formato do erro de campo do DRF, sem mudar `detail` nem `code`.

Raio (`git grep` e uma varredura por `ast` em `v2/backend`): 15 chamadas com `field=` (a recusa de histórico em 4 serviços, a
justificativa da reprovação e os 9 filtros do mapa), nenhuma posicional, nenhuma subclasse; nenhum consumidor de `errors.field` no
frontend, na Playwright, nas rotas da ponte nem nos scripts. Só um teste fixava o formato velho (`test_error_handling.py`).
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false

from __future__ import annotations

from typing import cast

from rest_framework.test import APIClient

import pytest

from apps.core.exceptions import ValidationAPIError, custom_exception_handler
from apps.core.tests.factories import UsuarioFactory
from apps.core.tests.virada_apoio import fechar_o_historico, hoje
from apps.core.tests.virada_dat_apoio import CODIGO_HISTORICO_FECHADO, URL_COMPRAS, Mundo, cliente, pessoas

pytestmark = pytest.mark.django_db

MENSAGEM_FECHADO = "O histórico está fechado."


def _corpo_do_handler(exc: ValidationAPIError) -> dict[str, object]:
    resposta = custom_exception_handler(exc, {})
    assert resposta is not None and resposta.status_code == 400
    return cast("dict[str, object]", resposta.data)


def test_field_e_message_viram_erro_de_campo_do_drf():
    exc = ValidationAPIError(message="Campo inválido", field="email", code="X")
    assert exc.details == {"email": ["Campo inválido"]}
    assert _corpo_do_handler(exc) == {"detail": "Campo inválido", "code": "X", "errors": {"email": ["Campo inválido"]}}


def test_field_sem_message_usa_a_mensagem_padrao():
    exc = ValidationAPIError(field="email")
    assert exc.details == {"email": [ValidationAPIError.default_detail]}


def test_sem_field_nao_inventa_chave():
    exc = ValidationAPIError(message="Erro geral")
    assert exc.details == {}
    assert "errors" not in _corpo_do_handler(exc)


def test_details_e_extra_continuam_somando_ao_field():
    exc = ValidationAPIError(message="m", field="campo", details={"outro": ["x"]}, extra={"alertas": []})
    assert exc.details == {"campo": ["m"], "outro": ["x"], "alertas": []}


def test_mensagem_e_codigo_nao_mudam():
    exc = ValidationAPIError(message="Dado do histórico", field="ano", code=CODIGO_HISTORICO_FECHADO)
    corpo = _corpo_do_handler(exc)
    assert corpo["detail"] == "Dado do histórico"
    assert corpo["code"] == CODIGO_HISTORICO_FECHADO


# --- pela API, com o corpo real que a tela recebe ---------------------------------------------------------------------------


def test_recusa_de_compra_no_historico_traz_a_mensagem_no_campo(settings):
    settings.VIRADA_DE_ANO_ATIVA = True
    with hoje(2027, 2, 15):
        fechar_o_historico()
        gente = pessoas()
        mundo = Mundo(gente.dat)
        for quem in (gente.superusuario, gente.dat, gente.controle):
            resposta = cliente(quem).post(URL_COMPRAS, mundo.corpo_da_compra(2026), format="json")
            assert resposta.status_code == 400, resposta.content
            corpo = resposta.json()
            assert corpo["code"] == CODIGO_HISTORICO_FECHADO
            assert corpo["detail"] == MENSAGEM_FECHADO
            assert corpo["errors"] == {"ano_uso": [MENSAGEM_FECHADO]}, corpo


def test_filtro_invalido_do_mapa_traz_a_mensagem_no_campo():
    api = APIClient()
    api.force_authenticate(UsuarioFactory(superuser=True))
    resposta = api.get("/api/metrics/map/", {"limit": "abc"})
    assert resposta.status_code == 400, resposta.content
    assert resposta.json()["errors"] == {"limit": ["limit deve ser um inteiro positivo"]}


def test_reprovar_sem_motivo_traz_a_mensagem_no_campo_justificativa():
    from apps.core.services.solicitacao_approval import exigir_justificativa

    with pytest.raises(ValidationAPIError) as erro:
        exigir_justificativa("   ")
    assert erro.value.details == {"justificativa": [erro.value.message]}
