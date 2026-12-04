/**
 * "Sem acesso" das Configurações do Semáforo e do Deslocamento (decisão do dono de 03/12/2026), no mesmo padrão do
 * `ica/SemAcessoIca`: diz o que aconteceu e dá o caminho de volta, sem listar quem abre. Quem decide é o servidor
 * (`manage_ica_pesos`); aqui só se mostra.
 */
import type { JSX } from 'react';
import { Link } from 'react-router';
import { Typography } from 'antd';

const { Title } = Typography;

interface SemAcessoATelaProps {
  /** "do Semáforo", "do Deslocamento". */
  daFerramenta: string;
  voltar: { para: string; texto: string };
}

export default function SemAcessoATela({ daFerramenta, voltar }: SemAcessoATelaProps): JSX.Element {
  return (
    <section aria-labelledby="integra-titulo-tela">
      <Title level={1} id="integra-titulo-tela" style={{ fontSize: 26, marginBottom: 8 }}>
        Sem acesso a esta tela
      </Title>
      <p>Sua conta não abre esta tela {daFerramenta}. Se você precisa dela, fale com a SPE.</p>
      <p className="mb-0">
        <Link to={voltar.para}>{voltar.texto}</Link>
      </p>
    </section>
  );
}
