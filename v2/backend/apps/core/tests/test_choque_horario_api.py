"""
Testes: confirmar o choque de horário pela API (RD-01 com aviso; decisões do dono de 02/12 e 07/12/2026).

Os cinco caminhos que confirmam (criar, lote, editar, aprovar, aprovar em lote), o registro
`alertas_confirmados` e quem usa o guard sem barrar (cópia do Google, publicação, import).
O motor e o guard estão em `test_choque_horario.py`.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false, reportUnknownLambdaType=false, reportPrivateUsage=false

from __future__ import annotations

from datetime import datetime
from datetime import timezone as dt_timezone
from unittest.mock import patch

from rest_framework.test import APIClient

import pytest

from apps.core.models import AuditLog, Gerencia, Participation, Solicitacao
from apps.core.services.config_service import bust_cfg
from apps.core.tests.factories import (
    GerenciaFactory,
    MunicipioFactory,
    ProjetoFactory,
    SolicitacaoFactory,
    TipoEventoFactory,
    UsuarioFactory,
    com_papel,
    com_perfil,
    liberar_par,
)

pytestmark = pytest.mark.django_db

URL = "/api/solicitacoes/"
URL_LOTE = "/api/solicitacoes/lote/"


def _utc(hora: int, minuto: int = 0, dia: int = 10) -> datetime:
    return datetime(2027, 3, dia, hora, minuto, tzinfo=dt_timezone.utc)


@pytest.fixture(autouse=True)
def _parametros(settings):
    settings.TRAVEL_BUFFER_MINUTES = 120
    bust_cfg("availability")


@pytest.fixture
def gerencia():
    return GerenciaFactory(pergunta_avaliar_formador=False)


@pytest.fixture
def cidade():
    return MunicipioFactory()


@pytest.fixture
def tipo_evento():
    return TipoEventoFactory(nome="Formação Choque")


def _projeto(gerencia, cidade, nome, fluxo="NAO_SUPER"):
    projeto = ProjetoFactory(nome=nome, fluxo=fluxo, gerencia=gerencia)
    liberar_par(cidade, projeto)
    return projeto


@pytest.fixture
def projeto_a(gerencia, cidade):
    return _projeto(gerencia, cidade, "Choque A")


@pytest.fixture
def projeto_b(gerencia, cidade):
    return _projeto(gerencia, cidade, "Choque B")


@pytest.fixture
def super_a(gerencia, cidade):
    return _projeto(gerencia, cidade, "Choque SUPER A", "SUPER")


@pytest.fixture
def super_b(gerencia, cidade):
    return _projeto(gerencia, cidade, "Choque SUPER B", "SUPER")


@pytest.fixture
def coordenador(gerencia):
    user = UsuarioFactory(first_name="Ana", last_name="Coordenadora")
    com_papel(user, "COORDENADOR", gerencia)
    return user


@pytest.fixture
def formador(gerencia):
    user = UsuarioFactory(first_name="Bruno", last_name="Formador")
    com_papel(user, "FORMADOR", gerencia)
    return user


@pytest.fixture
def aprovador():
    return UsuarioFactory(first_name="Diva", last_name="Aprovadora", is_superuser=True, is_staff=True)


def _client(user) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def _payload(projeto, cidade, tipo_evento, formador, *, inicio=None, fim=None, **extra):
    return {
        "projeto": projeto.pk,
        "municipio": cidade.pk,
        "tipo_evento": tipo_evento.pk,
        "coordenador_acompanha": False,
        "inicio": (inicio or _utc(12)).isoformat(),
        "fim": (fim or _utc(14)).isoformat(),
        "extra_participants": {"formador_ids": [formador.pk]},
        **extra,
    }


def _evento(formador, projeto, cidade, *, inicio=None, fim=None, status="aprovado", **extra):
    evento = SolicitacaoFactory(
        projeto=projeto, municipio=cidade, inicio=inicio or _utc(12), fim=fim or _utc(14), status=status, **extra
    )
    Participation.objects.create(solicitacao=evento, usuario=formador, role="FORMADOR")
    return evento


def _chaves(resposta):
    assert resposta.status_code == 409, resposta.data
    assert resposta.data["code"] == "alertas_a_confirmar"
    return [a["chave"] for a in resposta.data["errors"]["alertas"]]


def _logs(solicitacao_id, action):
    return list(
        AuditLog.objects.filter(
            model_name="Solicitacao", action=action, details__solicitacao_id=solicitacao_id
        ).order_by("pk")
    )


class TestCriar:
    def test_sem_confirmar_409_e_nada_e_criado(self, coordenador, formador, projeto_a, projeto_b, cidade, tipo_evento):
        _evento(formador, projeto_a, cidade)
        antes = Solicitacao.objects.count()

        resposta = _client(coordenador).post(URL, _payload(projeto_b, cidade, tipo_evento, formador), format="json")

        assert _chaves(resposta)
        assert Solicitacao.objects.count() == antes

    def test_nao_super_confirmado_nasce_aprovado_com_a_marca(
        self, coordenador, formador, projeto_a, projeto_b, cidade, tipo_evento
    ):
        outro = _evento(formador, projeto_a, cidade)
        corpo = _payload(projeto_b, cidade, tipo_evento, formador)
        chaves = _chaves(_client(coordenador).post(URL, corpo, format="json"))

        resposta = _client(coordenador).post(URL, {**corpo, "confirmar_alertas": chaves}, format="json")

        assert resposta.status_code == 201, resposta.data
        criada = Solicitacao.objects.get(pk=resposta.data["id"])
        assert criada.status == "aprovado"
        [entrada] = criada.alertas_confirmados
        assert (entrada["outro_id"], entrada["usuario_id"], entrada["por"]) == (
            outro.pk,
            formador.pk,
            coordenador.pk,
        )
        [log] = _logs(criada.pk, AuditLog.Action.CREATE)
        assert [a["outro_id"] for a in log.details["alertas_confirmados"]] == [outro.pk]
        # O que a tela lê: quem confirmou, pelo nome, nunca o login.
        [na_resposta] = _client(coordenador).get(f"{URL}{criada.pk}/").data["alertas_confirmados"]
        assert na_resposta["por_nome"] == "Ana Coordenadora"
        assert na_resposta["caso"] == "mesma_cidade"
        assert "impressao" not in na_resposta

    def test_online_super_confirmado_nasce_pendente_e_registrado(
        self, coordenador, formador, super_a, cidade, tipo_evento
    ):
        _evento(formador, super_a, cidade)
        corpo = _payload(super_a, cidade, tipo_evento, formador, is_online=True)
        chaves = _chaves(_client(coordenador).post(URL, corpo, format="json"))

        resposta = _client(coordenador).post(URL, {**corpo, "confirmar_alertas": chaves}, format="json")

        assert resposta.status_code == 201, resposta.data
        criada = Solicitacao.objects.get(pk=resposta.data["id"])
        assert criada.status == "pendente"
        assert len(criada.alertas_confirmados) == 1
        [log] = _logs(criada.pk, AuditLog.Action.CREATE)
        assert log.details["alertas_confirmados"]

    def test_online_nao_super_barra_mesmo_com_a_chave(self, coordenador, formador, projeto_a, cidade, tipo_evento):
        _evento(formador, projeto_a, cidade)
        corpo = _payload(projeto_a, cidade, tipo_evento, formador, is_online=True, confirmar_alertas=["x"])

        resposta = _client(coordenador).post(URL, corpo, format="json")

        assert resposta.status_code == 400
        assert resposta.data["code"] == "availability_conflict"

    def test_registro_forjado_pelo_corpo_nao_e_gravado(self, coordenador, formador, projeto_a, cidade, tipo_evento):
        forjado = [{"usuario_id": formador.pk, "outro_id": 1, "caso": "online", "impressao": "x"}]

        resposta = _client(coordenador).post(
            URL, _payload(projeto_a, cidade, tipo_evento, formador, alertas_confirmados=forjado), format="json"
        )

        assert resposta.status_code == 201, resposta.data
        criada = Solicitacao.objects.get(pk=resposta.data["id"])
        assert criada.alertas_confirmados == []
        _client(coordenador).patch(f"{URL}{criada.pk}/", {"alertas_confirmados": forjado}, format="json")
        criada.refresh_from_db()
        assert criada.alertas_confirmados == []

    @pytest.mark.parametrize("valor", ["abc", {"a": 1}, [{"a": 1}]])
    def test_confirmar_alertas_com_formato_errado_e_400(
        self, coordenador, formador, projeto_a, cidade, tipo_evento, valor
    ):
        resposta = _client(coordenador).post(
            URL, _payload(projeto_a, cidade, tipo_evento, formador, confirmar_alertas=valor), format="json"
        )

        assert resposta.status_code == 400


class TestLote:
    def _enviar(self, quem, eventos, **extra):
        return _client(quem).post(URL_LOTE, {"eventos": eventos, **extra}, format="json")

    def _itens(self, resposta):
        assert resposta.status_code == 400, resposta.data
        assert resposta.data["code"] == "lote_invalido"
        return {item["indice"]: item for item in resposta.data["errors"]["itens"]}

    def test_choque_com_o_banco_vira_item_a_confirmar(
        self, coordenador, formador, projeto_a, projeto_b, cidade, tipo_evento
    ):
        outro = _evento(formador, projeto_a, cidade)
        eventos = [
            _payload(projeto_b, cidade, tipo_evento, formador, inicio=_utc(8), fim=_utc(9)),
            _payload(projeto_b, cidade, tipo_evento, formador),
        ]
        antes = Solicitacao.objects.count()

        itens = self._itens(self._enviar(coordenador, eventos))

        assert list(itens) == [1]
        assert itens[1]["code"] == "alertas_a_confirmar"
        assert [a["ref_id"] for a in itens[1]["alertas"]] == [outro.pk]
        assert "blocked_participants" not in itens[1]
        assert Solicitacao.objects.count() == antes

        resposta = self._enviar(coordenador, eventos, confirmar_alertas=[a["chave"] for a in itens[1]["alertas"]])

        assert resposta.status_code == 201, resposta.data
        criada = Solicitacao.objects.get(pk=resposta.data["eventos"][1]["id"])
        assert [e["outro_id"] for e in criada.alertas_confirmados] == [outro.pk]

    def test_aviso_entre_irmaos_do_lote(self, coordenador, formador, projeto_a, projeto_b, cidade, tipo_evento):
        eventos = [
            _payload(projeto_a, cidade, tipo_evento, formador),
            _payload(projeto_b, cidade, tipo_evento, formador),
        ]

        itens = self._itens(self._enviar(coordenador, eventos))

        assert sorted(itens) == [0, 1]
        assert all(i["code"] == "alertas_a_confirmar" for i in itens.values())
        assert "evento 2 desta lista" in itens[0]["alertas"][0]["detail"]
        assert "evento 1 desta lista" in itens[1]["alertas"][0]["detail"]
        chaves = [a["chave"] for i in itens.values() for a in i["alertas"]]
        assert len(set(chaves)) == 2

        resposta = self._enviar(coordenador, eventos, confirmar_alertas=chaves)

        # A chave é a mesma no reenvio, apesar de o rollback ter queimado os ids.
        assert resposta.status_code == 201, resposta.data
        ids = [e["id"] for e in resposta.data["eventos"]]
        primeira, segunda = (Solicitacao.objects.get(pk=pk) for pk in ids)
        assert [e["outro_id"] for e in primeira.alertas_confirmados] == [segunda.pk]
        assert [e["outro_id"] for e in segunda.alertas_confirmados] == [primeira.pk]

    @pytest.mark.parametrize("ordem", ["super_primeiro", "nao_super_primeiro"])
    def test_online_super_com_nao_super_barra_nas_duas_ordens(
        self, ordem, coordenador, formador, super_a, projeto_a, cidade, tipo_evento
    ):
        """Nada é gravado antes de checar todos: o resultado não depende da ordem da lista."""
        projetos = [super_a, projeto_a] if ordem == "super_primeiro" else [projeto_a, super_a]
        eventos = [_payload(p, cidade, tipo_evento, formador, is_online=True) for p in projetos]
        itens = self._itens(self._enviar(coordenador, eventos))
        do_super = projetos.index(super_a)

        assert itens[do_super]["code"] == "alertas_a_confirmar"
        assert itens[1 - do_super]["code"] == "availability_conflict"

        chaves = [a["chave"] for a in itens[do_super]["alertas"]]
        itens = self._itens(self._enviar(coordenador, eventos, confirmar_alertas=chaves))

        assert list(itens) == [1 - do_super]
        assert itens[1 - do_super]["code"] == "availability_conflict"


class TestEditar:
    def _editar(self, quem, evento, **corpo):
        return _client(quem).patch(f"{URL}{evento.pk}/", corpo, format="json")

    def _proprio(self, coordenador, formador, projeto, cidade, **extra):
        return _evento(formador, projeto, cidade, usuario=coordenador, coordenador=coordenador, **extra)

    def test_409_e_depois_salva_com_a_chave(self, coordenador, formador, projeto_a, projeto_b, cidade):
        outro = _evento(formador, projeto_a, cidade)
        meu = self._proprio(coordenador, formador, projeto_b, cidade, inicio=_utc(16), fim=_utc(18))
        mudanca = {"inicio": _utc(13).isoformat(), "fim": _utc(15).isoformat()}
        chaves = _chaves(self._editar(coordenador, meu, **mudanca))
        meu.refresh_from_db()
        assert meu.inicio == _utc(16)

        resposta = self._editar(coordenador, meu, **mudanca, confirmar_alertas=chaves)

        assert resposta.status_code == 200, resposta.data
        meu.refresh_from_db()
        assert [e["outro_id"] for e in meu.alertas_confirmados] == [outro.pk]
        assert [a["outro_id"] for a in resposta.data["alertas_confirmados"]] == [outro.pk]
        [log] = _logs(meu.pk, AuditLog.Action.UPDATE)
        assert [a["outro_id"] for a in log.details["alertas_confirmados"]] == [outro.pk]

    def test_o_outro_lado_do_par_confirmado_se_edita_sem_barrar(
        self, coordenador, formador, super_a, projeto_a, cidade, tipo_evento
    ):
        """O SUPER online confirmou; o NAO_SUPER presencial (que sozinho daria X) segue editável."""
        primeiro = self._proprio(coordenador, formador, projeto_a, cidade)
        corpo = _payload(super_a, cidade, tipo_evento, formador, is_online=True)
        chaves = _chaves(_client(coordenador).post(URL, corpo, format="json"))
        segundo = _client(coordenador).post(URL, {**corpo, "confirmar_alertas": chaves}, format="json")
        Solicitacao.objects.filter(pk=segundo.data["id"]).update(status="aprovado")

        resposta = self._editar(coordenador, primeiro, observacoes="corrigido")

        assert resposta.status_code == 200, resposta.data

        resposta = self._editar(coordenador, primeiro, fim=_utc(15).isoformat())

        assert resposta.status_code == 400
        assert resposta.data["code"] == "availability_conflict"

    def test_super_aprovada_que_vira_online_volta_para_aprovacao(
        self, coordenador, formador, super_a, projeto_a, cidade
    ):
        _evento(formador, projeto_a, cidade, inicio=_utc(13), fim=_utc(15))
        # Antes da edição o par era presencial na mesma cidade; o choque online nasce com ela.
        meu = self._proprio(coordenador, formador, super_a, cidade)
        chaves = _chaves(self._editar(coordenador, meu, is_online=True))

        resposta = self._editar(coordenador, meu, is_online=True, confirmar_alertas=chaves)

        assert resposta.status_code == 200, resposta.data
        assert resposta.data["status"] == "pendente"
        [log] = _logs(meu.pk, AuditLog.Action.UPDATE)
        assert log.details["reaprovacao"] == {"campos": ["choque_online"]}

    def test_quem_virou_online_nao_aprova_o_que_voltou_para_aprovacao(
        self, coordenador, formador, super_a, projeto_a, cidade
    ):
        """PA-02: a edição que criou o choque online também é "quem editou não decide"."""
        dat, _ = Gerencia.objects.get_or_create(nome="GERENCIA DAT", defaults={"nome_setor": "DAT"})
        com_perfil(dat, Gerencia.Perfil.ADMIN_OPERACIONAL)
        editora, outra = UsuarioFactory(), UsuarioFactory()
        com_papel(editora, "EQUIPE", dat)
        com_papel(outra, "EQUIPE", dat)
        _evento(formador, projeto_a, cidade, inicio=_utc(13), fim=_utc(15))
        meu = self._proprio(coordenador, formador, super_a, cidade)
        chaves = _chaves(self._editar(editora, meu, is_online=True))
        resposta = self._editar(editora, meu, is_online=True, confirmar_alertas=chaves)
        assert resposta.data["status"] == "pendente", resposta.data

        individual = _client(editora).patch(f"{URL}{meu.pk}/approve/", {}, format="json")
        em_lote = _client(editora).post(f"{URL}batch-approve/", {"ids": [meu.pk]}, format="json")

        assert (individual.status_code, individual.data["code"]) == (403, "edited_by_approver_forbidden")
        assert [e["code"] for e in em_lote.data["errors"]] == ["edited_by_approver_forbidden"]
        meu.refresh_from_db()
        assert meu.status == "pendente"
        assert _client(outra).patch(f"{URL}{meu.pk}/approve/", {}, format="json").status_code == 200

    def test_nao_super_nao_e_afetado_pela_trava_de_quem_virou_online(self, coordenador, formador, projeto_a, cidade):
        """Decisão do dono (07/12/2026): quem editou para online só aprova "se for do fluxo NAO_SUPER"."""
        dat, _ = Gerencia.objects.get_or_create(nome="GERENCIA DAT", defaults={"nome_setor": "DAT"})
        com_perfil(dat, Gerencia.Perfil.ADMIN_OPERACIONAL)
        editora = UsuarioFactory()
        com_papel(editora, "EQUIPE", dat)

        # Com choque, o NAO_SUPER barra como antes: não há o que confirmar nem volta para aprovação.
        _evento(formador, projeto_a, cidade, inicio=_utc(13), fim=_utc(15))
        com_choque = self._proprio(coordenador, formador, projeto_a, cidade)
        resposta = self._editar(editora, com_choque, is_online=True)
        assert (resposta.status_code, resposta.data["code"]) == (400, "availability_conflict")
        assert _logs(com_choque.pk, AuditLog.Action.UPDATE) == []

        # Pendente (sem compra) que ela mesma virou online: continua podendo aprovar.
        pendente = self._proprio(
            coordenador, formador, projeto_a, cidade, inicio=_utc(18), fim=_utc(20), status="pendente"
        )
        assert self._editar(editora, pendente, is_online=True).status_code == 200
        aprovacao = _client(editora).patch(f"{URL}{pendente.pk}/approve/", {}, format="json")
        assert aprovacao.status_code == 200, aprovacao.data

    def test_vira_online_podendo_estar_no_google_e_recusada(self, coordenador, formador, super_a, projeto_a, cidade):
        _evento(formador, projeto_a, cidade, inicio=_utc(13), fim=_utc(15))
        meu = self._proprio(coordenador, formador, super_a, cidade, external_event_id="evento-de-teste")

        resposta = self._editar(coordenador, meu, is_online=True)

        assert resposta.status_code == 400
        assert "Google" in str(resposta.data)
        meu.refresh_from_db()
        assert (meu.is_online, meu.status, meu.alertas_confirmados) == (False, "aprovado", [])

    def test_choque_antigo_nunca_confirmado_continua_aprovada(self, coordenador, formador, super_a, projeto_a, cidade):
        """Padrão adotado (a confirmar pelo dono): o que não é campo de reaprovação não reabre a aprovação."""
        _evento(formador, projeto_a, cidade, is_online=True)
        meu = self._proprio(coordenador, formador, super_a, cidade, external_event_id="evento-de-teste")
        chaves = _chaves(self._editar(coordenador, meu, observacoes="nova"))

        resposta = self._editar(coordenador, meu, observacoes="nova", confirmar_alertas=chaves)

        assert resposta.status_code == 200, resposta.data
        assert resposta.data["status"] == "aprovado"

    def test_choque_ja_online_que_o_proprio_vira_online_continua_aprovada(
        self, coordenador, formador, super_a, projeto_a, cidade
    ):
        """O outro já era online: o choque online não nasceu desta edição."""
        _evento(formador, projeto_a, cidade, is_online=True)
        meu = self._proprio(coordenador, formador, super_a, cidade)
        chaves = _chaves(self._editar(coordenador, meu, is_online=True))

        resposta = self._editar(coordenador, meu, is_online=True, confirmar_alertas=chaves)

        assert resposta.data["status"] == "aprovado", resposta.data


class TestAprovar:
    def _pendente(self, formador, projeto, cidade, **extra):
        return _evento(formador, projeto, cidade, status="pendente", **extra)

    def test_409_e_depois_aprova_registrando_quem_confirmou(self, aprovador, formador, super_a, projeto_a, cidade):
        outro = _evento(formador, projeto_a, cidade)
        pendente = self._pendente(formador, super_a, cidade, is_online=True)
        chaves = _chaves(_client(aprovador).patch(f"{URL}{pendente.pk}/approve/", {}, format="json"))
        pendente.refresh_from_db()
        assert pendente.status == "pendente"

        resposta = _client(aprovador).patch(
            f"{URL}{pendente.pk}/approve/", {"reason": "ok", "confirmar_alertas": chaves}, format="json"
        )

        assert resposta.status_code == 200, resposta.data
        pendente.refresh_from_db()
        assert pendente.status == "aprovado"
        [entrada] = pendente.alertas_confirmados
        assert (entrada["outro_id"], entrada["por"]) == (outro.pk, aprovador.pk)
        [log] = _logs(pendente.pk, AuditLog.Action.APPROVE)
        assert [a["outro_id"] for a in log.details["alertas_confirmados"]] == [outro.pk]

    def test_quem_aprova_nao_reconfirma_o_que_nao_mudou(
        self, coordenador, aprovador, formador, super_a, cidade, tipo_evento
    ):
        _evento(formador, super_a, cidade)
        corpo = _payload(super_a, cidade, tipo_evento, formador, is_online=True)
        chaves = _chaves(_client(coordenador).post(URL, corpo, format="json"))
        criada = _client(coordenador).post(URL, {**corpo, "confirmar_alertas": chaves}, format="json")

        resposta = _client(aprovador).patch(f"{URL}{criada.data['id']}/approve/", {}, format="json")

        assert resposta.status_code == 200, resposta.data
        [log] = _logs(criada.data["id"], AuditLog.Action.APPROVE)
        assert "alertas_confirmados" not in log.details

    def test_em_lote_o_item_a_confirmar_nao_derruba_o_resto(self, aprovador, formador, super_a, projeto_a, cidade):
        _evento(formador, projeto_a, cidade)
        com_aviso = self._pendente(formador, super_a, cidade, is_online=True)
        livre = self._pendente(formador, super_a, cidade, inicio=_utc(18), fim=_utc(19))
        ids = [com_aviso.pk, livre.pk]

        resposta = _client(aprovador).post(f"{URL}batch-approve/", {"ids": ids}, format="json")

        assert resposta.status_code == 200, resposta.data
        assert resposta.data["approved"] == 1
        [item] = resposta.data["errors"]
        assert (item["id"], item["code"]) == (com_aviso.pk, "alertas_a_confirmar")

        resposta = _client(aprovador).post(
            f"{URL}batch-approve/",
            {"ids": [com_aviso.pk], "confirmar_alertas": [a["chave"] for a in item["alertas"]]},
            format="json",
        )

        assert resposta.data == {"approved": 1, "errors": []}
        [log] = _logs(com_aviso.pk, AuditLog.Action.APPROVE)
        assert log.details["alertas_confirmados"]

    def test_em_lote_aviso_que_nasce_no_proprio_lote_nao_passa_as_cegas(
        self, aprovador, formador, super_a, super_b, cidade
    ):
        """O 2º só enxerga o 1º depois de o lote aprová-lo: ninguém viu esse aviso antes de clicar."""
        primeiro = self._pendente(formador, super_a, cidade)
        segundo = self._pendente(formador, super_b, cidade)

        resposta = _client(aprovador).post(f"{URL}batch-approve/", {"ids": [primeiro.pk, segundo.pk]}, format="json")

        assert resposta.data["approved"] == 1
        assert [(e["id"], e["code"]) for e in resposta.data["errors"]] == [(segundo.pk, "alertas_a_confirmar")]


class TestSemBarrar:
    """Quem usa o guard sem responder à tela: o aviso sem confirmação não some."""

    def test_publicacao_registra_no_log(self, formador, projeto_a, projeto_b, cidade):
        from apps.core.services.solicitacao_publish import _warn_if_participants_unavailable

        _evento(formador, projeto_a, cidade)
        evento = _evento(formador, projeto_b, cidade)

        with patch("apps.core.services.solicitacao_publish.logger") as log:
            _warn_if_participants_unavailable(evento)

        [chamada] = log.warning.call_args_list
        assert chamada.kwargs["extra"]["blocked_usuario_ids"] == [formador.pk]


class TestPrevia:
    URL = "/api/availability/check-many/"

    def _previa(self, quem, formador, cidade, **extra):
        corpo = {
            "usuarios_ids": [formador.pk],
            "inicio": _utc(12).isoformat(),
            "fim": _utc(14).isoformat(),
            "municipio_id": cidade.pk,
            **extra,
        }
        return _client(quem).post(self.URL, corpo, format="json")

    def test_a_chave_da_previa_e_a_que_a_criacao_aceita(
        self, coordenador, formador, projeto_a, projeto_b, cidade, tipo_evento
    ):
        _evento(formador, projeto_a, cidade)

        resposta = self._previa(coordenador, formador, cidade, projetos_ids=[projeto_b.pk], is_online=False)

        assert resposta.status_code == 200, resposta.data
        [resultado] = resposta.data["results"]
        assert (resultado["ok"], resultado["conflicts"]) == (True, [])
        [aviso] = resultado["warnings"]
        assert (aviso["code"], aviso["caso"], aviso["confirmado"]) == ("C", "mesma_cidade", False)
        assert "impressao" not in aviso
        corpo = _payload(projeto_b, cidade, tipo_evento, formador, confirmar_alertas=[aviso["chave"]])
        assert _client(coordenador).post(URL, corpo, format="json").status_code == 201

    @pytest.mark.parametrize("principal, esperado", [("super", "C"), ("nao_super", "X")])
    def test_o_fluxo_vem_do_primeiro_projeto_da_lista(
        self, coordenador, formador, super_a, projeto_a, projeto_b, cidade, principal, esperado
    ):
        _evento(formador, projeto_b, cidade)
        ids = [super_a.pk, projeto_a.pk] if principal == "super" else [projeto_a.pk, super_a.pk]

        resposta = self._previa(coordenador, formador, cidade, projetos_ids=ids, is_online=True)

        [resultado] = resposta.data["results"]
        assert [c["code"] for c in resultado["conflicts"] + resultado["warnings"]] == [esperado]

    def test_sem_projetos_continua_x(self, coordenador, formador, projeto_a, cidade):
        _evento(formador, projeto_a, cidade)

        [resultado] = self._previa(coordenador, formador, cidade).data["results"]

        assert [c["code"] for c in resultado["conflicts"]] == ["X"]

    @pytest.mark.parametrize(
        "corpo",
        [
            {"projetos_ids": "1"},
            {"projetos_ids": [1, 2, 3, 4]},
            {"projetos_ids": ["a"]},
            {"projetos_ids": [999999999]},
            {"is_online": "talvez"},
        ],
    )
    def test_formato_errado_e_400(self, coordenador, formador, cidade, corpo):
        assert self._previa(coordenador, formador, cidade, **corpo).status_code == 400
