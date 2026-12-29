"""
Testes: choque de horário que avisa em vez de barrar (RD-01, decisões do dono de 02/12 e 07/12/2026).

Motor e guard. Os cinco caminhos que confirmam estão em `test_choque_horario_api.py`.

- `C` (aviso): um ou os dois online com o avaliado SUPER; ou os dois presenciais, mesma cidade e
  projetos sem nada em comum. Todo o resto continua `X`.
- Um par já confirmado não volta a barrar enquanto horário, cidade, online e projetos dos dois
  eventos forem os do momento da confirmação.
- `confirmar_alertas` é uma lista de chaves: um aviso novo nunca é aceito às cegas.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false, reportPrivateUsage=false

from __future__ import annotations

import importlib
from datetime import datetime, timedelta
from datetime import timezone as dt_timezone

from django.db import connection, transaction
from django.db.migrations.operations import AddField
from django.test.utils import CaptureQueriesContext

import pytest

from apps.core.exceptions import AlertasAConfirmarError, ValidationAPIError
from apps.core.models import AvailabilityBlock, Participation, Solicitacao
from apps.core.services.availability_service import check_conflicts_uncached
from apps.core.services.choque_horario import chave_do_aviso, impressao_do_par
from apps.core.services.config_service import bust_cfg
from apps.core.services.solicitacao_availability import enforce_solicitacao_availability
from apps.core.tests.factories import MunicipioFactory, ProjetoFactory, SolicitacaoFactory, UsuarioFactory

pytestmark = pytest.mark.django_db


def _utc(hora: int, minuto: int = 0, dia: int = 10) -> datetime:
    """Março de 2027, em UTC: Fortaleza é UTC-3, tudo no mesmo dia local."""
    return datetime(2027, 3, dia, hora, minuto, tzinfo=dt_timezone.utc)


@pytest.fixture(autouse=True)
def _parametros(settings):
    settings.TRAVEL_BUFFER_MINUTES = 120
    bust_cfg("availability")


@pytest.fixture
def formador():
    return UsuarioFactory(first_name="Bruno", last_name="Formador")


@pytest.fixture
def cidade():
    return MunicipioFactory()


@pytest.fixture
def outra_cidade():
    return MunicipioFactory()


@pytest.fixture
def projeto_a():
    return ProjetoFactory()


@pytest.fixture
def projeto_b():
    return ProjetoFactory()


@pytest.fixture
def projeto_super():
    return ProjetoFactory(super=True)


def _evento(formador, projeto, municipio, *, inicio=None, fim=None, online=False, status="aprovado", **extra):
    evento = SolicitacaoFactory(
        projeto=projeto,
        municipio=municipio,
        inicio=inicio or _utc(12),
        fim=fim or _utc(14),
        is_online=online,
        status=status,
        **extra,
    )
    Participation.objects.create(solicitacao=evento, usuario=formador, role="FORMADOR")
    return evento


def _checar(formador, avaliado):
    return check_conflicts_uncached(
        usuario=formador,
        inicio=avaliado.inicio,
        fim=avaliado.fim,
        municipio=avaliado.municipio,
        exclude_solicitacao_id=avaliado.pk,
        avaliado=avaliado,
    )


def _codigos(resultado):
    return [c.code for c in resultado.conflicts], [w.code for w in resultado.warnings]


def _enforce(avaliado, **kwargs):
    with transaction.atomic():
        return enforce_solicitacao_availability(avaliado, action="create", usuario=avaliado.usuario, **kwargs)


class TestPresencialMesmaCidade:
    def test_projetos_diferentes_avisa(self, formador, projeto_a, projeto_b, cidade):
        outro = _evento(formador, projeto_a, cidade)
        avaliado = _evento(formador, projeto_b, cidade, status="pendente")

        resultado = _checar(formador, avaliado)

        assert resultado.ok is True
        assert _codigos(resultado) == ([], ["C"])
        aviso = resultado.warnings[0]
        assert (aviso.ref_id, aviso.caso, aviso.confirmado) == (outro.pk, "mesma_cidade", False)
        assert aviso.chave == chave_do_aviso(formador.pk, outro.pk, impressao_do_par(avaliado, outro))

    def test_mesmo_projeto_barra(self, formador, projeto_a, cidade):
        _evento(formador, projeto_a, cidade)
        avaliado = _evento(formador, projeto_a, cidade, status="pendente")

        assert _codigos(_checar(formador, avaliado)) == (["X"], [])

    def test_um_projeto_em_comum_barra(self, formador, projeto_a, projeto_b, cidade):
        _evento(formador, projeto_a, cidade, projeto_2=projeto_b)
        avaliado = _evento(formador, projeto_b, cidade, status="pendente")

        assert _codigos(_checar(formador, avaliado)) == (["X"], [])

    def test_cidade_diferente_barra(self, formador, projeto_a, projeto_b, cidade, outra_cidade):
        _evento(formador, projeto_a, cidade)
        avaliado = _evento(formador, projeto_b, outra_cidade, status="pendente")

        assert _codigos(_checar(formador, avaliado)) == (["X"], [])

    def test_sem_cidade_nos_dois_barra(self, formador, projeto_a, projeto_b):
        _evento(formador, projeto_a, None)
        avaliado = _evento(formador, projeto_b, None, status="pendente")

        assert _codigos(_checar(formador, avaliado)) == (["X"], [])

    @pytest.mark.parametrize("online", [False, True])
    @pytest.mark.parametrize("sem_projeto", ["avaliado", "outro"])
    def test_sem_projeto_barra(self, formador, projeto_super, cidade, sem_projeto, online):
        _evento(formador, None if sem_projeto == "outro" else projeto_super, cidade, online=online)
        avaliado = _evento(formador, None if sem_projeto == "avaliado" else projeto_super, cidade, status="pendente")

        assert _codigos(_checar(formador, avaliado)) == (["X"], [])

    def test_historico_aprovado_continua_ocupando(self, formador, projeto_a, cidade):
        _evento(formador, projeto_a, cidade, historico_marcado=True)
        avaliado = _evento(formador, projeto_a, cidade, status="pendente")

        assert _codigos(_checar(formador, avaliado)) == (["X"], [])

    def test_sem_o_evento_avaliado_continua_x(self, formador, projeto_a, cidade):
        _evento(formador, projeto_a, cidade, online=True)

        resultado = check_conflicts_uncached(usuario=formador, inicio=_utc(12), fim=_utc(14), municipio=cidade)

        assert _codigos(resultado) == (["X"], [])


class TestTextoDoOutroEvento:
    """RD-08 (08/12/2026): a mensagem diz o que é o outro evento: projeto(s), cidade e online."""

    INICIO = "(09:00 10/03–11:00 10/03)"

    def test_x_diz_projeto_e_cidade(self, formador, cidade):
        projeto = ProjetoFactory(nome="ACerta Matemática")
        outro = _evento(formador, projeto, cidade)
        avaliado = _evento(formador, projeto, cidade, status="pendente")

        [conflito] = _checar(formador, avaliado).conflicts

        assert conflito.detail == (
            f"Conflita com evento aprovado #{outro.pk} {self.INICIO}: ACerta Matemática, {cidade.nome}-{cidade.uf}."
        )

    def test_aviso_diz_os_projetos_a_cidade_e_online(self, formador, projeto_super, cidade):
        um, dois = ProjetoFactory(nome="Projeto Um"), ProjetoFactory(nome="Projeto Dois")
        outro = _evento(formador, um, cidade, online=True, projeto_2=dois)
        avaliado = _evento(formador, projeto_super, cidade, status="pendente")

        [aviso] = _checar(formador, avaliado).warnings

        assert aviso.detail == (
            f"Conflita com evento aprovado #{outro.pk} {self.INICIO}: "
            f"Projeto Um / Projeto Dois, {cidade.nome}-{cidade.uf}, online. Há evento online."
        )

    @pytest.mark.parametrize("online, resto", [(False, ""), (True, ": online")])
    def test_o_que_falta_fica_de_fora(self, formador, online, resto):
        outro = _evento(formador, None, None, online=online)
        avaliado = _evento(formador, None, None, status="pendente")

        [conflito] = _checar(formador, avaliado).conflicts

        assert conflito.detail == f"Conflita com evento aprovado #{outro.pk} {self.INICIO}{resto}."

    def test_sem_consulta_a_mais_por_evento(self, formador, projeto_a, cidade):
        _evento(formador, projeto_a, cidade, projeto_2=ProjetoFactory())
        avaliado = _evento(formador, projeto_a, cidade, status="pendente")
        _checar(formador, avaliado)  # aquece o cache dos parâmetros

        with CaptureQueriesContext(connection) as com_um:
            _checar(formador, avaliado)
        for _ in range(2):
            _evento(formador, ProjetoFactory(), MunicipioFactory(), projeto_2=ProjetoFactory())
        with CaptureQueriesContext(connection) as com_tres:
            assert len(_checar(formador, avaliado).conflicts) == 3

        assert len(com_tres) == len(com_um)

    def test_o_texto_muda_e_a_chave_nao(self, formador, projeto_a, projeto_b, cidade):
        """A chave sai do estado dos eventos, não do texto: renomear não desfaz a confirmação."""
        _evento(formador, projeto_a, cidade)
        avaliado = _evento(formador, projeto_b, cidade, status="pendente")
        [antes] = _checar(formador, avaliado).warnings

        projeto_a.nome = "Nome Novo"
        projeto_a.save(update_fields=["nome"])
        cidade.nome = "Cidade Nova"
        cidade.save(update_fields=["nome"])
        [depois] = _checar(formador, Solicitacao.objects.get(pk=avaliado.pk)).warnings

        assert "Nome Novo, Cidade Nova-" in depois.detail
        assert depois.detail != antes.detail
        assert depois.chave == antes.chave


class TestOnline:
    @pytest.mark.parametrize("online_avaliado, online_outro", [(True, True), (True, False), (False, True)])
    @pytest.mark.parametrize("mesmo_projeto", [True, False])
    def test_avaliado_super_avisa(
        self, formador, projeto_super, projeto_a, cidade, online_avaliado, online_outro, mesmo_projeto
    ):
        _evento(formador, projeto_super if mesmo_projeto else projeto_a, cidade, online=online_outro)
        avaliado = _evento(
            formador,
            projeto_super,
            cidade,
            inicio=_utc(13, 59),
            fim=_utc(16),
            online=online_avaliado,
            status="pendente",
        )

        resultado = _checar(formador, avaliado)

        assert _codigos(resultado) == ([], ["C"])
        assert resultado.warnings[0].caso == "online"
        assert resultado.warnings[0].detail.endswith(". Há evento online.")

    @pytest.mark.parametrize("online_avaliado, online_outro", [(True, True), (True, False), (False, True)])
    @pytest.mark.parametrize("mesmo_projeto", [True, False])
    def test_avaliado_nao_super_barra_mesmo_com_cruzamento_em_parte(
        self, formador, projeto_a, projeto_super, cidade, online_avaliado, online_outro, mesmo_projeto
    ):
        """Vale o fluxo do evento avaliado, nunca o do outro."""
        _evento(formador, projeto_a if mesmo_projeto else projeto_super, cidade, online=online_outro)
        avaliado = _evento(
            formador, projeto_a, cidade, inicio=_utc(13, 59), fim=_utc(16), online=online_avaliado, status="pendente"
        )

        assert _codigos(_checar(formador, avaliado)) == (["X"], [])

    def test_cidades_diferentes_com_um_online_avisa(self, formador, projeto_super, projeto_a, cidade, outra_cidade):
        _evento(formador, projeto_a, cidade)
        avaliado = _evento(formador, projeto_super, outra_cidade, online=True, status="pendente")

        assert _codigos(_checar(formador, avaliado)) == ([], ["C"])

    def test_bloqueio_junto_continua_barrando(self, formador, projeto_super, cidade):
        _evento(formador, projeto_super, cidade, online=True)
        AvailabilityBlock.objects.create(
            usuario=formador, inicio=_utc(11), fim=_utc(15), tipo="T", status="aprovado", motivo="férias"
        )
        avaliado = _evento(formador, projeto_super, cidade, status="pendente")

        resultado = _checar(formador, avaliado)

        assert resultado.ok is False
        assert _codigos(resultado) == (["T"], ["C"])


def _confirmacao(formador, de, para):
    """A entrada que o guard grava em `de` sobre o evento `para`."""
    return {
        "usuario_id": formador.pk,
        "outro_id": para.pk,
        "caso": "online",
        "impressao": impressao_do_par(de, para),
        "por": formador.pk,
        "em": "2027-03-01T12:00:00+00:00",
    }


class TestParConfirmado:
    def test_impressao_nao_depende_da_ordem(self, formador, projeto_a, projeto_b, cidade):
        a = _evento(formador, projeto_a, cidade)
        b = _evento(formador, projeto_b, cidade, inicio=_utc(13), fim=_utc(15))

        assert impressao_do_par(a, b) == impressao_do_par(b, a)

    @pytest.mark.parametrize("gravada_no", ["avaliado", "outro"])
    def test_confirmado_nao_volta_a_barrar_o_lado_nao_super(
        self, formador, projeto_super, projeto_a, cidade, gravada_no
    ):
        online = _evento(formador, projeto_super, cidade, online=True)
        presencial = _evento(formador, projeto_a, cidade)
        dono, alvo = (presencial, online) if gravada_no == "avaliado" else (online, presencial)
        Solicitacao.objects.filter(pk=dono.pk).update(alertas_confirmados=[_confirmacao(formador, dono, alvo)])
        presencial.refresh_from_db()

        resultado = _checar(formador, presencial)

        assert _codigos(resultado) == ([], ["C"])
        assert resultado.warnings[0].confirmado is True

    @pytest.mark.parametrize(
        "mudanca, depois",
        [
            ({"fim": datetime(2027, 3, 10, 15, tzinfo=dt_timezone.utc)}, (["X"], [])),
            # Sem o online, o par é presencial na mesma cidade com outro projeto: aviso novo, não confirmado.
            ({"is_online": False}, ([], ["C"])),
        ],
    )
    def test_mudou_o_estado_a_regra_volta_a_valer(self, formador, projeto_super, projeto_a, cidade, mudanca, depois):
        online = _evento(formador, projeto_super, cidade, online=True)
        presencial = _evento(formador, projeto_super, cidade)
        Solicitacao.objects.filter(pk=online.pk).update(
            alertas_confirmados=[_confirmacao(formador, online, presencial)]
        )
        Solicitacao.objects.filter(pk=online.pk).update(**mudanca)
        presencial.projeto = projeto_a  # o lado avaliado agora é NAO_SUPER
        presencial.save()

        resultado = _checar(formador, presencial)

        assert _codigos(resultado) == depois
        assert not any(w.confirmado for w in resultado.warnings)

    def test_outra_pessoa_nao_herda(self, formador, projeto_super, projeto_a, cidade):
        outra = UsuarioFactory()
        online = _evento(formador, projeto_super, cidade, online=True)
        presencial = _evento(formador, projeto_a, cidade, status="pendente")
        Participation.objects.create(solicitacao=online, usuario=outra, role="FORMADOR")
        presencial.alertas_confirmados = [_confirmacao(formador, presencial, online)]

        assert _codigos(_checar(outra, presencial)) == (["X"], [])


class TestGuard:
    def _par_com_aviso(self, formador, projeto_a, projeto_b, cidade):
        outro = _evento(formador, projeto_a, cidade)
        avaliado = _evento(formador, projeto_b, cidade, status="pendente")
        return avaliado, outro

    def _alertas(self, avaliado):
        with pytest.raises(AlertasAConfirmarError) as erro:
            _enforce(avaliado)
        return erro.value

    def test_sem_confirmar_409_com_a_lista(self, formador, projeto_a, projeto_b, cidade):
        avaliado, outro = self._par_com_aviso(formador, projeto_a, projeto_b, cidade)

        erro = self._alertas(avaliado)

        assert (erro.status_code, erro.code) == (409, "alertas_a_confirmar")
        [alerta] = erro.details["alertas"]
        assert alerta["usuario_id"] == formador.pk
        assert alerta["usuario_nome"] == "Bruno Formador"
        assert (alerta["code"], alerta["ref_id"], alerta["caso"]) == ("C", outro.pk, "mesma_cidade")
        assert alerta["chave"]
        avaliado.refresh_from_db()
        assert avaliado.alertas_confirmados == []

    def test_confirmado_grava_so_no_avaliado(self, formador, projeto_a, projeto_b, cidade):
        avaliado, outro = self._par_com_aviso(formador, projeto_a, projeto_b, cidade)
        chave = self._alertas(avaliado).details["alertas"][0]["chave"]
        quem = UsuarioFactory()

        guard = _enforce(avaliado, confirmar_alertas=[chave, "chave-que-sobra"], por=quem.pk)

        # No mesmo objeto (o save() completo da aprovação não pode devolver o valor antigo).
        [entrada] = avaliado.alertas_confirmados
        assert (entrada["usuario_id"], entrada["outro_id"], entrada["por"]) == (formador.pk, outro.pk, quem.pk)
        assert entrada["impressao"] == impressao_do_par(avaliado, outro)
        assert entrada["em"]
        assert guard.confirmados_agora == [entrada]
        avaliado.refresh_from_db()
        outro.refresh_from_db()
        assert avaliado.alertas_confirmados == [entrada]
        assert outro.alertas_confirmados == []

    def test_ja_confirmado_nao_pede_de_novo_nem_grava_de_novo(self, formador, projeto_a, projeto_b, cidade):
        avaliado, _ = self._par_com_aviso(formador, projeto_a, projeto_b, cidade)
        chave = self._alertas(avaliado).details["alertas"][0]["chave"]
        _enforce(avaliado, confirmar_alertas=[chave])
        antes = list(avaliado.alertas_confirmados)

        guard = _enforce(avaliado)

        assert guard.confirmados_agora == []
        assert avaliado.alertas_confirmados == antes

    def test_um_aviso_novo_nao_e_aceito_as_cegas(self, formador, projeto_a, projeto_b, cidade):
        avaliado, _ = self._par_com_aviso(formador, projeto_a, projeto_b, cidade)
        chave = self._alertas(avaliado).details["alertas"][0]["chave"]
        _evento(formador, ProjetoFactory(), cidade, inicio=_utc(13), fim=_utc(15))

        with pytest.raises(AlertasAConfirmarError) as erro:
            _enforce(avaliado, confirmar_alertas=[chave])

        # A lista atual inteira, inclusive o já confirmado nesta requisição.
        assert len(erro.value.details["alertas"]) == 2

    def test_conflito_junto_e_400_e_nada_e_gravado(self, formador, projeto_a, projeto_b, cidade):
        avaliado, _ = self._par_com_aviso(formador, projeto_a, projeto_b, cidade)
        chave = self._alertas(avaliado).details["alertas"][0]["chave"]
        _evento(formador, projeto_b, cidade, inicio=_utc(13), fim=_utc(15))  # mesmo projeto: X

        with pytest.raises(ValidationAPIError) as erro:
            _enforce(avaliado, confirmar_alertas=[chave])

        assert erro.value.code == "availability_conflict"
        assert [a["code"] for a in erro.value.details["alertas"]] == ["C"]
        avaliado.refresh_from_db()
        assert avaliado.alertas_confirmados == []

    def test_poda_o_que_deixou_de_valer(self, formador, projeto_a, projeto_b, cidade):
        avaliado, outro = self._par_com_aviso(formador, projeto_a, projeto_b, cidade)
        chave = self._alertas(avaliado).details["alertas"][0]["chave"]
        _enforce(avaliado, confirmar_alertas=[chave])

        Solicitacao.objects.filter(pk=outro.pk).update(inicio=_utc(20), fim=_utc(21))
        _enforce(avaliado)

        avaliado.refresh_from_db()
        assert avaliado.alertas_confirmados == []

    def test_irmao_pendente_nao_apaga_a_confirmacao(self, formador, projeto_a, projeto_b, cidade):
        """A entrada vale pelo estado das duas linhas, não por o outro evento já ocupar a agenda."""
        avaliado, outro = self._par_com_aviso(formador, projeto_a, projeto_b, cidade)
        chave = self._alertas(avaliado).details["alertas"][0]["chave"]
        _enforce(avaliado, confirmar_alertas=[chave])
        Solicitacao.objects.filter(pk=outro.pk).update(status="pendente")

        _enforce(avaliado)

        avaliado.refresh_from_db()
        assert [e["outro_id"] for e in avaliado.alertas_confirmados] == [outro.pk]

    def test_movido_e_desmovido_volta_a_valer(self, formador, projeto_a, projeto_b, cidade):
        """Intencional: a situação é idêntica à que foi confirmada."""
        avaliado, outro = self._par_com_aviso(formador, projeto_a, projeto_b, cidade)
        chave = self._alertas(avaliado).details["alertas"][0]["chave"]
        _enforce(avaliado, confirmar_alertas=[chave])

        Solicitacao.objects.filter(pk=outro.pk).update(fim=_utc(14) + timedelta(hours=1))
        assert _checar(formador, avaliado).warnings[0].confirmado is False
        Solicitacao.objects.filter(pk=outro.pk).update(fim=_utc(14))

        assert _checar(formador, avaliado).warnings[0].confirmado is True


def test_migracao_0145_so_schema():
    """Só AddField com `db_default`: a versão anterior do código segue gravando durante a troca."""
    [operacao] = importlib.import_module(
        "apps.core.migrations.0145_solicitacao_alertas_confirmados"
    ).Migration.operations

    assert isinstance(operacao, AddField)
    assert (operacao.name, operacao.field.db_default, operacao.field.editable) == ("alertas_confirmados", [], False)
