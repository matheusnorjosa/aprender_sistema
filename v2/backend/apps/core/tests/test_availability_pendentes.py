"""
Testes: aviso de choque com evento PENDENTE de aprovação (só informa; nunca barra nem pede confirmação).

- `pendentes_sobrepostos` (services/availability_service): quem ocupa a agenda (`ocupa_agenda_q`) e tem
  outro evento PENDENTE sobreposto; o próprio evento, o cancelado na agenda, o reprovado, o aprovado, o
  adjacente, quem criou e o convidado ficam de fora.
- `POST /api/availability/check-many/`: campo novo `pendentes` em cada item de `results`, sem mudar `ok`,
  `conflicts` nem `warnings`; `exclude_solicitacao_id` tira o evento em edição; pessoa fora do escopo
  volta sem pendentes.
- Quem consulta só enxerga o pendente que o escopo das solicitações (`scope_solicitacoes`) mostra a ele: o
  que o escopo esconde (de outra gerência ou de colega da mesma) vem só com o horário e a marca `oculto`, sem
  #id, projeto nem cidade (decisão do Projeto, 17/12/2026).
- Criar e editar com um pendente sobreposto não barram (400) nem pedem confirmação (409): o guard só lê
  evento aprovado.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false, reportUnknownLambdaType=false, reportPrivateUsage=false

from __future__ import annotations

from datetime import datetime
from datetime import timezone as dt_timezone

from django.db import connection
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

import pytest

from apps.core.models import Participation, Solicitacao
from apps.core.services.availability_service import check_conflicts_uncached, pendentes_sobrepostos
from apps.core.services.config_service import bust_cfg
from apps.core.services.solicitacao_scope import scope_solicitacoes
from apps.core.services.visibilidade_ano import casa_tudo
from apps.core.tests.factories import (
    GerenciaFactory,
    MunicipioFactory,
    ProjetoFactory,
    SolicitacaoFactory,
    TipoEventoFactory,
    UsuarioFactory,
    com_papel,
    liberar_par,
)

pytestmark = pytest.mark.django_db

URL = "/api/solicitacoes/"
URL_CHECK_MANY = "/api/availability/check-many/"


def _utc(hora: int, minuto: int = 0, dia: int = 10) -> datetime:
    """Março de 2027, em UTC: Fortaleza é UTC-3, tudo no mesmo dia local."""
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
    return MunicipioFactory(nome="Sobral", uf="CE")


@pytest.fixture
def outra_cidade():
    return MunicipioFactory(nome="Crato", uf="CE")


@pytest.fixture
def outra_gerencia():
    return GerenciaFactory(pergunta_avaliar_formador=False)


@pytest.fixture
def tipo_evento():
    return TipoEventoFactory(nome="Formação Pendente")


def _projeto(gerencia, *cidades, nome):
    projeto = ProjetoFactory(nome=nome, fluxo="NAO_SUPER", gerencia=gerencia)
    for c in cidades:
        liberar_par(c, projeto)
    return projeto


@pytest.fixture
def projeto_a(gerencia, cidade, outra_cidade):
    return _projeto(gerencia, cidade, outra_cidade, nome="Projeto Alfa")


@pytest.fixture
def projeto_b(gerencia, cidade, outra_cidade):
    return _projeto(gerencia, cidade, outra_cidade, nome="Projeto Beta")


@pytest.fixture
def projeto_reservado(outra_gerencia, cidade, outra_cidade):
    """Projeto de OUTRA gerência: o evento dele o escopo da coordenadora e do gerente da `gerencia` esconde."""
    return _projeto(outra_gerencia, cidade, outra_cidade, nome="Projeto Reservado")


@pytest.fixture
def coordenador(gerencia):
    user = UsuarioFactory(first_name="Ana", last_name="Coordenadora")
    com_papel(user, "COORDENADOR", gerencia)
    return user


@pytest.fixture
def gerente(gerencia):
    user = UsuarioFactory(first_name="Gil", last_name="Gerente")
    com_papel(user, "GERENTE", gerencia)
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


def _evento(pessoa, projeto, municipio, *, papel="FORMADOR", inicio=None, fim=None, status="pendente", **extra):
    evento = SolicitacaoFactory(
        projeto=projeto,
        municipio=municipio,
        inicio=inicio or _utc(12),
        fim=fim or _utc(14),
        status=status,
        **extra,
    )
    Participation.objects.create(solicitacao=evento, usuario=pessoa, role=papel)
    return evento


def _pendentes(pessoa, inicio, fim, **extra):
    """`pendentes_sobrepostos` de quem enxerga tudo (global): o item sai completo."""
    return pendentes_sobrepostos(pessoa, inicio, fim, no_ano=casa_tudo(), visiveis=Solicitacao.objects.all(), **extra)


def _visiveis(quem):
    """O que `quem` enxerga das solicitações: o mesmo escopo da API (`scope_solicitacoes`)."""
    return scope_solicitacoes(Solicitacao.objects.all(), quem)


class TestPendentesSobrepostos:
    def test_formador_em_pendente_sobreposto_aparece(self, formador, projeto_a, cidade):
        pendente = _evento(formador, projeto_a, cidade)

        [achado] = _pendentes(formador, _utc(13), _utc(15))

        assert achado["ref_id"] == pendente.pk
        # Horário em Fortaleza (UTC-3), projeto e cidade: o que a tela mostra.
        assert achado["detail"] == f"#{pendente.pk}, Projeto Alfa, Sobral-CE, 09:00 10/03–11:00 10/03"

    def test_evento_online_diz_online(self, formador, projeto_a, cidade):
        _evento(formador, projeto_a, cidade, is_online=True)

        [achado] = _pendentes(formador, _utc(13), _utc(15))

        assert "online" in achado["detail"]

    def test_combo_mostra_os_dois_projetos(self, formador, projeto_a, projeto_b, cidade):
        _evento(formador, projeto_a, cidade, projeto_2=projeto_b)

        [achado] = _pendentes(formador, _utc(13), _utc(15))

        assert "Projeto Alfa / Projeto Beta" in achado["detail"]

    def test_coordenador_que_acompanha_ocupa(self, coordenador, projeto_a, cidade):
        _evento(coordenador, projeto_a, cidade, papel="COORD_ACOMPANHA")

        assert len(_pendentes(coordenador, _utc(13), _utc(15))) == 1

    def test_responsavel_que_acompanha_ocupa_mesmo_sem_linha_de_formador(self, coordenador, projeto_a, cidade):
        SolicitacaoFactory(
            projeto=projeto_a,
            municipio=cidade,
            inicio=_utc(12),
            fim=_utc(14),
            usuario=coordenador,
            coordenador=coordenador,
            coordenador_acompanha=True,
        )

        assert len(_pendentes(coordenador, _utc(13), _utc(15))) == 1

    def test_responsavel_que_nao_acompanha_nao_ocupa(self, coordenador, projeto_a, cidade):
        SolicitacaoFactory(
            projeto=projeto_a,
            municipio=cidade,
            inicio=_utc(12),
            fim=_utc(14),
            usuario=coordenador,
            coordenador=coordenador,
            coordenador_acompanha=False,
        )
        _evento(coordenador, projeto_a, cidade, papel="COORDENADOR")

        assert _pendentes(coordenador, _utc(13), _utc(15)) == []

    def test_convidado_nao_ocupa(self, formador, projeto_a, cidade):
        _evento(formador, projeto_a, cidade, papel="CONVIDADO")

        assert _pendentes(formador, _utc(13), _utc(15)) == []

    @pytest.mark.parametrize("status", ["aprovado", "reprovado"])
    def test_so_o_pendente_conta(self, status, formador, projeto_a, cidade):
        _evento(formador, projeto_a, cidade, status=status)

        assert _pendentes(formador, _utc(13), _utc(15)) == []

    def test_cancelado_na_agenda_nao_conta(self, formador, projeto_a, cidade):
        _evento(formador, projeto_a, cidade, cancelado_na_agenda=True, gcal_status=Solicitacao.GCalStatus.PUBLISHED)

        assert _pendentes(formador, _utc(13), _utc(15)) == []

    @pytest.mark.parametrize(
        ("inicio", "fim"),
        [(_utc(14), _utc(16)), (_utc(10), _utc(12)), (_utc(15), _utc(17))],
        ids=["comeca_quando_o_outro_acaba", "acaba_quando_o_outro_comeca", "depois"],
    )
    def test_sem_sobreposicao_nao_conta(self, inicio, fim, formador, projeto_a, cidade):
        _evento(formador, projeto_a, cidade)

        assert _pendentes(formador, inicio, fim) == []

    def test_o_proprio_evento_em_edicao_nao_conta(self, formador, projeto_a, cidade):
        proprio = _evento(formador, projeto_a, cidade)
        outro = _evento(formador, projeto_a, cidade, inicio=_utc(13), fim=_utc(15))

        achados = _pendentes(formador, _utc(12), _utc(15), exclude_solicitacao_id=proprio.pk)

        assert [a["ref_id"] for a in achados] == [outro.pk]

    def test_so_a_pessoa_consultada(self, formador, projeto_a, cidade):
        _evento(UsuarioFactory(), projeto_a, cidade)

        assert _pendentes(formador, _utc(13), _utc(15)) == []

    def test_ordem_pelo_inicio_e_no_maximo_cinco(self, formador, projeto_a, cidade):
        # Criados do mais tarde para o mais cedo: a ordem do resultado é a do início, não a do id.
        por_minuto = {
            m: _evento(formador, projeto_a, cidade, inicio=_utc(12, m), fim=_utc(14, m)).pk
            for m in (50, 40, 30, 20, 10, 0)
        }

        achados = _pendentes(formador, _utc(12), _utc(15))

        assert [a["ref_id"] for a in achados] == [por_minuto[m] for m in (0, 10, 20, 30, 40)]

    def test_so_o_que_a_tela_mostra(self, formador, projeto_a, cidade):
        _evento(formador, projeto_a, cidade, local="Rua Secreta 12", observacoes="nota interna")

        [achado] = _pendentes(formador, _utc(13), _utc(15))

        assert set(achado) == {"ref_id", "detail"}
        assert "Secreta" not in achado["detail"]
        assert "interna" not in achado["detail"]

    def test_uma_consulta_por_pessoa_com_um_ou_varios_pendentes(
        self, coordenador, formador, projeto_a, projeto_b, cidade
    ):
        visiveis = _visiveis(coordenador)  # o escopo é lido uma vez por pedido, fora da conta por pessoa

        def consultas() -> int:
            with CaptureQueriesContext(connection) as ctx:
                pendentes_sobrepostos(formador, _utc(13), _utc(15), no_ano=casa_tudo(), visiveis=visiveis)
            return len(ctx)

        _evento(formador, projeto_a, cidade)
        com_um = consultas()
        for _ in range(3):
            _evento(formador, projeto_a, cidade, projeto_2=projeto_b)

        assert com_um == 1
        assert consultas() == com_um

    def test_o_motor_nao_muda_com_o_pendente(self, formador, projeto_a, cidade):
        """`check_conflicts_uncached` segue lendo só o aprovado: o pendente não vira X, C nem aviso."""
        _evento(formador, projeto_a, cidade)

        resultado = check_conflicts_uncached(usuario=formador, inicio=_utc(13), fim=_utc(15), municipio=cidade)

        assert (resultado.ok, resultado.conflicts, resultado.warnings) == (True, [], [])


class TestPendenteOculto:
    """Quem consulta só enxerga o pendente que `scope_solicitacoes` mostra a ele; o resto vem só com o horário."""

    HORARIO = "09:00 10/03–11:00 10/03"

    def test_de_outra_gerencia_vem_so_com_o_horario(self, coordenador, formador, projeto_reservado, cidade):
        _evento(formador, projeto_reservado, cidade)

        achados = pendentes_sobrepostos(
            formador, _utc(13), _utc(15), no_ano=casa_tudo(), visiveis=_visiveis(coordenador)
        )

        assert achados == [{"oculto": True, "detail": self.HORARIO}]

    def test_o_proprio_pendente_vem_completo(self, coordenador, formador, projeto_a, cidade):
        meu = _evento(formador, projeto_a, cidade, usuario=coordenador)

        achados = pendentes_sobrepostos(
            formador, _utc(13), _utc(15), no_ano=casa_tudo(), visiveis=_visiveis(coordenador)
        )

        assert achados == [{"ref_id": meu.pk, "detail": f"#{meu.pk}, Projeto Alfa, Sobral-CE, {self.HORARIO}"}]

    def test_gerente_ve_completo_o_pendente_da_gerencia_dele(self, gerente, formador, projeto_a, cidade):
        pendente = _evento(formador, projeto_a, cidade)  # criado por outra pessoa, na gerência do gerente

        achados = pendentes_sobrepostos(formador, _utc(13), _utc(15), no_ano=casa_tudo(), visiveis=_visiveis(gerente))

        assert achados == [
            {"ref_id": pendente.pk, "detail": f"#{pendente.pk}, Projeto Alfa, Sobral-CE, {self.HORARIO}"}
        ]

    def test_gerente_nao_ve_o_pendente_de_outra_gerencia(self, gerente, formador, projeto_reservado, cidade):
        _evento(formador, projeto_reservado, cidade)

        achados = pendentes_sobrepostos(formador, _utc(13), _utc(15), no_ano=casa_tudo(), visiveis=_visiveis(gerente))

        assert achados == [{"oculto": True, "detail": self.HORARIO}]

    def test_pendente_de_colega_que_o_escopo_esconde_vem_so_com_o_horario(
        self, coordenador, formador, projeto_a, cidade
    ):
        """Mesma gerência, mas o escopo da coordenadora só mostra o pendente dela: o do colega é só horário."""
        _evento(formador, projeto_a, cidade)

        achados = pendentes_sobrepostos(
            formador, _utc(13), _utc(15), no_ano=casa_tudo(), visiveis=_visiveis(coordenador)
        )

        assert achados == [{"oculto": True, "detail": self.HORARIO}]

    def test_quem_enxerga_tudo_ve_completo_o_de_outra_gerencia(self, aprovador, formador, projeto_reservado, cidade):
        pendente = _evento(formador, projeto_reservado, cidade)

        achados = pendentes_sobrepostos(formador, _utc(13), _utc(15), no_ano=casa_tudo(), visiveis=_visiveis(aprovador))

        assert achados == [
            {"ref_id": pendente.pk, "detail": f"#{pendente.pk}, Projeto Reservado, Sobral-CE, {self.HORARIO}"}
        ]

    def test_a_checagem_e_por_evento_e_nao_por_pessoa(
        self, coordenador, formador, projeto_a, projeto_reservado, cidade
    ):
        meu = _evento(formador, projeto_a, cidade, usuario=coordenador)
        _evento(formador, projeto_reservado, cidade, inicio=_utc(12, 30), fim=_utc(14, 30))

        achados = pendentes_sobrepostos(
            formador, _utc(13), _utc(15), no_ano=casa_tudo(), visiveis=_visiveis(coordenador)
        )

        assert achados == [
            {"ref_id": meu.pk, "detail": f"#{meu.pk}, Projeto Alfa, Sobral-CE, {self.HORARIO}"},
            {"oculto": True, "detail": "09:30 10/03–11:30 10/03"},
        ]


class TestCheckMany:
    def _checar(self, quem, usuarios, **corpo):
        base = {"usuarios_ids": [u.pk for u in usuarios], "inicio": _utc(13).isoformat(), "fim": _utc(15).isoformat()}
        return _client(quem).post(URL_CHECK_MANY, {**base, **corpo}, format="json")

    def test_o_item_traz_o_pendente_e_o_ok_nao_muda(self, aprovador, formador, projeto_a, cidade):
        pendente = _evento(formador, projeto_a, cidade)

        resposta = self._checar(aprovador, [formador], municipio_id=cidade.pk)

        assert resposta.status_code == 200, resposta.data
        assert resposta.data["ok"] is True
        [item] = resposta.data["results"]
        assert (item["ok"], item["conflicts"], item["warnings"]) == (True, [], [])
        assert item["pendentes"] == [
            {
                "ref_id": pendente.pk,
                "detail": f"#{pendente.pk}, Projeto Alfa, Sobral-CE, 09:00 10/03–11:00 10/03",
            }
        ]

    def test_sem_pendente_a_lista_vem_vazia(self, aprovador, formador, cidade):
        [item] = self._checar(aprovador, [formador], municipio_id=cidade.pk).data["results"]

        assert item["pendentes"] == []

    def test_pendente_e_aprovado_ficam_cada_um_no_seu_campo(self, aprovador, formador, projeto_a, cidade):
        aprovado = _evento(formador, projeto_a, cidade, status="aprovado")
        pendente = _evento(formador, projeto_a, cidade)

        [item] = self._checar(aprovador, [formador], municipio_id=cidade.pk).data["results"]

        assert [c["ref_id"] for c in item["conflicts"]] == [aprovado.pk]
        assert [p["ref_id"] for p in item["pendentes"]] == [pendente.pk]
        assert item["ok"] is False

    def test_exclude_solicitacao_id_tira_o_evento_em_edicao(self, aprovador, formador, projeto_a, cidade):
        proprio = _evento(formador, projeto_a, cidade)
        outro = _evento(formador, projeto_a, cidade, inicio=_utc(13), fim=_utc(15))

        [item] = self._checar(aprovador, [formador], municipio_id=cidade.pk, exclude_solicitacao_id=proprio.pk).data[
            "results"
        ]

        assert [p["ref_id"] for p in item["pendentes"]] == [outro.pk]

    @pytest.mark.parametrize("ruim", [0, -1, "abc", 1.5, True])
    def test_exclude_solicitacao_id_invalido_da_400(self, ruim, aprovador, formador, cidade):
        resposta = self._checar(aprovador, [formador], municipio_id=cidade.pk, exclude_solicitacao_id=ruim)

        assert resposta.status_code == 400

    def test_so_o_que_a_tela_mostra_e_nada_de_pessoa(self, aprovador, formador, projeto_a, cidade):
        criador = UsuarioFactory(first_name="Zelia", last_name="Reservada", email="zelia.reservada@exemplo.com")
        _evento(
            formador,
            projeto_a,
            cidade,
            usuario=criador,
            coordenador=criador,
            local="Rua Secreta 12",
            observacoes="nota interna",
        )

        resposta = self._checar(aprovador, [formador], municipio_id=cidade.pk)

        [item] = resposta.data["results"]
        [achado] = item["pendentes"]
        assert set(achado) == {"ref_id", "detail"}
        corpo = resposta.content.decode()
        for segredo in (criador.cpf, criador.email, criador.username, "Zelia", "Reservada", "Secreta", "interna"):
            assert segredo not in corpo

    def test_pessoa_fora_do_escopo_volta_sem_pendente_e_como_inexistente(self, coordenador, projeto_a, cidade):
        de_fora = UsuarioFactory(first_name="Carla", last_name="DeFora")
        com_papel(de_fora, "FORMADOR")  # outra gerência: fora do escopo da coordenadora
        _evento(de_fora, projeto_a, cidade)

        resposta = self._checar(coordenador, [de_fora], municipio_id=cidade.pk)

        [item] = resposta.data["results"]
        assert item["conflicts"][0]["title"] == "Usuário não encontrado"
        assert item["pendentes"] == []

    def test_pendente_de_outra_gerencia_so_o_horario_e_nada_do_resto(
        self, coordenador, formador, projeto_reservado, cidade
    ):
        """Pessoa DENTRO do escopo de quem consulta, com pendente de OUTRA gerência: só o horário volta."""
        pendente = _evento(formador, projeto_reservado, cidade)

        resposta = self._checar(coordenador, [formador], municipio_id=cidade.pk)

        assert resposta.status_code == 200, resposta.data
        [item] = resposta.data["results"]
        assert (item["ok"], item["conflicts"], item["warnings"]) == (True, [], [])
        assert item["pendentes"] == [{"oculto": True, "detail": "09:00 10/03–11:00 10/03"}]
        corpo = resposta.content.decode()
        for escondido in (f"#{pendente.pk}", "ref_id", "Reservado", "Projeto", "Sobral", "SOBRAL"):
            assert escondido not in corpo

    def test_pendente_da_gerencia_de_quem_consulta_vem_completo(self, gerente, formador, projeto_a, cidade):
        pendente = _evento(formador, projeto_a, cidade)

        resposta = self._checar(gerente, [formador], municipio_id=cidade.pk)

        [item] = resposta.data["results"]
        assert item["pendentes"] == [
            {
                "ref_id": pendente.pk,
                "detail": f"#{pendente.pk}, Projeto Alfa, Sobral-CE, 09:00 10/03–11:00 10/03",
            }
        ]

    def test_pendente_de_outra_gerencia_nao_barra_nem_muda_o_ok(self, coordenador, formador, projeto_reservado, cidade):
        _evento(formador, projeto_reservado, cidade)

        resposta = self._checar(coordenador, [formador], municipio_id=cidade.pk)

        assert resposta.data["ok"] is True

    def test_exclude_solicitacao_id_de_evento_escondido_nao_o_revela(
        self, coordenador, formador, projeto_reservado, cidade
    ):
        """Mandar o id de um pendente que o escopo esconde não o faz sumir: o #id não se descobre por tentativa."""
        escondido = _evento(formador, projeto_reservado, cidade)

        [item] = self._checar(
            coordenador, [formador], municipio_id=cidade.pk, exclude_solicitacao_id=escondido.pk
        ).data["results"]

        assert item["pendentes"] == [{"oculto": True, "detail": "09:00 10/03–11:00 10/03"}]

    def test_exclude_solicitacao_id_do_evento_que_quem_consulta_enxerga_o_tira(
        self, coordenador, formador, projeto_a, cidade
    ):
        meu = _evento(formador, projeto_a, cidade, usuario=coordenador)

        [item] = self._checar(coordenador, [formador], municipio_id=cidade.pk, exclude_solicitacao_id=meu.pk).data[
            "results"
        ]

        assert item["pendentes"] == []

    def test_id_inexistente_vem_com_lista_vazia(self, aprovador, cidade):
        resposta = _client(aprovador).post(
            URL_CHECK_MANY,
            {"usuarios_ids": [999999], "inicio": _utc(13).isoformat(), "fim": _utc(15).isoformat()},
            format="json",
        )

        [item] = resposta.data["results"]
        assert item["pendentes"] == []

    def test_uma_consulta_a_mais_por_pessoa_com_um_ou_varios_pendentes(self, aprovador, projeto_a, projeto_b, cidade):
        gente = [UsuarioFactory(), UsuarioFactory()]

        def consultas() -> int:
            with CaptureQueriesContext(connection) as ctx:
                assert self._checar(aprovador, gente, municipio_id=cidade.pk).status_code == 200
            return len(ctx)

        for pessoa in gente:
            _evento(pessoa, projeto_a, cidade)
        consultas()  # esquenta o que a 1ª chamada guarda (parâmetros, permissões): não é do pendente
        com_um_cada = consultas()
        for pessoa in gente:
            for _ in range(3):
                _evento(pessoa, projeto_a, cidade, projeto_2=projeto_b)

        assert consultas() == com_um_cada


class TestPendenteNaoBarraNemPedeConfirmacao:
    """O pendente é só informação: o servidor segue recusando e confirmando só pelo aprovado."""

    def _payload(self, projeto, cidade, tipo_evento, formador, **extra):
        return {
            "projeto": projeto.pk,
            "municipio": cidade.pk,
            "tipo_evento": tipo_evento.pk,
            "coordenador_acompanha": False,
            "inicio": _utc(12).isoformat(),
            "fim": _utc(14).isoformat(),
            "extra_participants": {"formador_ids": [formador.pk]},
            **extra,
        }

    def test_criar_em_outra_cidade_nao_da_x_com_o_pendente(
        self, coordenador, formador, projeto_a, projeto_b, cidade, outra_cidade, tipo_evento
    ):
        """Com o outro APROVADO isto seria X (400); com ele PENDENTE, cria sem pedir nada."""
        _evento(formador, projeto_a, cidade)

        resposta = _client(coordenador).post(
            URL, self._payload(projeto_b, outra_cidade, tipo_evento, formador), format="json"
        )

        assert resposta.status_code == 201, resposta.data

    def test_criar_na_mesma_cidade_com_outro_projeto_nao_pede_confirmacao(
        self, coordenador, formador, projeto_a, projeto_b, cidade, tipo_evento
    ):
        """Com o outro APROVADO isto seria C (409 `alertas_a_confirmar`); com ele PENDENTE, cria direto."""
        _evento(formador, projeto_a, cidade)

        resposta = _client(coordenador).post(
            URL, self._payload(projeto_b, cidade, tipo_evento, formador), format="json"
        )

        assert resposta.status_code == 201, resposta.data

    def test_editar_para_cima_do_pendente_salva_sem_confirmar(
        self, coordenador, formador, projeto_a, projeto_b, cidade, outra_cidade
    ):
        _evento(formador, projeto_a, cidade)
        meu = _evento(
            formador,
            projeto_b,
            outra_cidade,
            inicio=_utc(16),
            fim=_utc(18),
            usuario=coordenador,
            coordenador=coordenador,
        )

        resposta = _client(coordenador).patch(
            f"{URL}{meu.pk}/", {"inicio": _utc(13).isoformat(), "fim": _utc(15).isoformat()}, format="json"
        )

        assert resposta.status_code == 200, resposta.data
        meu.refresh_from_db()
        assert meu.inicio == _utc(13)

    def test_o_aprovado_continua_barrando(
        self, coordenador, formador, projeto_a, projeto_b, cidade, outra_cidade, tipo_evento
    ):
        """Guarda do contrato: a mesma situação com o outro APROVADO continua sendo X."""
        _evento(formador, projeto_a, cidade, status="aprovado")

        resposta = _client(coordenador).post(
            URL, self._payload(projeto_b, outra_cidade, tipo_evento, formador), format="json"
        )

        assert resposta.status_code == 400
        assert resposta.data["code"] == "availability_conflict"
