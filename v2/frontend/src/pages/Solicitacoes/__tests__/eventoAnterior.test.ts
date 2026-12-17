/**
 * "Carregar de um evento que já aconteceu" (17/12/2026): as regras puras.
 *
 * - o que do evento anterior vai para o formulário (e o que não vai: o local, a data, o Nº da formação, as observações);
 * - o Nº da formação seguinte: o que o servidor calcula para o tipo do evento escolhido, só em tipo de formação;
 * - o aviso de quem não voltou: uma frase por pessoa, com o nome e o motivo; convidado sem cadastro e sem nome, contado.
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
  test('leva o tipo, o segmento, o online e as pessoas no formato dos campos', () => {
    expect(cargaDoEventoAnterior(evento())).toEqual({
      tipoEvento: { id: 1, label: 'Presencial', de_formacao: true },
      segmento: 'Fundamental I',
      is_online: true,
      formadores: [{ id: 5, label: 'Bruno', name: 'Bruno', avaliavel: true }],
      coordenadores: [{ id: 7, label: 'Carla', name: 'Carla' }],
    });
  });

  test('não leva local, data, Nº da formação nem observações', () => {
    const carga = cargaDoEventoAnterior(evento());
    expect(Object.keys(carga).sort()).toEqual(['coordenadores', 'formadores', 'is_online', 'segmento', 'tipoEvento']);
  });
});

describe('dataDoEvento', () => {
  test('é o dia em Fortaleza, não o de Greenwich', () => {
    // 01:00 UTC de 13/03 ainda é 22:00 de 12/03 em Fortaleza
    expect(dataDoEvento({ inicio: '2026-03-13T01:00:00+00:00' })).toBe('12/03/2026');
  });
});

describe('proximoNumeroDaFormacao', () => {
  // o servidor calcula por tipo (a chave é o id do tipo), contando também o pendente e o que ainda vai acontecer
  const proximos = { '1': '5', '2': '3' };

  test('o número que o servidor deu para o tipo do evento escolhido, mesmo sendo um evento antigo', () => {
    expect(proximoNumeroDaFormacao(proximos, evento({ encontro: '1' }))).toBe('5');
  });

  test('sem sugestão: tipo que não é de formação, ou tipo sem número no servidor', () => {
    expect(proximoNumeroDaFormacao(proximos, evento({ tipo_evento: REUNIAO }))).toBeNull();
    expect(proximoNumeroDaFormacao({}, evento())).toBeNull();
    expect(proximoNumeroDaFormacao(proximos, evento({ tipo_evento: { ...FORMACAO, id: 3 } }))).toBeNull();
  });
});

describe('quem ficou de fora', () => {
  const fora = (
    papel: QuemFicouDeFora['papel'],
    motivo: QuemFicouDeFora['motivo'],
    nome?: string,
  ): QuemFicouDeFora => ({ papel, motivo, ...(nome ? { nome } : {}) });

  test('uma frase por pessoa, com o nome, o papel e o motivo, na ordem do servidor', () => {
    expect(
      textosDeQuemFicouDeFora([
        fora('coordenador', 'fora_do_setor', 'Carla Coordenadora'),
        fora('coordenador', 'nao_e_coordenador', 'Gil Gerente'),
        fora('formador', 'inativo', 'Eva Inativa'),
        fora('coordenador', 'sem_responsavel', 'Dora Acompanhante'),
      ]),
    ).toEqual([
      'Carla Coordenadora (coordenador): não é mais do setor',
      'Gil Gerente (coordenador): não é coordenador(a) do setor',
      'Eva Inativa (formador): não está mais ativo',
      'Dora Acompanhante (coordenador): acompanhava, mas o coordenador responsável não pôde ser carregado',
    ]);
  });

  test('convidado sem cadastro mas com nome vem como as outras pessoas, com o motivo', () => {
    expect(textosDeQuemFicouDeFora([fora('formador', 'convidado', 'Convidada Sem Conta')])).toEqual([
      'Convidada Sem Conta (formador): sem cadastro no sistema',
    ]);
  });

  test('convidado sem cadastro e sem nome vem contado, depois das pessoas', () => {
    expect(
      textosDeQuemFicouDeFora([
        fora('formador', 'convidado'),
        fora('formador', 'inativo', 'Eva Inativa'),
        fora('coordenador', 'convidado'),
      ]),
    ).toEqual(['Eva Inativa (formador): não está mais ativo', '2 convidados sem cadastro']);
    expect(textosDeQuemFicouDeFora([fora('formador', 'convidado')])).toEqual(['1 convidado sem cadastro']);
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
