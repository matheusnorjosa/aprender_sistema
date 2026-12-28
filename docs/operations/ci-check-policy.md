# CI Check Policy

Esta política define quais checks de CI bloqueiam merge em `main` e quais são apenas informativos.

## Convenção de nomes

- `"[required] ..."`: check bloqueante de merge — só os 4 agregadores exigidos pelo ruleset.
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
  - `[required] backend` exige `[backend] backend impact`, `[backend] lint`, `[backend] backend
    rbac-lint`, `[backend] backend visibilidade por ano` e `prod compose contract` em todo PR (só
    `success` vale: pulado ou cancelado reprova), e os jobs **condicionais** de backend (rodam só
    com `backend_changed`; fora disso o assert exige `skipped`). Até 15/12/2026 os condicionais
    passavam por um agregador intermediário, `[backend] tests`, fundido no `[required] backend`.
  - `[required] frontend` exige `frontend lint e build`, o Vitest (dos testes afetados ou, quando
    muda dependência ou configuração, a suíte toda em partes). O `[frontend] react doctor quality
    gate` saiu em 21/12/2026. Até 15/12/2026 o lint/build e o Vitest passavam pelo agregador
    `[frontend] build/lint do frontend`, fundido no `[required] frontend`. O Vitest completo, o piso de cobertura e o checklist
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
| `[backend] lint` | `ci.yaml` | via agregador `[required] backend` |
| `[backend] backend rbac-lint` | `ci.yaml` | via agregador `[required] backend` |
| `[backend] backend visibilidade por ano` | `ci.yaml` | via agregador `[required] backend` (em todo PR, sem `paths` nem `if:`; é a guarda estrutural da virada de ano, #2458) |
| `prod compose contract` | `ci.yaml` | via agregador `[required] backend` |
| `[backend] backend impact` | `ci.yaml` | via agregador `[required] backend` |
| `[backend] backend tests core (parte N/2)` | `ci.yaml` | via agregador `[required] backend` (só no modo `completo`) |
| `[backend] backend tests dev_tools (runner)` | `ci.yaml` | via agregador `[required] backend` (só no modo `completo`) |
| `[backend] backend tests (runner)` | `ci.yaml` | via agregador `[required] backend` (só no modo `completo`) |
| `[backend] backend tests afetados (testmon)` | `ci.yaml` | via agregador `[required] backend` (só no modo `afetados`; roda também, fora do testmon, os testes com o marker `guarda`) |
| `[backend] backend tests de latência (sozinhos)` | `ci.yaml` | via agregador `[required] backend` (quando o backend muda) |
| `[backend] backend typecheck (pyright)` | `ci.yaml` | via agregador `[required] backend` |
| `[backend] backend migrate-integrity` | `ci.yaml` | via agregador `[required] backend` |
| `[required] frontend` | `frontend-ci.yml` (agregador do frontend) | ruleset (direto) |
| `[frontend] frontend lint e build` | `frontend-ci.yml` | via agregador `[required] frontend` |
| `[frontend] frontend unit (afetados)` | `frontend-ci.yml` | via agregador `[required] frontend` |
| `[frontend] frontend unit completo (parte N/3)` | `frontend-ci.yml` | via agregador `[required] frontend` (quando o `changes` pede a suíte toda) |
| `[required] seguranca` | `security-scan.yml` (agregador de segurança, só em PR) | ruleset (direto) |
| `[seguranca] dependency review` | `security-scan.yml` | via agregador `[required] seguranca` |
| `[seguranca] Python Dependencies` | `security-scan.yml` | via agregador `[required] seguranca` |
| `[seguranca] Frontend Dependencies` | `security-scan.yml` | via agregador `[required] seguranca` |
| `[weekly] Container Scan` | `security-scan.yml`, chamado pelo `semanal.yml` | fora do PR; escaneia as imagens em produção (digest do `deploy-pointer`); o Trivy do `deploy.yaml` barra a tag a cada merge |
| `[seguranca] Secret Detection` | `security-scan.yml` | via agregador `[required] seguranca` |
| `[required] guardrails` | `pr-guardrails.yml` (agregador dos guardrails) | ruleset (direto) |
| `[guardrails] docs (links, frontmatter, ADRs, âncoras, instruções, drift)` | `pr-guardrails.yml` | via agregador `[required] guardrails` |
| `[guardrails] arquitetura (import-linter + dependency-cruiser)` | `pr-guardrails.yml` | via agregador `[required] guardrails` |
| `[guardrails] drift da matriz RBAC` | `pr-guardrails.yml` (só quando a matriz muda) | via agregador `[required] guardrails` |
| `[guardrails] bats do deployer` | `pr-guardrails.yml` (só quando `v2/infra/deployer/` muda) | via agregador `[required] guardrails` |
| `[guardrails] bats do staging gate` | `pr-guardrails.yml` (só quando os scripts do staging gate mudam) | via agregador `[required] guardrails` |
| `[guardrails] mkdocs (docs/)` | `pr-guardrails.yml` (só quando `docs/` muda) | via agregador `[required] guardrails` |
| `[guardrails] actionlint` | `pr-guardrails.yml` (só quando `.github/workflows` ou `.github/actions` mudam) | via agregador `[required] guardrails` |

Os **4** marcados **ruleset (direto)** estão nos `required_status_checks` do ruleset
`Protect main` (eram 5 desde o Plano 25, conferido em 09/12/2026 com `gh api .../rulesets`;
strict "branch atualizada" desligado). Em 15/12/2026 saiu o `[required] staging gate evidence`
(`staging-gate-audit.yml`, apagado): ele só conferia 3 marcadores de texto no corpo do PR, e o
staging gate passou a rodar sozinho no build do merge (action `smoke-producao` no `deploy.yaml`,
antes do push; falhou, a tag não nasce). Na mesma data o `[nightly] docker parity (backend)` saiu
da CI noturna e do veredito: o smoke no build cobre a imagem de produção. Até 08/12/2026 o ruleset exigia 12 checks separados; o Plano 25 os
juntou nos agregadores e apagou `docs-quality.yml`, `architecture-guardrails.yml`,
`rbac-doc-drift.yml`, `deployer-bats.yml`, `staging-gate-bats.yml` e `docs.yml` (viraram jobs do
`pr-guardrails.yml`) e `dependency-review-scorecard.yml` (foi para o `security-scan.yml`).

> **A composição efetiva do ruleset é uma configuração do GitHub, não um arquivo do
> repositório.** A coluna **Enforcement** é o inventário do que *deveria* valer; conferir com
> `gh api /repos/<owner>/<repo>/rulesets` antes de assumir que os diretos continuam ligados.

## Checks informativos

Estes checks não bloqueiam merge:

- `[info] backend xdist canary (w=...,dist=...)` (`backend-xdist-canary.yml`) — schedule reduzido p/ mensal (2026-09)
- `[info] backend test` (`_backend-test.yml`, workflow reutilizável — o nome efetivo
  vem do job que o chama)

Saíram em 15/12/2026, por não barrarem nada: `[nightly] e2e journeys (informativo)`,
`[info] lighthouse CI` e `[info] frontend PR report` (decisão do Matheus: ninguém acompanhava) e
`[info] openssf scorecard` (`continue-on-error`, sem publicar o resultado). O tamanho do bundle segue barrado pelo `size-limit` no build do PR.

## Checks operacionais

Executados por `schedule`, `workflow_dispatch` ou `workflow_run`:

- `[ops] strict security headers (staging/prod)`
- `[ops] backend xdist canary summary`
- `[ops] slsa provenance + cosign` (`slsa-provenance.yml`, só por `workflow_call` do job `sign` do `deploy.yaml`)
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
  agregador `[required] backend` (`needs` + assert); nunca vão direto ao ruleset (pulado por `if:`
  conta como sucesso e deixaria passar sem rodar). Jobs com `matrix` (as partes do frontend)
  também só valem por um agregador com `if: always()` que confere o `result` de cada um.
- Workflow que publica check `required` não deve usar `paths` no gatilho de `pull_request`
  (senão o check não reporta em PR fora dos paths e o ruleset fica *pending* eterno).
- Checks `info` podem usar `continue-on-error`, com artifact/log para análise posterior.
- Não usar runners `self-hosted` nos gates de PR.
- Todos os jobs rodam na versão **fixa** do runner, `ubuntu-26.04`, desde 17/11/2026 (FER-58), e não em
  `ubuntu-latest`: a troca de Ubuntu passa a ser decisão nossa, num PR, em vez de chegar em silêncio (o
  `ubuntu-latest` virou 26.04 em 19/10 sem aviso no repo). Nenhum job usa `ubuntu-slim` hoje
  (o comentário do job `[seguranca] Frontend Dependencies`, no `security-scan.yml`, registra que ele deixou o `npm ci` 81% mais lento); levar um job leve para ele é
  decisão de PR.
- Ações de terceiros fixadas por SHA, com a versão no comentário; ação que ainda roda no Node 20 é trocada pela
  versão no Node 24 (FER-58).

## Monitoramento de custo (GitHub Actions)

- Revisão operacional mensal via API de billing:
  - `gh api /repos/<owner>/<repo>/actions/billing/usage`
- Duração por job: medir sob demanda, com `gh run list --workflow <arquivo> --event pull_request`
  e `gh run view <id> --json jobs`. A telemetria agendada (`ci-runtime-telemetry.yml`) foi
  removida: ficou 38 execuções vermelhas sem ação, e a janela congelou quando o gatilho `push` saiu.
