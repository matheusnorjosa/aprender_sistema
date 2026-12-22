/**
 * Dashboard Geral, da Equipe e do Google Calendar, revisão das telas de 22/12/2026: a tela não mostra 0 onde não há dado,
 * diz qual é o evento, abre o detalhe pelo teclado, escreve números e plurais em português e exporta CSV que o Excel abre.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../../api/dashboard', () => ({
  getDashboardOverview: vi.fn().mockResolvedValue({
    kpis: { eventos_futuros: 1234, eventos_aprovados: 1, total_formadores: 1, aprovacoes_pendentes: 0 },
    por_fluxo: [{ fluxo: 'SUPER', quantidade: 1 }],
    por_gerencia: [],
    top_coordenadores: [{ nome: 'Maria Coordenadora', eventos: 5 }],
  }),
}));
vi.mock('../../../api/teamMetrics', () => ({
  getTeamProductivity: vi.fn(),
  getTeamFormadores: vi.fn(),
  getTeamQuality: vi.fn(),
}));
vi.mock('../../../api/gcal', () => ({
  getDashboardMetrics: vi.fn().mockResolvedValue({ counts: {}, recent_errors: [] }),
  listDashboardEvents: vi.fn().mockResolvedValue({
    count: 1,
    results: [
      {
        id: 7, municipio_nome: 'Sobral', projeto_nome: 'Vidas', inicio: '2026-11-05T12:00:00Z', gcal_status: 'NONE',
        gcal_last_sync_at: null, gcal_last_error: null,
      },
    ],
  }),
  getDashboardSuccessRate: vi.fn(),
  getDashboardTopInsights: vi.fn(),
  getDashboardEventDetail: vi.fn(() => new Promise(() => undefined)),
  reapplyBatch: vi.fn(),
  resyncBatch: vi.fn(),
  buildDashboardEventsExportUrl: vi.fn(),
}));

import {
  getDashboardEventDetail,
  getDashboardMetrics,
  getDashboardSuccessRate,
  getDashboardTopInsights,
} from '../../../api/gcal';
import { getTeamFormadores, getTeamProductivity, getTeamQuality } from '../../../api/teamMetrics';
import DashboardsPage from '../DashboardsPage';
import EquipeDashboardPage from '../EquipeDashboardPage';
import GCalDashboardPage from '../GCalDashboardPage';

const cartao = (titulo: string | RegExp): HTMLElement => screen.getByText(titulo).closest<HTMLElement>('.ant-card')!;

describe('Dashboard Geral', { timeout: 20000 }, () => {
  test('período com evento e nenhum com gerência: o vazio não diz que não houve evento', async () => {
    render(<DashboardsPage />);

    expect(await screen.findByText('Nenhum evento com gerência no período')).toBeInTheDocument();
    expect(screen.queryByText('Nenhum evento no período')).not.toBeInTheDocument();
  });

  test('singular, ordinal, acentos e milhar em português', async () => {
    render(<DashboardsPage />);
    await screen.findByText('Maria Coordenadora');

    expect(screen.getByText('1 evento')).toBeInTheDocument();
    expect(await screen.findByText('1º')).toBeInTheDocument();
    expect(screen.getByText('Solicitantes com mais eventos')).toBeInTheDocument();
    expect(screen.getByText('Os 5 primeiros, pelos eventos aprovados dos últimos 30 dias e futuros')).toBeInTheDocument();
    expect(cartao('Eventos Futuros')).toHaveTextContent('1.234');
  });
});

describe('Dashboard da Equipe', { timeout: 20000 }, () => {
  const produtividade = {
    period: '7d', events_created: 8, approval_rate: 50, avg_approval_time_hours: 2.25, gcal_error_rate: 12.5, gcal_published: 3,
  };
  const qualidade = { period: '7d', rejection_rate: 8.3, conflict_rate: 0, rework_rate: 0, avg_publish_time_minutes: 1.5 };

  beforeEach(() => {
    vi.mocked(getTeamProductivity).mockResolvedValue(produtividade);
    vi.mocked(getTeamQuality).mockResolvedValue(qualidade);
    vi.mocked(getTeamFormadores).mockResolvedValue({
      period: '7d',
      formadores: [{ id: 3, nome: 'Conceição', eventos: 1, horas_trabalhadas: 12.5, municipios_atendidos: 2 }],
    });
  });

  test('com base, mostra os números com vírgula; a taxa 0 com eventos é 0 de verdade', async () => {
    render(<EquipeDashboardPage />);
    await screen.findByText('1 evento');

    expect(cartao('Tempo Médio até a Última Alteração')).toHaveTextContent('2,3h');
    expect(cartao('Taxa de Erro GCal')).toHaveTextContent('12,5%');
    expect(cartao('Taxa de Rejeição')).toHaveTextContent('8,3%');
    expect(cartao('Taxa de Re-trabalho')).toHaveTextContent('0,0%');
    expect(cartao('Tempo Médio até a Sincronização')).toHaveTextContent('1,5min');
    expect(screen.getByText('12,5h')).toBeInTheDocument();
  });

  test('sem nenhum evento no período, diz "Sem dados" e não 0 com selo verde', async () => {
    vi.mocked(getTeamProductivity).mockResolvedValue({
      ...produtividade, events_created: 0, approval_rate: 0, avg_approval_time_hours: 0, gcal_error_rate: 0, gcal_published: 0,
    });
    render(<EquipeDashboardPage />);
    await screen.findByText('1 evento');

    for (const titulo of [
      'Tempo Médio até a Última Alteração', 'Taxa de Erro GCal', 'Taxa de Rejeição', 'Taxa de Re-trabalho',
      'Tempo Médio até a Sincronização',
    ]) {
      expect(cartao(titulo)).toHaveTextContent('Sem dados');
      expect(cartao(titulo).querySelector('.anticon-check-circle')).toBeNull();
    }
  });

  test('a taxa de conflitos, que o servidor não mede, não aparece como 0%', async () => {
    render(<EquipeDashboardPage />);
    await screen.findByText('1 evento');

    expect(cartao('Taxa de Conflitos')).toHaveTextContent('Sem medição');
    expect(cartao('Taxa de Conflitos').querySelector('.anticon-check-circle')).toBeNull();
  });

  test('o CSV leva a marca UTF-8, ";" e a vírgula nas horas', async () => {
    const criar = vi.fn((_blob: Blob) => 'blob:csv');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: criar }));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    render(<EquipeDashboardPage />);
    await screen.findByText('1 evento');
    fireEvent.click(screen.getByRole('button', { name: /Exportar CSV/ }));

    const bytes = await new Promise<Uint8Array>((resolve) => {
      const leitor = new FileReader(); // Blob.text() tiraria a marca do começo
      leitor.onload = () => resolve(new Uint8Array(leitor.result as ArrayBuffer));
      leitor.readAsArrayBuffer(criar.mock.calls[0]![0]);
    });
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes).split('\n')).toEqual([
      'Nome;Eventos;Horas Trabalhadas;Municípios Atendidos',
      'Conceição;1;12,5;2',
    ]);
  });
});

describe('Dashboard Google Calendar', { timeout: 20000 }, () => {
  const insight = { name: 'Crato', count: 4, published: 0, error: 0, rate: 0 };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getDashboardSuccessRate).mockResolvedValue({ published: 0, error: 0, pending: 0, none: 1, rate: 0 });
    vi.mocked(getDashboardTopInsights).mockResolvedValue({ items: [insight], metric: 'municipios', limit: 5 });
  });

  test('a linha diz o município, a data em Fortaleza e o projeto, e o botão abre o detalhe uma vez só', async () => {
    render(<GCalDashboardPage />);
    const botao = await screen.findByRole('button', { name: 'Sobral, 05/11/2026 09:00 · Vidas: ver detalhes' });
    expect(botao.closest('tr')).toHaveTextContent('05/11/2026 09:00 · Vidas');

    fireEvent.click(botao);
    await waitFor(() => expect(vi.mocked(getDashboardEventDetail)).toHaveBeenCalledWith(7));
    expect(vi.mocked(getDashboardEventDetail)).toHaveBeenCalledTimes(1);
  });

  test('sem nenhuma tentativa, não há taxa: nem no cartão nem na linha do município', async () => {
    render(<GCalDashboardPage />);

    expect(await screen.findByText('Sem publicações no período')).toBeInTheDocument();
    const linha = (await screen.findByText('Crato')).closest('tr')!;
    expect(within(linha).queryByText(/%/)).not.toBeInTheDocument();
  });

  test('se a taxa não carregou, a tela não afirma que não houve publicação', async () => {
    vi.mocked(getDashboardSuccessRate).mockRejectedValue(new Error('Erro interno do servidor.'));
    render(<GCalDashboardPage />);
    await screen.findByText('Crato');

    expect(cartao('Taxa de Sucesso')).toHaveTextContent('Taxa de Sucesso-');
    expect(screen.queryByText('Sem publicações no período')).not.toBeInTheDocument();
  });

  test('com tentativas, a taxa leva vírgula e a contagem de que saiu', async () => {
    vi.mocked(getDashboardSuccessRate).mockResolvedValue({ published: 7, error: 1, pending: 0, none: 0, rate: 0.875 });
    vi.mocked(getDashboardTopInsights).mockResolvedValue({
      items: [{ ...insight, published: 2, error: 1, rate: 0.6667 }], metric: 'municipios', limit: 5,
    });
    render(<GCalDashboardPage />);

    expect(await screen.findByText('7 publicados e 1 erro')).toBeInTheDocument();
    expect(cartao('Taxa de Sucesso')).toHaveTextContent('87,5%');
    expect(await screen.findByText('66,7%')).toBeInTheDocument();
  });

  test('recarregar é um botão com nome', async () => {
    render(<GCalDashboardPage />);
    await screen.findByText('Crato');
    const antes = vi.mocked(getDashboardMetrics).mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Recarregar dados' }));

    expect(vi.mocked(getDashboardMetrics).mock.calls.length).toBe(antes + 1);
  });
});
