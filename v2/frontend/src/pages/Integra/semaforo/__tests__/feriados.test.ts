/** Aba "Feriados" da Tela 11: a lista nacional e do Ceará do `business_calendar_service.py`, com a Páscoa calculada. */
import { describe, expect, it } from 'vitest';

import { feriadosDoAno } from '../feriados';

describe('feriadosDoAno', () => {
  it('2026: os móveis saem da Páscoa de 05/04', () => {
    const datas = Object.fromEntries(feriadosDoAno(2026).map((f) => [f.nome, f.data]));
    expect(datas['Carnaval (segunda-feira)']).toBe('2026-02-16');
    expect(datas['Carnaval (terça-feira)']).toBe('2026-02-17');
    expect(datas['Paixão de Cristo']).toBe('2026-04-03');
    expect(datas['Corpus Christi']).toBe('2026-06-04');
  });

  it('2027: Páscoa em 28/03, e a lista em ordem de data, com os dois do Ceará', () => {
    const lista = feriadosDoAno(2027);
    expect(lista).toHaveLength(15);
    expect(lista.map((f) => f.data)).toEqual([...lista.map((f) => f.data)].sort());
    expect(lista.find((f) => f.nome === 'Paixão de Cristo')?.data).toBe('2027-03-26');
    expect(lista.filter((f) => f.abrangencia === 'Ceará').map((f) => f.data)).toEqual(['2027-03-19', '2027-03-25']);
  });
});
