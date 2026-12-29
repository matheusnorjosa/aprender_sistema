/**
 * EditSolicitacaoPage — choque de horário que só avisa (RD-01, 07/12/2026). A Edição não antecipa o choque
 * (só o evento pendente, que não impede): o 409 `alertas_a_confirmar` mostra os avisos, a caixa
 * "Confirmo que é assim" e "Salvar mesmo assim".
 *
 * Os campos do formulário (ComboBox/DateTimeRange/FormadoresPicker) são stubs: o formData vem do GET.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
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
import { RoteadorDeDados } from './roteadorDeDados';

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

describe('EditSolicitacaoPage — choque de horário a confirmar', { timeout: 20000 }, () => {
  beforeEach(() => {
    getSolicitacaoMock.mockReset().mockResolvedValue(SOLICITACAO);
    updateSolicitacaoMock.mockReset().mockRejectedValueOnce(RECUSA).mockResolvedValue(SOLICITACAO);
    vi.spyOn(message, 'error').mockImplementation(vi.fn()).mockClear();
    vi.spyOn(message, 'success').mockImplementation(vi.fn()).mockClear();
  });

  const abrir = async (): Promise<ReturnType<typeof userEvent.setup>> => {
    const user = userEvent.setup();
    render(
      <RoteadorDeDados initialEntries={['/solicitacoes/42/editar']}>
        <Routes>
          <Route path="/solicitacoes/:id/editar" element={<EditSolicitacaoPage />} />
        </Routes>
      </RoteadorDeDados>,
    );
    await screen.findByText('Editar Solicitação #42');
    return user;
  };
  const salvar = (): HTMLElement => screen.getByRole('button', { name: /salvar alterações/i });
  const caixaDeConfirmar = (): Promise<HTMLElement> => screen.findByRole('checkbox', { name: 'Confirmo que é assim' });
  const VOLTA = 'Ao salvar, o evento pode voltar para aprovação.';

  test('409 mostra os avisos, leva o foco à caixa e salva só depois de confirmar', async () => {
    const user = await abrir();
    expect(screen.queryByRole('button', { name: /salvar mesmo assim/i })).not.toBeInTheDocument();
    await user.click(salvar());

    const caixa = await screen.findByRole('checkbox', { name: 'Confirmo que é assim' });
    await waitFor(() => expect(caixa).toHaveFocus());
    expect(screen.getByText(/parece um combo/)).toBeInTheDocument();
    // O aviso tem a própria caixa: sem o toast de erro genérico.
    expect(message.error).not.toHaveBeenCalled();
    // Com o choque na tela há um jeito só de salvar, e o botão desabilitado aponta a caixa.
    expect(screen.queryByRole('button', { name: /salvar alterações/i })).not.toBeInTheDocument();
    const mesmoAssim = screen.getByRole('button', { name: /salvar mesmo assim/i });
    expect(mesmoAssim).toBeDisabled();
    const descritoPor = mesmoAssim.getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(descritoPor)).toContainElement(caixa);
    expect(screen.queryByText(VOLTA)).not.toBeInTheDocument();

    await user.click(caixa);
    await user.click(mesmoAssim);

    await waitFor(() => expect(updateSolicitacaoMock).toHaveBeenCalledTimes(2));
    expect(updateSolicitacaoMock.mock.calls[1]?.[2]).toEqual(['k1']);
    expect(updateSolicitacaoMock.mock.calls[1]?.[1]).toEqual(updateSolicitacaoMock.mock.calls[0]?.[1]);
    await waitFor(() => expect(message.success).toHaveBeenCalledWith('Solicitação atualizada com sucesso!'));
  });

  test('SUPER aprovada que vira online avisa antes de salvar que pode voltar para aprovação', async () => {
    getSolicitacaoMock.mockResolvedValue({ ...SOLICITACAO, status: 'aprovado', fluxo: 'SUPER', is_online: false });
    const [alerta] = RECUSA.response.data.errors.alertas;
    updateSolicitacaoMock.mockReset().mockRejectedValue({
      response: { status: 409, data: { code: 'alertas_a_confirmar', errors: { alertas: [{ ...alerta, caso: 'online' }] } } },
    });
    const user = await abrir();
    await user.click(screen.getByRole('checkbox', { name: /evento online/i }));
    await user.click(salvar());

    await caixaDeConfirmar();
    expect(screen.getByText(VOLTA)).toBeInTheDocument();
  });

  test('mudar o formulário depois do 409 tira o aviso do choque antigo', async () => {
    const user = await abrir();
    await user.click(salvar());
    await user.click(await caixaDeConfirmar());

    await user.click(screen.getByRole('checkbox', { name: /evento online/i }));

    expect(screen.queryByRole('checkbox', { name: 'Confirmo que é assim' })).not.toBeInTheDocument();
    expect(screen.queryByText(/parece um combo/)).not.toBeInTheDocument();
    expect(salvar()).toBeEnabled();
  });

  test('salvar que falha por outro motivo não deixa a caixa marcada para o próximo 409', async () => {
    updateSolicitacaoMock.mockReset().mockRejectedValueOnce(RECUSA).mockRejectedValueOnce(new Error('500')).mockRejectedValue(RECUSA);
    const user = await abrir();
    await user.click(salvar());
    await user.click(await caixaDeConfirmar());
    await user.click(screen.getByRole('button', { name: /salvar mesmo assim/i }));
    await waitFor(() => expect(message.error).toHaveBeenCalled());

    await user.click(salvar());

    expect(await caixaDeConfirmar()).not.toBeChecked();
  });
});
