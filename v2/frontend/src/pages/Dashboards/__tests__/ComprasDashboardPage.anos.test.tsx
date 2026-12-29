/**
 * /dashboards/compras: o filtro "Ano de Uso" oferece de 2026 a 2036 (pedido de 21/12/2026), do mais novo ao mais
 * antigo como sempre. Antes eram os 6 anos até o de hoje.
 */
import { describe, expect, test, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';

import { ComAcesso } from '../../../test/comAcesso';
import { DE_2026_A_2036, anosDoMenu } from '../../../test/anosDoMenu';

vi.mock('../../../api/datModule', () => ({
  getComprasDashboard: vi.fn().mockResolvedValue({
    kpis: {
      municipios_atendidos: 0,
      total_municipios_referencia: 0,
      cobertura_percentual: 0,
      total_itens: 0,
      total_entregue: 0,
      total_disponivel: 0,
      produtos_diferentes: 0,
      colecoes_diferentes: 0,
    },
    por_colecao: [],
    top_produtos: [],
    top_municipios: [],
    top_frequencia: [],
    por_ano: [],
    por_tipo_compra: [],
  }),
  getComprasPendencias: vi.fn().mockResolvedValue({
    total_com_compra: 0,
    total_com_evento: 0,
    total_pendentes: 0,
    percentual_pendentes: 0,
    pendentes: [],
  }),
  getProdutosOptions: vi.fn().mockResolvedValue([]),
  getProjetosOptions: vi.fn().mockResolvedValue([]),
}));

import ComprasDashboardPage from '../ComprasDashboardPage';

describe('ComprasDashboardPage: anos do filtro', () => {
  beforeEach(() => vi.clearAllMocks());

  test(
    '"Ano de Uso" oferece 2036 a 2026, do mais novo ao mais antigo',
    async () => {
      const user = userEvent.setup();
      render(
        <MemoryRouter>
          <ComAcesso policies={['view_compras_dashboard', 'view_compras_pendencias']}>
            <ComprasDashboardPage />
          </ComAcesso>
        </MemoryRouter>,
      );
      await screen.findByText('Municípios pendentes de agendamento', {}, { timeout: 15000 });
      const caixa = screen
        .getByText('Ano de Uso', { selector: '.ant-select-selection-placeholder' })
        .closest('.ant-select')!
        .querySelector<HTMLElement>('input')!;

      expect(await anosDoMenu(user, caixa)).toEqual([...DE_2026_A_2036].reverse());
    },
    25000,
  );
});
