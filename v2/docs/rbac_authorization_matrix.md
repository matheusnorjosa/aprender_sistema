# RBAC Authorization Matrix — SSOT canônica

**Status**: vivo a partir de 2026-04-27 (pós Bug 1 fix do Programa RBAC Access Policy Realignment).
**Versão**: 1.0
**Audiência**: devs revisando PRs que tocam authz, stakeholder validando comportamento esperado, novos integrantes onboarding.

Este documento é a **fonte da verdade declarativa** para autorização no Aprender Sistema v2. Quando código diverge desta matriz, o código está errado (ou esta matriz precisa ser atualizada com decisão consciente do stakeholder). Não interprete intenção a partir de leitura de código — leia este documento.

---

## 1. Princípios fundamentais (NIST RBAC 3-tier)

```text
User → Roles (Groups Django) → Capabilities (PermissaoFuncional) ← Policies (CanXxx) ← Views/Routes
```

**Separação canônica**:

- **Capability** = autorização *por feature* (binária: pode/não pode usar este recurso)
- **Scope** = autorização *por dado* (filtragem: vê só o próprio setor/gerência/queryset)
- **Policy** = composição declarativa de capabilities (`CanXxx` em `apps/core/rbac/policies.py`)
- **Public Policy** = key exposta via `GET /api/me/policies/` (subset de `PUBLIC_POLICY_KEYS`); contrato estável (renomear/remover = breaking)

Ver `RBAC_NAMING.md` para convenção de nomes (verbos canônicos, classe ↔ key, vocabulário).

---

## 2. Atores reconhecidos

> **Desde o PR 12 (D27), o poder vem da lotação.** Com `RBAC_FONTE=lotacao` (padrão), capacidade, tela e aprovação vêm do superusuário e do vínculo `EquipeGerencia` vigente: as funções do setor (D33: a função padrão do papel em cada gerência ativa, cuja carga inicial é o antigo pacote do perfil, `PACOTE` em `apps/core/services/rbac_pacotes.py`, para EQUIPE/GERENTE, + direitos do papel, `DIREITOS_PAPEL`). Os grupos de Setor e de Função abaixo são **etiquetas**; só os de Setor voltam a somar capacidade, na volta de emergência `RBAC_FONTE=uniao` (os de Função não têm capacidade desde o PR 8, D23). Aprovar = `solicitation_approval_basis` (superuser, GERENTE vigente na gerência `SUPERINTENDENCIA`, ou `approve_solicitation` pelo pacote `ADMIN_OPERACIONAL`/`CONTROLE`), com segregação (D18, D25, D26).

### Setores (etiqueta; o poder vem da gerência do vínculo)

| Setor | Papel resumido | Ator transversal? |
|-------|----------------|-------------------|
| Superintendência | Aprovação executiva pelo vínculo GERENTE na gerência `SUPERINTENDENCIA` (o grupo não aprova, D26) | Não (escopo decisório) |
| DAT | Administrador operacional pelo vínculo EQUIPE/GERENTE na gerência DAT (pacote `ADMIN_OPERACIONAL`, D25): cadastros, suporte, validação, aprovação | **Sim** (acessa por motivo "suportar/validar") |
| Diretoria | Decisão executiva (dashboards, mapa) | Não (escopo decisório) |
| SPE (gerência sem grupo de setor) | O pacote `SPE` dá só a Integra, pelo vínculo EQUIPE/GERENTE na gerência `SPE` (D32): não aprova, não supervisiona e não vê painel. A EQUIPE fica só com a Integra; o GERENTE leva também o que o papel GERENTE dá em qualquer gerência (eventos, Grade Mensal, Bloqueios, Deslocamentos), sem alcance, porque a SPE não tem projeto nem formador | Não |
| Controle | Operação diária do calendário e aprovação, pelo vínculo EQUIPE/GERENTE na gerência `CONTROLE` (pacote `CONTROLE`, D26) | **Sim** (acessa transversalmente por motivo "operar") |
| Vidas / Fluir / ACerta / Brincando / Sou da Paz / Comercial / Relacionamento / Logística Viagens / Logística Galpão | Setores de produto (escopados por gerência) | Não |

### Funções (papel funcional, ortogonal ao setor)

| Função | Papel resumido | Scope |
|--------|----------------|-------|
| Gerente | Etiqueta; o papel GERENTE na lotação cria/edita na própria gerência; na `SUPERINTENDENCIA`, aprova (D18/D26) | Gerência do vínculo `EquipeGerencia` (D9, D24) |
| Coordenador | Cria solicitações, gerencia bloqueios próprios (papel COORDENADOR, D23) | Gerência do vínculo `EquipeGerencia` (D24) |
| Apoio de Coordenação | Mesma regra do Coordenador (papel APOIO, que também publica) | Gerência do vínculo `EquipeGerencia` (D24) |
| Assistente Administrativo | Função formal criada em PR 3 hardening RBAC (#1308). Sem poder desde o PR 8 (D23); a aprovação pelo par com o Setor `Controle` saiu no PR 11 (D26). | Nenhum próprio (etiqueta) |
| Formador | Declara próprio bloqueio (RD-02/03), participa de eventos | Próprios dados |

### Composites Setor × Função (PR 3 hardening RBAC, 2026-04-29)

| Composite | Setor | Função | Capacidade ganha |
|-----------|-------|--------|------------------|
| **Gerente da Superintendência** | `Superintendência` | `Gerente` | Aprovação de solicitações (individual + lote) — o par de grupos não aprova desde o PR 11 (D26); desde o PR B1 a aprovação vem do **vínculo** `EquipeGerencia` GERENTE vigente na gerência `SUPERINTENDENCIA`, sem grupo (D18) |
| **Assistente Administrativo do Controle** | `Controle` | `Assistente Administrativo` | Até o PR 11: aprovação de solicitações. Desde o PR 11 (D26) quem aprova é o vínculo EQUIPE/GERENTE na gerência `CONTROLE` (pacote); o par de grupos sozinho não aprova |
| **Gerente pedagógico** | `Vidas` / `Fluir` / etc. (não-Sup) | `Gerente` | Nenhuma pelo grupo desde o PR 8 (D23): cria/edita solicitação pelo papel GERENTE vigente (`DIREITOS_PAPEL`); **não aprova** |

### Princípio "ator transversal"

DAT e Controle entram em policies por **motivo legítimo de acesso** (decidir/operar/aprovar/auditar/suportar/validar), não por estar "no mesmo grupo organizacional" do setor que originou a feature. Ver `feedback_motivo_legitimo_acesso.md` (memória interna).

---

## 3. Matriz canônica — atores × recursos

A matriz abaixo é **autogerada** a partir de `apps/core/rbac/matrix.py` (PR 14
hardening RBAC, 2026-05-04). Espelha exatamente os gates de autorização
testados pelo PR 8 (`test_rbac_matrix_living.py`) e o snapshot literal do
PR 9 (`test_rbac_matrix_contract.py`).

Para atualizar:

1. Editar `apps/core/rbac/matrix.py` (entry de `ACCESS_MATRIX`).
2. Rodar `python manage.py rbac_matrix_doc --write` no container backend.
3. Commitar as duas mudanças juntas.

CI valida sync com `python manage.py rbac_matrix_doc --check` — drift
silencioso entre Markdown e Python falha o pipeline.

> Recursos não listados na matriz Python (Bloqueios, Reports,
> Ações Internas, Solicitações Criar, Dashboard Geral isolado) ficam fora
> deste contrato auto-sync. Suas regras vivem nos respectivos
> `permission_classes` e em testes dedicados; expansão de
> `ACCESS_MATRIX` para cobri-los é incremental.

<!-- BEGIN AUTOGEN: ACCESS_MATRIX -->

<!-- Bloco autogerado por `python manage.py rbac_matrix_doc --write`. Não editar manualmente — atualize `apps/core/rbac/matrix.py` -->

Legenda dos status codes (matriz executável):

- ✅ — `ALLOW` (HTTP 200) — gate aprova
- 🔒 — `DENY` (HTTP 403) — gate nega
- ⚠️ 400 — `ALLOW_PAYLOAD_INVALID` (HTTP 400) — gate aprova; serviço rejeita payload por motivo não-RBAC (ex: `ids: []` em batch-approve)

| Recurso (método URL) | Superuser | DAT | Controle | Diretoria | Gerente | Gerente da Superintendência | Assistente Administrativo do Controle | Coordenador | Apoio de Coordenação | Formador |
|---|---|---|---|---|---|---|---|---|---|---|
| **grade_mensal** (`GET /api/availability/monthly/`) | ✅ | ✅ | ✅ | 🔒 | ✅ | ✅ | ✅ | ✅ | ✅ | 🔒 |
| **deslocamentos** (`GET /api/deslocamentos/`) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **dashboard_compras** (`GET /api/dat/compras-materiais/dashboard/`) | ✅ | ✅ | 🔒 | ✅ | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 |
| **metrics_team_productivity** (`GET /api/metrics/team/productivity/`) | ✅ | ✅ | 🔒 | ✅ | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 |
| **ciclos_acoes** (`GET /api/ciclos-acoes/`) | ✅ | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 |
| **audit_logs** (`GET /api/audit-logs/`) | ✅ | ✅ | ✅ | 🔒 | 🔒 | 🔒 | ✅ | 🔒 | 🔒 | 🔒 |
| **me_events** (`GET /api/me/events/`) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **solicitacoes_list** (`GET /api/solicitacoes/`) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **solicitacoes_batch_approve** (`POST /api/solicitacoes/batch-approve/`) | ⚠️ 400 | ⚠️ 400 | ⚠️ 400 | 🔒 | 🔒 | ⚠️ 400 | ⚠️ 400 | 🔒 | 🔒 | 🔒 |
| **produtos_list** (`GET /api/produtos/`) | ✅ | ✅ | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 |
| **usuario_lookup** (`GET /api/lookup/usuarios/`) | ✅ | ✅ | 🔒 | 🔒 | ✅ | ✅ | 🔒 | ✅ | ✅ | 🔒 |
| **import_pela_tela** (`POST /api/controle/import-acoes/`) | ⚠️ 400 | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 |
| **gerencias_escrita** (`POST /api/gerencias/`) | ⚠️ 400 | ⚠️ 400 | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 |
| **feedback_leitura** (`GET /api/feedback/`) | ✅ | ✅ | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 |
| **relacionamento_leitura** (`GET /api/relacionamento/demandas/`) | ✅ | 🔒 | 🔒 | ✅ | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 |
| **relacionamento_escrita** (`POST /api/relacionamento/demandas/`) | ⚠️ 400 | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 | 🔒 |

*Para atualizar este bloco: edite `apps/core/rbac/matrix.py` e rode `python manage.py rbac_matrix_doc --write` no container backend.*

<!-- END AUTOGEN: ACCESS_MATRIX -->

---

## 4. Capability ↔ grupo (estado canônico pós migration 0126)

Estado após `0080_redistribute_view_all_availability` (2026-04-28, que substituiu a 0078), `0125_funcoes_sem_capacidade` (PR 8 das permissões, 15/10/2026: grupo de função sem capacidade; criar, editar e publicar vêm do papel vigente, `DIREITOS_PAPEL`; ver D23) e `0126_dat_admin_operacional_grupos` (PR 10, D25: tira `import_spreadsheet` do grupo DAT e `approve_solicitation`/`execute_restricted_operations` do grupo Superintendência). SSOT: `FUNCTIONAL_PERMISSIONS_SEED[*].group_names` em `apps/core/services/functional_permissions_seed.py` (20 capacidades desde a `0150_seed_create_solicitation_without_project_capability`; eram 19 desde a `0147_seed_create_demanda_municipio_capability`, D37) e `PACOTE`/`DIREITOS_PAPEL` em `apps/core/services/rbac_pacotes.py`; quando esta tabela diverge deles, valem eles (`rbac_diff --auditar` confere o banco contra o seed). Mudanças exigem seed + migration data-only nova (D21) + atualização desta tabela.

> Com `RBAC_FONTE=lotacao` (padrão desde o PR 12, D27) a coluna "Grupos atribuídos" é **etiqueta**: o grupo não soma capacidade. Ela só vale na volta de emergência `RBAC_FONTE=uniao`. O poder vem do pacote do perfil da gerência (vínculo EQUIPE/GERENTE) e dos direitos do papel vigente.

| Capability | Grupos atribuídos | Justificativa |
|------------|-------------------|---------------|
| `access_integra` | Diretoria (pacotes `DIRETORIA` e `SPE`, D32) | Abrir a Integra (protótipo do ICA e do Semáforo, dados simulados). A gerente da Superintendência entra pela policy composta `access_integra`, pelo vínculo GERENTE vigente, sem a capacidade (D32) |
| `approve_solicitation` | — (pacote `ADMIN_OPERACIONAL` e `CONTROLE`, vínculo EQUIPE/GERENTE; D25/D26) | Aprovação final (PA-02). O GERENTE vigente na gerência `SUPERINTENDENCIA` aprova pela base `gerente_superintendencia` de `solicitation_approval_basis`, sem a capacidade (D18) |
| `create_demanda_municipio` | — (nenhum grupo nem pacote: o superusuário a liga à função na tela Funções, D37) | Registrar, corrigir e encaminhar demandas dos municípios e manter as categorias |
| `create_solicitation` | — (papel COORDENADOR, APOIO ou GERENTE vigente, D23) | Quem cria pedido de evento |
| `create_solicitation_without_project` | — (sem grupo, fora de todo pacote e direito de papel: o superusuário a liga a uma função na tela Funções) | Criar evento de tipo sem projeto (visita, reunião), do setor de quem cria, aprovado e sem formadores (17/12/2026). Capacidade de EVENTO (`CAPACIDADES_DE_EVENTO`): não é poder administrativo |
| `create_solicitation_without_purchase` | — (pacote `ADMIN_OPERACIONAL`, D25) | Isenção da regra da compra ao criar/editar evento |
| `edit_solicitation_as_owner_or_privileged` | — (papel COORDENADOR, APOIO ou GERENTE vigente, D23) | Edição da própria solicitação ou de qualquer com privilégio |
| `execute_restricted_operations` | — (pacote `ADMIN_OPERACIONAL`, D25) | Operações irreversíveis (bloqueio executivo) |
| `import_spreadsheet` | — (capacidade técnica, `TECNICAS`: nunca entra em pacote; migration 0126, D25) | Sem efeito em endpoint desde 02/10/2026 (D20): nenhuma capability abre importação pela tela, só superusuário (`[IsAuthenticated, SuperuserOnly]` nas 9 rotas: 8 síncronas mais `/api/imports/bloqueios/` assíncrona) |
| `manage_admin_registries` | DAT | Manutenção de cadastros administrativos |
| `manage_internal_actions` | — (nenhum grupo nem pacote: só superusuário) | Ações internas (feature em desenvolvimento) |
| `manage_purchases_and_materials` | DAT, Controle | Compras e materiais (DAT operacionaliza, Controle audita uso). A função Assistente Administrativo saiu no PR 8 (D23) |
| `operate_preagenda` | Controle | Operação diária do calendário. A função Assistente Administrativo saiu no PR 8 (D23) |
| `publish_setor_solicitacao` | — (papel APOIO vigente, D23) | Publicar no Google os eventos aprovados da gerência (#1656 Feature 2) |
| `run_daily_operations` | Controle | Workflow diário do Controle (a função Assistente Administrativo saiu no PR 8, D23). Não abre importação pela tela desde 02/10/2026 (D20): só superusuário |
| `supervise_operations` | Diretoria | Visão executiva consolidada |
| **`view_all_availability`** | **Controle, DAT** *(Gerente perdeu a cap global na 0080 e cai em scope via EquipeGerencia; Coord/Apoio idem — D9)* | **Visão transversal sem restrição** (decisão D9, pós migration 0080) |
| `view_compras_dashboard` | Diretoria | Decisão executiva de compras |
| `view_map_metrics` | Diretoria, DAT | Métricas geográficas executivas. DAT: matriz de produção (D21) |
| `view_overview_dashboard` | Diretoria | Painel executivo geral |

---

## 5. Padrões idiomáticos para `permission_classes`

### 5.1 Single capability (preferido quando a regra cabe em uma capability)

```python
permission_classes = [HasPerm("approve_solicitation")]
```

### 5.2 Composition OR via Policy class (quando há semântica unificada)

```python
permission_classes = [CanAccessAuditLogs]   # 2 caps internas, semântica única
```

### 5.3 Composition OR ad-hoc (quando ainda não estabilizou em Policy)

```python
permission_classes = [HasPerm("a") | HasPerm("b")]   # sites <3, intent fluido
```

### 5.4 Capability + scope (autorização por feature + por dado)

```python
permission_classes = [IsAuthenticated, CanViewAllAvailability | HasSectorAccess]
```

Quem tem capability bypassa scope; quem não tem cai no scope. **Padrão da Grade Mensal** (`views_availability_monthly.py`). O `DeslocamentoViewSet` não usa este padrão: é `[IsAuthenticated]` com o escopo no `get_queryset` (tudo para `view_all_availability`; senão os próprios mais os das gerências onde há papel G/C/A).

### 5.5 Anti-padrões (lint guarda)

```python
permission_classes = [IsDAT]                          # ❌ identidade, não capacidade
user.groups.filter(name="Controle").exists()          # ❌ bypass do RBAC
permission_classes = [IsAdminUser]                    # ❌ DRF built-in fora da camada Policy
```

---

## 6. Decisões consolidadas (não revisitar sem motivo novo)

| # | Decisão | Data | Rationale |
|---|---------|------|-----------|
| D1 | Capability Policy Layer NIST 3-tier (não admin-driven full) | 2026-04-26 | Single-tenant + single-dev → admin-driven full é over-engineering. Ver `feedback_admin_driven_overengineering.md` |
| D2 | DAT é ator transversal (entra em policies por motivo, não por origem organizacional) | 2026-04-26 | Authoring AuditLog quebrava se DAT fosse tratado como "setor de importação" — múltiplos motivos legítimos coexistem |
| D3 | `PUBLIC_POLICY_KEYS` é registro explícito (não dinâmico via subclasses) | 2026-04-26 | Controle consciente do contrato externo; previne leakage acidental de policy interna |
| D4 | `_PolicyPermission.has_permission` delega para `user_has_policy` (DRY) | 2026-04-26 | Fonte única de verdade da semântica — view, tests e helpers compartilham avaliação |
| D5 | Frontend tem **camada de tradução semântica** (`canAccessApprovals` etc.) | 2026-04-26 | Componentes não conhecem origem (policy vs legacy) — migrar p/ Epic 4.6 = 1 linha sem ripple |
| D6 | Coordenador/Apoio são SCOPED (não recebem `view_all_availability`) | 2026-04-27 (Bug 1) | E2E J05 protegia regra de privacidade legítima; capability deve ser literal "ver TODAS sem restrição" |
| D7 | Dashboards = Diretoria + DAT + superuser only | 2026-04-26 | `project_rbac_invariants.md` — Controle não vê Dashboards (Onda 1 corrige `usePermissions` hardcoded) |
| D8 | Formador, DAT e Diretoria **não acessam** Grade Mensal; Coord/Apoio só com `EquipeGerencia` ativa | 2026-04-28 (issue #1287) | Formador é caso especial RD-02/RD-03 (acessa só Meus Eventos + Bloqueios). DAT/Diretoria não têm motivo legítimo de consultar grade. Antes do fix, frontend `canDisponibilidade=!inControle` (lógica invertida) e backend `HasSectorAccess` retornava True sem `gerencia_id` — Formador via menu e abria página com 200. Reescrita como lista positiva no frontend + endurecimento no backend (sem `gerencia_id` exige vínculo de gerência) |
| D9 | Grade Mensal — **DAT recebe** `view_all_availability` global; **Gerente perde** cap global e cai em scope via `EquipeGerencia` (igual Coord/Apoio) | 2026-04-28 (PR 2 RBAC hardening) | Refina D8: DAT é ator transversal admin (suporte/validação cross-setor) — motivo legítimo para grade global. Gerente pedagógico (ACerta, Vidas, Fluir, Brincando, Sou da Paz, Gestão Escolar) e Gerente da Superintendência devem ver apenas a própria gerência via `EquipeGerencia` — não devem receber visão global apenas por ter função "Gerente". Migration 0080 redistribui `view_all_availability` de `[Controle, Gerente]` para `[Controle, DAT]`. Diretoria mantém DENY (D8). Formador mantém DENY (D8). Distinção semântica entre subtipos de Gerente (pedagógico vs Sup vs DAT) fica em PR 8 (Matriz Viva escopo) |
| D10 | Aprovação de solicitações = composite Setor × Função (Gerente da Sup OU Asst Admin do Controle) | 2026-04-29 (PR 3 #1308) | Consolidação da regra: PA-02 Adaptada (Sup OR DAT aprovavam) descontinuada. Após PR 3, `CanAccessSolicitationApprovals` exige composite Setor × Função. DAT/Sup pura/Gerente pedagógico não aprovam mais. Função formal `Assistente Administrativo` adicionada a `FUNCAO_GROUPS`. Policy nova `access_solicitation_approvals` em `PUBLIC_POLICY_KEYS`. |
| D11 | ProdutoViewSet list/retrieve = capability gate (DAT; o Controle saiu na D30) | 2026-04-30 (PR 4 #1309) | Endpoint estava em `IsAuthenticated` puro por bug em `get_permissions()` override. Composite `manage_admin_registries OR manage_purchases_and_materials OR run_daily_operations` até 05/11/2026; desde a D30, leitura e escrita só com `manage_admin_registries`. Dropdowns/selects de Coord/Apoio/Diretoria continuam via `/api/options/produtos/`. |
| D12 | UsuarioLookup = capability gate, sem hardcode de grupos | 2026-04-30 (PR 5 #1310) | Endpoint era `IsAuthenticated` puro; SEC-ENUM-02 usava hardcode `_EMAIL_SEARCH_ROLES` (anti-pattern). Composition `create_solicitation OR manage_admin_registries`. SEC-ENUM-01 (email fora do payload) preservado. **S5 (2026-10-16, auditoria C6):** o login é o CPF, então a busca é por nome (e por e-mail só com termo sem dígito); `manage_admin_registries` e superuser acham também por CPF (qualquer grafia) ou e-mail, só com o valor exato. O rótulo de conta sem nome é `Usuario #id`, nunca o login. |
| D13 | AuditLog policy reduzida a DAT (admin) + Controle (operação) | 2026-04-30 (PR 6 #1311) | Antes incluía `approve_solicitation` e `approve_solicitation_batch` (Sup, Gerente). Removidos: Gerente pedagógico, Sup pura e Gerente da Sup não acessam mais. Auditoria por aprovador volta como escopo isolado se necessário em onda futura. SEC-AUDIT-01 (PII redaction) preservado. |
| D14 | Projeto.fluxo obrigatório explicitamente em criação | 2026-04-30 (PR 7 #1312) | Field tinha `default="NAO_SUPER"` que era aplicado silenciosamente quando ausente. Serializer + Admin form agora exigem `ChoiceField(required=True)` antes do DB. CheckConstraint preservado. Default no model preservado para fixtures internos. |
| D15 | Matriz Viva expandida com atores composite e novos recursos | 2026-04-30 (PR 8 #1313) | Atores `Gerente da Superintendência` e `Assistente Administrativo do Controle` adicionados ao `ACTOR_GROUPS`. Recursos `solicitacoes_batch_approve`, `produtos_list`, `usuario_lookup` adicionados a `RESOURCES`. Constante `ALLOW_PAYLOAD_INVALID = 400` adicionada para POSTs onde gate aprova mas payload é rejeitado por validação de serviço (não-RBAC). |
| D16 | Sentinela de drift da Matriz Viva (snapshot literal + endpoint coverage) | 2026-04-30 (PR 9) | `test_rbac_matrix_contract.py` congela `ACCESS_MATRIX` literalmente. `test_rbac_matrix_endpoint_coverage.py` exige que cada endpoint `/api/*` esteja em `MATRIX_ENDPOINT_COVERAGE` (recurso da matriz) ou `RBAC_MATRIX_EXEMPT_PREFIXES` (whitelist com motivo); a raiz `/api/` fica em `RBAC_MATRIX_EXEMPT_EXACT` (igualdade, não prefixo: como prefixo ela isentava todo `/api/*`, revisão do #2149). Endpoint novo sem classificação → CI vermelho, provado por um endpoint fictício no próprio teste. Whitelist muda proibida — toda isenção precisa de motivo declarado. |
| D17 | Atribuição **Group × Capability é admin-driven** pós-PR 16 (**substituída pela D21**) | 2026-05-04 (PR 16) | Capability codenames continuam SSOT em `apps/core/services/functional_permissions_seed.py` (16 itens, validados em `_validate_seed`). A relação Group × Capability migra para Django Admin superuser-only (`PermissaoFuncionalAdmin`). Migrations e seed futuros **só devem criar/remover/renomear** capability — não devem usar `groups.set()`/`groups.clear()` para sobrescrever atribuições admin. Reset de defaults, se necessário, vira comando explícito (não automático). Cada operação Admin emite AuditLog `GROUP_CAPABILITY_CHANGED` consolidado por capability (com `actor_user_id`, `capability_codename`, `added_groups`, `removed_groups`, `groups_after`). Cache funcional invalidado automaticamente via signal `m2m_changed`. Guardas estritos no Admin: add/delete bloqueados; codename, label, description, category, is_system read-only. |
| D18 | Aprovação pela **gerência** (vínculo) + **segregação** (PR B1) | 2026-09-29 | Aprova quem tem `EquipeGerencia` vigente com papel GERENTE na gerência `Gerencia.nome == "SUPERINTENDENCIA"` (`GERENCIA_APROVADORA_NOME`) — ninguém de g1 tinha o par de grupos. SSOT `solicitation_approval_basis` (`superuser` / `gerente_superintendencia` / `asst_admin_controle` / `grupo_superintendencia_gerente`), gravada em `AuditLog.details.autoridade`. Chave = `nome` (rótulos e `setor_canonico` são editáveis/reescritos; id muda entre ambientes); `Gerencia.ativo` não é checado. Segregação: ninguém decide a própria solicitação (403 `self_approval_forbidden`; lote → `errors[]`); superuser pode, marcado `details.autoaprovacao`. Anti-escalada no mesmo PR: importers recusam criar/reativar o vínculo aprovador, `validate_nome` protege a chave, lotação audita concessão/revogação. `is_superintendencia` não muda. O composite de grupos sai no B2. |
| D19 | **Escopo da aprovadora por vínculo** + trava de cadastro de projeto SUPER (regra do dono) | 2026-09-30 | A base `gerente_superintendencia` aprova/reprova (individual e lote), edita, exclui e cria **só** solicitação de projeto do fluxo SUPER da gerência `SUPERINTENDENCIA` (`projeto_no_escopo_da_superintendencia`, fail-closed). Fora: decidir → 403 `out_of_approval_scope` (lote → `errors[]`); editar/excluir → 403; criar/mover → 400 em `projeto`. **Ver não muda** (lista, detalhe, prévia). As próprias seguem editáveis como para qualquer coordenador. Não mudam: superuser, par Controle + Assistente Administrativo, par legado (sai no B2) e quem é global por capability (Controle/DAT) para editar/excluir. Exceção: 2º vínculo vigente de GERENTE dela em outra gerência (COORDENADOR, APOIO e FORMADOR não) abre criar/editar/excluir/mover naquela gerência, não decidir. Racional: o B1 pôs a policy em `user_is_solicitacao_global` e devolveu o `M10-01` para as 5 aprovadoras. Trava de cadastro: `fluxo = SUPER` só em projeto da `SUPERINTENDENCIA` (API 400, admin, import não cria SUPER, seed cria na g1) — toda pendente SUPER fica no escopo delas. |
| D21 | **Matriz Group × Capability muda só por PR** (D4 do [ADR-020](adr/ADR-020-lugar-onde-trabalha-da-o-poder.md)) | 2026-10-14 (PR A da arquitetura de permissões) | Substitui a D17. `FUNCTIONAL_PERMISSIONS_SEED[*].group_names` é a matriz, alinhada à de produção medida em 02/10 (DAT + `view_map_metrics`; Assistente Administrativo + `manage_purchases_and_materials`, `operate_preagenda`, `run_daily_operations`). Mudar = seed + migration de dados com `# noqa: RBAC-migration-allowed`, com `rbac_diff` no PR. `PermissaoFuncionalAdmin` só leitura (`has_change_permission → False`); `GroupSerializer` responde 400 quando `permissao_funcional_ids` difere do conjunto atual e nunca grava; a tela de Grupos mostra as permissões só para leitura. `rbac_diff --auditar` (checklist pós-deploy) sai com exit 1 se banco ≠ seed ou se houver gerência com perfil ≠ PADRAO fora de `PERFIL_PERMITIDO`. No mesmo PR: `Gerencia.perfil` (sem efeito até o PR B), trava dos importadores para EQUIPE/GERENTE em gerência com pacote (`vinculo_com_pacote_bloqueado`) e lint V004/V005. |
| D20 | **Importação pela tela = só superusuário** | 2026-10-02 (decisão do dono) | Nenhuma importação pela tela na liberação: as cargas passam por script (`import_export_contract`), com ensaio. As rotas de upload de planilha (hoje 9: 8 síncronas mais `/api/imports/bloqueios/` assíncrona; eram 13 em 02/10) trocam `HasPerm("import_spreadsheet")` / `HasPerm("manage_admin_registries")` / `CanImportGenericSpreadsheet` por `[IsAuthenticated, SuperuserOnly]`; nenhuma capability abre. Recurso `import_pela_tela` na Matriz Viva (representado por `POST /api/controle/import-acoes/`; até 06/11/2026, por `import-compras`); rota a rota em `test_imports_pela_tela_so_superusuario.py`, com sentinela para view nova que receba arquivo (`APIView`, `@api_view` ou rota de `ViewSet`; sinais: "import" na rota, parser de arquivo declarado, `request.FILES` lido no próprio handler ou `serializer_class` com campo de arquivo). A sentinela é uma rede auxiliar, não a garantia: ela **não pega** (a) a view que entrega o `request` a função de outro módulo sem ler arquivo no próprio handler, (b) o serializer escolhido só por `get_serializer_class()` e (c) a permissão definida só por `get_permissions()`. A garantia real são os testes por rota (cada perfil contra cada uma das rotas; eram 13 em 02/10; o #2096 removeu `/api/colecoes/import/` e o G29, em 06/11/2026, `/api/controle/import-compras/` e o alias `/api/import-compras/`, que gravavam na lista antiga `Compra`, e o #1628, em 07/11/2026, `/api/solicitacoes/import/`, a importação de eventos; hoje 9) e a Matriz Viva (recurso `import_pela_tela`). No frontend, o item DAT > Importações, as rotas `/dat/importacoes`, `/dat/admin/colecoes` e `/dat/admin/equipe-gerencia` e os uploads dentro de Municípios e Usuários só aparecem para superusuário. Substitui a regra do PR-A1 DAT-Imports (2026-04-29, "DAT importa"). |
| D22 | **Front decide acesso só por policy** (PR 7 das permissões) | 2026-10-15 | Menu, rotas, botões e Página Inicial leem só `/api/me/policies/` (`useAcesso().caps`) e, onde a regra é o superusuário (importação pela tela, PA-02 do próprio, campos só dele, debug), o helper `ehSuperusuario`. Sem mudar poder: 5 policies públicas novas — `access_monthly_availability`, `access_availability_blocks`, `access_travel` (compostas, `TELAS_DE_ESCOPO`: `view_all_availability` OU o grupo que o front lia OU vínculo GERENTE/COORDENADOR/APOIO vigente em gerência ativa; provadas pessoa a pessoa em `test_rbac_politicas_de_tela.py`), `execute_restricted_operations` e `create_solicitation_without_purchase` (a capacidade de mesmo nome). Matriz persona × tela (menu e rotas) igual para os 10 atores; exceções aprovadas pelo dono só na Página Inicial: E1 "Enviar"/"Minhas Solicitações" por `create_solicitation` (DAT sai, Gerente entra), E2 "Desempenho da Equipe" por `view_team_dashboard` (Diretoria/DAT entram, Gerente do setor Gerência sai), E3 bloco Administração só do superusuário. Deploy: `rbac_diff --comparar` mostra só `+ policies` destas 5 chaves (o superusuário e quem tem Grade, Bloqueios ou Deslocamentos), 0 perdas e nada em grupos, capacidades ou vínculos (`TestRbacDiffDoDeploy`). Delta de tela fora de E1–E3, medido em `DELTA_MEDIDO` (`test_rbac_politicas_de_tela.py`) e pendente do aval do dono: Compras (`view_compras_stats`) abre para a função Assistente Administrativo sem o setor Controle e para vínculo EQUIPE ou GERENTE (os papéis com pacote) no CONTROLE e no ADMIN_OPERACIONAL; Editar solicitação abre para EQUIPE ou GERENTE no ADMIN_OPERACIONAL; o cartão do Google na Pré-agenda e a consulta periódica ao Google (`access_controle_section`) passam a valer para a função Assistente Administrativo sem o Controle e para EQUIPE ou GERENTE no CONTROLE; a página de Deslocamentos (`access_travel`, que inclui `view_all_availability`) passa a abrir lista e formulário para EQUIPE no CONTROLE e no ADMIN_OPERACIONAL, que antes chegavam pela rota e pelo menu (`view_all_availability`) e viam "Sem permissão" no check da própria página (o GERENTE já abria pelo vínculo de gestão). As APIs já autorizavam essas pessoas (`DeslocamentoViewSet` devolve tudo a quem tem `view_all_availability`); antes, Compras era link morto no submenu Controle para elas. `usePermissions`/`useCanAccess` apagados; trava `acessoSoPorPolicy.test.ts`. Os grupos de função saem das telas de escopo no PR 8. |
| D23 | **O papel dá o poder, não o cargo** (PR 8 das permissões) | 2026-10-15 | Grupo de FUNÇÃO sem capacidade (migration `0125`); `approve_solicitation_batch` e `IsGerenteSuperintendencia` apagadas. Criar, editar e publicar vêm do papel vigente em gerência ativa (`DIREITOS_PAPEL`; GERENTE não publica, O8-4); gestora de solicitação alheia = papel GERENTE; telas compostas por papel; bloqueio em nome de outra pessoa = `operate_preagenda` ∨ `manage_admin_registries` (Controle puro passa a delegar, O8-7); deslocamento em nome do formador da gerência para GERENTE e COORDENADOR vigentes (P16, O8-5); coordenador padrão e filtro `role` pelo papel. Matriz viva: o ator Formador passou a ter o papel FORMADOR, como em produção, e a API da grade mensal responde 200 a ele (`HasSectorAccess` aceita qualquer vínculo com escopo; já era assim em produção, a D8 só valia porque a fixture não tinha o vínculo). A tela da grade segue fechada para ele (policy `access_monthly_availability` = G/C/A). Estreitar a API é poder: PR 9, com medição. Aprovação por cargo (`APPROVER_COMPOSITES`) segue até o PR 11 |
| D24 | **Escopo por gerência** (PR 9 das permissões) | 2026-10-16 | O alcance é a gerência do projeto (`projeto.gerencia_id`), não o texto do setor; cada superfície conta só o papel vigente certo em gerência ativa: gestora de alheias = GERENTE (C9), publicação = APOIO, criar/mover, participantes, responsável (COORDENADOR), lookups, Grade, opções de formador e painel = G/C/A (`EquipeGerencia.gerencias_de_atuacao`). Fail-closed (projeto sem gerência, criador sem papel G/C/A). Decisões do dono (15/10): P9-5 (num evento da gerência A só entram pessoas da A) e P9-1 (a formadora vê só os próprios bloqueios e deslocamentos). Matriz viva: a API da grade mensal volta a responder 403 ao ator Formador (`HasSectorAccess` pede G/C/A, a mesma regra da tela). Lint V006 proíbe o setor nos arquivos de escopo |
| D25 | **DAT = administrador operacional** (PR 10 das permissões) | 2026-10-16 | Pacote `ADMIN_OPERACIONAL` final (aprova pela base 5 `capacidade_aprovar`, cria/edita/exclui em qualquer projeto, sem a regra da compra, Pré-agenda e seção Controle; sem `import_spreadsheet`); migration `0126` tira `import_spreadsheet` do grupo DAT e as capacidades do grupo Superintendência. Matriz viva: o ator DAT tem o vínculo EQUIPE na gerência DAT, como em produção, e `solicitacoes_batch_approve` vira `ALLOW_PAYLOAD_INVALID` para ele. Segregação (PA-02): ninguém decide a própria, a de autor cuja conta alterou nos 30 dias nem a que editou. **Contas (S4, substitui a decisão de 14/10):** o DAT altera todas, inclusive aprovadoras, outro DAT, Apoio e Controle; só a de superusuário fica protegida (`can_admin_mutate_target`). Diretoria fora do painel do Google. Troca de fluxo de projeto e evento auto-aprovado ficam no AuditLog. |
| D26 | **Uma fonte só para quem aprova** (PR 11 das permissões) | 2026-10-17 | O pacote `CONTROLE` ganha `approve_solicitation` (D1 de 06/10: todo o Controle aprova, pelo vínculo EQUIPE/GERENTE na gerência `CONTROLE`, decide qualquer evento como o DAT). Saem as bases por grupo `asst_admin_controle` (par Controle + Assistente Administrativo) e `grupo_superintendencia_gerente` (par Superintendência + Gerente): `solicitation_approval_basis` fica com `superuser`, `gerente_superintendencia` e `capacidade_aprovar`. Nenhum grupo tem nem dá a aprovação; o grupo Controle sem vínculo não aprova. Saem `APPROVER_COMPOSITES`, os helpers do par, `IsAssistenteAdministrativoControle`, o system check `rbac/checks.py` e a trava #2071 do par legado no formulário. Matriz viva: o ator Assistente Administrativo do Controle ganha o vínculo EQUIPE no Controle (expectativa ALLOW mantida, agora pelo vínculo). Sem migration. Em produção só a u7 muda de rótulo (mesmo poder); a Home dela passa a mostrar os eventos futuros de todas as gerências. Até o PR 12, `approve_solicitation` num grupo voltaria a dar aprovação pela união; travas: tela de Grupos só leitura, `test_nenhum_grupo_do_banco_aprova` (`-m migrations`) e `rbac_diff --auditar`. |
| D27 | **O corte: o poder vem só do lugar** (PR 12a e PR 12 das permissões) | 2026-10-17 | PR 12: `settings.RBAC_FONTE` com padrão `lotacao` (ausente ou vazia também; inválida derruba a subida). Grupo não soma capacidade nem abre Grade, Bloqueios ou Deslocamentos; `grupos_dao_poder()` guarda os dois pontos que liam grupo e a chave do cache inclui a fonte. `RBAC_FONTE=uniao` é a volta de emergência (DEPLOY_CHECKLIST §9). `PERFIL_PERMITIDO` ganha `DIRETORIA`. A Matriz Viva não muda no PR 12: os atores já trazem o vínculo de produção desde o 12a. Testes da mecânica grupo → capacidade usam a fixture `modo_uniao`. PR 12a, preparação: O ator Controle ganha o vínculo EQUIPE na gerência `CONTROLE` e o ator Diretoria o vínculo EQUIPE na gerência `DIRETORIA` (perfil `DIRETORIA`, pacote igual ao grupo do seed), como o DAT (D25) e o Assistente Administrativo do Controle (D26) já tinham. `solicitacoes_batch_approve` vira `ALLOW_PAYLOAD_INVALID` para o ator Controle (o pacote `CONTROLE` aprova, D1 de 06/10); as demais células não mudam. `ACTOR_GROUPS` fica como etiqueta. Nos testes, `UsuarioFactory(groups=[...])` com DAT, Controle ou Diretoria cria também o vínculo do pacote (`groups__vinculo=False` = só o grupo); os seeds `controle_e2e` e `dat_matrix` ganham o vínculo, e o seed de contrato deixa de pôr `view_compras_dashboard` no grupo DAT. |
| D28 | **O DAT lota nas gerências comuns** (decisão do dono de 17/10/2026) | 2026-10-19 | Policy pública nova `manage_lotacao_comum` (= `manage_admin_registries`; hoje só o pacote `ADMIN_OPERACIONAL`, o Controle não a tem). Pela tela de Usuários (`UsuarioAdminSerializer`), quem a tem sem ser superusuário lota FORMADOR, COORDENADOR, APOIO, GERENTE e EQUIPE nas gerências comuns e só dá ou tira as funções de `PAPEL_POR_FUNCAO`. Reservado ao superusuário (`lotacao_reservada` em `services/equipe_gerencia_import.py`): gerência de perfil diferente de `PADRAO`/`APROVACAO` ou de nome em `PERFIL_PERMITIDO` (DAT, Controle, Diretoria e, desde o PR 2-b da Integra, SPE) e GERENTE na `SUPERINTENDENCIA`. 400 com o motivo, não silêncio: gerência ou papel reservado, alvo com vínculo reservado vigente (inclusive encerrar), a própria conta, grupo fora de `PAPEL_POR_FUNCAO`; salvar sem mudar passa (#2071). A mudança de vínculos vigentes vai ao AuditLog (`model_name="EquipeGerencia"`). Front: campos liberados por `canManageLotacaoComum`, gerências reservadas fora da lista (`GerenciaSerializer.lotacao_reservada`) e conta reservada travada com o motivo (`UsuarioAdminSerializer.lotacao_reservada`). Importadores, `assign_groups` e a Matriz Viva não mudam. Medição em produção (19/10, só leitura): ganham os 9 do DAT, perdem 0; 15 contas protegidas. Deploy: `rbac_diff --comparar` mostra só `+ policies manage_lotacao_comum` para o superusuário e os 9 do DAT, 0 perdas. Testes: `test_dat_lota_comuns.py`, `UsuariosPage.datLotaComuns.test.tsx`. |
| D29 | **Escrita em gerências só com `manage_admin_registries`** (decisão do dono de 19/10/2026) | 2026-10-19 | `GerenciaViewSet` (create/update/partial_update/destroy em `/api/gerencias/`) troca `HasPerm("manage_purchases_and_materials")` por `HasPerm("manage_admin_registries")`, a capacidade da tela `/dat/admin/gerencias`. O pacote `CONTROLE` tem a primeira e não a segunda: o Controle criava, editava e excluía gerência pela API (achado M04-04 da auditoria de 17/07). Leitura segue `IsAuthenticated`; `ProdutoViewSet` não mudou nesta decisão (mudou na D30). Matriz viva: recurso novo `gerencias_escrita` (`POST /api/gerencias/`, 400 para superusuário e DAT, 403 para os demais). Medição em produção (19/10, só leitura): perde só a u7, que nunca escreveu gerência; ninguém ganha. Capacidades e policies não mudam, então `rbac_diff --comparar` sai vazio. Testes: `test_gerencias_escrita_so_dat.py`. |
| D30 | **Produtos e Desempenho da Equipe: a API segue a tela** (decisão do dono de 05/11/2026) | 2026-11-05 | `ProdutoViewSet` (`/api/produtos/`, leitura e escrita) passa a exigir só `HasPerm("manage_admin_registries")`, a capacidade da tela `/dat/admin/produtos`; sai o override de `get_permissions()` (escrita por `manage_purchases_and_materials`) e a composition de leitura com `manage_purchases_and_materials \| run_daily_operations` (substitui a D11). Os três `/api/metrics/team/*` passam a usar `CanViewTeamDashboard` (`view_team_dashboard` = `supervise_operations \| manage_admin_registries`, a policy da rota `/dashboards/equipe`: Diretoria e DAT), no lugar da composition `run_daily_operations \| supervise_operations \| manage_admin_registries` (substitui o [ADR-019](adr/ADR-019-metrics-composition-or.md)). O Controle lia o ranking com nomes e horas e escrevia produtos pela API sem ter as telas. Matriz viva: `metrics_team_productivity` e `produtos_list` viram DENY para Controle e Assistente Administrativo do Controle. Medição em produção (05/11, só leitura): perde só a u7; ninguém ganha. Capacidades e policies não mudam, então `rbac_diff --comparar` sai vazio. `/api/options/produtos/` (`IsAuthenticated`) não muda. Testes: `test_pr4_produto_viewset_cap_gate.py`, `test_metrics_team_rbac.py`. |
| D31 | **Feedback de uso: envia qualquer pessoa logada, lê o superusuário e o DAT** (pedido do dono de 11/11/2026) | 2026-11-11 | `FeedbackViewSet` (`/api/feedback/`): o POST é `IsAuthenticated` (throttle `feedback`, 120/h por pessoa); a lista e o CSV (`/api/feedback/exportar/`) pedem `HasPerm("manage_admin_registries")`, a capacidade das telas de administração do DAT, que só o pacote `ADMIN_OPERACIONAL` tem (o grupo DAT só no modo `uniao`). Sem capacidade nem policy nova: a tela `/dat/admin/feedbacks` usa a policy `manage_admin_registries`. Matriz viva: recurso novo `feedback_leitura` (`GET /api/feedback/`, 200 para superusuário e DAT, 403 para os demais). Testes: `test_feedback.py`. |
| D32 | **Integra: superusuário, Diretoria, SPE e a gerente da Superintendência** (decisão do dono de 24/11/2026, Q9; SPE desde o PR 2-b) | 2026-11-24 | Capability nova `access_integra` (seed 17→18, migration `0140`, grupo Diretoria como etiqueta) no pacote `DIRETORIA`. Policy pública composta `access_integra` (`COMPOSITE_POLICY_KEYS`, `_user_has_integra` em `policies.py`): a capacidade OU `user_is_gerente_superintendencia` (o vínculo GERENTE vigente na `SUPERINTENDENCIA`, o mesmo da aprovação, D18). A Superintendência tem perfil `PADRAO`: o vínculo entra pela policy, não pelo pacote, que iria também à EQUIPE. Ninguém mais além do pacote `SPE` (abaixo): EQUIPE, COORDENADOR e APOIO da Superintendência, GERENTE de outra gerência, DAT, Controle e o grupo Diretoria sem vínculo ficam de fora (`test_rbac_access_integra.py`). Sem endpoint novo: o protótipo não grava nada; a policy abre menu e rota `/integra/*`. **Hoje ninguém da Diretoria entra:** a gerência de perfil `DIRETORIA` ainda não existe (`PERFIL_PERMITIDO` em `rbac_pacotes.py`), e o grupo Diretoria é só etiqueta. O pacote só chega a alguém quando essa gerência e os vínculos forem criados pelo script com ensaio. Antes de promover, medir quem ganha por `u<id>` (Q9 a); até lá, na prática, entram só o superusuário e as gerentes vigentes da Superintendência. **Perfil SPE (PR 2-b da Integra, 24/11/2026):** `Gerencia.Perfil.SPE` (migration `0141_gerencia_perfil_spe`, só esquema), `PACOTE["SPE"] = {access_integra}` e `PERFIL_PERMITIDO["SPE"] = "SPE"`. EQUIPE e GERENTE vigentes na gerência `SPE` abrem a Integra; FORMADOR, COORDENADOR, APOIO e o vínculo encerrado, não. A SPE não aprova SUPER (a aprovação vem só do GERENTE na `SUPERINTENDENCIA`) e o pacote não dá outra capacidade: a EQUIPE nela fica só com `access_integra`; o GERENTE leva também o que o papel GERENTE dá em qualquer gerência (`DIREITOS_PAPEL["GERENTE"]` e as telas de escopo do papel), sem alcance, porque a SPE não tem projeto nem formador. A lotação na SPE, em qualquer papel, é do superusuário: na tela (`gerencia_reservada`) e nos importadores (`vinculo_exige_superusuario`, pelo nome mesmo antes do perfil). O nome `SPE` e o rótulo de tela "SPE" ficam reservados sem diferenciar maiúsculas (`GerenciaSerializer`). A gerência `SPE` ainda não existe: é criada por script com ensaio depois da promoção. |
| D33 | **Funções do setor em tabela, de 0 a 0** (LIB-64 PR 2; decisões do dono de 23/11 e 30/11/2026) | 2026-12-01 | A conta de capacidades lê `FuncaoSetor` (a função padrão do papel de cada vínculo vigente em gerência **ativa**); a carga `0143` reproduz pacote + direitos do papel, então ninguém ganha nem perde (`rbac_diff --paridade`). Gerência inativa não dá poder; o `ativo` de gerência reservada (DAT, Controle, Diretoria, SPE, Superintendência) só o superusuário muda, com `AuditLog`. Leitura `GET /api/setores/<id>/funcoes/` (`manage_admin_registries`, isenta da matriz como admin tooling). Revoga na prática a D4 do ADR-020 a partir do PR 3 (edição pela tela); a D21 (matriz de **grupo**) continua. SSOT: [rbac.spec.md](specs/backend/rbac.spec.md), item Funções do setor. |
| D34 | **Funções do setor editadas pela tela, com trava** (LIB-64 PR 3; decisões do dono A1-A11 de 02/12/2026) | 2026-12-02 | Só o superusuário edita: `PUT /api/setores/<id>/funcoes/`, `POST .../previa/` e `GET .../historico/` são `SuperuserOnly` (entradas exatas, não prefixo, em `RBAC_MATRIX_EXEMPT_EXACT`); o GET segue com `manage_admin_registries`. Prévia de quem ganha e quem perde, motivo, versão e `AuditLog` `FUNCOES_SETOR_ALTERADAS` com `u<id>`. Travas: aprovar e abrir a Integra não mudam pela tela; publicar só no tipo APOIO; técnica nunca. Função com poder administrativo (regra estrita) passa a ser lotada só pelo superusuário (D3 como dado). Edição congelada na carga da virada. SSOT: [rbac.spec.md](specs/backend/rbac.spec.md), item Edição das funções pela tela. |
| D35 | **ICA da Integra: SPE, gerentes da Superintendência e superusuário; Pesos e Comparativo só SPE e superusuário** (decisão do dono de 03/12/2026, saída A) | 2026-12-03 | Policies públicas compostas novas `access_ica` e `manage_ica_pesos` (sentinela vazia em `ACCESS_POLICIES`), sem grupo, capacidade nem dado novo. A SPE = vínculo EQUIPE/GERENTE vigente na gerência `SPE` ativa + a capacidade `access_integra`; as gerentes da Superintendência entram pelo vínculo GERENTE vigente (D18, D32). Perdem: as 5 gerentes da Superintendência (Pesos e faixas, Comparativo). Ninguém ganha. A Diretoria segue a Líder do NFP: abre o ICA, não abre Pesos, Comparativo nem Configurações (decisão do dono de 04/12). Em `_user_has_ica`, a Diretoria é o vínculo EQUIPE/GERENTE vigente na gerência `DIRETORIA` ativa + `access_integra` (`_vinculo_com_integra`, a mesma regra da SPE). A Líder do NFP continua no ICA até a marca de cargo (decisão 87 da Integra), depois de 07/12. SSOT: [rbac.spec.md](specs/backend/rbac.spec.md), item ICA da Integra. |
| D36 | **Dashboard GCal só do superusuário** | 2026-12-11 | A policy `view_gcal_dashboard` não tem mais capacidade (sentinela vazia): DAT e Controle perdem o menu e a rota `/dashboards/gcal`. Os avisos de erro de publicação e de reconexão do Google continuam para eles. As APIs do Google (`use_gcal`) e a Pré-agenda não mudam. |
| D37 | **Relacionamento: quem registra escreve, a Diretoria só lê** (decisão de 16/12/2026) | 2026-12-16 | Capability nova `create_demanda_municipio` (seed 18→19, migration `0147`), sem grupo e fora de todo pacote: nasce desligada, e o superusuário a liga à função de uma gerência na tela Funções. Policies públicas `manage_demandas_municipio` (a capacidade) e a composta `access_demandas_municipio` (a capacidade OU a Diretoria pela regra do ICA: vínculo EQUIPE/GERENTE vigente na gerência ativa `DIRETORIA` com `access_integra`). Sem exclusão. Spec: `docs/specs/backend/relacionamento.spec.md` |
| D38 | **Deslocamento em nome de outra pessoa: o Apoio entra e o alvo pode ser Coordenador** (decisão do Projeto, 21/12/2026; amplia a P16/O8-5) | 2026-12-21 | GERENTE, COORDENADOR e APOIO vigentes registram, editam e apagam o deslocamento de quem tem vínculo FORMADOR ou COORDENADOR vigente e conta ativa na mesma gerência ativa (`PAPEIS_QUE_DELEGAM_DESLOCAMENTO`, `PAPEIS_ALVO_DESLOCAMENTO`, `vinculos_alvo_deslocamento`); Controle (`operate_preagenda`), DAT e superusuário seguem para qualquer pessoa; ninguém mais. Gerente, Apoio e Equipe não são alvo. Resposta uniforme: id inexistente, conta inativa, outra gerência ou papel errado dão o mesmo 403 (`PodeColocarEssaPessoa`). Seletor: `GET /api/deslocamentos/alvos/?papel=formador|coordenador`. Rastro: criar, editar e apagar gravam as mesmas chaves (`delegated`, `target_user_id`; a edição guarda a pessoa de antes e a de depois), de pessoa só o id (sem nome, e-mail, login nem CPF); a observação segue como era. Ver `specs/backend/deslocamento.spec.md`. |

---

## 7. Pendências conhecidas (rastreadas em ondas)

### Onda 1 — Críticos (próximo PR)

Nenhuma pendência aberta (C2 foi para "Concluído").

### Onda 2 — Altos

| # | Recurso | Problema | Fix |
|---|---------|----------|-----|
| A3 | 4 viewsets com `[IsAuthenticated]` apenas | Confiando 100% em queryset filter; sem capability check explícito | Adicionar `CanAccessBlocks` ou similar |

### Concluído (entregue — antes rastreado aqui como pendência)

- **C1 — Dashboards no menu** e **A2 — Dashboard Compras**: o menu lê as policies
  (`view_team_dashboard`, `view_map_metrics`, `view_gcal_dashboard`, `view_compras_dashboard`) desde o
  #1270; as flags de organograma (`usePermissions`) foram apagadas no PR 7 (D22).

- **C2 — Deslocamentos sidebar**: front e back alinhados nos PR 7/8/9 das permissões. A rota e o
  menu leem a policy `access_travel` (D22); o `DeslocamentoViewSet` é `[IsAuthenticated]` com escopo
  no `get_queryset` (tudo para `view_all_availability`; senão os próprios mais os das gerências onde
  há papel G/C/A, D24).
- **C3 — Ações Internas**: `[IsAdminUser]` substituído pela capability `manage_internal_actions`
  (migration `0079_add_manage_internal_actions`); `CicloAcoesViewSet`/`AcaoInstanciaViewSet` usam
  `HasPerm("manage_internal_actions")`.
- **A1 — `SolicitacaoViewSet.create`**: a action `create` exige `HasPerm("create_solicitation")`; desde 17/12/2026, `create_solicitation` **ou** `create_solicitation_without_project` (também no `lote`), e o serializer confere a capacidade do tipo de cada evento (403 sem ela).
- **Onda 3 — Matriz Viva**: entregue — `apps/core/rbac/matrix.py` é o SSOT lido pelos testes
  sentinela (`test_rbac_matrix_living.py`, `test_rbac_matrix_contract.py`,
  `test_rbac_matrix_endpoint_coverage.py`, `test_rbac_matrix_scope.py`); o bloco AUTOGEN desta
  página é gerado dele.

Ver memória `project_rbac_access_policy_realignment.md` para detalhes do escopo das ondas.

---

## 8. Como manter este documento

1. **Toda mudança de capability ↔ grupo** → migration data-only (`groups.set(...)` idempotente) + atualização da tabela §4
2. **Toda nova policy pública** → atualizar `PUBLIC_POLICY_KEYS` + linha na §3 + entrada no §4 se for nova capability
3. **Toda nova decisão arquitetural** → linha em §6 com data + rationale (não apaga decisões antigas)
4. **Mudança de pendência (onda)** → atualizar §7 (mover para concluído com link para PR)
5. **Stability rule**: keys públicas em §4 são imutáveis após release. Renomear = breaking, exige deprecation period (2 releases mantendo aliases). Ver `RBAC_NAMING.md §9`.

---

## 9. Referências cruzadas

- `RBAC_NAMING.md` — convenção de nomes (codenames, labels, classes)
- `apps/core/rbac/policies.py` — SSOT do código (`ACCESS_POLICIES`, `PUBLIC_POLICY_KEYS`, `Can*` classes, `user_has_policy`)
- `apps/core/services/functional_permissions_seed.py` — SSOT do seed (mestre da §4)
- `apps/core/migrations/0077_realign_funcperm_groups.py` + `0078_scope_view_all_availability.py` — realinhamentos data-only aplicados
- `apps/core/rbac/permissions.py` — `HasPerm`, `HasSectorAccess`, `IsOwnerOrPrivileged` (`IsGerenteSuperintendencia` saiu no PR 8)
- `v2/frontend/src/contexts/AcessoContext.ts` — fonte única de acesso no front (`useAcesso`, `ehSuperusuario`; D22)
- `v2/frontend/src/hooks/useCapabilities.ts` — uma flag por policy pública
- `v2/frontend/src/components/access/RequirePolicy.tsx` — wrapper de rota
