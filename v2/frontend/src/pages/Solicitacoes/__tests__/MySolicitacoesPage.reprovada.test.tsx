/**
 * Meus Eventos: a reprovada por decisão de pessoa (17/12/2026).
 *
 * "Ver motivo" lê o motivo de quem reprovou (quem enxerga o evento); "Corrigir e reenviar" aparece só onde o
 * servidor diz `acoes.pode_reenviar` e leva à edição. A reprovada que não foi decisão de pessoa segue sem edição.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import Modal from 'antd/es/modal';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { MemoryRouter } from 'react-router';

const { getMyEventsMock, navegarMock } = vi.hoisted(() => ({ getMyEventsMock: vi.fn(), navegarMock: vi.fn() }));

vi.mock('../../../api/solicitacoes', () => ({ deleteSolicitacao: vi.fn() }));
vi.mock('../../../api/me', () => ({ getMyEvents: getMyEventsMock }));
vi.mock('react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router')>()),
  useNavigate: () => navegarMock,
}));

import MySolicitacoesPage from '../MySolicitacoesPage';
import { ComAcesso } from '../../../test/comAcesso';
import { comoMeuEvento } from '../../../test/meuEvento';
import type { MeEvent } from '../../../api/me';
import type { Solicitacao } from '../../../types';

const MOTIVO = 'Troque o formador: ele já tem outro compromisso nesse dia.';

function reprovada(overrides: Partial<Solicitacao> = {}, linha: Partial<MeEvent> = {}): MeEvent {
  const base = {
    id: 31,
    usuario: 1,
    municipio: 5,
    municipio_nome: 'Crato',
    projeto: 10,
    projeto_nome: 'Vidas',
    tipo_evento: 2,
    tipo_evento_nome: 'Formação',
    inicio: '2026-05-10T13:00:00Z',
    fim: '2026-05-10T17:00:00Z',
    status: 'reprovado',
    created_at: '2026-05-01T12:00:00Z',
    updated_at: '2026-05-01T12:00:00Z',
    participations: [],
    fluxo: 'SUPER',
    gcal_status: 'NONE',
    gcal_last_sync_at: null,
    gcal_last_error: null,
    external_event_id: null,
    meet_link: null,
    pode_excluir: false,
    pode_reenviar: true,
    motivo_reprovacao: MOTIVO,
    ...overrides,
  } as unknown as Solicitacao;
  return { ...comoMeuEvento(base), ...linha };
}

function renderPage(eventos: MeEvent[]) {
  getMyEventsMock.mockResolvedValue({ count: eventos.length, next: null, previous: null, results: eventos });
  return render(
    <MemoryRouter>
      <ComAcesso policies={['create_solicitation']}>
        <MySolicitacoesPage />
      </ComAcesso>
    </MemoryRouter>,
  );
}

const semModal = (): never => ({ destroy: vi.fn(), update: vi.fn(), then: vi.fn() }) as never;

describe('Meus Eventos: reprovada por decisão de pessoa', () => {
  beforeEach(() => {
    getMyEventsMock.mockReset();
    navegarMock.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('"Ver motivo" abre o texto de quem reprovou', async () => {
    const informar = vi.spyOn(Modal, 'info').mockImplementation(semModal);
    renderPage([reprovada()]);

    const botao = await screen.findByRole('button', { name: 'Ver o motivo da reprovação: 10/05/2026 · Crato' });
    fireEvent.click(botao);

    expect(informar).toHaveBeenCalledTimes(1);
    const config = informar.mock.calls[0]![0];
    expect(config.title).toBe('Motivo da reprovação');
    render(<>{config.content}</>);
    expect(screen.getByText(MOTIVO)).toBeInTheDocument();
  });

  test('o texto do motivo vai como texto (sem interpretar marcação)', async () => {
    const informar = vi.spyOn(Modal, 'info').mockImplementation(semModal);
    renderPage([reprovada({ motivo_reprovacao: '<b>negrito</b> & <script>x</script>' })]);

    fireEvent.click(await screen.findByRole('button', { name: /^Ver o motivo da reprovação/ }));

    const { container } = render(<>{informar.mock.calls[0]![0].content}</>);
    expect(screen.getByText('<b>negrito</b> & <script>x</script>')).toBeInTheDocument();
    expect(container.querySelector('b, script')).toBeNull();
  });

  test('sem motivo escrito (decisão antiga), não há "Ver motivo"', async () => {
    renderPage([reprovada({ motivo_reprovacao: null })]);

    await screen.findByText('Crato');
    expect(screen.queryByRole('button', { name: /Ver o motivo/ })).not.toBeInTheDocument();
  });

  test('só a reprovada mostra o motivo: a aprovada não', async () => {
    renderPage([reprovada({ status: 'aprovado', motivo_reprovacao: MOTIVO })]);

    await screen.findByText('Crato');
    expect(screen.queryByRole('button', { name: /Ver o motivo/ })).not.toBeInTheDocument();
  });

  test('"Corrigir e reenviar" leva à edição quando o servidor deixa', async () => {
    renderPage([reprovada()]);

    const botao = await screen.findByRole('button', { name: 'Corrigir e reenviar: 10/05/2026 · Crato' });
    fireEvent.click(botao);

    expect(navegarMock).toHaveBeenCalledWith('/solicitacoes/31/editar', {
      state: { voltarPara: '/solicitacoes/meus-eventos' },
    });
    expect(screen.queryByRole('button', { name: /^Editar:/ })).not.toBeInTheDocument();
  });

  test('reprovada que não foi decisão de pessoa: nem "Corrigir e reenviar" nem Editar, e o porquê', async () => {
    const informar = vi.spyOn(Modal, 'info').mockImplementation(semModal);
    renderPage([reprovada({ pode_reenviar: false, motivo_reprovacao: null })]);

    await screen.findByText('Crato');
    expect(screen.queryByRole('button', { name: /Corrigir e reenviar/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Editar:/ })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: /Por que não dá para editar/ }));
    expect(String(informar.mock.calls[0]![0].content)).toContain('só se corrigem quando a reprovação foi decisão de uma pessoa');
  });

  test('quem só vê o evento (gerente do setor, sem ações) lê o motivo, sem "Corrigir e reenviar"', async () => {
    renderPage([reprovada({}, { acoes: null, meu_papel: 'setor' })]);

    expect(await screen.findByRole('button', { name: /^Ver o motivo da reprovação/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Corrigir e reenviar/ })).not.toBeInTheDocument();
  });
});
