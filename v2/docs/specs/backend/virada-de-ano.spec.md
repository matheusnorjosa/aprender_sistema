---
title: Virada de ano (visibilidade por ano, núcleo)
status: draft
last_verified: 2026-12-22
sources_of_truth:
  - v2/backend/apps/core/services/visibilidade_ano.py
  - v2/backend/apps/core/models/liberacao_historico.py
  - v2/backend/apps/core/migrations/0152_liberacao_historico.py
  - v2/backend/config/settings.py
  - v2/backend/apps/core/tests/test_visibilidade_ano.py
  - v2/backend/apps/core/tests/test_liberacao_historico_modelo.py
  - v2/backend/apps/core/tests/test_visibilidade_ano_guarda.py
  - v2/backend/scripts/check_visibilidade_ano.py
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
> carga da virada (02 ou 04/01/2027). Enquanto isso o status desta spec é `draft`. A data em que o ano anterior some é
> **configurável** (decisão de Matheus de 21/12/2026, #2458); sem configuração vale 01/02 do ano vigente.

## Propósito

Um mecanismo permanente, que dispensa comando manual a cada 01/01: cada dado tem um **ano de referência**, e quem não
é do histórico enxerga só o ano vigente e os seguintes (mais o ano anterior até a data de corte). **Nada é apagado.** O sistema
só decide o que cada pessoa vê nas telas, nos relatórios e nas exportações.

## Ano vigente, carência e data de corte

- **Ano vigente** = ano de hoje em `America/Fortaleza`, derivado do calendário (`timezone.localdate(timezone=FORTALEZA)`,
  não o fuso ativo da requisição). 31/12 às 23h30 em Fortaleza ainda é o ano velho, mesmo já sendo 01/01 em UTC.
- **Ano fixado** (exceção, só do superusuário; a rota é do PR 6): `Config` `virada_de_ano`, campo `ano_fixado`. Só vale
  com o mecanismo ligado (os dois níveis). O `Config` é JSON livre: valor que não seja inteiro de **1900 a 2200** (texto,
  booleano, decimal, lista, `0`, `10000`) é **ignorado** e vale o ano do calendário, com um aviso no log (um por valor e por
  processo). O aviso diz o número, se for um inteiro de tamanho normal, e senão só o **tipo** do que veio: o `Config` é
  texto livre e o log nunca repete o que alguém digitou nele. Nenhuma leitura cai por causa dele.
- **Data de corte** = o **primeiro dia** em que o ano anterior some para quem não é do histórico (`data_de_corte()`).
  Vem do campo `corte` do `Config` `virada_de_ano`, no formato `AAAA-MM-DD` (por exemplo `"2027-01-06"`), e vale **só no
  ano em que cai**: um `corte` de 2027 não muda 2028 (lá vale o padrão), e um `corte` de 2027 gravado em dezembro de 2026
  já está pronto para janeiro (ainda não vale em 2026). **Padrão, quando o campo falta, é nulo ou é inválido: 01/02 do ano
  vigente** (a decisão da #2458: "o mais breve possível; se não der antes, em 01/02"). Só vale com o mecanismo ligado (os dois
  níveis). O `Config` é JSON livre: texto fora de `AAAA-MM-DD`, dia que não existe, número, booleano, lista ou objeto é
  **ignorado** (vale o padrão) com um aviso no log, um por tipo e por processo, que diz só o **tipo** do que veio, nunca o
  que foi digitado. Campo ausente ou nulo não avisa. Nenhuma leitura cai por causa dele.
- **Carência** = hoje (Fortaleza) **antes** da data de corte, o dia inteiro anterior a ela (a meia-noite de Fortaleza
  vira o dia). Na carência o ano anterior vale como vigente para todos. Sem `corte` válido no `Config`, a carência acaba no padrão (01/02).
  Com ano fixado a regra é a mesma, aplicada ao ano fixado (o `corte` precisa cair nesse ano).
- **Regra de visibilidade para todos:** `ano_de_referencia >= ano_vigente`, ou `== ano_vigente - 1` antes da data de corte
  (na carência). É `>=`,
  não `==`: o que tem ano futuro nunca some.

## Interruptor em dois níveis

Só filtra com os **dois** ligados. Desligado em qualquer nível, nenhuma função filtra, todo `Q` casa tudo (para qualquer
usuário, até o anônimo e o nulo) e o sistema se comporta como hoje.

| Nível | Onde | Quem muda | Padrão |
|---|---|---|---|
| mestre (implantação) | variável de ambiente `VIRADA_DE_ANO_ATIVA` lida em `settings.py` (`ler_virada_de_ano_ativa`) | quem recria a stack | **desligado** |
| operacional | campo `ativo` do `Config` `virada_de_ano` (`{"ativo": bool, "ano_fixado": int \| null, "corte": "AAAA-MM-DD" \| null}`) | só o superusuário (rota do PR 6) | desligado (sem a chave); corte 01/02 |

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
| liberação | o Controle | `ve_liberacao(user)`: **qualquer** vínculo **vigente**, de qualquer papel, na gerência **ativa** `CONTROLE`, por lotação | o corrente mais o que o DAT liberou; **só leitura** |
| nenhuma | os demais | | só o corrente |

- **Capacidade e lotação, nunca grupo, com `RBAC_FONTE=lotacao` (o padrão).** Dar o grupo `DAT` ou `Controle` sem o
  vínculo não muda nada. Com `RBAC_FONTE=uniao` (a volta de emergência) os grupos também dão capacidade, então o grupo do DAT
  sozinho passa a abrir o histórico (lê e escreve): o critério segue sendo a capacidade `manage_admin_registries`, e é ela
  que o grupo traz nesse modo. A classe da liberação é sempre por lotação, nos dois modos. Um teste trava cada caso.
- **Precedência:** a classe do histórico vem antes da da liberação. Quem é do Controle e também tem
  `manage_admin_registries`, ou o superusuário lotado no Controle, é do histórico: lê tudo e continua escrevendo.
- **Acoplamento registrado:** quem receber `manage_admin_registries` pela tela Funções, em qualquer gerência, passa a ver
  o histórico (e a escrever nele). Travar a capacidade na gerência DAT é um PR próprio depois de 04/01 (fora do
  congelamento da tela Funções, 21/12 a 04/01).
- **Quem é do Controle (decisão de Matheus, 22/12/2026):** qualquer vínculo vigente na gerência ativa `CONTROLE`, de qualquer
  papel (EQUIPE, GERENTE, COORDENADOR, APOIO ou FORMADOR). O poder vem só do vínculo vigente (a lotação), nunca de grupo ou
  etiqueta; vínculo vencido, desligado, ainda por começar ou de outra gerência não vale, e quem só vê por liberação continua
  sem escrever no histórico. Um teste trava cada papel e cada exclusão.
- O gerente da Superintendência aprova, mas **não** é do Controle (outra gerência): não recebe liberação.
- Mecanismo desligado: nenhum `Q` filtra, para ninguém, o anônimo e o nulo incluídos (quem barra quem não entrou é a view),
  e `historico_so_leitura` é falso para todos. Já `ve_historico` e `ve_liberacao` respondem só por usuário autenticado:
  `ve_historico` vale para todo autenticado (ninguém é escondido), `ve_liberacao` é sempre falso, e para o anônimo e o
  `None` as duas são sempre falsas. Com o mecanismo ligado, anônimo e `None` não são de classe nenhuma e só veem o corrente.

## Ano de referência e `Q` por natureza do dado

Cada função recebe o usuário e devolve um `Q`. Quem é do histórico (ou o mecanismo desligado) recebe `casa_tudo()`, que
não filtra. A liberação só é lida do banco para a classe liberação.

- **Por que `casa_tudo()` e não `Q()`:** um `Q()` vazio é descartado pelo `|` (`Q(usuario=u) | Q()` vira `Q(usuario=u)`), e o
  DAT passaria a ver só os próprios dados quando uma view somasse "o que é meu" ao filtro. `casa_tudo()` é `~Q(pk__in=[])`: o
  Django compila `pk IN ()` como "nada", a negação como "tudo", e um OR com "tudo" tira o `WHERE`. Sobrevive ao OR e à
  negação (`exclude(casa_tudo())` não devolve nada), e um teste prova nos cinco `Q` que `filter(Q(x) | q)` devolve tudo para o
  DAT, o superusuário e o mecanismo desligado.
- **Versão sem liberação:** todo `Q` aceita `com_liberacao=False`, que devolve só as condições 1, 2 e 3 do desenho (o
  que é corrente, sem o que o DAT liberou). É com ela que se diz se um dado é histórico na hora de recusar uma escrita.

| Função | Dado | Ano de referência | Observação |
|---|---|---|---|
| `q_visivel_datado(user, inicio, fim=None)` | `DateTimeField`: evento (`Solicitacao`), bloqueio | o dia do **início**, em Fortaleza | intervalo sobre o início (`inicio >= 01/01/N 00:00 -03:00`), nunca `__year` |
| `q_visivel_data(user, inicio, fim=None)` | `DateField`: deslocamento, demanda | a data de início | comparação por data simples, sem fuso |
| `q_visivel_ano(user, campo)` | compra (`ano_uso`), registro, cadastro, ação, plano, ciclo | o campo `ano` | **ano nulo é sempre visível** (o DAT classifica) |
| `q_visivel_demanda(user)` | demanda do Relacionamento | `data_contato` | a demanda **aberta** (não concluída) continua visível até ser concluída |
| `q_visivel_solicitacao(user)` | evento | `inicio` e `fim` | **sem exceção para o pendente**: o pendente do ano anterior vira histórico a partir da data de corte |

- **Cláusula de quem cruza a virada** (só com `fim` informado): começa em 31/12 do ano anterior ao **primeiro ano
  visível** (`inicio >= 31/12`) e termina em 01/01 dele ou depois (`fim >= 01/01`, inclusive), então continua visível no ano
  novo. Sem teto no início: o que começa em 01/01 ou depois já passa pela condição 1. Na carência
  o ano anterior é tratado como vigente (e o primeiro ano visível é ele), então em janeiro de 2027 também aparece o que
  passou de 2025 para 2026; a partir da data de corte a cláusula passa a ser a de 2026 para 2027. O evento de 31/12 que acaba no mesmo dia
  é histórico; o de 01/01 é do ano novo. Leitura adotada, sem decisão expressa sobre o ano em que a cláusula conta durante a carência.
- **Liberação por mês ou ano inteiro (só para a classe liberação):** `LiberacaoHistorico` ativa com `mes` libera os
  eventos, bloqueios e deslocamentos **daquele mês** (limite do mês em Fortaleza, não em UTC); com `mes` nulo
  libera o **ano inteiro**, e só ele alcança os dados que só têm "ano". Liberar dezembro não mostra nenhuma compra, plano
  ou ação. A condição de ano soma-se (AND) ao escopo do papel: a liberação só tira a trava de ano, e não dá alcance de
  outra gerência. O `Q` da demanda (`data_contato`) também tem a janela do mês, mas o papel do Controle não alcança a
  demanda do Relacionamento (nem os registros e cadastros, só do DAT), então a liberação não entrega demanda a ninguém além
  de quem já vê tudo (decisão D5, desenho §2.3 e §13.3).
- **Compra:** conta pelo `ano_uso` (ano em que a coleção será usada), não pela data da compra. A **regra da compra**
  (`compra_elegibilidade.py`) continua aceitando compra de qualquer ano e não usa estes `Q`. A pendência de compra segue
  casando evento de qualquer ano, até haver decisão.

## Escrita, impressão e liberações: `historico_so_leitura`, `impressao_visibilidade`, `liberacoes`

- **`historico_so_leitura(user, referencia, fim=None, *, aberta=False)`** é o predicado único da recusa de escrita
  (desenho §4.3): verdadeiro quando o dado é histórico e o usuário **não** é da classe do histórico. É Python puro sobre o
  valor de referência (o ano `int`, o início `date` ou `datetime` e, quando a cláusula da virada vale, o `fim`), para valer
  também para o que ainda não foi salvo: o chamador testa o valor de antes e o de depois da edição. Ano nulo (`None`) e demanda
  aberta (`aberta=True`) nunca são histórico. É a versão em Python do `Q` com `com_liberacao=False`, e um teste de paridade
  compara as duas sobre eventos, bloqueios, deslocamentos e compras de borda.
  - Só diz se **não pode escrever**. Quem responde 404 ou 403 é a view: o `get_queryset` já esconde o dado de quem não o vê
    (**404**), e quem o vê só por liberação (a classe da liberação) leva **403** "Dado do histórico, liberado só para
    leitura". Na criação, sem objeto a achar, o chamador devolve erro de validação.
  - Superusuário e DAT nunca são recusados, e o mecanismo desligado não recusa ninguém. A precedência do histórico sobre
    a liberação vale aqui: o Controle que também tem `manage_admin_registries`, e o superusuário lotado no Controle, escrevem.
- **`impressao_visibilidade(user)`** devolve uma string estável com a classe, o ano vigente, a carência e, para a classe da
  liberação, um resumo (SHA-256) das liberações ativas. Serve de peça da chave de cache da Grade (PR 3): dois usuários com a
  mesma impressão veem o mesmo recorte do tempo. É determinística entre processos (sem `hash()` do Python).
- **`liberacoes()`** devolve as liberações ativas (`anos` e `meses`) em uma consulta, sem cache. É a leitura pública para a
  tela de liberação (PR 6); só a classe da liberação a consulta para montar um `Q`.

## `LiberacaoHistorico`

| Campo | Tipo | Regra |
|---|---|---|
| `ano` | smallint | ano liberado, de **1900 a 2200** (`CheckConstraint`; a API do PR 6 recusa o vigente e os futuros) |
| `mes` | smallint, nulo | 1 a 12; **nulo = ano inteiro** |
| `motivo` | texto | obrigatório, mínimo de 10 caracteres **fora os espaços das pontas** (`CheckConstraint` sobre `length(trim(motivo))`) |
| `liberado_por`, `liberado_em` | FK `PROTECT`, datetime | quem e quando liberou |
| `revogado_por`, `revogado_em`, `motivo_revogacao` | FK `PROTECT` nula, datetime nulo, texto | a retirada vem **completa ou nenhuma** (`CheckConstraint`) |

- **Uma liberação ativa por janela:** `UniqueConstraint(ano, mes)` parcial em `revogado_em IS NULL`, com
  `nulls_distinct=False` (o ano inteiro também é uma só). Retirar não apaga: a linha vira registro, e a mesma janela pode
  ser liberada de novo.
- **A janela (ano e mês) não muda depois de criada:** o `save()` recusa (`ValidationError`) mudar `ano` ou `mes` de uma
  linha já gravada, retirada ou não; para liberar outra janela, retira-se esta e cria-se outra. É validação no `save`, sem
  trigger: um `QuerySet.update()` passa por fora (a API do PR 6 não o usa). O `trim` do banco tira só espaços: um motivo de
  tabulações ou quebras de linha passa pelo banco, e a API do PR 6 normaliza o texto antes de gravar.
- A liberação **não tem destinatário na tabela**: vale sempre para o Controle, só leitura.
- Migração `0152`, reversível (apaga a tabela; zero linhas antes da primeira liberação). Desligar o mecanismo não exige migração.
  O número é **provisório**: outro PR da fila pode disputar a 0152 até a carga, e quem entrar depois renumera.

## Regra de ouro e guarda estrutural

O filtro **nunca** entra no `Manager`. Choque de horário (RD), regra da compra, aprovação (PA), importador, ponte,
sincronização e payload do Google, `conferir_agenda` e Celery leem **todos** os anos. Quem lê para pessoas (telas,
relatórios, exportações, lotes por lista de ids) aplica o `Q` explicitamente.

A guarda tem duas partes, e o scanner mora num script que roda sozinho:

- `tests/test_visibilidade_ano_guarda.py`: o `Manager` dos 11 modelos com ano (e o de `LiberacaoHistorico`) é o
  `models.Manager` padrão, sem `WHERE`, e nenhum arquivo de `models/` importa `visibilidade_ano`; e a prova do scanner.
- `scripts/check_visibilidade_ano.py` (a partir de `v2/backend`: `python scripts/check_visibilidade_ano.py`; só biblioteca
  padrão, sem Django): um scanner por AST acha toda leitura `Modelo.objects` de view ou de serviço de leitura que não está
  coberta pelo filtro, e ela precisa constar na `ALLOWLIST` com rótulo (`maquina`, `regra` ou `pendente`) e comentário.
  - **Cobertura por instrução, não por import:** a leitura só está coberta se a **própria cadeia de queryset** recebe uma
    chamada de um `q_visivel_*`, ou é argumento direto de uma função de escopo viva, ou é atribuída a uma variável que uma
    instrução seguinte da mesma função usa **com** a visibilidade. Importar o módulo, ou usar o filtro em outra instrução,
    não cobre. `scope_solicitacoes` e `scope_meus_eventos` só valem como cobertura quando a definição deles (em
    `services/solicitacao_scope.py`) usa a visibilidade; hoje não usam (o PR 2 põe o filtro por dentro), então quem passa
    por eles segue `pendente`.
  - Escrita (`create`, `bulk_create`, `bulk_update`, `update`, `delete`, `get_or_create`, `update_or_create`) não é
    leitura; `select_for_update` é leitura (o lock do lote de aprovar). Apelido de import (do modelo e da visibilidade),
    `modulo.Modelo.objects` e `queryset =` de classe (mesmo rótulo do `get_queryset`) são reconhecidos. A chave
    `arquivo::função::Modelo` leva `#2`, `#3` na segunda leitura da mesma função.
  - Varre `views*.py`, `views/**`, `views_gcal/**` e os serviços `monthly_grid_service`, `solicitacao_anteriores`,
    `solicitacao_approval` (os lotes de aprovar e rejeitar) e `solicitacao_scope`.
  - **A `ALLOWLIST` está semeada com todas as leituras de hoje como `pendente`** (66: as 64 de 18/12 mais 2 do Relacionamento que a main trouxe depois, de forma mecânica): é decisão dos PRs 2
    a 5 cobrir cada uma ou reclassificar como `maquina` ou `regra`. Uma leitura nova sem rótulo reprova, e uma entrada sem
    leitura correspondente (cobriu a leitura e esqueceu de tirar a entrada) também. No PR 7, `pendente` sobrando só pode
    ligar se virar `vaza_aceito` (tela, motivo e data do aceite, a "lista escrita das telas que vazam").
  - Só os `q_visivel_*` cobrem (por nome, com apelido ou pelo módulo): `ano_vigente()`, `casa_tudo()`, `ve_historico()` e os
    demais nomes do módulo não filtram nada e não cobrem.
- **Limites declarados:** só enxerga `Modelo.objects`, não o manager reverso (`municipio.solicitacoes`, `Count("demandas")`)
  nem o `apps.get_model`. A regra da variável não vê o uso **antes** do filtro (`qs = X.objects.all(); n = qs.count();
  qs = qs.filter(q_visivel_...(u))`: o `count` vaza e a leitura passa como coberta). O sufixo `#2`, `#3` da chave é
  **posicional**: ao reclassificar as entradas de uma mesma função, o rótulo acompanha a posição da leitura, não a leitura
  em si. Escrita não passa pela guarda: tem um teste por ação (PRs 2 a 5).
- **Por que o script e não só o teste do pytest:** a CI de PR roda só os testes que o testmon liga ao código alterado, e o
  teste da guarda lê as views com `ast` sem executar linha nenhuma delas. Um PR que só acrescenta uma leitura numa view não
  seleciona o teste, e o PR fica verde. O script roda sem testmon. **A ligação dele ao job de lint da CI** (o mesmo do
  `scripts/rbac_lint.py`) **fica para um PR de CI separado**, com as quatro provas de mudança de gate (o `ci.yaml` não é
  editado neste PR).

## Decisões do projeto (18/12/2026) que o núcleo implementa

- D1: o evento pendente do ano anterior vira histórico a partir da data de corte, sem exceção (também nos lotes).
- D2: a regra da compra continua aceitando compra de qualquer ano.
- D4: a liberação é **só leitura** e **só para o Controle** (o DAT já vê tudo); escrita em histórico é só do superusuário e do DAT.
- D5: dados só com ano liberam pelo ano inteiro; o mês libera eventos, bloqueios e deslocamentos (a demanda, os registros e
  os cadastros ficam fora do alcance do Controle).
- D6: a demanda aberta do Relacionamento continua visível até ser concluída.
- Propostas fechadas: o evento, bloqueio ou deslocamento que cruza 31/12 para 01/01 aparece também no ano novo; registro,
  cadastro, ação e compra sem ano ficam sempre visíveis; fixar o ano é só do superusuário; "o Controle" da liberação é quem
  tem vínculo vigente (qualquer papel) na gerência Controle, por lotação.

## O que ainda NÃO existe (PRs 2 a 7)

- A aplicação do filtro em qualquer view, serviço de leitura, relatório, lote ou exportação (PRs 2 a 5).
- A **aplicação** da recusa de escrita nas views (403 "somente leitura" e 404 para quem não vê): o predicado
  `historico_so_leitura` existe, e cada PR de leitura o chama nas telas dele. Também falta o uso da `impressao_visibilidade`
  na chave do cache da Grade e o `mes_visivel` da Grade (PRs 2 e 3).
- A API `/api/historico/...`, a tela de liberação, a rota do superusuário que grava `ativo`, `ano_fixado` e `corte`, as entradas
  `LIBERAR_HISTORICO` e `REVOGAR_HISTORICO` do `AuditLog` (PR 6).
- Ligar: varredura do URLconf, medições em produção (só contagens), ensaio no clone com a data de corte simulada (PR 7).

## Decisões de Matheus de 22/12/2026 (#2458)

Os dois pontos que a primeira versão deixou em aberto estão decididos.

- **Quem do Controle pode receber a liberação: qualquer vínculo vigente na gerência Controle, de qualquer papel.** A
  divergência anotada antes (a frase "toda pessoa com vínculo vigente" contra a lista EQUIPE ou GERENTE) acabou: o
  `papel__in` de `ve_liberacao` caiu. Continua valendo: só a lotação vigente dá a liberação (nunca grupo), e a liberação é só
  leitura.
- **Bloqueio ou deslocamento que começa antes de 31/12 e segue em 2027: o caso não existe.** Não há tratamento especial. A
  regra segue a data de início, como nas demais leituras (a única cláusula é a de quem começa em 31/12 e termina em 01/01 ou
  depois, que já existia). Se aparecer um caso desses, a decisão é reaberta.

### Leitura adotada, sem decisão expressa

- **Cláusula da virada na carência.** Antes da data de corte o "ano novo" da cláusula é o do primeiro ano visível (o ano
  anterior ao vigente), então em janeiro de 2027 aparece também o que passou de 2025 para 2026. Fica como está; o desenho
  não decide esse recorte.

## Como provar

Em `v2`, no container do worktree:

```bash
make verify-fast T="apps/core/tests/test_visibilidade_ano.py apps/core/tests/test_liberacao_historico_modelo.py apps/core/tests/test_visibilidade_ano_guarda.py"
# a guarda, sozinha, sem Django (de dentro de v2/backend; no container: /app):
python scripts/check_visibilidade_ano.py
```

O repositório não usa `freezegun`: a data é simulada com `mock.patch("django.utils.timezone.now", ...)`, e por isso o
serviço chama `timezone.localdate(...)` pelo módulo (nunca `from django.utils.timezone import now`).
