/**
 * Integra (DADOS SIMULADOS): sem rolagem horizontal e sem violação crítica de acessibilidade nas
 * telas filhas.
 *
 * O `ROTAS_MEDIDAS` só alcança os `path` do AppRoutes, e lá a Integra é um único `/integra/*`
 * (a página dos cartões). As telas abaixo são rotas filhas (`IntegraRoutes`, `ica/IcaRoutes`,
 * `semaforo/SemaforoRoutes`, `deslocamento/DeslocamentoRoutes`) e são medidas aqui, com o mesmo verificador do spec de rolagem (`medirAssentada`: página,
 * rolagem interna e corte sem reticências) e o axe com as tags WCAG 2.1 AA.
 *
 * Regra do dono: nenhuma rolagem horizontal em nenhuma largura. Desde o desenho V3 do Semáforo (especificação
 * de fidelidade de 02/12/2026, seção 4.2), as telas da Integra são medidas a 360, 768, 1024 e 1280 px: a revisão
 * viu que faltavam 1024 e 1280, onde fica o arranjo do desenho.
 *
 * Rodar local (backend do slot já semeado com `seed_frontend_contract_data`):
 *   SKIP_WEBSERVER=1 BASE_URL=http://127.0.0.1:<porta do vite> \
 *     npx playwright test --project=checklist e2e/checklist/integra-telas
 */
import { test, expect, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

import { entrar, medirAssentada, resumir, temProblema, verificarTela, vigiarRede } from './sem-rolagem-horizontal.medicao';

// O sw.js (modo offline) esconde as requisições dos eventos de rede que `verificarTela` lê.
test.use({ serviceWorkers: 'block' });

/**
 * Só na prévia local (`E2E_BACKEND_ANTIGO=1`), contra um backend de slot anterior ao #2287 e ao #2290 (na CI, desligado):
 * - sem `/api/integra/municipios-inativos/` (#2290), o 404 entra como lista vazia, e `verificarTela` não acusa a falha;
 * - sem `manage_ica_pesos` para o superusuário (#2287), as Configurações (Tela 11 e as do ICA) abriam "Sem acesso a esta
 *   tela": nos testes de Configurações do superusuário, `/me/policies/` ganha a policy (os de trava de acesso ficam de fora).
 */
if (process.env.E2E_BACKEND_ANTIGO === '1') {
  test.beforeEach(async ({ page }, testInfo) => {
    await page.route('**/api/integra/municipios-inativos/', async (rota) => {
      const resposta = await rota.fetch();
      await (resposta.status() === 404 ? rota.fulfill({ status: 200, json: [] }) : rota.fulfill({ response: resposta }));
    });
    if (!/\/configuracoes/.test(testInfo.title) || testInfo.titlePath.some((t) => /trava de acesso|sem access_ica/i.test(t))) return;
    await page.route('**/api/me/policies/**', async (rota) => {
      const resposta = await rota.fetch();
      const policies: unknown = await resposta.json();
      const json = Array.isArray(policies) && !policies.includes('manage_ica_pesos') ? [...policies, 'manage_ica_pesos'] : policies;
      await rota.fulfill({ response: resposta, json });
    });
  });
}

const LARGURAS_INTEGRA = [360, 768, 1024, 1280] as const;

/** Ids do gerador com a semente fixa (pessoas fictícias): o 101 tem carteira cheia; o 117 está sem municípios. */
const COORDENADORA_MAIS_CARREGADA = '101';
const COORDENADORA_SEM_MUNICIPIOS = '117';
/** `HISTORIAS_SEMAFORO.vermelho_prazo_hoje`: a ficha com mais linhas. O id é conferido em `semaforo/__tests__/dados.test.ts`. */
const MUNICIPIO_VERMELHO = '5';
/** Candeias-BA: reunião de escuta em 27/11, com a ata registrada (a Tela 9 abre essa reunião, só para leitura). */
const MUNICIPIO_REUNIAO_RECENTE = '34';
/** `DEMONSTRACAO_DO_COORDENADOR.municipio_novo` (Campo Largo-PR), a Tela 7.0. Conferido em `semaforo/__tests__/registroDoCoordenador.test.ts`. */
const MUNICIPIO_NOVO = '72';

interface TelaIntegra {
  path: string;
  /** O h1 da tela. */
  marco: string;
  /** Monta o estado mais largo da tela antes de medir. */
  preparar?: (page: Page) => Promise<void>;
  /** Larguras a mais, onde a tela já rolou na horizontal. */
  larguras?: readonly number[];
  /** O estado que o `preparar` monta, no nome do teste: o mesmo `path` pode ser medido em mais de um estado. */
  estado?: string;
}

/**
 * Tela 7.1: a Z3 com todas as ações abertas (o "+ N ações"), a parte mais comprida da tela. Antes, a legenda da barra da
 * Z1 ("início", "metade · revisar prévia", "faltam N dias") sem texto por cima de texto, o que a medida da rolagem não pega.
 */
async function abrirTodasAsAcoes(page: Page): Promise<void> {
  const legenda = page.locator('main#main section[aria-labelledby="ciclo-z1"] p.grid > span');
  const textos = await legenda.evaluateAll((spans) =>
    spans.map((s) => {
      const faixa = document.createRange();
      faixa.selectNodeContents(s);
      const { left, right } = faixa.getBoundingClientRect();
      return { left, right };
    }),
  );
  expect(textos).toHaveLength(3);
  for (let i = 1; i < textos.length; i++) expect(textos[i]!.left, 'legenda da Z1 sem texto por cima de texto').toBeGreaterThanOrEqual(textos[i - 1]!.right);
  const mais = page.locator('main#main').getByRole('button', { name: /^\+ \d+ aç(ão|ões)$/ });
  if (await mais.count()) await mais.click();
}

/**
 * Simulador com um movimento: aparece "Antes e depois", a parte mais larga da tela. Marca o primeiro município da
 * carteira, sem depender do nome: a lista de municípios segue o relatório de deslocamento e pode mudar.
 */
async function montarSimulacao(page: Page): Promise<void> {
  const main = page.locator('main#main');
  await main.getByLabel('Coordenador de origem').selectOption(COORDENADORA_MAIS_CARREGADA);
  await main.getByRole('group', { name: 'Municípios para mover' }).getByRole('checkbox').first().check();
  await main.getByLabel('Coordenador de destino').selectOption(COORDENADORA_SEM_MUNICIPIOS);
  await main.getByRole('button', { name: 'Adicionar à simulação' }).click();
  await expect(main.getByRole('heading', { level: 2, name: 'Antes e depois' })).toBeVisible();
}

/**
 * Tela 7.0: o 1º contato registrado (ele libera a ação 4), a ocorrência aberta e os erros da reunião de articulação, o
 * estado mais alto e mais largo dela. O "hoje" da demonstração é fixo (07/12/2026).
 */
async function errosDaFichaE(page: Page): Promise<void> {
  const main = page.locator('main#main');
  const contato = main.getByRole('region', { name: 'Ação 3 · 1º contato com a SME' });
  await contato.getByLabel('Data do contato').fill('2026-12-07');
  await contato.getByRole('radio', { name: 'Ainda sem data' }).check();
  await contato.getByLabel('Com quem falou na SME').fill('Secretária de Educação');
  await contato.getByRole('button', { name: 'Registrar 1º contato' }).click();
  await main.getByRole('checkbox', { name: 'Houve ocorrência?' }).check();
  await main.getByRole('button', { name: 'Registrar e gerar o plano' }).click();
  await expect(main.getByText('Escolha o tipo da ocorrência.')).toBeVisible();
  // Com a ocorrência aberta, o campo do início em sala não pode ser esmagado pela coluna dela (revisão de 03/12).
  expect((await main.getByLabel(/Início do trabalho em sala/).boundingBox())!.width).toBeGreaterThan(150);
}

/** Tela 7.2: a ficha A com a ocorrência aberta e os erros de cada campo, o celular mais alto. */
async function errosDaFichaA(page: Page): Promise<void> {
  const main = page.locator('main#main');
  await main.getByRole('button', { name: 'Registrar esta' }).click();
  await main.getByRole('checkbox', { name: 'Houve ocorrência?' }).check();
  await main.getByRole('button', { name: 'Salvar · 2 min' }).click();
  await expect(main.getByText('Informe quantos se inscreveram.')).toBeVisible();
}

/**
 * Tela 7.2: a ficha D (a inserção do professor(a) da rede, que o coordenador registra) com o erro da evidência. O endereço
 * direto é a porta do formador (D19), que não registra a família D: o coordenador chega pelo "Registrar" do menu dele.
 */
async function erroDaFichaD(page: Page): Promise<void> {
  const main = page.locator('main#main');
  await page.getByLabel('Ver como').selectOption('coordenador');
  await page.getByRole('button', { name: 'Abrir' }).click();
  await expect(main.getByRole('heading', { level: 1, name: 'Painel do ciclo do coordenador' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Telas do Semáforo' }).getByRole('link', { name: 'Registrar' }).click();
  await main.getByRole('button', { name: /^Avaliação/ }).click();
  await main.getByRole('button', { name: 'Salvar · 2 min' }).click();
  await expect(main.getByText('Escolha a evidência: uma foto ou um arquivo.')).toBeVisible();
}

/**
 * Os 4 prazos do vermelho, na ordem da tela, com a unidade (motor2: 48 h corridas e dias corridos, d3 p14) e o valor
 * errado de cada um (os 2 erros mais longos e o do inteiro).
 */
const VERMELHO_ERRADO = [
  ['do contato', 'horas corridas', '0'],
  ['da reunião', 'dias corridos', '0'],
  ['do plano', 'dias corridos', '2,5'],
  ['da devolutiva', 'dias corridos', '0'],
] as const;

/**
 * Tela 11 com a conferência recusando 6 campos: o erro embaixo de cada um é a parte mais larga das tabelas com campos.
 * Os 4 do vermelho errados juntos: com 2 erros na mesma linha do cartão do celular, a página rolava 91 px a 360 px.
 */
async function mostrarErrosDosParametros(page: Page): Promise<void> {
  const main = page.locator('main#main');
  await main.getByLabel('NPS (média das notas): amarelo a partir de', { exact: true }).fill('9,5');
  for (const [nome, unidade, valor] of VERMELHO_ERRADO) await main.getByLabel(`Vermelho: prazo ${nome}, em ${unidade}`, { exact: true }).fill(valor);
  await main.getByLabel('Amarelos que valem vermelho', { exact: true }).fill('9');
  await main.getByRole('button', { name: 'Salvar parâmetros' }).click();
  await expect(main.getByRole('status').filter({ hasText: 'Não salvou: 6 campos precisam de correção.' })).toBeVisible();
}

/**
 * Comitê (Tela 1) no estado mais largo: a SPE confere e abre o Comitê (PR D), e a coluna amarela inteira e um cartão
 * dela escolhido. No celular, a decisão abre logo abaixo do cartão, dentro da coluna (especificação de fidelidade, 4.2).
 */
async function abrirDecisaoNoComite(page: Page): Promise<void> {
  const main = page.locator('main#main');
  await main.getByRole('button', { name: 'Conferi: abrir o Comitê' }).click();
  const amarelo = main.getByRole('region', { name: /^Amarelo · \d+$/ });
  await amarelo.getByRole('button', { name: /^\+ \d+ municípios?$/ }).click();
  await amarelo.getByRole('button').nth(4).click();
  await expect(main.getByRole('region', { name: /^Decisão · / })).toBeVisible();
}

/** Plano de ação (X-06): o cadastro com 2 ações e os erros de todos os campos, o estado mais largo da tela. */
async function mostrarErrosDoPlano(page: Page): Promise<void> {
  const main = page.locator('main#main');
  await main.getByRole('button', { name: '+ Adicionar ação' }).click();
  await main.getByRole('button', { name: 'Cadastrar plano' }).click();
  await expect(main.getByText('Corrija para cadastrar:')).toBeVisible();
}

/** O sino da barra (D18): a lista do que "seria enviado para" o perfil, aberta. */
async function abrirOSino(page: Page): Promise<void> {
  const main = page.locator('main#main');
  await main.getByRole('button', { name: /^Alertas, / }).click();
  await expect(main.getByRole('region', { name: 'Alertas' })).toBeVisible();
}

/** Ficha do município: o balão da decisão do Comitê aberto no último ponto da linha do tempo (N12), pelo foco. */
async function abrirDecisao(page: Page): Promise<void> {
  const main = page.locator('main#main');
  await main.getByRole('list', { name: 'Ciclos publicados' }).getByRole('button').last().focus();
  await expect(main.locator('[data-balao]')).toBeVisible();
}

/**
 * Pesquisa (Tela 10, PR K): sem link no endereço, abre o primeiro link aberto. O estado mais largo é a tela com duas
 * perguntas (a 2 e a 3, como no desenho) recusada: os dois grupos de 1 a 4 com o erro embaixo de cada título.
 */
async function abrirPesquisa(page: Page): Promise<void> {
  const main = page.locator('main#main');
  await main.getByLabel('Sua função').selectOption({ index: 1 });
  await main.getByRole('button', { name: 'Começar' }).click();
  await main.getByRole('group', { name: /^Pergunta 1 de 6/ }).getByText('4', { exact: true }).click();
  await main.getByRole('button', { name: 'Próxima' }).click();
  // Espera a tela das perguntas 2 e 3: o botão é o mesmo nas duas telas, e o 2º clique logo depois do 1º (53 ms, na CI)
  // caía ainda na tela da pergunta 1 e só repetia a ida para a tela 2, sem os erros.
  await expect(main.getByRole('group', { name: /^Pergunta 3 de 6/ })).toBeVisible();
  await main.getByRole('button', { name: 'Próxima' }).click();
  await expect(main.getByText('Falta responder esta pergunta.')).toHaveCount(2);
}

/**
 * Tela 4 (Indicadores para a SPE): o ciclo aberto (o 1º do Período, com 6 colunas na Z3 e a lista "Sem resposta"), as
 * 4 tabelas do "Ver tabela" e a lista "ver os N" abertas, o estado mais largo.
 */
async function abrirTabelasDaTela4(page: Page): Promise<void> {
  const main = page.locator('main#main');
  await main.getByLabel('Período').selectOption({ index: 0 });
  await main.getByRole('group', { name: 'Agrupar por' }).getByRole('button', { name: 'Município' }).click();
  for (const botao of await main.getByRole('button', { name: 'Ver tabela' }).all()) await botao.click();
  await main.getByRole('button', { name: /^ver (os \d+ municípios|o município) em vermelho$/ }).click();
  await expect(main.getByRole('table', { name: /^Coordenadores por faixa do ICA/ })).toBeVisible();
}

/**
 * Tela 8 no estado mais largo: os erros do registro, o cartão "Reclamação" escolhido e a "Data da resposta", que só
 * aparece com o status respondida ou encerrada.
 */
async function montarOcorrencia(page: Page): Promise<void> {
  const main = page.locator('main#main');
  await main.getByRole('button', { name: 'Registrar ocorrência' }).click();
  await expect(main.getByRole('alert')).toBeVisible();
  await main.getByLabel('Município', { exact: true }).fill('Horizonte-CE');
  await main.getByRole('radio', { name: 'Reclamação' }).check();
  await main.getByLabel('Status').selectOption('respondida');
  await expect(main.getByLabel('Data da resposta')).toBeVisible();
  // A zona 6 ("Início dos 32 passos") com os erros de cada campo, o estado mais alto dela.
  await main.getByRole('button', { name: 'Registrar início' }).click();
  await expect(main.getByText('Escolha o(a) coordenador(a).')).toBeVisible();
}

/**
 * Minhas ocorrências: nenhuma coluna espremida. A 360 px, as larguras fixas da Data e do Status deixavam o Município
 * com 8 px, e o nome saía uma letra por linha; a medida de rolagem não pega isso.
 */
async function conferirColunasDeMinhasOcorrencias(page: Page): Promise<void> {
  const colunas = await page.locator('main#main thead th:not(.ant-table-row-expand-icon-cell)').evaluateAll((els) =>
    els
      .filter((el) => getComputedStyle(el).display !== 'none')
      .map((el) => ({ nome: el.textContent ?? '', largura: Math.round(el.getBoundingClientRect().width) })),
  );
  expect(colunas.find((c) => c.nome === 'Município')?.largura ?? 0, 'a coluna Município').toBeGreaterThanOrEqual(80);
  expect(colunas.filter((c) => c.largura < 64), 'colunas com menos de 64 px').toEqual([]);
}

/** Tela 9: a linha nova de ocorrência aberta, com descrição, tipo e "Adicionar" lado a lado (o estado mais largo). */
async function abrirOcorrenciaNova(page: Page): Promise<void> {
  const main = page.locator('main#main');
  await main.getByRole('button', { name: '+ Adicionar ocorrência' }).click();
  await expect(main.getByLabel('Descrição')).toBeVisible();
}

/** Tela 9: a aba do momento reservado (D12), com a linha nova de ocorrência aberta. */
async function abrirMomentoReservado(page: Page): Promise<void> {
  const main = page.locator('main#main');
  await main.getByRole('tab', { name: 'Momento reservado · confidencial' }).click();
  await abrirOcorrenciaNova(page);
}

/** Tela 9: o momento reservado registrado com um link longo nas percepções (o texto quebra dentro do cartão). */
async function registrarReservadoComLink(page: Page): Promise<void> {
  const main = page.locator('main#main');
  await main.getByRole('tab', { name: 'Momento reservado · confidencial' }).click();
  await main
    .getByLabel('Percepções do articulador (confidencial)')
    .fill('Ela mandou as fotos: https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789');
  await main.getByRole('button', { name: 'Registrar momento reservado' }).click();
  await expect(main.getByText(/^Registrado em /)).toBeVisible();
}

/** Tela 9: a ata registrada, com as Z3 a Z5 só para leitura. */
async function registrarAta(page: Page): Promise<void> {
  const main = page.locator('main#main');
  await main.getByLabel('Ata', { exact: true }).fill('Agenda revista com o município.\nEncaminhamentos combinados.');
  await main.getByRole('button', { name: 'Registrar ata' }).click();
  await expect(main.getByText(/^Ata da reunião de .* registrada em /)).toBeVisible();
}

/**
 * Tela 9 lida pela Líder do NFP (V2 p. 4: lê as duas partes, sem registrar), na aba do momento reservado. A Líder chega
 * pela porta dela (a Tela 5), a Ficha do município e o link da aba "Momento reservado" (j-escuta 2).
 */
async function verComoLider(page: Page): Promise<void> {
  const main = page.locator('main#main');
  await page.getByLabel('Ver como').selectOption('lider');
  await page.getByRole('button', { name: 'Abrir' }).click();
  await expect(main.getByRole('heading', { level: 1, name: 'Semáforo · visão geral da rede' })).toBeVisible();
  await main.locator(`a[href$="/municipio/${MUNICIPIO_VERMELHO}"]`).first().click();
  await main.getByRole('tab', { name: 'Momento reservado · restrito' }).click();
  await main.getByRole('link', { name: 'Ver o momento reservado' }).click();
  await expect(main.getByText(/aqui você só vê/)).toBeVisible();
  // O link abre a Tela 9 já na aba do momento reservado (WCAG 2.4.4).
  await expect(main.getByRole('tab', { name: 'Momento reservado · confidencial' })).toHaveAttribute('aria-selected', 'true');
  await expect(main.getByRole('region', { name: 'Registro do momento reservado' })).toBeVisible();
}

/** Tela 9: "Registrar ata" com a ata vazia, com a lista de erros e os campos marcados. */
async function ataComErro(page: Page): Promise<void> {
  const main = page.locator('main#main');
  await main.getByRole('button', { name: 'Registrar ata' }).click();
  await expect(main.getByRole('alert')).toContainText('Escreva a ata');
}

/** Pesquisa: o passo da nota de recomendação, com as 6 perguntas respondidas (a linha de 6 botões de 0 a 10). */
async function abrirNotaDaPesquisa(page: Page): Promise<void> {
  const main = page.locator('main#main');
  await main.getByLabel('Sua função').selectOption({ index: 1 });
  await main.getByRole('button', { name: 'Começar' }).click();
  for (const tela of [[1], [2, 3], [4, 5], [6]]) {
    for (const n of tela) await main.getByRole('group', { name: new RegExp(`^Pergunta ${n} de 6`) }).getByText('4', { exact: true }).click();
    await main.getByRole('button', { name: 'Próxima' }).click();
  }
  await expect(main.getByRole('group', { name: /recomendaria/ })).toBeVisible();
}

/** Painel da gestora: o diálogo "Links da pesquisa" (N19, num portal do antd, fora da moldura) com o primeiro QR Code. */
async function abrirLinksComQr(page: Page): Promise<void> {
  await page.locator('main#main').getByRole('button', { name: 'Enviar pesquisa do ciclo' }).click();
  const dialogo = page.getByRole('dialog', { name: /^Links da pesquisa/ });
  await dialogo.getByRole('button', { name: /^QR Code de / }).first().click();
  await expect(dialogo.getByRole('img', { name: /^QR Code do link de / })).toBeVisible();
}

const TELAS: readonly TelaIntegra[] = [
  { path: '/integra/ica', marco: 'Painel do ICA' },
  { path: `/integra/ica/coordenador/${COORDENADORA_MAIS_CARREGADA}`, marco: 'Ficha do coordenador' },
  { path: '/integra/ica/simulador', marco: 'Simulador de remanejamento', preparar: montarSimulacao },
  { path: '/integra/ica/configuracoes', marco: 'Configurações do ICA' },
  { path: '/integra/ica/gerencias', marco: 'Visão por gerência' },
  { path: '/integra/ica/comparativo', marco: 'Comparativo de pesos' },
  { path: '/integra/ica/historico', marco: 'Histórico semestral' },
  { path: '/integra/ica/alertas', marco: 'Alertas' },
  { path: '/integra/para-validar', marco: 'Para validar no dia 21' },
  // Semáforo: todas as rotas da seção 2.1 da especificação de fidelidade (02/12/2026), com a moldura do desenho V3.
  { path: '/integra/semaforo', marco: 'Mapa da plataforma: quem entra, por qual porta e para quê' },
  { path: '/integra/semaforo/comite', marco: 'Painel do Comitê de Satisfação', estado: 'em consolidação, com o "Conferi"' },
  {
    path: '/integra/semaforo/comite',
    marco: 'Painel do Comitê de Satisfação',
    preparar: abrirDecisaoNoComite,
    estado: 'Comitê aberto, com a decisão de um amarelo',
  },
  // 1600 e 1920 px: o arranjo do PDF, com o "Como ler" numa coluna à direita (G8); a 1600 a Ficha, a Tela 6 e a Tela 9
  // ficam mais estreitas que a 1599.
  { path: `/integra/semaforo/municipio/${MUNICIPIO_VERMELHO}`, marco: 'Ficha do município', preparar: abrirDecisao, larguras: [1600, 1920] },
  // As abas da Ficha com tabela (`?aba=`, N13); a de Ocorrências é a do endereço sem aba.
  { path: `/integra/semaforo/municipio/${MUNICIPIO_VERMELHO}?aba=escutas`, marco: 'Ficha do município', larguras: [1600, 1920] },
  // A aba de rótulo mais largo, com o aviso confidencial; o endereço aberto direto entra como gestora de referência, que a lê.
  { path: `/integra/semaforo/municipio/${MUNICIPIO_VERMELHO}?aba=reservado`, marco: 'Ficha do município' },
  { path: `/integra/semaforo/municipio/${MUNICIPIO_VERMELHO}?aba=pesquisas`, marco: 'Ficha do município' },
  { path: `/integra/semaforo/municipio/${MUNICIPIO_VERMELHO}?aba=historico`, marco: 'Ficha do município' },
  { path: `/integra/semaforo/municipio/${MUNICIPIO_VERMELHO}/plano-acao`, marco: 'Plano de ação', preparar: mostrarErrosDoPlano },
  { path: '/integra/semaforo/gestora', marco: 'Painel da gestora de referência' },
  { path: '/integra/semaforo/gestora?sino=1', marco: 'Painel da gestora de referência', preparar: abrirOSino },
  { path: '/integra/semaforo/indicadores', marco: 'Indicadores para a SPE', preparar: abrirTabelasDaTela4 },
  { path: '/integra/semaforo/rede', marco: 'Semáforo · visão geral da rede' },
  // A Tela 5 com os 88 quadros ("ver todos", N31) e no modo Lista (N33): a tabela de 6 colunas.
  { path: '/integra/semaforo/rede?todos=1', marco: 'Semáforo · visão geral da rede' },
  { path: '/integra/semaforo/rede?modo=lista', marco: 'Semáforo · visão geral da rede' },
  { path: '/integra/semaforo/municipios', marco: 'Municípios' },
  { path: '/integra/semaforo/tarefas', marco: 'Tarefas' },
  { path: '/integra/semaforo/pedagogica', marco: 'Painel da gestora pedagógica', larguras: [1600, 1920] },
  { path: '/integra/semaforo/pedagogica/relatorios', marco: 'Relatórios do ciclo', larguras: [1600, 1920] },
  // As telas do coordenador do Interfaces v4 (PR l1): 7.1, 7.3 (com a Z3 aberta pela história do não realizado, quando há),
  // Resultados (X-05) e Registros do ciclo (X-08), com a tabela que vira cartões abaixo de 768 px.
  { path: '/integra/semaforo/coordenador', marco: 'Painel do ciclo do coordenador', preparar: abrirTodasAsAcoes },
  { path: '/integra/semaforo/coordenador/relatorio', marco: 'Relatório do ciclo: conferir e enviar' },
  { path: '/integra/semaforo/coordenador/resultados', marco: 'Resultados dos meus municípios' },
  { path: '/integra/semaforo/coordenador/registros', marco: 'Registros do ciclo' },
  { path: `/integra/semaforo/coordenador/inicio/${MUNICIPIO_NOVO}`, marco: 'Início no município: da chegada ao plano' },
  // O `#` só separa o nome do teste: a tela é a mesma, no estado preparado.
  { path: `/integra/semaforo/coordenador/inicio/${MUNICIPIO_NOVO}#ficha-e`, marco: 'Início no município: da chegada ao plano', preparar: errosDaFichaE },
  { path: '/integra/semaforo/coordenador/registrar', marco: 'Registro rápido da atividade' },
  { path: '/integra/semaforo/coordenador/registrar#ficha-a', marco: 'Registro rápido da atividade', preparar: errosDaFichaA },
  { path: '/integra/semaforo/coordenador/registrar#ficha-d', marco: 'Registro rápido da atividade', preparar: erroDaFichaD },
  { path: '/integra/semaforo/ocorrencia/nova', marco: 'Registro de ocorrência', preparar: montarOcorrencia },
  { path: '/integra/semaforo/ocorrencias', marco: 'Minhas ocorrências', preparar: conferirColunasDeMinhasOcorrencias },
  { path: '/integra/semaforo/escuta/nova', marco: 'Registro da reunião de escuta e do momento reservado', preparar: abrirOcorrenciaNova },
  {
    path: `/integra/semaforo/escuta/nova?municipio=${MUNICIPIO_VERMELHO}`,
    marco: 'Registro da reunião de escuta e do momento reservado',
    preparar: abrirMomentoReservado,
    larguras: [1600, 1920],
  },
  {
    path: `/integra/semaforo/escuta/nova?municipio=${MUNICIPIO_VERMELHO}`,
    marco: 'Registro da reunião de escuta e do momento reservado',
    preparar: registrarReservadoComLink,
    estado: 'momento reservado registrado com um link longo',
  },
  {
    path: `/integra/semaforo/escuta/nova?municipio=${MUNICIPIO_VERMELHO}`,
    marco: 'Registro da reunião de escuta e do momento reservado',
    preparar: registrarAta,
    estado: 'ata registrada, só para leitura',
  },
  {
    path: `/integra/semaforo/escuta/nova?municipio=${MUNICIPIO_VERMELHO}`,
    marco: 'Registro da reunião de escuta e do momento reservado',
    preparar: ataComErro,
    estado: 'erro do "Registrar ata"',
  },
  {
    path: `/integra/semaforo/escuta/nova?municipio=${MUNICIPIO_VERMELHO}`,
    marco: 'Registro da reunião de escuta e do momento reservado',
    preparar: verComoLider,
    estado: 'Ver como Líder do NFP, só para leitura',
  },
  {
    path: `/integra/semaforo/escuta/nova?municipio=${MUNICIPIO_REUNIAO_RECENTE}`,
    marco: 'Registro da reunião de escuta e do momento reservado',
    estado: 'reunião a menos de 30 dias, só para leitura',
  },
  { path: '/integra/semaforo/pesquisa', marco: 'Pesquisa de satisfação no celular', preparar: abrirPesquisa },
  // A 600 px, entre o cartão do celular e a tabela, a Z2 rolava 11 px; a 320 px, com os erros do vermelho, 131 px (revisão do P2).
  { path: '/integra/semaforo/configuracoes/parametros', marco: 'Configurações · parâmetros do Semáforo', preparar: mostrarErrosDosParametros, larguras: [320, 600] },
  { path: '/integra/semaforo/configuracoes/cadastro', marco: 'Configurações · cadastro único (com o ICA)' },
  { path: '/integra/semaforo/configuracoes/mensagens', marco: 'Configurações · modelos de mensagem' },
  { path: '/integra/semaforo/configuracoes/feriados', marco: 'Configurações · feriados' },
  { path: '/integra/semaforo/configuracoes/auditoria', marco: 'Configurações · auditoria' },
  { path: '/integra/deslocamento', marco: 'Tempos de deslocamento' },
  { path: '/integra/deslocamento/regras', marco: 'Como o tempo é calculado' },
  { path: '/integra/deslocamento/coordenadores', marco: 'Soma por coordenador' },
  { path: '/integra/deslocamento/configuracoes', marco: 'Configurações do Mobiliza' },
];

test.describe('Integra: foco visível nos links e aviso em toda folha impressa', () => {
  test('link de texto (nome no Painel) mostra o contorno de foco ao chegar por Tab', async ({ page, baseURL }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'superusuario', 1280);
    await page.goto('/integra/ica');
    expect(await verificarTela(page, { marco: 'Painel do ICA' }, rede)).toEqual([]);
    // O reset do antd zera o outline de `a:focus` dentro do Layout (`:where(.css-…) a:focus`).
    const alvo = page.locator('main#main ol[aria-label="ICA por coordenador"] a').first();
    await alvo.scrollIntoViewIfNeeded();
    let focado = false;
    for (let i = 0; i < 80 && !focado; i += 1) {
      await page.keyboard.press('Tab');
      focado = await alvo.evaluate((el) => el === document.activeElement);
    }
    expect(focado, 'o Tab não chegou ao primeiro nome do Painel').toBe(true);
    const contorno = await alvo.evaluate((el) => {
      const s = getComputedStyle(el);
      return { estilo: s.outlineStyle, largura: s.outlineWidth };
    });
    expect(contorno.estilo).not.toBe('none');
    expect(contorno.largura).not.toBe('0px');
  });

  test('"Expandir linha" da Ficha: o contorno de foco é o verde-escuro, não o do tema (WCAG 1.4.11, 1024 px)', async ({ page, baseURL }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'superusuario', 1024);
    // Com a aba no endereço, o foco chega no painel dela (N3); o próximo Tab vai para a tabela.
    await page.goto(`/integra/semaforo/municipio/${MUNICIPIO_VERMELHO}?aba=escutas`);
    expect(await verificarTela(page, { marco: 'Ficha do município' }, rede)).toEqual([]);
    const alvo = page.locator('main#main .ant-table-row-expand-icon').first();
    let focado = false;
    for (let i = 0; i < 10 && !focado; i += 1) {
      await page.keyboard.press('Tab');
      focado = await alvo.evaluate((el) => el === document.activeElement);
    }
    expect(focado, 'o Tab não chegou ao primeiro "Expandir linha"').toBe(true);
    // O do tema (#7dad88) dá 2,56:1 no branco; o verde-escuro dos links (--as-primary-dark, #033a2d) passa.
    expect(await alvo.evaluate((el) => getComputedStyle(el).outlineColor)).toBe('rgb(3, 58, 45)');
  });

  test('botão do Semáforo ("Cancelar" da Tela 8) mostra o contorno verde-escuro ao chegar por Tab (WCAG 1.4.11)', async ({ page, baseURL }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'superusuario', 1280);
    await page.goto('/integra/semaforo/ocorrencia/nova');
    expect(await verificarTela(page, { marco: 'Registro de ocorrência' }, rede)).toEqual([]);
    const main = page.locator('main#main');
    const alvo = main.getByRole('button', { name: 'Cancelar' });
    await main.getByLabel('Descrição').focus();
    let focado = false;
    for (let i = 0; i < 10 && !focado; i += 1) {
      await page.keyboard.press('Tab');
      focado = await alvo.evaluate((el) => el === document.activeElement);
    }
    expect(focado, 'o Tab não chegou ao "Cancelar"').toBe(true);
    // O antd põe 3 px de #7dad88 (2,56:1 no branco); a regra do integra.css troca pelo --as-primary-dark (12,75:1).
    const contorno = await alvo.evaluate((el) => {
      const s = getComputedStyle(el);
      return `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor}`;
    });
    expect(contorno).toBe('solid 2px rgb(3, 58, 45)');
  });

  test('campo de data da Tela 8 (768 px): o contorno de foco também na 4ª parada do Tab, o botão do calendário (WCAG 2.4.7)', async ({
    page,
    baseURL,
  }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'superusuario', 768);
    await page.goto('/integra/semaforo/ocorrencia/nova');
    expect(await verificarTela(page, { marco: 'Registro de ocorrência' }, rede)).toEqual([]);
    const main = page.locator('main#main');
    await main.getByLabel('Município', { exact: true }).focus();
    // Dia, mês, ano e o botão do calendário: as 4 paradas do mesmo <input type="date">.
    for (let i = 0; i < 4; i += 1) await page.keyboard.press('Tab');
    const data = main.getByLabel('Data do contato');
    expect(await data.evaluate((el) => el === document.activeElement), 'o foco saiu da Data do contato').toBe(true);
    const contorno = await data.evaluate((el) => {
      const s = getComputedStyle(el);
      return `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor}`;
    });
    expect(contorno).toBe('solid 2px rgb(3, 58, 45)');
  });

  test('Tela 8 a 360 px: depois do envio vazio, o erro do campo em foco fica na tela, e a borda dele fica vermelha (WCAG 3.3.1)', async ({
    page,
    baseURL,
  }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'superusuario', 360);
    await page.goto('/integra/semaforo/ocorrencia/nova');
    expect(await verificarTela(page, { marco: 'Registro de ocorrência' }, rede)).toEqual([]);
    const main = page.locator('main#main');
    await main.getByRole('button', { name: 'Registrar ocorrência' }).click();
    const municipio = main.getByLabel('Município', { exact: true });
    await expect(municipio).toBeFocused();
    const medida = await municipio.evaluate((el) => {
      const erro = document.getElementById(el.getAttribute('aria-describedby') ?? '');
      const r = erro?.getBoundingClientRect();
      const s = getComputedStyle(el);
      return {
        erro: erro?.textContent ?? '',
        naTela: r !== undefined && r.top >= 0 && r.bottom <= window.innerHeight,
        borda: `${s.borderTopWidth} ${s.borderTopColor}`,
        // Os cantos de 8 px do desenho (p9 Z1).
        canto: s.borderTopLeftRadius,
      };
    });
    expect(medida).toEqual({ erro: 'Escolha um município da lista.', naTela: true, borda: '2px rgb(165, 42, 38)', canto: '8px' });
  });

  test('botão de expandir linha ("Minhas ocorrências" a 768 px) mostra o contorno verde-escuro ao chegar por Tab (WCAG 1.4.11)', async ({
    page,
    baseURL,
  }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'superusuario', 768);
    await page.goto('/integra/semaforo/ocorrencias');
    expect(await verificarTela(page, { marco: 'Minhas ocorrências' }, rede)).toEqual([]);
    // Abaixo de 1280 px, é por ele que se chega às colunas escondidas (a Descrição, a Origem, a Resposta).
    const alvo = page.locator('main#main tbody button.ant-table-row-expand-icon').first();
    await alvo.scrollIntoViewIfNeeded();
    let focado = false;
    for (let i = 0; i < 80 && !focado; i += 1) {
      await page.keyboard.press('Tab');
      focado = await alvo.evaluate((el) => el === document.activeElement);
    }
    expect(focado, 'o Tab não chegou ao botão de expandir a primeira linha').toBe(true);
    const contorno = await alvo.evaluate((el) => {
      const s = getComputedStyle(el);
      return `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor}`;
    });
    expect(contorno).toBe('solid 2px rgb(3, 58, 45)');
  });

  test('link no meio do texto é sublinhado; os botões do menu não (WCAG 1.4.1)', async ({ page, baseURL }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'superusuario', 1280);
    await page.goto('/integra/semaforo/gestora');
    expect(await verificarTela(page, { marco: 'Painel da gestora de referência' }, rede)).toEqual([]);
    const main = page.locator('main#main');
    // O preflight do Tailwind (`a { color: inherit; text-decoration: inherit }`) vence o reset do antd: sem regra
    // própria, o link na frase tem a cor e a decoração do texto em volta e some no meio dele.
    // Mede um link sem classe própria (o "Integra" da faixa da demonstração): o das Pendências tem `underline` e passaria
    // sem a regra.
    const naFrase = main.locator('[data-faixa-demonstracao]').first().getByRole('link', { name: 'Integra', exact: true });
    await expect(naFrase).toBeVisible();
    expect(await naFrase.evaluate((el) => getComputedStyle(el).textDecorationLine)).toBe('underline');
    const doMenu = main.getByRole('navigation', { name: 'Telas do Semáforo' }).getByRole('link').first();
    expect(await doMenu.evaluate((el) => getComputedStyle(el).textDecorationLine)).toBe('none');
  });

  test('impressão: o aviso DADOS SIMULADOS vai na margem de cima de toda folha', async ({ page, baseURL }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'superusuario', 1280);
    await page.goto('/integra/ica');
    expect(await verificarTela(page, { marco: 'Painel do ICA' }, rede)).toEqual([]);
    await page.emulateMedia({ media: 'print' });
    // A moldura usa a página com nome `integra`, e essa página tem o aviso na margem de cima: o
    // navegador repete a margem em cada folha (a faixa da tela sai só na primeira).
    const nomeDaPagina = await page.evaluate(() => getComputedStyle(document.body).getPropertyValue('page'));
    expect(nomeDaPagina).toBe('integra');
    const avisoNaMargem = await page.evaluate(() => {
      const regras = [...document.styleSheets].flatMap((folha) => {
        try {
          return [...folha.cssRules];
        } catch {
          return [];
        }
      });
      const todas = (lista: CSSRule[]): CSSRule[] =>
        lista.flatMap((r) => ('cssRules' in r ? [r, ...todas([...(r as CSSGroupingRule).cssRules])] : [r]));
      return todas(regras).some(
        (r) => r instanceof CSSPageRule && r.selectorText === 'integra' && /@top-\w+\s*\{[^}]*DADOS SIMULADOS/.test(r.cssText),
      );
    });
    expect(avisoNaMargem, 'falta a regra @page integra com o aviso na margem de cima').toBe(true);
  });

  test('impressão do Painel num notebook (1366 px): Gerência e Atuação no papel, sem "Expandir linha"', async ({ page, baseURL }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'superusuario', 1366);
    await page.goto('/integra/ica');
    expect(await verificarTela(page, { marco: 'Painel do ICA' }, rede)).toEqual([]);
    const main = page.locator('main#main');
    // Na tela, a 1366 px, a tabela manda Gerência e Atuação para a linha expandida.
    await expect(main.getByRole('button', { name: /^Expandir linha/ }).first()).toBeVisible();

    await page.emulateMedia({ media: 'print' });
    await expect(main.getByRole('table')).toBeHidden();
    const papel = main.getByRole('list', { name: 'Todos os componentes, por coordenador' });
    await expect(papel).toBeVisible();
    const primeiro = papel.getByRole('listitem').first();
    await expect(primeiro.getByRole('term').filter({ hasText: /^Gerência$/ })).toBeVisible();
    await expect(primeiro.getByRole('term').filter({ hasText: /^Atuação$/ })).toBeVisible();
    await expect(main.getByRole('button', { name: /^Expandir linha/ })).toHaveCount(0);
  });

  test('impressão de outra tabela (Ficha a 400 px): o botão "Expandir linha" e a coluna dele saem do papel', async ({ page, baseURL }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'superusuario', 400);
    await page.goto(`/integra/ica/coordenador/${COORDENADORA_MAIS_CARREGADA}`);
    expect(await verificarTela(page, { marco: 'Ficha do coordenador' }, rede)).toEqual([]);
    const main = page.locator('main#main');
    await expect(main.getByRole('button', { name: /^Expandir linha/ }).first()).toBeVisible();

    await page.emulateMedia({ media: 'print' });
    await expect(main.getByRole('button', { name: /^Expandir linha/ })).toHaveCount(0);
    const colunasDoBotao = await main.locator('.ant-table-row-expand-icon-cell, .ant-table-expand-icon-col').evaluateAll((els) =>
      els.filter((el) => getComputedStyle(el).display !== 'none').length,
    );
    expect(colunasDoBotao).toBe(0);
  });
});

test.describe('Integra: trocar de tela abre a nova no topo, com o foco no título', () => {
  test('nome no fim do Painel abre a Ficha no topo; "Voltar ao painel" também (400 px)', async ({ page, baseURL }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'superusuario', 400);
    await page.goto('/integra/ica');
    expect(await verificarTela(page, { marco: 'Painel do ICA' }, rede)).toEqual([]);
    const main = page.locator('main#main');
    const nomeNaTabela = main.getByRole('table').getByRole('link').last();
    await nomeNaTabela.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(1000);

    await nomeNaTabela.click();
    const ficha = main.getByRole('heading', { level: 1, name: 'Ficha do coordenador' });
    await expect(ficha).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    // A ficha tem o link no alto e no fim; o do fim é o que mostra a volta ao topo.
    const voltar = main.getByRole('link', { name: 'Voltar ao painel' }).last();
    await voltar.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await voltar.click();
    await expect(main.getByRole('heading', { level: 1, name: 'Painel do ICA' })).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });
});

test.describe('Semáforo: o "Ver como" troca o perfil logo depois de abrir um endereço direto', () => {
  // Achado da revisão do B1 (03/12): partindo de um endereço aberto direto (navegação 'POP'), o perfil escolhido voltava ao
  // perfil do endereço antigo, e a porta do Relacionamento aparecia com a cor e a Ficha. O jsdom não reproduz.
  test('de /escuta/nova para o Relacionamento: a barra e a lista de municípios ficam do Relacionamento', async ({ page, baseURL }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'superusuario', 1280);
    await page.goto('/integra/semaforo/escuta/nova');
    expect(await verificarTela(page, { marco: 'Registro da reunião de escuta e do momento reservado' }, rede)).toEqual([]);
    const main = page.locator('main#main');
    await page.locator('#semaforo-ver-como').selectOption('relacionamento');
    await page.getByRole('button', { name: 'Abrir', exact: true }).click();
    await expect(page).toHaveURL(/\/integra\/semaforo\/ocorrencia\/nova$/);
    await expect(main.getByRole('heading', { level: 1, name: 'Registro de ocorrência' })).toBeVisible();
    await expect(page.locator('#semaforo-ver-como')).toHaveValue('relacionamento');
    await expect(main.locator('.sem-barra')).toContainText('Perfil: Relacionamento');
    await expect(main.locator('#relatorio-municipio option', { hasText: 'em vigor' })).toHaveCount(0);
  });
});

test.describe('Semáforo: o erro da pesquisa não fica embaixo do botão "Dar feedback"', () => {
  // Revisão do B1: o erro encostava no pé da janela, onde fica o botão fixo "Dar feedback". No PR K, o erro fica embaixo
  // de cada pergunta, e o foco vai para a primeira sem resposta.
  for (const largura of [360, 768]) {
    test(`pesquisa recusada a ${largura}px: o erro da pergunta fica à vista, sem o botão por cima`, async ({ page, baseURL }) => {
      const rede = vigiarRede(page, baseURL);
      await entrar(page, 'superusuario', largura);
      await page.goto('/integra/semaforo/pesquisa');
      expect(await verificarTela(page, { marco: 'Pesquisa de satisfação no celular' }, rede)).toEqual([]);
      await abrirPesquisa(page);
      const ultima = page.locator('main#main').getByText('Falta responder esta pergunta.').first();
      await expect
        .poll(() =>
          ultima.evaluate((el) => {
            const r = el.getBoundingClientRect();
            const alvo = document.elementFromPoint(r.right - 2, r.bottom - 2);
            return alvo === null ? 'fora da janela' : el.contains(alvo) ? 'à vista' : `coberta por ${alvo.tagName} ${alvo.textContent ?? ''}`;
          }),
        )
        .toBe('à vista');
    });
  }
});

test.describe('Semáforo: a pesquisa no celular estreito (Tela 10)', () => {
  // WCAG 1.4.10: a 320 px, os 6 botões de 44 px da linha da nota (304 px) não cabiam nos 238 px do celular e se cruzavam
  // sem rolar a página. A medida é das caixas.
  for (const largura of [320, 360]) {
    test(`a ${largura}px, os botões de 0 a 10 não se cruzam`, async ({ page, baseURL }) => {
      const rede = vigiarRede(page, baseURL);
      await entrar(page, 'superusuario', largura);
      await page.goto('/integra/semaforo/pesquisa');
      expect(await verificarTela(page, { marco: 'Pesquisa de satisfação no celular' }, rede)).toEqual([]);
      await abrirNotaDaPesquisa(page);
      const caixas = await page
        .locator('main#main')
        .getByRole('group', { name: /recomendaria/ })
        // O quadrado desenhado (o span), e não o label: o label fica na coluna, e o quadrado de 44 px passava dela.
        .locator('label > span')
        .evaluateAll((els) =>
          els.map((el) => {
            const r = el.getBoundingClientRect();
            return { nome: el.textContent ?? '', x: r.x, y: r.y, direita: r.right, baixo: r.bottom, largura: r.width };
          }),
        );
      expect(caixas).toHaveLength(11);
      const cruzam = caixas.flatMap((a, i) =>
        caixas
          .slice(i + 1)
          .filter((b) => a.x < b.direita && b.x < a.direita && a.y < b.baixo && b.y < a.baixo)
          .map((b) => `${a.nome} × ${b.nome}`),
      );
      expect(cruzam, 'botões da nota que se cruzam').toEqual([]);
      // WCAG 2.5.8 (AA): alvo de pelo menos 24 px.
      expect(Math.min(...caixas.map((c) => c.largura))).toBeGreaterThanOrEqual(24);
      const medicao = await medirAssentada(page);
      expect(temProblema(medicao), `[rolagem] pesquisa na nota @ ${largura}px — ${resumir(medicao)}`).toBe(false);
    });
  }

  // T10-01 e N45: depois de "Começar", o foco vai para a pergunta, e a faixa verde e a barra de progresso ficam à vista,
  // abaixo da faixa fixa "DADOS SIMULADOS" (a 360 px, o foco rolava a página e as escondia embaixo dela).
  test('a 360px, depois de "Começar", a faixa do celular e a barra de progresso ficam abaixo da faixa fixa', async ({ page, baseURL }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'superusuario', 360);
    // A altura do celular em que a revisão viu a faixa escondida (com 800 px, o campo já ficava à vista).
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/integra/semaforo/pesquisa');
    expect(await verificarTela(page, { marco: 'Pesquisa de satisfação no celular' }, rede)).toEqual([]);
    const main = page.locator('main#main');
    await main.getByLabel('Sua função').selectOption({ index: 1 });
    await main.getByRole('button', { name: 'Começar' }).click();
    await expect(main.getByRole('group', { name: /^Pergunta 1 de 6/ })).toBeFocused();
    const faixa = await main.getByRole('note').filter({ hasText: 'DADOS SIMULADOS' }).boundingBox();
    const doCelular = await main.getByText('Pesquisa da parceria', { exact: true }).boundingBox();
    expect(faixa).not.toBeNull();
    expect(doCelular).not.toBeNull();
    expect(doCelular!.y).toBeGreaterThanOrEqual(faixa!.y + faixa!.height);
  });
});

test.describe('Semáforo: o diálogo "Links da pesquisa" com o QR Code (N19)', () => {
  for (const largura of [320, 360, 1280]) {
    test(`a ${largura}px: sem rolagem, sem violação crítica e com o foco visível no link`, async ({ page, baseURL }) => {
      const rede = vigiarRede(page, baseURL);
      await entrar(page, 'superusuario', largura);
      await page.goto('/integra/semaforo/gestora');
      expect(await verificarTela(page, { marco: 'Painel da gestora de referência' }, rede)).toEqual([]);
      await abrirLinksComQr(page);
      const medicao = await medirAssentada(page);
      expect(temProblema(medicao), `[rolagem] diálogo dos links @ ${largura}px — ${resumir(medicao)}`).toBe(false);
      const dialogo = page.getByRole('dialog', { name: /^Links da pesquisa/ });
      const larguraDoDialogo = await dialogo.evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(larguraDoDialogo, 'rolagem horizontal dentro do diálogo').toBeLessThanOrEqual(0);
      const axe = await new AxeBuilder({ page }).include('.ant-modal').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
      const criticas = axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
      expect(criticas.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
      // WCAG 2.4.7: o diálogo fica fora de `.integra`; o contorno de 2 px vem das classes do próprio link.
      // O foco está no "QR Code" do primeiro link; o teclado volta até o "abrir o link" da mesma linha.
      const link = dialogo.getByRole('link', { name: /^abrir o link de / }).first();
      for (let i = 0; i < 4 && !(await link.evaluate((el) => el === document.activeElement)); i += 1) await page.keyboard.press('Shift+Tab');
      await expect(link).toBeFocused();
      expect(await link.evaluate((el) => getComputedStyle(el).outlineWidth)).toBe('2px');
      expect(await link.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('none');
    });
  }
});

/** A porta de cada perfil com barra (tabela 1.2) e o h1 dela. Quem abre o endereço direto entra com o perfil da porta. */
const PORTAS_DO_SEMAFORO: readonly TelaIntegra[] = [
  { path: '/integra/semaforo/comite', marco: 'Painel do Comitê de Satisfação' },
  { path: '/integra/semaforo/gestora', marco: 'Painel da gestora de referência' },
  { path: '/integra/semaforo/pedagogica', marco: 'Painel da gestora pedagógica' },
  { path: '/integra/semaforo/coordenador', marco: 'Painel do ciclo do coordenador' },
  { path: '/integra/semaforo/ocorrencia/nova', marco: 'Registro de ocorrência' },
  { path: '/integra/semaforo/rede', marco: 'Semáforo · visão geral da rede' },
];

test.describe('Semáforo: a barra verde numa linha só no computador, em todos os perfis (i4 p02 a p15)', () => {
  // A 1600 px, com o "Como ler" à direita, a barra da gestora pedagógica quebrava ("Municípios" numa 2ª linha): ele vai
  // ao lado só de 1700 px em diante (medido em 04/12).
  for (const tela of PORTAS_DO_SEMAFORO) {
    for (const largura of [1280, 1600, 1699, 1700, 1920]) {
      test(`${tela.path} a ${largura}px`, async ({ page, baseURL }) => {
        const rede = vigiarRede(page, baseURL);
        await entrar(page, 'superusuario', largura);
        await page.goto(tela.path);
        expect(await verificarTela(page, { marco: tela.marco }, rede)).toEqual([]);
        const topos = await page
          .getByRole('navigation', { name: 'Telas do Semáforo' })
          .getByRole('link')
          .evaluateAll((itens) => [...new Set(itens.map((a) => Math.round(a.getBoundingClientRect().top)))]);
        expect(topos, 'os itens do menu em mais de uma linha').toHaveLength(1);
      });
    }
  }
});

test.describe('Semáforo: o título e a caixa "Pergunta que a tela responde" no arranjo do desenho (G7)', () => {
  // A regra da caixa com ao menos 36% da linha (o título longo quebra, T9-01) vale só para as Telas 9 e 11
  // (`caixaAoLado`). Valendo para todas, a 1280 px o título do Comitê ia a 2 linhas ("Painel do Comitê de / Satisfação"),
  // e o i4 p02 tem 1 (revisão de 04/12). Nas outras, o título fica numa linha, e de 1280 px para cima a caixa encolhe até
  // 17rem para ficar à direita (a 1280, sobram 312 px ao lado do Comitê e da Tela 10 no Windows, e 286 ao lado da Tela 10
  // na fonte do Linux).
  const UMA_LINHA = [
    { path: '/integra/semaforo/comite', titulo: 'Painel do Comitê de Satisfação' },
    { path: '/integra/semaforo/gestora', titulo: 'Painel da gestora de referência' },
    { path: '/integra/semaforo/rede', titulo: 'Semáforo · visão geral da rede' },
    { path: '/integra/semaforo/pesquisa', titulo: 'Pesquisa de satisfação no celular' },
  ] as const;
  const CAIXA_AO_LADO = [
    { path: '/integra/semaforo/escuta/nova', titulo: 'Registro da reunião de escuta e do momento reservado', linhas: 2 },
    { path: '/integra/semaforo/configuracoes/parametros', titulo: 'Configurações · parâmetros do Semáforo', linhas: undefined },
  ] as const;
  const medir = async (page: Page, titulo: string) => {
    const h1 = page.getByRole('heading', { level: 1, name: titulo });
    await expect(h1).toBeVisible();
    const caixa = page.locator('main#main p').filter({ hasText: 'Pergunta que a tela responde:' }).first();
    const [t, c] = await Promise.all([h1.boundingBox(), caixa.boundingBox()]);
    return { linhas: await linhasDoTexto(h1), aoLado: c!.x >= t!.x + t!.width && c!.y < t!.y + t!.height };
  };
  for (const largura of [1280, 1440]) {
    for (const tela of UMA_LINHA) {
      test(`${tela.path} a ${largura}px: o título numa linha e a caixa à direita (i4 p02)`, async ({ page }) => {
        await entrar(page, 'superusuario', largura);
        await page.goto(tela.path);
        expect(await medir(page, tela.titulo)).toEqual({ linhas: 1, aoLado: true });
      });
    }
    for (const tela of CAIXA_AO_LADO) {
      test(`${tela.path} a ${largura}px: a caixa à direita do título (i4 p13 e p15)`, async ({ page }) => {
        await entrar(page, 'superusuario', largura);
        await page.goto(tela.path);
        const { linhas, aoLado } = await medir(page, tela.titulo);
        expect(aoLado, 'a caixa à direita do título').toBe(true);
        if (largura === 1280 && tela.linhas) expect(linhas, 'o título em 2 linhas (T9-01)').toBe(tela.linhas);
      });
    }
  }
});

test.describe('Semáforo: a barra verde quebra linha no celular sem nada por cima (especificação de fidelidade, 4.2)', () => {
  // 320 px é o zoom de 400% no computador (WCAG 1.4.10). A medida de rolagem não pega um item que passa por baixo do
  // sino: ele fica dentro da barra. Por isso a medida aqui é das caixas.
  for (const tela of PORTAS_DO_SEMAFORO) {
    for (const largura of [320, 360]) {
      test(`${tela.path} a ${largura}px: o sino e o selo na 2ª linha, sem cobrir item do menu`, async ({ page, baseURL }) => {
        const rede = vigiarRede(page, baseURL);
        await entrar(page, 'superusuario', largura);
        await page.goto(tela.path);
        expect(await verificarTela(page, tela, rede)).toEqual([]);
        const barra = page.locator('main#main .sem-barra');
        const caixas = await barra.locator('nav a, button, .sem-selo').evaluateAll((els) =>
          els.map((el) => {
            const r = el.getBoundingClientRect();
            return { nome: el.textContent ?? '', x: r.x, y: r.y, direita: r.right, baixo: r.bottom };
          }),
        );
        const cruzam = caixas.flatMap((a, i) =>
          caixas
            .slice(i + 1)
            .filter((b) => a.x < b.direita && b.x < a.direita && a.y < b.baixo && b.y < a.baixo)
            .map((b) => `${a.nome} × ${b.nome}`),
        );
        expect(cruzam, 'caixas que se cruzam na barra').toEqual([]);
        const menu = await barra.getByRole('navigation', { name: 'Telas do Semáforo' }).boundingBox();
        const sino = await barra.getByRole('button', { name: /^Alertas/ }).boundingBox();
        expect(menu).not.toBeNull();
        expect(sino).not.toBeNull();
        expect(sino!.y, 'o sino desce para baixo do menu').toBeGreaterThanOrEqual(menu!.y + menu!.height);
        // Alvo de toque (WCAG 2.2, 2.5.8) só na barra: a regra pega o alvo coberto por outro, como o sino em cima do menu.
        const axe = await new AxeBuilder({ page }).include('main#main .sem-barra').withRules(['target-size']).analyze();
        expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
      });
    }
  }
});

test.describe('Tela 11: a Z2 e a Z3 não passam por baixo da Z4 e da Z5 perto de 1024 px (especificação de fidelidade, 4.2)', () => {
  // A medida de rolagem não pega uma zona que passa por baixo de outra (com `minmax(0, 2fr)`, a Z2 entrava 3 px na Z4 a
  // 1024 px e 25 px a 992 px): a medida aqui é das caixas, com os campos certos e com 6 erros embaixo deles.
  for (const largura of [992, 1024]) {
    test(`/integra/semaforo/configuracoes/parametros a ${largura}px: as zonas lado a lado, sem se cruzar`, async ({ page, baseURL }) => {
      const rede = vigiarRede(page, baseURL);
      await entrar(page, 'superusuario', largura);
      await page.goto('/integra/semaforo/configuracoes/parametros');
      expect(await verificarTela(page, { marco: 'Configurações · parâmetros do Semáforo' }, rede)).toEqual([]);
      for (const momento of ['sem erro', 'com 6 erros']) {
        if (momento === 'com 6 erros') await mostrarErrosDosParametros(page);
        const caixas = await page.locator('main#main form section[aria-labelledby]').evaluateAll((els) =>
          els.map((el) => {
            const r = el.getBoundingClientRect();
            return { nome: el.querySelector('h2')?.textContent ?? '', x: r.x, y: r.y, direita: r.right, baixo: r.bottom };
          }),
        );
        expect(caixas, momento).toHaveLength(4);
        const cruzam = caixas.flatMap((a, i) =>
          caixas
            .slice(i + 1)
            .filter((b) => a.x < b.direita && b.x < a.direita && a.y < b.baixo && b.y < a.baixo)
            .map((b) => `${a.nome} × ${b.nome}`),
        );
        expect(cruzam, `zonas que se cruzam, ${momento}`).toEqual([]);
        // O arranjo lado a lado do desenho, com os 16 px entre as colunas (`gap-4`).
        const faixas = caixas.find((c) => c.nome.includes('Faixas de cor'))!;
        const regras = caixas.find((c) => c.nome.includes('Regras do Semáforo'))!;
        expect(regras.y, `a Z4 ao lado da Z2, ${momento}`).toBeLessThan(faixas.baixo);
        expect(faixas.direita + 16, `o espaço entre as colunas, ${momento}`).toBeLessThanOrEqual(regras.x + 0.5);
        // D13: os 4 prazos do vermelho na mesma linha, também com os 4 errados (os erros vão numa linha embaixo deles).
        const topos = await page
          .locator('main#main input[id^="adm-vermelho_"]')
          .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().y)));
        expect(topos, `os 4 campos do vermelho, ${momento}`).toHaveLength(4);
        expect(new Set(topos).size, `os 4 campos do vermelho numa linha, ${momento}: ${topos.join(', ')}`).toBe(1);
      }
    });
  }

  // Com o espaçamento de texto da WCAG 1.4.12 ou a letra padrão do navegador em 20 px (1.4.4), a coluna da esquerda fica
  // mais larga que a metade da tela: a Z4 e a Z5 descem para baixo da Z2 e da Z3, sem a página rolar para o lado.
  const AJUSTES = {
    'espaçamento da WCAG 1.4.12': '* { letter-spacing: .12em !important; word-spacing: .16em !important; line-height: 1.5 !important; } p { margin-bottom: 2em !important; }',
    'letra de 20 px': 'html { font-size: 20px !important; }',
  } as const;
  for (const [ajuste, css] of Object.entries(AJUSTES)) {
    for (const largura of [992, 1024]) {
      test(`/integra/semaforo/configuracoes/parametros a ${largura}px com ${ajuste}: sem rolagem horizontal`, async ({ page, baseURL }) => {
        const rede = vigiarRede(page, baseURL);
        await entrar(page, 'superusuario', largura);
        await page.goto('/integra/semaforo/configuracoes/parametros');
        expect(await verificarTela(page, { marco: 'Configurações · parâmetros do Semáforo' }, rede)).toEqual([]);
        await page.addStyleTag({ content: css });
        const sobra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(sobra, 'px de rolagem horizontal').toBe(0);
      });
    }
  }

  // i4 p15: o nome do indicador em até 2 linhas, mais o selo "sugestão", com a Z4 e a Z5 à direita da Z2 e da Z3. A 1280
  // px, com 34% fixos, o Indicador tinha 131 px e "Média da pesquisa (escala de 1 a 4)" ocupava 3 linhas; de 1600 a
  // 1699 px, com o "Como ler" à direita, 128 px e 4 linhas, e a Z4 e a Z5 chegaram a descer (medido em 04/12).
  for (const largura of [1280, 1600, 1650, 1699, 1700]) {
    test(`/integra/semaforo/configuracoes/parametros a ${largura}px: o nome de cada indicador da Z2 em até 2 linhas, e a Z4 à direita`, async ({ page, baseURL }) => {
      const rede = vigiarRede(page, baseURL);
      await entrar(page, 'superusuario', largura);
      await page.goto('/integra/semaforo/configuracoes/parametros');
      expect(await verificarTela(page, { marco: 'Configurações · parâmetros do Semáforo' }, rede)).toEqual([]);
      const linhas = await page
        .locator('main#main')
        .getByRole('region', { name: /Faixas de cor dos indicadores/ })
        .locator('tbody th[scope="row"]')
        .evaluateAll((ths) =>
          ths.map((th) => {
            // Só o texto do nome (o primeiro nó), sem o selo.
            const intervalo = document.createRange();
            intervalo.selectNodeContents(th.firstChild!);
            return `${th.firstChild!.textContent}: ${new Set([...intervalo.getClientRects()].map((r) => Math.round(r.top))).size}`;
          }),
        );
      expect(linhas).toHaveLength(5);
      expect(linhas.filter((l) => !/: [12]$/.test(l)), 'nomes em mais de 2 linhas').toEqual([]);
      const main = page.locator('main#main');
      const z3 = await main.getByRole('region', { name: /Prazos/ }).boundingBox();
      const z4 = await main.getByRole('region', { name: /Regras do Semáforo/ }).boundingBox();
      expect(z4!.x, 'a Z4 à direita da Z3, como no desenho').toBeGreaterThan(z3!.x + z3!.width);
    });
  }
});

test.describe('Semáforo · Tela 5: foco visível no Mosaico | Lista e o nome do município inteiro no quadro', () => {
  test('o botão ativo do Mosaico | Lista mostra o contorno de foco de 2 px ao chegar por Tab (WCAG 2.4.7)', async ({ page, baseURL }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'superusuario', 1280);
    await page.goto('/integra/semaforo/rede');
    expect(await verificarTela(page, { marco: 'Semáforo · visão geral da rede' }, rede)).toEqual([]);
    const mosaico = page.locator('main#main').getByRole('group', { name: 'Ver a rede em' }).getByRole('button', { name: 'Mosaico' });
    let focado = false;
    for (let i = 0; i < 120 && !focado; i += 1) {
      await page.keyboard.press('Tab');
      focado = await mosaico.evaluate((el) => el === document.activeElement);
    }
    expect(focado, 'o Tab não chegou ao "Mosaico"').toBe(true);
    const contorno = await mosaico.evaluate((el) => {
      const s = getComputedStyle(el);
      // O grupo com overflow-hidden cortava o contorno: só sobrava 1 px na borda direita.
      return { estilo: s.outlineStyle, largura: s.outlineWidth, grupo: getComputedStyle(el.parentElement!).overflow };
    });
    expect(contorno).toEqual({ estilo: 'solid', largura: '2px', grupo: 'visible' });
  });

  test('"ver os N que faltam" mostra o mesmo contorno de foco dos quadros ao chegar por Tab', async ({ page, baseURL }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'superusuario', 1280);
    await page.goto('/integra/semaforo/rede');
    expect(await verificarTela(page, { marco: 'Semáforo · visão geral da rede' }, rede)).toEqual([]);
    const mais = page.locator('main#main').getByRole('region', { name: 'Encontros de balanço anual' }).getByRole('button', { name: /^ver os \d+ que faltam$/ });
    let focado = false;
    for (let i = 0; i < 150 && !focado; i += 1) {
      await page.keyboard.press('Tab');
      focado = await mais.evaluate((el) => el === document.activeElement);
    }
    expect(focado, 'o Tab não chegou ao "ver os N que faltam"').toBe(true);
    const contorno = await mais.evaluate((el) => {
      const s = getComputedStyle(el);
      return { estilo: s.outlineStyle, largura: s.outlineWidth, folga: s.outlineOffset };
    });
    expect(contorno).toEqual({ estilo: 'solid', largura: '2px', folga: '2px' });
  });

  // T5-09: o vermelho na hora que aguarda o Comitê põe a marca "Vermelho provisório…" no quadro (3 linhas). Só a linha
  // dele pode crescer: com `grid-auto-rows: 1fr`, os 88 quadros iam de 90 para 130 px. Os dados da semente não têm
  // provisório; a marca entra pelo DOM, com as mesmas classes do quadro.
  for (const largura of [360, 1280]) {
    test(`a ${largura}px, um quadro provisório não estica os quadros das outras linhas (T5-09)`, async ({ page, baseURL }) => {
      const rede = vigiarRede(page, baseURL);
      await entrar(page, 'superusuario', largura);
      await page.goto('/integra/semaforo/rede?todos=1');
      expect(await verificarTela(page, { marco: 'Semáforo · visão geral da rede' }, rede)).toEqual([]);
      // Comparado com a própria página, e não com um número: a altura dos quadros depende da fonte (Segoe UI no
      // Windows; outra na CI, em Ubuntu).
      const alturas = await page.locator('main#main ul.grid').evaluate((ul) => {
        const quadros = [...ul.querySelectorAll<HTMLElement>(':scope > li > a')];
        const topo = quadros[0]!.getBoundingClientRect().top;
        const outras = quadros.filter((q) => Math.abs(q.getBoundingClientRect().top - topo) > 1);
        const medir = () => outras.map((q) => Math.round(q.getBoundingClientRect().height));
        const antes = medir();
        const marca = document.createElement('span');
        marca.className = 'mt-1 block text-[13px] font-semibold';
        marca.textContent = 'Vermelho provisório desde 03/12: aguarda o Comitê';
        quadros[0]!.appendChild(marca);
        return { provisorio: quadros[0]!.getBoundingClientRect().height, antes, depois: medir() };
      });
      expect(alturas.antes.length).toBeGreaterThan(0);
      expect(alturas.depois).toEqual(alturas.antes);
      expect(alturas.provisorio).toBeGreaterThan(Math.max(...alturas.antes));
    });
  }

  // T5-10: "Felixlândia" / "-MG" acontecia a 820, 1100, 1280 e 1920 px, e a 320 em 6 quadros. 320 px é o zoom de 400%.
  // Também com o espaçamento de texto da WCAG 1.4.12: com o nome em `nowrap`, "Felixlândia-MG" e "Rondonópolis-MT"
  // empurravam a seta para cima do quadro vizinho (a 320 e a 1280 px).
  const ESPACAMENTO_1_4_12 = '* { letter-spacing: 0.12em !important; word-spacing: 0.16em !important; line-height: 1.5 !important; } p { margin-bottom: 2em !important; }';
  const casos = [
    ...[320, 360, 1280, 1920].map((largura) => ({ largura, espacamento: false })),
    ...[320, 1280].map((largura) => ({ largura, espacamento: true })),
  ];
  for (const { largura, espacamento } of casos) {
    test(`a ${largura}px${espacamento ? ', com o espaçamento da WCAG 1.4.12' : ''}, nenhum nome de quadro passa da borda do quadro${espacamento ? '' : ' nem quebra no meio da palavra (nem deixa a UF sozinha)'} (T5-10)`, async ({ page, baseURL }) => {
      const rede = vigiarRede(page, baseURL);
      await entrar(page, 'superusuario', largura);
      await page.goto('/integra/semaforo/rede?todos=1');
      expect(await verificarTela(page, { marco: 'Semáforo · visão geral da rede' }, rede)).toEqual([]);
      if (espacamento) await page.addStyleTag({ content: ESPACAMENTO_1_4_12 });
      const problemas = await page.locator('main#main ul.grid > li > a').evaluateAll(
        (quadros, comEspacamento) =>
          quadros.flatMap((quadro) => {
            const nome = quadro.querySelector('span.font-bold')!;
            const borda = quadro.getBoundingClientRect().right + 1;
            // O nome e a seta: nada passa da borda do quadro.
            const fora = [...quadro.querySelectorAll('span')].some((s) => s.getBoundingClientRect().right > borda);
            // Com o espaçamento, o nome pode quebrar no meio de uma palavra (caso extremo); sem ele, nenhuma palavra quebra
            // ("Horizont/e-CE"), e a UF, presa à última, não fica sozinha ("Felixlândia" / "-MG").
            let quebra = false;
            if (!comEspacamento) {
              const letras: { c: string; topo: number }[] = [];
              const andar = document.createTreeWalker(nome, NodeFilter.SHOW_TEXT);
              for (let no = andar.nextNode() as Text | null; no; no = andar.nextNode() as Text | null) {
                for (let i = 0; i < no.data.length; i += 1) {
                  // O word joiner (U+2060) não tem largura: fica fora da conta.
                  if (no.data.charCodeAt(i) === 0x2060) continue;
                  const faixa = document.createRange();
                  faixa.setStart(no, i);
                  faixa.setEnd(no, i + 1);
                  letras.push({ c: no.data[i]!, topo: Math.round(faixa.getBoundingClientRect().top) });
                }
              }
              quebra = letras.some((l, i) => i > 0 && l.c !== ' ' && letras[i - 1]!.c !== ' ' && l.topo !== letras[i - 1]!.topo);
            }
            // A seta fica na 1ª linha do nome, como no desenho, sempre que a palavra mais longa cabe com ela ao lado (o nome
            // de várias palavras quebra entre elas). Só desce quando nem a palavra mais longa cabe com ela (Indianópolis-MG).
            let setaDesceu = false;
            const seta = quadro.querySelector('span.ml-auto');
            if (seta && !comEspacamento) {
              const linha = nome.parentElement!.getBoundingClientRect().width;
              const palavras = (nome.textContent ?? '').replace(/⁠/g, '').split(' ');
              const medida = document.createElement('span');
              medida.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap';
              nome.appendChild(medida);
              const maior = Math.max(...palavras.map((p) => ((medida.textContent = p), medida.getBoundingClientRect().width)));
              medida.remove();
              const cabe = maior + 4 + seta.getBoundingClientRect().width <= linha;
              setaDesceu = cabe && seta.getBoundingClientRect().top > nome.getBoundingClientRect().top + 4;
            }
            return quebra || fora || setaDesceu
              ? [`${nome.textContent}${quebra ? ' (quebra no meio da palavra)' : ''}${fora ? ' (passa da borda)' : ''}${setaDesceu ? ' (seta fora da 1ª linha)' : ''}`]
              : [];
          }),
        espacamento,
      );
      expect(problemas).toEqual([]);
    });
  }

  // T5-02: no computador, os 6 filtros numa linha, como no desenho, na largura em que a prévia fica igual ao PDF (com o
  // Como ler ao lado). As listas de nome têm a largura de "Todas ▾"; de 1024 a ~1800 px, eles quebram em 2 linhas.
  test('a 1920px, os 6 filtros da Tela 5 ficam numa linha só (T5-02)', async ({ page, baseURL }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'superusuario', 1920);
    await page.goto('/integra/semaforo/rede');
    expect(await verificarTela(page, { marco: 'Semáforo · visão geral da rede' }, rede)).toEqual([]);
    const topos = await page.locator('main#main select[id^="rede-"]').evaluateAll((listas) => listas.map((l) => Math.round(l.getBoundingClientRect().top)));
    expect(topos).toHaveLength(6);
    expect(new Set(topos).size, `topos: ${topos.join(', ')}`).toBe(1);
  });
});

test.describe('Semáforo, Tela 4: "Ver tabela" leva à tabela, que abre no fim do cartão, longe do botão', () => {
  // No agrupamento por município, a tabela abria a 4.700 px do botão a 360 px, fora da janela: parecia que nada acontecia.
  for (const largura of [360, 1280]) {
    test(`zona 2 por município a ${largura}px: pelo teclado, a tabela fica na janela e com o foco`, async ({ page, baseURL }) => {
      const rede = vigiarRede(page, baseURL);
      await entrar(page, 'superusuario', largura);
      await page.goto('/integra/semaforo/indicadores');
      expect(await verificarTela(page, { marco: 'Indicadores para a SPE' }, rede)).toEqual([]);
      const zona = page.locator('main#main').getByRole('region', { name: /^Satisfação média por/ });
      await zona.getByRole('group', { name: 'Agrupar por' }).getByRole('button', { name: 'Município' }).click();
      await zona.getByRole('button', { name: 'Ver tabela' }).press('Enter');
      const tabela = zona.getByRole('table', { name: /^Satisfação média por município/ });
      await expect(tabela).toBeInViewport();
      await expect(tabela.locator('xpath=..')).toBeFocused();
    });
  }
});

test.describe('Tela 8: o responsável pelo encaminhamento com o nome mais longo da lista', () => {
  // 320 px é o zoom de 400% no computador (WCAG 1.4.10).
  for (const largura of [320, ...LARGURAS_INTEGRA]) {
    test(`a ${largura}px: "Presidente Tancredo Neves-BA" quebra a linha, sem rolagem dentro do campo (WCAG 1.4.10)`, async ({
      page,
      baseURL,
    }) => {
      const rede = vigiarRede(page, baseURL);
      await entrar(page, 'superusuario', largura);
      await page.goto('/integra/semaforo/ocorrencia/nova');
      expect(await verificarTela(page, { marco: 'Registro de ocorrência' }, rede)).toEqual([]);
      const main = page.locator('main#main');
      await main.getByLabel('Município', { exact: true }).fill('Presidente Tancredo Neves-BA');
      const responsavel = main.getByLabel('Responsável pelo encaminhamento');
      await expect(responsavel).toHaveText('Gestora de referência de Presidente Tancredo Neves-BA');
      const campo = await responsavel.evaluate((el) => ({ rola: el.scrollWidth, cabe: el.clientWidth }));
      expect(campo.rola, 'o nome fica cortado dentro do campo').toBeLessThanOrEqual(campo.cabe);
    });
  }
});

test.describe('Semáforo, Tela 4: com as tabelas abertas, sem rolagem a 320 px e com o espaçamento de texto (WCAG 1.4.10 e 1.4.12)', () => {
  // A 320 px (zoom de 400%), a trilha `auto` da grade das zonas 2 e 3 crescia com a tabela aberta (324/320). Com o
  // espaçamento de texto da 1.4.12, "Respostas" e "Ciclo 1 · 2026" passavam da coluna (388/360).
  const ESPACAMENTO =
    '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important } p { margin-bottom: 2em !important }';
  for (const [largura, espacamento] of [
    [320, false],
    [320, true],
    [360, true],
  ] as const) {
    test(`/integra/semaforo/indicadores a ${largura}px${espacamento ? ' com o espaçamento de texto' : ''}`, async ({ page, baseURL }) => {
      const rede = vigiarRede(page, baseURL);
      await entrar(page, 'superusuario', largura);
      await page.goto('/integra/semaforo/indicadores');
      expect(await verificarTela(page, { marco: 'Indicadores para a SPE' }, rede)).toEqual([]);
      if (espacamento) await page.addStyleTag({ content: ESPACAMENTO });
      await abrirTabelasDaTela4(page);
      const [rolagem, janela] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
      // Só a página: abaixo de 360 px, o "Respostas" e o "Ocorrências" inteiros ficam só para o leitor de tela (`sr-only`), e
      // o `medirAssentada` os contaria como corte.
      expect(rolagem, `documento ${rolagem}/${janela}`).toBeLessThanOrEqual(janela);
    });
  }
});

test.describe('Semáforo: a Ficha de um município vermelho (Horizonte-CE)', () => {
  // A 320 px, com o espaçamento de texto da 1.4.12, o selo "a cada 15 dias" da Z5 passava da borda (330/320).
  test('a 320px, com o espaçamento de texto da WCAG 1.4.12, sem rolagem horizontal', async ({ page, baseURL }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'superusuario', 320);
    await page.goto(`/integra/semaforo/municipio/${MUNICIPIO_VERMELHO}`);
    expect(await verificarTela(page, { marco: 'Ficha do município' }, rede)).toEqual([]);
    await page.addStyleTag({
      content: '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important } p { margin-bottom: 2em !important }',
    });
    const [rolagem, janela] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    expect(rolagem, `documento ${rolagem}/${janela}`).toBeLessThanOrEqual(janela);
  });
});

test.describe('Semáforo: a Ficha da gestora de referência no celular, com as ações na linha expandida', () => {
  // Abaixo de 1600 px, as "Ações da gestora" vão para a linha expandida. O "Rever para reclamação" (o botão mais largo)
  // só aparece numa leve do ciclo atual, e a medida da Ficha na lista acima não abre a linha nem usa este perfil.
  for (const largura of [320, 360]) {
    test(`a ${largura}px: a linha expandida de uma leve cabe na tabela, sem rolagem (WCAG 1.4.10)`, async ({ page, baseURL }) => {
      const rede = vigiarRede(page, baseURL);
      await entrar(page, 'superusuario', largura);
      await page.goto('/integra/semaforo/gestora');
      expect(await verificarTela(page, { marco: 'Painel da gestora de referência' }, rede)).toEqual([]);
      const main = page.locator('main#main');
      // A Tela 8 sem trocar o perfil, pela navegação do próprio app (como o voltar do navegador): abrir o endereço
      // direto entra com o perfil da porta, o Relacionamento.
      await page.evaluate(() => {
        history.pushState(null, '', '/integra/semaforo/ocorrencia/nova');
        dispatchEvent(new PopStateEvent('popstate'));
      });
      await expect(main.getByRole('heading', { level: 1, name: 'Registro de ocorrência' })).toBeVisible();
      await main.getByLabel('Município', { exact: true }).fill('Sobral-CE');
      await main.getByRole('radio', { name: 'Leve' }).check();
      await main.getByLabel('Origem').selectOption('distribuidor');
      await main.getByLabel('Descrição').fill('Pediu para remarcar a formação.');
      await main.getByRole('button', { name: 'Registrar ocorrência' }).click();
      await main.getByRole('status', { name: 'Registro da ocorrência' }).getByRole('link', { name: 'Sobral-CE' }).click();
      await expect(main.getByRole('heading', { level: 1, name: 'Ficha do município' })).toBeVisible();
      const secao = main.getByRole('tabpanel');
      const expandir = secao.getByRole('button', { name: /^Expandir linha/ });
      for (let i = await expandir.count(); i > 0; i -= 1) await expandir.first().click();
      await expect(secao.getByRole('button', { name: /^Rever para reclamação/ }).first()).toBeVisible();
      const tabela = await secao.locator('.ant-table-content').first().evaluate((el) => ({ rola: el.scrollWidth, cabe: el.clientWidth }));
      expect(tabela.rola, 'a tabela de ocorrências rola na horizontal').toBeLessThanOrEqual(tabela.cabe);
      const medicao = await medirAssentada(page);
      expect(temProblema(medicao), `[rolagem] Ficha da gestora @ ${largura}px — ${resumir(medicao)}`).toBe(false);
    });
  }
});

test.describe('Semáforo · Tela 1: as 3 colunas e a decisão no arranjo do desenho (A6 e 4.2)', () => {
  const MARCO_COMITE = { marco: 'Painel do Comitê de Satisfação' };

  async function caixas(page: Page) {
    const main = page.locator('main#main');
    const colunas = await Promise.all(
      ['Vermelho', 'Amarelo', 'Verde'].map(async (cor) => (await main.getByRole('region', { name: new RegExp(`^${cor} · \\d+$`) }).boundingBox())!),
    );
    const z6 = main.getByRole('region', { name: /^Decisão · / });
    const decisao = (await z6.count()) > 0 ? await z6.boundingBox() : null;
    return { colunas, decisao };
  }

  for (const largura of [1280, 1024]) {
    test(`${largura}px: a decisão ao lado das 3 colunas, como no desenho`, async ({ page, baseURL }) => {
      const rede = vigiarRede(page, baseURL);
      await entrar(page, 'superusuario', largura);
      await page.goto('/integra/semaforo/comite');
      expect(await verificarTela(page, MARCO_COMITE, rede)).toEqual([]);
      const { colunas, decisao } = await caixas(page);
      expect(new Set(colunas.map((c) => Math.round(c.y))).size, 'as 3 colunas na mesma linha').toBe(1);
      expect(decisao).not.toBeNull();
      expect(decisao!.x, 'a decisão à direita da coluna verde').toBeGreaterThanOrEqual(colunas[2]!.x + colunas[2]!.width);
      // A Z6 começa na altura do título da Z4, que cobre só as 3 colunas, como no desenho.
      const main = page.locator('main#main');
      const titulo = (await main.locator('#comite-fila').boundingBox())!;
      // `soft`: as medidas do arranjo saem todas no relatório, e não só a primeira que falhar.
      expect.soft(Math.abs(decisao!.y - titulo.y), 'a decisão na altura do título da Z4').toBeLessThan(15);
      expect.soft(titulo.x + titulo.width, 'o título da Z4 só sobre as colunas').toBeLessThanOrEqual(decisao!.x);
      // 4.2: "Filtros: em linha" a 1024 e a 1280 (o "Exportar" pode descer a 1024).
      const filtros = await page.locator('main#main select[id^="comite-filtro-"]').evaluateAll((els) =>
        els.map((el) => Math.round(el.getBoundingClientRect().y)),
      );
      expect(filtros).toHaveLength(5);
      expect(new Set(filtros).size, 'os 5 filtros na mesma linha').toBe(1);
      if (largura === 1280) {
        // A 1280, o "Exportar" fica na linha dos filtros, à direita, como no desenho.
        const cor = (await main.locator('#comite-filtro-cor').boundingBox())!;
        const exportar = (await main.getByText(/^Exportar:/).boundingBox())!;
        // Pelo centro: a lista tem 40 px de altura, e o texto, centrado nela, uns 20.
        const centro = (c: { y: number; height: number }) => c.y + c.height / 2;
        expect.soft(Math.abs(centro(exportar) - centro(cor)), 'o "Exportar" na linha dos filtros').toBeLessThan(10);
      }
      // Na Z6, cada indicador numa linha só: a pílula ("1 reclamação · vermelho") fica ao lado do rótulo, e não embaixo.
      const linhas = await main
        .getByRole('list', { name: 'Indicadores' })
        .locator('li')
        .evaluateAll((els) =>
          els.map((li) => {
            const [rotulo, valor] = [...li.children].map((c) => c.getBoundingClientRect());
            return { nome: li.textContent ?? '', valorTopo: valor!.top, rotuloBaixo: rotulo!.bottom };
          }),
        );
      expect(linhas).toHaveLength(5);
      for (const l of linhas) expect.soft(l.valorTopo, `"${l.nome}" numa linha só`).toBeLessThan(l.rotuloBaixo);
    });
  }

  test('1280px: o filtro escolhido mostra o nome inteiro, e não "PRIMEIRC"', async ({ page, baseURL }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'superusuario', 1280);
    await page.goto('/integra/semaforo/comite');
    expect(await verificarTela(page, MARCO_COMITE, rede)).toEqual([]);
    const main = page.locator('main#main');
    for (const [rotulo, nome] of [
      ['Projeto', 'PRIMEIROS PASSOS'],
      ['Coordenador', 'Rosimeire Cavalcante'],
    ] as const) {
      const lista = main.getByRole('combobox', { name: rotulo });
      await lista.selectOption({ label: nome });
      const { texto, util } = await lista.evaluate((el: HTMLSelectElement) => {
        const estilo = getComputedStyle(el);
        const regua = document.createElement('canvas').getContext('2d')!;
        regua.font = estilo.font;
        return {
          texto: regua.measureText(el.selectedOptions[0]!.text).width,
          util: el.clientWidth - parseFloat(estilo.paddingLeft) - parseFloat(estilo.paddingRight),
        };
      });
      expect(util, `a lista "${rotulo}" mostra "${nome}" inteiro`).toBeGreaterThanOrEqual(texto);
    }
  });

  test('1366x650 (notebook): a decisão fica inteira, sem rolar por dentro, com o "Confirmar cor" dentro dela', async ({ page, baseURL }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'superusuario', 1366);
    await page.setViewportSize({ width: 1366, height: 650 });
    await page.goto('/integra/semaforo/comite');
    expect(await verificarTela(page, MARCO_COMITE, rede)).toEqual([]);
    // A demonstração abre em consolidação (PR D): a SPE confere e abre o Comitê, e a decisão ganha o "Confirmar cor".
    await page.locator('main#main').getByRole('button', { name: 'Conferi: abrir o Comitê' }).click();
    const z6 = page.locator('main#main').getByRole('region', { name: /^Decisão · / });
    expect(await z6.evaluate((el) => el.scrollHeight > el.clientHeight + 1), 'a decisão não rola por dentro').toBe(false);
    const botao = z6.getByRole('button', { name: 'Confirmar cor' });
    await botao.scrollIntoViewIfNeeded();
    const caixaZ6 = (await z6.boundingBox())!;
    const caixaBotao = (await botao.boundingBox())!;
    expect(caixaBotao.y + caixaBotao.height, 'o botão dentro da decisão').toBeLessThanOrEqual(caixaZ6.y + caixaZ6.height);
    expect(caixaBotao.y).toBeGreaterThanOrEqual(0);
    expect(caixaBotao.y + caixaBotao.height, 'o botão inteiro na tela').toBeLessThanOrEqual(650);
  });

  // 1280x800, o notebook mais comum: a decisão com o erro da justificativa passa da tela e rola por dentro; a 820, cabe.
  // A 760 px, a menor altura com a decisão presa, é o caso mais apertado.
  for (const altura of [760, 800, 820]) {
    test(`1280x${altura}: a decisão presa ao rolar mostra o "Confirmar cor" inteiro, também com o erro da justificativa`, async ({ page, baseURL }) => {
      const rede = vigiarRede(page, baseURL);
      await entrar(page, 'superusuario', 1280);
      await page.setViewportSize({ width: 1280, height: altura });
      await page.goto('/integra/semaforo/comite');
      expect(await verificarTela(page, MARCO_COMITE, rede)).toEqual([]);
      const main = page.locator('main#main');
      // A demonstração abre em consolidação (PR D): a SPE confere e abre o Comitê.
      await main.getByRole('button', { name: 'Conferi: abrir o Comitê' }).click();
      // A coluna Verde inteira e um cartão no meio dela: a página rola, e a decisão fica presa no topo (com o último
      // cartão, a página ia ao fim da grade, e a decisão se soltava).
      const verde = main.getByRole('region', { name: /^Verde · \d+$/ });
      await verde.getByRole('button', { name: /^\+ \d+ municípios?$/ }).click();
      const cartoes = verde.getByRole('button', { name: /-[A-Z]{2} / });
      await cartoes.nth(Math.floor((await cartoes.count()) / 2)).click();
      const z6 = main.getByRole('region', { name: /^Decisão · / });
      await z6.getByRole('radio', { name: 'Vermelho' }).check();
      const botao = z6.getByRole('button', { name: 'Confirmar cor' });
      await botao.click();
      await expect(z6.getByText(/justificativa/i).first()).toBeVisible();
      expect(await z6.evaluate((el) => getComputedStyle(el).position), 'a decisão presa ao rolar').toBe('sticky');
      await botao.scrollIntoViewIfNeeded();
      expect(Math.round(await z6.evaluate((el) => el.getBoundingClientRect().top)), 'a decisão presa no topo').toBe(72);
      const caixa = await botao.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { topo: r.top, baixo: r.bottom, tela: window.innerHeight };
      });
      expect(caixa.topo).toBeGreaterThanOrEqual(0);
      expect(caixa.baixo, 'o "Confirmar cor" inteiro na tela').toBeLessThanOrEqual(caixa.tela);
      // O botão fixo "Dar feedback" não cobre o "Confirmar cor": as 4 pontas e o meio dos lados à vista (WCAG 2.4.11).
      const cobertos = await botao.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return [r.left + 4, r.right - 4].flatMap((x) =>
          [r.top + 2, r.top + r.height / 2, r.bottom - 2]
            .filter((y) => {
              const topo = document.elementFromPoint(x, y);
              return !(topo === el || el.contains(topo));
            })
            .map((y) => `${Math.round(x)},${Math.round(y)}`),
        );
      });
      expect(cobertos, 'pontos do "Confirmar cor" cobertos').toEqual([]);
    });
  }

  test('1280x800: o foco do "PDF" (Exportar) não fica embaixo do botão fixo "Dar feedback"', async ({ page, baseURL }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'superusuario', 1280);
    await page.goto('/integra/semaforo/comite');
    expect(await verificarTela(page, MARCO_COMITE, rede)).toEqual([]);
    const main = page.locator('main#main');
    await main.getByRole('combobox', { name: 'Cor' }).focus();
    await page.keyboard.press('Tab');
    const pdf = main.getByRole('button', { name: 'PDF' });
    await expect(pdf).toBeFocused();
    const coberto = await pdf.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const topo = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !(topo === el || el.contains(topo));
    });
    expect(coberto, 'o centro do "PDF" à vista').toBe(false);
  });

  test('N1: o PDF do "Exportar" leva todos os municípios do recorte, sem o "+ N municípios"', async ({ page, baseURL }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'superusuario', 1280);
    await page.goto('/integra/semaforo/comite');
    expect(await verificarTela(page, MARCO_COMITE, rede)).toEqual([]);
    const main = page.locator('main#main');
    const fila = main.getByRole('region', { name: 'Municípios agrupados pela cor sugerida' });
    const cartoes = fila.getByRole('button', { name: /-[A-Z]{2} / });
    // 3 + 3 + 2: com o B6, a sugerida segue as 5 regras do V3 em consolidação, e o vermelho tem só 2 municípios.
    await expect(cartoes).toHaveCount(8);
    await page.emulateMedia({ media: 'print' });
    await expect(cartoes).toHaveCount(88);
    await expect(fila.getByRole('button', { name: /^\+ \d+ municípios?$/ })).toHaveCount(0);
    // A fila quebra de folha (sem isso, ela pulava para a folha seguinte e deixava uma quase em branco).
    expect(await fila.evaluate((el) => getComputedStyle(el).breakInside)).toBe('auto');
  });

  test('768px: as 3 colunas lado a lado e a decisão embaixo delas', async ({ page, baseURL }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'superusuario', 768);
    await page.goto('/integra/semaforo/comite');
    expect(await verificarTela(page, MARCO_COMITE, rede)).toEqual([]);
    const { colunas, decisao } = await caixas(page);
    expect(new Set(colunas.map((c) => Math.round(c.y))).size, 'as 3 colunas na mesma linha').toBe(1);
    expect(decisao!.y).toBeGreaterThanOrEqual(Math.max(...colunas.map((c) => c.y + c.height)));
  });

  test('1280px: escolher um cartão longe do topo não leva a página de volta ao começo; a decisão fica presa ao lado', async ({
    page,
    baseURL,
  }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'superusuario', 1280);
    await page.goto('/integra/semaforo/comite');
    expect(await verificarTela(page, MARCO_COMITE, rede)).toEqual([]);
    const main = page.locator('main#main');
    const verde = main.getByRole('region', { name: /^Verde · \d+$/ });
    await verde.getByRole('button', { name: /^\+ \d+ municípios$/ }).click();
    const longe = verde.getByRole('button', { name: /-[A-Z]{2} / }).nth(40);
    await longe.scrollIntoViewIfNeeded();
    await longe.focus();
    const antes = await page.evaluate(() => window.scrollY);
    expect(antes, 'o cartão escolhido fica longe do topo').toBeGreaterThan(1000);
    await page.keyboard.press('Enter');
    await expect(main.getByRole('heading', { level: 3, name: /^Decisão · / })).toBeFocused();
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - antes), 'a página não pula').toBeLessThan(50);
    const decisao = (await main.getByRole('region', { name: /^Decisão · / }).boundingBox())!;
    expect(decisao.y, 'a decisão à vista').toBeGreaterThanOrEqual(0);
    expect(decisao.y).toBeLessThan(800);
  });

  test('320px (zoom de 400%): a faixa do vermelho imediato e o "Convocar Comitê extraordinário" cabem', async ({ page, baseURL }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'superusuario', 320);
    await page.goto('/integra/semaforo/comite');
    expect(await verificarTela(page, MARCO_COMITE, rede)).toEqual([]);
    const main = page.locator('main#main');
    const faixa = (await main.locator('[data-zona="5"]').boundingBox())!;
    const botao = (await main.getByRole('button', { name: 'Convocar Comitê extraordinário' }).boundingBox())!;
    expect(botao.x).toBeGreaterThanOrEqual(faixa.x);
    expect(botao.x + botao.width, 'o botão dentro da faixa').toBeLessThanOrEqual(faixa.x + faixa.width);
    const medicao = await medirAssentada(page);
    expect(temProblema(medicao), `[rolagem] comite @ 320px — ${resumir(medicao)}`).toBe(false);
    const axe = await new AxeBuilder({ page }).include('main#main [data-zona="5"]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious').map((v) => v.id)).toEqual([]);
    // O "5" fica ao lado do texto, como nas zonas 1 a 4, e não sozinho numa linha.
    const bolinha = (await main.locator('[data-zona="5"] span[aria-hidden="true"]').first().boundingBox())!;
    const texto = (await main.locator('[data-zona="5"] p').boundingBox())!;
    expect(Math.abs(bolinha.y - texto.y), 'o "5" na linha do texto').toBeLessThan(10);
  });

  test('360px: uma coluna; a decisão abre logo abaixo do cartão escolhido e recebe o foco', async ({ page, baseURL }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'superusuario', 360);
    await page.goto('/integra/semaforo/comite');
    expect(await verificarTela(page, MARCO_COMITE, rede)).toEqual([]);
    const main = page.locator('main#main');
    const { colunas } = await caixas(page);
    expect(new Set(colunas.map((c) => Math.round(c.x))).size, 'uma coluna só').toBe(1);
    expect(colunas[1]!.y).toBeGreaterThan(colunas[0]!.y);
    expect(colunas[2]!.y).toBeGreaterThan(colunas[1]!.y);
    await expect(main.getByRole('region', { name: /^Decisão · / })).toHaveCount(0);

    const cartao = main.getByRole('region', { name: /^Vermelho · \d+$/ }).getByRole('button').nth(1);
    await cartao.click();
    // Dentro da coluna (h3), o título da decisão é h4.
    await expect(main.getByRole('heading', { level: 4, name: /^Decisão · / })).toBeFocused();
    const doCartao = (await cartao.boundingBox())!;
    const decisao = (await main.getByRole('region', { name: /^Decisão · / }).boundingBox())!;
    expect(decisao.y).toBeGreaterThanOrEqual(doCartao.y + doCartao.height);
    expect(decisao.y - (doCartao.y + doCartao.height), 'logo abaixo do cartão').toBeLessThan(24);
  });
});

test.describe('Semáforo · Tela 1: de volta da Ficha, o lugar na fila (N4)', () => {
  for (const largura of [1280, 360]) {
    test(`${largura}px: "Voltar ao Comitê" e o "voltar" do navegador levam ao cartão escolhido, com o foco nele`, async ({
      page,
      baseURL,
    }) => {
      const rede = vigiarRede(page, baseURL);
      await entrar(page, 'superusuario', largura);
      await page.goto('/integra/semaforo/comite');
      expect(await verificarTela(page, { marco: 'Painel do Comitê de Satisfação' }, rede)).toEqual([]);
      const main = page.locator('main#main');
      const verde = main.getByRole('region', { name: /^Verde · \d+$/ });
      await verde.getByRole('button', { name: /^\+ \d+ municípios$/ }).click();
      const longe = verde.getByRole('button', { name: /-[A-Z]{2} / }).nth(40);
      const id = (await longe.getAttribute('id'))!;
      await longe.click();
      expect(await page.evaluate(() => window.scrollY), 'o cartão escolhido fica longe do topo').toBeGreaterThan(1000);
      const cartao = main.locator(`#${id}`);
      const fichaCompleta = main.getByRole('region', { name: /^Decisão · / }).getByRole('link', { name: 'ficha completa' });

      await fichaCompleta.click();
      await main.getByRole('link', { name: 'Voltar ao Comitê' }).click();
      await expect(cartao).toBeFocused();
      await expect(cartao).toBeInViewport();

      await fichaCompleta.click();
      await expect(main.getByRole('link', { name: 'Voltar ao Comitê' })).toBeVisible();
      await page.goBack();
      await expect(cartao).toBeFocused();
      await expect(cartao).toBeInViewport();
    });
  }
});

test.describe('Semáforo · Tela 1: a Z6 com o espaçamento de texto da WCAG 1.4.12', () => {
  const ESPACAMENTO_1_4_12 = '* { letter-spacing: 0.12em !important; word-spacing: 0.16em !important; line-height: 1.5 !important; } p { margin-bottom: 2em !important; }';
  // A 1024 px, "Ocorrências" (92 px com o espaçamento) passava 50 px do rótulo e encostava na pílula do valor; a 1280, o
  // texto cobria a pílula em 5 x 12 px (revisão de 04/12). O rótulo não encolhe abaixo da palavra mais longa: a pílula desce.
  for (const largura of [1024, 1280]) {
    test(`${largura}px: nenhum rótulo de indicador passa por cima do valor`, async ({ page, baseURL }) => {
      const rede = vigiarRede(page, baseURL);
      await entrar(page, 'superusuario', largura);
      await page.goto('/integra/semaforo/comite');
      expect(await verificarTela(page, { marco: 'Painel do Comitê de Satisfação' }, rede)).toEqual([]);
      // A decisão que abre com a tela (Ibaretama-CE): o valor de Ocorrências ("1 reclamação · vermelho imediato") é o mais longo.
      const indicadores = page.locator('main#main').getByRole('region', { name: /^Decisão · / }).getByRole('list', { name: 'Indicadores' });
      await expect(indicadores).toBeVisible();
      await page.addStyleTag({ content: ESPACAMENTO_1_4_12 });
      await expect(indicadores.getByRole('listitem')).toHaveCount(5);
      const cruzados = await indicadores.getByRole('listitem').evaluateAll((itens) =>
        itens.flatMap((item) => {
          const [rotulo, valor] = [...item.children];
          const pilula = valor!.getBoundingClientRect();
          const trecho = document.createRange();
          trecho.selectNodeContents(rotulo!);
          const cruza = [...trecho.getClientRects()].some(
            (r) => r.width > 0 && r.right > pilula.left + 0.5 && r.left < pilula.right - 0.5 && r.bottom > pilula.top + 0.5 && r.top < pilula.bottom - 0.5,
          );
          return cruza ? [rotulo!.textContent] : [];
        }),
      );
      expect(cruzados, 'rótulos por cima da pílula do valor').toEqual([]);
    });
  }
});

test.describe('Semáforo, Ficha aberta pelo Comitê (SPE): o "+" das Ocorrências mostra a Descrição inteira', () => {
  // Exceção registrada (pages.spec.md): com a Descrição cortada em 2 linhas, o "+" aparece para todos os
  // perfis e mostra o texto inteiro; o desenho (i4 p03) não tem o "+" para a SPE e a Líder.
  test('1280px: o "+" tem aria-expanded e abre o detalhe com a Descrição e o texto inteiro', async ({ page, baseURL }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'superusuario', 1280);
    await page.goto('/integra/semaforo/comite');
    expect(await verificarTela(page, { marco: 'Painel do Comitê de Satisfação' }, rede)).toEqual([]);
    const main = page.locator('main#main');
    await main.getByRole('region', { name: /^Decisão · / }).getByRole('link', { name: 'ficha completa' }).click();
    await expect(main.getByRole('heading', { level: 1, name: 'Ficha do município' })).toBeVisible();
    const tabela = main.getByRole('table', { name: 'Ocorrências' });
    const mais = tabela.getByRole('button', { name: /^Expandir linha de ocorrência/ }).first();
    await expect(mais).toHaveAttribute('aria-expanded', 'false');
    const inteira = (await mais.locator('xpath=ancestor::td[1]').locator('.line-clamp-2').textContent())!.trim();
    await mais.click();
    await expect(mais).toHaveAttribute('aria-expanded', 'true');
    const detalhe = tabela.locator('tr.ant-table-expanded-row').first();
    await expect(detalhe.getByText('Descrição', { exact: true })).toBeVisible();
    await expect(detalhe.getByText(inteira, { exact: true })).toBeVisible();
  });
});

/** As palavras partidas entre duas linhas dentro do alvo (o texto só para leitor de tela não conta). */
async function palavrasPartidas(alvo: Locator): Promise<string[]> {
  return alvo.evaluateAll((raizes) =>
    raizes.flatMap((raiz) => {
      const achadas: string[] = [];
      const textos = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT);
      for (let no = textos.nextNode(); no; no = textos.nextNode()) {
        const texto = no as Text;
        if (texto.parentElement?.closest('.sr-only')) continue;
        for (const palavra of texto.data.matchAll(/\S+/g)) {
          const trecho = document.createRange();
          trecho.setStart(texto, palavra.index);
          trecho.setEnd(texto, palavra.index + palavra[0].length);
          const linhas = new Set([...trecho.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)));
          if (linhas.size > 1) achadas.push(palavra[0]);
        }
      }
      return achadas;
    }),
  );
}

/**
 * As tabelas mais largas que o contêiner delas ou que o cartão (`section`) em volta. A página pode não rolar e a tabela
 * passar por baixo da zona ao lado (a Ficha a 1600 px) ou da borda do cartão (o cronograma da Tela 9).
 */
async function tabelasQueVazam(alvo: Locator): Promise<string[]> {
  return alvo.locator('table').evaluateAll((tabelas) =>
    tabelas.flatMap((tabela) => {
      const t = tabela.getBoundingClientRect();
      if (t.width === 0) return [];
      const bordas = [tabela.parentElement, tabela.closest('section')].flatMap((el) => (el ? [el.getBoundingClientRect().right] : []));
      const passa = Math.max(...bordas.map((direita) => t.right - direita));
      const nome = tabela.querySelector('caption')?.textContent ?? tabela.querySelector('th')?.textContent ?? '?';
      return passa > 0.5 ? [`${nome}: ${Math.round(passa)} px além da borda`] : [];
    }),
  );
}

test.describe('Semáforo, Ficha: as abas Ocorrências e Escutas sem palavra partida e sem tabela fora da Z4 (i4 p03 Z4)', () => {
  // A 1280 px, a Descrição tinha 63 px, e "Queixa sobre a aplicação" partia sílaba por sílaba ("Descriç|ão"). Com o "Como
  // ler" à direita, a Z4 fica mais estreita: a Descrição ficava com 0 px, a tabela passava 147 px por baixo da Z5 e
  // "Encaminhamentos" partia. A medida de rolagem não pega isso: a página não rola. A 1100 px, com o menu recolhido, a Z4
  // tem menos de 612 px e a Descrição vai para o "+" (medido em 04/12).
  // De 866 a 890 px, a Z5 vai ao lado e a Z4 fica com menos de 500 px: a Origem vai para o "+" (medido em 05/12).
  for (const largura of [866, 880, 1024, 1100, 1280, 1440, 1600, 1620, 1700, 1920]) {
    for (const aba of ['', '?aba=escutas']) {
      test(`a ${largura}px${aba ? ', aba Escutas' : ''}: nenhuma palavra partida e a tabela dentro da Z4`, async ({ page, baseURL }) => {
        const rede = vigiarRede(page, baseURL);
        await entrar(page, 'superusuario', largura);
        await page.goto(`/integra/semaforo/municipio/${MUNICIPIO_VERMELHO}${aba}`);
        expect(await verificarTela(page, { marco: 'Ficha do município' }, rede)).toEqual([]);
        const tabela = page.locator('main#main').getByRole('table', { name: aba ? 'Reuniões de escuta' : 'Ocorrências' });
        expect(await palavrasPartidas(tabela), 'palavras partidas entre duas linhas na tabela da Ficha').toEqual([]);
        expect(await tabelasQueVazam(page.locator('main#main').getByRole('region', { name: /Histórico do município$/ }))).toEqual([]);
        // i4 p03: as 6 abas da Z4 numa linha de 1280 px em diante (a 1600, com o "Como ler" à direita, "Histórico" descia).
        if (largura >= 1280) {
          const topos = await page.locator('main#main').getByRole('tab').evaluateAll((abas) => [...new Set(abas.map((a) => Math.round(a.getBoundingClientRect().top)))]);
          expect(topos, 'as abas da Z4 em mais de uma linha').toHaveLength(1);
        }
        // A Descrição das ocorrências na linha de 1280 px em diante (4.2); a 1024, com o menu lateral, ela fica no "+"
        // (exceção medida: a Z4 tem 539 px, e a Descrição ficaria com 73 px, menos que "complementar.").
        if (!aba && largura >= 1280) {
          const descricao = tabela.getByRole('columnheader', { name: 'Descrição' });
          await expect(descricao).toBeVisible();
          // i4 p03: a Descrição é a coluna mais larga. O "+" fica na célula dela, sem a coluna própria de 40 px, que o
          // desenho não tem: a 1280 px ela passou de 133 para 173 px (04/12).
          expect(await descricao.evaluate((th) => th.getBoundingClientRect().width), 'largura da Descrição').toBeGreaterThanOrEqual(160);
          // i4 p03: cada descrição em 1 linha; numa coluna estreita ela ia a 5 a 7. Na linha, até 2; o resto, no "+".
          // Mede a linha da tabela, e não o texto (o `line-clamp-2` já prende o texto em 2 linhas): 2 linhas de texto
          // mais o espaçamento da célula.
          const linhas = await tabela.locator('tbody tr.ant-table-row').evaluateAll((trs) =>
            trs.map((tr) => {
              const texto = tr.querySelector('.line-clamp-2');
              if (!texto) return { altura: 0, limite: 0, cortada: false };
              const celula = getComputedStyle(texto.closest('td')!);
              const limite = 2 * parseFloat(getComputedStyle(texto).lineHeight) + parseFloat(celula.paddingTop) + parseFloat(celula.paddingBottom) + 2;
              return { altura: tr.getBoundingClientRect().height, limite, cortada: texto.scrollHeight > texto.clientHeight + 1 };
            }),
          );
          expect(linhas.filter((l) => l.limite > 0).length, 'a Descrição cortada na linha').toBeGreaterThan(0);
          expect(linhas.filter((l) => l.altura > l.limite), 'linha da tabela com mais de 2 linhas de descrição').toEqual([]);
          // A 1280 px (a largura da foto do dono), a ocorrência longa é cortada de fato, e o texto inteiro aparece no "+".
          // Mais largo, ela cabe nas 2 linhas.
          if (largura !== 1280) return;
          const indiceCortada = linhas.findIndex((l) => l.cortada);
          expect(indiceCortada, 'nenhuma descrição cortada: a ficha não tem a ocorrência longa').toBeGreaterThanOrEqual(0);
          const linhaCortada = tabela.locator('tbody tr.ant-table-row').nth(indiceCortada);
          const inteira = (await linhaCortada.locator('.line-clamp-2').textContent())!.trim();
          await linhaCortada.getByRole('button', { name: /^Expandir linha de / }).click();
          const detalhe = tabela.locator('tr.ant-table-expanded-row').first();
          await expect(detalhe.getByText('Descrição', { exact: true })).toBeVisible();
          await expect(detalhe.getByText(inteira, { exact: true })).toBeVisible();
        }
      });
    }
  }
});

test.describe('Semáforo a 1600, 1700 e 1920 px (o "Como ler" à direita a partir de 1700, G8): sem palavra partida, sem tabela fora do cartão', () => {
  const ROTAS = [
    [`/integra/semaforo/municipio/${MUNICIPIO_VERMELHO}`, 'Ficha do município'],
    [`/integra/semaforo/municipio/${MUNICIPIO_VERMELHO}?aba=escutas`, 'Ficha do município'],
    ['/integra/semaforo/pedagogica', 'Painel da gestora pedagógica'],
    ['/integra/semaforo/pedagogica/relatorios', 'Relatórios do ciclo'],
    [`/integra/semaforo/escuta/nova?municipio=${MUNICIPIO_VERMELHO}`, 'Registro da reunião de escuta e do momento reservado'],
  ] as const;
  for (const largura of [1600, 1700, 1920]) {
    for (const [rota, marco] of ROTAS) {
      test(`${rota} a ${largura}px`, async ({ page, baseURL }) => {
        const rede = vigiarRede(page, baseURL);
        await entrar(page, 'superusuario', largura);
        await page.goto(rota);
        expect(await verificarTela(page, { marco }, rede)).toEqual([]);
        const main = page.locator('main#main');
        expect(await palavrasPartidas(main), 'palavras partidas entre duas linhas').toEqual([]);
        expect(await tabelasQueVazam(main), 'tabelas mais largas que o contêiner ou o cartão').toEqual([]);
        const medicao = await medirAssentada(page);
        expect(temProblema(medicao), `[rolagem] ${rota} @ ${largura}px — ${resumir(medicao)}`).toBe(false);
      });
    }
  }
});

/** O espaçamento de texto da WCAG 1.4.12. */
const ESPACAMENTO_DA_1_4_12 =
  '* { letter-spacing: 0.12em !important; word-spacing: 0.16em !important; line-height: 1.5 !important; } p { margin-bottom: 2em !important; }';

test.describe('Semáforo, Tela 9: a tabela "Confirmar o cronograma" dentro do cartão, também com o espaçamento da WCAG 1.4.12', () => {
  // Com "Visitas realizadas" presa numa linha, a tabela passava da borda verde do cartão (10 px a 320, 16 a 1024, 6 a
  // 1600) e, com o espaçamento da 1.4.12, a página rolava de lado (9 px a 360, 35 a 1024, 7 a 1280). Depois, com o
  // espaçamento, a página não rolava, mas a tabela passava da borda do cartão (20 px a 320, 27 a 1024, 17 a 1600).
  for (const largura of [320, 360, 768, 1024, 1280, 1600]) {
    test(`a ${largura}px`, async ({ page, baseURL }) => {
      const rede = vigiarRede(page, baseURL);
      await entrar(page, 'superusuario', largura);
      await page.goto(`/integra/semaforo/escuta/nova?municipio=${MUNICIPIO_VERMELHO}`);
      expect(await verificarTela(page, { marco: 'Registro da reunião de escuta e do momento reservado' }, rede)).toEqual([]);
      const cartao = page.locator('main#main').getByRole('region', { name: 'Confirmar o cronograma' });
      await expect(cartao.getByRole('columnheader', { name: 'Confirmado' })).toBeVisible();
      expect(await tabelasQueVazam(cartao), 'a tabela do cronograma passa da borda do cartão').toEqual([]);
      await page.addStyleTag({ content: ESPACAMENTO_DA_1_4_12 });
      const rola = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(rola, 'rolagem horizontal da página com o espaçamento da 1.4.12').toBe(0);
      expect(await tabelasQueVazam(cartao), 'a tabela do cronograma passa da borda do cartão com o espaçamento da 1.4.12').toEqual([]);
    });
  }

  // i4 p13: só "Formações previstas" e "Formações realizadas" quebram; as visitas ficam numa linha. A 1600 px, com o
  // "Como ler" à direita, a coluna dos rótulos tinha 88 px e as 2 visitas quebravam (medido em 04/12).
  for (const largura of [1280, 1440, 1600, 1650, 1700, 1920]) {
    test(`a ${largura}px: "Visitas previstas" e "Visitas realizadas" numa linha, como no desenho`, async ({ page, baseURL }) => {
      const rede = vigiarRede(page, baseURL);
      await entrar(page, 'superusuario', largura);
      await page.goto(`/integra/semaforo/escuta/nova?municipio=${MUNICIPIO_VERMELHO}`);
      expect(await verificarTela(page, { marco: 'Registro da reunião de escuta e do momento reservado' }, rede)).toEqual([]);
      const cartao = page.locator('main#main').getByRole('region', { name: 'Confirmar o cronograma' });
      for (const rotulo of ['Visitas previstas', 'Visitas realizadas']) {
        // Só as caixas do texto (`linhasDoTexto`): com a caixa do <span> em volta, "Visitas previstas" numa linha só dava 2
        // na fonte do Linux (medido em 05/12).
        expect(await linhasDoTexto(cartao.getByRole('rowheader', { name: rotulo })), `"${rotulo}" em linhas`).toBe(1);
      }
      // T9-06: de 1440 px em diante, "Formações / previstas" em 2 linhas e o campo Confirmado com ~100 px, como no desenho
      // (a 1600 px, o rótulo ficava numa linha e o campo com 56 px; revisão de 04/12).
      if (largura >= 1440) {
        expect(await linhasDoTexto(cartao.getByRole('rowheader', { name: 'Formações previstas' })), '"Formações previstas" em linhas').toBe(2);
        const campo = await cartao.getByRole('spinbutton').first().boundingBox();
        expect(campo!.width, 'largura do campo Confirmado').toBeGreaterThanOrEqual(90);
      }
      expect(await tabelasQueVazam(cartao), 'a tabela do cronograma passa da borda do cartão').toEqual([]);
      await page.addStyleTag({ content: ESPACAMENTO_DA_1_4_12 });
      expect(await tabelasQueVazam(cartao), 'a tabela do cronograma passa da borda do cartão com o espaçamento da 1.4.12').toEqual([]);
    });
  }
});

test.describe('Semáforo · Tela 1 no alto contraste do Windows (forced-colors)', () => {
  test('1280px: o "Publicar Semáforo" bloqueado e o cartão escolhido se distinguem sem as cores do desenho', async ({ page, baseURL }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'superusuario', 1280);
    await page.emulateMedia({ forcedColors: 'active' });
    await page.goto('/integra/semaforo/comite');
    expect(await verificarTela(page, { marco: 'Painel do Comitê de Satisfação' }, rede)).toEqual([]);
    const main = page.locator('main#main');
    // Em consolidação não há "Publicar" nem "Confirmar cor" (d3 p16): o Comitê abre com o "Conferi".
    await main.getByRole('button', { name: 'Conferi: abrir o Comitê' }).click();
    const cor = (sel: string, prop: 'color' | 'borderTopColor') =>
      main.locator(sel).first().evaluate((el, p) => getComputedStyle(el)[p], prop);
    const publicar = await cor('button[aria-disabled="true"]:has-text("Publicar Semáforo")', 'color');
    const confirmar = await main.getByRole('button', { name: 'Confirmar cor' }).evaluate((el) => getComputedStyle(el).color);
    expect(publicar, 'o "Publicar" bloqueado não tem a cor de um botão ativo').not.toBe(confirmar);
    const escolhido = await cor('.sem-comite button[aria-current="true"]', 'borderTopColor');
    const outro = await cor('.sem-comite button[id^="comite-cartao-"]:not([aria-current])', 'borderTopColor');
    expect(escolhido, 'o cartão escolhido tem outra borda').not.toBe(outro);
  });
});

test.describe('Semáforo, Ficha de um município verde: na Z5, o selo da periodicidade fica ao lado do nome (i4 p03)', () => {
  // "a cada ciclo (75 dias)" (motor1) é o selo mais longo da Z5. Com o nome em base de 8rem, ele descia para baixo de
  // "Reunião de escuta semestral" já a 1280 px na Ficha 1, verde; só deve descer quando nem a palavra mais longa do nome
  // cabe ao lado dele (a 320 px com o espaçamento da 1.4.12, no teste abaixo).
  for (const largura of [360, 1024, 1280]) {
    test(`a ${largura}px`, async ({ page, baseURL }) => {
      const rede = vigiarRede(page, baseURL);
      await entrar(page, 'superusuario', largura);
      await page.goto('/integra/semaforo/municipio/1');
      expect(await verificarTela(page, { marco: 'Ficha do município' }, rede)).toEqual([]);
      const linhas = page.locator('main#main li.flex-wrap');
      expect(await linhas.count(), 'linhas da Z5').toBeGreaterThan(0);
      const desceram = await linhas.evaluateAll((lis) =>
        lis.flatMap((li) => {
          const [nome, selo] = [...li.children];
          if (!nome || !selo) return [];
          const desce = selo.getBoundingClientRect().top - nome.getBoundingClientRect().top;
          return desce > 4 ? [`${li.textContent ?? ''} (${Math.round(desce)} px)`] : [];
        }),
      );
      expect(desceram, 'selo abaixo do nome').toEqual([]);
    });
  }
});

test.describe('Semáforo, Ficha: a Z5 no celular com o espaçamento da WCAG 1.4.12, sem rolagem horizontal', () => {
  // A 320 px, o selo "a cada 15 dias" passava da janela (10 px): ele desce para a linha de baixo quando não cabe.
  for (const largura of [320, 360]) {
    test(`a ${largura}px`, async ({ page, baseURL }) => {
      const rede = vigiarRede(page, baseURL);
      await entrar(page, 'superusuario', largura);
      await page.goto(`/integra/semaforo/municipio/${MUNICIPIO_VERMELHO}`);
      expect(await verificarTela(page, { marco: 'Ficha do município' }, rede)).toEqual([]);
      await page.addStyleTag({ content: ESPACAMENTO_DA_1_4_12 });
      const rola = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(rola, 'rolagem horizontal da página com o espaçamento da 1.4.12').toBe(0);
    });
  }
});

test.describe('Integra: a faixa presa no topo não cobre o destino de um link "#seção"', () => {
  for (const largura of [360, 1280]) {
    test(`índice do "Para validar" a ${largura}px: o título de destino fica abaixo da faixa`, async ({ page, baseURL }) => {
      const rede = vigiarRede(page, baseURL);
      await entrar(page, 'superusuario', largura);
      await page.goto('/integra/para-validar');
      expect(await verificarTela(page, { marco: 'Para validar no dia 21' }, rede)).toEqual([]);
      const main = page.locator('main#main');
      await main.getByRole('navigation', { name: 'Nesta página' }).getByRole('link', { name: 'De onde virá cada dado' }).click();
      const titulo = main.getByRole('heading', { level: 2, name: 'De onde virá cada dado' });
      await expect.poll(async () => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
      const faixa = await main.getByRole('note').filter({ hasText: 'DADOS SIMULADOS' }).boundingBox();
      const destino = await titulo.boundingBox();
      expect(faixa).not.toBeNull();
      expect(destino).not.toBeNull();
      expect(destino!.y).toBeGreaterThanOrEqual(faixa!.y + faixa!.height);
    });
  }
});

/** Quantas linhas o texto do elemento ocupa na tela. */
async function linhasDoTexto(alvo: Locator): Promise<number> {
  // Só as caixas dos textos: com o conteúdo inteiro, entra a caixa de um <span> em volta (o rótulo do cronograma da
  // Tela 9), que na fonte do Linux não começa na altura do texto e contava como mais uma linha (medido em 05/12).
  return alvo.evaluate((el) => {
    const tops = new Set<number>();
    const textos = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let no = textos.nextNode(); no; no = textos.nextNode()) {
      const trecho = document.createRange();
      trecho.selectNodeContents(no);
      for (const r of trecho.getClientRects()) if (r.width > 0) tops.add(Math.round(r.top));
    }
    return tops.size;
  });
}

/** Leva o foco por Tab até o alvo e confere o contorno: sólido, 2 px e 3:1 ou mais no branco (WCAG 1.4.11). */
async function conferirContornoPorTab(page: Page, alvo: Locator, nome: string): Promise<void> {
  let focado = false;
  for (let i = 0; i < 150 && !focado; i += 1) {
    await page.keyboard.press('Tab');
    focado = await alvo.evaluate((el) => el === document.activeElement);
  }
  expect(focado, `o Tab não chegou a ${nome}`).toBe(true);
  const contorno = await alvo.evaluate((el) => {
    const s = getComputedStyle(el);
    return { estilo: s.outlineStyle, largura: s.outlineWidth, cor: s.outlineColor };
  });
  expect(contorno.estilo).toBe('solid');
  expect(contorno.largura).toBe('2px');
  const [r, g, b] = (contorno.cor.match(/\d+/g) ?? []).map(Number) as [number, number, number];
  const canal = (c: number) => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
  const luminancia = 0.2126 * canal(r) + 0.7152 * canal(g) + 0.0722 * canal(b);
  expect(1.05 / (luminancia + 0.05), `contraste do contorno ${contorno.cor} no branco`).toBeGreaterThanOrEqual(3);
}

test.describe('Tela 6 (gestora pedagógica): a Z1 e a Z2 sem palavra partida e o foco dos botões visível', () => {
  // A 1024 px, a coluna "Por que observar" chegou a 61 px, com "Municí|pio" e "amarel|o" partidos (o menu lateral come
  // a largura). A medida de rolagem não pega isso: a palavra quebra dentro da célula. A 576 px, a tabela partia
  // "Coordenad|or"; de 992 a 1004 px, a Z1 partia "observações". De 1600 a 1699 px, com o "Como ler" à direita, o
  // motivo ficava com 90 a 122 px, em até 6 linhas, e a Z4 e a Z5 desciam: o "Como ler" vai ao lado só de 1700 px em
  // diante (medido em 04/12). De 1280 px em diante, a Z4 fica à direita da Z3 e as células da Z2, no alto (i4 p07).
  for (const largura of [576, 992, 1024, 1280, 1600, 1650, 1699, 1700]) {
    test(`a ${largura}px: nenhuma palavra partida na Z1 e na Z2; na tabela, "Por que observar" com 140 px ou mais e linhas baixas`, async ({ page, baseURL }) => {
      const rede = vigiarRede(page, baseURL);
      await entrar(page, 'superusuario', largura);
      await page.goto('/integra/semaforo/pedagogica');
      expect(await verificarTela(page, { marco: 'Painel da gestora pedagógica' }, rede)).toEqual([]);
      const main = page.locator('main#main');
      const z2 = main.getByRole('region', { name: /^Observações de formação a fazer/ });
      if (largura >= 1024) {
        const motivo = await z2.getByRole('columnheader', { name: 'Por que observar' }).boundingBox();
        expect(motivo).not.toBeNull();
        expect(motivo!.width).toBeGreaterThanOrEqual(140);
        const alturas = await z2.locator('tbody tr').evaluateAll((linhas) => linhas.map((l) => l.getBoundingClientRect().height));
        expect(alturas.length).toBeGreaterThan(0);
        // No desenho, 1 ou 2 linhas de texto; 3 linhas (~91 px) é o limite a 1280, com o menu lateral aberto.
        expect(Math.max(...alturas)).toBeLessThanOrEqual(92);
      }
      if (largura >= 1280) {
        const z3 = await main.getByRole('region', { name: /^Registro da observação/ }).boundingBox();
        const z4 = await main.getByRole('region', { name: /^Relatórios do ciclo/ }).boundingBox();
        expect(z4!.x, 'a Z4 à direita da Z3, como no desenho').toBeGreaterThan(z3!.x + z3!.width);
        const alinhamento = await z2.locator('tbody tr.ant-table-row td').evaluateAll((tds) => [...new Set(tds.map((td) => getComputedStyle(td).verticalAlign))]);
        expect(alinhamento, 'as células da Z2 no alto da linha').toEqual(['top']);
      }
      const zonas = main.getByRole('region', { name: /^(Meus projetos e coordenadores|Observações de formação a fazer)/ });
      expect(await zonas.count()).toBe(2);
      const partidas = await zonas.evaluateAll((celulas) =>
        celulas.flatMap((celula) => {
          const achadas: string[] = [];
          const textos = document.createTreeWalker(celula, NodeFilter.SHOW_TEXT);
          for (let no = textos.nextNode(); no; no = textos.nextNode()) {
            const texto = no as Text;
            for (const palavra of texto.data.matchAll(/\S+/g)) {
              const trecho = document.createRange();
              trecho.setStart(texto, palavra.index);
              trecho.setEnd(texto, palavra.index + palavra[0].length);
              const linhas = new Set([...trecho.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)));
              if (linhas.size > 1) achadas.push(palavra[0]);
            }
          }
          return achadas;
        }),
      );
      expect(partidas, 'palavras partidas entre duas linhas na Z1 e na Z2').toEqual([]);
    });
  }

  // i4 p07: a coluna do motivo é ~2,7 vezes a do Coordenador, e "Município em amarelo: observação no ciclo" cabe numa
  // linha. Sem largura no Coordenador, as duas dividiam o resto meio a meio, e o "ciclo" ia sozinho para a 2ª linha a
  // 1600 px (revisão de 04/12).
  for (const largura of [1600, 1920]) {
    test(`a ${largura}px: na Z2, o motivo "Município em amarelo: observação no ciclo" numa linha`, async ({ page, baseURL }) => {
      const rede = vigiarRede(page, baseURL);
      await entrar(page, 'superusuario', largura);
      await page.goto('/integra/semaforo/pedagogica');
      expect(await verificarTela(page, { marco: 'Painel da gestora pedagógica' }, rede)).toEqual([]);
      const z2 = page.locator('main#main').getByRole('region', { name: /^Observações de formação a fazer/ });
      const celulas = z2.locator('tbody td').filter({ hasText: /^Município em amarelo: observação no ciclo$/ });
      expect(await celulas.count(), 'nenhuma linha com o motivo do amarelo').toBeGreaterThan(0);
      for (const celula of await celulas.all()) expect(await linhasDoTexto(celula)).toBe(1);
    });
  }

  // i4 p07: a Z1 e a Z2 ficam soltas no painel, sem cartão; os rótulos dos números em 2 linhas, como no desenho (o da
  // prévia do Indicador 3, em 3). A 1280 px, "observações feitas no semestre" ocupava 3 linhas (medido em 04/12).
  for (const largura of [1280, 1600, 1920]) {
    test(`a ${largura}px: a Z1 e a Z2 sem cartão em volta e os rótulos da Z1 nas linhas do desenho`, async ({ page, baseURL }) => {
      const rede = vigiarRede(page, baseURL);
      await entrar(page, 'superusuario', largura);
      await page.goto('/integra/semaforo/pedagogica');
      expect(await verificarTela(page, { marco: 'Painel da gestora pedagógica' }, rede)).toEqual([]);
      const main = page.locator('main#main');
      for (const nome of [/^Meus projetos e coordenadores/, /^Observações de formação a fazer/]) {
        const estilo = await main.getByRole('region', { name: nome }).evaluate((el) => {
          const cs = getComputedStyle(el);
          return { borda: cs.borderTopWidth, fundo: cs.backgroundColor, espaco: cs.paddingTop };
        });
        expect(estilo, `${nome}`).toEqual({ borda: '0px', fundo: 'rgba(0, 0, 0, 0)', espaco: '0px' });
      }
      const linhas = await main
        .getByRole('region', { name: /^Meus projetos e coordenadores/ })
        .locator('li > span:last-child')
        .evaluateAll((rotulos) =>
          rotulos.map((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight))),
        );
      expect(linhas, 'linhas de cada rótulo da Z1').toHaveLength(4);
      expect(linhas[0], '"observações feitas no semestre"').toBeLessThanOrEqual(2);
      expect(linhas[1], 'a prévia do Indicador 3 (3 linhas no desenho)').toBeLessThanOrEqual(3);
      expect(linhas[2], 'os municípios em vermelho').toBeLessThanOrEqual(2);
      expect(linhas[3], 'os municípios em amarelo').toBeLessThanOrEqual(2);
    });
  }

  test('"Observar" por Tab: o contorno de foco tem 3:1 ou mais no branco (WCAG 1.4.11), não o anel claro do antd', async ({ page, baseURL }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'superusuario', 1280);
    await page.goto('/integra/semaforo/pedagogica');
    expect(await verificarTela(page, { marco: 'Painel da gestora pedagógica' }, rede)).toEqual([]);
    await conferirContornoPorTab(page, page.locator('main#main').getByRole('button', { name: /^Observar / }).first(), 'o primeiro "Observar"');
  });

  // A Z2 é tabela só de 768 px para cima, com todas as colunas: não há "Expandir linha". O "Reabrir" é um botão com cara
  // de link: o contorno é o dos outros controles, e não o anel padrão do navegador. Desde o i4 p07, o relatório é do
  // ciclo e só o do último ciclo fechado se reabre: a Z4 da Tela 6 é esse ciclo, como no desenho, e a X-04 o repete.
  for (const largura of [360, 1280]) {
    for (const [rota, marco] of [
      ['/integra/semaforo/pedagogica', 'Painel da gestora pedagógica'],
      ['/integra/semaforo/pedagogica/relatorios', 'Relatórios do ciclo'],
    ] as const) {
      test(`${rota} a ${largura}px: "Reabrir" por Tab, com o contorno de foco dos outros controles (3:1 ou mais)`, async ({ page, baseURL }) => {
        const rede = vigiarRede(page, baseURL);
        await entrar(page, 'superusuario', largura);
        await page.goto(rota);
        expect(await verificarTela(page, { marco }, rede)).toEqual([]);
        await conferirContornoPorTab(page, page.locator('main#main').getByRole('button', { name: /^Reabrir o relatório de / }).first(), 'o primeiro "Reabrir"');
      });
    }
  }

  // i4 p07: "Relatórios do ciclo · Ciclo 3" numa linha. A 1280 px, com o menu lateral, a coluna da direita (3fr) dava
  // 277 px, e o título quebrava antes de "Ciclo".
  for (const largura of [1024, 1280, 1366]) {
    test(`a ${largura}px: o título da Z4 numa linha só`, async ({ page, baseURL }) => {
      const rede = vigiarRede(page, baseURL);
      await entrar(page, 'superusuario', largura);
      await page.goto('/integra/semaforo/pedagogica');
      expect(await verificarTela(page, { marco: 'Painel da gestora pedagógica' }, rede)).toEqual([]);
      const titulo = page.locator('main#main').getByRole('region', { name: /^Relatórios do ciclo · Ciclo \d$/ }).getByRole('heading').first();
      const linhas = await titulo.evaluate((h) =>
        [...h.childNodes]
          .filter((n) => n.nodeType === Node.TEXT_NODE)
          .map((n) => {
            const trecho = document.createRange();
            trecho.selectNodeContents(n);
            return new Set([...trecho.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size;
          }),
      );
      expect(linhas, 'linhas do texto do título da Z4').toEqual([1]);
    });
  }

  // O nome do coordenador não quebra quando há espaço: só de 1280 a 1314 px, com o menu lateral, a coluna da esquerda
  // é estreita.
  for (const largura of [1024, 1200, 1366, 1440, 1920]) {
    test(`a ${largura}px: o nome do coordenador na Z2 em uma linha só`, async ({ page, baseURL }) => {
      const rede = vigiarRede(page, baseURL);
      await entrar(page, 'superusuario', largura);
      await page.goto('/integra/semaforo/pedagogica');
      expect(await verificarTela(page, { marco: 'Painel da gestora pedagógica' }, rede)).toEqual([]);
      const nomes = page.locator('main#main').getByRole('region', { name: /^Observações de formação a fazer/ }).locator('tbody td strong');
      expect(await nomes.count()).toBeGreaterThan(0);
      for (const nome of await nomes.all()) expect(await linhasDoTexto(nome), await nome.innerText()).toBe(1);
    });
  }

  // Com a fonte do Chrome em "Muito grande" (24 px), as colunas da Z2 em px não cresciam: o selo "até 31/12" ficava
  // embaixo do "Observar" e o município partia no hífen. Com a fonte maior que a padrão, a Z2 vira cartões.
  for (const largura of [1024, 1280]) {
    test(`a ${largura}px com a fonte em 24 px: a Z2 em cartões, com o selo do prazo dentro do cartão`, async ({ page, baseURL }) => {
      // Uma folha de estilo, e não o style do <html>: a moldura reescreve os atributos do <html>.
      await page.addInitScript(() => {
        document.addEventListener('DOMContentLoaded', () => {
          const estilo = document.createElement('style');
          estilo.textContent = 'html{font-size:24px}';
          document.head.prepend(estilo);
        });
      });
      const rede = vigiarRede(page, baseURL);
      await entrar(page, 'superusuario', largura);
      await page.goto('/integra/semaforo/pedagogica');
      expect(await verificarTela(page, { marco: 'Painel da gestora pedagógica' }, rede)).toEqual([]);
      const z2 = page.locator('main#main').getByRole('region', { name: /^Observações de formação a fazer/ });
      await expect(z2.locator('table')).toHaveCount(0);
      const cartoes = z2.locator('ul > li');
      expect(await cartoes.count()).toBeGreaterThan(0);
      const vazamentos = await cartoes.evaluateAll((itens) =>
        itens.flatMap((li) => {
          const cartao = li.getBoundingClientRect();
          return [...li.querySelectorAll('.sem-selo')].flatMap((s) => {
            const r = s.getBoundingClientRect();
            return r.right > cartao.right || r.left < cartao.left ? [`${s.textContent}: ${Math.round(r.right - cartao.right)} px`] : [];
          });
        }),
      );
      expect(vazamentos, 'selos que passam da borda do cartão').toEqual([]);
    });
  }

  test('a 1280px: na Z4, cada nome em uma linha e os selos alinhados à direita (p7 Z4)', async ({ page, baseURL }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'superusuario', 1280);
    await page.goto('/integra/semaforo/pedagogica');
    expect(await verificarTela(page, { marco: 'Painel da gestora pedagógica' }, rede)).toEqual([]);
    const z4 = page.locator('main#main').getByRole('region', { name: /^Relatórios do ciclo · / });
    const nomes = z4.locator('li > div > span:first-child');
    expect(await nomes.count()).toBeGreaterThan(0);
    for (const nome of await nomes.all()) expect(await linhasDoTexto(nome), await nome.innerText()).toBe(1);
    const direitas = await z4.locator('li .sem-selo').evaluateAll((selos) => selos.map((s) => Math.round(s.getBoundingClientRect().right)));
    expect(new Set(direitas).size, `bordas direitas dos selos: ${direitas.join(', ')}`).toBe(1);
  });
});

test.describe('Semáforo, Tela 9: a pílula do "Cronograma cumprido" fica em uma linha', () => {
  for (const largura of [1024, 1280]) {
    // 1 de 6 = 16,666…%: as 2 casas cortam, sem arredondar (decisão 30, `duasCasas`).
    test(`16,66% · vermelho a ${largura}px`, async ({ page, baseURL }) => {
      const rede = vigiarRede(page, baseURL);
      await entrar(page, 'superusuario', largura);
      await page.goto(`/integra/semaforo/escuta/nova?municipio=${MUNICIPIO_VERMELHO}`);
      expect(await verificarTela(page, { marco: 'Registro da reunião de escuta e do momento reservado' }, rede)).toEqual([]);
      const main = page.locator('main#main');
      const numeros = [
        ['Formações previstas', '4'],
        ['Formações realizadas', '0'],
        ['Visitas previstas', '2'],
        ['Visitas realizadas', '1'],
      ] as const;
      for (const [rotulo, valor] of numeros) await main.getByRole('spinbutton', { name: `${rotulo} Confirmado` }).fill(valor);
      const selo = main.getByRole('region', { name: 'Confirmar o cronograma' }).locator('.sem-selo').filter({ hasText: '16,66%' });
      await expect(selo).toHaveText('16,66% · vermelho');
      // 24 px é uma linha; 44 px, duas.
      expect((await selo.boundingBox())!.height).toBeLessThan(30);
    });
  }
});

/**
 * Município inativo (03/12/2026): o seed da CI não deixa nenhum município da Integra inativo, então a resposta do
 * endpoint é simulada aqui (Milagres-CE, da carteira do 114 e do 115). O `serviceWorkers: 'block'` do topo deixa o
 * `page.route` valer. Confere rolagem, axe, o aviso pelo teclado e, na Soma por coordenador, que a tabela não fica
 * esmagada ao lado do gráfico (a 1280 px, quatro colunas tinham 34 px).
 */
test.describe('Integra: o ⚠️ do município inativo', () => {
  const COORDENADOR_DE_MILAGRES = '114';
  const telas = [
    { path: `/integra/ica/coordenador/${COORDENADOR_DE_MILAGRES}`, marco: 'Ficha do coordenador', larguras: [360, 1280] },
    { path: '/integra/deslocamento', marco: 'Tempos de deslocamento', larguras: [360, 1280] },
    // Na Soma, o ⚠️ mora em Observações, que no celular vai para a linha aberta: medida a partir de 768 px.
    { path: '/integra/deslocamento/coordenadores', marco: 'Soma por coordenador', larguras: [768, 1280, 1440] },
  ] as const;
  for (const tela of telas) {
    for (const largura of tela.larguras) {
      test(`${tela.path} a ${largura}px`, async ({ page, baseURL }) => {
        await page.route('**/api/integra/municipios-inativos/', (rota) =>
          rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ id: 1, nome: 'Milagres', uf: 'CE' }]) }),
        );
        const rede = vigiarRede(page, baseURL);
        await entrar(page, 'superusuario', largura);
        await page.goto(tela.path);
        expect(await verificarTela(page, { marco: tela.marco }, rede)).toEqual([]);
        const main = page.locator('main#main');
        const marca = main.getByRole('img', { name: 'Município Inativo' }).first();
        await expect(marca).toBeVisible();

        const medicao = await medirAssentada(page);
        expect(temProblema(medicao), `[rolagem] ${tela.path} @ ${largura}px — ${resumir(medicao)}`).toBe(false);
        const axe = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
          .exclude('.ant-spin-fullscreen')
          .exclude('.ant-spin-text')
          .analyze();
        const criticas = axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
        expect(criticas.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);

        // Pelo teclado: o foco no ⚠️ abre o aviso; o nome vem só do aria-label (sem descrição repetida).
        await marca.focus();
        await expect(page.getByRole('tooltip').filter({ hasText: 'Município Inativo' })).toBeVisible();
        await expect(marca).toHaveAccessibleName('Município Inativo');
        await expect(marca).toHaveAccessibleDescription('');

        if (tela.marco === 'Soma por coordenador' && largura >= 1280) {
          const apertadas = await main.locator('table td').evaluateAll((celulas) =>
            celulas
              .filter((c) => c.getBoundingClientRect().width < 50 && (c.textContent ?? '').trim().length > 3)
              .map((c) => `${Math.round(c.getBoundingClientRect().width)}px: ${(c.textContent ?? '').trim().slice(0, 30)}`),
          );
          expect(apertadas).toEqual([]);
        }
      });
    }
  }

  // Com toque (ex.: tela de toque com mouse, ou o emulador do Chrome), o toque no ⚠️ dispara um mouseleave logo depois do
  // foco, e o aviso fechava em menos de 100 ms. Ele tem de ficar aberto enquanto o ⚠️ tiver foco.
  test.describe('com toque, a 360 px', () => {
    test.use({ hasTouch: true, isMobile: true });
    test('/integra/deslocamento/coordenadores: tocar no ⚠️ da linha aberta mostra "Município Inativo"', async ({ page }) => {
      await page.route('**/api/integra/municipios-inativos/', (rota) =>
        rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ id: 1, nome: 'Milagres', uf: 'CE' }]) }),
      );
      await entrar(page, 'superusuario', 360);
      await page.goto('/integra/deslocamento/coordenadores');
      const main = page.locator('main#main');
      await expect(main.getByRole('heading', { level: 1, name: 'Soma por coordenador' })).toBeVisible();
      const marca = main.getByRole('img', { name: 'Município Inativo' }).first();
      // O ⚠️ mora em Observações, que no celular fica na linha aberta: abre a primeira linha que tem a marca.
      for (const botao of await main.getByRole('button', { name: /^Expandir linha/ }).all()) {
        if (await marca.isVisible()) break;
        await botao.click();
      }
      await marca.tap();
      const aviso = page.getByRole('tooltip').filter({ hasText: 'Município Inativo' });
      await expect(aviso).toBeVisible();
      // O aviso continua depois do toque (antes fechava em menos de 100 ms).
      await page.waitForTimeout(500);
      await expect(aviso).toBeVisible();
      await expect(marca).toBeFocused();
    });
  });
});

/** Rolagem e axe na largura atual. `soft`: na tela aberta uma vez só, uma largura que falha não esconde as outras. */
async function medirRolagemEAxe(page: Page, path: string, largura: number, soft: boolean): Promise<void> {
  const confere = soft ? expect.soft : expect;
  const medicao = await medirAssentada(page);
  confere(temProblema(medicao), `[rolagem] ${path} @ ${largura}px — ${resumir(medicao)}`).toBe(false);

  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .exclude('.ant-spin-fullscreen')
    .exclude('.ant-spin-text')
    .analyze();
  const criticas = axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
  const relatorio = criticas
    .map((v) => `[${v.impact}] ${v.id}: ${v.help}\n  ${v.nodes.map((n) => n.target.join(' ')).join('\n  ')}`)
    .join('\n');
  confere(criticas, `violações críticas em ${path} a ${largura}px:\n${relatorio}`).toHaveLength(0);
}

/**
 * Tela sem `preparar`: abre uma vez e troca a largura na mesma página (antes, um login e uma abertura por largura,
 * 84% do tempo de teste da parte mais lenta do checklist na noturna de 15/12/2026). Vale porque toda leitura de largura da Integra
 * acompanha a troca (`Grid.useBreakpoint`, `matchMedia` com ouvinte, `ResizeObserver`, `useResponsive` no `resize`).
 * Tela com `preparar` segue com uma abertura por largura: a troca de tabela para cartões remonta o conteúdo e
 * perderia o estado montado.
 */
test.describe('Integra: telas filhas sem rolagem horizontal e sem violação crítica (axe)', () => {
  for (const tela of TELAS) {
    const larguras = [...LARGURAS_INTEGRA, ...(tela.larguras ?? [])];
    const nome = `${tela.path}${tela.estado ? ` (${tela.estado})` : ''}`;
    const { preparar } = tela;
    if (!preparar) {
      test(`${nome} a ${larguras.join(', ')}px`, async ({ page, baseURL }) => {
        test.slow();
        const rede = vigiarRede(page, baseURL);
        // A Integra só abre para superusuário, Diretoria e gerente da Superintendência; o seed só tem
        // o superusuário entre eles.
        await entrar(page, 'superusuario', larguras[0]!);
        await page.goto(tela.path);
        for (const largura of larguras) {
          await test.step(`${largura}px`, async () => {
            await page.setViewportSize({ width: largura, height: 800 });
            expect(await verificarTela(page, { marco: tela.marco }, rede), `a tela ${tela.path} não ficou pronta a ${largura}px`).toEqual([]);
            await medirRolagemEAxe(page, tela.path, largura, true);
          });
        }
      });
      continue;
    }
    for (const largura of larguras) {
      test(`${nome} a ${largura}px`, async ({ page, baseURL }) => {
        const rede = vigiarRede(page, baseURL);
        await entrar(page, 'superusuario', largura);
        await page.goto(tela.path);
        expect(await verificarTela(page, { marco: tela.marco }, rede), `a tela ${tela.path} não ficou pronta`).toEqual([]);
        await preparar(page);
        await medirRolagemEAxe(page, tela.path, largura, false);
      });
    }
  }
});

/**
 * Trava do ICA (decisão do dono de 03/12/2026, saída A): a gerente da Superintendência (`aprovador` no seed) abre o ICA,
 * mas não as Configurações do ICA nem o Comparativo. A tela "Sem acesso" também é medida: sem rolagem e sem violação crítica.
 */
test.describe('ICA: trava de acesso (gerente da Superintendência)', () => {
  test('o menu do ICA não mostra Configurações nem Comparativo', async ({ page, baseURL }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'aprovador', 1280);
    await page.goto('/integra/ica');
    expect(await verificarTela(page, { marco: 'Painel do ICA' }, rede)).toEqual([]);
    const menu = page.locator('main#main').getByRole('navigation', { name: 'Telas do ICA' });
    await expect(menu.getByRole('link', { name: 'Painel' })).toBeVisible();
    await expect(menu.getByRole('link', { name: 'Configurações' })).toHaveCount(0);
    await expect(menu.getByRole('link', { name: 'Comparativo' })).toHaveCount(0);
  });

  for (const path of ['/integra/ica/configuracoes', '/integra/ica/comparativo']) {
    for (const largura of LARGURAS_INTEGRA) {
      test(`${path} a ${largura}px: "Sem acesso a esta tela", sem rolagem e sem violação crítica`, async ({ page, baseURL }) => {
        const rede = vigiarRede(page, baseURL);
        await entrar(page, 'aprovador', largura);
        await page.goto(path);
        expect(await verificarTela(page, { marco: 'Sem acesso a esta tela' }, rede)).toEqual([]);
        await expect(page.locator('main#main').getByRole('link', { name: 'Voltar ao Painel do ICA' })).toBeVisible();
        const medicao = await medirAssentada(page);
        expect(temProblema(medicao), `[rolagem] ${path} @ ${largura}px — ${resumir(medicao)}`).toBe(false);
        const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
        const criticas = axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
        expect(criticas.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
      });
    }
  }
});

/**
 * Conta que não abre o ICA (só com a Integra; a Diretoria abre o ICA desde a decisão do dono de 04/12/2026). O seed
 * não tem essa conta: a gerente da Superintendência entra e a resposta de `/api/me/policies/` perde `access_ica` e
 * `manage_ica_pesos`. É só medida de tela; quem decide o acesso é o servidor (`test_rbac_access_ica.py`).
 */
test.describe('ICA: conta sem access_ica', () => {
  // O service worker do app (/sw.js) atende o fetch antes do page.route: sem bloqueá-lo, a resposta trocada de
  // /api/me/policies/ pode ser ignorada (mesma armadilha de accessibility.spec.ts).
  test.use({ serviceWorkers: 'block' });
  const tirarDoIca = (lista: unknown[]): unknown[] => lista.filter((p) => p !== 'access_ica' && p !== 'manage_ica_pesos');

  for (const largura of LARGURAS_INTEGRA) {
    test(`/integra/ica a ${largura}px: "Sem acesso a esta tela", sem rolagem e sem violação crítica`, async ({ page, baseURL }) => {
      await page.route('**/api/me/policies/**', async (rota) => {
        const resposta = await rota.fetch();
        const texto = await resposta.text();
        // Resposta sem corpo (304, navegação cortada): passa como veio.
        if (!resposta.ok() || texto === '') return rota.fulfill({ response: resposta });
        const corpo: unknown = JSON.parse(texto);
        const json = Array.isArray(corpo)
          ? tirarDoIca(corpo)
          : Object.fromEntries(
              Object.entries(corpo as Record<string, unknown>).map(([k, v]) => [k, Array.isArray(v) ? tirarDoIca(v) : v]),
            );
        await rota.fulfill({ response: resposta, json });
      });
      const rede = vigiarRede(page, baseURL);
      await entrar(page, 'aprovador', largura);
      await page.goto('/integra/ica');
      expect(await verificarTela(page, { marco: 'Sem acesso a esta tela' }, rede)).toEqual([]);
      await expect(page.locator('main#main').getByRole('link', { name: 'Voltar para a Integra' })).toBeVisible();
      const medicao = await medirAssentada(page);
      expect(temProblema(medicao), `[rolagem] /integra/ica @ ${largura}px — ${resumir(medicao)}`).toBe(false);
      const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
      const criticas = axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
      expect(criticas.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
    });
  }
});

/**
 * Configurações do Semáforo e do Deslocamento (decisão do dono de 03/12/2026): só a SPE e os superusuários abrem. A gerente
 * da Superintendência (`aprovador` no seed) não vê o item no menu e, pelo endereço, vê "Sem acesso a esta tela", também
 * medida: sem rolagem e sem violação crítica.
 */
test.describe('Configurações: trava de acesso no Semáforo e no Deslocamento (gerente da Superintendência)', () => {
  test('os menus do Semáforo e do Deslocamento não mostram Configurações', async ({ page, baseURL }) => {
    const rede = vigiarRede(page, baseURL);
    await entrar(page, 'aprovador', 1280);
    await page.goto('/integra/semaforo/comite');
    expect(await verificarTela(page, { marco: 'Painel do Comitê de Satisfação' }, rede)).toEqual([]);
    const semaforo = page.locator('main#main').getByRole('navigation', { name: 'Telas do Semáforo' });
    await expect(semaforo.getByRole('link', { name: 'Tarefas' })).toBeVisible();
    await expect(semaforo.getByRole('link', { name: 'Configurações' })).toHaveCount(0);
    await page.goto('/integra/deslocamento');
    expect(await verificarTela(page, { marco: 'Tempos de deslocamento' }, rede)).toEqual([]);
    const deslocamento = page.locator('main#main').getByRole('navigation', { name: 'Telas do Mobiliza' });
    await expect(deslocamento.getByRole('link', { name: 'Soma por coordenador' })).toBeVisible();
    await expect(deslocamento.getByRole('link', { name: 'Configurações' })).toHaveCount(0);
  });

  const SEM_ACESSO = [
    ['/integra/semaforo/configuracoes/parametros', 'Voltar ao Semáforo'],
    ['/integra/deslocamento/configuracoes', 'Voltar aos tempos por município'],
  ] as const;
  for (const [path, voltar] of SEM_ACESSO) {
    for (const largura of LARGURAS_INTEGRA) {
      test(`${path} a ${largura}px: "Sem acesso a esta tela", sem rolagem e sem violação crítica`, async ({ page, baseURL }) => {
        const rede = vigiarRede(page, baseURL);
        await entrar(page, 'aprovador', largura);
        await page.goto(path);
        expect(await verificarTela(page, { marco: 'Sem acesso a esta tela' }, rede)).toEqual([]);
        await expect(page.locator('main#main').getByRole('link', { name: voltar })).toBeVisible();
        const medicao = await medirAssentada(page);
        expect(temProblema(medicao), `[rolagem] ${path} @ ${largura}px — ${resumir(medicao)}`).toBe(false);
        const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
        const criticas = axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
        expect(criticas.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
      });
    }
  }
});

// O botão "Dar feedback" é fixo no canto de baixo: a moldura (integra.css) deixa um espaço no fim de toda tela, e o
// conteúdo, rolado até o fim, termina acima dele.
test.describe('Integra: no fim da rolagem, o botão "Dar feedback" não cobre o conteúdo', () => {
  const telas = [
    { path: '/integra/semaforo/comite', marco: 'Painel do Comitê de Satisfação' },
    { path: '/integra/ica', marco: 'Painel do ICA' },
    { path: '/integra/para-validar', marco: 'Para validar no dia 21' },
  ];
  for (const { path, marco } of telas) {
    for (const largura of [360, 1280]) {
      test(`${path} a ${largura}px`, async ({ page, baseURL }) => {
        const rede = vigiarRede(page, baseURL);
        await entrar(page, 'superusuario', largura);
        await page.goto(path);
        expect(await verificarTela(page, { marco }, rede)).toEqual([]);
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        expect(await page.evaluate(() => window.scrollY), 'a tela rola').toBeGreaterThan(0);
        const botao = await page.getByRole('button', { name: 'Dar feedback' }).boundingBox();
        // Onde acaba o conteúdo: o pé do miolo da moldura, sem o espaçamento interno dele.
        const fim = await page
          .locator('main#main .integra > div')
          .evaluate((el) => el.getBoundingClientRect().bottom - parseFloat(getComputedStyle(el).paddingBottom));
        expect(fim, 'o conteúdo termina acima do botão').toBeLessThanOrEqual(botao!.y);
      });
    }
  }
});
