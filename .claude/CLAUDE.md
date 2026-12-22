# Projeto: Aprender Sistema (AS) v2

> *Não estamos aqui para escrever código. Estamos aqui para fazer diferença.*

## Stack

- **Backend**: Python 3.12, Django 5.2, DRF, PostgreSQL 16, Redis 7, Docker
- **Frontend**: React 19, Vite 7, Ant Design 5, Tailwind CSS
- **Timezone**: `America/Fortaleza` (UTC storage)
- **Type Checking**: Pyright strict mode (PEP 695)
- **Objetivo**: Substituir 82.389 fórmulas Excel por plataforma web

## Quick Reference

```bash
cd v2 && make up
cd v2 && make verify-fast        # antes de entregar: só o que mudou (T=caminho escolhe os testes)
cd v2 && make verify             # completo, como a CI do PR
# Em worktree: `source infra/scripts/worktree-env.sh N` antes do `make up`. `aprender_dev-web-1` é só
# o stack do checkout principal. Pyright roda no container (o .venv do host não é igual ao da CI).
make import-acoes-dry FILE=...   # import via API DRF (dry-run); ETL legado REMOVIDO
cd v2/frontend && npm run test:checklist   # Playwright do checklist (e2e/checklist; CI noturna, backend com seed_frontend_contract_data)
# `make test-e2e` roda a suíte legada de v2/tests/playwright (fluxo Google; personas da lotação desde o #2125)
```

## Ferramentas — USO OBRIGATÓRIO

> **REGRA**: Antes de qualquer tarefa, verificar se existe ferramenta adequada.

**Skills**: `aprender-domain`, `django-patterns`,
`writing-standards`, `test-driven-development`,
`create-plan`/`implement-plan`, `continuity-ledger`,
`create-handoff`/`resume-handoff`,
`frontend-ui-engineering`, `performance-optimization`,
`debugging-and-error-recovery`, `deprecation-and-migration`,
`django-security`, `ci-github-actions`
(`etl-guidelines` DEPRECADA — ETL legado removido; ver `specs/backend/imports.spec.md`)

**Commands**: `/project_plan`, `/create-feature`, `/review-enhanced`,
`/approve-flow`, `/check-conflicts`,
`/deploy-staging`, `/project_git-pr`, `/test-coverage`, `/trim`
(`/etl-dry`·`/etl-apply` DEPRECADOS — usar `import_export_contract` / endpoints DRF)

**Agents**: `Explore` (buscar), `Plan` (arquitetar), `general-purpose` (multi-step), `Workflow` (fan-out)

**MCPs (wired)**: `MCP_DOCKER` (playwright, fetch, duckduckgo, dockerhub,
sequentialthinking) · `context7` (docs de libs — `.mcp.json`) · `oraculo-bd` (banco) ·
`multi-model` · `vercel` · Google Calendar.
**Não wired** (as defs antigas em `.claude/settings.json` eram inertes e foram removidas; Claude Code
só lê server-defs de `.mcp.json`, arquivo local e não versionado — `.gitignore`): postgres (use
`docker exec … manage.py dbshell`), github (use `gh` CLI), tree-sitter (use `graphify`), devdocs.

## Cláusulas Pétreas — IMUTÁVEIS

- **CP-01**: v2 roda APENAS em Docker (`cd v2 && make up`)
- **CP-02**: PA-01 a PA-07 — aprovação obrigatória para SUPER
- **CP-03**: RD-01 a RD-08 — disponibilidade com timezone Fortaleza; parte do choque de horário avisa e salva com confirmação (RD-01, 02/12 e 07/12/2026)
- **CP-04**: Workflow (Entender, Planejar, Implementar, Testar)
- **CP-05**: v1 congelado (branch `fix/v1-*` + PR para `main-v1`)
- **CP-06**: Conventional commits (`type(scope): message`)
- **CP-07**: Nunca push direto na main — **enforced por hook**
- **CP-08**: `INCLUDE_DEV_TOOLS=false` em produção

## Arquitetura

Mapa do código: ver o `CLAUDE.md` da raiz ('Onde mora cada coisa').

## RBAC

- **Módulo SSOT**: `apps.core.rbac` (DRF permissions, helpers, data-scope constants)
  - Idioma canônico: `permission_classes = [HasPerm("codename")]`
  - Composition: `HasPerm("a") | HasPerm("b")` (OR/AND/NOT)
  - Helpers não-DRF: `user_has_any_perm(user, *codenames)`
  - Convenção completa: `v2/docs/RBAC_NAMING.md`
- **De onde vem o poder (PR 12)**: só da lotação — superuser, pacote do perfil da gerência
  (vínculo EQUIPE/GERENTE vigente), direitos do papel vigente e vínculo GERENTE na Superintendência.
  `settings.RBAC_FONTE` vale `lotacao` por padrão; `uniao` é a volta de emergência. Grupo de setor e
  de função é **etiqueta**: dar grupo não concede acesso. Ver `v2/docs/specs/backend/rbac.spec.md`.
- **Setores (13)**: Superintendência, Vidas, Fluir, ACerta,
  Brincando, Sou da Paz, DAT, Controle, Diretoria, Comercial,
  Relacionamento, Logística Viagens, Logística Galpão
  (SSOT: `apps.core.constants.SETOR_GROUPS`)
- **Funções (5)**: Formador, Coordenador, Apoio de Coordenação, Gerente, Assistente Administrativo
  (SSOT: `apps.core.constants.FUNCAO_GROUPS`; sem capacidade desde o PR 8)
- **Aprovação**: regra única `solicitation_approval_basis` (superuser, GERENTE vigente na Superintendência,
  capacidade `approve_solicitation` pelo pacote ADMIN_OPERACIONAL do DAT ou CONTROLE); ver PA-02 em `v2/docs/specs/domain/politica-aprovacao.spec.md` (nenhum grupo aprova)
- **Lint guard**: `scripts/rbac_lint.py` bane `user.groups.filter(name=...)`
  fora de whitelist. CI job: `[backend] backend rbac-lint` (via `[required] backend`).

## Produção (2 VMs)

| VM         | Specs              | Serviços                                                              |
|------------|--------------------|----------------------------------------------------------------------|
| VM01\_App  | 4vCPU/16GB/60GB    | Nginx, Gunicorn, Celery, React, Redis 7 (container `redis`, rede interna) |
| VM02\_DB   | 4vCPU/16GB/300GB   | PostgreSQL 16                                                         |

Redis 7 (cache/sessions/broker) roda como **container na stack da VM01** (serviço `redis`, rede `backend-internal`, sem porta no host) — não é mais VM dedicada. SSOT: `v2/infra/README.md`, `v2/infra/ENVIRONMENTS.md`.

## Estado da pipeline export-contract (atualizado 2026-10-19; SSOT `v2/docs/specs/backend/imports.spec.md`)

- **Catálogo Projeto** consolidado 137→123 (E1 aplicado; E2 Caminho A: variantes numeradas = KEEP).
  Rename Superativar Língua Portuguesa N → **Superativar Linguagens N** (dev DB).
- **Resolver de Projeto** (`apps/core/services/export_contract_projeto_resolver.py`) — PR #1372
  mergeada. Canonicaliza & vs E / hífen / vírgula / prefixo PROJETO + aliases escopados por família.
- **Importer dedicado** (`apps/core/services/export_contract_importer.py` + command
  `import_export_contract.py`) — PR #1373 mergeada. **Dry-run por padrão**; `--apply` sem
  `--allow-entity` é bloqueado e grava só as entidades da allowlist. **Never-overwrite de campos
  protegidos** (Solicitacao.status, Formacao.data_formacao, Acompanhamento). Dois modos (`--mode`):
  `create-only` (padrão; só insere `would_create`) e `virada` (#2116, carga **única** da virada, decisões
  do dono de 16/10: atualiza o evento que ninguém mexeu pela tela; `--apply` exige `solicitacao` +
  `participation` juntos; depois do A5, `--allow-entity gcal_adocao` sozinha adota o Event ID do Google.
  O `--apply` dela exige `--gcal-verificado <arquivo>`, o JSON do `conferir_gcal_adocao` com menos de
  24 h (D63, #2179); sem ele, `CommandError`).
  Entidades graváveis e o passo a passo: `imports.spec.md` (seções de entidades e "Carga da virada").
- **REGRA**: antes de qualquer `--apply` com dado real: dry-run verde, OK do dono e backup do alvo.
  Re-import cego sobrescreveria os data-fixes manuais (D2/C3-A/C4.4); a carga da virada é uma só.
- **PA-01** no importer de eventos corrigido (#1370): SUPER nunca auto-aprova (mesmo evento passado).
- **react-doctor gate**: score depende de telemetria remota → exige `--offline` (memória `react-doctor-offline-determinism`).

## SDD — Specs vivas (consultar PRIMEIRO)

Para domínio, arquitetura ou contrato de módulo, ler as **specs vivas** em `v2/docs/specs/`
(índice `v2/docs/specs/INDEX_SDD.md`) — cada uma tem `status` + `last_verified` + `sources_of_truth`
(modelo SDD, ADR-017):

- `specs/domain/` — CP / RD / PA / RF (contratos imutáveis)
- `specs/backend/` — rbac, gcal, availability, solicitacao-approval, imports, backup-dr, dat, notificacoes, deslocamento, dev-tools
- `specs/frontend/` — pages, hooks-rbac, api-clients, **ux-principios** (ler antes de mexer em qualquer tela)
- `specs/infra/` — deploy, environments, ci

Gate de docs no CI: `scripts/check_doc_links.py` (links vivos) + `scripts/check_doc_frontmatter.py`.
**1 SSOT por tópico** — linkar, não duplicar; histórico em `v2/docs/_archive/` (imutável). ETL legado
(`apps.dat_ingest`) foi REMOVIDO — import atual = `import_export_contract` + endpoints DRF
(`specs/backend/imports.spec.md`).

## Delegação a subagents (economia de contexto/tokens)

Tarefa que envolve ler muitos arquivos → **delegar** e ficar só com a conclusão (não com o dump):

- **Explore** / **general-purpose** (Agent) — busca/varredura/investigação cross-arquivo.
- **Plan** — arquitetar antes de implementar.
- **Workflow** (multi-agent) — fan-out por cluster/finding em auditorias, migrações e revisões grandes.

Regra: o contexto principal é para **síntese e decisão**; leitura larga vai para agents. Lançar agents
independentes **em paralelo** (uma mensagem, vários tool calls). Criar agents novos para escopos
recorrentes em vez de repetir a investigação no contexto principal.

## Documentação

Consultar `v2/docs/`: INDEX\_DOCUMENTACAO (índice), PROJETO\_ORIGEM, GUIDE\_GCAL,
GUIDE\_AVAILABILITY, API\_REFERENCE, RBAC\_NAMING, OBSERVABILITY, BACKUP\_OPERATIONS,
DEPLOY\_CHECKLIST, SLO\_DEFINITIONS, DISASTER\_RECOVERY. Specs vivas em `v2/docs/specs/`.

## RTK (Rust Token Killer)

Instalado em `~/.local/bin/rtk.exe` + hook global em `settings.json`.
Comandos Bash passam automaticamente por `rtk hook claude` (transparente).
`ls`, `git`, `grep`, `gh`, `head` e `tail` rodam sem RTK (exclude_commands global).
Saída que parecer resumida demais? Usar `rtk proxy <cmd>`.

**Filtros locais do projeto:** `.rtk/filters.toml` (pytest, vite, pyright, docker logs).
Versionado, mas só vale depois de `rtk trust` na raiz e só para rtk rodado da raiz.
Na 0.50 só `pyright`, `vite build` e `yarn build` chegam a ele: `docker …` e `npm …`
vão para o módulo nativo do rtk. Editou o arquivo? O trust cai;
`RTK_TRUST_PROJECT_FILTERS=1 CI=1 rtk verify` roda os `[[tests.*]]` sem refazer o trust.

**Comandos diretos úteis:**

- `rtk gain` — analytics de economia de tokens
- `rtk proxy <cmd>` — bypass do filtro (debug profundo)
- `rtk discover` — analisa histórico para identificar oportunidades

**Quando usar bypass:** quando precisar de output raw (debug de stack trace
completa, investigar output verboso que foi filtrado demais).
