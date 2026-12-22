/**
 * API Client - Deslocamentos
 *
 * Consome `/api/deslocamentos/` (CRUD e `alvos/`) e `/api/options/formadores-do-setor/`.
 *
 * Issue #1453: a página chamava `fetch` cru, sem `X-CSRFToken` — toda mutação
 * dava 403 em produção (`SessionAuthentication` do DRF). `fetchAPI` injeta o
 * CSRF nos métodos mutantes, faz retry em 403 de CSRF e respeita `VITE_API_URL`.
 *
 * Backend: `DeslocamentoViewSet` (`apps/core/views_deslocamento.py`).
 * Escrita é owner-forced desde #1454/PR #1542: sem `usuario`, grava para quem está
 * logado; com `usuario` de outra pessoa, exige delegação (403 sem ela). Editar e
 * excluir seguem a mesma regra, e `pode_editar` de cada linha a antecipa.
 */

import { fetchAPI, buildUrl, type QueryParams } from './config';
import type { ID, PaginatedResponse } from '../types';

/**
 * Deslocamento como retornado pelo backend.
 *
 * Espelha `DeslocamentoSerializer` (`apps/core/serializers/workflow.py`).
 * `usuario_nome` é derivado (read-only). `pode_editar`: quem pede pode editar e excluir a linha
 * (dono ou quem delega para o dono; G07).
 */
export interface DeslocamentoRecord {
  id: ID;
  usuario: ID;
  usuario_nome: string;
  pode_editar: boolean;
  origem: string;
  destino: string;
  start_date: string; // ISO 8601 date
  end_date: string; // ISO 8601 date
  observacao?: string;
  /** Opcional; `null` em registro antigo ou importado (a planilha não tem a coluna). */
  meio_transporte: MeioTransporte | null;
}

/** Valores de `Deslocamento.MeioTransporte` (lista aprovada pelo dono, 11/11/2026). */
export type MeioTransporte = 'AVIAO' | 'ONIBUS' | 'CARRO_PROPRIO' | 'CARRO_EMPRESA' | 'UBER_TAXI' | 'OUTRO';

/**
 * Formador elegível para o select, já filtrado pela gerência do usuário logado.
 * Saída de `GET /api/options/formadores-do-setor/`.
 */
export interface FormadorOption {
  id: ID;
  first_name: string;
  last_name: string;
}

/**
 * Filtros de `GET /api/deslocamentos/`.
 *
 * O scope por gerência é aplicado no backend (`get_queryset`); estes filtros
 * apenas refinam dentro do que o usuário já pode ver.
 */
export interface DeslocamentoFilters {
  usuario_id?: ID;
  data_inicio?: string; // YYYY-MM-DD
  data_fim?: string; // YYYY-MM-DD
  origem?: string;
  destino?: string;
  page?: number;
}

/**
 * Payload de create/update. Sem `usuario`, o backend grava para quem está logado (#1454). Com
 * `usuario` de outra pessoa, exige delegação (`user_can_delegate_deslocamento`; P16 do PR 8).
 */
export interface DeslocamentoPayload {
  usuario?: ID;
  origem: string;
  destino: string;
  start_date: string; // YYYY-MM-DD
  end_date: string; // YYYY-MM-DD
  observacao?: string;
  meio_transporte?: MeioTransporte | null;
}

/**
 * Lista deslocamentos visíveis ao usuário (paginado, 50 por página).
 */
export async function listDeslocamentos(
  filters: DeslocamentoFilters = {},
  options: { signal?: AbortSignal | undefined } = {}
): Promise<PaginatedResponse<DeslocamentoRecord>> {
  const url = buildUrl('/deslocamentos/', filters as QueryParams);
  // exactOptional: só repassa `signal` se definido (FetchOptions.signal vem de
  // RequestInit e não aceita undefined EXPLÍCITO); evita spread de undefined.
  return await fetchAPI<PaginatedResponse<DeslocamentoRecord>>(
    url,
    options.signal !== undefined ? { signal: options.signal } : {},
  );
}

/**
 * Lista formadores do setor do usuário logado (para o select do formulário).
 */
export async function listFormadoresDoSetor(): Promise<FormadorOption[]> {
  return await fetchAPI<FormadorOption[]>('/options/formadores-do-setor/');
}

/**
 * Quem o usuário logado pode pôr no campo "Formador" ou "Coordenador" (além de si). Vazio = registra só o
 * próprio. Saída de `GET /api/deslocamentos/alvos/` (PR 8 das permissões, P16). Sem `papel` vêm os formadores
 * (o contrato de antes); `'coordenador'` pede os coordenadores (decisão do Projeto, 21/12/2026).
 */
export async function listAlvosDeslocamento(papel?: 'coordenador'): Promise<FormadorOption[]> {
  return await fetchAPI<FormadorOption[]>(buildUrl('/deslocamentos/alvos/', { papel }));
}

/**
 * Cria deslocamento. Sem `usuario`, o backend grava para quem está logado (#1454).
 */
export async function createDeslocamento(
  payload: DeslocamentoPayload
): Promise<DeslocamentoRecord> {
  return await fetchAPI<DeslocamentoRecord>('/deslocamentos/', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/**
 * Atualiza deslocamento existente.
 */
export async function updateDeslocamento(
  id: ID,
  payload: DeslocamentoPayload
): Promise<DeslocamentoRecord> {
  return await fetchAPI<DeslocamentoRecord>(`/deslocamentos/${id}/`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

/**
 * Remove deslocamento.
 */
export async function deleteDeslocamento(id: ID): Promise<void> {
  await fetchAPI<void>(`/deslocamentos/${id}/`, { method: 'DELETE' });
}
