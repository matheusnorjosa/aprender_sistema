/**
 * API Client - Availability Blocks
 *
 * Consome endpoints do backend AS v2 para gerenciar bloqueios de disponibilidade.
 */

import { fetchAPI, buildUrl, type QueryParams } from './config';
import { syncChannel } from '../services/syncChannel';
import type {
  ID,
  CurrentUser,
  AvailabilityBlock,
  AvailabilityBlockPayload,
  AvailabilityCheckManyRequest,
  AvailabilityCheckManyResponse,
  MonthlyGridResponse,
  Gerencia,
  UsuarioOption,
} from '../types';
import { assertCurrentUserPayload } from '../types';

/**
 * Block filter parameters
 */
export interface BlockFilters {
  owner?: string;
  [key: string]: string | undefined;
}

/**
 * Monthly availability parameters
 */
export interface MonthlyAvailabilityParams {
  year: number;
  month: number;
  role?: 'FORMADOR' | 'COORDENADOR' | undefined;
  sector?: string | undefined;
  q?: string | undefined;
  gerencia_id?: number | null | undefined;
}

/**
 * Busca informações do usuário atual.
 */
export async function getMe(): Promise<CurrentUser> {
  const payload = await fetchAPI<unknown>('/me/');
  return assertCurrentUserPayload(payload);
}

/**
 * Lista bloqueios de disponibilidade.
 *
 * @param params - Parâmetros de filtro
 */
export async function getBlocks(params: BlockFilters = { owner: 'me' }): Promise<AvailabilityBlock[]> {
  const url = buildUrl('/availability-blocks/', params);
  const data = await fetchAPI<{ results?: AvailabilityBlock[] } | AvailabilityBlock[]>(url);

  // DRF retorna { results: [...], count: N } quando paginado
  return (data as { results: AvailabilityBlock[] }).results || (data as AvailabilityBlock[]);
}

/** Papéis que o bloqueio em nome de outra pessoa aceita: um campo da tela para cada (decisão de 21/12/2026). */
export type PapelAlvoBloqueio = 'FORMADOR' | 'COORDENADOR';

/**
 * Quem o usuário logado pode bloquear nos campos "Formador" e "Coordenador" (além de si), do papel pedido.
 * Vazio = só a própria agenda. Saída de `GET /api/availability-blocks/alvos/?papel=` (decisões de 17/12 e 21/12/2026).
 */
export async function listAlvosBloqueio(papel: PapelAlvoBloqueio = 'FORMADOR'): Promise<UsuarioOption[]> {
  return await fetchAPI<UsuarioOption[]>(`/availability-blocks/alvos/?papel=${papel}`);
}

/**
 * Cria novo bloqueio de disponibilidade.
 *
 * @param data - Dados do bloqueio
 */
export async function createBlock(data: AvailabilityBlockPayload): Promise<AvailabilityBlock> {
  const result = await fetchAPI<AvailabilityBlock>('/availability-blocks/', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  syncChannel.publish('availability', { action: 'block_created' });
  return result;
}

/**
 * Remove bloqueio de disponibilidade.
 *
 * @param id - ID do bloqueio
 */
export async function deleteBlock(id: ID): Promise<void> {
  await fetchAPI(`/availability-blocks/${id}/`, {
    method: 'DELETE',
  });
  syncChannel.publish('availability', { action: 'block_deleted' });
}

/**
 * Checa disponibilidade de vários usuários de uma vez (#1452).
 *
 * Usado pelo wizard de nova solicitação para avisar cedo quando um participante
 * (formador/coordenador) já está alocado. Uma chamada em vez de N, para não estourar
 * o throttle `availability_check`. Aceita `signal` para cancelar respostas obsoletas.
 *
 * @param params - usuarios_ids + intervalo + município
 * @param options - opções do fetch (ex.: `signal` de um AbortController)
 */
export async function checkAvailabilityMany(
  params: AvailabilityCheckManyRequest,
  options: { signal?: AbortSignal } = {}
): Promise<AvailabilityCheckManyResponse> {
  return await fetchAPI('/availability/check-many/', {
    ...options,
    method: 'POST',
    body: JSON.stringify(params),
  });
}

/**
 * Busca grade mensal de disponibilidade.
 *
 * @param params - Parâmetros da consulta
 */
export async function getMonthlyAvailability(params: MonthlyAvailabilityParams): Promise<MonthlyGridResponse> {
  const url = buildUrl('/availability/monthly/', params as unknown as QueryParams);
  return await fetchAPI(url);
}

/**
 * Busca lista de gerências. `{ ativo: true }` traz só as ativas (listas de escolha);
 * sem filtro traz todas (a tela de Gerências precisa das inativas para reativar).
 */
export async function getGerencias(params: { ativo?: boolean } = {}): Promise<Gerencia[]> {
  const data = await fetchAPI<{ results?: Gerencia[] } | Gerencia[]>(
    buildUrl('/gerencias/', params),
  );
  // DRF retorna { results: [...], count: N } quando paginado
  return (data as { results: Gerencia[] }).results || (data as Gerencia[]);
}
