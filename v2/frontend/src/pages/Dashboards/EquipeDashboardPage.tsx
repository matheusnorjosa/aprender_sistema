/**
 * Dashboard da Equipe - Métricas de Desempenho
 *
 * Issue #190: Dashboard React consumindo endpoints /api/metrics/team/*
 * - Seção 1: Produtividade (cards + filtro de período)
 * - Seção 2: Ranking de Formadores (bar chart + tabela com export)
 * - Seção 3: Qualidade (cards com thresholds visuais)
 *
 * RBAC: policy view_team_dashboard (Diretoria e DAT) na rota (AppRoutes.tsx) e nos três endpoints
 *
 * Sem rolagem horizontal (G30): o Detalhamento é o ResponsiveTable (horas a partir de lg,
 * municípios de xl; o que some vai para a linha expandida) e os controles do cabeçalho quebram linha.
 */

import { useState, useEffect, useCallback, type JSX } from 'react';
import {
  Card,
  Row,
  Col,
  Statistic,
  Button,
  Typography,
  Space,
  Progress,
  Divider,
  Select,
  Spin,
  Alert,
  Tag,
  message,
} from 'antd';
import ResponsiveTable, { VISIVEL_A_PARTIR, type ColunaResponsiva } from '../../components/ResponsiveTable';
import {
  RiseOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  ClockCircleOutlined,
  DownloadOutlined,
  TrophyOutlined,
  SyncOutlined,
  BarChartOutlined,
  SafetyOutlined,
} from '@ant-design/icons';
import logger from '../../utils/logger';
import { buildCsvRow } from '../../utils/csvSanitize';
import { contagem, numero } from '../../utils/formato';
import {
  getTeamProductivity,
  getTeamFormadores,
  getTeamQuality,
  type TeamProductivityData,
  type TeamFormadoresData,
  type TeamQualityData,
  type TeamFormadorRecord,
} from '../../api/teamMetrics';

const { Title, Text } = Typography;
const { Option } = Select;

/** O servidor manda também quantos foram publicados, que diz se o tempo de publicação tem base. */
interface ProdutividadeComBase extends TeamProductivityData {
  gcal_published?: number;
}

const SEM_DADOS = 'Sem dados';

/** Cartão de uma taxa com meta (quanto menor, melhor). `valor` nulo: nenhum evento no período. */
function CartaoDeTaxa({ titulo, valor, meta }: { titulo: string; valor: number | null; meta: number }): JSX.Element {
  const naMeta = valor !== null && valor <= meta;
  return (
    <Card bordered={false}>
      {valor === null ? (
        <Statistic title={titulo} value={SEM_DADOS} />
      ) : (
        <>
          <Statistic
            title={titulo}
            value={numero(valor, 1)}
            suffix="%"
            prefix={naMeta ? <CheckCircleOutlined /> : <CloseCircleOutlined />}
            valueStyle={{ color: naMeta ? '#237804' : '#cf1322' }}
          />
          <Progress percent={valor} status={naMeta ? 'success' : 'exception'} size="small" className="mt-2" />
        </>
      )}
      <Text type="secondary" style={{ fontSize: '12px' }}>Meta: ≤ {meta}%</Text>
    </Card>
  );
}

export default function EquipeDashboardPage(): JSX.Element {
  const [days, setDays] = useState<number>(7);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [productivityData, setProductivityData] = useState<ProdutividadeComBase | null>(null);
  const [formadoresData, setFormadoresData] = useState<TeamFormadoresData | null>(null);
  const [qualityData, setQualityData] = useState<TeamQualityData | null>(null);

  const loadAllMetrics = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const [prod, form, qual] = await Promise.all([
        getTeamProductivity(days),
        getTeamFormadores(days),
        getTeamQuality(days),
      ]);

      setProductivityData(prod);
      setFormadoresData(form);
      setQualityData(qual);
    } catch (err) {
      logger.error('Erro ao carregar métricas:', err);
      setError((err as Error).message);
      message.error('Erro ao carregar métricas da equipe');
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    void loadAllMetrics();
  }, [loadAllMetrics]);

  const handleExportCSV = () => {
    if (!formadoresData || !formadoresData.formadores) {
      message.warning('Nenhum dado para exportar');
      return;
    }

    // CSV headers
    const headers = ['Nome', 'Eventos', 'Horas Trabalhadas', 'Municípios Atendidos'];
    const rows = formadoresData.formadores.map((f) => [
      f.nome,
      f.eventos,
      String(f.horas_trabalhadas).replace('.', ','),
      f.municipios_atendidos,
    ]);

    // Gerar CSV (sanitizado contra formula injection — SEC-007)
    const csvContent = [
      buildCsvRow(headers),
      ...rows.map((row) => buildCsvRow(row)),
    ].join('\n');

    // A marca UTF-8 no começo: sem ela, o Excel quebra os acentos.
    const blob = new Blob(['\uFEFF', csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `formadores_ranking_${days}d.csv`;
    link.click();

    message.success(`CSV exportado (${contagem(rows.length, 'formador', 'formadores')})`);
  };

  // Média ou taxa sem nenhum evento na conta vem 0 do servidor: a tela diz "Sem dados", não 0.
  const temEventos = (productivityData?.events_created ?? 0) > 0;
  const temAprovados = (productivityData?.approval_rate ?? 0) > 0;
  const temPublicados = (productivityData?.gcal_published ?? 0) > 0;
  const erroGcal = productivityData?.gcal_error_rate ?? 0;

  // Columns for formadores table
  const formadoresColumns: ColunaResponsiva<TeamFormadorRecord>[] = [
    {
      title: '#',
      key: 'rank',
      responsive: VISIVEL_A_PARTIR.sm,
      width: 48,
      align: 'center',
      render: (_, __, index) => <Text type="secondary">{index + 1}</Text>,
    },
    {
      title: 'Nome',
      dataIndex: 'nome',
      key: 'nome',
      ellipsis: true,
    },
    {
      title: 'Eventos',
      dataIndex: 'eventos',
      key: 'eventos',
      width: 100, // o título e as setas de ordenar cabem sem partir a palavra
      align: 'right',
      sorter: (a, b) => b.eventos - a.eventos,
      render: (val: number) => <Text strong>{val}</Text>,
    },
    {
      title: 'Horas',
      dataIndex: 'horas_trabalhadas',
      key: 'horas',
      responsive: VISIVEL_A_PARTIR.lg,
      width: 80,
      align: 'right',
      sorter: (a, b) => b.horas_trabalhadas - a.horas_trabalhadas,
      render: (val: number) => `${val.toLocaleString('pt-BR')}h`,
    },
    {
      title: 'Municípios',
      dataIndex: 'municipios_atendidos',
      key: 'municipios',
      responsive: VISIVEL_A_PARTIR.xl,
      width: 120,
      align: 'right',
      sorter: (a, b) => b.municipios_atendidos - a.municipios_atendidos,
    },
  ];

  if (error) {
    return (
      <div className="p-6">
        <Alert
          message="Erro ao carregar dashboard"
          description={error}
          type="error"
          showIcon
        />
      </div>
    );
  }

  return (
    <section className="p-6" aria-labelledby="equipe-dashboard-title">
      {/* Header com filtro e export */}
      <header className="mb-6 flex justify-between items-center flex-wrap gap-4">
        <div>
          <Title level={2} id="equipe-dashboard-title">Dashboard da Equipe</Title>
          <Text type="secondary">
            Métricas de desempenho e produtividade
          </Text>
        </div>

        <Space wrap>
          <Select
            value={days}
            onChange={setDays}
            style={{ width: '100%', maxWidth: 150 }}
            disabled={loading}
          >
            <Option value={7}>Últimos 7 dias</Option>
            <Option value={15}>Últimos 15 dias</Option>
            <Option value={30}>Últimos 30 dias</Option>
          </Select>

          <Button
            type="primary"
            icon={<DownloadOutlined />}
            onClick={handleExportCSV}
            disabled={loading || !formadoresData}
          >
            Exportar CSV
          </Button>

          <Button
            icon={<SyncOutlined spin={loading} />}
            onClick={loadAllMetrics}
            disabled={loading}
          >
            Atualizar
          </Button>
        </Space>
      </header>

      {loading ? (
        <div className="text-center py-16">
          <Spin size="large" tip="Carregando métricas..." />
        </div>
      ) : (
        <>
          {/* SEÇÃO 1: PRODUTIVIDADE */}
          <section aria-label="Produtividade">
          <Title level={4} className="mt-6 mb-4">
            <BarChartOutlined /> Produtividade ({productivityData?.period || '7d'})
          </Title>

          <Row gutter={[16, 16]} className="mb-8">
            <Col xs={24} sm={12} md={8}>
              <Card bordered={false} style={{ background: 'linear-gradient(135deg, #1890ff 0%, #096dd9 100%)' }}>
                <Statistic
                  title={<span style={{ color: 'white' }}>Eventos Criados</span>}
                  value={productivityData?.events_created || 0}
                  groupSeparator="."
                  prefix={<RiseOutlined />}
                  valueStyle={{ color: 'white' }}
                />
              </Card>
            </Col>

            <Col xs={24} sm={12} md={8}>
              <Card bordered={false} style={{ background: 'linear-gradient(135deg, #722ed1 0%, #531dab 100%)' }}>
                <Statistic
                  title={<span style={{ color: 'white' }}>Tempo Médio até a Última Alteração</span>}
                  value={temAprovados ? numero(productivityData?.avg_approval_time_hours ?? 0, 1) : SEM_DADOS}
                  suffix={temAprovados ? 'h' : null}
                  prefix={<ClockCircleOutlined />}
                  valueStyle={{ color: 'white' }}
                />
                <Text style={{ color: 'white', fontSize: '12px' }}>Eventos aprovados: da criação à última alteração</Text>
              </Card>
            </Col>

            <Col xs={24} sm={12} md={8}>
              <Card bordered={false} style={{
                background: !temAprovados
                  ? 'linear-gradient(135deg, #6b7785 0%, #505965 100%)'
                  : erroGcal <= 5
                    ? 'linear-gradient(135deg, #52c41a 0%, #237804 100%)'
                    : 'linear-gradient(135deg, #f5222d 0%, #cf1322 100%)'
              }}>
                <Statistic
                  title={<span style={{ color: 'white' }}>Taxa de Erro GCal</span>}
                  value={temAprovados ? numero(erroGcal, 1) : SEM_DADOS}
                  suffix={temAprovados ? '%' : null}
                  prefix={!temAprovados ? null : erroGcal <= 5 ? <CheckCircleOutlined /> : <CloseCircleOutlined />}
                  valueStyle={{ color: 'white' }}
                />
                <Text style={{ color: 'white', fontSize: '12px' }}>Meta: ≤ 5%</Text>
              </Card>
            </Col>
          </Row>
          </section>

          {/* SEÇÃO 2: RANKING DE FORMADORES */}
          <section aria-label="Ranking de formadores">
          <Title level={4} className="mt-6 mb-4">
            <TrophyOutlined /> Top 10 Formadores ({formadoresData?.period || '30d'})
          </Title>

          <Row gutter={[16, 16]} className="mb-8">
            <Col xs={24} md={12}>
              <Card title="Ranking por Eventos" bordered={false}>
                <Space direction="vertical" style={{ width: '100%' }} size="middle">
                  {formadoresData?.formadores?.slice(0, 10).map((formador, index) => {
                    const maxEventos = formadoresData.formadores[0]?.eventos || 1;
                    const percent = (formador.eventos / maxEventos) * 100;

                    // Cores por posição
                    let barColor = '#1890ff';
                    if (index === 0) barColor = '#fadb14'; // Ouro
                    else if (index === 1) barColor = '#b7b7b7'; // Prata
                    else if (index === 2) barColor = '#d4734e'; // Bronze

                    return (
                      <div key={formador.id}>
                        <div className="flex justify-between gap-2 mb-1">
                          <Space>
                            <Tag color={index < 3 ? 'gold' : 'default'}>{index + 1}º</Tag>
                            <Text>{formador.nome}</Text>
                          </Space>
                          <Text strong className="shrink-0 whitespace-nowrap">{contagem(formador.eventos, 'evento', 'eventos')}</Text>
                        </div>
                        <Progress
                          percent={percent}
                          strokeColor={barColor}
                          showInfo={false}
                        />
                      </div>
                    );
                  })}
                </Space>
              </Card>
            </Col>

            <Col xs={24} md={12}>
              <Card title="Detalhamento" bordered={false}>
                <ResponsiveTable<TeamFormadorRecord>
                  nomeDaLinha={(formador) => formador.nome}
                  dataSource={formadoresData?.formadores || []}
                  rowKey="id"
                  pagination={{ pageSize: 5, size: 'small' }}
                  size="small"
                  columns={formadoresColumns}
                />
              </Card>
            </Col>
          </Row>
          </section>

          {/* SEÇÃO 3: QUALIDADE */}
          <section aria-label="Qualidade do processo">
          <Title level={4} className="mt-6 mb-4">
            <SafetyOutlined /> Qualidade do Processo ({qualityData?.period || '30d'})
          </Title>

          <Row gutter={[16, 16]}>
            <Col xs={24} sm={12} md={6}>
              <CartaoDeTaxa titulo="Taxa de Rejeição" valor={temEventos ? (qualityData?.rejection_rate ?? null) : null} meta={10} />
            </Col>

            <Col xs={24} sm={12} md={6}>
              {/* O servidor só procura a palavra "conflict" nas observações: o número não mede conflito de agenda. */}
              <Card bordered={false}>
                <Statistic title="Taxa de Conflitos" value="Sem medição" />
                <Text type="secondary" className="block mt-2" style={{ fontSize: '12px' }}>
                  O sistema ainda não conta os conflitos de agenda
                </Text>
              </Card>
            </Col>

            <Col xs={24} sm={12} md={6}>
              <CartaoDeTaxa titulo="Taxa de Re-trabalho" valor={temEventos ? (qualityData?.rework_rate ?? null) : null} meta={15} />
            </Col>

            <Col xs={24} sm={12} md={6}>
              <Card bordered={false}>
                <Statistic
                  title="Tempo Médio até a Sincronização"
                  value={temPublicados ? numero(qualityData?.avg_publish_time_minutes ?? 0, 1) : SEM_DADOS}
                  suffix={temPublicados ? 'min' : null}
                  prefix={<ClockCircleOutlined />}
                />
                <Text type="secondary" className="block mt-2" style={{ fontSize: '12px' }}>
                  Eventos publicados: da última alteração à última sincronização com o Google
                </Text>
              </Card>
            </Col>
          </Row>

          </section>

          {/* Footer com timestamp */}
          <Divider />
          <Text type="secondary" style={{ fontSize: '12px' }}>
            Última atualização: {new Date().toLocaleString('pt-BR')}
          </Text>
        </>
      )}
    </section>
  );
}
