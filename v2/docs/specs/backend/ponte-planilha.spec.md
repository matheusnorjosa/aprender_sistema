---
title: Ponte de leitura (agenda para o projeto.planilha; municípios com compra para o DFF e o FRV)
status: canonical
last_verified: 2026-12-18
sources_of_truth:
  - v2/backend/apps/core/views_ponte.py
  - v2/backend/apps/core/services/ponte_planilha.py
  - v2/backend/apps/core/services/compra_elegibilidade.py
  - v2/backend/apps/core/urls.py
  - v2/backend/config/settings.py
  - v2/backend/apps/core/tests/test_ponte_planilha.py
  - v2/backend/apps/core/tests/test_ponte_municipios.py
owner: backend
related:
  - ../INDEX_SDD.md
  - ./README.md
  - ./rbac.spec.md
---

# Ponte com o projeto.planilha (CON-11) e municípios com compra (FC-19)

## Propósito

Depois da virada, os eventos nascem no sistema, mas o projeto.planilha (Apps Script: painel financeiro, Ficha de
Serviço e logística) continua fazendo as contas de horas e pagamento. Esta rota entrega a agenda a ele no formato
que ele já lê da sheets.banco. É **só leitura** e não grava nada além do registro de cada leitura.

A segunda rota (FC-19) entrega ao DFF e ao FRV a lista de municípios com compra, que os dois leem hoje da aba
COMPRAS da sheets.banco. Está descrita em [Municípios com compra (FC-19)](#municípios-com-compra-fc-19).

## Contrato

```http
GET /api/ponte-planilha/agenda/?sheet=Super&de=2026-10-01&ate=2026-10-31
Authorization: Bearer <PONTE_PLANILHA_TOKEN>
```

| Parâmetro | Obrigatório | Valor |
|---|---|---|
| `sheet` | sim | `Super`, `Vidas`, `Brincando`, `ACerta`, `Outros` ou `Fluir` (maiúsculas contam) |
| `de` | não | `AAAA-MM-DD`; padrão `2027-01-02` (a virada); mínimo `2026-10-01` |
| `ate` | não | `AAAA-MM-DD`, inclusive; sem ele, não há fim |

Outros parâmetros são ignorados. A data é o dia do **início** do evento em `America/Fortaleza`.

| Resposta | Quando |
|---|---|
| 200 | Lista JSON, um objeto por evento (mais de um com mais de 5 formadores), sem paginação |
| 400 | `sheet` ou data inválida, `de` antes de `2026-10-01`, ou `ate` antes de `de` |
| 403 | Sem a senha ou com a senha errada (sessão de usuário logado não vale) |
| 404 | `PONTE_PLANILHA_TOKEN` ausente, vazia ou com menos de 32 caracteres: a rota está desligada |
| 405 | Método que não é de leitura |
| 429 | Mais de 120 chamadas por hora |

## Quais eventos

Entram **pendentes e aprovados**. Saem os **reprovados** e os **cancelados na agenda** (`cancelado_na_agenda`; o
cancelado segue publicado no Google, por isso o filtro é explícito). A marca de histórico não filtra: a conferência
de outubro/2026 precisa desses eventos. Fica de fora o **evento sem projeto** (visita comercial e afins, 17/12/2026:
`Solicitacao.gerencia` preenchida; [`evento-sem-projeto.spec.md`](./evento-sem-projeto.spec.md)), em todas as abas,
inclusive "Outros": não é formação. O legado sem projeto (importadores) segue em "Outros".

## Em qual aba

Pela gerência do projeto (`Gerencia.nome`). A aba define o teto de horas do lado de lá.

| `Gerencia.nome` | Aba |
|---|---|
| `SUPERINTENDENCIA` | `Super` |
| `GERENCIA 2` | `Vidas` |
| `GERENCIA 3` | `Fluir` |
| `GERENCIA 4` | `ACerta` |
| `GERENCIA 5`, `GERENCIA BRINCANDO` | `Brincando` |
| qualquer outra, projeto sem gerência ou evento sem projeto | `Outros` |

Evento de 2 ou 3 projetos é uma linha só, com `projeto` = `"A / B / C"` (a gerência é a mesma para todos).

## Nome do projeto

O `projeto` é o nome do cadastro, com uma troca (decisão do dono, 10/12/2026): **`Gestão Escolar` sai como
`IDEB10`**, o nome pelo qual o painel paga as horas exatas. A comparação ignora acento e maiúscula e vale pelo
nome inteiro; em combo, só essa parte muda. As séries (`Gestão Escolar 1`, `2`...) saem com o próprio nome. A
troca não muda a aba: o projeto vai em `Outros` enquanto a gerência dele não for uma das da tabela acima.

## Colunas

Todo valor é **texto**; vazio é `""`. Os nomes são comparados byte a byte pelo consumidor.

| Aba | Município | Nº do encontro | Quem coordena |
|---|---|---|---|
| `Super`, `ACerta`, `Outros` | `município` | `encontro` | `Coordenador` |
| `Vidas` | `município` | `Encontro` | `Coordenador` |
| `Brincando` | `município` | `encontro` | `Gerente` |
| `Fluir` | `Municípios` | `encontro` | `Coordenador 1`, `Coordenador 2` |

Em todas: `tipo`, `data` (`dd/mm/aaaa`), `hora início` e `hora fim` (`HH:MM`), `projeto`, `segmento`,
`Formador 1` a `Formador 5` e `ID Sistema` (id do evento). O município sai como na planilha: `CRATO - CE`.
Não há coluna de horas: quem calcula é o consumidor.

**Pessoas.** Cada coluna de pessoa tem a coluna `CPF <nome da coluna>` ao lado (ex.: `CPF Formador 1`,
`CPF Gerente`), só dígitos, `""` quando não houver.

- Formador = participação `FORMADOR`, na ordem em que foi gravada.
- Quem coordena = o coordenador responsável; sem ele, quem criou o evento.
- `Coordenador 2` só vem preenchido em palestra (primeiro coordenador que acompanha, além do responsável).
- Convidado sem conta sai pelo nome, sem CPF. Sem nome (ou com um e-mail no lugar), sai
  `(convidado sem nome)`.
- O nome é o nome completo do cadastro, que pode diferir do nome curto da aba `usuarios` da planilha. A chave da
  pessoa é o CPF (decisão do dono, 30/11/2026).

## Mais de 5 formadores

O consumidor só lê `Formador 1` a `Formador 5`. Do 6º em diante, o evento se repete em outra linha (uma por
grupo de 5), com os mesmos dados, o **mesmo `ID Sistema`** e os formadores 6 a 10 (11 a 15...) nas colunas
`Formador 1` a `Formador 5`. Por isso o `ID Sistema` pode se repetir: quem usar esse id para não contar o
mesmo evento duas vezes não deve descartar essas linhas.

Na palestra do Fluir, o consumidor paga também quem está em `Coordenador 1` e `Coordenador 2`. Nas linhas
extras essas colunas vêm vazias, e quem coordena não se repete como formador, para não pagar em dobro.

## Tipos de evento (lista fechada)

O consumidor decide horas e valor por palavras do nome do tipo. Nome fora da lista sai como
`TIPO FORA DA LISTA: <nome>`: continua contendo o nome original e fica visível no painel e na Ficha. A comparação
ignora acento e maiúscula.

- `Fluir`: Estudo, Online, FluirCast, Presencial, Workshop, Palestra (fora disso o valor sai R$ 0 lá).
- Demais abas: Presencial, Online, Acompanhamento, Estudo, Reunião, Workshop, Aulão, Seminário, Curadoria.

## Resumo da resposta

O cabeçalho `X-Ponte-Resumo` traz um JSON com contagens: `eventos`, `linhas` (maior que `eventos` quando há
mais de 5 formadores) e, contados em eventos, `sem_municipio`, `sem_projeto`, `sem_formador` (o consumidor
descarta esses sem avisar), `tipo_fora_da_lista` e `mais_de_5_formadores`.

## Segurança e LGPD

- Sai **nome e CPF**. Nunca e-mail, telefone, login, dado bancário, observações, local ou link da reunião.
- Senha de máquina, comparada em tempo constante: a `PONTE_PLANILHA_TOKEN` abre a agenda (e, para o FRV, a rota de
  municípios); a `PONTE_DFF_TOKEN` abre só a de municípios. Com menos de 32 caracteres a senha não vale (a rota
  da agenda não liga), e o log avisa (sem mostrar o valor).
- Limite de 120/h para a máquina; tentativas com senha errada têm limite próprio, por IP.
- Cada leitura grava um `AuditLog` `PONTE_PLANILHA_LEITURA` (`model_name` `PontePlanilha`, sem usuário) com
  aba, intervalo, IP e as contagens do resumo. Sem CPF nem nomes. No ritmo normal são cerca de 580 por dia.
- A resposta vai com `Cache-Control: no-store`. A rota fica fora do schema OpenAPI.
- CPF enviado a outro sistema está na lista de temas do advogado (SEG-09).

## Municípios com compra (FC-19)

Rota de máquina, só leitura, para o DFF e o FRV. Os dois só precisam do conjunto de municípios (não usam quantidade,
projeto nem data), então a resposta tem o mesmo formato que eles já leem da aba COMPRAS e a troca fica na URL e no
cabeçalho.

```http
GET /api/ponte/municipios-com-compra/
Authorization: Bearer <PONTE_DFF_TOKEN ou PONTE_PLANILHA_TOKEN>
```

```json
[
  {"Município": "CRATO", "UF": "CE"},
  {"Município": "SOBRAL", "UF": "CE"}
]
```

- **Sem parâmetros.** Tudo que vier na query é ignorado.
- **Conjunto:** `municipios_liberados(Municipio.objects.all(), None)` (`services/compra_elegibilidade.py`): municípios
  com alguma `DATCompra` **ativa** e de **quantidade maior que 0**, de qualquer ano de uso e qualquer tipo. É a regra
  que libera evento, então "aparece no DFF/FRV" e "pode ter evento" não se separam. Compra sem ano de uso ou sem
  código de produto também conta.
- **Não filtra `Municipio.ativo`.** Município inativo com compra aparece nesta lista, mas não no formulário de evento,
  que só oferece município ativo (`views_lookup.py`). Para tirá-lo das duas, a compra teria de ficar inativa; a tela de Compras não tem botão para isso, só a API.
- **Um item por município**, sem repetir, em ordem de `UF` e depois `nome`. O nome é o do cadastro em
  **MAIÚSCULAS, com acento** (`nome.upper()`: "Teotônio Vilela" sai "TEOTÔNIO VILELA"), como na aba COMPRAS e na
  ponte da agenda. O DFF grava o nome como recebe: "Acopiara" ao lado do "ACOPIARA" já gravado viraria outro
  município. Dois cadastros que só diferem na caixa saem uma vez.
- **Chaves exatas** `"Município"` (com acento) e `"UF"`, texto. Nenhuma outra chave sai: o teste confere o conjunto.
- **Cabeçalhos:** `Cache-Control: no-store` e `X-Ponte-Resumo: {"total": N}`, para quem chama conferir sem contar.

| Resposta | Quando |
|---|---|
| 200 | Lista JSON (vazia, se nenhum município tiver compra), sem paginação |
| 403 | Sem a senha ou com a senha errada (sessão de usuário logado não vale) |
| 404 | `PONTE_DFF_TOKEN` e `PONTE_PLANILHA_TOKEN` ausentes, vazias ou com menos de 32 caracteres: a rota está desligada |
| 405 | Método que não é de leitura |
| 429 | Mais de 60 chamadas por hora do mesmo consumidor, ou da mesma origem que errou a senha |

**Senhas.** Uma por consumidor, `Authorization: Bearer ...`, mínimo de 32 caracteres, comparação em tempo constante.
Cada uma diz **quem** leu, e dá para trocar uma sem derrubar a outra:

| Consumidor | Variável | `quem` na trilha |
|---|---|---|
| DFF | `PONTE_DFF_TOKEN` | `dff` |
| FRV | `PONTE_PLANILHA_TOKEN` (o FRV é do mesmo Apps Script; a variável não existia em produção em 18/12 e precisa ser criada) | `projeto.planilha` |

A senha do DFF **nunca** abre a agenda, que devolve CPF: a agenda só confere a `PONTE_PLANILHA_TOKEN`. Por isso
**os valores têm de ser diferentes**: com as duas iguais, a senha do DFF abriria a agenda. O sistema não recusa,
mas o log avisa em toda chamada às duas rotas (sem mostrar o valor). Senha
configurada com menos de 32 caracteres não vale e o log avisa o nome da variável (nunca o valor), mesmo que a outra
mantenha a rota ligada.

**Limite.** Escopo `ponte_municipios` (60/h), separado do da agenda: um balde por consumidor e outro, por IP, para quem
erra a senha, contado antes da permissão.

**Trilha.** Cada leitura grava um `AuditLog` `PONTE_MUNICIPIOS_LEITURA` (`model_name` `PonteMunicipios`, sem usuário)
com `{"quem", "ip_address", "total"}`. Município é dado público, então a trilha só tem a contagem. A rota fica fora do
schema OpenAPI.

## Ligar e desligar

Gerar a senha (`openssl rand -base64 48`), criar `PONTE_PLANILHA_TOKEN` nas variáveis da stack no Portainer e
recriar o `web` (*Update the stack*, sem *re-pull*). No Apps Script, a mesma senha vai numa Script Property.
Para desligar, esvaziar a variável e recriar o `web`.

Rota de municípios: são **duas senhas diferentes**, uma por consumidor, geradas uma de cada vez.

1. Matheus cria `PONTE_DFF_TOKEN` e `PONTE_PLANILHA_TOKEN` nas **variáveis de ambiente da stack** no Portainer,
   **sem editar o compose**: um byte diferente nele faz a promoção seguinte ser recusada por `compose_drift`.
2. *Update the stack* **sem re-pull**, depois das 18h.
3. A senha do DFF vai para o ambiente do DFF; a da planilha, para uma Script Property do projeto.planilha
   (`SB_TOKEN_SISTEMA`, ou o nome que o projeto usar). Nenhuma passa pelo chat nem entra em repositório.

⚠️ A `PONTE_PLANILHA_TOKEN` **também liga a rota da agenda** (CON-11), que devolve nome e CPF. Criá-la para o FRV
liga as duas. Em 18/12/2026 ela não existia em produção, pelos registros.

Esvaziar a `PONTE_DFF_TOKEN` desliga só o DFF; esvaziar a `PONTE_PLANILHA_TOKEN` desliga o FRV e a agenda.
