"""
ICA-3a (18/12/2026), a carteira nova: quem abre.

Toda rota exige `manage_ica_pesos` (`CanManageIcaPesos`): o superusuário e a SPE (vínculo EQUIPE ou GERENTE vigente
na gerência `SPE` ativa, com `access_integra`). Não é `access_ica`: as 5 gerentes da Superintendência e a Diretoria
abrem o ICA, e o recorte por pessoa só existe no ICA-13. Nenhum grupo dá acesso. Ninguém ganha poder com este PR: não
há policy nem capacidade nova (`test_rbac_policies_contract.py` segue igual).
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportUnusedFunction=false, reportOptionalMemberAccess=false, reportUnknownLambdaType=false, reportCallIssue=false

from __future__ import annotations

from datetime import timedelta
from typing import Any

from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

import pytest

from apps.core.models import AuditLog, CarteiraVinculo, Gerencia, Usuario
from apps.core.rbac.policies import user_has_policy
from apps.core.tests.factories import (
    CarteiraVinculoFactory,
    MunicipioFactory,
    ProjetoFactory,
    UsuarioFactory,
    com_pacote_da_diretoria,
    com_pacote_do_controle,
    com_pacote_do_dat,
    com_papel,
    com_perfil,
)

pytestmark = pytest.mark.django_db

URL = "/api/integra/ica/carteira/"
PESOS = "manage_ica_pesos"


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


# ----------------------------------------------------------------------------
# Atores
# ----------------------------------------------------------------------------


def _com_vinculo(nome: str, papel: str, perfil: str = Gerencia.Perfil.PADRAO, **vinculo: Any) -> Usuario:
    usuario = UsuarioFactory()
    gerencia, _ = Gerencia.objects.get_or_create(nome=nome, defaults={"nome_setor": nome.title()})
    com_perfil(gerencia, perfil)
    if papel == "APOIO":
        supervisor = UsuarioFactory()
        com_papel(supervisor, "COORDENADOR", gerencia)
        vinculo["coordenador_supervisor"] = supervisor
    com_papel(usuario, papel, gerencia, **vinculo)
    return usuario


def _spe(papel: str = "EQUIPE", **vinculo: Any) -> Usuario:
    return _com_vinculo("SPE", papel, Gerencia.Perfil.SPE, **vinculo)


def _spe_encerrada() -> Usuario:
    ontem = timezone.localdate() - timedelta(days=1)
    return _spe(valid_from=ontem - timedelta(days=30), valid_to=ontem)


def _spe_comeca_amanha() -> Usuario:
    return _spe(valid_from=timezone.localdate() + timedelta(days=1))


def _spe_com_gerencia_inativa() -> Usuario:
    usuario = _spe()
    Gerencia.objects.filter(nome="SPE").update(ativo=False)
    cache.clear()
    return usuario


def _gerente_da_superintendencia() -> Usuario:
    """Abre o ICA (`access_ica`), mas não é a SPE: prova que a trava não é a do ICA."""
    return _com_vinculo("SUPERINTENDENCIA", "GERENTE")


def _com_pacote(pacote) -> Usuario:
    usuario = UsuarioFactory()
    pacote(usuario)
    return usuario


ESCREVEM = {
    "superusuario": lambda: UsuarioFactory(superuser=True),
    "spe_equipe": _spe,
    "spe_gerente": lambda: _spe("GERENTE"),
}
SEM_ACESSO = {
    "gerente_da_superintendencia": _gerente_da_superintendencia,
    "equipe_da_superintendencia": lambda: _com_vinculo("SUPERINTENDENCIA", "EQUIPE"),
    "coordenador_da_superintendencia": lambda: _com_vinculo("SUPERINTENDENCIA", "COORDENADOR"),
    "diretoria_equipe": lambda: _com_vinculo("DIRETORIA", "EQUIPE", Gerencia.Perfil.DIRETORIA),
    "diretoria_gerente": lambda: _com_vinculo("DIRETORIA", "GERENTE", Gerencia.Perfil.DIRETORIA),
    "spe_formador": lambda: _spe("FORMADOR"),
    "spe_coordenador": lambda: _spe("COORDENADOR"),
    "spe_apoio": lambda: _spe("APOIO"),
    "spe_vinculo_encerrado": _spe_encerrada,
    "spe_comeca_amanha": _spe_comeca_amanha,
    "spe_gerencia_inativa": _spe_com_gerencia_inativa,
    "grupo_spe_sem_vinculo": lambda: UsuarioFactory(groups=["SPE"], groups__vinculo=False),
    "grupo_diretoria_sem_vinculo": lambda: UsuarioFactory(groups=["Diretoria"], groups__vinculo=False),
    "gerente_de_outra_gerencia": lambda: _com_vinculo("GERENCIA 2", "GERENTE"),
    "coordenador_de_outra_gerencia": lambda: _com_vinculo("GERENCIA 2", "COORDENADOR"),
    # Quem abre o Plano Anual (DAT e Controle) não ganha a carteira.
    "dat": lambda: _com_pacote(com_pacote_do_dat),
    "controle": lambda: _com_pacote(com_pacote_do_controle),
    "diretoria_pelo_pacote": lambda: _com_pacote(com_pacote_da_diretoria),
    "sem_vinculo": lambda: UsuarioFactory(),
}


def _cliente(usuario: Usuario | None) -> APIClient:
    client = APIClient()
    if usuario is not None:
        client.force_authenticate(user=usuario)
    return client


# ----------------------------------------------------------------------------
# Rotas
# ----------------------------------------------------------------------------


@pytest.fixture
def vinculo() -> CarteiraVinculo:
    return CarteiraVinculoFactory()


def _corpo_de_criacao(vinculo: CarteiraVinculo) -> dict[str, Any]:
    return {
        "coordenador": UsuarioFactory().pk,
        "municipio": MunicipioFactory().pk,
        "projeto": ProjetoFactory().pk,
    }


ROTAS = (
    ("get", lambda v: URL, lambda v: None, 200),
    ("post", lambda v: URL, _corpo_de_criacao, 201),
    ("post", lambda v: f"{URL}{v.pk}/encerrar/", lambda v: {}, 200),
    ("post", lambda v: f"{URL}{v.pk}/anular/", lambda v: {}, 200),
)


def _estado() -> tuple[Any, ...]:
    return (
        list(
            CarteiraVinculo.objects.order_by("pk").values_list(
                "pk", "valid_to", "encerrado_por_id", "anulado_em", "anulado_por_id"
            )
        ),
        AuditLog.objects.count(),
    )


def _chamar(cliente: APIClient, rota: int, vinculo: CarteiraVinculo) -> Any:
    metodo, url, corpo, _ = ROTAS[rota]
    argumentos = {} if corpo(vinculo) is None else {"data": corpo(vinculo), "format": "json"}
    return getattr(cliente, metodo)(url(vinculo), **argumentos)


@pytest.mark.parametrize("ator", ESCREVEM)
@pytest.mark.parametrize("rota", range(len(ROTAS)))
def test_quem_pode_gerir_o_ica_le_e_escreve(ator: str, rota: int, vinculo):
    resposta = _chamar(_cliente(ESCREVEM[ator]()), rota, vinculo)

    assert resposta.status_code == ROTAS[rota][3], resposta.content


@pytest.mark.parametrize("ator", SEM_ACESSO)
@pytest.mark.parametrize("rota", range(len(ROTAS)))
def test_sem_acesso_recebe_403_e_nada_muda(ator: str, rota: int, vinculo):
    cliente = _cliente(SEM_ACESSO[ator]())
    antes = _estado()

    resposta = _chamar(cliente, rota, vinculo)

    assert resposta.status_code == 403
    assert _estado() == antes  # nem escrita, nem registro de leitura


@pytest.mark.parametrize("rota", range(len(ROTAS)))
def test_anonimo_recebe_403_e_nada_muda(rota: int, vinculo):
    antes = _estado()

    resposta = _chamar(_cliente(None), rota, vinculo)

    assert resposta.status_code == 403
    assert "no-store" in resposta["Cache-Control"]  # a recusa também não fica guardada
    assert _estado() == antes


@pytest.mark.parametrize("ator", ["gerente_da_superintendencia", "diretoria_equipe"])
def test_quem_abre_o_ica_nao_abre_a_carteira(ator: str):
    """`access_ica` abre o ICA para a gerente da Superintendência e a Diretoria; `manage_ica_pesos`, não."""
    usuario = SEM_ACESSO[ator]()

    assert user_has_policy(usuario, "access_ica") is True
    assert user_has_policy(usuario, PESOS) is False


@pytest.mark.usefixtures("modo_uniao")
@pytest.mark.parametrize("grupo", ["SPE", "Diretoria", "Superintendência"])
def test_grupo_nao_da_acesso_nem_no_modo_uniao(grupo: str):
    """Na volta de emergência o grupo soma capacidade, mas o vínculo continua sendo o que abre a carteira."""
    usuario = UsuarioFactory(groups=[grupo], groups__vinculo=False)

    assert _cliente(usuario).get(URL).status_code == 403


@pytest.mark.parametrize(
    ("metodo", "caminho"),
    [("put", ""), ("patch", ""), ("delete", ""), ("put", "{id}/"), ("patch", "{id}/"), ("delete", "{id}/")],
)
def test_nao_ha_put_patch_nem_delete(metodo: str, caminho: str, vinculo):
    """Na lista é 405; no detalhe a rota nem existe (404). Em nenhum dos dois o vínculo muda."""
    antes = _estado()

    resposta = getattr(_cliente(ESCREVEM["superusuario"]()), metodo)(
        URL + caminho.format(id=vinculo.pk), {"valid_to": "2030-01-01"}, format="json"
    )

    assert resposta.status_code == (405 if caminho == "" else 404)
    assert _estado() == antes


@pytest.mark.parametrize("ator", ["gerente_da_superintendencia", "dat", "sem_vinculo"])
@pytest.mark.parametrize("metodo", ["put", "patch", "delete"])
def test_put_patch_e_delete_de_quem_nao_tem_a_policy_nao_mudam_nada(ator: str, metodo: str, vinculo):
    """Na lista a permissão vem antes do método (403); no detalhe não há rota (404)."""
    cliente = _cliente(SEM_ACESSO[ator]())
    antes = _estado()

    for url, esperado in ((URL, 403), (f"{URL}{vinculo.pk}/", 404)):
        resposta = getattr(cliente, metodo)(url, {"valid_to": "2030-01-01"}, format="json")
        assert resposta.status_code == esperado
    assert _estado() == antes


@pytest.mark.parametrize("acao", ["encerrar", "anular"])
def test_encerrar_e_anular_so_aceitam_post(acao: str, vinculo):
    cliente = _cliente(ESCREVEM["superusuario"]())

    assert cliente.get(f"{URL}{vinculo.pk}/{acao}/").status_code == 405
    assert cliente.patch(f"{URL}{vinculo.pk}/{acao}/", {}, format="json").status_code == 405
    assert CarteiraVinculo.objects.filter(pk=vinculo.pk, valid_to=None, anulado_em=None).exists()


def test_a_carteira_nao_muda_quem_abre_o_plano_anual():
    """O Plano Anual segue só do DAT e do Controle: a SPE, que digita a carteira, continua sem ele."""
    spe = _cliente(_spe())

    assert spe.get(URL).status_code == 200
    assert spe.get("/api/dat/plano-formacoes/").status_code == 403
    dat = _cliente(_com_pacote(com_pacote_do_dat))
    assert dat.get("/api/dat/plano-formacoes/").status_code == 200  # controle positivo: a rota abre para ele
    assert dat.get(URL).status_code == 403


def test_nenhuma_policy_nova_a_carteira_usa_a_dos_pesos():
    from apps.core.views.ica_carteira import CarteiraViewSet

    assert [classe.policy for classe in CarteiraViewSet.permission_classes] == [PESOS]


# ----------------------------------------------------------------------------
# A trilha de auditoria não entrega a carteira a quem só lê o AuditLog
# ----------------------------------------------------------------------------


def _escrever_e_ler_a_carteira() -> None:
    """Cria, lê, encerra e anula pela API, como a SPE: deixa os quatro tipos de registro na trilha."""
    cliente = _cliente(_spe())
    corpo = _corpo_de_criacao(CarteiraVinculo())
    criado = cliente.post(URL, corpo, format="json").json()
    cliente.get(URL)
    cliente.post(f"{URL}{criado['id']}/encerrar/", {}, format="json")
    cliente.post(f"{URL}{criado['id']}/anular/", {}, format="json")


def _detalhes_na_api_de_auditoria(usuario: Usuario) -> list[dict[str, Any]]:
    resposta = _cliente(usuario).get("/api/audit-logs/", {"model_name": "CarteiraVinculo"})
    assert resposta.status_code == 200, resposta.content
    return [linha["details"] for linha in resposta.json()["results"]]


@pytest.mark.parametrize("pacote", [com_pacote_do_dat, com_pacote_do_controle], ids=["dat", "controle"])
def test_dat_e_controle_veem_no_auditlog_so_o_id_e_a_contagem(pacote):
    _escrever_e_ler_a_carteira()

    detalhes = _detalhes_na_api_de_auditoria(_com_pacote(pacote))

    assert len(detalhes) == 4
    chaves = {chave for d in detalhes for chave in d}
    assert chaves <= {"vinculo_id", "campos", "rota", "data", "quantidade"}
    assert {d.get("quantidade") for d in detalhes if "rota" in d} == {1}  # a leitura guarda quantos, não quais


def test_o_superusuario_continua_vendo_a_trilha_inteira_no_auditlog():
    _escrever_e_ler_a_carteira()

    detalhes = _detalhes_na_api_de_auditoria(UsuarioFactory(superuser=True))

    criacao = next(d for d in detalhes if "coordenador" in d)
    assert {"municipio_id", "projeto_id", "valid_from", "valid_to", "co_lideranca"} <= set(criacao)
    assert any("antes" in d and "depois" in d for d in detalhes)
