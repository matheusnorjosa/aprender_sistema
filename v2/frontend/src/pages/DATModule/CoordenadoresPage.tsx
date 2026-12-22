/**
 * DAT Module - Gestão de Coordenadores
 *
 * Issue #303: Refactored - extracted constants, columns, and helpers to ./Coordenadores/
 *
 * Interface de gestão de coordenadores e suas áreas de atuação.
 * Alocação por área, projetos e municípios, visualização de carga de trabalho.
 *
 * Sem rolagem horizontal (G30): a vista Lista é o ResponsiveTable (colunas por prioridade em
 * ./Coordenadores/columns); no cartão e em "Por área", a área longa quebra linha em vez de ser
 * cortada; o cabeçalho e a barra de botões dos filtros quebram linha.
 */

import { useState, useEffect, useCallback, useMemo, useRef, type JSX } from 'react';
import { useTableFilters, type TableFilterParams } from '../../hooks/useTableFilters';
import type { PaginatedResponse, ProjetoOption, MunicipioOption } from '../../types';
import {
  Alert,
  Button,
  Input,
  Space,
  Tag,
  Typography,
  Card,
  message,
  Select,
  Modal,
  Form,
  Avatar,
  Tooltip,
  Pagination,
  Divider,
  Row,
  Col,
  Statistic,
  Progress,
  DatePicker,
  Collapse,
  List,
  Switch,
  Grid,
} from 'antd';
import {
  ReloadOutlined,
  EditOutlined,
  PlusOutlined,
  DeleteOutlined,
  FilterOutlined,
  ClearOutlined,
  TeamOutlined,
  AppstoreOutlined,
  TableOutlined,
  EnvironmentOutlined,
  ProjectOutlined,
  BarsOutlined,
  CheckCircleOutlined,
  PhoneOutlined,
  MailOutlined,
} from '@ant-design/icons';
import {
  listCoordenadoresDAT,
  createCoordenadorDAT,
  getCoordenadorDAT,
  updateCoordenadorDAT,
  deleteCoordenadorDAT,
  getCoordenadorAlocacoes,
  getAreasOptions,
  getProjetosOptions,
  getMunicipiosOptions,
} from '../../api/datModule';
import { errosDosCampos, mensagemDoErro } from '../AdminDAT/usuario_form_helpers';
import dayjs, { type Dayjs } from 'dayjs';
import logger from '../../utils/logger';
import { contagem, numero } from '../../utils/formato';
import {
  AREAS_DEFAULT,
  AREA_COLORS,
  DEFAULT_FILTERS,
  FUNDO_DO_AVATAR,
  VIEW_MODES,
} from './Coordenadores/constants';
import { acoesDoCoordenador, getColumns, type CoordenadorRecord } from './Coordenadores/columns';
import ResponsiveTable from '../../components/ResponsiveTable';
import { AcoesLinha } from '../../components/AcoesLinha';
import { getAreaColor, getInitials, groupByArea, type CoordenadorForGroup } from './Coordenadores/helpers';
import { useAcesso } from '../../contexts/AcessoContext';

const { Title, Text } = Typography;

// ============================================================
// TYPE DEFINITIONS
// ============================================================

interface CoordenadoresFilters {
  search: string;
  area: string | undefined;
  ativo: boolean | undefined;
}

interface CoordenadorFormValues {
  nome: string;
  area: string | null;
  cargo: string | null;
  ativo: boolean;
  data_admissao?: Dayjs | null;
  email?: string | null;
  email_alternativo?: string | null;
  telefone?: string | null;
  telefone_alternativo?: string | null;
  observacoes?: string | null;
}

interface CoordenadoresStats {
  total: number;
  ativos: number;
  areas: number;
  media_projetos: string;
}


interface AreaOption {
  id: number;
  nome: string;
}

interface AlocacaoRecord {
  id: number;
  projeto_nome: string;
  projeto: string;
  municipio_nome: string;
  municipio: string;
  uf: string | null;
}

const { Panel } = Collapse;

export default function CoordenadoresPage(): JSX.Element {
  const [viewMode, setViewMode] = useState<string>(VIEW_MODES.CARDS);
  // O destroy exige `execute_restricted_operations` (o Controle via Excluir e levava 403), como em Compras.
  const podeExcluir = useAcesso().caps.canExecuteRestrictedOperations;
  const acoesCompactas = !Grid.useBreakpoint().sm;

  const {
    data: coordenadores,
    loading,
    filters,
    setFilters,
    pagination,
    fetchData,
    handleClearFilters,
    handleTableChange,
    refresh,
  } = useTableFilters<CoordenadoresFilters, CoordenadorRecord>({
    defaultFilters: DEFAULT_FILTERS,
    listFn: listCoordenadoresDAT as unknown as (params: TableFilterParams) => Promise<PaginatedResponse<CoordenadorRecord>>,
    buildParams: (f) => ({
      ...(f.search && { search: f.search }),
      ...(f.area && { area: f.area }),
      ...(f.ativo !== undefined && { ativo: f.ativo }),
    }),
    defaultOrdering: 'nome',
    entityName: 'coordenadores',
  });

  // KPIs GLOBAIS, não da página. A lista é paginada (pageSize 15), então derivar
  // áreas/média/ativos de `coordenadores` (só a página) dava números inconsistentes com o
  // total global — e um % de ativos quebrado (numerador da página / denominador global).
  // Coordenador é entidade pequena: busca-se a lista completa (respeitando os filtros) para os
  // cards de resumo e para a vista "Por Área". `total` continua vindo do count da paginação.
  const [todos, setTodos] = useState<CoordenadorRecord[]>([]);
  const [erroTodos, setErroTodos] = useState<string | null>(null);
  const [carregandoTodos, setCarregandoTodos] = useState<boolean>(true);
  const pedidoTodosRef = useRef(0); // só a resposta do pedido mais recente vale
  const carregarTodos = useCallback(async (): Promise<void> => {
    const pedido = ++pedidoTodosRef.current;
    setCarregandoTodos(true);
    try {
      const resposta = await (listCoordenadoresDAT as unknown as (p: TableFilterParams) => Promise<PaginatedResponse<CoordenadorRecord>>)({
        ...(filters.search && { search: filters.search }),
        ...(filters.area && { area: filters.area }),
        ...(filters.ativo !== undefined && { ativo: filters.ativo }),
        page_size: 500,
      });
      if (pedido !== pedidoTodosRef.current) return;
      setTodos(resposta.results ?? []);
      setErroTodos(null);
    } catch (error) {
      if (pedido !== pedidoTodosRef.current) return;
      setTodos([]);
      setErroTodos((error as Error).message);
    } finally {
      if (pedido === pedidoTodosRef.current) setCarregandoTodos(false);
    }
  }, [filters.search, filters.area, filters.ativo]);
  useEffect(() => {
    void carregarTodos();
  }, [carregarTodos]);

  /** Depois de gravar ou no Atualizar: a página da lista e a lista completa. */
  const recarregar = useCallback((): void => {
    void refresh();
    void carregarTodos();
  }, [refresh, carregarTodos]);

  const stats = useMemo<CoordenadoresStats>(() => {
    const results = todos;
    const ativos = results.filter((c) => c.ativo !== false).length;
    const areasUnicas = [...new Set(results.map((c) => c.area))].filter(Boolean).length;
    const totalProjetos = results.reduce((sum, c) => sum + (c.total_projetos || 0), 0);
    const mediaProjetos = results.length > 0 ? totalProjetos / results.length : 0;
    return {
      total: pagination.total,
      ativos,
      areas: areasUnicas,
      media_projetos: numero(mediaProjetos, 1),
    };
  }, [todos, pagination.total]);

  // Options for dropdowns (projetos/municipios reserved for future use)
  const [areas, setAreas] = useState<(AreaOption | string)[]>([]);
  const [_projetos, setProjetos] = useState<ProjetoOption[]>([]);
  const [_municipios, setMunicipios] = useState<MunicipioOption[]>([]);

  // Modal states
  const [modalVisible, setModalVisible] = useState<boolean>(false);
  const [detailModalVisible, setDetailModalVisible] = useState<boolean>(false);
  const [editingCoordenador, setEditingCoordenador] = useState<CoordenadorRecord | null>(null);
  const [viewingCoordenador, setViewingCoordenador] = useState<CoordenadorRecord | null>(null);
  const [alocacoes, setAlocacoes] = useState<AlocacaoRecord[]>([]);
  const [loadingAlocacoes, setLoadingAlocacoes] = useState<boolean>(false);
  // Nº do pedido de alocações mais recente: resposta de pedido anterior (outro coordenador) é descartada.
  const pedidoAlocacoesRef = useRef(0);

  const [form] = Form.useForm<CoordenadorFormValues>();

  // Load options on mount
  useEffect(() => {
    const loadOptions = async () => {
      try {
        const [areasData, projData, munData] = await Promise.all([
          getAreasOptions().catch((): AreaOption[] => []),
          getProjetosOptions(),
          getMunicipiosOptions(),
        ]);

        // Use áreas da API ou padrão
        const areasList: (AreaOption | string)[] =
          areasData.length > 0
            ? (areasData as AreaOption[])
            : AREAS_DEFAULT.map((a, i) => ({ id: i + 1, nome: a }));

        setAreas(areasList);
        setProjetos(projData);
        setMunicipios(munData);
      } catch (error) {
        message.error(`Erro ao carregar opções: ${(error as Error).message}`);
      }
    };
    void loadOptions();
  }, []);

  // Load alocações for detail view. Lote D (ART-D1b): só o pedido mais recente grava a lista,
  // senão a resposta atrasada do coordenador A sobrescreve a do B no modal.
  const loadAlocacoes = async (coordenadorId: number) => {
    const pedido = ++pedidoAlocacoesRef.current;
    setAlocacoes([]);
    setLoadingAlocacoes(true);
    try {
      const data = await getCoordenadorAlocacoes(coordenadorId);
      if (pedido === pedidoAlocacoesRef.current) setAlocacoes(data as unknown as AlocacaoRecord[]);
    } catch (error) {
      logger.error('Erro ao carregar alocações:', error);
      if (pedido === pedidoAlocacoesRef.current) setAlocacoes([]);
    } finally {
      if (pedido === pedidoAlocacoesRef.current) setLoadingAlocacoes(false);
    }
  };

  // CRUD handlers
  const handleCreate = () => {
    setEditingCoordenador(null);
    form.resetFields();
    form.setFieldsValue({ ativo: true });
    setModalVisible(true);
  };

  // Memoized handlers (§2 Epic #459)
  // M18-05 (#1654): o form de edição NÃO pode ser populado pela linha da lista — o list
  // serializer não traz observacoes/email_alternativo/telefone_alternativo, e setFieldsValue
  // é aditivo (campos ausentes vazam do registro anterior e o PATCH os sobrescreve). Busca o
  // DETAIL e reseta o form antes. Espelha AcoesPage/CadastrosPage (M17-02) e ComprasPage (#1636).
  const handleEdit = useCallback(async (record: CoordenadorRecord) => {
    form.resetFields();
    setEditingCoordenador(record);
    setModalVisible(true);
    try {
      const detail = (await getCoordenadorDAT(record.id)) as unknown as CoordenadorRecord;
      setEditingCoordenador(detail);
      form.setFieldsValue({
        ...detail,
        data_admissao: detail.data_admissao ? dayjs(detail.data_admissao) : null,
      });
    } catch (error) {
      message.error(`Erro ao carregar coordenador: ${(error as Error).message}`);
      setModalVisible(false);
    }
  }, [form]);

  const handleView = useCallback(async (record: CoordenadorRecord) => {
    setViewingCoordenador(record);
    setDetailModalVisible(true);
    await loadAlocacoes(record.id);
  }, []);

  const handleSave = async (values: CoordenadorFormValues) => {
    try {
      const payload = {
        ...values,
        data_admissao: values.data_admissao?.format('YYYY-MM-DD') || null,
      };

      if (editingCoordenador) {
        await updateCoordenadorDAT(editingCoordenador.id, payload);
        message.success('Coordenador atualizado com sucesso');
      } else {
        await createCoordenadorDAT(payload);
        message.success('Coordenador criado com sucesso');
      }
      setModalVisible(false);
      form.resetFields();
      recarregar();
    } catch (error) {
      form.setFields(errosDosCampos(error));
      message.error(`Erro: ${mensagemDoErro(error)}`);
    }
  };

  const handleDelete = useCallback((record: CoordenadorRecord) => {
    Modal.confirm({
      title: 'Confirmar exclusão',
      content: (
        <div>
          <p>Excluir coordenador <strong>"{record.nome}"</strong>?</p>
          {((record.total_municipios ?? 0) > 0 || (record.total_projetos ?? 0) > 0) && (
            <Text type="danger">
              Atenção: Este coordenador possui alocações ativas.
            </Text>
          )}
        </div>
      ),
      okText: 'Sim, excluir',
      okType: 'danger',
      cancelText: 'Cancelar',
      onOk: async () => {
        try {
          await deleteCoordenadorDAT(record.id);
          message.success('Coordenador excluído com sucesso');
          recarregar();
        } catch (error) {
          message.error(`Erro ao excluir: ${(error as Error).message}`);
        }
      },
    });
  }, [recarregar]);

  const handleToggleAtivo = useCallback(async (record: CoordenadorRecord) => {
    try {
      await updateCoordenadorDAT(record.id, { ativo: !record.ativo });
      message.success(`Coordenador ${record.ativo ? 'desativado' : 'ativado'}`);
      recarregar();
    } catch (error) {
      message.error(`Erro: ${(error as Error).message}`);
    }
  }, [recarregar]);

  // Issue #303: Helper functions extracted to ./Coordenadores/helpers.js
  // Todos os coordenadores do filtro, não a página: cada área mostra o número real dela.
  const coordenadoresByArea = useMemo(
    () =>
      groupByArea(todos as CoordenadorForGroup[]) as Record<
        string,
        CoordenadorRecord[]
      >,
    [todos]
  );

  // Issue #303: Column definitions extracted to ./Coordenadores/columns.jsx
  // Memoized to prevent re-renders (§2 Epic #459)
  const columns = useMemo(
    () => getColumns({
      onView: handleView,
      onEdit: handleEdit,
      onDelete: handleDelete,
      onToggleAtivo: handleToggleAtivo,
      podeExcluir,
    }, acoesCompactas),
    [handleView, handleEdit, handleDelete, handleToggleAtivo, podeExcluir, acoesCompactas]
  );

  // Card view renderer
  const renderCardView = () => (
    <Row gutter={[16, 16]}>
      {coordenadores.map((coord) => (
        <Col xs={24} sm={12} md={8} lg={6} key={coord.id}>
          <Card
            hoverable
            style={{
              opacity: coord.ativo === false ? 0.6 : 1,
              borderLeft: `4px solid ${coord.area && AREA_COLORS[coord.area] ? `var(--ant-${AREA_COLORS[coord.area]}-color)` : '#d9d9d9'}`,
            }}
            actions={[
              // O mesmo AcoesLinha da lista: botões de verdade, no Tab e com nome ("Editar: Maria").
              <div key="acoes" className="flex justify-center">
                <AcoesLinha
                  alvo={coord.nome}
                  acoes={acoesDoCoordenador(coord, {
                    onView: handleView,
                    onEdit: handleEdit,
                    onDelete: handleDelete,
                    podeExcluir,
                  })}
                />
              </div>,
            ]}
          >
            <Card.Meta
              avatar={
                <Avatar
                  src={coord.foto_url || undefined}
                  size={64}
                  style={{ backgroundColor: FUNDO_DO_AVATAR }}
                >
                  {getInitials(coord.nome)}
                </Avatar>
              }
              title={
                // Sem <div> em volta: o título do Card.Meta corta com reticências, e elas só
                // aparecem no texto que é filho direto dele.
                <>
                  {coord.nome}
                  {coord.ativo === false && (
                    <Tag color="default" style={{ marginLeft: 8 }}>
                      Inativo
                    </Tag>
                  )}
                </>
              }
              description={
                // O detalhe do Card.Meta tem overflow hidden: área e cargo longos quebram linha
                // (até no meio da palavra, no cartão estreito) em vez de serem cortados.
                <div style={{ overflowWrap: 'anywhere' }}>
                  <Tag color={getAreaColor(coord.area)} style={{ whiteSpace: 'normal' }}>{coord.area || 'Sem área'}</Tag>
                  {coord.cargo && <Text type="secondary" style={{ fontSize: 12 }}> - {coord.cargo}</Text>}
                </div>
              }
            />
            <Divider style={{ margin: '12px 0' }} />
            <Space direction="vertical" size={2} style={{ width: '100%' }}>
              {coord.telefone && (
                <Text style={{ fontSize: 12 }}>
                  <PhoneOutlined style={{ marginRight: 4 }} />
                  {coord.telefone}
                </Text>
              )}
              {coord.email && (
                <Text style={{ fontSize: 12 }} ellipsis>
                  <MailOutlined style={{ marginRight: 4 }} />
                  {coord.email}
                </Text>
              )}
              <Divider style={{ margin: '8px 0' }} />
              <Row gutter={8}>
                <Col span={12}>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    <EnvironmentOutlined /> {contagem(coord.total_municipios || 0, 'município', 'municípios')}
                  </Text>
                </Col>
                <Col span={12}>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    <ProjectOutlined /> {contagem(coord.total_projetos || 0, 'projeto', 'projetos')}
                  </Text>
                </Col>
              </Row>
            </Space>
          </Card>
        </Col>
      ))}
    </Row>
  );

  // Area view renderer
  const renderAreaView = () => (
    <Collapse defaultActiveKey={Object.keys(coordenadoresByArea)}>
      {Object.entries(coordenadoresByArea).map(([area, coords]) => (
        <Panel
          key={area}
          header={
            <Space wrap>
              <Tag color={getAreaColor(area)} style={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{area}</Tag>
              <Text strong>{contagem(coords.length, 'coordenador', 'coordenadores')}</Text>
            </Space>
          }
        >
          <List
            grid={{ gutter: 16, xs: 1, sm: 2, md: 3, lg: 4 }}
            dataSource={coords}
            renderItem={(coord) => (
              <List.Item>
                <Card
                  size="small"
                  hoverable
                  role="button"
                  tabIndex={0}
                  aria-label={`Ver detalhes: ${coord.nome}`}
                  onClick={() => handleView(coord)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      void handleView(coord);
                    }
                  }}
                  style={{ opacity: coord.ativo === false ? 0.6 : 1 }}
                >
                  <Space>
                    <Avatar
                      src={coord.foto_url || undefined}
                      style={{ backgroundColor: FUNDO_DO_AVATAR }}
                    >
                      {getInitials(coord.nome)}
                    </Avatar>
                    <div>
                      <Text strong>{coord.nome}</Text>
                      <div>
                        <Text type="secondary" style={{ fontSize: 12 }}>
                          {coord.total_municipios || 0} mun. | {coord.total_projetos || 0} proj.
                        </Text>
                      </div>
                    </div>
                  </Space>
                </Card>
              </List.Item>
            )}
          />
        </Panel>
      ))}
    </Collapse>
  );

  const titulo = contagem(pagination.total, 'coordenador', 'coordenadores');
  // A mesma paginação na lista e nos cartões: as duas vistas mostram uma página por vez.
  const paginacao = {
    ...pagination,
    showSizeChanger: true,
    showTotal: (total: number, range: [number, number]) =>
      `Mostrando ${range[0]} a ${range[1]} de ${contagem(total, 'coordenador', 'coordenadores')}`,
    onChange: handleTableChange,
  };

  return (
    <section className="p-6 bg-gray-100" style={{ minHeight: 'calc(100vh - 64px)' }} aria-labelledby="coordenadores-title">
      {/* Header */}
      <header className="mb-6">
        <div className="flex flex-wrap justify-between items-start gap-3 mb-2">
          <div>
            <Title level={3} className="m-0" id="coordenadores-title">
              <TeamOutlined className="mr-2" />
              Gestão de Coordenadores
            </Title>
            <Text type="secondary">
              Cadastro e alocação de coordenadores por área e projeto
            </Text>
          </div>
          <Space wrap>
            <Button.Group>
              <Tooltip title="Cards">
                <Button
                  type={viewMode === 'cards' ? 'primary' : 'default'}
                  icon={<AppstoreOutlined />}
                  onClick={() => setViewMode('cards')}
                  aria-label="Visualizar como cards"
                />
              </Tooltip>
              <Tooltip title="Lista">
                <Button
                  type={viewMode === 'table' ? 'primary' : 'default'}
                  icon={<TableOutlined />}
                  onClick={() => setViewMode('table')}
                  aria-label="Visualizar como lista"
                />
              </Tooltip>
              <Tooltip title="Por Área">
                <Button
                  type={viewMode === 'area' ? 'primary' : 'default'}
                  icon={<BarsOutlined />}
                  onClick={() => setViewMode('area')}
                  aria-label="Visualizar por área"
                />
              </Tooltip>
            </Button.Group>
            <Button type="primary" icon={<PlusOutlined />} onClick={handleCreate}>
              Novo Coordenador
            </Button>
          </Space>
        </div>
      </header>

      {/* Stats Cards */}
      {stats && (
        <Row gutter={16} className="mb-4">
          <Col xs={24} sm={12} md={6}>
            <Card>
              <Statistic
                title="Total Coordenadores"
                value={stats.total}
                prefix={<TeamOutlined />}
              />
            </Card>
          </Col>
          <Col xs={24} sm={12} md={6}>
            <Card>
              <Statistic
                title="Ativos"
                value={stats.ativos}
                suffix={
                  <Text type="secondary" style={{ fontSize: 14 }}>
                    ({stats.total > 0 ? ((stats.ativos / stats.total) * 100).toFixed(0) : 0}%)
                  </Text>
                }
                valueStyle={{ color: '#52c41a' }}
                prefix={<CheckCircleOutlined />}
              />
            </Card>
          </Col>
          <Col xs={24} sm={12} md={6}>
            <Card>
              <Statistic
                title="Áreas"
                value={stats.areas}
                valueStyle={{ color: '#1890ff' }}
                prefix={<BarsOutlined />}
              />
            </Card>
          </Col>
          <Col xs={24} sm={12} md={6}>
            <Card>
              <Statistic
                title="Média de Projetos"
                value={stats.media_projetos}
                suffix="por coord."
                prefix={<ProjectOutlined />}
              />
            </Card>
          </Col>
        </Row>
      )}

      {/* Filters Card */}
      <nav aria-label="Filtros de busca">
      <Card style={{ marginBottom: 16 }} bodyStyle={{ paddingBottom: 12 }}>
        <Row gutter={[16, 16]} align="bottom">
          <Col xs={24} sm={12} md={8} lg={6}>
            <div className="mb-1">
              <Text type="secondary" style={{ fontSize: 12, textTransform: 'uppercase' }}>
                Buscar
              </Text>
            </div>
            <Input.Search
              placeholder="Nome, email..."
              allowClear
              value={filters.search}
              onChange={(e) => setFilters((prev) => ({ ...prev, search: e.target.value }))}
              onSearch={() => fetchData(1)}
            />
          </Col>
          <Col xs={12} sm={6} md={4} lg={4}>
            <div style={{ marginBottom: 4 }}>
              <Text type="secondary" style={{ fontSize: 12, textTransform: 'uppercase' }}>
                Área
              </Text>
            </div>
            <Select
              style={{ width: '100%' }}
              placeholder="Todas"
              allowClear
              showSearch
              value={filters.area}
              onChange={(val) => setFilters((prev) => ({ ...prev, area: val }))}
              options={areas.map((a) => ({
                label: typeof a === 'string' ? a : a.nome,
                value: typeof a === 'string' ? a : a.nome,
              }))}
            />
          </Col>
          <Col xs={12} sm={6} md={4} lg={4}>
            <div style={{ marginBottom: 4 }}>
              <Text type="secondary" style={{ fontSize: 12, textTransform: 'uppercase' }}>
                Status
              </Text>
            </div>
            <Select
              style={{ width: '100%' }}
              placeholder="Todos"
              allowClear
              value={filters.ativo}
              onChange={(val) => setFilters((prev) => ({ ...prev, ativo: val }))}
              options={[
                { label: 'Ativos', value: true },
                { label: 'Inativos', value: false },
              ]}
            />
          </Col>
          <Col flex="auto">
            <div className="flex flex-wrap justify-end gap-2">
              <Button icon={<ClearOutlined />} onClick={handleClearFilters}>
                Limpar
              </Button>
              <Button
                icon={<ReloadOutlined />}
                onClick={() => {
                  void fetchData(1);
                  void carregarTodos();
                }}
                loading={loading}
              >
                Atualizar
              </Button>
              <Button type="primary" icon={<FilterOutlined />} onClick={() => fetchData(1)}>
                Filtrar
              </Button>
            </div>
          </Col>
        </Row>
      </Card>
      </nav>

      {/* Content - Cards, Table or Area View */}
      <section aria-label="Lista de coordenadores">
      {viewMode === 'table' ? (
        <Card
          bodyStyle={{ padding: 0 }}
          title={titulo}
        >
          <ResponsiveTable<CoordenadorRecord>
            columns={columns}
            dataSource={coordenadores}
            rowKey="id"
            loading={loading}
            nomeDaLinha={(coord) => coord.nome}
            pagination={paginacao}
            size="middle"
          />
        </Card>
      ) : viewMode === 'area' ? (
        <Card title="Coordenadores por Área">
          {erroTodos ? (
            <Alert
              type="error"
              showIcon
              message="Não foi possível carregar os coordenadores por área."
              description={erroTodos}
              action={
                <Button size="small" onClick={() => void carregarTodos()} loading={carregandoTodos}>
                  Tentar de novo
                </Button>
              }
            />
          ) : todos.length > 0 ? (
            renderAreaView()
          ) : (
            <div style={{ textAlign: 'center', padding: 40 }}>
              <Text type="secondary">{carregandoTodos ? 'Carregando...' : 'Nenhum coordenador encontrado'}</Text>
            </div>
          )}
        </Card>
      ) : (
        <Card
          title={titulo}
        >
          {loading ? (
            <div style={{ textAlign: 'center', padding: 40 }}>
              <Text type="secondary">Carregando...</Text>
            </div>
          ) : coordenadores.length > 0 ? (
            renderCardView()
          ) : (
            <div style={{ textAlign: 'center', padding: 40 }}>
              <Text type="secondary">Nenhum coordenador encontrado</Text>
            </div>
          )}
          {/* Fora do "Carregando...": o foco não se perde ao trocar de página pelo teclado. */}
          {coordenadores.length > 0 && <Pagination {...paginacao} align="end" className="mt-4" />}
        </Card>
      )}
      </section>

      {/* Create/Edit Modal */}
      <Modal
        title={
          <div>
            <Title level={4} className="m-0">
              {editingCoordenador ? 'Editar Coordenador' : 'Novo Coordenador'}
            </Title>
            <Text type="secondary" style={{ fontSize: 13 }}>
              Dados do coordenador e informações de contato
            </Text>
          </div>
        }
        open={modalVisible}
        onCancel={() => setModalVisible(false)}
        footer={
          <div className="flex justify-between">
            <div>
              {editingCoordenador && podeExcluir && (
                <Button
                  danger
                  type="text"
                  icon={<DeleteOutlined />}
                  onClick={() => {
                    setModalVisible(false);
                    handleDelete(editingCoordenador);
                  }}
                >
                  Excluir
                </Button>
              )}
            </div>
            <Space>
              <Button onClick={() => setModalVisible(false)}>Cancelar</Button>
              <Button type="primary" onClick={() => form.submit()}>
                Salvar
              </Button>
            </Space>
          </div>
        }
        width={700}
        styles={{ body: { maxHeight: 'calc(100vh - 250px)', overflowY: 'auto' } }}
      >
        <Form form={form} layout="vertical" autoComplete="off" onFinish={handleSave}>
          {/* Dados Pessoais */}
          <Card size="small" title="Dados Pessoais" className="mb-4">
            <Row gutter={16}>
              <Col xs={24} sm={16}>
                <Form.Item
                  name="nome"
                  label="Nome Completo"
                  rules={[{ required: true, message: 'Informe o nome' }]}
                >
                  <Input placeholder="Nome completo do coordenador" />
                </Form.Item>
              </Col>
              <Col xs={24} sm={8}>
                <Form.Item name="ativo" label="Status" valuePropName="checked">
                  <Switch
                    checkedChildren="Ativo"
                    unCheckedChildren="Inativo"
                    defaultChecked
                  />
                </Form.Item>
              </Col>
            </Row>
            <Row gutter={16}>
              <Col xs={24} sm={12}>
                <Form.Item
                  name="area"
                  label="Área de Atuação"
                  rules={[{ required: true, message: 'Selecione a área' }]}
                >
                  <Select
                    placeholder="Selecione..."
                    showSearch
                    options={areas.map((a) => ({
                      label: typeof a === 'string' ? a : a.nome,
                      value: typeof a === 'string' ? a : a.nome,
                    }))}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12}>
                <Form.Item name="cargo" label="Cargo">
                  <Input placeholder="Ex: Coordenador, Gerente..." />
                </Form.Item>
              </Col>
            </Row>
            <Form.Item name="data_admissao" label="Data de Admissão">
              <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
            </Form.Item>
          </Card>

          {/* Contato */}
          <Card size="small" title="Contato" className="mb-4">
            <Row gutter={16}>
              <Col xs={24} sm={12}>
                <Form.Item
                  name="email"
                  label="Email Principal"
                  rules={[
                    { type: 'email', message: 'Email inválido' },
                  ]}
                >
                  <Input placeholder="email@exemplo.com" prefix={<MailOutlined />} />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12}>
                <Form.Item name="email_alternativo" label="Email Alternativo">
                  <Input placeholder="email@exemplo.com" prefix={<MailOutlined />} />
                </Form.Item>
              </Col>
            </Row>
            <Row gutter={16}>
              <Col xs={24} sm={12}>
                <Form.Item name="telefone" label="Telefone Principal">
                  <Input placeholder="(00) 00000-0000" prefix={<PhoneOutlined />} />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12}>
                <Form.Item name="telefone_alternativo" label="Telefone Alternativo">
                  <Input placeholder="(00) 00000-0000" prefix={<PhoneOutlined />} />
                </Form.Item>
              </Col>
            </Row>
          </Card>

          {/* Observações */}
          <Form.Item name="observacoes" label="Observações">
            <Input.TextArea rows={3} placeholder="Observações sobre o coordenador..." />
          </Form.Item>
        </Form>
      </Modal>

      {/* Detail Modal */}
      <Modal
        title={null}
        open={detailModalVisible}
        onCancel={() => setDetailModalVisible(false)}
        footer={
          <Space>
            <Button onClick={() => setDetailModalVisible(false)}>Fechar</Button>
            <Button
              type="primary"
              icon={<EditOutlined />}
              onClick={() => {
                setDetailModalVisible(false);
                if (viewingCoordenador) {
                  void handleEdit(viewingCoordenador);
                }
              }}
            >
              Editar
            </Button>
          </Space>
        }
        width={800}
      >
        {viewingCoordenador && (
          <div>
            {/* Header */}
            <div className="flex gap-4 mb-6">
              <Avatar
                src={viewingCoordenador.foto_url || undefined}
                size={80}
                style={{ backgroundColor: FUNDO_DO_AVATAR }}
              >
                {getInitials(viewingCoordenador.nome)}
              </Avatar>
              <div>
                <Title level={4} style={{ margin: 0 }}>
                  {viewingCoordenador.nome}
                </Title>
                <Space>
                  <Tag color={getAreaColor(viewingCoordenador.area)}>
                    {viewingCoordenador.area}
                  </Tag>
                  {viewingCoordenador.cargo && (
                    <Text type="secondary">{viewingCoordenador.cargo}</Text>
                  )}
                  {viewingCoordenador.ativo === false && (
                    <Tag color="default">Inativo</Tag>
                  )}
                </Space>
                <div style={{ marginTop: 8 }}>
                  {viewingCoordenador.telefone && (
                    <Text style={{ marginRight: 16 }}>
                      <PhoneOutlined /> {viewingCoordenador.telefone}
                    </Text>
                  )}
                  {viewingCoordenador.email && (
                    <Text>
                      <MailOutlined /> {viewingCoordenador.email}
                    </Text>
                  )}
                </div>
                {viewingCoordenador.data_admissao && (
                  <div style={{ marginTop: 4 }}>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      Desde: {dayjs(viewingCoordenador.data_admissao).format('DD/MM/YYYY')}
                    </Text>
                  </div>
                )}
              </div>
            </div>

            {/* Stats */}
            <Row gutter={16} className="mb-6">
              <Col span={12}>
                <Card size="small">
                  <Statistic
                    title="Projetos"
                    value={viewingCoordenador.total_projetos || 0}
                    prefix={<ProjectOutlined />}
                  />
                </Card>
              </Col>
              <Col span={12}>
                <Card size="small">
                  <Statistic
                    title="Municípios"
                    value={viewingCoordenador.total_municipios || 0}
                    prefix={<EnvironmentOutlined />}
                  />
                </Card>
              </Col>
            </Row>

            {/* Carga de Trabalho */}
            <Card size="small" title="Carga de Trabalho" className="mb-4">
              <Space direction="vertical" style={{ width: '100%' }}>
                <div>
                  <Text type="secondary">Municípios: </Text>
                  <Progress
                    percent={((viewingCoordenador.total_municipios || 0) / 20) * 100}
                    format={() => `${viewingCoordenador.total_municipios || 0}/20`}
                    status={(viewingCoordenador.total_municipios || 0) >= 20 ? 'exception' : 'active'}
                  />
                </div>
                <div>
                  <Text type="secondary">Projetos: </Text>
                  <Progress
                    percent={((viewingCoordenador.total_projetos || 0) / 15) * 100}
                    format={() => `${viewingCoordenador.total_projetos || 0}/15`}
                    status={(viewingCoordenador.total_projetos || 0) >= 15 ? 'exception' : 'active'}
                  />
                </div>
              </Space>
            </Card>

            {/* Alocações */}
            <Card
              size="small"
              title="Alocações (Projetos/Municípios)"
              loading={loadingAlocacoes}
            >
              {alocacoes.length > 0 ? (
                <List
                  size="small"
                  dataSource={alocacoes}
                  renderItem={(item) => (
                    <List.Item>
                      <Space>
                        <Tag color="blue">{item.projeto_nome || item.projeto}</Tag>
                        <Text>{item.municipio_nome || item.municipio}</Text>
                        {item.uf && <Text type="secondary">- {item.uf}</Text>}
                      </Space>
                    </List.Item>
                  )}
                />
              ) : (
                <Text type="secondary">Nenhuma alocação encontrada</Text>
              )}
            </Card>

            {/* Observações */}
            {viewingCoordenador.observacoes && (
              <Card size="small" title="Observações" className="mt-4">
                <Text>{String(viewingCoordenador.observacoes)}</Text>
              </Card>
            )}
          </div>
        )}
      </Modal>
    </section>
  );
}
