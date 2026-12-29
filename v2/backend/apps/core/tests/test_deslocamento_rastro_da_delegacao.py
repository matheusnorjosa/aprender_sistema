"""
Rastro (AuditLog) de criar, editar e apagar deslocamento, inclusive em nome de outra pessoa (revisão de 21/12/2026).

O que estes testes travam:
- criar, editar e apagar gravam as MESMAS chaves (a edição acrescenta só o diff), com o flag `delegated` nos três;
- trocar só a pessoa do registro grava um UPDATE e guarda a pessoa de ANTES e a de DEPOIS (só ids);
- o meio de transporte entra no diff;
- nada de dado pessoal no registro: nem nome, e-mail, login ou CPF de ninguém (só ids);
- a observação segue como sempre foi (decisão de Matheus, 21/12/2026: "manter o texto como era"): criar e apagar
  gravam o texto em `observacao`; a edição o grava só no diff (`prev_values` e `new_values`), e só quando ele muda.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportOptionalMemberAccess=false, reportIndexIssue=false, reportGeneralTypeIssues=false, reportPrivateUsage=false, reportUnusedImport=false

from __future__ import annotations

import json
from typing import Any

import pytest

from apps.core.models import AuditLog, Deslocamento, Usuario
from apps.core.tests.test_deslocamento_delegacao_por_papel import (  # noqa: F401 (fixtures `minha`, `_cache_limpo`)
    ATORES,
    URL,
    _cache_limpo,
    _cliente,
    _payload,
    _pessoa,
    _viagem_de,
    minha,
)

pytestmark = pytest.mark.django_db

CHAVES_DO_DIFF = {"changed_fields", "prev_values", "new_values"}
TEXTO_LIVRE = "Levar o material da formação"


def _log(acao: str, viagem_id: int) -> dict[str, Any]:
    return AuditLog.objects.get(action=acao, details__deslocamento_id=viagem_id).details


def _sem_dado_pessoal(details: dict[str, Any], *pessoas: Usuario) -> None:
    """Nem nome, e-mail, login (o CPF) de ninguém em lugar nenhum do registro: só ids."""
    texto = json.dumps(details, ensure_ascii=False)
    for pessoa in pessoas:
        for dado in (pessoa.first_name, pessoa.last_name, pessoa.email, pessoa.username):
            assert dado and dado not in texto, dado


class TestTrocaDeQuemEOTitular:
    """Passar o registro de uma pessoa para outra (`usuario` no PATCH) é uma edição como as outras: deixa rastro."""

    @pytest.mark.parametrize("papel_do_ator", ATORES)
    def test_trocar_so_a_pessoa_grava_um_update_com_antes_e_depois(self, papel_do_ator, minha):
        ator = _pessoa(papel_do_ator, minha)
        de = _pessoa("COORDENADOR", minha)
        para = _pessoa("FORMADOR", minha)
        viagem = _viagem_de(de)

        resposta = _cliente(ator).patch(f"{URL}{viagem.id}/", {"usuario": para.id}, format="json")

        assert resposta.status_code == 200, resposta.data
        assert AuditLog.objects.filter(action=AuditLog.Action.UPDATE_DESLOCAMENTO).count() == 1
        log = AuditLog.objects.get(action=AuditLog.Action.UPDATE_DESLOCAMENTO)
        assert log.usuario_id == ator.id  # quem agiu
        details = log.details
        assert details["changed_fields"] == ["usuario"]
        assert details["prev_values"] == {"usuario": de.id}
        assert details["new_values"] == {"usuario": para.id}
        assert details["target_user_id"] == details["usuario_id"] == para.id  # o registro, depois de salvar
        assert details["delegated"] is True

    def test_trocar_a_pessoa_junto_com_outro_campo_guarda_a_de_antes(self, minha):
        ator = _pessoa("APOIO", minha)
        de = _pessoa("COORDENADOR", minha)
        para = _pessoa("FORMADOR", minha)
        viagem = _viagem_de(de)

        resposta = _cliente(ator).patch(f"{URL}{viagem.id}/", {"usuario": para.id, "destino": "Crato"}, format="json")

        assert resposta.status_code == 200, resposta.data
        details = _log(AuditLog.Action.UPDATE_DESLOCAMENTO, viagem.id)
        assert sorted(details["changed_fields"]) == ["destino", "usuario"]
        assert details["prev_values"] == {"usuario": de.id, "destino": "Sobral"}
        assert details["new_values"] == {"usuario": para.id, "destino": "Crato"}

    def test_pegar_para_si_o_registro_de_outra_pessoa_tambem_e_delegado(self, minha):
        ator = _pessoa("COORDENADOR", minha)
        de = _pessoa("FORMADOR", minha)
        viagem = _viagem_de(de)

        resposta = _cliente(ator).patch(f"{URL}{viagem.id}/", {"usuario": ator.id}, format="json")

        assert resposta.status_code == 200, resposta.data
        details = _log(AuditLog.Action.UPDATE_DESLOCAMENTO, viagem.id)
        assert (details["prev_values"], details["new_values"]) == ({"usuario": de.id}, {"usuario": ator.id})
        assert details["delegated"] is True

    def test_mandar_a_mesma_pessoa_nao_e_troca_e_sem_mudanca_nao_grava(self, minha):
        ator = _pessoa("COORDENADOR", minha)
        alvo = _pessoa("FORMADOR", minha)
        viagem = _viagem_de(alvo)

        resposta = _cliente(ator).put(
            f"{URL}{viagem.id}/", _payload(usuario=alvo.id), format="json"
        )  # o mesmo registro, a mesma pessoa

        assert resposta.status_code == 200, resposta.data
        assert not AuditLog.objects.filter(action=AuditLog.Action.UPDATE_DESLOCAMENTO).exists()


class TestMeioDeTransporteNoDiff:
    def test_trocar_o_meio_de_transporte_entra_no_diff_e_limpar_tambem(self, minha):
        ator = _pessoa("COORDENADOR", minha)
        alvo = _pessoa("FORMADOR", minha)
        viagem = _viagem_de(alvo)
        Deslocamento.objects.filter(pk=viagem.pk).update(meio_transporte="AVIAO")
        cliente = _cliente(ator)

        assert cliente.patch(f"{URL}{viagem.id}/", {"meio_transporte": "ONIBUS"}, format="json").status_code == 200
        assert cliente.patch(f"{URL}{viagem.id}/", {"meio_transporte": None}, format="json").status_code == 200

        primeiro, segundo = (
            log.details for log in AuditLog.objects.filter(action=AuditLog.Action.UPDATE_DESLOCAMENTO).order_by("pk")
        )
        assert primeiro["changed_fields"] == ["meio_transporte"]
        assert (primeiro["prev_values"], primeiro["new_values"]) == (
            {"meio_transporte": "AVIAO"},
            {"meio_transporte": "ONIBUS"},
        )
        assert segundo["changed_fields"] == ["meio_transporte"]
        assert (segundo["prev_values"], segundo["new_values"]) == (
            {"meio_transporte": "ONIBUS"},
            {"meio_transporte": ""},
        )

    @pytest.mark.parametrize("papel_do_alvo", ["FORMADOR", "COORDENADOR"])
    def test_criar_grava_o_meio_de_transporte_e_apagar_tambem(self, papel_do_alvo, minha):
        ator = _pessoa("GERENTE", minha)
        alvo = _pessoa(papel_do_alvo, minha)
        cliente = _cliente(ator)
        criado = cliente.post(URL, _payload(usuario=alvo.id, meio_transporte="CARRO_EMPRESA"), format="json")
        assert criado.status_code == 201, criado.data
        assert cliente.delete(f"{URL}{criado.data['id']}/").status_code == 204

        assert _log(AuditLog.Action.CREATE_DESLOCAMENTO, criado.data["id"])["meio_transporte"] == "CARRO_EMPRESA"
        assert _log(AuditLog.Action.DELETE_DESLOCAMENTO, criado.data["id"])["meio_transporte"] == "CARRO_EMPRESA"


class TestChavesIguaisNosTresRegistros:
    @pytest.mark.parametrize("papel_do_alvo", ["FORMADOR", "COORDENADOR"])
    def test_criar_editar_e_apagar_em_nome_de_outra_pessoa(self, papel_do_alvo, minha):
        ator = _pessoa("APOIO", minha, nome="Zuleide")
        alvo = _pessoa(papel_do_alvo, minha, nome="Anacleto")
        cliente = _cliente(ator)

        criado = cliente.post(
            URL, _payload(usuario=alvo.id, observacao=TEXTO_LIVRE, meio_transporte="ONIBUS"), format="json"
        )
        assert criado.status_code == 201, criado.data
        viagem_id = criado.data["id"]
        assert (
            cliente.patch(
                f"{URL}{viagem_id}/", {"destino": "Crato", "observacao": TEXTO_LIVRE + " e a neta"}, format="json"
            ).status_code
            == 200
        )
        assert cliente.delete(f"{URL}{viagem_id}/").status_code == 204

        criar = _log(AuditLog.Action.CREATE_DESLOCAMENTO, viagem_id)
        editar = _log(AuditLog.Action.UPDATE_DESLOCAMENTO, viagem_id)
        apagar = _log(AuditLog.Action.DELETE_DESLOCAMENTO, viagem_id)
        # Criar e apagar levam também `observacao` (como sempre); a edição a leva só no diff.
        assert set(editar) - CHAVES_DO_DIFF == set(criar) - {"observacao"} == set(apagar) - {"observacao"}
        assert criar["observacao"] == TEXTO_LIVRE  # o texto de quando foi criado
        assert apagar["observacao"] == TEXTO_LIVRE + " e a neta"  # o de quando foi apagado, já editado
        assert "observacao" not in editar
        for details in (criar, editar, apagar):
            assert details["deslocamento_id"] == viagem_id
            assert details["target_user_id"] == details["usuario_id"] == alvo.id
            assert details["delegated"] is True
            _sem_dado_pessoal(details, ator, alvo)
        assert editar["changed_fields"] == ["destino", "observacao"]
        assert editar["prev_values"] == {"destino": "Sobral", "observacao": TEXTO_LIVRE}
        assert editar["new_values"] == {"destino": "Crato", "observacao": TEXTO_LIVRE + " e a neta"}

    def test_editar_sem_mexer_na_observacao_nao_a_grava_no_registro(self, minha):
        ator = _pessoa("COORDENADOR", minha)
        alvo = _pessoa("FORMADOR", minha)
        viagem = _viagem_de(alvo)
        Deslocamento.objects.filter(pk=viagem.pk).update(observacao=TEXTO_LIVRE)

        resposta = _cliente(ator).patch(f"{URL}{viagem.id}/", {"destino": "Crato"}, format="json")

        assert resposta.status_code == 200, resposta.data
        details = _log(AuditLog.Action.UPDATE_DESLOCAMENTO, viagem.id)
        assert details["changed_fields"] == ["destino"]
        assert "observacao" not in details
        assert TEXTO_LIVRE not in json.dumps(details, ensure_ascii=False)

    def test_no_proprio_registro_o_flag_e_falso_nos_tres(self, minha):
        titular = _pessoa("COORDENADOR", minha)
        cliente = _cliente(titular)
        criado = cliente.post(URL, _payload(), format="json")
        assert criado.status_code == 201, criado.data
        viagem_id = criado.data["id"]
        assert cliente.patch(f"{URL}{viagem_id}/", {"destino": "Crato"}, format="json").status_code == 200
        assert cliente.delete(f"{URL}{viagem_id}/").status_code == 204

        for acao in (
            AuditLog.Action.CREATE_DESLOCAMENTO,
            AuditLog.Action.UPDATE_DESLOCAMENTO,
            AuditLog.Action.DELETE_DESLOCAMENTO,
        ):
            details = _log(acao, viagem_id)
            assert details["delegated"] is False, acao
            assert details["target_user_id"] == details["usuario_id"] == titular.id

    def test_apagar_em_nome_de_outra_pessoa_grava_antes_de_apagar_com_a_observacao_e_sem_dado_pessoal(self, minha):
        ator = _pessoa("COORDENADOR", minha, nome="Zuleide")
        alvo = _pessoa("FORMADOR", minha, nome="Anacleto")
        viagem = _viagem_de(alvo)
        Deslocamento.objects.filter(pk=viagem.pk).update(observacao=TEXTO_LIVRE)

        assert _cliente(ator).delete(f"{URL}{viagem.id}/").status_code == 204

        details = _log(AuditLog.Action.DELETE_DESLOCAMENTO, viagem.id)
        assert (details["origem"], details["destino"]) == ("Fortaleza", "Sobral")
        assert details["observacao"] == TEXTO_LIVRE
        assert details["delegated"] is True
        _sem_dado_pessoal(details, ator, alvo)
