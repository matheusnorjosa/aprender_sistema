/**
 * FC-05 (Matheus, 18/12/2026): a marca "Conta para códigos" na Nova Compra.
 *
 * Kit que não gera chave de inscrição na Formar (ex.: os kits Avaliar da Gestão Escolar) lançado pelo botão
 * inflava o `nr_codigos` do registro: a compra nascia sempre com a marca ligada. A tela agora deixa a pessoa
 * desligar a marca ao criar e ao editar; ao criar ela vem em Sim, e ao editar mostra o valor gravado.
 * Nenhuma regra por nome de projeto ou produto: a marca é uma escolha da pessoa.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { MemoryRouter } from 'react-router';

import { ComAcesso } from '../../../test/comAcesso';
import { createCompra, updateCompra } from '../../../api/datModule';

const { contaSim, contaNao } = vi.hoisted(() => ({
  contaSim: {
    id: 1, projeto: 10, projeto_nome: 'NOVO LENDO 1', projeto_geral_nome: 'NOVO LENDO',
    produto: 100, produto_nome: 'Livro do Aluno', codigo_produto: 'LA1', descricao_produto: '',
    municipio: 20, municipio_nome: 'Fortaleza', municipio_uf: 'CE',
    quantidade: 100, quantidade_utilizada: 0, valor_unitario: '5.00', data_compra: '2026-03-01',
    ano_uso: 2026, tipo_compra: 'primeira', tipo: 'Aluno', conta_para_codigos: true,
    status_uso: 'disponivel', ativo: true, observacoes: '',
  },
  contaNao: {
    id: 2, projeto: 11, projeto_nome: 'AVALIAR 2', projeto_geral_nome: 'GESTÃO ESCOLAR',
    produto: 101, produto_nome: 'Kit de Avaliação', codigo_produto: 'KA1', descricao_produto: '',
    municipio: 21, municipio_nome: 'Crato', municipio_uf: 'CE',
    quantidade: 50, quantidade_utilizada: 0, valor_unitario: '0.00', data_compra: '2026-03-02',
    ano_uso: 2026, tipo_compra: 'primeira', tipo: 'Aluno', conta_para_codigos: false,
    status_uso: 'disponivel', ativo: true, observacoes: '',
  },
}));

vi.mock('../../../api/datModule', () => ({
  listCompras: vi.fn().mockResolvedValue({ results: [contaSim, contaNao], count: 2, next: null, previous: null }),
  createCompra: vi.fn().mockResolvedValue({}),
  updateCompra: vi.fn().mockResolvedValue({}),
  deleteCompra: vi.fn(),
  getMunicipiosOptions: vi.fn().mockResolvedValue([{ id: 20, nome: 'Fortaleza', uf: 'CE' }]),
  getProjetosOptions: vi.fn().mockResolvedValue([{ id: 10, nome: 'NOVO LENDO 1' }]),
  getProdutosOptions: vi.fn().mockResolvedValue([]),
  getSugestaoTipoCompra: vi.fn().mockResolvedValue({ tipo_compra: 'primeira' }),
}));

import ComprasPage from '../ComprasPage';

// Tela pesada (AntD + filtros + tabela + modal): mesmo teto dos outros testes da página.
vi.setConfig({ testTimeout: 180_000 });

const DAT = ['view_compras_stats', 'access_controle_section', 'run_daily_operations', 'execute_restricted_operations'];
const ROTULO = 'Conta para códigos';

function renderPagina(): ReturnType<typeof render> {
  return render(
    <MemoryRouter>
      <ComAcesso policies={DAT}>
        <ComprasPage />
      </ComAcesso>
    </MemoryRouter>,
  );
}

async function abrirNovaCompra(): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole('button', { name: /Nova Compra/ }, { timeout: 15000 }));
  return screen.findByRole('dialog');
}

async function abrirEdicao(nome: string): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole('button', { name: `Editar: ${nome}` }, { timeout: 15000 }));
  return screen.findByRole('dialog');
}

async function escolher(dialogo: HTMLElement, rotulo: string, opcao: string): Promise<void> {
  fireEvent.mouseDown(within(dialogo).getByRole('combobox', { name: rotulo }));
  fireEvent.click(await screen.findByTitle(opcao));
}

// Data da compra: obrigatória ao criar. Digita 10/03/2026 no DatePicker (DD/MM/YYYY) e confirma com Enter.
function digitarData(dialogo: HTMLElement, rotulo: string): void {
  const campo = within(dialogo).getByLabelText(rotulo);
  fireEvent.mouseDown(campo);
  fireEvent.change(campo, { target: { value: '10/03/2026' } });
  fireEvent.keyDown(campo, { key: 'Enter', code: 'Enter', keyCode: 13 });
}

// Preenche os campos obrigatórios da Nova Compra e salva; `antesDeSalvar` mexe na marca.
async function lancarCompra(dialogo: HTMLElement, antesDeSalvar?: () => void): Promise<void> {
  await waitFor(() => expect(within(dialogo).getByRole('combobox', { name: 'Projeto' })).toBeInTheDocument());
  await escolher(dialogo, 'Projeto', 'NOVO LENDO 1');
  fireEvent.change(within(dialogo).getByLabelText('Descrição'), { target: { value: 'Kit de avaliação' } });
  await escolher(dialogo, 'Kit de', 'Aluno');
  await escolher(dialogo, 'Município', 'Fortaleza - CE');
  fireEvent.change(within(dialogo).getByRole('spinbutton', { name: 'Quantidade' }), { target: { value: '20' } });
  await escolher(dialogo, 'Ano de Uso', String(new Date().getFullYear()));
  digitarData(dialogo, 'Data Compra');
  await escolher(dialogo, 'Tipo de Compra', 'Primeira compra');
  antesDeSalvar?.();
  fireEvent.click(within(dialogo).getByRole('button', { name: 'Salvar' }));
  await waitFor(() => expect(createCompra).toHaveBeenCalledTimes(1));
}

function ultimoPatch(): Record<string, unknown> {
  const chamadas = vi.mocked(updateCompra).mock.calls;
  return chamadas[chamadas.length - 1][1];
}

beforeEach(() => vi.clearAllMocks());

describe('Nova Compra: Conta para códigos', () => {
  test('o campo nasce em Sim, com rótulo e ajuda', async () => {
    renderPagina();
    const dialogo = await abrirNovaCompra();

    const marca = within(dialogo).getByLabelText(ROTULO);
    expect(marca).toBeChecked();
    // A ajuda é lida junto com o campo (aria-describedby), não só vista.
    expect(marca).toHaveAccessibleDescription(/Marque Não para kits que não geram chave de inscrição/);
  });

  test('sem mexer, o criar manda conta_para_codigos: true', async () => {
    renderPagina();
    const dialogo = await abrirNovaCompra();
    await lancarCompra(dialogo);

    expect(vi.mocked(createCompra).mock.calls[0][0]).toMatchObject({ conta_para_codigos: true, quantidade: 20 });
  });

  test('marcar Não manda conta_para_codigos: false', async () => {
    renderPagina();
    const dialogo = await abrirNovaCompra();
    await lancarCompra(dialogo, () => fireEvent.click(within(dialogo).getByLabelText(ROTULO)));

    expect(vi.mocked(createCompra).mock.calls[0][0]).toMatchObject({ conta_para_codigos: false });
  });

  test('depois de uma compra com Não, a próxima Nova Compra volta a Sim', async () => {
    renderPagina();
    let dialogo = await abrirNovaCompra();
    fireEvent.click(within(dialogo).getByLabelText(ROTULO));
    expect(within(dialogo).getByLabelText(ROTULO)).not.toBeChecked();
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Cancelar' }));

    dialogo = await abrirNovaCompra();
    expect(within(dialogo).getByLabelText(ROTULO)).toBeChecked();
  });
});

describe('Editar Compra: Conta para códigos', () => {
  test('a compra gravada com Sim abre em Sim e o PATCH leva true', async () => {
    renderPagina();
    const dialogo = await abrirEdicao('Livro do Aluno · Fortaleza - CE');
    expect(within(dialogo).getByLabelText(ROTULO)).toBeChecked();

    fireEvent.click(within(dialogo).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(updateCompra).toHaveBeenCalledTimes(1));
    expect(ultimoPatch().conta_para_codigos).toBe(true);
  });

  test('a compra gravada com Não abre em Não e o PATCH leva false', async () => {
    renderPagina();
    const dialogo = await abrirEdicao('Kit de Avaliação · Crato - CE');
    expect(within(dialogo).getByLabelText(ROTULO)).not.toBeChecked();

    fireEvent.click(within(dialogo).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(updateCompra).toHaveBeenCalledTimes(1));
    expect(ultimoPatch().conta_para_codigos).toBe(false);
  });

  test('virar a marca na edição manda o valor novo', async () => {
    renderPagina();
    const dialogo = await abrirEdicao('Livro do Aluno · Fortaleza - CE');
    fireEvent.click(within(dialogo).getByLabelText(ROTULO));

    fireEvent.click(within(dialogo).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(updateCompra).toHaveBeenCalledTimes(1));
    expect(ultimoPatch().conta_para_codigos).toBe(false);
  });
});

describe('Lista de Compras: Conta para códigos', () => {
  test('a tabela não ganha coluna', async () => {
    renderPagina();
    await screen.findByRole('button', { name: 'Editar: Livro do Aluno · Fortaleza - CE' }, { timeout: 15000 });
    expect(screen.queryByRole('columnheader', { name: ROTULO })).not.toBeInTheDocument();
  });
});
