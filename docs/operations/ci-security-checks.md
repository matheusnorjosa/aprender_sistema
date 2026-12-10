# CI Security Checks

Este guia explica os checks de segurança adicionados para PRs em `main`.
Para a política completa de `required` vs `info`, veja [CI Check Policy](ci-check-policy.md).

## Dependency Review (bloqueante)

Check: `[seguranca] dependency review` (via `[required] seguranca`)

Objetivo:
- Bloquear introdução de dependências com vulnerabilidades **HIGH/CRITICAL** no momento do PR.

Comportamento:
- Se o PR introduzir vulnerabilidade alta/crítica em dependências, o check falha.
- Repositório público: usa `actions/dependency-review-action` com threshold `high`.
- Repositório privado sem GHAS: usa fallback bloqueante:
  - Python: Trivy (`library`, `HIGH/CRITICAL`)
  - Frontend: `npm audit --omit=dev --audit-level=high`

Ação esperada quando falhar:
- Atualizar/remover dependência vulnerável no próprio PR.
- Se for dependência transitiva, atualizar o pacote raiz que a introduz.

## OpenSSF Scorecard (informativo inicial)

Check: `[info] openssf scorecard`

Objetivo:
- Medir postura de segurança do repositório sem bloquear merge nesta fase inicial.

Comportamento:
- O check roda só no agendamento semanal (segunda, 06:30 UTC) e por `workflow_dispatch`. Não roda em PR desde 2026-09 (corte de custo).
- Está em modo **informativo** (`continue-on-error`), então não bloqueia merge.
- O resultado é publicado como artifact: `openssf-scorecard-results`.

Ação recomendada:
- Monitorar tendência do score ao longo do tempo.
- Priorizar melhorias com pior pontuação antes de tornar esse check bloqueante.

## SLSA Provenance + Cosign (operacional)

Workflow: `SLSA Provenance and Signing`  
Job: `[ops] slsa provenance + cosign`

Objetivo:
- Gerar provenance SLSA para imagens backend/frontend ja publicadas.
- Assinar imagens com Cosign keyless (OIDC).
- Verificar assinatura e attestation no proprio workflow.

Gatilhos:
- `release.published`
- `workflow_dispatch` (input `release_tag`)

Comportamento:
- Nao e gate bloqueante de PR.
- Publica artifacts com evidencias de verificacao (`cosign-verify-*.json`, `attestation-verify-*.json`).
