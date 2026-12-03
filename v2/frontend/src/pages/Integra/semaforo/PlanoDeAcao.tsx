/**
 * Plano de ação do município (`municipio/:id/plano-acao`, X-06; N14 da Ficha). Sem desenho no PDF: montado só com as
 * peças do desenho, como consulta. Mostra o que os dados simulados já têm: o prazo e a situação da tarefa "Plano de ação
 * pactuado", que nasce com o vermelho. O cadastro do plano (ações, responsável, prazo e data de pactuação, V2 p5)
 * chega com o Marco 2 (PR F), e com ele a tabela das ações.
 */
import type { JSX } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { Alert } from 'antd';

import { formatarDia } from '../ica/componentes/estilos';
import { VISUAL_SEMAFORO } from '../visual';
import { nomeDoMunicipio } from './componentes/corEAlerta';
import { CartaoZona } from './componentes/PecasDoDesenho';
import { SituacaoDaTarefa } from './componentes/SituacaoDaTarefa';
import { RAIZ } from './navegacao';
import { useSemaforoDemo } from './SemaforoDemoContext';

export default function PlanoDeAcao(): JSX.Element {
  const { id } = useParams();
  const { dados } = useSemaforoDemo();
  // A tela de onde a Ficha foi aberta (`voltarDaFicha`) vai e volta junto.
  const estado: unknown = useLocation().state;
  const m = dados.municipios.find((x) => String(x.id) === id);
  if (!m) return <Alert type="warning" showIcon message="Município não encontrado." />;

  const nome = nomeDoMunicipio(m);
  // A última tarefa do plano: a da vez em que o município ficou vermelho por último.
  const tarefa = dados.tarefas.filter((t) => t.municipio === m.id && t.chave === 'plano_acao').at(-1);

  return (
    <div className="flex flex-col gap-4">
      <p className="m-0">
        <Link to={`${RAIZ}/municipio/${m.id}`} state={estado}>
          Ficha de {nome}
        </Link>
      </p>
      <CartaoZona titulo={`Plano de ação · ${nome}`}>
        <p className="m-0 mb-3 flex flex-wrap items-center gap-2">
          {tarefa ? (
            <>
              Prazo para pactuar o plano: {formatarDia(tarefa.prazo_em)} <SituacaoDaTarefa tarefa={tarefa} hoje={dados.data_referencia} />
            </>
          ) : (
            'O município não ficou vermelho: não há plano de ação a pactuar.'
          )}
        </p>
        <p className="m-0">Nenhuma ação cadastrada: o cadastro do plano (ações, responsável, prazo e data de pactuação) chega com o Marco 2.</p>
        <p className="m-0 mt-3 text-sm" style={{ color: VISUAL_SEMAFORO.textoCabecalho }}>
          Esta tela não tem desenho no PDF.
        </p>
      </CartaoZona>
    </div>
  );
}
