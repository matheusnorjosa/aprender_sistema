# CI Check Policy

Esta política define quais checks de CI bloqueiam merge em `main` e quais são apenas informativos.

## Convenção de nomes

- `"[required] ..."`: check bloqueante de merge — só os 5 agregadores exigidos pelo ruleset.
- `"[backend]"`, `"[frontend]"`, `"[seguranca]"`, `"[guardrails]"`: job de PR da área; bloqueia
  o merge pelo agregador `[required]` da área, não direto.
- `"[nightly] ..."` / `"[weekly] ..."`: roda na CI noturna (`ci-noturna.yml`) ou no agendamento
  semanal, fora do PR.
- `"[info] ..."`: check informativo, não bloqueia merge.
- `"[ops] ..."`: rotina operacional (manual/schedule), fora do gate de PR.

## Checks bloqueantes (gate de PR)

Cada workflow de PR tem um agregador `[required] X` com `if: always()` (sempre reporta, mesmo
com o run cancelado) que confere o `result` de cada job da área, e o ruleset exige só os
agregadores. Mecanismos (coluna **Enforcement**):

- **ruleset (direto)** — listado nos `required_status_checks` do ruleset `Protect main`.
  Só vale para checks **sempre-reportantes**, em job simples (sem `matrix`, sem `uses:` de
  workflow reutilizável) de workflow sem `paths` no `pull_request`. Workflow pulado por
  `paths` deixa o check *pending* eterno; job com `matrix` publica `nome (valor)` e o context
  exigido nunca chega. Já job pulado por `if:` conta como **sucesso** para o GitHub: o risco
  aí é passar sem rodar.
- **via agregador** — o job entra no `needs` + assert de um agregador; o agregador só passa
  quando cada job deu o resultado esperado.
  - `[required] backend` agrega `[backend] tests`, `[backend] lint`, `[backend] backend rbac-lint`
    e `prod compose contract`. O `[backend] tests` por sua vez agrega os jobs **condicionais** de
    backend (rodam só com `backend_changed`; fora disso o assert exige `skipped`).
  - `[required] frontend` agrega `[frontend] build/lint do frontend` e `[frontend] react doctor
    quality gate`. O `build/lint do frontend` agrega `frontend lint e build` e o Vitest dos testes
    afetados (`frontend unit (afetados)`). O Vitest completo, o piso de cobertura e o checklist
    rodam na CI noturna (`ci-noturna.yml`), e o `promote.yml` recusa release sem execução verde
    dela (P11, 07/12/2026).
  - `[required] seguranca` agrega as dependências Python e npm, a detecção de segredos e o
    dependency review.
  - `[required] guardrails` exige docs e arquitetura em todo PR; os demais jobs do
    `pr-guardrails.yml` rodam só quando a pasta deles muda (portão `[guardrails] o que mudou`, no
    `if:` dos jobs) e podem vir `skipped` só quando o portão terminou bem e disse que a pasta não
    mudou.

| Check | Workflow | Enforcement |
|---|---|---|
| `[required] backend` | `ci.yaml` (agregador do backend) | ruleset (direto) |
| `[backend] tests` | `ci.yaml` (agregador dos gates condicionais de backend) | via agregador `[required] backend` |
| `[backend] lint` | `ci.yaml` | via agregador `[required] backend` |
| `[backend] backend rbac-lint` | `ci.yaml` | via agregador `[required] backend` |
| `prod compose contract` | `ci.yaml` | via agregador `[required] backend` |
| `[backend] backend impact` | `ci.yaml` | via agregador `[backend] tests` |
| `[backend] backend tests (runner)` | `ci.yaml` | via agregador `[backend] tests` |
| `[backend] backend typecheck (pyright)` | `ci.yaml` | via agregador `[backend] tests` |
| `[nightly] docker parity (backend)` | `ci-noturna.yml` | veredito da CI noturna, condição do `promote.yml` |
| `[backend] backend migrate-integrity` | `ci.yaml` | via agregador `[backend] tests` |
| `[required] frontend` | `frontend-ci.yml` (agregador do frontend) | ruleset (direto) |
| `[frontend] build/lint do frontend` | `frontend-ci.yml` (agregador do lint/build e do Vitest dos afetados) | via agregador `[required] frontend` |
| `[frontend] frontend lint e build` | `frontend-ci.yml` | via agregador `[frontend] build/lint do frontend` |
| `[frontend] frontend unit (afetados)` | `frontend-ci.yml` | via agregador `[frontend] build/lint do frontend` |
| `[frontend] react doctor quality gate` | `frontend-ci.yml` | via agregador `[required] frontend` |
| `[required] seguranca` | `security-scan.yml` (agregador de segurança, só em PR) | ruleset (direto) |
| `[seguranca] dependency review` | `security-scan.yml` | via agregador `[required] seguranca` |
| `[seguranca] Python Dependencies` | `security-scan.yml` | via agregador `[required] seguranca` |
| `[seguranca] Frontend Dependencies` | `security-scan.yml` | via agregador `[required] seguranca` |
| `[weekly] Container Scan` | `security-scan.yml`, chamado pelo `semanal.yml` | fora do PR; o Trivy do `deploy.yaml` barra a tag a cada merge |
| `[seguranca] Secret Detection` | `security-scan.yml` | via agregador `[required] seguranca` |
| `[required] guardrails` | `pr-guardrails.yml` (agregador dos guardrails) | ruleset (direto) |
| `[guardrails] docs (links, frontmatter, ADRs, âncoras, instruções, drift)` | `pr-guardrails.yml` | via agregador `[required] guardrails` |
| `[guardrails] arquitetura (import-linter + dependency-cruiser)` | `pr-guardrails.yml` | via agregador `[required] guardrails` |
| `[guardrails] drift da matriz RBAC` | `pr-guardrails.yml` (só quando a matriz muda) | via agregador `[required] guardrails` |
| `[guardrails] bats do deployer` | `pr-guardrails.yml` (só quando `v2/infra/deployer/` muda) | via agregador `[required] guardrails` |
| `[guardrails] bats do staging gate` | `pr-guardrails.yml` (só quando os scripts do staging gate mudam) | via agregador `[required] guardrails` |
| `[guardrails] mkdocs (docs/)` | `pr-guardrails.yml` (só quando `docs/` muda) | via agregador `[required] guardrails` |
| `[guardrails] actionlint` | `pr-guardrails.yml` (só quando `.github/workflows` ou `.github/actions` mudam) | via agregador `[required] guardrails` |
| `[required] staging gate evidence` | `staging-gate-audit.yml` | ruleset (direto) |

Os **5** marcados **ruleset (direto)** estão nos `required_status_checks` do ruleset
`Protect main` (conferido em 09/12/2026 com `gh api .../rulesets`, Plano 25; strict "branch
atualizada" desligado). Até 08/12/2026 o ruleset exigia 12 checks separados; o Plano 25 os
juntou nos agregadores e apagou `docs-quality.yml`, `architecture-guardrails.yml`,
`rbac-doc-drift.yml`, `deployer-bats.yml`, `staging-gate-bats.yml` e `docs.yml` (viraram jobs do
`pr-guardrails.yml`) e `dependency-review-scorecard.yml` (foi para o `security-scan.yml`).

> **A composição efetiva do ruleset é uma configuração do GitHub, não um arquivo do
> repositório.** A coluna **Enforcement** é o inventário do que *deveria* valer; conferir com
> `gh api /repos/<owner>/<repo>/rulesets` antes de assumir que os diretos continuam ligados.

## Checks informativos

Estes checks não bloqueiam merge:

- `[info] backend tests core (parte N/2)` (`ci.yaml`)
- `[info] backend tests dev_tools (runner)` (`ci.yaml`)
- `[nightly] e2e journeys (informativo)` (`ci-noturna.yml`) — saiu do PR no P11 (08/12/2026); não entra no veredito
- `[info] lighthouse CI` (`frontend-ci.yml`) — idem, path-gated ao frontend (2026-09)
- `[info] frontend PR report` (`frontend-ci.yml`) — idem; mantém **um** comentário no PR
  (marcador `<!-- as-frontend-report -->`, atualizado a cada push) com o size-limit e o
  Lighthouse contra os limites. Não comenta em PR de fork nem do Dependabot (token só-leitura)
- `[info] openssf scorecard` (`security-scan.yml`) — só na rodada semanal (`semanal.yml`), não roda por PR (2026-09)
- `[info] backend xdist canary (w=...,dist=...)` (`backend-xdist-canary.yml`) — schedule reduzido p/ mensal (2026-09)
- `[info] backend test` (`_backend-test.yml`, workflow reutilizável — o nome efetivo
  vem do job que o chama)

## Checks operacionais

Executados por `schedule`, `workflow_dispatch` ou `workflow_run`:

- `[ops] strict security headers (staging/prod)`
- `[ops] backend xdist canary summary`
- `[ops] frontend monthly metrics (medir)` e `(publicar)` (`frontend-metrics-monthly.yml`) — dia 1º, ~09:17 de Fortaleza: mede a `main` (size-limit + Lighthouse, sem bloquear nada) e deixa um comentário novo por execução na issue #2066, com a variação contra a medição anterior
- `[ops] slsa provenance + cosign`
- `[ops] promote (assina ponteiro)` (`promote.yml`, gated no Environment `production`)
- `[ops] notas de producao na Release` (`release-notes-producao.yml`), disparado por `workflow_run` quando o promote termina

## Trilha Canary Backend xdist

- Documento operacional: [CI Backend xdist Canary](ci-backend-xdist-canary.md)
- Backlog de estabilizacao: [CI Backend xdist Stabilization Backlog](ci-backend-xdist-stabilization-backlog.md)
- Finalidade: rodar a suíte inteira num banco **migrado** (o gate roda `--no-migrations`), na matriz de paralelismo (`pytest-xdist`), sem alterar o gate obrigatório. O alerta vai para a issue do canary (marcador `<!-- as-xdist-canary -->`), descrita no documento operacional.
- Regra: findings recorrentes da trilha canary viram issues de estabilização antes de qualquer promoção para o caminho obrigatório.

## Regras de governança

- Todo novo check de PR deve ser classificado no próprio nome: prefixo da área (`[backend]`,
  `[frontend]`, `[seguranca]`, `[guardrails]`) e entrada no `needs` do agregador `[required]` dela,
  ou `info`.
- Só os agregadores `[required]` **sempre-reportantes** (`if: always()`), em job simples, entram
  direto no ruleset. Condicionais de backend (rodam com `backend_changed`) são enforçados pelo
  agregador `[backend] tests` (`needs` + assert); nunca vão direto ao ruleset (pulado por `if:`
  conta como sucesso e deixaria passar sem rodar). Jobs com `matrix` (as partes do frontend)
  também só valem por um agregador com `if: always()` que confere o `result` de cada um.
- Workflow que publica check `required` não deve usar `paths` no gatilho de `pull_request`
  (senão o check não reporta em PR fora dos paths e o ruleset fica *pending* eterno).
- Checks `info` podem usar `continue-on-error`, com artifact/log para análise posterior.
- Não usar runners `self-hosted` nos gates de PR.
- Todos os jobs rodam na versão **fixa** do runner, `ubuntu-26.04`, desde 17/11/2026 (FER-58), e não em
  `ubuntu-latest`: a troca de Ubuntu passa a ser decisão nossa, num PR, em vez de chegar em silêncio (o
  `ubuntu-latest` virou 26.04 em 19/10 sem aviso no repo). Nenhum job usa `ubuntu-slim` hoje
  (`security-scan.yml:248` registra que ele deixou o `npm ci` 81% mais lento); levar um job leve para ele é
  decisão de PR.
- Ações de terceiros fixadas por SHA, com a versão no comentário; ação que ainda roda no Node 20 é trocada pela
  versão no Node 24 (FER-58).

## Monitoramento de custo (GitHub Actions)

- Revisão operacional mensal via API de billing:
  - `gh api /repos/<owner>/<repo>/actions/billing/usage`
- Duração por job: medir sob demanda, com `gh run list --workflow <arquivo> --event pull_request`
  e `gh run view <id> --json jobs`. A telemetria agendada (`ci-runtime-telemetry.yml`) foi
  removida: ficou 38 execuções vermelhas sem ação, e a janela congelou quando o gatilho `push` saiu.
