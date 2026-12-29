/**
 * PublicacaoSetorPage — "Publicar na agenda" da Apoio de Coordenação (#1656).
 *
 * Ela (policy `publish_setor_solicitacao`, não `use_gcal`) conecta a PRÓPRIA conta
 * Google e publica/atualiza/remove, no calendário oficial da organização, os eventos
 * APROVADOS do próprio setor.
 *
 * Harness: `fetchAPI` mockado e roteado por URL (o cliente real `api/solicitacoes`
 * monta a query e o corpo — é esse contrato que os testes conferem);
 * `useGoogleIntegration` mockado (controla o status); o `GoogleIntegrationCard` é o
 * REAL (prova que a página o usa no modo `fixedCalendar`, sem `/calendars/`).
 * AntD: findByText + within + closest em vez de findByRole (lento).
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { ComAcesso } from '../../../test/comAcesso';
import { message } from 'antd';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { TIMING } from '../../../constants/timing';
import { definirLarguraTela } from '../../../test/larguraTela';
import type { GoogleIntegrationStatus } from '../../../types/gcal';
import type { Solicitacao } from '../../../types';

const { fetchAPIMock, googleHook } = vi.hoisted(() => ({
  fetchAPIMock: vi.fn(),
  googleHook: {
    status: {} as GoogleIntegrationStatus, // definido no beforeEach
    loading: false,
    error: null as string | null,
    fetchStatus: vi.fn(),
    disconnect: vi.fn(),
  },
}));

vi.mock('../../../api/config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../api/config')>();
  return { ...actual, fetchAPI: fetchAPIMock };
});
vi.mock('../../../hooks/useGoogleIntegration', () => ({ default: () => googleHook }));
vi.mock('../../../services/syncChannel', () => ({
  syncChannel: { subscribe: () => () => {}, publish: vi.fn() },
}));

import PublicacaoSetorPage from '../PublicacaoSetorPage';

// Tela pesada (AntD + ResponsiveTable): na CI, cerca de 4x mais lenta que local e com cobertura, casos passam dos
// 5 s padrão. Só o limite de tempo muda, nenhuma asserção.
vi.setConfig({ testTimeout: 20_000 });

// ============================================================================
// Fixtures
// ============================================================================

const READY: GoogleIntegrationStatus = {
  connected: true,
  googleEmail: 'apoio@aprendereditora.com.br',
  tokenExpiry: '2026-09-28T13:00:00Z',
  expiresInDays: 0,
  isExpired: false,
  defaultCalendarId: null,
  publishReady: true,
  publishBlockReason: null,
};

const NOT_CONNECTED: GoogleIntegrationStatus = {
  connected: false,
  googleEmail: null,
  tokenExpiry: null,
  expiresInDays: null,
  isExpired: false,
  defaultCalendarId: null,
  publishReady: false,
  publishBlockReason: 'google_not_connected',
};

function makeSolic(overrides: Partial<Solicitacao> = {}): Solicitacao {
  return {
    id: 7,
    usuario: 3,
    municipio: 5,
    municipio_nome: 'Sobral',
    projeto: 10,
    projeto_nome: 'Vidas Em Rede',
    tipo_evento: 2,
    tipo_evento_nome: 'Formação',
    tipo: null,
    encontro: null,
    segmento: null,
    coordenador_acompanha: false,
    coordenador: null,
    coordenador_nome: 'Maria Coordenadora',
    // Evento futuro: no que já terminou, Publicar, Tentar de novo e Atualizar ficam desabilitados.
    inicio: '2099-10-10T12:00:00Z', // 09:00 em Fortaleza (UTC-3)
    fim: '2099-10-10T15:00:00Z',
    status: 'aprovado',
    observacoes: null,
    local: null,
    is_online: false,
    external_event_id: null,
    created_at: '2026-09-01T12:00:00Z',
    updated_at: '2026-09-01T12:00:00Z',
    participations: [],
    fluxo: 'NAO_SUPER',
    gcal_status: 'NONE',
    gcal_last_sync_at: null,
    gcal_last_error: null,
    meet_link: null,
    ...overrides,
  };
}

function pageOf(results: Solicitacao[], count = results.length) {
  return { count, next: null, previous: null, results };
}

/** Erro no formato que `fetchAPI` lança (status + response.data). */
function apiError(status: number, data: { code?: string; detail?: string } = {}) {
  return Object.assign(new Error(data.detail ?? `Erro ${status}`), {
    status,
    response: { status, data },
  });
}

let listResponse: ReturnType<typeof pageOf>;
let actionResult: (url: string) => Promise<unknown>;
let deleteResult: (url: string) => Promise<unknown>;

const isList = (url: unknown) => String(url).startsWith('/solicitacoes/?');
const listCalls = () => fetchAPIMock.mock.calls.filter(([url]) => isList(url));
const actionCalls = () =>
  fetchAPIMock.mock.calls.filter(([url]) => /^\/solicitacoes\/\d+\/[a-z-]+\/$/.test(String(url)));
const isDelete = (url: unknown) => /^\/solicitacoes\/\d+\/$/.test(String(url));
const deleteCalls = () => fetchAPIMock.mock.calls.filter(([url]) => isDelete(url));

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname + location.search}</output>;
}

function renderPage(url = '/solicitacoes/publicacao') {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <PublicacaoSetorPage />
      <LocationProbe />
    </MemoryRouter>,
  );
}

/**
 * Clica na ação da linha (por aria-label) e confirma no diálogo. O diálogo é um modal de verdade
 * (role=dialog, foco preso), não um Popconfirm: o balão não recebia o foco (achado do item 36).
 */
async function confirmAction(buttonLabel: RegExp, popTitle: string, okText: string) {
  fireEvent.click(await screen.findByLabelText(buttonLabel));
  const dialogo = await screen.findByRole('dialog');
  // O AntD repete o título (um oculto, que nomeia o diálogo): daí o getAll.
  expect(within(dialogo).getAllByText(popTitle, { exact: false }).length).toBeGreaterThan(0);
  fireEvent.click(within(dialogo).getByRole('button', { name: okText }));
}

const originalLocation = window.location;

beforeEach(() => {
  vi.clearAllMocks();
  googleHook.status = READY;
  googleHook.loading = false;
  googleHook.error = null;
  googleHook.disconnect.mockResolvedValue({ success: true });
  listResponse = pageOf([]);
  actionResult = () => Promise.resolve({ detail: 'ok', solicitacao_id: 7 });
  deleteResult = () => Promise.resolve(undefined);
  fetchAPIMock.mockImplementation((url: string) => {
    if (isList(url)) return Promise.resolve(listResponse);
    if (isDelete(url)) return deleteResult(url);
    if (/^\/solicitacoes\/\d+\/[a-z-]+\/$/.test(url)) return actionResult(url);
    return Promise.reject(new Error(`URL inesperada no teste: ${url}`));
  });
  vi.spyOn(message, 'success').mockImplementation(vi.fn());
  vi.spyOn(message, 'error').mockImplementation(vi.fn());
  vi.spyOn(message, 'warning').mockImplementation(vi.fn());
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
});

// ============================================================================
// Testes
// ============================================================================

describe('PublicacaoSetorPage — estrutura e lista', () => {
  test('é uma <section> rotulada pelo h2 "Publicar na agenda do Google"', async () => {
    renderPage();
    const heading = await screen.findByText('Publicar na agenda do Google');
    expect(heading.tagName).toBe('H2');
    const section = heading.closest('section');
    expect(section).not.toBeNull();
    expect(section?.getAttribute('aria-labelledby')).toBe(heading.id);
  });

  test('(a) pede só as publicáveis: aprovadas, publishable, a partir de hoje em Fortaleza, por início, 20/página — sem mine/sector', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // 02:00 UTC de 01/10 = 23:00 de 30/09 em Fortaleza (RD-06): "hoje" é 30/09.
    vi.setSystemTime(new Date('2026-10-01T02:00:00Z'));

    renderPage();

    await waitFor(() => expect(listCalls()).toHaveLength(1));
    const params = new URL(String(listCalls()[0]?.[0]), 'https://x').searchParams;
    expect(params.get('status')).toBe('aprovado');
    expect(params.get('publishable')).toBe('true');
    expect(params.get('date_from')).toBe('2026-09-30');
    expect(params.get('ordering')).toBe('inicio');
    expect(params.get('page')).toBe('1');
    expect(params.get('page_size')).toBe('20');
    expect(params.has('mine')).toBe(false);
    expect(params.has('sector')).toBe(false);
  });

  test('colunas: data/hora em Fortaleza, projeto, município, tipo, coordenador, status GCal e Meet', async () => {
    listResponse = pageOf([
      makeSolic({
        gcal_status: 'ERROR',
        gcal_last_error: 'O Google recusou o acesso ao calendário da organização.',
        meet_link: 'https://meet.google.com/abc-defg-hij',
      }),
    ]);
    renderPage();

    expect(await screen.findByText('10/10/2099 09:00')).toBeInTheDocument();
    expect(screen.getByText('Vidas Em Rede')).toBeInTheDocument();
    expect(screen.getByText('Sobral')).toBeInTheDocument();
    expect(screen.getByText('Formação')).toBeInTheDocument();
    expect(screen.getByText('Maria Coordenadora')).toBeInTheDocument();
    expect(screen.getByText('Erro')).toBeInTheDocument();
    // O erro do Google fica visível na linha (não só em tooltip).
    expect(
      screen.getByText('O Google recusou o acesso ao calendário da organização.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Entrar na reunião')).toBeInTheDocument();
  });

  test('Publicado, Publicando… e Erro, e o motivo do erro, com contraste AA (4,5:1)', async () => {
    // O preset do AntD pinta a cor 6 sobre a cor 1 (2,21, 3,66 e 2,99:1); o Text danger dá 3,27:1.
    listResponse = pageOf([
      makeSolic({ id: 1, municipio_nome: 'Crato', gcal_status: 'ERROR', gcal_last_error: 'Motivo do Google.' }),
      makeSolic({ id: 2, municipio_nome: 'Iguatu', gcal_status: 'PENDING' }),
      makeSolic({ id: 3, municipio_nome: 'Quixadá', gcal_status: 'PUBLISHED', external_event_id: 'asv3' }),
    ]);
    renderPage();

    const erro = (await screen.findByText('Crato')).closest('tr') as HTMLElement;
    expect(within(erro).getByText('Erro')).toHaveStyle({ color: '#b32430' });
    expect(within(erro).getByText('Motivo do Google.')).toHaveStyle({ color: '#b32430' });
    expect(within(screen.getByText('Iguatu').closest('tr') as HTMLElement).getByText('Publicando…')).toHaveStyle({ color: '#0958d9' });
    expect(within(screen.getByText('Quixadá').closest('tr') as HTMLElement).getByText('Publicado')).toHaveStyle({ color: '#237804' });
  });

  test.each([
    [1, 'Total: 1 evento'],
    [2, 'Total: 2 eventos'],
  ])('o total concorda com o número (%i)', async (quantos, texto) => {
    listResponse = pageOf(Array.from({ length: quantos }, (_, i) => makeSolic({ id: 30 + i })));
    renderPage();
    expect(await screen.findByText(texto)).toBeInTheDocument();
  });

  test('(i) lista vazia mostra a copy do estado vazio com link para Nova Solicitação', async () => {
    renderPage();
    const empty = await screen.findByText(/Nenhum evento aprovado do seu setor a partir de hoje\./);
    expect(empty.textContent).toContain(
      'Eventos criados em Nova Solicitação aparecem aqui depois de aprovados.',
    );
    expect(within(empty).getByText('Nova Solicitação').closest('a')?.getAttribute('href')).toBe(
      '/solicitacoes/nova',
    );
  });

  // Achado do item 36 (19/10/2026): a falha virava "Nenhum evento aprovado do seu setor".
  test('falha ao carregar: o motivo e "Tentar de novo" no lugar do vazio que mandava criar solicitação', async () => {
    fetchAPIMock.mockImplementation((url: string) =>
      isList(url) ? Promise.reject(apiError(500, { detail: 'Erro interno do servidor.' })) : Promise.reject(new Error(url)),
    );
    renderPage();

    const aviso = await screen.findByText('Não foi possível carregar a lista.');
    expect(aviso.closest('[role="alert"]')).not.toBeNull();
    expect(screen.getByText('Erro interno do servidor.')).toBeInTheDocument();
    expect(screen.queryByText(/Nenhum evento aprovado do seu setor/)).not.toBeInTheDocument();

    fetchAPIMock.mockImplementation((url: string) =>
      isList(url) ? Promise.resolve(pageOf([makeSolic()])) : Promise.reject(new Error(url)),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));

    expect(await screen.findByText('Vidas Em Rede')).toBeInTheDocument();
    expect(screen.queryByText('Não foi possível carregar a lista.')).not.toBeInTheDocument();
  });

  test('paginação no servidor: trocar de página pede page=2 com os mesmos filtros', async () => {
    listResponse = pageOf([makeSolic()], 25);
    renderPage();
    await screen.findByText('Vidas Em Rede');

    fireEvent.click(screen.getByTitle('2'));

    await waitFor(() => expect(listCalls()).toHaveLength(2));
    const params = new URL(String(listCalls()[1]?.[0]), 'https://x').searchParams;
    expect(params.get('page')).toBe('2');
    expect(params.get('publishable')).toBe('true');
    expect(params.get('page_size')).toBe('20');
  });

  // A lista encolheu com a pessoa na página 2 (evento cancelado, virada do dia): o DRF responde 404
  // "Página inválida". Sem recuo, o erro tirava a paginação e o "Tentar de novo" repetia o 404.
  test('página que deixou de existir (404): volta uma página em vez de travar no erro', async () => {
    listResponse = pageOf([makeSolic()], 25);
    renderPage();
    await screen.findByText('Vidas Em Rede');

    fetchAPIMock.mockImplementation((url: string) => {
      if (!isList(url)) return Promise.reject(new Error(url));
      const pagina = new URL(url, 'https://x').searchParams.get('page');
      return pagina === '2'
        ? Promise.reject(apiError(404, { detail: 'Página inválida.' }))
        : Promise.resolve(pageOf([makeSolic({ municipio_nome: 'Crato' })], 20));
    });
    fireEvent.click(screen.getByTitle('2'));

    expect(await screen.findByText('Crato')).toBeInTheDocument();
    const ultima = new URL(String(listCalls().at(-1)?.[0]), 'https://x').searchParams;
    expect(ultima.get('page')).toBe('1');
    expect(screen.queryByText('Não foi possível carregar a lista.')).not.toBeInTheDocument();
  });

  test('latest-wins: resposta obsoleta não sobrescreve a mais recente', async () => {
    const pending: Array<(value: unknown) => void> = [];
    fetchAPIMock.mockImplementation((url: string) =>
      isList(url) ? new Promise((resolve) => pending.push(resolve)) : Promise.reject(new Error(url)),
    );
    renderPage();
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () => {
      pending[0]?.(pageOf([makeSolic({ municipio_nome: 'Carga inicial' })], 25));
    });
    await screen.findByText('Carga inicial');

    // Duas cargas concorrentes: página 2 (obsoleta) e volta à página 1 (a mais nova).
    fireEvent.click(screen.getByTitle('2'));
    fireEvent.click(screen.getByTitle('1'));
    await waitFor(() => expect(pending).toHaveLength(3));

    await act(async () => {
      pending[2]?.(pageOf([makeSolic({ municipio_nome: 'Resposta nova' })], 25));
    });
    await screen.findByText('Resposta nova');
    await act(async () => {
      pending[1]?.(pageOf([makeSolic({ municipio_nome: 'Resposta velha' })], 25));
    });

    expect(screen.getByText('Resposta nova')).toBeInTheDocument();
    expect(screen.queryByText('Resposta velha')).not.toBeInTheDocument();
  });
});

describe('PublicacaoSetorPage — conexão e prontidão', () => {
  test('usa o card no modo de calendário fixo (sem /calendars/)', async () => {
    renderPage();
    expect(
      await screen.findByText('Os eventos são publicados no calendário oficial da organização.'),
    ).toBeInTheDocument();
    expect(fetchAPIMock).not.toHaveBeenCalledWith('/integrations/google/calendars/');
  });

  test('(b) sem conexão: ações desabilitadas com o motivo visível; Conectar vai ao OAuth com return_to codificado', async () => {
    const fakeLocation = { href: '' };
    Object.defineProperty(window, 'location', { configurable: true, value: fakeLocation });
    googleHook.status = NOT_CONNECTED;
    listResponse = pageOf([makeSolic()]);
    renderPage();

    expect(await screen.findByLabelText(/^Publicar: Vidas Em Rede/)).toBeDisabled();
    expect(screen.getByText('Conecte sua conta Google para publicar os eventos.')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Conectar conta Google'));
    expect(fakeLocation.href).toBe(
      '/api/oauth/google/start/?return_to=%2Fsolicitacoes%2Fpublicacao',
    );
  });

  // Teste E2E de 28/09 (#2069): o botão desabilitado não levava o motivo, que só aparecia no aviso do topo.
  test('(b1) sem conexão: o botão desabilitado é descrito pelo aviso do topo, que diz o motivo', async () => {
    googleHook.status = NOT_CONNECTED;
    listResponse = pageOf([makeSolic()]);
    renderPage();

    const botao = await screen.findByLabelText(/^Publicar: Vidas Em Rede/);
    expect(botao).toBeDisabled();
    const id = botao.getAttribute('aria-describedby') ?? '';
    expect(id).not.toBe('');
    expect(document.getElementById(id)).toHaveTextContent('Conecte sua conta Google para publicar os eventos.');
  });

  test('(b2) conexão removida pelo sistema: só o aviso do card, sem repetir o da página', async () => {
    googleHook.status = { ...NOT_CONNECTED, reconnectRequired: true };
    listResponse = pageOf([makeSolic()]);
    renderPage();

    expect(await screen.findByLabelText(/^Publicar: Vidas Em Rede/)).toBeDisabled();
    expect(screen.getByText(/O Google revogou o acesso da sua conta/)).toBeInTheDocument();
    expect(screen.queryByText('Conecte sua conta Google para publicar os eventos.')).not.toBeInTheDocument();
    // Sem o aviso da página, o botão não aponta para um id que não existe.
    const id = screen.getByLabelText(/^Publicar: Vidas Em Rede/).getAttribute('aria-describedby');
    if (id) expect(document.getElementById(id)).not.toBeNull();
  });

  test('(b3) conexão removida pelo sistema E sem setor: o alerta da DAT continua (o card não aparece)', async () => {
    googleHook.status = { ...NOT_CONNECTED, publishBlockReason: 'no_setor_scope', reconnectRequired: true };
    renderPage();

    expect(await screen.findByText(/não tem setor vigente/)).toBeInTheDocument();
  });

  test('(f) sem setor vigente: alerta da DAT e nenhum botão de conectar', async () => {
    googleHook.status = { ...NOT_CONNECTED, publishBlockReason: 'no_setor_scope' };
    renderPage();

    expect(
      await screen.findByText(
        'Seu cadastro não tem setor vigente. Peça à DAT para cadastrar seu vínculo de gerência.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('Conectar conta Google')).not.toBeInTheDocument();
    expect(screen.queryByText('Integração Google Calendar')).not.toBeInTheDocument();
  });

  test('(g) agenda da organização não configurada: alerta e ações desabilitadas', async () => {
    googleHook.status = {
      ...READY,
      publishReady: false,
      publishBlockReason: 'google_calendar_not_configured',
    };
    listResponse = pageOf([makeSolic()]);
    renderPage();

    const alertText = await screen.findByText(
      'A agenda da organização ainda não foi configurada no sistema. Avise o Controle.',
    );
    expect(alertText.closest('[role="alert"]')).not.toBeNull();
    expect(await screen.findByLabelText(/^Publicar: Vidas Em Rede/)).toBeDisabled();
  });

  test('(e) volta do OAuth com ?google=connected: sucesso (role=status), limpa a query e recarrega o status', async () => {
    renderPage('/solicitacoes/publicacao?google=connected');

    const ok = await screen.findByText(
      'Conta Google conectada. Você já pode publicar os eventos do seu setor.',
    );
    expect(ok.closest('[role="status"]')).not.toBeNull();
    await waitFor(() =>
      expect(screen.getByTestId('location').textContent).toBe('/solicitacoes/publicacao'),
    );
    expect(googleHook.fetchStatus).toHaveBeenCalled();
  });

  test('(e) volta do OAuth com ?google=error&reason=access_denied: copy mapeada (role=alert) e query limpa', async () => {
    renderPage('/solicitacoes/publicacao?google=error&reason=access_denied');

    const err = await screen.findByText(
      'Você não autorizou o acesso à sua conta Google. Para publicar, conecte de novo e aceite as permissões.',
    );
    expect(err.closest('[role="alert"]')).not.toBeNull();
    await waitFor(() =>
      expect(screen.getByTestId('location').textContent).toBe('/solicitacoes/publicacao'),
    );
  });

  test('(e) volta do start com ?google=error&reason=server_error: diz que o Google não respondeu', async () => {
    renderPage('/solicitacoes/publicacao?google=error&reason=server_error');

    const err = await screen.findByText(
      'Não foi possível falar com o Google agora. Tente conectar de novo em alguns minutos.',
    );
    expect(err.closest('[role="alert"]')).not.toBeNull();
  });

  test('(e) item 38: volta do start com ?google=error&reason=no_setor_scope diz por que não conectou, sem mandar tentar de novo', async () => {
    googleHook.status = { ...NOT_CONNECTED, publishBlockReason: 'no_setor_scope' };
    renderPage('/solicitacoes/publicacao?google=error&reason=no_setor_scope');

    const err = await screen.findByText(
      'A conta Google não foi conectada porque seu cadastro não tem setor vigente.',
    );
    expect(err.closest('[role="alert"]')).not.toBeNull();
    expect(
      screen.getByText(
        'Seu cadastro não tem setor vigente. Peça à DAT para cadastrar seu vínculo de gerência.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Tente de novo/)).not.toBeInTheDocument();
  });

  test('(e) motivo desconhecido cai na copy genérica', async () => {
    renderPage('/solicitacoes/publicacao?google=error&reason=motivo_que_a_tela_nao_conhece');
    expect(
      await screen.findByText(
        'Não foi possível conectar sua conta Google. Tente de novo; se o erro continuar, avise o Controle.',
      ),
    ).toBeInTheDocument();
  });
});

describe('PublicacaoSetorPage — ações', () => {
  test('(c) confirmar o diálogo faz UM POST em /publish/ com corpo {} e recarrega', async () => {
    listResponse = pageOf([makeSolic()]);
    renderPage();

    await confirmAction(/^Publicar: Vidas Em Rede, 10\/10\/2099 09:00/, 'Publicar na agenda da organização', 'Publicar');

    await waitFor(() => expect(actionCalls()).toHaveLength(1));
    const [url, options] = actionCalls()[0] ?? [];
    expect(url).toBe('/solicitacoes/7/publish/');
    // Nunca dry_run/apply_blocked: corpo vazio.
    expect(options).toMatchObject({ method: 'POST', body: '{}' });
    await waitFor(() => expect(listCalls()).toHaveLength(2));
    expect(message.success).toHaveBeenCalledWith('Publicação enviada; o status muda em alguns segundos.');
  });

  test.each([
    {
      caso: 'PUBLISHED → Atualizar no Google = /resync-gcal/',
      row: { gcal_status: 'PUBLISHED' as const, external_event_id: 'asv27' },
      label: /^Atualizar no Google: Vidas Em Rede/,
      popTitle: 'Atualizar no Google Agenda',
      ok: 'Atualizar',
      endpoint: '/solicitacoes/7/resync-gcal/',
    },
    {
      caso: 'PUBLISHED → Tirar só do Google = /cancel-gcal/',
      row: { gcal_status: 'PUBLISHED' as const, external_event_id: 'asv27' },
      label: /^Tirar só do Google: Vidas Em Rede/,
      popTitle: 'Tirar do Google Agenda',
      ok: 'Tirar do Google',
      endpoint: '/solicitacoes/7/cancel-gcal/',
    },
    {
      caso: 'ERROR sem id → Tentar de novo = /publish/',
      row: { gcal_status: 'ERROR' as const, external_event_id: null },
      label: /^Tentar de novo: Vidas Em Rede/,
      popTitle: 'Tentar publicar de novo',
      ok: 'Tentar de novo',
      endpoint: '/solicitacoes/7/publish/',
    },
  ])('$caso', async ({ row, label, popTitle, ok, endpoint }) => {
    listResponse = pageOf([makeSolic(row)]);
    renderPage();

    await confirmAction(label, popTitle, ok);

    await waitFor(() => expect(actionCalls()).toHaveLength(1));
    expect(actionCalls()[0]?.[0]).toBe(endpoint);
    await waitFor(() => expect(listCalls()).toHaveLength(2));
    if (endpoint.endsWith('/cancel-gcal/')) {
      // Sem "Remoção", a palavra ambígua que o rótulo novo tirou.
      expect(message.success).toHaveBeenCalledWith(
        'Pedido enviado: o evento sai do Google Agenda em alguns segundos e continua no sistema.'
      );
    }
  });

  test.each([
    {
      acao: 'Publicar',
      row: {},
      titulo: 'Publicar na agenda da organização: Vidas Em Rede, 10/10/2099 09:00?',
      texto: 'O evento é criado no calendário oficial da organização.',
    },
    {
      acao: 'Tirar só do Google',
      row: { gcal_status: 'PUBLISHED' as const, external_event_id: 'asv27' },
      titulo: 'Tirar do Google Agenda: Vidas Em Rede, 10/10/2099 09:00?',
      // Tirar do Google não apaga: diz que o evento fica no sistema (sem mandar a Apoio procurar
      // em Minhas Solicitações, que só lista os eventos de quem está logado).
      texto: 'O evento sai só da agenda da organização e continua no sistema.',
    },
  ])('$acao: a confirmação é um diálogo que cita o evento, abre no Cancelar e devolve o foco', async ({ acao, row, titulo, texto }) => {
    listResponse = pageOf([makeSolic(row)]);
    renderPage();

    const botao = await screen.findByLabelText(new RegExp(`^${acao}: Vidas Em Rede`));
    botao.focus();
    fireEvent.click(botao);

    const dialogo = await screen.findByRole('dialog');
    expect(dialogo).toHaveAccessibleName(titulo);
    expect(dialogo).toHaveTextContent(texto);
    const cancelar = within(dialogo).getByRole('button', { name: 'Cancelar' });
    await waitFor(() => expect(cancelar).toHaveFocus());

    // Cancelar não publica nada e o foco volta ao botão da linha.
    fireEvent.click(cancelar);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(actionCalls()).toHaveLength(0);
    await waitFor(() => expect(botao).toHaveFocus());
  });

  test.each([
    { acao: 'Publicar', row: {}, ok: 'Publicar', emVoo: 'Publicando…' },
    { acao: 'Tirar só do Google', row: { gcal_status: 'PUBLISHED' as const, external_event_id: 'asv27' }, ok: 'Tirar do Google', emVoo: 'Removendo…' },
  ])('$acao confirmado: a linha recarrega sem o botão e o foco vai para a tabela, não para o body', async ({ acao, row, ok, emVoo }) => {
    listResponse = pageOf([makeSolic(row)]);
    // Depois da ação a linha volta em voo (PENDING): sem ação nenhuma, o botão da linha sai do DOM.
    actionResult = () => {
      listResponse = pageOf([makeSolic({ gcal_status: 'PENDING' })]);
      return Promise.resolve({ detail: 'ok', solicitacao_id: 7 });
    };
    renderPage();

    const botao = await screen.findByLabelText(new RegExp(`^${acao}: Vidas Em Rede`));
    botao.focus();
    fireEvent.click(botao);
    const dialogo = await screen.findByRole('dialog');
    fireEvent.click(within(dialogo).getByRole('button', { name: ok }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const linhaEmVoo = await screen.findByText(emVoo);
    expect(botao).not.toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
    expect(document.activeElement?.contains(linhaEmVoo)).toBe(true);
  });

  // Teste E2E de 28/09 (#2069): a tag em voo dizia "Publicando…" também ao atualizar e ao tirar do Google.
  test.each([
    { acao: 'Publicar', row: {}, ok: 'Publicar', emVoo: 'Publicando…' },
    { acao: 'Atualizar no Google', row: { gcal_status: 'PUBLISHED' as const, external_event_id: 'asv27' }, ok: 'Atualizar', emVoo: 'Atualizando…' },
    { acao: 'Tirar só do Google', row: { gcal_status: 'PUBLISHED' as const, external_event_id: 'asv27' }, ok: 'Tirar do Google', emVoo: 'Removendo…' },
  ])('$acao confirmado: a linha em voo diz "$emVoo"', async ({ acao, row, ok, emVoo }) => {
    listResponse = pageOf([makeSolic(row)]);
    actionResult = () => {
      listResponse = pageOf([makeSolic({ ...row, gcal_status: 'PENDING' })]);
      return Promise.resolve({ detail: 'ok', solicitacao_id: 7 });
    };
    renderPage();

    await confirmAction(new RegExp(`^${acao}: Vidas Em Rede`), acao === 'Publicar' ? 'Publicar na agenda' : 'Google Agenda', ok);

    expect(await screen.findByText(emVoo)).toBeInTheDocument();
    if (emVoo !== 'Publicando…') expect(screen.queryByText('Publicando…')).not.toBeInTheDocument();
  });

  test('linha PENDING não oferece ação (publicação em voo)', async () => {
    listResponse = pageOf([makeSolic({ gcal_status: 'PENDING' })]);
    renderPage();
    expect(await screen.findByText('Publicando…')).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Publicar:/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Atualizar no Google:/)).not.toBeInTheDocument();
  });

  test('(h) 403 google_not_connected: recarrega o status e pede para conectar', async () => {
    listResponse = pageOf([makeSolic()]);
    actionResult = () => Promise.reject(apiError(403, { code: 'google_not_connected' }));
    renderPage();

    await confirmAction(/^Publicar: Vidas Em Rede/, 'Publicar na agenda da organização', 'Publicar');

    await waitFor(() => expect(googleHook.fetchStatus).toHaveBeenCalled());
    expect(message.warning).toHaveBeenCalledWith(
      'Sua conta Google não está conectada. Conecte-a para publicar.',
    );
    expect(listCalls()).toHaveLength(1);
  });

  test('(h) 404: avisa que o evento não está mais disponível e recarrega a lista', async () => {
    listResponse = pageOf([makeSolic()]);
    actionResult = () => Promise.reject(apiError(404, { detail: 'Não encontrado.' }));
    renderPage();

    await confirmAction(/^Publicar: Vidas Em Rede/, 'Publicar na agenda da organização', 'Publicar');

    await waitFor(() =>
      expect(message.error).toHaveBeenCalledWith('Este evento não está mais disponível para você.'),
    );
    await waitFor(() => expect(listCalls()).toHaveLength(2));
  });

  test('(h) 409: mostra a mensagem do backend', async () => {
    listResponse = pageOf([makeSolic({ gcal_status: 'PUBLISHED', external_event_id: 'asv27' })]);
    actionResult = () =>
      Promise.reject(apiError(409, { code: 'CONFLICT', detail: 'Evento não está publicado.' }));
    renderPage();

    await confirmAction(/^Tirar só do Google: Vidas Em Rede/, 'Tirar do Google Agenda', 'Tirar do Google');

    await waitFor(() => expect(message.error).toHaveBeenCalledWith('Evento não está publicado.'));
  });

  test('(h) 409 google_calendar_not_configured: mostra a mensagem e recarrega o status', async () => {
    listResponse = pageOf([makeSolic()]);
    actionResult = () =>
      Promise.reject(
        apiError(409, {
          code: 'google_calendar_not_configured',
          detail: 'A agenda da organização ainda não foi configurada no sistema. Avise o Controle.',
        }),
      );
    renderPage();

    await confirmAction(/^Publicar: Vidas Em Rede/, 'Publicar na agenda da organização', 'Publicar');

    await waitFor(() =>
      expect(message.error).toHaveBeenCalledWith(
        'A agenda da organização ainda não foi configurada no sistema. Avise o Controle.',
      ),
    );
    expect(googleHook.fetchStatus).toHaveBeenCalled();
  });

  test('(h) 429: pede para aguardar um minuto', async () => {
    listResponse = pageOf([makeSolic()]);
    actionResult = () => Promise.reject(apiError(429, { detail: 'Request was throttled.' }));
    renderPage();

    await confirmAction(/^Publicar: Vidas Em Rede/, 'Publicar na agenda da organização', 'Publicar');

    await waitFor(() =>
      expect(message.error).toHaveBeenCalledWith('Muitas ações seguidas; aguarde um minuto.'),
    );
  });
});

// B#16: o evento de hoje que já terminou vem na lista; o servidor recusa Publicar e Reenviar dele.
describe('PublicacaoSetorPage — evento que já terminou', () => {
  const PASSADO = { inicio: '2020-01-10T12:00:00Z', fim: '2020-01-10T15:00:00Z' };

  test('Publicar, Tentar de novo e Atualizar ficam desabilitados, com o motivo no nome e no title', async () => {
    listResponse = pageOf([
      makeSolic({ id: 1, projeto_nome: 'Nunca', ...PASSADO }),
      makeSolic({ id: 2, projeto_nome: 'Falhou', gcal_status: 'ERROR', ...PASSADO }),
      makeSolic({ id: 3, projeto_nome: 'Publicado', gcal_status: 'PUBLISHED', external_event_id: 'asv3', ...PASSADO }),
    ]);
    renderPage();

    for (const nome of [/^Publicar: Nunca/, /^Tentar de novo: Falhou/, /^Atualizar no Google: Publicado/]) {
      const botao = await screen.findByLabelText(nome);
      expect(botao).toBeDisabled();
      expect(botao).toHaveAccessibleName(expect.stringContaining('o evento já terminou'));
      expect(botao).toHaveAttribute('title', 'o evento já terminou');
    }
    // Tirar do Google segue: o servidor aceita tirar o evento passado.
    expect(screen.getByLabelText(/^Tirar só do Google: Publicado/)).not.toBeDisabled();
  });

  test('no evento futuro, Publicar segue habilitado e sem o motivo', async () => {
    listResponse = pageOf([makeSolic()]);
    renderPage();
    const botao = await screen.findByLabelText(/^Publicar: Vidas Em Rede/);
    expect(botao).not.toBeDisabled();
    expect(botao).not.toHaveAttribute('title');
  });
});

describe('PublicacaoSetorPage — excluir evento que está no Google (decisão do dono, 27/10)', () => {
  const NO_GOOGLE = { gcal_status: 'PUBLISHED' as const, external_event_id: 'asv27' };

  // Evento sem projeto (17/12/2026): o setor ocupa o lugar do projeto na coluna, nos nomes dos botões e na confirmação.
  const SEM_PROJETO = { projeto: null, projeto_nome: null, gerencia: 7, gerencia_nome: 'Relacionamento', sem_projeto: true };

  test('evento sem projeto: a coluna, os botões e a confirmação de excluir dizem o setor', async () => {
    listResponse = pageOf([makeSolic({ ...SEM_PROJETO, ...NO_GOOGLE, pode_excluir: true })]);
    renderPage();

    expect(await screen.findByText('Sem projeto (Relacionamento)')).toBeInTheDocument();
    expect(screen.getByLabelText('Excluir: Sem projeto (Relacionamento), 10/10/2099 09:00')).toBeInTheDocument();
    expect(screen.getByLabelText('Tirar só do Google: Sem projeto (Relacionamento), 10/10/2099 09:00')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Excluir: Sem projeto (Relacionamento), 10/10/2099 09:00'));
    const dialogo = await screen.findByRole('dialog');
    expect(dialogo).toHaveTextContent(
      '10/10/2099 09:00 · Sobral · Sem projeto (Relacionamento). Ele sai do sistema e do Google Agenda. Não dá para desfazer.',
    );
  });

  test('o antigo sem projeto e sem setor segue com "-" na coluna e "Evento" no nome do botão', async () => {
    listResponse = pageOf([makeSolic({ projeto: null, projeto_nome: null, gerencia: null, gerencia_nome: null, ...NO_GOOGLE, pode_excluir: true })]);
    renderPage();

    expect(await screen.findByLabelText('Excluir: Evento, 10/10/2099 09:00')).toBeInTheDocument();
    expect(screen.queryByText(/Sem projeto/)).not.toBeInTheDocument();
  });

  test('Excluir só aparece na linha que está no Google e que o servidor diz que dá para excluir', async () => {
    listResponse = pageOf([
      makeSolic({ id: 7, projeto_nome: 'Pode Excluir', ...NO_GOOGLE, pode_excluir: true }),
      makeSolic({ id: 8, projeto_nome: 'Sem Poder', ...NO_GOOGLE, pode_excluir: false }),
      makeSolic({ id: 9, projeto_nome: 'Fora do Google', pode_excluir: true }),
      makeSolic({ id: 10, projeto_nome: 'Erro Com Id', gcal_status: 'ERROR', external_event_id: 'asv28', pode_excluir: true }),
      makeSolic({ id: 11, projeto_nome: 'Campo Ausente', ...NO_GOOGLE }),
    ]);
    renderPage();
    await screen.findByText('Pode Excluir');

    expect(screen.getByLabelText(/^Excluir: Pode Excluir, 10\/10\/2099 09:00/)).toHaveTextContent(/^Excluir$/);
    expect(screen.getByLabelText(/^Excluir: Erro Com Id/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Excluir: Sem Poder/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Excluir: Fora do Google/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Excluir: Campo Ausente/)).not.toBeInTheDocument();
    // "Tirar só do Google" continua ao lado: as duas saídas são diferentes.
    expect(screen.getByLabelText(/^Tirar só do Google: Pode Excluir/)).toBeInTheDocument();
  });

  test('sem conexão com o Google, Excluir fica desabilitado como as outras ações', async () => {
    googleHook.status = NOT_CONNECTED;
    listResponse = pageOf([makeSolic({ ...NO_GOOGLE, pode_excluir: true })]);
    renderPage();

    expect(await screen.findByLabelText(/^Excluir: Vidas Em Rede/)).toBeDisabled();
  });

  test.each([
    {
      caso: 'publicado com Meet',
      row: { ...NO_GOOGLE, meet_link: 'https://meet.google.com/abc-defg-hij' },
      texto:
        '10/10/2099 09:00 · Sobral · Vidas Em Rede. Ele sai do sistema e do Google Agenda, junto com o link do Meet. Não dá para desfazer.',
    },
    {
      caso: 'erro (pode não estar lá)',
      row: { gcal_status: 'ERROR' as const, external_event_id: 'asv27' },
      texto: '10/10/2099 09:00 · Sobral · Vidas Em Rede. Ele sai do sistema e do Google Agenda, se estiver lá. Não dá para desfazer.',
    },
  ])('$caso: a confirmação é a de Minhas Solicitações, abre no Cancelar e Cancelar não exclui', async ({ row, texto }) => {
    listResponse = pageOf([makeSolic({ ...row, pode_excluir: true })]);
    renderPage();

    const botao = await screen.findByLabelText(/^Excluir: Vidas Em Rede/);
    botao.focus();
    fireEvent.click(botao);

    const dialogo = await screen.findByRole('dialog');
    expect(within(dialogo).getAllByText('Excluir evento?').length).toBeGreaterThan(0);
    expect(dialogo).toHaveTextContent(texto);
    const cancelar = within(dialogo).getByRole('button', { name: 'Cancelar' });
    await waitFor(() => expect(cancelar).toHaveFocus());
    expect(within(dialogo).getByRole('button', { name: 'Sim, excluir' })).toBeInTheDocument();

    fireEvent.click(cancelar);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(deleteCalls()).toHaveLength(0);
    await waitFor(() => expect(botao).toHaveFocus());
  });

  test('"Sim, excluir" faz UM DELETE do evento, avisa e recarrega a lista; o foco vai para a tabela', async () => {
    listResponse = pageOf([makeSolic({ ...NO_GOOGLE, pode_excluir: true })]);
    deleteResult = () => {
      listResponse = pageOf([]);
      return Promise.resolve(undefined);
    };
    renderPage();

    const botao = await screen.findByLabelText(/^Excluir: Vidas Em Rede/);
    botao.focus();
    fireEvent.click(botao);
    const dialogo = await screen.findByRole('dialog');
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Sim, excluir' }));

    await waitFor(() => expect(deleteCalls()).toHaveLength(1));
    const [url, options] = deleteCalls()[0] ?? [];
    expect(url).toBe('/solicitacoes/7/');
    expect(options).toMatchObject({ method: 'DELETE' });
    await waitFor(() => expect(listCalls()).toHaveLength(2));
    expect(message.success).toHaveBeenCalledWith('Evento excluído do sistema e do Google Agenda.');
    expect(actionCalls()).toHaveLength(0);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(botao).not.toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
  });

  test('recusa do servidor: mostra o motivo dele e a linha fica', async () => {
    listResponse = pageOf([makeSolic({ ...NO_GOOGLE, pode_excluir: true })]);
    const motivo = 'Não foi possível tirar o evento do Google Agenda: nada foi excluído. Tente excluir de novo em alguns minutos.';
    deleteResult = () => Promise.reject(apiError(400, { detail: motivo }));
    renderPage();

    await confirmAction(/^Excluir: Vidas Em Rede/, 'Excluir evento?', 'Sim, excluir');

    await waitFor(() => expect(message.error).toHaveBeenCalledWith(motivo));
    expect(message.success).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/^Excluir: Vidas Em Rede/)).toBeInTheDocument();
    // A recusa pode chegar depois de o Google já ter sido limpo: a lista recarrega para contar a verdade.
    await waitFor(() => expect(listCalls()).toHaveLength(2));
  });

  test('Google desconectado ao excluir: avisa e recarrega o status da conexão', async () => {
    listResponse = pageOf([makeSolic({ ...NO_GOOGLE, pode_excluir: true })]);
    deleteResult = () =>
      Promise.reject(apiError(403, { code: 'google_not_connected', detail: 'Conecte sua conta Google' }));
    renderPage();
    const antes = googleHook.fetchStatus.mock.calls.length;

    await confirmAction(/^Excluir: Vidas Em Rede/, 'Excluir evento?', 'Sim, excluir');

    await waitFor(() => expect(googleHook.fetchStatus.mock.calls.length).toBeGreaterThan(antes));
    expect(message.warning).toHaveBeenCalledWith('Sua conta Google não está conectada. Conecte-a para publicar.');
  });

  test('evento em erro: o aviso de sucesso não afirma que ele estava no Google', async () => {
    listResponse = pageOf([makeSolic({ ...NO_GOOGLE, gcal_status: 'ERROR', external_event_id: null, pode_excluir: true })]);
    deleteResult = () => Promise.resolve(undefined);
    renderPage();

    await confirmAction(/^Excluir: Vidas Em Rede/, 'Excluir evento?', 'Sim, excluir');

    await waitFor(() =>
      expect(message.success).toHaveBeenCalledWith('Evento excluído do sistema e do Google Agenda, se estava lá.'),
    );
  });

  test('a explicação do topo diz a diferença entre tirar só do Google e excluir', async () => {
    // Chave do CON-08 B ligada: a linha diz isso em `cancelar_na_agenda_ligado`.
    listResponse = pageOf([
      makeSolic({
        gcal_status: 'PUBLISHED',
        external_event_id: 'asv27',
        exclui_marcando_cancelado: true,
        cancelar_na_agenda_ligado: true,
      }),
    ]);
    renderPage();
    await screen.findByLabelText(/^Cancelar evento: Vidas Em Rede/);
    const topo = screen.getByText('Publicar na agenda do Google').closest('header') as HTMLElement;
    // Revisão da rodada 2: o Excluir de formação não tira do Google (decisão P2 do dono), e o topo cita o Cancelar evento.
    expect(topo).toHaveTextContent(
      'Tirar só do Google deixa o evento no sistema; Excluir tira dos dois lados, menos o evento de formação, que ' +
        'sai do sistema e fica no Google Agenda com (CANCELADO) no título. Cancelar evento, só no evento de ' +
        'formação, põe (CANCELADO) no título lá e deixa o evento nos dois lados.',
    );
  });

  test('chave do CON-08 B desligada: o topo volta ao texto de antes', async () => {
    listResponse = pageOf([
      makeSolic({
        gcal_status: 'PUBLISHED',
        external_event_id: 'asv27',
        tipo_evento_de_formacao: true,
        exclui_marcando_cancelado: false,
        cancelar_na_agenda_ligado: false,
      }),
    ]);
    renderPage();
    await screen.findByLabelText(/^Tirar só do Google: Vidas Em Rede/);
    const topo = screen.getByText('Publicar na agenda do Google').closest('header') as HTMLElement;
    expect(topo).toHaveTextContent(
      'Tirar só do Google deixa o evento no sistema; Excluir tira dos dois lados.',
    );
    expect(topo).not.toHaveTextContent('(CANCELADO)');
    expect(topo).not.toHaveTextContent('Cancelar evento');
  });

  // Triagem dos baixos: o topo segue a chave (`cancelar_na_agenda_ligado`) e o Excluir de cada linha
  // (`exclui_marcando_cancelado`), não só a formação que estiver na página.
  test('chave desligada com linha já cancelada na agenda: o topo diz que o Excluir dela não tira do Google', async () => {
    listResponse = pageOf([
      makeSolic({
        gcal_status: 'PUBLISHED',
        external_event_id: 'asv27',
        tipo_evento_de_formacao: true,
        cancelado_na_agenda: true,
        exclui_marcando_cancelado: true,
        cancelar_na_agenda_ligado: false,
      }),
    ]);
    renderPage();
    expect(await screen.findByText('Cancelado na agenda')).toBeInTheDocument();
    const topo = screen.getByText('Publicar na agenda do Google').closest('header') as HTMLElement;
    expect(topo).toHaveTextContent(
      'Tirar só do Google deixa o evento no sistema; Excluir tira dos dois lados, menos o evento já cancelado na ' +
        'agenda, que sai do sistema e fica no Google Agenda com (CANCELADO) no título.',
    );
    expect(topo).not.toHaveTextContent('Cancelar evento');
  });

  test('chave ligada sem evento de formação na página: o topo é o mesmo da página com formação', async () => {
    listResponse = pageOf([
      makeSolic({
        gcal_status: 'PUBLISHED',
        external_event_id: 'asv27',
        tipo_evento_de_formacao: false,
        exclui_marcando_cancelado: false,
        cancelar_na_agenda_ligado: true,
      }),
    ]);
    renderPage();
    await screen.findByLabelText(/^Tirar só do Google: Vidas Em Rede/);
    const topo = screen.getByText('Publicar na agenda do Google').closest('header') as HTMLElement;
    expect(topo).toHaveTextContent(
      'Tirar só do Google deixa o evento no sistema; Excluir tira dos dois lados, menos o evento de formação, que ' +
        'sai do sistema e fica no Google Agenda com (CANCELADO) no título. Cancelar evento, só no evento de ' +
        'formação, põe (CANCELADO) no título lá e deixa o evento nos dois lados.',
    );
  });
});

describe('PublicacaoSetorPage — polling (d)', () => {
  // D75: as telas que se atualizam sozinhas consultam a cada 20 a 30 s (5 s fazia a tabela piscar).
  test('o intervalo enquanto há publicação em voo fica entre 20 e 30 s', () => {
    expect(TIMING.PUBLICACAO_PENDENTE_POLL_MS).toBeGreaterThanOrEqual(20_000);
    expect(TIMING.PUBLICACAO_PENDENTE_POLL_MS).toBeLessThanOrEqual(30_000);
  });

  test('o tick do polling é silencioso: a tabela não liga o carregando', async () => {
    vi.useFakeTimers();
    listResponse = pageOf([makeSolic({ gcal_status: 'PENDING' })]);
    const { container } = renderPage();
    await vi.advanceTimersByTimeAsync(0);
    expect(screen.getByText('Vidas Em Rede')).toBeInTheDocument();

    // A carga do tick fica em voo: se ligasse o carregando, o spinner cobriria a tabela.
    fetchAPIMock.mockImplementation((url: string) =>
      isList(url) ? new Promise(() => {}) : Promise.reject(new Error(url)),
    );
    await act(() => vi.advanceTimersByTimeAsync(TIMING.PUBLICACAO_PENDENTE_POLL_MS));
    expect(listCalls()).toHaveLength(2);
    // O Spin do AntD liga num setTimeout (debounce do `delay`): avança para ele aparecer, se fosse ligar.
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(container.querySelector('.ant-spin-spinning')).toBeNull();
  });

  test('429 no tick: o polling pausa, com o aviso de atualização pausada no lugar do toast', async () => {
    vi.useFakeTimers();
    listResponse = pageOf([makeSolic({ gcal_status: 'PENDING' })]);
    renderPage();
    await vi.advanceTimersByTimeAsync(0);

    fetchAPIMock.mockImplementation((url: string) =>
      isList(url)
        ? Promise.reject(Object.assign(apiError(429, { detail: 'Muitas requisições.' }), { retryAfter: 120 }))
        : Promise.reject(new Error(url)),
    );
    await act(() => vi.advanceTimersByTimeAsync(TIMING.PUBLICACAO_PENDENTE_POLL_MS));
    expect(listCalls()).toHaveLength(2);
    expect(screen.getByText('Atualização automática pausada por alguns instantes.')).toBeInTheDocument();
    expect(message.error).not.toHaveBeenCalled();
    expect(screen.getByText('Vidas Em Rede')).toBeInTheDocument();

    // Pausado pelos 120 s do Retry-After: os ticks desse prazo não pedem a lista.
    await act(() => vi.advanceTimersByTimeAsync(TIMING.PUBLICACAO_PENDENTE_POLL_MS * 2));
    expect(listCalls()).toHaveLength(2);
  });

  test('sem linha PENDING não há polling', async () => {
    vi.useFakeTimers();
    listResponse = pageOf([makeSolic({ gcal_status: 'NONE' })]);
    renderPage();
    await vi.advanceTimersByTimeAsync(0);
    expect(listCalls()).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(TIMING.PUBLICACAO_PENDENTE_POLL_MS * 3);

    expect(listCalls()).toHaveLength(1);
  });

  test('com linha PENDING recarrega a cada intervalo e para quando nada mais está PENDING', async () => {
    vi.useFakeTimers();
    listResponse = pageOf([makeSolic({ gcal_status: 'PENDING' })]);
    renderPage();
    await vi.advanceTimersByTimeAsync(0);
    expect(listCalls()).toHaveLength(1);

    // O worker terminou: a próxima carga já vem PUBLISHED.
    listResponse = pageOf([makeSolic({ gcal_status: 'PUBLISHED', external_event_id: 'asv27' })]);
    await vi.advanceTimersByTimeAsync(TIMING.PUBLICACAO_PENDENTE_POLL_MS);
    expect(listCalls()).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(TIMING.PUBLICACAO_PENDENTE_POLL_MS * 3);
    expect(listCalls()).toHaveLength(2);
  });

  // Revisão do item 36: uma falha passageira do polling (rede do celular) trocava a lista certa
  // pelo erro, tirava os botões da linha (o foco caía no body) e a tabela piscava no tick seguinte.
  test('falha de um tick do polling: a lista que estava na tela fica, com um aviso só', async () => {
    vi.useFakeTimers();
    listResponse = pageOf([makeSolic({ gcal_status: 'PENDING' })]);
    renderPage();
    await vi.advanceTimersByTimeAsync(0);
    expect(screen.getByText('Vidas Em Rede')).toBeInTheDocument();

    fetchAPIMock.mockImplementation((url: string) =>
      isList(url) ? Promise.reject(apiError(503, { detail: 'Serviço indisponível.' })) : Promise.reject(new Error(url)),
    );
    await act(() => vi.advanceTimersByTimeAsync(TIMING.PUBLICACAO_PENDENTE_POLL_MS));
    expect(listCalls()).toHaveLength(2);

    expect(screen.queryByText('Não foi possível carregar a lista.')).not.toBeInTheDocument();
    expect(screen.getByText('Vidas Em Rede')).toBeInTheDocument();
    expect(message.error).toHaveBeenCalledWith(expect.objectContaining({ key: expect.any(String) }));
  });
});

// Achado do item 36 (19/10/2026): a tabela rolava na horizontal (scroll.x max-content) e, no
// celular, os botões ficavam fora da tela; a mensagem de erro do Google virava uma linha só.
describe('PublicacaoSetorPage — sem rolagem horizontal', () => {
  /** Títulos das colunas de dados (sem a do botão de expandir). */
  function cabecalhos(): string[] {
    return screen
      .getAllByRole('columnheader')
      .filter((th) => !th.classList.contains('ant-table-row-expand-icon-cell'))
      .map((th) => th.textContent?.trim() ?? '')
      .filter(Boolean);
  }

  test('a 1280 px: o evento (data, projeto, município, Google Agenda) e as ações; sem rolagem nem coluna fixa', async () => {
    listResponse = pageOf([makeSolic({ meet_link: 'https://meet.google.com/abc-defg-hij' })]);
    const { container } = renderPage();
    await screen.findByText('Vidas Em Rede');

    expect(cabecalhos()).toEqual(['Evento', 'Tipo', 'Coordenador', 'Meet', 'Ações']);
    const linha = screen.getByText('Vidas Em Rede').closest('tr') as HTMLElement;
    expect(within(linha).getByText('10/10/2099 09:00')).toBeInTheDocument();
    expect(within(linha).getByText('Sobral')).toBeInTheDocument();
    expect(within(linha).getByText('Não publicado')).toBeInTheDocument();
    expect(container.querySelector('.ant-table-content')?.getAttribute('style') ?? '').not.toMatch(/overflow/);
  });

  test('a 360 px: só o evento e as ações, com rótulo curto; o resto na linha expandida', async () => {
    definirLarguraTela(360);
    listResponse = pageOf([makeSolic({ gcal_status: 'PUBLISHED', external_event_id: 'asv27', pode_excluir: true })]);
    const { container } = renderPage();
    await screen.findByText('Vidas Em Rede');

    expect(cabecalhos()).toEqual(['Evento', 'Ações']);
    expect(container.querySelector('.ant-table-content')?.getAttribute('style') ?? '').not.toMatch(/overflow/);
    const linha = screen.getByText('Vidas Em Rede').closest('tr') as HTMLElement;
    expect(within(linha).getByText('Sobral')).toBeInTheDocument();
    // Texto visível curto; o nome acessível continua completo e começa por ele (WCAG 2.5.3).
    const atualizar = within(linha).getByLabelText(/^Atualizar no Google: Vidas Em Rede/);
    expect(atualizar).toHaveTextContent(/^Atualizar$/);
    // "Remover" sozinho parecia apagar o evento: no celular também diz que só sai do Google.
    expect(within(linha).getByLabelText(/^Tirar só do Google: Vidas Em Rede/)).toHaveTextContent(/^Tirar só do Google$/);
    // Excluir cabe na coluna de 116 px: o botão quebra linha em vez de alargá-la.
    const excluir = within(linha).getByLabelText(/^Excluir: Vidas Em Rede/);
    expect(excluir).toHaveTextContent(/^Excluir$/);
    expect(excluir).toHaveStyle({ whiteSpace: 'normal' });

    fireEvent.click(within(linha).getByRole('button', { name: /^Expandir linha de Vidas Em Rede/ }));
    const expandida = within(document.querySelector<HTMLElement>('.ant-table-expanded-row')!);
    for (const texto of ['Formação', 'Maria Coordenadora']) {
      expect(expandida.getByText(texto)).toBeInTheDocument();
    }
  });

  test('a mensagem de erro do Google quebra linha na célula (não estica a tabela)', async () => {
    const longa = 'O Google recusou o acesso ao calendário da organização. '.repeat(6).trim();
    listResponse = pageOf([makeSolic({ gcal_status: 'ERROR', gcal_last_error: longa })]);
    renderPage();

    const erro = await screen.findByText(longa);
    expect(erro).toHaveStyle({ overflowWrap: 'anywhere', whiteSpace: 'normal' });
  });
});

// CON-08 B: "Cancelar evento" de formação, ao lado do "Tirar só do Google" (decisão do dono, 23/11).
describe('PublicacaoSetorPage — cancelar evento de formação', { timeout: 20000 }, () => {
  const FORMACAO = {
    gcal_status: 'PUBLISHED' as const,
    external_event_id: 'asv27',
    tipo_evento_nome: 'Presencial',
    tipo_evento_de_formacao: true,
    exclui_marcando_cancelado: true,
    cancelar_na_agenda_ligado: true, // a chave do CON-08 B ligada no servidor
  };

  test('o botão fica ao lado do Tirar, confirma num diálogo e faz UM POST em /cancelar-na-agenda/', async () => {
    listResponse = pageOf([makeSolic(FORMACAO)]);
    actionResult = () => {
      listResponse = pageOf([makeSolic({ ...FORMACAO, gcal_status: 'PENDING', cancelado_na_agenda: true })]);
      return Promise.resolve({ detail: 'ok', solicitacao_id: 7 });
    };
    renderPage();

    expect(await screen.findByLabelText(/^Tirar só do Google: Vidas Em Rede/)).toBeInTheDocument();
    const botao = await screen.findByLabelText(/^Cancelar evento: Vidas Em Rede, 10\/10\/2099 09:00/);
    expect(botao).toHaveTextContent(/^Cancelar evento$/);
    fireEvent.click(botao);
    const dialogo = await screen.findByRole('dialog');
    expect(dialogo).toHaveAccessibleName('Cancelar o evento na agenda: Vidas Em Rede, 10/10/2099 09:00?');
    expect(dialogo).toHaveTextContent('(CANCELADO)');
    expect(dialogo).toHaveTextContent('não se edita nem se publica de novo');
    // Desistir é "Voltar": "Cancelar" ao lado de "Sim, cancelar evento" confunde.
    expect(within(dialogo).getByRole('button', { name: 'Voltar' })).toBeInTheDocument();
    expect(within(dialogo).queryByRole('button', { name: 'Cancelar' })).not.toBeInTheDocument();
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Sim, cancelar evento' }));

    await waitFor(() => expect(actionCalls()).toHaveLength(1));
    const [url, options] = actionCalls()[0] ?? [];
    expect(url).toBe('/solicitacoes/7/cancelar-na-agenda/');
    expect(options).toMatchObject({ method: 'POST', body: '{}' });
    expect(await screen.findByText('Cancelando…')).toBeInTheDocument();
    expect(message.success).toHaveBeenCalledWith(
      'Pedido enviado: o título do evento no Google Agenda ganha (CANCELADO) em alguns segundos.',
    );
  });

  test('formação PUBLISHED sem o id do Google: sem Cancelar evento, como sem Tirar (igual à Pré-agenda)', async () => {
    listResponse = pageOf([makeSolic({ ...FORMACAO, external_event_id: null })]);
    renderPage();

    await screen.findByLabelText(/^Atualizar no Google: Vidas Em Rede/);
    expect(screen.queryByLabelText(/^Cancelar evento:/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Tirar só do Google:/)).not.toBeInTheDocument();
  });

  test('evento que não é de formação não tem Cancelar evento', async () => {
    listResponse = pageOf([
      makeSolic({ ...FORMACAO, tipo_evento_de_formacao: false, exclui_marcando_cancelado: false }),
    ]);
    renderPage();

    await screen.findByLabelText(/^Tirar só do Google: Vidas Em Rede/);
    expect(screen.queryByLabelText(/^Cancelar evento:/)).not.toBeInTheDocument();
  });

  test('linha cancelada na agenda: etiqueta e nenhuma ação de Google', async () => {
    listResponse = pageOf([makeSolic({ ...FORMACAO, cancelado_na_agenda: true })]);
    renderPage();

    expect(await screen.findByText('Cancelado na agenda')).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Atualizar no Google:/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Tirar só do Google:/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Cancelar evento:/)).not.toBeInTheDocument();
  });

  test('cancelamento que falhou: "Erro ao cancelar" e só o Cancelar evento, para refazer', async () => {
    listResponse = pageOf([
      makeSolic({ ...FORMACAO, gcal_status: 'ERROR', cancelado_na_agenda: true, gcal_last_error: 'Google fora' }),
    ]);
    renderPage();

    expect(await screen.findByText('Erro ao cancelar')).toBeInTheDocument();
    expect(screen.getByLabelText(/^Cancelar evento: Vidas Em Rede/)).toBeEnabled();
    expect(screen.queryByLabelText(/^Atualizar no Google:/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Tirar só do Google:/)).not.toBeInTheDocument();
  });

  test('evento que já terminou: Cancelar evento segue habilitado, como o Tirar', async () => {
    listResponse = pageOf([makeSolic({ ...FORMACAO, inicio: '2000-01-01T12:00:00Z', fim: '2000-01-01T15:00:00Z' })]);
    renderPage();

    expect(await screen.findByLabelText(/^Cancelar evento: Vidas Em Rede/)).toBeEnabled();
    expect(screen.getByLabelText(/^Atualizar no Google: Vidas Em Rede/)).toBeDisabled();
  });

  test('Excluir de formação diz que o evento fica no Google com (CANCELADO) no título', async () => {
    listResponse = pageOf([makeSolic({ ...FORMACAO, pode_excluir: true })]);
    deleteResult = () => {
      listResponse = pageOf([]);
      return Promise.resolve(undefined);
    };
    renderPage();

    fireEvent.click(await screen.findByLabelText(/^Excluir: Vidas Em Rede/));
    const dialogo = await screen.findByRole('dialog');
    expect(dialogo).toHaveTextContent(
      '10/10/2099 09:00 · Sobral · Vidas Em Rede. Ele sai do sistema e fica no Google Agenda com (CANCELADO) no título. Não dá para desfazer.',
    );
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Sim, excluir' }));

    await waitFor(() => expect(deleteCalls()).toHaveLength(1));
    await waitFor(() =>
      expect(message.success).toHaveBeenCalledWith(
        'Evento excluído do sistema; no Google Agenda ele fica com (CANCELADO) no título.',
      ),
    );
  });

  // Revisão da rodada 3: o caminho que Minhas Solicitações manda seguir na linha já cancelada na agenda. O último
  // caso isola o `cancelado_na_agenda` em `excluirMarcaCancelado` (sem a flag de formação).
  test.each([
    ['PUBLISHED', { gcal_status: 'PUBLISHED' as const }],
    ['ERROR com id (o Cancelar falhou)', { gcal_status: 'ERROR' as const, gcal_last_error: 'Google fora' }],
    ['marcada sem a flag de formação', { gcal_status: 'PUBLISHED' as const, tipo_evento_de_formacao: false }],
    // Marcada quando a chave esteve ligada; desligada depois, o Excluir dela segue marcando: o Cancelar terminou, e o
    // servidor manda `exclui_marcando_cancelado: true`, também em ERROR (triagem dos baixos).
    ['marcada com a chave desligada', { gcal_status: 'PUBLISHED' as const, cancelar_na_agenda_ligado: false }],
    [
      'marcada em ERROR com o Cancelar confirmado e a chave desligada',
      { gcal_status: 'ERROR' as const, gcal_last_error: 'x', cancelar_na_agenda_ligado: false },
    ],
  ])('Excluir de linha já cancelada na agenda (%s): fica no Google com (CANCELADO)', async (_caso, extra) => {
    listResponse = pageOf([makeSolic({ ...FORMACAO, ...extra, cancelado_na_agenda: true, pode_excluir: true })]);
    deleteResult = () => {
      listResponse = pageOf([]);
      return Promise.resolve(undefined);
    };
    renderPage();

    fireEvent.click(await screen.findByLabelText(/^Excluir: Vidas Em Rede/));
    const dialogo = await screen.findByRole('dialog');
    expect(dialogo).toHaveTextContent(
      '10/10/2099 09:00 · Sobral · Vidas Em Rede. Ele sai do sistema e fica no Google Agenda com (CANCELADO) no título. Não dá para desfazer.',
    );
    expect(dialogo).not.toHaveTextContent('do Google Agenda, se estiver lá');
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Sim, excluir' }));

    await waitFor(() => expect(deleteCalls()).toHaveLength(1));
    await waitFor(() =>
      expect(message.success).toHaveBeenCalledWith(
        'Evento excluído do sistema; no Google Agenda ele fica com (CANCELADO) no título.',
      ),
    );
  });

  // P5 (decisão do dono, 24/11/2026): na linha já cancelada na agenda cujo evento sumiu do Google, o servidor apaga a
  // linha e responde 200 com o aviso. A tela mostra o aviso no lugar da mensagem de sucesso.
  test('Excluir de linha já cancelada que o Google não achou mostra o aviso do servidor', async () => {
    const aviso = 'Evento excluído do sistema, mas ele não foi achado no Google Agenda.';
    listResponse = pageOf([makeSolic({ ...FORMACAO, cancelado_na_agenda: true, pode_excluir: true })]);
    deleteResult = () => {
      listResponse = pageOf([]);
      return Promise.resolve({ aviso });
    };
    renderPage();

    fireEvent.click(await screen.findByLabelText(/^Excluir: Vidas Em Rede/));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Sim, excluir' }));

    await waitFor(() => expect(message.warning).toHaveBeenCalledWith(aviso));
    expect(message.success).not.toHaveBeenCalled();
  });

  test('Excluir de formação em ERROR sem id não promete que o evento está no Google', async () => {
    listResponse = pageOf([
      makeSolic({ ...FORMACAO, gcal_status: 'ERROR', external_event_id: null, pode_excluir: true }),
    ]);
    deleteResult = () => {
      listResponse = pageOf([]);
      return Promise.resolve(undefined);
    };
    renderPage();

    fireEvent.click(await screen.findByLabelText(/^Excluir: Vidas Em Rede/));
    const dialogo = await screen.findByRole('dialog');
    expect(dialogo).toHaveTextContent(
      '10/10/2099 09:00 · Sobral · Vidas Em Rede. Ele sai do sistema e, se chegou ao Google Agenda, fica lá com (CANCELADO) no título. Não dá para desfazer.',
    );
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Sim, excluir' }));

    await waitFor(() => expect(deleteCalls()).toHaveLength(1));
    await waitFor(() =>
      expect(message.success).toHaveBeenCalledWith(
        'Evento excluído do sistema; se chegou ao Google Agenda, ele fica lá com (CANCELADO) no título.',
      ),
    );
  });
});

describe('PublicacaoSetorPage — chave do CON-08 B desligada', { timeout: 20000 }, () => {
  const FORMACAO_DESLIGADA = {
    gcal_status: 'PUBLISHED' as const,
    external_event_id: 'asv27',
    tipo_evento_nome: 'Presencial',
    tipo_evento_de_formacao: true,
    exclui_marcando_cancelado: false,
    cancelar_na_agenda_ligado: false,
  };

  test('formação no Google: Tirar só do Google, sem Cancelar evento', async () => {
    listResponse = pageOf([makeSolic(FORMACAO_DESLIGADA)]);
    renderPage();

    expect(await screen.findByLabelText(/^Tirar só do Google: Vidas Em Rede/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Cancelar evento:/)).not.toBeInTheDocument();
  });

  // Revisão da rodada 1 da chave: o Cancelar falhou antes do Google (o título lá não tem a marca). A linha não fica
  // presa: Tirar só do Google e o Excluir tiram o evento de lá, como antes do CON-08 B.
  test('cancelamento que falhou: a etiqueta fica, sem Cancelar evento para refazer, com Tirar só do Google', async () => {
    listResponse = pageOf([
      makeSolic({ ...FORMACAO_DESLIGADA, gcal_status: 'ERROR', cancelado_na_agenda: true, gcal_last_error: 'x' }),
    ]);
    renderPage();

    expect(await screen.findByText('Erro ao cancelar')).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Cancelar evento:/)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/^Tirar só do Google: Vidas Em Rede/)).toBeInTheDocument();
  });

  test('Excluir do cancelamento que falhou tira dos dois lados', async () => {
    listResponse = pageOf([
      makeSolic({
        ...FORMACAO_DESLIGADA,
        gcal_status: 'ERROR',
        cancelado_na_agenda: true,
        gcal_last_error: 'x',
        pode_excluir: true,
      }),
    ]);
    deleteResult = () => {
      listResponse = pageOf([]);
      return Promise.resolve(undefined);
    };
    renderPage();

    fireEvent.click(await screen.findByLabelText(/^Excluir: Vidas Em Rede/));
    const dialogo = await screen.findByRole('dialog');
    expect(dialogo).toHaveTextContent(
      '10/10/2099 09:00 · Sobral · Vidas Em Rede. Ele sai do sistema e do Google Agenda, se estiver lá. Não dá para desfazer.',
    );
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Sim, excluir' }));

    await waitFor(() => expect(deleteCalls()).toHaveLength(1));
    await waitFor(() =>
      expect(message.success).toHaveBeenCalledWith('Evento excluído do sistema e do Google Agenda.'),
    );
  });

  test('Excluir de formação tira dos dois lados, como antes', async () => {
    listResponse = pageOf([makeSolic({ ...FORMACAO_DESLIGADA, pode_excluir: true })]);
    deleteResult = () => {
      listResponse = pageOf([]);
      return Promise.resolve(undefined);
    };
    renderPage();

    fireEvent.click(await screen.findByLabelText(/^Excluir: Vidas Em Rede/));
    const dialogo = await screen.findByRole('dialog');
    expect(dialogo).toHaveTextContent(
      '10/10/2099 09:00 · Sobral · Vidas Em Rede. Ele sai do sistema e do Google Agenda. Não dá para desfazer.',
    );
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Sim, excluir' }));

    await waitFor(() => expect(deleteCalls()).toHaveLength(1));
    await waitFor(() =>
      expect(message.success).toHaveBeenCalledWith('Evento excluído do sistema e do Google Agenda.'),
    );
  });
});

// Evento editado depois de publicado (11/12/2026): quem publica vê "Atualização" e envia com um clique.
describe('PublicacaoSetorPage — atualização pendente', { timeout: 20000 }, () => {
  const PENDENTE = { gcal_status: 'PUBLISHED' as const, external_event_id: 'asv40', atualizacao_pendente: true };
  const filtro = () => screen.getByRole('checkbox', { name: 'Só com atualização pendente' });
  const ultimaBusca = () => new URL(String(listCalls().at(-1)?.[0]), 'https://x').searchParams;

  test('a linha ganha a etiqueta "Atualização" (AA) e o botão "Atualizar na agenda", que envia pelo resync-gcal', async () => {
    listResponse = pageOf([makeSolic({ id: 40, ...PENDENTE })]);
    renderPage();

    const etiqueta = await screen.findByText('Atualização');
    expect(etiqueta).toHaveStyle({ color: '#ad4e00' });
    expect(screen.queryByLabelText(/^Atualizar no Google:/)).not.toBeInTheDocument();
    expect(screen.getByText('Atualizar na agenda')).toBeInTheDocument();

    await confirmAction(/^Atualizar na agenda: Vidas Em Rede/, 'Atualizar na agenda', 'Atualizar');

    await waitFor(() => expect(actionCalls()).toHaveLength(1));
    expect(actionCalls()[0]?.[0]).toBe('/solicitacoes/40/resync-gcal/');
  });

  test('publicado sem edição pendente: sem a etiqueta, e o botão segue "Atualizar no Google"', async () => {
    listResponse = pageOf([makeSolic({ ...PENDENTE, atualizacao_pendente: false })]);
    renderPage();

    expect(await screen.findByLabelText(/^Atualizar no Google: Vidas Em Rede/)).toBeInTheDocument();
    expect(screen.queryByText('Atualização')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Atualizar na agenda:/)).not.toBeInTheDocument();
  });

  test('o filtro busca todas no servidor, da página 1 e sem o corte por data; sem nenhuma, diz isso', async () => {
    listResponse = pageOf([makeSolic()], 45);
    renderPage();
    fireEvent.click(await screen.findByTitle('2'));
    await waitFor(() => expect(ultimaBusca().get('page')).toBe('2'));
    expect(ultimaBusca().has('atualizacao_pendente')).toBe(false);

    listResponse = pageOf([]);
    fireEvent.click(filtro());

    expect(await screen.findByText('Nenhum evento com atualização pendente.')).toBeInTheDocument();
    expect(ultimaBusca().get('atualizacao_pendente')).toBe('true');
    expect(ultimaBusca().get('publishable')).toBe('true');
    expect(ultimaBusca().get('page')).toBe('1');
    // O servidor já tira o que terminou; o corte por início esconderia o evento que começou ontem.
    expect(ultimaBusca().has('date_from')).toBe(false);
  });
});

describe('PublicacaoSetorPage — quem só cria evento sem projeto', () => {
  test('os textos falam dos eventos que a pessoa criou, não dos "do seu setor"', async () => {
    render(
      <MemoryRouter initialEntries={['/solicitacoes/publicacao']}>
        <ComAcesso policies={['create_solicitation_without_project']}>
          <PublicacaoSetorPage />
        </ComAcesso>
      </MemoryRouter>,
    );

    expect(await screen.findByText(/Nenhum evento seu para publicar a partir de hoje/)).toBeInTheDocument();
    expect(screen.getByText(/Eventos sem projeto que você criou, a partir de hoje/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/do seu setor/);
    // Antes de publicar só há o "Publicar": o que vem depois é dito como o que vem depois.
    expect(document.body.textContent).toContain(
      'Depois de publicado, você poderá atualizar, tirar só do Google (o evento fica no sistema) ou excluir (sai ' +
        'dos dois).',
    );
  });
});

// As duas juntas: quem só cria evento sem projeto envia a edição do próprio evento publicado.
describe('PublicacaoSetorPage — evento sem projeto com atualização pendente', { timeout: 20000 }, () => {
  const SEM_PROJETO = {
    id: 40,
    projeto: null,
    projeto_nome: null,
    gerencia_nome: 'Comercial',
    sem_projeto: true,
    gcal_status: 'PUBLISHED' as const,
    external_event_id: 'asv40',
    atualizacao_pendente: true,
  };
  const abre = () =>
    render(
      <MemoryRouter initialEntries={['/solicitacoes/publicacao']}>
        <ComAcesso policies={['create_solicitation_without_project']}>
          <PublicacaoSetorPage />
        </ComAcesso>
      </MemoryRouter>,
    );

  test('a linha diz o setor, ganha "Atualização" e envia pelo resync-gcal', async () => {
    listResponse = pageOf([makeSolic(SEM_PROJETO)]);
    abre();

    expect(await screen.findByText('Atualização')).toBeInTheDocument();
    expect(screen.getByText('Sem projeto (Comercial)')).toBeInTheDocument();
    await confirmAction(/^Atualizar na agenda: Sem projeto \(Comercial\)/, 'Atualizar na agenda', 'Atualizar');

    await waitFor(() => expect(actionCalls()[0]?.[0]).toBe('/solicitacoes/40/resync-gcal/'));
  });

  test('o filtro vazio fala da atualização pendente, não de "nenhum evento seu"', async () => {
    abre();
    await screen.findByText(/Nenhum evento seu para publicar a partir de hoje/);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Só com atualização pendente' }));

    expect(await screen.findByText('Nenhum evento com atualização pendente.')).toBeInTheDocument();
    expect(screen.queryByText(/Nenhum evento seu/)).not.toBeInTheDocument();
  });
});

describe('PublicacaoSetorPage — o que a pessoa lê antes de publicar', () => {
  test('a confirmação diz o município', async () => {
    listResponse = pageOf([makeSolic({ municipio_nome: 'São Sebastião dos Lajedos-CE' })]);
    renderPage();

    fireEvent.click(await screen.findByLabelText(/^Publicar: Vidas Em Rede/));

    expect(await screen.findByRole('dialog')).toHaveTextContent('Município: São Sebastião dos Lajedos-CE');
  });

  test('no celular, projeto e município quebram linha em vez de cortar', async () => {
    definirLarguraTela(390);
    listResponse = pageOf([makeSolic({ municipio_nome: 'São Sebastião dos Lajedos-CE' })]);
    renderPage();

    const municipio = await screen.findByTitle('São Sebastião dos Lajedos-CE');
    expect(municipio).not.toHaveStyle({ whiteSpace: 'nowrap' });
    expect(screen.getByTitle('Vidas Em Rede')).not.toHaveStyle({ whiteSpace: 'nowrap' });
  });

  test('sem link do Meet, a célula mostra "—"', async () => {
    definirLarguraTela(1366);
    listResponse = pageOf([makeSolic({ meet_link: null })]);
    renderPage();

    const linha = (await screen.findByLabelText(/^Publicar: Vidas Em Rede/)).closest('tr')!;
    expect(within(linha).getByText('—')).toBeInTheDocument();
  });
});
