/**
 * Nova Solicitação — "Carregar de um evento que já aconteceu" (17/12/2026).
 *
 * Depois de escolher projeto e município, o botão abre a lista dos eventos aprovados e já realizados daquele par.
 * Escolhido um, o cartão recebe o tipo de evento, o segmento, o online e as pessoas (em todos os horários; o local não);
 * a data, o horário e o Nº da formação ficam com a pessoa (o número é só sugerido, com o campo vazio). Quem não pôde
 * voltar vem como aviso. Os campos valem para a conferência e para o envio: o teste termina criando o evento.
 */
import { useEffect } from 'react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { renderNoRoteador } from '../../../test/comRoteador';
import type { EventoAnterior } from '../../../api/solicitacoes';
import { botaoDoTexto, cartao, dialogo, grupoDaPergunta, PERGUNTA_ACOMPANHA } from './localizadores';

const { getMeMock, checkAvailabilityManyMock, createSolicitacoesEmLoteMock, listarEventosAnterioresMock } = vi.hoisted(
  () => ({
    getMeMock: vi.fn(),
    checkAvailabilityManyMock: vi.fn(),
    createSolicitacoesEmLoteMock: vi.fn(),
    listarEventosAnterioresMock: vi.fn(),
  }),
);

vi.mock('../../../api/solicitacoes', () => ({
  createSolicitacoesEmLote: createSolicitacoesEmLoteMock,
  listarEventosAnteriores: listarEventosAnterioresMock,
}));
vi.mock('../../../api/availability', () => ({ getMe: getMeMock, checkAvailabilityMany: checkAvailabilityManyMock }));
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
// As caixas de pessoas mostram o que o Form entrega (`value`): se a carga só mexesse nos dados da tela, elas ficariam vazias.
vi.mock('../../../components/FormadoresPicker', () => ({
  default: ({ value = [], onChange }: { value?: Array<{ label: string }>; onChange?: (v: unknown) => void }) => (
    <>
      <output data-testid="formadores">{value.map((f) => f.label).join(', ')}</output>
      <button type="button" data-testid="pick-formador" onClick={() => onChange?.([{ id: 99, label: 'Zeca Formador', avaliavel: false }])}>
        pick-formador
      </button>
    </>
  ),
}));
vi.mock('../../../components/CoordenadoresPicker', () => ({
  default: ({ value = [], onChange }: { value?: Array<{ label: string }>; onChange?: (v: unknown) => void }) => (
    <>
      <output data-testid="coordenadores">{value.map((c) => c.label).join(', ')}</output>
      <button type="button" data-testid="pick-coordenador" onClick={() => onChange?.([{ id: 3, label: 'Ana Coordenadora' }])}>
        pick-coordenador
      </button>
    </>
  ),
}));

function MockComboBox({
  placeholder = '',
  lookupFunction,
  onChange,
  value,
}: {
  placeholder?: string;
  lookupFunction: (q: string) => Promise<unknown[]>;
  onChange?: (item: unknown) => void;
  value?: { label: string } | null;
}) {
  useEffect(() => {
    void lookupFunction('');
  }, [lookupFunction]);
  const testid = placeholder.includes('munic') ? 'cb-municipio' : placeholder.includes('projeto') ? 'cb-projeto' : 'cb-tipo';
  return (
    <button
      type="button"
      data-testid={testid}
      onClick={() => {
        if (testid === 'cb-projeto') {
          onChange?.({ id: 123, label: 'Projeto X', fluxo: 'NAO_SUPER', pergunta_avaliar_formador: false, responsavel_padrao: true });
        } else if (testid === 'cb-tipo') onChange?.({ id: 555, label: 'Outro tipo', de_formacao: false });
        else onChange?.({ id: 456, label: 'Fortaleza - CE' });
      }}
    >
      {value?.label ?? testid}
    </button>
  );
}
vi.mock('../../../components/ComboBox', () => ({ default: MockComboBox }));

import NewSolicitacaoWizard from '../NewSolicitacaoWizard';

const ESPERA = { timeout: 5000 };
const PRESENCIAL = { id: 789, nome: 'Presencial', de_formacao: true };

const evento = (extra: Partial<EventoAnterior> = {}): EventoAnterior => ({
  id: 11,
  inicio: '2026-03-12T12:00:00+00:00',
  encontro: '2',
  tipo_evento: PRESENCIAL,
  segmento: 'Fundamental I',
  local: 'Escola Municipal X',
  is_online: false,
  projetos: [{ id: 123, nome: 'Projeto X' }],
  historico: false,
  formadores: [
    { id: 5, nome: 'Bruno Formador', avaliavel: false },
    { id: 6, nome: 'Dora Formadora', avaliavel: false },
  ],
  coordenadores: [{ id: 7, nome: 'Carla Coordenadora' }],
  quantidade_formadores: 3,
  quantidade_coordenadores: 1,
  fora: [{ papel: 'formador', motivo: 'inativo', nome: 'Eva Inativa' }],
  ...extra,
});
const RECENTE = evento({ id: 12, inicio: '2026-05-14T12:00:00+00:00', encontro: '3', historico: true });
const ANTIGO = evento();
// o servidor conta também o pendente e o que ainda vai acontecer: aqui o 4º já foi pedido, então o seguinte é o 5º
const PROXIMOS = { [String(PRESENCIAL.id)]: '5' };

const botaoCarregar = (): HTMLElement => botaoDoTexto('Carregar de um evento que já aconteceu');
const saida = (id: string): string => screen.getByTestId(id).textContent ?? '';

async function escolherProjetoEMunicipio(): Promise<void> {
  await screen.findByTestId('cb-projeto');
  fireEvent.click(screen.getByTestId('cb-projeto'));
  fireEvent.click(screen.getByTestId('cb-municipio'));
}

async function abrirLista(): Promise<HTMLElement> {
  await escolherProjetoEMunicipio();
  fireEvent.click(botaoCarregar());
  await within(await waitFor(() => dialogo(), ESPERA)).findByLabelText('Eventos que já aconteceram', undefined, ESPERA);
  return dialogo();
}

async function carregar(data: string): Promise<void> {
  const lista = await abrirLista();
  fireEvent.click(within(lista).getByLabelText(`Carregar este evento, de ${data}`));
  await waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull(), ESPERA);
}

describe('Nova Solicitação — carregar de um evento que já aconteceu', { timeout: 30000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getMeMock.mockResolvedValue({ id: 1, name: 'Ana Coordenadora', username: 'ana', is_superuser: false });
    checkAvailabilityManyMock.mockResolvedValue({ ok: true, results: [] });
    createSolicitacoesEmLoteMock.mockResolvedValue({ eventos: [{ indice: 0, id: 1, status: 'aprovado' }] });
    listarEventosAnterioresMock.mockResolvedValue({ eventos: [RECENTE, ANTIGO], tem_mais: false, proximo_numero_por_tipo: PROXIMOS });
  });

  test('o botão só vale depois de escolher o projeto e o município, e a dica diz o que falta', async () => {
    renderNoRoteador(<NewSolicitacaoWizard />);
    await screen.findByTestId('cb-projeto');
    expect(botaoCarregar()).toBeDisabled();
    expect(botaoCarregar()).toHaveAccessibleDescription('Escolha o projeto e o município para ver os eventos que já aconteceram.');

    fireEvent.click(screen.getByTestId('cb-projeto'));
    expect(botaoCarregar()).toBeDisabled();
    fireEvent.click(screen.getByTestId('cb-municipio'));
    expect(botaoCarregar()).toBeEnabled();
    expect(botaoCarregar()).toHaveAccessibleDescription(/Repete o tipo de evento, o segmento e as pessoas/);
    // o texto é longo: no celular quebra linha em vez de alargar a página (como os botões de PublicacaoSetorPage)
    expect(botaoCarregar()).toHaveStyle({ height: 'auto', whiteSpace: 'normal' });
  });

  test('a lista pede o par escolhido e mostra cada evento num cartão, do mais novo ao mais antigo', async () => {
    renderNoRoteador(<NewSolicitacaoWizard />);
    const lista = await abrirLista();

    expect(listarEventosAnterioresMock).toHaveBeenCalledWith({ municipioId: 456, projetoId: 123, projeto2Id: undefined });
    expect(lista).toHaveAccessibleName('Carregar de um evento que já aconteceu');
    // um item por evento (o aviso de quem não volta tem a sua própria lista, dentro do cartão)
    const cartoes = [...within(lista).getByLabelText('Eventos que já aconteceram').children] as HTMLElement[];
    expect(cartoes).toHaveLength(2);
    // 14/05 vem antes de 12/03; o histórico leva a marca
    expect(cartoes[0]).toHaveTextContent('14/05/2026');
    expect(cartoes[0]).toHaveTextContent('Histórico');
    expect(cartoes[1]).toHaveTextContent('12/03/2026');
    expect(cartoes[1]).not.toHaveTextContent('Histórico');
    expect(cartoes[1]).toHaveTextContent('Formação nº 2 · Presencial');
    expect(cartoes[1]).toHaveTextContent('Bruno Formador, Dora Formadora');
    expect(cartoes[1]).toHaveTextContent('Formadores (3)');
    // quem não volta aparece num aviso, com o nome e o motivo
    expect(cartoes[1]).toHaveTextContent('Não serão carregados:');
    expect(within(cartoes[1]!).getByText('Eva Inativa (formador): não está mais ativo')).toBeInTheDocument();
  });

  test('escolher um evento preenche o cartão (nos campos que valem para o envio) e o evento é criado', async () => {
    renderNoRoteador(<NewSolicitacaoWizard />);
    await carregar('12/03/2026');

    expect(screen.getByTestId('cb-tipo')).toHaveTextContent('Presencial');
    expect(screen.getByLabelText('Segmento')).toHaveValue('Fundamental I');
    expect(screen.getByLabelText('Evento online (Google Meet)')).not.toBeChecked();
    expect(saida('formadores')).toBe('Bruno Formador, Dora Formadora');
    expect(saida('coordenadores')).toBe('Carla Coordenadora');
    // o próximo número do tipo, como o servidor calculou (não o da lista); data e horário seguem em branco
    expect(screen.getByLabelText(/Nº da formação/)).toHaveValue('5');
    expect(document.querySelector('[role="alert"]')).toHaveTextContent(
      'Carregado do evento de 12/03/2026: 2 formadores e 1 coordenador',
    );
    // e o leitor de tela ouve quem ficou de fora, com o nome
    expect(document.querySelector('[role="alert"]')).toHaveTextContent('Eva Inativa (formador): não está mais ativo');
    // o aviso fica à vista no cartão (e a região viva da página o anuncia)
    const aviso = within(cartao(1));
    expect(aviso.getByText(/Nº da formação sugerido: 5, o seguinte ao maior já registrado deste tipo/)).toBeInTheDocument();
    expect(aviso.getByText(/Não foram carregados: Eva Inativa \(formador\): não está mais ativo\./)).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('set-date'));
    fireEvent.click(within(grupoDaPergunta(PERGUNTA_ACOMPANHA)).getByLabelText('Não'));
    await waitFor(() => expect(screen.queryByText(/Verificando disponibilidade/)).not.toBeInTheDocument(), ESPERA);
    fireEvent.click(botaoDoTexto('Criar solicitação'));

    await waitFor(() => expect(createSolicitacoesEmLoteMock).toHaveBeenCalled(), ESPERA);
    const payload = createSolicitacoesEmLoteMock.mock.calls[0][0][0];
    expect(payload).toMatchObject({
      municipio: 456,
      projeto: 123,
      tipo_evento: 789,
      encontro: '5',
      segmento: 'Fundamental I',
      is_online: false,
      coordenador: 7,
      extra_participants: { formador_ids: [5, 6], coord_acompanha_ids: [] },
    });
    // o local do evento escolhido ("Escola Municipal X") não vai para o novo, com ou sem o campo na tela
    expect(payload.local ?? '').toBe('');
  });

  test('o Nº da formação que a pessoa já digitou não é trocado pela sugestão', async () => {
    renderNoRoteador(<NewSolicitacaoWizard />);
    await escolherProjetoEMunicipio();
    await userEvent.type(screen.getByLabelText(/Nº da formação/), '9');
    fireEvent.click(botaoCarregar());
    const lista = await waitFor(() => dialogo(), ESPERA);
    fireEvent.click(await within(lista).findByLabelText('Carregar este evento, de 12/03/2026', undefined, ESPERA));
    await waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull(), ESPERA);

    expect(screen.getByLabelText(/Nº da formação/)).toHaveValue('9');
    expect(screen.queryByText(/Nº da formação sugerido/)).not.toBeInTheDocument();
  });

  test('tipo que não é de formação: o número fica em branco', async () => {
    const livre = { ...PRESENCIAL, nome: 'Reunião', de_formacao: false };
    listarEventosAnterioresMock.mockResolvedValue({ eventos: [evento({ tipo_evento: livre })], tem_mais: false, proximo_numero_por_tipo: { [String(PRESENCIAL.id)]: '8' } });
    renderNoRoteador(<NewSolicitacaoWizard />);
    await carregar('12/03/2026');
    expect(screen.getByLabelText(/Nº da formação/)).toHaveValue('');
  });

  test('carregar de novo troca as pessoas e apaga a resposta sobre o responsável acompanhar', async () => {
    renderNoRoteador(<NewSolicitacaoWizard />);
    await escolherProjetoEMunicipio();
    fireEvent.click(screen.getByTestId('pick-formador'));
    fireEvent.click(screen.getByTestId('pick-coordenador'));
    fireEvent.click(within(grupoDaPergunta(PERGUNTA_ACOMPANHA)).getByLabelText('Sim'));
    expect(within(grupoDaPergunta(PERGUNTA_ACOMPANHA)).getByLabelText('Sim')).toBeChecked();

    await carregar('14/05/2026');

    expect(saida('formadores')).toBe('Bruno Formador, Dora Formadora');
    expect(saida('coordenadores')).toBe('Carla Coordenadora');
    // as pessoas são outras: a pessoa responde de novo
    expect(within(grupoDaPergunta(PERGUNTA_ACOMPANHA)).getByLabelText('Sim')).not.toBeChecked();
    expect(within(grupoDaPergunta(PERGUNTA_ACOMPANHA)).getByLabelText('Não')).not.toBeChecked();
    expect(within(cartao(1)).getByText(/É um evento do histórico/)).toBeInTheDocument();
  });

  test('sem o coordenador responsável, nenhum coordenador volta e o aviso pede para escolher', async () => {
    listarEventosAnterioresMock.mockResolvedValue({
      eventos: [
        evento({
          coordenadores: [],
          quantidade_coordenadores: 2,
          fora: [
            { papel: 'coordenador', motivo: 'fora_do_setor', nome: 'Carla Coordenadora' },
            { papel: 'coordenador', motivo: 'sem_responsavel', nome: 'Dora Acompanhante' },
          ],
        }),
      ],
      tem_mais: false,
      proximo_numero_por_tipo: {},
    });
    renderNoRoteador(<NewSolicitacaoWizard />);
    await carregar('12/03/2026');

    expect(saida('coordenadores')).toBe('');
    expect(
      within(cartao(1)).getByText(
        /Carla Coordenadora \(coordenador\): não é mais do setor; Dora Acompanhante \(coordenador\): acompanhava, mas o coordenador responsável não pôde ser carregado\. Escolha o coordenador responsável\./,
      ),
    ).toBeInTheDocument();
  });

  test('dois que ficaram de fora com o mesmo nome, papel e motivo aparecem os dois, sem chave repetida', async () => {
    const homonimo: EventoAnterior['fora'][number] = { papel: 'formador', motivo: 'inativo', nome: 'Eva Inativa' };
    listarEventosAnterioresMock.mockResolvedValue({
      eventos: [evento({ fora: [homonimo, homonimo] })],
      tem_mais: false,
      proximo_numero_por_tipo: {},
    });
    const erro = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    renderNoRoteador(<NewSolicitacaoWizard />);
    const lista = await abrirLista();

    expect(within(lista).getAllByText('Eva Inativa (formador): não está mais ativo')).toHaveLength(2);
    expect(erro.mock.calls.map((c) => String(c[0])).join('\n')).not.toMatch(/same key/);
    erro.mockRestore();
  });

  test('sem eventos: o vazio diz o que fazer', async () => {
    listarEventosAnterioresMock.mockResolvedValue({ eventos: [], tem_mais: false, proximo_numero_por_tipo: {} });
    renderNoRoteador(<NewSolicitacaoWizard />);
    await escolherProjetoEMunicipio();
    fireEvent.click(botaoCarregar());
    const lista = await waitFor(() => dialogo(), ESPERA);
    expect(await within(lista).findByText(/Nenhum evento que já aconteceu foi encontrado/, undefined, ESPERA)).toBeInTheDocument();
    expect(within(lista).getByText(/Preencha o evento à mão/)).toBeInTheDocument();
  });

  test('erro de carga: mostra o motivo e "Tentar de novo" busca outra vez', async () => {
    listarEventosAnterioresMock.mockRejectedValueOnce(new Error('Servidor fora do ar.'));
    renderNoRoteador(<NewSolicitacaoWizard />);
    await escolherProjetoEMunicipio();
    fireEvent.click(botaoCarregar());
    const lista = await waitFor(() => dialogo(), ESPERA);
    expect(await within(lista).findByText('Servidor fora do ar.', undefined, ESPERA)).toBeInTheDocument();

    fireEvent.click(within(lista).getByLabelText('Tentar de novo: carregar os eventos anteriores'));
    expect(await within(lista).findByLabelText('Eventos que já aconteceram', undefined, ESPERA)).toBeInTheDocument();
    expect(listarEventosAnterioresMock).toHaveBeenCalledTimes(2);
  });

  // O foco entrar na janela e voltar ao botão depende da animação do antd, que o jsdom não termina: isso se confere no
  // navegador (conferido em 17/12/2026 no percurso com o seed). Aqui, que a janela é um diálogo modal e que Esc a fecha.
  test('é um diálogo modal nomeado pelo título, e Esc o fecha sem carregar nada', async () => {
    renderNoRoteador(<NewSolicitacaoWizard />);
    await escolherProjetoEMunicipio();
    fireEvent.click(botaoCarregar());
    const lista = await waitFor(() => dialogo(), ESPERA);
    await within(lista).findByLabelText('Eventos que já aconteceram', undefined, ESPERA);
    expect(lista).toHaveAttribute('aria-modal', 'true');
    expect(lista).toHaveAccessibleName('Carregar de um evento que já aconteceu');

    fireEvent.keyDown(lista, { key: 'Escape', keyCode: 27 });

    await waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull(), ESPERA);
    expect(screen.getByTestId('formadores')).toHaveTextContent('');
    expect(document.querySelector('[role="alert"]')).not.toHaveTextContent('Carregado do evento');
  });
});
