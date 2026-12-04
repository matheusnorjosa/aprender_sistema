/**
 * "Ver o ciclo no dia do desenho" (faixa da demonstração das telas do coordenador). O "hoje" da demonstração (07/12) cai
 * no fim do Ciclo 4, com tudo o que estava previsto até ontem já registrado: a Tela 7.1 sairia toda verde, sem cartões em
 * etapas. Com `?dia=2026-09-15`, a 7.1, a 7.3 e os Registros do ciclo leem os dados como estavam no dia do desenho (i4
 * p09: dia 41 do Ciclo 3), pelo `voltarNoTempo`. Nada é gravado: o resto da Integra continua em 07/12.
 */
import { useMemo } from 'react';
import { useSearchParams } from 'react-router';

import type { DadosSemaforo } from './dados';
import { useSemaforoDemo } from './SemaforoDemoContext';
import { voltarNoTempo } from './voltarNoTempo';

/** O dia do desenho da Tela 7.1 (i4 p09): 15/09/2026, dia 41 do Ciclo 3 · 2026. */
export const DIA_DO_DESENHO = '2026-09-15';

/** Os dados das telas do coordenador: os de hoje ou, com `?dia=` na faixa da demonstração, os do dia do desenho. */
export function useDadosDoDia(): { dados: DadosSemaforo; noDesenho: boolean } {
  const { dados } = useSemaforoDemo();
  const [busca] = useSearchParams();
  const noDesenho = busca.get('dia') === DIA_DO_DESENHO && DIA_DO_DESENHO < dados.data_referencia;
  const doDia = useMemo(() => (noDesenho ? voltarNoTempo(dados, DIA_DO_DESENHO) : dados), [dados, noDesenho]);
  return { dados: doDia, noDesenho };
}
