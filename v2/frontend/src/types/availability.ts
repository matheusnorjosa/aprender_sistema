/**
 * Availability-related TypeScript types for AS v2 Frontend
 *
 * Business rules: RD-01 to RD-08 (Availability Rules)
 */

import type { ID, ISODateTime } from './common';

/**
 * Availability block type
 * T = Total block (full day unavailable)
 * P = Partial block (time range unavailable)
 */
export type BlockType = 'T' | 'P';

/**
 * Availability block status
 */
export type BlockStatus = 'pendente' | 'aprovado' | 'reprovado';

/**
 * Availability block representation
 */
export interface AvailabilityBlock {
  id: ID;
  usuario: ID;
  usuario_username?: string;
  usuario_nome?: string;
  /** Quem criou o bloqueio ("" no registro antigo). Quem delega não é o dono (decisão de 17/12/2026). */
  created_by_nome?: string;
  tipo: BlockType;
  inicio: ISODateTime;
  fim: ISODateTime;
  motivo: string | null;
  status: BlockStatus;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

/**
 * Availability block create payload
 */
export interface AvailabilityBlockPayload {
  /** Bloqueio em nome de outro formador; sem ele, a própria agenda. */
  usuario_id?: ID;
  tipo: BlockType;
  inicio: string;
  fim: string;
  motivo?: string;
}

/**
 * Availability check request
 */
export interface AvailabilityCheckRequest {
  usuario_id: ID;
  inicio: string;
  fim: string;
  municipio_id?: ID;
}

/**
 * Conflict detail in availability check response
 */
export interface ConflictDetail {
  /**
   * 'C' é o choque de horário que só avisa: salva com confirmação (RD-01, 07/12/2026).
   * 'M' (antigo limite diário) não é mais emitido desde 05/10/2026; fica para resposta antiga.
   */
  code: 'X' | 'T' | 'P' | 'D' | 'C' | 'M';
  title: string;
  detail: string;
  ref_id?: ID | null;
  /** Só no 'C': o que se devolve em `confirmar_alertas`. */
  chave?: string;
  /** Só no 'C'. */
  caso?: 'online' | 'mesma_cidade';
  /** Só no 'C': alguém já confirmou este par e nada mudou. */
  confirmado?: boolean;
}

/**
 * Um choque de horário a confirmar: item de `errors.alertas` (409 `alertas_a_confirmar`), de
 * `alertas` no lote e na aprovação em lote, e aviso 'C' da prévia com a pessoa.
 */
export interface AlertaDeChoque extends ConflictDetail {
  chave: string;
  usuario_id: ID;
  usuario_nome: string;
}

/** Choque de horário confirmado num evento (`Solicitacao.alertas_confirmados`). */
export interface ChoqueConfirmado {
  usuario_id: ID;
  outro_id: ID;
  caso: 'online' | 'mesma_cidade';
  por: ID | null;
  por_nome: string | null;
  em: string;
}

/**
 * Availability check response
 */
export interface AvailabilityCheckResponse {
  ok: boolean;
  /** O que barra: X, T, P, D. */
  conflicts: ConflictDetail[];
  /** O que só avisa. Não muda `ok`. Hoje sempre vazio (o limite diário M saiu em 05/10/2026). */
  warnings?: ConflictDetail[];
}

/**
 * Availability check-many request (#1452) — checa vários usuários de uma vez.
 */
export interface AvailabilityCheckManyRequest {
  usuarios_ids: ID[];
  inicio: string;
  fim: string;
  municipio_id?: ID;
  /** Os projetos do evento, o principal primeiro: com eles o choque pode vir como aviso ('C'). */
  projetos_ids?: ID[];
  is_online?: boolean;
  /** O evento em edição: não conflita consigo nem aparece como pendente dele mesmo. */
  exclude_solicitacao_id?: ID;
}

/**
 * Evento PENDENTE de aprovação da pessoa no mesmo horário (`pendentes` do check-many). Só informação:
 * se os dois forem aprovados, haverá choque. `detail` vem pronto do servidor: "#id, projeto(s), cidade,
 * horário" do evento que quem consulta enxerga; só o horário (e sem `ref_id`) quando o evento é oculto
 * (`oculto`): o escopo de quem consulta o esconde, seja do mesmo setor ou de outro.
 */
export interface PendenteDeAprovacao {
  ref_id?: ID;
  oculto?: boolean;
  detail: string;
}

/** O pendente com a pessoa, como a prévia entrega à tela. */
export interface AvisoDePendente extends PendenteDeAprovacao {
  usuario_id: ID;
  usuario_nome: string;
}

/**
 * Resultado por usuário no check-many.
 */
export interface AvailabilityCheckManyResult {
  usuario_id: ID;
  ok: boolean;
  /** O que barra: X, T, P, D. */
  conflicts: ConflictDetail[];
  /** O que só avisa ('C', choque de horário). Não muda `ok`; criar exige a confirmação. */
  warnings?: ConflictDetail[];
  /** Eventos pendentes de aprovação no mesmo horário. Só informação: não muda `ok` nem pede confirmação. */
  pendentes?: PendenteDeAprovacao[];
}

/**
 * Availability check-many response.
 */
export interface AvailabilityCheckManyResponse {
  ok: boolean;
  results: AvailabilityCheckManyResult[];
}

/**
 * Participante bloqueado no payload de erro 400 `availability_conflict` do backend
 * (`solicitacao_availability.py:raise_if_blocked`).
 */
export interface BlockedParticipant {
  usuario_id: ID;
  usuario_nome: string;
  conflicts: ConflictDetail[];
}

/**
 * Participante com aviso de agenda: o sistema calcula e mostra, mas não impede o evento
 * (hoje o backend não emite nenhum: o limite diário M saiu em 05/10/2026).
 */
export interface AvisoDeAgenda {
  usuario_id: ID;
  usuario_nome: string;
  warnings: ConflictDetail[];
}

/**
 * Shape do erro 400 `availability_conflict` retornado no submit (#1452).
 */
export interface AvailabilityConflictErrorPayload {
  detail: string;
  code: 'availability_conflict';
  errors: {
    conflicts: ConflictDetail[];
    blocked_participants: BlockedParticipant[];
    skipped_guests: unknown[];
  };
}

/**
 * Monthly availability grid response
 */
export type AvailabilityCode = 'E' | '2' | 'P' | 'T' | 'X' | 'D' | 'D1' | '';

export interface MonthlyGridPerson {
  id: ID;
  name: string;
  email?: string;
  ch_month?: number;
  ch_year?: number;
}

export interface MonthlyGridResponse {
  days: number[];
  legend: Record<string, string>;
  people: MonthlyGridPerson[];
  cells: AvailabilityCode[][];
  // Cada chave (célula com código, "linha:coluna") mapeia para uma LISTA de itens com
  // `tipo_item`: eventos, depois deslocamentos, depois bloqueios (sem motivo). Os tipos de
  // cada item ficam em `pages/Disponibilidade/DetailsDrawer.tsx` (`DetailItemType`).
  details_index: Record<string, unknown[]>;
  /**
   * Células "linha:coluna" com evento PENDENTE de aprovação (17/12/2026): só na visão da Superintendência (nas
   * outras, vazia). O dia leva a bolinha cinza junto do código, que não muda; o detalhe lista o evento com
   * `pendente: true`. Não conta horas nem choque. A legenda ganha a chave `pendente` na mesma visão.
   */
  pendentes?: string[];
  /**
   * Virada de ano (#2458): só no mês de histórico visto por quem não é do histórico. A grade vem vazia (sem pessoas) e
   * este texto diz por quê ("Mês do histórico"). Ausente nos demais meses.
   */
  aviso?: string;
}
