/**
 * DEF-02 (1ª entrega): o lado do kit, "Kit de: Aluno ou Professor", na Nova Compra.
 *
 * Sem o lado, a compra lançada pela tela conta 0 códigos. O campo é obrigatório na criação e, na
 * edição, só quando a compra já tem lado (P#32: a carga antiga sem lado continua editável). O PATCH
 * leva o lado e a marca "conta para códigos" (FC-05, ver ComprasPage.contaParaCodigos.test.tsx). O lado aparece na
 * linha expandida da lista, sem coluna nova.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { MemoryRouter } from 'react-router';

import { ComAcesso } from '../../../test/comAcesso';
import { createCompra, updateCompra } from '../../../api/datModule';

const { deAluno, semLado } = vi.hoisted(() => ({
  deAluno: {
    id: 1, projeto: 10, projeto_nome: 'NOVO LENDO 1', projeto_geral_nome: 'NOVO LENDO',
    produto: 100, produto_nome: 'Livro do Aluno', codigo_produto: 'LA1', descricao_produto: '',
    municipio: 20, municipio_nome: 'Fortaleza', municipio_uf: 'CE',
    quantidade: 100, quantidade_utilizada: 0, valor_unitario: '5.00', data_compra: '2026-03-01',
    ano_uso: 2026, tipo_compra: 'primeira', tipo: 'Aluno', conta_para_codigos: true,
    status_uso: 'disponivel', ativo: true, observacoes: '',
  },
  // Carga antiga: sem lado.
  semLado: {
    id: 2, projeto: 11, projeto_nome: 'ACERTA 2', projeto_geral_nome: 'ACERTA',
    produto: null, produto_nome: null, codigo_produto: null, descricao_produto: 'Kit importado',
    municipio: 21, municipio_nome: 'Crato', municipio_uf: 'CE',
    quantidade: 50, quantidade_utilizada: 0, valor_unitario: '0.00', data_compra: null,
    ano_uso: 2026, tipo_compra: 'primeira', tipo: null, conta_para_codigos: true,
    status_uso: 'disponivel', ativo: true, observacoes: '',
  },
}));

vi.mock('../../../api/datModule', () => ({
  listCompras: vi.fn().mockResolvedValue({ results: [deAluno, semLado], count: 2, next: null, previous: null }),
  createCompra: vi.fn().mockResolvedValue({}),
  updateCompra: vi.fn().mockResolvedValue({}),
  deleteCompra: vi.fn(),
  getMunicipiosOptions: vi.fn().mockResolvedValue([{ id: 20, nome: 'Fortaleza', uf: 'CE' }]),
  getProjetosOptions: vi.fn().mockResolvedValue([{ id: 10, nome: 'NOVO LENDO 1' }]),
  getProdutosOptions: vi.fn().mockResolvedValue([]),
  getSugestaoTipoCompra: vi.fn().mockResolvedValue({ tipo_compra: 'primeira' }),
}));

import ComprasPage from '../ComprasPage';

// Tela pesada (AntD + filtros + tabela + modal): na CI passa dos 5 s padrão, e o fluxo completo de criação
// (7 campos) passou de 60 s nos runners em 04/12/2026; localmente o arquivo inteiro leva ~95 s.
vi.setConfig({ testTimeout: 180_000 });

const DAT = ['view_compras_stats', 'access_controle_section', 'run_daily_operations', 'execute_restricted_operations'];
const MENSAGEM = 'Selecione se o kit é de aluno ou de professor';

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

function ultimoPayload(): Record<string, unknown> {
  const chamadas = vi.mocked(updateCompra).mock.calls;
  return chamadas[chamadas.length - 1][1];
}

beforeEach(() => vi.clearAllMocks());

describe('Nova Compra: Kit de', () => {
  test('salvar sem escolher o lado pede o lado e não cria', async () => {
    renderPagina();
    const dialogo = await abrirNovaCompra();
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Salvar' }));

    expect(await within(dialogo).findByText(MENSAGEM, {}, { timeout: 10000 })).toBeInTheDocument();
    expect(createCompra).not.toHaveBeenCalled();
  });

  test('escolher Professor manda tipo: Professor na criação', async () => {
    renderPagina();
    const dialogo = await abrirNovaCompra();
    await waitFor(() => expect(within(dialogo).getByRole('combobox', { name: 'Projeto' })).toBeInTheDocument());

    await escolher(dialogo, 'Projeto', 'NOVO LENDO 1');
    fireEvent.change(within(dialogo).getByLabelText('Descrição'), { target: { value: 'Kit do professor' } });
    await escolher(dialogo, 'Kit de', 'Professor');
    await escolher(dialogo, 'Município', 'Fortaleza - CE');
    fireEvent.change(within(dialogo).getByRole('spinbutton', { name: 'Quantidade' }), { target: { value: '20' } });
    await escolher(dialogo, 'Ano de Uso', String(new Date().getFullYear()));
    digitarData(dialogo, 'Data Compra');
    await escolher(dialogo, 'Tipo de Compra', 'Primeira compra');
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(createCompra).toHaveBeenCalledTimes(1));
    expect(vi.mocked(createCompra).mock.calls[0][0]).toMatchObject({ tipo: 'Professor', quantidade: 20 });
  });
});

describe('Editar Compra: Kit de', () => {
  test('a compra com lado mostra o lado e o PATCH o leva, junto com a marca de códigos', async () => {
    renderPagina();
    const dialogo = await abrirEdicao('Livro do Aluno · Fortaleza - CE');
    expect(within(within(dialogo).getByLabelText('Kit de').closest('.ant-select') as HTMLElement).getByText('Aluno'))
      .toBeInTheDocument();

    fireEvent.click(within(dialogo).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(updateCompra).toHaveBeenCalledTimes(1));
    const payload = ultimoPayload();
    expect(payload.tipo).toBe('Aluno');
    expect(payload.conta_para_codigos).toBe(true);
  });

  test('a compra antiga sem lado salva sem pedir o lado', async () => {
    renderPagina();
    const dialogo = await abrirEdicao('Kit importado · Crato - CE');
    fireEvent.change(within(dialogo).getByRole('spinbutton', { name: 'Quantidade' }), { target: { value: '70' } });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(updateCompra).toHaveBeenCalledTimes(1));
    expect(ultimoPayload().tipo ?? null).toBeNull();
    expect(within(dialogo).queryByText(MENSAGEM)).not.toBeInTheDocument();
  });
});

describe('Lista de Compras: Kit de na linha expandida', () => {
  test('a linha expandida mostra o lado, e a tabela não ganha coluna', async () => {
    renderPagina();
    const editar = await screen.findByRole('button', { name: 'Editar: Livro do Aluno · Fortaleza - CE' }, { timeout: 15000 });
    expect(screen.queryByRole('columnheader', { name: 'Kit de' })).not.toBeInTheDocument();

    const linha = editar.closest('tr') as HTMLElement;
    fireEvent.click(within(linha).getByRole('button', { name: 'Expandir linha de Livro do Aluno · Fortaleza - CE' }));
    const expandida = within(document.querySelector<HTMLElement>('.ant-table-expanded-row')!);
    expect(expandida.getByText('Kit de')).toBeInTheDocument();
    expect(expandida.getByText('Aluno')).toBeInTheDocument();
  });
});
