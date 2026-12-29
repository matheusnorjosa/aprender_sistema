/**
 * Home Dashboard - AS v2
 *
 * Design: paginainicial/screen.png
 * - Números no topo e os atalhos numa grade só, os de uso diário primeiro (cada um segue a policy da rota)
 * - KPI badges com contagens
 * - Links rápidos baseados em RBAC
 */

import { useState, useEffect, useCallback, ReactNode, JSX } from 'react';
import { Link } from 'react-router';
import { BRAND_COLORS } from '../../contexts/ThemeContext';
import { Row, Col, Card, Typography, Badge, Space, Spin, Statistic, Alert, Button } from 'antd';
import {
  UserOutlined,
  BarChartOutlined,
  CheckCircleOutlined,
  TeamOutlined,
  CalendarOutlined,
  CommentOutlined,
  FileTextOutlined,
  SafetyOutlined,
} from '@ant-design/icons';
import { getHomeStats } from '../../api/stats';
import { useAcesso } from '../../contexts/AcessoContext';
import type { Capabilities } from '../../hooks/useCapabilities';
import { LinkDeTexto } from '../../components/LinkDeTexto';
import logger from '../../utils/logger';

const { Title, Text } = Typography;

type EscopoDosEventos = 'organizacao' | 'gerencias' | 'proprios';

/** Stats type */
interface StatsType {
  pendingApprovals: number;
  myRequests: number;
  /** null: a pessoa não tem escopo de eventos (o backend devolve null); a tela esconde o número. */
  upcomingEvents: number | null;
  escopoDosEventos: EscopoDosEventos | null;
}

/** Home stats API response */
interface HomeStatsResponse {
  pending_approvals?: number | null;
  my_requests?: number | null;
  upcoming_events?: number | null;
  upcoming_events_escopo?: EscopoDosEventos | null;
}

/** Valor de KPI quando os números não carregaram: nunca 0, que pareceria real. */
const SEM_NUMERO = '—';

/**
 * De quem são os "Eventos futuros": o alcance que o servidor informa (`HomeStatsView`). Sem ele, só o que o acesso
 * diz com certeza: o superusuário e o DAT contam a organização; quem cria sem aprovar, as gerências onde atua.
 */
const EVENTOS_FUTUROS: Record<EscopoDosEventos, string> = {
  organizacao: 'Eventos futuros da organização',
  gerencias: 'Eventos futuros das suas gerências',
  proprios: 'Seus eventos futuros',
};

function rotuloDosEventosFuturos(
  escopo: EscopoDosEventos | null | undefined,
  caps: Capabilities,
  ehSuperusuario: boolean,
): string {
  if (escopo) return EVENTOS_FUTUROS[escopo];
  if (ehSuperusuario || caps.canManageAdminRegistries) return EVENTOS_FUTUROS.organizacao;
  if (caps.canCreateSolicitation && !caps.canAccessApprovals) return EVENTOS_FUTUROS.gerencias;
  return 'Eventos futuros';
}

/** Access card props */
interface AccessCardProps {
  icon: ReactNode;
  title: string;
  description: string;
  link?: string;
  badge?: number | undefined;
  disabled?: boolean;
}

/**
 * Card de acesso rápido
 */
function AccessCard({ icon, title, description, link, badge, disabled = false }: AccessCardProps): JSX.Element {
  const cardContent = (
    <Card
      hoverable={!disabled}
      style={{
        height: '100%',
        opacity: disabled ? 0.5 : 1,
        cursor: disabled ? 'not-allowed' : 'pointer',
      }}
    >
      <Space direction="vertical" size="middle" style={{ width: '100%' }}>
        <div className="flex justify-between items-center">
          <div style={{ fontSize: '32px', color: BRAND_COLORS.primaryDark }}>
            {icon}
          </div>
          {badge !== undefined && (
            <Badge count={badge} overflowCount={999} style={{ backgroundColor: '#52c41a' }} />
          )}
        </div>
        <div>
          <Title level={5} className="mb-1">{title}</Title>
          <Text type="secondary">{description}</Text>
        </div>
      </Space>
    </Card>
  );

  if (disabled || !link) {
    return cardContent;
  }

  return <Link to={link} className="block h-full">{cardContent}</Link>;
}

export default function HomePage(): JSX.Element {
  // PR 7 das permissões: cada cartão segue a policy da rota para onde leva (E1/E2, dono 15/10).
  const { caps, ehSuperusuario } = useAcesso();
  const [loading, setLoading] = useState<boolean>(true);
  // null enquanto não carregou ou se a carga falhou: a tela mostra "—", nunca 0.
  const [stats, setStats] = useState<StatsType | null>(null);
  const [erroStats, setErroStats] = useState<boolean>(false);

  const carregarStats = useCallback(async (): Promise<void> => {
    try {
      // Usuário e policies já vêm do App (AcessoContext); aqui só as estatísticas.
      const statsData = (await getHomeStats()) as HomeStatsResponse;
      setStats({
        pendingApprovals: statsData.pending_approvals ?? 0,
        myRequests: statsData.my_requests ?? 0,
        upcomingEvents: statsData.upcoming_events ?? null,
        escopoDosEventos: statsData.upcoming_events_escopo ?? null,
      });
      setErroStats(false);
    } catch (error) {
      logger.error('Erro ao carregar dados:', error);
      setStats(null);
      setErroStats(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void carregarStats();
  }, [carregarStats]);

  if (loading) {
    return (
      <div className="p-6 text-center">
        <Spin size="large" tip="Carregando..." />
      </div>
    );
  }

  // E3: "Gerenciamento de Usuários" e "Dashboard Geral" continuam só do superusuário.
  const isAdmin = ehSuperusuario;
  const canAccessApprovals = caps.canAccessApprovals;
  // E2: "Dashboard Equipe" leva a /dashboards/equipe (view_team_dashboard).
  const podeVerDesempenho = caps.canViewTeamDashboard;
  // E1: "Nova Solicitação" e o KPI "Meus pedidos" seguem create_solicitation.
  const podeCriarSolicitacao = caps.canCreateSolicitation;

  // Os cartões levam o nome do menu; os de uso diário vêm primeiro.
  const cartoes: Array<AccessCardProps & { link: string }> = [
    {
      icon: <CalendarOutlined />,
      title: 'Meus Eventos',
      description: podeCriarSolicitacao
        ? 'Os eventos que você criou e os de que participa.'
        : 'Eventos aprovados em que você participa.',
      link: '/solicitacoes/meus-eventos',
    },
    ...(podeCriarSolicitacao
      ? [
          {
            icon: <FileTextOutlined />,
            title: 'Nova Solicitação',
            description: 'Criar uma nova solicitação de evento.',
            link: '/solicitacoes/nova',
          },
        ]
      : []),
    // DAT, Controle e Superintendência.
    ...(canAccessApprovals
      ? [
          {
            icon: <CheckCircleOutlined />,
            title: 'Aprovações',
            description: 'Revisar e aprovar solicitações pendentes.',
            link: '/aprovacoes',
            badge: stats?.pendingApprovals,
          },
        ]
      : []),
    // Relacionamento: mesma policy da rota /relacionamento/demandas (access_demandas_municipio).
    ...(caps.canAccessDemandasMunicipio
      ? [
          {
            icon: <CommentOutlined />,
            title: 'Demandas dos municípios',
            description: caps.canManageDemandasMunicipio
              ? 'Registre e acompanhe o que os municípios pedem e relatam.'
              : 'Acompanhe o que os municípios pedem e relatam.',
            link: '/relacionamento/demandas',
          },
        ]
      : []),
    ...(podeVerDesempenho
      ? [
          {
            icon: <TeamOutlined />,
            title: 'Dashboard Equipe',
            description: 'Monitorar métricas e desempenho da equipe.',
            link: '/dashboards/equipe',
          },
        ]
      : []),
    ...(isAdmin
      ? [
          {
            icon: <BarChartOutlined />,
            title: 'Dashboard Geral',
            description: 'Visualizar relatórios detalhados e métricas do sistema.',
            link: '/dashboards',
          },
          {
            icon: <UserOutlined />,
            title: 'Gerenciamento de Usuários',
            description: 'Gerenciar usuários e lotação.',
            link: '/dat/admin/usuarios',
          },
        ]
      : []),
  ];

  return (
    <div className="p-6">
      <div className="mb-6">
        <Title level={2}>Página Inicial</Title>
        <Text type="secondary">
          Atalhos e números resumidos para suas tarefas diárias.
        </Text>
      </div>

      {erroStats && (
        <Alert
          type="warning"
          showIcon
          className="mb-6"
          message="Não foi possível carregar os números da Página Inicial. Os atalhos continuam funcionando."
          action={
            <Button size="small" onClick={() => void carregarStats()}>
              Tentar de novo
            </Button>
          }
        />
      )}

      {/* Sem nenhum número para a pessoa, o cartão não aparece vazio. */}
      {(stats?.upcomingEvents !== null || podeCriarSolicitacao || canAccessApprovals) && (
        <Card>
          <Title level={4} className="mb-4">
            Resumo Rápido
          </Title>
          <Row gutter={[16, 16]}>
            {stats?.upcomingEvents !== null && (
              <Col xs={24} sm={8}>
                <Statistic
                  title={rotuloDosEventosFuturos(stats?.escopoDosEventos, caps, ehSuperusuario)}
                  value={stats?.upcomingEvents ?? SEM_NUMERO}
                  prefix={<SafetyOutlined />}
                />
              </Col>
            )}
            {podeCriarSolicitacao && (
              <Col xs={24} sm={8}>
                <Statistic
                  title="Meus pedidos"
                  value={stats?.myRequests ?? SEM_NUMERO}
                  prefix={<FileTextOutlined />}
                />
              </Col>
            )}
            {canAccessApprovals && (
              <Col xs={24} sm={8}>
                <Statistic
                  title={<LinkDeTexto to="/aprovacoes">Aprovações Pendentes</LinkDeTexto>}
                  value={stats?.pendingApprovals ?? SEM_NUMERO}
                  prefix={<CheckCircleOutlined />}
                  valueStyle={{ color: '#cf1322' }}
                />
              </Col>
            )}
          </Row>
        </Card>
      )}

      <Title level={4} className="mt-6 mb-4">
        Atalhos
      </Title>
      <Row gutter={[16, 16]}>
        {cartoes.map((cartao) => (
          <Col xs={24} sm={12} md={8} key={cartao.link}>
            <AccessCard {...cartao} />
          </Col>
        ))}
      </Row>
    </div>
  );
}
