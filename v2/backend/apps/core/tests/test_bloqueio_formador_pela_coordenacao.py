"""
Bloqueio de agenda de outra pessoa pela coordenação (decisões do Projeto, 17/12/2026 e 21/12/2026).

GERENTE, COORDENADOR e APOIO vigentes de uma gerência criam, editam e apagam bloqueio de agenda de quem tem
vínculo FORMADOR ou COORDENADOR vigente numa gerência onde eles atuam, e só nela. Equipe não entra (nem o
Formador comum); a própria pessoa segue gerindo o próprio bloqueio; Controle, DAT e superusuário seguem como antes
(qualquer pessoa com um desses dois papéis). Em 17/12 eram só GERENTE e COORDENADOR, só para o formador; em 21/12 o
Projeto abriu para o APOIO e para o coordenador como alvo.

Bloqueio é barreira dura no motor de disponibilidade (RD-02/RD-03, sem override): criar barra a pessoa, apagar
libera. O alvo fora do alcance responde igual a "não existe" (403 no create, 404 no PATCH/DELETE).
Os asserts comparam identidade (ids), não só contagem.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportGeneralTypeIssues=false

from __future__ import annotations

import json
from datetime import UTC, date, datetime, timedelta
from itertools import count, product
from typing import Any
from unittest.mock import patch
from zoneinfo import ZoneInfo

from django.utils import timezone
from rest_framework.test import APIClient

import pytest

from apps.core.models import AuditLog, AvailabilityBlock, Gerencia, Usuario
from apps.core.rbac.policies import user_can_delegate_availability_block
from apps.core.services.availability_service import check_conflicts_uncached
from apps.core.services.solicitacao_availability import check_solicitacao_availability
from apps.core.tests.factories import GerenciaFactory, SolicitacaoFactory, UsuarioFactory, com_papel

pytestmark = pytest.mark.django_db

URL = "/api/availability-blocks/"
_SEQ = count(1)


def _cliente(usuario: Usuario) -> APIClient:
    client = APIClient()
    client.force_authenticate(usuario)
    return client


def _pessoa(papel: str, gerencia: Gerencia, **vinculo: Any) -> Usuario:
    """Usuário com o papel `papel` vigente na `gerencia`. APOIO precisa de um coordenador supervisor (cria um
    COORDENADOR da mesma gerência, que também entra no alcance; passe `coordenador_supervisor` para escolher)."""
    usuario = UsuarioFactory(first_name=papel.title(), last_name=f"Teste{next(_SEQ)}")
    if papel == "APOIO" and "coordenador_supervisor" not in vinculo:
        vinculo["coordenador_supervisor"] = _pessoa("COORDENADOR", gerencia)
    com_papel(usuario, papel, gerencia, **vinculo)
    return usuario


def _janela(dias: int = 5, horas: int = 4) -> tuple[Any, Any]:
    inicio = timezone.now() + timedelta(days=dias)
    return inicio, inicio + timedelta(hours=horas)


def _payload(alvo_id: int | None, dias: int = 5) -> dict[str, Any]:
    inicio, fim = _janela(dias)
    dados: dict[str, Any] = {"tipo": "T", "inicio": inicio.isoformat(), "fim": fim.isoformat(), "motivo": "Teste"}
    if alvo_id is not None:
        dados["usuario_id"] = alvo_id
    return dados


def _bloqueio(dono: Usuario, dias: int = 5, **extra: Any) -> AvailabilityBlock:
    inicio, fim = _janela(dias)
    return AvailabilityBlock.objects.create(usuario=dono, tipo="T", inicio=inicio, fim=fim, motivo="Do dono", **extra)


# Três jeitos de o vínculo não valer hoje (`EquipeGerencia.vigentes_em`): venceu, ainda não começou, foi desligado.
FORA_DE_VIGENCIA = ["vencido", "futuro", "desligado"]


def _fora_de_vigencia(jeito: str) -> dict[str, Any]:
    hoje = timezone.localdate()
    return {
        "vencido": {"valid_to": hoje - timedelta(days=1)},
        "futuro": {"valid_from": hoje + timedelta(days=1)},
        "desligado": {"ativo": False},
    }[jeito]


def _codigos(ator: Usuario, alvo: Usuario) -> tuple[int, int, int]:
    """(criar, editar, apagar): o que `ator` recebe ao tentar os três em cima da agenda de `alvo`."""
    cliente = _cliente(ator)
    bloco = _bloqueio(alvo)
    return (
        cliente.post(URL, _payload(alvo.id), format="json").status_code,
        cliente.patch(f"{URL}{bloco.id}/", {"motivo": "Ajustado"}, format="json").status_code,
        cliente.delete(f"{URL}{bloco.id}/").status_code,
    )


RECUSADO = (403, 404, 404)  # criar recusa com 403; editar e apagar respondem "não existe" (404)
ACEITO = (201, 200, 204)


def _com_papel_em_outra(pessoa: Usuario, papel: str, gerencia: Gerencia) -> None:
    """Dá a `pessoa` o mesmo papel, vigente, numa segunda gerência (o APOIO leva o seu coordenador supervisor)."""
    extra = {"coordenador_supervisor": _pessoa("COORDENADOR", gerencia)} if papel == "APOIO" else {}
    com_papel(pessoa, papel, gerencia, **extra)


@pytest.fixture
def gerencia() -> Gerencia:
    return GerenciaFactory()


@pytest.fixture
def outra_gerencia() -> Gerencia:
    return GerenciaFactory()


@pytest.fixture
def coordenadora(gerencia) -> Usuario:
    return _pessoa("COORDENADOR", gerencia)


@pytest.fixture
def gerente(gerencia) -> Usuario:
    return _pessoa("GERENTE", gerencia)


@pytest.fixture
def formador(gerencia) -> Usuario:
    return _pessoa("FORMADOR", gerencia)


@pytest.fixture
def formador_de_outra(outra_gerencia) -> Usuario:
    return _pessoa("FORMADOR", outra_gerencia)


@pytest.fixture
def apoio(gerencia) -> Usuario:
    return _pessoa("APOIO", gerencia)


def _barra(formador: Usuario, bloco: AvailabilityBlock) -> bool:
    """O motor de disponibilidade barra o formador na janela do bloco, pelo bloco e por nenhum outro."""
    resultado = check_conflicts_uncached(usuario=formador, inicio=bloco.inicio, fim=bloco.fim)
    return not resultado.ok and [c.ref_id for c in resultado.conflicts] == [bloco.id]


class TestCriar:
    @pytest.mark.parametrize("quem", ["coordenadora", "gerente"])
    def test_cria_bloqueio_do_formador_da_propria_gerencia_e_o_motor_barra(self, quem, formador, request):
        ator = request.getfixturevalue(quem)
        inicio, fim = _janela()
        assert check_conflicts_uncached(usuario=formador, inicio=inicio, fim=fim).ok  # antes: livre

        resposta = _cliente(ator).post(URL, _payload(formador.id), format="json")

        assert resposta.status_code == 201, resposta.data
        bloco = AvailabilityBlock.objects.get(pk=resposta.data["id"])
        assert bloco.usuario_id == formador.id
        assert bloco.created_by_id == ator.id
        assert bloco.status == "aprovado"
        assert _barra(formador, bloco)

    def test_formador_sem_bloqueio_segue_livre(self, coordenadora, formador, gerencia):
        outro_formador = _pessoa("FORMADOR", gerencia)
        resposta = _cliente(coordenadora).post(URL, _payload(formador.id), format="json")
        assert resposta.status_code == 201, resposta.data
        bloco = AvailabilityBlock.objects.get(pk=resposta.data["id"])
        assert check_conflicts_uncached(usuario=outro_formador, inicio=bloco.inicio, fim=bloco.fim).ok

    def test_sem_escolha_e_a_propria_agenda_como_antes(self, coordenadora):
        resposta = _cliente(coordenadora).post(URL, _payload(None), format="json")
        assert resposta.status_code == 201, resposta.data
        bloco = AvailabilityBlock.objects.get(pk=resposta.data["id"])
        assert (bloco.usuario_id, bloco.created_by_id) == (coordenadora.id, coordenadora.id)

    def test_grava_no_audit_log_quem_fez_e_em_nome_de_quem(self, coordenadora, formador):
        resposta = _cliente(coordenadora).post(URL, _payload(formador.id), format="json")
        assert resposta.status_code == 201, resposta.data
        log = AuditLog.objects.get(action=AuditLog.Action.DELEGATE_BLOCK_CREATE)
        assert log.usuario_id == coordenadora.id
        assert log.details["delegated"] is True
        assert log.details["delegate_user_id"] == coordenadora.id
        assert log.details["target_formador_id"] == formador.id
        assert log.details["block_id"] == resposta.data["id"]

    def test_recusa_formador_de_outra_gerencia(self, coordenadora, formador_de_outra):
        resposta = _cliente(coordenadora).post(URL, _payload(formador_de_outra.id), format="json")
        assert resposta.status_code == 403
        assert not AvailabilityBlock.objects.filter(usuario=formador_de_outra).exists()

    def test_recusa_igual_para_inexistente_e_fora_do_alcance(self, coordenadora, formador_de_outra):
        """Anti-enumeração: quem pergunta não distingue "não existe" de "é de outra gerência"."""
        respostas = [
            _cliente(coordenadora).post(URL, _payload(alvo), format="json") for alvo in (99999999, formador_de_outra.id)
        ]
        assert [r.status_code for r in respostas] == [403, 403]
        assert respostas[0].data == respostas[1].data
        assert AvailabilityBlock.objects.count() == 0

    def test_formador_inativo_da_propria_gerencia_nao_recebe_bloqueio_novo(self, coordenadora, formador):
        """Conta desativada está fora do alcance da coordenação: a regra recusa (403), como no editar e no apagar."""
        formador.is_active = False
        formador.save()
        resposta = _cliente(coordenadora).post(URL, _payload(formador.id), format="json")
        assert resposta.status_code == 403
        assert AvailabilityBlock.objects.count() == 0

    def test_recusa_gerente_que_nao_e_formador_nem_coordenador(self, coordenadora, gerencia):
        """Desde 21/12 o colega COORDENADOR é alvo (ver `TestApoioECoordenadorDecisaoDe21Dez`); o GERENTE puro não."""
        gerente = _pessoa("GERENTE", gerencia)
        assert _cliente(coordenadora).post(URL, _payload(gerente.id), format="json").status_code == 403
        assert AvailabilityBlock.objects.count() == 0

    @pytest.mark.parametrize("papel", ["EQUIPE", "FORMADOR"])
    def test_recusa_equipe_e_outro_formador(self, papel, gerencia, formador):
        ator = _pessoa(papel, gerencia)
        assert _cliente(ator).post(URL, _payload(formador.id), format="json").status_code == 403
        assert not AvailabilityBlock.objects.filter(usuario=formador).exists()

    @pytest.mark.parametrize("fora", FORA_DE_VIGENCIA)
    def test_recusa_quando_o_vinculo_da_coordenadora_nao_vale_hoje(self, fora, gerencia, formador):
        fora_do_cargo = _pessoa("COORDENADOR", gerencia, **_fora_de_vigencia(fora))
        assert _cliente(fora_do_cargo).post(URL, _payload(formador.id), format="json").status_code == 403
        assert not AvailabilityBlock.objects.filter(usuario=formador).exists()

    @pytest.mark.parametrize("fora", FORA_DE_VIGENCIA)
    def test_recusa_quando_o_vinculo_do_formador_nao_vale_hoje(self, fora, coordenadora, gerencia):
        """403 exato, e não o 400 do `perform_create` (que também revalida o alvo): a policy é que recusa."""
        ex_formador = _pessoa("FORMADOR", gerencia, **_fora_de_vigencia(fora))
        assert _cliente(coordenadora).post(URL, _payload(ex_formador.id), format="json").status_code == 403
        assert not AvailabilityBlock.objects.filter(usuario=ex_formador).exists()

    def test_recusa_gerencia_inativa(self, coordenadora, gerencia, formador):
        gerencia.ativo = False
        gerencia.save()
        assert _cliente(coordenadora).post(URL, _payload(formador.id), format="json").status_code == 403

    def test_formador_com_vinculo_na_outra_gerencia_tambem_conta_na_dela(self, coordenadora, formador, outra_gerencia):
        com_papel(formador, "FORMADOR", outra_gerencia)  # atua nas duas: a da coordenadora basta
        assert _cliente(coordenadora).post(URL, _payload(formador.id), format="json").status_code == 201


class TestEditarEApagar:
    @pytest.mark.parametrize("quem", ["coordenadora", "gerente"])
    def test_edita_bloqueio_que_o_formador_fez_e_audita(self, quem, formador, request):
        ator = request.getfixturevalue(quem)
        bloco = _bloqueio(formador, created_by=formador)

        resposta = _cliente(ator).patch(f"{URL}{bloco.id}/", {"motivo": "Ajustado"}, format="json")

        assert resposta.status_code == 200, resposta.data
        bloco.refresh_from_db()
        assert (bloco.motivo, bloco.usuario_id) == ("Ajustado", formador.id)
        log = AuditLog.objects.get(action=AuditLog.Action.DELEGATE_BLOCK_UPDATE)
        assert log.usuario_id == ator.id
        assert log.details["delegated"] is True
        assert log.details["target_user_id"] == formador.id
        assert log.details["block_id"] == bloco.id

    def test_apagar_libera_o_formador_e_audita(self, coordenadora, formador):
        bloco = _bloqueio(formador)
        janela = (bloco.inicio, bloco.fim)
        assert _barra(formador, bloco)

        resposta = _cliente(coordenadora).delete(f"{URL}{bloco.id}/")

        assert resposta.status_code == 204
        assert not AvailabilityBlock.objects.filter(pk=bloco.pk).exists()
        assert check_conflicts_uncached(usuario=formador, inicio=janela[0], fim=janela[1]).ok
        log = AuditLog.objects.get(action=AuditLog.Action.DELEGATE_BLOCK_DELETE)
        assert log.usuario_id == coordenadora.id
        assert log.details["delegated"] is True
        assert log.details["target_user_id"] == formador.id

    def test_nao_mexe_em_bloqueio_de_formador_de_outra_gerencia(self, coordenadora, formador_de_outra):
        bloco = _bloqueio(formador_de_outra)
        cliente = _cliente(coordenadora)
        assert cliente.patch(f"{URL}{bloco.id}/", {"motivo": "Invasão"}, format="json").status_code == 404
        assert cliente.delete(f"{URL}{bloco.id}/").status_code == 404
        bloco.refresh_from_db()
        assert bloco.motivo == "Do dono"
        assert not AuditLog.objects.filter(action__startswith="DELEGATE_BLOCK").exists()

    def test_nao_mexe_em_bloqueio_de_gerente_que_nao_e_formador_nem_coordenador(self, coordenadora, gerencia):
        gerente = _pessoa("GERENTE", gerencia)
        bloco = _bloqueio(gerente)
        cliente = _cliente(coordenadora)
        assert cliente.patch(f"{URL}{bloco.id}/", {"motivo": "Invasão"}, format="json").status_code == 404
        assert cliente.delete(f"{URL}{bloco.id}/").status_code == 404
        assert AvailabilityBlock.objects.filter(pk=bloco.pk, motivo="Do dono").exists()

    def test_equipe_nao_mexe_em_bloqueio_de_formador(self, gerencia, formador):
        ator = _pessoa("EQUIPE", gerencia)
        bloco = _bloqueio(formador)
        cliente = _cliente(ator)
        assert cliente.patch(f"{URL}{bloco.id}/", {"motivo": "Invasão"}, format="json").status_code == 404
        assert cliente.delete(f"{URL}{bloco.id}/").status_code == 404
        assert AvailabilityBlock.objects.filter(pk=bloco.pk, motivo="Do dono").exists()

    @pytest.mark.parametrize("quem", ["coordenadora", "gerente"])
    def test_formador_inativo_nao_tem_bloqueio_editado_nem_apagado_pela_coordenacao(self, quem, formador, request):
        """Alinhado ao criar: conta desativada fica fora do alcance (404, nem a existência aparece)."""
        ator = request.getfixturevalue(quem)
        bloco = _bloqueio(formador)
        formador.is_active = False
        formador.save()

        cliente = _cliente(ator)
        assert cliente.patch(f"{URL}{bloco.id}/", {"motivo": "Invasão"}, format="json").status_code == 404
        assert cliente.delete(f"{URL}{bloco.id}/").status_code == 404
        assert AvailabilityBlock.objects.filter(pk=bloco.pk, motivo="Do dono").exists()
        assert not AuditLog.objects.filter(action__startswith="DELEGATE_BLOCK").exists()

    def test_formador_inativo_segue_com_a_regra_de_antes_para_superusuario(self, formador):
        """A regra dos outros papéis não muda: o superusuário ainda apaga o bloqueio de conta desativada."""
        bloco = _bloqueio(formador)
        formador.is_active = False
        formador.save()
        assert _cliente(UsuarioFactory(superuser=True)).delete(f"{URL}{bloco.id}/").status_code == 204

    @pytest.mark.parametrize("fora", FORA_DE_VIGENCIA)
    def test_vinculo_da_coordenadora_que_nao_vale_hoje_perde_o_acesso(self, fora, gerencia, formador):
        fora_do_cargo = _pessoa("COORDENADOR", gerencia, **_fora_de_vigencia(fora))
        bloco = _bloqueio(formador)
        cliente = _cliente(fora_do_cargo)
        assert cliente.patch(f"{URL}{bloco.id}/", {"motivo": "Invasão"}, format="json").status_code == 404
        assert cliente.delete(f"{URL}{bloco.id}/").status_code == 404
        assert AvailabilityBlock.objects.filter(pk=bloco.pk, motivo="Do dono").exists()
        assert not AuditLog.objects.filter(action__startswith="DELEGATE_BLOCK").exists()

    @pytest.mark.parametrize("fora", FORA_DE_VIGENCIA)
    def test_vinculo_do_formador_que_nao_vale_hoje_tira_o_bloqueio_do_alcance(self, fora, coordenadora, gerencia):
        """Sem o `perform_create` por trás: o PATCH e o DELETE só têm a policy, então a mutação aparece aqui."""
        ex_formador = _pessoa("FORMADOR", gerencia, **_fora_de_vigencia(fora))
        bloco = _bloqueio(ex_formador)
        cliente = _cliente(coordenadora)
        assert cliente.patch(f"{URL}{bloco.id}/", {"motivo": "Invasão"}, format="json").status_code == 404
        assert cliente.delete(f"{URL}{bloco.id}/").status_code == 404
        assert AvailabilityBlock.objects.filter(pk=bloco.pk, motivo="Do dono").exists()
        assert not AuditLog.objects.filter(action__startswith="DELEGATE_BLOCK").exists()

    def test_edicao_nao_passa_o_bloqueio_para_formador_de_outra_gerencia(
        self, coordenadora, formador, formador_de_outra
    ):
        bloco = _bloqueio(formador)
        resposta = _cliente(coordenadora).patch(
            f"{URL}{bloco.id}/", {"usuario_id": formador_de_outra.id}, format="json"
        )
        assert resposta.status_code == 403
        bloco.refresh_from_db()
        assert bloco.usuario_id == formador.id

    def test_o_proprio_bloqueio_segue_livre_e_sem_auditoria_de_delegacao(self, coordenadora):
        bloco = _bloqueio(coordenadora)
        assert _cliente(coordenadora).patch(f"{URL}{bloco.id}/", {"motivo": "Meu"}, format="json").status_code == 200
        assert _cliente(coordenadora).delete(f"{URL}{bloco.id}/").status_code == 204
        assert not AuditLog.objects.filter(action__startswith="DELEGATE_BLOCK").exists()

    def test_formador_continua_so_com_o_proprio(self, formador, gerencia):
        colega = _pessoa("FORMADOR", gerencia)
        bloco = _bloqueio(colega)
        assert _cliente(formador).delete(f"{URL}{bloco.id}/").status_code == 404


class TestAlvosELista:
    def test_alvos_da_coordenadora_sao_so_os_formadores_da_gerencia_dela(
        self, coordenadora, gerente, formador, formador_de_outra, gerencia
    ):
        outro = _pessoa("FORMADOR", gerencia)
        inativo = _pessoa("FORMADOR", gerencia)
        inativo.is_active = False
        inativo.save()
        for fora in FORA_DE_VIGENCIA:
            _pessoa("FORMADOR", gerencia, **_fora_de_vigencia(fora))
        _pessoa("COORDENADOR", gerencia)
        _pessoa("APOIO", gerencia)

        resposta = _cliente(coordenadora).get(f"{URL}alvos/")

        assert resposta.status_code == 200
        assert {item["id"] for item in resposta.data} == {formador.id, outro.id}
        assert set(resposta.data[0]) == {"id", "first_name", "last_name"}  # sem e-mail nem login

    @pytest.mark.parametrize("papel", ["EQUIPE", "FORMADOR"])
    @pytest.mark.parametrize("pedido", [{}, {"papel": "COORDENADOR"}])
    def test_quem_nao_delega_recebe_lista_vazia(self, papel, pedido, gerencia, formador):
        assert _cliente(_pessoa(papel, gerencia)).get(f"{URL}alvos/", pedido).data == []

    @pytest.mark.parametrize("papel", ["FORMADOR", "COORDENADOR"])
    def test_todo_alvo_listado_aceita_o_post(self, papel, coordenadora, gerente, formador, gerencia, outra_gerencia):
        _pessoa("FORMADOR", gerencia)
        _pessoa("FORMADOR", outra_gerencia)
        _pessoa("COORDENADOR", outra_gerencia)
        apoio = _pessoa("APOIO", gerencia)
        superusuario = UsuarioFactory(superuser=True)
        for ator in (coordenadora, gerente, apoio, superusuario):
            alvos = _cliente(ator).get(f"{URL}alvos/", {"papel": papel}).data
            assert alvos, (ator, papel)
            for alvo in alvos:
                resposta = _cliente(ator).post(URL, _payload(alvo["id"]), format="json")
                assert resposta.status_code == 201, (ator, alvo, resposta.data)

    def test_alvos_sem_papel_sao_so_formadores(self, coordenadora, formador):
        ids = {item["id"] for item in _cliente(UsuarioFactory(superuser=True)).get(f"{URL}alvos/").data}
        assert formador.id in ids
        assert coordenadora.id not in ids

    def test_lista_filtra_pela_pessoa_escolhida_e_mostra_de_quem_e_quem_criou(self, coordenadora, formador, gerencia):
        outro = _pessoa("FORMADOR", gerencia)
        feito_pela_coordenadora = _bloqueio(formador, created_by=coordenadora)
        feito_pelo_formador = _bloqueio(formador, dias=9, created_by=formador)
        de_outro = _bloqueio(outro, dias=7, created_by=outro)

        resposta = _cliente(coordenadora).get(URL, {"usuario_id": formador.id})

        itens = {item["id"]: item for item in resposta.data["results"]}
        assert set(itens) == {feito_pela_coordenadora.id, feito_pelo_formador.id}
        assert de_outro.id not in itens
        assert itens[feito_pela_coordenadora.id]["usuario_nome"] == str(formador)
        assert itens[feito_pela_coordenadora.id]["created_by_nome"] == str(coordenadora)
        assert itens[feito_pelo_formador.id]["created_by_nome"] == str(formador)

    def test_filtro_nao_alarga_o_alcance(self, formador, formador_de_outra):
        _bloqueio(formador_de_outra)
        resposta = _cliente(formador).get(URL, {"usuario_id": formador_de_outra.id})
        assert resposta.data["results"] == []

    @pytest.mark.parametrize("valor", ["abc", "1.5", "-1", "\u00b2", "99999999999999999999999"])
    def test_filtro_com_valor_invalido_ou_enorme_volta_vazio_sem_erro(self, valor, formador):
        _bloqueio(formador)
        resposta = _cliente(formador).get(URL, {"usuario_id": valor})
        assert resposta.status_code == 200
        assert resposta.data["results"] == []

    def test_bloqueio_antigo_sem_created_by_sai_sem_nome(self, formador):
        bloco = _bloqueio(formador)  # registro antigo: created_by NULL
        resposta = _cliente(formador).get(f"{URL}{bloco.id}/")
        assert resposta.data["created_by_nome"] == ""


class TestMedicaoDoQueOSaveAcrescenta:
    """Quantos pares (quem age, de quem) passam a poder escrever bloqueio, só por contagem.

    Cenário fictício, por gerência (são duas): 1 gerente, 2 coordenadoras, 1 apoio, 1 equipe, 2 formadores
    ativos e vigentes, 1 formador com vínculo vencido, 1 formador inativo, 1 coordenadora com vínculo vencido e
    1 coordenadora inativa. A diferença entre o gate novo e o antigo (sem alvo) tem de ser exatamente
    (GERENTE, COORDENADOR ou APOIO da gerência) x (formador ou coordenador ativo e vigente da MESMA gerência),
    sem o par (x, x): nada de Equipe, vínculo vencido, conta desativada nem de outra gerência, e o GERENTE só
    é alvo se também for formador ou coordenador.
    """

    def test_o_save_acrescenta_so_gerente_coordenador_e_apoio_x_formador_e_coordenador_da_mesma_gerencia(self):
        ontem = timezone.localdate() - timedelta(days=1)
        pessoas: list[Usuario] = []
        esperado: set[tuple[int, int]] = set()
        for g in (GerenciaFactory(), GerenciaFactory()):
            gerente, coord1, coord2 = _pessoa("GERENTE", g), _pessoa("COORDENADOR", g), _pessoa("COORDENADOR", g)
            apoio = _pessoa("APOIO", g, coordenador_supervisor=coord1)
            formadores = [_pessoa("FORMADOR", g), _pessoa("FORMADOR", g)]
            inativo = _pessoa("FORMADOR", g)
            inativo.is_active = False
            inativo.save()
            coord_inativa = _pessoa("COORDENADOR", g)
            coord_inativa.is_active = False
            coord_inativa.save()
            decisores = [gerente, coord1, coord2, apoio]
            alvos = formadores + [coord1, coord2]
            fora = [_pessoa("EQUIPE", g), _pessoa("FORMADOR", g, valid_to=ontem), inativo]
            fora += [_pessoa("COORDENADOR", g, valid_to=ontem), coord_inativa]
            pessoas += decisores + formadores + fora
            esperado |= {(d.id, a.id) for d, a in product(decisores, alvos) if d.id != a.id}

        antes = {(a.id, b.id) for a, b in product(pessoas, pessoas) if user_can_delegate_availability_block(a)}
        # Quem age tem de poder entrar (`is_active`: conta desativada não autentica). Sem filtro de `is_active`
        # no alvo de propósito: a conta desativada tem de ficar fora pela própria regra.
        depois = {
            (a.id, b.id)
            for a, b in product(pessoas, pessoas)
            if a.id != b.id and a.is_active and user_can_delegate_availability_block(a, b)
        }

        assert antes == set()  # sem alvo, ninguém desse cenário delegava (o gate de antes)
        assert depois == esperado
        # 2 gerências x 4 decisores x 4 alvos (2 formadores + 2 coordenadoras) - 2 pares (x, x) das coordenadoras
        assert len(depois) == 2 * (4 * 4 - 2)


class TestPessoaComDoisPapeisNaMesmaGerencia:
    """Consequência aceita da regra literal (decisão do Projeto, 17/12/2026).

    Quem é COORDENADOR ou GERENTE e também FORMADOR vigente na mesma gerência é formador dali, então entra no
    alcance de qualquer gerente ou coordenadora da gerência (a colega inclusive). Não ganha nada além do que já
    tinha sobre a própria agenda, que sempre foi livre, e fora da gerência ninguém a alcança.
    """

    @pytest.mark.parametrize("papel", ["COORDENADOR", "GERENTE"])
    def test_colega_cria_edita_e_apaga_bloqueio_de_quem_tambem_e_formador(self, papel, coordenadora, gerencia):
        dupla = _pessoa(papel, gerencia)
        com_papel(dupla, "FORMADOR", gerencia)
        cliente = _cliente(coordenadora)

        assert dupla.id in {item["id"] for item in cliente.get(f"{URL}alvos/").data}
        criado = cliente.post(URL, _payload(dupla.id), format="json")
        assert criado.status_code == 201, criado.data
        bloco = AvailabilityBlock.objects.get(pk=criado.data["id"])
        assert (bloco.usuario_id, bloco.created_by_id) == (dupla.id, coordenadora.id)
        assert cliente.patch(f"{URL}{bloco.id}/", {"motivo": "Ajustado"}, format="json").status_code == 200
        assert cliente.delete(f"{URL}{bloco.id}/").status_code == 204

    def test_nao_e_alvo_de_si_mesma_alem_do_que_ja_podia(self, gerencia):
        dupla = _pessoa("COORDENADOR", gerencia)
        com_papel(dupla, "FORMADOR", gerencia)
        cliente = _cliente(dupla)

        assert dupla.id not in {item["id"] for item in cliente.get(f"{URL}alvos/").data}
        criado = cliente.post(URL, _payload(dupla.id), format="json")  # escolher a si mesma = a própria agenda
        assert criado.status_code == 201, criado.data
        bloco = AvailabilityBlock.objects.get(pk=criado.data["id"])
        assert (bloco.usuario_id, bloco.created_by_id) == (dupla.id, dupla.id)
        assert cliente.patch(f"{URL}{bloco.id}/", {"motivo": "Meu"}, format="json").status_code == 200
        assert cliente.delete(f"{URL}{bloco.id}/").status_code == 204
        assert not AuditLog.objects.filter(action__startswith="DELEGATE_BLOCK").exists()  # nada de delegação

    def test_coordenadora_de_outra_gerencia_nao_alcanca(self, gerencia, outra_gerencia):
        dupla = _pessoa("COORDENADOR", gerencia)
        com_papel(dupla, "FORMADOR", gerencia)
        de_fora = _pessoa("COORDENADOR", outra_gerencia)
        bloco = _bloqueio(dupla)

        cliente = _cliente(de_fora)
        assert cliente.post(URL, _payload(dupla.id), format="json").status_code == 403
        assert cliente.patch(f"{URL}{bloco.id}/", {"motivo": "Invasão"}, format="json").status_code == 404
        assert cliente.delete(f"{URL}{bloco.id}/").status_code == 404


class TestApoioECoordenadorDecisaoDe21Dez:
    """Decisão do Projeto, 21/12/2026: o APOIO também delega, e o coordenador passa a ser alvo (além do formador).

    Mesma regra de alcance do 17/12: só a gerência onde quem age tem o papel (vigente, gerência ativa) e só a
    conta ativa com vínculo vigente de FORMADOR ou COORDENADOR. Fora disso, o mesmo 403 de sempre.
    """

    @pytest.mark.parametrize("quem", ["apoio", "coordenadora", "gerente"])
    @pytest.mark.parametrize("papel_do_alvo", ["FORMADOR", "COORDENADOR"])
    def test_cria_para_formador_e_para_coordenador_do_proprio_setor_e_audita(
        self, quem, papel_do_alvo, gerencia, request
    ):
        ator = request.getfixturevalue(quem)
        alvo = _pessoa(papel_do_alvo, gerencia)

        resposta = _cliente(ator).post(URL, _payload(alvo.id), format="json")

        assert resposta.status_code == 201, resposta.data
        bloco = AvailabilityBlock.objects.get(pk=resposta.data["id"])
        assert (bloco.usuario_id, bloco.created_by_id, bloco.status) == (alvo.id, ator.id, "aprovado")
        assert _barra(alvo, bloco)
        log = AuditLog.objects.get(action=AuditLog.Action.DELEGATE_BLOCK_CREATE)
        assert log.usuario_id == ator.id
        assert log.details["delegated"] is True
        assert log.details["delegate_user_id"] == ator.id
        assert log.details["target_formador_id"] == alvo.id  # nome histórico da chave; vale para o coordenador
        assert log.details["block_id"] == bloco.id

    def test_apoio_nao_alcanca_ninguem_fora_do_setor_e_a_resposta_e_a_mesma_para_todos(
        self, apoio, gerencia, outra_gerencia
    ):
        """Anti-enumeração: inexistente, outro setor, sem papel-alvo, conta desativada e vínculo vencido são iguais."""
        ontem = timezone.localdate() - timedelta(days=1)
        inativo = _pessoa("COORDENADOR", gerencia)
        inativo.is_active = False
        inativo.save()
        casos = {
            "inexistente": 99999999,
            "sem_vinculo_nenhum": UsuarioFactory().id,
            "formador_de_outro_setor": _pessoa("FORMADOR", outra_gerencia).id,
            "coordenador_de_outro_setor": _pessoa("COORDENADOR", outra_gerencia).id,
            "gerente_puro": _pessoa("GERENTE", gerencia).id,
            "outro_apoio": _pessoa("APOIO", gerencia).id,
            "equipe": _pessoa("EQUIPE", gerencia).id,
            "coordenador_desativado": inativo.id,
            "coordenador_com_vinculo_vencido": _pessoa("COORDENADOR", gerencia, valid_to=ontem).id,
            "formador_com_vinculo_vencido": _pessoa("FORMADOR", gerencia, valid_to=ontem).id,
            "coordenador_com_vinculo_futuro": _pessoa("COORDENADOR", gerencia, **_fora_de_vigencia("futuro")).id,
            "formador_com_vinculo_desligado": _pessoa("FORMADOR", gerencia, **_fora_de_vigencia("desligado")).id,
        }

        respostas = {nome: _cliente(apoio).post(URL, _payload(alvo), format="json") for nome, alvo in casos.items()}

        assert {nome: r.status_code for nome, r in respostas.items()} == dict.fromkeys(casos, 403)
        assert {r.data["detail"] for r in respostas.values()} == {respostas["inexistente"].data["detail"]}
        assert [r.data for r in respostas.values()] == [respostas["inexistente"].data] * len(casos)
        assert AvailabilityBlock.objects.count() == 0
        assert not AuditLog.objects.filter(action__startswith="DELEGATE_BLOCK").exists()

    @pytest.mark.parametrize("fora", FORA_DE_VIGENCIA)
    @pytest.mark.parametrize("papel", ["APOIO", "COORDENADOR", "GERENTE"])
    @pytest.mark.parametrize("papel_do_alvo", ["FORMADOR", "COORDENADOR"])
    def test_vinculo_de_quem_age_que_nao_vale_hoje_tira_o_poder(self, fora, papel, papel_do_alvo, gerencia):
        ator = _pessoa(papel, gerencia, **_fora_de_vigencia(fora))
        alvo = _pessoa(papel_do_alvo, gerencia)
        assert _codigos(ator, alvo) == RECUSADO
        assert AvailabilityBlock.objects.filter(usuario=alvo).count() == 1  # só o que já existia

    @pytest.mark.parametrize("fora", FORA_DE_VIGENCIA)
    @pytest.mark.parametrize("papel_do_alvo", ["FORMADOR", "COORDENADOR"])
    def test_alvo_fora_de_vigencia_na_minha_gerencia_e_vigente_em_outra(
        self, fora, papel_do_alvo, coordenadora, gerencia, outra_gerencia
    ):
        """O vínculo que conta é o da gerência de quem age: valer em outra gerência não alcança a minha."""
        alvo = _pessoa(papel_do_alvo, gerencia, **_fora_de_vigencia(fora))
        com_papel(alvo, papel_do_alvo, outra_gerencia)  # vigente lá, mas a coordenadora é daqui
        assert _codigos(coordenadora, alvo) == RECUSADO
        assert AvailabilityBlock.objects.filter(usuario=alvo).count() == 1

    @pytest.mark.parametrize("fora", FORA_DE_VIGENCIA)
    @pytest.mark.parametrize("papel", ["APOIO", "COORDENADOR", "GERENTE"])
    def test_quem_age_fora_de_vigencia_na_gerencia_do_alvo_e_vigente_em_outra(
        self, fora, papel, gerencia, outra_gerencia
    ):
        """O espelho: o papel de quem age vale na outra gerência, mas a pessoa a bloquear é desta."""
        ator = _pessoa(papel, gerencia, **_fora_de_vigencia(fora))
        _com_papel_em_outra(ator, papel, outra_gerencia)
        alvo = _pessoa("FORMADOR", gerencia)
        assert _codigos(ator, alvo) == RECUSADO
        assert AvailabilityBlock.objects.filter(usuario=alvo).count() == 1

    def test_apoio_de_outra_gerencia_nao_alcanca_o_coordenador(self, outra_gerencia, gerencia):
        de_fora = _pessoa("APOIO", outra_gerencia)
        coordenador = _pessoa("COORDENADOR", gerencia)
        assert _cliente(de_fora).post(URL, _payload(coordenador.id), format="json").status_code == 403

    @pytest.mark.parametrize("quem", ["apoio", "coordenadora", "gerente"])
    @pytest.mark.parametrize("papel_do_dono", ["FORMADOR", "COORDENADOR"])
    def test_quem_delega_edita_e_apaga_bloqueio_de_formador_e_de_coordenador_do_setor_e_audita(
        self, quem, papel_do_dono, gerencia, request
    ):
        ator = request.getfixturevalue(quem)
        dono = _pessoa(papel_do_dono, gerencia)
        bloco = _bloqueio(dono, created_by=dono)
        assert _barra(dono, bloco)
        cliente = _cliente(ator)

        editado = cliente.patch(f"{URL}{bloco.id}/", {"motivo": "Ajustado"}, format="json")
        assert editado.status_code == 200, editado.data
        bloco.refresh_from_db()
        assert (bloco.motivo, bloco.usuario_id) == ("Ajustado", dono.id)
        log = AuditLog.objects.get(action=AuditLog.Action.DELEGATE_BLOCK_UPDATE)
        assert (log.usuario_id, log.details["target_user_id"], log.details["block_id"]) == (ator.id, dono.id, bloco.id)

        assert cliente.delete(f"{URL}{bloco.id}/").status_code == 204
        assert not AvailabilityBlock.objects.filter(pk=bloco.pk).exists()
        assert check_conflicts_uncached(usuario=dono, inicio=bloco.inicio, fim=bloco.fim).ok
        log = AuditLog.objects.get(action=AuditLog.Action.DELEGATE_BLOCK_DELETE)
        assert (log.usuario_id, log.details["target_user_id"]) == (ator.id, dono.id)

    def test_coordenadora_edita_e_apaga_bloqueio_da_colega_coordenadora(self, coordenadora, gerencia):
        colega = _pessoa("COORDENADOR", gerencia)
        bloco = _bloqueio(colega)
        cliente = _cliente(coordenadora)
        assert cliente.patch(f"{URL}{bloco.id}/", {"motivo": "Ajustado"}, format="json").status_code == 200
        assert cliente.delete(f"{URL}{bloco.id}/").status_code == 204
        assert AuditLog.objects.filter(action=AuditLog.Action.DELEGATE_BLOCK_DELETE, usuario=coordenadora).exists()

    def test_apoio_nao_mexe_em_bloqueio_de_quem_esta_fora_do_alcance(self, apoio, gerencia, outra_gerencia):
        donos = [
            _pessoa("GERENTE", gerencia),
            _pessoa("EQUIPE", gerencia),
            _pessoa("COORDENADOR", outra_gerencia),
            _pessoa("FORMADOR", outra_gerencia),
        ]
        cliente = _cliente(apoio)
        for dono in donos:
            bloco = _bloqueio(dono)
            assert cliente.patch(f"{URL}{bloco.id}/", {"motivo": "Invasão"}, format="json").status_code == 404
            assert cliente.delete(f"{URL}{bloco.id}/").status_code == 404
            assert AvailabilityBlock.objects.filter(pk=bloco.pk, motivo="Do dono").exists()
        assert not AuditLog.objects.filter(action__startswith="DELEGATE_BLOCK").exists()

    def test_edicao_nao_passa_o_bloqueio_do_coordenador_para_outro_setor(self, apoio, gerencia, outra_gerencia):
        coordenador = _pessoa("COORDENADOR", gerencia)
        de_fora = _pessoa("COORDENADOR", outra_gerencia)
        bloco = _bloqueio(coordenador)
        resposta = _cliente(apoio).patch(f"{URL}{bloco.id}/", {"usuario_id": de_fora.id}, format="json")
        assert resposta.status_code == 403
        bloco.refresh_from_db()
        assert bloco.usuario_id == coordenador.id

    def test_bloqueio_proprio_do_apoio_segue_livre_e_sem_auditoria_de_delegacao(self, apoio):
        bloco = _bloqueio(apoio)
        assert _cliente(apoio).patch(f"{URL}{bloco.id}/", {"motivo": "Meu"}, format="json").status_code == 200
        assert _cliente(apoio).delete(f"{URL}{bloco.id}/").status_code == 204
        assert not AuditLog.objects.filter(action__startswith="DELEGATE_BLOCK").exists()


class TestAlvosDeCoordenador:
    def test_alvos_de_coordenador_do_apoio_sao_so_os_da_gerencia_dele(self, gerencia, outra_gerencia):
        c1, c2 = _pessoa("COORDENADOR", gerencia), _pessoa("COORDENADOR", gerencia)
        apoio = _pessoa("APOIO", gerencia, coordenador_supervisor=c1)
        inativo = _pessoa("COORDENADOR", gerencia)
        inativo.is_active = False
        inativo.save()
        _pessoa("COORDENADOR", gerencia, valid_to=timezone.localdate() - timedelta(days=1))
        _pessoa("COORDENADOR", outra_gerencia)
        _pessoa("FORMADOR", gerencia)
        _pessoa("GERENTE", gerencia)

        resposta = _cliente(apoio).get(f"{URL}alvos/", {"papel": "COORDENADOR"})

        assert resposta.status_code == 200
        assert {item["id"] for item in resposta.data} == {c1.id, c2.id}
        assert set(resposta.data[0]) == {"id", "first_name", "last_name"}

    def test_alvos_de_formador_do_apoio_sao_os_formadores_da_gerencia_dele(self, apoio, formador, formador_de_outra):
        assert {item["id"] for item in _cliente(apoio).get(f"{URL}alvos/", {"papel": "FORMADOR"}).data} == {formador.id}
        assert (
            _cliente(apoio).get(f"{URL}alvos/").data == _cliente(apoio).get(f"{URL}alvos/", {"papel": "FORMADOR"}).data
        )

    def test_quem_e_coordenador_e_formador_aparece_nas_duas_listas(self, coordenadora, gerencia):
        dupla = _pessoa("COORDENADOR", gerencia)
        com_papel(dupla, "FORMADOR", gerencia)
        for papel in ("FORMADOR", "COORDENADOR"):
            ids = {item["id"] for item in _cliente(coordenadora).get(f"{URL}alvos/", {"papel": papel}).data}
            assert dupla.id in ids, papel

    def test_alvos_de_coordenador_do_superusuario_sao_todos_os_vigentes_e_ativos_menos_ele(
        self, coordenadora, formador, gerente, formador_de_outra, outra_gerencia
    ):
        de_outra = _pessoa("COORDENADOR", outra_gerencia)
        superusuario = UsuarioFactory(superuser=True)
        com_papel(superusuario, "COORDENADOR", outra_gerencia)
        ids = {item["id"] for item in _cliente(superusuario).get(f"{URL}alvos/", {"papel": "COORDENADOR"}).data}
        assert {coordenadora.id, de_outra.id} <= ids
        assert not ({formador.id, gerente.id, formador_de_outra.id, superusuario.id} & ids)

    @pytest.mark.parametrize("papel", ["GERENTE", "APOIO", "EQUIPE", "formador", "", "FORMADOR,COORDENADOR"])
    def test_papel_fora_dos_dois_volta_lista_vazia_sem_erro(self, papel, coordenadora, formador):
        resposta = _cliente(coordenadora).get(f"{URL}alvos/", {"papel": papel})
        assert resposta.status_code == 200
        assert resposta.data == []


class TestDeleganteGlobalComCoordenadorDeAlvo:
    """Superusuário, Controle e DAT: qualquer pessoa com vínculo FORMADOR ou COORDENADOR; o resto segue 400."""

    @pytest.fixture(params=["superusuario", "controle", "dat"])
    def global_(self, request) -> Usuario:
        if request.param == "superusuario":
            return UsuarioFactory(superuser=True)
        return UsuarioFactory(groups=["Controle" if request.param == "controle" else "DAT"])

    def test_cria_para_coordenador_de_qualquer_setor(self, global_, outra_gerencia):
        alvo = _pessoa("COORDENADOR", outra_gerencia)
        resposta = _cliente(global_).post(URL, _payload(alvo.id), format="json")
        assert resposta.status_code == 201, resposta.data
        bloco = AvailabilityBlock.objects.get(pk=resposta.data["id"])
        assert (bloco.usuario_id, bloco.created_by_id) == (alvo.id, global_.id)
        assert _barra(alvo, bloco)
        assert AuditLog.objects.get(action=AuditLog.Action.DELEGATE_BLOCK_CREATE).usuario_id == global_.id

    def test_continua_recusando_com_400_quem_nao_e_alvo(self, global_, gerencia):
        ontem = timezone.localdate() - timedelta(days=1)
        inativo = _pessoa("COORDENADOR", gerencia)
        inativo.is_active = False
        inativo.save()
        recusados = {
            "inexistente": 99999999,
            "gerente_puro": _pessoa("GERENTE", gerencia).id,
            "apoio": _pessoa("APOIO", gerencia).id,
            "equipe": _pessoa("EQUIPE", gerencia).id,
            "coordenador_desativado": inativo.id,
            "coordenador_com_vinculo_vencido": _pessoa("COORDENADOR", gerencia, valid_to=ontem).id,
        }
        for nome, alvo in recusados.items():
            resposta = _cliente(global_).post(URL, _payload(alvo), format="json")
            assert resposta.status_code == 400, (nome, resposta.status_code)
            assert "usuario_id" in str(resposta.data), nome
        assert AvailabilityBlock.objects.count() == 0


class TestBloqueioDeCoordenadorNoMotor:
    """O bloqueio do coordenador conta quando ele acompanha o evento (e só então)."""

    def test_bloqueio_feito_pelo_apoio_barra_o_evento_que_o_coordenador_acompanha(self, apoio, gerencia):
        coordenador = _pessoa("COORDENADOR", gerencia)
        criado = _cliente(apoio).post(URL, _payload(coordenador.id), format="json")
        assert criado.status_code == 201, criado.data
        bloco = AvailabilityBlock.objects.get(pk=criado.data["id"])

        evento = SolicitacaoFactory(
            usuario=coordenador,
            coordenador=coordenador,
            coordenador_acompanha=True,
            inicio=bloco.inicio,
            fim=bloco.fim,
        )
        resultado = check_solicitacao_availability(evento, lock=False)

        assert not resultado.ok
        assert [p.usuario_id for p in resultado.blocked] == [coordenador.id]
        assert [c.ref_id for c in resultado.blocked[0].conflicts] == [bloco.id]

    def test_coordenador_que_nao_acompanha_nao_e_barrado_pelo_bloqueio(self, apoio, gerencia):
        coordenador = _pessoa("COORDENADOR", gerencia)
        bloco = AvailabilityBlock.objects.get(
            pk=_cliente(apoio).post(URL, _payload(coordenador.id), format="json").data["id"]
        )
        evento = SolicitacaoFactory(
            usuario=coordenador,
            coordenador=coordenador,
            coordenador_acompanha=False,
            inicio=bloco.inicio,
            fim=bloco.fim,
        )
        assert check_solicitacao_availability(evento, lock=False).ok


class TestVigenciaPeloDiaDeFortaleza:
    """RD-06: "hoje" é o dia de Fortaleza, não o de UTC (sem freezegun: `timezone.now` trocado só aqui).

    Às 01:30 UTC de 22/12 ainda são 22:30 de 21/12 em Fortaleza. O vínculo que começa em 22/12 ainda não vale,
    e o que termina em 21/12 ainda vale. Os dois lados (quem age e a pessoa a bloquear) usam o mesmo "hoje".
    """

    @pytest.fixture(autouse=True)
    def relogio(self):
        with patch("django.utils.timezone.now", return_value=datetime(2026, 12, 22, 1, 30, tzinfo=UTC)):
            assert timezone.now().date() == date(2026, 12, 22)  # o dia em UTC
            assert timezone.localdate() == date(2026, 12, 21)  # o dia em Fortaleza
            yield

    @staticmethod
    def _par(lado: str, gerencia: Gerencia, **vinculo: Any) -> tuple[Usuario, Usuario]:
        """(quem age, a pessoa a bloquear); o `vinculo` vai só para o lado pedido."""
        ator = _pessoa("COORDENADOR", gerencia, **(vinculo if lado == "ator" else {}))
        alvo = _pessoa("FORMADOR", gerencia, **(vinculo if lado == "alvo" else {}))
        return ator, alvo

    @pytest.mark.parametrize("lado", ["ator", "alvo"])
    def test_vinculo_que_comeca_amanha_em_fortaleza_ainda_nao_vale(self, lado, gerencia):
        ator, alvo = self._par(lado, gerencia, valid_from=date(2026, 12, 22))
        assert _codigos(ator, alvo) == RECUSADO
        assert AvailabilityBlock.objects.filter(usuario=alvo).count() == 1

    @pytest.mark.parametrize("lado", ["ator", "alvo"])
    def test_vinculo_que_termina_hoje_em_fortaleza_ainda_vale(self, lado, gerencia):
        ator, alvo = self._par(lado, gerencia, valid_to=date(2026, 12, 21))
        assert _codigos(ator, alvo) == ACEITO


def _fortaleza(quando: datetime) -> str:
    """A hora como o AuditLog a guarda: no fuso de Fortaleza (RD-06), em ISO 8601. Calculada aqui, sem a view."""
    return quando.astimezone(ZoneInfo("America/Fortaleza")).isoformat()


class TestRastroDaDelegacao:
    """AuditLog de criar, editar e apagar bloqueio de outra pessoa: as mesmas chaves, a janela num fuso só e, na
    edição, a janela de antes. Sem dado pessoal (nem o motivo do bloqueio, nem nome, e-mail ou login)."""

    def test_editar_so_o_inicio_grava_a_janela_de_antes_e_a_nova_no_mesmo_fuso(self, coordenadora, formador):
        """O PATCH de um campo só mistura origens: o que mudou vem no fuso da requisição, o resto vem do banco (UTC)."""
        bloco = _bloqueio(formador, created_by=formador)
        inicio_antes, fim_antes = bloco.inicio, bloco.fim
        inicio_novo = inicio_antes + timedelta(hours=1)

        resposta = _cliente(coordenadora).patch(f"{URL}{bloco.id}/", {"inicio": inicio_novo.isoformat()}, format="json")

        assert resposta.status_code == 200, resposta.data
        details = AuditLog.objects.get(action=AuditLog.Action.DELEGATE_BLOCK_UPDATE).details
        assert details["antes"] == {"inicio": _fortaleza(inicio_antes), "fim": _fortaleza(fim_antes)}
        assert details["inicio"] == _fortaleza(inicio_novo)
        assert details["fim"] == _fortaleza(fim_antes)  # não mudou, mas sai no mesmo fuso do `inicio`
        horas = [details["antes"]["inicio"], details["antes"]["fim"], details["inicio"], details["fim"]]
        assert {hora[-6:] for hora in horas} == {"-03:00"}

    def test_editar_so_o_motivo_grava_antes_igual_a_janela_nova(self, coordenadora, formador):
        bloco = _bloqueio(formador)
        resposta = _cliente(coordenadora).patch(f"{URL}{bloco.id}/", {"motivo": "Ajustado"}, format="json")
        assert resposta.status_code == 200, resposta.data
        details = AuditLog.objects.get(action=AuditLog.Action.DELEGATE_BLOCK_UPDATE).details
        assert details["antes"] == {"inicio": details["inicio"], "fim": details["fim"]}
        assert details["antes"] == {"inicio": _fortaleza(bloco.inicio), "fim": _fortaleza(bloco.fim)}

    def test_apagar_grava_a_janela_que_foi_apagada_no_mesmo_fuso(self, coordenadora, formador):
        bloco = _bloqueio(formador)
        assert _cliente(coordenadora).delete(f"{URL}{bloco.id}/").status_code == 204
        details = AuditLog.objects.get(action=AuditLog.Action.DELEGATE_BLOCK_DELETE).details
        assert (details["inicio"], details["fim"]) == (_fortaleza(bloco.inicio), _fortaleza(bloco.fim))
        assert "antes" not in details

    @pytest.mark.parametrize("papel_do_alvo", ["FORMADOR", "COORDENADOR"])
    def test_criar_editar_e_apagar_gravam_as_mesmas_chaves_sem_dado_pessoal(
        self, papel_do_alvo, coordenadora, gerencia
    ):
        """`target_user_id` é o nome do alvo nos três; `target_formador_id` (nome histórico do criar, que já está
        gravado e documentado) segue como alias, e vale também para o coordenador."""
        alvo = _pessoa(papel_do_alvo, gerencia)
        cliente = _cliente(coordenadora)
        dados = _payload(alvo.id) | {"motivo": "Consulta médica de Fulana"}
        criado = cliente.post(URL, dados, format="json")
        assert criado.status_code == 201, criado.data
        bloco_id = criado.data["id"]
        assert (
            cliente.patch(f"{URL}{bloco_id}/", {"motivo": "Retorno da consulta de Fulana"}, format="json").status_code
            == 200
        )
        assert cliente.delete(f"{URL}{bloco_id}/").status_code == 204

        logs = {log.action: log.details for log in AuditLog.objects.filter(action__startswith="DELEGATE_BLOCK")}
        criar, editar, apagar = (
            logs[AuditLog.Action.DELEGATE_BLOCK_CREATE],
            logs[AuditLog.Action.DELEGATE_BLOCK_UPDATE],
            logs[AuditLog.Action.DELEGATE_BLOCK_DELETE],
        )
        assert set(editar) - {"antes"} == set(criar) == set(apagar)
        for details in (criar, editar, apagar):
            assert details["delegate_user_id"] == coordenadora.id
            assert details["target_user_id"] == details["target_formador_id"] == alvo.id
            assert details["block_id"] == bloco_id
            assert (details["origem"], details["delegated"]) == ("delegated", True)
            assert {details["inicio"][-6:], details["fim"][-6:]} == {"-03:00"}
            texto = json.dumps(details)
            for pessoal in ("Fulana", alvo.first_name, alvo.last_name, alvo.email, alvo.username):
                assert pessoal not in texto, pessoal


class TestEfeitosAceitosPorDecisaoDe21Dez:
    """Efeitos que o Projeto aceitou em 21/12/2026 (ver "Efeitos aceitos" em `availability.spec.md`): o teste os
    fixa para que ninguém os "corrija" sem uma decisão nova."""

    def test_o_bloqueio_e_da_pessoa_e_nao_da_gerencia(self, coordenadora, gerencia, outra_gerencia):
        """Quem é formador em A e em B tem o bloqueio da coordenação de A editável e apagável pela de B, e o
        bloqueio feito por B barra a pessoa em qualquer evento (o motor olha a pessoa, não a gerência)."""
        pessoa = _pessoa("FORMADOR", gerencia)
        com_papel(pessoa, "FORMADOR", outra_gerencia)
        coordenadora_de_b = _pessoa("COORDENADOR", outra_gerencia)
        de_a = AvailabilityBlock.objects.get(
            pk=_cliente(coordenadora).post(URL, _payload(pessoa.id), format="json").data["id"]
        )
        cliente_b = _cliente(coordenadora_de_b)

        assert cliente_b.patch(f"{URL}{de_a.id}/", {"motivo": "Ajustado por B"}, format="json").status_code == 200
        de_b = AvailabilityBlock.objects.get(
            pk=cliente_b.post(URL, _payload(pessoa.id, dias=9), format="json").data["id"]
        )
        assert (de_b.usuario_id, de_b.created_by_id) == (pessoa.id, coordenadora_de_b.id)
        assert _barra(pessoa, de_b)
        assert cliente_b.delete(f"{URL}{de_a.id}/").status_code == 204

    @pytest.mark.parametrize("quem", ["apoio", "coordenadora", "gerente"])
    @pytest.mark.parametrize("criador", ["controle", "dat", "superusuario", "carga"])
    def test_coordenacao_edita_e_apaga_bloqueio_lancado_por_controle_dat_administrador_ou_carga(
        self, quem, criador, formador, request
    ):
        """O gate olha a pessoa bloqueada, não quem lançou o bloqueio (`created_by` nulo é o da carga)."""
        lancou = {
            "carga": None,
            "controle": UsuarioFactory(groups=["Controle"]),
            "dat": UsuarioFactory(groups=["DAT"]),
            "superusuario": UsuarioFactory(superuser=True),
        }[criador]
        bloco = _bloqueio(formador, created_by=lancou)
        cliente = _cliente(request.getfixturevalue(quem))

        assert cliente.patch(f"{URL}{bloco.id}/", {"motivo": "Ajustado"}, format="json").status_code == 200
        assert cliente.delete(f"{URL}{bloco.id}/").status_code == 204
