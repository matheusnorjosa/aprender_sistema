/**
 * O ciclo escolhido não se perde entre Ciclos e Ações, Linha do tempo e Notificações (revisão das telas, 22/12/2026).
 *
 * Antes, cada tela guardava o ciclo só em memória e voltava ao primeiro da lista, e a notificação de prazo não
 * levava ao ciclo da ação que ela cobra.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const { fetchAPIMock, ciclo } = vi.hoisted(() => ({
  fetchAPIMock: vi.fn(),
  ciclo: (id: number, municipio: string) => ({
    id, projeto: 1, municipio: id, projeto_nome: 'Vidas', municipio_nome: municipio, semestre: '1S', ano: 2026,
    status: 'EM_ANDAMENTO', created_at: '', updated_at: '',
  }),
}));

vi.mock('../../../api/config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../api/config')>();
  return { ...actual, fetchAPI: fetchAPIMock };
});

const notificacao = {
  acao_instancia: 40, acao_ordem: 1, acao_nome: 'Enviar ofício', mensagem: '', tipo: 'LEMBRETE', nivel: '',
  prioridade: 'ALTA', fase_disparo: '', referencia_data: '2026-03-10', lida: true, lida_em: null, created_at: '',
};

vi.mock('../../../api/acoesNotificacao', () => ({
  listCiclosAcoes: vi.fn(() =>
    Promise.resolve({ count: 2, next: null, previous: null, results: [ciclo(7, 'Fortaleza'), ciclo(8, 'Sobral')] }),
  ),
  listAcoesByCiclo: vi.fn(() => Promise.resolve([])),
  listNotificacoesInternas: vi.fn(() =>
    Promise.resolve({
      count: 2, next: null, previous: null,
      results: [
        { ...notificacao, id: 1, titulo: 'Prazo da ação se aproxima' },
        { ...notificacao, id: 2, titulo: 'Aviso sem ação', acao_instancia: null },
      ],
    }),
  ),
}));

import { listAcoesByCiclo } from '../../../api/acoesNotificacao';
import AcoesNotificacaoPage from '../AcoesNotificacaoPage';
import AcoesTimelinePage from '../AcoesTimelinePage';
import NotificacoesInternasPage from '../NotificacoesInternasPage';

function Endereco(): string {
  const { pathname, search } = useLocation();
  return `endereço: ${pathname}${search}`;
}

function abrir(rota: string): ReturnType<typeof render> {
  return render(
    <MemoryRouter initialEntries={[rota]}>
      <Endereco />
      <Routes>
        <Route path="/acoes-notificacao" element={<AcoesNotificacaoPage />} />
        <Route path="/acoes-notificacao/timeline" element={<AcoesTimelinePage />} />
        <Route path="/notificacoes-internas" element={<NotificacoesInternasPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

const ultimoCicloLido = (): number | undefined => vi.mocked(listAcoesByCiclo).mock.lastCall?.[0];

describe('ciclo escolhido nas Ações Internas', { timeout: 20000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    fetchAPIMock.mockImplementation((url: string) => {
      if (url === '/acoes-instancia/40/') return Promise.resolve({ id: 40, ciclo: 9 });
      const id = /^\/ciclos-acoes\/(\d+)\/$/.exec(url)?.[1];
      if (id === '404') return Promise.reject(new Error('Não encontrado.'));
      return id ? Promise.resolve(ciclo(Number(id), 'Caucaia')) : Promise.reject(new Error(`rota não mockada: ${url}`));
    });
  });

  test('o ciclo do endereço abre mesmo fora da lista, sem passar pelo primeiro dela', async () => {
    abrir('/acoes-notificacao?ciclo=9');

    expect(await screen.findByText(/Ciclo ativo: Vidas \/ Caucaia/)).toBeInTheDocument();
    expect(vi.mocked(listAcoesByCiclo).mock.calls).toEqual([[9]]);
  });

  test('escolher um ciclo o leva para o endereço e para a Linha do tempo pelo link', async () => {
    abrir('/acoes-notificacao');
    await screen.findByText(/Ciclo ativo: Vidas \/ Fortaleza/);

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Ciclo' }));
    fireEvent.click(await screen.findByTitle('Vidas / Sobral (1S/2026)'));
    expect(await screen.findByText('endereço: /acoes-notificacao?ciclo=8')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: 'Ver linha do tempo' }));
    expect(await screen.findByRole('heading', { name: 'Linha do tempo' })).toBeInTheDocument();
    await waitFor(() => expect(ultimoCicloLido()).toBe(8));
    expect(await screen.findByRole('link', { name: 'Registrar âncora ou conclusão' })).toHaveAttribute(
      'href',
      '/acoes-notificacao?ciclo=8',
    );
  });

  test('pelo menu (sem ciclo no endereço), vale o último escolhido nesta aba', async () => {
    const { unmount } = abrir('/acoes-notificacao?ciclo=9');
    await screen.findByText(/Ciclo ativo: Vidas \/ Caucaia/);
    unmount();

    abrir('/acoes-notificacao/timeline');
    expect(await screen.findByRole('link', { name: 'Registrar âncora ou conclusão' })).toHaveAttribute(
      'href',
      '/acoes-notificacao?ciclo=9',
    );
  });

  test('ciclo pedido que não existe: vale o primeiro da lista e o endereço fica limpo', async () => {
    abrir('/acoes-notificacao?ciclo=404');

    expect(await screen.findByText(/Ciclo ativo: Vidas \/ Fortaleza/)).toBeInTheDocument();
    expect(await screen.findByText('endereço: /acoes-notificacao')).toBeInTheDocument();
  });

  test('a notificação leva ao ciclo da ação; a que não tem ação ligada não oferece', async () => {
    abrir('/notificacoes-internas');
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir o ciclo da ação: Prazo da ação se aproxima' }));

    expect(await screen.findByText('endereço: /acoes-notificacao?ciclo=9')).toBeInTheDocument();
    expect(await screen.findByText(/Ciclo ativo: Vidas \/ Caucaia/)).toBeInTheDocument();
  });

  test('sem fase, a coluna mostra "-" e não uma etiqueta vazia; sem ação ligada, não há o que abrir', async () => {
    abrir('/notificacoes-internas');
    const linha = (await screen.findByText('Aviso sem ação')).closest('tr')!;

    expect(linha.querySelector('.ant-tag-purple')).toBeNull();
    expect(linha).toHaveTextContent('-');
    expect(screen.queryByRole('button', { name: /Abrir o ciclo da ação: Aviso sem ação/ })).not.toBeInTheDocument();
  });
});
