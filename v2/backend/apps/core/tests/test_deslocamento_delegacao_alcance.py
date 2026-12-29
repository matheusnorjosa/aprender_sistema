"""
Alcance da delegação de deslocamento: o que a revisão de 21/12/2026 mostrou que faltava travar no PR de
deslocamento em nome de outra pessoa (a regra em si estava certa; faltava o teste que a prendesse).

Complementa `test_deslocamento_delegacao_por_papel.py` (que cobre o caminho feliz e as recusas por papel) com:
- quem tem só o vínculo EQUIPE ou FORMADOR não delega;
- a vigência pelo dia de FORTALEZA (RD-06), de quem age e de quem recebe, inclusive a que o `vigentes_em` divide
  com as outras telas;
- o vínculo vencido, futuro ou desligado na gerência do alvo (ou de quem age) que seguia vigente em OUTRA gerência;
- o seletor de quem delega para qualquer pessoa (Controle, DAT, superusuário): a lista exata, sem gerência inativa,
  conta inativa nem vínculo fora de vigência;
- a medição do que o save ACRESCENTA (matriz quem age x alvo x gerência), como no PR de bloqueio;
- a pessoa com dois papéis na mesma gerência.

Os asserts comparam identidade (ids e papéis), não só contagem.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportOptionalMemberAccess=false, reportIndexIssue=false, reportGeneralTypeIssues=false, reportPrivateUsage=false, reportUnusedImport=false

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from itertools import product
from typing import Any
from unittest.mock import patch

from django.utils import timezone

import pytest

from apps.core.models import AuditLog, Deslocamento, EquipeGerencia, Gerencia, Usuario
from apps.core.rbac.policies import user_can_delegate_deslocamento
from apps.core.tests.factories import GerenciaFactory, UsuarioFactory
from apps.core.tests.test_deslocamento_delegacao_por_papel import (  # noqa: F401 (fixtures `minha`, `outra`, `_cache_limpo`)
    ALVOS,
    ALVOS_URL,
    ATORES,
    URL,
    _amanha,
    _cache_limpo,
    _cliente,
    _do_controle,
    _do_dat,
    _ids,
    _ontem,
    _payload,
    _pessoa,
    _viagem_de,
    minha,
    outra,
)

pytestmark = pytest.mark.django_db

# Três jeitos de o vínculo não valer hoje (`EquipeGerencia.vigentes_em`): venceu, ainda não começou, foi desligado.
FORA_DE_VIGENCIA = ["vencido", "futuro", "desligado"]
ACEITO = (201, 200, 204)  # criar, editar, apagar


def _fora_de_vigencia(jeito: str) -> dict[str, Any]:
    return {
        "vencido": {"valid_to": _ontem()},
        "futuro": {"valid_from": _amanha()},
        "desligado": {"ativo": False},
    }[jeito]


def _tambem_em(pessoa: Usuario, papel: str, gerencia: Gerencia) -> None:
    """Dá a `pessoa` o mesmo papel, vigente, numa segunda gerência."""
    EquipeGerencia.objects.create(
        gerencia=gerencia, usuario=pessoa, papel=papel, ativo=True, valid_from=_ontem() - timedelta(days=9)
    )


def _tentativas(ator: Usuario, alvo: Usuario) -> tuple[int, int, int]:
    """(criar, editar, apagar): o que `ator` recebe ao tentar os três em cima do deslocamento de `alvo`."""
    cliente = _cliente(ator)
    viagem = _viagem_de(alvo)
    return (
        cliente.post(URL, _payload(usuario=alvo.id), format="json").status_code,
        cliente.patch(f"{URL}{viagem.id}/", {"destino": "Crato"}, format="json").status_code,
        cliente.delete(f"{URL}{viagem.id}/").status_code,
    )


def _recusado(codigos: tuple[int, int, int], alvo: Usuario) -> bool:
    """Criar recusa com 403; editar e apagar com 403 ou 404 (o registro pode nem aparecer para quem pede), e
    nada mudou no deslocamento do alvo: só a viagem de antes, intacta."""
    criar, editar, apagar = codigos
    viagens = list(Deslocamento.objects.filter(usuario=alvo))
    return (
        criar == 403
        and editar in (403, 404)
        and apagar in (403, 404)
        and len(viagens) == 1
        and viagens[0].destino == "Sobral"
    )


class TestEquipeEFormadorNaoDelegam:
    """Só GERENTE, COORDENADOR e APOIO vigentes delegam (P16). Quem tem outro papel na mesma gerência, não."""

    @pytest.mark.parametrize("papel_do_alvo", ALVOS)
    @pytest.mark.parametrize("papel_do_ator", ["EQUIPE", "FORMADOR"])
    def test_nao_registra_edita_nem_apaga_para_ninguem(self, papel_do_ator, papel_do_alvo, minha):
        ator = _pessoa(papel_do_ator, minha)
        alvo = _pessoa(papel_do_alvo, minha)
        assert _recusado(_tentativas(ator, alvo), alvo)

    @pytest.mark.parametrize("papel_do_ator", ["EQUIPE", "FORMADOR"])
    def test_o_seletor_vem_vazio_nos_dois_papeis(self, papel_do_ator, minha):
        ator = _pessoa(papel_do_ator, minha)
        _pessoa("FORMADOR", minha)
        _pessoa("COORDENADOR", minha)
        cliente = _cliente(ator)
        assert _ids(cliente.get(ALVOS_URL, {"papel": "formador"})) == []
        assert _ids(cliente.get(ALVOS_URL, {"papel": "coordenador"})) == []


class TestSemAlvoNaoDelega:
    """A policy sem `alvo` (ninguém em particular) só diz sim a quem delega para qualquer pessoa (Controle, DAT,
    superusuário): quem delega só por gerência precisa de um alvo dentro do alcance."""

    @pytest.mark.parametrize("papel_do_ator", ATORES)
    def test_quem_delega_so_por_gerencia_nao_delega_sem_alvo(self, papel_do_ator, minha):
        ator = _pessoa(papel_do_ator, minha)
        _pessoa("FORMADOR", minha)
        assert user_can_delegate_deslocamento(ator) is False
        assert user_can_delegate_deslocamento(ator, None) is False

    @pytest.mark.parametrize("quem", ["superusuario", "controle", "dat"])
    def test_quem_delega_para_qualquer_pessoa_delega_sem_alvo(self, quem):
        ator = {"superusuario": lambda: UsuarioFactory(superuser=True), "controle": _do_controle, "dat": _do_dat}[
            quem
        ]()
        assert user_can_delegate_deslocamento(ator) is True


class TestVigenciaPeloDiaDeFortaleza:
    """RD-06: "hoje" é o dia de Fortaleza, não o de UTC (sem freezegun: `timezone.now` trocado só aqui).

    Às 01:30 UTC de 22/12 ainda são 22:30 de 21/12 em Fortaleza. O vínculo que começa em 22/12 ainda não vale,
    e o que termina em 21/12 ainda vale. Os dois lados (quem age e quem recebe) usam o mesmo "hoje", o do
    `EquipeGerencia.vigentes_em` que as outras telas também usam.
    """

    @pytest.fixture(autouse=True)
    def relogio(self):
        with patch("django.utils.timezone.now", return_value=datetime(2026, 12, 22, 1, 30, tzinfo=UTC)):
            assert timezone.now().date() == date(2026, 12, 22)  # o dia em UTC
            assert timezone.localdate() == date(2026, 12, 21)  # o dia em Fortaleza
            yield

    @staticmethod
    def _par(lado: str, gerencia: Gerencia, papel_do_ator: str, **vinculo: Any) -> tuple[Usuario, Usuario]:
        """(quem age, quem recebe); o `vinculo` vai só para o lado pedido."""
        ator = _pessoa(papel_do_ator, gerencia, **(vinculo if lado == "ator" else {}))
        alvo = _pessoa("FORMADOR", gerencia, **(vinculo if lado == "alvo" else {}))
        return ator, alvo

    @pytest.mark.parametrize("papel_do_ator", ATORES)
    @pytest.mark.parametrize("lado", ["ator", "alvo"])
    def test_vinculo_que_comeca_amanha_em_fortaleza_ainda_nao_vale(self, lado, papel_do_ator, minha):
        ator, alvo = self._par(lado, minha, papel_do_ator, valid_from=date(2026, 12, 22))
        assert _recusado(_tentativas(ator, alvo), alvo)

    @pytest.mark.parametrize("papel_do_ator", ATORES)
    @pytest.mark.parametrize("lado", ["ator", "alvo"])
    def test_vinculo_que_termina_hoje_em_fortaleza_ainda_vale(self, lado, papel_do_ator, minha):
        ator, alvo = self._par(lado, minha, papel_do_ator, valid_to=date(2026, 12, 21))
        assert _tentativas(ator, alvo) == ACEITO

    def test_o_seletor_segue_o_mesmo_dia(self, minha):
        ator = _pessoa("COORDENADOR", minha)
        ainda_vale = _pessoa("FORMADOR", minha, valid_to=date(2026, 12, 21))
        _pessoa("FORMADOR", minha, valid_from=date(2026, 12, 22))  # só começa amanhã em Fortaleza
        assert _ids(_cliente(ator).get(ALVOS_URL)) == [ainda_vale.id]


class TestVigenciaEmOutraGerencia:
    """Vigência medida na gerência que vale: o vínculo fora de vigência na gerência do alvo (ou de quem age) não
    se compensa com um vínculo vigente em OUTRA gerência."""

    @pytest.mark.parametrize("jeito", FORA_DE_VIGENCIA)
    @pytest.mark.parametrize("papel_do_alvo", ALVOS)
    @pytest.mark.parametrize("papel_do_ator", ATORES)
    def test_alvo_fora_de_vigencia_na_minha_e_vigente_em_outra_nao_vale(
        self, papel_do_ator, papel_do_alvo, jeito, minha, outra
    ):
        ator = _pessoa(papel_do_ator, minha)
        alvo = _pessoa(papel_do_alvo, minha, **_fora_de_vigencia(jeito))
        _tambem_em(alvo, papel_do_alvo, outra)
        assert _recusado(_tentativas(ator, alvo), alvo)

    @pytest.mark.parametrize("jeito", FORA_DE_VIGENCIA)
    @pytest.mark.parametrize("papel_do_alvo", ALVOS)
    @pytest.mark.parametrize("papel_do_ator", ATORES)
    def test_ator_fora_de_vigencia_na_gerencia_do_alvo_e_vigente_em_outra_nao_vale(
        self, papel_do_ator, papel_do_alvo, jeito, minha, outra
    ):
        ator = _pessoa(papel_do_ator, minha, **_fora_de_vigencia(jeito))
        _tambem_em(ator, papel_do_ator, outra)
        alvo = _pessoa(papel_do_alvo, minha)
        assert _recusado(_tentativas(ator, alvo), alvo)

    @pytest.mark.parametrize("papel_do_ator", ATORES)
    def test_o_mesmo_cenario_com_os_dois_vinculos_vigentes_vale(self, papel_do_ator, minha, outra):
        """O cenário de cima, sem o vínculo fora de vigência: vale. Prova que a recusa vem da vigência."""
        ator = _pessoa(papel_do_ator, minha)
        _tambem_em(ator, papel_do_ator, outra)
        alvo = _pessoa("FORMADOR", minha)
        _tambem_em(alvo, "FORMADOR", outra)
        assert _tentativas(ator, alvo) == ACEITO

    @pytest.mark.parametrize("jeito", FORA_DE_VIGENCIA)
    def test_o_seletor_nao_lista_quem_esta_fora_de_vigencia_na_gerencia_mesmo_vigente_em_outra(
        self, jeito, minha, outra
    ):
        ator = _pessoa("COORDENADOR", minha)
        alvo = _pessoa("FORMADOR", minha, **_fora_de_vigencia(jeito))
        _tambem_em(alvo, "FORMADOR", outra)
        assert _ids(_cliente(ator).get(ALVOS_URL)) == []


class TestSeletorDeQuemDelegaParaQualquerPessoa:
    """Controle, DAT e superusuário listam todos os alvos do papel pedido em gerências ativas, e SÓ eles: a lista é
    comparada por igualdade, para que nenhum filtro (gerência ativa, conta ativa, vigência) possa sair sem teste."""

    @staticmethod
    def _ator(quem: str) -> Usuario:
        return {"superusuario": lambda: UsuarioFactory(superuser=True), "controle": _do_controle, "dat": _do_dat}[
            quem
        ]()

    # A lista de FORMADORES do superusuário vem de `formadores_do_setor` (a mesma de `/api/options/formadores-do-setor/`,
    # que por contrato traz "formadores e coordenadores vigentes"): fora desta rodada e fora deste teste.
    @pytest.mark.parametrize(
        ("quem", "papel"),
        [
            ("superusuario", "coordenador"),
            ("controle", "coordenador"),
            ("dat", "coordenador"),
            ("controle", "formador"),
            ("dat", "formador"),
        ],
    )
    def test_lista_so_quem_esta_ativo_e_vigente_em_gerencia_ativa(self, quem, papel, minha, outra):
        ator = self._ator(quem)
        do_papel = papel.upper()
        bons = [_pessoa(do_papel, minha), _pessoa(do_papel, outra)]
        # Cada um destes falha por UM motivo só.
        _pessoa(do_papel, GerenciaFactory(ativo=False))  # gerência inativa
        _pessoa(do_papel, outra, valid_to=_ontem())  # vencido
        _pessoa(do_papel, outra, valid_from=_amanha())  # ainda não começou
        _pessoa(do_papel, outra, ativo=False)  # desligado
        sem_conta = _pessoa(do_papel, outra)  # conta desativada
        Usuario.objects.filter(pk=sem_conta.pk).update(is_active=False)
        for outro_papel in {"GERENTE", "APOIO", "EQUIPE", "COORDENADOR", "FORMADOR"} - {do_papel}:
            _pessoa(outro_papel, outra)  # outro papel não entra na lista deste

        ids = _ids(_cliente(ator).get(ALVOS_URL, {"papel": papel}))

        assert sorted(ids) == sorted(pessoa.id for pessoa in bons)
        assert ator.id not in ids


def _regra_de_antes(ator: Usuario, alvo: Usuario) -> bool:
    """O P16 antes de 21/12/2026: GERENTE ou COORDENADOR vigente, só para quem tinha vínculo FORMADOR vigente na
    mesma gerência (sem olhar a conta do alvo). Cópia da regra que estava na main, para a medição."""
    return bool(
        EquipeGerencia.gerencias_com_papel(ator, {"GERENTE", "COORDENADOR"})
        & EquipeGerencia.gerencias_com_papel(alvo, {"FORMADOR"})
    )


class TestMedicaoDoQueOSaveAcrescenta:
    """Quantos pares (quem age, de quem) passam a poder escrever deslocamento, só por contagem e por papel.

    Cenário fictício, por gerência (são duas): 1 gerente, 2 coordenadoras, 1 apoio, 1 equipe, 2 formadores ativos e
    vigentes, 1 formador com vínculo vencido, 1 formador de conta inativa, 1 coordenadora com vínculo vencido e
    1 coordenadora de conta inativa. A diferença entre a regra nova e a de antes tem de ser exatamente:

    - GANHAM (4 combinações de papel): Coordenador -> Coordenador, Gerente -> Coordenador, Apoio -> Formador e
      Apoio -> Coordenador;
    - PERDEM (2 combinações): Coordenador -> Formador de conta inativa e Gerente -> Formador de conta inativa (a
      regra de antes não olhava a conta do alvo);
    - todas dentro da MESMA gerência: nada de Equipe, vínculo vencido, outra gerência nem par (x, x).
    """

    def test_o_save_acrescenta_so_o_que_a_decisao_de_21_12_diz(self):
        ontem = timezone.localdate() - timedelta(days=1)
        pessoas: list[Usuario] = []
        papel_de: dict[int, str] = {}
        gerencia_de: dict[int, int] = {}
        for gerencia in (GerenciaFactory(), GerenciaFactory()):
            decisores = {
                "GERENTE": [_pessoa("GERENTE", gerencia)],
                "COORDENADOR": [_pessoa("COORDENADOR", gerencia), _pessoa("COORDENADOR", gerencia)],
                "APOIO": [_pessoa("APOIO", gerencia)],
            }
            formadores = [_pessoa("FORMADOR", gerencia), _pessoa("FORMADOR", gerencia)]
            formador_sem_conta = _pessoa("FORMADOR", gerencia)
            coordenadora_sem_conta = _pessoa("COORDENADOR", gerencia)
            Usuario.objects.filter(pk__in=[formador_sem_conta.pk, coordenadora_sem_conta.pk]).update(is_active=False)
            formador_sem_conta.refresh_from_db()
            coordenadora_sem_conta.refresh_from_db()
            rotulos = {
                "FORMADOR": formadores,
                "FORMADOR_DE_CONTA_INATIVA": [formador_sem_conta],
                "EQUIPE": [_pessoa("EQUIPE", gerencia)],
                "FORMADOR_VENCIDO": [_pessoa("FORMADOR", gerencia, valid_to=ontem)],
                "COORDENADOR_VENCIDA": [_pessoa("COORDENADOR", gerencia, valid_to=ontem)],
                "COORDENADORA_DE_CONTA_INATIVA": [coordenadora_sem_conta],
                **decisores,
            }
            for rotulo, quem in rotulos.items():
                for pessoa in quem:
                    pessoas.append(pessoa)
                    papel_de[pessoa.id] = rotulo
                    gerencia_de[pessoa.id] = gerencia.id

        # Quem age tem de ter conta ativa (conta desativada não autentica); o alvo é medido como a regra o mede.
        pares = [(a, b) for a, b in product(pessoas, pessoas) if a.id != b.id and a.is_active]
        antes = {(a.id, b.id) for a, b in pares if _regra_de_antes(a, b)}
        depois = {(a.id, b.id) for a, b in pares if user_can_delegate_deslocamento(a, b)}
        ganham, perdem = depois - antes, antes - depois

        assert {(papel_de[a], papel_de[b]) for a, b in ganham} == {
            ("COORDENADOR", "COORDENADOR"),
            ("GERENTE", "COORDENADOR"),
            ("APOIO", "FORMADOR"),
            ("APOIO", "COORDENADOR"),
        }
        assert {(papel_de[a], papel_de[b]) for a, b in perdem} == {
            ("COORDENADOR", "FORMADOR_DE_CONTA_INATIVA"),
            ("GERENTE", "FORMADOR_DE_CONTA_INATIVA"),
        }
        assert {gerencia_de[a] == gerencia_de[b] for a, b in ganham | perdem} == {True}
        # Por gerência: ganham 2 (gerente) + 2 (as duas coordenadoras entre si) + 2 + 2 (apoio) = 8; perdem 3.
        assert len(ganham) == 2 * 8
        assert len(perdem) == 2 * 3
        # O que a regra de antes já dava e segue dando: GERENTE/COORDENADOR -> FORMADOR ativo e vigente.
        assert len(antes & depois) == 2 * (2 * 2 + 1 * 2)
        assert len(depois) == len(antes & depois) + len(ganham)


class TestPessoaComDoisPapeisNaMesmaGerencia:
    """Consequência aceita da regra literal (decisão do Projeto, 21/12/2026).

    Quem é GERENTE e também COORDENADOR (ou FORMADOR) vigente na mesma gerência é alvo dali, então entra no alcance
    de qualquer gerente, coordenadora ou apoio da gerência. Não ganha nada além do que já tinha sobre o próprio
    deslocamento, que sempre foi livre, e fora da gerência ninguém a alcança.
    """

    @pytest.mark.parametrize("papel_do_ator", ATORES)
    def test_colega_registra_edita_e_apaga_o_deslocamento_de_quem_tem_dois_papeis(self, papel_do_ator, minha):
        dupla = _pessoa("GERENTE", minha)
        _tambem_em(dupla, "COORDENADOR", minha)
        ator = _pessoa(papel_do_ator, minha)
        cliente = _cliente(ator)

        assert dupla.id in _ids(cliente.get(ALVOS_URL, {"papel": "coordenador"}))
        criado = cliente.post(URL, _payload(usuario=dupla.id), format="json")
        assert criado.status_code == 201, criado.data
        viagem = Deslocamento.objects.get(pk=criado.data["id"])
        assert viagem.usuario_id == dupla.id
        log = AuditLog.objects.get(action=AuditLog.Action.CREATE_DESLOCAMENTO, details__deslocamento_id=viagem.id)
        assert (log.usuario_id, log.details["usuario_id"], log.details["delegated"]) == (ator.id, dupla.id, True)
        assert cliente.patch(f"{URL}{viagem.id}/", {"destino": "Crato"}, format="json").status_code == 200
        assert cliente.delete(f"{URL}{viagem.id}/").status_code == 204

    def test_nao_e_alvo_de_si_mesma_alem_do_que_ja_podia(self, minha):
        dupla = _pessoa("GERENTE", minha)
        _tambem_em(dupla, "COORDENADOR", minha)
        cliente = _cliente(dupla)

        assert dupla.id not in _ids(cliente.get(ALVOS_URL, {"papel": "coordenador"}))
        criado = cliente.post(URL, _payload(usuario=dupla.id), format="json")  # escolher a si mesma = o próprio
        assert criado.status_code == 201, criado.data
        log = AuditLog.objects.get(
            action=AuditLog.Action.CREATE_DESLOCAMENTO, details__deslocamento_id=criado.data["id"]
        )
        assert log.details["delegated"] is False

    @pytest.mark.parametrize("papel_do_ator", ATORES)
    def test_quem_age_em_outra_gerencia_nao_alcanca(self, papel_do_ator, minha, outra):
        dupla = _pessoa("GERENTE", minha)
        _tambem_em(dupla, "COORDENADOR", minha)
        de_fora = _pessoa(papel_do_ator, outra)
        assert _recusado(_tentativas(de_fora, dupla), dupla)
