/**
 * NewSolicitacaoWizard — evento de dois projetos (combo, #2036; decisões do dono de 07 e 08/11/2026).
 *
 * Desde 14/12/2026 o combo é uma opção do próprio campo Projeto ("A + B"), que o servidor monta
 * (`para_criacao`); não há campo "Combo". Escolher a opção grava os dois projetos, sem principal; escolher um
 * projeto sozinho limpa o 2º. Trocar entre um combo e um projeto dele mantém o município (a mesma gerência). A
 * compra precisa cobrir os dois. O erro do par vem na chave `projeto_2` e aparece no campo Projeto.
 */
import { useEffect } from 'react';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { renderNoRoteador } from '../../../test/comRoteador';
import { botaoDoTexto } from './localizadores';

const { lookupMunicipiosWithFiltersMock, lookupProjetosMock, escolha } = vi.hoisted(() => {
  // O que o clique em cada campo escolhe (cada teste troca).
  const escolha: { projeto: unknown; municipio: object } = {
    projeto: null,
    municipio: { id: 456, label: 'Sobral-CE', kind: 'municipio', sem_compra: false },
  };
  return { lookupMunicipiosWithFiltersMock: vi.fn(), lookupProjetosMock: vi.fn(), escolha };
});

vi.mock('../../../api/solicitacoes', () => ({ createSolicitacoesEmLote: vi.fn() }));
vi.mock('../../../api/availability', () => ({ getMe: vi.fn().mockResolvedValue({ is_superuser: false }) }));
vi.mock('../../../api/lookup', () => ({
  lookupMunicipiosWithFilters: lookupMunicipiosWithFiltersMock,
  lookupProjetos: lookupProjetosMock,
  lookupTiposEvento: vi.fn().mockResolvedValue([]),
  lookupUsuarios: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../../components/DateTimeRange', () => ({ default: () => null }));
vi.mock('../../../components/FormadoresPicker', () => ({ default: () => null }));
vi.mock('../../../components/CoordenadoresPicker', () => ({ default: () => null }));

const PH_PROJETO = 'Busque ou selecione um projeto';
const PH_MUNICIPIO = 'Busque ou selecione um município';

function MockComboBox({
  placeholder = '',
  lookupFunction,
  onChange,
  value,
  disabled = false,
}: {
  placeholder?: string;
  lookupFunction: (query: string) => Promise<unknown[]>;
  onChange?: (item: unknown) => void;
  value?: { label?: string } | null;
  disabled?: boolean;
}) {
  useEffect(() => {
    void lookupFunction('');
  }, [lookupFunction]);
  // Lido no clique: o teste troca a escolha entre um clique e outro.
  const item = (): unknown => (placeholder === PH_PROJETO ? escolha.projeto : escolha.municipio);
  return (
    <>
      <button type="button" disabled={disabled} onClick={() => onChange?.(item())}>
        {placeholder}
      </button>
      <button type="button" onClick={() => onChange?.(null)}>{`limpar: ${placeholder}`}</button>
      <output>{`valor: ${placeholder}: ${value?.label ?? ''}`}</output>
    </>
  );
}
vi.mock('../../../components/ComboBox', () => ({ default: MockComboBox }));

import { ORDEM_DO_CARTAO, separarErrosDoServidor } from '../evento';
import { buildSolicitacaoPayload } from '../NewSolicitacaoWizard';
import NewSolicitacaoWizard from '../NewSolicitacaoWizard';

const UDT = { id: 123, label: 'UNI DUNI TÊ', fluxo: 'SUPER' };
const CATAVENTOS = { id: 124, label: 'Cataventos', fluxo: 'SUPER' };
// Como o servidor devolve a opção do combo.
const COMBO = { id: '123+124', label: 'UNI DUNI TÊ + Cataventos', kind: 'combo', projetos: [UDT, CATAVENTOS] };
const AVISO = 'Sem compra neste município para este projeto. O evento vai para aprovação.';

const valorDe = (placeholder: string): string =>
  screen.getByText((_, el) => el?.tagName === 'OUTPUT' && (el.textContent ?? '').startsWith(`valor: ${placeholder}:`))
    .textContent.slice(`valor: ${placeholder}: `.length);

async function escolherProjeto(item: unknown): Promise<void> {
  escolha.projeto = item;
  fireEvent.click(await waitFor(() => botaoDoTexto(PH_PROJETO)));
}

/** A tela com o projeto (ou combo) e o município escolhidos. */
async function comProjetoEMunicipio(item: unknown): Promise<void> {
  renderNoRoteador(<NewSolicitacaoWizard />);
  await escolherProjeto(item);
  fireEvent.click(await waitFor(() => botaoDoTexto(PH_MUNICIPIO)));
  expect(valorDe(PH_MUNICIPIO)).toBe('Sobral-CE');
}

describe('NewSolicitacaoWizard — evento de dois projetos', { timeout: 20000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    lookupProjetosMock.mockImplementation(async (_q: string, params?: { mesmo_grupo_de?: number }) =>
      params?.mesmo_grupo_de ? [CATAVENTOS] : [],
    );
    lookupMunicipiosWithFiltersMock.mockResolvedValue([]);
    escolha.projeto = UDT;
  });

  test('o campo Projeto pede as opções de criação ao servidor, e não há campo Combo', async () => {
    renderNoRoteador(<NewSolicitacaoWizard />);
    await waitFor(() =>
      expect(lookupProjetosMock).toHaveBeenLastCalledWith('', { com_compra: true, para_criacao: true }),
    );
    await escolherProjeto(UDT);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText('Combo')).not.toBeInTheDocument();
    expect(screen.queryByText('Opcional: o outro projeto do combo')).not.toBeInTheDocument();
  });

  test('a opção "A + B" grava os dois: o município confere a compra dos dois', async () => {
    renderNoRoteador(<NewSolicitacaoWizard />);
    await escolherProjeto(COMBO);
    await waitFor(() =>
      expect(lookupMunicipiosWithFiltersMock).toHaveBeenCalledWith({
        q: '',
        marcar_sem_compra: true,
        projeto_id: 123,
        projeto_2_id: 124,
      }),
    );
    expect(valorDe(PH_PROJETO)).toBe('UNI DUNI TÊ + Cataventos');
  });

  test('do combo para um projeto dele: o outro sai e o município fica', async () => {
    await comProjetoEMunicipio(COMBO);
    const antes = lookupMunicipiosWithFiltersMock.mock.calls.length;

    await escolherProjeto(CATAVENTOS);

    await waitFor(() =>
      expect(lookupMunicipiosWithFiltersMock).toHaveBeenCalledWith({
        q: '',
        marcar_sem_compra: true,
        projeto_id: 124,
        municipio_id: 456,
      }),
    );
    const depois = lookupMunicipiosWithFiltersMock.mock.calls.slice(antes);
    expect(depois.filter(([params]) => 'projeto_2_id' in (params as object))).toEqual([]);
    expect(valorDe(PH_PROJETO)).toBe('Cataventos');
    expect(valorDe(PH_MUNICIPIO)).toBe('Sobral-CE');
  });

  test('do projeto sozinho para o combo: o município fica, é reconferido com os dois e o aviso aparece', async () => {
    await comProjetoEMunicipio(UDT);
    // A reconferência do município escolhido, agora com os dois projetos: sem compra para o 2º.
    lookupMunicipiosWithFiltersMock.mockResolvedValue([{ ...escolha.municipio, sem_compra: true }]);

    await escolherProjeto(COMBO);

    await waitFor(() =>
      expect(lookupMunicipiosWithFiltersMock).toHaveBeenCalledWith({
        q: '',
        marcar_sem_compra: true,
        projeto_id: 123,
        projeto_2_id: 124,
        municipio_id: 456,
      }),
    );
    expect(await screen.findByText(AVISO)).toBeInTheDocument();
    expect(valorDe(PH_MUNICIPIO)).toBe('Sobral-CE');
  });

  test('trocar o combo por um projeto de fora dele limpa o município', async () => {
    await comProjetoEMunicipio(COMBO);
    await escolherProjeto({ id: 125, label: 'Miudezas', fluxo: 'SUPER' });
    await waitFor(() => expect(valorDe(PH_MUNICIPIO)).toBe(''));
  });

  test('tirar o combo tira os dois projetos', async () => {
    renderNoRoteador(<NewSolicitacaoWizard />);
    await escolherProjeto(COMBO);

    fireEvent.click(screen.getByText(`limpar: ${PH_PROJETO}`));

    await waitFor(() => expect(valorDe(PH_PROJETO)).toBe(''));
    expect(botaoDoTexto('Selecione um projeto para carregar os municípios')).toBeDisabled();
  });
});

test('o erro do servidor na chave projeto_2 vai ao campo Projeto', () => {
  const erros = { projeto_2: ['Esses projetos não formam um combo.'] };
  const { campos, topo } = separarErrosDoServidor(erros, (campo) => ORDEM_DO_CARTAO.includes(campo));
  expect(campos).toEqual({ projeto: ['Esses projetos não formam um combo.'] });
  expect(topo).toEqual([]);
});

describe('buildSolicitacaoPayload — o 2º projeto', () => {
  const base = {
    municipioId: 1,
    projetoId: 2,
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

  test('o payload leva projeto_2 no combo', () => {
    expect(buildSolicitacaoPayload({ ...base, projeto2Id: 9 })).toMatchObject({ projeto: 2, projeto_2: 9 });
  });

  test('evento de um projeto não manda projeto_2', () => {
    expect(buildSolicitacaoPayload(base)).not.toHaveProperty('projeto_2');
  });
});
