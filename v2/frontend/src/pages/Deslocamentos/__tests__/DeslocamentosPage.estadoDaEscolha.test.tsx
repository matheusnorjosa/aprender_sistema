/**
 * Rodada de 21/12/2026 (revisão do PR de deslocamento em nome de outra pessoa).
 *
 * - O texto de ajuda dos campos "Formador" e "Coordenador" descreve o ESTADO (em nome de quem o deslocamento
 *   vai ficar), não um campo só: os dois campos têm a mesma descrição (`aria-describedby`).
 * - Na edição o campo que traz a pessoa do registro não tem como limpar: limpar mandava o PUT sem `usuario`, o
 *   servidor mantinha a pessoa e a tela dizia sucesso sem nome. A ajuda diz isso.
 * - Depois de criar ou excluir, a lista recarrega com os filtros de AGORA (não os do clique).
 */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { message } from 'antd';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { ComAcesso } from '../../../test/comAcesso';

const { listDeslocamentosMock, listAlvosMock, createMock, updateMock } = vi.hoisted(() => ({
  listDeslocamentosMock: vi.fn(),
  listAlvosMock: vi.fn(),
  createMock: vi.fn(),
  updateMock: vi.fn(),
}));

vi.mock('../../../api/deslocamentos', () => ({
  listDeslocamentos: listDeslocamentosMock,
  listFormadoresDoSetor: vi.fn().mockResolvedValue([]),
  listAlvosDeslocamento: listAlvosMock,
  createDeslocamento: createMock,
  updateDeslocamento: updateMock,
  deleteDeslocamento: vi.fn(),
}));
vi.mock('../../../components/DatImportsCentralizedBanner', () => ({ default: () => null }));

import DeslocamentosPage from '../DeslocamentosPage';

vi.setConfig({ testTimeout: 30_000 });

const BIA = { id: 5, first_name: 'Bia', last_name: 'DaGerencia' };
const CAIO = { id: 7, first_name: 'Caio', last_name: 'DaGerencia' };

const SEM_ESCOLHA = 'Escolha um formador ou um coordenador. Deixe em branco para registrar o seu próprio deslocamento.';

function servidorDevolve(formadores: unknown[], coordenadores: unknown[]): void {
  listAlvosMock.mockImplementation((papel?: string) =>
    Promise.resolve(papel === 'coordenador' ? coordenadores : formadores),
  );
}

function linhaDe(usuario: number, nome: string): Record<string, unknown> {
  return {
    id: 1,
    usuario,
    usuario_nome: nome,
    pode_editar: true,
    origem: 'Fortaleza',
    destino: 'Sobral',
    start_date: '2026-11-10',
    end_date: '2026-11-12',
    observacao: '',
    meio_transporte: null,
  };
}

function listaCom(...linhas: Record<string, unknown>[]): void {
  listDeslocamentosMock.mockResolvedValue({ count: linhas.length, next: null, previous: null, results: linhas });
}

async function renderPage(): Promise<void> {
  render(
    <MemoryRouter>
      <ComAcesso policies={['access_travel']}>
        <DeslocamentosPage />
      </ComAcesso>
    </MemoryRouter>,
  );
  await screen.findByRole('button', { name: /Novo Deslocamento/ }, { timeout: 15000 });
}

async function abrirNovo(): Promise<HTMLElement> {
  await renderPage();
  fireEvent.click(screen.getByRole('button', { name: /Novo Deslocamento/ }));
  const dialogo = await screen.findByRole('dialog', {}, { timeout: 10000 });
  await within(dialogo).findByLabelText('Origem');
  return dialogo;
}

async function abrirEdicao(nomeDoTitular: string): Promise<HTMLElement> {
  await renderPage();
  const botao = await screen.findByRole(
    'button',
    { name: `Editar: deslocamento de ${nomeDoTitular} em 10/11/2026` },
    { timeout: 15000 },
  );
  fireEvent.click(botao);
  return await screen.findByRole('dialog', {}, { timeout: 10000 });
}

async function escolher(dialogo: HTMLElement, campo: string, nome: string): Promise<void> {
  fireEvent.mouseDown(within(dialogo).getByLabelText(campo));
  fireEvent.click(await screen.findByText(nome));
  await waitFor(() => expect(within(dialogo).getByText(nome)).toBeInTheDocument());
}

function campo(dialogo: HTMLElement, rotulo: string): HTMLElement {
  return within(dialogo).getByRole('combobox', { name: rotulo });
}

async function preencherEEnviar(dialogo: HTMLElement): Promise<void> {
  fireEvent.change(within(dialogo).getByLabelText('Origem'), { target: { value: 'Fortaleza' } });
  fireEvent.change(within(dialogo).getByLabelText('Destino'), { target: { value: 'Sobral' } });
  for (const [rotulo, texto] of [
    ['Data Início', '10/11/2026'],
    ['Data Fim', '12/11/2026'],
  ] as const) {
    const entrada = within(dialogo).getByLabelText(rotulo);
    fireEvent.change(entrada, { target: { value: texto } });
    fireEvent.keyDown(entrada, { key: 'Enter', code: 'Enter', keyCode: 13 });
  }
  fireEvent.click(within(dialogo).getByRole('button', { name: 'Salvar' }));
}

describe('DeslocamentosPage — a ajuda descreve a escolha feita (21/12/2026)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listaCom();
    vi.spyOn(message, 'success').mockImplementation(() => (() => undefined) as never);
  });

  test('novo, sem escolha: os dois campos dizem que em branco é o próprio deslocamento', async () => {
    servidorDevolve([BIA], [CAIO]);
    const dialogo = await abrirNovo();

    for (const rotulo of ['Formador', 'Coordenador']) {
      expect(await within(dialogo).findByRole('combobox', { name: rotulo })).toHaveAccessibleDescription(SEM_ESCOLHA);
    }
  });

  test('novo, escolhido o formador: os dois campos dizem em nome de quem e qual campo limpar', async () => {
    servidorDevolve([BIA], [CAIO]);
    const dialogo = await abrirNovo();

    await escolher(dialogo, 'Formador', 'Bia DaGerencia');

    for (const rotulo of ['Formador', 'Coordenador']) {
      const caixa = campo(dialogo, rotulo);
      expect(caixa).toHaveAccessibleDescription(
        'O deslocamento será em nome de Bia DaGerencia. Para voltar à sua agenda, limpe o campo Formador.',
      );
      expect(caixa).not.toHaveAccessibleDescription(/Deixe em branco/);
    }
  });

  test('novo, escolhido o coordenador: a ajuda manda limpar o campo Coordenador', async () => {
    servidorDevolve([BIA], [CAIO]);
    const dialogo = await abrirNovo();

    await escolher(dialogo, 'Coordenador', 'Caio DaGerencia');

    expect(campo(dialogo, 'Formador')).toHaveAccessibleDescription(
      'O deslocamento será em nome de Caio DaGerencia. Para voltar à sua agenda, limpe o campo Coordenador.',
    );
  });

  test('novo: limpar a escolha traz de volta o texto de antes e o envio sai sem usuario', async () => {
    servidorDevolve([BIA], [CAIO]);
    createMock.mockResolvedValue(linhaDe(1, 'Eu Mesma'));
    const user = userEvent.setup();
    const dialogo = await abrirNovo();

    await escolher(dialogo, 'Formador', 'Bia DaGerencia');
    await user.click(dialogo.querySelector<HTMLElement>('.ant-select-clear')!);

    await waitFor(() => expect(campo(dialogo, 'Coordenador')).toHaveAccessibleDescription(SEM_ESCOLHA));
    await preencherEEnviar(dialogo);
    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1), { timeout: 8000 });
    expect(createMock.mock.calls[0]![0]).not.toHaveProperty('usuario');
  });
});

describe('DeslocamentosPage — editar o deslocamento de outra pessoa (21/12/2026)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(message, 'success').mockImplementation(() => (() => undefined) as never);
  });

  test('o campo da pessoa do registro não tem como limpar, a ajuda diz de quem é e o envio leva o id', async () => {
    servidorDevolve([BIA], [CAIO]);
    listaCom(linhaDe(BIA.id, 'Bia DaGerencia'));
    updateMock.mockResolvedValue(linhaDe(BIA.id, 'Bia DaGerencia'));
    const dialogo = await abrirEdicao('Bia DaGerencia');

    expect(within(dialogo).getByText('Bia DaGerencia')).toBeInTheDocument();
    expect(dialogo.querySelector('.ant-select-clear')).toBeNull();
    for (const rotulo of ['Formador', 'Coordenador']) {
      expect(campo(dialogo, rotulo)).toHaveAccessibleDescription(
        'Este deslocamento está em nome de Bia DaGerencia. Para passá-lo a outra pessoa, escolha-a em um dos campos.',
      );
    }

    fireEvent.click(within(dialogo).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(1), { timeout: 8000 });
    expect(updateMock).toHaveBeenCalledWith(1, expect.objectContaining({ usuario: BIA.id }));
    await waitFor(() =>
      expect(message.success).toHaveBeenCalledWith('Deslocamento de Bia DaGerencia atualizado com sucesso!'),
    );
  });

  test('o coordenador do registro também não tem como limpar o campo Coordenador', async () => {
    servidorDevolve([BIA], [CAIO]);
    listaCom(linhaDe(CAIO.id, 'Caio DaGerencia'));
    const dialogo = await abrirEdicao('Caio DaGerencia');

    expect(within(dialogo).getByText('Caio DaGerencia')).toBeInTheDocument();
    expect(dialogo.querySelector('.ant-select-clear')).toBeNull();
  });

  test('escolher outra pessoa na edição: a ajuda avisa que o deslocamento passa para ela e o envio leva o id novo', async () => {
    servidorDevolve([BIA], [CAIO]);
    listaCom(linhaDe(BIA.id, 'Bia DaGerencia'));
    updateMock.mockResolvedValue(linhaDe(CAIO.id, 'Caio DaGerencia'));
    const dialogo = await abrirEdicao('Bia DaGerencia');

    await escolher(dialogo, 'Coordenador', 'Caio DaGerencia');

    expect(campo(dialogo, 'Formador')).toHaveAccessibleDescription(
      'Ao salvar, o deslocamento passa para o nome de Caio DaGerencia.',
    );
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(1), { timeout: 8000 });
    expect(updateMock).toHaveBeenCalledWith(1, expect.objectContaining({ usuario: CAIO.id }));
    await waitFor(() =>
      expect(message.success).toHaveBeenCalledWith('Deslocamento de Caio DaGerencia atualizado com sucesso!'),
    );
  });

  test('registro de quem não está nas listas (a própria pessoa): o nome aparece, sem limpar, e o envio leva o id', async () => {
    servidorDevolve([BIA], [CAIO]);
    listaCom(linhaDe(99, 'Eu Mesma'));
    updateMock.mockResolvedValue(linhaDe(99, 'Eu Mesma'));
    const dialogo = await abrirEdicao('Eu Mesma');

    expect(within(dialogo).getByText('Eu Mesma')).toBeInTheDocument();
    expect(dialogo.querySelector('.ant-select-clear')).toBeNull();
    expect(campo(dialogo, 'Formador')).toHaveAccessibleDescription(
      'Este deslocamento está em nome de Eu Mesma. Para passá-lo a outra pessoa, escolha-a em um dos campos.',
    );
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(1), { timeout: 8000 });
    expect(updateMock).toHaveBeenCalledWith(1, expect.objectContaining({ usuario: 99 }));
  });
});

describe('DeslocamentosPage — recarga da lista depois de criar (21/12/2026)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listaCom();
    servidorDevolve([BIA], [CAIO]);
    vi.spyOn(message, 'success').mockImplementation(() => (() => undefined) as never);
  });

  test('mudar o filtro com o envio em andamento: a lista que fica é a do filtro de agora', async () => {
    let concluirEnvio: (valor: unknown) => void = () => undefined;
    createMock.mockReturnValue(new Promise((resolver) => (concluirEnvio = resolver)));
    const dialogo = await abrirNovo();

    await preencherEEnviar(dialogo);
    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1), { timeout: 8000 });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Cancelar' })); // o envio segue pendente
    fireEvent.change(screen.getByPlaceholderText('Origem'), { target: { value: 'Crato' } });
    await waitFor(
      () => expect(listDeslocamentosMock).toHaveBeenLastCalledWith(expect.objectContaining({ origem: 'Crato' }), expect.anything()),
      { timeout: 5000 },
    );

    listDeslocamentosMock.mockClear();
    concluirEnvio(linhaDe(1, 'Eu Mesma'));

    await waitFor(() => expect(listDeslocamentosMock).toHaveBeenCalled(), { timeout: 5000 });
    for (const [filtros] of listDeslocamentosMock.mock.calls) {
      expect(filtros).toMatchObject({ origem: 'Crato' });
    }
  });
});
