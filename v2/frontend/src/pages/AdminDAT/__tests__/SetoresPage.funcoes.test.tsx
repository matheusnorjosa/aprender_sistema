/**
 * LIB-64 PR 2: a tela Setores lista as gerências (setor = gerência), inclusive as inativas, com a situação.
 * O olho de cada linha abre as funções daquela gerência, só para ver: o nome, o tipo e as permissões de
 * cada uma. Aqui é o DAT (sem provedor de acesso = não superusuário); a edição do superusuário (PR 3) está em
 * `SetoresPage.edicao.test.tsx`.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfigProvider } from 'antd';
import ptBR from 'antd/locale/pt_BR';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const { GERENCIAS, FUNCOES } = vi.hoisted(() => ({
  GERENCIAS: [
    {
      id: 27, nome: 'CONTROLE', nome_setor: 'Controle', nome_exibicao: '', rotulo: 'Controle', setor_canonico: '',
      setor_canonico_confianca: '', gerente: null, gerente_nome: '', ativo: true, descricao: '',
      projetos_count: 0, created_at: '', updated_at: '',
    },
    {
      id: 12, nome: 'AAA LARGURA', nome_setor: 'Setor Antigo', nome_exibicao: '', rotulo: 'Setor Antigo',
      setor_canonico: '', setor_canonico_confianca: '', gerente: null, gerente_nome: '', ativo: false,
      descricao: '', projetos_count: 0, created_at: '', updated_at: '',
    },
  ],
  FUNCOES: {
    gerencia: { id: 27, nome: 'CONTROLE', rotulo: 'Controle', ativo: true },
    versao: 1,
    itens: [
      {
        id: 1, nome: 'Gerente', papel_base: 'GERENTE', padrao: true, ativa: true, ordem: 0,
        capacidades: [{ codename: 'approve_solicitation', label: 'Aprovar solicitações' }],
      },
      { id: 4, nome: 'Formador', papel_base: 'FORMADOR', padrao: true, ativa: true, ordem: 3, capacidades: [] },
    ],
  },
}));

vi.mock('../../../api/adminDAT', () => ({
  listGerencias: vi.fn().mockResolvedValue({ results: GERENCIAS, count: 2, next: null, previous: null }),
  getFuncoesDoSetor: vi.fn().mockResolvedValue(FUNCOES),
}));

import { getFuncoesDoSetor, listGerencias } from '../../../api/adminDAT';
import SetoresPage from '../SetoresPage';

function renderPage(): void {
  render(
    <ConfigProvider locale={ptBR}>
      <MemoryRouter>
        <SetoresPage />
      </MemoryRouter>
    </ConfigProvider>,
  );
}

describe('SetoresPage: gerências e as funções de cada uma (só leitura)', { timeout: 20000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('lista as gerências, inclusive as inativas, com a situação', async () => {
    renderPage();

    expect(await screen.findByText('Setor Antigo')).toBeInTheDocument();
    expect(screen.getByText('Controle')).toBeInTheDocument();
    expect(screen.getByText('Inativo')).toBeInTheDocument();
    expect(screen.getByText('Ativo')).toBeInTheDocument();
    // Sem filtro de ativo: as inativas também vêm.
    expect(vi.mocked(listGerencias).mock.calls[0][0]).not.toHaveProperty('ativo');
    // Só para ver: nada de criar, editar ou excluir setor aqui.
    expect(screen.queryByRole('button', { name: /Nov[oa]/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Excluir/ })).not.toBeInTheDocument();
  });

  test('o olho abre as funções da gerência, com o tipo e as permissões de cada uma', async () => {
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Ver as funções de Controle' }));

    expect(getFuncoesDoSetor).toHaveBeenCalledWith(27);
    // O setup de testes fixa o useId: o nome do diálogo não resolve; o título é conferido dentro dele.
    const painel = await screen.findByRole('dialog', {}, { timeout: 10000 });
    expect(within(painel).getByText('Funções de Controle')).toBeInTheDocument();
    expect(await within(painel).findByText('Aprovar solicitações')).toBeInTheDocument();
    expect(within(painel).getByText('Gerente')).toBeInTheDocument();
    expect(within(painel).getByText('Nenhuma permissão')).toBeInTheDocument();
    expect(within(painel).getByText(/só para ver/i)).toBeInTheDocument();
    expect(within(painel).queryByRole('checkbox')).not.toBeInTheDocument();
  });

  test('gerência inativa: o painel avisa que ninguém recebe as permissões', async () => {
    vi.mocked(getFuncoesDoSetor).mockResolvedValueOnce({
      ...FUNCOES,
      gerencia: { id: 12, nome: 'AAA LARGURA', rotulo: 'Setor Antigo', ativo: false },
    });
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Ver as funções de Setor Antigo' }));

    // O setup de testes fixa o useId: o nome do diálogo não resolve; o título é conferido dentro dele.
    const painel = await screen.findByRole('dialog', {}, { timeout: 10000 });
    expect(within(painel).getByText('Funções de Setor Antigo')).toBeInTheDocument();
    expect(await within(painel).findByText(/Gerência inativa/)).toBeInTheDocument();
  });
  // Revisão adversarial de 01/12/2026.
  test('ao fechar o painel, o foco volta ao botão que o abriu (WCAG 2.4.3)', async () => {
    const user = userEvent.setup();
    renderPage();
    const olho = await screen.findByRole('button', { name: 'Ver as funções de Controle' });
    await user.click(olho);
    const painel = await screen.findByRole('dialog', {}, { timeout: 10000 });
    await user.click(within(painel).getByRole('button', { name: 'Fechar' }));

    await waitFor(() => expect(screen.getByRole('button', { name: 'Ver as funções de Controle' })).toHaveFocus(), {
      timeout: 10000,
    });
  });

  test('gerência sem nenhuma função: o painel avisa que ninguém recebe permissões', async () => {
    vi.mocked(getFuncoesDoSetor).mockResolvedValueOnce({ ...FUNCOES, itens: [] });
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Ver as funções de Controle' }));

    const painel = await screen.findByRole('dialog', {}, { timeout: 10000 });
    expect(await within(painel).findByText(/não tem funções: ninguém lotado nela recebe permissões/)).toBeInTheDocument();
  });

  test('enquanto carrega, o leitor de tela ouve "Carregando as funções"', async () => {
    vi.mocked(getFuncoesDoSetor).mockReturnValueOnce(new Promise(() => undefined));
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Ver as funções de Controle' }));

    const painel = await screen.findByRole('dialog', {}, { timeout: 10000 });
    expect(within(painel).getByRole('status')).toHaveTextContent('Carregando as funções');
  });
  // Decisão do dono de 01/12/2026: o lápis promete editar; para o DAT, que só vê, continua o olho (PR 3).
  test('o botão das funções usa o ícone de olho, não o lápis', async () => {
    renderPage();
    const botao = await screen.findByRole('button', { name: 'Ver as funções de Controle' });
    expect(botao.querySelector('[aria-label="eye"]')).not.toBeNull();
    expect(botao.querySelector('[aria-label="edit"]')).toBeNull();
  });
});
