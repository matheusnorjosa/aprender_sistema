---
title: Relacionamento (demandas dos municípios e categorias)
status: canonical
last_verified: 2026-12-18
sources_of_truth:
  - v2/backend/apps/core/models/relacionamento.py
  - v2/backend/apps/core/serializers/relacionamento.py
  - v2/backend/apps/core/views/relacionamento.py
  - v2/backend/apps/core/rbac/policies.py
  - v2/backend/apps/core/migrations/0147_seed_create_demanda_municipio_capability.py
  - v2/backend/apps/core/tests/test_relacionamento_api.py
  - v2/backend/apps/core/tests/test_relacionamento_rbac.py
owner: backend
related:
  - ../INDEX_SDD.md
  - ./README.md
  - ./rbac.spec.md
---

# Relacionamento: demandas dos municípios

## Propósito

Um lugar só para o que os municípios pedem ou relatam (WhatsApp, e-mail, telefone ou visita), com categoria,
áreas envolvidas, prazo e linha do tempo. 1ª entrega (16/12/2026): **demandas e categorias**. O encaminhamento
para as outras áreas segue por fora do sistema (e-mail ou WhatsApp) e é anotado na demanda.

## Quem acessa

| Policy pública | Quem tem | Pode |
|---|---|---|
| `manage_demandas_municipio` | superusuário e quem tem `create_demanda_municipio` | tudo abaixo |
| `access_demandas_municipio` (composta) | quem escreve, e a Diretoria (vínculo EQUIPE ou GERENTE vigente na gerência ativa `DIRETORIA`, com `access_integra`) | só ler |

`create_demanda_municipio` nasce **sem grupo e fora de todo pacote de perfil** (migration `0147`): logo depois do
deploy só o superusuário registra. Quem liga a capacidade à função de uma gerência é o superusuário, na tela
Funções. Nenhum grupo dá acesso.

## API

| Método e rota | Policy | Observação |
|---|---|---|
| GET `/api/relacionamento/demandas/` | leitura | paginada (`?page_size`), ordem `-data_contato, -id` |
| POST `/api/relacionamento/demandas/` | escrita | responde o detalhe |
| GET `/api/relacionamento/demandas/{id}/` | leitura | com `encaminhamentos` |
| PATCH `/api/relacionamento/demandas/{id}/` | escrita | muda a situação e corrige; responde o detalhe |
| POST `/api/relacionamento/demandas/{id}/encaminhamentos/` `{texto}` | escrita | responde o encaminhamento criado |
| GET `/api/relacionamento/demandas/resumo/` | leitura | `em_aberto`, `prazo_vencido`, `insatisfacoes_em_aberto`, `concluidas_30_dias` |
| GET `/api/relacionamento/demandas/relatorio/?mes=AAAA-MM` | leitura | o relatório mensal (seção abaixo); `mes` é obrigatório |
| GET `/api/relacionamento/categorias/` | leitura | paginada, ordem alfabética, com `total_demandas` |
| POST `/api/relacionamento/categorias/`, PATCH `/api/relacionamento/categorias/{id}/` `{nome, ativa}` | escrita | |

Não há DELETE nem PUT (405 para quem escreve).

Filtros da lista: `categoria`, `tipo`, `situacao`, `colecao`, `municipio`, `mes` (`AAAA-MM`, pela data do
contato) e `q` (parte do nome do município ou da descrição, ou o número da demanda; não ignora acento).

Campos da demanda: `id`, `municipio` e `municipio_rotulo` ("Município · UF"), `colecao` e `colecao_nome`
(`ProjetoGeral`), `data_contato`, `canal`, `tipo`, `categoria` e `categoria_nome`, `descricao`, `prazo`,
`areas`, `situacao`, `contato_cargo`, `contato_nome`, `observacao_interna`, `origem`, `registrada_por` (nome),
`created_at`, `updated_at`. No detalhe, `encaminhamentos: [{id, texto, autor, criado_em}]`, do mais antigo ao
mais novo.

| Escolha | Valores |
|---|---|
| `canal` | `WHATSAPP` (padrão), `EMAIL`, `TELEFONE`, `VISITA` |
| `tipo` | `SATISFACAO`, `INSATISFACAO`, `PEDIDO_EXTRA`, `DUVIDA` |
| `situacao` | `ABERTA`, `EM_ANDAMENTO`, `AGUARDANDO_AREA`, `CONCLUIDA` |
| `areas` | `PEDAGOGICO`, `LOGISTICA`, `GALPAO`, `SUPORTE`, `COMERCIAL`, `FINANCEIRO`, `DAT` |
| `origem` | `RELACIONAMENTO`, `COMERCIAL`, `COORDENADOR`, `GESTORA`, `ESCUTA` |

## Regras

- Obrigatórios: município, tipo, categoria, descrição e cargo do contato. Limites: descrição 2000, cargo e nome
  120, observação 1000, encaminhamento 2000, nome da categoria 80.
- **Telefone, e-mail e CPF nunca.** Não há campo para eles, e o servidor os recusa no que se escreve. O texto é
  conferido depois de normalizado (NFKC, sem caracteres invisíveis) e gravado como a pessoa escreveu:
  - cargo e nome do contato: nada de "@" nem 8 ou mais dígitos no total;
  - descrição, observação interna e encaminhamento: nada de "@" nem 8 ou mais dígitos seguidos ou separados como
    num telefone ou CPF (espaço, ponto, parênteses, "+" e traços). Passam datas, horários, valores e intervalo de
    anos ("2025-2026"). Mensagem: "Não escreva telefone, e-mail ou CPF.". Também é barrado outro número longo
    escrito assim, como um protocolo ou uma lista de números sem vírgula.
- A data do contato não pode ser no futuro (dia de Fortaleza).
- Quem só lê **não recebe** `contato_nome` nem `observacao_interna` (as chaves não vêm).
- `origem` é sempre `RELACIONAMENTO` pela API e, como `registrada_por`, nunca muda. As outras origens são para as
  entradas do Semáforo, quando ele gravar. Momento reservado da Integra não entra aqui.
- Satisfação nasce `CONCLUIDA`; o resto nasce `ABERTA`. A situação muda de qualquer valor para qualquer outro: não há
  regra de transição, e uma demanda concluída pode ser reaberta.
- Categoria não se apaga: desativa. Categoria desativada não entra em demanda nova nem em correção, mas a que a
  demanda já tem continua aceita. Nome único sem diferenciar maiúsculas (400 também quando duas pessoas gravam
  o mesmo nome ao mesmo tempo).
- Linha do tempo (só acrescenta, gravada pelo servidor):
  - ao registrar, "Demanda registrada por {nome} ({canal})." e um "Encaminhada para {área}." por área;
  - ao mudar a situação, "Situação alterada para “{situação}”.";
  - ao corrigir qualquer outro campo, "Demanda corrigida por {nome}.".
- PATCH sem mudança real não grava nada. Corrigir não muda a situação sozinho, mesmo virando Satisfação, e não
  cria as linhas "Encaminhada para" das áreas acrescentadas.
- **AuditLog** (`Demanda`, `CategoriaDemanda`, `EncaminhamentoDemanda`; `CREATE`/`UPDATE`): só ids, escolhas e os
  nomes dos campos mudados. Nunca nome, descrição ou texto.

## Indicadores

Sobre todas as demandas (os filtros da lista não se aplicam), com o dia de Fortaleza:

- em aberto: situação diferente de concluída;
- prazo vencido: em aberto com prazo antes de hoje (sem prazo não vence);
- insatisfações em aberto;
- concluídas em 30 dias: concluídas com **data do contato** nos últimos 30 dias (não há data de conclusão).

## Relatório mensal

`GET /api/relacionamento/demandas/relatorio/?mes=AAAA-MM`: o que o Relacionamento leva primeiro à Diretoria.
Lê quem lê as demandas (`access_demandas_municipio`, a Diretoria inclusive). `mes` falta ou não é `AAAA-MM`: 400
(`Informe o mês no formato AAAA-MM.` / `Use o formato AAAA-MM.`); só valem os anos de 2000 a 2100. Os filtros da
lista não se aplicam, e `2026-1` vale como `2026-01` (a resposta traz `mes` normalizado).

**Conta pela data do contato** (`data_contato`, um dia, sem fuso), como o filtro `mes` e os indicadores: não há
data de conclusão, então uma demanda concluída em dezembro com contato em novembro conta em novembro. Situação
não entra na conta. O mês anterior é o mês-calendário anterior (janeiro compara com dezembro do ano anterior).

| Campo | Conteúdo |
|---|---|
| `mes`, `mes_anterior` | `AAAA-MM` |
| `total`, `total_mes_anterior` | demandas de cada mês |
| `por_tipo` | `{SATISFACAO, INSATISFACAO, PEDIDO_EXTRA, DUVIDA: {total, total_mes_anterior}}`, sempre os quatro |
| `por_categoria` | `[{categoria_id, nome, total, total_mes_anterior}]`; sem categoria vira "Sem categoria" (`categoria_id` nulo); a categoria sem demanda no mês entra (total 0) só se teve no anterior; ordem: total, nome |
| `por_colecao` | `[{colecao_id, nome, total, insatisfacoes}]` do mês, sem as demandas sem coleção (a tela diz quantas são, pela diferença para o `total`) |
| `por_municipio` | os 8 com mais demandas no mês, `[{municipio_id, rotulo "Nome · UF", total, insatisfacoes}]`; empate por nome, UF e id |
| `por_area` | `[{area, total}]` do mês, só áreas com demanda; cada área da demanda conta uma vez, então a soma pode passar do `total` |

Só contagens e nomes de categoria, coleção e município: nunca descrição, cargo, nome ou observação do contato,
nem nome de quem registrou (o corpo é igual para quem escreve e para quem só lê). Cinco consultas, qualquer que
seja o número de demandas. Não há "marcar como enviado à Diretoria": o envio segue fora do sistema.

## Pontos de atenção

- O nome de quem registrou ou corrigiu fica escrito no texto da linha do tempo: a anonimização da conta
  (`services/anonimizacao.py`) não reescreve esse texto.
- O nome e o cargo do contato no município são dado pessoal de terceiro, sem prazo de retenção definido.
- Só a API confere `areas` (não há constraint no banco) e o prazo não é comparado com a data do contato. Uma
  entrada que grave fora da API (o Semáforo, por exemplo) precisa repetir essas conferências.
