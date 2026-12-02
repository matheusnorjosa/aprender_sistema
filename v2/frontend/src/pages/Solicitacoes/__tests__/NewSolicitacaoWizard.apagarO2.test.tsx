/**
 * NewSolicitacaoWizard — trocar o 2º projeto pelo teclado mantém o 3º (VIR-17 E).
 *
 * Com o ComboBox de verdade: a caixa mostra o rótulo do projeto escolhido, então trocar o 2º pelo
 * teclado passa por apagar o texto, e o ComboBox avisa `null` a cada caixa vazia. Esvaziar o 2º deixa a
 * vaga vazia (o 3º não sobe para a caixa em que a pessoa digita); escolher outro 2º termina em (A, X, C).
 * As vagas só se juntam no envio (`buildSolicitacaoPayload`).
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

/** Abre a lista do campo e clica na opção (a lista do antd fica junto do `<id>_list`). */
async function escolher(nome: string, opcao: string): Promise<void> {
  fireEvent.mouseDown(campo(nome));
  const item = await waitFor(() =>
    within(document.getElementById(`evento-1_${nome}_list`)!.parentElement!).getByTitle(opcao),
  );
  fireEvent.click(item);
  await waitFor(() => expect(campo(nome).value).toBe(opcao));
}

describe('NewSolicitacaoWizard — apagar o 2º para trocá-lo', { timeout: 20000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Como o servidor: `mesmo_grupo_de` tira da lista os ids mandados.
    lookupProjetosMock.mockImplementation(async (_q: string, params?: { mesmo_grupo_de?: string }) => {
      const fora = (params?.mesmo_grupo_de ?? '').split(',').filter(Boolean).map(Number);
      return PROJETOS.filter((p) => !fora.includes(p.id));
    });
  });

  test('apagar o texto do 2º não sobe o 3º; escolher outro 2º mantém o 3º', async () => {
    renderNoRoteador(<NewSolicitacaoWizard />);
    await waitFor(() => expect(campo('projeto')).toBeTruthy());
    await escolher('projeto', 'Alfa');
    await waitFor(() => expect(campo('projeto_2')).toBeTruthy());
    await escolher('projeto_2', 'Beta');
    await waitFor(() => expect(campo('projeto_3')).toBeTruthy());
    await escolher('projeto_3', 'Gama');

    fireEvent.focus(campo('projeto_2'));
    fireEvent.change(campo('projeto_2'), { target: { value: '' } });
    await waitFor(() => expect(campo('projeto_2').value).toBe(''));
    expect(campo('projeto_3').value).toBe('Gama');

    await escolher('projeto_2', 'Xis');
    expect([campo('projeto').value, campo('projeto_2').value, campo('projeto_3').value]).toEqual([
      'Alfa',
      'Xis',
      'Gama',
    ]);
  });
});
