"""
VIR-17 F — o evento de dois projetos só existe nos combos da planilha (decisão do dono de 02/12/2026).

- Os combos são três pares exatos: "Uni Duni Tê" + "Projeto Miudezas e Descobertas", "Uni Duni Tê" + "Cataventos"
  e "Novo Lendo" + "PROJETO AMMA", em qualquer ordem e sem olhar caixa nem acento. Variante numerada não é combo.
- O evento tem no máximo dois projetos: o trio dá 400. A coluna `projeto_3` fica no banco, vazia.
- A regra vale na criação, no lote, na edição, no `/validate` e no admin. Na edição, só quando o conjunto de
  projetos muda: o evento antigo com par fora da lista segue editável nos outros campos.
- O 2º campo da tela (`mesmo_grupo_de`) mostra só o parceiro do combo do 1º projeto.
- O `compliance_audit` lista os pares fora da lista, só para informar.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false, reportUnusedFunction=false

from __future__ import annotations

import itertools
import json
from datetime import datetime, timedelta
from io import StringIO
from typing import Any
from zoneinfo import ZoneInfo

from django.core.cache import cache
from django.core.management import call_command
from rest_framework.test import APIClient

import pytest

from apps.core.models import DATCompra, Gerencia, Municipio, Projeto, Solicitacao, Usuario
from apps.core.services.solicitacao_projetos import COMBOS_DE_PROJETOS, MSG_NAO_E_COMBO, combo_nao_permitido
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

_TZ = ZoneInfo("America/Fortaleza")
_SEMANA = itertools.count(1)

UDT, MIUDEZAS, CATAVENTOS = "Uni Duni Tê", "Projeto Miudezas e Descobertas", "Cataventos"
NOVO_LENDO, AMMA = "Novo Lendo", "PROJETO AMMA"
COMBOS = [(UDT, MIUDEZAS), (UDT, CATAVENTOS), (NOVO_LENDO, AMMA)]
NOS_DOIS_SENTIDOS = COMBOS + [(b, a) for a, b in COMBOS]
FORA_DA_LISTA = [(CATAVENTOS, MIUDEZAS), ("Novo Lendo 1", "PROJETO AMMA 1"), ("Lendo e Escrevendo", NOVO_LENDO)]


# =============================================================================
# A regra (sem banco)
# =============================================================================


def _p(nome: str) -> Projeto:
    return Projeto(nome=nome)


def test_a_lista_tem_os_tres_pares_do_dono():
    assert {frozenset(par) for par in COMBOS_DE_PROJETOS} == {frozenset(par) for par in COMBOS}


@pytest.mark.parametrize(("a", "b"), NOS_DOIS_SENTIDOS)
def test_combo_da_lista_vale_nos_dois_sentidos(a, b):
    assert combo_nao_permitido(_p(a), _p(b)) is None


def test_combo_compara_sem_caixa_nem_acento():
    assert combo_nao_permitido(_p("UNI DUNI TE"), _p("  cataventos ")) is None


@pytest.mark.parametrize(("a", "b"), FORA_DA_LISTA + [("PROJETO UNI DUNI TÊ 4", CATAVENTOS)])
def test_par_fora_da_lista_e_recusado(a, b):
    assert combo_nao_permitido(_p(a), _p(b)) == MSG_NAO_E_COMBO


def test_trio_e_sempre_recusado():
    assert combo_nao_permitido(_p(UDT), _p(CATAVENTOS), _p(MIUDEZAS)) == MSG_NAO_E_COMBO


def test_um_projeto_ou_nenhum_nao_passa_pela_regra():
    assert combo_nao_permitido() is None
    assert combo_nao_permitido(_p("Lendo e Escrevendo")) is None


def test_mensagem_diz_quais_sao_os_combos_e_o_que_fazer():
    for a, b in COMBOS:
        assert a in MSG_NAO_E_COMBO and b in MSG_NAO_E_COMBO
    assert "Lance um evento para cada projeto" in MSG_NAO_E_COMBO


# =============================================================================
# API: criação, lote, edição e /validate
# =============================================================================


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
    return MunicipioFactory(nome="Vila dos Combos", uf="CE")


@pytest.fixture
def tipo():
    return TipoEventoFactory(nome="Formação dos Combos")


@pytest.fixture
def coord(g) -> Usuario:
    """COORDENADOR na gerência (não é isento da regra da compra)."""
    user = UsuarioFactory(first_name="Coord", last_name="Combos")
    com_papel(user, "COORDENADOR", g)
    return user


@pytest.fixture
def cat(g, m) -> dict[str, Projeto]:
    """O catálogo do teste: os projetos dos combos e os de fora, todos SUPER da mesma gerência, com compra em `m`."""
    nomes = {UDT, MIUDEZAS, CATAVENTOS, NOVO_LENDO, AMMA, "Novo Lendo 1", "PROJETO AMMA 1", "Lendo e Escrevendo"}
    catalogo: dict[str, Projeto] = {}
    for nome in sorted(nomes):
        catalogo[nome] = ProjetoFactory(nome=nome, gerencia=g, fluxo="SUPER")
        liberar_par(m, catalogo[nome])
    return catalogo


def _client(user) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def _payload(m, tipo, *projetos: Projeto) -> dict[str, Any]:
    inicio, fim = _horario()
    payload: dict[str, Any] = {
        "municipio": m.id,
        "tipo_evento": tipo.id,
        "inicio": inicio.isoformat(),
        "fim": fim.isoformat(),
        "coordenador_acompanha": False,
    }
    for vaga, projeto in zip(("projeto", "projeto_2", "projeto_3"), projetos):
        payload[vaga] = projeto.id
    return payload


def _evento(coord, m, tipo, *projetos: Projeto, status: str = "pendente") -> Solicitacao:
    """Gravado pelo ORM, como o dado antigo: não passa pela regra."""
    inicio, fim = _horario()
    vagas = dict(zip(("projeto", "projeto_2", "projeto_3"), projetos))
    return SolicitacaoFactory(
        usuario=coord,
        coordenador=coord,
        municipio=m,
        tipo_evento=tipo,
        inicio=inicio,
        fim=fim,
        status=status,
        gcal_status="NONE",
        **vagas,
    )


def _patch(user, sol, dados):
    return _client(user).patch(f"/api/solicitacoes/{sol.id}/", dados, format="json")


def _vagas(sol: Solicitacao) -> tuple[int | None, int | None, int | None]:
    sol.refresh_from_db()
    return sol.projeto_id, sol.projeto_2_id, sol.projeto_3_id


class TestCriacao:
    @pytest.mark.parametrize(("a", "b"), NOS_DOIS_SENTIDOS)
    def test_cria_os_combos_nos_dois_sentidos(self, coord, m, tipo, cat, a, b):
        resp = _client(coord).post("/api/solicitacoes/", _payload(m, tipo, cat[a], cat[b]), format="json")

        assert resp.status_code == 201, resp.content
        assert _vagas(Solicitacao.objects.get(pk=resp.data["id"])) == (cat[a].id, cat[b].id, None)

    @pytest.mark.parametrize(("a", "b"), FORA_DA_LISTA)
    def test_par_fora_da_lista_da_400_em_projeto_2(self, coord, m, tipo, cat, a, b):
        antes = Solicitacao.objects.count()

        resp = _client(coord).post("/api/solicitacoes/", _payload(m, tipo, cat[a], cat[b]), format="json")

        assert resp.status_code == 400, resp.content
        assert MSG_NAO_E_COMBO in str(resp.json()["errors"]["projeto_2"])
        assert Solicitacao.objects.count() == antes

    def test_trio_da_400_em_projeto_3(self, coord, m, tipo, cat):
        antes = Solicitacao.objects.count()
        payload = _payload(m, tipo, cat[UDT], cat[CATAVENTOS], cat[MIUDEZAS])

        resp = _client(coord).post("/api/solicitacoes/", payload, format="json")

        assert resp.status_code == 400, resp.content
        assert MSG_NAO_E_COMBO in str(resp.json()["errors"]["projeto_3"])
        assert Solicitacao.objects.count() == antes

    def test_superusuario_tambem_passa_pela_regra(self, m, tipo, cat):
        root = UsuarioFactory(superuser=True)
        payload = {**_payload(m, tipo, cat[CATAVENTOS], cat[MIUDEZAS]), "coordenador": root.id}

        resp = _client(root).post("/api/solicitacoes/", payload, format="json")

        assert resp.status_code == 400, resp.content
        assert MSG_NAO_E_COMBO in str(resp.json()["errors"]["projeto_2"])

    def test_lote_com_par_fora_da_lista_nao_cria_nada(self, coord, m, tipo, cat):
        antes = Solicitacao.objects.count()
        eventos = [_payload(m, tipo, cat[UDT], cat[CATAVENTOS]), _payload(m, tipo, cat[CATAVENTOS], cat[MIUDEZAS])]

        resp = _client(coord).post("/api/solicitacoes/lote/", {"eventos": eventos}, format="json")

        assert resp.status_code == 400, resp.content
        (item,) = resp.data["errors"]["itens"]
        assert item["indice"] == 1
        assert MSG_NAO_E_COMBO in str(item["errors"]["projeto_2"])
        assert Solicitacao.objects.count() == antes


class TestEdicao:
    def test_evento_antigo_fora_da_lista_edita_os_outros_campos(self, coord, m, tipo, cat):
        sol = _evento(coord, m, tipo, cat[CATAVENTOS], cat[MIUDEZAS])

        resp = _patch(coord, sol, {"observacoes": "só um recado"})

        assert resp.status_code == 200, resp.content
        assert _vagas(sol) == (cat[CATAVENTOS].id, cat[MIUDEZAS].id, None)

    def test_evento_antigo_fora_da_lista_salva_mandando_os_mesmos_projetos(self, coord, m, tipo, cat):
        """A tela de edição manda os projetos em todo salvamento, até na ordem trocada."""
        sol = _evento(coord, m, tipo, cat[CATAVENTOS], cat[MIUDEZAS])

        dados = {"projeto": cat[MIUDEZAS].id, "projeto_2": cat[CATAVENTOS].id, "observacoes": "recado"}
        resp = _patch(coord, sol, dados)

        assert resp.status_code == 200, resp.content
        assert _vagas(sol) == (cat[CATAVENTOS].id, cat[MIUDEZAS].id, None)

    def test_trio_antigo_edita_os_outros_campos(self, coord, m, tipo, cat):
        sol = _evento(coord, m, tipo, cat[UDT], cat[CATAVENTOS], cat[MIUDEZAS])

        resp = _patch(coord, sol, {"observacoes": "só um recado"})

        assert resp.status_code == 200, resp.content
        assert _vagas(sol) == (cat[UDT].id, cat[CATAVENTOS].id, cat[MIUDEZAS].id)

    def test_mudar_para_par_fora_da_lista_da_400(self, coord, m, tipo, cat):
        sol = _evento(coord, m, tipo, cat[UDT], cat[CATAVENTOS])

        resp = _patch(coord, sol, {"projeto_2": cat[NOVO_LENDO].id})

        assert resp.status_code == 400, resp.content
        assert MSG_NAO_E_COMBO in str(resp.json()["errors"]["projeto_2"])
        assert _vagas(sol) == (cat[UDT].id, cat[CATAVENTOS].id, None)

    def test_evento_antigo_fora_da_lista_trocando_o_2o_por_outro_de_fora_da_400(self, coord, m, tipo, cat):
        sol = _evento(coord, m, tipo, cat[CATAVENTOS], cat[MIUDEZAS])

        resp = _patch(coord, sol, {"projeto_2": cat["Lendo e Escrevendo"].id})

        assert resp.status_code == 400, resp.content
        assert MSG_NAO_E_COMBO in str(resp.json()["errors"]["projeto_2"])

    def test_evento_antigo_fora_da_lista_pode_ficar_com_um_projeto(self, coord, m, tipo, cat):
        sol = _evento(coord, m, tipo, cat[CATAVENTOS], cat[MIUDEZAS])

        resp = _patch(coord, sol, {"projeto_2": None})

        assert resp.status_code == 200, resp.content
        assert _vagas(sol) == (cat[CATAVENTOS].id, None, None)

    def test_trocar_o_parceiro_por_outro_combo_passa(self, coord, m, tipo, cat):
        sol = _evento(coord, m, tipo, cat[UDT], cat[CATAVENTOS])

        resp = _patch(coord, sol, {"projeto_2": cat[MIUDEZAS].id})

        assert resp.status_code == 200, resp.content
        assert _vagas(sol) == (cat[UDT].id, cat[MIUDEZAS].id, None)

    def test_por_o_3o_projeto_num_combo_da_400(self, coord, m, tipo, cat):
        sol = _evento(coord, m, tipo, cat[UDT], cat[CATAVENTOS])

        resp = _patch(coord, sol, {"projeto_3": cat[MIUDEZAS].id})

        assert resp.status_code == 400, resp.content
        assert MSG_NAO_E_COMBO in str(resp.json()["errors"]["projeto_3"])
        assert _vagas(sol) == (cat[UDT].id, cat[CATAVENTOS].id, None)


class TestValidate:
    def _validate(self, user, m, tipo, projeto, projeto_2) -> dict[str, Any]:
        payload = {
            "municipio": {"id": m.id},
            "projeto": {"id": projeto.id},
            "projeto_2": {"id": projeto_2.id},
            "tipo_evento": {"id": tipo.id},
            "date": "2031-04-07",
            "start": "09:00",
            "end": "11:00",
            "participants": {},
        }
        return _client(user).post("/api/solicitacoes/validate/", payload, format="json").json()

    def test_combo_passa(self, coord, m, tipo, cat):
        corpo = self._validate(coord, m, tipo, cat[AMMA], cat[NOVO_LENDO])

        assert corpo["ok"] is True, corpo
        assert corpo["canonical"]["projeto_2_id"] == cat[NOVO_LENDO].id

    def test_par_fora_da_lista_e_erro(self, coord, m, tipo, cat):
        corpo = self._validate(coord, m, tipo, cat["Novo Lendo 1"], cat["PROJETO AMMA 1"])

        assert corpo["ok"] is False
        assert MSG_NAO_E_COMBO in corpo["errors"]
        assert "projeto_2_id" not in (corpo["canonical"] or {})


# =============================================================================
# Admin, lookup e compliance_audit
# =============================================================================


def _solicitacao_admin_form(sol: Solicitacao, projeto: Projeto):
    from apps.core.admin import SolicitacaoAdminForm

    return SolicitacaoAdminForm(data={"projeto": projeto.pk}, instance=sol)


def test_admin_recusa_trocar_o_1o_por_projeto_que_nao_forma_combo(coord, m, tipo, cat):
    form = _solicitacao_admin_form(_evento(coord, m, tipo, cat[CATAVENTOS], cat[UDT]), cat["Lendo e Escrevendo"])

    assert form.errors["projeto"] == [MSG_NAO_E_COMBO]


def test_admin_aceita_trocar_o_1o_por_outro_combo(coord, m, tipo, cat):
    form = _solicitacao_admin_form(_evento(coord, m, tipo, cat[CATAVENTOS], cat[UDT]), cat[MIUDEZAS])

    assert "projeto" not in form.errors


class TestLookup:
    def _parceiros(self, user, valor) -> set[int]:
        itens = _client(user).get("/api/lookup/projetos/", {"mesmo_grupo_de": valor}).json()
        return {i["id"] for i in itens}

    def test_uni_duni_te_tem_dois_parceiros(self, coord, g, cat):
        ProjetoFactory(nome="CATAVENTOS", gerencia=GerenciaFactory(), fluxo="SUPER")  # outra gerência: fora

        assert self._parceiros(coord, cat[UDT].id) == {cat[CATAVENTOS].id, cat[MIUDEZAS].id}

    @pytest.mark.parametrize(
        ("nome", "parceiro"), [(CATAVENTOS, UDT), (MIUDEZAS, UDT), (NOVO_LENDO, AMMA), (AMMA, NOVO_LENDO)]
    )
    def test_o_parceiro_de_cada_combo(self, coord, cat, nome, parceiro):
        assert self._parceiros(coord, cat[nome].id) == {cat[parceiro].id}

    @pytest.mark.parametrize("nome", ["Novo Lendo 1", "PROJETO AMMA 1", "Lendo e Escrevendo"])
    def test_projeto_sem_combo_devolve_vazio(self, coord, cat, nome):
        assert self._parceiros(coord, cat[nome].id) == set()

    def test_mais_de_um_id_devolve_vazio(self, coord, cat):
        assert self._parceiros(coord, f"{cat[UDT].id},{cat[CATAVENTOS].id}") == set()


def _lista(user, **params: str) -> list[dict[str, Any]]:
    return _client(user).get("/api/lookup/projetos/", params).json()


def _combos(itens: list[dict[str, Any]]) -> list[str]:
    return [i["label"] for i in itens if i["kind"] == "combo"]


class TestLookupParaCriacao:
    """`para_criacao=true`, o campo Projeto da Nova Solicitação (14/12/2026): os combos vêm como opção "A + B" e os
    cadastros antigos que juntavam os dois num só saem. Sem o parâmetro, a lista é a de sempre."""

    def test_os_combos_viram_opcao_e_os_projetos_sozinhos_continuam(self, coord, cat):
        itens = _lista(coord, para_criacao="true", com_compra="true")

        # Em ordem de dicionário pelo rótulo (21/12/2026), e não na ordem de `COMBOS_DE_PROJETOS`.
        assert _combos(itens) == [f"{NOVO_LENDO} + {AMMA}", f"{UDT} + {CATAVENTOS}", f"{UDT} + {MIUDEZAS}"]
        primeiro = next(i for i in itens if i["label"] == f"{UDT} + {CATAVENTOS}")
        assert [(p["id"], p["label"], p["fluxo"]) for p in primeiro["projetos"]] == [
            (cat[UDT].id, UDT, "SUPER"),
            (cat[CATAVENTOS].id, CATAVENTOS, "SUPER"),
        ]
        assert {i["id"] for i in itens if i["kind"] == "projeto"} == {p.id for p in cat.values()}

    @pytest.mark.parametrize(
        "nome",
        ["NL E AMMA PORT E MAT", "NL E AMMA PORT E MAT 1", "nl e amma port e mat 2", "Uni Duni Te / Miudezas"],
    )
    def test_cadastro_antigo_de_combo_sai_so_do_campo_de_criacao(self, coord, g, m, cat, nome):
        antigo = ProjetoFactory(nome=nome, gerencia=g, fluxo="SUPER")
        liberar_par(m, antigo)

        assert antigo.id not in {i["id"] for i in _lista(coord, para_criacao="true")}
        assert antigo.id in {i["id"] for i in _lista(coord)}
        antigo.refresh_from_db()
        assert antigo.ativo

    def test_sem_o_parametro_nao_ha_combo(self, coord, cat):
        assert _combos(_lista(coord)) == []

    @pytest.mark.parametrize("motivo", ["inativo", "serie", "sem_compra", "outro_fluxo"])
    def test_combo_so_aparece_quando_os_dois_podem_ser_escolhidos(self, coord, cat, motivo):
        alvo = cat[CATAVENTOS]
        if motivo == "sem_compra":
            DATCompra.objects.filter(projeto=alvo).update(ativo=False)
        else:
            mudanca = {"inativo": {"ativo": False}, "serie": {"eh_serie": True}, "outro_fluxo": {"fluxo": "NAO_SUPER"}}
            Projeto.objects.filter(pk=alvo.pk).update(**mudanca[motivo])

        combos = _combos(_lista(coord, para_criacao="true", com_compra="true"))

        assert combos == [f"{NOVO_LENDO} + {AMMA}", f"{UDT} + {MIUDEZAS}"]

    def test_outra_gerencia_nao_forma_combo_nem_para_o_superusuario(self, cat):
        Projeto.objects.filter(pk=cat[CATAVENTOS].pk).update(gerencia=GerenciaFactory())

        combos = _combos(_lista(UsuarioFactory(is_superuser=True), para_criacao="true"))

        assert combos == [f"{NOVO_LENDO} + {AMMA}", f"{UDT} + {MIUDEZAS}"]

    def test_quem_nao_tem_papel_na_gerencia_nao_ve_o_combo(self, cat):
        assert _combos(_lista(UsuarioFactory(), para_criacao="true")) == []

    def test_a_busca_acha_o_combo_por_qualquer_um_dos_nomes(self, coord, cat):
        itens = _lista(coord, para_criacao="true", q="catav")

        assert [i["label"] for i in itens] == [f"{UDT} + {CATAVENTOS}", CATAVENTOS]


def _check_dois_projetos() -> dict:
    out = StringIO()
    call_command("compliance_audit", "--format=json", stdout=out)
    report = json.loads(out.getvalue())
    return next(c for c in report["checks"] if c["rule"] == "EVENTO-2-PROJETOS")


def test_compliance_audit_lista_os_pares_fora_da_lista_so_para_informar(coord, m, tipo, cat):
    _evento(coord, m, tipo, cat[UDT], cat[CATAVENTOS])
    fora = _evento(coord, m, tipo, cat[CATAVENTOS], cat[MIUDEZAS])
    trio = _evento(coord, m, tipo, cat[UDT], cat[CATAVENTOS], cat[MIUDEZAS])

    check = _check_dois_projetos()

    assert check["status"] == "PASS"
    assert check["violations"] == 0
    assert check["fora_dos_combos"] == [fora.pk, trio.pk]
    assert "fora dos combos" in check["details"]
