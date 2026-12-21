"""
Regressão do que existe HOJE, escrita ANTES dos "eventos sem projeto" (contrato de 17/12/2026).

A mudança toca o coração dos eventos (criação, escopo, título do Google, horas, ponte, Pré-agenda), e a carga da
virada (02/01) cria evento com projeto. Estes testes fixam o comportamento de antes com valores literais, medidos
na main limpa: eles passam sem a mudança e têm de continuar passando com ela. Onde a mudança só ACRESCENTA (chaves
novas no JSON), o teste confere que tudo o que existia continua igual.

Cobertura: tabela de `resolve_initial_status`; corpo e status de POST, lote, PUT e PATCH sem o projeto; foto dos
escopos por persona com um evento legado sem projeto; título, descrição e hash do Google (projeto, combo, legado);
ponte da planilha e horas do legado; listas SUPER e NAO_SUPER da Pré-agenda.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOperatorIssue=false, reportOptionalSubscript=false

from __future__ import annotations

from datetime import date, datetime
from datetime import timezone as dt_timezone
from zoneinfo import ZoneInfo

from django.core.cache import cache
from rest_framework.test import APIClient

import pytest

from apps.core.models import Participation, Solicitacao
from apps.core.services.gcal.payload import build_event_payload, compute_payload_hash
from apps.core.services.horas_formacao import horas_formacao
from apps.core.services.solicitacao_create import resolve_initial_status
from apps.core.services.solicitacao_scope import (
    EscritaEmSolicitacao,
    can_publish_solicitacao,
    scope_meus_eventos,
    scope_publishable_solicitacoes,
    scope_solicitacoes,
)
from apps.core.tests.factories import (
    GerenciaFactory,
    MunicipioFactory,
    ProjetoFactory,
    SolicitacaoFactory,
    TipoEventoFactory,
    UsuarioFactory,
    com_pacote_do_controle,
    com_papel,
)

pytestmark = pytest.mark.django_db

URL = "/api/solicitacoes/"
INICIO = datetime(2027, 4, 12, 12, 0, tzinfo=dt_timezone.utc)
FIM = datetime(2027, 4, 12, 15, 0, tzinfo=dt_timezone.utc)
FORTALEZA = ZoneInfo("America/Fortaleza")


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


def _client(user) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=user)
    return client


# ----------------------------------------------------------------------------
# resolve_initial_status
# ----------------------------------------------------------------------------


class TestResolveInitialStatus:
    """A tabela inteira, com o importador (`projeto=None`) incluído: o padrão nunca muda."""

    @pytest.mark.parametrize(
        ("fluxo", "sem_compra", "status", "reason"),
        [
            ("NAO_SUPER", False, "aprovado", "projeto_fluxo_nao_super"),
            ("SUPER", False, "pendente", "default_or_super_flow"),
            ("NAO_SUPER", True, "pendente", "sem_compra"),
            ("SUPER", True, "pendente", "sem_compra"),
            (None, False, "pendente", "default_or_super_flow"),
            (None, True, "pendente", "sem_compra"),
        ],
    )
    def test_tabela(self, fluxo, sem_compra, status, reason):
        projeto = None if fluxo is None else ProjetoFactory(fluxo=fluxo)

        decisao = resolve_initial_status(projeto=projeto, sem_compra=sem_compra)

        assert (decisao.status, decisao.fluxo, decisao.reason) == (status, fluxo, reason)


# ----------------------------------------------------------------------------
# POST / lote / PUT / PATCH sem o projeto
# ----------------------------------------------------------------------------


@pytest.fixture
def mundo():
    gerencia = GerenciaFactory(pergunta_avaliar_formador=False)
    coordenador = UsuarioFactory(first_name="Co", last_name="Ord")
    com_papel(coordenador, "COORDENADOR", gerencia)
    municipio = MunicipioFactory(nome="Cidade Regressao", uf="CE")
    tipo = TipoEventoFactory(nome="Tipo Regressao")
    projeto = ProjetoFactory(nome="Projeto Regressao", gerencia=gerencia)
    return {"gerencia": gerencia, "coordenador": coordenador, "municipio": municipio, "tipo": tipo, "projeto": projeto}


def _sem_projeto_nem_municipio(mundo) -> dict:
    return {
        "tipo_evento": mundo["tipo"].pk,
        "coordenador_acompanha": False,
        "inicio": INICIO.isoformat(),
        "fim": FIM.isoformat(),
    }


ERROS_DOS_DOIS = {"municipio": ["Informe o município do evento."], "projeto": ["Informe o projeto do evento."]}


class TestCorpoDoErroSemOProjeto:
    """Sem projeto e sem município, os DOIS erros voltam juntos (erro de campo, não de `validate`)."""

    def test_post_sem_as_duas_chaves(self, mundo):
        resposta = _client(mundo["coordenador"]).post(URL, _sem_projeto_nem_municipio(mundo), format="json")

        assert resposta.status_code == 400
        assert resposta.json() == {"code": "INVALID", "detail": "Erro de validação.", "errors": ERROS_DOS_DOIS}

    def test_post_com_as_duas_chaves_nulas(self, mundo):
        corpo = {**_sem_projeto_nem_municipio(mundo), "projeto": None, "municipio": None}

        resposta = _client(mundo["coordenador"]).post(URL, corpo, format="json")

        assert resposta.status_code == 400
        assert resposta.json() == {"code": "INVALID", "detail": "Erro de validação.", "errors": ERROS_DOS_DOIS}

    def test_item_do_lote(self, mundo):
        resposta = _client(mundo["coordenador"]).post(
            URL + "lote/", {"eventos": [_sem_projeto_nem_municipio(mundo)]}, format="json"
        )

        assert resposta.status_code == 400
        assert resposta.json() == {
            "code": "lote_invalido",
            "detail": "1 de 1 eventos tem problema. Nada foi criado.",
            "errors": {
                "itens": [
                    {
                        "code": "VALIDATION_ERROR",
                        "detail": "Informe o município do evento.; Informe o projeto do evento.",
                        "errors": ERROS_DOS_DOIS,
                        "indice": 0,
                    }
                ]
            },
        }
        assert Solicitacao.objects.count() == 0

    def test_put_sem_as_duas_chaves(self, mundo):
        evento = SolicitacaoFactory(
            usuario=mundo["coordenador"],
            coordenador=mundo["coordenador"],
            municipio=mundo["municipio"],
            projeto=mundo["projeto"],
            tipo_evento=mundo["tipo"],
            inicio=INICIO,
            fim=FIM,
            status="aprovado",
        )

        resposta = _client(mundo["coordenador"]).put(
            f"{URL}{evento.pk}/", _sem_projeto_nem_municipio(mundo), format="json"
        )

        assert resposta.status_code == 400
        assert resposta.json() == {"code": "INVALID", "detail": "Erro de validação.", "errors": ERROS_DOS_DOIS}

    def test_patch_projeto_nulo(self, mundo):
        evento = SolicitacaoFactory(
            usuario=mundo["coordenador"],
            coordenador=mundo["coordenador"],
            municipio=mundo["municipio"],
            projeto=mundo["projeto"],
            tipo_evento=mundo["tipo"],
            inicio=INICIO,
            fim=FIM,
            status="aprovado",
        )

        resposta = _client(mundo["coordenador"]).patch(f"{URL}{evento.pk}/", {"projeto": None}, format="json")

        assert resposta.status_code == 400
        assert resposta.json() == {
            "code": "INVALID",
            "detail": "Erro de validação.",
            "errors": {"projeto": ["Informe o projeto do evento."]},
        }
        evento.refresh_from_db()
        assert evento.projeto_id == mundo["projeto"].pk

    def test_patch_do_evento_legado_sem_projeto_devolve_o_mesmo_corpo(self, mundo):
        legado = SolicitacaoFactory(
            usuario=mundo["coordenador"],
            coordenador=mundo["coordenador"],
            municipio=mundo["municipio"],
            projeto=None,
            tipo_evento=mundo["tipo"],
            inicio=INICIO,
            fim=FIM,
            status="aprovado",
        )

        resposta = _client(mundo["coordenador"]).patch(f"{URL}{legado.pk}/", {"observacoes": "x"}, format="json")

        assert resposta.status_code == 200
        corpo = resposta.json()
        esperado = {
            "coordenador": mundo["coordenador"].pk,
            "coordenador_acompanha": False,
            "decisao_impedida": None,
            "fluxo": "NAO_SUPER",
            "municipio_nome": "Cidade Regressao",
            "observacoes": "x",
            "pretende_avaliar_formador": None,
            "projeto": None,
            "projeto_nome": None,
            "projeto_pergunta_avaliar_formador": True,
            "projetos": [],
            "sem_compra": False,
            "status": "aprovado",
            "tipo_evento_de_formacao": False,
            "tipo_evento_nome": "Tipo Regressao",
        }
        assert {chave: corpo[chave] for chave in esperado} == esperado

    def test_chaves_do_detalhe_so_crescem(self, mundo):
        """O serializer só ACRESCENTA chaves (a mudança é aditiva): as de hoje seguem todas lá."""
        evento = SolicitacaoFactory(
            usuario=mundo["coordenador"],
            coordenador=mundo["coordenador"],
            municipio=mundo["municipio"],
            projeto=mundo["projeto"],
            tipo_evento=mundo["tipo"],
            inicio=INICIO,
            fim=FIM,
            status="aprovado",
        )

        corpo = _client(mundo["coordenador"]).get(f"{URL}{evento.pk}/").json()

        chaves_de_hoje = {
            "alertas_confirmados", "avaliaveis_ids", "cancelado_na_agenda", "cancelar_na_agenda_ligado",
            "coordenador", "coordenador_acompanha", "coordenador_nome", "created_at", "decisao_impedida",
            "encontro", "exclui_marcando_cancelado", "external_event_id", "falta_numero_da_formacao", "fim",
            "fluxo", "formador_avaliado", "formador_avaliado_nome", "gcal_last_error", "gcal_last_sync_at",
            "gcal_status", "historico_marcado", "historico_marcado_em", "historico_marcado_motivo", "id",
            "inicio", "is_online", "local", "meet_link", "motivo_de_nao_excluir", "municipio", "municipio_nome",
            "observacoes", "participations", "pode_excluir", "pode_tirar_do_google",
            "pretende_avaliar_formador", "projeto", "projeto_2", "projeto_3", "projeto_geral_nome",
            "projeto_nome", "projeto_pergunta_avaliar_formador", "projetos", "publicado_fora_do_sistema",
            "segmento", "segmento_norm", "segmento_norm_confianca", "sem_compra", "status", "tipo",
            "tipo_evento", "tipo_evento_de_formacao", "tipo_evento_nome", "updated_at", "usuario",
        }  # fmt: skip
        assert chaves_de_hoje <= set(corpo)


class TestCriacaoComProjetoNaoMuda:
    """O caminho de todo dia: com projeto, NAO_SUPER nasce aprovado e SUPER pendente, com o AuditLog de hoje."""

    def test_nao_super_nasce_aprovado_e_grava_o_auditlog_de_sempre(self, mundo):
        from apps.core.models import AuditLog

        corpo = {
            **_sem_projeto_nem_municipio(mundo),
            "municipio": mundo["municipio"].pk,
            "projeto": mundo["projeto"].pk,
        }
        from apps.core.tests.factories import liberar_par

        liberar_par(mundo["municipio"], mundo["projeto"])

        resposta = _client(mundo["coordenador"]).post(URL, corpo, format="json")

        assert resposta.status_code == 201, resposta.json()
        evento = Solicitacao.objects.get(pk=resposta.json()["id"])
        assert (evento.status, evento.projeto_id, evento.coordenador_id) == (
            "aprovado",
            mundo["projeto"].pk,
            mundo["coordenador"].pk,
        )
        log = AuditLog.objects.get(model_name="Solicitacao", action=AuditLog.Action.CREATE)
        assert log.details == {
            "solicitacao_id": evento.pk,
            "projeto_id": mundo["projeto"].pk,
            "auto_aprovada_por_fluxo": "NAO_SUPER",
            "sem_compra": False,
        }


# ----------------------------------------------------------------------------
# Escopos por persona (foto), com um evento legado sem projeto
# ----------------------------------------------------------------------------


@pytest.fixture
def escopos():
    """Duas gerências, três eventos aprovados (um por gerência e um legado sem projeto) e as personas."""
    ga, gb = GerenciaFactory(), GerenciaFactory()
    municipio, tipo = MunicipioFactory(), TipoEventoFactory(nome="Tipo Escopos")
    coord_a = UsuarioFactory()
    com_papel(coord_a, "COORDENADOR", ga)
    coord_b = UsuarioFactory()
    com_papel(coord_b, "COORDENADOR", gb)
    dono_legado = UsuarioFactory()
    com_papel(dono_legado, "COORDENADOR", ga)  # dono do legado: o evento sem projeto não tem gerência para o escopo

    def evento(dono, projeto):
        return SolicitacaoFactory(
            usuario=dono,
            coordenador=dono,
            municipio=municipio,
            projeto=projeto,
            tipo_evento=tipo,
            inicio=INICIO,
            fim=FIM,
            status="aprovado",
        )

    eventos = {
        "a": evento(coord_a, ProjetoFactory(gerencia=ga)),
        "b": evento(coord_b, ProjetoFactory(gerencia=gb)),
        "legado": evento(dono_legado, None),
    }
    controle = UsuarioFactory()
    com_pacote_do_controle(controle)
    gerente_a, apoio_a, formador_a = UsuarioFactory(), UsuarioFactory(), UsuarioFactory()
    com_papel(gerente_a, "GERENTE", ga)
    com_papel(apoio_a, "APOIO", ga)
    com_papel(formador_a, "FORMADOR", ga)
    personas = {
        "superusuario": UsuarioFactory(superuser=True),
        "controle": controle,
        "gerente_a": gerente_a,
        "apoio_a": apoio_a,
        "formador_a": formador_a,
        "coordenador_a": coord_a,
        "coordenador_b": coord_b,
        "dono_legado": dono_legado,
    }
    return {"eventos": eventos, "personas": personas}


def _rotulos(qs, eventos) -> set[str]:
    por_id = {e.pk: nome for nome, e in eventos.items()}
    return {por_id[pk] for pk in qs.values_list("pk", flat=True) if pk in por_id}


class TestFotoDosEscopos:
    def test_scope_solicitacoes(self, escopos):
        eventos, personas = escopos["eventos"], escopos["personas"]

        visto = {
            nome: _rotulos(scope_solicitacoes(Solicitacao.objects.all(), user), eventos)
            for nome, user in personas.items()
        }

        assert visto == {
            "superusuario": {"a", "b", "legado"},
            "controle": {"a", "b", "legado"},
            "gerente_a": {"a"},
            "apoio_a": {"a"},
            "formador_a": set(),
            "coordenador_a": {"a"},
            "coordenador_b": {"b"},
            "dono_legado": {"legado"},
        }

    def test_scope_meus_eventos(self, escopos):
        eventos, personas = escopos["eventos"], escopos["personas"]

        visto = {
            nome: _rotulos(scope_meus_eventos(Solicitacao.objects.all(), user), eventos)
            for nome, user in personas.items()
        }

        assert visto == {
            "superusuario": set(),
            "controle": set(),
            "gerente_a": {"a"},
            "apoio_a": {"a"},
            "formador_a": set(),
            "coordenador_a": {"a"},
            "coordenador_b": {"b"},
            "dono_legado": {"legado"},
        }

    def test_scope_publishable_e_can_publish(self, escopos):
        eventos, personas = escopos["eventos"], escopos["personas"]

        visto = {
            nome: _rotulos(scope_publishable_solicitacoes(Solicitacao.objects.all(), user), eventos)
            for nome, user in personas.items()
        }
        pode = {
            nome: {rotulo for rotulo, e in eventos.items() if can_publish_solicitacao(user, e)}
            for nome, user in personas.items()
        }

        esperado = {
            "superusuario": {"a", "b", "legado"},
            "controle": {"a", "b", "legado"},
            "gerente_a": set(),
            "apoio_a": {"a"},
            "formador_a": set(),
            "coordenador_a": set(),
            "coordenador_b": set(),
            "dono_legado": set(),
        }
        assert visto == esperado
        assert pode == esperado

    def test_no_escopo_de_escrita(self, escopos):
        eventos, personas = escopos["eventos"], escopos["personas"]

        pode_escrever = {
            nome: {rotulo for rotulo, e in eventos.items() if EscritaEmSolicitacao(user).no_escopo(e)}
            for nome, user in personas.items()
        }

        assert pode_escrever == {
            "superusuario": {"a", "b", "legado"},
            "controle": {"a", "b", "legado"},
            "gerente_a": {"a"},
            "apoio_a": set(),
            "formador_a": set(),
            "coordenador_a": {"a"},
            "coordenador_b": {"b"},
            "dono_legado": {"legado"},
        }

    def test_api_lista_e_detalhe_por_persona(self, escopos):
        """A mesma foto pela API: lista e detalhe (404 fora do escopo, indistinguível de inexistente)."""
        eventos, personas = escopos["eventos"], escopos["personas"]

        for nome, user in personas.items():
            lista = _client(user).get(URL, {"page_size": 100}).json()
            ids = {item["id"] for item in lista.get("results", lista)}
            na_lista = {rotulo for rotulo, e in eventos.items() if e.pk in ids}
            na_foto = _rotulos(scope_solicitacoes(Solicitacao.objects.all(), user), eventos)
            assert na_lista == na_foto, nome
            for rotulo, e in eventos.items():
                codigo = _client(user).get(f"{URL}{e.pk}/").status_code
                assert codigo == (200 if rotulo in na_foto else 404), (nome, rotulo)


# ----------------------------------------------------------------------------
# Título, descrição e hash no Google
# ----------------------------------------------------------------------------


@pytest.fixture
def eventos_do_google():
    """Evento de um projeto, combo (2 projetos) e legado sem projeto, com ids e `updated_at` fixos."""
    criadora = UsuarioFactory(first_name="Ana", last_name="Criadora", cpf="11111111111", email="ana@example.invalid")
    municipio = MunicipioFactory(nome="Sobral", uf="CE")
    tipo = TipoEventoFactory(nome="Presencial")
    gerencia = GerenciaFactory()
    um = ProjetoFactory(nome="Projeto Um", gerencia=gerencia)
    dois = ProjetoFactory(nome="Projeto Dois", gerencia=gerencia)
    base = dict(
        usuario=criadora,
        coordenador=criadora,
        municipio=municipio,
        tipo_evento=tipo,
        inicio=INICIO,
        fim=FIM,
        status="aprovado",
    )
    SolicitacaoFactory(id=987001, projeto=um, **base)
    SolicitacaoFactory(id=987002, projeto=um, projeto_2=dois, **base)
    SolicitacaoFactory(id=987003, projeto=None, **base)
    Solicitacao.objects.filter(pk__in=[987001, 987002, 987003]).update(
        updated_at=datetime(2027, 1, 1, 12, 0, tzinfo=dt_timezone.utc)
    )
    return {pk: Solicitacao.objects.get(pk=pk) for pk in (987001, 987002, 987003)}


EQUIPE = "\n\n👥 Equipe:\n  • Coordenador(a): Ana Criadora"
DATA = "📅 Data: 12/04/2027 09:00 a 12/04/2027 12:00\n🌐 Modalidade: Presencial"


class TestPayloadDoGoogle:
    def test_um_projeto(self, eventos_do_google):
        s = eventos_do_google[987001]

        payload = build_event_payload(s)

        assert payload["summary"] == "SOBRAL - CE EF - Presencial [PROJETO UM]"
        assert payload["description"] == (
            "📋 Solicitação #987001\n\n📍 Município: Sobral - CE\n📂 Projeto: Projeto Um\n🎯 Tipo: Presencial\n"
            + DATA
            + EQUIPE
        )
        assert compute_payload_hash(s) == "409846d4afda9cb534d21cbfe4650840e7a36fe5"

    def test_combo(self, eventos_do_google):
        s = eventos_do_google[987002]

        payload = build_event_payload(s)

        assert payload["summary"] == "SOBRAL - CE EF - Presencial [PROJETO UM / PROJETO DOIS]"
        assert payload["description"] == (
            "📋 Solicitação #987002\n\n📍 Município: Sobral - CE\n📂 Projetos: Projeto Um / Projeto Dois\n"
            "🎯 Tipo: Presencial\n" + DATA + EQUIPE
        )
        assert compute_payload_hash(s) == "a851e562efe7e8422691518fb50201d0df47fa99"

    def test_legado_sem_projeto_mantem_o_titulo_com_ef(self, eventos_do_google):
        s = eventos_do_google[987003]

        payload = build_event_payload(s)

        assert payload["summary"] == "SOBRAL - CE EF - Presencial"
        assert payload["description"] == (
            "📋 Solicitação #987003\n\n📍 Município: Sobral - CE\n🎯 Tipo: Presencial\n" + DATA + EQUIPE
        )
        assert compute_payload_hash(s) == "40eb71b383105edd8a8fd1f6acdded85cdcecc27"


# ----------------------------------------------------------------------------
# Horas e ponte do legado
# ----------------------------------------------------------------------------


class TestHorasEPonteDoLegado:
    def test_horas_do_legado_sem_projeto_contam(self):
        formador = UsuarioFactory()
        inicio = datetime(2027, 3, 10, 8, 0, tzinfo=FORTALEZA)
        legado = SolicitacaoFactory(
            projeto=None,
            inicio=inicio,
            fim=datetime(2027, 3, 10, 11, 0, tzinfo=FORTALEZA),
            status=Solicitacao.Status.APROVADO,
        )
        Participation.objects.create(solicitacao=legado, usuario=formador, role="FORMADOR")

        horas = horas_formacao([formador.pk], de=date(2027, 3, 1), ate=date(2027, 3, 31))

        assert horas[formador.pk].total == 3.0
        assert horas[formador.pk].por_dia == {date(2027, 3, 10): 3.0}

    def test_ponte_poe_o_legado_sem_projeto_na_aba_outros(self, settings):
        senha = "senha-de-maquina-so-de-teste-0123456789"
        settings.PONTE_PLANILHA_TOKEN = senha
        formador = UsuarioFactory(first_name="Bia", last_name="Formadora", cpf="22222222222")
        legado = SolicitacaoFactory(
            projeto=None,
            municipio=MunicipioFactory(nome="Crato", uf="CE"),
            tipo_evento=TipoEventoFactory(nome="Presencial"),
            inicio=datetime(2027, 3, 10, 8, 0, tzinfo=FORTALEZA),
            fim=datetime(2027, 3, 10, 12, 0, tzinfo=FORTALEZA),
            status=Solicitacao.Status.APROVADO,
        )
        Participation.objects.create(solicitacao=legado, usuario=formador, role="FORMADOR")

        def ler(aba):
            return APIClient().get("/api/ponte-planilha/agenda/", {"sheet": aba}, HTTP_AUTHORIZATION=f"Bearer {senha}")

        em_outros, em_vidas = ler("Outros"), ler("Vidas")
        assert em_outros.status_code == 200 and em_vidas.status_code == 200

        assert str(legado.pk) in {linha["ID Sistema"] for linha in em_outros.json()}
        assert str(legado.pk) not in {linha["ID Sistema"] for linha in em_vidas.json()}
        linha = next(item for item in em_outros.json() if item["ID Sistema"] == str(legado.pk))
        assert (linha["projeto"], linha["tipo"], linha["Formador 1"]) == ("", "Presencial", "Bia Formadora")


# ----------------------------------------------------------------------------
# Listas SUPER e NAO_SUPER da Pré-agenda
# ----------------------------------------------------------------------------


class TestListasDaPreAgenda:
    def test_super_e_nao_super_nao_incluem_o_legado_sem_projeto(self):
        controle = UsuarioFactory()
        com_pacote_do_controle(controle)
        municipio, tipo = MunicipioFactory(), TipoEventoFactory(nome="Tipo Pre-agenda")
        dono = UsuarioFactory()

        def evento(projeto):
            return SolicitacaoFactory(
                usuario=dono,
                coordenador=dono,
                municipio=municipio,
                projeto=projeto,
                tipo_evento=tipo,
                inicio=INICIO,
                fim=FIM,
                status="aprovado",
            )

        e_super = evento(ProjetoFactory(super=True))
        e_nao_super = evento(ProjetoFactory())
        e_legado = evento(None)
        cliente = _client(controle)

        def ids(**params):
            corpo = cliente.get(URL, {"status": "approved", "page_size": 100, **params}).json()
            return {item["id"] for item in corpo.get("results", corpo)}

        assert ids(flow="SUPER") == {e_super.pk}
        assert ids(flow="NAO_SUPER") == {e_nao_super.pk}
        assert ids(flow="SUPER,NAO_SUPER") == {e_super.pk, e_nao_super.pk}
        assert ids() == {e_super.pk, e_nao_super.pk, e_legado.pk}
        assert ids(flow="OUTRA") == set()
