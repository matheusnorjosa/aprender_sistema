/**
 * GCalDashboardPage — textos para quem opera, sem dado técnico na tela (B#18).
 *
 * A linha do tempo diz o que aconteceu em frase (não o código da ação nem o JSON do registro,
 * que leva ip_address e task_id de quem operou); o papel do participante sai em português; os
 * rótulos técnicos (Reapply, Resync, Event ID, Top 5, Payload Hash) saem; e o aviso de erro de
 * carga traz a mensagem do servidor.
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { message } from 'antd';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const { getEventDetailMock, getMetricsMock } = vi.hoisted(() => ({
  getEventDetailMock: vi.fn(),
  getMetricsMock: vi.fn(),
}));

vi.mock('../../../api/gcal', () => ({
  getDashboardMetrics: getMetricsMock,
  listDashboardEvents: vi.fn().mockResolvedValue({
    count: 1,
    results: [
      { id: 7, municipio_nome: 'Formação em Sobral', gcal_status: 'PUBLISHED', gcal_last_sync_at: null, gcal_last_error: null },
    ],
  }),
  getDashboardSuccessRate: vi.fn().mockResolvedValue({ published: 0, error: 0, pending: 0, none: 0, rate: 0 }),
  getDashboardTopInsights: vi.fn().mockResolvedValue({ items: [], metric: 'municipios', limit: 5 }),
  getDashboardEventDetail: getEventDetailMock,
  reapplyBatch: vi.fn(),
  resyncBatch: vi.fn(),
  buildDashboardEventsExportUrl: vi.fn(),
}));

import GCalDashboardPage from '../GCalDashboardPage';

const participacao = (over: Record<string, unknown>) => ({
  usuario: null,
  guest_email: null,
  guest_nome: null,
  email: null,
  role: 'FORMADOR',
  ch_horas: null,
  observacao: null,
  ...over,
});

const log = (over: Record<string, unknown>) => ({
  id: 1,
  usuario_nome: 'Operadora',
  created_at: '2026-11-03T12:00:00+00:00',
  ...over,
});

beforeEach(() => {
  getMetricsMock.mockReset().mockResolvedValue({ counts: {}, recent_errors: [] });
  getEventDetailMock.mockResolvedValue({
    id: 7,
    municipio_nome: 'Sobral',
    projeto_nome: 'Projeto',
    tipo_evento_nome: 'Formação',
    inicio: null,
    fim: null,
    usuario_nome: 'Operadora',
    coordenador_nome: null,
    fluxo: 'NAO_SUPER',
    gcal_status: 'PUBLISHED',
    external_event_id: 'abc123',
    gcal_last_sync_at: null,
    meet_link: null,
    gcal_last_error: null,
    updated_at: null,
    participations: [
      participacao({ usuario: { id: 11, first_name: 'Rita', last_name: 'Souza' }, role: 'FORMADOR' }),
      participacao({ usuario: { id: 12, first_name: 'Caio', last_name: 'Lima' }, role: 'COORD_ACOMPANHA' }),
    ],
    timeline: [
      log({
        id: 2,
        action: 'PUBLISH_GCAL_REQUESTED',
        details: { solicitacao_id: 7, ip_address: '10.0.0.9', task_id: 'tarefa-xyz' },
      }),
      log({ id: 3, action: 'RESYNC_GCAL_REQUESTED', details: { solicitacao_id: 7 } }),
    ],
  });
});

async function abrirDetalhe(): Promise<void> {
  render(<GCalDashboardPage />);
  fireEvent.click(await screen.findByText('Formação em Sobral'));
  await screen.findByText('Participações');
}

describe('GCalDashboardPage — textos sem dado técnico', { timeout: 20000 }, () => {
  test('a linha do tempo diz o que aconteceu, sem o código da ação nem o JSON do registro', async () => {
    await abrirDetalhe();

    expect(screen.getByText('Publicação pedida')).toBeInTheDocument();
    expect(screen.getByText('Reenvio pedido')).toBeInTheDocument();
    expect(screen.queryByText('PUBLISH_GCAL_REQUESTED')).not.toBeInTheDocument();
    expect(screen.queryByText('RESYNC_GCAL_REQUESTED')).not.toBeInTheDocument();
    expect(screen.queryByText(/10\.0\.0\.9/)).not.toBeInTheDocument();
    expect(screen.queryByText(/tarefa-xyz/)).not.toBeInTheDocument();
  });

  test('o papel do participante sai em português', async () => {
    await abrirDetalhe();

    expect(screen.getByText('Formador')).toBeInTheDocument();
    expect(screen.getByText('Coordenador extra')).toBeInTheDocument();
    expect(screen.queryByText('COORD_ACOMPANHA')).not.toBeInTheDocument();
    expect(screen.queryByText('FORMADOR')).not.toBeInTheDocument();
  });

  test('sem rótulos técnicos: Reapply, Resync, Event ID, Top 5 e Payload Hash', async () => {
    await abrirDetalhe();

    expect(screen.getByText('Os 5 municípios com mais eventos')).toBeInTheDocument();
    expect(screen.queryByText(/Top 5/)).not.toBeInTheDocument();
    expect(screen.getByText('Código no Google')).toBeInTheDocument();
    expect(screen.queryByText('Event ID')).not.toBeInTheDocument();
    expect(screen.queryByText('Payload Hash')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Atualizar no Google/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Reenviar/ })).toBeInTheDocument();
    expect(screen.queryByText('Reapply')).not.toBeInTheDocument();
    expect(screen.queryByText('Resync')).not.toBeInTheDocument();
  });

  test('o aviso de erro de carga traz a mensagem do servidor', async () => {
    // O message estático do antd não chega ao DOM do jsdom: o aviso é conferido pela chamada.
    const erro = vi.spyOn(message, 'error').mockImplementation(() => (() => undefined) as never);
    getMetricsMock.mockReset().mockRejectedValue(new Error('Você não tem permissão para ver este painel.'));
    render(<GCalDashboardPage />);

    await waitFor(() =>
      expect(erro).toHaveBeenCalledWith(
        'Erro ao carregar métricas do painel: Você não tem permissão para ver este painel.',
      ),
    );
    erro.mockRestore();
  });
});

// CON-08 B: o cancelamento na agenda não aparece como "Removido do Google": o evento ficou lá, com (CANCELADO).
describe('GCalDashboardPage — cancelamento na agenda na linha do tempo', { timeout: 20000 }, () => {
  test('pedido e desfecho têm frase própria', async () => {
    getEventDetailMock.mockResolvedValue({
      ...(await getEventDetailMock()),
      timeline: [
        log({ id: 4, action: 'CANCELAR_NA_AGENDA_REQUESTED', details: { solicitacao_id: 7 } }),
        log({ id: 5, action: 'CANCELAR_NA_AGENDA', details: { solicitacao_id: 7, resultado: 'marcado' } }),
      ],
    });
    await abrirDetalhe();

    expect(screen.getByText('Cancelamento na agenda pedido')).toBeInTheDocument();
    expect(screen.getByText('Cancelado na agenda (título marcado)')).toBeInTheDocument();
    expect(screen.queryByText('Removido do Google')).not.toBeInTheDocument();
    expect(screen.queryByText('Registro do Google')).not.toBeInTheDocument();
  });

  // O desfecho diz o que a tarefa fez: "título marcado" só quando o título ganhou a marca agora.
  test.each([
    ['ja_marcado', 'Cancelado na agenda (o título já tinha a marca)'],
    ['ja_saiu', 'Cancelado na agenda (o evento já tinha saído do Google)'],
  ])('desfecho %s: "%s"', async (resultado, frase) => {
    getEventDetailMock.mockResolvedValue({
      ...(await getEventDetailMock()),
      timeline: [log({ id: 6, action: 'CANCELAR_NA_AGENDA', details: { solicitacao_id: 7, resultado } })],
    });
    await abrirDetalhe();

    expect(screen.getByText(frase)).toBeInTheDocument();
    expect(screen.queryByText('Cancelado na agenda (título marcado)')).not.toBeInTheDocument();
  });

  // Revisão da rodada 6: o erro do Cancelar grava PUBLISH_GCAL_ERROR com operation=cancelar_na_agenda. A etiqueta do
  // topo diz "Erro ao cancelar"; a linha do tempo não pode dizer que alguém tentou publicar.
  test.each([
    [{}, 'Erro ao cancelar na agenda'],
    [{ cancelado_na_agenda_desfeito: true }, 'Erro ao cancelar na agenda (o cancelamento foi desfeito)'],
  ])('erro do Cancelar %o: "%s"', async (extra, frase) => {
    getEventDetailMock.mockResolvedValue({
      ...(await getEventDetailMock()),
      timeline: [
        log({
          id: 7,
          action: 'PUBLISH_GCAL_ERROR',
          details: { solicitacao_id: 7, operation: 'cancelar_na_agenda', ...extra },
        }),
      ],
    });
    await abrirDetalhe();

    expect(screen.getByText(frase)).toBeInTheDocument();
    expect(screen.queryByText('Erro ao publicar no Google')).not.toBeInTheDocument();
  });

  test('o erro de publicar segue "Erro ao publicar no Google"', async () => {
    getEventDetailMock.mockResolvedValue({
      ...(await getEventDetailMock()),
      timeline: [log({ id: 8, action: 'PUBLISH_GCAL_ERROR', details: { solicitacao_id: 7, operation: 'publish' } })],
    });
    await abrirDetalhe();

    expect(screen.getByText('Erro ao publicar no Google')).toBeInTheDocument();
  });
});

// DEF-32 PR 2 (ART-22 g): a nova tentativa automática (depois que o Google falhou várias vezes) tem frase própria. O
// sucesso não diz "Publicado": a tentativa pode ter apagado o evento (deixou de estar aprovado) ou não mudado nada.
describe('GCalDashboardPage — nova tentativa automática na linha do tempo', { timeout: 20000 }, () => {
  test('o sucesso tem frase neutra e sai em verde', async () => {
    getEventDetailMock.mockResolvedValue({
      ...(await getEventDetailMock()),
      timeline: [log({ id: 9, action: 'GCAL_RETRY_SUCCESS', details: { solicitacao_id: 7, action: 'DELETE' } })],
    });
    await abrirDetalhe();

    const frase = screen.getByText('Nova tentativa automática concluída');
    expect(frase.closest('li')?.querySelector('[class*="item-head-green"]')).not.toBeNull();
    expect(screen.queryByText('Registro do Google')).not.toBeInTheDocument();
  });

  test('o erro dela não diz que alguém tentou publicar', async () => {
    getEventDetailMock.mockResolvedValue({
      ...(await getEventDetailMock()),
      timeline: [log({ id: 10, action: 'PUBLISH_GCAL_ERROR', details: { solicitacao_id: 7, operation: 'retry' } })],
    });
    await abrirDetalhe();

    expect(screen.getByText('Erro na nova tentativa automática')).toBeInTheDocument();
    expect(screen.queryByText('Erro ao publicar no Google')).not.toBeInTheDocument();
  });
});
