/**
 * Aprovar pela tela de Aprovações (PA-02), contra o backend real: o coordenador (coord_vidas) cria
 * um evento do projeto SUPER "TESTE E2E" pela API; quem aprova (super_e2e, vínculo GERENTE na
 * Superintendência) clica em "Aprovar" na linha, confirma no diálogo, e o servidor passa a dizer
 * "aprovado".
 *
 * Veio do `e2e/journeys/j01-happy-path.spec.ts` (projeto `chromium`, fora da CI desde 15/12/2026).
 * Projeto, Salvador e as pessoas vêm do `seed_e2e_users`, que o `seed_frontend_contract_data` chama.
 * O evento criado é apagado no fim.
 */
import { test, expect, type APIRequestContext } from '@playwright/test';
import { entrar } from './sem-rolagem-horizontal.medicao';
import { PERFIS, SENHA_PERFIS } from './sem-rolagem-horizontal.rotas';

async function csrf(api: APIRequestContext): Promise<string> {
  const res = await api.get('/api/csrf/');
  expect(res.ok(), `csrf falhou (${res.status()})`).toBeTruthy();
  return ((await res.json()) as { csrfToken?: string }).csrfToken ?? '';
}

/** Primeiro id de um lookup (`[{ id, label }]`) cujo rótulo casa. */
async function idDoLookup(api: APIRequestContext, caminho: string, casa: (label: string) => boolean): Promise<number> {
  const res = await api.get(caminho);
  expect(res.ok(), `${caminho} falhou (${res.status()})`).toBeTruthy();
  const corpo = (await res.json()) as { results?: Array<{ id: number; label: string }> } | Array<{ id: number; label: string }>;
  const lista = Array.isArray(corpo) ? corpo : (corpo.results ?? []);
  const achado = lista.find((item) => casa(item.label));
  expect(achado, `${caminho}: nada casou entre ${lista.map((i) => i.label).join(', ')}`).toBeTruthy();
  return achado!.id;
}

/**
 * Cria um evento pendente do fluxo SUPER como o coordenador. Perto de hoje, para cair na 1ª página
 * de Aprovações (ordenada do mais próximo para o mais distante); se o dia chocar com outro evento,
 * tenta o seguinte.
 */
async function criarPendenteSuper(api: APIRequestContext): Promise<number> {
  const projeto = await idDoLookup(api, '/api/lookup/projetos/?q=TESTE%20E2E', (l) => l === 'TESTE E2E' || l.endsWith(' - TESTE E2E'));
  const municipio = await idDoLookup(api, '/api/lookup/municipios/?q=Salvador', (l) => l === 'Salvador' || l.startsWith('Salvador-'));
  const tipoEvento = await idDoLookup(api, '/api/lookup/tipos-evento/', () => true);
  const token = await csrf(api);

  let ultima = '';
  for (let dias = 2; dias <= 6; dias += 1) {
    const inicio = new Date();
    inicio.setDate(inicio.getDate() + dias);
    inicio.setHours(7 + Math.floor(Math.random() * 9), Math.floor(Math.random() * 60), 0, 0);
    const fim = new Date(inicio.getTime() + 2 * 60 * 60 * 1000);
    const res = await api.post('/api/solicitacoes/', {
      headers: { 'X-CSRFToken': token },
      data: {
        projeto,
        municipio,
        tipo_evento: tipoEvento,
        inicio: inicio.toISOString(),
        fim: fim.toISOString(),
        coordenador_acompanha: false,
      },
    });
    if (res.ok()) {
      const criado = (await res.json()) as { id: number; status: string };
      expect(criado.status).toBe('pendente');
      return criado.id;
    }
    ultima = `${res.status()} ${await res.text()}`;
    const choque =
      (res.status() === 400 && ultima.includes('availability_conflict')) ||
      (res.status() === 409 && ultima.includes('alertas_a_confirmar'));
    if (!choque) break;
  }
  throw new Error(`POST /api/solicitacoes/ falhou: ${ultima}`);
}

test('aprovar pela tela: "Aprovar" na linha e a confirmação deixam o evento SUPER aprovado no servidor', async ({
  page,
  playwright,
  baseURL,
}) => {
  test.setTimeout(60_000);
  const coord = await playwright.request.newContext({ baseURL });
  let id: number | undefined;
  try {
    const login = await coord.post('/api/auth/login/', {
      headers: { 'Content-Type': 'application/json', 'X-CSRFToken': await csrf(coord) },
      data: { username: PERFIS.coordenador, password: SENHA_PERFIS },
    });
    expect(login.ok(), `login do coordenador falhou (${login.status()})`).toBeTruthy();
    id = await criarPendenteSuper(coord);

    await entrar(page, 'aprovador', 1280);
    await page.goto('/solicitacoes/aprovacoes');
    const linha = page.locator(`tr[data-row-key="${id}"]`);
    await expect(linha).toBeVisible({ timeout: 15_000 });
    await linha.getByRole('button', { name: /^Aprovar/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Aprovar', exact: true }).click();

    await expect
      .poll(async () => {
        const res = await page.request.get(`/api/solicitacoes/${id}/`);
        return res.ok() ? ((await res.json()) as { status: string }).status : res.status();
      }, { timeout: 10_000, message: 'o evento devia ficar "aprovado" depois de confirmar na tela' })
      .toBe('aprovado');
  } finally {
    if (id !== undefined) await coord.delete(`/api/solicitacoes/${id}/`, { headers: { 'X-CSRFToken': await csrf(coord) } });
    await coord.dispose();
  }
});
