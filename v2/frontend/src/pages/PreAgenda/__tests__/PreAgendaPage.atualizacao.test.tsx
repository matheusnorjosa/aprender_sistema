/**
 * Pré-agenda — evento editado depois de publicado (11/12/2026): a linha mostra "Atualização", o reenvio dela
 * se chama "Atualizar na agenda", e um filtro busca todas no servidor (a lista traz só 100 por fluxo).
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Modal } from 'antd';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const { listSolicitacoesMock, resyncSolicitacaoMock, getStatusSummaryMock } = vi.hoisted(() => ({
  listSolicitacoesMock: vi.fn(),
  resyncSolicitacaoMock: vi.fn(),
  getStatusSummaryMock: vi.fn(),
}));

vi.mock('../../../api/config', async (importOriginal) => {
  const actual = (await importOriginal());
  return { ...actual, fetchAPI: vi.fn().mockResolvedValue({}) };
});
vi.mock('../../../api/availability', () => ({ getMe: vi.fn(), getGerencias: vi.fn().mockResolvedValue([]) }));
vi.mock('../../../api/solicitacoes', () => ({
  listSolicitacoes: listSolicitacoesMock,
  previewSolicitacao: vi.fn(),
  publishSolicitacao: vi.fn(),
  resyncSolicitacao: resyncSolicitacaoMock,
  cancelSolicitacao: vi.fn(),
  cancelarNaAgenda: vi.fn(),
  deleteSolicitacao: vi.fn(),
}));
vi.mock('../../../api/gcal', () => ({
  getStatusSummary: getStatusSummaryMock,
  reapplyBatch: vi.fn(),
  resyncBatch: vi.fn(),
}));
vi.mock('../../../hooks/useGoogleIntegration', () => ({
  default: () => ({
    status: { connected: true, isExpired: false, googleEmail: 'x@y.br', tokenExpiry: null, expiresInDays: null },
    disconnect: vi.fn(),
    loading: false,
    error: null,
    fetchStatus: vi.fn(),
  }),
}));
vi.mock('../../../hooks/useGoogleGuard', () => ({
  default: () => ({ requireGoogleConnection: () => true, handleGoogleError: () => false, isConnected: true }),
}));
vi.mock('../../../hooks/usePolling', () => {
  // Estável como o do hook: um `pausar` novo a cada desenho recarregaria a lista sem parar.
  const polling = { pausado: false, pausar: () => {} };
  return { usePolling: () => polling };
});
vi.mock('../../../services/syncChannel', () => ({
  syncChannel: { subscribe: () => () => {}, publish: vi.fn() },
}));
vi.mock('../../../components/google/GoogleIntegrationCard', () => ({
  default: () => <div data-testid="google-card" />,
}));

import { ComAcesso } from '../../../test/comAcesso';
import { atorRbac } from '../../../test/atoresRbac';
import PreAgendaPage from '../PreAgendaPage';

// Tela pesada (AntD + ResponsiveTable): na CI os casos passam dos 5 s padrão.
vi.setConfig({ testTimeout: 20_000 });

const REENVIAR = 'Reenviar evento (forçar atualização)';

const row = (overrides: Record<string, unknown> = {}) => ({
  id: 1,
  municipio_nome: 'Sobral',
  projeto_nome: 'Vidas',
  gcal_status: 'PUBLISHED',
  external_event_id: 'evt-1',
  meet_link: null,
  inicio: '2099-11-05T09:00:00-03:00',
  fim: '2099-11-05T12:00:00-03:00',
  ...overrides,
});

function mockRows(rows: Array<Record<string, unknown>>) {
  listSolicitacoesMock.mockImplementation((f: { flow: string }) =>
    Promise.resolve(f.flow === 'SUPER' ? { results: rows, count: rows.length } : { results: [], count: 0 }),
  );
}

function renderPage(): void {
  render(
    <ComAcesso policies={atorRbac('Controle').policies}>
      <PreAgendaPage />
    </ComAcesso>,
  );
}

async function linha(nome: string): Promise<HTMLElement> {
  return (await screen.findByText(nome)).closest('tr') as HTMLElement;
}

beforeEach(() => {
  vi.clearAllMocks();
  getStatusSummaryMock.mockResolvedValue({ counts: {}, total: 0 });
  resyncSolicitacaoMock.mockResolvedValue({});
});

describe('PreAgendaPage — atualização pendente', () => {
  test('só a linha pendente ganha a etiqueta "Atualização" e o botão "Atualizar na agenda"', async () => {
    mockRows([
      row({ id: 1, municipio_nome: 'Sobral', atualizacao_pendente: true }),
      row({ id: 2, municipio_nome: 'Crato', atualizacao_pendente: false }),
    ]);
    renderPage();

    const pendente = await linha('Sobral');
    expect(within(pendente).getByText('Atualização')).toHaveStyle({ color: '#ad4e00' });
    expect(within(pendente).getByLabelText('Atualizar na agenda: 05/11/2099 09:00 · Sobral · Vidas')).toBeInTheDocument();
    expect(within(pendente).queryByLabelText(REENVIAR)).not.toBeInTheDocument();

    const emDia = await linha('Crato');
    expect(within(emDia).queryByText('Atualização')).not.toBeInTheDocument();
    expect(within(emDia).getByLabelText(REENVIAR)).toBeInTheDocument();
  });

  test('"Atualizar na agenda" confirma com esse nome e chama o reenvio', async () => {
    const confirmar = vi.spyOn(Modal, 'confirm').mockImplementation(() => ({ destroy: vi.fn(), update: vi.fn() }));
    mockRows([row({ id: 7, atualizacao_pendente: true })]);
    renderPage();

    fireEvent.click(within(await linha('Sobral')).getByLabelText(/^Atualizar na agenda:/));
    const config = confirmar.mock.calls[0]![0];
    confirmar.mockRestore();
    expect(config.title).toBe('Atualizar na agenda: 05/11/2099 09:00 · Sobral · Vidas?');
    expect(config.okText).toBe('Atualizar na agenda');
    await config.onOk?.();
    expect(resyncSolicitacaoMock).toHaveBeenCalledWith(7);
  });

  test('o filtro pede as pendentes das três listas ao servidor, sem mudar o resumo; sem nenhuma, diz isso', async () => {
    mockRows([row()]);
    renderPage();
    await linha('Sobral');
    expect(listSolicitacoesMock.mock.calls.every(([f]) => !('atualizacao_pendente' in f))).toBe(true);

    mockRows([]);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Só com atualização pendente' }));

    expect(await screen.findByText('Nenhum evento com atualização pendente.')).toBeInTheDocument();
    await waitFor(() => expect(listSolicitacoesMock).toHaveBeenCalledTimes(6));
    for (const flow of ['SUPER', 'NAO_SUPER', 'SEM_PROJETO']) {
      expect(listSolicitacoesMock).toHaveBeenCalledWith(
        expect.objectContaining({ flow, atualizacao_pendente: 'true', status: 'approved' }),
      );
    }
    expect(getStatusSummaryMock).toHaveBeenLastCalledWith({});
  });
});
