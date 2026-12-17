/**
 * Meus Eventos — evento sem projeto (17/12/2026).
 *
 * No lugar do projeto a lista mostra "Sem projeto (setor)"; o evento antigo sem projeto e sem setor segue com "-".
 * No celular a coluna Projeto sobe para a linha expandida; o setor fica à vista na coluna da data. Quem só tem a
 * capacidade de criar evento sem projeto vê "Nova Solicitação" e o Editar do que criou.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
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

  test('quem só tem a capacidade de evento sem projeto vê "Nova Solicitação" e o Editar do que criou', async () => {
    mostrar([evento()]);
    renderComo(['create_solicitation_without_project']);
    await screen.findByText('Sobral');

    expect(screen.getByRole('button', { name: /Nova Solicitação/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Editar/ })).toBeInTheDocument();
  });
});
