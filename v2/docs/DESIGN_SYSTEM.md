---
title: Design System — Cores, Tema e Tokens (Frontend)
status: active
last_verified: 2026-12-03
owner: frontend
related:
  - ./INDEX_DOCUMENTACAO.md
  - ./specs/frontend/README.md
  - ../frontend/src/contexts/ThemeContext.tsx
  - ../frontend/src/index.css
  - ../frontend/tailwind.config.js
  - ../frontend/src/pages/Integra/visual.ts
---

# Design System — Cores, Tema e Tokens (AS v2 Frontend)

Referência viva do sistema de cor e tema do frontend. Existe por um motivo prático:
a paleta da marca é **uma fonte de verdade espelhada em três consumidores** (Ant Design,
Tailwind, CSS puro). Sem este documento, mexer numa cor vira caça a `#hex` soltos, e as
regressões de acessibilidade voltam calmamente.

**Regra de ouro:** nenhum componente escreve `#hex` de marca direto. Consome sempre por
token (AntD `ConfigProvider`, classe Tailwind `*-primary`, ou `var(--as-*)`). Trocar uma cor
= editar **só** os pontos-fonte listados na [seção 6](#6-como-alterar-uma-cor-checklist).

Código-fonte: [`ThemeContext.tsx`](../frontend/src/contexts/ThemeContext.tsx) ·
[`index.css`](../frontend/src/index.css) ·
[`tailwind.config.js`](../frontend/tailwind.config.js) ·
[`App.css`](../frontend/src/App.css).

---

## 1. A cadeia SSOT (leia isto antes de mexer em qualquer cor)

A marca tem **um** ponto-fonte semântico (`BRAND_COLORS`) e **um** ponto-fonte de acesso via
CSS (`:root`). O resto **deriva** ou **espelha** — nunca é uma terceira cópia independente.

```mermaid
flowchart TD
    BC["BRAND_COLORS<br/>(ThemeContext.tsx)<br/>#055441 / #033a2d / #E5EDE5"]
    DA["DARK_ACCENT<br/>(ThemeContext.tsx)<br/>#2FA37D"]
    ROOT[":root CSS vars<br/>(index.css)<br/>--as-primary* + --as-primary-dark-accent"]
    ANTD["Ant Design<br/>ConfigProvider token<br/>(colorPrimary por tema)"]
    TW["Tailwind<br/>tailwind.config.js<br/>bg-primary / text-primary / border-primary"]
    CSS["CSS puro<br/>App.css<br/>var(--as-primary-dark-accent) × 6"]

    BC -->|"alimenta direto"| ANTD
    BC -.->|"espelho MANUAL<br/>(manter em sync)"| ROOT
    DA -->|"alimenta direto"| ANTD
    DA -.->|"espelho MANUAL<br/>(manter em sync)"| ROOT
    ROOT -->|"lê via var()"| TW
    ROOT -->|"lê via var()"| CSS
```

Duas relações são **espelho manual** (linhas pontilhadas) — o único ponto de fragilidade,
onde um edita-um-esquece-o-outro cria drift:

| Fonte (TS) | Espelho (CSS) | Consequência do drift |
|---|---|---|
| `BRAND_COLORS.primary/primaryDark/primaryLight` | `--as-primary / --as-primary-dark / --as-primary-light` | AntD e Tailwind/CSS mostram verdes diferentes |
| `DARK_ACCENT` (`#2FA37D`) | `--as-primary-dark-accent` | acento do tema escuro diverge entre inputs AntD e o CSS de `App.css` |

Tailwind e `App.css` **leem** as CSS vars — não têm hex próprio, então não podem driftar por
conta. O comentário em cada arquivo aponta para este contrato; ao editar, mantenha o comentário.

---

## 2. Paleta da marca

Fonte: `BRAND_COLORS` em [`ThemeContext.tsx`](../frontend/src/contexts/ThemeContext.tsx).
Espelhada nas `--as-*` de [`index.css`](../frontend/src/index.css).

| Papel | Hex | Token AntD / CSS var | Uso |
|---|---|---|---|
| Primária (marca) | `#055441` | `colorPrimary` (light) · `--as-primary` | botões, links, seleção — tema claro |
| Primária escura | `#033a2d` | `--as-primary-dark` | hover/pressionado, sidebar collapse |
| Primária clara | `#E5EDE5` | `--as-primary-light` | fundos suaves, chips |
| Fundo de página | `#f0f2f5` | `pageBackground` | layout claro (dark → `#141414`) |
| Fundo de card | `#ffffff` | `cardBackground` | cards claros (dark → `#1f1f1f`) |
| Sidebar | `#055441` | `sidebarBackground` | menu lateral (dark → `#141414`) |

**O verde é o do DFF desde 26/11/2026** (decisão do dono): `#055441` e o escuro `#033a2d` no lugar de
`#006B52` / `#004B3D`, no sistema inteiro (menu, botões, links). Contraste medido: `#055441` dá **8,93:1**
no branco, **7,96:1** na página `#f0f2f5`, **7,48:1** no `#E5EDE5` e **7,19:1** no verde-claro da Integra
`#d8edcb`; texto branco no `#055441` dá **8,93:1** e no `#033a2d` **12,75:1**; o item selecionado do menu
(`#C6E6C3`, texto preto 15,51:1) dá **6,60:1** contra o menu. O `primaryLight` (`#E5EDE5`) ficou como estava.
A trava `scripts/check-brand-colors.mjs` vigia os hex novos e os dois de antes. Teste:
`contexts/__tests__/ThemeContext.link.test.tsx`.

**Status (tokens AntD, não são a marca):** sucesso `#52c41a` · aviso `#faad14` ·
erro `#ff4d4f` · info `#1890ff`, com fundos `successBg #f6ffed` / `warningBg #fffbe6` /
`errorBg #fff2f0` (no tema claro, derivado do red-7: `#ffe8e6`). O **vermelho de erro** é semanticamente reservado — ver seção 4. No tema
claro o `colorError` não é o `#ff4d4f`, que reprova como texto: é o red-7 `#cf1322` (seção 3).

---

## 3. Tema claro × escuro

Dois conjuntos de token AntD (`lightThemeTokens` / `darkThemeTokens`) trocados por
`isDark` no `antThemeConfig`. `borderRadius: 6` em ambos.

| Aspecto | Claro | Escuro |
|---|---|---|
| `colorPrimary` (acento de interação) | `#055441` (marca) | `#2FA37D` (`DARK_ACCENT`) — ver seção 4 |
| `colorLink` / hover / active | `#055441` (8,93:1 no branco) / `#033a2d` (12,75:1) / derivado `#002e25` | seed `#34BC8F` → `#2FA37D` (5,22:1 no `#1f1f1f`; 4,80:1 no `#262626`) / `#4FB08C` (6,22:1) / `#2FA37D` |
| Fundo container | `#ffffff` | `#1f1f1f` |
| Fundo layout | `#f0f2f5` | `#141414` |
| Fundo elevado | (default AntD) | `#262626` |
| Borda | (default AntD) | `#424242` / secundária `#303030` |
| Texto terciário | `rgba(0,0,0,.55)` (fix a11y ↓) | `rgba(255,255,255,.45)` |
| Texto de exemplo (`colorTextPlaceholder`) | `rgba(0,0,0,.55)` (fix a11y ↓) | default AntD; `rgba(255,255,255,.45)` no Input e no Select (`App.css`); DEF-29 |
| Vermelho de erro (`colorError`, seed) | `#cf1322`, o red-7 (fix a11y ↓) | default AntD, derivado de `#ff4d4f`; DEF-29 |
| Botão `danger`: hover / fundo do pressionado (só no `Button`) | `#b80c1e` / `#ffccc7`, o red-2 (fix a11y ↓) | default AntD; DEF-29 |

**Fix de a11y no tema claro:** o default AntD para texto terciário é `rgba(0,0,0,.45)` ≈
`#8c8c8c`, que dá só **3.36:1** em branco (reprova o mínimo 4.5:1 de texto — SC 1.4.3),
visível nos labels do `Descriptions`. Escurecemos para `rgba(0,0,0,.55)` ≈ `#737373`
(**4.74:1**, passa). Mudança sutil, só aumenta contraste.

**Fix de a11y no link do tema:** sem `colorLink` o AntD usa o azul `#1677ff` (**4,10:1** no
branco, hover `#69b1ff` com **2,25:1**; no escuro `#1668dc` com 3,18:1). Agora o link é a cor
da marca nos dois temas (tabela acima). O `colorLink` é token **seed**: o AntD descarta o valor
passado e o rederiva pela paleta, e no escuro o `darkAlgorithm` mistura 85% do seed com
`#141414`. Por isso o seed escuro é `#34BC8F` (sai `#2FA37D`); passar `DARK_ACCENT` direto
sairia `#2b8e6d` (4,08:1, reprova). Só `colorLinkHover` e `colorLinkActive` aceitam valor
direto. Alcance: `Button type="link"` (ícones do `AcoesLinha`, "Limpar seleção" etc.), o ícone
de expandir das tabelas e os ícones e links do `Typography`. O `<a>` comum (e o `<Link>` do
react-router) **não** passa pelo token: o preflight do Tailwind (`a { color: inherit }`) vence o
reset do AntD e ele herda a cor do texto. Teste: `contexts/__tests__/ThemeContext.link.test.tsx`.

**Fix de a11y no vermelho de erro (DEF-28, 13/11/2026):** o `colorError` padrão, `#ff4d4f`,
pinta a mensagem de erro do `Form` e o asterisco do obrigatório, e o `colorErrorText` (o mesmo
tom) pinta o `Text type="danger"`. O `#ff4d4f` dava **3,27:1** no branco (card, campo, modal),
**2,91:1** na página `#f0f2f5` e **2,74:1** no cartão verde-claro `#E5EDE5` do login e da troca
de senha, onde também aparecem erros do `Form`. Agora é o red-7 `#cf1322`: **5,57:1**, **4,97:1**
e **4,66:1**. O vermelho de mesmo matiz mais perto do `#ff4d4f` que passa nos três fundos,
`#d2162a`, quase não se distingue do red-7 (ΔE OKLab 0,009), mas fica em 4,52:1 no cartão do
login e o hover que o AntD tira dele dá 4,38:1 no branco. O red-7 já era o vermelho AA da caixa
de feedback e da tela Compras. O `colorError` é token **seed**: o AntD tira dele o hover, o
active e os fundos, então o vermelho escurece em tudo o que desenha dentro do `ConfigProvider`
do `App.tsx` (borda do campo com erro, botão `danger`, contador do `Badge`; desde o DEF-33,
também nos diálogos estáticos), e o `Alert` de erro fica com fundo `#ffe8e6` e borda `#f58d8c`
(eram `#fff2f0` e `#ffccc7`). O texto branco do botão `danger` primário e do contador vai de
3,27:1 para 5,57:1. O hover que o AntD deriva do red-7, `#db373f`, reprovava no botão `danger`:
**3,87:1** no hover do botão de texto, que pinta o próprio fundo rosado `#ffe8e6` em qualquer lugar
(o "Excluir" dos modais de Ações, Cadastros, Compras, Coordenadores e Registros do DAT), **1,96:1**
pressionado (sobre `#f58d8c`) e 4,04:1 na página no botão de link e de contorno. Por isso o tema
claro ajusta dois tokens só do `Button`: o hover vai para `#b80c1e`, entre o red-7 e o red-8
(**5,77:1** no rosado, **6,02:1** na página, **5,65:1** no cartão do login, **6,75:1** com o texto
branco do botão primário), e o fundo do pressionado vai para o red-2 `#ffccc7` (**4,73:1**). O
pressionado segue no red-8 `#a8071a`, então o hover fica mais escuro que o normal e mais claro que
o pressionado. O botão `variant="filled"`, sem uso hoje, ainda reprova no hover (3,42:1).

**Diálogos estáticos (`Modal.confirm/info/error/warning`, `message`, `notification`):** até
17/11/2026 abriam no tema padrão do AntD (o "Sim, excluir" com o texto branco a **3,27:1**).
Desde o DEF-33 (#2245) o `App.tsx` registra o tema ativo com `aplicarTemaNosDialogos`
(`contexts/temaNosDialogos.tsx`, `holderRender`), e eles herdam o red-7, o hover e o modo escuro.
Ver a seção 5.

**Fix de a11y no texto de exemplo (DEF-28):** o `colorTextPlaceholder` era o quaternário
`rgba(0,0,0,.25)` ≈ `#bfbfbf`, **1,83:1** no campo. Agora é o cinza do terciário,
`rgba(0,0,0,.55)`: **4,76:1** no campo, no card e no modal e **4,63:1** na página (com `.54` a
página cairia para 4,47:1). O texto desabilitado continua no quaternário. O AntD usa o mesmo
token no fundo do `Avatar` sem cor, que fica cinza-médio (o ícone branco vai de 1,83:1 para
4,76:1). No login, o `App.css` pinta o texto de exemplo com o verde da marca e vence o token: o
alfa foi de .45 (2,40:1) para .71 (**4,57:1** no campo branco). O token não chega ao `<input>` e ao
`<textarea>` comuns (fora do AntD, como os filtros da Disponibilidade): neles valia o cinza do
preflight do Tailwind, `#9ca3af` (**2,54:1**). Uma regra no `@layer base` do `index.css` dá a eles
o mesmo `rgba(0,0,0,.55)`; ela sai depois do preflight e perde para os seletores do AntD e do
login. Sem `color-scheme`, o campo comum fica branco também no tema escuro (4,76:1 lá também; vale
lembrar no DEF-29). O axe do checklist não mede o
erro nem o texto de exemplo: o erro só aparece depois de validar, e o `::placeholder` fica fora
da regra de contraste dele. Tema escuro: DEF-29. Teste:
`contexts/__tests__/ThemeContext.contraste.test.tsx`.

**Fix de a11y no "Carregando..." de tela cheia** (`components/FullscreenLoader.tsx`): o AntD
pinta o texto em branco sobre a máscara `colorBgMask` = `rgba(0,0,0,.45)`, que na página
branca vira `#8c8c8c` (**3.35:1**, reprova). O loader sobrescreve a máscara só no `Spin`
para `rgba(0,0,0,.55)` (mesma régua do texto terciário) — `#737373`, **4.76:1**. A página
branca é o pior caso: no tema claro o `<body>` não tem fundo; no escuro ele é `#141414`,
mais escuro, e o contraste só aumenta. Vale nos dois temas e no boot, que roda fora do
`ConfigProvider`. Teste: `components/__tests__/FullscreenLoader.test.tsx`.

---

## 4. O acento do tema escuro — por que verde, não vermelho

Historicamente `darkThemeTokens.colorPrimary` era `#ea2a33` (vermelho). O AntD deriva desse
token **toda** a paleta de interação: hover, foco, ativo, item de menu selecionado, paginação,
borda de input focado. Ou seja, no tema escuro a interface inteira "acendia" em vermelho.

Isso é um **conflito semântico**, não uma falha de contraste. Medições (WCAG 2.x, luminância
relativa) sobre o container escuro `#1f1f1f`:

| Cor | Sobre `#1f1f1f` | Sobre `#141414` | Veredito |
|---|---|---|---|
| `#ea2a33` (vermelho antigo) | **3.83:1** | — | Contraste **passava** (≥3:1). O problema era só semântico. |
| `#006B52` (verde da marca até 26/11/2026, cru) | **2.53:1** | 2.26:1 | ❌ **Reprova** SC 1.4.11 (≥3:1). Por isso o swap ingênuo não serve. |
| `#055441` (verde do DFF, a marca desde 26/11/2026, cru) | **1,85:1** | 2,06:1 | ❌ **Reprova** também. |
| `#2FA37D` (`DARK_ACCENT`, verde clareado) | **5.22:1** | **5.84:1** | ✅ Passa folgado — inclusive o mínimo de texto (4.5:1). |

O raciocínio, em três passos:

1. **Vermelho = perigo/erro.** Um acento de interação (hover/seleção/sucesso implícito) em
   vermelho colide com o significado universal do vermelho e com os tokens de status. Trocar
   por **verde da marca** alinha identidade + semântica.
2. **Verde da marca cru reprova WCAG no dark** (`#006B52` 2.53:1; o `#055441` do DFF, 1,85:1). Escuro-sobre-escuro.
   Não dá para usar o mesmo hex do tema claro.
3. **Solução:** o **mesmo verde clareado**, `#2FA37D` (5.22:1). Mantém a identidade da marca,
   passa o contraste com folga, e libera o vermelho para significar **só erro/danger**.

`DARK_ACCENT` também pinta `Menu.darkItemSelectedBg` no tema escuro, e é espelhado em
`--as-primary-dark-accent`, consumido por [`App.css`](../frontend/src/App.css) em **6 pontos**
(borda/cor de inputs, botões e paginação em `.dark`).

> **Não faça** o swap ingênuo `#ea2a33 → #006B52` "para usar a cor da marca": reintroduz a
> falha de contraste que o vermelho não tinha. Se precisar de outro verde, **meça** primeiro
> (seção 7) e mantenha ≥ 3:1 sobre `#1f1f1f` **e** `#141414`.

---

## 5. Como consumir as cores (nunca hardcode)

| Camada | Como | Exemplo |
|---|---|---|
| Componentes AntD | Herdado do `ConfigProvider` (token por tema) | `<Button type="primary">` já sai na cor certa |
| Estilos utilitários | Classe Tailwind lendo a CSS var | `className="bg-primary text-white"` |
| CSS puro / overrides | `var(--as-*)` | `border-color: var(--as-primary-dark-accent)` |

Tailwind expõe **apenas** `primary` (+ `.dark`/`.light`) — ver `theme.extend.colors` em
[`tailwind.config.js`](../frontend/tailwind.config.js). Precisa de outra cor de marca como
utilitário? Adicione o token lá lendo uma CSS var nova; não invente hex no componente.

Precisa da paleta em JS/TS (ex.: cor de série de gráfico)? Use o hook `useBrandColors()`
(retorna `BRAND_COLORS` com overrides de fundo por tema) em vez de importar hex.

**Diálogos estáticos herdam o tema (DEF-33, 17/11/2026).** `Modal.confirm/error/warning/info/success`,
`message` e `notification` chamados como função abrem **fora** da árvore do `ConfigProvider`. Sem
cuidado, saem no tema padrão do AntD: o "Sim, excluir" ficava com texto branco a 3,27:1 no vermelho
antigo, o botão primário no azul padrão e o modo escuro não chegava. O `App.tsx` registra o tema ativo
com `aplicarTemaNosDialogos` (`contexts/temaNosDialogos.tsx`, que usa o `ConfigProvider.config({
holderRender })` do AntD) e repete o registro a cada troca de tema. Não é preciso trocar as chamadas por
`App.useApp()`. Teste: `contexts/__tests__/temaNosDialogos.test.tsx`.

**Integra: o desenho do DFF (26/11/2026).** Só nas telas da Integra (e só no tema claro, porque o DFF não tem
modo escuro): fundo verde-claro `#d8edcb`, telas das ferramentas num cartão branco arredondado (16 px) com
borda `#e2e8f0` e sombra leve, cabeçalho de tabela cinza (`#f8fafc`, texto `#475569`, 7,24:1) em maiúsculas,
títulos em negrito e botões arredondados (8 px). Os tokens ficam num lugar só,
[`pages/Integra/visual.ts`](../frontend/src/pages/Integra/visual.ts): o `TEMA_DA_INTEGRA` vai num
`ConfigProvider` na moldura (`IntegraLayout`), e o `integra.css` lê as cores pelas variáveis `--integra-*`.
Nenhum texto cinza fica direto no verde-claro (o conteúdo das telas fica no cartão branco); a borda de campo
continua `#8c8c8c`. As cores de cada ferramenta (faixas do ICA, cores do Semáforo, faixas do Deslocamento)
seguem os documentos de requisitos de cada uma; a cor do documento que falha como texto fica como
preenchimento e o texto ganha um tom escuro. Testes: `pages/Integra/__tests__/IntegraLayout.test.tsx`,
`ica/__tests__/componentes.test.tsx`, `deslocamento/__tests__/estilos.test.ts`, `semaforo/__tests__/corEAlerta.test.ts`.

**Semáforo: o desenho V3 (02/12/2026).** Só no Semáforo (classe `.integra-semaforo`) e só no tema claro, a paleta do
PDF de telas substitui o desenho do DFF: fundo `#f7faf8`; painel branco com borda `#dfece3`, cantos de 12 px e sem
sombra; barra do topo `#1e7a3d` com o menu em branco (5,38:1); selos e pílulas no par do PDF de cada tom (fundo claro e
texto escuro); cabeçalho de tabela sem caixa alta. Onde o par do desenho reprova no contraste, fica a menor correção:
botão principal `#218743` (4,55:1; hover `#1e7a3d` e apertado `#12612f`, porque o antd clareia o hover), item ativo do
menu e selo do perfil em `#e3f5e9` com texto `#1e7a3d` (4,74:1), borda de seleção `#29aa54` (3:1 no branco), bolinha
vermelha `#d34340` e nenhum texto de apoio mais claro que `#6b716d`. Rádio e caixa de marcar usam `accent-color`
`#1e7a3d`. O ICA e o Deslocamento continuam no desenho do DFF. Os tokens ficam em `VISUAL_SEMAFORO` e
`TEMA_DO_SEMAFORO` ([`pages/Integra/visual.ts`](../frontend/src/pages/Integra/visual.ts)); os pares, em
`pages/Integra/__tests__/IntegraLayout.test.tsx`.

Número ou texto de erro em tela usa o token (`token.colorErrorText` via `theme.useToken()`, ou
`<Text type="danger">`), nunca `#ff4d4f`/`#f5222d` à mão: esses reprovam como texto no branco.

---

## 6. Como alterar uma cor (checklist)

**Trocar o verde da marca** (afeta claro + AntD + Tailwind + CSS):

1. `BRAND_COLORS.primary/primaryDark/primaryLight` em `ThemeContext.tsx`.
2. `lightThemeTokens.colorPrimary` (se mudou a primária).
3. As 3 linhas `--as-primary* ` em `:root` de `index.css` (o espelho manual).
4. O padrão de `scripts/check-brand-colors.mjs` (a trava da CI) com os hex novos, e os testes que fixam a cor.
5. Rode a verificação de contraste sobre `#ffffff` (texto ≥ 4.5:1, UI ≥ 3:1).

**Trocar o acento do tema escuro:**

1. `DARK_ACCENT` em `ThemeContext.tsx` (pinta `colorPrimary` dark + `Menu.darkItemSelectedBg`).
2. `--as-primary-dark-accent` em `:root` de `index.css` (espelho de `App.css`).
3. Verifique ≥ 3:1 sobre `#1f1f1f` **e** `#141414`.

**Nunca:** escrever `#hex` de marca dentro de um `.tsx`/`.css` de componente. Se aparecer um
hex novo num diff de componente, é sinal de que faltou passar por token.

---

## 7. Verificação de contraste (WCAG)

Limiares que este design system respeita (WCAG 2.1 AA):

- **Texto normal** (SC 1.4.3): ≥ **4.5:1**.
- **Componentes de UI / estados** (SC 1.4.11): ≥ **3:1** (borda de input, ícones, acento).

Fórmula: luminância relativa de cada cor, `contraste = (L_claro + 0.05) / (L_escuro + 0.05)`.
Para checar um par antes de commitar, um script pontual (Node) resolve — mesma fórmula usada
para validar `#2FA37D`:

```js
const lin = c => { c/=255; return c<=0.03928 ? c/12.92 : Math.pow((c+0.055)/1.055,2.4); };
const L = h => { h=h.replace('#',''); const [r,g,b]=[0,2,4].map(i=>parseInt(h.slice(i,i+2),16));
  return 0.2126*lin(r)+0.7152*lin(g)+0.0722*lin(b); };
const ratio = (a,b) => { const x=L(a),y=L(b); return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05); };
console.log(ratio('#2FA37D', '#1f1f1f').toFixed(2)); // 5.22
```

Sempre meça o acento do tema escuro contra **os dois** fundos (`#1f1f1f` container e `#141414`
layout) — passar em um e reprovar no outro é o erro clássico.

Token **seed** do AntD (`colorLink`, `colorPrimary`, `colorInfo`…) não sai como foi escrito:
meça o token **derivado** com `theme.getDesignToken(antThemeConfig)`, não o objeto passado, e
inclua o `#262626` (fundo elevado) no escuro.

---

## Histórico

- **2026-08-25** — Documento criado. Consolida o contrato de cor/tema que estava só em
  comentários de código. Registra o racional WCAG do `DARK_ACCENT` (`#ea2a33` → `#2FA37D`,
  PR #1846) e a cadeia SSOT de três consumidores.
- **2026-11-06** — Link do tema `#1677ff` (4,10:1) → cor da marca (decisão 6 do piloto C1,
  lote D): `colorLink`/`colorLinkHover` no claro e seed `#34BC8F` no escuro (seção 3).
- **2026-11-17** — Diálogos estáticos herdam o tema (DEF-33, #2245): o parágrafo da seção 3 que
  os dava como fora do alcance passou a apontar para a seção 5.
- **2026-11-26** — Verde do DFF no sistema inteiro (`#006B52`/`#004B3D` → `#055441`/`#033a2d`) e o desenho
  do DFF só na Integra, com o fundo verde-claro `#d8edcb` (decisões do dono; seções 2 e 5).
