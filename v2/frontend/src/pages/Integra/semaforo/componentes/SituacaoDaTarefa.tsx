/**
 * A situação de qualquer tarefa, com a data quando ela já saiu da lista de abertas: a aba Histórico da Ficha e o Plano
 * de ação (X-06) usam a mesma peça.
 */
import type { JSX } from 'react';

import { formatarDia } from '../../ica/componentes/estilos';
import { estadoDaTarefa } from '../regras';
import type { TarefaResposta } from '../tipos';
import { SeloNeutro, SeloPrazo } from './PecasDoDesenho';

/** A data embaixo do selo: dentro dele, "concluída em dd/mm/aaaa" quebrava em duas linhas e deformava a pílula. */
const Em = ({ data }: { data: string | null | undefined }): JSX.Element => <span className="mt-1 block text-sm">em {formatarDia(data ?? '')}</span>;

const ENCERRADA = {
  substituida: 'substituída',
  cancelada_spe: 'cancelada pela SPE',
  cancelada_comite: 'cancelada pelo Comitê',
  serie_encerrada: 'série encerrada',
} as const;

export function SituacaoDaTarefa({ tarefa, hoje }: { tarefa: TarefaResposta; hoje: string }): JSX.Element {
  const estado = estadoDaTarefa(tarefa, hoje);
  if (estado === 'concluida') {
    return (
      <>
        <SeloPrazo situacao="concluida" /> <Em data={tarefa.concluida_em} />
      </>
    );
  }
  if (estado === 'cancelada_comite' || estado === 'substituida' || estado === 'cancelada_spe' || estado === 'serie_encerrada') {
    return (
      <>
        <SeloNeutro>{ENCERRADA[estado]}</SeloNeutro> <Em data={tarefa.encerramento?.em} />
      </>
    );
  }
  return <SeloPrazo situacao={estado} />;
}
