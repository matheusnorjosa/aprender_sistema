# Referência — workflows do `.github/workflows/`

Consultado sob demanda pela skill `ci-github-actions`. Nomes (`name:`) e arquivo reais.

## Backend / orquestração

- **`ci.yaml`** — *CI – Continuous Integration*. Orquestrador. `backend-impact` (gate de impacto) → `lint`, `rbac-lint`, `backend-tests-core` + `backend-tests-devtools` (via reusable; agregados em `[backend] backend tests (runner)`), `backend-migrate-integrity`, `backend-typecheck` (pyright), o agregador `[backend] tests` e o check exigido `[required] backend` (o `docker-parity-backend` roda na CI noturna). Faz `coverage combine` (≥85%) e upload Codecov (guarded por token).
- **`_backend-test.yml`** — *Backend Test (reusable)*. Consumido pelo `ci.yaml`. Roda `pytest -n auto --dist loadscope`. Input `run_migrations` (default true) gateia o passo `manage.py migrate`; o gate core/devtools passa `run_migrations:false` + `--no-migrations`.

## Frontend

- **`frontend-ci.yml`** — *frontend-ci*. Portão por pasta (`changes`), `[frontend] build/lint do frontend` (agregador de lint/build e do Vitest do que o PR muda), `[frontend] react doctor quality gate` (exige `--offline`) e o check exigido `[required] frontend`. O `size-limit` roda no build e bloqueia; Lighthouse e relatório no PR saíram em 15/12/2026.
- **`ci-noturna.yml`** — *CI noturna* (a cada merge na `main` via `push`, exceto merge só de docs ou de agente (`paths-ignore`, a mesma lista do `deploy.yaml`), mais `schedule` 03:17 como rede e `workflow_dispatch`). Vitest completo em 3 partes com o piso de cobertura, checklist (meta, a11y, security) em 3 partes, docker parity do backend e `[nightly] veredito`, que abre/fecha a issue "CI noturna vermelha". Condição do `promote.yml`.

## Segurança / supply-chain

- **`security-scan.yml`** — *Security Scan*. `[weekly] Container Scan` (Trivy; só na rodada semanal, chamado pelo `semanal.yml`, desde o P11 — a cada merge, quem barra é o Trivy do `deploy.yaml`), `[seguranca] Secret Detection` (Gitleaks), Bandit, `[seguranca] Python Dependencies`, `[seguranca] Frontend Dependencies`, `[seguranca] dependency review` (só PR), juntados no check exigido `[required] seguranca`. Safety e OpenSSF Scorecard saíram em 15/12/2026 (o pip-audit é o gate de CVE Python). CVE de SO no Trivy → cache-bust `apt/apk upgrade` por `GIT_SHA` no `Dockerfile.prod`. Absorveu o `dependency-review-scorecard.yml` (apagado no Plano 25).
- **`strict-security-headers.yml`** — *Strict Security Headers*. Valida headers de segurança (CSP/HSTS/etc.) da produção, chamado toda semana pelo `semanal.yml` (ou manual); o alvo padrão está no próprio YAML e, sem alvo, falha (não pula).
- **`semanal.yml`** — *Semanal* (Plano 25). Segunda 06:47 (Fortaleza) e manual: chama o `security-scan.yml` e o `strict-security-headers.yml`, e o `[weekly] veredito` abre ou fecha a issue "Verificação semanal vermelha" pela ação `avisar-falha`. Workflow chamado usa grupo de `concurrency` com nome literal (lá dentro `github.workflow` é o do chamador).
- **`slsa-provenance.yml`** — *SLSA Provenance and Signing*. Proveniência/assinatura de artefatos. Só `workflow_call`, chamado pelo job `sign` do `deploy.yaml` (`release: published` e `workflow_dispatch` saíram em 15/12/2026: nunca dispararam com sucesso).

## Docs / arquitetura

- **`pr-guardrails.yml`** — *pr-guardrails* (Plano 25). **Sem path filter** no gatilho; portão `[guardrails] o que mudou` no `if:` dos jobs. `[guardrails] docs (links, frontmatter, ADRs, âncoras, instruções, drift)` (roda `scripts/check_doc_links.py`, `scripts/check_doc_frontmatter.py` e os demais checadores de docs) e `[guardrails] arquitetura (import-linter + dependency-cruiser)` em todo PR; `[guardrails] drift da matriz RBAC` (PR que toca `apps/core/rbac/matrix.py` ou `v2/docs/rbac_authorization_matrix.md`), `[guardrails] bats do deployer` (`v2/infra/deployer/**`), `[guardrails] bats do staging gate` (`staging-gate*.sh`, `smoke_test_staging.sh`, `restore_db.sh`), `[guardrails] mkdocs (docs/)` (`mkdocs build --strict`) e `[guardrails] actionlint` quando a pasta deles muda. Check exigido: `[required] guardrails`. Substitui `docs-quality.yml`, `architecture-guardrails.yml`, `rbac-doc-drift.yml`, `deployer-bats.yml`, `staging-gate-bats.yml` e `docs.yml`, apagados.

## Gate de processo / deploy

- **`staging-gate-audit.yml`** — *Staging Gate Evidence*. `[required]`. Roda em todo PR para `main` (sem `paths:`); o escopo é decidido por `v2/infra/scripts/staging-gate-scope.sh` (runtime de backend, frontend `src/`/`public/`/`Dockerfile.prod` e compose/Dockerfile de infra, menos arquivos de teste). O diff é contra o 1º pai do commit de merge (a `main` atual, #2064); sem commit de merge, exige o gate. No escopo, exige os 3 marcadores literais no corpo do PR (ver SKILL.md). Toda edição do PR (`edited`) re-roda, de propósito: pular a edição só de título criaria um check `skipped`, que conta como sucesso e substituiria a rodada vermelha.
- **`deploy.yaml`** — *Build, sign and release (main)*. Pós-merge: build/scan/push no Docker Hub, **assina** (cosign keyless + SLSA), cria tag imutável + GitHub Release. Merge só de docs ou de agente (`**/*.md`, `docs/`, `v2/docs/`, `.claude/`, `.agents/`, `mkdocs.yml`) não dispara (`paths-ignore`, a mesma lista do push do `ci-noturna.yml`). **NÃO deploya** — o job `deploy` (PUT ao `:9443` público) foi deletado na Fase 4 do ADR-018 (#1516).
- **`promote.yml`** — *Promote*. `workflow_dispatch`, gated no Environment `production` (required reviewer). Resolve tag→digest (com retry: o Docker Hub flaka), exige imagens assinadas (gate duro em `.github/workflows/promote.yml:139`), assina o `production.json` e publica no branch protegido `deploy-pointer`. Na VM01 (systemd ~60s) o `aprender-deployer` **lê e verifica** o ponteiro; quem **aplica** — o `PUT` por digest em `127.0.0.1:9443` — é o `aprender-applier`, o único que detém o token do Portainer. É separação de privilégio (decisão #4 do ADR-018): o deployer parseia dado vindo da internet e por isso **não** tem o token. A confirmação é feita de dentro da VM, o que a torna imune ao *false-red* do `:9443`.

## Monitoramento (não bloqueia merge)

- **`backend-xdist-canary.yml`** — *Backend xdist Canary (non-blocking)*. 4 matrix runs de `pytest apps` num banco **migrado** (o gate roda `--no-migrations`). O alerta vai para uma issue aberta pelo `github-actions[bot]` com o marcador `<!-- as-xdist-canary -->`: run com falha abre ou comenta; só run completo e limpo da `main`, sem `extra_pytest_args`, fecha.

(O `agent-browser-smoke.yml` foi removido no #1933, por ser smoke redundante.)

## Outros

- **`release-notes-producao.yml`** — *Notas de producao (Release promovida)*. `workflow_run` depois do `promote.yml`.

## Composite actions (`.github/actions/`)

- **`setup-python-deps/action.yml`** — instala deps Python (`requirements*.txt`). **No `BACKEND_IMPACT_REGEX`?** — gap conhecido (#1459): editar essa action sozinha pode dar false-green no gate.
- **`setup-node-deps/action.yml`** — instala deps Node/npm.
