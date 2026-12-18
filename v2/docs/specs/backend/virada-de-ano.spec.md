---
title: Virada de ano (visibilidade por ano, núcleo)
status: draft
last_verified: 2026-12-18
sources_of_truth:
  - v2/backend/apps/core/services/visibilidade_ano.py
  - v2/backend/apps/core/models/liberacao_historico.py
  - v2/backend/apps/core/migrations/0148_liberacao_historico.py
  - v2/backend/config/settings.py
  - v2/backend/apps/core/tests/test_visibilidade_ano.py
  - v2/backend/apps/core/tests/test_liberacao_historico_modelo.py
  - v2/backend/apps/core/tests/test_visibilidade_ano_guarda.py
owner: backend
related:
  - ../INDEX_SDD.md
  - ./README.md
  - ./rbac.spec.md
  - ./relacionamento.spec.md
---

# Virada de ano: visibilidade por ano

> **Estado: só o núcleo (PR 1 de 7), DESLIGADO e sem nenhuma view ligada.** Nada do que está aqui muda o que alguém
> vê hoje. Os PRs 2 a 7 ligam as telas, a tela de liberação e o interruptor, e nenhum deles entra na `main` antes da
> carga da virada (02 ou 04/01/2027). Enquanto isso o status desta spec é `draft`.

## Propósito

Um mecanismo permanente, que dispensa comando manual a cada 01/01: cada dado tem um **ano de referência**, e quem não
é do histórico enxerga só o ano vigente e os seguintes (mais o ano anterior até 31/01). **Nada é apagado.** O sistema
só decide o que cada pessoa vê nas telas, nos relatórios e nas exportações.

## Ano vigente e carência

- **Ano vigente** = ano de hoje em `America/Fortaleza`, derivado do calendário (`timezone.localdate(timezone=FORTALEZA)`,
  não o fuso ativo da requisição). 31/12 às 23h30 em Fortaleza ainda é o ano velho, mesmo já sendo 01/01 em UTC.
- **Ano fixado** (exceção, só do superusuário; a rota é do PR 6): `Config` `virada_de_ano`, campo `ano_fixado`. Só vale
  com o mecanismo ligado (os dois níveis). Valor que não seja um inteiro é ignorado.
- **Carência** = hoje (Fortaleza) <= 31/01 do ano vigente, o dia inteiro. Na carência o ano anterior vale como vigente
  para todos. Com ano fixado a regra é a mesma, aplicada ao ano fixado.
- **Regra de visibilidade para todos:** `ano_de_referencia >= ano_vigente`, ou `== ano_vigente - 1` na carência. É `>=`,
  não `==`: o que tem ano futuro nunca some.

## Interruptor em dois níveis

Só filtra com os **dois** ligados. Desligado em qualquer nível, nenhuma função filtra, todo `Q` volta vazio (para qualquer
usuário, até o anônimo e o nulo) e o sistema se comporta como hoje.

| Nível | Onde | Quem muda | Padrão |
|---|---|---|---|
| mestre (implantação) | variável de ambiente `VIRADA_DE_ANO_ATIVA` lida em `settings.py` (`ler_virada_de_ano_ativa`) | quem recria a stack | **desligado** |
| operacional | campo `ativo` do `Config` `virada_de_ano` (`{"ativo": bool, "ano_fixado": int \| null}`) | só o superusuário (rota do PR 6) | desligado (sem a chave) |

- `VIRADA_DE_ANO_ATIVA`: `true` ou `1` ligam; ausente, vazio, `false` e `0` desligam; qualquer outro valor derruba a
  subida (erro de digitação no kill switch não passa calado). É lida **na hora da chamada** (`settings.VIRADA_DE_ANO_ATIVA`),
  e com o mestre desligado o `Config` nem é consultado. Trocar exige recriar a stack pelo procedimento de produção
  (Environment da stack no Portainer, **Update the stack**; nunca `docker restart`), como o `RBAC_FONTE`.
- **Nota do `Config`:** `get_cfg` ordena por `-effective_at` e, no Postgres, o NULL vem primeiro no decrescente. Gravar
  **sempre uma linha só** para esta chave (`update_or_create`), com `effective_at` preenchido, sem agendar por ele nem
  duplicar a linha (o `PUT /api/config/` grava assim, com `update_or_create`). Com uma linha a ordem não importa; com duas,
  a de `effective_at` vazio passaria na frente. Esta chave **não** entra nos `_CAMPOS_POR_CHAVE` do `PUT /api/config/`:
  essa rota aceita `manage_admin_registries`, e o DAT mudaria o ano. A rota própria, só do superusuário, é do PR 6.

## Quem lê o quê

As classes são exclusivas e a primeira que valer ganha (`_classe` em `visibilidade_ano.py`).

| Classe | Quem | Como se reconhece | Vê |
|---|---|---|---|
| histórico | superusuário e o DAT | `ve_historico(user)`: mecanismo desligado, superusuário ou capacidade `manage_admin_registries` | tudo; lê e escreve |
| liberação | o Controle | `ve_liberacao(user)`: vínculo EQUIPE ou GERENTE **vigente** na gerência **ativa** `CONTROLE`, por lotação | o corrente mais o que o DAT liberou; **só leitura** |
| nenhuma | os demais | | só o corrente |

- **Capacidade e lotação, nunca grupo.** Dar o grupo `DAT` ou `Controle` sem o vínculo não muda nada.
- **Acoplamento registrado:** quem receber `manage_admin_registries` pela tela Funções, em qualquer gerência, passa a ver
  o histórico (e a escrever nele). Travar a capacidade na gerência DAT é um PR próprio depois de 04/01 (fora do
  congelamento da tela Funções, 21/12 a 04/01).
- O gerente da Superintendência aprova, mas **não** é do Controle: não recebe liberação.
- Mecanismo desligado: `ve_historico` vale para todo usuário autenticado (ninguém é escondido) e `ve_liberacao` é sempre
  falso. Anônimo e `None` nunca são de classe nenhuma.

## Ano de referência e `Q` por natureza do dado

Cada função recebe o usuário e devolve um `Q`. Quem é do histórico (ou o mecanismo desligado) recebe `Q()`, que não
filtra. A liberação só é lida do banco para a classe liberação.

| Função | Dado | Ano de referência | Observação |
|---|---|---|---|
| `q_visivel_datado(user, inicio, fim=None)` | `DateTimeField`: evento (`Solicitacao`), bloqueio | o dia do **início**, em Fortaleza | intervalo sobre o início (`inicio >= 01/01/N 00:00 -03:00`), nunca `__year` |
| `q_visivel_data(user, inicio, fim=None)` | `DateField`: deslocamento, demanda | a data de início | comparação por data simples, sem fuso |
| `q_visivel_ano(user, campo)` | compra (`ano_uso`), registro, cadastro, ação, plano, ciclo | o campo `ano` | **ano nulo é sempre visível** (o DAT classifica) |
| `q_visivel_demanda(user)` | demanda do Relacionamento | `data_contato` | a demanda **aberta** (não concluída) continua visível até ser concluída |
| `q_visivel_solicitacao(user)` | evento | `inicio` e `fim` | **sem exceção para o pendente**: o pendente do ano anterior vira histórico depois de 31/01 |

- **Cláusula de quem cruza a virada** (só com `fim` informado): começa em 31/12 do ano anterior ao **primeiro ano
  visível** e termina em 01/01 dele ou depois (`fim >= 01/01`, inclusive), então continua visível no ano novo. Na carência
  o ano anterior é tratado como vigente (e o primeiro ano visível é ele), então em janeiro de 2027 também aparece o que
  passou de 2025 para 2026; em 01/02 a cláusula passa a ser a de 2026 para 2027. O evento de 31/12 que acaba no mesmo dia
  é histórico; o de 01/01 é do ano novo. Leitura adotada, sem decisão expressa sobre o ano em que a cláusula conta durante a carência.
- **Liberação por mês ou ano inteiro (só para a classe liberação):** `LiberacaoHistorico` ativa com `mes` libera os
  eventos, bloqueios, deslocamentos e demandas **daquele mês** (limite do mês em Fortaleza, não em UTC); com `mes` nulo
  libera o **ano inteiro**, e só ele alcança os dados que só têm "ano". Liberar dezembro não mostra nenhuma compra, plano
  ou ação. A condição de ano soma-se (AND) ao escopo do papel: a liberação só tira a trava de ano, e não dá alcance de
  outra gerência.
- **Compra:** conta pelo `ano_uso` (ano em que a coleção será usada), não pela data da compra. A **regra da compra**
  (`compra_elegibilidade.py`) continua aceitando compra de qualquer ano e não usa estes `Q`. A pendência de compra segue
  casando evento de qualquer ano, até haver decisão.

## `LiberacaoHistorico`

| Campo | Tipo | Regra |
|---|---|---|
| `ano` | smallint | ano liberado (a API do PR 6 recusa o vigente e os futuros) |
| `mes` | smallint, nulo | 1 a 12; **nulo = ano inteiro** |
| `motivo` | texto | obrigatório, mínimo de 10 caracteres (`CheckConstraint`) |
| `liberado_por`, `liberado_em` | FK `PROTECT`, datetime | quem e quando liberou |
| `revogado_por`, `revogado_em`, `motivo_revogacao` | FK `PROTECT` nula, datetime nulo, texto | a retirada vem **completa ou nenhuma** (`CheckConstraint`) |

- **Uma liberação ativa por janela:** `UniqueConstraint(ano, mes)` parcial em `revogado_em IS NULL`, com
  `nulls_distinct=False` (o ano inteiro também é uma só). Retirar não apaga: a linha vira registro, e a mesma janela pode
  ser liberada de novo.
- A liberação **não tem destinatário na tabela**: vale sempre para o Controle, só leitura.
- Migração `0148`, reversível (apaga a tabela; zero linhas antes da primeira liberação). Desligar o mecanismo não exige migração.

## Regra de ouro e guarda estrutural

O filtro **nunca** entra no `Manager`. Choque de horário (RD), regra da compra, aprovação (PA), importador, ponte,
sincronização e payload do Google, `conferir_agenda` e Celery leem **todos** os anos. Quem lê para pessoas (telas,
relatórios, exportações, lotes por lista de ids) aplica o `Q` explicitamente.

`tests/test_visibilidade_ano_guarda.py` trava isso:

- o `Manager` dos 11 modelos com ano (e o de `LiberacaoHistorico`) é o `models.Manager` padrão, sem `WHERE`, e nenhum
  arquivo de `models/` importa `visibilidade_ano`;
- a catraca contra o "leitor esquecido": um scanner por AST acha toda leitura `Modelo.objects` de view ou de serviço de
  leitura que não passa por `visibilidade_ano`; ela precisa estar na `ALLOWLIST` com rótulo (`maquina`, `regra` ou
  `pendente`) e comentário. **A lista parte vazia neste PR e a árvore real ainda não é varrida:** o primeiro passo do PR 2
  é semear a lista com as leituras de hoje e passar a varrer. No PR 7, `pendente` sobrando só pode ligar se virar
  `vaza_aceito` (tela, motivo e data do aceite, a "lista escrita das telas que vazam").

## Decisões do projeto (18/12/2026) que o núcleo implementa

- D1: o evento pendente do ano anterior vira histórico depois de 31/01, sem exceção (também nos lotes).
- D2: a regra da compra continua aceitando compra de qualquer ano.
- D4: a liberação é **só leitura** e **só para o Controle** (o DAT já vê tudo); escrita em histórico é só do superusuário e do DAT.
- D5: dados só com ano liberam pelo ano inteiro; o mês libera eventos, bloqueios, deslocamentos e demandas.
- D6: a demanda aberta do Relacionamento continua visível até ser concluída.
- Propostas fechadas: o evento, bloqueio ou deslocamento que cruza 31/12 para 01/01 aparece também no ano novo; registro,
  cadastro, ação e compra sem ano ficam sempre visíveis; fixar o ano é só do superusuário; "o Controle" da liberação é quem
  tem vínculo vigente na gerência Controle, por lotação.

## O que ainda NÃO existe (PRs 2 a 7)

- A aplicação do filtro em qualquer view, serviço de leitura, relatório, lote ou exportação (PRs 2 a 5).
- A recusa de **escrita** sobre histórico (`historico_so_leitura`, 403 "somente leitura" e 404 para quem não vê), a
  `impressao_visibilidade` da chave do cache da Grade e o `mes_visivel` da Grade (PRs 2 e 3).
- A API `/api/historico/...`, a tela de liberação, a rota do superusuário que grava `ativo` e `ano_fixado`, as entradas
  `LIBERAR_HISTORICO` e `REVOGAR_HISTORICO` do `AuditLog` (PR 6).
- Ligar: varredura do URLconf, medições em produção (só contagens), ensaio no clone com 01/02 simulado (PR 7).

## Como provar

Em `v2`, no container do worktree:

```bash
make verify-fast T="apps/core/tests/test_visibilidade_ano.py apps/core/tests/test_liberacao_historico_modelo.py apps/core/tests/test_visibilidade_ano_guarda.py"
```

O repositório não usa `freezegun`: a data é simulada com `mock.patch("django.utils.timezone.now", ...)`, e por isso o
serviço chama `timezone.localdate(...)` pelo módulo (nunca `from django.utils.timezone import now`).
