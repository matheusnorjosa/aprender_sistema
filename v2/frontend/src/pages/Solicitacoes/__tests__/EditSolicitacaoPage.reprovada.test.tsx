/**
 * EditSolicitacaoPage — corrigir e reenviar a reprovada por decisão de pessoa (17/12/2026).
 *
 * O servidor diz quem pode (`pode_reenviar`: reprovada por pessoa, sem trava do Google, de quem criou ou é o
 * responsável). Quem pode lê o motivo da reprovação e "Salvar e reenviar" grava a correção e devolve o evento para
 * aprovação; quem não pode vê a trava de sempre. Os campos do formulário são stubs: o formData vem do GET.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const { getSolicitacaoMock, updateSolicitacaoMock, reenviarSolicitacaoMock } = vi.hoisted(() => ({
  getSolicitacaoMock: vi.fn(),
  updateSolicitacaoMock: vi.fn(),
  reenviarSolicitacaoMock: vi.fn(),
}));

vi.mock('../../../api/solicitacoes', () => ({
  getSolicitacao: getSolicitacaoMock,
  updateSolicitacao: updateSolicitacaoMock,
  reenviarSolicitacao: reenviarSolicitacaoMock,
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
import { ComAcesso } from '../../../test/comAcesso';
import EditSolicitacaoPage from '../EditSolicitacaoPage';
import { RoteadorDeDados } from './roteadorDeDados';

const MOTIVO = 'Troque o formador: ele já tem outro compromisso nesse dia.';
const SOLICITACAO = {
  id: 42,
  usuario: 1,
  municipio: 5,
  municipio_nome: 'Sobral',
  projeto: 10,
  projeto_nome: 'Vidas',
  tipo_evento: 2,
  tipo_evento_nome: 'Formação',
  inicio: '2099-10-10T12:00:00Z',
  fim: '2099-10-10T15:00:00Z',
  status: 'reprovado',
  fluxo: 'SUPER',
  gcal_status: 'NONE',
  motivo_reprovacao: MOTIVO,
  pode_reenviar: true,
  participations: [
    { role: 'FORMADOR', usuario: { id: 7, username: 'formador1', first_name: 'Ana', last_name: 'Lima', email: '' } },
  ],
};

function abrir(): ReturnType<typeof userEvent.setup> {
  const user = userEvent.setup();
  render(
    <ComAcesso policies={[]}>
      <RoteadorDeDados initialEntries={['/solicitacoes/42/editar']}>
        <Routes>
          <Route path="/solicitacoes/:id/editar" element={<EditSolicitacaoPage />} />
          <Route path="/solicitacoes/meus-eventos" element={<p>Lista de Meus Eventos</p>} />
        </Routes>
      </RoteadorDeDados>
    </ComAcesso>,
  );
  return user;
}

describe('EditSolicitacaoPage — reprovada por decisão de pessoa', { timeout: 20000 }, () => {
  beforeEach(() => {
    getSolicitacaoMock.mockReset().mockResolvedValue(SOLICITACAO);
    updateSolicitacaoMock.mockReset().mockResolvedValue(SOLICITACAO);
    reenviarSolicitacaoMock.mockReset().mockResolvedValue({ ...SOLICITACAO, status: 'pendente' });
    vi.spyOn(message, 'success').mockImplementation(vi.fn()).mockClear();
    vi.spyOn(message, 'warning').mockImplementation(vi.fn()).mockClear();
    vi.spyOn(message, 'error').mockImplementation(vi.fn()).mockClear();
  });

  test('abre o formulário com o motivo de quem reprovou à vista', async () => {
    abrir();

    expect(await screen.findByText('Esta solicitação foi reprovada. Corrija e reenvie para aprovação.')).toBeInTheDocument();
    expect(screen.getByText(MOTIVO)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Salvar e reenviar para aprovação/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Salvar Alterações/ })).not.toBeInTheDocument();
  });

  test('o texto do motivo vai como texto (sem interpretar marcação)', async () => {
    getSolicitacaoMock.mockResolvedValue({ ...SOLICITACAO, motivo_reprovacao: '<b>negrito</b>' });
    abrir();

    const motivo = await screen.findByText('<b>negrito</b>');
    expect(motivo.querySelector('b')).toBeNull();
  });

  test('decisão antiga sem texto: diz que não há motivo escrito, e ainda se corrige', async () => {
    getSolicitacaoMock.mockResolvedValue({ ...SOLICITACAO, motivo_reprovacao: null });
    abrir();

    expect(await screen.findByText('A reprovação não trouxe um motivo escrito.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Salvar e reenviar para aprovação/ })).toBeInTheDocument();
  });

  test('Salvar e reenviar: grava a correção, reenvia e volta para Meus Eventos', async () => {
    const user = abrir();

    await user.click(await screen.findByRole('button', { name: /Salvar e reenviar para aprovação/ }));

    await waitFor(() => expect(reenviarSolicitacaoMock).toHaveBeenCalledWith(42, []));
    expect(updateSolicitacaoMock).toHaveBeenCalledTimes(1);
    expect(updateSolicitacaoMock.mock.invocationCallOrder[0]).toBeLessThan(reenviarSolicitacaoMock.mock.invocationCallOrder[0]!);
    expect(message.success).toHaveBeenCalledWith('Solicitação corrigida e reenviada para aprovação.');
    expect(await screen.findByText('Lista de Meus Eventos')).toBeInTheDocument();
  });

  test('o reenvio falha depois de gravar: diz o que ficou feito e segue na página', async () => {
    reenviarSolicitacaoMock.mockRejectedValue(new Error('Este evento já está no Google Agenda.'));
    const user = abrir();

    await user.click(await screen.findByRole('button', { name: /Salvar e reenviar para aprovação/ }));

    await waitFor(() =>
      expect(message.error).toHaveBeenCalledWith(
        'As alterações foram salvas, mas o reenvio para aprovação falhou: Este evento já está no Google Agenda.',
      ),
    );
    expect(message.success).not.toHaveBeenCalled();
    expect(screen.queryByText('Lista de Meus Eventos')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Salvar e reenviar para aprovação/ })).toBeEnabled();
  });

  test('a gravação recusada não reenvia', async () => {
    updateSolicitacaoMock.mockRejectedValue(Object.assign(new Error('x'), { response: { status: 400, data: { detail: 'x' } } }));
    const user = abrir();

    await user.click(await screen.findByRole('button', { name: /Salvar e reenviar para aprovação/ }));

    await waitFor(() => expect(message.error).toHaveBeenCalled());
    expect(reenviarSolicitacaoMock).not.toHaveBeenCalled();
  });

  test('o responsável que não criou troca o responsável: a recusa do servidor aparece e nada é reenviado', async () => {
    const recusa = 'Só quem criou o evento pode trocar o responsável de uma reprovada.';
    updateSolicitacaoMock.mockRejectedValue(
      Object.assign(new Error('x'), { response: { status: 400, data: { errors: { coordenador: [recusa] } } } }),
    );
    const user = abrir();

    await user.click(await screen.findByRole('button', { name: /Salvar e reenviar para aprovação/ }));

    await waitFor(() => expect(message.error).toHaveBeenCalledWith(recusa));
    expect(reenviarSolicitacaoMock).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Salvar e reenviar para aprovação/ })).toBeEnabled();
    expect(screen.getByText(MOTIVO)).toBeInTheDocument();
  });

  test('sem `pode_reenviar` (outra pessoa, ou reprovada pelo Google): o formulário não abre', async () => {
    getSolicitacaoMock.mockResolvedValue({ ...SOLICITACAO, pode_reenviar: false, motivo_reprovacao: null });
    abrir();

    expect(await screen.findByText('Solicitação reprovada')).toBeInTheDocument();
    expect(screen.getByText(/Solicitações reprovadas não podem ser editadas/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Salvar e reenviar/ })).not.toBeInTheDocument();
  });

  test('pendente segue com o Salvar de sempre e não reenvia', async () => {
    getSolicitacaoMock.mockResolvedValue({ ...SOLICITACAO, status: 'pendente', motivo_reprovacao: null, pode_reenviar: false });
    const user = abrir();

    await user.click(await screen.findByRole('button', { name: /Salvar Alterações/ }));

    await waitFor(() => expect(updateSolicitacaoMock).toHaveBeenCalled());
    expect(reenviarSolicitacaoMock).not.toHaveBeenCalled();
    expect(screen.queryByText(/Esta solicitação foi reprovada/)).not.toBeInTheDocument();
  });
});
