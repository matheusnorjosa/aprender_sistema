/**
 * Integra, Tela 4 do Semáforo, com a barra de rolagem de verdade (como no Chrome do Windows).
 *
 * O Playwright abre o Chromium com `--hide-scrollbars`, e o `integra-telas.spec.ts` mede a tela ~15 px mais larga do
 * que o usuário a vê. A 1280 px, a matriz da zona 4 cabia a pílula "● Vermelho" por 0,8 px sem a barra e a partia com
 * ela; de 1600 a 1654 px, com o "Como ler" ao lado, partia mesmo sem a barra. A opção de lançamento do navegador não
 * vale num `describe`, por isso fica neste arquivo (como em `sem-rolagem-horizontal.desktop.spec.ts`).
 *
 * Rodar local: SKIP_WEBSERVER=1 BASE_URL=http://127.0.0.1:<porta do vite> \
 *   npx playwright test --project=checklist e2e/checklist/integra-telas.barra
 */
import { test, expect } from '@playwright/test';

import { entrar, verificarTela, vigiarRede } from './sem-rolagem-horizontal.medicao';

test.use({
  serviceWorkers: 'block',
  launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] },
});

test.describe('Semáforo, Tela 4: a cor no cabeçalho da matriz (zona 4) fica numa linha', () => {
  for (const largura of [1024, 1280, 1600, 1650, 1920]) {
    test(`a ${largura}px, com a barra de rolagem`, async ({ page, baseURL }) => {
      const rede = vigiarRede(page, baseURL);
      await entrar(page, 'superusuario', largura);
      await page.goto('/integra/semaforo/indicadores');
      expect(await verificarTela(page, { marco: 'Indicadores para a SPE' }, rede)).toEqual([]);
      const barra = await page.evaluate(() => window.innerWidth - document.documentElement.clientWidth);
      expect(barra, 'sem a barra, a matriz fica ~15 px mais larga do que a do usuário').toBeGreaterThanOrEqual(12);

      const matriz = page.locator('main#main').getByRole('table', { name: /^Cor da pesquisa × cor das ocorrências/ });
      // A pílula ou o nome da cor, o que estiver à vista: nenhum parte na linha (a bolinha sozinha em cima).
      const alturas = await matriz.locator('[data-pilula] .sem-selo, [data-nome-da-cor]').evaluateAll((els) =>
        els.filter((e) => e.getClientRects().length > 0).map((e) => [e.textContent, Math.round(e.getBoundingClientRect().height)] as const),
      );
      expect(alturas).toHaveLength(6);
      for (const [texto, altura] of alturas) expect(altura, `"${texto}" partiu na linha`).toBeLessThanOrEqual(30);
    });
  }
});
