---
title: Clientes de API (Fetch)
status: canonical
last_verified: 2026-12-07
sources_of_truth:
  - v2/frontend/src/api/config.ts
  - v2/frontend/src/api/auth.ts
  - v2/frontend/src/api/me.ts
  - v2/frontend/src/api/lookup.ts
  - v2/frontend/src/api/ops.ts
  - v2/frontend/src/api/solicitacoes.ts
  - v2/frontend/src/api/availability.ts
  - v2/frontend/src/api/adminDAT.ts
  - v2/frontend/src/api/datModule.ts
  - v2/frontend/src/api/deslocamentos.ts
  - v2/frontend/src/api/gcal.ts
  - v2/frontend/src/constants/timing.ts
  - v2/frontend/package.json
  - v2/frontend/src/api/__tests__/config.test.ts
  - v2/frontend/src/pages/__tests__/NoRawFetchInPages.test.ts
  - docs/architecture/project-decisions/ADR-013-axios-pinning-fetch-migration.md
owner: frontend
supersedes:
  - docs/architecture/project-decisions/ADR-013-axios-pinning-fetch-migration.md
related:
  - v2/docs/API_REFERENCE.md
  - v2/docs/specs/backend/rbac.spec.md
---

# Clientes de API (Fetch)

## Proposito

A camada `src/api/` concentra todo o acesso HTTP do frontend ao backend DRF. **A migracao axios -> Fetch API nativa esta concluida**: `axios` nao aparece em `v2/frontend/package.json` (nem em `dependencies` nem em `devDependencies`) e o unico residuo no codigo sao dois comentarios de teste legado (`hooks/__tests__/useGoogleIntegration.test.ts` e `useSessionMonitor.test.ts`, Epic #1039). Todos os clientes consomem um wrapper unico (`config.ts`) construido sobre `fetch()`, eliminando risco de supply chain e ~40KB de bundle (ver ADR-013).

`src/api/` tem hoje **18 arquivos** (fora os testes): o wrapper `config.ts`, o helper `unwrapList.ts` (nao e cliente) e **16 clientes tematicos** (auth, me, lookup, solicitacoes, availability, deslocamentos, ops/Controle, adminDAT, datModule, gcal, dashboard, stats, teamMetrics, systemConfig, acoesNotificacao, feedback). Eles expoem funcoes tipadas que retornam `Promise<T>` e delegam o transporte, CSRF e tratamento de erro ao `config.ts`. Nenhum componente de `src/pages/` deve chamar `fetch()` diretamente — isso e travado por um teste sentinela (ver "Testes que cobrem"); a regra de ouro e uma funcao de cliente por endpoint.

## Fonte de verdade no codigo

- **Wrapper central**: [`v2/frontend/src/api/config.ts`](../../../frontend/src/api/config.ts) — `API_BASE`, `fetchAPI`, `fetchBlob`, `fetchWithErrorMapping`, `buildUrl` e helpers de CSRF (`getCsrfToken`, `ensureCsrfToken`, `clearCsrfCache`, `initCsrfToken`).
- **Clientes tematicos** (todos importam `./config`): [`auth.ts`](../../../frontend/src/api/auth.ts), [`me.ts`](../../../frontend/src/api/me.ts), [`lookup.ts`](../../../frontend/src/api/lookup.ts), [`solicitacoes.ts`](../../../frontend/src/api/solicitacoes.ts), [`availability.ts`](../../../frontend/src/api/availability.ts), [`deslocamentos.ts`](../../../frontend/src/api/deslocamentos.ts), [`ops.ts`](../../../frontend/src/api/ops.ts), [`adminDAT.ts`](../../../frontend/src/api/adminDAT.ts), [`datModule.ts`](../../../frontend/src/api/datModule.ts), [`gcal.ts`](../../../frontend/src/api/gcal.ts), e ainda `dashboard.ts`, `stats.ts`, `teamMetrics.ts`, `systemConfig.ts`, `acoesNotificacao.ts`.
- **Base URL**: `export const API_BASE = import.meta.env.VITE_API_URL || '/api'` — o default `/api` (same-origin) e o caminho canonico oficial (ver `API_REFERENCE.md`).
- **TTL do cache CSRF**: [`v2/frontend/src/constants/timing.ts`](../../../frontend/src/constants/timing.ts) — `TIMING.CSRF_TOKEN_TTL_MS = 30 min`.

## Contratos e invariantes

- **Base path canonico `/api/`**: clientes passam paths relativos sem o prefixo (ex.: `'/me/events/'`); `fetchAPI`/`fetchBlob` prefixam `API_BASE`. URLs absolutas (`http...`) sao passadas inalteradas. **Proibido** usar o alias deprecated `/api/v1/` em codigo novo (CI bloqueia, #796/#797).
- **Sessao via cookie**: toda chamada usa `credentials: 'include'`. Auth e por sessao Django (nao token Bearer).
- **CSRF obrigatorio em mutacoes**: para `POST/PUT/PATCH/DELETE`, `fetchAPI` injeta header `X-CSRFToken` via `ensureCsrfToken()`. Se nao houver token, lanca `Error('CSRF token ausente...')` antes de enviar. Falha de rede ao buscar o token **nao** vira esse erro: sobe como "sem conexao" (abaixo).
- **Sem conexao** (`SEM_CONEXAO`, auditoria UX 30/09, rodada 3): o fetch rejeitado (`TypeError: Failed to fetch`) e a resposta `503` com `error.code: OFFLINE` que o service worker (`public/sw.js`) devolve no lugar dele viram `TypeError('Sem conexão com o servidor.')`, em `fetchAPI`, no `GET /api/csrf/` e, desde a rodada 4, no upload das importações (`postMultipart`, `api/ops.ts`) e no download dos exports (`fetchBlob`). Todos passam por `fetchNaRede` (`config.ts`), que também dispara o evento `SERVIDOR_RESPONDEU` em `window` a cada resposta com status < 500, menos a que diz que não há sessão (401, ou 403 com `code: NOT_AUTHENTICATED`; rodada 5): o Django renova a sessão em todo request que atende, a resposta sem sessão não renovou nada, e o monitor de sessão conta a inatividade dali e a repassa às outras abas pelo `localStorage` (ver `pages.spec.md`, "Sessão"). Antes, sem rede, "Continuar logado" dizia "CSRF token ausente. Faça login novamente." e os avisos de carga mostravam "Failed to fetch" ou "Erro 503". `AbortError` passa como veio; um 503 do proprio servidor mantem a mensagem dele.
- **Estrategia de obtencao do CSRF** (`ensureCsrfToken`): (1) le cookie `csrftoken`; (2) usa cache em memoria se valido (TTL 30 min, Issue #258); (3) busca fresco em `GET /api/csrf/` (Issue #135, suporta `CSRF_COOKIE_HTTPONLY=True` retornando o token no body).
- **Retry idempotente de CSRF (1x)**: em `403` cujo body contem `"CSRF"`, limpa o cache e retenta uma unica vez com `forceRefresh` (flag `isRetry` impede loop). Quando o servidor diz que nao ha sessao (abaixo), invalida o cache CSRF.
- **Sem sessao emite o evento global `auth:expired`** (`config.ts`, Issue #1376): `fetchAPI` faz `window.dispatchEvent(new Event('auth:expired'))` em `401` e no `403` com `code: NOT_AUTHENTICATED` — o backend so usa `SessionAuthentication`, que nao manda `WWW-Authenticate`, entao o DRF responde 403 sem sessao. O `403` de falta de permissao (`code: PERMISSION_DENIED`) nao emite. O tratamento e unico e vive em `conferirSessao` (`App.tsx`, que tambem atende o evento `storage` do "Sair" de outra aba), que so age se ja havia sessao (`userRef.current`) — o guard evita loop no load inicial e em rota publica — e confere com o servidor (`GET /api/me/`) antes de levar ao login (auditoria UX 30/09, rodada 2). Telas nao devem tratar sessao expirada isoladamente.
- **Troca de senha obrigatoria emite `auth:troca-de-senha`** (`TROCA_DE_SENHA_OBRIGATORIA`, `config.ts`): no `403` com `code: PASSWORD_CHANGE_REQUIRED` o `fetchAPI` dispara esse evento em `window` e **nao** o `auth:expired` (a sessao esta viva). O `App.tsx` ouve e recarrega o usuario, que cai na tela "Defina sua senha" (ver [pages.spec](./pages.spec.md)).
- **Limite de tentativas (`429`)**: o erro de `fetchAPI` leva `.retryAfter` (segundos do cabecalho `Retry-After`; `undefined` se faltar ou nao for numero positivo). O `429` do `GET /api/csrf/` (limite de pedidos anonimos por rede, que toda carga de pagina antes do login consome) nao vira mais "CSRF token ausente": `fetchFreshCsrfToken` lanca erro com `.status = 429` e `.retryAfter`, que sobe pelo `fetchAPI` da mutacao. Tipo do erro: `ErroHttp` (`config.ts`).
- **Rotacao no login/logout**: `login()` e `logout()` chamam `clearCsrfCache()` porque o Django rotaciona o CSRF token apos login.
- **Forma do erro**: em `!response.ok`, lanca `Error` enriquecido com `.status`, `.retryAfter` (so quando ha `Retry-After`) e `.response = { status, data }`. A mensagem vem de `error.detail || error.message`. `401/403` sao logados em nivel debug (esperados em load inicial), demais erros em `error`. No `429`, as telas com polling usam `.retryAfter` (o DRF manda o cabecalho; o nginx nao) para pausar a atualizacao automatica (`utils/retryAfter.ts`).
- **204 / corpo vazio**: `fetchAPI` retorna `undefined` (nunca chama `response.json()` em `204` ou `content-length: 0`) — contrato esperado por DELETEs.
- **Construcao de query**: `buildUrl(path, params)` omite valores `null`/`undefined`/`''` e escolhe separador `?`/`&` automaticamente.

## API / Interface

Wrapper publico exportado por `config.ts`:

| Funcao | Uso |
|---|---|
| `fetchAPI<T>(url, options?, isRetry?)` | Transporte JSON padrao (GET/POST/...). Retorna `T` ou `undefined` em 204. |
| `fetchBlob(url, options?)` | Downloads binarios (CSV/Excel export). Injeta CSRF em mutacoes; sem parse JSON. Falha com "Não foi possível exportar o arquivo (erro N)." |
| `fetchWithErrorMapping<T>(url, options?, errorMap)` | O `detail` do servidor vence; o mapa por status só cobre a resposta sem mensagem (corpo vazio ou que não é JSON), e o erro do mapa mantém `status` e `response`. No módulo DAT (`DAT_ERROR_MAP`): 403 "Você não tem permissão para esta ação." e 404 "Registro não encontrado." (sem nomear setor). |
| `buildUrl(path, params?)` | Monta querystring filtrando valores vazios. |
| `ensureCsrfToken(forceRefresh?)` / `getCsrfToken()` / `clearCsrfCache()` / `initCsrfToken()` | Ciclo de vida do token CSRF. |

`API_BASE` e configuravel por `VITE_API_URL` (default `/api`). Os endpoints concretos consumidos por cada cliente estao em [`v2/docs/API_REFERENCE.md`](../../API_REFERENCE.md). `initCsrfToken()` roda automaticamente no import do modulo, exceto sob Vitest.

- **`getGerencias({ ativo? })`** (`availability.ts`, PR A de 2026-09-29): `{ ativo: true }` pede `/gerencias/?ativo=true` — e o que as listas de escolha usam (Grade Mensal, PreAgenda), para gerencia inativa nao aparecer. Sem filtro traz todas: a tela de Gerencias (`adminDAT.listGerencias`) precisa das inativas para reativar. O rotulo exibido e `rotulo` (`nome_exibicao` ou `nome_setor`), nunca `nome`.
- **`listarEventosAnteriores({ municipioId, projetoId, projeto2Id })`** (`solicitacoes.ts`, 17/12/2026): `GET /solicitacoes/eventos-anteriores/`; devolve `{ eventos: EventoAnterior[], tem_mais }`. Só leitura; a lista vazia vale também para projeto fora do alcance da pessoa. Quem usa: `EventosAnterioresModal` ("Carregar de um evento que já aconteceu", Nova Solicitação).
- **`createSolicitacoesEmLote(eventos)`** (`solicitacoes.ts`, PR 5 de 2026-10-28): `POST /solicitacoes/lote/` com `{ eventos: [...] }` (1 a 10, o payload do POST de 1 evento em cada item); devolve `{ eventos: [{ indice, id, status }] }` e publica `solicitacoes` (`created`) e `availability` (`changed`) no `syncChannel` uma vez por envio, não uma por evento. Tudo ou nada: o 400 `lote_invalido` sobe pelo erro de sempre do `fetchAPI` (`.response.data.errors.itens[]`, tipo `ErroDoEventoNoLote`), com `blocked_participants` **no topo do item** (formato do batch-approve; no POST de 1 evento ele vinha dentro de `errors`, então o parser antigo não serve). É o único caminho da Nova Solicitação, também com 1 evento; `createSolicitacao` (POST de 1 evento) saiu do cliente por ficar sem uso. O endpoint `POST /api/solicitacoes/` continua no servidor ([`solicitacao-approval.spec.md`](../backend/solicitacao-approval.spec.md)). Choque de horário que só avisa (RD-01, 07/12/2026): `createSolicitacoesEmLote`, `updateSolicitacao`, `approveSolicitacao` e `approveSolicitacoesBatch` aceitam por último `confirmarAlertas: string[]`, que vai como `confirmar_alertas` só quando não está vazia.
- **`ops.ts` sem compras (G29, 06/11/2026)**: saíram `importCompras` (`POST /controle/import-compras/`), `listCompras` (`GET /controle/compras/`) e os tipos `Compra` e `ComprasFilters`, que só serviam à lista antiga de compras (`Compra`), fora de uso; as rotas respondem 404 ([`imports.spec.md`](../backend/imports.spec.md)). `ops.ts` ficou só com os uploads (`import*`) e o `normalizeImportResponse`. Em 07/11/2026 (#1628) saiu também `importEventos` (`POST /solicitacoes/import/`), com a importação de eventos pela tela. A lista de compras é a de `datModule.ts` (`listCompras`, `/dat/compras-materiais/`).
- **`getUserPolicies(id)`** (`adminDAT.ts`, ensaio r3 de 2026-10-28): `GET /usuarios-admin/{id}/policies/`, o array de policies públicas de OUTRA pessoa (a mesma regra de `/me/policies/`), para o resumo do perfil de acesso no form de Usuários; erro 403/404 sai pelo `ADMIN_ERROR_MAP` como os demais clientes de Usuários.

## Fluxos principais

1. **GET (leitura, ex. lookup/me)**: cliente monta path com `buildUrl` -> `fetchAPI` prefixa `API_BASE`, envia com `credentials: 'include'` (sem CSRF) -> `response.json()` tipado. Erro 401/403 -> `Error` com `.status`, logado em debug.
2. **Mutacao (POST/PUT/PATCH/DELETE)**: `fetchAPI` chama `ensureCsrfToken()` -> injeta `X-CSRFToken` -> envia. Se backend responder `403 + "CSRF"`: limpa cache, busca token fresco e retenta 1x; se ainda falhar, propaga `Error`.
3. **Login**: `auth.login()` -> `POST /auth/login/` -> sucesso -> `clearCsrfCache()` (Django rotacionou o token) de forma que a proxima mutacao busca token novo.
4. **Bootstrap**: no carregamento do app, `initCsrfToken()` pre-aquece o token para evitar race no primeiro submit.
5. **Regra da compra nas listas (14/10/2026)**: `lookupProjetos(q, params)` aceita `{ com_compra }` sem mudar a assinatura de `q` (o `ComboBox` chama só com `q`); `lookupMunicipiosWithFilters({ q, com_compra, projeto_id, marcar_sem_compra, municipio_id })`: `projeto_id` sozinho já filtra pelo par; com `marcar_sem_compra` + `projeto_id` (pedido do dono, 03/11/2026; Nova Solicitação e edição) a lista não é filtrada, mesmo com `com_compra`: traz também os municípios sem compra, com compra primeiro, e cada item leva `sem_compra` (o evento ali vai para aprovação) e `projeto_em_espera`; `municipio_id` devolve só esse município (a edição reconfere o par ao trocar o projeto). Combo (#2036): `projeto_2_id`, junto de `projeto_id`, pede compra para os dois; `lookupProjetos(q, { mesmo_grupo_de })` (um id) lista só o parceiro do combo daquele projeto, da mesma gerência e do mesmo fluxo; lista vazia quando ele não tem combo (VIR-17 F, 02/12/2026; é o campo Combo da edição). `lookupProjetos(q, { para_criacao: true })` é o campo Projeto da Nova Solicitação (14/12/2026): cada combo que a pessoa pode escolher vem como `{ id: "a+b", label: "A + B", kind: "combo", projetos: [a, b] }`, no começo, e os cadastros antigos que juntavam os dois num só não vêm. O servidor aceita também `projeto_3_id` (compra para os três, VIR-17 B), que o cliente não manda: a tela não tem 3º projeto. Comportamento das telas: [`pages.spec.md`](pages.spec.md); `getProjetosOptions({ excludeKits, comCompra })` monta `/options/projetos/` com `buildUrl`. O servidor isenta quem é isento.
   Tela "Todos os Eventos" (22/12/2026): `lookupProjetos(q, { incluir_inativos: true })` e `lookupUsuarios(q, role, projetoId, { incluirInativos: true })` trazem também o projeto inativo e a pessoa desligada, marcados no rótulo; só valem para quem administra cadastros (DAT) e superusuário, e o servidor ignora nos demais. Sem o parâmetro nada muda.
6. **Tipo de evento de formação (CON-09, 23/11/2026)**: `lookupTiposEvento(q)` devolve em cada item `de_formacao`, a marca do servidor de que o tipo pede o "Nº da formação" (regra em RF02 de [requisitos-funcionais](../domain/requisitos-funcionais.spec.md)); a tela não compara nome de tipo.
7. **Download de arquivo**: `fetchBlob('/dat/registros/export/')` (`datModule.ts`; `me.ts` usa `/me/export/`) retorna `Blob`; o caller cria `URL.createObjectURL`. Falha lanca `Error('Export failed: HTTP <status>')`; sem rede, `TypeError('Sem conexão com o servidor.')`.

## Decisoes relacionadas (ADRs)

- [ADR-013 — Pin Axios + migracao para Fetch API](../../../../docs/architecture/project-decisions/ADR-013-axios-pinning-fetch-migration.md) (axios comprometido em 2026-03-31; CVE-2025-27152; issue #782). **Status: migracao concluida** — esta spec passa a ser o indice vivo do tema.
- Base path `/api/` canonico e corte do `/api/v1/`: `API_REFERENCE.md` (#796/#797).

## Testes que cobrem

- [`v2/frontend/src/api/__tests__/config.test.ts`](../../../frontend/src/api/__tests__/config.test.ts) — `getCsrfToken`, `clearCsrfCache`, `buildUrl`, `fetchAPI` (com MSW). Nota: cookie de teste usa `; Secure` porque jsdom roda em HTTPS (memoria vitest+jsdom Secure cookies).
- [`v2/frontend/src/pages/__tests__/NoRawFetchInPages.test.ts`](../../../frontend/src/pages/__tests__/NoRawFetchInPages.test.ts) — **sentinela #1453**: varre `src/pages/` e falha se alguma pagina chamar `fetch(` cru (mutacao sem `X-CSRFToken` => `403` em producao). Tem um segundo teste que garante que o walk enxerga >20 arquivos, para nao dar falso-verde se a estrutura de pastas mudar. Clientes em `src/api/` estao fora do escopo por serem onde `fetchAPI` e implementado.
- Testes por cliente: `availability.test.ts`, `lookup.test.ts`, `gcal.test.ts`, `adminDAT.test.ts`, `datModule.test.ts`, `systemConfig.test.ts`, `dashboard.test.ts`, `teamMetrics.test.ts`, `ops.normalizeImportResponse.test.ts`, `deslocamentos.test.ts` (todos em `v2/frontend/src/api/__tests__/`).
- Mocks de rede via MSW (`src/test/mocks/`), sem servidor real.

## Pontos de atencao / dividas conhecidas

- **Sem instancia central legada**: nao existe `src/api.ts` nem `httpClient.ts`; o plano do ADR-013 foi simplificado para um unico `config.ts`. Citar `config.ts` como wrapper, nao `httpClient.ts`.
- **Residuo historico de axios**: somente comentarios em `src/hooks/__tests__/useGoogleIntegration.test.ts` e `useSessionMonitor.test.ts`. Nenhum import real de axios — nao reintroduzir.
- **Retry CSRF detecta por string**: o gatilho do retry e `errorBody.includes('CSRF')`; mudanca na mensagem do Django pode quebrar o retry silenciosamente.
- **`fetchBlob` engole detalhe do erro**: lanca mensagem generica `HTTP <status>` sem parsear o body — pior UX que `fetchAPI` para exports que falham com 400 detalhado.
- **CSRF stale residual**: o TTL de 30 min cobre a maioria dos casos, mas o cookie tem prioridade sobre o cache; se o cookie ficar stale (sem HttpOnly) o retry-1x e a unica rede de seguranca.
