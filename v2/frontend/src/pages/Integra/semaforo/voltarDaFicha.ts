/**
 * O link de volta da ficha do município. A ficha abre de várias telas do Semáforo: quem abre passa no `state`
 * do link o endereço de onde veio (com a busca, ex.: `?gestora=`), e a ficha volta para lá com o nome da
 * tela. Sem origem conhecida (endereço digitado, recarga da página), volta à porta do perfil, se ela estiver na lista
 * abaixo; senão, ao Comitê.
 */
import { useLocation } from 'react-router';

import { RAIZ } from './navegacao';

/**
 * As telas que abrem a ficha e o rótulo do link de volta para cada uma, com o título da tela. O Mapa, a pesquisa
 * (articulador) e o painel do coordenador não levam à Ficha (D5).
 */
const ROTULOS: Readonly<Record<string, string>> = {
  [`${RAIZ}/comite`]: 'Voltar ao Comitê',
  [`${RAIZ}/gestora`]: 'Voltar ao painel da gestora',
  [`${RAIZ}/tarefas`]: 'Voltar às tarefas',
  [`${RAIZ}/pedagogica`]: 'Voltar ao painel da gestora pedagógica',
  [`${RAIZ}/indicadores`]: 'Voltar aos indicadores para a SPE',
  [`${RAIZ}/rede`]: 'Voltar ao Semáforo',
  [`${RAIZ}/municipios`]: 'Voltar aos municípios',
  // A gestora de referência registra a ocorrência e a reunião de escuta ("Registrar", N21).
  [`${RAIZ}/ocorrencia/nova`]: 'Voltar ao registro de ocorrência',
  [`${RAIZ}/escuta/nova`]: 'Voltar ao registro da reunião de escuta',
  // Tela 11: a SPE volta à aba de onde abriu a Ficha.
  [`${RAIZ}/administracao/cadastro`]: 'Voltar ao cadastro único',
  [`${RAIZ}/administracao/auditoria`]: 'Voltar à auditoria',
};

export interface EstadoDaFicha {
  voltar: string;
}

/** O `state` do link que abre a ficha: o endereço da tela atual. */
export function useEstadoDaFicha(): EstadoDaFicha {
  const { pathname, search } = useLocation();
  return { voltar: `${pathname}${search}` };
}

/**
 * Para onde a ficha volta e com que rótulo. O `state` vem do histórico: só vale uma das telas acima. Sem ele, a `porta`
 * do perfil (relativa a `RAIZ`): a gestora de referência, que não tem o Comitê no menu, volta ao painel dela.
 */
export function voltarDaFicha(estado: unknown, porta?: string): { para: string; rotulo: string } {
  const voltar = (estado as { voltar?: unknown } | null)?.voltar;
  for (const para of [typeof voltar === 'string' ? voltar : '', `${RAIZ}/${porta ?? 'comite'}`]) {
    const rotulo = ROTULOS[(para.split('?')[0] ?? '').replace(/\/$/, '')];
    if (rotulo) return { para, rotulo };
  }
  return { para: `${RAIZ}/comite`, rotulo: 'Voltar ao Comitê' };
}
