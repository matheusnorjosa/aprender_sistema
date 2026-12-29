---
title: Virada de ano (visibilidade por ano, núcleo)
status: draft
last_verified: 2026-12-29
sources_of_truth:
  - v2/backend/apps/core/services/visibilidade_ano.py
  - v2/backend/apps/core/services/solicitacao_historico.py
  - v2/backend/apps/core/services/solicitacao_scope.py
  - v2/backend/apps/core/services/solicitacao_approval.py
  - v2/backend/apps/core/services/solicitacao_availability.py
  - v2/backend/apps/core/services/horas_formacao.py
  - v2/backend/apps/core/services/agenda_historico.py
  - v2/backend/apps/core/services/trilha_agenda.py
  - v2/backend/apps/core/services/availability_service.py
  - v2/backend/apps/core/services/dat_historico.py
  - v2/backend/apps/core/services/demanda_historico.py
  - v2/backend/apps/core/services/acoes_internas_exclusao.py
  - v2/backend/apps/core/services/compra_pendencias.py
  - v2/backend/apps/core/services/config_service.py
  - v2/backend/apps/core/signals.py
  - v2/backend/apps/core/exceptions.py
  - v2/backend/apps/core/admin.py
  - v2/backend/apps/core/views/acoes_notificacao.py
  - v2/backend/apps/core/views/relacionamento.py
  - v2/backend/apps/core/serializers/acoes_notificacao.py
  - v2/backend/apps/core/serializers/relacionamento.py
  - v2/backend/apps/core/serializers/ano_historico.py
  - v2/backend/apps/core/views/dat.py
  - v2/backend/apps/core/views/dat_module.py
  - v2/backend/apps/core/views/plano_formacoes.py
  - v2/backend/apps/core/views_options.py
  - v2/backend/apps/core/services/monthly_grid_service.py
  - v2/backend/apps/core/services/relacionamento_historico.py
  - v2/backend/apps/core/views_dashboard.py
  - v2/backend/apps/core/views_reports.py
  - v2/backend/apps/core/views/metrics/dashboard_metrics.py
  - v2/backend/apps/core/views/metrics/map_metrics.py
  - v2/backend/apps/core/views_gcal/helpers.py
  - v2/backend/apps/core/views_gcal/detail.py
  - v2/backend/apps/core/views_gcal/summary.py
  - v2/backend/apps/core/views_availability.py
  - v2/backend/apps/core/views_availability_monthly.py
  - v2/backend/apps/core/views_deslocamento.py
  - v2/backend/apps/core/views_solicitacao.py
  - v2/backend/config/settings.py
  - v2/backend/apps/core/tests/test_visibilidade_ano.py
  - v2/backend/apps/core/tests/test_visibilidade_ano_guarda.py
  - v2/backend/apps/core/tests/test_virada_eventos.py
  - v2/backend/apps/core/tests/test_virada_eventos_lote.py
  - v2/backend/apps/core/tests/test_virada_eventos_auditoria.py
  - v2/backend/apps/core/tests/test_virada_eventos_disponibilidade.py
  - v2/backend/apps/core/tests/test_virada_eventos_diretoria.py
  - v2/backend/apps/core/tests/test_virada_paineis_relatorios.py
  - v2/backend/apps/core/tests/test_virada_eventos_recusa.py
  - v2/backend/apps/core/tests/test_virada_agenda_nucleo.py
  - v2/backend/apps/core/tests/test_virada_agenda_registros.py
  - v2/backend/apps/core/tests/test_virada_agenda_grade.py
  - v2/backend/apps/core/tests/test_virada_agenda_auditoria.py
  - v2/backend/apps/core/tests/test_virada_agenda_choque.py
  - v2/backend/apps/core/tests/test_virada_dat_leitura.py
  - v2/backend/apps/core/tests/test_virada_dat_escrita.py
  - v2/backend/apps/core/tests/test_virada_dat_auditoria.py
  - v2/backend/apps/core/tests/test_virada_dat_mapa.py
  - v2/backend/apps/core/tests/test_virada_dat_desligado.py
  - v2/backend/apps/core/tests/test_virada_dat_historico_fechado.py
  - v2/backend/apps/core/tests/test_virada_chave_do_historico.py
  - v2/backend/apps/core/tests/test_virada_acoes.py
  - v2/backend/apps/core/tests/test_virada_notificacoes.py
  - v2/backend/apps/core/tests/test_virada_relacionamento.py
  - v2/backend/apps/core/tests/test_virada_retrabalho.py
  - v2/backend/apps/core/tests/test_virada_5b_auditoria.py
  - v2/backend/apps/core/tests/test_virada_5b_desligado.py
  - v2/backend/apps/core/tests/test_virada_pendencias.py
  - v2/backend/apps/core/tests/test_virada_b_config_cache.py
  - v2/backend/apps/core/tests/test_virada_b_erro_de_recusa.py
  - v2/backend/apps/core/tests/test_virada_b_trilha_compra_plano.py
  - v2/backend/apps/core/tests/test_virada_b_maquina_explicita.py
  - v2/backend/apps/core/tests/test_virada_b_ano_duplicado.py
  - v2/backend/apps/core/tests/test_virada_b_ciclo_exclusao.py
  - v2/backend/apps/core/tests/test_virada_b_pendencias_evento_que_nao_atende.py
  - v2/backend/apps/core/tests/test_virada_b_piso_do_inicio.py
  - v2/backend/apps/core/tests/test_virada_b_grade_licenca.py
  - v2/backend/apps/core/tests/test_virada_vigente.py
  - v2/backend/apps/core/tests/test_virada_vigente_grade_trilha.py
  - v2/backend/apps/core/tests/test_virada_check_recusa.py
  - v2/backend/apps/core/tests/test_virada_ativo_torto.py
  - v2/backend/scripts/check_visibilidade_ano.py
owner: backend
related:
  - ../INDEX_SDD.md
  - ./README.md
  - ./rbac.spec.md
  - ./relacionamento.spec.md
---

# Virada de ano: visibilidade por ano

> **Estado: núcleo (PR 1 de 7), eventos (PR 2 de 7), Grade, bloqueios e deslocamentos (PR 3 de 7), painéis, relatórios, mapa e Google (PR 4 de 7), DAT (compras, registros, cadastros, ações e plano, mais o mapa de compras: PR 5a de 7) e ciclos e ações internas, Relacionamento e taxa de retrabalho (PR 5b de 7), mais os **ajustes B** (qualidade e auditoria, sem regra nova: ver "Ajustes B"), DESLIGADOS.** O interruptor nasce desligado e, desligado, o sistema se
> comporta exatamente como hoje. O PR 2 liga o filtro de ano nas leituras de **evento** (`Solicitacao`) e a recusa de
> escrita no evento de histórico; o PR 3 faz o mesmo com o **bloqueio** (`AvailabilityBlock`), o **deslocamento** e a **Grade
> mensal** (e com as linhas deles na trilha de auditoria); o PR 4 liga o mesmo filtro nos painéis, relatórios, mapa e telas do
> Google para pessoas (só leitura); o PR 5a faz o mesmo com a **compra**, o **registro**, o **cadastro**, a **ação** e o **plano de formações**
> (leitura, recusa de escrita, trilha de auditoria e o total de compras do mapa); o PR 5b faz o mesmo com o **ciclo** e a **ação interna**
> (e a caixa de notificações delas), a **demanda** do Relacionamento (lista, resumo, relatório, busca e histórico do município) e a
> **taxa de retrabalho**. A rota do superusuário (PR 6) e o ato de ligar (PR 7) ainda não existem. Nenhum PR entra
> na `main` antes da carga da virada (02 ou 04/01/2027). Enquanto isso o status desta spec é `draft`. A data em que o ano
> anterior some é **configurável** (decisão de Matheus de 21/12/2026, #2458); sem configuração vale 01/02 do ano vigente.
>
> **Regra de quem vê o histórico (decisões de Matheus de 22/12/2026, depois das 17h, e de 23/12/2026, #2458): escondido de
> TODOS; a chave de reserva o reabre só para o superusuário e o DAT.** Com a chave desligada (o padrão) ninguém lê nem
> escreve o histórico, nem o superusuário nem o DAT, e o dado segue guardado no banco. Ligada (só a pedido de Matheus), vale a
> regra de 22/12: só o superusuário e o DAT. O Controle nunca vê o histórico (2026 e anos anteriores), nem por liberação. Não
> há liberação mês a mês: sem tabela, sem migração, sem tela de liberar. Se um dia ela voltar, volta como PR novo, com
> decisão nova. Ver "A chave de reserva do histórico".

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
| operacional | campo `ativo` do `Config` `virada_de_ano` (`{"ativo": bool, "ano_fixado": int \| null, "corte": "AAAA-MM-DD" \| null, "historico_liberada": bool}`) | só o superusuário (rota do PR 6) | desligado (sem a chave); corte 01/02; `historico_liberada` desligada |

- **Estado de produção (29/12/2026):** o MESTRE está **LIGADO** desde 28/12 e o `ativo` do `Config` está **DESLIGADO** (sem linha): o sistema responde
  como antes, mas lê o `Config` (a chave `virada_de_ano`), que o cache guarda por 5 minutos. A leitura **FRIA** custa 1 consulta por 5 minutos
  (por processo ou por cache), e nenhuma outra consulta muda. Só com a variável desligada nem o `Config` é consultado. Ligar é UMA gravação no
  `Config` (`ativo=true`), sem deploy no meio: os itens "antes de ligar" estão listados em "O que ainda NÃO existe" e nos ajustes B.
- `VIRADA_DE_ANO_ATIVA`: `true` ou `1` ligam; ausente, vazio, `false` e `0` desligam; qualquer outro valor derruba a
  subida (erro de digitação no kill switch não passa calado). É lida **na hora da chamada** (`settings.VIRADA_DE_ANO_ATIVA`),
  e com o mestre desligado o `Config` nem é consultado. Trocar exige recriar a stack pelo procedimento de produção
  (Environment da stack no Portainer, **Update the stack**; nunca `docker restart`), como o `RBAC_FONTE`.
- **`ativo` torto (F3 do #2504, ajustes A):** só o booleano `True` liga. `ativo` presente e de outro tipo (`"true"` entre aspas, `1`, lista,
  nulo) falha ABERTO, como a falta da linha (o mecanismo fica desligado e o histórico aparece a todos, a chave de reserva nem é lida),
  e agora deixa um **aviso no log**: um por tipo e por processo, só o TIPO do valor, nunca o que foi digitado (como `ano_fixado` e
  `corte`). `ativo` ausente não avisa (é o padrão). O padrão não mudou. **Limite declarado:** o `Config` que não é um objeto (`[]`, texto,
  número) segue sem aviso.
- **Nota do `Config`:** `get_cfg` ordena por `-effective_at` e, no Postgres, o NULL vem primeiro no decrescente. Gravar
  **sempre uma linha só** para esta chave (`update_or_create`), com `effective_at` preenchido, sem agendar por ele nem
  duplicar a linha (o `PUT /api/config/` grava assim, com `update_or_create`). Com uma linha a ordem não importa; com duas,
  a de `effective_at` vazio passaria na frente. Esta chave **não** entra nos `_CAMPOS_POR_CHAVE` do `PUT /api/config/`:
  essa rota aceita `manage_admin_registries`, e o DAT mudaria o ano. A rota própria, só do superusuário, é do PR 6.

## Quem lê o quê

| Quem | Como se reconhece | Vê |
|---|---|---|
| superusuário e o DAT | `ve_historico(user)`: mecanismo desligado, ou a chave de reserva ligada **e** (superusuário ou capacidade `manage_admin_registries`) | tudo; lê e escreve, **só com a chave de reserva ligada** (desligada, só o corrente) |
| todos os demais, **o Controle inclusive** | | só o corrente (o ano vigente, os seguintes e, até a data de corte, o anterior) |

- **Capacidade, nunca grupo ou lotação, com `RBAC_FONTE=lotacao` (o padrão).** Dar o grupo `DAT` sem o vínculo não muda
  nada. Com `RBAC_FONTE=uniao` (a volta de emergência) os grupos também dão capacidade, então o grupo do DAT sozinho passa a
  abrir o histórico (lê e escreve): o critério segue sendo a capacidade `manage_admin_registries`, e é ela que o grupo traz
  nesse modo. Um teste trava cada caso.
- **O Controle não vê o histórico (decisão de Matheus, 22/12/2026, depois das 17h).** Nenhum vínculo no Controle, de nenhum
  papel, abre o histórico, e não existe liberação por mês ou por ano. O Controle aprova, mas não tem
  `manage_admin_registries`. Quem é do Controle **e também** tem a capacidade do DAT (ou o superusuário lotado no Controle)
  continua vendo e escrevendo: o que abre o histórico é a capacidade ou o superusuário, não a lotação.
- **Acoplamento registrado:** quem receber `manage_admin_registries` pela tela Funções, em qualquer gerência, passa a ver
  o histórico (e a escrever nele). Travar a capacidade na gerência DAT é um PR próprio depois de 04/01 (fora do
  congelamento da tela Funções, 21/12 a 04/01).
- **Id de histórico = id que não existe.** Para quem não é superusuário nem DAT, a view devolve para o id de um dado de
  histórico o mesmo 404 de um id inexistente (o `get_queryset` já esconde o dado). Não há o 403 "somente leitura" da primeira
  versão: ele só existia para o dado que a liberação deixava ver.
- O gerente da Superintendência aprova, mas também não vê o histórico.
- Mecanismo desligado: nenhum `Q` filtra, para ninguém, o anônimo e o nulo incluídos (quem barra quem não entrou é a view),
  e `historico_so_leitura` é falso para todos. Já `ve_historico` responde só por usuário autenticado: vale para todo
  autenticado (ninguém é escondido), e para o anônimo e o `None` é sempre falsa. Com o mecanismo ligado, anônimo e `None` só
  veem o corrente.

## A chave de reserva do histórico (decisão de Matheus, 23/12/2026)

O histórico fica **escondido de TODOS**, o superusuário e o DAT inclusive, e **continua guardado no banco**. Uma chave de
reserva no `Config` `virada_de_ano`, o campo `historico_liberada`, o reabre para o superusuário e o DAT, só se Matheus pedir.

- **Padrão: desligada.** Campo ausente, `null`, `false` ou qualquer valor que não seja o booleano `true` é desligada. O `Config`
  é JSON livre: `"sim"`, `"true"`, `1`, lista e objeto não ligam, e nenhum valor derruba uma leitura.
- **Só vale com o interruptor ligado** (os dois níveis). Com ele desligado a chave é ignorada, o sistema é o de hoje (todo
  autenticado é do histórico) e o `Config` não é lido a mais por causa dela; com o mestre desligado nem o `Config` é consultado.
- **Onde mora a decisão.** `ve_historico(user)` e só ela: autenticado; interruptor desligado = verdadeiro; senão, a chave ligada
  **e** (superusuário ou capacidade `manage_admin_registries`). `_ve_tudo`, `impressao_visibilidade`, os cinco `Q`,
  `janela_visivel`, `mes_visivel`, `historico_so_leitura` e `historico_so_leitura_em_lote` seguem dela. Os chamadores diretos
  são três: `ids_de_historico` e `sem_evento_de_historico` (`services/solicitacao_historico.py`, a máscara do choque de
  agenda) e `scope_auditoria` (`services/solicitacao_scope.py`, a trilha de auditoria).

| Quem | Interruptor desligado | Ligado, chave desligada (o padrão) | Ligado, chave ligada |
|---|---|---|---|
| Superusuário | tudo; lê e escreve | **só o corrente**; escrever no histórico dá 400 | tudo; lê e escreve |
| DAT (`manage_admin_registries`) | tudo; lê e escreve | **só o corrente**; escrever no histórico dá 400 | tudo; lê e escreve |
| Controle | tudo; lê e escreve | só o corrente | só o corrente |
| Demais (gerente, coordenadora, apoio, formador, sem papel) | tudo; lê e escreve | só o corrente | só o corrente |

- **A recusa de escrita no histórico vale para todos** com a chave desligada: 400 `historico_so_o_dat_grava` no campo da data
  (criar evento, bloqueio e deslocamento; PATCH ou PUT que leva a data para o histórico), e o 404 de um id inexistente para
  editar, aprovar, reprovar e excluir o dado de histórico. O **código** da resposta não mudou (é contrato). A **mensagem** passou
  de "Dado do histórico: só o DAT grava." (que ficou falsa: nem o DAT grava) para "O histórico está fechado.". O frontend não
  usa nenhum dos dois (`git grep` em todo o repositório, fora de `backend` e `docs`, não acha o código nem o texto).
- **Cache da Grade.** A chave entra pela classe de `impressao_visibilidade`: desligada, o superusuário e o DAT têm
  `corrente:...`, a impressão de qualquer usuário (o mesmo balde e a mesma grade); ligada, `historico:...`. Virar a chave muda a
  impressão deles sozinha, então a grade guardada para uma visão nunca é servida à outra, em nenhuma ordem (um teste prova as
  duas direções, nos baldes `wide` e `gerencia:{id}`, e o mês de histórico que abre e fecha com a chave).
- **Como se vira.** Não há tela nem rota (a do superusuário é do PR 6). A chave **não** entra nos `_CAMPOS_POR_CHAVE` do
  `PUT /api/config/` (um teste prova que quem tem `manage_admin_registries` não a liga por ali). Por enquanto só quem tem
  gravação em produção, a pedido de Matheus, grava `"historico_liberada": true` na **mesma** linha do `Config` `virada_de_ano`
  (`update_or_create`, uma linha só). Pelo ORM (`save`, `update_or_create`, `.delete()`) o sinal `post_save` e `post_delete` limpa o cache do `Config` na hora **e de novo no
  `on_commit`** (ver "Cache do `Config`", abaixo); por SQL cru, `QuerySet.update()` ou `bulk_update` o sinal não roda e o valor antigo vale por até 5
  minutos (o TTL de `get_cfg`): quem os usa chama `bust_cfg("virada_de_ano")` DEPOIS da gravação.
- **Fora da chave, a decidir por Matheus** (leem ou escrevem em todos os anos sem passar por `ve_historico`; nada disso mudou):
  - o admin do Django (`admin.py`, `admin_site`, só do superusuário: evento, bloqueio, deslocamento, participação, ação do DAT,
    ciclo, trilha de auditoria e outros). **A exclusão de ciclo e de ação interna pelo admin passa pelo mesmo serviço da API** (ajustes B,
    `services/acoes_internas_exclusao.py`): limpa os avisos do ciclo de histórico e grava a linha de auditoria; o resto do admin segue exceção
    escrita (F1 do #2504, decisão de Matheus);
  - a exportação do próprio titular (`lgpd_export_service`: eventos, participações e bloqueios dele, de qualquer ano);
  - os importadores `SuperuserOnly` de bloqueios e deslocamentos (`ImportBloqueiosView`, `ImportJobBloqueiosUploadView` e
    `ImportDeslocamentosView`);
  - as rotas e tarefas de máquina: o choque de agenda (RD, que lê todos os anos de propósito), o importador do contrato, a
    sincronização com o Google, o Celery e os comandos de manutenção;
  - **Nada mais fica `pendente` na guarda** (PR 5b): registros, ações, cadastros, compras, plano, ciclos e ações internas, demandas, o
    histórico do município, a taxa de retrabalho e a pendência de compra passam por `q_visivel_*` e herdam a chave sem mudar nada
    aqui; cada superfície tem teste nos dois estados dela (ligada e desligada).
  - o `AcaoDAT` legado (`dat/acoes/`, só quem tem `manage_admin_registries`: o DAT e o superusuário): lê todos os anos mesmo com a chave desligada;
    sem tela, sem coluna `ano`, fora dos cinco modelos do PR 5a e da guarda.
  - as decisões "a máquina vê tudo" que não passam por `ve_historico` agora são **declaradas** (ajustes B, A6 do #2505 e A10 do #2507): a máquina (uma
    tarefa, um comando) pede `context={"maquina": True}` nos serializers do ano (`serializers/ano_historico.py`: o validador do ano da compra, do
    registro, do cadastro, da ação, do plano e do ciclo), na `data_contato` da demanda e no cartão do coordenador, e `maquina=True` em
    `acoes_do_coordenador`. Sem o `request` e sem a declaração vale o **usuário nulo**: só o corrente, e a escrita no histórico é recusada (com o
    interruptor desligado, nada é recusado). Um chamador novo que esqueça o `request` fica fechado, não aberto. Hoje nenhum código de produção
    usa a declaração: o importador e os comandos gravam pelo ORM, sem serializer; ela existe para quem vier.
- **A tela Todos os Eventos** (`/solicitacoes/todos-eventos`, só o DAT e o superusuário a abrem) lê `/api/solicitacoes/`: segue a
  regra, e com a chave desligada mostra só o corrente.

## Ano de referência e `Q` por natureza do dado

Cada função recebe o usuário e devolve um `Q`. Quem é do histórico (ou o mecanismo desligado) recebe `casa_tudo()`, que
não filtra.

- **Por que `casa_tudo()` e não `Q()`:** um `Q()` vazio é descartado pelo `|` (`Q(usuario=u) | Q()` vira `Q(usuario=u)`), e o
  DAT passaria a ver só os próprios dados quando uma view somasse "o que é meu" ao filtro. `casa_tudo()` é `~Q(pk__in=[])`: o
  Django compila `pk IN ()` como "nada", a negação como "tudo", e um OR com "tudo" tira o `WHERE`. Sobrevive ao OR e à
  negação (`exclude(casa_tudo())` não devolve nada), e um teste prova nos cinco `Q` que `filter(Q(x) | q)` devolve tudo para o
  DAT, o superusuário e o mecanismo desligado.

| Função | Dado | Ano de referência | Observação |
|---|---|---|---|
| `q_visivel_datado(user, inicio, fim=None)` | `DateTimeField`: evento (`Solicitacao`) | o dia do **início**, em Fortaleza | intervalo sobre o início (`inicio >= 01/01/N 00:00 -03:00`), nunca `__year` |
| `q_visivel_data(user, inicio, fim=None)` | `DateField`: demanda | a data de início | comparação por data simples, sem fuso |
| `q_visivel_vigente(user, inicio, fim, *, com_hora)` | bloqueio (`DateTimeField`, `com_hora=True`) e deslocamento (`DateField`, `com_hora=False`) | o **fim** (e o início) | visível se o início **ou** o fim é de 01/01 do primeiro ano visível em diante (meia-noite de Fortaleza, inclusive): o que ainda vale fica; ver "Ajustes antes de ligar (A)" |
| `q_visivel_ano(user, campo)` | compra (`ano_uso`), registro, cadastro, ação, plano, ciclo | o campo `ano` | **ano nulo é sempre visível** (o DAT classifica) |
| `q_visivel_demanda(user)` | demanda do Relacionamento | `data_contato` | a demanda **aberta** (não concluída) continua visível até ser concluída |
| `q_visivel_solicitacao(user)` | evento | `inicio` e `fim` | **sem exceção para o pendente**: o pendente do ano anterior vira histórico a partir da data de corte |

- **Cláusula de quem cruza a virada** (só com `fim` informado): começa em 31/12 do ano anterior ao **primeiro ano
  visível** (`inicio >= 31/12`) e termina em 01/01 dele ou depois (`fim >= 01/01`, inclusive), então continua visível no ano
  novo. Sem teto no início: o que começa em 01/01 ou depois já passa pela condição 1. Na carência
  o ano anterior é tratado como vigente (e o primeiro ano visível é ele), então em janeiro de 2027 também aparece o que
  passou de 2025 para 2026; a partir da data de corte a cláusula passa a ser a de 2026 para 2027. O evento de 31/12 que acaba no mesmo dia
  é histórico; o de 01/01 é do ano novo. Leitura adotada, sem decisão expressa sobre o ano em que a cláusula conta durante a carência.
- **Compra:** conta pelo `ano_uso` (ano em que a coleção será usada), não pela data da compra: a data pode ser de dezembro de 2026 para a
  compra de uso em 2027, e `data_compra` pode ser nula. A **regra da compra** (`compra_elegibilidade.py`) continua aceitando compra de qualquer
  ano e não usa estes `Q`. A pendência de compra segue a decisão de 28/12/2026: o evento de histórico não atende a compra do corrente (ver "DAT", abaixo).

## Escrita e impressão: `historico_so_leitura`, `impressao_visibilidade`

- **`historico_so_leitura(user, referencia, fim=None, *, aberta=False)`** é o predicado único da recusa de escrita
  (desenho §4.3): verdadeiro quando o dado é histórico e o usuário **não** é do histórico. É Python puro sobre o valor de
  referência (o ano `int`, o início `date` ou `datetime` e, quando a cláusula da virada vale, o `fim`), para valer também
  para o que ainda não foi salvo: o chamador testa o valor de antes e o de depois da edição. Ano nulo (`None`) e demanda
  aberta (`aberta=True`) nunca são histórico. É a versão em Python do `Q` de visibilidade, e um teste de paridade compara as
  duas sobre eventos, bloqueios, deslocamentos e compras de borda.
  - Só diz se **não pode escrever**. Quem responde é a view: o `get_queryset` já esconde o dado de quem não o vê (**404**,
    o mesmo de um id inexistente). Na criação, sem objeto a achar, o chamador devolve erro de validação; na escrita sob
    trava, sobre a linha relida, a view devolve o mesmo 404.
  - Superusuário e DAT nunca são recusados, e o mecanismo desligado não recusa ninguém. O Controle que também tem
    `manage_admin_registries`, e o superusuário lotado no Controle, escrevem.
  - **Data que não cabe no calendário** (data aware no ano 0001, ou 9999 com fuso de -12 h, que estoura em `astimezone`): para
    quem não é do histórico o dado é histórico (a falta de dado nega; `_antes_do_corrente` captura `ValueError` e
    `OverflowError`), nunca um 500. Vale em `historico_so_leitura` e em `historico_so_leitura_em_lote`, na recusa de escrita e
    no laço da trilha de evento. A API de bloqueio e a de evento já recusam essas datas no serializer (400 "fora do
    intervalo"); o predicado é a segunda trava.
- **`impressao_visibilidade(user)`** devolve uma string estável com a classe (`historico`, de quem vê tudo, ou `corrente`),
  o ano vigente e a carência (`carencia` ou `fechado`). É peça da chave de cache da Grade (PR 3): dois usuários com a
  mesma impressão veem o mesmo recorte do tempo. É determinística entre processos (sem `hash()` do Python).
- **`mes_visivel(user, ano, mes)`** (PR 3): o mês é de quem lê? Quem não vê tudo só abre os meses cujo último dia não vem antes
  do primeiro dia visível (o `1º de janeiro` do primeiro ano visível); quem vê tudo e o mecanismo desligado abrem qualquer mês.
  Só olha o mês consultado: cada linha dele ainda passa pelo `Q` dela. **Desde os ajustes A ele não fecha mais o mês sozinho:** o mês
  que ele conta como histórico é montado com o que a pessoa vê e só vira a grade vazia com o `aviso` se não sobrar marca
  (`com_o_aviso_do_historico`; ver "Ajustes antes de ligar (A)").
- **`janela_visivel(user)`** (PR 3): as duas datas que o `Q` de data usa (`primeiro`, 01/01 do primeiro ano visível, e
  `clausula`, 31/12 do ano anterior a ele), ou `None` para quem vê tudo. Existe para o escopo da trilha, que compara a data
  como TEXTO dentro do retrato JSON e não pode ter uma segunda cópia da regra.

## Regra de ouro e guarda estrutural

O filtro **nunca** entra no `Manager`. Choque de horário (RD), regra da compra, aprovação (PA), importador, ponte,
sincronização e payload do Google, `conferir_agenda` e Celery leem **todos** os anos. Quem lê para pessoas (telas,
relatórios, exportações, lotes por lista de ids) aplica o `Q` explicitamente.

A guarda tem duas partes, e o scanner mora num script que roda sozinho:

- `tests/test_visibilidade_ano_guarda.py`: o `Manager` dos 12 modelos com ano é o
  `models.Manager` padrão, sem `WHERE`, e nenhum arquivo de `models/` importa `visibilidade_ano`; e a prova do scanner.
- `scripts/check_visibilidade_ano.py` (a partir de `v2/backend`: `python scripts/check_visibilidade_ano.py`; só biblioteca
  padrão, sem Django): um scanner por AST acha toda leitura `Modelo.objects` de view ou de serviço de leitura que não está
  coberta pelo filtro, e ela precisa constar na `ALLOWLIST` com rótulo (`maquina`, `regra` ou `pendente`) e comentário.
  - **Cobertura por instrução, não por import:** a leitura só está coberta se a **própria cadeia de queryset** recebe uma
    chamada de um `q_visivel_*`, ou é argumento direto de uma função de escopo viva, ou é atribuída a uma variável que uma
    instrução seguinte da mesma função usa **com** a visibilidade. Importar o módulo, ou usar o filtro em outra instrução,
    não cobre. `scope_solicitacoes` e `scope_meus_eventos` só valem como cobertura quando a definição deles (em
    `services/solicitacao_scope.py`) usa a visibilidade; desde o PR 2 usam, e quem passa por eles está coberto. O mesmo vale
    para `scope_auditoria` (a trilha de auditoria).
  - **Escopos fora de `solicitacao_scope.py` (PR 4):** `ESCOPOS_FORA_DO_ARQUIVO` declara três funções por nome e arquivo
    (`_filter_events_queryset` e `_apply_common_filters` em `views_gcal/helpers.py`, `_apply_filters_to_solicitacoes` em
    `views/metrics/map_metrics.py`). Valem como cobertura só quando a definição delas usa a visibilidade, como as de `ESCOPOS`; um
    teste mutante tira o filtro de cada helper e a guarda reprova todas as leituras que passam por ele. O escopo vale pelo
    **nome**, na árvore inteira: um homônimo sem filtro em outro arquivo seria tomado como coberto (a revisão humana pega isso,
    o scanner não).
  - **`exclude(q_visivel_*)` e `~q_visivel_*` não cobrem:** o que está dentro de `.exclude(...)`, de `~` ou de `not` lê só o
    histórico (a leitura que sobra é justamente a que o filtro esconde), então a guarda não o conta como filtro.
  - Escrita (`create`, `bulk_create`, `bulk_update`, `update`, `delete`, `get_or_create`, `update_or_create`) não é
    leitura; `select_for_update` é leitura (o lock do lote de aprovar). Apelido de import (do modelo e da visibilidade),
    `modulo.Modelo.objects` e `queryset =` de classe (mesmo rótulo do `get_queryset`) são reconhecidos. A chave
    `arquivo::função::Modelo` leva `#2`, `#3` na segunda leitura da mesma função.
  - Varre `views*.py`, `views/**`, `views_gcal/**` e os serviços `monthly_grid_service` (a Grade, desde o PR 3),
    `solicitacao_anteriores`, `solicitacao_approval` (os lotes de aprovar e rejeitar), `solicitacao_scope`,
    `relacionamento_historico` (histórico do município) e `horas_formacao` (população da CH e do ranking de formadores). Nas **views** (só nelas) a guarda
    vê também `AuditLog.objects`: a trilha leva a justificativa e o retrato do evento.
  - **A `ALLOWLIST` foi semeada com todas as leituras de 18/12 como `pendente`** (66: as 64 de 18/12 mais 2 do Relacionamento que a main trouxe depois, de forma mecânica): é decisão dos PRs 2
    a 5 cobrir cada uma ou reclassificar como `maquina` ou `regra`. O **PR 3 cobriu 10** (a Grade 4, os bloqueios 5 e o deslocamento 1, ver a seção abaixo). O **PR 4 cobriu 19** (os painéis, relatórios, mapa e telas do Google, ver a seção abaixo). O **PR 2 tratou 23**: cobriu 16 (as leituras do
    `SolicitacaoViewSet`, da Pré-agenda, de Meus Eventos, da Home, do "carregar de um evento anterior", o lock do lote e os
    erros de status do lote, os 3 lotes do Google e o `check-many`, que herda de `scope_solicitacoes`) e reclassificou 7 como `regra` (releituras
    de linhas já filtradas). A revisão independente acrescentou a trilha de auditoria (`AuditLog`, nas views) e os dois serviços da Diretoria: a lista passou a **56 leituras**, 46 `pendente` (dos PRs 3, 4 e 5) e 10 `regra`; com o PR 4 ela tem **37**; com o PR 3, **27**: 17 `pendente` (do PR 5 e a trilha do painel de qualidade, que espera a decisão de Matheus) e 10 `regra`. Uma leitura nova sem rótulo reprova, e uma entrada sem
    leitura correspondente (cobriu a leitura e esqueceu de tirar a entrada) também. O **PR 5a cobriu 6** (compra, registro, cadastro, ação, plano e as opções do Plano Anual) e a guarda passou a **ver** a leitura de
    compras do mapa (ver "Leitores indiretos" abaixo); a lista tinha **21** leituras: 11 `pendente` e 10 `regra`. O **PR 5b cobriu as 10 do ciclo e da ação internos, do Relacionamento e do histórico do município,
    a taxa de retrabalho (pelo escopo da trilha) e a pendência de compra (decisão de Matheus de 28/12/2026), e reclassificou 1 como `regra` (a
    releitura sob trava da âncora): a lista tem **16** leituras, todas `regra` (nenhuma `maquina`, nenhuma `pendente`): as 11 de antes, as 4 de `Formacao` no plano, que a guarda
    passou a ver, e a do evento de qualquer ano da pendência de compra (que só atende a compra de histórico), e `TRILHA_DOS_OUTROS_MODELOS_PENDENTE` ficou vazia.** Nenhuma `pendente` chega ao PR 7;
    se uma voltar, só liga se virar `vaza_aceito` (tela, motivo e data do aceite, a "lista escrita das telas que vazam").
  - Só os `q_visivel_*` cobrem (por nome, com apelido ou pelo módulo): `ano_vigente()`, `casa_tudo()`, `ve_historico()` e os
    demais nomes do módulo não filtram nada e não cobrem.
  - **Leitores indiretos (PR 5a):** `LEITORES_INDIRETOS` ensina o scanner que a chamada `_compras_validas()` (a regra da compra, que devolve o
    `DATCompra` ativo e com quantidade) é leitura de `DATCompra`, com a mesma cadeia, cobertura e chave. Só o mapa de compras a chama
    fora do serviço da regra (que não é varrido: ele lê todos os anos).
- **Limites declarados:** só enxerga `Modelo.objects` e as funções de `LEITORES_INDIRETOS`, não o manager reverso (`municipio.solicitacoes`,
  `coordenador.dat_acoes`, `Count("demandas")`: a leitura de `coordenador.dat_acoes` tem teste de comportamento) nem o `apps.get_model`. A regra da variável não vê o uso **antes** do filtro (`qs = X.objects.all(); n = qs.count();
  qs = qs.filter(q_visivel_...(u))`: o `count` vaza e a leitura passa como coberta). O sufixo `#2`, `#3` da chave é
  **posicional**: ao reclassificar as entradas de uma mesma função, o rótulo acompanha a posição da leitura, não a leitura
  em si. Escrita não passa pela guarda: tem um teste por ação (PRs 2 a 5).
- **Por que o script e não só o teste do pytest:** a CI de PR roda só os testes que o testmon liga ao código alterado, e o
  teste da guarda lê as views com `ast` sem executar linha nenhuma delas. Um PR que só acrescenta uma leitura numa view não
  seleciona o teste, e o PR fica verde. O script roda sem testmon. **Ele é o job `[backend] backend visibilidade por ano`
  do `ci.yaml`**, em todo PR, e o `[required] backend` exige `success` dele (pulado ou cancelado reprova). Ver
  [`ci.spec.md`](../infra/ci.spec.md).

## Eventos (PR 2 de 7)

O evento (`Solicitacao`) é lido para pessoas por um filtro só, `q_visivel_solicitacao(user)`, e escrito sob a recusa de
`historico_so_leitura`. Com a chave de reserva ligada, só o superusuário e o DAT veem e escrevem o evento de histórico
(desligada, ninguém); todos os outros, o Controle
inclusive, veem só o corrente e levam, para o id de um evento de histórico, o mesmo 404 de um id que não existe. Cada
superfície abaixo passa pelo filtro; a guarda estrutural confere.

**Leitura (o filtro de ano é um AND com o escopo do papel: só tira, nunca dá alcance).**

| Superfície | Onde o filtro entra |
|---|---|
| Lista e detalhe de solicitações, busca (`?q=`), `publishable`, Aprovações (`status=pendente&flow=...`) | `scope_solicitacoes` (`services/solicitacao_scope.py`), **inclusive o ramo global** (que devolvia o queryset inteiro). O detalhe de histórico dá **404 idêntico** ao de um id que não existe (a resposta inteira). |
| `?mine=true` ("Minhas solicitações") | filtro próprio na consulta (esse ramo não passa por `scope_solicitacoes`). O autor do evento de 2026 também deixa de vê-lo. |
| Meus Eventos (`/api/me/events/`), inclusive a busca em observações | `scope_meus_eventos` |
| Pré-agenda (`/api/pre-agenda/`) | `PreAgendaListView.get_queryset` |
| Contadores da Home (`/api/stats/home/`) | `pending_approvals` conta só o que a pessoa vê, `my_requests` bate com `?mine=true`, `upcoming_events` leva o mesmo filtro. O número nunca é maior do que a lista deixa achar. |
| "Carregar de um evento anterior" | `eventos_anteriores` oferece só o que a pessoa vê (copiar prepara uma escrita). |
| Checagem de disponibilidade (`check-many` e `check`) | o evento de histórico **continua barrando a agenda** (a regra do choque lê todos os anos), mas quem não é do histórico não o vê **contado**: `ocultar_historico` (`services/solicitacao_historico.py`) troca o texto dos conflitos X (sobreposição), D (folga de deslocamento) e C (aviso de choque) que apontam para ele por "Já há um compromisso aprovado nesse horário" e tira o `ref_id` e, no aviso, o `caso` (a chave some da resposta; diria se o evento escondido é online ou da mesma cidade): sem `#id`, projeto, cidade nem `caso`. O código, o título, o `ok` e a `chave` do aviso (que o `confirmar_alertas` usa) ficam. T e P (bloqueio) não são de evento e não passam por aqui. O `exclude_solicitacao_id` de um evento de histórico é ignorado (senão o `ok` virar `true` entregaria o id). O pendente de 2026 aparece só como `oculto` (herdado de `scope_solicitacoes`). |
| Recusa de criar, editar, aprovar e criar em lote por choque de agenda (400 `availability_conflict` e 409 `alertas_a_confirmar`) | `raise_if_blocked(guard, usuario=...)` (`services/solicitacao_availability.py`; o `usuario` é obrigatório, em `enforce_solicitacao_availability` também) mascara com a mesma `ocultar_historico` os `conflicts`, os `blocked_participants[].conflicts` e os `alertas`: sem `#id`, projeto, cidade, `ref_id` nem `caso`. A recusa, o `code` e a `chave` do aviso não mudam (o reenvio com a `chave` passa). **Só a resposta é mascarada**: a confirmação grava o `outro_id` e o `caso` reais, e a regra "virou online com choque" lê o aviso real. A sobreposição direta com o histórico **ocorre**: o evento novo que cruza a virada (31/12 23h30 a 01/01 02h) bate no de histórico que termina em 31/12, e o de histórico de vários dias que começa antes de 31/12 (28/12 a 05/01, ou 20/12 a 20/02) ocupa a agenda de janeiro e fevereiro. |
| Trilha de auditoria (`/api/audit-logs/`, Controle e DAT) | `AuditLogViewSet.get_queryset` → `scope_auditoria` (`services/solicitacao_scope.py`): a linha de evento (`model_name="Solicitacao"`) cujo evento é de histórico some para quem não é do histórico (a justificativa e o retrato da exclusão são dados do evento). O evento da linha é o `details.solicitacao_id` ou, na exclusão, o `id` do retrato; o evento já apagado vale pelo retrato (`inicio` e `fim`). **Linha de evento sem id, ou de evento que não se acha, é fechada** (a falta de dado nega). O detalhe por id dá o 404 de um id inexistente. Retrato da exclusão com data impossível (`2027-13-45`) ou sem data: a linha é fechada para quem não é do histórico e a trilha não cai. O que depende de quem lê (interruptor, ano, carência, capacidade) é lido uma vez por requisição (`historico_so_leitura_em_lote`): as leituras do `Config` e o número de consultas não crescem com as linhas de exclusão. **O tempo cresce, de forma linear e pequena**: a conta das linhas de exclusão de evento ainda monta um `IN` com um id por linha (a revisão independente de 23/12/2026 mediu cerca de 0,3 s com 10 mil linhas de exclusão e 1,4 s com 50 mil). As linhas de bloqueio e de deslocamento não têm esse custo: a conta é no banco, sobre o texto do retrato (PR 3, seção abaixo). **Linhas de bloqueio e de deslocamento** passam pelo escopo do PR 3 (seção abaixo). **Linhas de compra, registro, cadastro, ação e plano** saem pelo ano (PR 5a, seção abaixo). **Linhas de ciclo, instância de ação, demanda e encaminhamento saem pelo ano (PR 5b, seção abaixo).** O superusuário, o DAT e o interruptor desligado: a trilha de hoje. |
| Histórico do município (`/api/relacionamento/municipios/<id>/`) | `historico_do_municipio(municipio, user)`: os eventos e a linha do tempo levam o filtro. As demandas, as compras e as formações saem pelo mesmo filtro (PR 5b, seção abaixo). |
| Ranking de formadores (`/api/metrics/team/formadores/`) | `ocupacoes_aprovadas(..., para=user)`, `horas_formacao(..., para=user)` e `eventos_e_municipios_por_pessoa(..., para=user)` contam só os eventos que quem lê vê. **Sem `para` nada é filtrado**: é a máquina e o `bench_monthly_grid`; a Grade Mensal passa o usuário desde o PR 3. |
| Lotes do Google (`publish-batch`, `dashboard/batch/reapply`, `dashboard/batch/resync`) | escrita sobre o evento por ids da pessoa (`CanUseGcal`: Controle e superusuário): a consulta leva `q_visivel_solicitacao`, e o id que ela não vê volta `Solicitação não encontrada` (igual ao inexistente) em `errors[]`, antes de qualquer pedido ou tarefa; o resto do lote segue. |
| Lotes `batch-approve` e `batch-reject` | travam só o que a pessoa vê (`q_visivel_solicitacao(user)`, `skip_locked`); o id que ela não vê volta como **inexistente** (`{id, detail: "Solicitação não encontrada"}`, sem `code`: nunca "Status já é", nunca `busy`, mesmo se outra sessão o travar); o resto do lote segue. |

**Escrita (D4).** O filtro esconde o histórico de quem não o vê (404 em `get_object`), e quem não o vê não o escreve: não há
um 403 "somente leitura", porque ninguém lê sem escrever (o 403 só existia para o histórico que a liberação deixava ver).

- `approve_solicitacao`, `reject_solicitacao` e `perform_destroy` repetem a checagem (`exigir_evento_gravavel`) sobre a linha
  **relida sob a trava**: a data pode ter mudado, ou o corte pode ter passado, entre a leitura e a trava. A resposta é o
  **mesmo 404** de um id que não existe, e nada é gravado. Na exclusão, o Google (quando o evento está lá) é tocado antes da
  releitura: a recusa deixa a linha no sistema, como as outras recusas daquela etapa. Um teste por serviço prova a recusa com
  a instância lida antes (data movida por outra sessão, e corte que passa entre a leitura e a trava), sem depender de nada
  que não seja a regra.
- **Criar ou mover a data para dentro do histórico** (POST, `lote` e PATCH) é recusado a quem não é do histórico, com erro
  de validação no campo `inicio` (`code: "historico_so_o_dat_grava"`, "O histórico está fechado.", que valia "Dado do histórico: só o DAT grava." até a chave de reserva). Na edição vale o
  valor de **depois** da mudança (`inicio` e `fim`; o `fim` conta, porque o evento que começa em 31/12 e termina em 01/01 é do
  ano novo); o de antes o `get_object` já barrou.
- Com a chave de reserva ligada o superusuário e o DAT escrevem em tudo (desligada, nem eles: a recusa vale para todos); o
  interruptor desligado e a carência não recusam ninguém.
- **Conferido no PR 2 (varredura do URLconf e dos chamadores):** `approve_solicitacao`, `reject_solicitacao` e os dois
  lotes só são chamados pelo `SolicitacaoViewSet`, sempre com `request.user` (os alvos `solic-approve` e `solic-reject` do
  Makefile passam pela API); nenhum comando, task, importador ou rota de máquina os usa. As únicas rotas de escrita sobre evento
  são o `SolicitacaoViewSet` (a avaliação do formador e as participações entram pelo PATCH) e os três lotes do Google; não há rota
  própria de participação nem de avaliação. A varredura completa (manager reverso, `apps.get_model`, `get_object_or_404`) é do PR 7.

`services/solicitacao_historico.py` guarda a recusa (`exigir_evento_gravavel`, `exigir_data_gravavel`).

**Leituras que ficaram `regra` na guarda** (10): as releituras sob trava de `approve_solicitacao`, `reject_solicitacao` e
`perform_destroy`, a releitura do ator em `_bloquear_decisao_impedida` e as dos ids já filtrados do lote
(`_autoridades_do_lote`, o `impedimentos` de cada lote). Releem uma linha que o ator já passou pelo filtro; filtrar de novo
trocaria a corrida de duas decisões por um `DoesNotExist` e um 500. Mais três da trilha de auditoria lidas por regra (a de
`Usuario` da redefinição de senha e as duas da PA-04 em `_projeto_saiu_do_super_depois_da_aprovacao`).

**Limites declarados.** O choque confirmado grava, no evento corrente (`alertas_confirmados`, que o serializer devolve com
`outro_id` e `caso`) e no `details` da linha de auditoria dele, o `outro_id` e o `caso` do evento de histórico que ele
confirmou: quem vê o evento corrente lê o id do de histórico (nunca projeto nem cidade; o detalhe do id dá 404). Não foi
corrigido nesta rodada: a decisão é do Projeto. A trilha dos outros modelos com ano (acima) saiu nos PRs 5a e 5b. O
evento **não tem "sem ano"**: `inicio` e `fim` são obrigatórios, então não há linha de evento fora
do filtro por falta de data. Ficam para os PRs seguintes, e por isso o interruptor não pode ser ligado antes deles: compras, ações,
registros, cadastros, plano e Relacionamento (PR 5).

## Grade, bloqueios e deslocamentos (PR 3 de 7)

O bloqueio (`AvailabilityBlock`, `DateTimeField`) e o deslocamento (`Deslocamento`, `DateField`) passam pelo mesmo desenho do
evento: leitura por um `Q` de visibilidade no `get_queryset`, escrita sob a recusa de `historico_so_leitura`. A regra seguia a data
de **INÍCIO** (decisão de Matheus de 22/12/2026: o bloqueio ou deslocamento que começa antes de 31/12 e segue em 2027 "não
existe"), com a cláusula de quem começa em 31/12 e termina em 01/01 ou depois. **Desde 28/12/2026 (opção B de Matheus) a regra do bloqueio e
do deslocamento é a do que ainda VALE: visível enquanto o FIM for do primeiro ano visível em diante** (`q_visivel_vigente`; ver "Ajustes antes
de ligar (A)"); a cláusula da virada cabe nela. Onde esta seção diz "começa em 31/12" para bloqueio e deslocamento, leia a regra nova; o EVENTO
segue pelo início. Com a chave de reserva ligada, só o superusuário e o DAT
veem e escrevem o registro de histórico (desligada, ninguém); todos os outros, o Controle inclusive, veem só o corrente e levam, para o id de um
registro de histórico, o mesmo 404 de um id que não existe (a resposta inteira, corpo e cabeçalhos).

| Superfície | Onde o filtro entra |
|---|---|
| Lista, detalhe, `?owner=me`, `?usuario_id=` de bloqueio (`/api/availability-blocks/`) | `AvailabilityBlockViewSet.get_queryset`: `q_visivel_vigente(user, "inicio", "fim", com_hora=True)` depois do escopo do papel (AND: só tira, nunca dá alcance), em todos os ramos e nas ações de escrita |
| Lista, detalhe e filtros de deslocamento (`/api/deslocamentos/`) | `DeslocamentoViewSet.get_queryset`: `q_visivel_vigente(user, "start_date", "end_date", com_hora=False)` depois do escopo do papel |
| Criar (POST) e levar a data para o histórico (PUT e PATCH) | `exigir_janela_gravavel` (`services/agenda_historico.py`; o mesmo erro, código e mensagem de `exigir_data_gravavel`, a do evento): 400 `historico_so_o_dat_grava`, no campo `inicio` (bloqueio) ou `start_date` (deslocamento). Só a janela que TERMINOU antes do primeiro ano visível é recusada. **O erro aponta o campo que causou a recusa (A7 dos ajustes B):** o do início na criação e na edição que moveu o início (a janela inteira para o passado); o do FIM (`fim` ou `end_date`) na edição que só encurtou o fim, porque a janela só é histórica quando o fim já passou. Na edição vale o valor de **depois** (`inicio` e `fim`, ou `start_date` e `end_date`); o de antes o `get_object` já barrou |
| Editar e excluir o registro de histórico | `get_object` dá o 404 do id inexistente; a **corrida** (o corte passa entre a leitura e a gravação) cai em `exigir_registro_gravavel` (`services/agenda_historico.py`) sobre a linha lida, também 404, **antes** do 403 de quem não delega, e nada é gravado |
| Grade Mensal (`/api/availability/monthly/`) | `mes_visivel` (só a data do mês) e linha a linha (`build_monthly_grid(..., para=user)`, `para` obrigatório): `q_visivel_solicitacao` (evento), `q_visivel_vigente` (bloqueio e deslocamento); as pessoas listadas por participação e a CH também só contam o que quem lê vê. O mês de histórico é montado só com o que a pessoa vê e vira a grade vazia com o aviso se não sobrar marca (`com_o_aviso_do_historico`; ajustes A). A chave do cache leva `impressao_visibilidade` e `mes_visivel` |
| Conflitos `T` e `P` (bloqueio) do choque de agenda (`check`, `check-many`, 400 e 409 de criar, editar, aprovar e criar em lote) | `ocultar_historico` e `_guarda_para`: o bloqueio de histórico que a pessoa não vê continua barrando, mas sai sem `ref_id` e sem o horário ("Já há um bloqueio nesse horário"). O bloqueio que ainda vale (fim do primeiro ano visível em diante) **não** é histórico e não é mascarado (`ids_de_historico`, `q_visivel_vigente`). O `ref_id` de `T`/`P` é de outra tabela que o de `X`/`D`/`C`: o que se esconde é o par (origem, id) |
| Trilha de auditoria (`/api/audit-logs/`) | `scope_auditoria` → `filtrar_linhas_da_agenda` (`services/trilha_agenda.py`): a linha de `AvailabilityBlock` ou de `Deslocamento` cuja janela é de histórico (terminou antes do primeiro ano visível) some para quem não é do histórico (o detalhe por id dá o 404 do id inexistente) |

**A Grade (decisão de leitura, ver "Perguntas abertas").** Quem não é do histórico, em um mês que acaba antes do primeiro dia visível
(por exemplo novembro de 2026 a partir de 01/02/2027), recebe **200** com a grade vazia (`days` e `legend`, sem pessoas, células,
detalhes nem pendentes) e `aviso: "Mês do histórico"`. **Ajustes A (R3 e R2):** esse mês é montado como qualquer outro, só com o que a pessoa vê, e a
resposta só vira a grade vazia se nenhuma marca sobrar (dezembro de 2026 abre com a licença de 15/12 a 31/03 e com o bloqueio de 31/12 a 01/01, e
leva o `aviso` junto; novembro, sem nada que ainda valha, segue vazio). A decisão é do que a própria grade devolveu (`details_index`), nunca de
registro de outro escopo. Antes dos ajustes o mês de histórico respondia sem montar a grade e sem tocar o cache. Com a chave de reserva ligada o DAT e o superusuário abrem qualquer mês (desligada, abrem o que qualquer um abre), e o
interruptor desligado não trava nenhum. Em um mês aberto, cada linha passa pelo `Q` dela: o evento de 28/12 a 05/01 é histórico e
**não marca janeiro** para o Controle (marca para o DAT), a pessoa que só aparecia pela participação nele sai da lista da Grade sem
gerência e dos Coordenadores da Superintendência, e o que cruza a virada (começa em 31/12 e termina em 01/01 ou depois) aparece. A CH
(`ch_month` e `ch_year`) pelo dia do início já não contém evento de histórico em nenhum mês aberto, então não muda; `para` vai para
`horas_formacao` por coerência. **Cache:** `chave_cache_grade` (`monthly:v14:`) leva `visibilidade` (a `impressao_visibilidade`:
classe, ano vigente e carência) e `mes_visivel` em **todos** os escopos. Os baldes `wide` (superusuário, DAT e Controle) e
`gerencia:{id}` (o DAT que filtra a gerência e quem tem papel nela) juntavam quem vê o histórico e quem não vê; agora a grade
que o DAT guardou não é servida ao Controle nem à gerente, em nenhuma ordem de abertura, e a impressão muda sozinha na
meia-noite de 01/01 e da data de corte. Desligado todos têm a mesma impressão (`historico:...`), e a chave segue compartilhada
como hoje.

**A trilha: a conta no banco, sobre o texto do retrato.** A linha de bloqueio guarda `inicio` e `fim` (e, na edição, `antes`);
a de deslocamento, `start_date` e `end_date` (e, na edição, `prev_values`). A linha some se **qualquer** janela dela (a de depois e
a de antes) é de histórico. `filtrar_linhas_da_agenda` compara o TEXTO do JSON no próprio `WHERE`, com `COLLATE "C"`: nenhuma linha
vai para o Python, nenhuma consulta nova, o SQL tem tamanho fixo (não monta um `IN` com um id por linha de exclusão, como o escopo
do evento). **O tempo ainda cresce com a varredura** da tabela da trilha: cerca de 5 µs por linha de bloqueio ou de deslocamento
(medido com dados de fábrica: 100 mil linhas levaram 0,47 s para o Controle e 0,04 s para o DAT, que não filtra), contra cerca de
28 µs por linha de exclusão de evento medidos na revisão do #2497. O instante
vale se tem a forma `isoformat()` com o fuso de Fortaleza (`-03:00`) ou em UTC (`+00:00` ou `Z`, como os importadores gravam) e é
comparado com a meia-noite de Fortaleza no fuso dele; a data do deslocamento vale se é `AAAA-MM-DD`. **Qualquer outra forma** (data
impossível como `2027-13-45`, fuso estranho, sem fuso, número, vazio, texto solto) **não casa com nenhuma e a linha é fechada** (a
falta de dado nega) sem derrubar a trilha, porque nada é convertido para data no banco. Um teste de paridade compara a conta de
texto com `historico_so_leitura` em instantes de borda em todas as formas legíveis.

**Escrita fora da API.** Os imports de bloqueio e de deslocamento (`ImportBloqueiosView`, `ImportJobBloqueiosUploadView`,
`ImportDeslocamentosView`) exigem `SuperuserOnly`, que é do histórico, e escrevem como hoje; o importador do contrato e as
rotas de máquina (Celery, comandos) leem e escrevem todos os anos, como as demais regras de domínio. O `lgpd_export_service`
entrega ao titular os próprios bloqueios e deslocamentos de qualquer ano, como as próprias participações em evento (F8 do PR 2,
decisão de Matheus).

**Leituras que ficaram sem `Q` e por quê.** `availability_service.check_conflicts` (RD-02 e RD-03) lê todos os anos e não usa o
filtro: só a RESPOSTA do choque é mascarada. A guarda cobre as 10 leituras da Grade, dos bloqueios e do deslocamento por
instrução (o `Q` na própria cadeia ou numa instrução seguinte da mesma função), e a lista caiu de 37 para 27.

**Limites declarados.**

- **A tela da Grade não lê `aviso`.** O frontend não mudou neste PR: o mês de histórico aparece como "Nenhum dado disponível." (a
  mesma mensagem da grade sem pessoas). O texto do aviso entra com a tela (PR 6 ou 7), antes de ligar. Duas regras se chocam aqui:
  o `CLAUDE.md` manda mudar serializer, tipo em `types/` e tela na mesma entrega, e o escopo do PR 3 manda não mexer no frontend. Valeu
  o escopo do PR: o campo `aviso` entra no contrato OpenAPI como opcional, o tipo do frontend não muda, e a tela ignora a chave
  que não conhece.
- **Linha de bloqueio ou de deslocamento sem janela legível** na trilha (importador antigo, retrato incompleto) fica fechada ao
  Controle; o superusuário e o DAT a leem (com a chave de reserva ligada). O Controle perde a linha de import com fuso diferente de Fortaleza e de UTC.
- **A pessoa de Coordenadores da Superintendência** (Gerente ou Apoio da Superintendência que atua como formador) só entra pelo
  evento que a pessoa que lê vê; antes entrava por evento de qualquer data.
- Lista de pessoas por participação (`gerencia_id` ausente): a tela já não a oferece (decisão de 14/12/2026), e a API a filtra
  pela mesma regra. Essas leituras são de `Participation`, que a guarda não enxerga (limite F5 do PR 4): quem as protege é o teste
  de comportamento, não o scanner.
- **A máscara de `T` e `P` mantém o título** ("Bloqueio total" ou "Bloqueio parcial") e o código: diz que o que barra é um
  bloqueio, e se é total ou parcial, mas não o dia, a hora nem o dono (a mesma natureza do G6 do #2497 para o código do aviso).
- **A ordem entre a recusa de data e o 403 não é a mesma nos dois cadastros:** no bloqueio delegado a recusa de data de histórico
  (400) vem antes do 403 de quem não delega; no deslocamento o 403 vem antes (a permissão `PodeColocarEssaPessoa` roda antes do
  serializer). Nenhum dos dois consulta o alvo, e a resposta não diz nada do histórico além do que a pessoa mandou.

## Painéis, relatórios, mapa e Google (PR 4 de 7)

As telas de leitura que mostram **números e listas de eventos para pessoas** passam pelo mesmo filtro do PR 2,
`q_visivel_solicitacao(user)`, e só leem (nenhuma escrita muda). Com a chave de reserva ligada, o superusuário e o DAT veem todos os anos; o Controle, a
Diretoria e os demais (e todos, com a chave desligada) veem só o corrente. O Controle **não** vê o histórico, nem por liberação. A regra é a mesma de
"Quem lê o quê": quem muda o resultado é o ano do evento, nunca o papel.

**O princípio.** O número e a lista saem do **mesmo recorte**. Um contador maior que a lista revelaria que o histórico existe,
então o filtro entra na consulta-base de cada painel e todo número derivado (taxa, total, por UF, por semana, top) nasce dela.
Os filtros livres (`start`, `end`, `date_from`, `data_inicio`, `days`) são AND com o recorte: ampliar a janela não alcança o que
o papel não vê.

| Superfície | Onde o filtro entra |
|---|---|
| Google: lista de eventos, exportação CSV e JSON, taxa de sucesso, top por município e projeto, alertas | `_filter_events_queryset` (`views_gcal/helpers.py`), o ponto único por onde passam |
| Google: resumo por status e lista (`/api/gcal/status-summary/`, `/api/gcal/list/`) | `_apply_common_filters` (`views_gcal/helpers.py`) |
| Google: detalhe por id (`/api/gcal/dashboard/events/{id}/detail/`) | direto na consulta: o evento escondido dá o **mesmo 404** do id que não existe, com o mesmo corpo |
| Google: deriva do payload (`/api/gcal/drift/`) e métricas de publicação (`/api/gcal/dashboard/metrics/`, com os erros recentes) | direto na consulta |
| Relatórios (`/api/reports/`: status, top projetos, aprovados por semana, por UF) | `q_visivel_solicitacao` junto do filtro de datas, em cada consulta |
| Painel geral (`/api/dashboard/overview/`) | a consulta-base `qs_all`; o total de formadores usa `q_visivel_datado` sobre o evento da participação |
| Painel de equipe (produtividade e qualidade) | a consulta-base de cada um; o ranking de formadores é do PR 2 |
| Mapa (`/api/metrics/map/` e `/coordinators/`) | `_apply_filters_to_solicitacoes` (`views/metrics/map_metrics.py`), o ponto único dos dois endpoints: mapa, totais e coordenadores não divergem |

**Quem abre cada tela (permissão, não ano).** O Controle abre as telas do Google e os relatórios; **não** abre o mapa, o painel
de equipe nem o painel geral (403, como antes). A Diretoria abre o mapa, o painel de equipe e o painel geral; não abre o Google
nem os relatórios. O DAT abre o Google, os relatórios, o mapa e o painel de equipe. O filtro de ano não muda quem passa pela
permissão: quem levava 403 segue levando 403, ligado ou desligado.

**O que não muda.** Sincronização, payload e cópia Google para o sistema, `conferir_agenda`, as tarefas do Celery e toda
escrita no Google (publicar, reaplicar, ressincronizar, cancelar) leem todos os anos. Os **lotes** do Google (`batch.py`) são
do PR 2. Desligado (variável ou campo `ativo`), as rotas respondem **igual** e com as **mesmas consultas SQL** de antes (um
teste compara, rota a rota, com o filtro trocado por `Q()`; a única normalização é o alias `U0` da subconsulta e o nome do
cursor do CSV, que não mudam o que o banco faz). "Mesmas consultas SQL" vale com o cache do `Config` aquecido (a frio, com a variável ligada e
`ativo` desligado, a leitura do `Config` é 1 consulta a mais; com a variável desligada, nenhuma).

**Limites e perguntas abertas (decisão de Matheus, não do código).**

- **Taxa de retrabalho** (`/api/metrics/team/quality/`). O denominador (`total`) passa a sair do recorte, mas o numerador conta
  os ids de evento das linhas `UPDATE` da trilha de auditoria **sem** o filtro. Ligado, a taxa pode passar de 100% e o
  numerador inclui edições de evento de histórico. **Decidido em 23/12/2026** (ver "Decisões de Matheus de 23/12/2026"): a Diretoria vê só
  o que enxerga (75%, não 200%) e o DAT e o superusuário seguem vendo tudo (com a chave de reserva ligada); **implementado no PR 5b** (seção abaixo).
- **Contagem de compras do mapa** (`totals.compras`, `compras` por UF e por município). **Resolvida no PR 5a** (decisão de Matheus de
  23/12/2026): conta só as compras do corrente para quem não é do histórico (ver "DAT", abaixo).

## DAT: compras, registros, cadastros, ações e plano de formações (PR 5a de 7)

Os cinco dados têm só o **ano** como referência (`q_visivel_ano`): a **compra** pelo `ano_uso`, o **registro**, o **cadastro**, a **ação** e o
**plano** pelo `ano`. **Ano nulo é sempre visível** (o DAT classifica). A escolha do campo da compra é do `ano_uso` e não da `data_compra`, porque
é o ano em que a coleção é usada que define a coorte (o `nr_codigos` do registro conta as compras do mesmo `ano_uso`), e porque a compra de
dezembro de 2026 para uso em 2027 tem de continuar do corrente. Com a chave de reserva ligada só o superusuário e o DAT veem e escrevem o dado
de histórico; desligada (o padrão), **ninguém**: o superusuário e o DAT recebem o mesmo que o Controle recebe. Todos os que não são do histórico,
o Controle inclusive, veem só o corrente e levam, para o id de histórico, o mesmo 404 de um id que não existe (resposta inteira).

**Leitura (o filtro de ano é um AND com a permissão: só tira, nunca dá alcance).**

| Superfície | Onde o filtro entra |
|---|---|
| Compras: lista, detalhe, `stats`, `dashboard`, `pendencias` (`/api/dat/compras-materiais/`) | `DATCompraViewSet.get_queryset` (`q_visivel_ano(user, "ano_uso")`). O número e a lista saem do mesmo recorte: total de itens, valor, por ano, por coleção, tops e pendências somam só o que a pessoa vê |
| Registros: lista, detalhe, `stats`, `export` CSV (`/api/dat/registros/`) | `DATRegistroViewSet.get_queryset` (`ano`). Quase toda ação exige a capacidade do DAT (que vê tudo): o filtro vale na exclusão (`execute_restricted_operations`) e para quem um dia tiver só uma das duas |
| Cadastros: lista, detalhe, `stats`, `etapa` (`/api/dat/cadastros/`) | `DATCadastroViewSet.get_queryset` (`ano`) |
| Ações: lista, detalhe, `stats` (`/api/dat/acoes-ciclo/`) | `DATAcaoViewSet.get_queryset` (`ano`) |
| Plano de formações: lista, detalhe, `stats`, `calendario`, `resumo-projeto` e as edições inline de formação, acompanhamento e prova | `PlanoFormacoesViewSet.get_queryset` (`ano`). `Formacao` entrou na guarda no PR 5b: o total de formações, as realizadas e o calendário saem dos planos que a pessoa vê (`plano__in=qs`, 4 leituras `regra`) |
| Coordenadores: alocações e os totais do cartão (`total_municipios`, `total_projetos`) | `acoes_do_coordenador` (`services/dat_historico.py`) filtra o manager reverso `coordenador.dat_acoes` por `ano`; a guarda não o enxerga (teste de comportamento). Sem `request` (a máquina) conta todas |
| Opções de projeto do Plano Anual (`/api/options/projetos/?exclude_kits=true`) | a série que "já tem plano" só fica se tem plano **visível** a quem pede; a chave do cache leva `impressao_visibilidade` (com a chave de reserva ligada o DAT e o Controle não dividem o cache; desligada a impressão é a mesma, e a lista também). Sem `exclude_kits` a lista não depende de quem pede e a chave não muda |
| Mapa de compras (`/api/metrics/map/`: `totals.compras`, `compras` por estado e por município) | `_pares_de_compra(filters, user)` (`views/metrics/map_metrics.py`): `_compras_validas().filter(q_visivel_ano(user, "ano_uso"))`. A regra da compra (`compra_elegibilidade`) **não muda** e segue aceitando compra de qualquer ano |

**Escrita (D4).** O filtro esconde a linha de quem não a vê (404 em `get_object`), e quem não a vê não a escreve: não há 403 "somente leitura".

- **Criar ou levar o ano para dentro do histórico** (POST, PUT e PATCH) é recusado a quem não é do histórico com erro de validação no campo do ano
  (`ano_uso` na compra, `ano` nos outros; `code: "historico_so_o_dat_grava"`). A recusa sai do **validador do campo** (`serializers/ano_historico.py`), que o
  DRF roda antes dos validadores de unicidade (município, projeto, ano): com a recusa só no `perform_create`, a chave que já existe em histórico
  daria o erro de duplicata e a que não existe daria o de histórico, e a diferença diria que a linha existe. Um teste prova a resposta idêntica com e
  sem a linha de histórico. Sem `request` no contexto (a máquina) não há recusa. Com a chave desligada a recusa vale também para o superusuário e
  o DAT (400 `historico_so_o_dat_grava`, `detail` "O histórico está fechado.", o mesmo corpo do Controle).
- **Editar e excluir** a linha de histórico: o `get_object` dá o 404. A corrida (o corte passa entre a leitura e a gravação) cai em
  `exigir_linha_gravavel` (`services/dat_historico.py`) sobre a linha lida, no `perform_update`, no `perform_destroy` e nas ações sobre o objeto
  (`etapa`, as três edições inline do plano): o mesmo 404, e nada é gravado. No plano o 404 vem antes do 409 de "formação concluída".
- **A sugestão do tipo da compra** (`sugestao-tipo`, aberta ao Controle) conta as datas anteriores das compras do mesmo `ano_uso`: com um ano de
  histórico ela diria `adicional_N` e revelaria quantas compras existem. Quem não é do histórico leva a mesma recusa de lançar a compra naquele ano.
- **O que o Controle faz todo dia continua:** lançar e editar compra de ano corrente, do ano seguinte e sem ano (a tela `/controle/compras`), e a leitura da
  lista traz as compras do corrente. Na **carência** (até a data de corte) o ano anterior ainda vale e o Controle ainda lança compra de 2026; **depois do
  corte**, a compra de ano de uso 2026 lançada pelo Controle é recusada (400 no `ano_uso`); com a chave de reserva ligada só o DAT (e o
  superusuário) a lança, e com a chave desligada, o padrão, **ninguém a lança pelo sistema** (nem o DAT). É a regra da recusa de histórico,
  aplicada à compra; **pergunta a Matheus** (relatório da revisão independente do #2505, pergunta 1).
- Com a chave de reserva ligada o superusuário e o DAT escrevem em tudo (desligada, nem eles); o interruptor desligado e a carência não recusam
  ninguém. A tela de Compras oferece 2026 no seletor de ano de uso e a tela não muda neste PR (frontend fora do escopo). **A recusa chega à tela
  com o formato `errors: {"ano_uso": ["O histórico está fechado."]}`** (o mesmo do evento, do bloqueio, do deslocamento, da demanda e do ciclo,
  `ValidationAPIError(field=...)`), que `errosDosCampos` e `mensagemDoErro` leem como erro de campo: a tela mostra a mensagem no campo. Antes
  saía `errors: {"field": "ano_uso"}` e a tela mostrava só o nome do campo (achado A1 da revisão independente; corrigido na origem comum nos ajustes B,
  ver "Ajustes B").
- **Máquina e importadores não passam por aqui:** o `export_contract_importer`, os comandos `criar_registros_das_compras` e `split_dat_registros_por_ano`,
  `recompute_registros` (que regrava o `nr_codigos` de todos os anos do par, valor derivado) e a regra da compra leem e escrevem todos os anos, sem
  usuário e sem filtro. As rotas de importação por tela (`ControleImportAcoesView`, `DATImportCadastrosView`) exigem `SuperuserOnly` e gravam pelo ORM
  (`import_acoes_controle`, `import_dat_cadastros`), sem serializer nem `request`: não passam por filtro nem por recusa, com a chave ligada ou não.

**Pendência de compra: o evento de histórico NÃO atende a compra do corrente, para todos (decisão de Matheus de 28/12/2026, PR 5b).** As compras do par
saem de `get_queryset` (só as que a pessoa vê). A compra **do corrente** só é atendida pelo evento que uma **pessoa comum** vê (`q_visivel_solicitacao(None)`):
isso vale também para o superusuário e o DAT com a chave de reserva ligada, que enxergam o evento de 2026 mas não o contam. Compra de 2027 do município A e só um
evento de novembro de 2026 do mesmo projeto: o par é **pendente para todos**, com a chave ligada e desligada, e a mesma tela não dá números diferentes por pessoa
(achado A2 da revisão do #2507). Duas exceções, as duas por escolha, não por decisão expressa:

- **A compra de histórico** (`ano_uso` antes do primeiro ano visível, que só o DAT e o superusuário veem, com a chave ligada) é atendida por evento de **qualquer
  ano**: trocar só o filtro do evento marcaria como pendente a compra de 2025 que tem evento de 2025 (medido na revisão do #2507).
- **A compra sem ano de uso** (sempre visível: o DAT classifica) também é atendida por evento de qualquer ano (achado A3, prevenção): sem isso ela viraria
  pendente no dia do corte só porque o evento antigo que a atendia deixou de contar. É a única compra em que o Controle lê "com evento" por um evento que
  ele não vê; se Matheus preferir que ela vire pendente, é tirar o `isnull=False` da contagem de `compras_do_corrente`.

A conta é por **par** (município, projeto), e o par junta compras de anos diferentes: o par com ao menos uma compra do corrente (com ano) só é atendido por
evento do corrente; o par só com compra de histórico ou sem ano, por evento de qualquer ano. O ano da compra entra como contagem (`compras_do_corrente`) e a
decisão sai em Python, porque um termo por `ano_uso` dentro do `GROUP BY` partiria o par em um por ano. Desligado, o `annotate` é o de sempre (mesmo SQL).
A leitura do evento de qualquer ano é `regra` na guarda, com este porquê escrito. A consulta (as anotações `evento_do_corrente` e `evento_de_qualquer_ano`
e a contagem `compras_do_corrente`) mora em `DATCompraViewSet.pendencias`, **na view** (mover as leituras mexeria no SQL e na entrada da guarda: ficam, por
decisão registrada nos ajustes B); a **decisão por par** (pura, em Python) mora em `services/compra_pendencias.py` (R2-12 do #2507). Tem teste nos dois estados da
chave de reserva e com o interruptor desligado. **O filtro `?ano_uso=` (e os demais filtros da lista de compras) recorta as compras ANTES da decisão por par**
(R2-5 do #2507): o par com compra de 2025 e de 2027 e só evento de 2025 é pendente sem filtro e deixa de ser pendente com `?ano_uso=2025` para quem vê o histórico
(a compra de 2025 sozinha é de histórico e é atendida pelo evento de 2025); para quem não vê o histórico o filtro de histórico devolve vazio. É consequência do
desenho por par (o filtro já mudava o par antes da virada), não erro: o veredito vale para o **recorte por ano de uso**, e a tela deveria dizer isso. O evento que NÃO
atende (reprovado, ou cancelado na agenda com o Cancelar confirmado) não atende nenhuma das duas contas, e isso tem teste (`test_virada_b_pendencias_evento_que_nao_atende.py`).

**A trilha de auditoria** (`/api/audit-logs/`, Controle e DAT; `scope_auditoria` → `filtrar_linhas_do_dat`, em `services/trilha_agenda.py`). A
linha dos cinco modelos some para quem não é do histórico quando o ano dela é de histórico. O ano vem de **duas fontes**, e a linha só fica se nenhuma
delas é de histórico:

| Modelo na trilha | Id do retrato | Ano no retrato | Linha viva |
|---|---|---|---|
| `DATCompra` (a tela e o importador) | `dat_compra_id` | `ano_uso` **nas linhas novas da tela** (ajustes B: criação, edição de/para e exclusão); as antigas e as do importador **não trazem** | `ano_uso` |
| `DATRegistro` | `registro_id` | `ano` | `ano` |
| `PlanoFormacoes` (a exclusão) | `plano_id` | `ano` **nas linhas novas** (ajustes B); as antigas **não trazem** | `ano` |
| `DATCadastro`, `DATAcao` | `dat_cadastro_id`, `dat_acao_id` | `ano` (nenhum código grava hoje: forma esperada) | `ano` |

Regra: o retrato **não** diz um ano de histórico (a chave não existe, o JSON é nulo, ou o ano é legível e não vem antes do primeiro ano visível) **e** (a
linha viva existe e é do corrente, **ou** ela não existe mais e o retrato traz o ano). Sem nenhuma das duas fontes, a linha **fecha** (a falta de dado
nega): a **exclusão de compra e a de plano GRAVADAS ANTES dos ajustes B** (a linha viva já não existe e o retrato não leva o ano) somem para o Controle; o DAT as lê
(só com a chave ligada). **Todas** as linhas antigas de uma compra ou de um plano apagado somem (a de criação, as de edição e a de exclusão), não só a de exclusão, porque nenhuma delas traz o
ano: enquanto a compra existe, o ano dela vale para todas as linhas; apagada ela, nenhuma tem de onde tirar o ano. **Ajustes B:** as linhas NOVAS (da tela) levam o `ano_uso`
da compra (criação, edição de/para e exclusão) e o `ano` do plano (a exclusão, a única linha dele): apagada a compra ou o plano, o retrato diz o ano e a linha aparece ao
Controle e ao DAT quando é do corrente (com a chave desligada também), e só a quem vê o histórico quando é de histórico. O `filtrar_linhas_do_dat` já lia essa chave quando a linha
viva não existe mais: só faltava quem a gravasse. As linhas antigas continuam fechadas (sem data-fix); as do importador (`_ligar_produto`) não levam o ano. O
conteúdo das linhas novas ganha uma chave (`ano_uso` ou `ano`): é a única diferença de conteúdo da trilha; status, corpo das listas de dados e SQL seguem os da `main` desligada. A conta é no banco,
sobre o texto do retrato (`COLLATE "C"`, quatro algarismos ASCII), com SQL de tamanho fixo (subconsultas, nenhum `IN` por linha) e nenhuma consulta nova.
Ano ilegível (texto, decimal, sinal, cinco algarismos, lista, booleano) e retrato que não é um objeto **não casam com nada** e a linha fecha, sem derrubar
a trilha. Um teste de paridade compara a conta de texto com `historico_so_leitura` para os anos de 1900 a 9999. O detalhe por id da linha escondida dá o
404 de um id inexistente. O superusuário e o DAT (com a chave de reserva ligada) e o interruptor desligado recebem a trilha inteira; com a chave
desligada eles recebem o que o Controle recebe: leem a criação e a exclusão de uma compra ou de um plano do corrente que foi apagado **se a linha for nova** (ajustes B), e nem eles leem a
antiga.

**Limites declarados.**

- **`historico_do_municipio`** (`services/relacionamento_historico.py`, Diretoria e Relacionamento) lia as compras e as formações do município de
  qualquer ano: o PR 5b o cobriu (seção abaixo). `Formacao` passou a ser vista pela guarda no PR 5b (o ano dela é o do plano: `plano__ano`).
- **Pontos cegos da guarda** (a guarda varre `Modelo.objects` de view e de serviço de leitura; ver a docstring de `scripts/check_visibilidade_ano.py`):
  uma view que chame uma função de
  `compra_elegibilidade.py` que use `_compras_validas()` por dentro (`municipios_liberados()`, `par_liberado()`, `projetos_liberados()`) não é acusada,
  porque o arquivo da regra não é varrido; o apelido de import da função (`from ... import _compras_validas as cv`) não é visto (só o nome solto e
  `modulo.nome`); um serializer novo lendo `DATCompra.objects` e um serviço novo fora de `SERVICOS_DE_LEITURA` também não; e o manager reverso
  (`municipio.dat_compras`, `coordenador.dat_acoes`, `municipio.planos_formacoes`) segue fora (o teste de comportamento da lista de alocações a protege).
- **`AcaoDAT` legado** (`views_controle_dat.py`, rota `dat/acoes/`, `DATAcoesListCreateView`, permissão `manage_admin_registries`): tabela sem coluna
  `ano` (só `data_registro`), sem tela que a leia (o modelo se diz LEGACY; o importador `dat_cadastros_import` ainda escreve nela). Lê todos os anos
  e **não é um dos cinco modelos** deste PR nem consta em `MODELOS_COM_ANO`: fica fora da guarda e fora da chave, a decidir por Matheus (ver "Fora da chave").
- **Desligado = a `main`**: mesmas rotas, corpo, status e SQL, na bateria comparada da revisão. A única diferença de consulta é a leitura do `Config`
  (`core_config`, chave `virada_de_ano`): com a variável de ambiente ligada e `ativo` desligado (**o estado de produção desde 28/12/2026**, o mestre está ligado), a primeira leitura a
  frio acrescenta 1 consulta (o Redis guarda o `Config` por 5 minutos: 1 por 5 minutos por cache); com a variável desligada, nenhuma. "Mesmas consultas SQL" vale com o cache aquecido.
- A leitura de compras do **dashboard de compras** e das **pendências** que passa por `get_queryset` herda o filtro; o total de municípios de referência
  e a cobertura do dashboard (`MunicipioReferencia`) não dependem do ano.
- **A tela de Compras e os cadastros no frontend** não mudam neste PR: o seletor de ano oferece 2026 depois do corte e a recusa volta como 400.

## Ciclos e ações internas, Relacionamento e taxa de retrabalho (PR 5b de 7)

O **ciclo** (`CicloAcoes`, campo `ano`) e a **ação interna** (`AcaoInstancia`, que vale o `ano` do ciclo dela) seguem o mesmo desenho do DAT
(`q_visivel_ano`); a **demanda** do Relacionamento vale pela data do contato e pela regra D6 (`q_visivel_demanda`: a demanda **aberta** nunca é
histórico). Só o superusuário e o DAT veem e escrevem o dado de histórico, e só com a chave de reserva ligada; todos os outros, o Controle
inclusive, veem só o corrente e levam, para o id de histórico, o mesmo 404 de um id que não existe (resposta inteira, mesmo corpo, mesmos
cabeçalhos e mesmo número de consultas). **O módulo Ações Internas só abre para quem tem `manage_internal_actions` (hoje o superusuário), e o DAT não abre o
Relacionamento: nos dois casos a comparação útil, com a chave desligada, é "superusuário = quem tem a capacidade".**

**Leitura (o filtro de ano é um AND com a permissão: só tira, nunca dá alcance).**

| Superfície | Onde o filtro entra |
|---|---|
| Ciclos: lista, detalhe, busca, ordem, filtros, `GET /api/ciclos-acoes/{id}/acoes/` (`views/acoes_notificacao.py`) | `_visible_cycles_queryset_for_user`: `q_visivel_ano(user, "ano")` |
| Ações: lista, detalhe, filtros (`/api/acoes-instancia/`) | `_visible_actions_queryset_for_user`: `q_visivel_ano(user, "ciclo__ano")` (a ação não tem ano: vale o do ciclo) |
| Caixa de notificações (`/api/notificacoes-internas/`: lista, detalhe, `unread-count`, `marcar-lida`, `marcar-todas-lidas`) | `NotificacaoInternaViewSet.get_queryset`: `q_visivel_ano(user, "acao_instancia__ciclo__ano")`. A notificação **sem ação** (as de funções) nunca some. `marcar-todas-lidas` só toca as que a pessoa vê. **Ver "Perguntas a Matheus" (decisão 10 de 18/12)** |
| Demandas: lista, detalhe, filtros `mes` e `q`, `count` da paginação, `encaminhamentos` | `DemandaViewSet.get_queryset` (`views/relacionamento.py`): `q_visivel_demanda(user)`. O PATCH trava a linha e o filtro entra na mesma consulta travada |
| Resumo (`/api/relacionamento/demandas/resumo/`) e relatório mensal (`/relatorio/?mes=`, o mês e o mês anterior) | `q_visivel_demanda(request.user)` na consulta-base de cada um. A demanda aberta segue contada, então `em_aberto`, `prazo_vencido` e `insatisfacoes_em_aberto` não mudam; muda o que é concluído de ano de histórico (as `concluidas_30_dias` e o relatório de um mês de histórico) |
| Total de demandas por categoria (`/api/relacionamento/categorias/`) | `CategoriaDemandaViewSet.get_queryset`: quem não vê tudo conta só as demandas visíveis (subconsulta); quem vê tudo, e o interruptor desligado, recebem a contagem de sempre (mesmo SQL) |
| Busca de municípios (`/api/relacionamento/municipios/`) | a parte "tem alguma demanda" conta só a demanda visível (`Exists` com o filtro). **A parte "tem compra válida" segue de qualquer ano**, decisão da #2458 mantida (ver "Decisão mantida") |
| Histórico do município (`/api/relacionamento/municipios/{id}/`) | `historico_do_municipio`: as demandas por `q_visivel_demanda`, as compras por `q_visivel_ano(user, "ano_uso")` e as formações por `q_visivel_ano(user, "plano__ano")` (a formação segue o plano). `compras_por_ano`, `formacoes_por_ano` e a linha do tempo nascem das listas já filtradas |
| Taxa de retrabalho (`/api/metrics/team/quality/`) | o numerador passa por `scope_auditoria` (o mesmo escopo da trilha): conta só os eventos que a pessoa vê, como o denominador. 8 de 4 (200%) vira 3 de 4 (75%) para a Diretoria; o DAT e o superusuário seguem em 200% com a chave ligada |
| Trilha de auditoria (`/api/audit-logs/`) | `scope_auditoria` → `filtrar_linhas_do_dat` (`services/trilha_agenda.py`), tabela abaixo |

**Escrita (D4).** O filtro esconde a linha de quem não a vê (404 em `get_object`), e quem não a vê não a escreve.

- **Criar ou levar o ano do ciclo para o histórico** (POST, PUT e PATCH) é recusado a quem não é do histórico com erro de validação no campo `ano`
  (`code: "historico_so_o_dat_grava"`, "O histórico está fechado."). Sai do **validador do campo** (`serializers/ano_historico.py`, o mesmo do DAT),
  antes do validador de unicidade: a resposta é igual exista ou não o ciclo da chave natural (projeto, município, semestre, ano).
- **Apagar o ciclo e a ação (ajustes B; serviço único `services/acoes_internas_exclusao.py`, chamado pela API e pelo admin do Django).** Os avisos
  (`NotificacaoInterna`, `acao_instancia` é `SET_NULL`) do ciclo saem junto **só quando o ciclo é de histórico e o interruptor está ligado**
  (`historico_so_leitura(None, ano)`, a mesma condição da API de antes), e o filtro é **por ciclo** (`acao_instancia__ciclo=<este>`), nunca por ano: dois ciclos do
  mesmo ano não perdem os avisos um do outro. Ciclo do corrente, ou com o interruptor desligado: o aviso fica sem ação, como na `main`. **Apagar o ciclo grava UMA linha
  de auditoria** (`AuditLog.Action.DELETE`, `model_name="CicloAcoes"`, na mesma transação): quem, quando (a data da linha), `ciclo_id`, `projeto_id`, `municipio_id`, `semestre`,
  `ano`, `via` (`api` ou `django_admin`), `acoes_removidas` e `avisos_removidos`, só ids e números. Grava **com o interruptor ligado ou desligado** (decisão "registrar
  tudo"; é rastro, não regra), e a linha passa pelo filtro de ano da trilha como as demais do 5b: a de um ciclo de histórico só aparece a quem vê o histórico (hoje, ninguém), a do corrente
  ao Controle e ao DAT. Apagar a **ação** sozinha (só o admin) limpa os avisos dela pela mesma regra e **não grava linha própria** (o `LogEntry` do admin a guarda; a linha de
  `AcaoInstancia` na trilha vale pelo ano da linha viva, e a apagada fecharia). Sem campo novo, sem migração. As leituras de contagem do serviço são do ciclo que o ator já
  achou, fora de `SERVICOS_DE_LEITURA` da guarda.
- **Editar e excluir o ciclo, registrar âncora e concluir a ação** de histórico: o `get_object` dá o 404; a **corrida** (o corte passa entre a leitura e a
  gravação) cai em `exigir_linha_gravavel` (`services/dat_historico.py`) sobre a linha lida (o `ano` do ciclo vem do `select_related`, **sem
  consulta a mais**), no `perform_update`, no `perform_destroy`, no `registrar_ancora` e no `concluir`: o mesmo 404, e nada é gravado. A releitura sob trava
  da âncora (`select_for_update().get(pk=...)`) **não** é filtrada de novo (daria `DoesNotExist` numa corrida e trancaria o ciclo junto): é `regra` na guarda.
- **Demanda** (`services/demanda_historico.py`). **Criar** com `data_contato` de histórico, ou **mudar** a `data_contato` de uma demanda para o histórico, é
  recusado a quem não é do histórico (400 no campo `data_contato`, `historico_so_o_dat_grava`), mesmo a demanda nascendo aberta. **Repetir a data que a
  demanda já tem não é "levar para o histórico"**: a tela de correção manda o corpo inteiro (a data de antes), e a demanda **aberta** de 2026 se conclui em
  fevereiro de 2027 (D6). Concluída, ela vira histórico e some da lista de quem não o vê. A corrida cai em `exigir_demanda_gravavel` (404) no
  `perform_update` e nos `encaminhamentos`.
- O superusuário e o DAT escrevem (com a chave ligada); o interruptor desligado e a carência não recusam ninguém.
- **Máquina:** sem `request` no contexto do serializer (uma tarefa, um comando) não há recusa. A tarefa diária das notificações, o `prazo_engine` e os
  comandos leem e escrevem todos os anos (não passam por estas views).

**A trilha de auditoria.** O escopo é o do PR 5a (`filtrar_linhas_do_dat`), com o `Q` de visibilidade por modelo. O retrato dessas linhas só leva ids, e o
ano vem da linha viva (no ciclo, também do retrato da criação):

| Modelo na trilha | Id do retrato | Ano no retrato | Linha viva |
|---|---|---|---|
| `CicloAcoes` (criação e, desde os ajustes B, a **exclusão**; a edição não é auditada) | `ciclo_id` | `ano` | `ano` |
| `AcaoInstancia` (âncora e conclusão) | `acao_instancia_id` | **não traz** | `ciclo__ano` |
| `Demanda` | `demanda_id` | **não traz** | `q_visivel_demanda` (concluída e antiga é histórico; a aberta fica) |
| `EncaminhamentoDemanda` | `demanda_id` | **não traz** | a mesma demanda (a linha do tempo segue a demanda) |

Sem nenhuma fonte de ano (a linha viva não existe mais e o retrato não traz o ano) a linha **fecha** (a falta de dado nega): a linha de ação de um ciclo
apagado (a ação some com o ciclo, em cascata) some para quem não é do histórico. **O resumo diário das notificações** (`ACOES_NOTIFICACOES_DAILY`,
`model_name="AcaoInstancia"`, sem usuário e sem id de ação, só com contagens) **vale pelo dia da execução** (`reference_date`, comparada como uma data de
bloqueio): o de um dia do corrente segue na tela (continua mostrando que a tarefa rodou), o de um dia de histórico, ou sem data legível, fecha. A
conta é no banco, sobre o texto do retrato, com SQL de tamanho fixo e sem consulta nova; o retrato que não é um objeto fecha a linha sem derrubar a trilha.
O detalhe por id da linha escondida dá o 404 de um id inexistente.

**Perguntas a Matheus (o que o PR 5b não decide).**

1. **Notificações.** A decisão 10 de 18/12/2026 dizia "fora do mecanismo: aceitar e documentar" (a notificação antiga continuaria mostrando o texto do evento de
   2026). O pedido do PR 5b mandou esconder as das ações de histórico (o texto delas fala do projeto e do município), e a regra de 22/12 esconde o histórico de
   todos. Vale o filtro (`NotificacaoInternaViewSet.get_queryset`); se Matheus mantiver a decisão antiga, é tirar esse filtro (e a limpeza dos avisos ao apagar o
   ciclo de histórico, do achado A5).
2. **Pendência de compra:** **decidida por Matheus em 28/12/2026** (evento de histórico não atende a compra do corrente, para todos); não é pergunta. A única
   escolha que ficou é a da compra **sem ano de uso** (acima, achado A3): atendida por evento de qualquer ano, por prevenção.
3. **Resumo diário das notificações na trilha:** vale pelo dia da execução (acima); a alternativa é fechar sempre (a falta de id nega) ou deixar sempre
   visível (só tem contagens). Hoje a linha do dia leva contagens que incluem ações de ciclos de histórico (achado A7 da revisão do #2507).
4. **Relatório mensal de um mês de histórico** (`/api/relacionamento/demandas/relatorio/?mes=`): para quem não vê o histórico ele devolve um número parcial (só as
   demandas que seguem abertas) sem dizer que é parcial; o "mês anterior" do relatório de janeiro também. A alternativa é um aviso claro ("mês fechado") em vez do
   número (achado A8).
5. **Ciclo em andamento do ano anterior** (achado A12): o ciclo e a ação valem só pelo `ano`, sem a exceção que a demanda aberta tem (D6), e a tarefa diária segue
   disparando os avisos de um ciclo `EM_ANDAMENTO` de qualquer ano. Em 01/02 o ciclo do 2º semestre de 2026 ainda em andamento some para quem não vê o histórico, o
   aviso nasce escondido e a ação não tem como ser concluída. Escolhas: manter e registrar; "ciclo em andamento nunca é histórico" (uma condição em ciclo, ação,
   notificação, trilha e recusa); ou concluir os ciclos de 2026 antes de 01/02.

**Decisão mantida (#2458).** A LISTA de municípios do Relacionamento segue "compra de qualquer ano libera o município" (a regra da compra, que lê todos os anos
de propósito: D2): um município só com compra de 2025 aparece na busca (nome e UF). Só o CONTEÚDO do histórico do município é filtrado por ano (demandas,
compras, formações e eventos). Um teste trava as duas pontas (`test_a_busca_segue_listando_o_municipio_so_com_compra_de_historico`). Não é pergunta.

**Limites declarados.**

- **`NotificacaoInterna` passou a ser LIDA pela guarda nos ajustes B** (`MODELOS_LIDOS_ALEM_DOS_COM_ANO`; R2-10 do #2507: tirar o filtro do `get_queryset` passava
  calado), embora siga fora de `MODELOS_COM_ANO` (não tem ano nem linha na trilha); o teste de comportamento também a protege (`test_virada_notificacoes.py`). Fica de
  fora o manager reverso: `Count("demandas")`. `Formacao` passou a ser vista pela guarda no PR 5b (achado A2 da revisão do #2505).
- **A guarda não vê `CategoriaDemanda`:** a contagem por categoria é coberta por teste, não pelo scanner (e o SQL dela, para quem vê tudo, tem teste próprio:
  achado A13 do #2507).
- **Pontos cegos da guarda declarados no PR 5b** (achado A9; a guarda não acusa nenhum, a revisão humana é quem os pega): `EncaminhamentoDemanda` não está em
  `MODELOS_COM_ANO` (uma view que leia o texto da linha do tempo de uma demanda de histórico por `EncaminhamentoDemanda.objects` passa); um serializer novo lendo
  `Demanda.objects` também; e o `q_visivel_*` vale pelo NOME da função, não pelo campo: `q_visivel_ano(user, "id")` no campo errado cobre a leitura.
- **A taxa de retrabalho pode passar de 100% sem nenhum evento de histórico** (achado A11, pré-existente, igual com o interruptor desligado): o numerador conta as
  edições da janela de qualquer evento visível, e o denominador só os eventos criados na janela. O PR só garante que cada lado conta o que a pessoa vê.
- **As linhas de `CategoriaDemanda` na trilha** (só ids e nome de campo) seguem visíveis: não têm ano.
- **O `DATCompra` do histórico do município** vem do `ano_uso` (a compra de dezembro de 2026 para uso em 2027 é do corrente).
- **A tela do Relacionamento e a de Ações Internas não mudam** (frontend fora do escopo): o seletor de data do contato aceita uma data de histórico e a
  recusa volta como 400 (`mensagemDoErro`).

## Ajustes antes de ligar (A) (28/12/2026)

Um PR só de ajustes de leitura e de aviso, em cima do PR 3 (#2501) e da chave de reserva (#2504), do que as revisões independentes deixaram
"antes de ligar" (R1 a R6 e N1 do #2501, F3 do #2504). **Desligado o sistema é o da `main`**: com a variável mestra desligada, ou
ligada com o `Config` sem linha (o estado de produção desde 28/12/2026), ou ligada com `ativo` falso. Mesmo status, mesmo corpo e mesmo número de
consultas em todas as rotas que o PR toca (bateria de comparação contra a `main`: 1.410 pedidos, frios e quentes, escritas incluídas); o SQL é o mesmo
depois de normalizar o que não é regra (o nome do `SAVEPOINT`, o relógio real de `created_at` e a ordem de um `IN` que vem de `frozenset`). **Única
diferença de SQL:** com a variável ligada e o cache do `Config` frio, no `check` e no `check-many` a leitura do `Config` vem antes do choque (as mesmas
consultas, em outra ordem). Com a variável desligada, nenhuma leitura de `Config`. Frontend, migração, cache (F4 e F5) e o formato do `errors` do 400
(A1) ficam de fora (o formato é dos ajustes B).

**R2: bloqueio e deslocamento que ainda valem (decisão de Matheus, 28/12/2026, opção B).** A licença de 15/12/2026 a 31/03/2027, que a decisão de
22/12 chamava de "caso que não existe", existe. Bloqueio e deslocamento que COMEÇAM em ano de histórico mas AINDA VALEM no primeiro ano visível
seguem **visíveis e graváveis** (encurtar, editar, excluir) enquanto o **fim** for de 01/01 do primeiro ano visível em diante (meia-noite de
Fortaleza, inclusive; no deslocamento, a data); só o que terminou antes é histórico. O **evento segue pelo dia do início**: um evento de 15/12 a
31/03 continua sendo histórico (some das listas e é recusado ao criar).

- **A regra num lugar só:** `q_visivel_vigente(user, inicio, fim, *, com_hora)` (`visibilidade_ano.py`): `inicio >= primeiro OU fim >= primeiro`.
  É sempre um **superconjunto** do `q_visivel_datado` e do `q_visivel_data` (nada que era visível some; a cláusula da virada cabe no fim). O ramo
  do início só pesa no deslocamento torto (`end_date < start_date`, que a API recusa mas um importador pode gravar): o bloqueio tem a trava
  `fim > inicio` no banco. Em Python: `historico_so_leitura(user, inicio, fim, vigente=True)` (sem `fim`, vale o início). Um teste de paridade
  compara o `Q`, o predicado e a conta de texto da trilha em instantes de borda (31/12 23:59:59, 01/01 00:00, UTC com `Z` e `+00:00`, carência,
  corte configurado e ano fixado).
- **Onde vale:** lista, detalhe e filtros de bloqueio e de deslocamento; criar (`exigir_janela_gravavel`), editar e excluir (`exigir_registro_gravavel`);
  as duas leituras da Grade; a trilha de auditoria (`_janela_do_corrente`: a janela é do corrente se o início **ou** o fim é do primeiro ano visível em
  diante, a de depois e a de antes); a máscara de `T` e `P` do choque (`ids_de_historico`: um bloqueio que ainda vale não é histórico e não se
  esconde). **Não mudou** (começa por início): o evento (`q_visivel_solicitacao`), as pessoas por participação na Grade e a CH.
- **Consequências aceitas, para Matheus conferir:** (1) criar uma licença que começa no histórico e termina no corrente (20/12/2026 a 10/01/2027,
  depois do corte) é permitido, porque é o que a leitura mostraria; (2) levar o início de uma licença que ainda vale mais para dentro do histórico
  (mantendo o fim no corrente) também; (3) na trilha, a linha com o início ilegível e o fim do corrente abre (antes o início torto sempre fechava; o fim
  torto com o início do corrente já abria); (4) qualquer mês de histórico, de novembro de 2026 para trás, que tenha uma marca que ainda vale (uma
  licença que começa em novembro e vai até março) é montado e abre com o `aviso` e só com o que a pessoa vê; o mês sem nenhuma marca segue vazio.

**R3: a Grade de dezembro.** `mes_visivel` não mudou (só a data do mês). O mês que `mes_visivel` conta como histórico é **montado** com `para=quem
pede` (só o que a pessoa vê) e `com_o_aviso_do_historico` decide: sem nenhuma marca (`details_index` vazio), a grade vazia com o aviso, como antes;
com marca (a licença, o bloqueio de 31/12 a 01/01, o evento da cláusula), a grade montada **com o `aviso`**, que diz que o resto do mês é histórico.
A decisão sai só do que a própria grade devolveu, nunca de uma consulta global (não revela registro de outro escopo). Dezembro de 2026 abre depois
do corte; novembro, sem nada que ainda valha, segue vazio; um mês anterior com uma licença que ainda vale (ex.: de 10/11 a 31/03) abre com o aviso e as marcas
dela. Desligado, `mes_visivel` é verdadeiro e o caminho é o de antes. **Efeitos com o interruptor LIGADO:** o mês de histórico passa a rodar as
consultas da Grade e a usar o cache (antes respondia sem consulta); o `gerencia_id` inválido num mês de histórico passa a dar 400, como num mês aberto
(R11 do #2501, de brinde).

**R1 e N1: `check` e `check-many`.** Quem não é do histórico reconstruía o calendário de 2025 e 2026 pelo `check` (a resposta trazia `ok: false`,
o código e o título do conflito, e o `pendentes` do `check-many` o intervalo exato do pendente escondido; sem teto de janela, 50 pessoas por
chamada). Agora a janela que `historico_so_leitura(user, inicio, fim)` já considera histórica (a regra do EVENTO: criar e editar um evento para ela
dão 400) recebe, em `check` e em `check-many`, a **mesma recusa fixa da escrita**: 400, `code: "historico_so_o_dat_grava"`, `detail: "O histórico
está fechado."`, `errors: {"inicio": ["O histórico está fechado."]}` (o formato dos outros pontos, de `ValidationAPIError(field=...)` nos ajustes B). A recusa vem **depois** de
levar `inicio` e `fim` para o fuso e **antes** de qualquer consulta de agenda, e é a mesma com ou sem ocupação (um teste prova a resposta idêntica);
**nunca** `ok: true` com lista vazia. Com a chave desligada nem o DAT e o superusuário consultam o histórico; com ela ligada eles recebem a resposta de
hoje. O choque segue **inteiro** para as janelas que a pessoa pode gravar (o corrente e a cláusula de 31/12), com a máscara de sempre.
- **`pendentes`:** `pendentes_sobrepostos(..., visiveis, no_ano, ...)`, com `no_ano` obrigatório (o `q_visivel_solicitacao` de quem consulta, lido uma
  vez por pedido): o pendente que o ANO esconde (o de histórico que ocupa o corrente, 28/12 a 05/01) não sai nem como `oculto`. O que o escopo esconde
  segue como `oculto`.
- **O que a varredura ainda alcança (declarado):** só janelas que a pessoa pode gravar. (a) A cláusula de 31/12: a janela que começa em 31/12 e termina
  em 01/01 ou depois é a que o criar aceita, então o choque conta o que ocupa 31/12 (código e título, sem `#id`, projeto, cidade, horário nem `caso`).
  (b) A folga D: o evento de histórico em outra cidade que acaba logo antes de uma janela de 01/01 aparece como `D`, mascarado (sem `ref_id`, sem
  minutos). (c) O evento de histórico que ocupa o corrente (28/12 a 05/01) aparece como `X`, `D` ou `C` mascarado numa janela de janeiro. Sem teto
  de janela e 50 pessoas por chamada seguem; o que muda é que a varredura só alcança o corrente e a cláusula.
- **Frontend:** só o `check-many` é chamado (`api/availability.ts`, pelo `useAvailabilityPreview`); o 400 cai no ramo de erro que não é 429 e vira
  `indisponivel` com `motivo: 'erro'`, que **não** bloqueia o botão. Nenhum formulário de bloqueio ou de deslocamento chama a checagem.

**R5 (decisão): o título e o código do conflito `T`/`P` mascarado ficam.** Dizem que o que barra é um bloqueio, total ou parcial, e não o dia, a hora
nem o dono. Depois do R2 só a cláusula de 31/12 chega à máscara (o bloqueio que ainda vale não é mascarado), então o que vaza é "total ou parcial" de
um bloqueio de 31/12. A mensagem de `_build_message` ("tem bloqueio parcial de agenda no período") do 400 de criar o evento segue lendo o guarda sem
máscara pelo mesmo motivo. Um teste fixa a decisão; esconder o tipo exigiria trocar `title`, o texto de `_MOTIVO_TEXTO` e o `code` (que o frontend pode
ler): pergunta a Matheus.

**R6: `build_monthly_grid` exige `para`.** Sem valor padrão. `para=None` escrito de propósito é a máquina (o `bench_monthly_grid`, que agora o passa):
nada é filtrado, como hoje. Um chamador novo que esqueça o `para` leva `TypeError` (e o pyright reprova) em vez de entregar o histórico. Quem tem teste
em andamento que chama `build_monthly_grid` sem `para` precisa acrescentar `para=None`.

**F3: `ativo` torto.** Ver "Interruptor em dois níveis".

**Arquivos que este PR e o PR 5b (#2507, já na `main`) mexeram os dois:** `services/trilha_agenda.py` (aqui só `_janela_do_corrente` e a docstring),
`tests/test_visibilidade_ano_guarda.py` (aqui só as quatro linhas dos mutantes da agenda, que citam o filtro novo) e esta spec. O conflito de texto foi
resolvido pela união das duas partes; um não muda o contrato do outro. Este PR não toca `scripts/check_visibilidade_ano.py`.

**Perguntas para Matheus.** (1) Criar uma licença que começa no histórico e termina no corrente depois do corte é permitido (a mesma regra da
leitura): é isso? (2) O mês de histórico que tem uma licença que ainda vale abre com o `aviso`, só com o que ainda vale e com a lista de pessoas da equipe: tudo bem? (3) O
tipo (total ou parcial) do bloqueio de 31/12 que a máscara deixa aparecer: esconder? (4) A varredura de 31/12 e a folga D (acima) são aceitas? (5) O evento pendente de histórico que ocupa o corrente deixou de aparecer na prévia do
`check-many`, nem como `oculto` (era só o horário dele): é isso?

**Respondidas por Matheus em 29/12/2026:** (1) piso e sem puxar para trás (item 13 dos ajustes B); (2) a aba geral mostra quem tem licença vigente (item 14); (3) e (4) mantidos como
estão (item 15). A (5) segue como está.

## Ajustes B (29/12/2026): qualidade e auditoria; e as decisões de Matheus de 29/12/2026 sobre a revisão do #2509

Um PR de ajustes antes de ligar o `ativo` (refs #2458, parcial). O erro fica legível, a trilha ganha o ano, e os caches e os apoios ficam
fiéis; e entram as quatro decisões de Matheus de 29/12/2026 sobre as perguntas do #2509 (itens 13 a 15 abaixo: duas mudam regra e ficam registradas aqui). O que muda de comportamento com o interruptor DESLIGADO está na lista fechada do fim desta seção.

1. **Erro de recusa legível** (A1 do #2505, A4 do #2507). `ValidationAPIError(message=..., field=...)` publica `errors: {campo: [mensagem]}` (formato do erro de campo do DRF,
   que `errosDosCampos` e `mensagemDoErro`, `frontend/src/utils/errors.ts`, já leem), mantendo `detail` e `code`. Antes saía `errors: {"field": "campo"}` e a tela mostrava só o
   nome do campo. Corrigido NA ORIGEM (`apps/core/exceptions.py`): o raio (varredura por `ast` em `v2/backend`) são 15 chamadas com `field=` (a recusa de histórico em 4 serviços,
   a justificativa da reprovação e os 9 filtros do mapa), nenhuma posicional, nenhuma subclasse, nenhum consumidor de `errors.field` no frontend, na Playwright nem nos scripts.
   Provado em Node com as funções de `errors.ts` sobre o corpo real: "O histórico está fechado." no campo `ano_uso` (antes: "ano_uso"). O frontend não mudou.
2. **Ano nas linhas novas da trilha de compra e de plano** (lacuna de auditoria do 5a): ver "A trilha de auditoria" do 5a. A compra grava `ano_uso` e o plano grava `ano`.
3. **F4, o cache da Grade** (#2504). A chave do cache sai da `impressao_visibilidade` lida ANTES de montar; se a chave de reserva virar durante a montagem, a grade podia ser guardada
   sob a impressão errada. Agora a impressão é relida DEPOIS de montar (`views_availability_monthly.py`): se mudou, a resposta sai e o cache não é gravado. A impressão (classe, ano vigente e carência) carrega tudo o que decide `mes_visivel`, então o mês não é relido (a mutação provou que a releitura era redundante). Limite: se a
   chave virar e desvirar dentro da mesma requisição, a impressão relida é igual e a grade é guardada (a janela é de milissegundos e o dado é o mesmo da impressão).
4. **F5, o cache do `Config`** (#2504). O sinal `post_save` limpava o cache ANTES do commit: uma leitura concorrente relia a linha velha e a repunha por 5 minutos. Agora `post_save` e
   `post_delete` limpam na hora **e** de novo no `transaction.on_commit` (fora de `atomic()` o `on_commit` dispara na hora: as duas limpezas ficam juntas; dentro, depois do commit
   mais externo). **Procedimento para mexer na chave `virada_de_ano`:** gravar SEMPRE na mesma linha (`update_or_create`, com `effective_at`), deixar o cache ser limpo DEPOIS do commit e
   **conferir pela API** (a leitura que a tela faz) em vez de supor. `update_or_create` e `save()` passam pelo sinal; `.delete()` (de objeto ou de `QuerySet`) passa pelo `post_delete`;
   `QuerySet.update()`, `bulk_update` e SQL cru NÃO passam por sinal: quem os usa chama `bust_cfg("virada_de_ano")` depois da gravação, e o valor velho vale até o TTL de 5 minutos.
5. **F6 e R2-10, a guarda** (`scripts/check_visibilidade_ano.py`, que roda em TODO PR). Uma função que lê com um `q_visivel_*` e também decide por `is_superuser` ou pela capacidade
   `manage_admin_registries` no mesmo corpo reprova (quem vê o histórico é só `ve_historico`); as três de hoje (`batch_approve_solicitacoes` e `batch_reject_solicitacoes`, que decidem a
   autoridade de aprovar, e o `get` do Home, que decide quais contadores entram) constam em `CAPACIDADE_NA_LEITURA` com o porquê. Limite: é heurística por função, só vê o atributo
   `is_superuser` e a string da capacidade no corpo (não a decisão feita num helper, numa constante ou em outro arquivo). A guarda passou a LER `NotificacaoInterna` e a mensagem
   da chave posicional (`#2`) diz que a leitura quebrada pode ser a que ficou sem sufixo. **Continuam fora da guarda** (a revisão humana e os testes de comportamento os pegam): o ano
   dentro da contagem `compras_do_corrente` e o `q_visivel_solicitacao(None)` de `eventos_do_corrente` da pendência (não são leitura de modelo); as 4 leituras `regra` de `Formacao`
   (`plano__in=qs`), cada uma travada por um caso de `test_virada_dat_leitura.py`.
6. **F7, o apoio de teste** (#2504): ver "Como provar". `gravar_config` nasce com a chave desligada; `abrir_o_historico()` é a regra de 22/12 dita no teste. Os 60 pontos que dependiam do
   padrão antigo pedem `historico_liberada=True` explícito. Mutação: ver o relatório do PR.
7. **A máquina se declara** (A6 do #2505, A10 do #2507): ver "Fora da chave". 
8. **O PATCH do `ano` do registro para um ano que já existe devolve 400** (A10 do #2505), não 500 `IntegrityError`: o serializer de edição não leva município e projeto, então o DRF não
   montava o validador de unicidade. O teste trava também cadastro, ação, plano e ciclo, que já respondiam 400. Limite: duas requisições simultâneas ainda podem chegar à constraint (500);
   a constraint segura o dado.
9. **Textos** (F8 e F9 do #2504): `gcal.spec.md` e `pages.spec.md` (Todos os Eventos) ganharam a ressalva da chave de reserva; a constante `CODIGO_SO_O_DAT_GRAVA` virou
   `CODIGO_HISTORICO_FECHADO` e o VALOR do código (`historico_so_o_dat_grava`) não mudou, porque é contrato da API.
10. **Apagar ciclo e ação por um serviço só, com rastro** (R2-3 e R2-4 do #2507): ver "Ciclos e ações internas". O admin do Django passa pelo mesmo serviço. **Pergunta a Matheus:** a linha
    de auditoria da exclusão do ciclo é gravada também com o interruptor desligado (escolhi "registrar tudo"); se preferir só com o interruptor ligado, é um `if` no serviço.
11. **A7: o campo do erro de encurtar a licença.** O 400 do PATCH de bloqueio ou deslocamento que só mexeu no FIM aponta `fim` ou `end_date` (antes apontava `inicio` ou `start_date`, que a pessoa nem tinha mandado). Quem move a janela inteira ou cria para o passado segue com o erro no início. Só a edição recusa (com o interruptor ligado): nada muda desligado.
12. **Regra fora de `services/`** (R2-12): a decisão por par da pendência e a contagem de demandas por categoria foram para `services/` (`compra_pendencias.py`,
    `relacionamento_historico.categorias_com_total`). **Ficou na view, por decisão:** a CONSULTA da pendência (as anotações do SQL e a contagem do ano), porque mexer nela muda o SQL e a
    entrada `regra` da guarda; e a limpeza dos avisos (A5) foi para o serviço do item 10.

13. **O PISO do início da licença (A2 do #2509; decisão de Matheus de 29/12/2026: "piso e sem puxar para trás").** Com o interruptor LIGADO e para quem NÃO é do
    histórico (`ve_historico` falso; com a chave de reserva desligada isso inclui o superusuário e o DAT), em bloqueio e deslocamento
    (`visibilidade_ano.inicio_abaixo_do_piso`, chamada por `exigir_janela_gravavel`): (a) na **criação** e na **edição** o início não pode ser anterior a 01/01 do ano
    anterior ao primeiro ano visível (depois do corte de 04/01/2027 o piso é 01/01/2026; na carência de janeiro de 2027 o primeiro ano visível é 2026 e o piso é 01/01/2025);
    (b) na **edição** de registro cujo início já é anterior ao primeiro ano visível, o início só pode ficar **igual** ou ir para a **frente**, nunca para trás (nem dentro do
    piso). A edição que manda o mesmo início (o corpo inteiro da tela) nunca é recusada. A recusa é o 400 de sempre (`historico_so_o_dat_grava`, "O histórico está fechado.") no campo do
    início (`inicio`, `start_date`) no formato legível. Quem é do histórico (chave de reserva ligada) não tem piso; **desligado, nada é recusado**. Efeito prático: só protege contra
    registro NOVO ou movido (todo bloqueio e deslocamento de hoje começa em 2026). Testes: `test_virada_b_piso_do_inicio.py` (bordas de 31/12 e 01/01, carência, os dois estados da
    chave, desligado).
14. **A aba geral da Grade mostra quem tem licença vigente (A8 do #2509; decisão de Matheus de 29/12/2026).** Na Grade mensal SEM `gerencia_id` (`services/monthly_grid_service.py`) a
    lista de pessoas de quem não vê o histórico (com o interruptor ligado) passa a ser a participação em evento VISÍVEL **unida** a quem tem bloqueio ou deslocamento **vigente** no
    mês (o mesmo `q_visivel_vigente` que marca o dia). **Leitura adotada:** só entra quem já era da aba (participação no papel da aba, de qualquer ano); a licença de quem nunca esteve
    ali não a põe lá (se Matheus quiser "qualquer pessoa com licença vigente", é tirar essa restrição). Quem vê tudo e o interruptor desligado seguem a consulta de sempre (mesmas pessoas,
    mesmo SQL). **Custo medido:** +2 consultas por requisição fria só para quem não vê o histórico, com o interruptor ligado (4 para 6; o resto não muda). Testes:
    `test_virada_b_grade_licenca.py`.
15. **Mantidos como estão (decisão de Matheus de 29/12/2026, só registrados):** (a) a janela de 31/12 para janeiro **continua aceita** (custo conhecido: quem não vê o histórico pode
    descobrir, por busca binária, a hora em que termina o último evento de 31/12 de alguém que alcance; só vaza a hora, sem título nem projeto); (b) o tipo "Bloqueio total" ou
    "Bloqueio parcial" do bloqueio de 31/12 que a máscara deixa aparecer **continua aparecendo**. As perguntas (3) e (4) do #2509, acima, estão respondidas assim; a (1) e a (2) viraram os itens 13 e 14.

**Desligado = `main`, com a lista fechada do que muda mesmo com o interruptor desligado** (cada item tem o teste dele):

- o corpo do 400 de todo `ValidationAPIError(field=...)` (item 1: `errors` deixa de ser `{"field": "campo"}`; vale também para o mapa e a justificativa, que não são da virada);
- o `details` das linhas NOVAS de compra (`ano_uso`) e de plano (`ano`) na trilha (item 2): uma chave a mais;
- o 500 que vira 400 no PATCH do ano do registro para um ano que existe (item 8);
- o INSERT da linha de auditoria (e duas contagens) no `DELETE` do ciclo, pela API e pelo admin (item 10);
- o `on_commit` extra do sinal do `Config` (item 4), que não muda resposta nenhuma.

Tudo o mais (status, corpo das listas, número de consultas, SQL, 0 leitura do `Config` com a variável desligada) é o da `main`: ver o relatório do PR.

## Decisões do projeto (18/12/2026) que o núcleo implementa

- D1: o evento pendente do ano anterior vira histórico a partir da data de corte, sem exceção (também nos lotes).
- D2: a regra da compra continua aceitando compra de qualquer ano.
- D4 (substituída em 22/12/2026): **não há liberação**. Só o superusuário e o DAT veem e escrevem o histórico, e desde
  23/12/2026 só com a chave de reserva ligada (ver "A chave de reserva do histórico").
- D6: a demanda aberta do Relacionamento continua visível até ser concluída.
- Propostas fechadas: o evento, bloqueio ou deslocamento que cruza 31/12 para 01/01 aparece também no ano novo; registro,
  cadastro, ação e compra sem ano ficam sempre visíveis; fixar o ano é só do superusuário.

## O que ainda NÃO existe (PRs 6 e 7)

- A rota do superusuário que grava `ativo`, `ano_fixado`, `corte` e `historico_liberada`, e a entrada de auditoria dela (PR 6).
- Ligar: varredura do URLconf, medições em produção (só contagens), ensaio no clone com a data de corte simulada (PR 7).

## Decisões de Matheus de 22/12/2026 (#2458)

- **O Controle nunca vê o histórico, nem por liberação** (depois das 17h; substitui a decisão da manhã, que dava ao Controle a
  leitura do que o DAT liberasse). Só o superusuário e o DAT veem e escrevem o histórico (e, desde 23/12/2026, só com a chave de reserva
  ligada); os demais veem o ano corrente em diante. Saíram a tabela de liberação, a migração `0152`, a tela de liberar meses e o código `historico_somente_leitura`.
- **Bloqueio ou deslocamento que começa antes de 31/12 e segue em 2027: o caso não existe.** Não há tratamento especial. A
  regra segue a data de início, como nas demais leituras (a única cláusula é a de quem começa em 31/12 e termina em 01/01 ou
  depois, que já existia). Se aparecer um caso desses, a decisão é reaberta. **SUBSTITUÍDA em 28/12/2026 (opção B de Matheus, a decisão foi
  reaberta pelo caso da licença de 15/12/2026 a 31/03/2027): bloqueio e deslocamento que ainda valem seguem visíveis e encurtáveis; só o
  EVENTO segue pelo início. Ver "Ajustes antes de ligar (A)".**

## Decisões de Matheus de 23/12/2026 (#2458)

- **Mapa de compras: só o ano corrente** para quem não é do histórico (a Diretoria vê 1 onde via 2); o DAT e o superusuário seguem vendo
  todas, com a chave de reserva ligada (desligada, contam o mesmo que a Diretoria). Entrou no PR 5a.
- **Taxa de retrabalho: a Diretoria vê só o que enxerga** (3 de 4 = 75%, não 8 de 4 = 200%); o DAT e o superusuário seguem vendo tudo
  (com a chave de reserva ligada). Entrou no PR 5b (a leitura de `AuditLog` do painel de qualidade passa pelo escopo da trilha).
- **A Grade de janeiro: o formador do evento de 28/12 a 05/01 aparece livre de 01 a 05/01 para o Controle** (esconder, como está).

### Leitura adotada, sem decisão expressa

- **A Grade filtra linha a linha, e não pelo mês consultado.** O desenho de 18/12/2026 dizia que "a Grade segue o mês
  consultado" (a grade de janeiro mostraria o bloqueio de 20/12 a 10/01, histórico na lista), com a liberação do Controle ainda
  de pé. Com a decisão de 22/12 ("o Controle nunca vê o histórico") e a instrução do PR 3 (usar os mesmos `Q` nas leituras da
  Grade), a Grade soma ao mês travado o filtro de cada linha: o que é histórico na lista também não marca a Grade. A
  consequência visível: o formador de um evento histórico de 28/12 a 05/01 aparece **livre** de 01/01 a 05/01 na Grade do
  Controle, embora o choque de agenda (que lê todos os anos) recuse um evento novo nesses dias. Se Matheus quiser a Grade como
  "quem está ocupado neste mês", a mudança é tirar o filtro das três leituras da Grade (e a guarda volta a listá-las).

- **A Grade filtra linha a linha, e não pelo mês consultado** (acima): desde 28/12/2026 isso vale para o EVENTO; o bloqueio e o deslocamento que
  ainda valem marcam a Grade (ajustes A).

- **Cláusula da virada na carência.** Antes da data de corte o "ano novo" da cláusula é o do primeiro ano visível (o ano
  anterior ao vigente), então em janeiro de 2027 aparece também o que passou de 2025 para 2026. Fica como está; o desenho
  não decide esse recorte.

## Como provar

Em `v2`, no container do worktree:

```bash
make verify-fast T="apps/core/tests/test_visibilidade_ano.py apps/core/tests/test_visibilidade_ano_guarda.py apps/core/tests/test_virada_eventos.py apps/core/tests/test_virada_eventos_lote.py apps/core/tests/test_virada_paineis_relatorios.py apps/core/tests/test_virada_agenda_nucleo.py apps/core/tests/test_virada_agenda_registros.py apps/core/tests/test_virada_agenda_grade.py apps/core/tests/test_virada_agenda_auditoria.py apps/core/tests/test_virada_agenda_choque.py apps/core/tests/test_virada_dat_leitura.py apps/core/tests/test_virada_dat_escrita.py apps/core/tests/test_virada_dat_auditoria.py apps/core/tests/test_virada_dat_mapa.py apps/core/tests/test_virada_dat_desligado.py apps/core/tests/test_virada_dat_historico_fechado.py apps/core/tests/test_virada_chave_do_historico.py apps/core/tests/test_virada_acoes.py apps/core/tests/test_virada_notificacoes.py apps/core/tests/test_virada_relacionamento.py apps/core/tests/test_virada_retrabalho.py apps/core/tests/test_virada_5b_auditoria.py apps/core/tests/test_virada_5b_desligado.py apps/core/tests/test_virada_pendencias.py apps/core/tests/test_virada_vigente.py apps/core/tests/test_virada_vigente_grade_trilha.py apps/core/tests/test_virada_check_recusa.py apps/core/tests/test_virada_ativo_torto.py apps/core/tests/test_virada_b_config_cache.py apps/core/tests/test_virada_b_erro_de_recusa.py apps/core/tests/test_virada_b_trilha_compra_plano.py apps/core/tests/test_virada_b_maquina_explicita.py apps/core/tests/test_virada_b_ano_duplicado.py apps/core/tests/test_virada_b_ciclo_exclusao.py apps/core/tests/test_virada_b_pendencias_evento_que_nao_atende.py apps/core/tests/test_virada_b_piso_do_inicio.py apps/core/tests/test_virada_b_grade_licenca.py"
# a guarda, sozinha, sem Django (de dentro de v2/backend; no container: /app):
python scripts/check_visibilidade_ano.py
```

O apoio `gravar_config` (`tests/virada_apoio.py`) nasce com a chave de reserva **DESLIGADA**, o estado de produção (ajustes B, F7 do #2504: antes ele a ligava por
padrão e escondia a superfície que decidisse por capacidade sem passar pela chave). Os testes que querem a regra de 22/12 (o superusuário e o DAT leem e escrevem o histórico)
pedem `historico_liberada=True` (ou `abrir_o_historico()`); o estado de produção, com a chave DESLIGADA, é o de `test_virada_dat_historico_fechado.py` e dos testes que
usam `fechar_o_historico()`, onde o superusuário e o DAT recebem exatamente o que o Controle recebe em cada superfície.

O repositório não usa `freezegun`: a data é simulada com `mock.patch("django.utils.timezone.now", ...)`, e por isso o
serviço chama `timezone.localdate(...)` pelo módulo (nunca `from django.utils.timezone import now`).
