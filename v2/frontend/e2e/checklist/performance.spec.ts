/**
 * CHECKLIST_FRONTEND.md - Performance Tests
 *
 * Testa itens das seções:
 * - "Performance > Core Web Vitals"
 * - "Performance > Otimizações"
 *
 * Usa métricas coletadas via Performance API do navegador.
 */
import { test, expect, Page } from '@playwright/test';
import { mockChecklistAuthBootstrap } from './checklist-network-mocks';

test.beforeEach(async ({ page }) => {
  await mockChecklistAuthBootstrap(page);
});

// Thresholds do checklist
const THRESHOLDS = {
  // Core Web Vitals
  LCP: 2500, // 🔴 < 2.5s
  CLS: 0.1, // 🔴 < 0.1
  FCP: 1800, // 🟡 < 1.8s
  TTFB: 600, // 🟡 < 600ms
};

interface PerformanceMetrics {
  fcp: number;
  lcp: number;
  cls: number;
  ttfb: number;
  domContentLoaded: number;
  load: number;
}

async function getPerformanceMetrics(page: Page): Promise<PerformanceMetrics> {
  return page.evaluate(() => {
    const entries = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
    const paintEntries = performance.getEntriesByType('paint');

    const fcpEntry = paintEntries.find((e) => e.name === 'first-contentful-paint');

    // LCP - usa a última entrada LCP
    let lcp = 0;
    const lcpEntries = performance.getEntriesByType('largest-contentful-paint');
    if (lcpEntries.length > 0) {
      lcp = lcpEntries[lcpEntries.length - 1].startTime;
    }

    // CLS - soma de layout shifts
    let cls = 0;
    const clsEntries = performance.getEntriesByType('layout-shift');
    clsEntries.forEach((entry: any) => {
      if (!entry.hadRecentInput) {
        cls += entry.value;
      }
    });

    return {
      fcp: fcpEntry?.startTime || 0,
      lcp,
      cls,
      ttfb: entries?.responseStart || 0,
      domContentLoaded: entries?.domContentLoadedEventEnd || 0,
      load: entries?.loadEventEnd || 0,
    };
  });
}

test.describe('Checklist: Core Web Vitals', () => {
  test.beforeEach(async ({ page }) => {
    // Limpa cache para medições consistentes
    await page.context().clearCookies();
  });

  test('🔴 LCP deve ser menor que 2.5s', async ({ page }) => {
    await page.goto('/', { waitUntil: 'networkidle' });

    // Aguarda LCP ser registrado
    await page.waitForTimeout(1000);

    const metrics = await getPerformanceMetrics(page);

    console.log(`LCP: ${metrics.lcp.toFixed(0)}ms (limite: ${THRESHOLDS.LCP}ms)`);

    expect(
      metrics.lcp,
      `LCP ${metrics.lcp}ms excede limite de ${THRESHOLDS.LCP}ms`
    ).toBeLessThan(THRESHOLDS.LCP);
  });

  test('🔴 CLS deve ser menor que 0.1', async ({ page }) => {
    await page.goto('/', { waitUntil: 'networkidle' });

    // Aguarda possíveis layout shifts
    await page.waitForTimeout(2000);

    const metrics = await getPerformanceMetrics(page);

    console.log(`CLS: ${metrics.cls.toFixed(3)} (limite: ${THRESHOLDS.CLS})`);

    expect(
      metrics.cls,
      `CLS ${metrics.cls} excede limite de ${THRESHOLDS.CLS}`
    ).toBeLessThan(THRESHOLDS.CLS);
  });

  test('🟡 FCP deve ser menor que 1.8s', async ({ page }) => {
    await page.goto('/', { waitUntil: 'networkidle' });

    const metrics = await getPerformanceMetrics(page);

    console.log(`FCP: ${metrics.fcp.toFixed(0)}ms (limite: ${THRESHOLDS.FCP}ms)`);

    expect(
      metrics.fcp,
      `FCP ${metrics.fcp}ms excede limite de ${THRESHOLDS.FCP}ms`
    ).toBeLessThan(THRESHOLDS.FCP);
  });

  test('🟡 TTFB deve ser menor que 600ms', async ({ page }) => {
    await page.goto('/', { waitUntil: 'networkidle' });

    const metrics = await getPerformanceMetrics(page);

    console.log(`TTFB: ${metrics.ttfb.toFixed(0)}ms (limite: ${THRESHOLDS.TTFB}ms)`);

    expect(
      metrics.ttfb,
      `TTFB ${metrics.ttfb}ms excede limite de ${THRESHOLDS.TTFB}ms`
    ).toBeLessThan(THRESHOLDS.TTFB);
  });
});

test.describe('Checklist: Caching', () => {
  test('🔴 assets estáticos devem ter cache headers', async ({ page }) => {
    // #1541: cache headers só existem no build de produção (CI); em dev o Vite serve
    // sem cache-control. O skip ficava no FIM, depois de um mero console.log — então
    // em CI o teste 🔴 passava mesmo com TODOS os assets sem cache-control (nenhum
    // expect). Agora: skip no topo (SKIP honesto em dev) + asserção de verdade em CI.
    test.skip(!process.env.CI, 'Cache headers verificados apenas em CI');

    const assetsWithoutCache: string[] = [];

    page.on('response', async (response) => {
      const url = response.url();

      // Verifica apenas assets estáticos
      if (
        url.endsWith('.js') ||
        url.endsWith('.css') ||
        url.endsWith('.woff2') ||
        url.endsWith('.png') ||
        url.endsWith('.jpg') ||
        url.endsWith('.svg')
      ) {
        if (!response.headers()['cache-control']) {
          assetsWithoutCache.push(url.split('/').pop() || url);
        }
      }
    });

    await page.goto('/', { waitUntil: 'networkidle' });

    expect(
      assetsWithoutCache,
      `Assets sem cache-control: ${assetsWithoutCache.join(', ')}`
    ).toHaveLength(0);
  });
});
