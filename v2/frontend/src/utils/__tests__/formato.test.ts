import { describe, expect, test } from 'vitest';
import { contagem, numero } from '../formato';

describe('formato brasileiro', () => {
  test('milhar com ponto e decimal com vírgula', () => {
    expect(numero(2906)).toBe('2.906');
    expect(numero(2.64, 1)).toBe('2,6');
    expect(numero(0, 1)).toBe('0,0');
  });

  test('o singular é só do 1', () => {
    expect(contagem(1, 'ação', 'ações')).toBe('1 ação');
    expect(contagem(0, 'ação', 'ações')).toBe('0 ações');
    expect(contagem(1200, 'ação', 'ações')).toBe('1.200 ações');
  });
});
