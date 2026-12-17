/**
 * "Carregar de um evento que já aconteceu" (Nova Solicitação, 17/12/2026): o que a tela faz com o evento escolhido.
 *
 * Regras puras, sem tela. Do evento anterior só vêm o tipo de evento, o segmento, o local, o online e as pessoas.
 * Não vêm a data e a hora, o Nº da formação (a tela só SUGERE o seguinte), as respostas sobre o coordenador
 * acompanhar e sobre avaliar o formador, nem as observações.
 */

import dayjs from 'dayjs';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';

import type { EventoAnterior, QuemFicouDeFora } from '../../api/solicitacoes';
import type { CoordenadorItem } from '../../components/CoordenadoresPicker';
import type { ComboBoxValue, ParticipantType } from './evento';

dayjs.extend(utc);
dayjs.extend(timezone);

const FUSO = 'America/Fortaleza';

/** O que o formulário recebe do evento escolhido (mesmo formato dos campos da tela). */
export interface CargaDoEventoAnterior {
  tipoEvento: ComboBoxValue;
  segmento: string;
  local: string;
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
    local: evento.local,
    is_online: evento.is_online,
    formadores: evento.formadores.map((f) => ({ id: f.id, label: f.nome, name: f.nome, avaliavel: f.avaliavel })),
    coordenadores: evento.coordenadores.map((c) => ({ id: c.id, label: c.nome, name: c.nome })),
  };
}

/**
 * O Nº da formação seguinte: o maior número, entre os eventos da lista do MESMO tipo do escolhido, mais um. A
 * numeração é por tipo ("4º EF", "2º Acompanhamento"), então o do evento escolhido não serve se ele é antigo.
 * Sem sugestão (null) quando o tipo não é de formação, nenhum evento do tipo tem número ou o número passaria de 999.
 */
export function proximoNumeroDaFormacao(eventos: EventoAnterior[], escolhido: EventoAnterior): string | null {
  if (!escolhido.tipo_evento.de_formacao) return null;
  const numeros = eventos
    .filter((e) => e.tipo_evento.id === escolhido.tipo_evento.id && e.numero !== null)
    .map((e) => Number(e.numero));
  if (numeros.length === 0) return null;
  const proximo = Math.max(...numeros) + 1;
  return proximo <= 999 ? String(proximo) : null;
}

/** O coordenador responsável do evento anterior não pôde voltar (e então nenhum coordenador volta). */
export const responsavelFicouDeFora = (evento: EventoAnterior): boolean =>
  evento.coordenadores.length === 0 && evento.quantidade_coordenadores > 0;

/** Singular e plural, por papel e motivo. */
const MOTIVOS: Record<string, [string, string]> = {
  'formador/inativo': ['formador que não está mais ativo', 'formadores que não estão mais ativos'],
  'formador/fora_do_setor': ['formador que não é mais do setor', 'formadores que não são mais do setor'],
  'formador/convidado': ['convidado sem cadastro', 'convidados sem cadastro'],
  'coordenador/inativo': ['coordenador que não está mais ativo', 'coordenadores que não estão mais ativos'],
  'coordenador/fora_do_setor': ['coordenador que não é mais do setor', 'coordenadores que não são mais do setor'],
  'coordenador/convidado': ['convidado sem cadastro', 'convidados sem cadastro'],
  'coordenador/sem_responsavel': [
    'coordenador que acompanhava, por falta do responsável',
    'coordenadores que acompanhavam, por falta do responsável',
  ],
};

/** "2 formadores que não são mais do setor", uma frase por papel e motivo, na ordem da tabela acima. */
export function textosDeQuemFicouDeFora(fora: QuemFicouDeFora[]): string[] {
  return Object.entries(MOTIVOS).flatMap(([chave, [singular, plural]]) => {
    const n = fora.filter((f) => `${f.papel}/${f.motivo}` === chave).length;
    return n === 0 ? [] : [`${n} ${n === 1 ? singular : plural}`];
  });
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
