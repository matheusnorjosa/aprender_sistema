/**
 * EditSolicitacaoPage — evento sem projeto (17/12/2026).
 *
 * O evento sem projeto é do setor de quem o criou. Na edição somem projeto, Nº da formação, formadores,
 * responsável e as perguntas; o setor aparece só para ler; o município não depende do projeto. A fronteira não
 * se cruza: o evento sem projeto só troca para tipo que não exige projeto, e o com projeto só para tipo que exige.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import message from 'antd/es/message';

const { getSolicitacaoMock, updateSolicitacaoMock, lookupMunicipiosMock, lookupTiposMock, vistos } = vi.hoisted(() => ({
  getSolicitacaoMock: vi.fn(),
  updateSolicitacaoMock: vi.fn(),
  lookupMunicipiosMock: vi.fn(),
  lookupTiposMock: vi.fn(),
  /** O que a lista de tipos entregou ao campo (já com o filtro da fronteira). */
  vistos: { tipos: [] as Array<Record<string, unknown>> },
}));

vi.mock('../../../api/solicitacoes', () => ({
  getSolicitacao: getSolicitacaoMock,
  updateSolicitacao: updateSolicitacaoMock,
}));
vi.mock('../../../api/lookup', () => ({
  lookupMunicipiosWithFilters: lookupMunicipiosMock,
  lookupProjetos: vi.fn().mockResolvedValue([]),
  lookupTiposEvento: lookupTiposMock,
}));
vi.mock('../../../components/ComboBox', () => ({
  default: ({
    id,
    lookupFunction,
    onChange,
  }: {
    id?: string;
    lookupFunction: (q: string) => Promise<Array<Record<string, unknown>>>;
    onChange?: (item: unknown) => void;
  }) => (
    <button
      type="button"
      data-testid={id}
      onClick={() => {
        void lookupFunction('').then((itens) => {
          if (id === 'edit-tipo-evento') vistos.tipos = itens;
        });
        // Escolher outro município muda o que a aprovação aprovou.
        if (id === 'edit-municipio') onChange?.({ id: 6, label: 'Crato' });
      }}
    >
      {id}
    </button>
  ),
}));
vi.mock('../../../components/DateTimeRange', () => ({ default: () => null }));
vi.mock('../../../components/FormadoresPicker', () => ({ default: () => <div data-testid="formadores-picker" /> }));
vi.mock('../../../components/CoordenadoresPicker', () => ({ default: () => <div data-testid="coordenadores-picker" /> }));

import { ComAcesso } from '../../../test/comAcesso';
import EditSolicitacaoPage from '../EditSolicitacaoPage';
import { RoteadorDeDados } from './roteadorDeDados';
import type { Solicitacao } from '../../../types';

const COM_PROJETO = { id: 2, label: 'Formação', exige_projeto: true };
const SEM_PROJETO = { id: 900, label: 'Visita comercial', exige_projeto: false };

function makeSolic(extra: Partial<Solicitacao> = {}): Solicitacao {
  return {
    id: 42,
    usuario: 1,
    municipio: 5,
    municipio_nome: 'Sobral',
    projeto: null,
    projeto_nome: null,
    gerencia: 7,
    gerencia_nome: 'Comercial',
    sem_projeto: true,
    tipo_evento: 900,
    tipo_evento_nome: 'Visita comercial',
    tipo_evento_exige_projeto: false,
    tipo: null,
    encontro: null,
    segmento: null,
    coordenador_acompanha: true,
    coordenador: 1,
    coordenador_nome: 'Ana Coordenadora',
    inicio: '2099-10-10T12:00:00Z',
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
    ...extra,
  };
}

function renderPage(policies: readonly string[] = []) {
  return render(
    <RoteadorDeDados initialEntries={['/solicitacoes/42/editar']}>
      <ComAcesso policies={policies}>
        <Routes>
          <Route path="/solicitacoes/:id/editar" element={<EditSolicitacaoPage />} />
        </Routes>
      </ComAcesso>
    </RoteadorDeDados>,
  );
}

describe('EditSolicitacaoPage — evento sem projeto', { timeout: 20000 }, () => {
  beforeEach(() => {
    if (!window.matchMedia) {
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        value: vi.fn().mockImplementation((query: string) => ({
          matches: false,
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        })),
      });
    }
    vi.clearAllMocks();
    vistos.tipos = [];
    updateSolicitacaoMock.mockResolvedValue({ status: 'aprovado' });
    lookupMunicipiosMock.mockResolvedValue([]);
    lookupTiposMock.mockResolvedValue([COM_PROJETO, SEM_PROJETO]);
    vi.spyOn(message, 'error').mockImplementation(vi.fn()).mockClear();
  });

  test('mostra o setor para ler e esconde projeto, Nº da formação, formadores, responsável e perguntas', async () => {
    getSolicitacaoMock.mockResolvedValue(makeSolic());
    renderPage();

    // O setor é só para ler, mas é um campo com rótulo: o leitor de tela diz "Setor, Comercial, somente leitura".
    const setor = await screen.findByLabelText('Setor');
    expect(setor).toHaveValue('Comercial');
    expect(setor).toHaveAttribute('readonly');
    expect(screen.queryByTestId('edit-projeto')).not.toBeInTheDocument();
    expect(screen.queryByTestId('edit-projeto-2')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Nº da formação/)).not.toBeInTheDocument();
    expect(screen.queryByTestId('formadores-picker')).not.toBeInTheDocument();
    expect(screen.queryByTestId('coordenadores-picker')).not.toBeInTheDocument();
    expect(screen.queryByText(/vai acompanhar o evento/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Você pretende avaliar/)).not.toBeInTheDocument();
    // O que vale para qualquer evento fica.
    expect(screen.getByTestId('edit-tipo-evento')).toBeInTheDocument();
    expect(screen.getByTestId('edit-municipio')).toBeInTheDocument();
  });

  test('com pode_publicar, o detalhe leva à tela de publicação; sem ele, não', async () => {
    getSolicitacaoMock.mockResolvedValue(makeSolic({ pode_publicar: true }));
    const { unmount } = renderPage(['create_solicitation_without_project']);
    const link = await screen.findByRole('link', { name: 'Publicar no Google' });
    expect(link).toHaveAttribute('href', '/solicitacoes/publicacao');
    // O mesmo link de Meus Eventos: parece link e mostra o foco do teclado.
    expect(link).toHaveClass('underline', 'focus:underline', 'focus-visible:outline');
    unmount();

    getSolicitacaoMock.mockResolvedValue(makeSolic({ pode_publicar: false }));
    renderPage(['create_solicitation_without_project']);
    await screen.findByDisplayValue('Comercial');
    expect(screen.queryByRole('link', { name: 'Publicar no Google' })).not.toBeInTheDocument();
  });

  // Evento no Google (editável desde 11/12/2026): quem publica o sem projeto é também quem o criou, e a tela não manda
  // "pedir a quem publica"; salvar não escreve no Google, então a mensagem diz o que falta.
  test.each([
    [true, 'atualize a agenda em Publicar na agenda', 'quando você atualizar em Publicar na agenda.'],
    [false, 'quem publica (Controle ou DAT', 'quando quem publica'],
  ])('publicado no Google (pode publicar: %s): o aviso e o salvar dizem quem atualiza a agenda', async (pode, aviso, salvo) => {
    const sucesso = vi.spyOn(message, 'success').mockImplementation(vi.fn()).mockClear();
    getSolicitacaoMock.mockResolvedValue(
      makeSolic({ gcal_status: 'PUBLISHED', external_event_id: 'asv42', pode_tirar_do_google: pode }),
    );
    updateSolicitacaoMock.mockResolvedValue({ status: 'aprovado', atualizacao_pendente: true });
    renderPage(['create_solicitation_without_project']);
    await screen.findByDisplayValue('Comercial');
    expect(screen.getByText(new RegExp(`Depois de salvar, .*${aviso.replace('(', '\\(')}`))).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/ }));

    await waitFor(() => expect(sucesso).toHaveBeenCalledWith(expect.stringContaining(salvo), 8));
  });

  test('salva só o que o evento sem projeto leva, sem o setor nem o projeto', async () => {
    getSolicitacaoMock.mockResolvedValue(makeSolic({ segmento: 'Fundamental I', observacoes: 'Levar o material' }));
    renderPage();
    await screen.findByDisplayValue('Comercial');

    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/ }));

    await waitFor(() => expect(updateSolicitacaoMock).toHaveBeenCalled());
    expect(updateSolicitacaoMock.mock.calls[0]?.[1]).toEqual({
      municipio: 5,
      tipo_evento: 900,
      inicio: '2099-10-10T12:00:00Z',
      fim: '2099-10-10T15:00:00Z',
      segmento: 'Fundamental I',
      observacoes: 'Levar o material',
      is_online: false,
    });
    expect(message.error).not.toHaveBeenCalled();
  });

  test('trocar o município salva só o que o evento sem projeto leva, com o município novo', async () => {
    getSolicitacaoMock.mockResolvedValue(makeSolic({ segmento: 'Fundamental I', observacoes: 'Levar o material', is_online: true }));
    renderPage();
    await screen.findByDisplayValue('Comercial');

    fireEvent.click(screen.getByTestId('edit-municipio'));
    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/ }));

    await waitFor(() => expect(updateSolicitacaoMock).toHaveBeenCalledTimes(1));
    // É o que a tela manda de verdade (PATCH): nada de setor, projeto, coordenador nem pessoas.
    expect(updateSolicitacaoMock.mock.calls[0]?.[1]).toEqual({
      municipio: 6,
      tipo_evento: 900,
      inicio: '2099-10-10T12:00:00Z',
      fim: '2099-10-10T15:00:00Z',
      segmento: 'Fundamental I',
      observacoes: 'Levar o material',
      is_online: true,
    });
    expect(updateSolicitacaoMock.mock.calls[0]).toHaveLength(2);
  });

  test('a ajuda do Segmento não promete o título do Google: o servidor não o manda no evento sem projeto', async () => {
    getSolicitacaoMock.mockResolvedValue(makeSolic());
    renderPage();
    await screen.findByDisplayValue('Comercial');

    expect(screen.getByText('Fica só no sistema; não vai para o Google.')).toBeInTheDocument();
    expect(screen.queryByText('Aparece no título do evento no Google.')).not.toBeInTheDocument();
  });

  test('no evento com projeto a ajuda do Segmento segue prometendo o título', async () => {
    getSolicitacaoMock.mockResolvedValue(
      makeSolic({ projeto: 10, projeto_nome: 'Vidas', gerencia: null, gerencia_nome: null, sem_projeto: false, tipo_evento: 2 }),
    );
    renderPage();
    await screen.findByTestId('edit-projeto');

    expect(screen.getByText('Aparece no título do evento no Google.')).toBeInTheDocument();
  });

  test('o município é buscado sem projeto nem regra de compra', async () => {
    getSolicitacaoMock.mockResolvedValue(makeSolic());
    renderPage();
    await screen.findByDisplayValue('Comercial');

    fireEvent.click(screen.getByTestId('edit-municipio'));

    await waitFor(() => expect(lookupMunicipiosMock).toHaveBeenCalledWith({ q: '' }));
  });

  test('o evento sem projeto só troca para tipo que não exige projeto', async () => {
    getSolicitacaoMock.mockResolvedValue(makeSolic());
    renderPage();
    await screen.findByDisplayValue('Comercial');

    fireEvent.click(screen.getByTestId('edit-tipo-evento'));

    await waitFor(() => expect(vistos.tipos).toEqual([SEM_PROJETO]));
  });

  test('o evento com projeto só troca para tipo que exige projeto', async () => {
    getSolicitacaoMock.mockResolvedValue(
      makeSolic({
        projeto: 10,
        projeto_nome: 'Vidas',
        gerencia: null,
        gerencia_nome: null,
        sem_projeto: false,
        tipo_evento: 2,
        tipo_evento_nome: 'Formação',
        tipo_evento_exige_projeto: true,
        fluxo: 'NAO_SUPER',
      }),
    );
    renderPage();
    expect(await screen.findByTestId('edit-projeto')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('edit-tipo-evento'));

    await waitFor(() => expect(vistos.tipos).toEqual([COM_PROJETO]));
    expect(screen.queryByText('Setor')).not.toBeInTheDocument();
  });

  test('o antigo sem projeto e sem setor segue como evento com projeto: o projeto é obrigatório', async () => {
    getSolicitacaoMock.mockResolvedValue(
      makeSolic({ gerencia: null, gerencia_nome: null, sem_projeto: false, tipo_evento: 2, tipo_evento_nome: 'Formação' }),
    );
    renderPage();
    expect(await screen.findByTestId('edit-projeto')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/ }));

    await waitFor(() => expect(message.error).toHaveBeenCalledWith('Por favor, selecione um projeto'));
    expect(updateSolicitacaoMock).not.toHaveBeenCalled();
  });

  test('mudar o município do evento sem projeto não o devolve para aprovação, nem se o fluxo vier SUPER', async () => {
    getSolicitacaoMock.mockResolvedValue(makeSolic({ fluxo: 'SUPER' }));
    renderPage();
    await screen.findByDisplayValue('Comercial');

    fireEvent.click(screen.getByTestId('edit-municipio'));

    await waitFor(() => expect(lookupMunicipiosMock).toHaveBeenCalled());
    expect(screen.queryByText('Esta mudança volta o evento para aprovação.')).not.toBeInTheDocument();
  });

  test('o mesmo no evento com projeto SUPER: avisa que volta para aprovação', async () => {
    getSolicitacaoMock.mockResolvedValue(
      makeSolic({
        projeto: 10,
        projeto_nome: 'Vidas',
        gerencia: null,
        gerencia_nome: null,
        sem_projeto: false,
        tipo_evento: 2,
        tipo_evento_nome: 'Formação',
        fluxo: 'SUPER',
      }),
    );
    renderPage();
    await screen.findByTestId('edit-projeto');

    fireEvent.click(screen.getByTestId('edit-municipio'));

    expect(await screen.findByText('Esta mudança volta o evento para aprovação.')).toBeInTheDocument();
  });
});
