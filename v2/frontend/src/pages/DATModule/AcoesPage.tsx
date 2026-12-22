/**
 * DAT Module - Gestão de Ações
 *
 * Interface de gestão do ciclo de vida de projetos por município.
 * Fluxo: Carta → Contato → Reunião → Entrega
 *
 * Baseado na análise da planilha de controle - aba AÇÕES
 * 688 registros, 103 municípios, 88 projetos, 28 coordenadores
 */

import { useState, useEffect, useCallback, useMemo, type JSX } from 'react';
import { useTableFilters, type TableFilterParams } from '../../hooks/useTableFilters';
import type { PaginatedResponse } from '../../types';
import {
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
  DatePicker,
  Tooltip,
  Divider,
  Row,
  Col,
  Statistic,
  Progress,
  Grid,
} from 'antd';
import {
  ReloadOutlined,
  EditOutlined,
  PlusOutlined,
  DeleteOutlined,
  FilterOutlined,
  ClearOutlined,
  CheckCircleFilled,
  ClockCircleFilled,
  ExclamationCircleFilled,
  MinusCircleFilled,
  MailOutlined,
  PhoneOutlined,
  TeamOutlined,
  SendOutlined,
  RocketOutlined,
} from '@ant-design/icons';
import {
  listAcoes,
  getAcao,
  createAcao,
  updateAcao,
  deleteAcao,
  getAcoesStats,
  getMunicipiosOptions,
  getProjetosOptions,
  getCoordenadoresOptions,
} from '../../api/datModule';
import { errosDosCampos, mensagemDoErro } from '../AdminDAT/usuario_form_helpers';
import dayjs, { type Dayjs } from 'dayjs';
import { UF_OPTIONS } from '../../constants';
import ResponsiveTable, { VISIVEL_A_PARTIR, type ColunaResponsiva } from '../../components/ResponsiveTable';
import CampoAno from '../../components/CampoAno';
import { REGRA_DO_ANO } from '../../utils/anos';
import { contagem } from '../../utils/formato';
import { AcoesLinha, larguraAcoesLinha } from '../../components/AcoesLinha';
import { useAcesso } from '../../contexts/AcessoContext';

const { Title, Text } = Typography;

// ============================================================
// TYPE DEFINITIONS
// ============================================================

interface AcaoRecord {
  id: number;
  municipio: number;
  municipio_nome: string;
  // A lista ainda não manda a UF: vem das opções de município (`acoesComUf`).
  municipio_uf?: string;
  projeto: number;
  projeto_nome: string;
  // Família do projeto (read-only do serializer) — coluna ao lado da variante. H.1/#1897.
  projeto_geral_nome?: string;
  coordenador: number | null;
  coordenador_nome: string | null;
  // Etapas (StatusEtapa: pendente | em_andamento | concluido | cancelado) — sempre presentes na list
  status_carta: string;
  status_contato: string;
  status_reuniao: string;
  status_entrega: string;
  // Datas das etapas (DateField null=True) — só vêm no detail, opcionais na list
  data_carta?: string | null;
  data_contato?: string | null;
  data_reuniao?: string | null;
  data_entrega?: string | null;
  // Observação da carta (read-only na list; vem da planilha) — coluna Observações (lote D, D2)
  observacao_carta?: string;
}

interface AcaoFormValues {
  municipio: number;
  projeto: number;
  coordenador: number | null;
  ano?: number | null;
  status_carta?: string;
  status_contato?: string;
  status_reuniao?: string;
  status_entrega?: string;
  data_carta?: Dayjs | null;
  data_contato?: Dayjs | null;
  data_reuniao?: Dayjs | null;
  data_entrega?: Dayjs | null;
}

interface AcoesFilters {
  search: string;
  uf: string | undefined;
  municipio: number | undefined;
  projeto: number | undefined;
  coordenador: number | undefined;
  status_carta: string | undefined;
  status_contato: string | undefined;
  status_reuniao: string | undefined;
  status_entrega: string | undefined;
}

interface AcoesStats {
  total: number;
  /** Por etapa, quantas ações em cada status; status sem ação não vem na resposta. */
  por_etapa?: Partial<Record<'carta' | 'contato' | 'reuniao' | 'entrega', Partial<Record<string, number>>>>;
}

interface MunicipioOption {
  id: number;
  nome: string;
  uf: string;
}

interface ProjetoOption {
  id: number;
  nome: string;
}

interface CoordenadorOption {
  id: number;
  nome: string;
}


// Status de cada etapa: os mesmos de DATAcao.StatusEtapa (outro valor volta 400 ao salvar).
const STATUS_OPTIONS = [
  { label: 'Pendente', value: 'pendente' },
  { label: 'Em Andamento', value: 'em_andamento' },
  { label: 'Concluído', value: 'concluido' },
  { label: 'Cancelado', value: 'cancelado' },
];

// O servidor filtra por etapa (DATAcaoFilter); o `status_geral` de antes era ignorado e a lista voltava inteira.
const FILTROS_DE_ETAPA = [
  { campo: 'status_carta', rotulo: 'Status da carta' },
  { campo: 'status_contato', rotulo: 'Status do contato' },
  { campo: 'status_reuniao', rotulo: 'Status da reunião' },
  { campo: 'status_entrega', rotulo: 'Status da entrega' },
] as const;

const DEFAULT_FILTERS: AcoesFilters = {
  search: '',
  uf: undefined,
  municipio: undefined,
  projeto: undefined,
  coordenador: undefined,
  status_carta: undefined,
  status_contato: undefined,
  status_reuniao: undefined,
  status_entrega: undefined,
};

// Backend filterset (DATAcaoFilter) expõe `municipio`, `projeto`, `coordenador`
// (sem sufixo `_id`). Manter chaves alinhadas aqui — vide v2/backend/.../dat_module.py:195.
const buildAcoesParams = (f: AcoesFilters): TableFilterParams => ({
  ...(f.search && { search: f.search }),
  ...(f.uf && { uf: f.uf }),
  ...(f.municipio !== undefined && { municipio: f.municipio }),
  ...(f.projeto !== undefined && { projeto: f.projeto }),
  ...(f.coordenador !== undefined && { coordenador: f.coordenador }),
  ...(f.status_carta && { status_carta: f.status_carta }),
  ...(f.status_contato && { status_contato: f.status_contato }),
  ...(f.status_reuniao && { status_reuniao: f.status_reuniao }),
  ...(f.status_entrega && { status_entrega: f.status_entrega }),
});

const municipioComUf = (record: AcaoRecord): string =>
  record.municipio_uf ? `${record.municipio_nome} - ${record.municipio_uf}` : record.municipio_nome;

/** Quem a linha representa: nomeia as ações e o botão de expandir ("Editar: Fortaleza - CE · Projeto"). */
const nomeDaAcao = (record: AcaoRecord): string =>
  `${municipioComUf(record)} · ${record.projeto_nome}`;

export default function AcoesPage(): JSX.Element {
  // Celular (abaixo de sm): o projeto vai junto do município e as ações para o menu.
  const acoesCompactas = !Grid.useBreakpoint().sm;
  // O destroy exige `execute_restricted_operations` (o Controle via Excluir e levava 403), como em Compras.
  const podeExcluir = useAcesso().caps.canExecuteRestrictedOperations;
  const {
    data: acoes,
    stats,
    loading,
    filters,
    setFilters,
    pagination,
    fetchData,
    handleClearFilters,
    handleTableChange,
    refresh,
  } = useTableFilters<AcoesFilters, AcaoRecord, AcoesStats>({
    defaultFilters: DEFAULT_FILTERS,
    listFn: listAcoes as unknown as (params: TableFilterParams) => Promise<PaginatedResponse<AcaoRecord>>,
    statsFn: getAcoesStats as unknown as (params: TableFilterParams) => Promise<AcoesStats>,
    buildParams: buildAcoesParams,
    defaultOrdering: '-updated_at',
    entityName: 'ações',
  });

  // Options for dropdowns
  const [municipios, setMunicipios] = useState<MunicipioOption[]>([]);
  const [projetos, setProjetos] = useState<ProjetoOption[]>([]);
  const [coordenadores, setCoordenadores] = useState<CoordenadorOption[]>([]);

  const acoesComUf = useMemo(() => {
    const ufs = new Map(municipios.map((m) => [m.id, m.uf]));
    return acoes.map((acao) => {
      const uf = acao.municipio_uf ?? ufs.get(acao.municipio);
      return uf ? { ...acao, municipio_uf: uf } : acao;
    });
  }, [acoes, municipios]);

  // Modal states
  const [modalVisible, setModalVisible] = useState<boolean>(false);
  const [editingAcao, setEditingAcao] = useState<AcaoRecord | null>(null);

  const [form] = Form.useForm<AcaoFormValues>();

  // Load options on mount
  useEffect(() => {
    const loadOptions = async () => {
      try {
        const [munData, projData, coordData] = await Promise.all([
          getMunicipiosOptions(),
          getProjetosOptions(),
          getCoordenadoresOptions(),
        ]);
        // Os três endpoints retornam arrays diretos (não paginados) — vide datModule.ts
        setMunicipios(munData);
        setProjetos(projData);
        setCoordenadores(coordData as unknown as CoordenadorOption[]);
      } catch (error) {
        message.error(`Erro ao carregar opções: ${(error as Error).message}`);
      }
    };
    void loadOptions();
  }, []);

  // CRUD handlers
  const handleCreate = () => {
    setEditingAcao(null);
    form.resetFields();
    // #1912: `ano` entra na UniqueConstraint (nulls_distinct=False); default = ano corrente.
    form.setFieldsValue({ ano: new Date().getFullYear() });
    setModalVisible(true);
  };

  // Memoized handlers (§3 Epic #459)
  // M17-02: a linha da LISTA nao expoe as datas; alimentar o form com ela gravaria `null`
  // e o PATCH apagaria as datas em silencio. Buscar o DETAIL antes de abrir o modal.
  const handleEdit = useCallback(async (record: AcaoRecord) => {
    try {
      const detail = (await getAcao(record.id)) as unknown as AcaoRecord;
      form.resetFields(); // evita vazar valores do registro anterior (setFieldsValue faz merge)
      form.setFieldsValue({
        ...detail,
        data_carta: detail.data_carta ? dayjs(detail.data_carta) : null,
        data_contato: detail.data_contato ? dayjs(detail.data_contato) : null,
        data_reuniao: detail.data_reuniao ? dayjs(detail.data_reuniao) : null,
        data_entrega: detail.data_entrega ? dayjs(detail.data_entrega) : null,
      });
      setEditingAcao(record);
      setModalVisible(true);
    } catch (error) {
      // Nao abrir o modal com form vazio: recriaria o bug por outro caminho.
      message.error(`Erro ao carregar a ação para edição: ${(error as Error).message}`);
    }
  }, [form]);

  const handleSave = async (values: AcaoFormValues) => {
    try {
      const payload = {
        ...values,
        data_carta: values.data_carta ? values.data_carta.format('YYYY-MM-DD') : null,
        data_contato: values.data_contato ? values.data_contato.format('YYYY-MM-DD') : null,
        data_reuniao: values.data_reuniao ? values.data_reuniao.format('YYYY-MM-DD') : null,
        data_entrega: values.data_entrega ? values.data_entrega.format('YYYY-MM-DD') : null,
      };

      if (editingAcao) {
        await updateAcao(editingAcao.id, payload);
        message.success('Ação atualizada com sucesso');
      } else {
        await createAcao(payload);
        message.success('Ação criada com sucesso');
      }
      setModalVisible(false);
      form.resetFields();
      void refresh();
    } catch (error) {
      form.setFields(errosDosCampos(error));
      message.error(`Erro: ${mensagemDoErro(error)}`);
    }
  };

  const handleDelete = useCallback((record: AcaoRecord) => {
    Modal.confirm({
      title: 'Confirmar exclusão',
      content: `Excluir ação "${record.projeto_nome}" em "${record.municipio_nome}"?`,
      okText: 'Sim, excluir',
      okType: 'danger',
      cancelText: 'Cancelar',
      onOk: async () => {
        try {
          await deleteAcao(record.id);
          message.success('Ação excluída com sucesso');
          void refresh();
        } catch (error) {
          message.error(`Erro ao excluir: ${(error as Error).message}`);
        }
      },
    });
  }, [refresh]);

  // Status icon renderer - memoized (§3 Epic #459)
  const renderStatusIcon = useCallback((status: string | null) => {
    switch (status) {
      case 'concluido':
        return <CheckCircleFilled className="text-green-500 text-lg" />;
      case 'em_andamento':
        return <ClockCircleFilled className="text-blue-500 text-lg" />;
      case 'pendente':
        return <ExclamationCircleFilled className="text-yellow-500 text-lg" />;
      case 'cancelado':
        return <MinusCircleFilled className="text-gray-400 text-lg" />;
      default:
        return <MinusCircleFilled className="text-gray-400 text-lg" />;
    }
  }, []);

  // Calculate progress based on status - memoized (§3 Epic #459)
  const calculateProgress = useCallback((record: AcaoRecord) => {
    const etapas = [
      record.status_carta,
      record.status_contato,
      record.status_reuniao,
      record.status_entrega,
    ];
    const concluidas = etapas.filter((s) => s === 'concluido').length;
    return Math.round((concluidas / 4) * 100);
  }, []);

  // Sem rolagem horizontal (padrão responsivo, item 38): sempre na linha o município (com o
  // projeto, no celular) e as ações; o fluxo sobe a partir de lg, o resto por largura e, abaixo
  // dela, vai para a linha expandida. Etiquetas quebram linha em vez de passar da célula.
  const columns: ColunaResponsiva<AcaoRecord>[] = useMemo(() => [
    {
      title: 'Município - UF',
      key: 'municipio_uf',
      render: (_: unknown, record: AcaoRecord) => (
        <>
          <Text strong>
            {municipioComUf(record)}
          </Text>
          {acoesCompactas ? (
            <>
              <br />
              <Text type="secondary" className="break-words">{record.projeto_nome}</Text>
            </>
          ) : null}
        </>
      ),
    },
    {
      title: 'Projeto',
      dataIndex: 'projeto_nome',
      key: 'projeto',
      responsive: VISIVEL_A_PARTIR.sm,
      render: (nome: string) => <Tag color="blue" className="max-w-full whitespace-normal break-words">{nome}</Tag>,
    },
    {
      // Coleção = família (projeto_geral_nome) ao lado da variante. ⚠️ sorter CLIENT-SIDE (só a página carregada).
      // Única coluna que ordena (o "reagrupar por família", #1897): fica na linha a partir de lg, como o fluxo.
      title: 'Coleção',
      dataIndex: 'projeto_geral_nome',
      key: 'projeto_geral',
      responsive: VISIVEL_A_PARTIR.lg,
      width: 140,
      sorter: (a: AcaoRecord, b: AcaoRecord) =>
        (a.projeto_geral_nome ?? '').localeCompare(b.projeto_geral_nome ?? ''),
      render: (nome: string | undefined) =>
        nome ? <Tag color="geekblue" className="max-w-full whitespace-normal break-words">{nome}</Tag> : '—',
    },
    {
      title: 'Coordenador',
      dataIndex: 'coordenador_nome',
      key: 'coordenador',
      // DEF-25: entre 992 e 1.599 px a soma das larguras fixas deixava 64 a 103 px por coluna sem largura;
      // o coordenador vai para a linha expandida até 1.600 px e o município e o projeto respiram.
      responsive: VISIVEL_A_PARTIR.xxl,
      ellipsis: true,
    },
    {
      title: (
        <Tooltip title="Carta Enviada">
          <Space>
            <MailOutlined />
            Carta
          </Space>
        </Tooltip>
      ),
      key: 'carta',
      responsive: VISIVEL_A_PARTIR.lg,
      width: 100,
      align: 'center' as const,
      render: (_: unknown, record: AcaoRecord) => (
        <Space direction="vertical" size={0} align="center">
          {renderStatusIcon(record.status_carta)}
          {record.data_carta && (
            <Text type="secondary" style={{ fontSize: 12 }}>
              {dayjs(record.data_carta).format('DD/MM')}
            </Text>
          )}
        </Space>
      ),
    },
    {
      title: (
        <Tooltip title="Contato Realizado">
          <Space>
            <PhoneOutlined />
            Contato
          </Space>
        </Tooltip>
      ),
      key: 'contato',
      responsive: VISIVEL_A_PARTIR.lg,
      width: 100,
      align: 'center' as const,
      render: (_: unknown, record: AcaoRecord) => (
        <Space direction="vertical" size={0} align="center">
          {renderStatusIcon(record.status_contato)}
          {record.data_contato && (
            <Text type="secondary" style={{ fontSize: 12 }}>
              {dayjs(record.data_contato).format('DD/MM')}
            </Text>
          )}
        </Space>
      ),
    },
    {
      title: (
        <Tooltip title="Reunião Realizada">
          <Space>
            <TeamOutlined />
            Reunião
          </Space>
        </Tooltip>
      ),
      key: 'reuniao',
      responsive: VISIVEL_A_PARTIR.lg,
      width: 100,
      align: 'center' as const,
      render: (_: unknown, record: AcaoRecord) => (
        <Space direction="vertical" size={0} align="center">
          {renderStatusIcon(record.status_reuniao)}
          {record.data_reuniao && (
            <Text type="secondary" style={{ fontSize: 12 }}>
              {dayjs(record.data_reuniao).format('DD/MM')}
            </Text>
          )}
        </Space>
      ),
    },
    {
      title: (
        <Tooltip title="Entrega Concluída">
          <Space>
            <SendOutlined />
            Entrega
          </Space>
        </Tooltip>
      ),
      key: 'entrega',
      responsive: VISIVEL_A_PARTIR.lg,
      width: 100,
      align: 'center' as const,
      render: (_: unknown, record: AcaoRecord) => (
        <Space direction="vertical" size={0} align="center">
          {renderStatusIcon(record.status_entrega)}
          {record.data_entrega && (
            <Text type="secondary" style={{ fontSize: 12 }}>
              {dayjs(record.data_entrega).format('DD/MM')}
            </Text>
          )}
        </Space>
      ),
    },
    {
      title: 'Progresso',
      key: 'progresso',
      responsive: VISIVEL_A_PARTIR.detalhe,
      width: 120,
      render: (_: unknown, record: AcaoRecord) => {
        const progress = calculateProgress(record);
        return (
          <Progress
            aria-label={`Progresso: ${progress}%`}
            percent={progress}
            size="small"
            status={progress === 100 ? 'success' : 'active'}
            strokeColor={progress === 100 ? '#52c41a' : '#1890ff'}
          />
        );
      },
    },
    {
      title: 'Observações',
      dataIndex: 'observacao_carta',
      key: 'observacao_carta',
      responsive: VISIVEL_A_PARTIR.xxl,
      width: 200,
      ellipsis: { showTitle: false },
      render: (val: string | undefined) => (
        <Tooltip title={val}>
          <Text type="secondary">{val || '-'}</Text>
        </Tooltip>
      ),
    },
    {
      title: 'Ações',
      key: 'acoes',
      width: larguraAcoesLinha(podeExcluir ? 2 : 1, acoesCompactas),
      render: (_: unknown, record: AcaoRecord) => (
        <AcoesLinha
          compacto={acoesCompactas}
          alvo={nomeDaAcao(record)}
          acoes={[
            { chave: 'editar', rotulo: 'Editar', icone: <EditOutlined />, onClick: () => handleEdit(record) },
            ...(podeExcluir
              ? [{ chave: 'excluir', rotulo: 'Excluir', icone: <DeleteOutlined />, onClick: () => handleDelete(record), perigo: true }]
              : []),
          ]}
        />
      ),
    },
  ], [acoesCompactas, podeExcluir, handleEdit, handleDelete, renderStatusIcon, calculateProgress]);

  return (
    <section className="p-6 bg-gray-100" style={{ minHeight: 'calc(100vh - 64px)' }} aria-labelledby="acoes-title">
      {/* Header */}
      <header className="mb-6">
        <div className="flex flex-wrap justify-between items-start gap-3 mb-2">
          <div>
            <Title level={3} className="m-0" id="acoes-title">
              <RocketOutlined className="mr-2" />
              Gestão de Ações
            </Title>
            <Text type="secondary">
              Acompanhamento do ciclo de vida de projetos: Carta → Contato → Reunião → Entrega
            </Text>
          </div>
          <Space>
            <Button type="primary" icon={<PlusOutlined />} onClick={handleCreate}>
              Nova Ação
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
                title="Total de Ações"
                value={stats.total || pagination.total}
                groupSeparator="."
                prefix={<RocketOutlined />}
              />
            </Card>
          </Col>
          <Col xs={24} sm={12} md={6}>
            <Card>
              <Statistic
                title="Cartas Enviadas"
                value={stats.por_etapa?.carta?.['concluido'] ?? 0}
                groupSeparator="."
                prefix={<MailOutlined />}
              />
            </Card>
          </Col>
          <Col xs={24} sm={12} md={6}>
            <Card>
              <Statistic
                title="Reuniões Realizadas"
                value={stats.por_etapa?.reuniao?.['concluido'] ?? 0}
                groupSeparator="."
                prefix={<TeamOutlined />}
              />
            </Card>
          </Col>
          <Col xs={24} sm={12} md={6}>
            <Card>
              <Statistic
                title="Entregas Concluídas"
                value={stats.por_etapa?.entrega?.['concluido'] ?? 0}
                groupSeparator="."
                prefix={<CheckCircleFilled />}
              />
            </Card>
          </Col>
        </Row>
      )}

      {/* Filters Card */}
      <nav aria-label="Filtros de busca">
      <Card className="mb-4" bodyStyle={{ paddingBottom: 12 }}>
        <Row gutter={[16, 16]}>
          <Col xs={24} sm={12} md={8} lg={5}>
            <div className="mb-1">
              <Text type="secondary" style={{ fontSize: 12, textTransform: 'uppercase' }}>
                Buscar
              </Text>
            </div>
            <Input.Search
              placeholder="Município, projeto..."
              allowClear
              value={filters.search}
              onChange={(e) => setFilters((prev) => ({ ...prev, search: e.target.value }))}
              onSearch={() => fetchData(1)}
            />
          </Col>
          <Col xs={24} sm={12} md={8} lg={3}>
            <div className="mb-1">
              <Text type="secondary" style={{ fontSize: 12, textTransform: 'uppercase' }}>
                UF
              </Text>
            </div>
            <Select
              aria-label="UF"
              style={{ width: '100%' }}
              placeholder="Todos"
              allowClear
              value={filters.uf}
              onChange={(val) => setFilters((prev) => ({ ...prev, uf: val }))}
              options={UF_OPTIONS}
              showSearch
            />
          </Col>
          <Col xs={24} sm={12} md={8} lg={6}>
            <div className="mb-1">
              <Text type="secondary" style={{ fontSize: 12, textTransform: 'uppercase' }}>
                Município
              </Text>
            </div>
            <Select
              aria-label="Município"
              style={{ width: '100%' }}
              placeholder="Buscar município..."
              allowClear
              showSearch
              optionFilterProp="label"
              value={filters.municipio}
              onChange={(val) => setFilters((prev) => ({ ...prev, municipio: val }))}
              options={municipios.map((m) => ({ label: `${m.nome} - ${m.uf}`, value: m.id }))}
            />
          </Col>
          <Col xs={24} sm={12} md={8} lg={5}>
            <div className="mb-1">
              <Text type="secondary" style={{ fontSize: 12, textTransform: 'uppercase' }}>
                Projeto
              </Text>
            </div>
            <Select
              aria-label="Projeto"
              style={{ width: '100%' }}
              placeholder="Todos"
              allowClear
              showSearch
              optionFilterProp="label"
              value={filters.projeto}
              onChange={(val) => setFilters((prev) => ({ ...prev, projeto: val }))}
              options={projetos.map((p) => ({ label: p.nome, value: p.id }))}
            />
          </Col>
          <Col xs={24} sm={12} md={8} lg={5}>
            <div className="mb-1">
              <Text type="secondary" style={{ fontSize: 12, textTransform: 'uppercase' }}>
                Coordenador
              </Text>
            </div>
            <Select
              aria-label="Coordenador"
              style={{ width: '100%' }}
              placeholder="Todos"
              allowClear
              showSearch
              optionFilterProp="label"
              value={filters.coordenador}
              onChange={(val) => setFilters((prev) => ({ ...prev, coordenador: val }))}
              options={coordenadores.map((c) => ({ label: c.nome, value: c.id }))}
            />
          </Col>
          {FILTROS_DE_ETAPA.map(({ campo, rotulo }) => (
            <Col xs={24} sm={12} md={6} key={campo}>
              <div className="mb-1">
                <Text type="secondary" style={{ fontSize: 12, textTransform: 'uppercase' }}>
                  {rotulo}
                </Text>
              </div>
              <Select
                aria-label={rotulo}
                style={{ width: '100%' }}
                placeholder="Todos"
                allowClear
                value={filters[campo]}
                onChange={(val: string | undefined) => setFilters((prev) => ({ ...prev, [campo]: val }))}
                options={STATUS_OPTIONS}
              />
            </Col>
          ))}
        </Row>
        <Divider className="my-4 mb-3" />
        <div className="flex justify-end gap-2">
          <Button icon={<ClearOutlined />} onClick={handleClearFilters}>
            Limpar
          </Button>
          <Button icon={<ReloadOutlined />} onClick={() => fetchData(1)} loading={loading}>
            Atualizar
          </Button>
          <Button type="primary" icon={<FilterOutlined />} onClick={() => fetchData(1)}>
            Filtrar
          </Button>
        </div>
      </Card>
      </nav>

      {/* Table Card */}
      <section aria-label="Resultados da busca">
      <Card
        bodyStyle={{ padding: 0 }}
        title={contagem(pagination.total, 'ação', 'ações')}
      >
        {/* Item 38: saiu o cabeçalho de grupos (Identificação 620 px, Fluxo 400 px, Detalhes), que só
            se alinhava com todas as colunas na linha e obrigava a tela a ter mais de 1000 px. O fluxo
            Carta → Contato → Reunião → Entrega segue no subtítulo da página. */}
        <ResponsiveTable<AcaoRecord>
          columns={columns}
          dataSource={acoesComUf}
          rowKey="id"
          loading={loading}
          nomeDaLinha={nomeDaAcao}
          pagination={{
            ...pagination,
            showSizeChanger: true,
            showTotal: (total, range) => `Mostrando ${range[0]} a ${range[1]} de ${contagem(total, 'ação', 'ações')}`,
            onChange: handleTableChange,
          }}
        />
      </Card>
      </section>

      {/* Legend */}
      <aside aria-label="Legenda de status">
      <Card className="mt-4" size="small">
        <Space size="large" wrap>
          <Text strong style={{ textTransform: 'uppercase', fontSize: 12 }}>
            Legenda:
          </Text>
          <Space>
            <CheckCircleFilled className="text-green-500" />
            <Text type="secondary">Concluído</Text>
          </Space>
          <Space>
            <ClockCircleFilled className="text-blue-500" />
            <Text type="secondary">Em Andamento</Text>
          </Space>
          <Space>
            <ExclamationCircleFilled className="text-yellow-500" />
            <Text type="secondary">Pendente</Text>
          </Space>
          <Space>
            <MinusCircleFilled className="text-gray-400" />
            <Text type="secondary">Cancelado</Text>
          </Space>
        </Space>
      </Card>
      </aside>

      {/* Create/Edit Modal */}
      <Modal
        title={
          <div>
            <Title level={4} className="m-0">
              {editingAcao ? 'Editar Ação' : 'Nova Ação'}
            </Title>
            <Text type="secondary" style={{ fontSize: 13 }}>
              Gerenciamento do ciclo de vida do projeto
            </Text>
          </div>
        }
        open={modalVisible}
        onCancel={() => setModalVisible(false)}
        footer={
          <div className="flex justify-between">
            <div>
              {editingAcao && podeExcluir && (
                <Button
                  danger
                  type="text"
                  icon={<DeleteOutlined />}
                  onClick={() => {
                    setModalVisible(false);
                    handleDelete(editingAcao);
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
        width={900}
        styles={{ body: { maxHeight: 'calc(100vh - 250px)', overflowY: 'auto' } }}
      >
        <Form form={form} layout="vertical" autoComplete="off" onFinish={handleSave}>
          {/* Dados Básicos */}
          <Card size="small" title="Identificação" className="mb-4">
            <Row gutter={16}>
              <Col xs={24} sm={12}>
                <Form.Item
                  name="municipio"
                  label="Município"
                  rules={[{ required: true, message: 'Selecione o município' }]}
                >
                  <Select
                    placeholder="Selecione o município..."
                    showSearch
                    optionFilterProp="label"
                    options={municipios.map((m) => ({ label: `${m.nome} - ${m.uf}`, value: m.id }))}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12}>
                <Form.Item
                  name="projeto"
                  label="Projeto"
                  rules={[{ required: true, message: 'Selecione o projeto' }]}
                >
                  <Select
                    placeholder="Selecione..."
                    showSearch
                    optionFilterProp="label"
                    options={projetos.map((p) => ({ label: p.nome, value: p.id }))}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12}>
                <Form.Item
                  name="ano"
                  label="Ano"
                  rules={[{ required: true, message: 'Informe o ano' }, REGRA_DO_ANO]}
                >
                  <CampoAno style={{ width: '100%' }} placeholder="Ex: 2026" />
                </Form.Item>
              </Col>
            </Row>
            <Row gutter={16}>
              <Col xs={24} sm={12}>
                <Form.Item name="coordenador" label="Coordenador">
                  <Select
                    placeholder="Selecione..."
                    showSearch
                    optionFilterProp="label"
                    allowClear
                    options={coordenadores.map((c) => ({ label: c.nome, value: c.id }))}
                  />
                </Form.Item>
              </Col>
            </Row>
          </Card>

          {/* Fluxo de Status */}
          <Card size="small" title="Fluxo de Acompanhamento" className="mb-4">
            <Row gutter={16}>
              {/* Carta */}
              <Col xs={24} sm={12} md={6}>
                <Card
                  size="small"
                  style={{ background: '#f6ffed', borderColor: '#b7eb8f' }}
                  title={
                    <Space>
                      <MailOutlined />
                      <span>1. Carta</span>
                    </Space>
                  }
                >
                  <Form.Item name="status_carta" label="Status">
                    <Select
                      placeholder="Selecione..."
                      options={STATUS_OPTIONS}
                      allowClear
                    />
                  </Form.Item>
                  <Form.Item name="data_carta" label="Data">
                    <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
                  </Form.Item>
                </Card>
              </Col>

              {/* Contato */}
              <Col xs={24} sm={12} md={6}>
                <Card
                  size="small"
                  style={{ background: '#e6f7ff', borderColor: '#91d5ff' }}
                  title={
                    <Space>
                      <PhoneOutlined />
                      <span>2. Contato</span>
                    </Space>
                  }
                >
                  <Form.Item name="status_contato" label="Status">
                    <Select
                      placeholder="Selecione..."
                      options={STATUS_OPTIONS}
                      allowClear
                    />
                  </Form.Item>
                  <Form.Item name="data_contato" label="Data">
                    <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
                  </Form.Item>
                </Card>
              </Col>

              {/* Reunião */}
              <Col xs={24} sm={12} md={6}>
                <Card
                  size="small"
                  style={{ background: '#f9f0ff', borderColor: '#d3adf7' }}
                  title={
                    <Space>
                      <TeamOutlined />
                      <span>3. Reunião</span>
                    </Space>
                  }
                >
                  <Form.Item name="status_reuniao" label="Status">
                    <Select
                      placeholder="Selecione..."
                      options={STATUS_OPTIONS}
                      allowClear
                    />
                  </Form.Item>
                  <Form.Item name="data_reuniao" label="Data">
                    <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
                  </Form.Item>
                </Card>
              </Col>

              {/* Entrega */}
              <Col xs={24} sm={12} md={6}>
                <Card
                  size="small"
                  style={{ background: '#fff7e6', borderColor: '#ffd591' }}
                  title={
                    <Space>
                      <SendOutlined />
                      <span>4. Entrega</span>
                    </Space>
                  }
                >
                  <Form.Item name="status_entrega" label="Status">
                    <Select
                      placeholder="Selecione..."
                      options={STATUS_OPTIONS}
                      allowClear
                    />
                  </Form.Item>
                  <Form.Item name="data_entrega" label="Data">
                    <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
                  </Form.Item>
                </Card>
              </Col>
            </Row>
          </Card>

        </Form>
      </Modal>
    </section>
  );
}
