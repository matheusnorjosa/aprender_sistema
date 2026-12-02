"""
VIR-17, entrega B — evento de três projetos: a escrita pela API, a reaprovação, a PA-02 e a compra.

Decisões do dono (23/11/2026) e escopo do B (01/12/2026):
- o evento tem até 3 projetos iguais (sem principal), da mesma gerência e do mesmo fluxo. A API recusa com 400
  em `projeto_3` o 3º repetido, de outra gerência, de outro fluxo, sem gerência e "em espera"; o 3º sem o 2º dá
  400 em `projeto_2`. A API é explícita: tirar o 2º com o 3º gravado dá 400 (o cliente manda os dois);
- trocar a ordem das vagas não muda nada (o conjunto é o mesmo): sem `changed_fields`, sem reaprovação;
- pôr, trocar ou tirar o 3º de um SUPER aprovado o faz voltar para aprovação (PA-04);
- quem editou só o 3º não decide o evento depois (PA-02);
- regra da compra: o evento só segue sem a marca "sem compra" com os TRÊS projetos cobertos;
- o poder segue lendo `projeto`; gerência e alcance da aprovadora também são conferidos no 3º que entra no evento
  (defesa em profundidade).
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false, reportUnusedFunction=false

from __future__ import annotations

import itertools
from collections.abc import Callable
from datetime import datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from django.core.cache import cache
from django.db import connection
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

import pytest

from apps.core.models import AuditLog, EquipeGerencia, Gerencia, Municipio, Projeto, Solicitacao, Usuario
from apps.core.services.compra_elegibilidade import MSG_PROJETO_EM_ESPERA, solicitacoes_com_par_liberado
from apps.core.services.solicitacao_projetos import (
    MSG_FLUXO_DIFERENTE,
    MSG_GERENCIA_DIFERENTE,
    MSG_MESMO_PROJETO,
    MSG_SEM_GERENCIA,
    MSG_TERCEIRO_SEM_SEGUNDO,
)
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

_TZ = ZoneInfo("America/Fortaleza")
_SEMANA = itertools.count(1)
EDITED = "edited_by_approver_forbidden"


@pytest.fixture(autouse=True)
def _cache_limpo(db):
    cache.clear()
    yield
    cache.clear()


def _horario() -> tuple[datetime, datetime]:
    """Uma segunda-feira por evento (07/04/2031 é segunda): nada conflita na agenda."""
    inicio = datetime(2031, 4, 7, 9, tzinfo=_TZ) + timedelta(weeks=next(_SEMANA))
    return inicio, inicio.replace(hour=11)


@pytest.fixture
def g() -> Gerencia:
    return GerenciaFactory(pergunta_avaliar_formador=False)


@pytest.fixture
def m() -> Municipio:
    return MunicipioFactory(nome="Vila Escrita Trio", uf="CE")


@pytest.fixture
def tipo():
    return TipoEventoFactory(nome="Formação Trio Escrita")


@pytest.fixture
def coord(g) -> Usuario:
    """Quem cria e edita: COORDENADOR na gerência (não é isento da regra da compra)."""
    user = UsuarioFactory(first_name="Coord", last_name="Trio")
    com_papel(user, "COORDENADOR", g)
    return user


@pytest.fixture
def root() -> Usuario:
    return UsuarioFactory(superuser=True)


def _projeto(g: Gerencia | None, fluxo: str, *liberados: Municipio) -> Projeto:
    projeto = ProjetoFactory(gerencia=g, fluxo=fluxo)
    for municipio in liberados:
        liberar_par(municipio, projeto)
    return projeto


@pytest.fixture
def super_(g, m) -> tuple[Projeto, Projeto, Projeto, Projeto]:
    """Quatro projetos SUPER da mesma gerência, com compra em `m`."""
    return (_projeto(g, "SUPER", m), _projeto(g, "SUPER", m), _projeto(g, "SUPER", m), _projeto(g, "SUPER", m))


@pytest.fixture
def nao_super(g, m) -> tuple[Projeto, Projeto, Projeto]:
    """Três projetos NAO_SUPER da mesma gerência, com compra em `m`."""
    return (_projeto(g, "NAO_SUPER", m), _projeto(g, "NAO_SUPER", m), _projeto(g, "NAO_SUPER", m))


@pytest.fixture
def sem_compra_aqui(g) -> Projeto:
    """NAO_SUPER da gerência `g` com compra só em outra cidade: não está "em espera", mas não cobre `m`."""
    return _projeto(g, "NAO_SUPER", MunicipioFactory(nome="Outra Cidade Trio", uf="CE"))


def _client(user) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def _payload(m, tipo, projeto, projeto_2: Any = "ausente", projeto_3: Any = "ausente", **extra) -> dict[str, Any]:
    inicio, fim = _horario()
    payload: dict[str, Any] = {
        "municipio": m.id,
        "projeto": projeto.id if projeto is not None else None,
        "tipo_evento": tipo.id,
        "inicio": inicio.isoformat(),
        "fim": fim.isoformat(),
        "coordenador_acompanha": False,
    }
    for campo, valor in (("projeto_2", projeto_2), ("projeto_3", projeto_3)):
        if valor != "ausente":
            payload[campo] = valor.id if valor is not None else None
    payload.update(extra)
    return payload


def _evento(coord, m, tipo, projeto, projeto_2=None, projeto_3=None, status="aprovado") -> Solicitacao:
    inicio, fim = _horario()
    return SolicitacaoFactory(
        usuario=coord,
        coordenador=coord,
        municipio=m,
        projeto=projeto,
        projeto_2=projeto_2,
        projeto_3=projeto_3,
        tipo_evento=tipo,
        inicio=inicio,
        fim=fim,
        status=status,
        gcal_status="NONE",
    )


def _patch(user, sol, dados):
    return _client(user).patch(f"/api/solicitacoes/{sol.id}/", dados, format="json")


def _vagas(sol) -> tuple[int | None, int | None, int | None]:
    sol.refresh_from_db()
    return (sol.projeto_id, sol.projeto_2_id, sol.projeto_3_id)


def _ultimo_update(sol) -> AuditLog:
    return AuditLog.objects.filter(action="UPDATE", model_name="Solicitacao", details__solicitacao_id=sol.id).latest(
        "created_at", "pk"
    )


def _erros(resp) -> dict[str, Any]:
    return resp.json()["errors"]


# =============================================================================
# Criação: o trio válido entra, o inválido dá 400 em `projeto_3`
# =============================================================================


class TestCriacao:
    def test_cria_evento_com_tres_projetos(self, coord, m, tipo, super_):
        a, b, c, _ = super_
        resp = _client(coord).post("/api/solicitacoes/", _payload(m, tipo, a, b, c), format="json")

        assert resp.status_code == 201, resp.content
        sol = Solicitacao.objects.get(pk=resp.data["id"])
        assert _vagas(sol) == (a.id, b.id, c.id)
        assert sol.status == "pendente"  # PA-01: SUPER nunca nasce aprovado
        assert resp.data["projeto_3"] == c.id
        assert resp.data["projetos"] == [{"id": p.id, "nome": p.nome} for p in (a, b, c)]

    def test_terceiro_sem_segundo_da_400(self, coord, m, tipo, super_):
        a, _, c, _ = super_
        antes = Solicitacao.objects.count()

        resp = _client(coord).post("/api/solicitacoes/", _payload(m, tipo, a, None, c), format="json")

        assert resp.status_code == 400, resp.content
        assert MSG_TERCEIRO_SEM_SEGUNDO in str(_erros(resp)["projeto_2"])
        assert Solicitacao.objects.count() == antes

    @pytest.mark.parametrize(
        ("caso", "esperado"),
        [
            ("repetido", MSG_MESMO_PROJETO),
            ("outra_gerencia", MSG_GERENCIA_DIFERENTE),
            ("outro_fluxo", MSG_FLUXO_DIFERENTE),
            ("sem_gerencia", MSG_SEM_GERENCIA),
            ("em_espera", MSG_PROJETO_EM_ESPERA),
        ],
    )
    def test_terceiro_invalido_da_400_em_projeto_3(
        self, coord, g, m, tipo, super_: tuple[Projeto, Projeto, Projeto, Projeto], caso, esperado
    ):
        a, b, _, _ = super_
        fabricas: dict[str, Callable[[], Projeto]] = {
            "repetido": lambda: a,
            "outra_gerencia": lambda: _projeto(GerenciaFactory(), "SUPER", m),
            "outro_fluxo": lambda: _projeto(g, "NAO_SUPER", m),
            "sem_gerencia": lambda: _projeto(None, "SUPER", m),
            "em_espera": lambda: _projeto(g, "SUPER"),
        }
        terceiro = fabricas[caso]()
        antes = Solicitacao.objects.count()

        resp = _client(coord).post("/api/solicitacoes/", _payload(m, tipo, a, b, terceiro), format="json")

        assert resp.status_code == 400, resp.content
        assert esperado in str(_erros(resp)["projeto_3"])
        assert Solicitacao.objects.count() == antes

    @pytest.mark.parametrize(
        ("caso", "esperado"), [("repetido", MSG_MESMO_PROJETO), ("outra_gerencia", MSG_GERENCIA_DIFERENTE)]
    )
    def test_segundo_invalido_com_terceiro_valido_da_400_em_projeto_2(self, coord, m, tipo, super_, caso, esperado):
        """O erro vai na vaga que quebra a regra: o 3º válido não leva a culpa do 2º."""
        a, _, c, _ = super_
        segundo = a if caso == "repetido" else _projeto(GerenciaFactory(), "SUPER", m)

        resp = _client(coord).post("/api/solicitacoes/", _payload(m, tipo, a, segundo, c), format="json")

        assert resp.status_code == 400, resp.content
        assert set(_erros(resp)) == {"projeto_2"}
        assert esperado in str(_erros(resp)["projeto_2"])

    def test_isento_da_compra_tambem_passa_pela_regra_do_grupo(self, root, m, tipo, super_):
        a, b, _, _ = super_
        de_fora = _projeto(GerenciaFactory(), "SUPER", m)

        resp = _client(root).post(
            "/api/solicitacoes/", _payload(m, tipo, a, b, de_fora, coordenador=root.id), format="json"
        )

        assert resp.status_code == 400, resp.content
        assert MSG_GERENCIA_DIFERENTE in str(_erros(resp)["projeto_3"])

    def test_auditlog_da_criacao_leva_o_terceiro(self, coord, m, tipo, nao_super):
        a, b, c = nao_super
        resp = _client(coord).post("/api/solicitacoes/", _payload(m, tipo, a, b, c), format="json")

        assert resp.status_code == 201, resp.content
        assert resp.data["status"] == "aprovado"
        log = AuditLog.objects.get(action="CREATE", model_name="Solicitacao", details__solicitacao_id=resp.data["id"])
        assert (log.details["projeto_2_id"], log.details["projeto_3_id"]) == (b.id, c.id)
        assert log.details["sem_compra"] is False


# =============================================================================
# Edição: o 3º entra, sai e troca; a ordem das vagas não importa
# =============================================================================


class TestEdicao:
    def test_patch_sem_a_chave_preserva_o_terceiro(self, coord, m, tipo, super_):
        a, b, c, _ = super_
        sol = _evento(coord, m, tipo, a, b, c)

        resp = _patch(coord, sol, {"projeto": a.id, "projeto_2": b.id, "observacoes": "recado"})

        assert resp.status_code == 200, resp.content
        assert _vagas(sol) == (a.id, b.id, c.id)
        assert sol.status == "aprovado"

    def test_por_no_terceiro_projeto_que_ja_esta_no_evento_da_400(self, coord, m, tipo, super_):
        """400 em `projeto_3`, não o 500 da constraint `solicitacao_projeto_3_valido`."""
        a, b, _, _ = super_
        sol = _evento(coord, m, tipo, a, b)

        resp = _patch(coord, sol, {"projeto_3": a.id})

        assert resp.status_code == 400, resp.content
        assert MSG_MESMO_PROJETO in str(_erros(resp)["projeto_3"])
        assert _vagas(sol) == (a.id, b.id, None)

    def test_tirar_o_segundo_e_o_terceiro_juntos_passa(self, coord, m, tipo, super_):
        a, b, c, _ = super_
        sol = _evento(coord, m, tipo, a, b, c, status="pendente")

        resp = _patch(coord, sol, {"projeto_2": None, "projeto_3": None})

        assert resp.status_code == 200, resp.content
        assert _vagas(sol) == (a.id, None, None)

    def test_tirar_o_segundo_mandando_o_terceiro_da_400(self, coord, m, tipo, super_):
        a, b, c, _ = super_
        sol = _evento(coord, m, tipo, a, b, c, status="pendente")

        resp = _patch(coord, sol, {"projeto_2": None, "projeto_3": c.id})

        assert resp.status_code == 400, resp.content
        assert MSG_TERCEIRO_SEM_SEGUNDO in str(_erros(resp)["projeto_2"])
        assert _vagas(sol) == (a.id, b.id, c.id)

    def test_tirar_o_terceiro_com_o_segundo_repetido_da_400_em_projeto_2(self, coord, m, tipo, super_):
        """A vaga que o cliente acabou de esvaziar não leva o erro do 2º."""
        a, b, c, _ = super_
        sol = _evento(coord, m, tipo, a, b, c, status="pendente")

        resp = _patch(coord, sol, {"projeto_2": a.id, "projeto_3": None})

        assert resp.status_code == 400, resp.content
        assert set(_erros(resp)) == {"projeto_2"}
        assert MSG_MESMO_PROJETO in str(_erros(resp)["projeto_2"])
        assert _vagas(sol) == (a.id, b.id, c.id)

    def test_segundo_de_outra_gerencia_com_terceiro_valido_da_400_em_projeto_2(self, coord, m, tipo, super_):
        a, b, c, _ = super_
        sol = _evento(coord, m, tipo, a, b, status="pendente")
        de_fora = _projeto(GerenciaFactory(), "SUPER", m)

        resp = _patch(coord, sol, {"projeto_2": de_fora.id, "projeto_3": c.id})

        assert resp.status_code == 400, resp.content
        assert set(_erros(resp)) == {"projeto_2"}
        assert MSG_GERENCIA_DIFERENTE in str(_erros(resp)["projeto_2"])
        assert _vagas(sol) == (a.id, b.id, None)

    def test_passar_o_terceiro_para_a_vaga_2(self, coord, m, tipo, super_):
        a, b, c, _ = super_
        sol = _evento(coord, m, tipo, a, b, c, status="pendente")

        resp = _patch(coord, sol, {"projeto_2": c.id, "projeto_3": None})

        assert resp.status_code == 200, resp.content
        assert _vagas(sol) == (a.id, c.id, None)

    @pytest.mark.parametrize("ordem", [o for o in itertools.permutations(range(3)) if o != (0, 1, 2)])
    def test_permutacao_do_trio_nao_muda_nada(self, coord, m, tipo, super_, ordem):
        trio = super_[:3]
        sol = _evento(coord, m, tipo, *trio)
        a, b, c = (trio[i] for i in ordem)

        resp = _patch(coord, sol, {"projeto": a.id, "projeto_2": b.id, "projeto_3": c.id})

        assert resp.status_code == 200, resp.content
        assert _vagas(sol) == tuple(p.id for p in trio)
        assert sol.status == "aprovado"
        assert not AuditLog.objects.filter(action="UPDATE", details__solicitacao_id=sol.id).exists()

    def test_put_completo_com_o_trio(self, coord, m, tipo, super_):
        a, b, c, _ = super_
        sol = _evento(coord, m, tipo, a, status="pendente")

        resp = _client(coord).put(
            f"/api/solicitacoes/{sol.id}/", _payload(m, tipo, a, b, c, coordenador=coord.id), format="json"
        )

        assert resp.status_code == 200, resp.content
        assert _vagas(sol) == (a.id, b.id, c.id)


# =============================================================================
# Reaprovação (PA-04): o 3º é parte do material `projetos`
# =============================================================================


class TestReaprovacao:
    @pytest.mark.parametrize("caso", ["ganha", "troca", "perde"])
    def test_super_aprovada_que_mexe_no_terceiro_volta_para_pendente(self, coord, m, tipo, super_, caso):
        a, b, c, d = super_
        sol = _evento(coord, m, tipo, a, b, None if caso == "ganha" else c)
        novo = {"ganha": c, "troca": d, "perde": None}[caso]

        resp = _patch(coord, sol, {"projeto_3": getattr(novo, "id", None)})

        assert resp.status_code == 200, resp.content
        assert _vagas(sol) == (a.id, b.id, getattr(novo, "id", None))
        assert sol.status == "pendente"
        log = _ultimo_update(sol)
        assert log.details["reaprovacao"]["campos"] == ["projetos"]
        antes = None if caso == "ganha" else c.id
        assert log.details["changed_fields"]["projeto_3_id"] == {"old": antes, "new": getattr(novo, "id", None)}

    def test_nao_super_aprovada_que_ganha_o_terceiro_com_compra_segue_aprovada(self, coord, m, tipo, nao_super):
        a, b, c = nao_super
        sol = _evento(coord, m, tipo, a, b)

        resp = _patch(coord, sol, {"projeto_3": c.id})

        assert resp.status_code == 200, resp.content
        assert _vagas(sol) == (a.id, b.id, c.id)
        assert sol.status == "aprovado"
        assert _ultimo_update(sol).details["sem_compra"] is False

    def test_edicao_com_o_terceiro_que_saiu_do_super_marca_o_registro(self, root, g, m, tipo, nao_super):
        """PA-04 (decisão 5): a troca de fluxo de qualquer vaga depois da aprovação deixa a marca na edição."""
        a, b, c = nao_super
        sol = _evento(root, m, tipo, a, b, c)
        AuditLog.objects.create(
            action=AuditLog.Action.UPDATE,
            model_name="Projeto",
            details={"projeto_id": c.id, "fluxo": {"old": "SUPER", "new": "NAO_SUPER"}},
        )
        inicio, fim = _horario()

        resp = _patch(root, sol, {"inicio": inicio.isoformat(), "fim": fim.isoformat()})

        assert resp.status_code == 200, resp.content
        assert _ultimo_update(sol).details.get("editada_com_fluxo_nao_super") is True


# =============================================================================
# PA-02: quem editou só o 3º não decide
# =============================================================================


@pytest.fixture
def g1() -> Gerencia:
    gerencia, _ = Gerencia.objects.get_or_create(
        nome="SUPERINTENDENCIA", defaults={"nome_setor": "Superintendência", "ativo": True}
    )
    return gerencia


def _dat() -> Usuario:
    """Pessoa do DAT como em produção: grupo DAT + vínculo EQUIPE na gerência DAT ativa (o pacote aprova)."""
    g19, _ = Gerencia.objects.get_or_create(nome="GERENCIA DAT", defaults={"nome_setor": "DAT", "ativo": True})
    com_perfil(g19, Gerencia.Perfil.ADMIN_OPERACIONAL)
    user = UsuarioFactory(groups=["DAT"], groups__vinculo=False)
    com_papel(user, "EQUIPE", g19)
    cache.clear()
    return user


def test_editou_so_o_terceiro_grava_changed_fields_e_nao_decide(g1, m, tipo):
    a, b, c = (_projeto(g1, "SUPER", m) for _ in range(3))
    sol = _evento(UsuarioFactory(), m, tipo, a, b, status="pendente")
    dat = _dat()

    resp = _patch(dat, sol, {"projeto_3": c.id})

    assert resp.status_code == 200, resp.content
    assert set(_ultimo_update(sol).details["changed_fields"]) == {"projeto_3_id"}
    resp = _client(dat).patch(f"/api/solicitacoes/{sol.id}/approve/", {}, format="json")
    assert resp.status_code == 403 and resp.data["code"] == EDITED
    # Outra aprovadora decide.
    assert _client(_dat()).patch(f"/api/solicitacoes/{sol.id}/approve/", {}, format="json").status_code == 200


# =============================================================================
# Defesa em profundidade: gerência e alcance da aprovadora também no 3º
# =============================================================================


def _aprovadora(g1: Gerencia) -> Usuario:
    """GERENTE vigente na Superintendência + só o grupo "Gerente": a aprovadora restrita de produção."""
    user = UsuarioFactory(groups=["Gerente"])
    EquipeGerencia.objects.create(usuario=user, gerencia=g1, papel="GERENTE")
    return user


class TestDefesaEmProfundidade:
    def test_aprovadora_restrita_cria_trio_no_alcance(self, g1, m, tipo):
        aprovadora = _aprovadora(g1)
        a, b, c = (_projeto(g1, "SUPER", m) for _ in range(3))
        payload = _payload(m, tipo, a, b, c, coordenador=UsuarioFactory(groups=["Coordenador"]).id)

        resp = _client(aprovadora).post("/api/solicitacoes/", payload, format="json")

        assert resp.status_code == 201, resp.content
        assert Solicitacao.objects.get(pk=resp.data["id"]).projeto_3_id == c.id

    def test_aprovadora_restrita_edita_com_terceiro_nulo(self, g1, m, tipo):
        aprovadora = _aprovadora(g1)
        sol = _evento(UsuarioFactory(), m, tipo, _projeto(g1, "SUPER", m), status="pendente")

        resp = _patch(aprovadora, sol, {"projeto_2": None, "projeto_3": None, "observacoes": "recado"})

        assert resp.status_code == 200, resp.content

    def _ex_coord_com_evento(self, m, tipo, n_vagas: int):
        g = GerenciaFactory(pergunta_avaliar_formador=False)
        projetos = [_projeto(g, "NAO_SUPER", m) for _ in range(3)]
        ex_coord = UsuarioFactory()
        com_papel(ex_coord, "COORDENADOR", GerenciaFactory())  # coordena em outra gerência
        return ex_coord, projetos, _evento(ex_coord, m, tipo, *projetos[:n_vagas], status="pendente")

    def test_quem_perdeu_o_papel_na_gerencia_nao_poe_o_terceiro(self, m, tipo):
        ex_coord, (a, b, c), sol = self._ex_coord_com_evento(m, tipo, 2)

        resp = _patch(ex_coord, sol, {"projeto_3": c.id})

        assert resp.status_code == 400, resp.content
        assert "projeto_3" in _erros(resp)
        assert _vagas(sol) == (a.id, b.id, None)

    def test_quem_perdeu_o_papel_move_o_terceiro_para_a_vaga_2(self, m, tipo):
        """Só o projeto que não estava no evento é conferido: mudar de vaga não é entrar."""
        ex_coord, (a, _, c), sol = self._ex_coord_com_evento(m, tipo, 3)

        resp = _patch(ex_coord, sol, {"projeto_2": c.id, "projeto_3": None})

        assert resp.status_code == 200, resp.content
        assert _vagas(sol) == (a.id, c.id, None)


# =============================================================================
# Compra: sem a marca só com os TRÊS cobertos
# =============================================================================


class TestCompra:
    def test_nao_super_com_o_terceiro_sem_compra_vai_para_aprovacao(self, coord, m, tipo, nao_super, sem_compra_aqui):
        a, b, _ = nao_super

        resp = _client(coord).post("/api/solicitacoes/", _payload(m, tipo, a, b, sem_compra_aqui), format="json")

        assert resp.status_code == 201, resp.content
        assert resp.data["status"] == "pendente"
        assert resp.data["sem_compra"] is True

    def test_aprovada_que_ganha_o_terceiro_sem_compra_volta_com_a_marca(
        self, coord, m, tipo, nao_super, sem_compra_aqui
    ):
        a, b, _ = nao_super
        sol = _evento(coord, m, tipo, a, b)

        resp = _patch(coord, sol, {"projeto_3": sem_compra_aqui.id})

        assert resp.status_code == 200, resp.content
        sol.refresh_from_db()
        assert sol.status == "pendente"
        log = _ultimo_update(sol)
        assert log.details["sem_compra"] is True
        assert log.details["reaprovacao"]["campos"] == ["projetos"]
        assert resp.data["sem_compra"] is True

    def test_trio_editado_so_nas_observacoes_nao_reconfere_a_compra(self, coord, m, tipo, nao_super, sem_compra_aqui):
        """VIR17A-M1: com o 3º fora da conta, toda edição de um trio era "troca de par" para quem não é isento."""
        a, b, _ = nao_super
        sol = _evento(coord, m, tipo, a, b, sem_compra_aqui)

        resp = _patch(coord, sol, {"projeto": a.id, "projeto_2": b.id, "observacoes": "recado"})

        assert resp.status_code == 200, resp.content
        sol.refresh_from_db()
        assert sol.status == "aprovado"
        assert "sem_compra" not in _ultimo_update(sol).details

    def test_mudar_o_municipio_reconfere_as_tres_vagas(self, coord, m, tipo, nao_super):
        a, b, c = nao_super
        m2 = MunicipioFactory(nome="Cidade Sem O Terceiro", uf="CE")
        liberar_par(m2, a)
        liberar_par(m2, b)
        sol = _evento(coord, m, tipo, a, b, c)

        resp = _patch(coord, sol, {"municipio": m2.id})

        assert resp.status_code == 200, resp.content
        sol.refresh_from_db()
        assert sol.status == "pendente"
        assert _ultimo_update(sol).details["sem_compra"] is True

    def test_lista_so_libera_o_trio_com_o_terceiro_coberto(self, coord, m, tipo, nao_super, sem_compra_aqui):
        a, b, c = nao_super
        coberto = _evento(coord, m, tipo, a, b, c)
        descoberto = _evento(coord, m, tipo, a, b, sem_compra_aqui)

        liberados = set(solicitacoes_com_par_liberado(Solicitacao.objects.all()).values_list("pk", flat=True))

        assert coberto.pk in liberados
        assert descoberto.pk not in liberados

    def test_marca_da_lista_no_detalhe(self, root, coord, m, tipo, nao_super, sem_compra_aqui):
        a, b, _ = nao_super
        sol = _evento(coord, m, tipo, a, b, sem_compra_aqui, status="pendente")  # pelo ORM: sem marca gravada

        assert _client(root).get(f"/api/solicitacoes/{sol.id}/").json()["sem_compra"] is True


# =============================================================================
# /lote
# =============================================================================


class TestLote:
    def test_lote_com_trio(self, coord, m, tipo, super_):
        a, b, c, _ = super_
        resp = _client(coord).post(
            "/api/solicitacoes/lote/",
            {"eventos": [_payload(m, tipo, a, b, c), _payload(m, tipo, a)]},
            format="json",
        )

        assert resp.status_code == 201, resp.content
        ids = [e["id"] for e in resp.data["eventos"]]
        assert [Solicitacao.objects.get(pk=i).projeto_3_id for i in ids] == [c.id, None]

    def test_lote_com_trio_invalido_nao_cria_nada(self, coord, m, tipo, super_, nao_super):
        a, b, c, _ = super_
        antes = Solicitacao.objects.count()

        resp = _client(coord).post(
            "/api/solicitacoes/lote/",
            {"eventos": [_payload(m, tipo, a, b, c), _payload(m, tipo, a, b, nao_super[0])]},
            format="json",
        )

        assert resp.status_code == 400, resp.content
        (item,) = resp.data["errors"]["itens"]
        assert item["indice"] == 1
        assert MSG_FLUXO_DIFERENTE in str(item["errors"]["projeto_3"])
        assert Solicitacao.objects.count() == antes


# =============================================================================
# Lookups
# =============================================================================


class TestLookups:
    def test_projetos_mesmo_grupo_de_exclui_os_ja_escolhidos(self, coord, super_):
        a, b, c, d = super_

        itens = _client(coord).get("/api/lookup/projetos/", {"mesmo_grupo_de": f"{a.id},{b.id}"}).json()

        assert {i["id"] for i in itens} == {c.id, d.id}

    def test_projetos_mesmo_grupo_de_com_um_id_invalido_devolve_vazio(self, coord, super_):
        a, _, _, _ = super_

        assert _client(coord).get("/api/lookup/projetos/", {"mesmo_grupo_de": f"{a.id},abc"}).json() == []

    def test_projetos_mesmo_grupo_de_nao_faz_uma_consulta_por_id(self, coord, super_):
        """O evento tem até 3 vagas: a lista de já escolhidos tem no máximo 2 ids. Lista maior volta vazia, sem
        uma consulta por id."""
        a, b, _, _ = super_
        client = _client(coord)
        client.get("/api/lookup/projetos/", {"mesmo_grupo_de": f"{a.id},{b.id}"})  # aquece sessão e permissões

        with CaptureQueriesContext(connection) as dois:
            assert client.get("/api/lookup/projetos/", {"mesmo_grupo_de": f"{a.id},{b.id}"}).status_code == 200
        with CaptureQueriesContext(connection) as muitos:
            resp = client.get("/api/lookup/projetos/", {"mesmo_grupo_de": ",".join([str(a.id)] * 500)})

        assert resp.status_code == 200
        assert resp.json() == []
        assert len(muitos) <= len(dois)

    def test_municipios_marcam_sem_compra_se_faltar_o_terceiro(self, coord, m, nao_super):
        a, b, c = nao_super
        so_ab = MunicipioFactory(nome="Cidade So AB Trio", uf="CE")
        liberar_par(so_ab, a)
        liberar_par(so_ab, b)
        params = {"projeto_id": a.id, "projeto_2_id": b.id, "projeto_3_id": c.id, "marcar_sem_compra": "true"}

        itens = _client(coord).get("/api/lookup/municipios/", {**params, "q": "Trio"}).json()

        marcas = {i["id"]: i["sem_compra"] for i in itens}
        assert marcas[m.id] is False
        assert marcas[so_ab.id] is True

    def test_municipios_avisam_terceiro_em_espera(self, coord, g, nao_super):
        a, b, _ = nao_super
        em_espera = _projeto(g, "NAO_SUPER")
        params = {"projeto_id": a.id, "projeto_2_id": b.id, "projeto_3_id": em_espera.id, "marcar_sem_compra": "true"}

        itens = _client(coord).get("/api/lookup/municipios/", {**params, "q": "Trio"}).json()

        assert itens and all(i["projeto_em_espera"] is True and i["sem_compra"] is True for i in itens)

    def test_municipios_filtro_com_os_tres(self, coord, m, nao_super):
        a, b, c = nao_super
        so_ab = MunicipioFactory(nome="Cidade So AB Filtro Trio", uf="CE")
        liberar_par(so_ab, a)
        liberar_par(so_ab, b)
        params = {"projeto_id": a.id, "projeto_2_id": b.id, "projeto_3_id": c.id, "q": "Trio"}

        ids = {i["id"] for i in _client(coord).get("/api/lookup/municipios/", params).json()}

        assert m.id in ids and so_ab.id not in ids

    def test_municipios_com_terceiro_inexistente_devolve_vazio(self, coord, nao_super):
        a, b, _ = nao_super
        params = {"projeto_id": a.id, "projeto_2_id": b.id, "projeto_3_id": "999999", "q": "Trio"}

        assert _client(coord).get("/api/lookup/municipios/", params).json() == []


# =============================================================================
# Registros
# =============================================================================


def test_retrato_da_exclusao_leva_o_terceiro(root, coord, m, tipo, super_):
    a, b, c, _ = super_
    sol = _evento(coord, m, tipo, a, b, c, status="pendente")

    resp = _client(root).delete(f"/api/solicitacoes/{sol.id}/")

    assert resp.status_code in (200, 204), resp.content
    retrato = AuditLog.objects.get(action="DELETE", model_name="Solicitacao").details["solicitacao_data"]
    assert (retrato["projeto_3_id"], retrato["projeto_3_nome"]) == (c.id, c.nome)
