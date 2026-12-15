---
allowed-tools: Bash(git add:*), Bash(git commit:*), Bash(git status:*)
description: Prepare a clean commit and PR description
---

Componha uma mensagem de **conventional commit** (CP-06: `type(scope): mensagem`) resumindo a mudança e prepare a descrição da PR com: **contexto, abordagem, riscos e evidência de teste**.

Regras obrigatórias (AS v2):
- **NUNCA** incluir "Generated with Claude Code" nem co-author do Claude no commit ou na PR.
- Base `main`; **nunca** push direto na main (CP-07, enforced por hook) — abrir PR + squash merge.
- O corpo da PR não leva marcador do staging gate: desde 15/12/2026 ele roda sozinho no build do merge
  (`deploy.yaml`, action `smoke-producao`).

(think)
