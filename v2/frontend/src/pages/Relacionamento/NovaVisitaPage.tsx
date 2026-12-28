/** Nova visita da Expedição Aprender (policy `manage_demandas_municipio`): o essencial; o resto na página da visita. */
import type { JSX } from 'react';
import { Card } from 'antd';
import { useNavigate } from 'react-router';

import { criarVisita, type VisitaPayload } from '../../api/relacionamento';
import FormularioVisita from './FormularioVisita';
import { Cabecalho, DEPOIS_DE_GRAVAR } from './pecas';

const LISTA = '/relacionamento/expedicoes';

export default function NovaVisitaPage(): JSX.Element {
  const navigate = useNavigate();

  const salvar = async (payload: VisitaPayload): Promise<void> => {
    const visita = await criarVisita(payload);
    // Abre a visita, no lugar do formulário: o Voltar do navegador leva à lista, e não a um formulário vazio.
    void navigate(`${LISTA}/${visita.id}`, {
      replace: true,
      state: {
        ...DEPOIS_DE_GRAVAR,
        aviso: 'Visita registrada. Agora marque as etapas e, quando tiver, inclua os visitantes.',
      },
    });
  };

  return (
    <section className="p-3 sm:p-6 bg-gray-100" style={{ minHeight: 'calc(100vh - 64px)' }} aria-labelledby="nova-visita-titulo">
      <Card>
        <Cabecalho
          id="nova-visita-titulo"
          titulo="Nova visita"
          subtitulo="Registre o parceiro e os municípios. Os visitantes entram depois. Os campos com * são obrigatórios."
          voltar={{ para: LISTA, texto: 'Voltar às visitas' }}
        />
        <FormularioVisita textoSalvar="Registrar visita" onSalvar={salvar} onCancelar={() => void navigate(LISTA)} />
      </Card>
    </section>
  );
}
