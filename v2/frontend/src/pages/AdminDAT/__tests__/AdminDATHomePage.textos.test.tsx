/**
 * Home do Admin DAT: os cartões não prometem poder que grupo e função não dão (PR 12, o acesso
 * vem da lotação), não falam do Django Admin e dizem o que a tela faz. O cartão Grupos (a lista
 * com os grupos sem classificação) aparece só para o superusuário.
 */
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../../api/auth', () => ({ checkAuth: vi.fn() }));

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkAuth } from '../../../api/auth';
import AdminDATHomePage from '../AdminDATHomePage';

// `?raw` de CSS volta vazio no Vitest (CSS desligado): lê o arquivo do disco.
const appCss = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../App.css'), 'utf-8');

function renderPage(): void {
  render(
    <MemoryRouter>
      <AdminDATHomePage />
    </MemoryRouter>,
  );
}

describe('AdminDATHomePage: textos dos cartões', { timeout: 20000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(checkAuth).mockResolvedValue({ authenticated: true, user: { is_superuser: false } } as never);
  });

  // LIB-64 PR 2: Setores lista as gerências e as funções de cada uma; Funções continua sendo etiqueta.
  test('setores mostram as funções de cada gerência; funções são etiquetas', async () => {
    renderPage();

    expect(
      await screen.findByText('Cada setor é uma gerência: veja as funções e as permissões de cada uma'),
    ).toBeInTheDocument();
    expect(screen.getByText('Etiquetas de função (cargo; não dá acesso)')).toBeInTheDocument();
    expect(screen.queryByText(/o que cada usuário pode fazer/)).not.toBeInTheDocument();
    expect(screen.queryByText(/onde cada usuário atua/)).not.toBeInTheDocument();
  });

  test('usuários e configurações dizem o que a tela faz, sem Django Admin', async () => {
    renderPage();

    expect(await screen.findByText('Contas, senha e lotação')).toBeInTheDocument();
    expect(screen.getByText('Buffer de deslocamento e teto de horas')).toBeInTheDocument();
    expect(screen.queryByText(/Django Admin/)).not.toBeInTheDocument();
    expect(screen.queryByText(/CPF, grupos e perfis/)).not.toBeInTheDocument();
  });

  test('sem termo técnico nem "Disponível" repetido em todos os cartões', async () => {
    renderPage();

    expect(await screen.findByText('Cadastrar projetos e dizer se o evento deles precisa de aprovação')).toBeInTheDocument();
    expect(screen.queryByText(/CRUD|SUPER/)).not.toBeInTheDocument();
    expect(screen.queryByText('Disponível')).not.toBeInTheDocument();
  });

  // 27/11/2026: os cartões eram Card com onClick, fora do alcance do teclado (WCAG 2.1.1).
  test('cada cartão é um link para a sua tela', async () => {
    renderPage();

    const usuarios = await screen.findByRole('link', { name: /Usuários/ });
    expect(usuarios).toHaveAttribute('href', '/dat/admin/usuarios');
    expect(screen.getByRole('link', { name: /Configurações/ })).toHaveAttribute('href', '/dat/admin/configuracoes');
    // O reset do AntD zera o contorno do <a>: o anel vem da classe (regra no App.css).
    expect(usuarios).toHaveClass('admin-dat-cartao');
    expect(appCss).toMatch(/\.admin-dat-cartao:focus-visible\s*\{[^}]*outline:\s*2px solid/);
  });

  test('superusuário vê o cartão Grupos', async () => {
    vi.mocked(checkAuth).mockResolvedValue({ authenticated: true, user: { is_superuser: true } } as never);
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Grupos' })).toBeInTheDocument();
  });

  test('quem não é superusuário não vê o cartão Grupos', async () => {
    renderPage();

    await waitFor(() => expect(checkAuth).toHaveBeenCalled());
    await screen.findByRole('heading', { name: 'Setores' });
    expect(screen.queryByRole('heading', { name: 'Grupos' })).not.toBeInTheDocument();
  });

  test('falha ao consultar a sessão: sem o cartão Grupos', async () => {
    vi.mocked(checkAuth).mockRejectedValue(new Error('falhou'));
    renderPage();

    await waitFor(() => expect(checkAuth).toHaveBeenCalled());
    await screen.findByRole('heading', { name: 'Setores' });
    expect(screen.queryByRole('heading', { name: 'Grupos' })).not.toBeInTheDocument();
  });
});
