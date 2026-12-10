---
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
title: CI/CD (GitHub Actions)
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
status: canonical
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
last_verified: 2026-12-09
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
sources_of_truth:
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
  - .github/workflows/ci.yaml
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
  - .github/workflows/pr-guardrails.yml
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
  - .github/workflows/security-scan.yml
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
  - .github/workflows/promote.yml
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
  - v2/infra/docker-compose.prod.yml
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
  - codecov.yml
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
  - .github/workflows/deploy.yaml
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
  - .github/workflows/_backend-test.yml
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
  - .github/workflows/backend-xdist-canary.yml
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
  - .github/workflows/staging-gate-audit.yml
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
  - .github/workflows/frontend-ci.yml
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
  - .github/workflows/ci-noturna.yml
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
  - .github/workflows/frontend-metrics-monthly.yml
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
  - .github/actions/setup-python-deps/action.yml
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
  - v2/backend/scripts/rbac_lint.py
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
  - v2/scripts/xdist_canary_report.py
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
  - docs/operations/ci-check-policy.md
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
owner: infra
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
supersedes:
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
  - docs/operations/ci-check-policy.md
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
  - docs/operations/ci-backend-xdist-canary.md
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
  - docs/operations/ci-backend-xdist-stabilization-backlog.md
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
  - docs/operations/ci-security-checks.md
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
related:
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
  - ./deploy.spec.md
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
  - ../INDEX_SDD.md
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
  - ../README.md
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
---
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#

ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
# CI/CD (GitHub Actions)
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#

ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
## Propósito
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#

ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
Pipeline de integração e entrega contínua do AS v2 sobre GitHub Actions. A CI valida cada PR para `main` (lint, RBAC lint, type-check, testes backend paralelos, paridade Docker, frontend) e bloqueia merge enquanto os gates `[required]` não passarem. **Merge na `main` NÃO deploya** (modelo pull-based, [ADR-018](../../../../docs/architecture/project-decisions/ADR-018-pull-based-deploy.md)): dispara `deploy.yaml` ("Build, sign and release"), que faz build+scan+push das imagens no Docker Hub, **assina** (cosign keyless + provenance SLSA) e cria a tag imutável `vYYYY.MM.DD-<sha7>` + Release. Produção só muda por **promoção deliberada** (`promote.yml`, gated no Environment `production`) aplicada pelo agente `aprender-deployer` na VM01 (ver [`deploy.spec.md`](./deploy.spec.md)). Como **não existe staging remoto**, os gates de PR + o staging-gate local são a única rede de proteção antes da produção.
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#

ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
A nomenclatura dos checks é o contrato de governança: `[required]` é o agregador exigido pelo ruleset, `[backend]`/`[frontend]`/`[seguranca]`/`[guardrails]` são os jobs de PR que ele agrega, `[nightly]`/`[weekly]` rodam fora do PR, `[info]` é informativo, `[ops]` é rotina manual/agendada fora do gate de PR. A SSOT desta convenção e da lista de checks obrigatórios é [`docs/operations/ci-check-policy.md`](../../../../docs/operations/ci-check-policy.md).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#

ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
## Fonte de verdade no código
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#

ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Gate principal de PR** — [`.github/workflows/ci.yaml`](../../../../.github/workflows/ci.yaml): backend impact detector, lint, rbac-lint, testes backend (split core + dev_tools), combine de cobertura, pyright, o agregador `[backend] tests` e o check único `[required] backend` (o docker parity foi para a CI noturna no P11).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Guardrails do PR** — [`.github/workflows/pr-guardrails.yml`](../../../../.github/workflows/pr-guardrails.yml) (Plano 25): docs (links, frontmatter, ADRs, âncoras, instruções de agente, drift), arquitetura (import-linter + dependency-cruiser), drift da matriz RBAC, bats do deployer e do staging gate, mkdocs e actionlint, juntados no `[required] guardrails`. Substitui os workflows apagados `docs-quality.yml`, `architecture-guardrails.yml`, `rbac-doc-drift.yml`, `deployer-bats.yml`, `staging-gate-bats.yml` e `docs.yml`.
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Segurança** — [`.github/workflows/security-scan.yml`](../../../../.github/workflows/security-scan.yml): dependências Python e npm, segredos e dependency review no PR, juntados no `[required] seguranca`; Container Scan e OpenSSF Scorecard só na rodada semanal, que o `semanal.yml` chama (o scorecard e o dependency review vieram do `dependency-review-scorecard.yml`, apagado no Plano 25).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Reusable de teste backend** — [`.github/workflows/_backend-test.yml`](../../../../.github/workflows/_backend-test.yml): SSOT do setup de teste (services postgres/redis, env vars, `migrate`, dirs, `pytest`, artifact). Consumido por `ci.yaml` e pelo canary (#1401).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Canary xdist (não-bloqueante)** — [`.github/workflows/backend-xdist-canary.yml`](../../../../.github/workflows/backend-xdist-canary.yml) + report [`v2/scripts/xdist_canary_report.py`](../../../../v2/scripts/xdist_canary_report.py), que também decide o alerta (teste: `apps/core/tests/test_xdist_canary_report.py`).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Gate de staging (evidência)** — [`.github/workflows/staging-gate-audit.yml`](../../../../.github/workflows/staging-gate-audit.yml).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Frontend** — [`.github/workflows/frontend-ci.yml`](../../../../.github/workflows/frontend-ci.yml): react doctor; lint, build e guards (`frontend-build`); Vitest só do que o PR muda (`frontend-unit`): o workflow calcula os arquivos alterados contra a mesma base do portão, roda `vitest related` nos de `src/` e os testes alterados diretamente, e sempre os testes que leem arquivos do disco (ficam fora do grafo de módulos); mudança em dependência ou configuração (`package.json`, `package-lock.json`, `.npmrc`, config do Vite/Vitest, `tsconfig`, `src/test/setup.ts`, o próprio workflow ou a action de setup do Node), decidida pela saída `toda_suite` do `changes`, roda a suíte toda em 3 partes (`frontend-unit-completo`, sem cobertura; numa parte só ela passou de 45 min no #2311). Não usa `vitest --changed`, que no #2311 não achou o `vitest.config.ts` alterado (pacote em subpasta do repositório). Lint/build e Vitest são juntados pelo agregador `[frontend] build/lint do frontend` (exigido pelo `[required] frontend`, junto com o react doctor), que exige o caminho que o `changes` escolheu (sem frontend: tudo pulado; suíte toda: a matrix verde e os afetados pulados; senão, os afetados verdes e a matrix pulada). O job `changes` (`detect frontend changes`) é o portão por pasta: react doctor, lint/build e Vitest só rodam quando o PR toca `v2/frontend/` ou os arquivos de fora que o frontend usa (`.github/actions/setup-node-deps/`, o próprio workflow, `v2/scripts/react-doctor-gate.mjs` e o seed `seed_frontend_contract_data.py`, lido por um teste do Vitest). O diff é contra o 1º pai do commit de merge (a `main` atual), não contra o `base.sha` do evento: sem strict, o `base.sha` fica velho e puxaria para o PR os arquivos que entraram na `main` depois; sem commit de merge, volta ao `base.sha`. Falha fechada: evento que não é PR, SHA ausente, erro no `git diff` ou o próprio `changes` falhando fazem tudo rodar. O agregador só aceita job pulado quando o `changes` terminou bem e disse que não havia mudança.
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **CI noturna** — [`.github/workflows/ci-noturna.yml`](../../../../.github/workflows/ci-noturna.yml) (P11, 07/12/2026): o Vitest completo (3 partes, junção com o piso de cobertura de `vitest.config.ts`) e o checklist (meta/a11y/security, contrato funcional e sem rolagem horizontal; 2 partes, cada uma com o próprio backend), o docker parity do backend (entra no veredito) e o e2e journeys (informativo) saíram do PR e rodam **depois de cada merge na `main` que muda código** (gatilho `push`; merge só de docs ou de agente — `**/*.md`, `docs/`, `v2/docs/`, `.claude/`, `.agents/`, `mkdocs.yml` — não dispara, com a mesma lista do `deploy.yaml`, que também não gera tag para ele; numa rajada de merges, o run novo cancela o anterior e só a ponta é testada). O agendado das 03:17 (Fortaleza) fica como rede de segurança e pula quando o último commit que mudou código (o da execução de push mais recente do `deploy.yaml`) já tem execução verde, então um merge só de docs na ponta não repete a noturna; o `workflow_dispatch` roda sempre. Decisão do dono, 09/12/2026, para a promoção não ficar presa a horário; com o repositório privado, o plano é tirar o `push` e voltar a manual + horário. Run cancelado não abre issue nem conta como verde. O job `[nightly] veredito` (`if: always()`) decide a conclusão do run e abre, comenta ou fecha a issue "CI noturna vermelha". O `promote.yml` recusa release cujo commit não tem execução verde (por merge, agendada ou manual; as de PR não contam) deste workflow; a única exceção é release que já esteve em produção (histórico do `deploy-pointer`), para repromoção e rollback. Para promover um commit que a noturna ainda não viu: `gh workflow run ci-noturna.yml --ref <tag>`.
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Ações locais** (`.github/actions/`) — `setup-node-deps` e `setup-python-deps` (setup com cache), `subir-backend` (compose de db, redis e web, migrate e seeds; usada pelo checklist e pelo e2e) e `avisar-falha` (abre, comenta ou fecha a issue de alerta de automação que roda sem ninguém olhando; usada pelo veredito da noturna). Lógica repetida entre workflows vai para uma ação local, não para um bloco copiado.
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Semanal** — [`.github/workflows/semanal.yml`](../../../../.github/workflows/semanal.yml) (Plano 25): segunda às 06:47 (Fortaleza) e manual, chama o `security-scan.yml` (dependências, segredos, Container Scan e Scorecard sobre a `main`; os jobs só de PR pulam) e o `strict-security-headers.yml` (cabeçalhos de segurança da produção). Os dois perderam o próprio agendamento. O `[weekly] veredito` abre (ou comenta) a issue "Verificação semanal vermelha" quando um deles falha e a fecha quando voltam a verde; run cancelado não mexe na issue. Nos workflows chamados, o grupo de `concurrency` tem nome literal, porque lá dentro `github.workflow` é o do chamador.
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Deploy** — [`.github/workflows/deploy.yaml`](../../../../.github/workflows/deploy.yaml) → ver [`deploy.spec.md`](./deploy.spec.md).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **RBAC lint (AST)** — [`v2/backend/scripts/rbac_lint.py`](../../../../v2/backend/scripts/rbac_lint.py).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Setup de deps Python (composite)** — [`.github/actions/setup-python-deps/action.yml`](../../../../.github/actions/setup-python-deps/action.yml).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#

ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
## Contratos e invariantes
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#

ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Checks `[required]` no ruleset `Protect main` (5, desde o Plano 25, 09/12/2026)** — `[required] backend` (`ci.yaml`), `[required] frontend` (`frontend-ci.yml`), `[required] seguranca` (`security-scan.yml`), `[required] guardrails` (`pr-guardrails.yml`) e `[required] staging gate evidence` (`staging-gate-audit.yml`). Cada workflow de PR tem um agregador `[required] X` com `if: always()` (sempre reporta, mesmo com o run cancelado) que confere o `result` de cada job da área, e o ruleset exige só os agregadores; os jobs internos levam o prefixo da área (`[backend]`, `[frontend]`, `[seguranca]`, `[guardrails]`). O strict ("branch atualizada") está desligado desde 07/12/2026, e o conflito semântico entre PRs é pego pela CI noturna. O `[required] backend` exige `[backend] tests` (agregador dos gates de backend), `[backend] lint`, `[backend] backend rbac-lint` e `prod compose contract`; o `[required] frontend` exige `[frontend] build/lint do frontend` e `[frontend] react doctor quality gate`; o `[required] seguranca` exige `[seguranca] Python Dependencies`, `[seguranca] Frontend Dependencies`, `[seguranca] Secret Detection` e `[seguranca] dependency review`; o `[required] guardrails` exige `[guardrails] docs (links, frontmatter, ADRs, âncoras, instruções, drift)` e `[guardrails] arquitetura (import-linter + dependency-cruiser)` em todo PR e os condicionais (`[guardrails] drift da matriz RBAC`, bats do deployer e do staging gate, mkdocs, actionlint) quando a pasta deles muda. O `Container Scan` saiu do PR e do ruleset no P11: o `deploy.yaml` escaneia as mesmas imagens com o Trivy a cada merge e não gera a tag com HIGH/CRITICAL, e o `semanal.yml` o roda toda semana, chamando o `security-scan.yml` (`[weekly] Container Scan`). Os gates **condicionais** de backend (`backend impact`, `backend tests`, `backend typecheck (pyright)`, `backend migrate-integrity`) ficam `skipped` em PR sem impacto backend, e para o GitHub um job pulado por `if:` conta como **sucesso** (o risco é passar sem rodar, não travar); são enforçados pelo `needs`+assert do agregador `[backend] tests`. Os jobs do frontend (`frontend lint e build`, `frontend unit (afetados)`) são enforçados pelo agregador `[frontend] build/lint do frontend`, que roda com `if: always()` e só passa quando os dois deram `success` (falha, cancelamento ou job pulado sem motivo reprovam). SSOT: [`ci-check-policy.md`](../../../../docs/operations/ci-check-policy.md).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Partes paralelas do frontend (FER-54, 12/11/2026; desde o P11 só na CI noturna, em 3 partes)** — numa fila única, o Vitest levava 18 a 37 min (mediana 26) e o checklist 15 a 20 min: o runner de PR tem 4 vCPU e o Vitest 4 já usa 3 workers, então o ganho vem de dividir a suíte. Cada parte do Vitest roda `--shard=i/N` com `--reporter=blob` e cobertura **sem** o piso (cobertura parcial reprovaria); a junção confere que chegaram as N partes e roda `vitest --merge-reports --coverage`, que aplica os `thresholds` de `vitest.config.ts` (a SSOT) uma vez, na cobertura somada. O checklist (hoje em 2 partes, na noturna) sobe o próprio backend e seed em cada parte; no job, `GUNICORN_MAX_REQUESTS=0` desliga a reciclagem de worker que derrubava 1-2 requisições por run ("socket hang up" no proxy do Vite).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Least-privilege do `GITHUB_TOKEN`** — workflow-level default = `contents: read`; cada job que precisa de mais declara o seu (#1397). Em `deploy.yaml`, `contents: write` existe **apenas** no job de tag/release (git tag + `gh release`); o job que builda/pusha imagem fica em `contents: read` (desacopla `contents:write` de alvo de supply-chain). A assinatura das imagens usa `id-token: write` (cosign keyless OIDC). `release-notes-producao.yml` (disparado por `workflow_run` do promote) tem `permissions: {}` no topo e `contents: write` só no job que edita a Release promovida e a marca *Latest*. No canary, `issues: write` vive só no job `canary-report`, que abre, comenta e fecha a issue do canary (marcador `<!-- as-xdist-canary -->`).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Cobertura backend ≥ 85%** — `coverage combine` dos dois jobs (core + dev_tools) com `coverage report --fail-under=85`. Falha abaixo do limiar bloqueia o gate.
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Paralelização xdist no gate (M3, #1402/#1403)** — gate usa `pytest -n auto --dist loadscope` (~15min→~5min). `loadscope` mantém testes da mesma classe/módulo no mesmo worker. Habilitado **só** após a suíte estabilizar (causa raiz: `transaction=True` truncava o seed RBAC; fix de re-seed pós-truncate). O canary roda a suíte inteira num banco **migrado** (o gate roda `--no-migrations`) na matriz `workers×dist` e **nunca** bloqueia merge: as células ficam verdes (`fail_on_test_error=false`) e quem fica vermelho é o `canary-report` (ver Interface).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Backend impact detector (fail-safe)** — eventos não-PR (push/dispatch) forçam `backend_changed=true` (modo full seguro); PR sem base/head SHA também. O agregador `[backend] tests` exige que os jobs backend ou tenham passado (impacto) ou tenham `skipped` (sem impacto) — nunca silenciosamente verde por engano.
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Integridade de migrations bloqueia o merge** — `backend-migrate-integrity` roda `makemigrations --check --dry-run` (model-drift), aplica a cadeia RunPython em DB limpo e roda os testes `-m migrations`; está no `needs` + assert do agregador `[backend] tests`. Logo, **model alterado sem a migration correspondente — ou cadeia RunPython quebrada — reprova o gate** (a saída de escape é `manage.py makemigrations` + commit da migration). Como todo job backend, fica `skipped` (não bloqueante) em PR sem impacto de backend. O check `check_migrations` veio do #1456; este ajuste ligou o job ao agregador required (antes era `[info]`, só reportava).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Docker parity (#1401 carve-out; na CI noturna desde o P11)** — `docker-parity-backend` NÃO consome o reusable: usa topologia de container (`host.docker.internal`, `REQUIRE_DOCKER=1`, migrate in-container, build via buildx). Versões de postgres/redis aqui devem ser sincronizadas manualmente com o `services` do reusable (SSOT das versões: `postgres:16.16`, a mesma da produção desde 10/12/2026, e `redis:7.4`).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Gate de staging (evidência)** — para PRs com impacto em runtime (`v2/backend/apps|config|requirements.txt|requirements-prod.txt`, `v2/frontend/src|public|Dockerfile.prod`, `v2/infra/...`; SSOT do escopo: `v2/infra/scripts/staging-gate-scope.sh`), o corpo do PR precisa de 3 marcadores literais (sem acento, crase normalizada): checkbox `make staging-full ... (8/8 PASS)`, checkbox `Evidencia anexada no PR`, e o texto `ALL 8 CHECKS PASSED`. PRs em draft ou sem impacto em runtime são pulados. O escopo é o diff contra o 1º pai do commit de merge (a `main` atual), como os portões do `frontend-ci` e do `pr-guardrails` (#2064); sem commit de merge, o gate é exigido. Toda edição do PR re-roda o job, inclusive a que só muda o título: pular por `if:` criaria um check `skipped`, que conta como sucesso e substituiria a rodada vermelha do mesmo commit.
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Guard rails de lint** — Black/isort/Flake8 (versões fixadas só em `v2/backend/requirements-dev.txt`, que o job `lint` lê; pin ausente reprova o job) + ban de `/api/v1/` fora da allowlist (#796); RBAC lint AST bane `user.groups.filter(name=...)` e classes `Is<Role>` fora da whitelist (idioma canônico: `permission_classes=[HasPerm("codename")]`).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Ratchet de cast inseguro no frontend** — o job `[frontend] frontend lint e build` (exigido pelo agregador `[frontend] build/lint do frontend`) roda [`check-unknown-casts.mjs`](../../../frontend/scripts/check-unknown-casts.mjs) (mais o auto-teste `node:test`): qualquer `as unknown` (toda dupla conversão passa por ele, inclusive `(x as unknown) as T`) e `as never` em `src/` de produção não podem passar do teto **por arquivo** de [`unknown-casts-baseline.json`](../../../frontend/scripts/unknown-casts-baseline.json) (exit 1); cair passa e o script sugere apertar o teto; baseline ilegível ou 0 arquivos medidos sai 2.
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Ratchet de rolagem horizontal (Programa C)** — o checklist (CI noturna, `[nightly] checklist`) roda [`sem-rolagem-horizontal.spec.ts`](../../../frontend/e2e/checklist/sem-rolagem-horizontal.spec.ts) (360 e 768 px) e [`sem-rolagem-horizontal.desktop.spec.ts`](../../../frontend/e2e/checklist/sem-rolagem-horizontal.desktop.spec.ts) (1024 e 1280 px, com a barra de rolagem clássica ocupando largura) sem mudar o workflow: o project `checklist` pega todo spec de `e2e/checklist/`, e os dados vêm do `seed_frontend_contract_data`, que o job já roda. A dívida medida fica em `PENDENTES` com `test.fail`; tela consertada faz o teste falhar até a combinação sair da lista. A referência da medição é o Chromium Linux deste job: diferença de fonte em relação ao Windows (Liberation/DejaVu contra Segoe UI) gera entradas em `PENDENTES_SO_LINUX`, que só valem quando `process.platform === 'linux'`. A pré-condição prova a tela, não a casca (título próprio, casca autenticada, nenhum erro na tela, a linha com o texto do seed, nenhuma requisição da mesma origem com falha), para uma tela quebrada nunca passar como falha esperada. No job `[frontend] frontend lint e build`, o ESLint barra `Table` do `antd` (barris, caminhos profundos, `rc-table`, `import()` e `require`) fora da allowlist de [`eslint.tabela-antd-allowlist.js`](../../../frontend/eslint.tabela-antd-allowlist.js), e o Vitest trava as duas listas: o conjunto de arquivos que importam `Table`, medido sem os `eslint-disable`, tem de ser exatamente a allowlist, e `PENDENTES` (mais `PENDENTES_SO_LINUX`) tem de caber na linha de base medida, com tamanho igual a um teto que só desce. Custo medido em 12/11/2026: os dois specs somam 290 dos 415 testes do checklist (cerca de 70% do tempo); com 2 workers por parte e 3 partes, cada parte leva de 4 a 6 min de teste. Padrão: [`pages.spec.md`](../frontend/pages.spec.md), seção "Padrão responsivo".
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Relatório do frontend no PR (`[info] frontend PR report`)** — em PR que toca `v2/frontend/**`, o job junta o `size-limit --json` do `frontend lint e build` e o `.lighthouseci/summary.json` do Lighthouse e mantém **um** comentário por PR (achado pelo marcador `<!-- as-frontend-report -->`, atualizado a cada push) via [`pr-report.mjs`](../../../frontend/scripts/pr-report.mjs). Só observa: os passos que alimentam o relatório têm `continue-on-error` e não mudam gate nenhum; `pull-requests: write` vive só nesse job, e PR de fork/Dependabot fica só com o job summary.
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Acompanhamento mensal do frontend (`[ops] frontend monthly metrics`)** — [`frontend-metrics-monthly.yml`](../../../../.github/workflows/frontend-metrics-monthly.yml) (cron dia 1º 12:17 UTC + `workflow_dispatch`) mede a `main` com o mesmo size-limit e Lighthouse e comenta, sempre em comentário novo, na issue #2066 (a série histórica) via `pr-report.mjs --mensal`; a linha "Contra a medição anterior (data)" compara, por métrica, com o valor não nulo mais recente que os comentários anteriores gravaram num bloco oculto (`<!-- as-frontend-monthly-dados … -->`). O Lighthouse não bloqueia merge (decisão do dono, 28/09). Dois jobs: `medir` (npm, build, size-limit, Lighthouse) só lê o repo; `publicar` tem o `issues: write`, não roda nada do npm e posta mesmo com `medir` vermelho ("Indisponível" no que faltar).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Deploy/security gate** — imutabilidade de tag, assinatura das imagens (cosign keyless + provenance SLSA) e gate Trivy (bloqueia HIGH/CRITICAL) são contrato do deploy; a aplicação em prod é **por digest**, verificada pelo agente na VM01 (`promote.yml` → `deploy-pointer` → `aprender-deployer`): ver [`deploy.spec.md`](./deploy.spec.md).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Não usar `paths` no gatilho `pull_request` de workflow que publica check `[required]`** (senão o check fica pendente para sempre e trava o ruleset). `frontend-ci.yml` removeu path filters de PR exatamente por isso.
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#

ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
## API / Interface
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#

ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **CI (`ci.yaml`)** — dispara só em `pull_request` para `main` (o gatilho `push` saiu em 2026-09-14; ver o comentário no bloco `on:` do `ci.yaml`). Jobs: `backend-impact`, `lint`, `rbac-lint`, `backend-tests-core`, `backend-tests-devtools`, `backend-tests` (combine+threshold), `backend-typecheck`, `backend-migrate-integrity` (ver Contratos), `prod-compose-contract` (`docker compose config -q` do `v2/infra/docker-compose.prod.yml` com o template prod-like `v2/infra/.env.prodlike.example`: interpolação, sintaxe, volumes e redes; roda em todo PR e entra no `needs` do `[required] backend`, então barra o merge), `tests` (agregador `[backend] tests`), `backend` (agregador `[required] backend`, o check exigido pelo ruleset).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Reusable (`_backend-test.yml`)** — `workflow_call` com inputs: `pytest_paths`, `pytest_extra_args`, `coverage_file`, `validate_test_paths`, `fail_on_test_error`, `emit_canary_metadata`, `artifact_name`/`artifact_paths` (obrigatórios), entre outros. Roda em Python 3.12 com `COVERAGE_CORE=sysmon` (sys.monitoring do 3.12, #1399).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Canary (`backend-xdist-canary.yml`)** — `schedule` mensal (cron `20 10 1 * *`), `workflow_dispatch` (input `extra_pytest_args`) e `push` em paths do próprio canary (o workflow, o reusable `_backend-test.yml` e o script do report; edição de doc não dispara desde o Plano 25). Matriz `workers=[2,auto] × dist=[loadscope,loadfile]` rodando `pytest apps` num banco migrado. O alerta vai para **uma** issue aberta pelo `github-actions[bot]` com o marcador `<!-- as-xdist-canary -->` (busca filtrada por autor: o repo é público). Só um run **completo e limpo** fecha a issue: `refs/heads/main`, `extra_pytest_args` vazio, as 4 células com artefato e metadata, zero falhas. Falha ou "não mediu" em run oficial abre ou comenta; run de outro ref ou filtrado nunca toca na issue (o resultado fica só no summary). Todo estado diferente de "limpo" deixa o `canary-report` vermelho. Run filtrado tem grupo de concorrência próprio e não cancela o oficial. Até 2026-09 o alerta era comentário na #677, fechada desde 2026-04-23.
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Deploy (`deploy.yaml`)** — `push` em `main` → build+scan+push+**sign**+tag/release (não deploya). Promoção/rollback e mudança de prod ficam no `promote.yml` (gated no Environment `production`) + agente `aprender-deployer` na VM01. O `workflow_dispatch` do `deploy.yaml` **não** tem mais `target_environment`/`promotion_tag`/`rollback_tag`. Interface detalhada: [`deploy.spec.md`](./deploy.spec.md).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#

ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
## Fluxos principais
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#

ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
**PR → merge (caminho feliz):**
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#

ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
1. `backend-impact` decide se a suíte backend roda (PR sem impacto em backend pula os jobs pesados; push/dispatch sempre full).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
2. `lint` + `rbac-lint` (rápidos, paralelos).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
3. `backend-tests-core` e `backend-tests-devtools` rodam via reusable com `-n auto --dist loadscope`, cada um emitindo um artifact de cobertura.
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
4. `backend-tests` baixa os dois artifacts, faz `coverage combine`, **exige ≥85% (gate bloqueante)** e sobe a cobertura para o Codecov (analytics **informational**, não bloqueia PR — config em `codecov.yml`; upload só quando o secret `CODECOV_TOKEN` existe).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
5. `backend-typecheck` (pyright em `apps/core config`) roda em paralelo. O `docker-parity-backend` (smoke em imagem `Dockerfile.prod`) roda na CI noturna.
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
6. `tests` agrega: verde só se todos passaram (ou todos `skipped` quando sem impacto).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
7. `frontend-ci` (react doctor; lint/build e o Vitest dos afetados, juntados no `[required] frontend`), `pr-guardrails` (`[required] guardrails`), `security-scan` (`[required] seguranca`) e `staging-gate-audit` (evidência no corpo) completam o gate. O Vitest completo e o checklist rodam depois, na CI noturna, e são condição do `promote.yml`.
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
8. Merge em `main` dispara `deploy.yaml` (build+sign+release; **não** deploya — prod só muda por `promote.yml` gated).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#

ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
**Deploy (resumo — detalhe em `deploy.spec.md`):** merge na `main` → build+scan(Trivy)+push das imagens → **assina** (cosign keyless + provenance SLSA) → cria tag imutável `vYYYY.MM.DD-<sha7>` + Release. Prod muda depois em dois passos deliberados: `promote.yml` (gated no Environment `production`) resolve tag→digest e assina o ponteiro no branch `deploy-pointer`; o agente `aprender-deployer` na VM01 verifica com cosign e aplica **por digest** em `127.0.0.1:9443`, confirmando de dentro da VM.
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#

ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
**Erros relevantes:**
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#

ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- Cobertura < 85% → `backend-tests` falha → `tests` vermelho.
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- xdist instável ou teste que só quebra em banco migrado → fica **isolado** no canary (não bloqueia merge); o `canary-report` fica vermelho e abre/comenta a issue do canary.
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- Corpo de PR sem os 3 marcadores → `staging gate evidence` falha (exceto draft / sem runtime impact).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- Aplicação em prod (agente na VM01) é **fail-closed** por degrau (assinatura, digest, anti-rollback, drift do compose, backup fresco) e confirma em `localhost` — imune ao *false-red* do `:9443` público.
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#

ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
## Decisões relacionadas (ADRs)
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#

ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **[ADR-018](../../../../docs/architecture/project-decisions/ADR-018-pull-based-deploy.md)** — deploy **pull-based**: `promote.yml` (gated) → ponteiro assinado no branch `deploy-pointer` → agente `aprender-deployer` aplica por digest na VM01. **Supersede** o [ADR-010](../../../../docs/architecture/project-decisions/ADR-010-deploy-portainer-direct-to-prod.md) (PUT do CI ao Portainer `:9443` público), desligado no cutover #1515 e removido na Fase 4 #1516. Detalhe em [`deploy.spec.md`](./deploy.spec.md).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **#1397** — least-privilege do `GITHUB_TOKEN` (M2).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **#1401** — reusable `_backend-test.yml` (SSOT de setup de teste).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **#1402 / #1403** — estabilização xdist + promoção de `-n auto --dist loadscope` no gate (M3).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **#1399** — `COVERAGE_CORE=sysmon` (sys.monitoring do Python 3.12).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **#1396 / #1394** (histórico, modelo antigo) — fail-fast pós-timeout do Portainer + token via `curl --config` (fora do argv); superados pelo modelo pull-based (ADR-018).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#

ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
## Testes que cobrem
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#

ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
A CI é infra-as-code; sua "prova" são os próprios checks de gate e o canary, não testes unitários de aplicação:
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#

ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Auto-asserção do gate** — passo `Assert backend gates passed` em `ci.yaml::tests` e `Assert split backend test jobs passed` em `backend-tests` (validam que os resultados esperados ocorreram, inclusive `skipped`).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Threshold de cobertura** — `coverage report --fail-under=85` em `ci.yaml`.
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **RBAC lint** — [`v2/backend/scripts/rbac_lint.py`](../../../../v2/backend/scripts/rbac_lint.py) sobre `apps/`.
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Docker parity smoke** — `apps/core/tests/test_modular_imports.py` + `apps/core/tests/test_auth_backends.py` dentro do container.
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Validação de paths de teste** — guard `no /app hardcoded` no reusable (`validate_test_paths`).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Suíte backend completa** — `apps/core/tests` + `apps/dev_tools/tests` (não há `apps/dat_ingest` — módulo removido).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Testes que precisam da raiz do repositório ou do `git`** — os dos gates de documentação e do relatório do canary são pulados no container de desenvolvimento (que monta só `v2/backend` e não tem `git`), com o motivo «precisa da raiz do repositório e do git (roda na CI)». Na CI (`CI` ou `GITHUB_ACTIONS` definidos) o mesmo caso **falha** em vez de pular. Ponto único: [`ambiente_repo.py`](../../../../v2/backend/apps/core/tests/ambiente_repo.py).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#

ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
## Pontos de atenção / dívidas conhecidas
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#

ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Drift de versões postgres/redis** — `docker-parity-backend` é carve-out do reusable; bump no reusable não propaga sozinho (sincronizar manualmente). Apps = `core` + `dev_tools` apenas.
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Canary lista até 20** — o comentário na issue do canary é o relatório consolidado (até 20 testes e 20 assinaturas, cada teste contado uma vez); acima disso, o artifact `xdist-canary-report` tem tudo (vide M3: a issue citava 6 testes, eram 537).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **`pull_request` sem path filters em checks `[required]`** — necessário para o ruleset. O `frontend-ci` roda em todo PR, mas os jobs pesados pulam pelo portão `changes` (o filtro fica no `if:` dos jobs, não no gatilho).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **react-doctor exige `--offline`** — o score depende de telemetria remota; sem `--offline` o gate é não-determinístico (memória `react-doctor-offline-determinism`).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
- **Sem staging remoto; prod só muda por promoção gated (pull-based)** — merge na `main` não deploya; o gate de evidência de staging depende de `make staging-full` **local** do autor; não há ambiente staging que a CI valide. Detalhe e gaps de deploy em [`deploy.spec.md`](./deploy.spec.md).
ntes, o `git log` com `...` trazia os commits que entraram na `main` depois do branch). Substitui os workflows apagados#
