/**
 * FC-07 (fluxo da compra, 21/12/2026): o Salvar da Nova Compra não pode gravar a compra duas vezes.
 *
 * Com a gravação ainda em curso (rede lenta), um novo clique em Salvar mandava a compra de novo: ela nascia
 * duplicada e somava em dobro no registro de chaves (alunos, professores e códigos). Enquanto grava, o botão
 * fica ocupado e não envia; se a gravação falhar, ele volta. Os cliques durante a validação o próprio
 * formulário (AntD) já junta num envio só.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { MemoryRouter } from 'react-router';

import { ComAcesso } from '../../../test/comAcesso';
import { createCompra } from '../../../api/datModule';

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

// Preenche os campos obrigatórios da Nova Compra, sem salvar.
async function preencherCompra(dialogo: HTMLElement): Promise<void> {
  await waitFor(() => expect(within(dialogo).getByRole('combobox', { name: 'Projeto' })).toBeInTheDocument());
  await escolher(dialogo, 'Projeto', 'NOVO LENDO 1');
  fireEvent.change(within(dialogo).getByLabelText('Descrição'), { target: { value: 'Kit de avaliação' } });
  await escolher(dialogo, 'Kit de', 'Aluno');
  await escolher(dialogo, 'Município', 'Fortaleza - CE');
  fireEvent.change(within(dialogo).getByRole('spinbutton', { name: 'Quantidade' }), { target: { value: '20' } });
  await escolher(dialogo, 'Ano de Uso', String(new Date().getFullYear()));
  digitarData(dialogo, 'Data Compra');
  await escolher(dialogo, 'Tipo de Compra', 'Primeira compra');
}

beforeEach(() => vi.clearAllMocks());

function botaoSalvar(dialogo: HTMLElement): HTMLElement {
  return within(dialogo).getByRole('button', { name: /Salvar/ });
}

describe('Nova Compra: Salvar com clique duplo', () => {
  test('clicar de novo enquanto grava não manda a compra outra vez', async () => {
    let terminar: (valor: unknown) => void = () => undefined;
    vi.mocked(createCompra).mockImplementationOnce(() => new Promise((resolve) => { terminar = resolve; }));
    renderPagina();
    const dialogo = await abrirNovaCompra();
    await preencherCompra(dialogo);

    fireEvent.click(botaoSalvar(dialogo));
    fireEvent.click(botaoSalvar(dialogo));
    await waitFor(() => expect(createCompra).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(botaoSalvar(dialogo).className).toMatch(/ant-btn-loading/));
    fireEvent.click(botaoSalvar(dialogo));

    terminar({});
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(createCompra).toHaveBeenCalledTimes(1);
  });

  test('se a gravação falha, o Salvar volta a funcionar', async () => {
    vi.mocked(createCompra).mockRejectedValueOnce(new Error('falhou'));
    renderPagina();
    const dialogo = await abrirNovaCompra();
    await preencherCompra(dialogo);

    fireEvent.click(botaoSalvar(dialogo));
    await waitFor(() => expect(createCompra).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(botaoSalvar(dialogo).className).not.toMatch(/ant-btn-loading/));

    fireEvent.click(botaoSalvar(dialogo));
    await waitFor(() => expect(createCompra).toHaveBeenCalledTimes(2));
  });
});
