/**
 * Nova Compra (decisões de Matheus, 18/12/2026):
 * - sem o campo "Valor Unitário (R$)" (o modelo e a API ficam como estão);
 * - "Data Compra" obrigatória ao criar; na edição, só se a compra já tem data (a compra antiga continua editável);
 * - o "Tipo de Compra" vem sugerido pelo sistema quando município, projeto, ano de uso e data estão
 *   preenchidos (só ao criar) e a pessoa ainda não mexeu no campo; ela pode trocar.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { MemoryRouter } from 'react-router';

import { ComAcesso } from '../../../test/comAcesso';
import { createCompra, getSugestaoTipoCompra, updateCompra } from '../../../api/datModule';

const { comData, semData } = vi.hoisted(() => ({
  comData: {
    id: 1, projeto: 10, projeto_nome: 'NOVO LENDO 1', projeto_geral_nome: 'NOVO LENDO',
    produto: 100, produto_nome: 'Livro do Aluno', codigo_produto: 'LA1', descricao_produto: '',
    municipio: 20, municipio_nome: 'Fortaleza', municipio_uf: 'CE',
    quantidade: 100, quantidade_utilizada: 0, valor_unitario: '5.00', data_compra: '2026-03-01',
    ano_uso: 2026, tipo_compra: 'primeira', tipo: 'Aluno', conta_para_codigos: true,
    status_uso: 'disponivel', ativo: true, observacoes: '',
  },
  // Carga antiga: sem data.
  semData: {
    id: 2, projeto: 11, projeto_nome: 'ACERTA 2', projeto_geral_nome: 'ACERTA',
    produto: null, produto_nome: null, codigo_produto: null, descricao_produto: 'Kit importado',
    municipio: 21, municipio_nome: 'Crato', municipio_uf: 'CE',
    quantidade: 50, quantidade_utilizada: 0, valor_unitario: '0.00', data_compra: null,
    ano_uso: 2026, tipo_compra: 'primeira', tipo: 'Aluno', conta_para_codigos: true,
    status_uso: 'disponivel', ativo: true, observacoes: '',
  },
}));

vi.mock('../../../api/datModule', () => ({
  listCompras: vi.fn().mockResolvedValue({ results: [comData, semData], count: 2, next: null, previous: null }),
  createCompra: vi.fn().mockResolvedValue({}),
  updateCompra: vi.fn().mockResolvedValue({}),
  deleteCompra: vi.fn(),
  getMunicipiosOptions: vi.fn().mockResolvedValue([{ id: 20, nome: 'Fortaleza', uf: 'CE' }]),
  getProjetosOptions: vi.fn().mockResolvedValue([{ id: 10, nome: 'NOVO LENDO 1' }]),
  getProdutosOptions: vi.fn().mockResolvedValue([]),
  getSugestaoTipoCompra: vi.fn().mockResolvedValue({ tipo_compra: 'adicional_1' }),
}));

import ComprasPage from '../ComprasPage';

// Tela pesada (AntD + filtros + tabela + modal): ver ComprasPage.def02.test.tsx.
vi.setConfig({ testTimeout: 180_000 });

const DAT = ['view_compras_stats', 'access_controle_section', 'run_daily_operations', 'execute_restricted_operations'];
const ANO = new Date().getFullYear();
const AJUDA = 'Sugerido pelo sistema; confira.';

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
  const dialogo = await screen.findByRole('dialog');
  await waitFor(() => expect(within(dialogo).getByRole('combobox', { name: 'Projeto' })).toBeInTheDocument());
  return dialogo;
}

async function abrirEdicao(nome: string): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole('button', { name: `Editar: ${nome}` }, { timeout: 15000 }));
  return screen.findByRole('dialog');
}

async function escolher(dialogo: HTMLElement, rotulo: string, opcao: string): Promise<void> {
  fireEvent.mouseDown(within(dialogo).getByRole('combobox', { name: rotulo }));
  fireEvent.click(await screen.findByTitle(opcao));
}

// Digita a data no DatePicker (formato DD/MM/YYYY) e confirma com Enter.
function digitarData(dialogo: HTMLElement, data = '10/03/2026'): void {
  const campo = within(dialogo).getByLabelText('Data Compra');
  fireEvent.mouseDown(campo);
  fireEvent.change(campo, { target: { value: data } });
  fireEvent.keyDown(campo, { key: 'Enter', code: 'Enter', keyCode: 13 });
}

// O Select de "Tipo de Compra" sem nenhum valor escolhido.
function semValorEscolhido(dialogo: HTMLElement, rotulo: string): boolean {
  const select = within(dialogo).getByLabelText(rotulo).closest('.ant-select') as HTMLElement;
  return select.querySelector('.ant-select-selection-item') === null;
}

function valorEscolhido(dialogo: HTMLElement, rotulo: string): HTMLElement {
  return within(within(dialogo).getByLabelText(rotulo).closest('.ant-select') as HTMLElement).getByText(/.+/, {
    selector: '.ant-select-selection-item',
  });
}

beforeEach(() => vi.clearAllMocks());

describe('Nova Compra: sem valor unitário', () => {
  test('o modal não tem o campo "Valor Unitário (R$)"', async () => {
    renderPagina();
    const dialogo = await abrirNovaCompra();
    expect(within(dialogo).queryByText(/Valor Unitário/)).not.toBeInTheDocument();
    expect(within(dialogo).queryByRole('spinbutton', { name: /Valor Unitário/ })).not.toBeInTheDocument();
  });

  test('a edição não envia valor_unitario, mesmo com a linha trazendo o valor', async () => {
    renderPagina();
    const dialogo = await abrirEdicao('Livro do Aluno · Fortaleza - CE');
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(updateCompra).toHaveBeenCalledTimes(1));
    expect(vi.mocked(updateCompra).mock.calls[0][1]).not.toHaveProperty('valor_unitario');
  });
});

describe('Nova Compra: data obrigatória', () => {
  test('salvar sem a data leva o foco ao campo da data (o erro não fica fora da vista)', async () => {
    renderPagina();
    const dialogo = await abrirNovaCompra();
    await escolher(dialogo, 'Projeto', 'NOVO LENDO 1');
    fireEvent.change(within(dialogo).getByLabelText('Descrição'), { target: { value: 'Kit do aluno' } });
    await escolher(dialogo, 'Kit de', 'Aluno');
    await escolher(dialogo, 'Município', 'Fortaleza - CE');
    fireEvent.change(within(dialogo).getByRole('spinbutton', { name: 'Quantidade' }), { target: { value: '20' } });
    await escolher(dialogo, 'Ano de Uso', String(ANO));

    fireEvent.click(within(dialogo).getByRole('button', { name: 'Salvar' }));

    expect(await within(dialogo).findByText('Informe a data da compra', {}, { timeout: 10000 })).toBeInTheDocument();
    await waitFor(() => expect(within(dialogo).getByLabelText('Data Compra')).toHaveFocus());
    expect(createCompra).not.toHaveBeenCalled();
  });

  test('salvar sem a data pede a data e não cria', async () => {
    renderPagina();
    const dialogo = await abrirNovaCompra();
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Salvar' }));

    expect(await within(dialogo).findByText('Informe a data da compra', {}, { timeout: 10000 })).toBeInTheDocument();
    expect(createCompra).not.toHaveBeenCalled();
  });

  test('a compra antiga sem data salva sem pedir a data', async () => {
    renderPagina();
    const dialogo = await abrirEdicao('Kit importado · Crato - CE');
    fireEvent.change(within(dialogo).getByRole('spinbutton', { name: 'Quantidade' }), { target: { value: '70' } });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(updateCompra).toHaveBeenCalledTimes(1));
    expect(within(dialogo).queryByText('Informe a data da compra')).not.toBeInTheDocument();
    expect(updateCompra).toHaveBeenCalledWith(2, expect.objectContaining({ data_compra: null }));
  });
});

describe('Nova Compra: tipo de compra sugerido', () => {
  test('com município, projeto, ano e data, chama a sugestão e preenche o tipo com a ajuda', async () => {
    renderPagina();
    const dialogo = await abrirNovaCompra();
    await escolher(dialogo, 'Projeto', 'NOVO LENDO 1');
    await escolher(dialogo, 'Município', 'Fortaleza - CE');
    await escolher(dialogo, 'Ano de Uso', String(ANO));
    expect(getSugestaoTipoCompra).not.toHaveBeenCalled(); // falta a data
    digitarData(dialogo);

    await waitFor(() => expect(getSugestaoTipoCompra).toHaveBeenCalledTimes(1));
    expect(getSugestaoTipoCompra).toHaveBeenCalledWith({
      municipio: 20,
      projeto: 10,
      ano_uso: ANO,
      data_compra: '2026-03-10',
    });
    await waitFor(() => expect(valorEscolhido(dialogo, 'Tipo de Compra')).toHaveTextContent('Compra adicional 1'));
    expect(within(dialogo).getByText(AJUDA)).toBeInTheDocument();
  });

  test('quem já escolheu o tipo não é sobrescrito pela sugestão', async () => {
    renderPagina();
    const dialogo = await abrirNovaCompra();
    await escolher(dialogo, 'Tipo de Compra', 'Compra adicional 3');
    await escolher(dialogo, 'Projeto', 'NOVO LENDO 1');
    await escolher(dialogo, 'Município', 'Fortaleza - CE');
    await escolher(dialogo, 'Ano de Uso', String(ANO));
    digitarData(dialogo);

    await waitFor(() => expect(getSugestaoTipoCompra).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 200)); // dá tempo de a resposta chegar e (não) ser aplicada
    expect(valorEscolhido(dialogo, 'Tipo de Compra')).toHaveTextContent('Compra adicional 3');
    expect(within(dialogo).queryByText(AJUDA)).not.toBeInTheDocument();
  });

  test('trocar o tipo sugerido tira a ajuda e vale o que a pessoa escolheu', async () => {
    renderPagina();
    const dialogo = await abrirNovaCompra();
    await escolher(dialogo, 'Projeto', 'NOVO LENDO 1');
    await escolher(dialogo, 'Município', 'Fortaleza - CE');
    await escolher(dialogo, 'Ano de Uso', String(ANO));
    digitarData(dialogo);
    expect(await within(dialogo).findByText(AJUDA)).toBeInTheDocument();

    await escolher(dialogo, 'Tipo de Compra', 'Primeira compra');
    await waitFor(() => expect(within(dialogo).queryByText(AJUDA)).not.toBeInTheDocument());
    expect(valorEscolhido(dialogo, 'Tipo de Compra')).toHaveTextContent('Primeira compra');
  });

  test('falha da sugestão não atrapalha: o tipo fica em branco para a pessoa escolher', async () => {
    vi.mocked(getSugestaoTipoCompra).mockRejectedValueOnce(new Error('fora do ar'));
    renderPagina();
    const dialogo = await abrirNovaCompra();
    await escolher(dialogo, 'Projeto', 'NOVO LENDO 1');
    await escolher(dialogo, 'Município', 'Fortaleza - CE');
    await escolher(dialogo, 'Ano de Uso', String(ANO));
    digitarData(dialogo);

    await waitFor(() => expect(getSugestaoTipoCompra).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 200)); // dá tempo de o catch rodar
    expect(semValorEscolhido(dialogo, 'Tipo de Compra')).toBe(true);
    expect(within(dialogo).queryByText(AJUDA)).not.toBeInTheDocument();
  });

  test('mudar a data depois da sugestão tira o rótulo e o tipo sugerido, até a nova sugestão chegar', async () => {
    vi.mocked(getSugestaoTipoCompra)
      .mockResolvedValueOnce({ tipo_compra: 'adicional_1' })
      .mockReturnValueOnce(new Promise(() => {})); // a 2ª sugestão ainda não voltou
    renderPagina();
    const dialogo = await abrirNovaCompra();
    await escolher(dialogo, 'Projeto', 'NOVO LENDO 1');
    await escolher(dialogo, 'Município', 'Fortaleza - CE');
    await escolher(dialogo, 'Ano de Uso', String(ANO));
    digitarData(dialogo);
    expect(await within(dialogo).findByText(AJUDA)).toBeInTheDocument();
    expect(valorEscolhido(dialogo, 'Tipo de Compra')).toHaveTextContent('Compra adicional 1');

    digitarData(dialogo, '11/03/2026');

    await waitFor(() => expect(getSugestaoTipoCompra).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(within(dialogo).queryByText(AJUDA)).not.toBeInTheDocument());
    expect(semValorEscolhido(dialogo, 'Tipo de Compra')).toBe(true); // a sugestão velha não fica valendo
  });

  test('o tipo que a pessoa escolheu depois da sugestão sobrevive à mudança dos dados', async () => {
    renderPagina();
    const dialogo = await abrirNovaCompra();
    await escolher(dialogo, 'Projeto', 'NOVO LENDO 1');
    await escolher(dialogo, 'Município', 'Fortaleza - CE');
    await escolher(dialogo, 'Ano de Uso', String(ANO));
    digitarData(dialogo);
    expect(await within(dialogo).findByText(AJUDA)).toBeInTheDocument();
    await escolher(dialogo, 'Tipo de Compra', 'Compra adicional 3');

    digitarData(dialogo, '11/03/2026');

    await waitFor(() => expect(getSugestaoTipoCompra).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 200));
    expect(valorEscolhido(dialogo, 'Tipo de Compra')).toHaveTextContent('Compra adicional 3');
  });

  test('na edição a sugestão não é chamada', async () => {
    renderPagina();
    const dialogo = await abrirEdicao('Livro do Aluno · Fortaleza - CE');
    await new Promise((r) => setTimeout(r, 200));
    expect(getSugestaoTipoCompra).not.toHaveBeenCalled();
    expect(within(dialogo).queryByText(AJUDA)).not.toBeInTheDocument();
  });
});
