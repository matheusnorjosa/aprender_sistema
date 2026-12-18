"""Ponte FC-19: `GET /api/ponte/municipios-com-compra/`, a lista de municípios com compra para o DFF e o FRV.

Contrato em `v2/docs/specs/backend/ponte-planilha.spec.md`. Município é dado público, mas a rota é de máquina:
quem não tem a senha não lê nada, e a senha do DFF nunca abre a agenda (que devolve CPF).
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false, reportArgumentType=false, reportMissingTypeArgument=false, reportCallIssue=false, reportOperatorIssue=false, reportIndexIssue=false

from __future__ import annotations

import json
from unittest.mock import patch

from django.core.cache import cache
from rest_framework.test import APIClient

import pytest

from apps.core import views_ponte
from apps.core.models import AuditLog
from apps.core.tests.factories import MunicipioFactory, ProjetoFactory, UsuarioFactory, liberar_par

pytestmark = pytest.mark.django_db

URL = "/api/ponte/municipios-com-compra/"
URL_DA_AGENDA = "/api/ponte-planilha/agenda/"
SENHA_DFF = "senha-do-dff-so-de-teste-0123456789"
SENHA_PLANILHA = "senha-da-planilha-so-de-teste-0123456789"
LIMITE = "apps.core.views_ponte.LimiteDosMunicipios.rate"


@pytest.fixture(autouse=True)
def senhas_configuradas(settings):
    settings.PONTE_DFF_TOKEN = SENHA_DFF
    settings.PONTE_PLANILHA_TOKEN = SENHA_PLANILHA
    cache.clear()  # o limite de chamadas mora no cache


def ler(senha: str | None = SENHA_DFF, url: str = URL, **extra):
    cabecalhos = {} if senha is None else {"HTTP_AUTHORIZATION": f"Bearer {senha}"}
    return APIClient().get(url, **cabecalhos, **extra)


def com_compra(nome: str, uf: str = "CE", **extra):
    """Município com a compra (ativa e de quantidade 1, salvo `extra`) que o põe na lista."""
    municipio = MunicipioFactory(nome=nome, uf=uf)
    liberar_par(municipio, ProjetoFactory(), **extra)
    return municipio


def lidos(resposta) -> list[tuple[str, str]]:
    assert resposta.status_code == 200, resposta.content
    return [(item["Município"], item["UF"]) for item in resposta.json()]


# ── Quem não tem a senha ────────────────────────────────────────────────────


@pytest.mark.parametrize("como", ["vazias", "inexistentes"])
def test_sem_nenhuma_senha_a_rota_nao_existe(settings, como):
    com_compra("Crato")
    for variavel in ("PONTE_DFF_TOKEN", "PONTE_PLANILHA_TOKEN"):
        if como == "vazias":
            setattr(settings, variavel, "")
        else:
            delattr(settings, variavel)
    cliente = APIClient()
    cliente.force_login(UsuarioFactory(superuser=True))

    for resposta in (cliente.get(URL), cliente.post(URL), cliente.options(URL), ler(SENHA_DFF), ler("Bearer")):
        assert resposta.status_code == 404
        assert "Allow" not in resposta  # o 404 comum do Django, sem sinal de que há uma rota ali
    assert not AuditLog.objects.filter(model_name="PonteMunicipios").exists()


@pytest.mark.parametrize("curta", ["segredo-curto", "q7" * 15 + "z"])  # 13 e 31 caracteres
def test_senha_curta_deixa_a_rota_desligada_e_avisa_sem_mostrar_o_valor(settings, curta):
    settings.PONTE_DFF_TOKEN = curta
    settings.PONTE_PLANILHA_TOKEN = ""

    with patch.object(views_ponte.logger, "warning") as aviso:
        resposta = ler(senha=curta)

    assert resposta.status_code == 404
    aviso.assert_called()
    assert curta not in str(aviso.call_args_list)
    assert "PONTE_DFF_TOKEN" in str(aviso.call_args_list)


def test_senha_curta_de_um_consumidor_nao_derruba_o_outro_mas_avisa(settings):
    settings.PONTE_DFF_TOKEN = "curta"
    com_compra("Crato")

    with patch.object(views_ponte.logger, "warning") as aviso:
        assert ler(SENHA_PLANILHA).status_code == 200
        assert ler("curta").status_code == 403  # o DFF não entra com senha curta

    assert "PONTE_DFF_TOKEN" in str(aviso.call_args_list)
    assert "curta" not in str(aviso.call_args_list)


def test_rota_desligada_de_proposito_nao_avisa(settings):
    settings.PONTE_DFF_TOKEN = ""
    settings.PONTE_PLANILHA_TOKEN = ""

    with patch.object(views_ponte.logger, "warning") as aviso:
        assert ler().status_code == 404

    aviso.assert_not_called()


@pytest.mark.parametrize(
    "cabecalho",
    [None, "", "Bearer ", "Bearer errada", SENHA_DFF, f"Token {SENHA_DFF}", f"Bearer {SENHA_DFF}x", "Bearer senhá"],
)
def test_sem_a_senha_certa_e_recusado(cabecalho):
    com_compra("Crato")
    extra = {} if cabecalho is None else {"HTTP_AUTHORIZATION": cabecalho}

    resposta = APIClient().get(URL, **extra)

    assert resposta.status_code == 403
    assert "Crato" not in resposta.content.decode()
    assert not AuditLog.objects.filter(model_name="PonteMunicipios").exists()


def test_superusuario_logado_sem_a_senha_e_recusado():
    cliente = APIClient()
    cliente.force_login(UsuarioFactory(superuser=True))

    assert cliente.get(URL).status_code == 403


def test_a_rota_so_le():
    cliente = APIClient()
    for metodo in (cliente.post, cliente.put, cliente.patch, cliente.delete):
        assert metodo(URL, HTTP_AUTHORIZATION=f"Bearer {SENHA_DFF}").status_code == 405


def test_a_senha_do_dff_nao_abre_a_agenda_que_devolve_cpf():
    assert ler(SENHA_DFF, URL_DA_AGENDA, data={"sheet": "Super"}).status_code == 403
    assert ler(SENHA_PLANILHA, URL_DA_AGENDA, data={"sheet": "Super"}).status_code == 200


# ── Limite ──────────────────────────────────────────────────────────────────


def test_limite_de_chamadas_por_consumidor(monkeypatch):
    monkeypatch.setattr(LIMITE, "2/hour", raising=False)

    assert [ler(SENHA_DFF).status_code for _ in range(3)] == [200, 200, 429]
    assert int(ler(SENHA_DFF)["Retry-After"]) > 0
    assert ler(SENHA_PLANILHA).status_code == 200  # o limite do FRV não é o do DFF


def test_senha_errada_tem_limite_proprio_e_nao_gasta_o_dos_consumidores(monkeypatch):
    monkeypatch.setattr(LIMITE, "2/hour", raising=False)

    assert [ler("errada").status_code for _ in range(3)] == [403, 403, 429]
    assert ler(SENHA_DFF).status_code == 200
    assert ler(SENHA_PLANILHA).status_code == 200


def test_x_forwarded_for_forjado_nao_gasta_o_limite_de_quem_tem_a_senha(monkeypatch):
    monkeypatch.setattr(LIMITE, "2/hour", raising=False)
    forjado = {"HTTP_AUTHORIZATION": "Bearer errada", "HTTP_X_FORWARDED_FOR": "dff, 203.0.113.9"}

    assert [APIClient().get(URL, **forjado).status_code for _ in range(3)] == [403, 403, 429]
    assert ler(SENHA_DFF).status_code == 200


def test_o_limite_do_municipios_nao_gasta_o_da_agenda(monkeypatch):
    monkeypatch.setattr(LIMITE, "1/hour", raising=False)

    assert [ler(SENHA_PLANILHA).status_code for _ in range(2)] == [200, 429]
    assert ler(SENHA_PLANILHA, URL_DA_AGENDA, data={"sheet": "Super"}).status_code == 200


# ── O que sai ───────────────────────────────────────────────────────────────


@pytest.mark.parametrize("senha", [SENHA_DFF, SENHA_PLANILHA])
def test_as_duas_senhas_leem(senha):
    com_compra("Crato")

    assert lidos(ler(senha)) == [("CRATO", "CE")]


def test_so_municipio_com_compra_valida_entra():
    com_compra("Com Compra", "CE")
    com_compra("Compra Inativa", "CE", ativo=False)
    com_compra("Quantidade Zero", "CE", quantidade=0)
    MunicipioFactory(nome="Sem Compra", uf="CE")

    assert lidos(ler()) == [("COM COMPRA", "CE")]


def test_compra_de_2026_entra_e_qualquer_ano_vale():
    com_compra("De 2026", "CE", ano_uso=2026)
    com_compra("De 2027", "CE", ano_uso=2027)

    assert lidos(ler()) == [("DE 2026", "CE"), ("DE 2027", "CE")]


def test_municipio_com_varias_compras_aparece_uma_vez():
    municipio = com_compra("Crato", "CE")
    liberar_par(municipio, ProjetoFactory())
    liberar_par(municipio, ProjetoFactory(), ano_uso=2027)

    assert lidos(ler()) == [("CRATO", "CE")]


def test_ordem_por_uf_e_depois_por_nome():
    for nome, uf in [("Zabelê", "PB"), ("Crato", "CE"), ("Ubajara", "CE"), ("Camaçari", "BA"), ("Acaraú", "CE")]:
        com_compra(nome, uf)

    assert lidos(ler()) == [("CAMAÇARI", "BA"), ("ACARAÚ", "CE"), ("CRATO", "CE"), ("UBAJARA", "CE"), ("ZABELÊ", "PB")]


def test_chaves_exatas_e_so_texto():
    """Guarda contra vazamento: só `Município` e `UF` saem (nada de id, IBGE, coordenadas, projeto ou quantidade)."""
    com_compra("Crato", "CE")

    [item] = ler().json()

    assert set(item) == {"Município", "UF"}
    assert item == {"Município": "CRATO", "UF": "CE"}


def test_sem_compra_nenhuma_a_lista_e_vazia_e_a_rota_responde():
    MunicipioFactory(nome="Sem Compra", uf="CE")

    resposta = ler()

    assert resposta.status_code == 200
    assert resposta.json() == []
    assert json.loads(resposta["X-Ponte-Resumo"]) == {"total": 0}


def test_cabecalhos_e_resumo_com_o_total():
    com_compra("Crato", "CE")
    com_compra("Sobral", "CE")

    resposta = ler()

    assert resposta["Cache-Control"] == "no-store"
    assert json.loads(resposta["X-Ponte-Resumo"]) == {"total": 2}


# ── Registro ────────────────────────────────────────────────────────────────


@pytest.mark.parametrize("senha,quem", [(SENHA_DFF, "dff"), (SENHA_PLANILHA, "projeto.planilha")])
def test_cada_leitura_fica_registrada_com_quem_leu_e_so_a_contagem(senha, quem):
    com_compra("Crato", "CE")
    com_compra("Sobral", "CE")

    ler(senha)

    [registro] = AuditLog.objects.filter(model_name="PonteMunicipios")
    assert registro.action == AuditLog.Action.PONTE_MUNICIPIOS_LEITURA
    assert registro.usuario is None
    assert registro.details == {"quem": quem, "ip_address": "127.0.0.1", "total": 2}


# ── Formato do nome ─────────────────────────────────────────────────────────


def test_nome_em_maiusculas_com_acento_como_o_dff_grava():
    """O DFF guarda "TEOTÔNIO VILELA - AL" (vindo da aba COMPRAS): o nome do cadastro sai em maiúsculas, sem perder o acento."""
    com_compra("Teotônio Vilela", "AL")
    com_compra("Acopiara", "CE")

    assert lidos(ler()) == [("TEOTÔNIO VILELA", "AL"), ("ACOPIARA", "CE")]


def test_mesmo_nome_com_caixa_diferente_aparece_uma_vez():
    com_compra("Crato", "CE")
    com_compra("CRATO", "CE")

    assert lidos(ler()) == [("CRATO", "CE")]


def test_municipio_inativo_com_compra_aparece_na_lista():
    """A lista segue a compra, não o cadastro: o inativo aparece aqui, mas não no formulário de evento (spec)."""
    municipio = com_compra("Inativo", "CE")
    municipio.ativo = False
    municipio.save(update_fields=["ativo"])

    assert lidos(ler()) == [("INATIVO", "CE")]


def test_compra_sem_ano_e_sem_codigo_tambem_poe_na_lista():
    com_compra("Sem Ano", "CE", ano_uso=None, produto=None, descricao_produto="")

    assert lidos(ler()) == [("SEM ANO", "CE")]


def test_senhas_iguais_avisam_sem_mostrar_o_valor(settings, caplog):
    settings.PONTE_PLANILHA_TOKEN = SENHA_DFF

    ler(SENHA_DFF)

    assert "têm de ser diferentes" in caplog.text
    assert SENHA_DFF not in caplog.text


def test_senhas_diferentes_nao_avisam(caplog):
    ler()

    assert "têm de ser diferentes" not in caplog.text
