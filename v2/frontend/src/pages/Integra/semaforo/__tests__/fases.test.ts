/** As 4 fases do ciclo (Desenho V3, p. 16; plano de 02/12, PR D e perguntas 7 e 8). */
import { describe, expect, it } from 'vitest';

import { diaDaConsolidacao, faseDoCiclo, marcosPelaData, ROTULO_FASE } from '../fases';

describe('fases do ciclo', () => {
  it('pergunta 7: o ciclo entra em consolidação no dia 75, o último dele', () => {
    // Ciclo 4 · 2026: de 20/10/2026 a 02/01/2027.
    expect(diaDaConsolidacao('2026.4')).toBe('2027-01-02');
    expect(faseDoCiclo(marcosPelaData('2026.4', '2027-01-01'))).toBe('aberto');
    expect(marcosPelaData('2026.4', '2027-01-02')).toEqual({ consolidacao_em: '2027-01-02', conferencia: null, publicado_em: null });
    expect(faseDoCiclo(marcosPelaData('2026.4', '2027-01-05'))).toBe('consolidacao');
  });

  it('aberto → em consolidação → em Comitê (a SPE conferiu) → publicado, pelo último marco', () => {
    const conferencia = { quem: 'SPE', em: '2027-01-11T09:00' };
    expect(faseDoCiclo({ consolidacao_em: null, conferencia: null, publicado_em: null })).toBe('aberto');
    expect(faseDoCiclo({ consolidacao_em: '2027-01-02', conferencia: null, publicado_em: null })).toBe('consolidacao');
    expect(faseDoCiclo({ consolidacao_em: '2027-01-02', conferencia, publicado_em: null })).toBe('comite');
    expect(faseDoCiclo({ consolidacao_em: '2027-01-02', conferencia, publicado_em: '2027-01-15' })).toBe('publicado');
  });

  it('T1-04: o texto do selo de cada fase', () => {
    expect(Object.values(ROTULO_FASE)).toEqual(['Fase: aberto', 'Fase: em consolidação', 'Fase: em Comitê', 'Fase: publicado']);
  });
});
