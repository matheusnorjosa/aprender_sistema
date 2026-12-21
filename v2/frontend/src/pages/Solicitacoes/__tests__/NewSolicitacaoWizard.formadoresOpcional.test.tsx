/**
 * Nova Solicitação — Formadores opcional em "Gestão Escolar" + "Acompanhamento" (decisão de 21/12/2026).
 *
 * - Só nesse par (projeto de nome exatamente "Gestão Escolar" e tipo "Acompanhamento", comparados pelo nome
 *   sem acento nem maiúscula) o evento pode ir sem formador. As séries ("Gestão Escolar 1"...), outros projetos
 *   e outros tipos continuam exigindo.
 * - Sem formador, "o coordenador acompanha" vale Sim sozinho, para a agenda do coordenador ser conferida (RD-01).
 *   O Sim automático some quando a regra deixa de valer ou entra um formador; o que a pessoa marcou fica.
 * - A obrigatoriedade existe só na tela: o servidor já aceita `formador_ids` vazio.
 */
import { useEffect } from 'react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { renderNoRoteador } from '../../../test/comRoteador';
import { botaoDoTexto, grupoDaPergunta } from './localizadores';

const {
  createSolicitacoesEmLoteMock,
  getMeMock,
  checkAvailabilityManyMock,
  lookupMunicipiosWithFiltersMock,
  lookupProjetosMock,
  lookupTiposEventoMock,
  formadoresEscolhidos,
  lookupUsuariosMock,
} = vi.hoisted(() => ({
  createSolicitacoesEmLoteMock: vi.fn(),
  getMeMock: vi.fn(),
  checkAvailabilityManyMock: vi.fn(),
  lookupMunicipiosWithFiltersMock: vi.fn(),
  lookupProjetosMock: vi.fn(),
  lookupTiposEventoMock: vi.fn(),
  formadoresEscolhidos: { atual: [] as Array<{ id: number; label: string; avaliavel?: boolean }> },
  lookupUsuariosMock: vi.fn(),
}));

vi.mock('../../../api/solicitacoes', () => ({ createSolicitacoesEmLote: createSolicitacoesEmLoteMock }));
vi.mock('../../../api/availability', () => ({
  getMe: getMeMock,
  checkAvailabilityMany: checkAvailabilityManyMock,
}));
vi.mock('../../../api/lookup', () => ({
  lookupMunicipiosWithFilters: lookupMunicipiosWithFiltersMock,
  lookupProjetos: lookupProjetosMock,
  lookupTiposEvento: lookupTiposEventoMock,
  lookupUsuarios: lookupUsuariosMock,
}));
vi.mock('../../../components/DateTimeRange', () => ({
  default: ({ onChange }: { onChange?: (v: unknown) => void }) => (
    <button
      type="button"
      data-testid="set-date"
      onClick={() => onChange?.({ date: '2026-08-01', start: '09:00', end: '11:00' })}
    >
      set-date
    </button>
  ),
}));
// O formador: "pick" põe um, "limpar" esvazia a lista. O `aria-describedby` do Form.Item chega ao botão.
vi.mock('../../../components/FormadoresPicker', () => ({
  default: ({ onChange, 'aria-describedby': descricao }: { onChange?: (v: unknown) => void; 'aria-describedby'?: string }) => (
    <>
      <button type="button" data-testid="pick-formador" aria-describedby={descricao} onClick={() => onChange?.(formadoresEscolhidos.atual)}>
        pick-formador
      </button>
      <button type="button" data-testid="limpar-formador" onClick={() => onChange?.([])}>
        limpar-formador
      </button>
    </>
  ),
}));
vi.mock('../../../components/CoordenadoresPicker', () => ({
  default: () => <span data-testid="cb-responsavel" />,
}));

// O `label` do lookup de projetos e de tipos é o nome puro (`views_lookup.py`): a regra compara esse nome.
let projetoEscolhido: Record<string, unknown> = {};
let tipoEscolhido: Record<string, unknown> = {};

function MockComboBox({
  placeholder = '',
  lookupFunction,
  onChange,
}: {
  placeholder?: string;
  lookupFunction: (q: string) => Promise<unknown[]>;
  onChange?: (item: unknown) => void;
  disabled?: boolean;
}) {
  useEffect(() => {
    void lookupFunction('');
  }, [lookupFunction]);
  const testid = placeholder.includes('munic')
    ? 'cb-municipio'
    : placeholder.includes('combo')
      ? 'cb-projeto-2'
      : placeholder.includes('projeto')
        ? 'cb-projeto'
        : 'cb-tipo';
  return (
    <button
      type="button"
      data-testid={testid}
      onClick={() => {
        if (testid === 'cb-projeto') onChange?.(projetoEscolhido);
        else if (testid === 'cb-tipo') onChange?.(tipoEscolhido);
        else onChange?.({ id: 456, label: 'Fortaleza - CE' });
      }}
    >
      {testid}
    </button>
  );
}
vi.mock('../../../components/ComboBox', () => ({ default: MockComboBox }));

import NewSolicitacaoWizard from '../NewSolicitacaoWizard';
import { AJUDA_SEM_FORMADOR_NEM_COORDENADOR } from '../evento';

const COORDENADORA = {
  id: 1,
  name: 'Coordenadora Teste',
  username: 'coord1',
  is_superuser: false,
  funcoes: ['Coordenador'],
  gerencias: [{ id: 10, rotulo: 'Vidas', papeis: ['COORDENADOR'] }],
};
const AVALIAVEL = { id: 99, label: 'Formador Teste', avaliavel: true };

const ACOMPANHA = /O coordenador responsável vai acompanhar o evento\?/;
const MSG_SEM_FORMADOR = 'Por favor selecione pelo menos um formador';
const MSG_SEM_RESPOSTA = 'Responda se o coordenador responsável vai acompanhar o evento.';
const AJUDA = 'Opcional neste evento. Sem formador, o coordenador acompanha e a agenda dele é conferida.';
const ESPERA_VALIDACAO = { timeout: 5000 };

const criar = (): HTMLElement => botaoDoTexto('Criar solicitação');
const resposta = (valor: 'Sim' | 'Não'): HTMLElement => within(grupoDaPergunta(ACOMPANHA)).getByLabelText(valor);
const formadoresObrigatorio = (): boolean => screen.getByText('Formadores').closest('label')!.classList.contains('ant-form-item-required');

/** Projeto, tipo, município e horário, sem escolher formador. */
async function preencherSemFormador(): Promise<void> {
  await screen.findByTestId('cb-projeto');
  fireEvent.click(screen.getByTestId('cb-projeto'));
  fireEvent.click(screen.getByTestId('cb-tipo'));
  fireEvent.click(screen.getByTestId('cb-municipio'));
  fireEvent.click(screen.getByTestId('set-date'));
}

function escolher(projeto: string, tipo: string): void {
  projetoEscolhido = { id: 123, label: projeto, fluxo: 'NAO_SUPER', pergunta_avaliar_formador: true, responsavel_padrao: true };
  tipoEscolhido = { id: 789, label: tipo };
}

describe('NewSolicitacaoWizard — Formadores opcional (21/12/2026)', { timeout: 20000 }, () => {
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
    escolher('Gestão Escolar', 'Acompanhamento');
    formadoresEscolhidos.atual = [AVALIAVEL];
    lookupProjetosMock.mockResolvedValue([]);
    lookupTiposEventoMock.mockResolvedValue([]);
    lookupMunicipiosWithFiltersMock.mockResolvedValue([{ id: 456, label: 'Fortaleza - CE' }]);
    getMeMock.mockResolvedValue(COORDENADORA);
    checkAvailabilityManyMock.mockResolvedValue({ ok: true, results: [] });
    createSolicitacoesEmLoteMock.mockResolvedValue({ eventos: [{ indice: 0, id: 1, status: 'aprovado' }] });
    lookupUsuariosMock.mockResolvedValue([]);
  });

  test('Gestão Escolar + Acompanhamento: sem formador envia, com "o coordenador acompanha" Sim sozinho', async () => {
    renderNoRoteador(<NewSolicitacaoWizard />, { em: '/solicitacoes/nova' });
    await preencherSemFormador();

    // Sem clicar em nada: a resposta já é Sim, o campo deixa de ser obrigatório e a ajuda diz por quê.
    await waitFor(() => expect(resposta('Sim')).toBeChecked());
    expect(formadoresObrigatorio()).toBe(false);
    expect(screen.getByTestId('pick-formador')).toHaveAccessibleDescription(AJUDA);

    fireEvent.click(criar());
    await waitFor(() => expect(createSolicitacoesEmLoteMock).toHaveBeenCalled());
    const payload = createSolicitacoesEmLoteMock.mock.calls[0][0][0];
    expect(payload.coordenador_acompanha).toBe(true);
    expect(payload.extra_participants).toEqual({ formador_ids: [], coord_acompanha_ids: [] });
    expect(payload).not.toHaveProperty('pretende_avaliar_formador');
  });

  test('o Sim automático põe o coordenador na conferência de agenda (RD-01)', async () => {
    renderNoRoteador(<NewSolicitacaoWizard />, { em: '/solicitacoes/nova' });
    await preencherSemFormador();
    await waitFor(() => expect(checkAvailabilityManyMock).toHaveBeenCalled());
    // Vazio no responsável = quem cria (projeto com `responsavel_padrao`): é o único conferido.
    expect(checkAvailabilityManyMock.mock.calls.at(-1)?.[0].usuarios_ids).toEqual([1]);
  });

  test('o nome vale sem acento, sem maiúscula e sem espaço sobrando', async () => {
    escolher('  GESTAO  escolar ', ' acompanhamento');
    renderNoRoteador(<NewSolicitacaoWizard />, { em: '/solicitacoes/nova' });
    await preencherSemFormador();
    await waitFor(() => expect(resposta('Sim')).toBeChecked());
    expect(formadoresObrigatorio()).toBe(false);
  });

  test('Gestão Escolar com outro tipo continua exigindo formador', async () => {
    escolher('Gestão Escolar', 'Formação');
    renderNoRoteador(<NewSolicitacaoWizard />, { em: '/solicitacoes/nova' });
    await preencherSemFormador();
    expect(formadoresObrigatorio()).toBe(true);
    expect(within(grupoDaPergunta(ACOMPANHA)).getByLabelText('Sim')).not.toBeChecked();
    fireEvent.click(criar());
    expect(await screen.findByText(MSG_SEM_FORMADOR, undefined, ESPERA_VALIDACAO)).toBeInTheDocument();
    expect(createSolicitacoesEmLoteMock).not.toHaveBeenCalled();
  });

  test('outro projeto com Acompanhamento continua exigindo formador', async () => {
    escolher('Projeto X', 'Acompanhamento');
    renderNoRoteador(<NewSolicitacaoWizard />, { em: '/solicitacoes/nova' });
    await preencherSemFormador();
    expect(formadoresObrigatorio()).toBe(true);
    fireEvent.click(criar());
    expect(await screen.findByText(MSG_SEM_FORMADOR, undefined, ESPERA_VALIDACAO)).toBeInTheDocument();
    expect(createSolicitacoesEmLoteMock).not.toHaveBeenCalled();
  });

  test('a série "Gestão Escolar 1" continua exigindo formador (a regra é só do projeto sem número)', async () => {
    escolher('Gestão Escolar 1', 'Acompanhamento');
    renderNoRoteador(<NewSolicitacaoWizard />, { em: '/solicitacoes/nova' });
    await preencherSemFormador();
    expect(formadoresObrigatorio()).toBe(true);
    expect(within(grupoDaPergunta(ACOMPANHA)).getByLabelText('Sim')).not.toBeChecked();
    fireEvent.click(criar());
    expect(await screen.findByText(MSG_SEM_FORMADOR, undefined, ESPERA_VALIDACAO)).toBeInTheDocument();
    expect(createSolicitacoesEmLoteMock).not.toHaveBeenCalled();
  });

  test('trocar o tipo depois volta a exigir formador e tira o Sim automático', async () => {
    renderNoRoteador(<NewSolicitacaoWizard />, { em: '/solicitacoes/nova' });
    await preencherSemFormador();
    await waitFor(() => expect(resposta('Sim')).toBeChecked());

    tipoEscolhido = { id: 790, label: 'Formação' };
    fireEvent.click(screen.getByTestId('cb-tipo'));
    await waitFor(() => expect(formadoresObrigatorio()).toBe(true));
    await waitFor(() => expect(resposta('Sim')).not.toBeChecked());
    expect(resposta('Não')).not.toBeChecked();

    fireEvent.click(criar());
    expect(await screen.findByText(MSG_SEM_FORMADOR, undefined, ESPERA_VALIDACAO)).toBeInTheDocument();
    expect(await screen.findByText(MSG_SEM_RESPOSTA, undefined, ESPERA_VALIDACAO)).toBeInTheDocument();
    expect(createSolicitacoesEmLoteMock).not.toHaveBeenCalled();
  });

  test('trocar o projeto depois volta a exigir formador', async () => {
    renderNoRoteador(<NewSolicitacaoWizard />, { em: '/solicitacoes/nova' });
    await preencherSemFormador();
    await waitFor(() => expect(resposta('Sim')).toBeChecked());

    projetoEscolhido = { ...projetoEscolhido, id: 124, label: 'Gestão Escolar 2' };
    fireEvent.click(screen.getByTestId('cb-projeto'));
    fireEvent.click(screen.getByTestId('cb-municipio'));
    await waitFor(() => expect(formadoresObrigatorio()).toBe(true));
    await waitFor(() => expect(resposta('Sim')).not.toBeChecked());
  });

  test('o erro "selecione um formador" some quando a regra passa a valer', async () => {
    escolher('Gestão Escolar', 'Formação');
    renderNoRoteador(<NewSolicitacaoWizard />, { em: '/solicitacoes/nova' });
    await preencherSemFormador();
    fireEvent.click(criar());
    expect(await screen.findByText(MSG_SEM_FORMADOR, undefined, ESPERA_VALIDACAO)).toBeInTheDocument();

    tipoEscolhido = { id: 790, label: 'Acompanhamento' };
    fireEvent.click(screen.getByTestId('cb-tipo'));
    await waitFor(() => expect(screen.queryByText(MSG_SEM_FORMADOR)).not.toBeInTheDocument());
  });

  test('o Sim que a pessoa marcou fica quando o tipo muda; o automático não', async () => {
    renderNoRoteador(<NewSolicitacaoWizard />, { em: '/solicitacoes/nova' });
    await preencherSemFormador();
    await waitFor(() => expect(resposta('Sim')).toBeChecked());
    // A pessoa troca de resposta e volta: agora o Sim é dela, não automático.
    fireEvent.click(resposta('Não'));
    fireEvent.click(resposta('Sim'));

    tipoEscolhido = { id: 790, label: 'Formação' };
    fireEvent.click(screen.getByTestId('cb-tipo'));
    await waitFor(() => expect(formadoresObrigatorio()).toBe(true));
    expect(resposta('Sim')).toBeChecked();
  });

  test('entrando um formador, o Sim automático sai e a pergunta volta ao normal', async () => {
    renderNoRoteador(<NewSolicitacaoWizard />, { em: '/solicitacoes/nova' });
    await preencherSemFormador();
    await waitFor(() => expect(resposta('Sim')).toBeChecked());

    fireEvent.click(screen.getByTestId('pick-formador'));
    await waitFor(() => expect(resposta('Sim')).not.toBeChecked());
    expect(resposta('Não')).not.toBeChecked();

    fireEvent.click(criar());
    expect(await screen.findByText(MSG_SEM_RESPOSTA, undefined, ESPERA_VALIDACAO)).toBeInTheDocument();
    expect(createSolicitacoesEmLoteMock).not.toHaveBeenCalled();
  });

  test('o "Não" dado com formador vira Sim quando o último formador sai', async () => {
    renderNoRoteador(<NewSolicitacaoWizard />, { em: '/solicitacoes/nova' });
    await preencherSemFormador();
    fireEvent.click(screen.getByTestId('pick-formador'));
    fireEvent.click(resposta('Não'));
    fireEvent.click(screen.getByTestId('limpar-formador'));
    await waitFor(() => expect(resposta('Sim')).toBeChecked());
    expect(resposta('Não')).not.toBeChecked();
  });

  test('"Não" escolhido sem formador é respeitado', async () => {
    renderNoRoteador(<NewSolicitacaoWizard />, { em: '/solicitacoes/nova' });
    await preencherSemFormador();
    await waitFor(() => expect(resposta('Sim')).toBeChecked());
    fireEvent.click(resposta('Não'));
    expect(resposta('Não')).toBeChecked();
    // A ajuda deixa de dizer que o coordenador acompanha.
    expect(screen.getByTestId('pick-formador')).toHaveAccessibleDescription(AJUDA_SEM_FORMADOR_NEM_COORDENADOR);
    fireEvent.click(criar());
    await waitFor(() => expect(createSolicitacoesEmLoteMock).toHaveBeenCalled());
    expect(createSolicitacoesEmLoteMock.mock.calls[0][0][0].coordenador_acompanha).toBe(false);
  });

  test('com formador, o par segue como qualquer evento (pergunta de avaliar inclusive)', async () => {
    renderNoRoteador(<NewSolicitacaoWizard />, { em: '/solicitacoes/nova' });
    await preencherSemFormador();
    fireEvent.click(screen.getByTestId('pick-formador'));
    expect(screen.getByRole('radiogroup', { name: /Você pretende avaliar o formador nesse evento\?/ })).toBeInTheDocument();
    expect(screen.queryByText(AJUDA)).not.toBeInTheDocument();
  });
});
