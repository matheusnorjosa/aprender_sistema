"""
DEF-32 PR 2 (FER-67): a configuração do Google Agenda é conferida na subida, num system check do Django.

Um erro de digitação em GCAL_AUTH_MODE caía na service account sem aviso (que não existe em produção), e a nova
tentativa passou a depender do modo OAuth (#2051). O check roda no `manage.py check`, no `runserver` e no
`migrate`; na produção, um erro dele barra o serviço `migrate` e, com ele, a subida do web, do worker e do beat.
"""

# pyright: reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false

from __future__ import annotations

from django.core.checks import run_checks

import pytest

from apps.core.checks import checar_google_agenda

_OAUTH = {
    "GCAL_OAUTH_CLIENT_ID": "123-abc.apps.googleusercontent.com",
    "GCAL_OAUTH_CLIENT_SECRET": "segredo-de-teste",
    "GCAL_OAUTH_REDIRECT_URI": "https://sistema.example.invalid/api/oauth/google/callback/",
}


@pytest.fixture
def ambiente(monkeypatch, settings):
    """Fora da produção e sem as variáveis do OAuth, da cifra e da service account."""
    settings.ENVIRONMENT = "development"
    for nome in (*_OAUTH, "GCAL_ENCRYPTION_KEY", "GOOGLE_SERVICE_ACCOUNT_JSON", "GOOGLE_SERVICE_ACCOUNT_FILE"):
        monkeypatch.delenv(nome, raising=False)
    return monkeypatch


def _checar(settings, ambiente, modo, cliente, **variaveis):
    settings.GCAL_AUTH_MODE = modo
    settings.GCAL_CLIENT = cliente
    for nome, valor in variaveis.items():
        ambiente.setenv(nome, valor)
    return checar_google_agenda(None)


def _ids(mensagens):
    return [m.id for m in mensagens]


# Válido


@pytest.mark.parametrize(
    "modo, cliente, variaveis",
    [
        ("service_account", "fake", {}),  # o padrão do desenvolvimento
        ("oauth", "google", _OAUTH),  # o da produção
        ("service_account", "google", {"GOOGLE_SERVICE_ACCOUNT_JSON": "{}"}),
    ],
    ids=["desenvolvimento", "producao", "service-account"],
)
def test_configuracao_valida_nao_acusa_nada(settings, ambiente, modo, cliente, variaveis):
    assert _checar(settings, ambiente, modo, cliente, **variaveis) == []


_CIFRA_DE_TESTE = "valor-de-teste"


def test_producao_com_oauth_e_a_chave_de_cifra_nao_acusa_nada(settings, ambiente):
    settings.ENVIRONMENT = "production"

    assert _checar(settings, ambiente, "oauth", "google", **_OAUTH, GCAL_ENCRYPTION_KEY=_CIFRA_DE_TESTE) == []


# Erro de digitação


@pytest.mark.parametrize("valor", ["oauht", "OAuth", "service-account"])
def test_modo_com_erro_de_digitacao_e_erro(settings, ambiente, valor):
    """O código compara com "oauth" exato: qualquer outro valor caía na service account em silêncio."""
    [mensagem] = _checar(settings, ambiente, valor, "fake")

    assert mensagem.id == "core.E001"
    assert mensagem.is_serious()
    assert repr(valor) in mensagem.msg


@pytest.mark.parametrize("valor", ["gogle", "Google"])
def test_cliente_com_erro_de_digitacao_e_erro(settings, ambiente, valor):
    """O Publicar compara com "google" exato: "Google" bloqueava a publicação (409) e a fábrica o aceitava."""
    [mensagem] = _checar(settings, ambiente, "service_account", valor)

    assert mensagem.id == "core.E002"
    assert repr(valor) in mensagem.msg


# Faltando


def test_modo_e_cliente_vazios_sao_erro(settings, ambiente):
    """A variável que existe vazia no ambiente da stack não cai no padrão do settings: chega como texto vazio."""
    assert _ids(_checar(settings, ambiente, "", "")) == ["core.E001", "core.E002"]


@pytest.mark.parametrize("falta", list(_OAUTH))
def test_oauth_com_google_sem_variavel_obrigatoria_e_erro(settings, ambiente, falta):
    variaveis = {nome: valor for nome, valor in _OAUTH.items() if nome != falta}

    [mensagem] = _checar(settings, ambiente, "oauth", "google", **variaveis)

    assert mensagem.id == "core.E003"
    assert falta in mensagem.msg


def test_oauth_em_producao_sem_a_chave_de_cifra_e_erro(settings, ambiente):
    """Em produção os tokens não se cifram sem GCAL_ENCRYPTION_KEY (fora dela, o sistema deriva uma do SECRET_KEY)."""
    settings.ENVIRONMENT = "production"

    [mensagem] = _checar(settings, ambiente, "oauth", "google", **_OAUTH)

    assert mensagem.id == "core.E003"
    assert "GCAL_ENCRYPTION_KEY" in mensagem.msg


def test_google_com_service_account_sem_credencial_e_erro(settings, ambiente):
    """Toda publicação falharia com "Service Account credentials not found"."""
    assert _ids(_checar(settings, ambiente, "service_account", "google")) == ["core.E004"]


# Suspeito


def test_oauth_com_cliente_fake_e_aviso(settings, ambiente):
    """A conexão da conta e as leituras falam com o Google de verdade, e a publicação fica bloqueada (409)."""
    [mensagem] = _checar(settings, ambiente, "oauth", "fake")

    assert mensagem.id == "core.W001"
    assert not mensagem.is_serious()


# Registro


def test_check_roda_com_os_outros_do_django(settings, ambiente):
    settings.GCAL_AUTH_MODE = "oauht"

    assert "core.E001" in _ids(run_checks())
