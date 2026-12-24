"""
Grade Mensal: o evento PENDENTE de aprovação aparece na visão da Superintendência (decisão de 17/12/2026).

O dia com evento pendente (fluxo SUPER) de alguém da lista ganha uma marca cinza (`pendentes`: as células
"linha:dia"), junto do código de sempre, e o detalhe da célula lista o evento com `pendente: true`.
A marca NÃO entra em horas nem choque: o código do dia (E, 2, X, D1...) segue o que já era.
Só vale na gerência Superintendência; reprovado e o NAO_SUPER pendente não aparecem. O cache da grade
acompanha cada transição de status do evento.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportOptionalMemberAccess=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false

from __future__ import annotations

import itertools
from datetime import date, datetime
from zoneinfo import ZoneInfo

from django.core.cache import cache
from rest_framework.test import APIClient

import pytest

from apps.core.models import AvailabilityBlock, Deslocamento, Gerencia, Participation, Solicitacao
from apps.core.rbac.helpers import GERENCIA_APROVADORA_NOME
from apps.core.services.solicitacao_scope import scope_solicitacoes
from apps.core.tests.factories import (
    GerenciaFactory,
    MunicipioFactory,
    ProjetoFactory,
    SolicitacaoFactory,
    TipoEventoFactory,
    UsuarioFactory,
    com_papel,
)

pytestmark = pytest.mark.django_db

_TZ = ZoneInfo("America/Fortaleza")
_N = itertools.count(1)
URL = "/api/availability/monthly/"
ANO, MES = 2031, 4


@pytest.fixture(autouse=True)
def _cache_limpo(db):
    cache.clear()
    yield
    cache.clear()


def _pessoa(**kwargs):
    n = next(_N)
    return UsuarioFactory(
        username=f"grade_pend_{n}", email=f"grade_pend_{n}@example.invalid", first_name=f"Pessoa{n:02d}", **kwargs
    )


def _client(user) -> APIClient:
    cl = APIClient()
    cl.force_authenticate(user)
    return cl


def _quando(dia: int, hora: int = 9) -> datetime:
    return datetime(ANO, MES, dia, hora, tzinfo=_TZ)


@pytest.fixture
def c():
    g = Gerencia.objects.get_or_create(
        nome=GERENCIA_APROVADORA_NOME, defaults={"nome_setor": "Superintendencia Teste"}
    )[0]
    outra = GerenciaFactory(nome="G-OUTRA-GRADE", nome_setor="Setor Outra Grade")
    formador = _pessoa()
    com_papel(formador, "FORMADOR", g)
    coord = _pessoa()
    com_papel(coord, "COORDENADOR", g)
    gerente = _pessoa()
    com_papel(gerente, "GERENTE", g)
    de_outro_setor = _pessoa()
    com_papel(de_outro_setor, "COORDENADOR", outra)
    return {
        "g": g,
        "outra": outra,
        "formador": formador,
        "coord": coord,
        "gerente": gerente,
        "de_outro_setor": de_outro_setor,
        "root": UsuarioFactory(superuser=True),
        "municipio": MunicipioFactory(nome="Municipio Grade Pendente", uf="CE"),
        "tipo": TipoEventoFactory(nome="Formacao Grade Pendente"),
        "super": ProjetoFactory(nome="Ficticio Super Grade", gerencia=g, fluxo="SUPER"),
        "nao_super": ProjetoFactory(nome="Ficticio Nao Super Grade", gerencia=g),
    }


def _evento(c, dia: int, *, status: str, quem=None, projeto=None, papel="FORMADOR", **extra) -> Solicitacao:
    sol = SolicitacaoFactory(
        usuario=c["gerente"],
        coordenador=c["coord"],
        municipio=c["municipio"],
        projeto=projeto or c["super"],
        tipo_evento=c["tipo"],
        inicio=_quando(dia),
        fim=_quando(dia, 13),
        status=status,
        gcal_status="NONE",
        **extra,
    )
    Participation.objects.create(solicitacao=sol, usuario=quem or c["formador"], role=papel)
    return sol


def _grade(c, role="FORMADOR", gerencia=None, quem=None, **params):
    gid = (gerencia or c["g"]).id if gerencia is not False else None
    consulta = {"year": ANO, "month": MES, "role": role, **({"gerencia_id": gid} if gid else {}), **params}
    r = _client(quem or c["root"]).get(URL, consulta)
    assert r.status_code == 200, r.content
    return r.json()


def _linha(data, pessoa) -> int:
    return [p["id"] for p in data["people"]].index(pessoa.id)


def _celula(data, pessoa, dia: int) -> str:
    return data["cells"][_linha(data, pessoa)][dia - 1]


def _chave(data, pessoa, dia: int) -> str:
    return f"{_linha(data, pessoa)}:{dia - 1}"


# ============================================================================ a marca na Superintendência


class TestMarcaDoPendente:
    def test_dia_so_com_pendente_leva_a_marca_sem_codigo(self, c):
        pend = _evento(c, 5, status="pendente")
        data = _grade(c)
        chave = _chave(data, c["formador"], 5)
        assert chave in data["pendentes"]
        assert _celula(data, c["formador"], 5) == ""
        (item,) = data["details_index"][chave]
        assert item["tipo_item"] == "evento"
        assert item["id"] == pend.id
        assert item["pendente"] is True
        assert (item["municipio"], item["data"], item["inicio"], item["fim"]) == (
            "Municipio Grade Pendente",
            "2031-04-05",
            "09:00",
            "13:00",
        )

    def test_a_legenda_ganha_o_pendente_so_na_superintendencia(self, c):
        _evento(c, 5, status="pendente")
        assert _grade(c)["legend"]["pendente"] == "Pendente de aprovação"
        assert "pendente" not in _grade(c, gerencia=c["outra"])["legend"]

    def test_dia_com_evento_aprovado_mantem_o_codigo_e_lista_os_dois(self, c):
        aprovado = _evento(c, 3, status="aprovado")
        pend = _evento(c, 3, status="pendente")
        data = _grade(c)
        chave = _chave(data, c["formador"], 3)
        assert _celula(data, c["formador"], 3) == "E"
        assert chave in data["pendentes"]
        assert [(i["id"], i.get("pendente", False)) for i in data["details_index"][chave]] == [
            (aprovado.id, False),
            (pend.id, True),
        ]

    def test_evento_de_varios_dias_marca_cada_dia(self, c):
        pend = _evento(c, 6, status="pendente")
        Solicitacao.objects.filter(pk=pend.pk).update(fim=_quando(8, 13))
        data = _grade(c)
        assert {_chave(data, c["formador"], d) for d in (6, 7, 8)} <= set(data["pendentes"])
        assert _chave(data, c["formador"], 9) not in data["pendentes"]

    def test_sem_pendente_a_lista_e_vazia(self, c):
        _evento(c, 3, status="aprovado")
        assert _grade(c)["pendentes"] == []

    def test_aba_coordenadores_marca_o_responsavel_que_acompanha(self, c):
        _evento(c, 5, status="pendente", coordenador_acompanha=True)
        data = _grade(c, role="COORDENADOR")
        assert _chave(data, c["coord"], 5) in data["pendentes"]

    def test_aba_coordenadores_nao_marca_o_responsavel_que_nao_acompanha(self, c):
        _evento(c, 5, status="pendente", coordenador_acompanha=False)
        data = _grade(c, role="COORDENADOR")
        assert data["pendentes"] == []

    def test_o_filtro_de_projeto_vale_para_a_marca(self, c):
        _evento(c, 5, status="pendente")
        assert _grade(c, sector="Ficticio Super Grade")["pendentes"] != []
        assert _grade(c, sector="Outro Projeto")["pendentes"] == []


# ============================================================================ o que NÃO aparece


class TestQuemNaoAparece:
    def test_reprovado_e_aprovado_sem_marca(self, c):
        _evento(c, 5, status="reprovado")
        _evento(c, 7, status="aprovado")
        assert _grade(c)["pendentes"] == []

    def test_pendente_do_fluxo_nao_super_nao_aparece(self, c):
        _evento(c, 5, status="pendente", projeto=c["nao_super"])
        data = _grade(c)
        assert data["pendentes"] == []
        assert _celula(data, c["formador"], 5) == ""

    def test_fora_da_superintendencia_a_marca_nao_existe(self, c):
        """O formador da Superintendência também está numa grade de outra gerência (vínculo EQUIPE lá): sem marca."""
        com_papel(c["formador"], "FORMADOR", c["outra"])
        _evento(c, 5, status="pendente")
        data = _grade(c, gerencia=c["outra"])
        assert data["pendentes"] == []
        assert all(not itens for itens in data["details_index"].values())

    def test_sem_gerencia_escolhida_a_marca_nao_existe(self, c):
        _evento(c, 5, status="pendente")
        data = _grade(c, gerencia=False)
        assert data["pendentes"] == []

    def test_projeto_super_de_outra_gerencia_nao_marca_o_dia(self, c):
        """Dado legado: projeto de fluxo SUPER numa gerência que não é a Superintendência fica fora do escopo."""
        legado = ProjetoFactory(nome="Ficticio Super Legado Grade", gerencia=c["outra"], fluxo="SUPER")
        _evento(c, 5, status="pendente", projeto=legado)
        data = _grade(c)
        assert data["pendentes"] == []
        assert _celula(data, c["formador"], 5) == ""
        assert data["details_index"] == {}

    def test_so_a_pessoa_da_lista_ganha_a_marca(self, c):
        """O pendente de quem não está na gerência da grade não cria linha nem marca."""
        estranho = _pessoa()
        com_papel(estranho, "FORMADOR", c["outra"])
        _evento(c, 5, status="pendente", quem=estranho)
        data = _grade(c)
        assert estranho.id not in [p["id"] for p in data["people"]]
        assert data["pendentes"] == []


# ============================================================================ não entra em horas nem choque


class TestNaoContaNada:
    def test_horas_so_do_aprovado(self, c):
        outro = _pessoa()
        com_papel(outro, "FORMADOR", c["g"])
        _evento(c, 3, status="aprovado")  # formador: 4 h
        _evento(c, 4, status="aprovado", quem=outro)
        _evento(c, 5, status="aprovado", quem=outro)  # outro: 8 h
        antes = _grade(c)
        _evento(c, 10, status="pendente")  # +4 h só se a pendente contasse
        _evento(c, 11, status="pendente")
        _evento(c, 12, status="pendente")
        depois = _grade(c)

        def por_id(data):
            return {p["id"]: (p["ch_month"], p["ch_year"]) for p in data["people"]}

        assert por_id(depois) == por_id(antes)
        assert por_id(depois)[c["formador"].id][0] == 4.0
        assert por_id(depois)[outro.id][0] == 8.0

    def test_dois_eventos_no_dia_com_um_pendente_segue_E_e_nao_2(self, c):
        _evento(c, 3, status="aprovado")
        _evento(c, 3, status="pendente")
        assert _celula(_grade(c), c["formador"], 3) == "E"

    def test_pendente_mais_bloqueio_nao_vira_X(self, c):
        _evento(c, 5, status="pendente")
        AvailabilityBlock.objects.create(
            usuario=c["formador"], inicio=_quando(5, 8), fim=_quando(5, 18), tipo="T", status="aprovado"
        )
        assert _celula(_grade(c), c["formador"], 5) == "T"

    def test_pendente_mais_deslocamento_nao_vira_D1(self, c):
        _evento(c, 5, status="pendente")
        Deslocamento.objects.create(
            usuario=c["formador"], origem="A", destino="B", start_date=date(ANO, MES, 5), end_date=date(ANO, MES, 5)
        )
        assert _celula(_grade(c), c["formador"], 5) == "D"

    def test_a_pendente_nao_cria_choque_nem_aparece_como_ocupada_para_o_motor(self, c):
        """O motor de conflito (RD-01) só conta o aprovado: criar outro evento no mesmo horário não é barrado."""
        from apps.core.services.availability_service import check_conflicts_uncached

        _evento(c, 5, status="pendente")
        r = check_conflicts_uncached(usuario=c["formador"], inicio=_quando(5), fim=_quando(5, 13))
        assert r.ok is True


# ============================================================================ quem vê, e a grade em cache


class TestAcessoECache:
    def test_quem_nao_e_da_superintendencia_toma_403_e_nada_vaza(self, c):
        _evento(c, 5, status="pendente")
        r = _client(c["de_outro_setor"]).get(
            URL, {"year": ANO, "month": MES, "role": "FORMADOR", "gerencia_id": c["g"].id}
        )
        assert r.status_code == 403, r.content
        assert "pendentes" not in r.json()

    def test_a_gerente_da_superintendencia_ve_a_marca(self, c):
        _evento(c, 5, status="pendente")
        data = _grade(c, quem=c["gerente"])
        assert _chave(data, c["formador"], 5) in data["pendentes"]

    @pytest.mark.parametrize("papel", ["COORDENADOR", "APOIO"])
    def test_coordenador_e_apoio_da_superintendencia_veem_o_pendente_de_outra_pessoa(self, c, papel):
        """Exceção consciente à regra de escopo (decisão do Projeto, 17/12/2026): na Grade da Superintendência toda a
        equipe com acesso vê o pendente SUPER, ao contrário das listas de solicitação, que o escondem desses papéis."""
        pend = _evento(c, 5, status="pendente")  # criado pela gerente, responsável é outra coordenadora
        quem = _pessoa()
        com_papel(quem, papel, c["g"])
        assert not scope_solicitacoes(Solicitacao.objects.filter(pk=pend.pk), quem).exists()
        data = _grade(c, quem=quem)
        chave = _chave(data, c["formador"], 5)
        assert data["pendentes"] == [chave]
        assert data["legend"]["pendente"] == "Pendente de aprovação"
        assert [(i["id"], i["pendente"]) for i in data["details_index"][chave]] == [(pend.id, True)]

    @pytest.mark.parametrize("papel", ["GERENTE", None])
    def test_gerente_de_outra_gerencia_e_quem_nao_tem_vinculo_tomam_403(self, c, papel):
        _evento(c, 5, status="pendente")
        quem = _pessoa()
        if papel:
            com_papel(quem, papel, c["outra"])
        r = _client(quem).get(URL, {"year": ANO, "month": MES, "role": "FORMADOR", "gerencia_id": c["g"].id})
        assert r.status_code == 403, r.content
        assert "pendentes" not in r.json()
        assert "details_index" not in r.json()

    def test_a_grade_de_outra_gerencia_nao_traz_pendente_nem_o_de_projeto_super(self, c):
        """Quem tem a gerência `outra` olha a grade dela: o evento pendente SUPER do formador que atua lá não vem."""
        gerente_de_outra = _pessoa()
        com_papel(gerente_de_outra, "GERENTE", c["outra"])
        com_papel(c["formador"], "FORMADOR", c["outra"])
        _evento(c, 5, status="pendente")
        data = _grade(c, gerencia=c["outra"], quem=gerente_de_outra)
        assert data["pendentes"] == []
        assert "pendente" not in data["legend"]
        assert [item for itens in data["details_index"].values() for item in itens if item.get("pendente")] == []
        assert _celula(data, c["formador"], 5) == ""

    def test_toda_a_equipe_com_acesso_le_a_mesma_grade_em_cache_por_gerencia(self, c):
        from apps.core.services.config_service import parametros_disponibilidade
        from apps.core.services.visibilidade_ano import impressao_visibilidade
        from apps.core.utils.cache_utils import get_monthly_cache_version
        from apps.core.views_availability_monthly import chave_cache_grade

        _evento(c, 5, status="pendente")
        coord, apoio = _pessoa(), _pessoa()
        com_papel(coord, "COORDENADOR", c["g"])
        com_papel(apoio, "APOIO", c["g"])
        da_gerente = _grade(c, quem=c["gerente"])
        chave = chave_cache_grade(
            monthly_ver=get_monthly_cache_version(),
            year=ANO,
            month=MES,
            role="FORMADOR",
            escopo=f"gerencia:{c['g'].id}",
            sector=None,
            q=None,
            teto=parametros_disponibilidade()["AVAILABILITY_DAILY_LIMIT_HOURS"],
            visibilidade=impressao_visibilidade(c["gerente"]),
            mes_visivel=True,
        )
        assert cache.get(chave) == da_gerente  # a chave é da gerência, não de quem pede
        assert _grade(c, quem=coord) == da_gerente
        assert _grade(c, quem=apoio) == da_gerente

    def test_a_marca_some_na_hora_quando_o_evento_e_reprovado_com_a_grade_em_cache(self, c):
        pend = _evento(c, 5, status="pendente")
        assert _grade(c)["pendentes"] != []  # a grade fica em cache
        pend.status = "reprovado"
        pend.save()  # o que o serviço de reprovação faz: o sinal do `save` invalida a grade de todos
        assert _grade(c)["pendentes"] == []

    def test_a_marca_vira_codigo_na_hora_quando_o_evento_e_aprovado(self, c):
        pend = _evento(c, 5, status="pendente")
        antes = _grade(c)
        assert _celula(antes, c["formador"], 5) == ""
        pend.status = "aprovado"
        pend.save()
        depois = _grade(c)
        assert _celula(depois, c["formador"], 5) == "E"
        assert depois["pendentes"] == []

    def test_o_pendente_novo_aparece_na_hora_com_a_grade_em_cache(self, c):
        assert _grade(c)["pendentes"] == []
        _evento(c, 5, status="pendente")
        assert _grade(c)["pendentes"] != []

    def test_o_pendente_que_sai_da_lista_ao_trocar_de_formador_some(self, c):
        pend = _evento(c, 5, status="pendente")
        assert _grade(c)["pendentes"] != []
        Participation.objects.filter(solicitacao=pend).delete()
        assert _grade(c)["pendentes"] == []

    def test_o_pendente_excluido_some_na_hora(self, c):
        pend = _evento(c, 5, status="pendente")
        assert _grade(c)["pendentes"] != []
        pend.delete()
        assert _grade(c)["pendentes"] == []

    def test_grade_guardada_antes_do_deploy_nao_e_lida(self, c):
        """A chave da versão anterior (v11) não serve: a grade guardada nela não tem `pendentes`."""
        from unittest.mock import patch

        lidas: list[str] = []

        def get_com_chave_antiga_povoada(key, *args, **kwargs):
            lidas.append(key)
            return {"grade": "ANTIGA"} if key.startswith("monthly:v11:") else None

        with patch("apps.core.views_availability_monthly.cache") as cache_mock:
            cache_mock.get.side_effect = get_com_chave_antiga_povoada
            r = _client(c["root"]).get(URL, {"year": ANO, "month": MES, "role": "FORMADOR", "gerencia_id": c["g"].id})

        assert r.status_code == 200
        assert r.json() != {"grade": "ANTIGA"}
        assert lidas and not any(key.startswith("monthly:v11:") for key in lidas)

    def test_a_grade_da_superintendencia_e_a_de_outra_gerencia_nao_dividem_a_chave(self, c):
        from apps.core.views_availability_monthly import chave_cache_grade

        base = {
            "monthly_ver": 0,
            "year": ANO,
            "month": MES,
            "role": "FORMADOR",
            "sector": None,
            "q": None,
            "teto": 8,
            "visibilidade": "historico:2026:fechado",
            "mes_visivel": True,
        }
        assert chave_cache_grade(**base, escopo=f"gerencia:{c['g'].id}") != chave_cache_grade(
            **base, escopo=f"gerencia:{c['outra'].id}"
        )
