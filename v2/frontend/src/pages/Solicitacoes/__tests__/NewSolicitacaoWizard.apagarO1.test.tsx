/**
 * NewSolicitacaoWizard — apagar o texto do 1º projeto para trocá-lo (VIR-17 E e F).
 *
 * Com o ComboBox de verdade: trocar um projeto pelo teclado passa por apagar o texto. A caixa vazia não é
 * projeto tirado enquanto a pessoa está nela: só ao sair dela vazia o 1º sai e o parceiro do combo sobe.
 * - Apagar o 1º várias vezes não põe o 2º na caixa em que ela digita nem perde o 2º.
 * - O campo Combo só existe quando o 1º tem parceiro (o `mesmo_grupo_de` devolve algo), e não há 3º campo.
 * - Sair do 1º vazio com Tab não tira da tela o campo para onde o foco vai: o foco não cai no body.
 */
import { fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { renderNoRoteador } from '../../../test/comRoteador';

const { lookupProjetosMock } = vi.hoisted(() => ({ lookupProjetosMock: vi.fn() }));

vi.mock('../../../api/solicitacoes', () => ({ createSolicitacoesEmLote: vi.fn() }));
vi.mock('../../../api/availability', () => ({
  getMe: vi.fn().mockResolvedValue({ id: 1, name: 'Ana', username: 'ana', is_superuser: false }),
  checkAvailabilityMany: vi.fn().mockResolvedValue({ ok: true, results: [] }),
}));
vi.mock('../../../api/lookup', () => ({
  lookupMunicipiosWithFilters: vi.fn().mockResolvedValue([]),
  lookupProjetos: lookupProjetosMock,
  lookupTiposEvento: vi.fn().mockResolvedValue([]),
  lookupUsuarios: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../../components/DateTimeRange', () => ({ default: () => null }));
vi.mock('../../../components/FormadoresPicker', () => ({ default: () => null }));
vi.mock('../../../components/CoordenadoresPicker', () => ({ default: () => null }));

import NewSolicitacaoWizard from '../NewSolicitacaoWizard';

const UDT = { id: 1, label: 'Uni Duni Tê', fluxo: 'SUPER', responsavel_padrao: true };
const CATAVENTOS = { id: 2, label: 'Cataventos', fluxo: 'SUPER' };
const LENDO = { id: 3, label: 'Lendo e Escrevendo', fluxo: 'SUPER' };
// Como o servidor: `mesmo_grupo_de` devolve só o parceiro do combo.
const PARCEIROS: Record<number, unknown[]> = { 1: [CATAVENTOS], 2: [UDT] };

const campo = (nome: string): HTMLInputElement | null => document.getElementById(`evento-1_${nome}`) as HTMLInputElement | null;
const vagas = (): Array<string | null> => ['projeto', 'projeto_2'].map((n) => campo(n)?.value ?? null);

/** Abre a lista do campo e clica na opção (a lista do antd fica junto do `<id>_list`). */
async function escolher(nome: string, opcao: string): Promise<void> {
  fireEvent.mouseDown(campo(nome)!);
  const item = await waitFor(() =>
    within(document.getElementById(`evento-1_${nome}_list`)!.parentElement!).getByTitle(opcao),
  );
  fireEvent.click(item);
  await waitFor(() => expect(campo(nome)!.value).toBe(opcao));
}

async function apagar(nome: string): Promise<void> {
  campo(nome)!.focus();
  fireEvent.change(campo(nome)!, { target: { value: '' } });
  await waitFor(() => expect(campo(nome)!.value).toBe(''));
  // Dá tempo a qualquer efeito da caixa vazia chegar à tela.
  await new Promise((r) => setTimeout(r, 50));
}

async function combo(): Promise<void> {
  renderNoRoteador(<NewSolicitacaoWizard />);
  await waitFor(() => expect(campo('projeto')).toBeTruthy());
  await escolher('projeto', 'Uni Duni Tê');
  await waitFor(() => expect(campo('projeto_2')).toBeTruthy());
  await escolher('projeto_2', 'Cataventos');
}

describe('NewSolicitacaoWizard — apagar o 1º para trocá-lo', { timeout: 20000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    lookupProjetosMock.mockImplementation(async (_q: string, params?: { mesmo_grupo_de?: number }) =>
      params?.mesmo_grupo_de ? (PARCEIROS[params.mesmo_grupo_de] ?? []) : [UDT, CATAVENTOS, LENDO],
    );
  });

  test('apagar o texto do 1º não sobe o 2º para a caixa; escolher o mesmo de novo não perde nada', async () => {
    await combo();
    for (let vez = 0; vez < 3; vez += 1) {
      await apagar('projeto');
      expect(vagas()).toEqual(['', 'Cataventos']);
    }
    await escolher('projeto', 'Uni Duni Tê');
    expect(vagas()).toEqual(['Uni Duni Tê', 'Cataventos']);
  });

  test('sair do 1º com a caixa vazia tira o 1º: o 2º sobe', async () => {
    await combo();
    await apagar('projeto');
    fireEvent.blur(campo('projeto')!);
    await waitFor(() => expect(vagas()).toEqual(['Cataventos', '']));
    expect(campo('projeto_3')).toBeNull();
  });

  test('trocar o 1º por um projeto sem combo tira o campo Combo', async () => {
    await combo();
    await escolher('projeto', 'Lendo e Escrevendo');
    await waitFor(() => expect(vagas()).toEqual(['Lendo e Escrevendo', null]));
  });

  test('apagar o 1º e ir ao Combo com Tab: o 2º sobe e o foco fica no Combo', async () => {
    await combo();
    await apagar('projeto');
    await userEvent.tab();
    await waitFor(() => expect(vagas()).toEqual(['Cataventos', '']));
    await new Promise((r) => setTimeout(r, 50));
    expect(document.activeElement).toBe(campo('projeto_2'));
  });

  test('sem 2º, apagar o 1º e dar Tab leva o foco ao campo seguinte, não ao body', async () => {
    renderNoRoteador(<NewSolicitacaoWizard />);
    await waitFor(() => expect(campo('projeto')).toBeTruthy());
    await escolher('projeto', 'Uni Duni Tê');
    await waitFor(() => expect(campo('projeto_2')).toBeTruthy());
    await apagar('projeto');
    await userEvent.tab();
    await new Promise((r) => setTimeout(r, 50));
    expect(campo('projeto_2')).toBeNull();
    expect(document.activeElement).toBe(campo('tipoEvento'));
  });
});
