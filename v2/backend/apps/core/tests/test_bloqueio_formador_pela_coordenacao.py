"""
Bloqueio de agenda do formador pela coordenação (decisão do Projeto, 17/12/2026).

GERENTE e COORDENADOR vigentes de uma gerência criam, editam e apagam bloqueio de agenda de quem tem
vínculo FORMADOR vigente numa gerência onde eles atuam, e só nela. Apoio e Equipe não entram; a própria
pessoa segue gerindo o próprio bloqueio; Controle, DAT e superusuário seguem como antes.

Bloqueio é barreira dura no motor de disponibilidade (RD-02/RD-03, sem override): criar barra o formador,
apagar libera. O alvo fora do alcance responde igual a "não existe" (403 no create, 404 no PATCH/DELETE).
Os asserts comparam identidade (ids), não só contagem.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportGeneralTypeIssues=false

from __future__ import annotations

from datetime import timedelta
from itertools import count, product
from typing import Any

from django.utils import timezone
from rest_framework.test import APIClient

import pytest

from apps.core.models import AuditLog, AvailabilityBlock, Gerencia, Usuario
from apps.core.rbac.policies import user_can_delegate_availability_block
from apps.core.services.availability_service import check_conflicts_uncached
from apps.core.tests.factories import GerenciaFactory, UsuarioFactory, com_papel

pytestmark = pytest.mark.django_db

URL = "/api/availability-blocks/"
_SEQ = count(1)


def _cliente(usuario: Usuario) -> APIClient:
    client = APIClient()
    client.force_authenticate(usuario)
    return client


def _pessoa(papel: str, gerencia: Gerencia, **vinculo: Any) -> Usuario:
    """Usuário com o papel `papel` vigente na `gerencia`. APOIO precisa de um coordenador supervisor."""
    usuario = UsuarioFactory(first_name=papel.title(), last_name=f"Teste{next(_SEQ)}")
    if papel == "APOIO":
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

    def test_recusa_colega_coordenador_e_gerente(self, coordenadora, gerencia):
        colega = _pessoa("COORDENADOR", gerencia)
        gerente = _pessoa("GERENTE", gerencia)
        for alvo in (colega, gerente):
            assert _cliente(coordenadora).post(URL, _payload(alvo.id), format="json").status_code == 403
        assert AvailabilityBlock.objects.count() == 0

    @pytest.mark.parametrize("papel", ["APOIO", "EQUIPE", "FORMADOR"])
    def test_recusa_apoio_equipe_e_outro_formador(self, papel, gerencia, formador):
        ator = _pessoa(papel, gerencia)
        assert _cliente(ator).post(URL, _payload(formador.id), format="json").status_code == 403
        assert not AvailabilityBlock.objects.filter(usuario=formador).exists()

    def test_recusa_quando_o_vinculo_da_coordenadora_venceu(self, gerencia, formador):
        vencida = _pessoa("COORDENADOR", gerencia, valid_to=timezone.localdate() - timedelta(days=1))
        assert _cliente(vencida).post(URL, _payload(formador.id), format="json").status_code == 403

    def test_recusa_quando_o_vinculo_do_formador_venceu(self, coordenadora, gerencia):
        ex_formador = _pessoa("FORMADOR", gerencia, valid_to=timezone.localdate() - timedelta(days=1))
        assert _cliente(coordenadora).post(URL, _payload(ex_formador.id), format="json").status_code == 403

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

    def test_nao_mexe_em_bloqueio_de_colega_coordenador(self, coordenadora, gerencia):
        colega = _pessoa("COORDENADOR", gerencia)
        bloco = _bloqueio(colega)
        cliente = _cliente(coordenadora)
        assert cliente.patch(f"{URL}{bloco.id}/", {"motivo": "Invasão"}, format="json").status_code == 404
        assert cliente.delete(f"{URL}{bloco.id}/").status_code == 404
        assert AvailabilityBlock.objects.filter(pk=bloco.pk, motivo="Do dono").exists()

    @pytest.mark.parametrize("papel", ["APOIO", "EQUIPE"])
    def test_apoio_e_equipe_nao_mexem_em_bloqueio_de_formador(self, papel, gerencia, formador):
        ator = _pessoa(papel, gerencia)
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

    def test_vinculo_vencido_da_coordenadora_perde_o_acesso(self, gerencia, formador):
        vencida = _pessoa("COORDENADOR", gerencia, valid_to=timezone.localdate() - timedelta(days=1))
        bloco = _bloqueio(formador)
        assert _cliente(vencida).delete(f"{URL}{bloco.id}/").status_code == 404
        assert AvailabilityBlock.objects.filter(pk=bloco.pk).exists()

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
        _pessoa("FORMADOR", gerencia, valid_to=timezone.localdate() - timedelta(days=1))
        _pessoa("COORDENADOR", gerencia)
        _pessoa("APOIO", gerencia)

        resposta = _cliente(coordenadora).get(f"{URL}alvos/")

        assert resposta.status_code == 200
        assert {item["id"] for item in resposta.data} == {formador.id, outro.id}
        assert set(resposta.data[0]) == {"id", "first_name", "last_name"}  # sem e-mail nem login

    @pytest.mark.parametrize("papel", ["APOIO", "EQUIPE", "FORMADOR"])
    def test_quem_nao_delega_recebe_lista_vazia(self, papel, gerencia, formador):
        assert _cliente(_pessoa(papel, gerencia)).get(f"{URL}alvos/").data == []

    def test_todo_alvo_listado_aceita_o_post(self, coordenadora, gerente, formador, gerencia, outra_gerencia):
        _pessoa("FORMADOR", gerencia)
        _pessoa("FORMADOR", outra_gerencia)
        superusuario = UsuarioFactory(superuser=True)
        for ator in (coordenadora, gerente, superusuario):
            alvos = _cliente(ator).get(f"{URL}alvos/").data
            assert alvos, ator
            for alvo in alvos:
                resposta = _cliente(ator).post(URL, _payload(alvo["id"]), format="json")
                assert resposta.status_code == 201, (ator, alvo, resposta.data)

    def test_alvos_do_superusuario_sao_formadores_e_nao_coordenadores(self, coordenadora, formador):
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
    ativos e vigentes, 1 formador com vínculo vencido e 1 formador inativo. A diferença entre o gate novo e o
    antigo (sem alvo) tem de ser exatamente (GERENTE ou COORDENADOR da gerência) x (formador ativo e vigente
    da MESMA gerência): nada de Apoio, Equipe, formador vencido, conta desativada nem de outra gerência.
    """

    def test_o_save_acrescenta_so_gerente_e_coordenador_x_formador_da_mesma_gerencia(self):
        ontem = timezone.localdate() - timedelta(days=1)
        pessoas: list[Usuario] = []
        esperado: set[tuple[int, int]] = set()
        for g in (GerenciaFactory(), GerenciaFactory()):
            decisores = [_pessoa("GERENTE", g), _pessoa("COORDENADOR", g), _pessoa("COORDENADOR", g)]
            formadores = [_pessoa("FORMADOR", g), _pessoa("FORMADOR", g)]
            inativo = _pessoa("FORMADOR", g)
            inativo.is_active = False
            inativo.save()
            outros = [_pessoa("APOIO", g), _pessoa("EQUIPE", g), _pessoa("FORMADOR", g, valid_to=ontem), inativo]
            pessoas += decisores + formadores + outros
            esperado |= {(d.id, f.id) for d, f in product(decisores, formadores)}

        antes = {(a.id, b.id) for a, b in product(pessoas, pessoas) if user_can_delegate_availability_block(a)}
        # Sem filtro de `is_active` aqui de propósito: a conta desativada tem de ficar fora pela própria regra.
        depois = {
            (a.id, b.id)
            for a, b in product(pessoas, pessoas)
            if a.id != b.id and user_can_delegate_availability_block(a, b)
        }

        assert antes == set()  # sem alvo, ninguém desse cenário delegava (o gate de antes)
        assert depois == esperado
        assert len(depois) == 2 * 3 * 2  # 2 gerências x (1 gerente + 2 coordenadoras) x 2 formadores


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
