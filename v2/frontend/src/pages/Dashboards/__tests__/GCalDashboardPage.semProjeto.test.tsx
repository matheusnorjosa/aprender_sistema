/**
 * GCalDashboardPage — o evento sem projeto no detalhe (17/12/2026).
 *
 * O evento sem projeto não tem projeto: o campo "Projeto" do resumo mostra o setor dele ("Sem projeto (setor)"),
 * não "-". O evento antigo, sem projeto e sem setor, segue com "-".
 */
import { render, screen, fireEvent } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const { getEventDetailMock } = vi.hoisted(() => ({ getEventDetailMock: vi.fn() }));

vi.mock('../../../api/gcal', () => ({
  getDashboardMetrics: vi.fn().mockResolvedValue({ counts: {}, recent_errors: [] }),
  listDashboardEvents: vi.fn().mockResolvedValue({
    count: 1,
    results: [{ id: 7, municipio_nome: 'Visita em Sobral', gcal_status: 'PUBLISHED', gcal_last_sync_at: null, gcal_last_error: null }],
  }),
  getDashboardSuccessRate: vi.fn().mockResolvedValue({ published: 0, error: 0, pending: 0, none: 0, rate: 0 }),
  getDashboardTopInsights: vi.fn().mockResolvedValue({ items: [], metric: 'municipios', limit: 5 }),
  getDashboardEventDetail: getEventDetailMock,
  reapplyBatch: vi.fn(),
  resyncBatch: vi.fn(),
  buildDashboardEventsExportUrl: vi.fn(),
}));

import GCalDashboardPage from '../GCalDashboardPage';

vi.setConfig({ testTimeout: 20_000 });

const detalhe = (extra: Record<string, unknown>) => ({
  id: 7,
  municipio_nome: 'Sobral',
  projeto_nome: null,
  tipo_evento_nome: 'Visita comercial',
  inicio: null,
  fim: null,
  usuario_nome: 'Operadora',
  coordenador_nome: null,
  fluxo: 'NAO_SUPER',
  gcal_status: 'PUBLISHED',
  external_event_id: null,
  gcal_last_sync_at: null,
  meet_link: null,
  gcal_payload_hash: null,
  gcal_last_error: null,
  updated_at: null,
  participations: [],
  timeline: [],
  ...extra,
});

/** O valor do campo "Projeto" do resumo do detalhe. */
async function campoProjeto(): Promise<string | null | undefined> {
  fireEvent.click(await screen.findByText('Visita em Sobral'));
  await screen.findByText('Resumo');
  return (await screen.findByText('Projeto')).closest('tr')?.querySelector('td')?.textContent;
}

describe('GCalDashboardPage — evento sem projeto', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('o resumo mostra o setor no lugar do projeto', async () => {
    getEventDetailMock.mockResolvedValue(detalhe({ gerencia_nome: 'Relacionamento' }));
    render(<GCalDashboardPage />);

    expect(await campoProjeto()).toBe('Sem projeto (Relacionamento)');
  });

  test('o antigo, sem projeto e sem setor, segue com "-"', async () => {
    getEventDetailMock.mockResolvedValue(detalhe({ gerencia_nome: null }));
    render(<GCalDashboardPage />);

    expect(await campoProjeto()).toBe('-');
  });
});
