/**
 * Evento sem projeto (17/12/2026): as três regras que as telas dividem.
 * - o tipo exige projeto, salvo quando o servidor diz `exige_projeto: false` (sem o campo, exige);
 * - o evento é "sem projeto" quando tem o setor gravado e nenhum projeto (o antigo, sem projeto e sem setor, não é);
 * - as listas mostram "Sem projeto (setor)" no lugar do projeto e "-" no antigo.
 */
import { describe, expect, test } from 'vitest';

import { ehSemProjeto, rotuloDoProjeto, tipoExigeProjeto } from '../semProjeto';

describe('tipoExigeProjeto', () => {
  test.each([
    [{ exige_projeto: false }, false],
    [{ exige_projeto: true }, true],
    [{}, true],
    [null, true],
    [undefined, true],
  ])('%j → %s', (tipo, esperado) => {
    expect(tipoExigeProjeto(tipo)).toBe(esperado);
  });
});

describe('ehSemProjeto', () => {
  test('setor gravado e nenhum projeto', () => {
    expect(ehSemProjeto({ projeto: null, gerencia: 7 })).toBe(true);
  });
  test.each([
    [{ projeto: 3, gerencia: null }],
    [{ projeto: null, gerencia: null }],
    [{ projeto: null }],
    [{}],
  ])('%j não é', (evento) => {
    expect(ehSemProjeto(evento)).toBe(false);
  });
});

describe('rotuloDoProjeto', () => {
  test('com projeto, o nome dele', () => {
    expect(rotuloDoProjeto({ projeto_nome: 'Vidas', gerencia_nome: null })).toBe('Vidas');
  });
  test('sem projeto e com setor: "Sem projeto (setor)"', () => {
    expect(rotuloDoProjeto({ projeto_nome: null, gerencia_nome: 'Comercial' })).toBe('Sem projeto (Comercial)');
  });
  test('sem projeto e sem setor (o antigo): "-"', () => {
    expect(rotuloDoProjeto({ projeto_nome: null })).toBe('-');
    expect(rotuloDoProjeto({ projeto_nome: '', gerencia_nome: null })).toBe('-');
  });
  test('com projeto e setor ao mesmo tempo (não deveria): o projeto vale', () => {
    expect(rotuloDoProjeto({ projeto_nome: 'Vidas', gerencia_nome: 'Comercial' })).toBe('Vidas');
  });
});
