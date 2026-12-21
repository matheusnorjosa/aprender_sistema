"""
Deslocamento em nome de outra pessoa, ampliado pelo Projeto em 21/12/2026 (P16 do PR 8, decisão O8-5).

Regra: GERENTE, COORDENADOR e APOIO vigentes numa gerência ativa registram, editam e apagam o deslocamento
de quem tem vínculo FORMADOR ou COORDENADOR vigente (e conta ativa) na MESMA gerência. Controle (`operate_preagenda`),
DAT e superusuário seguem para qualquer pessoa; ninguém mais. O próprio ator registra o seu sem delegação.

O que estes testes travam além do caminho feliz:
- o alvo errado (outra gerência, sem vínculo, vencido, futuro, desligado, gerência inativa, conta inativa, papel
  GERENTE/APOIO/EQUIPE, id que não existe) recebe SEMPRE a mesma resposta: o 403 não revela quem existe;
- quem não delega leva 403 antes de qualquer consulta ao usuário (nem id inexistente vira 400);
- o ator com papel vencido, futuro, desligado ou de gerência inativa não delega;
- `/api/deslocamentos/alvos/?papel=` devolve só o escopo, sem o próprio ator.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportOptionalMemberAccess=false, reportIndexIssue=false, reportGeneralTypeIssues=false

from __future__ import annotations

from collections.abc import Callable
from datetime import timedelta
from typing import Any

from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

import pytest

from apps.core.models import AuditLog, Deslocamento, EquipeGerencia, Gerencia, Usuario
from apps.core.tests.factories import GerenciaFactory, UsuarioFactory, com_pacote_do_dat, com_perfil

pytestmark = pytest.mark.django_db

ATORES = ["GERENTE", "COORDENADOR", "APOIO"]
ALVOS = ["FORMADOR", "COORDENADOR"]
URL = "/api/deslocamentos/"
ALVOS_URL = "/api/deslocamentos/alvos/"
ID_QUE_NAO_EXISTE = 987_654_321


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def minha() -> Gerencia:
    return GerenciaFactory()


@pytest.fixture
def outra() -> Gerencia:
    return GerenciaFactory()


def _cliente(usuario: Usuario) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=usuario)
    return client


def _pessoa(papel: str, gerencia: Gerencia, nome: str = "", **extra: Any) -> Usuario:
    """Conta com um vínculo `papel` vigente em `gerencia` (`extra` muda a vigência: `valid_to`, `ativo`...)."""
    usuario = UsuarioFactory(first_name=nome or papel.capitalize(), last_name="Teste")
    dados: dict[str, Any] = {"ativo": True, "valid_from": timezone.localdate() - timedelta(days=30), **extra}
    EquipeGerencia.objects.create(gerencia=gerencia, usuario=usuario, papel=papel, **dados)
    return usuario


def _payload(**extra: Any) -> dict[str, Any]:
    return {"origem": "Fortaleza", "destino": "Sobral", "start_date": "2026-11-10", "end_date": "2026-11-12", **extra}


def _viagem_de(usuario: Usuario) -> Deslocamento:
    return Deslocamento.objects.create(usuario=usuario, **_payload())


def _ontem() -> Any:
    return timezone.localdate() - timedelta(days=1)


def _amanha() -> Any:
    return timezone.localdate() + timedelta(days=1)


# ----------------------------------------------------------------------------
# Quem pode (ator escopado × alvo)
# ----------------------------------------------------------------------------


class TestRegistraEditaEApaga:
    @pytest.mark.parametrize("papel_do_alvo", ALVOS)
    @pytest.mark.parametrize("papel_do_ator", ATORES)
    def test_cria_edita_e_apaga_para_formador_e_coordenador_da_propria_gerencia(
        self, papel_do_ator, papel_do_alvo, minha
    ):
        ator = _pessoa(papel_do_ator, minha)
        alvo = _pessoa(papel_do_alvo, minha)
        client = _cliente(ator)

        criado = client.post(URL, _payload(usuario=alvo.id), format="json")
        assert criado.status_code == 201, criado.data
        viagem = Deslocamento.objects.get(pk=criado.data["id"])
        assert viagem.usuario_id == alvo.id
        log = AuditLog.objects.get(action=AuditLog.Action.CREATE_DESLOCAMENTO, details__deslocamento_id=viagem.id)
        assert log.usuario_id == ator.id
        assert log.details["usuario_id"] == alvo.id
        assert log.details["delegated"] is True

        editado = client.patch(f"{URL}{viagem.id}/", {"destino": "Crato"}, format="json")
        assert editado.status_code == 200, editado.data
        log = AuditLog.objects.get(action=AuditLog.Action.UPDATE_DESLOCAMENTO, details__deslocamento_id=viagem.id)
        assert log.usuario_id == ator.id  # quem agiu
        assert log.details["usuario_id"] == alvo.id  # de quem era

        assert client.delete(f"{URL}{viagem.id}/").status_code == 204
        log = AuditLog.objects.get(action=AuditLog.Action.DELETE_DESLOCAMENTO, details__deslocamento_id=viagem.id)
        assert log.usuario_id == ator.id
        assert log.details["usuario_id"] == alvo.id

    @pytest.mark.parametrize("papel_do_ator", ATORES)
    def test_o_proprio_id_e_autoatendimento_sem_delegacao(self, papel_do_ator, minha):
        ator = _pessoa(papel_do_ator, minha)
        criado = _cliente(ator).post(URL, _payload(usuario=ator.id), format="json")
        assert criado.status_code == 201, criado.data
        assert criado.data["usuario"] == ator.id
        log = AuditLog.objects.get(
            action=AuditLog.Action.CREATE_DESLOCAMENTO, details__deslocamento_id=criado.data["id"]
        )
        assert log.details["delegated"] is False

    @pytest.mark.parametrize("papel_do_ator", ATORES)
    def test_passar_o_registro_para_outro_alvo_do_escopo(self, papel_do_ator, minha):
        ator = _pessoa(papel_do_ator, minha)
        formador = _pessoa("FORMADOR", minha)
        coordenadora = _pessoa("COORDENADOR", minha)
        viagem = _viagem_de(formador)
        response = _cliente(ator).patch(f"{URL}{viagem.id}/", {"usuario": coordenadora.id}, format="json")
        assert response.status_code == 200, response.data
        viagem.refresh_from_db()
        assert viagem.usuario_id == coordenadora.id


# Cada caso monta uma pessoa que o ator da gerência `minha` NÃO pode pôr no campo (ou um id que não existe).
def _formador_de_outra(minha, outra):
    return _pessoa("FORMADOR", outra).id


def _coordenador_de_outra(minha, outra):
    return _pessoa("COORDENADOR", outra).id


def _sem_vinculo(minha, outra):
    return UsuarioFactory().id


def _formador_vencido(minha, outra):
    return _pessoa("FORMADOR", minha, valid_to=_ontem()).id


def _coordenador_vencido(minha, outra):
    return _pessoa("COORDENADOR", minha, valid_to=_ontem()).id


def _formador_so_no_futuro(minha, outra):
    usuario = UsuarioFactory()
    EquipeGerencia.objects.create(gerencia=minha, usuario=usuario, papel="FORMADOR", ativo=True, valid_from=_amanha())
    return usuario.id


def _formador_desligado(minha, outra):
    return _pessoa("FORMADOR", minha, ativo=False).id


def _formador_em_gerencia_inativa(minha, outra):
    return _pessoa("FORMADOR", GerenciaFactory(ativo=False)).id


def _conta_inativa(minha, outra):
    usuario = _pessoa("FORMADOR", minha)
    Usuario.objects.filter(pk=usuario.pk).update(is_active=False)
    return usuario.id


def _coordenador_com_conta_inativa(minha, outra):
    usuario = _pessoa("COORDENADOR", minha)
    Usuario.objects.filter(pk=usuario.pk).update(is_active=False)
    return usuario.id


def _gerente_da_minha(minha, outra):
    return _pessoa("GERENTE", minha).id


def _apoio_da_minha(minha, outra):
    return _pessoa("APOIO", minha).id


def _equipe_da_minha(minha, outra):
    return _pessoa("EQUIPE", minha).id


def _id_que_nao_existe(minha, outra):
    return ID_QUE_NAO_EXISTE


ALVOS_RECUSADOS: dict[str, Callable[[Gerencia, Gerencia], int]] = {
    "formador_de_outra_gerencia": _formador_de_outra,
    "coordenador_de_outra_gerencia": _coordenador_de_outra,
    "sem_vinculo": _sem_vinculo,
    "formador_vinculo_vencido": _formador_vencido,
    "coordenador_vinculo_vencido": _coordenador_vencido,
    "formador_vinculo_futuro": _formador_so_no_futuro,
    "formador_vinculo_desligado": _formador_desligado,
    "formador_em_gerencia_inativa": _formador_em_gerencia_inativa,
    "formador_com_conta_inativa": _conta_inativa,
    "coordenador_com_conta_inativa": _coordenador_com_conta_inativa,
    "gerente_da_gerencia": _gerente_da_minha,
    "apoio_da_gerencia": _apoio_da_minha,
    "equipe_da_gerencia": _equipe_da_minha,
    "id_que_nao_existe": _id_que_nao_existe,
}


class TestAlvoRecusado:
    @pytest.mark.parametrize("caso", ALVOS_RECUSADOS)
    @pytest.mark.parametrize("papel_do_ator", ATORES)
    def test_nao_registra_para_quem_esta_fora_do_alcance(self, papel_do_ator, caso, minha, outra):
        ator = _pessoa(papel_do_ator, minha)
        alvo_id = ALVOS_RECUSADOS[caso](minha, outra)
        response = _cliente(ator).post(URL, _payload(usuario=alvo_id), format="json")
        assert response.status_code == 403, (caso, response.data)
        assert not Deslocamento.objects.filter(usuario_id=alvo_id).exists()

    @pytest.mark.parametrize("papel_do_ator", ATORES)
    def test_resposta_identica_seja_qual_for_o_motivo(self, papel_do_ator, minha, outra):
        """Anti-enumeração: id que não existe, conta inativa, outra gerência e papel errado dão o MESMO 403."""
        ator = _pessoa(papel_do_ator, minha)
        client = _cliente(ator)
        respostas = {
            caso: client.post(URL, _payload(usuario=montar(minha, outra)), format="json")
            for caso, montar in ALVOS_RECUSADOS.items()
        }
        assert {r.status_code for r in respostas.values()} == {403}
        assert len({repr(r.data) for r in respostas.values()}) == 1, {c: r.data for c, r in respostas.items()}

    @pytest.mark.parametrize("caso", ALVOS_RECUSADOS)
    @pytest.mark.parametrize("papel_do_ator", ATORES)
    def test_nao_passa_o_registro_para_quem_esta_fora_do_alcance(self, papel_do_ator, caso, minha, outra):
        ator = _pessoa(papel_do_ator, minha)
        titular = _pessoa("FORMADOR", minha)
        viagem = _viagem_de(titular)
        alvo_id = ALVOS_RECUSADOS[caso](minha, outra)
        response = _cliente(ator).patch(f"{URL}{viagem.id}/", {"usuario": alvo_id}, format="json")
        assert response.status_code == 403, (caso, response.data)
        viagem.refresh_from_db()
        assert viagem.usuario_id == titular.id

    def test_resposta_identica_na_troca_de_titular(self, minha, outra):
        ator = _pessoa("COORDENADOR", minha)
        titular = _pessoa("FORMADOR", minha)
        viagem = _viagem_de(titular)
        client = _cliente(ator)
        respostas = [
            client.patch(f"{URL}{viagem.id}/", {"usuario": montar(minha, outra)}, format="json")
            for montar in ALVOS_RECUSADOS.values()
        ]
        assert {r.status_code for r in respostas} == {403}
        assert len({repr(r.data) for r in respostas}) == 1

    def test_resposta_do_escopado_e_a_do_que_nao_delega(self, minha, outra):
        """O 403 de quem delega para a pessoa errada é o mesmo de quem nem delega (nada vaza entre os dois)."""
        escopada = _pessoa("COORDENADOR", minha)
        formadora = _pessoa("FORMADOR", minha)
        fora = _pessoa("FORMADOR", outra)
        da_escopada = _cliente(escopada).post(URL, _payload(usuario=fora.id), format="json")
        da_formadora = _cliente(formadora).post(URL, _payload(usuario=fora.id), format="json")
        assert (da_escopada.status_code, da_escopada.data) == (da_formadora.status_code, da_formadora.data)

    @pytest.mark.parametrize("papel_do_ator", ATORES)
    def test_nao_edita_nem_apaga_o_do_colega_gerente_ou_apoio_que_ela_ve(self, papel_do_ator, minha):
        """O escopo de leitura entrega o colega; a delegação não: Gerente e Apoio não são alvo."""
        ator = _pessoa(papel_do_ator, minha)
        colegas = [_pessoa("GERENTE", minha), _pessoa("APOIO", minha)]
        client = _cliente(ator)
        for colega in colegas:
            viagem = _viagem_de(colega)
            assert client.get(f"{URL}{viagem.id}/").status_code == 200
            assert client.patch(f"{URL}{viagem.id}/", {"destino": "Crato"}, format="json").status_code == 403
            assert client.delete(f"{URL}{viagem.id}/").status_code == 403
            viagem.refresh_from_db()
            assert viagem.destino == "Sobral"

    @pytest.mark.parametrize("papel_do_ator", ATORES)
    def test_conta_inativa_nao_tem_o_registro_editado_nem_apagado_pela_gerencia(self, papel_do_ator, minha):
        """Conta desativada sai do alcance da gerência: o registro antigo dela fica visível, sem editar nem apagar."""
        ator = _pessoa(papel_do_ator, minha)
        ex_formador = _pessoa("FORMADOR", minha)
        viagem = _viagem_de(ex_formador)
        Usuario.objects.filter(pk=ex_formador.pk).update(is_active=False)
        client = _cliente(ator)

        linhas = {d["id"]: d["pode_editar"] for d in client.get(URL).data["results"]}
        assert linhas == {viagem.id: False}
        assert client.patch(f"{URL}{viagem.id}/", {"destino": "Crato"}, format="json").status_code == 403
        assert client.delete(f"{URL}{viagem.id}/").status_code == 403
        assert Deslocamento.objects.filter(pk=viagem.id, destino="Sobral").exists()


class TestQuemNaoDelega:
    def test_formador_comum_leva_403_para_qualquer_id_inclusive_o_que_nao_existe(self, minha):
        formador = _pessoa("FORMADOR", minha)
        colega = _pessoa("FORMADOR", minha)
        client = _cliente(formador)
        existente = client.post(URL, _payload(usuario=colega.id), format="json")
        inexistente = client.post(URL, _payload(usuario=ID_QUE_NAO_EXISTE), format="json")
        assert existente.status_code == inexistente.status_code == 403
        assert existente.data == inexistente.data

    def test_403_vem_antes_da_validacao_do_corpo(self, minha):
        """Corpo inválido + alvo que ele não delega: 403, não a lista de erros do serializer."""
        formador = _pessoa("FORMADOR", minha)
        outra_pessoa = _pessoa("FORMADOR", minha)
        response = _cliente(formador).post(URL, {"usuario": outra_pessoa.id, "origem": ""}, format="json")
        assert response.status_code == 403

    @pytest.mark.parametrize("valor", ["abc", [1], {"id": 1}, None, ""])
    def test_valor_de_usuario_mal_formado_nao_estoura(self, valor, minha):
        """Mal formado não é consulta de existência: o serializer responde (400 ou o campo é ignorado), nunca 500."""
        ator = _pessoa("COORDENADOR", minha)
        response = _cliente(ator).post(URL, _payload(usuario=valor), format="json")
        assert response.status_code in (201, 400), response.data

    @pytest.mark.parametrize("valor", [True, 10**30])
    def test_booleano_e_inteiro_enorme_em_usuario_nao_estouram(self, valor, minha):
        ator = _pessoa("COORDENADOR", minha)
        response = _cliente(ator).post(URL, _payload(usuario=valor), format="json")
        assert response.status_code in (400, 403), response.data

    @pytest.mark.parametrize("situacao", ["vencido", "futuro", "desligado", "gerencia_inativa"])
    @pytest.mark.parametrize("papel_do_ator", ATORES)
    def test_ator_sem_papel_vigente_nao_delega(self, papel_do_ator, situacao):
        gerencia = GerenciaFactory(ativo=situacao != "gerencia_inativa")
        extra: dict[str, Any] = {
            "vencido": {"valid_to": _ontem()},
            "futuro": {},
            "desligado": {"ativo": False},
            "gerencia_inativa": {},
        }[situacao]
        if situacao == "futuro":
            ator = UsuarioFactory()
            EquipeGerencia.objects.create(
                gerencia=gerencia, usuario=ator, papel=papel_do_ator, ativo=True, valid_from=_amanha()
            )
        else:
            ator = _pessoa(papel_do_ator, gerencia, **extra)
        alvo = _pessoa("FORMADOR", gerencia)
        client = _cliente(ator)
        assert client.post(URL, _payload(usuario=alvo.id), format="json").status_code == 403
        assert client.get(ALVOS_URL).data == []
        viagem = _viagem_de(alvo)
        assert client.patch(f"{URL}{viagem.id}/", {"destino": "Crato"}, format="json").status_code in (403, 404)
        assert client.delete(f"{URL}{viagem.id}/").status_code in (403, 404)
        assert Deslocamento.objects.filter(pk=viagem.id, destino="Sobral").exists()


def _do_controle() -> Usuario:
    """Controle pelo pacote do perfil da gerência (vínculo EQUIPE na gerência de perfil CONTROLE), sem grupo."""
    controle, _ = Gerencia.objects.get_or_create(nome="CONTROLE", defaults={"nome_setor": "Controle"})
    com_perfil(controle, Gerencia.Perfil.CONTROLE)
    return _pessoa("EQUIPE", controle)


def _do_dat() -> Usuario:
    usuario = UsuarioFactory()
    com_pacote_do_dat(usuario)
    return usuario


class TestQuemSegueParaQualquerPessoa:
    @pytest.mark.parametrize("quem", ["superusuario", "controle", "dat"])
    @pytest.mark.parametrize("papel_do_alvo", ALVOS)
    def test_registra_edita_e_apaga_em_qualquer_gerencia(self, quem, papel_do_alvo, outra):
        ator = {
            "superusuario": lambda: UsuarioFactory(superuser=True),
            "controle": _do_controle,
            "dat": _do_dat,
        }[quem]()
        alvo = _pessoa(papel_do_alvo, outra)
        client = _cliente(ator)
        criado = client.post(URL, _payload(usuario=alvo.id), format="json")
        assert criado.status_code == 201, criado.data
        assert client.patch(f"{URL}{criado.data['id']}/", {"destino": "Crato"}, format="json").status_code == 200
        assert client.delete(f"{URL}{criado.data['id']}/").status_code == 204


# ----------------------------------------------------------------------------
# Seletor: GET /api/deslocamentos/alvos/?papel=
# ----------------------------------------------------------------------------


def _ids(response) -> list[int]:
    assert response.status_code == 200, response.data
    return [item["id"] for item in response.data]


class TestAlvos:
    @pytest.mark.parametrize("papel_do_ator", ATORES)
    def test_so_o_escopo_dela_sem_o_proprio_ator(self, papel_do_ator, minha, outra):
        ator = _pessoa(papel_do_ator, minha, nome="Ator")
        formador = _pessoa("FORMADOR", minha, nome="Bia")
        coordenadora = _pessoa("COORDENADOR", minha, nome="Caio")
        _pessoa("GERENTE", minha)
        _pessoa("APOIO", minha)
        _pessoa("EQUIPE", minha)
        _pessoa("FORMADOR", outra)
        _pessoa("COORDENADOR", outra)
        _pessoa("FORMADOR", minha, valid_to=_ontem())
        _pessoa("COORDENADOR", minha, ativo=False)
        _conta_inativa(minha, outra)
        _coordenador_com_conta_inativa(minha, outra)
        _formador_em_gerencia_inativa(minha, outra)
        client = _cliente(ator)

        assert _ids(client.get(ALVOS_URL)) == [formador.id]  # sem parâmetro: o contrato de antes (formadores)
        assert _ids(client.get(ALVOS_URL, {"papel": "formador"})) == [formador.id]
        assert _ids(client.get(ALVOS_URL, {"papel": "coordenador"})) == [coordenadora.id]

    def test_coordenador_nao_aparece_na_propria_lista(self, minha):
        ator = _pessoa("COORDENADOR", minha)
        outra_coordenadora = _pessoa("COORDENADOR", minha)
        ids = _ids(_cliente(ator).get(ALVOS_URL, {"papel": "coordenador"}))
        assert ids == [outra_coordenadora.id]
        assert ator.id not in ids

    def test_quem_tem_o_mesmo_papel_nas_duas_listas_aparece_nas_duas(self, minha):
        gerente = _pessoa("GERENTE", minha)
        os_dois = _pessoa("FORMADOR", minha)
        EquipeGerencia.objects.create(
            gerencia=minha, usuario=os_dois, papel="COORDENADOR", ativo=True, valid_from=_ontem()
        )
        client = _cliente(gerente)
        assert _ids(client.get(ALVOS_URL, {"papel": "formador"})) == [os_dois.id]
        assert _ids(client.get(ALVOS_URL, {"papel": "coordenador"})) == [os_dois.id]

    def test_so_id_e_nome_na_resposta(self, minha):
        ator = _pessoa("APOIO", minha)
        _pessoa("COORDENADOR", minha)
        response = _cliente(ator).get(ALVOS_URL, {"papel": "coordenador"})
        assert response.data
        assert all(set(item) == {"id", "first_name", "last_name"} for item in response.data)

    def test_papel_desconhecido_e_400(self, minha):
        ator = _pessoa("COORDENADOR", minha)
        assert _cliente(ator).get(ALVOS_URL, {"papel": "gerente"}).status_code == 400

    @pytest.mark.parametrize("papel", ["formador", "coordenador"])
    def test_quem_nao_delega_recebe_lista_vazia(self, papel, minha):
        formadora = _pessoa("FORMADOR", minha)
        _pessoa("COORDENADOR", minha)
        _pessoa("FORMADOR", minha)
        response = _cliente(formadora).get(ALVOS_URL, {"papel": papel})
        assert response.status_code == 200
        assert response.data == []

    @pytest.mark.parametrize("quem", ["superusuario", "controle"])
    def test_quem_delega_para_qualquer_um_ve_os_coordenadores_de_todas_as_gerencias(self, quem, minha, outra):
        ator = UsuarioFactory(superuser=True) if quem == "superusuario" else _do_controle()
        # o ator também é coordenador numa gerência: ainda assim não aparece na própria lista
        EquipeGerencia.objects.create(
            gerencia=minha, usuario=ator, papel="COORDENADOR", ativo=True, valid_from=_ontem()
        )
        daqui = _pessoa("COORDENADOR", minha)
        de_la = _pessoa("COORDENADOR", outra)
        _pessoa("COORDENADOR", outra, valid_to=_ontem())
        _coordenador_com_conta_inativa(minha, outra)
        _pessoa("FORMADOR", outra)
        ids = _ids(_cliente(ator).get(ALVOS_URL, {"papel": "coordenador"}))
        assert {daqui.id, de_la.id} <= set(ids)
        assert ator.id not in ids
        assert len(ids) == len(set(ids))
        nomes_de_formador = _ids(_cliente(ator).get(ALVOS_URL, {"papel": "formador"}))
        assert ator.id not in nomes_de_formador
