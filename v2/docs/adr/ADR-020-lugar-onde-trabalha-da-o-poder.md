# ADR-020 — Lugar onde a pessoa trabalha dá o poder

| Campo         | Valor                                                                                     |
| ------------- | ----------------------------------------------------------------------------------------- |
| **Status**    | Aceito; emendado em 01/12/2026 (funções do setor em tabela, LIB-64)                       |
| **Data**      | 2026-10-06                                                                                |
| **Decisor**   | Dono do sistema (meio-termo aprovado em 06/10/2026)                                        |
| **Relacionado** | [rbac.spec.md](../specs/backend/rbac.spec.md), [ADR-019](ADR-019-metrics-composition-or.md) |

## Contexto

Hoje o poder de uma pessoa vem de sete fontes que não se conversam. As que pesam: o grupo de
setor (13), o grupo de função (5), a matriz Grupo×Capacidade editável pela tela e pelo admin
(`PermissaoFuncional.groups`), os pares Setor×Função que aprovam (`APPROVER_COMPOSITES`), o
vínculo `EquipeGerencia` (GERENTE na Superintendência aprova; os vínculos dão escopo), o texto
`Projeto.setor == Gerencia.setor_canonico` no escopo das listas e o superusuário.

Consequência: cadastrar alguém do DAT como "Equipe administrativa" na gerência DAT não dá
nenhum poder do DAT. O poder só chega quando alguém põe a pessoa no grupo "DAT", em outra tela,
e some só quando alguém lembra de tirá-la. O seed e a produção já divergem na matriz.

## Decisão

1. **Perfil da gerência → pacote em código.** Cada gerência ganha um perfil de valores fixos
   (`PADRAO`, `ADMIN_OPERACIONAL`, `CONTROLE`, `APROVACAO`, `DIRETORIA`). Cada perfil tem um
   pacote de capacidades escrito em código, versionado e testado. Gerência pedagógica fica em
   `PADRAO`, de pacote vazio.
   **Emenda de 01/12/2026 (LIB-64 PR 2): funções em tabela.** O pacote em código virou a carga inicial das
   funções de cada setor (`FuncaoSetor`, ver "Emenda: funções do setor" abaixo). O perfil só semeia as
   funções da gerência nova e reserva o nome; mudar o pacote ou o perfil já não muda o poder de ninguém.
2. **Papel só dá direitos de evento, e só na própria gerência.** FORMADOR, COORDENADOR, APOIO,
   GERENTE e EQUIPE nunca dão poder administrativo nem alcance sobre outra gerência.
3. **Só EQUIPE e GERENTE recebem o pacote** de uma gerência com perfil.
4. **Só o superusuário lota alguém em gerência com perfil** (ou como GERENTE na
   Superintendência), porque esse cadastro passa a dar poder. Desde 17/10/2026 (decisão do dono) o DAT
   lota nas gerências comuns (formadora, coordenadora, apoio, gerente pedagógica e equipe), que não dão
   poder administrativo; lotar no DAT, no Controle, na Diretoria ou como GERENTE da Superintendência
   segue só com o superusuário (`lotacao_reservada`, policy `manage_lotacao_comum`; D28 da
   [matriz](../rbac_authorization_matrix.md)).

Decisões do dono que entram no modelo:

- **D1** — Todo o Controle aprova eventos (a aprovação fica no pacote do Controle).
- **D2** — Segregação por histórico: quem alterou a conta do autor (senha, e-mail, vínculos)
  nos últimos 30 dias não aprova as solicitações dele, e isso fica auditado.
- **D3** — Só EQUIPE e GERENTE dão o pacote. Formador que aparecer na gerência DAT por
  planilha não vira administrador. Generalizada pela emenda de 01/12/2026: a carga inicial põe o pacote só nas
  funções EQUIPE e GERENTE, e lotar em gerência reservada continua só do superusuário. Desde o PR 3 (decisão A3
  de 02/12/2026, regra estrita), o vínculo com função de poder administrativo (qualquer capacidade além de criar,
  editar e publicar evento) também é só dele, em qualquer gerência, e ativar, desativar ou excluir essa gerência
  também (`funcao_da_poder_administrativo`).
- **D4** — Mudar o que um setor pode fazer só por PR revisado (uma linha no pacote), não por
  clique na tela. **Revogada pelo dono em 23/11/2026** ("pela tela, com trava"). Vale desde o PR 3 do LIB-64:
  o superusuário edita as capacidades na tela Setores, com prévia de quem ganha e quem perde, motivo e versão.
  Travas que a tela não abre (A1, A2, A7): aprovar e abrir a Integra só mudam por PR; publicar no Google só no
  tipo APOIO; permissão técnica nunca. A matriz de **grupo** (D21) continua
  mudando só por PR até o PR 5.
- **D5** — Escopo só pela própria gerência. Quem precisa de outra ganha um vínculo nela.

## Sequência (13 PRs, meio-termo)

Os PRs 1 a 12 entram antes da liberação (o 12 por decisão do dono, B4: o corte antes do teste com pessoas); o 13, depois.

1. Simulador `rbac_diff` + este ADR (somente leitura).
2. Papel EQUIPE ("Equipe administrativa") no vínculo — mergeado no #2094.
3. Fechar as portas de escrita e criar `Gerencia.perfil` sem leitura.
4. Congelar a matriz: pacotes = matriz real de produção; tela e admin só leitura; auditor no promote.
5. Dados: perfis das gerências, gerências CONTROLE e DIRETORIA, vínculos EQUIPE de quem só tem grupo.
6. Fórmula em modo união (grupos ∪ pacote).
7. Frontend com uma fonte só (`useCapabilities`).
8. Função deixa de dar poder; entram os direitos de papel. Feito em 15/10/2026: papel = direito de
   evento (`DIREITOS_PAPEL`: COORDENADOR e GERENTE criam e editam, APOIO também publica no setor;
   FORMADOR e EQUIPE, nada), vigente em gerência ativa (`EquipeGerencia.gerencias_com_papel`). O
   direito ainda vale para qualquer gerência; o recorte "só na própria" (decisão 2) entra no PR 9.
   Na gerência dela, a GERENTE e a COORDENADORA registram o deslocamento dos formadores (P16).
   Migration `0125` tira a capacidade dos grupos de função e apaga `approve_solicitation_batch`.
9. Escopo por gerência, fail-closed. Feito em 16/10/2026: o alcance é a gerência do projeto
   (`projeto.gerencia_id`), não o texto do setor, e cada superfície conta só o papel certo em gerência ativa
   (gestora = GERENTE; publicação = APOIO; criar, pôr gente no evento, Grade, opções e painel = G/C/A,
   `EquipeGerencia.gerencias_de_atuacao`). Decisões do dono (15/10): num evento da gerência A só entram
   pessoas da A (P9-5) e a formadora vê só os próprios bloqueios e deslocamentos (P9-1). O lint V006 proíbe o
   setor nos arquivos de escopo. Medido em produção: ninguém perde tela que usa; nenhum vínculo a criar.
10. DAT = administrador operacional. Feito em 16/10/2026: PA-02/CP-02 reescritas no primeiro commit; pacote
    `ADMIN_OPERACIONAL` final (aprovar pela base 5 `capacidade_aprovar`, criar/editar/excluir em qualquer projeto,
    isenção da compra, Pré-agenda, seção Controle; sem `import_spreadsheet`); migration `0126` tira
    `import_spreadsheet` do grupo DAT e as capacidades do grupo Superintendência. Segregação por histórico (D2):
    quem alterou a conta do autor não decide por 30 dias, e quem editou campo material não decide. S4 (decisão
    do dono de 16/10): o DAT altera todas as contas menos a de superusuário.
11. Aprovação com uma fonte só.
12. Corte: o poder deixa de ler grupos. Feito em 17/10/2026, antes do teste com pessoas (decisão B4):
    `settings.RBAC_FONTE` com padrão `lotacao` (ausente ou vazia também; inválida derruba a subida). Capacidade,
    tela e aprovação vêm do superusuário, do pacote do perfil, dos direitos do papel e do vínculo GERENTE na
    Superintendência; o grupo é etiqueta. Um predicado só (`grupos_dao_poder`) guarda os dois pontos que liam
    grupo (parcela de grupos das capacidades e setor nas telas de escopo); a chave do cache inclui a fonte. A
    volta é `RBAC_FONTE=uniao` no Environment da stack, sem deploy de código, medida antes com
    `rbac_diff --salvar --simular-fonte uniao` (soma os grupos do dia da volta). `PERFIL_PERMITIDO` ganha
    `DIRETORIA`. "Quem é formadora" no painel e no import de bloqueios, avaliáveis e notificações seguem por
    cargo até o 13 (hoje grupo = vínculo).
13. Limpeza do M2M, dos símbolos e dos grupos, 2 a 4 semanas depois do 12. O PR 5 do LIB-64 tira também o
    `Gerencia.perfil`, o pacote congelado e a cópia da conta antiga.

**Recorte A/B (14/10/2026, decisão técnica sem mudar decisão do dono).** Os PRs 3, 4 e 6 viram
dois PRs de código, cada um com `rbac_diff` = 0 ganhos e 0 perdas:

- **PR A = 3 + 4.** `Gerencia.perfil` (migration `0120`, default `PADRAO`, fora da API; nada lê);
  pacotes em `services/rbac_pacotes.py` (estado de produção de hoje, fora de `rbac/` para não
  fechar ciclo de import); trava dos importadores só para o vínculo que dá poder (EQUIPE ou GERENTE
  em gerência de pacote não vazio, mais o aprovador); lint V004/V005; matriz só leitura na tela e
  no admin. Em vez de uma matriz congelada nova, **o seed vira a matriz**, alinhado à de produção,
  e `rbac_diff --auditar` (checklist pós-deploy) sai com exit 1 se o banco divergir dele ou se
  houver perfil fora de `PERFIL_PERMITIDO`. A D4 se cumpre assim: capacidade muda por migration de
  dados no PR, com `# noqa: RBAC-migration-allowed`.
- **PR B = 6.** Capacidades = grupos ∪ pacote, sem o setting `RBAC_FONTE` (entrou no PR 12, com padrão `lotacao`).
  Implementado em `rbac_permissions.capacidades_sem_cache`, a função única que a API (por trás do
  cache) e o `rbac_diff` usam: pacote de cada vínculo vigente EQUIPE/GERENTE em gerência com perfil
  ≠ `PADRAO`, sem olhar `Gerencia.ativo`. O cache cai depois do commit quando o vínculo ou a
  gerência é gravado. Com toda gerência `PADRAO`, o pacote é vazio e o `rbac_diff` dá 0/0; a volta
  rápida depois do PR 5 é o dado (perfil de volta a `PADRAO`, que já derruba o cache pelo sinal).
- O PR 5 (dados) roda depois, por script com ensaio, mais enxuto: g19 = `ADMIN_OPERACIONAL`,
  gerência CONTROLE e o vínculo EQUIPE da u7. A Superintendência como `APROVACAO` e a DIRETORIA
  entram quando tiverem efeito.

## Emenda: funções do setor (LIB-64, 01/12/2026)

Decisões do dono de 23/11 (plano das funções por setor) e de 30/11/2026 (medição em produção):

- Cada setor (= gerência) tem as suas funções em tabela: nome, tipo (um dos 5 papéis do vínculo) e as
  capacidades. O tipo segue decidindo listas, escopo e a PA-02; a função decide só as capacidades.
- A conta do acesso soma, por vínculo vigente em gerência **ativa**, as capacidades da função padrão do papel
  naquela gerência. A carga inicial reproduz a conta de antes (pacote do perfil para EQUIPE e GERENTE mais os
  direitos do papel, inclusive o perfil SPE e o `access_integra` da DIRETORIA): 0 ganhos e 0 perdas.
- **Gerência inativa não dá poder**, nem o pacote nem os direitos do papel. Antes o pacote ignorava o `ativo`;
  em 30/11 não havia gerência inativa em produção. Por isso ativar, desativar ou excluir uma gerência reservada
  (DAT, Controle, Diretoria, SPE, Superintendência) passou a ser só do superusuário, com registro. A aprovação de
  SUPER e a Integra da gerente da Superintendência vêm do vínculo, não das funções, e não dependem do `ativo`.
- Toda mudança de função grava uma versão (histórico que só acrescenta, sem dado pessoal). A auditoria diária e
  o `rbac_diff --auditar` comparam as tabelas com a última versão e acusam mudança por fora; o `--auditar`
  também barra capacidade técnica em função e aprovar fora de EQUIPE/GERENTE do DAT e do Controle.
- Sequência: PR 2 (tabelas, carga, a conta lendo delas, tela só para ver), PR 3 (editar com prévia de quem ganha e
  quem perde, motivo e desfazer), PR 4 (função nova no setor), PR 5 (limpeza do perfil e do pacote).

## Regra para todo PR que muda poder

Antes do merge, roda-se `python manage.py rbac_diff` em produção (somente leitura) e o dono vê,
por pessoa, quem ganha e quem perde. Na promoção do LIB-64 PR 2 roda-se também o `--paridade` (conta antiga ×
conta nova no mesmo instante, nas duas fontes), que tem de dar 0 ganhos e 0 perdas. A mudança só segue com o OK dele. O comando lê o banco real,
não grava nada e não mostra dado pessoal (a pessoa aparece como `u<id>`).

Em produção a raiz do container é só leitura e o `/tmp` some no deploy: grava-se o retrato em
`/tmp/antes.json`, copia-se para o host da VM (`docker exec <web> cat /tmp/antes.json > antes.json`)
antes do deploy, e depois do deploy ele volta para o `/tmp` do container novo para o `--comparar`.
O passo a passo está no docstring do comando.

## Consequências

- O poder passa a ter uma resposta por pergunta: onde trabalha (vínculo), o que o lugar permite
  (pacote), o que o papel acrescenta (direitos de evento na própria gerência).
- Encerrar o vínculo retira o poder sem passo manual.
- Setor administrativo novo não exige mais PR desde o PR 3 do LIB-64: nasce como gerência `PADRAO`, com as 5
  funções padrão, e o superusuário dá as permissões na tela Setores. Aprovar e abrir a Integra continuam por PR.
- Voltar a imagem do PR 3 para o PR 2 mantém as permissões editadas (mesmas tabelas), mas perde a trava do D3
  como dado: o DAT e a planilha voltariam a lotar em função com poder (ver `DEPLOY_CHECKLIST.md`).
- Detalhe, riscos e travas: relatório de arquitetura de permissões de 06/10/2026 (seções 2, 4 e 5).
