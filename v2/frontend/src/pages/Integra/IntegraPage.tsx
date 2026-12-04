/**
 * Integra: a página que reúne as ferramentas do gestor pedagógico (reunião de 23/11/2026; decisão do
 * dono Q10, 24/11). Sete cartões, no padrão do `AccessCard` da Página Inicial: ICA, Semáforo, Deslocamento,
 * os atalhos DFF, Formar e Avaliar (no endereço de cada plataforma, em outra aba; decisão 84) e Tríade (em breve;
 * decisão 86, o nome da Avaliação do Coordenador).
 *
 * O cartão do ICA só aparece para quem abre o ICA (`access_ica`; decisão do dono de 03/12/2026; desde 04/12/2026 a Diretoria abre, como a Líder do NFP).
 */
import { useId, type JSX, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Card, Col, Row, Tag, Typography } from 'antd';
import {
  AlertOutlined,
  AuditOutlined,
  BarChartOutlined,
  BookOutlined,
  CarOutlined,
  CheckSquareOutlined,
  DashboardOutlined,
  ExportOutlined,
  ReadOutlined,
} from '@ant-design/icons';

import { EXTERNAL_URLS } from '../../constants/urls';
import { useAcesso } from '../../contexts/AcessoContext';
import { BRAND_COLORS } from '../../contexts/ThemeContext';
import { VISUAL_DFF } from './visual';

const { Title, Paragraph } = Typography;

/** Texto de apoio com contraste AA sobre branco (o `type="secondary"` do antd fica em 3,4:1). */
const COR_TEXTO_APOIO = '#595959';

/** Contorno de foco visível nos cartões que são link (WCAG 2.4.7). */
const CLASSE_FOCO =
  'block h-full rounded-2xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-dark';

type Destino = { tipo: 'interno'; para: string } | { tipo: 'externo'; href: string } | { tipo: 'em-breve' };

interface Ferramenta {
  titulo: string;
  descricao: string;
  icone: ReactNode;
  destino: Destino;
}

const FERRAMENTAS: readonly Ferramenta[] = [
  {
    titulo: 'ICA',
    descricao: 'Índice de Carga de Acompanhamento: a carga de cada coordenador comparada com a média da equipe.',
    icone: <DashboardOutlined />,
    destino: { tipo: 'interno', para: '/integra/ica' },
  },
  {
    titulo: 'Semáforo de Risco Municipal',
    descricao: 'A cor de risco de cada município, para o comitê e as gestoras.',
    icone: <AlertOutlined />,
    destino: { tipo: 'interno', para: '/integra/semaforo' },
  },
  {
    titulo: 'Deslocamento',
    descricao: 'Quanto tempo leva para chegar a cada município, ida e volta, e a soma desses tempos na carteira de cada coordenador.',
    icone: <CarOutlined />,
    destino: { tipo: 'interno', para: '/integra/deslocamento' },
  },
  {
    titulo: 'DFF',
    descricao: 'PDI, no endereço de sempre. Na versão real, a observação de formação nasce no Semáforo (Tela 6) e vai como insumo para o PDI.',
    icone: <ReadOutlined />,
    destino: { tipo: 'externo', href: EXTERNAL_URLS.DFF_PLATFORM },
  },
  {
    titulo: 'Formar',
    descricao: 'A plataforma Formar, no endereço de sempre.',
    icone: <BookOutlined />,
    destino: { tipo: 'externo', href: EXTERNAL_URLS.FORMAR_PLATFORM },
  },
  {
    titulo: 'Avaliar',
    descricao: 'A plataforma Avaliar, no endereço de sempre.',
    icone: <BarChartOutlined />,
    destino: { tipo: 'externo', href: EXTERNAL_URLS.AVALIAR_PLATFORM },
  },
  {
    titulo: 'Tríade',
    descricao: 'A avaliação do coordenador.',
    icone: <AuditOutlined />,
    destino: { tipo: 'em-breve' },
  },
];

function CorpoDoCartao({ ferramenta, idTitulo }: { ferramenta: Ferramenta; idTitulo: string }): JSX.Element {
  const emBreve = ferramenta.destino.tipo === 'em-breve';
  return (
    <Card
      hoverable={!emBreve}
      style={{ height: '100%', ...(emBreve && { background: '#f5f5f5', cursor: 'default' }) }}
    >
      <div className="flex items-start justify-between gap-2">
        {/* Bloco de ícone do DFF: quadrado arredondado verde-claro, ícone no verde da marca (7,19:1). */}
        <span
          aria-hidden="true"
          className="flex h-12 w-12 items-center justify-center rounded-xl"
          style={{ fontSize: 24, color: BRAND_COLORS.primary, backgroundColor: VISUAL_DFF.fundo }}
        >
          {ferramenta.icone}
        </span>
        {emBreve && <Tag>Em breve</Tag>}
      </div>
      <Title level={2} id={idTitulo} style={{ fontSize: 18, marginTop: 12, marginBottom: 4 }}>
        {ferramenta.titulo}
      </Title>
      <Paragraph style={{ color: COR_TEXTO_APOIO, marginBottom: 0 }}>{ferramenta.descricao}</Paragraph>
      {ferramenta.destino.tipo === 'externo' && (
        <Paragraph style={{ color: BRAND_COLORS.primaryDark, marginTop: 8, marginBottom: 0 }}>
          <ExportOutlined aria-hidden="true" /> Abre em outra aba
        </Paragraph>
      )}
    </Card>
  );
}

function CartaoFerramenta({ ferramenta }: { ferramenta: Ferramenta }): JSX.Element {
  const idTitulo = useId();
  const corpo = <CorpoDoCartao ferramenta={ferramenta} idTitulo={idTitulo} />;
  const { destino } = ferramenta;
  if (destino.tipo === 'interno') {
    return (
      <Link to={destino.para} className={CLASSE_FOCO}>
        {corpo}
      </Link>
    );
  }
  if (destino.tipo === 'externo') {
    return (
      <a href={destino.href} target="_blank" rel="noopener noreferrer" className={CLASSE_FOCO}>
        {corpo}
      </a>
    );
  }
  return (
    <div role="group" aria-labelledby={idTitulo} aria-disabled="true" className="h-full">
      {corpo}
    </div>
  );
}

export default function IntegraPage(): JSX.Element {
  const { caps } = useAcesso();
  const ferramentas = FERRAMENTAS.filter((f) => f.titulo !== 'ICA' || caps.canAccessIca);
  return (
    <div>
      <Title level={1} style={{ fontSize: 26, marginBottom: 4 }}>
        Integra
      </Title>
      <Paragraph style={{ color: COR_TEXTO_APOIO }}>
        As ferramentas do gestor pedagógico num lugar só. As pessoas e os números destas telas são simulados; os municípios são reais, e os tempos de deslocamento são as estimativas do relatório da Coordenação Pedagógica.
      </Paragraph>

      <Row gutter={[16, 16]} className="mt-4">
        {ferramentas.map((ferramenta) => (
          <Col key={ferramenta.titulo} xs={24} sm={12} lg={8}>
            <CartaoFerramenta ferramenta={ferramenta} />
          </Col>
        ))}
      </Row>

      <Card className="mt-6">
        <p className="m-0 flex items-start gap-2">
          <CheckSquareOutlined aria-hidden="true" style={{ fontSize: 20, color: BRAND_COLORS.primaryDark }} />
          <span>
            <Link to="/integra/para-validar">Para validar no dia 21</Link>
            <span style={{ color: COR_TEXTO_APOIO }}>
              : as sugestões e os pontos abertos da reunião, e como o protótipo resolveu cada um.
            </span>
          </span>
        </p>
      </Card>
    </div>
  );
}
