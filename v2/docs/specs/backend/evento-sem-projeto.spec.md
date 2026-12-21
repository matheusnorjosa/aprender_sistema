---
title: Eventos sem projeto (visita comercial e outros)
status: canonical
last_verified: 2026-12-18
sources_of_truth:
  - v2/backend/apps/core/services/evento_sem_projeto.py
  - v2/backend/apps/core/serializers/solicitacao.py
  - v2/backend/apps/core/views_solicitacao.py
  - v2/backend/apps/core/services/solicitacao_scope.py
  - v2/backend/apps/core/services/rbac_permissions.py
  - v2/backend/apps/core/services/functional_permissions_seed.py
  - v2/backend/apps/core/services/export_contract_importer.py
  - v2/backend/apps/core/views_oauth.py
  - v2/backend/apps/core/admin.py
  - v2/backend/apps/core/services/solicitacao_create.py
  - v2/backend/apps/core/services/gcal/payload.py
  - v2/backend/apps/core/services/horas_formacao.py
  - v2/backend/apps/core/services/ponte_planilha.py
  - v2/backend/apps/core/models/solicitacao.py
  - v2/backend/apps/core/models/organizacao.py
  - v2/backend/apps/core/migrations/0149_evento_sem_projeto.py
  - v2/backend/apps/core/migrations/0150_seed_create_solicitation_without_project_capability.py
  - v2/backend/apps/core/tests/test_evento_sem_projeto_regressao.py
  - v2/backend/apps/core/tests/test_evento_sem_projeto_criar.py
  - v2/backend/apps/core/tests/test_evento_sem_projeto_admin.py
  - v2/backend/apps/core/tests/test_evento_sem_projeto_escopo.py
  - v2/backend/apps/core/tests/test_evento_sem_projeto_google.py
  - v2/backend/apps/core/tests/test_evento_sem_projeto_horas_ponte.py
  - v2/backend/apps/core/tests/test_evento_sem_projeto_tipo_e_capacidade.py
owner: backend
related:
  - ../INDEX_SDD.md
  - ./README.md
  - ./rbac.spec.md
  - ./gcal.spec.md
  - ./availability.spec.md
  - ./solicitacao-approval.spec.md
  - ./ponte-planilha.spec.md
---

# Eventos sem projeto (visita comercial e outros)

Decisões do Projeto de 17/12/2026. Até aqui todo evento tinha projeto, e a gerência do projeto dava o escopo, o fluxo
(SUPER pede aprovação) e o título no Google. Esta entrega permite o evento **de um tipo que não leva projeto** (visita
comercial, reunião interna), do **setor de quem criou**, que nasce **aprovado**. Parte inerte ao subir: nada muda até o
superusuário criar um tipo com `exige_projeto` desmarcado e ligar a capacidade a uma função.

## O que manda

1. **O tipo diz se leva projeto.** `TipoEvento.exige_projeto` (padrão `True`, `db_default=True`): todo tipo de hoje
   continua exigindo. **Tipo de formação** (Presencial, Online e Workshop, `services/evento_de_formacao`) leva sempre,
   qualquer que seja a flag: `TipoEvento.clean` e o `TipoEventoAdminForm` recusam, e o serializer trata a formação como
   tipo que leva projeto (`tipo_exige_projeto`), de modo que um acerto por fora do admin não abre a Superintendência
   nem para os eventos de formação. A flag só muda em tipo **sem evento** (admin).
2. **Setor e dono.** `Solicitacao.gerencia` (FK por id, `null`, `PROTECT`, `editable=False`) é o setor do evento sem
   projeto. CHECK `gerencia IS NULL OR projeto IS NULL`. **A marca do evento novo é `gerencia IS NOT NULL`**: existe
   evento LEGADO com `projeto` vazio (importadores), e **nenhum filtro usa `projeto__isnull=True`**.
3. **Nasce aprovado.** `resolve_initial_status(projeto=None, sem_projeto=True)` devolve `aprovado`
   (`reason="sem_projeto"`); o padrão (`False`) dos importadores segue `pendente`. O `AuditLog` `CREATE` leva
   `details.sem_projeto = true`, `gerencia_id` e `projeto_id = null`; `usuario` e `created_at` registram quem e quando.
4. **Quem cria.** Só quem tem a capacidade `create_solicitation_without_project` (rótulo "Criar evento sem projeto"),
   ligada na tela **Funções** por setor e função. Ela nasce por migração (0150) **sem grupo e fora de todo pacote e de
   todo direito de papel**: até alguém ligá-la a uma função, só o superusuário cria. É capacidade de evento
   (`CAPACIDADES_DE_EVENTO`): não é poder administrativo e não trava a lotação. Policy pública de mesmo nome
   (`/api/me/policies/`). **Ela vale por setor**: a pessoa só cria no setor onde a função padrão ativa do papel
   vigente dela a tem (`rbac_permissions.gerencias_com_capacidade`); o vínculo em outro setor, cuja função não a tem,
   não vale (um EQUIPE no Comercial com a capacidade não cria em Vidas, onde é só Formador).
5. **1ª versão.** Só quem cria participa (sem formadores, sem outro responsável: 400 em `extra_participants` e
   `coordenador`); o responsável é quem cria, com `coordenador_acompanha = True` (a Grade o mostra ocupado, o convite
   do Google vai para ele). **Município continua obrigatório.** A pergunta "pretende avaliar o formador" não se aplica.
6. **Fora das horas e da ponte.** O evento sem projeto não conta na CH nem no ranking de formadores
   (`horas_formacao.ocupacoes_aprovadas`) e não sai pela ponte do projeto.planilha (nem na aba "Outros"). O legado
   sem projeto segue como hoje: conta na CH e vai para "Outros". O roteiro de produção do histórico marcado
   (`HISTORICO_ATE`, fora deste repositório) precisa pular `gerencia_id IS NOT NULL`, senão o evento sem projeto criado
   de 18 a 31/12 viraria "histórico".
7. **A carga da virada (02/01) não muda**: cria evento com projeto e tipo com `exige_projeto = True`.

## Criar

`POST /api/solicitacoes/` e `POST /api/solicitacoes/lote/` (a porta é `create_solicitation` **ou** a capacidade nova;
quem decide é o **tipo de cada evento**):

| Tipo do evento | Capacidade exigida | Sem ela |
|---|---|---|
| leva projeto (todos os de hoje, e a formação) | `create_solicitation` | 403 (no lote, 403 e nada é criado) |
| não leva projeto (`exige_projeto=False`, não formação) | `create_solicitation_without_project` | 403 |

- Sem projeto: `projeto`, `projeto_2` e `projeto_3` **ausentes ou null**; com valor, 400 "Este tipo de evento não leva
  projeto." no campo. Com tipo que leva projeto, o mesmo erro e o mesmo campo de sempre ("Informe o projeto do
  evento."), na mesma semântica de `required`/`allow_null` (os erros de campo seguem juntos; a flag do tipo só relaxa
  o campo no tipo sem projeto, em `SolicitacaoSerializer.to_internal_value`).
- **Setor**: o campo `gerencia` (id), só para tipo sem projeto (com tipo que leva projeto, 400). As opções
  (`opcoes_de_setor`) são as gerências ativas onde o vínculo vigente da pessoa, **EQUIPE incluída** (exceção
  deliberada), tem a capacidade na função. Uma opção vale sozinha; várias exigem a escolha (400 em `gerencia`); setor
  onde ela tem vínculo vigente e a função **não** tem a capacidade é **403** (no lote, 403 e nada é criado); setor
  sem vínculo, encerrado ou inativo, 400; o superusuário escolhe qualquer gerência ativa. A chave
  `lotacoes: [{id, rotulo}]` do `/api/me/` entrega exatamente essas opções (para o superusuário, os vínculos
  dele; a tela dele usa todas as gerências ativas).
- A aprovadora restrita da Superintendência (GERENTE na gerência aprovadora, sem capacidade global) deixa de receber
  400 por "projeto vazio": vale o setor do evento entre os vínculos dela.
- O choque de horário com evento sem projeto, de qualquer lado, **sempre barra** (`services/choque_horario.py`).

## Ver, editar, excluir

O alcance do evento sem projeto é o do setor dele, lido por `q_gerencia_do_evento_in` e `gerencia_do_evento_id` em
`services/solicitacao_scope.py` (e nos filtros de `gerencia_id`/`sector`, resumo do Google, painel e Home):

- **Vê**: quem criou, o global (superusuário, Controle, DAT, quem aprova), a gestora (GERENTE) do setor e a Apoio do
  setor (só o aprovado, com `publish_setor_solicitacao`). A coordenadora de outro setor, e a do mesmo setor que não
  criou, não enxergam: 404.
- **Edita** (o que o código faz, `IsOwnerOrPrivileged`): quem criou, a gestora (GERENTE) do setor, o **DAT** e o
  superusuário. O **Controle não edita** (o pacote dele não tem a capacidade de edição), como no evento com projeto.
  A aprovadora restrita da Superintendência vê o evento do setor `g1` mas só o edita no alcance dela. A Apoio vê e
  não edita. Nunca cruza a fronteira: não ganha projeto, não troca entre tipo que leva e tipo que não leva (400 em
  `tipo_evento`), não troca de setor. O evento sem projeto **não volta para aprovação** ao ser editado. O evento já
  no Google se edita com os limites de sempre (data, município, tipo e modalidade não mudam; [`gcal.spec.md`](./gcal.spec.md), «Editar evento que está no Google»), e quem criou, que é quem publica, envia a mudança pelo Atualizar na agenda ou tira o evento só do Google para mudar um campo travado.
- **Exclui** (`PodeExcluirSolicitacao`, sem formador, sem aprovação a defender): quem edita **mais** o Controle e o
  DAT (`operate_preagenda`) e, no evento que já está no Google, a Apoio do setor. Se o evento está no Google, só
  exclui (dos dois lados, numa ação) quem pode tirá-lo de lá (`can_publish_solicitacao`: Controle, DAT, superusuário,
  a Apoio do setor e quem criou); a gestora que não publica recebe 400 pedindo ao Controle ou ao DAT.

## Google e Pré-agenda

- **Título**: `"{MUNICÍPIO} - {UF} - {Tipo} [{SETOR}]"`, **sem o prefixo "EF -"** (o DFF reconhece a formação pelo
  título). Descrição com `Setor: …` e `Criado por {nome} em {data}`. O ramo só roda com `gerencia_id` preenchida: o
  legado sem projeto mantém "… EF - …".
- **Quem publica**: o Controle e o DAT (`use_gcal`), a **Apoio do setor do evento** (`publish_setor_solicitacao`, que
  só vale no tipo Apoio: trava A7 da tela Funções) e, **só para este evento**, **quem o criou** (decisão do Projeto de
  17/12/2026): autoria (`usuario`) mais a capacidade de criar no setor do evento (`gerencias_com_capacidade`), o 3º
  item de `_publish_tier`. Ela publica por autoria, nunca por `publish_setor_solicitacao`: **a A7 não muda** e o
  evento COM projeto, o legado e o evento sem projeto de outra pessoa (mesmo com a capacidade) seguem fechados. Se ela
  perder a capacidade no setor, perde a publicação. A guarda de objeto (`can_publish_solicitacao`), a lista
  `?publishable=true` e `has_publish_scope` leem o mesmo `_publish_tier`; as 5 ações da agenda
  (`preview-gcal`, `publish`, `resync-gcal`, `cancel-gcal`, `cancelar-na-agenda`) e os 4 endpoints OAuth da própria
  credencial (`start`, `callback`, `status`, `disconnect`) aceitam a capacidade na porta, porque em produção
  (`GCAL_AUTH_MODE=oauth`) publicar exige a credencial Google de quem age. `events`, `calendars` e `select-calendar`
  seguem só `use_gcal`: o calendário de publicação é o da organização. A conta Google de quem cria precisa de escrita
  nesse calendário.
- **O que as telas leem**: a tela Funções marca a capacidade como "mexe na agenda" (`MEXEM_NA_AGENDA`). O JSON do
  evento e as `acoes` de Meus Eventos trazem `pode_publicar` (a guarda de objeto, aprovado e nada que o Publicar
  recuse), e o detalhe do painel do Google traz `gerencia_nome`. A busca `q` de `/api/solicitacoes/`, `/api/me/events/`
  e dos painéis do Google acha o evento pelo rótulo do setor (`q_rotulo_do_setor`).
- **Pré-agenda**: `GET /api/solicitacoes/?flow=SEM_PROJETO` é a 3ª lista (`gerencia IS NOT NULL`); `SUPER` e
  `NAO_SUPER` não mudam e nunca a incluem. `flow` aceita vários separados por vírgula.

## Admin, cargas e rollback

- **Admin do Django** (`SolicitacaoAdminForm`): `Solicitacao.gerencia` é `editable=False`, então o formulário não a vê
  e o Django não confere o CHECK `gerencia IS NULL OR projeto IS NULL`. Por isso o formulário recusa, em campo, o
  `projeto` posto num evento sem projeto e a troca de `tipo_evento` que cruza a fronteira (leva x não leva projeto),
  como a API faz; antes, projeto no evento sem projeto dava IntegrityError (500).
- **Carga da virada e `import_export_contract`** (create-only e `virada`): só leem e escrevem o que tem
  `external_hash`, que o evento sem projeto da tela não tem: ficam intocados e sem erro. O cadastro mestre
  `tipo_evento` reconhece todo tipo como existente; o índice de tipos dos **eventos** da carga
  deixa de fora o tipo que não leva projeto (`tipo_exige_projeto`; a formação leva sempre): a linha da planilha, que
  sempre traz projeto, entra como tipo desconhecido (`would_reject`) em vez de virar evento COM projeto de um tipo
  que a API trata como sem projeto. O importador de eventos pela tela (`eventos_import.py`) está **sem rota** desde o
  #1628 e não consulta o tipo: se a rota voltar, ele precisa da mesma recusa.
- **`conferir_agenda`** (conferência diária, só leitura) compara horário e Event ID, nunca o projeto: o evento sem
  projeto entra na contagem como os outros.
- **Rollback de imagem**: só é neutro enquanto **não existir** evento sem projeto. Com um criado, o código anterior
  (que lê só `projeto.gerencia_id`) não enxerga o setor do evento: a gestora e a Apoio do setor deixam de vê-lo, ele
  cai no legado "sem projeto" nas horas e na ponte e a Pré-agenda não o separa; só quem criou e o global seguem
  vendo. A coluna e o CHECK ficam (a migração não se desfaz). Até alguém ligar a capacidade a uma função e criar um
  tipo sem projeto, nada disso existe.

## Disponibilidade

A Grade mostra a pessoa ocupada (o evento ocupa a agenda como o de qualquer outro tipo) e o motor de conflito
(RD-01..RD-08) vale, mas as **horas** não contam. `POST /api/availability/check-many/` e `GET /api/availability/check/`
aceitam quem só tem a capacidade nova, **só para a própria agenda** (`can_check_availability_for_others` não muda).

## Contrato de nomes (para as telas)

Capacidade e policy `create_solicitation_without_project`; `exige_projeto` em cada item de
`/api/lookup/tipos-evento/`; campo `gerencia` (id) no payload de criação; no JSON do evento, `gerencia`, `gerencia_nome`,
`sem_projeto` e `tipo_evento_exige_projeto` (todos só acrescentam: as chaves de antes seguem); `pode_publicar` no JSON
do evento e nas `acoes` de `/api/me/events/`; `gerencia_nome` no detalhe do painel do Google; `lotacoes` no `/api/me/`;
`flow=SEM_PROJETO` na lista.

## Fora desta entrega

Pessoas do mesmo setor como participantes; evento sem município; setor próprio "Avançando Juntos"; tela de permissão
individual por pessoa (hoje a capacidade vai por função, na tela Funções).
