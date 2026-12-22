/**
 * Gestão de Coordenadores com mais de uma página (a lista vem de 15 em 15): os cartões têm a mesma
 * paginação da lista e "Por Área" mostra todos. As ações do cartão e o cartão de "Por Área" abrem
 * pelo teclado, e quem não tem foto aparece com as iniciais.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { MemoryRouter } from 'react-router';

const { TODOS } = vi.hoisted(() => ({
  TODOS: Array.from({ length: 17 }, (_, i) => ({
    id: i + 1, nome: `Pessoa ${String(i + 1).padStart(2, '0')}`, email: '', telefone: '', area: 'DAT', cargo: '',
    ativo: true, foto_url: '', total_municipios: 1, total_projetos: i === 0 ? 1 : 3,
  })),
}));

vi.mock('../../../api/datModule', () => ({
  listCoordenadoresDAT: vi.fn(({ page = 1, page_size = 15 }: { page?: number; page_size?: number }) =>
    Promise.resolve({
      results: TODOS.slice((page - 1) * page_size, page * page_size), count: TODOS.length, next: null, previous: null,
    }),
  ),
  getCoordenadorDAT: vi.fn().mockResolvedValue(TODOS[0]),
  createCoordenadorDAT: vi.fn(),
  updateCoordenadorDAT: vi.fn(),
  deleteCoordenadorDAT: vi.fn(),
  getCoordenadorAlocacoes: vi.fn().mockResolvedValue([]),
  getAreasOptions: vi.fn().mockResolvedValue([]),
  getProjetosOptions: vi.fn().mockResolvedValue([]),
  getMunicipiosOptions: vi.fn().mockResolvedValue([]),
}));

import CoordenadoresPage from '../CoordenadoresPage';
import { getCoordenadorAlocacoes, listCoordenadoresDAT } from '../../../api/datModule';

function abrir(): void {
  render(
    <MemoryRouter>
      <CoordenadoresPage />
    </MemoryRouter>,
  );
}

describe('Coordenadores: cartões e Por Área', { timeout: 30000 }, () => {
  beforeEach(() => vi.clearAllMocks());

  test('os cartões têm paginação e a página 2 mostra o resto', async () => {
    abrir();
    await screen.findByText('Pessoa 01', {}, { timeout: 15000 });
    expect(screen.queryByText('Pessoa 16')).not.toBeInTheDocument();
    expect(screen.getByText('Mostrando 1 a 15 de 17 coordenadores')).toBeInTheDocument();

    fireEvent.click(screen.getByTitle('2'));
    expect(await screen.findByText('Pessoa 16')).toBeInTheDocument();
  });

  test('Por Área mostra todos, não só a página, e o cartão abre pelo Enter', async () => {
    abrir();
    await screen.findByText('Pessoa 01', {}, { timeout: 15000 });
    fireEvent.click(screen.getByLabelText('Visualizar por área'));

    expect(await screen.findByText('Pessoa 17')).toBeInTheDocument();
    expect(screen.getByText('17 coordenadores')).toBeInTheDocument();
    const cartao = screen.getByRole('button', { name: 'Ver detalhes: Pessoa 17' });
    expect(cartao).toHaveAttribute('tabindex', '0');
    fireEvent.keyDown(cartao, { key: 'Enter' });
    await waitFor(() => expect(getCoordenadorAlocacoes).toHaveBeenCalledWith(17));
  });

  test('Por Área: falha ao carregar não vira lista vazia', async () => {
    const paginada = vi.mocked(listCoordenadoresDAT).getMockImplementation()!;
    vi.mocked(listCoordenadoresDAT).mockImplementation((params) =>
      params?.['page_size'] === 500 ? Promise.reject(new Error('Sem conexão com o servidor.')) : paginada(params),
    );
    abrir();
    await screen.findByText('Pessoa 01', {}, { timeout: 15000 });
    fireEvent.click(screen.getByLabelText('Visualizar por área'));
    expect(await screen.findByText('Sem conexão com o servidor.')).toBeInTheDocument();

    vi.mocked(listCoordenadoresDAT).mockImplementation(paginada);
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('Pessoa 17')).toBeInTheDocument();
  });

  test('cartão: botões com nome, iniciais no lugar da foto, singular e média com vírgula', async () => {
    abrir();
    const cartao = (await screen.findByText('Pessoa 01', {}, { timeout: 15000 })).closest<HTMLElement>('.ant-card')!;
    for (const acao of ['Ver detalhes', 'Editar']) {
      const botao = within(cartao).getByRole('button', { name: `${acao}: Pessoa 01` });
      expect(botao).not.toHaveAttribute('tabindex', '-1');
    }
    expect(within(cartao).getByText('P0')).toBeInTheDocument();
    expect(cartao.querySelector('img')).toBeNull();
    expect(cartao).toHaveTextContent('1 município');
    expect(cartao).toHaveTextContent('1 projeto');
    expect(cartao).not.toHaveTextContent(/1 municípios|1 projetos/);
    // (1 + 16 × 3) / 17 = 2,88
    expect(await screen.findByText('2,9')).toBeInTheDocument();
  });
});
