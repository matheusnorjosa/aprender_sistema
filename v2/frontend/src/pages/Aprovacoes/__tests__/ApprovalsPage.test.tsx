/**
 * Tests: ApprovalsPage (fila de aprovações — fluxo SUPER, PA-06)
 *
 * Cobertura (presença/estado, sem dirigir fluxo assíncrono nem Modal.confirm):
 * - Título "Aprovações" + filtros renderizam; polling é o mock (não roda de verdade).
 * - Estado vazio: tabela renderiza sem linhas de ação de aprovar.
 * - Sem permissão (acesso sem a policy): botão "Aprovar" ausente mesmo com pendente.
 * - Com permissão (`access_solicitation_approvals`): botão "Aprovar" presente.
 * - PR B1 (PA-02 segregação): a linha da PRÓPRIA solicitação sai sem checkbox e sem
 *   Aprovar/Reprovar, com a Tag "Sua solicitação" (a de outra pessoa segue normal).
 * - PR 10 (PA-02 segregação por histórico): a linha com `decisao_impedida` (conta do autor
 *   alterada por quem lê, ou evento editado por quem lê) também sai sem checkbox e sem ações.
 *
 * GOTCHA: todo cliente de API que a página dispara no useEffect de mount é
 * mockado (listSolicitacoes, getMyPolicies, getMe) resolvendo com dados vazios/mínimos.
 * Sem isso, o fetch rejeita no jsdom e loga async no teardown do worker →
 * EnvironmentTeardownError, reprovando o CI mesmo com asserts verdes.
 * `usePolling` também é mockado (no-op) para não disparar polling real.
 * A permissão vem do `AcessoContext` (as policies da sessão, como no App): `renderPage(APROVA)`.
 * `computeCapabilities` fica REAL (via `montarAcesso`), exercitando policy → canApprove.
 */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { message, Modal } from 'antd';
import type { ReactNode } from 'react';
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import { MemoryRouter } from 'react-router';
import { AcessoContext, montarAcesso } from '../../../contexts/AcessoContext';
import type { CurrentUser, PaginatedResponse, Solicitacao, SolicitacaoFilters } from '../../../types';

vi.mock('../../../api/solicitacoes', () => ({
  listSolicitacoes: vi.fn(),
  approveSolicitacao: vi.fn(),
  rejectSolicitacao: vi.fn(),
  previewSolicitacao: vi.fn(),
  approveSolicitacoesBatch: vi.fn(),
  rejectSolicitacoesBatch: vi.fn(),
}));

vi.mock('../../../api/me', () => ({
  getMyPolicies: vi.fn(),
}));

vi.mock('../../../api/availability', () => ({
  getMe: vi.fn(),
}));

vi.mock('../../../hooks/usePolling', () => ({
  usePolling: vi.fn(),
}));

// Espião sobre a função real: conta quantas vezes a coluna "Formadores" é desenhada.
vi.mock('../../../utils/participants', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../utils/participants')>();
  return { ...real, formadoresLabel: vi.fn(real.formadoresLabel) };
});

import ApprovalsPage from '../ApprovalsPage';
import {
  approveSolicitacao,
  approveSolicitacoesBatch,
  listSolicitacoes,
  previewSolicitacao,
  rejectSolicitacao,
  rejectSolicitacoesBatch,
} from '../../../api/solicitacoes';
import { getMyPolicies } from '../../../api/me';
import { getMe } from '../../../api/availability';
import { usePolling } from '../../../hooks/usePolling';
import { formadoresLabel } from '../../../utils/participants';

// Tela pesada (AntD + ResponsiveTable): na CI, cerca de 4x mais lenta que local e com cobertura, casos passam dos
// 5 s padrão. Só o limite de tempo muda, nenhuma asserção.
vi.setConfig({ testTimeout: 20_000 });

const pausarPolling = vi.fn();

/** Página vazia (nenhuma solicitação). */
function emptyPage(): PaginatedResponse<Solicitacao> {
  return { count: 0, next: null, previous: null, results: [] };
}

/** Constrói uma solicitação pendente mínima com os campos que a tabela lê. */
function pendingRow(overrides: Partial<Solicitacao> = {}): Solicitacao {
  return {
    id: 1,
    municipio_nome: 'MunicipioTesteAlfa',
    projeto_nome: 'ProjetoTeste',
    coordenador_nome: 'Coordenador Teste',
    tipo: 'FORMACAO',
    encontro: null,
    segmento: null,
    inicio: '2026-08-25T13:00:00Z',
    fim: '2026-08-25T15:00:00Z',
    status: 'pendente',
    participations: [],
    ...overrides,
  } as unknown as Solicitacao;
}

/** Usuário logado mínimo (`/api/me/`). */
function meUser(overrides: Partial<CurrentUser> = {}): CurrentUser {
  return {
    id: 99,
    username: 'aprovadora',
    email: '',
    first_name: 'Aprovadora',
    last_name: 'Teste',
    name: 'Aprovadora Teste',
    groups: [],
    setores: [],
    funcoes: [],
    gerencias: [],
    is_superuser: false,
    is_superintendencia: false,
    can_approve_super: true,
    permissions: [],
    ...overrides,
  };
}

/** Policy que abre a rota e dá Aprovar/Reprovar. */
const APROVA = ['access_solicitation_approvals'];

/**
 * A permissão vem do acesso da sessão (`AcessoContext`, as policies que liberaram a rota),
 * como no App: `policies` é o que `/api/me/policies/` devolveu no login.
 */
function renderPage(policies: readonly string[] = []): ReturnType<typeof render> {
  return render(
    <AcessoContext.Provider value={montarAcesso(policies, null)}>
      <MemoryRouter>
        <ApprovalsPage />
      </MemoryRouter>
    </AcessoContext.Provider>,
  );
}

describe('ApprovalsPage', () => {
  beforeEach(() => {
    vi.mocked(listSolicitacoes).mockResolvedValue(emptyPage());
    vi.mocked(getMyPolicies).mockResolvedValue([]);
    vi.mocked(getMe).mockResolvedValue(meUser());
    vi.mocked(usePolling).mockReturnValue({ pausado: false, pausar: pausarPolling });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  test('renderiza título e filtros; polling não roda de verdade', async () => {
    renderPage();

    expect(
      screen.getByRole('heading', { level: 2, name: 'Aprovações' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('searchbox', { name: 'Buscar solicitações' }),
    ).toBeInTheDocument();

    // A carga inicial usa o cliente mockado (nenhum fetch real dispara).
    await waitFor(() => expect(listSolicitacoes).toHaveBeenCalled());
    // Polling é o mock no-op — wiring presente, sem intervalo real.
    expect(usePolling).toHaveBeenCalled();
  });

  test('estado vazio: tabela renderiza sem ações de aprovação', async () => {
    renderPage();

    await waitFor(() => expect(listSolicitacoes).toHaveBeenCalled());

    expect(screen.getByRole('table')).toBeInTheDocument();
    // Sem pendentes: nenhum botão de aprovar e nenhum contador de pendentes.
    // (o ícone AntD entra no nome acessível, ex.: "check Aprovar" — daí o regex.)
    expect(screen.queryByRole('button', { name: /Aprovar/i })).not.toBeInTheDocument();
    expect(
      screen.queryByText(/solicitações aguardando aprovação/i),
    ).not.toBeInTheDocument();
  });

  test.each([
    [1, '1 solicitação aguardando aprovação'],
    [2, '2 solicitações aguardando aprovação'],
  ])('contador com %i: "%s"', async (count, texto) => {
    vi.mocked(listSolicitacoes).mockResolvedValue({ count, next: null, previous: null, results: [pendingRow()] });
    renderPage();

    await waitFor(() =>
      expect(screen.getByRole('complementary', { name: 'Contador de pendentes' })).toHaveTextContent(texto),
    );
  });

  test('a busca tem largura para a dica inteira', () => {
    renderPage();

    expect(screen.getByRole('searchbox', { name: 'Buscar solicitações' }).closest('.ant-input-search')).toHaveStyle({
      width: '400px',
      maxWidth: '100%',
    });
  });

  // Pedido do dono (03/11/2026): o evento sem compra vai para aprovação e a linha diz isso.
  test('linha sem compra leva a Tag "Sem compra"; a com compra não', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue({
      count: 2,
      next: null,
      previous: null,
      results: [
        pendingRow({ id: 1, municipio_nome: 'MunicipioSemCompra', sem_compra: true }),
        pendingRow({ id: 2, municipio_nome: 'MunicipioComCompra', sem_compra: false }),
      ],
    });
    renderPage(APROVA);

    const semCompra = (await screen.findByText('MunicipioSemCompra')).closest('tr') as HTMLElement;
    expect(within(semCompra).getByText('Sem compra')).toBeInTheDocument();
    const comCompra = screen.getByText('MunicipioComCompra').closest('tr') as HTMLElement;
    expect(within(comCompra).queryByText('Sem compra')).not.toBeInTheDocument();
  });

  test('sem permissão: não exibe "Aprovar" mesmo com solicitação pendente', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [pendingRow()],
    });

    renderPage();

    // Linha renderizou (dado da solicitação visível).
    expect(await screen.findByText('MunicipioTesteAlfa')).toBeInTheDocument();
    // Ação de preview sempre presente; aprovar/reprovar não (sem permissão).
    expect(
      screen.getByRole('button', { name: /Ver prévia do evento/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Aprovar/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Reprovar/i })).not.toBeInTheDocument();
  });

  test('mostra as respostas de acompanhar e de avaliar o formador na linha (05/10/2026)', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue({
      count: 3,
      next: null,
      previous: null,
      results: [
        pendingRow({
          id: 1,
          municipio_nome: 'MunicipioSim',
          coordenador_acompanha: true,
          pretende_avaliar_formador: true,
          formador_avaliado_nome: 'Bruno Formador',
        }),
        pendingRow({ id: 2, municipio_nome: 'MunicipioNao', coordenador_acompanha: false, pretende_avaliar_formador: false }),
        pendingRow({ id: 3, municipio_nome: 'MunicipioAntigo', coordenador_acompanha: false, pretende_avaliar_formador: null }),
      ],
    });

    renderPage();

    const sim = (await screen.findByText('MunicipioSim')).closest('tr') as HTMLElement;
    expect(within(sim).getByText('Acompanha')).toBeInTheDocument();
    expect(within(sim).getByText('Pretende avaliar: Bruno Formador')).toBeInTheDocument();
    const nao = screen.getByText('MunicipioNao').closest('tr') as HTMLElement;
    expect(within(nao).getByText('Não acompanha')).toBeInTheDocument();
    expect(within(nao).getByText('Não pretende avaliar')).toBeInTheDocument();
    const antigo = screen.getByText('MunicipioAntigo').closest('tr') as HTMLElement;
    expect(within(antigo).queryByText(/avaliar/)).not.toBeInTheDocument();
  });

  // Vários coordenadores (03/11/2026): o responsável e os extras (COORD_ACOMPANHA) na mesma linha;
  // a 2ª linha continua sendo a resposta do responsável. Sem extra, igual a antes.
  test('coluna Coordenador(es): responsável + extras; sem extra fica como antes', async () => {
    const extra = { usuario: { id: 7, username: 'beto', first_name: 'Beto', last_name: 'Extra', email: '' }, guest_email: null, guest_nome: null, email: null, role: 'COORD_ACOMPANHA' as const, ch_horas: null, observacao: null };
    const criador = { ...extra, usuario: { ...extra.usuario, id: 8, first_name: 'Quem', last_name: 'Criou' }, role: 'COORDENADOR' as const };
    vi.mocked(listSolicitacoes).mockResolvedValue({
      count: 2,
      next: null,
      previous: null,
      results: [
        pendingRow({ id: 1, municipio_nome: 'MunicipioComExtra', coordenador_nome: 'Rita Resp', coordenador_acompanha: true, participations: [extra, criador] }),
        pendingRow({ id: 2, municipio_nome: 'MunicipioSemExtra', coordenador_nome: 'Sol Sozinha', coordenador_acompanha: false, participations: [criador] }),
      ],
    });

    renderPage();

    const com = (await screen.findByText('MunicipioComExtra')).closest('tr') as HTMLElement;
    expect(screen.getByRole('columnheader', { name: 'Coordenador(es)' })).toBeInTheDocument();
    expect(within(com).getByText('Rita Resp, Beto Extra')).toHaveAttribute('title', 'Rita Resp, Beto Extra');
    expect(within(com).getByText('Responsável acompanha')).toBeInTheDocument();
    expect(within(com).queryByText(/Quem Criou/)).not.toBeInTheDocument();
    const sem = screen.getByText('MunicipioSemExtra').closest('tr') as HTMLElement;
    expect(within(sem).getByText('Sol Sozinha')).toBeInTheDocument();
    expect(within(sem).getByText('Não acompanha')).toBeInTheDocument();
    expect(within(sem).queryByText(/Responsável/)).not.toBeInTheDocument();
  });

  test('com permissão: exibe "Aprovar"/"Reprovar" para solicitação pendente', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [pendingRow()],
    });

    renderPage(APROVA);

    // Espera a LINHA renderizar (query de texto, rápida) e então os botões de ação
    // DENTRO da tabela. canApprove vem de computeCapabilities(policies) real. `findByRole`
    // por nome acessível numa tabela AntD é lento no CI (recomputa o nome de todos os
    // botões a cada poll); escopar na tabela + timeout folgado evita estourar o
    // timeout do teste sob carga (o ícone entra no nome acessível, daí o regex).
    await screen.findByText('MunicipioTesteAlfa');
    const table = screen.getByRole('table');
    const approveBtn = await within(table).findByRole(
      'button',
      { name: /Aprovar/i },
      { timeout: 10000 },
    );
    expect(approveBtn).toBeInTheDocument();
    expect(
      within(table).getByRole('button', { name: /Reprovar/i }),
    ).toBeInTheDocument();
  }, 20000);

  test('a permissão vem do acesso da sessão: falha do /me/policies não some com Aprovar/Reprovar', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue({ count: 1, next: null, previous: null, results: [pendingRow()] });
    // Rede oscilou na 2ª busca das policies: a sessão já tem a policy (foi ela que abriu a rota).
    vi.mocked(getMyPolicies).mockRejectedValue(new Error('Failed to fetch'));

    renderPage(APROVA);

    const linha = (await screen.findByText('MunicipioTesteAlfa')).closest('tr') as HTMLElement;
    expect(await within(linha).findByRole('button', { name: /Aprovar/i }, { timeout: 10000 })).toBeInTheDocument();
    expect(within(linha).getByRole('button', { name: /Reprovar/i })).toBeInTheDocument();
  }, 20000);

  test('linha própria: sem checkbox e sem Aprovar/Reprovar, com a Tag "Sua solicitação"', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue({
      count: 2,
      next: null,
      previous: null,
      results: [
        pendingRow({ id: 1, usuario: 99, municipio_nome: 'MunicipioProprio' }),
        pendingRow({ id: 2, usuario: 5, municipio_nome: 'MunicipioAlheio' }),
      ],
    });
    vi.mocked(getMe).mockResolvedValue(meUser({ id: 99 }));

    renderPage(APROVA);

    const propria = (await screen.findByText('MunicipioProprio')).closest('tr');
    const alheia = screen.getByText('MunicipioAlheio').closest('tr');
    expect(propria).not.toBeNull();
    expect(alheia).not.toBeNull();

    // A alheia segue com checkbox e ações (espera o canApprove chegar).
    await within(alheia as HTMLElement).findByRole('button', { name: /Aprovar/i }, { timeout: 10000 });
    expect(within(alheia as HTMLElement).getByRole('checkbox')).toBeInTheDocument();

    const linha = within(propria as HTMLElement);
    expect(linha.getByText('Sua solicitação')).toBeInTheDocument();
    expect(linha.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(linha.queryByRole('button', { name: /Aprovar/i })).not.toBeInTheDocument();
    expect(linha.queryByRole('button', { name: /Reprovar/i })).not.toBeInTheDocument();
  }, 20000);

  test.each([
    ['conta_alterada', 'Você alterou a conta de quem pediu'],
    ['conta_alterada_pelo_autor', 'Quem pediu alterou a sua conta'],
    ['contas_alteradas_pela_mesma_pessoa', 'A mesma pessoa alterou a sua conta e a de quem pediu'],
    ['editada_pelo_ator', 'Você editou esta solicitação'],
    // Revisão de 03/11: a aprovadora por vínculo vê o NAO_SUPER sem compra, que ela não decide.
    ['fora_do_escopo', 'Fora do que você aprova'],
  ] as const)('PR 10: decisao_impedida=%s sai sem checkbox e sem ações, com a Tag', async (motivo, tag) => {
    vi.mocked(listSolicitacoes).mockResolvedValue({
      count: 2,
      next: null,
      previous: null,
      results: [
        pendingRow({ id: 1, usuario: 5, municipio_nome: 'MunicipioImpedido', decisao_impedida: motivo }),
        pendingRow({ id: 2, usuario: 6, municipio_nome: 'MunicipioLivre', decisao_impedida: null }),
      ],
    });
    vi.mocked(getMe).mockResolvedValue(meUser({ id: 99 }));

    renderPage(APROVA);

    const impedida = (await screen.findByText('MunicipioImpedido')).closest('tr') as HTMLElement;
    const livre = screen.getByText('MunicipioLivre').closest('tr') as HTMLElement;
    await within(livre).findByRole('button', { name: /Aprovar/i }, { timeout: 10000 });
    expect(within(livre).getByRole('checkbox')).toBeInTheDocument();

    const linha = within(impedida);
    expect(linha.getByText(tag)).toBeInTheDocument();
    expect(linha.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(linha.queryByRole('button', { name: /Aprovar/i })).not.toBeInTheDocument();
    expect(linha.queryByRole('button', { name: /Reprovar/i })).not.toBeInTheDocument();
  }, 20000);

  test('PA-02: o superusuário decide a própria (checkbox e Aprovar/Reprovar, sem a Tag)', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [pendingRow({ id: 1, usuario: 99, municipio_nome: 'MunicipioProprio' })],
    });
    vi.mocked(getMe).mockResolvedValue(meUser({ id: 99, is_superuser: true }));

    renderPage(APROVA);

    const linha = within((await screen.findByText('MunicipioProprio')).closest('tr') as HTMLElement);
    await linha.findByRole('button', { name: /Aprovar/i }, { timeout: 10000 });
    expect(linha.getByRole('button', { name: /Reprovar/i })).toBeInTheDocument();
    expect(linha.getByRole('checkbox')).toBeInTheDocument();
    expect(linha.queryByText('Sua solicitação')).not.toBeInTheDocument();
  }, 20000);
  // ------------------------------------------------------------------
  // Mapa de acesso 02/10 (P6): paginação de verdade no servidor e ordem
  // "de hoje em diante, do mais próximo ao mais distante".
  // ------------------------------------------------------------------

  /** `n` pendentes de outra pessoa, ids a partir de `primeiroId`. */
  function pagina(n: number, count: number, primeiroId = 1): PaginatedResponse<Solicitacao> {
    return {
      count,
      next: null,
      previous: null,
      results: Array.from({ length: n }, (_, i) =>
        pendingRow({ id: primeiroId + i, usuario: 5, municipio_nome: `Municipio${primeiroId + i}` })),
    };
  }

  /** Último filtro enviado ao servidor. */
  function ultimoFiltro(): SolicitacaoFilters {
    const calls = vi.mocked(listSolicitacoes).mock.calls;
    return calls[calls.length - 1]?.[0] ?? {};
  }

  test('pede a primeira página ao servidor, do evento mais próximo para o mais distante', async () => {
    renderPage();

    await waitFor(() => expect(listSolicitacoes).toHaveBeenCalled());
    expect(listSolicitacoes).toHaveBeenCalledWith(expect.objectContaining({
      // O NAO_SUPER pendente é o sem compra (03/11/2026): entra na fila.
      flow: 'SUPER,NAO_SUPER',
      status: 'pendente',
      ordering: 'proximidade',
      page: 1,
      page_size: 20,
    }));
  });

  test('Aprovadas e Reprovadas pedem o SUPER e o que teve decisão de pessoa (sem o auto-aprovado)', async () => {
    renderPage();
    await waitFor(() => expect(ultimoFiltro()).toMatchObject({ flow: 'SUPER,NAO_SUPER', status: 'pendente' }));

    for (const [rotulo, status] of [['Aprovadas', 'aprovado'], ['Reprovadas', 'reprovado']] as const) {
      fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Filtrar por status' }));
      fireEvent.click(await screen.findByTitle(rotulo));
      await waitFor(() => expect(ultimoFiltro()).toMatchObject({ com_decisao: true, status }));
      expect(ultimoFiltro().flow).toBeUndefined();
    }
  });

  test('trocar de página busca a página no servidor e limpa a seleção', async () => {
    vi.mocked(listSolicitacoes).mockImplementation((filters = {}) =>
      Promise.resolve(filters.page === 2 ? pagina(20, 45, 21) : pagina(20, 45)));

    renderPage(APROVA);

    const linha = (await screen.findByText('Municipio1')).closest('tr') as HTMLElement;
    fireEvent.click(await within(linha).findByRole('checkbox', {}, { timeout: 10000 }));
    expect(await screen.findByText(/1 solicitação\(ões\) selecionada\(s\)/)).toBeInTheDocument();

    fireEvent.click(screen.getByTitle('2'));

    await waitFor(() => expect(ultimoFiltro()).toEqual(expect.objectContaining({ page: 2, page_size: 20 })));
    expect(await screen.findByText('Municipio21')).toBeInTheDocument();
    expect(screen.queryByText(/selecionada\(s\)/)).not.toBeInTheDocument();
  }, 20000);

  test('buscar volta para a página 1 e manda a busca ao servidor', async () => {
    vi.mocked(listSolicitacoes).mockImplementation((filters = {}) =>
      Promise.resolve(filters.page === 2 ? pagina(20, 45, 21) : pagina(20, 45)));

    renderPage();

    await screen.findByText('Municipio1');
    fireEvent.click(screen.getByTitle('2'));
    await screen.findByText('Municipio21');

    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar solicitações' }), { target: { value: 'sobral' } });

    await waitFor(() => expect(ultimoFiltro()).toEqual(expect.objectContaining({ q: 'sobral', page: 1 })));
  }, 20000);

  test('busca espera a pessoa parar de digitar: uma consulta só, com o texto final (DEF-01)', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(2, 2));

    renderPage();
    await screen.findByText('Municipio1');

    const caixa = screen.getByRole('searchbox', { name: 'Buscar solicitações' });
    fireEvent.change(caixa, { target: { value: 's' } });
    fireEvent.change(caixa, { target: { value: 'so' } });
    fireEvent.change(caixa, { target: { value: 'sob' } });

    await waitFor(() => expect(ultimoFiltro()).toEqual(expect.objectContaining({ q: 'sob' })));
    const buscas = vi.mocked(listSolicitacoes).mock.calls.map((c) => c[0]?.q).filter(Boolean);
    expect(buscas).toEqual(['sob']);
  }, 20000);

  test('oferece 20, 50 e 100 por página (o lote do servidor aceita até 100)', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(20, 45));

    renderPage();

    await screen.findByText('Municipio1');
    const seletor = document.querySelector('.ant-pagination-options .ant-select-selector');
    expect(seletor).not.toBeNull();
    fireEvent.mouseDown(seletor as Element);

    const opcoes = await waitFor(() => {
      const itens = Array.from(document.querySelectorAll('.ant-select-item-option'));
      expect(itens).toHaveLength(3);
      return itens;
    });
    expect(opcoes.map((o) => o.textContent?.replace(/\D/g, ''))).toEqual(['20', '50', '100']);

    fireEvent.click(opcoes[2] as Element);
    await waitFor(() => expect(ultimoFiltro()).toEqual(expect.objectContaining({ page: 1, page_size: 100 })));
  }, 20000);

  test('página que deixou de existir (404) volta para a anterior, sem mensagem de erro', async () => {
    const erro = vi.spyOn(message, 'error');
    let pagina2Existe = true;
    vi.mocked(listSolicitacoes).mockImplementation((filters = {}) => {
      if (filters.page === 2) {
        return pagina2Existe
          ? Promise.resolve(pagina(1, 21, 21))
          : Promise.reject(Object.assign(new Error('Página inválida.'), { status: 404 }));
      }
      return Promise.resolve(pagina(20, pagina2Existe ? 21 : 20));
    });

    renderPage();

    await screen.findByText('Municipio1');
    fireEvent.click(screen.getByTitle('2'));
    await screen.findByText('Municipio21');

    // Outra pessoa decide o último item da última página; o polling recarrega a página 2.
    pagina2Existe = false;
    const recarregar = vi.mocked(usePolling).mock.calls[0]?.[0];
    await act(async () => { await recarregar?.(); });

    await waitFor(() => expect(ultimoFiltro()).toEqual(expect.objectContaining({ page: 1 })));
    expect(await screen.findByText('Municipio1')).toBeInTheDocument();
    expect(erro).not.toHaveBeenCalled();
    erro.mockRestore();
  }, 20000);

  test('polling tira da seleção o item que saiu da lista (sem chave órfã)', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(2, 2));

    renderPage(APROVA);

    const linha = (await screen.findByText('Municipio2')).closest('tr') as HTMLElement;
    fireEvent.click(await within(linha).findByRole('checkbox', {}, { timeout: 10000 }));
    expect(await screen.findByText(/1 solicitação\(ões\) selecionada\(s\)/)).toBeInTheDocument();

    // Outra pessoa decidiu o item 2: a recarga não o traz mais.
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(1, 1));
    const recarregar = vi.mocked(usePolling).mock.calls[0]?.[0];
    await act(async () => { await recarregar?.(); });

    await waitFor(() => expect(screen.queryByText('Municipio2')).not.toBeInTheDocument());
    expect(screen.queryByText(/selecionada\(s\)/)).not.toBeInTheDocument();
  }, 20000);

  test('resposta mais lenta que o polling ainda aparece (o tick não descarta a carga em voo)', async () => {
    // Rede lenta: a carga do mount só responde depois do tick de 5 s.
    let responder: (dados: PaginatedResponse<Solicitacao>) => void = () => undefined;
    vi.mocked(listSolicitacoes)
      .mockReset()
      .mockReturnValueOnce(new Promise((resolve) => { responder = resolve; }))
      .mockReturnValue(new Promise(() => undefined));

    renderPage();
    await waitFor(() => expect(listSolicitacoes).toHaveBeenCalledTimes(1));

    const tick = vi.mocked(usePolling).mock.calls[0]?.[0];
    await act(async () => { void tick?.(); });
    await act(async () => { responder(pagina(1, 1)); });

    expect(await screen.findByText('Municipio1')).toBeInTheDocument();
    expect(listSolicitacoes).toHaveBeenCalledTimes(1);
  }, 20000);

  test('trocar de página com carga em voo busca a página nova (latest-wins continua valendo)', async () => {
    let responder: (dados: PaginatedResponse<Solicitacao>) => void = () => undefined;
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(20, 45));

    renderPage();
    await screen.findByText('Municipio1');

    // Um tick fica em voo; a troca de página não espera por ele e a resposta dele é descartada.
    vi.mocked(listSolicitacoes).mockReturnValueOnce(new Promise((resolve) => { responder = resolve; }));
    const tick = vi.mocked(usePolling).mock.calls[0]?.[0];
    await act(async () => { void tick?.(); });
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(20, 45, 21));
    fireEvent.click(await screen.findByTitle('2'));

    expect(await screen.findByText('Municipio21')).toBeInTheDocument();
    await act(async () => { responder(pagina(20, 45)); });
    expect(screen.getByText('Municipio21')).toBeInTheDocument();
    expect(screen.queryByText('Municipio1')).not.toBeInTheDocument();
  }, 20000);
  // ------------------------------------------------------------------
  // Liberação 2026-10: intervalo, atualização sem piscar e pausa por 429.
  // ------------------------------------------------------------------

  test('polling a cada 20 s e sem busca dupla no mount (a carga inicial é da página)', async () => {
    renderPage();
    await waitFor(() => expect(listSolicitacoes).toHaveBeenCalledTimes(1));

    expect(vi.mocked(usePolling).mock.calls[0]?.[1]).toEqual(
      expect.objectContaining({ intervalMs: 20_000, immediate: false }),
    );
  });

  test('atualização em segundo plano não mostra carregamento e mantém a lista na tela', async () => {
    let responder: (dados: PaginatedResponse<Solicitacao>) => void = () => undefined;
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(2, 2));

    const { container } = renderPage();
    await screen.findByText('Municipio1');
    await waitFor(() => expect(container.querySelector('.ant-spin-spinning')).toBeNull());

    vi.mocked(listSolicitacoes).mockReturnValueOnce(new Promise((resolve) => { responder = resolve; }));
    const tick = vi.mocked(usePolling).mock.calls[0]?.[0];
    await act(async () => { void tick?.(); });

    // O Spin do antd liga com um setTimeout: dá tempo de ele aparecer antes de conferir.
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
    // Carga em voo: nada de spinner; os dados antigos continuam na tela.
    expect(container.querySelector('.ant-spin-spinning')).toBeNull();
    expect(screen.getByText('Municipio1')).toBeInTheDocument();

    await act(async () => { responder(pagina(3, 3)); });
    expect(await screen.findByText('Municipio3')).toBeInTheDocument();
  }, 20000);

  test('atualização em segundo plano com os mesmos dados não redesenha a tabela', async () => {
    vi.mocked(listSolicitacoes).mockImplementation(() => Promise.resolve(pagina(2, 2)));

    renderPage();
    await screen.findByText('Municipio2');
    await waitFor(() => expect(getMe).toHaveBeenCalled());
    await act(async () => { await Promise.resolve(); });
    const desenhosAntes = vi.mocked(formadoresLabel).mock.calls.length;

    const tick = vi.mocked(usePolling).mock.calls[0]?.[0];
    await act(async () => { await tick?.(); });

    expect(listSolicitacoes).toHaveBeenCalledTimes(2);
    expect(vi.mocked(formadoresLabel).mock.calls.length).toBe(desenhosAntes);
  }, 20000);

  test('429 na atualização: pausa o polling pelo Retry-After, sem mensagem de erro', async () => {
    const erro = vi.spyOn(message, 'error');
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(1, 1));

    renderPage();
    await screen.findByText('Municipio1');

    vi.mocked(listSolicitacoes).mockRejectedValue(
      Object.assign(new Error('Limite excedido.'), { status: 429, retryAfter: 30 }),
    );
    const tick = vi.mocked(usePolling).mock.calls[0]?.[0];
    await act(async () => { await tick?.(); });

    expect(pausarPolling).toHaveBeenCalledWith(30_000);
    expect(erro).not.toHaveBeenCalled();
    expect(screen.getByText('Municipio1')).toBeInTheDocument();
  }, 20000);

  test('polling pausado mostra UM aviso discreto (role=status)', async () => {
    vi.mocked(usePolling).mockReturnValue({ pausado: true, pausar: pausarPolling });

    renderPage();

    const avisos = await screen.findAllByText('Atualização automática pausada por alguns instantes.');
    expect(avisos).toHaveLength(1);
    expect(avisos[0]?.closest('[role="status"]')).not.toBeNull();
  });

  const LISTA_NAO_CARREGOU = /Não foi possível carregar agora/;
  const erro429 = (): Error => Object.assign(new Error('Limite excedido.'), { status: 429 });

  test('429 na primeira carga: diz que a lista não carregou (role=alert) e pausa o polling', async () => {
    vi.mocked(listSolicitacoes).mockRejectedValue(erro429());

    renderPage();

    const aviso = await screen.findByText(LISTA_NAO_CARREGOU);
    expect(aviso.closest('[role="alert"]')).not.toBeNull();
    expect(pausarPolling).toHaveBeenCalledWith(60_000);
  });

  test('429 em carga pedida pela pessoa (busca): avisa que a tela pode não corresponder; some quando carrega', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(1, 1));
    renderPage();
    await screen.findByText('Municipio1');
    expect(screen.queryByText(LISTA_NAO_CARREGOU)).not.toBeInTheDocument();

    vi.mocked(listSolicitacoes).mockRejectedValue(erro429());
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar solicitações' }), { target: { value: 'sobral' } });
    expect(await screen.findByText(LISTA_NAO_CARREGOU)).toBeInTheDocument();

    // Fim da pausa: o polling busca de novo e a carga atende o filtro pedido.
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(1, 1));
    const tick = vi.mocked(usePolling).mock.calls[0]?.[0];
    await act(async () => { await tick?.(); });
    expect(screen.queryByText(LISTA_NAO_CARREGOU)).not.toBeInTheDocument();
  }, 20000);

  test('429 só na atualização em segundo plano não mostra o aviso de carga que falhou', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(1, 1));
    renderPage();
    await screen.findByText('Municipio1');

    vi.mocked(listSolicitacoes).mockRejectedValue(erro429());
    const tick = vi.mocked(usePolling).mock.calls[0]?.[0];
    await act(async () => { await tick?.(); });

    expect(pausarPolling).toHaveBeenCalledWith(60_000);
    expect(screen.queryByText(LISTA_NAO_CARREGOU)).not.toBeInTheDocument();
  }, 20000);

  // Achado do item 36 (19/10/2026): lista que não carregou não é "Não há dados".
  test('falha ao carregar: o motivo e "Tentar de novo" no lugar das linhas, não o vazio', async () => {
    vi.mocked(listSolicitacoes).mockRejectedValue(Object.assign(new Error('Erro interno do servidor.'), { status: 500 }));

    renderPage(APROVA);

    const aviso = await screen.findByText('Não foi possível carregar a lista.');
    expect(screen.getByText('Erro interno do servidor.')).toBeInTheDocument();
    expect(screen.queryByText('Não há dados')).not.toBeInTheDocument();
    expect(aviso.closest('[role="alert"]')).not.toBeNull();

    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(1, 1));
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));

    expect(await screen.findByText('Municipio1')).toBeInTheDocument();
    expect(screen.queryByText('Não foi possível carregar a lista.')).not.toBeInTheDocument();
  }, 20000);

  test('vazio de verdade diz que não há solicitação aguardando aprovação', async () => {
    renderPage(APROVA);

    expect(await screen.findByText('Nenhuma solicitação aguardando aprovação.')).toBeInTheDocument();
    expect(screen.queryByText('Não foi possível carregar a lista.')).not.toBeInTheDocument();
  });

  // ------------------------------------------------------------------
  // Mapa de acesso 02/10 (P9): o erro ao aprovar diz quem e por quê.
  // ------------------------------------------------------------------

  /**
   * Modal.confirm/Modal.error são estáticos e não montam no jsdom deste projeto: o teste
   * espia a chamada (padrão das telas AdminDAT) e dispara o `onOk` à mão.
   */
  const semModal = (): { destroy: () => void; update: () => void } => ({ destroy: vi.fn(), update: vi.fn() });

  async function confirmar(spy: ReturnType<typeof vi.spyOn>): Promise<void> {
    await waitFor(() => expect(spy).toHaveBeenCalled());
    const config = spy.mock.calls[0]?.[0] as { onOk?: () => Promise<void> };
    await act(async () => { await config.onOk?.(); });
  }

  const DETALHE_CONFLITO = 'Não é possível aprovar a solicitação: Bruno Formador tem outro evento aprovado neste horário.';
  const BLOQUEADOS = [
    {
      usuario_id: 7,
      usuario_nome: 'Bruno Formador',
      conflicts: [{ code: 'X' as const, title: 'Sobreposição', detail: 'Conflita com evento aprovado #5 (15:00 10/03–17:00 10/03)', ref_id: 5 }],
    },
  ];

  test('lote com erros lista o evento e o motivo de cada um', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(2, 2));
    vi.mocked(approveSolicitacoesBatch).mockResolvedValue({
      approved: 1,
      errors: [
        { id: 2, code: 'availability_conflict', detail: DETALHE_CONFLITO, blocked_participants: BLOQUEADOS },
        { id: 77, detail: 'Solicitação não encontrada' },
      ],
    });

    renderPage(APROVA);

    for (const municipio of ['Municipio1', 'Municipio2']) {
      const linha = (await screen.findByText(municipio)).closest('tr') as HTMLElement;
      fireEvent.click(await within(linha).findByRole('checkbox', {}, { timeout: 10000 }));
    }
    const confirmacao = vi.spyOn(Modal, 'confirm').mockImplementation(semModal);
    fireEvent.click(await screen.findByRole('button', { name: /Aprovar Selecionadas/ }));
    await confirmar(confirmacao);

    const aviso = await screen.findByRole('status');
    expect(within(aviso).getByText('2 solicitação(ões) não foram aprovadas')).toBeInTheDocument();
    // Evento (data e hora · município · projeto) + motivo; o que não está na tela vai pelo número.
    expect(within(aviso).getByText(/25\/08\/2026 10:00 · Municipio2 · ProjetoTeste/)).toBeInTheDocument();
    expect(within(aviso).getByText(/tem outro evento aprovado neste horário/)).toBeInTheDocument();
    expect(within(aviso).getByText(/Solicitação #77/)).toBeInTheDocument();
    expect(within(aviso).getByText(/Solicitação não encontrada/)).toBeInTheDocument();
  }, 30000);

  test('aprovar um com conflito de agenda mostra quem e por quê', async () => {
    const erro = vi.spyOn(message, 'error');
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(1, 1));
    vi.mocked(approveSolicitacao).mockRejectedValue(Object.assign(new Error(DETALHE_CONFLITO), {
      status: 400,
      response: {
        status: 400,
        data: { code: 'availability_conflict', detail: DETALHE_CONFLITO, errors: { blocked_participants: BLOQUEADOS } },
      },
    }));

    renderPage(APROVA);

    const linha = (await screen.findByText('Municipio1')).closest('tr') as HTMLElement;
    const confirmacao = vi.spyOn(Modal, 'confirm').mockImplementation(semModal);
    const modalDeErro = vi.spyOn(Modal, 'error').mockImplementation(semModal);
    fireEvent.click(await within(linha).findByRole('button', { name: /Aprovar/ }, { timeout: 10000 }));
    await confirmar(confirmacao);

    expect(modalDeErro).toHaveBeenCalledTimes(1);
    const modal = modalDeErro.mock.calls[0]?.[0];
    expect(modal?.title).toBe('Não foi possível aprovar');
    render(<>{modal?.content}</>);
    expect(screen.getByText(DETALHE_CONFLITO)).toBeInTheDocument();
    expect(screen.getByText('Bruno Formador')).toBeInTheDocument();
    expect(screen.getByText('Sobreposição')).toBeInTheDocument();
    expect(screen.getByText(/Reprove a solicitação ou peça a quem criou/)).toBeInTheDocument();
    expect(erro).not.toHaveBeenCalled();
    erro.mockRestore();
  }, 30000);

  // Achado do item 36 (19/10/2026): a decisão não se desfaz, então a confirmação diz qual é o
  // evento e começa no Cancelar (ux-principios: ação destrutiva começa no Cancelar e cita o nome).
  const EVENTO_1 = '25/08/2026 10:00 · Municipio1 · ProjetoTeste';

  test('Aprovar de uma linha: o botão e a confirmação citam o evento, e o foco abre no Cancelar', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(1, 1));

    renderPage(APROVA);

    await screen.findByText('Municipio1');
    const confirmacao = vi.spyOn(Modal, 'confirm').mockImplementation(semModal);
    fireEvent.click(await screen.findByRole('button', { name: `Aprovar: ${EVENTO_1}` }, { timeout: 10000 }));

    await waitFor(() => expect(confirmacao).toHaveBeenCalledTimes(1));
    const config = confirmacao.mock.calls[0]?.[0];
    expect(config).toMatchObject({ autoFocusButton: 'cancel', title: 'Confirmar aprovação' });
    render(<>{config?.content}</>);
    expect(screen.getByText(EVENTO_1, { exact: false })).toBeInTheDocument();
  }, 30000);

  // ------------------------------------------------------------------
  // 17/12/2026: Reprovar pede o MOTIVO, no individual e no lote.
  // ------------------------------------------------------------------

  const MOTIVO = 'Troque o formador: ele já tem outro compromisso nesse dia.';

  async function abrirReprovacaoDe(municipio: string, nomeDoBotao: string): Promise<HTMLElement> {
    const linha = (await screen.findByText(municipio)).closest('tr') as HTMLElement;
    fireEvent.click(await within(linha).findByRole('button', { name: nomeDoBotao }, { timeout: 10000 }));
    return await screen.findByRole('dialog');
  }

  test('Reprovar de uma linha: a caixa cita o evento e pede o motivo, com contador', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(1, 1));
    const confirmacao = vi.spyOn(Modal, 'confirm').mockImplementation(semModal);
    renderPage(APROVA);

    const caixa = await abrirReprovacaoDe('Municipio1', `Reprovar: ${EVENTO_1}`);

    expect(within(caixa).getByText('Confirmar reprovação')).toBeInTheDocument();
    expect(within(caixa).getByText(EVENTO_1, { exact: false })).toBeInTheDocument();
    const campo = within(caixa).getByRole('textbox', { name: /Motivo da reprovação/ });
    expect(campo).toBeRequired();
    expect(campo).not.toBeInvalid();
    expect(within(caixa).getByText('0 / 500')).toBeInTheDocument();
    expect(confirmacao).not.toHaveBeenCalled();
    expect(rejectSolicitacao).not.toHaveBeenCalled();
  }, 30000);

  test('Reprovar sem motivo: o erro fica ligado à caixa e nada é enviado', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(1, 1));
    renderPage(APROVA);

    const caixa = await abrirReprovacaoDe('Municipio1', `Reprovar: ${EVENTO_1}`);
    fireEvent.change(within(caixa).getByRole('textbox', { name: /Motivo da reprovação/ }), { target: { value: '   ' } });
    fireEvent.click(within(caixa).getByRole('button', { name: 'Reprovar' }));

    const alerta = await within(caixa).findByRole('alert');
    expect(alerta).toHaveTextContent('Informe o motivo da reprovação.');
    const campo = within(caixa).getByRole('textbox', { name: /Motivo da reprovação/ });
    expect(campo).toBeInvalid();
    expect(campo.getAttribute('aria-describedby')).toContain(alerta.id);
    expect(rejectSolicitacao).not.toHaveBeenCalled();
  }, 30000);

  test('Reprovar com motivo: envia o texto sem as pontas em branco e fecha a caixa', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(1, 1));
    vi.mocked(rejectSolicitacao).mockResolvedValue({} as Solicitacao);
    const sucesso = vi.spyOn(message, 'success');
    renderPage(APROVA);

    const caixa = await abrirReprovacaoDe('Municipio1', `Reprovar: ${EVENTO_1}`);
    fireEvent.change(within(caixa).getByRole('textbox', { name: /Motivo da reprovação/ }), { target: { value: `  ${MOTIVO}\n` } });
    fireEvent.click(within(caixa).getByRole('button', { name: 'Reprovar' }));

    await waitFor(() => expect(rejectSolicitacao).toHaveBeenCalledWith(1, MOTIVO));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(sucesso).toHaveBeenCalledWith('Solicitação reprovada.');
    sucesso.mockRestore();
  }, 30000);

  test('Reprovar recusado pelo servidor: a caixa segue aberta com o texto e a mensagem', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(1, 1));
    vi.mocked(rejectSolicitacao).mockRejectedValue(new Error('Solicitação já está reprovada.'));
    renderPage(APROVA);

    const caixa = await abrirReprovacaoDe('Municipio1', `Reprovar: ${EVENTO_1}`);
    fireEvent.change(within(caixa).getByRole('textbox', { name: /Motivo da reprovação/ }), { target: { value: MOTIVO } });
    fireEvent.click(within(caixa).getByRole('button', { name: 'Reprovar' }));

    expect(await within(caixa).findByRole('alert')).toHaveTextContent('Solicitação já está reprovada.');
    expect(within(caixa).getByRole('textbox', { name: /Motivo da reprovação/ })).toHaveValue(MOTIVO);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  }, 30000);

  test('Cancelar a caixa do motivo não reprova', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(1, 1));
    renderPage(APROVA);

    const caixa = await abrirReprovacaoDe('Municipio1', `Reprovar: ${EVENTO_1}`);
    fireEvent.click(within(caixa).getByRole('button', { name: 'Cancelar' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(rejectSolicitacao).not.toHaveBeenCalled();
  }, 30000);

  // WCAG 2.4.3: o foco entra no campo do motivo e, ao fechar, volta a quem abriu (ou, se reprovou, à lista).
  test('Reprovar: o foco abre no campo do motivo', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(1, 1));
    renderPage(APROVA);

    const caixa = await abrirReprovacaoDe('Municipio1', `Reprovar: ${EVENTO_1}`);

    await waitFor(() => expect(within(caixa).getByRole('textbox', { name: /Motivo da reprovação/ })).toHaveFocus());
  }, 30000);

  test('Cancelar a caixa do motivo devolve o foco ao botão Reprovar da linha', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(1, 1));
    renderPage(APROVA);

    const linha = (await screen.findByText('Municipio1')).closest('tr') as HTMLElement;
    const botao = await within(linha).findByRole('button', { name: `Reprovar: ${EVENTO_1}` }, { timeout: 10000 });
    botao.focus();
    fireEvent.click(botao);
    const caixa = await screen.findByRole('dialog');
    await waitFor(() => expect(within(caixa).getByRole('textbox', { name: /Motivo da reprovação/ })).toHaveFocus());
    fireEvent.click(within(caixa).getByRole('button', { name: 'Cancelar' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(botao).toHaveFocus();
  }, 30000);

  test('Reprovar com motivo leva o foco à lista, não ao botão que some', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(1, 1));
    vi.mocked(rejectSolicitacao).mockResolvedValue({} as Solicitacao);
    renderPage(APROVA);

    const linha = (await screen.findByText('Municipio1')).closest('tr') as HTMLElement;
    const botao = await within(linha).findByRole('button', { name: `Reprovar: ${EVENTO_1}` }, { timeout: 10000 });
    botao.focus();
    fireEvent.click(botao);
    const caixa = await screen.findByRole('dialog');
    fireEvent.change(within(caixa).getByRole('textbox', { name: /Motivo da reprovação/ }), { target: { value: MOTIVO } });
    fireEvent.click(within(caixa).getByRole('button', { name: 'Reprovar' }));

    await waitFor(() => expect(rejectSolicitacao).toHaveBeenCalledWith(1, MOTIVO));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('region', { name: 'Lista de solicitações para aprovação' })).toHaveFocus();
  }, 30000);

  test('Reprovar Selecionadas: a caixa lista os eventos e o mesmo motivo vai no lote', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(2, 2));
    vi.mocked(rejectSolicitacoesBatch).mockResolvedValue({ rejected: 2, errors: [] });
    renderPage(APROVA);

    for (const municipio of ['Municipio1', 'Municipio2']) {
      const linha = (await screen.findByText(municipio)).closest('tr') as HTMLElement;
      fireEvent.click(await within(linha).findByRole('checkbox', {}, { timeout: 10000 }));
    }
    fireEvent.click(await screen.findByRole('button', { name: /Reprovar Selecionadas/ }));

    const caixa = await screen.findByRole('dialog');
    expect(within(caixa).getByText('Reprovar 2 solicitação(ões)?')).toBeInTheDocument();
    expect(within(caixa).getByText(EVENTO_1)).toBeInTheDocument();
    expect(within(caixa).getByText('25/08/2026 10:00 · Municipio2 · ProjetoTeste')).toBeInTheDocument();
    fireEvent.click(within(caixa).getByRole('button', { name: 'Reprovar' }));
    expect(await within(caixa).findByRole('alert')).toHaveTextContent('Informe o motivo da reprovação.');
    expect(rejectSolicitacoesBatch).not.toHaveBeenCalled();

    fireEvent.change(within(caixa).getByRole('textbox', { name: /Motivo da reprovação/ }), { target: { value: MOTIVO } });
    fireEvent.click(within(caixa).getByRole('button', { name: 'Reprovar' }));

    await waitFor(() => expect(rejectSolicitacoesBatch).toHaveBeenCalledWith([1, 2], MOTIVO));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  }, 30000);

  // A caixa só sai de "carregando" se for fechada ou se a chamada lançar: o lote que o servidor devolve com todos os
  // itens recusados (200, sem nenhum reprovado) também a fecha, e a lista dos recusados fica acima da tabela. Trava o
  // invariante no caminho alcançável; os retornos antecipados de `confirmarReprovacao` (estado impossível: a caixa só
  // monta com a reprovação em curso e o individual sempre leva um evento) não se alcançam pela tela.
  test('Reprovar Selecionadas com todos os itens recusados: a caixa fecha e a lista mostra os recusados', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(2, 2));
    vi.mocked(rejectSolicitacoesBatch).mockResolvedValue({
      rejected: 0,
      errors: [
        { id: 1, detail: 'Solicitação já está reprovada.' },
        { id: 2, detail: 'Solicitação já está reprovada.' },
      ],
    });
    const sucesso = vi.spyOn(message, 'success');
    renderPage(APROVA);

    for (const municipio of ['Municipio1', 'Municipio2']) {
      const linha = (await screen.findByText(municipio)).closest('tr') as HTMLElement;
      fireEvent.click(await within(linha).findByRole('checkbox', {}, { timeout: 10000 }));
    }
    fireEvent.click(await screen.findByRole('button', { name: /Reprovar Selecionadas/ }));
    const caixa = await screen.findByRole('dialog');
    fireEvent.change(within(caixa).getByRole('textbox', { name: /Motivo da reprovação/ }), { target: { value: MOTIVO } });
    fireEvent.click(within(caixa).getByRole('button', { name: 'Reprovar' }));

    await waitFor(() => expect(rejectSolicitacoesBatch).toHaveBeenCalledWith([1, 2], MOTIVO));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText('2 solicitação(ões) não foram reprovadas')).toBeInTheDocument();
    expect(sucesso).not.toHaveBeenCalled();
    sucesso.mockRestore();
  }, 30000);

  // ------------------------------------------------------------------
  // 17/12/2026: a gerência vê quando a solicitação foi criada.
  // ------------------------------------------------------------------

  test('coluna "Criada em": a data de criação em Fortaleza; "—" no evento do histórico', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue({
      count: 2,
      next: null,
      previous: null,
      results: [
        pendingRow({ id: 1, municipio_nome: 'MunicipioNovo', created_at: '2026-12-15T17:30:00Z' }),
        pendingRow({ id: 2, municipio_nome: 'MunicipioAntigo', created_at: '2026-01-02T12:00:00Z', historico_marcado: true }),
      ],
    });
    renderPage(APROVA);

    const novo = (await screen.findByText('MunicipioNovo')).closest('tr') as HTMLElement;
    expect(within(novo).getByText('15/12/2026 14:30')).toBeInTheDocument();
    const antigo = screen.getByText('MunicipioAntigo').closest('tr') as HTMLElement;
    expect(within(antigo).queryByText('02/01/2026 09:00')).not.toBeInTheDocument();
    expect(within(antigo).getByText('Sem data de criação')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Criada em' })).toBeInTheDocument();
  }, 30000);

  test('o olho de cada linha diz de qual evento é a prévia', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(1, 1));

    renderPage();

    // Linha primeiro (texto, rápido) e o botão dentro dela: findByRole na tabela inteira é lento no CI.
    const linha = (await screen.findByText('Municipio1')).closest('tr') as HTMLElement;
    expect(await within(linha).findByRole('button', { name: `Ver prévia do evento: ${EVENTO_1}` }, { timeout: 10000 })).toBeInTheDocument();
  }, 20000);

  test.each([
    ['Aprovar Selecionadas'],
  ] as const)('%s: a confirmação lista os eventos e o foco abre no Cancelar', async (botao) => {
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(2, 2));

    renderPage(APROVA);

    for (const municipio of ['Municipio1', 'Municipio2']) {
      const linha = (await screen.findByText(municipio)).closest('tr') as HTMLElement;
      fireEvent.click(await within(linha).findByRole('checkbox', {}, { timeout: 10000 }));
    }
    const confirmacao = vi.spyOn(Modal, 'confirm').mockImplementation(semModal);
    fireEvent.click(await screen.findByRole('button', { name: new RegExp(botao) }));

    await waitFor(() => expect(confirmacao).toHaveBeenCalledTimes(1));
    const config = confirmacao.mock.calls[0]?.[0];
    expect(config).toMatchObject({ autoFocusButton: 'cancel' });
    render(<>{config?.content}</>);
    expect(screen.getByText(EVENTO_1)).toBeInTheDocument();
    expect(screen.getByText('25/08/2026 10:00 · Municipio2 · ProjetoTeste')).toBeInTheDocument();
    expect(screen.getByText(/não pode ser desfeita/)).toBeInTheDocument();
  }, 30000);

  // Revisão do item 36: duas sessões no mesmo dia, município e projeto (manhã e tarde) ficam lado a
  // lado com ordering=proximidade. O rótulo leva a hora, senão a confirmação, a caixa de seleção e os
  // botões saem com o mesmo texto nas duas linhas (WCAG 2.4.6) e a lista do lote repete a chave.
  test('duas sessões do mesmo dia: o rótulo traz a hora e a confirmação do lote lista as duas', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue({
      count: 2,
      next: null,
      previous: null,
      results: [
        pendingRow({ id: 1, usuario: 5, municipio_nome: 'Sobral', inicio: '2026-08-25T11:00:00Z', fim: '2026-08-25T15:00:00Z' }),
        pendingRow({ id: 2, usuario: 5, municipio_nome: 'Sobral', inicio: '2026-08-25T16:30:00Z', fim: '2026-08-25T20:30:00Z' }),
      ],
    });
    const manha = '25/08/2026 08:00 · Sobral · ProjetoTeste';
    const tarde = '25/08/2026 13:30 · Sobral · ProjetoTeste';

    renderPage(APROVA);

    fireEvent.click(await screen.findByRole('checkbox', { name: `Selecionar: ${manha}` }, { timeout: 10000 }));
    fireEvent.click(await screen.findByRole('checkbox', { name: `Selecionar: ${tarde}` }));
    expect(screen.getByRole('button', { name: `Reprovar: ${manha}` })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `Reprovar: ${tarde}` })).toBeInTheDocument();

    fireEvent.click(await screen.findByRole('button', { name: /Reprovar Selecionadas/ }));
    const caixa = await screen.findByRole('dialog');
    expect(within(caixa).getByText(manha)).toBeInTheDocument();
    expect(within(caixa).getByText(tarde)).toBeInTheDocument();
  }, 30000);

  test('aprovar um com outro erro segue na mensagem curta', async () => {
    const erro = vi.spyOn(message, 'error');
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(1, 1));
    vi.mocked(approveSolicitacao).mockRejectedValue(Object.assign(new Error('Solicitação já aprovada.'), {
      status: 400,
      response: { status: 400, data: { code: 'already_approved', detail: 'Solicitação já aprovada.' } },
    }));

    renderPage(APROVA);

    const linha = (await screen.findByText('Municipio1')).closest('tr') as HTMLElement;
    const confirmacao = vi.spyOn(Modal, 'confirm').mockImplementation(semModal);
    const modalDeErro = vi.spyOn(Modal, 'error').mockImplementation(semModal);
    fireEvent.click(await within(linha).findByRole('button', { name: /Aprovar/ }, { timeout: 10000 }));
    await confirmar(confirmacao);

    expect(erro).toHaveBeenCalledWith('Erro ao aprovar: Solicitação já aprovada.');
    expect(modalDeErro).not.toHaveBeenCalled();
    erro.mockRestore();
  }, 30000);

  test.each([
    [1, 'Total: 1 solicitação'],
    [2, 'Total: 2 solicitações'],
  ])('o total concorda com o número (%i)', async (quantos, texto) => {
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(quantos, quantos));
    renderPage();
    expect(await screen.findByText(texto)).toBeInTheDocument();
  });

  // ------------------------------------------------------------------
  // G06 (alinhamento das telas, 05/11/2026): o que a aprovadora vê na fila e na prévia.
  // ------------------------------------------------------------------

  // P#9/A#8 (D59): a coluna mostra o Tipo de Evento do cartão e diz que o número é o Nº da formação.
  test('coluna Tipo de Evento / Nº: o tipo do cartão, o Nº da formação rotulado e o segmento', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue({
      count: 2,
      next: null,
      previous: null,
      results: [
        pendingRow({ id: 1, municipio_nome: 'MunicipioComNumero', tipo_evento_nome: 'Formação Continuada', tipo: 'Texto livre de mais detalhes', encontro: '4', segmento: 'Anos Iniciais' }),
        pendingRow({ id: 2, municipio_nome: 'MunicipioSemNumero', tipo_evento_nome: 'Visita Técnica', tipo: null, encontro: null, segmento: null }),
      ],
    });

    renderPage();

    const com = (await screen.findByText('MunicipioComNumero')).closest('tr') as HTMLElement;
    expect(screen.getByRole('columnheader', { name: 'Tipo de Evento / Nº' })).toBeInTheDocument();
    expect(within(com).getByText('Formação Continuada')).toHaveAttribute('title', 'Formação Continuada');
    expect(within(com).getByText('Nº da formação: 4')).toBeInTheDocument();
    expect(within(com).getByText('Anos Iniciais')).toBeInTheDocument();
    expect(within(com).queryByText('Texto livre de mais detalhes')).not.toBeInTheDocument();
    const sem = screen.getByText('MunicipioSemNumero').closest('tr') as HTMLElement;
    expect(within(sem).getByText('Visita Técnica')).toBeInTheDocument();
    expect(within(sem).queryByText(/Nº da formação/)).not.toBeInTheDocument();
  }, 20000);

  /** Abre a prévia do evento da 1ª linha. */
  async function abrirPrevia(): Promise<void> {
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(1, 1));
    renderPage();
    const linha = (await screen.findByText('Municipio1')).closest('tr') as HTMLElement;
    fireEvent.click(await within(linha).findByRole('button', { name: `Ver prévia do evento: ${EVENTO_1}` }, { timeout: 10000 }));
  }

  // A#10/B#13: título em português, sem Metadados (ID e hash) e sem o link do Meet que ainda não existe.
  test('prévia: título em português, sem Metadados, e o Meet diz que o link nasce ao publicar', async () => {
    vi.mocked(previewSolicitacao).mockResolvedValue({
      preview: {
        payload: { summary: 'Formação em Sobral', location: 'Escola Teste' },
        event_id: 'as2026evt1',
        payload_hash: 'abcdef1234567890',
        meet_link: 'https://meet.google.com/fake-1',
      },
    } as unknown as Awaited<ReturnType<typeof previewSolicitacao>>);

    await abrirPrevia();

    expect(await screen.findByText('Prévia do evento no Google Agenda')).toBeInTheDocument();
    expect(screen.getByText('Formação em Sobral')).toBeInTheDocument();
    expect(screen.getByText('O link do Meet é criado ao publicar')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /meet\.google\.com/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/fake-1/)).not.toBeInTheDocument();
    expect(screen.queryByText('Metadados')).not.toBeInTheDocument();
    expect(screen.queryByText('ID Evento')).not.toBeInTheDocument();
    expect(screen.queryByText('Hash Payload')).not.toBeInTheDocument();
    expect(screen.queryByText(/Preview do Evento/)).not.toBeInTheDocument();
  }, 20000);

  test('prévia sem payload: diz que não montou a prévia em vez de mostrar o JSON cru', async () => {
    vi.mocked(previewSolicitacao).mockResolvedValue({
      preview: { event_id: 'as2026evt1' },
    } as unknown as Awaited<ReturnType<typeof previewSolicitacao>>);

    await abrirPrevia();

    expect(await screen.findByText('Não foi possível montar a prévia deste evento.')).toBeInTheDocument();
    expect(screen.queryByText(/as2026evt1/)).not.toBeInTheDocument();
  }, 20000);

  test('prévia que falha: "Não foi possível carregar a prévia" com o motivo', async () => {
    const erro = vi.spyOn(message, 'error');
    vi.mocked(previewSolicitacao).mockRejectedValue(new Error('Erro interno do servidor.'));

    await abrirPrevia();

    await waitFor(() => expect(erro).toHaveBeenCalledWith('Não foi possível carregar a prévia: Erro interno do servidor.'));
    erro.mockRestore();
  }, 20000);

  // B#15: o leitor de tela pronuncia o nome acentuado.
  test('nomes acessíveis com acento: busca, lote e lista', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(1, 1));
    renderPage(APROVA);

    const linha = (await screen.findByText('Municipio1')).closest('tr') as HTMLElement;
    expect(screen.getByRole('searchbox', { name: 'Buscar solicitações' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Lista de solicitações para aprovação' })).toBeInTheDocument();
    fireEvent.click(await within(linha).findByRole('checkbox', {}, { timeout: 10000 }));
    expect(await screen.findByRole('navigation', { name: 'Ações em lote' })).toBeInTheDocument();
  }, 20000);

  // RD-01 (07/12/2026): o choque de horário que só avisa.
  const CHOQUE = {
    code: 'C' as const,
    chave: 'k1',
    caso: 'online' as const,
    title: 'Choque de horário',
    detail: 'Conflita com evento aprovado #5. Há evento online.',
    ref_id: 5,
    usuario_id: 7,
    usuario_nome: 'Bruno Formador',
  };

  test('linha com choque confirmado leva a Tag com quem confirmou', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue({
      count: 2,
      next: null,
      previous: null,
      results: [
        pendingRow({
          id: 1,
          municipio_nome: 'MunicipioComChoque',
          alertas_confirmados: [
            { usuario_id: 7, outro_id: 5, caso: 'online', por: 3, por_nome: 'Ana Coordenadora', em: '2026-12-07T12:00:00Z' },
          ],
        }),
        pendingRow({ id: 2, municipio_nome: 'MunicipioSemChoque', alertas_confirmados: [] }),
      ],
    });

    renderPage(APROVA);

    const linha = (await screen.findByText('MunicipioComChoque')).closest('tr') as HTMLElement;
    expect(within(linha).getByText('Choque de horário confirmado por Ana Coordenadora')).toBeInTheDocument();
    const outra = screen.getByText('MunicipioSemChoque').closest('tr') as HTMLElement;
    expect(within(outra).queryByText(/Choque de horário confirmado/)).not.toBeInTheDocument();
  }, 30000);

  test('aprovar um com choque: mostra a lista e só reenvia com as chaves em "Aprovar mesmo assim"', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(1, 1));
    vi.mocked(approveSolicitacao)
      .mockReset()
      .mockRejectedValueOnce(Object.assign(new Error('409'), {
        status: 409,
        response: {
          status: 409,
          data: { code: 'alertas_a_confirmar', detail: 'Confirme o choque.', errors: { alertas: [CHOQUE] } },
        },
      }))
      .mockResolvedValue({} as Solicitacao);

    renderPage(APROVA);

    const linha = (await screen.findByText('Municipio1')).closest('tr') as HTMLElement;
    const confirmacao = vi.spyOn(Modal, 'confirm').mockImplementation(semModal);
    fireEvent.click(await within(linha).findByRole('button', { name: /Aprovar/ }, { timeout: 10000 }));
    await confirmar(confirmacao);

    await waitFor(() => expect(confirmacao).toHaveBeenCalledTimes(2));
    const config = confirmacao.mock.calls[1]?.[0];
    expect(config).toMatchObject({ title: 'Choque de horário', okText: 'Aprovar mesmo assim', autoFocusButton: 'cancel' });
    render(<>{config?.content}</>);
    expect(screen.getByText('Bruno Formador')).toBeInTheDocument();
    expect(screen.getByText(CHOQUE.detail)).toBeInTheDocument();
    expect(approveSolicitacao).toHaveBeenCalledTimes(1);

    await act(async () => { await (config as { onOk: () => Promise<void> }).onOk(); });

    expect(approveSolicitacao).toHaveBeenLastCalledWith(1, '', ['k1']);
  }, 30000);

  test('lote com choque: "Aprovar estes mesmo assim" reenvia só esses, com as chaves', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(2, 2));
    vi.mocked(approveSolicitacoesBatch)
      .mockReset()
      .mockResolvedValueOnce({
        approved: 1,
        errors: [{ id: 2, code: 'alertas_a_confirmar', detail: 'Confirme o choque.', alertas: [CHOQUE] }],
      })
      .mockResolvedValue({ approved: 1, errors: [] });

    renderPage(APROVA);

    for (const municipio of ['Municipio1', 'Municipio2']) {
      const linha = (await screen.findByText(municipio)).closest('tr') as HTMLElement;
      fireEvent.click(await within(linha).findByRole('checkbox', {}, { timeout: 10000 }));
    }
    const confirmacao = vi.spyOn(Modal, 'confirm').mockImplementation(semModal);
    fireEvent.click(await screen.findByRole('button', { name: /Aprovar Selecionadas/ }));
    await confirmar(confirmacao);

    const aviso = await screen.findByRole('status');
    expect(within(aviso).getByText(CHOQUE.detail)).toBeInTheDocument();
    fireEvent.click(within(aviso).getByRole('button', { name: 'Aprovar estes mesmo assim (1)' }));
    await waitFor(() => expect(confirmacao).toHaveBeenCalledTimes(2));
    const config = confirmacao.mock.calls[1]?.[0] as { onOk: () => Promise<void>; autoFocusButton?: string };
    expect(config.autoFocusButton).toBe('cancel');
    await act(async () => { await config.onOk(); });

    expect(approveSolicitacoesBatch).toHaveBeenLastCalledWith([2], ['k1']);
  }, 30000);

  test('lote com choque: a confirmação mostra os choques e reaprovar não apaga os outros não aprovados', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue(pagina(2, 2));
    vi.mocked(approveSolicitacoesBatch)
      .mockReset()
      .mockResolvedValueOnce({
        approved: 0,
        errors: [
          { id: 1, code: 'availability_conflict', detail: 'Conflito de agenda.' },
          { id: 2, code: 'alertas_a_confirmar', detail: 'Confirme o choque.', alertas: [CHOQUE] },
        ],
      })
      .mockResolvedValue({ approved: 1, errors: [] });

    renderPage(APROVA);

    for (const municipio of ['Municipio1', 'Municipio2']) {
      const linha = (await screen.findByText(municipio)).closest('tr') as HTMLElement;
      fireEvent.click(await within(linha).findByRole('checkbox', {}, { timeout: 10000 }));
    }
    const confirmacao = vi.spyOn(Modal, 'confirm').mockImplementation(semModal);
    fireEvent.click(await screen.findByRole('button', { name: /Aprovar Selecionadas/ }));
    await confirmar(confirmacao);
    fireEvent.click(await screen.findByRole('button', { name: 'Aprovar estes mesmo assim (1)' }));
    await waitFor(() => expect(confirmacao).toHaveBeenCalledTimes(2));
    const config = confirmacao.mock.calls[1]?.[0] as { content: ReactNode; onOk: () => Promise<void> };

    const janela = render(<>{config.content}</>);
    expect(within(janela.container).getByText('Bruno Formador')).toBeInTheDocument();
    expect(within(janela.container).getByText(CHOQUE.detail)).toBeInTheDocument();
    expect(within(janela.container).getByText('Esta ação não pode ser desfeita.')).toBeInTheDocument();
    janela.unmount();

    await act(async () => { await config.onOk(); });

    const aviso = screen.getByRole('status');
    expect(within(aviso).getByText('1 solicitação(ões) não foram aprovadas')).toBeInTheDocument();
    expect(within(aviso).getByText(/Conflito de agenda\./)).toBeInTheDocument();
    expect(within(aviso).queryByRole('button', { name: /Aprovar estes mesmo assim/ })).not.toBeInTheDocument();
  }, 30000);

  // ------------------------------------------------------------------
  // 17/12/2026 (decisão do Projeto): a pendente reenviada volta à fila com a marca e o último motivo da reprovação.
  // ------------------------------------------------------------------

  const MOTIVO_ANTERIOR = 'Troque o formador: ele já tem outro compromisso nesse dia.';

  test('pendente reenviada leva a etiqueta "Reenviada" em texto e "Ver motivo anterior"; a comum não', async () => {
    vi.mocked(listSolicitacoes).mockResolvedValue({
      count: 3,
      next: null,
      previous: null,
      results: [
        pendingRow({ id: 1, municipio_nome: 'MunicipioReenviado', reenviada: true, motivo_reprovacao_anterior: MOTIVO_ANTERIOR }),
        pendingRow({ id: 2, municipio_nome: 'MunicipioComum', reenviada: false, motivo_reprovacao_anterior: null }),
        pendingRow({ id: 3, municipio_nome: 'MunicipioSemTexto', reenviada: true, motivo_reprovacao_anterior: null }),
      ],
    });
    renderPage(APROVA);

    const reenviada = (await screen.findByText('MunicipioReenviado')).closest('tr') as HTMLElement;
    expect(within(reenviada).getByText('Reenviada')).toBeInTheDocument();
    expect(within(reenviada).getByRole('button', { name: /^Ver motivo anterior/ })).toBeInTheDocument();
    const comum = screen.getByText('MunicipioComum').closest('tr') as HTMLElement;
    expect(within(comum).queryByText('Reenviada')).not.toBeInTheDocument();
    expect(within(comum).queryByRole('button', { name: /Ver motivo anterior/ })).not.toBeInTheDocument();
    // Decisão antiga sem texto: a marca fica, e não há motivo para abrir.
    const semTexto = screen.getByText('MunicipioSemTexto').closest('tr') as HTMLElement;
    expect(within(semTexto).getByText('Reenviada')).toBeInTheDocument();
    expect(within(semTexto).queryByRole('button', { name: /Ver motivo anterior/ })).not.toBeInTheDocument();
  }, 30000);

  test('"Ver motivo anterior" abre o último motivo da reprovação, como texto (sem interpretar marcação)', async () => {
    const informar = vi.spyOn(Modal, 'info').mockImplementation(semModal);
    vi.mocked(listSolicitacoes).mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [
        pendingRow({
          id: 1,
          municipio_nome: 'MunicipioReenviado',
          reenviada: true,
          motivo_reprovacao_anterior: '<b>negrito</b> & <script>x</script>',
        }),
      ],
    });
    renderPage(APROVA);

    fireEvent.click(
      await screen.findByRole(
        'button',
        { name: 'Ver motivo anterior: 25/08/2026 10:00 · MunicipioReenviado · ProjetoTeste' },
        { timeout: 10000 },
      ),
    );

    expect(informar).toHaveBeenCalledTimes(1);
    const config = informar.mock.calls[0]![0];
    expect(config.title).toBe('Motivo da reprovação anterior');
    const { container } = render(<>{config.content}</>);
    expect(screen.getByText('<b>negrito</b> & <script>x</script>')).toBeInTheDocument();
    expect(container.querySelector('b, script')).toBeNull();
  }, 30000);
});
