/**
 * API Client for Admin DAT endpoints
 *
 * GAP-001/002 resolved: Endpoints reactivated/created in Phase 1 Iteration 2
 */

import { fetchAPI, fetchWithErrorMapping, buildUrl, type QueryParams } from './config';
import { syncChannel } from '../services/syncChannel';
import type { ID, PaginatedResponse, Municipio, Projeto, Group } from '../types';

/**
 * Admin user data
 */
export interface AdminUser {
  id: ID;
  username: string;
  email: string;
  first_name: string;
  last_name: string;
  cpf?: string;
  cpf_masked?: string;
  telefone?: string;
  cargo?: string;
  is_active: boolean;
  is_staff: boolean;
  is_superuser: boolean;
  groups: string[];
  group_ids_display?: ID[];
  // Lotação vigente (EquipeGerencia) para hidratar o form no EDIT. null se não há vínculo.
  gerencia_atual?: { gerencia_id: number; rotulo: string; nome_setor: string; setor_canonico: string; papel: string } | null;
  // Tem vínculo vigente de papel EQUIPE ("Equipe administrativa").
  equipe_administrativa?: boolean;
  date_joined: string;
  last_login: string | null;
}

/**
 * User create/update payload
 */
export interface UserPayload {
  username?: string;
  email?: string;
  password?: string;
  first_name?: string;
  last_name?: string;
  cpf?: string;
  telefone?: string;
  cargo?: string;
  is_active?: boolean;
  is_staff?: boolean;
  is_superuser?: boolean;
  group_ids?: ID[];
  // Gerência (Lotação): backend cria/sincroniza o vínculo EquipeGerencia e auto-atribui
  // o grupo de setor. null = não altera o vínculo existente.
  gerencia_id?: ID | null;
  // Papel EQUIPE ("Equipe administrativa") na gerência; ausente = não altera.
  equipe_administrativa?: boolean;
}

/**
 * Group member sync payload
 */
export interface SyncGroupMembersPayload {
  user_ids: ID[];
}

/**
 * Group member sync response
 */
export interface SyncGroupMembersResponse {
  group_id: ID;
  members_count: number;
  member_ids: ID[];
  added: number;
  removed: number;
}

/**
 * Group create/update payload
 */
export interface GroupPayload {
  name: string;
  group_type_input?: 'setor' | 'funcao' | null;
  // Sem `permissao_funcional_ids`: as permissões do grupo mudam só por PR (D4, ADR-020).
}

/**
 * Functional permission representation
 */
export interface PermissaoFuncional {
  id: ID;
  codename: string;
  label: string;
  description: string;
  category: string;
  is_system: boolean;
  groups?: Array<{ id: ID; name: string }>;
}

/**
 * RBAC meta payload
 */
export interface RBACMetaPayload {
  setor_groups: string[];
  funcao_groups: string[];
  categories: string[];
  // #1914: vocabulário canônico de setor-de-produto (Gerencia.setor_canonico / Projeto.setor),
  // DISTINTO dos setor_groups (13 grupos RBAC). Alimenta o Select FECHADO das telas de conferência.
  setores_produto: string[];
}

/**
 * Municipality create/update payload
 */
export interface MunicipioPayload {
  nome?: string;
  uf?: string;
  ibge_code?: string;
  ativo?: boolean;
}

/**
 * Municipio autocomplete item used by Admin DAT assisted form
 */
export interface MunicipioAutocompleteItem {
  nome: string;
  uf: string;
  ibge_code: string | null;
  source: 'referencia' | 'cadastro';
  confidence: 'high' | 'low';
}

/**
 * Municipio autocomplete query params
 */
export interface MunicipioAutocompleteParams {
  q: string;
  uf?: string;
  limit?: number;
}

/**
 * Project create/update payload
 */
export interface ProjetoPayload {
  nome?: string;
  codigo?: string;
  fluxo?: 'SUPER' | 'NAO_SUPER';
  ativo?: boolean;
  // Setor canônico do projeto (raw, gravável) — conferência #1914. setor_efetivo (derivado) é read-only.
  setor?: string;
  // Gerência do projeto (id). Regra do dono (30/09): fluxo SUPER só na gerência Superintendência.
  gerencia?: ID | undefined;
  // Série/variante: fora da Nova Solicitação e do Plano Anual (Projeto.eh_serie).
  eh_serie?: boolean;
  // Regra da compra: nome geral aceita compra de qualquer projeto da mesma gerência (Projeto.eh_nome_geral).
  eh_nome_geral?: boolean;
}

/**
 * Query parameters for list endpoints
 */
export interface ListParams {
  search?: string;
  is_active?: boolean;
  ativo?: boolean;
  uf?: string | undefined;
  /** Produtos: filtro por projeto (filterset do ProdutoViewSet). */
  projeto?: ID | undefined;
  ordering?: string;
  page?: number;
  page_size?: number;
}

// Common error mapping for admin endpoints
const ADMIN_ERROR_MAP: Record<number, string> = {
  403: 'Você não tem permissão para realizar esta ação.',
  404: 'Recurso não encontrado.',
};

// ========== USUARIOS ==========

export async function listUsers(params: ListParams = {}): Promise<PaginatedResponse<AdminUser>> {
  return fetchWithErrorMapping(buildUrl('/usuarios-admin/', params as QueryParams), {}, ADMIN_ERROR_MAP);
}

/** O que a pessoa vê no menu: as policies dela, pela mesma regra de `/me/policies/`. */
export async function getUserPolicies(id: ID): Promise<string[]> {
  return fetchWithErrorMapping<string[]>(`/usuarios-admin/${id}/policies/`, {}, ADMIN_ERROR_MAP);
}

export async function createUser(data: UserPayload): Promise<AdminUser> {
  const result = await fetchWithErrorMapping<AdminUser>(
    '/usuarios-admin/',
    { method: 'POST', body: JSON.stringify(data) },
    ADMIN_ERROR_MAP,
  );
  syncChannel.publish('usuarios', { action: 'created' });
  return result;
}

export async function updateUser(id: ID, data: UserPayload): Promise<AdminUser> {
  const result = await fetchWithErrorMapping<AdminUser>(
    `/usuarios-admin/${id}/`,
    { method: 'PATCH', body: JSON.stringify(data) },
    ADMIN_ERROR_MAP,
  );
  syncChannel.publish('usuarios', { action: 'updated' });
  return result;
}

export async function deleteUser(id: ID): Promise<void> {
  await fetchWithErrorMapping(`/usuarios-admin/${id}/`, { method: 'DELETE' }, ADMIN_ERROR_MAP);
  syncChannel.publish('usuarios', { action: 'deleted' });
}

/**
 * Redefine a senha de OUTRO usuário (ação de admin/DAT). PATCH parcial só com
 * `password` — o backend faz o hash e audita como `RESET_PASSWORD` (#1672).
 * A senha nunca é retornada nem logada. Endpoint compartilhado com updateUser.
 */
export async function resetUserPassword(id: ID, password: string): Promise<void> {
  await fetchWithErrorMapping(
    `/usuarios-admin/${id}/`,
    { method: 'PATCH', body: JSON.stringify({ password }) },
    ADMIN_ERROR_MAP,
  );
  syncChannel.publish('usuarios', { action: 'updated' });
}

// ========== GRUPOS ==========

export async function listGroups(params: ListParams = {}): Promise<PaginatedResponse<Group>> {
  return fetchWithErrorMapping(buildUrl('/grupos/', params as QueryParams), {}, ADMIN_ERROR_MAP);
}

export async function getGroup(id: ID): Promise<Group> {
  return fetchWithErrorMapping(`/grupos/${id}/`, {}, ADMIN_ERROR_MAP);
}

export async function createGroup(data: GroupPayload): Promise<Group> {
  const result = await fetchWithErrorMapping<Group>(
    '/grupos/',
    { method: 'POST', body: JSON.stringify(data) },
    ADMIN_ERROR_MAP,
  );
  syncChannel.publish('grupos', { action: 'created' });
  return result;
}

export async function updateGroup(
  id: ID,
  data: GroupPayload,
  options: { confirmReserved?: boolean } = {},
): Promise<Group> {
  const url = options.confirmReserved ? `/grupos/${id}/?confirm_reserved=true` : `/grupos/${id}/`;
  const result = await fetchWithErrorMapping<Group>(
    url,
    { method: 'PATCH', body: JSON.stringify(data) },
    ADMIN_ERROR_MAP,
  );
  syncChannel.publish('grupos', { action: 'updated' });
  return result;
}

export async function deleteGroup(id: ID, options: { confirmReserved?: boolean } = {}): Promise<void> {
  const url = options.confirmReserved ? `/grupos/${id}/?confirm_reserved=true` : `/grupos/${id}/`;
  await fetchWithErrorMapping(url, { method: 'DELETE' }, ADMIN_ERROR_MAP);
  syncChannel.publish('grupos', { action: 'deleted' });
}

export async function syncGroupMembers(
  groupId: ID,
  data: SyncGroupMembersPayload,
): Promise<SyncGroupMembersResponse> {
  return fetchWithErrorMapping(`/grupos/${groupId}/sync-members/`, {
    method: 'POST',
    body: JSON.stringify(data),
  }, ADMIN_ERROR_MAP);
}

export async function listPermissoesFuncionais(
  params: { category?: string; search?: string; ordering?: string; page_size?: number } = {},
): Promise<PaginatedResponse<PermissaoFuncional>> {
  return fetchAPI(buildUrl('/permissoes-funcionais/', params as QueryParams));
}

export async function getRBACMeta(): Promise<RBACMetaPayload> {
  return fetchAPI('/rbac/meta/');
}

// ========== MUNICIPIOS ==========

export async function listMunicipios(params: ListParams = {}): Promise<PaginatedResponse<Municipio>> {
  return fetchWithErrorMapping(buildUrl('/municipios/', params as QueryParams), {}, ADMIN_ERROR_MAP);
}

export async function createMunicipio(data: MunicipioPayload): Promise<Municipio> {
  return fetchWithErrorMapping('/municipios/', {
    method: 'POST',
    body: JSON.stringify(data),
  }, ADMIN_ERROR_MAP);
}

export async function updateMunicipio(id: ID, data: MunicipioPayload): Promise<Municipio> {
  return fetchWithErrorMapping(`/municipios/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  }, ADMIN_ERROR_MAP);
}

export async function deleteMunicipio(id: ID): Promise<void> {
  await fetchWithErrorMapping(`/municipios/${id}/`, { method: 'DELETE' }, ADMIN_ERROR_MAP);
}

export async function autocompleteMunicipiosAdmin(
  params: MunicipioAutocompleteParams,
): Promise<MunicipioAutocompleteItem[]> {
  const response = await fetchAPI<{ results: MunicipioAutocompleteItem[] }>(
    buildUrl('/municipios/autocomplete/', params as unknown as QueryParams),
  );
  return response.results || [];
}

// ========== PROJETOS ==========

export async function listProjetos(params: ListParams = {}): Promise<PaginatedResponse<Projeto>> {
  return fetchWithErrorMapping(buildUrl('/projetos/', params as QueryParams), {}, ADMIN_ERROR_MAP);
}

export async function createProjeto(data: ProjetoPayload): Promise<Projeto> {
  return fetchWithErrorMapping('/projetos/', {
    method: 'POST',
    body: JSON.stringify(data),
  }, ADMIN_ERROR_MAP);
}

export async function updateProjeto(id: ID, data: ProjetoPayload): Promise<Projeto> {
  return fetchWithErrorMapping(`/projetos/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  }, ADMIN_ERROR_MAP);
}

export async function deleteProjeto(id: ID): Promise<void> {
  await fetchWithErrorMapping(`/projetos/${id}/`, { method: 'DELETE' }, ADMIN_ERROR_MAP);
}

// ========== GERENCIAS ==========

export interface GerenciaRecord {
  id: ID;
  /** Código interno (chave técnica); não exibir como nome do setor. */
  nome: string;
  /** Rótulo nas planilhas (chave do import). */
  nome_setor: string;
  /** Nome de tela escolhido pelo admin; vazio = usa nome_setor. */
  nome_exibicao: string;
  /** Read-only: nome que a tela mostra (nome_exibicao || nome_setor). */
  rotulo: string;
  setor_canonico: string;
  // Confiança do de-para v15 que atribuiu setor_canonico (RELAY 50) — read-only, só-import. Fora
  // da tela desde o C2b (vazia nas 21 gerências de produção, decisão do dono 01/10).
  setor_canonico_confianca: string;
  gerente: ID | null;
  gerente_nome: string;
  ativo: boolean;
  descricao: string;
  /** False = a Nova Solicitação não pergunta se a pessoa pretende avaliar o formador (05/10/2026). */
  pergunta_avaliar_formador?: boolean;
  /** Read-only: lotar nela é só do superusuário (DAT, Controle, Diretoria; 17/10/2026). */
  lotacao_reservada?: boolean;
  projetos_count: number;
  created_at: string;
  updated_at: string;
}

export interface GerenciaPayload {
  nome?: string;
  nome_setor?: string;
  nome_exibicao?: string;
  setor_canonico?: string;
  gerente?: ID | null;
  ativo?: boolean;
  descricao?: string;
  pergunta_avaliar_formador?: boolean;
}

export async function listGerencias(params: ListParams = {}): Promise<PaginatedResponse<GerenciaRecord>> {
  return fetchWithErrorMapping(buildUrl('/gerencias/', params as QueryParams), {}, ADMIN_ERROR_MAP);
}

export async function createGerencia(data: GerenciaPayload): Promise<GerenciaRecord> {
  return fetchWithErrorMapping('/gerencias/', {
    method: 'POST',
    body: JSON.stringify(data),
  }, ADMIN_ERROR_MAP);
}

export async function updateGerencia(id: ID, data: GerenciaPayload): Promise<GerenciaRecord> {
  return fetchWithErrorMapping(`/gerencias/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  }, ADMIN_ERROR_MAP);
}

export async function deleteGerencia(id: ID): Promise<void> {
  await fetchWithErrorMapping(`/gerencias/${id}/`, { method: 'DELETE' }, ADMIN_ERROR_MAP);
}

// ========== FUNÇÕES DO SETOR (LIB-64 PR 2 e 3) ==========

/** Uma permissão com o nome que a tela mostra. */
export interface CapacidadeRotulada {
  codename: string;
  label: string;
}

/** Uma função da gerência: nome, tipo (papel do vínculo) e as permissões que dá. */
export interface FuncaoDoSetor {
  id: ID;
  nome: string;
  papel_base: 'GERENTE' | 'COORDENADOR' | 'APOIO' | 'FORMADOR' | 'EQUIPE';
  padrao: boolean;
  ativa: boolean;
  ordem: number;
  capacidades: CapacidadeRotulada[];
  /** Só para o superusuário: codename → por que a tela não muda essa caixa nesta função. */
  travas?: Record<string, string>;
}

export interface FuncoesDoSetorResposta {
  gerencia: { id: ID; nome: string; rotulo: string; ativo: boolean };
  /** Número da última versão registrada das funções (null: nenhuma). */
  versao: number | null;
  itens: FuncaoDoSetor[];
  /** Mensagem quando a edição está congelada (carga da virada); null fora da janela. */
  congelada?: string | null;
  /** Só para o superusuário: as permissões que a tela oferece. */
  capacidades_disponiveis?: (CapacidadeRotulada & { mexe_na_agenda: boolean })[];
}

export async function getFuncoesDoSetor(gerenciaId: ID): Promise<FuncoesDoSetorResposta> {
  return fetchWithErrorMapping(`/setores/${gerenciaId}/funcoes/`, {}, ADMIN_ERROR_MAP);
}

/** O que a edição pede: as permissões de cada função, ou voltar para uma versão. */
export type EdicaoDasFuncoes = { itens: { id: ID; capacidades: string[] }[] } | { restaura_versao: number };

/** Quem ganha e quem perde (o nome só vem para o superusuário, na tela). */
export interface PreviaDasFuncoes {
  hash: string;
  mudancas: { funcao_id: ID; nome: string; ganha: string[]; perde: string[] }[];
  pessoas: { uid: string; nome: string; superusuario: boolean; ganha: CapacidadeRotulada[]; perde: CapacidadeRotulada[] }[];
  avisos: string[];
  autoalteracao: boolean;
}

export interface VersaoDasFuncoes {
  numero: number;
  criada_em: string;
  autor: string | null;
  motivo: string;
  origem: string;
  origem_label: string;
  restaura_versao: number | null;
}

/** Prévia: não grava nada (só o superusuário). */
export async function previaDasFuncoes(gerenciaId: ID, corpo: EdicaoDasFuncoes): Promise<PreviaDasFuncoes> {
  return fetchWithErrorMapping(
    `/setores/${gerenciaId}/funcoes/previa/`,
    { method: 'POST', body: JSON.stringify(corpo) },
    ADMIN_ERROR_MAP,
  );
}

/** Salvar (ou voltar para uma versão): 409 se outra pessoa salvou, se a prévia mudou ou se está congelada. */
export async function salvarFuncoesDoSetor(
  gerenciaId: ID,
  corpo: EdicaoDasFuncoes & { versao_esperada: number | null; motivo: string; hash_previa: string },
): Promise<PreviaDasFuncoes & { versao: number }> {
  return fetchWithErrorMapping(
    `/setores/${gerenciaId}/funcoes/`,
    { method: 'PUT', body: JSON.stringify(corpo) },
    ADMIN_ERROR_MAP,
  );
}

export async function historicoDasFuncoes(gerenciaId: ID): Promise<VersaoDasFuncoes[]> {
  return fetchWithErrorMapping(`/setores/${gerenciaId}/funcoes/historico/`, {}, ADMIN_ERROR_MAP);
}

// ========== PRODUTOS ==========

export interface ProdutoRecord {
  id: ID;
  codigo: string;
  nome: string;
  descricao: string;
  projeto: ID;
  projeto_nome: string;
  ativo: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProdutoPayload {
  codigo?: string;
  nome?: string;
  descricao?: string;
  projeto?: ID;
  ativo?: boolean;
}

export async function listProdutos(params: ListParams = {}): Promise<PaginatedResponse<ProdutoRecord>> {
  return fetchWithErrorMapping(buildUrl('/produtos/', params as QueryParams), {}, ADMIN_ERROR_MAP);
}

export async function createProduto(data: ProdutoPayload): Promise<ProdutoRecord> {
  return fetchWithErrorMapping('/produtos/', {
    method: 'POST',
    body: JSON.stringify(data),
  }, ADMIN_ERROR_MAP);
}

export async function updateProduto(id: ID, data: ProdutoPayload): Promise<ProdutoRecord> {
  return fetchWithErrorMapping(`/produtos/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  }, ADMIN_ERROR_MAP);
}

export async function deleteProduto(id: ID): Promise<void> {
  await fetchWithErrorMapping(`/produtos/${id}/`, { method: 'DELETE' }, ADMIN_ERROR_MAP);
}

// ========== PROJETOS GERAIS ==========

export interface ProjetoGeralRecord {
  id: ID;
  nome: string;
  usa_avaliar: boolean;
  tipo_calculo_codigos: 'por_aluno' | 'por_professor' | 'nao_aplicavel';
  divisor_aluno: number;
  // DecimalField no backend → serializado como string ("1.10").
  multiplicador_professor: string;
  ativo: boolean;
  descricao: string;
  // Entre colchetes no título do evento no Google; vazio = nome da coleção em maiúsculas.
  nome_na_agenda: string;
  projetos_count: number;
  created_at: string;
  updated_at: string;
}

export interface ProjetoGeralPayload {
  nome?: string;
  usa_avaliar?: boolean;
  tipo_calculo_codigos?: 'por_aluno' | 'por_professor' | 'nao_aplicavel';
  divisor_aluno?: number;
  multiplicador_professor?: string;
  ativo?: boolean;
  descricao?: string;
  nome_na_agenda?: string;
}

export async function listProjetosGerais(params: ListParams = {}): Promise<PaginatedResponse<ProjetoGeralRecord>> {
  return fetchWithErrorMapping(buildUrl('/projetos-gerais/', params as QueryParams), {}, ADMIN_ERROR_MAP);
}

export async function createProjetoGeral(data: ProjetoGeralPayload): Promise<ProjetoGeralRecord> {
  return fetchWithErrorMapping('/projetos-gerais/', {
    method: 'POST',
    body: JSON.stringify(data),
  }, ADMIN_ERROR_MAP);
}

export async function updateProjetoGeral(id: ID, data: ProjetoGeralPayload): Promise<ProjetoGeralRecord> {
  return fetchWithErrorMapping(`/projetos-gerais/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  }, ADMIN_ERROR_MAP);
}

export async function deleteProjetoGeral(id: ID): Promise<void> {
  await fetchWithErrorMapping(`/projetos-gerais/${id}/`, { method: 'DELETE' }, ADMIN_ERROR_MAP);
}
