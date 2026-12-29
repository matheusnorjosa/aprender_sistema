/**
 * Disponibilidade — "Quem será bloqueado": campos "Formador" e "Coordenador" (decisões do Projeto, 17/12 e
 * 21/12/2026).
 *
 * Quem delega (GERENTE, COORDENADORA e APOIO para as pessoas da gerência; Controle, DAT, superusuário) escolhe
 * um formador OU um coordenador: o formulário cria para ele e a lista mostra os bloqueios dele. Sem escolha, a
 * própria agenda, como sempre. Quem não delega (as duas listas de `alvos` vazias) não vê os campos.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { message } from 'antd';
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
const CAIO = { id: 11, first_name: 'Caio', last_name: 'Coordenador' };

function listasDeAlvos(formadores: unknown[], coordenadores: unknown[]): void {
  listAlvosMock.mockImplementation((papel: string) =>
    Promise.resolve(papel === 'COORDENADOR' ? coordenadores : formadores),
  );
}

async function escolher(user: ReturnType<typeof userEvent.setup>, campo: string, nome: string): Promise<void> {
  await user.click(await screen.findByRole('combobox', { name: campo }));
  const lista = document.querySelector<HTMLElement>('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')!;
  await user.click(within(lista).getByText(nome));
}

function escolhidos(): string[] {
  return Array.from(document.querySelectorAll('.ant-select-selection-item')).map((item) => item.textContent ?? '');
}

describe('Disponibilidade — quem será bloqueado', { timeout: 20000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getBlocksMock.mockResolvedValue([]);
    createBlockMock.mockResolvedValue({});
  });

  test('sem alvos: nada de campos, lista só os próprios e cria na própria agenda', async () => {
    listasDeAlvos([], []);
    const user = userEvent.setup();
    render(<Disponibilidade />);

    await user.click(await screen.findByText('enviar-bloqueio'));

    await waitFor(() => expect(createBlockMock).toHaveBeenCalledTimes(1));
    expect(screen.queryByText('Quem será bloqueado')).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(getBlocksMock).toHaveBeenCalledWith({ owner: 'me' });
    expect(createBlockMock).toHaveBeenCalledWith({
      inicio: '2026-11-10T12:00:00Z',
      fim: '2026-11-10T14:00:00Z',
      tipo: 'T',
      motivo: '',
    });
    expect(screen.getByText('Meus Bloqueios')).toBeInTheDocument();
  });

  test('pede ao servidor a lista de cada papel', async () => {
    listasDeAlvos([ANA], [CAIO]);
    render(<Disponibilidade />);

    await screen.findByRole('combobox', { name: 'Formador' });
    expect(listAlvosMock).toHaveBeenCalledWith('FORMADOR');
    expect(listAlvosMock).toHaveBeenCalledWith('COORDENADOR');
  });

  test('escolhido o formador: a lista é a dele e o bloqueio é criado para ele', async () => {
    listasDeAlvos([ANA, BIA], [CAIO]);
    const user = userEvent.setup();
    render(<Disponibilidade />);

    await escolher(user, 'Formador', 'Ana Formadora');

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

  test('escolhido o coordenador: a lista é a dele e o bloqueio é criado para ele', async () => {
    listasDeAlvos([ANA], [CAIO]);
    const user = userEvent.setup();
    render(<Disponibilidade />);

    await escolher(user, 'Coordenador', 'Caio Coordenador');

    await waitFor(() => expect(getBlocksMock).toHaveBeenLastCalledWith({ usuario_id: '11' }));
    expect(await screen.findByText('Bloqueios de Caio Coordenador')).toBeInTheDocument();

    await user.click(screen.getByText('enviar-bloqueio'));

    await waitFor(() => expect(createBlockMock).toHaveBeenCalledTimes(1));
    expect(createBlockMock.mock.calls[0]![0]).toMatchObject({ tipo: 'T', usuario_id: 11 });
  });

  test('escolher num campo limpa o outro: só uma pessoa vale e é ela que vai no envio', async () => {
    listasDeAlvos([ANA], [CAIO]);
    const user = userEvent.setup();
    render(<Disponibilidade />);

    await escolher(user, 'Formador', 'Ana Formadora');
    await screen.findByText('Bloqueios de Ana Formadora');
    expect(escolhidos()).toEqual(['Ana Formadora']);

    await escolher(user, 'Coordenador', 'Caio Coordenador');

    await screen.findByText('Bloqueios de Caio Coordenador');
    expect(escolhidos()).toEqual(['Caio Coordenador']); // a Ana saiu do campo Formador
    await waitFor(() => expect(getBlocksMock).toHaveBeenLastCalledWith({ usuario_id: '11' }));

    await user.click(screen.getByText('enviar-bloqueio'));
    await waitFor(() => expect(createBlockMock).toHaveBeenCalledTimes(1));
    expect(createBlockMock.mock.calls[0]![0]).toMatchObject({ usuario_id: 11 });
  });

  test('limpar a escolha volta para a própria agenda e o envio sai sem usuario_id', async () => {
    listasDeAlvos([ANA], [CAIO]);
    const user = userEvent.setup();
    const { container } = render(<Disponibilidade />);

    await escolher(user, 'Formador', 'Ana Formadora');
    await screen.findByText('Bloqueios de Ana Formadora');
    const limpar = container.querySelector<HTMLElement>('.ant-select-clear')!;
    await user.click(limpar);

    await waitFor(() => expect(getBlocksMock).toHaveBeenLastCalledWith({ owner: 'me' }));
    expect(await screen.findByText('Meus Bloqueios')).toBeInTheDocument();
    await user.click(screen.getByText('enviar-bloqueio'));
    await waitFor(() => expect(createBlockMock).toHaveBeenCalledTimes(1));
    expect(createBlockMock.mock.calls[0]![0]).not.toHaveProperty('usuario_id');
  });

  test('o campo vazio não é descrito como "a própria agenda" quando o outro tem alguém escolhido', async () => {
    listasDeAlvos([ANA], [CAIO]);
    const user = userEvent.setup();
    const { container } = render(<Disponibilidade />);

    await escolher(user, 'Formador', 'Ana Formadora');

    await screen.findByText('Bloqueios de Ana Formadora');
    expect(screen.getByText('Buscar coordenador')).toBeInTheDocument();
    for (const campo of ['Formador', 'Coordenador']) {
      const caixa = screen.getByRole('combobox', { name: campo });
      expect(caixa).toHaveAccessibleDescription(/em nome de Ana Formadora/);
      expect(caixa).not.toHaveAccessibleDescription(/própria agenda/);
      expect(caixa).not.toHaveAccessibleDescription(/Deixe em branco/);
    }

    // Limpada a escolha, o texto de antes volta.
    await user.click(container.querySelector<HTMLElement>('.ant-select-clear')!);
    await screen.findByText('Meus Bloqueios');
    expect(screen.getByRole('combobox', { name: 'Coordenador' })).toHaveAccessibleDescription(
      /Deixe em branco para bloquear a sua própria agenda\./,
    );
  });

  test('trocar de pessoa com o envio em andamento: a lista que fica é a da pessoa de agora', async () => {
    listasDeAlvos([ANA, BIA], []);
    const sucessoSpy = vi.spyOn(message, 'success');
    let concluirEnvio: (valor: unknown) => void = () => undefined;
    createBlockMock.mockReturnValue(new Promise((resolver) => (concluirEnvio = resolver)));
    const user = userEvent.setup();
    render(<Disponibilidade />);

    await escolher(user, 'Formador', 'Ana Formadora');
    await screen.findByText('Bloqueios de Ana Formadora');
    await user.click(screen.getByText('enviar-bloqueio')); // o POST da Ana fica pendente
    await escolher(user, 'Formador', 'Bia Formadora');
    await screen.findByText('Bloqueios de Bia Formadora');
    getBlocksMock.mockClear();

    concluirEnvio({});

    await waitFor(() => expect(sucessoSpy).toHaveBeenCalledWith('Bloqueio criado para Ana Formadora.'));
    await waitFor(() => expect(getBlocksMock).toHaveBeenCalled());
    expect(getBlocksMock).not.toHaveBeenCalledWith({ usuario_id: '7' }); // a lista velha não volta
    expect(getBlocksMock).toHaveBeenLastCalledWith({ usuario_id: '9' });
    expect(screen.getByText('Bloqueios de Bia Formadora')).toBeInTheDocument();
  });

  test('só aparece o campo que tem gente para escolher', async () => {
    listasDeAlvos([ANA], []);
    render(<Disponibilidade />);

    expect(await screen.findByRole('combobox', { name: 'Formador' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Coordenador' })).not.toBeInTheDocument();
  });

  test('acessível: grupo nomeado, um rótulo por campo e o texto de ajuda lido junto', async () => {
    listasDeAlvos([ANA], [CAIO]);
    render(<Disponibilidade />);

    const grupo = await screen.findByRole('group', { name: 'Quem será bloqueado' });
    for (const campo of ['Formador', 'Coordenador']) {
      const caixa = within(grupo).getByRole('combobox', { name: campo });
      expect(caixa).toHaveAccessibleDescription(/Deixe em branco para bloquear a sua própria agenda\./);
    }
  });

  test('sem rolagem para o lado: os dois campos empilham no celular e dividem a linha a partir de md', async () => {
    listasDeAlvos([ANA], [CAIO]);
    render(<Disponibilidade />);

    for (const campo of ['Formador', 'Coordenador']) {
      // `.ant-col-xs-24` é a coluna da grade (o Form.Item também tem `.ant-col`, por dentro).
      const coluna = (await screen.findByRole('combobox', { name: campo })).closest('.ant-col-xs-24');
      expect(coluna).toHaveClass('ant-col-md-12');
    }
  });

  test('se a lista de um papel falhar, a tela segue com o outro campo e com a própria agenda', async () => {
    listAlvosMock.mockImplementation((papel: string) =>
      papel === 'COORDENADOR' ? Promise.reject(new Error('falhou')) : Promise.resolve([ANA]),
    );
    render(<Disponibilidade />);

    expect(await screen.findByRole('combobox', { name: 'Formador' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Coordenador' })).not.toBeInTheDocument();
    expect(screen.getByText('Meus Bloqueios')).toBeInTheDocument();
  });

  test('se as duas listas falharem, a tela segue com a própria agenda e sem campos', async () => {
    listAlvosMock.mockRejectedValue(new Error('falhou'));
    render(<Disponibilidade />);

    expect(await screen.findByText('Meus Bloqueios')).toBeInTheDocument();
    await waitFor(() => expect(listAlvosMock).toHaveBeenCalledTimes(2));
    expect(screen.queryByText('Quem será bloqueado')).not.toBeInTheDocument();
  });
});

describe('Disponibilidade — falha ao carregar a lista', { timeout: 20000 }, () => {
  const DA_ANA = { id: 1, inicio: '2026-11-10T12:00:00Z', fim: '2026-11-10T14:00:00Z', tipo: 'T', status: 'aprovado', motivo: 'Férias da Ana' };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('diz o motivo e tenta de novo, em vez de "Nenhum bloqueio cadastrado"', async () => {
    listasDeAlvos([], []);
    getBlocksMock.mockRejectedValueOnce(new Error('Sem conexão com o servidor.')).mockResolvedValue([]);
    render(<Disponibilidade />);

    expect(await screen.findByText('Sem conexão com o servidor.')).toBeInTheDocument();
    expect(screen.queryByText('Nenhum bloqueio cadastrado')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('Nenhum bloqueio cadastrado')).toBeInTheDocument();
  });

  test('ao trocar de pessoa, os bloqueios da anterior não ficam sob o nome da nova', async () => {
    const user = userEvent.setup();
    listasDeAlvos([ANA, BIA], []);
    getBlocksMock.mockResolvedValue([DA_ANA]);
    render(<Disponibilidade />);
    await screen.findByText('10/11/2026 09:00');

    getBlocksMock.mockRejectedValue(new Error('Sem conexão com o servidor.'));
    await escolher(user, 'Formador', 'Bia Formadora');

    expect(await screen.findByText('Sem conexão com o servidor.')).toBeInTheDocument();
    expect(screen.queryByText('10/11/2026 09:00')).not.toBeInTheDocument();
  });
});
