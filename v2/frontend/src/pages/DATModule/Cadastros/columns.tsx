/**
 * Column definitions for CadastrosPage
 * Issue #303: Split large DATModule pages
 *
 * Sem rolagem horizontal (G30, padrão responsivo): colunas do ResponsiveTable. Sempre na linha o
 * município (identidade) e as ações (AcoesLinha; no celular, o menu "Mais ações"); a Coleção sobe
 * a partir de sm, as etapas de md e o Progresso (AVALIAR) só de xxl. O que some vai para a linha
 * expandida, onde as etapas continuam clicáveis. Alunos, Profs., Códs e Link saíram: o cadastro não
 * tem esses campos, e as colunas ficavam sempre em "-".
 */

import { Space, Tag, Typography, Tooltip, Steps } from 'antd';
import {
  EditOutlined,
  DeleteOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { VISIVEL_A_PARTIR, type ColunaResponsiva } from '../../../components/ResponsiveTable';
import { AcoesLinha, larguraAcoesLinha } from '../../../components/AcoesLinha';
import { numero } from '../../../utils/formato';
import { PLATAFORMAS } from './constants';
import { renderStatusIcon, getStepStatus, getCurrentStep } from './helpers';
import type { CadastroRecord } from './types';

const { Text } = Typography;

/**
 * Column handlers interface
 */
export interface ColumnHandlers {
  onQuickStatusUpdate: (record: CadastroRecord, field: string, newStatus: string) => void;
  onEdit: (record: CadastroRecord) => void;
  onDelete: (record: CadastroRecord) => void;
}

function municipioComUf(record: CadastroRecord): string {
  return record.uf ? `${record.municipio_nome} - ${record.uf}` : record.municipio_nome;
}

/** Quem a linha representa: nomeia o expandir e as ações ("Editar: Fortaleza - CE · Coleção X"). */
export function nomeDoCadastro(record: CadastroRecord): string {
  return `${municipioComUf(record)} · ${record.projeto_geral_nome}${record.ano ? ` · ${record.ano}` : ''}`;
}

/** A coleção pode ter nome longo: a tag quebra linha em vez de passar da célula. */
const TAG_QUEBRA = { whiteSpace: 'normal', overflowWrap: 'anywhere' } as const;

function colunaAcoes(
  { onEdit, onDelete }: ColumnHandlers,
  acoesCompactas: boolean,
): ColunaResponsiva<CadastroRecord> {
  return {
    title: 'Ações',
    key: 'acoes',
    width: larguraAcoesLinha(2, acoesCompactas),
    render: (_, record) => (
      <AcoesLinha
        compacto={acoesCompactas}
        alvo={nomeDoCadastro(record)}
        acoes={[
          { chave: 'editar', rotulo: 'Editar', icone: <EditOutlined />, onClick: () => onEdit(record) },
          {
            chave: 'excluir',
            rotulo: 'Excluir',
            icone: <DeleteOutlined />,
            onClick: () => onDelete(record),
            perigo: true,
          },
        ]}
      />
    ),
  };
}

/**
 * Creates column definitions for FORMAR platform
 * @param handlers - Event handlers object
 * @returns Column definitions
 */
export function getColumnsFormar(handlers: ColumnHandlers, acoesCompactas = false): ColunaResponsiva<CadastroRecord>[] {
  const { onQuickStatusUpdate } = handlers;
  return [
    {
      title: 'Município',
      key: 'municipio',
      render: (_, record) => (
        <>
          <Text strong>
            {municipioComUf(record)}
          </Text>
          {record.ano && <Text type="secondary" className="block">{record.ano}</Text>}
        </>
      ),
    },
    {
      title: 'Coleção',
      dataIndex: 'projeto_geral_nome',
      key: 'projeto',
      responsive: VISIVEL_A_PARTIR.sm,
      render: (nome: string) => <Tag color="blue" style={TAG_QUEBRA}>{nome}</Tag>,
    },
    {
      title: 'Criação Curso',
      key: 'criacao_curso',
      responsive: VISIVEL_A_PARTIR.md,
      width: 96,
      align: 'center',
      render: (_, record) => {
        const handleToggle = () => {
          const newStatus =
            record.status_criacao_curso === 'concluido' ? 'pendente' : 'concluido';
          onQuickStatusUpdate(record, 'criacao_curso', newStatus);
        };
        return (
        <Tooltip title="Clique para alterar status">
          <div
            className="cursor-pointer"
            role="button"
            aria-label="Criação Curso: clique para alterar status"
            tabIndex={0}
            onClick={handleToggle}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleToggle();
              }
            }}
          >
            {renderStatusIcon(record.status_criacao_curso)}
            {record.data_criacao_curso && (
              <div className="text-xs text-gray-600">{dayjs(record.data_criacao_curso).format('DD/MM')}</div>
            )}
          </div>
        </Tooltip>
        );
      },
    },
    {
      title: 'Chaves',
      key: 'chaves',
      responsive: VISIVEL_A_PARTIR.md,
      width: 96,
      align: 'center',
      render: (_, record) => {
        const handleToggle = () => {
          const newStatus =
            record.status_chaves === 'concluido' ? 'pendente' : 'concluido';
          onQuickStatusUpdate(record, 'chaves', newStatus);
        };
        return (
        <Tooltip title="Clique para alterar status">
          <div
            className="cursor-pointer"
            role="button"
            aria-label="Chaves: clique para alterar status"
            tabIndex={0}
            onClick={handleToggle}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleToggle();
              }
            }}
          >
            {renderStatusIcon(record.status_chaves)}
            {record.data_chaves && (
              <div className="text-xs text-gray-600">{dayjs(record.data_chaves).format('DD/MM')}</div>
            )}
          </div>
        </Tooltip>
        );
      },
    },
    {
      title: 'Instruções',
      key: 'instrucoes',
      responsive: VISIVEL_A_PARTIR.md,
      width: 96,
      align: 'center',
      render: (_, record) => {
        const handleToggle = () => {
          const newStatus =
            record.status_instrucoes === 'concluido' ? 'pendente' : 'concluido';
          onQuickStatusUpdate(record, 'instrucoes', newStatus);
        };
        return (
        <Tooltip title="Clique para alterar status">
          <div
            className="cursor-pointer"
            role="button"
            aria-label="Instruções: clique para alterar status"
            tabIndex={0}
            onClick={handleToggle}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleToggle();
              }
            }}
          >
            {renderStatusIcon(record.status_instrucoes)}
            {record.data_instrucoes && (
              <div className="text-xs text-gray-600">{dayjs(record.data_instrucoes).format('DD/MM')}</div>
            )}
          </div>
        </Tooltip>
        );
      },
    },
    {
      title: 'Envio',
      key: 'envio',
      responsive: VISIVEL_A_PARTIR.md,
      width: 96,
      align: 'center',
      render: (_, record) => {
        const handleToggle = () => {
          const newStatus =
            record.status_envio === 'concluido' ? 'pendente' : 'concluido';
          onQuickStatusUpdate(record, 'envio', newStatus);
        };
        return (
        <Tooltip title="Clique para alterar status">
          <div
            className="cursor-pointer"
            role="button"
            aria-label="Envio: clique para alterar status"
            tabIndex={0}
            onClick={handleToggle}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleToggle();
              }
            }}
          >
            {renderStatusIcon(record.status_envio)}
            {record.data_envio && (
              <div className="text-xs text-gray-600">{dayjs(record.data_envio).format('DD/MM')}</div>
            )}
          </div>
        </Tooltip>
        );
      },
    },
    colunaAcoes(handlers, acoesCompactas),
  ];
}

/**
 * Creates column definitions for AVALIAR platform
 * @param handlers - Event handlers object
 * @returns Column definitions
 */
export function getColumnsAvaliar(handlers: ColumnHandlers, acoesCompactas = false): ColunaResponsiva<CadastroRecord>[] {
  const { onQuickStatusUpdate } = handlers;
  return [
    {
      title: 'Município',
      key: 'municipio',
      render: (_, record) => (
        <>
          <Text strong>
            {municipioComUf(record)}
          </Text>
          {record.ano && <Text type="secondary" className="block">{record.ano}</Text>}
        </>
      ),
    },
    {
      title: 'Coleção',
      dataIndex: 'projeto_geral_nome',
      key: 'projeto',
      responsive: VISIVEL_A_PARTIR.sm,
      render: (nome: string) => <Tag color="green" style={TAG_QUEBRA}>{nome}</Tag>,
    },
    {
      title: 'Recebidos',
      key: 'recebidos',
      responsive: VISIVEL_A_PARTIR.md,
      width: 96,
      render: (_, record) => {
        const handleToggle = () => {
          const newStatus =
            record.status_recebidos === 'concluido' ? 'pendente' : 'concluido';
          onQuickStatusUpdate(record, 'recebidos', newStatus);
        };
        return (
        <Space direction="vertical" size={0} align="center">
          <Tooltip title="Clique para alterar status">
            <div
              className="cursor-pointer"
              role="button"
              aria-label="Recebidos: clique para alterar status"
              tabIndex={0}
              onClick={handleToggle}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleToggle();
                }
              }}
            >
              {renderStatusIcon(record.status_recebidos)}
            </div>
          </Tooltip>
          {record.quantidade_recebidos != null && <Text type="secondary">{numero(record.quantidade_recebidos)}</Text>}
        </Space>
        );
      },
    },
    {
      title: 'Validados',
      key: 'validados',
      responsive: VISIVEL_A_PARTIR.md,
      width: 96,
      render: (_, record) => {
        const handleToggle = () => {
          const newStatus =
            record.status_validados === 'concluido' ? 'pendente' : 'concluido';
          onQuickStatusUpdate(record, 'validados', newStatus);
        };
        return (
        <Space direction="vertical" size={0} align="center">
          <Tooltip title="Clique para alterar status">
            <div
              className="cursor-pointer"
              role="button"
              aria-label="Validados: clique para alterar status"
              tabIndex={0}
              onClick={handleToggle}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleToggle();
                }
              }}
            >
              {renderStatusIcon(record.status_validados)}
            </div>
          </Tooltip>
          {record.quantidade_validados != null && <Text type="secondary">{numero(record.quantidade_validados)}</Text>}
        </Space>
        );
      },
    },
    {
      title: 'Importados',
      key: 'importados',
      responsive: VISIVEL_A_PARTIR.md,
      width: 96,
      render: (_, record) => {
        const handleToggle = () => {
          const newStatus =
            record.status_importados === 'concluido' ? 'pendente' : 'concluido';
          onQuickStatusUpdate(record, 'importados', newStatus);
        };
        return (
        <Space direction="vertical" size={0} align="center">
          <Tooltip title="Clique para alterar status">
            <div
              className="cursor-pointer"
              role="button"
              aria-label="Importados: clique para alterar status"
              tabIndex={0}
              onClick={handleToggle}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleToggle();
                }
              }}
            >
              {renderStatusIcon(record.status_importados)}
            </div>
          </Tooltip>
          {record.quantidade_importados != null && <Text type="secondary">{numero(record.quantidade_importados)}</Text>}
        </Space>
        );
      },
    },
    {
      title: 'Progresso',
      key: 'progresso',
      responsive: VISIVEL_A_PARTIR.xxl,
      width: 300,
      render: (_, record) => {
        const etapas = PLATAFORMAS.AVALIAR.etapas;
        const current = getCurrentStep(record, etapas);

        return (
          <Steps
            size="small"
            current={current}
            items={etapas.map((etapa) => ({
              title: etapa.label,
              status: getStepStatus(record[`status_${etapa.key}` as keyof CadastroRecord] as string | undefined),
            }))}
          />
        );
      },
    },
    colunaAcoes(handlers, acoesCompactas),
  ];
}
