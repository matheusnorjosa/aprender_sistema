/**
 * Registro criado pela compra (decisão de Matheus, 18/12/2026): em registro com `numeros_da_compra`,
 * alunos e professores vêm da soma das compras. Os dois campos ficam desabilitados, com a ajuda
 * "Vem das compras", e o "Qtde Alunos" deixa de ser obrigatório. O registro digitado segue como era.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { MemoryRouter } from 'react-router';

import { ComAcesso } from '../../../test/comAcesso';
import { updateDATRegistro } from '../../../api/datModule';

const { daCompra, digitado, vazioDaCompra } = vi.hoisted(() => {
  const base = {
    municipio: 20, municipio_nome: 'Fortaleza', municipio_uf: 'CE',
    projeto_geral: 5, projeto_geral_nome: 'NOVO LENDO', projeto: 10, projeto_nome: 'NOVO LENDO 1', ano: 2026,
    nr_codigos: 2, turma_formar_status: 'pendente', chaves_inscricao_status: 'pendente',
    instrucoes_status: 'pendente', envio_codigos_status: 'pendente', usa_avaliar: false,
    alunos_recebidos_status: 'nao_aplicavel', alunos_recebidos_datas: [],
    alunos_validados_status: 'nao_aplicavel', alunos_validados_datas: [],
    alunos_importados_status: 'nao_aplicavel', alunos_importados_datas: [],
    obs_formar: '', obs_avaliar: '', status_geral: 'pendente_formar',
  };
  return {
    daCompra: { ...base, id: 1, aluno_qtde: 40, professor_qtde: 15, numeros_da_compra: true },
    digitado: { ...base, id: 2, municipio: 21, municipio_nome: 'Crato', aluno_qtde: 7, professor_qtde: 3, numeros_da_compra: false },
    // Marcado sem número (o modelo aceita nulo): a regra "Obrigatório" do campo desabilitado não pode barrar o Salvar.
    vazioDaCompra: { ...base, id: 3, municipio: 22, municipio_nome: 'Sobral', aluno_qtde: null, professor_qtde: null, numeros_da_compra: true },
  };
});

vi.mock('../../../api/datModule', () => ({
  listDATRegistros: vi.fn().mockResolvedValue({ results: [daCompra, digitado, vazioDaCompra], count: 3, next: null, previous: null }),
  createDATRegistro: vi.fn().mockResolvedValue({}),
  updateDATRegistro: vi.fn().mockResolvedValue({}),
  deleteDATRegistro: vi.fn().mockResolvedValue({}),
  exportDATRegistros: vi.fn(),
  getProjetosGeraisOptions: vi.fn().mockResolvedValue([{ id: 5, nome: 'NOVO LENDO' }]),
  getMunicipiosOptions: vi.fn().mockResolvedValue([{ id: 20, nome: 'Fortaleza', uf: 'CE' }]),
  getProjetosOptions: vi.fn().mockResolvedValue([{ id: 10, nome: 'NOVO LENDO 1', codigo: 'NL1' }]),
}));

import DATRegistrosPage from '../DATRegistrosPage';

vi.setConfig({ testTimeout: 180_000 });

const PERMISSOES = ['manage_admin_registries', 'execute_restricted_operations'];

function renderPagina(): ReturnType<typeof render> {
  return render(
    <MemoryRouter>
      <ComAcesso policies={PERMISSOES}>
        <DATRegistrosPage />
      </ComAcesso>
    </MemoryRouter>,
  );
}

async function abrirEdicao(nome: string): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole('button', { name: `Editar: ${nome}` }, { timeout: 15000 }));
  return screen.findByRole('dialog');
}

beforeEach(() => vi.clearAllMocks());

describe('Registro criado pela compra', () => {
  test('alunos e professores ficam desabilitados, com a ajuda "Vem das compras"', async () => {
    renderPagina();
    const dialogo = await abrirEdicao('Fortaleza - CE · NOVO LENDO 1 · 2026');
    expect(within(dialogo).getByRole('spinbutton', { name: 'Qtde Alunos' })).toBeDisabled();
    expect(within(dialogo).getByRole('spinbutton', { name: 'Qtde Professores' })).toBeDisabled();
    expect(within(dialogo).getAllByText('Vem das compras')).toHaveLength(2);
    expect(within(dialogo).getByRole('spinbutton', { name: 'Qtde Alunos' })).toHaveValue('40');
  });

  test('salvar não é barrado pelo "Obrigatório" dos campos desabilitados', async () => {
    renderPagina();
    const dialogo = await abrirEdicao('Sobral - CE · NOVO LENDO 1 · 2026');
    expect(within(dialogo).getByRole('spinbutton', { name: 'Qtde Alunos' })).toHaveValue('');
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Salvar' }));
    await vi.waitFor(() => expect(updateDATRegistro).toHaveBeenCalledTimes(1));
    expect(within(dialogo).queryByText('Obrigatório')).not.toBeInTheDocument();
  });

  test('no registro digitado "Qtde Alunos" continua obrigatório', async () => {
    renderPagina();
    const dialogo = await abrirEdicao('Crato - CE · NOVO LENDO 1 · 2026');
    fireEvent.change(within(dialogo).getByRole('spinbutton', { name: 'Qtde Alunos' }), { target: { value: '' } });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Salvar' }));
    expect(await within(dialogo).findByText('Obrigatório', {}, { timeout: 10000 })).toBeInTheDocument();
    expect(updateDATRegistro).not.toHaveBeenCalled();
  });

  test('o registro digitado continua editável e obrigatório', async () => {
    renderPagina();
    const dialogo = await abrirEdicao('Crato - CE · NOVO LENDO 1 · 2026');
    expect(within(dialogo).getByRole('spinbutton', { name: 'Qtde Alunos' })).toBeEnabled();
    expect(within(dialogo).getByRole('spinbutton', { name: 'Qtde Professores' })).toBeEnabled();
    expect(within(dialogo).queryByText('Vem das compras')).not.toBeInTheDocument();
  });
});
