/**
 * MeusEventosPage — /solicitacoes/meus-eventos
 *
 * Uma lista só (14/12/2026). Aqui ficam o título, a frase e o "Nova Solicitação" de quem pode criar; a
 * lista, com a busca, o status, as colunas e as ações, é `Solicitacoes/MySolicitacoesPage`.
 * O endereço antigo /solicitacoes/minhas vem para cá, com a busca do endereço.
 */
import type { JSX } from 'react';
import { Link, Navigate, useLocation } from 'react-router';
// antd — direct imports for tree-shaking (Issue #424)
import Button from 'antd/es/button';
import Card from 'antd/es/card';
import Space from 'antd/es/space';
import Typography from 'antd/es/typography';
import PlusOutlined from '@ant-design/icons/PlusOutlined';

import { useAcesso } from '../../contexts/AcessoContext';
import MySolicitacoesPage from '../Solicitacoes/MySolicitacoesPage';

const { Title, Text } = Typography;

export default function MeusEventosPage(): JSX.Element {
  const { canCreateSolicitation, canCreateSolicitationWithoutProject } = useAcesso().caps;
  const podeCriar = canCreateSolicitation || canCreateSolicitationWithoutProject;
  const { pathname, search } = useLocation();

  if (pathname === '/solicitacoes/minhas') {
    return <Navigate to={{ pathname: '/solicitacoes/meus-eventos', search }} replace />;
  }

  return (
    <section className="p-6" aria-labelledby="meus-eventos-title">
      <Card>
        <Space direction="vertical" style={{ width: '100%' }} size="large">
          <header className="flex flex-wrap justify-between items-center gap-3">
            <div className="min-w-0">
              <Title level={2} className="m-0" id="meus-eventos-title">
                Meus Eventos
              </Title>
              <Text type="secondary">
                Os eventos que você criou, os em que é responsável ou participa e os do setor que você acompanha.
              </Text>
            </div>
            {podeCriar ? (
              <Link to="/solicitacoes/nova">
                <Button type="primary" icon={<PlusOutlined />}>
                  Nova Solicitação
                </Button>
              </Link>
            ) : null}
          </header>
          <MySolicitacoesPage />
        </Space>
      </Card>
    </section>
  );
}
