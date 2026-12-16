/**
 * API Client - Relacionamento: demandas dos municípios e categorias (1ª entrega, decisões de 16/12/2026).
 *
 * Leitura: policy `access_demandas_municipio`; escrita: `manage_demandas_municipio`. Quem só lê não recebe
 * `contato_nome` nem `observacao_interna`. Espelha `apps/core/serializers/relacionamento.py`.
 */
import { buildUrl, fetchAPI, type QueryParams } from './config';
import { unwrapList } from './unwrapList';
import type { ID, ISODate, ISODateTime, PaginatedResponse } from '../types';

export type CanalDemanda = 'WHATSAPP' | 'EMAIL' | 'TELEFONE' | 'VISITA';
export type TipoDemanda = 'SATISFACAO' | 'INSATISFACAO' | 'PEDIDO_EXTRA' | 'DUVIDA';
export type SituacaoDemanda = 'ABERTA' | 'EM_ANDAMENTO' | 'AGUARDANDO_AREA' | 'CONCLUIDA';
export type AreaDemanda = 'PEDAGOGICO' | 'LOGISTICA' | 'GALPAO' | 'SUPORTE' | 'COMERCIAL' | 'FINANCEIRO' | 'DAT';
export type OrigemDemanda = 'RELACIONAMENTO' | 'COMERCIAL' | 'COORDENADOR' | 'GESTORA' | 'ESCUTA';

type Opcoes<V extends string> = ReadonlyArray<{ value: V; label: string }>;

/** Rótulos de tela, na ordem em que aparecem. */
export const CANAIS: Opcoes<CanalDemanda> = [
  { value: 'WHATSAPP', label: 'WhatsApp' },
  { value: 'EMAIL', label: 'E-mail' },
  { value: 'TELEFONE', label: 'Telefone' },
  { value: 'VISITA', label: 'Visita' },
];

export const TIPOS_DEMANDA: Opcoes<TipoDemanda> = [
  { value: 'SATISFACAO', label: 'Satisfação' },
  { value: 'INSATISFACAO', label: 'Insatisfação' },
  { value: 'PEDIDO_EXTRA', label: 'Pedido extra' },
  { value: 'DUVIDA', label: 'Dúvida' },
];

export const SITUACOES: Opcoes<SituacaoDemanda> = [
  { value: 'ABERTA', label: 'Aberta' },
  { value: 'EM_ANDAMENTO', label: 'Em andamento' },
  { value: 'AGUARDANDO_AREA', label: 'Aguardando outra área' },
  { value: 'CONCLUIDA', label: 'Concluída' },
];

export const AREAS: Opcoes<AreaDemanda> = [
  { value: 'PEDAGOGICO', label: 'Pedagógico' },
  { value: 'LOGISTICA', label: 'Logística' },
  { value: 'GALPAO', label: 'Galpão' },
  { value: 'SUPORTE', label: 'Suporte' },
  { value: 'COMERCIAL', label: 'Comercial' },
  { value: 'FINANCEIRO', label: 'Financeiro' },
  { value: 'DAT', label: 'DAT' },
];

export const ORIGENS: Opcoes<OrigemDemanda> = [
  { value: 'RELACIONAMENTO', label: 'Relacionamento' },
  { value: 'COMERCIAL', label: 'Comercial' },
  { value: 'COORDENADOR', label: 'Coordenador' },
  { value: 'GESTORA', label: 'Gestora' },
  { value: 'ESCUTA', label: 'Escuta' },
];

export function rotuloDe<V extends string>(opcoes: Opcoes<V>, valor: V): string {
  return opcoes.find((o) => o.value === valor)?.label ?? valor;
}

/** Limites do modelo (o servidor é quem recusa). */
export const DESCRICAO_MAX = 2000;
export const CONTATO_MAX = 120;
export const OBSERVACAO_MAX = 1000;
export const ENCAMINHAMENTO_MAX = 2000;
export const NOME_CATEGORIA_MAX = 80;

/** Campos que a pessoa preenche: criação e correção. `origem` e quem registrou são do servidor. */
export interface DemandaPayload {
  municipio: ID;
  colecao: ID | null;
  data_contato: ISODate;
  canal: CanalDemanda;
  tipo: TipoDemanda;
  categoria: ID;
  descricao: string;
  prazo: ISODate | null;
  areas: AreaDemanda[];
  contato_cargo: string;
  contato_nome: string;
  observacao_interna: string;
}

export interface Demanda extends Omit<DemandaPayload, 'categoria' | 'contato_nome' | 'observacao_interna'> {
  id: ID;
  /** "Município · UF". */
  municipio_rotulo: string;
  colecao_nome: string | null;
  categoria: ID | null;
  categoria_nome: string | null;
  situacao: SituacaoDemanda;
  origem: OrigemDemanda;
  /** Nome de quem registrou (nunca CPF ou login); "Usuário removido" se a conta saiu. */
  registrada_por: string;
  /** Só chega para quem escreve. */
  contato_nome?: string;
  observacao_interna?: string;
}

export interface Encaminhamento {
  id: ID;
  texto: string;
  autor: string;
  criado_em: ISODateTime;
}

export interface DemandaDetalhe extends Demanda {
  encaminhamentos: Encaminhamento[];
}

export interface ResumoDemandas {
  em_aberto: number;
  prazo_vencido: number;
  insatisfacoes_em_aberto: number;
  concluidas_30_dias: number;
}

export interface CategoriaDemanda {
  id: ID;
  nome: string;
  ativa: boolean;
  total_demandas?: number;
}

export interface DemandaFiltros {
  q?: string | undefined;
  categoria?: ID | undefined;
  tipo?: TipoDemanda | undefined;
  situacao?: SituacaoDemanda | undefined;
  colecao?: ID | undefined;
  /** AAAA-MM. */
  mes?: string | undefined;
  page?: number;
  page_size?: number;
}

const DEMANDAS = '/relacionamento/demandas/';
const CATEGORIAS = '/relacionamento/categorias/';

export async function listDemandas(filtros: DemandaFiltros = {}): Promise<PaginatedResponse<Demanda>> {
  return fetchAPI(buildUrl(DEMANDAS, filtros as QueryParams));
}

export async function getResumoDemandas(): Promise<ResumoDemandas> {
  return fetchAPI(`${DEMANDAS}resumo/`);
}

export async function getDemanda(id: ID): Promise<DemandaDetalhe> {
  return fetchAPI(`${DEMANDAS}${id}/`);
}

export async function criarDemanda(payload: DemandaPayload): Promise<Demanda> {
  return fetchAPI(DEMANDAS, { method: 'POST', body: JSON.stringify(payload) });
}

/** Correção (os campos da criação) ou só `{ situacao }`. */
export async function atualizarDemanda(
  id: ID,
  dados: DemandaPayload | { situacao: SituacaoDemanda },
): Promise<Demanda> {
  return fetchAPI(`${DEMANDAS}${id}/`, { method: 'PATCH', body: JSON.stringify(dados) });
}

export async function registrarEncaminhamento(id: ID, texto: string): Promise<unknown> {
  return fetchAPI(`${DEMANDAS}${id}/encaminhamentos/`, { method: 'POST', body: JSON.stringify({ texto }) });
}

export async function listCategorias(): Promise<CategoriaDemanda[]> {
  return unwrapList(await fetchAPI<CategoriaDemanda[] | PaginatedResponse<CategoriaDemanda>>(CATEGORIAS));
}

export async function criarCategoria(nome: string): Promise<CategoriaDemanda> {
  return fetchAPI(CATEGORIAS, { method: 'POST', body: JSON.stringify({ nome, ativa: true }) });
}

export async function atualizarCategoria(
  id: ID,
  dados: { nome: string } | { ativa: boolean },
): Promise<CategoriaDemanda> {
  return fetchAPI(`${CATEGORIAS}${id}/`, { method: 'PATCH', body: JSON.stringify(dados) });
}
