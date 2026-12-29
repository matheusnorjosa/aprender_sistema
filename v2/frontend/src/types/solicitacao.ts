/**
 * Solicitacao-related TypeScript types for AS v2 Frontend
 *
 * Maps to backend serializers:
 * - SolicitacaoSerializer
 * - ParticipationNestedSerializer
 * - EventDetailSerializer
 *
 * Business rules: PA-01 to PA-07 (Approval Policy)
 */

import type { ID, ISODateTime } from './common';
import type { UserSlim } from './usuario';
import type { AlertaDeChoque, BlockedParticipant, ChoqueConfirmado } from './availability';

/**
 * Solicitacao status (Portuguese)
 */
export type SolicitacaoStatus = 'pendente' | 'aprovado' | 'reprovado';

/**
 * Project workflow type
 */
export type FluxoType = 'SUPER' | 'NAO_SUPER';

/**
 * Google Calendar sync status — espelha `Solicitacao.GCalStatus` do backend
 * (`models/solicitacao.py`): NONE | PENDING | PUBLISHED | ERROR.
 */
export type GCalStatus = 'NONE' | 'PENDING' | 'PUBLISHED' | 'ERROR';

/**
 * Event type (from TipoEvento)
 */
export type TipoEventoCode = 'FORMACAO' | 'ACOMPANHAMENTO' | 'REUNIAO' | 'OUTRO';

/**
 * Participant role in an event
 */
export type ParticipantRole = 'FORMADOR' | 'COORDENADOR' | 'COORD_ACOMPANHA' | 'PARTICIPANTE' | 'CONVIDADO';

/**
 * Participation nested representation
 */
export interface Participation {
  usuario: UserSlim | null;
  guest_email: string | null;
  // Nome preservado de convidado sem FK (ex.: pessoa importada "que saiu") — RELAY/import v15.
  // Cadeia de exibição: usuario → guest_nome → guest_email.
  guest_nome: string | null;
  email: string | null;
  role: ParticipantRole;
  ch_horas: number | null;
  observacao: string | null;
}

/**
 * Solicitacao (event request) - full representation
 */
export type DecisaoImpedida =
  | 'propria'
  | 'conta_alterada'
  | 'conta_alterada_pelo_autor'
  | 'contas_alteradas_pela_mesma_pessoa'
  | 'editada_pelo_ator'
  /** A aprovadora por vínculo (Superintendência) só decide o SUPER da g1 (regra do dono, 30/09). */
  | 'fora_do_escopo';

export interface Solicitacao {
  id: ID;
  usuario: ID;
  municipio: ID | null;
  municipio_nome: string | null;
  projeto: ID | null;
  /** O outro projeto do combo (#2036): sem principal; `projeto_nome` junta os dois. */
  projeto_2?: ID | null;
  projeto_nome: string | null;
  /**
   * Evento sem projeto (17/12/2026): o setor (gerência) a que ele pertence, que só ele tem; null no evento com
   * projeto e no antigo sem projeto. `gerencia_nome` é o rótulo, que as listas mostram no lugar do projeto.
   */
  gerencia?: ID | null;
  gerencia_nome?: string | null;
  /** O servidor marca o evento sem projeto (setor gravado, nenhum projeto). */
  sem_projeto?: boolean;
  /** O tipo do evento exige projeto (a Edição só oferece tipos da mesma classe do evento). */
  tipo_evento_exige_projeto?: boolean;
  /** Os projetos do evento, na ordem das vagas (1 ou 2). */
  projetos?: Array<{ id: ID; nome: string }>;
  tipo_evento: ID | null;
  tipo_evento_nome: string | null;
  /** CON-09: o tipo é de formação (pede o "Nº da formação"). */
  tipo_evento_de_formacao?: boolean;
  /** CON-09: evento de formação sem Nº da formação válido (o servidor recusa Publicar e Reenviar). */
  falta_numero_da_formacao?: boolean;
  tipo: string | null;
  encontro: string | null;
  segmento: string | null;
  coordenador_acompanha: boolean;
  coordenador: ID | null;
  coordenador_nome: string | null;
  /** "Você pretende avaliar o formador nesse evento?" — null = não perguntado/não informado (05/10/2026). */
  pretende_avaliar_formador?: boolean | null;
  formador_avaliado?: ID | null;
  formador_avaliado_nome?: string | null;
  /** Só no detalhe de um evento (null na lista): formadores do evento que podem ser avaliados. */
  avaliaveis_ids?: ID[] | null;
  /** Só no detalhe de um evento (null na lista): a gerência do projeto usa a pergunta de avaliar. */
  projeto_pergunta_avaliar_formador?: boolean | null;
  /**
   * PA-02 (PR 10): por que quem lê NÃO decide esta pendente; null quando decide ou não aprova.
   * `propria`: pediu ou é o coordenador responsável; `conta_alterada`: alterou a conta de quem pediu nos 30 dias;
   * `conta_alterada_pelo_autor`: quem pediu alterou a conta de quem lê nos 30 dias;
   * `contas_alteradas_pela_mesma_pessoa`: a mesma pessoa alterou a conta de quem lê e a de quem pediu;
   * `editada_pelo_ator`: mudou data, horário, município, projeto, formadores, coordenadores ou se o responsável acompanha.
   */
  decisao_impedida?: DecisaoImpedida | null;
  inicio: ISODateTime;
  fim: ISODateTime;
  status: SolicitacaoStatus;
  observacoes: string | null;
  local: string | null;
  is_online: boolean;
  external_event_id: string | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
  participations: Participation[];
  fluxo: FluxoType;
  gcal_status: GCalStatus;
  gcal_last_sync_at: ISODateTime | null;
  gcal_last_error: string | null;
  /** Editado depois de ir ao Google e ainda não enviado para lá: quem publica usa "Atualizar na agenda". */
  atualizacao_pendente?: boolean;
  /** No Google Agenda pela planilha e não adotado (virada): o sistema não publica. */
  publicado_fora_do_sistema?: boolean;
  /**
   * Evento de formação cancelado na agenda (CON-08): o título no Google ganha "(CANCELADO) " e o evento fica lá.
   * Com a marca, não se publica, não se reenvia, não se tira do Google e não se edita. Pela tela não há desfazer; só a
   * tarefa do Cancelar tira a marca, quando o Event ID adotado não é achado e nenhum Cancelar anterior terminou.
   * Exceção, com a chave CON08_CANCELAR_NA_AGENDA desligada: a linha sem Cancelar confirmado
   * (`exclui_marcando_cancelado: false`) sai do Google pelo Tirar, e a marca sai junto.
   */
  cancelado_na_agenda?: boolean;
  /**
   * Quem lê pode tirar este evento do Google (`can_publish_solicitacao`): Excluir tira de lá também, ou marca
   * (CANCELADO) no título do evento de formação, que fica lá (CON-08).
   */
  pode_tirar_do_google?: boolean;
  /**
   * O Publicar de quem lê daria certo agora (guarda de publicação, aprovado e nada que o servidor recuse). Falta só
   * a conta Google conectada, que a tela de publicação confere.
   */
  pode_publicar?: boolean;
  /**
   * CON-08 B: o Excluir desta linha, no Google, marca o título com (CANCELADO) em vez de tirá-la de lá
   * (`excluir_marca_cancelado` do servidor, a decisão dele). Na linha não marcada, só com a chave
   * CON08_CANCELAR_NA_AGENDA ligada (o evento de formação, que ganha o "Cancelar evento"). Na linha já cancelada na
   * agenda, com a chave ligada ou com o Cancelar confirmado; falso nela é o Cancelar que falhou com a chave
   * desligada, que o Tirar só do Google aceita (`cancelarFalhouComChaveDesligada`).
   */
  exclui_marcando_cancelado?: boolean;
  /**
   * CON-08 B: a chave CON08_CANCELAR_NA_AGENDA no servidor (igual em toda linha). Só com ela o servidor aceita o
   * "Cancelar evento" e o refazer da linha "Erro ao cancelar".
   */
  cancelar_na_agenda_ligado?: boolean;
  /**
   * Quem lê pode excluir esta linha (a regra do DELETE: quem exclui e as recusas que se sabem sem o
   * Google). A Apoio exclui o evento de outra pessoa da gerência dela só quando ele está no Google.
   */
  pode_excluir?: boolean;
  /** O par município+projeto não tem compra que o libere: o evento vai para aprovação (pedido do dono, 03/11/2026). */
  sem_compra?: boolean;
  /** Choques de horário confirmados neste evento (RD-01, 07/12/2026). */
  alertas_confirmados?: ChoqueConfirmado[];
  /** Por que esta linha não se exclui (texto do servidor, `motivo_que_impede_excluir`); null sem recusa. */
  motivo_de_nao_excluir?: string | null;
  /**
   * O motivo de quem reprovou (17/12/2026), na reprovada por decisão de pessoa: lido do último AuditLog REJECT. Dado
   * de gestão; null sem decisão de pessoa (cópia do Google, planilha) ou na decisão antiga, que não tinha texto.
   */
  motivo_reprovacao?: string | null;
  /**
   * Quem lê pode corrigir esta reprovada e reenviá-la para aprovação: ela foi reprovada por decisão de pessoa, sem
   * trava do Google, e quem lê criou o evento ou é o coordenador responsável. A gerência só decide (PA-02).
   */
  pode_reenviar?: boolean;
  /**
   * A pendente que já foi reprovada e reenviada (decisão do Projeto, 17/12/2026): volta à fila com a marca "Reenviada".
   * Só vem verdadeiro na pendente; quem decide de novo lê o motivo anterior em `motivo_reprovacao_anterior`.
   */
  reenviada?: boolean;
  /** O ÚLTIMO motivo da reprovação anterior, na pendente reenviada (sem CPF); null sem texto ou fora da reenviada. */
  motivo_reprovacao_anterior?: string | null;
  /** VIR-17: evento do histórico (dado até a virada, sem data de criação confiável). */
  historico_marcado?: boolean;
  meet_link: string | null;
}

/**
 * Extra participants payload for solicitacao creation/update
 */
export interface ExtraParticipantsPayload {
  formador_ids?: ID[];
}

/**
 * Solicitacao create/update payload
 */
export interface SolicitacaoPayload {
  municipio?: ID;
  /** Só no evento de tipo sem projeto: o setor a que ele pertence (nunca junto de `projeto`). */
  gerencia?: ID;
  projeto?: ID;
  projeto_2?: ID | null;
  tipo_evento?: ID;
  encontro?: string | null;
  segmento?: string | null;
  coordenador_acompanha?: boolean;
  coordenador?: ID | null;
  pretende_avaliar_formador?: boolean | null;
  formador_avaliado?: ID | null;
  inicio?: string;
  fim?: string;
  observacoes?: string | null;
  is_online?: boolean;
  extra_participants?: ExtraParticipantsPayload;
}

/**
 * Solicitacao list filters
 */
export interface SolicitacaoFilters {
  status?: SolicitacaoStatus | 'pending' | 'approved' | 'rejected';
  mine?: string;
  /**
   * Um fluxo, ou os dois separados por vírgula (a fila de Aprovações pede `SUPER,NAO_SUPER`). `SEM_PROJETO`: os
   * eventos sem projeto, que não têm fluxo (a 3ª lista da Pré-agenda).
   */
  flow?: FluxoType | `${FluxoType},${FluxoType}` | 'SEM_PROJETO';
  /** Histórico de Aprovações: o SUPER ou o que teve decisão de pessoa (sem o NAO_SUPER auto-aprovado). */
  com_decisao?: boolean;
  q?: string;
  sector?: string;
  /** PR A: filtra por `projeto.gerencia_id` (o mesmo filtro do resumo GCal). */
  gerencia_id?: string;
  date_from?: string;
  date_to?: string;
  page?: number;
  page_size?: number;
  /**
   * Ordenação: campo do DRF (`inicio`, `-inicio`, `fim`, `id`) ou `proximidade` — de hoje em
   * diante do mais próximo ao mais distante, depois os passados do mais recente ao mais antigo.
   */
  ordering?: string;
  /** #1656: só as solicitações que o usuário pode publicar no Google Agenda. */
  publishable?: 'true';
  /** Só os eventos com edição ainda não enviada ao Google Agenda. */
  atualizacao_pendente?: 'true';
  // Tela "Todos os Eventos" (22/12/2026), `services/solicitacao_filtros_lista.py`: só restringem o que o escopo mostra.
  /** O projeto em qualquer das vagas do evento. */
  projeto?: ID;
  municipio?: ID;
  /** Duas letras (a do município do evento). */
  uf?: string;
  tipo_evento?: ID;
  /** Quem está no evento como formador. */
  formador?: ID;
  /** A coordenadora responsável ou quem acompanha como coordenadora. */
  coordenador?: ID;
  /** Google Agenda: `sim` (na agenda), `nao` (fora), `cancelado` (cancelado na agenda) ou `pendente` (edição não enviada). */
  gcal?: 'sim' | 'nao' | 'cancelado' | 'pendente';
  online?: 'true' | 'false';
  search?: string;
}

/**
 * Audit log entry for timeline
 */
export interface AuditLogEntry {
  id: ID;
  action: string;
  usuario_nome: string;
  details: Record<string, unknown>;
  created_at: ISODateTime;
}

/**
 * Event detail with timeline (for GCal dashboard)
 */
export interface EventDetail extends Omit<Solicitacao, 'usuario' | 'municipio' | 'projeto' | 'tipo_evento' | 'coordenador' | 'tipo' | 'encontro' | 'segmento' | 'coordenador_acompanha' | 'observacoes' | 'local' | 'is_online' | 'status' | 'created_at'> {
  timeline: AuditLogEntry[];
}

/**
 * Batch operation result
 */
export interface BatchOperationResult {
  approved?: number;
  rejected?: number;
  // Mesmo formato do backend (`_batch_response_schema`): `code` = self_approval_forbidden,
  // out_of_approval_scope, availability_conflict ou alertas_a_confirmar quando há; "não encontrada"/"Status já é"
  // vêm só com `detail`. No conflito de agenda o `detail` já diz quem e por quê, e
  // `blocked_participants` traz o mesmo por pessoa (como na aprovação individual).
  errors: Array<{
    id: ID;
    detail: string;
    code?: string;
    blocked_participants?: BlockedParticipant[];
    /** `alertas_a_confirmar`: o que reenviar em `confirmar_alertas`. */
    alertas?: AlertaDeChoque[];
  }>;
}

/**
 * GCal publish result
 */
export interface PublishResult {
  detail: string;
  task_id?: string;
  solicitacao_id: ID;
}
