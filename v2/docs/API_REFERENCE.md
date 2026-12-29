# 📡 API Reference — Aprender Sistema v2

**Última Atualização**: 2026-09-29 (PR A: `/me/.gerencias`, nomes da gerência, `gerencia_id`; última varredura de veracidade 2026-07-24)
**Base canônica**: `/api`
**ViewSets registrados no router**: 22 (bloco `router.register(...)`, `v2/backend/apps/core/urls.py`)
**Contagem total de endpoints**: não re-derivada nesta varredura — a fonte
executável é o schema OpenAPI em `/api/schema/`.

> Esta referência é **curada**, não gerada. Ela cobre os endpoints de uso
> corrente; não é a lista exaustiva de rotas. Para o inventário completo e
> sempre atualizado, use `/api/schema/` (drf-spectacular).
> Para "quem pode o quê", o SSOT é [rbac_authorization_matrix.md](rbac_authorization_matrix.md);
> aqui registramos apenas a **permission class / capability** que cada rota exige.

> **Legenda de Status**: ![Stable](https://img.shields.io/badge/-stable-green) Estável | ![Beta](https://img.shields.io/badge/-beta-yellow) Beta | ![Deprecated](https://img.shields.io/badge/-deprecated-red) Deprecated | ![Internal](https://img.shields.io/badge/-internal-gray) Interno

---

## Status dos Endpoints (badges)

| Badge | Significado | Uso |
|-------|-------------|-----|
| **Stable** (verde) | Endpoint estável, sem mudanças planejadas | Maioria dos endpoints |
| **Beta** (amarelo) | Pode mudar sem aviso prévio | Features novas |
| **Deprecated** (vermelho) | Será removido na próxima versão | Endpoints antigos |
| **Internal** (cinza) | Uso interno, não documentado publicamente | Admin tools |

### Critérios de classificação

#### Stable

- Endpoint em produção há mais de 30 dias
- Contrato de API não mudou nas últimas 3 releases
- Cobertura de testes > 80%

#### Beta

- Feature nova ou experimental
- Pode ter breaking changes sem deprecation period
- Feedback de usuários ainda sendo coletado

#### Deprecated

- Será removido em versão futura
- Alternativa documentada disponível
- Período de deprecation: mínimo 1 release

#### Internal

- Uso apenas por ferramentas internas
- Não coberto por garantias de estabilidade
- Pode mudar a qualquer momento

---

## 🧭 Política Canônica de Rotas

- **Base path canônico oficial**: `/api/`
- **Alias deprecated**: `/api/v1/` (retorna headers `Deprecation: true` + `Sunset`)

Regras:

- Toda documentação nova deve usar `/api/*`.
- Todo código novo (frontend/backend/tests/scripts) deve usar `/api/*`.
- CI bloqueia novas referências a `/api/v1/` fora do allowlist (#796).
- `/api/v1/*` existe apenas para compatibilidade e será removido após a janela de deprecação.

### Plano de corte do `/api/v1/` (#797)

| Fase | Data | Ação |
|------|------|------|
| Deprecation headers | 2026-04-15 | Headers RFC 8594 em todas as respostas `/api/v1/` |
| CI guard rail | 2026-04-15 | Bloqueia novo código com `/api/v1/` |
| Service worker migrado | 2026-04-15 | SW usa `/api/` (cache v3 força refresh) |
| Monitoramento | 2026-04-15 a 2026-06-14 | Observar se há tráfego residual em `/api/v1/` |
| Remoção do alias | Após 2026-06-14 | Remover `path("api/v1/", ...)` de `config/urls.py` |

**Estado em 2026-07-24**: o alias **ainda existe** — a rota `api/v1/` (namespace `core-v1`) em `v2/backend/config/urls.py`
mantém `path("api/v1/", include("apps.core.urls", namespace="core-v1"))`. A última
linha do plano acima está pendente.

Observação:

- Quando um endpoint aparecer como `/alguma-rota/` nesta referência, ele é relativo ao base path canônico (`/api/alguma-rota/`).

---

## 🔐 Autenticação

Autenticação é por **session cookie**. Os únicos endpoints `AllowAny` sob `/api/`
são `/auth/login/`, `/csrf/`, `/readyz/` e `/version/`. Todo o resto exige sessão
autenticada — e a maior parte exige, além disso, uma **capability**.
Atenção: `/auth/ping/` e `/api/features/` **não** são públicos (ver as seções
correspondentes).

### Endpoints de Auth

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| POST | `/auth/login/` | ![Stable](https://img.shields.io/badge/-stable-green) | Login com `username` (CPF) + `password` | AllowAny |
| POST | `/auth/logout/` | ![Stable](https://img.shields.io/badge/-stable-green) | Logout e invalidação de sessão | IsAuthenticated |
| GET | `/csrf/` | ![Stable](https://img.shields.io/badge/-stable-green) | Obter CSRF token | AllowAny |
| POST | `/auth/ping/` | ![Stable](https://img.shields.io/badge/-stable-green) | Keep-alive de sessão (CP5) | IsAuthenticated |
| GET | `/me/` | ![Stable](https://img.shields.io/badge/-stable-green) | Dados do usuário logado + RBAC | IsAuthenticated |
| GET | `/me/policies/` | ![Stable](https://img.shields.io/badge/-stable-green) | Policies públicas do usuário (SSOT do frontend) | IsAuthenticated |
| GET | `/me/events/` | ![Stable](https://img.shields.io/badge/-stable-green) | "Meus Eventos": criados pelo usuário (qualquer status), de que é o coordenador responsável (qualquer status se coordena a gerência do projeto; só aprovados se foi apenas nomeado), aprovados em que participa, os da gerência onde é GERENTE e os aprovados da gerência onde é APOIO; cada linha traz `meu_papel` e, no que ele criou ou responde, `acoes`; `?q=` e `?status=` filtram a lista toda | IsAuthenticated |
| POST | `/me/change-password/` | ![Stable](https://img.shields.io/badge/-stable-green) | Troca de senha self-service | IsAuthenticated |

**Troca obrigatória de senha (primeiro acesso).** `GET /me/` inclui `deve_trocar_senha`
(bool): `true` quando a senha em uso foi definida por um administrador (`POST`/`PATCH
/usuarios-admin/` com `password`, por alguém que não a própria pessoa). Enquanto estiver
`true`, a API só aceita `GET /me/`, `GET /csrf/`, `POST /me/change-password/`,
`POST /auth/logout/` e `POST /auth/login/` (entrar de novo não desliga a marca); qualquer
outra rota (inclusive `/api/v1/*` e `/admin/`) responde `403` com `code: PASSWORD_CHANGE_REQUIRED`. `POST /me/change-password/`
(`old_password`, `new_password`) desliga a marca e mantém a sessão; a senha nova tem de ser
diferente da atual e da recebida no primeiro acesso (também em trocas futuras), ter 8+ caracteres, não ser só números nem senha comum e não parecer com
nome, CPF ou e-mail da pessoa (erros em `errors.old_password` / `errors.new_password`). O
campo não é gravável por nenhuma rota. Regra completa:
[rbac.spec](./specs/backend/rbac.spec.md).

**Limite de tentativas.** `POST /auth/login/` e `GET /csrf/` respondem `429` com
`code: THROTTLED` e cabeçalho `Retry-After` (segundos). Senha errada e bloqueio por
tentativas respondem o mesmo `400` genérico (o bloqueio não é revelado).

`GET /me/` inclui `gerencias: [{id, rotulo, papeis[]}]` (PR A, 2026-09-29): vínculos
`EquipeGerencia` vigentes (`vigentes_em()`) em gerência ativa, um item por gerência,
ordenados pelo `rotulo`. É por ele que a Grade Mensal escolhe a gerência de quem não tem
`view_all_availability`. `setores` e `is_superintendencia` não mudaram (continuam vindo dos
grupos); `can_approve_super` espelha a policy `access_solicitation_approvals` (SSOT
`policies.py::solicitation_approval_basis`). Construído em `views_basic.py` (`_gerencias_do_vinculo`).

### Headers Obrigatórios

```http
Content-Type: application/json
X-CSRFToken: <csrf_token>
Cookie: sessionid=<session_id>
```

---

## 📋 Solicitações

### CRUD Principal

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| GET | `/api/solicitacoes/` | ![Stable](https://img.shields.io/badge/-stable-green) | Listar solicitações (paginado, queryset com escopo) | IsAuthenticated |
| POST | `/api/solicitacoes/` | ![Stable](https://img.shields.io/badge/-stable-green) | Criar nova solicitação (`municipio` sempre obrigatório; `projeto` obrigatório quando o tipo de evento leva projeto: ausente ou `null` → 400 no campo, `null` no PATCH/PUT também. No tipo que não leva projeto (`exige_projeto=false`, evento sem projeto de 17/12/2026) `projeto`, `projeto_2` e `projeto_3` ficam de fora e o setor vai em `gerencia`). `projeto_2` e `projeto_3` opcionais e nulos (vale também no PUT, no PATCH e em cada item do `lote`; PATCH sem a chave não mexe na vaga). Desde o VIR-17 F (02/12/2026), quando o conjunto muda, só os combos da lista passam, no máximo dois: o par fora da lista dá 400 em `projeto_2`, e o 3º preenchido, 400 em `projeto_3`. Regra do grupo, combos e reaprovação nos adendos da PA-04 em `specs/domain/politica-aprovacao.spec.md` | `HasPerm("create_solicitation") \| HasPerm("create_solicitation_without_project")`; o serializer exige a capacidade do **tipo** de cada evento (403 sem ela) |
| GET | `/api/solicitacoes/{id}/` | ![Stable](https://img.shields.io/badge/-stable-green) | Detalhes de uma solicitação (inclui, só leitura, `historico_marcado`, `historico_marcado_em` e `historico_marcado_motivo`: evento até 31/12/2026 marcado como histórico, VIR-17 D; também na lista, fora de Meus Eventos e do CSV do Google) | IsAuthenticated |
| PUT | `/api/solicitacoes/{id}/` | ![Stable](https://img.shields.io/badge/-stable-green) | Atualizar solicitação completa | `IsOwnerOrPrivileged` |
| PATCH | `/api/solicitacoes/{id}/` | ![Stable](https://img.shields.io/badge/-stable-green) | Atualizar parcialmente | `IsOwnerOrPrivileged` |
| DELETE | `/api/solicitacoes/{id}/` | ![Stable](https://img.shields.io/badge/-stable-green) | Excluir solicitação (204; 200 com `aviso` quando o evento já cancelado na agenda não foi achado no Google, ou quando o evento de formação já não estava no Google e nada foi marcado) | `PodeExcluirSolicitacao` |
| POST | `/api/solicitacoes/lote/` | ![Stable](https://img.shields.io/badge/-stable-green) | Criar de 1 a 10 eventos numa transação (tudo ou nada). Corpo `{"eventos": [<payload do POST de 1 evento>, ...]}`; 201 `{"eventos": [{"indice", "id", "status"}]}`; 400 `lote_invalido` com `errors.itens[]` = `{indice, code, detail, errors? \| blocked_participants? \| alertas?}`; `confirmar_alertas: [chave]` (uma lista para o lote) confirma o choque de horário que só avisa | o mesmo do `POST` de 1 evento: `create_solicitation` ou `create_solicitation_without_project`, conferida por tipo |
| GET | `/api/solicitacoes/eventos-anteriores/` | ![Stable](https://img.shields.io/badge/-stable-green) | "Carregar de um evento que já aconteceu" (Nova Solicitação). Query `municipio_id` e `projeto_id` obrigatórios (ausente ou inválido → 400), `projeto_2_id` opcional (a outra metade do combo). Só leitura: até 30 eventos aprovados e já realizados daquele município e projeto, do mais novo para o mais antigo, `{eventos: [{id, inicio, encontro, tipo_evento, segmento, local, is_online, projetos, historico, formadores, coordenadores, quantidade_formadores, quantidade_coordenadores, fora: [{papel, motivo, nome?}]}], tem_mais}` (o Nº da formação não é sugerido: a pessoa digita). Projeto fora do que a pessoa pode criar → 200 com a lista vazia. Nunca leva login, CPF nem e-mail. Regras em `specs/backend/solicitacao-approval.spec.md` | `create_solicitation` |
| POST | `/api/solicitacoes/validate/` | ![Stable](https://img.shields.io/badge/-stable-green) | Validar payload antes de criar | `create_solicitation` ou `manage_admin_registries` |

Gates em `SolicitacaoViewSet.get_permissions` (`views_solicitacao.py`). `IsOwnerOrPrivileged` é object-level:
libera o dono do registro **ou** quem tem `edit_solicitation_as_owner_or_privileged` **dentro do escopo**
(`user_can_access_solicitacao`). Com essa capacidade e o papel COORDENADOR vigente na gerência do projeto, o
coordenador responsável (`coordenador`) vale como dono do evento criado em nome dele (desde 14/12/2026): está no
escopo de leitura e em `?mine=true`. A gerência da Superintendência por vínculo vê tudo, mas só edita/exclui
as próprias e as do alcance dela, que é o fluxo SUPER da Superintendência mais as gerências de um 2º
vínculo de GERENTE dela (fora: 403), e só cria ou move para projeto desse alcance (fora: 400 em
`projeto`) — regra do dono, 2026-09-30.

`PodeExcluirSolicitacao` (só o `DELETE`) é o `IsOwnerOrPrivileged` e mais: quem tem `operate_preagenda`
(Controle e DAT) exclui qualquer uma (desde 14/12/2026), e a Apoio de Coordenação exclui o evento de outra
pessoa que já está no Google, na gerência dela. As recusas do `perform_destroy` valem para todos.

> **Evento sem projeto (17/12/2026)**: o `POST` (e o `lote`) aceita `create_solicitation` **ou**
> `create_solicitation_without_project`, e o serializer exige a capacidade do **tipo** de cada evento. Tipo com
> `exige_projeto=false` (item de `/api/lookup/tipos-evento/`; formação nunca) vai sem `projeto`, `projeto_2` e
> `projeto_3`, com `gerencia` (id do setor; só vale um setor onde a **função** da pessoa tem a capacidade: com um só,
> ele vale sozinho; com vários, a escolha é obrigatória; setor onde ela tem vínculo e a função não tem a capacidade é
> 403, e setor sem vínculo é 400) e nasce `aprovado`, do setor de quem criou, só com quem criou. O superusuário
> escolhe qualquer setor ativo. `GET /api/solicitacoes/?flow=SEM_PROJETO` é a 3ª lista da Pré-agenda. O JSON do
> evento ganha `gerencia`, `gerencia_nome`, `sem_projeto` e `tipo_evento_exige_projeto`; `GET /api/me/` ganha
> `lotacoes` (os setores onde a pessoa cria evento sem projeto, o que a tela oferece como escolha). **Quem publica**:
> Controle e DAT (`use_gcal`), a Apoio do setor do evento e **quem criou o evento** (decisão do Projeto, só para este
> evento; autoria mais a capacidade, não `publish_setor_solicitacao`): as 5 ações da agenda e os 4 endpoints OAuth da
> própria credencial aceitam a capacidade na porta, e a guarda de objeto (`can_publish_solicitacao`) limita ao evento
> sem projeto dela. Quem publicou também o exclui (D25). **Quem edita**: quem criou, a gestora (GERENTE) do setor, o
> DAT e o superusuário (o Controle não edita, só exclui); o evento no Google se edita com os limites de `gcal.spec.md` («Editar evento que está no Google»), e a mudança vai para a agenda no reenvio. Ver
> [`evento-sem-projeto.spec.md`](./specs/backend/evento-sem-projeto.spec.md).

> **PA-01 / fluxo**: o status inicial **não é sempre `pendente`**. `perform_create`
> delega a `resolve_initial_status(projeto=..., sem_compra=...)` (`services/solicitacao_create.py`): se o
> par município+projeto não tem compra que o libere e quem cria não é isento (superuser ou capacidade de
> isenção), o evento nasce `pendente` em qualquer fluxo (pedido do dono, 03/11/2026). Fora desse caso,
> `fluxo=SUPER` nasce `pendente` e `fluxo=NAO_SUPER` nasce `aprovado` (`SolicitacaoViewSet.perform_create`, `views_solicitacao.py`).

> **Responsável e perguntas (decisão do dono, 05/10/2026)** — detalhe em
> [`solicitacao-approval.spec.md`](specs/backend/solicitacao-approval.spec.md):
> - `coordenador` (id): sem valor, quem cria se tem a função Coordenador; senão **400** no campo.
>   Mesmo escopo de setor dos formadores. Recebe o convite do Google mesmo sem acompanhar.
> - `coordenador_acompanha` (bool): **obrigatório no POST** (ausente ou `null` → 400). Só com `true`
>   a agenda do responsável é conferida; trocar para `true` com conflito → 400 `availability_conflict`.
> - `pretende_avaliar_formador` (bool|null) e `formador_avaliado` (id|null): obrigatórios quando a
>   gerência do projeto pergunta e há formador avaliável (Formador sem a função Coordenador); `true`
>   exige um formador avaliável do evento; fora disso, resposta nova não nula → 400. No `PATCH`,
>   resposta já dada não se apaga nem se troca quando a pergunta deixa de valer (400), e tirar da
>   lista o formador escolhido → 400; pergunta que passa a valer exige resposta. Leitura em
>   `GET` (lista e detalhe), com `formador_avaliado_nome`; `avaliaveis_ids` e
>   `projeto_pergunta_avaliar_formador` só no detalhe (null na lista).
> - `extra_participants.coord_acompanha_ids` (03/11/2026): coordenadores além do responsável. Cada um
>   precisa do papel COORDENADOR vigente na gerência do projeto (quem cria com alcance global: em alguma
>   gerência ativa), de conta ativa, sem repetir e sem repetir o responsável; fora disso, 400 no campo
>   `coord_acompanha_ids`. Gravados como `COORD_ACOMPANHA`, eles sempre ocupam a agenda (`ENFORCED_ROLES`).
>   Na edição a lista é reconciliada, e chave ausente não mexe nela. `coord_acompanha_emails` com itens
>   → 400 (coordenador só pelo cadastro).

### Ações de Aprovação (PA-01 a PA-07)

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| **PATCH** | `/api/solicitacoes/{id}/approve/` | ![Stable](https://img.shields.io/badge/-stable-green) | Aprovar solicitação pendente (SUPER, ou NAO_SUPER sem compra; a aprovadora da Superintendência só decide o SUPER dela) | `CanAccessSolicitationApprovals` |
| **PATCH** | `/api/solicitacoes/{id}/reject/` | ![Stable](https://img.shields.io/badge/-stable-green) | Reprovar solicitação pendente (SUPER, ou NAO_SUPER sem compra; a aprovadora da Superintendência só decide o SUPER dela). Exige o motivo | `CanAccessSolicitationApprovals` |
| POST | `/api/solicitacoes/{id}/reenviar/` | ![Stable](https://img.shields.io/badge/-stable-green) | Devolver para aprovação a solicitação reprovada por decisão de pessoa, depois de corrigida; só quem criou ou é o coordenador responsável | `IsOwnerOrPrivileged` |
| POST | `/api/solicitacoes/batch-approve/` | ![Stable](https://img.shields.io/badge/-stable-green) | Aprovar em lote (máx. 100 `ids`); item barrado por agenda vem em `errors[]` com `code: availability_conflict`, `detail` (quem e por quê) e `blocked_participants`; item com choque de horário a confirmar, com `code: alertas_a_confirmar` e `alertas` (repetir com `confirmar_alertas: [chave]`) | `CanAccessSolicitationApprovals` |
| POST | `/api/solicitacoes/batch-reject/` | ![Stable](https://img.shields.io/badge/-stable-green) | Reprovar em lote (máx. 100 `ids`), com o mesmo motivo para todas | `CanAccessSolicitationApprovals` |

`approve`/`reject` são **PATCH**, não POST (actions `SolicitacaoViewSet.approve` e
`SolicitacaoViewSet.reject`, `views_solicitacao.py`). POST nessas rotas retorna `405 Method Not Allowed`.

Corpo opcional de `approve`: `{"reason": "..."}` (aceita também `justificativa` como alias). O de `reject` exige o
motivo: `{"justificativa": "..."}` (alias `reason`; até 500 caracteres): sem ele, 400 `justificativa_obrigatoria`; longo
demais, 400 `justificativa_longa_demais`. O `batch-reject` pede `{"ids": [...], "justificativa": "..."}`, com o mesmo
motivo para todas, e sem ele nenhuma é reprovada. Resposta 200:
`{"detail": "...", "solicitacao": { ...SolicitacaoSerializer... }}`.

`reenviar` (POST; corpo opcional `{"confirmar_alertas": [...]}`) volta a `pendente` a reprovada por decisão de pessoa
(não a cancelada pela cópia do Google nem pela planilha). Quem não é quem criou nem o coordenador responsável → 403
`reenvio_so_de_quem_criou`; não reprovada por pessoa ou com trava do Google → 400 `reenvio_indisponivel`; quem não
enxerga o evento → 404. A solicitação traz `motivo_reprovacao` e `pode_reenviar`; `GET /api/me/events/` traz
`motivo_reprovacao` e, em `acoes`, `pode_reenviar`. O `motivo_reprovacao` sai sem CPF (`<cpf>`). A pendente reenviada
traz `reenviada` (`true`) e `motivo_reprovacao_anterior` (o último motivo da reprovação, sem CPF; `null` sem texto): a
pendente reenviada mostra marca e motivo anterior a quem decide de novo (decisão do Projeto, 17/12/2026). Os dois
campos só existem na solicitação (fila, detalhe e a resposta do `reenviar`), para quem já a enxerga: `false`/`null` fora
da pendente reenviada e ausentes de `GET /api/me/events/`. Na reprovada, só quem
criou o evento (ou o superusuário) troca o `coordenador` no `PATCH`/`PUT`; quem só responde toma 400 em `errors.coordenador`.

Erros de quem decide: a própria solicitação (a que criou ou de que é o coordenador responsável) → 403
`self_approval_forbidden`; para a gerência da
Superintendência por vínculo, solicitação que não é do fluxo SUPER da Superintendência → 403
`out_of_approval_scope`. Nos lotes, os dois viram `errors[]` com `{id, code, detail}` e o resto segue.

### Filtros Disponíveis

`filterset_fields` está **vazio** — os filtros são tratados manualmente em
`get_queryset` (`filterset_fields` e `SolicitacaoViewSet.get_queryset`, `views_solicitacao.py`). Só existem estes:

```
?mine=true                       # só as próprias: criadas e, com a cap de edição, de que é o responsável onde coordena
?publishable=true                # só o que o usuário pode publicar no Google Agenda (#1656); use com status=aprovado
?atualizacao_pendente=true       # no Google com edição ainda não enviada para lá (ver specs/backend/gcal.spec.md)
?status=pendente|aprovado|reprovado
?status=pending|approved|rejected # aliases em inglês (mapeados)
?flow=SUPER|NAO_SUPER|SEM_PROJETO # fluxo do projeto; SEM_PROJETO é o evento sem projeto (`gerencia` preenchida), 3ª lista da Pré-agenda; aceita vários, separados por vírgula
?sector=Vidas                    # setor do evento: projeto.gerencia.nome_setor ou, no evento sem projeto, gerencia.nome_setor (iexact) — legado, ainda aceito
?gerencia_id=4                   # setor do evento: projeto.gerencia_id ou, no evento sem projeto, gerencia_id (PR A; o mesmo do /gcal/status-summary/); não numérico é ignorado
?date_from=2026-01-01            # inicio__date__gte
?date_to=2026-12-31              # inicio__date__lte
?projeto=12                      # o projeto em qualquer das 3 vagas do evento (`services/solicitacao_filtros_lista.py`)
?municipio=345                   # o município do evento
?uf=CE                           # a UF do município (duas letras, sem diferença de caixa)
?tipo_evento=7                   # o tipo do evento
?formador=21                     # a pessoa está no evento como FORMADOR
?coordenador=22                  # a pessoa é a coordenadora responsável (FK) ou está como COORD_ACOMPANHA
?gcal=sim|nao|cancelado|pendente # Google: na agenda (não cancelado) | fora | cancelado na agenda | edição não enviada
?online=true|false               # só os online | só os presenciais (só minúsculas; `True`, `1` e afins são 400)
                                 # Os 8 acima (22/12/2026, tela Todos os Eventos): só a ação `list`, só restringem o que o escopo
                                 # deixa ver. Formato inválido (não inteiro de 1 a 2147483647, UF sem duas letras, valor fora da
                                 # lista) → 400 `VALIDATION_ERROR` com o parâmetro em `errors`; id que não existe → lista vazia.
?q=texto                         # municipio/projeto/tipo_evento/observacoes/usuário
?search=texto                    # SearchFilter (usuário, município, observações)
?ordering=inicio|fim|id          # campos ordenáveis (aceita prefixo "-"); default -inicio
?ordering=proximidade            # de hoje em diante (início do dia em America/Fortaleza), do mais próximo
                                 # ao mais distante; depois os passados, do mais recente ao mais antigo;
                                 # desempate por id. É a ordem da tela de Aprovações. Sem prefixo "-".
?page=1&page_size=20             # paginação (default 100, máximo 500); página inexistente → 404
```

Não existem `?projeto=`, `?municipio=`, `?usuario=`, `?data_inicio__gte=`,
`?data_inicio__lte=` nem `?ordering=-created_at` — são ignorados silenciosamente (um `ordering`
desconhecido cai no default `-inicio`).

---

## 📅 Disponibilidade (RD-01 a RD-08)

### Verificação de Conflitos

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| GET | `/api/availability/check/` | ![Stable](https://img.shields.io/badge/-stable-green) | Verificar conflitos (individual) | `view_all_availability` OU `create_solicitation` OU `approve_solicitation` OU `create_solicitation_without_project` (esta só consulta a **própria** agenda) |
| POST | `/api/availability/check-many/` | ![Stable](https://img.shields.io/badge/-stable-green) | Verificar conflitos em lote | idem acima (a capacidade de evento sem projeto, só com a própria pessoa em `usuarios_ids`) |
| GET | `/api/availability/monthly/` | ![Stable](https://img.shields.io/badge/-stable-green) | Grade mensal de disponibilidade | `IsAuthenticated` + (`CanViewAllAvailability` \| `HasSectorAccess`) |

Gates: `AvailabilityCheckView` e `AvailabilityCheckManyView` (`views_availability.py`); `MonthlyAvailabilityView` (`views_availability_monthly.py`).
Além do gate de entrada, `check/` e `check-many/` aplicam filtro em runtime: consultar
outro usuário exige `can_check_availability_for_others` (`AvailabilityCheckView.get` e `AvailabilityCheckManyView.post`, `views_availability.py`).

### Parâmetros de Check (GET `/api/availability/check/`)

```
?usuario_id={id}        # obrigatório — usuário a verificar
?inicio=2026-01-15T09:00:00   # obrigatório, ISO8601
?fim=2026-01-15T12:00:00      # obrigatório, ISO8601
?municipio_id={id}      # opcional — cálculo de buffer (RD-04)
```

Não existe `exclude_id` (nenhuma ocorrência no backend).

Corpo de `POST /api/availability/check-many/`:
`{"usuarios_ids": [1, 2], "inicio": "...", "fim": "...", "municipio_id": 1}`
— a chave é `usuarios_ids` (`AvailabilityCheckManyView.post`, `views_availability.py`). Opcionais:
`projetos_ids`, `is_online` e `exclude_solicitacao_id` (o evento em edição, que não conflita consigo nem
aparece como pendente dele mesmo).

Parâmetros da grade mensal (`MonthlyAvailabilityView.get`, `views_availability_monthly.py`):
`year` (obrigatório), `month` (obrigatório), `role` (**obrigatório**:
`FORMADOR` ou `COORDENADOR`), `gerencia_id`, `sector`, `q` (opcionais).

Resposta: `days`, `legend`, `people`, `cells`, `details_index` e `pendentes` (17/12/2026: as células
`"linha:coluna"` com evento pendente de aprovação do fluxo SUPER; só com `gerencia_id` da Superintendência, nas
outras vem `[]`; a legenda ganha `pendente`). Detalhe em [GUIDE_AVAILABILITY.md](GUIDE_AVAILABILITY.md).

### Resposta de Conflito

A chave é `ok`, não `available` (`AvailabilityCheckView.get`, `views_availability.py`).
`conflicts` traz o que barra; `warnings` fica no contrato da checagem prévia (o assistente lê),
mas vem sempre vazio (o limite diário `M` saiu em 05/10/2026, decisão do dono).
No `check-many/`, cada item de `results` tem as mesmas três chaves, mais `usuario_id` e `pendentes`:

```json
{
  "ok": false,
  "conflicts": [
    {
      "code": "T",
      "title": "Bloqueio total",
      "detail": "Conflita com bloqueio total 15/01/2026 09:00-12:00",
      "ref_id": 123
    }
  ],
  "warnings": [],
  "pendentes": [
    { "ref_id": 77, "detail": "#77, Vidas, Sobral-CE, 09:00 15/01–12:00 15/01" }
  ]
}
```

`pendentes` (17/12/2026): os eventos **pendentes de aprovação** da pessoa no mesmo horário (até 5, pelo início).
É só informação, em campo à parte: não muda `ok`, `conflicts` nem `warnings`, e criar, editar e aprovar não
recusam nem pedem confirmação por causa deles. O item traz só o id e o texto "#id, projeto(s), cidade,
horário". Se o escopo de quem consulta esconde o pendente (do mesmo setor ou de outro), o item vem só com o
horário e a marca: `{ "oculto": true, "detail": "09:00 15/01–12:00 15/01" }`, sem `ref_id`, projeto nem
cidade (decisão do Projeto, 17/12/2026). O `GET /check/` não leva o campo.

O erro 400 `availability_conflict` de criar, editar e aprovar traz `errors.conflicts`,
`errors.blocked_participants[]` (`usuario_id`, `usuario_nome`, `conflicts`) e `errors.skipped_guests`
(e-mail do convidado sem conta; o de reserva ou com CPF sai como `Convidado sem e-mail`);
a mensagem só fala do que barra. As chaves `warnings` do 400 saíram em 06/10/2026 (sem o M, vinham
sempre vazias e nenhum cliente as lia).

### Choque de horário que só avisa (409 `alertas_a_confirmar`)

`POST /api/solicitacoes/`, `PUT/PATCH /api/solicitacoes/{id}/` e `PATCH .../{id}/approve/` respondem
409 enquanto houver aviso sem confirmação: `{"detail", "code": "alertas_a_confirmar", "errors":
{"alertas": [{"chave", "usuario_id", "usuario_nome", "code": "C", "caso": "online" | "mesma_cidade",
"title", "detail", "ref_id", "confirmado": false}]}}`. Repita a requisição com `"confirmar_alertas":
["<chave>", ...]`. A lista é sempre a atual inteira, e chave a mais é ignorada. Na `check-many/`,
`projetos_ids` (o 1º é o principal) e `is_online` fazem o aviso aparecer em `results[].warnings` com a
mesma `chave`. Quando usar cada resultado: [regras-disponibilidade](./specs/domain/regras-disponibilidade.spec.md).

### Códigos de Conflito

| Código | Título | Descrição |
|--------|--------|-----------|
| X | Sobreposição | Evento conflita com outro aprovado |
| C | Choque de horário | Só avisa: vem em `warnings` (`check-many/`) e em `alertas`; criar, editar e aprovar exigem a `chave` em `confirmar_alertas`, senão 409 `alertas_a_confirmar` (RD-01, 07/12/2026) |
| T | Bloqueio total | Formador bloqueado completamente |
| P | Bloqueio parcial | Subintervalo bloqueado |
| D | Deslocamento | Buffer de viagem insuficiente |
| M | Limite diário (removido) | **Não é mais emitido** desde 05/10/2026 (decisão do dono). O parâmetro `AVAILABILITY_DAILY_LIMIT_HOURS` virou o teto por evento da contagem de horas de formação (`ch_month`/`ch_year` da grade, `horas_trabalhadas` do painel de Equipe), não é bloqueio nem aviso |

### Bloqueios de Disponibilidade

A rota é `/api/availability-blocks/` (registrada no router como
`availability-blocks`, `v2/backend/apps/core/urls.py`; basename `availability-block`). **Não** existe
`/api/availability/blocks/`.

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| GET | `/api/availability-blocks/` | ![Stable](https://img.shields.io/badge/-stable-green) | Listar bloqueios (escopo aplicado no queryset) | IsAuthenticated |
| POST | `/api/availability-blocks/` | ![Stable](https://img.shields.io/badge/-stable-green) | Criar bloqueio (auto-aprovado) | IsAuthenticated |
| GET | `/api/availability-blocks/{id}/` | ![Stable](https://img.shields.io/badge/-stable-green) | Detalhe do bloqueio | IsAuthenticated |
| PUT/PATCH | `/api/availability-blocks/{id}/` | ![Stable](https://img.shields.io/badge/-stable-green) | Atualizar bloqueio (próprio; de terceiro só com delegação) | IsAuthenticated |
| DELETE | `/api/availability-blocks/{id}/` | ![Stable](https://img.shields.io/badge/-stable-green) | Remover bloqueio (próprio; de terceiro só com delegação) | IsAuthenticated |
| GET | `/api/availability-blocks/alvos/` | ![Stable](https://img.shields.io/badge/-stable-green) | Quem o usuário pode bloquear além de si, do papel pedido em `?papel=FORMADOR` (padrão) ou `?papel=COORDENADOR` (`[{id, first_name, last_name}]`, sem e-mail; vazio para quem não delega ou para outro valor de `papel`) | IsAuthenticated |

É um `ModelViewSet` completo com `permission_classes = [IsAuthenticated]`
(`AvailabilityBlockViewSet`, `views_availability.py`). A restrição real é de **dado**, no
`get_queryset`: privilegiados veem todos; quem tem papel G/C/A vigente em gerência ativa vê
os bloqueios das pessoas dessa gerência; os demais (inclusive a formadora), só os próprios
(`AvailabilityBlockViewSet.get_queryset`, `views_availability.py`). Em PUT/PATCH/DELETE o
queryset de quem não é privilegiado é o dos próprios bloqueios mais os dos formadores e coordenadores
das gerências onde é GERENTE, COORDENADOR ou APOIO vigente (resto: 404). `?usuario_id=N` só estreita a lista
(nunca alarga o alcance; valor que não é número dá lista vazia). Cada bloqueio traz `usuario_nome`
(de quem é) e `created_by_nome` (quem criou; `""` no registro antigo), nunca o login.

Delegação: enviar `usuario_id` diferente do próprio no POST exige
`user_can_delegate_availability_block(usuario, alvo)` e o alvo precisa ser Formador ou Coordenador ativo —
caso contrário 403/400 (`AvailabilityBlockViewSet.perform_create`, `views_availability.py`).
Quem pode (decisões do Projeto, 17/12 e 21/12/2026): superusuário, Controle e DAT, para qualquer formador ou
coordenador; GERENTE, COORDENADOR e APOIO vigentes, só para quem tem vínculo FORMADOR ou COORDENADOR vigente e conta
ativa numa gerência onde têm um desses papéis. Equipe não. Id inexistente, pessoa de outra gerência, quem não tem
papel-alvo (GERENTE e APOIO puros) e conta desativada dão o mesmo 403 (sem oráculo de existência); editar ou apagar
o bloqueio deles dá 404. Quem tem dois papéis na mesma gerência (por exemplo COORDENADOR e também FORMADOR) entra no
alcance de qualquer gerente, coordenadora ou apoio dali, a colega inclusive.
Editar ou apagar bloqueio de terceiro exige o mesmo gate (`_assert_can_mutate`) e grava
`AuditLog` `DELEGATE_BLOCK_UPDATE` / `DELEGATE_BLOCK_DELETE` (`perform_update` / `perform_destroy`);
os três registros levam as mesmas chaves: `delegated: true`, quem fez (`usuario`, `delegate_user_id`) e em nome de quem (`target_user_id`; `target_formador_id` é o nome histórico do criar, mantido como alias, e vale para o coordenador), `block_id`, `inicio` e `fim` (fuso de Fortaleza, mesmo formato), sem o motivo; o de edição traz também `antes` (`inicio` e `fim` anteriores).
`GET /api/availability-blocks/alvos/?papel=` lista exatamente quem o POST aceita (formadores ou coordenadores ativos e vigentes).
SSOT: [availability.spec.md](specs/backend/availability.spec.md).

### Deslocamento em nome de outra pessoa (21/12/2026)

`POST /api/deslocamentos/` com `usuario` de outra pessoa, e PUT/PATCH/DELETE do registro dela, exigem
`user_can_delegate_deslocamento`: superusuário, Controle e DAT para qualquer pessoa; GERENTE, COORDENADOR e APOIO vigentes
só para quem tem vínculo FORMADOR ou COORDENADOR vigente e conta ativa numa gerência onde têm um desses papéis. Id
inexistente, outra gerência, vínculo fora de vigência, conta desativada e papel errado dão o mesmo 403.
`GET /api/deslocamentos/alvos/?papel=formador|coordenador` lista quem o POST aceita (sem o próprio usuário).
O `AuditLog` `CREATE_DESLOCAMENTO` / `UPDATE_DESLOCAMENTO` / `DELETE_DESLOCAMENTO` leva as mesmas chaves nos três:
`deslocamento_id`, `usuario_id` (nome histórico) e `target_user_id` (a pessoa do registro; na edição, depois de salvar),
`origem`, `destino`, `start_date`, `end_date`, `meio_transporte`, `delegated`, `ip_address`, `user_agent` (quem agiu é o
`usuario` do registro). A edição acrescenta `changed_fields`, `prev_values` e `new_values`; passar o registro a outra
pessoa entra como `usuario` (o id de antes e o de depois), sozinha ou junto de outro campo. Criar e apagar levam também
`observacao` (o texto digitado, como sempre foi); a edição o leva só no diff, quando muda. De pessoa só o id: sem nome,
e-mail, login nem CPF.
SSOT: [deslocamento.spec.md](specs/backend/deslocamento.spec.md).

---

## 📆 Google Calendar (RF05/RF06)

### Preview e Publicação

As transições por solicitação são **actions do `SolicitacaoViewSet`**, não rotas
sob `/api/gcal/`. Exigem `CanUseGcal` (policy `use_gcal` =
`operate_preagenda` OU `approve_solicitation`), `CanPublishSetorSolicitacao` **ou** `CanCreateSolicitationWithoutProject` (só o próprio evento sem projeto) — actions `preview_gcal`/`publish`/`resync_gcal`/`cancel_gcal`/`cancelar_na_agenda` do `SolicitacaoViewSet` (`views_solicitacao.py`).
Com `CanPublishSetorSolicitacao` (Apoio de Coordenação) só vale evento **aprovado do próprio setor**: `Projeto.setor` do evento ∈ setores do vínculo vigente da pessoa (`can_publish_solicitacao`); fora disso, 404.
Com `CanCreateSolicitationWithoutProject` (eventos sem projeto) a pessoa só age no evento que **ela criou**, sem projeto, de setor onde a função dela ainda tem a capacidade; fora disso, 404. O JSON do evento (e `acoes` em `/api/me/events/`) traz `pode_publicar`: o Publicar de quem lê daria certo (essa guarda, aprovado e nada que o recuse; a conexão da conta Google é do `status`).
Em modo OAuth, publish/resync/cancel/cancelar-na-agenda recusam **antes** de marcar PENDING: 403 `google_not_connected` (sem credencial Google) e 409 `google_calendar_not_configured` (sem calendário de publicação — nem o pino `GCAL_OAUTH_CALENDAR_ID`, nem escolha na credencial; ver `GUIDE_GCAL.md`).
Fora da prévia (`dry_run`), os quatro (publish, resync, cancel e cancelar-na-agenda) fazem o pedido com a linha travada e enfileiram a task na mesma transação (DEF-32): respondem **409** com `errors.code = linha_ocupada` quando outra operação segura a linha há mais de 10 s, e **503** `fila_indisponivel` quando a fila recusa a task. Nos dois casos nada muda e a ação pode ser repetida. Outro erro ao enfileirar (defeito de código) responde 500, também sem mudar a linha. Regra em [gcal.spec.md](specs/backend/gcal.spec.md) («Pedido de operação no Google»).

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| POST | `/api/solicitacoes/{id}/preview-gcal/` | ![Stable](https://img.shields.io/badge/-stable-green) | Preview do payload (não publica) | `CanUseGcal`, `CanPublishSetorSolicitacao`, `CanCreateSolicitationWithoutProject` ou `CanAccessSolicitationApprovals` |
| POST | `/api/solicitacoes/{id}/publish/` | ![Stable](https://img.shields.io/badge/-stable-green) | Publicar no Google Calendar (202) | `CanUseGcal`, `CanPublishSetorSolicitacao` ou `CanCreateSolicitationWithoutProject` |
| POST | `/api/solicitacoes/{id}/resync-gcal/` | ![Beta](https://img.shields.io/badge/-beta-yellow) | Resincronizar evento (202) | `CanUseGcal`, `CanPublishSetorSolicitacao` ou `CanCreateSolicitationWithoutProject` |
| POST | `/api/solicitacoes/{id}/cancel-gcal/` | ![Stable](https://img.shields.io/badge/-stable-green) | Cancelar evento no GCal (202) | `CanUseGcal`, `CanPublishSetorSolicitacao` ou `CanCreateSolicitationWithoutProject` |
| POST | `/api/solicitacoes/{id}/cancelar-na-agenda/` | ![Stable](https://img.shields.io/badge/-stable-green) | Evento de formação: título no Google ganha "(CANCELADO) " e a linha não se publica mais (202; CON-08; 409 `ja_cancelado_na_agenda` na linha já cancelada; 409 `cancelar_na_agenda_desligado` com a chave `CON08_CANCELAR_NA_AGENDA` desligada, o padrão) | `CanUseGcal`, `CanPublishSetorSolicitacao` ou `CanCreateSolicitationWithoutProject` |
| POST | `/api/gcal/publish-batch/` | ![Stable](https://img.shields.io/badge/-stable-green) | Publicar múltiplas solicitações (202) | `IsAuthenticated` + `CanUseGcal` |

`POST /api/gcal/publish-batch/` espera **`solicitacao_ids`** (não `ids`), máx. 500;
opcionais `dry_run` e `apply_blocked` (`GCalPublishBatchView.post`, `views_gcal/batch.py`).
Resposta 202: `{"queued": N, "errors": [...], "dry_run": bool, "apply_blocked": bool}`.
Em modo OAuth (`GCAL_AUTH_MODE=oauth`), igual a reapply/resync: exige a credencial Google de quem chama
(senão 403 `{"code": "google_not_connected"}`, sem alterar nenhuma linha) e passa `operator_user_id` à task.
Fora do `dry_run`, cada id válido é pedido e enfileirado na própria transação, com a linha travada (DEF-32).
A recusa relida sob a trava vira item em `errors` com `detail` e `code` (`not_approved`, `ja_publicado`,
`evento_passado`, `publicado_fora_do_sistema` ou `linha_ocupada`). Se a fila recusa uma task, o lote para: o id
da vez e os restantes voltam em `errors` com `code = fila_indisponivel` e nenhum deles fica `PENDING`.

Não existem `/api/gcal/preview/`, `/api/gcal/publish/`, `/api/gcal/resync/{id}/`
nem `/api/gcal/cancel/{id}/`.

### Dashboards e Métricas

Todas com `permission_classes = [IsAuthenticated, CanUseGcal]`.

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| GET | `/api/gcal/status-summary/` | ![Stable](https://img.shields.io/badge/-stable-green) | Resumo por `gcal_status` (só aprovados). Filtros `date_from`, `date_to`, `sector` (`projeto__nome__icontains`), `gerencia_id` (o setor do evento: `projeto__gerencia_id` ou, no evento sem projeto, o próprio `gerencia_id`; PR A), `q`, `status` (= `gcal_status`, não o status da solicitação) | `CanUseGcal` |
| GET | `/api/gcal/list/` | ![Stable](https://img.shields.io/badge/-stable-green) | Lista de eventos sincronizados | `CanUseGcal` |
| GET | `/api/gcal/drift/` | ![Beta](https://img.shields.io/badge/-beta-yellow) | Divergências entre AS e GCal | `CanUseGcal` |
| GET | `/api/gcal/dashboard/metrics/` | ![Stable](https://img.shields.io/badge/-stable-green) | Métricas de publicação | `CanUseGcal` |
| GET | `/api/gcal/dashboard/events/` | ![Stable](https://img.shields.io/badge/-stable-green) | Eventos (paginado, filtros) | `CanUseGcal` |
| GET | `/api/gcal/dashboard/events/{id}/detail/` | ![Stable](https://img.shields.io/badge/-stable-green) | Detalhe + timeline do evento | `CanUseGcal` |
| GET | `/api/gcal/dashboard/events/export/` | ![Stable](https://img.shields.io/badge/-stable-green) | Export CSV/JSON | `CanUseGcal` |
| GET | `/api/gcal/dashboard/alerts/summary/` | ![Stable](https://img.shields.io/badge/-stable-green) | Resumo de alertas (badge/toast) + `google_reconnect` | `CanUseGcal` |
| GET | `/api/gcal/dashboard/insights/success-rate/` | ![Beta](https://img.shields.io/badge/-beta-yellow) | Taxa de sucesso | `CanUseGcal` |
| GET | `/api/gcal/dashboard/insights/top/` | ![Beta](https://img.shields.io/badge/-beta-yellow) | Top 5 insights | `CanUseGcal` |
| POST | `/api/gcal/dashboard/batch/reapply/` | ![Beta](https://img.shields.io/badge/-beta-yellow) | Reaplicar em lote | `CanUseGcal` |
| POST | `/api/gcal/dashboard/batch/resync/` | ![Beta](https://img.shields.io/badge/-beta-yellow) | Resincronizar em lote | `CanUseGcal` |

Não existem `/api/gcal/dashboard/summary/`, `/pending/`, `/errors/` nem `/insights/`.

`batch/reapply/` e `batch/resync/` seguem a regra do `publish-batch` (transação por id, `errors[].code`, parada
quando a fila recusa a task; nos dois o `code` da linha que nunca foi ao Google é `nao_publicado`). O reapply
marca `PENDING` e mantém o hash da linha `PUBLISHED`: o evento sem mudança vira `SKIP` na task e volta a
`PUBLISHED`, sem gravar no Google (uma leitura do evento por linha). Linha em `ERROR` perde o hash, e o envio
acontece. Linha que, relida sob a
trava, já está em `PENDING` (outra operação em andamento, ou o mesmo id repetido no corpo) vai para `errors` com
`code = operacao_em_andamento` e fica como estava. O resync zera o hash e sempre reenvia.

`alerts/summary` (#2039) traz, além das contagens por `gcal_status` (que respeitam `start`/`end`),
quem precisa reconectar a conta Google, sem depender da janela:

```json
{
  "errors": 2, "pending": 0, "published": 40, "none": 3,
  "window": {"start": null, "end": null},
  "google_reconnect": {"count": 1, "users": [{"id": 12, "nome": "Ana Souza"}]}
}
```

`users`: pessoas ativas cuja conexão o sistema removeu (`invalid_grant`, no job diário ou num
publish) e que não reconectaram depois. O "Desconectar" manual não entra. Ordenado por nome; só `id`
e `nome` (o nome, ou `Usuario #<id>` sem nome), sem e-mail nem CPF.

### Calendários e saúde

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| GET | `/api/gcal/calendars/` | ![Stable](https://img.shields.io/badge/-stable-green) | Listar calendários disponíveis | `CanUseGcal` |
| GET | `/api/gcal/health/` | ![Stable](https://img.shields.io/badge/-stable-green) | Saúde da integração | `CanUseGcal` |
| GET | `/api/gcal/circuit-breaker/` | ![Internal](https://img.shields.io/badge/-internal-gray) | Estado do circuit breaker | `CanUseGcal` |

### OAuth (por usuário)

As rotas OAuth ficam sob `/api/oauth/google/` e `/api/integrations/google/` —
**não** sob `/api/gcal/oauth/` (paths `google-oauth-*`, `v2/backend/apps/core/urls.py`).

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| GET | `/api/oauth/google/start/` | ![Stable](https://img.shields.io/badge/-stable-green) | Iniciar fluxo OAuth (redirect) | `CanUseGcal \| CanPublishSetorSolicitacao \| CanCreateSolicitationWithoutProject` + throttle `oauth`; sem setor onde publicar → redirect para `return_to?google=error&reason=no_setor_scope`; configuração OAuth quebrada → `reason=server_error` (item 38) |
| GET | `/api/oauth/google/callback/` | ![Stable](https://img.shields.io/badge/-stable-green) | Callback do Google (redirect p/ frontend) | `CanUseGcal \| CanPublishSetorSolicitacao \| CanCreateSolicitationWithoutProject` |
| GET | `/api/integrations/google/status/` | ![Stable](https://img.shields.io/badge/-stable-green) | Status da conexão OAuth + `publish_ready`/`publish_block_reason`/`reconnect_required` | `CanUseGcal \| CanPublishSetorSolicitacao \| CanCreateSolicitationWithoutProject` |
| POST | `/api/integrations/google/disconnect/` | ![Stable](https://img.shields.io/badge/-stable-green) | Revogar/desconectar credenciais | `CanUseGcal \| CanPublishSetorSolicitacao \| CanCreateSolicitationWithoutProject` |
| GET | `/api/integrations/google/calendars/` | ![Stable](https://img.shields.io/badge/-stable-green) | Calendários da conta conectada | `CanUseGcal` |
| POST | `/api/integrations/google/select-calendar/` | ![Stable](https://img.shields.io/badge/-stable-green) | Escolher calendário de trabalho | `CanUseGcal` |
| GET | `/api/integrations/google/events/` | ![Stable](https://img.shields.io/badge/-stable-green) | Eventos da conta conectada | `CanUseGcal` |

A Apoio de Coordenação (`CanPublishSetorSolicitacao`, #1656) e quem cria evento sem projeto
(`CanCreateSolicitationWithoutProject`) conectam a própria conta, mas não escolhem
calendário nem lista eventos: publica sempre no calendário da organização. `return_to` padrão:
`/pre-agenda` para quem tem `use_gcal`; `/solicitacoes/publicacao` para os demais (vale também para os
redirects de erro do callback). `publish_block_reason` do `status`: `no_setor_scope` (sem setor vigente),
`google_not_connected`, `google_calendar_not_configured` ou `null` (pode publicar; `publish_ready=true`).

`reconnect_required` do `status` (#2039): `true` quando não há credencial **e** o último evento de
conexão da pessoa foi uma remoção feita pelo sistema (o Google recusou o refresh token com
`invalid_grant`), sem reconexão depois. Nunca conectou ou clicou em "Desconectar": `false`. Com
credencial: sempre `false`. A remoção vem do job diário `probe_google_credentials` (05:00) ou de um
publish/cancel. Exemplo de conta removida pelo sistema:

```json
{
  "connected": false, "google_email": null, "token_expiry": null, "expires_in_days": null,
  "is_expired": false, "default_calendar_id": null,
  "publish_ready": false, "publish_block_reason": "google_not_connected",
  "reconnect_required": true
}
```

---

## 🏢 Administração

### Usuários

`UsuarioAdminViewSet` é `ModelViewSet` com
`permission_classes = [HasPerm("manage_admin_registries")]` para **todas** as
actions, inclusive leitura (`UsuarioAdminViewSet`, `views/admin.py`).

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| GET | `/api/usuarios-admin/` | ![Stable](https://img.shields.io/badge/-stable-green) | Listar usuários | `manage_admin_registries` |
| POST | `/api/usuarios-admin/` | ![Stable](https://img.shields.io/badge/-stable-green) | Criar usuário | `manage_admin_registries` |
| GET | `/api/usuarios-admin/{id}/` | ![Stable](https://img.shields.io/badge/-stable-green) | Detalhes do usuário | `manage_admin_registries` |
| PUT/PATCH | `/api/usuarios-admin/{id}/` | ![Stable](https://img.shields.io/badge/-stable-green) | Atualizar usuário | `manage_admin_registries` |
| DELETE | `/api/usuarios-admin/{id}/` | ![Stable](https://img.shields.io/badge/-stable-green) | Excluir usuário | `manage_admin_registries` |

### Municípios

`MunicipioViewSet.permission_classes = [HasPerm("manage_admin_registries")]`
sem `get_permissions()` — o gate vale também para leitura (`MunicipioViewSet`, `views/admin.py`).
Consumidores que só precisam popular selects devem usar `/api/options/municipios/`.

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| GET | `/api/municipios/` | ![Stable](https://img.shields.io/badge/-stable-green) | Listar municípios | `manage_admin_registries` |
| POST | `/api/municipios/` | ![Stable](https://img.shields.io/badge/-stable-green) | Criar município | `manage_admin_registries` |
| GET | `/api/municipios/{id}/` | ![Stable](https://img.shields.io/badge/-stable-green) | Detalhes do município | `manage_admin_registries` |
| PUT/PATCH | `/api/municipios/{id}/` | ![Stable](https://img.shields.io/badge/-stable-green) | Atualizar município | `manage_admin_registries` |

### Projetos

Mesma regra dos municípios: `permission_classes = [HasPerm("manage_admin_registries")]`
para todas as actions (`ProjetoViewSet`, `views/admin.py`). Selects usam `/api/options/projetos/`.

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| GET | `/api/projetos/` | ![Stable](https://img.shields.io/badge/-stable-green) | Listar projetos | `manage_admin_registries` |
| POST | `/api/projetos/` | ![Stable](https://img.shields.io/badge/-stable-green) | Criar projeto (`fluxo` obrigatório, D14; `SUPER` só com `gerencia` = Superintendência, senão 400 — D19) | `manage_admin_registries` |
| GET | `/api/projetos/{id}/` | ![Stable](https://img.shields.io/badge/-stable-green) | Detalhes do projeto | `manage_admin_registries` |
| PUT/PATCH | `/api/projetos/{id}/` | ![Stable](https://img.shields.io/badge/-stable-green) | Atualizar projeto (gravar `fluxo`/`gerencia` que deixe um `SUPER` fora da Superintendência → 400 — D19) | `manage_admin_registries` |

### Produtos

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| GET | `/api/produtos/` | ![Stable](https://img.shields.io/badge/-stable-green) | Listar produtos | `manage_admin_registries` |
| POST/PUT/PATCH/DELETE | `/api/produtos/` | ![Stable](https://img.shields.io/badge/-stable-green) | Escrita de produto | `manage_admin_registries` |

Gate em `ProdutoViewSet.permission_classes` (`views/admin.py`, D30): a mesma capacidade da tela `/dat/admin/produtos`. Selects abertos ficam em `/api/options/produtos/`.

### Grupos (RBAC)

`GroupViewSet.get_permissions()` (`views/admin.py`): `list`/`retrieve`
exigem `manage_purchases_and_materials`; **toda** outra action é `SuperuserOnly`.

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| GET | `/api/grupos/` | ![Stable](https://img.shields.io/badge/-stable-green) | Listar grupos Django | `manage_purchases_and_materials` |
| GET | `/api/grupos/{id}/` | ![Stable](https://img.shields.io/badge/-stable-green) | Detalhes do grupo | `manage_purchases_and_materials` |
| POST/PUT/PATCH/DELETE | `/api/grupos/{id}/` | ![Internal](https://img.shields.io/badge/-internal-gray) | Escrita de grupo | `SuperuserOnly` |

Relacionados: `GET /api/permissoes-funcionais/` (read-only,
`manage_admin_registries`) e `GET /api/rbac/meta/` (`manage_admin_registries`).

### Funções do setor (LIB-64 PR 2)

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| GET | `/api/setores/{gerencia_id}/funcoes/` | ![Stable](https://img.shields.io/badge/-stable-green) | Funções da gerência, só leitura: `gerencia` (`id`, `nome`, `rotulo`, `ativo`), `versao` (última versão registrada) e `itens` (`id`, `nome`, `papel_base`, `padrao`, `ativa`, `ordem`, `capacidades` com `codename` e `label`). `congelada` (mensagem ou null) para todos. Para o superusuário, também `capacidades_disponiveis` (`codename`, `label`, `mexe_na_agenda`) e `travas` por item (codename → motivo). POST, PATCH e DELETE → 405; gerência inexistente → 404 | `manage_admin_registries` |
| PUT | `/api/setores/{gerencia_id}/funcoes/` | ![Stable](https://img.shields.io/badge/-stable-green) | Salva as capacidades (LIB-64 PR 3): `{itens: [{id, capacidades}]}` ou `{restaura_versao}`, mais `versao_esperada`, `hash_previa` e `motivo` (pelo menos 10 letras). 200 com `versao`; 400 em trava, item sem a lista `capacidades`, motivo curto ou nada mudou; 409 se outra pessoa salvou, se a prévia mudou, se a edição está congelada ou se as funções mudaram por fora da última versão (aí só aceita `restaura_versao` = a última, que desfaz a mudança de fora) | superusuário |
| POST | `/api/setores/{gerencia_id}/funcoes/previa/` | ![Stable](https://img.shields.io/badge/-stable-green) | Prévia, sem gravar: `hash`, `mudancas` por função, `pessoas` (`uid`, `nome`, `superusuario`, `ganha`, `perde`), `avisos`, `autoalteracao`. Mesmo corpo do PUT sem `versao_esperada`, `hash_previa` e `motivo`; 409 se as funções mudaram por fora da última versão | superusuário |
| GET | `/api/setores/{gerencia_id}/funcoes/historico/` | ![Stable](https://img.shields.io/badge/-stable-green) | Versões, da mais nova: `numero`, `criada_em`, `autor` (nome), `motivo`, `origem`, `origem_label`, `restaura_versao` | superusuário |

`FuncoesDoSetorView` (`views/admin.py`). A edição chega no PR 3. Regra de acesso: [rbac.spec.md](specs/backend/rbac.spec.md), item Funções do setor.

### Tipos de Evento

**Não existe** ViewSet `/api/tipos-evento/` — não há registro no router
(bloco `router.register(...)`, `v2/backend/apps/core/urls.py`). Tipos de evento são expostos apenas
como lookup de leitura:

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| GET | `/api/options/tipos-evento/` | ![Stable](https://img.shields.io/badge/-stable-green) | Tipos de evento para select | IsAuthenticated |
| GET | `/api/lookup/tipos-evento/` | ![Stable](https://img.shields.io/badge/-stable-green) | Autocomplete de tipos de evento | IsAuthenticated |

CRUD de `TipoEvento` só pelo Django Admin (superuser).

### Gerências

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| GET | `/api/gerencias/` | ![Stable](https://img.shields.io/badge/-stable-green) | Listar gerências | IsAuthenticated |
| GET | `/api/gerencias/{id}/` | ![Stable](https://img.shields.io/badge/-stable-green) | Detalhes da gerência | IsAuthenticated |
| POST/PUT/PATCH/DELETE | `/api/gerencias/` | ![Stable](https://img.shields.io/badge/-stable-green) | Escrita de gerência | `IsAuthenticated` + `manage_admin_registries` (19/10/2026; antes `manage_purchases_and_materials`, que o Controle também tinha) |

Gate em `GerenciaViewSet.get_permissions` (`views/admin.py`). Campo `pergunta_avaliar_formador` (bool,
padrão `true`; 05/10/2026): `false` tira da Nova Solicitação a pergunta "pretende avaliar o formador?"
nos eventos de projetos da gerência.

Filtros: `?ativo=true|false`, `?search=` (`nome`, `nome_setor`, `nome_exibicao`),
`?ordering=nome|nome_setor|rotulo_ordem` (default `nome_setor`). Sem `ativo` a lista traz
as inativas (a tela de Gerências reativa); as listas de escolha pedem `?ativo=true`.

Os quatro nomes de uma gerência (PR A, 2026-09-29 — um papel por campo):

| Campo | Papel | Quem altera |
|---|---|---|
| `nome` | código interno (seed; aprovação do PR B usa `SUPERINTENDENCIA`) | ninguém, pela tela |
| `nome_setor` | rótulo nas planilhas (chave do import) | import ou admin |
| `setor_canonico` | gate de escopo (Wave 1) | import ou admin |
| `nome_exibicao` | nome que a tela mostra (vazio = usa `nome_setor`) | admin (GerenciasPage) |

`rotulo` (somente leitura) = `nome_exibicao or nome_setor` — nunca cai para `nome`. O
`ProjetoSerializer.gerencia_nome` e o `gerencia_atual.rotulo` de `/api/usuarios-admin/`
usam o mesmo rótulo. No form de usuário (`/api/usuarios-admin/`), `gerencia_id` inativa dá 400,
exceto quando é a lotação atual exibida (`gerencia_atual`), que o form reenvia a cada edição.
Carga inicial dos 13 nomes de prod: comando
`definir_nome_exibicao_gerencias` (dry-run por padrão; `--apply` grava).

### Auditoria

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| GET | `/api/audit-logs/` | ![Stable](https://img.shields.io/badge/-stable-green) | Listar AuditLog (read-only) | `CanAccessAuditLogs` (`manage_admin_registries` \| `operate_preagenda`) |

### Rotas de máquina (ponte)

Fora do RBAC de pessoas e do schema OpenAPI: abrem só com senha de máquina (`Authorization: Bearer ...`, mínimo de 32 caracteres); sessão não vale. Contrato: [`ponte-planilha.spec.md`](specs/backend/ponte-planilha.spec.md).

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| GET | `/api/ponte/municipios-com-compra/` | ![Beta](https://img.shields.io/badge/-beta-yellow) | Municípios com compra válida, para o DFF e o FRV: `[{"Município", "UF"}]` por UF e nome, sem repetir; cabeçalho `X-Ponte-Resumo` com o total (FC-19) | senha `PONTE_DFF_TOKEN` (DFF) ou `PONTE_PLANILHA_TOKEN` (FRV); 404 sem nenhuma, 403 senha errada |

---

## 📊 Módulo DAT

### Registros

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| GET | `/api/dat/registros/` | ![Stable](https://img.shields.io/badge/-stable-green) | Listar registros DAT | `manage_admin_registries` |
| POST | `/api/dat/registros/` | ![Stable](https://img.shields.io/badge/-stable-green) | Criar registro | `manage_admin_registries` |
| GET | `/api/dat/registros/{id}/` | ![Stable](https://img.shields.io/badge/-stable-green) | Detalhes do registro | `manage_admin_registries` |
| PUT/PATCH | `/api/dat/registros/{id}/` | ![Stable](https://img.shields.io/badge/-stable-green) | Atualizar registro | `manage_admin_registries` |
| DELETE | `/api/dat/registros/{id}/` | ![Stable](https://img.shields.io/badge/-stable-green) | Excluir registro | `execute_restricted_operations` |
| GET | `/api/dat/registros/export/` | ![Stable](https://img.shields.io/badge/-stable-green) | Exportar registros | `manage_admin_registries` |
| GET | `/api/dat/registros/stats/` | ![Stable](https://img.shields.io/badge/-stable-green) | Estatísticas | `manage_admin_registries` |

Gate em `DATRegistroViewSet.get_permissions` (`views/dat.py`).

### Ações

`/api/dat/acoes/` é uma `ListCreateAPIView` (`DATAcoesListCreateView`, `views_controle_dat.py`), não um
ViewSet: só existem **GET** e **POST** na rota de coleção. **Não** existe
`/api/dat/acoes/{id}/` — logo, não há `PATCH` nesse caminho.

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| GET | `/api/dat/acoes/` | ![Stable](https://img.shields.io/badge/-stable-green) | Listar ações DAT | `manage_admin_registries` |
| POST | `/api/dat/acoes/` | ![Stable](https://img.shields.io/badge/-stable-green) | Criar ação | `manage_admin_registries` |

### Ciclos de Ação

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| GET | `/api/dat/acoes-ciclo/` | ![Stable](https://img.shields.io/badge/-stable-green) | Listar ciclos de ação | `manage_admin_registries` \| `run_daily_operations` |
| POST | `/api/dat/acoes-ciclo/` | ![Stable](https://img.shields.io/badge/-stable-green) | Criar ciclo | `manage_admin_registries` \| `run_daily_operations` |
| PUT/PATCH | `/api/dat/acoes-ciclo/{id}/` | ![Stable](https://img.shields.io/badge/-stable-green) | Atualizar ciclo | `manage_admin_registries` \| `run_daily_operations` |
| DELETE | `/api/dat/acoes-ciclo/{id}/` | ![Stable](https://img.shields.io/badge/-stable-green) | Excluir ciclo | `execute_restricted_operations` |
| GET | `/api/dat/acoes-ciclo/stats/` | ![Stable](https://img.shields.io/badge/-stable-green) | Estatísticas | `manage_admin_registries` \| `run_daily_operations` |

Gate em `DATAcaoViewSet.get_permissions` (`views/dat_module.py`).

> **Atenção ao ler o código do módulo DAT**: vários `@action(...)` declaram
> `permission_classes=[...]` no decorator, mas os ViewSets sobrescrevem
> `get_permissions()` — e o override **vence**. Quem decide é o `get_permissions()`
> da classe, não o decorator (o próprio código anota isso em
> `DATCompraViewSet.stats`, `DATCompraViewSet.dashboard` e `DATCompraViewSet.pendencias`, `views/dat_module.py`).

### Cadastros

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| GET | `/api/dat/cadastros/` | ![Stable](https://img.shields.io/badge/-stable-green) | Listar cadastros | `manage_admin_registries` |
| POST | `/api/dat/cadastros/` | ![Stable](https://img.shields.io/badge/-stable-green) | Criar cadastro | `manage_admin_registries` |
| PUT/PATCH | `/api/dat/cadastros/{id}/` | ![Stable](https://img.shields.io/badge/-stable-green) | Atualizar cadastro | `manage_admin_registries` |
| DELETE | `/api/dat/cadastros/{id}/` | ![Stable](https://img.shields.io/badge/-stable-green) | Excluir cadastro | `execute_restricted_operations` |

Gate em `DATCadastroViewSet.get_permissions` (`views/dat_module.py`).

### Compras DAT

A rota é `/api/dat/compras-materiais/` (basename `dat-compra-material`, `v2/backend/apps/core/urls.py`).
**Não** existe `/api/dat/compras/`. A lista antiga (`Compra`, outro modelo) saiu de uso em
06/11/2026 (G29): `/api/compras/`, `/api/controle/compras/` e `/api/controle/import-compras/`
(alias `/api/import-compras/`) respondem 404. A tabela `core_compra` foi apagada na etapa 2
(migration `0132_apaga_compra_antiga`), com a policy `import_compras`.

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| GET | `/api/dat/compras-materiais/` | ![Stable](https://img.shields.io/badge/-stable-green) | Listar compras/materiais | `CanViewComprasStats` |
| POST | `/api/dat/compras-materiais/` | ![Stable](https://img.shields.io/badge/-stable-green) | Registrar compra (`tipo` = `Aluno`/`Professor` obrigatório desde o DEF-02; `data_compra` obrigatória; cria o registro de chaves do par se faltar, [dat.spec](./specs/backend/dat.spec.md)) | `CanViewComprasStats` |
| PUT/PATCH | `/api/dat/compras-materiais/{id}/` | ![Stable](https://img.shields.io/badge/-stable-green) | Atualizar compra (não apaga o `tipo` nem a `data_compra` de quem já tem) | `CanViewComprasStats` |
| DELETE | `/api/dat/compras-materiais/{id}/` | ![Stable](https://img.shields.io/badge/-stable-green) | Excluir compra | `execute_restricted_operations` |
| GET | `/api/dat/compras-materiais/sugestao-tipo/` | ![Stable](https://img.shields.io/badge/-stable-green) | Tipo de compra sugerido (`?municipio=&projeto=&ano_uso=&data_compra=AAAA-MM-DD` → `{"tipo_compra"}`) | `CanViewComprasStats` |
| GET | `/api/dat/compras-materiais/dashboard/` | ![Stable](https://img.shields.io/badge/-stable-green) | Dashboard de compras | `CanViewComprasDashboard` |
| GET | `/api/dat/compras-materiais/pendencias/` | ![Stable](https://img.shields.io/badge/-stable-green) | Painel de pendências | `CanViewComprasPendencias` |

Gate em `DATCompraViewSet.get_permissions` (`views/dat_module.py`). `CanViewComprasStats` =
`manage_admin_registries` \| `manage_purchases_and_materials` \| `run_daily_operations`
(`rbac/policies.py`) — ou seja, **escrita de compra também é liberada a
Controle**, não só a DAT.

### Coordenadores DAT

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| GET | `/api/dat/coordenadores/` | ![Stable](https://img.shields.io/badge/-stable-green) | Listar coordenadores | `manage_admin_registries` \| `run_daily_operations` |
| POST | `/api/dat/coordenadores/` | ![Stable](https://img.shields.io/badge/-stable-green) | Criar coordenador | `manage_admin_registries` \| `run_daily_operations` |
| PUT/PATCH | `/api/dat/coordenadores/{id}/` | ![Stable](https://img.shields.io/badge/-stable-green) | Atualizar coordenador | `manage_admin_registries` \| `run_daily_operations` |
| DELETE | `/api/dat/coordenadores/{id}/` | ![Stable](https://img.shields.io/badge/-stable-green) | Excluir coordenador | `execute_restricted_operations` |
| GET | `/api/dat/coordenadores/{id}/alocacoes/` | ![Stable](https://img.shields.io/badge/-stable-green) | Alocações do coordenador | `manage_admin_registries` \| `run_daily_operations` |

Gate em `DATCoordenadorViewSet.get_permissions` (`views/dat_module.py`).

### Áreas DAT — READ-ONLY

`DATAreaViewSet` é `viewsets.ReadOnlyModelViewSet` (`views/dat_module.py`):
**só existem GET de lista e de detalhe**. `POST`, `PUT`, `PATCH` e `DELETE`
retornam `405 Method Not Allowed` — a doc anterior anunciava um `POST` que a rota
nunca aceitou. Cadastro de área é feito pelo Django Admin.

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| GET | `/api/dat/areas/` | ![Stable](https://img.shields.io/badge/-stable-green) | Listar áreas (`?minimal=true` p/ select) | IsAuthenticated |
| GET | `/api/dat/areas/{id}/` | ![Stable](https://img.shields.io/badge/-stable-green) | Detalhe da área | IsAuthenticated |

`permission_classes = [IsAuthenticated]` (`DATAreaViewSet`, `views/dat_module.py`) — não exige
capability de DAT. A lista já vem filtrada por `ativo=True`.

---

## 📈 Métricas e Dashboards

### Mapa do Brasil

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| GET | `/api/metrics/map/` | ![Stable](https://img.shields.io/badge/-stable-green) | Dados para mapa | `HasPerm("view_map_metrics")` |
| GET | `/api/metrics/map/coordinators/` | ![Stable](https://img.shields.io/badge/-stable-green) | Mapa por coordenador | `HasPerm("view_map_metrics")` |

Gate em `metrics_map` e `metrics_map_coordinators` (`views/metrics/map_metrics.py`). Em `metrics_map`, `compras` conta pares município × projeto com `DATCompra` válida pela regra da compra (`services/compra_elegibilidade.py`); `data_inicio`/`data_fim` filtram as compras por `data_compra`. **Não** existe
`/api/metrics/map/summary/`, nem `/api/metrics/coordinators/`, nem
`/api/metrics/coordinators/{id}/`.

### Métricas de Equipe

Todas sob `/api/metrics/team/`, com a policy da tela `/dashboards/equipe`:
`CanViewTeamDashboard` (`view_team_dashboard` = `supervise_operations | manage_admin_registries`;
Diretoria e DAT; D30)
(`productivity_metrics` e `quality_metrics`, `views/metrics/dashboard_metrics.py`;
`formadores_metrics`, `views/metrics/formador_metrics.py`).

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| GET | `/api/metrics/team/productivity/` | ![Beta](https://img.shields.io/badge/-beta-yellow) | Produtividade da equipe | `CanViewTeamDashboard` |
| GET | `/api/metrics/team/formadores/` | ![Beta](https://img.shields.io/badge/-beta-yellow) | Métricas por formador | idem |
| GET | `/api/metrics/team/quality/` | ![Beta](https://img.shields.io/badge/-beta-yellow) | Indicadores de qualidade | idem |

**Não** existe `/api/metrics/quality/` — o caminho correto é
`/api/metrics/team/quality/`.

### Relatórios

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| GET | `/api/reports/status-counts/` | ![Stable](https://img.shields.io/badge/-stable-green) | Contagem por status | `CanViewReports` |
| GET | `/api/reports/top-projects/` | ![Stable](https://img.shields.io/badge/-stable-green) | Projetos com mais eventos | `CanViewReports` |
| GET | `/api/reports/weekly-approved/` | ![Stable](https://img.shields.io/badge/-stable-green) | Aprovações por semana | `CanViewReports` |
| GET | `/api/reports/by-uf/` | ![Stable](https://img.shields.io/badge/-stable-green) | Distribuição por UF | `CanViewReports` |
| GET | `/api/dashboard/overview/` | ![Stable](https://img.shields.io/badge/-stable-green) | Painel executivo geral | `HasPerm("view_overview_dashboard")` |
| GET | `/api/stats/home/` | ![Stable](https://img.shields.io/badge/-stable-green) | Contadores da home | IsAuthenticated |
| GET | `/api/pre-agenda/` | ![Stable](https://img.shields.io/badge/-stable-green) | Fila da pré-agenda (list-only) | `HasPerm("operate_preagenda")` |

`CanViewReports` = `operate_preagenda` \| `approve_solicitation` \|
`manage_admin_registries` (`rbac/policies.py`).

---

## 📥 Imports (planilhas)

Todos são `POST` `multipart/form-data` com o arquivo no campo **`file`**, e todos
usam o throttle scope `import` (30/min). O modo de execução vem no query param
**`dry_run`** — o default é `true` (preview); `?dry_run=false` aplica
(`ImportUsuariosView.post`, `views_import_usuarios.py`).

Importação pela tela é só do superusuário (decisão do dono, 02/10/2026): nenhuma capability abre estes endpoints, e os demais perfis recebem 403.

| Endpoint | Permissão |
|----------|-----------|
| `/api/usuarios/import/` | `IsAuthenticated` + `SuperuserOnly` |
| `/api/municipios/import/` | `IsAuthenticated` + `SuperuserOnly` |
| `/api/equipe-gerencia/import/` | `IsAuthenticated` + `SuperuserOnly` |
| `/api/dat/import-cadastros/` | `IsAuthenticated` + `SuperuserOnly` |
| `/api/produtos/import/` | `IsAuthenticated` + `SuperuserOnly` |
| `/api/deslocamentos/import/` | `IsAuthenticated` + `SuperuserOnly` |
| `/api/disponibilidade/import-bloqueios/` | `IsAuthenticated` + `SuperuserOnly` |
| `/api/controle/import-acoes/` | `IsAuthenticated` + `SuperuserOnly` |

A importação de eventos pela tela saiu em 07/11/2026 (#1628): `POST /api/solicitacoes/import/` não grava mais
(a URL cai no detalhe do router de solicitações e responde 405; o GET responde 404).

Imports assíncronos (ASQ-005): `POST /api/imports/bloqueios/`
(`IsAuthenticated` + `SuperuserOnly`), `GET /api/imports/` e
`GET /api/imports/{id}/` (`IsAuthenticated`, queryset filtrado por dono).

> ✅ Resolvido em #1649 (achado `M04-05`): o parse de `dry_run` é **fail-closed** — valor
> desconhecido permanece em dry-run (preview); só `false`/`0`/`no`/… disparam APPLY.

---

## 🔧 Options (Lookups)

Endpoints para popular dropdowns e selects no frontend.

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| GET | `/api/options/municipios/` | ![Stable](https://img.shields.io/badge/-stable-green) | Lista simplificada de municípios | IsAuthenticated |
| GET | `/api/options/projetos/` | ![Stable](https://img.shields.io/badge/-stable-green) | Lista simplificada de projetos | IsAuthenticated |
| GET | `/api/options/usuarios/` | ![Stable](https://img.shields.io/badge/-stable-green) | Lista de usuários para select | IsAuthenticated |
| GET | `/api/options/formadores-do-setor/` | ![Stable](https://img.shields.io/badge/-stable-green) | Formadores do setor do usuário | IsAuthenticated |
| GET | `/api/options/coordenadores/` | ![Stable](https://img.shields.io/badge/-stable-green) | Lista de coordenadores | IsAuthenticated |
| GET | `/api/options/tipos-evento/` | ![Stable](https://img.shields.io/badge/-stable-green) | Tipos de evento para select | IsAuthenticated |
| GET | `/api/options/produtos/` | ![Stable](https://img.shields.io/badge/-stable-green) | Produtos para select | IsAuthenticated |
| GET | `/api/options/areas/` | ![Stable](https://img.shields.io/badge/-stable-green) | Áreas DAT para select | IsAuthenticated |

Registro das rotas em `v2/backend/apps/core/urls.py` (paths `options-*`). **Não** existem
`/api/options/formadores/` (o nome é `formadores-do-setor`) nem
`/api/options/gerencias/` — para gerências use `GET /api/gerencias/`
(IsAuthenticated na leitura).

### Lookup (autocomplete)

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| GET | `/api/lookup/municipios/` | ![Stable](https://img.shields.io/badge/-stable-green) | Autocomplete de municípios | IsAuthenticated |
| GET | `/api/lookup/projetos/` | ![Stable](https://img.shields.io/badge/-stable-green) | Autocomplete de projetos | IsAuthenticated |
| GET | `/api/lookup/tipos-evento/` | ![Stable](https://img.shields.io/badge/-stable-green) | Autocomplete de tipos de evento | IsAuthenticated |
| GET | `/api/lookup/usuarios/` | ![Stable](https://img.shields.io/badge/-stable-green) | Autocomplete de usuários | `create_solicitation` \| `manage_admin_registries` |

`UsuarioLookup` é o único com gate de capability (`views_lookup.py`, D12).

Desde 05/10/2026: `/api/lookup/projetos/` devolve `pergunta_avaliar_formador` por projeto (da gerência;
`true` sem gerência); `/api/lookup/usuarios/` aceita vários papéis em `role` separados por vírgula
(`?role=Formador,Coordenador`, OU) e devolve `avaliavel` (função Formador sem a função Coordenador).
Desde 16/10/2026 (PR 9): `/api/lookup/projetos/` devolve também `responsavel_padrao` por projeto — `true` quando
deixar o coordenador responsável vazio faz de quem busca a responsável (papel COORDENADOR vigente na gerência do
projeto; global/privilegiado, em qualquer gerência), a mesma regra do `POST /api/solicitacoes/`.

Regra da compra (14/10/2026; SSOT `services/compra_elegibilidade.py`): `/api/lookup/municipios/?com_compra=true`
devolve os municípios com alguma `DATCompra` ativa e com quantidade > 0; com `projeto_id`, os liberados
para o projeto (mesmo projeto, mesma coleção ou, se o projeto é nome geral, mesma gerência; projeto
inexistente = lista vazia). `/api/lookup/projetos/?com_compra=true` esconde o projeto "em espera";
com `municipio_id`, só os liberados no município. `/api/options/projetos/?com_compra=true` faz o mesmo
(Plano Anual). Os filtros não valem para quem é isento (superusuário ou a capacidade
`create_solicitation_without_purchase`). `POST /api/solicitacoes/validate/` usa a mesma regra. Para quem
não é isento, o par sem compra vira **aviso** em `warnings` ("Sem compra neste município para este
projeto: o evento vai para aprovação.", desde 03/11/2026). Só o projeto em espera (sem compra em município
nenhum) vai para `errors` ("Este projeto não tem compra em município nenhum: fica em espera até a compra
entrar."). `/api/lookup/municipios/?projeto_id=..&marcar_sem_compra=true` não filtra pela compra: devolve
também os sem compra (ativos, sem hubs; teto de 100 sem `q` e de 50 com `q`), os com compra primeiro, e
cada um traz `sem_compra` e `projeto_em_espera`. O isento recebe `sem_compra: false`. Evento de mais de um
projeto (#2036, VIR-17 B): `projeto_2_id` e `projeto_3_id`, junto de `projeto_id`, pedem compra para todos
(id inexistente = lista vazia); `/api/lookup/projetos/?mesmo_grupo_de=<id>` devolve só o parceiro do combo
do projeto, da mesma gerência e do mesmo fluxo (VIR-17 F, 02/12/2026: lista vazia sem combo ou com mais de
um id). `/api/lookup/projetos/?para_criacao=true` (14/12/2026, campo Projeto da Nova Solicitação) põe no começo
cada combo cujos dois projetos passam pelos filtros, como `{id: "a+b", label: "A + B", kind: "combo",
projetos: [item A, item B]}`, e deixa de fora os cadastros antigos que juntavam os dois num só
(`COMBINADOS_ANTIGOS`); sem o parâmetro a lista não muda, e a validação do `POST` é a mesma.

Desde 21/12/2026: `/api/lookup/usuarios/` e `/api/lookup/projetos/` devolvem em ordem de dicionário (sem caixa
nem acento, desempate pelo id; os combos seguem no começo), e o teto vale depois da ordem: usuários 300 sem busca
e 50 com busca, projetos 200.

Desde 22/12/2026 (tela "Todos os Eventos"): `/api/lookup/projetos/?incluir_inativos=true` e
`/api/lookup/usuarios/?incluir_inativos=true` trazem também o projeto inativo (rótulo "… (inativo)") e a pessoa desligada
("… (desligado)"), para o evento antigo ser achável. Só vale para `manage_admin_registries` e superusuário; para os demais
é ignorado, sem erro e sem mudar a resposta. Com o parâmetro, o teto de projetos sobe de 200 para 1000. A série
(`eh_serie`) segue fora do lookup de projetos, ativa ou não. O item é o mesmo de sempre (sem CPF, login, e-mail nem telefone).

---

## ❤️ Health Checks

| Método | Endpoint | Status | Descrição | Permissão |
|--------|----------|--------|-----------|-----------|
| GET | `/healthz/` | ![Stable](https://img.shields.io/badge/-stable-green) | Health check básico — **na raiz, fora de `/api/`** | público |
| GET | `/healthz/detailed/` | ![Internal](https://img.shields.io/badge/-internal-gray) | DB + Redis + circuit breaker — superuser ou IP interno | 403 caso contrário |
| GET | `/api/readyz/` | ![Stable](https://img.shields.io/badge/-stable-green) | Readiness (DB + Redis) | AllowAny |
| GET | `/api/version/` | ![Stable](https://img.shields.io/badge/-stable-green) | SHA/tag da build em execução | AllowAny |
| GET | `/api/features/` | ![Stable](https://img.shields.io/badge/-stable-green) | Feature flags ativas | **IsAuthenticated** |
| GET/PUT | `/api/config/` | ![Stable](https://img.shields.io/badge/-stable-green) | Configurações operacionais (leitura **e escrita**; o PUT grava só as chaves enviadas: chave ausente mantém o valor atual e chaves que o serializer não conhece ficam no JSON) | `manage_admin_registries` (DAT e superusuário; até 05/11/2026, `manage_purchases_and_materials` \| `approve_solicitation`) |

Provas: `/healthz/` e `/healthz/detailed/` estão em `v2/backend/config/urls.py`
(fora do `include("apps.core.urls")` do path `api/`) — `/api/healthz/` **não existe**.
`/api/features/` usa `@permission_classes([IsAuthenticated])` (view `features`, `views_health.py`),
não `AllowAny`. `/api/config/` aceita `GET` e `PUT` e é gateado por capability
(`config_view`, `views_config.py`), não por `IsAuthenticated`: só `HasPerm("manage_admin_registries")`,
a mesma capacidade da tela `/dat/admin/configuracoes`. Decisão do dono de 05/11/2026: o Controle
(`approve_solicitation`) e quem só tem `manage_purchases_and_materials` não leem nem gravam o buffer
RD-04 e o teto de horas.

---

## 🔐 Permissões

### Classes de Permissão

As classes `IsSuperintendencia`, `IsControleOrSuper`, `IsDATOrSuper` e `IsDAT`
**não existem no código** — o padrão "permission class por nome de grupo" é
banido pelo `rbac_lint` (`v2/backend/apps/core/rbac/__init__.py`, docstring "Nunca fazer";
`apps/core/tests/test_rbac_lint.py`). Autorização é por **capability**, não por
grupo. O que existe:

| Classe | Onde | Semântica |
|--------|------|-----------|
| `AllowAny` | DRF | Acesso público |
| `IsAuthenticated` | DRF | Usuário logado |
| `HasPerm("<codename>")` | `rbac/permissions.py` | Exige a capability; suporta OR (`HasPerm("a") \| HasPerm("b")`) |
| `SuperuserOnly` | `rbac/permissions.py` | Só superuser |
| `IsOwnerOrPrivileged` | `rbac/permissions.py` | Object-level: dono do registro ou `edit_solicitation_as_owner_or_privileged` dentro do escopo (`user_can_access_solicitacao`) |
| `HasSectorAccess` | `rbac/permissions.py` | Escopo por gerência (`EquipeGerencia`) para a grade mensal |
| `Can*` (Policy) | `rbac/policies.py` | Policy nomeada = OR de capabilities com semântica única |

Policies usadas nesta referência (`rbac/policies.py`):

| Policy | Capabilities aceitas |
|--------|----------------------|
| `CanUseGcal` | `operate_preagenda`, `approve_solicitation` |
| `CanViewTeamDashboard` | `supervise_operations`, `manage_admin_registries` |
| `CanAccessAuditLogs` | `manage_admin_registries`, `operate_preagenda` |
| `CanViewComprasStats` | `manage_admin_registries`, `manage_purchases_and_materials`, `run_daily_operations` |
| `CanViewComprasDashboard` | `view_compras_dashboard`, `manage_admin_registries` |
| `CanViewComprasPendencias` | as 3 de stats + `view_compras_dashboard` |
| `CanViewReports` | `operate_preagenda`, `approve_solicitation`, `manage_admin_registries` |
| `CanViewAllAvailability` | `view_all_availability` |
| `CanAccessSolicitationApprovals` | `solicitation_approval_basis` (3 bases: superuser, vínculo GERENTE na Superintendência, `approve_solicitation` do pacote) |

Quais **grupos** têm cada capability é assunto de outro documento — o SSOT é
[rbac_authorization_matrix.md](rbac_authorization_matrix.md) §4. A matriz Grupo ×
Capability é `FUNCTIONAL_PERMISSIONS_SEED` e muda só por PR (D21 / ADR-020, que
substituiu a D17); o Django Admin a mostra só para leitura. No modo padrão `lotacao`
(PR 12) o grupo não dá poder: a capability vem do pacote do perfil da gerência, pelo
vínculo. Não replique essa tabela aqui.

### Regra de Aprovação SUPER

> **Atualização PR 11 das permissões (2026-10-17):** a regra é `access_solicitation_approvals`,
> SSOT `solicitation_approval_basis` (`apps/core/rbac/policies.py`). Nenhum grupo aprova.
> O campo `can_approve_super` permanece no payload de `/api/me/` por compat
> externa (lê a mesma policy), mas não é fonte de decisão no frontend.

```python
# Atual — policy `access_solicitation_approvals` (3 bases, nesta ordem)
access_solicitation_approvals = (
    is_superuser
    OR vinculo_vigente(papel="GERENTE", gerencia.nome="SUPERINTENDENCIA")  # só o SUPER dessa gerência
    OR "approve_solicitation" IN capacidades  # pacote do DAT e do Controle, por vínculo EQUIPE/GERENTE
)

# [legacy] mantido em /api/me/ por compat externa; não usar para decisão nova.
can_approve_super = access_solicitation_approvals
```

Para decisão nova, consuma `GET /api/me/policies/` e leia
`access_solicitation_approvals` (`rbac/policies.py`).

---

## 📄 Paginação

O padrão global é `apps.core.pagination.StandardPagination` (`apps/core/pagination.py`),
ligada via `REST_FRAMEWORK["DEFAULT_PAGINATION_CLASS"]` em `config/settings.py`. Default
`page_size=100` e **honra `?page_size=` até 500** em toda listagem que não sobrescreve
`pagination_class` (#1653). `?page=` também funciona.

> Antes de 2026-08-20 o padrão era `PageNumberPagination` cru (ignorava `?page_size` e
> capava em 100). O #1653 trocou o default global — a descrição antiga é texto legado.

Endpoints com paginador próprio (default/teto diferentes do global):

| Endpoint | Classe | Default | Máx. |
|---|---|---:|---:|
| `/api/deslocamentos/` | `DeslocamentoPagination` (`views_deslocamento.py`) | 50 | 100 |
| `/api/gcal/list/` | `LargePagination` (`pagination.py`) | 200 | 1000 |
| `/api/gcal/dashboard/events/` | `DashboardEventsPagination` (`views_gcal/helpers.py`) | 20 | 100 |
| `/api/usuarios-admin/` | `LargePagination` (`pagination.py`) | 200 | 1000 |

Endpoints de `/api/options/*` não são paginados (`pagination_class = None`).

### Request

```
GET /api/solicitacoes/?page=2
```

### Response

```json
{
  "count": 150,
  "next": "http://api/solicitacoes/?page=2",
  "previous": null,
  "results": [...]
}
```

---

## ⚠️ Erros

### Códigos HTTP

| Código | Significado |
|--------|-------------|
| 200 | Sucesso |
| 201 | Criado com sucesso |
| 202 | Aceito (processamento assíncrono) |
| 400 | Erro de validação |
| 403 | Sem sessão (`code: NOT_AUTHENTICATED`) ou sem permissão (`code: PERMISSION_DENIED`). A API não responde 401: a única autenticação é a de sessão, que não manda `WWW-Authenticate`, e o DRF devolve 403 |
| 404 | Não encontrado |
| 409 | Conflito (ex: evento já publicado; excluir registro em uso: o `ProtectedError` vira 409 `CONFLICT` com os tipos de registro vinculados no `detail`, nunca os registros) |
| 429 | Rate limit excedido |
| 500 | Erro interno |

### Formato de Erro

`custom_exception_handler` normaliza **toda** resposta de erro para um objeto
plano com `detail` + `code` (+ `errors` quando há erro de campo) —
`apps/core/exceptions.py`. `code` vem em **MAIÚSCULAS**
(`_get_error_code`, `apps/core/exceptions.py`).

```json
{
  "detail": "<mensagem da permission class>",
  "code": "PERMISSION_DENIED"
}
```

### Erros de Validação

Os erros de campo **não** ficam na raiz: são agrupados sob `errors`
(`_standardize_error_response`, `exceptions.py`). Para o `ValidationError` do DRF (o caso comum de
serializer), `code` é `INVALID` — vem do `default_code` da exceção, não do mapa
de nomes (`_get_error_code`, `exceptions.py`).

```json
{
  "detail": "Erro de validação.",
  "code": "INVALID",
  "errors": {
    "inicio": ["Este campo é obrigatório."],
    "non_field_errors": ["Erro geral"]
  }
}
```

---

## 🚀 Rate Limiting

Valores de produção — `REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]` (`v2/backend/config/settings.py`).

| Escopo | Limite | Descrição |
|--------|--------|-----------|
| `anon` | 1000/hour | Usuários não autenticados (por IP) |
| `user` | 6000/hour | Usuários autenticados (por pessoa) |
| `availability_check` | 60/min | Verificação de conflitos |
| `metrics` | 30/min | Métricas (geo + agregações) |
| `reports` | 30/min | Relatórios (agregações pesadas) |
| `gcal_write` | 10/min | Escritas no Google Calendar (publish/batch) |
| `export` | 10/min | Exports CSV/JSON |
| `import` | 30/min | Uploads de importação (balde único por usuário) |
| `login` | 30/minute | `/auth/login/`, por IP |
| `change_password` | 20/min | Troca de senha self-service |
| `oauth` | 10/hour | `/api/oauth/google/start/` |
| `ponte_municipios` | 60/hour | `/api/ponte/municipios-com-compra/`, por consumidor (e por IP, para senha errada) |

**Por que estes valores (2026-10)**: `user` precisa caber as telas que se atualizam sozinhas — Pré-agenda
(3 pedidos a cada 20 s), Aprovações (1 a cada 20 s) e Grade Mensal (2 a cada 30 s) somam ~960/h com as três
abertas; 1000/h estourava em ~25 min de Pré-agenda aberta. `anon` e `login` são **por IP**, e o escritório
inteiro sai pelo mesmo endereço. Quem barra força bruta de senha é o bloqueio **por conta**
(`ACCOUNT_LOCKOUT_THRESHOLD` = 10 erros → 15 min; 50 erros somando todos os IPs → 30 min, `views_auth.py`),
que não mudou. Desde 2026-10 o `/admin/login/` usa os mesmos contadores e o mesmo `LOGIN_FAILED` (erros na API
e no admin somam), e com a conta bloqueada a senha nem é testada. O 429 do DRF traz o cabeçalho `Retry-After` (segundos); o frontend o lê em `fetchAPI`
(`error.retryAfter`) e Aprovações, Pré-agenda e Grade Mensal pausam o polling por esse tempo. Antes do Django há o `limit_req`
do nginx do frontend (30 r/s por cliente, rajada de 60, resposta 429 sem `Retry-After`) — ver
[deploy.spec](specs/infra/deploy.spec.md).

**Nota**: fora de produção os limites são relaxados (override em `ENVIRONMENT == "development"` de `REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]`, `settings.py`) —
não são exatamente "10x" para todos os escopos (`login` vai a `1000/minute`).

---

## 📚 Documentação Swagger

Quando habilitado (drf-spectacular):

| URL | Descrição |
|-----|-----------|
| `/api/schema/` | OpenAPI 3.0 Schema (JSON/YAML) |
| `/api/docs/` | Swagger UI interativo |
| `/api/redoc/` | ReDoc (alternativa) |

---

**Mantido por**: Equipe AS v2
