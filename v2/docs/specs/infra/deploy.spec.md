---
title: Deploy & Produção (spec)
status: canonical
last_verified: 2026-11-30
verified_at_commit: 247b74c4cee914c9085019e84780acf2d4905503
sources_of_truth:
  - v2/infra/docker-compose.prod.yml
  - v2/infra/Dockerfile.prod
  - v2/infra/gunicorn.conf.py
  - v2/frontend/Dockerfile.prod
  - v2/frontend/nginx.conf
  - .github/workflows/deploy.yaml
  - .github/workflows/promote.yml
  - .github/workflows/release-notes-producao.yml
  - v2/infra/deployer/README.md
  - v2/infra/scripts/restore_db.sh
  - v2/infra/Makefile
owner: infra
related:
  - ../INDEX_SDD.md
  - ../../OBSERVABILITY.md
  - ../../reports/AUDITORIA_DOCUMENTAL_2026-06-19.md
---

# Deploy & Produção

> **Comparação com a stack viva do Portainer: 2026-06-19.** Naquela data o compose vivo era idêntico ao
> `v2/infra/docker-compose.prod.yml` (só diferiam 2-3 linhas de comentário). **Essa comparação não foi refeita
> desde então** — o que esta spec afirma sobre *o repositório* foi reverificado em 2026-07-24, mas o que ela
> afirma sobre *o Portainer* (em especial a lista de variáveis da `stack.env`) segue sendo o snapshot de junho.
>
> **⚠️ O go-live já aconteceu (2026-07-03).** *Snapshot de 2026-07-24, não refeito:* produção rodava
> `v2026.07.18-94f2765` com **148 usuários ativos** (contagem por grupo: 94 Formador, 42 Coordenador, 9 Gerente,
> 3 DAT, 1 Controle, 1 Superintendência, 1 Assistente Administrativo; Diretoria e Apoio de Coordenação sem membros
> ativos) e **apenas 1 superuser**. Esta spec não afirma a versão de prod: a vigente é a tag promovida mais recente
> (`git tag --sort=-creatordate`, fluxo na seção «Mecanismo de deploy» abaixo). Desde o PR 12
> (`RBAC_FONTE=lotacao`) o grupo é etiqueta e o poder vem da lotação, então a contagem por grupo não mede quem pode
> o quê. Qualquer texto abaixo que trate
> os gaps como "pré-go-live, sem urgência" está obsoleto: eles alcançam dados e pessoas reais. O bus factor de
> **1 superuser** é agravado pelo #1567, que tornou a administração de Grupo×Capability superuser-only.

## Qual arquivo vai para produção

| Artefato | Produção | Observação |
|---|---|---|
| Compose | **`v2/infra/docker-compose.prod.yml`** (standalone) | Usado **sozinho** (`-f docker-compose.prod.yml`), **não** mergeia o `docker-compose.yml` base — ver `Makefile` `PROD_COMPOSE`. |
| Imagem backend | **`v2/infra/Dockerfile.prod`** → `norjosamatheus/aprender-backend:${IMAGE_TAG}` | `deploy.yaml` |
| Imagem frontend | **`v2/frontend/Dockerfile.prod`** → `norjosamatheus/aprender-frontend:${IMAGE_TAG}` | `deploy.yaml` |
| Env | `stack.env` no Portainer (`APP_ENV_FILE`) | **não** é o `.env.production` do repo (que é template) |

**NÃO vão para produção:** `docker-compose.yml` (base; dev+staging), `docker-compose.override.yml` (dev,
auto-load), `docker-compose.staging-gate.yml` (gate), `docker-compose.observability.yml` (local, gitignored),
`Dockerfile.dev`, `v2/frontend/Dockerfile`.

## Mecanismo de deploy — PULL-BASED ([ADR-018](../../../../docs/architecture/project-decisions/ADR-018-pull-based-deploy.md))

> **Mudou em 2026-07-09/10.** O modelo antigo (o CI fazia `PUT` no `:9443` **público**) foi desligado no
> cutover (#1515) e o job `deploy` foi **deletado** na Fase 4 (#1516). O texto abaixo é o fluxo atual.

**Merge na `main` NÃO deploya.** Ele dispara `deploy.yaml` (hoje *"Build, sign and release"*), que faz
build → scan (Trivy) → smoke das imagens (action `smoke-producao`; se falhar, a tag não nasce) → push no Docker Hub → **assina** as imagens (cosign keyless + provenance SLSA) → cria a tag
imutável `vYYYY.MM.DD-<sha7>` e o GitHub Release (criado com `--latest=false`: build não é produção). Fim.
Merge só de docs ou de instruções de agente (`**/*.md`, `docs/`, `v2/docs/`, `.claude/`, `.agents/`,
`mkdocs.yml`) não dispara o `deploy.yaml` nem a CI noturna (`paths-ignore`, a mesma lista nos dois; Plano 25):
não há tag nova, e a anterior continua a promovível.

Produção muda em **dois passos deliberados**:

1. **`promote.yml`** (`workflow_dispatch`, gated no GitHub Environment `production` com *required reviewer*):
   **exige** que o commit da release tenha execução verde da CI noturna (`ci-noturna.yml`: Vitest completo com a
   junção, checklist, backend completo com o piso de 85% e o mapa do testmon; dispensado só para release que já esteve em produção, por repromoção ou rollback — para um commit
   que a noturna ainda não viu, como um que acabou de entrar, espere a execução que o merge dispara, ~1 h, ou rode `gh workflow run ci-noturna.yml --ref <tag>`), resolve tag→digest,
   **exige** que as imagens estejam assinadas, monta o `production.json` (release, digests,
   `sequence` monotônica, `expires_at`) e o **assina** (`cosign sign-blob`, identidade OIDC do próprio workflow).
   Publica no branch protegido **`deploy-pointer`**. Em seguida, `release-notes-producao.yml` (`workflow_run`)
   escreve na Release promovida o que entrou desde a promoção anterior e a marca **Latest** — o selo
   *Latest* do GitHub é a release promovida mais recente (não confirma que o agente já aplicou).
2. **Agente `aprender-deployer` na VM01** (systemd, ~60s): lê o ponteiro *tokenless* por `raw.githubusercontent.com`,
   verifica a assinatura contra um trusted-root **pinado offline**, verifica as duas imagens **por digest**
   (`cosign verify`), e entrega ao `aprender-applier` (o único que detém o token do Portainer). O applier
   re-verifica tudo dos bytes, confere anti-rollback (**selo** monotônico), confere **drift do compose**, exige
   **backup de DB fresco**, faz o `PUT` em **`127.0.0.1:9443`** com o compose que ele mesmo detém, confirma em
   `localhost` (`/api/readyz/` + `/api/version/`) e só então **sela** a sequence. Cada degrau é **fail-closed**.

Consequências que mudam o modelo mental antigo:

- **O corpo do compose É enviado** no PUT do applier — mas é o `trust/compose.pinned.yml`, imutável na VM, nunca
  um texto vindo da rede. Alterar o compose continua exigindo edição **manual** no Editor do Portainer, seguida de
  re-captura do pinado (senão o `compose_check_drift` recusa o deploy).
- As imagens são fixadas **por digest** (`repo:${IMAGE_TAG}@${DIGEST:?}`), não por tag.
- A confirmação é feita **de dentro da VM**, o que a torna imune ao *false-red* do `:9443` (o `PUT` chega, prod
  atualiza, mas a resposta não volta pelo firewall).

> **Risco de drift:** `docker-compose.prod.yml` no repo é a *intenção*; a verdade é o Editor do Portainer — e o
> `trust/compose.pinned.yml` na VM é o que o agente reenvia. Divergência entre o pinado e o vivo **bloqueia** o
> deploy (`REFUSE compose_drift`), o que é o comportamento desejado.

**Depreciado (issue #814):** os workflows `.github/workflows/release.yaml` e
`.github/workflows/dockerhub-rebuild.yml` foram **removidos** — o `deploy.yaml` é o único pipeline de deploy.
As variáveis `STAGING_DEPLOY_COMMAND` e `PRODUCTION_DEPLOY_COMMAND` ficaram **obsoletas** e não são mais usadas
pelo pipeline canônico (ver `DEPLOY_CHECKLIST.md` §7).

## Produção vs Local

> Coluna "Produção": o que vem do **repositório** (compose, workflows) foi reverificado em **2026-07-24**; o que
> vem do **Portainer** (valores de `stack.env`) é o snapshot de **2026-06-19** e está marcado como tal.

| Componente | Produção | Local/dev |
|---|---|---|
| Stack | **6 serviços**: `migrate` (one-shot), `web`, `redis`, `worker`, `beat`, `frontend` (serviços no `docker-compose.prod.yml`) | idem + override de dev |
| Observabilidade (Prometheus/Grafana) | **NÃO roda** | opcional via `make up-obs` (compose gitignored) |
| `/metrics` (django-prometheus) | exposto, **gated** (staff/IP interno, SEC-RECON-02) | exposto |
| Sentry | **DESLIGADO** — `SENTRY_DSN` ausente no stack.env | off (salvo se setar DSN) |
| Backup Celery | mount `/backups` **corrigido no compose** (#1455); **execução real em prod NÃO verificada** — ver abaixo | grava em `backup_data:/backups` (base) |
| Redis auth | **ATIVO** — `REDIS_PASSWORD` preenchido; isolado em `backend-internal` sem porta no host | conforme `.env` |
| Migrations | **automáticas no deploy** — serviço one-shot `migrate` roda `python manage.py migrate --noinput`; web/worker/beat aguardam via `depends_on: service_completed_successfully` (serviço `migrate` + `depends_on` de web/worker/beat no `docker-compose.prod.yml`; add. #1495 2026-07-02; corrigido nesta spec 2026-07-17) | via `make up` |
| Guards de prod | **OK** — `ALLOWED_HOSTS`, `CSRF_TRUSTED_ORIGINS`, `SECRET_KEY`, `SECURE_SSL_REDIRECT`, `DB_SSLMODE` setados | guards não se aplicam |
| GCal | **configurado** (`GCAL_*` completos) | conforme `.env` |
| dev_tools (CP-08) | **off** — `INCLUDE_DEV_TOOLS` ausente → default `false` | on em dev |

### Backup: o que foi corrigido e o que continua em aberto

**Corrigido no compose (#1455).** O serviço `worker` tem hoje o bind-mount gravável
`- /var/backups/aprender:/backups` (serviço `worker` no `docker-compose.prod.yml`), apesar do
`read_only: true` do root FS. A task Celery `backup.perform_database_backup` roda **no
`worker`** (não no `beat`, que só a agenda) e chama `backup_db.sh`, que grava
`backup_full_*.sql.gz.age` em `/backups`. `BACKUP_AGE_RECIPIENT` está fixado no
`environment:` do worker (no `docker-compose.prod.yml`), e não na `stack.env`, para sobreviver
à recriação da stack. O `beat` **não** tem volume algum (serviço `beat` no `docker-compose.prod.yml`) —
correto, pois não escreve dumps.

**Não verificado — exige olhar produção.** Que o mount exista no compose **não prova** que o
backup rode. Continuam sem confirmação: (a) o `beat` está de fato agendando a task; (b)
existe artefato recente em `/var/backups/aprender` na VM01; (c) o diretório do host foi
criado com dono/permissão corretos (0755, UID do `appuser`), pré-requisito documentado no
próprio compose. Precedente: **#1537**, backup que nunca rodou. Para confirmar seria preciso
SSH na VM01 e `ls -la /var/backups/aprender` + `journalctl`/logs do worker.

**Restore corrigido; falta o drill real (#1646).** `M26-01` (#1611, `815b1afc`) e `M26-02`
(#1645, `e4c2d22b`/#1793) estão **fechados**: `restore_db.sh` agora é ciente do formato
(decifra `.age` com `age -d` **antes** do `gzip -t`, com `set -o pipefail` local), roda o
restore com `psql -v ON_ERROR_STOP=1` + piso de contagem de tabelas, e faz dump de segurança
antes do `DROP`. Cobertura `.bats` criada (`restore_db.bats`, 7 casos). O que **permanece
aberto** no épico **#1662** é `M26-03` (#1646): a suite exercita o script, mas nenhum
round-trip cifrado real (`.age` restaurado num banco de verdade) ocorreu — detalhe em
[`backup-dr.spec.md`](../backend/backup-dr.spec.md).

**Complementar, fora desta stack:** o cron na **VM02** (#376, WAL archiving) — não
verificável pelo Portainer/repo (exige SSH na VM02).

## Topologia do Redis: container na VM01 (decisão 2026-06-19)

**Realidade:** o Redis roda como **container na VM01** (serviço `redis` no `docker-compose.prod.yml`, rede
`backend-internal`), **não** numa VM03 dedicada. O app conecta via `REDIS_HOST` (default `redis` → o container);
cache (`/0`), Celery broker (`/1`) e sessões (`SESSION_ENGINE=cache`) usam esse Redis.

**Decisão: manter na VM01.** Latência localhost (<1ms — sessão bate no Redis a cada request autenticado), seguro
(senha + `backend-internal` sem porta no host), cabe nos recursos (2g de 16g). O downside (restart da VM01 =
re-login + perda de tasks Celery em voo) é irrelevante pré-go-live e aceitável no volume previsto.
Desde o DEF-32 (19/11/2026) a perda não vale mais para publicar e cancelar no Google
(`task_publish_solicitacao_to_gcal` e `task_cancel_solicitacao_from_gcal`, com `acks_late` e
`reject_on_worker_lost`; desde o CON-08 B também `task_cancelar_na_agenda`): a tarefa interrompida volta sozinha à fila, na hora se só o processo do worker morre e
em até 1 hora (o `visibility_timeout` do Redis) se o servidor inteiro é derrubado. A segunda entrega não regrava
o que já foi gravado; se o processo morreu entre a escrita no Google e o commit, ela escreve de novo no mesmo
evento (sem duplicar; com `GCAL_SEND_UPDATES` diferente de `none`, o e-mail pode se repetir). Na troca de versão,
vale para as promoções a partir de uma versão que já tem o DEF-32. Na primeira (a que o leva), o worker parado é
o antigo, sem `acks_late`, e a tarefa em voo se perde como antes. Os limites (banco fora além das repetições,
cerca de 35 min desde o DEF-32 PR 2; trava presa numa queda dura da VM01) e a receita para linha parada em `PENDING` estão em
[`gcal.spec.md`](../backend/gcal.spec.md) («Pedido de operação no Google»); as outras tarefas seguem como antes.
**Rejeitado:** Redis grátis externo (latência por-request + rate-limit de free tier para sessão/cache/broker).
VM03 dedicada só se **HA** virar requisito.

**Promoção que cruza o DEF-32** (a primeira, que o leva; a volta para uma tag anterior a ele; o reavanço depois
da volta). Na primeira, a tarefa em voo no worker antigo se perde e a linha fica `PENDING`. Na volta e no reavanço, a mensagem nova, com `pedido`, num worker antigo dá `TypeError` e a linha fica
`PENDING`; a mensagem antiga, sem `pedido`, num worker novo dá `SKIP` sem gravar se a linha já teve pedido, e a
linha também fica `PENDING`. Antes de promover: no Redis do broker (DB 1), `LLEN celery` e `ZCARD unacked_index`
em zero (só as contagens, sem imprimir o conteúdo) e nenhuma `Solicitacao` com `gcal_status=PENDING`. Depois da
troca: listar as linhas em `PENDING` por idade (`gcal_last_sync_at`) e resolver cada uma pela regra «Linha parada
em `PENDING`» de [`gcal.spec.md`](../backend/gcal.spec.md) («Pedido de operação no Google»), com a consulta de
[`GUIDE_GCAL.md`](../../GUIDE_GCAL.md) («Evento parado em *Publicando…*»). A regra tem exceções e um ramo para
evento passado; não decidir por resumo. O `stop_grace_period` do worker fica como ajuste manual pendente do dono: com ele, quase toda promoção
vira desligamento educado, em que a tarefa termina antes de o worker parar; sem ele, a tarefa interrompida pela promoção só volta depois de até 1 hora (na primeira promoção do DEF-32, não volta).

**Promoção que cruza o DEF-32 PR 2** (nova tentativa com o OAuth do operador, #2051). A nova tentativa passa a
escrever sozinha no calendário da organização, até uns 10 min depois do clique, com a conta de quem publicou, mas só
para criar evento novo (linha sem `external_event_id` e `asv2{id}` que não existe no Google); em qualquer outro caso
ela só marca `ERROR` e a pessoa publica pela tela. A reexecução automática do publicar por banco fora (até ~35 min)
segue a mesma regra: nenhuma repetição automática escreve num evento que já está no Google. Com
`invalid_grant` ela apaga a credencial e grava `GOOGLE_DISCONNECT`, como o publicar. A mensagem da nova tentativa
enfileirada pela versão anterior (sem o operador) num worker novo marca `ERROR` ("Publicação sem operador
identificado") e não chama o Google; na volta para uma tag anterior, a mensagem nova (com `operator_user_id`) dá
`TypeError` no worker antigo e a linha fica em `ERROR`, sem escrita no Google. Antes de promover, além das
contagens da fila acima: quantas linhas estão em `ERROR` com o texto do disjuntor ("O Google Agenda falhou várias
vezes seguidas") e sem `external_event_id`, que são as que têm nova tentativa que pode escrever no Google. Depois: contar `GCAL_RETRY_SUCCESS` e
`PUBLISH_GCAL_ERROR` com `details.operation = retry` (só contagens). Leitura em `TaskResult` com estado `STARTED`
deixa de valer para publicar, cancelar e cancelar na agenda, que não o gravam mais.

**Configuração do Google conferida no `migrate`** (system check `checar_google_agenda`, DEF-32 PR 2). O serviço
`migrate` roda os checks do Django antes de migrar: `GCAL_AUTH_MODE` ou `GCAL_CLIENT` com valor inválido (erro de
digitação, maiúscula, vazio), `oauth` com `google` sem as variáveis do OAuth (em produção, também sem
`GCAL_ENCRYPTION_KEY`) e `google` com `service_account` sem credencial são erro: o `migrate` sai com falha e o web,
o worker e o beat não sobem até o Environment da stack ser corrigido. `oauth` com `fake` é só aviso no log do
`migrate`, e não é modo seguro: o `GCAL_CLIENT` só barra o pedido sem `apply_blocked` no Publicar e nos lotes. A
Pré-agenda manda `apply_blocked=true` nos lotes de reaplicar e de reenviar, então eles escrevem no calendário real,
como qualquer pedido com `apply_blocked`, o Reenviar de uma linha, Tirar do Google, Excluir e Cancelar na agenda,
sempre com a conta de quem age. Regras em [`gcal.spec.md`](../backend/gcal.spec.md) («Modo de cliente vs modo de auth»).

**Volta para uma tag anterior ao CON-08 B** (migração 0139, `cancelado_na_agenda`). A versão antiga não conhece a
marca: a linha cancelada na agenda volta a ser publicável, reenviável, tirável do Google e editável, e qualquer
dessas ações tira o `(CANCELADO) ` do título (ou o evento da agenda). A coluna fica no banco (`DEFAULT false`),
então a versão antiga sobe, mas não a lê. Antes de voltar: as mesmas contagens da fila acima em zero e nenhuma
linha `PENDING` (a mensagem de `task_cancelar_na_agenda` não existe na versão antiga). Enquanto durar a volta,
as linhas com `cancelado_na_agenda=True` não se publicam, reenviam, reaplicam, tiram do Google nem editam, até
o reavanço. Para listá-las antes de promover: `Solicitacao.objects.filter(cancelado_na_agenda=True)
.values_list("id", "gcal_status")` no shell (só ids e estado, sem título).

**Chave do CON-08 B: `CON08_CANCELAR_NA_AGENDA`** (padrão `0`, desligada; `settings.py`). É o rollback sem trocar
de versão. Desligada, a produção faz o que fazia antes do #2255: o Excluir de evento de formação tira o evento do
Google, e a tela não oferece "Cancelar evento". A ação `cancelar-na-agenda` recusa com 409
`cancelar_na_agenda_desligado`. Se uma mensagem de `task_cancelar_na_agenda` ainda estiver na fila, ela não escreve
no Google: a linha vai para `ERROR`, com aviso, e a marca do pedido sai. A marca fica quando a linha já tinha um
Cancelar anterior: confirmado (`cancelamento_confirmado`), que falhou ou sem desfecho (`cancelar_anterior_registrado`),
porque o "(CANCELADO)" está ou pode estar no Google. Ligada (`1`), vale o CON-08 B inteiro
([`gcal.spec.md`](../backend/gcal.spec.md)).

Algumas mudanças do #2255 ficam nos dois estados, porque não dependem do Cancelar evento: a Pré-agenda oferece o
"Remover do Google Agenda" também na linha `ERROR` com id (antes, só em `PUBLISHED`; o servidor já aceitava esse
`cancel-gcal`), e o ícone ganhou o `title` "Remover do Google Agenda"; o motivo de Minhas Solicitações manda pedir
ao Controle, na Pré-agenda, a saída dessa linha; e a exportação CSV do painel do GCal ganhou, no fim, a coluna
`cancelado_na_agenda` (`sim`/`não`) em toda linha, o que muda o formato do arquivo para quem o consome.

Nos dois estados, a linha já marcada (`cancelado_na_agenda=True`) continua protegida. Ela não se publica, não se
reenvia e não se edita. Se o Cancelar dela terminou no Google, ela também não se tira de lá, e o Excluir continua
no caminho da marca, sem apagar do Google: o título lá já tem "(CANCELADO)", e o Excluir só escreve de novo (o
PATCH que põe a marca) se alguém a tirou do título direto no Google. Por isso, desligar a chave não exige limpar
marcas.

A exceção é a linha marcada em `ERROR` sem Cancelar confirmado (o Cancelar falhou antes do Google, ou a tarefa
desligada manteve a marca de um Cancelar anterior sem desfecho). Com a chave desligada, ela sai como antes do
CON-08 B: o Excluir tira o evento do Google, sem pôr a marca, e o Tirar só do Google a aceita e tira a marca junto
com o evento. Com a chave desligada, só a linha cujo Cancelar terminou segue a marca. A lista diz qual é qual:
`exclui_marcando_cancelado` é a decisão do servidor (`excluir_marca_cancelado`), e a tela oferece o Tirar só onde
ela é falsa.

- **Ligar ou desligar.** No Portainer, abra a stack e, em *Environment variables* (a `stack.env`), crie ou mude
  `CON08_CANCELAR_NA_AGENDA` para `1` ou `0`. Depois, *Update the stack* sem *re-pull*. O `web` e o `worker`
  leem a variável só na subida e precisam ser recriados juntos: com só um deles recriado, a tela e a tarefa
  discordam. Não edite o compose: os serviços de backend já carregam a `stack.env` pelo `env_file`. Variável
  ausente ou vazia vale `0`.
- **Conferir.** Em Publicar na agenda, um evento de formação publicado mostra "Cancelar evento" só com a chave
  ligada. Pela API, a lista `GET /api/solicitacoes/` traz `cancelar_na_agenda_ligado: true` em toda linha só com a
  chave ligada.
- **Antes de desligar** com Cancelar em andamento, liste as linhas marcadas fora de `PUBLISHED`:
  `Solicitacao.objects.filter(cancelado_na_agenda=True).exclude(gcal_status="PUBLISHED").values_list("id",
  "gcal_status")`. As `PENDING` terminam em `ERROR` quando a tarefa rodar, sem nada ir ao Google; as `ERROR` já
  estão lá. Depois de desligar, cada uma cai num de dois casos:
  - **Perdeu a marca** (era o primeiro Cancelar dela): é uma linha comum, que sai pelo Tirar só do Google ou pelo
    Excluir, os dois tirando o evento do Google.
  - **Manteve a marca:** com Cancelar confirmado, sai só pelo Excluir, que não apaga do Google (o título lá já tem
    "(CANCELADO)"), ou religando a chave. Sem Cancelar confirmado, sai pelo Tirar só do Google ou pelo Excluir,
    que tiram o evento do Google sem pôr a marca.

  A tela mostra o caso de cada linha: o Tirar só do Google (o Remover, na Pré-agenda) aparece só onde o servidor o
  aceita. Quem quiser o "(CANCELADO)" numa linha sem Cancelar confirmado refaz o Cancelar antes de desligar.

**Limites conhecidos (ligar e depois desligar).** Só aparecem quando a chave já foi ligada e há, na hora da troca,
linha marcada fora de `PUBLISHED` ou tarefa na fila. Até 24/11/2026 a chave nunca foi ligada em produção, e
nenhuma linha estava marcada. O comportamento ficou assim por corte de escopo (revisão da chave, 24/11/2026):

- A tarefa da fila que roda com a chave desligada conta como Cancelar anterior também o pedido que terminou sem
  escrever no Google (o `PUBLISH_GCAL_ERROR` com `cancelado_na_agenda_desfeito`, inclusive o da própria tarefa
  desligada, quando a chave foi ligada e desligada duas vezes). A linha fica marcada em `ERROR`, sem "(CANCELADO)"
  no título lá, e só sai pelo Tirar só do Google ou pelo Excluir, que apagam o evento do Google.
- Na linha marcada sem Cancelar confirmado, com a chave desligada, a edição e Minhas Solicitações dizem que o
  evento "foi cancelado na agenda" e não se publica de novo, e a recusa do Publicar e do Reenviar diz que ele fica
  no Google com "(CANCELADO)". O título lá não tem a marca, e depois do Tirar a linha volta a ser editável e
  publicável.
- O Tirar só do Google nessa linha aparece como "Cancelando…" enquanto está em `PENDING` e, se falha, como "Erro
  ao cancelar" (a etiqueta é a da marca, e não a da remoção).
- O Tirar só do Google pedido com a chave desligada que roda depois de ela voltar a ligar ainda apaga do Google o
  evento da linha marcada e tira a marca: a tarefa não confere a chave de novo. Só importa se o título lá tinha
  ganhado o "(CANCELADO)" (o PATCH chegou e a resposta se perdeu).

Procedimento seguro: trocar a chave, nos dois sentidos, só com a fila vazia (nenhuma `Solicitacao` em `PENDING`).
Antes de desligar, ainda com ela ligada, rodar a consulta de **Antes de desligar** e resolver cada linha: refazer o
Cancelar até ela voltar a `PUBLISHED` (cancelada) ou perder a marca (Event ID adotado não achado), ou excluí-la.
Com a lista vazia, nenhum dos casos acima acontece.

**Docs de topologia reconciliados (Fase 2 concluída):** `v2/infra/ENVIRONMENTS.md`, `v2/infra/README.md` e
`.claude/CLAUDE.md` (tabela prod) descrevem o Redis como **container interno na VM01** (serviço `redis`),
alinhados ao compose — não mais como "VM03_Red" dedicada.
Vestigial restante (não montado; o container usa `--requirepass` inline): `v2/infra/redis/redis.conf`.
O script `setup_vm03.sh` + a config `configs/vm03/redis.conf` da topologia VM03 morta foram **removidos**
(auditoria de guias, Fase 2b). **VM03 provavelmente está ociosa** (nota de inventário/custo).

## Variáveis de ambiente em produção (stack.env)

Presentes (valores no Portainer; secrets marcados `[s]`): `DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`[s],
`DB_PORT`, `DB_SSLMODE`, `DATABASE_URL`[s], `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`[s], `REDIS_URL`[s],
`SECRET_KEY`[s], `DEBUG`, `ALLOWED_HOSTS`, `ENVIRONMENT`, `CSRF_TRUSTED_ORIGINS`, `SECURE_SSL_REDIRECT`,
`VITE_API_URL`, `FRONTEND_URL`, `DOCKER_HUB_TOKEN`[s], `GCAL_CLIENT`, `GCAL_AUTH_MODE`, `GCAL_CALENDAR_ID`, `GCAL_OAUTH_CALENDAR_ID`,
`GCAL_OAUTH_CLIENT_ID`, `GCAL_OAUTH_CLIENT_SECRET`[s], `GCAL_OAUTH_REDIRECT_URI`, `GCAL_ENCRYPTION_KEY`[s],
`GCAL_ALLOWED_DOMAIN`, `BACKUP_AGE_RECIPIENT`, `IMAGE_TAG`.

**Opcional, só durante uma troca de chave:** `GCAL_ENCRYPTION_KEY_FALLBACKS`[s] (chaves antigas que só decifram;
passo a passo na seção 8 do `GUIDE_GCAL.md`, FER-59). Fica ausente fora da troca, de uma troca desistida ou da
restauração de um backup anterior a ela; nesses casos só sai quando o `rotate_gcal_encryption_key` mandar.

**Ausentes (significativo):** `SENTRY_DSN` (→ Sentry off), `BACKUP_DIR` (→ default `/backups`, que hoje **é**
gravável no `worker` graças ao bind-mount do #1455), `INCLUDE_DEV_TOOLS`/`INCLUDE_ETL` (→ defaults off, correto),
`CON08_CANCELAR_NA_AGENDA` (→ `0`, o CON-08 B desligado; a chave e como ligá-la estão acima, depois da volta para
antes do CON-08 B).

> **Snapshot datado (2026-06-19), não reverificado.** Esta lista veio de uma leitura das *Environment variables*
> no Portainer em 2026-06-19 e **não** foi reconferida desde então. A auditoria M00–M28 tem 18 achados cuja
> severidade depende do conteúdo real dos envs hoje (fato **F5**, o único ainda capaz de promover algo a P0 — ex.:
> `DEBUG=True`). Trate como histórico até um novo export read-only. Um item específico a revisar:
> `DOCKER_HUB_TOKEN` aparece nesta lista e, via `env_file`, alcançaria o ambiente de processo dos quatro serviços
> de backend; seu consumidor legítimo (o job `deploy` do `deploy.yaml`) **foi removido** na Fase 4 do ADR-018, e o
> token já existe como *secret do repositório* no GitHub, que é o lugar correto. Achado `M27-15`, **não
> verificado** — exige acesso ao Portainer.

> **Redundância a revisar (não-bug):** coexistem `DATABASE_URL` e `DB_*`, e `REDIS_URL` e `REDIS_*`. Conferir qual
> o `config/settings.py` realmente consome para não haver duas fontes divergentes.

## Como re-verificar (read-only)

1. Portainer → Stacks → stack de prod → **Editor** (compose vivo) e **Environment variables** (valores reais).
2. (Opcional) VM01 via SSH: `docker ps`, `docker inspect <svc>` (mounts/read_only/env). **Nunca** reiniciar
   Docker/containers (Kaspersky/KESL derruba o site).

## Borda HTTP: Nginx Proxy Manager → nginx do `frontend` → gunicorn

Cadeia de produção: navegador → **Nginx Proxy Manager (NPM)**, que termina o TLS → nginx do container
`frontend` ([`v2/frontend/nginx.conf`](../../../frontend/nginx.conf)) → gunicorn (`web:8000`).

**NPM (fora do repositório; lido em produção pelo Portainer em 2026-10-02, só leitura):** um único proxy host
apontando para `http://aprender_prod-frontend-1:80` pela rede Docker; HTTP/2, TLS 1.2/1.3, redireciona HTTP para
HTTPS; repassa `X-Real-IP` e `X-Forwarded-For` com o endereço do cliente; `client_max_body_size 2000m`;
`proxy_read_timeout 90s` (corta antes dos 120 s do gunicorn); imagem em `latest`, sem versão fixa.

**nginx do `frontend` (versionado):**

| Item | Valor | Por quê |
|---|---|---|
| Buscadores | `X-Robots-Tag: noindex, nofollow, noarchive` em `security-headers.conf` e o mesmo no `<meta name="robots">` do `index.html` (22/12/2026) | Sistema interno: não aparece no Google. O `robots.txt` segue com `Allow: /` de propósito: bloqueado, o buscador não lê o `noindex` |
| IP do cliente | `real_ip_header X-Real-IP` + `set_real_ip_from` 172.16.0.0/12, 10.0.0.0/8, 192.168.0.0/16 + `real_ip_recursive on` | Quem conecta é sempre o NPM; sem isto o `limit_req` era um balde único para todos. O cabeçalho só vale quando a conexão vem de faixa privada (rede Docker). |
| Limite de taxa em `/api/` | `limit_req` 30 r/s por cliente, `burst=60 nodelay`, resposta **429** (`limit_req_status`) | Válvula antes do Django; o limite por pessoa é o throttle do DRF ([API_REFERENCE](../../API_REFERENCE.md), Rate Limiting). |
| Limite de taxa no admin | `location = /admin/login/`: zona própria `admin`, 30 r/min por cliente, `burst=10 nodelay`, resposta **429**. O resto de `/admin/` usa a zona `api` (30 r/s, `burst=60`), a mesma da API | Cada POST em `/admin/login/` roda um PBKDF2: segura força bruta e esgotamento dos workers sem travar a navegação e o autocomplete do admin. Os estáticos do admin vão por `/static/`, sem limite. O bloqueio por conta é o mesmo da API (`views_auth.conta_bloqueada` + receptor de `user_login_failed`). |
| Upload | `client_max_body_size 11m` | O Django aceita planilha de 10 MB (`upload_validators.py`); com o padrão de 1 MB a de 5 MB recebia 413 do nginx. |
| Access log | `log_format sem_query` no `server`: método, `$caminho_sem_query` (o `$request_uri` sem a query, por um `map`; o `$uri` vira `/index.html` nas rotas da SPA) e protocolo, sem `$request` (query) e sem referer. O gunicorn (`v2/infra/gunicorn.conf.py`) faz o mesmo: `%(m)s %(U)s %(H)s` no lugar de `%(r)s`, sem `%(f)s` | S5: o login é o CPF e quem administra cadastros busca por `?q=<cpf>`. Esses logs não passam pelo `PIIRedactionFilter` do Django. O log do NPM é à parte e não está no repositório. |
| Rotas | `location ^~` em `/api/`, `/admin/`, `/static/`, `/assets/` | O prefixo ganha das locations por regex: a regra de imagens capturava `/static/admin/img/*.svg` (ícones do admin em 404). O bloqueio de `.map` é repetido dentro de `/assets/`. |

**`NUM_PROXIES=2` continua certo.** Com o IP real restaurado, o nginx do frontend passa a anexar o endereço do
**cliente** (não o do NPM) ao `X-Forwarded-For`: a cadeia que chega ao Django muda de `cliente, NPM` para
`cliente, cliente`. O DRF e `apps.core.utils.net.get_client_ip` leem a 2ª entrada a partir da direita, que é o
cliente nos dois casos; uma entrada forjada à esquerda continua ignorada. Mudar a quantidade de proxies (CDN,
segundo proxy) ou o que o NPM repassa exige rever `NUM_PROXIES` **e** o `set_real_ip_from`.

**Proxy confiável (F7 do scan de segurança, 16/10/2026).** O `X-Forwarded-For` só vale quando quem conecta no
gunicorn (`REMOTE_ADDR`) está em `TRUSTED_PROXY_NETWORKS` (env, lista de CIDRs separada por vírgula; padrão
`127.0.0.0/8,::1/128,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16`, as faixas do `set_real_ip_from` do nginx do frontend,
que conecta pela rede Docker); senão vale o `REMOTE_ADDR`. Com menos de `NUM_PROXIES` entradas vale a mais à
esquerda, como no `get_ident` do DRF: com 1 entrada (o NPM mandou só o `X-Real-IP`) é a que o nginx anexou, o
cliente; devolver o `REMOTE_ADDR` juntaria todo mundo no IP do container do nginx (throttle e bloqueio num balde). O
`ForwardedForConfiavelMiddleware` (primeiro do `MIDDLEWARE`) aplica a mesma regra ao `request.META`, para o throttle
do DRF (`get_ident`) ver o mesmo IP que o bloqueio de login, a auditoria e os portões de `/metrics` e
`/healthz/detailed/`. A cadeia NPM → nginx → gunicorn não muda: o par é o nginx (rede Docker) e o cabeçalho chega
com 2 entradas. Limite: se o acesso direto à porta publicada passar pelo `docker-proxy` (o par vira o gateway da
rede, faixa privada), o cabeçalho volta a ser aceito; por isso o bind em `127.0.0.1` do #1660 abaixo continua
pendente de infra.

Como conferir (sem tocar em produção): `docker run --rm -v <nginx.conf>:/etc/nginx/conf.d/default.conf:ro -v
<security-headers.conf>:/etc/nginx/security-headers.conf:ro nginx:alpine nginx -t`.

## Worker de gunicorn travado e o vigia de threads (incidente de 09/12/2026)

**O que aconteceu.** Em produção (`v2026.12.09-6f35e51`), 1 dos 4 workers do gunicorn (gthread, 2 threads) ficou mudo por
cerca de 20 min: aceitava conexões (96 em `CLOSE_WAIT`) e não respondia a nenhuma, sem erro no log. Os pedidos que caíam nele
ficavam em "Carregando…" até o nginx desistir (499); os que caíam nos outros 3 respondiam em ~0,03 s. O teste de saúde do
contêiner (`curl` em `/api/readyz/`) caiu em worker bom e seguiu `healthy`. Banco, Redis, memória e CPU estavam normais.

**Por quê.** O `timeout` do gunicorn não vigia as threads do worker gthread: quem bate o "coração" é a thread principal, que
segue viva. Duas conexões que mandam só metade do pedido (ou uma chamada presa) prendem as 2 threads para sempre. A
reprodução está em [`test_gunicorn_vigia.py`](../../../backend/apps/core/tests/test_gunicorn_vigia.py). Quem segurou as
conexões em produção não foi provado; a porta 8000 do `web` é publicada em `0.0.0.0` (#1660, `ports:` do serviço `web` no `docker-compose.prod.yml`) e o
log mostrou conexões vazias de IPs públicos nas horas anteriores.

**O vigia** ([`v2/infra/gunicorn.conf.py`](../../../infra/gunicorn.conf.py), `VigiaDeThreads`) mede há quanto tempo cada
thread está lendo ou atendendo um pedido: cabeçalho que não chega em 10 s fecha a conexão; pedido além de 120 s (o `proxy_read_timeout`
do `/api/` no nginx do frontend; o NPM já cortou aos 90 s) fecha a conexão e registra a pilha de todas as threads; se, 10 s depois, a
thread continua presa, registra a pilha e encerra o worker (`exited with code 70`; o master cria outro). Os prazos são as
variáveis `GUNICORN_VIGIA_CABECALHO`, `GUNICORN_VIGIA_PEDIDO`, `GUNICORN_VIGIA_CARENCIA` e `GUNICORN_VIGIA_INTERVALO`.

**Como investigar.**
- O access log traz `pid=<N>` no fim: mostra qual worker atendeu. Procure `VIGIA` e `exited with code 70` no log do `web`.
- `docker exec <web> kill -USR2 <pid do worker>` imprime as pilhas de todas as threads no log, sem derrubar nada.
- **O log do contêiner some na próxima promoção:** copie o trecho (as pilhas incluídas) logo depois de uma ocorrência.
- **Healthcheck** ([`healthcheck_web.py`](../../../infra/scripts/healthcheck_web.py)): 16 conexões novas em `/api/readyz/` a cada 30 s
  (cada uma pode cair em um worker diferente), prazo de 3 s por tentativa; um worker mudo reprova e o `docker inspect` diz qual
  tentativa falhou. Antes era um `curl` só, que caía em worker bom e deixou o contêiner `healthy` por ~20 min. O `compose` vale
  para a stack depois que o dono o adotar no Portainer e recapturar o `trust/compose.pinned.yml`; até lá o healthcheck antigo segue.
- A recuperação é do vigia, não do healthcheck: um contêiner `unhealthy` não é reiniciado sozinho (`restart: unless-stopped`).
- O healthcheck novo aparece no access log (16 linhas de `/api/readyz/` a cada 30 s, vindas de `127.0.0.1`).

## Gaps abertos relacionados

- **#1455** — *mount `/backups` fechado no compose* (worker, linhas 234-235). Resta confirmar em produção que o
  backup realmente roda e gera artefato (fato **F7**, não verificado; precedente #1537).
- **#1456 (fechado, resolvido)** — *serviço `migrate` entregue* (aplica migrations no deploy), e o job
  `[backend] backend migrate-integrity` (`makemigrations --check`) está no `needs` + assert do agregador
  `[backend] tests`: model-drift **bloqueia o merge**. Ver [`ci.spec.md`](./ci.spec.md).
- **#1457 (fechado, resolvido)** — o fail-fast existe: em produção, `REDIS_PASSWORD` vazio ou ausente encerra o
  boot (`sys.exit(1)` em `config/settings.py`, SEC-002).
- **#1611 / #1645 fechados; épico #1662 aberto por #1646** — `restore_db.sh` já restaura o `.age` de produção (fix `815b1afc` / `e4c2d22b`); resta o drill real de DR (#1646). Ver a seção de backup acima.
- **#1660 (P2)** — o `ports:` do serviço `web` (`docker-compose.prod.yml`) publica a porta do backend em `0.0.0.0` sem bind em
  `127.0.0.1`. O dono confirmou por teste externo (4G) que a porta **não responde** da internet: há allowlist de
  firewall externo (Golden). Não é exposição pública — mas o firewall externo é a **única** camada protegendo um
  canal em texto claro que serve a API e o `/admin`, fora do TLS e do `limit_req`. Correção que preserva o
  consumidor legítimo (`deployer/apply.sh` usa `confirm_localhost`): `127.0.0.1:${BACKEND_HOST_PORT}:8000`.
  **09/12/2026:** feita no `docker-compose.prod.yml` (teste `test_healthcheck_web.py`); em produção só vale quando o dono
  adotar o compose no Portainer e recapturar o `trust/compose.pinned.yml`. A porta 8000 respondeu a uma máquina da rede do
  escritório (allowlist) no mesmo dia em que um worker travou por conexões presas (ver a seção do vigia).
