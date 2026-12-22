"""
Relacionamento (1ª entrega, 16/12/2026): quem lê e quem escreve.

- Escreve: o superusuário e quem tem `create_demanda_municipio`, capacidade que nasce sem grupo e fora de todo
  pacote de perfil (quem a liga à função de uma gerência é o superusuário, na tela Funções). Policy
  `manage_demandas_municipio`.
- Lê: quem escreve, e a Diretoria pela mesma regra do ICA (vínculo EQUIPE ou GERENTE vigente na gerência ativa
  `DIRETORIA`, com `access_integra`). Policy composta `access_demandas_municipio`.
- Ninguém mais: grupo sem vínculo, outra gerência, vínculo encerrado, anônimo.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportUnusedFunction=false, reportOptionalMemberAccess=false, reportUnknownLambdaType=false, reportCallIssue=false

from __future__ import annotations

from datetime import timedelta
from importlib import import_module
from typing import Any

from django.apps import apps as django_apps
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

import pytest

from apps.core.models import (
    CategoriaDemanda,
    Demanda,
    EncaminhamentoDemanda,
    FuncaoSetor,
    Gerencia,
    PermissaoFuncional,
    Usuario,
    VisitaExpedicao,
)
from apps.core.rbac import CanAccessDemandasMunicipio, CanManageDemandasMunicipio
from apps.core.rbac.policies import COMPOSITE_POLICY_KEYS, PUBLIC_POLICY_KEYS, resolve_public_policies, user_has_policy
from apps.core.services.funcoes_setor import ultima_versao
from apps.core.tests.factories import GerenciaFactory, MunicipioFactory, UsuarioFactory, com_papel, com_perfil

pytestmark = pytest.mark.django_db

CAPACIDADE = "create_demanda_municipio"
LEITURA = "access_demandas_municipio"
ESCRITA = "manage_demandas_municipio"


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.clear()
    yield
    cache.clear()


# ----------------------------------------------------------------------------
# Atores
# ----------------------------------------------------------------------------


def _gerencia_do_relacionamento() -> Gerencia:
    gerencia = Gerencia.objects.filter(nome="RELACIONAMENTO").first()
    if gerencia is None:
        gerencia = GerenciaFactory(nome="RELACIONAMENTO", nome_setor="Relacionamento")
    return gerencia


def _quem_registra(papel: str = "EQUIPE") -> Usuario:
    """A pessoa do Relacionamento como fica depois do deploy: a função EQUIPE da gerência dela tem a capacidade."""
    usuario = UsuarioFactory()
    gerencia = _gerencia_do_relacionamento()
    funcao = FuncaoSetor.objects.get(gerencia=gerencia, papel_base="EQUIPE", padrao=True)
    funcao.capacidades.add(PermissaoFuncional.objects.get(codename=CAPACIDADE))
    com_papel(usuario, papel, gerencia)
    return usuario


def _diretoria(papel: str = "EQUIPE", *, ativa: bool = True, **vinculo: Any) -> Usuario:
    usuario = UsuarioFactory()
    gerencia, _ = Gerencia.objects.get_or_create(nome="DIRETORIA", defaults={"nome_setor": "Diretoria"})
    com_perfil(gerencia, Gerencia.Perfil.DIRETORIA)
    com_papel(usuario, papel, gerencia, **vinculo)
    if not ativa:
        Gerencia.objects.filter(pk=gerencia.pk).update(ativo=False)
    return usuario


def _diretoria_encerrada() -> Usuario:
    ontem = timezone.localdate() - timedelta(days=1)
    return _diretoria(valid_to=ontem)


def _sem_a_capacidade_na_funcao() -> Usuario:
    """Lotada na gerência do Relacionamento antes de o superusuário ligar a capacidade na função."""
    usuario = UsuarioFactory()
    com_papel(usuario, "EQUIPE", _gerencia_do_relacionamento())
    return usuario


def _gerente_da_superintendencia() -> Usuario:
    usuario = UsuarioFactory()
    gerencia, _ = Gerencia.objects.get_or_create(nome="SUPERINTENDENCIA", defaults={"nome_setor": "Super"})
    com_papel(usuario, "GERENTE", gerencia)
    return usuario


def _equipe_da_spe() -> Usuario:
    """Tem `access_integra` (pacote SPE) e não é da Diretoria: a Integra não dá as demandas."""
    usuario = UsuarioFactory()
    gerencia, _ = Gerencia.objects.get_or_create(nome="SPE", defaults={"nome_setor": "Spe"})
    com_perfil(gerencia, Gerencia.Perfil.SPE)
    com_papel(usuario, "EQUIPE", gerencia)
    return usuario


def _diretoria_com_papel_fora_da_regra(papel: str) -> Usuario:
    """`access_integra` vem da SPE, para sobrar só o que se testa: o papel do vínculo na Diretoria."""
    usuario = _equipe_da_spe()
    extra: dict[str, Any] = {}
    gerencia, _ = Gerencia.objects.get_or_create(nome="DIRETORIA", defaults={"nome_setor": "Diretoria"})
    com_perfil(gerencia, Gerencia.Perfil.DIRETORIA)
    if papel == "APOIO":
        supervisor = UsuarioFactory()
        com_papel(supervisor, "COORDENADOR", gerencia)
        extra["coordenador_supervisor"] = supervisor
    com_papel(usuario, papel, gerencia, **extra)
    return usuario


def _diretoria_que_comeca_amanha() -> Usuario:
    usuario = _equipe_da_spe()
    gerencia, _ = Gerencia.objects.get_or_create(nome="DIRETORIA", defaults={"nome_setor": "Diretoria"})
    com_perfil(gerencia, Gerencia.Perfil.DIRETORIA)
    com_papel(usuario, "EQUIPE", gerencia, valid_from=timezone.localdate() + timedelta(days=1))
    return usuario


ESCREVEM = {
    "superusuario": lambda: UsuarioFactory(superuser=True),
    "equipe_do_relacionamento": _quem_registra,
}
SO_LEEM = {
    "diretoria_equipe": _diretoria,
    "diretoria_gerente": lambda: _diretoria("GERENTE"),
}
SEM_ACESSO = {
    "diretoria_encerrada": _diretoria_encerrada,
    "diretoria_inativa": lambda: _diretoria(ativa=False),
    "grupo_diretoria_sem_vinculo": lambda: UsuarioFactory(groups=["Diretoria"], groups__vinculo=False),
    "grupo_relacionamento_sem_vinculo": lambda: UsuarioFactory(groups=["Relacionamento"], groups__vinculo=False),
    "lotada_sem_a_capacidade": _sem_a_capacidade_na_funcao,
    "gerente_da_superintendencia": _gerente_da_superintendencia,
    "sem_vinculo": lambda: UsuarioFactory(),
    "equipe_da_spe": _equipe_da_spe,
    "diretoria_coordenadora": lambda: _diretoria_com_papel_fora_da_regra("COORDENADOR"),
    "diretoria_apoio": lambda: _diretoria_com_papel_fora_da_regra("APOIO"),
    "diretoria_comeca_amanha": _diretoria_que_comeca_amanha,
}


def _cliente(usuario: Usuario | None) -> APIClient:
    client = APIClient()
    if usuario is not None:
        client.force_authenticate(user=usuario)
    return client


# ----------------------------------------------------------------------------
# Dados e rotas
# ----------------------------------------------------------------------------


@pytest.fixture
def dados() -> dict[str, Any]:
    categoria = CategoriaDemanda.objects.create(nome="Material")
    demanda = Demanda.objects.create(
        municipio=MunicipioFactory(),
        categoria=categoria,
        tipo=Demanda.Tipo.DUVIDA,
        descricao="Texto da demanda",
        contato_cargo="Secretaria de Educacao",
    )
    visita = VisitaExpedicao.objects.create(parceiro="Parceiro Exemplo", data=timezone.localdate())
    visita.municipios.create(municipio=demanda.municipio)
    visita.etapas.create(numero=9, concluida_em=timezone.localdate())
    return {"categoria": categoria, "demanda": demanda, "visita": visita}


def _payload_de_criacao(dados: dict[str, Any]) -> dict[str, Any]:
    return {
        "municipio": dados["demanda"].municipio_id,
        "categoria": dados["categoria"].pk,
        "tipo": "DUVIDA",
        "descricao": "Outra demanda",
        "contato_cargo": "Coordenacao pedagogica",
    }


ROTAS_DE_LEITURA = (
    lambda d: "/api/relacionamento/demandas/",
    lambda d: f"/api/relacionamento/demandas/{d['demanda'].pk}/",
    lambda d: "/api/relacionamento/demandas/resumo/",
    lambda d: "/api/relacionamento/demandas/relatorio/?mes=2026-12",
    lambda d: "/api/relacionamento/municipios/",
    lambda d: f"/api/relacionamento/municipios/{d['demanda'].municipio_id}/",
    lambda d: "/api/relacionamento/categorias/",
    lambda d: "/api/relacionamento/expedicoes/",
    lambda d: f"/api/relacionamento/expedicoes/{d['visita'].pk}/",
    lambda d: "/api/relacionamento/expedicoes/boletim/",
    lambda d: "/api/relacionamento/expedicoes/parceiros/",
)

# (método, url, corpo, status de quem pode)
ROTAS_DE_ESCRITA = (
    ("post", lambda d: "/api/relacionamento/demandas/", _payload_de_criacao, 201),
    ("patch", lambda d: f"/api/relacionamento/demandas/{d['demanda'].pk}/", lambda d: {"situacao": "CONCLUIDA"}, 200),
    (
        "post",
        lambda d: f"/api/relacionamento/demandas/{d['demanda'].pk}/encaminhamentos/",
        lambda d: {"texto": "Pedido enviado por e-mail."},
        201,
    ),
    ("post", lambda d: "/api/relacionamento/categorias/", lambda d: {"nome": "Formacao"}, 201),
    ("patch", lambda d: f"/api/relacionamento/categorias/{d['categoria'].pk}/", lambda d: {"ativa": False}, 200),
    (
        "post",
        lambda d: "/api/relacionamento/expedicoes/",
        lambda d: {"parceiro": "Outro Parceiro", "municipios": [d["demanda"].municipio_id]},
        201,
    ),
    ("patch", lambda d: f"/api/relacionamento/expedicoes/{d['visita'].pk}/", lambda d: {"parceiro": "Novo"}, 200),
    (
        "post",
        lambda d: f"/api/relacionamento/expedicoes/{d['visita'].pk}/etapa/",
        lambda d: {"numero": 1, "concluida_em": timezone.localdate().isoformat()},
        200,
    ),
    (
        "post",
        lambda d: f"/api/relacionamento/expedicoes/{d['visita'].pk}/resultado/",
        lambda d: {"municipio": d["demanda"].municipio_id, "resultado": "EM_NEGOCIACAO"},
        200,
    ),
)


def _estado() -> tuple[Any, ...]:
    return (
        list(Demanda.objects.order_by("pk").values_list("pk", "situacao")),
        list(CategoriaDemanda.objects.order_by("pk").values_list("pk", "nome", "ativa")),
        EncaminhamentoDemanda.objects.count(),
        list(VisitaExpedicao.objects.order_by("pk").values_list("pk", "parceiro", "municipios__resultado")),
        VisitaExpedicao.objects.filter(etapas__numero=1).count(),
    )


# ----------------------------------------------------------------------------
# Matriz
# ----------------------------------------------------------------------------


@pytest.mark.parametrize("ator", [*ESCREVEM, *SO_LEEM])
@pytest.mark.parametrize("rota", range(len(ROTAS_DE_LEITURA)))
def test_quem_le_recebe_200(ator: str, rota: int, dados):
    usuario = {**ESCREVEM, **SO_LEEM}[ator]()
    assert _cliente(usuario).get(ROTAS_DE_LEITURA[rota](dados)).status_code == 200


@pytest.mark.parametrize("ator", SEM_ACESSO)
@pytest.mark.parametrize("rota", range(len(ROTAS_DE_LEITURA)))
def test_sem_acesso_nao_le(ator: str, rota: int, dados):
    assert _cliente(SEM_ACESSO[ator]()).get(ROTAS_DE_LEITURA[rota](dados)).status_code == 403


@pytest.mark.parametrize("ator", ESCREVEM)
@pytest.mark.parametrize("rota", range(len(ROTAS_DE_ESCRITA)))
def test_quem_escreve_grava(ator: str, rota: int, dados):
    metodo, url, corpo, esperado = ROTAS_DE_ESCRITA[rota]
    cliente = _cliente(ESCREVEM[ator]())
    antes = _estado()

    resposta = getattr(cliente, metodo)(url(dados), corpo(dados), format="json")

    assert resposta.status_code == esperado, resposta.data
    assert _estado() != antes


@pytest.mark.parametrize("ator", [*SO_LEEM, *SEM_ACESSO])
@pytest.mark.parametrize("rota", range(len(ROTAS_DE_ESCRITA)))
def test_quem_nao_escreve_recebe_403_e_nada_muda(ator: str, rota: int, dados):
    metodo, url, corpo, _ = ROTAS_DE_ESCRITA[rota]
    cliente = _cliente({**SO_LEEM, **SEM_ACESSO}[ator]())
    antes = _estado()

    resposta = getattr(cliente, metodo)(url(dados), corpo(dados), format="json")

    assert resposta.status_code == 403
    assert _estado() == antes


@pytest.mark.parametrize("rota", range(len(ROTAS_DE_LEITURA)))
def test_anonimo_nao_le(rota: int, dados):
    assert _cliente(None).get(ROTAS_DE_LEITURA[rota](dados)).status_code == 403


@pytest.mark.parametrize("rota", range(len(ROTAS_DE_ESCRITA)))
def test_anonimo_nao_grava(rota: int, dados):
    metodo, url, corpo, _ = ROTAS_DE_ESCRITA[rota]
    antes = _estado()
    assert getattr(_cliente(None), metodo)(url(dados), corpo(dados), format="json").status_code == 403
    assert _estado() == antes


@pytest.mark.parametrize(
    ("metodo", "caminho"),
    [
        ("delete", "demandas/{demanda}/"),
        ("put", "demandas/{demanda}/"),
        ("delete", "categorias/{categoria}/"),
        ("put", "categorias/{categoria}/"),
        ("delete", "expedicoes/{visita}/"),
        ("put", "expedicoes/{visita}/"),
    ],
)
def test_nao_existe_exclusao_nem_put(metodo: str, caminho: str, dados):
    url = "/api/relacionamento/" + caminho.format(**{nome: objeto.pk for nome, objeto in dados.items()})

    resposta = getattr(_cliente(_quem_registra()), metodo)(url, {}, format="json")

    assert resposta.status_code == 405
    assert Demanda.objects.filter(pk=dados["demanda"].pk).exists()
    assert CategoriaDemanda.objects.filter(pk=dados["categoria"].pk).exists()
    assert VisitaExpedicao.objects.filter(pk=dados["visita"].pk).exists()


# ----------------------------------------------------------------------------
# Policies
# ----------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("ator", "le", "escreve"),
    [
        *[(nome, True, True) for nome in ESCREVEM],
        *[(nome, True, False) for nome in SO_LEEM],
        *[(nome, False, False) for nome in SEM_ACESSO],
    ],
)
def test_policies_publicas(ator: str, le: bool, escreve: bool):
    usuario = {**ESCREVEM, **SO_LEEM, **SEM_ACESSO}[ator]()

    assert (user_has_policy(usuario, LEITURA), user_has_policy(usuario, ESCRITA)) == (le, escreve)
    publicas = resolve_public_policies(usuario)
    assert (LEITURA in publicas, ESCRITA in publicas) == (le, escreve)


@pytest.mark.parametrize(
    "ator", ["equipe_da_spe", "diretoria_coordenadora", "diretoria_apoio", "diretoria_comeca_amanha"]
)
def test_os_atores_com_integra_tem_mesmo_a_integra(ator: str):
    """Sem isto o 403 deles poderia vir só da falta da capacidade, e o teste não provaria o filtro."""
    assert user_has_policy(SEM_ACESSO[ator](), "access_integra") is True


def test_as_duas_policies_sao_publicas_e_a_leitura_e_composta():
    assert {LEITURA, ESCRITA} <= PUBLIC_POLICY_KEYS
    assert LEITURA in COMPOSITE_POLICY_KEYS
    assert ESCRITA not in COMPOSITE_POLICY_KEYS
    assert CanAccessDemandasMunicipio.policy == LEITURA
    assert CanManageDemandasMunicipio.policy == ESCRITA


def test_simulador_usa_as_capacidades_passadas_nos_dois_caminhos():
    """`rbac_diff` passa o conjunto de capacidades no lugar do cache: os dois ramos da leitura o respeitam."""
    diretoria = _diretoria()
    assert user_has_policy(diretoria, LEITURA, capacidades=set()) is False
    assert user_has_policy(diretoria, LEITURA, capacidades={"access_integra"}) is True
    assert user_has_policy(UsuarioFactory(), LEITURA, capacidades={CAPACIDADE}) is True
    assert user_has_policy(UsuarioFactory(), ESCRITA, capacidades={"access_integra"}) is False


def test_o_superusuario_liga_a_capacidade_na_tela_funcoes(settings):
    """O passo de produção depois do deploy, pela API da tela Funções: gerência nova, função Equipe, lotação."""
    settings.FUNCOES_SETOR_CONGELAMENTO = None
    gerencia = _gerencia_do_relacionamento()
    pessoa = UsuarioFactory()
    com_papel(pessoa, "EQUIPE", gerencia)
    assert user_has_policy(pessoa, ESCRITA) is False

    funcao = FuncaoSetor.objects.get(gerencia=gerencia, papel_base="EQUIPE", padrao=True)
    capacidades = sorted({*funcao.capacidades.values_list("codename", flat=True), CAPACIDADE})
    admin = _cliente(UsuarioFactory(superuser=True))
    url = f"/api/setores/{gerencia.pk}/funcoes/"
    corpo = {"itens": [{"id": funcao.pk, "capacidades": capacidades}]}
    previa = admin.post(f"{url}previa/", corpo, format="json")
    assert previa.status_code == 200, previa.content
    salvo = admin.put(
        url,
        {
            "versao_esperada": ultima_versao(gerencia).numero,
            "motivo": "ligar as demandas do Relacionamento",
            "hash_previa": previa.json()["hash"],
            **corpo,
        },
        format="json",
    )
    assert salvo.status_code == 200, salvo.content
    cache.clear()

    assert user_has_policy(pessoa, ESCRITA) is True
    assert user_has_policy(pessoa, LEITURA) is True


# ----------------------------------------------------------------------------
# Capacidade (migração de dados)
# ----------------------------------------------------------------------------


def _migracao():
    return import_module("apps.core.migrations.0147_seed_create_demanda_municipio_capability")


def test_migracao_cria_a_capacidade_sem_grupo_e_o_reverso_apaga():
    PermissaoFuncional.objects.filter(codename=CAPACIDADE).delete()

    _migracao().forwards(django_apps, None)
    _migracao().forwards(django_apps, None)  # idempotente

    perm = PermissaoFuncional.objects.get(codename=CAPACIDADE)
    assert perm.label == "Gerenciar demandas dos municípios"
    assert perm.category == "operacao"
    assert perm.is_system is True
    assert list(perm.groups.all()) == []

    _migracao().backwards(django_apps, None)
    assert not PermissaoFuncional.objects.filter(codename=CAPACIDADE).exists()


def test_migracao_e_seed_dizem_o_mesmo():
    from apps.core.services.functional_permissions_seed import FUNCTIONAL_PERMISSIONS_SEED

    (item,) = [i for i in FUNCTIONAL_PERMISSIONS_SEED if i.codename == CAPACIDADE]
    migracao = _migracao()
    assert (item.label, item.description, item.category, item.group_names) == (
        migracao.LABEL,
        migracao.DESCRIPTION,
        migracao.CATEGORY,
        (),
    )
