/**
 * Nova Solicitação — evento de tipo que não exige projeto (visita comercial e outros, 17/12/2026).
 *
 * O tipo diz se exige projeto (`exige_projeto` no lookup de tipos) e vem ANTES do projeto. Com tipo sem projeto
 * somem projeto, Nº da formação, responsável, formadores e a pergunta de avaliar; o município deixa de depender
 * do projeto; o setor é o único vínculo da pessoa (sem pergunta) ou se escolhe entre vários. Só quem tem a
 * capacidade nova vê esses tipos. O envio leva `gerencia` e nenhum campo de projeto nem de pessoas.
 */
import { useEffect } from 'react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { renderNoRoteador } from '../../../test/comRoteador';
import { ComAcesso } from '../../../test/comAcesso';
import { botaoDoTexto, grupoDaPergunta, PERGUNTA_ACOMPANHA } from './localizadores';

const { getMeMock, checkAvailabilityManyMock, createSolicitacoesEmLoteMock, lookupMunicipiosMock, lookupTiposMock, tipo, vistos } =
  vi.hoisted(() => ({
    getMeMock: vi.fn(),
    checkAvailabilityManyMock: vi.fn(),
    createSolicitacoesEmLoteMock: vi.fn(),
    lookupMunicipiosMock: vi.fn(),
    lookupTiposMock: vi.fn(),
    tipo: { atual: {} },
    /** O que a lista de tipos entregou ao campo (já com o filtro da capacidade). */
    vistos: { tipos: [] as Array<Record<string, unknown>> },
  }));

vi.mock('react-router', async () => {
  const actual = await vi.importActual('react-router');
  return { ...actual, useNavigate: () => vi.fn() };
});
vi.mock('../../../api/solicitacoes', () => ({ createSolicitacoesEmLote: createSolicitacoesEmLoteMock }));
vi.mock('../../../api/availability', () => ({
  getMe: getMeMock,
  checkAvailabilityMany: checkAvailabilityManyMock,
}));
vi.mock('../../../api/lookup', () => ({
  lookupMunicipiosWithFilters: lookupMunicipiosMock,
  lookupProjetos: vi.fn().mockResolvedValue([]),
  lookupTiposEvento: lookupTiposMock,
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
vi.mock('../../../components/CoordenadoresPicker', () => ({
  default: ({ onChange, id }: { onChange?: (v: unknown) => void; id?: string }) => (
    <button type="button" id={id} data-testid="cb-responsavel" onClick={() => onChange?.([{ id: 7, label: 'Carla Coordenadora' }])}>
      cb-responsavel
    </button>
  ),
}));

function MockComboBox({
  placeholder = '',
  lookupFunction,
  onChange,
  id,
  disabled,
}: {
  placeholder?: string;
  lookupFunction: (q: string) => Promise<Array<Record<string, unknown>>>;
  onChange?: (item: unknown) => void;
  id?: string;
  disabled?: boolean;
}) {
  const testid = placeholder.includes('munic') ? 'cb-municipio' : placeholder.includes('projeto') ? 'cb-projeto' : 'cb-tipo';
  useEffect(() => {
    void lookupFunction('').then((itens) => {
      if (testid === 'cb-tipo') vistos.tipos = itens;
    });
  }, [lookupFunction, testid]);
  return (
    <button
      type="button"
      id={id}
      data-testid={testid}
      disabled={disabled}
      onClick={() => {
        if (testid === 'cb-projeto') onChange?.({ id: 123, label: 'Projeto X', fluxo: 'NAO_SUPER', responsavel_padrao: true });
        else if (testid === 'cb-tipo') onChange?.(tipo.atual);
        else onChange?.({ id: 456, label: 'Sobral - CE' });
      }}
    >
      {testid}
    </button>
  );
}
vi.mock('../../../components/ComboBox', () => ({ default: MockComboBox }));

import NewSolicitacaoWizard from '../NewSolicitacaoWizard';
import { buildSolicitacaoSemProjetoPayload } from '../NewSolicitacaoWizard';

const ESPERA = { timeout: 5000 };
const COM_PROJETO = { id: 789, label: 'Formação', kind: 'tipo_evento', exige_projeto: true, de_formacao: false };
const SEM_PROJETO = { id: 900, label: 'Visita comercial', kind: 'tipo_evento', exige_projeto: false };
const CRIA_SEM_PROJETO = ['create_solicitation_without_project'];
const CRIA_DOS_DOIS = ['create_solicitation', 'create_solicitation_without_project'];

const RELACIONAMENTO = { id: 7, rotulo: 'Relacionamento' };
const COMERCIAL = { id: 8, rotulo: 'Comercial' };

function pessoa(lotacoes: Array<{ id: number; rotulo: string }>) {
  return { id: 1, name: 'Ana Coordenadora', username: 'ana', is_superuser: false, lotacoes };
}

function renderComo(policies: readonly string[]) {
  return renderNoRoteador(
    <ComAcesso policies={policies}>
      <NewSolicitacaoWizard />
    </ComAcesso>,
  );
}

/** Escolhe o tipo, o município e o horário (o que falta num evento sem projeto de um só setor). */
async function preencherSemProjeto(policies: readonly string[] = CRIA_SEM_PROJETO): Promise<void> {
  renderComo(policies);
  await screen.findByTestId('cb-tipo');
  fireEvent.click(screen.getByTestId('cb-tipo'));
  fireEvent.click(screen.getByTestId('cb-municipio'));
  fireEvent.click(screen.getByTestId('set-date'));
}

describe('Nova Solicitação — tipo que não exige projeto', { timeout: 30000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tipo.atual = SEM_PROJETO;
    vistos.tipos = [];
    getMeMock.mockResolvedValue(pessoa([RELACIONAMENTO]));
    checkAvailabilityManyMock.mockResolvedValue({ ok: true, results: [] });
    createSolicitacoesEmLoteMock.mockResolvedValue({ eventos: [{ indice: 0, id: 1, status: 'aprovado' }] });
    lookupMunicipiosMock.mockResolvedValue([]);
    lookupTiposMock.mockResolvedValue([COM_PROJETO, SEM_PROJETO]);
  });

  test('o Tipo de Evento vem antes do Projeto', async () => {
    renderComo(CRIA_DOS_DOIS);
    const tipoCampo = await screen.findByTestId('cb-tipo');
    const projeto = screen.getByTestId('cb-projeto');
    expect(tipoCampo.compareDocumentPosition(projeto) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test('sem tipo escolhido a tela é a de sempre, com projeto, formadores e responsável', async () => {
    renderComo(CRIA_DOS_DOIS);
    await screen.findByTestId('cb-projeto');
    expect(screen.getByLabelText(/Nº da formação/)).toBeInTheDocument();
    expect(screen.getByTestId('pick-formador')).toBeInTheDocument();
    expect(screen.getByText(PERGUNTA_ACOMPANHA)).toBeInTheDocument();
  });

  test('com tipo sem projeto somem projeto, Nº da formação, formadores, responsável e as perguntas', async () => {
    renderComo(CRIA_DOS_DOIS);
    await screen.findByTestId('cb-projeto');
    fireEvent.click(screen.getByTestId('cb-tipo'));

    await waitFor(() => expect(screen.queryByTestId('cb-projeto')).not.toBeInTheDocument(), ESPERA);
    expect(screen.queryByLabelText(/Nº da formação/)).not.toBeInTheDocument();
    expect(screen.queryByTestId('pick-formador')).not.toBeInTheDocument();
    expect(screen.queryByTestId('cb-responsavel')).not.toBeInTheDocument();
    expect(screen.queryByText(PERGUNTA_ACOMPANHA)).not.toBeInTheDocument();
    expect(screen.queryByText(/Você pretende avaliar o formador/)).not.toBeInTheDocument();
    // Fica o que vale para qualquer evento: município, horário, segmento, observações e online.
    expect(screen.getByTestId('cb-municipio')).toBeInTheDocument();
    expect(screen.getByTestId('set-date')).toBeInTheDocument();
    expect(screen.getByLabelText('Segmento')).toBeInTheDocument();
    expect(screen.getByLabelText('Observações')).toBeInTheDocument();
  });

  test('"Carregar de um evento que já aconteceu" some com tipo sem projeto (não há par projeto e município) e volta com o tipo que exige', async () => {
    renderComo(CRIA_DOS_DOIS);
    await screen.findByTestId('cb-projeto');
    const carregar = (): HTMLElement | null => screen.queryByRole('button', { name: 'Carregar de um evento que já aconteceu' });
    expect(carregar()).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('cb-tipo'));
    await waitFor(() => expect(screen.queryByTestId('cb-projeto')).not.toBeInTheDocument(), ESPERA);
    expect(carregar()).not.toBeInTheDocument();
    expect(screen.queryByText(/Escolha o projeto e o município para ver os eventos/)).not.toBeInTheDocument();

    tipo.atual = COM_PROJETO;
    fireEvent.click(screen.getByTestId('cb-tipo'));
    await waitFor(() => expect(screen.getByTestId('cb-projeto')).toBeInTheDocument(), ESPERA);
    expect(carregar()).toBeInTheDocument();
  });

  test('o município não depende do projeto: habilitado e buscado sem projeto nem marca de compra', async () => {
    renderComo(CRIA_SEM_PROJETO);
    await screen.findByTestId('cb-tipo');
    fireEvent.click(screen.getByTestId('cb-tipo'));

    await waitFor(() => expect(screen.getByTestId('cb-municipio')).not.toBeDisabled(), ESPERA);
    await waitFor(() => expect(lookupMunicipiosMock).toHaveBeenLastCalledWith({ q: '' }), ESPERA);
    expect(screen.queryByText(/Sem municípios com compra/)).not.toBeInTheDocument();
  });

  test('com um só setor, ele entra sem pergunta e a tela diz de qual é', async () => {
    renderComo(CRIA_SEM_PROJETO);
    await screen.findByTestId('cb-tipo');
    fireEvent.click(screen.getByTestId('cb-tipo'));

    expect(await screen.findByText('Este evento será do setor Relacionamento.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Setor')).not.toBeInTheDocument();
  });

  test('cria o evento: leva o setor e nenhum campo de projeto nem de pessoas', async () => {
    await preencherSemProjeto();

    fireEvent.click(botaoDoTexto('Criar solicitação'));

    await waitFor(() => expect(createSolicitacoesEmLoteMock).toHaveBeenCalledTimes(1), ESPERA);
    const [itens] = createSolicitacoesEmLoteMock.mock.calls[0] as [Array<Record<string, unknown>>];
    expect(itens).toEqual([
      {
        municipio: 456,
        gerencia: 7,
        tipo_evento: 900,
        inicio: '2099-08-01T12:00:00Z',
        fim: '2099-08-01T14:00:00Z',
        segmento: null,
        observacoes: '',
        is_online: false,
      },
    ]);
  });

  test('a prévia de agenda confere quem cria (é o único participante)', async () => {
    await preencherSemProjeto();

    await waitFor(() => expect(checkAvailabilityManyMock).toHaveBeenCalled(), ESPERA);
    expect(checkAvailabilityManyMock.mock.calls[0]?.[0]).toMatchObject({ usuarios_ids: [1], municipio_id: 456 });
  });

  test('com vários setores, pede o setor e envia o escolhido', async () => {
    getMeMock.mockResolvedValue(pessoa([RELACIONAMENTO, COMERCIAL]));
    await preencherSemProjeto();

    fireEvent.click(botaoDoTexto('Criar solicitação'));
    const resumo = (await screen.findByText(/Corrija antes de criar a solicitação/, undefined, ESPERA)).closest('[role="alert"]');
    expect(resumo?.textContent).toContain('Escolha o setor do evento');
    expect(createSolicitacoesEmLoteMock).not.toHaveBeenCalled();

    const user = userEvent.setup();
    await user.click(screen.getByLabelText('Setor'));
    await user.click(await screen.findByTitle('Comercial'));
    fireEvent.click(botaoDoTexto('Criar solicitação'));

    await waitFor(() => expect(createSolicitacoesEmLoteMock).toHaveBeenCalledTimes(1), ESPERA);
    expect(createSolicitacoesEmLoteMock.mock.calls[0]?.[0]?.[0]).toMatchObject({ gerencia: 8 });
  });

  test('sem nenhum setor, diz o motivo e não envia', async () => {
    getMeMock.mockResolvedValue(pessoa([]));
    await preencherSemProjeto();

    fireEvent.click(botaoDoTexto('Criar solicitação'));

    const resumo = (await screen.findByText(/Corrija antes de criar a solicitação/, undefined, ESPERA)).closest('[role="alert"]');
    expect(resumo?.textContent).toContain('Você não está em nenhum setor');
    expect(createSolicitacoesEmLoteMock).not.toHaveBeenCalled();
  });

  test('só mostra os tipos que a pessoa pode criar', async () => {
    renderComo(['create_solicitation']);
    await screen.findByTestId('cb-tipo');
    await waitFor(() => expect(vistos.tipos).toEqual([COM_PROJETO]), ESPERA);
  });

  test('só com a capacidade nova, só os tipos sem projeto', async () => {
    renderComo(CRIA_SEM_PROJETO);
    await screen.findByTestId('cb-tipo');
    await waitFor(() => expect(vistos.tipos).toEqual([SEM_PROJETO]), ESPERA);
  });

  test('com as duas, todos os tipos', async () => {
    renderComo(CRIA_DOS_DOIS);
    await screen.findByTestId('cb-tipo');
    await waitFor(() => expect(vistos.tipos).toEqual([COM_PROJETO, SEM_PROJETO]), ESPERA);
  });

  test('trocar para um tipo sem projeto tira projeto, Nº da formação e pessoas do envio', async () => {
    renderComo(CRIA_DOS_DOIS);
    await screen.findByTestId('cb-projeto');
    tipo.atual = COM_PROJETO;
    fireEvent.click(screen.getByTestId('cb-tipo'));
    fireEvent.click(screen.getByTestId('cb-projeto'));
    fireEvent.change(screen.getByLabelText(/Nº da formação/), { target: { value: '4' } });
    fireEvent.click(screen.getByTestId('pick-formador'));
    fireEvent.click(within(grupoDaPergunta(PERGUNTA_ACOMPANHA)).getByLabelText('Sim'));

    tipo.atual = SEM_PROJETO;
    fireEvent.click(screen.getByTestId('cb-tipo'));
    await waitFor(() => expect(screen.queryByTestId('cb-projeto')).not.toBeInTheDocument(), ESPERA);
    fireEvent.click(screen.getByTestId('cb-municipio'));
    fireEvent.click(screen.getByTestId('set-date'));
    fireEvent.click(botaoDoTexto('Criar solicitação'));

    await waitFor(() => expect(createSolicitacoesEmLoteMock).toHaveBeenCalledTimes(1), ESPERA);
    const item = createSolicitacoesEmLoteMock.mock.calls[0]?.[0]?.[0] as Record<string, unknown>;
    for (const campo of ['projeto', 'projeto_2', 'encontro', 'coordenador', 'coordenador_acompanha', 'extra_participants']) {
      expect(item).not.toHaveProperty(campo);
    }
    expect(item).toMatchObject({ gerencia: 7, tipo_evento: 900 });
  });

  test('voltar a um tipo que exige projeto traz os campos de volta, vazios', async () => {
    renderComo(CRIA_DOS_DOIS);
    await screen.findByTestId('cb-projeto');
    tipo.atual = COM_PROJETO;
    fireEvent.click(screen.getByTestId('cb-tipo'));
    fireEvent.click(screen.getByTestId('cb-projeto'));
    tipo.atual = SEM_PROJETO;
    fireEvent.click(screen.getByTestId('cb-tipo'));
    await waitFor(() => expect(screen.queryByTestId('cb-projeto')).not.toBeInTheDocument(), ESPERA);
    tipo.atual = COM_PROJETO;
    fireEvent.click(screen.getByTestId('cb-tipo'));

    await screen.findByTestId('cb-projeto');
    fireEvent.click(screen.getByTestId('cb-municipio'));
    fireEvent.click(screen.getByTestId('set-date'));
    fireEvent.click(screen.getByTestId('pick-formador'));
    fireEvent.click(within(grupoDaPergunta(PERGUNTA_ACOMPANHA)).getByLabelText('Não'));
    fireEvent.click(botaoDoTexto('Criar solicitação'));

    const resumo = (await screen.findByText(/Corrija antes de criar a solicitação/, undefined, ESPERA)).closest('[role="alert"]');
    expect(resumo?.textContent).toContain('Por favor selecione um projeto');
    expect(createSolicitacoesEmLoteMock).not.toHaveBeenCalled();
  });

  test('erro do servidor num campo que não está à vista vai ao topo do cartão', async () => {
    createSolicitacoesEmLoteMock.mockRejectedValue({
      response: {
        status: 400,
        data: {
          code: 'lote_invalido',
          detail: '1 de 1 eventos com problema',
          errors: {
            itens: [{ indice: 0, code: 'invalid', detail: 'x', errors: { projeto: ['Este tipo de evento não leva projeto.'], gerencia: ['Setor fora da sua lotação.'] } }],
          },
        },
      },
    });
    await preencherSemProjeto();

    fireEvent.click(botaoDoTexto('Criar solicitação'));

    const topo = await screen.findByText('Este evento não pode ser criado assim', undefined, ESPERA);
    const alerta = topo.closest('.ant-alert') as HTMLElement;
    expect(alerta.textContent).toContain('Este tipo de evento não leva projeto.');
    expect(alerta.textContent).toContain('Setor fora da sua lotação.');
  });

  test('o tipo que exige projeto segue como sempre: projeto obrigatório e envio com projeto', async () => {
    tipo.atual = COM_PROJETO;
    renderComo(CRIA_DOS_DOIS);
    await screen.findByTestId('cb-projeto');
    fireEvent.click(screen.getByTestId('cb-tipo'));
    fireEvent.click(screen.getByTestId('cb-projeto'));
    fireEvent.click(screen.getByTestId('cb-municipio'));
    fireEvent.click(screen.getByTestId('set-date'));
    fireEvent.click(screen.getByTestId('pick-formador'));
    fireEvent.click(within(grupoDaPergunta(PERGUNTA_ACOMPANHA)).getByLabelText('Não'));
    fireEvent.click(botaoDoTexto('Criar solicitação'));

    await waitFor(() => expect(createSolicitacoesEmLoteMock).toHaveBeenCalledTimes(1), ESPERA);
    const item = createSolicitacoesEmLoteMock.mock.calls[0]?.[0]?.[0] as Record<string, unknown>;
    expect(item).toMatchObject({ projeto: 123, tipo_evento: 789 });
    expect(item).not.toHaveProperty('gerencia');
  });
});

describe('buildSolicitacaoSemProjetoPayload', () => {
  test('só o que o evento sem projeto leva', () => {
    expect(
      buildSolicitacaoSemProjetoPayload({
        municipioId: 5,
        gerenciaId: 7,
        tipoEventoId: 900,
        inicio: '2099-08-01T12:00:00Z',
        fim: '2099-08-01T14:00:00Z',
        segmento: 'Fundamental I',
        observacoes: 'levar o material',
        isOnline: true,
      }),
    ).toEqual({
      municipio: 5,
      gerencia: 7,
      tipo_evento: 900,
      inicio: '2099-08-01T12:00:00Z',
      fim: '2099-08-01T14:00:00Z',
      segmento: 'Fundamental I',
      observacoes: 'levar o material',
      is_online: true,
    });
  });
});
