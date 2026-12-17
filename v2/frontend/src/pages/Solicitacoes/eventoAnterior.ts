/**
 * "Carregar de um evento que já aconteceu" (Nova Solicitação, 17/12/2026): o que a tela faz com o evento escolhido.
 *
 * Regras puras, sem tela. Do evento anterior só vêm o tipo de evento, o segmento, o online e as pessoas.
 * Não vêm o local, a data e a hora, o Nº da formação (a tela só SUGERE o seguinte), as respostas sobre o coordenador
 * acompanhar e sobre avaliar o formador, nem as observações.
 */

import dayjs from 'dayjs';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';

import type { EventoAnterior, EventosAnteriores, QuemFicouDeFora } from '../../api/solicitacoes';
import type { CoordenadorItem } from '../../components/CoordenadoresPicker';
import type { ComboBoxValue, ParticipantType } from './evento';

dayjs.extend(utc);
dayjs.extend(timezone);

const FUSO = 'America/Fortaleza';

/** O que o formulário recebe do evento escolhido (mesmo formato dos campos da tela). */
export interface CargaDoEventoAnterior {
  tipoEvento: ComboBoxValue;
  segmento: string;
  is_online: boolean;
  formadores: ParticipantType[];
  /** O 1º é o responsável. */
  coordenadores: CoordenadorItem[];
}

/** O dia do evento no fuso de Fortaleza ("12/03/2026"). */
export const dataDoEvento = (evento: Pick<EventoAnterior, 'inicio'>): string =>
  dayjs(evento.inicio).tz(FUSO).format('DD/MM/YYYY');

export function cargaDoEventoAnterior(evento: EventoAnterior): CargaDoEventoAnterior {
  const { tipo_evento: tipo } = evento;
  return {
    tipoEvento: { id: tipo.id, label: tipo.nome, de_formacao: tipo.de_formacao },
    segmento: evento.segmento,
    is_online: evento.is_online,
    formadores: evento.formadores.map((f) => ({ id: f.id, label: f.nome, name: f.nome, avaliavel: f.avaliavel })),
    coordenadores: evento.coordenadores.map((c) => ({ id: c.id, label: c.nome, name: c.nome })),
  };
}

/**
 * O Nº da formação seguinte do tipo do evento escolhido, como o servidor calcula (`proximo_numero_por_tipo`: o maior
 * já pedido ou realizado daquele tipo, neste projeto e município, mais um; a lista de eventos não serve, pois não
 * mostra o pendente nem o que ainda vai acontecer). A numeração é por tipo ("4º EF", "2º Acompanhamento"). Sem
 * sugestão (null) quando o tipo não é de formação ou o servidor não tem número para ele.
 */
export function proximoNumeroDaFormacao(
  proximos: EventosAnteriores['proximo_numero_por_tipo'],
  escolhido: EventoAnterior,
): string | null {
  if (!escolhido.tipo_evento.de_formacao) return null;
  return proximos[String(escolhido.tipo_evento.id)] ?? null;
}

/** O coordenador responsável do evento anterior não pôde voltar (e então nenhum coordenador volta). */
export const responsavelFicouDeFora = (evento: EventoAnterior): boolean =>
  evento.coordenadores.length === 0 && evento.quantidade_coordenadores > 0;

/** O motivo, depois do nome ("Fulana de Tal (formador): não é mais do setor"). */
const MOTIVOS: Record<QuemFicouDeFora['motivo'], string> = {
  inativo: 'não está mais ativo',
  fora_do_setor: 'não é mais do setor',
  nao_e_coordenador: 'não é coordenador(a) do setor',
  sem_responsavel: 'acompanhava, mas o coordenador responsável não pôde ser carregado',
  convidado: 'sem cadastro no sistema',
};

/**
 * Uma frase por pessoa que ficou de fora ("Fulana de Tal (formador): não é mais do setor"), na ordem do servidor, e por
 * fim os convidados sem cadastro e sem nome, contados ("2 convidados sem cadastro").
 */
export function textosDeQuemFicouDeFora(fora: QuemFicouDeFora[]): string[] {
  const convidados = fora.filter((f) => f.motivo === 'convidado' && !f.nome).length;
  return [
    ...fora
      .filter((f) => !(f.motivo === 'convidado' && !f.nome))
      .map((f) => `${f.nome ?? 'Uma pessoa'} (${f.papel}): ${MOTIVOS[f.motivo]}`),
    ...(convidados > 0 ? [`${convidados} ${convidados === 1 ? 'convidado sem cadastro' : 'convidados sem cadastro'}`] : []),
  ];
}

/** Quantos formadores e coordenadores entraram, para o aviso depois de carregar ("2 formadores e 1 coordenador"). */
export function resumoDasPessoas(carga: Pick<CargaDoEventoAnterior, 'formadores' | 'coordenadores'>): string {
  const parte = (n: number, singular: string, plural: string): string => `${n} ${n === 1 ? singular : plural}`;
  const partes = [
    ...(carga.formadores.length > 0 ? [parte(carga.formadores.length, 'formador', 'formadores')] : []),
    ...(carga.coordenadores.length > 0 ? [parte(carga.coordenadores.length, 'coordenador', 'coordenadores')] : []),
  ];
  return partes.length === 0 ? 'nenhuma pessoa' : partes.join(' e ');
}
