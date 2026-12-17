/**
 * Disponibilidade — "Quem será bloqueado" (decisão do Projeto, 17/12/2026).
 *
 * Quem delega (GERENTE/COORDENADORA para os formadores da gerência, Controle, DAT, superusuário) escolhe o
 * formador: o formulário cria para ele e a lista mostra os bloqueios dele. Sem escolha, a própria agenda,
 * como sempre. Quem não delega (`alvos` vazio) não vê o seletor.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const { getBlocksMock, createBlockMock, listAlvosMock } = vi.hoisted(() => ({
  getBlocksMock: vi.fn(),
  createBlockMock: vi.fn(),
  listAlvosMock: vi.fn(),
}));

vi.mock('../../api/availability', () => ({
  getBlocks: getBlocksMock,
  createBlock: createBlockMock,
  deleteBlock: vi.fn(),
  listAlvosBloqueio: listAlvosMock,
}));

// O formulário real usa DatePicker (frágil em jsdom): aqui só dispara o onSubmit da página.
vi.mock('../../components/BlockForm', () => ({
  default: ({ onSubmit }: { onSubmit: (p: unknown) => Promise<void> }) => (
    <button
      type="button"
      onClick={() => {
        onSubmit({ inicio: '2026-11-10T12:00:00Z', fim: '2026-11-10T14:00:00Z', tipo: 'T', motivo: '' }).catch(
          () => undefined,
        );
      }}
    >
      enviar-bloqueio
    </button>
  ),
}));

import Disponibilidade from '../Disponibilidade';

const ANA = { id: 7, first_name: 'Ana', last_name: 'Formadora' };
const BIA = { id: 9, first_name: 'Bia', last_name: 'Formadora' };

async function escolher(user: ReturnType<typeof userEvent.setup>, nome: string): Promise<void> {
  await user.click(await screen.findByRole('combobox', { name: 'Quem será bloqueado' }));
  const lista = document.querySelector<HTMLElement>('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')!;
  await user.click(within(lista).getByText(nome));
}

describe('Disponibilidade — quem será bloqueado', { timeout: 20000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getBlocksMock.mockResolvedValue([]);
    createBlockMock.mockResolvedValue({});
  });

  test('sem alvos: nada de seletor, lista só os próprios e cria na própria agenda', async () => {
    listAlvosMock.mockResolvedValue([]);
    const user = userEvent.setup();
    render(<Disponibilidade />);

    await user.click(await screen.findByText('enviar-bloqueio'));

    await waitFor(() => expect(createBlockMock).toHaveBeenCalledTimes(1));
    expect(screen.queryByText('Quem será bloqueado')).not.toBeInTheDocument();
    expect(getBlocksMock).toHaveBeenCalledWith({ owner: 'me' });
    expect(createBlockMock).toHaveBeenCalledWith({
      inicio: '2026-11-10T12:00:00Z',
      fim: '2026-11-10T14:00:00Z',
      tipo: 'T',
      motivo: '',
    });
    expect(screen.getByText('Meus Bloqueios')).toBeInTheDocument();
  });

  test('escolhido o formador: a lista é a dele e o bloqueio é criado para ele', async () => {
    listAlvosMock.mockResolvedValue([ANA, BIA]);
    const user = userEvent.setup();
    render(<Disponibilidade />);

    await escolher(user, 'Ana Formadora');

    await waitFor(() => expect(getBlocksMock).toHaveBeenLastCalledWith({ usuario_id: '7' }));
    expect(await screen.findByText('Bloqueios de Ana Formadora')).toBeInTheDocument();
    expect(screen.getByText('Criar Bloqueio para Ana Formadora')).toBeInTheDocument();

    await user.click(screen.getByText('enviar-bloqueio'));

    await waitFor(() => expect(createBlockMock).toHaveBeenCalledTimes(1));
    expect(createBlockMock).toHaveBeenCalledWith({
      inicio: '2026-11-10T12:00:00Z',
      fim: '2026-11-10T14:00:00Z',
      tipo: 'T',
      motivo: '',
      usuario_id: 7,
    });
  });

  test('limpar a escolha volta para a própria agenda', async () => {
    listAlvosMock.mockResolvedValue([ANA]);
    const user = userEvent.setup();
    const { container } = render(<Disponibilidade />);

    await escolher(user, 'Ana Formadora');
    await screen.findByText('Bloqueios de Ana Formadora');
    const limpar = container.querySelector<HTMLElement>('.ant-select-clear')!;
    await user.click(limpar);

    await waitFor(() => expect(getBlocksMock).toHaveBeenLastCalledWith({ owner: 'me' }));
    expect(await screen.findByText('Meus Bloqueios')).toBeInTheDocument();
    await user.click(screen.getByText('enviar-bloqueio'));
    await waitFor(() => expect(createBlockMock).toHaveBeenCalledTimes(1));
    expect(createBlockMock.mock.calls[0]![0]).not.toHaveProperty('usuario_id');
  });

  test('se a lista de alvos falhar, a tela segue com a própria agenda e sem seletor', async () => {
    listAlvosMock.mockRejectedValue(new Error('falhou'));
    render(<Disponibilidade />);

    expect(await screen.findByText('Meus Bloqueios')).toBeInTheDocument();
    await waitFor(() => expect(listAlvosMock).toHaveBeenCalled());
    expect(screen.queryByText('Quem será bloqueado')).not.toBeInTheDocument();
  });
});
