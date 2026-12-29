---
title: Deslocamento
status: canonical
last_verified: 2026-12-21
verified_at_commit: 2269e160
sources_of_truth:
  - v2/backend/apps/core/models/workflow.py
  - v2/backend/apps/core/migrations/0016_create_deslocamento.py
  - v2/backend/apps/core/views_deslocamento.py
  - v2/backend/apps/core/serializers/workflow.py
  - v2/backend/apps/core/views_import_deslocamentos.py
  - v2/backend/apps/core/services/deslocamentos_import.py
  - v2/backend/apps/core/services/monthly_grid_service.py
  - v2/backend/apps/core/services/agenda_historico.py
  - v2/backend/apps/core/services/trilha_agenda.py
  - v2/backend/apps/core/services/availability_service.py
  - v2/backend/apps/core/urls.py
  - v2/backend/apps/core/admin.py
  - v2/backend/apps/core/models/auditoria.py
  - v2/backend/apps/core/rbac/matrix.py
  - v2/backend/apps/core/rbac/policies.py
  - v2/frontend/src/pages/Deslocamentos/DeslocamentosPage.tsx
  - v2/frontend/src/api/deslocamentos.ts
owner: backend
supersedes: []
related:
  - v2/docs/specs/backend/availability.spec.md
  - v2/docs/specs/backend/rbac.spec.md
  - v2/docs/GUIDE_AVAILABILITY.md
  - v2/docs/rbac_authorization_matrix.md
---

# Deslocamento

## Proposito

O modulo de **Deslocamento** registra periodos em que um usuario (tipicamente formador/coordenador) esta em transito entre municipios — origem, destino e o intervalo de datas (`start_date`..`end_date`). Existe para tornar visivel, na **grade mensal de disponibilidade**, os dias em que a pessoa esta viajando: a grade emite o codigo `D` (deslocamento sem evento/bloqueio) ou `D1` (evento + deslocamento) para esses dias, evitando que o operador agende formacoes para alguem que ja esta em deslocamento.

E um cadastro operacional simples (CRUD + import em massa), sem fluxo de aprovacao. **Nota de escopo importante:** o modelo `Deslocamento` *informa* a grade mensal, mas **nao** alimenta o motor de conflitos da disponibilidade. A regra **RD-04** ("buffer de viagem entre municipios") e implementada separadamente em [`availability_service.py`](../../../backend/apps/core/services/availability_service.py) calculando o `TRAVEL_BUFFER_MINUTES` entre os municipios de *eventos* consecutivos — ela nao le registros de `Deslocamento`. Os dois compartilham o tema "viagem", mas sao mecanismos distintos.

## Fonte de verdade no codigo

- **Model**: [`apps/core/models/workflow.py`](../../../backend/apps/core/models/workflow.py) — classe `Deslocamento` (tabela `core_deslocamento`).
- **Migration de criacao**: [`apps/core/migrations/0016_create_deslocamento.py`](../../../backend/apps/core/migrations/0016_create_deslocamento.py).
- **ViewSet CRUD**: [`apps/core/views_deslocamento.py`](../../../backend/apps/core/views_deslocamento.py) — `DeslocamentoViewSet` (+ `DeslocamentoPagination`, `_get_client_ip`).
- **Serializer**: [`apps/core/serializers/workflow.py`](../../../backend/apps/core/serializers/workflow.py) — `DeslocamentoSerializer`.
- **Import (endpoint)**: [`apps/core/views_import_deslocamentos.py`](../../../backend/apps/core/views_import_deslocamentos.py) — `ImportDeslocamentosView`.
- **Import (service)**: [`apps/core/services/deslocamentos_import.py`](../../../backend/apps/core/services/deslocamentos_import.py) — `import_deslocamentos_from_file()`.
- **Consumo na grade mensal**: [`apps/core/services/monthly_grid_service.py`](../../../backend/apps/core/services/monthly_grid_service.py) — distribui deslocamentos por dia/pessoa e gera codigos `D`/`D1`.
- **Rotas**: [`apps/core/urls.py`](../../../backend/apps/core/urls.py) — router `deslocamentos` + rota `deslocamentos/import/`.
- **AuditLog actions**: [`apps/core/models/auditoria.py`](../../../backend/apps/core/models/auditoria.py) — `CREATE_DESLOCAMENTO`, `UPDATE_DESLOCAMENTO`, `DELETE_DESLOCAMENTO`.
- **Admin**: [`apps/core/admin.py`](../../../backend/apps/core/admin.py) — `DeslocamentoAdmin`.
- **RBAC (cobertura)**: [`apps/core/rbac/matrix.py`](../../../backend/apps/core/rbac/matrix.py) — resource `deslocamentos` mapeado para `_ALL_AUTH`.
- **Frontend**: [`v2/frontend/src/pages/Deslocamentos/DeslocamentosPage.tsx`](../../../frontend/src/pages/Deslocamentos/DeslocamentosPage.tsx).

### Campos do model

`usuario` (FK `Usuario`, `on_delete=PROTECT`, `related_name="deslocamentos"`), `origem` (CharField 200), `destino` (CharField 200), `start_date` (DateField), `end_date` (DateField), `observacao` (TextField, opcional), `meio_transporte` (CharField 20, opcional, choices `Deslocamento.MeioTransporte`: `AVIAO` Avião, `ONIBUS` Ônibus, `CARRO_PROPRIO` Carro próprio, `CARRO_EMPRESA` Carro da empresa, `UBER_TAXI` Uber/Táxi, `OUTRO` Outro; lista aprovada pelo dono em 11/11/2026, migration `0135`; registro antigo e o importado ficam `null`, porque a planilha não tem a coluna e o import não lê o campo; no `DeslocamentoSerializer` valor fora da lista dá 400 e vazio (`""` ou `null`) grava `null`; teste `test_deslocamento_meio_transporte.py`), `external_hash` (CharField 64, `unique=True`, `db_index`, idempotencia de import), `created_at`, `updated_at`. Indices em `(usuario, start_date, end_date)` e `(external_hash)`.

> **Inexistente / nao usar:** nao ha management command de import (so o endpoint DRF). A funcao legada `etl_upsert_deslocamento` **nao existe** no codigo atual — o import passa exclusivamente por `import_deslocamentos_from_file` + `ImportDeslocamentosView`.

## Contratos e invariantes

- **Validacao de datas** (serializer): exige `end_date >= start_date` (ida e volta no mesmo dia vale, decisao do dono de 05/11/2026); `end_date < start_date` -> 400 em `end_date` ("Data fim não pode ser anterior à data início."). Suporta PATCH parcial (usa o valor da instancia para o campo ausente).
- **Origem != destino** (serializer): comparacao case-insensitive (`.strip().lower()`); igual -> 400 em `destino`.
- **Idempotencia de import**: `external_hash = SHA1(usuario_id|origem|destino|start_iso|end_iso)` via `stable_import_hash` (byte-equivalente ao formato historico). Re-import do mesmo registro nao duplica; so `observacao` e atualizada quando muda (never-overwrite dos demais campos). `unique=True` no `external_hash` e a barreira de banco.
- **Dry-run por padrao no import**: `dry_run=true` faz `transaction.set_rollback(True)`; nada e persistido. O endpoint inteiro exige `SuperuserOnly` (so superusuario, decisao do dono de 02/10/2026: nenhum perfil importa pela tela), tanto em dry-run quanto em apply. Isolamento savepoint-por-linha (ASQ-016): uma linha ruim nao derruba o lote. **O parse de `dry_run` e FAIL-CLOSED** (corrigido em [#1649](https://github.com/matheusnorjosa/aprender_sistema/issues/1649); achado historico `M04-05`): `views_import_deslocamentos.py` chama `parse_dry_run(request.query_params.get("dry_run"))` — só um token de apply explícito (`false`/`0`/`no`/…) grava; qualquer valor desconhecido (`sim`, `maybe`, typo, vazio) permanece em dry-run (preview). Antes de #1649 o parse era uma allowlist do valor verdadeiro e o valor desconhecido virava apply silencioso.
- **Leitura: scope por gerencia + self-service** (`views_deslocamento.py`, `get_queryset`):
  - Superuser **ou** capability `view_all_availability` -> ve todos os deslocamentos. Hoje essa capability vem so dos pacotes do perfil da gerencia `CONTROLE` e `ADMIN_OPERACIONAL` (quem tem vinculo EQUIPE/GERENTE vigente no Controle ou no DAT; `services/rbac_pacotes.py`); so na volta de emergencia `RBAC_FONTE=uniao` os grupos Controle e DAT tambem a dao (seed). O grupo Gerente nao da capability nenhuma (migration 0125; no modo `RBAC_FONTE=lotacao` o grupo e etiqueta): a gerente comum cai na regra abaixo e ve so as gerencias em que tem papel.
  - Demais autenticados -> `Q(usuario=user) | Q(usuario__equipes__gerencia_id__in=<gerencias de atuacao do user>)`. Desde o PR 9 das permissoes (16/10/2026, P9-1, decisao do dono de 15/10) as gerencias sao so as de papel GERENTE, COORDENADOR ou APOIO vigente (`EquipeGerencia.gerencias_de_atuacao`): a formadora ve so os proprios deslocamentos. **O proprio dono SEMPRE ve os proprios deslocamentos**, mesmo sem vinculo de `EquipeGerencia` (#1454). A regra anterior desta spec ("sem vinculo -> 0 resultados") deixou de valer.
- **Escrita: owner-forced com delegacao por capability** (#1454, audit 2026-07-10) — **isto NAO estava documentado**:
  - `perform_create`: `usuario` omitido ou == `request.user` -> grava para o proprio (`delegated=False`). `usuario` != `request.user` -> exige `user_can_delegate_deslocamento`, senao **403**.
  - `perform_update`/`perform_destroy` passam por `_ensure_owner_or_delegate`: mexer no registro de outro exige a mesma capability, senao 403.
  - A lista e o detalhe devolvem `pode_editar` por linha (`DeslocamentoSerializer.get_pode_editar`, so leitura), com a regra de `_ensure_owner_or_delegate`: dono da linha, ou quem delega para o dono dela. Os alvos da delegacao sao calculados uma vez por requisicao (sem N+1). A `DeslocamentosPage` so mostra Editar/Excluir quando ele e verdadeiro e mostra o motivo do servidor (`errors` da validacao ou a mensagem do 403) por `mensagemDoErro` (G07, 05/11/2026). Isso nao muda quem pode escrever: o backend continua decidindo no PATCH/DELETE.
  - `user_can_delegate_deslocamento(user, alvo)` (`rbac/policies.py`) aceita superuser, `operate_preagenda` ou `view_all_availability` para qualquer alvo e, desde o PR 8 das permissoes (P16, decisao do Projeto O8-5, 15/10/2026) **ampliada pelo Projeto em 21/12/2026**, a GERENTE, COORDENADOR ou APOIO vigente (`PAPEIS_QUE_DELEGAM_DESLOCAMENTO`) para `alvo` com vinculo FORMADOR ou COORDENADOR vigente (`PAPEIS_ALVO_DESLOCAMENTO`) numa gerencia ativa onde ela tem um desses papeis, e de conta **ativa**. A regra de alcance mora numa funcao so, `vinculos_alvo_deslocamento(user, papeis)`, usada pela policy, pelo seletor `alvos` e pelo `pode_editar` da lista; as 3 chamadas da policy passam o alvo: o `usuario` do POST, a pessoa do registro (update/destroy) e a nova pessoa na reatribuicao. Gerente, Apoio e Equipe nao sao alvo (quem tem tambem o papel FORMADOR ou COORDENADOR na gerencia entra por ele). Diretoria e Formador -> `False`. Conta desativada sai do alcance da gerencia para registrar, editar **e apagar** (o registro antigo dela continua visivel, sem os botoes); Controle, DAT e superusuario seguem como antes, para qualquer pessoa. Antes de 21/12/2026 o Apoio nao delegava e o alvo era so FORMADOR (decisao O8-5).
  - **Resposta uniforme (anti-enumeracao)**: a permissao `PodeColocarEssaPessoa` (`views_deslocamento.py`) olha o `usuario` cru do POST/PUT/PATCH **antes** do serializer e pergunta a policy so pelo id, sem buscar o usuario. Id que nao existe, conta inativa, outra gerencia, vinculo vencido, futuro ou desligado, gerencia inativa e papel errado recebem o **mesmo 403**, com a mesma mensagem, e quem nao delega leva 403 ate para um id inventado (antes: 400 para id inexistente, 403 para existente). Valor ausente ou mal formado segue para o serializer (400). As checagens de `perform_create`/`perform_update` ficam como segunda trava sobre o usuario ja resolvido. O `AuditLog` dos tres registros leva o flag `delegated` (ver **Auditoria** abaixo).
  - Seletor da tela (PR 8; `?papel=` em 21/12/2026): `GET /api/deslocamentos/alvos/?papel=formador|coordenador` devolve quem a pessoa pode por no campo "Formador" ou "Coordenador" (Controle/DAT/superuser: formadores pela lista de `formadores-do-setor` e coordenadores vigentes de todas as gerencias ativas; GERENTE/COORDENADOR/APOIO: os da gerencia dela; demais: vazio). **Sem `papel` vale `formador`** (contrato de antes); `papel` desconhecido -> 400; nunca inclui o proprio usuario (que registra o seu sem delegacao); so `id`, `first_name`, `last_name` (SEC-ENUM-01). Vazio nos dois = os campos somem e o POST vai sem `usuario` (self-service); com alvos, cada campo e opcional e os dois sao exclusivos na tela (escolher um limpa o outro; em branco = o proprio). Isso fecha o `M09-05` abaixo.
  - (Historico, ate o PR 8) Consequencia real (achado `M09-05`, issue #1621, épico #1655): o formulario da UI marca "Formador" como **obrigatorio** (`DeslocamentosPage.tsx`, `Form.Item name="usuario"`) e sempre envia `usuario` de terceiro, com opcoes vindas de `/api/options/formadores-do-setor/`, que filtra `papel="FORMADOR"` (`views_options.py`, `formadores_do_setor_options`). Um Coordenador **nao aparece na propria lista**, nao consegue se auto-selecionar nem omitir o campo — logo todo POST dele cai no ramo de delegacao e recebe **403**. O comentario de `v2/frontend/src/api/deslocamentos.ts` (`createDeslocamento`) ("Backend força `usuario=request.user`") so vale quando o campo e omitido, o que a UI impede.
- **Auditoria** (revisão de 21/12/2026; `_detalhes_do_deslocamento` em `views_deslocamento.py`): criar, editar e apagar (este antes de deletar, no mesmo `atomic`) gravam `AuditLog` com as MESMAS chaves (ids, datas, municípios e o meio de transporte; criar e apagar levam também `observacao`, abaixo): `deslocamento_id`, `usuario_id` (nome historico, alias de `target_user_id`), `target_user_id` (a pessoa do registro; na edicao, depois de salvar), `origem`, `destino`, `start_date`, `end_date`, `meio_transporte`, `delegated`, `ip_address` e `user_agent` (truncado em 200). Quem agiu e o `usuario` do proprio `AuditLog`. `delegated` e verdadeiro quando quem agiu nao e a pessoa do registro (na edicao, antes e depois da troca). **O UPDATE so grava se houver mudanca** e acrescenta o diff: `changed_fields`, `prev_values` e `new_values`, com `usuario` (o id de ANTES e o de DEPOIS: passar o registro de uma pessoa para outra e uma edicao como as outras e deixa rastro, sozinha ou junto de outro campo), `origem`, `destino`, `start_date`, `end_date`, `meio_transporte` (`""` quando vazio) e `observacao` (o texto, como sempre foi, so quando ela muda). **A observacao segue como era** (decisao de Matheus, 21/12/2026, "manter o texto como era"): o CREATE e o DELETE gravam o texto digitado em `observacao`; o UPDATE nao a leva no topo, so no diff. Nenhum nome, e-mail, login ou CPF de ninguem: de pessoa so o id. Antes de 21/12/2026 o UPDATE nao guardava a troca de `usuario` nem o meio de transporte e so o CREATE tinha `delegated`; os registros ja gravados ficam como estao.
- **Virada de ano (PR 3, desligada)** — `DeslocamentoViewSet.get_queryset` soma, depois do escopo do papel, o `q_visivel_vigente(user, "start_date", "end_date", com_hora=False)` (AND: só tira, nunca dá alcance; data simples, sem fuso; desde 28/12/2026, opção B de Matheus, a regra é a do que ainda VALE: visível enquanto o fim for do primeiro ano visível em diante, e o início de 01/01 do primeiro ano visível em diante também vale; a licença que começou no histórico e segue no corrente continua visível e encurtável). Quem não é do histórico (só o superusuário e o DAT são, com a chave de reserva ligada) não vê o deslocamento de histórico: o detalhe, a edição e a exclusão dão o **mesmo 404** de um id que não existe, e criar ou levar a janela inteira para o histórico (terminar antes do primeiro ano visível) é recusado (400 `historico_so_o_dat_grava`, campo `start_date`; `services/agenda_historico.py`, `exigir_janela_gravavel`). As linhas da trilha de auditoria (criar, editar e apagar) de deslocamento de histórico somem para quem não é do histórico (`services/trilha_agenda.py`); a Grade só marca o que quem pede vê. O import (`SuperuserOnly`) escreve como hoje. Desligada, nada muda. Ver [virada-de-ano.spec.md](virada-de-ano.spec.md).
- **CP**: roda apenas em Docker (CP-01); idioma RBAC e `permission_classes=[HasPerm("...")]` (CP — grupos diretos banidos por `scripts/rbac_lint.py`).
- **Codigos de grade** (precedencia `X > D1 > 2 > E > T/P > D`): `D` = deslocamento sem evento/bloqueio; `D1` = evento + deslocamento sem bloqueio. Definidos em `monthly_grid_service.py`.

## API / Interface

CRUD (router DRF, basename `deslocamento`):

- `GET /api/deslocamentos/` — lista paginada (50/pagina; `page_size_query_param="page_size"` **esta definido** em `views_deslocamento.py` (`DeslocamentoPagination`), com `max_page_size=100`, entao `?page_size=N` e respeitado), ordenada por `-start_date`.
- `GET /api/deslocamentos/{id}/`, `POST /api/deslocamentos/`, `PUT/PATCH /api/deslocamentos/{id}/`, `DELETE /api/deslocamentos/{id}/`.
- **Permissao do ViewSet**: `[IsAuthenticated]` no nivel de classe, **mas a escrita nao e livre**: `perform_create`/`perform_update`/`perform_destroy` aplicam o gate owner-or-delegate descrito em §Contratos. Nao ha `HasPerm` de classe porque a leitura e controlada por *visibilidade* (queryset).
- **Filtros** (query params, aplicados manualmente em `get_queryset`): `usuario_id` (exato), `data_inicio` (`start_date >=`), `data_fim` (`end_date <=`), `origem` (`icontains`), `destino` (`icontains`). **Nao ha `FilterSet`/`filterset_fields` declarado** — `DjangoFilterBackend` esta em `filter_backends` mas o filtro real e o codigo manual; `OrderingFilter` cobre `start_date|end_date|origem|destino`.

Import em massa:

- `POST /api/deslocamentos/import/` — `ImportDeslocamentosView`. Permissao `[IsAuthenticated, SuperuserOnly]` (so superusuario; ver [imports.spec](./imports.spec.md)). Query `dry_run=true|false` (default `true`). Body multipart `file` (CSV/XLSX). Validacao de upload (tamanho/MIME/magic bytes) e temp-file sanitizado (path-injection mitigado). Retorna `{stats:{created,updated,unchanged,skipped}, pendencias:{usuarios,dates,outros}, dry_run, file}`. Colunas aceitas com headers flexiveis (`usuario|email|nome`, `origem`, `destino`, `data_inicio`, `data_fim`, `observacao`); datas parseadas em ISO, `dd/mm/yyyy` e serial Excel.

Schema detalhado/exemplos: ver `API_REFERENCE` quando disponivel.

## Fluxos principais

**Lancamento manual (UI dedicada)**: operador abre `DeslocamentosPage`, filtra por usuario/datas/origem/destino, cria/edita via modal -> `POST`/`PUT` -> serializer valida (datas, origem!=destino) -> `perform_create/update` aplica o gate owner-or-delegate, grava registro + `AuditLog`. `external_hash` so e setado pelo import (CRUD manual deixa null). Desde o PR 8 o campo "Formador" so aparece para quem delega e e opcional; a Gerente, a Coordenadora e o Apoio registram a propria viagem e a dos formadores e coordenadores da gerencia deles (P16, ampliada em 21/12/2026) — ver §Contratos. O aviso de sucesso diz o nome da pessoa. A ajuda dos dois campos e uma so (`aria-describedby`) e descreve a ESCOLHA: sem escolha, "deixe em branco para registrar o seu proprio deslocamento"; com escolha, "sera em nome de <nome>; para voltar a sua agenda, limpe o campo <campo>". Na edicao o campo que traz a pessoa do registro nao tem como limpar (limpar mandava o PUT sem `usuario`, o servidor mantinha a pessoa e a tela dizia sucesso sem nome): a ajuda diz em nome de quem esta e que, para passar a outra pessoa, e so escolhe-la. Depois de salvar ou excluir a lista recarrega com os filtros de AGORA.

**Import em massa (caminho feliz)**: o superusuario envia planilha -> `dry_run=true` retorna `stats`/`pendencias` para revisao -> apos validacao, `dry_run=false` persiste create-only (atualiza so `observacao`). Idempotente por `external_hash`.

**Erros relevantes do import**: usuario nao resolvido (email>nome) -> `skipped.usuario` + `pendencias.usuarios`; origem/destino ausentes -> `skipped.other`; data invalida ou `data_fim < data_inicio` -> `skipped.dates`; qualquer excecao de linha e isolada por savepoint e some em `pendencias.outros` (o lote continua).

**Reflexo na disponibilidade**: a grade mensal carrega os deslocamentos do mes, distribui por dia/pessoa e aplica precedencia, emitindo `D`/`D1`. Nao bloqueia agendamento por si so — e sinalizacao visual.

## Decisoes relacionadas (ADRs)

- Idempotencia de import via SHA1 — ADR-012 (hashing `apps/core/imports/hashing.py`), reutilizada por `_compute_external_hash`.
- Scope C2 de Deslocamentos (Coord/Apoio/DAT scoped via `EquipeGerencia`, Controle/Gerente full) — decisao de stakeholder 2026-04-27, documentada em [`rbac_authorization_matrix.md`](../../rbac_authorization_matrix.md) (§3) e PR #1250. Desde as permissoes por lotacao (PR 8 a PR 12, 10/2026) o "full" e de quem tem `view_all_availability` pelos pacotes `CONTROLE` e `ADMIN_OPERACIONAL` (Controle e DAT, este agora full); a gerente comum deixou de ser full e ve so as gerencias em que tem papel (ver Leitura acima).
- Centralizacao DAT-only do import (`HasPerm("import_spreadsheet")`) — PR-A1 DAT-Imports (2026-04-29); substituida em 02/10/2026 por `SuperuserOnly` (importacao pela tela so do superusuario, decisao do dono).

## Testes que cobrem

- [`apps/core/tests/test_deslocamento_api.py`](../../../backend/apps/core/tests/test_deslocamento_api.py) — CRUD, filtros, validacoes (datas, origem!=destino), AuditLog.
- [`apps/core/tests/test_deslocamento_rbac.py`](../../../backend/apps/core/tests/test_deslocamento_rbac.py) — scope de leitura (Coord/Apoio/Gerente veem a gerencia onde tem o papel; Controle/DAT full). P9-1 em `test_rbac_escopo_por_papel.py`.
- [`apps/core/tests/test_deslocamento_idor_1454.py`](../../../backend/apps/core/tests/test_deslocamento_idor_1454.py) — gate owner-or-delegate no create/update/destroy (#1454).
- [`apps/core/tests/test_rbac_papel_da_poder.py`](../../../backend/apps/core/tests/test_rbac_papel_da_poder.py) — P16 (PR 8): GERENTE, COORDENADORA e APOIO (este desde 21/12/2026) registram, editam e excluem o deslocamento do formador da gerencia (AuditLog `delegated=True`); outra gerencia, alvo Gerente/Apoio/Equipe e reatribuicao para fora dao 403; o seletor `alvos`.
- [`apps/core/tests/test_deslocamento_delegacao_por_papel.py`](../../../backend/apps/core/tests/test_deslocamento_delegacao_por_papel.py) — decisao de 21/12/2026: os 3 papeis x alvo Formador/Coordenador (criar, editar, apagar, passar o registro); 14 alvos recusados com a mesma resposta (id inexistente, conta inativa, vinculo vencido/futuro/desligado, gerencia inativa, outra gerencia, Gerente/Apoio/Equipe); ator com papel vencido, futuro, desligado ou de gerencia inativa nao delega; Formador comum leva 403 ate para id inventado; `alvos?papel=`; Controle, DAT e superusuario.
- [`apps/core/tests/test_deslocamento_delegacao_alcance.py`](../../../backend/apps/core/tests/test_deslocamento_delegacao_alcance.py) — revisao de 21/12/2026: Equipe e Formador nao delegam; vigencia pelo dia de Fortaleza (`timezone.now` as 01:30 UTC) dos dois lados; vinculo vencido, futuro ou desligado na gerencia do alvo (ou de quem age) e vigente em OUTRA; seletor global por igualdade (sem gerencia inativa, conta inativa nem fora de vigencia); medicao do que o save acrescenta (6 pares de papeis mudam, todos na mesma gerencia); a pessoa com dois papeis na mesma gerencia.
- [`apps/core/tests/test_deslocamento_rastro_da_delegacao.py`](../../../backend/apps/core/tests/test_deslocamento_rastro_da_delegacao.py) — o rastro: mesmas chaves nos tres registros, `delegated`, a troca de pessoa com o id de antes e o de depois, o meio de transporte no diff, a observacao como era (criar e apagar; no diff da edicao) e nada de nome, e-mail, login nem CPF.
- [`DeslocamentosPage.estadoDaEscolha.test.tsx`](../../../frontend/src/pages/Deslocamentos/__tests__/DeslocamentosPage.estadoDaEscolha.test.tsx) — a ajuda descreve a escolha; a edicao nao limpa a pessoa do registro; a recarga depois de criar usa os filtros de agora.
- [`DeslocamentosPage.coordenador.test.tsx`](../../../frontend/src/pages/Deslocamentos/__tests__/DeslocamentosPage.coordenador.test.tsx) — seletor Coordenador: so com alvos, exclusivo com o Formador, payload com `usuario` so quando escolhido, aviso com o nome.
- [`apps/core/tests/test_import_deslocamentos.py`](../../../backend/apps/core/tests/test_import_deslocamentos.py) — service + view + gate (DAT recebe 403; superusuario importa) + idempotencia.
- [`apps/core/tests/test_monthly_with_deslocamento.py`](../../../backend/apps/core/tests/test_monthly_with_deslocamento.py) — codigos `D`/`D1` e precedencia na grade.
- [`apps/core/tests/test_rbac_matrix_endpoint_coverage.py`](../../../backend/apps/core/tests/test_rbac_matrix_endpoint_coverage.py) / [`test_rbac_matrix_living.py`](../../../backend/apps/core/tests/test_rbac_matrix_living.py) — `deslocamentos` na matriz viva (`_ALL_AUTH`).

## Pontos de atencao / dividas conhecidas

- **`usuario` com numero infinito no corpo** (pre-existente, revisao de 21/12/2026): `"usuario": 1e999` (JSON valido, vira `inf` no Python) da 500 em `PodeColocarEssaPessoa` (`int()` levanta `OverflowError`, fora do `except`). Capturar la so move o 500 para o serializer (`PrimaryKeyRelatedField` -> `OverflowError` no `IntegerField` do Django): a correcao inteira e um campo de `usuario` que trate o overflow como valor mal formado (400). Fora desta rodada; nao e falha de autorizacao (o 500 vem antes de qualquer acesso).
- **Seletor `alvos?papel=formador` do superusuario**: vem de `formadores_do_setor` (a mesma lista de `/api/options/formadores-do-setor/`), que por contrato traz formadores e coordenadores vigentes, inclusive de gerencia inativa. So o superusuario; Controle e DAT listam so formadores de gerencia ativa. Nao muda o que ele pode registrar (qualquer pessoa).
- **Contrato FE↔BE quebrado no create** (`M09-05`, issue #1621) — **RESOLVIDO no PR 8 das permissoes** (15/10/2026): o campo "Formador" so aparece para quem delega (`GET /api/deslocamentos/alvos/`) e e opcional; sem ele o POST vai sem `usuario`. Historico: ver §Contratos. Os dois lados ja fecham: o backend aceita o registro da propria viagem (`usuario` omitido ou igual ao `request.user`, `DeslocamentoViewSet.perform_create`) e a UI nao exige mais "Formador". O `pode_editar` por linha e o docstring de `api/deslocamentos.ts` foram resolvidos no G07 (05/11/2026; ver §Contratos). O Formador sem a tela segue a decisao do dono de 02/10/2026 (o gestor registra o deslocamento dos formadores da propria gerencia; Controle e DAT para qualquer pessoa), e `access_travel` ja reflete isso. #1621 fechada em 01/12/2026.
- **Filtros Origem/Destino inutilizaveis na UI** (`M09-06`, issue #1622, épico #1668) — **RESOLVIDO (#1622)** (PRs #1731/#1737/#1753). O defeito era de frontend: o early-return `if (loading) return <div>Carregando...</div>` em `DeslocamentosPage` remontava a arvore inteira (filtros inclusive) a cada tecla, os `<Input>` eram nao-controlados (voltavam vazios e sem foco) e nao havia debounce (1 request por tecla). Hoje os inputs sao **controlados** (`value={filters.origem ?? ''}` / `value={filters.destino ?? ''}`), o fetch tem **debounce de 350 ms**, o loading foi separado em `pageLoading` (pagina, cobre so a carga inicial no early-return) e `tableLoading` (so a tabela), e as respostas obsoletas sao descartadas por `seqRef` (latest-wins) + `AbortController`.
- **Paginacao**: o backend respeita `?page_size` (`views_deslocamento.py`, `DeslocamentoPagination`); a `DeslocamentosPage` fixa `pageSize: 50` e nunca envia o parametro, sem `showSizeChanger`. O achado `M18-06` (épico #1653) e de frontend neste modulo.
- **GAP de documentacao (resolvido)**: este modulo nao tinha spec/doc canonico ate 2026-06-19. Confirmar dono de produto da regra de negocio de viagem.
- **RD-04 entre eventos do mesmo lote** (28/10/2026): no `POST /api/solicitacoes/lote/`, o buffer tambem vale entre os eventos criados juntos, mesmo pendentes (parametro `lote` do motor, [availability.spec](availability.spec.md)). Continua sem ler o modelo `Deslocamento`.
- **RD-04 vs Deslocamento**: facil confundir. RD-04 (buffer entre municipios) le municipios de *eventos*, **nao** o modelo `Deslocamento`. Nao assumir que cadastrar um deslocamento gera buffer no motor de conflitos — hoje **nao gera**. Avaliar se essa desconexao e intencional ou divida.
- **`DjangoFilterBackend` decorativo**: esta em `filter_backends` mas sem `filterset_class`/`filterset_fields`; o filtro efetivo e manual em `get_queryset`. Remover o backend ocioso ou migrar para `FilterSet` (alinhar com a convencao do resto do app; cuidado com sufixo `_id` — ver memoria de FilterSet naming).
- **`external_hash` nulo no CRUD manual**: registros criados pela UI nao tem hash; um import posterior com os mesmos campos-chave criaria uma 2a linha (hash so e calculado no import). Possivel duplicacao cruzada UI x import.
- **`origem`/`destino` sao texto livre** (CharField, nao FK `Municipio`) — sem normalizacao canonica de nomes de municipio; risca consistencia com o resto do dominio.
- **Import e sincrono** (nao usa ImportJob/Celery do ASQ-005); planilhas grandes ocupam o request. Avaliar migracao para import assincrono.
