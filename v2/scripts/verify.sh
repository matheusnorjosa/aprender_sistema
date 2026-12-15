#!/usr/bin/env bash
# verify.sh — verificação local antes de entregar. Use pelo Makefile (em v2/):
#
#   make verify                              # completo, como a CI do PR
#   make verify-fast                         # só o que mudou desde a main
#   make verify-fast T=apps/core/tests/test_x.py    # idem, com estes testes
#
# Backend roda no container que monta ESTE checkout (nunca por nome fixo); frontend roda no host.
# Segue até o fim e resume: FALHOU em qualquer passo = saída 1. PULOU não é aprovação.
# Variáveis: PYTEST_N (default auto; use 2 com outras sessões rodando testes).
#
# Fora daqui: Vitest completo e checklist (CI noturna) e o smoke das imagens (build do merge).
set -uo pipefail

MODO=completo
if [ "${1:-}" = "--fast" ]; then
  MODO=rapido
  shift
fi
TESTES="$*"

RAIZ="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)" || exit 1
FALHAS=()
PULADOS=()

passo() {
  local nome="$1"
  shift
  printf '\n=== %s\n' "$nome"
  "$@" || FALHAS+=("$nome")
}

pular() {
  printf '\n=== %s: PULOU (%s)\n' "$1" "$2"
  PULADOS+=("$1: $2")
}

# --- o que mudou desde a main (inclui não commitado e não rastreado) ---------
BASE="$(git -C "$RAIZ" merge-base HEAD origin/main 2>/dev/null || echo HEAD)"
MUDADOS="$({
  git -C "$RAIZ" diff --name-only --diff-filter=ACMRD "$BASE"
  git -C "$RAIZ" ls-files --others --exclude-standard
} | sort -u)"

mudou() { printf '%s\n' "$MUDADOS" | grep -qE "$1"; }

# Arquivos que mudaram e ainda existem, relativos à pasta $1, filtrados por $2.
existentes() {
  printf '%s\n' "$MUDADOS" | sed -n "s#^$1/##p" | grep -E "$2" | while read -r f; do
    [ -f "$RAIZ/$1/$f" ] && printf '%s\n' "$f"
  done
}

# --- backend (container) -----------------------------------------------------
# O Docker Desktop devolve a origem do mount como C:\..., /c/... ou /run/desktop/mnt/host/c/...
normalizar() {
  printf '%s' "$1" | tr '\\' '/' | tr '[:upper:]' '[:lower:]' |
    sed -E 's#^/run/desktop/mnt/host/([a-z])/#\1:/#; s#^/([a-z])/#\1:/#; s#/+$##'
}

achar_container() {
  local alvo id origem
  alvo="$(normalizar "$RAIZ/v2/backend")"
  for id in $(docker ps -q --filter label=com.docker.compose.service=web); do
    origem="$(docker inspect "$id" --format '{{range .Mounts}}{{if eq .Destination "/app"}}{{.Source}}{{end}}{{end}}')"
    if [ "$(normalizar "$origem")" = "$alvo" ]; then
      printf '%s' "$id"
      return 0
    fi
  done
  return 1
}

# Mesmo ambiente do .github/workflows/_backend-test.yml. Só caminhos relativos vão para o
# container: um caminho do Windows cria a pasta "C:" em v2/backend e quebra o build do gate.
no_container() {
  MSYS_NO_PATHCONV=1 docker exec -w /app \
    -e ENVIRONMENT=testing -e DEBUG=0 -e SECRET_KEY=test-secret-key-for-ci-only \
    -e TZ=America/Fortaleza -e REQUIRE_DOCKER=0 \
    -e GCAL_CLIENT=fake -e GCAL_AUTH_MODE=service_account -e GCAL_SEND_UPDATES=none \
    -e FEATURE_AUTO_APPLY_ENABLED=false \
    -e PYTHONDONTWRITEBYTECODE=1 -e COVERAGE_CORE=sysmon -e COVERAGE_FILE=/tmp/.coverage.verify \
    "$CONTAINER" "$@"
}

testes_completos() {
  local ok=0 n="${PYTEST_N:-auto}"
  no_container pytest -q --tb=short apps/core/tests -n "$n" --dist loadscope --no-migrations \
    --create-db --cov=apps --cov-report= || ok=1
  no_container pytest -q --tb=short apps/dev_tools/tests -n "$n" --dist loadscope --no-migrations \
    --create-db --cov=apps --cov-append --cov-report= || ok=1
  no_container coverage report --fail-under=85 | tail -3 || ok=1
  return $ok
}

backend_completo() {
  # /app/data/csv-import é montado de fora de v2/backend: a CI não o checa, aqui também não.
  passo "black" no_container black --check --diff --extend-exclude /data/csv-import/ .
  passo "isort" no_container isort --check-only --diff --extend-skip-glob '*/data/csv-import/*' .
  passo "flake8" no_container flake8 apps/ config/
  passo "pyright" no_container pyright apps/core config
  passo "rbac-lint" no_container python scripts/rbac_lint.py apps/
  passo "bandit" no_container bandit -q -r apps/ --skip B101,B601 -ll
  passo "import-linter" no_container python scripts/run_import_linter.py
  passo "makemigrations --check" no_container python manage.py makemigrations --check --dry-run
  passo "pytest + cobertura 85%" testes_completos
}

backend_rapido() {
  local py tipos testes
  mapfile -t py < <(existentes v2/backend '\.py$' | grep -vE '(^|/)migrations/')
  mapfile -t tipos < <(printf '%s\n' "${py[@]}" | grep -E '^(apps/core|config)/')
  if [ -n "$TESTES" ]; then
    read -ra testes <<<"$TESTES"
  else
    mapfile -t testes < <(printf '%s\n' "${py[@]}" | grep -E '(^|/)test_[^/]*\.py$')
  fi

  if [ -n "${py[0]:-}" ]; then
    passo "black" no_container black --check --diff "${py[@]}"
    passo "isort" no_container isort --check-only --diff "${py[@]}"
    passo "flake8" no_container flake8 "${py[@]}"
  fi
  if [ -n "${tipos[0]:-}" ]; then
    passo "pyright" no_container pyright "${tipos[@]}"
  fi
  passo "rbac-lint" no_container python scripts/rbac_lint.py apps/
  passo "makemigrations --check" no_container python manage.py makemigrations --check --dry-run
  if [ -n "${testes[0]:-}" ]; then
    passo "pytest" no_container pytest -q --tb=short --no-migrations "${testes[@]}"
  else
    pular "pytest" "nenhum teste mudou; os testes do módulo não são inferidos, passe T=caminho"
  fi
}

# --- frontend (host) ---------------------------------------------------------
vitest_afetados() {
  local src testes guardas ok=0
  if mudou '^v2/frontend/(package(-lock)?\.json|vite\.config|vitest\.config|tsconfig)'; then
    npx vitest run
    return
  fi
  mapfile -t src < <(existentes v2/frontend '^src/')
  mapfile -t testes < <(printf '%s\n' "${src[@]}" | grep -E '\.(test|spec)\.[jt]sx?$')
  if [ -n "${src[0]:-}" ]; then
    npx vitest related --run --passWithNoTests "${src[@]}" || ok=1
  fi
  if [ -n "${testes[0]:-}" ]; then
    npx vitest run "${testes[@]}" || ok=1
  fi
  # Testes que leem o disco não aparecem no `related`: rodam sempre, como na CI.
  mapfile -t guardas < <(grep -rlE 'readFileSync|readdirSync|import\.meta\.glob|fs/promises' src \
    --include='*.test.ts' --include='*.test.tsx' | sort)
  if [ -n "${guardas[0]:-}" ]; then
    npx vitest run "${guardas[@]}" || ok=1
  fi
  return $ok
}

frontend_completo() {
  passo "typecheck" npm run -s typecheck
  passo "eslint" npm run -s lint
  passo "check:ts-only" npm run -s check:ts-only
  passo "check:brand-colors" npm run -s check:brand-colors
  passo "ratchet de casts (auto-teste)" node --test scripts/check-unknown-casts.test.mjs
  passo "check:unknown-casts" npm run -s check:unknown-casts
  passo "deps:check" npm run -s deps:check
  passo "vitest afetados" vitest_afetados
  passo "build" npm run -s build
  passo "size" npm run -s size
}

frontend_rapido() {
  local lintar
  mapfile -t lintar < <(existentes v2/frontend '^src/.*\.tsx?$')
  passo "typecheck" npm run -s typecheck
  if [ -n "${lintar[0]:-}" ]; then
    passo "eslint" npx eslint "${lintar[@]}"
  fi
  passo "check:unknown-casts" npm run -s check:unknown-casts
  passo "vitest afetados" vitest_afetados
}

# --- execução ----------------------------------------------------------------
echo "verify ($MODO) em $RAIZ"

if [ "$MODO" = completo ] || mudou '^v2/(backend|infra)/'; then
  if CONTAINER="$(achar_container)"; then
    if [ "$MODO" = completo ]; then backend_completo; else backend_rapido; fi
  else
    printf '\n=== backend: nenhum container web monta %s\n' "$RAIZ/v2/backend"
    echo "    Suba o deste checkout (slot livre N):"
    echo "    cd v2 && source infra/scripts/worktree-env.sh N && make up"
    FALHAS+=("backend: sem container deste checkout")
  fi
else
  pular "backend" "nada mudou em v2/backend ou v2/infra"
fi

if [ "$MODO" = completo ] || mudou '^v2/frontend/'; then
  NODE_PEDIDO="$(tr -dc '0-9.' <"$RAIZ/v2/frontend/.nvmrc" | cut -d. -f1)"
  NODE_ATUAL="$(node -v | tr -d 'v' | cut -d. -f1)"
  [ "$NODE_PEDIDO" = "$NODE_ATUAL" ] ||
    echo "aviso: Node $NODE_ATUAL no host; o projeto e a CI usam $NODE_PEDIDO (.nvmrc)"
  cd "$RAIZ/v2/frontend" || exit 1
  if [ "$MODO" = completo ]; then frontend_completo; else frontend_rapido; fi
else
  pular "frontend" "nada mudou em v2/frontend"
fi

printf '\n---------- resumo (%s)\n' "$MODO"
for p in "${PULADOS[@]:-}"; do [ -n "$p" ] && echo "PULOU  $p"; done
if [ "${#FALHAS[@]}" -gt 0 ]; then
  for f in "${FALHAS[@]}"; do echo "FALHOU $f"; done
  exit 1
fi
echo "OK: todos os passos executados passaram"
