/**
 * EditSolicitacaoPage — choque de horário que só avisa (RD-01, 07/12/2026). A Edição não tem prévia:
 * o 409 `alertas_a_confirmar` mostra os avisos, a caixa "Confirmo que é assim" e "Salvar mesmo assim".
 *
 * Os campos do formulário (ComboBox/DateTimeRange/FormadoresPicker) são stubs: o formData vem do GET.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, test, vi } from 'vitest';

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
vi.mock('../../../components/ComboBox', () => ({ default: () => null }));
vi.mock('../../../components/DateTimeRange', () => ({ default: () => null }));
vi.mock('../../../components/FormadoresPicker', () => ({ default: () => null }));

import message from 'antd/es/message';
import EditSolicitacaoPage from '../EditSolicitacaoPage';

const SOLICITACAO = {
  id: 42,
  usuario: 1,
  municipio: 5,
  municipio_nome: 'Sobral',
  projeto: 10,
  projeto_nome: 'Vidas',
  tipo_evento: 2,
  tipo_evento_nome: 'Formação',
  inicio: '2026-10-10T12:00:00Z',
  fim: '2026-10-10T15:00:00Z',
  status: 'pendente',
  gcal_status: 'NONE',
  participations: [
    { role: 'FORMADOR', usuario: { id: 7, username: 'formador1', first_name: 'Ana', last_name: 'Lima', email: '' } },
  ],
};

const RECUSA = Object.assign(new Error('409'), {
  status: 409,
  response: {
    status: 409,
    data: {
      code: 'alertas_a_confirmar',
      detail: 'Confirme o choque de horário antes de salvar a alteração: Ana Lima tem outro evento no mesmo horário.',
      errors: {
        alertas: [
          {
            code: 'C',
            chave: 'k1',
            caso: 'mesma_cidade',
            title: 'Choque de horário',
            detail: 'Conflita com evento aprovado #5. Mesma cidade e projetos diferentes: parece um combo.',
            ref_id: 5,
            usuario_id: 7,
            usuario_nome: 'Ana Lima',
          },
        ],
      },
    },
  },
});

describe('EditSolicitacaoPage — choque de horário a confirmar', () => {
  beforeEach(() => {
    getSolicitacaoMock.mockReset().mockResolvedValue(SOLICITACAO);
    updateSolicitacaoMock.mockReset().mockRejectedValueOnce(RECUSA).mockResolvedValue(SOLICITACAO);
    vi.spyOn(message, 'error').mockImplementation(vi.fn()).mockClear();
    vi.spyOn(message, 'success').mockImplementation(vi.fn()).mockClear();
  });

  test('409 mostra os avisos, leva o foco à caixa e salva só depois de confirmar', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/solicitacoes/42/editar']}>
        <Routes>
          <Route path="/solicitacoes/:id/editar" element={<EditSolicitacaoPage />} />
        </Routes>
      </MemoryRouter>,
    );
    await screen.findByText('Editar Solicitação #42');
    expect(screen.queryByRole('button', { name: 'Salvar mesmo assim' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /salvar alterações/i }));

    const caixa = await screen.findByRole('checkbox', { name: 'Confirmo que é assim' });
    await waitFor(() => expect(caixa).toHaveFocus());
    expect(screen.getByText(/parece um combo/)).toBeInTheDocument();
    // O aviso tem a própria caixa: sem o toast de erro genérico.
    expect(message.error).not.toHaveBeenCalled();
    const mesmoAssim = screen.getByRole('button', { name: 'Salvar mesmo assim' });
    expect(mesmoAssim).toBeDisabled();

    await user.click(caixa);
    await user.click(mesmoAssim);

    await waitFor(() => expect(updateSolicitacaoMock).toHaveBeenCalledTimes(2));
    expect(updateSolicitacaoMock.mock.calls[1]?.[2]).toEqual(['k1']);
    expect(updateSolicitacaoMock.mock.calls[1]?.[1]).toEqual(updateSolicitacaoMock.mock.calls[0]?.[1]);
    await waitFor(() => expect(message.success).toHaveBeenCalledWith('Solicitação atualizada com sucesso!'));
  });
});
