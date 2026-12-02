/**
 * NewSolicitacaoWizard — evento de até três projetos (VIR-17 E; regra de subir e limpar do mapa de 01/12/2026).
 *
 * O 3º campo só aparece depois do 2º e só lista o grupo do 1º, sem os já escolhidos (`mesmo_grupo_de`
 * com os dois ids); a lista do 2º não oferece o 3º. Tirar o 1º sobe os de trás; tirar o 2º deixa a vaga
 * vazia e o 3º no lugar (as vagas se juntam no envio); trocar o 1º limpa o 2º e o 3º; trocar o 2º mantém
 * o 3º. A compra precisa cobrir os três (o município leva
 * `projeto_3_id`), e o erro do servidor em `projeto_3` aparece no campo do 3º.
 */
import { useEffect } from 'react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { renderNoRoteador } from '../../../test/comRoteador';
import { botaoDoTexto, cartao, grupoDaPergunta, PERGUNTA_ACOMPANHA } from './localizadores';

const { createSolicitacoesEmLoteMock, lookupMunicipiosWithFiltersMock, lookupProjetosMock, escolha } = vi.hoisted(() => ({
  createSolicitacoesEmLoteMock: vi.fn(),
  lookupMunicipiosWithFiltersMock: vi.fn(),
  lookupProjetosMock: vi.fn(),
  // O que o clique em cada campo escolhe (cada teste troca).
  escolha: {
    // Sem coordenador escolhido, quem cria é o responsável (o envio passa sem a caixa).
    projeto: { id: 123, label: 'UNI DUNI TÊ', fluxo: 'SUPER', responsavel_padrao: true },
    projeto2: { id: 124, label: 'Cataventos', fluxo: 'SUPER' },
    projeto3: { id: 125, label: 'Miudezas', fluxo: 'SUPER' },
    municipio: { id: 456, label: 'Sobral-CE', kind: 'municipio', sem_compra: false },
  },
}));

vi.mock('../../../api/solicitacoes', () => ({ createSolicitacoesEmLote: createSolicitacoesEmLoteMock }));
vi.mock('../../../api/availability', () => ({
  getMe: vi.fn().mockResolvedValue({ id: 1, name: 'Ana', username: 'ana', is_superuser: false }),
  checkAvailabilityMany: vi.fn().mockResolvedValue({ ok: true, results: [] }),
}));
vi.mock('../../../api/lookup', () => ({
  lookupMunicipiosWithFilters: lookupMunicipiosWithFiltersMock,
  lookupProjetos: lookupProjetosMock,
  lookupTiposEvento: vi.fn().mockResolvedValue([]),
  lookupUsuarios: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../../components/DateTimeRange', () => ({
  default: ({ onChange }: { onChange?: (v: unknown) => void }) => (
    <button type="button" onClick={() => onChange?.({ date: '2026-12-10', start: '09:00', end: '11:00' })}>
      escolher horário
    </button>
  ),
}));
vi.mock('../../../components/FormadoresPicker', () => ({
  default: ({ onChange }: { onChange?: (v: unknown) => void }) => (
    <button type="button" onClick={() => onChange?.([{ id: 99, label: 'Formador', avaliavel: false }])}>
      escolher formador
    </button>
  ),
}));
vi.mock('../../../components/CoordenadoresPicker', () => ({ default: () => null }));

const PH_PROJETO = 'Busque ou selecione um projeto';
const PH_PROJETO_2 = 'Opcional: o 2º projeto do combo';
const PH_PROJETO_3 = 'Opcional: o 3º projeto do combo';
const PH_TIPO = 'Busque ou selecione um tipo de evento';
const PH_MUNICIPIO = 'Busque ou selecione um município';

function MockComboBox({
  placeholder = '',
  lookupFunction,
  onChange,
  value,
  disabled = false,
  id,
}: {
  placeholder?: string;
  lookupFunction: (query: string) => Promise<unknown[]>;
  onChange?: (item: unknown) => void;
  value?: { label?: string } | null;
  disabled?: boolean;
  id?: string;
}) {
  useEffect(() => {
    void lookupFunction('');
  }, [lookupFunction]);
  // Lido no clique: o teste troca a escolha entre um clique e outro.
  const item = (): unknown =>
    ({
      [PH_PROJETO]: escolha.projeto,
      [PH_PROJETO_2]: escolha.projeto2,
      [PH_PROJETO_3]: escolha.projeto3,
      [PH_TIPO]: { id: 789, label: 'Reunião' },
    })[placeholder] ?? escolha.municipio;
  return (
    <>
      <button type="button" id={id} disabled={disabled} onClick={() => onChange?.(item())}>
        {placeholder}
      </button>
      <button type="button" onClick={() => onChange?.(null)}>{`limpar: ${placeholder}`}</button>
      <output>{`valor: ${placeholder}: ${value?.label ?? ''}`}</output>
    </>
  );
}
vi.mock('../../../components/ComboBox', () => ({ default: MockComboBox }));

import { buildSolicitacaoPayload } from '../NewSolicitacaoWizard';
import NewSolicitacaoWizard from '../NewSolicitacaoWizard';

const valorDe = (placeholder: string, dentro: HTMLElement = document.body): string =>
  within(dentro)
    .getByText((_, el) => el?.tagName === 'OUTPUT' && (el.textContent ?? '').startsWith(`valor: ${placeholder}:`))
    .textContent.slice(`valor: ${placeholder}: `.length);

/** Abre a página e escolhe os três projetos (UNI DUNI TÊ, Cataventos e Miudezas). */
async function escolherOsTres(): Promise<void> {
  renderNoRoteador(<NewSolicitacaoWizard />);
  fireEvent.click(await waitFor(() => botaoDoTexto(PH_PROJETO)));
  fireEvent.click(await waitFor(() => botaoDoTexto(PH_PROJETO_2)));
  fireEvent.click(await waitFor(() => botaoDoTexto(PH_PROJETO_3)));
  await waitFor(() => expect(valorDe(PH_PROJETO_3)).toBe('Miudezas'));
}

describe('NewSolicitacaoWizard — evento de três projetos', { timeout: 20000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    lookupProjetosMock.mockResolvedValue([]);
    lookupMunicipiosWithFiltersMock.mockResolvedValue([]);
    escolha.projeto = { id: 123, label: 'UNI DUNI TÊ', fluxo: 'SUPER', responsavel_padrao: true };
    escolha.projeto2 = { id: 124, label: 'Cataventos', fluxo: 'SUPER' };
    escolha.projeto3 = { id: 125, label: 'Miudezas', fluxo: 'SUPER' };
    escolha.municipio = { id: 456, label: 'Sobral-CE', kind: 'municipio', sem_compra: false };
  });

  test('o 3º só aparece depois do 2º e lista o grupo do 1º sem os dois escolhidos', async () => {
    renderNoRoteador(<NewSolicitacaoWizard />);
    fireEvent.click(await waitFor(() => botaoDoTexto(PH_PROJETO)));
    await waitFor(() => botaoDoTexto(PH_PROJETO_2));
    expect(screen.queryByText(PH_PROJETO_3)).not.toBeInTheDocument();

    fireEvent.click(botaoDoTexto(PH_PROJETO_2));
    await waitFor(() => botaoDoTexto(PH_PROJETO_3));
    await waitFor(() =>
      expect(lookupProjetosMock).toHaveBeenCalledWith('', { com_compra: true, mesmo_grupo_de: '123,124' }),
    );
  });

  test('com o 3º escolhido, a lista do 2º não oferece o 3º', async () => {
    await escolherOsTres();
    await waitFor(() =>
      expect(lookupProjetosMock).toHaveBeenCalledWith('', { com_compra: true, mesmo_grupo_de: '123,125' }),
    );
  });

  test('tirar o 1º sobe o 2º e o 3º; o município fica', async () => {
    await escolherOsTres();
    fireEvent.click(botaoDoTexto(PH_MUNICIPIO));
    await waitFor(() => expect(valorDe(PH_MUNICIPIO)).toBe('Sobral-CE'));

    fireEvent.click(screen.getByText(`limpar: ${PH_PROJETO}`));
    await waitFor(() => expect(valorDe(PH_PROJETO)).toBe('Cataventos'));
    expect(valorDe(PH_PROJETO_2)).toBe('Miudezas');
    expect(valorDe(PH_PROJETO_3)).toBe('');
    expect(valorDe(PH_MUNICIPIO)).toBe('Sobral-CE');
  });

  test('tirar o 2º deixa a vaga vazia e o 3º no lugar', async () => {
    await escolherOsTres();
    lookupProjetosMock.mockClear();

    fireEvent.click(screen.getByText(`limpar: ${PH_PROJETO_2}`));
    await waitFor(() => expect(valorDe(PH_PROJETO_2)).toBe(''));
    expect(valorDe(PH_PROJETO_3)).toBe('Miudezas');
    // A lista do 3º agora só exclui o 1º.
    await waitFor(() =>
      expect(lookupProjetosMock).toHaveBeenCalledWith('', { com_compra: true, mesmo_grupo_de: '123' }),
    );
  });

  test('com o 2º vazio, tirar o 1º sobe o 3º para o 1º', async () => {
    await escolherOsTres();
    fireEvent.click(screen.getByText(`limpar: ${PH_PROJETO_2}`));
    await waitFor(() => expect(valorDe(PH_PROJETO_2)).toBe(''));

    fireEvent.click(screen.getByText(`limpar: ${PH_PROJETO}`));
    await waitFor(() => expect(valorDe(PH_PROJETO)).toBe('Miudezas'));
    expect(valorDe(PH_PROJETO_2)).toBe('');
    expect(screen.queryByText(PH_PROJETO_3)).not.toBeInTheDocument();
  });

  test('tirar o 3º só tira o 3º', async () => {
    await escolherOsTres();
    fireEvent.click(screen.getByText(`limpar: ${PH_PROJETO_3}`));
    await waitFor(() => expect(valorDe(PH_PROJETO_3)).toBe(''));
    expect(valorDe(PH_PROJETO_2)).toBe('Cataventos');
  });

  test('trocar o 1º limpa o 2º e o 3º', async () => {
    await escolherOsTres();
    escolha.projeto = { id: 130, label: 'Outro', fluxo: 'SUPER', responsavel_padrao: true };
    fireEvent.click(botaoDoTexto(PH_PROJETO));
    await waitFor(() => expect(valorDe(PH_PROJETO_2)).toBe(''));
    expect(screen.queryByText(PH_PROJETO_3)).not.toBeInTheDocument();
  });

  test('trocar o 2º mantém o 3º', async () => {
    await escolherOsTres();
    escolha.projeto2 = { id: 126, label: 'Pipoca', fluxo: 'SUPER' };
    fireEvent.click(botaoDoTexto(PH_PROJETO_2));
    await waitFor(() => expect(valorDe(PH_PROJETO_2)).toBe('Pipoca'));
    expect(valorDe(PH_PROJETO_3)).toBe('Miudezas');
  });

  test('a lista de municípios e a reconferência conferem a compra dos três', async () => {
    escolha.projeto = { id: 123, label: 'Projeto X', fluxo: 'NAO_SUPER', responsavel_padrao: true };
    escolha.projeto2 = { id: 124, label: 'Projeto Y', fluxo: 'NAO_SUPER' };
    escolha.projeto3 = { id: 125, label: 'Projeto Z', fluxo: 'NAO_SUPER' };
    renderNoRoteador(<NewSolicitacaoWizard />);
    fireEvent.click(await waitFor(() => botaoDoTexto(PH_PROJETO)));
    fireEvent.click(await waitFor(() => botaoDoTexto(PH_PROJETO_2)));
    fireEvent.click(botaoDoTexto(PH_MUNICIPIO));
    expect(await screen.findByText('Aprovado na hora')).toBeInTheDocument();

    // Sem compra para o 3º no município escolhido: vai para aprovação.
    lookupMunicipiosWithFiltersMock.mockResolvedValue([{ ...escolha.municipio, sem_compra: true }]);
    fireEvent.click(await waitFor(() => botaoDoTexto(PH_PROJETO_3)));
    await waitFor(() =>
      expect(lookupMunicipiosWithFiltersMock).toHaveBeenCalledWith({
        q: '',
        marcar_sem_compra: true,
        projeto_id: 123,
        projeto_2_id: 124,
        projeto_3_id: 125,
        municipio_id: 456,
      }),
    );
    await waitFor(() =>
      expect(lookupMunicipiosWithFiltersMock).toHaveBeenCalledWith({
        q: '',
        marcar_sem_compra: true,
        projeto_id: 123,
        projeto_2_id: 124,
        projeto_3_id: 125,
      }),
    );
    expect(await screen.findByText('Vai para aprovação')).toBeInTheDocument();
    expect(screen.queryByText('Aprovado na hora')).not.toBeInTheDocument();
  });

  test('envia os três, e o erro do servidor em projeto_3 fica no campo do 3º', async () => {
    const motivo = 'Os projetos do evento precisam ser da mesma gerência e do mesmo fluxo.';
    createSolicitacoesEmLoteMock.mockRejectedValueOnce({
      status: 400,
      response: {
        status: 400,
        data: {
          detail: '1 de 1 eventos tem problema. Nada foi criado.',
          code: 'lote_invalido',
          errors: { itens: [{ indice: 0, code: 'VALIDATION_ERROR', detail: motivo, errors: { projeto_3: [motivo] } }] },
        },
      },
    });
    await escolherOsTres();
    fireEvent.click(botaoDoTexto(PH_TIPO));
    fireEvent.click(botaoDoTexto(PH_MUNICIPIO));
    fireEvent.click(botaoDoTexto('escolher horário'));
    fireEvent.click(botaoDoTexto('escolher formador'));
    fireEvent.click(within(grupoDaPergunta(PERGUNTA_ACOMPANHA)).getByLabelText('Não'));
    fireEvent.click(botaoDoTexto('Criar solicitação'));

    await waitFor(() => expect(createSolicitacoesEmLoteMock).toHaveBeenCalled(), { timeout: 5000 });
    expect(createSolicitacoesEmLoteMock.mock.calls[0]![0][0]).toMatchObject({ projeto: 123, projeto_2: 124, projeto_3: 125 });
    const campo = botaoDoTexto(PH_PROJETO_3).closest('.ant-form-item');
    await waitFor(() => expect(campo).toHaveTextContent(motivo), { timeout: 5000 });
    expect(screen.queryByText('Este evento não pode ser criado assim')).not.toBeInTheDocument();
  });

  test('dois eventos com três projetos não repetem id', async () => {
    renderNoRoteador(<NewSolicitacaoWizard />);
    await waitFor(() => cartao(1));
    fireEvent.click(botaoDoTexto(/Adicionar outro evento/));
    for (const n of [1, 2]) {
      fireEvent.click(await waitFor(() => botaoDoTexto(PH_PROJETO, cartao(n))));
      fireEvent.click(await waitFor(() => botaoDoTexto(PH_PROJETO_2, cartao(n))));
      await waitFor(() => botaoDoTexto(PH_PROJETO_3, cartao(n)));
    }
    expect(botaoDoTexto(PH_PROJETO_3, cartao(1)).id).toBe('evento-1_projeto_3');
    const contagem = new Map<string, number>();
    document.querySelectorAll('[id]').forEach((el) => contagem.set(el.id, (contagem.get(el.id) ?? 0) + 1));
    expect([...contagem].filter(([, n]) => n > 1).map(([id]) => id)).toEqual([]);
  });
});

describe('buildSolicitacaoPayload — o 3º projeto', () => {
  const base = {
    municipioId: 1,
    projetoId: 2,
    projeto2Id: 9,
    tipoEventoId: 3,
    inicio: '2026-12-01T12:00:00Z',
    fim: '2026-12-01T15:00:00Z',
    tipo: '',
    encontro: '',
    segmento: '',
    observacoes: '',
    local: '',
    isOnline: false,
    formadorIds: [],
    coordenadorResponsavelId: null,
    coordenadorExtraIds: [],
    coordenadorAcompanha: false,
    avaliar: null,
  };

  test('o payload leva projeto_3 no trio', () => {
    expect(buildSolicitacaoPayload({ ...base, projeto3Id: 10 })).toMatchObject({ projeto: 2, projeto_2: 9, projeto_3: 10 });
  });

  test('evento de dois projetos não manda projeto_3', () => {
    expect(buildSolicitacaoPayload(base)).not.toHaveProperty('projeto_3');
  });

  test('com o 2º vazio, o 3º vai como 2º (as vagas se juntam no envio)', () => {
    const enviado = buildSolicitacaoPayload({ ...base, projeto2Id: null, projeto3Id: 10 });
    expect(enviado).toMatchObject({ projeto: 2, projeto_2: 10 });
    expect(enviado).not.toHaveProperty('projeto_3');
  });
});
