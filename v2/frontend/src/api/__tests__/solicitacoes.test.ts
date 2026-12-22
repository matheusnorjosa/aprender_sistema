/**
 * solicitacoes API client — exercised against MSW handlers.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/mocks/server';
import { apiUrl } from '../../test/mocks/handlers';

const { publishMock } = vi.hoisted(() => ({ publishMock: vi.fn() }));
vi.mock('../../services/syncChannel', () => ({
  syncChannel: { publish: publishMock, subscribe: vi.fn(() => () => {}) },
}));

import {
  approveSolicitacao,
  approveSolicitacoesBatch,
  cancelSolicitacao,
  cancelarNaAgenda,
  createSolicitacoesEmLote,
  deleteSolicitacao,
  getSolicitacao,
  listSolicitacoes,
  previewSolicitacao,
  publishSolicitacao,
  rejectSolicitacao,
  rejectSolicitacoesBatch,
  reenviarSolicitacao,
  resyncSolicitacao,
  updateSolicitacao,
} from '../solicitacoes';

type RequestLog = { url: string; method: string; body?: unknown };

function captureGet(path: string, payload: unknown, log: RequestLog[]) {
  return http.get(apiUrl(path), ({ request }) => {
    log.push({ url: request.url, method: 'GET' });
    return HttpResponse.json(payload);
  });
}

function capturePost(path: string, payload: unknown, log: RequestLog[]) {
  return http.post(apiUrl(path), async ({ request }) => {
    log.push({ url: request.url, method: 'POST', body: await request.json() });
    return HttpResponse.json(payload);
  });
}

function capturePatch(path: string, payload: unknown, log: RequestLog[]) {
  return http.patch(apiUrl(path), async ({ request }) => {
    log.push({ url: request.url, method: 'PATCH', body: await request.json() });
    return HttpResponse.json(payload);
  });
}

function captureDelete(path: string, log: RequestLog[]) {
  return http.delete(apiUrl(path), ({ request }) => {
    log.push({ url: request.url, method: 'DELETE' });
    return new HttpResponse(null, { status: 204 });
  });
}

describe('solicitacoes API (MSW)', () => {
  let requests: RequestLog[];

  beforeEach(() => {
    requests = [];
  });

  test('listSolicitacoes usa GET e mapeia status inglês→pt', async () => {
    server.use(
      captureGet(
        '/solicitacoes/',
        { count: 0, next: null, previous: null, results: [] },
        requests,
      ),
    );

    await listSolicitacoes({ status: 'pending', q: 'sobral', page: 2, mine: 'true' });

    expect(requests).toHaveLength(1);
    const u = new URL(requests[0].url);
    expect(u.pathname).toBe('/api/solicitacoes/');
    expect(u.searchParams.get('status')).toBe('pendente');
    expect(u.searchParams.get('q')).toBe('sobral');
    expect(u.searchParams.get('page')).toBe('2');
    expect(u.searchParams.get('mine')).toBe('true');
  });

  test('listSolicitacoes manda os filtros de Todos os Eventos e a ordem estável, e deixa de fora o que está vazio', async () => {
    server.use(captureGet('/solicitacoes/', { count: 0, next: null, previous: null, results: [] }, requests));

    await listSolicitacoes({
      projeto: 12,
      municipio: 345,
      uf: 'CE',
      tipo_evento: 7,
      formador: 21,
      coordenador: 22,
      gcal: 'pendente',
      online: 'false',
      gerencia_id: '3',
      flow: 'SEM_PROJETO',
      date_from: '2026-05-01',
      date_to: '2026-05-31',
      ordering: '-inicio,id',
      q: '',
    });

    const u = new URL(requests[0].url);
    expect(Object.fromEntries(u.searchParams)).toEqual({
      projeto: '12',
      municipio: '345',
      uf: 'CE',
      tipo_evento: '7',
      formador: '21',
      coordenador: '22',
      gcal: 'pendente',
      online: 'false',
      gerencia_id: '3',
      flow: 'SEM_PROJETO',
      date_from: '2026-05-01',
      date_to: '2026-05-31',
      ordering: '-inicio,id',
    });
  });

  test('createSolicitacoesEmLote posta {eventos} em /solicitacoes/lote/ e avisa as outras telas uma vez', async () => {
    const resposta = {
      eventos: [
        { indice: 0, id: 11, status: 'aprovado' },
        { indice: 1, id: 12, status: 'pendente' },
      ],
    };
    server.use(capturePost('/solicitacoes/lote/', resposta, requests));
    publishMock.mockClear();

    const eventos = [
      { municipio: 3, projeto: 4, inicio: '2026-09-01T12:00:00Z', fim: '2026-09-01T14:00:00Z' },
      { municipio: 5, projeto: 6, inicio: '2026-09-02T12:00:00Z', fim: '2026-09-02T14:00:00Z' },
    ];
    const resultado = await createSolicitacoesEmLote(eventos);

    expect(resultado).toEqual(resposta);
    expect(requests).toHaveLength(1);
    expect(new URL(requests[0].url).pathname).toBe('/api/solicitacoes/lote/');
    expect(requests[0].method).toBe('POST');
    expect(requests[0].body).toEqual({ eventos });
    // Como o POST de 1 evento: uma vez por envio, não uma por evento.
    expect(publishMock).toHaveBeenCalledTimes(2);
    expect(publishMock).toHaveBeenCalledWith('solicitacoes', { action: 'created' });
    expect(publishMock).toHaveBeenCalledWith('availability', { action: 'changed' });
  });

  test('createSolicitacoesEmLote: o 400 lote_invalido chega inteiro (blocked_participants no topo do item) e nada é avisado', async () => {
    const corpo = {
      detail: '2 de 2 eventos têm problema. Nada foi criado.',
      code: 'lote_invalido',
      errors: {
        itens: [
          { indice: 0, code: 'VALIDATION_ERROR', detail: 'Falta município.', errors: { municipio: ['Falta município.'] } },
          {
            indice: 1,
            code: 'availability_conflict',
            detail: 'Não é possível criar o evento: Ana tem outro evento aprovado neste horário.',
            // Formato do batch-approve: no topo do item, não dentro de `errors` (como no POST de 1 evento).
            blocked_participants: [{ usuario_id: 9, usuario_nome: 'Ana', conflicts: [] }],
          },
        ],
      },
    };
    server.use(http.post(apiUrl('/solicitacoes/lote/'), () => HttpResponse.json(corpo, { status: 400 })));
    publishMock.mockClear();

    const erro = await createSolicitacoesEmLote([{ projeto: 4 }, { projeto: 6 }]).catch((e: unknown) => e);

    expect(erro).toMatchObject({ status: 400, response: { status: 400, data: corpo } });
    expect(publishMock).not.toHaveBeenCalled();
  });

  test('approveSolicitacao usa PATCH em approve/ com motivo', async () => {
    server.use(capturePatch('/solicitacoes/5/approve/', { id: 5, status: 'aprovado' }, requests));

    await approveSolicitacao(5, 'ok');

    expect(requests).toHaveLength(1);
    expect(new URL(requests[0].url).pathname).toBe('/api/solicitacoes/5/approve/');
    expect(requests[0].method).toBe('PATCH');
    expect(requests[0].body).toEqual({ reason: 'ok' });
  });

  test('approveSolicitacao sem motivo envia body vazio', async () => {
    server.use(capturePatch('/solicitacoes/6/approve/', { id: 6, status: 'aprovado' }, requests));

    await approveSolicitacao(6);

    expect(requests).toHaveLength(1);
    expect(requests[0].body).toEqual({});
  });

  test('rejectSolicitacao usa PATCH em reject/ com motivo', async () => {
    server.use(capturePatch('/solicitacoes/7/reject/', { id: 7, status: 'reprovado' }, requests));

    await rejectSolicitacao(7, 'fora de prazo');

    expect(requests).toHaveLength(1);
    expect(new URL(requests[0].url).pathname).toBe('/api/solicitacoes/7/reject/');
    expect(requests[0].method).toBe('PATCH');
    expect(requests[0].body).toEqual({ justificativa: 'fora de prazo' });
  });

  test('reenviarSolicitacao posta em reenviar/ e devolve a solicitação', async () => {
    server.use(
      capturePost('/solicitacoes/7/reenviar/', { detail: 'ok', solicitacao: { id: 7, status: 'pendente' } }, requests),
    );

    const resposta = await reenviarSolicitacao(7);

    expect(new URL(requests[0].url).pathname).toBe('/api/solicitacoes/7/reenviar/');
    expect(requests[0].method).toBe('POST');
    expect(requests[0].body).toEqual({});
    expect(resposta).toMatchObject({ id: 7, status: 'pendente' });
  });

  test('reenviarSolicitacao leva as chaves dos choques confirmados', async () => {
    server.use(capturePost('/solicitacoes/7/reenviar/', { solicitacao: { id: 7 } }, requests));

    await reenviarSolicitacao(7, ['a|b']);

    expect(requests[0].body).toEqual({ confirmar_alertas: ['a|b'] });
  });

  test('getSolicitacao usa GET no detalhe', async () => {
    server.use(captureGet('/solicitacoes/9/', { id: 9 }, requests));

    const response = await getSolicitacao(9);

    expect(response).toEqual({ id: 9 });
    expect(requests).toHaveLength(1);
    expect(requests[0].method).toBe('GET');
    expect(new URL(requests[0].url).pathname).toBe('/api/solicitacoes/9/');
  });

  test('updateSolicitacao usa PATCH no detalhe com body parcial', async () => {
    server.use(capturePatch('/solicitacoes/11/', { id: 11 }, requests));

    await updateSolicitacao(11, { observacoes: 'nova obs' });

    expect(requests).toHaveLength(1);
    expect(new URL(requests[0].url).pathname).toBe('/api/solicitacoes/11/');
    expect(requests[0].method).toBe('PATCH');
    expect(requests[0].body).toEqual({ observacoes: 'nova obs' });
  });

  test('deleteSolicitacao usa DELETE e retorna void em 204', async () => {
    server.use(captureDelete('/solicitacoes/13/', requests));

    const response = await deleteSolicitacao(13);

    expect(response).toBeUndefined();
    expect(requests).toHaveLength(1);
    expect(requests[0].method).toBe('DELETE');
    expect(new URL(requests[0].url).pathname).toBe('/api/solicitacoes/13/');
  });

  test('deleteSolicitacao devolve o aviso do 200 (evento cancelado na agenda que o Google não achou)', async () => {
    const aviso = 'Evento excluído do sistema, mas ele não foi achado no Google Agenda.';
    server.use(http.delete(apiUrl('/solicitacoes/14/'), () => HttpResponse.json({ aviso })));

    expect(await deleteSolicitacao(14)).toBe(aviso);
    expect(publishMock).toHaveBeenCalledWith('solicitacoes', { action: 'deleted' });
  });

  test('previewSolicitacao posta em preview-gcal/ com body vazio', async () => {
    server.use(
      capturePost(
        '/solicitacoes/15/preview-gcal/',
        { summary: '', description: '', start: {}, end: {}, attendees: [] },
        requests,
      ),
    );

    await previewSolicitacao(15);

    expect(requests).toHaveLength(1);
    expect(new URL(requests[0].url).pathname).toBe('/api/solicitacoes/15/preview-gcal/');
    expect(requests[0].method).toBe('POST');
    expect(requests[0].body).toEqual({});
  });

  test('publishSolicitacao posta em publish/ com opções', async () => {
    server.use(capturePost('/solicitacoes/17/publish/', { detail: 'ok', solicitacao_id: 17 }, requests));

    await publishSolicitacao(17, { dry_run: true, apply_blocked: false });

    expect(requests).toHaveLength(1);
    expect(new URL(requests[0].url).pathname).toBe('/api/solicitacoes/17/publish/');
    expect(requests[0].method).toBe('POST');
    expect(requests[0].body).toEqual({ dry_run: true, apply_blocked: false });
  });

  test('resyncSolicitacao posta em resync-gcal/ com body vazio', async () => {
    server.use(capturePost('/solicitacoes/19/resync-gcal/', { detail: 'ok', solicitacao_id: 19 }, requests));

    await resyncSolicitacao(19);

    expect(requests).toHaveLength(1);
    expect(new URL(requests[0].url).pathname).toBe('/api/solicitacoes/19/resync-gcal/');
    expect(requests[0].method).toBe('POST');
    expect(requests[0].body).toEqual({});
  });

  test('cancelSolicitacao posta em cancel-gcal/ com body vazio', async () => {
    server.use(capturePost('/solicitacoes/21/cancel-gcal/', { detail: 'ok', solicitacao_id: 21 }, requests));

    await cancelSolicitacao(21);

    expect(requests).toHaveLength(1);
    expect(new URL(requests[0].url).pathname).toBe('/api/solicitacoes/21/cancel-gcal/');
    expect(requests[0].method).toBe('POST');
    expect(requests[0].body).toEqual({});
  });

  test('cancelarNaAgenda posta em cancelar-na-agenda/ com body vazio (CON-08)', async () => {
    server.use(capturePost('/solicitacoes/22/cancelar-na-agenda/', { detail: 'ok', solicitacao_id: 22 }, requests));

    await cancelarNaAgenda(22);

    expect(requests).toHaveLength(1);
    expect(new URL(requests[0].url).pathname).toBe('/api/solicitacoes/22/cancelar-na-agenda/');
    expect(requests[0].method).toBe('POST');
    expect(requests[0].body).toEqual({});
  });

  test('cancelarNaAgenda avisa a Grade Mensal aberta em outra aba: a marca libera o dia e tira a CH (P6/P7)', async () => {
    server.use(capturePost('/solicitacoes/22/cancelar-na-agenda/', { detail: 'ok', solicitacao_id: 22 }, requests));
    publishMock.mockClear();

    await cancelarNaAgenda(22);

    expect(publishMock).toHaveBeenCalledWith('availability', { action: 'changed' });
  });

  test('approveSolicitacoesBatch posta em batch-approve/ com ids', async () => {
    server.use(capturePost('/solicitacoes/batch-approve/', { approved: 2, errors: [] }, requests));

    await approveSolicitacoesBatch([23, 24]);

    expect(requests).toHaveLength(1);
    expect(new URL(requests[0].url).pathname).toBe('/api/solicitacoes/batch-approve/');
    expect(requests[0].method).toBe('POST');
    expect(requests[0].body).toEqual({ ids: [23, 24] });
  });

  test('rejectSolicitacoesBatch posta em batch-reject/ com ids', async () => {
    server.use(capturePost('/solicitacoes/batch-reject/', { rejected: 1, errors: [] }, requests));

    await rejectSolicitacoesBatch([25], 'fora de prazo');

    expect(requests).toHaveLength(1);
    expect(new URL(requests[0].url).pathname).toBe('/api/solicitacoes/batch-reject/');
    expect(requests[0].method).toBe('POST');
    expect(requests[0].body).toEqual({ ids: [25], justificativa: 'fora de prazo' });
  });
});
