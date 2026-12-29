/**
 * Configurações do Mobiliza (decisão do dono de 03/12/2026: uma página "Configurações" em cada ferramenta, último item
 * do menu, só para a SPE e os superusuários). Só de leitura: as faixas e os limites delas e o tempo do meio vêm do
 * relatório de deslocamento (`dados/deslocamento.ts`) e não mudam pela tela; a edição chega com a versão real.
 */
import type { JSX } from 'react';
import { Link } from 'react-router';
import { Typography } from 'antd';

import { FAIXAS_DESLOCAMENTO, TEMPO_DO_MEIO_HORAS } from '../dados/deslocamento';
import { formatarHoras } from '../ica/calculo';
import { EtiquetaFaixa } from './componentes';

const { Title } = Typography;

const TITULO = { fontSize: 20 } as const;

export default function ConfiguracoesDeslocamento(): JSX.Element {
  return (
    <section aria-labelledby="integra-titulo-tela">
      <Title level={1} id="integra-titulo-tela" style={{ fontSize: 26, marginBottom: 8 }}>
        Configurações do Mobiliza
      </Title>
      <p className="mb-2 font-semibold">
        Edição na versão real: hoje estes valores vêm do relatório de deslocamento e não mudam pela tela.
      </p>
      <p className="mb-4">No protótipo, abrem esta tela só a SPE e os superusuários.</p>

      <section aria-labelledby="deslocamento-config-faixas" className="mb-6">
        <Title level={2} id="deslocamento-config-faixas" style={TITULO}>
          Faixas e limites
        </Title>
        <ul aria-label="Faixas e limites de ida e volta" className="m-0 list-none space-y-2 p-0">
          {FAIXAS_DESLOCAMENTO.map((f) => (
            <li key={f.faixa}>
              <EtiquetaFaixa faixa={f.faixa} />: {f.descricao}
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="deslocamento-config-meio" className="mb-6">
        <Title level={2} id="deslocamento-config-meio" style={TITULO}>
          Tempo do meio
        </Title>
        {/* Decisão 55. */}
        <p className="m-0">
          {formatarHoras(TEMPO_DO_MEIO_HORAS)} de ida e volta, a mediana do relatório. O ICA usa esse tempo, marcado como
          estimado, para o município sem localidade definida.
        </p>
      </section>

      <section aria-labelledby="deslocamento-config-veja">
        <Title level={2} id="deslocamento-config-veja" style={TITULO}>
          Veja também
        </Title>
        <ul className="m-0 list-disc space-y-1 pl-5">
          <li>
            <Link to="/integra/deslocamento">Tempos por município</Link>: o tempo de cada município.
          </li>
          <li>
            <Link to="/integra/deslocamento/regras">Como o tempo é calculado</Link>: as regras, os limites e as
            observações do relatório.
          </li>
        </ul>
      </section>
    </section>
  );
}
