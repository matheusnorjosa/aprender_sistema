/**
 * Decisão do Projeto, 21/12/2026: Gerente, Coordenador e Apoio registram o deslocamento de um Formador OU de um
 * Coordenador da própria gerência. O formulário ganha o seletor "Coordenador" ao lado de "Formador":
 *
 * - cada seletor só aparece se o servidor devolveu alvos para ele (`GET /api/deslocamentos/alvos/` e
 *   `?papel=coordenador`); sem nenhum, a pessoa registra o próprio e não vê campo algum;
 * - os dois são opcionais e exclusivos: escolher um limpa o outro; em branco = o próprio deslocamento;
 * - o payload leva `usuario` só quando alguém foi escolhido (o id vem do seletor que tiver valor);
 * - o aviso de sucesso diz o nome da pessoa.
 */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

vi.setConfig({ testTimeout: 20_000 });

const BIA = { id: 5, first_name: 'Bia', last_name: 'DaGerencia' };
const CAIO = { id: 7, first_name: 'Caio', last_name: 'DaGerencia' };
const AJUDA = 'Escolha um formador ou um coordenador. Deixe em branco para registrar o seu próprio deslocamento.';

/** O que o servidor devolve para cada `papel` (sem argumento = formadores, o contrato de antes). */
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
  return await screen.findByRole('dialog', {}, { timeout: 10000 });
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

describe('DeslocamentosPage — seletor Coordenador (21/12/2026)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listDeslocamentosMock.mockResolvedValue({ count: 0, next: null, previous: null, results: [] });
    vi.spyOn(message, 'success').mockImplementation(() => (() => undefined) as never);
  });

  test('com alvos dos dois papéis, o formulário mostra Formador e Coordenador, com o texto de ajuda', async () => {
    servidorDevolve([BIA], [CAIO]);
    const dialogo = await abrirNovo();

    expect(await within(dialogo).findByLabelText('Formador')).toBeInTheDocument();
    expect(within(dialogo).getByLabelText('Coordenador')).toBeInTheDocument();
    expect(within(dialogo).getAllByText(AJUDA).length).toBeGreaterThan(0);
    expect(listAlvosMock).toHaveBeenCalledWith();
    expect(listAlvosMock).toHaveBeenCalledWith('coordenador');
  });

  test('só tem alvo Coordenador: aparece só o seletor Coordenador', async () => {
    servidorDevolve([], [CAIO]);
    const dialogo = await abrirNovo();

    expect(await within(dialogo).findByLabelText('Coordenador')).toBeInTheDocument();
    expect(within(dialogo).queryByLabelText('Formador')).not.toBeInTheDocument();
  });

  test('só tem alvo Formador: aparece só o seletor Formador', async () => {
    servidorDevolve([BIA], []);
    const dialogo = await abrirNovo();

    expect(await within(dialogo).findByLabelText('Formador')).toBeInTheDocument();
    expect(within(dialogo).queryByLabelText('Coordenador')).not.toBeInTheDocument();
  });

  test('sem nenhum alvo, nenhum dos dois seletores (registra o próprio)', async () => {
    servidorDevolve([], []);
    const dialogo = await abrirNovo();

    expect(await within(dialogo).findByLabelText('Origem')).toBeInTheDocument();
    expect(within(dialogo).queryByLabelText('Formador')).not.toBeInTheDocument();
    expect(within(dialogo).queryByLabelText('Coordenador')).not.toBeInTheDocument();
    expect(within(dialogo).queryByText(AJUDA)).not.toBeInTheDocument();
  });

  test('cada seletor oferece só as pessoas do seu papel', async () => {
    servidorDevolve([BIA], [CAIO]);
    const dialogo = await abrirNovo();

    fireEvent.mouseDown(await within(dialogo).findByLabelText('Coordenador'));
    expect(await screen.findByText('Caio DaGerencia')).toBeInTheDocument();
    expect(screen.queryByText('Bia DaGerencia')).not.toBeInTheDocument();
  });

  test('escolher o Coordenador limpa o Formador, e o contrário também', async () => {
    servidorDevolve([BIA], [CAIO]);
    const dialogo = await abrirNovo();

    await escolher(dialogo, 'Formador', 'Bia DaGerencia');
    await escolher(dialogo, 'Coordenador', 'Caio DaGerencia');
    expect(within(dialogo).queryByText('Bia DaGerencia')).not.toBeInTheDocument();
    expect(within(dialogo).getByText('Caio DaGerencia')).toBeInTheDocument();

    await escolher(dialogo, 'Formador', 'Bia DaGerencia');
    expect(within(dialogo).queryByText('Caio DaGerencia')).not.toBeInTheDocument();
    expect(within(dialogo).getByText('Bia DaGerencia')).toBeInTheDocument();
  });

  test('editar o deslocamento de um coordenador: ele vem no campo Coordenador e o payload leva o id dele', async () => {
    servidorDevolve([BIA], [CAIO]);
    listDeslocamentosMock.mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [linhaDe(CAIO.id, 'Caio DaGerencia')],
    });
    updateMock.mockResolvedValue(linhaDe(CAIO.id, 'Caio DaGerencia'));
    const dialogo = await abrirEdicao('Caio DaGerencia');

    expect(within(dialogo).getByText('Caio DaGerencia')).toBeInTheDocument();
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(1), { timeout: 8000 });
    expect(updateMock).toHaveBeenCalledWith(1, expect.objectContaining({ usuario: CAIO.id }));
    await waitFor(() =>
      expect(message.success).toHaveBeenCalledWith('Deslocamento de Caio DaGerencia atualizado com sucesso!'),
    );
  });

  test('editar o deslocamento de um formador: payload com o id dele e o nome no aviso', async () => {
    servidorDevolve([BIA], [CAIO]);
    listDeslocamentosMock.mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [linhaDe(BIA.id, 'Bia DaGerencia')],
    });
    updateMock.mockResolvedValue(linhaDe(BIA.id, 'Bia DaGerencia'));
    const dialogo = await abrirEdicao('Bia DaGerencia');

    fireEvent.click(within(dialogo).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(1), { timeout: 8000 });
    expect(updateMock).toHaveBeenCalledWith(1, expect.objectContaining({ usuario: BIA.id }));
    await waitFor(() =>
      expect(message.success).toHaveBeenCalledWith('Deslocamento de Bia DaGerencia atualizado com sucesso!'),
    );
  });

  test('novo deslocamento para o coordenador: payload com usuario e aviso com o nome', async () => {
    servidorDevolve([BIA], [CAIO]);
    createMock.mockResolvedValue(linhaDe(CAIO.id, 'Caio DaGerencia'));
    const dialogo = await abrirNovo();

    await escolher(dialogo, 'Coordenador', 'Caio DaGerencia');
    fireEvent.change(within(dialogo).getByLabelText('Origem'), { target: { value: 'Fortaleza' } });
    fireEvent.change(within(dialogo).getByLabelText('Destino'), { target: { value: 'Sobral' } });
    for (const [rotulo, texto] of [
      ['Data Início', '10/11/2026'],
      ['Data Fim', '12/11/2026'],
    ] as const) {
      const campo = within(dialogo).getByLabelText(rotulo);
      fireEvent.change(campo, { target: { value: texto } });
      fireEvent.keyDown(campo, { key: 'Enter', code: 'Enter', keyCode: 13 });
    }
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1), { timeout: 8000 });
    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({ usuario: CAIO.id, origem: 'Fortaleza', destino: 'Sobral' }),
    );
    await waitFor(() =>
      expect(message.success).toHaveBeenCalledWith('Deslocamento de Caio DaGerencia criado com sucesso!'),
    );
  });

  test('novo deslocamento sem escolher ninguém: payload sem usuario e aviso sem nome', async () => {
    servidorDevolve([BIA], [CAIO]);
    createMock.mockResolvedValue(linhaDe(1, 'Eu Mesma'));
    const dialogo = await abrirNovo();

    fireEvent.change(await within(dialogo).findByLabelText('Origem'), { target: { value: 'Fortaleza' } });
    fireEvent.change(within(dialogo).getByLabelText('Destino'), { target: { value: 'Sobral' } });
    for (const [rotulo, texto] of [
      ['Data Início', '10/11/2026'],
      ['Data Fim', '12/11/2026'],
    ] as const) {
      const campo = within(dialogo).getByLabelText(rotulo);
      fireEvent.change(campo, { target: { value: texto } });
      fireEvent.keyDown(campo, { key: 'Enter', code: 'Enter', keyCode: 13 });
    }
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1), { timeout: 8000 });
    expect(createMock.mock.calls[0]![0]).not.toHaveProperty('usuario');
    await waitFor(() => expect(message.success).toHaveBeenCalledWith('Deslocamento criado com sucesso!'));
  });
});
