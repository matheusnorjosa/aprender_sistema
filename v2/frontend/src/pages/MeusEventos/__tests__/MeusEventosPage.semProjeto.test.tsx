/**
 * Meus Eventos — evento sem projeto (17/12/2026).
 *
 * No lugar do projeto a lista mostra "Sem projeto (setor)"; o evento antigo sem projeto e sem setor segue com "-".
 * No celular a coluna Projeto sobe para a linha expandida; o setor fica à vista na coluna da data. Quem só tem a
 * capacidade de criar evento sem projeto vê "Nova Solicitação" e o Editar do que criou.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import Modal from 'antd/es/modal';
import { MemoryRouter } from 'react-router';

const { getMyEventsMock } = vi.hoisted(() => ({ getMyEventsMock: vi.fn() }));

vi.mock('../../../api/me', () => ({ getMyEvents: getMyEventsMock }));

import type { AcoesDoEvento, MeEvent } from '../../../api/me';
import { ComAcesso } from '../../../test/comAcesso';
import { definirLarguraTela } from '../../../test/larguraTela';
import MeusEventosPage from '../MeusEventosPage';

vi.setConfig({ testTimeout: 20_000 });

const ACOES: AcoesDoEvento = {
  pode_editar: true,
  pode_excluir: true,
  motivo_de_nao_excluir: null,
  pode_tirar_do_google: false,
  exclui_marcando_cancelado: false,
  fluxo: 'NAO_SUPER',
  external_event_id: null,
};

function evento(overrides: Partial<MeEvent> = {}): MeEvent {
  return {
    id: 1,
    inicio: '2026-05-10T13:00:00Z',
    fim: '2026-05-10T17:00:00Z',
    municipio_nome: 'Sobral',
    projeto_nome: null,
    gerencia_nome: 'Comercial',
    tipo_evento_nome: 'Visita comercial',
    local: '',
    formadores: [],
    participantes: [],
    coordenador_nome: null,
    is_online: false,
    meet_link: null,
    status: 'aprovado',
    gcal_status: 'NONE',
    cancelado_na_agenda: false,
    publicado_fora_do_sistema: false,
    meu_papel: 'criei',
    acoes: ACOES,
    ...overrides,
  };
}

function renderComo(policies: readonly string[]): void {
  render(
    <MemoryRouter>
      <ComAcesso policies={policies}>
        <MeusEventosPage />
      </ComAcesso>
    </MemoryRouter>,
  );
}

function mostrar(eventos: MeEvent[]): void {
  getMyEventsMock.mockResolvedValue({ count: eventos.length, next: null, previous: null, results: eventos });
}

describe('Meus Eventos — evento sem projeto', () => {
  beforeEach(() => {
    getMyEventsMock.mockReset();
  });

  test('a coluna Projeto mostra "Sem projeto (setor)" no evento sem projeto', async () => {
    mostrar([evento()]);
    renderComo(['create_solicitation_without_project']);

    const linha = (await screen.findByText('Sobral')).closest('tr') as HTMLElement;
    expect(within(linha).getByText('Sem projeto (Comercial)')).toBeInTheDocument();
  });

  test('a coluna Projeto quebra linha em vez de cortar o "Sem projeto (setor)"', async () => {
    mostrar([evento({ gerencia_nome: 'Vidas' })]);
    renderComo(['create_solicitation_without_project']);

    const celula = (await screen.findByText('Sem projeto (Vidas)')).closest('td') as HTMLElement;
    expect(celula).not.toHaveClass('ant-table-cell-ellipsis');
  });

  test('o evento antigo sem projeto e sem setor segue com "-"', async () => {
    mostrar([evento({ gerencia_nome: null })]);
    renderComo(['create_solicitation']);

    const linha = (await screen.findByText('Sobral')).closest('tr') as HTMLElement;
    expect(within(linha).queryByText(/Sem projeto/)).not.toBeInTheDocument();
  });

  test('no celular o setor fica à vista, sem abrir a linha', async () => {
    mostrar([evento()]);
    renderComo(['create_solicitation_without_project']);
    await screen.findByText('Sobral');
    act(() => definirLarguraTela(360));

    expect(screen.queryByRole('columnheader', { name: 'Projeto' })).not.toBeInTheDocument();
    const linha = screen.getByText('Sobral').closest('tr') as HTMLElement;
    expect(within(linha).getByText('Sem projeto (Comercial)')).toBeInTheDocument();
  });

  test('o evento com projeto não ganha linha de setor no celular', async () => {
    mostrar([evento({ projeto_nome: 'Vidas', gerencia_nome: null })]);
    renderComo(['create_solicitation']);
    await screen.findByText('Sobral');
    act(() => definirLarguraTela(360));

    const linha = screen.getByText('Sobral').closest('tr') as HTMLElement;
    expect(within(linha).queryByText('Vidas')).not.toBeInTheDocument();
    expect(within(linha).queryByText(/Sem projeto/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Expandir linha/ }));
    expect(await screen.findByText('Vidas')).toBeInTheDocument();
  });

  test('a confirmação de excluir diz o setor do evento, não "sem projeto"', async () => {
    const confirmar = vi.spyOn(Modal, 'confirm').mockImplementation(() => ({ destroy: vi.fn(), update: vi.fn() }));
    mostrar([evento()]);
    renderComo(['create_solicitation_without_project']);
    await screen.findByText('Sobral');

    fireEvent.click(screen.getByRole('button', { name: /^Excluir/ }));

    const config = confirmar.mock.calls[0]![0];
    confirmar.mockRestore();
    expect(config.content).toBe('10/05/2026 10:00 · Sobral · Sem projeto (Comercial). Esta ação não pode ser desfeita.');
  });

  test('o campo de busca diz que acha também pelo setor', async () => {
    mostrar([evento()]);
    renderComo(['create_solicitation_without_project']);
    await screen.findByText('Sobral');

    expect(screen.getByPlaceholderText('Buscar por município, projeto, setor...')).toBeInTheDocument();
  });

  test('quem só tem a capacidade de evento sem projeto vê "Nova Solicitação" e o Editar do que criou', async () => {
    mostrar([evento()]);
    renderComo(['create_solicitation_without_project']);
    await screen.findByText('Sobral');

    expect(screen.getByRole('button', { name: /Nova Solicitação/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Editar/ })).toBeInTheDocument();
  });

  // Junto com a edição do publicado (11/12/2026): a linha que está no Google segue editável por quem a criou.
  test.each(['PUBLISHED', 'ERROR'] as const)('o sem projeto no Google (%s) segue com Editar', async (gcal_status) => {
    mostrar([
      evento({
        inicio: '2099-05-10T13:00:00Z',
        fim: '2099-05-10T17:00:00Z',
        gcal_status,
        acoes: { ...ACOES, pode_tirar_do_google: true, pode_publicar: false, external_event_id: 'asv42' },
      }),
    ]);
    renderComo(['create_solicitation_without_project']);
    await screen.findByText('Sobral');

    expect(screen.getByRole('button', { name: /^Editar/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Por que não dá para editar/ })).not.toBeInTheDocument();
  });
});

describe('Meus Eventos — publicar o próprio evento no Google', () => {
  beforeEach(() => {
    getMyEventsMock.mockReset();
  });

  const PUBLICAVEL: AcoesDoEvento = { ...ACOES, pode_publicar: true };
  const nomeDoLink = /^Publicar no Google: 10\/05\/2026 · Sobral$/;

  test.each([['create_solicitation_without_project'], ['publish_setor_solicitacao']])(
    'com pode_publicar e %s, a linha leva à tela de publicação (onde se conecta a conta Google)',
    async (policy) => {
      mostrar([evento({ acoes: PUBLICAVEL })]);
      renderComo([policy]);

      expect(await screen.findByRole('link', { name: nomeDoLink })).toHaveAttribute('href', '/solicitacoes/publicacao');
    },
  );

  test('o link parece link (sublinhado) e mostra o foco do teclado (WCAG 2.4.7)', async () => {
    mostrar([evento({ acoes: PUBLICAVEL })]);
    renderComo(['create_solicitation_without_project']);

    const link = await screen.findByRole('link', { name: nomeDoLink });
    // O reset do AntD tira o contorno de `a:focus`; a classe de `focus-visible` é mais forte.
    expect(link).toHaveClass('underline', 'focus:underline', 'focus-visible:outline', 'focus-visible:outline-2');
    expect(link.style.color).not.toBe('');
  });

  test('no celular o link continua à vista, na coluna Status', async () => {
    mostrar([evento({ acoes: PUBLICAVEL })]);
    renderComo(['create_solicitation_without_project']);
    await screen.findByText('Sobral');
    act(() => definirLarguraTela(360));

    expect(screen.getByRole('link', { name: nomeDoLink })).toBeInTheDocument();
  });

  test('sem pode_publicar (já publicado, pendente ou de outra pessoa) não há link', async () => {
    mostrar([evento({ acoes: { ...ACOES, pode_publicar: false } }), evento({ id: 2, municipio_nome: 'Crato', acoes: null })]);
    renderComo(['create_solicitation_without_project']);
    await screen.findByText('Sobral');

    expect(screen.queryByRole('link', { name: /Publicar no Google/ })).not.toBeInTheDocument();
  });

  test('quem não abre a tela de publicação (publica na Pré-agenda) não ganha um link sem saída', async () => {
    mostrar([evento({ acoes: PUBLICAVEL })]);
    renderComo(['create_solicitation', 'use_gcal']);
    await screen.findByText('Sobral');

    expect(screen.queryByRole('link', { name: /Publicar no Google/ })).not.toBeInTheDocument();
  });
});
