/**
 * Desenho do DFF na Integra (decisão do dono, 26/11/2026): os tokens num lugar só.
 *
 * Valem só na moldura da Integra (`IntegraLayout`) e só no tema claro (o DFF não tem modo escuro). O verde da marca
 * já é o do DFF no sistema inteiro (`BRAND_COLORS`); aqui ficam o fundo verde-claro, o cartão e a tabela. O CSS
 * (`integra.css`) lê estas cores pelas variáveis `--integra-*` que a moldura põe no próprio elemento.
 * Contraste conferido em `__tests__/IntegraLayout.test.tsx`.
 */
import type { CSSProperties } from 'react';
import type { ThemeConfig } from 'antd';

export const VISUAL_DFF = {
  /** Fundo verde-claro do DFF, só na Integra. */
  fundo: '#d8edcb',
  /** Borda do cartão (slate-200). Enfeite: o cartão não é controle, e o conteúdo dele fica no branco. */
  borda: '#e2e8f0',
  /** Fundo do cabeçalho da tabela (slate-50). */
  cabecalho: '#f8fafc',
  /** Texto do cabeçalho da tabela (slate-600): 7,24:1. O slate-500 do DFF dá 4,55:1, no limite. */
  textoCabecalho: '#475569',
  /** Linha entre as linhas da tabela (slate-100). */
  divisoria: '#f1f5f9',
} as const;

/** As cores para o `integra.css`, no `style` da moldura. */
export const VARIAVEIS_DFF = {
  '--integra-fundo': VISUAL_DFF.fundo,
  '--integra-borda': VISUAL_DFF.borda,
  '--integra-cabecalho': VISUAL_DFF.cabecalho,
  '--integra-texto-cabecalho': VISUAL_DFF.textoCabecalho,
} as CSSProperties;

/**
 * Paleta do desenho V3 do Semáforo (PDF de telas de 02/12/2026; especificação de fidelidade, seções 4.1 e 5). Vale só
 * debaixo de `.integra-semaforo`: o ICA e o Deslocamento continuam no desenho do DFF. Onde o par do desenho reprova no
 * contraste AA, fica a menor correção da seção 4.1. Contraste conferido em `__tests__/IntegraLayout.test.tsx`.
 */
export const VISUAL_SEMAFORO = {
  /** Barra do topo, com o texto do menu em branco (5,38:1). */
  barra: '#1e7a3d',
  fundo: '#f7faf8',
  /** Borda de 1 px das zonas. */
  borda: '#dfece3',
  /** Botão principal e bolinha verde das zonas, com texto branco: o #2aac55 do desenho dá 2,95:1 (C1). */
  principal: '#218743',
  /**
   * Botão principal desabilitado, com texto branco, como no desenho (i4 p02, "Publicar Semáforo"): o controle inativo fica
   * fora do contraste mínimo (WCAG 1.4.3), e o motivo vai escrito ao lado.
   */
  principalApagado: '#a9dcb8',
  /** Borda de 2 px da seleção e sublinhado da aba ativa, 3:1 no branco (o #2aac55 dá 2,95). */
  destaque: '#29aa54',
  /** Bolinha vermelha das zonas, com número branco: o #d64541 do desenho dá 4,39 e o #d34440 da especificação, 4,496. */
  bolinhaVermelha: '#d34340',
  /** Link de texto (L6) e marcação de rádio e caixa (A14). */
  link: '#1e7a3d',
  /** Item ativo do menu e selo do perfil (D2b): o mesmo par, 4,74:1, e a pílula a 4,7:1 contra a barra. */
  ativoFundo: '#e3f5e9',
  ativoTexto: '#1e7a3d',
  /** Texto de apoio: nada mais claro que este (o #939895 do desenho dá 2,93). */
  apoio: '#6b716d',
  /** Caixas "Pergunta que a tela responde" e "Por que assim". A borda é enfeite. */
  caixa: '#eaf7ef',
  caixaBorda: '#93d5a9',
  /** Texto do cabeçalho da tabela, sem caixa alta, no fundo da página. */
  textoCabecalho: '#58605b',
  /** Tela 9: o cartão do momento reservado, rosado (a borda é enfeite), e a linha de cada ocorrência, creme (p10 Z4 e Z6). */
  reservadoFundo: '#fdf3f2',
  reservadoBorda: '#f2c3c0',
  linhaOcorrencia: '#fffbf0',
  /** O azul do Interfaces de 07/12 para o que está a caminho (Tela 8, passo 3; Tela 7.0, o aviso): texto a mais de 6:1. */
  azul: { fundo: '#edf4fd', borda: '#7ea6e0', texto: '#1f56a8' },
  /** Selos e pílulas (L1 a L3): fundo claro e texto escuro de cada tom. */
  tons: {
    verde: { fundo: '#e3f5e9', texto: '#1e7a3d' },
    amarelo: { fundo: '#fff3d6', texto: '#7a5000' },
    vermelho: { fundo: '#fbe4e3', texto: '#a52a26' },
    neutro: { fundo: '#eef0ee', texto: '#58605b' },
  },
  /**
   * Tom forte das barras dos gráficos (metas, ranking, cores por ciclo e ICA da Tela 4), no trilho `tons.neutro.fundo`.
   * Ficam como no desenho, abaixo de 3:1 (seção 4.1): o valor vem sempre escrito ao lado, e a barra não é a única
   * informação.
   */
  forte: { verde: '#2aac55', amarelo: '#e3a008', vermelho: '#d64541' },
} as const;

export type TomSemaforo = keyof typeof VISUAL_SEMAFORO.tons;

/** As cores para as regras `.integra-semaforo` do `integra.css`, no `style` da moldura do Semáforo. */
export const VARIAVEIS_SEMAFORO = {
  '--sem-fundo': VISUAL_SEMAFORO.fundo,
  '--sem-borda': VISUAL_SEMAFORO.borda,
  '--sem-link': VISUAL_SEMAFORO.link,
  '--sem-texto-cabecalho': VISUAL_SEMAFORO.textoCabecalho,
  '--sem-apoio': VISUAL_SEMAFORO.apoio,
} as CSSProperties;

/**
 * Tema do antd no Semáforo (tema claro), por cima do `TEMA_DA_INTEGRA`: botão principal, link e tabela do desenho. O
 * antd clareia o hover do botão (#3b9456, 3,78:1 com o branco): o hover e o apertado ficam mais escuros, 5,38 e 7,56.
 * O contorno de foco dos botões é o `colorPrimaryBorder`: o derivado do #218743 (#7dad88) dá 2,56:1 no branco (WCAG
 * 1.4.11 pede 3:1); fica o verde do link, 5,38:1. Vale também nos diálogos, que o antd desenha fora da moldura.
 */
export const TEMA_DO_SEMAFORO: ThemeConfig = {
  token: {
    colorPrimary: VISUAL_SEMAFORO.principal,
    colorPrimaryHover: VISUAL_SEMAFORO.link,
    colorPrimaryActive: '#12612f',
    colorPrimaryBorder: VISUAL_SEMAFORO.link,
    colorLink: VISUAL_SEMAFORO.link,
  },
  components: {
    // O contorno de foco dos botões sai do colorPrimaryBorder, que o antd clareia do principal (#7dad88, 2,56:1 no
    // branco): com o verde do link, 5,38:1 (WCAG 1.4.11).
    Button: { colorPrimaryBorder: VISUAL_SEMAFORO.link },
    Card: { colorBorderSecondary: VISUAL_SEMAFORO.borda },
    Table: { headerBg: VISUAL_SEMAFORO.fundo, headerColor: VISUAL_SEMAFORO.textoCabecalho },
  },
};

/** A faixa da demonstração ("DADOS SIMULADOS" e a do Semáforo): âmbar escuro sobre âmbar claro, 9:1. */
export const FAIXA_DEMONSTRACAO = { fundo: '#FFF4CE', texto: '#5C3B00', borda: '#8A5A00' } as const;

/** Tema do antd só na moldura (precedente: `TEMA_DA_TABELA` em `Aprovacoes/ApprovalsPage.tsx`). */
export const TEMA_DA_INTEGRA: ThemeConfig = {
  components: {
    Button: { borderRadius: 8, borderRadiusLG: 8, borderRadiusSM: 8 },
    Card: { borderRadiusLG: 16, colorBorderSecondary: VISUAL_DFF.borda },
    Table: {
      headerBg: VISUAL_DFF.cabecalho,
      headerColor: VISUAL_DFF.textoCabecalho,
      headerSplitColor: 'transparent',
      borderColor: VISUAL_DFF.divisoria,
    },
    Typography: { fontWeightStrong: 700 },
  },
};
