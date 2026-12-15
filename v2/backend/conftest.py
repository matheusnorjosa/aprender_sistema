"""
conftest.py — Test fixtures for Aprender Sistema v2.

Provides a per-test default user with Coordenador group.
Available as explicit fixture: `def test_x(default_test_user):`

History:
- PR #1062: Added signal auto-inject (scoped per test)
- PR #1063: Removed signal — all Solicitacao.objects.create now pass
  usuario= explicitly. Signal was no longer needed.
"""

import zlib
from uuid import uuid4

from django.contrib.auth.models import Group

import pytest


def pytest_addoption(parser: pytest.Parser) -> None:
    parser.addoption(
        "--parte",
        default=None,
        help="Roda só a parte i de N da suíte (ex.: 1/2), dividida por arquivo de teste.",
    )


def pytest_collection_modifyitems(config: pytest.Config, items: list[pytest.Item]) -> None:
    """`--parte=i/N`: o núcleo do PR roda em N jobs ao mesmo tempo (Plano 25, depois da Fase 2).

    Cada arquivo de teste cai numa parte pelo CRC32 do caminho: estável entre runs e entre os
    workers do xdist, sem arquivo de tempos para manter. No JUnit do PR de 14/12/2026, 461 arquivos
    e 904 s de teste ficaram em 440 e 464 s nas duas partes. Um arquivo inteiro fica numa parte só,
    o que mantém o `--dist loadscope`.
    """
    parte = config.getoption("--parte")
    if not parte:
        return
    indice, total = (int(x) for x in parte.split("/"))
    if not 1 <= indice <= total:
        raise pytest.UsageError(f"--parte={parte}: use i/N com 1 <= i <= N")
    raiz = config.rootpath
    ficam, saem = [], []
    for item in items:
        arquivo = item.path.relative_to(raiz).as_posix()
        (ficam if zlib.crc32(arquivo.encode()) % total == indice - 1 else saem).append(item)
    if saem:
        config.hook.pytest_deselected(items=saem)
        items[:] = ficam


@pytest.fixture(autouse=True, scope="function")
def ensure_rbac_seed(db):
    """
    Garante o seed de RBAC (grupos + PermissaoFuncional + ligacoes group x capability)
    presente em CADA teste, mesmo sob pytest-xdist. #1402.

    Por que: os testes `@pytest.mark.django_db(transaction=True)` usam semantica
    TransactionTestCase e fazem TRUNCATE/flush do DB no teardown, apagando o seed de
    RBAC (vindo das migrations RunPython e do fixture de sessao). O runner nativo do
    Django reordena TransactionTestCase para o FIM, entao serial nunca perde o seed no
    meio. Mas pytest-xdist NAO reordena: sob `-n auto`, um teste-truncate roda no meio
    do worker e TODOS os testes seguintes naquele worker perdem o seed -> a resolucao de
    capability (`PermissaoFuncional.objects.filter(groups__user__id=...)`) retorna vazio
    -> 403 PERMISSION_DENIED em cascata (centenas de falhas, nao-deterministicas).

    Guarda de 1 query: no-op quando o seed ja existe (caso comum -> sem overhead). So
    re-semeia (idempotente) quando o vinculo group x capability sumiu (pos-truncate).

    `ensure_base_groups()` restaura tambem os 18 grupos base (setor + funcao) que o
    truncate apaga. Necessario sob `pytest --no-migrations`, onde os grupos vem do
    fixture de sessao (nao das migrations RunPython). #1404.
    """
    _semear_rbac_se_faltar()


def _semear_rbac_se_faltar() -> None:
    from apps.core.models import PermissaoFuncional
    from apps.core.services.functional_permissions_seed import (
        ensure_base_groups,
        seed_functional_permissions,
    )

    if not PermissaoFuncional.objects.filter(groups__isnull=False).exists():
        ensure_base_groups()
        seed_functional_permissions(assign_default_groups=True)
        # #1672: a auditoria de capability nao usa mais buffer global — o
        # `groups.set` do seed so dispara cache bust (nenhum AuditLog a limpar).


def _apagou_o_banco(item: pytest.Item) -> bool:
    """O teste e transacional: o teardown do pytest-django fez TRUNCATE do banco."""
    marca = item.get_closest_marker("django_db")
    if marca is not None and (marca.kwargs.get("transaction") or (marca.args and marca.args[0])):
        return True
    if {"transactional_db", "live_server"} & set(getattr(item, "fixturenames", ())):
        return True
    cls = getattr(item, "cls", None)
    if cls is None:
        return False
    from django.test import TestCase, TransactionTestCase

    return issubclass(cls, TransactionTestCase) and not issubclass(cls, TestCase)


@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_teardown(item: pytest.Item, nextitem: pytest.Item | None):
    """
    Depois de um teste transacional, re-semeia o RBAC FORA de transacao, para ficar.

    O `ensure_rbac_seed` roda dentro da transacao do teste (depende de `db`): o que ele
    re-semeia some no rollback. Sob xdist, depois do primeiro TRUNCATE no worker, TODO
    teste seguinte re-semeava e perdia o seed de novo. Medido em 11/12/2026: 653
    re-seeds em 768 testes (2 workers), preparo medio de 0,151 s por teste contra
    ~0,001 s; a mediana por teste do canary foi de 0,031 s (17/11) a 0,167 s (10/12),
    quando entraram os testes `transaction=True` novos. Aqui o teardown do pytest-django
    ja fez o TRUNCATE; o seed volta em autocommit e o guard do `ensure_rbac_seed` vira
    uma consulta so.
    """
    yield
    # Sem próximo teste, o teardown do último já desmontou o banco de teste (fixtures de sessão)
    # e não há quem precise do seed.
    if nextitem is None or not _apagou_o_banco(item):
        return
    from pytest_django.plugin import blocking_manager_key

    with item.config.stash[blocking_manager_key].unblock():
        _semear_rbac_se_faltar()


@pytest.fixture(autouse=True, scope="function")
def default_test_user(db, ensure_rbac_seed):
    """
    Create unique test user for each test function.

    - Unique CPF/username via uuid4 (xdist-safe)
    - Added to Coordenador group
    - autouse=True ensures DB is available for all tests
    - depends on ensure_rbac_seed so o grupo/seed RBAC exista antes do groups.add

    Available as explicit fixture: `def test_x(default_test_user):`
    """
    from apps.core.models import Usuario

    uid = uuid4().hex
    user = Usuario.objects.create(
        username=f"test_{uid}",
        email=f"test_{uid}@example.com",
        first_name="Test",
        last_name="User",
        cpf=str(uuid4().int % 10**11).zfill(11),
        is_active=True,
    )

    coordenador_group, _ = Group.objects.get_or_create(name="Coordenador")
    user.groups.add(coordenador_group)

    yield user
