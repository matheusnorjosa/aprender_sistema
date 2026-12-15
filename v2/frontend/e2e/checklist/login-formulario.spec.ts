/**
 * Login pelo formulário da tela, contra o backend real (o `entrar` dos outros specs loga por
 * `page.request`, sem passar pela tela).
 *
 * Veio do `e2e/z-auth.spec.ts`, que rodava no projeto `chromium`, fora da CI desde 15/12/2026.
 * Roda no projeto `checklist`, com o backend semeado por `seed_frontend_contract_data`.
 */
import { test, expect, type Page } from '@playwright/test';
import { PERFIS, SENHA_PERFIS } from './sem-rolagem-horizontal.rotas';

async function enviarLogin(page: Page, usuario: string, senha: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Login' })).toBeVisible({ timeout: 15_000 });
  await page.getByLabel('CPF').fill(usuario);
  await page.getByLabel('Senha').fill(senha);
  await page.getByRole('button', { name: 'Entrar' }).click();
}

test('login pelo formulário com usuário e senha certos abre o sistema com o menu e o "Sair"', async ({ page }) => {
  await enviarLogin(page, PERFIS.coordenador, SENHA_PERFIS);

  await expect(page.getByRole('navigation', { name: 'Navegacao principal' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: /Sair$/ })).toBeVisible();
});

test('login pelo formulário com senha errada fica na tela de login e diz "CPF ou senha incorretos"', async ({ page }) => {
  // Usuário que não existe: os erros não contam para o bloqueio de nenhum perfil que os outros specs usam.
  await enviarLogin(page, 'usuario_inexistente@test.com', 'senha_errada');

  await expect(page.getByRole('alert')).toContainText('CPF ou senha incorretos');
  await expect(page.getByRole('heading', { level: 1, name: 'Login' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Sair$/ })).toHaveCount(0);
});
