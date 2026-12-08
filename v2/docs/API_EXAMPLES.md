# API Examples - Aprender Sistema v2

**Ultima verificacao contra o codigo**: 2026-10-30

Exemplos práticos de uso da API para desenvolvedores.
Contrato completo em [API_REFERENCE.md](API_REFERENCE.md); inventario executavel
de rotas em `/api/schema/`.

## Autenticacao

### 1. Obter CSRF Token

```bash
# Obter token CSRF necessario para requests POST/PUT/DELETE
curl -s http://localhost:8000/api/csrf/ | jq
```

**Resposta:**
```json
{
  "csrfToken": "abc123..."
}
```

### 2. Login

```bash
CSRF=$(curl -s http://localhost:8000/api/csrf/ | jq -r '.csrfToken')

curl -X POST http://localhost:8000/api/auth/login/ \
  -H "Content-Type: application/json" \
  -H "X-CSRFToken: $CSRF" \
  -c cookies.txt \
  -d '{
    "username": "<CPF, só dígitos>",
    "password": "<senha>"
  }'
```

O `username` do sistema e o **CPF** (somente digitos).

**Resposta (`login`, `views_auth.py`):**
```json
{
  "id": 1,
  "username": "11144477735",
  "email": "admin@example.com",
  "name": "Maria Silva",
  "first_name": "Maria",
  "last_name": "Silva",
  "is_superuser": true,
  "is_staff": true,
  "groups": ["DAT", "Coordenador"],
  "is_superintendencia": true
}
```

A chave e `groups` (nao `grupos`), e o login **nao** retorna `setores` — a
separacao Setor/Funcao so aparece em `GET /api/me/`.

### 3. Verificar Sessao

```bash
curl -s http://localhost:8000/api/me/ \
  -b cookies.txt | jq
```

---

## Solicitacoes

O modelo `Solicitacao` **nao tem campo `titulo`** (`models/solicitacao.py`).
Um `titulo` enviado no corpo e descartado em silencio pelo `ModelSerializer`.
Campos gravaveis: `municipio`, `projeto`, `tipo_evento`, `tipo`, `encontro`,
`segmento`, `coordenador`, `coordenador_acompanha`, `inicio`, `fim`,
`observacoes`, `local`, `is_online` (`SolicitacaoSerializer`, `serializers/solicitacao.py`).
`usuario` e `status` sao read-only — o backend os define.

Criar exige a capability `create_solicitation` (`SolicitacaoViewSet.get_permissions`, `views_solicitacao.py`).
Na criacao, `coordenador_acompanha` e obrigatorio: sem ele o POST responde 400 nesse campo
(`SolicitacaoSerializer.validate`). `projeto` e `municipio` tambem sao obrigatorios, evento online
inclusive: ausente ou `null` responde 400 no campo (`SolicitacaoSerializer.Meta.extra_kwargs`).

### Criar Solicitacao Presencial

```bash
curl -X POST http://localhost:8000/api/solicitacoes/ \
  -H "Content-Type: application/json" \
  -H "X-CSRFToken: $CSRF" \
  -b cookies.txt \
  -d '{
    "inicio": "2026-01-20T09:00:00-03:00",
    "fim": "2026-01-20T12:00:00-03:00",
    "municipio": 1,
    "projeto": 1,
    "tipo_evento": 1,
    "is_online": false,
    "local": "Sala 101",
    "coordenador_acompanha": false,
    "observacoes": "Formacao Fundamental I"
  }'
```

**Resposta (201)** — relacoes saem como **ID** mais um campo `*_nome`
espelhado, nao como objetos aninhados:
```json
{
  "id": 123,
  "status": "pendente",
  "fluxo": "SUPER",
  "gcal_status": "NONE",
  "inicio": "2026-01-20T09:00:00-03:00",
  "fim": "2026-01-20T12:00:00-03:00",
  "is_online": false,
  "local": "Sala 101",
  "usuario": 1,
  "municipio": 1,
  "municipio_nome": "Fortaleza",
  "projeto": 1,
  "projeto_nome": "Vidas",
  "tipo_evento": 1,
  "tipo_evento_nome": "Formacao",
  "participations": [],
  "meet_link": null
}
```

> **`status` inicial depende do projeto e da compra**: num par municipio+projeto sem compra que o
> libere (quem cria nao e isento da regra da compra), nasce `"pendente"` em qualquer fluxo; fora disso
> `projeto.fluxo == "NAO_SUPER"` nasce `"aprovado"` e o resto nasce `"pendente"`
> (`resolve_initial_status`, `services/solicitacao_create.py`). Leia o `status` da resposta; nao o
> deduza do `fluxo`.

### Criar Solicitacao Online

```bash
curl -X POST http://localhost:8000/api/solicitacoes/ \
  -H "Content-Type: application/json" \
  -H "X-CSRFToken: $CSRF" \
  -b cookies.txt \
  -d '{
    "inicio": "2026-01-20T14:00:00-03:00",
    "fim": "2026-01-20T16:00:00-03:00",
    "municipio": 1,
    "projeto": 2,
    "tipo_evento": 1,
    "is_online": true,
    "coordenador_acompanha": false,
    "observacoes": "Link Meet sera gerado automaticamente"
  }'
```

### Listar Solicitacoes com Filtros

```bash
# Minhas solicitacoes pendentes
curl -s "http://localhost:8000/api/solicitacoes/?mine=true&status=pendente" \
  -b cookies.txt | jq

# Busca textual (SearchFilter)
curl -s "http://localhost:8000/api/solicitacoes/?search=fortaleza" \
  -b cookies.txt | jq

# Busca ampla manual (municipio/projeto/tipo/observacoes/usuario)
curl -s "http://localhost:8000/api/solicitacoes/?q=fortaleza" \
  -b cookies.txt | jq

# Janela de datas + fluxo
curl -s "http://localhost:8000/api/solicitacoes/?date_from=2026-01-01&date_to=2026-01-31&flow=SUPER" \
  -b cookies.txt | jq

# Paginacao: ?page_size e honrado (ate 500) pelo paginador global
# StandardPagination (#1653); default 100 itens. ?page= tambem funciona.
curl -s "http://localhost:8000/api/solicitacoes/?page=2" \
  -b cookies.txt | jq
```

### Aprovar Solicitacao (PA-02)

O metodo e **PATCH**, nao POST (`SolicitacaoViewSet.approve`, `views_solicitacao.py`). POST retorna 405.

```bash
curl -X PATCH http://localhost:8000/api/solicitacoes/123/approve/ \
  -H "Content-Type: application/json" \
  -H "X-CSRFToken: $CSRF" \
  -b cookies.txt \
  -d '{"reason": "Agenda confirmada com o municipio"}'
```

**Resposta (200):**
```json
{
  "detail": "Solicitacao aprovada com sucesso.",
  "solicitacao": { "id": 123, "status": "aprovado", "...": "demais campos do SolicitacaoSerializer" }
}
```

### Reprovar Solicitacao

Tambem **PATCH** (`SolicitacaoViewSet.reject`, `views_solicitacao.py`). A justificativa vai em
`reason` (alias aceito: `justificativa`) — **nao** em `motivo`.

```bash
curl -X PATCH http://localhost:8000/api/solicitacoes/123/reject/ \
  -H "Content-Type: application/json" \
  -H "X-CSRFToken: $CSRF" \
  -b cookies.txt \
  -d '{
    "reason": "Data indisponivel para o formador"
  }'
```

### Aprovar em Lote

```bash
curl -X POST http://localhost:8000/api/solicitacoes/batch-approve/ \
  -H "Content-Type: application/json" \
  -H "X-CSRFToken: $CSRF" \
  -b cookies.txt \
  -d '{
    "ids": [1, 2, 3, 4, 5]
  }'
```

**Resposta (200)** — a chave de cada erro e `detail`, nao `error`
(`_build_batch_status_errors` e `batch_approve_solicitacoes`, `services/solicitacao_approval.py`):
```json
{
  "approved": 3,
  "errors": [
    {"id": 4, "detail": "Status ja e 'aprovado'"},
    {
      "id": 5,
      "code": "availability_conflict",
      "detail": "Nao e possivel aprovar a solicitacao: Fulano de Tal tem outro evento aprovado neste horario.",
      "blocked_participants": [
        {
          "usuario_id": 12,
          "usuario_nome": "Fulano de Tal",
          "conflicts": [
            {"code": "X", "title": "Sobreposicao", "detail": "Conflita com evento aprovado #87 (08:00 05/10–12:00 05/10): ACerta Matemática, Fortaleza-CE.", "ref_id": 87}
          ]
        }
      ]
    }
  ]
}
```

O item de conflito de agenda traz `code: availability_conflict`, o `detail` com a pessoa e o
motivo (os textos reais vem acentuados) e `blocked_participants`, igual ao erro 400 da
aprovacao individual. So X, T, P e D barram; o limite diario (M) nao e mais emitido desde
05/10/2026. O choque de horario que so avisa (C, 07/12/2026) sai como item
`code: alertas_a_confirmar` com `alertas[].chave`; repita o lote com
`"confirmar_alertas": ["<chave>"]`. Os outros itens (`Status ja e ...`, nao encontrada, decisao propria,
fora do escopo) nao mudaram.

`ids` vazio retorna **400** (`code: ids_required`); acima de 100 itens retorna
400 (`code: batch_limit_exceeded`). Existe tambem
`POST /api/solicitacoes/batch-reject/` com o mesmo contrato, devolvendo
`{"rejected": N, "errors": [...]}`.

---

## Disponibilidade (RD-01~08)

### Verificar Disponibilidade (individual)

E **GET com query params**, nao POST com corpo. O parametro e `usuario_id`
(nao `formador_id`) — `AvailabilityCheckView` (`views_availability.py`).

```bash
curl -s -G http://localhost:8000/api/availability/check/ \
  -b cookies.txt \
  --data-urlencode "usuario_id=1" \
  --data-urlencode "inicio=2026-01-20T09:00:00-03:00" \
  --data-urlencode "fim=2026-01-20T12:00:00-03:00" \
  --data-urlencode "municipio_id=1" | jq
```

**Resposta (disponivel)** — objeto plano, chave `ok` (nao `available`), sem
envelope `data`/`meta` (`AvailabilityCheckView.get`, `views_availability.py`):
```json
{
  "ok": true,
  "conflicts": []
}
```

**Resposta (com conflitos)** — cada conflito tem `code`/`title`/`detail`/`ref_id`
(`Conflict`, `services/availability_service.py`):
```json
{
  "ok": false,
  "conflicts": [
    {
      "code": "X",
      "title": "Sobreposicao",
      "detail": "Conflita com evento aprovado #88 (09:00 20/01–12:00 20/01): ACerta Matemática, Fortaleza-CE, online.",
      "ref_id": 88
    }
  ]
}
```

### Verificar Disponibilidade (lote)

```bash
curl -X POST http://localhost:8000/api/availability/check-many/ \
  -H "Content-Type: application/json" \
  -H "X-CSRFToken: $CSRF" \
  -b cookies.txt \
  -d '{
    "usuarios_ids": [1, 2],
    "inicio": "2026-01-20T09:00:00-03:00",
    "fim": "2026-01-20T12:00:00-03:00",
    "municipio_id": 1
  }'
```

A chave e `usuarios_ids` (`AvailabilityCheckManyView`, `views_availability.py`). Lista vazia => 400.

### Grade Mensal

`role` e **obrigatorio** (`FORMADOR` ou `COORDENADOR`); sem ele a resposta e 400
(`MonthlyAvailabilityView.get`, `views_availability_monthly.py`). Nao existe `formador_id` nesta rota —
o recorte por pessoa e feito por `gerencia_id`/`sector`/`q`.

```bash
curl -s "http://localhost:8000/api/availability/monthly/?year=2026&month=1&role=FORMADOR" \
  -b cookies.txt | jq
```

### Bloqueios de Disponibilidade

A rota e `/api/availability-blocks/` (nao `/api/availability/blocks/`).

```bash
curl -s http://localhost:8000/api/availability-blocks/ -b cookies.txt | jq
```

---

## Google Calendar

As acoes por solicitacao (preview-gcal, publish, resync-gcal, cancel-gcal, cancelar-na-agenda) exigem a policy
`use_gcal` (`CanUseGcal`) OU `publish_setor_solicitacao` (`CanPublishSetorSolicitacao`, a Apoio
escopada pela gerencia); o preview tambem aceita quem aprova (`CanAccessSolicitationApprovals`).
O publish-batch exige so `use_gcal`.

### Preview antes de Publicar

E **POST**, nao GET (`SolicitacaoViewSet.preview_gcal`, `views_solicitacao.py`).

```bash
curl -X POST http://localhost:8000/api/solicitacoes/123/preview-gcal/ \
  -H "Content-Type: application/json" \
  -H "X-CSRFToken: $CSRF" \
  -b cookies.txt | jq
```

Resposta 200: `{"detail": "...", "preview": { ... }}`.

### Publicar no Google Calendar

```bash
curl -X POST http://localhost:8000/api/solicitacoes/123/publish/ \
  -H "Content-Type: application/json" \
  -H "X-CSRFToken: $CSRF" \
  -b cookies.txt \
  -d '{"dry_run": false, "apply_blocked": false}'
```

Resposta **202 Accepted** (processamento via Celery):
`{"detail": "...", "task_id": "...", "solicitacao_id": 123}`.

Relacionadas, mesmo contrato 202:
`POST /api/solicitacoes/{id}/resync-gcal/`,
`POST /api/solicitacoes/{id}/cancel-gcal/` e
`POST /api/solicitacoes/{id}/cancelar-na-agenda/` (so evento de formacao: o titulo no Google ganha
`(CANCELADO) `; 409 `nao_e_evento_de_formacao`; 409 `cancelar_na_agenda_desligado` com a chave
`CON08_CANCELAR_NA_AGENDA` desligada, o padrao).

### Publicar em Lote

A chave e **`solicitacao_ids`**, nao `ids` — `ids` resulta em
`400 {"detail": "solicitacao_ids deve ser um array nao-vazio de IDs"}`
(`GCalPublishBatchView`, `views_gcal/batch.py`). Limite: 500 por requisicao.

```bash
curl -X POST http://localhost:8000/api/gcal/publish-batch/ \
  -H "Content-Type: application/json" \
  -H "X-CSRFToken: $CSRF" \
  -b cookies.txt \
  -d '{
    "solicitacao_ids": [1, 2, 3],
    "dry_run": false,
    "apply_blocked": false
  }'
```

Resposta 202:
`{"queued": 2, "errors": [{"id": 3, "detail": "..."}], "dry_run": false, "apply_blocked": false}`.

---

## Options (para formularios)

### Listar Municipios

```bash
curl -s http://localhost:8000/api/options/municipios/ \
  -b cookies.txt | jq
```

### Listar Projetos

```bash
curl -s http://localhost:8000/api/options/projetos/ \
  -b cookies.txt | jq
```

### Listar Tipos de Evento

```bash
curl -s http://localhost:8000/api/options/tipos-evento/ \
  -b cookies.txt | jq
```

---

## Tratamento de Erros

### Formato Padrao de Erro

O `custom_exception_handler` devolve um objeto **plano** com `detail` + `code`
(+ `errors` quando ha erro de campo). Nao existe envelope `error`, nem
`message`, nem `request_id` na resposta — `apps/core/exceptions.py`.

```json
{
  "detail": "Erro de validacao.",
  "code": "INVALID",
  "errors": {
    "inicio": ["Este campo e obrigatorio."]
  }
}
```

### Codigos de Erro Comuns

`code` vem de `_get_error_code` (`exceptions.py`): para excecoes do DRF e
o `default_code` em MAIUSCULAS (por isso o `ValidationError` do serializer vira
`INVALID`, nao `VALIDATION_ERROR`).

| Codigo | HTTP | Descricao |
|--------|------|-----------|
| `INVALID` | 400 | Dados invalidos (serializer DRF) |
| `VALIDATION_ERROR` | 400 | `ValidationError` do Django (nao-DRF) |
| `NOT_AUTHENTICATED` | 401 | Autenticacao necessaria |
| `PERMISSION_DENIED` | 403 | Sem permissao |
| `PASSWORD_CHANGE_REQUIRED` | 403 | Troca de senha obrigatoria pendente: so `/me/`, `/csrf/`, `/me/change-password/`, `/auth/logout/` e `/auth/login/` respondem |
| `NOT_FOUND` | 404 | Recurso nao encontrado |
| `METHOD_NOT_ALLOWED` | 405 | Metodo errado (ex.: POST em `approve/`) |
| `THROTTLED` | 429 | Limite de requisicoes |

Erros de negocio levantados por `APIError` trazem o `code` proprio do dominio
(ex.: `ids_required`, `batch_limit_exceeded`).

---

## Swagger UI Interativo

Acesse `/api/docs/` para testar endpoints interativamente com "Try it out".

## OpenAPI Schema

```bash
curl -s http://localhost:8000/api/schema/ -o openapi.json
```

