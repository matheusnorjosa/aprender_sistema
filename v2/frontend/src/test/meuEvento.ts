/**
 * A linha de `GET /api/me/events/` de um evento que a pessoa criou, a partir da `Solicitacao` que os testes
 * da lista montam: os campos da linha e, em `acoes`, os que Editar, Excluir e os motivos leem.
 */
import type { MeEvent } from '../api/me';
import type { PaginatedResponse, Solicitacao } from '../types';
import { participantLabel } from '../utils/participants';

export function comoMeuEvento(s: Solicitacao): MeEvent {
  return {
    id: s.id,
    inicio: s.inicio,
    fim: s.fim,
    municipio_nome: s.municipio_nome ?? null,
    projeto_nome: s.projeto_nome ?? null,
    tipo_evento_nome: s.tipo_evento_nome ?? null,
    local: s.local ?? '',
    formadores: [],
    participantes: (s.participations ?? []).map((p) => ({ role: p.role, nome: participantLabel(p) })),
    coordenador_nome: s.coordenador_nome ?? null,
    is_online: s.is_online === true,
    meet_link: s.meet_link ?? null,
    status: s.status,
    gcal_status: s.gcal_status,
    cancelado_na_agenda: s.cancelado_na_agenda === true,
    publicado_fora_do_sistema: s.publicado_fora_do_sistema === true,
    meu_papel: 'criei',
    acoes: {
      pode_editar: true,
      pode_excluir: s.pode_excluir !== false,
      motivo_de_nao_excluir: s.motivo_de_nao_excluir ?? null,
      pode_tirar_do_google: s.pode_tirar_do_google === true,
      exclui_marcando_cancelado: s.exclui_marcando_cancelado === true,
      pode_reenviar: s.pode_reenviar === true,
      fluxo: s.fluxo,
      external_event_id: s.external_event_id,
    },
    motivo_reprovacao: s.motivo_reprovacao ?? null,
  };
}

/** A resposta paginada do mock antigo, já na forma de `/me/events/`. */
export function comoMeusEventos(pagina: PaginatedResponse<Solicitacao>): PaginatedResponse<MeEvent> {
  return { ...pagina, results: pagina.results.map(comoMeuEvento) };
}
