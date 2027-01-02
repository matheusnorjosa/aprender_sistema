"""
Virada de ano: a CHAVE DE RESERVA do histórico (#2458, decisão de Matheus de 23/12/2026).

O histórico fica ESCONDIDO DE TODOS, o superusuário e o DAT inclusive, e continua guardado no banco. A chave
`historico_liberada` do `Config` `virada_de_ano` nasce DESLIGADA (ausente = desligada); ligada (só a pedido de Matheus),
volta a regra de antes: o superusuário e o DAT leem e escrevem o histórico. Desenho: `docs/specs/backend/virada-de-ano.spec.md`.

O que estes testes travam:

- `ve_historico` exige a chave além da capacidade: com ela desligada ninguém é do histórico, nem o superusuário nem o DAT;
  ligada, só o superusuário e o DAT (o Controle e os demais seguem de fora);
- a chave é lida com tolerância (o `Config` é JSON livre): só o booleano `True` liga, e nenhum valor derruba uma leitura;
- a chave só vale com o interruptor ligado (os dois níveis): desligado, o sistema é o de hoje, a chave é ignorada e, com o
  mestre desligado, o `Config` nem é consultado;
- o superusuário e o DAT, com a chave desligada, têm os MESMOS filtros do usuário comum (os cinco `Q`, a janela, o mês) e a
  mesma impressão de cache; a escrita no histórico é recusada a eles como a qualquer um (400 `historico_so_o_dat_grava`);
- cada superfície que consulta `ve_historico` diretamente (a lista e o detalhe, a trilha de auditoria, a máscara do choque
  de agenda) trata o superusuário e o DAT como trata o usuário comum;
- a chave ligada é exatamente a regra de antes (os testes do resto da virada rodam com ela ligada).
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportOptionalMemberAccess=false, reportArgumentType=false, reportCallIssue=false, reportIndexIssue=false, reportOptionalSubscript=false, reportPrivateUsage=false

from __future__ import annotations

from datetime import date, datetime
from typing import Any
from unittest import mock

from django.contrib.auth.models import AnonymousUser
from django.core.cache import cache
from django.http import Http404

import pytest

from apps.core.exceptions import ValidationAPIError
from apps.core.models import AuditLog, AvailabilityBlock, Config, Deslocamento, Participation, Solicitacao
from apps.core.services import visibilidade_ano as va
from apps.core.services.solicitacao_historico import (
    exigir_data_gravavel,
    exigir_evento_gravavel,
    ids_de_historico,
    sem_evento_de_historico,
)
from apps.core.tests.factories import ProjetoFactory, TipoEventoFactory, liberar_par
from apps.core.tests.virada_agenda_apoio import (
    BLOQUEIOS_CORRENTES,
    BLOQUEIOS_DE_HISTORICO,
    DESLOCAMENTOS_CORRENTES,
    DESLOCAMENTOS_DE_HISTORICO,
    URL_BLOQUEIOS,
    URL_DESLOCAMENTOS,
    Agenda,
)
from apps.core.tests.virada_agenda_apoio import inexistente as id_inexistente
from apps.core.tests.virada_apoio import UTC, em, fechar_o_historico, gravar_config, hoje
from apps.core.tests.virada_eventos_apoio import (
    ATUAL,
    DEZEMBRO,
    HOJE,
    Cenario,
    cliente,
    corrente,
    desligar,
    historico,
    ids,
    inexistente,
    ligar,
    ligar_com_o_historico_fechado,
    sem_resultado,
)

pytestmark = pytest.mark.django_db

# Quem a chave de reserva passa a esconder do histórico; o resto nunca o via.
QUEM_PERDE_O_HISTORICO = ("superusuario", "dat")
QUEM_NUNCA_VIA = ("controle", "gerente_superintendencia", "gerente", "coordenadora", "sem_papel")
# Valores que NÃO ligam a chave: só o booleano `True` liga (`1 == True` e `"true"` são texto ou número, não a chave).
VALORES_QUE_NAO_LIGAM = [False, None, "sim", "true", "True", "1", 1, 0, 1.0, [], [True], {}, {"liberada": True}]


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def cenario() -> Cenario:
    return Cenario()


# ---------------------------------------------------------------------------------------------------------------
# A função única: `ve_historico`
# ---------------------------------------------------------------------------------------------------------------


class TestVeHistoricoComAChave:
    @pytest.mark.parametrize(
        ("persona", "chave", "esperado"),
        [
            ("superusuario", True, True),
            ("dat", True, True),
            ("controle", True, False),
            ("coordenadora", True, False),
            ("superusuario", False, False),
            ("dat", False, False),
            ("controle", False, False),
            ("coordenadora", False, False),
        ],
    )
    def test_so_o_superusuario_e_o_dat_veem_e_so_com_a_chave_ligada(self, cenario, settings, persona, chave, esperado):
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(historico_liberada=chave)
        assert va.ve_historico(cenario.personas[persona]) is esperado

    @pytest.mark.parametrize("persona", QUEM_PERDE_O_HISTORICO)
    def test_sem_a_chave_no_config_o_historico_fica_fechado(self, cenario, settings, persona):
        """O `Config` gravado antes da chave existir (`{"ativo": true}`) nasce com o histórico fechado."""
        settings.VIRADA_DE_ANO_ATIVA = True
        Config.objects.update_or_create(
            key="virada_de_ano", defaults={"value": {"ativo": True}, "effective_at": datetime.now(UTC)}
        )
        assert va.ve_historico(cenario.personas[persona]) is False

    @pytest.mark.parametrize("persona", QUEM_PERDE_O_HISTORICO)
    @pytest.mark.parametrize("valor", VALORES_QUE_NAO_LIGAM, ids=repr)
    def test_so_o_booleano_true_liga_a_chave(self, cenario, settings, persona, valor):
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(historico_liberada=valor)
        usuario = cenario.personas[persona]
        assert va.ve_historico(usuario) is False
        with hoje(*HOJE):  # nenhuma leitura cai por causa do valor torto
            va.q_visivel_solicitacao(usuario)
            va.impressao_visibilidade(usuario)
            va.historico_so_leitura_em_lote(usuario)(2026, None)

    def test_a_chave_ligada_de_fato_abre(self, cenario, settings):
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(historico_liberada=True)
        assert va.ve_historico(cenario.personas["dat"]) is True

    def test_anonimo_e_nulo_nunca_veem(self, settings):
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(historico_liberada=True)
        assert va.ve_historico(AnonymousUser()) is False
        assert va.ve_historico(None) is False

    def test_o_criterio_continua_sendo_a_capacidade_com_a_chave_ligada(self, settings):
        """A chave se SOMA à capacidade, não a troca: ligada, quem tem `manage_admin_registries` vê, e só ele."""
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(historico_liberada=True)
        usuario = mock.Mock(is_authenticated=True)
        with mock.patch.object(va, "user_has_any_perm", return_value=True) as tem_capacidade:
            assert va.ve_historico(usuario) is True
        tem_capacidade.assert_called_once_with(usuario, "manage_admin_registries")
        with mock.patch.object(va, "user_has_any_perm", return_value=False):
            assert va.ve_historico(usuario) is False

    def test_a_chave_desligada_nem_pergunta_pela_capacidade(self, settings):
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(historico_liberada=False)
        with mock.patch.object(va, "user_has_any_perm") as tem_capacidade:
            assert va.ve_historico(mock.Mock(is_authenticated=True)) is False
        tem_capacidade.assert_not_called()

    def test_virar_a_chave_vale_na_hora(self, cenario, settings):
        """`gravar_config` salva o `Config`, o sinal limpa o cache dele e a próxima leitura já vê o novo valor."""
        settings.VIRADA_DE_ANO_ATIVA = True
        dat = cenario.personas["dat"]
        gravar_config(historico_liberada=True)
        assert va.ve_historico(dat) is True
        fechar_o_historico()
        assert va.ve_historico(dat) is False
        gravar_config(historico_liberada=True)
        assert va.ve_historico(dat) is True


# ---------------------------------------------------------------------------------------------------------------
# Interruptor desligado: a chave é ignorada e o sistema é o de hoje
# ---------------------------------------------------------------------------------------------------------------


class TestInterruptorDesligadoIgnoraAChave:
    @pytest.mark.parametrize(("mestre", "ativo"), [(False, False), (False, True), (True, False)])
    @pytest.mark.parametrize("chave", [False, True, "lixo"], ids=repr)
    def test_todo_autenticado_segue_do_historico(self, cenario, settings, mestre, ativo, chave):
        settings.VIRADA_DE_ANO_ATIVA = mestre
        gravar_config(ativo=ativo, historico_liberada=chave)
        with hoje(*HOJE):
            for persona in (*QUEM_PERDE_O_HISTORICO, *QUEM_NUNCA_VIA):
                usuario = cenario.personas[persona]
                assert va.ve_historico(usuario) is True, persona
                assert va.historico_so_leitura(usuario, em(2020, 1, 1, 9)) is False, persona
            assert va.ve_historico(AnonymousUser()) is False, "o anônimo nunca foi do histórico (igual à main)"
            assert va.impressao_visibilidade(cenario.personas["coordenadora"]).startswith("historico:")

    @pytest.mark.parametrize(("mestre", "ativo"), [(False, False), (False, True), (True, False)])
    def test_nenhum_filtro_filtra(self, cenario, settings, mestre, ativo):
        settings.VIRADA_DE_ANO_ATIVA = mestre
        gravar_config(ativo=ativo, historico_liberada=False)
        eventos = cenario.eventos("coordenadora")
        with hoje(*HOJE):
            vistos = set(
                Solicitacao.objects.filter(va.q_visivel_solicitacao(cenario.personas["coordenadora"])).values_list(
                    "pk", flat=True
                )
            )
        assert vistos == {e.pk for e in eventos.values()}

    def test_com_o_mestre_desligado_o_config_nem_e_consultado(self, cenario, settings):
        """Nenhuma consulta nova no caminho de hoje: toda função que decide quem é do histórico para antes do `Config`."""
        settings.VIRADA_DE_ANO_ATIVA = False
        usuario = cenario.personas["coordenadora"]
        with mock.patch.object(va, "get_cfg") as get_cfg, hoje(*HOJE):
            va.ve_historico(usuario)
            va._ve_tudo(usuario)
            va.historico_so_leitura(usuario, 2020)
            va.historico_so_leitura_em_lote(usuario)(2020, None)
            va.impressao_visibilidade(usuario)
            va.janela_visivel(usuario)
            va.mes_visivel(usuario, 2026, 12)
            va.q_visivel_solicitacao(usuario)
            va.q_visivel_ano(usuario, "ano_uso")
            ids_de_historico(usuario, [])
            assert sem_evento_de_historico(usuario, 5) == 5
        get_cfg.assert_not_called()

    def test_com_o_ativo_desligado_so_se_le_o_ativo(self, cenario, settings):
        """Mestre ligado e `ativo` falso: UMA leitura do `Config` (a do `ativo`); a chave não é lida a mais."""
        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=False, historico_liberada=False)
        with mock.patch.object(va, "get_cfg", wraps=va.get_cfg) as leituras:
            assert va.ve_historico(cenario.personas["coordenadora"]) is True
        assert leituras.call_count == 1


# ---------------------------------------------------------------------------------------------------------------
# Leitura: o superusuário e o DAT têm os filtros do usuário comum
# ---------------------------------------------------------------------------------------------------------------


def _datado(usuario: Any) -> Any:
    return va.q_visivel_datado(usuario, "inicio", "fim")


def _data(usuario: Any) -> Any:
    return va.q_visivel_data(usuario, "start_date", "end_date")


def _ano(usuario: Any) -> Any:
    return va.q_visivel_ano(usuario, "ano_uso")


FILTROS = {
    "solicitacao": va.q_visivel_solicitacao,
    "datado": _datado,
    "data": _data,
    "ano": _ano,
    "demanda": va.q_visivel_demanda,
}


class TestLeituraComAChave:
    @pytest.mark.parametrize("filtro", list(FILTROS))
    @pytest.mark.parametrize("persona", QUEM_PERDE_O_HISTORICO)
    def test_desligada_o_filtro_deles_e_o_do_usuario_comum(self, cenario, settings, persona, filtro):
        ligar_com_o_historico_fechado(settings)
        with hoje(*HOJE):
            assert FILTROS[filtro](cenario.personas[persona]) == FILTROS[filtro](cenario.personas["coordenadora"])

    @pytest.mark.parametrize("filtro", list(FILTROS))
    @pytest.mark.parametrize("persona", QUEM_PERDE_O_HISTORICO)
    def test_ligada_o_filtro_deles_e_o_de_antes(self, cenario, settings, persona, filtro):
        ligar(settings)
        with hoje(*HOJE):
            do_historico = FILTROS[filtro](cenario.personas[persona])
            assert do_historico != FILTROS[filtro](cenario.personas["coordenadora"])
            if filtro != "demanda":
                assert do_historico == va.casa_tudo()

    @pytest.mark.parametrize("persona", QUEM_PERDE_O_HISTORICO)
    def test_a_janela_e_o_mes_seguem_a_chave(self, cenario, settings, persona):
        usuario = cenario.personas[persona]
        ligar(settings)
        with hoje(*HOJE):
            assert va.janela_visivel(usuario) is None
            assert va.mes_visivel(usuario, 2026, 12) is True
        fechar_o_historico()
        with hoje(*HOJE):
            assert va.janela_visivel(usuario) == va.janela_visivel(cenario.personas["coordenadora"]) is not None
            assert va.mes_visivel(usuario, 2026, 12) is False
            assert va.mes_visivel(usuario, 2027, 3) is True

    @pytest.mark.parametrize("persona", QUEM_PERDE_O_HISTORICO)
    def test_as_linhas_que_o_banco_devolve_sao_so_as_do_corrente(self, cenario, settings, persona):
        eventos = cenario.eventos("controle")
        usuario = cenario.personas[persona]
        achados: dict[str, set[int]] = {}
        with hoje(*HOJE):
            for estado, preparar in (("aberto", ligar), ("fechado", ligar_com_o_historico_fechado)):
                preparar(settings)
                achados[estado] = set(
                    Solicitacao.objects.filter(va.q_visivel_solicitacao(usuario)).values_list("pk", flat=True)
                )
        assert achados["aberto"] == {e.pk for e in eventos.values()}, "ligada: a regra de antes (tudo)"
        assert achados["fechado"] == corrente(eventos), "desligada: só o corrente"
        assert historico(eventos).isdisjoint(achados["fechado"])


# ---------------------------------------------------------------------------------------------------------------
# Escrita: o predicado único recusa o histórico a todos
# ---------------------------------------------------------------------------------------------------------------


class TestEscritaComAChave:
    @pytest.mark.parametrize("persona", QUEM_PERDE_O_HISTORICO)
    def test_desligada_o_historico_e_so_leitura_para_eles(self, cenario, settings, persona):
        usuario = cenario.personas[persona]
        evento = cenario.evento(usuario, DEZEMBRO, "aprovado")
        ligar_com_o_historico_fechado(settings)
        with hoje(*HOJE):
            assert va.historico_so_leitura(usuario, em(2026, 12, 10, 9)) is True
            assert va.historico_so_leitura(usuario, 2026) is True
            assert va.historico_so_leitura(usuario, em(2027, 3, 10, 9)) is False, "o corrente segue gravável"
            assert va.historico_so_leitura(usuario, None) is False, "ano nulo nunca é histórico"
            assert va.historico_so_leitura_em_lote(usuario)(2026, None) is True
            assert va.historico_so_leitura_em_lote(usuario)(2027, None) is False
            with pytest.raises(ValidationAPIError):
                exigir_data_gravavel(usuario, em(2026, 12, 10, 9))
            with pytest.raises(Http404):
                exigir_evento_gravavel(usuario, evento)

    @pytest.mark.parametrize("persona", QUEM_PERDE_O_HISTORICO)
    def test_ligada_escrevem_como_antes(self, cenario, settings, persona):
        usuario = cenario.personas[persona]
        evento = cenario.evento(usuario, DEZEMBRO, "aprovado")
        ligar(settings)
        with hoje(*HOJE):
            assert va.historico_so_leitura(usuario, em(2026, 12, 10, 9)) is False
            assert va.historico_so_leitura_em_lote(usuario)(2026, None) is False
            exigir_data_gravavel(usuario, em(2026, 12, 10, 9))
            exigir_evento_gravavel(usuario, evento)

    @pytest.mark.parametrize("persona", [*QUEM_PERDE_O_HISTORICO, "coordenadora"])
    def test_a_versao_em_lote_concorda_com_a_unitaria(self, cenario, settings, persona):
        """O teste de paridade do resto da virada vale com a chave desligada: as duas versões não discordam."""
        usuario = cenario.personas[persona]
        referencias = [
            (em(2026, 12, 10, 9), em(2026, 12, 10, 11)),
            (em(2026, 12, 31, 22), em(2027, 1, 1, 2)),
            (em(2027, 3, 10, 9), em(2027, 3, 10, 11)),
            (2025, None),
            (2026, None),
            (2027, None),
            (None, None),
        ]
        for preparar in (ligar, ligar_com_o_historico_fechado):
            preparar(settings)
            with hoje(*HOJE):
                em_lote = va.historico_so_leitura_em_lote(usuario)
                for referencia, fim in referencias:
                    assert em_lote(referencia, fim) is va.historico_so_leitura(usuario, referencia, fim)


# ---------------------------------------------------------------------------------------------------------------
# Impressão de visibilidade (a chave do cache da Grade)
# ---------------------------------------------------------------------------------------------------------------


class TestImpressaoComAChave:
    @pytest.mark.parametrize("persona", QUEM_PERDE_O_HISTORICO)
    def test_desligada_eles_tem_a_impressao_do_usuario_comum(self, cenario, settings, persona):
        ligar_com_o_historico_fechado(settings)
        with hoje(*HOJE):
            assert va.impressao_visibilidade(cenario.personas[persona]) == "corrente:2027:fechado"
            assert va.impressao_visibilidade(cenario.personas[persona]) == va.impressao_visibilidade(
                cenario.personas["coordenadora"]
            )

    @pytest.mark.parametrize("persona", QUEM_PERDE_O_HISTORICO)
    def test_ligada_eles_tem_a_impressao_do_historico(self, cenario, settings, persona):
        ligar(settings)
        with hoje(*HOJE):
            assert va.impressao_visibilidade(cenario.personas[persona]) == "historico:2027:fechado"
            assert va.impressao_visibilidade(cenario.personas["controle"]) == "corrente:2027:fechado"

    @pytest.mark.parametrize("persona", QUEM_PERDE_O_HISTORICO)
    def test_virar_a_chave_muda_a_impressao_deles_e_so_deles(self, cenario, settings, persona):
        quem = cenario.personas[persona]
        outro = cenario.personas["coordenadora"]
        with hoje(*HOJE):
            ligar(settings)
            aberta, outro_aberta = va.impressao_visibilidade(quem), va.impressao_visibilidade(outro)
            fechar_o_historico()
            fechada, outro_fechada = va.impressao_visibilidade(quem), va.impressao_visibilidade(outro)
            gravar_config(historico_liberada=True)
            reaberta = va.impressao_visibilidade(quem)
        assert aberta != fechada, "a chave virada não pode servir a grade guardada para a outra visão"
        assert aberta == reaberta
        assert outro_aberta == outro_fechada, "quem nunca viu o histórico não muda"


# ---------------------------------------------------------------------------------------------------------------
# A API: cada superfície que consulta `ve_historico` ou o `Q`
# ---------------------------------------------------------------------------------------------------------------


class TestListaEDetalheDeEventos:
    @pytest.mark.parametrize("persona", QUEM_PERDE_O_HISTORICO)
    def test_a_lista_so_traz_o_corrente_com_a_chave_desligada(self, cenario, settings, persona):
        eventos = cenario.eventos(persona)
        api = cliente(cenario.personas[persona])
        with hoje(*HOJE):
            ligar(settings)
            antes = ids(api.get("/api/solicitacoes/"))
            ligar_com_o_historico_fechado(settings)
            depois = ids(api.get("/api/solicitacoes/"))
        assert antes == {e.id for e in eventos.values()}, "ligada: a regra de antes"
        assert depois == corrente(eventos)

    @pytest.mark.parametrize("persona", QUEM_PERDE_O_HISTORICO)
    def test_o_detalhe_de_historico_da_o_404_de_um_id_que_nao_existe(self, cenario, settings, persona):
        eventos = cenario.eventos(persona)
        api = cliente(cenario.personas[persona])
        with hoje(*HOJE):
            ligar(settings)
            aberto = api.get(f"/api/solicitacoes/{eventos['dez_aprovado'].id}/")
            ligar_com_o_historico_fechado(settings)
            fechado = api.get(f"/api/solicitacoes/{eventos['dez_aprovado'].id}/")
            nao_existe = api.get(f"/api/solicitacoes/{inexistente()}/")
        assert aberto.status_code == 200
        assert sem_resultado(fechado) == sem_resultado(nao_existe)
        assert fechado.status_code == 404

    @pytest.mark.parametrize("persona", QUEM_PERDE_O_HISTORICO)
    def test_desligado_o_interruptor_a_chave_nao_muda_a_lista(self, cenario, settings, persona):
        eventos = cenario.eventos(persona)
        api = cliente(cenario.personas[persona])
        with hoje(*HOJE):
            desligar(settings)
            fechar_o_historico()
            vistos = ids(api.get("/api/solicitacoes/"))
        assert vistos == {e.id for e in eventos.values()}


@pytest.fixture
def criadora(cenario) -> Any:
    """A coordenadora da gerência `g_a`, com um projeto SUPER dela e a compra do município: cria como hoje."""
    projeto = ProjetoFactory(super=True, gerencia=cenario.g_a)
    liberar_par(cenario.municipio, projeto)
    cenario.projeto_criar = projeto
    return cenario.personas["coordenadora"]


def _corpo_do_evento(cenario: Cenario, autor: Any, criadora: Any, quando) -> dict[str, Any]:
    return {
        "usuario": autor.pk,
        "coordenador": criadora.pk,
        "projeto": cenario.projeto_criar.pk,
        "tipo_evento": TipoEventoFactory(nome="Palestra").pk,
        "coordenador_acompanha": False,
        "municipio": cenario.municipio.pk,
        "inicio": quando[0].isoformat(),
        "fim": quando[1].isoformat(),
        "observacoes": "criado com a chave",
    }


class TestCriarNoHistoricoComAChave:
    @pytest.mark.parametrize("persona", QUEM_PERDE_O_HISTORICO)
    def test_criar_evento_de_historico_e_recusado_com_a_chave_desligada(self, cenario, settings, criadora, persona):
        autor = cenario.personas[persona]
        api = cliente(autor)
        with hoje(*HOJE):
            ligar(settings)
            aberto = api.post("/api/solicitacoes/", _corpo_do_evento(cenario, autor, criadora, DEZEMBRO), format="json")
            Solicitacao.objects.filter(observacoes="criado com a chave").delete()
            ligar_com_o_historico_fechado(settings)
            fechado = api.post(
                "/api/solicitacoes/", _corpo_do_evento(cenario, autor, criadora, DEZEMBRO), format="json"
            )
        assert aberto.status_code == 201, aberto.data
        assert fechado.status_code == 400, fechado.data
        assert fechado.data["code"] == "historico_so_o_dat_grava"
        assert fechado.data["errors"] == {"inicio": ["O histórico está fechado."]}
        assert not Solicitacao.objects.filter(observacoes="criado com a chave").exists()

    @pytest.mark.parametrize("persona", QUEM_PERDE_O_HISTORICO)
    def test_criar_evento_do_corrente_segue_igual(self, cenario, settings, criadora, persona):
        autor = cenario.personas[persona]
        ligar_com_o_historico_fechado(settings)
        with hoje(*HOJE):
            resposta = cliente(autor).post(
                "/api/solicitacoes/", _corpo_do_evento(cenario, autor, criadora, ATUAL), format="json"
            )
        assert resposta.status_code == 201, resposta.data

    @pytest.mark.parametrize("persona", QUEM_PERDE_O_HISTORICO)
    def test_levar_a_data_do_corrente_para_o_historico_e_recusado(self, cenario, settings, criadora, persona):
        evento = cenario.evento(criadora, ATUAL, "pendente", cenario.projeto_a)
        ligar_com_o_historico_fechado(settings)
        with hoje(*HOJE):
            resposta = cliente(cenario.personas[persona]).patch(
                f"/api/solicitacoes/{evento.id}/",
                {"inicio": DEZEMBRO[0].isoformat(), "fim": DEZEMBRO[1].isoformat()},
                format="json",
            )
        assert resposta.status_code == 400, resposta.data
        assert resposta.data["code"] == "historico_so_o_dat_grava"
        evento.refresh_from_db()
        assert evento.inicio == ATUAL[0]

    @pytest.mark.parametrize("persona", QUEM_PERDE_O_HISTORICO)
    @pytest.mark.parametrize(
        ("url", "modelo", "corpo", "campo"),
        [
            (
                URL_BLOQUEIOS,
                AvailabilityBlock,
                Agenda.corpo_do_bloqueio(em(2026, 12, 10, 14), em(2026, 12, 10, 15)),
                "inicio",
            ),
            (
                URL_DESLOCAMENTOS,
                Deslocamento,
                Agenda.corpo_do_deslocamento(date(2026, 12, 10), date(2026, 12, 10)),
                "start_date",
            ),
        ],
        ids=["bloqueio", "deslocamento"],
    )
    def test_criar_bloqueio_ou_deslocamento_de_historico_e_recusado(self, settings, persona, url, modelo, corpo, campo):
        autor = Agenda().personas[persona]
        api = cliente(autor)
        with hoje(*HOJE):
            ligar(settings)
            aberto = api.post(url, corpo, format="json")
            modelo.objects.all().delete()
            ligar_com_o_historico_fechado(settings)
            fechado = api.post(url, corpo, format="json")
        assert aberto.status_code == 201, aberto.data
        assert fechado.status_code == 400, fechado.data
        assert fechado.data["code"] == "historico_so_o_dat_grava"
        assert fechado.data["errors"] == {campo: ["O histórico está fechado."]}
        assert not modelo.objects.exists()


class TestBloqueiosEDeslocamentosComAChave:
    @pytest.mark.parametrize("persona", QUEM_PERDE_O_HISTORICO)
    @pytest.mark.parametrize(
        ("url", "guardados", "historicos", "correntes"),
        [
            (URL_BLOQUEIOS, "bloqueios", BLOQUEIOS_DE_HISTORICO, BLOQUEIOS_CORRENTES),
            (URL_DESLOCAMENTOS, "deslocamentos", DESLOCAMENTOS_DE_HISTORICO, DESLOCAMENTOS_CORRENTES),
        ],
        ids=["bloqueio", "deslocamento"],
    )
    def test_a_lista_e_o_detalhe_so_trazem_o_corrente(self, settings, persona, url, guardados, historicos, correntes):
        agenda = Agenda().tudo()
        registros = getattr(agenda, guardados)
        api = cliente(agenda.personas[persona])
        with hoje(*HOJE):
            ligar(settings)
            aberto = ids(api.get(url))
            ligar_com_o_historico_fechado(settings)
            fechado = ids(api.get(url))
            detalhe = api.get(f"{url}{registros[historicos[0]].pk}/")
            nao_existe = api.get(f"{url}{id_inexistente(type(registros[historicos[0]]))}/")
        assert aberto == {r.pk for r in registros.values()}, "ligada: a regra de antes"
        assert fechado == {registros[n].pk for n in correntes}
        assert sem_resultado(detalhe) == sem_resultado(nao_existe)


class TestChoqueDeAgendaComAChave:
    @pytest.mark.parametrize("persona", QUEM_PERDE_O_HISTORICO)
    def test_o_evento_de_historico_barra_mas_nao_e_citado(self, cenario, settings, persona):
        """O choque lê todos os anos e continua barrando; a resposta mascara o evento que a pessoa não vê.

        Ajustes A (R1 e N1 do #2501): com a chave desligada a janela de dezembro é de histórico e leva o 400 da escrita (nem o
        DAT a consulta); o choque mascarado vale para a janela de janeiro, que bate num evento de histórico que ocupa janeiro.
        """
        eventos = cenario.eventos("controle")
        evento = eventos["dez_aprovado"]
        formador = cenario.personas["formador"]
        Participation.objects.create(solicitacao=evento, usuario=formador, role="FORMADOR")
        longo = cenario.evento(
            cenario.autor, (em(2026, 12, 28, 9), em(2027, 1, 5, 18)), "aprovado", cenario.projeto_super
        )
        Participation.objects.create(solicitacao=longo, usuario=formador, role="FORMADOR")
        api = cliente(cenario.personas[persona])
        corpo = {"usuarios_ids": [formador.id], "inicio": DEZEMBRO[0].isoformat(), "fim": DEZEMBRO[1].isoformat()}
        janeiro = {
            "usuarios_ids": [formador.id],
            "inicio": em(2027, 1, 2, 10).isoformat(),
            "fim": em(2027, 1, 2, 12).isoformat(),
        }
        with hoje(*HOJE):
            ligar(settings)
            aberta = api.post("/api/availability/check-many/", corpo, format="json")
            ligar_com_o_historico_fechado(settings)
            fechada_dezembro = api.post("/api/availability/check-many/", corpo, format="json")
            fechada = api.post("/api/availability/check-many/", janeiro, format="json")
        assert f"#{evento.id}" in str(aberta.data), "ligada: o detalhe de antes"
        assert fechada_dezembro.status_code == 400 and fechada_dezembro.data["code"] == "historico_so_o_dat_grava"
        resultado = fechada.data["results"][0]
        assert resultado["ok"] is False, "o evento de histórico continua barrando a agenda"
        assert resultado["conflicts"]
        for conflito in resultado["conflicts"]:
            assert f"#{longo.id}" not in str(conflito)
            assert conflito.get("ref_id") is None
            assert cenario.municipio.nome not in str(conflito)


class TestIdExcluidoDoChoqueComAChave:
    @pytest.mark.parametrize("persona", QUEM_PERDE_O_HISTORICO)
    def test_o_id_de_historico_nao_tira_o_evento_do_choque_com_a_chave_desligada(self, cenario, settings, persona):
        """`sem_evento_de_historico` (o terceiro chamador direto de `ve_historico`): o id de um evento que a pessoa não vê é
        ignorado, senão o `ok` do choque viraria um oráculo de ids."""
        usuario = cenario.personas[persona]
        evento = cenario.eventos("controle")["dez_aprovado"]
        with hoje(*HOJE):
            ligar(settings)
            assert sem_evento_de_historico(usuario, evento.id) == evento.id, "ligada: a regra de antes"
            ligar_com_o_historico_fechado(settings)
            assert sem_evento_de_historico(usuario, evento.id) is None
            assert sem_evento_de_historico(usuario, None) is None


class TestTrilhaDeAuditoriaComAChave:
    @pytest.mark.parametrize("persona", QUEM_PERDE_O_HISTORICO)
    def test_a_linha_do_evento_de_historico_some_com_a_chave_desligada(self, cenario, settings, persona):
        eventos = cenario.eventos("controle")
        dat = cenario.personas["dat"]
        do_historico = AuditLog.objects.create(
            usuario=dat,
            action=AuditLog.Action.APPROVE,
            model_name="Solicitacao",
            details={"solicitacao_id": eventos["dez_pendente"].id, "justificativa": "so-o-historico-le"},
        )
        do_corrente = AuditLog.objects.create(
            usuario=dat,
            action=AuditLog.Action.APPROVE,
            model_name="Solicitacao",
            details={"solicitacao_id": eventos["atual_pendente"].id},
        )
        api = cliente(cenario.personas[persona])
        with hoje(*HOJE):
            ligar(settings)
            aberta = ids(api.get("/api/audit-logs/", {"page_size": 500}))
            ligar_com_o_historico_fechado(settings)
            fechada = ids(api.get("/api/audit-logs/", {"page_size": 500}))
        assert {do_historico.id, do_corrente.id} <= aberta, "ligada: a trilha inteira, como antes"
        assert do_historico.id not in fechada
        assert do_corrente.id in fechada


class TestSoOBancoLigaAChave:
    @pytest.mark.parametrize("persona", QUEM_PERDE_O_HISTORICO)
    def test_a_api_de_configuracao_nao_liga_a_chave(self, cenario, settings, persona):
        """`PUT /api/config/` é do DAT (`manage_admin_registries`) e só grava as quatro chaves da tela: a `virada_de_ano`,
        e por isso a chave de reserva, não está entre elas. Quem tem a capacidade não reabre o histórico por ali."""
        settings.VIRADA_DE_ANO_ATIVA = True
        fechar_o_historico()
        usuario = cenario.personas[persona]
        resposta = cliente(usuario).put(
            "/api/config/",
            {"historico_liberada": True, "ativo": True, "virada_de_ano": {"historico_liberada": True}},
            format="json",
        )
        assert resposta.status_code == 200, resposta.data
        assert Config.objects.get(key="virada_de_ano").value["historico_liberada"] is False
        assert va.ve_historico(usuario) is False
