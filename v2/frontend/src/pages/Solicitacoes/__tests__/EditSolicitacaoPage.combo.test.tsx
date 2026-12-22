/**
 * EditSolicitacaoPage — o campo Combo com o ComboBox de verdade (VIR-17 F, decisão do dono de 02/12/2026).
 *
 * - O 2º projeto ("Combo") só aparece quando o 1º tem parceiro de combo, ou com o 2º gravado: o evento antigo com
 *   par fora dos combos mostra o que está gravado e salva sem mexer nos projetos. Não há campo do 3º projeto.
 * - A ajuda do campo é a descrição acessível dele (o Form.Item sem `name` não faz a ligação).
 * - O erro do servidor em `projeto_2` aparece no campo, não só na mensagem do topo, e sai ao trocar o 1º.
 * - Apagar o texto do 1º para trocá-lo não sobe o 2º para a caixa; só sair dela vazia tira o 1º.
 * - Sair do 1º vazio com Tab não tira da tela o campo para onde o foco vai: o foco não cai no body.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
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
import { RoteadorDeDados } from './roteadorDeDados';

const UDT = { id: 123, label: 'Uni Duni Tê', fluxo: 'SUPER' };
const CATAVENTOS = { id: 124, label: 'Cataventos', fluxo: 'SUPER' };
const MIUDEZAS = { id: 125, label: 'Projeto Miudezas e Descobertas', fluxo: 'SUPER' };
const LENDO = { id: 126, label: 'Lendo e Escrevendo', fluxo: 'SUPER' };
const PROJETOS = [UDT, CATAVENTOS, MIUDEZAS, LENDO];
// Como o servidor: `mesmo_grupo_de` devolve só o parceiro do combo.
const PARCEIROS: Record<number, typeof PROJETOS> = { 123: [CATAVENTOS, MIUDEZAS], 124: [UDT], 125: [UDT] };

const evento = (p1: typeof UDT, p2: typeof UDT | null) => ({
  id: 42,
  usuario: 1,
  municipio: 5,
  municipio_nome: 'Sobral',
  projeto: p1.id,
  projeto_2: p2?.id ?? null,
  projeto_nome: [p1, p2].filter(Boolean).map((p) => p!.label).join(' / '),
  projetos: [p1, p2].filter(Boolean).map((p) => ({ id: p!.id, nome: p!.label })),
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
});

const campo = (rotulo: string): HTMLInputElement => screen.getByLabelText<HTMLInputElement>(rotulo);

async function abrir(): Promise<void> {
  render(
    <ComAcesso policies={[]}>
      <RoteadorDeDados initialEntries={['/solicitacoes/42/editar']}>
        <Routes>
          <Route path="/solicitacoes/:id/editar" element={<EditSolicitacaoPage />} />
        </Routes>
      </RoteadorDeDados>
    </ComAcesso>,
  );
  await screen.findByText('Editar Solicitação #42');
  await waitFor(() => expect(campo('Projeto').value).not.toBe(''));
}

const salvar = async (): Promise<Record<string, unknown>> => {
  fireEvent.click(screen.getByRole('button', { name: /salvar alterações/i }));
  await waitFor(() => expect(updateSolicitacaoMock).toHaveBeenCalled(), { timeout: 5000 });
  return updateSolicitacaoMock.mock.calls[0]![1] as Record<string, unknown>;
};

const erroDoServidor = (vaga: string, motivo: string) => ({
  response: { status: 400, data: { detail: 'Erro de validação.', errors: { [vaga]: [motivo] } } },
});

describe('EditSolicitacaoPage — o campo Combo', { timeout: 20000 }, () => {
  beforeEach(() => {
    getSolicitacaoMock.mockReset().mockResolvedValue(evento(UDT, CATAVENTOS));
    updateSolicitacaoMock.mockReset().mockResolvedValue(evento(UDT, CATAVENTOS));
    lookupProjetosMock
      .mockReset()
      .mockImplementation(async (_q: string, params?: { mesmo_grupo_de?: number }) =>
        params?.mesmo_grupo_de ? (PARCEIROS[params.mesmo_grupo_de] ?? []) : PROJETOS,
      );
    vi.spyOn(message, 'success').mockImplementation(vi.fn());
    vi.spyOn(message, 'warning').mockImplementation(vi.fn());
    vi.spyOn(message, 'error').mockImplementation(vi.fn());
  });

  test('o Combo mostra o parceiro gravado, a ajuda é a descrição acessível e não há 3º projeto', async () => {
    await abrir();
    await waitFor(() => expect(campo('Combo').value).toBe('Cataventos'));
    expect(campo('Combo')).toHaveAccessibleDescription(/Uni Duni Tê com Cataventos ou com Projeto Miudezas/);
    expect(screen.queryByLabelText(/3º projeto/)).toBeNull();
  });

  test('sem parceiro de combo e sem 2º gravado, o campo Combo não aparece', async () => {
    getSolicitacaoMock.mockResolvedValue(evento(LENDO, null));
    await abrir();
    await waitFor(() => expect(lookupProjetosMock).toHaveBeenCalledWith('', { com_compra: true, mesmo_grupo_de: 126 }));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByLabelText('Combo')).toBeNull();
  });

  test('evento antigo com par fora dos combos mostra o 2º gravado e salva sem mexer nos projetos', async () => {
    getSolicitacaoMock.mockResolvedValue(evento(LENDO, MIUDEZAS));
    await abrir();
    await waitFor(() => expect(campo('Combo').value).toBe('Projeto Miudezas e Descobertas'));
    const enviado = await salvar();
    expect(enviado).toMatchObject({ projeto: 126, projeto_2: 125 });
    expect(enviado).not.toHaveProperty('projeto_3');
  });

  test('o erro do servidor em projeto_2 aparece no campo Combo', async () => {
    const motivo = 'Esses projetos não formam um combo.';
    updateSolicitacaoMock.mockReset().mockRejectedValue(erroDoServidor('projeto_2', motivo));
    await abrir();
    await waitFor(() => expect(campo('Combo').value).toBe('Cataventos'));
    fireEvent.click(screen.getByRole('button', { name: /salvar alterações/i }));
    await waitFor(() => expect(campo('Combo')).toHaveAccessibleDescription(new RegExp(motivo)), { timeout: 5000 });
    expect(campo('Combo')).toHaveAttribute('aria-invalid', 'true');
  });

  test('o erro do servidor no Combo sai ao trocar o 1º', async () => {
    const motivo = 'MOTIVO_DO_SERVIDOR';
    updateSolicitacaoMock.mockReset().mockRejectedValue(erroDoServidor('projeto_2', motivo));
    await abrir();
    await waitFor(() => expect(campo('Combo').value).toBe('Cataventos'));
    fireEvent.click(screen.getByRole('button', { name: /salvar alterações/i }));
    await waitFor(() => expect(campo('Combo')).toHaveAttribute('aria-invalid', 'true'), { timeout: 5000 });

    await escolher(campo('Projeto'), 'Projeto Miudezas e Descobertas');
    await waitFor(() => expect(campo('Combo').value).toBe(''));
    expect(campo('Combo')).not.toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByText(motivo)).toBeNull();
  });

  test('apagar o texto do 1º não sobe o 2º para a caixa; escolher o mesmo de novo manda o par', async () => {
    await abrir();
    await waitFor(() => expect(campo('Combo').value).toBe('Cataventos'));
    const doPrimeiro = campo('Projeto');
    for (let vez = 0; vez < 3; vez += 1) {
      doPrimeiro.focus();
      fireEvent.change(doPrimeiro, { target: { value: '' } });
      await waitFor(() => expect(doPrimeiro.value).toBe(''));
      await new Promise((r) => setTimeout(r, 50));
      expect(campo('Combo').value).toBe('Cataventos');
    }
    await escolher(doPrimeiro, 'Uni Duni Tê');
    expect(await salvar()).toMatchObject({ projeto: 123, projeto_2: 124 });
  });

  test('sair do 1º com a caixa vazia tira o 1º: o 2º sobe', async () => {
    await abrir();
    await waitFor(() => expect(campo('Combo').value).toBe('Cataventos'));
    const doPrimeiro = campo('Projeto');
    doPrimeiro.focus();
    fireEvent.change(doPrimeiro, { target: { value: '' } });
    fireEvent.blur(doPrimeiro);
    await waitFor(() => expect(doPrimeiro.value).toBe('Cataventos'));
    expect(await salvar()).toMatchObject({ projeto: 124, projeto_2: null });
  });

  test('apagar o 1º e ir ao Combo com Tab: o 2º sobe e o foco fica no Combo', async () => {
    await abrir();
    await waitFor(() => expect(campo('Combo').value).toBe('Cataventos'));
    const doPrimeiro = campo('Projeto');
    doPrimeiro.focus();
    fireEvent.change(doPrimeiro, { target: { value: '' } });
    await waitFor(() => expect(doPrimeiro.value).toBe(''));
    await userEvent.tab();
    await waitFor(() => expect(doPrimeiro.value).toBe('Cataventos'));
    await new Promise((r) => setTimeout(r, 50));
    expect(document.activeElement).toBe(campo('Combo'));
  });

  test('sem 2º, apagar o 1º e dar Tab leva o foco ao campo seguinte, não ao body', async () => {
    getSolicitacaoMock.mockResolvedValue(evento(UDT, null));
    await abrir();
    await waitFor(() => expect(screen.queryByLabelText('Combo')).not.toBeNull());
    const doPrimeiro = campo('Projeto');
    doPrimeiro.focus();
    fireEvent.change(doPrimeiro, { target: { value: '' } });
    await waitFor(() => expect(doPrimeiro.value).toBe(''));
    await new Promise((r) => setTimeout(r, 50));
    await userEvent.tab();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByLabelText('Combo')).toBeNull();
    expect(document.activeElement).toBe(campo('Tipo de Evento'));
  });
});

/** Abre a lista do campo e clica na opção (a lista do antd fica junto do `<id>_list`). */
async function escolher(caixa: HTMLInputElement, opcao: string): Promise<void> {
  fireEvent.mouseDown(caixa);
  const item = await waitFor(() => within(document.getElementById(`${caixa.id}_list`)!.parentElement!).getByTitle(opcao));
  fireEvent.click(item);
  await waitFor(() => expect(caixa.value).toBe(opcao));
}
