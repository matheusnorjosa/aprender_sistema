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

## OpenSSF Scorecard (removido)

Saiu da CI em 15/12/2026: rodava só na semanal, com `continue-on-error`, sem publicar o
resultado (só artefato). O Safety saiu junto; o gate de CVE Python é o pip-audit
(`[seguranca] Python Dependencies`).

## SLSA Provenance + Cosign (operacional)

Workflow: `SLSA Provenance and Signing`  
Job: `[ops] slsa provenance + cosign`

Objetivo:
- Gerar provenance SLSA para imagens backend/frontend ja publicadas.
- Assinar imagens com Cosign keyless (OIDC).
- Verificar assinatura e attestation no proprio workflow.

Gatilho:
- `workflow_call`, chamado pelo job `sign` do `deploy.yaml` a cada release. `release.published`
  e `workflow_dispatch` saíram em 15/12/2026: nunca dispararam com sucesso (a Release nasce
  com o `GITHUB_TOKEN`, que não dispara workflow).

Comportamento:
- Nao e gate bloqueante de PR.
- Publica artifacts com evidencias de verificacao (`cosign-verify-*.json`, `attestation-verify-*.json`).
