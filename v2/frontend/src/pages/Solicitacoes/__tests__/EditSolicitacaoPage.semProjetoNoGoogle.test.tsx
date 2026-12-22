/**
 * EditSolicitacaoPage — evento sem projeto (17/12/2026) que já está no Google Agenda (11/12/2026): as duas juntas.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import message from 'antd/es/message';

const { getSolicitacaoMock, updateSolicitacaoMock } = vi.hoisted(() => ({
  getSolicitacaoMock: vi.fn(),
  updateSolicitacaoMock: vi.fn(),
}));

vi.mock('../../../api/solicitacoes', () => ({
  getSolicitacao: getSolicitacaoMock,
  updateSolicitacao: updateSolicitacaoMock,
}));
vi.mock('../../../api/lookup', () => ({
  lookupMunicipiosWithFilters: vi.fn().mockResolvedValue([]),
  lookupProjetos: vi.fn().mockResolvedValue([]),
  lookupTiposEvento: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../../components/ComboBox', () => ({
  default: ({ id, disabled, 'aria-describedby': descrito }: { id?: string; disabled?: boolean; 'aria-describedby'?: string }) => (
    <button type="button" data-testid={id} disabled={disabled} aria-describedby={descrito}>
      {id}
    </button>
  ),
}));
vi.mock('../../../components/DateTimeRange', () => ({
  default: ({ motivoDaDataTravada }: { motivoDaDataTravada?: string }) => (
    <p data-testid="data-travada">{motivoDaDataTravada}</p>
  ),
}));
vi.mock('../../../components/FormadoresPicker', () => ({ default: () => null }));
vi.mock('../../../components/CoordenadoresPicker', () => ({ default: () => null }));

import { ComAcesso } from '../../../test/comAcesso';
import EditSolicitacaoPage from '../EditSolicitacaoPage';
import { RoteadorDeDados } from './roteadorDeDados';
import type { Solicitacao } from '../../../types';

function publicado(extra: Partial<Solicitacao> = {}): Solicitacao {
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
    observacoes: 'Levar o material',
    local: null,
    is_online: false,
    external_event_id: 'asv42',
    created_at: '2026-09-01T12:00:00Z',
    updated_at: '2026-09-01T12:00:00Z',
    participations: [],
    fluxo: 'NAO_SUPER',
    gcal_status: 'PUBLISHED',
    gcal_last_sync_at: null,
    gcal_last_error: null,
    meet_link: null,
    pode_tirar_do_google: true,
    ...extra,
  };
}

function renderPage() {
  return render(
    <RoteadorDeDados initialEntries={['/solicitacoes/42/editar']}>
      <ComAcesso policies={['create_solicitation_without_project']}>
        <Routes>
          <Route path="/solicitacoes/:id/editar" element={<EditSolicitacaoPage />} />
        </Routes>
      </ComAcesso>
    </RoteadorDeDados>,
  );
}

describe('EditSolicitacaoPage — evento sem projeto que está no Google', { timeout: 20000 }, () => {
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
    updateSolicitacaoMock.mockResolvedValue({ status: 'aprovado', atualizacao_pendente: true });
    vi.spyOn(message, 'success').mockImplementation(vi.fn()).mockClear();
    vi.spyOn(message, 'error').mockImplementation(vi.fn()).mockClear();
  });

  test('trava tipo, município, data e online, e deixa as observações livres', async () => {
    getSolicitacaoMock.mockResolvedValue(publicado());
    renderPage();

    await screen.findByDisplayValue('Comercial');
    expect(screen.getByText('Este evento está no Google Agenda')).toBeInTheDocument();
    for (const [campo, motivo] of [
      ['edit-tipo-evento', 'edit-tipo-travado'],
      ['edit-municipio', 'edit-municipio-travado'],
    ] as const) {
      expect(screen.getByTestId(campo)).toBeDisabled();
      expect(screen.getByTestId(campo)).toHaveAttribute('aria-describedby', motivo);
      expect(document.getElementById(motivo)).toHaveTextContent('Não muda enquanto o evento está no Google Agenda.');
    }
    expect(screen.getByRole('checkbox', { name: /Evento online/ })).toBeDisabled();
    expect(screen.getByTestId('data-travada')).toHaveTextContent('A data não muda');
    expect(screen.getByDisplayValue('Levar o material')).toBeEnabled();
  });

  test('o salvar reenvia os campos travados com o mesmo valor, sem projeto nem setor, e não diz só "atualizada"', async () => {
    getSolicitacaoMock.mockResolvedValue(publicado());
    renderPage();
    await screen.findByDisplayValue('Comercial');

    fireEvent.change(screen.getByDisplayValue('Levar o material'), { target: { value: 'Novo recado' } });
    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/ }));

    await waitFor(() => expect(updateSolicitacaoMock).toHaveBeenCalled());
    expect(updateSolicitacaoMock).toHaveBeenCalledWith(42, {
      municipio: 5,
      tipo_evento: 900,
      inicio: '2099-10-10T12:00:00Z',
      fim: '2099-10-10T15:00:00Z',
      segmento: null,
      observacoes: 'Novo recado',
      is_online: false,
    });
    await waitFor(() =>
      expect(message.success).toHaveBeenCalledWith(
        'Solicitação salva. A agenda do Google muda quando você atualizar em Publicar na agenda.',
        8,
      ),
    );
  });

  test('a recusa do servidor aparece inteira', async () => {
    const frase = 'Este evento está no Google Agenda: o município não muda.';
    updateSolicitacaoMock.mockRejectedValue(
      Object.assign(new Error('400'), { response: { status: 400, data: { errors: { municipio: [frase] } } } }),
    );
    getSolicitacaoMock.mockResolvedValue(publicado());
    renderPage();
    await screen.findByDisplayValue('Comercial');

    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/ }));

    await waitFor(() => expect(message.error).toHaveBeenCalledWith(frase, 10));
    expect(message.success).not.toHaveBeenCalled();
  });

  test('o que já terminou não abre para editar', async () => {
    getSolicitacaoMock.mockResolvedValue(publicado({ inicio: '2020-10-10T12:00:00Z', fim: '2020-10-10T15:00:00Z' }));
    renderPage();

    expect(await screen.findByText('Evento já terminou')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Salvar Alterações/ })).not.toBeInTheDocument();
  });
});
