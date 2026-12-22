/**
 * Nova solicitação: criar vários eventos de uma vez (PR 5, decisões de 28/10/2026).
 *
 * Preenche os cartões pela tela e envia pelo lote (`POST /api/solicitacoes/lote/`, tudo ou nada),
 * contra o backend real.
 *
 * 1. **Canônica**: o coordenador (coord_vidas) cria 2 eventos de projetos diferentes (um SUPER, um
 *    NAO_SUPER) num clique em "Criar 2 eventos"; os dois aparecem em Meus Eventos.
 * 2. **Borda (choque)**: a mesma pessoa no mesmo horário, no mesmo projeto, nos 2 cartões. Quem
 *    confere é o servidor: os 2 cartões ficam vermelhos com o motivo e nada é criado. Com os erros
 *    à vista, a 360 px a página não rola na horizontal.
 * 3. **Choque que só avisa** (RD-01, 07/12/2026): mesma cidade e projetos diferentes. O envio pede
 *    "Confirmo que é assim" nos 2 cartões e, confirmado, cria os 2. A 360 px, sem rolagem lateral.
 *
 * Veio do `e2e/journeys/j02b-varios-eventos.spec.ts` (projeto `chromium`, fora da CI desde 15/12/2026).
 * Projetos "TESTE E2E" e "TESTE E2E NAO_SUPER", Salvador e o formador vêm do `seed_e2e_users`, que o
 * `seed_frontend_contract_data` chama. As datas são sorteadas num futuro distante (sem choque com o
 * que outros specs criam) e os eventos criados são apagados no fim.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';
import { entrar, medirRolagemHorizontal, resumir, temProblema } from './sem-rolagem-horizontal.medicao';

/** Nome do formador_vidas@test.com no `seed_e2e_users` (o que o combo de formadores mostra). */
const FORMADOR = 'Rafael FormadorVidas';

/** Um dia sorteado entre ~3 e ~4 anos à frente, no formato da tela (DD/MM/AAAA) e em ISO (AAAA-MM-DD). */
function diaDistante(): { tela: string; iso: string } {
  const d = new Date();
  d.setDate(d.getDate() + 1100 + Math.floor(Math.random() * 365));
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return { tela: `${dd}/${mm}/${d.getFullYear()}`, iso: `${d.getFullYear()}-${mm}-${dd}` };
}

/** Eventos de quem está logado naquele dia (para conferir que nada foi criado). */
async function eventosNoDia(page: Page, iso: string): Promise<number> {
  const res = await page.request.get(`/api/solicitacoes/?mine=true&date_from=${iso}&date_to=${iso}`);
  expect(res.ok()).toBeTruthy();
  const corpo = (await res.json()) as { count?: number; results?: unknown[] } | unknown[];
  return Array.isArray(corpo) ? corpo.length : (corpo.count ?? corpo.results?.length ?? 0);
}

/** Apaga os eventos criados, com a sessão da página (o DELETE pede o token CSRF). */
async function apagar(page: Page, ids: readonly number[]): Promise<void> {
  if (ids.length === 0) return;
  const { csrfToken } = (await (await page.request.get('/api/csrf/')).json()) as { csrfToken?: string };
  for (const id of ids) {
    await page.request.delete(`/api/solicitacoes/${id}/`, { headers: { 'X-CSRFToken': csrfToken ?? '' } });
  }
}

const esperarLote = (page: Page) =>
  page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/solicitacoes/lote/');

/** O cartão do evento N: a região nomeada pelo título "Evento N" (ou "Evento N com problema"). */
const cartao = (page: Page, numero: number): Locator =>
  page.getByRole('region', { name: new RegExp(`^Evento ${numero}( com problema)?$`) });

const btnCriarEventos = (page: Page, n: number): Locator => page.getByRole('button', { name: `Criar ${n} eventos` });

const btnAdicionarEvento = (page: Page): Locator =>
  page.getByRole('button', { name: /Adicionar outro evento|Limite de 10 eventos por vez/ });

/** Busca e escolhe uma opção num ComboBox/AutoComplete do antd (a lista abre fora do cartão). */
async function escolher(page: Page, campo: Locator, busca: string, opcao: RegExp): Promise<void> {
  await campo.click();
  if (busca) await campo.fill(busca);
  await page.locator('.ant-select-dropdown:visible .ant-select-item-option').filter({ hasText: opcao }).first().click();
  // A lista fecha com animação: a próxima busca só começa sem nenhuma aberta (senão a opção
  // seria procurada na lista que ainda está saindo).
  await page.waitForFunction(
    () => document.querySelectorAll('.ant-select-dropdown:not(.ant-select-dropdown-hidden)').length === 0,
  );
}

/** DatePicker/TimePicker do antd: digita no formato da tela e confirma com Enter. */
async function digitarData(campo: Locator, valor: string): Promise<void> {
  await campo.click();
  await campo.fill(valor);
  await campo.press('Enter');
}

/**
 * Preenche o cartão N com o mínimo para criar: projeto, tipo (o primeiro da lista), município,
 * data e horário, um formador e "não acompanha". O projeto casa pelo fim do rótulo "CÓDIGO - NOME".
 */
async function preencherEvento(
  page: Page,
  numero: number,
  dados: { projeto: string; municipio: string; data: string; inicio: string; fim: string; formador: string },
): Promise<void> {
  const c = cartao(page, numero);
  await escolher(page, c.getByLabel('Projeto', { exact: true }), dados.projeto, new RegExp(`(^| - )${dados.projeto}$`));
  await escolher(page, c.getByLabel('Tipo de Evento', { exact: true }), '', /./);
  await escolher(page, c.getByLabel('Município', { exact: true }), dados.municipio, new RegExp(dados.municipio));

  await digitarData(c.getByLabel('Data', { exact: true }), dados.data);
  await digitarData(c.getByLabel('Início', { exact: true }), dados.inicio);
  await digitarData(c.getByLabel('Fim', { exact: true }), dados.fim);

  await escolher(page, c.getByRole('combobox', { name: /Formadores/ }), dados.formador, new RegExp(dados.formador));
  await c.getByRole('radiogroup', { name: /vai acompanhar o evento/ }).getByLabel('Não').check();
  // Formador avaliável e gerência que pergunta: a pergunta de avaliar é obrigatória.
  const avaliar = c.getByRole('radiogroup', { name: /pretende avaliar o formador/ });
  if (await avaliar.isVisible()) await avaliar.getByLabel('Não').check();
}

async function abrirNovaSolicitacao(page: Page, largura: number): Promise<void> {
  await entrar(page, 'coordenador', largura);
  await page.goto('/solicitacoes/nova');
  await expect(cartao(page, 1)).toBeVisible({ timeout: 15_000 });
}

test('canônica: 2 eventos de projetos diferentes num envio só, e os 2 em Meus Eventos', async ({ page }) => {
  test.setTimeout(90_000);
  const dia = diaDistante();
  const criados: number[] = [];
  try {
    await abrirNovaSolicitacao(page, 1280);

    await preencherEvento(page, 1, {
      projeto: 'TESTE E2E',
      municipio: 'Salvador',
      data: dia.tela,
      inicio: '08:00',
      fim: '10:00',
      formador: FORMADOR,
    });
    await btnAdicionarEvento(page).click();
    await expect(page.getByRole('heading', { level: 3, name: 'Evento 2' })).toBeFocused();
    await preencherEvento(page, 2, {
      projeto: 'TESTE E2E NAO_SUPER',
      municipio: 'Salvador',
      data: dia.tela,
      inicio: '14:00',
      fim: '16:00',
      formador: FORMADOR,
    });

    const resposta = esperarLote(page);
    await btnCriarEventos(page, 2).click();
    const lote = await resposta;
    expect(lote.status(), await lote.text()).toBe(201);
    const corpo = (await lote.json()) as { eventos: Array<{ indice: number; id: number; status: string }> };
    criados.push(...corpo.eventos.map((e) => e.id));
    expect(corpo.eventos.map((e) => e.status)).toEqual(['pendente', 'aprovado']);

    await expect(page).toHaveURL(/\/solicitacoes\/meus-eventos$/);
    await expect(page.getByText('2 eventos criados (1 vai para aprovação)')).toBeVisible();
    // Meus Eventos ordena do mais distante para o mais próximo: os 2 estão na 1ª página.
    for (const id of criados) {
      await expect(page.locator(`tr[data-row-key="${id}"]`)).toBeVisible();
    }
  } finally {
    await apagar(page, criados);
  }
});

test('borda: a mesma pessoa no mesmo horário nos 2 eventos deixa os 2 vermelhos e não cria nada', async ({ page }) => {
  test.setTimeout(90_000);
  const dia = diaDistante();
  // No celular desde o início (a barra lateral só recolhe ao abrir a página estreita).
  await abrirNovaSolicitacao(page, 360);
  const antes = await eventosNoDia(page, dia.iso);

  const mesmoHorario = { municipio: 'Salvador', data: dia.tela, inicio: '09:00', fim: '11:00', formador: FORMADOR };
  await preencherEvento(page, 1, { projeto: 'TESTE E2E', ...mesmoHorario });
  await btnAdicionarEvento(page).click();
  await preencherEvento(page, 2, { projeto: 'TESTE E2E', ...mesmoHorario });

  const resposta = esperarLote(page);
  await btnCriarEventos(page, 2).click();
  expect((await resposta).status()).toBe(400);

  // Os 2 cartões dizem, em texto, que têm problema, e citam o outro evento da lista.
  await expect(cartao(page, 1)).toHaveAccessibleName('Evento 1 com problema');
  await expect(cartao(page, 2)).toHaveAccessibleName('Evento 2 com problema');
  await expect(cartao(page, 1)).toContainText('evento 2 desta lista');
  await expect(cartao(page, 2)).toContainText('evento 1 desta lista');
  await expect(page.getByRole('alert')).toContainText('Nada foi criado.');
  await expect(page).toHaveURL(/\/solicitacoes\/nova$/);

  expect(await eventosNoDia(page, dia.iso)).toBe(antes);

  // Celular: os 2 cartões com erro, o "Remover" e o resumo cabem na largura.
  const medicao = await medirRolagemHorizontal(page);
  expect(temProblema(medicao), resumir(medicao)).toBe(false);
});

test('choque que só avisa: mesma cidade e projetos diferentes criam os 2 depois de confirmar', async ({ page }) => {
  test.setTimeout(90_000);
  const dia = diaDistante();
  const criados: number[] = [];
  try {
    await abrirNovaSolicitacao(page, 360);

    const mesmoHorario = { municipio: 'Salvador', data: dia.tela, inicio: '09:00', fim: '11:00', formador: FORMADOR };
    await preencherEvento(page, 1, { projeto: 'TESTE E2E', ...mesmoHorario });
    await btnAdicionarEvento(page).click();
    await preencherEvento(page, 2, { projeto: 'TESTE E2E NAO_SUPER', ...mesmoHorario });

    const recusa = esperarLote(page);
    await btnCriarEventos(page, 2).click();
    expect((await recusa).status()).toBe(400);
    await expect(page.getByRole('alert')).toContainText('Falta confirmar o choque de horário');
    await expect(btnCriarEventos(page, 2)).toBeDisabled();

    const medicao = await medirRolagemHorizontal(page);
    expect(temProblema(medicao), resumir(medicao)).toBe(false);

    for (const numero of [1, 2]) {
      await cartao(page, numero).getByRole('checkbox', { name: 'Confirmo que é assim' }).check();
    }
    const envio = esperarLote(page);
    await btnCriarEventos(page, 2).click();
    const lote = await envio;
    expect(lote.status(), await lote.text()).toBe(201);
    const corpo = (await lote.json()) as { eventos: Array<{ id: number }> };
    criados.push(...corpo.eventos.map((e) => e.id));
  } finally {
    await apagar(page, criados);
  }
});
