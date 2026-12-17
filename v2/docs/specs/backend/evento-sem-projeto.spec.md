---
title: Eventos sem projeto (visita comercial e outros)
status: canonical
last_verified: 2026-12-17
sources_of_truth:
  - v2/backend/apps/core/services/evento_sem_projeto.py
  - v2/backend/apps/core/serializers/solicitacao.py
  - v2/backend/apps/core/views_solicitacao.py
  - v2/backend/apps/core/services/solicitacao_scope.py
  - v2/backend/apps/core/services/solicitacao_create.py
  - v2/backend/apps/core/services/gcal/payload.py
  - v2/backend/apps/core/services/horas_formacao.py
  - v2/backend/apps/core/services/ponte_planilha.py
  - v2/backend/apps/core/models/solicitacao.py
  - v2/backend/apps/core/models/organizacao.py
  - v2/backend/apps/core/migrations/0148_evento_sem_projeto.py
  - v2/backend/apps/core/migrations/0149_seed_create_solicitation_without_project_capability.py
  - v2/backend/apps/core/tests/test_evento_sem_projeto_regressao.py
  - v2/backend/apps/core/tests/test_evento_sem_projeto_criar.py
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
   ligada na tela **Funções** por setor e função. Ela nasce por migração (0149) **sem grupo e fora de todo pacote e de
   todo direito de papel**: até alguém ligá-la a uma função, só o superusuário cria. É capacidade de evento
   (`CAPACIDADES_DE_EVENTO`): não é poder administrativo e não trava a lotação. Policy pública de mesmo nome
   (`/api/me/policies/`).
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
- **Setor**: o campo `gerencia` (id), só para tipo sem projeto (com tipo que leva projeto, 400). As opções são os
  vínculos vigentes da pessoa em gerência ativa, **EQUIPE incluída** (exceção deliberada; `opcoes_de_setor`). Uma
  opção vale sozinha; várias exigem a escolha (400 em `gerencia`); fora da lista, 400; o superusuário escolhe qualquer
  gerência ativa. A chave `lotacoes: [{id, rotulo}]` do `/api/me/` entrega os setores onde a pessoa trabalha.
- A aprovadora restrita da Superintendência (GERENTE na gerência aprovadora, sem capacidade global) deixa de receber
  400 por "projeto vazio": vale o setor do evento entre os vínculos dela.
- O choque de horário com evento sem projeto, de qualquer lado, **sempre barra** (`services/choque_horario.py`).

## Ver, editar, excluir

O alcance do evento sem projeto é o do setor dele, lido por `q_gerencia_do_evento_in` e `gerencia_do_evento_id` em
`services/solicitacao_scope.py` (e nos filtros de `gerencia_id`/`sector`, resumo do Google, painel e Home):

- **Vê**: quem criou, o global (superusuário, Controle, DAT, quem aprova), a gestora (GERENTE) do setor e a Apoio do
  setor (só o aprovado, com `publish_setor_solicitacao`). A coordenadora de outro setor, e a do mesmo setor que não
  criou, não enxergam: 404.
- **Edita**: quem criou e a gestora do setor. Nunca cruza a fronteira: não ganha projeto, não troca entre tipo que
  leva e tipo que não leva (400 em `tipo_evento`), não troca de setor. O evento sem projeto **não volta para
  aprovação** ao ser editado.
- **Exclui**: como o `NAO_SUPER` de hoje (`PodeExcluirSolicitacao`, sem formador, sem aprovação a defender).

## Google e Pré-agenda

- **Título**: `"{MUNICÍPIO} - {UF} - {Tipo} [{SETOR}]"`, **sem o prefixo "EF -"** (o DFF reconhece a formação pelo
  título). Descrição com `Setor: …` e `Criado por {nome} em {data}`. O ramo só roda com `gerencia_id` preenchida: o
  legado sem projeto mantém "… EF - …".
- **Quem publica**: o Controle e o DAT (`use_gcal`), e a **Apoio do setor do evento** (`publish_setor_solicitacao`, que
  só vale no tipo Apoio: trava A7 da tela Funções). Quem criou e não é Apoio **não publica o próprio** evento. A guarda
  de objeto e a lista `?publishable=true` leem o setor do evento (`can_publish_solicitacao`, `_publish_tier`).
- **Pré-agenda**: `GET /api/solicitacoes/?flow=SEM_PROJETO` é a 3ª lista (`gerencia IS NOT NULL`); `SUPER` e
  `NAO_SUPER` não mudam e nunca a incluem. `flow` aceita vários separados por vírgula.

## Disponibilidade

A Grade mostra a pessoa ocupada (o evento ocupa a agenda como o de qualquer outro tipo) e o motor de conflito
(RD-01..RD-08) vale, mas as **horas** não contam. `POST /api/availability/check-many/` e `GET /api/availability/check/`
aceitam quem só tem a capacidade nova, **só para a própria agenda** (`can_check_availability_for_others` não muda).

## Contrato de nomes (para as telas)

Capacidade e policy `create_solicitation_without_project`; `exige_projeto` em cada item de
`/api/lookup/tipos-evento/`; campo `gerencia` (id) no payload de criação; no JSON do evento, `gerencia`, `gerencia_nome`,
`sem_projeto` e `tipo_evento_exige_projeto` (todos só acrescentam: as chaves de antes seguem); `lotacoes` no `/api/me/`;
`flow=SEM_PROJETO` na lista.

## Fora desta entrega

Pessoas do mesmo setor como participantes; evento sem município; setor próprio "Avançando Juntos"; tela de permissão
individual por pessoa (hoje a capacidade vai por função, na tela Funções).
