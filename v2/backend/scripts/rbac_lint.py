#!/usr/bin/env python3
"""
RBAC lint — enforça a convenção capability-oriented + Capability Policy Layer.

Histórico:
- Epic 6 (2026-04-24): introduziu V001/V002 banindo `user.groups.filter(name=...)`
  e classes legacy `IsControleOrSuper` etc.
- Epic 4.3 (2026-04-26): atualizou docs/mensagens para refletir Capability Policy
  Layer (`Can*` classes) como forma canônica nova alongside `HasPerm("codename")`.
- D17 (2026-05-04): proíbe mutação de `PermissaoFuncional.groups` /
  `Group.permissions` via migrations versionadas — atribuição é responsabilidade
  do admin UI / seed manual. V003 enforça preventivamente em migrations novas.
- D4 do ADR-020 (2026-10-14, PR A da arquitetura de permissões): a matriz
  Grupo × Capability fica só leitura na tela e no admin e passa a mudar SÓ por PR,
  numa migration de dados com `# noqa: RBAC-migration-allowed` (precedente:
  `0111_seed_publish_setor_capability`). V003 continua exigindo o marcador; V004 e
  V005 fecham os caminhos de escrita de grupo e de vínculo fora dos arquivos de hoje.

Sem este guard, em 6-12 meses alguém escreveria `user.groups.filter(name="DAT")`
em uma view e a dívida voltaria.

## Formas canônicas (PERMITIDAS)

1. **Capability Policy Layer (Epic 4.1, preferida quando há OR semântico)**:
   ```python
   from apps.core.rbac import CanAccessAuditLogs
   permission_classes = [CanAccessAuditLogs]
   ```

2. **HasPerm direto (single capability)**:
   ```python
   from apps.core.rbac import HasPerm
   permission_classes = [HasPerm("approve_solicitation")]
   ```

3. **DRF built-ins**: `IsAuthenticated`, `AllowAny`, `IsAdminUser` (via
   `rest_framework.permissions`).

4. **Composition OR temporária** (`HasPerm("a") | HasPerm("b")`): aceita pelo
   lint atual; cleanup via Policy Layer é incremental (Epic 4.6 follow-up).

5. **Whitelist de classes não-reduzíveis**: `IsOwnerOrPrivileged` (object-level).
   `IsGerenteSuperintendencia` saiu no PR 8 das permissões (15/10/2026).

## Regras enforçadas

- **V001** `user.groups.filter(name=...)` em `apps/core/views*/` ou
  `apps/core/services/`. Usar `user_has_any_perm(user, "<codename>")` ou
  `HasPerm("<codename>")`. Se o uso for legítimo (composite, block, data scope),
  adicionar marcador `# noqa: RBAC-<tipo>-allowed` na mesma linha.

- **V002** `class Is<Word>(...):` fora da whitelist (`IsOwnerOrPrivileged`). Use a forma canônica nova:
  `Can<Word>` (Capability Policy Layer) ou `HasPerm(codename)` inline.

  Nota: classes `Can*` são automaticamente aceitas (não match no V002 — só
  prefixo `Is<Upper>` é banido). Não precisam whitelist.

- **V003** `<expr>.permissions.set|add|clear(...)` ou
  `<expr>.groups.set|add|clear|remove(...)` em migrations de `apps/core/` com número
  acima do cutoff D17 (`D17_LEGACY_MIGRATIONS_MAX`). Migrations existentes antes
  da ratificação D17 (2026-05-04) são histórico aceitável. Desde a D4, mudar o que
  um grupo pode é exatamente uma migration nova revisada em PR: ela leva
  `# noqa: RBAC-migration-allowed` na linha, para a mudança ficar explícita.

- **V004** `<expr>.groups|user_set|permissoes_funcionais.add|set|remove|clear(...)`
  e `<expr>.<lado>.through.objects.create|get_or_create|update_or_create|bulk_create(...)`
  fora de `V004_ALLOWLIST` (mutação de grupo ou capacidade). O AST não distingue
  `user.groups` de `perm.groups`, então os dois lados da M2M são uma regra só.
  Allowlist de arquivos em modo ratchet: arquivo novo reprova, sem marcador noqa.

- **V005** `[mod.]EquipeGerencia.objects.create|get_or_create|update_or_create|bulk_create`,
  o manager reverso `<expr>.equipes.<mesmos métodos>` e o construtor `[mod.]EquipeGerencia(...)`
  fora de `V005_ALLOWLIST`. Limite declarado: não pega reativação por `.save()`
  (`upsert_vinculo`, importadores); quem protege a reativação é o predicado
  `vinculo_exige_superusuario` mais o superusuário.

V004/V005 isentam `tests/`, `migrations/` (cobertas pela V003) e `apps/dev_tools/`.

- **V006** (PR 9 das permissões, 16/10/2026) o texto do setor nos arquivos de escopo (`V006_ARQUIVOS`):
  o atributo `.setor`/`.setor_canonico`, e o lookup ORM `setor`, `setor__*`, `*__setor`,
  `*__setor_canonico*` em argumento nomeado ou em string (`getattr(p, "setor")`, `values_list(...)`).
  O escopo é a gerência do projeto (`projeto.gerencia_id`). Proibição simples, sem allowlist nem noqa.

Whitelist de paths (não linta V001/V002):
- `tests/`, `migrations/`, `fixtures/` (test data e data migrations podem
  referenciar nomes de grupos por design)
- `apps/core/rbac/` (o próprio módulo RBAC, incluindo `policies.py` Epic 4.1)
- `apps/core/constants.py`, `apps/core/permissions.py`, `apps/core/rbac_helpers.py`
  (shims e data-scope constants)
- `scripts/rbac_lint.py`, `scripts/rbac_codemod.py` (o próprio lint e histórico)

V003 inverte a whitelist: SÓ migrations de `apps/core/` são lintadas, e apenas
aquelas com número > `D17_LEGACY_MIGRATIONS_MAX`.

Exit code:
- 0 se limpo
- 1 se alguma violação (CI falha)

Uso:
    python scripts/rbac_lint.py apps/core/
    python scripts/rbac_lint.py apps/           # scan tudo
"""

from __future__ import annotations

import ast
import pathlib
import re
import sys
from collections.abc import Iterable
from dataclasses import dataclass

# Classes `Is<Word>` permitidas (não-reduzíveis a HasPerm — ver RBAC_NAMING §3).
WHITELISTED_CLASS_NAMES: frozenset[str] = frozenset(
    {
        "IsOwnerOrPrivileged",  # object-level: checa obj.usuario
    }
)

# Substrings de path que isentam um arquivo do lint.
# Usamos substring (não exact) para cobrir variações (apps/core/tests vs
# apps/dev_tools/tests, etc).
WHITELIST_PATH_SUBSTRINGS: tuple[str, ...] = (
    "/tests/",
    "\\tests\\",
    "/migrations/",
    "\\migrations\\",
    "/fixtures/",
    "\\fixtures\\",
    "/apps/core/rbac/",
    "\\apps\\core\\rbac\\",
    # `apps/dev_tools/` é seed/admin tooling por design — comandos como
    # `seed_gerentes`, `seed_rbac`, `seed_e2e_users` criam e atribuem
    # grupos por nome, que é operação legítima de bootstrap, não authz.
    "/apps/dev_tools/",
    "\\apps\\dev_tools\\",
    "/scripts/rbac_lint.py",
    "\\scripts\\rbac_lint.py",
    "/scripts/rbac_codemod.py",
    "\\scripts\\rbac_codemod.py",
)

# Arquivos específicos whitelisted (shims + data-scope SSOT).
WHITELIST_EXACT_FILES: tuple[str, ...] = (
    "apps/core/constants.py",
    "apps/core/permissions.py",
    "apps/core/rbac_helpers.py",
)

# Kwargs de filter/exclude que indicam authz por nome de grupo.
GROUP_NAME_KWARGS: frozenset[str] = frozenset({"name", "name__in", "name__exact", "name__iexact"})

# D17 (2026-05-04): última migration de `apps/core/` aceita como histórico antes
# da ratificação da regra. Migrations com número > este valor disparam V003 se
# mutarem PermissaoFuncional.groups ou Group.permissions.
D17_LEGACY_MIGRATIONS_MAX: int = 82

# Métodos M2M que constituem mutação de atribuição grupo↔permissão.
M2M_MUTATION_METHODS: frozenset[str] = frozenset({"set", "add", "clear", "remove"})

# Atributos do lado da relação M2M que V003 protege. `capacidades` (LIB-64 PR 2): a função do setor dá poder.
M2M_PROTECTED_ATTRS: frozenset[str] = frozenset({"groups", "permissions", "capacidades"})


# V004/V005 (ADR-020, PR A): isentos de V004/V005 (V003 cobre migrations de apps/core/).
MUTATION_EXEMPT_PATH_SUBSTRINGS: tuple[str, ...] = ("/tests/", "/migrations/", "/apps/dev_tools/")

# V004: lados da M2M de grupo/capacidade (os métodos são os de M2M_MUTATION_METHODS). `capacidades` e o nome
# reverso `funcoes_setor`: a M2M `FuncaoSetor.capacidades` (LIB-64 PR 2), que dá poder.
GROUP_MUTATION_ATTRS: frozenset[str] = frozenset(
    {"groups", "user_set", "permissoes_funcionais", "capacidades", "funcoes_setor"}
)

# V004 ratchet: únicos arquivos que hoje mutam grupo ou capacidade (conferido por grep em 14/10/2026).
V004_ALLOWLIST: tuple[str, ...] = (
    "apps/core/serializers/usuario.py",  # lotação no form do superusuário (user.groups.set)
    "apps/core/views/admin.py",  # assign_groups e sync-members (superusuário)
    "apps/core/services/usuarios_import.py",  # coluna `grupos` do import de usuários
    "apps/core/services/export_contract_importer.py",  # papel → grupo no export-contract
    "apps/core/services/functional_permissions_seed.py",  # o seed É a matriz (dev e testes)
    "apps/core/services/funcoes_setor.py",  # funções do setor (LIB-64 PR 2): o único que grava as capacidades
)

# V005: métodos que criam EquipeGerencia, e os únicos arquivos que podem chamá-los.
EQUIPE_GERENCIA_CREATE_METHODS: frozenset[str] = frozenset(
    {"create", "get_or_create", "update_or_create", "bulk_create"}
)
V005_ALLOWLIST: tuple[str, ...] = (
    "apps/core/services/equipe_gerencia.py",
    "apps/core/services/equipe_gerencia_import.py",
    "apps/core/services/export_contract_importer.py",
)


# V006: arquivos de escopo (alcance por gerência) onde o setor não volta.
V006_ARQUIVOS: tuple[str, ...] = (
    "apps/core/services/solicitacao_scope.py",
    "apps/core/views_lookup.py",
    "apps/core/views_options.py",
    "apps/core/views_availability.py",
    "apps/core/views_availability_monthly.py",
    "apps/core/views_solicitacao.py",
    "apps/core/rbac/permissions.py",
    "apps/core/views_deslocamento.py",
    "apps/core/views/stats.py",
)
V006_ATRIBUTOS: frozenset[str] = frozenset({"setor", "setor_canonico"})
# Lookup ORM cujo segmento é `setor` ou `setor_canonico` (`setor__in`, `projeto__setor`, ...).
# Por segmentos, sem regex aninhada (CodeQL py/redos).
_V006_SO_LETRAS = re.compile(r"[a-z_]+")


def _v006_lookup_de_setor(texto: str) -> bool:
    return bool(_V006_SO_LETRAS.fullmatch(texto)) and any(seg in V006_ATRIBUTOS for seg in texto.split("__"))


V006_MENSAGEM = (
    "Setor (texto) no escopo. Desde o PR 9 o alcance é a gerência do projeto (`projeto.gerencia_id`, "
    "`EquipeGerencia.gerencias_de_atuacao`). Ver specs/backend/rbac.spec.md."
)


@dataclass(frozen=True)
class Violation:
    filepath: str
    lineno: int
    code: str
    message: str


class RBACLintVisitor(ast.NodeVisitor):
    """Varre um AST procurando violações V001/V002."""

    def __init__(self, filepath: pathlib.Path, source_lines: list[str]) -> None:
        self.filepath: pathlib.Path = filepath
        self.source_lines: list[str] = source_lines
        self.violations: list[Violation] = []

    # V002 — nomes de classe começando com Is<Upper>
    def visit_ClassDef(self, node: ast.ClassDef) -> None:
        name = node.name
        if name.startswith("Is") and len(name) > 2 and name[2].isupper() and name not in WHITELISTED_CLASS_NAMES:
            self.violations.append(
                Violation(
                    filepath=str(self.filepath),
                    lineno=node.lineno,
                    code="V002",
                    message=(
                        f"Classe '{name}' viola convenção RBAC. Formas canônicas:\n"
                        f"    1. Capability Policy Layer:  permission_classes = [CanXxx]\n"
                        f"    2. HasPerm direto:           permission_classes = [HasPerm('codename')]\n"
                        f"    3. DRF built-ins:            IsAuthenticated, AllowAny, IsAdminUser\n"
                        f"  Whitelist (não-reduzíveis): {sorted(WHITELISTED_CLASS_NAMES)}\n"
                        f"  Ver v2/docs/RBAC_NAMING.md §3 e §9 (Policy Resolution Rules)."
                    ),
                )
            )
        self.generic_visit(node)

    # V001 — groups.filter(name=...) ou equivalentes
    def visit_Call(self, node: ast.Call) -> None:
        if self._is_groups_filter_with_name_kw(node) and not self._has_noqa_marker(node.lineno):
            self.violations.append(
                Violation(
                    filepath=str(self.filepath),
                    lineno=node.lineno,
                    code="V001",
                    message=(
                        "user.groups.filter(name=...) é bypass do RBAC funcional. "
                        "Use user_has_any_perm(user, '<codename>') / HasPerm('<codename>'). "
                        "Se o uso for legítimo, adicione '# noqa: RBAC-<tipo>-allowed' na linha."
                    ),
                )
            )
        self.generic_visit(node)

    @staticmethod
    def _is_groups_filter_with_name_kw(node: ast.Call) -> bool:
        """True se `node` é `<expr>.groups.filter(name=...)` (ou variantes)."""
        func = node.func
        if not isinstance(func, ast.Attribute):
            return False
        if func.attr not in ("filter", "exclude"):
            return False
        inner = func.value
        if not isinstance(inner, ast.Attribute):
            return False
        if inner.attr != "groups":
            return False
        return any(kw.arg in GROUP_NAME_KWARGS for kw in node.keywords if kw.arg)

    def _has_noqa_marker(self, lineno: int) -> bool:
        """True se a linha tem '# noqa: RBAC-<tipo>-allowed'."""
        if lineno < 1 or lineno > len(self.source_lines):
            return False
        line = self.source_lines[lineno - 1]
        return "# noqa: RBAC-" in line and "-allowed" in line


class MigrationLintVisitor(ast.NodeVisitor):
    """Varre o AST de uma migration procurando violações V003.

    Pega chamadas tipo:
        perm.groups.set(groups)        # PermissaoFuncional.groups (reverse M2M)
        group.permissions.add(perm)    # Group.permissions (forward M2M)
        obj.groups.clear()
    """

    def __init__(self, filepath: pathlib.Path, source_lines: list[str]) -> None:
        self.filepath: pathlib.Path = filepath
        self.source_lines: list[str] = source_lines
        self.violations: list[Violation] = []

    def visit_Call(self, node: ast.Call) -> None:
        if self._is_m2m_mutation(node) and not self._has_noqa_marker(node.lineno):
            self.violations.append(
                Violation(
                    filepath=str(self.filepath),
                    lineno=node.lineno,
                    code="V003",
                    message=(
                        "Mutação de PermissaoFuncional.groups / Group.permissions em "
                        "migration nova sem marcador. Desde a D4 do ADR-020 a matriz "
                        "Grupo × Capability muda só por PR, numa migration de dados que "
                        "acompanha a mudança do seed (functional_permissions_seed.py). "
                        "Sendo essa a intenção, adicione "
                        "'# noqa: RBAC-migration-allowed' na linha."
                    ),
                )
            )
        self.generic_visit(node)

    @staticmethod
    def _is_m2m_mutation(node: ast.Call) -> bool:
        """True se `node` é `<expr>.<groups|permissions>.<set|add|clear>(...)`."""
        func = node.func
        if not isinstance(func, ast.Attribute):
            return False
        if func.attr not in M2M_MUTATION_METHODS:
            return False
        inner = func.value
        if not isinstance(inner, ast.Attribute):
            return False
        return inner.attr in M2M_PROTECTED_ATTRS

    def _has_noqa_marker(self, lineno: int) -> bool:
        """True se a linha tem '# noqa: RBAC-migration-allowed'."""
        if lineno < 1 or lineno > len(self.source_lines):
            return False
        line = self.source_lines[lineno - 1]
        return "# noqa: RBAC-migration-allowed" in line


class MutationLintVisitor(ast.NodeVisitor):
    """V004 (mutação de grupo/capacidade) e V005 (criação de EquipeGerencia) fora da allowlist."""

    def __init__(self, filepath: pathlib.Path, *, check_v004: bool, check_v005: bool) -> None:
        self.filepath: pathlib.Path = filepath
        self.check_v004: bool = check_v004
        self.check_v005: bool = check_v005
        self.violations: list[Violation] = []

    def visit_Call(self, node: ast.Call) -> None:
        func = node.func
        if self.check_v004 and self._is_group_mutation(func):
            self._add(
                node,
                "V004",
                "Mutação de grupo ou capacidade (M2M ou tabela `through`) fora da allowlist. "
                "Grupo e capacidade dão poder: use um caminho existente (superusuário, auditado) "
                "ou, para a matriz, uma migration de dados em PR (D4). Ver V004_ALLOWLIST.",
            )
        if self.check_v005 and self._is_equipe_gerencia_creation(func):
            self._add(
                node,
                "V005",
                "Criação de EquipeGerencia fora de V005_ALLOWLIST. Vínculo pode dar "
                "poder (aprovador, pacote do perfil): use os serviços de equipe_gerencia.",
            )
        self.generic_visit(node)

    @staticmethod
    def _is_group_mutation(func: ast.expr) -> bool:
        """`<x>.<lado>.add|set|remove|clear(...)` ou `<x>.<lado>.through.objects.create|...(...)`."""
        if not isinstance(func, ast.Attribute) or not isinstance(func.value, ast.Attribute):
            return False
        inner = func.value
        if func.attr in M2M_MUTATION_METHODS and inner.attr in GROUP_MUTATION_ATTRS:
            return True
        through = inner.value
        return (
            func.attr in EQUIPE_GERENCIA_CREATE_METHODS
            and inner.attr == "objects"
            and isinstance(through, ast.Attribute)
            and through.attr == "through"
            and isinstance(through.value, ast.Attribute)
            and through.value.attr in GROUP_MUTATION_ATTRS
        )

    @staticmethod
    def _is_equipe_gerencia_creation(func: ast.expr) -> bool:
        """`[mod.]EquipeGerencia(...)`, `[mod.]EquipeGerencia.objects.<criar>(...)` ou `<x>.equipes.<criar>(...)`.

        `equipes` é o related_name dos dois FKs de EquipeGerencia (gerencia e usuario).
        """
        if _simple_name(func) == "EquipeGerencia":
            return True
        if not isinstance(func, ast.Attribute) or func.attr not in EQUIPE_GERENCIA_CREATE_METHODS:
            return False
        inner = func.value
        if not isinstance(inner, ast.Attribute):
            return False
        return inner.attr == "equipes" or (inner.attr == "objects" and _simple_name(inner.value) == "EquipeGerencia")

    def _add(self, node: ast.Call, code: str, message: str) -> None:
        self.violations.append(Violation(filepath=str(self.filepath), lineno=node.lineno, code=code, message=message))


class SetorNoEscopoVisitor(ast.NodeVisitor):
    """V006: atributo, argumento nomeado ou string que usa o setor num arquivo de escopo."""

    def __init__(self, filepath: pathlib.Path) -> None:
        self.filepath: pathlib.Path = filepath
        self.violations: list[Violation] = []

    def visit_Attribute(self, node: ast.Attribute) -> None:
        if node.attr in V006_ATRIBUTOS:
            self._add(node.lineno)
        self.generic_visit(node)

    def visit_keyword(self, node: ast.keyword) -> None:
        if node.arg is not None and _v006_lookup_de_setor(node.arg):
            self._add(node.value.lineno)
        self.generic_visit(node)

    def visit_Constant(self, node: ast.Constant) -> None:
        if isinstance(node.value, str) and _v006_lookup_de_setor(node.value):
            self._add(node.lineno)

    def _add(self, lineno: int) -> None:
        self.violations.append(
            Violation(filepath=str(self.filepath), lineno=lineno, code="V006", message=V006_MENSAGEM)
        )


def _simple_name(node: ast.expr) -> str | None:
    """`Nome` → "Nome"; `mod.Nome` → "Nome"; outro nó → None."""
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute):
        return node.attr
    return None


def _in_allowlist(path: pathlib.Path, allowlist: tuple[str, ...]) -> bool:
    posix = path.as_posix()
    return any(posix == rel or posix.endswith("/" + rel) for rel in allowlist)


def _is_core_migration(path: pathlib.Path) -> bool:
    """True se `path` é uma migration de `apps/core/migrations/`."""
    posix = path.as_posix()
    return "/apps/core/migrations/" in posix and path.suffix == ".py" and path.stem != "__init__"


def _migration_number(path: pathlib.Path) -> int | None:
    """Extrai o prefixo numérico de uma migration (`0083_xxx.py` → 83)."""
    stem = path.stem
    head = stem.split("_", 1)[0]
    try:
        return int(head)
    except ValueError:
        return None


def _is_path_whitelisted(path: pathlib.Path, root: pathlib.Path) -> bool:
    """True se `path` está na whitelist (não deve ser lintado)."""
    path_str = str(path).replace("\\", "/")
    # Substrings (cobre dirs em qualquer nível)
    if any(s.replace("\\", "/") in path_str for s in WHITELIST_PATH_SUBSTRINGS):
        return True
    # Arquivos exatos — normalizar relativo ao root
    try:
        rel = path.relative_to(root).as_posix()
    except ValueError:
        rel = path.as_posix()
    if rel in WHITELIST_EXACT_FILES:
        return True
    # Casos onde o user passa o próprio arquivo — cheque por suffix
    return any(rel.endswith("/" + f) or rel == f for f in WHITELIST_EXACT_FILES)


def check_file(path: pathlib.Path, root: pathlib.Path) -> list[Violation]:
    # Migrations de apps/core/ rodam apenas V003 (com cutoff D17); ignoram V001/V002.
    if _is_core_migration(path):
        number = _migration_number(path)
        if number is None or number <= D17_LEGACY_MIGRATIONS_MAX:
            return []
        try:
            source = path.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            return []
        try:
            tree = ast.parse(source, filename=str(path))
        except SyntaxError:
            return []
        migration_visitor = MigrationLintVisitor(path, source.splitlines())
        migration_visitor.visit(tree)
        return migration_visitor.violations

    posix = path.as_posix()
    mutation_exempt = any(s in posix for s in MUTATION_EXEMPT_PATH_SUBSTRINGS)
    check_v004 = not mutation_exempt and not _in_allowlist(path, V004_ALLOWLIST)
    check_v005 = not mutation_exempt and not _in_allowlist(path, V005_ALLOWLIST)
    check_v001 = not _is_path_whitelisted(path, root)
    check_v006 = _in_allowlist(path, V006_ARQUIVOS)
    if not (check_v001 or check_v004 or check_v005 or check_v006):
        return []
    try:
        source = path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        return []
    try:
        tree = ast.parse(source, filename=str(path))
    except SyntaxError:
        return []
    violations: list[Violation] = []
    if check_v001:
        visitor = RBACLintVisitor(path, source.splitlines())
        visitor.visit(tree)
        violations.extend(visitor.violations)
    if check_v004 or check_v005:
        mutation_visitor = MutationLintVisitor(path, check_v004=check_v004, check_v005=check_v005)
        mutation_visitor.visit(tree)
        violations.extend(mutation_visitor.violations)
    if check_v006:
        setor_visitor = SetorNoEscopoVisitor(path)
        setor_visitor.visit(tree)
        violations.extend(setor_visitor.violations)
    return violations


def iter_py_files(root: pathlib.Path) -> Iterable[pathlib.Path]:
    if root.is_file():
        if root.suffix == ".py":
            yield root
        return
    for py in root.rglob("*.py"):
        yield py


def main(argv: list[str]) -> int:
    if len(argv) < 2:
        print("Uso: python scripts/rbac_lint.py <dir_ou_arquivo>", file=sys.stderr)
        return 2
    target = pathlib.Path(argv[1]).resolve()
    if not target.exists():
        print(f"Path não encontrado: {target}", file=sys.stderr)
        return 2

    root = target if target.is_dir() else target.parent
    violations: list[Violation] = []
    for py_file in iter_py_files(target):
        violations.extend(check_file(py_file, root))

    if not violations:
        print("OK RBAC lint: 0 violacoes")
        return 0

    print(f"X RBAC lint: {len(violations)} violacao(oes):", file=sys.stderr)
    for v in violations:
        rel = pathlib.Path(v.filepath)
        try:
            rel = rel.relative_to(pathlib.Path.cwd())
        except ValueError:
            pass
        print(f"  {rel}:{v.lineno} [{v.code}] {v.message}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
