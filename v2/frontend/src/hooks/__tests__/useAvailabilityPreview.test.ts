import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const { checkAvailabilityManyMock } = vi.hoisted(() => ({
  checkAvailabilityManyMock: vi.fn(),
}));

vi.mock('../../api/availability', () => ({
  checkAvailabilityMany: checkAvailabilityManyMock,
}));

import { useAvailabilityPreview, type AvailabilityPreviewInput } from '../useAvailabilityPreview';

const DEBOUNCE = 400;

const AVISO_M = {
  code: 'M',
  title: 'Dia com mais de 8 horas de eventos',
  detail: 'No dia 01/08 a soma dos eventos chega a 10h. Isso não impede o evento.',
  ref_id: null,
};

function baseInput(over: Partial<AvailabilityPreviewInput> = {}): AvailabilityPreviewInput {
  return {
    inicio: '2026-08-01T12:00:00Z',
    fim: '2026-08-01T14:00:00Z',
    municipioId: 456,
    participantes: [
      { id: 1, nome: 'Ana Criadora', criador: true },
      { id: 99, nome: 'Bruno Formador', criador: false },
    ],
    enabled: true,
    ...over,
  };
}

describe('useAvailabilityPreview', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test('não dispara sem participante além do criador (idle)', () => {
    const { result } = renderHook(() =>
      useAvailabilityPreview(baseInput({ participantes: [{ id: 1, nome: 'Ana', criador: true }] }))
    );
    expect(result.current).toEqual({ status: 'idle' });
    expect(checkAvailabilityManyMock).not.toHaveBeenCalled();
  });

  test('não dispara com intervalo/município incompletos', () => {
    const { result } = renderHook(() => useAvailabilityPreview(baseInput({ municipioId: null })));
    expect(result.current).toEqual({ status: 'idle' });
    expect(checkAvailabilityManyMock).not.toHaveBeenCalled();
  });

  test('enabled=false não dispara', () => {
    renderHook(() => useAvailabilityPreview(baseInput({ enabled: false })));
    vi.advanceTimersByTime(DEBOUNCE);
    expect(checkAvailabilityManyMock).not.toHaveBeenCalled();
  });

  test('debounce: várias mudanças em rajada coalescem em 1 request', async () => {
    checkAvailabilityManyMock.mockResolvedValue({ ok: true, results: [] });
    const { rerender } = renderHook(({ p }) => useAvailabilityPreview(p), {
      initialProps: { p: baseInput() },
    });
    // 3 mudanças de intervalo dentro da janela de debounce
    rerender({ p: baseInput({ fim: '2026-08-01T14:30:00Z' }) });
    rerender({ p: baseInput({ fim: '2026-08-01T15:00:00Z' }) });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DEBOUNCE);
    });
    expect(checkAvailabilityManyMock).toHaveBeenCalledTimes(1);
  });

  test('payload inclui o criador e deduplica ids', async () => {
    checkAvailabilityManyMock.mockResolvedValue({ ok: true, results: [] });
    renderHook(() =>
      useAvailabilityPreview(
        baseInput({
          // criador também aparece como coordenador -> só 1 vez
          participantes: [
            { id: 1, nome: 'Ana', criador: true },
            { id: 99, nome: 'Bruno', criador: false },
            { id: 1, nome: 'Ana', criador: false },
          ],
        })
      )
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DEBOUNCE);
    });
    const arg = checkAvailabilityManyMock.mock.calls[0][0];
    expect(arg.usuarios_ids).toEqual([1, 99]);
  });

  test('conflito: mapeia os bloqueados com nome do participante', async () => {
    checkAvailabilityManyMock.mockResolvedValue({
      ok: false,
      results: [
        { usuario_id: 1, ok: true, conflicts: [] },
        {
          usuario_id: 99,
          ok: false,
          conflicts: [{ code: 'X', title: 'Sobreposição', detail: 'evento #5', ref_id: 5 }],
        },
      ],
    });
    const { result } = renderHook(() => useAvailabilityPreview(baseInput()));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DEBOUNCE);
    });
    if (result.current.status !== 'conflito') throw new Error(`esperava conflito, veio ${result.current.status}`);
    expect(result.current.bloqueados).toHaveLength(1);
    expect(result.current.bloqueados[0]).toMatchObject({ usuario_id: 99, usuario_nome: 'Bruno Formador' });
  });

  test('ok com aviso (ex.: M antigo): status ok carregando os avisos por pessoa', async () => {
    checkAvailabilityManyMock.mockResolvedValue({
      ok: true,
      results: [
        { usuario_id: 1, ok: true, conflicts: [], warnings: [] },
        { usuario_id: 99, ok: true, conflicts: [], warnings: [AVISO_M] },
      ],
    });
    const { result } = renderHook(() => useAvailabilityPreview(baseInput()));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DEBOUNCE);
    });
    expect(result.current).toEqual({
      status: 'ok',
      avisos: [{ usuario_id: 99, usuario_nome: 'Bruno Formador', warnings: [AVISO_M] }],
    });
  });

  test('ok sem aviso (ou backend antigo, sem a chave): continua só { status: ok }', async () => {
    checkAvailabilityManyMock.mockResolvedValue({
      ok: true,
      results: [
        { usuario_id: 1, ok: true, conflicts: [] },
        { usuario_id: 99, ok: true, conflicts: [], warnings: [] },
      ],
    });
    const { result } = renderHook(() => useAvailabilityPreview(baseInput()));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DEBOUNCE);
    });
    expect(result.current).toEqual({ status: 'ok' });
  });

  test('conflito com aviso junto: o aviso não vira bloqueio', async () => {
    checkAvailabilityManyMock.mockResolvedValue({
      ok: false,
      results: [
        {
          usuario_id: 99,
          ok: false,
          conflicts: [{ code: 'X', title: 'Sobreposição', detail: 'evento #5', ref_id: 5 }],
          warnings: [AVISO_M],
        },
      ],
    });
    const { result } = renderHook(() => useAvailabilityPreview(baseInput()));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DEBOUNCE);
    });
    if (result.current.status !== 'conflito') throw new Error(`esperava conflito, veio ${result.current.status}`);
    expect(result.current.bloqueados[0]?.conflicts.map((c) => c.code)).toEqual(['X']);
    expect(result.current.avisos).toEqual([{ usuario_id: 99, usuario_nome: 'Bruno Formador', warnings: [AVISO_M] }]);
  });

  test('429 -> indisponivel throttled (fail-open, não bloqueia)', async () => {
    checkAvailabilityManyMock.mockRejectedValue(Object.assign(new Error('rate'), { status: 429 }));
    const { result } = renderHook(() => useAvailabilityPreview(baseInput()));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DEBOUNCE);
    });
    if (result.current.status !== 'indisponivel') throw new Error(`esperava indisponivel, veio ${result.current.status}`);
    expect(result.current.motivo).toBe('throttled');
  });

  test('500 -> indisponivel erro (fail-open)', async () => {
    checkAvailabilityManyMock.mockRejectedValue(Object.assign(new Error('boom'), { status: 500 }));
    const { result } = renderHook(() => useAvailabilityPreview(baseInput()));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DEBOUNCE);
    });
    if (result.current.status !== 'indisponivel') throw new Error(`esperava indisponivel, veio ${result.current.status}`);
    expect(result.current.motivo).toBe('erro');
  });

  test('resposta obsoleta é descartada: a última entrada vence', async () => {
    // 1ª chamada (input A) resolve DEPOIS da 2ª (input B). O guard de sequência
    // precisa manter o resultado de B.
    let resolveA!: (v: unknown) => void;
    checkAvailabilityManyMock
      .mockImplementationOnce(() => new Promise((res) => { resolveA = res; }))
      .mockResolvedValueOnce({ ok: true, results: [] }); // B: livre

    const { result, rerender } = renderHook(({ p }) => useAvailabilityPreview(p), {
      initialProps: { p: baseInput() }, // A: com formador 99
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DEBOUNCE); // dispara A (fica pendente)
    });

    // muda o input -> nova key -> dispara B
    rerender({ p: baseInput({ participantes: [{ id: 1, nome: 'Ana', criador: true }, { id: 77, nome: 'Carla', criador: false }] }) });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DEBOUNCE); // dispara B (resolve livre)
    });
    expect(result.current.status).toBe('ok');

    // agora A resolve tarde, com conflito — deve ser IGNORADO
    await act(async () => {
      resolveA({
        ok: false,
        results: [{ usuario_id: 99, ok: false, conflicts: [{ code: 'X', title: 't', detail: 'd' }] }],
      });
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ok');
  });

  test('choque que só avisa (C): sai em `choques`, com o nome, e não em `avisos`', async () => {
    const choque = {
      code: 'C',
      title: 'Choque de horário',
      detail: 'Conflita com evento aprovado #5. Há evento online.',
      ref_id: 5,
      chave: 'k1',
      caso: 'online',
      confirmado: false,
    };
    checkAvailabilityManyMock.mockResolvedValue({
      ok: true,
      results: [{ usuario_id: 99, ok: true, conflicts: [], warnings: [choque] }],
    });
    const { result } = renderHook(() => useAvailabilityPreview(baseInput({ projetosIds: [7], isOnline: true })));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DEBOUNCE);
    });
    expect(result.current).toEqual({
      status: 'ok',
      choques: [{ ...choque, usuario_id: 99, usuario_nome: 'Bruno Formador' }],
    });
    expect(checkAvailabilityManyMock.mock.calls[0]?.[0]).toMatchObject({ projetos_ids: [7], is_online: true });
  });

  test('trocar o projeto ou o online refaz a checagem', async () => {
    checkAvailabilityManyMock.mockResolvedValue({ ok: true, results: [] });
    const { rerender } = renderHook(({ p }) => useAvailabilityPreview(p), {
      initialProps: { p: baseInput({ projetosIds: [7], isOnline: false }) },
    });
    for (const p of [
      baseInput({ projetosIds: [7], isOnline: false }),
      baseInput({ projetosIds: [8], isOnline: false }),
      baseInput({ projetosIds: [8], isOnline: true }),
    ]) {
      rerender({ p });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(DEBOUNCE);
      });
    }
    expect(checkAvailabilityManyMock).toHaveBeenCalledTimes(3);
  });

  describe('evento pendente no mesmo horário (só informação)', () => {
    const PENDENTE = { ref_id: 12, detail: '#12, Projeto Alfa, Sobral-CE, 09:00 10/03–11:00 10/03' };

    test('ok: sai em `pendentes`, com o nome, e não vira aviso nem choque', async () => {
      checkAvailabilityManyMock.mockResolvedValue({
        ok: true,
        results: [{ usuario_id: 99, ok: true, conflicts: [], warnings: [], pendentes: [PENDENTE] }],
      });
      const { result } = renderHook(() => useAvailabilityPreview(baseInput()));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(DEBOUNCE);
      });
      expect(result.current).toEqual({
        status: 'ok',
        pendentes: [{ ...PENDENTE, usuario_id: 99, usuario_nome: 'Bruno Formador' }],
      });
    });

    test('conflito de outro tipo: o pendente vem junto, sem mudar o que barra', async () => {
      checkAvailabilityManyMock.mockResolvedValue({
        ok: false,
        results: [
          {
            usuario_id: 99,
            ok: false,
            conflicts: [{ code: 'X', title: 'Sobreposição', detail: 'evento #5', ref_id: 5 }],
            pendentes: [PENDENTE],
          },
        ],
      });
      const { result } = renderHook(() => useAvailabilityPreview(baseInput()));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(DEBOUNCE);
      });
      if (result.current.status !== 'conflito') throw new Error(`esperava conflito, veio ${result.current.status}`);
      expect(result.current.bloqueados).toHaveLength(1);
      expect(result.current.pendentes).toEqual([{ ...PENDENTE, usuario_id: 99, usuario_nome: 'Bruno Formador' }]);
    });

    test('`pendentes` vazio ou ausente (backend antigo): continua só { status: ok }', async () => {
      checkAvailabilityManyMock.mockResolvedValue({
        ok: true,
        results: [
          { usuario_id: 1, ok: true, conflicts: [] },
          { usuario_id: 99, ok: true, conflicts: [], pendentes: [] },
        ],
      });
      const { result } = renderHook(() => useAvailabilityPreview(baseInput()));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(DEBOUNCE);
      });
      expect(result.current).toEqual({ status: 'ok' });
    });

    test('o evento em edição vai no pedido (`exclude_solicitacao_id`) e trocá-lo refaz a checagem', async () => {
      checkAvailabilityManyMock.mockResolvedValue({ ok: true, results: [] });
      const { rerender } = renderHook(({ p }) => useAvailabilityPreview(p), {
        initialProps: { p: baseInput({ excluirSolicitacaoId: 42 }) },
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(DEBOUNCE);
      });
      expect(checkAvailabilityManyMock.mock.calls[0]?.[0]).toMatchObject({ exclude_solicitacao_id: 42 });

      rerender({ p: baseInput({ excluirSolicitacaoId: 43 }) });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(DEBOUNCE);
      });
      expect(checkAvailabilityManyMock).toHaveBeenCalledTimes(2);
    });

    test('sem evento em edição (Nova Solicitação), o pedido não leva `exclude_solicitacao_id`', async () => {
      checkAvailabilityManyMock.mockResolvedValue({ ok: true, results: [] });
      renderHook(() => useAvailabilityPreview(baseInput()));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(DEBOUNCE);
      });
      expect(checkAvailabilityManyMock.mock.calls[0]?.[0]).not.toHaveProperty('exclude_solicitacao_id');
    });
  });
});
