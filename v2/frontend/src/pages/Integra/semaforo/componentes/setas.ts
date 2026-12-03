/**
 * As teclas que andam entre os itens de um grupo com uma parada só de Tab (padrão do WAI-ARIA): as abas (`Abas.tsx`) e
 * os pontos da linha do tempo (`LinhaDoTempoDasCores.tsx`). As setas dão a volta; o Home e o End vão às pontas.
 */
export const PASSO: Readonly<Record<string, (i: number, total: number) => number>> = {
  ArrowRight: (i, total) => (i + 1) % total,
  ArrowLeft: (i, total) => (i - 1 + total) % total,
  Home: () => 0,
  End: (_i, total) => total - 1,
};
