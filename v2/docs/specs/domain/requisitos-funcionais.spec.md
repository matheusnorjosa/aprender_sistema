---
title: Requisitos Funcionais (RF01..RF08)
status: canonical
last_verified: 2026-12-07
sources_of_truth:
  - v2/backend/apps/core/management/commands/import_export_contract.py
  - v2/backend/apps/core/services/export_contract_importer.py
  - v2/backend/apps/core/services/solicitacao_create.py
  - v2/backend/apps/core/services/evento_de_formacao.py
  - v2/backend/apps/core/services/availability_service.py
  - v2/backend/apps/core/services/solicitacao_approval.py
  - v2/backend/apps/core/services/solicitacao_publish.py
  - v2/backend/apps/core/services/gcal_client_factory.py
  - v2/backend/apps/core/services/gcal_sync_service.py
  - v2/backend/apps/core/services/monthly_grid_service.py
  - v2/backend/apps/core/services/horas_formacao.py
  - v2/backend/apps/core/models/auditoria.py
  - v2/backend/apps/core/views_solicitacao.py
  - v2/backend/apps/core/views_availability.py
  - v2/backend/apps/core/views_availability_monthly.py
  - v2/backend/apps/core/urls.py
owner: domain
supersedes:
  - docs/business-rules/requisitos-funcionais.md
related:
  - v2/docs/specs/INDEX_SDD.md
  - v2/docs/specs/domain/README.md
  - v2/docs/GUIDE_AVAILABILITY.md
  - v2/docs/GUIDE_GCAL.md
  - v2/docs/RBAC_NAMING.md
  - docs/business-rules/regras-disponibilidade.md
  - docs/business-rules/politica-aprovacao.md
---

# Requisitos Funcionais (RF01..RF08)

## Propósito

Os Requisitos Funcionais RF01..RF08 descrevem **o que** o Aprender Sistema v2 entrega ao negócio: importar dados, abrir e validar solicitações de evento, conferir conflitos de disponibilidade, aprovar manualmente, publicar no Google Calendar (com Meet quando online), auditar tudo e exibir o mapa mensal de disponibilidade. São o contrato de produto que substitui as planilhas (objetivo: eliminar as 82.389 fórmulas Excel).

Esta spec é um **índice** (SSOT do conjunto RF) e não duplica os guias/specs detalhados: cada RF aponta para o serviço/arquivo que o implementa hoje e para a spec/guia canônico do tópico. As regras numéricas (RD-01..RD-08 de disponibilidade, PA-01..PA-07 de aprovação) vivem nas specs de domínio dedicadas — aqui ficam apenas os contratos de alto nível.

## Fonte de verdade no código

| RF | O que faz | Implementação atual |
|---|---|---|
| **RF01** Importação | Carga de dados a partir do export-contract (Sheets → Sistema), dry-run-first | [`management/commands/import_export_contract.py`](../../../backend/apps/core/management/commands/import_export_contract.py) + [`services/export_contract_importer.py`](../../../backend/apps/core/services/export_contract_importer.py); importers DRF por entidade em `views_imports.py` e `views_import_*.py` |
| **RF02** Solicitação | Criação de pré-agenda, decide status inicial por `projeto.fluxo` (evento de tipo sem projeto, 17/12/2026: do setor de quem cria e já `aprovado`) | [`services/solicitacao_create.py`](../../../backend/apps/core/services/solicitacao_create.py) (`resolve_initial_status`); `SolicitacaoViewSet` em [`views_solicitacao.py`](../../../backend/apps/core/views_solicitacao.py) (`perform_create`) |
| **RF03** Conflitos | Checagem de disponibilidade (RD-01..RD-08) | [`services/availability_service.py`](../../../backend/apps/core/services/availability_service.py) (`check_conflicts`); views em [`views_availability.py`](../../../backend/apps/core/views_availability.py) |
| **RF04** Aprovação | Aprovar/reprovar (PA-01..PA-07), individual e em lote | [`services/solicitacao_approval.py`](../../../backend/apps/core/services/solicitacao_approval.py); ações `approve`/`reject` no `SolicitacaoViewSet` |
| **RF05** Google Calendar | Preview e publish do evento no GCal (fake vs google) | [`services/gcal_client_factory.py`](../../../backend/apps/core/services/gcal_client_factory.py), [`services/gcal_sync_service.py`](../../../backend/apps/core/services/gcal_sync_service.py), [`services/solicitacao_publish.py`](../../../backend/apps/core/services/solicitacao_publish.py) (`preview_gcal`, `publish_to_gcal`) |
| **RF06** Google Meet | Link Meet gerado só quando `is_online=True`, no apply real | Campo `meet_link` em [`models/solicitacao.py`](../../../backend/apps/core/models/solicitacao.py); `conferenceData` montado no publish (`solicitacao_publish.py` / `gcal_sync_service.py`) |
| **RF07** Auditoria | Trilha completa de ações sensíveis | [`models/auditoria.py`](../../../backend/apps/core/models/auditoria.py) (`AuditLog` + `AuditLog.Action`) |
| **RF08** Mapa mensal | Grade mensal de disponibilidade por papel/setor | [`services/monthly_grid_service.py`](../../../backend/apps/core/services/monthly_grid_service.py) (`build_monthly_grid`); view em [`views_availability_monthly.py`](../../../backend/apps/core/views_availability_monthly.py) |

> Correção histórica (RF01): o **ETL legado foi removido** (app `dat_ingest` deletado). O caminho de importação real é o **`import_export_contract`** + os endpoints DRF de import; comandos `etl_upsert_*` antigos não são mais a fonte de verdade.

## Contratos e invariantes

- **RF01 — dry-run-first / never-overwrite**: sem `--apply` o comando apenas classifica; `--apply` **exige** `--allow-entity` (allowlist) e roda em modo create-only (padrão); campos protegidos (`Solicitacao.status`, `Formacao.data_formacao`, `Acompanhamento`) nunca são sobrescritos. Exceção única: a carga da virada (`--mode virada`, 16/10/2026) atualiza o evento que ninguém mexeu pela tela e muda `Solicitacao.status` só para `reprovado` (cancelado na planilha) ou `pendente` (SUPER aprovado com mudança material), nunca para `aprovado` ([`imports.spec.md`](../backend/imports.spec.md)). Idempotência por hash externo (`external_hash`). **Já houve cargas reais em produção** (ex.: as cargas de `dat_compra`/`dat_registro` de 09 e 10/09/2026, que deixaram cópia de compras e códigos zerados; ver [`imports.spec.md`](../backend/imports.spec.md)), então reimportar exige cuidado com cópia e sobrescrita; continua valendo: sem dry-run verde + autorização do dono, não aplicar.
- **RF02 / PA-04**: solicitação de projeto `fluxo == SUPER` nasce `pendente` (e nunca auto-aprova: a formação sempre leva projeto); o evento de tipo sem projeto (`TipoEvento.exige_projeto=False`, 17/12/2026, [evento-sem-projeto](../backend/evento-sem-projeto.spec.md)) nasce `aprovado`; projeto `NAO_SUPER` é auto-aprovado na criação, salvo quando quem cria não é isento da regra da compra e o par (município, projeto) não tem compra que o libere: aí nasce `pendente` em qualquer fluxo (03/11/2026; adendo da PA-04 em [politica-aprovacao](./politica-aprovacao.spec.md)). Datas são timezone-aware em `America/Fortaleza` (armazenadas em UTC).
- **RF03 / RD-01..RD-08**: precedência de checagens é Bloqueios (T/P) → Conflitos → Deslocamento (D); `fim == inicio` **não** é conflito (adjacência permitida). O limite diário (M) só avisou de 02/10 a 05/10/2026 e **saiu** em 05/10/2026 (decisão do dono, OK explícito para mudar RD-05/CP-03): nenhum caminho devolve M, e o parâmetro virou o teto por evento da contagem de horas de formação (`services/horas_formacao.py`, usada por `ch_month`/`ch_year` da Grade Mensal e por `horas_trabalhadas` do painel de Equipe). Desde o #1452 a checagem tem duas camadas: consultiva (`check_conflicts`, cache 300s) e de **enforcement** (`check_conflicts_uncached` via `enforce_solicitacao_availability`), que bloqueia create/update/approve com 400 `availability_conflict` (X, T, P, D) para **todos** os participantes, não só o criador. Detalhe em [`regras-disponibilidade.spec.md`](./regras-disponibilidade.spec.md) / [GUIDE_AVAILABILITY](../../GUIDE_AVAILABILITY.md). `M08-09` (RD-05 e eventos que cruzam a meia-noite) e `M08-07` (query de eventos existentes sem filtro de papel) estão corrigidos no código (épico #1664; ver [`availability.spec.md`](../backend/availability.spec.md)).
- **RF03 — quem é conferido (decisão do dono, 05/10/2026, OK para mudar a CP-03)**: todos os formadores do evento, sempre; o coordenador responsável só quando `coordenador_acompanha=True` (pergunta obrigatória na criação). Quem cria não é conferido por ter criado. Detalhe em [regras-disponibilidade](./regras-disponibilidade.spec.md).
- **RF02 — regra da compra (decisões do dono, 02/10 e 14/10/2026)**: quem não é isento cria e move evento sem aprovação só em par (município, projeto) com compra que o libere (desde 03/11/2026, a pedido do dono, o par sem compra também pode: o evento vai para aprovação em qualquer fluxo, ver o adendo da PA-04 em [politica-aprovacao](./politica-aprovacao.spec.md)): `DATCompra` ativa com quantidade > 0, de qualquer ano e tipo, no mesmo município, do mesmo projeto, de qualquer projeto da mesma coleção ou, se o projeto tem a marca "nome geral", de qualquer projeto da mesma gerência. A compra de um kit combo libera as coleções que ele cobre (hoje só `NL E AMMA PORT E MAT` → Novo Lendo e Projeto Amma; decisão do dono de 20/10/2026). Projeto sem compra que o libere fica "em espera": some das listas de operação (Nova Solicitação, edição e Plano Anual) e volta sozinho quando a compra entra. Isentos: superusuário e a capacidade `create_solicitation_without_purchase` (sem grupo por ora). SSOT em `services/compra_elegibilidade.py`; detalhe em [solicitacao-approval](../backend/solicitacao-approval.spec.md).
- **RF02 — vários eventos de uma vez (decisões do dono de 28/10/2026)**: `POST /api/solicitacoes/lote/` cria até 10 eventos numa transação, cada um com o próprio payload e as regras de sempre; com um evento com problema, nada é criado e o erro volta por evento. No lote, a mesma pessoa em dois eventos no mesmo horário (ou sem o deslocamento) é erro mesmo com os dois pendentes (RF03); avulsos seguem como antes. Sem poder novo: cria quem já cria. Detalhe em [solicitacao-approval](../backend/solicitacao-approval.spec.md).
- **RF02 — Nova Solicitação (05/10/2026)**: projeto obrigatório **quando o tipo de evento leva projeto** (ausente ou `null` → 400, também na edição e no lote; revisão do #2149, 28/10/2026; no tipo sem projeto, de 17/12/2026, ele nem pode ir: 400 "Este tipo de evento não leva projeto."); município obrigatório do mesmo jeito, para todos, isentos inclusive (30/10/2026: sem ele a regra da compra pulava); um coordenador responsável por evento (sem escolha, quem cria, se tem o papel COORDENADOR vigente na gerência do projeto; senão obrigatório e com o papel COORDENADOR vigente na gerência do projeto, inclusive quem cria se nomear — PR 9; quem é global por capacidade é isento); a caixa de coordenadores aceita mais de um (03/11/2026): o 1º é o responsável e os demais, com o papel COORDENADOR vigente na gerência do projeto, ocupam a agenda e contam horas sempre, como formador; "Você pretende avaliar o formador nesse evento?" quando a gerência do projeto pergunta e há formador avaliável. Detalhe em [solicitacao-approval](../backend/solicitacao-approval.spec.md).
- **RF02 — Nº da formação no evento de formação (CON-09, plano aprovado pelo dono em 23/11/2026)**: evento de formação é o de tipo Presencial, Online ou Workshop, pelo nome sem acento e sem maiúscula. A definição única é [`services/evento_de_formacao.py`](../../../backend/apps/core/services/evento_de_formacao.py): nenhum outro lugar decide se o tipo é de formação. O nome do tipo é lido em outros pontos, para outro fim: o título do Google trata "Acompanhamento" à parte (`gcal/payload.py`) e o comando de dev `backfill_is_online` deduz a modalidade pelo nome; quem renomear um tipo confere os três. Nele o `encontro` ("Nº da formação") é só o número, de 1 a 999, em algarismos comuns: aceita "3º", "3°", "03" e espaço nas pontas e guarda "3" (o título do Google põe o "º"). A API recusa (400 em `encontro`) ao criar, avulso e no lote, e ao editar evento que ainda não terminou; vale o estado final (o tipo e o número que chegam, senão os gravados). Evento que já terminou edita sem o número. Publicar, Reenviar e Reaplicar recusam o evento de formação sem número válido (`sem_numero_da_formacao`, [gcal](../backend/gcal.spec.md)); a guarda do CREATE no `upsert_one` recusa o mesmo caso, e por isso o `preagenda_to_gcal` e o auto-apply do Celery (desligado por padrão) também não criam esse evento no Google: contam `SKIP`. **Limite aceito: o valor antigo não muda no título.** O número só é normalizado quando é gravado (criar, editar e a criação pela carga). Um valor gravado antes, que a regra aceita como válido ("03", "3°"), vai ao título do Google como está ("03º", "3°") ao publicar ou reenviar, até alguém editar o evento. O título de evento já publicado não é corrigido de propósito: o DFF lê "03" e "3" como séries diferentes, e trocar o título de um evento que já está no Google o mudaria de série no que o DFF já contou. Aprovar não muda. A carga não barra: o ensaio lista os eventos sem número ([imports](../backend/imports.spec.md)). Tipo que não é de formação segue com o campo livre, como antes. A tela recebe a marca do servidor (`de_formacao` em `/api/lookup/tipos-evento/`, `tipo_evento_de_formacao` no detalhe) e deixa o campo obrigatório ([pages](../frontend/pages.spec.md)). Sem migração e sem mudança de permissão. Os tipos Seminário e Aulão (presencial que não é formação) são outra etapa, dado em produção.
- **RF04 / PA-01..PA-07 (CP-02)**: SUPER **nunca** auto-aprova; aprovar/reprovar exige autorização (`CanAccessSolicitationApprovals`) e nem quem criou nem o coordenador responsável decidem a solicitação (PA-02, adendo de segregação); lote limitado a 100 ids, com `select_for_update(skip_locked=True)` para evitar dupla aprovação; `approve` e `batch_approve` **revalidam disponibilidade** (#1452). Idioma RBAC: `permission_classes=[HasPerm("codename")]` (grupos diretos banidos por `scripts/rbac_lint.py`). As divergências antes listadas aqui foram **fechadas e corrigidas**: `M03-01` (#1610 — gate superuser + allowlist no import de grupos), `M10-02` (#1624 — troca de projeto p/ SUPER rebaixa e re-exige aprovação; estendido em 2026-10-15 a data, horário, município e formadores da SUPER aprovada) e `M11-04` (#1650 — `ids` de lote validados como lista de inteiros). Detalhe e residuais (ex.: escopo ator×alvo abrangente em #1656) em [`politica-aprovacao.spec.md`](./politica-aprovacao.spec.md) §Divergências.
- **RF05 / PA-03**: integração GCal só ocorre **após** aprovação manual; `preview` nunca persiste; idempotência por `external_event_id` (o `asv2{id}` do sistema, ou o Event ID adotado da planilha na virada) + `gcal_payload_hash` (SHA1); o sistema não cria evento passado nem evento `publicado_fora_do_sistema` ([`gcal.spec.md`](../backend/gcal.spec.md)); repetição numa camada só, a da biblioteca do Google (`execute(num_retries=...)`: 5xx, 429, limite de velocidade e rede; até 4 chamadas por escrita). Cliente selecionado por `GCAL_CLIENT=fake|google`.
- **RF06**: `meet_link` é read-only no serializer; só é gerado/persistido em apply real com `is_online=True` (nunca em preview, dry-run ou 409). `is_online=False` (default) → sem `conferenceData`.
- **RF07 / PA-05**: toda ação sensível grava `AuditLog` (usuario, action, model_name, details JSON com `solicitacao_id`, `prev_status`, `new_status`, `ip_address`, `user_agent`). Ações: `APPROVE`, `REJECT`, `PREVIEW_GCAL`, `PUBLISH_GCAL_REQUESTED`, `PUBLISH_GCAL`, `PUBLISH_GCAL_ERROR`, `RESYNC_GCAL_REQUESTED`, `CANCEL_GCAL_REQUESTED`, `CANCEL_GCAL`, `CANCELAR_NA_AGENDA_REQUESTED` e `CANCELAR_NA_AGENDA` (CON-08: cancelar evento de formação na agenda).
- **RF08**: grade mensal usa precedência de código `X > D1 > 2 > E > T/P > D`; cacheada em Redis (~5 min); sem ranking de pessoas (decisão de produto, 21/12/2026). Na aba Coordenadores, o dia conta só os eventos que ocupam a agenda pela regra do motor de conflito (`ocupa_agenda_q`): o responsável que não acompanha (`coordenador_acompanha=False`) não fica com E/2 naquele dia (item 38, 20/10/2026).

## API / Interface

Rotas registradas em [`urls.py`](../../../backend/apps/core/urls.py) (prefixo `/api/`). Contrato detalhado em [`v2/docs/API_REFERENCE.md`](../../API_REFERENCE.md).

- **RF02**: `SolicitacaoViewSet` (router `solicitacoes`); `POST /api/solicitacoes/lote/`; `POST /api/solicitacoes/validate/`.
- **RF03**: `GET /api/availability/check/` (individual) · `POST /api/availability/check-many/` (lote).
- **RF04**: `PATCH /api/solicitacoes/{id}/approve/` · `PATCH /api/solicitacoes/{id}/reject/` (+ ações de lote no viewset).
- **RF05/RF06**: `POST /api/solicitacoes/{id}/preview-gcal/` · `POST /api/solicitacoes/{id}/publish/` (202 Accepted, Celery) · `POST /api/solicitacoes/{id}/resync-gcal/` · `POST /api/gcal/publish-batch/`. Permissão `CanUseGcal` (policy `use_gcal` = `operate_preagenda` ou `approve_solicitation`: Controle e DAT pelo pacote do perfil, e o superusuário; ver [rbac.spec](../backend/rbac.spec.md)); as ações por solicitação também aceitam `CanPublishSetorSolicitacao` (Apoio de Coordenação, só evento aprovado de projeto de gerência onde ela é APOIO, PR 9). O lote segue só `CanUseGcal`.
- **RF08**: `GET /api/availability/monthly/?year=&month=&role=§or=&q=`.
- **RF01**: comando `python manage.py import_export_contract --path ... [--apply --allow-entity <entidade>] [--json]`; importers DRF sob `/api/.../import/`.

## Fluxos principais

1. **Importação (RF01)**: operador roda `import_export_contract` em dry-run → revisa classificação → (com autorização) `--apply --allow-entity X` → writes create-only idempotentes; campos protegidos preservados.
2. **Solicitação → publicação (RF02→RF05/RF06)**: coordenador cria solicitação → sistema checa conflitos de todos os participantes e **bloqueia** se houver (RF03, #1452; o choque de horário que só avisa pede confirmação, RD-01 de 07/12/2026) → `NAO_SUPER` auto-aprova (salvo par sem compra criado por quem não é isento, que fica `pendente`); `SUPER` fica `pendente` → a gerência da Superintendência (vínculo GERENTE vigente, PR B1), o DAT ou o Controle (pacote do perfil, PR 10 e PR 11) aprova — nunca a própria solicitação (RF04, revalida RF03 e grava AuditLog com `autoridade`) → Controle/Super faz `preview-gcal` (não persiste; a aprovadora também vê a prévia) → `publish` enfileira Celery → evento criado no GCal; se `is_online=True`, `meet_link` extraído de `hangoutLink` e persistido (RF06). Quem aprova: PA-02 em [`politica-aprovacao.spec.md`](politica-aprovacao.spec.md) (`solicitation_approval_basis` em [`policies.py`](../../../backend/apps/core/rbac/policies.py): superuser, gerente da Superintendência por vínculo, capacidade de aprovar do DAT e do Controle).
3. **Mapa mensal (RF08)**: front pede `availability/monthly/` por ano/mês/papel/setor → `build_monthly_grid` agrega eventos, bloqueios e deslocamentos em códigos por dia/pessoa → resposta cacheada; clique abre detalhe do dia.

- **Erros relevantes**: aprovar item não-`pendente` → `ValidationAPIError` (`already_approved`/`already_rejected`/`invalid_status`); lote > 100 → `batch_limit_exceeded`; `--apply` sem allowlist → bloqueado, nada escrito; publish com `apply_blocked=True` → respeitado (não escreve no GCal).

## Decisões relacionadas (ADRs)

- [ADR-001 Docker-only](../../../../docs/architecture/project-decisions/ADR-001-docker-only-deployment.md) (CP-01)
- [ADR-002 Aprovação manual](../../../../docs/architecture/project-decisions/ADR-002-approval-policy-manual.md) (RF04/PA)
- [ADR-003 Regras de disponibilidade + timezone](../../../../docs/architecture/project-decisions/ADR-003-availability-rules-timezone.md) (RF03/RD)
- [ADR-005 SSOT PostgreSQL](../../../../docs/architecture/project-decisions/ADR-005-ssot-postgresql.md) (RF01)
- [ADR-008 GCal requestId determinístico](../../../../docs/architecture/project-decisions/ADR-008-gcal-deterministic-requestid.md) (RF05/RF06)
- [ADR-011 Polling sobre WebSocket](../../../../docs/architecture/project-decisions/ADR-011-polling-over-websocket.md)
- [ADR-017 Documentação spec-driven](../../../../docs/architecture/project-decisions/ADR-017-spec-driven-documentation.md)

## Testes que cobrem

- **RF03**: [`tests/test_availability_service.py`](../../../backend/apps/core/tests/test_availability_service.py); [`tests/test_monthly_with_deslocamento.py`](../../../backend/apps/core/tests/test_monthly_with_deslocamento.py).
- **RF04 / PA**: [`tests/test_approval_policy_PA.py`](../../../backend/apps/core/tests/test_approval_policy_PA.py) (7 testes obrigatórios); [`tests/test_solicitacao_approval_concurrency.py`](../../../backend/apps/core/tests/test_solicitacao_approval_concurrency.py).
- **RF02**: [`tests/test_numero_da_formacao.py`](../../../backend/apps/core/tests/test_numero_da_formacao.py) (CON-09: a definição, o número, criar, lote, editar, lookup, publicar e reenviar); [`tests/test_solicitacao_create_service.py`](../../../backend/apps/core/tests/test_solicitacao_create_service.py); [`tests/test_solicitacao_fluxo.py`](../../../backend/apps/core/tests/test_solicitacao_fluxo.py); [`tests/test_solicitacao_online_mode.py`](../../../backend/apps/core/tests/test_solicitacao_online_mode.py).
- **RF05/RF06**: `tests/test_gcal_*.py` (ex.: [`test_gcal_endpoints.py`](../../../backend/apps/core/tests/test_gcal_endpoints.py), [`test_gcal_publish_apply_blocked.py`](../../../backend/apps/core/tests/test_gcal_publish_apply_blocked.py), [`test_gcal_meet_link_persist.py`](../../../backend/apps/core/tests/test_gcal_meet_link_persist.py), [`test_gcal_retry_backoff.py`](../../../backend/apps/core/tests/test_gcal_retry_backoff.py)).
- **RF07**: coberto indiretamente por `test_approval_policy_PA.py::test_approval_flow_records_audit_log` e pelos testes de retry/audit GCal ([`test_gcal_retry_audit.py`](../../../backend/apps/core/tests/test_gcal_retry_audit.py)).
- **RF01**: [`tests/test_export_contract_importer.py`](../../../backend/apps/core/tests/test_export_contract_importer.py); [`tests/test_export_contract_projeto_resolver.py`](../../../backend/apps/core/tests/test_export_contract_projeto_resolver.py).

## Pontos de atenção / dívidas conhecidas

- **RF01 já rodou em produção**: houve cargas reais pelo export-contract (ver [`imports.spec.md`](../backend/imports.spec.md)); `--apply` segue bloqueado sem allowlist. Re-import cego criaria cópias ou sobrescreveria data-fixes manuais (D2/C3-A/C4.4) — exige dry-run verde + autorização do dono.
- **RF05/RF06 em prod**: GCal depende de `GCAL_CLIENT`, `GCAL_CALENDAR_ID`/`GCAL_AUTH_MODE` e `GCAL_ENCRYPTION_KEY` no Portainer; eventos vazios geralmente são config de ambiente, não código. Celery já teve broker quebrado em prod (#1089) — publish é assíncrono e depende do worker.
- **TOCTOU de aprovação — fechado pelo #1452**: além do `select_for_update`, `approve_solicitacao` ([`solicitacao_approval.py`](../../../backend/apps/core/services/solicitacao_approval.py)) e `batch_approve_solicitacoes` revalidam RF03 dentro da mesma transação, sob `pg_advisory_xact_lock` por participante e sem cache. A janela entre criação e aprovação **é** reavaliada. O limite diário (RD-05) não é mais reavaliado: desde 05/10/2026 ele é só o teto da contagem de horas, fora da checagem de agenda.
- **PA-01 no importer de eventos**: corrigido para SUPER nunca auto-aprovar mesmo em evento passado (#1370); manter coberto ao evoluir RF01.
- **Colisão de numeração RF**: [`docs/business-rules/requisitos-funcionais.md`](../../../../docs/business-rules/requisitos-funcionais.md) usa uma numeração RF01..RF08 **diferente** desta (lá RF01=Autenticação, RF05=Google Calendar, RF07=Resync/Cancel, RF08=Dashboards). Os dois recortes descrevem funcionalidades que existem, mas `RF01`..`RF08` **não são intercambiáveis** entre os documentos. Enquanto a unificação não for decidida, sempre qualifique a origem ao citar um RF. Ver §Decisão pendente naquele arquivo.
