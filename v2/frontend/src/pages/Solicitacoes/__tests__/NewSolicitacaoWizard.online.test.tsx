/**
 * Nova Solicitação — o tipo de evento "Online" marca o Google Meet (pedido de produto, 14/12/2026).
 *
 * Escolher o tipo Online marca "Evento online (Google Meet)"; trocar para outro tipo desmarca. Depois da
 * troca, a pessoa marca ou desmarca à mão, e a escolha dela fica até o tipo mudar de novo. Vale por
 * cartão: os horários de um cartão vão todos com o mesmo valor.
 */
import { useEffect } from 'react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import message from 'antd/es/message';
import { renderNoRoteador } from '../../../test/comRoteador';
import { tipoEhOnline } from '../evento';
import { botaoAdicionarEvento, botaoDoTexto, cartao, grupoDaPergunta, PERGUNTA_ACOMPANHA } from './localizadores';

const { createSolicitacoesEmLoteMock, checkAvailabilityManyMock } = vi.hoisted(() => ({
  createSolicitacoesEmLoteMock: vi.fn(),
  checkAvailabilityManyMock: vi.fn(),
}));

vi.mock('../../../api/solicitacoes', () => ({ createSolicitacoesEmLote: createSolicitacoesEmLoteMock }));
vi.mock('../../../api/availability', () => ({
  getMe: vi.fn().mockResolvedValue({ id: 1, name: 'Ana Coordenadora', username: 'ana', is_superuser: false }),
  checkAvailabilityMany: checkAvailabilityManyMock,
}));
vi.mock('../../../api/lookup', () => ({
  lookupMunicipiosWithFilters: vi.fn().mockResolvedValue([]),
  lookupProjetos: vi.fn().mockResolvedValue([]),
  lookupTiposEvento: vi.fn().mockResolvedValue([]),
  lookupUsuarios: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../../components/DateTimeRange', () => ({
  default: ({ onChange }: { onChange?: (v: unknown) => void }) => (
    <button type="button" data-testid="set-date" onClick={() => onChange?.({ date: '2099-08-01', start: '09:00', end: '11:00' })}>
      set-date
    </button>
  ),
}));
vi.mock('../../../components/FormadoresPicker', () => ({
  default: ({ onChange }: { onChange?: (v: unknown) => void }) => (
    <button type="button" data-testid="pick-formador" onClick={() => onChange?.([{ id: 99, label: 'Bruno Formador', avaliavel: false }])}>
      pick-formador
    </button>
  ),
}));
vi.mock('../../../components/CoordenadoresPicker', () => ({ default: () => <div /> }));

/** O campo Tipo de Evento de mentira oferece um botão por tipo (e o "limpar"); os outros, um botão só. */
function MockComboBox({
  placeholder = '',
  lookupFunction,
  onChange,
}: {
  placeholder?: string;
  lookupFunction: (q: string) => Promise<unknown[]>;
  onChange?: (item: unknown) => void;
}) {
  useEffect(() => {
    void lookupFunction('');
  }, [lookupFunction]);
  if (placeholder.includes('tipo de evento')) {
    return (
      <>
        <button type="button" onClick={() => onChange?.({ id: 1, label: 'Online' })}>tipo-online</button>
        <button type="button" onClick={() => onChange?.({ id: 2, label: 'Presencial' })}>tipo-presencial</button>
        <button type="button" onClick={() => onChange?.({ id: 3, label: 'Workshop' })}>tipo-workshop</button>
        <button type="button" onClick={() => onChange?.(null)}>tipo-limpar</button>
      </>
    );
  }
  const testid = placeholder.includes('munic') ? 'cb-municipio' : 'cb-projeto';
  return (
    <button
      type="button"
      data-testid={testid}
      onClick={() => {
        if (testid === 'cb-projeto') onChange?.({ id: 123, label: 'Projeto X', fluxo: 'NAO_SUPER', responsavel_padrao: true });
        else onChange?.({ id: 456, label: 'Fortaleza - CE' });
      }}
    >
      {testid}
    </button>
  );
}
vi.mock('../../../components/ComboBox', () => ({ default: MockComboBox }));

import NewSolicitacaoWizard from '../NewSolicitacaoWizard';

const ESPERA = { timeout: 5000 };

const meet = (c: HTMLElement): HTMLElement => within(c).getByLabelText('Evento online (Google Meet)');
const escolherTipo = (c: HTMLElement, tipo: string): boolean => fireEvent.click(within(c).getByText(`tipo-${tipo}`));

async function abrir(): Promise<HTMLElement> {
  renderNoRoteador(<NewSolicitacaoWizard />);
  await screen.findByTestId('cb-projeto');
  return cartao(1);
}

/** Um horário (o bloco dele, ou o cartão quando só há um): data, formador e "não acompanha". */
async function preencherHorario(bloco: HTMLElement): Promise<void> {
  fireEvent.click(within(bloco).getByTestId('set-date'));
  fireEvent.click(within(bloco).getByTestId('pick-formador'));
  fireEvent.click(within(grupoDaPergunta(PERGUNTA_ACOMPANHA, bloco)).getByLabelText('Não'));
  await waitFor(() => expect(within(bloco).queryByText(/Verificando disponibilidade/)).not.toBeInTheDocument(), ESPERA);
}

/** O `is_online` de cada item do lote enviado, na ordem. */
async function onlineDoLote(): Promise<unknown[]> {
  fireEvent.click(botaoDoTexto(/^Criar /));
  await waitFor(() => expect(createSolicitacoesEmLoteMock).toHaveBeenCalled(), ESPERA);
  const itens = createSolicitacoesEmLoteMock.mock.calls[0]![0] as Array<{ is_online: unknown }>;
  return itens.map((i) => i.is_online);
}

describe('tipoEhOnline', () => {
  test.each(['Online', 'ONLINE', ' online ', 'Ónline'])('"%s" é o tipo Online', (label) => {
    expect(tipoEhOnline({ id: 1, label })).toBe(true);
  });

  test.each(['Presencial', 'Workshop', 'Acompanhamento Online', 'On-line'])('"%s" não é', (label) => {
    expect(tipoEhOnline({ id: 1, label })).toBe(false);
  });

  test('sem tipo escolhido não é', () => {
    expect(tipoEhOnline(null)).toBe(false);
  });
});

describe('NewSolicitacaoWizard — tipo "Online" marca o Google Meet', { timeout: 60000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(message, 'success').mockImplementation(vi.fn()).mockClear();
    checkAvailabilityManyMock.mockResolvedValue({ ok: true, results: [] });
    createSolicitacoesEmLoteMock.mockResolvedValue({ eventos: [{ indice: 0, id: 1, status: 'aprovado' }] });
  });

  test('Online marca, outro tipo desmarca, e apagar o tipo também', async () => {
    const c1 = await abrir();
    expect(meet(c1)).not.toBeChecked();

    escolherTipo(c1, 'online');
    await waitFor(() => expect(meet(c1)).toBeChecked());
    expect(within(c1).getByText(/Link do Google Meet será gerado/)).toBeInTheDocument();

    escolherTipo(c1, 'presencial');
    await waitFor(() => expect(meet(c1)).not.toBeChecked());

    escolherTipo(c1, 'online');
    await waitFor(() => expect(meet(c1)).toBeChecked());
    escolherTipo(c1, 'limpar');
    await waitFor(() => expect(meet(c1)).not.toBeChecked());
  });

  test('a pessoa desmarca à mão no tipo Online: fica desmarcado, mesmo escolhendo Online de novo, e vai no envio', async () => {
    const c1 = await abrir();
    fireEvent.click(within(c1).getByTestId('cb-projeto'));
    fireEvent.click(within(c1).getByTestId('cb-municipio'));
    escolherTipo(c1, 'online');
    await waitFor(() => expect(meet(c1)).toBeChecked());

    fireEvent.click(meet(c1));
    expect(meet(c1)).not.toBeChecked();
    escolherTipo(c1, 'online');
    expect(meet(c1)).not.toBeChecked();

    await preencherHorario(c1);
    expect(await onlineDoLote()).toEqual([false]);
  });

  test('a pessoa marca à mão num tipo que não é Online: fica marcado e vai no envio', async () => {
    const c1 = await abrir();
    fireEvent.click(within(c1).getByTestId('cb-projeto'));
    fireEvent.click(within(c1).getByTestId('cb-municipio'));
    // Sem tipo, marcar à mão e apagar o que não há não mexe na caixa.
    fireEvent.click(meet(c1));
    escolherTipo(c1, 'limpar');
    expect(meet(c1)).toBeChecked();

    escolherTipo(c1, 'workshop');
    await waitFor(() => expect(meet(c1)).not.toBeChecked());
    fireEvent.click(meet(c1));
    expect(meet(c1)).toBeChecked();

    await preencherHorario(c1);
    expect(await onlineDoLote()).toEqual([true]);
  });

  test('um cartão com 2 horários: os 2 eventos vão online', async () => {
    const c1 = await abrir();
    fireEvent.click(within(c1).getByTestId('cb-projeto'));
    fireEvent.click(within(c1).getByTestId('cb-municipio'));
    escolherTipo(c1, 'online');
    await preencherHorario(c1);

    fireEvent.click(within(c1).getByLabelText('Adicionar horário ao evento 1'));
    const horario2 = within(c1).getByText('Horário 2').closest<HTMLElement>('[role="group"]')!;
    await preencherHorario(horario2);
    expect(meet(c1)).toBeChecked();

    expect(await onlineDoLote()).toEqual([true, true]);
  });

  test('cada cartão segue o seu tipo', async () => {
    const c1 = await abrir();
    fireEvent.click(botaoAdicionarEvento());
    const c2 = await waitFor(() => cartao(2));

    escolherTipo(c2, 'online');
    await waitFor(() => expect(meet(c2)).toBeChecked());
    expect(meet(c1)).not.toBeChecked();

    for (const c of [c1, c2]) {
      fireEvent.click(within(c).getByTestId('cb-projeto'));
      fireEvent.click(within(c).getByTestId('cb-municipio'));
      await preencherHorario(c);
    }
    escolherTipo(c1, 'presencial');

    expect(await onlineDoLote()).toEqual([false, true]);
  });
});
