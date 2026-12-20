/**
 * API Client - Solicitações
 *
 * Consome endpoints do backend AS v2 para gerenciar solicitações de eventos.
 */

import { fetchAPI, buildUrl, type QueryParams } from './config';
import { syncChannel } from '../services/syncChannel';
import logger from '../utils/logger';
import type {
  AlertaDeChoque,
  BlockedParticipant,
  ID,
  PaginatedResponse,
  Solicitacao,
  SolicitacaoPayload,
  SolicitacaoFilters,
  BatchOperationResult,
  PublishResult,
} from '../types';

// Mapeamento de aliases de status (inglês → português)
// Mantido para compatibilidade com código legado
const STATUS_MAP: Record<string, string> = {
  pending: 'pendente',
  approved: 'aprovado',
  rejected: 'reprovado',
};

/** `confirmar_alertas` (os choques de horário confirmados, RD-01) só vai quando há o que confirmar. */
const comConfirmacao = (chaves: string[]): { confirmar_alertas?: string[] } =>
  chaves.length > 0 ? { confirmar_alertas: chaves } : {};

/**
 * Publish options for GCal
 */
export interface PublishOptions {
  dry_run?: boolean;
  apply_blocked?: boolean;
}

/**
 * GCal preview payload
 */
export interface GCalPreviewPayload {
  summary: string;
  description: string;
  start: { dateTime: string; timeZone: string };
  end: { dateTime: string; timeZone: string };
  attendees: Array<{ email: string }>;
}

/**
 * Lista solicitações de eventos com filtros.
 *
 * @param filters - Parâmetros de filtro
 */
export async function listSolicitacoes(filters: SolicitacaoFilters = {}): Promise<PaginatedResponse<Solicitacao>> {
  // Mapear status aliases (inglês→português) se necessário
  const normalizedFilters = { ...filters } as Record<string, unknown>;

  if (normalizedFilters['status']) {
    normalizedFilters['status'] = STATUS_MAP[normalizedFilters['status'] as string] ?? normalizedFilters['status'];
  }

  const url = buildUrl('/solicitacoes/', normalizedFilters as QueryParams);
  return await fetchAPI(url);
}

/** Um evento criado pelo lote: `indice` é a posição no envio (a partir de 0). */
export interface EventoCriadoNoLote {
  indice: number;
  id: ID;
  status: string;
}

/**
 * Um evento com problema no 400 `lote_invalido` (`errors.itens[]`). `indice` conta do 0, na ordem
 * enviada. Erro de campo vem em `errors` (as chaves do POST de 1 evento); conflito de agenda
 * (`availability_conflict`) traz `blocked_participants` NO TOPO do item, como no batch-approve (no
 * POST de 1 evento ele vinha dentro de `errors`).
 */
export interface ErroDoEventoNoLote {
  indice: number;
  code: string;
  detail: string;
  errors?: Record<string, unknown>;
  blocked_participants?: BlockedParticipant[];
  /** `code: 'alertas_a_confirmar'`: os choques de horário a confirmar (RD-01). */
  alertas?: AlertaDeChoque[];
}

/**
 * Cria vários eventos de uma vez (`POST /solicitacoes/lote/`, 1 a 10). Tudo ou nada: com qualquer
 * evento com problema, o servidor não cria nenhum e responde 400 `lote_invalido` com
 * `errors.itens` ({@link ErroDoEventoNoLote}). A Nova Solicitação usa só este caminho, inclusive
 * com 1 evento.
 *
 * @param eventos - Payload de cada evento, o mesmo do POST de 1 evento
 * @param confirmarAlertas - Chaves dos choques de horário que a pessoa confirmou (RD-01)
 */
export async function createSolicitacoesEmLote(
  eventos: SolicitacaoPayload[],
  confirmarAlertas: string[] = [],
): Promise<{ eventos: EventoCriadoNoLote[] }> {
  const result = await fetchAPI<{ eventos: EventoCriadoNoLote[] }>('/solicitacoes/lote/', {
    method: 'POST',
    body: JSON.stringify({ eventos, ...comConfirmacao(confirmarAlertas) }),
  });
  // Uma vez por envio, como no POST de 1 evento.
  syncChannel.publish('solicitacoes', { action: 'created' });
  syncChannel.publish('availability', { action: 'changed' });
  return result;
}

/** Uma pessoa de um evento que já aconteceu (só id e nome: nunca CPF, login nem e-mail). */
export interface PessoaDoEventoAnterior {
  id: ID;
  nome: string;
}

/**
 * Quem não voltou do evento anterior: o papel, o motivo e o nome de exibição (nunca login, CPF nem e-mail). Convidado
 * sem conta vem com o nome livre que tem; sem nome nenhum, vem sem `nome`.
 */
export interface QuemFicouDeFora {
  papel: 'formador' | 'coordenador';
  nome?: string;
  /**
   * `nao_e_coordenador`: ativo e em algum setor, mas sem o papel de coordenador (Gerente, Apoio, DAT).
   * `sem_responsavel`: o coordenador responsável não voltou, e nenhum outro sobe para o lugar dele.
   */
  motivo: 'inativo' | 'fora_do_setor' | 'nao_e_coordenador' | 'convidado' | 'sem_responsavel';
}

/** Um evento aprovado e já realizado, na lista de "Carregar de um evento que já aconteceu". */
export interface EventoAnterior {
  id: ID;
  inicio: string;
  /** O Nº da formação como foi digitado. */
  encontro: string | null;
  tipo_evento: { id: ID; nome: string; de_formacao: boolean };
  segmento: string;
  local: string;
  is_online: boolean;
  projetos: Array<{ id: ID; nome: string }>;
  /** Evento do histórico (dado antigo, não confiável). */
  historico: boolean;
  formadores: Array<PessoaDoEventoAnterior & { avaliavel: boolean }>;
  /** O 1º é o coordenador responsável; vazio quando ele não pôde voltar. */
  coordenadores: PessoaDoEventoAnterior[];
  quantidade_formadores: number;
  quantidade_coordenadores: number;
  fora: QuemFicouDeFora[];
}

export interface EventosAnteriores {
  eventos: EventoAnterior[];
  /** Há eventos mais antigos que os da lista. */
  tem_mais: boolean;
}

/**
 * Os eventos aprovados e já realizados daquele município e projeto (`GET /solicitacoes/eventos-anteriores/`),
 * do mais novo para o mais antigo. `projeto2Id` é a outra metade do combo. Só leitura.
 */
export async function listarEventosAnteriores(params: {
  municipioId: ID;
  projetoId: ID;
  projeto2Id?: ID | null | undefined;
}): Promise<EventosAnteriores> {
  const url = buildUrl('/solicitacoes/eventos-anteriores/', {
    municipio_id: params.municipioId,
    projeto_id: params.projetoId,
    projeto_2_id: params.projeto2Id,
  });
  return await fetchAPI<EventosAnteriores>(url);
}

/**
 * Aprova uma solicitação pendente.
 *
 * @param id - ID da solicitação
 * @param reason - Motivo/justificativa (opcional)
 * @param confirmarAlertas - Chaves dos choques de horário confirmados (RD-01)
 */
export async function approveSolicitacao(
  id: ID,
  reason: string = '',
  confirmarAlertas: string[] = [],
): Promise<Solicitacao> {
  const result = await fetchAPI<Solicitacao>(`/solicitacoes/${id}/approve/`, {
    method: 'PATCH',
    body: JSON.stringify({ ...(reason ? { reason } : {}), ...comConfirmacao(confirmarAlertas) }),
  });
  syncChannel.publish('solicitacoes', { action: 'approved' });
  syncChannel.publish('aprovacoes', { action: 'changed' });
  syncChannel.publish('preagenda', { action: 'changed' });
  return result;
}

/**
 * Reprova uma solicitação pendente. O motivo é obrigatório (o servidor responde 400 sem ele): quem pediu o evento o
 * lê em Meus Eventos para corrigir.
 *
 * @param id - ID da solicitação
 * @param justificativa - O motivo da reprovação (até 500 caracteres)
 */
export async function rejectSolicitacao(id: ID, justificativa: string): Promise<Solicitacao> {
  const result = await fetchAPI<Solicitacao>(`/solicitacoes/${id}/reject/`, {
    method: 'PATCH',
    body: JSON.stringify({ justificativa }),
  });
  syncChannel.publish('solicitacoes', { action: 'rejected' });
  syncChannel.publish('aprovacoes', { action: 'changed' });
  return result;
}

/**
 * Devolve para aprovação a solicitação reprovada por decisão de pessoa, depois de corrigida (17/12/2026). Só quem
 * criou o evento ou é o coordenador responsável; o evento volta a `pendente` e a reprovação fica no histórico.
 *
 * @param id - ID da solicitação
 * @param confirmarAlertas - Chaves dos choques de horário confirmados (RD-01)
 */
export async function reenviarSolicitacao(id: ID, confirmarAlertas: string[] = []): Promise<Solicitacao> {
  const result = await fetchAPI<{ solicitacao: Solicitacao }>(`/solicitacoes/${id}/reenviar/`, {
    method: 'POST',
    body: JSON.stringify(comConfirmacao(confirmarAlertas)),
  });
  syncChannel.publish('solicitacoes', { action: 'resubmitted' });
  syncChannel.publish('aprovacoes', { action: 'changed' });
  return result.solicitacao;
}

/**
 * Busca detalhes de uma solicitação específica.
 *
 * @param id - ID da solicitação
 */
export async function getSolicitacao(id: ID): Promise<Solicitacao> {
  return await fetchAPI(`/solicitacoes/${id}/`);
}

/**
 * Atualiza uma solicitação existente (PATCH parcial).
 *
 * Regras:
 * - Apenas o criador ou usuários privilegiados (Superintendência/DAT) podem editar
 * - Evento no Google Calendar: a edição não escreve lá (`atualizacao_pendente`; o envio é o
 *   {@link resyncSolicitacao}), e data, município, projetos, tipo e modalidade não mudam
 * - Não é possível editar solicitações reprovadas
 *
 * @param id - ID da solicitação
 * @param data - Campos a atualizar (parcial)
 * @param confirmarAlertas - Chaves dos choques de horário confirmados (RD-01)
 */
export async function updateSolicitacao(
  id: ID,
  data: Partial<SolicitacaoPayload>,
  confirmarAlertas: string[] = [],
): Promise<Solicitacao> {
  logger.debug('=== updateSolicitacao ===');
  logger.debug('ID:', id);
  logger.debug('Data:', data);

  const result = await fetchAPI<Solicitacao>(`/solicitacoes/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify({ ...data, ...comConfirmacao(confirmarAlertas) }),
  });
  syncChannel.publish('solicitacoes', { action: 'updated' });
  syncChannel.publish('availability', { action: 'changed' });
  return result;
}

/**
 * Exclui uma solicitação existente (DELETE).
 *
 * Regras:
 * - Apenas o criador ou usuários privilegiados (Superintendência/DAT) podem excluir
 * - Não é possível excluir solicitações já publicadas no Google Calendar
 *
 * @param id - ID da solicitação
 * @returns O aviso do servidor quando a exclusão concluiu com algo a dizer (200 com `aviso`: evento cancelado na
 *   agenda que o Google não achou); undefined no 204 de sempre.
 */
export async function deleteSolicitacao(id: ID): Promise<string | undefined> {
  logger.debug('=== deleteSolicitacao ===');
  logger.debug('ID:', id);

  const resposta = await fetchAPI<{ aviso?: string } | undefined>(`/solicitacoes/${id}/`, {
    method: 'DELETE',
  });
  syncChannel.publish('solicitacoes', { action: 'deleted' });
  syncChannel.publish('availability', { action: 'changed' });
  return resposta?.aviso;
}

/**
 * Preview do payload GCal de uma solicitação.
 *
 * @param id - ID da solicitação
 */
export async function previewSolicitacao(id: ID): Promise<GCalPreviewPayload> {
  return await fetchAPI(`/solicitacoes/${id}/preview-gcal/`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

/**
 * Publica solicitação no Google Calendar.
 *
 * @param id - ID da solicitação
 * @param body - Opções (dry_run, apply_blocked, etc.)
 */
export async function publishSolicitacao(id: ID, body: PublishOptions = {}): Promise<PublishResult> {
  const result = await fetchAPI<PublishResult>(`/solicitacoes/${id}/publish/`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  syncChannel.publish('preagenda', { action: 'published' });
  syncChannel.publish('solicitacoes', { action: 'updated' });
  return result;
}

/**
 * Republicar solicitação no Google Calendar (força UPDATE) - Fase 4.
 *
 * Reseta gcal_payload_hash para forçar UPDATE mesmo se já publicado.
 * Enfileira task_publish_solicitacao_to_gcal para republicação.
 *
 * @param id - ID da solicitação aprovada
 */
export async function resyncSolicitacao(id: ID): Promise<PublishResult> {
  const result = await fetchAPI<PublishResult>(`/solicitacoes/${id}/resync-gcal/`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  syncChannel.publish('preagenda', { action: 'resynced' });
  return result;
}

/**
 * Cancelar evento no Google Calendar e limpar campos - Fase 4.
 *
 * Deleta evento do Calendar (trata 404 como sucesso - idempotência) e limpa
 * todos os campos relacionados: external_event_id, meet_link, gcal_payload_hash.
 *
 * @param id - ID da solicitação com evento publicado
 */
export async function cancelSolicitacao(id: ID): Promise<PublishResult> {
  const result = await fetchAPI<PublishResult>(`/solicitacoes/${id}/cancel-gcal/`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  syncChannel.publish('preagenda', { action: 'cancelled' });
  syncChannel.publish('solicitacoes', { action: 'updated' });
  return result;
}

/**
 * Cancelar na agenda um evento de formação (CON-08): o título no Google ganha "(CANCELADO) " e o evento fica
 * lá. A linha passa a `cancelado_na_agenda` já no pedido e nunca mais é publicada. Sem e-mail aos convidados.
 *
 * @param id - ID da solicitação de formação que está no Google
 */
export async function cancelarNaAgenda(id: ID): Promise<PublishResult> {
  const result = await fetchAPI<PublishResult>(`/solicitacoes/${id}/cancelar-na-agenda/`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  syncChannel.publish('preagenda', { action: 'cancelled' });
  syncChannel.publish('solicitacoes', { action: 'updated' });
  // A marca libera o dia do formador e tira a CH (P6/P7): a Grade Mensal aberta em outra aba recarrega.
  syncChannel.publish('availability', { action: 'changed' });
  return result;
}

// ========================================
// Endpoints de operações em lote
// ========================================

/**
 * Aprovar múltiplas solicitações em lote.
 *
 * @param ids - IDs das solicitações a aprovar
 * @param confirmarAlertas - Chaves dos choques de horário confirmados (RD-01)
 */
export async function approveSolicitacoesBatch(
  ids: ID[],
  confirmarAlertas: string[] = [],
): Promise<BatchOperationResult> {
  const result = await fetchAPI<BatchOperationResult>('/solicitacoes/batch-approve/', {
    method: 'POST',
    body: JSON.stringify({ ids, ...comConfirmacao(confirmarAlertas) }),
  });
  syncChannel.publish('solicitacoes', { action: 'batch_approved' });
  syncChannel.publish('aprovacoes', { action: 'changed' });
  syncChannel.publish('preagenda', { action: 'changed' });
  return result;
}

/**
 * Reprovar múltiplas solicitações em lote. O motivo é obrigatório e é o mesmo para todas.
 *
 * @param ids - IDs das solicitações a reprovar
 * @param justificativa - O motivo da reprovação (até 500 caracteres)
 */
export async function rejectSolicitacoesBatch(ids: ID[], justificativa: string): Promise<BatchOperationResult> {
  const result = await fetchAPI<BatchOperationResult>('/solicitacoes/batch-reject/', {
    method: 'POST',
    body: JSON.stringify({ ids, justificativa }),
  });
  syncChannel.publish('solicitacoes', { action: 'batch_rejected' });
  syncChannel.publish('aprovacoes', { action: 'changed' });
  return result;
}
