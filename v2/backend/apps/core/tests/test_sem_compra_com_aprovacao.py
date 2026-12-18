"""
Evento sem compra vai para aprovação (pedido do dono, 03/11/2026).

"Às vezes é necessário criar eventos em municípios sem compra." Decisões:
- todos os que criam evento podem escolher um município sem compra para o projeto (a tela avisa);
- esse evento SEMPRE nasce `pendente`, mesmo em projeto NAO_SUPER (que sem isso nasce aprovado);
- aprova quem já aprova hoje (`solicitation_approval_basis`, PA-02): DAT, Controle e o superusuário
  decidem qualquer projeto; a gerente da Superintendência segue só no fluxo SUPER da g1.

Defaults levados ao dono:
1. quem é isento da regra da compra (superusuário e a capacidade, hoje u1 + DAT) cria como antes;
2. o projeto "em espera" (sem compra em município nenhum) segue fora das listas;
3. na edição, mudar o VALOR do par para um sem compra rebaixa a aprovada para pendente (o registro das
   outras edições materiais); a pendente segue pendente; salvar com o mesmo par não rebaixa.

Decisão do Projeto, 17/12/2026 (`TestAprovaSozinhaQuandoACompraChega`): o pendente NAO_SUPER que só espera por
falta de compra, e que ninguém decidiu, aprova sozinho na edição que deixa o par com compra.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false

from __future__ import annotations

import itertools
from datetime import datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from django.core.cache import cache
from django.db import connection
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

import pytest

from apps.core.models import AuditLog, EquipeGerencia, Gerencia, Municipio, Solicitacao
from apps.core.tests.factories import (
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

_TZ = ZoneInfo("America/Fortaleza")
_DIA = itertools.count(1)
_N = itertools.count(1)
_AVISO = "Sem compra neste município para este projeto"


@pytest.fixture(autouse=True)
def _cache_limpo(db):
    cache.clear()
    yield
    cache.clear()


def _horario() -> tuple[datetime, datetime]:
    """Uma segunda-feira por evento (07/04/2031 é segunda): nada conflita na agenda."""
    inicio = datetime(2031, 4, 7, 9, tzinfo=_TZ) + timedelta(weeks=next(_DIA))
    return inicio, inicio.replace(hour=11)


def _pessoa(**kwargs):
    n = next(_N)
    return UsuarioFactory(
        username=f"sem_compra_{n}", email=f"sem_compra_{n}@example.invalid", first_name=f"Pessoa{n}", **kwargs
    )


@pytest.fixture
def c():
    g = Gerencia.objects.create(nome="G-SEM-COMPRA", nome_setor="Setor Sem Compra", pergunta_avaliar_formador=False)
    coord = _pessoa()
    com_papel(coord, "COORDENADOR", g)
    formador = _pessoa()
    com_papel(formador, "FORMADOR", g)
    dados = {
        "g": g,
        "com_compra": MunicipioFactory(nome="Municipio Com Compra", uf="CE"),
        "sem_compra": MunicipioFactory(nome="Municipio Sem Compra", uf="CE"),
        "tipo": TipoEventoFactory(nome="Formacao Sem Compra"),
        "nao_super": ProjetoFactory(nome="Ficticio Nao Super", gerencia=g),
        "super": ProjetoFactory(nome="Ficticio Super", gerencia=g, fluxo="SUPER"),
        "coord": coord,
        "formador": formador,
    }
    liberar_par(dados["com_compra"], dados["nao_super"])
    liberar_par(dados["com_compra"], dados["super"])
    return dados


def _client(user) -> APIClient:
    cl = APIClient()
    cl.force_authenticate(user)
    return cl


def _payload(c, municipio, projeto) -> dict[str, Any]:
    inicio, fim = _horario()
    return {
        "municipio": municipio.id,
        "projeto": projeto.id,
        "tipo_evento": c["tipo"].id,
        "inicio": inicio.isoformat(),
        "fim": fim.isoformat(),
        "extra_participants": {"formador_ids": [c["formador"].id]},
        "coordenador": c["coord"].id,
        "coordenador_acompanha": False,
    }


def _post(c, user, municipio, projeto):
    return _client(user).post("/api/solicitacoes/", _payload(c, municipio, projeto), format="json")


def _logs(sol_id: int, action: str) -> list[AuditLog]:
    return list(AuditLog.objects.filter(model_name="Solicitacao", action=action, details__solicitacao_id=sol_id))


def _existente(c, municipio, projeto, status: str) -> Solicitacao:
    inicio, fim = _horario()
    sol = SolicitacaoFactory(
        usuario=c["coord"],
        coordenador=c["coord"],
        municipio=municipio,
        projeto=projeto,
        tipo_evento=c["tipo"],
        inicio=inicio,
        fim=fim,
        status=status,
        gcal_status="NONE",
    )
    return sol


# ============================================================================ criação


class TestCriacao:
    def test_nao_super_sem_compra_nasce_pendente(self, c):
        r = _post(c, c["coord"], c["sem_compra"], c["nao_super"])
        assert r.status_code == 201, r.data
        assert r.data["status"] == "pendente"
        assert r.data["sem_compra"] is True
        (log,) = _logs(r.data["id"], AuditLog.Action.CREATE)
        assert log.details["sem_compra"] is True

    def test_nao_super_com_compra_segue_aprovado(self, c):
        r = _post(c, c["coord"], c["com_compra"], c["nao_super"])
        assert r.status_code == 201, r.data
        assert r.data["status"] == "aprovado"
        assert r.data["sem_compra"] is False
        (log,) = _logs(r.data["id"], AuditLog.Action.CREATE)
        assert log.details["sem_compra"] is False

    def test_super_sem_compra_nasce_pendente_com_marcador(self, c):
        r = _post(c, c["coord"], c["sem_compra"], c["super"])
        assert r.status_code == 201, r.data
        assert r.data["status"] == "pendente"
        (log,) = _logs(r.data["id"], AuditLog.Action.CREATE)
        assert log.details["sem_compra"] is True

    @pytest.mark.parametrize("isento", ["superuser", "dat"])
    def test_isento_sem_compra_cria_como_antes(self, c, isento):
        user = UsuarioFactory(superuser=True) if isento == "superuser" else _pessoa()
        if isento == "dat":
            com_pacote_do_dat(user)
        r = _post(c, user, c["sem_compra"], c["nao_super"])
        assert r.status_code == 201, r.data
        assert r.data["status"] == "aprovado"
        assert all(log.details["sem_compra"] is False for log in _logs(r.data["id"], AuditLog.Action.CREATE))

    def test_lote_sem_compra_nasce_pendente(self, c):
        eventos = [_payload(c, c["sem_compra"], c["nao_super"]), _payload(c, c["com_compra"], c["nao_super"])]
        r = _client(c["coord"]).post("/api/solicitacoes/lote/", {"eventos": eventos}, format="json")
        assert r.status_code == 201, r.data
        sem, com = r.data["eventos"]
        assert sem["status"] == "pendente"
        assert com["status"] == "aprovado"
        (log,) = _logs(sem["id"], AuditLog.Action.CREATE)
        assert log.details == {
            "solicitacao_id": sem["id"],
            "projeto_id": c["nao_super"].id,
            "sem_compra": True,
            "fluxo_do_projeto": "NAO_SUPER",
            "lote": True,
        }

    def test_municipio_segue_obrigatorio(self, c):
        payload = _payload(c, c["sem_compra"], c["nao_super"])
        del payload["municipio"]
        r = _client(c["coord"]).post("/api/solicitacoes/", payload, format="json")
        assert r.status_code == 400, r.data


# ============================================================================ edição


class TestEdicao:
    def test_aprovada_que_passa_a_par_sem_compra_volta_para_pendente(self, c):
        sol = _existente(c, c["com_compra"], c["nao_super"], "aprovado")
        r = _client(c["coord"]).patch(f"/api/solicitacoes/{sol.id}/", {"municipio": c["sem_compra"].id}, format="json")
        assert r.status_code == 200, r.data
        sol.refresh_from_db()
        assert sol.status == "pendente"
        (log,) = _logs(sol.id, AuditLog.Action.UPDATE)
        assert log.details["sem_compra"] is True
        assert log.details["reaprovacao"] == {"campos": ["municipio"]}

    def test_pendente_que_passa_a_par_sem_compra_segue_pendente(self, c):
        sol = _existente(c, c["com_compra"], c["nao_super"], "pendente")
        r = _client(c["coord"]).patch(f"/api/solicitacoes/{sol.id}/", {"municipio": c["sem_compra"].id}, format="json")
        assert r.status_code == 200, r.data
        sol.refresh_from_db()
        assert sol.status == "pendente"
        (log,) = _logs(sol.id, AuditLog.Action.UPDATE)
        assert log.details["sem_compra"] is True

    def test_salvar_sem_mudar_o_par_sem_compra_nao_rebaixa(self, c):
        sol = _existente(c, c["sem_compra"], c["nao_super"], "aprovado")
        r = _client(c["coord"]).patch(
            f"/api/solicitacoes/{sol.id}/",
            {"municipio": c["sem_compra"].id, "projeto": c["nao_super"].id, "observacoes": "mesmo par"},
            format="json",
        )
        assert r.status_code == 200, r.data
        sol.refresh_from_db()
        assert sol.status == "aprovado"
        (log,) = _logs(sol.id, AuditLog.Action.UPDATE)
        assert "sem_compra" not in log.details
        assert "reaprovacao" not in log.details

    def test_isento_muda_para_par_sem_compra_sem_rebaixar(self, c):
        sol = _existente(c, c["com_compra"], c["nao_super"], "aprovado")
        admin = UsuarioFactory(superuser=True)
        r = _client(admin).patch(f"/api/solicitacoes/{sol.id}/", {"municipio": c["sem_compra"].id}, format="json")
        assert r.status_code == 200, r.data
        sol.refresh_from_db()
        assert sol.status == "aprovado"


# ============================================================================ validate e lookup


class TestValidateELookup:
    def _validate(self, c, user, municipio, projeto):
        payload = {
            "municipio": {"id": municipio.id},
            "projeto": {"id": projeto.id},
            "tipo_evento": {"id": c["tipo"].id},
            "date": "2031-04-07",
            "start": "09:00",
            "end": "11:00",
            "participants": {},
        }
        return _client(user).post("/api/solicitacoes/validate/", payload, format="json").json()

    def test_validate_avisa_sem_bloquear(self, c):
        corpo = self._validate(c, c["coord"], c["sem_compra"], c["nao_super"])
        assert corpo["ok"] is True, corpo
        assert corpo["errors"] == []
        assert any(_AVISO in w for w in corpo["warnings"])

    def test_validate_com_compra_sem_aviso(self, c):
        corpo = self._validate(c, c["coord"], c["com_compra"], c["nao_super"])
        assert corpo["ok"] is True, corpo
        assert corpo["warnings"] == []

    def test_validate_isento_sem_aviso(self, c):
        corpo = self._validate(c, UsuarioFactory(superuser=True), c["sem_compra"], c["nao_super"])
        assert corpo["warnings"] == []

    def test_lookup_marcar_sem_compra_devolve_todos_marcados(self, c):
        params = {"projeto_id": c["nao_super"].id, "marcar_sem_compra": "true", "q": "Municipio"}
        itens = _client(c["coord"]).get("/api/lookup/municipios/", params).json()
        marcas = {i["id"]: i["sem_compra"] for i in itens}
        assert marcas[c["com_compra"].id] is False
        assert marcas[c["sem_compra"].id] is True
        # com compra primeiro: a lista sem busca (teto de 100) não esconde o município com compra
        ids = [i["id"] for i in itens]
        assert ids.index(c["com_compra"].id) < ids.index(c["sem_compra"].id)

    def test_lookup_sem_o_parametro_nao_muda(self, c):
        params = {"projeto_id": c["nao_super"].id, "com_compra": "true", "q": "Municipio"}
        itens = _client(c["coord"]).get("/api/lookup/municipios/", params).json()
        assert [i["id"] for i in itens] == [c["com_compra"].id]
        assert all("sem_compra" not in i for i in itens)

    def test_lookup_isento_marcado_nao_ve_aviso(self, c):
        """O isento cria sem compra sem aprovação: a marca seria aviso falso."""
        params = {"projeto_id": c["nao_super"].id, "marcar_sem_compra": "true", "q": "Municipio"}
        itens = _client(UsuarioFactory(superuser=True)).get("/api/lookup/municipios/", params).json()
        assert {c["com_compra"].id, c["sem_compra"].id} <= {i["id"] for i in itens}
        assert all(i["sem_compra"] is False for i in itens)

    def test_lookup_projetos_em_espera_segue_fora(self, c):
        em_espera = ProjetoFactory(nome="Ficticio Em Espera", gerencia=c["g"])
        ids = {i["id"] for i in _client(c["coord"]).get("/api/lookup/projetos/", {"com_compra": "true"}).json()}
        assert c["nao_super"].id in ids
        assert em_espera.id not in ids


# ============================================================================ aprovação


_G1 = "SUPERINTENDENCIA"


def _gerente_super():
    g1, _ = Gerencia.objects.get_or_create(nome=_G1, defaults={"nome_setor": "Super"})
    user = _pessoa(groups=["Gerente"])
    EquipeGerencia.objects.create(usuario=user, gerencia=g1, papel="GERENTE")
    return user


def _controle():
    user = _pessoa()
    com_pacote_do_controle(user)
    return user


def _dat():
    user = _pessoa()
    com_pacote_do_dat(user)
    return user


@pytest.fixture
def pendente_sem_compra(c) -> int:
    r = _post(c, c["coord"], c["sem_compra"], c["nao_super"])
    assert r.status_code == 201 and r.data["status"] == "pendente", r.data
    return r.data["id"]


class TestAprovacao:
    @pytest.mark.parametrize("quem", [_controle, _dat, lambda: UsuarioFactory(superuser=True)])
    def test_quem_aprova_qualquer_projeto_aprova(self, pendente_sem_compra, quem):
        r = _client(quem()).patch(f"/api/solicitacoes/{pendente_sem_compra}/approve/", format="json")
        assert r.status_code == 200, r.content
        assert Solicitacao.objects.get(pk=pendente_sem_compra).status == "aprovado"

    def test_gerente_da_superintendencia_fica_fora(self, pendente_sem_compra):
        r = _client(_gerente_super()).patch(f"/api/solicitacoes/{pendente_sem_compra}/approve/", format="json")
        assert r.status_code == 403, r.content
        assert r.json()["code"] == "out_of_approval_scope"

    def test_quem_criou_nao_aprova(self, c):
        criadora = _controle()
        com_papel(criadora, "COORDENADOR", c["g"])
        r = _post(c, criadora, c["sem_compra"], c["nao_super"])
        assert r.status_code == 201 and r.data["status"] == "pendente", r.data
        r = _client(criadora).patch(f"/api/solicitacoes/{r.data['id']}/approve/", format="json")
        assert r.status_code == 403, r.content
        assert r.json()["code"] == "self_approval_forbidden"

    def test_fila_de_aprovacoes_mostra_o_nao_super_sem_compra(self, c, pendente_sem_compra):
        params = {"flow": "SUPER,NAO_SUPER", "status": "pendente"}
        corpo = _client(_controle()).get("/api/solicitacoes/", params).json()
        linhas = {s["id"]: s for s in corpo["results"]}
        assert linhas[pendente_sem_compra]["sem_compra"] is True
        # o filtro de um fluxo só não muda
        so_super = _client(_controle()).get("/api/solicitacoes/", {"flow": "SUPER", "status": "pendente"}).json()
        assert pendente_sem_compra not in {s["id"] for s in so_super["results"]}

    def test_home_conta_o_nao_super_sem_compra_para_quem_decide(self, pendente_sem_compra):
        assert _client(_controle()).get("/api/stats/home/").json()["pending_approvals"] == 1
        assert _client(_gerente_super()).get("/api/stats/home/").json()["pending_approvals"] == 0

    def test_sem_compra_na_lista_em_numero_constante_de_consultas(self, c):
        """`sem_compra` sai para a página inteira numa consulta (sem N+1)."""
        for _ in range(3):
            _post(c, c["coord"], c["sem_compra"], c["nao_super"])
        admin = UsuarioFactory(superuser=True)
        cl = _client(admin)
        cl.get("/api/solicitacoes/", {"status": "pendente"})  # aquece caches de RBAC
        with CaptureQueriesContext(connection) as tres:
            cl.get("/api/solicitacoes/", {"status": "pendente"})
        for _ in range(3):
            _post(c, c["coord"], c["sem_compra"], c["nao_super"])
        with CaptureQueriesContext(connection) as seis:
            corpo = cl.get("/api/solicitacoes/", {"status": "pendente"}).json()
        assert len(corpo["results"]) == 6
        assert all(s["sem_compra"] for s in corpo["results"])
        assert len(seis.captured_queries) == len(tres.captured_queries)


# ============================================================================ revisão, rodada 1


def _g1_super_pendente(c) -> Solicitacao:
    """Pendente SUPER da g1: o escopo da gerente da Superintendência."""
    g1, _ = Gerencia.objects.get_or_create(nome=_G1, defaults={"nome_setor": "Super"})
    projeto = ProjetoFactory(nome="Ficticio Super G1", gerencia=g1, fluxo="SUPER")
    return _existente(c, c["com_compra"], projeto, "pendente")


class TestRevisaoRodada1:
    def test_a_gerente_da_superintendencia_ve_o_nao_super_como_fora_do_que_decide(self, c, pendente_sem_compra):
        no_escopo = _g1_super_pendente(c)
        params = {"flow": "SUPER,NAO_SUPER", "status": "pendente"}
        linhas = {s["id"]: s for s in _client(_gerente_super()).get("/api/solicitacoes/", params).json()["results"]}
        assert linhas[pendente_sem_compra]["decisao_impedida"] == "fora_do_escopo"
        assert linhas[no_escopo.id]["decisao_impedida"] is None
        # quem decide qualquer projeto não ganha o impedimento
        linhas = {s["id"]: s for s in _client(_controle()).get("/api/solicitacoes/", params).json()["results"]}
        assert linhas[pendente_sem_compra]["decisao_impedida"] is None

    def test_d_projeto_em_espera_segue_sem_evento(self, c):
        em_espera = ProjetoFactory(nome="Ficticio Em Espera Dois", gerencia=c["g"])
        r = _post(c, c["coord"], c["sem_compra"], em_espera)
        assert r.status_code == 400, r.data
        assert "projeto" in r.data["errors"]
        assert not Solicitacao.objects.filter(projeto=em_espera).exists()

    def test_d_projeto_em_espera_no_lote(self, c):
        em_espera = ProjetoFactory(nome="Ficticio Em Espera Tres", gerencia=c["g"])
        eventos = [_payload(c, c["com_compra"], c["nao_super"]), _payload(c, c["sem_compra"], em_espera)]
        r = _client(c["coord"]).post("/api/solicitacoes/lote/", {"eventos": eventos}, format="json")
        assert r.status_code == 400, r.data
        (item,) = r.data["errors"]["itens"]
        assert item["indice"] == 1
        assert "projeto" in item["errors"]

    def test_d_isento_segue_criando_em_projeto_em_espera(self, c):
        em_espera = ProjetoFactory(nome="Ficticio Em Espera Quatro", gerencia=c["g"])
        r = _post(c, UsuarioFactory(superuser=True), c["sem_compra"], em_espera)
        assert r.status_code == 201, r.data

    def test_d_edicao_para_projeto_em_espera_400(self, c):
        em_espera = ProjetoFactory(nome="Ficticio Em Espera Cinco", gerencia=c["g"])
        sol = _existente(c, c["com_compra"], c["nao_super"], "aprovado")
        r = _client(c["coord"]).patch(f"/api/solicitacoes/{sol.id}/", {"projeto": em_espera.id}, format="json")
        assert r.status_code == 400, r.data
        assert "projeto" in r.data["errors"]

    def test_e_reprovada_nao_se_exclui_por_quem_criou(self, c, pendente_sem_compra):
        r = _client(_controle()).patch(
            f"/api/solicitacoes/{pendente_sem_compra}/reject/", {"reason": "sem compra"}, format="json"
        )
        assert r.status_code == 200, r.content
        r = _client(c["coord"]).delete(f"/api/solicitacoes/{pendente_sem_compra}/")
        assert r.status_code == 400, r.content
        assert Solicitacao.objects.filter(pk=pendente_sem_compra).exists()

    def test_e_aprovada_nao_se_exclui_e_a_lista_diz(self, c, pendente_sem_compra):
        r = _client(_controle()).patch(f"/api/solicitacoes/{pendente_sem_compra}/approve/", format="json")
        assert r.status_code == 200, r.content
        linha = _client(c["coord"]).get(f"/api/solicitacoes/{pendente_sem_compra}/").json()
        assert linha["pode_excluir"] is False
        assert _client(c["coord"]).delete(f"/api/solicitacoes/{pendente_sem_compra}/").status_code == 400

    def test_e_nao_super_auto_aprovado_sem_decisao_segue_excluivel(self, c):
        r = _post(c, c["coord"], c["com_compra"], c["nao_super"])
        assert r.status_code == 201 and r.data["status"] == "aprovado", r.data
        assert r.data["pode_excluir"] is True
        assert _client(c["coord"]).delete(f"/api/solicitacoes/{r.data['id']}/").status_code == 204

    def test_f_marca_sem_compra_fica_pela_origem(self, c, pendente_sem_compra):
        liberar_par(c["sem_compra"], c["nao_super"])  # a compra entrou antes da decisão
        linha = _client(_controle()).get(f"/api/solicitacoes/{pendente_sem_compra}/").json()
        assert linha["sem_compra"] is True
        # pendente com compra e sem marca de origem: sem a Tag
        outra = _existente(c, c["com_compra"], c["nao_super"], "pendente")
        assert _client(_controle()).get(f"/api/solicitacoes/{outra.id}/").json()["sem_compra"] is False

    def test_c_lookup_confere_um_municipio_pelo_id(self, c):
        params = {"projeto_id": c["nao_super"].id, "marcar_sem_compra": "true", "municipio_id": c["sem_compra"].id}
        itens = _client(c["coord"]).get("/api/lookup/municipios/", params).json()
        assert [(i["id"], i["sem_compra"]) for i in itens] == [(c["sem_compra"].id, True)]


# ============================================================================ revisão, rodada 2


def _reprovada_automatica(c, details: dict[str, Any]) -> Solicitacao:
    """NAO_SUPER reprovada por automação (cópia do Google ou carga da planilha), sem decisão de pessoa."""
    sol = _existente(c, c["com_compra"], c["nao_super"], "reprovado")
    AuditLog.objects.create(
        usuario=None,
        action=AuditLog.Action.REJECT,
        model_name="Solicitacao",
        details={"solicitacao_id": sol.id, **details},
    )
    return sol


class TestRevisaoRodada2:
    def test_m1_editar_para_par_com_compra_tira_a_marca(self, c, pendente_sem_compra):
        r = _client(c["coord"]).patch(
            f"/api/solicitacoes/{pendente_sem_compra}/", {"municipio": c["com_compra"].id}, format="json"
        )
        assert r.status_code == 200, r.data
        assert r.data["sem_compra"] is False
        (log,) = _logs(pendente_sem_compra, AuditLog.Action.UPDATE)
        assert log.details["sem_compra"] is False
        linha = _client(_controle()).get(f"/api/solicitacoes/{pendente_sem_compra}/").json()
        assert linha["sem_compra"] is False

    def test_m1_criado_com_compra_grava_a_marca_falsa(self, c):
        r = _post(c, c["coord"], c["com_compra"], c["nao_super"])
        assert r.status_code == 201, r.data
        (log,) = _logs(r.data["id"], AuditLog.Action.CREATE)
        assert log.details["sem_compra"] is False

    @pytest.mark.parametrize(
        "details",
        [
            {"origem": "gcal_copia", "motivo": "cancelado_no_google"},
            {"origem": "import_export_contract", "motivo": "cancelado_na_planilha"},
        ],
        ids=["copia_google", "planilha"],
    )
    def test_b2_cancelamento_automatico_segue_excluivel(self, c, details):
        sol = _reprovada_automatica(c, details)
        linha = _client(c["coord"]).get(f"/api/solicitacoes/{sol.id}/").json()
        assert linha["pode_excluir"] is True
        assert _client(c["coord"]).delete(f"/api/solicitacoes/{sol.id}/").status_code == 204

    def test_b3_lista_diz_por_que_nao_exclui(self, c, pendente_sem_compra):
        assert _client(_controle()).patch(f"/api/solicitacoes/{pendente_sem_compra}/approve/").status_code == 200
        linha = _client(c["coord"]).get(f"/api/solicitacoes/{pendente_sem_compra}/").json()
        assert linha["pode_excluir"] is False
        assert "já foi aprovada" in linha["motivo_de_nao_excluir"]
        sincronizando = _existente(c, c["com_compra"], c["nao_super"], "aprovado")
        Solicitacao.objects.filter(pk=sincronizando.pk).update(gcal_status="PENDING")
        linha = _client(c["coord"]).get(f"/api/solicitacoes/{sincronizando.id}/").json()
        assert "sincronização" in linha["motivo_de_nao_excluir"]
        livre = _existente(c, c["com_compra"], c["nao_super"], "pendente")
        assert _client(c["coord"]).get(f"/api/solicitacoes/{livre.id}/").json()["motivo_de_nao_excluir"] is None

    def test_b4_previa_recusa_projeto_em_espera_como_a_criacao(self, c):
        em_espera = ProjetoFactory(nome="Ficticio Em Espera Seis", gerencia=c["g"])
        payload = {
            "municipio": {"id": c["sem_compra"].id},
            "projeto": {"id": em_espera.id},
            "tipo_evento": {"id": c["tipo"].id},
            "date": "2031-04-07",
            "start": "09:00",
            "end": "11:00",
            "participants": {},
        }
        corpo = _client(c["coord"]).post("/api/solicitacoes/validate/", payload, format="json").json()
        assert corpo["ok"] is False
        assert "Este projeto não tem compra em município nenhum: fica em espera até a compra entrar." in corpo["errors"]

    def test_b5_historico_mostra_o_nao_super_decidido_por_pessoa(self, c, pendente_sem_compra):
        assert _client(_controle()).patch(f"/api/solicitacoes/{pendente_sem_compra}/approve/").status_code == 200
        auto = _post(c, c["coord"], c["com_compra"], c["nao_super"]).data["id"]  # auto-aprovado
        super_aprovado = _existente(c, c["com_compra"], c["super"], "aprovado")
        automatica = _reprovada_automatica(c, {"origem": "gcal_copia", "motivo": "cancelado_no_google"})
        humana = _existente(c, c["com_compra"], c["nao_super"], "pendente")
        assert _client(_controle()).patch(f"/api/solicitacoes/{humana.id}/reject/", {"reason": "x"}).status_code == 200
        cl = _client(_controle())

        def ids(**params) -> set[int]:
            return {s["id"] for s in cl.get("/api/solicitacoes/", params).json()["results"]}

        aprovadas = ids(com_decisao="true", status="aprovado")
        assert {pendente_sem_compra, super_aprovado.id} <= aprovadas
        assert auto not in aprovadas
        reprovadas = ids(com_decisao="true", status="reprovado")
        assert humana.id in reprovadas
        assert automatica.id not in reprovadas
        # sem o parâmetro, nada muda
        assert pendente_sem_compra not in ids(flow="SUPER", status="aprovado")
        assert auto in ids(status="aprovado")

    @pytest.mark.parametrize("campos", [{"ativo": False}, {"uf": ""}], ids=["inativo", "hub"])
    def test_b6_reconferir_municipio_fora_da_lista_normal(self, c, campos):
        Municipio.objects.filter(pk=c["sem_compra"].pk).update(**campos)
        params = {"projeto_id": c["nao_super"].id, "marcar_sem_compra": "true", "municipio_id": c["sem_compra"].id}
        itens = _client(c["coord"]).get("/api/lookup/municipios/", params).json()
        assert [(i["id"], i["sem_compra"]) for i in itens] == [(c["sem_compra"].id, True)]


# ============================================================================ revisão, rodada 3


class TestRevisaoRodada3:
    @pytest.mark.parametrize("quem", ["superuser", "dat"])
    def test_1_isento_que_muda_o_par_nao_apaga_a_marca(self, c, pendente_sem_compra, quem):
        isento = UsuarioFactory(superuser=True) if quem == "superuser" else _dat()
        outro_sem_compra = MunicipioFactory(nome="Municipio Sem Compra Dois", uf="CE")
        r = _client(isento).patch(
            f"/api/solicitacoes/{pendente_sem_compra}/", {"municipio": outro_sem_compra.id}, format="json"
        )
        assert r.status_code == 200, r.data
        (log,) = _logs(pendente_sem_compra, AuditLog.Action.UPDATE)
        assert "sem_compra" not in log.details
        linha = _client(_controle()).get(f"/api/solicitacoes/{pendente_sem_compra}/").json()
        assert linha["sem_compra"] is True

    def test_2_aprovada_no_google_nao_volta_para_aprovacao_por_compra(self, c):
        sol = _existente(c, c["com_compra"], c["nao_super"], "aprovado")
        Solicitacao.objects.filter(pk=sol.pk).update(gcal_status="ERROR", external_event_id="evt-sem-compra-1")
        r = _client(c["coord"]).patch(f"/api/solicitacoes/{sol.id}/", {"municipio": c["sem_compra"].id}, format="json")
        assert r.status_code == 400, r.data
        assert "Google" in str(r.data)
        sol.refresh_from_db()
        assert (sol.status, sol.municipio_id) == ("aprovado", c["com_compra"].id)
        # par com compra no Google em ERROR segue editável como antes
        outro = MunicipioFactory(nome="Municipio Com Compra Dois", uf="CE")
        liberar_par(outro, c["nao_super"])
        r = _client(c["coord"]).patch(f"/api/solicitacoes/{sol.id}/", {"municipio": outro.id}, format="json")
        assert r.status_code == 200, r.data

    def test_3_lookup_avisa_projeto_em_espera(self, c):
        em_espera = ProjetoFactory(nome="Ficticio Em Espera Sete", gerencia=c["g"])
        params = {"projeto_id": em_espera.id, "marcar_sem_compra": "true", "municipio_id": c["com_compra"].id}
        (item,) = _client(c["coord"]).get("/api/lookup/municipios/", params).json()
        assert item["projeto_em_espera"] is True
        params["projeto_id"] = c["nao_super"].id
        (item,) = _client(c["coord"]).get("/api/lookup/municipios/", params).json()
        assert item["projeto_em_espera"] is False


# ============================================================================ a causa some (decisão de 17/12/2026)

_AUTO = "auto_aprovada_por_compra_corrigida"


def _patch(user, sol_id: int, corpo: dict[str, Any]):
    return _client(user).patch(f"/api/solicitacoes/{sol_id}/", corpo, format="json")


def _updates(sol_id: int) -> list[AuditLog]:
    return sorted(_logs(sol_id, AuditLog.Action.UPDATE), key=lambda log: log.pk)


def _com_a_flag(sol_id: int) -> list[AuditLog]:
    return [log for log in _updates(sol_id) if log.details.get(_AUTO)]


class TestAprovaSozinhaQuandoACompraChega:
    """O pendente que só espera por falta de compra aprova sozinho na edição que tira a causa (o sistema decide)."""

    def test_caso_real_varias_edicoes_e_a_ultima_leva_o_par_para_uma_compra(self, c, pendente_sem_compra):
        outro_sem_compra = MunicipioFactory(nome="Municipio Sem Compra Tres", uf="CE")
        for corpo in ({"observacoes": "ajuste 1"}, {"municipio": outro_sem_compra.id}, {"observacoes": "ajuste 2"}):
            r = _patch(c["coord"], pendente_sem_compra, corpo)
            assert r.status_code == 200, r.data
            assert r.data["status"] == "pendente"
        assert _com_a_flag(pendente_sem_compra) == []

        r = _patch(c["coord"], pendente_sem_compra, {"municipio": c["com_compra"].id})

        assert r.status_code == 200, r.data
        assert r.data["status"] == "aprovado"
        assert r.data["sem_compra"] is False
        sol = Solicitacao.objects.get(pk=pendente_sem_compra)
        assert sol.status == "aprovado"
        (log,) = _com_a_flag(pendente_sem_compra)
        assert log.details["changed_fields"]["status"] == {"old": "pendente", "new": "aprovado"}
        assert log.details[_AUTO] is True
        assert log.details["sem_compra"] is False
        assert log.usuario_id == c["coord"].id  # quem editou, como em toda edição
        assert _updates(pendente_sem_compra)[-1].pk == log.pk

    def test_o_resultado_e_o_do_evento_que_nasce_aprovado(self, c, pendente_sem_compra):
        nasceu_aprovado = _post(c, c["coord"], c["com_compra"], c["nao_super"]).data["id"]
        assert _patch(c["coord"], pendente_sem_compra, {"municipio": c["com_compra"].id}).status_code == 200

        campos = ("status", "gcal_status", "external_event_id", "cancelado_na_agenda", "publicado_fora_do_sistema")
        depois = Solicitacao.objects.filter(pk__in=[pendente_sem_compra, nasceu_aprovado]).values(*campos, "id")
        por_id = {linha.pop("id"): linha for linha in depois}
        assert por_id[pendente_sem_compra] == por_id[nasceu_aprovado]
        assert por_id[pendente_sem_compra]["status"] == "aprovado"
        # o Google segue o caminho de sempre: quem publica é a pessoa, não a edição
        assert por_id[pendente_sem_compra]["gcal_status"] == "NONE"

    def test_quem_edita_nao_vira_quem_aprovou(self, c, pendente_sem_compra):
        assert _patch(c["coord"], pendente_sem_compra, {"municipio": c["com_compra"].id}).status_code == 200

        assert _logs(pendente_sem_compra, AuditLog.Action.APPROVE) == []
        assert _logs(pendente_sem_compra, AuditLog.Action.REJECT) == []
        (log,) = _com_a_flag(pendente_sem_compra)
        # o registro é de edição: não tem o formato de decisão (`prev_status`, `new_status`, autoridade)
        assert not {"prev_status", "new_status", "autoridade", "justificativa"} & set(log.details)
        # para a lista é um evento sem decisão de pessoa, igual ao que nasce aprovado
        assert _client(c["coord"]).get(f"/api/solicitacoes/{pendente_sem_compra}/").json()["pode_excluir"] is True
        decididas = _client(_controle()).get("/api/solicitacoes/", {"com_decisao": "true", "status": "aprovado"}).json()
        assert pendente_sem_compra not in {s["id"] for s in decididas["results"]}

    @pytest.mark.parametrize(
        "corpo",
        [{"municipio": "outro_sem_compra"}, {"observacoes": "so a observacao"}],
        ids=["outro_municipio_sem_compra", "mesmo_par"],
    )
    def test_par_ainda_sem_compra_segue_pendente(self, c, pendente_sem_compra, corpo):
        if corpo.get("municipio") == "outro_sem_compra":
            corpo = {"municipio": MunicipioFactory(nome="Municipio Sem Compra Quatro", uf="CE").id}
        assert _patch(c["coord"], pendente_sem_compra, corpo).status_code == 200
        assert Solicitacao.objects.get(pk=pendente_sem_compra).status == "pendente"
        assert _com_a_flag(pendente_sem_compra) == []

    def test_compra_cadastrada_depois_aprova_na_proxima_edicao(self, c, pendente_sem_compra):
        liberar_par(c["sem_compra"], c["nao_super"])  # o DAT cadastrou a compra; nada mexeu no evento ainda
        assert Solicitacao.objects.get(pk=pendente_sem_compra).status == "pendente"

        r = _patch(c["coord"], pendente_sem_compra, {"observacoes": "so a observacao"})

        assert r.status_code == 200, r.data
        assert r.data["status"] == "aprovado"
        (log,) = _com_a_flag(pendente_sem_compra)
        assert log.details["sem_compra"] is False  # a marca da lista não fica verdadeira num evento aprovado
        assert r.data["sem_compra"] is False

    def test_super_segue_pendente(self, c):
        r = _post(c, c["coord"], c["sem_compra"], c["super"])
        assert r.status_code == 201 and r.data["status"] == "pendente", r.data
        r = _patch(c["coord"], r.data["id"], {"municipio": c["com_compra"].id})
        assert r.status_code == 200, r.data
        assert r.data["status"] == "pendente"
        assert _com_a_flag(r.data["id"]) == []

    def test_super_que_vai_para_projeto_nao_super_segue_pendente(self, c):
        """A causa do pendente também era o fluxo SUPER: só a falta de compra sumir não basta."""
        r = _post(c, c["coord"], c["sem_compra"], c["super"])
        assert r.status_code == 201 and r.data["status"] == "pendente", r.data
        r = _patch(c["coord"], r.data["id"], {"municipio": c["com_compra"].id, "projeto": c["nao_super"].id})
        assert r.status_code == 200, r.data
        assert r.data["status"] == "pendente"
        assert _com_a_flag(r.data["id"]) == []

    def test_nao_super_que_vai_para_projeto_super_segue_pendente(self, c, pendente_sem_compra):
        """PA-01: o projeto de depois da edição é SUPER, e SUPER nunca aprova sozinho, com ou sem compra."""
        r = _patch(c["coord"], pendente_sem_compra, {"municipio": c["com_compra"].id, "projeto": c["super"].id})
        assert r.status_code == 200, r.data
        assert r.data["status"] == "pendente"
        assert _com_a_flag(pendente_sem_compra) == []

    def test_decidido_por_pessoa_segue_como_esta(self, c, pendente_sem_compra):
        assert _client(_controle()).patch(f"/api/solicitacoes/{pendente_sem_compra}/approve/").status_code == 200
        # a edição volta o evento para aprovação por falta de compra (regra de sempre) ...
        outro_sem_compra = MunicipioFactory(nome="Municipio Sem Compra Cinco", uf="CE")
        r = _patch(c["coord"], pendente_sem_compra, {"municipio": outro_sem_compra.id})
        assert r.status_code == 200 and r.data["status"] == "pendente", r.data
        # ... e a compra voltar não apaga a decisão de pessoa que já houve: o sistema não decide por cima dela
        r = _patch(c["coord"], pendente_sem_compra, {"municipio": c["com_compra"].id})
        assert r.status_code == 200, r.data
        assert r.data["status"] == "pendente"
        assert _com_a_flag(pendente_sem_compra) == []

    def test_reprovada_reenviada_segue_pendente(self, c, pendente_sem_compra):
        r = _client(_controle()).patch(
            f"/api/solicitacoes/{pendente_sem_compra}/reject/", {"reason": "sem compra"}, format="json"
        )
        assert r.status_code == 200, r.content
        # a main não tem caminho de reenvio: o ORM faz o papel dele (volta a pendente com a reprovação no registro)
        Solicitacao.objects.filter(pk=pendente_sem_compra).update(status="pendente")
        r = _patch(c["coord"], pendente_sem_compra, {"municipio": c["com_compra"].id})
        assert r.status_code == 200, r.data
        assert r.data["status"] == "pendente"
        assert _com_a_flag(pendente_sem_compra) == []

    def test_evento_antigo_sem_marca_segue_pendente(self, c):
        """Sem a marca `sem_compra` no registro não há como saber a causa: fica como está."""
        sol = _existente(c, c["sem_compra"], c["nao_super"], "pendente")
        r = _patch(c["coord"], sol.id, {"municipio": c["com_compra"].id})
        assert r.status_code == 200, r.data
        assert r.data["status"] == "pendente"
        assert _com_a_flag(sol.id) == []

    def test_nasceu_aprovado_foi_para_par_sem_compra_e_voltou_aprova_de_novo(self, c):
        """Ninguém decidiu: a aprovação foi do sistema nas duas pontas."""
        r = _post(c, c["coord"], c["com_compra"], c["nao_super"])
        assert r.status_code == 201 and r.data["status"] == "aprovado", r.data
        sol_id = r.data["id"]
        r = _patch(c["coord"], sol_id, {"municipio": c["sem_compra"].id})
        assert r.status_code == 200 and r.data["status"] == "pendente", r.data
        r = _patch(c["coord"], sol_id, {"municipio": c["com_compra"].id})
        assert r.status_code == 200, r.data
        assert r.data["status"] == "aprovado"
        assert len(_com_a_flag(sol_id)) == 1

    def test_duas_edicoes_seguidas_aprovam_uma_vez_so(self, c, pendente_sem_compra):
        assert _patch(c["coord"], pendente_sem_compra, {"municipio": c["com_compra"].id}).status_code == 200
        r = _patch(c["coord"], pendente_sem_compra, {"observacoes": "depois de aprovada"})
        assert r.status_code == 200, r.data
        assert r.data["status"] == "aprovado"
        assert len(_com_a_flag(pendente_sem_compra)) == 1
        assert _logs(pendente_sem_compra, AuditLog.Action.APPROVE) == []

    def test_editor_isento_com_o_par_ainda_sem_compra_nao_aprova(self, c, pendente_sem_compra):
        """A isenção é de quem cria; a falta de compra segue de pé e a segregação (PA-02) também."""
        r = _patch(UsuarioFactory(superuser=True), pendente_sem_compra, {"observacoes": "ajuste do DAT"})
        assert r.status_code == 200, r.data
        assert r.data["status"] == "pendente"
        assert _com_a_flag(pendente_sem_compra) == []

    def test_editor_dat_com_compra_ja_cadastrada_aprova_pelo_sistema(self, c, pendente_sem_compra):
        liberar_par(c["sem_compra"], c["nao_super"])
        dat = _dat()
        r = _patch(dat, pendente_sem_compra, {"observacoes": "ajuste do DAT"})
        assert r.status_code == 200, r.data
        assert r.data["status"] == "aprovado"
        (log,) = _com_a_flag(pendente_sem_compra)
        assert log.usuario_id == dat.id
        assert _logs(pendente_sem_compra, AuditLog.Action.APPROVE) == []

    def test_autoaprovacao_da_pessoa_segue_barrada(self, c):
        """PA-02: quem criou não decide o próprio, mesmo com o poder de aprovar."""
        criadora = _controle()
        com_papel(criadora, "COORDENADOR", c["g"])
        r = _post(c, criadora, c["sem_compra"], c["nao_super"])
        assert r.status_code == 201 and r.data["status"] == "pendente", r.data
        r = _client(criadora).patch(f"/api/solicitacoes/{r.data['id']}/approve/", format="json")
        assert r.status_code == 403, r.content
        assert r.json()["code"] == "self_approval_forbidden"

    def test_o_formador_passa_a_ocupar_a_agenda_na_hora(self, c, pendente_sem_compra):
        """A leitura consultiva (com cache) do formador enxerga o evento aprovado, como na criação aprovada."""
        from apps.core.services.availability_service import check_conflicts

        sol = Solicitacao.objects.get(pk=pendente_sem_compra)
        consulta = {
            "usuario": c["formador"],
            "inicio": sol.inicio,
            "fim": sol.fim,
            "municipio": c["com_compra"],
        }
        assert check_conflicts(**consulta).ok is True  # pendente não ocupa; o resultado fica no cache

        assert _patch(c["coord"], pendente_sem_compra, {"municipio": c["com_compra"].id}).status_code == 200

        assert check_conflicts(**consulta).ok is False


class TestSoAprovaSozinhoQuemNuncaFoiSuper:
    """Revisão independente do PR: a marca `sem_compra` não diz em que fluxo o evento estava quando foi gravada.

    O pendente que ficou pendente por ser SUPER (ou que passou por projeto SUPER) não aprova por esta regra,
    ainda que a última marca seja `sem_compra: true` e a compra tenha chegado (PA-01: SUPER nunca aprova sozinho).
    """

    def test_super_que_vira_nao_super_sem_mexer_no_par_nao_aprova_na_edicao_seguinte(self, c):
        """O caso do revisor: a marca true do CREATE sobrevive à troca de projeto, e a compra chega depois."""
        r = _post(c, c["coord"], c["sem_compra"], c["super"])
        assert r.status_code == 201 and r.data["status"] == "pendente", r.data
        sol_id = r.data["id"]
        r = _patch(c["coord"], sol_id, {"projeto": c["nao_super"].id})  # o município segue sem compra
        assert r.status_code == 200 and r.data["status"] == "pendente", r.data
        liberar_par(c["sem_compra"], c["nao_super"])

        r = _patch(c["coord"], sol_id, {"observacoes": "depois da compra"})

        assert r.status_code == 200, r.data
        assert r.data["status"] == "pendente"
        assert _com_a_flag(sol_id) == []

    def test_super_sem_registro_de_criacao_que_vira_nao_super_nao_aprova_na_edicao_seguinte(self, c):
        """O SUPER criado com compra não grava CREATE; a edição que o leva a NAO_SUPER sem compra grava a marca true."""
        r = _post(c, c["coord"], c["com_compra"], c["super"])
        assert r.status_code == 201 and r.data["status"] == "pendente", r.data
        sol_id = r.data["id"]
        assert _logs(sol_id, AuditLog.Action.CREATE) == []
        r = _patch(c["coord"], sol_id, {"projeto": c["nao_super"].id, "municipio": c["sem_compra"].id})
        assert r.status_code == 200 and r.data["status"] == "pendente", r.data

        r = _patch(c["coord"], sol_id, {"municipio": c["com_compra"].id})

        assert r.status_code == 200, r.data
        assert r.data["status"] == "pendente"
        assert _com_a_flag(sol_id) == []

    def test_nao_super_que_passou_por_super_e_voltou_nao_aprova(self, c, pendente_sem_compra):
        """NAO_SUPER → SUPER → NAO_SUPER: a passagem pelo SUPER fica no registro, mesmo sem ninguém decidir."""
        for projeto in (c["super"], c["nao_super"]):
            r = _patch(c["coord"], pendente_sem_compra, {"projeto": projeto.id})  # o município segue sem compra
            assert r.status_code == 200 and r.data["status"] == "pendente", r.data
        liberar_par(c["sem_compra"], c["nao_super"])

        r = _patch(c["coord"], pendente_sem_compra, {"observacoes": "depois da compra"})

        assert r.status_code == 200, r.data
        assert r.data["status"] == "pendente"
        assert _com_a_flag(pendente_sem_compra) == []

    def test_projeto_trocado_por_fora_para_super_e_de_volta_pela_api_nao_aprova(self, c, pendente_sem_compra):
        """Admin ou data-fix pôs o evento num SUPER; a edição da API o leva de volta: o fluxo de ANTES fica no registro."""
        Solicitacao.objects.filter(pk=pendente_sem_compra).update(projeto=c["super"])
        r = _patch(c["coord"], pendente_sem_compra, {"projeto": c["nao_super"].id})
        assert r.status_code == 200 and r.data["status"] == "pendente", r.data
        liberar_par(c["sem_compra"], c["nao_super"])

        r = _patch(c["coord"], pendente_sem_compra, {"observacoes": "depois da compra"})

        assert r.status_code == 200, r.data
        assert r.data["status"] == "pendente"
        assert _com_a_flag(pendente_sem_compra) == []

    def test_marca_sem_o_fluxo_do_criador_nao_aprova(self, c):
        """Evento antigo ou importado: o CREATE tem `sem_compra: true` mas não diz o fluxo; sem prova, não aprova."""
        sol = _existente(c, c["sem_compra"], c["nao_super"], "pendente")
        AuditLog.objects.create(
            usuario=c["coord"],
            action=AuditLog.Action.CREATE,
            model_name="Solicitacao",
            details={"solicitacao_id": sol.id, "projeto_id": c["nao_super"].id, "sem_compra": True},
        )

        r = _patch(c["coord"], sol.id, {"municipio": c["com_compra"].id})

        assert r.status_code == 200, r.data
        assert r.data["status"] == "pendente"
        assert _com_a_flag(sol.id) == []

    def test_o_registro_leva_o_fluxo_do_projeto_na_criacao_e_nas_edicoes(self, c, pendente_sem_compra):
        (criacao,) = _logs(pendente_sem_compra, AuditLog.Action.CREATE)
        assert criacao.details["fluxo_do_projeto"] == "NAO_SUPER"
        assert _patch(c["coord"], pendente_sem_compra, {"projeto": c["super"].id}).status_code == 200
        (edicao,) = _updates(pendente_sem_compra)
        assert edicao.details["fluxo_do_projeto_antes"] == "NAO_SUPER"
        assert edicao.details["fluxo_do_projeto"] == "SUPER"
