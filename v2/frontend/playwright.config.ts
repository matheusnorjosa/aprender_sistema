import { defineConfig, devices } from '@playwright/test';
import { existsSync } from 'fs';

const isDocker = process.env.E2E_DOCKER === '1' || existsSync('/.dockerenv');
const defaultBaseURL = process.env.SKIP_WEBSERVER && isDocker ? 'http://frontend:5173' : 'http://localhost:5173';
const baseURL = process.env.BASE_URL || defaultBaseURL;
const proxyTarget = process.env.PROXY_TARGET || (isDocker ? 'http://web:8000' : 'http://localhost:8002');

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : 4,
  reporter: process.env.CI
    ? [['list'], ['github'], ['html', { open: 'never' }], ['junit', { outputFile: 'results.xml' }]]
    : [['list']],
  timeout: 30000,
  use: {
    baseURL,
    locale: 'pt-BR',
    timezoneId: 'America/Fortaleza',
    trace: 'retain-on-failure',
    video: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    // Os specs que precisam de sessão logam no próprio teste (`entrar` em sem-rolagem-horizontal.medicao.ts).
    {
      name: 'checklist',
      testDir: './e2e/checklist',
      use: {
        ...devices['Desktop Chrome'],
      },
    },
  ],
  webServer: process.env.SKIP_WEBSERVER ? undefined : {
    // `E2E_BUILD_PRODUCAO=1` (checklist da CI noturna): o build de produção servido pelo `vite preview`.
    // O dev server compila cada módulo quando o navegador pede, e cada teste abre um contexto novo, sem
    // cache: ~6 s fixos por teste. O build também é o que o usuário recebe.
    command: process.env.E2E_BUILD_PRODUCAO === '1' ? 'npx vite build && npx vite preview' : 'npm run dev',
    timeout: process.env.E2E_BUILD_PRODUCAO === '1' ? 300_000 : 60_000,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    env: {
      ...process.env,
      PROXY_TARGET: proxyTarget,
      // For E2E, force relative API base to use Vite proxy (avoid localhost:8002 in Docker)
      VITE_API_URL: '/api',
    },
  },
});
