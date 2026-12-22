/**
 * Dashboard de Compras - DAT
 *
 * Métricas de municípios atendidos, volumes por coleção/produto e ranking de compras.
 *
 * Sem rolagem horizontal (G30): as tabelas são o ResponsiveTable (o que some vai para a linha
 * expandida) e os 5 cartões de indicador só ficam lado a lado a partir de 1600 px (em 1/6 da
 * largura, o título era cortado).
 *
 * Quem tem só `view_compras_pendencias` (o Controle; decisão do dono, 09/11/2026) vê a tela como
 * "Pendências de compras": sem pedir o dashboard agregado (403 para ele) e sem os blocos dele.
 * Os filtros ficam: leem `/options/*`, abertos a quem está logado, e o servidor das pendências
 * aceita os mesmos.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import {
  Alert,
  Button,
  Card,
  Col,
  Empty,
  Grid,
  Progress,
  Row,
  Select,
  Space,
  Spin,
  Tag,
  Typography,
} from 'antd';
import ResponsiveTable, { VISIVEL_A_PARTIR, type ColunaResponsiva } from '../../components/ResponsiveTable';
import {
  AppstoreOutlined,
  BookOutlined,
  CheckCircleOutlined,
  DownloadOutlined,
  EnvironmentOutlined,
  InboxOutlined,
  ReloadOutlined,
  ShoppingCartOutlined,
} from '@ant-design/icons';
import {
  getComprasDashboard,
  getComprasPendencias,
  getProdutosOptions,
  getProjetosOptions,
  type CompraPendenteItem,
  type ComprasDashboardData,
  type ComprasPendenciasResponse,
} from '../../api/datModule';
import { UF_OPTIONS } from '../../constants';
import { useAcesso } from '../../contexts/AcessoContext';
import { buildCsvRow } from '../../utils/csvSanitize';
import { opcoesDeAno } from '../../utils/anos';
import { contagem } from '../../utils/formato';
import './ComprasDashboardPage.css';

const { Title, Text } = Typography;

interface OptionItem {
  id: number;
  nome: string;
}

interface BarListProps {
  data: Array<Record<string, string | number>>;
  labelKey: string;
  valueKey: string;
  percentKey?: string;
  color: string;
  colorScale?: (percent: number, value: number, label: string) => string;
  valueFormatter?: (value: number) => string;
  emptyLabel: string;
}

const toNumber = (value: unknown): number => {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value.trim() !== '') return Number(value);
  return 0;
};

const formatNumber = (value: unknown): string =>
  toNumber(value).toLocaleString('pt-BR');

const formatDate = (value: string | null): string => {
  if (!value) return '-';
  return new Date(`${value}T00:00:00`).toLocaleDateString('pt-BR');
};

function BarList({
  data,
  labelKey,
  valueKey,
  percentKey,
  color,
  colorScale,
  valueFormatter = formatNumber,
  emptyLabel,
}: BarListProps): JSX.Element {
  if (!data || data.length === 0) {
    return <Empty description={emptyLabel} />;
  }

  const maxValue = Math.max(...data.map((item) => toNumber(item[valueKey])), 1);

  return (
    <div className="bar-list">
      {data.map((item) => {
        const value = toNumber(item[valueKey]);
        const percent = Math.max(2, Math.round((value / maxValue) * 100));
        const label = String(item[labelKey] ?? 'Sem nome');
        const percentValue = percentKey ? toNumber(item[percentKey]) : null;

        const fillColor = colorScale ? colorScale(percent, value, label) : color;

        return (
          <div className="bar-row" key={`${label}-${value}`}>
            <div className="bar-label">{label}</div>
            <div className="bar-track">
              <div className="bar-fill" style={{ width: `${percent}%`, background: fillColor }} />
            </div>
            <div className="bar-value">
              {valueFormatter(value)}
              {percentValue !== null && percentValue > 0 ? ` (${formatNumber(percentValue)}%)` : ''}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function MiniBars({
  data,
  labelKey,
  valueKey,
}: {
  data: Array<Record<string, string | number>>;
  labelKey: string;
  valueKey: string;
}): JSX.Element {
  if (!data || data.length === 0) {
    return <Empty description="Sem dados para o período" />;
  }

  const maxValue = Math.max(...data.map((item) => toNumber(item[valueKey])), 1);

  return (
    <div className="mini-bars">
      {data.map((item) => {
        const value = toNumber(item[valueKey]);
        const height = Math.max(8, Math.round((value / maxValue) * 160));
        const label = String(item[labelKey] ?? '');

        return (
          <div className="mini-bar" key={`${label}-${value}`}>
            <div className="mini-bar-value">{formatNumber(value)}</div>
            <div className="mini-bar-fill" style={{ height }} />
            <div className="mini-bar-label">{label}</div>
          </div>
        );
      })}
    </div>
  );
}

/** Os anos do mais antigo ao mais novo; a compra sem ano de uso (nulo no servidor) vai no fim, com nome. */
function porAnoDeUso(data: ComprasDashboardData['por_ano']): ComprasDashboardData['por_ano'] {
  return [...data]
    .sort((a, b) => (toNumber(a['ano_uso']) || Infinity) - (toNumber(b['ano_uso']) || Infinity))
    .map((item) => ({ ...item, ano_uso: item['ano_uso'] || 'Sem ano' }));
}

const percentColorScale = (percent: number): string => {
  if (percent < 20) return '#e03131';
  if (percent < 40) return '#f08c00';
  if (percent < 60) return '#f2c94c';
  if (percent < 80) return '#74c0fc';
  return '#2f9e44';
};

function PercentLegend(): JSX.Element {
  const labels = ['0-20%', '20-40%', '40-60%', '60-80%', '80-100%'];
  const colors = ['#e03131', '#f08c00', '#f2c94c', '#74c0fc', '#2f9e44'];
  return (
    <div className="percent-legend">
      <Text type="secondary" className="percent-legend-label">Percentual</Text>
      <div className="percent-legend-bar">
        {colors.map((color, idx) => (
          <div key={color} className="percent-legend-segment" style={{ background: color }}>
            <span>{labels[idx]}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function ComprasDashboardPage(): JSX.Element {
  const telas = Grid.useBreakpoint();
  const veDashboard = useAcesso().caps.canViewComprasDashboard;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<ComprasDashboardData | null>(null);
  const [pendencias, setPendencias] = useState<ComprasPendenciasResponse | null>(null);

  const [projetos, setProjetos] = useState<OptionItem[]>([]);
  const [produtos, setProdutos] = useState<OptionItem[]>([]);

  const [filters, setFilters] = useState({
    uf: undefined as string | undefined,
    ano_uso: undefined as number | undefined,
    projeto: undefined as number | undefined,
    produto: undefined as number | undefined,
    tipo_compra: undefined as string | undefined,
  });

  // Os filtros ficam na tela durante a carga: só a resposta da última escolha vale.
  const ultimaCarga = useRef(0);

  const loadDashboard = useCallback(async () => {
    const carga = ++ultimaCarga.current;
    setLoading(true);
    setError(null);

    try {
      const dashboardParams: Record<string, string | number> = {};
      if (filters['uf']) dashboardParams['uf'] = filters['uf'];
      if (filters['ano_uso']) dashboardParams['ano_uso'] = filters['ano_uso'];
      if (filters.projeto) dashboardParams['projeto_id'] = filters.projeto;
      if (filters.produto) dashboardParams['produto_id'] = filters.produto;
      if (filters['tipo_compra']) dashboardParams['tipo_compra'] = filters['tipo_compra'];

      // As pendências seguem os mesmos filtros dos KPIs (o servidor aceita os mesmos).
      // Sem o dashboard, nem o pede: o 403 derrubaria a tela inteira.
      const [dashboardResponse, pendenciasResponse] = await Promise.all([
        veDashboard ? getComprasDashboard(dashboardParams) : Promise.resolve(null),
        getComprasPendencias(dashboardParams),
      ]);
      if (carga !== ultimaCarga.current) return;
      setData(dashboardResponse);
      setPendencias(pendenciasResponse);
    } catch (err) {
      if (carga !== ultimaCarga.current) return;
      setError((err as Error).message || (veDashboard ? 'Erro ao carregar dashboard' : 'Erro ao carregar pendências'));
      setData(null);
      setPendencias(null);
    } finally {
      if (carga === ultimaCarga.current) setLoading(false);
    }
  }, [filters, veDashboard]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    const loadOptions = async () => {
      try {
        const [projData, prodData] = await Promise.all([
          getProjetosOptions(),
          getProdutosOptions(),
        ]);
        setProjetos(projData || []);
        setProdutos((prodData || []) as unknown as OptionItem[]);
      } catch (_error) {
        // Sem opções não bloqueia dashboard
      }
    };
    void loadOptions();
  }, []);

  const anoOptions = useMemo(() => opcoesDeAno(undefined, 'decrescente'), []);

  const tipoCompraOptions = [
    { label: 'Primeira compra', value: 'primeira' },
    { label: 'Compra adicional 1', value: 'adicional_1' },
    { label: 'Compra adicional 2', value: 'adicional_2' },
    { label: 'Compra adicional 3', value: 'adicional_3' },
  ];

  const topMunicipiosColumns: ColunaResponsiva<Record<string, string | number>>[] = [
    {
      title: 'Município',
      dataIndex: 'municipio',
      key: 'municipio',
      render: (value: string, record) => (
        <Space>
          <Tag color="blue">{String(record['uf'] || '-')}</Tag>
          <Text strong>{value}</Text>
        </Space>
      ),
    },
    {
      title: 'Itens',
      dataIndex: 'quantidade',
      key: 'quantidade',
      width: 80,
      align: 'right',
      render: (value: number) => formatNumber(value),
    },
    {
      title: 'Entregues',
      dataIndex: 'entregues',
      key: 'entregues',
      responsive: VISIVEL_A_PARTIR.md,
      width: 96,
      align: 'right',
      render: (value: number) => formatNumber(value),
    },
    {
      title: 'Compras',
      dataIndex: 'compras',
      key: 'compras',
      responsive: VISIVEL_A_PARTIR.lg,
      width: 88,
      align: 'right',
      render: (value: number) => formatNumber(value),
    },
    {
      title: 'Comparativo',
      key: 'comparativo',
      responsive: VISIVEL_A_PARTIR.xl,
      render: (_: unknown, record) => {
        const maxQuantidade = Math.max(
          ...(data?.top_municipios || []).map((item) => toNumber(item['quantidade'])),
          1
        );
        const percent = Math.round((toNumber(record['quantidade']) / maxQuantidade) * 100);

        return (
          <Progress
            percent={percent}
            showInfo={false}
            strokeColor="#20c997"
            size="small"
          />
        );
      },
    },
  ];

  const pendenciasColumns: ColunaResponsiva<CompraPendenteItem>[] = [
    {
      title: 'Município',
      dataIndex: 'municipio',
      key: 'municipio',
      render: (value: string, record) => (
        <>
          <Space>
            <Tag color="gold">{record.uf}</Tag>
            <Text strong>{value}</Text>
          </Space>
          {/* A linha é do par: sem a coluna Projeto (abaixo de md), o projeto vai embaixo do município. */}
          {!telas.md && <Text type="secondary" className="block">{record.projeto}</Text>}
        </>
      ),
    },
    {
      title: 'Projeto',
      dataIndex: 'projeto',
      key: 'projeto',
      responsive: VISIVEL_A_PARTIR.md,
      ellipsis: true,
    },
    {
      title: 'Itens',
      dataIndex: 'total_itens',
      key: 'total_itens',
      responsive: VISIVEL_A_PARTIR.sm,
      width: 80,
      align: 'right',
      render: (value: number) => formatNumber(value),
    },
    {
      title: 'Compras',
      dataIndex: 'total_compras',
      key: 'total_compras',
      responsive: VISIVEL_A_PARTIR.lg,
      width: 88,
      align: 'right',
      render: (value: number) => formatNumber(value),
    },
    {
      title: 'Última compra',
      dataIndex: 'ultima_compra',
      key: 'ultima_compra',
      responsive: VISIVEL_A_PARTIR.lg,
      width: 120,
      align: 'right',
      render: (value: string | null) => formatDate(value),
    },
  ];

  const handleExportPendenciasCsv = () => {
    if (!pendencias || pendencias.pendentes.length === 0) return;

    const header = [
      'ID do município',
      'Município',
      'UF',
      'ID do projeto',
      'Projeto',
      'Itens',
      'Compras',
      'Última compra',
    ];

    // Sanitiza contra formula injection e aplica quoting RFC-4180 (SEC-007).
    const lines = pendencias.pendentes.map((item) =>
      buildCsvRow([
        item.municipio_id,
        item.municipio,
        item.uf,
        item.projeto_id,
        item.projeto,
        item.total_itens,
        item.total_compras,
        item.ultima_compra ?? '',
      ], ';')
    );

    const csv = `${buildCsvRow(header, ';')}\n${lines.join('\n')}`;
    // A marca UTF-8 no começo: sem ela, o Excel quebra os acentos.
    const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute(
      'download',
      `municipios-pendentes-agendamento-${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(url);
  };

  return (
    <section className="compras-dashboard p-6" aria-labelledby="compras-dashboard-title">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <Title level={2} id="compras-dashboard-title">
            {veDashboard ? 'Dashboard de Compras' : 'Pendências de compras'}
          </Title>
          <Text type="secondary">
            {veDashboard
              ? 'Municípios atendidos, volumes de livros e ranking de compras.'
              : 'Municípios com compra e ainda sem evento agendado.'}
          </Text>
        </div>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={loadDashboard}>
            Atualizar
          </Button>
        </Space>
      </header>

      <Card className="chart-card mb-6" bordered={false}>
        <Row gutter={[16, 16]}>
          <Col xs={24} sm={12} md={6}>
            <Select
              style={{ width: '100%' }}
              placeholder="UF"
              allowClear
              value={filters.uf}
              onChange={(value) => setFilters((prev) => ({ ...prev, uf: value }))}
              options={UF_OPTIONS}
              showSearch
            />
          </Col>
          <Col xs={24} sm={12} md={6}>
            <Select
              style={{ width: '100%' }}
              placeholder="Ano de Uso"
              allowClear
              value={filters.ano_uso}
              onChange={(value) => setFilters((prev) => ({ ...prev, ano_uso: value }))}
              options={anoOptions}
              virtual={false}
            />
          </Col>
          <Col xs={24} sm={12} md={6}>
            <Select
              style={{ width: '100%' }}
              placeholder="Projeto"
              allowClear
              showSearch
              optionFilterProp="label"
              value={filters.projeto}
              onChange={(value) => setFilters((prev) => ({ ...prev, projeto: value }))}
              options={projetos.map((item) => ({ label: item.nome, value: item.id }))}
            />
          </Col>
          <Col xs={24} sm={12} md={6}>
            <Select
              style={{ width: '100%' }}
              placeholder="Produto"
              allowClear
              showSearch
              optionFilterProp="label"
              value={filters.produto}
              onChange={(value) => setFilters((prev) => ({ ...prev, produto: value }))}
              options={produtos.map((item) => ({ label: item.nome, value: item.id }))}
            />
          </Col>
          <Col xs={24} sm={12} md={6}>
            <Select
              style={{ width: '100%' }}
              placeholder="Tipo de Compra"
              allowClear
              value={filters.tipo_compra}
              onChange={(value) => setFilters((prev) => ({ ...prev, tipo_compra: value }))}
              options={tipoCompraOptions}
            />
          </Col>
        </Row>
      </Card>

      {error ? (
        <Alert
          message={veDashboard ? 'Erro ao carregar dashboard' : 'Erro ao carregar pendências'}
          description={error}
          type="error"
          showIcon
          action={(
            <Button size="small" onClick={loadDashboard} icon={<ReloadOutlined />}>
              Tentar novamente
            </Button>
          )}
        />
      ) : (
      <Spin
        size="large"
        spinning={loading}
        tip={veDashboard ? 'Carregando dashboard...' : 'Carregando pendências...'}
      >
      {!pendencias ? (
        // Primeira carga (ou a que vem depois de um erro): só o espaço do carregando.
        <div className="min-h-96" />
      ) : (
      <>
      {data && (
        <Row gutter={[16, 16]} className="mb-6">
          <Col xs={24} sm={12} md={8} xxl={4}>
            <Card className="kpi-card kpi-1" bordered={false}>
              <div className="flex items-center justify-between">
                <div>
                  <div className="kpi-title">Municípios atendidos</div>
                  <div className="kpi-value">{formatNumber(data.kpis.municipios_atendidos)}</div>
                  {data.kpis.total_municipios_referencia ? (
                    <div className="kpi-subtitle">
                      de {formatNumber(data.kpis.total_municipios_referencia)} ({formatNumber(data.kpis.cobertura_percentual)}%)
                    </div>
                  ) : null}
                </div>
                <EnvironmentOutlined className="kpi-icon" />
              </div>
            </Card>
          </Col>
          <Col xs={24} sm={12} md={8} xxl={4}>
            <Card className="kpi-card kpi-2" bordered={false}>
              <div className="flex items-center justify-between">
                <div>
                  <div className="kpi-title">Livros comprados</div>
                  <div className="kpi-value">{formatNumber(data.kpis.total_itens)}</div>
                </div>
                <BookOutlined className="kpi-icon" />
              </div>
            </Card>
          </Col>
          <Col xs={24} sm={12} md={8} xxl={4}>
            <Card className="kpi-card kpi-3" bordered={false}>
              <div className="flex items-center justify-between">
                <div>
                  <div className="kpi-title">Entregues / Vendidos</div>
                  <div className="kpi-value">{formatNumber(data.kpis.total_entregue)}</div>
                </div>
                <CheckCircleOutlined className="kpi-icon" />
              </div>
            </Card>
          </Col>
          <Col xs={24} sm={12} md={8} xxl={4}>
            <Card className="kpi-card kpi-4" bordered={false}>
              <div className="flex items-center justify-between">
                <div>
                  <div className="kpi-title">Disponível</div>
                  <div className="kpi-value">{formatNumber(data.kpis.total_disponivel)}</div>
                </div>
                <InboxOutlined className="kpi-icon" />
              </div>
            </Card>
          </Col>
          <Col xs={24} sm={12} md={8} xxl={4}>
            <Card className="kpi-card kpi-5" bordered={false}>
              <div className="flex items-center justify-between">
                <div>
                  <div className="kpi-title">Coleções ativas</div>
                  <div className="kpi-value">{formatNumber(data.kpis.colecoes_diferentes)}</div>
                </div>
                <AppstoreOutlined className="kpi-icon" />
              </div>
            </Card>
          </Col>
        </Row>
      )}

      <Card
        className="chart-card mb-6"
        bordered={false}
        title={(
          <Space>
            <EnvironmentOutlined />
            <span className="chart-title">Municípios pendentes de agendamento</span>
          </Space>
        )}
        extra={(
          <Button
            icon={<DownloadOutlined />}
            onClick={handleExportPendenciasCsv}
            disabled={loading || pendencias.pendentes.length === 0}
          >
            Exportar CSV
          </Button>
        )}
      >
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          <Text type="secondary">
            {contagem(
              pendencias.total_com_compra,
              'par de município e projeto com compra',
              'pares de município e projeto com compra',
            )}
            {' · '}{formatNumber(pendencias.total_com_evento)} com evento ·{' '}
            <Text strong>{contagem(pendencias.total_pendentes, 'pendente', 'pendentes')}</Text>
            {' '}({formatNumber(pendencias.percentual_pendentes)}%)
          </Text>
          <ResponsiveTable<CompraPendenteItem>
            dataSource={pendencias.pendentes}
            columns={pendenciasColumns}
            nomeDaLinha={(item) => `${item.municipio} - ${item.uf} · ${item.projeto}`}
            rowKey={(record) => `${record.municipio_id}-${record.projeto_id}`}
            pagination={{ pageSize: 10, showSizeChanger: false }}
            locale={{ emptyText: 'Sem pendências para os filtros selecionados' }}
          />
        </Space>
      </Card>

      {data && (
        <>
          <Row gutter={[16, 16]} className="mb-6">
            <Col xs={24} lg={12}>
              <Card className="chart-card" bordered={false} title={(
                <Space>
                  <ShoppingCartOutlined />
                  <span className="chart-title">Quantidade por Coleção</span>
                </Space>
              )}>
                <BarList
                  data={data.por_colecao}
                  labelKey="colecao"
                  valueKey="quantidade"
                  percentKey="percentual"
                  color="linear-gradient(90deg, #339af0, #20c997)"
                  emptyLabel="Sem dados de coleção"
                />
              </Card>
            </Col>
            <Col xs={24} lg={12}>
              <Card className="chart-card" bordered={false} title={(
                <Space>
                  <BookOutlined />
                  <span className="chart-title">Top Produtos (o que compram mais)</span>
                </Space>
              )}>
                <BarList
                  data={data.top_produtos}
                  labelKey="produto"
                  valueKey="quantidade"
                  percentKey="percentual"
                  color="linear-gradient(90deg, #ff6b6b, #f06595)"
                  emptyLabel="Sem dados de produtos"
                />
              </Card>
            </Col>
          </Row>

          <Row gutter={[16, 16]} className="mb-6">
            <Col xs={24} lg={14}>
              <Card className="chart-card" bordered={false} title={(
                <Space>
                  <EnvironmentOutlined />
                  <span className="chart-title">Quem compra mais (Municípios)</span>
                </Space>
              )}>
                <ResponsiveTable<Record<string, string | number>>
                  dataSource={data.top_municipios}
                  columns={topMunicipiosColumns}
                  nomeDaLinha={(item) => `${String(item['municipio'])} - ${String(item['uf'])}`}
                  rowKey={(record) => `${record['municipio']}-${record['uf']}`}
                  pagination={false}
                />
              </Card>
            </Col>
            <Col xs={24} lg={10}>
              <Card className="chart-card" bordered={false} title={(
                <Space>
                  <AppstoreOutlined />
                  <span className="chart-title">Compras por Ano de Uso</span>
                </Space>
              )}>
                <MiniBars data={porAnoDeUso(data.por_ano)} labelKey="ano_uso" valueKey="quantidade" />
                <div className="legend-line mt-4">
                  <span className="legend-dot" />
                  <span>Distribuição anual do volume comprado</span>
                </div>
              </Card>
            </Col>
          </Row>

          <Row gutter={[16, 16]}>
            <Col xs={24} lg={12}>
              <Card className="chart-card" bordered={false} title={(
                <Space>
                  <EnvironmentOutlined />
                  <span className="chart-title">Quem compra mais vezes</span>
                </Space>
              )}>
                <BarList
                  data={data.top_frequencia}
                  labelKey="municipio"
                  valueKey="compras"
                  color="linear-gradient(90deg, #20c997, #12b886)"
                  colorScale={percentColorScale}
                  emptyLabel="Sem dados de frequência"
                  valueFormatter={(value) => contagem(value, 'compra', 'compras')}
                />
                <PercentLegend />
              </Card>
            </Col>
            <Col xs={24} lg={12}>
              <Card className="chart-card" bordered={false} title={(
                <Space>
                  <AppstoreOutlined />
                  <span className="chart-title">Tipo de Compra</span>
                </Space>
              )}>
                <BarList
                  data={data.por_tipo_compra}
                  labelKey="tipo_compra"
                  valueKey="quantidade"
                  color="linear-gradient(90deg, #ffa94d, #ff922b)"
                  emptyLabel="Sem dados de tipo de compra"
                />
              </Card>
            </Col>
          </Row>
        </>
      )}
      </>
      )}
      </Spin>
      )}
    </section>
  );
}
