# Guia: Disponibilidade Multi-Setor

Este guia documenta a funcionalidade de visualização de disponibilidade por setor.

## Visão Geral

A funcionalidade de disponibilidade permite visualizar a grade mensal de formadores/coordenadores e seus bloqueios de disponibilidade. Com o suporte multi-setor, coordenadores e gerentes de outros setores (Vidas, Fluir, ACerta, etc.) podem visualizar a grade do seu próprio setor.

## API

### GET /api/availability/monthly

Retorna a grade mensal de disponibilidade.

**Query Parameters:**

| Parâmetro | Tipo | Obrigatório | Descrição |
|-----------|------|-------------|-----------|
| `year` | int | Sim | Ano (YYYY) |
| `month` | int | Sim | Mês (1-12) |
| `role` | string | Sim | "FORMADOR" ou "COORDENADOR" |
| `gerencia_id` | int | Não | ID da gerência. **Se omitido, o escopo vem do usuário** — ver abaixo |
| `sector` | string | Não | Filtro por nome do projeto |
| `q` | string | Não | Filtro por nome do formador; o e-mail só entra se o termo não tem dígito (pode levar o CPF) |

> 🔴 **Corrigido em 2026-07-24.** Este guia dizia que omitir `gerencia_id` "assume
> SUPERINTENDENCIA (SUPER)". **Falso.** Em `MonthlyAvailabilityView.get` (`apps/core/views_availability_monthly.py`),
> quando `gerencia_id is None`:
>
> - quem tem a capability `view_all_availability` recebe escopo **amplo** (`has_wide_scope`,
>   `cache_scope="wide"`);
> - os demais são escopados aos usuários das **próprias** gerências via `EquipeGerencia`
>   (`EquipeGerencia.gerencias_de_atuacao`, no `else` do mesmo ramo);
> - quem não tem papel G/C/A vigente em gerência ativa recebe **403** antes de chegar à view
>   (`HasSectorAccess`); o ramo "só o próprio usuário" da view não é alcançado (ver "Permissões").
>
> `build_monthly_grid` é então chamado com `gerencia_id=None` **+ `allowed_user_ids`** (mais abaixo, no mesmo `MonthlyAvailabilityView.get`).

**Exemplos:**

```bash
# Escopo derivado do usuário (amplo ou das próprias gerências; sem vínculo G/C/A = 403)
GET /api/availability/monthly?year=2026&month=1&role=FORMADOR

# Grade do setor Vidas (gerencia_id=2)
GET /api/availability/monthly?year=2026&month=1&role=FORMADOR&gerencia_id=2

# Grade filtrada por projeto
GET /api/availability/monthly?year=2026&month=1&role=FORMADOR&gerencia_id=2&sector=VIDA%20E%20CIÊNCIAS
```

**Resposta:**

```json
{
  "days": [1, 2, 3, ..., 31],
  "legend": {
    "E": "1 evento",
    "2": "≥2 eventos",
    "P": "Bloqueio parcial",
    "T": "Bloqueio total",
    "X": "Evento + bloqueio",
    "D": "Deslocamento",
    "D1": "Evento + deslocamento"
  },
  "people": [
    {
      "id": 123,
      "name": "João Silva",
      "email": "joao@example.com",
      "ch_month": 40.5,
      "ch_year": 320.0
    }
  ],
  "cells": [["E", "", "2", ...], ...],
  "pendentes": ["0:6"],
  "details_index": {
    "0:2": [{"tipo_item": "evento", "id": 456, "municipio": "Fortaleza", "data": "2026-01-03",
             "inicio": "08:00", "fim": "12:00", "tipo": "Formação"}],
    "0:9": [{"tipo_item": "deslocamento", "id": 54, "origem": "Fortaleza", "destino": "Sobral",
             "inicio": "2026-01-10", "fim": "2026-01-11", "meio_transporte": "Ônibus"}],
    "0:4": [{"tipo_item": "bloqueio", "id": 77, "tipo": "Parcial", "data_inicio": "2026-01-05",
             "data_fim": "2026-01-05", "inicio": "14:00", "fim": "18:00"}]
  }
}
```

`details_index` (chave `"linha:coluna"`, base 0) tem entrada para toda célula com código (E, 2, X, D1,
D, P, T; desde 27/11/2026). Na lista vêm os eventos, depois os deslocamentos, depois os bloqueios;
`tipo_item` diz qual é qual. Datas em AAAA-MM-DD; horas em HH:MM no fuso local. O bloqueio traz
`data_inicio` e `data_fim` além das horas, porque pode durar vários dias: num bloqueio de 10 a 12,
o dia 11 mostra as datas, e a tela escreve "10/01/2026 08:00 a 12/01/2026 17:00" (no mesmo dia,
só a hora de início e de fim). O `motivo` do bloqueio e a `observacao` do deslocamento nunca saem
na grade, porque podem ser pessoais.

**Evento pendente (só na visão da Superintendência, 17/12/2026).** Quando `gerencia_id` é o da gerência
`SUPERINTENDENCIA`, o evento **pendente** de aprovação do fluxo SUPER (não o `NAO_SUPER` sem compra, nem o
reprovado) de quem está na lista marca o dia à parte: `pendentes` é a lista das células `"linha:coluna"` com
pendente, a legenda ganha a chave `"pendente": "Pendente de aprovação"` e o detalhe da célula lista o evento,
logo depois dos aprovados, com `"pendente": true`. O **código do dia não muda** e a CH e o
choque também não: a pendente não conta horas (`horas_formacao` lê só o aprovado) e não vira
`2`, `X` ou `D1`. O dia só com pendente fica com código vazio, mas com detalhe. Em qualquer outra gerência, e sem
`gerencia_id`, `pendentes` vem vazia e a legenda não tem a chave. A tela mostra a bolinha cinza junto do código (ou
sozinha), com o texto "Pendente de aprovação" no nome acessível e no título do botão, na legenda e no detalhe.

### GET /api/availability-blocks/

Retorna os bloqueios de disponibilidade visíveis para o usuário.

**Permissões:** ver a seção "Permissões" abaixo — a regra é a capability
`view_all_availability`, não o nome do grupo.

## Permissões

> 🔴 **Reescrito em 2026-07-24.** As duas tabelas anteriores estavam erradas em dois pontos:
> diziam que **Controle é BLOQUEADO** na grade mensal (é o oposto — Controle é privilegiado) e
> que **Superintendência vê todos os bloqueios** (não vê).
>
> O eixo real é a capability **`view_all_availability`**. Desde o PR 12 (modo padrão `lotacao`) ela
> vem do **pacote do perfil** da gerência, pelo vínculo `EQUIPE`/`GERENTE` vigente: perfis
> `CONTROLE` e `ADMIN_OPERACIONAL` (DAT), em `apps/core/services/rbac_pacotes.py`. O seed
> (`group_names=("Controle", "DAT")` em `apps/core/services/functional_permissions_seed.py`) só dá
> poder no modo de emergência `uniao`. A matriz muda só por PR e o Django Admin é somente leitura
> (D21); `rbac_diff --auditar` confere banco = seed no pós-deploy.

### Grade Mensal (`MonthlyAvailabilityView`)

`permission_classes` de `MonthlyAvailabilityView` inclui `CanViewAllAvailability` (`apps/core/views_availability_monthly.py`).

| Perfil | Acesso |
|--------|--------|
| Superuser | Escopo amplo (`cache_scope="wide"`) |
| **Controle e DAT** (têm `view_all_availability` pelo vínculo na gerência) | Escopo amplo — **não é bloqueado** (`has_wide_scope` no ramo `gerencia_id is None` de `MonthlyAvailabilityView.get`) |
| Com `gerencia_id` | Apenas se o usuário atua na gerência (papel G/C/A vigente; senão 403) |
| Sem `gerencia_id`, com vínculo | Usuários das próprias gerências via `EquipeGerencia.gerencias_de_atuacao` (mesmo ramo, sem `has_wide_scope`) |
| Sem `gerencia_id`, sem vínculo | **403** — `HasSectorAccess` nega quem não tem papel G/C/A vigente em gerência ativa (`EquipeGerencia.gerencias_de_atuacao`) nem `view_all_availability`; Formador sozinho também dá 403. O ramo "só o próprio usuário" da view não é alcançado |

> ⚠️ O docstring de `MonthlyAvailabilityView` (`views_availability_monthly.py`) ainda repete o texto antigo
> "Controle: BLOQUEADO". O comentário autoritativo é o que abre o ramo `gerencia_id is None` em
> `MonthlyAvailabilityView.get` ("Sem gerencia_id, restringir escopo..."). Drift no código.

### Bloqueios (`AvailabilityBlockViewSet`)

`permission_classes = [IsAuthenticated]` (em `AvailabilityBlockViewSet`, `apps/core/views_availability.py`); o escopo é
aplicado em `get_queryset`, invariante travado por `test_availability_privileged_invariant.py`
(ver o comentário `Invariante` em `is_privileged_user`, `views_availability.py`). "Privilegiado" =
`user_has_policy(user, "view_all_availability")` (em `is_privileged_user`, `views_availability.py`).

| Perfil | Visualização |
|--------|--------------|
| Superuser | Todos os bloqueios |
| **Controle e DAT** | Todos os bloqueios |
| **Superintendência** | ❌ **Não** — não tem `view_all_availability`; cai na regra de gerência |
| G/C/A vigente em gerência ativa | Bloqueios das pessoas da gerência (`AvailabilityBlockViewSet.get_queryset`, `views_availability.py`) |
| Demais (inclusive Formador) | Só os próprios (decisão do dono P9-1, 15/10/2026) |

### Delegação de bloqueio: criar, editar e apagar em nome de outro (PR 13)

`user_can_delegate_availability_block` (`apps/core/rbac/policies.py`) permite que
superuser, o Controle (`operate_preagenda`) e o DAT (`manage_admin_registries`) criem bloqueio **em nome de** um Formador
e editem ou apaguem bloqueio alheio (`AvailabilityBlockViewSet._assert_can_mutate`).
Desde a decisão do Projeto, 17/12/2026, a GERENTE e a COORDENADORA vigentes também, e desde 21/12/2026 o APOIO e o
coordenador como alvo: só para quem tem vínculo FORMADOR ou COORDENADOR vigente e conta ativa numa gerência onde elas
têm um desses papéis (Equipe não; pessoa de outra gerência, GERENTE e APOIO puros e conta desativada são recusados).
Quem tem dois papéis na mesma gerência (por exemplo COORDENADOR e também FORMADOR) entra no alcance de qualquer
gerente, coordenadora ou apoio dali, a colega inclusive. Na tela de Bloqueios, quem delega vê os campos "Formador" e
"Coordenador" (`GET /api/availability-blocks/alvos/?papel=`); em branco nos dois vale a própria agenda. O bloqueio do
coordenador só pesa num evento quando ele o acompanha.
Cada operação registra `AuditLog`: `DELEGATE_BLOCK_CREATE`, `DELEGATE_BLOCK_UPDATE` ou `DELEGATE_BLOCK_DELETE`.

⚠️ O **import** de bloqueios (rota só do superusuário, `SuperuserOnly` em
`views_import_bloqueios.py`) não passa por essa policy: grava `created_by` = quem rodou e um
`AuditLog` `DELEGATE_BLOCK_CREATE`, mas o bloco segue **auto-aprovado**. A partir de 31/07/2026 o
alvo precisa ser Formador ativo (`bloqueios_import.py`) — ver
[imports/disponibilidade.md](./imports/disponibilidade.md) e issue
[#1643](https://github.com/matheusnorjosa/aprender_sistema/issues/1643).

## Gerências e Setores

| Gerência | Setor | Fluxo |
|----------|-------|-------|
| SUPERINTENDENCIA | Super | SUPER |
| GERENCIA 2 | Vidas | NAO_SUPER |
| GERENCIA 3 | Fluir | NAO_SUPER |
| GERENCIA 4 | ACerta | NAO_SUPER |
| GERENCIA 5 | Brincando | NAO_SUPER |
| GERENCIA 6 | Sou da Paz | NAO_SUPER |
| GERENCIA INDIVIDUAL | Individual | NAO_SUPER |

## Vínculo de Usuários

Usuários são vinculados a gerências através da tabela `EquipeGerencia`:

```
Usuario ─── EquipeGerencia ─── Gerencia
              │
              └─ papel (GERENTE, COORDENADOR, APOIO, FORMADOR, EQUIPE)
```

Valores reais de `PAPEL_CHOICES` em `apps/core/models/organizacao.py`. `EQUIPE` (Equipe
administrativa) só diz "trabalha neste setor": não conta como vínculo de escopo na grade, mas dá o
pacote do perfil da gerência (no Controle e no DAT o pacote traz `view_all_availability`, o que dá
escopo amplo). Na grade, só G/C/A vigente conta como vínculo; Formador sozinho recebe 403.
*(Corrigido em 2026-07-24: não existe `APOIO_COORDENACAO`; o valor é `APOIO`.)*

O vínculo em `EquipeGerencia` é o que define o escopo **para quem não é privilegiado**.
Superusers (bypass de superuser em `user_has_policy`, `rbac/policies.py`) e portadores de `view_all_availability` **não** dependem
dele — ver "Permissões" acima.

## Cache

A grade mensal é cacheada no Redis por 5 minutos + jitter de até 30 s
(`_ttl_with_jitter` em `apps/core/utils/cache_utils.py`, usado em `MonthlyAvailabilityView.get`, `views_availability_monthly.py`).

Chave real (`chave_cache_grade` em `views_availability_monthly.py`, a SSOT):

```
monthly:v14:{monthly_ver}:{sha256 do JSON [year, month, role, cache_scope, setor, busca, teto, visibilidade, mes_visivel]}
```

- `v8` (F8, scan de 16/10/2026): os parâmetros entram num JSON e a chave usa o hash dele. O setor
  ausente é `null` (não mais `'*'`), então `sector=*` não colide com a grade sem filtro, e um `:` no
  setor ou na busca não desloca os campos. Setor sem espaço nas pontas (vazio = sem filtro), busca
  sem caixa.
- `v9` (item 38, 20/10/2026): a aba Coordenadores passou a marcar só quem ocupa a agenda
  (`ocupa_agenda_q`). Com o prefixo novo, a grade antiga do cache, que marcava quem não acompanha,
  deixa de ser servida.
- `v10` (grade enxuta, 27/11/2026): o `details_index` passou a ter detalhe de toda célula
  (deslocamento e bloqueio, com `tipo_item`). A grade antiga do cache não tinha esses itens.
- `v11` (14/12/2026): na Superintendência, a aba Coordenadores passou a listar também o Gerente ou Apoio
  que atua como formador (regra em `specs/backend/availability.spec.md`).
- `v12` (17/12/2026): a Superintendência ganhou `pendentes` e o `pendente` do detalhe. A grade antiga do
  cache não tinha a marca. A chave já separa a Superintendência das outras gerências (`cache_scope`
  `gerencia:{id}`), e toda mudança de status do evento (criar, aprovar, reprovar, reenviar, excluir) passa pelo
  `save`/`delete` da Solicitacao, que sobe a versão global: a marca aparece e some na consulta seguinte.
- `v13` (21/12/2026): a pessoa deixou de trazer `position_month`. O produto não trabalha com ranking de
  pessoas; a grade antiga do cache ainda levava o campo.

- `teto` = o teto de horas por evento vigente (`parametros_disponibilidade()`); salvar um teto
  novo em Configurações vale na consulta seguinte. `v6` entrou em 05/10/2026 com a CH com teto;
  `v7`, em 16/10/2026, com o S5 (nome e e-mail sem CPF, `q` com dígito não casa o e-mail).

- `monthly_ver` = `get_monthly_cache_version()` (em `MonthlyAvailabilityView.get`), a versão única
  `monthly_ver:__global__`. Toda mudança de bloqueio, evento ou participação sobe essa versão
  (`invalidate_availability_cache` → `_invalidate_monthly_cache`), então a grade de **todos** que olham
  refaz na consulta seguinte, sem varrer o Redis. Até 26/10/2026 (item 38) a chave levava a versão de
  quem olha e a mudança subia só a do dono: a agenda de outra pessoa ficava velha por até ~5 min.
- `cache_scope` ∈ `{"wide", "user:{id}", "gerencia:{id}"}` (decidido no ramo de `gerencia_id` de `MonthlyAvailabilityView.get`) — **substitui** o
  `gerencia_id` cru da chave antiga. É o que impede vazamento entre escopos.

*(Corrigido em 2026-07-24: a chave documentada era `monthly:v3:...:{gerencia_id}:...`, de duas
versões atrás.)*

## Endpoints relacionados não cobertos aqui

- `GET /api/availability/check/` e `POST /api/availability/check-many/` (rotas `availability-check` / `availability-check-many` em `apps/core/urls.py`) — autorização
  por `can_check_availability_for_others` (`views_availability.py`), distinta da regra
  de leitura acima. A resposta separa `conflicts` (barra: sobreposição, bloqueio, deslocamento)
  de `warnings` (só avisa: o choque de horário `C`, que a criação pede para confirmar; a
  `check-many/` aceita `projetos_ids` e `is_online`, 07/12/2026). O limite diário (M) não impede nada desde
  02/10/2026 e não é mais emitido desde 05/10/2026, por decisão do dono
  ([regras-disponibilidade.spec](./specs/domain/regras-disponibilidade.spec.md)).

## Referências

- [PLAN_multi_sector_availability.md](./_archive/plans/PLAN_multi_sector_availability.md) - Plano de implementação
- **RD-01..RD-08**: as regras de disponibilidade **não estão neste guia**. O SSOT é o docstring de
  módulo `apps/core/services/availability_service.py` (definição) e
  `apps/core/services/solicitacao_availability.py` (enforcement), além do
  [ADR-003](../../docs/architecture/project-decisions/ADR-003-availability-rules-timezone.md).
- Epic #379 - Disponibilidade Multi-Setor
