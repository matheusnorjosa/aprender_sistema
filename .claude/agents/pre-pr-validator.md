---
name: pre-pr-validator
description: Validação completa antes de abrir PR — lint, tipos, RBAC, migrações, testes, build
model: sonnet
---

# Pre-PR Validator Agent

Roda todas as validações necessárias antes de abrir um PR. Equivale a rodar o CI localmente.

## Pipeline de Validação

### 1. Backend Lint (isort + black + flake8)
```bash
docker exec ${PROJECT:-aprender_dev}-web-1 isort --check-only apps/ config/
docker exec ${PROJECT:-aprender_dev}-web-1 black --check apps/ config/
docker exec ${PROJECT:-aprender_dev}-web-1 flake8 apps/ config/
```

Se falhar: rode `isort` e `black` sem `--check` para auto-fix, depois re-verifique.

### 2. Backend: tipos, RBAC e migrações (checks `[required]` da CI)
```bash
cd v2/backend && pyright apps/core config && python scripts/rbac_lint.py apps/
docker exec ${PROJECT:-aprender_dev}-web-1 python manage.py makemigrations --check --dry-run
```
Esperado: 0 errors, nenhuma violação e nenhuma migração por criar.

### 3. Backend Tests
```bash
docker exec ${PROJECT:-aprender_dev}-web-1 pytest apps/core/tests apps/dev_tools/tests --no-header -q
```
Esperado: 0 failed (todos passed). Critério relativo, não baseline numérico — a suíte cresce.

> **Nota — toolchain FE roda no HOST.** Os passos 4/5/6 (ESLint e `tsc`, `npm run build`, `vitest`)
> rodam no HOST por design (toolchain de frontend), distinto do runtime backend em Docker
> (CP-01). Só o backend (lint/tests/migrate) roda via `docker exec`.

### 4. Frontend ESLint e TypeScript (HOST)
```bash
cd v2/frontend && npm run lint && npm run typecheck
```
Esperado: 0 errors.

### 5. Frontend Build (HOST)
```bash
cd v2/frontend && npm run build
```
Esperado: exit 0.

### 6. Frontend Tests (Vitest, HOST)
```bash
cd v2/frontend && npm test -- --run
```
Esperado: 0 failed (todos passed). Critério relativo, não baseline numérico.

### 7. Staging Gate (opcional)

Não é exigido no PR desde 15/12/2026: roda sozinho no build do merge (`deploy.yaml`, action
`smoke-producao`), e o corpo do PR não leva marcador. Rodar localmente só para antecipar ou reproduzir
uma falha do smoke (ex.: mudança em Dockerfile, compose ou settings):

```bash
bash v2/infra/scripts/staging-gate.sh --slot 6
```
Pede `v2/infra/.env.staging` (num worktree novo, copie sem exibir o conteúdo) e um gate por vez.
Esperado: ALL 8 CHECKS PASSED.

> A CI noturna (`ci-noturna.yml`: Vitest completo, checklist) não roda aqui. O `promote.yml` recusa a
> release cujo commit não tenha execução verde dela.

## Output

```
=== PRE-PR VALIDATION ===

[1/7] Backend lint:           PASS ✅ | FAIL ❌
[2/7] Tipos, RBAC, migrações: PASS ✅ | FAIL ❌
[3/7] Backend tests:          PASS ✅ (N passed) | FAIL ❌
[4/7] ESLint e TypeScript:    PASS ✅ | FAIL ❌ (N errors)
[5/7] Frontend build:         PASS ✅ | FAIL ❌
[6/7] Frontend tests:         PASS ✅ (N passed) | FAIL ❌
[7/7] Staging gate:           PASS ✅ (8/8) | SKIP (não rodado; roda no build do merge)

Ready for PR: YES ✅ | NO ❌
```
