/** Nova demanda (policy `manage_demandas_municipio`): o essencial; o resto em "Mais detalhes". */
import type { JSX } from 'react';
import { Card, message } from 'antd';
import { useNavigate } from 'react-router';

import { criarDemanda, type DemandaPayload } from '../../api/relacionamento';
import FormularioDemanda from './FormularioDemanda';
import { Cabecalho } from './pecas';

export default function NovaDemandaPage(): JSX.Element {
  const navigate = useNavigate();
  const voltar = (): void => void navigate('/relacionamento/demandas');

  const salvar = async (payload: DemandaPayload): Promise<void> => {
    const demanda = await criarDemanda(payload);
    message.success(`Demanda nº ${demanda.id} registrada.`);
    voltar();
  };

  return (
    <section className="p-3 sm:p-6 bg-gray-100" style={{ minHeight: 'calc(100vh - 64px)' }} aria-labelledby="nova-demanda-titulo">
      <Card>
        <Cabecalho
          id="nova-demanda-titulo"
          titulo="Nova demanda"
          subtitulo="Só o essencial. O restante fica em “Mais detalhes”. Os campos com * são obrigatórios."
        />
        <FormularioDemanda textoSalvar="Salvar demanda" onSalvar={salvar} onCancelar={voltar} />
      </Card>
    </section>
  );
}
