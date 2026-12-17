/**
 * "Carregar de um evento que já aconteceu" (17/12/2026): as regras puras.
 *
 * - o que do evento anterior vai para o formulário (e o que não vai);
 * - o Nº da formação seguinte: o maior do mesmo tipo da lista, mais um, só em tipo de formação e até 999;
 * - o aviso de quem não voltou, por papel e motivo, sem nome.
 */
import { describe, expect, test } from 'vitest';

import type { EventoAnterior, QuemFicouDeFora } from '../../../api/solicitacoes';
import {
  cargaDoEventoAnterior,
  dataDoEvento,
  proximoNumeroDaFormacao,
  responsavelFicouDeFora,
  resumoDasPessoas,
  textosDeQuemFicouDeFora,
} from '../eventoAnterior';

const FORMACAO = { id: 1, nome: 'Presencial', de_formacao: true };
const REUNIAO = { id: 2, nome: 'Reunião', de_formacao: false };

const evento = (extra: Partial<EventoAnterior> = {}): EventoAnterior => ({
  id: 1,
  inicio: '2026-03-12T12:00:00+00:00',
  encontro: '2',
  numero: '2',
  tipo_evento: FORMACAO,
  segmento: 'Fundamental I',
  local: 'Escola X',
  is_online: true,
  projetos: [{ id: 9, nome: 'Projeto' }],
  historico: false,
  formadores: [{ id: 5, nome: 'Bruno', avaliavel: true }],
  coordenadores: [{ id: 7, nome: 'Carla' }],
  quantidade_formadores: 1,
  quantidade_coordenadores: 1,
  fora: [],
  ...extra,
});

describe('cargaDoEventoAnterior', () => {
  test('leva o tipo, o segmento, o local, o online e as pessoas no formato dos campos', () => {
    expect(cargaDoEventoAnterior(evento())).toEqual({
      tipoEvento: { id: 1, label: 'Presencial', de_formacao: true },
      segmento: 'Fundamental I',
      local: 'Escola X',
      is_online: true,
      formadores: [{ id: 5, label: 'Bruno', name: 'Bruno', avaliavel: true }],
      coordenadores: [{ id: 7, label: 'Carla', name: 'Carla' }],
    });
  });

  test('não leva data, Nº da formação nem observações', () => {
    const carga = cargaDoEventoAnterior(evento());
    expect(Object.keys(carga).sort()).toEqual(
      ['coordenadores', 'formadores', 'is_online', 'local', 'segmento', 'tipoEvento'],
    );
  });
});

describe('dataDoEvento', () => {
  test('é o dia em Fortaleza, não o de Greenwich', () => {
    // 01:00 UTC de 13/03 ainda é 22:00 de 12/03 em Fortaleza
    expect(dataDoEvento({ inicio: '2026-03-13T01:00:00+00:00' })).toBe('12/03/2026');
  });
});

describe('proximoNumeroDaFormacao', () => {
  const lista = [evento({ id: 1, numero: '2' }), evento({ id: 2, numero: '4' }), evento({ id: 3, numero: '3' })];

  test('o maior número do mesmo tipo mais um, mesmo escolhendo um evento antigo', () => {
    expect(proximoNumeroDaFormacao(lista, lista[0]!)).toBe('5');
  });

  test('não conta evento de outro tipo nem o que não tem número', () => {
    const outros = [
      ...lista,
      evento({ id: 4, numero: '40', tipo_evento: { ...FORMACAO, id: 3, nome: 'Workshop' } }),
      evento({ id: 5, numero: null, encontro: 'abertura' }),
    ];
    expect(proximoNumeroDaFormacao(outros, outros[0]!)).toBe('5');
  });

  test('sem sugestão: tipo que não é de formação, ninguém com número, ou passaria de 999', () => {
    const reuniao = evento({ tipo_evento: REUNIAO });
    expect(proximoNumeroDaFormacao([reuniao], reuniao)).toBeNull();
    const semNumero = evento({ numero: null, encontro: null });
    expect(proximoNumeroDaFormacao([semNumero], semNumero)).toBeNull();
    const ultimo = evento({ numero: '999' });
    expect(proximoNumeroDaFormacao([ultimo], ultimo)).toBeNull();
  });
});

describe('quem ficou de fora', () => {
  const fora = (papel: QuemFicouDeFora['papel'], motivo: QuemFicouDeFora['motivo']): QuemFicouDeFora => ({ papel, motivo });

  test('uma frase por papel e motivo, no singular ou no plural, sem nome', () => {
    expect(
      textosDeQuemFicouDeFora([
        fora('coordenador', 'fora_do_setor'),
        fora('formador', 'inativo'),
        fora('formador', 'inativo'),
        fora('formador', 'convidado'),
      ]),
    ).toEqual([
      '2 formadores que não estão mais ativos',
      '1 convidado sem cadastro',
      '1 coordenador que não é mais do setor',
    ]);
  });

  test('sem ninguém de fora, nenhuma frase', () => {
    expect(textosDeQuemFicouDeFora([])).toEqual([]);
  });

  test('o responsável ficou de fora só quando nenhum coordenador volta e havia coordenador', () => {
    expect(responsavelFicouDeFora(evento({ coordenadores: [], quantidade_coordenadores: 2 }))).toBe(true);
    expect(responsavelFicouDeFora(evento())).toBe(false);
    expect(responsavelFicouDeFora(evento({ coordenadores: [], quantidade_coordenadores: 0 }))).toBe(false);
  });
});

describe('resumoDasPessoas', () => {
  test('conta formadores e coordenadores, no singular e no plural', () => {
    const pessoa = (id: number) => ({ id, label: `P${id}` });
    expect(resumoDasPessoas({ formadores: [pessoa(1), pessoa(2)], coordenadores: [pessoa(3)] })).toBe(
      '2 formadores e 1 coordenador',
    );
    expect(resumoDasPessoas({ formadores: [], coordenadores: [pessoa(3)] })).toBe('1 coordenador');
    expect(resumoDasPessoas({ formadores: [], coordenadores: [] })).toBe('nenhuma pessoa');
  });
});
