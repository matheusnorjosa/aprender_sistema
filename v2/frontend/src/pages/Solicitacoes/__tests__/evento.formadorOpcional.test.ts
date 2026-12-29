/**
 * Regra pura do "Formadores opcional" (decisão de 21/12/2026): quando vale, qual é a resposta de "vai acompanhar?" e
 * quando a resposta que a pessoa deu deixa de valer. As telas têm os testes de tela.
 */
import { describe, expect, test } from 'vitest';

import { acompanhaAoMudarFormadores, acompanhaDoEvento, ajudaDosFormadoresDo, formadorOpcionalDo, AJUDA_SEM_FORMADOR, AJUDA_SEM_FORMADOR_NEM_COORDENADOR } from '../evento';

const GE = { label: 'Gestão Escolar' };
const ACOMPANHAMENTO = { label: 'Acompanhamento' };
const FORMADOR = { id: 1, label: 'Formador Um' };

function evento(parcial: Partial<Parameters<typeof acompanhaDoEvento>[0]> = {}): Parameters<typeof acompanhaDoEvento>[0] {
  return { projeto: GE, projeto_2: null, tipoEvento: ACOMPANHAMENTO, formadores: [], coordenadorAcompanha: null, ...parcial };
}

describe('formadorOpcionalDo', () => {
  test.each([
    ['o par exato', GE, ACOMPANHAMENTO, true],
    ['sem acento, maiúscula nem espaço sobrando', { label: '  GESTAO   escolar ' }, { label: ' acompanhamento ' }, true],
    ['série numerada do projeto', { label: 'Gestão Escolar 1' }, ACOMPANHAMENTO, false],
    ['nome que só começa igual', { label: 'Gestão Escolar Municipal' }, ACOMPANHAMENTO, false],
    ['outro projeto', { label: 'Vidas' }, ACOMPANHAMENTO, false],
    ['outro tipo', GE, { label: 'Formação' }, false],
    ['sem projeto', null, ACOMPANHAMENTO, false],
    ['sem tipo', GE, null, false],
  ])('%s', (_caso, projeto, tipoEvento, esperado) => {
    expect(formadorOpcionalDo({ projeto, projeto_2: null, tipoEvento })).toBe(esperado);
  });

  test('combo: os dois projetos precisam ser da regra', () => {
    expect(formadorOpcionalDo({ projeto: GE, projeto_2: { label: 'Vidas' }, tipoEvento: ACOMPANHAMENTO })).toBe(false);
    expect(formadorOpcionalDo({ projeto: GE, projeto_2: { label: 'Gestão Escolar' }, tipoEvento: ACOMPANHAMENTO })).toBe(true);
  });
});

describe('acompanhaDoEvento', () => {
  test('sem resposta: Sim só onde o formador é opcional e não há nenhum', () => {
    expect(acompanhaDoEvento(evento())).toBe(true);
    expect(acompanhaDoEvento(evento({ formadores: [FORMADOR] }))).toBeNull();
    expect(acompanhaDoEvento(evento({ projeto: { label: 'Vidas' } }))).toBeNull();
  });

  test('a resposta da pessoa vale sempre', () => {
    expect(acompanhaDoEvento(evento({ coordenadorAcompanha: false }))).toBe(false);
    expect(acompanhaDoEvento(evento({ coordenadorAcompanha: true, projeto: { label: 'Vidas' } }))).toBe(true);
  });
});

describe('acompanhaAoMudarFormadores', () => {
  test('esvaziar a lista onde é opcional desfaz o "Não" dado com formador', () => {
    expect(acompanhaAoMudarFormadores(evento({ formadores: [FORMADOR], coordenadorAcompanha: false }), [])).toBeNull();
  });

  test('o "Sim", a resposta em branco e os outros casos ficam como estavam', () => {
    expect(acompanhaAoMudarFormadores(evento({ formadores: [FORMADOR], coordenadorAcompanha: true }), [])).toBe(true);
    expect(acompanhaAoMudarFormadores(evento({ formadores: [FORMADOR] }), [])).toBeNull();
    expect(acompanhaAoMudarFormadores(evento({ formadores: [FORMADOR], coordenadorAcompanha: false }), [FORMADOR])).toBe(false);
    expect(acompanhaAoMudarFormadores(evento({ formadores: [], coordenadorAcompanha: false }), [])).toBe(false);
    expect(
      acompanhaAoMudarFormadores(evento({ projeto: { label: 'Vidas' }, formadores: [FORMADOR], coordenadorAcompanha: false }), []),
    ).toBe(false);
  });
});

describe('ajudaDosFormadoresDo', () => {
  test('só onde é opcional e está vazio; o texto acompanha a resposta', () => {
    expect(ajudaDosFormadoresDo(evento())).toBe(AJUDA_SEM_FORMADOR);
    expect(ajudaDosFormadoresDo(evento({ coordenadorAcompanha: false }))).toBe(AJUDA_SEM_FORMADOR_NEM_COORDENADOR);
    expect(ajudaDosFormadoresDo(evento({ formadores: [FORMADOR] }))).toBeNull();
    expect(ajudaDosFormadoresDo(evento({ projeto: { label: 'Vidas' } }))).toBeNull();
  });
});
