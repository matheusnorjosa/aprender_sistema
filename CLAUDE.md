# Aprender Sistema v2

Agendamento de formações: solicitação, aprovação, agenda do formador, Google Calendar e módulo DAT.
Django 5.2 + DRF + Celery + PostgreSQL em `v2/backend`; React 19 + Vite + AntD 5 em `v2/frontend`.

Este arquivo traz o mapa do código, as invariantes e os protocolos. O resto está em outros lugares:
stack, RBAC, cláusulas pétreas (CP-01 a CP-08), produção e ferramentas em `.claude/CLAUDE.md` (o
`AGENTS.md` espelha isso para o Codex); contratos nas specs vivas de `v2/docs/specs/` (índice
`INDEX_SDD.md`); defeitos conhecidos em `v2/docs/audits/ACHADOS_REAIS.md`. Leia a spec do módulo antes
de editar.

## Onde mora cada coisa (`v2/backend/apps/core/`)

| O quê | Onde |
|---|---|
| Regra de negócio, transição de estado, transação | `services/` |
| Quem pode | `rbac/` (`HasPerm`); `rbac_helpers.py`, `rbac_signals.py` e `permissions.py` ficam fora da pasta |
| Formato de entrada e saída | `serializers/` |
| View: autorizar, validar, chamar o service, responder | `views/`, `views_*.py` e `views_gcal/` |
| Task que recebe IDs e chama o service | `tasks.py` (backup em `tasks_backup.py`) |
| Invariante que o banco consegue garantir | constraint no model |

As views estão em três lugares porque a migração para `views/` ficou pela metade: 27 `views_*.py` soltos
na raiz do app (contagem de 20/12/2026), o pacote `views/` com nomes repetidos (`solicitacao`,
`availability`) e `views_gcal/`. Procure nos três antes de concluir que algo não existe. Em
`views_solicitacao.py` mora regra antiga: ao mexer nela, não acrescente mais.

Regra nova vai em `services/`, nunca em `save()`, signal, view ou serializer. `signals.py` e
`rbac_signals.py` só invalidam cache, com uma exceção em cada: criar as funções padrão da Gerencia e
gravar o `AuditLog` de login falho.

Frontend (`v2/frontend/src/`): chamada HTTP em `api/`, tipos em `types/`, lógica reutilizável em `hooks/`
e `utils/` (erros de API em `utils/errors.ts`), tela em `pages/`. A permissão vem de `/api/me/policies/`
(`getMyPolicies` em `api/me.ts`, `useCapabilities`); esconder botão não é permissão.

## Invariantes de código

Cada regra aponta o arquivo ou a spec que a sustenta; confira lá antes de mudar.

- **Aprovação (PA-01, PA-02).** A regra e as nuances (o que é "própria", o que conta como "editou", a
  janela de 30 dias, a exceção marcada do superusuário) estão em
  `v2/docs/specs/domain/politica-aprovacao.spec.md`. Leia a spec; não reescreva a regra de memória.
- **`status` muda sob lock.** `transaction.atomic()` + `select_for_update()`, **relendo sob o lock tudo o
  que a decisão usa**: aprovar e reprovar (`services/solicitacao_approval.py`), excluir
  (`views_solicitacao.py` e `services/solicitacao_exclusao.py`) e publicar
  (`services/solicitacao_publish.py`). Exceções conhecidas: o lote usa `skip_locked` (a linha travada é
  pulada, não esperada) e o Django admin muda `status` fora do lock.
- **Agenda.** Checagem de disponibilidade seguida de gravação passa por `lock_participants`
  (`services/solicitacao_availability.py`, advisory lock) e exige transação aberta.
- **`on_commit` só dentro de `atomic()`**; fora dele dispara na hora. Os `.delay()` dentro de `atomic()`
  sem `on_commit` em `services/solicitacao_publish.py` são intencionais (pedido, tarefa e registro entram
  numa transação só, e a task relê a linha sob trava): não "corrija" sem confirmar o comportamento.
  `ATOMIC_REQUESTS` é `False` (`v2/docs/ACID_POLICY.md`).
- **Tasks** recebem IDs (mais flags e o token do pedido), são idempotentes e registram a falha no log com
  a pilha. `_mark_gcal_error` (`tasks.py`) é o funil das falhas do Google; usa
  `logger.error(..., exc_info=...)` porque a task devolve o erro em vez de levantar.
- **Erro de API.** Levante `APIError`/`ValidationAPIError` (`exceptions.py`) em vez de devolver
  `Response({"error": ...})`. O formato é `{"detail", "code", "errors"?}`. Os exemplos de 400, 404, 409,
  429 e 503 em `api_schemas.py` mostram outro formato e estão errados (registrado na #1655): não os copie.
- **Erro de campo no front.** O erro do servidor vai ao campo, `form.setFields(errosDosCampos(error))`, e
  o aviso usa `mensagemDoErro(error)`; os dois estão em `utils/errors.ts`. Nada de "Erro de validação."
  genérico.
- **`AuditLog` tem dois caminhos, de propósito.** Conta e RBAC passam por `registrar_auditoria` e
  `auditar_*` (`services/audit.py`, que adia o insert para `on_commit`). Solicitação grava
  `AuditLog.objects.create` na mesma transação da mudança: é a prova de PA-02. Não troque um pelo outro.
- **Migrations.** Arquivo novo; migration aplicada não se edita, e `RunPython` leva reverso quando der
  (`.claude/commands/migrate.md`, `specs/CONSTITUTION.md`). É convenção, sem lint: os gates reais são
  `makemigrations --check` e o job `migrate-integrity` da CI. No deploy elas rodam sozinhas e bloqueiam
  a subida (#1456). Dado real só com dry-run, backup e OK de Matheus (regra do `--apply` em
  `.claude/CLAUDE.md`).
- **Google local.** Nunca use credencial real do Google em ambiente local ou de teste. O caminho OAuth
  (`get_oauth_client_for_user`, `services/gcal_client_factory.py`) não tem cliente falso; o fake
  (`GCAL_CLIENT=fake`, o padrão) vem de `get_gcal_client_and_calendar_id`.
- **Repositório público (ADR-009).** Sem segredo, dado pessoal, dump real, caminho de máquina nem
  relatório de auditoria em arquivo versionado.

## Correção de bug

1. Veja se já é conhecido: `ACHADOS_REAIS.md` e as issues. Issue aberta nem sempre é trabalho por fazer;
   confira o código.
2. Escreva o teste que reproduz e veja-o falhar.
3. Procure todos os chamadores da função e corrija na origem comum, não em cada chamador.
4. Veja o teste passar e rode `make verify-fast`.
5. Se não conseguir reproduzir, diga isso. Não corrija por dedução.

## Feature nova

1. Leia a spec do módulo; se houver duas interpretações, pergunte.
2. Teste primeiro, incluindo permissão negada e, se houver estado, concorrência.
3. Os tipos TypeScript são manuais: mude serializer, tipo em `types/` e tela na mesma entrega.
4. Mudança de tela: Matheus vê o sistema rodando local antes do merge.
5. O PR abre em rascunho e vira Ready com a CI verde.

## Antes de entregar

`cd v2 && make verify-fast` (só o que mudou; `T=caminho` escolhe os testes) e `make verify` (completo,
como a CI do PR; backend no container, frontend no host). Worktree, `make up` e os demais alvos estão
na Quick Reference do `.claude/CLAUDE.md`. Ao entregar, diga o que rodou, o que passou e o que **não**
rodou.

## graphify — ferramenta sob demanda, não fonte canônica

Existe um grafo de conhecimento gerado em `graphify-out/`. Ele **não** é leitura
obrigatória, e não deve ser tratado como mapa de arquitetura.

> [!warning] Por que a instrução anterior foi removida
> Até 2026-08-25 este arquivo mandava ler `graphify-out/GRAPH_REPORT.md` antes de
> responder qualquer pergunta de arquitetura. A auditoria de 2026-08-24 mediu o
> custo dessa instrução:
>
> - **O grafo não está no git** (padrão `graphify-out/` no `.gitignore`). Em clone limpo ou CI, a
>   instrução apontava para o vazio.
> - **`graphify-out/wiki/index.md` não existe.** A regra mandava navegá-lo.
> - **Seis dos dez «god nodes»** que ele apresenta como *core abstractions* são
>   fixtures de teste (`factory_boy`). Quem obedecia concluía que o núcleo do
>   sistema são fábricas de teste.
> - **Sete cópias que se contradizem**, resolvidas pelo diretório de trabalho.
>   Uma é de 2026-04-29 — 347 commits atrás — e é a única sem carimbo de commit,
>   o que desliga a própria detecção de obsolescência da ferramenta.
> - O grafo lista `apps.dat_ingest` como comunidade viva. O módulo **foi
>   removido** no #971.
>
> Registro completo: `v2/docs/plans/PLAN_doc_drift_2026-08-25.md`, decisão D2.

**Quando usar.** Como ferramenta exploratória, ciente de que a saída pode estar
velha. Regenere antes de confiar:

```bash
graphify update .          # AST-only, sem custo de API
```

**Onde está a verdade de arquitetura.** Nas specs canônicas de `v2/docs/specs/`
(índice em `INDEX_SDD.md`) e, para estado de defeito, em
`v2/docs/audits/ACHADOS_REAIS.md`. Ver `.claude/CLAUDE.md`.
