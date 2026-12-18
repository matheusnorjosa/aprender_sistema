"""
LIB-64 PR 3: o superusuário edita as capacidades das funções do setor pela tela (decisões do dono A1-A11 de 02/12).

- `PUT /api/setores/<id>/funcoes/`, `POST .../previa/` e `GET .../historico/`: só o superusuário (A8). O DAT
  continua lendo o GET.
- Prévia: quem ganha e quem perde, por pessoa (nome só na tela, A4), com a mesma conta da API; não grava nada.
- Salvar: motivo obrigatório (A9), versão nova com `origem=tela`, AuditLog com `u<id>`, 409 com versão velha ou
  prévia que mudou, travas (A1, A2, A7, técnica), congelamento em volta da carga (A10).
- Voltar para uma versão: o mesmo caminho, com `origem=restauracao`.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportAttributeAccessIssue=false, reportOptionalMemberAccess=false

from __future__ import annotations

import json
from datetime import timedelta
from typing import Any

from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

import pytest

from apps.core.models import (
    AuditLog,
    FuncaoSetor,
    FuncoesSetorVersao,
    Gerencia,
    NotificacaoInterna,
    PermissaoFuncional,
    Usuario,
)
from apps.core.services.funcoes_setor import (
    divergencias_de_versao,
    estado_canonico,
    gravar_versao_se_mudou,
    travas_violadas,
    ultima_versao,
)
from apps.core.services.rbac_permissions import _CACHE_VERSION_KEY, get_user_functional_permissions
from apps.core.tasks import auditar_funcoes_setor
from apps.core.tests.factories import UsuarioFactory, com_pacote_do_dat, com_papel, com_perfil

pytestmark = pytest.mark.django_db

MOTIVO = "ajuste pedido pela coordenação"


@pytest.fixture(autouse=True)
def _sem_congelamento(settings):
    settings.FUNCOES_SETOR_CONGELAMENTO = None
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def su(db) -> Usuario:
    return UsuarioFactory(superuser=True)


@pytest.fixture
def g(db) -> Gerencia:
    return Gerencia.objects.create(nome="G EDICAO", nome_setor="Edicao")


def _cliente(usuario: Usuario) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=usuario)
    return client


def _funcao(g: Gerencia, papel: str) -> FuncaoSetor:
    return FuncaoSetor.objects.get(gerencia=g, papel_base=papel, padrao=True)


def _caps(g: Gerencia, papel: str) -> set[str]:
    return set(_funcao(g, papel).capacidades.values_list("codename", flat=True))


def _item(g: Gerencia, papel: str, *, mais: tuple[str, ...] = (), menos: tuple[str, ...] = ()) -> dict[str, Any]:
    return {"id": _funcao(g, papel).pk, "capacidades": sorted((_caps(g, papel) | set(mais)) - set(menos))}


def _previa(client: APIClient, g: Gerencia, corpo: dict[str, Any]):
    return client.post(f"/api/setores/{g.pk}/funcoes/previa/", corpo, format="json")


def _salvar(client: APIClient, g: Gerencia, corpo: dict[str, Any], *, motivo: str = MOTIVO, hash_previa=None):
    if hash_previa is None:
        previa = _previa(client, g, corpo)
        assert previa.status_code == 200, previa.content
        hash_previa = previa.json()["hash"]
    versao = ultima_versao(g)
    payload = {"versao_esperada": versao.numero if versao else None, "motivo": motivo, "hash_previa": hash_previa}
    return client.put(f"/api/setores/{g.pk}/funcoes/", {**payload, **corpo}, format="json")


def _dat() -> Usuario:
    user = UsuarioFactory()
    com_pacote_do_dat(user)
    return user


# ---------------------------------------------------------------- quem pode


def test_dat_nao_edita_nao_ve_previa_nem_historico(g):
    client = _cliente(_dat())
    corpo = {"itens": [_item(g, "FORMADOR", mais=("view_map_metrics",))]}
    assert _previa(client, g, corpo).status_code == 403
    assert _salvar(client, g, corpo, hash_previa="x").status_code == 403
    assert client.get(f"/api/setores/{g.pk}/funcoes/historico/").status_code == 403
    assert client.get(f"/api/setores/{g.pk}/funcoes/").status_code == 200


def test_get_do_superusuario_traz_as_capacidades_e_as_travas(su, g):
    dados = _cliente(su).get(f"/api/setores/{g.pk}/funcoes/").json()
    codenames = {c["codename"] for c in dados["capacidades_disponiveis"]}
    assert {"view_map_metrics", "approve_solicitation", "import_spreadsheet"} <= codenames
    agenda = {c["codename"] for c in dados["capacidades_disponiveis"] if c["mexe_na_agenda"]}
    # Quem cria evento sem projeto publica o próprio no Google: a capacidade também avisa que mexe na agenda.
    assert agenda == {
        "operate_preagenda",
        "run_daily_operations",
        "publish_setor_solicitacao",
        "create_solicitation_without_project",
    }
    coord = next(i for i in dados["itens"] if i["papel_base"] == "COORDENADOR")
    apoio = next(i for i in dados["itens"] if i["papel_base"] == "APOIO")
    assert {"approve_solicitation", "access_integra", "import_spreadsheet", "publish_setor_solicitacao"} <= set(
        coord["travas"]
    )
    assert "publish_setor_solicitacao" not in apoio["travas"]
    assert "view_map_metrics" not in coord["travas"]
    assert dados["congelada"] is None


def test_get_do_dat_nao_traz_o_que_e_da_edicao(g):
    dados = _cliente(_dat()).get(f"/api/setores/{g.pk}/funcoes/").json()
    assert "capacidades_disponiveis" not in dados
    assert all("travas" not in i for i in dados["itens"])
    assert dados["congelada"] is None  # o aviso de congelamento vem para todos (só datas, sem dado pessoal)


# ---------------------------------------------------------------- salvar


def test_salvar_grava_capacidades_versao_e_registro_sem_dado_pessoal(su, g, django_capture_on_commit_callbacks):
    pessoa = UsuarioFactory(first_name="Pessoa", last_name="Sigilosa")
    com_papel(pessoa, "FORMADOR", g)
    corpo = {"itens": [_item(g, "FORMADOR", mais=("view_map_metrics",))]}

    with django_capture_on_commit_callbacks(execute=True):
        resp = _salvar(_cliente(su), g, corpo)

    assert resp.status_code == 200, resp.content
    assert resp.json()["versao"] == 2
    assert _caps(g, "FORMADOR") == {"view_map_metrics"}
    versao = ultima_versao(g)
    assert (versao.numero, versao.origem, versao.autor_id, versao.motivo) == (2, "tela", su.pk, MOTIVO)
    assert set(versao.estado) == {"funcoes"}
    log = AuditLog.objects.get(action="FUNCOES_SETOR_ALTERADAS")
    assert log.usuario_id == su.pk
    assert log.details["versao_de"] == 1 and log.details["versao_para"] == 2
    assert log.details["pessoas"][f"u{pessoa.pk}"]["capacidades"]["ganha"] == ["view_map_metrics"]
    assert log.details["mudancas"] == [
        {"funcao_id": _funcao(g, "FORMADOR").pk, "nome": "Formador", "ganha": ["view_map_metrics"], "perde": []}
    ]
    texto = json.dumps(log.details, ensure_ascii=False) + json.dumps(versao.estado, ensure_ascii=False)
    for pessoal in (pessoa.username, pessoa.email, "Sigilosa", pessoa.cpf):
        assert pessoal not in texto


def test_versao_velha_e_409_e_duas_seguidas_dao_200_e_409(su, g):
    client = _cliente(su)
    corpo = {"itens": [_item(g, "FORMADOR", mais=("view_map_metrics",))]}
    previa = _previa(client, g, corpo).json()["hash"]
    put = {"versao_esperada": 1, "motivo": MOTIVO, "hash_previa": previa, **corpo}

    primeira = client.put(f"/api/setores/{g.pk}/funcoes/", put, format="json")
    segunda = client.put(f"/api/setores/{g.pk}/funcoes/", put, format="json")

    assert primeira.status_code == 200, primeira.content
    assert segunda.status_code == 409
    assert "outra pessoa salvou" in segunda.json()["detail"].lower()


@pytest.mark.parametrize(
    ("papel", "mais", "menos"),
    [
        ("FORMADOR", ("import_spreadsheet",), ()),
        ("COORDENADOR", ("approve_solicitation",), ()),
        ("COORDENADOR", ("access_integra",), ()),
        ("COORDENADOR", ("publish_setor_solicitacao",), ()),
        ("GERENTE", ("publish_setor_solicitacao",), ()),
    ],
)
def test_travas_recusam_com_400(su, g, papel, mais, menos):
    resp = _previa(_cliente(su), g, {"itens": [_item(g, papel, mais=mais, menos=menos)]})
    assert resp.status_code == 400
    assert resp.json()["detail"]


def test_aprovar_nao_sai_do_dat_e_integra_nao_sai_da_diretoria(su):
    dat = com_pacote_do_dat(UsuarioFactory()).gerencia
    diretoria = com_perfil(Gerencia.objects.create(nome="DIRETORIA", nome_setor="Diretoria"), "DIRETORIA")
    client = _cliente(su)
    assert _previa(client, dat, {"itens": [_item(dat, "EQUIPE", menos=("approve_solicitation",))]}).status_code == 400
    assert (
        _previa(client, diretoria, {"itens": [_item(diretoria, "EQUIPE", menos=("access_integra",))]}).status_code
        == 400
    )


def test_publicar_no_apoio_e_livre(su, g):
    resp = _salvar(_cliente(su), g, {"itens": [_item(g, "APOIO", menos=("publish_setor_solicitacao",))]})
    assert resp.status_code == 200, resp.content
    assert "publish_setor_solicitacao" not in _caps(g, "APOIO")


@pytest.mark.parametrize("motivo", ["", "   ", "curto", "1234567890 ..."])
def test_motivo_obrigatorio_com_10_letras(su, g, motivo):
    resp = _salvar(_cliente(su), g, {"itens": [_item(g, "FORMADOR", mais=("view_map_metrics",))]}, motivo=motivo)
    assert resp.status_code == 400
    assert _caps(g, "FORMADOR") == set()


def test_funcao_de_outra_gerencia_e_400(su, g):
    outra = Gerencia.objects.create(nome="G OUTRA", nome_setor="Outra")
    resp = _previa(_cliente(su), g, {"itens": [_item(outra, "FORMADOR", mais=("view_map_metrics",))]})
    assert resp.status_code == 400


def test_capacidade_que_nao_existe_e_400(su, g):
    resp = _previa(_cliente(su), g, {"itens": [{"id": _funcao(g, "FORMADOR").pk, "capacidades": ["nao_existe"]}]})
    assert resp.status_code == 400


@pytest.mark.parametrize("capacidades", ["sem", None, "abc"])
def test_item_sem_lista_de_capacidades_e_400_e_nao_tira_nada(su, g, capacidades):
    """Item sem `capacidades` (ou não lista) não é "tirar todas": a prévia e o salvar recusam."""
    item: dict[str, Any] = {"id": _funcao(g, "APOIO").pk}
    if capacidades != "sem":
        item["capacidades"] = capacidades
    antes = _caps(g, "APOIO")
    client = _cliente(su)

    previa = _previa(client, g, {"itens": [item]})
    salvar = _salvar(client, g, {"itens": [item]}, hash_previa="x")

    assert previa.status_code == 400, previa.content
    assert salvar.status_code == 400, salvar.content
    assert _caps(g, "APOIO") == antes


def test_sem_mudanca_e_400(su, g):
    resp = _salvar(_cliente(su), g, {"itens": [_item(g, "FORMADOR")]})
    assert resp.status_code == 400
    assert ultima_versao(g).numero == 1


# ---------------------------------------------------------------- prévia


def test_previa_mostra_o_que_o_salvar_grava_e_nao_grava_nada(su, g, django_capture_on_commit_callbacks):
    pessoa = UsuarioFactory(first_name="Ana", last_name="Teste")
    com_papel(pessoa, "COORDENADOR", g)
    de_fora = UsuarioFactory()
    com_papel(de_fora, "COORDENADOR", Gerencia.objects.create(nome="G FORA", nome_setor="Fora"))
    client = _cliente(su)
    corpo = {"itens": [_item(g, "COORDENADOR", mais=("view_map_metrics",), menos=("create_solicitation",))]}
    get_user_functional_permissions(pessoa)
    versao_cache = cache.get(_CACHE_VERSION_KEY)
    versoes = FuncoesSetorVersao.objects.count()

    with django_capture_on_commit_callbacks(execute=True):
        previa = _previa(client, g, corpo)

    assert previa.status_code == 200, previa.content
    dados = previa.json()
    assert FuncoesSetorVersao.objects.count() == versoes
    assert _caps(g, "COORDENADOR") == {"create_solicitation", "edit_solicitation_as_owner_or_privileged"}
    assert cache.get(_CACHE_VERSION_KEY) == versao_cache
    [linha] = dados["pessoas"]
    assert linha["uid"] == f"u{pessoa.pk}"
    assert linha["nome"] == "Ana Teste"
    assert [c["codename"] for c in linha["ganha"]] == ["view_map_metrics"]
    assert [c["codename"] for c in linha["perde"]] == ["create_solicitation"]
    assert all(c["label"] for c in linha["ganha"] + linha["perde"])

    with django_capture_on_commit_callbacks(execute=True):
        resp = client.put(
            f"/api/setores/{g.pk}/funcoes/",
            {"versao_esperada": 1, "motivo": MOTIVO, "hash_previa": dados["hash"], **corpo},
            format="json",
        )
    assert resp.status_code == 200, resp.content
    log = AuditLog.objects.get(action="FUNCOES_SETOR_ALTERADAS")
    assert set(log.details["pessoas"]) == {f"u{pessoa.pk}"}
    assert log.details["pessoas"][f"u{pessoa.pk}"]["capacidades"] == {
        "ganha": ["view_map_metrics"],
        "perde": ["create_solicitation"],
    }
    assert "view_map_metrics" in get_user_functional_permissions(pessoa)  # cache invalidado, sem esperar o TTL


def test_previa_mudou_e_409(su, g):
    client = _cliente(su)
    corpo = {"itens": [_item(g, "FORMADOR", mais=("view_map_metrics",))]}
    hash_antes = _previa(client, g, corpo).json()["hash"]
    com_papel(UsuarioFactory(), "FORMADOR", g)  # alguém foi lotado depois da prévia

    resp = _salvar(client, g, corpo, hash_previa=hash_antes)

    assert resp.status_code == 409
    assert "prévia mudou" in resp.json()["detail"]
    assert _caps(g, "FORMADOR") == set()


def test_gerencia_inativa_ninguem_muda_e_avisa(su):
    inativa = Gerencia.objects.create(nome="G INATIVA ED", nome_setor="Inativa", ativo=False)
    com_papel(UsuarioFactory(), "FORMADOR", inativa)
    dados = _previa(_cliente(su), inativa, {"itens": [_item(inativa, "FORMADOR", mais=("view_map_metrics",))]}).json()
    assert dados["pessoas"] == []
    assert any("inativa" in a for a in dados["avisos"])


def test_superusuario_afetado_sai_como_autoalteracao(su, g):
    com_papel(su, "FORMADOR", g)
    dados = _previa(_cliente(su), g, {"itens": [_item(g, "FORMADOR", mais=("view_map_metrics",))]}).json()
    assert dados["autoalteracao"] is True
    assert dados["pessoas"][0]["superusuario"] is True


def test_modo_uniao_avisa(su, g, settings):
    settings.RBAC_FONTE = "uniao"
    dados = _previa(_cliente(su), g, {"itens": [_item(g, "FORMADOR", mais=("view_map_metrics",))]}).json()
    assert any("grupo" in a for a in dados["avisos"])


def test_capacidade_administrativa_avisa_que_a_lotacao_vira_do_superusuario(su, g):
    dados = _previa(_cliente(su), g, {"itens": [_item(g, "FORMADOR", mais=("view_map_metrics",))]}).json()
    assert any("só do superusuário" in a for a in dados["avisos"])
    assert any("sistema inteiro" in a for a in dados["avisos"])


def test_capacidade_administrativa_avisa_o_que_muda_para_quem_ja_esta_e_para_a_gerencia(su, g):
    """O salvar também tira do DAT a lotação de quem já está na função e o ativar, desativar e excluir a gerência."""
    dados = _previa(_cliente(su), g, {"itens": [_item(g, "COORDENADOR", mais=("view_map_metrics",))]}).json()
    assert any("quem já está" in a for a in dados["avisos"]), dados["avisos"]
    assert any("ativar, desativar ou excluir" in a.lower() for a in dados["avisos"]), dados["avisos"]


@pytest.mark.parametrize(
    ("nome", "perfil", "papel"),
    [
        ("GERENCIA DAT", "ADMIN_OPERACIONAL", "FORMADOR"),
        ("SPE", "SPE", "FORMADOR"),
        ("SUPERINTENDENCIA", "APROVACAO", "GERENTE"),
    ],
)
def test_lotacao_ja_reservada_nao_avisa_que_passa_a_ser_do_superusuario(su, nome, perfil, papel):
    """A prévia só anuncia a reserva da lotação quando ela muda (`lotacao_reservada`, a mesma regra da trava)."""
    setor = com_perfil(Gerencia.objects.create(nome=nome, nome_setor=nome.title()), perfil)
    dados = _previa(_cliente(su), setor, {"itens": [_item(setor, papel, mais=("view_map_metrics",))]}).json()
    assert dados["mudancas"], dados
    assert not any("passa a ser só do superusuário" in a for a in dados["avisos"]), dados["avisos"]


def test_previa_conta_quem_esta_lotado_mas_inativo(su, g):
    """Desativar a conta não encerra a lotação: reativada, a pessoa recebe o que a prévia não mostrou por nome."""
    com_papel(UsuarioFactory(is_active=False), "COORDENADOR", g)
    dados = _previa(_cliente(su), g, {"itens": [_item(g, "COORDENADOR", mais=("view_map_metrics",))]}).json()
    assert dados["pessoas"] == []
    assert any(a.startswith("1 pessoa(s) inativa(s)") and "reativada" in a for a in dados["avisos"]), dados["avisos"]


@pytest.mark.parametrize(("papel", "avisa"), [("FORMADOR", False), ("COORDENADOR", True)])
def test_avisos_de_lotacao_futura_e_de_inativos_contam_so_o_papel_da_funcao_que_muda(su, g, papel, avisa):
    """A função vale pelo papel do vínculo (`capacidades_sem_cache`): lotação de outro papel não recebe nada."""
    com_papel(UsuarioFactory(), papel, g, valid_from=timezone.localdate() + timedelta(days=1))
    com_papel(UsuarioFactory(is_active=False), papel, g)
    dados = _previa(_cliente(su), g, {"itens": [_item(g, "COORDENADOR", mais=("view_map_metrics",))]}).json()
    assert any("depois de hoje" in a for a in dados["avisos"]) is avisa, dados["avisos"]
    assert any("inativa(s)" in a for a in dados["avisos"]) is avisa, dados["avisos"]


# ---------------------------------------------------------------- histórico e voltar


def test_historico_lista_as_versoes_sem_username(su, g):
    su.first_name, su.last_name = "Raiz", "Sistema"
    su.save()
    _salvar(_cliente(su), g, {"itens": [_item(g, "FORMADOR", mais=("view_map_metrics",))]})
    dados = _cliente(su).get(f"/api/setores/{g.pk}/funcoes/historico/").json()
    assert [v["numero"] for v in dados] == [2, 1]
    assert dados[0]["origem"] == "tela" and dados[0]["motivo"] == MOTIVO and dados[0]["autor"] == "Raiz Sistema"
    assert su.username not in json.dumps(dados)


def test_voltar_para_a_versao_desfaz_exatamente(su, g):
    client = _cliente(su)
    v1 = ultima_versao(g)
    assert _salvar(client, g, {"itens": [_item(g, "FORMADOR", mais=("view_map_metrics",))]}).status_code == 200

    resp = _salvar(client, g, {"restaura_versao": 1})

    assert resp.status_code == 200, resp.content
    assert estado_canonico(g) == v1.estado
    v3 = ultima_versao(g)
    assert (v3.numero, v3.origem, v3.restaura_versao) == (3, "restauracao", 1)


def test_voltar_passa_pelas_travas(su, g):
    # Versão 2 gravada por fora com aprovar no Formador: voltar para ela é recusado.
    funcao = _funcao(g, "FORMADOR")
    funcao.capacidades.add(PermissaoFuncional.objects.get(codename="approve_solicitation"))
    gravar_versao_se_mudou(g, origem="seed")
    funcao.capacidades.clear()
    gravar_versao_se_mudou(g, origem="seed")

    assert _previa(_cliente(su), g, {"restaura_versao": 2}).status_code == 400


def test_versao_que_nao_existe_e_400(su, g):
    assert _previa(_cliente(su), g, {"restaura_versao": 99}).status_code == 400


# ---------------------------------------------------------------- mudança por fora da versão (A11)


def _poe_por_fora(g: Gerencia) -> None:
    _funcao(g, "COORDENADOR").capacidades.add(PermissaoFuncional.objects.get(codename="manage_admin_registries"))


def test_mudanca_por_fora_recusa_previa_e_salvar_com_409(su, g):
    """O salvar não absorve calado o poder posto por fora: a auditoria diária continua acusando."""
    _poe_por_fora(g)
    client = _cliente(su)
    corpo = {"itens": [_item(g, "FORMADOR", mais=("view_map_metrics",))]}

    previa = _previa(client, g, corpo)
    salvar = _salvar(client, g, corpo, hash_previa="x")

    for resp in (previa, salvar):
        assert resp.status_code == 409, resp.content
        assert "por fora da versão 1" in resp.json()["detail"]
    assert ultima_versao(g).numero == 1
    assert _caps(g, "FORMADOR") == set()
    assert ["G EDICAO", "difere da versão 1"] in divergencias_de_versao()


def test_mudanca_por_fora_sai_voltando_para_a_ultima_versao(su, g, django_capture_on_commit_callbacks):
    """A saída pela tela: voltar para a última versão desfaz o que entrou por fora, com prévia e registro."""
    v1 = ultima_versao(g)
    _poe_por_fora(g)

    with django_capture_on_commit_callbacks(execute=True):
        resp = _salvar(_cliente(su), g, {"restaura_versao": 1})

    assert resp.status_code == 200, resp.content
    assert estado_canonico(g) == v1.estado
    # O conserto vira versão (com autor e motivo no histórico), mesmo com o estado igual ao da versão 1.
    v2 = ultima_versao(g)
    assert (v2.numero, v2.origem, v2.restaura_versao, v2.autor_id, v2.motivo) == (2, "restauracao", 1, su.pk, MOTIVO)
    assert v2.estado == v1.estado
    assert resp.json()["versao"] == 2
    log = AuditLog.objects.get(action="FUNCOES_SETOR_ALTERADAS")
    assert (log.details["versao_de"], log.details["versao_para"], log.details["restaura_versao"]) == (1, 2, 1)
    assert log.details["mudancas"][0]["perde"] == ["manage_admin_registries"]
    assert not [d for d in divergencias_de_versao() if d[0] == "G EDICAO"]


def test_a_mesma_mudanca_por_fora_depois_do_conserto_avisa_de_novo(su, g):
    """O título do aviso leva o número da versão: o conserto pela tela grava versão nova, então a mesma mudança por
    fora que volta avisa de novo, mesmo com o aviso velho lido."""
    _poe_por_fora(g)
    auditar_funcoes_setor()
    for nota in NotificacaoInterna.objects.filter(destinatario=su):
        nota.marcar_lida()
    assert _salvar(_cliente(su), g, {"restaura_versao": 1}).status_code == 200
    assert auditar_funcoes_setor() == {"divergencias": []}
    _poe_por_fora(g)

    auditar_funcoes_setor()

    assert NotificacaoInterna.objects.filter(destinatario=su, lida=False).count() == 1


def test_voltar_para_versao_antiga_com_mudanca_por_fora_e_409(su, g):
    client = _cliente(su)
    assert _salvar(client, g, {"itens": [_item(g, "FORMADOR", mais=("view_map_metrics",))]}).status_code == 200
    _poe_por_fora(g)
    assert _previa(client, g, {"restaura_versao": 1}).status_code == 409


@pytest.mark.parametrize(
    ("papel", "codename"),
    [
        ("COORDENADOR", "approve_solicitation"),
        ("COORDENADOR", "access_integra"),
        ("COORDENADOR", "publish_setor_solicitacao"),
        ("FORMADOR", "import_spreadsheet"),
    ],
)
def test_trava_violada_por_fora_sai_voltando_para_a_ultima_versao(su, g, papel, codename):
    """Tirar a permissão de onde ela não pode estar é sempre permitido: a trava recusa só criar a violação."""
    _funcao(g, papel).capacidades.add(PermissaoFuncional.objects.get(codename=codename))
    v1 = ultima_versao(g)
    client = _cliente(su)
    item = next(i for i in client.get(f"/api/setores/{g.pk}/funcoes/").json()["itens"] if i["papel_base"] == papel)
    assert codename not in item["travas"]  # a caixa marcada no lugar errado fica livre para desmarcar

    resp = _salvar(client, g, {"restaura_versao": 1})

    assert resp.status_code == 200, resp.content
    assert estado_canonico(g) == v1.estado
    assert not [linha for linhas in travas_violadas().values() for linha in linhas if linha[0] == "G EDICAO"]
    assert not [d for d in divergencias_de_versao() if d[0] == "G EDICAO"]


@pytest.mark.parametrize(
    ("nome", "perfil", "papel", "codename"),
    [
        ("GERENCIA DAT", "ADMIN_OPERACIONAL", "EQUIPE", "approve_solicitation"),
        ("DIRETORIA", "DIRETORIA", "GERENTE", "access_integra"),
    ],
)
def test_trava_tirada_por_fora_volta_pela_ultima_versao(su, nome, perfil, papel, codename):
    """O 409 manda voltar para a última versão; a volta repõe o estado registrado (veio por PR), não "dá" aprovar."""
    setor = com_perfil(Gerencia.objects.create(nome=nome, nome_setor=nome.title()), perfil)
    registrada = ultima_versao(setor)
    assert codename in _caps(setor, papel)
    _funcao(setor, papel).capacidades.remove(PermissaoFuncional.objects.get(codename=codename))
    client = _cliente(su)
    assert _previa(client, setor, {"itens": [_item(setor, "FORMADOR", mais=("view_map_metrics",))]}).status_code == 409

    resp = _salvar(client, setor, {"restaura_versao": registrada.numero})

    assert resp.status_code == 200, resp.content
    assert estado_canonico(setor) == registrada.estado
    assert ultima_versao(setor).numero == registrada.numero + 1


@pytest.mark.parametrize("campos", [{"ativa": False}, {"ordem": 99}, {"nome": "Renomeada por fora"}])
def test_mudanca_por_fora_que_nao_e_permissao_diz_que_o_conserto_e_por_pr(su, g, campos):
    """A tela só edita permissões (o resto é do PR 4): não promete que voltar para a versão resolve."""
    FuncaoSetor.objects.filter(pk=_funcao(g, "APOIO").pk).update(**campos)
    client = _cliente(su)

    for corpo in ({"restaura_versao": 1}, {"itens": [_item(g, "FORMADOR", mais=("view_map_metrics",))]}):
        resp = _previa(client, g, corpo)
        assert resp.status_code == 409, resp.content
        assert "não é de permissão" in resp.json()["detail"]
    assert ultima_versao(g).numero == 1


# ---------------------------------------------------------------- congelamento (A10)


def test_congelado_recusa_salvar_e_o_get_avisa(su, g, settings):
    hoje = timezone.localdate()
    settings.FUNCOES_SETOR_CONGELAMENTO = (hoje - timedelta(days=1), hoje + timedelta(days=1))
    client = _cliente(su)

    resp = _salvar(client, g, {"itens": [_item(g, "FORMADOR", mais=("view_map_metrics",))]})

    assert resp.status_code == 409
    assert "congelada" in resp.json()["detail"]
    assert _caps(g, "FORMADOR") == set()
    assert "congelada" in client.get(f"/api/setores/{g.pk}/funcoes/").json()["congelada"]


def test_congelado_deixa_voltar_para_a_ultima_versao(su, g, settings):
    """Na janela, desfazer a mudança por fora repõe o estado que o ensaio mediu (a versão nova tem o mesmo estado)."""
    v1 = ultima_versao(g)
    _poe_por_fora(g)
    hoje = timezone.localdate()
    settings.FUNCOES_SETOR_CONGELAMENTO = (hoje - timedelta(days=1), hoje + timedelta(days=1))

    resp = _salvar(_cliente(su), g, {"restaura_versao": 1})

    assert resp.status_code == 200, resp.content
    assert estado_canonico(g) == v1.estado
    assert ultima_versao(g).estado == v1.estado


def test_congelado_recusa_voltar_para_versao_antiga(su, g, settings):
    client = _cliente(su)
    assert _salvar(client, g, {"itens": [_item(g, "FORMADOR", mais=("view_map_metrics",))]}).status_code == 200
    hoje = timezone.localdate()
    settings.FUNCOES_SETOR_CONGELAMENTO = (hoje - timedelta(days=1), hoje + timedelta(days=1))

    resp = _salvar(client, g, {"restaura_versao": 1})

    assert resp.status_code == 409
    assert "congelada" in resp.json()["detail"]
    assert ultima_versao(g).numero == 2


def test_fora_da_janela_salva(su, g, settings):
    hoje = timezone.localdate()
    settings.FUNCOES_SETOR_CONGELAMENTO = (hoje + timedelta(days=1), hoje + timedelta(days=5))
    resp = _salvar(_cliente(su), g, {"itens": [_item(g, "FORMADOR", mais=("view_map_metrics",))]})
    assert resp.status_code == 200, resp.content


# ---------------------------------------------------------------- registro (A8)


def test_dat_le_o_registro_da_edicao_sem_motivo_nem_pessoas(su, g):
    """O motivo e quem ganhou ou perdeu, como o histórico de versões, ficam só para o superusuário (A8)."""
    com_papel(UsuarioFactory(), "FORMADOR", g)
    assert _salvar(_cliente(su), g, {"itens": [_item(g, "FORMADOR", mais=("view_map_metrics",))]}).status_code == 200
    url = "/api/audit-logs/?action=FUNCOES_SETOR_ALTERADAS"

    def detalhes(usuario: Usuario) -> dict[str, Any]:
        dados = _cliente(usuario).get(url).json()
        linhas = dados["results"] if isinstance(dados, dict) else dados
        assert len(linhas) == 1, dados
        return linhas[0]["details"]

    do_dat = detalhes(_dat())
    assert "motivo" not in do_dat and "pessoas" not in do_dat
    assert (do_dat["versao_de"], do_dat["versao_para"]) == (1, 2)
    do_su = detalhes(su)
    assert do_su["motivo"] == MOTIVO and do_su["pessoas"]


def test_dat_nao_ve_quem_salvou_a_edicao(su, g):
    """Quem salvou a edição, como o motivo, fica só para o superusuário (A8); o DAT lê o registro sem o autor."""
    assert _salvar(_cliente(su), g, {"itens": [_item(g, "FORMADOR", mais=("view_map_metrics",))]}).status_code == 200
    url = "/api/audit-logs/?action=FUNCOES_SETOR_ALTERADAS"

    def autor(usuario: Usuario) -> Any:
        dados = _cliente(usuario).get(url).json()
        linhas = dados["results"] if isinstance(dados, dict) else dados
        assert len(linhas) == 1, dados
        return linhas[0]["usuario"]

    assert autor(_dat()) is None
    assert autor(su) == su.pk


def test_congelamento_com_inicio_depois_do_fim_derruba_a_subida():
    """Janela invertida desligaria a trava A10 calada; como valor inválido, derruba a subida."""
    from django.core.exceptions import ImproperlyConfigured

    from config.settings import ler_congelamento

    with pytest.raises(ImproperlyConfigured):
        ler_congelamento("2027-01-04:2026-12-21")
    assert ler_congelamento("2026-12-21:2026-12-21") is not None
