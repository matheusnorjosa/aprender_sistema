/**
 * NewSolicitacaoWizard — apagar o texto do 1º ou do 3º projeto para trocá-lo (VIR-17 E).
 *
 * Com o ComboBox de verdade: trocar um projeto pelo teclado passa por apagar o texto. A caixa vazia não é
 * projeto tirado enquanto a pessoa está nela: só ao sair dela vazia o 1º sobe os de trás e o 3º sai.
 * - Apagar o 1º várias vezes não põe o 2º na caixa em que ela digita nem perde o 2º e o 3º.
 * - Com a vaga do 2º vazia, apagar o 3º não tira o campo do 3º da tela com o foco dentro dele.
 */
import { fireEvent, waitFor, within } from '@testing-library/react';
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

const PROJETOS = [
  { id: 1, label: 'Alfa', fluxo: 'SUPER', responsavel_padrao: true },
  { id: 2, label: 'Beta', fluxo: 'SUPER' },
  { id: 3, label: 'Gama', fluxo: 'SUPER' },
  { id: 4, label: 'Xis', fluxo: 'SUPER' },
];

const campo = (nome: string): HTMLInputElement => document.getElementById(`evento-1_${nome}`) as HTMLInputElement;
const vagas = (): Array<string | null> => ['projeto', 'projeto_2', 'projeto_3'].map((n) => campo(n)?.value ?? null);

/** Abre a lista do campo e clica na opção (a lista do antd fica junto do `<id>_list`). */
async function escolher(nome: string, opcao: string): Promise<void> {
  fireEvent.mouseDown(campo(nome));
  const item = await waitFor(() =>
    within(document.getElementById(`evento-1_${nome}_list`)!.parentElement!).getByTitle(opcao),
  );
  fireEvent.click(item);
  await waitFor(() => expect(campo(nome).value).toBe(opcao));
}

async function apagar(nome: string): Promise<void> {
  campo(nome).focus();
  fireEvent.change(campo(nome), { target: { value: '' } });
  await waitFor(() => expect(campo(nome).value).toBe(''));
  // Dá tempo a qualquer efeito da caixa vazia chegar à tela.
  await new Promise((r) => setTimeout(r, 50));
}

async function trio(): Promise<void> {
  renderNoRoteador(<NewSolicitacaoWizard />);
  await waitFor(() => expect(campo('projeto')).toBeTruthy());
  await escolher('projeto', 'Alfa');
  await waitFor(() => expect(campo('projeto_2')).toBeTruthy());
  await escolher('projeto_2', 'Beta');
  await waitFor(() => expect(campo('projeto_3')).toBeTruthy());
  await escolher('projeto_3', 'Gama');
}

describe('NewSolicitacaoWizard — apagar o 1º ou o 3º para trocá-lo', { timeout: 20000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Como o servidor: `mesmo_grupo_de` tira da lista os ids mandados.
    lookupProjetosMock.mockImplementation(async (_q: string, params?: { mesmo_grupo_de?: string }) => {
      const fora = (params?.mesmo_grupo_de ?? '').split(',').filter(Boolean).map(Number);
      return PROJETOS.filter((p) => !fora.includes(p.id));
    });
  });

  test('apagar o texto do 1º não sobe os de trás para a caixa; escolher o mesmo de novo não perde nada', async () => {
    await trio();
    for (let vez = 0; vez < 3; vez += 1) {
      await apagar('projeto');
      expect(vagas()).toEqual(['', 'Beta', 'Gama']);
    }
    await escolher('projeto', 'Alfa');
    expect(vagas()).toEqual(['Alfa', 'Beta', 'Gama']);
  });

  test('sair do 1º com a caixa vazia tira o 1º: os de trás sobem', async () => {
    await trio();
    await apagar('projeto');
    fireEvent.blur(campo('projeto'));
    await waitFor(() => expect(vagas()).toEqual(['Beta', 'Gama', '']));
  });

  test('com o 2º vazio, apagar o 3º mantém o campo do 3º na tela e com o foco', async () => {
    await trio();
    await apagar('projeto_2');
    fireEvent.blur(campo('projeto_2'));
    await waitFor(() => expect(vagas()).toEqual(['Alfa', '', 'Gama']));

    await apagar('projeto_3');
    expect(campo('projeto_3')).toBeTruthy();
    expect(document.activeElement).toBe(campo('projeto_3'));

    await escolher('projeto_3', 'Xis');
    expect(vagas()).toEqual(['Alfa', '', 'Xis']);
  });
});
