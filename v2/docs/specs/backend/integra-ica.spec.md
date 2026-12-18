---
title: ICA da Integra (a carteira)
status: canonical
last_verified: 2026-12-18
sources_of_truth:
  - v2/backend/apps/core/models/ica_carteira.py
  - v2/backend/apps/core/migrations/0149_ica_carteira.py
  - v2/backend/apps/core/services/ica_carteira.py
  - v2/backend/apps/core/serializers/ica_carteira.py
  - v2/backend/apps/core/views/ica_carteira.py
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
| GET `/api/integra/ica/carteira/?data=AAAA-MM-DD` | a carteira vigente na data (padrão: hoje em Fortaleza); `data` inválida dá 400 |
| POST `/api/integra/ica/carteira/` | cria o vínculo; `201` com o vínculo |
| POST `/api/integra/ica/carteira/{id}/encerrar/` `{data?}` | grava o fim (padrão: hoje) e quem encerrou; `200` com o vínculo |

Não há PUT, PATCH nem DELETE: na lista é `405`, e o detalhe nem tem rota (`404`). Toda resposta, inclusive o `403`, vai
com `Cache-Control: no-store`. A lista não é paginada e vem ordenada por município, projeto e id.

Campos da leitura: `id`, `coordenador` (id) e `coordenador_nome`, `municipio` (id) e `municipio_rotulo` ("Município ·
UF"), `projeto` (id) e `projeto_nome`, `colecao` (id ou nulo) e `colecao_nome`, `valid_from`, `valid_to`,
`co_lideranca`, `criado_por` e `encerrado_por` (ids), `created_at`, `updated_at`. **Nunca** CPF, login, e-mail nem
senha: o nome exibido é `str(usuario)`.

Criar aceita `coordenador`, `municipio` e `projeto` (ids), `valid_from` (padrão: hoje), `valid_to` (opcional, para
digitar um vínculo que já acabou) e `co_lideranca` (padrão falso). `criado_por` e `encerrado_por` são do servidor.

## Regras

- **Janela:** de `valid_from` a `valid_to`, as duas pontas **inclusivas**; `valid_to` vazio = aberto. O banco recusa
  `valid_to` antes de `valid_from` (`carteira_vinculo_janela_valida`) e mais de um vínculo **aberto** do mesmo
  coordenador no mesmo município e projeto (índice parcial `carteira_vinculo_aberto_unico`).
- **Sobreposição** (serviço `vincular`, dentro de `transaction.atomic()` com lock da linha do município, porque o lock
  sobre um conjunto vazio não serializa ninguém): o mesmo coordenador nunca tem duas janelas que se cruzam no mesmo
  município e projeto; **outro** coordenador na mesma janela só entra com `co_lideranca=true`. A marca vale para quem
  chega: o vínculo que já existia não é alterado, e a co-liderança de um par se lê pelos vínculos vigentes dele. A marca
  não se desfaz sozinha quando um dos dois sai. Corrida que escape da conferência vira a mesma recusa (`400`), nunca `500`.
- **Município suspenso continua na carteira** (não há filtro por `ativo`): o que ele pesa é do cálculo.
- **Nunca apaga** (decisão 57). `encerrar` só vale para vínculo aberto, recusa fim antes do início e grava `valid_to`
  e `encerrado_por`. Para cancelar um vínculo que ainda não começou, encerra-se na data do início.
- As cinco chaves estrangeiras (coordenador, município, projeto, `criado_por`, `encerrado_por`) são `PROTECT`: apagar
  município, projeto ou usuário com vínculo falha (a API responde `409` "Vínculos da carteira"). A fusão de projetos
  (`projeto_merge`) repassa os vínculos ao projeto que sobra; se os dois tiverem o mesmo vínculo aberto, ela falha
  alto e não grava nada.

## Registro de tudo

Só ids: pessoa aparece como `u<id>`, nunca nome, CPF, login nem e-mail.

| Evento | `action` | `details` |
|---|---|---|
| criar | `CREATE` (`CarteiraVinculo`) | `vinculo_id`, `coordenador` (`u<id>`), `municipio_id`, `projeto_id`, `valid_from`, `valid_to`, `co_lideranca` |
| encerrar | `UPDATE` | `vinculo_id`, `campos: ["valid_to"]`, `antes`, `depois` |
| ler | `ICA_CARTEIRA_LEITURA` | `rota`, `data` (quem leu é o `usuario` do registro) |

A escrita grava o registro **na mesma transação**: se o registro falhar, a escrita não vale. A leitura é o contrário:
falha ao registrar não derruba a leitura, mas vai para o log de erro. Leitura negada (`403`) não é registrada.

## Fora deste PR

Tela de digitação (ICA-3c), cálculo e faixas (ICA-7), séries e turmas (ICA-3d), cargos e vínculo coordenador-gestora
(ICA-5a), registro de exportação (ICA-11a), recorte por pessoa (ICA-13) e a troca de fonte do Plano Anual e do DFF
(ICA-14). Nada do Semáforo nem do Mobiliza é tocado. A API só abre para sessão de pessoa: leitura de máquina não está
prevista.

## Pontos de atenção

- **Limpezas e o "reiniciar 2027 limpo":** a carteira é **tabela dependente** (as FK `PROTECT` bloqueiam apagar projeto,
  município ou usuário com vínculo). Hoje é inofensivo (vazia); qualquer limpeza em massa depois de haver vínculos
  digitados precisa listá-la.
- **Anonimização de conta:** preserva a linha do usuário (FK `PROTECT`), então o vínculo continua apontando para ela.
- **Migração:** só `CreateModel`, sem `RunPython` e sem tocar tabela existente; entra na cadeia do app `core` e deve
  ser renumerada ao mergear (outros PRs também abrem migração).
