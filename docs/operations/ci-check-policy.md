# CI Check Policy

Esta política define quais checks de CI bloqueiam merge em `main` e quais são apenas informativos.

## Convenção de nomes

- `"[required] ..."`: check bloqueante de merge.
- `"[info] ..."`: check informativo, não bloqueia merge.
- `"[ops] ..."`: rotina operacional (manual/schedule), fora do gate de PR.

## Checks bloqueantes (gate de PR)

Inventário dos jobs nomeados `[required]` em `.github/workflows/`. O nome `[required]`
sozinho **não** diz como o check bloqueia o merge — há três mecanismos (coluna
**Enforcement**):

- **ruleset (direto)** — listado nos `required_status_checks` do ruleset `Protect main`.
  Só vale para checks **sempre-reportantes**, em job simples (sem `matrix`, sem `uses:` de
  workflow reutilizável) de workflow sem `paths` no `pull_request`. Workflow pulado por
  `paths` deixa o check *pending* eterno; job com `matrix` publica `nome (valor)` e o context
  exigido nunca chega. Já job pulado por `if:` conta como **sucesso** para o GitHub: o risco
  aí é passar sem rodar.
- **via agregador** — o job do ruleset é um agregador com `needs` + assert e `if: always()`
  (**sempre reporta**), que só passa quando cada job agregado deu o resultado esperado.
  - `[required] tests` agrega os jobs **condicionais** de backend (rodam só com
    `backend_changed`; fora disso o assert exige `skipped`).
  - `[required] build/lint do frontend` agrega `frontend lint e build` e o Vitest dos testes
    afetados (`frontend unit (afetados)`). O Vitest completo, o piso de cobertura e o checklist
    rodam na CI noturna (`ci-noturna.yml`), e o `promote.yml` recusa release sem execução verde
    dela (P11, 07/12/2026).
- **path-filtered — exceção** — jobs com `paths:` no gatilho de `pull_request` não reportam
  em PR fora dos paths → não entram no ruleset sem antes remover o `paths` (ver exceções abaixo).

| Check | Workflow | Enforcement |
|---|---|---|
| `[required] tests` | `ci.yaml` (agregador dos gates de backend) | ruleset (direto) |
| `[required] lint` | `ci.yaml` | ruleset (direto) |
| `[required] backend rbac-lint` | `ci.yaml` | ruleset (direto) |
| `[required] backend impact` | `ci.yaml` | via agregador `[required] tests` |
| `[required] backend tests (runner)` | `ci.yaml` | via agregador `[required] tests` |
| `[required] backend typecheck (pyright)` | `ci.yaml` | via agregador `[required] tests` |
| `[nightly] docker parity (backend)` | `ci-noturna.yml` | veredito da CI noturna, condição do `promote.yml` |
| `[required] backend migrate-integrity` | `ci.yaml` | via agregador `[required] tests` |
| `[required] build/lint do frontend` | `frontend-ci.yml` (agregador do lint/build e do Vitest dos afetados) | ruleset (direto) |
| `[required] frontend lint e build` | `frontend-ci.yml` | via agregador `[required] build/lint do frontend` |
| `[required] frontend unit (afetados)` | `frontend-ci.yml` | via agregador `[required] build/lint do frontend` |
| `[required] react doctor quality gate` | `frontend-ci.yml` | ruleset (direto) |
| `[required] dependency review` | `dependency-review-scorecard.yml` | ruleset (direto) |
| `[required] Python Dependencies` | `security-scan.yml` | ruleset (direto) |
| `[required] Frontend Dependencies` | `security-scan.yml` | ruleset (direto) |
| `[weekly] Container Scan` | `security-scan.yml` (só agendado) | fora do PR; o Trivy do `deploy.yaml` barra a tag a cada merge |
| `[required] Secret Detection` | `security-scan.yml` | ruleset (direto) |
| `[required] docs quality (links + frontmatter)` | `docs-quality.yml` | ruleset (direto) |
| `[required] staging gate evidence` | `staging-gate-audit.yml` | ruleset (direto) |
| `[required] architecture dependency guardrails` | `architecture-guardrails.yml` | ruleset (direto) |
| `[required] rbac matrix doc drift` | `rbac-doc-drift.yml` | path-filtered — exceção (não no ruleset) |

Os **12** marcados **ruleset (direto)** estão nos `required_status_checks` do ruleset
`Protect main` (conferido em 07/12/2026 com `gh api .../rulesets`; o `checklist tests` saiu com o
checklist para a CI noturna, e o strict "branch atualizada" foi desligado no mesmo dia; o `Container Scan` saiu em 08/12/2026, com o docker parity e o e2e indo para a noturna). O `architecture dependency
guardrails` entrou depois de perder o path filter do `pull_request`.

> **A composição efetiva do ruleset é uma configuração do GitHub, não um arquivo do
> repositório.** A coluna **Enforcement** é o inventário do que *deveria* valer; conferir com
> `gh api /repos/<owner>/<repo>/rulesets` antes de assumir que os diretos continuam ligados.

> **Exceção conhecida (path-filtered) — `[required] rbac matrix doc drift`.** Usa `paths` no
> gatilho de `pull_request` (`rbac-doc-drift.yml:29-32`), então **não reporta** em PR fora dos
> paths e **não está no ruleset**. Ligá-lo sem antes remover o `paths` travaria todo PR que não
> toque `matrix.py`/`rbac_authorization_matrix.md` (check eternamente *pending*/"Expected").
> Para promovê-lo ao gate: remover o `paths` do `pull_request` (como `architecture-guardrails.yml`
> fez neste ciclo) ou renomeá-lo para `[info]`.

## Checks informativos

Estes checks não bloqueiam merge:

- `[info] backend tests core (runner)` (`ci.yaml`)
- `[info] backend tests dev_tools (runner)` (`ci.yaml`)
- `[nightly] e2e journeys (informativo)` (`ci-noturna.yml`) — saiu do PR no P11 (08/12/2026); não entra no veredito
- `[info] lighthouse CI` (`frontend-ci.yml`) — idem, path-gated ao frontend (2026-09)
- `[info] frontend PR report` (`frontend-ci.yml`) — idem; mantém **um** comentário no PR
  (marcador `<!-- as-frontend-report -->`, atualizado a cada push) com o size-limit e o
  Lighthouse contra os limites. Não comenta em PR de fork nem do Dependabot (token só-leitura)
- `[info] openssf scorecard` (`dependency-review-scorecard.yml`) — movido p/ schedule semanal, não roda por PR (2026-09)
- `[info] backend xdist canary (w=...,dist=...)` (`backend-xdist-canary.yml`) — schedule reduzido p/ mensal (2026-09)
- `[info] documentation build` (`docs.yml`)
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

- Todo novo check de PR deve ser classificado como `required` ou `info` no próprio nome.
- Só checks `required` **sempre-reportantes**, em job simples, entram direto no ruleset.
  Condicionais de backend (rodam com `backend_changed`) são enforçados pelo agregador
  `[required] tests` (`needs` + assert); nunca vão direto ao ruleset (pulado por `if:` conta
  como sucesso e deixaria passar sem rodar). Jobs com `matrix` (as partes do frontend) também
  só valem por um agregador com `if: always()` que confere o `result` de cada um.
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
