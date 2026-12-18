/**
 * Pré-agenda — evento sem projeto (17/12/2026).
 *
 * O servidor filtra a lista por fluxo do projeto; o evento sem projeto não tem fluxo e nunca entraria. A
 * tela faz uma 3ª consulta (`flow=SEM_PROJETO`), com os mesmos filtros, e junta as três listas. A linha mostra
 * "Sem projeto (setor)" no lugar do projeto; o evento antigo sem projeto e sem setor segue com "-".
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const { listSolicitacoesMock, getStatusSummaryMock } = vi.hoisted(() => ({
  listSolicitacoesMock: vi.fn(),
  getStatusSummaryMock: vi.fn(),
}));

vi.mock('../../../api/config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../api/config')>();
  return { ...actual, fetchAPI: vi.fn().mockResolvedValue({}) };
});
vi.mock('../../../api/availability', () => ({ getMe: vi.fn().mockResolvedValue(null), getGerencias: vi.fn().mockResolvedValue([]) }));
vi.mock('../../../api/solicitacoes', () => ({
  listSolicitacoes: listSolicitacoesMock,
  previewSolicitacao: vi.fn(),
  publishSolicitacao: vi.fn(),
  resyncSolicitacao: vi.fn(),
  cancelSolicitacao: vi.fn(),
  cancelarNaAgenda: vi.fn(),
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
vi.mock('../../../hooks/usePolling', () => ({ usePolling: () => ({ pausado: false, pausar: () => {} }) }));
vi.mock('../../../services/syncChannel', () => ({
  syncChannel: { subscribe: () => () => {}, publish: vi.fn() },
}));
vi.mock('../../../components/google/GoogleIntegrationCard', () => ({
  default: () => <div data-testid="google-card" />,
}));

import PreAgendaPage from '../PreAgendaPage';

vi.setConfig({ testTimeout: 20_000 });

const FUTURO = { inicio: '2099-11-05T12:00:00Z', fim: '2099-11-05T15:00:00Z' };

const row = (overrides: Record<string, unknown> = {}) => ({
  id: 1,
  municipio_nome: 'Fortaleza',
  projeto_nome: 'Projeto Teste',
  tipo_evento_nome: 'Formação',
  gcal_status: 'NONE',
  external_event_id: null,
  meet_link: null,
  participations: [],
  ...FUTURO,
  ...overrides,
});

/** Cada fluxo devolve a sua lista; o que não foi dado vem vazio. */
function mockListas(porFluxo: { SUPER?: unknown[]; NAO_SUPER?: unknown[]; SEM_PROJETO?: unknown[] }, contagemSemProjeto?: number) {
  listSolicitacoesMock.mockImplementation((f: { flow: keyof typeof porFluxo }) => {
    const lista = porFluxo[f.flow] ?? [];
    return Promise.resolve({ results: lista, count: f.flow === 'SEM_PROJETO' ? (contagemSemProjeto ?? lista.length) : lista.length });
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  listSolicitacoesMock.mockResolvedValue({ results: [], count: 0 });
  getStatusSummaryMock.mockResolvedValue({ counts: {}, total: 0 });
});

describe('PreAgendaPage — eventos sem projeto', () => {
  test('faz a 3ª consulta (SEM_PROJETO) com os mesmos filtros das outras', async () => {
    render(<PreAgendaPage />);
    await waitFor(() => expect(listSolicitacoesMock).toHaveBeenCalledWith(expect.objectContaining({ flow: 'SEM_PROJETO' })));

    const pedidos = listSolicitacoesMock.mock.calls.map(([filtros]) => filtros as Record<string, unknown>);
    const semProjeto = pedidos.find((f) => f['flow'] === 'SEM_PROJETO');
    const comProjeto = pedidos.find((f) => f['flow'] === 'SUPER');
    expect({ ...semProjeto, flow: 'SUPER' }).toEqual(comProjeto);
    expect(semProjeto).toMatchObject({ status: 'approved', ordering: 'proximidade' });
  });

  test('o evento sem projeto entra na lista com a etiqueta "Sem projeto (setor)" no lugar do projeto', async () => {
    mockListas({
      SUPER: [row({ id: 1, municipio_nome: 'Crato' })],
      SEM_PROJETO: [row({ id: 2, municipio_nome: 'Sobral', projeto_nome: null, gerencia_nome: 'Comercial' })],
    });
    render(<PreAgendaPage />);

    const linha = (await screen.findByText('Sobral')).closest('tr') as HTMLElement;
    expect(within(linha).getByText('Sem projeto (Comercial)')).toBeInTheDocument();
    expect(within(screen.getByText('Crato').closest('tr') as HTMLElement).getByText('Projeto Teste')).toBeInTheDocument();
  });

  test('a linha do evento sem projeto diz quem criou; a do evento com projeto, não', async () => {
    mockListas({
      SUPER: [row({ id: 1, municipio_nome: 'Crato', coordenador_nome: 'Bia Souza' })],
      SEM_PROJETO: [
        row({ id: 2, municipio_nome: 'Sobral', projeto_nome: null, gerencia_nome: 'Comercial', coordenador_nome: 'Ana Lima' }),
      ],
    });
    render(<PreAgendaPage />);

    const linha = (await screen.findByText('Sobral')).closest('tr') as HTMLElement;
    expect(within(linha).getByText('Criado por Ana Lima')).toBeInTheDocument();
    expect(screen.queryByText(/Bia Souza/)).not.toBeInTheDocument();
  });

  test('o antigo sem projeto e sem setor segue com "-" (não é evento sem projeto)', async () => {
    mockListas({ NAO_SUPER: [row({ id: 3, municipio_nome: 'Iguatu', projeto_nome: null })] });
    render(<PreAgendaPage />);

    const linha = (await screen.findByText('Iguatu')).closest('tr') as HTMLElement;
    expect(within(linha).queryByText(/Sem projeto/)).not.toBeInTheDocument();
    // A 3ª linha da coluna Evento (data, município, projeto) é o "-" de sempre.
    expect(within(linha).getAllByText('-').length).toBeGreaterThan(0);
  });

  test('as três listas se juntam do mais próximo ao mais distante', async () => {
    const dia = (d: number) => ({ inicio: `2099-03-${d}T12:00:00Z`, fim: `2099-03-${d}T15:00:00Z` });
    mockListas({
      SUPER: [row({ id: 1, municipio_nome: 'Dia20', ...dia(20) })],
      NAO_SUPER: [row({ id: 2, municipio_nome: 'Dia10', ...dia(10) })],
      SEM_PROJETO: [row({ id: 3, municipio_nome: 'Dia15', projeto_nome: null, gerencia_nome: 'Comercial', ...dia(15) })],
    });
    render(<PreAgendaPage />);
    await screen.findByText('Dia20');

    const linhas = Array.from(document.querySelectorAll('tr.ant-table-row')).map((tr) => tr.textContent ?? '');
    expect(linhas).toHaveLength(3);
    expect(linhas[0]).toContain('Dia10');
    expect(linhas[1]).toContain('Dia15');
    expect(linhas[2]).toContain('Dia20');
    expect(screen.getByText('Total: 3 eventos aprovados')).toBeInTheDocument();
  });

  test('a lista cortada conta também os sem projeto no "Mostrando X de Y"', async () => {
    mockListas({ SUPER: [row({ id: 1, municipio_nome: 'Crato' })], SEM_PROJETO: [] }, 40);
    render(<PreAgendaPage />);
    await screen.findByText('Crato');

    expect(screen.getByText(/Mostrando 1 de 41 eventos aprovados/)).toBeInTheDocument();
  });

  test('o mesmo evento em duas respostas aparece uma vez só', async () => {
    const igual = row({ id: 7, municipio_nome: 'Quixadá' });
    mockListas({ SUPER: [igual], SEM_PROJETO: [igual] });
    render(<PreAgendaPage />);
    await screen.findByText('Quixadá');

    expect(screen.getAllByText('Quixadá')).toHaveLength(1);
  });
});
