"""
Servicos RBAC para permissoes funcionais com cache.

Formula (ADR-020, emendado pelo LIB-64 PR 2): capacidades = as da funcao padrao (`FuncaoSetor`) do papel
de cada vinculo VIGENTE em gerencia ATIVA. A carga inicial das funcoes (migracao 0143) reproduz o pacote do
perfil (EQUIPE e GERENTE) mais os direitos de evento do papel; gerencia inativa nao da poder (decisao do dono
de 30/11/2026). E o modo "lotacao", padrao desde o PR 12 (o corte): o grupo Django nao da poder.
`settings.RBAC_FONTE = "uniao"` e a volta de emergencia e soma tambem os grupos (`grupos_dao_poder`). Uma so
funcao calcula: `capacidades_sem_cache`, usada pela API (com cache) e pelo simulador `rbac_diff`.
"""

# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false
from __future__ import annotations

from typing import Iterable

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.db.models import Exists, OuterRef, QuerySet

from apps.core.models import EquipeGerencia, FuncaoSetor, PermissaoFuncional

CACHE_TTL_SECONDS = 300
_CACHE_VERSION_KEY = "as2:funcperms:version"
FONTES = ("uniao", "lotacao")


def grupos_dao_poder(fonte: str | None = None) -> bool:
    """O grupo Django soma capacidade e abre tela? Só no modo "uniao" (a volta de emergência do PR 12).

    `fonte`: só para o simulador `rbac_diff` (`--simular-fonte`). None = `settings.RBAC_FONTE`.
    """
    return (fonte or settings.RBAC_FONTE) == "uniao"


def _ensure_cache_version() -> int:
    current = cache.get(_CACHE_VERSION_KEY)
    if isinstance(current, int) and current > 0:
        return current
    cache.set(_CACHE_VERSION_KEY, 1, None)
    return 1


def _cache_key_for_user(user_id: int, fonte: str | None = None) -> str:
    """A chave inclui a fonte: trocar `RBAC_FONTE` não serve, por até 300 s, o poder do modo anterior."""
    version = _ensure_cache_version()
    return f"as2:funcperms:{fonte or settings.RBAC_FONTE}:{version}:{user_id}"


def _cache_keys_for_user(user_id: int) -> list[str]:
    """As chaves dos dois modos: invalidar num modo não deixa o outro com o poder velho até a volta."""
    return [_cache_key_for_user(user_id, fonte) for fonte in FONTES]


def bump_functional_permissions_cache_version() -> int:
    """
    Invalida todos os caches de permissao funcional de uma vez.
    """

    current = _ensure_cache_version()
    next_version = current + 1
    cache.set(_CACHE_VERSION_KEY, next_version, None)
    return next_version


def invalidate_user_functional_permissions_cache(user_id: int) -> None:
    cache.delete_many(_cache_keys_for_user(user_id))


def invalidate_users_functional_permissions_cache(user_ids: Iterable[int]) -> None:
    keys = [key for user_id in set(user_ids) for key in _cache_keys_for_user(user_id)]
    if keys:
        cache.delete_many(keys)


def invalidate_group_functional_permissions_cache(group_ids: Iterable[int]) -> None:
    """
    Invalida cache dos usuarios que pertencem aos grupos informados.
    """

    normalized_ids = {int(group_id) for group_id in group_ids}
    if not normalized_ids:
        return

    User = get_user_model()
    impacted_user_ids = list(User.objects.filter(groups__id__in=normalized_ids).values_list("id", flat=True).distinct())
    invalidate_users_functional_permissions_cache(impacted_user_ids)


def capacidades_dos_grupos(user_id: int, *, fonte: str | None = None) -> set[str]:
    """A parcela dos grupos: só no modo "uniao" (`grupos_dao_poder`), vazia no modo "lotacao"."""
    capacidades: set[str] = set()
    if grupos_dao_poder(fonte):
        capacidades |= set(
            PermissaoFuncional.objects.filter(groups__user__id=user_id).order_by().values_list("codename", flat=True)
        )
    return capacidades


def _funcoes_vigentes(user_id: int) -> QuerySet[FuncaoSetor]:
    """As funcoes padrao ativas do papel de cada vinculo VIGENTE do usuario em gerencia ATIVA (`Exists` sobre
    `EquipeGerencia.vigentes_em`, a SSOT da vigencia). Dela saem as capacidades e as gerencias onde cada uma vale."""
    vinculo_vigente = (
        EquipeGerencia.vigentes_em()
        .filter(usuario_id=user_id, gerencia__ativo=True)
        .filter(gerencia_id=OuterRef("gerencia_id"), papel=OuterRef("papel_base"))
    )
    return FuncaoSetor.objects.filter(Exists(vinculo_vigente), padrao=True, ativa=True)


def capacidades_sem_cache(user_id: int, *, fonte: str | None = None) -> set[str]:
    """
    Capacidades efetivas, por consulta direta: as da funcao padrao do papel de cada vinculo vigente
    (`EquipeGerencia.vigentes_em`) em gerencia ATIVA (LIB-64 PR 2), mais os grupos so no modo "uniao"
    (`grupos_dao_poder`; `fonte` vale so para o simulador `rbac_diff`). Uma consulta: as capacidades das
    funcoes cujo (gerencia, papel) tem vinculo vigente (`_funcoes_vigentes`).
    """

    capacidades = capacidades_dos_grupos(user_id, fonte=fonte)
    capacidades |= set(
        PermissaoFuncional.objects.filter(funcoes_setor__in=_funcoes_vigentes(user_id))
        .order_by()
        .values_list("codename", flat=True)
    )
    return capacidades


def gerencias_com_capacidade(user_id: int, codename: str) -> set[int]:
    """Ids das gerencias ATIVAS onde a funcao padrao do papel vigente do usuario tem `codename`.

    A mesma regra de `capacidades_sem_cache`, so que dizendo ONDE a capacidade vale: a capacidade e da funcao de
    um setor, entao quem a tem num setor nao a tem no outro. So a funcao da (gerencia, papel) conta; o grupo nao
    entra (a capacidade de evento sem projeto nasce sem grupo). Sem cache: a vigencia muda na hora.
    """
    return set(_funcoes_vigentes(user_id).filter(capacidades__codename=codename).values_list("gerencia_id", flat=True))


def get_user_functional_permissions(user: object) -> set[str]:
    """
    Retorna codenames de permissao funcional efetivos para o usuario.
    """

    user_id = getattr(user, "id", None)
    if not isinstance(user_id, int):
        return set()

    cache_key = _cache_key_for_user(user_id)
    cached = cache.get(cache_key)
    if isinstance(cached, list):
        return set(str(item) for item in cached)

    codenames = capacidades_sem_cache(user_id)
    cache.set(cache_key, sorted(codenames), CACHE_TTL_SECONDS)
    return codenames
