/**
 * Evento sem projeto (visita comercial e outros, 17/12/2026): o que as telas dividem.
 *
 * O TIPO de evento diz se exige projeto (`exige_projeto`, do lookup de tipos). O evento sem projeto pertence ao
 * setor (gerência) de quem o criou. Os nomes dos campos que o servidor manda ficam aqui: se mudarem, muda este
 * arquivo.
 */

import type { ID } from '../types';

/** Um setor (gerência) em que a pessoa pode criar evento sem projeto. */
export interface Setor {
  id: ID;
  rotulo: string;
}

/**
 * O tipo exige projeto, a não ser que o servidor diga `exige_projeto: false`. Sem o campo (todo tipo de antes) ou
 * sem tipo escolhido, exige: a tela é a de sempre.
 */
export function tipoExigeProjeto(
  tipo: { exige_projeto?: unknown } | Record<string, unknown> | null | undefined,
): boolean {
  return tipo?.['exige_projeto'] !== false;
}

/**
 * Evento sem projeto: o servidor marca (`sem_projeto`) e, sem a marca, vale o que a define: setor gravado e nenhum
 * projeto. O evento antigo sem projeto (importado) não tem setor e segue como sempre: não entra aqui.
 */
export function ehSemProjeto(evento: { sem_projeto?: boolean; projeto?: ID | null; gerencia?: ID | null }): boolean {
  return evento.sem_projeto ?? (evento.projeto == null && evento.gerencia != null);
}

/** "Sem projeto (setor)" do evento sem projeto; null no que tem projeto e no antigo sem projeto e sem setor. */
export function etiquetaSemProjeto(evento: { projeto_nome: string | null; gerencia_nome?: string | null }): string | null {
  return !evento.projeto_nome && evento.gerencia_nome ? `Sem projeto (${evento.gerencia_nome})` : null;
}

/** O que as listas mostram no lugar do projeto: o nome dele, "Sem projeto (setor)" ou "-" no antigo sem projeto. */
export function rotuloDoProjeto(evento: { projeto_nome: string | null; gerencia_nome?: string | null }): string {
  return evento.projeto_nome || etiquetaSemProjeto(evento) || '-';
}
