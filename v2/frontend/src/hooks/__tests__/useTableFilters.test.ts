/**
 * Tests: useTableFilters Hook (Issue #1116)
 *
 * Covers:
 * - initial state
 * - auto-fetch on mount
 * - filter → params mapping (default + custom buildParams)
 * - pagination changes
 * - stats endpoint (optional)
 * - handleClearFilters resets to defaultFilters
 * - error handling
 */

import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, test, expect, vi, beforeEach } from 'vitest';
import { useTableFilters } from '../useTableFilters';

vi.mock('antd', () => ({
  message: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

import { message } from 'antd';

interface MockFilters extends Record<string, unknown> {
  search: string;
  uf: string | undefined;
  municipio: number | undefined;
}

interface MockRecord {
  id: number;
  nome: string;
}

interface MockStats {
  total: number;
}

const defaultFilters: MockFilters = {
  search: '',
  uf: undefined,
  municipio: undefined,
};

const mockData: MockRecord[] = [
  { id: 1, nome: 'A' },
  { id: 2, nome: 'B' },
];

const mockPaginated = { results: mockData, count: 50 };

describe('useTableFilters', () => {
  const mockListFn = vi.fn();
  const mockStatsFn = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockListFn.mockResolvedValue(mockPaginated);
    mockStatsFn.mockResolvedValue({ total: 50 });
  });

  test('starts with empty state and default filters', () => {
    const { result } = renderHook(() =>
      useTableFilters<MockFilters, MockRecord, MockStats>({
        defaultFilters,
        listFn: mockListFn,
        autoFetch: false,
      }),
    );

    expect(result.current.data).toEqual([]);
    expect(result.current.stats).toBeNull();
    expect(result.current.loading).toBe(false);
    expect(result.current.filters).toEqual(defaultFilters);
    expect(result.current.pagination).toEqual({ current: 1, pageSize: 15, total: 0 });
  });

  test('auto-fetches on mount by default and populates data', async () => {
    const { result } = renderHook(() =>
      useTableFilters<MockFilters, MockRecord, MockStats>({
        defaultFilters,
        listFn: mockListFn,
      }),
    );

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(mockListFn).toHaveBeenCalledTimes(1);
    expect(result.current.data).toEqual(mockData);
    expect(result.current.pagination.total).toBe(50);
  });

  test('a página que deixou de existir volta uma, sem avisar erro', async () => {
    const { result } = renderHook(() =>
      useTableFilters<MockFilters, MockRecord, MockStats>({ defaultFilters, listFn: mockListFn, autoFetch: false }),
    );
    mockListFn.mockRejectedValueOnce(Object.assign(new Error('Página inválida.'), { status: 404 }));
    await act(async () => result.current.fetchData(3));

    expect(mockListFn.mock.calls.map(([params]) => params.page)).toEqual([3, 2]);
    expect(result.current.pagination.current).toBe(2);
    expect(result.current.loading).toBe(false);
    expect(message.error).not.toHaveBeenCalled();
  });

  test('autoFetch=false skips initial fetch', async () => {
    renderHook(() =>
      useTableFilters<MockFilters, MockRecord, MockStats>({
        defaultFilters,
        listFn: mockListFn,
        autoFetch: false,
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mockListFn).not.toHaveBeenCalled();
  });

  test('default buildParams strips undefined and empty string', async () => {
    renderHook(() =>
      useTableFilters<MockFilters, MockRecord, MockStats>({
        defaultFilters,
        listFn: mockListFn,
      }),
    );

    await waitFor(() => expect(mockListFn).toHaveBeenCalled());
    const params = mockListFn.mock.calls[0][0];
    expect(params.search).toBeUndefined();
    expect(params.uf).toBeUndefined();
    expect(params.municipio).toBeUndefined();
    expect(params.page).toBe(1);
    expect(params.page_size).toBe(15);
  });

  test('default buildParams includes non-empty filter values', async () => {
    const { result } = renderHook(() =>
      useTableFilters<MockFilters, MockRecord, MockStats>({
        defaultFilters,
        listFn: mockListFn,
      }),
    );

    await waitFor(() => expect(mockListFn).toHaveBeenCalled());

    act(() => {
      result.current.setFilters({ search: 'abc', uf: 'CE', municipio: 42 });
    });

    await waitFor(() => expect(mockListFn).toHaveBeenCalledTimes(2));
    const params = mockListFn.mock.calls[1][0];
    expect(params.search).toBe('abc');
    expect(params.uf).toBe('CE');
    expect(params.municipio).toBe(42);
  });

  test('custom buildParams is used when provided', async () => {
    const buildParams = vi.fn((f: MockFilters) => ({
      q: f.search,
      ...(f.municipio ? { municipio_id: f.municipio } : {}),
    }));

    renderHook(() =>
      useTableFilters<MockFilters, MockRecord, MockStats>({
        defaultFilters: { search: 'x', uf: undefined, municipio: 7 },
        listFn: mockListFn,
        buildParams,
      }),
    );

    await waitFor(() => expect(mockListFn).toHaveBeenCalled());
    const params = mockListFn.mock.calls[0][0];
    expect(params.q).toBe('x');
    expect(params.municipio_id).toBe(7);
    expect(buildParams).toHaveBeenCalled();
  });

  test('defaultOrdering is injected into params', async () => {
    renderHook(() =>
      useTableFilters<MockFilters, MockRecord, MockStats>({
        defaultFilters,
        listFn: mockListFn,
        defaultOrdering: '-updated_at',
      }),
    );

    await waitFor(() => expect(mockListFn).toHaveBeenCalled());
    expect(mockListFn.mock.calls[0][0].ordering).toBe('-updated_at');
  });

  test('statsFn is called when provided and result exposed via stats', async () => {
    const { result } = renderHook(() =>
      useTableFilters<MockFilters, MockRecord, MockStats>({
        defaultFilters,
        listFn: mockListFn,
        statsFn: mockStatsFn,
      }),
    );

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(mockStatsFn).toHaveBeenCalledTimes(1);
    expect(result.current.stats).toEqual({ total: 50 });
  });

  // Auditoria UX 30/09 (ALTA): lista e estatísticas saíam juntas (Promise.all) — o erro
  // das estatísticas derrubava a lista. Agora a lista segue e o motivo fica em statsError.
  test('erro das estatísticas não derruba a lista e expõe o motivo', async () => {
    mockStatsFn.mockRejectedValueOnce(new Error('Você não tem permissão para executar essa ação.'));

    const { result } = renderHook(() =>
      useTableFilters<MockFilters, MockRecord, MockStats>({
        defaultFilters,
        listFn: mockListFn,
        statsFn: mockStatsFn,
        entityName: 'planos',
        showsStatsError: true,
      }),
    );

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toEqual(mockData);
    expect(result.current.pagination.total).toBe(50);
    expect(result.current.stats).toBeNull();
    expect(result.current.statsError).toBe('Você não tem permissão para executar essa ação.');
    expect(message.error).not.toHaveBeenCalled();
  });

  // Rodada 2 (BAIXA): Ações e Cadastros não desenham statsError — o erro das estatísticas
  // passou de toast a silêncio. Sem `showsStatsError`, o hook continua avisando por toast.
  test('sem showsStatsError, o erro das estatísticas vira toast com o motivo', async () => {
    mockStatsFn.mockRejectedValueOnce(new Error('HTTP 500'));

    const { result } = renderHook(() =>
      useTableFilters<MockFilters, MockRecord, MockStats>({
        defaultFilters,
        listFn: mockListFn,
        statsFn: mockStatsFn,
        entityName: 'ações',
      }),
    );

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toEqual(mockData);
    expect(message.error).toHaveBeenCalledWith('Erro ao carregar as estatísticas de ações: HTTP 500');
  });

  test('motivo que não é Error também aparece em statsError', async () => {
    mockStatsFn.mockRejectedValueOnce('Tempo esgotado');

    const { result } = renderHook(() =>
      useTableFilters<MockFilters, MockRecord, MockStats>({
        defaultFilters,
        listFn: mockListFn,
        statsFn: mockStatsFn,
        showsStatsError: true,
      }),
    );

    await waitFor(() => expect(result.current.statsError).toBe('Tempo esgotado'));
  });

  test('statsError some quando as estatísticas voltam a carregar', async () => {
    mockStatsFn.mockRejectedValueOnce(new Error('HTTP 500'));

    const { result } = renderHook(() =>
      useTableFilters<MockFilters, MockRecord, MockStats>({
        defaultFilters,
        listFn: mockListFn,
        statsFn: mockStatsFn,
      }),
    );

    await waitFor(() => expect(result.current.statsError).toBe('HTTP 500'));
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.statsError).toBeNull();
    expect(result.current.stats).toEqual({ total: 50 });
  });

  test('statsFn not called when not provided', async () => {
    renderHook(() =>
      useTableFilters<MockFilters, MockRecord, MockStats>({
        defaultFilters,
        listFn: mockListFn,
      }),
    );

    await waitFor(() => expect(mockListFn).toHaveBeenCalled());
    expect(mockStatsFn).not.toHaveBeenCalled();
  });

  test('handleTableChange updates pagination and fetches new page', async () => {
    const { result } = renderHook(() =>
      useTableFilters<MockFilters, MockRecord, MockStats>({
        defaultFilters,
        listFn: mockListFn,
      }),
    );

    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      result.current.handleTableChange(3, 30);
    });

    await waitFor(() => expect(mockListFn).toHaveBeenCalledTimes(2));
    expect(mockListFn.mock.calls[1][0].page).toBe(3);
    expect(mockListFn.mock.calls[1][0].page_size).toBe(30);
    await waitFor(() => expect(result.current.pagination.pageSize).toBe(30));
  });

  test('handleClearFilters resets to defaultFilters', async () => {
    const { result } = renderHook(() =>
      useTableFilters<MockFilters, MockRecord, MockStats>({
        defaultFilters,
        listFn: mockListFn,
        autoFetch: false,
      }),
    );

    act(() => {
      result.current.setFilters({ search: 'abc', uf: 'CE', municipio: 42 });
    });
    expect(result.current.filters.search).toBe('abc');

    act(() => {
      result.current.handleClearFilters();
    });
    expect(result.current.filters).toEqual(defaultFilters);
  });

  test('handles non-paginated array response', async () => {
    mockListFn.mockResolvedValueOnce(mockData);

    const { result } = renderHook(() =>
      useTableFilters<MockFilters, MockRecord, MockStats>({
        defaultFilters,
        listFn: mockListFn,
      }),
    );

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toEqual(mockData);
    expect(result.current.pagination.total).toBe(mockData.length);
  });

  test('surfaces errors via message.error and keeps state sane', async () => {
    mockListFn.mockRejectedValueOnce(new Error('API down'));

    const { result } = renderHook(() =>
      useTableFilters<MockFilters, MockRecord, MockStats>({
        defaultFilters,
        listFn: mockListFn,
        entityName: 'ações',
      }),
    );

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(message.error).toHaveBeenCalledWith(
      expect.stringContaining('Erro ao carregar ações'),
    );
    expect(result.current.data).toEqual([]);
  });

  test('refresh re-fetches current page', async () => {
    const { result } = renderHook(() =>
      useTableFilters<MockFilters, MockRecord, MockStats>({
        defaultFilters,
        listFn: mockListFn,
      }),
    );

    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      result.current.handleTableChange(2);
    });
    await waitFor(() => expect(result.current.pagination.current).toBe(2));

    await act(async () => {
      await result.current.refresh();
    });

    const lastCall = mockListFn.mock.calls[mockListFn.mock.calls.length - 1][0];
    expect(lastCall.page).toBe(2);
  });

  // #1668 (F1 amplo): corrida last-writer-wins. Ao mudar o filtro em sequência,
  // uma resposta antiga (obsoleta) que chega DEPOIS da atual sobrescrevia a
  // tabela — protege as 7 telas DAT que consomem o hook.
  test('latest-wins: resposta obsoleta não sobrescreve a mais recente', async () => {
    const deferreds: Array<(v: unknown) => void> = [];
    mockListFn.mockImplementation(() => new Promise((resolve) => deferreds.push(resolve)));

    const { result } = renderHook(() =>
      useTableFilters<MockFilters, MockRecord, MockStats>({
        defaultFilters,
        listFn: mockListFn,
      }),
    );

    // Fetch inicial (mount).
    await waitFor(() => expect(deferreds.length).toBe(1));

    // Filtro 'a' → fetch #2 (será o OBSOLETO, resolvido por último).
    act(() => {
      result.current.setFilters({ search: 'a', uf: undefined, municipio: undefined });
    });
    await waitFor(() => expect(deferreds.length).toBe(2));

    // Filtro 'ab' → fetch #3 (o MAIS RECENTE, resolvido primeiro).
    act(() => {
      result.current.setFilters({ search: 'ab', uf: undefined, municipio: undefined });
    });
    await waitFor(() => expect(deferreds.length).toBe(3));

    // Resolve o MAIS RECENTE (#3) primeiro.
    await act(async () => {
      deferreds[2]({ results: [{ id: 99, nome: 'FRESH' }], count: 1 });
    });
    expect(result.current.data).toEqual([{ id: 99, nome: 'FRESH' }]);

    // O OBSOLETO (#2) chega DEPOIS (fora de ordem) — NÃO pode sobrescrever.
    await act(async () => {
      deferreds[1]({ results: [{ id: 11, nome: 'STALE' }], count: 1 });
    });
    expect(result.current.data).toEqual([{ id: 99, nome: 'FRESH' }]);
  });
});
