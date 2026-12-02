/**
 * EditSolicitacaoPage — o 2º e o 3º campos do combo com o ComboBox de verdade (VIR-17 E).
 *
 * - Trocar o 2º pelo teclado passa por apagar o texto (o ComboBox avisa `null` a cada caixa vazia):
 *   a vaga fica vazia, o 3º fica, e escolher outro 2º manda (A, X, C).
 * - A ajuda de cada campo é a descrição acessível dele (o Form.Item sem `name` não faz a ligação).
 * - O erro do servidor em `projeto_2` ou `projeto_3` aparece no campo da vaga, não só na mensagem do topo.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const { getSolicitacaoMock, updateSolicitacaoMock, lookupProjetosMock } = vi.hoisted(() => ({
  getSolicitacaoMock: vi.fn(),
  updateSolicitacaoMock: vi.fn(),
  lookupProjetosMock: vi.fn(),
}));

vi.mock('../../../api/solicitacoes', () => ({
  getSolicitacao: getSolicitacaoMock,
  updateSolicitacao: updateSolicitacaoMock,
}));
vi.mock('../../../api/lookup', () => ({
  lookupMunicipiosWithFilters: vi.fn().mockResolvedValue([]),
  lookupProjetos: lookupProjetosMock,
  lookupTiposEvento: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../../components/DateTimeRange', () => ({ default: () => null }));
vi.mock('../../../components/FormadoresPicker', () => ({ default: () => null }));

import message from 'antd/es/message';
import { ComAcesso } from '../../../test/comAcesso';
import EditSolicitacaoPage from '../EditSolicitacaoPage';

const PROJETOS = [
  { id: 123, label: 'UNI DUNI TÊ', fluxo: 'SUPER' },
  { id: 124, label: 'Cataventos', fluxo: 'SUPER' },
  { id: 125, label: 'Miudezas', fluxo: 'SUPER' },
  { id: 126, label: 'Pipoca', fluxo: 'SUPER' },
];

const TRIO = {
  id: 42,
  usuario: 1,
  municipio: 5,
  municipio_nome: 'Sobral',
  projeto: 123,
  projeto_2: 124,
  projeto_3: 125,
  projeto_nome: 'UNI DUNI TÊ / CATAVENTOS / MIUDEZAS',
  projetos: [
    { id: 123, nome: 'UNI DUNI TÊ' },
    { id: 124, nome: 'Cataventos' },
    { id: 125, nome: 'Miudezas' },
  ],
  tipo_evento: 2,
  tipo_evento_nome: 'Formação',
  inicio: '2026-12-10T12:00:00Z',
  fim: '2026-12-10T15:00:00Z',
  status: 'aprovado',
  fluxo: 'SUPER',
  gcal_status: 'NONE',
  participations: [
    { role: 'FORMADOR', usuario: { id: 7, username: 'formador1', first_name: 'Ana', last_name: 'Lima', email: '' } },
  ],
};

const campo = (rotulo: string): HTMLInputElement => screen.getByLabelText<HTMLInputElement>(rotulo);

async function abrir(): Promise<void> {
  render(
    <ComAcesso policies={[]}>
      <MemoryRouter initialEntries={['/solicitacoes/42/editar']}>
        <Routes>
          <Route path="/solicitacoes/:id/editar" element={<EditSolicitacaoPage />} />
        </Routes>
      </MemoryRouter>
    </ComAcesso>,
  );
  await screen.findByText('Editar Solicitação #42');
  await waitFor(() => expect(campo('3º projeto (combo)').value).toBe('Miudezas'));
}

const salvar = async (): Promise<Record<string, unknown>> => {
  fireEvent.click(screen.getByRole('button', { name: /salvar alterações/i }));
  await waitFor(() => expect(updateSolicitacaoMock).toHaveBeenCalled(), { timeout: 5000 });
  return updateSolicitacaoMock.mock.calls[0]![1] as Record<string, unknown>;
};

describe('EditSolicitacaoPage — o 2º e o 3º campos do combo', { timeout: 20000 }, () => {
  beforeEach(() => {
    getSolicitacaoMock.mockReset().mockResolvedValue(TRIO);
    updateSolicitacaoMock.mockReset().mockResolvedValue(TRIO);
    // Como o servidor: `mesmo_grupo_de` tira da lista os ids mandados.
    lookupProjetosMock.mockReset().mockImplementation(async (_q: string, params?: { mesmo_grupo_de?: string }) => {
      const fora = (params?.mesmo_grupo_de ?? '').split(',').filter(Boolean).map(Number);
      return PROJETOS.filter((p) => !fora.includes(p.id));
    });
    vi.spyOn(message, 'success').mockImplementation(vi.fn());
    vi.spyOn(message, 'warning').mockImplementation(vi.fn());
    vi.spyOn(message, 'error').mockImplementation(vi.fn());
  });

  test('apagar o texto do 2º e escolher outro mantém o 3º e manda (A, X, C)', async () => {
    await abrir();
    const doSegundo = campo('2º projeto (combo)');
    fireEvent.focus(doSegundo);
    fireEvent.change(doSegundo, { target: { value: '' } });
    await waitFor(() => expect(doSegundo.value).toBe(''));
    expect(campo('3º projeto (combo)').value).toBe('Miudezas');

    fireEvent.mouseDown(doSegundo);
    const opcao = await waitFor(() =>
      within(document.getElementById(`${doSegundo.id}_list`)!.parentElement!).getByTitle('Pipoca'),
    );
    fireEvent.click(opcao);
    await waitFor(() => expect(doSegundo.value).toBe('Pipoca'));
    expect(campo('3º projeto (combo)').value).toBe('Miudezas');
    expect(await salvar()).toMatchObject({ projeto: 123, projeto_2: 126, projeto_3: 125 });
  });

  test('esvaziar o 2º e salvar junta as vagas: o 3º vai como 2º', async () => {
    await abrir();
    fireEvent.change(campo('2º projeto (combo)'), { target: { value: '' } });
    await waitFor(() => expect(campo('2º projeto (combo)').value).toBe(''));
    expect(await salvar()).toMatchObject({ projeto: 123, projeto_2: 125, projeto_3: null });
  });

  test('a ajuda do 2º e do 3º é a descrição acessível do campo', async () => {
    await abrir();
    expect(campo('2º projeto (combo)')).toHaveAccessibleDescription(/Só quando os projetos acontecem juntos/);
    expect(campo('3º projeto (combo)')).toHaveAccessibleDescription(/Só quando os três projetos acontecem juntos/);
  });

  test('o erro do servidor em projeto_3 aparece no campo do 3º', async () => {
    const motivo = 'Os projetos do evento precisam ser da mesma gerência e do mesmo fluxo.';
    updateSolicitacaoMock.mockReset().mockRejectedValue({
      response: { status: 400, data: { detail: 'Erro de validação.', errors: { projeto_3: [motivo] } } },
    });
    await abrir();
    fireEvent.click(screen.getByRole('button', { name: /salvar alterações/i }));
    await waitFor(() => expect(updateSolicitacaoMock).toHaveBeenCalled(), { timeout: 5000 });
    await waitFor(() => expect(campo('3º projeto (combo)')).toHaveAccessibleDescription(new RegExp(motivo)), {
      timeout: 5000,
    });
    expect(campo('3º projeto (combo)')).toHaveAttribute('aria-invalid', 'true');
    expect(campo('2º projeto (combo)')).not.toHaveAttribute('aria-invalid', 'true');
  });

  test('apagar o texto do 1º não sobe os de trás para a caixa; escolher o mesmo de novo manda o trio', async () => {
    await abrir();
    const doPrimeiro = campo('Projeto');
    for (let vez = 0; vez < 3; vez += 1) {
      doPrimeiro.focus();
      fireEvent.change(doPrimeiro, { target: { value: '' } });
      await waitFor(() => expect(doPrimeiro.value).toBe(''));
      await new Promise((r) => setTimeout(r, 50));
      expect([campo('2º projeto (combo)').value, campo('3º projeto (combo)').value]).toEqual(['Cataventos', 'Miudezas']);
    }
    await escolher(doPrimeiro, 'UNI DUNI TÊ');
    expect(await salvar()).toMatchObject({ projeto: 123, projeto_2: 124, projeto_3: 125 });
  });

  test('sair do 1º com a caixa vazia tira o 1º: os de trás sobem', async () => {
    await abrir();
    const doPrimeiro = campo('Projeto');
    doPrimeiro.focus();
    fireEvent.change(doPrimeiro, { target: { value: '' } });
    fireEvent.blur(doPrimeiro);
    await waitFor(() => expect(doPrimeiro.value).toBe('Cataventos'));
    expect(campo('2º projeto (combo)').value).toBe('Miudezas');
    expect(await salvar()).toMatchObject({ projeto: 124, projeto_2: 125, projeto_3: null });
  });

  test('com o 2º vazio, apagar o 3º mantém o campo do 3º na tela e com o foco', async () => {
    await abrir();
    fireEvent.change(campo('2º projeto (combo)'), { target: { value: '' } });
    await waitFor(() => expect(campo('2º projeto (combo)').value).toBe(''));
    const doTerceiro = campo('3º projeto (combo)');
    doTerceiro.focus();
    fireEvent.change(doTerceiro, { target: { value: '' } });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByLabelText('3º projeto (combo)')).toBe(doTerceiro);
    expect(document.activeElement).toBe(doTerceiro);
  });

  test.each([
    ['projeto_2', '2º projeto (combo)'],
    ['projeto_3', '3º projeto (combo)'],
  ])('o erro do servidor em %s sai do campo ao trocar ou tirar o 1º', async (vaga, rotulo) => {
    const motivo = 'MOTIVO_DO_SERVIDOR';
    updateSolicitacaoMock.mockReset().mockRejectedValue({
      response: { status: 400, data: { detail: 'Erro de validação.', errors: { [vaga]: [motivo] } } },
    });
    await abrir();
    fireEvent.click(screen.getByRole('button', { name: /salvar alterações/i }));
    await waitFor(() => expect(campo(rotulo)).toHaveAttribute('aria-invalid', 'true'), { timeout: 5000 });

    // Tirar o 1º: o que estava em cada vaga sobe, e o erro era do projeto de antes.
    const doPrimeiro = campo('Projeto');
    doPrimeiro.focus();
    fireEvent.change(doPrimeiro, { target: { value: '' } });
    fireEvent.blur(doPrimeiro);
    await waitFor(() => expect(doPrimeiro.value).toBe('Cataventos'));
    expect(campo('2º projeto (combo)')).not.toHaveAttribute('aria-invalid', 'true');
    expect(campo('3º projeto (combo)')).not.toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByText(motivo)).toBeNull();
  });

  test('o erro do servidor no 2º sai do campo ao trocar o 1º', async () => {
    const motivo = 'MOTIVO_DO_SERVIDOR';
    updateSolicitacaoMock.mockReset().mockRejectedValue({
      response: { status: 400, data: { detail: 'Erro de validação.', errors: { projeto_2: [motivo] } } },
    });
    await abrir();
    fireEvent.click(screen.getByRole('button', { name: /salvar alterações/i }));
    await waitFor(() => expect(campo('2º projeto (combo)')).toHaveAttribute('aria-invalid', 'true'), { timeout: 5000 });

    await escolher(campo('Projeto'), 'Pipoca');
    await waitFor(() => expect(campo('2º projeto (combo)').value).toBe(''));
    expect(campo('2º projeto (combo)')).not.toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByText(motivo)).toBeNull();
  });
});

/** Abre a lista do campo e clica na opção (a lista do antd fica junto do `<id>_list`). */
async function escolher(caixa: HTMLInputElement, opcao: string): Promise<void> {
  fireEvent.mouseDown(caixa);
  const item = await waitFor(() => within(document.getElementById(`${caixa.id}_list`)!.parentElement!).getByTitle(opcao));
  fireEvent.click(item);
  await waitFor(() => expect(caixa.value).toBe(opcao));
}
