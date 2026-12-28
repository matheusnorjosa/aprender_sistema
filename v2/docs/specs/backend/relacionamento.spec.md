---
title: Relacionamento (demandas dos municípios, categorias e Expedição Aprender)
status: canonical
last_verified: 2026-12-21
sources_of_truth:
  - v2/backend/apps/core/models/relacionamento.py
  - v2/backend/apps/core/serializers/relacionamento.py
  - v2/backend/apps/core/views/relacionamento.py
  - v2/backend/apps/core/services/relacionamento_historico.py
  - v2/backend/apps/core/rbac/policies.py
  - v2/backend/apps/core/migrations/0147_seed_create_demanda_municipio_capability.py
  - v2/backend/apps/core/tests/test_relacionamento_api.py
  - v2/backend/apps/core/tests/test_relacionamento_rbac.py
  - v2/backend/apps/core/tests/test_relacionamento_municipio.py
  - v2/backend/apps/core/tests/test_relacionamento_expedicao.py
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

**18/12/2026, decisão de Matheus: quem lê as demandas lê também compras, formações e eventos do município.** É uma
ampliação de leitura consciente, pela mesma policy `access_demandas_municipio` (a pessoa do Relacionamento, a
Diretoria e o superusuário): não há policy nova, e nada muda em `ACCESS_POLICIES` nem na matriz de recursos. A
rota é a do histórico do município (seção abaixo); quem só lê continua sem o nome do contato e sem a observação
interna das demandas.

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
| GET `/api/relacionamento/municipios/` | leitura | os municípios da busca, `[{id, nome, uf}]` em ordem de nome, sem paginação: só os que têm compra válida (ativa e com quantidade, a regra de `municipios_liberados`) ou alguma demanda; o inativo também entra (Matheus, 21/12/2026). Uma consulta |
| GET `/api/relacionamento/municipios/{id}/` | leitura | o histórico do município (seção abaixo); não há escrita |
| GET `/api/relacionamento/categorias/` | leitura | paginada, ordem alfabética, com `total_demandas` |
| GET `/api/relacionamento/expedicoes/`, `/{id}/`, `/boletim/`, `/parceiros/` | leitura | a Expedição Aprender (seção própria abaixo) |
| POST `/api/relacionamento/expedicoes/`, PATCH `/{id}/`, POST `/{id}/etapa/` e `/{id}/resultado/` | escrita | respondem o detalhe da visita |
| POST `/api/relacionamento/categorias/`, PATCH `/api/relacionamento/categorias/{id}/` `{nome, ativa}` | escrita | |

Não há DELETE nem PUT (405 para quem escreve).

Filtros da lista: `categoria`, `tipo`, `situacao`, `colecao`, `municipio`, `mes` (`AAAA-MM`, pela data do
contato), `vencida` (em aberto e com o prazo passado, como o indicador) e `q` (parte do nome do município ou da descrição, ou o número da demanda; não ignora acento).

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

## Histórico do município

`GET /api/relacionamento/municipios/{id}/`: tudo do município num lugar só. Lê quem lê as demandas (decisão de
18/12/2026, em "Quem acessa"); a rota não aceita escrita (405 para quem escreve, 403 para quem não). Abre também o
**município inativo** (`ativo: false`); id que não existe: 404. Oito consultas (o município e uma por seção, mais os
formadores), qualquer que seja o número de linhas.

| Campo | Conteúdo |
|---|---|
| `municipio` | `{id, nome, uf, ativo}` |
| `demandas` | todas as do município, no mesmo formato da lista (`DemandaSerializer`): quem só lê não recebe `contato_nome` nem `observacao_interna` |
| `compras` | `DATCompra` ativas do município, do ano de uso mais novo ao mais antigo (sem ano por último): `ano_uso`, `data_compra`, `colecao` (a do projeto; pode ser nula), `projeto`, `produto` (o cadastrado, ou a descrição escrita na compra), `tipo_compra` (rótulo), `tipo` (Aluno ou Professor), `quantidade`. Sem valor em dinheiro: a tela de Compras não o pede desde 18/12/2026 e a compra nasce com `valor_unitario=0.00`, então o que estiver no banco não diz quanto custou |
| `compras_por_ano` | `[{ano, itens, quantidade}]`; `ano` nulo = "Sem ano", por último |
| `formacoes` | `Formacao` dos planos **ativos** do município: `ano` (do plano), `projeto`, `numero_formacao`, `data_formacao` (nula = não agendada), `status`, `realizada`, `modalidade`, `carga_horaria`, `formador_nome` |
| `formacoes_por_ano` | `[{ano, previstas, realizadas}]`: como o resumo por projeto do DAT, só conta a formação **com data**; `realizadas` é `realizada=True`, marcada à mão: a carga não a traz, então zero não quer dizer que nada aconteceu |
| `eventos` | `Solicitacao` **aprovadas** do município, do mais novo ao mais antigo, sem as canceladas na agenda com o Cancelar confirmado (`cancelado_confirmado_q`): `id`, `inicio`, `fim` (com o fuso de Fortaleza, -03:00), `titulo`, `tipo_evento`, `projetos` ("A / B"), `coordenador`, `formadores`, `historico_marcado` |
| `linha_do_tempo` | `[{id, data, tipo (demanda, compra, formacao, evento ou visita), titulo}]`, do mais novo ao mais antigo |

- **Dinheiro e carga horária saem como texto** (`"1234.50"`), em `Decimal`; os totais por ano são somados no
  servidor, sobre as linhas lidas, sem `float`.
- **`titulo` do evento**: a Solicitação não tem título; é "Tipo do evento · Projeto A / Projeto B".
- **Evento sem projeto** (o S1, de 17/12/2026), **de qualquer setor**, entra nos eventos e na linha do tempo
  (decisão de Matheus, 20/12/2026): sai com a data, a hora, o tipo (que é o título) e quem criou; o setor não sai.
- **`ano_uso` fora de 1 a 9999** (erro de digitação) não vira data: a compra fica fora da linha do tempo.
- **`coordenador`**: o responsável pelo evento; sem responsável, quem criou (como Meus Eventos). **`formadores`**: os
  participantes com papel `FORMADOR` que têm conta. Os dois pelo nome (`str(usuario)`), nunca pelo login (CPF).
  Convidado externo (só e-mail ou nome) e quem apenas acompanha não saem.
- **Linha do tempo**: a `data` do evento é o dia de Fortaleza (01:30 UTC ainda é o dia anterior). A compra sem
  `data_compra` entra no dia 1º de janeiro do ano de uso, e o título diz "sem data; ano de uso"; a compra sem data e
  sem ano e a formação sem data ficam de fora. O título da demanda é o tipo e a categoria, nunca a descrição.
  O da formação só diz "Agendada" até o dia dela. A visita da Expedição entra na data dela, com o parceiro no título
  e "(marcada)" até a etapa 9; a sem data, a adiada e a cancelada ficam de fora.
- **Nunca sai**: `observacoes` (da compra, do plano e do evento), `local`, e-mail, convidados, quem gravou
  (`created_by`) e login. Os testes procuram esses textos no JSON inteiro.

## Expedição Aprender

As visitas de municípios à Aprender (fatia 3; desenho aprovado por Matheus em 21/12/2026). Mesmas policies das
demandas, sem capacidade nova. Uma visita não se apaga: cancela-se.

| Rota (`/api/relacionamento/expedicoes/…`) | O que faz |
|---|---|
| GET `` | todas, sem paginação, sem data primeiro e depois da mais nova à mais antiga; sem nomes, só `total_visitantes` |
| POST ``, PATCH `{id}/` | `parceiro`, `data`, `colecoes` (ids), `municipios` (ids), `visitantes`, `suspensao`, `relatorio`. As listas, quando vêm, são a lista inteira |
| GET `{id}/` | a visita com `colecoes`, `visitantes`, `etapas` (as 10, com título e responsável), `relatorio`, `registrada_por` |
| POST `{id}/etapa/` `{numero, concluida_em}` | conclui a etapa na data; `null` reabre |
| POST `{id}/resultado/` `{municipio, resultado, resultado_em}` | marca o resultado do município; texto vazio limpa |
| GET `boletim/?ano=AAAA` | a eficiência das visitas do ano (sem `ano`, o corrente; 2000 a 2100) |
| GET `parceiros/` | os nomes já usados, para sugerir |

- **`parceiro` é texto**: o sistema não tem o cadastro de parceiros, e por isso não confere a área deles.
- **Municípios**: qualquer um, também quem nunca comprou (a visita é de captação). Ao menos um.
- **`situacao`** (só leitura) sai das etapas e de `suspensao`: `CONCLUIDA` (etapa 10), `REALIZADA` (etapa 9), senão
  `ADIADA`, `CANCELADA` ou `EM_PREPARACAO`.
- **Etapas** em qualquer ordem, menos duas. A 9 (a visita) exige data que já chegou e visita não suspensa; a 10 (o
  relatório) exige a 9 e o texto do relatório. Visita cancelada não muda de etapa; adiada continua em preparação.
- **Visita realizada** não perde a data, não vai para o futuro e não é adiada nem cancelada. A etapa 9 só reabre sem
  relatório concluído e sem resultado marcado.
- **Resultado** é marcado à mão (não vem das compras), depois da visita. `FECHADO` exige a data, entre a visita e
  hoje; `EM_NEGOCIACAO` e `NAO_FECHOU` não têm data. Município com resultado não sai da visita.
- **Boletim**: só visitas realizadas. `fechados` conta contrato em até 365 dias da visita; depois disso é
  `fechados_depois` e não entra na `conversao`. Município que veio em duas visitas conta nas duas.
- **Visitantes** (nome, cargo, função, município, transporte): telefone, e-mail e CPF nunca, como no contato da
  demanda. **Quem só lê não recebe `nome`.** A tarefa diária `apagar_nomes_de_visitantes` (03:30) apaga o nome 365
  dias depois da visita (sem data, do registro) e deixa cargo, função e município. Visita mais antiga que isso não
  aceita visitantes, e a que tem nomes guardados não aceita data que os deixe vencidos (erro de ano digitado).
- **AuditLog** (`VisitaExpedicao`): ids, contagens, escolhas e nomes dos campos. Nunca nome, parceiro ou relatório.

Fora desta entrega: área do parceiro, hospedagem, brindes e acesso do parceiro ao sistema.

## Pontos de atenção

- O relatório da visita é texto livre e não tem prazo de guarda: o servidor recusa telefone, e-mail e CPF, mas não
  reconhece nome de pessoa.
- O nome de quem registrou ou corrigiu fica escrito no texto da linha do tempo: a anonimização da conta
  (`services/anonimizacao.py`) não reescreve esse texto.
- O nome e o cargo do contato no município são dado pessoal de terceiro, sem prazo de retenção definido.
- Só a API confere `areas` (não há constraint no banco) e o prazo não é comparado com a data do contato. Uma
  entrada que grave fora da API (o Semáforo, por exemplo) precisa repetir essas conferências.
