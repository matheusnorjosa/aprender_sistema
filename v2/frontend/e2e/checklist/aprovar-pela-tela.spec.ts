/**
 * Aprovar pela tela de Aprovações (PA-02), contra o backend real: o coordenador (coord_vidas) cria
 * um evento do projeto SUPER "TESTE E2E" pela API; quem aprova (super_e2e, vínculo GERENTE na
 * Superintendência) clica em "Aprovar" na linha, confirma no diálogo, e o servidor passa a dizer
 * "aprovado".
 *
 * Veio do `e2e/journeys/j01-happy-path.spec.ts` (projeto `chromium`, fora da CI desde 15/12/2026).
 * Projeto, Salvador e as pessoas vêm do `seed_e2e_users`, que o `seed_frontend_contract_data` chama.
 * Evento aprovado não se exclui pela API (adendo da PA-04, vale para todos): ele fica no banco, entre
 * 2 e 3 anos à frente, longe do mês corrente que os outros specs olham e mais perto que os do spec de
 * lote (Minhas Solicitações põe o mais distante primeiro). Se o teste parar antes de aprovar, o
 * pendente é apagado.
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
 * Cria um evento pendente do fluxo SUPER como o coordenador, num dia sorteado entre 2 e 3 anos à
 * frente. Cai na 1ª página de Aprovações (20 por página; o seed só tem 1 pendente). Se o dia chocar
 * com outro evento, sorteia outro.
 */
async function criarPendenteSuper(api: APIRequestContext): Promise<number> {
  const projeto = await idDoLookup(api, '/api/lookup/projetos/?q=TESTE%20E2E', (l) => l === 'TESTE E2E' || l.endsWith(' - TESTE E2E'));
  const municipio = await idDoLookup(api, '/api/lookup/municipios/?q=Salvador', (l) => l === 'Salvador' || l.startsWith('Salvador-'));
  const tipoEvento = await idDoLookup(api, '/api/lookup/tipos-evento/', () => true);
  const token = await csrf(api);

  let ultima = '';
  for (let tentativa = 1; tentativa <= 5; tentativa += 1) {
    const inicio = new Date();
    inicio.setDate(inicio.getDate() + 730 + Math.floor(Math.random() * 365));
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
    // Só o pendente sai (o aprovado é recusado com 400, de propósito).
    if (id !== undefined) await coord.delete(`/api/solicitacoes/${id}/`, { headers: { 'X-CSRFToken': await csrf(coord) } });
    await coord.dispose();
  }
});

/**
 * "Editar" na pendente (Matheus, 22/12/2026): o DAT lê o aviso (o diálogo de verdade: no jsdom ele não monta), edita,
 * volta para Aprovações e deixa de decidir. A aprovadora da Superintendência não tem Editar.
 */
test('editar pela tela de Aprovações: o DAT lê o aviso, volta para a lista e deixa de decidir', async ({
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
    const linha = page.locator(`tr[data-row-key="${id}"]`);

    await entrar(page, 'aprovador', 1280);
    await page.goto('/solicitacoes/aprovacoes');
    await expect(linha.getByRole('button', { name: /^Aprovar/ })).toBeVisible({ timeout: 15_000 });
    await expect(linha.getByRole('button', { name: /^(Mais ações|Editar)/ })).toHaveCount(0);

    await entrar(page, 'dat', 1280);
    await page.goto('/solicitacoes/aprovacoes');
    await linha.getByRole('button', { name: /^Mais ações/ }).click();
    await page.getByRole('menuitem', { name: 'Editar' }).click();
    const aviso = page.getByRole('dialog', { name: 'Editar pode impedir você de decidir' });
    await expect(aviso.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await aviso.getByRole('button', { name: 'Editar mesmo assim' }).click();
    await expect(page.getByRole('heading', { name: `Editar Solicitação #${id}` })).toBeVisible();
    await page.getByRole('button', { name: /Voltar$/ }).click();
    await expect(page).toHaveURL(/\/solicitacoes\/aprovacoes$/);

    // Muda um campo material (o fim) pela API da edição: o DAT deixa de decidir e o aviso não tem mais o que dizer.
    const evento = (await (await page.request.get(`/api/solicitacoes/${id}/`)).json()) as { fim: string };
    const salvou = await page.request.patch(`/api/solicitacoes/${id}/`, {
      headers: { 'X-CSRFToken': await csrf(page.request) },
      data: { fim: new Date(Date.parse(evento.fim) - 30 * 60 * 1000).toISOString() },
    });
    expect(salvou.ok(), `PATCH do DAT falhou (${salvou.status()})`).toBeTruthy();
    await page.reload();
    await expect(linha.getByText('Você editou esta solicitação')).toBeVisible({ timeout: 15_000 });
    await expect(linha.getByRole('button', { name: /^Aprovar/ })).toHaveCount(0);
    await linha.getByRole('button', { name: /^Editar/ }).click();
    await expect(page.getByRole('heading', { name: `Editar Solicitação #${id}` })).toBeVisible();
  } finally {
    if (id !== undefined) await coord.delete(`/api/solicitacoes/${id}/`, { headers: { 'X-CSRFToken': await csrf(coord) } });
    await coord.dispose();
  }
});
