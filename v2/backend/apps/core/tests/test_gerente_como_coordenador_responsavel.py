"""O gerente da gerência também pode ser o coordenador responsável (decisão do Projeto, 17/12/2026).

Regra: o responsável (`Solicitacao.coordenador`, o 1º da caixa "Coordenador(es)") é COORDENADOR ou GERENTE vigente
em gerência ativa, na gerência do projeto. Fora disso, 400 em português. Os coordenadores além do responsável
(`coord_acompanha_ids`) seguem só COORDENADOR.

Aqui ficam: o seletor (`/lookup/usuarios/?role=Coordenador`), o salvar (criar, editar, lote, mover de gerência) e a
medida do que o nome ACRESCENTA ao gerente: nada em ver ou editar o evento comum (ela já é a gestora da gerência) e a
decisão da PA-02 fica igual; passam a existir para ela, como para qualquer responsável, a agenda, o convite do Google,
o rótulo e as ações em "Meus Eventos" e, na reprovada por pessoa, a edição e o reenvio (#2409), que são só de quem
criou ou responde.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportOptionalMemberAccess=false, reportIndexIssue=false, reportGeneralTypeIssues=false, reportCallIssue=false, reportOptionalSubscript=false

from __future__ import annotations

from datetime import date, timedelta
from typing import Any

from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

import pytest

from apps.core.models import AuditLog, EquipeGerencia, Gerencia, Participation, Solicitacao, Usuario
from apps.core.services.availability_service import ocupa_agenda_q
from apps.core.services.gcal.payload import build_attendees_for_solicitacao
from apps.core.services.solicitacao_reenvio import MSG_REPROVADA_SO_DE_QUEM_CRIOU
from apps.core.tests.factories import (
    GerenciaFactory,
    MunicipioFactory,
    ProjetoFactory,
    SolicitacaoFactory,
    TipoEventoFactory,
    UsuarioFactory,
    com_pacote_do_controle,
    com_pacote_do_dat,
    com_papel,
    liberar_par,
)

pytestmark = pytest.mark.django_db

MSG_RESPONSAVEL = "O coordenador responsável precisa ser coordenador ou gerente da gerência do projeto."
MSG_GERENTE_SO_RESPONSAVEL = (
    "O gerente da gerência só pode ser o coordenador responsável (o primeiro da caixa Coordenador(es))."
)


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


def _cliente(usuario: Usuario) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=usuario)
    return client


def _pessoa(papel: str, gerencia: Gerencia, **vinculo: Any) -> Usuario:
    usuario = UsuarioFactory()
    com_papel(usuario, papel, gerencia, **vinculo)
    return usuario


def _ids(response) -> set[int]:
    assert response.status_code == 200, response.data
    dados = response.data["results"] if isinstance(response.data, dict) else response.data
    return {item["id"] for item in dados}


def _erros(response) -> dict[str, Any]:
    return response.data.get("errors", response.data)


@pytest.fixture
def mundo():
    a = GerenciaFactory(pergunta_avaliar_formador=False)
    b = GerenciaFactory(pergunta_avaliar_formador=False)
    municipio = MunicipioFactory()
    projeto_a = ProjetoFactory(gerencia=a, fluxo="NAO_SUPER")
    projeto_b = ProjetoFactory(gerencia=b, fluxo="NAO_SUPER")
    liberar_par(municipio, projeto_a)
    liberar_par(municipio, projeto_b)
    return {
        "a": a,
        "b": b,
        "municipio": municipio,
        "tipo": TipoEventoFactory(),
        "projeto_a": projeto_a,
        "projeto_b": projeto_b,
        "coord_a": _pessoa("COORDENADOR", a),
        "gerente_a": _pessoa("GERENTE", a),
        "gerente_b": _pessoa("GERENTE", b),
        "apoio_a": _pessoa("APOIO", a),
        "equipe_a": _pessoa("EQUIPE", a),
        "formador_a": _pessoa("FORMADOR", a),
    }


def _payload(m: dict[str, Any], projeto=None, **extra: Any) -> dict[str, Any]:
    inicio = timezone.now() + timedelta(days=3)
    return {
        "municipio": m["municipio"].id,
        "projeto": (projeto or m["projeto_a"]).id,
        "tipo_evento": m["tipo"].id,
        "coordenador_acompanha": False,
        "inicio": inicio.isoformat(),
        "fim": (inicio + timedelta(hours=2)).isoformat(),
        **extra,
    }


def _cria(m: dict[str, Any], criador: Usuario, **extra: Any):
    return _cliente(criador).post("/api/solicitacoes/", _payload(m, **extra), format="json")


def _evento_de(m: dict[str, Any], responsavel: Usuario | None, *, projeto=None, **extra: Any) -> Solicitacao:
    inicio = timezone.now() + timedelta(days=5)
    dados: dict[str, Any] = {
        "usuario": m["coord_a"],
        "coordenador": responsavel,
        "projeto": projeto or m["projeto_a"],
        "municipio": m["municipio"],
        "tipo_evento": m["tipo"],
        "inicio": inicio,
        "fim": inicio + timedelta(hours=2),
        "status": "aprovado",
        **extra,
    }
    return SolicitacaoFactory(**dados)


# ============================================================================
# O seletor: /lookup/usuarios/?role=Coordenador&projeto_id=
# ============================================================================


class TestSeletorDoResponsavel:
    def test_traz_o_coordenador_e_o_gerente_da_gerencia_do_projeto_e_so_eles(self, mundo):
        m = mundo
        # Quem não vale: gerente de outra gerência, apoio, equipe, formador, vínculo vencido, vínculo desligado,
        # conta inativa e gerente de gerência inativa.
        _pessoa("GERENTE", m["a"], valid_to=date(2020, 1, 1))
        _pessoa("GERENTE", m["a"], ativo=False)
        com_papel(UsuarioFactory(is_active=False), "GERENTE", m["a"])
        _pessoa("GERENTE", GerenciaFactory(ativo=False))

        ids = _ids(_cliente(m["coord_a"]).get(f"/api/lookup/usuarios/?role=Coordenador&projeto_id={m['projeto_a'].id}"))

        assert ids == {m["coord_a"].id, m["gerente_a"].id}

    def test_gerente_que_busca_se_enxerga_e_enxerga_a_coordenadora(self, mundo):
        m = mundo
        ids = _ids(
            _cliente(m["gerente_a"]).get(f"/api/lookup/usuarios/?role=Coordenador&projeto_id={m['projeto_a'].id}")
        )
        assert ids == {m["coord_a"].id, m["gerente_a"].id}

    def test_busca_por_nome_sem_acento_acha_o_gerente(self, mundo):
        m = mundo
        # A busca sem acento acha pelo e-mail (sem acento), como em `busca_por_nome`.
        m["gerente_a"].first_name = "Conceição"
        m["gerente_a"].email = "conceicao.gerente@example.invalid"
        m["gerente_a"].save(update_fields=["first_name", "email"])
        resposta = _cliente(m["coord_a"]).get(
            f"/api/lookup/usuarios/?role=Coordenador&projeto_id={m['projeto_a'].id}&q=conceicao"
        )
        assert _ids(resposta) == {m["gerente_a"].id}

    def test_a_lista_de_formadores_nao_ganha_gerente_nenhum(self, mundo):
        m = mundo
        ids = _ids(_cliente(m["coord_a"]).get(f"/api/lookup/usuarios/?role=Formador&projeto_id={m['projeto_a'].id}"))
        assert ids == {m["formador_a"].id}

    def test_alcance_global_ve_o_gerente_so_da_gerencia_do_projeto(self, mundo):
        """O gerente que a caixa do responsável acrescenta é sempre o da gerência do projeto, também para o alcance
        global; os coordenadores seguem como sempre (sem filtro de gerência, regra anterior a este PR)."""
        m = mundo
        coord_b = _pessoa("COORDENADOR", m["b"])
        dat = UsuarioFactory()
        com_pacote_do_dat(dat)
        ids = _ids(_cliente(dat).get(f"/api/lookup/usuarios/?role=Coordenador&projeto_id={m['projeto_a'].id}"))
        assert {m["coord_a"].id, m["gerente_a"].id, coord_b.id} <= ids
        assert m["gerente_b"].id not in ids
        assert not ids & {m["apoio_a"].id, m["equipe_a"].id, m["formador_a"].id}

    def test_quando_o_gerente_e_pedido_de_fato_o_alcance_global_ve_o_de_toda_gerencia(self, mundo):
        """A lista de formadores da tela pede `Gerente` por conta própria: a restrição é só do gerente da caixa do
        responsável, não vale para quem pediu o papel."""
        m = mundo
        dat = UsuarioFactory()
        com_pacote_do_dat(dat)
        ids = _ids(
            _cliente(dat).get(f"/api/lookup/usuarios/?role=Formador,Coordenador,Gerente&projeto_id={m['projeto_a'].id}")
        )
        assert {m["gerente_a"].id, m["gerente_b"].id} <= ids


# ============================================================================
# O salvar: criar, editar, lote e mover de gerência
# ============================================================================


class TestSalvarComGerenteResponsavel:
    def test_cria_com_o_gerente_da_gerencia_como_responsavel(self, mundo):
        m = mundo
        resposta = _cria(m, m["coord_a"], coordenador=m["gerente_a"].id)
        assert resposta.status_code == 201, resposta.data
        evento = Solicitacao.objects.get(pk=resposta.data["id"])
        assert evento.coordenador_id == m["gerente_a"].id
        assert evento.usuario_id == m["coord_a"].id
        papeis = set(
            Participation.objects.filter(solicitacao=evento, role="COORDENADOR").values_list("usuario_id", flat=True)
        )
        assert papeis == {m["gerente_a"].id}

    def test_o_gerente_que_cria_pode_se_escolher_mas_vazio_continua_400(self, mundo):
        m = mundo
        assert _cria(m, m["gerente_a"], coordenador=m["gerente_a"].id).status_code == 201
        vazio = _cria(m, m["gerente_a"])
        assert vazio.status_code == 400
        assert "coordenador" in _erros(vazio)

    def test_caixa_vazia_so_vale_para_quem_e_coordenador_na_gerencia_do_projeto(self, mundo):
        """Gerente aqui e coordenador em outra gerência não vira responsável por padrão: o padrão pede o papel
        COORDENADOR na gerência do projeto (o mesmo do `responsavel_padrao` do /lookup/projetos/)."""
        m = mundo
        misto = _pessoa("GERENTE", m["a"])
        com_papel(misto, "COORDENADOR", m["b"])
        recusada = _cria(m, misto)
        assert recusada.status_code == 400
        assert "coordenador" in _erros(recusada)
        assert not Solicitacao.objects.exists()

        # O controle positivo: a coordenadora da gerência do projeto segue sendo o padrão.
        aceita = _cria(m, m["coord_a"])
        assert aceita.status_code == 201, aceita.data
        assert Solicitacao.objects.get(pk=aceita.data["id"]).coordenador_id == m["coord_a"].id

    @pytest.mark.parametrize("quem", ["gerente_b", "apoio_a", "equipe_a", "formador_a"])
    def test_recusa_com_400_quem_nao_e_coordenador_nem_gerente_da_gerencia(self, mundo, quem):
        m = mundo
        resposta = _cria(m, m["coord_a"], coordenador=m[quem].id)
        assert resposta.status_code == 400
        assert _erros(resposta)["coordenador"] == [MSG_RESPONSAVEL]
        assert not Solicitacao.objects.filter(coordenador=m[quem]).exists()

    def test_gerente_com_vinculo_vencido_nao_vale(self, mundo):
        m = mundo
        ex_gerente = _pessoa("GERENTE", m["a"], valid_to=date(2020, 1, 1))
        resposta = _cria(m, m["coord_a"], coordenador=ex_gerente.id)
        assert resposta.status_code == 400
        assert _erros(resposta)["coordenador"] == [MSG_RESPONSAVEL]

    def test_edita_trocando_o_responsavel_para_o_gerente(self, mundo):
        m = mundo
        evento = _evento_de(m, m["coord_a"])
        Participation.objects.create(solicitacao=evento, usuario=m["coord_a"], role="COORDENADOR")
        resposta = _cliente(m["coord_a"]).patch(
            f"/api/solicitacoes/{evento.id}/", {"coordenador": m["gerente_a"].id}, format="json"
        )
        assert resposta.status_code == 200, resposta.data
        evento.refresh_from_db()
        assert evento.coordenador_id == m["gerente_a"].id
        convidados = set(
            Participation.objects.filter(solicitacao=evento, role="COORDENADOR").values_list("usuario_id", flat=True)
        )
        assert convidados == {m["gerente_a"].id}

    def test_edita_recusando_o_gerente_de_outra_gerencia(self, mundo):
        m = mundo
        evento = _evento_de(m, m["coord_a"])
        resposta = _cliente(m["coord_a"]).patch(
            f"/api/solicitacoes/{evento.id}/", {"coordenador": m["gerente_b"].id}, format="json"
        )
        assert resposta.status_code == 400
        assert _erros(resposta)["coordenador"] == [MSG_RESPONSAVEL]
        evento.refresh_from_db()
        assert evento.coordenador_id == m["coord_a"].id

    def test_lote_aceita_o_gerente_e_recusa_o_de_outra_gerencia_sem_criar_nada(self, mundo):
        m = mundo
        itens = [_payload(m, coordenador=m["gerente_a"].id), _payload(m, coordenador=m["gerente_b"].id)]
        recusado = _cliente(m["coord_a"]).post("/api/solicitacoes/lote/", {"eventos": itens}, format="json")
        assert recusado.status_code == 400, recusado.data
        assert recusado.data["code"] == "lote_invalido"
        assert [i["indice"] for i in recusado.data["errors"]["itens"]] == [1]
        assert Solicitacao.objects.count() == 0

        aceito = _cliente(m["coord_a"]).post("/api/solicitacoes/lote/", {"eventos": itens[:1]}, format="json")
        assert aceito.status_code == 201, aceito.data
        assert list(Solicitacao.objects.values_list("coordenador_id", flat=True)) == [m["gerente_a"].id]

    def test_mover_para_outra_gerencia_revalida_o_gerente_responsavel(self, mundo):
        m = mundo
        coord_a_e_b = _pessoa("COORDENADOR", m["a"])
        com_papel(coord_a_e_b, "COORDENADOR", m["b"])
        evento = _evento_de(m, m["gerente_a"], usuario=coord_a_e_b)
        resposta = _cliente(coord_a_e_b).patch(
            f"/api/solicitacoes/{evento.id}/", {"projeto": m["projeto_b"].id}, format="json"
        )
        assert resposta.status_code == 400
        assert "coordenador" in _erros(resposta)
        evento.refresh_from_db()
        assert evento.projeto_id == m["projeto_a"].id

    def test_o_gerente_nao_entra_como_coordenador_a_mais(self, mundo):
        """O nome de responsável não se estende aos demais coordenadores (COORD_ACOMPANHA): decisão só do 1º da caixa."""
        m = mundo
        resposta = _cria(
            m,
            m["coord_a"],
            coordenador=m["coord_a"].id,
            extra_participants={"coord_acompanha_ids": [m["gerente_a"].id]},
        )
        assert resposta.status_code == 400
        assert _erros(resposta)["coord_acompanha_ids"] == [MSG_GERENTE_SO_RESPONSAVEL]
        assert not Participation.objects.filter(usuario=m["gerente_a"], role="COORD_ACOMPANHA").exists()

    def test_coordenador_a_mais_de_fora_segue_com_a_mensagem_de_sempre(self, mundo):
        m = mundo
        resposta = _cria(
            m,
            m["coord_a"],
            coordenador=m["coord_a"].id,
            extra_participants={"coord_acompanha_ids": [m["gerente_b"].id]},
        )
        assert resposta.status_code == 400
        assert _erros(resposta)["coord_acompanha_ids"] == [
            "Cada coordenador precisa ser coordenador da gerência do projeto."
        ]


# ============================================================================
# O que o nome ACRESCENTA ao gerente (regra do projeto para mudança de privilégio)
# ============================================================================


class TestOQueONomeAcrescenta:
    def test_ver_e_editar_o_evento_comum_ficam_iguais_porque_ela_ja_e_a_gestora_da_gerencia(self, mundo):
        m = mundo
        evento = _evento_de(m, m["coord_a"])
        cliente = _cliente(m["gerente_a"])

        def foto() -> tuple[set[int], set[int], int]:
            lista = _ids(cliente.get("/api/solicitacoes/"))
            meus = _ids(cliente.get("/api/me/events/"))
            return (
                lista,
                meus,
                cliente.patch(f"/api/solicitacoes/{evento.id}/", {"local": "x"}, format="json").status_code,
            )

        antes = foto()
        evento.coordenador = m["gerente_a"]
        evento.save(update_fields=["coordenador"])
        depois = foto()

        assert antes == depois
        assert evento.id in depois[0] and evento.id in depois[1] and depois[2] == 200

    def test_gerente_nomeada_em_evento_de_outra_gerencia_nao_ganha_alcance(self, mundo):
        """Só o banco chega aqui (o salvar recusa): o nome sozinho não abre ver, editar nem a lista de pendente."""
        m = mundo
        evento = _evento_de(m, m["gerente_a"], projeto=m["projeto_b"], status="pendente")
        cliente = _cliente(m["gerente_a"])

        assert evento.id not in _ids(cliente.get("/api/solicitacoes/"))
        assert evento.id not in _ids(cliente.get("/api/me/events/"))
        assert cliente.patch(f"/api/solicitacoes/{evento.id}/", {"local": "x"}, format="json").status_code == 404

    def test_meus_eventos_chama_a_gerente_de_responsavel_e_passa_a_dar_as_acoes_na_linha(self, mundo):
        """Em "Meus Eventos" as ações (editar, excluir, reenviar) só vêm no que a pessoa criou ou em que é a
        responsável: nomeada, a linha dela ganha as ações. O poder de editar e excluir o evento comum não muda (o ramo
        da gestora já o dava pela tela de Solicitações; o PATCH iguala antes e depois no teste acima)."""
        m = mundo
        evento = _evento_de(m, m["coord_a"])
        cliente = _cliente(m["gerente_a"])

        def linha() -> dict[str, Any]:
            itens = cliente.get("/api/me/events/").data["results"]
            return next(i for i in itens if i["id"] == evento.id)

        antes = linha()
        assert antes["meu_papel"] == "setor"
        assert antes["acoes"] is None
        evento.coordenador = m["gerente_a"]
        evento.save(update_fields=["coordenador"])
        depois = linha()
        assert depois["meu_papel"] == "responsavel"
        assert depois["acoes"]["pode_editar"] is True

    def test_editar_e_reenviar_a_reprovada_passam_a_ser_dela_so_depois_de_nomeada(self, mundo):
        """A reprovada por pessoa se corrige e se reenvia só por quem criou ou é o responsável (#2409, "a gerência só
        decide"). Sem o nome, a gerente toma 400 ao editar e 403 ao reenviar; nomeada, edita e reenvia. É o único ganho
        em ver/editar que o nome traz a ela."""
        m = mundo
        projeto_super = ProjetoFactory(gerencia=m["a"], fluxo="SUPER")
        liberar_par(m["municipio"], projeto_super)
        evento = _evento_de(m, m["coord_a"], projeto=projeto_super, status="pendente")
        aprovadora = UsuarioFactory()
        com_pacote_do_controle(aprovadora)
        reprova = _cliente(aprovadora).patch(
            f"/api/solicitacoes/{evento.id}/reject/", {"justificativa": "Troque o formador."}, format="json"
        )
        assert reprova.status_code == 200, reprova.content
        gerente = _cliente(m["gerente_a"])
        url = f"/api/solicitacoes/{evento.id}/"

        edita_sem_nome = gerente.patch(url, {"local": "Sala nova"}, format="json")
        assert edita_sem_nome.status_code == 400, edita_sem_nome.content
        assert _erros(edita_sem_nome)["non_field_errors"] == [MSG_REPROVADA_SO_DE_QUEM_CRIOU]
        reenvia_sem_nome = gerente.post(f"{url}reenviar/", format="json")
        assert reenvia_sem_nome.status_code == 403, reenvia_sem_nome.content
        assert reenvia_sem_nome.json()["code"] == "reenvio_so_de_quem_criou"
        evento.refresh_from_db()
        assert evento.status == "reprovado"
        assert evento.local != "Sala nova"

        evento.coordenador = m["gerente_a"]
        evento.save(update_fields=["coordenador"])
        edita = gerente.patch(url, {"local": "Sala nova"}, format="json")
        assert edita.status_code == 200, edita.content
        reenvia = gerente.post(f"{url}reenviar/", format="json")
        assert reenvia.status_code == 200, reenvia.content
        evento.refresh_from_db()
        assert evento.status == "pendente"
        assert evento.local == "Sala nova"

    def test_a_agenda_dela_so_fica_ocupada_quando_o_responsavel_acompanha(self, mundo):
        m = mundo
        acompanha = _evento_de(m, m["gerente_a"], coordenador_acompanha=True)
        nao_acompanha = _evento_de(m, m["gerente_a"], coordenador_acompanha=False)

        ocupados = set(Solicitacao.objects.filter(ocupa_agenda_q(m["gerente_a"])).values_list("id", flat=True))

        assert ocupados == {acompanha.id}
        assert nao_acompanha.id not in ocupados

    def test_o_convite_do_google_vai_para_ela_e_nao_para_quem_cadastrou(self, mundo):
        m = mundo
        resposta = _cria(m, m["coord_a"], coordenador=m["gerente_a"].id)
        assert resposta.status_code == 201, resposta.data
        evento = Solicitacao.objects.get(pk=resposta.data["id"])
        emails = {a["email"] for a in build_attendees_for_solicitacao(evento)}
        assert emails == {m["gerente_a"].email}


# ============================================================================
# PA-02: o gerente que aprova pela Superintendência não decide o evento de que é responsável
# ============================================================================


class TestAprovadoraResponsavelNaoDecide:
    @pytest.fixture
    def super_(self, mundo):
        m = mundo
        g1, _ = Gerencia.objects.get_or_create(nome="SUPERINTENDENCIA", defaults={"nome_setor": "Super"})
        projeto = ProjetoFactory(gerencia=g1, fluxo="SUPER")
        liberar_par(m["municipio"], projeto)
        coord_g1 = _pessoa("COORDENADOR", g1)
        aprovadora = _pessoa("GERENTE", g1)
        outra_aprovadora = _pessoa("GERENTE", g1)
        return {"projeto": projeto, "coord": coord_g1, "aprovadora": aprovadora, "outra": outra_aprovadora}

    def test_nomeada_responsavel_nao_aprova_nem_reprova_e_a_outra_aprovadora_decide(self, mundo, super_):
        m = mundo
        criada = _cliente(super_["coord"]).post(
            "/api/solicitacoes/",
            _payload(m, super_["projeto"], coordenador=super_["aprovadora"].id),
            format="json",
        )
        assert criada.status_code == 201, criada.data
        evento = Solicitacao.objects.get(pk=criada.data["id"])
        assert evento.status == "pendente"
        assert evento.coordenador_id == super_["aprovadora"].id

        for acao in ("approve", "reject"):
            recusa = _cliente(super_["aprovadora"]).patch(
                f"/api/solicitacoes/{evento.id}/{acao}/", {"reason": "x"}, format="json"
            )
            assert recusa.status_code == 403, recusa.content
            assert recusa.json()["code"] == "self_approval_forbidden"
        evento.refresh_from_db()
        assert evento.status == "pendente"
        assert (
            not AuditLog.objects.filter(model_name="Solicitacao", details__solicitacao_id=evento.id)
            .exclude(action=AuditLog.Action.CREATE)
            .exists()
        )

        decide = _cliente(super_["outra"]).patch(f"/api/solicitacoes/{evento.id}/approve/", format="json")
        assert decide.status_code == 200, decide.content
        evento.refresh_from_db()
        assert evento.status == "aprovado"


def test_o_gerente_continua_gerente_depois_de_ser_responsavel(mundo):
    """O nome não troca o papel: o vínculo de GERENTE segue sendo o único (nenhum vínculo de COORDENADOR nasce)."""
    m = mundo
    assert _cria(m, m["coord_a"], coordenador=m["gerente_a"].id).status_code == 201
    assert list(EquipeGerencia.objects.filter(usuario=m["gerente_a"]).values_list("papel", flat=True)) == ["GERENTE"]
