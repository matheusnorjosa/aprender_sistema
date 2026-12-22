# Guia de Integração Google Calendar + Meet (RF05/RF06 - PR19)

## Visão Geral

Este guia documenta a configuração e uso da integração do **Aprender Sistema v2** com Google Calendar API para:

- ✅ Publicação automática de eventos aprovados no Google Calendar
- ✅ Geração automática de links Google Meet para reuniões online
- ✅ Sincronização idempotente e resiliente (retry/backoff)
- ✅ Suporte a dry-run para testes sem impacto

> 🔴 **Leia antes de configurar (revisto 2026-07-24).**
> **Produção roda em modo OAuth, não Service Account.** Configuração confirmada em produção:
> `GCAL_AUTH_MODE=oauth`, `GCAL_CLIENT=google` (cliente real, **não** stub),
> `GCAL_ALLOWED_DOMAIN=aprendereditora.com.br`, com `GCAL_OAUTH_CLIENT_ID`,
> `GCAL_OAUTH_CLIENT_SECRET`, `GCAL_OAUTH_REDIRECT_URI` e `GCAL_ENCRYPTION_KEY` preenchidos.
> **`GCAL_SERVICE_ACCOUNT_JSON` não existe em produção.**
>
> Consequência para quem lê este guia:
> - A **§1 (Service Account)** abaixo é o caminho **legado/alternativo**. Não use como referência
>   para produção.
> - O caminho de produção é a **§2 (OAuth)**.
> - O bloco "Exemplo para Produção" da §3 aponta para Service Account e **está errado para o
>   ambiente atual** — há um aviso no local.
> - `service_account` continua sendo o default **no código** (`GCAL_AUTH_MODE` em `config/settings.py`), o que
>   torna fácil configurar um ambiente novo no modo errado. Sempre defina `GCAL_AUTH_MODE`
>   explicitamente.
>
> Fonte dos fatos de ambiente: [audits/ACHADOS_REAIS.md](./audits/ACHADOS_REAIS.md), premissa F4.

## 1. Autenticação: Service Account (legado / alternativo)

### Criar Service Account no Google Cloud

1. Acesse [Google Cloud Console](https://console.cloud.google.com/)
2. Crie ou selecione um projeto
3. Ative a **Google Calendar API**:
   - Navegue até "APIs e Serviços" → "Biblioteca"
   - Busque "Google Calendar API"
   - Clique em "Ativar"

4. Crie uma Service Account:
   - "APIs e Serviços" → "Credenciais"
   - "Criar credenciais" → "Conta de serviço"
   - Preencha nome, ID e descrição
   - Clique em "Criar e continuar"
   - (Opcional) Adicione papel "Editor" para testes
   - "Concluído"

5. Gere chave JSON:
   - Clique na Service Account criada
   - Aba "Chaves" → "Adicionar chave" → "Criar nova chave"
   - Tipo: JSON
   - A chave será baixada automaticamente (ex: `aprender-sa-key.json`)

### Compartilhar Calendário com Service Account

1. Abra Google Calendar no navegador
2. Clique em "⚙️" → "Configurações"
3. Na lateral, encontre o calendário que deseja usar
4. Clique em "Compartilhar com pessoas específicas"
5. Adicione o **email da Service Account** (ex: `aprender-sa@projeto.iam.gserviceaccount.com`)
6. Permissão: "Fazer alterações em eventos"
7. Salvar

### Obter Calendar ID

1. Ainda nas configurações do calendário
2. Seção "Integrar calendário"
3. Copie o **ID do calendário** (ex: `primary` ou `abc123@group.calendar.google.com`)

### Modo OAuth — **o modo usado em produção**

O sistema suporta dois modos de autenticação com o Google Calendar, selecionados por `GCAL_AUTH_MODE`:

| Modo | Variável | Credenciais | Uso |
|------|----------|-------------|-----|
| **OAuth** — ✅ **produção** | `GCAL_AUTH_MODE=oauth` | Credenciais OAuth 2.0 por usuário, cifradas em `GoogleOAuthCredential` | Cada usuário conecta sua conta Google |
| Service Account — legado | `GCAL_AUTH_MODE=service_account` (**default do código**, `config/settings.py`) | `GOOGLE_SERVICE_ACCOUNT_JSON` | Autenticação servidor-a-servidor |

> ⚠️ `service_account` ser o **default do código** não significa que seja o modo em uso.
> Em produção `GCAL_AUTH_MODE=oauth` está definido explicitamente e
> `GCAL_SERVICE_ACCOUNT_JSON` não existe. **Sempre defina `GCAL_AUTH_MODE` explicitamente**
> em ambientes novos, ou eles cairão no caminho errado em silêncio.
>
> ⚠️ Apenas `GOOGLE_SERVICE_ACCOUNT_JSON` é lido por `config/settings.py`.
> `GOOGLE_SERVICE_ACCOUNT_FILE` **não** passa pelo settings — é lido direto via `os.getenv`
> em `apps/core/services/gcal_google_client.py`.

> Em ambos os modos, `GCAL_CLIENT=google` é obrigatório para chamar a API real. A variável de modo é `GCAL_AUTH_MODE` (**não** `GCAL_CLIENT_MODE`).

#### Variáveis de ambiente do modo OAuth

```bash
# Cliente real + modo OAuth
GCAL_CLIENT=google
GCAL_AUTH_MODE=oauth

# Credenciais OAuth 2.0 (Google Cloud Console)
GCAL_OAUTH_CLIENT_ID=<oauth-client-id>
GCAL_OAUTH_CLIENT_SECRET=<oauth-client-secret>
GCAL_OAUTH_REDIRECT_URI=https://seu-dominio.com/api/oauth/google/callback/

# Chave Fernet para criptografar tokens OAuth (ver seção 8 — SEC-011)
GCAL_ENCRYPTION_KEY=<fernet-key-base64>

# Calendário da ORGANIZAÇÃO onde toda escrita OAuth acontece (id do "Formações", c_…@group.calendar.google.com)
GCAL_OAUTH_CALENDAR_ID=<id-do-calendario-da-organizacao>

# Service account / comando preagenda_to_gcal / auto-apply (não vale para o modo OAuth)
GCAL_CALENDAR_ID=primary
```

> Esses vars OAuth são lidos via `os.getenv` em `apps/core/services/oauth/oauth_flow.py`, `services/oauth/token_manager.py` e `services/gcal_oauth_client.py` (não ficam em `settings.py`). Ausência de `GCAL_OAUTH_CLIENT_ID`/`GCAL_OAUTH_REDIRECT_URI` levanta `ValueError`. Exceção: `GCAL_OAUTH_CALENDAR_ID` fica em `settings.py`.

#### Calendário de publicação (OAuth)

Toda escrita OAuth — publicar, resincronizar e cancelar, por qualquer operador — vai para **um** calendário, resolvido no servidor (`resolve_publish_calendar_id`):

1. `GCAL_OAUTH_CALENDAR_ID` (o pino da organização), se definido;
2. senão, o calendário **escolhido** na credencial de quem age (`default_calendar_id`) — só para quem tem `use_gcal`; a Apoio de Coordenação publica apenas no pino (#1656);
3. senão, **nada**: o request responde `409 {"code": "google_calendar_not_configured"}` antes de marcar PENDING — nunca o calendário pessoal da conta.

Por que o pino vale para todos: sem ele, o calendário era re-derivado de quem age, e um resync feito por outro operador criava um evento duplicado no calendário dele, enquanto o cancel "dava certo" (404 = sucesso) e deixava o evento órfão no calendário da organização. Com o pino, todos miram o mesmo calendário do evento.

O cancel também confere, antes de apagar, se a conta enxerga o calendário (`calendar_accessible`). Sem acesso, ele não apaga às cegas: a linha vira ERROR, mantém `external_event_id` e pode ser repetida depois que o calendário for compartilhado.

> ⚠️ **Não troque o pino com eventos PUBLISHED.** Resync e cancel desses eventos passariam a mirar o calendário novo (duplicados e órfãos). Para trocar: cancele os eventos publicados, troque `GCAL_OAUTH_CALENDAR_ID` e publique de novo.

#### Comportamento do modo OAuth

- **Pré-requisito**: quem publica conecta a PRÓPRIA conta Google via `GET /api/oauth/google/start/` (callback em `/api/oauth/google/callback/`): Controle e DAT (`use_gcal`, que vem do pacote da gerência em `apps/core/services/rbac_pacotes.py`; a aprovadora da Superintendência aprova pelo vínculo GERENTE e não recebe `use_gcal`) e a Apoio de Coordenação com setor vigente (`publish_setor_solicitacao`, #1656). A Apoio não escolhe calendário: publica no da organização (`GCAL_OAUTH_CALENDAR_ID`), então a conta conectada precisa do compartilhamento «Fazer alterações nos eventos» nesse calendário.
- **Fluxo de publicação**: ao publicar/resync na Pré-agenda, o sistema verifica a conexão. Sem conexão retorna **403 Forbidden** (UI mostra card/modal "Conectar conta Google"); com conexão enfileira a task Celery com `operator_user_id` e retorna **202 Accepted**.
- **Governança**: `apply_blocked` continua dependendo de `GCAL_CLIENT='google'`.
- **Verificação diária das contas** (#2039): às 05:00 o job `probe_google_credentials` força o refresh de cada credencial. Conta que o Google recusa (`invalid_grant`) é removida e a pessoa vê o aviso de reconectar; o Controle vê a lista no resumo de alertas do GCal. Erro de rede ou 5xx não remove nada. Ver §6, "Conta Google desconectada pelo sistema".

Tokens OAuth são criptografados em repouso (ver seção 8 — SEC-011, `GCAL_ENCRYPTION_KEY`).

## 2. Variáveis de Ambiente

Adicione as seguintes variáveis ao seu `.env` (local ou em `v2/infra/.env`):

```bash
# ================================================================
# GOOGLE CALENDAR / SHEETS (RF05/RF06)
# ================================================================

# Service Account credentials (escolha UMA das opções):
# Opção 1: Path para arquivo JSON
GOOGLE_SERVICE_ACCOUNT_FILE=/secrets/aprender-sa-key.json

# Opção 2: JSON inline (útil para CI/CD)
# GOOGLE_SERVICE_ACCOUNT_JSON='{"type":"service_account","project_id":"..."}'

# Calendar ID (primary ou ID específico)
GCAL_CALENDAR_ID=primary

# Calendar client: 'fake' (in-memory, safe) ou 'google' (real API)
# Default: 'fake' para evitar publicações acidentais
GCAL_CLIENT=fake

# Email notifications to attendees (RF05/RF06)
# Options: 'none' (default), 'all', 'externalOnly'
GCAL_SEND_UPDATES=none
```

### Exemplo para Desenvolvimento

```bash
# .env local (não commitar!)
GCAL_CLIENT=fake
GCAL_SEND_UPDATES=none
GCAL_CALENDAR_ID=primary
# Deixar GOOGLE_SERVICE_ACCOUNT_FILE vazio → usa fake client
```

### Exemplo para Produção

> 🔴 Corrigido em 2026-07-24. O exemplo anterior usava
> `GOOGLE_SERVICE_ACCOUNT_FILE=/app/secrets/aprender-prod-sa.json` — **não é a configuração de
> produção**, e a variável nem é lida pelo `settings.py`.

```bash
# .env produção — modo OAuth (o que roda hoje)
GCAL_CLIENT=google
GCAL_AUTH_MODE=oauth
GCAL_SEND_UPDATES=externalOnly
GCAL_ALLOWED_DOMAIN=aprendereditora.com.br
GCAL_CALENDAR_ID=primary

GCAL_OAUTH_CLIENT_ID=<oauth-client-id>
GCAL_OAUTH_CLIENT_SECRET=<oauth-client-secret>
GCAL_OAUTH_REDIRECT_URI=https://seu-dominio.com/api/oauth/google/callback/
GCAL_ENCRYPTION_KEY=<fernet-key-base64>          # obrigatório em prod — ver §8 (SEC-011)
```

Os segredos reais vivem no Portainer, não no repositório.

### Validação fail-fast (boot)

Na inicialização do Django (`config/settings.py`), o valor de `GCAL_SEND_UPDATES` é validado contra a allowlist `{none, all, externalOnly}`. Valor inválido aborta o boot com `sys.exit(1)` e mensagem clara em stderr:

```python
# config/settings.py
GCAL_SEND_UPDATES = os.getenv("GCAL_SEND_UPDATES", "none")
_VALID_SEND_UPDATES = {"none", "all", "externalOnly"}
if GCAL_SEND_UPDATES not in _VALID_SEND_UPDATES:
    print(
        f"ERRO: GCAL_SEND_UPDATES='{GCAL_SEND_UPDATES}' invalido. "
        f"Valores permitidos: {', '.join(_VALID_SEND_UPDATES)}",
        file=sys.stderr,
    )
    sys.exit(1)
```

O `GoogleCalendarClient` (`apps/core/services/gcal_google_client.py`) lê `settings.GCAL_SEND_UPDATES` e o repassa como `sendUpdates` em quatro operações — `insert()` (criação), `update()` (PATCH), `patch_titulo()` (o "(CANCELADO) " do Cancelar evento, desde 16/12/2026) e `delete()`. O cliente OAuth faz o mesmo. Só o `patch_descricao()` da cópia Google → sistema fica sempre em `none`. O Preview usa o mesmo `sendUpdates` configurado (consistência com a publicação real). Testes em `apps/core/tests/test_gcal_send_updates.py`.

### Ligar os avisos por e-mail aos convidados

O sistema não manda e-mail próprio de evento: quem manda é o Google, quando o `sendUpdates` pede. Com `all`, cada pessoa do evento recebe:

| No sistema | E-mail do Google |
|---|---|
| Publicar (evento novo no Google) | convite |
| Reaplicar ou reenviar com data, hora, local, descrição ou pessoas mudadas | evento atualizado (o reaplicar sem mudança não chama o Google, #1722) |
| Pessoa tirada do evento | cancelamento, só para ela |
| Cancelar evento (CON-08) | evento atualizado, com o título "(CANCELADO) …" |
| Tirar do Google / Excluir | cancelamento para todos |

`externalOnly` avisa só quem não usa o Google Agenda; as contas da organização (Workspace) ficariam sem e-mail. Para avisar a equipe, o valor é `all`.

Antes de ligar em produção:

1. **Quando.** Depois do teste com usuários e da carga da virada. A carga e a adoção do Event ID não chamam o Google ([`imports.spec.md`](specs/backend/imports.spec.md), «Carga da virada»), mas o primeiro reaplicar de um evento adotado manda um "evento atualizado" (decisão de 20/10/2026).
2. **Ensaio com contas de teste**, numa agenda de teste, com o valor `all`: publicar um evento com duas contas, mudar a hora, tirar uma das contas, usar Cancelar evento e, noutro evento, Tirar do Google. Conferir na caixa de entrada de cada conta os cinco e-mails da tabela, inclusive o de quem saiu.
3. **Ligar.** `GCAL_SEND_UPDATES=all` no ambiente do backend e do worker (Portainer), com o OK de Matheus. Voltar para `none` desliga os avisos assim que o backend e o worker sobem com o valor novo, sem código.

## 3. Configuração apply_blocked vs dry_run

### Conceitos

- **GCAL_CLIENT**: Define qual cliente usar:
  - `fake`: Cliente in-memory (seguro, sem chamadas reais)
  - `google`: Cliente real (chama Google Calendar API)

- **apply_blocked**: Comportamento quando `GCAL_CLIENT != "google"`:
  - Se `false` (default): Bloqueia publicação real com 409
  - Se `true`: Força publicação mesmo com client fake (útil para testes)

- **dry_run**: Modo simulação:
  - Se `true`: Executa lógica mas NÃO persiste no DB nem no Calendar
  - Se `false`: Executa e persiste (publicação real)
  - No modo OAuth, a task do dry-run usa o cliente OAuth do operador, como a publicação real: lê o Google e não escreve eventos. Também não mexe na `Solicitacao`: não trava a linha, não a marca *Erro* e não grava `PUBLISH_GCAL` nem `PUBLISH_GCAL_ERROR`. Antes de ler os eventos, confere se a conta do operador enxerga o calendário da organização; se não enxerga, a prévia termina em erro em vez de verde. A checagem não prova permissão de edição: com o calendário compartilhado só para leitura, a prévia passa e a publicação real recebe 403.
  - Onde ver o resultado: o endpoint responde sempre 202 e grava `PUBLISH_GCAL_REQUESTED` (com `dry_run: true`). O veredito da prévia, inclusive o erro, fica só no resultado da task (`TaskResult`, backend `django-db`) e no log do worker; nenhuma tela o mostra.
  - Como na publicação real, montar o cliente pode renovar o token do operador (`GOOGLE_REFRESH_TOKEN`) e, com o token revogado, apagar a credencial (`GOOGLE_DISCONNECT`).

### Matriz de Comportamento

| GCAL_CLIENT | apply_blocked | dry_run | Resultado |
|-------------|---------------|---------|-----------|
| `fake` | `false` | `true` | ✅ Executa simulação |
| `fake` | `false` | `false` | ❌ Bloqueado (409) |
| `fake` | `true` | `false` | ✅ Publica (fake client) |
| `google` | `false` | `true` | ✅ Executa simulação |
| `google` | `false` | `false` | ✅ Publica (real) |

### Exemplo: Testar Localmente sem Impacto

```bash
# 1. Configure env
export GCAL_CLIENT=fake
export GCAL_SEND_UPDATES=none
# A API só aceita sessão (SessionAuthentication): faça login como em API_EXAMPLES.md
# (gera cookies.txt) e mande o CSRF; Authorization: Bearer não é aceito (403).
CSRF=$(curl -s -b cookies.txt -c cookies.txt http://localhost:8002/api/csrf/ | jq -r '.csrfToken')

# 2. Preview (sempre permitido)
curl -X POST http://localhost:8002/api/solicitacoes/123/preview-gcal/ \
  -b cookies.txt -H "X-CSRFToken: $CSRF"

# 3. Dry-run (simula publicação)
curl -X POST http://localhost:8002/api/solicitacoes/123/publish/ \
  -b cookies.txt -H "X-CSRFToken: $CSRF" \
  -H "Content-Type: application/json" \
  -d '{"dry_run": true, "apply_blocked": false}'

# 4. Publicação real (bloqueada por GCAL_CLIENT=fake)
curl -X POST http://localhost:8002/api/solicitacoes/123/publish/ \
  -b cookies.txt -H "X-CSRFToken: $CSRF" \
  -H "Content-Type: application/json" \
  -d '{"dry_run": false, "apply_blocked": false}'
# → Retorna 409 CONFLICT

# 5. Forçar publicação (teste com fake client)
curl -X POST http://localhost:8002/api/solicitacoes/123/publish/ \
  -b cookies.txt -H "X-CSRFToken: $CSRF" \
  -H "Content-Type: application/json" \
  -d '{"dry_run": false, "apply_blocked": true}'
# → 200/202 OK (usa fake client)
```

## 4. Meet Link Exposto via meet_link

### Fluxo de Criação

1. Solicitação é aprovada
2. API `POST /api/solicitacoes/{id}/publish/` é chamada com `dry_run=false` e `apply_blocked=false` (ou `GCAL_CLIENT=google`)
3. Payload inclui `conferenceData` com `requestId` determinístico (`meet-asv2-{id}`, `_request_id_for` em `gcal/validation.py`, ADR-008): mesmo ID = mesmo link Meet
4. Google Calendar cria evento + gera link Meet
5. Backend extrai `hangoutLink` do response
6. Campo `meet_link` é **persistido no banco APENAS em APPLY real**
7. Serializer expõe `meet_link` na API

**⚠️ IMPORTANTE - Quando meet_link NÃO é persistido:**
- **PREVIEW** (`/preview-gcal/`): Retorna meet_link no payload mas NÃO persiste no DB
- **apply_blocked (409)**: Quando `GCAL_CLIENT != "google"` e `apply_blocked=false`, retorna 409 e NÃO persiste
- **dry_run=true**: Simula publicação mas NÃO persiste

### Endpoints Afetados

```bash
# GET detalhe - retorna meet_link
GET /api/solicitacoes/123/
{
  "id": 123,
  "status": "aprovado",
  "meet_link": "https://meet.google.com/abc-defg-hij",
  ...
}

# GET list - retorna meet_link
GET /api/solicitacoes/
{
  "results": [
    {
      "id": 123,
      "meet_link": "https://meet.google.com/abc-defg-hij",
      ...
    }
  ]
}
```

### UI: Componente MeetLink

> ⚠️ Corrigido em 2026-07-24: o frontend migrou para TypeScript. Todos os arquivos citados nesta
> seção e nas seguintes são `.tsx`, não `.jsx`.

**Componente Reutilizável** (`v2/frontend/src/components/MeetLink.tsx`):
- Props: `href` (string | null | undefined)
- Retorna `null` se href não existir
- Renderiza dois botões:
  1. **"Entrar na reunião"** (primário, abre em nova aba)
  2. **"Copiar link"** (copia para clipboard com feedback)

**4 locais integrados** (fonte: `grep -rl MeetLink v2/frontend/src`, fora o próprio componente e os testes):

1. **`src/pages/MeusEventos/MeusEventosPage.tsx`** (coluna reunião):
   - `<MeetLink href={meet_link} />` (retorna null se vazio)

2. **`src/pages/PreAgenda/PreAgendaPage.tsx`** (coluna ações):
   - `<MeetLink href={record.meet_link} />` na coluna "Ações"
   - Aparece ao lado de Preview/Publicar

3. **`src/pages/Solicitacoes/MySolicitacoesPage.tsx`** (coluna reunião):
   - Coluna dedicada "Reunião"
   - `<MeetLink href={meet_link} />` (retorna null se vazio)

4. **`src/pages/Solicitacoes/PublicacaoSetorPage.tsx`** (publicação da Apoio de Coordenação):
   - `<MeetLink href={href} />` na coluna do link

## 4.5. Modalidade (Online x Presencial)

### Visão Geral

O campo `is_online` determina a modalidade do evento:
- **`is_online=false` (padrão)**: Evento presencial, **sem conferenceData**, sem Meet link
- **`is_online=true`**: Evento online, **com conferenceData**, gera Meet link automaticamente

### Modelo e Migration

**Campo**:
```python
# v2/backend/apps/core/models/solicitacao.py:204
is_online = models.BooleanField(
    default=False,
    verbose_name='Evento Online?',
    help_text='Se True, gera Google Meet link no APPLY (RF06). Se False, evento presencial sem conferenceData.'
)
```

**Migration**: `0023_add_is_online.py`

### Payload Google Calendar

#### Evento Presencial (`is_online=false`)
```json
{
  "summary": "Evento Teste",
  "start": {"dateTime": "2025-10-28T10:00:00-03:00"},
  "end": {"dateTime": "2025-10-28T12:00:00-03:00"},
  "description": "...",
  "attendees": [...]
  // SEM conferenceData
}
```

#### Evento Online (`is_online=true`)
```json
{
  "summary": "Evento Teste",
  "start": {"dateTime": "2025-10-28T10:00:00-03:00"},
  "end": {"dateTime": "2025-10-28T12:00:00-03:00"},
  "description": "...",
  "attendees": [...],
  "conferenceData": {
    "createRequest": {
      "requestId": "meet-asv2-123",
      "conferenceSolutionKey": {"type": "hangoutsMeet"}
    }
  }
}
```

**Nota**: `conferenceDataVersion=1` deve ser passado no parâmetro de query da API para criar Meet links.

### UI: Checkbox na Nova Solicitação

**Localização**: `v2/frontend/src/pages/Solicitacoes/CartaoEvento.tsx` (`<Form.Item name="is_online">`, à vista no cartão; o tipo "Online" marca a caixa sozinho, só na Nova Solicitação; a edição tem o mesmo campo em `EditSolicitacaoPage.tsx`, sem a marcação automática)

```jsx
<Form.Item
  name="is_online"
  valuePropName="checked"
  extra={
    dados.is_online
      ? 'Link do Google Meet será gerado automaticamente após publicação do evento no calendário.'
      : 'Evento presencial: nenhum link de reunião será gerado.'
  }
>
  <Checkbox
    checked={dados.is_online}
    onChange={(e) => mudar({ is_online: e.target.checked })}
  >
    Evento online (Google Meet)
  </Checkbox>
</Form.Item>
```

### Comportamento no Backend

**Payload Building** — implementação real em `build_event_payload` (`apps/core/services/gcal/payload.py`).

> ⚠️ Corrigido em 2026-07-24. Dois pontos: (a) `apps/core/services/gcal_sync_service.py` é hoje
> apenas uma **fachada de re-export** (`:1-53`) — o código vive no pacote
> `apps/core/services/gcal/` (`payload.py`, `sync.py`); (b) a assinatura real é
> **keyword-only e com default `False`**:
> `build_event_payload(s: Solicitacao, *, enable_meet: bool = False)`.

```python
# apps/core/services/gcal/payload.py — build_event_payload é wrapper de _build_payload
# (resumo abaixo); o requestId vem de _request_id_for em gcal/validation.py —
# determinístico (ADR-008, fix #573). Quem chama passa enable_meet=bool(s.is_online).
def build_event_payload(s, *, enable_meet: bool = False):
    payload = {
        "summary": "...",
        "start": {...},
        "end": {...},
        # ...
    }

    # Adiciona conferenceData apenas se enable_meet=True (modalidade online)
    if enable_meet:
        payload["conferenceData"] = {
            "createRequest": {
                "requestId": _request_id_for(s),  # "meet-asv2-{id}", sem timestamp
                "conferenceSolutionKey": {"type": "hangoutsMeet"}
            }
        }

    return payload
```

**Persistência do Meet Link**:
- Apenas eventos com `is_online=True` + APPLY real persistem `meet_link`
- Eventos presenciais (`is_online=False`) nunca geram/persistem `meet_link`

### Testes

**Cobertura** (`v2/backend/apps/core/tests/test_gcal_conference_version.py`):
- Testa que `conferenceDataVersion=1` é obrigatório
- Valida que payload com `is_online=true` inclui `conferenceData`
- Valida que payload com `is_online=false` **não** inclui `conferenceData`

## 4.6. Resync/Cancel (Fase 4)

### Visão Geral

A **Fase 4** implementa funcionalidades para **reenviar (resync)** e **cancelar** eventos já publicados no Google Calendar, permitindo correções e manutenção do calendário diretamente pelo sistema.

**Casos de uso:**
- **Resync**: Corrigir dados de um evento já publicado (ex: horário alterado, descrição atualizada)
- **Cancel**: Remover permanentemente um evento do Calendar quando cancelado/reprovado

**Guard de ciclo de vida (M10-03, #1625):** enquanto a sincronização está em andamento
(`gcal_status == "PENDING"`, entre o enfileiramento da task e sua conclusão), **excluir a
solicitação é bloqueado** — `perform_destroy` (`views_solicitacao.py`) retorna `400`, senão a
task Celery operaria sobre um registro já removido. Aguarde a conclusão da sincronização.

### Endpoints

#### POST /api/solicitacoes/{id}/resync-gcal/

**Descrição**: Republicar solicitação no Google Calendar (força UPDATE)

**Permissão**: `CanUseGcal` (policy `use_gcal` = `{operate_preagenda, approve_solicitation}`,
entrada `use_gcal` de `ACCESS_POLICIES` em `apps/core/rbac/policies.py`) **ou** `CanPublishSetorSolicitacao`
(a Apoio de Coordenação com setor vigente, `publish_setor_solicitacao`) **ou** `CanCreateSolicitationWithoutProject`
(quem criou o evento sem projeto, só o próprio; `views_solicitacao.py`). *(Corrigido em 2026-07-24: a classe `IsControleOrSuper`
não existe no codebase.)*

**Fluxo**:
1. Valida `status == 'aprovado'` e `motivo_nao_publicavel(reenvio=True)` (leitura sem trava, para a resposta rápida)
2. Numa transação só (DEF-32):
   - faz o pedido (`pedir_operacao_gcal`): trava a linha, confere de novo as duas regras, grava o identificador do pedido (`gcal_pedido`), reseta `gcal_payload_hash = None` (força UPDATE mesmo se já publicado) e marca `gcal_status = PENDING`
   - enfileira `task_publish_solicitacao_to_gcal` com o identificador
   - grava o `AuditLog`
3. Retorna **202 Accepted** com `task_id`

**AuditLog**: Action `RESYNC_GCAL_REQUESTED` (com `details.pedido`)

**Retornos** (valem também para `/publish/` e `/cancel-gcal/`):
- **409 Conflict** com `errors.code = linha_ocupada`: outra operação (edição, aprovação, tarefa do Google) segura a linha há mais de 10 s. Nada muda; tentar de novo.
- **503** com `code = fila_indisponivel`: a fila (Redis) recusou a tarefa. A transação é desfeita, a linha não fica `PENDING` e a pessoa pode repetir a ação.

**Exemplo**:
```bash
curl -X POST http://localhost:8002/api/solicitacoes/123/resync-gcal/ \
  -b cookies.txt -H "X-CSRFToken: $CSRF" \
  -H "Content-Type: application/json"
```

**Response**:
```json
{
  "detail": "Resincronização solicitada com sucesso (processando em background).",
  "task_id": "abc-123-def",
  "solicitacao_id": 123
}
```

#### POST /api/solicitacoes/{id}/cancel-gcal/

**Descrição**: Cancelar evento no Google Calendar e limpar campos

**Permissão**: `CanUseGcal` (policy `use_gcal` = `{operate_preagenda, approve_solicitation}`,
entrada `use_gcal` de `ACCESS_POLICIES` em `apps/core/rbac/policies.py`) **ou** `CanPublishSetorSolicitacao`
(a Apoio de Coordenação com setor vigente, `publish_setor_solicitacao`) **ou** `CanCreateSolicitationWithoutProject`
(quem criou o evento sem projeto, só o próprio; `views_solicitacao.py`). *(Corrigido em 2026-07-24: a classe `IsControleOrSuper`
não existe no codebase.)*

**Fluxo**:
1. Valida que evento foi publicado (`external_event_id` existe ou `gcal_status == PUBLISHED`)
2. Numa transação só (DEF-32): faz o pedido (`pedir_operacao_gcal`: trava a linha, confere de novo, grava o identificador e marca `gcal_status = PENDING`, mantendo o hash), enfileira `task_cancel_solicitacao_from_gcal` com o identificador e grava o `AuditLog`
3. A task só age se o identificador dela ainda é o da linha e a linha segue `PENDING`; senão devolve `SKIP` sem chamar a Agenda do Google e sem gravar na linha (pedido superado por outro mais novo, ou mensagem entregue de novo depois de concluída). No modo OAuth essa conferência roda também antes de montar o cliente do operador, numa leitura curta sob trava, porque montar o cliente pode renovar o token (DEF-32 PR 2)
4. Task deleta evento do Calendar (trata 404 como sucesso - idempotência)
5. Limpa campos: `external_event_id`, `meet_link`, `gcal_payload_hash`
6. Marca `gcal_status = NONE`, `last_sync_action = DELETE`

**AuditLog**: Actions `CANCEL_GCAL_REQUESTED` (endpoint) e `CANCEL_GCAL` (task). Linha cancelada na agenda (CON-08, `cancelado_na_agenda`): 409 `cancelado_na_agenda`, o evento fica no Google com `(CANCELADO)` no título.

**Retornos**:
- **202 Accepted**: Cancelamento enfileirado com sucesso
- **409 Conflict**: Evento não foi publicado (não pode cancelar)

**Exemplo**:
```bash
curl -X POST http://localhost:8002/api/solicitacoes/123/cancel-gcal/ \
  -b cookies.txt -H "X-CSRFToken: $CSRF" \
  -H "Content-Type: application/json"
```

**Response**:
```json
{
  "detail": "Cancelamento solicitado com sucesso (processando em background).",
  "task_id": "xyz-789-ghi",
  "solicitacao_id": 123
}
```

#### POST /api/solicitacoes/{id}/cancelar-na-agenda/

**Descrição** (CON-08 B, 23/11/2026): cancelar na agenda um evento de formação (Presencial, Online ou Workshop). O título no Google ganha `(CANCELADO) ` na frente e nada mais muda; o evento fica lá. Os convidados recebem o aviso de evento atualizado, com o título novo, quando `GCAL_SEND_UPDATES` não é `none` (desde 16/12/2026; antes o aviso era sempre desligado). A linha passa a `cancelado_na_agenda` já no pedido e, com a marca, não se publica, reenvia, tira do Google nem edita. Pela tela não há desfazer; com a chave ligada, só a tarefa tira a marca, quando o Event ID adotado não é achado e nenhum Cancelar anterior terminou (ver o fluxo abaixo e o item "A tarefa" da [`gcal.spec.md`](specs/backend/gcal.spec.md)). Com a chave desligada, a linha marcada sem Cancelar confirmado sai do Google pelo Tirar ou pelo Excluir, e a marca sai junto (item "A chave" da mesma spec).

**Permissão**: a mesma do `cancel-gcal` (`CanUseGcal`, `CanPublishSetorSolicitacao` ou `CanCreateSolicitationWithoutProject`, com a guarda de objeto).

**Chave**: só com `CON08_CANCELAR_NA_AGENDA=1` no ambiente do `web` e do `worker`. Desligada (o padrão), responde 409 `cancelar_na_agenda_desligado`, as telas não mostram o botão e o Excluir de evento de formação tira o evento do Google, como antes do CON-08 B. Como ligar e desligar: [`deploy.spec.md`](specs/infra/deploy.spec.md), «Chave do CON-08 B».

**Fluxo**: pedido (`pedir_operacao_gcal(..., "cancelar_na_agenda")`: trava, confere que é de formação e que está no Google, grava a marca e `PENDING`, mantém o hash), `task_cancelar_na_agenda` e `AuditLog` `CANCELAR_NA_AGENDA_REQUESTED` numa transação só. A tarefa lê o título: já com o marcador ou evento que já saiu do Google, não escreve; senão, PATCH só do `summary`. Em todos esses desfechos a linha volta a `PUBLISHED` (mesmo hash, mesmo id) e grava `CANCELAR_NA_AGENDA` (`details.resultado`). Falha: `ERROR` com a marca; refazer pelo mesmo endpoint (Publicar na agenda ou Pré-agenda oferecem "Cancelar evento" na linha "Erro ao cancelar"). Exceção: o Event ID adotado (o da planilha) que o Google não acha (404 ou 410). Nada foi escrito lá e refazer daria o mesmo erro, então a marca sai junto com o `ERROR` (`PUBLISH_GCAL_ERROR` com `details.cancelado_na_agenda_desfeito`) e o `gcal_last_error` diz o que fazer: conferir no Google e, se o evento não existe mais, Tirar só do Google (na Pré-agenda, "Remover do Google Agenda", também em `ERROR` e no evento que já terminou). A ocupação da agenda não muda com o desfaz: a marca sem o Cancelar confirmado nunca a liberou. Se um Cancelar anterior da linha já tinha terminado, a marca não sai: a linha volta a `PUBLISHED` com `resultado=nao_achado`. A linha já cancelada (`PUBLISHED` com a marca) não se pede de novo: 409 `ja_cancelado_na_agenda`.

**Excluir com Event ID adotado que o Google não acha** (decisão do dono P5, 24/11/2026): na linha **não** cancelada na agenda, o Excluir recusa (400, "Nada foi excluído"), porque o id pode estar errado e o evento estar lá com outro id. Na linha cujo Cancelar **já terminou** (`PUBLISHED` com a marca, ou com o registro `CANCELAR_NA_AGENDA` de um Cancelar que terminou; o `(CANCELADO)` já foi para o Google e o evento sumiu depois), o Excluir não escreve no Google, apaga a linha e responde **200** com `{"aviso": "Evento excluído do sistema, mas ele não foi achado no Google Agenda…"}` no lugar do 204; a tela mostra o aviso e o `AuditLog` `DELETE` leva `evento_nao_achado_no_google: true`. A linha marcada em `ERROR` cujo Cancelar falhou antes do Google recusa como a não cancelada (o `(CANCELADO)` pode nunca ter chegado lá).

**O evento cancelado na agenda não vai acontecer** (decisão do dono P6 e P7, 24/11/2026): segue `aprovado`, mas, com o Cancelar confirmado (a linha marcada e `PUBLISHED`), libera a agenda do formador, sai da CH, da Grade Mensal e dos "eventos futuros", e continua nas listas com a etiqueta "Cancelado na agenda". Na fila (`PENDING`) e no Cancelar que falhou (`ERROR`), o evento segue ativo no Google e a linha segue ocupando, com a etiqueta "Cancelando…" ou "Erro ao cancelar" (revisão da rodada 6). O Excluir de formação cujo evento já não estava no Google responde 200 com o aviso "Evento excluído do sistema. Ele não estava no Google Agenda, então nada foi marcado lá.". A lista completa de quem conta e quem não conta está em [`gcal.spec.md`](specs/backend/gcal.spec.md).

**Retornos**: 202; 409 `nao_e_evento_de_formacao`, `ja_cancelado_na_agenda`, `not_published`, `linha_ocupada`; 403 `google_not_connected`; 503 `fila_indisponivel`.

### Helpers (Service Layer)

**Arquivo real**: pacote `v2/backend/apps/core/services/gcal/`
— `payload.py` (`build_event_payload`) e `sync.py`
(`upsert_one`, `resync_solicitacao`, `cancel_solicitacao`).

`v2/backend/apps/core/services/gcal_sync_service.py` continua importável, mas é apenas uma
**fachada de re-export** (`:1-53`). Ao procurar código, vá no pacote.
*(Corrigido em 2026-07-24; os números de linha antigos — "cancel_solicitacao linha ~1015",
"upsert_one linhas 748-750" — eram do arquivo monolítico anterior ao split.)*

#### resync_solicitacao(s, *, apply_blocked=False)

```python
from apps.core.services.gcal_sync_service import resync_solicitacao

# Republicar solicitação aprovada
outcome = resync_solicitacao(solicitacao, apply_blocked=False)
# outcome.action == "UPDATE"
# outcome.external_event_id == "asv2123"
```

**Comportamento**:
- Reseta `gcal_payload_hash = None` para forçar UPDATE
- Reutiliza `apply_one_solicitacao()` para lógica de sincronização
- Raises `ValueError` se `status != 'aprovado'`

#### cancel_solicitacao(s)

```python
from apps.core.services.gcal_sync_service import cancel_solicitacao

# Cancelar evento publicado
outcome = cancel_solicitacao(solicitacao)
# outcome.action == "DELETE"
# outcome.external_event_id == None (limpo)
```

**Comportamento**:
- Deleta evento do Calendar via `client.delete(calendar_id, event_id)`
- Trata **404 como sucesso** (idempotência)
- Limpa **todos** os campos GCal: `external_event_id`, `meet_link`, `gcal_payload_hash`
- Marca `gcal_status = NONE`, `last_sync_action = DELETE`
- Raises `ValueError` se evento não foi publicado

### UI: Botões em PreAgendaPage

**Arquivo**: `v2/frontend/src/pages/PreAgenda/PreAgendaPage.tsx`

**Botões condicionais** na coluna "Ações":

1. **Botão "Reenviar"** (ícone: `SyncOutlined`, cor: laranja)
   - **Visível quando**: `gcal_status === 'PUBLISHED' || gcal_status === 'ERROR'`
   - **Modal.confirm**: Warning (okType: 'warning')
   - **Ação**: Chama `resyncSolicitacao(id)` → message.success → reload

2. **Botão "Remover do Google Agenda"** (ícone: `StopOutlined`, cor: vermelho; `title` com o mesmo texto)
   - **Visível quando**: `gcal_status === 'PUBLISHED' && external_event_id`, fora da linha cancelada na agenda
   - **Modal.confirm**: Danger (okType: 'danger')
   - **Ação**: Chama `cancelSolicitacao(id)` → message.success → reload

3. **Botão "Cancelar evento"** (CON-08 B; ícone: `CloseCircleOutlined`, cor: vermelho; `title` "Cancelar evento")
   - **Visível quando**: `external_event_id` e, ou evento de formação `PUBLISHED` ainda não cancelado, ou linha já cancelada na agenda em `ERROR` (refazer o que falhou, mesmo com o tipo renomeado)
   - **Modal.confirm**: Danger, "Sim, cancelar evento" e "Voltar" para desistir
   - **Ação**: Chama `cancelarNaAgenda(id)` (`POST /cancelar-na-agenda/`) → message.success → reload

**Exemplo de uso**:
```jsx
{showResync && (
  <Button
    size="small"
    type="default"
    icon={<SyncOutlined />}
    onClick={() => handleResync(record.id)}
    title="Reenviar (forçar UPDATE)"
    style={{ color: '#faad14', borderColor: '#faad14' }}
  />
)}

{showCancel && (
  <Button
    size="small"
    danger
    icon={<StopOutlined />}
    onClick={() => handleCancel(record)}
    aria-label={`Remover do Google Agenda: ${rotuloDoEvento(record)}`}
    title="Remover do Google Agenda"
  />
)}
```

### UI: Publicar na agenda (Apoio de Coordenação, #1656)

**Arquivo**: `v2/frontend/src/pages/Solicitacoes/PublicacaoSetorPage.tsx`, rota `/solicitacoes/publicacao`. O gate é a policy `publish_setor_solicitacao` ou `create_solicitation_without_project` (quem cria evento sem projeto publica os próprios; a lista só traz o que ela pode publicar); `use_gcal` não abre esta página, e a Apoio continua sem acesso à Pré-agenda.

Fluxo da Apoio de Coordenação:

1. **Menu**: *Solicitações → Publicar na agenda*. O item só aparece para quem tem `publish_setor_solicitacao` ou `create_solicitation_without_project`. Meus Eventos e a edição do evento levam para cá pelo link *Publicar no Google* quando o evento tem `pode_publicar`.
2. **Conectar uma vez**: no card "Integração Google Calendar", *Conectar conta Google* abre o OAuth com `return_to=/solicitacoes/publicacao`. A conexão é da **própria** conta corporativa dela. Na volta, a página mostra o resultado (`?google=connected` ou `?google=error&reason=…`), limpa a URL e relê o status. O card não oferece escolha de calendário, porque os eventos vão para o calendário oficial da organização, e não mostra a expiração do access token (o refresh token o renova sozinho).
3. **Publicar**: a tabela lista os eventos **aprovados do setor dela, a partir de hoje** (data de Fortaleza), 20 por página: `GET /api/solicitacoes/?status=aprovado&publishable=true&date_from=…&ordering=inicio`. Cada ação pede confirmação antes de chamar a API: *Publicar* (status NONE) e *Tentar de novo* (ERROR sem evento no Google) chamam `/publish/`; *Atualizar no Google* chama `/resync-gcal/`; *Remover do Google* chama `/cancel-gcal/`. Uma linha PENDING não tem ação.
4. **Acompanhar**: a coluna *Google Agenda* mostra Não publicado, Publicando…, Publicado ou Erro, com a mensagem do erro visível na linha. Enquanto alguma linha está PENDING, a página recarrega a lista a cada 5 s; sem PENDING, não há polling.

Os bloqueios vêm de `publish_ready` e `publish_block_reason` em `GET /api/integrations/google/status/`. Sem setor vigente, a página mostra um alerta para pedir o vínculo de gerência à DAT e não oferece conexão. Sem conta conectada, as ações ficam desabilitadas até ela conectar. Com a agenda da organização ainda não configurada, um alerta pede para avisar o Controle.

### Testes

**Cobertura** (`v2/backend/apps/core/tests/test_gcal_cancel_resync.py`):

**14 testes totais**:
- **5 testes helpers (service)**:
  - `test_resync_requires_approved_status`: ValueError se `status != 'aprovado'`
  - `test_resync_resets_hash_and_calls_apply`: Valida reset de hash e chamada de `apply_one`
  - `test_cancel_validates_published`: ValueError se não publicado
  - `test_cancel_deletes_and_clears_fields`: Valida delete + limpeza de campos
  - `test_cancel_oauth_uses_credential_calendar_not_primary`: em OAuth, o cancel apaga no calendário da credencial, não em `primary`

- **2 testes task**:
  - `test_task_cancel_success`: Sucesso com AuditLog
  - `test_task_cancel_not_found`: DoesNotExist tratado

- **7 testes endpoints**:
  - `test_resync_endpoint_requires_approved`: 400 se não aprovado
  - `test_resync_endpoint_success`: 202 + task_id + AuditLog
  - `test_resync_endpoint_requires_permission`: 403 para não-autorizados
  - `test_cancel_endpoint_requires_published`: 409 se não publicado
  - `test_cancel_endpoint_success`: 202 + task_id + AuditLog
  - `test_cancel_endpoint_requires_permission`: 403 para não-autorizados
  - `test_cancel_endpoint_idempotent_404`: 404 tratado como sucesso

**Rodar testes**:
```bash
cd v2/infra
docker compose exec -T web pytest apps/core/tests/test_gcal_cancel_resync.py -v
# ========================= 14 passed =========================
```

### Idempotência

**Cancel é idempotente**: Se o evento já foi deletado do Calendar (404), a operação é tratada como sucesso. Isso permite múltiplas tentativas sem erro.

**Implementação** (`apps/core/services/gcal/sync.py`, função `cancel_solicitacao`):
```python
try:
    _retry_with_circuit_breaker(
        lambda: client.delete(calendar_id, event_id),
        operation_name=f"GCal CANCEL #{s.id}",
    )
except Exception as e:
    # 404/410 = o evento já saiu do Google (idempotência OK), pelo status do erro
    if not _ja_saiu_do_google(e):
        ...
```

> **Circuit breaker** (`apps/core/services/gcal/circuit_breaker.py`, `gcal_breaker`): as chamadas
> ao Google Calendar (create/update/cancel) passam por `_retry_with_circuit_breaker`, que **falha
> rápido** enquanto o circuito está aberto (após uma sequência de falhas), evitando martelar a API.
> A repetição (5xx, 429, limite de velocidade, rede) é a da biblioteca do Google, dentro do cliente
> (`execute(num_retries=...)`); o breaker conta 1 falha por operação, depois dessas repetições (FER-60).
> Só conta falha do Google (5xx, 429, rede, 403 de cota); a credencial recusada de uma pessoa (401, acesso
> revogado), o 403 sem acesso e os erros do pedido (400, 404, 409, 410, 412) não contam e zeram a contagem. Vencida a pausa, uma chamada de teste fecha o circuito se
> der certo (DEF-31). Regra completa: [gcal.spec.md](specs/backend/gcal.spec.md), "Disjuntor do Google".

## 5. Comandos Úteis

### Preview (POST /preview-gcal/)

```bash
# Preview sempre funciona, independente de GCAL_CLIENT
docker compose exec web python manage.py shell
>>> from apps.core.models import Solicitacao
>>> from apps.core.services.gcal_sync_service import build_preview_for_solicitacao
>>> s = Solicitacao.objects.get(id=123)
>>> preview = build_preview_for_solicitacao(s)
>>> print(preview)
```

### Publish via Management Command

> 🔴 **Corrigido em 2026-07-24: o command `sync_calendar` NÃO EXISTE.** Nunca existiu neste
> repositório. Os management commands do Google são `preagenda_to_gcal` (publicação em lote,
> abaixo), `gcal_copia` (cópia Google → sistema, dry-run por padrão), `conferir_gcal_adocao`
> (conferência da adoção do Event ID na virada) e `rotate_gcal_encryption_key` (troca da chave,
> seção 8), todos em `apps/core/management/commands/`:

```bash
# Consultar as opções reais antes de usar
docker compose exec web python manage.py preagenda_to_gcal --help
```

Para publicar uma solicitação específica, o caminho suportado é o endpoint
`POST /api/solicitacoes/{id}/publish/` (gate `CanUseGcal`, `CanPublishSetorSolicitacao`, a Apoio de
Coordenação com setor vigente, ou `CanCreateSolicitationWithoutProject`, quem criou o evento sem projeto), que despacha a task
`task_publish_solicitacao_to_gcal`.

### Testes

```bash
# Rodar todos os testes GCal
docker compose exec web pytest apps/core/tests/test_gcal*.py -v

# Testes específicos
pytest apps/core/tests/test_gcal_publish_apply_blocked.py -v
pytest apps/core/tests/test_gcal_retry_backoff.py -v
pytest apps/core/tests/test_gcal_send_updates.py -v
pytest apps/core/tests/test_gcal_conference_version.py -v
pytest apps/core/tests/test_gcal_meet_link_persist.py -v  # RF06: meet_link persistence
pytest apps/core/tests/test_solicitacao_serializer_meet_link.py -v
```

## 6. Troubleshooting

### Erro: "GCAL_CLIENT não configurado"

**Sintoma:** 409 CONFLICT em `/publish/`

**Causa:** `GCAL_CLIENT=fake` e `apply_blocked=false`

**Solução:**
- Para testes: `apply_blocked=true` no payload
- Para produção: `GCAL_CLIENT=google` no .env

### Erro: "Service Account credentials not found"

**Sintoma:** Exception ao inicializar GoogleCalendarClient

**Causa:** `GOOGLE_SERVICE_ACCOUNT_FILE` ou `GOOGLE_SERVICE_ACCOUNT_JSON` não definidos

**Solução:**
```bash
# Opção 1: Path para arquivo
export GOOGLE_SERVICE_ACCOUNT_FILE=/app/secrets/key.json

# Opção 2: JSON inline
export GOOGLE_SERVICE_ACCOUNT_JSON='{"type":"service_account",...}'
```

**No modo OAuth (produção) não configure a service account.** Esse erro indica que algum caminho ignorou o cliente do operador. Até a correção de 2026-09-28, o dry-run (`{"dry_run": true}` no `/publish/`) fazia isso. Hoje ele usa o cliente OAuth do operador. A nova tentativa depois do circuit breaker (`queue_gcal_sync_retry`) também fazia, até o DEF-32 PR 2 (#2051): hoje ela recebe o operador do publicar e usa o cliente dele; a mensagem antiga, sem o operador, vira erro "Publicação sem operador identificado. Publique de novo pela tela.", e não cai na service account. Desde o DEF-32 PR 2 o `migrate` também confere a combinação: `GCAL_CLIENT=google` com `GCAL_AUTH_MODE=service_account` e sem a credencial é erro (`core.E004`) e para a subida.

### Evento *Publicado* no sistema, mas invisível no Google

**Sintoma:** o evento foi publicado, removido ("Cancelar") e publicado de novo. O sistema mostra *Publicado*, mas o evento não aparece no calendário. Pela API, `events.get` do id `asv2{id}` devolve `"status": "cancelled"`.

**Causa:** o "Cancelar" apaga o evento no Google, e o Google faz soft-delete: o evento fica `cancelled` com o mesmo id. A publicação seguinte encontra esse id, adota o evento e faz `patch`. Até a correção de 2026-09-28 o payload não mandava `status`, e o `patch` deixava o evento cancelado.

**Solução:** hoje o payload sempre manda `"status": "confirmed"`, e publicar de novo volta a mostrar o evento. Isso vale também quando a consulta ao Google falha na republicação (cota, 5xx, rede): o `insert` recebe 409, porque o id já existe, e a publicação faz `patch` em seguida. Para um evento que ficou oculto antes da correção, use "Reenviar" (resync): o resync zera o hash do payload e força um `UPDATE`, que manda o `status` e traz o evento de volta a `confirmed`.

### Evento parado em *Publicando…* (`PENDING`)

**Sintoma:** a linha fica em *Publicando…* por mais de alguns minutos.

**Causa:** desde o DEF-32 o `PENDING` só é gravado junto com a tarefa na fila. Se a fila recusa a tarefa (erro do broker no envio), nada muda e a resposta é 503. Com o Redis inteiro fora, a sessão, que fica no mesmo Redis, não é lida: o pedido é recusado como não autenticado (403), também sem mudar nada. Mesmo assim, a tarefa pode não chegar ao desfecho:

- **O servidor inteiro caiu com a tarefa no meio.** A mensagem não confirmada volta à fila quando vence o prazo do Redis (`visibility_timeout`, 1 hora); se só o processo do worker morreu, volta na hora. A segunda entrega não regrava o que já foi gravado; se o processo morreu entre a escrita no Google e o commit, ela escreve de novo (UPDATE ou ADOPT do mesmo evento, ou DELETE que volta 404/410). O evento não duplica, mas com `GCAL_SEND_UPDATES` diferente de `none` o e-mail pode se repetir.
- **O banco ficou fora por mais de uns 35 minutos.** Quando escapa da tarefa um `OperationalError` ou `InterfaceError` do Django (o banco fora quando a mensagem chega, ou a própria marca de `ERROR` que falha por queda de conexão ou statement timeout de 30 s em produção; deadlock é raro), o Celery roda a tarefa de novo, com esperas de 60, 120, 240, 480, 600 e 600 s (cerca de 35 min). Desde o DEF-32 PR 2 publicar, cancelar e cancelar na agenda não gravam `STARTED`: antes, com o banco fora na entrega, essa gravação falhava antes do corpo da tarefa e o Celery confirmava a mensagem sem rodar. Uma queda curta do banco no meio da tarefa não pede repetição: a marca abre conexão nova e grava `ERROR`. Nenhuma repetição automática escreve num evento que já está no Google: na reexecução do publicar, o evento que já está lá (inclusive o que a 1ª execução criou antes de o commit falhar) volta para a pessoa, com "O Google Agenda estava fora do ar. Confira o evento e publique de novo pela tela."; o cancelar e o cancelar na agenda repetem o que a pessoa pediu (o DELETE e a marca no título). A linha fica `PENDING` quando as repetições se esgotam ou quando a marca falha com outro erro de banco (`IntegrityError`, `DataError`, `ProgrammingError`).
- **Queda dura da VM01 com a tarefa dentro da trava da linha.** A trava fica no PostgreSQL até ele notar o cliente morto (cerca de 2 horas com o padrão do Linux). Nesse intervalo o reenvio responde 409 (`linha_ocupada`; no lote, item em `errors`) e a mensagem devolvida pode se esgotar no `autoretry_for`.

Para achar: linha em `PENDING` há mais de 15 min por `gcal_last_sync_at`, e nada em `unacked` nem na fila no Redis da fila (DB 1, `ZCARD unacked_index` e `LLEN celery` em 0, sem imprimir o conteúdo).

**Solução:** decidir pelo registro mais recente da linha no `AuditLog` (`details.solicitacao_id`) entre as ações do Google: `PUBLISH_GCAL_REQUESTED`, `RESYNC_GCAL_REQUESTED`, `CANCEL_GCAL_REQUESTED`, `CANCELAR_NA_AGENDA_REQUESTED`, `PUBLISH_GCAL`, `CANCEL_GCAL`, `CANCELAR_NA_AGENDA` e `PUBLISH_GCAL_ERROR`. A regra vale para linha marcada por qualquer versão, antes ou depois do DEF-32, com três limites da versão anterior listados em [gcal.spec.md](specs/backend/gcal.spec.md) («Linha parada em `PENDING`»). Três casos dessas ações não contam, porque podem ser gravados depois de um "Tirar do Google" com a linha ainda em `PENDING`: a prévia (`details.dry_run` verdadeiro), o erro da nova tentativa depois do disjuntor (`details.operation` igual a `retry`; ela só age em linha `ERROR`, e o `GCAL_RETRY_SUCCESS` dela nem entra na lista) e o `PUBLISH_GCAL` com `details.action` igual a `SKIP`, que a versão anterior ao DEF-32 gravava sem tirar a linha de `PENDING`. A cópia do Google, a aprovação e a edição também não contam. No shell do Django (`python manage.py shell`, só leitura), com o id da linha em `ID`:

```python
from apps.core.models import AuditLog, Solicitacao
ID = int(ID)
s = Solicitacao.objects.get(pk=ID)
print(s.gcal_status, bool(s.external_event_id), s.cancelado_na_agenda)
assert s.gcal_status == "PENDING", "a linha não está em PENDING: conferir o ID"
ACOES = ["PUBLISH_GCAL_REQUESTED", "RESYNC_GCAL_REQUESTED", "CANCEL_GCAL_REQUESTED",
         "CANCELAR_NA_AGENDA_REQUESTED", "PUBLISH_GCAL", "CANCEL_GCAL", "CANCELAR_NA_AGENDA",
         "PUBLISH_GCAL_ERROR"]
conta = lambda r: not r.details.get("dry_run") and r.details.get("operation") != "retry" and not (
    r.action == "PUBLISH_GCAL" and r.details.get("action") == "SKIP")
regs = AuditLog.objects.filter(details__solicitacao_id=ID, action__in=ACOES).order_by("-created_at", "-id")
ultimo = next((r for r in regs if conta(r)), None)
print(ultimo.action if ultimo else "nenhum registro")
```

O `int()` e a conferência da linha vêm antes de propósito: o filtro do JSON compara também o tipo, e o id em texto (`"123"`) não casa com o número gravado. Sem eles, um id em texto ou errado imprimiria "nenhum registro", que manda reenviar. Com eles, um id errado para em erro (`DoesNotExist` ou a linha fora de `PENDING`). "Nenhum registro" só vale com a linha confirmada em `PENDING`. O filtro dos três casos fica no Python: `exclude()` sobre uma chave do JSON também tiraria os registros que não têm a chave.

- **A linha tem `cancelado_na_agenda` (o `print` mostra `True`), ou o mais recente é `CANCELAR_NA_AGENDA_REQUESTED`, ou `PUBLISH_GCAL_ERROR` com `details.operation` igual a `cancelar_na_agenda`:** é um cancelamento na agenda parado (CON-08). Refazer por `POST /api/solicitacoes/{id}/cancelar-na-agenda/`, que aceita linha `PENDING` com `external_event_id` e não repete o marcador se ele já estiver no título. Linha cancelada na agenda **nunca** se reenvia nem se tira do Google: os dois a recusam. Exceção: o `PUBLISH_GCAL_ERROR` com `details.cancelado_na_agenda_desfeito` (Event ID adotado que o Google não acha) não é cancelamento parado. A marca já saiu, e refazer pelo cancelar-na-agenda daria o mesmo erro: conferir no Google se o evento existe com outro id ou em outro calendário e, se não existe mais, Tirar só do Google (404 e 410 contam como sucesso e soltam a linha). A linha ainda marcada cujo evento adotado não existe mais no Google (foi marcado e depois purgado ou movido) também não fica presa: o Excluir a apaga e responde 200 com um aviso (decisão do dono P5, 24/11/2026), desde que o Cancelar dela tenha terminado (`PUBLISHED`, ou um `CANCELAR_NA_AGENDA` com `resultado`); sem isso, o Excluir recusa e o refazer do Cancelar desfaz a marca.
- **O mais recente é `CANCEL_GCAL_REQUESTED`:** é um "Tirar do Google" parado. **Nunca** reenviar nem reaplicar. Isso desfaz a remoção e pode trazer de volta o evento já apagado: o delete do Google é soft-delete, e o UPDATE manda `status: confirmed`. Esperar só serve se a mensagem ainda está em `unacked` ou na fila (`LLEN celery` maior que 0), e leva até cerca de 1 hora. A linha achada pelo "Para achar" não tem mensagem para voltar: refazer o cancelamento já, por `POST /api/solicitacoes/{id}/cancel-gcal/`, que aceita linha `PENDING` com `external_event_id`. A tela não tem esse botão para linha em `PENDING`. Se alguém reenviou em lote por cima do "Tirar do Google" ainda em andamento, o lote não deixou registro e a regra lê o cancelamento: fica o lado que não devolve ao Google o que alguém mandou tirar.
- **Qualquer outro caso, inclusive sem nenhum registro:** o pedido parado é de publicar, reenviar ou reaplicar (o lote não grava `*_REQUESTED`, por isso pode não haver registro dele). Reenviar pela Pré-agenda: o reenvio aceita linha em `PENDING`, o pedido novo substitui o antigo, e a mensagem antiga, quando voltar, devolve `SKIP`. Ele força o UPDATE e, com `GCAL_SEND_UPDATES` diferente de `none`, manda e-mail aos convidados externos mesmo sem mudança. O reaplicar não serve aqui: ele recusa linha em `PENDING` (`operacao_em_andamento`).
- **Evento que já terminou:** o reenvio e o reaplicar recusam (`evento_passado`). O cancelamento parado ainda sai pelo cancel-gcal, que não olha a data, se a linha tem `external_event_id`. Nos outros casos, conferir no Google se o evento existe (pelo `external_event_id` ou pelo id `asv2{id}`) e passar a linha para `ERROR` pelo admin, onde `gcal_status` é editável (o `external_event_id` é só leitura). A linha parada não tem nova tentativa na fila.

### Erro: "Não foi possível enviar o pedido para a fila de publicação"

**Sintoma:** publicar, reenviar ou tirar do Google responde **503** (`fila_indisponivel`); no lote, o item da vez e os seguintes voltam em `errors` com esse código.

**Causa:** a fila (Redis) recusou a tarefa (erro do broker no envio). Outro erro no envio, de código, não cai aqui: a resposta é 500, também sem mudar a linha, e o traceback fica no log do `web`.

**Solução:** nada foi alterado (a linha não fica `PENDING`); repetir a ação quando o Redis voltar. O erro cru fica no log do `web`, evento `gcal_fila_indisponivel`.

### Erro: "Sua conexão com o Google expirou ou foi removida"

**Sintoma:** o status Google do evento fica *Erro* com essa mensagem (antes ele ficava preso em PENDING).

**Causa:** a credencial Google de quem publicou/cancelou não existe mais ou foi revogada — por exemplo, refresh token emitido com o app OAuth em modo Teste, que vence em 7 dias.

**Solução:** a pessoa desconecta e conecta a conta Google de novo e repete a ação. O erro cru fica no `AuditLog` (`PUBLISH_GCAL_ERROR`, `details.error`).

### Aviso: conta Google desconectada pelo sistema (`reconnect_required`)

**Sintoma:** `GET /api/integrations/google/status/` responde `connected=false` e `reconnect_required=true`; o Controle vê a pessoa em `google_reconnect.users` no `GET /api/gcal/dashboard/alerts/summary/`.

**Na tela:** na Pré-agenda e na página "Publicar na agenda", o card do Google mostra acima de "Conectar conta Google" o aviso "O Google revogou o acesso da sua conta ao sistema, então ela foi desconectada. Conecte de novo para voltar a publicar."; o Controle recebe um toast (o polling de alertas do GCal liga para o Controle) com os nomes (até 3 e "e mais N"), repetido só quando a lista de pessoas muda. O card não alarma mais pela validade do access token de 1h ("Expirado"/"Expira em N dias"): o refresh token o renova sozinho.

**Causa:** o Google recusou o refresh token (`invalid_grant`): acesso revogado na conta Google, app OAuth em modo Teste (token vence em 7 dias), token sem uso por 6 meses ou conta suspensa. O sistema apagou a credencial e gravou `AuditLog` `GOOGLE_DISCONNECT` com `details.status="auto_removed"`. Quem detecta é o job diário `probe_google_credentials` (05:00) ou o próprio publish/cancel.

**Solução:** a pessoa conecta a conta Google de novo. Não precisa "Desconectar" antes, porque não há credencial. O aviso some no próximo status: o `GOOGLE_CONNECT` do callback passa a ser o último evento. Para investigar, procure o `GOOGLE_DISCONNECT` com `details.status="auto_removed"` da pessoa no `AuditLog`.

Erro de rede ou 5xx do Google no job **não** remove a credencial. Aparece só no log do worker, sem e-mail: `probe_google_credentials: credencial #N (usuario #M) mantida; refresh falhou (<TipoDoErro>)`. O resumo da execução (`{"ok", "removed", "errors"}`) sai em WARNING quando há remoção ou erro. Se o aviso nunca aparece para ninguém, confira se o beat e o worker estão de pé: com eles parados o job não roda.

### Erro: "O Google recusou o acesso ao calendário da organização"

**Causa:** a conta Google de quem agiu recebeu 403/404 no calendário (sem permissão de edição, ou calendário não compartilhado com ela).

**Solução:** compartilhar o calendário da organização com a conta (ou com o Grupo Google dela) com a permissão "Fazer alterações nos eventos" e repetir a ação.

### Erro: "O Google Agenda limitou os pedidos por um tempo" ou "atingiu o limite de uso"

**Causa:** o Google respondeu 429, ou 403 com motivo de cota (`rateLimitExceeded`, `userRateLimitExceeded`, `quotaExceeded`, `dailyLimitExceeded`; o motivo fica em `details.error` do `PUBLISH_GCAL_ERROR`). Não é falta de acesso: antes do DEF-32 PR 2 esse 403 saía como "O Google recusou o acesso ao calendário da organização". Desde a revisão do PR 2 a cota também aparece no Excluir, no Tirar do Google e no Cancelar na agenda, que antes a confundiam com falta de acesso na conferência do calendário. O 403 de outro motivo ou sem motivo legível segue com o texto de acesso.

**Solução:** com "limitou os pedidos" (`rateLimitExceeded`, `userRateLimitExceeded`, 429), esperar alguns minutos e repetir a ação. Com "atingiu o limite de uso" (`dailyLimitExceeded`, `quotaExceeded`), repetir só mais tarde: a cota diária volta no dia seguinte, no horário do Google, e cada tentativa antes disso gasta mais cota. Se acontece com frequência, conferir no Google Cloud Console (APIs e serviços, cotas da Calendar API) o uso do projeto. No Excluir, o mesmo caso responde "Nada foi excluído." com o texto da cota.

### Erro: "O Google Agenda seguiu falhando e o sistema parou de tentar sozinho"

**Causa:** a publicação caiu no disjuntor do Google (falhas seguidas), e a nova tentativa automática (`queue_gcal_sync_retry`) repetiu a cada minuto até o limite (10 repetições) sem o Google voltar. Desde a rodada 2 da revisão do PR 2 ela também repete a queda que chega crua (5xx, 429, timeout, queda de conexão) e a rede ou o 5xx na renovação do token. Se a causa foi o limite de uso diário, que também abre o disjuntor, só volta no dia seguinte. Ela grava o `PUBLISH_GCAL_ERROR` com `details.operation` igual a `retry` e o texto na linha (DEF-32 PR 2; antes desistia sem registro).

**Solução:** publicar de novo mais tarde (no limite de uso diário, só no dia seguinte). A linha está em `ERROR` e aceita o Publicar. Não decida pelo `GET /api/gcal/circuit-breaker/`: ele mostra só o disjuntor do processo web, e a tentativa roda no worker, cada processo com o seu. O sinal do worker está no log dele (`docker compose logs worker`): `Circuit breaker still open` ou `requeing` enquanto ele espera.

### Erro: "A nova tentativa automática não foi feita porque o evento mudou"

**Causa:** depois da falha que enfileirou a nova tentativa, o evento deixou de estar aprovado (a edição de um campo material o devolve para aprovação) ou ficou sem o Nº da formação. A tentativa não chama o Google: antes da revisão do PR 2 ela apagaria lá o evento que ninguém mandou tirar.

**Solução:** conferir o evento, aprovar de novo se for o caso, e publicar pela tela.

### Erro: "A nova tentativa automática não foi feita: o evento já terminou" (ou "foi cancelado na agenda")

**Causa:** o evento terminou durante a espera, ou foi cancelado na agenda. A entrada recusa os dois sempre, então não há o que publicar de novo.

**Solução:** nenhuma pela tela. O Google ficou com a versão de antes da falha. Se ela precisar mudar, a mudança é feita direto no Google Agenda.

### Erro: "O Google Agenda estava fora do ar. Confira o evento e publique de novo pela tela."

**Causa:** uma publicação caiu no disjuntor do Google, e a nova tentativa automática achou um caso que não decide sozinha. Ela só cria evento novo: se o evento já estava no Google (Reenviar, Reaplicar, atualização), se o `asv2{id}` já existe lá (apagado, editado direto no Google ou tirado antes pelo próprio sistema) ou se o Google respondeu que o id já existe (409), ela não escreve nada (recorte das rodadas 3 e 4 da revisão do PR 2).

**Solução:** conferir o evento e publicar de novo pela tela quando o Google voltar.

### Erro: "403 Forbidden" na Google Calendar API

**Causa:** Service Account não tem permissão no calendário

**Solução:**
1. Abra Google Calendar
2. Compartilhe calendário com email da SA
3. Permissão: "Fazer alterações em eventos"

### meet_link não está sendo gerado

**Checklist:**
- ✅ `conferenceDataVersion=1` está sendo passado? (ver `gcal_google_client.py`)
- ✅ Payload inclui `conferenceData`? (ver `_build_payload` com `enable_meet=True`)
- ✅ Response do Google inclui `hangoutLink`? (verificar logs)
- ✅ `s.meet_link` está sendo persistido? (ver `upsert_one` em `apps/core/services/gcal/sync.py`; a gravação de `s.meet_link` fica nos branches INSERT e UPDATE de `upsert_one`)

**Debug:**
```python
# Verificar payload
from apps.core.services.gcal_sync_service import build_event_payload
payload = build_event_payload(s, enable_meet=True)
print(payload['conferenceData'])  # Deve existir

# Verificar response
# Adicionar logging em gcal_google_client.py:
logger.info(f"GCal response: {result}")
```

## 7. Referências

- [Google Calendar API - Events.insert](https://developers.google.com/calendar/api/v3/reference/events/insert)
- [Google Calendar API - Conference Data](https://developers.google.com/calendar/api/v3/reference/events#conferenceData)
- [Service Account Authentication](https://developers.google.com/identity/protocols/oauth2/service-account)
- Detalhes de `GCAL_SEND_UPDATES` (validação fail-fast + uso no client): seção 2 deste guia — conteúdo consolidado do antigo `v2/backend/GCAL_SEND_UPDATES.md` (arquivado em `_archive/`).

## 8. Criptografia de Tokens OAuth (SEC-011)

### Visão Geral

Tokens OAuth (access/refresh) são criptografados em repouso usando **Fernet** (AES-128-CBC + HMAC-SHA256) via `GCAL_ENCRYPTION_KEY`.

### Configuração por Ambiente

| Ambiente       | Comportamento                                                             |
| -------------- | ------------------------------------------------------------------------- |
| **Produção**   | `GCAL_ENCRYPTION_KEY` obrigatória. Ausência causa `ValueError` (fail-fast) |
| **Dev/Staging** | Fallback para chave derivada de `SECRET_KEY` com warning no log           |

### Rotação de Chave

A troca é sem parada (FER-59, `MultiFernet`). `GCAL_ENCRYPTION_KEY` é a chave principal: cifra e decifra.
`GCAL_ENCRYPTION_KEY_FALLBACKS` (opcional) lista chaves antigas, separadas por vírgula, que só decifram.
As duas chegam a web, worker, beat e migrate pelo mesmo `stack.env`.

```bash
# 1. Gerar nova chave Fernet (fora do servidor; guardar no gerenciador de senhas)
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"

# 2. No Portainer: só acrescentar GCAL_ENCRYPTION_KEY_FALLBACKS=<nova> (a principal segue a antiga);
#    atualizar a stack. Assim todo container já sabe abrir o que a nova cifrar.

# 3. No Portainer: GCAL_ENCRYPTION_KEY=<nova> e GCAL_ENCRYPTION_KEY_FALLBACKS=<antiga>; atualizar a stack.
#    Enquanto os containers são recriados, os velhos abrem a nova (passo 2) e os novos abrem a antiga.

# 4. Recifrar tudo com a principal (uma transação; se uma credencial não abrir, nada é gravado)
python manage.py rotate_gcal_encryption_key

# 5. Tirar GCAL_ENCRYPTION_KEY_FALLBACKS no Portainer e atualizar a stack.
```

O comando não recebe chave por argumento e nunca a imprime. A rotação cria entrada no AuditLog com ação
`GCAL_ENCRYPTION_KEY_ROTATION` (`credentials_updated`, `credentials_from_fallback` e `fallbacks_count`,
sem chave). O comando só manda seguir para o passo 5 quando tudo indica que a chave mudou. Ele avisa e
**não** manda tirar FALLBACKS em três casos: não há FALLBACKS; a principal também está em FALLBACKS; ou
nenhuma credencial estava cifrada com uma chave de FALLBACKS (passo 3 não aplicado naquele container, ou
tudo já recifrado). Nos três, conferir o passo 3 antes de qualquer coisa.

Antes do passo 5, conferir que o comando terminou com sucesso: tirar a chave antiga antes disso deixa
ilegível o que não foi recifrado. **Se o passo 4 falhar**, nada foi gravado e a stack segue funcionando
com as duas chaves; o log diz qual credencial (`pk`) não abre. Corrija ou peça reconexão dessa pessoa e
rode de novo. Para desistir, volte ao estado do passo 2 (principal antiga, nova em FALLBACKS) e **mantenha
a nova em FALLBACKS**: no estado do passo 3 os tokens renovados já foram gravados com ela.

**Guarde a chave antiga** (fora do servidor, no gerenciador de senhas) até vencer a retenção dos backups
feitos antes da troca (7 dias por padrão, `BACKUP_OPERATIONS.md`). Para restaurar um desses backups, ponha
a antiga de volta em `GCAL_ENCRYPTION_KEY_FALLBACKS`, atualize a stack, rode o passo 4 de novo e só tire
FALLBACKS quando o comando mandar (os tokens restaurados seguem cifrados com a antiga até a rotação).

**A troca de chave não invalida os tokens no Google.** Se o motivo é vazamento do banco ou de um backup
junto com a chave, quem tem a cópia ainda consegue usar os refresh tokens: além da troca, as pessoas
precisam desconectar e reconectar a conta Google (ou revogar o acesso do app na conta Google delas).

### Arquivos Relevantes

- `apps/core/services/oauth/token_manager.py` — encrypt/decrypt/rotate
- `apps/core/management/commands/rotate_gcal_encryption_key.py` — comando
- `apps/core/models/integracao.py` — GoogleOAuthCredential (BinaryField)
- `apps/core/tests/test_google_oauth.py` — testes de encrypt/decrypt/rotation
- `apps/core/tests/test_gcal_key_rotation.py` — chave antiga em FALLBACKS, atomicidade e comando (FER-59)

## 9. Histórico

- **PR19** (RF05/RF06): Implementação inicial (GCal + Meet integration)
- **2025-10-23**: Guia criado
- **2025-10-28**: Adicionado componente MeetLink reutilizável e testes de persistência
- **2025-10-30**: Fase 4 completa (Resync/Cancel) - 13 testes backend, endpoints DRF, UI PreAgenda
