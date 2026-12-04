/**
 * "Sem acesso" do ICA (decisão do dono de 03/12/2026, saída A): o que vê quem digita o endereço de uma tela do ICA que
 * a conta não abre. Diz o que aconteceu e dá o caminho de volta. A mensagem não lista quem abre; nas Configurações do
 * ICA e no Comparativo, o aviso do protótipo na moldura, acima, continua dizendo quem vê a tela. Quem decide é o servidor
 * (`access_ica`, `manage_ica_pesos`); aqui só se mostra.
 */
import type { JSX } from 'react';
import { Link } from 'react-router';
import { Typography } from 'antd';

const { Title } = Typography;

interface SemAcessoIcaProps {
  /** `ica`: a conta não abre o ICA; `tela`: abre o ICA, mas não esta tela (Configurações, Comparativo). */
  alcance: 'ica' | 'tela';
}

export default function SemAcessoIca({ alcance }: SemAcessoIcaProps): JSX.Element {
  const doIca = alcance === 'ica';
  return (
    <section aria-labelledby="integra-titulo-tela">
      <Title level={1} id="integra-titulo-tela" style={{ fontSize: 26, marginBottom: 8 }}>
        Sem acesso a esta tela
      </Title>
      <p>
        {doIca
          ? 'Sua conta não abre o ICA.'
          : 'Sua conta não abre esta tela do ICA. Se você precisa dela, fale com a SPE.'}
      </p>
      <p className="mb-0">
        {doIca ? <Link to="/integra">Voltar para a Integra</Link> : <Link to="/integra/ica">Voltar ao Painel do ICA</Link>}
      </p>
    </section>
  );
}
