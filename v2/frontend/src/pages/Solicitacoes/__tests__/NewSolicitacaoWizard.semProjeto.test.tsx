/**
 * Nova Solicitação — evento de tipo que não exige projeto (visita comercial e outros, 17/12/2026).
 *
 * O tipo diz se exige projeto (`exige_projeto` no lookup de tipos) e vem ANTES do projeto. Com tipo sem projeto
 * somem projeto, Nº da formação, responsável, formadores e a pergunta de avaliar; o município deixa de depender
 * do projeto; o setor é o único vínculo da pessoa (sem pergunta) ou se escolhe entre vários. Só quem tem a
 * capacidade nova vê esses tipos. O envio leva `gerencia` e nenhum campo de projeto nem de pessoas.
 */
import { useEffect } from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { renderNoRoteador } from '../../../test/comRoteador';
import { ComAcesso } from '../../../test/comAcesso';
import { motivoDoSetor, setorDoEvento } from '../evento';
import { botaoDoTexto, grupoDaPergunta, PERGUNTA_ACOMPANHA } from './localizadores';

const {
  getMeMock,
  getGerenciasMock,
  checkAvailabilityManyMock,
  createSolicitacoesEmLoteMock,
  lookupMunicipiosMock,
  lookupTiposMock,
  tipo,
  vistos,
} =
  vi.hoisted(() => ({
    getMeMock: vi.fn(),
    getGerenciasMock: vi.fn(),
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
  getGerencias: getGerenciasMock,
  checkAvailabilityMany: checkAvailabilityManyMock,
}));
vi.mock('../../../api/lookup', () => ({
  lookupMunicipiosWithFilters: lookupMunicipiosMock,
  lookupProjetos: vi.fn().mockResolvedValue([]),
  lookupTiposEvento: lookupTiposMock,
  lookupUsuarios: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../../components/DateTimeRange', () => ({
  default: ({ onChange, obrigatorio }: { onChange?: (v: unknown) => void; obrigatorio?: boolean }) => (
    <button type="button" data-testid="set-date" data-obrigatorio={String(obrigatorio === true)} onClick={() => onChange?.({ date: '2099-08-01', start: '09:00', end: '11:00' })}>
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

function renderComo(policies: readonly string[], superusuario = false) {
  return renderNoRoteador(
    <ComAcesso policies={policies} superusuario={superusuario}>
      <NewSolicitacaoWizard />
    </ComAcesso>,
  );
}

/** Escolhe o tipo, o município e o horário (o que falta num evento sem projeto de um só setor). */
async function preencherSemProjeto(policies: readonly string[] = CRIA_SEM_PROJETO, superusuario = false): Promise<void> {
  renderComo(policies, superusuario);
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

  test('Setor, Data, Início e Fim são marcados como obrigatórios', async () => {
    getMeMock.mockResolvedValue(pessoa([RELACIONAMENTO, COMERCIAL]));
    await preencherSemProjeto();

    const rotuloDoSetor = document.querySelector('label[for$="_gerencia"]');
    expect(rotuloDoSetor).toHaveClass('ant-form-item-required');
    // Data, Início e Fim: o horário pede a marca ao DateTimeRange (a marca em si é testada nele).
    expect(screen.getByTestId('set-date')).toHaveAttribute('data-obrigatorio', 'true');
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

describe('Nova Solicitação — os textos do evento sem projeto não falam de formação', { timeout: 30000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tipo.atual = SEM_PROJETO;
    getMeMock.mockResolvedValue(pessoa([RELACIONAMENTO]));
    checkAvailabilityManyMock.mockResolvedValue({ ok: true, results: [] });
    lookupMunicipiosMock.mockResolvedValue([]);
    lookupTiposMock.mockResolvedValue([COM_PROJETO, SEM_PROJETO]);
  });

  test('sem projeto: "outro turno ou dia", o Segmento fora do Google e "outro evento", sem "formação"', async () => {
    renderComo(CRIA_SEM_PROJETO);
    await screen.findByTestId('cb-tipo');

    expect(screen.getByText('Mesmo evento em outro turno ou dia (ex.: manhã e tarde).')).toBeInTheDocument();
    expect(screen.getByText('Outro evento: outro município ou outro dia.')).toBeInTheDocument();
    expect(screen.getByText('Fica só no sistema; não vai para o Google.')).toBeInTheDocument();
    expect(screen.queryByText(/formação/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Aparece no título do evento no Google.')).not.toBeInTheDocument();
  });

  test('com projeto (e antes de escolher o tipo) os textos são os de sempre', async () => {
    renderComo(CRIA_DOS_DOIS);
    await screen.findByTestId('cb-projeto');

    expect(screen.getByText('Mesma formação em outro turno ou dia (ex.: manhã e tarde).')).toBeInTheDocument();
    expect(screen.getByText('Outra formação: outro número, projeto ou município.')).toBeInTheDocument();
    expect(screen.getByText('Aparece no título do evento no Google.')).toBeInTheDocument();
  });

  test('os textos acompanham o tipo escolhido no cartão', async () => {
    renderComo(CRIA_DOS_DOIS);
    await screen.findByTestId('cb-projeto');
    fireEvent.click(screen.getByTestId('cb-tipo'));

    expect(await screen.findByText('Fica só no sistema; não vai para o Google.')).toBeInTheDocument();
    expect(screen.getByText('Mesmo evento em outro turno ou dia (ex.: manhã e tarde).')).toBeInTheDocument();
    expect(screen.getByText('Outro evento: outro município ou outro dia.')).toBeInTheDocument();
  });
});

describe('setorDoEvento e motivoDoSetor', () => {
  const lista = [RELACIONAMENTO, COMERCIAL];
  const pronto = (setores: typeof lista) => ({
    estado: 'pronto' as const,
    lista: setores,
    erro: '',
    semSetor: 'sem setor',
    recarregar: async () => true,
  });

  test('um setor só vale sem pergunta, seja qual for a escolha guardada', () => {
    expect(setorDoEvento({ gerencia: null }, [RELACIONAMENTO])).toBe(7);
    expect(setorDoEvento({ gerencia: 99 }, [RELACIONAMENTO])).toBe(7);
  });

  test('com vários, só vale o escolhido que está na lista: id fora da lista não passa', () => {
    expect(setorDoEvento({ gerencia: 8 }, lista)).toBe(8);
    expect(setorDoEvento({ gerencia: 99 }, lista)).toBeNull();
    expect(setorDoEvento({ gerencia: null }, lista)).toBeNull();
    expect(setorDoEvento({ gerencia: 7 }, [])).toBeNull();
  });

  test('o motivo muda com o estado: carregando e falha não são "sem setor"', () => {
    expect(motivoDoSetor({ ...pronto([]), estado: 'carregando' }, { gerencia: null })).toBe('Espere o setor do evento carregar.');
    expect(motivoDoSetor({ ...pronto([]), estado: 'erro', erro: 'x' }, { gerencia: null })).toBe(
      'Não foi possível carregar os setores. Use "Tentar de novo".',
    );
    expect(motivoDoSetor(pronto([]), { gerencia: null })).toBe('sem setor');
    expect(motivoDoSetor(pronto(lista), { gerencia: null })).toBe('Escolha o setor do evento.');
    expect(motivoDoSetor(pronto(lista), { gerencia: 99 })).toBe('Escolha o setor do evento.');
    expect(motivoDoSetor(pronto(lista), { gerencia: 8 })).toBeNull();
    expect(motivoDoSetor(pronto([RELACIONAMENTO]), { gerencia: null })).toBeNull();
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

const SEM_LOTACAO = /Você não está em nenhum setor/;

describe('Nova Solicitação — quem só tem a capacidade de evento sem projeto', { timeout: 30000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tipo.atual = SEM_PROJETO;
    getMeMock.mockResolvedValue(pessoa([RELACIONAMENTO]));
    checkAvailabilityManyMock.mockResolvedValue({ ok: true, results: [] });
    createSolicitacoesEmLoteMock.mockResolvedValue({ eventos: [{ indice: 0, id: 1, status: 'aprovado' }] });
    lookupMunicipiosMock.mockResolvedValue([]);
    lookupTiposMock.mockResolvedValue([COM_PROJETO, SEM_PROJETO]);
  });

  test('abre já sem projeto, Nº da formação, formadores e responsável, antes de escolher o tipo', async () => {
    renderComo(CRIA_SEM_PROJETO);
    await screen.findByTestId('cb-tipo');

    expect(screen.queryByTestId('cb-projeto')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Nº da formação/)).not.toBeInTheDocument();
    expect(screen.queryByTestId('pick-formador')).not.toBeInTheDocument();
    expect(screen.queryByTestId('cb-responsavel')).not.toBeInTheDocument();
    expect(screen.queryByText(PERGUNTA_ACOMPANHA)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Carregar de um evento que já aconteceu' })).not.toBeInTheDocument();
    // O município não espera por um projeto que ela não pode escolher.
    expect(screen.getByTestId('cb-municipio')).not.toBeDisabled();
    expect(await screen.findByText('Este evento será do setor Relacionamento.')).toBeInTheDocument();
  });

  test('cria o evento sem ter de escolher projeto: o envio leva o setor e nenhum campo de projeto', async () => {
    renderComo(CRIA_SEM_PROJETO);
    await screen.findByText('Este evento será do setor Relacionamento.');
    fireEvent.click(screen.getByTestId('cb-tipo'));
    fireEvent.click(screen.getByTestId('cb-municipio'));
    fireEvent.click(screen.getByTestId('set-date'));
    fireEvent.click(botaoDoTexto('Criar solicitação'));

    await waitFor(() => expect(createSolicitacoesEmLoteMock).toHaveBeenCalledTimes(1), ESPERA);
    expect(createSolicitacoesEmLoteMock.mock.calls[0]?.[0]).toEqual([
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

  test('o evento sem tipo escolhido pede o tipo, não o projeto', async () => {
    renderComo(CRIA_SEM_PROJETO);
    await screen.findByText('Este evento será do setor Relacionamento.');
    fireEvent.click(screen.getByTestId('cb-municipio'));
    fireEvent.click(screen.getByTestId('set-date'));
    fireEvent.click(botaoDoTexto('Criar solicitação'));

    const resumo = (await screen.findByText(/Corrija antes de criar a solicitação/, undefined, ESPERA)).closest('[role="alert"]');
    expect(resumo?.textContent).toContain('Por favor selecione um tipo de evento');
    expect(resumo?.textContent).not.toContain('projeto');
    expect(createSolicitacoesEmLoteMock).not.toHaveBeenCalled();
  });
});

describe('Nova Solicitação — o setor do evento sem projeto carrega antes de dizer que falta', { timeout: 30000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tipo.atual = SEM_PROJETO;
    checkAvailabilityManyMock.mockResolvedValue({ ok: true, results: [] });
    createSolicitacoesEmLoteMock.mockResolvedValue({ eventos: [{ indice: 0, id: 1, status: 'aprovado' }] });
    lookupMunicipiosMock.mockResolvedValue([]);
    lookupTiposMock.mockResolvedValue([COM_PROJETO, SEM_PROJETO]);
  });

  test('enquanto o /me não chega: mostra que carrega e não manda pedir lotação, nem ao clicar em Criar', async () => {
    getMeMock.mockReturnValue(new Promise(() => undefined));
    await preencherSemProjeto();

    expect(screen.getByText('Carregando os setores...')).toBeInTheDocument();
    expect(screen.queryByText(SEM_LOTACAO)).not.toBeInTheDocument();

    fireEvent.click(botaoDoTexto('Criar solicitação'));
    const resumo = (await screen.findByText(/Corrija antes de criar a solicitação/, undefined, ESPERA)).closest('[role="alert"]');
    expect(resumo?.textContent).toContain('Espere o setor do evento carregar.');
    expect(document.body.textContent).not.toMatch(SEM_LOTACAO);
    expect(createSolicitacoesEmLoteMock).not.toHaveBeenCalled();
  });

  test('o /me falhou: diz que não carregou, com "Tentar de novo", e não manda pedir lotação', async () => {
    getMeMock.mockRejectedValueOnce(new Error('Servidor indisponível.'));
    await preencherSemProjeto();

    expect(await screen.findByText('Não foi possível carregar os setores.', undefined, ESPERA)).toBeInTheDocument();
    expect(screen.getByText('Servidor indisponível.')).toBeInTheDocument();
    expect(screen.queryByText(SEM_LOTACAO)).not.toBeInTheDocument();

    fireEvent.click(botaoDoTexto('Criar solicitação'));
    const resumo = (await screen.findByText(/Corrija antes de criar a solicitação/, undefined, ESPERA)).closest('[role="alert"]');
    expect(resumo?.textContent).toContain('Não foi possível carregar os setores. Use "Tentar de novo".');
    expect(document.body.textContent).not.toMatch(SEM_LOTACAO);
    expect(createSolicitacoesEmLoteMock).not.toHaveBeenCalled();
  });

  test('"Tentar de novo" carrega o setor e o evento passa a ser criado com ele', async () => {
    getMeMock.mockRejectedValueOnce(new Error('Servidor indisponível.')).mockResolvedValue(pessoa([RELACIONAMENTO]));
    await preencherSemProjeto();
    await screen.findByText('Não foi possível carregar os setores.', undefined, ESPERA);

    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo: carregar os setores' }));

    expect(await screen.findByText('Este evento será do setor Relacionamento.', undefined, ESPERA)).toBeInTheDocument();
    expect(screen.queryByText('Não foi possível carregar os setores.')).not.toBeInTheDocument();
    fireEvent.click(botaoDoTexto('Criar solicitação'));
    await waitFor(() => expect(createSolicitacoesEmLoteMock).toHaveBeenCalledTimes(1), ESPERA);
    expect(createSolicitacoesEmLoteMock.mock.calls[0]?.[0]?.[0]).toMatchObject({ gerencia: 7 });
  });

  const falhaEDepoisCarrega = (lotacoes: Array<{ id: number; rotulo: string }>): void => {
    getMeMock.mockRejectedValueOnce(new Error('Servidor indisponível.')).mockResolvedValue(pessoa(lotacoes));
  };
  const tentarDeNovo = async (): Promise<HTMLElement> => {
    const botao = await screen.findByRole('button', { name: 'Tentar de novo: carregar os setores' }, ESPERA);
    botao.focus(); // o clique de verdade (teclado ou mouse) põe o foco no botão
    fireEvent.click(botao);
    return botao;
  };

  test('"Tentar de novo" com um setor: o foco vai à frase do setor, não se perde no body', async () => {
    falhaEDepoisCarrega([RELACIONAMENTO]);
    await preencherSemProjeto();
    await tentarDeNovo();

    const frase = await screen.findByText('Este evento será do setor Relacionamento.', undefined, ESPERA);
    await waitFor(() => expect(frase).toHaveFocus(), ESPERA);
  });

  test('"Tentar de novo" com vários setores: o foco vai ao campo Setor', async () => {
    falhaEDepoisCarrega([RELACIONAMENTO, COMERCIAL]);
    await preencherSemProjeto();
    await tentarDeNovo();

    await waitFor(() => expect(screen.getByRole('combobox', { name: /Setor/ })).toHaveFocus(), ESPERA);
  });

  test('o resumo de erro some quando o setor carrega', async () => {
    falhaEDepoisCarrega([RELACIONAMENTO]);
    await preencherSemProjeto();
    await screen.findByText('Não foi possível carregar os setores.', undefined, ESPERA);
    fireEvent.click(botaoDoTexto('Criar solicitação'));
    await screen.findByText(/Corrija antes de criar a solicitação/, undefined, ESPERA);

    await tentarDeNovo();

    await screen.findByText('Este evento será do setor Relacionamento.', undefined, ESPERA);
    await waitFor(
      () => expect(screen.queryByText(/Corrija antes de criar a solicitação/)).not.toBeInTheDocument(),
      ESPERA,
    );
  });

  test('criar com o setor em falha leva o foco ao "Tentar de novo"', async () => {
    getMeMock.mockRejectedValue(new Error('Servidor indisponível.'));
    await preencherSemProjeto();
    await screen.findByText('Não foi possível carregar os setores.', undefined, ESPERA);

    fireEvent.click(botaoDoTexto('Criar solicitação'));

    const botao = screen.getByRole('button', { name: 'Tentar de novo: carregar os setores' });
    await waitFor(() => expect(botao).toHaveFocus(), ESPERA);
  });

  test('criar com o setor carregando leva o foco ao bloco do setor', async () => {
    getMeMock.mockReturnValue(new Promise(() => undefined));
    await preencherSemProjeto();

    fireEvent.click(botaoDoTexto('Criar solicitação'));

    await waitFor(() => {
      expect(document.activeElement).not.toBe(document.body);
      expect(document.activeElement?.textContent).toContain('Carregando os setores...');
    }, ESPERA);
  });

  test.each([
    [[RELACIONAMENTO], 'Este evento será do setor Relacionamento.'],
    [[RELACIONAMENTO, COMERCIAL], 'Escolha o setor.'],
  ])('tipo escolhido antes de o /me chegar: o setor é anunciado quando chega (%#)', async (lotacoes, texto) => {
    let chegar: (v: unknown) => void = () => undefined;
    getMeMock.mockReturnValue(new Promise((resolve) => { chegar = resolve; }));
    renderComo(CRIA_DOS_DOIS);
    await screen.findByTestId('cb-projeto');
    fireEvent.click(screen.getByTestId('cb-tipo'));
    const regiao = document.getElementById('aviso-do-tipo')!;
    await waitFor(() => expect(regiao.textContent).toContain('não tem projeto'), ESPERA);
    expect(regiao.textContent).not.toContain(texto);

    await act(async () => chegar(pessoa(lotacoes)));

    await waitFor(() => expect(regiao.textContent).toContain(texto), ESPERA);
  });

  test('voltou ao tipo com projeto antes de o /me chegar: nada é dito do setor quando chega', async () => {
    let chegar: (v: unknown) => void = () => undefined;
    getMeMock.mockReturnValue(new Promise((resolve) => { chegar = resolve; }));
    renderComo(CRIA_DOS_DOIS);
    await screen.findByTestId('cb-projeto');
    fireEvent.click(screen.getByTestId('cb-tipo'));
    tipo.atual = COM_PROJETO;
    fireEvent.click(screen.getByTestId('cb-tipo'));

    await act(async () => chegar(pessoa([RELACIONAMENTO])));

    expect(document.getElementById('aviso-do-tipo')!.textContent).not.toContain('Relacionamento');
  });

  test('só depois de carregar com a lista vazia diz que a pessoa não está em nenhum setor', async () => {
    getMeMock.mockResolvedValue(pessoa([]));
    await preencherSemProjeto();

    expect(await screen.findByText('Nenhum setor disponível', undefined, ESPERA)).toBeInTheDocument();
    fireEvent.click(botaoDoTexto('Criar solicitação'));
    const resumo = (await screen.findByText(/Corrija antes de criar a solicitação/, undefined, ESPERA)).closest('[role="alert"]');
    expect(resumo?.textContent).toContain('Você não está em nenhum setor que possa criar este evento');
    expect(createSolicitacoesEmLoteMock).not.toHaveBeenCalled();
  });

  test('quem não cria sem projeto não vê erro de setor se o /me falhar: o evento com projeto segue como sempre', async () => {
    getMeMock.mockRejectedValue(new Error('Servidor indisponível.'));
    tipo.atual = COM_PROJETO;
    renderComo(CRIA_DOS_DOIS);
    await screen.findByTestId('cb-projeto');
    fireEvent.click(screen.getByTestId('cb-tipo'));

    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText('Não foi possível carregar os setores.')).not.toBeInTheDocument();
    expect(screen.getByTestId('cb-projeto')).toBeInTheDocument();
  });
});

describe('Nova Solicitação — superusuário cria o evento sem projeto em qualquer gerência ativa', { timeout: 30000 }, () => {
  const GERENCIAS = [
    { id: 7, nome: 'Relacionamento', nome_setor: 'Relacionamento', nome_exibicao: 'Relacionamento', rotulo: 'Relacionamento', ativo: true },
    { id: 8, nome: 'Comercial', nome_setor: 'Comercial', nome_exibicao: 'Comercial', rotulo: 'Comercial', ativo: true },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    tipo.atual = SEM_PROJETO;
    getMeMock.mockResolvedValue({ ...pessoa([]), is_superuser: true });
    getGerenciasMock.mockResolvedValue(GERENCIAS);
    checkAvailabilityManyMock.mockResolvedValue({ ok: true, results: [] });
    createSolicitacoesEmLoteMock.mockResolvedValue({ eventos: [{ indice: 0, id: 1, status: 'aprovado' }] });
    lookupMunicipiosMock.mockResolvedValue([]);
    lookupTiposMock.mockResolvedValue([COM_PROJETO, SEM_PROJETO]);
  });

  test('oferece as gerências ativas (não as lotações dele) e envia a escolhida', async () => {
    renderComo(CRIA_SEM_PROJETO, true);
    await screen.findByTestId('cb-tipo');
    fireEvent.click(screen.getByTestId('cb-tipo'));
    fireEvent.click(screen.getByTestId('cb-municipio'));
    fireEvent.click(screen.getByTestId('set-date'));
    const user = userEvent.setup();
    await waitFor(() => expect(screen.getByLabelText('Setor')).not.toBeDisabled(), ESPERA);
    await user.click(screen.getByLabelText('Setor'));
    await user.click(await screen.findByTitle('Comercial'));
    fireEvent.click(botaoDoTexto('Criar solicitação'));

    await waitFor(() => expect(createSolicitacoesEmLoteMock).toHaveBeenCalledTimes(1), ESPERA);
    expect(getGerenciasMock).toHaveBeenCalledWith({ ativo: true });
    expect(createSolicitacoesEmLoteMock.mock.calls[0]?.[0]?.[0]).toMatchObject({ gerencia: 8, tipo_evento: 900 });
  });

  test('sem escolher o setor, pede o setor (não manda pedir lotação)', async () => {
    renderComo(CRIA_SEM_PROJETO, true);
    await screen.findByTestId('cb-tipo');
    fireEvent.click(screen.getByTestId('cb-tipo'));
    fireEvent.click(screen.getByTestId('cb-municipio'));
    fireEvent.click(screen.getByTestId('set-date'));
    await waitFor(() => expect(screen.getByLabelText('Setor')).not.toBeDisabled(), ESPERA);
    fireEvent.click(botaoDoTexto('Criar solicitação'));

    const resumo = (await screen.findByText(/Corrija antes de criar a solicitação/, undefined, ESPERA)).closest('[role="alert"]');
    expect(resumo?.textContent).toContain('Escolha o setor do evento');
    expect(document.body.textContent).not.toMatch(SEM_LOTACAO);
    expect(createSolicitacoesEmLoteMock).not.toHaveBeenCalled();
  });

  test('só uma gerência ativa: vai sem pergunta, com o nome dela', async () => {
    getGerenciasMock.mockResolvedValue([GERENCIAS[1]]);
    renderComo(CRIA_SEM_PROJETO, true);

    expect(await screen.findByText('Este evento será do setor Comercial.', undefined, ESPERA)).toBeInTheDocument();
  });

  test('gerência sem rótulo: o setor aparece pelo número, nunca em branco', async () => {
    getGerenciasMock.mockResolvedValue([{ ...GERENCIAS[0], id: 9, rotulo: '' }]);
    renderComo(CRIA_SEM_PROJETO, true);

    expect(await screen.findByText('Este evento será do setor #9.', undefined, ESPERA)).toBeInTheDocument();
  });

  test('nenhuma gerência ativa: diz isso, sem mandar pedir lotação ao superusuário', async () => {
    getGerenciasMock.mockResolvedValue([]);
    await preencherSemProjeto(CRIA_SEM_PROJETO, true);
    await screen.findByText('Nenhum setor disponível', undefined, ESPERA);

    fireEvent.click(botaoDoTexto('Criar solicitação'));
    const resumo = (await screen.findByText(/Corrija antes de criar a solicitação/, undefined, ESPERA)).closest('[role="alert"]');
    expect(resumo?.textContent).toContain('Não há nenhuma gerência ativa para receber o evento');
    expect(document.body.textContent).not.toMatch(SEM_LOTACAO);
  });

  test('a lista de gerências falhou: diz que não carregou e deixa tentar de novo', async () => {
    getGerenciasMock.mockRejectedValueOnce(new Error('Servidor indisponível.')).mockResolvedValue(GERENCIAS);
    renderComo(CRIA_SEM_PROJETO, true);

    expect(await screen.findByText('Não foi possível carregar os setores.', undefined, ESPERA)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo: carregar os setores' }));
    await waitFor(() => expect(screen.queryByText('Não foi possível carregar os setores.')).not.toBeInTheDocument(), ESPERA);
    expect(getGerenciasMock).toHaveBeenCalledTimes(2);
  });
});

describe('Nova Solicitação — um lote com evento sem projeto e evento com projeto', { timeout: 30000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getMeMock.mockResolvedValue(pessoa([RELACIONAMENTO]));
    checkAvailabilityManyMock.mockResolvedValue({ ok: true, results: [] });
    createSolicitacoesEmLoteMock.mockResolvedValue({
      eventos: [
        { indice: 0, id: 1, status: 'aprovado' },
        { indice: 1, id: 2, status: 'aprovado' },
      ],
    });
    lookupMunicipiosMock.mockResolvedValue([]);
    lookupTiposMock.mockResolvedValue([COM_PROJETO, SEM_PROJETO]);
  });

  test('cada evento leva o payload da sua classe, na ordem da tela', async () => {
    renderComo(CRIA_DOS_DOIS);
    await screen.findByTestId('cb-tipo');
    tipo.atual = SEM_PROJETO;
    fireEvent.click(screen.getByTestId('cb-tipo'));
    fireEvent.click(screen.getByTestId('cb-municipio'));
    fireEvent.click(screen.getByTestId('set-date'));

    fireEvent.click(botaoDoTexto('Adicionar outro evento'));
    await waitFor(() => expect(screen.getAllByTestId('cb-tipo')).toHaveLength(2), ESPERA);
    tipo.atual = COM_PROJETO;
    fireEvent.click(screen.getAllByTestId('cb-tipo')[1] as HTMLElement);
    fireEvent.click(screen.getByTestId('cb-projeto'));
    fireEvent.click(screen.getAllByTestId('cb-municipio')[1] as HTMLElement);
    fireEvent.click(screen.getAllByTestId('set-date')[1] as HTMLElement);
    fireEvent.click(screen.getByTestId('pick-formador'));
    fireEvent.click(within(grupoDaPergunta(PERGUNTA_ACOMPANHA)).getByLabelText('Não'));
    fireEvent.click(botaoDoTexto('Criar 2 eventos'));

    await waitFor(() => expect(createSolicitacoesEmLoteMock).toHaveBeenCalledTimes(1), ESPERA);
    expect(createSolicitacoesEmLoteMock.mock.calls[0]?.[0]).toEqual([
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
      {
        municipio: 456,
        projeto: 123,
        tipo_evento: 789,
        inicio: '2099-08-01T12:00:00Z',
        fim: '2099-08-01T14:00:00Z',
        encontro: null,
        segmento: null,
        observacoes: '',
        is_online: false,
        coordenador: null,
        coordenador_acompanha: false,
        extra_participants: { formador_ids: [99], coord_acompanha_ids: [] },
      },
    ]);
  });
});

describe('Nova Solicitação — o aviso de que a tela mudou ao escolher o tipo', { timeout: 30000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tipo.atual = SEM_PROJETO;
    getMeMock.mockResolvedValue(pessoa([RELACIONAMENTO]));
    checkAvailabilityManyMock.mockResolvedValue({ ok: true, results: [] });
    lookupMunicipiosMock.mockResolvedValue([]);
    lookupTiposMock.mockResolvedValue([COM_PROJETO, SEM_PROJETO]);
  });

  /** A região viva educada da página (não interrompe quem está lendo). */
  const avisos = (): HTMLElement => {
    const regiao = document.getElementById('aviso-do-tipo');
    expect(regiao).not.toBeNull();
    return regiao!;
  };

  test('tipo sem projeto: a região educada diz o que saiu do formulário e de qual setor é o evento', async () => {
    renderComo(CRIA_DOS_DOIS);
    await screen.findByTestId('cb-projeto');
    expect(avisos()).toHaveAttribute('aria-live', 'polite');
    expect(avisos()).toBeEmptyDOMElement();

    fireEvent.click(screen.getByTestId('cb-tipo'));

    await waitFor(() => expect(avisos().textContent).toContain('Este evento será do setor Relacionamento.'), ESPERA);
    expect(avisos().textContent).toContain(
      'Este tipo de evento não tem projeto, por isso não pede Nº da formação, Formadores nem Coordenador.',
    );
  });

  test('com vários setores, o aviso pede o setor', async () => {
    getMeMock.mockResolvedValue(pessoa([RELACIONAMENTO, COMERCIAL]));
    renderComo(CRIA_DOS_DOIS);
    await screen.findByTestId('cb-projeto');
    fireEvent.click(screen.getByTestId('cb-tipo'));

    await waitFor(() => expect(avisos().textContent).toContain('nem Coordenador. Escolha o setor.'), ESPERA);
  });

  test('voltar ao tipo com projeto: o aviso diz que os campos voltaram', async () => {
    renderComo(CRIA_DOS_DOIS);
    await screen.findByTestId('cb-projeto');
    fireEvent.click(screen.getByTestId('cb-tipo'));
    await waitFor(() => expect(screen.queryByTestId('cb-projeto')).not.toBeInTheDocument(), ESPERA);
    tipo.atual = COM_PROJETO;
    fireEvent.click(screen.getByTestId('cb-tipo'));

    await waitFor(() => expect(avisos().textContent).toContain('Projeto, Nº da formação, Formadores e Coordenador voltaram ao formulário'), ESPERA);
  });

  test('quem só cria sem projeto não recebe aviso: nada mudou na tela', async () => {
    renderComo(CRIA_SEM_PROJETO);
    await screen.findByTestId('cb-tipo');
    fireEvent.click(screen.getByTestId('cb-tipo'));
    await screen.findByText('Este evento será do setor Relacionamento.');

    expect(avisos()).toBeEmptyDOMElement();
  });
});
