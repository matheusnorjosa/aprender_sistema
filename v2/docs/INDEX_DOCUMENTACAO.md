# 📚 Índice da Documentação - AS v2

**Última Atualização**: 2026-07-24 (varredura de veracidade contra o código)

> **Como ler os números desta página**: são contagens **estáticas** feitas contra este
> repositório em 2026-07-24 (`main` = `8b6bd1fd`) e recontadas em 2026-10-19, com o critério
> registrado ao lado de cada métrica. Contam **declarações**, não casos executados — `pytest.mark.parametrize` e
> `test.each` multiplicam o número real de casos quando a suíte roda.

---

## 🚦 Estado do sistema

O retrato honesto do que está vivo hoje em produção mora no documento vivo da auditoria
modular M00–M28: **[audits/ACHADOS_REAIS.md](./audits/ACHADOS_REAIS.md)** (severidades,
atores reais e status por achado). Use **aquelas** severidades — as do relatório longo de
investigação não valem.

---

## 📊 Visão Geral do Sistema

| Métrica | Valor | Critério de contagem |
|---------|-------|----------------------|
| **Models Django** | **40** (app `core`) | 39 `class X(models.Model)` em `v2/backend/apps/core/models/` + `Usuario(AbstractUser)`. Nenhum abstrato, nenhum proxy. Excluídos 27 `models.TextChoices` (enums). `dev_tools` não define models. |
| **API Endpoints** | ver [API_REFERENCE.md](./API_REFERENCE.md) | Referência **curada**. O inventário exaustivo é o schema OpenAPI em `/api/schema/` (drf-spectacular). Número não duplicado aqui — ADR-017. |
| **Testes backend** (pytest) | **4.385** funções em **394** arquivos | `def test_` em arquivos `test_*.py` sob `v2/backend/apps/` (recontado em 2026-10-19) |
| **Testes frontend** (vitest) | **1.095** blocos em **156** arquivos | `it()` / `test()` em `*.test.ts(x)` sob `v2/frontend/src/` |
| **Testes E2E** (Playwright) | **168** blocos em **29** arquivos | `test()` em `v2/frontend/e2e/**/*.spec.ts` (recontado em 2026-10-19; não conta os `test()` gerados por laço) |
| **Rotas do frontend** | **54** | atributos `path="…"` em `v2/frontend/src/components/AppRoutes.tsx` |
| **Componentes de página** | 42 `*Page.tsx` | de 58 `.tsx` não-teste em `v2/frontend/src/pages/`; os outros 16 são subcomponentes e helpers (`columns`/`constants`/`helpers`) |
| **Management commands** | **37** | `core` 23 + `dev_tools` 14 |
| **Type Hints** | Pyright `strict` | `v2/backend/pyproject.toml` |
| **Gate de cobertura** | 85% | `v2/backend/pytest.ini` (`fail_under = 85`) e `codecov.yml` |
| **Documentos** | 107 vivos em `v2/docs/` · 88 em `_archive/` · 48 em `docs/` (MkDocs) | `.md`, `_archive/` contado à parte |

---

## 🎯 Guias Principais

### 0. 🔒 **Política Público x Privado**

**Arquivo**: [PUBLIC_PRIVATE_POLICY.md](./PUBLIC_PRIVATE_POLICY.md)

**Quando usar**: Antes de criar/editar docs em repositório público.

---

### 1. 📋 **CLAUDE.md** (Guia Principal)

**Arquivo**: `.claude/CLAUDE.md` (**versionado**; as exceções locais estão no `.gitignore`, decisão D3)

**Quando usar**: Ponto de entrada para qualquer trabalho no projeto.

**Conteúdo**:
- Status atual do projeto
- Ferramentas disponíveis (skills, commands, agents)
- Cláusulas Pétreas (CP-01 a CP-08)
- Arquitetura Backend/Frontend
- RBAC e permissões
- Quick reference

---

### 2. 🔐 **RBAC e Controle de Acesso**

Desde o PR 12 o poder vem da lotação (ADR-020): `Usuário → Lotação (EquipeGerencia: gerência + papel) → pacote do perfil da gerência + direitos do papel vigente → Capabilities (PermissaoFuncional) ← Policies ← Views/Rotas`. O grupo Django (Setor/Função) é etiqueta; só soma capacidade em `RBAC_FONTE=uniao`, a volta de emergência. SSOT: [specs/backend/rbac.spec.md](./specs/backend/rbac.spec.md) e [ADR-020](./adr/ADR-020-lugar-onde-trabalha-da-o-poder.md).

| Documento | Papel |
|-----------|-------|
| [rbac_authorization_matrix.md](./rbac_authorization_matrix.md) | **SSOT declarativo** de "quem pode o quê". O bloco §3 é gerado de `apps/core/rbac/matrix.py` e guardado por CI (`pr-guardrails.yml`, job `[guardrails] drift da matriz RBAC`). |
| [specs/backend/rbac.spec.md](./specs/backend/rbac.spec.md) | Spec do subsistema (HasPerm, policies, lint) |
| [GUIA_ADMIN_RBAC.md](./GUIA_ADMIN_RBAC.md) | Operação: grupos, lotação e aprovação (a matriz Grupo × Capability muda só por PR, D21) |
| [RBAC_NAMING.md](./RBAC_NAMING.md) | Convenção de nomes de grupos/capabilities |
| [audits/2026-07-17-rbac-security-audit.md](./audits/2026-07-17-rbac-security-audit.md) | Auditoria de segurança RBAC (2026-07) |
| [_archive/RBAC_COMPLETO.md](./_archive/RBAC_COMPLETO.md) | **Histórico** — descreve o modelo anterior, por setor/função. Não use como referência atual. |

---

### 3. 🏢 **Estrutura Organizacional**

**Arquivo**: [_archive/MAPEAMENTO_COMPLETO_SETORES_GERENCIAS.md](./_archive/MAPEAMENTO_COMPLETO_SETORES_GERENCIAS.md) _(histórico)_

**Quando usar**: Entender a hierarquia Gerências → Setores → Projetos como ela foi mapeada
na migração. Para o comportamento atual de autorização, use a matriz RBAC acima.

---

### 4. 📄 **Origem do Projeto**

**Arquivo**: [PROJETO_ORIGEM.md](./PROJETO_ORIGEM.md)

**Quando usar**: Entender contexto, RFs, stack tecnológico.

**Conteúdo**:
- Lógica das planilhas originais
- Códigos de disponibilidade (E/M/D/P/T/X)
- Stack tecnológica
- Requisitos Funcionais (RF01-RF08)

---

## 🧭 Specs vivas (modelo SDD — ADR-017)

**Índice**: [specs/INDEX_SDD.md](./specs/INDEX_SDD.md)

Cada módulo em produção tem uma spec versionada, datada e rastreável ao código
(`sources_of_truth` no frontmatter). Quando uma spec e este índice divergirem,
**a spec vence** — este arquivo apenas aponta.

| Área | Specs |
|------|-------|
| `domain/` | [cláusulas pétreas](./specs/domain/clausulas-petreas.spec.md) · [disponibilidade](./specs/domain/regras-disponibilidade.spec.md) · [aprovação](./specs/domain/politica-aprovacao.spec.md) · [requisitos funcionais](./specs/domain/requisitos-funcionais.spec.md) |
| `backend/` | [rbac](./specs/backend/rbac.spec.md) · [availability](./specs/backend/availability.spec.md) · [aprovação](./specs/backend/solicitacao-approval.spec.md) · [gcal](./specs/backend/gcal.spec.md) · [imports](./specs/backend/imports.spec.md) · [backup-dr](./specs/backend/backup-dr.spec.md) · [dat](./specs/backend/dat.spec.md) · [notificações](./specs/backend/notificacoes.spec.md) · [deslocamento](./specs/backend/deslocamento.spec.md) · [dev-tools](./specs/backend/dev-tools.spec.md) |
| `frontend/` | [pages](./specs/frontend/pages.spec.md) · [hooks-rbac](./specs/frontend/hooks-rbac.spec.md) · [api-clients](./specs/frontend/api-clients.spec.md) |
| `infra/` | [deploy](./specs/infra/deploy.spec.md) · [environments](./specs/infra/environments.spec.md) · [ci](./specs/infra/ci.spec.md) |

**ADRs** (decisões arquiteturais): [docs/architecture/project-decisions/README.md](../../docs/architecture/project-decisions/README.md)
· ADR local de hashing: [adr/ADR-012-sha1-idempotency-hashes.md](./adr/ADR-012-sha1-idempotency-hashes.md)

---

## 📑 Documentação Técnica

### 📡 **API Reference**

**Arquivo**: [API_REFERENCE.md](./API_REFERENCE.md) · exemplos em [API_EXAMPLES.md](./API_EXAMPLES.md)

- Endpoints de uso corrente, com status (stable/beta/deprecated/internal)
- Permissão exigida por rota
- Códigos de erro e paginação
- Inventário completo e sempre atualizado: `/api/schema/`

---

### 🗓️ **Google Calendar Integration**

**Arquivo**: [GUIDE_GCAL.md](./GUIDE_GCAL.md) · spec: [specs/backend/gcal.spec.md](./specs/backend/gcal.spec.md)

- RF05/RF06 completo
- Service Account vs OAuth
- Dry-run/apply workflow
- Fake vs Google client
- Meet link generation

---

### 📅 **Regras de Disponibilidade**

**Arquivo**: [GUIDE_AVAILABILITY.md](./GUIDE_AVAILABILITY.md) · spec: [specs/domain/regras-disponibilidade.spec.md](./specs/domain/regras-disponibilidade.spec.md)

- RD-01 a RD-08 completo
- Implementação em availability_service.py
- Códigos de conflito (X, T, P, D, M)
- Testes obrigatórios

---

### ✅ **Política de Aprovação**

**Arquivo**: [IMPLEMENTACAO_PA.md](./IMPLEMENTACAO_PA.md) · spec: [specs/domain/politica-aprovacao.spec.md](./specs/domain/politica-aprovacao.spec.md)

- PA-01 a PA-07 completo
- Fluxo SUPER vs NAO_SUPER
- Implementação técnica

---

### 📥 **Importações (export-contract)**

**Arquivos**:
- [imports/README.md](./imports/README.md) - Índice do pipeline de importação
- [imports/ordem_de_importacao.md](./imports/ordem_de_importacao.md)
- [imports/dry_run_response_contract.md](./imports/dry_run_response_contract.md)
- [imports/usuarios.md](./imports/usuarios.md) · [imports/disponibilidade.md](./imports/disponibilidade.md) · [imports/agenda_solicitacoes.md](./imports/agenda_solicitacoes.md) · [imports/produtos_controle.md](./imports/produtos_controle.md)
- [imports/ROTEIRO_CONFERENCIA_TELAS_POS_CARGA.md](./imports/ROTEIRO_CONFERENCIA_TELAS_POS_CARGA.md) - Conferir as telas depois de cada passo da carga da virada (fechou a #1900)
- Spec: [specs/backend/imports.spec.md](./specs/backend/imports.spec.md)
- **Espelho Sistema × Planilha**: [ESPELHO_SISTEMA_PLANILHA.md](./ESPELHO_SISTEMA_PLANILHA.md) — o que o sistema faz com o contrato da planilha (contraparte da `REFERENCIA-DOMINIO.md`); dependências de import + requisitos + a §9.1 re-verificada

---

### 📊 **SLOs e Performance**

**Arquivo**: [SLO_DEFINITIONS.md](./SLO_DEFINITIONS.md)

- Métricas de latência (p50, p95, p99)
- Targets de disponibilidade
- Alertas configurados

---

### 🔄 **Backup e Disaster Recovery**

**Arquivos**:
- [BACKUP_OPERATIONS.md](./BACKUP_OPERATIONS.md)
- [DISASTER_RECOVERY.md](./DISASTER_RECOVERY.md)
- [GUIDE_DR.md](./GUIDE_DR.md)
- Spec: [specs/backend/backup-dr.spec.md](./specs/backend/backup-dr.spec.md)

---

### 🚀 **Deploy e Produção**

**Arquivos**:
- [DEPLOY_CHECKLIST.md](./DEPLOY_CHECKLIST.md) - Checklist completo (inclui go-live local, §4.5)
- [SCALING.md](./SCALING.md) - Escalabilidade
- [RUNBOOK.md](./RUNBOOK.md) - Runbook operacional · [RUNBOOK_concurrency.md](./RUNBOOK_concurrency.md)
- Notas de release: na GitHub Release promovida (a marcada _Latest_ = produção) · [_archive/RELEASE_NOTES.md](./_archive/RELEASE_NOTES.md) - **Histórico**: parou no PR #52 (2025-10-29)
- Specs: [infra/deploy](./specs/infra/deploy.spec.md) · [infra/environments](./specs/infra/environments.spec.md) · [infra/ci](./specs/infra/ci.spec.md)
- [_archive/GO_LIVE_CHECKLIST.md](./_archive/GO_LIVE_CHECKLIST.md) - **Histórico**: consolidado em `DEPLOY_CHECKLIST.md` §4.5

---

### 🧾 **Relatórios e Consolidados**

**Arquivos**:
- [reports/README.md](./reports/README.md) - Índice dos relatórios técnicos
- [reports/AUDITORIA_DOCUMENTAL_2026-06-19.md](./reports/AUDITORIA_DOCUMENTAL_2026-06-19.md)
- [reports/RELATORIO_TECNICO_ARQUITETURA_2026-03-06.md](./reports/RELATORIO_TECNICO_ARQUITETURA_2026-03-06.md)
- [reports/BACKLOG_QUALIDADE_SISTEMA_2026-03-06.md](./reports/BACKLOG_QUALIDADE_SISTEMA_2026-03-06.md)
- [reports/ESTIMATIVAS_PRAZOS_QUALIDADE_2026-03-06.md](./reports/ESTIMATIVAS_PRAZOS_QUALIDADE_2026-03-06.md)
- [reports/CLASSIFICACAO_PUBLICO_PRIVADO_2026-03-09.md](./reports/CLASSIFICACAO_PUBLICO_PRIVADO_2026-03-09.md)
- [_archive/reports/relatorio_deploy.md](./_archive/reports/relatorio_deploy.md) _(histórico)_

---

### 🔍 **Auditorias**

**Arquivos**:
- [audits/ACHADOS_REAIS.md](./audits/ACHADOS_REAIS.md) - **Documento vivo** da auditoria M00–M28 (use estas severidades)
- [audits/2026-07-17-system-module-audit.md](./audits/2026-07-17-system-module-audit.md) - Investigação modular M00–M28 (histórico e imutável; acertava mecanismos, errava consequências)
- [audits/2026-07-17-rbac-security-audit.md](./audits/2026-07-17-rbac-security-audit.md) - Auditoria de segurança RBAC
- [audits/PLATFORM_HARDCODED_RULES_AUDIT_2026-05.md](./audits/PLATFORM_HARDCODED_RULES_AUDIT_2026-05.md) - Regras hardcoded na plataforma

---

### 🔎 **Análises Técnicas**

**Arquivos**:
- [analysis/README.md](./analysis/README.md) - Índice das análises técnicas
- [analysis/COVERAGE_POLICY.md](./analysis/COVERAGE_POLICY.md) - Política de cobertura (gate de 85%)
- [_archive/analysis/ANALISE_COMPLETA_SISTEMA.md](./_archive/analysis/ANALISE_COMPLETA_SISTEMA.md) _(histórico)_
- [_archive/analysis/ANALISE_ESCALABILIDADE.md](./_archive/analysis/ANALISE_ESCALABILIDADE.md) _(histórico)_

---

### 🛡️ **Hardening Cybersegurança (Execução)**

**Arquivos**:
- [plans/PLAN_cybersecurity_hardening_2026-03-09.md](./plans/PLAN_cybersecurity_hardening_2026-03-09.md)
- [issues/README.md](./issues/README.md)
- [issues/security_hardening_2026-03-09/README.md](./issues/security_hardening_2026-03-09/README.md) - SEC-001 a SEC-010

---

## 🏗️ Planos de Implementação

**Índice**: [plans/README.md](./plans/README.md)

| Plano | Tema |
|-------|------|
| [PLAN_sdd_migration_2026-06-19.md](./plans/PLAN_sdd_migration_2026-06-19.md) | Migração para o modelo SDD (ADR-017) |
| [PLAN_API_CANONICA_DEFINITIVA_2026-03-09.md](./plans/PLAN_API_CANONICA_DEFINITIVA_2026-03-09.md) | Base canônica `/api` |
| [PLAN_cybersecurity_hardening_2026-03-09.md](./plans/PLAN_cybersecurity_hardening_2026-03-09.md) | Hardening de segurança |
| [PLAN_code_analysis_tools.md](./plans/PLAN_code_analysis_tools.md) | Ferramentas de análise estática |
| [PLAN_mobile_responsiveness.md](./plans/PLAN_mobile_responsiveness.md) | Responsividade mobile |
| [2026-07-17-rbac-correcao-definitiva.md](./plans/2026-07-17-rbac-correcao-definitiva.md) | Correção definitiva de RBAC |
| [2026-07-17-p0-1-tier0-groupviewset.md](./plans/2026-07-17-p0-1-tier0-groupviewset.md) | P0-1 Tier-0 `GroupViewSet` |

### ✅ Concluídos _(arquivados — histórico)_

| Plano | Status | PR |
|-------|--------|-----|
| [PLAN_type_hints_100.md](./_archive/plans/PLAN_type_hints_100.md) | ✅ Completo | #392, #394 |
| [PLAN_maturity_gaps.md](./_archive/plans/PLAN_maturity_gaps.md) | ✅ Completo | #390 |
| [PLAN_infrastructure_scaling.md](./_archive/plans/PLAN_infrastructure_scaling.md) | ✅ Completo | #391 |
| [PLAN_multi_sector_availability.md](./_archive/plans/PLAN_multi_sector_availability.md) | ✅ Completo | #389 |
| [PLAN_dev_tools_app.md](./_archive/plans/PLAN_dev_tools_app.md) | ✅ Completo | #340 |
| [PLAN_separate_dev_prod.md](./_archive/plans/PLAN_separate_dev_prod.md) | ✅ Completo | #339 |

---

## 🛠️ Documentação de Desenvolvimento

### 📝 **Padrões de Código**

**Arquivos**:
- [TYPE_HINTS_GUIDE.md](./TYPE_HINTS_GUIDE.md) - Guia de type hints
- [PYRIGHT_SETUP.md](./PYRIGHT_SETUP.md) - Configuração Pyright
- [TESTING_POLICY.md](./TESTING_POLICY.md) - Política de testes
- [TESTING_MSW.md](./TESTING_MSW.md) - Mock Service Worker no frontend
- [ACID_POLICY.md](./ACID_POLICY.md) - Transações e consistência
- [DATA_FIXES.md](./DATA_FIXES.md) - Disciplina de datafix

---

### 🎨 **Design System (Frontend)**

**Arquivo**: [DESIGN_SYSTEM.md](./DESIGN_SYSTEM.md)

- Cadeia SSOT de cor (BRAND_COLORS → CSS vars → AntD/Tailwind/CSS) e os pares-espelho manuais
- Paleta da marca e tokens de tema claro/escuro
- Racional WCAG do acento do tema escuro (`#ea2a33` → `#2FA37D`, PR #1846)
- Checklist para alterar uma cor sem regressão de contraste

---

### 🔧 **Infraestrutura**

**Arquivos**:
- [LOGGING.md](./LOGGING.md) - Structured logging
- [OBSERVABILITY.md](./OBSERVABILITY.md) - Métricas e monitoramento

---

### 🪝 **Dev Hooks**

**Arquivo**: [DEV_HOOKS.md](./DEV_HOOKS.md)

- Hooks de desenvolvimento
- Automações locais

---

## 📦 Módulos Específicos

### 📊 **DAT Module**

**Arquivo**: [specs/backend/dat.spec.md](./specs/backend/dat.spec.md)

- Acompanhamento de turmas
- Workflow FORMAR/AVALIAR
- CRUD e filtros

**Histórico**: [_archive/SPEC_DAT_REGISTROS.md](./_archive/SPEC_DAT_REGISTROS.md)

---

### 🔔 **Ações e Notificações (32 Passos)**

**Arquivo**: [specs/backend/notificacoes.spec.md](./specs/backend/notificacoes.spec.md)

---

### 🗺️ **Mapa do Brasil**

**Arquivo**: [_archive/BACKLOG_MAPA_BRASIL.md](./_archive/BACKLOG_MAPA_BRASIL.md) _(histórico — backlog de funcionalidades)_

---

## 📋 Referência de Arquitetura

### Backend — 40 models no app `core`

| App | Models | Arquivos de definição |
|-----|--------|-----------------------|
| **core** | 40 | `apps/core/models/`: `usuario.py`, `organizacao.py`, `solicitacao.py`, `agenda.py`, `workflow.py`, `config.py`, `auditoria.py`, `integracao.py`, `import_job.py`, `permissao_funcional.py`, `group_classificacao.py`, `formacao.py`, `acompanhamento.py`, `prova.py`, `plano_formacoes.py`, `dat_registro.py`, `dat_coordenador.py`, `dat_acao.py`, `dat_compra.py`, `dat_cadastro.py`, `acoes_notificacao.py`, `feedback.py`, `gcal_copia.py` |
| **dev_tools** | 0 | — |

A lista nominal e a estrutura do pacote estão em `apps/core/models/__init__.py` (`__all__`),
que é a fonte a consultar — não replicada aqui (ADR-017).

---

### API

O contrato está em [API_REFERENCE.md](./API_REFERENCE.md); o inventário exaustivo de rotas é
o schema OpenAPI servido em `/api/schema/`. Não há número de endpoints mantido à mão neste índice.

---

### Management Commands — 37

| App | Commands | Exemplos |
|-----|----------|----------|
| **core** | 23 | `import_export_contract`, `preagenda_to_gcal`, `gcal_copia`, `conferir_gcal_adocao`, `compliance_audit`, `lgpd_export`, `rbac_matrix_doc`, `rotate_gcal_encryption_key`, `sync_municipios_ibge`, `popular_coordenadas_municipios` |
| **dev_tools** | 14 | `seed_rbac`, `seed_gerencias`, `seed_e2e_users`, `backfill_is_online`, `cleanup_e2e_data` |

`dev_tools` é desabilitado em produção (CP-08) — ver [specs/backend/dev-tools.spec.md](./specs/backend/dev-tools.spec.md).

---

### Testes

| Camada | Arquivos | Declarações de teste |
|--------|---------:|---------------------:|
| Backend (pytest, `v2/backend/apps/`) | 394 | 4.385 |
| Frontend (vitest, `v2/frontend/src/`) | 156 | 1.095 |
| E2E (Playwright, `v2/frontend/e2e/`) | 29 | 168 |

Contagem estática de declarações (`def test_`, `it()`, `test()`). O número de casos
efetivamente executados é **maior**, por causa de parametrização. Gate de cobertura: 85%
(ver [analysis/COVERAGE_POLICY.md](./analysis/COVERAGE_POLICY.md)).

---

## 🔗 Referências Cruzadas

| Se você quer... | Consulte... |
|-----------------|-------------|
| Ver o que está quebrado hoje | [audits/ACHADOS_REAIS.md](./audits/ACHADOS_REAIS.md) |
| Entender o projeto | [PROJETO_ORIGEM.md](./PROJETO_ORIGEM.md) |
| Saber quem pode o quê | [rbac_authorization_matrix.md](./rbac_authorization_matrix.md) |
| Administrar grupos e lotação (capabilities só por PR) | [GUIA_ADMIN_RBAC.md](./GUIA_ADMIN_RBAC.md) |
| Configurar Google Calendar | [GUIDE_GCAL.md](./GUIDE_GCAL.md) |
| Entender regras de disponibilidade | [GUIDE_AVAILABILITY.md](./GUIDE_AVAILABILITY.md) |
| Ver fluxo de aprovação | [IMPLEMENTACAO_PA.md](./IMPLEMENTACAO_PA.md) |
| Importar planilhas | [imports/README.md](./imports/README.md) |
| Preparar deploy | [DEPLOY_CHECKLIST.md](./DEPLOY_CHECKLIST.md) |
| Ver SLOs definidos | [SLO_DEFINITIONS.md](./SLO_DEFINITIONS.md) |
| Procedimentos de DR | [DISASTER_RECOVERY.md](./DISASTER_RECOVERY.md) |
| Navegar as specs vivas | [specs/INDEX_SDD.md](./specs/INDEX_SDD.md) |
| Ver decisões arquiteturais | [docs/architecture/project-decisions/README.md](../../docs/architecture/project-decisions/README.md) |

---

## 📁 Estrutura de Diretórios

```
aprender_sistema/
├── .claude/                    # Guias e ferramentas Claude (versionado; exceções no .gitignore, D3)
├── docs/                       # Site MkDocs (público) — 48 .md
├── scripts/                    # Gates de doc (check_doc_links, check_doc_frontmatter)
├── specs/                      # Spec-kit (CONSTITUTION.md, templates)
├── v2/
│   ├── backend/
│   │   ├── apps/
│   │   │   ├── core/          # App principal (40 models)
│   │   │   └── dev_tools/     # Seeds (desabilitado em prod, CP-08)
│   │   └── config/            # Django settings
│   ├── frontend/
│   │   ├── src/
│   │   │   ├── pages/         # Componentes de página (54 rotas em AppRoutes.tsx)
│   │   │   ├── components/    # 25 componentes de nível raiz
│   │   │   └── api/           # 16 módulos de cliente HTTP
│   │   └── e2e/               # Testes Playwright
│   ├── infra/                 # Docker + configs
│   │   ├── deployer/          # Deploy pull-based (ADR-018)
│   │   ├── nginx/             # Nginx configs
│   │   ├── scripts/           # backup_db.sh, restore_db.sh
│   │   └── systemd/           # Units do deployer
│   ├── scripts/               # Utilitários do monorepo v2
│   ├── data/                  # Datasets de apoio
│   ├── tests/                 # Testes fora de apps/
│   └── docs/                  # 107 documentos vivos + 88 arquivados
└── thoughts/                   # Handoffs e ledgers (LOCAL, no .gitignore)
```

---

## ⚠️ Números herdados, ainda não re-verificados

Estes vinham da edição de 2026-03-09 e **não** foram recontados na varredura de 2026-07-24.
Trate-os como ordem de grandeza histórica, não como fato atual:

- Linhas de código backend: ~65.000
- Linhas de código frontend: ~14.000
- "Type hints 100%": o modo `strict` do Pyright está configurado, mas a cobertura de 100%
  não foi re-medida por execução.

---

**Mantido por**: Equipe AS v2
</content>
</invoke>
