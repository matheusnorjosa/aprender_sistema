/**
 * DAT Module - Gestão de Compras/Materiais
 *
 * Interface de gestão de compras e materiais didáticos.
 * Controle de estoque, distribuição e utilização por projeto/município.
 *
 * Baseado na análise da planilha de controle - aba COMPRAS
 * 1.798 registros, 502.771 itens, 307 produtos, 94 municípios
 */

import { useState, useEffect, useMemo, useRef, type JSX } from 'react';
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
  InputNumber,
  DatePicker,
  Divider,
  Row,
  Col,
  Progress,
  Grid,
  Switch,
} from 'antd';
import {
  ReloadOutlined,
  EditOutlined,
  PlusOutlined,
  DeleteOutlined,
  FilterOutlined,
  ClearOutlined,
  ShoppingCartOutlined,
} from '@ant-design/icons';
import {
  listCompras,
  createCompra,
  updateCompra,
  deleteCompra,
  getMunicipiosOptions,
  getProjetosOptions,
  getProdutosOptions,
  getSugestaoTipoCompra,
} from '../../api/datModule';
import type { PaginatedResponse } from '../../types';
import { useTableFilters, type TableFilterParams } from '../../hooks/useTableFilters';
import DatImportsCentralizedBanner from '../../components/DatImportsCentralizedBanner';
import dayjs, { type Dayjs } from 'dayjs';
import { UF_OPTIONS } from '../../constants';
import { useAcesso } from '../../contexts/AcessoContext';
import ResponsiveTable, { VISIVEL_A_PARTIR, type ColunaResponsiva } from '../../components/ResponsiveTable';
import { opcoesDeAno } from '../../utils/anos';
import { AcoesLinha, larguraAcoesLinha } from '../../components/AcoesLinha';
import { TEXTO_DA_TAG } from '../../components/textoDaTag';

const { Title, Text } = Typography;

// ============================================================
// TYPE DEFINITIONS
// ============================================================

// DEF-02: o lado do kit (DATCompra.tipo). Sem ele a compra conta 0 códigos.
type LadoDoKit = 'Aluno' | 'Professor';

interface CompraRecord {
  id: number;
  projeto: number;
  projeto_nome: string;
  // Família do projeto (read-only do serializer) — coluna ao lado da variante. H.1/#1897.
  projeto_geral_nome?: string;
  produto: number | null;
  produto_nome: string | null;
  codigo_produto: string | null;
  descricao_produto?: string | null;
  tipo_compra?: string | null;
  tipo?: LadoDoKit | null;
  // FC-05: false tira a compra do nr_codigos (kit sem chave de inscrição na Formar, ex.: Avaliar da Gestão Escolar).
  conta_para_codigos?: boolean;
  uf?: string;
  municipio_uf?: string;
  municipio: number;
  municipio_nome: string;
  quantidade: number;
  quantidade_utilizada: number | null;
  data_compra?: string | null;
  ano_uso?: number | null;
  status_uso?: string | null;
  observacoes?: string;
}

interface CompraFormValues {
  projeto: number;
  produto?: number | null;
  descricao_produto?: string | null;
  tipo_compra?: string | null;
  tipo?: LadoDoKit | null;
  conta_para_codigos?: boolean;
  uf?: string;
  municipio: number;
  quantidade: number;
  quantidade_utilizada?: number | null;
  ano_uso?: number | null;
  data_compra?: Dayjs | null;
  observacoes?: string | null;
}

/**
 * Monta o payload de compra a partir dos valores do form (M15-10):
 * - datas viram `YYYY-MM-DD`;
 * - `uf` NÃO vai (é só filtro de UI; o `municipio` já carrega a UF);
 * - `status_uso` NÃO vai (é read-only, recalculado no `save()` do backend — enviar
 *   `esgotado` gravava `em_uso`);
 * - `valor_unitario` NÃO vai (saiu da tela em 18/12/2026; a edição semeia o form com a linha toda).
 */
export function buildCompraPayload(values: CompraFormValues): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    ...values,
    data_compra: values.data_compra ? values.data_compra.format('YYYY-MM-DD') : null,
  };
  // Select limpo (allowClear) devolve undefined, e o JSON.stringify do PATCH descarta a chave:
  // o servidor manteria o valor antigo. null limpa de fato (os três aceitam null no modelo).
  for (const k of ['produto', 'tipo_compra', 'ano_uso'] as const) {
    if (payload[k] === undefined) payload[k] = null;
  }
  // O DAT nao envia: uf/status_uso (read-only/derivado) + os campos de procurement
  // (fornecedor/NF/data_entrega, que sao do CONTROLE — #1637) + codigo_produto (derivado
  // de Produto, read-only). Colocar ownership no lado errado = perda silenciosa de dado.
  for (const k of [
    'uf',
    'status_uso',
    'valor_unitario',
    'codigo_produto',
    'fornecedor',
    'numero_nota_fiscal',
    'data_entrega',
  ]) {
    delete payload[k];
  }
  return payload;
}

interface ComprasFilters {
  search: string;
  uf: string | undefined;
  municipio: number | undefined;
  projeto: number | undefined;
  produto: number | undefined;
  status: string | undefined;
  ano_uso: number | undefined;
  tipo_compra: string | undefined;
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

interface ProdutoOption {
  id: number;
  nome: string;
}

// Status options: os mesmos de DATCompra.StatusUso (o servidor recalcula no save()).
const STATUS_OPTIONS = [
  { label: 'Disponível', value: 'disponivel', color: 'green', legenda: 'nada utilizado' },
  { label: 'Em Uso', value: 'em_uso', color: 'blue', legenda: 'parte utilizada' },
  { label: 'Esgotado', value: 'esgotado', color: 'red', legenda: '0 disponível' },
  { label: 'Devolvido', value: 'devolvido', color: 'default', legenda: 'material devolvido' },
];

// Contraste AA (4,5:1) dos números da tabela, no branco: o azul e o verde do AntD (#1890ff 3,24 e
// #52c41a 2,27:1) e o vermelho (#ff4d4f 3,27:1) reprovam, e os tokens colorInfoText/colorSuccessText/
// colorErrorText do antd 5.29 são esses mesmos tons. Mesma régua de TEXTO_DA_TAG (components/textoDaTag.ts).
const COR_DA_QUANTIDADE = '#0958d9'; // blue-7: 6,16:1
const COR_DO_DISPONIVEL = '#237804'; // green-8: 5,59:1
const COR_DO_ESGOTADO = '#cf1322'; // red-7: 5,57:1

const TIPO_COMPRA_OPTIONS = [
  { label: 'Primeira compra', value: 'primeira', color: 'blue' },
  { label: 'Compra adicional 1', value: 'adicional_1', color: 'green' },
  { label: 'Compra adicional 2', value: 'adicional_2', color: 'orange' },
  { label: 'Compra adicional 3', value: 'adicional_3', color: 'magenta' },
];

const LADO_DO_KIT_OPTIONS: { label: string; value: LadoDoKit }[] = [
  { label: 'Aluno', value: 'Aluno' },
  { label: 'Professor', value: 'Professor' },
];

// Ano de uso: de 2026 a 2036 (utils/anos), para os anos futuros já estarem prontos.
const ANO_OPTIONS = opcoesDeAno();

const DEFAULT_COMPRAS_FILTERS: ComprasFilters = {
  search: '',
  uf: undefined,
  municipio: undefined,
  projeto: undefined,
  produto: undefined,
  status: undefined,
  ano_uso: undefined,
  tipo_compra: undefined,
};

const buildComprasParams = (f: ComprasFilters): TableFilterParams => ({
  ...(f.search && { search: f.search }),
  ...(f.uf && { uf: f.uf }),
  ...(f.municipio !== undefined && { municipio_id: f.municipio }),
  ...(f.projeto !== undefined && { projeto_id: f.projeto }),
  ...(f.produto !== undefined && { produto_id: f.produto }),
  // O servidor filtra por `status_uso` (`?status=` era ignorado e a lista voltava inteira).
  ...(f.status && { status_uso: f.status }),
  ...(f.ano_uso !== undefined && { ano_uso: f.ano_uso }),
  ...(f.tipo_compra && { tipo_compra: f.tipo_compra }),
});

/**
 * Quem a linha representa: nomeia as ações, o botão de expandir e a confirmação de exclusão.
 * Compra sem produto vai pelo projeto (item 38: a confirmação dizia 'Deseja excluir "null"?').
 */
const nomeDaCompra = (record: CompraRecord): string =>
  `${record.produto_nome ?? record.projeto_nome} · ${record.municipio_nome} - ${record.municipio_uf ?? record.uf ?? ''}`;

export default function ComprasPage(): JSX.Element {
  // Celular (abaixo de sm): o projeto e o município vão junto do produto e as ações para o menu.
  const telas = Grid.useBreakpoint();
  const acoesCompactas = !telas.sm;
  // Projeto e Município só viram colunas juntas a partir de lg: abaixo disso, vão embaixo do produto.
  const apoioNoProduto = !telas.lg;
  // O destroy exige `execute_restricted_operations` (item 38: o Controle via Excluir e levava 403).
  const podeExcluir = useAcesso().caps.canExecuteRestrictedOperations;
  // Options for dropdowns
  const [municipios, setMunicipios] = useState<MunicipioOption[]>([]);
  const [projetos, setProjetos] = useState<ProjetoOption[]>([]);
  const [produtos, setProdutos] = useState<ProdutoOption[]>([]);

  // Modal states
  const [modalVisible, setModalVisible] = useState<boolean>(false);
  const [editingCompra, setEditingCompra] = useState<CompraRecord | null>(null);
  const [salvando, setSalvando] = useState<boolean>(false);

  const [form] = Form.useForm<CompraFormValues>();
  // P#32: tipo e ano são obrigatórios na criação; na edição, só se o registro já tem valor
  // (a compra importada não tem, e exigir obrigava a inventar dado para mudar outro campo).
  const exigeTipo = !editingCompra || Boolean(editingCompra.tipo_compra);
  const exigeAno = !editingCompra || editingCompra.ano_uso != null;
  // A data da compra também: obrigatória ao criar; a compra antiga sem data continua editável (o servidor recusa igual).
  const exigeData = !editingCompra || Boolean(editingCompra.data_compra);
  // DEF-02: mesmo critério para o lado do kit (o servidor recusa criar sem ele e apagá-lo).
  const exigeLado = !editingCompra || Boolean(editingCompra.tipo);

  // Tipo de compra sugerido: com município, projeto, ano de uso e data preenchidos (só ao criar) o sistema
  // sugere primeira/adicional pelas compras anteriores da coleção. Quem já mexeu no campo não é sobrescrito.
  const municipioEscolhido = Form.useWatch('municipio', form);
  const projetoEscolhido = Form.useWatch('projeto', form);
  const anoEscolhido = Form.useWatch('ano_uso', form);
  const dataEscolhida = Form.useWatch('data_compra', form);
  const [tipoSugerido, setTipoSugerido] = useState<boolean>(false);
  // O tipo que está no campo veio da sugestão (e não da pessoa)? A ref guia o efeito sem pô-lo nas dependências.
  const valeSugestao = useRef<boolean>(false);
  const esquecerSugestao = () => {
    valeSugestao.current = false;
    setTipoSugerido(false);
  };

  useEffect(() => {
    if (editingCompra) return;
    // Os dados mudaram: a sugestão anterior não vale mais (o que a pessoa escolheu, sim).
    if (valeSugestao.current) {
      form.setFieldValue('tipo_compra', undefined);
      esquecerSugestao();
    }
    if (!municipioEscolhido || !projetoEscolhido || !anoEscolhido || !dataEscolhida) return;
    let atual = true;
    const sugerir = async () => {
      try {
        const { tipo_compra } = await getSugestaoTipoCompra({
          municipio: municipioEscolhido,
          projeto: projetoEscolhido,
          ano_uso: anoEscolhido,
          data_compra: dataEscolhida.format('YYYY-MM-DD'),
        });
        if (atual && !form.isFieldTouched('tipo_compra')) {
          form.setFieldValue('tipo_compra', tipo_compra);
          valeSugestao.current = true;
          setTipoSugerido(true);
        }
      } catch {
        // A sugestão é só uma ajuda: sem ela a pessoa escolhe o tipo, como antes.
      }
    };
    void sugerir();
    return () => {
      atual = false;
    };
  }, [editingCompra, municipioEscolhido, projetoEscolhido, anoEscolhido, dataEscolhida, form]);

  const {
    data: compras,
    loading,
    filters,
    setFilters,
    pagination,
    fetchData,
    handleClearFilters,
    handleTableChange,
    refresh,
  } = useTableFilters<ComprasFilters, CompraRecord>({
    defaultFilters: DEFAULT_COMPRAS_FILTERS,
    listFn: listCompras as unknown as (params: TableFilterParams) => Promise<PaginatedResponse<CompraRecord>>,
    buildParams: buildComprasParams,
    // `updated_at` não está em ordering_fields do servidor (era ignorado): as mais novas primeiro.
    defaultOrdering: '-created_at',
    entityName: 'compras',
  });

  // Load options on mount
  useEffect(() => {
    const loadOptions = async () => {
      try {
        const [munData, projData, prodData] = await Promise.all([
          getMunicipiosOptions(),
          getProjetosOptions(),
          getProdutosOptions(),
        ]);
        setMunicipios(munData);
        setProjetos(projData);
        setProdutos(prodData as unknown as ProdutoOption[]);
      } catch (error) {
        message.error(`Erro ao carregar opções: ${(error as Error).message}`);
      }
    };
    void loadOptions();
  }, []);

  // CRUD handlers
  const handleCreate = () => {
    setEditingCompra(null);
    form.resetFields();
    esquecerSugestao();
    setModalVisible(true);
  };

  const handleEdit = (record: CompraRecord) => {
    setEditingCompra(record);
    form.resetFields();
    esquecerSugestao();
    form.setFieldsValue({
      ...record,
      data_compra: record.data_compra ? dayjs(record.data_compra) : null,
    });
    setModalVisible(true);
  };

  const handleSave = async (values: CompraFormValues) => {
    const payload = buildCompraPayload(values);

    setSalvando(true);
    try {
      if (editingCompra) {
        await updateCompra(editingCompra.id, payload);
        message.success('Compra atualizada com sucesso');
      } else {
        await createCompra(payload);
        message.success('Compra criada com sucesso');
      }
      setModalVisible(false);
      form.resetFields();
      void refresh();
    } catch (error) {
      // M15-10: o backend manda `errors: {campo: [...]}`; exibir inline no proprio campo em
      // vez do toast generico que engolia a orientacao (ex.: ano_uso obrigatorio virava 400 mudo).
      const err = error as Error & { response?: { data?: { errors?: Record<string, unknown>; detail?: string } } };
      const fieldErrors = err.response?.data?.errors;
      if (fieldErrors && typeof fieldErrors === 'object') {
        form.setFields(
          Object.entries(fieldErrors).map(([name, msgs]) => ({
            name,
            errors: Array.isArray(msgs) ? msgs.map(String) : [String(msgs)],
          })) as unknown as Parameters<typeof form.setFields>[0],
        );
        message.error('Corrija os campos destacados.');
      } else {
        message.error(`Erro: ${err.message}`);
      }
    } finally {
      setSalvando(false);
    }
  };

  const handleDelete = (record: CompraRecord) => {
    Modal.confirm({
      title: 'Excluir Compra?',
      content: `Deseja excluir a compra "${nomeDaCompra(record)}"? Esta ação não pode ser desfeita.`,
      okText: 'Sim, excluir',
      okType: 'danger',
      cancelText: 'Cancelar',
      onOk: async () => {
        try {
          await deleteCompra(record.id);
          message.success('Compra excluída com sucesso');
          void refresh();
        } catch (error) {
          message.error(`Erro ao excluir: ${(error as Error).message}`);
        }
      },
    });
  };

  // Calculate disponível
  const calcularDisponivel = (quantidade: number, utilizado: number | null): number => {
    return (quantidade || 0) - (utilizado || 0);
  };

  // Status tag renderer
  // B#34: o servidor sempre manda status_uso (o "Baixo Estoque" calculado aqui nunca aparecia).
  // Sem ele, a mesma regra do DATCompra.save().
  const renderStatusTag = (status: string | null, disponivel: number, quantidade: number): JSX.Element => {
    const valor = status ?? (disponivel <= 0 ? 'esgotado' : disponivel < quantidade ? 'em_uso' : 'disponivel');
    const statusConfig = STATUS_OPTIONS.find((s) => s.value === valor);
    const cor = statusConfig?.color || 'default';
    return <Tag color={cor} style={{ color: TEXTO_DA_TAG[cor] }}>{statusConfig?.label || valor}</Tag>;
  };

  const renderTipoCompraTag = (tipo: string | null | undefined): JSX.Element => {
    if (!tipo) return <Tag color="default">Não informado</Tag>;
    const config = TIPO_COMPRA_OPTIONS.find((t) => t.value === tipo);
    const cor = config?.color || 'default';
    return <Tag color={cor} style={{ color: TEXTO_DA_TAG[cor] }}>{config?.label || tipo}</Tag>;
  };

  // Sem rolagem horizontal (padrão responsivo, item 38): sempre na linha o produto (com o projeto
  // e o município, abaixo de lg) e as ações; Projeto e Coleção (a única que ordena) a partir de lg; o
  // resto por largura e, abaixo dela, na linha expandida. Etiquetas quebram linha em vez de passar.
  const columns: ColunaResponsiva<CompraRecord>[] = useMemo(() => [
    {
      title: 'Produto',
      dataIndex: 'produto_nome',
      key: 'produto',
      render: (nome: string | null, record: CompraRecord) => (
        <div>
          <Text strong className="break-words">{nome}</Text>
          {record.codigo_produto && (
            <div>
              <Text type="secondary" style={{ fontSize: 12 }}>
                Cód: {record.codigo_produto}
              </Text>
            </div>
          )}
          {apoioNoProduto && (
            <div>
              <Text type="secondary" className="break-words">
                {`${record.projeto_nome} · ${record.municipio_nome} - ${record.municipio_uf ?? record.uf ?? ''}`}
              </Text>
            </div>
          )}
        </div>
      ),
    },
    {
      title: 'Projeto',
      dataIndex: 'projeto_nome',
      key: 'projeto',
      responsive: VISIVEL_A_PARTIR.lg,
      render: (nome: string) => <Tag color="blue" className="max-w-full whitespace-normal break-words">{nome}</Tag>,
    },
    {
      // Coleção = família (projeto_geral_nome) ao lado da variante — reagrupar por coleção via ordenar.
      // ⚠️ sorter CLIENT-SIDE: ordena só a página carregada (ordering server-side não é wired aqui).
      // Única coluna que ordena: fica na linha a partir de lg.
      title: 'Coleção',
      dataIndex: 'projeto_geral_nome',
      key: 'projeto_geral',
      responsive: VISIVEL_A_PARTIR.lg,
      sorter: (a: CompraRecord, b: CompraRecord) =>
        (a.projeto_geral_nome ?? '').localeCompare(b.projeto_geral_nome ?? ''),
      render: (nome: string | undefined) =>
        nome ? <Tag color="geekblue" className="max-w-full whitespace-normal break-words">{nome}</Tag> : '—',
    },
    {
      title: 'UF',
      key: 'uf',
      responsive: VISIVEL_A_PARTIR.xxl,
      width: 60,
      render: (_: unknown, record: CompraRecord) => {
        const uf = record.municipio_uf || record.uf;
        return uf ? <Tag>{uf}</Tag> : <span style={{ color: '#bfbfbf' }}>—</span>;
      },
    },
    {
      title: 'Município',
      dataIndex: 'municipio_nome',
      key: 'municipio',
      responsive: VISIVEL_A_PARTIR.md,
      ellipsis: true,
    },
    {
      title: 'Data Compra',
      dataIndex: 'data_compra',
      key: 'data_compra',
      responsive: VISIVEL_A_PARTIR.xxl,
      width: 110,
      render: (data: string | null | undefined) =>
        data ? dayjs(data).format('DD/MM/YYYY') : <span style={{ color: '#bfbfbf' }}>—</span>,
    },
    {
      title: 'Quantidade',
      dataIndex: 'quantidade',
      key: 'quantidade',
      responsive: VISIVEL_A_PARTIR.sm,
      width: 100,
      align: 'right' as const,
      render: (val: number | null) => (
        <Text strong style={{ color: COR_DA_QUANTIDADE }}>
          {val?.toLocaleString('pt-BR') || 0}
        </Text>
      ),
    },
    {
      title: 'Utilizado',
      dataIndex: 'quantidade_utilizada',
      key: 'utilizado',
      responsive: VISIVEL_A_PARTIR.detalhe,
      width: 100,
      align: 'right' as const,
      render: (val: number | null) => val?.toLocaleString('pt-BR') || 0,
    },
    {
      title: 'Disponível',
      key: 'disponivel',
      responsive: VISIVEL_A_PARTIR.sm,
      width: 100,
      align: 'right' as const,
      render: (_: unknown, record: CompraRecord) => {
        const disponivel = calcularDisponivel(record.quantidade, record.quantidade_utilizada);
        const percent = record.quantidade > 0 ? Math.round((disponivel / record.quantidade) * 100) : 0;

        return (
          <Space direction="vertical" size={0} align="end">
            <Text strong style={{ color: disponivel > 0 ? COR_DO_DISPONIVEL : COR_DO_ESGOTADO }}>
              {disponivel.toLocaleString('pt-BR')}
            </Text>
            <Progress
              aria-label={`Disponível: ${percent}% da quantidade`}
              percent={percent}
              size="small"
              showInfo={false}
              strokeColor={percent > 20 ? '#52c41a' : percent > 10 ? '#faad14' : '#ff4d4f'}
              style={{ width: '100%', maxWidth: 60 }}
            />
          </Space>
        );
      },
    },
    {
      title: 'Ano Uso',
      dataIndex: 'ano_uso',
      key: 'ano_uso',
      responsive: VISIVEL_A_PARTIR.md,
      width: 90,
      align: 'center' as const,
      render: (ano: number | null) => ano ? <Tag>{ano}</Tag> : '-',
    },
    {
      title: 'Tipo Compra',
      dataIndex: 'tipo_compra',
      key: 'tipo_compra',
      responsive: VISIVEL_A_PARTIR.detalhe,
      render: (tipo: string | null) => renderTipoCompraTag(tipo),
    },
    {
      title: 'Kit de',
      dataIndex: 'tipo',
      key: 'tipo',
      responsive: VISIVEL_A_PARTIR.detalhe,
      render: (lado: LadoDoKit | null | undefined) => lado ?? 'Não informado',
    },
    {
      title: 'Status',
      key: 'status',
      responsive: VISIVEL_A_PARTIR.sm,
      width: 120,
      render: (_: unknown, record: CompraRecord) => {
        const disponivel = calcularDisponivel(record.quantidade, record.quantidade_utilizada);
        return renderStatusTag(record.status_uso ?? null, disponivel, record.quantidade);
      },
    },
    {
      title: 'Ações',
      key: 'acoes',
      width: larguraAcoesLinha(podeExcluir ? 2 : 1, acoesCompactas),
      render: (_: unknown, record: CompraRecord) => (
        <AcoesLinha
          compacto={acoesCompactas}
          alvo={nomeDaCompra(record)}
          acoes={[
            { chave: 'editar', rotulo: 'Editar', icone: <EditOutlined />, onClick: () => handleEdit(record) },
            ...(podeExcluir
              ? [{ chave: 'excluir', rotulo: 'Excluir', icone: <DeleteOutlined />, onClick: () => handleDelete(record), perigo: true }]
              : []),
          ]}
        />
      ),
    },
  ], [acoesCompactas, apoioNoProduto, podeExcluir]);

  return (
    <section className="p-6 bg-gray-100" style={{ minHeight: 'calc(100vh - 64px)' }} aria-labelledby="compras-title">
      {/* Header */}
      <header className="mb-6">
        <div className="flex flex-wrap justify-between items-start gap-3 mb-2">
          <div>
            <Title level={3} className="m-0" id="compras-title">
              <ShoppingCartOutlined className="mr-2" />
              Gestão de Compras/Materiais
            </Title>
            <Text type="secondary">
              Controle de estoque, distribuição e utilização de materiais didáticos
            </Text>
          </div>
          <Space wrap>
            {/* Item 38: saiu o "Exportar", que não fazia nada (não há export de compras no servidor). */}
            <Button type="primary" icon={<PlusOutlined />} onClick={handleCreate}>
              Nova Compra
            </Button>
          </Space>
        </div>
      </header>

      <DatImportsCentralizedBanner className="mb-4" />

      {/* Filters Card */}
      <nav aria-label="Filtros de busca">
      <Card className="mb-4" bodyStyle={{ paddingBottom: 12 }}>
        <Row gutter={[16, 16]}>
          <Col xs={24} sm={12} md={8} lg={4}>
            <label htmlFor="compras-filtro-busca" className="block mb-1">
              <Text type="secondary" style={{ fontSize: 12, textTransform: 'uppercase' }}>
                Buscar
              </Text>
            </label>
            <Input.Search
              id="compras-filtro-busca"
              placeholder="Produto, código..."
              allowClear
              value={filters.search}
              onChange={(e) => setFilters((prev) => ({ ...prev, search: e.target.value }))}
              onSearch={() => fetchData(1)}
            />
          </Col>
          <Col xs={24} sm={12} md={8} lg={3}>
            <label htmlFor="compras-filtro-projeto" className="block mb-1">
              <Text type="secondary" style={{ fontSize: 12, textTransform: 'uppercase' }}>
                Projeto
              </Text>
            </label>
            <Select
              id="compras-filtro-projeto"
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
          <Col xs={24} sm={12} md={8} lg={4}>
            <label htmlFor="compras-filtro-produto" className="block mb-1">
              <Text type="secondary" style={{ fontSize: 12, textTransform: 'uppercase' }}>
                Produto
              </Text>
            </label>
            <Select
              id="compras-filtro-produto"
              style={{ width: '100%' }}
              placeholder="Todos"
              allowClear
              showSearch
              optionFilterProp="label"
              value={filters.produto}
              onChange={(val) => setFilters((prev) => ({ ...prev, produto: val }))}
              options={produtos.map((p) => ({ label: p.nome, value: p.id }))}
            />
          </Col>
          <Col xs={24} sm={12} md={8} lg={3}>
            <label htmlFor="compras-filtro-uf" className="block mb-1">
              <Text type="secondary" style={{ fontSize: 12, textTransform: 'uppercase' }}>
                UF
              </Text>
            </label>
            <Select
              id="compras-filtro-uf"
              style={{ width: '100%' }}
              placeholder="Todos"
              allowClear
              value={filters.uf}
              onChange={(val) => setFilters((prev) => ({ ...prev, uf: val }))}
              options={UF_OPTIONS}
              showSearch
            />
          </Col>
          <Col xs={24} sm={12} md={8} lg={4}>
            <label htmlFor="compras-filtro-municipio" className="block mb-1">
              <Text type="secondary" style={{ fontSize: 12, textTransform: 'uppercase' }}>
                Município
              </Text>
            </label>
            <Select
              id="compras-filtro-municipio"
              style={{ width: '100%' }}
              placeholder="Buscar..."
              allowClear
              showSearch
              optionFilterProp="label"
              value={filters.municipio}
              onChange={(val) => setFilters((prev) => ({ ...prev, municipio: val }))}
              options={municipios.map((m) => ({ label: `${m.nome} - ${m.uf}`, value: m.id }))}
            />
          </Col>
          <Col xs={24} sm={12} md={8} lg={3}>
            <label htmlFor="compras-filtro-ano-uso" className="block mb-1">
              <Text type="secondary" style={{ fontSize: 12, textTransform: 'uppercase' }}>
                Ano Uso
              </Text>
            </label>
            <Select
              id="compras-filtro-ano-uso"
              style={{ width: '100%' }}
              placeholder="Todos"
              allowClear
              value={filters.ano_uso}
              onChange={(val) => setFilters((prev) => ({ ...prev, ano_uso: val }))}
              options={ANO_OPTIONS}
              virtual={false}
            />
          </Col>
          <Col xs={24} sm={12} md={8} lg={3}>
            <label htmlFor="compras-filtro-status" className="block mb-1">
              <Text type="secondary" style={{ fontSize: 12, textTransform: 'uppercase' }}>
                Status
              </Text>
            </label>
            <Select
              id="compras-filtro-status"
              style={{ width: '100%' }}
              placeholder="Todos"
              allowClear
              value={filters.status}
              onChange={(val) => setFilters((prev) => ({ ...prev, status: val }))}
              options={STATUS_OPTIONS}
            />
          </Col>
          <Col xs={24} sm={12} md={8} lg={4}>
            <label htmlFor="compras-filtro-tipo-compra" className="block mb-1">
              <Text type="secondary" style={{ fontSize: 12, textTransform: 'uppercase' }}>
                Tipo Compra
              </Text>
            </label>
            <Select
              id="compras-filtro-tipo-compra"
              style={{ width: '100%' }}
              placeholder="Todos"
              allowClear
              value={filters.tipo_compra}
              onChange={(val) => setFilters((prev) => ({ ...prev, tipo_compra: val }))}
              options={TIPO_COMPRA_OPTIONS}
            />
          </Col>
        </Row>
        <Divider style={{ margin: '16px 0 12px' }} />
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
        title={
          <Space>
            <Text strong>Resultados:</Text>
            <Text type="danger" strong>{pagination.total}</Text>
            <Text>registros</Text>
          </Space>
        }
      >
        <ResponsiveTable<CompraRecord>
          columns={columns}
          dataSource={compras}
          rowKey="id"
          loading={loading}
          nomeDaLinha={nomeDaCompra}
          pagination={{
            ...pagination,
            showSizeChanger: true,
            showTotal: (total, range) => `Mostrando ${range[0]} a ${range[1]} de ${total} registros`,
            onChange: handleTableChange,
          }}
          // Item 38: os totais numa linha só, fora das colunas (que mudam com a largura da tela).
          footer={(pageData) => {
            const totalQtd = pageData.reduce((sum: number, r: CompraRecord) => sum + (r.quantidade || 0), 0);
            const totalUtilizado = pageData.reduce((sum: number, r: CompraRecord) => sum + (r.quantidade_utilizada || 0), 0);
            const totalDisponivel = totalQtd - totalUtilizado;

            return (
              <Text strong>
                {`Total da página: quantidade ${totalQtd.toLocaleString('pt-BR')} · utilizado ${totalUtilizado.toLocaleString('pt-BR')} · disponível `}
                <Text style={{ color: totalDisponivel > 0 ? COR_DO_DISPONIVEL : COR_DO_ESGOTADO }}>
                  {totalDisponivel.toLocaleString('pt-BR')}
                </Text>
              </Text>
            );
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
          {STATUS_OPTIONS.map((s) => (
            <Space key={s.value}>
              <Tag color={s.color} style={{ color: TEXTO_DA_TAG[s.color] }}>{s.label}</Tag>
              <Text type="secondary">{s.legenda}</Text>
            </Space>
          ))}
        </Space>
      </Card>
      </aside>

      {/* Create/Edit Modal */}
      <Modal
        title={
          <div>
            <Title level={4} className="m-0">
              {editingCompra ? 'Editar Compra' : 'Nova Compra'}
            </Title>
            <Text type="secondary" style={{ fontSize: 13 }}>
              Registro de materiais didáticos
            </Text>
          </div>
        }
        open={modalVisible}
        onCancel={() => setModalVisible(false)}
        footer={
          <div className="flex justify-between">
            <div>
              {editingCompra && podeExcluir && (
                <Button
                  danger
                  type="text"
                  icon={<DeleteOutlined />}
                  onClick={() => {
                    setModalVisible(false);
                    handleDelete(editingCompra);
                  }}
                >
                  Excluir
                </Button>
              )}
            </div>
            <Space>
              <Button onClick={() => setModalVisible(false)}>Cancelar</Button>
              <Button type="primary" loading={salvando} onClick={() => form.submit()}>
                Salvar
              </Button>
            </Space>
          </div>
        }
        width={800}
        styles={{ body: { maxHeight: 'calc(100vh - 250px)', overflowY: 'auto' } }}
      >
        <Form
          form={form}
          layout="vertical"
          autoComplete="off"
          // FC-05: a compra nova conta para códigos; o resetFields de cada Nova Compra volta a este valor.
          initialValues={{ conta_para_codigos: true }}
          onFinish={handleSave}
          // O corpo do modal rola por dentro: sem isto o erro de um campo de baixo fica fora da vista.
          scrollToFirstError={{ focus: true }}
        >
          {/* Identificação */}
          <Card size="small" title="Identificação do Material" className="mb-4">
            <Row gutter={16}>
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
                {/* P#32: como no servidor, a descrição vale no lugar do produto cadastrado
                    (a compra importada costuma vir só com a descrição). */}
                <Form.Item
                  name="produto"
                  label="Produto"
                  dependencies={['descricao_produto']}
                  rules={[
                    ({ getFieldValue }) => ({
                      required: !String(getFieldValue('descricao_produto') ?? '').trim(),
                      message: 'Selecione o produto ou preencha a descrição',
                    }),
                  ]}
                >
                  <Select
                    placeholder="Selecione..."
                    allowClear
                    showSearch
                    optionFilterProp="label"
                    options={produtos.map((p) => ({ label: p.nome, value: p.id }))}
                  />
                </Form.Item>
              </Col>
            </Row>
            <Row gutter={16}>
              {/* #1637: codigo_produto saiu do form — e derivado do Produto (read-only,
                  exposto pelo serializer via produto.codigo). A tabela ja mostra "Cod:". */}
              <Col xs={24} sm={16}>
                <Form.Item name="descricao_produto" label="Descrição">
                  <Input placeholder="Descrição adicional..." />
                </Form.Item>
              </Col>
              <Col xs={24} sm={8}>
                {/* DEF-02: sem o lado a compra conta 0 códigos. Sem allowClear: obrigatório não se limpa. */}
                <Form.Item
                  name="tipo"
                  label="Kit de"
                  rules={[{ required: exigeLado, message: 'Selecione se o kit é de aluno ou de professor' }]}
                >
                  <Select placeholder={exigeLado ? 'Selecione...' : 'Não informado'} options={LADO_DO_KIT_OPTIONS} />
                </Form.Item>
              </Col>
            </Row>
          </Card>

          {/* Localização */}
          <Card size="small" title="Localização" className="mb-4">
            {/* P#31: saiu o campo UF — não filtrava os municípios, não ia no payload e travava
                a edição (a linha traz municipio_uf). O município já mostra "Nome - UF". */}
            <Row gutter={16}>
              <Col xs={24}>
                <Form.Item
                  name="municipio"
                  label="Município"
                  rules={[{ required: true, message: 'Selecione o município' }]}
                >
                  <Select
                    placeholder="Buscar município..."
                    showSearch
                    optionFilterProp="label"
                    options={municipios.map((m) => ({ label: `${m.nome} - ${m.uf}`, value: m.id }))}
                  />
                </Form.Item>
              </Col>
            </Row>
          </Card>

          {/* Quantidades */}
          <Card size="small" title="Quantidades e Uso" className="mb-4">
            <Row gutter={16}>
              <Col xs={12} sm={8}>
                <Form.Item
                  name="quantidade"
                  label="Quantidade"
                  rules={[{ required: true, message: 'Informe a quantidade' }]}
                >
                  <InputNumber min={0} style={{ width: '100%' }} placeholder="0" />
                </Form.Item>
              </Col>
              <Col xs={12} sm={8}>
                <Form.Item name="quantidade_utilizada" label="Utilizada">
                  <InputNumber min={0} style={{ width: '100%' }} placeholder="0" />
                </Form.Item>
              </Col>
              <Col xs={12} sm={8}>
                <Form.Item
                  name="ano_uso"
                  label="Ano de Uso"
                  rules={[{ required: exigeAno, message: 'Selecione o ano de uso' }]}
                >
                  <Select placeholder={exigeAno ? 'Selecione...' : 'Sem ano (pendente)'} options={opcoesDeAno(editingCompra?.ano_uso)} virtual={false} allowClear />
                </Form.Item>
              </Col>
            </Row>
          </Card>

          {/* Dados da Compra. #1637: fornecedor / nota fiscal / data de entrega saíram do
              modal do DAT — são fatos de PROCUREMENT do setor Controle (o DAT só visualiza).
              Enquanto o Controle não os registra na fonte, coletá-los aqui só perdia dado. */}
          <Card size="small" title="Dados da Compra" className="mb-4">
            <Row gutter={16}>
              <Col xs={24} sm={12}>
                <Form.Item
                  name="data_compra"
                  label="Data Compra"
                  rules={[{ required: exigeData, message: 'Informe a data da compra' }]}
                >
                  <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12}>
                <Form.Item
                  name="tipo_compra"
                  label="Tipo de Compra"
                  rules={[{ required: exigeTipo, message: 'Selecione o tipo de compra' }]}
                  extra={tipoSugerido ? 'Sugerido pelo sistema; confira.' : undefined}
                >
                  <Select
                    placeholder={exigeTipo ? 'Selecione...' : 'Não informado'}
                    options={TIPO_COMPRA_OPTIONS}
                    allowClear
                    onChange={esquecerSugestao}
                  />
                </Form.Item>
              </Col>
            </Row>
            <Row gutter={16}>
              <Col xs={24}>
                {/* FC-05: kit que não gera chave de inscrição na Formar sai do nr_codigos. A marca é escolha da
                    pessoa, sem regra por nome de projeto ou produto. */}
                <Form.Item
                  name="conta_para_codigos"
                  label="Conta para códigos"
                  valuePropName="checked"
                  extra="Marque Não para kits que não geram chave de inscrição na Formar, como os kits Avaliar da Gestão Escolar. Com Não, a compra sai só das chaves de inscrição; alunos e professores do registro continuam somando."
                >
                  <Switch checkedChildren="Sim" unCheckedChildren="Não" />
                </Form.Item>
              </Col>
            </Row>
          </Card>

          {/* Observações */}
          <Form.Item name="observacoes" label="Observações">
            <Input.TextArea rows={3} placeholder="Observações sobre a compra..." />
          </Form.Item>
        </Form>
      </Modal>
    </section>
  );
}
