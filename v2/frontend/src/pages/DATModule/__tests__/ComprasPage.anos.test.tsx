/**
 * Compras: as caixas de ano mostram só 2026 a 2036 (pedido de 21/12/2026), no filtro "Ano Uso" e no campo "Ano de
 * Uso" do formulário. Antes eram só o ano de hoje, o anterior e o seguinte. A compra de um ano antigo (2025) continua
 * aparecendo e sendo gravada como está ao editar.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { MemoryRouter } from 'react-router';

import { ComAcesso } from '../../../test/comAcesso';
import { DE_2026_A_2036, anosDoMenu } from '../../../test/anosDoMenu';
import { updateCompra } from '../../../api/datModule';

const { antiga } = vi.hoisted(() => ({
  antiga: {
    id: 1, projeto: 10, projeto_nome: 'NOVO LENDO 1', projeto_geral_nome: 'NOVO LENDO',
    produto: 100, produto_nome: 'Livro do Aluno', codigo_produto: 'LA1', descricao_produto: '',
    municipio: 20, municipio_nome: 'Fortaleza', municipio_uf: 'CE',
    quantidade: 100, quantidade_utilizada: 40, valor_unitario: '5.00', data_compra: '2025-03-01',
    ano_uso: 2025, tipo_compra: 'primeira', tipo: null, status_uso: 'em_uso', ativo: true,
    observacoes: '',
  },
}));

vi.mock('../../../api/datModule', () => ({
  listCompras: vi.fn().mockResolvedValue({ results: [antiga], count: 1, next: null, previous: null }),
  createCompra: vi.fn().mockResolvedValue({}),
  updateCompra: vi.fn().mockResolvedValue({}),
  deleteCompra: vi.fn(),
  getMunicipiosOptions: vi.fn().mockResolvedValue([]),
  getProjetosOptions: vi.fn().mockResolvedValue([]),
  getProdutosOptions: vi.fn().mockResolvedValue([]),
}));

import ComprasPage from '../ComprasPage';

// Tela pesada (AntD + filtros + tabela + modal): na CI passa dos 5 s padrão.
vi.setConfig({ testTimeout: 60_000 });

const DAT = ['view_compras_stats', 'access_controle_section', 'run_daily_operations', 'execute_restricted_operations'];

function renderPagina(): void {
  render(
    <MemoryRouter>
      <ComAcesso policies={DAT}>
        <ComprasPage />
      </ComAcesso>
    </MemoryRouter>,
  );
}

beforeEach(() => vi.clearAllMocks());

describe('Compras: anos de 2026 a 2036', () => {
  test('o filtro "Ano Uso" oferece de 2026 a 2036 (e não mais só o ano de hoje ±1)', async () => {
    const user = userEvent.setup();
    renderPagina();

    const filtro = await screen.findByLabelText('Ano Uso', {}, { timeout: 15000 });

    expect(await anosDoMenu(user, filtro)).toEqual(DE_2026_A_2036);
  });

  test('"Nova Compra": o campo "Ano de Uso" oferece de 2026 a 2036', async () => {
    const user = userEvent.setup();
    renderPagina();
    await user.click(await screen.findByRole('button', { name: /Nova Compra/ }, { timeout: 15000 }));
    const dialogo = await screen.findByRole('dialog');

    expect(await anosDoMenu(user, within(dialogo).getByLabelText('Ano de Uso'))).toEqual(DE_2026_A_2036);
  });

  test('editar a compra de 2025: o ano aparece, entra no menu e é gravado como está', async () => {
    const user = userEvent.setup();
    renderPagina();
    fireEvent.click(await screen.findByRole('button', { name: 'Editar: Livro do Aluno · Fortaleza - CE' }, { timeout: 15000 }));
    const dialogo = await screen.findByRole('dialog');
    const campo = within(dialogo).getByLabelText('Ano de Uso');

    expect(campo.closest('.ant-select')!.querySelector('.ant-select-selection-item')).toHaveTextContent('2025');
    expect(await anosDoMenu(user, campo)).toEqual(['2025', ...DE_2026_A_2036]);

    await user.keyboard('{Escape}');
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(updateCompra).toHaveBeenCalledTimes(1));
    expect(updateCompra).toHaveBeenCalledWith(1, expect.objectContaining({ ano_uso: 2025 }));
  });
});
