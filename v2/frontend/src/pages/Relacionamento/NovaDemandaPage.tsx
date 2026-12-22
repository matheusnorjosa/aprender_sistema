/** Nova demanda (policy `manage_demandas_municipio`): o essencial; o resto em "Mais detalhes". */
import type { JSX } from 'react';
import { Card } from 'antd';
import { useNavigate } from 'react-router';

import { criarDemanda, type DemandaPayload } from '../../api/relacionamento';
import FormularioDemanda from './FormularioDemanda';
import { Cabecalho, DEPOIS_DE_GRAVAR } from './pecas';

export default function NovaDemandaPage(): JSX.Element {
  const navigate = useNavigate();
  const voltar = (): void => void navigate('/relacionamento/demandas');

  const salvar = async (payload: DemandaPayload): Promise<void> => {
    const demanda = await criarDemanda(payload);
    // O aviso vai na navegação: a lista o mostra e leva o foco até ele.
    void navigate('/relacionamento/demandas', {
      state: { ...DEPOIS_DE_GRAVAR, aviso: `Demanda nº ${demanda.id} registrada.` },
    });
  };

  return (
    <section className="p-3 sm:p-6 bg-gray-100" style={{ minHeight: 'calc(100vh - 64px)' }} aria-labelledby="nova-demanda-titulo">
      <Card>
        <Cabecalho
          id="nova-demanda-titulo"
          titulo="Nova demanda"
          subtitulo="Só o essencial. O restante fica em “Mais detalhes”. Os campos com * são obrigatórios."
          voltar={{ para: '/relacionamento/demandas', texto: 'Voltar às demandas' }}
        />
        <FormularioDemanda textoSalvar="Salvar demanda" onSalvar={salvar} onCancelar={voltar} />
      </Card>
    </section>
  );
}
