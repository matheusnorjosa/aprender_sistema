/**
 * Tela 1 · Painel do Comitê de Satisfação (DADOS SIMULADOS), no desenho V3 (v3_p02): o checklist T1-01 a T1-17 e os
 * links N1 a N10 da especificação de fidelidade de 02/12/2026. Confirmar a cor de um município é separado de publicar:
 * "Publicar Semáforo" só acende com todas as cores do ciclo confirmadas, e as tarefas nascem na publicação.
 */
import type { JSX } from 'react';
import { MemoryRouter } from 'react-router';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { definirLarguraTela } from '../../../../test/larguraTela';
import Comite from '../Comite';
import { aplicarVermelhoAutomatico, avaliarMunicipio, envioDaPesquisa, gerarDadosSemaforo, HISTORIAS_SEMAFORO, type DadosSemaforo } from '../dados';
import { SemaforoDemoProvider, useSemaforoDemo } from '../SemaforoDemoContext';
import type { DecisaoComite } from '../tipos';
import { renderTelaSemaforo } from './telaSemaforo';

const DADOS = gerarDadosSemaforo();
const R = '/integra/semaforo';
const idDe = (h: { nome: string; uf: string }): number => DADOS.municipios.find((m) => m.nome === h.nome && m.uf === h.uf)!.id;
const HORIZONTE = idDe(HISTORIAS_SEMAFORO.vermelho_prazo_hoje);
const MARINGA = idDe(HISTORIAS_SEMAFORO.alterada_pelo_comite);
const IBARETAMA = idDe(HISTORIAS_SEMAFORO.vermelho_aguarda_comite);
const sugerida = (d: DadosSemaforo, id: number) => avaliarMunicipio(d, id).ciclos.at(-1)!.resultado;

/** Sem o vermelho na hora de Ibaretama (03/12), ninguém espera o Comitê. */
const SEM_IMEDIATO: DadosSemaforo = {
  ...DADOS,
  decisoes: DADOS.decisoes.filter((d) => !(d.municipio === IBARETAMA && d.origem === 'vermelho_automatico')),
};

/** Todos os municípios já decididos neste ciclo, menos Maringá: falta uma cor para publicar. */
const FALTA_MARINGA: DadosSemaforo = {
  ...DADOS,
  decisoes: [
    ...DADOS.decisoes,
    ...DADOS.municipios
      .filter((m) => m.id !== MARINGA && m.id !== HORIZONTE)
      .map(
        (m): DecisaoComite => ({
          municipio: m.id,
          ciclo: DADOS.ciclo_atual,
          cor_sugerida: sugerida(DADOS, m.id).cor,
          cor_publicada: sugerida(DADOS, m.id).cor,
          justificativa: null,
          publicada_em: '2026-12-02',
          origem: 'comite_extraordinario',
        }),
      ),
  ],
};

/**
 * Ao abrir, sem cor confirmada (`SemaforoDemoContext`, estado inicial): os 3 primeiros de cada cor, que aparecem ao abrir
 * (Horizonte já tem a cor do extraordinário de 02/12), e o resto do topo da fila (Sobral, em recuperação), na ordem da tela.
 */
// B6: na consolidação, os amarelos publicados sem alerta no ciclo ficam em recuperação e entram no topo da fila, com
// Mucambo e Jequié (vermelho → amarelo) e Sobral (amarelo → verde). Os 3 primeiros verdes: Sobral, Acopiara e Aquiraz.
const FALTAM_AO_ABRIR = [
  'Aquiraz-CE',
  'Ibaretama-CE',
  'Aracati-CE',
  'Alto Santo-CE',
  'Sobral-CE',
  'Mucambo-CE',
  'Acopiara-CE',
  "Dias d'Ávila-BA",
  'Candeias-BA',
  'Crisópolis-BA',
  'Jequié-BA',
  'Morro do Chapéu-BA',
  'Filadélfia-BA',
  'Rio Pardo de Minas-MG',
  'Atibaia-SP',
  'Maringá-PR',
  'Bocaiúva do Sul-PR',
  'Brusque-SC',
];

/**
 * Um verde que recebeu o link depois do início do ciclo e ainda não respondeu, com a pesquisa aberta (B1b): a média e o
 * NPS sem dado, o I3 e o I5 pendentes. Era Afrânio-PE até o B1b, quando todos recebiam o link no dia 43.
 */
const VERDE_SEM_RESPOSTA = DADOS.municipios.find((m) => {
  const envio = envioDaPesquisa(DADOS, m.id, DADOS.ciclo_atual);
  const respondeu = DADOS.respostas.some((r) => r.municipio === m.id && r.ciclo === DADOS.ciclo_atual);
  return envio !== null && envio > '2026-10-20' && !respondeu && sugerida(DADOS, m.id).cor === 'verde' && avaliarMunicipio(DADOS, m.id).cor_vigente === 'verde';
})!;
const NOME_VERDE_SEM_RESPOSTA = `${VERDE_SEM_RESPOSTA.nome}-${VERDE_SEM_RESPOSTA.uf}`;

/** Um verde que respondeu a pesquisa no prazo: o I5 vem como "respondeu". */
const VERDE_QUE_RESPONDEU = ((m) => `${m.nome}-${m.uf}`)(
  DADOS.municipios.find((m) => {
    const r = sugerida(DADOS, m.id);
    return r.cor === 'verde' && r.avaliacoes.find((a) => a.indicador === 'resposta_pesquisa')?.cor === 'verde';
  })!,
);

/**
 * Abre a Tela 1. A demonstração abre em consolidação (PR D); com `conferir`, a SPE confere e abre o Comitê, como a tela
 * do desenho ("Fase: em Comitê").
 */
async function abrir(dados?: DadosSemaforo, conferir = true): Promise<void> {
  renderTelaSemaforo(`${R}/comite`, dados);
  await screen.findByRole('heading', { level: 2, name: 'Ciclo 4 · 2026' });
  if (conferir) await userEvent.click(screen.getByRole('button', { name: 'Conferi: abrir o Comitê' }));
}

const zona4 = (): HTMLElement => screen.getByRole('region', { name: 'Municípios agrupados pela cor sugerida' });
const coluna = (cor: 'Vermelho' | 'Amarelo' | 'Verde'): HTMLElement =>
  within(zona4()).getByRole('region', { name: new RegExp(`^${cor} · \\d+$`) });
/**
 * O único botão visível dentro de `raiz` cujo texto passa em `casa`. Busca pelo texto, e não pelo papel: o `getByRole`
 * calcula o nome acessível de todos os botões da tela a cada busca, e só o `cartao` e o `publicar` eram 38% do tempo
 * deste arquivo (medido em 11/12/2026, Plano 25 F7). Os botões procurados aqui não têm `aria-label`: o nome lido é o
 * texto. Como o `getByRole`, ignora o que está escondido e falha se não houver exatamente um.
 */
function unicoBotao(raiz: HTMLElement, casa: (texto: string) => boolean, oQue: string): HTMLElement {
  const achados = [...raiz.querySelectorAll('button')].filter(
    (b) => !b.closest('[hidden], [aria-hidden="true"]') && casa(b.textContent ?? ''),
  );
  if (achados.length !== 1) throw new Error(`Esperava um botão ${oQue}; achei ${achados.length}.`);
  return achados[0]!;
}
/** O cartão é um botão; o nome lido começa pelo nome do município. */
const cartao = (nome: string): HTMLElement => unicoBotao(zona4(), (t) => t.startsWith(`${nome} `), `com o cartão "${nome}"`);
/** Clica no "+ N municípios" da coluna, se houver. */
async function mostrarTudo(user: ReturnType<typeof userEvent.setup>, cor: 'Vermelho' | 'Amarelo' | 'Verde'): Promise<void> {
  const mais = within(coluna(cor)).queryByRole('button', { name: /^\+ \d+ municípios?$/ });
  if (mais) await user.click(mais);
}
const decisao = (): HTMLElement => screen.getByRole('region', { name: /^Decisão · / });
const publicar = (): HTMLElement => unicoBotao(document.body, (t) => t.trim() === 'Publicar Semáforo', '"Publicar Semáforo"');
const nomesNaColuna = (c: HTMLElement): string[] =>
  within(c)
    .queryAllByRole('button', { name: /-[A-Z]{2} / })
    .map((b) => /^(.+?-[A-Z]{2}) /.exec(b.textContent ?? '')?.[1] ?? '');

/** As cores em que o número da Z2 difere do título da coluna ("● Verde · N"); vazio = batem. */
function z2IgualAsColunas(): string[] {
  const itens = within(screen.getByRole('list', { name: 'Resumo do ciclo' })).getAllByRole('listitem');
  return (['Verde', 'Amarelo', 'Vermelho'] as const).filter((cor) => {
    const naZ2 = itens.find((i) => i.textContent?.endsWith(` ${cor.toLowerCase()}`))?.textContent?.match(/\d+/)?.[0];
    const naColuna = /· (\d+)$/.exec(within(coluna(cor)).getByRole('heading').textContent ?? '')?.[1];
    return naZ2 !== naColuna;
  });
}

afterEach(() => vi.restoreAllMocks());

describe('Tela 1 · Comitê', { timeout: 60000 }, () => {
  test('T1-01 e T1-02: linha de cima, pergunta, barra da SPE com "Comitê" ativo', async () => {
    await abrir();
    expect(screen.getByRole('heading', { level: 1, name: 'Painel do Comitê de Satisfação' })).toBeInTheDocument();
    expect(screen.getByText('Tela 1 · SPE e gestora operacional (gestoras pedagógicas participam)')).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
    expect(within(nav).getByRole('link', { name: 'Comitê' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText('SPE', { selector: '.sem-selo span' })).toBeInTheDocument();
  });

  test('T1-03 e T1-04: ciclo, tipo do Comitê, fase, contador e "Publicar" desabilitado com o motivo', async () => {
    await abrir();
    // O selo do desenho, sem a data (T1-03).
    expect(screen.getByText('Comitê ordinário', { selector: '.sem-selo' })).toBeInTheDocument();
    expect(screen.getByText('Fase: em Comitê')).toBeInTheDocument();
    // A demonstração abre com o Comitê pela metade: faltam os cartões que aparecem ao abrir e o topo da fila.
    expect(screen.getByText('70 de 88 cores confirmadas')).toBeInTheDocument();
    // Desabilitado sem sair do Tab: quem chega pelo teclado ouve o contador e o motivo.
    expect(publicar()).toHaveAttribute('aria-disabled', 'true');
    expect(publicar()).not.toBeDisabled();
    expect(publicar()).toHaveAccessibleDescription(
      '70 de 88 cores confirmadas Publicar acende quando todas as cores do ciclo estiverem confirmadas.',
    );
    // O bloco "Datas do Comitê" e a grade antiga saíram do corpo.
    expect(screen.queryByRole('region', { name: 'Datas do Comitê' })).toBeNull();
    expect(screen.queryByRole('article')).toBeNull();
  });

  test('PR D: a demonstração abre em consolidação, com o "Conferi" da SPE, sem contador, sem "Publicar" e sem cor confirmada', async () => {
    await abrir(undefined, false);
    expect(screen.getByText('Fase: em consolidação')).toBeInTheDocument();
    expect(screen.getByText(/^O ciclo está em consolidação: os indicadores e a cor sugerida já estão calculados\./)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Conferi: abrir o Comitê' })).toBeInTheDocument();
    // d3 p16: o Comitê ainda não abriu, então nenhuma cor está confirmada (as do começo da demonstração vêm com o "Conferi").
    expect(screen.queryByText(/cores? confirmadas?$/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Publicar Semáforo' })).toBeNull();
    expect(within(decisao()).queryByText('Cor confirmada:')).toBeNull();
    // Antes do "Conferi", a decisão só mostra a cor: ninguém confirma.
    expect(within(decisao()).queryByRole('button', { name: 'Confirmar cor' })).toBeNull();
    // A faixa da demonstração diz que o ciclo foi levado ao dia 75 (em 07/12 ele ainda estaria aberto).
    expect(screen.getByText(/^Simulação: o ciclo foi levado ao dia 75 \(02\/01\/2027\)/)).toHaveTextContent(
      'Conferir e publicar ficam com a data de hoje (07/12/2026), e os prazos das tarefas contam dela.',
    );
  });

  test('PR D, pergunta 8: "Conferi: abrir o Comitê" diz quem e quando, passa a "em Comitê" e o foco vai para o aviso', async () => {
    await abrir(undefined, false);
    await userEvent.click(screen.getByRole('button', { name: 'Conferi: abrir o Comitê' }));
    expect(screen.getByText('Fase: em Comitê')).toBeInTheDocument();
    expect(screen.getByText('Conferido por SPE em 07/12/2026 às 09:00.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Conferi: abrir o Comitê' })).toBeNull();
    const aviso = screen.getByRole('status');
    expect(aviso).toHaveTextContent('Ciclo conferido: o Comitê está aberto para confirmar as cores.');
    expect(aviso).toHaveFocus();
    expect(within(decisao()).getByRole('button', { name: 'Confirmar cor' })).toBeInTheDocument();
  });

  test('d3 p16: o campo "Fase do ciclo" da faixa mostra o ciclo aberto, em consolidação e em Comitê; publicado, ele sai', async () => {
    await abrir(undefined, false);
    const campo = screen.getByRole('combobox', { name: 'Fase do ciclo' });
    expect(campo).toHaveValue('consolidacao');
    expect(within(campo).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Aberto (como hoje, 07/12)',
      'Em consolidação (como no dia 75, 02/01)',
      'Em Comitê (como o desenho)',
    ]);
    await userEvent.selectOptions(campo, 'aberto');
    expect(screen.getByText('Fase: aberto')).toBeInTheDocument();
    expect(screen.getByText('O ciclo está aberto: as coletas entram e os indicadores aparecem como prévia. A consolidação começa no dia 75 (02/01/2027).')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Conferi: abrir o Comitê' })).toBeNull();
    expect(screen.queryByText(/cores? confirmadas?$/)).toBeNull();
    await userEvent.selectOptions(campo, 'comite');
    expect(screen.getByText('Fase: em Comitê')).toBeInTheDocument();
    expect(screen.getByText('70 de 88 cores confirmadas')).toBeInTheDocument();
    expect(within(decisao()).getByRole('button', { name: 'Confirmar cor' })).toBeInTheDocument();
    // De volta à consolidação, o "Conferi" volta, e as confirmações somem da tela.
    await userEvent.selectOptions(campo, 'consolidacao');
    expect(screen.getByRole('button', { name: 'Conferi: abrir o Comitê' })).toBeInTheDocument();
    expect(screen.queryByText(/cores? confirmadas?$/)).toBeNull();
  });

  test('D4: a gestora pedagógica e a Líder só leem: sem conferir, confirmar nem publicar', async () => {
    renderTelaSemaforo(`${R}/comite`);
    await screen.findByRole('heading', { level: 2, name: 'Ciclo 4 · 2026' });
    await userEvent.selectOptions(screen.getByLabelText('Ver como'), 'lider');
    await userEvent.click(screen.getByRole('button', { name: 'Abrir' }));
    await userEvent.click(await screen.findByRole('link', { name: 'Comitê' }));
    await screen.findByRole('heading', { level: 2, name: 'Ciclo 4 · 2026' });
    expect(screen.getByText('Fase: em consolidação')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Conferi: abrir o Comitê' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Publicar Semáforo' })).toBeNull();
  });

  test('T1-05: sem vermelho imediato esperando o Comitê, não há faixa', async () => {
    await abrir(SEM_IMEDIATO);
    expect(screen.queryByText(/passou a vermelho fora do ciclo/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Convocar Comitê extraordinário' })).toBeNull();
  });

  test('T1-05: ao abrir, a faixa do vermelho imediato fica entre a Z1 e a Z2, com "Convocar Comitê extraordinário"', async () => {
    await abrir();
    const faixa = screen.getByText(/passou a vermelho fora do ciclo/).closest('[data-zona="5"]') as HTMLElement;
    expect(faixa).toHaveTextContent(
      'Vermelho imediato: Ibaretama-CE passou a vermelho fora do ciclo (1 reclamação). Gestora de referência e SPE já foram avisadas.',
    );
    const ciclo = screen.getByRole('heading', { level: 2, name: 'Ciclo 4 · 2026' });
    const resumo = screen.getByRole('list', { name: 'Resumo do ciclo' });
    expect(ciclo.compareDocumentPosition(faixa) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(faixa.compareDocumentPosition(resumo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(faixa).getByRole('button', { name: 'Convocar Comitê extraordinário' })).toBeInTheDocument();
  });

  test('T1-06: os 5 números grandes, com a quantidade sempre escrita', async () => {
    await abrir();
    const itens = within(screen.getByRole('list', { name: 'Resumo do ciclo' })).getAllByRole('listitem');
    expect(itens.map((i) => i.textContent)).toEqual([
      '88 municípios',
      '● 71 verde',
      '● 15 amarelo',
      '● 2 vermelho',
      // Decisão do dono (03/12): ▲ melhorou e ▼ piorou. Ibaretama (verde → vermelho), Horizonte (amarelo → vermelho) e
      // Maringá (verde → amarelo) pioraram.
      // B6: na consolidação, Mucambo e Jequié (vermelho → amarelo) e Sobral (amarelo → verde) melhoraram.
      '▲ 3 melhoraram · ▼ 3 pioraram mudaram de cor',
    ]);
    for (const i of itens) {
      for (const icone of within(i).queryAllByText(/^[●▲▼]$/)) expect(icone).toHaveAttribute('aria-hidden', 'true');
    }
    // `list-none` tira a lista do VoiceOver no Safari: o `role="list"` a devolve, nas três listas da tela.
    expect(screen.getByRole('list', { name: 'Resumo do ciclo' })).toHaveAttribute('role', 'list');
    expect(within(decisao()).getByRole('list', { name: 'Indicadores' })).toHaveAttribute('role', 'list');
    expect(coluna('Verde').querySelector('ul')).toHaveAttribute('role', 'list');
  });

  test('T1-06: depois de publicar, a Z2 conta a cor sugerida, como as colunas; a seta e o ▲/▼ comparam a cor publicada', async () => {
    const user = userEvent.setup();
    await abrir(FALTA_MARINGA);
    await user.selectOptions(screen.getByRole('combobox', { name: 'UF' }), 'PR');
    await user.click(cartao('Maringá-PR'));
    // Maringá era verde no ciclo anterior; o sistema sugere amarelo, e o Comitê confirma verde.
    await user.click(within(decisao()).getByRole('radio', { name: 'Verde' }));
    await user.type(within(decisao()).getByRole('textbox', { name: 'Justificativa' }), 'A ocorrência leve foi resolvida.');
    await user.click(within(decisao()).getByRole('button', { name: 'Confirmar cor' }));
    await user.click(publicar());
    expect(screen.getByText('Fase: publicado')).toBeInTheDocument();
    // Publicada, a cor deixa de ser "confirmada neste Comitê": o selo diz "publicada", como a Z6.
    expect(cartao('Maringá-PR')).toHaveTextContent('publicada: Verde');
    expect(cartao('Maringá-PR')).not.toHaveTextContent('piorou');
    await user.selectOptions(screen.getByRole('combobox', { name: 'UF' }), '');
    const itens = within(screen.getByRole('list', { name: 'Resumo do ciclo' })).getAllByRole('listitem');
    // O desenho usa os mesmos números na Z2 e no título das colunas (T1-06 e T1-08: 38/16/6): os dois contam a sugerida.
    expect(itens.map((i) => i.textContent)).toEqual([
      '88 municípios',
      '● 71 verde',
      '● 15 amarelo',
      '● 2 vermelho',
      '▲ 0 melhoraram · ▼ 2 pioraram mudaram de cor',
    ]);
    expect(z2IgualAsColunas()).toEqual([]);
  });

  test('T1-07: o filtro Cor, a Z2 e as colunas contam a mesma cor, a sugerida, também com uma cor confirmada diferente', async () => {
    const user = userEvent.setup();
    await abrir();
    await user.click(cartao('Maringá-PR'));
    // Maringá: sugerida amarela, e o Comitê confirma verde (sem publicar).
    await user.click(within(decisao()).getByRole('radio', { name: 'Verde' }));
    await user.type(within(decisao()).getByRole('textbox', { name: 'Justificativa' }), 'A ocorrência leve foi resolvida.');
    await user.click(within(decisao()).getByRole('button', { name: 'Confirmar cor' }));
    const resumo = (): string[] =>
      within(screen.getByRole('list', { name: 'Resumo do ciclo' }))
        .getAllByRole('listitem')
        .map((i) => i.textContent ?? '');
    expect(resumo().slice(0, 4)).toEqual(['88 municípios', '● 71 verde', '● 15 amarelo', '● 2 vermelho']);

    await user.selectOptions(screen.getByRole('combobox', { name: 'Cor' }), 'amarelo');
    expect(resumo().slice(0, 4)).toEqual(['15 municípios', '● 0 verde', '● 15 amarelo', '● 0 vermelho']);
    expect(cartao('Maringá-PR')).toHaveTextContent('confirmada: Verde');
    expect(coluna('Amarelo')).toContainElement(cartao('Maringá-PR'));
    expect(z2IgualAsColunas()).toEqual([]);

    await user.selectOptions(screen.getByRole('combobox', { name: 'Cor' }), 'verde');
    expect(resumo().slice(0, 4)).toEqual(['71 municípios', '● 71 verde', '● 0 amarelo', '● 0 vermelho']);
    expect(within(zona4()).queryByRole('button', { name: /^Maringá-PR / })).toBeNull();
  });

  test('WCAG 4.1.3: trocar um filtro anuncia quantos municípios ficaram', async () => {
    const user = userEvent.setup();
    await abrir();
    const anuncio = (texto: string): HTMLElement | null => screen.queryAllByText(texto).find((el) => el.closest('[aria-live="polite"]')) ?? null;
    await user.selectOptions(screen.getByRole('combobox', { name: 'UF' }), 'RJ');
    expect(anuncio('1 município com estes filtros.')).not.toBeNull();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Cor' }), 'vermelho');
    expect(anuncio('Nenhum município com estes filtros.')).not.toBeNull();
    await user.selectOptions(screen.getByRole('combobox', { name: 'UF' }), '');
    expect(anuncio('2 municípios com estes filtros.')).not.toBeNull();
  });

  test('T1-07: os 5 filtros recortam a Z2 e a Z4; à direita, "Exportar: PDF · planilha"', async () => {
    const user = userEvent.setup();
    await abrir();
    const rotulos = ['Gestora de referência', 'Coordenador', 'Projeto', 'UF', 'Cor'];
    const iniciais = ['Todas', 'Todos', 'Todos', 'Todas', 'Todas'];
    rotulos.forEach((r, i) => {
      const campo = screen.getByRole('combobox', { name: r });
      expect(within(campo).getAllByRole('option')[0]).toHaveTextContent(iniciais[i]!);
      expect(campo).toHaveValue('');
    });
    expect(screen.getByRole('button', { name: 'planilha' }).closest('p')).toHaveTextContent('Exportar: PDF · planilha');

    await user.selectOptions(screen.getByRole('combobox', { name: 'UF' }), 'PR');
    const doPR = DADOS.municipios.filter((m) => m.uf === 'PR').length;
    expect(within(screen.getByRole('list', { name: 'Resumo do ciclo' })).getAllByRole('listitem')[0]).toHaveTextContent(
      `${doPR} municípios`,
    );
    expect(nomesNaColuna(coluna('Amarelo'))).toContain('Maringá-PR');
    expect(within(zona4()).queryByRole('button', { name: /^Horizonte-CE / })).toBeNull();
  });

  test('N2: a planilha leva os municípios do recorte, com o que o cartão e a Z6 mostram', async () => {
    const user = userEvent.setup();
    const criar = vi.fn((_: Blob) => 'blob:comite');
    Object.assign(URL, { createObjectURL: criar, revokeObjectURL: () => undefined });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    await abrir();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Cor' }), 'vermelho');
    await user.click(screen.getByRole('button', { name: 'planilha' }));
    const texto = await new Promise<string>((ok) => {
      const leitor = new FileReader();
      leitor.onload = () => ok(String(leitor.result));
      leitor.readAsText(criar.mock.calls[0]![0]);
    });
    const linhas = texto.split('\r\n');
    const cabecalho = linhas[1]!.split(';');
    expect(cabecalho).toEqual([
      'Município',
      'UF',
      'Gestora de referência',
      'Cor sugerida',
      'Regra',
      'Motivo',
      'Mudança',
      'Média da pesquisa',
      'NPS do articulador',
      'Cronograma cumprido',
      'Ocorrências no trimestre',
      'Resposta à pesquisa',
      'Cor confirmada',
      'Justificativa',
    ]);
    // B6: na consolidação, Mucambo e Jequié saem do vermelho (amarelo em recuperação).
    expect(linhas.slice(2).map((l) => l.split(';')[0])).toEqual(['Ibaretama', 'Horizonte']);
    const ibaretama = linhas[2]!.split(';');
    expect(ibaretama[cabecalho.indexOf('Mudança')]).toBe('Piorou: era verde');
    expect(ibaretama[cabecalho.indexOf('Ocorrências no trimestre')]).toBe('1 reclamação · vermelho');
    // Horizonte não tem pesquisa no ciclo (T1-13).
    expect(linhas[3]!.split(';')[cabecalho.indexOf('Média da pesquisa')]).toBe('Sem dado');
    // d3 p10: o I3 do ciclo aberto, sem a escuta confirmada, é "Pendente", e não "Sem dado".
    expect(linhas[3]!.split(';')[cabecalho.indexOf('Cronograma cumprido')]).toBe('Pendente');
  });

  test('T1-08: "Municípios agrupados pela cor sugerida", em 3 colunas nesta ordem', async () => {
    await abrir();
    // Os títulos das colunas; o da Z6 (também h3, ao lado) fica de fora.
    const titulos = within(zona4())
      .getAllByRole('heading', { level: 3 })
      .filter((h) => !decisao().contains(h));
    expect(titulos.map((h) => h.textContent)).toEqual([
      '● Vermelho · 2',
      '● Amarelo · 15',
      '● Verde · 71',
    ]);
  });

  test('T1-09: cada cartão diz o nome, o motivo, a tendência e a tarefa mais urgente', async () => {
    const user = userEvent.setup();
    await abrir();
    const horizonte = cartao('Horizonte-CE');
    // "Cada cartão diz qual indicador definiu a cor": as ocorrências também.
    expect(horizonte).toHaveTextContent('Ocorrências: 1 reclamação · vermelho imediato');
    // Decisão do dono (03/12): ▼ piorou, a mesma seta do "▼ N pioraram" da Z2.
    expect(horizonte).toHaveTextContent('▼ piorou');
    expect(horizonte).not.toHaveTextContent('▲');
    expect(horizonte).toHaveTextContent('reunião com a Secretaria vence hoje');
    // A cor do extraordinário de 02/12 já foi publicada: o selo diz "publicada", a mesma palavra da Z6.
    expect(horizonte).toHaveTextContent('publicada');
    expect(horizonte).not.toHaveTextContent('confirmada');
    // O vermelho na hora que espera o Comitê, como o Município A do desenho. O contato de 48 h corridas já foi feito
    // (d3 p14): a tarefa mais urgente é a reunião com a Secretaria, que vence amanhã.
    const ibaretama = cartao('Ibaretama-CE');
    expect(ibaretama).toHaveTextContent('1 reclamação · vermelho imediato');
    expect(ibaretama).toHaveTextContent('▼ piorou');
    expect(ibaretama).toHaveTextContent('reunião com a Secretaria em 1 dia');
    await user.click(within(coluna('Verde')).getByRole('button', { name: /^\+ \d+ municípios$/ }));
    const sobral = cartao('Sobral-CE');
    // B6: na consolidação, Sobral soma o 2º ciclo limpo e volta ao verde (com o I3 do ciclo pendente, d3 p10).
    expect(sobral).toHaveTextContent('Sem alerta · 1 pendente');
    expect(sobral).not.toHaveTextContent('em recuperação');
    expect(sobral).toHaveTextContent('▲ melhorou');
    // A observação de formação vence em 06/01, a mais de 15 dias: o cartão fica sem o selo da tarefa.
    expect(sobral).not.toHaveTextContent('observação de formação');
    const maringa = cartao('Maringá-PR');
    expect(maringa).toHaveTextContent('Ocorrências: 1 leve');
    expect(maringa).toHaveTextContent('▼ piorou');
    expect(maringa).not.toHaveTextContent('▲');
    expect(nomesNaColuna(coluna('Verde'))[0]).toBeTruthy();
  });

  test('T1-09: o motivo do cartão não diz "todos verdes" quando não é verdade', async () => {
    const user = userEvent.setup();
    await abrir();
    for (const cor of ['Vermelho', 'Amarelo', 'Verde'] as const) await mostrarTudo(user, cor);
    // B6 (S3 do dono; d3 p13): na consolidação, nenhum cartão fica com a "cor mantida até o ciclo fechar". O vermelho e o
    // amarelo publicados sem alerta no ciclo viram amarelo em recuperação.
    expect(zona4()).not.toHaveTextContent('cor mantida até o ciclo fechar');
    for (const nome of ['Jequié-BA', 'Mucambo-CE', 'Alto Santo-CE']) {
      expect(cartao(nome)).not.toHaveTextContent('Todos verdes');
      expect(cartao(nome)).toHaveTextContent('em recuperação');
    }
    // Verde sem resposta com a pesquisa do ciclo aberta: a média e o NPS sem dado; o I3 e o I5 pendentes (d3 p10).
    expect(cartao(NOME_VERDE_SEM_RESPOSTA)).not.toHaveTextContent('Todos os indicadores verdes');
    expect(cartao(NOME_VERDE_SEM_RESPOSTA)).toHaveTextContent('Sem alerta · 2 pendentes · 2 sem dado');
    // Verde que respondeu a pesquisa, com o I3 pendente (o relatório do ciclo ainda pode chegar): não é "sem dado".
    expect(cartao(VERDE_QUE_RESPONDEU)).toHaveTextContent('Sem alerta · 1 pendente');
    expect(cartao(VERDE_QUE_RESPONDEU)).not.toHaveTextContent('sem dado');
    // "Todos verdes no ciclo" só junto do "em recuperação", como o Município E do desenho.
    const todos = within(zona4()).getAllByRole('button', { name: /-[A-Z]{2} / });
    for (const c of todos.filter((b) => b.textContent?.includes('Todos verdes no ciclo'))) expect(c).toHaveTextContent('em recuperação');
    // "Todos os indicadores verdes" só com os 5 indicadores verdes.
    const id = (b: HTMLElement) => DADOS.municipios.find((m) => b.textContent?.startsWith(`${m.nome}-${m.uf}`))!.id;
    // No ciclo aberto, o I3 fica pendente até o relatório do ciclo (d3 p10): nenhum verde tem os 5 com dado em 07/12.
    const verdes = todos.filter((b) => b.textContent?.includes('Todos os indicadores verdes'));
    for (const c of verdes) expect(sugerida(DADOS, id(c)).sem_dado).toEqual([]);
  });

  test('T1-09: a coluna Verde abre com quem tem os indicadores verdes, e os "sem dado" vêm depois, como no desenho', async () => {
    await abrir();
    const visiveis = within(coluna('Verde')).getAllByRole('button', { name: /-[A-Z]{2} / });
    expect(visiveis).toHaveLength(3);
    for (const c of visiveis) expect(c).not.toHaveTextContent('sem dado');
    // No ciclo aberto, os 4 indicadores com dado verdes e o I3 pendente (d3 p10) vêm antes de quem tem "sem dado".
    for (const c of visiveis) expect(c).toHaveTextContent('Sem alerta · 1 pendente');
  });

  test('T1-10 e N7: "+ N municípios" mostra o resto da coluna ali mesmo, com o foco no primeiro que apareceu', async () => {
    const user = userEvent.setup();
    await abrir();
    // O vermelho que espera o Comitê vem primeiro.
    expect(nomesNaColuna(coluna('Vermelho'))).toEqual(['Ibaretama-CE', 'Horizonte-CE']);
    expect(within(coluna('Vermelho')).queryByRole('button', { name: /^\+/ })).toBeNull();
    expect(within(coluna('Verde')).getByRole('button', { name: '+ 68 municípios' })).toBeInTheDocument();
    const amarelo = coluna('Amarelo');
    // Na coluna, quem mudou de cor e quem está em recuperação vêm antes do nome, como no desenho (Maringá ▼ piorou e o
    // Sobral em recuperação entre os 3 primeiros do amarelo; depois, Candeias, com o contato do amarelo vencido).
    // B6: Mucambo e Jequié (vermelho → amarelo em recuperação, ▲ melhorou) vêm antes de Maringá.
    expect(nomesNaColuna(amarelo)).toEqual(['Mucambo-CE', 'Jequié-BA', 'Maringá-PR']);
    await user.click(within(amarelo).getByRole('button', { name: '+ 12 municípios' }));
    const nomes = nomesNaColuna(coluna('Amarelo'));
    expect(nomes).toHaveLength(15);
    expect(within(coluna('Amarelo')).queryByRole('button', { name: /^\+/ })).toBeNull();
    expect(document.activeElement).toBe(cartao(nomes[3]!));
  });

  test('T1-11 e N6: o cartão é um botão que abre a Z6; a seleção muda e o foco vai para a decisão', async () => {
    const user = userEvent.setup();
    await abrir();
    // O primeiro da fila (o vermelho) já vem escolhido, como no desenho. No computador, a Z6 é uma só, ao lado: o
    // cartão escolhido é o atual (aria-current), não um painel aberto (aria-expanded).
    expect(cartao('Ibaretama-CE')).toHaveAttribute('aria-current', 'true');
    expect(cartao('Ibaretama-CE')).not.toHaveAttribute('aria-expanded');
    expect(decisao()).toHaveAccessibleName('Decisão · Ibaretama-CE');
    expect(cartao('Ibaretama-CE')).toHaveAttribute('aria-controls', decisao().id);
    await user.click(cartao('Mucambo-CE'));
    expect(cartao('Mucambo-CE')).toHaveAttribute('aria-current', 'true');
    expect(cartao('Ibaretama-CE')).not.toHaveAttribute('aria-current');
    expect(decisao()).toHaveAccessibleName('Decisão · Mucambo-CE');
    // A Z6 fica dentro da Z4 (h2), ao lado das colunas (h3): o título dela é h3.
    expect(document.activeElement).toBe(within(decisao()).getByRole('heading', { level: 3 }));
    // No computador, a Z6 fica ao lado das colunas, não dentro do cartão.
    expect(cartao('Mucambo-CE').closest('li')!.contains(decisao())).toBe(false);
  });

  test('T1-12 e N5: a Z6 diz a cor sugerida e a regra; o nome no título leva à Ficha', async () => {
    const user = userEvent.setup();
    await abrir();
    await user.click(cartao('Horizonte-CE'));
    const z6 = decisao();
    expect(within(z6).getByRole('link', { name: 'Horizonte-CE' })).toHaveAttribute('href', `${R}/municipio/${HORIZONTE}`);
    expect(z6).toHaveTextContent('Cor sugerida pelo sistema');
    expect(z6).toHaveTextContent('Vermelho Regra: vermelho imediato');
    // B6: Sobral fecha o 2º ciclo limpo e volta ao verde; Jequié, sem alerta no ciclo, fica amarelo em recuperação.
    await user.click(cartao('Sobral-CE'));
    expect(decisao()).toHaveTextContent('Regra: todos verdes com dado (1 pendente)');
    await user.click(cartao('Jequié-BA'));
    expect(decisao()).toHaveTextContent('Regra: em recuperação');
    await user.click(cartao('Maringá-PR'));
    expect(decisao()).toHaveTextContent('Regra: pior indicador');
  });

  test('T1-12 e V2 p13: "todos verdes", sem a cor mantida na consolidação (B6) e o ciclo limpo com indicador sem dado', async () => {
    const user = userEvent.setup();
    await abrir();
    // No ciclo aberto, o I3 pendente fica fora da regra, como o sem dado, e a regra diz qual dos dois (d3 p10).
    await user.click(within(coluna('Verde')).getAllByRole('button', { name: /Sem alerta · 1 pendente/ })[0]!);
    expect(within(decisao()).getByText(/^Regra:/)).toHaveTextContent(/^Regra: todos verdes com dado \(1 pendente\)$/);
    await mostrarTudo(user, 'Amarelo');
    await user.click(cartao('Jequié-BA'));
    // B6 (S3 do dono): a "cor publicada mantida até o ciclo fechar" fica só na fase aberta.
    expect(decisao()).toHaveTextContent('Regra: em recuperação');
    expect(decisao()).not.toHaveTextContent('mantida até o ciclo fechar');
    // V2 p13: o ciclo limpo é "todos os indicadores com dado em verde".
    await mostrarTudo(user, 'Verde');
    await user.click(cartao(NOME_VERDE_SEM_RESPOSTA));
    expect(decisao()).toHaveTextContent('Regra: todos verdes com dado (2 pendentes · 2 sem dado)');
  });

  test('T1-13 e WCAG 1.4.1: os 5 indicadores na ordem do desenho, com o valor e o nome da cor numa pílula', async () => {
    const user = userEvent.setup();
    await abrir();
    const linhas = (): string[] =>
      within(within(decisao()).getByRole('list', { name: 'Indicadores' }))
        .getAllByRole('listitem')
        .map((l) => l.textContent ?? '');
    await user.click(cartao('Horizonte-CE'));
    expect(linhas()).toEqual([
      'Média da pesquisa— Sem dado',
      'NPS do articulador— Sem dado',
      'Cronograma cumprido◷ Pendente',
      'Ocorrências no trimestre1 reclamação · vermelho',
      // d3 p10: a pesquisa enviada (01/12) e ainda no prazo é "pendente"; "sem dado" é a não enviada.
      'Resposta à pesquisa◷ Pendente',
    ]);
    await mostrarTudo(user, 'Verde');
    await user.click(cartao(VERDE_QUE_RESPONDEU));
    expect(linhas()[4]).toBe('Resposta à pesquisarespondeu · verde');
  });

  test('T1-14 e N3 a N5: "Evidências:" com os links para a Ficha', async () => {
    const user = userEvent.setup();
    await abrir();
    await user.click(cartao('Horizonte-CE'));
    const z6 = decisao();
    expect(within(z6).getByText('Evidências:').closest('p')).toHaveTextContent(
      'Evidências: ata da escuta · observação de formação · ficha completa',
    );
    expect(within(z6).getByRole('link', { name: 'ata da escuta' })).toHaveAttribute('href', `${R}/municipio/${HORIZONTE}?aba=escutas`);
    expect(within(z6).getByRole('link', { name: 'observação de formação' })).toHaveAttribute(
      'href',
      `${R}/municipio/${HORIZONTE}?aba=observacoes`,
    );
    expect(within(z6).getByRole('link', { name: 'ficha completa' })).toHaveAttribute('href', `${R}/municipio/${HORIZONTE}`);
    // Como no desenho, a linha quebra entre os links, e não no meio de um deles.
    for (const nome of ['ata da escuta', 'observação de formação', 'ficha completa']) {
      expect(within(z6).getByRole('link', { name: nome })).toHaveStyle({ whiteSpace: 'nowrap' });
    }
  });

  test('T1-15: rádios com a sugerida marcada; a justificativa é exigida só quando a cor muda', async () => {
    const user = userEvent.setup();
    await abrir();
    // Ibaretama, o primeiro da fila, já vem escolhido e ainda sem cor confirmada.
    const z6 = decisao();
    const grupo = within(z6).getByRole('group', { name: 'Cor confirmada' });
    expect(within(grupo).getAllByRole('radio').map((r) => r.getAttribute('value'))).toEqual(['verde', 'amarelo', 'vermelho']);
    expect(within(grupo).getByRole('radio', { name: 'Vermelho' })).toBeChecked();
    expect(grupo).not.toHaveTextContent(/Já (confirmada|publicada)/);
    const campo = within(z6).getByRole('textbox', { name: 'Justificativa' });
    expect(campo).toHaveAccessibleDescription('obrigatória só se a cor mudar');

    await user.click(within(grupo).getByRole('radio', { name: 'Amarelo' }));
    await user.click(within(z6).getByRole('button', { name: 'Confirmar cor' }));
    expect(campo).toHaveAttribute('aria-invalid', 'true');
    expect(campo).toHaveAccessibleDescription(/A cor é diferente da sugerida \(Vermelho\)\. Escreva a justificativa do Comitê\./);
    expect(within(z6).getByRole('alert')).toHaveTextContent('A cor é diferente da sugerida');
    // O foco vai para o campo, que lê o erro (aria-describedby), também no 2º envio, quando o alerta não muda.
    expect(campo).toHaveFocus();
    await user.click(within(z6).getByRole('button', { name: 'Confirmar cor' }));
    expect(campo).toHaveFocus();
    expect(screen.getByText('70 de 88 cores confirmadas')).toBeInTheDocument();

    await user.type(campo, 'A Secretaria respondeu a pesquisa por e-mail.');
    await user.click(within(z6).getByRole('button', { name: 'Confirmar cor' }));
    expect(campo).not.toHaveAttribute('aria-invalid');
    expect(screen.getByText('71 de 88 cores confirmadas')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Cor de Ibaretama-CE confirmada: Amarelo.');
    expect(cartao('Ibaretama-CE')).toHaveTextContent('confirmada: Amarelo');
    // A Z6 diz que a cor já foi confirmada, e o botão fica para quem quiser mudar.
    expect(within(decisao()).getByRole('group', { name: 'Cor confirmada' })).toHaveTextContent('Já confirmada neste Comitê: Amarelo.');
    expect(within(decisao()).getByRole('button', { name: 'Confirmar cor' })).toBeInTheDocument();
    // Horizonte já tem a cor publicada pelo extraordinário de 02/12.
    await user.click(cartao('Horizonte-CE'));
    expect(within(decisao()).getByRole('group', { name: 'Cor confirmada' })).toHaveTextContent('Já publicada neste ciclo: Vermelho.');

    // Confirmar a sugerida não pede justificativa.
    await user.click(cartao('Maringá-PR'));
    await user.click(within(decisao()).getByRole('button', { name: 'Confirmar cor' }));
    expect(screen.getByText('72 de 88 cores confirmadas')).toBeInTheDocument();
    expect(cartao('Maringá-PR')).toHaveTextContent('confirmada');
  });

  test('N9 e N10: confirmar não publica; com todas confirmadas, "Publicar Semáforo" publica o ciclo e as tarefas nascem', async () => {
    const user = userEvent.setup();
    await abrir(FALTA_MARINGA);
    expect(screen.getByText('87 de 88 cores confirmadas')).toBeInTheDocument();
    await user.selectOptions(screen.getByRole('combobox', { name: 'UF' }), 'PR');
    await user.click(cartao('Maringá-PR'));
    await user.click(within(decisao()).getByRole('button', { name: 'Confirmar cor' }));
    expect(screen.getByText('88 de 88 cores confirmadas')).toBeInTheDocument();
    // Confirmada, mas ainda não publicada: nenhuma tarefa nasceu.
    expect(cartao('Maringá-PR')).not.toHaveTextContent('contato com o articulador');
    expect(publicar()).not.toHaveAttribute('aria-disabled');
    expect(publicar()).toHaveAccessibleDescription('88 de 88 cores confirmadas');

    await user.click(publicar());
    expect(screen.getByRole('status')).toHaveTextContent('Semáforo do ciclo publicado: 88 cores. As tarefas começam hoje (07/12/2026).');
    // O botão trava; o foco vai para o aviso, e não para o topo da página.
    expect(screen.getByRole('status')).toHaveFocus();
    expect(screen.getByText('Fase: publicado')).toBeInTheDocument();
    // O contato com o articulador vence em 10 dias úteis (21/12): cinza, com os dias que faltam.
    expect(cartao('Maringá-PR')).toHaveTextContent('contato com o articulador em 14 dias');
    // T1-17: publicado, tudo travado.
    expect(publicar()).toHaveAttribute('aria-disabled', 'true');
    expect(within(decisao()).queryByRole('group', { name: 'Cor confirmada' })).toBeNull();
    expect(within(decisao()).queryByRole('button', { name: 'Confirmar cor' })).toBeNull();
    expect(decisao()).toHaveTextContent(/Cor publicada: ● Amarelo/);
    // A cor é a sugerida: não há justificativa a mostrar.
    expect(within(decisao()).queryByText(/^Justificativa:/)).toBeNull();
  });

  test('V2 p17: a Z6 só de leitura diz por que o Comitê mudou a cor, antes e depois de publicar', async () => {
    const user = userEvent.setup();
    await abrir(FALTA_MARINGA);
    await user.selectOptions(screen.getByRole('combobox', { name: 'UF' }), 'PR');
    await user.click(cartao('Maringá-PR'));
    await user.click(within(decisao()).getByRole('radio', { name: 'Vermelho' }));
    await user.type(within(decisao()).getByRole('textbox', { name: 'Justificativa' }), 'Teste');
    await user.click(within(decisao()).getByRole('button', { name: 'Confirmar cor' }));
    await user.click(publicar());
    expect(decisao()).toHaveTextContent(/Cor publicada: ● Vermelho/);
    expect(within(decisao()).getByText(/^Justificativa:/)).toHaveTextContent('Justificativa: Teste');
  });

  test('D4 e V2 p17: a Líder lê a cor confirmada e a justificativa do Comitê', async () => {
    const user = userEvent.setup();
    await abrir();
    await user.click(cartao('Mucambo-CE'));
    await user.click(within(decisao()).getByRole('radio', { name: 'Amarelo' }));
    await user.type(within(decisao()).getByRole('textbox', { name: 'Justificativa' }), 'Teste');
    await user.click(within(decisao()).getByRole('button', { name: 'Confirmar cor' }));
    await user.selectOptions(screen.getByLabelText('Ver como'), 'lider');
    await user.click(screen.getByRole('button', { name: 'Abrir' }));
    await user.click(within(await screen.findByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: 'Comitê' }));
    await screen.findByRole('heading', { level: 2, name: 'Ciclo 4 · 2026' });
    await user.click(cartao('Mucambo-CE'));
    expect(decisao()).toHaveTextContent(/Cor confirmada: ● Amarelo/);
    expect(within(decisao()).getByText(/^Justificativa:/)).toHaveTextContent('Justificativa: Teste');
  });

  test('N8 e P9: o extraordinário abre só com os convocados e publica só eles', async () => {
    const user = userEvent.setup();
    await abrir();
    await user.click(screen.getByRole('button', { name: 'Convocar Comitê extraordinário' }));
    // O botão some; o foco vai para o aviso, e não para o topo da página.
    expect(screen.getByRole('status')).toHaveFocus();
    expect(screen.getByText('Comitê extraordinário', { selector: '.sem-selo' })).toBeInTheDocument();
    expect(screen.getByText('0 de 1 cor confirmada')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Resumo do ciclo' })).getAllByRole('listitem')[0]).toHaveTextContent(/^1 município$/);
    expect(nomesNaColuna(coluna('Vermelho'))).toEqual(['Ibaretama-CE']);
    expect(coluna('Amarelo')).toHaveTextContent('Nenhum município nesta cor');

    const z6 = decisao();
    await user.click(within(z6).getByRole('radio', { name: 'Amarelo' }));
    await user.type(within(z6).getByRole('textbox', { name: 'Justificativa' }), 'A reclamação foi resolvida.');
    await user.click(within(z6).getByRole('button', { name: 'Confirmar cor' }));
    expect(screen.getByText('1 de 1 cor confirmada')).toBeInTheDocument();
    await user.click(publicar());
    expect(screen.getByRole('status')).toHaveFocus();
    // A cor mudou: as tarefas do amarelo nascem na publicação.
    expect(screen.getByRole('status')).toHaveTextContent('Comitê extraordinário publicado: 1 cor. As tarefas começam hoje (07/12/2026).');

    // Publicado o extraordinário, a tela volta ao ordinário, com Ibaretama e Horizonte já decididos.
    expect(screen.getByText('Comitê ordinário', { selector: '.sem-selo' })).toBeInTheDocument();
    expect(screen.getByText('71 de 88 cores confirmadas')).toBeInTheDocument();
    expect(screen.getByText('Fase: em Comitê')).toBeInTheDocument();
    expect(screen.queryByText(/passou a vermelho fora do ciclo/)).toBeNull();
  });

  test('N8: confirmado o vermelho imediato, as tarefas dele seguem com os prazos que já correm', async () => {
    const user = userEvent.setup();
    await abrir();
    await user.click(screen.getByRole('button', { name: 'Convocar Comitê extraordinário' }));
    await user.click(within(decisao()).getByRole('button', { name: 'Confirmar cor' }));
    await user.click(publicar());
    expect(screen.getByRole('status')).toHaveTextContent(
      'Comitê extraordinário publicado: 1 cor. As tarefas do vermelho imediato seguem com os prazos que já correm.',
    );
    expect(cartao('Ibaretama-CE')).toHaveTextContent('reunião com a Secretaria em 1 dia');
  });

  test('T1-05: a faixa diz a regra do vermelho imediato, e não o valor ("NPS abaixo de 7")', async () => {
    const m = DADOS.municipios.find((x) => x.nome === 'Acopiara' && x.uf === 'CE')!;
    const depois: DadosSemaforo = {
      ...DADOS,
      respostas: [
        ...DADOS.respostas,
        {
          id: Math.max(...DADOS.respostas.map((r) => r.id)) + 1,
          municipio: m.id,
          ciclo: DADOS.ciclo_atual,
          respondida_em: DADOS.data_referencia,
          no_prazo: true,
          funcao_respondente: 'Articulador(a) municipal',
          identificacao: null,
          itens: [4, 4, 4, 4, 4, 4],
          nps: 2,
          comentario: '',
        },
      ],
    };
    await abrir(aplicarVermelhoAutomatico(depois, m.id, DADOS.data_referencia));
    expect(screen.getByText(/passaram a vermelho fora do ciclo/)).toHaveTextContent(
      'Ibaretama-CE (1 reclamação) e Acopiara-CE (NPS abaixo de 7) passaram a vermelho fora do ciclo.',
    );
  });

  test('T1-05: a regra quebrada só vale para o indicador em vermelho; o NPS que subiu para amarelo vem com o valor', async () => {
    const m = VERDE_SEM_RESPOSTA;
    const id = Math.max(...DADOS.respostas.map((r) => r.id)) + 1;
    const resposta = (n: number, nps: number) => ({
      id: id + n,
      municipio: m.id,
      ciclo: DADOS.ciclo_atual,
      respondida_em: DADOS.data_referencia,
      no_prazo: true,
      funcao_respondente: 'Articulador(a) municipal',
      identificacao: null,
      itens: [4, 3, 4, 3, 4, 4],
      nps,
      comentario: '',
    });
    // NPS 4 na 1ª resposta: vermelho na hora. NPS 10 na 2ª: o NPS vai a 7,00 (amarelo), e o município segue esperando o Comitê.
    const primeira = { ...DADOS, respostas: [...DADOS.respostas, resposta(0, 4)] };
    const vermelho = aplicarVermelhoAutomatico(primeira, m.id, DADOS.data_referencia);
    const depois: DadosSemaforo = { ...vermelho, respostas: [...vermelho.respostas, resposta(1, 10)] };
    expect(avaliarMunicipio(depois, m.id).aguardando_comite).toBe(true);
    await abrir(depois);
    const faixa = screen.getByText(/passaram a vermelho fora do ciclo/);
    expect(faixa).toHaveTextContent(`${NOME_VERDE_SEM_RESPOSTA} (NPS 7,00)`);
    expect(faixa).not.toHaveTextContent('abaixo de');
  });

  test('T1-16 e D4: a gestora pedagógica só lê: sem rádios, justificativa, "Confirmar cor" e "Publicar Semáforo"', async () => {
    const user = userEvent.setup();
    await abrir();
    await user.selectOptions(screen.getByLabelText('Ver como'), 'pedagogica');
    await user.click(screen.getByRole('button', { name: 'Abrir' }));
    await user.click(within(await screen.findByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: 'Comitê' }));
    await screen.findByRole('heading', { level: 2, name: 'Ciclo 4 · 2026' });
    expect(screen.queryByRole('button', { name: 'Publicar Semáforo' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Convocar Comitê extraordinário' })).toBeNull();
    await user.click(cartao('Horizonte-CE'));
    const z6 = decisao();
    expect(within(z6).queryByRole('group', { name: 'Cor confirmada' })).toBeNull();
    expect(within(z6).queryByRole('textbox')).toBeNull();
    expect(within(z6).queryByRole('button', { name: 'Confirmar cor' })).toBeNull();
    // Horizonte já tem a cor publicada pelo extraordinário de 02/12.
    expect(z6).toHaveTextContent(/Cor publicada: ● Vermelho/);
  });

  test('T1-17: coluna vazia e filtro sem resultado', async () => {
    const user = userEvent.setup();
    await abrir();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Cor' }), 'vermelho');
    expect(coluna('Amarelo')).toHaveTextContent('Nenhum município nesta cor');
    expect(coluna('Verde')).toHaveTextContent('Nenhum município nesta cor');
    await user.selectOptions(screen.getByRole('combobox', { name: 'UF' }), 'PR');
    expect(zona4()).toHaveTextContent('Nenhum município com estes filtros.');
    expect(screen.queryByRole('region', { name: /^Decisão · / })).toBeNull();
  });

  test('4.2: no celular, uma coluna; a Z6 abre logo abaixo do cartão escolhido e recebe o foco', async () => {
    const user = userEvent.setup();
    act(() => definirLarguraTela(360));
    await abrir();
    expect(within(zona4()).queryAllByRole('button', { expanded: true })).toHaveLength(0);
    expect(screen.queryByRole('region', { name: /^Decisão · / })).toBeNull();
    await user.click(cartao('Mucambo-CE'));
    const z6 = decisao();
    expect(cartao('Mucambo-CE').closest('li')!.contains(z6)).toBe(true);
    expect(cartao('Mucambo-CE').nextElementSibling).toBe(z6);
    // Dentro da coluna (h3), o título da decisão desce um nível: os cartões seguintes não ficam embaixo dele.
    expect(document.activeElement).toBe(within(z6).getByRole('heading', { level: 4, name: 'Decisão · Mucambo-CE' }));
    // No celular, o cartão abre e fecha a decisão logo abaixo dele (aria-expanded).
    expect(cartao('Mucambo-CE')).toHaveAttribute('aria-expanded', 'true');
    expect(cartao('Mucambo-CE')).not.toHaveAttribute('aria-current');
    // Só o cartão aberto aponta para a decisão: os fechados não controlam a decisão de outro município.
    expect(cartao('Mucambo-CE')).toHaveAttribute('aria-controls', z6.id);
    expect(cartao('Ibaretama-CE')).toHaveAttribute('aria-expanded', 'false');
    expect(cartao('Ibaretama-CE')).not.toHaveAttribute('aria-controls');
    // Tocar de novo no cartão fecha a decisão.
    await user.click(cartao('Mucambo-CE'));
    expect(screen.queryByRole('region', { name: /^Decisão · / })).toBeNull();
  });

  test('4.2: no celular, depois de "Confirmar cor", o foco vai ao cartão, com o selo "confirmada", e a decisão segue aberta', async () => {
    const user = userEvent.setup();
    act(() => definirLarguraTela(360));
    await abrir();
    await user.click(cartao('Mucambo-CE'));
    await user.click(within(decisao()).getByRole('button', { name: 'Confirmar cor' }));
    expect(cartao('Mucambo-CE')).toHaveFocus();
    expect(cartao('Mucambo-CE')).toHaveTextContent('confirmada');
    expect(cartao('Mucambo-CE').nextElementSibling).toBe(decisao());
  });

  test('a Z6 fecha a fila: depois de "Confirmar cor", o foco volta ao cartão, para o Tab seguir a fila', async () => {
    const user = userEvent.setup();
    await abrir();
    await mostrarTudo(user, 'Amarelo');
    await user.click(cartao('Mucambo-CE'));
    await user.click(within(decisao()).getByRole('button', { name: 'Confirmar cor' }));
    expect(screen.getByRole('status')).toHaveTextContent('Cor de Mucambo-CE confirmada: Amarelo.');
    expect(cartao('Mucambo-CE')).toHaveFocus();
  });

  test('N4: "Voltar ao Comitê", depois da ficha completa, volta ao município escolhido, com os filtros', async () => {
    const user = userEvent.setup();
    await abrir();
    await user.selectOptions(screen.getByRole('combobox', { name: 'UF' }), 'BA');
    await mostrarTudo(user, 'Amarelo');
    const amarelos = nomesNaColuna(coluna('Amarelo'));
    const quarto = amarelos[3]!;
    await user.click(cartao(quarto));
    await user.click(within(decisao()).getByRole('link', { name: 'ficha completa' }));
    await user.click(await screen.findByRole('link', { name: 'Voltar ao Comitê' }));
    await screen.findByRole('heading', { level: 2, name: 'Ciclo 4 · 2026' });
    expect(decisao()).toHaveAccessibleName(`Decisão · ${quarto}`);
    expect(cartao(quarto)).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('combobox', { name: 'UF' })).toHaveValue('BA');
    // A coluna aberta pela volta não fecha ao escolher outro cartão dela: a lista não some debaixo da pessoa.
    expect(nomesNaColuna(coluna('Amarelo'))).toEqual(amarelos);
    await user.click(cartao(amarelos[0]!));
    expect(nomesNaColuna(coluna('Amarelo'))).toEqual(amarelos);
  });

  test('N4: "ficha completa" logo depois do cartão leva o município na volta, antes de o endereço novo chegar à tela', async () => {
    // O router põe a troca do endereço numa transição (React.startTransition): o cartão escolhido aparece na hora, o
    // `useLocation` só depois. Os cliques vão direto no DOM, fora do `act`, para a transição não terminar entre eles
    // (no CI lento, o Playwright clicava na "ficha completa" ~80 ms depois do cartão e voltava sem `?municipio=`).
    await abrir();
    const nome = nomesNaColuna(coluna('Vermelho'))[1]!;
    cartao(nome).click();
    await Promise.resolve();
    // A escolha já está na tela; só o endereço lido pelo `useLocation` ainda é o antigo.
    expect(decisao()).toHaveAccessibleName(`Decisão · ${nome}`);
    // O clique na "ficha completa" vai dentro do `act`: ele acontece na hora (o endereço ainda é o antigo, que é a
    // corrida em teste), e o `act` só devolve depois de a Ficha estar desenhada. Antes, um `findByRole` esperava a Ficha
    // pelo 1 s padrão; no CI carregado ela levou mais (medido 1,3 s com 0,3 de CPU) e cada consulta por papel custava
    // ~0,9 s, tirados da própria renderização. Na noturna de 10/12 (12e210bd), as 3 tentativas falharam assim.
    const fichaCompleta = within(decisao()).getByRole('link', { name: 'ficha completa' });
    await act(async () => {
      fichaCompleta.click();
    });
    const voltar = screen.getByRole('link', { name: 'Voltar ao Comitê' });
    expect(screen.getByRole('heading', { level: 1, name: 'Ficha do município' })).toBeInTheDocument();
    const id = DADOS.municipios.find((m) => `${m.nome}-${m.uf}` === nome)!.id;
    expect(voltar).toHaveAttribute('href', `${R}/comite?municipio=${id}`);
  });

  test('N4: a decisão que abre sozinha (1º da fila) também volta da Ficha ao cartão dela, com o foco nele', async () => {
    const user = userEvent.setup();
    await abrir();
    expect(decisao()).toHaveAccessibleName('Decisão · Ibaretama-CE');
    await user.click(within(decisao()).getByRole('link', { name: 'ficha completa' }));
    const voltar = await screen.findByRole('link', { name: 'Voltar ao Comitê' });
    expect(voltar).toHaveAttribute('href', `${R}/comite?municipio=${IBARETAMA}`);
    await user.click(voltar);
    await waitFor(() => expect(cartao('Ibaretama-CE')).toHaveFocus());
  });

  test('N4: "Comitê" no menu, com um filtro escolhido, volta a tela ao começo, como o endereço', async () => {
    const user = userEvent.setup();
    await abrir();
    await user.selectOptions(screen.getByRole('combobox', { name: 'UF' }), 'CE');
    await user.click(cartao('Horizonte-CE'));
    await user.click(within(screen.getByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: 'Comitê' }));
    expect(screen.getByRole('combobox', { name: 'UF' })).toHaveValue('');
    expect(within(screen.getByRole('list', { name: 'Resumo do ciclo' })).getAllByRole('listitem')[0]).toHaveTextContent(/^88 municípios$/);
    expect(decisao()).toHaveAccessibleName('Decisão · Ibaretama-CE');
  });

  test('endereço com valor fora das listas (link antigo) não recorta: a tela mostra e usa "Todas"', async () => {
    renderTelaSemaforo(`${R}/comite?cor=roxo&uf=XX`);
    await screen.findByRole('heading', { level: 2, name: 'Ciclo 4 · 2026' });
    expect(within(screen.getByRole('list', { name: 'Resumo do ciclo' })).getAllByRole('listitem')[0]).toHaveTextContent(/^88 municípios$/);
    expect(screen.getByRole('combobox', { name: 'Cor' })).toHaveValue('');
    expect(screen.getByRole('combobox', { name: 'UF' })).toHaveValue('');
  });

  test('N1: no PDF vão todos os municípios do recorte; na tela, a coluna mostra 3 e o "+ N municípios"', async () => {
    await abrir();
    const verde = coluna('Verde');
    // Fora da tela (e do leitor de tela) até a coluna abrir; na impressão, aparecem (`print:block`).
    const escondidos = [...verde.querySelectorAll('li[hidden]')];
    expect(escondidos).toHaveLength(68);
    for (const li of escondidos) expect(li).toHaveClass('print:block');
    expect(nomesNaColuna(verde)).toHaveLength(3);
    expect(within(verde).getByRole('button', { name: '+ 68 municípios' })).toHaveClass('print:hidden');
  });

  test('A11: o aviso de quem vê na versão real fica na faixa da demonstração, com o "Ver como", fora do painel', async () => {
    await abrir();
    const aviso = screen.getByText(/^Na versão real, quem vê esta tela/);
    expect(aviso.closest('.sem-painel')).toBeNull();
    expect(aviso.closest('[data-faixa-demonstracao]')).toContainElement(screen.getByLabelText('Ver como'));
  });

  // Publicar o lote grava as 88 decisões: o teste mais longo da tela.
  /** Os cartões ainda sem selo ao abrir (sem "confirmada" nem "publicada"), também os que ficam atrás do "+ N municípios". */
  const semSeloAoAbrir = (): string[] =>
    within(zona4())
      .getAllByRole('button', { name: /-[A-Z]{2} /, hidden: true })
      .filter((b) => !/confirmada|publicada/.test(b.textContent ?? ''))
      .map((b) => /^(.+?-[A-Z]{2}) /.exec(b.textContent ?? '')?.[1] ?? '');

  test('a demonstração abre com o Comitê pela metade: faltam os cartões que aparecem ao abrir e o topo da fila', async () => {
    await abrir();
    // Como no desenho, os cartões que aparecem ao abrir (os 3 primeiros de cada cor) vêm sem o selo "confirmada"; só
    // Horizonte, com a cor que o extraordinário de 02/12 já publicou, tem um selo, o "publicada".
    const visiveis = within(zona4()).getAllByRole('button', { name: /-[A-Z]{2} / });
    // B6: na consolidação, só 2 vermelhos (Ibaretama e Horizonte): 2 + 3 + 3 cartões ao abrir.
    expect(visiveis).toHaveLength(8);
    const comSelo = /confirmada|publicada/;
    expect(visiveis.filter((b) => comSelo.test(b.textContent ?? '')).map((b) => /^(.+?-[A-Z]{2}) /.exec(b.textContent ?? '')?.[1])).toEqual([
      'Horizonte-CE',
    ]);
    // Todos os cartões, também os que ficam atrás do "+ N municípios".
    const faltam = semSeloAoAbrir();
    // Os 3 primeiros de cada cor e o resto do topo da fila: quem espera o Comitê, quem mudou de cor, quem está em
    // recuperação e quem tem tarefa vencida ou vencendo hoje. Horizonte já tem a cor do extraordinário de 02/12.
    expect([...faltam].sort()).toEqual([...FALTAM_AO_ABRIR].sort());
    expect(screen.getByText(`${88 - faltam.length} de 88 cores confirmadas`)).toBeInTheDocument();
    expect(publicar()).toHaveAttribute('aria-disabled', 'true');
  });

  // Separado do anterior, e nos 19 cartões o `fireEvent` com busca pelo texto: com o `user.click` e o `getByRole` (2
  // cliques por cartão), o teste levava 38 s no Windows e passava dos 60 s na CI. O clique de cada cartão e a mesa de
  // decisão são testados nos outros testes; aqui o assunto é o lote acender o "Publicar" e publicar.
  test('a demonstração pela metade: confirmar os cartões que faltam acende o "Publicar Semáforo", e o lote publica', async () => {
    const user = userEvent.setup();
    await abrir();
    const faltam = semSeloAoAbrir();
    expect(faltam).toHaveLength(FALTAM_AO_ABRIR.length);
    // B6: o topo da fila passa dos 3 cartões de cada coluna; as colunas abrem para chegar a todos.
    for (const cor of ['Vermelho', 'Amarelo', 'Verde'] as const) await mostrarTudo(user, cor);
    // Busca pelo texto, e não pelo papel: o `getByRole` calcula o nome de todos os botões da tela a cada busca.
    const botoes = (): HTMLButtonElement[] => [...document.querySelectorAll('button')];
    for (const nome of faltam) {
      fireEvent.click(botoes().find((b) => b.textContent?.startsWith(`${nome} `))!);
      fireEvent.click(botoes().find((b) => b.textContent === 'Confirmar cor')!);
    }
    expect(screen.getByText('88 de 88 cores confirmadas')).toBeInTheDocument();
    expect(publicar()).not.toHaveAttribute('aria-disabled');
    await user.click(publicar());
    expect(screen.getByRole('status')).toHaveTextContent(/^Semáforo do ciclo publicado: 88 cores\./);
    expect(screen.getByText('Fase: publicado')).toBeInTheDocument();
  });

  test('P9: com o extraordinário aberto, o vermelho imediato novo aparece na Z5 e espera a próxima convocação', async () => {
    const user = userEvent.setup();
    const acopiara = DADOS.municipios.find((x) => x.nome === 'Acopiara' && x.uf === 'CE')!;
    function VermelhoNovo(): JSX.Element {
      const { registrarOcorrencia } = useSemaforoDemo();
      return (
        <button type="button" onClick={() => registrarOcorrencia({ municipio: acopiara.id, origem: 'fluxo_unico', tipo: 'reclamacao' })}>
          vermelho novo
        </button>
      );
    }
    render(
      <MemoryRouter initialEntries={[`${R}/comite`]}>
        <SemaforoDemoProvider>
          <VermelhoNovo />
          <Comite />
        </SemaforoDemoProvider>
      </MemoryRouter>,
    );
    await user.click(screen.getByRole('button', { name: 'Convocar Comitê extraordinário' }));
    await user.click(screen.getByRole('button', { name: 'vermelho novo' }));
    const faixa = screen.getByText(/passou a vermelho fora do ciclo/).closest('[data-zona="5"]') as HTMLElement;
    expect(faixa).toHaveTextContent('Vermelho imediato: Acopiara-CE passou a vermelho fora do ciclo (1 reclamação).');
    expect(faixa).toHaveTextContent('Espera a próxima convocação.');
    // Quem já está no Comitê em curso não repete na faixa; o novo fica fora do contador.
    expect(faixa).not.toHaveTextContent('Ibaretama-CE');
    expect(within(faixa).queryByRole('button')).toBeNull();
    expect(screen.getByText('0 de 1 cor confirmada')).toBeInTheDocument();
  });

  test('D1: "Como ler esta tela", com as 6 zonas e o "Por que assim" do desenho', async () => {
    await abrir();
    const comoLer = screen.getByText('Como ler esta tela').closest('details') as HTMLElement;
    expect(within(comoLer).getAllByRole('listitem').map((i) => i.textContent)).toEqual([
      '1Onde estou: ciclo, tipo de reunião e fase. “Publicar” só acende quando todas as cores forem confirmadas.',
      '2Visão de um olhar: quantos municípios em cada cor e quantos mudaram.',
      '3Recorte: filtros por gestora, coordenador, projeto, UF e cor.',
      '4Fila de decisão: o vermelho vem primeiro. Cada cartão diz qual indicador definiu a cor.',
      '5Alerta fora do ciclo: o vermelho imediato aparece no topo e permite convocar reunião extraordinária.',
      '6Decidir: ao clicar num cartão, abre o painel com cor sugerida, regra, indicadores e evidências.',
    ]);
    expect(comoLer).toHaveTextContent(
      'O Comitê decide município a município. Por isso a tela é uma fila (esquerda) e uma mesa de decisão (direita): ninguém precisa sair da página para confirmar uma cor.',
    );
  });
});
