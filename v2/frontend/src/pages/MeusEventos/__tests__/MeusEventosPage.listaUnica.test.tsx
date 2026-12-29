/**
 * Meus Eventos numa lista só (14/12/2026): sem abas nem filtro por tipo; a busca e o status valem para a
 * lista toda; "Meu papel" diz por que a linha está ali;
 * Editar e Excluir só onde o servidor manda `acoes` (criou ou é a responsável) e permite.
 */
import { fireEvent, render, screen, waitFor, type RenderResult } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { JSX } from 'react';

const { getMyEventsMock } = vi.hoisted(() => ({ getMyEventsMock: vi.fn() }));

vi.mock('../../../api/me', () => ({ getMyEvents: getMyEventsMock }));

import type { AcoesDoEvento, MeEvent, MeuPapel } from '../../../api/me';
import { AppRoutes } from '../../../components/AppRoutes';
import { usuarioDeTeste } from '../../../test/atoresRbac';
import { ComAcesso } from '../../../test/comAcesso';
import { enderecoAtual } from '../../../test/comRoteador';
import MeusEventosPage from '../MeusEventosPage';

const ENDERECO = '/solicitacoes/meus-eventos';
const CRIA = ['create_solicitation'];

const ACOES: AcoesDoEvento = {
  pode_editar: true,
  pode_excluir: true,
  motivo_de_nao_excluir: null,
  pode_tirar_do_google: false,
  exclui_marcando_cancelado: false,
  fluxo: 'NAO_SUPER',
  external_event_id: null,
};

function evento(id: number, municipio: string, meu_papel: MeuPapel, acoes: AcoesDoEvento | null): MeEvent {
  return {
    id,
    inicio: '2026-05-10T13:00:00Z',
    fim: '2026-05-10T17:00:00Z',
    municipio_nome: municipio,
    projeto_nome: 'Vidas',
    tipo_evento_nome: 'Formação',
    local: '',
    formadores: [],
    participantes: [],
    coordenador_nome: null,
    is_online: false,
    meet_link: null,
    status: 'pendente',
    gcal_status: 'NONE',
    cancelado_na_agenda: false,
    publicado_fora_do_sistema: false,
    meu_papel,
    acoes,
  };
}

function mostrar(eventos: MeEvent[]): void {
  getMyEventsMock.mockResolvedValue({ count: eventos.length, next: null, previous: null, results: eventos });
}

function renderEm(
  endereco: string,
  policies: readonly string[] = CRIA,
  tela: JSX.Element = <MeusEventosPage />,
): RenderResult & { router: ReturnType<typeof createMemoryRouter> } {
  const router = createMemoryRouter([{ path: '*', element: <ComAcesso policies={policies}>{tela}</ComAcesso> }], {
    initialEntries: [endereco],
  });
  return { ...render(<RouterProvider router={router} />), router };
}

/** Os botões da linha do município: "Editar: 10/05/2026 · Crato". */
const botoesDe = (municipio: string): string[] =>
  screen
    .queryAllByRole('button', { name: new RegExp(`· ${municipio}$`) })
    .map((botao) => (botao.getAttribute('aria-label') ?? '').split(':')[0]!)
    .filter((rotulo) => !rotulo.startsWith('Expandir'));

describe('Meus Eventos numa lista só', { timeout: 20000 }, () => {
  beforeEach(() => {
    getMyEventsMock.mockReset();
  });

  test('um título, "Nova Solicitação" para quem cria, busca e status, sem abas', async () => {
    mostrar([]);
    renderEm(ENDERECO);

    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 2, name: 'Meus Eventos' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Nova Solicitação/ })).toBeInTheDocument();
    expect(await screen.findByText('Você não tem eventos agendados.')).toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Buscar solicitações' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Filtrar por status' })).toBeInTheDocument();
    expect(getMyEventsMock).toHaveBeenCalledWith({ page: 1, page_size: 20 });
  });

  test('busca ou status sem resultado não diz que a pessoa não tem eventos', async () => {
    mostrar([]);
    renderEm(ENDERECO);
    await screen.findByText('Você não tem eventos agendados.');

    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar solicitações' }), { target: { value: 'Crato' } });

    expect(await screen.findByText('Nenhum evento com essa busca ou status.')).toBeInTheDocument();
    expect(screen.queryByText('Você não tem eventos agendados.')).not.toBeInTheDocument();
    expect(getMyEventsMock).toHaveBeenLastCalledWith({ page: 1, page_size: 20, q: 'Crato' });
  });

  test('a coluna "Meu papel" diz por que cada evento está na lista, ao lado do Status', async () => {
    mostrar([
      evento(1, 'Crato', 'criei', ACOES),
      evento(2, 'Sobral', 'criei_participo', ACOES),
      evento(3, 'Iguatu', 'responsavel', ACOES),
      evento(4, 'Quixadá', 'participo', null),
      evento(5, 'Russas', 'setor', null),
    ]);
    renderEm(ENDERECO);
    await screen.findByText('Crato');

    expect(screen.getByRole('columnheader', { name: 'Meu papel' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Status' })).toBeInTheDocument();
    for (const [municipio, rotulo] of [
      ['Crato', 'Criei'],
      ['Sobral', 'Criei e participo'],
      ['Iguatu', 'Sou o responsável'],
      ['Quixadá', 'Participo'],
      ['Russas', 'Do setor'],
    ] as const) {
      expect(screen.getByText(municipio).closest('tr')).toHaveTextContent(rotulo);
    }
  });

  test('Editar e Excluir só onde o servidor manda as ações e permite', async () => {
    mostrar([
      evento(1, 'Crato', 'criei', ACOES),
      // Responsável que o servidor ainda não deixa escrever: nada, nem motivo de "já houve decisão".
      evento(2, 'Sobral', 'responsavel', { ...ACOES, pode_editar: false, pode_excluir: false }),
      evento(3, 'Iguatu', 'responsavel', ACOES),
      evento(4, 'Quixadá', 'responsavel', { ...ACOES, pode_editar: false }),
      evento(5, 'Russas', 'setor', null),
    ]);
    renderEm(ENDERECO);
    await screen.findByText('Crato');

    expect(botoesDe('Crato')).toEqual(['Editar', 'Excluir']);
    expect(botoesDe('Sobral')).toEqual([]);
    expect(botoesDe('Iguatu')).toEqual(['Editar', 'Excluir']);
    expect(botoesDe('Quixadá')).toEqual(['Excluir']);
    expect(botoesDe('Russas')).toEqual([]);
  });

  test('quem só participa não vê "Nova Solicitação" nem a coluna de ações', async () => {
    mostrar([evento(4, 'Quixadá', 'participo', null)]);
    renderEm(ENDERECO, []);
    await screen.findByText('Quixadá');

    expect(screen.queryByRole('button', { name: /Nova Solicitação/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Ações' })).not.toBeInTheDocument();
  });

  test('sem a policy da tela de edição, não oferece Editar', async () => {
    mostrar([evento(1, 'Crato', 'criei', ACOES)]);
    renderEm(ENDERECO, []);
    await screen.findByText('Crato');

    expect(botoesDe('Crato')).toEqual(['Excluir']);
  });

  test('o endereço antigo /solicitacoes/minhas leva a Meus Eventos, com a busca do endereço', async () => {
    mostrar([]);
    const { router } = renderEm('/solicitacoes/minhas?status=pendente', CRIA, <AppRoutes user={usuarioDeTeste({})} />);

    expect(await screen.findByRole('heading', { level: 2, name: 'Meus Eventos' }, { timeout: 10000 })).toBeInTheDocument();
    expect(enderecoAtual(router)).toBe(`${ENDERECO}?status=pendente`);
  });

  test('o endereço antigo segue com a trava de antes: sem create_solicitation, Recurso indisponível', async () => {
    mostrar([]);
    const { router } = renderEm('/solicitacoes/minhas', [], <AppRoutes user={usuarioDeTeste({})} />);

    expect(await screen.findByText('Recurso indisponível', undefined, { timeout: 10000 })).toBeInTheDocument();
    expect(enderecoAtual(router)).toBe('/solicitacoes/minhas');
    expect(getMyEventsMock).not.toHaveBeenCalled();
  });
});

describe('Meus Eventos: filtro, busca e página no endereço', { timeout: 20000 }, () => {
  beforeEach(() => {
    getMyEventsMock.mockReset();
  });

  test('abre a lista como o endereço pede; valor desconhecido vira o padrão', async () => {
    mostrar([evento(1, 'Crato', 'criei', ACOES)]);
    renderEm(`${ENDERECO}?status=reprovado&q=Crato&pagina=3&por_pagina=7`);

    await screen.findByText('Crato');
    expect(getMyEventsMock).toHaveBeenCalledTimes(1);
    expect(getMyEventsMock).toHaveBeenCalledWith({ page: 3, page_size: 20, status: 'reprovado', q: 'Crato' });
    expect(screen.getByRole('searchbox', { name: 'Buscar solicitações' })).toHaveValue('Crato');
  });

  test('a busca vai para o endereço, e Editar leva junto para onde voltar', async () => {
    mostrar([evento(1, 'Crato', 'criei', ACOES)]);
    const { router } = renderEm(ENDERECO);
    await screen.findByText('Crato');
    expect(enderecoAtual(router)).toBe(ENDERECO);

    const busca = screen.getByRole('searchbox', { name: 'Buscar solicitações' });
    fireEvent.change(busca, { target: { value: 'Crato' } });
    await waitFor(() => expect(enderecoAtual(router)).toBe(`${ENDERECO}?q=Crato`));
    expect(busca.closest('.ant-input-search')).toHaveStyle({ width: '400px', maxWidth: '100%' });

    fireEvent.click(await screen.findByRole('button', { name: /^Editar: .*Crato$/ }));
    await waitFor(() => expect(enderecoAtual(router)).toBe('/solicitacoes/1/editar'));
    expect(router.state.location.state).toEqual({ voltarPara: `${ENDERECO}?q=Crato` });
  });
});
