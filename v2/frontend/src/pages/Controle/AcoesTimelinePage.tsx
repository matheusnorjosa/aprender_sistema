import { useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { Card, Empty, Select, Space, Timeline, Typography, message } from 'antd';
import dayjs from 'dayjs';
import { LinkDeTexto } from '../../components/LinkDeTexto';

import { listAcoesByCiclo } from '../../api/acoesNotificacao';
import type { AcaoInstancia } from '../../types/acoesNotificacao';
import { useCicloEscolhido } from './useCicloEscolhido';

const { Title, Text } = Typography;

const ESTADO_LABELS: Record<string, string> = {
  AGUARDANDO_ANCORA: 'Aguardando âncora',
  EM_ANDAMENTO: 'Em andamento',
  CONCLUIDA: 'Concluída',
  ATRASADA: 'Atrasada',
};

const formatarData = (value: string | null): string => (value ? dayjs(value).format('DD/MM/YYYY') : '-');

function getTimelineColor(estado: string): string {
  if (estado === 'CONCLUIDA') {
    return 'green';
  }
  if (estado === 'ATRASADA') {
    return 'red';
  }
  if (estado === 'EM_ANDAMENTO') {
    return 'blue';
  }
  return 'gray';
}

export default function AcoesTimelinePage(): JSX.Element {
  const { ciclo: selectedCycle, escolher, opcoes: cycleOptions, buscar, carregando: loadingCycles } = useCicloEscolhido();
  const selectedCycleId = selectedCycle?.id ?? null;
  const [actions, setActions] = useState<AcaoInstancia[]>([]);
  const [loadingActions, setLoadingActions] = useState<boolean>(false);

  // Só a última carga vale: trocar de ciclo depressa não pode deixar as ações do anterior na tela.
  const ultimaCarga = useRef(0);
  const loadActions = async (cycleId: number) => {
    const carga = ++ultimaCarga.current;
    setLoadingActions(true);
    try {
      const data = await listAcoesByCiclo(cycleId);
      if (carga === ultimaCarga.current) setActions(data);
    } catch (error) {
      message.error(`Erro ao carregar a linha do tempo: ${(error as Error).message}`);
    } finally {
      if (carga === ultimaCarga.current) setLoadingActions(false);
    }
  };

  useEffect(() => {
    if (selectedCycleId) {
      void loadActions(selectedCycleId);
    }
  }, [selectedCycleId]);

  const items = useMemo(() => {
    return [...actions]
      .sort((a, b) => a.ordem - b.ordem)
      .map((action) => ({
        color: getTimelineColor(action.estado),
        children: (
          <Space direction="vertical" size={0}>
            <Text strong>
              #{action.ordem} - {action.template_nome}
            </Text>
            <Text type="secondary">Estado: {ESTADO_LABELS[action.estado] ?? action.estado}</Text>
            <Text type="secondary">Âncora: {formatarData(action.data_ancora)}</Text>
            <Text type="secondary">Vencimento: {formatarData(action.data_vencimento)}</Text>
            <Text type="secondary">Realização: {formatarData(action.data_realizacao)}</Text>
          </Space>
        ),
      }));
  }, [actions]);

  return (
    <main style={{ padding: 24 }}>
      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        <div>
          <Title level={3} style={{ marginBottom: 0 }}>
            Linha do tempo
          </Title>
          <Text type="secondary">As ações internas de cada ciclo, em ordem, com o estado e as datas.</Text>
        </div>

        <Card>
          <Select
            aria-label="Ciclo"
            loading={loadingCycles}
            value={selectedCycleId}
            onChange={escolher}
            placeholder="Busque por projeto ou município"
            showSearch
            filterOption={false}
            onSearch={buscar}
            notFoundContent={loadingCycles ? 'Buscando...' : 'Nenhum ciclo encontrado'}
            options={cycleOptions.map((cycle) => ({
              value: cycle.id,
              label: `${cycle.projeto_nome} / ${cycle.municipio_nome} (${cycle.semestre}/${cycle.ano})`,
            }))}
            style={{ width: 520, maxWidth: '100%' }}
          />
          {selectedCycleId && (
            <div style={{ marginTop: 8 }}>
              <LinkDeTexto to={`/acoes-notificacao?ciclo=${selectedCycleId}`}>Registrar âncora ou conclusão</LinkDeTexto>
            </div>
          )}
        </Card>

        <Card loading={loadingActions}>
          {items.length === 0 ? <Empty description="Sem ações para o ciclo selecionado" /> : <Timeline items={items} />}
        </Card>
      </Space>
    </main>
  );
}
