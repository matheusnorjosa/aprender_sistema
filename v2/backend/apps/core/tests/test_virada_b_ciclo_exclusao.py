"""
Virada de ano, ajustes B (itens 11, 12 e 13b da rodada 2 do #2507): apagar o ciclo e a ação interna por um serviço só.

- A API (`CicloAcoesViewSet.perform_destroy`) e o admin do Django (`CicloAcoesAdmin` e `AcaoInstanciaAdmin`, `delete_model` e
  `delete_queryset`) apagam pelo mesmo serviço (`services/acoes_internas_exclusao.py`): o aviso do ciclo (ou da ação) de HISTÓRICO sai junto,
  e apagar o ciclo grava UMA linha de auditoria (quem, qual ciclo, quantas ações e quantos avisos).
- O ciclo do corrente, ou com o interruptor desligado, segue como a `main`: o aviso fica sem ação (`SET_NULL`). A linha de auditoria,
  que é rastro e não regra, é gravada nos dois casos.
- A linha de auditoria passa pelo filtro de ano da trilha: a de um ciclo de histórico só aparece a quem vê o histórico (hoje, ninguém: a chave
  de reserva desligada); a de um ciclo do corrente aparece ao Controle.
- Dois ciclos do MESMO ano: apagar um não apaga os avisos do outro (o filtro é por ciclo, nunca por ano).

Hoje, nos testes, é 15/02/2027 (corte padrão 01/02): 2025 e 2026 são histórico.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportCallIssue=false, reportOptionalMemberAccess=false, reportIndexIssue=false

from __future__ import annotations

from unittest import mock

from django.core.cache import cache
from django.test import Client

import pytest

from apps.core.models import AcaoInstancia, AuditLog, CicloAcoes, NotificacaoInterna
from apps.core.tests.virada_5b_apoio import URL_AUDITORIA, URL_CICLOS, MundoDasAcoes, Pessoas, cliente, ids, pessoas
from apps.core.tests.virada_apoio import abrir_o_historico, fechar_o_historico, hoje

pytestmark = pytest.mark.django_db

ADMIN_CICLOS = "/admin/core/cicloacoes/"
ADMIN_ACOES = "/admin/core/acaoinstancia/"


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture(autouse=True)
def _relogio():
    with hoje(2027, 2, 15):
        yield


@pytest.fixture
def gente() -> Pessoas:
    return pessoas()


@pytest.fixture
def mundo(gente) -> MundoDasAcoes:
    return MundoDasAcoes(gente.superusuario, gente.acoes)


@pytest.fixture(params=["fechada", "aberta"])
def ligada(request, settings):
    """O interruptor ligado nos dois estados da chave de reserva."""
    settings.VIRADA_DE_ANO_ATIVA = True
    (fechar_o_historico if request.param == "fechada" else abrir_o_historico)()
    return request.param


@pytest.fixture
def aberta(settings):
    settings.VIRADA_DE_ANO_ATIVA = True
    abrir_o_historico()


@pytest.fixture(params=["mestre_desligado", "campo_ativo_desligado"])
def desligada(request, settings):
    if request.param == "campo_ativo_desligado":
        from apps.core.tests.virada_apoio import gravar_config

        settings.VIRADA_DE_ANO_ATIVA = True
        gravar_config(ativo=False)
    return request.param


def _avisos_do_ciclo(ciclo: CicloAcoes):
    return NotificacaoInterna.objects.filter(titulo=f"Aviso {ciclo.ano}")


def _linhas_de_exclusao() -> list[AuditLog]:
    return list(AuditLog.objects.filter(model_name="CicloAcoes", action=AuditLog.Action.DELETE).order_by("id"))


def _segundo_ciclo_de(
    mundo: MundoDasAcoes, gente: Pessoas, ano: int
) -> tuple[CicloAcoes, AcaoInstancia, NotificacaoInterna]:
    """Outro ciclo do MESMO ano (o semestre que o mundo não tem), com uma ação e um aviso."""
    ciclo = CicloAcoes.objects.create(
        projeto=mundo.projeto, municipio=mundo.municipio, semestre="2S", ano=ano, created_by=gente.superusuario
    )
    acao = AcaoInstancia.objects.create(ciclo=ciclo, template=mundo.template, ordem=901, estado="EM_ANDAMENTO")
    aviso = NotificacaoInterna.objects.create(
        destinatario=gente.acoes,
        acao_instancia=acao,
        titulo=f"Aviso 2S {ano}",
        mensagem="Mensagem",
        tipo="LEMBRETE",
        nivel="RESPONSAVEL",
        fase_disparo="D0",
    )
    return ciclo, acao, aviso


# ---------------------------------------------------------------------------------------------------------------
# A linha de auditoria da exclusão do ciclo (item 11)
# ---------------------------------------------------------------------------------------------------------------


def test_apagar_ciclo_de_historico_pela_api_grava_uma_linha_com_o_que_saiu(aberta, gente, mundo):
    ciclo = mundo.ciclos[2025]
    resposta = cliente(gente.acoes_e_dat).delete(f"{URL_CICLOS}{ciclo.pk}/")
    assert resposta.status_code == 204, resposta.content
    (linha,) = _linhas_de_exclusao()
    assert linha.usuario_id == gente.acoes_e_dat.pk
    assert linha.details == {
        "ciclo_id": ciclo.pk,
        "projeto_id": mundo.projeto.pk,
        "municipio_id": mundo.municipio.pk,
        "semestre": "1S",
        "ano": 2025,
        "via": "api",
        "acoes_removidas": 1,
        "avisos_removidos": 1,
    }
    assert linha.created_at is not None, "a data da linha é o `quando`"


def test_apagar_ciclo_do_corrente_pela_api_grava_a_linha_e_deixa_o_aviso_sem_acao(ligada, gente, mundo):
    ciclo = mundo.ciclos[2027]
    assert cliente(gente.superusuario).delete(f"{URL_CICLOS}{ciclo.pk}/").status_code == 204
    (linha,) = _linhas_de_exclusao()
    assert linha.details["ano"] == 2027
    assert (linha.details["acoes_removidas"], linha.details["avisos_removidos"]) == (1, 0)
    assert _avisos_do_ciclo(ciclo).get().acao_instancia_id is None, "como a main: o aviso do corrente fica sem ação"


def test_desligado_apagar_o_ciclo_deixa_o_aviso_sem_acao_como_a_main_e_grava_a_linha(desligada, gente, mundo):
    ciclo = mundo.ciclos[2025]
    assert cliente(gente.superusuario).delete(f"{URL_CICLOS}{ciclo.pk}/").status_code == 204
    assert _avisos_do_ciclo(ciclo).get().acao_instancia_id is None
    (linha,) = _linhas_de_exclusao()
    assert (linha.details["acoes_removidas"], linha.details["avisos_removidos"]) == (1, 0)


def test_a_linha_nova_so_aparece_na_trilha_a_quem_ve_o_historico(settings, gente, mundo):
    """Ciclo de histórico apagado: com a chave ligada só o DAT (e o superusuário) leem a linha; com a chave desligada, ninguém. A do
    ciclo do corrente aparece ao Controle nos dois estados."""
    settings.VIRADA_DE_ANO_ATIVA = True
    abrir_o_historico()
    api = cliente(gente.acoes_e_dat)
    assert api.delete(f"{URL_CICLOS}{mundo.ciclos[2025].pk}/").status_code == 204
    assert api.delete(f"{URL_CICLOS}{mundo.ciclos[2027].pk}/").status_code == 204
    historico, corrente = _linhas_de_exclusao()

    def lidas(persona) -> set[int]:
        return ids(cliente(persona).get(URL_AUDITORIA, {"page_size": 100, "model_name": "CicloAcoes"}))

    assert lidas(gente.acoes_e_dat) == {historico.pk, corrente.pk}
    assert lidas(gente.superusuario) == {historico.pk, corrente.pk}
    assert lidas(gente.acoes) == {corrente.pk}, "o Controle não lê a linha do histórico"
    fechar_o_historico()
    for persona in (gente.acoes_e_dat, gente.superusuario, gente.acoes):
        assert lidas(persona) == {corrente.pk}, "chave desligada: ninguém lê o histórico, nem o DAT"


def test_a_exclusao_que_falha_nao_deixa_aviso_apagado_nem_linha(aberta, gente, mundo):
    ciclo = mundo.ciclos[2025]
    with mock.patch.object(CicloAcoes, "delete", side_effect=RuntimeError("falhou")):
        with pytest.raises(RuntimeError):
            from apps.core.services.acoes_internas_exclusao import apagar_ciclo

            apagar_ciclo(ciclo, ator=gente.superusuario)
    assert not _linhas_de_exclusao()
    assert _avisos_do_ciclo(ciclo).get().acao_instancia_id == mundo.acoes[2025].pk


# ---------------------------------------------------------------------------------------------------------------
# Os avisos do ciclo de histórico saem junto, e só os dele (13b)
# ---------------------------------------------------------------------------------------------------------------


def test_dois_ciclos_do_mesmo_ano_apagar_um_nao_apaga_os_avisos_do_outro(aberta, gente, mundo):
    outro, _acao, aviso_do_outro = _segundo_ciclo_de(mundo, gente, 2025)
    assert cliente(gente.acoes_e_dat).delete(f"{URL_CICLOS}{mundo.ciclos[2025].pk}/").status_code == 204
    assert not _avisos_do_ciclo(mundo.ciclos[2025]).exists(), "os avisos do ciclo apagado saíram"
    aviso_do_outro.refresh_from_db()
    assert aviso_do_outro.acao_instancia_id is not None, "o ciclo de 2S do mesmo ano segue com o aviso e a ação"
    (linha,) = _linhas_de_exclusao()
    assert linha.details["avisos_removidos"] == 1
    assert CicloAcoes.objects.filter(pk=outro.pk).exists()


# ---------------------------------------------------------------------------------------------------------------
# O admin do Django passa pelo mesmo serviço (item 12)
# ---------------------------------------------------------------------------------------------------------------


@pytest.fixture
def admin(gente):
    cliente_do_admin = Client()
    cliente_do_admin.force_login(gente.superusuario)
    gente.superusuario.is_staff = True
    gente.superusuario.save(update_fields=["is_staff"])
    return cliente_do_admin


def test_apagar_o_ciclo_de_historico_no_admin_apaga_os_avisos_e_grava_a_linha(ligada, gente, mundo, admin):
    ciclo = mundo.ciclos[2025]
    resposta = admin.post(f"{ADMIN_CICLOS}{ciclo.pk}/delete/", {"post": "yes"})
    assert resposta.status_code == 302, resposta.content[:300]
    assert not CicloAcoes.objects.filter(pk=ciclo.pk).exists()
    assert not _avisos_do_ciclo(ciclo).exists(), "o admin deixava o aviso órfão na caixa"
    (linha,) = _linhas_de_exclusao()
    assert linha.details["via"] == "django_admin"
    assert linha.usuario_id == gente.superusuario.pk
    assert (linha.details["acoes_removidas"], linha.details["avisos_removidos"]) == (1, 1)


def test_apagar_o_ciclo_do_corrente_no_admin_segue_como_a_main_e_grava_a_linha(ligada, gente, mundo, admin):
    ciclo = mundo.ciclos[2027]
    assert admin.post(f"{ADMIN_CICLOS}{ciclo.pk}/delete/", {"post": "yes"}).status_code == 302
    assert _avisos_do_ciclo(ciclo).get().acao_instancia_id is None
    (linha,) = _linhas_de_exclusao()
    assert linha.details["avisos_removidos"] == 0


def test_apagar_o_ciclo_no_admin_desligado_deixa_o_aviso_sem_acao(desligada, gente, mundo, admin):
    ciclo = mundo.ciclos[2025]
    assert admin.post(f"{ADMIN_CICLOS}{ciclo.pk}/delete/", {"post": "yes"}).status_code == 302
    assert _avisos_do_ciclo(ciclo).get().acao_instancia_id is None


def test_apagar_varios_ciclos_no_admin_grava_uma_linha_por_ciclo_e_limpa_so_os_de_historico(
    ligada, gente, mundo, admin
):
    resposta = admin.post(
        ADMIN_CICLOS,
        {
            "action": "delete_selected",
            "_selected_action": [mundo.ciclos[2025].pk, mundo.ciclos[2026].pk, mundo.ciclos[2027].pk],
            "post": "yes",
        },
    )
    assert resposta.status_code == 302, resposta.content[:300]
    linhas = _linhas_de_exclusao()
    assert sorted(linha.details["ano"] for linha in linhas) == [2025, 2026, 2027]
    assert not _avisos_do_ciclo(mundo.ciclos[2025]).exists()
    assert not _avisos_do_ciclo(mundo.ciclos[2026]).exists()
    assert _avisos_do_ciclo(mundo.ciclos[2027]).get().acao_instancia_id is None
    assert (
        _avisos_do_ciclo(mundo.ciclos[2028]).get().acao_instancia_id == mundo.acoes[2028].pk
    ), "o ciclo não selecionado fica"


def test_apagar_a_acao_de_historico_no_admin_apaga_os_avisos_dela(ligada, gente, mundo, admin):
    acao = mundo.acoes[2025]
    assert admin.post(f"{ADMIN_ACOES}{acao.pk}/delete/", {"post": "yes"}).status_code == 302
    assert not AcaoInstancia.objects.filter(pk=acao.pk).exists()
    assert not _avisos_do_ciclo(mundo.ciclos[2025]).exists()
    assert CicloAcoes.objects.filter(pk=mundo.ciclos[2025].pk).exists(), "o ciclo continua"


def test_apagar_a_acao_do_corrente_no_admin_deixa_o_aviso_sem_acao(ligada, gente, mundo, admin):
    acao = mundo.acoes[2027]
    assert admin.post(f"{ADMIN_ACOES}{acao.pk}/delete/", {"post": "yes"}).status_code == 302
    assert _avisos_do_ciclo(mundo.ciclos[2027]).get().acao_instancia_id is None


def test_apagar_varias_acoes_no_admin_limpa_so_os_avisos_das_de_historico(ligada, gente, mundo, admin):
    ctx = {
        "action": "delete_selected",
        "_selected_action": [mundo.acoes[2026].pk, mundo.acoes[2028].pk],
        "post": "yes",
    }
    assert admin.post(ADMIN_ACOES, ctx).status_code == 302
    assert not _avisos_do_ciclo(mundo.ciclos[2026]).exists()
    assert _avisos_do_ciclo(mundo.ciclos[2028]).get().acao_instancia_id is None


def test_dois_ciclos_do_mesmo_ano_no_admin_apagar_um_nao_apaga_os_avisos_do_outro(aberta, gente, mundo, admin):
    outro, _acao, aviso_do_outro = _segundo_ciclo_de(mundo, gente, 2025)
    assert admin.post(f"{ADMIN_CICLOS}{mundo.ciclos[2025].pk}/delete/", {"post": "yes"}).status_code == 302
    aviso_do_outro.refresh_from_db()
    assert aviso_do_outro.acao_instancia_id is not None
    assert CicloAcoes.objects.filter(pk=outro.pk).exists()
