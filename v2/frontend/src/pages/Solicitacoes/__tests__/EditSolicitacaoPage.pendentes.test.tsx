/**
 * EditSolicitacaoPage — aviso antecipado de evento PENDENTE de aprovação no mesmo horário. Só informa: sem
 * caixa de confirmação, sem alerta vermelho, sem travar o "Salvar". O que barra e o choque a confirmar
 * continuam chegando só no salvar (400/409); da prévia a Edição lê apenas os pendentes.
 *
 * Os campos do formulário (ComboBox/DateTimeRange/FormadoresPicker) são stubs: o formData vem do GET.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const { getSolicitacaoMock, updateSolicitacaoMock, checkAvailabilityManyMock } = vi.hoisted(() => ({
  getSolicitacaoMock: vi.fn(),
  updateSolicitacaoMock: vi.fn(),
  checkAvailabilityManyMock: vi.fn(),
}));

vi.mock('../../../api/solicitacoes', () => ({
  getSolicitacao: getSolicitacaoMock,
  updateSolicitacao: updateSolicitacaoMock,
}));
vi.mock('../../../api/availability', () => ({ checkAvailabilityMany: checkAvailabilityManyMock }));
vi.mock('../../../api/lookup', () => ({
  lookupMunicipiosWithFilters: vi.fn().mockResolvedValue([]),
  lookupProjetos: vi.fn().mockResolvedValue([]),
  lookupTiposEvento: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../../components/ComboBox', () => ({ default: () => null }));
vi.mock('../../../components/DateTimeRange', () => ({ default: () => null }));
vi.mock('../../../components/FormadoresPicker', () => ({ default: () => null }));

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
    { role: 'COORD_ACOMPANHA', usuario: { id: 8, username: 'coord2', first_name: 'Caio', last_name: 'Reis', email: '' } },
  ],
};

const PENDENTE = { ref_id: 12, detail: '#12, Projeto Alfa, Sobral-CE, 09:00 10/10–12:00 10/10' };
const FRASE =
  'Atenção: Ana Lima já está em um evento pendente de aprovação no mesmo horário ' +
  '(#12, Projeto Alfa, Sobral-CE, 09:00 10/10–12:00 10/10). Se os dois forem aprovados, haverá choque.';

describe('EditSolicitacaoPage — evento pendente no mesmo horário', { timeout: 20000 }, () => {
  beforeEach(() => {
    getSolicitacaoMock.mockReset().mockResolvedValue(SOLICITACAO);
    updateSolicitacaoMock.mockReset().mockResolvedValue(SOLICITACAO);
    checkAvailabilityManyMock.mockReset().mockResolvedValue({
      ok: true,
      results: [{ usuario_id: 7, ok: true, conflicts: [], warnings: [], pendentes: [PENDENTE] }],
    });
  });

  const abrir = async (): Promise<void> => {
    render(
      <RoteadorDeDados initialEntries={['/solicitacoes/42/editar']}>
        <Routes>
          <Route path="/solicitacoes/:id/editar" element={<EditSolicitacaoPage />} />
        </Routes>
      </RoteadorDeDados>,
    );
    await screen.findByText('Editar Solicitação #42');
  };
  const salvar = (): HTMLElement => screen.getByRole('button', { name: /salvar alterações/i });

  test('mostra o pendente antes de salvar, sem caixa de confirmação, e o Salvar segue liberado', async () => {
    await abrir();

    await waitFor(() => expect(document.body).toHaveTextContent(FRASE), { timeout: 5000 });
    expect(screen.queryByRole('checkbox', { name: 'Confirmo que é assim' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /salvar mesmo assim/i })).not.toBeInTheDocument();
    expect(salvar()).toBeEnabled();
    expect(salvar()).not.toHaveAttribute('aria-describedby');
  });

  test('pendente oculto: só o horário, sem número nem projeto, e o Salvar segue liberado', async () => {
    checkAvailabilityManyMock.mockResolvedValue({
      ok: true,
      results: [
        { usuario_id: 7, ok: true, conflicts: [], warnings: [], pendentes: [{ oculto: true, detail: '09:00 10/10–12:00 10/10' }] },
      ],
    });
    await abrir();

    await waitFor(
      () =>
        expect(document.body).toHaveTextContent(
          'Atenção: Ana Lima já está em um evento pendente que você não acompanha, no mesmo horário ' +
            '(09:00 10/10–12:00 10/10). Se os dois forem aprovados, haverá choque.',
        ),
      { timeout: 5000 },
    );
    expect(document.body).not.toHaveTextContent('Projeto Alfa');
    expect(screen.queryByRole('checkbox', { name: 'Confirmo que é assim' })).not.toBeInTheDocument();
    expect(salvar()).toBeEnabled();
  });

  test('pergunta ao servidor por quem ocupa a agenda, sem este evento, e não manda o projeto', async () => {
    await abrir();
    await waitFor(() => expect(checkAvailabilityManyMock).toHaveBeenCalled(), { timeout: 5000 });

    const corpo = checkAvailabilityManyMock.mock.calls[0]?.[0];
    // O responsável (1) não acompanha e não conta; entram a formadora (7) e o coordenador a mais (8).
    expect(corpo).toMatchObject({ usuarios_ids: [7, 8], municipio_id: 5, exclude_solicitacao_id: 42 });
    expect(corpo).not.toHaveProperty('projetos_ids');
  });

  test('salvar não depende do pendente: o pedido sai sem chave de confirmação', async () => {
    await abrir();
    await waitFor(() => expect(document.body).toHaveTextContent(FRASE), { timeout: 5000 });

    await userEvent.setup().click(salvar());

    await waitFor(() => expect(updateSolicitacaoMock).toHaveBeenCalledTimes(1));
    expect(updateSolicitacaoMock.mock.calls[0]).toHaveLength(2);
  });

  test('conflito e choque da prévia não aparecem na Edição: só o pendente', async () => {
    checkAvailabilityManyMock.mockResolvedValue({
      ok: false,
      results: [
        {
          usuario_id: 7,
          ok: false,
          conflicts: [{ code: 'X', title: 'Sobreposição', detail: 'Conflita com evento aprovado #5', ref_id: 5 }],
          warnings: [
            { code: 'C', title: 'Choque de horário', detail: 'parece um combo', ref_id: 6, chave: 'k1', caso: 'mesma_cidade' },
          ],
          pendentes: [PENDENTE],
        },
      ],
    });
    await abrir();

    await waitFor(() => expect(document.body).toHaveTextContent(FRASE), { timeout: 5000 });
    expect(screen.queryByText('Não é possível criar o evento')).not.toBeInTheDocument();
    expect(screen.queryByText(/parece um combo/)).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Confirmo que é assim' })).not.toBeInTheDocument();
    expect(salvar()).toBeEnabled();
  });

  test('prévia que falha não mostra nada e não trava o Salvar', async () => {
    checkAvailabilityManyMock.mockRejectedValue(Object.assign(new Error('403'), { status: 403 }));
    await abrir();
    await waitFor(() => expect(checkAvailabilityManyMock).toHaveBeenCalled(), { timeout: 5000 });

    expect(screen.queryByText(/Não foi possível verificar/)).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('pendente de aprovação no mesmo horário');
    expect(salvar()).toBeEnabled();
  });

  test('sem pendente, nada aparece', async () => {
    checkAvailabilityManyMock.mockResolvedValue({
      ok: true,
      results: [{ usuario_id: 7, ok: true, conflicts: [], warnings: [], pendentes: [] }],
    });
    await abrir();
    await waitFor(() => expect(checkAvailabilityManyMock).toHaveBeenCalled(), { timeout: 5000 });

    expect(document.body).not.toHaveTextContent('pendente de aprovação no mesmo horário');
  });

  test('evento que não se edita (no Google e já terminou) não consulta a agenda', async () => {
    getSolicitacaoMock.mockResolvedValue({ ...SOLICITACAO, status: 'aprovado', gcal_status: 'PUBLISHED' });
    render(
      <RoteadorDeDados initialEntries={['/solicitacoes/42/editar']}>
        <Routes>
          <Route path="/solicitacoes/:id/editar" element={<EditSolicitacaoPage />} />
        </Routes>
      </RoteadorDeDados>,
    );
    await screen.findByText('Evento já terminou');
    await new Promise((r) => setTimeout(r, 700)); // passa o debounce da checagem

    expect(checkAvailabilityManyMock).not.toHaveBeenCalled();
  });
});
