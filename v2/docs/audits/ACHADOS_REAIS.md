---
status: canonical
last_verified: 2026-11-30
audit_baseline: 6be22fb7
last_runtime_reverification: 8b6bd1fd (2026-07-20)
last_v0_revalidation: cdc5730c (2026-08-19; revalidação por código+git dos 46 itens `aberto`)
last_code_reconciliation: 1615adce (2026-08-25; código + git + estado de issue de todo item `aberto`/`parcial`)
last_confirmed_production_snapshot: 32f2717a (2026-07-20; estado atual não verificado)
sources_of_truth:
  - v2/docs/audits/2026-07-17-system-module-audit.md
  - reverificação por execução contra main 8b6bd1fd (2026-07-20)
  - reconciliação parcial por código, testes e histórico Git contra main 5176819b (2026-08-17)
  - reconciliação por código, histórico Git e estado de issue contra main 1615adce (2026-08-25)
  - reconciliação dos resíduos da auditoria dos artifacts contra main 9ae0a925 (2026-11-06)
  - resíduos das issues fechadas em parte, auditoria das issues contra main 9ae0a925 (2026-11-06)
---

# Achados reais — auditoria modular M00–M28

> **Este é o documento vivo.** Atualize-o conforme cada achado for resolvido.
> O relatório da investigação (`2026-07-17-system-module-audit.md`) é histórico e imutável:
> guarda as 498 hipóteses, os vereditos e os erros do processo. Aqui ficam só os achados que
> **sobreviveram à refutação** e o último status conhecido de cada um.
>
> **Escopo da atualização de 2026-08-17:** esta passagem reconciliou onze itens com o
> `HEAD 5176819b` — seis resolvidos no escopo do ID e cinco parciais — e executou os testes
> frontend diretamente relacionados. Os outros 46 itens **não foram reexecutados**; seu
> status `aberto` continua sendo o último veredito de 2026-07-20, não uma nova afirmação
> sobre a produção atual.
>
> **Escopo da atualização de 2026-08-25 (mais recente):** reconciliação por código, histórico
> Git e estado de issue contra o `HEAD 1615adce`. Ver
> [Reconciliação de 2026-08-25](#reconciliação-de-2026-08-25-head-d8e64714). Continua **não
> sendo verificação de deploy**: nada foi promovido a `em prod` nesta passagem.

## Como este documento nasceu

1. Auditoria modular de 29 módulos sobre o commit `6be22fb7` → **498 hipóteses brutas**.
2. Pente fino adversarial: cada achado confrontado por um refutador; P0/P1 por um segundo
   cético independente → **P0 11→5, P1 181→52**, 224 notas trocadas, 4 refutados.
3. Reverificação por execução contra `main 8b6bd1fd`, com os fatos reais do ambiente
   confirmados pelo dono → o que está abaixo.

A auditoria original **acertava os mecanismos e errava as consequências**. Por isso as
severidades daquele relatório não valem: valem as desta tabela.

### Limites de integridade do dossiê histórico

O arquivo histórico preserva o processo como ele ocorreu; ele não foi reescrito para parecer
mais completo do que é. A validação de 2026-08-17 encontrou:

- catálogo nominal completo de M00 a M28 e dossiês para os 29 módulos;
- trechos fisicamente truncados em resumos de M19–M28 e em várias células longas de evidência;
- métricas de etapas diferentes que não reconciliam entre si: 498 hipóteses, 495 vereditos,
  493 severidades originais e 489 severidades finais;
- uma consolidação intermediária que diz não ter recebido M24–M28, embora dossiês posteriores
  desses módulos tenham sido anexados.

Essas limitações não apagam os mecanismos provados, mas impedem usar o relatório histórico
como corpus exaustivo ou fila atual. Os status abaixo prevalecem e cada correção futura deve ser
revalidada contra o `HEAD` e, quando aplicável, contra produção.

## Situação histórica em 2026-07-20

| | Qtd |
|---|---:|
| **P0 — vivos em produção** | **2** |
| P1 | 36 |
| P2 | 19 |
| **Total acionável** | **57** |
| Já corrigidos (não viram issue) | 4 |

Baseline da auditoria: `6be22fb7`. Produção: `32f2717a`. `main`: `8b6bd1fd`.
Os 57 achados abaixo formavam a fila reconfirmada naquele corte. Essa frase não deve ser
projetada sobre o `HEAD` ou a produção atuais.

## Reconciliação parcial em 2026-08-17

| Situação no `HEAD 5176819b` | P0 | P1 | P2 | Total |
|---|---:|---:|---:|---:|
| Resolvidos no escopo do ID | 2 | 3 | 1 | **6** |
| Correção parcial, com residual documentado | 0 | 4 | 1 | **5** |
| Sem revalidação individual no `HEAD` | 0 | 29 | 17 | **46** |
| Total histórico da fila | 2 | 36 | 19 | **57** |

Esta é uma reconciliação de código e testes no repositório, não uma verificação de deploy.
Por isso nenhum item novo foi marcado `em prod`. A soma 51 (parciais + não revalidados) **não**
é uma contagem de defeitos vivos em produção; o total acionável atual é indeterminado até a
revalidação dos 46 restantes.

## Revalidação V0 em 2026-08-19 (Onda V0 executada)

Os **46 itens `aberto`** foram revalidados individualmente contra o `HEAD cdc5730c`, por
**código + git history + estado de issue/PR** (fan-out de 12 agentes, com verificação
adversarial nos `resolvido` de alta severidade). **Não é verificação de deploy** — itens
dependentes de nginx/DR/dados de prod seguem precisando de observação read-only em produção.

| Veredito no `HEAD cdc5730c` | Qtd |
|---|---:|
| **LIVE** — mecanismo ainda presente no código | **39** |
| **parcial** — sintoma principal mitigado por PR recente, com residual | **6** |
| **resolvido** — mecanismo não existe mais | **1** |

### Reclassificados nesta passagem (7 dos 46)

| ID | Sev. | Antes | Agora | PR/commit | Residual |
|---|---|---|---|---|---|
| `M12-15` | P2 | aberto | **resolvido** | #1760 (`ef41aa95`) | — (issue CLOSED; ownership do state pelo cache) |
| `M03-03` | P1 | aberto | **resolvido** | #1758 (`20acfd2c`) | sub-ponto de IP no edge herda de `M01-01`/#1660 (não é código deste ID) |
| `M12-19` | P1 | aberto | **parcial** | #1750 (`3ab3f069`) | paginação/total/dedup/backoff OK; residual: publish trata HTTP 202 como concluído |
| `M15-02` | P1 | aberto | **parcial** | #1762 (`2f36b303`) · migração `0110` | serializer + clamp OK; CHECK numérico no banco (utilizada≤quantidade, valor≥0) ✅ migração 0110; ≥0 já vinha do PositiveIntegerField; falta DB-enforcement de item-vazio/produto-de-outro-projeto (só serializer; produto-de-outro-projeto não é CHECK simples) |
| `M15-03` | P1 | aberto | **parcial** | #1764 | `external_hash` imutável no PATCH + `quantidade>0`; falta identidade natural-key + UniqueConstraint |
| `M23-02` | P1 | aberto | **parcial** | #1735 (`e60bc32f`) | redação de CPF na escrita+leitura OK; resíduo teórico (username não-CPF por design) |
| `M05-03` | P2 | aberto | **parcial** | #1572 (`35b6b112`) | metade reverse-m2m corrigida; sintoma titulado (delete de Group deixa ex-membros stale) segue LIVE |

O workflow ligou PR→achado **mesmo sem auto-close** da issue (M12-19/M23-02) e distinguiu
"PR tocou o arquivo só por outro motivo" (M10-06/#1699 PII, M08-12/#1680 erro genérico) — sem
falso-resolvido. Os 5 PRs desta leva (#1758/#1760/#1761/#1762/#1764) mais LGPD/RBAC anteriores
respondem por esses 7.

### Os 39 que seguiam LIVE em 2026-08-19 (mecanismo no `HEAD cdc5730c`, issue OPEN naquela data)

> **Veredito de 2026-08-19, superado.** Esta lista é o corte daquela data e fica como registro.
> A reconciliação de 2026-08-25 mediu que **20 dos 39** mudaram de estado no código desde então
> (18 `resolvido`, 2 `parcial`). Para o estado corrente, ler
> [Reconciliação de 2026-08-25](#reconciliação-de-2026-08-25-head-d8e64714) e a coluna `Status`
> da fila adjudicada — não esta lista.

`M01-01` `M01-07` `M02-09` `M03-02` `M04-01` `M04-05` `M05-07` `M06-04` `M07-01` `M07-02`
`M08-01` `M08-07` `M08-09` `M08-12` `M09-05` `M10-01` `M10-02` `M10-03` `M10-04` `M10-05`
`M10-06` `M10-07` `M11-04` `M14-01` `M14-02` `M14-03` `M14-05` `M15-04` `M15-05` `M15-08`
`M15-09` `M16-04` `M17-01` `M18-05` `M18-06` `M22-14` `M26-02` `M26-03` `M27-24`

> ⚠️ **`M07-01`/`M07-02` — reclassificar severidade (era P1) — histórico, superado (ver a atualização
> de 2026-10-19 no fim deste bloco):** `get_assignable_group_names`
> (`services/rbac_service.py:41-50`) libera todo grupo `SETOR`/`FUNCAO` — inclui **Superintendência
> (SETOR) + Gerente (FUNCAO)**, o combo aprovador (PA: `superuser OU Gerente+Superintendência`).
> `validate_group_ids` (`serializers/usuario.py:243-263`) só barra auto-modificação e alvo superuser
> — **não** barra montar o combo. Um portador de `manage_admin_registries` (DAT, não-superuser) cria
> conta com senha + [Gerente, Superintendência] = **escalonamento a aprovador**. Mecanismo LIVE
> (verificado 2026-08-19). A auditoria tratava a escopagem ator×alvo do admin de usuários como
> **decisão de policy pendente (G2)**, não descuido — daí P1; decidir se vira P0.
>
> **Atualização de 2026-08-25 — mecanismo fechado no código.** `9c86cbb3` (#1769, 2026-08-19)
> introduziu a policy ator×alvo no admin de usuários; issues #1616 e #1617 estão CLOSED. A
> pergunta de severidade (P1 → P0) ficou **sem resposta** e perdeu urgência com a correção: não
> foi decidida nem promovida aqui. Deploy não verificado.
>
> **Atualização de 2026-10-19 — premissa superada; fora da lista acionável.** Nenhum par de grupos
> aprova mais: `solicitation_approval_basis` (`rbac/policies.py`) tem três bases (`superuser`,
> `gerente_superintendencia` pelo VÍNCULO `EquipeGerencia` GERENTE vigente na gerência
> SUPERINTENDENCIA, e `capacidade_aprovar` pelo pacote do perfil da gerência, ADMIN_OPERACIONAL do
> DAT e CONTROLE), e as bases por grupo saíram no PR 11. Com `RBAC_FONTE="lotacao"` (padrão desde o
> PR 12) grupo é só etiqueta, então montar [Gerente, Superintendência] não escala a aprovador. A
> proteção de alvo do `M07-02` foi retirada por decisão do dono (S4 do PR 10). A ameaça que resta é
> criar VÍNCULO GERENTE na gerência SUPERINTENDENCIA, travado nos importers (D18;
> `tests/test_import_vinculo_aprovador_bloqueado.py`).

**Total acionável no corte de 2026-08-19 (por código, não deploy): 45** (39 LIVE + 6 parciais
com residual). Os `resolvido` deixam de contar. Épicos-causa-raiz (V2) inalterados naquele corte.

> ⚠️ **Aritmética inconsistente dentro da própria passagem V0, não corrigida aqui.** A tabela de
> vereditos soma 39 LIVE + 6 `parcial` + 1 `resolvido` = 46, mas a tabela «Reclassificados nesta
> passagem» lista **2** `resolvido` (`M12-15`, `M03-03`) e **5** `parcial` — ou seja, 39 + 5 + 2.
> O total 45 herda a contagem de 6 parciais. Registrado como defeito do registro V0; os números
> ficam como foram publicados, e o estado corrente vem da seção seguinte, não daqui.

## PR B1 — aprovação pela gerência e segregação (2026-09-29)

Três achados P1 da auditoria-mãe (`2026-07-17-system-module-audit.md`) que não estavam na fila
adjudicada abaixo, fechados pelo PR B1 (branch `feat/aprovacao-pela-gerencia`, base `c6f9743c`).
Mergeado em `f2caad6a` (#2070, 2026-09-29) e em produção desde 29/09 16:49Z (`v2026.09.29-a56d902`). Resíduos da revisão: #2071.

| ID | Sev. | Status | Achado | O que fecha |
|---|---|---|---|---|
| `M11-06` | P1 | resolvido (`f2caad6a`, 2026-09-29) | Autoaprovação permitida, coberta positivamente por teste de AuditLog e denunciada como PA-01 pelo `compliance_audit`; spec sem regra de segregação | Adendo de segregação da PA-02 ([`politica-aprovacao.spec.md`](../specs/domain/politica-aprovacao.spec.md)): o service recusa decidir a própria (403 `self_approval_forbidden`; lote → `errors[]`), superuser marcado `details.autoaprovacao`. `test_auditlog_approve_reject.py` usa dono ≠ aprovador; `test_autoaprovacao_bloqueada.py` |
| `M11-16` | P1 | resolvido (`f2caad6a`, 2026-09-29) | `pending_approvals` da Home usava capabilities diferentes do gate real (contava para Superintendência sem Gerente e DAT; `null` para Assistente + Controle) | `views/stats.py` usa a policy `access_solicitation_approvals`, conta só pendentes SUPER e exclui as próprias do não-superuser; `test_home_stats_rbac.py` (paridade reescrita) |
| `M11-17` | P1 | resolvido no escopo do B1 (`f2caad6a`, 2026-09-29) — **parcial** | `compliance_audit` chamava autoaprovação de PA-01 e só olhava APPROVE em fluxo SUPER | A checagem virou `PA-02 (segregação)`: conta APPROVE **e** REJECT com ator = dono, ignora `details.autoaprovacao`; `test_compliance_audit_command.py`. **Residual fora do B1**: `invalid_approvers=0` fixo, PA-04 reduzida a enum válido, RD-02 só no dono e AUDIT-01 exigindo AuditLog CREATE que o fluxo não produz |

Ligado a `M03-01`: a autoridade de aprovar passou a vir do **vínculo** `EquipeGerencia`, e o PR
fecha no mesmo corte o caminho de escalada por import (os importers de equipe recusam criar ou
reativar GERENTE na `SUPERINTENDENCIA`, pendência `vinculo_aprovador_bloqueado`) e por rename da
gerência (`GerenciaSerializer.validate_nome`).

## Escopo da aprovadora por vínculo — regra do dono (2026-09-30)

O B1 pôs a policy de aprovação em `user_is_solicitacao_global`, e com ela a aprovadora por vínculo
(GERENTE em `SUPERINTENDENCIA`, 5 pessoas em produção, só o grupo Gerente) passou a editar, excluir e
decidir solicitação de **qualquer** gerência — o `M10-01` voltou para essas 5 desde 29/09 16:49Z.
Medição de 30/09 (somente leitura, `relatorios/aprovadoras_escopo_2026-09-30.txt`): 0 ações
auditadas delas fora do escopo e 0 de 1.717 pendentes fora do escopo.
Fechado pelo PR #2077 (branch `fix/aprovadora-escopo-superintendencia`), 2026-09-30.

| ID | Sev. | Status | Achado | O que fecha |
|---|---|---|---|---|
| `M10-01` (volta no B1) | P1 | resolvido (PR #2077, 2026-09-30) | A aprovadora por vínculo herdou edição, exclusão e decisão globais; o lote não tinha escopo de queryset | Predicado único `projeto_no_escopo_da_superintendencia` (`policies.py`): decidir fora → 403 `out_of_approval_scope` (lote → `errors[]`); editar/excluir fora → 403 (`user_can_access_solicitacao`); criar/mover para fora → 400 (tier do 2º vínculo só com papel GERENTE). Ver, próprias e bases amplas sem mudança. Trava de cadastro: projeto SUPER só na `SUPERINTENDENCIA`, com o campo Gerência na ProjetosPage. `test_escopo_aprovadora_superintendencia.py`, `test_projeto_fluxo_super_so_superintendencia.py`, `ProjetosPage.gerencia.test.tsx`; [`politica-aprovacao.spec.md`](../specs/domain/politica-aprovacao.spec.md) |

## Mapa de acesso — consertos de 2026-10-02

Notas do mapa de acesso de 02/10 (branch `fix/mapa-acesso-consertos`). Não mudam o status de nenhuma
linha da fila adjudicada; registram o que o mapa mediu e o que cada conserto fecha.

- **14/10/2026 — regra única da compra (liga com `M10-08`)**: a conferência do `M10-08` (e a do salvar, a do
  `validate` e as listas) passou a ler a `DATCompra` ativa com quantidade > 0, valendo coleção e, nos projetos
  "nome geral", a gerência — SSOT `services/compra_elegibilidade.py`. A comparação por valor do par continua.
  A lista legada `Compra` sai num PR próprio.
- **Conferência de compra na edição (liga com `M10-08`)**: o conserto do `M10-08` passou a conferir a
  compra no update, mas decidia "o par foi reatribuído" pela **presença** de `municipio`/`projeto` no
  payload. A tela de edição manda os dois em todo salvamento, então editar só o horário devolvia 400
  ("não possui compra registrada") em toda solicitação cujo par não tem `Compra`. Agora a comparação é
  por **valor** (`SolicitacaoSerializer.validate`): mesmo par não confere; trocar município ou projeto
  para par sem compra era barrado até o #2166. Testes com o payload completo da tela em
  `test_solicitacao_edit.py` (`TestSolicitacaoEditCompraEligibility`). Depois do conserto a edição
  segue passando pelo escopo de setor do projeto e pela conferência de agenda, que não mudaram.
  Desde 03/11/2026 (#2166, pedido do dono) o par sem compra não é mais barrado, nem na criação nem na
  edição. A criação nasce `pendente` (`resolve_initial_status(sem_compra=True)`). A edição que troca o
  par de uma aprovada para um par sem compra a devolve para `pendente`, em qualquer fluxo; ela só é
  recusada quando o evento pode estar no Google (`perform_update`, `_MSG_SEM_COMPRA_NO_GOOGLE`). Seguem
  recusados o projeto em espera (sem compra em município nenhum) e a troca de par sem município.
  Isentos (superuser e a capacidade de isenção) não passam pela conferência.

- **Aprovações mostrava só 100 pendentes**: a tela pedia a lista uma vez, sem página, e o servidor
  entrega 100 por vez em `-inicio`; o rodapé anunciava o total e as páginas além da quinta vinham
  vazias. Agora a paginação é do servidor (`page`/`page_size` de 20, 50 ou 100) e a ordem é
  `ordering=proximidade` (de hoje em diante, do mais próximo ao mais distante; depois os passados).
  Testes: `test_solicitacoes_filters.py` e `ApprovalsPage.test.tsx`.

- **Erro ao aprovar não dizia o motivo**: todo bloqueio de agenda devolvia a frase da criação por
  sobreposição ("já está alocado neste horário. Não é possível criar o evento"), mesmo com limite
  diário e ação de aprovar; o lote guardava só a frase e a tela mostrava só a contagem. Agora o
  `detail` diz a ação, a pessoa e o motivo, o item do lote traz `code` e `blocked_participants`, e
  a tela lista evento e motivo. Só texto e formato: a decisão de aprovar ou barrar é a mesma
  (`test_availability_mensagem_motivo.py`, classe `TestDecisaoNaoMuda`).

## PR A — setor = gerência na tela (2026-09-29)

Achados medidos durante o PR A (branch `feat/gerencia-nome-exibicao-pr-a`, base `f2caad6a`), fora
da fila adjudicada. IDs `PRA-*` locais a esta seção. Status pela legenda: `em andamento (PR A)`
passa a `resolvido` no merge, com o commit e a data.

| ID | Sev. | Status | Achado | Evidência / o que fecha |
|---|---|---|---|---|
| `PRA-01` | P2 | resolvido (#2074, `6e98115f`, 2026-09-29) | PreAgenda: lista e KPIs contavam conjuntos diferentes. A lista mandava `sector` e casava `projeto.gerencia.nome_setor` (`views_solicitacao.py`, `get_queryset`); o resumo casava `projeto__nome__icontains` (`views_gcal/helpers.py`, `_apply_common_filters`). E o resumo recebia o `status=approved` da lista, que lá é `gcal_status`: os KPIs ficavam em 0 (medido: `status-summary?status=approved` → `total=0` com 1 aprovada; sem o parâmetro → `1`) | `gerencia_id` (`projeto__gerencia_id`) nos dois endpoints; a PreAgenda manda o mesmo `gerencia_id` e não manda mais `status` ao resumo. `sector` segue aceito. Testes: `test_filtro_gerencia_id_preagenda.py`, `PreAgendaPage.gerencia.test.tsx` |
| `PRA-02` | P2 | resolvido (PR 9, #2113, `db5e65b9`, 2026-10-16) | `GET /api/options/formadores-do-setor/` devolve `[]` para quem não é superuser e não tem vínculo `EquipeGerencia` vigente — caso típico de Controle e DAT, que operam por grupo/policy e não por vínculo (`views_options.py`, `formadores_do_setor_options`: sem `user_gerencias` retorna lista vazia) | Não tratado no PR A. Resolvido no PR 9: Controle, DAT e Superintendência (`tem_capacidade_global`) recebem os formadores de todas as gerências ativas; os demais, os das gerências onde têm papel G/C/A vigente (`views_options.py`, `formadores_do_setor`) |

## Resíduos da auditoria dos artifacts (2026-11-06)

A auditoria dos 18 artifacts do claude.ai (06/11/2026, um analista e um cético por artifact) conferiu cada
pendência contra a `main` `9ae0a925` e separou o que só existia nos artifacts. Cinco artifacts vão ser apagados,
por isso os defeitos entram aqui. Os IDs `ART-*` valem só nesta seção; quando o achado já tinha ID na
auditoria-mãe, vale o ID dela. A severidade é desta passagem e não passou por cético. `resolvido` =
mergeado; nada foi promovido a `em prod`. Desde 02/10/2026 os uploads de import pela tela são só do
superusuário (`SuperuserOnly`), o que reduz o alcance dos achados de import abaixo.

As linhas do lote D dizem «resolvido (lote D, PR a abrir, 2026-11-06)»: este registro entra no mesmo PR
do conserto. Antes do merge, troque «PR a abrir» pelo número do PR. Se o registro sair em PR separado,
essas linhas passam a «em andamento (lote D)».

**Mudanças de estado na fila adjudicada nesta passagem:** `M10-05` aberto → `parcial` (COORD_ACOMPANHA
editável desde #2164); `M10-06` aberto → `resolvido` (#2157); `M15-03`, `M15-04` e `M15-05` → `resolvido` por
remoção (o import de compras e o model `Compra` saíram em #2178 e #2180, 2026-11-06); `M15-11` ganha o resíduo
da mensagem do disconnect (`ART-D4`); a célula do `M15-02` deixa de pedir o CHECK que a migração `0110` já
aplicou; a lista «Seguem aberto» de 2026-08-25 passa a `M14-05`, `M17-01` e `M26-03`.

### Lote D — aprovado pelo dono em 06/11/2026 (consertar agora, sem mudar poder nem dado)

| ID | Sev. | Status | Achado | Evidência (`9ae0a925`) / o que fecha |
|---|---|---|---|---|
| `M18-04` (D1) | P1 | **parcial**: o modal vazio resolvido no lote D (PR a abrir, 2026-11-06); resta `ART-D1b` | Modal «Alocações» dos Coordenadores DAT sempre vazio: o endpoint devolve objeto `{acoes, total_acoes}` e o client o passa por `unwrapList`, que devolve `[]` para objeto sem `results` | `views/dat_module.py:165-185`; `api/datModule.ts:304-309`; `api/unwrapList.ts:12-16`; `CoordenadoresPage.tsx:237-250`. O lote D faz o client ler `acoes` do objeto. Achado da auditoria-mãe que não entrou na fila adjudicada, sem issue. As ações importadas nascem sem coordenador (`ART-05`) e não aparecem no modal mesmo depois do conserto |
| `ART-D2` | P2 | resolvido (lote D, PR a abrir, 2026-11-06) | Ações DAT: as colunas Área e Observações ficam vazias, porque leem campos que nem o model nem os serializers de `DATAcao` têm | `AcoesPage.tsx:392` (`area`) e `:504` (`observacoes`), antes do lote D; `serializers/dat_module/dat_acao.py` (nenhum dos dois). O lote D tira a coluna Área e o campo dos tipos, porque o dado não existe. Pela decisão do dono (caminho B), a coluna Observações volta lendo `observacao_carta`, que entra só leitura no `DATAcaoListSerializer`; ela aparece de `xxl` e, abaixo, na linha expandida, com reticências. A observação da carta vinda da planilha passa a ser mostrada na tela (era o `M17-14` da auditoria-mãe); as de contato, reunião e entrega seguem sem coluna. Testes: `test_list_acoes_devolve_observacao_da_carta` (`test_dat_module.py`) e `semRolagemHorizontal.item38.test.tsx`. Sucede a parte DATAcao da linha `M15-10`/FE↔BE da reconciliação de 2026-08-28 (épico #1655) |
| `ART-D3` | P2 | resolvido (lote D, PR a abrir, 2026-11-06) | Pré-agenda: a coluna Tipo lê o campo cru `tipo` em vez de `tipo_evento_nome` e aparece vazia | `PreAgendaPage.tsx:668-673`; #1974 |
| `ART-D4` | P2 | resolvido (lote D, PR a abrir, 2026-11-06) | Desconectar o Google responde 200 «Credencial removida localmente, mas falha ao revogar no Google» quando a credencial fica guardada para nova tentativa | `views_oauth.py:588`; `services/oauth/token_manager.py:330-339` preserva a credencial desde o S4 do #1742. `test_google_oauth.py:665-670` aceita «removida» e não confere o caminho de falha. Resíduo do `M15-11`: o comportamento mudou e a mensagem não |
| `ART-D5` | P2 | resolvido (lote D, PR a abrir, 2026-11-06) | Contraste: os links usam o azul padrão do AntD (4,1:1), abaixo do 4,5:1 do WCAG AA (decisão 6 do piloto C1 da tela de Usuários) | `contexts/ThemeContext.tsx:112-119` define só `colorPrimary`, `borderRadius` e `colorTextTertiary`; nenhum `colorLink` em `v2/frontend/src` |
| `ART-D6` | P2 | resolvido (lote D, PR a abrir, 2026-11-06) | `ComboBox`: cada tecla e cada troca de `lookupFunction` dispara `carregar` sem número de sequência nem cancelamento, e a resposta mais lenta sobrescreve a mais nova nas buscas da Nova Solicitação e da edição | `components/ComboBox.tsx:72-90`, `:94-97` e `:108-112`. `useTableFilters` e `ApprovalsPage` já têm `seqRef`; o épico #1668, fechado e resolvido, não alcançou este componente |

### Fora do lote D

| ID | Sev. | Status | Achado | Evidência (`9ae0a925`) / destino |
|---|---|---|---|---|
| `ART-01` | P2 | resolvido (#2230, 2026-11-13) | O retry do GCal grava a `Solicitacao` sem lock: `queue_gcal_sync_retry` lê com `objects.get` e chama `apply_one_solicitacao` fora de `atomic()`/`select_for_update`. O publish e o cancel foram corrigidos no #1726 com lock de linha. Lost update possível entre o retry e um publish ou cancel concorrente | `tasks.py:1062` (leitura sem lock); enfileirada em `:416` quando o circuit breaker está aberto; compare com `:357-363` e `:505-509`. O conserto segue o #1726: a leitura, o `apply_one_solicitacao` e o AuditLog `GCAL_RETRY_SUCCESS` rodam dentro de `transaction.atomic()`, com `select_for_update()` fora do dry-run (a prévia não trava, como no publish), e o `except` fica fora do bloco. Sob a trava, a tentativa só segue se a linha continua em `ERROR`, o estado que o publish deixou ao enfileirá-la; `NONE`, `PUBLISHED` e `PENDING` devolvem `SKIP` sem chamar o Google. Sem essa conferência, a revisão de 13/11/2026 reproduziu a tentativa atrasada trazendo de volta ao Google o evento que alguém tinha tirado, mesmo com a trava (achado CT-01). Se a nova tentativa falha, o rollback desfaz também o `ERROR` que o `apply_one_solicitacao` marca antes de relançar; desde o DEF-32 PR 2 o `except` do retry marca o erro dela pela `_mark_gcal_error` com o estado `ERROR`, sob a trava e só se o pedido ainda vale, e grava o `PUBLISH_GCAL_ERROR` com `operation=retry` (antes, só gravava o registro, sem tocar a linha). Em produção o efeito ficou latente até o DEF-32 PR 2: a tentativa não recebia o cliente OAuth e falhava antes de gravar (#2051); agora recebe o operador do publicar e usa o cliente dele. Testes: `TestGcalSyncRetryTask` (`test_celery_task_suite.py`), com a reprodução de ponta a ponta do CT-01, e `TestTravaDuraAChamadaAoGoogle`, que confere, no publish, no cancel e na tentativa, que a chamada ao Google roda no mesmo atomic que travou a linha. O `ART-20` e o `ART-21` foram resolvidos depois (DEF-30 e DEF-31); do `ART-22`, os itens (a) a (c) foram resolvidos no DEF-32 PR 1, e o resto do (d) e os itens (e) a (g), no DEF-32 PR 2 |
| `ART-02` | P2 | aberto | `DATA_UPLOAD_MAX_MEMORY_SIZE` não está no settings: vale o default do Django (2,5 MB para corpo que não é arquivo), que o Django já impõe, mas sem decisão registrada. Os outros tetos são o `client_max_body_size 11m` do nginx do frontend e os 10 MB do `validate_upload`. Endurecimento, não defeito observado | `git grep DATA_UPLOAD_MAX` em `v2/backend` sem resultado; `v2/frontend/nginx.conf:48`; `upload_validators.py:27` |
| `ART-03` | P2 | aberto | `external_hash` com `unique=True, null=True` em 4 tabelas (`core_solicitacao`, `core_dat_registro`, `core_deslocamento`, `core_acao_dat`): a unicidade só vale para a linha importada, e a gravada pela tela (hash `NULL`) fica sem chave natural. Em `core_dat_registro`, `core_deslocamento` e `core_acao_dat` há ainda um `Index` no `Meta` sobre a coluna que já é única | `models/solicitacao.py:107-114`; `models/dat_registro.py:190-196` e `:221`; `models/workflow.py:39-45` e `:58`, `:118-124` e `:135`. Sucede o `M15-03`, que cobria só a `Compra` (apagada no #2180). Na auditoria-mãe: `M16-12`, `M17-07`. O POST que gravava `external_hash` pelo `DATRegistroCreateSerializer` foi fechado em 10/11/2026 (`read_only_fields` inclui o campo; a trava `test_identidade_so_leitura_api_2189.py` cobre os serializers de escrita dos 4 modelos); seguem abertos a chave natural e os índices repetidos. Épico #1665; é o CM1 do #1633, fechado como obsoleto (a `Compra` foi apagada no #2180) · issue própria: #2189 |
| `ART-04` | P2 | aberto | O import de cadastros DAT grava sem autor: escreve em `AcaoDAT`, que não tem `created_by`; o serviço não recebe ator e não gera AuditLog. O alcance é o superusuário (`SuperuserOnly` desde 02/10/2026) | `services/dat_cadastros_import.py` (0 ocorrências de `created_by`/`AuditLog`); `views_imports.py:226` chama `import_dat_cadastros` sem ator; `models/workflow.py:78-135`. Agrava o `M17-01` (#1640): consertar junto, com o card gravando em `DATCadastro`, que tem `created_by` (`models/dat_cadastro.py:119`) |
| `ART-05` | P2 | aberto | O `export_contract` cria `DATAcao` sem coordenador: `_apply_dat_acao` não grava `coordenador`. O follow-up ficou no corpo do PR #1842 e nunca virou issue | `services/export_contract_importer.py:2336-2371`; `models/dat_acao.py:50`. Efeito: o modal do `M18-04` lê `coordenador.dat_acoes` e não acha as ações importadas |
| `ART-06` | P2 | aberto | O import de usuários devolve, na pendência da linha que falhou, a linha bruta com nome e e-mail; `redact_cpf` mascara só o CPF. A resposta volta para quem enviou o arquivo, e desde 02/10 só o superusuário importa pela tela: é minimização de dado, não vazamento | `services/usuarios_import.py:105-112` (`"row": redact_cpf(str(row))`); `pii.py`, `redact_cpf` |
| `ART-07` | P2 | resolvido | Import de eventos pela tela: eventos com segmento vazio ainda colapsam no mesmo `external_hash`, sem pendência própria nem teste. Resíduo do #1915, que foi resolvido para o segmento preenchido (migração `0101`). A carga da virada usa o `export_contract`, com identidade pelo `evento_id` | `services/eventos_import.py:396-407` declara o limite; nenhum teste de segmento vazio no import. Resolvido por remoção: a importação de eventos pela tela saiu no #1628 (07/11/2026; `test_import_eventos_fora_de_uso.py`) |
| `ART-08` | P2 | aberto | Dívida, não defeito de comportamento: 17 das 27 policies DRF de `rbac/policies.py` não são usadas fora do módulo `rbac` (ex.: `CanAccessTravel`, `CanViewOverviewDashboard`); as chaves delas seguem em uso por `ACCESS_POLICIES` e `/api/me/policies/` | `git grep -w` de cada classe fora de `rbac/policies.py`, `rbac/__init__.py` e dos testes. Até aqui o único registro era um plano local fora do git (12 de 21 em agosto) |
| `ART-09` | P2 | aberto | Os testes `.test.ts(x)` do frontend não passam por type-check: `tsconfig.json` os exclui, e `build`/`typecheck` (`tsc --noEmit`) usam esse tsconfig. O lint type-aware usa `tsconfig.eslint.json`, mas não reporta erro de compilação | `v2/frontend/tsconfig.json:43`; `package.json:11,17`; nenhum workflow roda `tsc` com `tsconfig.eslint.json` |
| `ART-10` | P2 | aberto | Dívida de tipos no backend: a maioria dos `.py` desliga regras do strict no cabeçalho, e o CI checa só `apps/core` e `config`. No PR #1958, um teste com `reportAttributeAccessIssue=false` lia o `.coordenador_id` removido, e só a suíte pegou | contagem da auditoria dos artifacts: 612 de 832 arquivos em 06/11; medida de novo em 17/11 (main 2077d451): 636 de 859 arquivos com o cabeçalho e 280 `# type: ignore` em 86 arquivos. O plano (baseline, spike, ratchet) segue no artifact «Auditoria Adversarial» |
| `ART-11` | P2 | aberto | PII sem classificação no catálogo do banco: nenhum `db_comment`/`COMMENT ON COLUMN`. `core_usuario` não tem `created_at`/`updated_at`; as mutações de identidade ficam no AuditLog (`M07-03`) | `git grep` de `db_comment` e `COMMENT ON` em `v2/backend/apps` sem resultado. A contagem de constraints anônimas da auditoria dinâmica não foi refeita (pede o banco) |
| `ART-12` | P2 | resolvido (lote D, PR a abrir, 2026-11-06) | `imports.spec.md` dizia que a governança «segue em `dat_acao`/`dat_formacao`», mas `DATFormacao` saiu na migração `0109` | `specs/backend/imports.spec.md:135`; `dat.spec.md` já registrava a remoção. O texto foi corrigido neste PR |
| `ART-13` | P2 | resolvido (lote D, PR a abrir, 2026-11-06) | `ESPELHO_SISTEMA_PLANILHA.md` dizia que o `Produto` carrega o tipo (Aluno/Professor); o tipo vive só em `DATCompra.tipo` | `ESPELHO_SISTEMA_PLANILHA.md:54`; `models/organizacao.py:594-627`; `models/dat_compra.py:107`. O texto foi corrigido neste PR, junto com a linha `DATFormacao` da §3.2 (resíduo do #1978, que mandava «Manter» o model apagado) |
| `ART-14` | P2 | aberto | O código chama a série de «kit da coleção» (texto «kits das coleções», parâmetros `include_kits`/`exclude_kits`), contra a resposta P2 do glossário (kit = lado) | `views_lookup.py:189` e `:203-206`; `views_options.py:137`; `api/datModule.ts:104`; testes `test_lookup_validate.py:202-223`, `test_projetos_options_exclude_kits_1976.py`, `test_projeto_eh_serie.py`. Renomear o parâmetro muda contrato de API e pede PR próprio |
| `ART-15` | P2 | aberto | O comentário de `_norm_codigo` diz que o código do produto é «o mesmo SKU do Protheus». O glossário (P9/P20) registra que `Produto.codigo` não é o código ERP de 7 dígitos, e o sistema não guarda código ERP. O que vale em produção não foi conferido aqui | `services/export_contract_importer.py:281-285` |
| `ART-16` | P2 | aberto | Plano Anual: o tipo do front ainda declara o campo `coordenador` numérico, que a API não devolve mais (agora `coordenadores` + `coordenador_nome`). O comentário do filtro diz «FK→Usuario», mas o campo é M2M desde o #1957 (implementado) | `PlanoFormacoesPage.tsx:123`; `views/plano_formacoes.py:57-58`; `serializers/plano_formacoes.py:143-144` |
| `ART-17` | P1 | resolvido (#2231, 2026-11-13) | Exportação LGPD do titular: a seção `events_as_formador`, que deveria trazer os eventos em que a pessoa participa, lia o M2M `Solicitacao.formadores`, que a API não grava, em vez de `Participation`, e saía vazia para todo mundo; só vinham, em `solicitations_created`, os eventos em que a pessoa é a solicitante (nos importados, o coordenador). Junto: a exportação pela tela dava erro 500 para quem conectou a conta Google, porque o serviço lia `last_used_at`, campo que a credencial não tem (o comando falhava igual com `--include-gcal`) | `services/lgpd_export_service.py:98-106` e `:158` (antes do conserto); `git grep` de escrita em `.formadores` fora de testes, migrações e do admin do Django sem resultado. Mesma causa do épico #1666 (linha SSOT-part. da reconciliação de 2026-08-28). Produção em 13/11/2026 (leitura): o M2M tinha 0 linhas, contra 15.956 participações com conta, de 137 pessoas; 3 contas com Google conectado; a exportação nunca tinha sido usada (0 registros `EXPORT`). Conserto: `event_participations` lê a `Participation` do titular em todos os papéis, com os dados do evento e os da participação; entram também `events_as_responsible` (FK `coordenador`, que o admin troca sem acertar a participação, ou, sem ela, quem criou, a regra de Meus eventos, da agenda e das horas; 0 eventos só pela FK em produção) e `events_as_formador_to_evaluate` (FK `formador_avaliado`, a formadora que quem criou pretende avaliar; é intenção, e só o dossiê a mostra a ela; 0 em produção); a observação do evento e a de outros participantes não entram; os metadados do Google saem com `updated_at` no lugar do campo inexistente, sem tokens; a contagem da trilha segue as seções. Testes: `test_lgpd_export_participacoes.py`. Fica de fora a participação só por e-mail ou só por nome, que não se liga a uma conta (produção: 0 e 15); o resto do que o dossiê ainda não traz está no `ART-23` |
| `ART-18` | P2 | aberto | Os 5 guias de operação com frontmatter (`BACKUP_OPERATIONS`, `DISASTER_RECOVERY`, `GUIDE_DR`, `OBSERVABILITY`, `SLO_DEFINITIONS`) seguem com `verified_at_commit: b37bdcdf`, e as `sources_of_truth` deles mudaram depois; os outros guias de topo não têm `verified_at_commit` | frontmatter dos 5 em `v2/docs/` |
| `ART-19` | P2 | aberto | Nenhum gate impede doc vivo de citar `_archive/` como autoridade: os gates de doc só excluem `_archive` da varredura | `check_doc_impact.py:79`, `check_issue_drift.py` e `check_doc_line_anchors.py` (`IGNORA`); `scripts/check_doc_links.py:35`. Não está no `PLAN_doc_drift_2026-08-25.md` |
| `ART-20` | P2 | resolvido (DEF-30, branch `fix/def30-edicao-com-trava`, 2026-11-17; em produção desde v2026.11.17-daedc32) | A edição pela tela lê a `Solicitacao` sem trava e regrava a linha inteira: `SolicitacaoViewSet` não usa o `LockOnWriteMixin`, o `get_object()` do PATCH lê sem `select_for_update`, e o `update` do serializer chama `save()` sem `update_fields`. Numa corrida com publish, cancel ou a nova tentativa, o PATCH grava os campos `gcal_*` velhos (`ERROR` sem `external_event_id`) por cima do `PUBLISHED`, e o evento fica no Google com o conteúdo de antes da edição, furando a regra de não editar o que está no Google. Anterior ao `ART-01`; o publish e o cancel do #1726 têm o mesmo furo | `views_solicitacao.py` (`SolicitacaoViewSet`, `perform_update`); `views/mixins.py` (`LockOnWriteMixin`); a regra `PUBLISHED`/`PENDING` no `validate` de `serializers/solicitacao.py`. Revisão do DEF-16 (13/11/2026), achado CT-02. Conserto (DEF-30): o `get_queryset` aplica `select_for_update(of=("self",))` só em `update` e `partial_update`, e o `update` do viewset roda o `super().update` em `transaction.atomic()`; a regra `PUBLISHED`/`PENDING` do serializer passa a ver a linha relida sob a trava: a edição que chega durante a chamada ao Google espera a task e recebe 400 se ela gravou `PUBLISHED`, e segue se ela gravou `NONE` (cancelamento). Se a publicação ou o cancelamento falha, o rollback da task desfaz o que ela marcou sob a trava e a edição relê o `PENDING` do endpoint: 400 "Aguarde a conclusão", sem mudar a linha, e a seguinte passa depois que o `_mark_gcal_error` grava `ERROR` (até o DEF-32, fora da trava: `ART-22`; desde então ele trava a linha e espera a edição); só a task que começou de `ERROR` (a nova tentativa; até o DEF-32, também o reaplicar em lote sobre linha em `ERROR`, que não marcava `PENDING`) deixa a edição seguir na hora. A espera tem teto de 10 s (`lock_timeout`, abaixo do `statement_timeout` de 30 s da produção) só na leitura travada da linha (`get_object`); passou disso, 400 "tente de novo", e não 500; a trava dos participantes da checagem de agenda, tomada depois, espera como antes. O `LockOnWriteMixin` não foi usado: ele trava por método HTTP, e aprovar e recusar (PATCH fora de transação) dariam erro, além de mudar o apagar, que tira do Google fora da transação. Testes: `test_solicitacao_edicao_trava_art20.py` (estrutural; corrida real em duas threads com espera observada em `pg_stat_activity`, que antes dava 200 e devolvia a linha a `ERROR` sem id; a mesma corrida com o Google falhando, que dá 400 e deixa `ERROR`; o teto da espera, que devolve 400; o teto que não vale para a trava dos participantes, que segue 200; aprovar, recusar e editar com transação real) |
| `ART-21` | P2 | resolvido (DEF-31, branch fix/def31-disjuntor-google, 2026-11-17; em produção desde v2026.11.17-daedc32) | O circuit breaker do Google não volta sozinho no processo em que abriu. As duas pré-checagens (`_retry_with_circuit_breaker` e a de `queue_gcal_sync_retry`) leem `current_state` e levantam antes de `gcal_breaker.call`, e no pybreaker 1.2.0 só o `call` passa de `open` para `half-open`. O estado fica na memória de cada processo, e o worker de produção não recicla processos. Depois de 5 falhas num processo (o 403 de quem não tem acesso de edição e o 410 do `delete` também contam), todo publish e cancel que cai nele termina em `ERROR` até o processo reiniciar, com o texto cru `<pybreaker.CircuitBreaker object at 0x…>` em `gcal_last_error` (`_friendly_gcal_error` não trata `CircuitBreakerError`). Produção em 13/11/2026 (leitura): 0 linhas com esse texto; em 60 dias, 9 publicações, 6 cancelamentos e 1 erro, porque a agenda ainda é a planilha | `services/gcal/utils.py` (`_retry_with_circuit_breaker`); `tasks.py` (pré-checagem de `queue_gcal_sync_retry`); `services/gcal/circuit_breaker.py` (sem `exclude`); `infra/docker-compose.prod.yml` (worker sem `--max-tasks-per-child`). Revisão do DEF-16, achados ERR-01 e ERR-02. Conserto: a pré-checagem de `_retry_with_circuit_breaker` saiu, e o `gcal_breaker.call` decide (falha rápido até vencer o `reset_timeout`, depois deixa uma chamada de teste passar); a de `queue_gcal_sync_retry` passou a `bloqueado_agora()` (`circuit_breaker.py`), que soma `opened_at` + `reset_timeout` no mesmo relógio do pybreaker 1.2.0 (UTC sem fuso). O `exclude` do breaker (`_nao_conta_como_falha`) tira da conta a credencial recusada de uma pessoa (401 e `RefreshError` sem `retryable`, ex.: `invalid_grant`), o 403 sem acesso (motivos `forbidden`, `requiredAccessLevel`, `insufficientPermissions` e `forbiddenForNonOrganizer`) e os erros do pedido (400, 404, 409, 410, 412); o 403 de cota (`rateLimitExceeded`, `userRateLimitExceeded`, `quotaExceeded`, `dailyLimitExceeded`), 429, 5xx, timeout e erro sem resposta HTTP contam, e o 403 de motivo ilegível ou desconhecido também (falha segura). Os dois clientes tratam o 410 do `delete` como o 404. `_friendly_gcal_error` grava texto em português para `CircuitBreakerError`. O estado segue por processo e o worker segue sem `--max-tasks-per-child`; depois do conserto isso não prende mais nada. Testes: `TestRecuperaSozinho`, `TestOQueContaComoFalha` e `TestTextoDoDisjuntor` (`test_gcal_circuit_breaker.py`, um deles quebra se o atributo privado `opened_at` sumir) e `test_delete_410_e_engolido_e_nao_abre_o_disjuntor` (`test_gcal_retry_camada_unica.py`) |
| `ART-22` | P3 | resolvido no DEF-32: (a) a (c) e parte do (d) no PR 1 (em produção desde v2026.11.23-772fd6e); o resto do (d) e (e) a (g) no PR 2 (branch `fix/def32-pr2-nova-tentativa-oauth`, 2026-11-30; não promovido). Do (d) fica o banco fora por mais que as repetições (cerca de 35 min) ou a marca que falha com outro erro de banco: a linha fica `PENDING` e sai pela receita de `gcal.spec.md` | Caminho de erro do publish com o breaker aberto e registros da nova tentativa, todos anteriores ao `ART-01` ou deixados por ele de propósito: (a) o publish enfileira a nova tentativa antes de marcar `ERROR`; se o enfileiramento falha (broker fora), nada marca `ERROR` e a linha fica em `PENDING`, sem ação na tela e com a exclusão travada; vale hoje, mas exige o breaker aberto no processo (`ART-21`) e o broker falhando naquele instante; (b) a marca de `ERROR` do publish e do cancel é feita fora da trava (`_mark_gcal_error` relê sem trava e grava sem condição) e pode apagar o `PUBLISHED` de outro publish (o reaplicar em lote enfileira sem marcar `PENDING`) ou de uma tentativa que pegou a trava logo depois, ou o `NONE` de um "Tirar do Google" que terminou no meio; aí a tentativa vê `ERROR` e traz o evento de volta, que é o CT-01 por outro caminho; (c) `ERROR` não distingue a falha do publish que enfileirou a tentativa de um cancel que falhou depois, e nesse caso a tentativa segue e republica o evento que a pessoa tentou tirar (sem ressurreição: ele nunca saiu do Google); (d) se a própria marca de `ERROR` do publish ou do cancel não grava (erro de banco), a linha fica em `PENDING` e a tentativa, quando existe, a pula com ou sem cliente; vale hoje, como o (a), mas exige o banco falhando naquele instante; (e) a falha da tentativa que passa da pré-checagem e acha a linha em `ERROR` só vai para o AuditLog, e o `gcal_last_error` da tela segue com o texto do publish; hoje o motivo é sempre o da service account, que a pessoa não resolve, e o dano de esconder um motivo que ela resolveria só chega com o #2051; (f) a desistência da tentativa não deixa AuditLog, só o `TaskResult` guarda a falha, e por um dia (o `CELERY_RESULT_EXPIRES` padrão; o beat limpa); acontece quando as 11 execuções (1 + 10 novas tentativas) caem em processo com o breaker aberto (`ART-21`); (g) a linha do tempo do evento não rotula `GCAL_RETRY_SUCCESS`: o sucesso da tentativa não aparece, e a falha aparece como mais um "Erro ao publicar no Google". A volta do evento em (b), o (c) e o sucesso de (g) ficam latentes enquanto a tentativa não tem cliente OAuth (#2051); a troca do `NONE` ou do `PUBLISHED` de outro publish por `ERROR` em (b), o (d), o (e), o (f) e a falha de (g) já podem acontecer hoje; na linha do tempo, a falha de (g) sai como "Erro ao publicar no Google", feita por "Sistema" e sem o motivo (a tela não mostra o `details`; o texto da service account fica só no AuditLog) | `tasks.py` (except do breaker em `task_publish_solicitacao_to_gcal`; `_mark_gcal_error`; `task_cancel_solicitacao_from_gcal`; `queue_gcal_sync_retry`); `serializers/solicitacao.py` (`gcal_actions` da linha do tempo) e `v2/frontend/src/pages/Dashboards/GCalDashboardPage.tsx` (`ACAO_LABELS`). Revisões do DEF-16 (13/11/2026): ERR-03, ERR-04, o resíduo do CT-01 e R2C-1 a R2C-5. Conserto sugerido: no except do publish, marcar `ERROR` antes de enfileirar e dentro de try; marcar `ERROR` sob a trava (savepoint em volta do apply) ou por UPDATE condicional ao estado lido no começo da task (não só a `PENDING`: o reaplicar em lote enfileira sem marcar `PENDING`); passar à tentativa o `gcal_last_sync_at` que o publish gravou, para ela seguir só se a linha ainda estiver como o publish a deixou; registrar a desistência; pôr `GCAL_RETRY_SUCCESS` na linha do tempo. Conserto feito de (a) a (d) (DEF-32): cada pedido de publicar, reenviar, reaplicar ou cancelar grava um identificador na linha (`Solicitacao.gcal_pedido`), com a linha travada e as pré-condições relidas, na mesma transação que enfileira a tarefa (`pedir_operacao_gcal`; com a fila fora do ar o `PENDING` é desfeito e a resposta é 503). (a) No except do publish, a marca de `ERROR` vem antes de enfileirar a nova tentativa, e a falha do enfileiramento só vai para o log. (b) `_mark_gcal_error` trava a linha em transação própria e só grava se o identificador da tarefa ainda é o da linha e ela segue em `PENDING`; o reaplicar em lote passou a marcar `PENDING`. (c) A nova tentativa leva o identificador do pedido que falhou e só age se ele ainda é o da linha: depois de um cancel que falhou, o `ERROR` é de outro pedido e ela devolve `SKIP`. (d) A marca que não grava sobe: a tarefa termina em falha ou, se foi `OperationalError` ou `InterfaceError` do Django (na prática, queda de conexão ou statement timeout de 30 s em produção; deadlock é raro), roda de novo (`autoretry_for`; no PR 1, 180 s depois, até 3 vezes). O (d) ficou parcial no PR 1: a repetição só valia quando a marca falha com esses erros (uma queda curta do banco no meio da tarefa não a pede, porque a marca abre conexão nova e grava `ERROR`); a mensagem entregue com o banco fora é confirmada sem rodar (a gravação de `STARTED` falha antes do corpo da tarefa), a falha final também confirma a mensagem (`acks_late`), e nos dois casos a linha fica `PENDING` até alguém agir pela receita de `gcal.spec.md`. Junto: a tarefa de publicar não termina em `PENDING` quando o sync devolve `SKIP`, e publicar e cancelar passaram a `acks_late` com `reject_on_worker_lost` (ISS-1970): a mensagem volta à fila se o worker morre no meio (em até 1 hora se o servidor inteiro cai), e a segunda entrega não regrava o que já foi gravado (se o processo morreu entre a escrita no Google e o commit, ela escreve de novo no mesmo evento, sem duplicar). Regras em `gcal.spec.md` («Pedido de operação no Google»). Testes: `test_gcal_pedido_de_operacao.py`, `test_gcal_batch_operations.py` e, em `test_celery_task_suite.py`, `TestGuardaDoPedido`, `TestMarcaDeErroSobTrava`, `TestErroDoPublicarENovaTentativa`, `TestFalhaDeBancoPedeNovaExecucao` e `TestPublicarNaoTerminaEmPending`. Conserto do PR 2 (30/11/2026): (d) publicar, cancelar e cancelar na agenda não gravam `STARTED` (`track_started=False`) e repetem com espera crescente (60, 120, 240, 480, 600 e 600 s, cerca de 35 min), então a mensagem entregue com o banco fora roda e repete, em vez de ser confirmada sem rodar; (e) a falha da nova tentativa marca a linha pela `_mark_gcal_error` com o estado `ERROR` (sob a trava, só se a linha segue em `ERROR` com o mesmo pedido) e grava o `PUBLISH_GCAL_ERROR` com `operation=retry`; (f) na última repetição, com o disjuntor ainda em pausa ou aberto de novo, ela desiste do mesmo jeito, com texto na linha; (g) o `GCAL_RETRY_SUCCESS` entra na linha do tempo ("Nova tentativa automática concluída", em verde) e o erro dela sai como "Erro na nova tentativa automática". Junto: a nova tentativa leva o operador e usa o cliente OAuth dele (#2051), sem cair na service account na mensagem antiga; a guarda do pedido roda antes de montar o cliente OAuth nas quatro tarefas (TD-N1); o 403 de cota e o 429 ganham texto próprio. Testes do PR 2: em `test_celery_task_suite.py`, `TestNovaTentativaOAuth`, `TestGuardaAntesDoClienteOAuth`, os novos de `TestGcalSyncRetryTask`, `TestMarcaDeErroSobTrava` e `TestFalhaDeBancoPedeNovaExecucao` (este com o tracer de verdade do worker); `test_gcal_event_detail.py` e `GCalDashboardPage.textos.test.tsx` (linha do tempo) |
| `ART-23` | P2 | aberto | Direito do titular ainda incompleto, fora do `ART-17`: (a) o dossiê não traz deslocamentos, feedbacks, notificações internas, a lotação em gerência, os planos que a pessoa coordena e as ações do DAT de que ela é responsável, e as chaves `setores` e `funcoes` saem sempre vazias (o `Usuario` não tem esses atributos); o vínculo gravado pelo admin do Django no M2M `formadores` também não entra (o formulário do admin ainda o grava; 0 linhas em produção em 13/11/2026; some com o #1666); (b) paridade acesso x apagamento: o apagamento limpa no coordenador do DAT campos que o dossiê não mostra (e-mail e telefone alternativos, observações, foto), e o comando do DPO só traz os metadados do Google com `--include-gcal`; (c) o apagamento não alcança `Participation`: a observação e o histórico de eventos ficam ligados à conta anonimizada, e a linha gravada por `guest_email` com o e-mail da pessoa sobrevive; (d) `lgpd_export --email` exporta a conta mais antiga quando o e-mail se repete e escreve o login (o CPF) no terminal | `services/lgpd_export_service.py`; `services/anonimizacao.py`; `management/commands/lgpd_export.py`. Revisão do SEG-10 (13/11/2026), achados PRV-4 a PRV-7. Conserto em PR próprio; o (c) depende de decisão com o DPO sobre o que manter do histórico (art. 16) |
| `ART-D1b` | P2 | aberto | A corrida do modal foi resolvida no lote D (PR a abrir, 2026-11-06): a resposta atrasada do coordenador A sobrescrevia a lista do B; agora `loadAlocacoes` guarda o número do pedido num ref, só o pedido mais recente grava a lista e o «carregando», e a lista é limpa ao abrir outro coordenador (teste `coordenadorAlocacoesCorrida.test.tsx`). Seguem abertos os resíduos do `M18-04` fora do lote D: o modal mostra só as 10 primeiras ações (`[:10]`) sem exibir `total_acoes`; erro de rede vira a mesma lista vazia (só `logger.error`, sem aviso); `AlocacaoRecord.uf` nunca chega (o serializer de lista não tem `uf`); N+1 latente, porque o serializer lê `projeto.projeto_geral.nome` e o `select_related` da action não inclui `projeto__projeto_geral` (até 10 queries a mais por abertura) | `views/dat_module.py:165-185`; `CoordenadoresPage.tsx:244-246` (erro) e `:237-250` (a guarda da corrida); `serializers/dat_module/dat_acao.py:82`. O teste do N+1 corrigido no #1742 não pega este caso, porque o `ProjetoFactory` deixa `projeto_geral` nulo |
| `ART-D2b` | P2 | aberto | Ações DAT, achados vizinhos do D2: `municipio_uf` não vem em nenhum serializer de `DATAcao`, e a célula mostra «Fortaleza - » e os aria-labels saem «Editar: Fortaleza - undefined · Sub X»; as colunas Carta/Contato/Reunião/Entrega leem `data_*`, que a lista não devolve, e mostram sempre «-»; `defaultOrdering '-updated_at'` não está em `ordering_fields`, e o DRF descarta a ordenação sem aviso | `AcoesPage.tsx` (colunas e `defaultOrdering`); `views/dat_module.py` (`ordering_fields`). Os mocks escondem o primeiro com `municipio_uf: 'CE'` |
| `ART-D5b` | P2 | aberto | Contraste, fora do D5: os links simples (react-router `<Link>`, mailto, Meet) ficam sem cor e sem sublinhado pelo preflight do Tailwind e se confundem com o texto (WCAG 1.4.1); cores `#1890ff` fixas, fora do token, em `SyncIndicator.tsx` (texto clicável, cerca de 3,9:1), `ComprasPage`, `ImportUploader` e Cadastros | Uma regra global de `a` no `index.css` pede decisão do dono |
| `ART-D6b` | P2 | aberto | Nova Solicitação: `lookupMunicipiosElegiveis` chama `setMunicipioLookupHasResults` dentro da própria busca. Uma resposta atrasada do projeto anterior grava esse estado depois da do projeto novo, e o aviso «Sem municípios com compra para este projeto» e o texto «Nenhum município encontrado» podem refletir o projeto antigo. O `seqRef` do `ComboBox` (D6) não alcança esse efeito | `pages/Solicitacoes/CartaoEvento.tsx:211-226` e `:342-344`. O servidor decide a regra da compra no envio: não muda poder nem dado |

**Já registrados no plano de drift documental** ([`PLAN_doc_drift_2026-08-25.md`](../plans/PLAN_doc_drift_2026-08-25.md);
só referência, o estado mora lá): os dois ADR-012; as três listas RF01–RF08; as decisões D1 e D4; a emenda
ao ADR-017 (`.claude/` deixou de ser local-only); a Fase G (G.1: os containers por slot montam worktrees
diferentes); os jobs `[required]` fora do ruleset; e o ratchet do issue-drift (27 suspeitas no baseline).

### `M12-12`: rotação da chave dos tokens do Google (FER-59, 2026-11-16)

| ID | Sev | Status | O que era | O que fechou |
|---|---|---|---|---|
| `M12-12` | P1 | resolvido (#2236, FER-59, 2026-11-16; em produção desde v2026.11.16-29ed82f, 16/11 17h07) | A rotação "zero-downtime" regravava linha a linha sem transação e sem leitura com duas chaves: o sistema no ar seguia lendo só a chave antiga até reiniciar, e um token renovado nesse intervalo ficava ilegível. O comando recebia as chaves em argv e imprimia a nova; o log trazia o e-mail de cada credencial. | `token_manager.py`: `MultiFernet` (principal `GCAL_ENCRYPTION_KEY` + `GCAL_ENCRYPTION_KEY_FALLBACKS` só para decifrar); `rotate_encryption_key()` sem argumentos, numa transação com `select_for_update`, log por `pk`. Comando sem chave em argv nem na saída. Testes: `test_gcal_key_rotation.py` (atomicidade, chave malformada, comando). O comando antigo também **quebrava em produção na 1ª credencial**: a imagem de prod só tem psycopg2 (`requirements-prod.txt`), que devolve `memoryview` para o BinaryField, e ele passava isso direto ao `Fernet.decrypt` (TypeError). Na CI e no dev isso não aparece porque o psycopg 3 entra pelo pgcli (`requirements-dev.txt`) e devolve `bytes`; o patch automático do `test_google_oauth.py` escondia o resto. O novo converte com `bytes(...)`, e `test_recifra_quando_o_banco_devolve_memoryview` simula o psycopg2 (provado: tirar a conversão o deixa vermelho). |

### Resíduos das issues fechadas em parte (auditoria das issues, 2026-11-06)

A auditoria das issues (06/11/2026) conferiu na `main` `9ae0a925` cada uma das 41 issues fechadas desde
01/09, com um verificador por issue. Treze foram corrigidas só em parte, e uma corrigida de fato (#2003)
deixou um caso vizinho. A #1635 fechou como obsoleta com três resíduos fora da letra dela. Nenhuma pede
reabrir: os resíduos entram aqui com ID `ISS-<issue>`, e a issue nova só se o dono quiser. A severidade é
desta passagem.

| ID | Sev. | Status | Achado | Evidência (`9ae0a925`) / origem e destino |
|---|---|---|---|---|
| `ISS-1635a` | P2 | aberto | `resolve_municipio` com a UF no texto («Bonito - RR»): se o par (UF, nome) não casa, o passo seguinte busca só pelo nome, ignora a UF digitada e devolve o município de outra UF quando o nome é único. Não é ambiguidade, mas grava um município que contradiz a entrada. Alcança os imports vivos de ações, cadastros DAT e eventos (só superusuário) | `services/resolvers.py`, `resolve_municipio` (passo 3 roda antes do passo 4, que respeita a UF); `test_resolve_municipio_ambiguity_2003.py` não tem o caso. Origem: #2003 (corrigida de fato) e #1635 (fechada em 06/11/2026). Destino: épico #1658 |
| `ISS-1635b` | P2 | resolvido | `export_contract`: `_municipio_index` monta um dict por `(norm(nome), uf)`. Dois municípios da mesma UF com o mesmo nome normalizado (grafia com e sem acento, ou só a caixa do nome ou da UF) colidem, o último sobrescreve o primeiro em silêncio e a linha vai para um deles sem `would_reject`. O índice de produto já detecta colisão e descarta a chave; o de município não. O apply de `municipio` conferia por `nome__iexact` e criava a cópia sem acento que o dry-run dizia `would_skip_same` | `services/export_contract_importer.py`, `_municipio_index` (todos os chamadores (22 depois do #2210) no importer, não 9). Origem: #1635 (fechada em 06/11/2026). Destino: épico #1658. **Resolvido em 10/11/2026** (#2210, Refs #1658): chave repetida levanta `ValueError` com as ids e a execução inteira para (decisão registrada em `imports.spec.md`, mais estrita que o "aborta a linha" do #1658); o classify e o apply de `municipio` usam o mesmo índice. Produção medida em 10/11: zero chaves repetidas em 5.581 municípios. `tests/test_export_contract_importer_municipio_repetido.py` |
| `ISS-1635c` | P2 | aberto | `export_contract`, `dat_compra`: `produto_codigo` que não liga (ausente ou ambíguo) grava `produto` NULL sem contar no dry-run; o docstring do teste promete o SKU ausente «contado, não inventado», e nada conta. O caminho do código ambíguo (`_ambiguous_codes`) não tem teste | `test_export_contract_importer_dat_compra.py`, `test_apply_dat_compra_liga_produto_por_codigo_normalizando_zero`; `reject_reasons` do dry-run do `dat_compra` sem entrada para produto não ligado. Origem: #1635 (fechada em 06/11/2026) |
| `ISS-1957` | P2 | descartado: refutado na conferência de 06/11 | `PlanoFormacoesViewSet.stats`: `por_projeto` e `por_uf` usam `Count("id")` sem `distinct=True`. Com `?search=`, a junção do M2M `coordenadores` vira LEFT OUTER e cada plano co-liderado conta duas vezes. Nenhuma tela lê esses campos hoje; só quem consome a API direto vê | **Refutado em 06/11/2026:** a busca no M2M não duplica a contagem. `views/plano_formacoes.py:108` põe `coordenadores__first_name`/`__last_name` (M2M) em `search_fields` e `:193` faz o `stats` partir de `self.filter_queryset`; no DRF, `rest_framework/filters.py:160-165` (`SearchFilter.filter_queryset`; 3.17.2 no container de dev, 3.18.2 no `requirements.txt`) vê o campo M2M (`must_call_distinct`) e troca o filtro por `base.filter(Exists(...))`, então a junção do M2M fica só no subselect. O SQL de `por_projeto` com `?search=`, gerado na conferência sem executar, tem no FROM externo só o `INNER JOIN` de `core_projeto`. O `.distinct()` do queryset (`:103`) só desduplica as linhas do `list`. Origem: #1957 (fechada em 03/09/2026). Nada a consertar |
| `ISS-1651` | P2 | aberto | Lost update visto na tela: em DATRegistro, DATCompra e ProjetoGeral o front manda o formulário inteiro no PATCH, e o segundo a salvar apaga o que o primeiro gravou, com 200 e sem aviso. O `LockOnWriteMixin` só serializa a janela no servidor. Falta concorrência otimista (`updated_at` ou versão no PATCH → 409) ou PATCH só com os campos alterados, e um teste de corrida real (threads + PG) | `DATRegistrosPage.tsx` (`buildDATRegistroPayload`), `ComprasPage.tsx` (`buildCompraPayload`), `ProjetosGeraisPage.tsx`; `test_dat_lost_update_lock.py` cobre só a estrutura. Os outros `ModelViewSet` seguem sem o mixin. Origem: #1651 (corrigida em parte; fechada em 15/09/2026). Liga com `M15-08`/`M16-04`, épico #1665 |
| `ISS-1620` | P2 | resolvido | Reimport de eventos pela tela: uma linha já importada que volta com um formador a mais cai em `_reimport_existing`, e `_sync_participations` cria a `Participation` num evento aprovado futuro sem `check_solicitacao_availability` nem `lock_participants`. É o double-booking silencioso do `M08-12`, pelo caminho de atualização. Faltam também os testes de lock no import e de conflito no dry-run, e a tela mostra a pendência `availability` como «Linha N: [availability]», sem motivo nem participantes | `services/eventos_import.py`, `_reimport_existing` e `_sync_participations` (o gate só roda no caminho de linha nova); `ops.ts`, `normalizeImportResponse`. O endpoint é só do superusuário desde 02/10. Origem: #1620 (corrigida em parte; fechada em 14/09/2026). Resolvido por remoção: a rota `POST /api/solicitacoes/import/` e o cartão da tela saíram no #1628 (07/11/2026) |
| `ISS-1615` | P2 | aberto | Upload HTTP de equipe-gerencia diverge do `export_contract`: `_process_row` traduz o setor pelo `SETOR_MAPPING` antes de `_resolve_gerencia` e mata o fallback por rótulo cru («Ed Financeira» vira pendência `setor_missing`, sem vínculo); não rejeita gerência inativa nem «Outros», ao contrário de `_gerencia_da_linha`; não há constraint de banco, só a validação de aplicação do #2176. Falta o teste parametrizado Brincando/Ed Financeira pelo endpoint | `services/equipe_gerencia_import.py`, `_process_row` e `_resolve_gerencia`; `services/export_contract_importer.py`, `_gerencia_da_linha`. Origem: #1615 (corrigida em parte; fechada em 14/09/2026). Destino: épico #1658 |
| `ISS-1165` | P2 | aberto | A jornada E2E J14 (gerente com vínculo cria pela tela e vê em Minhas Solicitações) não foi escrita; o caso «grupo Gerente sem vínculo → 403 no create» só tem o teste análogo do Coordenador | Matriz de jornadas do frontend (J14 «não escrita»); os journeys saíram do repositório em 15/12/2026. Origem: #1165 (corrigida em parte; fechada em 19/10/2026, com cobertura só de backend aceita pelo dono). Escrever ou registrar o descarte |
| `ISS-1983` | P2 | aberto | `valor_total` em `GET /api/dat/compras/stats/` e no dashboard de compras soma `valor_unitario × quantidade`, e o import não grava `valor_unitario` (nem a tela de Compras, desde 18/12/2026): o número dá 0 ou parcial para quem lê a API direto (o dff-sistema vai ler). O card da tela saiu no #1986; o botão morto «Exportar para CSV» do Dashboard Geral sai no PR #2182 (G20) | `views/dat_module.py` (stats e dashboard de compras); `serializers/dat_module/dat_compra.py` (`valor_total`). Origem: #1983 (corrigida em parte; fechada em 09/09/2026). Tirar o campo ou rotulá-lo como parcial |
| `ISS-1914` | P2 | aberto | Campos sem entrada pela tela: `Municipio.latitude`/`longitude` fora do `MunicipioSerializer` (município sem coordenada some do Mapa e não tem conserto pela UI); `Projeto.descricao` fora do `ProjetoSerializer` (expor ou remover) | `serializers/organizacao.py`, `MunicipioSerializer` e `ProjetoSerializer`; `views/metrics/map_metrics.py` lê lat/long. Origem: #1914 (corrigida em parte; fechada em 01/09/2026) |
| `ISS-1639` | P2 | aberto | Status DAT Registros: o teste de contrato compara as opções da UI com uma cópia escrita à mão dos choices, e não pega mudança no backend; faltam PATCH parametrizado com os valores da UI e o teste de render das colunas Chaves e Status Turma com `erro`; `constants.tsx`, `dat.spec.md` e `pages.spec.md` citam `statusOptionsContract.test.ts`, que não existe (o real é `statusContract.test.tsx`). Levantamento só leitura em produção dos registros salvos `pendente` antes do fix não foi feito | `DATRegistros/constants.tsx`; `DATRegistros/__tests__/statusContract.test.tsx`. Origem: #1639 (corrigida em parte; fechada em 11/09/2026). Destino: épico #1655 |
| `ISS-1293` | P2 | aberto | `GoogleIntegrationCard`: depois de salvar um calendário, o texto «Usando calendário principal por padrão» continua na tela, porque lê `status.defaultCalendarId`, que não é atualizado; nenhum teste exercita `POST /integrations/google/select-calendar/`; o sentinela `'primary'` como valor do Select provavelmente aparece cru com o calendarList real (deduzido do código) | `components/google/GoogleIntegrationCard.tsx`, `handleCalendarChange`. Só Controle e Super veem o card. Origem: #1293 (corrigida em parte; fechada em 16/10/2026) |
| `ISS-2069` | P2 | aberto | Publicação no Google, UX: o motivo do Publicar desabilitado fica só no aviso do topo, e quando só o card de reconexão explica não há `aria-describedby`; a linha `PENDING` volta a «Publicando…» para atualizar e remover depois de recarregar, em outra aba e sempre na Pré-Agenda (o backend não diz qual ação está em voo); a sessão encerrada pelo servidor recarrega a mesma URL (`handleSessaoEncerrada`, `window.location.reload()`), e quem entra depois cai na rota de quem saiu; a edição de solicitação valida só por toast | `PublicacaoSetorPage.tsx`; `utils/gcalRowActions.ts` (`PENDING: 'Publicando…'`); `App.tsx`, `handleSessaoEncerrada`; `EditSolicitacaoPage.tsx`. Origem: #2069 (corrigida em parte; fechada em 05/11/2026) |
| `ISS-2039` | P2 | aberto | `POST /api/gcal/publish-batch/` segue registrado sem chamador no front e sem decisão (ligar à tela ou depreciar e remover); se o `.delay()` falhar (broker fora), a linha fica `PENDING` em vez de `ERROR` | `urls.py` (`gcal-publish-batch`); `views_gcal/batch.py`. Origem: #2039 (corrigida em parte; fechada em 19/10/2026) |

**Não são defeito, ficam só como nota.** #1899 (corrigida no código, fechada em 17/10/2026): a adoção do
Event ID ainda não rodou (0 eventos adotados em 06/11); a proteção contra duplicata dos eventos futuros
publicados pela planilha só vale depois dela, na virada (G24, plano da virada). #1984: o hub `/controle`
saiu em 27/11/2026 (decisão do dono: repetia o submenu; os totais estão em cada lista), e com ele o `Promise.all`
que zerava o painel numa 403 isolada. #2039,
lado operacional: conferir que as contas do Controle reconectaram o Google e treinar o Controle não está em
nenhum rastreador da liberação.

## Reconciliação de 2026-08-28 (round-trip / entrada-direta)

Duas auditorias por fan-out sobre o `HEAD 4914cf88`: **cobertura** (página×dado×endpoint, as 46
rotas de `AppRoutes.tsx`) e **round-trip** (`form → write-serializer → model → read/List-serializer
→ tela`, ~20 entidades). Motivadas pela meta "todos os dados aparecendo nos campos certos, por
import E por entrada direta". Método: cada achado é hipótese com file:line; os graves (🔴 de perda
ativa) foram **re-verificados adversarialmente** antes de virar issue, e **cruzados contra os
M-codes existentes** — o crosscheck evitou ~8 issues duplicadas (a maioria dos ~15 achados de
round-trip já eram M-codes abertos). `resolvido` = mergeado; nada promovido a `em prod`.

**Re-confirmados VIVOS (M-codes existentes; evidência fresca 2026-08-28):**

| ID | Achado | Evidência 2026-08-28 (file:line) | Issue |
|---|---|---|---|
| `M18-05` | DATCoordenador `data_admissao` ~~zerada a CADA edição~~ → **resolvido #1917** (List expõe `data_admissao`) | List omitia (`serializers/dat_module/dat_coordenador.py:64-85`) → `CoordenadoresPage.tsx:234` setava null | #1654 (épico) · #1917 ✅ |
| `M15-09` | DATCompra ~~editar vaza FK entre registros~~ → **resolvido #1917/#1919** (List expõe ids) | List omitia ids (`dat_module/dat_compra.py:128-150`) | #1636 ✅ (fechado) |
| `M10-05` | Solicitacao: ~~COORD_ACOMPANHA~~ (editável desde #2164, 2026-11-03) / convidado por e-mail não editável e id inválido ignorado em silêncio | `_update_formadores` (`views_solicitacao.py:1142`) reconcilia só por id (`formador_ids`/`coord_acompanha_ids`); `formador_emails` só no create (`:880`) | #1627 |
| `M15-10`/FE↔BE | ~~dangling form fields (form≠serializer)~~ → **resolvido**: DATCadastro `link_*` e os Form.Items `area`/`observacoes` de DATAcao saíram no #1920 (`e95d6545`); das colunas Área/Observações de DATAcao, que sobraram na tabela, a Área sai no lote D e a Observações passa a ler `observacao_carta` (`ART-D2`, PR a abrir, 2026-11-06). Não muda o `M15-10` canônico (Compras Fase B, #1637) | `CadastrosPage.tsx` sem `link_*`; `AcoesPage.tsx` sem `area`/`observacoes` e com `observacao_carta` depois do lote D | épico #1655 (segue OPEN) |
| SSOT-part. | ~~`Solicitacao.coordenador` FK nunca capturado~~ (gravável e salvo no create: `serializers/solicitacao.py:143`, `views_solicitacao.py:653`) + M2M `formadores` morto (ninguém grava; a descrição do Google lê `Participation` desde #2157; a exportação LGPD passou a ler `Participation` no `ART-17`; fora o admin do Django, que ainda mostra e grava o campo, ele ficou sem leitor nem escrita, e a remoção fica no #1666) | `services/gcal/payload.py:219-226`; `models/solicitacao.py` (campo `formadores`); `admin.py` (`SolicitacaoAdmin`) | épico #1666 |

**Novos (confirmados por reprodução; issue criada; milestone #22):**

| Achado | Verificação | Issue |
|---|---|---|
| `_compute_external_hash` OMITE segmento → 156 eventos colapsam; **MATERIALIZADO no golden (controle positivo 6/6)** | `eventos_import.py:345` (recipe); medido no golden (RELAY 45-48) | **#1915** — **fix**: `segmento` na chave natural + migração `0101` (re-hash UTC→Fortaleza); **recuperação** dos 156 via re-import segue gated (autorização + dry-run verde) |
| ~~`ano` fora de form/serializer → UI-create cai em `ano=NULL` → 2º create colide (400)~~ → **resolvido** por #1925 (BE: `ano` gravável nos write-serializers) + #1927 (FE: input Ano nos forms de create) | DATRegistro/Cadastro/Acao | #1912 |
| edição inline de Acompanhamento/Prova morta (backend pronto, front não liga `onClick`) | `PlanoFormacoesPage.tsx:69-70` | **#1913** — **fix** (front liga o `onClick` de Acompanhamento/Prova; célula clicável com label): PR #1922 |
| ~~`setor_canonico`/`Projeto.setor`/`ProjetoGeral` sem entrada-direta~~ → **resolvido**: conferência de `setor_canonico` (#1930) + `setor_canonico_confianca` read-only + `Projeto.setor` gravável (split anti-M17, #1934) + CRUD de Projetos Gerais (#1928) | `serializers/organizacao.py`; migração 0102 | #1914 ✅ |

O achado do hash (#1915) atualiza a memória `hash-dedup-key-must-cover-natural-key` de **latente**
para **materializado no golden**. Segue **não sendo verificação de deploy**.

## Reconciliação de 2026-08-25 (`HEAD 1615adce`)

O arquivo não era tocado desde `2ba54e95` (2026-08-19). Entre aquele commit e o `HEAD`
entraram **74 commits, 27 deles `fix(...)`**, e **nenhum** atualizou este documento. Esta
passagem só reconciliou o registro; não corrigiu código.

**Método, por ID marcado `aberto` ou `parcial`:** (1) estado da issue via
`gh issue view <N> --json state`; (2) estado do código via `git log --grep="<ID>"` e leitura do
artefato citado; (3) os dois são registrados separadamente porque **divergem**.

**Limite herdado, mantido:** isto continua sendo reconciliação de código e histórico Git.
`resolvido` aqui significa *mergeado na `main`* — **não** significa `em prod`. Nenhum item foi
promovido a `em prod` nesta passagem, e o último snapshot de produção confirmado segue sendo
`32f2717a` (2026-07-20).

### Contradição interna corrigida

Até esta passagem, os **7 IDs reclassificados na passagem V0** continuavam lendo `aberto` na
coluna `Status` da fila adjudicada: `M12-15` e `M03-03`, que o próprio arquivo declarava
`resolvido`, e `M12-19`, `M15-02`, `M15-03`, `M23-02`, `M05-03`, declarados `parcial`. Quem lesse
só a tabela — o modo normal de consumo — recebia `aberto` para dois achados que o mesmo arquivo
dizia estarem fechados. A coluna `Status` agora reflete o veredito.

### Mudaram de estado: 31 IDs

A coluna **Issue** registra o estado no GitHub; a coluna **Commit** registra o estado do código.
Onde a issue é um épico que cobre outros IDs, ela pode seguir OPEN com o ID já fechado.

| ID | Sev. | Veredito do árbitro (2026-08-19) | Estado do código (`1615adce`) | Commit (data) | Issue |
|---|---|---|---|---|---|
| `M01-01` | P2 | LIVE | resolvido | `ab51c4e4` (2026-08-20) | #1660 CLOSED |
| `M01-07` | P1 | LIVE | resolvido | `56851f53` (2026-08-20) | #1612 CLOSED |
| `M03-02` | P2 | LIVE | resolvido | `5b240621` (2026-08-20) | #1648 CLOSED |
| `M03-03` | P1 | resolvido (só no texto) | resolvido | `20acfd2c` (2026-08-18) | #1614 CLOSED |
| `M03-10` | P2 | parcial (2026-08-17) | resolvido | `e60bc32f`+`0dc018e4` (2026-08-18) | #1657 CLOSED |
| `M05-03` | P2 | parcial | resolvido | `695a5309` (2026-08-21) | #1667 CLOSED |
| `M06-04` | P2 | LIVE | resolvido | `88626736` (2026-08-19) | #1661 CLOSED |
| `M07-01` | P1 | LIVE | resolvido | `9c86cbb3` (2026-08-19) | #1616 CLOSED |
| `M07-02` | P1 | LIVE | resolvido | `9c86cbb3` (2026-08-19) | #1617 CLOSED |
| `M07-03` | P1 | parcial (2026-08-17) | resolvido | `ae7c551b` (2026-08-18) | #1618 CLOSED |
| `M08-01` | P1 | LIVE | resolvido | `c2ff044f` (2026-08-19) | #1619 CLOSED |
| `M08-07` | P2 | LIVE | resolvido | `74e6cc34` (2026-08-21) | #1664 OPEN (épico) |
| `M08-09` | P2 | LIVE | resolvido | `b0529225` (2026-08-21) | #1664 OPEN (épico) |
| `M09-06` | P1 | parcial (2026-08-17) | resolvido | `090c3616` (2026-08-18) | #1622 CLOSED |
| `M10-01` | P1 | LIVE | resolvido (voltou para a aprovadora por vínculo no B1: §Escopo da aprovadora por vínculo) | `ef88f5e8` (2026-08-20) | #1623 CLOSED |
| `M10-02` | P1 | LIVE | resolvido | `591703b7` (2026-08-19) | #1624 CLOSED |
| `M10-03` | P1 | LIVE | resolvido | `b73ffc40` (2026-08-19) | #1625 CLOSED |
| `M10-04` | P1 | LIVE | **resolvido** | `f235bfdf` (shape) + `#2033` (2026-09-15; escopo do alvo por SETOR: participante) | #1626 CLOSED |
| `M11-04` | P2 | LIVE | resolvido | `eed431da` (2026-08-19) | #1650 CLOSED |
| `M12-15` | P2 | resolvido (só no texto) | resolvido | `ef41aa95` (2026-08-19) | #1652 CLOSED |
| `M12-19` | P1 | parcial (residual: publish tratava HTTP 202 como concluído) | resolvido | `c1397fe3` (2026-08-20) | #1629 CLOSED |
| `M14-01` | P2 | LIVE | **parcial** → **resolvido** no PR 9 (P9-3, `db5e65b9`, 2026-10-16) | `d8ab6f05` (2026-08-24; vigência) + `db5e65b9` (#2113; papel G/C/A em gerência ativa) | #1656 OPEN (épico) |
| `M14-02` | P1 | LIVE | resolvido | `7a29af71` (2026-08-20) | #1630 CLOSED |
| `M14-03` | P2 | LIVE | resolvido | `7e8af047` (2026-08-21) | #1663 OPEN (épico) |
| `M15-02` | P1 | parcial | **parcial** (inalterado) | `67085a57` (2026-08-19) | #1632 OPEN |
| `M15-03` | P1 | parcial | **parcial** → **resolvido** por remoção (a `Compra` foi apagada, #2180, 2026-11-06) | `cdc5730c` (2026-08-19) + `e160d974` (2026-11-06) | #1633 fechada como obsoleta (o CM1 segue em `ART-03` e na #2189) |
| `M16-07` | P1 | parcial (2026-08-17) | resolvido | `03158a0a` (2026-08-18) | #1638 CLOSED |
| `M18-06` | P2 | LIVE | resolvido | `59c64140` (2026-08-20) | #1653 CLOSED |
| `M23-02` | P1 | parcial (resíduo teórico) | **parcial** (inalterado) | `e60bc32f`+`0dc018e4` (2026-08-18) | #1644 CLOSED |
| `M26-02` | P1 | LIVE | resolvido | `e4c2d22b` (2026-08-21) | #1645 CLOSED |
| `M27-24` | P1 | LIVE | resolvido | `88626736` (2026-08-19) | #1647 CLOSED |

Nove desses 31 são só correção de contradição do registro: `M03-03`, `M12-15`, `M15-02`,
`M15-03` e `M23-02` já tinham veredito na passagem V0 e a tabela contradizia o texto;
`M03-10`, `M07-03`, `M09-06` e `M16-07` eram parciais de 2026-08-17 nunca reabertos. Os outros
**22** são mudança real de estado do código depois do corte da V0.

### Residuais que sustentam os `parcial` desta leva

- **`M10-04`** — rebaixado de `resolvido` para `parcial` na revisão de 2026-08-25, porque
  `f235bfdf` (#1778, 2026-08-20) validou o **shape**, nunca o alvo. `_ExtraParticipantsSerializer`
  (`v2/backend/apps/core/views_solicitacao.py:53-77`) limita cada lista a 200 itens, exige inteiro
  positivo em `formador_ids`/`coord_acompanha_ids` e e-mail válido nos `*_emails`, e
  `_create_participants` passou a filtrar `is_active=True` (`views_solicitacao.py:378` e `:384`).
  O caminho de **UPDATE** (`_update_formadores`) foi blindado em duas etapas: `is_active` no PATCH
  (#1656/D6) e, na Wave 4 (2026-09-15), a validação de shape pelo mesmo `_ExtraParticipantsSerializer`
  do create — antes disso `{"formador_ids": "abc"}` era iterado cru e estourava 500 no `id__in`, sem
  `max_length`. Com isso o "sem limite e estoura 500" está fechado no create **e** no update.
  O escopo do alvo por participante foi fechado em **#2033** (2026-09-15): `participants_out_of_setor`
  (`services/solicitacao_scope.py`) barra formador/coord de outro **setor** (`Gerencia.setor_canonico`
  via `EquipeGerencia.vigentes_em()`), ligado no create (`_create_participants`), no update
  (`_update_formadores`) e no lookup (`/lookup/usuarios/`, FE já filtrado — sem tocar FE). Regra medida
  em prod (agregado, sem PII): cross-setor = 3/4.873 (0,1%), todos da Superintendência (isenta via
  `user_is_solicitacao_global`); coordenador regular = 0 casos. Global/privilegiado isento; criador sem
  setor = fail-open. Guests por e-mail (externos) seguem fora do escopo por design. ⚑A regra ancora no
  **setor do criador**, não na "gerência do projeto": a medição mostrou `Projeto.gerencia` VAZIO em prod
  (só `dev_tools` seta, CP-08). **Superado no PR 9 das permissões (16/10/2026):** com `Projeto.gerencia` preenchido
  em produção (0 projetos ativos sem gerência), a regra passou a ser a gerência do projeto do evento
  (`participantes_fora_da_gerencia`, P9-5) e o setor deixou de dar escopo (lint V006); C9 (gestora vendo
  gerência onde só é formadora) fechado. **M10-04 resolvido no código**; a completude do enforcement em prod
  depende do backfill dos vínculos `EquipeGerencia` faltantes (S0). O escopo de **projeto** e o
  `can_act_on` central seguem no épico #1656.
- **`M14-01`** — **resolvido no PR 9 (P9-3, `db5e65b9`/#2113, 2026-10-16).** `d8ab6f05` (#1824)
  tinha fechado só o ramo de vigência (ex-membro expirado perde o gate). Desde o PR 9,
  `HasSectorAccess` (`rbac/permissions.py`) lê `EquipeGerencia.gerencias_de_atuacao`: só conta papel
  GERENTE/COORDENADOR/APOIO (`EquipeGerencia.PAPEIS_DE_ATUACAO`) vigente em gerência **ativa**
  (`gerencias_com_papel` filtra `gerencia__ativo=True`). FORMADOR sozinho não abre; sem `gerencia_id`
  exige ao menos uma gerência de atuação; com `gerencia_id` exige que ela esteja no conjunto. Os dois
  ramos do título (papel e `ativo`) estão fechados. Teste: `test_c9_grade_de_B_403_e_de_A_200`
  (`tests/test_rbac_escopo_por_papel.py`). O épico #1656 segue aberto pelo escopo de **projeto** e
  pelo `can_act_on` central.
- **`M15-02`** — `CHECK`-constraint numérico no banco (utilizada≤quantidade, valor≥0) aplicado na
  migração `0110` (dev: 0 violações; ≥0 já vinha do `PositiveIntegerField`). Resta o DB-enforcement de
  item-vazio/produto-de-outro-projeto (hoje só no serializer; produto-de-outro-projeto não é expressável
  como `CHECK` simples). A **NK/`UniqueConstraint`** foi **descartada por medição**: dev tem 196 grupos
  com mesma (município, projeto, produto, ano) — compra inicial vs adicional 1/2/3 são linhas legítimas
  e o histórico importado do sheets.banco não tinha id de compra/nota → não há chave natural a impor.
- **`M15-03`** — sem mudança desde a V0. Falta identidade natural-key + `UniqueConstraint` (mesma
  ressalva de NK acima: o dado não sustenta uma chave natural única em DATCompra). **Superado em 2026-11-06:**
  resolvido por remoção, a `Compra` foi apagada (`e160d974`, #2180).
- **`M23-02`** — issue #1644 está CLOSED e a redação de CPF existe na escrita e na leitura, mas o
  veredito de 2026-08-19 registrou resíduo teórico (username não-CPF por design). Mantido
  `parcial` porque **quem baixou o status foi o árbitro**, com a evidência à mão; promover a
  `resolvido` aqui seria sobrescrever um veredito sem prova nova.
- **`M15-10`** — inalterado desde 2026-08-17: só a Fase A (`8818c6b5`, 2026-08-11, e `2cc6a380`,
  2026-08-12); issue #1637 segue OPEN e a Fase B continua sem desenho.

### Seguem `aberto`: 11 IDs

Issue OPEN **e** nenhum commit citando o ID ou a issue (`M04-05` saiu: **resolvido em #1852**, parse `dry_run` fail-closed; `M02-09` saiu: **resolvido** (issue #1613 — resolvers rejeitam ambiguidade + norm simétrica no import DAT); ambos posteriores a esta reconciliação):

`M14-05` (`M08-12`/`M10-07` #2021 · `M04-01` #2022 · `M05-07` #2108 · `M10-06` #2157 saíram: resolvidos; `M09-05` saiu para `parcial` com o #2112 e `M10-05` com o #2164; todos posteriores a esta reconciliação)
`M17-01` `M26-03` (`M18-05` saiu: resolvido em #2020; `M15-09` (#1917/#1919) e `M16-04` (`LockOnWriteMixin`) saíram: resolvidos; `M15-04` e `M15-05` saíram: resolvidos por remoção, o import de compras saiu no #2178 e a `Compra` no #2180; `M15-08` saiu para `parcial` (`LockOnWriteMixin`; NK descartada por medição); `M22-14` saiu para `parcial` com #1929/#2011/#2016, resta o residual de #1643; todos posteriores a esta reconciliação)

Amostra reverificada no artefato, não só por ausência de commit:

- `M04-05` — ✅ **resolvido em #1852** (posterior a esta reconciliação): o parse migrou para o
  helper fail-closed `apps.core.imports.request_params.parse_dry_run` nos 12 sítios; valor
  desconhecido (`dry_run=maybe`) agora permanece em dry-run (preview), não mais APPLY.
- `M16-04` — **RESOLVIDO**: `LockOnWriteMixin` (`apps/core/views/mixins.py`) aplica `select_for_update(of=("self",))`
  em métodos de escrita + `atomic()` no `update`/`destroy`; ligado em DATCompra, DATRegistro e ProjetoGeral.
  O lost update por PATCH concorrente deixou de ocorrer nesses viewsets.
- `M26-03` — `v2/infra/scripts/test_dr.sh` não é tocado desde `aac283c8` (#1006) e não menciona
  `.age`. A cobertura de `.age` ficou toda em `v2/infra/scripts/tests/restore_db.bats`, que é
  outro artefato e não é o round-trip de DR ponta a ponta que o ID pede.
- `M04-01` — `v2/backend/apps/core/services/equipe_gerencia_import.py` mudou por `d8ab6f05`
  (2026-08-24) e **só** por vigência de vínculo (`valid_from`/`valid_to`); antes dele o arquivo
  estava parado desde `9e7642c6` (2026-07-30). `28db1498` (2026-08-25) resolve coordenador por CPF,
  mas em `export_contract_importer.py` e `controle_acoes_import.py` — **não toca** este arquivo
  (`git show --stat --format="" 28db1498`). A duplicação de Gerência não foi tocada por nenhum dos
  dois. Exemplo de por que "arquivo mudou" não é "achado fechado".
- `M10-05` — o commit de `M10-04` (`f235bfdf`) declara no corpo que a reconciliação de
  participantes no update fica **fora do escopo**. Ausência de fix confirmada pela própria PR.

**Total acionável por código (não deploy): 25** — 19 `aberto` + 6 `parcial`
(`M10-04`, `M14-01`, `M15-02`, `M15-03`, `M15-10`, `M23-02`). Era 45 no corte de 2026-08-19.

### Divergência de severidade com a auditoria-mãe — observada, não resolvida

O árbitro já declara que "as severidades daquele relatório não valem: valem as desta tabela", e
diverge da auditoria de 2026-07-17 na severidade de **27 dos 61 achados**. Esta passagem
**não mexeu em nenhuma severidade** e não tentou reconciliar as duas escalas. Onde a divergência
ficou mais visível: o quadro `M07-01`/`M07-02` (P1 com uma pergunta P0 deixada em aberto, agora
sem urgência porque o mecanismo foi fechado) e os `M26-0x`, que aqui são P1 mas pendem do épico
#1662, classificado P0. Fica para uma passagem própria, com o critério de severidade explicitado
antes de qualquer reclassificação.

## Legenda de status

| Status | Significado |
|---|---|
| `aberto` | o último corte confirmou o defeito e não há correção registrada; pode exigir nova revalidação |
| `em andamento` | PR aberta |
| `parcial` | o sintoma principal foi mitigado, mas há residual funcional, de cobertura ou de dados |
| `resolvido` | corrigido e mergeado — anote o commit e a data |
| `em prod` | correção deployada e verificada em produção |
| `descartado` | reclassificado ou refutado depois — anote o porquê |

## Fila adjudicada — status reconciliado em 2026-08-25 (`HEAD 1615adce`)

A coluna `Status` é o estado **do código na `main`**; nenhuma linha afirma estado de produção.
A coluna `Issue` traz o número da issue e — **onde o estado foi conferido nesta passagem** — o
estado dela no GitHub, porque os dois divergem: um épico pode seguir OPEN com o ID já fechado
(`M08-07`, `M08-09`, `M14-03`), e uma issue pode estar CLOSED com residual registrado aqui
(`M23-02`).

**Alcance real da conferência, para não prometer mais do que foi feito.** O método desta passagem
rodou `gh issue view` **apenas** nos IDs marcados `aberto` ou `parcial` e nos reclassificados. As
**11** linhas que já estavam `resolvido` antes dela não foram reconferidas e por isso trazem só o
número, sem `(OPEN)`/`(CLOSED)`: `M03-01`, `M26-01`, `M03-11`, `M05-05`, `M10-08`, `M15-11`,
`M16-08`, `M17-02`, `M19-01`, `M19-02` e `M19-03`. Célula sem estado significa **não conferido
neste corte** — não "sem issue" e não "issue aberta".

`Resolvido em` cita commit **e** data — linha sem os dois não é `resolvido`. Célula com mais de um
commit traz a data **de cada commit**, porque eles podem estar a semanas de distância (em `M05-03`,
`35b6b112` é de 2026-07-18 e `695a5309` de 2026-08-21).

| ID | Sev. | Status | Título | Ator real | Issue | Resolvido em |
|---|---|---|---|---|---|---|
| `M03-01` | **P0** | resolvido | rbac/imports: import de usuários permite auto-escalação a Gerente+Superintendência | DAT (3 contas ativas no censo de 2026-07-20) | #1610 | `e2b7c528` (2026-07-30) |
| `M26-01` | **P0** | resolvido | infra/DR: restore_db.sh roda `gzip -t` antes de decifrar e rejeita todo backup .age de produção | Operador/SRE com acesso à VM de banco | #1611 | `815b1afc` (2026-08-10) |
| `M01-07` | **P1** | resolvido | rbac/admin: salvar grupo revoga membros alem dos 100 primeiros (paginador global ignora page_si… | Superuser (1 ativo em prod) para a perda de dados no editor de grupos … | #1612 (CLOSED) | `56851f53` (2026-08-20) |
| `M02-09` | **P1** | **resolvido** | imports/resolvers: rejeitar ambiguidade em vez de escolher com .first(), e corrigir normalizaçã… | DAT (3 ativos) e Superintendência (1 ativo) + superuser (1). Os endpoi… | #1613 | `resolve_projeto`/`resolve_tipo_evento` rejeitam ambiguidade (`_pick_unique`) + import DAT usa `resolve_projeto` (norm simétrica). Substring de PESSOA (`resolve_user_by_name`) resolvida depois em #1929 (`M22-14`, hoje parcial pelo residual de #1643) |
| `M03-03` | **P1** | resolvido | auth: lockout e throttle de login sao evadiveis por grafia do CPF e por sessao autenticada | Qualquer um dos 148 usuarios ativos autenticados (nenhum grupo necessa… | #1614 (CLOSED) | `20acfd2c` (2026-08-18) |
| `M03-11` | **P2** | resolvido | frontend/auth: `checkAuth` e o boot (App.tsx) deslogam a sessão em QUALQUER erro (5xx/rede), não só 401/403 — um blip transitório manda um usuário com cookie válido para a tela de login (auditoria dinâmica 2026-08-17, F2). Fix: `checkAuth` relança erro não-auth; App mostra tela de erro com retry; `UsuariosPage` fail-closed | Qualquer usuário autenticado (o boot roda em todo carregamento da app) | #1741 | `fc99e971` (2026-08-18) |
| `M04-01` | **P1** | resolvido | imports/equipe-gerencia: ~~import cria Gerência duplicada por rótulo~~ → `_resolve_gerencia` resolve-only, miss → pendência (catálogo é SSOT); desde o #2104 (`6ee72b7c`) o export_contract --apply também não cria gerência. Resíduo do upload HTTP em `ISS-1615` | DAT (3 membros ativos nao-superuser) + superuser (1). O endpoint POST … | #1615 | #2022 (2026-09-14) |
| `M07-01` | **P1** | resolvido | rbac/admin: DAT faz takeover de conta aprovadora (senha, desativação e hard delete) | — | #1616 (CLOSED) | `9c86cbb3` (2026-08-19) |
| `M07-02` | **P1** | resolvido | RBAC/admin de usuarios: DAT faz takeover de conta aprovadora (senha, e-mail, desativacao e hard… | DAT — 3 membros ativos nao-superuser. Probe confirma que DAT e o UNICO… | #1617 (CLOSED) | `9c86cbb3` (2026-08-19); **proteção retirada por decisão do dono em 16/10/2026** (S4 do PR 10: o DAT administra todas as contas menos a de superusuário). No lugar: segregação por histórico (PA-02), AuditLog na transação e troca obrigatória da senha redefinida |
| `M07-03` | **P1** | resolvido | RBAC/Auditoria: registrar AuditLog em todas as mutações de identidade do UsuarioAdminViewSet | 3 usuários ativos do grupo DAT no censo de 2026-07-20 | #1618 (CLOSED) | `2a50e874` (2026-07-31)+`ae7c551b` (2026-08-18) |
| `M08-01` | **P1** | resolvido | disponibilidade: PATCH transfere bloqueio aprovado para usuário arbitrário, sem policy nem Audi… | — | #1619 (CLOSED) | `c2ff044f` (2026-08-19) |
| `M08-12` | **P1** | resolvido | imports/eventos: ~~grava aprovada sem gate de disponibilidade~~ → gate RD-01..08 (+advisory lock) p/ evento FUTURO; histórico entra sem checar (decisão do dono) | Grupo DAT (3 membros ativos nao-superuser) + 1 superuser ativo. `Permi… | #1620 | #2021 (2026-09-14) |
| `M09-05` | **P1** | resolvido | Deslocamentos: ~~UI exige delegacao que o backend nega — Coordenador nao consegue registrar nenhu…~~ → fechado no PR 8 (#2112): sem alvo de delegação o POST grava para quem está logado, e GERENTE/COORDENADOR vigentes delegam para os FORMADOR da própria gerência (`user_can_delegate_deslocamento`, `GET /api/deslocamentos/alvos/`). O resto também entrou: `pode_editar` por linha e docstring de `api/deslocamentos.ts` (#2175, `2e961521`); o Formador sem a tela é a decisão do dono de 02/10 (`access_travel`). | Coordenador (42 ativos) e o ator principal: 100% dos creates pela UI f… | #1621 (CLOSED) | `804df36a` (#2112, 2026-10-16)+`2e961521` (#2175) |
| `M09-06` | **P1** | resolvido | Deslocamentos: filtros Origem/Destino inutilizáveis — página desmonta a cada tecla e o filtro falha | Coordenador, DAT, Controle, Superintendência e superuser | #1622 (CLOSED) | `5176819b` (2026-08-12)+`090c3616` (2026-08-18) |
| `M10-01` | **P1** | resolvido (voltou no B1 para a aprovadora por vínculo: §Escopo da aprovadora por vínculo) | solicitações: Gerente lê, edita e exclui solicitação de qualquer gerência (sem escopo ator×alvo… | Gerente — 9 usuários ativos não-superuser em produção. Ator real e num… | #1623 (CLOSED) | `ef88f5e8` (2026-08-20) |
| `M10-02` | **P1** | resolvido | solicitação: troca de projeto para fluxo SUPER mantém status aprovado (lavagem de aprovação, vi… | — | #1624 (CLOSED) | `591703b7` (2026-08-19) |
| `M10-03` | **P1** | resolvido | solicitacoes: bloquear edicao e exclusao enquanto gcal_status=PENDING (publica conteudo diferen… | Ator real e amplo: o proprio owner da solicitacao. Em prod isso alcanc… | #1625 (CLOSED) | `b73ffc40` (2026-08-19) |
| `M10-04` | **P1** | resolvido | solicitacoes: extra_participants aceita alvo arbitrário sem policy, sem limite e estoura 500 | Grande. `create` exige `HasPerm("create_solicitation")` (views_solicit… | #1626 (CLOSED) | `f235bfdf` (shape) + `#2033` (2026-09-15; alvo por SETOR: participante — create/update/lookup) |
| `M10-05` | **P1** | **parcial** | solicitacoes: edição não reconcilia participantes — convidados e ~~COORD_ACOMPANHA~~ ficam órfãos e… | Existe e é o fluxo comum: 42 Coordenadores ativos + 9 Gerentes + 1 sup… | #1627 (OPEN, pelo residual) | COORD_ACOMPANHA por id: `975b6f7f` (#2164, 2026-11-03). Residual em `_update_formadores` (`views_solicitacao.py:1142`): o convidado por e-mail não aparece na edição, não sai e segue no convite do Google; `formador_ids` só com id inexistente ou inativo apaga os formadores atuais e responde 200 (o id inválido é ignorado, sem 400) |
| `M10-07` | **P1** | resolvido | imports/eventos: ~~reimport sobrescreve decisão/owner/datas e reporta "unchanged"~~ → protege campos (status/usuario/coord/local), diff real, órfão reportado, select_for_update | DAT (3 membros ativos não-superuser) + superuser (1). `import_spreadsh… | #1628 (fechada: a rota saiu em 07/11/2026; item 1 sem objeto) | #2021 (2026-09-14) |
| `M10-08` | **P2** | resolvido | solicitações: PATCH (re)atribui município/projeto para par sem Compra — elegibilidade era create-only (auditoria dinâmica 2026-08-17) | Coordenador (42 ativos) e demais criadores editando a própria solicitação | #1738 | `0decd14e` (2026-08-18) |
| `M12-19` | **P1** | resolvido | Pré-agenda: polling estoura o throttle do operador e a lista mostra total inalcançável | Sim. Rota `/pre-agenda` e `/controle/pre-agenda` sao gateadas por `Req… | #1629 (CLOSED) | `3ab3f069` (2026-08-18)+`c1397fe3` (2026-08-20) |
| `M14-02` | **P1** | resolvido | Grade mensal: evento com 2+ participantes multiplica CH, codigo e detalhes por participante | Amplo e real. `MonthlyAvailabilityView.permission_classes = [IsAuthent… | #1630 (CLOSED) | `7a29af71` (2026-08-20) |
| `M14-05` | **P1** | aberto | Disponibilidade/Grade Mensal: unificar a população da grade — visão "Todas" usa coorte históric… | Permanentemente: Controle (1 ativo), DAT (3 ativos), superuser (1) — t… | #1631 (OPEN) | — |
| `M15-02` | **P1** | parcial | Compras DAT: validar invariantes de DATCompra (sobreuso, valor negativo, item vazio, produto de… | DAT (3 ativos) + Controle (1 ativo). O gate de create/update do DATCom… | #1632 (OPEN) | `67085a57` (2026-08-19) + migração `0110` (CHECK numérico no banco); falta DB-enforcement de item vazio e de produto de outro projeto |
| `M15-03` | **P1** | resolvido | Compras: definir identidade real de `Compra` — hash sobre campos mutaveis duplica linha na corr… | DAT (3 ativos) e Controle (1 ativo) = 4 atores nao-superuser reais, ma… | #1633 (fechada como obsoleta) | por remoção: o model `Compra` foi apagado (`e160d974`, #2180, migração `0132`, 2026-11-06). O `external_hash` unique+null das outras 4 tabelas segue em `ART-03` |
| `M15-04` | **P1** | resolvido | imports/compras: preview aceita linhas invalidas (quantidade vazia/decimal/negativa, data ausen… | DAT (3 membros ativos nao-superuser) + 1 superuser. O endpoint `POST /… | #1634 (CLOSED em 2026-11-06, not planned) | por remoção: `ImportComprasView` e `services/controle_imports.py` saíram em `03dd74bb` (#2178, 2026-11-06) |
| `M15-05` | **P1** | resolvido | imports/compras: usar UF e código do produto na resolução e gravar Compra.produto | DAT (3 membros ativos nao-superuser) + 1 superuser, via POST /api/cont… | #1635 (CLOSED em 2026-11-06, not planned) | por remoção: o import de compras saiu em `03dd74bb` (#2178, 2026-11-06) e o model `Compra` em `e160d974` (#2180, 2026-11-06). Fora dele sobram a resolução de município por texto livre dos deslocamentos (#1874) e os resíduos `ISS-1635a` e `ISS-1635c` (`ISS-1635b` resolvido em 10/11/2026) |
| `M15-09` | **P1** | resolvido | Compras (DATCompra): edição reassocia material para outro município/projeto silenciosamente | DAT (3 ativos) + Controle (1) + Assistente Administrativo (1, herda Co… | #1636 (CLOSED) | `#1917` (List expõe FK ids) + `#1919` (resetFields no handleEdit) |
| `M15-10` | **P1** | parcial | DAT/Compras: formulário de Nova Compra descarta campos, grava valor zero e esconde o erro | DAT e Superintendência | #1637 (OPEN) | `8818c6b5` (2026-08-11) + `2cc6a380` (2026-08-12) — Fase A |
| `M15-11` | **P2** | resolvido | hardening de baixo risco consolidado (auditoria dinâmica 2026-08-17): N+1 em `/coordenadores/{id}/alocacoes/` (select_related); índices redundantes de `external_hash` em `core_compra` (3 btrees → 1 + migração); ImportCompras sem magic-bytes (anti-spoofing via `validate_upload`); disconnect Google apaga credencial local mesmo com revoke ≠ 200/400 (preservar p/ retry); aria-label nos botões só-ícone de Deslocamentos; NOTA get_permissions vs @action | DAT/Controle, operador GCal, visitante autenticado | #1742 | `836485ac`+`1183a275`+`2a374a9c` (2026-08-18) + lote D (PR a abrir, 2026-11-06): a mensagem do disconnect, que seguia dizendo «Credencial removida localmente» com a credencial preservada (`ART-D4`) |
| `M16-07` | **P1** | resolvido | DAT Registros: datas do formulário não chegam ao banco | DAT e superuser | #1638 (CLOSED) | `c35dba83` (2026-08-11)+`03158a0a` (2026-08-18) |
| `M16-08` | **P1** | resolvido | DAT Registros: opções de status da UI divergem dos choices do backend | DAT e superuser | #1639 | `a4628cbf` (2026-08-11) |
| `M17-01` | **P1** | aberto | DAT/imports: card "Importar CADASTROS DAT" grava AcaoDAT legacy, que nenhuma tela le | DAT (3 membros ativos nao-superuser) + 1 superuser. O gate do card e d… | #1640 (OPEN) | — |
| `M17-02` | **P1** | resolvido | DAT (Ações/Cadastros): editar pelo modal apaga silenciosamente as datas do registro | DAT, Controle e Assistente Administrativo | #1641 | `d1a94700` (2026-08-11) |
| `M19-01` | **P1** | resolvido | DAT/PlanoFormacoes: CH total e anual ficam um PATCH atrasadas ao atualizar formação inline | DAT e superuser | #1642 | `948e8ce0` (2026-08-11) |
| `M19-02` | **P2** | resolvido | field-drift form↔serializer: DATFormacao.titulo obrigatório sem Form.Item (400 no create) + Solicitacao.observacoes coage null para allow_null=False (auditoria dinâmica 2026-08-17; instância do épico #1655) | DAT (3 ativos) e Coordenador (42 ativos) criadores | #1739 | `5bbde6ce` (2026-08-18) |
| `M19-03` | **P2** | resolvido | DAT/PlanoFormacoes: excluir plano faz HARD DELETE em cascata de formações/acompanhamentos/provas — inclusive as concluídas (realizada=True, registro histórico) — sem bloqueio, sem soft-delete e sem auditoria (auditoria dinâmica 2026-08-17). Fix: `perform_destroy` bloqueia (409) quando há concluídas + audita a exclusão permitida; UI gateia o botão | Superintendência (`execute_restricted_operations`) + superuser | #1740 | `58998ec0` (2026-08-18) |
| `M22-14` | **P1** | parcial | Import de bloqueios: resolucao por nome com fallback substring cria bloqueio auto-aprovado na a… | Grupo DAT (3 membros ativos nao-superuser) + 1 superuser ativo, via `H… | #1643 (OPEN, só pelo residual) | Mecanismo do título resolvido: `resolve_user_by_name` sem substring nem `.first()`, exige candidato único (#1929, `865757a2`); o import grava `created_by` + AuditLog `DELEGATE_BLOCK_CREATE` (#2011, `440f28c1`); alvo só Formador ativo a partir de 31/07/2026 (#2016, `4572aaee`). Residual (#1643, 2026-10-16): a pendência não separa `ambiguo` × `nao_encontrado`; levantamento do passivo; registrar a decisão A (CPF) × B (nome exato) |
| `M23-02` | **P1** | parcial | auditoria: redigir CPF (`username`) nos AuditLog de LOGIN_FAILED, na escrita e na leitura | DAT (3 ativos), Controle (1), Superintendencia (1), Gerente (9) — 14 n… | #1644 (CLOSED) | `e60bc32f`+`0dc018e4` (2026-08-18; residuo teorico) |
| `M26-02` | **P1** | resolvido | DR: restore_db.sh declara "Restore completed successfully!" com exit 0 apos um restore que perd… | Operador de DR com SSH na VM02 (na pratica o unico superuser/dono). Na… | #1645 (CLOSED) | `e4c2d22b` (2026-08-21) |
| `M26-03` | **P1** | aberto | infra/DR: test_dr.sh nao exercita o backup cifrado — round-trip .age via restore_db.sh nunca fo… | Nao e achado de RBAC — nenhum grupo o alcanca e o censo nao muda a sev… | #1646 (OPEN) | — |
| `M27-24` | **P1** | resolvido | frontend/nginx: restaurar os 7 headers de seguranca descartados pelo add_header aninhado | Qualquer visitante nao autenticado / atacante externo — o defeito esta… | #1647 (CLOSED) | `88626736` (2026-08-19) |
| `M01-01` | **P2** | resolvido | seguranca/rede: resolver de IP confia no primeiro X-Forwarded-For, permitindo forjar origem em … | Anonimo na internet (nao requer conta): o caminho /api/ e o unico prox… | #1660 (épico, CLOSED) | `ab51c4e4` (2026-08-20) |
| `M03-02` | **P2** | resolvido | auth: login aceita requisição cross-origin e emite sessão (login-CSRF) | — | #1648 (CLOSED) | `5b240621` (2026-08-20) |
| `M03-10` | **P2** | resolvido | PII/LGPD: remover CPF integral de `Usuario.__str__` e redigir `username` nos logs de auditoria | DAT e Controle no censo de 2026-07-20 | #1657 (épico, CLOSED) | `6347a907` (2026-08-11)+`e60bc32f` (2026-08-18)+`0dc018e4` (2026-08-18) |
| `M04-05` | **P2** | **resolvido** | imports: valor desconhecido de `dry_run` é tratado como APPLY em 11 views | — | #1649 (CLOSED) | #1852 (parse fail-closed `parse_dry_run`, 2026-08-25) |
| `M05-03` | **P2** | resolvido | RBAC: excluir um Group deixa capabilities dos ex-membros em cache por ate 300s | apenas superuser (1 ativo em prod). DELETE /api/grupos/{id}/ e Superus… | #1667 (épico, CLOSED) | `35b6b112` (2026-07-18)+`695a5309` (2026-08-21) |
| `M05-05` | **P2** | resolvido | RBAC: mudança de Grupo×Capability via API não gera AuditLog e o delta pendente é atribuído ao próximo ator | Somente superuser e operações administrativas | #1657 (épico) | `2a50e874` (2026-07-31) |
| `M05-07` | **P2** | **resolvido** | frontend: ~~HomePage decide criacao de solicitacao por setor/funcao em vez da policy create_solic…~~ → a HomePage decide por `caps.canCreateSolicitation` (`create_solicitation` de `/api/me/policies/`); `HomePage.acesso.test.tsx` trava os cartões por policy | DAT (3 ativos nao-superuser) e Gerente (9 ativos) — ambos existem hoje… | #1655 (épico, OPEN) | `8041980e` (#2108, 2026-10-15) |
| `M06-04` | **P2** | resolvido | frontend/nginx: locations `/`, `/assets/`, imagens e `/health` perdem os 7 headers de segurança | Não é achado de RBAC — o censo de grupos não se aplica. A superfície a… | #1661 (épico, CLOSED) | `88626736` (2026-08-19) |
| `M08-07` | **P2** | resolvido | disponibilidade: filtrar papeis ocupantes tambem na query de eventos existentes (CONVIDADO bloq… | Somente o superuser (1 ativo), via Django admin (`ParticipationAdmin`,… | #1664 (épico, OPEN) | `74e6cc34` (2026-08-21) |
| `M08-09` | **P2** | resolvido | Disponibilidade (RD-05): capacidade diaria ignora eventos que cruzam a meia-noite | Qualquer usuario autenticado que crie/edite Solicitacao ou consulte /a… | #1664 (épico, OPEN) | `b0529225` (2026-08-21) |
| `M10-06` | **P2** | resolvido | gcal: descrição do evento perde a seção "Equipe" — payload lê formadores/coordenador legados qu… | Qualquer criador de solicitação — Coordenador (42 ativos), Formador (9… | #1666 (épico, OPEN) | `e0c4c9ba` (#2157, 2026-11-03): formadores e COORD_ACOMPANHA vêm de `Participation`, a mesma fonte dos attendees (`services/gcal/payload.py:201-228`) |
| `M11-04` | **P2** | resolvido | aprovação: `ids` em lote sem validação decompõe string em dígitos e aprova alvo não nomeado | — | #1650 (CLOSED) | `eed431da` (2026-08-19) |
| `M12-15` | **P2** | resolvido | oauth: vincular state do OAuth Google a sessao que o criou (identidade lida do sufixo mutavel) | Atacante precisa mintar um state via /oauth/google/start, que exige Ca… | #1652 (CLOSED) | `ef41aa95` (2026-08-19) |
| `M14-01` | **P2** | **resolvido** (PR 9, P9-3) | RBAC/Grade mensal: HasSectorAccess autoriza qualquer papel com vínculo e ignora `ativo` no ramo… | Depende de variável NÃO VERIFICADA. O gate só é alcançável por quem te… | #1656 (épico, OPEN) | `d8ab6f05` (2026-08-24; so o ramo de vigencia) + `db5e65b9` (#2113, 2026-10-16; papel G/C/A em gerência ativa) |
| `M14-03` | **P2** | resolvido | Disponibilidade: CH Ano na grade mensal soma so o mes consultado e repete o CH Mes | ~14 atores nao-superuser: DAT 3 + Controle 1 + Assistente Administrati… | #1663 (épico, OPEN) | `7e8af047` (2026-08-21) |
| `M15-08` | **P2** | **parcial** | DAT/Compras: PATCH concorrente em DATCompra sobrescreve estoque (lost update) e duplo POST cria… | DAT (3 ativos), Controle (1), Assistente Administrativo lotado em Cont… | #1665 (épico, OPEN) | lost-update via `LockOnWriteMixin`; "duplo POST/duplicata" = NK descartada por medição (§M15-02) |
| `M16-04` | **P2** | **resolvido** | DAT: PATCH concorrente perde update (lost update) em ProjetoGeral/DATRegistro | — | #1651 (fechado por este PR) | `LockOnWriteMixin` (select_for_update + atomic) em ProjetoGeral/DATRegistro. O lost update visto na tela (sem concorrência otimista) segue em `ISS-1651` |
| `M18-05` | **P2** | resolvido | DAT Coordenadores: ~~edicao apaga data_admissao~~ (resolvido #1917) e ~~vaza observacoes entre registros~~ (resolvido #2020: handleEdit busca detail + resetFields) | DAT (3 ativos) e Controle (1 ativo) + o superuser (1). O endpoint exig… | #1654 (épico, OPEN) | #2020 (2026-09-14) |
| `M18-06` | **P2** | resolvido | Paginação: DRF ignora `page_size` e esconde até 77% das linhas nas telas DAT | DAT (3 ativos) e Superintendência (1 ativo) + 1 superuser — a permissã… | #1653 (épico, CLOSED) | `59c64140` (2026-08-20) |

## Correções reconciliadas em 2026-08-17, contra o `HEAD 5176819b` (commit de 2026-08-12)

> **Snapshot datado, parcialmente superado.** Quatro linhas `parcial` desta tabela foram
> encerradas depois: `M07-03` (`ae7c551b`), `M09-06` (`090c3616`), `M16-07` (`03158a0a`) e
> `M03-10` (`e60bc32f`+`0dc018e4`), todas em 2026-08-18. O residual descrito na coluna à direita
> é o que existia em 2026-08-17 e é justamente o que aqueles commits fecharam — a coluna fica
> como registro do que foi medido, não como fila. `M15-10` continua `parcial`.

| ID | Resultado | Evidência atual | Regressão/residual |
|---|---|---|---|
| `M03-01` | resolvido no escopo da autoescalação | O import recebe `actor`; somente superuser pode aplicar a coluna `grupos`, e a primitiva `_assign_groups` repete o gate fail-closed. | `test_import_usuarios.py` cobre o ataque HTTP, ator não-superuser, ausência de ator e superuser. O import ainda altera cadastro/`is_active` de alvos não-superuser; esse residual ator×alvo não está encerrado por este ID. |
| `M26-01` | resolvido no código | `restore_db.sh` distingue `.age`, decifra antes de `gzip -t`, usa `pipefail` local e respeita `BACKUP_DIR`. | `restore_db.bats` cobre `.age` válido, corrupção, formato simples, diretório customizado e `--latest`; o drill real de DR continua pendente. |
| `M07-03` | parcial | O serviço transacional passou a auditar grupos, senha e delete. | Criação, alteração cadastral e ativação sem senha/grupo ainda não têm cobertura integral de AuditLog. |
| `M09-06` | parcial | O estado e o debounce dos filtros foram estabilizados sem remount da página. | `DeslocamentosPage.filtros.test.tsx`; falta cancelamento/latest-wins das requisições já disparadas. |
| `M15-10` | parcial | A Fase A enviava `valor_unitario` (o campo saiu da tela em 18/12/2026; a compra nova da tela nasce com 0,00) e envia `ano_uso`, exibe erro por campo e torna `codigo_produto` read-only. | `buildCompraPayload.test.ts`; a issue e o desenho da Fase B continuam pendentes. |
| `M16-07` | parcial | O payload DAT normaliza DateFields e mapeia as datas AVALIAR para os campos plurais. | `buildDATRegistroPayload.test.ts`; a tela ainda reduz JSONFields multivalorados ao primeiro item e falta prova API→banco. |
| `M16-08` | resolvido | Choices, labels e payload de status passaram a coincidir com o contrato atual do backend. | `statusContract.test.tsx`; os enums ainda são duplicados manualmente. |
| `M17-02` | resolvido no caminho causador | A edição busca o endpoint de detalhe antes de preencher o formulário. | `editFetchesDetail.test.tsx`; não houve datafix para datas apagadas antes da correção. |
| `M19-01` | resolvido no runtime | `recalcular_ch()` agrega no banco, sem ler o prefetch obsoleto após o PATCH inline. | `test_plano_formacoes.py` cobre o primeiro PATCH e duas edições sequenciais; passivo antigo só se autocorrige na próxima edição. |
| `M03-10` | parcial | `Usuario.__str__` e o logging textual passaram por redação central de PII. | `AuditLog.details.username` ainda é persistido em tentativas de login. |
| `M05-05` | resolvido | O serviço transacional removeu o buffer global e registra a mudança de Grupo×Capability com ator e delta. | `test_audit_service.py` e `test_audit_privilege_sites.py`. |

Nesta passagem, executaram com **13/13 testes verdes** estes quatro arquivos frontend:
`DeslocamentosPage.filtros.test.tsx`, `buildDATRegistroPayload.test.ts`,
`statusContract.test.tsx` e `editFetchesDetail.test.tsx`. `buildCompraPayload.test.ts`, os
testes backend e a suíte Bats existem no `HEAD`, mas não foram reexecutados nesta passagem;
o backend permanece Docker-only.

## Plano de continuidade

### Onda V0 — tornar a fila atual novamente — **executada**

1. ~~Revalidar os 46 itens `aberto` contra `main 5176819b`~~ — feito em 2026-08-19 (`cdc5730c`)
   e reconciliado de novo em 2026-08-25 contra `1615adce`.
2. **Pendente.** Itens dependentes de ambiente (nginx/edge, DR, envs, dados) continuam sem
   observação read-only em produção. Código versionado não prova deploy, firewall, env ou dados.
3. **Pendente.** O residual do import de usuários que ainda altera cadastro/`is_active` de
   qualquer alvo não-superuser segue sem ID próprio; não reabrir o P0 de autoatribuição de
   grupos já fechado.
4. ~~Recalcular o total acionável~~ — 25 por código em 2026-08-25 (19 `aberto` + 6 `parcial`).
   O recorte P0/P1/P2 **não** foi refeito: severidade não foi tocada nesta passagem.

### Onda V1 — encerrar os parciais — **4 de 5 fechados**

1. ~~`M07-03`: AuditLog invariante para create/update/activate/deactivate~~ — `ae7c551b` (#1736),
   2026-08-18. Helper `services/audit.py::auditar_privilege_flags` vira SSOT do before/after e o
   `save_model` do Django Admin passa a reusá-lo, então os dois caminhos não divergem mais.
2. ~~`M09-06`: abortar request anterior ou aplicar latest-wins~~ — `090c3616` (#1737), 2026-08-18.
   `seqRef` + `AbortController` em `DeslocamentosPage.tsx`, com teste de resposta fora de ordem.
3. **`M15-10` — único remanescente.** Concluir a Fase B ratificada para o domínio de Compras,
   sem reintroduzir campos sem dono ou contrato backend. Issue #1637 segue OPEN.
4. ~~`M16-07`: preservar JSONFields multivalorados~~ — `03158a0a` (#1744), 2026-08-18.
   Falta ainda a prova ponta a ponta formulário → API → banco → detalhe.
5. ~~`M03-10`: redigir `AuditLog.details.username` na escrita e na leitura~~ — `e60bc32f` (#1735),
   2026-08-18, com teste de CPF cru e formatado; épico #1657 CLOSED por `0dc018e4`.

Entram no lugar dos fechados cinco `parcial`, de duas procedências diferentes — a distinção
importa porque o veredito V0 não classificou os dois últimos como `parcial`:

- saíram `parcial` do próprio veredito V0 de 2026-08-19: `M15-02`, `M15-03` e `M23-02`. A tabela
  de reclassificados da V0 lista como `parcial` apenas `M12-19`, `M15-02`, `M15-03`, `M23-02` e
  `M05-03` — e `M12-19` e `M05-03` já fecharam;
- estavam entre os **39 LIVE** da V0 e só foram rebaixados a `parcial` na reconciliação de
  2026-08-25: `M14-01` (`d8ab6f05` fechou apenas o ramo de vigência) e `M10-04` (`f235bfdf`
  fechou apenas o shape do create).

Residuais em [Reconciliação de 2026-08-25](#reconciliação-de-2026-08-25-head-d8e64714).

### Onda V2 — corrigir por causa raiz

Tratar os épicos da tabela abaixo como unidades de desenho e teste, não como patches por tela.
Prioridade: autorização ator×alvo, integridade de import, perda silenciosa de dados, DR,
auditoria/PII, depois desempenho e limpeza. Cada PR deve citar os IDs fechados e os resíduos.

### Gates por correção

- teste RED que reproduz o mecanismo pelo entry point público; depois GREEN e não regressão;
- negativos de autorização/IDOR e revogação quando houver RBAC ou escopo de dados;
- backend somente em Docker; frontend no host; `rbac_lint` para mudança de autorização;
- `check_doc_links.py`, `check_doc_frontmatter.py` e atualização desta tabela no mesmo PR;
- staging gate completo antes de promover o PR; produção só recebe `em prod` após verificação.

## P0 históricos — detalhe e resolução

### M03-01 — rbac/imports: import de usuários permite auto-escalação a Gerente+Superintendência

- **Status atual:** resolvido no `main` por `e2b7c528` em 2026-07-30; deploy não revalidado nesta passagem.
- **Status no corte de 2026-07-20:** vivo e alcançável por três contas DAT; issue #1610.
- **Correção atual:** `usuarios_import.py` exige ator superuser tanto na decisão quanto na primitiva de atribuição; a suíte adicionou casos negativos e positivos.

**Evidência histórica do defeito (2026-07-20)**

```text
Worktree C:\tmp\aprender_verify_main em 8b6bd1fd (HEAD da main).

1) Prova de execucao HTTP real (DRF APIClient, stack completa de middleware/URL/permissoes), DB isolado vm_m0301:
   docker exec -e DB_NAME=vm_m0301 aprender_vmain-web-1 pytest apps/core/tests/test_probe_m0301.py -q --no-migrations -p no:cacheprovider -s

   Cadeia: usuario `dat_attacker` (cpf 11144477735) apenas no grupo DAT -> POST /api/usuarios/import/?dry_run=false
   com CSV: `cpf,nome,grupos` / `11144477735,Dat Attacker,"Gerente,Superintendencia"`

   Saida observada:
     GRUPOS ANTES: ['DAT']
     HTTP STATUS: 200
     BODY: {'stats': {'created': 0, 'updated': 0, 'unchanged': 1, 'skipped': {'cpf_invalid': 0, 'nome_missing': 0, 'superuser_protected': 0, 'other': 0}}, 'pendencias': {...todas vazias...}, 'dry_run'
     GRUPOS DEPOIS: ['DAT', 'Gerente', 'Superintendencia']
     ESCALOU: True
     1 passed

   HTTP 200, zero pendencias, zero skips: o ator concedeu a si proprio Gerente + Superintendencia.

2) Prova de que a correcao nao existe em producao:
   git diff --stat 32f2717a HEAD -- v2/backend/apps/core/services/usuarios_import.py v2/backend/apps/core/views_import_usuarios.py
     -> saida VAZIA (arquivos byte-identicos entre prod 32f2717a e main 8b6bd1fd)
   git log --oneline 32f2717a..HEAD -- <mesmos arquivos>
     -> nenhum commit
   git log --oneline 6be22fb7..HEAD -- v2/backend/apps/core/services/usuarios_import.py
     -> nenhum commit (inalterado desde o baseline da auditoria)

3) Busca por guard: grep "SuperuserOnly|allowlist|actor" nos dois arquivos retorna apenas
   views_import_usuarios.py:113, um comentario sobre allowlist de SUFIXO de arquivo (#1343, path-injection) — nada de RBAC.

Arquivo de probe removido; `git status --porcelain` nao lista test_probe_m0301.py.
```

### M26-01 — infra/DR: restore_db.sh roda `gzip -t` antes de decifrar e rejeita todo backup .age de producao

- **Status atual:** resolvido no `main` por `815b1afc` em 2026-08-10; deploy e ensaio de DR real não revalidados nesta passagem.
- **Status no corte de 2026-07-20:** vivo em produção; issue #1611.
- **Ator real:** Nao depende de RBAC/grupo — o alcance e operacional. Qualquer operador/SRE com acesso a VM02_DB que execute a ferramenta oficial de restore durante um incidente. O censo de grupos e irrelevante aqui (Diretoria/Apoio de Coordenacao nao entram). Impacto potencial: 148 usuarios ativos, todo o banco de producao.

**Evidência histórica do defeito (2026-07-20)**

```text
HEAD do worktree = 8b6bd1fd. `restore_db.sh:91` executa `gzip -t "$BACKUP_FILE"` incondicionalmente; o branch `.age` so aparece em `:113-119`. A paridade host/container foi conferida naquela execução; o digest original ficou truncado no registro e não é usado como evidência do HEAD atual.

Historico (arquivo v2/infra/scripts/restore_db.sh):
  git log --oneline 32f2717a..HEAD -- <arq>  => VAZIO  (prod == main neste ponto; defeito VIVO em prod)
  git log --oneline 6be22fb7..HEAD -- <arq>  => VAZIO  (nada mudou desde a auditoria)
  ultimo commit no arquivo: d07dcc8c (#1543) — corrigiu a SELECAO de .age (:36,:56,:61), nao a VERIFICACAO.

Prod grava exclusivamente .age: backup_db.sh:44-52 (fail-closed sem recipient; nome vira .sql.gz.age quando ha recipient) + docker-compose.prod.yml:197 (BACKUP_AGE_RECIPIENT=age1h52qdv3m...).

Probe isolado (container aprender_vmain-web-1, DB_NAME=rv_m26_01):
  head -c22 do artefato .age => "age-encryption.org/v1"
  gzip -t <.age>       => "gzip: ...: not in gzip format"  exit=1
  gzip -t <.sql.gz>    => exit=0   (controle)

End-to-end pela ferramenta oficial, TRES caminhos de entrada, todos abortam:
 (A) arquivo explicito:
     printf 'yes\n' | bash /app/infra/scripts/restore_db.sh /tmp/m26probe/backup_full_20260720_010000.sql.gz.age
     -> "[..] Verifying backup integrity... / gzip: ...: not in gzip format / ERROR: Backup file is corrupted!"  EXIT_CODE=1
 (B) --latest (dir com .sql.gz antigo + .age recente): mesma saida, mesmo abort.
 (C) interativo, selecao "1": mesma saida, mesmo abort.
Em nenhum caso passou da linha 91 — DROP DATABASE (linha 107) NUNCA alcancado (fail-closed, sem destruicao de dados).

Cobertura: zero. `find . -name "*.bats"` => apenas v2/infra/deployer/tests/{hooks_check_backup,integration,lib_gc,lib_guards,systemd_units}.bats. Nenhum teste referencia restore_db.

Achado adicional no mesmo corte: `restore_db.sh:17` hardcodava
`BACKUP_DIR="/var/backups/aprender"` e ignorava a variável de ambiente, ao contrário de
`backup_db.sh`. O commit `815b1afc` também corrigiu esse ponto.

Nota operacional: `command -v age` no container web => MISSING. Mesmo apos corrigir a ordem, o restore precisa rodar onde o binario `age` exista — verificar host/imagem alvo.
[CORRIGIDO EM 2026-07-24 — ver "Retificacao" abaixo: o probe rodou num container de DEV. A imagem de PRODUCAO tem o binario `age` (Dockerfile.prod:56).]

Higiene: nenhum arquivo de probe criado no host; artefatos de container removidos (/tmp/m26probe e /var/backups/aprender). `git status --porcelain` mostra apenas test_probe_m1608.py e test_probe_m1702
```

#### Contexto

`v2/infra/scripts/restore_db.sh` executa `gzip -t "$BACKUP_FILE"` **incondicionalmente** na Step 1 (linha 91), antes do branch que trata artefatos cifrados com `age` (linhas 113-119).

Producao grava **exclusivamente** `backup_full_*.sql.gz.age`:
- `backup_db.sh:44-52` — fail-CLOSED: sem `BACKUP_AGE_RECIPIENT` e sem `BACKUP_ALLOW_PLAINTEXT=1` o backup aborta; com recipient o nome do arquivo vira `.sql.gz.age`.
- `v2/infra/docker-compose.prod.yml:197` — `BACKUP_AGE_RECIPIENT: age1h52qdv3m73yv75ussvuten7ckhkhr5axl3kgjnadl89j5ux265ls2jda8c` definido.

Um artefato `age` comeca com o cabecalho de texto `age-encryption.org/v1`, que nao e gzip. Logo `gzip -t` retorna 1 e o script aborta com **`ERROR: Backup file is corrupted!`** — mensagem factualmente falsa. Resultado: **o unico formato de backup que existe em producao nao pode ser restaurado pela ferramenta oficial de restore.**

Agravantes:
- A mensagem e ativamente enganosa. Sob pressao de incidente, um operador pode concluir que a cadeia inteira de backups esta corrompida e desistir do restore.
- Atinge os **tres** caminhos de entrada (arquivo explicito, `--latest`, modo interativo) — a selecao ja e ciente de `.age` (`:36,:56,:61`), so a verificacao nao e.
- Zero cobertura **a epoca do achado**: nao existia `.bats` para `restore_db.sh`. A suite foi **criada por `815b1afc`** (2026-08-10, #1691 — o proprio fix de `M26-01`) com 5 casos, e **ampliada por `e4c2d22b`** (2026-08-21, #1793) com os 2 de `M26-02`, somando os 7 de hoje. A ausencia de teste foi a causa de o defeito sobreviver — nao um sintoma remanescente. O que segue descoberto e o drill real (`M26-03`, #1646): os bats exercitam o script, nunca um `.age` restaurado num banco real.
- Bug secundario adjacente: `BACKUP_DIR` esta **hardcoded** em `restore_db.sh:17` (`/var/backups/aprender`) e nao respeita a env var, enquanto `backup_db.sh:31` usa `BACKUP_DIR="${BACKUP_DIR:-/backups}"`. Dentro do container (mount `/var/backups/aprender:/backups`) o `--latest` nao acha nada.

Atenuante: a falha e **fail-closed** — para na linha 91, ANTES do `DROP DATABASE` da linha 107. Nao ha destruicao de dados, e um operador experiente pode contornar manualmente com `age -d -i /etc/backup-key.txt <arq> | gunzip | psql`. O dano e RTO estourado + perda de confianca no DR, nao perda de dados.

#### Evidencia

Ambiente: worktree em `8b6bd1fd` (main), container `aprender_vmain-web-1`, `DB_NAME=rv_m26_01`.

Paridade host/container confirmada (`md5sum` = `34849168dbee9bb49c5c47212e838568` nos dois).

**O codigo nao mudou nem desde a auditoria nem em relacao a prod:**
```
$ git log --oneline 32f2717a..HEAD -- v2/infra/scripts/restore_db.sh
(vazio)
$ git log --oneline 6be22fb7..HEAD -- v2/infra/scripts/restore_db.sh
(vazio)
```
Ultimo commit a tocar o arquivo: `d07dcc8c fix(backup): fecha as camadas silenciosas do DR (fail-closed, pipefail, .age) (#1543)` — corrigiu a **selecao** de `.age` mas nao a **verificacao**.

**Probe isolado do `gzip -t`:**
```
== head do .age ==
age-encryption.org/v1
== gzip -t no .age ==
gzip: .../backup_full_20260720_010000.sql.gz.age: not in gzip format
exit=1
== gzip -t no controle .sql.gz ==
exit=0
```

**End-to-end pela ferramenta oficial, caminho de arquivo explicito:**
```
$ printf 'yes\n' | bash /app/infra/scripts/restore_db.sh /tmp/m26probe/backup_full_20260720_010000.sql.gz.age
Backup file: /tmp/m26probe/backup_full_20260720_010000.sql.gz.age
Database: rv_m26_01
[Mon Jul 20 16:38:11 UTC 2026] Starting restore...
[Mon Jul 20 16:38:11 UTC 2026] Verifying backup integrity...
gzip: /tmp/m26probe/backup_full_20260720_010000.sql.gz.age: not in gzip format
ERROR: Backup file is corrupted!
EXIT_CODE=1
```

**`--latest` (diretorio com `.sql.gz` antigo + `.age` recente):**
```
[..] Verifying backup integrity...
gzip: /var/backups/aprender/backup_full_20260720_010000.sql.gz.age: not in gzip format
ERROR: Backup file is corrupted!
```

**Modo interativo, selecao "1" (mais recente):**
```
[..] Verifying backup integrity...
gzip: /var/backups/aprender/backup_full_20260720_010000.sql.gz.age: not in gzip format
ERROR: Backup file is corrupted!
```

Em nenhum caso a execucao passou da linha 91 — o `DROP DATABASE` (linha 107) nunca foi alcancado.

#### Correção implementada

O commit `815b1afc` tornou a verificação ciente do formato: para `.age`, valida o binário e a
chave, decifra e então executa `gzip -t` dentro de subshell com `pipefail`; para `.sql.gz`,
mantém a verificação direta. O mesmo commit fez `BACKUP_DIR` respeitar a variável de ambiente.

O `pipefail` é local de propósito. Torná-lo global quebraria a seleção `ls A B | head` quando
produção contém apenas `.age` e o glob de `.sql.gz` não casa. A imagem de produção instala
`age` (`v2/infra/Dockerfile.prod`); a imagem de desenvolvimento não.

#### Retificacao de 2026-07-24 — o probe do `age` mediu o ambiente errado

O probe original (`command -v age` no container `aprender_vmain-web-1`) rodou sobre a imagem de
**desenvolvimento**, e a conclusao "a imagem web nao tem `age`" foi generalizada para producao.

Evidencia contraria: `v2/infra/Dockerfile.prod:47-57` instala explicitamente `age` na camada de
runtime, com o comentario *"cifra os dumps de DB em repouso (backup_db.sh + BACKUP_AGE_RECIPIENT;
#1455). O recipient (chave publica) ja esta no Env de prod, mas o binario faltava"* — ou seja, a
ausencia foi um bug **ja corrigido**. `v2/infra/Dockerfile.dev` nao instala `age`.

Consequencia pratica: o contorno manual `age -d -i <chave> <arq> | gunzip | psql` **roda** no
worker de produção. No corte de 2026-07-24, o `M26-01` ainda era **P0 e vivo** — o defeito
era a ordem das operações, não a falta do binário. O código foi corrigido depois por
`815b1afc`; deploy e drill operacional atuais não foram revalidados aqui.

Mesma classe de erro que o `M27-05` (porta 8000): conclusao tirada de um ponto de observacao que
nao era o ambiente sob analise.

#### Testes de regressão implementados

`v2/infra/scripts/tests/restore_db.bats` fornece a primeira cobertura do script:

1. `restore .age passa na verificacao de integridade` — gerar `.sql.gz` valido, cifrar com `age -r`, invocar o script com stubs de `psql` no PATH, assertar que a saida contem `Backup integrity OK` e **nao** contem `Backup file is corrupted`.
2. `restore .age realmente corrompido falha` — truncar o corpo cifrado; assertar exit != 0 e que nenhum `DROP DATABASE` foi emitido ao stub de `psql`.
3. `restore .sql.gz simples continua funcionando` (nao-regressao).
4. `BACKUP_DIR respeita a env var` — `--latest` com `BACKUP_DIR` apontando para tmpdir seleciona o artefato de la.
5. `--latest` funciona quando o diretório contém somente `.age`.

#### Verificação restante

- A suíte `v2/infra/scripts/tests/restore_db.bats` integra o workflow de staging e cresceu
  depois: `e4c2d22b` (#1793, 2026-08-21) somou os cenários de `M26-02` aos cinco originais. Não
  foi reexecutada em 2026-08-19 nem em 2026-08-25 porque Bats não está instalado no ambiente
  local — a contagem corrente sai do arquivo, não daqui.
- Ensaio de DR real em staging: `backup_db.sh` com `BACKUP_AGE_RECIPIENT` -> gera `.age` -> `restore_db.sh --latest` -> restaura -> conferir `TABLE_COUNT` e contagem de linhas de tabelas-chave (`core_usuario`, `core_solicitacao`) contra a origem.
- Registrar a data do ensaio em `v2/docs/DISASTER_RECOVERY.md` / `BACKUP_OPERATIONS.md`.

#### Risco de rollout

Baixo. A mudança atingiu apenas o script de operação manual, sem migration. O comportamento
para `.sql.gz` simples foi preservado. O risco residual é operacional: sem drill real, ainda
não há prova de RTO nem de restauração ponta a ponta com a chave e o PostgreSQL de staging.

## Causas raiz (épicos)

Achados que compartilham uma causa raiz devem ser corrigidos estruturalmente, não com N
patches pontuais.

Estado no corte de 2026-08-25 (`1615adce`). `Issue` traz o estado no GitHub; `Status` traz o
estado **do código**. Os dois divergem de propósito: #1664 segue OPEN com os dois achados
fechados no código, e #1657 está CLOSED com resíduo teórico registrado em `M23-02`.

| Causa raiz | Sev. | Achados | Issue | Status (código) |
|---|---|---|---|---|
| paginacao-global-sem-page-size | P1 | `M01-07`, `M18-06` | #1653 CLOSED | resolvido (`56851f53`, `59c64140`; 2026-08-20) |
| list-serializer-como-fonte-de-detalhe | P1 | `M15-09`, `M17-02`, `M18-05` | #1654 OPEN (épico) | **resolvido** (as 3 fatias): `M15-09` (#1917/#1919 List expõe ids), `M17-02` (editFetchesDetail — getAcao/getCadastro), `M18-05` data_admissao (#1917) + vaza observacoes (#2020: handleEdit busca detail + resetFields). Épico #1654 segue OPEN pelos itens estruturais (adapter dirtyFields, hook useEditModal, lint) |
| contrato-fe-be-sem-ssot | P1 | `M15-10`, `M16-07`, `M16-08`, `M09-05`, `M05-07` | #1655 OPEN | parcial (`M16-07`/`M16-08` fechados; `M05-07` resolvido em #2108; `M15-10` parcial; `M09-05` parcial: o defeito original saiu no #2112, resta o residual da #1621) |
| escopo-ator-alvo-ausente | P0 | `M22-01` (duplicata histórica de `M03-01`), `M07-02`, `M10-01`, `M10-04`, `M14-01` | #1656 OPEN | parcial (`M10-01` voltou no B1 para a aprovadora por vínculo e é fechado de novo pela regra do dono de 30/09 — §Escopo da aprovadora por vínculo; `M10-04` fechado por #2033 — participante escopado por setor no create/update/lookup; `M14-01` resolvido no PR 9 (P9-3: só papel G/C/A vigente em gerência ativa); #1656 segue pelo escopo de **projeto** + `can_act_on` central) |
| auditoria-nao-invariante-e-pii | P1 | `M07-03`, `M05-05`, `M23-02`, `M03-10` | #1657 CLOSED | parcial (`ae7c551b`, `e60bc32f`, `0dc018e4`, todos 2026-08-18, fecham `M07-03`/`M05-05`/`M03-10`; `M23-02` segue `parcial` na fila, com o resíduo teórico) |
| resolvers-por-rotulo-humano | P1 | `M02-09`, `M04-01`, `M22-14`, `M15-05` | #1658 OPEN | parcial (`M02-09`/#1613 e `M04-01`/#2022 resolvidos: `resolve_projeto`/`resolve_tipo_evento` rejeitam ambiguidade; equipe_gerencia resolve-only via `_resolve_gerencia`, que desde o lote C do #1658 para no primeiro degrau que casa, aceita só a ativa sozinha nele e recusa a ambígua (`gerencia_ambigua`, sem `.first()`); o CPF válido sem cadastro não cai para e-mail nem nome na lotação (`_resolve_usuario`) nem na participação (#2185). `M22-14` parcial: `resolve_user_by_name` exige candidato único desde #1929, resta o residual de #1643; `M15-05` resolvido por remoção: o import de compras saiu no #2178; resta `ISS-1635a` (`resolve_municipio` com UF sem match); `ISS-1635b` (colisão no `_municipio_index`) resolvido em 10/11/2026 |
| import-bypassa-invariantes | P1 | `M08-12`, `M10-07`, `M17-01`, `M15-04` | #1659 OPEN | parcial: `M08-12` (#2021 gate futuro) + `M10-07` (#2021 protege reimport) resolvidos; `M15-04` resolvido por remoção (o import de compras saiu no #2178); `M17-01` (cadastros DAT, agravado por `ART-04`) aberto; `ISS-1620` (reimport de eventos sem gate de agenda) resolvido por remoção (a importação de eventos pela tela saiu no #1628) |
| chave-de-seguranca-nao-canonica | P1 | `M03-03`, `M01-01` | #1660 CLOSED | resolvido (`20acfd2c` 2026-08-18, `ab51c4e4` 2026-08-20) |
| nginx-add-header-heranca | P2 | `M06-04`, `M27-24` | #1661 CLOSED | resolvido (`88626736`, 2026-08-19) |
| dr-restore-nao-exercitado | P0 | `M26-01`, `M26-02`, `M26-03` | #1662 OPEN | parcial (`M26-01`/`M26-02` fechados; `M26-03` aberto e o drill real de DR nunca ocorreu) |
| grade-mensal-agregacao-e-populacao | P1 | `M14-02`, `M14-03`, `M14-05` | #1663 OPEN | parcial (`7a29af71`, `7e8af047`; `M14-05` aberto) |
| motor-disponibilidade-sem-ssot-de-regra | P2 | `M08-07`, `M08-09` | #1664 OPEN | resolvido no código (`74e6cc34`, `b0529225`; 2026-08-21) — issue segue OPEN |
| compras-sem-invariantes-nem-identidade | P1 | `M15-02`, `M15-03`, `M15-08` | #1665 OPEN | parcial (`M15-02` e `M15-08` parciais; `M15-03` resolvido por remoção: a `Compra` foi apagada no #2180, e o `external_hash` unique+null das demais tabelas segue em `ART-03`; lost update na tela em `ISS-1651`) |
| solicitacao-participantes-sem-ssot | P1 | `M10-05`, `M10-06` | #1666 OPEN | parcial (`M10-06` resolvido em #2157; `M10-05` parcial: COORD_ACOMPANHA reconciliado desde #2164, convidado por e-mail e id inválido não; o M2M `formadores` segue sem escrita pela API e, desde o `ART-17`, só o admin do Django o lê e grava; a remoção fica no #1666) |
| estado-derivado-obsoleto-apos-escrita | P2 | `M05-03`, `M19-01` | #1667 CLOSED | resolvido (`948e8ce0` 2026-08-11, `695a5309` 2026-08-21) |
| frontend-ciclo-de-requisicoes | P1 | `M09-06`, `M12-19` | #1668 CLOSED | resolvido (`090c3616` 2026-08-18, `c1397fe3` 2026-08-20); resíduo `ComboBox` (buscas sem latest-wins, achado em 2026-11-06) resolvido no lote D (`ART-D6`, PR a abrir, 2026-11-06); resta `ART-D6b` |

## Já corrigidos — não abrir issue

Registrados para memória: foram apontados pela auditoria e **já estavam resolvidos** quando
o relatório foi lido. É a prova de que uma auditoria longa envelhece e precisa ser revalidada
contra `HEAD` antes de virar fila de trabalho.

| ID | Situação | O que fechou |
|---|---|---|
| `M05-01` | corrigido em prod | v2/backend/apps/core/views/admin.py:494-500 — `GroupViewSet.get_permissions()`: list/retrieve → `HasPerm("manage_purchases_and_materials")`, TODO o resto (creat… |
| `M05-02` | corrigido em prod | C:\tmp\aprender_verify_main\v2\backend\apps\core\views\admin.py:492-499 — GroupViewSet.get_permissions() devolve [SuperuserOnly()] para toda action que nao seja… |
| `M02-10` | corrigido em prod | `v2/frontend/public/sw.js` — era `if (pathname.startsWith('/api/me/')) return false;` dentro de `isCacheableApiRoute()`. O achado original (`/api/me/`) está corrigido em produção. O PR do SEG-54 (#2249, 2026-11-18) tira a função: com ele, o service worker não guarda nem serve resposta de API nenhuma (`networkOnly`, `usarCache: false`), o que cobre o `/api/me/` e as listas de `/api/options/` e `/api/config/`. Teste: `src/test/sw.semCacheDeApi.test.ts` |
| `M06-03` | corrigido so na main | C:\tmp\aprender_verify_main\v2\frontend\eslint.config.js:38 — bloco com files: ['src/**/*.{ts,tsx}'] + tseslint.configs.recommended. Nao e guard HTTP (achado de… |

`M22-01` foi removido da lista acionável por ser **duplicata de `M03-01`** — mesmo defeito,
contado duas vezes no relatório original.

## Premissas de ambiente — snapshot confirmado pelo dono em 2026-07-20

Fatos observados diretamente em produção. Substituem qualquer inferência feita a partir
do repositório, de `.env.production.example` ou do ambiente de desenvolvimento.

#### F2 — SHA em produção ✅

- Produção: `v2026.07.18-94f2765` (`32f2717a`)
- Baseline da auditoria: `6be22fb7` (**23 commits atrás**)
- `main` em 2026-07-20: `8b6bd1fd` (**33 commits à frente da baseline**)

Consequência: 3 de 12 achados reverificados já estavam corrigidos (25%). `M05-01` e
`M05-02` fechados em produção pelo `a4b0a3b6` (#1567).

#### F3 — Censo de grupos ✅

Membros **ativos, não-superuser**, em produção:

| Grupo | Ativos |
|---|---:|
| Formador | 94 |
| Coordenador | 42 |
| Gerente | 9 |
| DAT | 3 |
| Controle | 1 |
| Superintendência | 1 |
| Assistente Administrativo | 1 |
| Diretoria | **0** |
| Apoio de Coordenação | **0** |

Total de usuários ativos: 148. **Superusers ativos: 1.**

Consequências:
- No snapshot anterior à correção, `M03-01` era alcançável por três contas DAT. O mecanismo
  de autoescalação foi corrigido por `e2b7c528`; o censo atual não foi refeito.
- Achados alcançáveis apenas por Diretoria ou Apoio de Coordenação **não têm ator hoje**.
- **Bus factor de 1 superuser.** Agravado pelo #1567, que tornou a administração de
  Grupo×Capability superuser-only. Se essa conta cair, ninguém administra RBAC.
  A auditoria já tinha isso como decisão pendente em M05 (superuser primário + backup).

#### F4 — Google Calendar ✅ ATIVO

- `GCAL_AUTH_MODE = oauth`
- `GCAL_CLIENT = google` (cliente real, **não** stub)
- `GCAL_ALLOWED_DOMAIN = aprendereditora.com.br`
- `GCAL_OAUTH_CLIENT_ID` preenchido (72 chars)
- `GCAL_OAUTH_CLIENT_SECRET` preenchido (35 chars)
- `GCAL_ENCRYPTION_KEY` preenchido (44 chars — tamanho de chave Fernet)
- `GCAL_OAUTH_REDIRECT_URI` preenchido (57 chars)
- `GCAL_CALENDAR_ID` preenchido (7 chars — compatível com `primary`)
- `GCAL_SERVICE_ACCOUNT_JSON` **não existe**

Consequência: os 13 achados de M12 que dependiam de OAuth ativo têm a premissa
**confirmada** — não são teóricos e **nenhum** é despriorizado. Destaque para `M12-15`
(state de OAuth de um usuário aceito no callback de outro) e para o uso do
`GCAL_CALENDAR_ID` global no cancelamento em vez do calendário do operador.

> Nota de 2026-08-25: `M12-15` foi fechado no código por `ef41aa95` (#1760, 2026-08-19) — o
> ownership do state passou a viver no cache e o callback ganhou `CanUseGcal`. O snapshot de
> ambiente acima continua sendo o de 2026-07-20; a premissa (OAuth por usuário, sem service
> account) não foi remedida.

#### F1 — Porta 8000 ✅ (parcial)

O dono testou por **4G, fora da rede corporativa**: a porta **não responde**. A porta
está protegida por allowlist de firewall externo (Golden).

Refuta o achado `M27-05` como "exposição pública" — os probes anteriores rodaram de
dentro da rede allowlisted e concluíram além do que o ponto de observação sustentava.

O que **permanece** verdadeiro (reconferido em 2026-08-25, `1615adce`):
`v2/infra/docker-compose.prod.yml:101` ainda publica `"${BACKEND_HOST_PORT:-8000}:8000"`, sem
bind em `127.0.0.1`, então o firewall externo é a **única** camada protegendo um
canal em texto claro que serve a API e o `/admin` do Django, fora do TLS e do `limit_req`.
Reclassificado P0 → **P2**, defesa em profundidade. Correção que preserva o consumidor
legítimo (`deployer/apply.sh:73-80` usa `confirm_localhost`):
`127.0.0.1:${BACKEND_HOST_PORT}:8000`.

#### Ainda não verificado

- **F5** — conteúdo real dos envs no Portainer, comparado 1-a-1 com o template. 18 achados
  dependem disso, e é o único fato com potencial de **promover** algo a P0 (ex.: `DEBUG=True`).
- **F7** — o beat roda e existe hoje backup restaurável? O código de `M26-01` e o de `M26-02`
  foram corrigidos (`815b1afc`, `e4c2d22b`), mas sem drill real o risco operacional de DR
  continua aberto junto de `M26-03`, que é justamente o ID do teste que nunca exercitou o
  round-trip cifrado. Precedente relevante: #1537, backup que nunca rodou.
- **F1 (resto)** — configuração do edge real. O Nginx Proxy Manager é **externo ao
  repositório** (`docker-compose.prod.yml:329-339`); se ele **anexa** `X-Forwarded-For` em
  vez de sobrescrever, `M01-01` e `M03-03` sobem para P1 (bypass remoto de lockout/throttle).
  **Atualizado em 2026-08-25:** os dois foram fechados no código — `20acfd2c` canonicaliza a
  chave de lockout/throttle e `ab51c4e4` faz `get_client_ip` contar `NUM_PROXIES` saltos a
  partir da **direita**, ignorando entrada forjada à esquerda. A pergunta sobre o edge deixa
  de ser condição de severidade e vira verificação de topologia: `NUM_PROXIES=2` assume
  `NPM → nginx frontend → gunicorn`, e um salto a mais ou a menos no edge real reabre o
  bypass. Continua **não verificado** em produção.
- **F6** — homônimos e duplicatas nos dados reais (`M02-09`, `M22-14`): dano atual ou preventivo?

---

## Por que este documento existe separado

O erro mais caro da auditoria não foi um achado errado — foi um achado **certo no mecanismo e
errado na consequência**, sustentado por uma premissa de ambiente que ninguém tinha medido.
O caso exemplar foi o `M27-05`: dois agentes concluíram "porta 8000 aberta na internet" a
partir de probes rodados de dentro da rede allowlisted. O dono refutou testando pelo 4G.

A lição vale para qualquer auditoria futura deste sistema:

- Confirmação por um segundo observador **do mesmo ponto de observação** não é independência.
- Premissa de ambiente não medida erra nos **dois** sentidos: inflou o `M27-05`, e teria
  deflacionado os 13 achados de GCal se alguém tivesse assumido stub por conveniência.
- Auditoria sobre codebase que recebe ~30 commits/mês nasce envelhecendo. Fixe o SHA no
  cabeçalho e revalide contra `HEAD` antes de publicar.
