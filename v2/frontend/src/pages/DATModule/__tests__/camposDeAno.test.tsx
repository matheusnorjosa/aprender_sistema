/**
 * Campos "Ano" do módulo DAT (pedido de 21/12/2026, ajuste de Matheus: "pode continuar 2100, mas exibe até 2036").
 * Eram campos de número de 2020 a 2100. Agora o menu sugere 2026 a 2036 e a pessoa ainda digita outro ano de 2020 a
 * 2100. Nos filtros "Ano" (Registros e Formações) só um ano de 2020 a 2100 completo é aplicado.
 * Dados de teste, sem pessoa real.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import type { ComponentType } from 'react';

import { DE_2026_A_2036, anosDoMenu } from '../../../test/anosDoMenu';
import { listDATRegistros, listPlanoFormacoes } from '../../../api/datModule';

const { vazio, registroAntigo } = vi.hoisted(() => ({
  vazio: { results: [], count: 0, next: null, previous: null },
  registroAntigo: {
    id: 5, municipio: 20, municipio_nome: 'Municipio Teste', municipio_uf: 'CE',
    projeto_geral: 3, projeto_geral_nome: 'PROJETO GERAL', projeto: 10, projeto_nome: 'PROJETO TESTE',
    ano: 2025, aluno_qtde: 10, professor_qtde: 2,
  },
}));

vi.mock('../../../api/datModule', () => ({
  // Registros
  listDATRegistros: vi.fn().mockResolvedValue({ results: [registroAntigo], count: 1, next: null, previous: null }),
  createDATRegistro: vi.fn().mockResolvedValue({}),
  updateDATRegistro: vi.fn().mockResolvedValue({}),
  deleteDATRegistro: vi.fn().mockResolvedValue({}),
  exportDATRegistros: vi.fn(),
  // Cadastros
  listCadastros: vi.fn().mockResolvedValue(vazio),
  getCadastro: vi.fn().mockResolvedValue({}),
  createCadastro: vi.fn().mockResolvedValue({}),
  updateCadastro: vi.fn().mockResolvedValue({}),
  deleteCadastro: vi.fn().mockResolvedValue({}),
  updateCadastroEtapa: vi.fn(),
  getCadastrosStats: vi.fn().mockResolvedValue({}),
  // Ações
  listAcoes: vi.fn().mockResolvedValue(vazio),
  getAcao: vi.fn().mockResolvedValue({}),
  createAcao: vi.fn().mockResolvedValue({}),
  updateAcao: vi.fn().mockResolvedValue({}),
  deleteAcao: vi.fn().mockResolvedValue({}),
  getAcoesStats: vi.fn().mockResolvedValue({}),
  // Formações (plano)
  listPlanoFormacoes: vi.fn().mockResolvedValue(vazio),
  createPlanoFormacoes: vi.fn().mockResolvedValue({}),
  updatePlanoFormacoes: vi.fn().mockResolvedValue({}),
  deletePlanoFormacoes: vi.fn().mockResolvedValue({}),
  getPlanoFormacoesStats: vi.fn().mockResolvedValue({}),
  updateFormacaoInline: vi.fn().mockResolvedValue({}),
  // Opções
  getProjetosGeraisOptions: vi.fn().mockResolvedValue([]),
  getMunicipiosOptions: vi.fn().mockResolvedValue([]),
  getProjetosOptions: vi.fn().mockResolvedValue([]),
  getCoordenadoresOptions: vi.fn().mockResolvedValue([]),
}));

vi.mock('../../../api/availability', () => ({
  getMe: vi.fn().mockResolvedValue({ is_superuser: true, is_superintendencia: true, setores: [], funcoes: [] }),
}));

import DATRegistrosPage from '../DATRegistrosPage';
import CadastrosPage from '../CadastrosPage';
import AcoesPage from '../AcoesPage';
import PlanoFormacoesPage from '../PlanoFormacoesPage';

vi.setConfig({ testTimeout: 60_000 });

const ANO_DE_HOJE = String(new Date().getFullYear());

const FORMULARIOS: Array<[string, ComponentType, RegExp]> = [
  ['Registros', DATRegistrosPage, /novo registro/i],
  ['Cadastros', CadastrosPage, /novo cadastro/i],
  ['Ações', AcoesPage, /nova ação/i],
  ['Formações (plano)', PlanoFormacoesPage, /novo plano/i],
];

function montar(Pagina: ComponentType): void {
  render(
    <MemoryRouter>
      <Pagina />
    </MemoryRouter>,
  );
}

beforeEach(() => vi.clearAllMocks());

describe('formulários: "Ano" sugere 2026 a 2036 e aceita digitar de 2020 a 2100', () => {
  test.each(FORMULARIOS)('%s: o modal novo abre no ano de hoje, com o menu de 2026 a 2036', async (_nome, Pagina, botao) => {
    const user = userEvent.setup();
    montar(Pagina);
    await user.click(await screen.findByRole('button', { name: botao }, { timeout: 15000 }));
    const dialogo = await screen.findByRole('dialog', {}, { timeout: 10000 });
    const campo = within(dialogo).getByRole('combobox', { name: 'Ano' });

    expect(campo).toHaveValue(ANO_DE_HOJE);
    expect(await anosDoMenu(user, campo)).toEqual(DE_2026_A_2036);
  });

  test.each(FORMULARIOS)('%s: dá para digitar um ano fora da lista (2050)', async (_nome, Pagina, botao) => {
    const user = userEvent.setup();
    montar(Pagina);
    await user.click(await screen.findByRole('button', { name: botao }, { timeout: 15000 }));
    const campo = within(await screen.findByRole('dialog', {}, { timeout: 10000 })).getByRole('combobox', { name: 'Ano' });

    await user.clear(campo);
    await user.type(campo, '2050');

    expect(campo).toHaveValue('2050');
  });

  test.each(FORMULARIOS)('%s: 2101 e 2019 são recusados e vazio pede o ano', async (_nome, Pagina, botao) => {
    const user = userEvent.setup();
    montar(Pagina);
    await user.click(await screen.findByRole('button', { name: botao }, { timeout: 15000 }));
    const dialogo = await screen.findByRole('dialog', {}, { timeout: 10000 });
    const campo = within(dialogo).getByRole('combobox', { name: 'Ano' });
    const salvar = within(dialogo).getByRole('button', { name: /salvar|criar|^ok$/i });

    await user.clear(campo);
    await user.type(campo, '2101');
    await user.click(salvar);
    expect(await within(dialogo).findByText('Informe um ano de 2020 a 2100')).toBeInTheDocument();

    await user.clear(campo);
    await user.type(campo, '2019');
    await user.click(salvar);
    expect(await within(dialogo).findByText('Informe um ano de 2020 a 2100')).toBeInTheDocument();

    await user.clear(campo);
    await user.click(salvar);
    expect(await within(dialogo).findByText('Informe o ano')).toBeInTheDocument();
  });
});

describe('Registros: editar o registro de 2025', () => {
  test('o ano antigo aparece no campo e continua no menu', async () => {
    const user = userEvent.setup();
    montar(DATRegistrosPage);
    fireEvent.click(await screen.findByRole('button', { name: /^Editar: / }, { timeout: 15000 }));
    const dialogo = await screen.findByRole('dialog', {}, { timeout: 10000 });
    const campo = within(dialogo).getByRole('combobox', { name: 'Ano' });

    expect(campo).toHaveValue('2025');
    expect(await anosDoMenu(user, campo)).toEqual(['2025', ...DE_2026_A_2036]);
  });
});

/** O campo "Ano" do filtro: fica na coluna do rótulo "Ano", dentro da barra de filtros. */
function campoDoFiltro(): HTMLElement {
  const barra = screen.getByRole('navigation', { name: 'Filtros de busca' });
  return within(barra)
    .getByText('Ano', { selector: 'span.ant-typography' })
    .closest<HTMLElement>('.ant-col')!
    .querySelector<HTMLElement>('input[role="combobox"]')!;
}

const anosPedidos = (lista: typeof listDATRegistros | typeof listPlanoFormacoes): unknown[] =>
  vi.mocked(lista).mock.calls.map(([parametros]) => (parametros as Record<string, unknown>)['ano']);

describe.each([
  ['Registros', DATRegistrosPage, listDATRegistros, /Filtrar/],
  ['Formações (plano)', PlanoFormacoesPage, listPlanoFormacoes, /Filtrar/],
] as const)('filtro "Ano" de %s: sugere 2026 a 2036 e aplica só ano de 2020 a 2100', (_nome, Pagina, lista, botao) => {
  test('o menu oferece de 2026 a 2036', async () => {
    const user = userEvent.setup();
    montar(Pagina);
    await screen.findByRole('navigation', { name: 'Filtros de busca' }, { timeout: 15000 });

    expect(await anosDoMenu(user, campoDoFiltro())).toEqual(DE_2026_A_2036);
  });

  test('digitar 2050 e filtrar pede o ano 2050 ao servidor', async () => {
    const user = userEvent.setup();
    montar(Pagina);
    await screen.findByRole('navigation', { name: 'Filtros de busca' }, { timeout: 15000 });

    await user.type(campoDoFiltro(), '2050');
    await user.click(within(screen.getByRole('navigation', { name: 'Filtros de busca' })).getByRole('button', { name: botao }));

    await waitFor(() => expect(anosPedidos(lista)).toContain(2050));
  });

  test('2101, 2019 e um ano pela metade ("20") nunca viram pedido', async () => {
    const user = userEvent.setup();
    montar(Pagina);
    await screen.findByRole('navigation', { name: 'Filtros de busca' }, { timeout: 15000 });

    for (const texto of ['20', '2019', '2101']) {
      await user.clear(campoDoFiltro());
      await user.type(campoDoFiltro(), texto);
      await user.click(within(screen.getByRole('navigation', { name: 'Filtros de busca' })).getByRole('button', { name: botao }));
    }

    await waitFor(() => expect(vi.mocked(lista).mock.calls.length).toBeGreaterThan(1));
    expect(anosPedidos(lista).filter((ano) => ano !== undefined)).toEqual([]);
  });
});
