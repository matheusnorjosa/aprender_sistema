"""
Virada de ano, ajustes B (F5 da revisão do #2504): o cache do `Config` é limpo DEPOIS do commit.

O sinal `post_save` limpava o cache ANTES do commit: uma leitura concorrente, no intervalo entre o `save()` e o commit, relia a
linha velha e repunha o valor antigo por 5 minutos (o TTL de `get_cfg`). Agora o sinal limpa na hora E de novo no `on_commit`
(o `post_delete` também). Fora de `atomic()` o `on_commit` dispara na hora; dentro, depois do commit mais externo.

Os testes simulam a leitura concorrente por `cache.set` do valor velho entre o `save()` e a execução dos callbacks do commit.
"""

# pyright: reportArgumentType=false, reportOptionalMemberAccess=false, reportMissingParameterType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportAttributeAccessIssue=false

from __future__ import annotations

from datetime import datetime, timezone

from django.core.cache import cache

import pytest

from apps.core.models import Config
from apps.core.services import config_service
from apps.core.services.config_service import get_cfg

CHAVE = "virada_de_ano"
CHAVE_DO_CACHE = f"{config_service._PREFIX}{CHAVE}"  # pyright: ignore[reportPrivateUsage]
ANTES = {"ativo": False}
DEPOIS = {"ativo": True}


@pytest.fixture(autouse=True)
def _cache_limpo():
    cache.delete(CHAVE_DO_CACHE)
    yield
    cache.delete(CHAVE_DO_CACHE)


def _linha(valor: dict[str, object]) -> Config:
    return Config.objects.create(key=CHAVE, value=valor, effective_at=datetime.now(timezone.utc))


def _leitura_concorrente_repoe_o_valor_velho() -> None:
    """O leitor que relê a linha ANTES do commit (a que ainda é a velha) e a guarda no cache por 5 minutos."""
    cache.set(CHAVE_DO_CACHE, ANTES, 300)


@pytest.mark.django_db
def test_save_dentro_de_transacao_limpa_o_cache_de_novo_no_commit(django_capture_on_commit_callbacks):
    linha = _linha(ANTES)
    assert get_cfg(CHAVE) == ANTES  # aquece o cache
    with django_capture_on_commit_callbacks(execute=False) as callbacks:
        linha.value = DEPOIS
        linha.save()
        assert cache.get(CHAVE_DO_CACHE) is None, "o sinal ainda limpa na hora (os testes e o ORM seguem iguais)"
        _leitura_concorrente_repoe_o_valor_velho()
    assert len(callbacks) == 1, "um callback de limpeza no commit"
    for callback in callbacks:
        callback()
    assert cache.get(CHAVE_DO_CACHE) is None, "o commit limpou o valor velho que a leitura concorrente repôs"
    assert get_cfg(CHAVE) == DEPOIS


@pytest.mark.django_db
def test_update_or_create_limpa_o_cache_no_commit(django_capture_on_commit_callbacks):
    _linha(ANTES)
    assert get_cfg(CHAVE) == ANTES
    with django_capture_on_commit_callbacks(execute=False) as callbacks:
        Config.objects.update_or_create(
            key=CHAVE, defaults={"value": DEPOIS, "effective_at": datetime.now(timezone.utc)}
        )
        _leitura_concorrente_repoe_o_valor_velho()
    for callback in callbacks:
        callback()
    assert get_cfg(CHAVE) == DEPOIS


@pytest.mark.django_db
def test_delete_limpa_o_cache_na_hora_e_no_commit(django_capture_on_commit_callbacks):
    linha = _linha(ANTES)
    assert get_cfg(CHAVE) == ANTES
    with django_capture_on_commit_callbacks(execute=False) as callbacks:
        linha.delete()
        assert cache.get(CHAVE_DO_CACHE) is None
        _leitura_concorrente_repoe_o_valor_velho()
    assert len(callbacks) == 1
    for callback in callbacks:
        callback()
    assert cache.get(CHAVE_DO_CACHE) is None
    assert get_cfg(CHAVE, {}) == {}


@pytest.mark.django_db
def test_queryset_delete_limpa_o_cache_no_commit(django_capture_on_commit_callbacks):
    _linha(ANTES)
    assert get_cfg(CHAVE) == ANTES
    with django_capture_on_commit_callbacks(execute=False) as callbacks:
        Config.objects.filter(key=CHAVE).delete()
        _leitura_concorrente_repoe_o_valor_velho()
    for callback in callbacks:
        callback()
    assert get_cfg(CHAVE, {}) == {}


@pytest.mark.django_db
def test_queryset_update_nao_dispara_sinal_e_o_cache_vale_ate_o_ttl():
    """Limite declarado na spec: `.update()` e SQL cru não passam por sinal. Quem os usa limpa o cache DEPOIS, à mão."""
    _linha(ANTES)
    assert get_cfg(CHAVE) == ANTES
    Config.objects.filter(key=CHAVE).update(value=DEPOIS)
    assert get_cfg(CHAVE) == ANTES, "o valor velho segue no cache"
    config_service.bust_cfg(CHAVE)
    assert get_cfg(CHAVE) == DEPOIS


@pytest.mark.django_db(transaction=True)
def test_fora_de_atomic_o_on_commit_dispara_na_hora():
    """Sem `atomic()` o `on_commit` roda já: o sinal limpa duas vezes e o resultado é o mesmo."""
    chamadas: list[str] = []
    original = config_service.bust_cfg

    def contando(chave: str) -> None:
        chamadas.append(chave)
        original(chave)

    from unittest import mock

    with mock.patch("apps.core.signals.bust_cfg", contando):
        linha = Config.objects.create(key=CHAVE, value=ANTES, effective_at=datetime.now(timezone.utc))
        assert get_cfg(CHAVE) == ANTES
        chamadas.clear()
        linha.value = DEPOIS
        linha.save()
    assert chamadas == [CHAVE, CHAVE], "uma limpeza na hora e outra no `on_commit`, que fora de `atomic()` roda já"
    assert get_cfg(CHAVE) == DEPOIS
    Config.objects.filter(key=CHAVE).delete()


@pytest.mark.django_db
def test_rollback_nao_deixa_callback(django_capture_on_commit_callbacks):
    """A transação desfeita não executa o callback (a linha velha continua valendo, e o cache também)."""
    from django.db import transaction

    _linha(ANTES)
    assert get_cfg(CHAVE) == ANTES
    with django_capture_on_commit_callbacks(execute=False) as callbacks:
        try:
            with transaction.atomic():
                Config.objects.filter(key=CHAVE).first().save()
                raise RuntimeError("desfaz")
        except RuntimeError:
            pass
    assert callbacks == []
