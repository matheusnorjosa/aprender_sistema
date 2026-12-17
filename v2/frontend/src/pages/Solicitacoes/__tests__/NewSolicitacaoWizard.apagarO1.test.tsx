/**
 * NewSolicitacaoWizard — apagar o texto do campo Projeto para trocá-lo (VIR-17 E; desde 14/12/2026 o combo é
 * uma opção do próprio campo).
 *
 * Com o ComboBox de verdade: trocar o projeto pelo teclado passa por apagar o texto.
 * - Com um combo escolhido, a caixa vazia não é projeto tirado enquanto a pessoa está nela: só ao sair dela
 *   vazia os dois saem.
 * - Escolher um projeto sozinho tira o 2º.
 * - Sair do campo vazio com Tab leva o foco ao campo seguinte, não ao body.
 */
import { fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { renderNoRoteador } from '../../../test/comRoteador';

const { lookupProjetosMock, lookupMunicipiosMock } = vi.hoisted(() => ({
  lookupProjetosMock: vi.fn(),
  lookupMunicipiosMock: vi.fn(),
}));

vi.mock('../../../api/solicitacoes', () => ({ createSolicitacoesEmLote: vi.fn() }));
vi.mock('../../../api/availability', () => ({
  getMe: vi.fn().mockResolvedValue({ id: 1, name: 'Ana', username: 'ana', is_superuser: false }),
  checkAvailabilityMany: vi.fn().mockResolvedValue({ ok: true, results: [] }),
}));
vi.mock('../../../api/lookup', () => ({
  lookupMunicipiosWithFilters: lookupMunicipiosMock,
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
const COMBO = { id: '1+2', label: 'Uni Duni Tê + Cataventos', kind: 'combo', projetos: [UDT, CATAVENTOS] };

const campo = (nome: string): HTMLInputElement | null => document.getElementById(`evento-1_${nome}`) as HTMLInputElement | null;
/** Os projetos da última consulta de municípios: o que a tela tem escolhido. */
const projetosNaTela = (): unknown[] => {
  const params = lookupMunicipiosMock.mock.calls.at(-1)?.[0] as { projeto_id?: number; projeto_2_id?: number };
  return [params.projeto_id, params.projeto_2_id];
};

/** Abre a lista do campo e clica na opção (a lista do antd fica junto do `<id>_list`). */
async function escolher(opcao: string): Promise<void> {
  fireEvent.mouseDown(campo('projeto')!);
  const item = await waitFor(() =>
    within(document.getElementById('evento-1_projeto_list')!.parentElement!).getByTitle(opcao),
  );
  fireEvent.click(item);
  await waitFor(() => expect(campo('projeto')!.value).toBe(opcao));
}

async function apagar(): Promise<void> {
  campo('projeto')!.focus();
  fireEvent.change(campo('projeto')!, { target: { value: '' } });
  await waitFor(() => expect(campo('projeto')!.value).toBe(''));
  // Dá tempo a qualquer efeito da caixa vazia chegar à tela.
  await new Promise((r) => setTimeout(r, 50));
}

async function comCombo(): Promise<void> {
  renderNoRoteador(<NewSolicitacaoWizard />);
  await waitFor(() => expect(campo('projeto')).toBeTruthy());
  await escolher(COMBO.label);
  await waitFor(() => expect(projetosNaTela()).toEqual([1, 2]));
}

describe('NewSolicitacaoWizard — apagar o projeto para trocá-lo', { timeout: 20000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Como o servidor: cada consulta traz objetos novos.
    lookupProjetosMock.mockImplementation(async () => structuredClone([COMBO, UDT, CATAVENTOS, LENDO]));
    lookupMunicipiosMock.mockResolvedValue([]);
  });

  test('apagar o texto do combo não tira nada; escolher o mesmo de novo mantém os dois', async () => {
    await comCombo();
    for (let vez = 0; vez < 3; vez += 1) {
      await apagar();
      expect(projetosNaTela()).toEqual([1, 2]);
    }
    await escolher(COMBO.label);
    expect(projetosNaTela()).toEqual([1, 2]);
  });

  test('sair com a caixa vazia tira o combo inteiro', async () => {
    await comCombo();
    await apagar();
    fireEvent.blur(campo('projeto')!);
    await waitFor(() => expect(campo('municipio')).toBeDisabled());
    expect(campo('projeto')!.value).toBe('');
  });

  test('do combo para um projeto sozinho tira o 2º', async () => {
    await comCombo();
    await escolher(LENDO.label);
    await waitFor(() => expect(projetosNaTela()).toEqual([3, undefined]));
  });

  test('apagar o combo e dar Tab leva o foco ao campo seguinte, não ao body', async () => {
    await comCombo();
    await apagar();
    await userEvent.tab();
    await new Promise((r) => setTimeout(r, 50));
    // O Tipo de Evento vem antes do Projeto (17/12/2026): depois do projeto vem o Nº da formação.
    expect(document.activeElement).toBe(campo('encontro'));
  });
});
