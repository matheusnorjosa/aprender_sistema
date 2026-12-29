/**
 * Todos os Eventos (22/12/2026): o estado da lista (filtros, página, ordem) vai e volta pelo endereço, e vira o
 * pedido ao servidor. Só ids no endereço: nome de pessoa não vai para a barra de endereço (log do servidor).
 */
import { describe, expect, test } from 'vitest';

import {
  ESTADO_INICIAL,
  contarFiltros,
  gravarEndereco,
  lerEndereco,
  paraOServidor,
  type EstadoDaLista,
} from '../todosEventosFiltros';

const ler = (busca: string): EstadoDaLista => lerEndereco(new URLSearchParams(busca));

describe('lerEndereco', () => {
  test('endereço vazio é o estado inicial: mais recentes primeiro, 20 por página', () => {
    expect(ler('')).toEqual(ESTADO_INICIAL);
    expect(ESTADO_INICIAL.ordem).toBe('recentes');
    expect(ESTADO_INICIAL.porPagina).toBe(20);
    expect(ESTADO_INICIAL.pagina).toBe(1);
  });

  test('lê todos os filtros', () => {
    const estado = ler(
      'q=Crato&de=2026-05-01&ate=2026-05-31&status=aprovado&fluxo=SEM_PROJETO&setor=3&projeto=12&municipio=345' +
        '&uf=CE&tipo=7&formador=21&coordenador=22&google=pendente&modalidade=online&pagina=3&por_pagina=50&ordem=antigos',
    );
    expect(estado).toEqual({
      filtros: {
        q: 'Crato',
        de: '2026-05-01',
        ate: '2026-05-31',
        status: 'aprovado',
        fluxo: 'SEM_PROJETO',
        setor: 3,
        projeto: 12,
        municipio: 345,
        uf: 'CE',
        tipo: 7,
        formador: 21,
        coordenador: 22,
        google: 'pendente',
        modalidade: 'online',
      },
      pagina: 3,
      porPagina: 50,
      ordem: 'antigos',
    });
  });

  test.each([
    ['status=cancelado'],
    ['fluxo=OUTRO'],
    ['google=talvez'],
    ['modalidade=hibrido'],
    ['uf=ZZ'],
    ['uf=c'],
    ['de=2026-02-31'],
    ['de=31/05/2026'],
    ['ate=amanhã'],
    ['ordem=aleatoria'],
    ['pagina=0'],
    ['pagina=-2'],
    ['pagina=abc'],
    ['por_pagina=7'],
  ])('valor que a tela não conhece volta ao padrão: %s', (busca) => {
    expect(ler(busca)).toEqual(ESTADO_INICIAL);
  });

  test.each(['projeto', 'municipio', 'setor', 'tipo', 'formador', 'coordenador'])(
    'id de %s que não é inteiro de 1 a 2147483647 é descartado (o servidor responderia 400)',
    (chave) => {
      for (const ruim of ['abc', '0', '-1', '1.5', '1e3', '²', '99999999999999999999', '2147483648', '']) {
        expect(ler(`${chave}=${encodeURIComponent(ruim)}`)).toEqual(ESTADO_INICIAL);
      }
      expect(ler(`${chave}=2147483647`).filtros[chave === 'setor' ? 'setor' : (chave as 'projeto')]).toBe(2147483647);
    },
  );
});

describe('gravarEndereco', () => {
  test('o estado inicial não escreve nada no endereço', () => {
    expect(gravarEndereco(ESTADO_INICIAL)).toBe('');
  });

  test('escreve só o que saiu do padrão e volta igual ao que foi lido', () => {
    const estado: EstadoDaLista = {
      filtros: { ...ESTADO_INICIAL.filtros, uf: 'PE', projeto: 12, formador: 21, google: 'sim', de: '2026-01-01' },
      pagina: 2,
      porPagina: 100,
      ordem: 'antigos',
    };
    const busca = gravarEndereco(estado);
    expect(busca).toBe('de=2026-01-01&projeto=12&uf=PE&formador=21&google=sim&pagina=2&por_pagina=100&ordem=antigos');
    expect(ler(busca)).toEqual(estado);
  });

  test('a busca livre é gravada sem espaço nas pontas', () => {
    expect(gravarEndereco({ ...ESTADO_INICIAL, filtros: { ...ESTADO_INICIAL.filtros, q: '  Crato ' } })).toBe('q=Crato');
  });
});

describe('paraOServidor', () => {
  test('sem filtro: só a página, o tamanho e a ordem estável por data e id', () => {
    expect(paraOServidor(ESTADO_INICIAL)).toEqual({ page: 1, page_size: 20, ordering: '-inicio,id' });
  });

  test('traduz cada filtro para o parâmetro do servidor', () => {
    const estado = ler(
      'q=Crato&de=2026-05-01&ate=2026-05-31&status=reprovado&fluxo=NAO_SUPER&setor=3&projeto=12&municipio=345' +
        '&uf=CE&tipo=7&formador=21&coordenador=22&google=cancelado&modalidade=presencial&pagina=2&por_pagina=50&ordem=antigos',
    );
    expect(paraOServidor(estado)).toEqual({
      page: 2,
      page_size: 50,
      ordering: 'inicio,id',
      q: 'Crato',
      date_from: '2026-05-01',
      date_to: '2026-05-31',
      status: 'reprovado',
      flow: 'NAO_SUPER',
      gerencia_id: '3',
      projeto: 12,
      municipio: 345,
      uf: 'CE',
      tipo_evento: 7,
      formador: 21,
      coordenador: 22,
      gcal: 'cancelado',
      online: 'false',
    });
  });

  test('modalidade online vai como online=true', () => {
    expect(paraOServidor(ler('modalidade=online')).online).toBe('true');
  });

  test('busca só de espaços não vai ao servidor', () => {
    expect(paraOServidor({ ...ESTADO_INICIAL, filtros: { ...ESTADO_INICIAL.filtros, q: '   ' } })).not.toHaveProperty('q');
  });
});

describe('contarFiltros', () => {
  test('conta os filtros ativos, sem contar página nem ordem', () => {
    expect(contarFiltros(ESTADO_INICIAL.filtros)).toBe(0);
    expect(contarFiltros(ler('uf=CE&projeto=3&pagina=4&ordem=antigos').filtros)).toBe(2);
    expect(contarFiltros(ler('q=%20%20').filtros)).toBe(0);
  });
});
