/**
 * LIB-64 PR 2 (decisões do dono de 30/11 e 01/12/2026): ativar, desativar ou excluir uma gerência reservada (DAT,
 * Controle, Diretoria, SPE, Superintendência) é só do superusuário. Para quem não é, a tela não oferece o que o
 * servidor vai recusar: o Excluir avisa sem "Sim, excluir" nem "Desativar", e no Editar a caixa "Gerência ativa"
 * fica desabilitada, com a explicação.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfigProvider, Modal } from 'antd';
import ptBR from 'antd/locale/pt_BR';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { AcessoContext, montarAcesso } from '../../../contexts/AcessoContext';

const { GERENCIAS } = vi.hoisted(() => {
  const g = (id: number, nome: string, rotulo: string, reservada: boolean) => ({
    id, nome, nome_setor: rotulo, nome_exibicao: '', rotulo, setor_canonico: '', setor_canonico_confianca: '',
    gerente: null, gerente_nome: '', ativo: true, descricao: '', lotacao_reservada: reservada,
    projetos_count: 2, created_at: '', updated_at: '',
  });
  return {
    GERENCIAS: [
      g(27, 'CONTROLE', 'Controle', true),
      g(1, 'SUPERINTENDENCIA', 'Superintendência', false),
      g(8, 'GERENCIA 8', 'Vidas', false),
    ],
  };
});

vi.mock('../../../api/adminDAT', () => ({
  listGerencias: vi.fn(),
  createGerencia: vi.fn(),
  updateGerencia: vi.fn(),
  deleteGerencia: vi.fn(),
  getRBACMeta: vi.fn(),
}));

import { deleteGerencia, getRBACMeta, listGerencias } from '../../../api/adminDAT';
import GerenciasPage from '../GerenciasPage';

const AVISO = 'Só o superusuário ativa ou desativa esta gerência: ela define permissões de acesso.';

function renderPage(superusuario = false): void {
  render(
    <AcessoContext.Provider value={montarAcesso(['manage_admin_registries'], { is_superuser: superusuario })}>
      <ConfigProvider locale={ptBR}>
        <MemoryRouter>
          <GerenciasPage />
        </MemoryRouter>
      </ConfigProvider>
    </AcessoContext.Provider>,
  );
}

async function abrirEditar(setor: string): Promise<HTMLElement> {
  await userEvent.click(await screen.findByRole('button', { name: `Editar: ${setor}` }, { timeout: 15000 }));
  return (await screen.findByText('Editar Gerência', {}, { timeout: 10000 })).closest<HTMLElement>('[role="dialog"]')!;
}

describe('GerenciasPage: gerência reservada', { timeout: 40000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listGerencias).mockResolvedValue({ results: GERENCIAS, count: 3, next: null, previous: null });
    vi.mocked(getRBACMeta).mockResolvedValue({ setor_groups: [], funcao_groups: [], categories: [], setores_produto: [] });
  });

  test.each(['Controle', 'Superintendência'])('quem não é superusuário: Excluir em %s só avisa', async (setor) => {
    const confirmar = vi.spyOn(Modal, 'confirm').mockImplementation(() => ({ destroy: vi.fn(), update: vi.fn() }));
    const avisar = vi.spyOn(Modal, 'info').mockImplementation(() => ({ destroy: vi.fn(), update: vi.fn() }));
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: `Excluir: ${setor}` }, { timeout: 15000 }));

    expect(confirmar).not.toHaveBeenCalled();
    expect(deleteGerencia).not.toHaveBeenCalled();
    expect(avisar).toHaveBeenCalledTimes(1);
    expect(String(avisar.mock.calls[0]![0].content)).toContain('só o superusuário exclui ou desativa');
  });

  test('quem não é superusuário: no Editar da reservada, "Gerência ativa" fica desabilitada, com o motivo', async () => {
    renderPage();
    const modal = await abrirEditar('Controle');
    expect(within(modal).getByRole('checkbox', { name: 'Gerência ativa' })).toBeDisabled();
    expect(within(modal).getByText(AVISO)).toBeInTheDocument();
  });

  test('gerência comum: "Gerência ativa" segue liberada para o DAT', async () => {
    renderPage();
    const modal = await abrirEditar('Vidas');
    expect(within(modal).getByRole('checkbox', { name: 'Gerência ativa' })).toBeEnabled();
    expect(within(modal).queryByText(AVISO)).not.toBeInTheDocument();
  });

  test('superusuário: na reservada, a caixa fica liberada e o Excluir oferece Desativar', async () => {
    const confirmar = vi.spyOn(Modal, 'confirm').mockImplementation(() => ({ destroy: vi.fn(), update: vi.fn() }));
    renderPage(true);
    const modal = await abrirEditar('Controle');
    expect(within(modal).getByRole('checkbox', { name: 'Gerência ativa' })).toBeEnabled();
    await userEvent.click(within(modal).getByRole('button', { name: 'Cancelar' }));

    await userEvent.click(await screen.findByRole('button', { name: 'Excluir: Controle' }));
    expect(confirmar).toHaveBeenCalledTimes(1);
    expect(confirmar.mock.calls[0]![0].okText).toBe('Desativar');
  });
});
