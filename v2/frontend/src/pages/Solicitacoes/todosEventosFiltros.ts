/**
 * Todos os Eventos (22/12/2026): o estado da lista (filtros, página, tamanho e ordem) e o que ele vira no
 * endereço e no pedido ao servidor.
 *
 * - O endereço guarda só ids e valores curtos, nunca nome de pessoa (vai para o log do servidor). Valor que a tela não
 *   conhece volta ao padrão, e o id fora do formato do servidor (1 a 2147483647) é descartado: sem isso, um endereço
 *   editado à mão faria o servidor responder 400.
 * - Só o que saiu do padrão aparece no endereço; o estado inicial é o endereço limpo.
 * - `paraOServidor` traduz para os parâmetros de `GET /api/solicitacoes/` (os antigos e os de
 *   `services/solicitacao_filtros_lista.py`). A ordem leva o `id` de desempate: a página não repete nem pula linha.
 */
import { UF_LIST } from '../../constants';
import type { ID, SolicitacaoFilters, SolicitacaoStatus } from '../../types';

export type FluxoDoFiltro = 'SUPER' | 'NAO_SUPER' | 'SEM_PROJETO';
export type GoogleDoFiltro = 'sim' | 'nao' | 'cancelado' | 'pendente';
export type ModalidadeDoFiltro = 'online' | 'presencial';
/** `recentes`: do mais novo ao mais antigo (padrão); `antigos`: o contrário. */
export type OrdemPorData = 'recentes' | 'antigos';

export interface FiltrosDeEventos {
  /** Busca livre (município, projeto, setor, tipo, observações e quem criou). */
  q: string;
  /** Data do evento, de e até, `AAAA-MM-DD`; vazio = sem limite. */
  de: string;
  ate: string;
  status: SolicitacaoStatus | '';
  fluxo: FluxoDoFiltro | '';
  setor: ID | null;
  projeto: ID | null;
  municipio: ID | null;
  uf: string;
  tipo: ID | null;
  formador: ID | null;
  coordenador: ID | null;
  google: GoogleDoFiltro | '';
  modalidade: ModalidadeDoFiltro | '';
}

export interface EstadoDaLista {
  filtros: FiltrosDeEventos;
  pagina: number;
  porPagina: number;
  ordem: OrdemPorData;
}

export const TAMANHO_DE_PAGINA = 20;
export const TAMANHOS_DE_PAGINA = [20, 50, 100];
/** O maior inteiro do banco: acima disso o servidor recusa o id (400). */
const MAIOR_ID = 2_147_483_647;

export const FILTROS_VAZIOS: FiltrosDeEventos = {
  q: '',
  de: '',
  ate: '',
  status: '',
  fluxo: '',
  setor: null,
  projeto: null,
  municipio: null,
  uf: '',
  tipo: null,
  formador: null,
  coordenador: null,
  google: '',
  modalidade: '',
};

export const ESTADO_INICIAL: EstadoDaLista = {
  filtros: FILTROS_VAZIOS,
  pagina: 1,
  porPagina: TAMANHO_DE_PAGINA,
  ordem: 'recentes',
};

const STATUS = ['pendente', 'aprovado', 'reprovado'] as const;
const FLUXOS = ['SUPER', 'NAO_SUPER', 'SEM_PROJETO'] as const;
const GOOGLES = ['sim', 'nao', 'cancelado', 'pendente'] as const;
const MODALIDADES = ['online', 'presencial'] as const;

/** Um dos valores da lista, ou vazio. */
function umDe<T extends string>(valor: string | null, lista: readonly T[]): T | '' {
  return lista.find((item) => item === valor) ?? '';
}

/** Id do formato que o servidor aceita; qualquer outra coisa é `null`. `[0-9]`, não `\d`: o `\d` aceita outros alfabetos. */
function lerId(valor: string | null): ID | null {
  if (valor === null || !/^[1-9][0-9]{0,9}$/.test(valor)) return null;
  const id = Number(valor);
  return id <= MAIOR_ID ? id : null;
}

/** Data `AAAA-MM-DD` que existe no calendário; senão, vazio. */
function lerData(valor: string | null): string {
  if (valor === null || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return '';
  const data = new Date(`${valor}T00:00:00Z`);
  return !Number.isNaN(data.getTime()) && data.toISOString().startsWith(valor) ? valor : '';
}

function lerInteiroPositivo(valor: string | null): number {
  const numero = Number(valor);
  return valor !== null && Number.isInteger(numero) && numero > 0 ? numero : 0;
}

export function lerEndereco(busca: URLSearchParams): EstadoDaLista {
  const uf = busca.get('uf');
  const porPagina = lerInteiroPositivo(busca.get('por_pagina'));
  return {
    filtros: {
      q: (busca.get('q') ?? '').trim(),
      de: lerData(busca.get('de')),
      ate: lerData(busca.get('ate')),
      status: umDe(busca.get('status'), STATUS),
      fluxo: umDe(busca.get('fluxo'), FLUXOS),
      setor: lerId(busca.get('setor')),
      projeto: lerId(busca.get('projeto')),
      municipio: lerId(busca.get('municipio')),
      uf: UF_LIST.find((sigla) => sigla === uf) ?? '',
      tipo: lerId(busca.get('tipo')),
      formador: lerId(busca.get('formador')),
      coordenador: lerId(busca.get('coordenador')),
      google: umDe(busca.get('google'), GOOGLES),
      modalidade: umDe(busca.get('modalidade'), MODALIDADES),
    },
    pagina: lerInteiroPositivo(busca.get('pagina')) || 1,
    porPagina: TAMANHOS_DE_PAGINA.includes(porPagina) ? porPagina : TAMANHO_DE_PAGINA,
    ordem: busca.get('ordem') === 'antigos' ? 'antigos' : 'recentes',
  };
}

/** O endereço (sem o `?`) do estado: só o que saiu do padrão, na mesma ordem dos campos da tela. */
export function gravarEndereco({ filtros, pagina, porPagina, ordem }: EstadoDaLista): string {
  const busca = new URLSearchParams();
  const texto: Array<[string, string]> = [
    ['q', filtros.q.trim()],
    ['de', filtros.de],
    ['ate', filtros.ate],
    ['status', filtros.status],
    ['fluxo', filtros.fluxo],
    ['setor', filtros.setor === null ? '' : String(filtros.setor)],
    ['projeto', filtros.projeto === null ? '' : String(filtros.projeto)],
    ['municipio', filtros.municipio === null ? '' : String(filtros.municipio)],
    ['uf', filtros.uf],
    ['tipo', filtros.tipo === null ? '' : String(filtros.tipo)],
    ['formador', filtros.formador === null ? '' : String(filtros.formador)],
    ['coordenador', filtros.coordenador === null ? '' : String(filtros.coordenador)],
    ['google', filtros.google],
    ['modalidade', filtros.modalidade],
  ];
  for (const [chave, valor] of texto) if (valor) busca.set(chave, valor);
  if (pagina > 1) busca.set('pagina', String(pagina));
  if (porPagina !== TAMANHO_DE_PAGINA) busca.set('por_pagina', String(porPagina));
  if (ordem !== 'recentes') busca.set('ordem', ordem);
  return busca.toString();
}

/** O pedido a `GET /api/solicitacoes/`: só os filtros preenchidos. */
export function paraOServidor({ filtros, pagina, porPagina, ordem }: EstadoDaLista): SolicitacaoFilters {
  const q = filtros.q.trim();
  return {
    page: pagina,
    page_size: porPagina,
    ordering: ordem === 'recentes' ? '-inicio,id' : 'inicio,id',
    ...(q ? { q } : {}),
    ...(filtros.de ? { date_from: filtros.de } : {}),
    ...(filtros.ate ? { date_to: filtros.ate } : {}),
    ...(filtros.status ? { status: filtros.status } : {}),
    ...(filtros.fluxo ? { flow: filtros.fluxo } : {}),
    ...(filtros.setor !== null ? { gerencia_id: String(filtros.setor) } : {}),
    ...(filtros.projeto !== null ? { projeto: filtros.projeto } : {}),
    ...(filtros.municipio !== null ? { municipio: filtros.municipio } : {}),
    ...(filtros.uf ? { uf: filtros.uf } : {}),
    ...(filtros.tipo !== null ? { tipo_evento: filtros.tipo } : {}),
    ...(filtros.formador !== null ? { formador: filtros.formador } : {}),
    ...(filtros.coordenador !== null ? { coordenador: filtros.coordenador } : {}),
    ...(filtros.google ? { gcal: filtros.google } : {}),
    ...(filtros.modalidade ? { online: filtros.modalidade === 'online' ? 'true' : 'false' } : {}),
  };
}

/** Quantos filtros estão preenchidos (a busca de espaços não conta). */
export function contarFiltros(filtros: FiltrosDeEventos): number {
  return Object.entries(filtros).filter(([chave, valor]) => (chave === 'q' ? String(valor).trim() !== '' : valor !== '' && valor !== null)).length;
}

/** Texto sem acento nem caixa: a busca nas listas de opções acha "Formacao" em "Formação". */
export const semAcento = (texto: string): string => texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
