---
title: Princípios de UX
status: canonical
last_verified: 2026-11-06
verified_at_commit: 8dd59d319446b45f340504bb350e5e07b34bf741
sources_of_truth:
  - v2/frontend/e2e/checklist/accessibility.spec.ts
  - v2/frontend/e2e/checklist/performance.spec.ts
  - v2/frontend/e2e/checklist/sem-rolagem-horizontal.spec.ts
  - v2/frontend/src/components/ResponsiveTable.tsx
  - v2/frontend/src/components/AcoesLinha.tsx
  - v2/frontend/src/contexts/__tests__/ThemeContext.contraste.test.tsx
---

# Princípios de UX

Regra do dono (30/09/2026) para toda tela nova ou alterada. O **padrão técnico** das telas (lista enxuta, linha
expandida, detalhe, sidebar por largura) está em [pages.spec.md](./pages.spec.md), seção "Padrão responsivo"; esta spec
diz **o que buscar, o que evitar e como provar**.

## Para quem é

Sistema interno, usado todo dia por quem conhece o domínio (coordenação, DAT, Controle, aprovadoras). Simplicidade ×
flexibilidade é um trade-off real: telas de operação frequente pedem **densidade** (densidade média, decisão do dono
no C1) e poucos cliques; tarefas raras ou de quem está começando pedem guia. A Nova Solicitação
deixou de ser wizard em 28/10/2026 (decisão do dono): é uma página só, com o evento num cartão de campos lado a
lado, todos à vista e na largura da tela (desde 14/12/2026), porque quem cria evento faz isso todo dia. Na mesma página se criam até 10 eventos
de uma vez, num envio só (tudo ou nada): cada cartão tem um ou mais horários ("+ horário"), e cada horário vira um
evento separado no Google; o limite de 10 conta os horários de todos os cartões.

## O que buscar

- **Clareza.** Hierarquia visual, ação principal óbvia, rótulos com as palavras do domínio (setor, gerência,
  formador), nunca a chave técnica (id, username). Estados de **carregando, vazio e erro** desenhados: o vazio diz o
  que fazer; o erro mostra a mensagem real do backend, não um texto genérico.
- **Fluidez.** Só os campos e cliques essenciais; defaults inteligentes (ex.: a gerência da lotação, a data de hoje);
  **complexidade só quando for relevante** — lista enxuta, e o resto a um clique (linha expandida ou detalhe por assunto).
- **Acessibilidade é baseline, não extra.** Contraste AA, tudo operável por teclado com foco visível, nome acessível em
  todo controle, leitor de tela anuncia estado (aberto/fechado, ordenação, erro).
- **Feedback.** Toda ação responde: botão em loading enquanto a API trabalha, mensagem de sucesso ou erro ao terminar.
  Nada de clique mudo.

## O que evitar

- **Paternalismo.** Não esconder informação que a tarefa precisa porque "pode confundir". O que sai da grade continua
  a um clique (linha expandida/detalhe). Restringir por **permissão** é outra coisa, e é regra de RBAC.
- **Dark patterns.** Desfazer, cancelar, excluir e sair são tão fáceis de achar quanto o contrário. Ação destrutiva
  começa no **Cancelar** e cita o nome do registro: é segurança, não obstáculo.
- **Polish que não serve à tarefa.** Animação e microinteração só quando ajudam a entender o que aconteceu; nada de
  biblioteca nova de animação nem efeito que custe desempenho ou manutenção.

## Limites duros (negociáveis só para cima)

| Limite | Onde é cobrado hoje |
|---|---|
| WCAG 2.1 AA (axe `wcag2a`, `wcag2aa`, `wcag21aa`) | [`accessibility.spec.ts`](../../../frontend/e2e/checklist/accessibility.spec.ts), job `[nightly] checklist` (CI noturna). Cobre o login, `/perfil`, `/dat/admin/usuarios` (C1), as 7 rotas do C2 (`/dat/admin/grupos`, `/setores`, `/funcoes`, `/gerencias`, `/municipios`, `/produtos`, `/projetos-gerais`), `/dat/admin/projetos` (marca de série, 01/10/2026), desde o item 36, `/solicitacoes/meus-eventos` (que desde 14/12/2026 inclui o que era `/solicitacoes/minhas`), `/solicitacoes/todos-eventos` (22/12/2026), Aprovações, Publicar na agenda e Pré-agenda, a Nova Solicitação (28/10/2026) e, desde o G26 (06/11/2026), a edição de solicitação (`/solicitacoes/:id/editar`), `/controle/acoes`, `/controle/compras`, `/dat/registros` e a troca obrigatória de senha e, desde 11/11/2026, `/dat/admin/feedbacks`, a 360 e 1280 px, mais o erro de carga das opções em Gerências e Produtos e o vazio com filtro de Produtos e, desde 16/12/2026, as telas do Relacionamento (demandas, nova demanda, categorias e, desde 20/12, o relatório mensal, a busca de municípios e o histórico do município): **cada PR de tela acrescenta suas telas**. O `/perfil` só é auditado de verdade desde 16/11/2026: antes o service worker do app fazia o mock do titular ser ignorado e o axe rodava no login (FER-57); teste com mock precisa de `serviceWorkers: 'block'` |
| Contraste AA do vermelho de erro e do texto de exemplo, que o axe não mede (o erro só aparece depois de validar; o `::placeholder` fica fora da regra de contraste dele) | [`ThemeContext.contraste.test.tsx`](../../../frontend/src/contexts/__tests__/ThemeContext.contraste.test.tsx), nos tokens do tema claro (página, card, campo, modal e o cartão do login), no texto de exemplo dos `<input>` comuns (`index.css`) e no hover e no pressionado do botão `danger`, no Vitest completo da CI noturna (`[nightly] vitest (parte N/3)`) e, quando o PR o afeta, no `[frontend] frontend unit (afetados)` (exigido pelo agregador `[frontend] build/lint do frontend`), desde o DEF-28 (13/11/2026); o tema escuro fica para o DEF-29 |
| Teclado e leitor de tela nos componentes do padrão | E2E `menu-lateral-teclado`, `mais-acoes-teclado` e `excluir-em-uso-foco` no mesmo job |
| Core Web Vitals: LCP < 2,5 s, CLS < 0,1, JS inicial < 200 KB | [`performance.spec.ts`](../../../frontend/e2e/checklist/performance.spec.ts), mesmo job (mede a página inicial) |
| Sem rolagem horizontal em 360/768/1024/1280 | [`sem-rolagem-horizontal.spec.ts`](../../../frontend/e2e/checklist/sem-rolagem-horizontal.spec.ts) com ratchet de `PENDENTES`, que zerou no G30 (06/11/2026): toda rota medida passa |

O acompanhamento pelo Lighthouse (relatório no PR e série mensal na #2066) saiu da CI em 15/12/2026; o tamanho do bundle segue barrado pelo `size-limit` no build do PR.

## Provar que a tarefa melhorou

"Ficou mais bonito" não é critério. Para as tarefas principais de cada perfil (ex.: criar solicitação, aprovar
pendentes, cadastrar usuário), comparar antes e depois: **taxa de sucesso, tempo de conclusão e taxa de erro**. Antes
da liberação e depois de mudança grande de tela, **teste com 5 pessoas por perfil** (Nielsen: ~85% dos problemas
aparecem); mais que isso tem retorno decrescente.

## Checklist do PR de tela

1. Estados de carregando, vazio e erro presentes e com texto útil.
2. Nenhuma informação da tarefa sumiu; o que saiu da grade está a um clique.
3. Ação destrutiva começa no Cancelar e cita o nome; ação principal com loading e mensagem.
4. Teclado de ponta a ponta, foco visível, nomes acessíveis; a tela entra no axe do `checklist`.
5. Sem rolagem horizontal nas 4 larguras; combinações tiradas de `PENDENTES`.
6. Nenhuma animação ou dependência nova sem ganho na tarefa.
