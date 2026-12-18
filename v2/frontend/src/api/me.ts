/**
 * API Client - Me (usuário autenticado)
 *
 * Consome endpoints `/api/me/*` do backend AS v2.
 * Issue #1225 (Epic 2): página `/meus-eventos` (caso primário: Formador).
 */

import { fetchAPI, fetchBlob, buildUrl, type QueryParams } from './config';
import type { FluxoType, GCalStatus, ID, PaginatedResponse } from '../types';
import type { CurrentUser } from '../types/usuario';

/**
 * Evento na visão do participante (saída de `GET /api/me/events/`).
 *
 * Espelha `MeEventSerializer` em `apps/core/serializers/me.py`.
 * Campos derivados (`*_nome`, `formadores`) são read-only.
 */
/** Participante na visão do MeEventSerializer: `nome` já resolvido (usuario → guest_nome → guest_email). */
export interface MeEventParticipante {
  role: string;
  nome: string;
}

/** Por que o evento está em "Meus Eventos" (`meu_papel` do backend). */
export type MeuPapel = 'criei' | 'criei_participo' | 'responsavel' | 'participo' | 'setor';

/**
 * O que dá para fazer na linha que a pessoa criou ou em que é a coordenadora responsável. Quem decide é o
 * servidor: `pode_editar` é o teste do PATCH e `pode_excluir`, o do DELETE.
 */
export interface AcoesDoEvento {
  pode_editar: boolean;
  pode_excluir: boolean;
  motivo_de_nao_excluir: string | null;
  pode_tirar_do_google: boolean;
  /** O Publicar daria certo agora: a lista leva à tela de publicação (eventos sem projeto: quem cria publica). */
  pode_publicar?: boolean;
  exclui_marcando_cancelado: boolean;
  /** Reprovada por pessoa que quem lê pode corrigir e reenviar (a ação "Corrigir e reenviar"). */
  pode_reenviar: boolean;
  fluxo: FluxoType;
  external_event_id: string | null;
}

export interface MeEvent {
  id: ID;
  inicio: string; // ISO 8601 datetime
  fim: string; // ISO 8601 datetime
  municipio_nome: string | null;
  projeto_nome: string | null;
  /** Evento sem projeto (17/12/2026): o setor dele, que a lista mostra no lugar do projeto. */
  gerencia_nome?: string | null;
  tipo_evento_nome: string | null;
  local: string;
  formadores: string[];
  // #1945: TODAS as participations [{role, nome}] — inclui quem saiu (guest_nome), ao contrário
  // de `formadores` (só usuario). O FE filtra o papel (ex.: FORMADOR).
  participantes: MeEventParticipante[];
  // Vários coordenadores (03/11/2026): o responsável (nome, ou "Usuario #id"; nunca o login). Os
  // extras vêm em `participantes` com o papel COORD_ACOMPANHA.
  coordenador_nome: string | null;
  is_online: boolean;
  meet_link: string | null;
  status: 'aprovado' | 'pendente' | 'reprovado';
  // CON-08 B: o evento segue aprovado, mas foi cancelado na agenda ("(CANCELADO)" no título do Google).
  cancelado_na_agenda: boolean;
  // Com a marca, diz se o Google já confirmou o cancelamento (revisão da rodada 6).
  gcal_status: GCalStatus;
  publicado_fora_do_sistema: boolean;
  meu_papel: MeuPapel;
  /** null nas linhas em que a pessoa só participa ou acompanha o setor. */
  acoes: AcoesDoEvento | null;
  /** O motivo de quem reprovou, na reprovada por decisão de pessoa; null sem motivo escrito. */
  motivo_reprovacao: string | null;
}

/**
 * Filtros de paginação para `/api/me/events/`.
 */
export interface MeEventsFilters {
  page?: number;
  page_size?: number;
  /** Busca e status valem para a lista toda; o servidor só restringe o que a pessoa já vê. */
  q?: string;
  status?: MeEvent['status'];
}

/**
 * A lista "Meus Eventos" do usuário autenticado (quem vê o quê: `scope_meus_eventos` no backend),
 * ordenada por `-inicio` (mais recente primeiro).
 *
 * @param filters - Paginação opcional
 * @returns Página de eventos no formato DRF padrão
 */
export async function getMyEvents(
  filters: MeEventsFilters = {}
): Promise<PaginatedResponse<MeEvent>> {
  const url = buildUrl('/me/events/', filters as QueryParams);
  return await fetchAPI<PaginatedResponse<MeEvent>>(url);
}

/**
 * Lista policy keys públicas que o usuário autenticado possui.
 * Backend: `GET /api/me/policies/` (Epic 4.4, Issue #1235).
 *
 * Subset de `PUBLIC_POLICY_KEYS` definido em `apps.core.rbac.policies`.
 * É a fonte única de acesso do frontend (PR 7 das permissões): o App carrega uma vez e
 * menu, rotas, botões e Página Inicial leem via `useAcesso()` (`contexts/AcessoContext`).
 *
 * Contrato:
 * - Anonymous → 401 (chamada nunca deve ocorrer pré-login)
 * - Superuser → todas as PUBLIC_POLICY_KEYS
 * - User regular → subset baseado em capabilities (OR semantics)
 * - Response: array ordenado de strings, sem capability codenames brutos
 *
 * Estabilidade do contrato: keys são imutáveis após release (renomear =
 * breaking; ver `v2/docs/RBAC_NAMING.md §9`).
 */
export async function getMyPolicies(): Promise<string[]> {
  return await fetchAPI<string[]>('/me/policies/');
}

/**
 * Payload da troca de senha self-service.
 */
export interface ChangePasswordPayload {
  old_password: string;
  new_password: string;
}

/**
 * Troca a própria senha (`POST /api/me/change-password/`).
 *
 * Backend valida a senha atual (`check_password`) e a nova senha com os
 * validadores do Django (`AUTH_PASSWORD_VALIDATORS`), mantém a sessão viva
 * (`update_session_auth_hash`) e audita (PA-05). Login é por CPF + senha.
 *
 * @param payload - senha atual + nova senha
 * @returns `{ detail }` de sucesso; em erro, `fetchAPI` lança com a mensagem do backend.
 */
export async function changeMyPassword(
  payload: ChangePasswordPayload
): Promise<{ detail: string }> {
  return await fetchAPI<{ detail: string }>('/me/change-password/', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/**
 * Corrige os próprios dados de contato (`PATCH /api/me/`) — LGPD art. 18-III.
 *
 * Só `telefone` é autocorrigível pelo titular; cpf/cargo/grupos/privilégio são
 * ignorados pelo backend. A resposta é o payload completo de `/api/me/` atualizado.
 *
 * @param payload - novo telefone
 * @returns o `CurrentUser` atualizado
 */
export async function updateMyContact(
  payload: { telefone: string }
): Promise<CurrentUser> {
  return await fetchAPI<CurrentUser>('/me/', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

/**
 * Exporta os próprios dados (`GET /api/me/export/`) — portabilidade LGPD art. 18-V.
 *
 * Retorna o dossiê do titular como Blob JSON (backend responde com
 * `Content-Disposition: attachment`). A exportação é auditada no backend.
 *
 * @returns Blob com o JSON dos dados do titular
 */
export async function exportMyData(): Promise<Blob> {
  return await fetchBlob('/me/export/');
}
