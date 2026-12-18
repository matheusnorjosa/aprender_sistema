---
title: ICA da Integra (a carteira)
status: canonical
last_verified: 2026-12-18
sources_of_truth:
  - v2/backend/apps/core/models/ica_carteira.py
  - v2/backend/apps/core/models/auditoria.py
  - v2/backend/apps/core/migrations/0149_ica_carteira.py
  - v2/backend/apps/core/services/ica_carteira.py
  - v2/backend/apps/core/services/lgpd_export_service.py
  - v2/backend/apps/core/services/projeto_merge.py
  - v2/backend/apps/core/services/anonimizacao.py
  - v2/backend/apps/core/serializers/ica_carteira.py
  - v2/backend/apps/core/serializers/auditoria.py
  - v2/backend/apps/core/views/ica_carteira.py
  - v2/backend/apps/core/urls.py
  - v2/backend/apps/core/rbac/policies.py
  - v2/backend/apps/core/tests/test_ica_carteira_api.py
  - v2/backend/apps/core/tests/test_ica_carteira_rbac.py
owner: backend
related:
  - ../INDEX_SDD.md
  - ./README.md
  - ./rbac.spec.md
  - ./relacionamento.spec.md
---

# ICA da Integra: a carteira

Esta versão cobre só a **carteira** (primeiro PR de código do ICA, 18/12/2026). Fórmula, pesos, faixas, perfis e o que
ainda é simulado nas telas entram com o texto do ICA (PR separado), que estende este arquivo.

## Propósito

A carteira diz **quem cuida de qual município e de qual projeto, com início e fim**. A coleção sai do projeto
(`Projeto.projeto_geral`). É a futura fonte única dessa informação (decisão de Matheus de 18/12/2026): o Plano Anual e
o DFF passam a ler dela num PR posterior, depois da carga da virada, com plano próprio. Até lá, três lugares dizem
"quem atende qual município" (Plano Anual, esta carteira e a lista do DFF), e o ICA lê só esta.

**Nada vem de importação.** A tabela nasce vazia e é digitada pela tela em 2027 (a tela é outro PR). A carteira de
2026 do Plano Anual fica como histórico e não é lida aqui. Com a carteira vazia, a leitura devolve `200` e lista vazia.

## Quem acessa

Toda rota exige a policy `manage_ica_pesos` (`CanManageIcaPesos`): o superusuário e a SPE (vínculo EQUIPE ou GERENTE
vigente na gerência `SPE` ativa, com `access_integra`). **Não** é `access_ica`: as gerentes da Superintendência e a
Diretoria abrem o ICA, mas o recorte por pessoa (cada gerente vendo só os dela) só existe depois. Nenhum grupo dá
acesso, e não há policy nem capacidade nova. Quando a Gerente Operacional virar cargo marcado, a escrita se abre a ela
por uma policy composta própria.

## API

| Método e rota | Faz |
|---|---|
| GET `/api/integra/ica/carteira/?data=AAAA-MM-DD` | a carteira vigente na data (padrão: hoje em Fortaleza); `data` inválida ou fora de 2000 a 2100 dá `400` |
| POST `/api/integra/ica/carteira/` | cria o vínculo; `201` com o vínculo e `aviso` |
| POST `/api/integra/ica/carteira/{id}/encerrar/` `{data?}` | grava ou antecipa o fim (padrão: hoje) e quem encerrou; `200` com o vínculo |
| POST `/api/integra/ica/carteira/{id}/anular/` | marca o vínculo digitado errado, com quem e quando; `200` com o vínculo |

Não há PUT, PATCH nem DELETE. Quem não tem a policy recebe `403` na lista antes de o método ser olhado; quem tem recebe
`405`; no detalhe não há rota (`404`). Toda resposta, inclusive o `403`, vai com `Cache-Control: no-store`. A lista não
é paginada e vem ordenada por município, projeto e id. Recusa de regra é `400` com o texto em `non_field_errors`; o
texto diz o período (e a véspera, quando é passagem de carteira) e **nunca cita pessoa**.

Campos da leitura: `id`, `coordenador` (id), `coordenador_nome` e `coordenador_ativo` (a conta está ativa),
`municipio` (id) e `municipio_rotulo` ("Município · UF"), `projeto` (id) e `projeto_nome`, `colecao` (id ou nulo) e
`colecao_nome`, `valid_from`, `valid_to`, `co_lideranca` (calculada), `criado_por`, `encerrado_por`, `anulado_em`,
`anulado_por`, `created_at`, `updated_at`. **Nunca** CPF, login, e-mail nem senha: o nome exibido é `str(usuario)`
(sem nome cadastrado, `Usuario #id`). O POST devolve também `aviso` (nulo, salvo na passagem de carteira).

Criar aceita `coordenador`, `municipio` e `projeto` (ids), `valid_from` (padrão: hoje), `valid_to` (opcional, para
digitar um vínculo que já acabou) e `co_lideranca` (padrão falso, é a confirmação de quem digita). `criado_por`,
`encerrado_por` e `anulado_por` são do servidor.

## Regras

### Janela e datas

De `valid_from` a `valid_to`, as duas pontas **inclusivas**; `valid_to` vazio = aberto. `valid_to` é o **último dia** em
que o coordenador responde. O banco recusa `valid_to` antes de `valid_from` (`carteira_vinculo_janela_valida`). Toda
data (início, fim, encerramento e a data consultada) fica entre **01/01/2000 e 31/12/2100**: fora disso é erro de
digitação e dá `400`.

### Sobreposição e co-liderança

No serviço `vincular`, dentro de `transaction.atomic()`, com lock da linha do município (o lock sobre um conjunto vazio
não serializa ninguém) e das linhas que cruzam:

- o mesmo coordenador nunca tem duas janelas que se cruzam no mesmo município e projeto;
- **outro** coordenador na mesma janela só entra com `co_lideranca=true`; `co_lideranca=true` sem esse cruzamento é
  recusado;
- a marca **não é coluna**: é calculada pelo cruzamento de janelas de coordenadores diferentes, então aparece **nos
  dois** vínculos do par e some quando um deles é anulado ou tem o fim antecipado para antes do cruzamento. Janela já
  fechada que cruza também conta.

Corrida que escape da conferência (índice parcial `carteira_vinculo_aberto_unico`: um só vínculo aberto e não anulado
por coordenador, município e projeto) vira a mesma recusa (`400`), nunca `500`.

A trava olha **município e projeto**; não distingue série nem segmento.

### Passagem de carteira no mesmo dia

Como o fim é inclusive, quem é encerrado "hoje" ainda responde hoje. Para "encerrar A em D e pôr B a partir de D" não
ser recusado nem virar co-liderança: ao criar B com início em D, **sem** co-liderança, se todos os vínculos que cruzam
foram **encerrados** (pelo `encerrar`) com fim exatamente em D e começaram antes de D, eles passam a terminar em **D-1**,
na mesma transação, com registro do valor anterior, e a resposta traz o `aviso`. Nos outros casos nada é mexido e o
`400` explica:

- anterior aberto, ou com fim planejado na criação: encerre-o na véspera (a mensagem diz a data) e crie o novo;
- anterior que começou no próprio dia D (ou depois): anule-o, se foi digitado errado, ou marque co-liderança.

### Encerrar

Grava `valid_to` e `encerrado_por`. **Só antecipa o fim**: vale para vínculo aberto e para vínculo com fim (inclusive o
digitado na criação), desde que a data nova seja **anterior** ao fim atual; nunca estica nem reabre. Recusa fim antes do
início e vínculo anulado. Vínculo que não vai começar não se encerra: anula-se.

### Anular

Para o vínculo digitado errado, em qualquer data (futuro, aberto ou já encerrado). Grava `anulado_em` e `anulado_por` e
**não apaga nada**. O anulado não conta em `vigentes_em`, na sobreposição, na co-liderança nem no índice do vínculo
aberto, e é o que o cálculo do ICA deve ignorar. Não há como desanular: digite de novo. Anular o novo vínculo de uma
passagem de carteira **não** devolve o dia ao anterior; se for o caso, anule o anterior também e digite-o de novo.

### Conta e projeto

- Não entra coordenador com a conta desativada ou anonimizada, nem projeto inativo.
- **Desativar ou anonimizar a pessoa não encerra os vínculos dela** (decisão): alguém encerra ou anula à mão, e o GET
  mostra `coordenador_ativo=false` para isso não passar despercebido. Inativar o projeto também não encerra.
- **Município suspenso continua na carteira** (não há filtro por `ativo`): o que ele pesa é do cálculo.

### Nunca apaga

Decisão 57: encerra-se ou anula-se. As seis chaves estrangeiras (coordenador, município, projeto, `criado_por`,
`encerrado_por`, `anulado_por`) são `PROTECT`: apagar município, projeto ou usuário com vínculo falha (a API responde
`409` "Vínculos da carteira"), inclusive quando o vínculo está anulado.

## Fusão de projetos (o que fica quebrado)

`projeto_merge` (comando `merge_projeto_duplicates`) passa por fora de `vincular`: troca o projeto direto no banco. Os
vínculos vão para o projeto que sobra, e:

1. **as regras não são conferidas:** o mesmo coordenador pode ficar com duas janelas que se cruzam no mesmo município e
   projeto (se uma delas for fechada);
2. dois coordenadores que ficarem no mesmo par **aparecem em co-liderança sem ninguém ter confirmado**;
3. **não há registro** na trilha da carteira;
4. se o mesmo coordenador tiver vínculo **aberto** nos dois projetos, a fusão falha alto e não grava nada.

Depois de uma fusão com a carteira preenchida, confira os pares do projeto que sobrou e anule o que ficou repetido.

## Registro de tudo

Só ids: pessoa aparece como `u<id>`, nunca nome, CPF, login nem e-mail.

| Evento | `action` | `details` |
|---|---|---|
| criar | `CREATE` (`CarteiraVinculo`) | `vinculo_id`, `coordenador` (`u<id>`), `municipio_id`, `projeto_id`, `valid_from`, `valid_to`, `co_lideranca` (o que foi confirmado) |
| encerrar ou passagem | `UPDATE` | `vinculo_id`, `campos: ["valid_to"]`, `antes`, `depois` |
| anular | `UPDATE` | `vinculo_id`, `campos: ["anulado_em"]`, `antes`, `depois` |
| ler | `ICA_CARTEIRA_LEITURA` | `rota`, `data`, `quantidade` (quem leu é o `usuario` do registro; nunca a lista) |

A escrita grava o registro **na mesma transação**: se o registro falhar, a escrita não vale. A leitura é o contrário:
falha ao registrar não derruba a leitura, mas vai para o log de erro. Leitura negada (`403`) não é registrada.

**Quem lê a trilha não remonta a carteira.** `/api/audit-logs/` abre para DAT e Controle (`access_audit_logs`), que não
abrem a carteira. Nos registros de `CarteiraVinculo`, quem não é superusuário recebe só `vinculo_id`, `campos`, `rota`,
`data` e `quantidade`; o registro completo continua no banco e o superusuário o vê.

## Dados pessoais, base legal e retenção (RASCUNHO, para Matheus confirmar)

> Nada abaixo passou por parecer jurídico. A Política de Privacidade hoje fala em "gestão das formações e da agenda" e
> não cita a carteira.

- **O que é dado pessoal aqui:** qual coordenador responde por quais municípios e projetos, e em que período; quem
  criou, encerrou e anulou cada vínculo. Não há nota, índice nem avaliação de pessoa na carteira.
- **Finalidade proposta:** organizar quem acompanha cada município e projeto e, depois, medir a carga de trabalho da
  equipe (o ICA).
- **Base legal proposta:** execução do contrato de trabalho ou de prestação de serviço (LGPD art. 7º, V) para registrar
  quem responde por quê; legítimo interesse (art. 7º, IX) para a gestão da distribuição. O índice por pessoa (cálculo,
  que ainda não existe) precisa de avaliação própria antes de abrir a quem não é da SPE (arts. 18 e 20).
- **Retenção proposta:** o vínculo não é apagado (decisão 57); o arquivo cifrado depois de 5 anos, regra geral de
  Matheus, **não existe ainda para esta tabela**. A trilha de auditoria é apagada depois de 1825 dias
  (`AUDITLOG_RETENTION_DAYS`).
- **Titular:** o dossiê (`GET /api/me/export/` e o comando `lgpd_export`) traz os vínculos em que a pessoa é o
  coordenador, inclusive os anulados (`carteira_vinculos`). A correção é por encerrar ou anular.
- **Anonimização:** preserva a linha do usuário (FK `PROTECT`); o vínculo continua apontando para a conta anonimizada,
  que aparece como `Usuario #id`.

## Fora deste PR

Tela de digitação (ICA-3c), cálculo e faixas (ICA-7), séries e turmas (ICA-3d), cargos e vínculo coordenador-gestora
(ICA-5a), registro de exportação (ICA-11a), recorte por pessoa (ICA-13) e a troca de fonte do Plano Anual e do DFF
(ICA-14). Nada do Semáforo nem do Mobiliza é tocado. A API só abre para sessão de pessoa: leitura de máquina não está
prevista.

## Pontos de atenção

- **Limpezas e o "reiniciar 2027 limpo":** a carteira é **tabela dependente** (as FK `PROTECT` bloqueiam apagar projeto,
  município ou usuário com vínculo, até anulado). Hoje é inofensivo (vazia); qualquer limpeza em massa depois de haver
  vínculos digitados precisa listá-la.
- **Co-liderança não divide números:** como repartir professores e turmas entre dois coordenadores fica para o cálculo.
- **Migração:** só `CreateModel`, sem `RunPython` e sem tocar tabela existente; entra na cadeia do app `core` e deve
  ser renumerada ao mergear (outros PRs também abrem migração).
