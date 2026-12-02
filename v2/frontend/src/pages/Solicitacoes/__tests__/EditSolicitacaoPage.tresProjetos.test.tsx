/**
 * EditSolicitacaoPage — evento de até três projetos (VIR-17 E; regra de subir e limpar do mapa de 01/12/2026).
 *
 * Cada campo mostra um projeto. Tirar o 1º sobe os de trás; tirar o 2º deixa a vaga vazia e o 3º no lugar
 * (as vagas se juntam no envio); trocar o 1º limpa o 2º e o 3º. A API é explícita: com um trio gravado,
 * a tela manda as três vagas (a vaga que esvaziou vai como null).
 * Pôr ou tirar o 3º numa SUPER aprovada volta para aprovação, e a marca "sem compra" conta os três;
 * trocar a ordem não muda nada (o servidor compara o conjunto).
 */
import { useEffect } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const { getSolicitacaoMock, updateSolicitacaoMock, lookupProjetosMock, lookupMunicipiosWithFiltersMock, escolha } =
  vi.hoisted(() => ({
    getSolicitacaoMock: vi.fn(),
    updateSolicitacaoMock: vi.fn(),
    lookupProjetosMock: vi.fn(),
    lookupMunicipiosWithFiltersMock: vi.fn(),
    escolha: {
      projeto: { id: 130, label: 'Outro', fluxo: 'SUPER' },
      projeto3: { id: 123, label: 'UNI DUNI TÊ', fluxo: 'SUPER' },
    },
  }));

const PH_PROJETO = 'Busque ou selecione um projeto';
const PH_PROJETO_2 = 'Opcional: o 2º projeto do combo';
const PH_PROJETO_3 = 'Opcional: o 3º projeto do combo';

vi.mock('../../../api/solicitacoes', () => ({
  getSolicitacao: getSolicitacaoMock,
  updateSolicitacao: updateSolicitacaoMock,
}));
vi.mock('../../../api/lookup', () => ({
  lookupMunicipiosWithFilters: lookupMunicipiosWithFiltersMock,
  lookupProjetos: lookupProjetosMock,
  lookupTiposEvento: vi.fn().mockResolvedValue([]),
}));
function MockComboBox({
  placeholder = '',
  lookupFunction,
  onChange,
  value,
}: {
  placeholder?: string;
  lookupFunction?: (q: string) => Promise<unknown[]>;
  onChange?: (item: unknown) => void;
  value?: { label?: string } | null;
}) {
  useEffect(() => {
    void lookupFunction?.('');
  }, [lookupFunction]);
  const escolhido = { [PH_PROJETO]: escolha.projeto, [PH_PROJETO_3]: escolha.projeto3 }[placeholder];
  if (placeholder !== PH_PROJETO && placeholder !== PH_PROJETO_2 && placeholder !== PH_PROJETO_3) return null;
  return (
    <>
      <button type="button" onClick={() => onChange?.(escolhido ?? null)}>
        {placeholder}
      </button>
      <button type="button" onClick={() => onChange?.(null)}>{`limpar: ${placeholder}`}</button>
      <output>{`valor: ${placeholder}: ${value?.label ?? ''}`}</output>
    </>
  );
}
vi.mock('../../../components/ComboBox', () => ({ default: MockComboBox }));
vi.mock('../../../components/DateTimeRange', () => ({ default: () => null }));
vi.mock('../../../components/FormadoresPicker', () => ({ default: () => null }));

import message from 'antd/es/message';
import { ComAcesso } from '../../../test/comAcesso';
import { AVISO_SEM_COMPRA } from '../evento';
import EditSolicitacaoPage from '../EditSolicitacaoPage';

const TRIO = {
  id: 42,
  usuario: 1,
  municipio: 5,
  municipio_nome: 'Sobral',
  projeto: 123,
  projeto_2: 124,
  projeto_3: 125,
  projeto_nome: 'UNI DUNI TÊ / CATAVENTOS / MIUDEZAS',
  projetos: [
    { id: 123, nome: 'UNI DUNI TÊ' },
    { id: 124, nome: 'Cataventos' },
    { id: 125, nome: 'Miudezas' },
  ],
  tipo_evento: 2,
  tipo_evento_nome: 'Formação',
  inicio: '2026-12-10T12:00:00Z',
  fim: '2026-12-10T15:00:00Z',
  status: 'aprovado',
  fluxo: 'SUPER',
  gcal_status: 'NONE',
  participations: [
    { role: 'FORMADOR', usuario: { id: 7, username: 'formador1', first_name: 'Ana', last_name: 'Lima', email: '' } },
  ],
};

const AVISO_VOLTA = 'Esta mudança volta o evento para aprovação.';

const valorDe = (placeholder: string): string =>
  screen
    .getByText((_, el) => el?.tagName === 'OUTPUT' && (el.textContent ?? '').startsWith(`valor: ${placeholder}:`))
    .textContent.slice(`valor: ${placeholder}: `.length);

async function abrir(): Promise<ReturnType<typeof userEvent.setup>> {
  const user = userEvent.setup();
  render(
    <ComAcesso policies={[]}>
      <MemoryRouter initialEntries={['/solicitacoes/42/editar']}>
        <Routes>
          <Route path="/solicitacoes/:id/editar" element={<EditSolicitacaoPage />} />
        </Routes>
      </MemoryRouter>
    </ComAcesso>,
  );
  await screen.findByText('Editar Solicitação #42');
  return user;
}

const salvar = async (user: ReturnType<typeof userEvent.setup>): Promise<Record<string, unknown>> => {
  await user.click(screen.getByRole('button', { name: /salvar alterações/i }));
  await waitFor(() => expect(updateSolicitacaoMock).toHaveBeenCalled());
  return updateSolicitacaoMock.mock.calls[0]![1] as Record<string, unknown>;
};

describe('EditSolicitacaoPage — evento de três projetos', { timeout: 20000 }, () => {
  beforeEach(() => {
    escolha.projeto = { id: 130, label: 'Outro', fluxo: 'SUPER' };
    escolha.projeto3 = { id: 123, label: 'UNI DUNI TÊ', fluxo: 'SUPER' };
    getSolicitacaoMock.mockReset().mockResolvedValue(TRIO);
    updateSolicitacaoMock.mockReset().mockResolvedValue(TRIO);
    lookupProjetosMock.mockReset().mockResolvedValue([]);
    lookupMunicipiosWithFiltersMock.mockReset().mockResolvedValue([]);
    vi.spyOn(message, 'success').mockImplementation(vi.fn());
    vi.spyOn(message, 'warning').mockImplementation(vi.fn());
    vi.spyOn(message, 'error').mockImplementation(vi.fn());
  });

  test('na carga do trio, cada campo mostra um projeto', async () => {
    await abrir();
    expect(valorDe(PH_PROJETO)).toBe('UNI DUNI TÊ');
    expect(valorDe(PH_PROJETO_2)).toBe('Cataventos');
    expect(valorDe(PH_PROJETO_3)).toBe('Miudezas');
  });

  test('as listas: o 2º sem o 3º, o 3º sem o 1º e o 2º, e os municípios com os três', async () => {
    await abrir();
    await waitFor(() =>
      expect(lookupProjetosMock).toHaveBeenCalledWith('', { com_compra: true, mesmo_grupo_de: '123,125' }),
    );
    expect(lookupProjetosMock).toHaveBeenCalledWith('', { com_compra: true, mesmo_grupo_de: '123,124' });
    expect(lookupMunicipiosWithFiltersMock).toHaveBeenCalledWith(
      expect.objectContaining({ projeto_id: 123, projeto_2_id: 124, projeto_3_id: 125 }),
    );
  });

  test('salvar sem mexer manda os três e não avisa volta para aprovação', async () => {
    const user = await abrir();
    expect(screen.queryByText(AVISO_VOLTA)).not.toBeInTheDocument();
    expect(await salvar(user)).toMatchObject({ projeto: 123, projeto_2: 124, projeto_3: 125 });
  });

  test('tirar o 2º deixa o 3º no lugar, junta as vagas no envio e avisa', async () => {
    const user = await abrir();
    await user.click(screen.getByText(`limpar: ${PH_PROJETO_2}`));
    await waitFor(() => expect(valorDe(PH_PROJETO_2)).toBe(''));
    expect(valorDe(PH_PROJETO_3)).toBe('Miudezas');
    expect(await screen.findByText(AVISO_VOLTA)).toBeInTheDocument();
    expect(await salvar(user)).toMatchObject({ projeto: 123, projeto_2: 125, projeto_3: null });
  });

  test('tirar o 1º sobe o 2º e o 3º', async () => {
    const user = await abrir();
    await user.click(screen.getByText(`limpar: ${PH_PROJETO}`));
    await waitFor(() => expect(valorDe(PH_PROJETO)).toBe('Cataventos'));
    expect(valorDe(PH_PROJETO_2)).toBe('Miudezas');
    expect(valorDe(PH_PROJETO_3)).toBe('');
    expect(await salvar(user)).toMatchObject({ projeto: 124, projeto_2: 125, projeto_3: null });
  });

  test('tirar só o 3º manda null e avisa que volta para aprovação', async () => {
    const user = await abrir();
    await user.click(screen.getByText(`limpar: ${PH_PROJETO_3}`));
    expect(await screen.findByText(AVISO_VOLTA)).toBeInTheDocument();
    expect(await salvar(user)).toMatchObject({ projeto: 123, projeto_2: 124, projeto_3: null });
  });

  test('trocar a ordem não avisa volta para aprovação', async () => {
    const user = await abrir();
    // Tirar o 1º sobe os outros; depois o antigo 1º entra como 3º.
    await user.click(screen.getByText(`limpar: ${PH_PROJETO}`));
    await waitFor(() => expect(valorDe(PH_PROJETO)).toBe('Cataventos'));
    await user.click(screen.getByText(PH_PROJETO_3));
    await waitFor(() => expect(valorDe(PH_PROJETO_3)).toBe('UNI DUNI TÊ'));
    expect(screen.queryByText(AVISO_VOLTA)).not.toBeInTheDocument();
  });

  test('trocar o 1º limpa o 2º e o 3º', async () => {
    const user = await abrir();
    await user.click(screen.getByText(PH_PROJETO));
    await waitFor(() => expect(valorDe(PH_PROJETO_2)).toBe(''));
    expect(screen.queryByText(PH_PROJETO_3)).not.toBeInTheDocument();
    expect(valorDe(PH_PROJETO)).toBe('Outro');
  });

  test('pôr um 3º sem compra no município mostra a marca "sem compra"', async () => {
    getSolicitacaoMock.mockResolvedValue({
      ...TRIO,
      projeto_3: null,
      projetos: TRIO.projetos.slice(0, 2),
    });
    escolha.projeto3 = { id: 125, label: 'Miudezas', fluxo: 'SUPER' };
    lookupMunicipiosWithFiltersMock.mockResolvedValue([{ id: 5, label: 'Sobral', kind: 'municipio', sem_compra: true }]);
    const user = await abrir();
    await user.click(screen.getByText(PH_PROJETO_3));
    await waitFor(() =>
      expect(lookupMunicipiosWithFiltersMock).toHaveBeenCalledWith(
        expect.objectContaining({ projeto_id: 123, projeto_2_id: 124, projeto_3_id: 125, municipio_id: 5 }),
      ),
    );
    expect(await screen.findByText(AVISO_SEM_COMPRA)).toBeInTheDocument();
  });

  test('evento de dois projetos não manda projeto_3', async () => {
    getSolicitacaoMock.mockResolvedValue({ ...TRIO, projeto_3: null, projetos: TRIO.projetos.slice(0, 2) });
    const user = await abrir();
    expect(valorDe(PH_PROJETO_3)).toBe('');
    const enviado = await salvar(user);
    expect(enviado).toMatchObject({ projeto: 123, projeto_2: 124 });
    expect(enviado).not.toHaveProperty('projeto_3');
  });

  test('o projeto que sobe para 1º leva a pergunta de avaliar da gerência', async () => {
    // A gerência não pergunta: subir o 2º não pode fazer a pergunta aparecer nem travar o Salvar.
    getSolicitacaoMock.mockResolvedValue({ ...TRIO, projeto_pergunta_avaliar_formador: false, avaliaveis_ids: [7] });
    const user = await abrir();
    await user.click(screen.getByText(`limpar: ${PH_PROJETO}`));
    await waitFor(() => expect(valorDe(PH_PROJETO)).toBe('Cataventos'));
    expect(screen.queryByText('Você pretende avaliar o formador nesse evento?')).not.toBeInTheDocument();
    expect(await salvar(user)).not.toHaveProperty('pretende_avaliar_formador');
  });
});
