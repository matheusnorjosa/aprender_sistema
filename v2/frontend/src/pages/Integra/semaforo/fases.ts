/**
 * As fases de um ciclo de 75 dias (Desenho V3, p. 16; plano de 02/12/2026, PR D e perguntas 7 e 8). Funções puras, sem
 * relógio: a data chega como argumento.
 *
 * 1. Aberto: links gerados e pesquisa enviada; coletas entram e os indicadores aparecem como prévia.
 * 2. Em consolidação: a partir do dia 75 (pergunta 7); indicadores e cor sugerida calculados; a SPE confere.
 * 3. Em Comitê: a SPE apertou "Conferi: abrir o Comitê", com quem e quando (pergunta 8); o Comitê confirma cada cor.
 * 4. Publicado: "Publicar Semáforo", em lote, só com todas as cores confirmadas; as tarefas nascem aqui (salvo o vermelho
 *    imediato, que nasce na hora) e o ciclo fica no histórico sem edição.
 */
import { periodoDoCiclo } from './calendario';
import type { Ciclo } from './tipos';

export type FaseCiclo = 'aberto' | 'consolidacao' | 'comite' | 'publicado';

/** O selo "Fase: …" da Tela 1 (T1-03 e T1-04). */
export const ROTULO_FASE: Readonly<Record<FaseCiclo, string>> = {
  aberto: 'Fase: aberto',
  consolidacao: 'Fase: em consolidação',
  comite: 'Fase: em Comitê',
  publicado: 'Fase: publicado',
};

/** "Conferi: abrir o Comitê" (pergunta 8): quem conferiu e quando (AAAA-MM-DDTHH:MM, hora de Fortaleza). */
export interface Conferencia {
  quem: string;
  em: string;
}

/** O que já aconteceu no ciclo: cada marco leva à fase seguinte. */
export interface MarcosDoCiclo {
  /** AAAA-MM-DD em que o ciclo entrou em consolidação; `null` = ainda aberto. */
  consolidacao_em: string | null;
  conferencia: Conferencia | null;
  /** AAAA-MM-DD da publicação do Comitê ordinário; `null` = ainda não publicado. */
  publicado_em: string | null;
}

/** Pergunta 7: o ciclo entra em consolidação no dia 75, o último dia dele. */
export function diaDaConsolidacao(ciclo: Ciclo): string {
  return periodoDoCiclo(ciclo).fim;
}

/** Os marcos que a data já traz sozinha: a consolidação a partir do dia 75. Conferir e publicar são da SPE. */
export function marcosPelaData(ciclo: Ciclo, hoje: string): MarcosDoCiclo {
  const dia75 = diaDaConsolidacao(ciclo);
  return { consolidacao_em: hoje >= dia75 ? dia75 : null, conferencia: null, publicado_em: null };
}

/** A fase pelo último marco: publicado, depois em Comitê, depois em consolidação; sem nenhum, aberto. */
export function faseDoCiclo(m: MarcosDoCiclo): FaseCiclo {
  if (m.publicado_em !== null) return 'publicado';
  if (m.conferencia !== null) return 'comite';
  return m.consolidacao_em !== null ? 'consolidacao' : 'aberto';
}
