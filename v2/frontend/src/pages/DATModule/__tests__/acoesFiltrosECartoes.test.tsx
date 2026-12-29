/**
 * Gestão de Ações: o filtro de status é por etapa (o servidor ignorava `status_geral` e devolvia a
 * lista inteira), os cartões mostram os números do servidor, a UF vem das opções de município quando
 * a lista não a manda, e "Cancelado" é o status que o servidor aceita (não "N/A").
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { MemoryRouter } from 'react-router';

vi.mock('../../../api/datModule', () => ({
  // Como o DATAcaoListSerializer manda: sem municipio_uf e sem as datas das etapas.
  listAcoes: vi.fn().mockResolvedValue({
    results: [{
      id: 7, municipio: 1, municipio_nome: 'Fortaleza', projeto: 2, projeto_nome: 'Sub X', projeto_geral_nome: 'Coleção X',
      coordenador: null, coordenador_nome: null,
      status_carta: 'concluido', status_contato: 'pendente', status_reuniao: 'cancelado', status_entrega: 'pendente',
    }],
    count: 1, next: null, previous: null,
  }),
  getAcao: vi.fn(),
  createAcao: vi.fn(),
  updateAcao: vi.fn(),
  deleteAcao: vi.fn(),
  getAcoesStats: vi.fn().mockResolvedValue({
    total: 9,
    por_etapa: { carta: { concluido: 5, pendente: 4 }, contato: {}, reuniao: { concluido: 3 }, entrega: { pendente: 9 } },
  }),
  getMunicipiosOptions: vi.fn().mockResolvedValue([{ id: 1, nome: 'Fortaleza', uf: 'CE' }]),
  getProjetosOptions: vi.fn().mockResolvedValue([]),
  getCoordenadoresOptions: vi.fn().mockResolvedValue([]),
}));

import AcoesPage from '../AcoesPage';
import { getAcoesStats, listAcoes } from '../../../api/datModule';

function cartao(titulo: string): HTMLElement {
  const el = screen.getByText(titulo).closest<HTMLElement>('.ant-statistic');
  if (!el) throw new Error(`cartão "${titulo}" não encontrado`);
  return el;
}

describe('Gestão de Ações: filtros por etapa e cartões', { timeout: 30000 }, () => {
  beforeEach(() => vi.clearAllMocks());

  test('a UF das opções entra na linha; sem data, nenhum "-"; contagem no singular', async () => {
    render(<MemoryRouter><AcoesPage /></MemoryRouter>);
    const linha = (await screen.findByText('Fortaleza - CE', {}, { timeout: 15000 })).closest('tr')!;
    expect(within(linha).queryByText('-')).not.toBeInTheDocument();
    expect(screen.getByText('1 ação')).toBeInTheDocument();
    expect(screen.getByText('Mostrando 1 a 1 de 1 ação')).toBeInTheDocument();
  });

  test('os cartões mostram as etapas concluídas que o servidor conta', async () => {
    render(<MemoryRouter><AcoesPage /></MemoryRouter>);
    await screen.findByText('Cartas Enviadas', {}, { timeout: 15000 });
    expect(cartao('Cartas Enviadas')).toHaveTextContent(/5$/);
    expect(cartao('Reuniões Realizadas')).toHaveTextContent(/3$/);
    expect(cartao('Entregas Concluídas')).toHaveTextContent(/0$/);
  });

  test.each([
    ['Status da carta', 'status_carta'],
    ['Status do contato', 'status_contato'],
    ['Status da reunião', 'status_reuniao'],
    ['Status da entrega', 'status_entrega'],
  ])('%s manda %s à lista e às estatísticas', async (rotulo, campo) => {
    render(<MemoryRouter><AcoesPage /></MemoryRouter>);
    fireEvent.mouseDown(await screen.findByRole('combobox', { name: rotulo }, { timeout: 15000 }));
    // A opção errada ("N/A", valor "na") o servidor recusava.
    expect(screen.queryByTitle('N/A')).not.toBeInTheDocument();
    fireEvent.click(await screen.findByTitle('Cancelado'));

    await waitFor(() => expect(listAcoes).toHaveBeenLastCalledWith(expect.objectContaining({ [campo]: 'cancelado' })));
    expect(getAcoesStats).toHaveBeenLastCalledWith(expect.objectContaining({ [campo]: 'cancelado' }));
    expect(vi.mocked(listAcoes).mock.lastCall![0]).not.toHaveProperty('status_geral');
  });
});
