/**
 * API Client for DAT Module endpoints
 *
 * Ref: v2/docs/SPEC_DAT_REGISTROS.md
 */

import { fetchAPI, fetchBlob, fetchWithErrorMapping, buildUrl, type QueryParams } from './config';
import { unwrapList } from './unwrapList';
import type { ID, PaginatedResponse, MunicipioOption, ProjetoOption } from '../types';

// ========== TYPE DEFINITIONS ==========

export interface DATRegistro {
  id: ID;
  municipio: ID;
  municipio_nome?: string;
  projeto_geral: ID;
  projeto_geral_nome?: string;
  projeto?: ID;
  projeto_nome?: string;
  uf: string;
  usa_avaliar: boolean;
  status_formar: string;
  created_at: string;
  updated_at: string;
}

export interface ProjetoGeralOption {
  id: ID;
  nome: string;
  usa_avaliar: boolean;
}

export interface GenericRecord {
  id: ID;
  [key: string]: unknown;
}

export interface GenericStats {
  [key: string]: number | Record<string, number>;
}

export interface FilterParams {
  search?: string;
  page?: number;
  ordering?: string;
  [key: string]: string | number | boolean | undefined;
}

// Reserva para a resposta sem mensagem do servidor (o `detail` do servidor vence).
const DAT_ERROR_MAP: Record<number, string> = {
  403: 'Você não tem permissão para esta ação.',
  404: 'Registro não encontrado.',
};

// ========== DAT REGISTROS ==========

export async function listDATRegistros(params: FilterParams = {}): Promise<PaginatedResponse<DATRegistro>> {
  return fetchWithErrorMapping(buildUrl('/dat/registros/', params as QueryParams), {}, DAT_ERROR_MAP);
}

export async function createDATRegistro(data: Partial<DATRegistro>): Promise<DATRegistro> {
  return fetchWithErrorMapping('/dat/registros/', {
    method: 'POST',
    body: JSON.stringify(data),
  }, DAT_ERROR_MAP);
}

export async function updateDATRegistro(id: ID, data: Partial<DATRegistro>): Promise<DATRegistro> {
  return fetchWithErrorMapping(`/dat/registros/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  }, DAT_ERROR_MAP);
}

export async function deleteDATRegistro(id: ID): Promise<void> {
  await fetchWithErrorMapping(`/dat/registros/${id}/`, { method: 'DELETE' }, DAT_ERROR_MAP);
}

export async function exportDATRegistros(params: FilterParams = {}): Promise<Blob> {
  return fetchBlob(buildUrl('/dat/registros/export/', params));
}

// ========== OPTIONS (for dropdowns) ==========

export async function getProjetosGeraisOptions(): Promise<ProjetoGeralOption[]> {
  return unwrapList(
    await fetchAPI<ProjetoGeralOption[] | PaginatedResponse<ProjetoGeralOption>>(
      buildUrl('/projetos-gerais/', { minimal: 'true' }),
    ),
  );
}

export async function getMunicipiosOptions(): Promise<MunicipioOption[]> {
  return unwrapList(
    await fetchAPI<MunicipioOption[] | PaginatedResponse<MunicipioOption>>('/options/municipios/'),
  );
}

export async function getProjetosOptions(opts?: { excludeKits?: boolean; comCompra?: boolean }): Promise<ProjetoOption[]> {
  // #1976: excludeKits=true traz as famílias e a série que já tem plano (Plano Anual); default traz tudo (Compras/DAT).
  // Regra da compra: comCompra=true esconde o projeto "em espera" (o servidor isenta quem é isento).
  const url = buildUrl('/options/projetos/', {
    exclude_kits: opts?.excludeKits ? 'true' : undefined,
    com_compra: opts?.comCompra ? 'true' : undefined,
  });
  return unwrapList(
    await fetchAPI<ProjetoOption[] | PaginatedResponse<ProjetoOption>>(url),
  );
}

// ========== AÇÕES (Ciclo de Vida de Projetos) ==========

export async function listAcoes(params: FilterParams = {}): Promise<PaginatedResponse<GenericRecord>> {
  return fetchWithErrorMapping(buildUrl('/dat/acoes-ciclo/', params as QueryParams), {}, DAT_ERROR_MAP);
}

export async function getAcao(id: ID): Promise<GenericRecord> {
  return fetchWithErrorMapping(`/dat/acoes-ciclo/${id}/`, {}, DAT_ERROR_MAP);
}

export async function createAcao(data: Record<string, unknown>): Promise<GenericRecord> {
  return fetchWithErrorMapping('/dat/acoes-ciclo/', {
    method: 'POST',
    body: JSON.stringify(data),
  }, DAT_ERROR_MAP);
}

export async function updateAcao(id: ID, data: Record<string, unknown>): Promise<GenericRecord> {
  return fetchWithErrorMapping(`/dat/acoes-ciclo/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  }, DAT_ERROR_MAP);
}

export async function deleteAcao(id: ID): Promise<void> {
  await fetchWithErrorMapping(`/dat/acoes-ciclo/${id}/`, { method: 'DELETE' }, DAT_ERROR_MAP);
}

export async function getAcoesStats(params: FilterParams = {}): Promise<GenericStats> {
  return fetchAPI(buildUrl('/dat/acoes-ciclo/stats/', params as QueryParams));
}

// ========== COMPRAS (Controle de Materiais) ==========

export async function listCompras(params: FilterParams = {}): Promise<PaginatedResponse<GenericRecord>> {
  return fetchWithErrorMapping(buildUrl('/dat/compras-materiais/', params as QueryParams), {}, DAT_ERROR_MAP);
}

export async function createCompra(data: Record<string, unknown>): Promise<GenericRecord> {
  return fetchWithErrorMapping('/dat/compras-materiais/', {
    method: 'POST',
    body: JSON.stringify(data),
  }, DAT_ERROR_MAP);
}

export async function updateCompra(id: ID, data: Record<string, unknown>): Promise<GenericRecord> {
  return fetchWithErrorMapping(`/dat/compras-materiais/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  }, DAT_ERROR_MAP);
}

export async function deleteCompra(id: ID): Promise<void> {
  await fetchWithErrorMapping(`/dat/compras-materiais/${id}/`, { method: 'DELETE' }, DAT_ERROR_MAP);
}

export type TipoCompraSugerido = 'primeira' | 'adicional_1' | 'adicional_2' | 'adicional_3';

/** Tipo de compra sugerido pelas compras anteriores da coleção (só ajuda: a pessoa pode trocar). */
export async function getSugestaoTipoCompra(params: {
  municipio: ID;
  projeto: ID;
  ano_uso: number;
  data_compra: string;
}): Promise<{ tipo_compra: TipoCompraSugerido }> {
  return fetchAPI(buildUrl('/dat/compras-materiais/sugestao-tipo/', params as unknown as QueryParams));
}

// Dashboard de Compras
export interface ComprasDashboardKpis {
  municipios_atendidos: number;
  total_municipios_referencia: number;
  cobertura_percentual: number;
  total_itens: number;
  total_entregue: number;
  total_disponivel: number;
  produtos_diferentes: number;
  /** Coleção = família (ProjetoGeral) do projeto da compra. */
  colecoes_diferentes: number;
}

export interface ComprasDashboardItem {
  [key: string]: string | number;
}

export interface ComprasDashboardData {
  kpis: ComprasDashboardKpis;
  por_colecao: ComprasDashboardItem[];
  top_produtos: ComprasDashboardItem[];
  top_municipios: ComprasDashboardItem[];
  top_frequencia: ComprasDashboardItem[];
  por_ano: ComprasDashboardItem[];
  por_tipo_compra: ComprasDashboardItem[];
}

export async function getComprasDashboard(params: FilterParams = {}): Promise<ComprasDashboardData> {
  return fetchAPI(buildUrl('/dat/compras-materiais/dashboard/', params as QueryParams));
}

export interface CompraPendenteItem {
  municipio_id: number;
  municipio: string;
  uf: string;
  projeto_id: number;
  projeto: string;
  total_itens: number;
  total_compras: number;
  ultima_compra: string | null;
}

export interface ComprasPendenciasResponse {
  total_com_compra: number;
  total_com_evento: number;
  total_pendentes: number;
  percentual_pendentes: number;
  pendentes: CompraPendenteItem[];
}

export async function getComprasPendencias(params: FilterParams = {}): Promise<ComprasPendenciasResponse> {
  return fetchAPI(buildUrl('/dat/compras-materiais/pendencias/', params as QueryParams));
}

export async function getComprasStats(params: FilterParams = {}): Promise<GenericStats> {
  return fetchAPI(buildUrl('/dat/compras-materiais/stats/', params as QueryParams));
}

// ========== CADASTROS (Workflow FORMAR/AVALIAR) ==========

export async function listCadastros(params: FilterParams = {}): Promise<PaginatedResponse<GenericRecord>> {
  return fetchWithErrorMapping(buildUrl('/dat/cadastros/', params as QueryParams), {}, DAT_ERROR_MAP);
}

export async function getCadastro(id: ID): Promise<GenericRecord> {
  return fetchWithErrorMapping(`/dat/cadastros/${id}/`, {}, DAT_ERROR_MAP);
}

export async function createCadastro(data: Record<string, unknown>): Promise<GenericRecord> {
  return fetchWithErrorMapping('/dat/cadastros/', {
    method: 'POST',
    body: JSON.stringify(data),
  }, DAT_ERROR_MAP);
}

export async function updateCadastro(id: ID, data: Record<string, unknown>): Promise<GenericRecord> {
  return fetchWithErrorMapping(`/dat/cadastros/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  }, DAT_ERROR_MAP);
}

export async function deleteCadastro(id: ID): Promise<void> {
  await fetchWithErrorMapping(`/dat/cadastros/${id}/`, { method: 'DELETE' }, DAT_ERROR_MAP);
}

export async function updateCadastroEtapa(id: ID, etapa: string, status: string): Promise<GenericRecord> {
  return fetchWithErrorMapping(`/dat/cadastros/${id}/etapa/`, {
    method: 'POST',
    body: JSON.stringify({ etapa, status }),
  }, DAT_ERROR_MAP);
}

/** Contrato de GET /dat/cadastros/stats/ (DATCadastroViewSet.stats). */
export interface CadastrosStats {
  total: number;
  por_plataforma: Partial<Record<'FORMAR' | 'AVALIAR', number>>;
  /** Cadastros com as 4 etapas FORMAR concluídas. */
  formar_completos: number;
  /** Cadastros com as 3 etapas AVALIAR concluídas. */
  avaliar_completos: number;
  por_projeto: Array<{ projeto_geral__nome: string | null; count: number }>;
}

export async function getCadastrosStats(params: FilterParams = {}): Promise<CadastrosStats> {
  return fetchAPI(buildUrl('/dat/cadastros/stats/', params as QueryParams));
}

// ========== COORDENADORES ==========

export async function listCoordenadoresDAT(params: FilterParams = {}): Promise<PaginatedResponse<GenericRecord>> {
  return fetchWithErrorMapping(buildUrl('/dat/coordenadores/', params as QueryParams), {}, DAT_ERROR_MAP);
}

export async function createCoordenadorDAT(data: Record<string, unknown>): Promise<GenericRecord> {
  return fetchWithErrorMapping('/dat/coordenadores/', {
    method: 'POST',
    body: JSON.stringify(data),
  }, DAT_ERROR_MAP);
}

export async function getCoordenadorDAT(id: ID): Promise<GenericRecord> {
  return fetchWithErrorMapping(`/dat/coordenadores/${id}/`, {}, DAT_ERROR_MAP);
}

export async function updateCoordenadorDAT(id: ID, data: Record<string, unknown>): Promise<GenericRecord> {
  return fetchWithErrorMapping(`/dat/coordenadores/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  }, DAT_ERROR_MAP);
}

export async function deleteCoordenadorDAT(id: ID): Promise<void> {
  await fetchWithErrorMapping(`/dat/coordenadores/${id}/`, { method: 'DELETE' }, DAT_ERROR_MAP);
}

export async function getCoordenadorAlocacoes(id: ID): Promise<GenericRecord[]> {
  const data = await fetchAPI<{ acoes?: GenericRecord[]; total_acoes: number }>(
    `/dat/coordenadores/${id}/alocacoes/`,
  );
  return data.acoes ?? [];
}

// ========== COORDENADORES OPTIONS ==========

export async function getCoordenadoresOptions(): Promise<GenericRecord[]> {
  return unwrapList(
    await fetchAPI<GenericRecord[] | PaginatedResponse<GenericRecord>>('/options/coordenadores/'),
  );
}

export async function getAreasOptions(): Promise<GenericRecord[]> {
  return unwrapList(
    await fetchAPI<GenericRecord[] | PaginatedResponse<GenericRecord>>('/options/areas/'),
  );
}

export async function getProdutosOptions(): Promise<GenericRecord[]> {
  return unwrapList(
    await fetchAPI<GenericRecord[] | PaginatedResponse<GenericRecord>>('/options/produtos/'),
  );
}

// ========== PLANO FORMAÇÕES ==========

export async function listPlanoFormacoes(params: FilterParams = {}): Promise<PaginatedResponse<GenericRecord>> {
  return fetchWithErrorMapping(buildUrl('/dat/plano-formacoes/', params as QueryParams), {}, DAT_ERROR_MAP);
}

export async function createPlanoFormacoes(data: Record<string, unknown>): Promise<GenericRecord> {
  return fetchWithErrorMapping('/dat/plano-formacoes/', {
    method: 'POST',
    body: JSON.stringify(data),
  }, DAT_ERROR_MAP);
}

export async function updatePlanoFormacoes(id: ID, data: Record<string, unknown>): Promise<GenericRecord> {
  return fetchWithErrorMapping(`/dat/plano-formacoes/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  }, DAT_ERROR_MAP);
}

export async function deletePlanoFormacoes(id: ID): Promise<void> {
  await fetchWithErrorMapping(`/dat/plano-formacoes/${id}/`, { method: 'DELETE' }, DAT_ERROR_MAP);
}

export async function getPlanoFormacoesStats(params: FilterParams = {}): Promise<GenericStats> {
  return fetchAPI(buildUrl('/dat/plano-formacoes/stats/', params as QueryParams));
}

export async function getPlanoFormacoesCalendario(params: FilterParams = {}): Promise<GenericRecord[]> {
  return fetchAPI(buildUrl('/dat/plano-formacoes/calendario/', params as QueryParams));
}

export async function getPlanoFormacoesResumoProjeto(params: FilterParams = {}): Promise<GenericRecord[]> {
  return fetchAPI(buildUrl('/dat/plano-formacoes/resumo-projeto/', params as QueryParams));
}

export async function updateFormacaoInline(planoId: ID, numero: number, data: Record<string, unknown>): Promise<GenericRecord> {
  return fetchWithErrorMapping(`/dat/plano-formacoes/${planoId}/formacao/${numero}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  }, DAT_ERROR_MAP);
}

export async function updateAcompanhamentoInline(planoId: ID, tipo: 'primeiro' | 'segundo', data: Record<string, unknown>): Promise<GenericRecord> {
  return fetchWithErrorMapping(`/dat/plano-formacoes/${planoId}/acompanhamento/${tipo}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  }, DAT_ERROR_MAP);
}

export async function updateProvaInline(planoId: ID, numero: number, data: Record<string, unknown>): Promise<GenericRecord> {
  return fetchWithErrorMapping(`/dat/plano-formacoes/${planoId}/prova/${numero}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  }, DAT_ERROR_MAP);
}
