import { describe, expect, it } from 'vitest';

import {
  ANO_FINAL,
  ANO_INICIAL,
  ANO_MAXIMO_ACEITO,
  ANO_MINIMO_ACEITO,
  anoDigitado,
  anoDentroDoAceito,
  opcoesDeAno,
} from '../anos';

const valores = (opcoes: { value: number }[]): number[] => opcoes.map((o) => o.value);

describe('opcoesDeAno', () => {
  it('lista de 2026 a 2036, em ordem crescente por padrão', () => {
    expect(ANO_INICIAL).toBe(2026);
    expect(ANO_FINAL).toBe(2036);
    expect(valores(opcoesDeAno())).toEqual([2026, 2027, 2028, 2029, 2030, 2031, 2032, 2033, 2034, 2035, 2036]);
  });

  it('o rótulo é o próprio ano, em texto', () => {
    expect(opcoesDeAno()[0]).toEqual({ value: 2026, label: '2026' });
  });

  it('a ordem decrescente (a do dashboard) vai do mais novo ao mais antigo', () => {
    const anos = valores(opcoesDeAno(undefined, 'decrescente'));
    expect(anos[0]).toBe(2036);
    expect(anos[anos.length - 1]).toBe(2026);
  });

  it('sem valor atual, nada fora da faixa aparece', () => {
    for (const atual of [undefined, null]) {
      const anos = valores(opcoesDeAno(atual));
      expect(anos).not.toContain(2025);
      expect(anos).not.toContain(2037);
      expect(anos).toHaveLength(11);
    }
  });

  it('um valor atual dentro da faixa não duplica nada', () => {
    const anos = valores(opcoesDeAno(2030));
    expect(anos).toHaveLength(11);
    expect(new Set(anos).size).toBe(anos.length);
  });

  it('um valor atual antigo (2025) continua na lista, no lugar certo da ordem', () => {
    expect(valores(opcoesDeAno(2025))).toEqual([2025, 2026, 2027, 2028, 2029, 2030, 2031, 2032, 2033, 2034, 2035, 2036]);
    expect(valores(opcoesDeAno(2025, 'decrescente'))).toEqual([2036, 2035, 2034, 2033, 2032, 2031, 2030, 2029, 2028, 2027, 2026, 2025]);
  });

  it('um valor atual depois de 2036 também continua na lista', () => {
    const anos = valores(opcoesDeAno(2040));
    expect(anos[anos.length - 1]).toBe(2040);
    expect(anos).toHaveLength(12);
  });

  it('valor atual que não é ano inteiro é ignorado', () => {
    expect(opcoesDeAno(Number.NaN)).toHaveLength(11);
    expect(opcoesDeAno(2026.5)).toHaveLength(11);
  });
});

describe('o que o servidor aceita (2020 a 2100)', () => {
  it('os limites são 2020 e 2100', () => {
    expect(ANO_MINIMO_ACEITO).toBe(2020);
    expect(ANO_MAXIMO_ACEITO).toBe(2100);
  });

  it('aceita de 2020 a 2100 e recusa o resto', () => {
    expect(anoDentroDoAceito(2020)).toBe(true);
    expect(anoDentroDoAceito(2050)).toBe(true);
    expect(anoDentroDoAceito(2100)).toBe(true);
    expect(anoDentroDoAceito(2019)).toBe(false);
    expect(anoDentroDoAceito(2101)).toBe(false);
    expect(anoDentroDoAceito(2026.5)).toBe(false);
    expect(anoDentroDoAceito(null)).toBe(false);
    expect(anoDentroDoAceito(undefined)).toBe(false);
  });
});

describe('anoDigitado', () => {
  it('só vira número com 4 dígitos', () => {
    expect(anoDigitado('2050')).toBe(2050);
    expect(anoDigitado('205')).toBeNull();
    expect(anoDigitado('')).toBeNull();
    expect(anoDigitado('20500')).toBeNull();
  });

  it('letras e espaços não contam', () => {
    expect(anoDigitado('20a50')).toBe(2050);
    expect(anoDigitado(' 2 0 5 0 ')).toBe(2050);
    expect(anoDigitado('abcd')).toBeNull();
  });
});
