/**
 * Página Inicial — números honestos (P#3, B#5, A#17).
 *
 * - Se /api/stats/home/ falha, a tela avisa e oferece "Tentar de novo"; nenhum número vira 0.
 * - `upcoming_events: null` (pessoa sem escopo de eventos) esconde "Eventos futuros".
 * - O cartão do superusuário fala de usuários e lotação (permissão é código, só leitura).
 */
import { MemoryRouter } from 'react-router';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getHomeStats } from '../../../api/stats';
import { ATORES_RBAC } from '../../../test/atoresRbac';
import { ComAcesso } from '../../../test/comAcesso';
import HomePage from '../HomePage';

vi.mock('../../../api/stats', () => ({ getHomeStats: vi.fn() }));
vi.mock('../../../utils/logger', () => ({ default: { error: vi.fn() } }));

const mockGetHomeStats = vi.mocked(getHomeStats);
const SUPERUSER = ATORES_RBAC.find((a) => a.ator === 'Superuser')!;
const MSG_ERRO = 'Não foi possível carregar os números da Página Inicial. Os atalhos continuam funcionando.';

function renderSuperuser(): ReturnType<typeof render> {
  return render(
    <MemoryRouter>
      <ComAcesso policies={SUPERUSER.policies} superusuario>
        <HomePage />
      </ComAcesso>
    </MemoryRouter>,
  );
}

function valorDoKpi(titulo: string): string | null | undefined {
  return screen.getByText(titulo).closest('.ant-statistic')?.querySelector('.ant-statistic-content')?.textContent;
}

describe('Página Inicial — números', { timeout: 20000 }, () => {
  beforeEach(() => {
    mockGetHomeStats.mockReset();
  });

  test('falha ao carregar: avisa, não mostra 0 nem badge e tenta de novo', async () => {
    mockGetHomeStats.mockRejectedValueOnce(new Error('500'));
    const { container } = renderSuperuser();

    expect(await screen.findByText(MSG_ERRO)).toBeInTheDocument();
    expect(valorDoKpi('Aprovações Pendentes')).toBe('—');
    expect(valorDoKpi('Meus pedidos')).toBe('—');
    expect(valorDoKpi('Eventos futuros da organização')).toBe('—');
    expect(container.querySelector('.ant-badge')).toBeNull();
    // Os atalhos seguem lá.
    expect(screen.getByRole('heading', { name: 'Aprovações', level: 5 })).toBeInTheDocument();

    mockGetHomeStats.mockResolvedValueOnce({ pending_approvals: 3, my_requests: 2, upcoming_events: 5 });
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));

    await waitFor(() => expect(screen.queryByText(MSG_ERRO)).not.toBeInTheDocument());
    expect(await screen.findByText('Eventos futuros da organização')).toBeInTheDocument();
    expect(valorDoKpi('Aprovações Pendentes')).toBe('3');
    expect(valorDoKpi('Eventos futuros da organização')).toBe('5');
    expect(mockGetHomeStats).toHaveBeenCalledTimes(2);
  });

  test('upcoming_events null esconde "Eventos futuros"', async () => {
    mockGetHomeStats.mockResolvedValueOnce({ pending_approvals: 1, my_requests: 0, upcoming_events: null });
    renderSuperuser();

    await screen.findByText('Aprovações Pendentes');
    expect(screen.queryByText(/Eventos futuros/)).not.toBeInTheDocument();
  });

  test('cartão do superusuário: usuários e lotação', async () => {
    mockGetHomeStats.mockResolvedValueOnce({ pending_approvals: 0, my_requests: 0, upcoming_events: 0 });
    renderSuperuser();

    expect(await screen.findByText('Gerenciar usuários e lotação.')).toBeInTheDocument();
    expect(screen.queryByText(/permissões/)).not.toBeInTheDocument();
  });
});

describe('Página Inicial — alcance dos números e ordem', { timeout: 20000 }, () => {
  beforeEach(() => {
    mockGetHomeStats.mockReset().mockResolvedValue({ pending_approvals: 1, my_requests: 1, upcoming_events: 1 });
  });

  // O recorte é do servidor (HomeStatsView); sem certeza, o texto não afirma de quem são.
  test.each([
    ['DAT', 'Eventos futuros da organização'],
    ['Coordenador', 'Eventos futuros das suas gerências'],
    ['Gerente pedagógico (Vidas)', 'Eventos futuros das suas gerências'],
    ['Controle', 'Eventos futuros'],
    ['Gerente da Superintendência', 'Eventos futuros'],
    ['Formador', 'Eventos futuros'],
  ])('%s: "%s"', async (ator, rotulo) => {
    const { policies } = ATORES_RBAC.find((a) => a.ator === ator)!;
    render(
      <MemoryRouter>
        <ComAcesso policies={policies}>
          <HomePage />
        </ComAcesso>
      </MemoryRouter>,
    );
    expect(await screen.findByText(rotulo)).toBeInTheDocument();
  });

  test('o alcance que o servidor informa vale mais que o deduzido do acesso', async () => {
    mockGetHomeStats.mockResolvedValue({
      pending_approvals: 1,
      my_requests: 1,
      upcoming_events: 1,
      upcoming_events_escopo: 'proprios',
    });
    renderSuperuser();
    expect(await screen.findByText('Seus eventos futuros')).toBeInTheDocument();
  });

  test('os números vêm antes dos atalhos, os de uso diário são os primeiros e as pendentes levam à fila', async () => {
    renderSuperuser();

    expect(await screen.findByRole('link', { name: 'Aprovações Pendentes' })).toHaveAttribute('href', '/aprovacoes');
    expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual([
      'Página Inicial',
      'Resumo Rápido',
      'Atalhos',
      'Meus Eventos',
      'Nova Solicitação',
      'Aprovações',
      'Demandas dos municípios',
      'Dashboard Equipe',
      'Dashboard Geral',
      'Gerenciamento de Usuários',
    ]);
    expect(screen.queryByText(/KPI/)).not.toBeInTheDocument();
  });
});
