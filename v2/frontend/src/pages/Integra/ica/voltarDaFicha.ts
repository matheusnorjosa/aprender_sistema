/**
 * De onde a pessoa abriu a Ficha do coordenador: o link leva a origem no `state`, e a Ficha volta para ela. O Painel
 * manda os filtros dele (`buscaDoPainel`), e a Ficha aberta pelo endereço volta ao Painel.
 */
export const ORIGENS_DA_FICHA = {
  alertas: { para: '/integra/ica/alertas', texto: 'Voltar aos alertas' },
  comparativo: { para: '/integra/ica/comparativo', texto: 'Voltar ao comparativo' },
  gerencias: { para: '/integra/ica/gerencias', texto: 'Voltar à visão por gerência' },
  historico: { para: '/integra/ica/historico', texto: 'Voltar ao histórico' },
  simulador: { para: '/integra/ica/simulador', texto: 'Voltar ao simulador' },
  soma: { para: '/integra/deslocamento/coordenadores', texto: 'Voltar à soma por coordenador' },
} as const;

export type OrigemDaFicha = keyof typeof ORIGENS_DA_FICHA;

/** O `state` do link para a Ficha. */
export const vindoDe = (origem: OrigemDaFicha): { origemDaFicha: OrigemDaFicha } => ({ origemDaFicha: origem });

/** O link de volta, pelo `state` com que a Ficha foi aberta. */
export function voltaDaFicha(state: unknown): { para: string; texto: string } {
  const { origemDaFicha, buscaDoPainel } = (state ?? {}) as { origemDaFicha?: unknown; buscaDoPainel?: unknown };
  if (typeof origemDaFicha === 'string' && Object.hasOwn(ORIGENS_DA_FICHA, origemDaFicha)) {
    return ORIGENS_DA_FICHA[origemDaFicha as OrigemDaFicha];
  }
  const filtros = typeof buscaDoPainel === 'string' && buscaDoPainel.startsWith('?') ? buscaDoPainel : '';
  return { para: `/integra/ica${filtros}`, texto: 'Voltar ao painel' };
}
