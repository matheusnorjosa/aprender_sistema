---
name: ci-github-actions
description: CI/CD do AS v2 (GitHub Actions). Use ao editar workflows, destravar checks [required], preparar PR para o staging gate, debugar CI vermelha, ou mexer no deploy. Cobre os gates obrigatorios, os 3 marcadores do staging-gate, pytest --no-migrations e os flakes recorrentes.
---

# CI/CD — Aprender Sistema v2 (GitHub Actions)

> **Merge na `main` NÃO deploya** (ADR-018, 2026-07-10). O merge produz um artefato assinado e
> *promovível*; produção só muda por promoção humana (`promote.yml` + Environment `production`).
> CI verde continua não sendo burocracia — é o que decide se existe artefato promovível.
> ~~"Merge na `main` = deploy direto pra prod via Portainer"~~ era o **ADR-010**, **revogado**: os
> jobs `deploy` e `validate_existing_tag` foram **deletados** no **#1516**.
> SSOT do fluxo: [`v2/docs/specs/infra/ci.spec.md`](../../../v2/docs/specs/infra/ci.spec.md). Detalhe por-workflow: [reference/workflows.md](reference/workflows.md).

## Arquitetura

- **`ci.yaml`** orquestra o backend: `backend-impact` decide se a suíte roda (PR sem impacto em backend pula os jobs pesados); chama o reusable **`_backend-test.yml`** para `backend-tests-core` e `backend-tests-devtools` (`-n auto --dist loadscope`; o agregador é `[backend] backend tests (runner)`), faz `coverage combine` (gate **≥85%**) e roda `backend-migrate-integrity`; o check exigido é `[required] backend`.
- **`frontend-ci.yml`**: portão por pasta (`changes`: PR sem frontend pula os jobs pesados), build/lint, react-doctor (exige `--offline`), Vitest só do que o PR muda (`vitest related` + testes alterados + as guardas que leem o disco; dependência/config mudou = suíte toda em 3 partes) e o `size-limit` no build (bloqueia). Lighthouse e relatório no PR saíram em 15/12/2026.
- **`ci-noturna.yml`** (P11, 07–08/12/2026): Vitest completo com o piso de cobertura, o checklist (meta/a11y/security) e o docker parity do backend saíram do PR e rodam depois de cada merge na `main` que muda código (merge só de docs ou de agente não dispara, nem o `deploy.yaml`; em rajada, só a ponta); o agendado das 03:17 é rede de segurança e pula se o último commit que mudou código (o do último build do `deploy.yaml`) já está verde. Vermelho abre a issue "CI noturna vermelha"; verde fecha. O `promote.yml` exige essa execução verde no commit da release.
- Segurança/infra: `security-scan.yml` (inclui dependency review; Safety e Scorecard saíram em 15/12/2026), `pr-guardrails.yml` (docs, arquitetura, drift da matriz RBAC, bats, mkdocs, actionlint), `strict-security-headers.yml` e `semanal.yml` (que chama este e a rodada semanal do `security-scan.yml`), `staging-gate-audit.yml`.
- **`deploy.yaml`** (*Build, sign and release*): pós-merge, **não deploya** — build/scan/push + cosign + tag/release. Prod muda por `promote.yml` (gate `production`) + agente pull-based na VM01 (ADR-018).
- Monitoramento agendado (não bloqueia): `backend-xdist-canary.yml`.

## Checks `[required]` (precisam estar verdes p/ merge)

No ruleset `Protect main` (5, conferido em 09/12/2026, Plano 25; strict "branch atualizada" **desligado**). Cada workflow de PR tem um agregador `[required] X` com `if: always()`, e o ruleset exige só os agregadores: `[required] backend` (`ci.yaml`: `[backend] tests`, que agrega `backend impact`, `backend tests (runner)`, `backend typecheck (pyright)` e `backend migrate-integrity`; `[backend] lint`; `[backend] backend rbac-lint`; `prod compose contract`) · `[required] frontend` (`frontend-ci.yml`: `[frontend] build/lint do frontend`, agregador de `frontend lint e build` e do Vitest; `[frontend] react doctor quality gate`) · `[required] seguranca` (`security-scan.yml`: `[seguranca] Python Dependencies`, `Frontend Dependencies`, `Secret Detection`, `dependency review`) · `[required] guardrails` (`pr-guardrails.yml`: `[guardrails] docs (...)` e `[guardrails] arquitetura (...)` em todo PR; drift da matriz RBAC, bats, mkdocs e actionlint quando a pasta muda) · `[required] staging gate evidence`. Fora do PR: `docker parity` (CI noturna) e `Container Scan` (semanal; o Trivy do `deploy.yaml` barra a tag a cada merge). Lista viva: `gh api repos/matheusnorjosa/aprender_sistema/rulesets/14563257`; política: `docs/operations/ci-check-policy.md`.

> Se `backend-impact` der `backend_changed=false`, os jobs de teste backend ficam **skipping** (correto p/ PR que não toca `v2/backend/`) e o agregador `[backend] tests` fica verde.

## Procedimento: deixar um PR verde

1. **Localize a falha:** `gh run view <id> --log-failed` (ou `gh pr checks <PR>`).
2. **Reproduza local** (CP-01, Docker): `docker exec aprender_dev-web-1 pytest apps/core/tests/ -q`; pyright via `cd v2/backend && pyright apps/core config`; lint com black+isort+flake8 nos arquivos tocados.
3. **Staging gate** (se tocar runtime de backend, frontend `src/`/`public/` ou compose/Dockerfile de infra): ver abaixo — exige marcadores literais no corpo do PR.
4. **Base mudou →** não precisa `gh pr update-branch`: o strict está desligado desde 07/12/2026, e o conflito semântico entre PRs é pego pela CI noturna. Só atualize se houver conflito de merge (merge da `main` na branch, nunca rebase de branch publicada).
5. **Done quando:** `gh pr view <PR> --json mergeStateStatus` = `CLEAN` e 0 checks `FAILURE`/pending.

## Staging gate — marcadores EXATOS (literais)

`staging-gate-audit.yml` roda em **todo** PR para `main` (sem filtro de `paths:`); o script `v2/infra/scripts/staging-gate-scope.sh` (SSOT do escopo) exige os marcadores quando o PR muda **runtime**: `v2/backend/{apps/,config/,requirements.txt,requirements-prod.txt}`, `v2/frontend/{src/,public/,Dockerfile.prod}` ou `v2/infra/{docker-compose*.yml,Dockerfile*,scripts/smoke_test_staging.sh}`, descontados os arquivos só de teste (`tests/`, `__tests__/`, `test_*.py`, `conftest*.py`, `*.test|spec.*`). PR só de frontend `src/` **exige**; PR só de `ci.yaml`/`_backend-test.yml`/docs **não**. Quando exige, cobra no **corpo do PR** os 3 marcadores **literais** (regex sem acento):

- `- [x] make staging-full executado com sucesso (8/8 PASS)`
- `- [x] Evidencia anexada no PR`  ← **"Evidencia" SEM acento**
- texto `ALL 8 CHECKS PASSED`

Checkboxes precisam estar **marcados** (`- [x]`). Editar o body re-roda o gate (`on: edited`). PR draft pula o gate.

## Procedimento: levar uma versão a produção

1. **Merge na `main`** → `deploy.yaml` builda, escaneia e faz push das imagens, dispara o `sign` (cosign keyless + SLSA) e gera a tag imutável `vYYYY.MM.DD-<sha7>` + GitHub Release. `gh release list --limit 3` mostra a tag. **A tag não prova assinatura:** `tag_and_release` tem `needs: [prepare, build_and_push]` e o `sign` está fora do `needs` **e** fora do `if` (`.github/workflows/deploy.yaml:231-235`) — tag e Release nascem mesmo com o `sign` falhando. O gate **duro** de assinatura é o `promote.yml` (`.github/workflows/promote.yml:139`, *“Gate duro — imagens DEVEM estar assinadas (cosign)”*), e o agente da VM01 recusa digest que não passe no `cosign verify`.
2. **CI noturna verde no commit da release.** O `promote.yml` recusa release sem execução verde do `ci-noturna.yml` naquele commit exato (exceção: release que já esteve em produção, para repromoção e rollback). Commit que a noturna ainda não viu: `gh workflow run ci-noturna.yml --ref v2026.MM.DD-<sha7>` e esperar o verde.
3. **Promover:** `gh workflow run promote.yml -f release=v2026.MM.DD-<sha7>`.
4. **Aprovar** no GitHub Environment `production` (*required reviewer*). Enquanto isso o run fica `status: waiting` — não é falha.
5. **A VM01 puxa** (systemd, ~60s) e aplica **por digest**; o `PUT` é do `aprender-applier` em `127.0.0.1:9443`. Cada degrau é **fail-closed** — `REFUSE` significa que produção não mudou.
6. **Verificar:** `/api/version/` devolve a **release (tag)**, **não** o digest — payload `{"version": ...}`, com `git_sha`/`build_date` só para `is_staff` (`v2/backend/apps/core/views_health.py:93-99`). Compare com o `release` do `production.json`; mais `/api/readyz/`. A cor do job **não** é evidência.

**Rollback** = promover a tag anterior com `-f rollback=true` (ainda exige `sequence` > selo). Não existe `deploy.yaml -f rollback_tag=...`, e não há auto-rollback — migrations são forward-only.

## Gotchas recorrentes (já nos morderam)

- **`pytest --no-migrations`** no gate (M4 #1404): seeds RBAC vêm de fixtures (`ensure_base_groups` + `seed_functional_permissions`), não das RunPython. Testes que exercitam data-migrations levam `@pytest.mark.migrations` e rodam no job `backend-migrate-integrity`.
- **`blob unknown to registry`** no buildx `--push` = **flake transitório** do Docker Hub; `gh run rerun <id> --failed`. Prod intacta (nem foi tocada).
- **Rajada de merges** = N builds, **não** N deploys. Nenhum deles muda produção; o que interessa é a tag do HEAD existir e estar assinada. ~~"alguns falham `curl 28` no Portainer 9443 mas o último vence"~~ era do job `deploy`, **deletado** (#1516) — o *false-red* do `:9443` deixou de aparecer no CI porque a confirmação passou a ser feita de dentro da VM.
- **`promote.yml` parado em `waiting`** = gate do Environment `production` esperando reviewer. Não é falha de CI.
- **`promote.yml` recusa com "nao tem execucao verde da CI noturna"** = o commit da release não passou no `ci-noturna.yml`. Rode `gh workflow run ci-noturna.yml --ref <tag>`; se ela ficar vermelha, a issue "CI noturna vermelha" diz o job. Flake? `gh run rerun <id> --failed` deixa o run verde e libera o promote.
- **`REFUSE compose_drift`** no applier = `docker-compose.prod.yml` mudou sem re-captura do `trust/compose.pinned.yml` na VM. É o comportamento desejado, não um bug.
- **Gate Trivy travando por CVE de SO** (não da app): cache-bust do `apt/apk upgrade` por `GIT_SHA` no `Dockerfile.prod` (#1407).
- **Codecov**: upload só roda `if: env.CODECOV_TOKEN != ''` (tokenless é rejeitado) — sem o secret, é pulado; cobertura é enforçada no gate, não no Codecov.
- **react-doctor**: score depende de telemetria remota → exige `--offline` para ser determinístico.
- **Duração de job**: medir sob demanda (`gh run list --workflow <arquivo> --event pull_request` + `gh run view <id> --json jobs`). A telemetria agendada foi removida: 38 execuções vermelhas seguidas sem ação, e a janela congelou quando o gatilho `push` saiu.

## NÃO fazer

- Nunca `git push` direto na `main` (CP-07, enforce por hook) — sempre branch + PR.
- Nunca `systemctl restart docker` na VM01 (Kaspersky/KESL derruba o site) — usar `systemctl restart kesl`.
- Mudança em `docker-compose.prod.yml` **não** viaja pelo pipeline: exige update manual no Editor do Portainer **e** re-captura do `trust/compose.pinned.yml` na VM01 (o applier reenvia o pinado, e recusa se o vivo divergir).
- Nunca tratar merge na `main` como deploy, nem procurar um job `deploy` no `deploy.yaml` — ele não existe desde o #1516.

## Projetar um check novo

Esta skill cobre **operar** o CI. Para decidir se um check novo bloqueia, avisa
ou usa ratchet — e para provar que ele não pode ser contornado — use
`gate-calibration`.

Dois fatos deste repo que a calibragem precisa saber:

- **`[required]` no nome não é enforcement.** Medido em 2026-08-26: 19 jobs
  declaram, o ruleset da `main` exige 10. `check_required_checks.py` expõe a
  divergência em todo PR; promover é ação de admin. Desde o Plano 25 (09/12/2026) só os 5
  agregadores levam `[required]`, e os 5 estão no ruleset (0 rótulos falsos); o script segue
  vigiando o drift.
- **Cron não é visto.** `ci-runtime-telemetry` (já removido) falhou 26 execuções seguidas sem
  ninguém notar — é `schedule`-only e não aparece em PR nenhum.
