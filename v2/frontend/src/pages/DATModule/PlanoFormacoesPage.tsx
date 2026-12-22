/**
 * Plano Anual - AS v2
 *
 * Pagina de gestao do plano anual de formacoes por Municipio + Projeto.
 * Cada linha representa uma combinacao unica de municipio/projeto com ate 15 formacoes.
 *
 * Visualizacao: tabela (as abas Calendario e Resumo, que so diziam "em desenvolvimento",
 * sairam em 05/11/2026; os endpoints `calendario` e `resumo-projeto` existem no backend).
 *
 * Sem rolagem horizontal (G30, decisão do dono): ResponsiveTable. As 20 células da matriz
 * (F1-F15, A1-A2, P1-P3) viraram UMA coluna Progresso, com o resumo do que foi realizado, e a
 * edição de cada célula fica na linha aberta (colunas `VISIVEL_A_PARTIR.detalhe`), com os mesmos
 * modais de antes. As tabelas do detalhe (modal) também não forçam largura.
 *
 * Ref: prompt-pagina-formacoes.md
 */

import { useState, useEffect, useMemo, type JSX, type ReactNode } from 'react';
import { useTableFilters, type TableFilterParams } from '../../hooks/useTableFilters';
import type { PaginatedResponse } from '../../types';
import {
  Card,
  Button,
  Space,
  Typography,
  Row,
  Col,
  Statistic,
  Select,
  Input,
  Tag,
  Modal,
  Form,
  DatePicker,
  InputNumber,
  message,
  Tooltip,
  Divider,
  Checkbox,
  Tabs,
  Alert,
  Grid,
} from 'antd';
import {
  PlusOutlined,
  ReloadOutlined,
  FilterOutlined,
  ClearOutlined,
  CalendarOutlined,
  ProjectOutlined,
  EditOutlined,
  DeleteOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  EnvironmentOutlined,
  VideoCameraOutlined,
  InfoCircleOutlined,
} from '@ant-design/icons';
import { errosDosCampos, mensagemDoErro } from '../AdminDAT/usuario_form_helpers';
import dayjs, { Dayjs } from 'dayjs';

import {
  listPlanoFormacoes,
  createPlanoFormacoes,
  updatePlanoFormacoes,
  deletePlanoFormacoes,
  getPlanoFormacoesStats,
  updateFormacaoInline,
  updateAcompanhamentoInline,
  updateProvaInline,
} from '../../api/datModule';
import { getMunicipiosOptions, getProjetosOptions } from '../../api/datModule';
import { useAcesso } from '../../contexts/AcessoContext';
import ResponsiveTable, { VISIVEL_A_PARTIR, type ColunaResponsiva } from '../../components/ResponsiveTable';
import CampoAno from '../../components/CampoAno';
import { REGRA_DO_ANO, anoDentroDoAceito } from '../../utils/anos';
import { AcoesLinha, larguraAcoesLinha, type AcaoDaLinha } from '../../components/AcoesLinha';

const { Title, Text } = Typography;

// ============================================================
// TYPE DEFINITIONS
// ============================================================

interface FormacaoItem {
  id?: number;
  numero: number;
  data: string | null;
  ch: number;
  modalidade: string | null;
  realizada: boolean;
}

interface PlanoFilters {
  search: string;
  uf: string | undefined;
  municipio: number | undefined;
  projeto: number | undefined;
  ano: number | undefined;
}

interface AcompanhamentoItem {
  id?: number;
  tipo: string;
  data: string | null;
  realizado: boolean;
}

interface ProvaItem {
  id?: number;
  numero: number;
  data: string | null;
  realizada: boolean;
}

interface PlanoFormacaoRecord {
  id: number;
  municipio: number;
  municipio_nome: string;
  municipio_uf: string;
  projeto: number;
  projeto_nome: string;
  // Família do projeto (read-only do serializer) — coluna ao lado da variante. H.1/#1897.
  projeto_geral_nome?: string;
  ano: number | null;
  coordenador: number | null;
  coordenador_nome: string | null;
  ch_estudo: number | null;
  ch_anual: number;
  observacoes: string | null;
  formacoes_list: FormacaoItem[];
  acompanhamentos_list: AcompanhamentoItem[];
  provas_list: ProvaItem[];
}

/** Quem a linha representa: nomeia o expandir e as ações ("Editar: Fortaleza - CE · Projeto X · 2026"). */
function nomeDoPlano(plano: PlanoFormacaoRecord): string {
  return `${plano.municipio_nome} - ${plano.municipio_uf} · ${plano.projeto_nome} · ${plano.ano ?? 'sem ano'}`;
}

/** Resumo da coluna Progresso: realizados sobre os previstos de cada tipo. */
function resumoDoProgresso(plano: PlanoFormacaoRecord): string {
  const formacoes = plano.formacoes_list ?? [];
  const acompanhamentos = plano.acompanhamentos_list ?? [];
  const provas = plano.provas_list ?? [];
  return [
    `${formacoes.filter((f) => f.realizada).length}/${formacoes.length} formações`,
    `${acompanhamentos.filter((a) => a.realizado).length}/${acompanhamentos.length} acompanhamentos`,
    `${provas.filter((p) => p.realizada).length}/${provas.length} provas`,
  ].join(' · ');
}

/** As células de edição na linha aberta: o rótulo da posição (F1, A1, P1...) em cima da célula. */
function celulasDeEdicao(itens: readonly { rotulo: string; celula: ReactNode }[]): JSX.Element {
  return (
    <div className="flex flex-wrap gap-2">
      {itens.map(({ rotulo, celula }) => (
        <div key={rotulo} className="rounded border border-gray-200 text-center" style={{ minWidth: 56 }}>
          <div className="text-xs text-gray-600">{rotulo}</div>
          {celula}
        </div>
      ))}
    </div>
  );
}

interface PlanoFormacaoFormValues {
  municipio: number;
  projeto: number;
  ano: number;
  ch_estudo: number | null;
  observacoes: string | null;
}

interface FormacaoInlineFormValues {
  data_formacao: Dayjs | null;
  carga_horaria: number | null;
  modalidade: string | null;
  realizada: boolean;
}

interface AcompanhamentoInlineFormValues {
  data: Dayjs | null;
  realizado: boolean;
}

interface ProvaInlineFormValues {
  data: Dayjs | null;
  realizada: boolean;
}

interface PlanoFormacoesStats {
  total_planos: number;
  total_formacoes: number;
  total_realizadas: number;
  taxa_realizacao: string;
  ch_total: number;
}

interface MunicipioOption {
  id: number;
  nome: string;
}

interface ProjetoOption {
  id: number;
  nome: string;
}

interface EditingFormacaoState {
  plano: PlanoFormacaoRecord;
  formacao: FormacaoItem;
}

interface EditingAcompanhamentoState {
  plano: PlanoFormacaoRecord;
  acomp: AcompanhamentoItem;
}

interface EditingProvaState {
  plano: PlanoFormacaoRecord;
  prova: ProvaItem;
}


// ============================================================
// CONSTANTS
// ============================================================

const MODALIDADE_OPTIONS = [
  { label: 'Presencial', value: 'presencial', icon: <EnvironmentOutlined />, color: 'green' },
  { label: 'Online', value: 'online', icon: <VideoCameraOutlined />, color: 'blue' },
];

// ============================================================
// COMPONENT
// ============================================================

const DEFAULT_PLANO_FILTERS: PlanoFilters = {
  search: '',
  uf: undefined,
  municipio: undefined,
  projeto: undefined,
  ano: undefined,
};

const buildPlanoParams = (f: PlanoFilters): TableFilterParams => ({
  ...(f.search && { search: f.search }),
  ...(f.uf && { uf: f.uf }),
  ...(f.municipio !== undefined && { municipio: f.municipio }),
  ...(f.projeto !== undefined && { projeto: f.projeto }),
  ...(f.ano !== undefined && { ano: f.ano }),
});

export default function PlanoFormacoesPage(): JSX.Element {
  // Options state
  const [municipios, setMunicipios] = useState<MunicipioOption[]>([]);
  const [projetos, setProjetos] = useState<ProjetoOption[]>([]);
  const [projetosComCompra, setProjetosComCompra] = useState<ProjetoOption[]>([]);

  const {
    data: planos,
    stats,
    statsError,
    loading,
    filters,
    setFilters,
    pagination,
    fetchData,
    handleClearFilters,
    handleTableChange,
    refresh,
  } = useTableFilters<PlanoFilters, PlanoFormacaoRecord, PlanoFormacoesStats>({
    defaultFilters: DEFAULT_PLANO_FILTERS,
    listFn: listPlanoFormacoes as unknown as (params: TableFilterParams) => Promise<PaginatedResponse<PlanoFormacaoRecord>>,
    statsFn: getPlanoFormacoesStats as unknown as (params: TableFilterParams) => Promise<PlanoFormacoesStats>,
    buildParams: buildPlanoParams,
    defaultOrdering: 'municipio__nome,projeto__nome',
    entityName: 'planos',
    showsStatsError: true, // aviso com o motivo e "Tentar de novo" acima dos cards
  });

  // Modal state
  const [modalVisible, setModalVisible] = useState<boolean>(false);
  const [editingPlano, setEditingPlano] = useState<PlanoFormacaoRecord | null>(null);
  const [form] = Form.useForm<PlanoFormacaoFormValues>();

  // Formacao edit modal
  const [formacaoModalVisible, setFormacaoModalVisible] = useState<boolean>(false);
  const [editingFormacao, setEditingFormacao] = useState<EditingFormacaoState | null>(null);
  const [formacaoForm] = Form.useForm<FormacaoInlineFormValues>();
  const [acompModalVisible, setAcompModalVisible] = useState<boolean>(false);
  const [editingAcomp, setEditingAcomp] = useState<EditingAcompanhamentoState | null>(null);
  const [acompForm] = Form.useForm<AcompanhamentoInlineFormValues>();
  const [provaModalVisible, setProvaModalVisible] = useState<boolean>(false);
  const [editingProva, setEditingProva] = useState<EditingProvaState | null>(null);
  const [provaForm] = Form.useForm<ProvaInlineFormValues>();

  // Detail modal
  const [detailModalVisible, setDetailModalVisible] = useState<boolean>(false);
  const [detailPlano, setDetailPlano] = useState<PlanoFormacaoRecord | null>(null);

  // Gate do botao Excluir (#1740): so quem pode executar a operacao restrita.
  // Gate do botao Excluir (#1740): o destroy exige `execute_restricted_operations` (superuser OU
  // Superintendencia). PR 7 das permissoes: a mesma policy, de /api/me/policies/. O backend ja e
  // autoritativo (403 + bloqueio de historico); evita exibir um botao que so retornaria erro.
  const canDeletePlano = useAcesso().caps.canExecuteRestrictedOperations;

  // ============================================================
  // DATA LOADING
  // ============================================================

  // Load options on mount
  useEffect(() => {
    const loadOptions = async () => {
      try {
        // #1976: plano aponta família, não variante-por-série. O filtro da listagem é consulta e
        // recebe todos; o modal segue a regra da compra (sem o projeto "em espera").
        const [munData, projData, projComCompraData] = await Promise.all([
          getMunicipiosOptions(),
          getProjetosOptions({ excludeKits: true }),
          getProjetosOptions({ excludeKits: true, comCompra: true }),
        ]);
        setMunicipios(munData);
        setProjetos(projData);
        setProjetosComCompra(projComCompraData);
      } catch (error) {
        message.error(`Erro ao carregar opções: ${(error as Error).message}`);
      }
    };
    void loadOptions();
  }, []);

  // ============================================================
  // HANDLERS
  // ============================================================

  const handleCreate = () => {
    setEditingPlano(null);
    form.resetFields();
    // Default = ano vigente (o serializer confirma o default no server, RD-06 Fortaleza).
    form.setFieldsValue({ ano: dayjs().year() });
    setModalVisible(true);
  };

  // O plano já gravado num projeto "em espera" continua mostrando o nome dele no modal (o campo
  // fica travado na edição; a lista só esconde o projeto para quem cria plano novo).
  const opcoesProjetoDoModal = useMemo(() => {
    const opcoes = projetosComCompra.map((p) => ({ label: p.nome, value: p.id }));
    if (editingPlano && !projetosComCompra.some((p) => p.id === editingPlano.projeto)) {
      opcoes.push({ label: editingPlano.projeto_nome, value: editingPlano.projeto });
    }
    return opcoes;
  }, [projetosComCompra, editingPlano]);

  const handleEdit = (record: PlanoFormacaoRecord) => {
    setEditingPlano(record);
    form.setFieldsValue({
      municipio: record.municipio,
      projeto: record.projeto,
      ano: record.ano ?? dayjs().year(),
      ch_estudo: record.ch_estudo,
      observacoes: record.observacoes,
    });
    setModalVisible(true);
  };

  const handleDelete = (record: PlanoFormacaoRecord) => {
    Modal.confirm({
      title: 'Confirmar exclusão',
      // O servidor recusa (409) plano com formação concluída, para preservar o histórico.
      content: `Excluir o plano de "${record.municipio_nome}" - "${record.projeto_nome}"? As formações, os acompanhamentos e as provas do plano também são excluídos. Plano com formação concluída não pode ser excluído, para preservar o histórico.`,
      okText: 'Sim, excluir',
      okType: 'danger',
      cancelText: 'Cancelar',
      onOk: async () => {
        try {
          await deletePlanoFormacoes(record.id);
          message.success('Plano excluído com sucesso');
          void refresh();
        } catch (error) {
          message.error(`Erro ao excluir: ${(error as Error).message}`);
        }
      },
    });
  };

  const handleSave = async (values: PlanoFormacaoFormValues) => {
    try {
      if (editingPlano) {
        await updatePlanoFormacoes(editingPlano.id, values as unknown as Record<string, unknown>);
        message.success('Plano atualizado com sucesso');
      } else {
        await createPlanoFormacoes(values as unknown as Record<string, unknown>);
        message.success('Plano criado com sucesso');
      }
      setModalVisible(false);
      form.resetFields();
      void refresh();
    } catch (error) {
      form.setFields(errosDosCampos(error));
      message.error(`Erro: ${mensagemDoErro(error)}`);
    }
  };

  const handleViewDetail = (record: PlanoFormacaoRecord) => {
    setDetailPlano(record);
    setDetailModalVisible(true);
  };

  // Formacao cell click
  const handleFormacaoClick = (plano: PlanoFormacaoRecord, formacao: FormacaoItem) => {
    setEditingFormacao({ plano, formacao });
    formacaoForm.setFieldsValue({
      data_formacao: formacao.data ? dayjs(formacao.data) : null,
      carga_horaria: formacao.ch,
      modalidade: formacao.modalidade,
      realizada: formacao.realizada,
    });
    setFormacaoModalVisible(true);
  };

  const handleFormacaoSave = async (values: FormacaoInlineFormValues) => {
    if (!editingFormacao) return;
    try {
      const payload = {
        ...values,
        data_formacao: values.data_formacao?.format('YYYY-MM-DD') || null,
      };
      await updateFormacaoInline(editingFormacao.plano.id, editingFormacao.formacao.numero, payload);
      message.success('Formação atualizada');
      setFormacaoModalVisible(false);
      void refresh();
    } catch (error) {
      formacaoForm.setFields(errosDosCampos(error));
      message.error(`Erro: ${mensagemDoErro(error)}`);
    }
  };

  // Acompanhamento cell click (edicao inline — #1913)
  const handleAcompanhamentoClick = (plano: PlanoFormacaoRecord, acomp: AcompanhamentoItem) => {
    setEditingAcomp({ plano, acomp });
    acompForm.setFieldsValue({
      data: acomp.data ? dayjs(acomp.data) : null,
      realizado: acomp.realizado,
    });
    setAcompModalVisible(true);
  };

  const handleAcompanhamentoSave = async (values: AcompanhamentoInlineFormValues) => {
    if (!editingAcomp) return;
    try {
      const payload = {
        // Campo gravável do AcompanhamentoSerializer é `data_acompanhamento` (não `data`):
        // com partial=True o DRF descartava a chave desconhecida → a data nunca persistia.
        data_acompanhamento: values.data?.format('YYYY-MM-DD') || null,
        realizado: values.realizado,
      };
      await updateAcompanhamentoInline(
        editingAcomp.plano.id,
        editingAcomp.acomp.tipo as 'primeiro' | 'segundo',
        payload,
      );
      message.success('Acompanhamento atualizado');
      setAcompModalVisible(false);
      void refresh();
    } catch (error) {
      acompForm.setFields(errosDosCampos(error));
      message.error(`Erro: ${mensagemDoErro(error)}`);
    }
  };

  // Prova cell click (edicao inline — #1913)
  const handleProvaClick = (plano: PlanoFormacaoRecord, prova: ProvaItem) => {
    setEditingProva({ plano, prova });
    provaForm.setFieldsValue({
      data: prova.data ? dayjs(prova.data) : null,
      realizada: prova.realizada,
    });
    setProvaModalVisible(true);
  };

  const handleProvaSave = async (values: ProvaInlineFormValues) => {
    if (!editingProva) return;
    try {
      const payload = {
        // Campo gravável do ProvaSerializer é `data_prova` (não `data`) — mesmo bug do dangling.
        data_prova: values.data?.format('YYYY-MM-DD') || null,
        realizada: values.realizada,
      };
      await updateProvaInline(editingProva.plano.id, editingProva.prova.numero, payload);
      message.success('Prova atualizada');
      setProvaModalVisible(false);
      void refresh();
    } catch (error) {
      provaForm.setFields(errosDosCampos(error));
      message.error(`Erro: ${mensagemDoErro(error)}`);
    }
  };

  // ============================================================
  // RENDER HELPERS
  // ============================================================

  const renderFormacaoCell = (plano: PlanoFormacaoRecord, formacao: FormacaoItem | undefined) => {
    if (!formacao) return <Text type="secondary">-</Text>;

    const hasData = formacao.data;
    const modalidadeConfig = MODALIDADE_OPTIONS.find((m) => m.value === formacao.modalidade);

    return (
      <div
        role="button"
        tabIndex={0}
        aria-label={`Editar formação ${formacao.numero}`}
        style={{ textAlign: 'center', cursor: 'pointer', padding: 4 }}
        onClick={() => handleFormacaoClick(plano, formacao)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleFormacaoClick(plano, formacao);
          }
        }}
      >
        {hasData ? (
          <>
            <div style={{ fontSize: 12, fontWeight: 500 }}>
              {dayjs(formacao.data).format('DD/MM')}
            </div>
            <Tag
              color={modalidadeConfig?.color || 'default'}
              style={{ fontSize: 10, margin: 0 }}
            >
              {formacao.ch}h {formacao.modalidade === 'online' ? 'Onl.' : 'Pres.'}
            </Tag>
            {formacao.realizada && (
              <CheckCircleOutlined className="text-green-500 text-[10px] ml-0.5" />
            )}
          </>
        ) : (
          <Text type="secondary" style={{ fontSize: 12 }}>-</Text>
        )}
      </div>
    );
  };

  const renderAcompanhamentoCell = (plano: PlanoFormacaoRecord, index: number) => {
    const acomp = plano.acompanhamentos_list?.[index];
    if (!acomp) return <Text type="secondary">-</Text>;

    return (
      <div
        role="button"
        tabIndex={0}
        aria-label={`Editar acompanhamento ${acomp.tipo}`}
        style={{ textAlign: 'center', cursor: 'pointer', padding: 4 }}
        onClick={() => handleAcompanhamentoClick(plano, acomp)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleAcompanhamentoClick(plano, acomp);
          }
        }}
      >
        {acomp.realizado ? (
          <CheckCircleOutlined className="text-green-500" />
        ) : (
          <ClockCircleOutlined className="text-gray-400" />
        )}
        {acomp.data && (
          <div style={{ fontSize: 10 }}>{dayjs(acomp.data).format('DD/MM')}</div>
        )}
      </div>
    );
  };

  const renderProvaCell = (plano: PlanoFormacaoRecord, index: number) => {
    const prova = plano.provas_list?.[index];
    if (!prova) return <Text type="secondary">-</Text>;

    return (
      <div
        role="button"
        tabIndex={0}
        aria-label={`Editar prova ${prova.numero}`}
        style={{ textAlign: 'center', cursor: 'pointer', padding: 4 }}
        onClick={() => handleProvaClick(plano, prova)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleProvaClick(plano, prova);
          }
        }}
      >
        {prova.realizada ? (
          <CheckCircleOutlined className="text-green-500" />
        ) : (
          <ClockCircleOutlined className="text-gray-400" />
        )}
        {prova.data && (
          <div style={{ fontSize: 10 }}>{dayjs(prova.data).format('DD/MM')}</div>
        )}
      </div>
    );
  };

  // ============================================================
  // TABLE COLUMNS (memoized §16 Epic #459)
  // ============================================================

  const telas = Grid.useBreakpoint();
  const acoesCompactas = !telas.sm;

  const columns = useMemo<ColunaResponsiva<PlanoFormacaoRecord>[]>(() => [
    {
      title: 'Município',
      dataIndex: 'municipio_nome',
      key: 'municipio',
      render: (nome: string, record: PlanoFormacaoRecord) => (
        <div>
          <Text strong>{nome}</Text>
          <div style={{ fontSize: 12, color: '#888' }}>{record.municipio_uf}</div>
          {/* Abaixo de sm a coluna Progresso some: o resumo vai junto do município. */}
          {acoesCompactas && <div>{resumoDoProgresso(record)}</div>}
        </div>
      ),
    },
    {
      title: 'Projeto',
      dataIndex: 'projeto_nome',
      key: 'projeto',
      responsive: VISIVEL_A_PARTIR.md,
      ellipsis: true,
    },
    {
      // Coleção = família (projeto_geral_nome) ao lado da variante. ⚠️ sorter CLIENT-SIDE (só a página carregada).
      title: 'Coleção',
      dataIndex: 'projeto_geral_nome',
      key: 'projeto_geral',
      responsive: VISIVEL_A_PARTIR.lg,
      sorter: (a: PlanoFormacaoRecord, b: PlanoFormacaoRecord) =>
        (a.projeto_geral_nome ?? '').localeCompare(b.projeto_geral_nome ?? ''),
      // A coleção pode ter nome longo: a tag quebra linha em vez de passar da célula.
      render: (nome: string | undefined) =>
        nome ? (
          <Tag color="geekblue" style={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{nome}</Tag>
        ) : (
          <Text type="secondary">—</Text>
        ),
    },
    {
      title: 'Coord.',
      dataIndex: 'coordenador_nome',
      key: 'coordenador',
      responsive: VISIVEL_A_PARTIR.xl,
      ellipsis: true,
      render: (nome: string | null) => nome || <Text type="secondary">-</Text>,
    },
    {
      title: 'Ano',
      dataIndex: 'ano',
      key: 'ano',
      responsive: VISIVEL_A_PARTIR.md,
      width: 64,
      align: 'center' as const,
      render: (ano: number | null) => (ano != null ? <Text>{ano}</Text> : <Text type="secondary">-</Text>),
    },
    {
      title: 'Progresso',
      key: 'progresso',
      responsive: VISIVEL_A_PARTIR.sm,
      width: 168,
      render: (_: unknown, record: PlanoFormacaoRecord) => resumoDoProgresso(record),
    },
    {
      title: 'CH',
      dataIndex: 'ch_anual',
      key: 'ch_anual',
      responsive: VISIVEL_A_PARTIR.md,
      width: 64,
      align: 'center' as const,
      render: (ch: number) => <Text strong>{ch}h</Text>,
    },
    // A edição célula a célula (antes F1-F15, A1-A2 e P1-P3 na linha) fica só na linha aberta.
    {
      title: 'Formações',
      key: 'formacoes',
      responsive: VISIVEL_A_PARTIR.detalhe,
      render: (_: unknown, record: PlanoFormacaoRecord) =>
        celulasDeEdicao(
          Array.from({ length: 15 }, (_x, i) => ({
            rotulo: `F${i + 1}`,
            celula: renderFormacaoCell(record, record.formacoes_list?.find((f) => f.numero === i + 1)),
          })),
        ),
    },
    {
      title: 'Acompanhamentos',
      key: 'acompanhamentos',
      responsive: VISIVEL_A_PARTIR.detalhe,
      render: (_: unknown, record: PlanoFormacaoRecord) =>
        celulasDeEdicao([0, 1].map((i) => ({ rotulo: `A${i + 1}`, celula: renderAcompanhamentoCell(record, i) }))),
    },
    {
      title: 'Provas',
      key: 'provas',
      responsive: VISIVEL_A_PARTIR.detalhe,
      render: (_: unknown, record: PlanoFormacaoRecord) =>
        celulasDeEdicao([0, 1, 2].map((i) => ({ rotulo: `P${i + 1}`, celula: renderProvaCell(record, i) }))),
    },
    {
      title: 'Ações',
      key: 'acoes',
      width: larguraAcoesLinha(canDeletePlano ? 3 : 2, acoesCompactas),
      render: (_: unknown, record: PlanoFormacaoRecord) => {
        const acoes: AcaoDaLinha[] = [
          { chave: 'ver', rotulo: 'Ver detalhes', icone: <InfoCircleOutlined />, onClick: () => handleViewDetail(record) },
          { chave: 'editar', rotulo: 'Editar', icone: <EditOutlined />, onClick: () => handleEdit(record) },
          ...(canDeletePlano
            ? [{ chave: 'excluir', rotulo: 'Excluir', icone: <DeleteOutlined />, onClick: () => handleDelete(record), perigo: true }]
            : []),
        ];
        return <AcoesLinha compacto={acoesCompactas} alvo={nomeDoPlano(record)} acoes={acoes} />;
      },
    },
  ], [canDeletePlano, acoesCompactas]);

  // ============================================================
  // RENDER
  // ============================================================

  return (
    <section className="p-6" aria-labelledby="plano-formacoes-title">
      {/* Header */}
      <header className="mb-6 flex flex-wrap justify-between items-center gap-3">
        <div>
          <Title level={3} className="m-0" id="plano-formacoes-title">Plano Anual</Title>
          <Text type="secondary">Gestão do plano anual de formações por município e projeto</Text>
        </div>
        <Space>
          <Button type="primary" icon={<PlusOutlined />} onClick={handleCreate}>
            Novo Plano
          </Button>
        </Space>
      </header>

      {/* Stats Cards — erro nelas não derruba a lista: aviso com o motivo */}
      {statsError && (
        <Alert
          type="warning"
          showIcon
          className="mb-4"
          message="Não foi possível carregar as estatísticas"
          description={statsError}
          action={
            <Button size="small" onClick={() => void refresh()} loading={loading}>
              Tentar de novo
            </Button>
          }
        />
      )}
      {stats && (
        <Row gutter={16} className="mb-4">
          <Col xs={24} sm={12} md={6}>
            <Card>
              <Statistic
                title="Total de planos"
                value={stats.total_planos}
                prefix={<ProjectOutlined />}
              />
            </Card>
          </Col>
          <Col xs={24} sm={12} md={6}>
            <Card>
              <Tooltip title="Aguardando reprocessamento dos dados (parser de Formações por ano)">
                <Statistic
                  title={`Formações ${new Date().getFullYear()}`}
                  value="—"
                  valueStyle={{ color: '#bfbfbf' }}
                  prefix={<CalendarOutlined />}
                />
              </Tooltip>
            </Card>
          </Col>
          <Col xs={24} sm={12} md={6}>
            <Card>
              <Tooltip title="Aguardando reprocessamento dos dados (cálculo de Formacao.realizada)">
                <Statistic
                  title="Realizadas"
                  value="—"
                  valueStyle={{ color: '#bfbfbf' }}
                  prefix={<CheckCircleOutlined />}
                />
              </Tooltip>
            </Card>
          </Col>
          <Col xs={24} sm={12} md={6}>
            <Card>
              <Tooltip title="Aguardando recálculo de CH total (PlanoFormacoes.recalcular_ch)">
                <Statistic
                  title="CH Total"
                  value="—"
                  valueStyle={{ color: '#bfbfbf' }}
                  prefix={<ClockCircleOutlined />}
                />
              </Tooltip>
            </Card>
          </Col>
        </Row>
      )}

      {/* Filters */}
      <nav aria-label="Filtros de busca">
      <Card className="mb-4" bodyStyle={{ paddingBottom: 12 }}>
        <Row gutter={[16, 16]}>
          <Col xs={24} sm={12} md={6} lg={4}>
            <div className="mb-1">
              <Text type="secondary" style={{ fontSize: 12, textTransform: 'uppercase' }}>Buscar</Text>
            </div>
            <Input.Search
              placeholder="Município, projeto..."
              allowClear
              value={filters.search}
              onChange={(e) => setFilters((prev) => ({ ...prev, search: e.target.value }))}
              onSearch={() => fetchData(1)}
            />
          </Col>
          <Col xs={12} sm={6} md={4} lg={3}>
            <div className="mb-1">
              <Text type="secondary" style={{ fontSize: 12, textTransform: 'uppercase' }}>Município</Text>
            </div>
            <Select
              style={{ width: '100%' }}
              placeholder="Todos"
              allowClear
              showSearch
              optionFilterProp="label"
              value={filters.municipio}
              onChange={(val) => setFilters((prev) => ({ ...prev, municipio: val }))}
              options={municipios.map((m) => ({ label: m.nome, value: m.id }))}
            />
          </Col>
          <Col xs={12} sm={6} md={4} lg={3}>
            <div className="mb-1">
              <Text type="secondary" style={{ fontSize: 12, textTransform: 'uppercase' }}>Projeto</Text>
            </div>
            <Select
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
          {/* Filtro de coordenador removido (#1849, opção B): coordenador virou Usuario (import-only);
              a busca por nome do coordenador é coberta pela busca geral (search_fields). */}
          <Col xs={12} sm={6} md={4} lg={3}>
            <div className="mb-1">
              <Text type="secondary" style={{ fontSize: 12, textTransform: 'uppercase' }}>Ano</Text>
            </div>
            <CampoAno
              aria-label="Filtrar por ano"
              style={{ width: '100%' }}
              placeholder="Todos"
              value={filters.ano ?? null}
              onChange={(ano) => setFilters((prev) => ({ ...prev, ano: anoDentroDoAceito(ano) ? ano : undefined }))}
            />
          </Col>
        </Row>
        <Divider className="my-4 mb-3" />
        <div className="flex flex-wrap justify-end gap-2">
          <Button icon={<ClearOutlined />} onClick={handleClearFilters}>Limpar</Button>
          <Button icon={<ReloadOutlined />} onClick={() => fetchData(1)} loading={loading}>Atualizar</Button>
          <Button type="primary" icon={<FilterOutlined />} onClick={() => fetchData(1)}>Filtrar</Button>
        </div>
      </Card>
      </nav>

      {/* Main Content */}
      <section aria-label="Conteúdo principal">
        <Card>
          <ResponsiveTable<PlanoFormacaoRecord>
            columns={columns}
            dataSource={planos}
            rowKey="id"
            loading={loading}
            nomeDaLinha={nomeDoPlano}
            pagination={{
              ...pagination,
              showSizeChanger: true,
              showTotal: (total, range) => `Mostrando ${range[0]} a ${range[1]} de ${total}`,
              onChange: handleTableChange,
            }}
            size="small"
          />
        </Card>
      </section>

      {/* Create/Edit Modal */}
      <Modal
        title={editingPlano ? 'Editar Plano' : 'Novo Plano'}
        open={modalVisible}
        onCancel={() => setModalVisible(false)}
        footer={
          <Space>
            <Button onClick={() => setModalVisible(false)}>Cancelar</Button>
            <Button type="primary" onClick={() => form.submit()}>Salvar</Button>
          </Space>
        }
        width={600}
      >
        <Form form={form} layout="vertical" autoComplete="off" onFinish={handleSave}>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item
                name="municipio"
                label="Município"
                rules={[{ required: true, message: 'Selecione o município' }]}
              >
                <Select
                  placeholder="Selecione..."
                  showSearch
                  optionFilterProp="label"
                  disabled={!!editingPlano}
                  options={municipios.map((m) => ({ label: m.nome, value: m.id }))}
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="projeto"
                label="Projeto"
                rules={[{ required: true, message: 'Selecione o projeto' }]}
              >
                <Select
                  placeholder="Selecione..."
                  showSearch
                  optionFilterProp="label"
                  disabled={!!editingPlano}
                  options={opcoesProjetoDoModal}
                />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={8}>
              <Form.Item
                name="ano"
                label="Ano"
                rules={[{ required: true, message: 'Informe o ano' }, REGRA_DO_ANO]}
              >
                <CampoAno style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            {/* Campo de coordenador removido do form (#1849, opção B): é a pessoa que coordenou,
                autoritativo do import da Agenda — exibido na tabela, não editável aqui. */}
            <Col span={8}>
              <Form.Item name="ch_estudo" label="CH Estudo (horas)">
                <InputNumber style={{ width: '100%' }} min={0} step={0.5} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="observacoes" label="Observações">
            <Input.TextArea rows={3} />
          </Form.Item>
        </Form>
      </Modal>

      {/* Formacao Edit Modal */}
      <Modal
        title={`Editar Formação ${editingFormacao?.formacao?.numero || ''}`}
        open={formacaoModalVisible}
        onCancel={() => setFormacaoModalVisible(false)}
        footer={
          <Space>
            <Button onClick={() => setFormacaoModalVisible(false)}>Cancelar</Button>
            <Button type="primary" onClick={() => formacaoForm.submit()}>Salvar</Button>
          </Space>
        }
        width={400}
      >
        <Form form={formacaoForm} layout="vertical" autoComplete="off" onFinish={handleFormacaoSave}>
          <Form.Item name="data_formacao" label="Data">
            <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
          </Form.Item>
          <Form.Item name="carga_horaria" label="Carga Horária (horas)">
            <InputNumber style={{ width: '100%' }} min={0.5} max={24} step={0.5} />
          </Form.Item>
          <Form.Item name="modalidade" label="Modalidade">
            <Select
              options={MODALIDADE_OPTIONS.map((m) => ({ label: m.label, value: m.value }))}
            />
          </Form.Item>
          <Form.Item name="realizada" valuePropName="checked">
            <Checkbox>Realizada</Checkbox>
          </Form.Item>
        </Form>
      </Modal>

      {/* Acompanhamento Edit Modal (#1913) */}
      <Modal
        title={`Editar Acompanhamento ${editingAcomp?.acomp?.tipo || ''}`}
        open={acompModalVisible}
        onCancel={() => setAcompModalVisible(false)}
        footer={
          <Space>
            <Button onClick={() => setAcompModalVisible(false)}>Cancelar</Button>
            <Button type="primary" onClick={() => acompForm.submit()}>Salvar</Button>
          </Space>
        }
        width={400}
      >
        <Form form={acompForm} layout="vertical" autoComplete="off" onFinish={handleAcompanhamentoSave}>
          <Form.Item name="data" label="Data">
            <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
          </Form.Item>
          <Form.Item name="realizado" valuePropName="checked">
            <Checkbox>Realizado</Checkbox>
          </Form.Item>
        </Form>
      </Modal>

      {/* Prova Edit Modal (#1913) */}
      <Modal
        title={`Editar Prova ${editingProva?.prova?.numero || ''}`}
        open={provaModalVisible}
        onCancel={() => setProvaModalVisible(false)}
        footer={
          <Space>
            <Button onClick={() => setProvaModalVisible(false)}>Cancelar</Button>
            <Button type="primary" onClick={() => provaForm.submit()}>Salvar</Button>
          </Space>
        }
        width={400}
      >
        <Form form={provaForm} layout="vertical" autoComplete="off" onFinish={handleProvaSave}>
          <Form.Item name="data" label="Data">
            <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
          </Form.Item>
          <Form.Item name="realizada" valuePropName="checked">
            <Checkbox>Realizada</Checkbox>
          </Form.Item>
        </Form>
      </Modal>

      {/* Detail Modal */}
      <Modal
        title={`Detalhes: ${detailPlano?.municipio_nome} - ${detailPlano?.projeto_nome}`}
        open={detailModalVisible}
        onCancel={() => setDetailModalVisible(false)}
        footer={<Button onClick={() => setDetailModalVisible(false)}>Fechar</Button>}
        width={800}
      >
        {detailPlano && (
          <Tabs
            items={[
              {
                key: 'formacoes',
                label: 'Formações',
                children: (
                  <ResponsiveTable<FormacaoItem>
                    dataSource={detailPlano.formacoes_list || []}
                    rowKey="id"
                    size="small"
                    pagination={false}
                    nomeDaLinha={(f) => `formação ${f.numero}`}
                    columns={[
                      { title: '#', dataIndex: 'numero', width: 48 },
                      { title: 'Data', dataIndex: 'data', render: (d: string | null) => d ? dayjs(d).format('DD/MM/YYYY') : '-' },
                      { title: 'CH', dataIndex: 'ch', responsive: VISIVEL_A_PARTIR.sm, render: (_v, f) => `${f.ch}h` },
                      { title: 'Modalidade', dataIndex: 'modalidade', responsive: VISIVEL_A_PARTIR.sm, render: (m) => m === 'online' ? 'Online' : 'Presencial' },
                      { title: 'Realizada', dataIndex: 'realizada', width: 96, render: (v) => v ? <CheckCircleOutlined className="text-green-500" /> : '-' },
                    ]}
                  />
                ),
              },
              {
                key: 'acompanhamentos',
                label: 'Acompanhamentos',
                children: (
                  <ResponsiveTable<AcompanhamentoItem>
                    dataSource={detailPlano.acompanhamentos_list || []}
                    rowKey="id"
                    size="small"
                    pagination={false}
                    nomeDaLinha={(a) => `acompanhamento ${a.tipo}`}
                    columns={[
                      { title: 'Tipo', dataIndex: 'tipo', render: (t) => t === 'primeiro' ? '1º Acomp.' : '2º Acomp.' },
                      { title: 'Data', dataIndex: 'data', render: (d: string | null) => d ? dayjs(d).format('DD/MM/YYYY') : '-' },
                      { title: 'Realizado', dataIndex: 'realizado', render: (v) => v ? <CheckCircleOutlined className="text-green-500" /> : '-' },
                    ]}
                  />
                ),
              },
              {
                key: 'provas',
                label: 'Provas',
                children: (
                  <ResponsiveTable<ProvaItem>
                    dataSource={detailPlano.provas_list || []}
                    rowKey="id"
                    size="small"
                    pagination={false}
                    nomeDaLinha={(p) => `prova ${p.numero}`}
                    columns={[
                      { title: '#', dataIndex: 'numero', width: 48 },
                      { title: 'Data', dataIndex: 'data', render: (d: string | null) => d ? dayjs(d).format('DD/MM/YYYY') : '-' },
                      { title: 'Realizada', dataIndex: 'realizada', render: (v) => v ? <CheckCircleOutlined className="text-green-500" /> : '-' },
                    ]}
                  />
                ),
              },
            ]}
          />
        )}
      </Modal>
    </section>
  );
}
