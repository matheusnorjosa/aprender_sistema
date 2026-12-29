/**
 * EditSolicitacaoPage — Formadores opcional em "Gestão Escolar" + "Acompanhamento" (decisão de 21/12/2026).
 *
 * Mesma regra da criação: só o projeto de nome exatamente "Gestão Escolar" com o tipo "Acompanhamento" salva sem
 * formador; as séries, outros projetos e outros tipos continuam exigindo. Sem formador, "o coordenador acompanha"
 * vale Sim sozinho, mas só quando a pessoa tira o último formador: o evento que já estava salvo não muda ao abrir
 * (mudar o que foi aprovado devolveria o evento para aprovação sem ninguém mexer).
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import message from 'antd/es/message';

const { getSolicitacaoMock, updateSolicitacaoMock, novaLista } = vi.hoisted(() => ({
  getSolicitacaoMock: vi.fn(),
  updateSolicitacaoMock: vi.fn(),
  novaLista: { value: [] as { id: number; label: string; avaliavel?: boolean }[] },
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
vi.mock('../../../components/FormadoresPicker', () => ({
  default: ({ onChange, 'aria-describedby': descricao }: { onChange: (v: typeof novaLista.value) => void; 'aria-describedby'?: string }) => (
    <>
      <button type="button" aria-describedby={descricao} onClick={() => onChange(novaLista.value)}>
        Trocar formadores
      </button>
      <button type="button" onClick={() => onChange([])}>
        Esvaziar formadores
      </button>
    </>
  ),
}));

import EditSolicitacaoPage from '../EditSolicitacaoPage';
import { RoteadorDeDados } from './roteadorDeDados';
import type { Solicitacao } from '../../../types';

function makeSolic(extra: Partial<Solicitacao> = {}): Solicitacao {
  return {
    id: 42,
    usuario: 1,
    municipio: 5,
    municipio_nome: 'Sobral',
    projeto: 10,
    projeto_nome: 'Gestão Escolar',
    tipo_evento: 2,
    tipo_evento_nome: 'Acompanhamento',
    tipo: null,
    encontro: null,
    segmento: null,
    coordenador_acompanha: false,
    coordenador: 1,
    coordenador_nome: 'Coordenadora Teste',
    pretende_avaliar_formador: null,
    formador_avaliado: null,
    avaliaveis_ids: [99],
    projeto_pergunta_avaliar_formador: true,
    inicio: '2026-10-10T12:00:00Z',
    fim: '2026-10-10T15:00:00Z',
    status: 'aprovado',
    observacoes: null,
    local: null,
    is_online: false,
    external_event_id: null,
    created_at: '2026-09-01T12:00:00Z',
    updated_at: '2026-09-01T12:00:00Z',
    participations: [
      {
        usuario: { id: 99, username: 'formador1', first_name: 'Formador', last_name: 'Teste', email: 'b@example.invalid' },
        guest_email: null,
        guest_nome: null,
        email: 'b@example.invalid',
        role: 'FORMADOR',
        ch_horas: null,
        observacao: null,
      },
    ] as unknown as Solicitacao['participations'],
    fluxo: 'NAO_SUPER',
    gcal_status: 'NONE',
    gcal_last_sync_at: null,
    gcal_last_error: null,
    meet_link: null,
    ...extra,
  };
}

function renderPage() {
  return render(
    <RoteadorDeDados initialEntries={['/solicitacoes/42/editar']}>
      <Routes>
        <Route path="/solicitacoes/:id/editar" element={<EditSolicitacaoPage />} />
      </Routes>
    </RoteadorDeDados>,
  );
}

const ACOMPANHA = /O coordenador responsável vai acompanhar o evento\?/;
const MSG_SEM_FORMADOR = 'Por favor, selecione pelo menos um formador';
const MSG_SEM_RESPOSTA = 'Responda se o coordenador responsável vai acompanhar o evento.';
const AJUDA = 'Opcional neste evento. Sem formador, o coordenador acompanha e a agenda dele é conferida.';

const resposta = (valor: 'Sim' | 'Não'): HTMLElement => within(screen.getByRole('radiogroup', { name: ACOMPANHA })).getByLabelText(valor);
const esvaziar = (): void => fireEvent.click(screen.getByRole('button', { name: 'Esvaziar formadores' }));
const salvar = (): void => fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/ }));
const formadoresObrigatorio = (): boolean => screen.getByText('Formadores').closest('label')!.classList.contains('ant-form-item-required');

/** Abre o evento sem formador (nenhuma participação). */
const SEM_FORMADOR = { participations: [] as unknown as Solicitacao['participations'], avaliaveis_ids: [] };

describe('EditSolicitacaoPage — Formadores opcional (21/12/2026)', { timeout: 20000 }, () => {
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
    getSolicitacaoMock.mockReset();
    updateSolicitacaoMock.mockReset();
    updateSolicitacaoMock.mockResolvedValue({});
    novaLista.value = [{ id: 99, label: 'Formador Teste', avaliavel: true }];
    vi.spyOn(message, 'error').mockImplementation(vi.fn()).mockClear();
  });

  test('tirar o último formador: Sim sozinho no lugar do Não, ajuda à vista e salva sem formador', async () => {
    getSolicitacaoMock.mockResolvedValue(makeSolic());
    renderPage();
    await screen.findByText('Coordenadora Teste (responsável)');
    expect(formadoresObrigatorio()).toBe(false);
    expect(resposta('Não')).toBeChecked();

    esvaziar();
    expect(resposta('Sim')).toBeChecked();
    expect(screen.getByRole('button', { name: 'Trocar formadores' })).toHaveAccessibleDescription(AJUDA);

    salvar();
    await waitFor(() => expect(updateSolicitacaoMock).toHaveBeenCalled());
    const payload = updateSolicitacaoMock.mock.calls[0][1];
    expect(payload.coordenador_acompanha).toBe(true);
    expect(payload.extra_participants.formador_ids).toEqual([]);
    expect(message.error).not.toHaveBeenCalled();
  });

  test('o Sim marcado pela pessoa fica quando o último formador sai', async () => {
    getSolicitacaoMock.mockResolvedValue(makeSolic({ coordenador_acompanha: true }));
    renderPage();
    await screen.findByText('Coordenadora Teste (responsável)');
    esvaziar();
    expect(resposta('Sim')).toBeChecked();
    salvar();
    await waitFor(() => expect(updateSolicitacaoMock).toHaveBeenCalled());
    expect(updateSolicitacaoMock.mock.calls[0][1].coordenador_acompanha).toBe(true);
  });

  test('o evento que já estava salvo sem formador abre como foi salvo: o Não não vira Sim ao abrir', async () => {
    getSolicitacaoMock.mockResolvedValue(makeSolic({ ...SEM_FORMADOR, coordenador_acompanha: false }));
    renderPage();
    await screen.findByText('Coordenadora Teste (responsável)');
    expect(resposta('Não')).toBeChecked();
    expect(resposta('Sim')).not.toBeChecked();
    salvar();
    await waitFor(() => expect(updateSolicitacaoMock).toHaveBeenCalled());
    expect(updateSolicitacaoMock.mock.calls[0][1].coordenador_acompanha).toBe(false);
  });

  test('voltando um formador depois do Sim automático, a pessoa responde de novo', async () => {
    getSolicitacaoMock.mockResolvedValue(makeSolic());
    renderPage();
    await screen.findByText('Coordenadora Teste (responsável)');
    esvaziar();
    expect(resposta('Sim')).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Trocar formadores' }));
    expect(resposta('Sim')).not.toBeChecked();
    expect(resposta('Não')).not.toBeChecked();
    salvar();
    await waitFor(() => expect(message.error).toHaveBeenCalledWith(MSG_SEM_RESPOSTA));
    expect(updateSolicitacaoMock).not.toHaveBeenCalled();
  });

  test.each([
    ['Gestão Escolar com outro tipo', 'Gestão Escolar', 'Formação'],
    ['outro projeto com Acompanhamento', 'Vidas', 'Acompanhamento'],
    ['a série "Gestão Escolar 1" com Acompanhamento', 'Gestão Escolar 1', 'Acompanhamento'],
  ])('%s continua exigindo formador', async (_caso, projeto, tipo) => {
    getSolicitacaoMock.mockResolvedValue(makeSolic({ projeto_nome: projeto, tipo_evento_nome: tipo }));
    renderPage();
    await screen.findByText('Coordenadora Teste (responsável)');
    expect(formadoresObrigatorio()).toBe(true);
    esvaziar();
    expect(resposta('Sim')).not.toBeChecked();
    salvar();
    await waitFor(() => expect(message.error).toHaveBeenCalledWith(MSG_SEM_FORMADOR));
    expect(updateSolicitacaoMock).not.toHaveBeenCalled();
  });
});
