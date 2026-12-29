/**
 * Tela 4 · Indicadores para a SPE (v3_p05; V2 p17 e p18), no desenho V3 (especificação de fidelidade de 02/12/2026,
 * T4-01 a T4-07 e N25 a N29; decisões D9 e D10; crítica: barras na cor da faixa e "ver os N" dos vermelhos). DADOS
 * SIMULADOS.
 */
import { act, cleanup, fireEvent, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { gerarDadosSimulados } from '../../dados/gerador';
import { IntegraDemoProvider, useIntegraDemo } from '../../dados/IntegraDemoContext';
import { definirMunicipiosInativos } from '../../dados/municipiosInativos';
import { calcularEquipe } from '../../ica/calculo';
import * as exportar from '../../ica/exportar';
import { VISUAL_SEMAFORO } from '../../visual';
import { avaliarMunicipio, gerarDadosSemaforo, HISTORIAS_SEMAFORO, periodoDoCiclo, SEMENTE_SEMAFORO, type DadosSemaforo, type SituacaoMunicipio } from '../dados';
import { PARAMETROS_PADRAO } from '../parametros';
import { estadoInicial, reducerSemaforoDemo } from '../SemaforoDemoContext';
import { duasCasas, mediaDaPesquisa, mediaNps, reuniaoEmDia } from '../regras';
import type { Ciclo, Cor } from '../tipos';
import { renderTelaSemaforo } from './telaSemaforo';

const R = '/integra/semaforo';
const DADOS = gerarDadosSemaforo();
// B6: a demonstração abre em consolidação, e a sugerida do ciclo atual segue as 5 regras do V3.
const SITUACOES = DADOS.municipios.map((m) => avaliarMunicipio(DADOS, m.id, undefined, { cicloAtualFechado: true }));
const TOTAL = DADOS.municipios.length;
/** O Período abre no último ciclo fechado (o publicado), como o "Ciclo 4 · 2026" do desenho; o ciclo aberto fica na lista. */
const FECHADO = DADOS.ciclos.filter((c) => periodoDoCiclo(c).fim < DADOS.data_referencia).at(-1)!;
const ABERTO = DADOS.ciclo_atual;
/** A cor do município no ciclo: a publicada; sem publicação, a sugerida. `null` antes do projeto. */
const corNoCiclo = (s: SituacaoMunicipio, ciclo: Ciclo): Cor | null => {
  const c = s.ciclos.find((x) => x.ciclo === ciclo)!;
  return c.antes_do_projeto ? null : (c.decisao?.cor_publicada ?? c.resultado.cor);
};
const ativasEm = (ciclo: Ciclo): SituacaoMunicipio[] => SITUACOES.filter((s) => corNoCiclo(s, ciclo) !== null);
const idDe = (h: { nome: string; uf: string }): number => DADOS.municipios.find((m) => m.nome === h.nome && m.uf === h.uf)!.id;
/**
 * Com os ciclos de 75 dias (motor1), o ciclo aberto tem também as leves respondidas de outubro e novembro. Para o caso do
 * tempo fora da meta, fica só a reclamação de Horizonte (54 h) entre as respondidas do ciclo aberto.
 */
const soAReclamacaoRespondida = (): DadosSemaforo => {
  const { inicio } = periodoDoCiclo(ABERTO);
  const horizonte = idDe(HISTORIAS_SEMAFORO.vermelho_prazo_hoje);
  return {
    ...DADOS,
    ocorrencias: DADOS.ocorrencias.filter((o) => o.data < inicio || o.respondida_em === null || (o.municipio === horizonte && o.tipo === 'reclamacao')),
  };
};
/** "rgb(…)" de "#rrggbb", como o jsdom devolve o estilo. */
const rgb = (hex: string): string => {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`;
};
const decimal = (n: number): string => n.toLocaleString('pt-BR');
/** O espaço inseparável. */
const N = '\u00a0';
/** "2026.4" → "Ciclo 4 · 2026", com espaços inseparáveis, como na tela. */
const NOME = (c: Ciclo): string => `Ciclo ${c.split('.')[1]} · ${c.split('.')[0]}`;
/** O município que entrou depois (Itaquiraí-MS): antes do projeto, ele não tem cor nem pesquisa. */
const NOVO = DADOS.municipios.find((m) => m.projetos.every((p) => p.desde !== undefined))!;

async function abrir(dados: DadosSemaforo = DADOS): Promise<HTMLElement> {
  renderTelaSemaforo(`${R}/indicadores`, dados);
  return screen.findByRole('heading', { level: 1, name: 'Indicadores para a SPE' });
}

const zona = (nome: string | RegExp): HTMLElement => screen.getByRole('region', { name: nome });
/** A Z2: o título leva o agrupamento escolhido ("Satisfação média por coordenador"). */
const Z2 = /^Satisfação média por/;
const escolherCiclo = (user: ReturnType<typeof userEvent.setup>, ciclo: Ciclo): Promise<void> =>
  user.selectOptions(screen.getByRole('combobox', { name: 'Período' }), ciclo);
const NOMES_DE_PROJETO = [...new Set(DADOS.municipios.flatMap((m) => m.projetos.map((p) => p.nome)))];
/** Os coordenadores com o ICA publicado (os com carteira), da mesma semente. */
const COM_ICA = (() => {
  const ica = gerarDadosSimulados(SEMENTE_SEMAFORO);
  const pesos = (ica.versoes_pesos.find((v) => v.id === ica.versao_vigente) ?? ica.versoes_pesos[0]!).pesos;
  return calcularEquipe(ica.base, pesos).coordenadores.filter((c) => !c.semMunicipios);
})();

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Tela 4 · cabeçalho e filtros (T4-01, T4-02)', { timeout: 60000 }, () => {
  test('T4-01: linha de cima, pergunta e a barra da SPE com "Indicadores para a SPE" ativo', async () => {
    const titulo = await abrir();
    expect(titulo.previousElementSibling).toHaveTextContent('Tela 4 · SPE');
    expect(screen.getByText('Pergunta que a tela responde:').closest('p')).toHaveTextContent(
      'Pergunta que a tela responde: o processo de acompanhamento está funcionando como foi combinado?',
    );
    const menu = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
    expect(within(menu).getByRole('link', { name: 'Indicadores para a SPE' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText('Perfil:').parentElement).toHaveTextContent('Perfil: SPE');
  });

  test('T4-02: "Saúde do processo de acompanhamento", os filtros Período, Gestora e Projeto e "Exportar: PDF · planilha"', async () => {
    await abrir();
    expect(screen.getByRole('heading', { level: 2, name: 'Saúde do processo de acompanhamento' })).toBeInTheDocument();
    const periodo = screen.getByRole('combobox', { name: 'Período' });
    // Abre no último ciclo publicado (no desenho, "Ciclo 4 · 2026", publicado em 28/11): o aberto ainda tem a pesquisa
    // correndo e a cor só sugerida (T5-09).
    expect(FECHADO).not.toBe(ABERTO);
    expect(periodo).toHaveValue(FECHADO);
    // Do mais novo para o mais antigo, como "Ciclo 4 · 2026" no desenho; o ciclo aberto diz que está aberto. O nome do
    // ciclo não parte na linha ("Ciclo 3" / "· 2026"): os espaços são inseparáveis.
    expect(within(periodo).getAllByRole('option').map((o) => o.textContent)).toEqual(
      [...DADOS.ciclos].reverse().map((c) => `${NOME(c)}${c === ABERTO ? ' (aberto)' : ''}`),
    );
    // Estreito como Gestora e Projeto ("Todas ▾" no desenho): o título e os filtros cabem numa linha a 1920 px.
    for (const nome of ['Período', 'Gestora', 'Projeto']) expect(screen.getByRole('combobox', { name: nome })).toHaveClass('sm:max-w-[9rem]');
    // O Período não corta "Ciclo 4 · 2026 (aberto)": onde o navegador sabe ajustar a caixa ao texto (field-sizing), ela
    // segue a opção escolhida; nos outros, fica o limite de 9rem.
    expect(periodo).toHaveClass('sm:[field-sizing:content]', 'sm:supports-[field-sizing:content]:max-w-none');
    expect(screen.getByRole('combobox', { name: 'Gestora' })).not.toHaveClass('sm:[field-sizing:content]');
    expect(within(screen.getByRole('combobox', { name: 'Gestora' })).getByRole('option', { selected: true })).toHaveTextContent('Todas');
    expect(within(screen.getByRole('combobox', { name: 'Projeto' })).getByRole('option', { selected: true })).toHaveTextContent('Todos');
    expect(screen.getByText(/^Exportar:/)).toHaveTextContent('Exportar: PDF · planilha');
  });

  test('N25: "planilha" baixa a Tela 4 com os filtros aplicados; "PDF" abre a impressão', async () => {
    const user = userEvent.setup();
    const baixar = vi.spyOn(exportar, 'baixarCsv').mockImplementation(() => undefined);
    const imprimir = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    await abrir();
    await user.click(screen.getByRole('button', { name: 'planilha' }));
    expect(baixar).toHaveBeenCalledOnce();
    const [arquivo, cabecalho, linhas] = baixar.mock.calls[0]!;
    expect(arquivo).toBe(`semaforo_indicadores_spe_${FECHADO}.csv`);
    expect(cabecalho.slice(0, 3)).toEqual(['Município', 'UF', 'Gestora de referência']);
    expect(linhas).toHaveLength(TOTAL);
    // Decisão 31: a maior nota, a menor e a média do NPS, das respostas dos projetos do município.
    const i = cabecalho.indexOf('NPS');
    expect(cabecalho.slice(i, i + 3)).toEqual(['NPS', 'NPS maior', 'NPS menor']);
    const { fim } = periodoDoCiclo(FECHADO);
    const notasDe = (id: number): number[] => DADOS.respostas.filter((r) => r.ciclo === FECHADO && r.municipio === id && r.respondida_em <= fim).map((r) => r.nps);
    const m = DADOS.municipios.find((x) => new Set(notasDe(x.id)).size > 1)!;
    const notas = notasDe(m.id);
    const linha = linhas.find((l) => l[0] === m.nome && l[1] === m.uf)!;
    expect(linha.slice(i + 1, i + 3)).toEqual([Math.max(...notas), Math.min(...notas)]);
    // A planilha traz o que as zonas mostram: as respostas no prazo (com elas se refaz a média de cada grupo da Z2), a cor
    // da pesquisa e a das ocorrências (a matriz da Z4) e a cor de cada ciclo do ano até o Período (a Z3).
    const doAno = DADOS.ciclos.filter((c) => c.startsWith(FECHADO.slice(0, 4)) && c <= FECHADO);
    // Na planilha, o nome do ciclo vai com espaço comum: quem filtra "Ciclo 4" no Excel, ou lê o arquivo num script, acha a coluna.
    expect(cabecalho.filter((h) => h.startsWith('Cor ('))).toEqual(doAno.map((c) => `Cor (Ciclo ${c.split('.')[1]} · ${c.split('.')[0]})`));
    expect(cabecalho.filter((h) => h.includes(N))).toEqual([]);
    const col = (nome: string): number => {
      expect(cabecalho).toContain(nome);
      return cabecalho.indexOf(nome);
    };
    const mucambo = linhas.find((l) => l[0] === HISTORIAS_SEMAFORO.divergente.nome && l[1] === HISTORIAS_SEMAFORO.divergente.uf)!;
    expect([mucambo[col('Cor da pesquisa')], mucambo[col('Cor das ocorrências (no trimestre)')]]).toEqual(['Vermelho', 'Verde']);
    const deMucambo = DADOS.respostas.filter((r) => r.ciclo === FECHADO && r.no_prazo && r.respondida_em <= fim && r.municipio === idDe(HISTORIAS_SEMAFORO.divergente));
    expect(mucambo[col('Respostas no prazo')]).toBe(deMucambo.length);

    const gestora = DADOS.pessoas[0]!;
    await user.selectOptions(screen.getByRole('combobox', { name: 'Gestora' }), String(gestora.id));
    await user.click(screen.getByRole('button', { name: 'planilha' }));
    expect(baixar.mock.calls[1]![2]).toHaveLength(DADOS.municipios.filter((m) => m.gestora_referencia === gestora.id).length);

    await user.click(screen.getByRole('button', { name: 'PDF' }));
    expect(imprimir).toHaveBeenCalledOnce();
  });

  test('T1-17 (filtro sem resultado): a frase no lugar das zonas; o cabeçalho e os filtros ficam', async () => {
    const user = userEvent.setup();
    const [gestora, projeto] = DADOS.pessoas
      .flatMap((g) => NOMES_DE_PROJETO.map((n) => [g, n] as const))
      .find(([g, n]) => !DADOS.municipios.some((m) => m.gestora_referencia === g.id && m.projetos.some((p) => p.nome === n)))!;
    await abrir();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Gestora' }), String(gestora.id));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Projeto' }), projeto);
    expect(screen.getByText('Nenhum município com estes filtros. Troque a gestora ou o projeto.')).toHaveAttribute('role', 'status');
    // Nada de metas em "—", "nenhum município em vermelho" ou "0 de 0": as zonas saem.
    expect(screen.queryByText('nenhum município em vermelho')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Metas do processo' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Distribuição do ICA' })).toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: 'Saúde do processo de acompanhamento' })).toBeInTheDocument();
    expect(screen.getByText(/^Exportar:/)).toBeInTheDocument();
    // Voltar a "Todos" traz as zonas de volta.
    await user.selectOptions(screen.getByRole('combobox', { name: 'Projeto' }), '');
    expect(zona('Metas do processo')).toBeInTheDocument();
  });

  test('o Período, o agrupamento e a medida ficam no endereço: voltar da Ficha devolve a tela como estava', async () => {
    const user = userEvent.setup();
    await abrir();
    await escolherCiclo(user, ABERTO);
    const z = zona(Z2);
    await user.click(within(z).getByRole('button', { name: 'Município' }));
    await user.click(within(within(z).getByRole('group', { name: 'Medida' })).getByRole('button', { name: 'NPS' }));
    await user.click(screen.getByRole('button', { name: /^ver os \d+ municípios em vermelho$/ }));
    await user.click(within(zona('Metas do processo')).getAllByRole('link')[0]!);
    await screen.findByText('Ficha do município');
    await user.click(screen.getAllByRole('link', { name: 'Voltar aos indicadores para a SPE' })[0]!);
    await screen.findByRole('heading', { level: 1, name: 'Indicadores para a SPE' });
    expect(screen.getByRole('combobox', { name: 'Período' })).toHaveValue(ABERTO);
    const z2 = zona(Z2);
    expect(within(z2).getByRole('button', { name: 'Município' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(within(z2).getByRole('group', { name: 'Medida' })).getByRole('button', { name: 'NPS' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('endereço: duas mudanças antes de a tela redesenhar ficam as duas (o Período e o agrupamento)', async () => {
    await abrir();
    // O e2e escolhe o Período e clica em "Município" em seguida: o segundo não pode apagar o primeiro da busca.
    act(() => {
      fireEvent.change(screen.getByRole('combobox', { name: 'Período' }), { target: { value: ABERTO } });
      fireEvent.click(within(zona(Z2)).getByRole('button', { name: 'Município' }));
    });
    expect(screen.getByRole('combobox', { name: 'Período' })).toHaveValue(ABERTO);
    expect(within(zona(Z2)).getByRole('button', { name: 'Município' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('endereço: o item "Indicadores para a SPE" do menu volta a tela ao padrão', async () => {
    const user = userEvent.setup();
    renderTelaSemaforo(`${R}/indicadores?periodo=${ABERTO}&agrupar=municipio`, DADOS);
    await screen.findByRole('heading', { level: 1, name: 'Indicadores para a SPE' });
    expect(screen.getByRole('combobox', { name: 'Período' })).toHaveValue(ABERTO);
    const menu = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
    await user.click(within(menu).getByRole('link', { name: 'Indicadores para a SPE' }));
    expect(screen.getByRole('combobox', { name: 'Período' })).toHaveValue(FECHADO);
    expect(within(zona(Z2)).getByRole('button', { name: 'Coordenador' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('endereço: a Gestora e o Projeto da busca valem; um valor desconhecido cai no padrão', async () => {
    const gestora = DADOS.municipios[0]!.gestora_referencia;
    const projeto = DADOS.municipios[0]!.projetos[0]!.nome;
    const { unmount } = renderTelaSemaforo(`${R}/indicadores?gestora=${gestora}&projeto=${encodeURIComponent(projeto)}&agrupar=gestora`, DADOS);
    await screen.findByRole('heading', { level: 1, name: 'Indicadores para a SPE' });
    expect(screen.getByRole('combobox', { name: 'Gestora' })).toHaveValue(String(gestora));
    expect(screen.getByRole('combobox', { name: 'Projeto' })).toHaveValue(projeto);
    expect(within(zona(Z2)).getByRole('button', { name: 'Gestora' })).toHaveAttribute('aria-pressed', 'true');
    unmount();

    renderTelaSemaforo(`${R}/indicadores?periodo=1999.9&gestora=0&projeto=Nenhum&agrupar=bairro&medida=moda`, DADOS);
    await screen.findByRole('heading', { level: 1, name: 'Indicadores para a SPE' });
    expect(screen.getByRole('combobox', { name: 'Período' })).toHaveValue(FECHADO);
    expect(screen.getByRole('combobox', { name: 'Gestora' })).toHaveValue('');
    expect(screen.getByRole('combobox', { name: 'Projeto' })).toHaveValue('');
    const z = zona(Z2);
    expect(within(z).getByRole('button', { name: 'Coordenador' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(within(z).getByRole('group', { name: 'Medida' })).getByRole('button', { name: /^Média/ })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('Tela 4 · Z1, metas do processo (T4-03)', { timeout: 60000 }, () => {
  const cartao = (nome: string): HTMLElement => within(zona('Metas do processo')).getByRole('heading', { level: 3, name: nome }).closest('li')!;

  test('4 cartões com o rótulo, o número, o selo da meta e a barra, na ordem do desenho', async () => {
    await abrir();
    const z1 = zona('Metas do processo');
    expect(within(z1).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'Reuniões de escuta no período previsto',
      'Taxa de resposta à pesquisa',
      'Tempo médio de resposta a ocorrências',
      'Vermelhos com plano de ação no prazo',
    ]);
    // O selo diz para o leitor de tela se a meta foi atingida; a cor diz o mesmo para quem vê. O número fica com a unidade
    // e com o "≥" (espaço inseparável): a 320 px, "meta" / "≥ 80%", e não "meta ≥" / "80%".
    const selos = within(z1).getAllByText(/^meta /);
    expect(selos.map((s) => s.firstChild?.textContent)).toEqual(['meta 100%', 'meta ≥ 80%', 'meta ≤ 48 h', 'meta —']);
    for (const s of selos.slice(0, 3)) expect(s).toHaveTextContent(/: (na|fora da) meta$/);
    // "meta —" é "sem número de meta": o leitor de tela não ouve "meta —: na meta", e sim se os planos estão no prazo.
    expect(selos[3]).toHaveTextContent(/^meta —: (todos os planos no prazo|há plano atrasado ou sem plano)$/);
  });

  test('taxa de resposta: a barra é o caminho até a meta e, na meta, sai cheia (os 84% do desenho)', async () => {
    const user = userEvent.setup();
    const barra = (): string => cartao('Taxa de resposta à pesquisa').querySelector<HTMLElement>('[data-barra]')!.style.width;
    const largura = (ciclo: Ciclo): string => {
      const fim = ciclo === ABERTO ? DADOS.data_referencia : periodoDoCiclo(ciclo).fim;
      const ativas = ativasEm(ciclo);
      const responderam = new Set(DADOS.respostas.filter((r) => r.ciclo === ciclo && r.no_prazo && r.respondida_em <= fim).map((r) => r.municipio));
      const n = ativas.filter((s) => responderam.has(s.municipio)).length;
      return `${Math.min(1, (n * 100) / (ativas.length * 80)) * 100}%`;
    };
    await abrir();
    expect(cartao('Taxa de resposta à pesquisa')).toHaveTextContent(/9\d%meta/);
    expect(barra()).toBe('100%');
    // No ciclo aberto, a barra também segue a fração dos 80% (B1b: quem enviou no início já respondeu, e a barra sai cheia).
    await escolherCiclo(user, ABERTO);
    expect(barra()).toBe(largura(ABERTO));
  });

  const fundoDoSelo = (c: HTMLElement, meta: RegExp): HTMLElement => within(c).getByText(meta).closest('.sem-selo')!;

  test('reuniões de escuta: no ciclo fechado do Período, a reunião no período da cor em vigor no fim do ciclo, em %', async () => {
    await abrir();
    const { fim } = periodoDoCiclo(FECHADO);
    const corEm = (m: number): Cor => DADOS.decisoes.filter((d) => d.municipio === m && d.publicada_em <= fim).at(-1)?.cor_publicada ?? 'verde';
    const ativas = ativasEm(FECHADO);
    const emDia = ativas.filter((s) =>
      reuniaoEmDia(DADOS.reunioes.filter((r) => r.municipio === s.municipio).map((r) => r.data), corEm(s.municipio), fim),
    ).length;
    const pct = Math.round((emDia * 100) / ativas.length);
    expect(cartao('Reuniões de escuta no período previsto')).toHaveTextContent(`${pct}%meta 100%`);
  });

  test('reuniões de escuta nos ciclos antigos do Período: a semestral de setembro de 2025 conta (90% ou mais)', async () => {
    const user = userEvent.setup();
    await abrir();
    // motor1: setembro de 2025 é do Ciclo 3 · 2025 (07/08 a 20/10); o ciclo seguinte também a conta.
    for (const ciclo of ['2025.3', '2025.4']) {
      await escolherCiclo(user, ciclo);
      const texto = cartao('Reuniões de escuta no período previsto').textContent;
      expect(Number(/(\d+)%/.exec(texto)![1]), `${ciclo}: ${texto}`).toBeGreaterThanOrEqual(90);
    }
  });

  test('taxa de resposta, ciclo fechado (S10): o município respondeu quando ao menos um articulador respondeu no prazo', async () => {
    // Um município de 2 projetos em que só uma das respostas fica: ele continua contando como "respondeu".
    const m = DADOS.municipios.find(
      (x) => x.projetos.length > 1 && DADOS.respostas.filter((r) => r.ciclo === FECHADO && r.municipio === x.id && r.no_prazo).length > 1,
    )!;
    const deM = DADOS.respostas.filter((r) => r.ciclo === FECHADO && r.municipio === m.id);
    const respostas = DADOS.respostas.filter((r) => !deM.slice(1).includes(r));
    await abrir({ ...DADOS, respostas });
    const ativas = ativasEm(FECHADO);
    const responderam = new Set(respostas.filter((r) => r.ciclo === FECHADO && r.no_prazo).map((r) => r.municipio));
    const n = ativas.filter((s) => responderam.has(s.municipio)).length;
    expect(responderam.has(m.id)).toBe(true);
    const c = cartao('Taxa de resposta à pesquisa');
    expect(c).toHaveTextContent(`${Math.round((n * 100) / ativas.length)}%meta ≥ 80%`);
    expect(c).not.toHaveTextContent('pesquisa aberta');
  });

  test('taxa de resposta, ciclo aberto: quem já respondeu e o aviso do prazo do último município com a pesquisa aberta (B1b)', async () => {
    const user = userEvent.setup();
    await abrir();
    await escolherCiclo(user, ABERTO);
    const responderam = new Set(
      DADOS.respostas.filter((r) => r.ciclo === ABERTO && r.no_prazo && r.respondida_em <= DADOS.data_referencia).map((r) => r.municipio),
    ).size;
    const c = cartao('Taxa de resposta à pesquisa');
    // B1b: a maioria enviou no início do ciclo (20/10) e já respondeu; a pesquisa segue aberta nos que enviaram depois
    // (o último, em 03/12, até 13/12).
    expect(responderam * 100).toBeGreaterThanOrEqual(TOTAL * 80);
    expect(c).toHaveTextContent(`${Math.round((responderam * 100) / TOTAL)}%meta ≥ 80%`);
    expect(c).toHaveTextContent('pesquisa aberta até 13/12');
  });

  test('taxa de resposta: no ciclo fechado e abaixo de 80%, o selo fica âmbar, "fora da meta"', async () => {
    // Sem as respostas do ciclo fechado em 30 municípios: a taxa cai para menos de 80%.
    const sem = new Set(DADOS.municipios.slice(0, 30).map((m) => m.id));
    await abrir({ ...DADOS, respostas: DADOS.respostas.filter((r) => !(r.ciclo === FECHADO && sem.has(r.municipio))) });
    const c = cartao('Taxa de resposta à pesquisa');
    const selo = fundoDoSelo(c, /^meta ≥ 80%/);
    expect(selo).toHaveStyle({ background: rgb(VISUAL_SEMAFORO.tons.amarelo.fundo) });
    expect(selo).toHaveTextContent('meta ≥ 80%: fora da meta');
    // A barra âmbar mostra quanto falta: a taxa dividida pelos 80% da meta.
    const taxa = Number(/(\d+)%meta/.exec(c.textContent)![1]);
    expect(Number.parseFloat(c.querySelector<HTMLElement>('[data-barra]')!.style.width)).toBeCloseTo((taxa * 100) / 80, -0.5);
  });

  test('tempo médio: a reclamação de Horizonte, respondida em 54 h, fica fora da meta (âmbar)', async () => {
    const user = userEvent.setup();
    await abrir(soAReclamacaoRespondida());
    await escolherCiclo(user, ABERTO);
    const c = cartao('Tempo médio de resposta a ocorrências');
    expect(c).toHaveTextContent('54 hmeta ≤ 48 h');
    expect(within(c).getByText('meta ≤ 48 h').closest('.sem-selo')).toHaveStyle({ background: rgb(VISUAL_SEMAFORO.tons.amarelo.fundo) });
  });

  test('tempo médio: sem ocorrência no ciclo, "nenhuma ocorrência no ciclo"; com ocorrência sem resposta, "N sem resposta"', async () => {
    const user = userEvent.setup();
    const semOcorrencia = DADOS.ciclos.find((c) => {
      const { inicio, fim } = periodoDoCiclo(c);
      return !DADOS.ocorrencias.some((o) => o.data >= inicio && o.data <= fim);
    })!;
    expect(semOcorrencia).toBeDefined();
    // Mais uma reclamação de Horizonte (já em vermelho) no ciclo aberto, ainda sem resposta.
    const reclamacao = DADOS.ocorrencias.find((o) => o.tipo === 'reclamacao' && o.data >= periodoDoCiclo(ABERTO).inicio)!;
    const base = soAReclamacaoRespondida();
    await abrir({ ...base, ocorrencias: [...base.ocorrencias, { ...reclamacao, id: 9999, respondida_em: null }] });
    await escolherCiclo(user, semOcorrencia);
    const c = cartao('Tempo médio de resposta a ocorrências');
    expect(c).toHaveTextContent('nenhuma ocorrência no ciclo');
    expect(c).not.toHaveTextContent('respondida');
    await escolherCiclo(user, ABERTO);
    // As sem resposta do ciclo aberto nos dados simulados (a de Candeias, do PR H) e mais esta.
    const { inicio } = periodoDoCiclo(ABERTO);
    const semResposta = base.ocorrencias.filter((o) => o.data >= inicio && o.data <= DADOS.data_referencia && o.respondida_em === null).length + 1;
    expect(cartao('Tempo médio de resposta a ocorrências')).toHaveTextContent(`54 hmeta ≤ 48 h: fora da meta${semResposta} sem resposta`);
  });

  test('com 1 vermelho no ciclo, "ver o município" no singular, também para o leitor de tela', async () => {
    const user = userEvent.setup();
    // Um ciclo e uma gestora (o filtro "Gestora" recorta os municípios) com um vermelho só.
    const gestoraDe = (s: SituacaoMunicipio): number => DADOS.municipios.find((m) => m.id === s.municipio)!.gestora_referencia;
    const [ciclo, gestora] = DADOS.ciclos
      .flatMap((c) => DADOS.pessoas.map((p) => [c, p.id] as const))
      .find(([c, g]) => SITUACOES.filter((s) => gestoraDe(s) === g && corNoCiclo(s, c) === 'vermelho').length === 1)!;
    expect(ciclo).toBeDefined();
    await abrir();
    await escolherCiclo(user, ciclo);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Gestora' }), String(gestora));
    const c = cartao('Vermelhos com plano de ação no prazo');
    expect(within(c).getByRole('button', { name: 'ver o município em vermelho' })).toBeInTheDocument();
    expect(c).not.toHaveTextContent('ver os');
  });

  test('vermelhos com plano no prazo: "x de y", verde quando todos; "ver os y" lista cada um com o link para a Ficha', async () => {
    const user = userEvent.setup();
    await abrir();
    await escolherCiclo(user, ABERTO);
    const vermelhos = SITUACOES.filter((s) => corNoCiclo(s, ABERTO) === 'vermelho');
    const c = cartao('Vermelhos com plano de ação no prazo');
    expect(c).toHaveTextContent(`${vermelhos.length} de ${vermelhos.length}meta —`);
    expect(within(c).getByText('meta —').closest('.sem-selo')).toHaveStyle({ background: rgb(VISUAL_SEMAFORO.tons.verde.fundo) });
    const ver = within(c).getByRole('button', { name: `ver os ${vermelhos.length} municípios em vermelho` });
    expect(ver).toHaveAttribute('aria-expanded', 'false');
    // No papel, o botão não tem função: some na impressão.
    expect(ver).toHaveClass('print:hidden');
    expect(within(c).queryByRole('list')).toBeNull();
    await user.click(ver);
    expect(ver).toHaveAttribute('aria-expanded', 'true');
    expect(ver).toHaveAttribute('aria-controls', within(c).getByRole('list').id);
    const horizonte = within(c).getByRole('link', { name: 'Horizonte-CE' });
    expect(horizonte).toHaveAttribute('href', `${R}/municipio/${idDe(HISTORIAS_SEMAFORO.vermelho_prazo_hoje)}`);
    expect(horizonte.closest('li')).toHaveTextContent('plano no prazo');
    expect(within(c).getAllByRole('link')).toHaveLength(vermelhos.length);
  });

  test('vermelhos com plano: o plano vencido conta como atrasado e o que falta, como não cadastrado (âmbar, "x de y")', async () => {
    const user = userEvent.setup();
    const vermelhos = SITUACOES.filter((s) => corNoCiclo(s, ABERTO) === 'vermelho').map((s) => DADOS.municipios.find((m) => m.id === s.municipio)!);
    const [atrasado, semPlano] = vermelhos;
    const plano = (t: DadosSemaforo['tarefas'][number], m: { id: number }): boolean => t.municipio === m.id && t.chave === 'plano_acao';
    expect(DADOS.tarefas.some((t) => plano(t, atrasado!))).toBe(true);
    // O plano do 1º vermelho venceu em 01/12 sem ser feito; o 2º fica sem plano.
    const tarefas = DADOS.tarefas
      .filter((t) => !plano(t, semPlano!))
      .map((t) => (plano(t, atrasado!) ? { ...t, prazo_em: '2026-12-01', concluida_em: null } : t));
    await abrir({ ...DADOS, tarefas });
    await escolherCiclo(user, ABERTO);
    const c = cartao('Vermelhos com plano de ação no prazo');
    expect(c).toHaveTextContent(`${vermelhos.length - 2} de ${vermelhos.length}meta —`);
    expect(within(c).getByText(/^meta —/).closest('.sem-selo')).toHaveStyle({ background: rgb(VISUAL_SEMAFORO.tons.amarelo.fundo) });
    await user.click(within(c).getByRole('button', { name: /^ver os / }));
    expect(within(c).getByRole('link', { name: `${atrasado!.nome}-${atrasado!.uf}` }).closest('li')).toHaveTextContent('plano atrasado');
    expect(within(c).getByRole('link', { name: `${semPlano!.nome}-${semPlano!.uf}` }).closest('li')).toHaveTextContent('plano de ação não cadastrado');
  });

  test('d3 p15, item 6: o plano cadastrado na tela Plano de ação (motor2) conclui a tarefa e conta no prazo', async () => {
    const user = userEvent.setup();
    // Em 16/12, o plano de Horizonte (prazo 15/12) venceu sem cadastro; cadastrado em 07/12, ele ficou no prazo.
    const depois: DadosSemaforo = { ...DADOS, data_referencia: '2026-12-16' };
    const horizonte = idDe(HISTORIAS_SEMAFORO.vermelho_prazo_hoje);
    const plano = { id: 1, municipio: horizonte, pactuado_em: '2026-12-04', acoes: [{ descricao: 'Reunião com os diretores', responsavel: 'Gestora de referência', prazo: '2026-12-20' }], registrado_por: 'Gestora de referência', registrado_em: '2026-12-07' };
    const comPlano = reducerSemaforoDemo(estadoInicial(depois), { tipo: 'plano', plano }).dados;
    for (const [dados, situacao] of [
      [depois, 'plano atrasado'],
      [comPlano, 'plano no prazo'],
    ] as const) {
      await abrir(dados);
      await escolherCiclo(user, ABERTO);
      const c = cartao('Vermelhos com plano de ação no prazo');
      await user.click(within(c).getByRole('button', { name: /^ver os / }));
      expect(within(c).getByRole('link', { name: 'Horizonte-CE' }).closest('li')).toHaveTextContent(situacao);
      cleanup();
    }
  });
});

describe('Tela 4 · Z2, satisfação média (T4-04, T4-05, N26, N28, N29)', { timeout: 60000 }, () => {
  const { media_pesquisa: faixa, nps } = PARAMETROS_PADRAO.faixas;
  const max = PARAMETROS_PADRAO.nota_item.maxima;
  const valores = (z: HTMLElement): number[] =>
    within(within(z).getByRole('list', { name: /^Ranking/ }))
      .getAllByRole('listitem')
      .map((li) => Number(li.querySelector('[data-valor]')!.textContent.replace(',', '.')));

  test('T4-04: o segmentado de agrupamento, "Ver tabela", a legenda e as barras em ordem decrescente, na cor da faixa', async () => {
    await abrir();
    const z = zona(Z2);
    // Quem vê lê "Satisfação média por" e o segmentado; o título lido diz o agrupamento escolhido (WCAG 2.4.6).
    expect(within(z).getByRole('heading', { level: 2, name: 'Satisfação média por coordenador' })).toBeInTheDocument();
    const grupo = within(z).getByRole('group', { name: 'Agrupar por' });
    expect(within(grupo).getAllByRole('button').map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['Coordenador', 'true'],
      ['Gestora', 'false'],
      ['Projeto', 'false'],
      ['Município', 'false'],
    ]);
    // No alto contraste do Windows (forced-colors) o fundo verde some: o escolhido ganha o sublinhado; o outro, não.
    expect(within(grupo).getByRole('button', { name: 'Coordenador' })).toHaveClass('forced-colors:underline');
    expect(within(grupo).getByRole('button', { name: 'Gestora' })).not.toHaveClass('forced-colors:underline');
    expect(within(z).getByRole('button', { name: 'Ver tabela' })).toHaveAttribute('aria-expanded', 'false');
    expect(within(z).getByRole('button', { name: 'Ver tabela' })).toHaveAccessibleDescription('Satisfação média por coordenador');
    // Espaços inseparáveis em "(0 a 10)" e depois do "≥": a 1024 px, nem "(0" / "a 10)" nem "≥" / "4" em linhas diferentes.
    // O `toHaveTextContent` junta os espaços; o texto exato confere o inseparável.
    expect(within(z).getByText(/^Escala de/).textContent).toBe(
      `Escala de 1 a ${max} (verde ≥${N}${decimal(faixa.verde)} · amarelo ≥${N}${decimal(faixa.amarelo)}) · alternar para NPS (0${N}a${N}10)`,
    );
    const v = valores(z);
    expect(v.length).toBeGreaterThan(1);
    expect(v).toEqual([...v].sort((a, b) => b - a));
    // A barra na cor da faixa do valor escrito ao lado.
    for (const li of within(within(z).getByRole('list', { name: /^Ranking/ })).getAllByRole('listitem')) {
      const valor = Number(li.querySelector('[data-valor]')!.textContent.replace(',', '.'));
      const cor = valor >= faixa.verde ? 'verde' : valor >= faixa.amarelo ? 'amarelo' : 'vermelho';
      expect(li.querySelector('[data-barra]')).toHaveStyle({ background: rgb(VISUAL_SEMAFORO.forte[cor]) });
    }
  });

  test('N28: o agrupamento por gestora traz uma barra por gestora de referência', async () => {
    const user = userEvent.setup();
    await abrir();
    const z = zona(Z2);
    await user.click(within(z).getByRole('button', { name: 'Gestora' }));
    expect(within(z).getByRole('button', { name: 'Gestora' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(z).getByRole('heading', { level: 2, name: 'Satisfação média por gestora' })).toBeInTheDocument();
    const nomes = within(within(z).getByRole('list', { name: /^Ranking/ })).getAllByRole('listitem').map((li) => li.querySelector('[data-rotulo]')!.textContent);
    expect([...nomes].sort()).toEqual(DADOS.pessoas.map((p) => p.nome).sort());
  });

  test('T4-05 (D9): o segundo segmentado troca a média pelo NPS, de 0 a 10', async () => {
    const user = userEvent.setup();
    await abrir();
    const z = zona(Z2);
    const medida = within(z).getByRole('group', { name: 'Medida' });
    expect(within(medida).getAllByRole('button').map((b) => b.textContent)).toEqual([`Média 1 a ${max}`, 'NPS']);
    await user.click(within(medida).getByRole('button', { name: 'NPS' }));
    expect(within(medida).getByRole('button', { name: 'NPS' })).toHaveAttribute('aria-pressed', 'true');
    // A legenda diz só a escala: a volta para a média é o segmentado, e não um texto que nenhum documento traz.
    const legenda = within(z).getByText(/^Escala de/);
    expect(legenda.textContent).toBe(`Escala de 0 a 10 (verde ≥${N}${decimal(nps.verde)} · amarelo ≥${N}${decimal(nps.amarelo)})`);
    expect(legenda).not.toHaveTextContent('alternar');
    expect(Math.max(...valores(z))).toBeGreaterThan(max);
  });

  test('N29: no agrupamento por município, o nome na barra abre a Ficha', async () => {
    const user = userEvent.setup();
    await abrir();
    const z = zona(Z2);
    await user.click(within(z).getByRole('button', { name: 'Município' }));
    const primeiro = within(within(z).getByRole('list', { name: /^Ranking/ })).getAllByRole('link')[0]!;
    const m = DADOS.municipios.find((x) => `${x.nome}-${x.uf}` === primeiro.textContent)!;
    expect(primeiro).toHaveAttribute('href', `${R}/municipio/${m.id}`);
  });

  test('L5: no agrupamento por município, o nome em "Sem resposta no ciclo" também abre a Ficha', async () => {
    const user = userEvent.setup();
    await abrir();
    await escolherCiclo(user, ABERTO);
    const z = zona(Z2);
    await user.click(within(z).getByRole('button', { name: 'Município' }));
    await user.click(within(within(z).getByRole('group', { name: 'Medida' })).getByRole('button', { name: 'NPS' }));
    // Com a pesquisa aberta, o prazo ainda corre: "ainda sem resposta", como o "pesquisa aberta até" da zona 1.
    const sem = within(z).getByText(/^Ainda sem resposta \(pesquisa aberta até 13\/12\):/);
    const links = within(sem).getAllByRole('link');
    expect(links.length).toBeGreaterThan(1);
    const m = DADOS.municipios.find((x) => `${x.nome}-${x.uf}` === links[0]!.textContent)!;
    expect(links[0]).toHaveAttribute('href', `${R}/municipio/${m.id}`);
    expect(sem).toHaveTextContent(`Ainda sem resposta (pesquisa aberta até 13/12): ${links[0]!.textContent}, ${links[1]!.textContent}`);
    expect(z).not.toHaveTextContent('Sem resposta no ciclo');
  });

  test('o município de antes do projeto fica fora da Z2 (não é "sem resposta") e, na planilha, sem "Não" na resposta', async () => {
    const user = userEvent.setup();
    const baixar = vi.spyOn(exportar, 'baixarCsv').mockImplementation(() => undefined);
    const antes = '2026.1';
    expect(NOVO.projetos.every((p) => p.desde! > antes)).toBe(true);
    await abrir();
    await escolherCiclo(user, antes);
    const z = zona(Z2);
    await user.click(within(z).getByRole('button', { name: 'Município' }));
    expect(z).not.toHaveTextContent(`${NOVO.nome}-${NOVO.uf}`);
    await user.click(screen.getByRole('button', { name: 'planilha' }));
    const [, cabecalho, linhas] = baixar.mock.calls[0]!;
    const linha = linhas.find((l) => l[0] === NOVO.nome && l[1] === NOVO.uf)!;
    expect(linha[cabecalho.indexOf(`Cor (Ciclo ${antes.split('.')[1]} · ${antes.split('.')[0]})`)]).toBe('Antes do projeto');
    expect(linha[cabecalho.indexOf('Respondeu à pesquisa')]).toBe('');
  });

  test('S10: a pesquisa é do município; cada grupo junta as respostas no prazo dos municípios em que ele está', async () => {
    const user = userEvent.setup();
    const { fim } = periodoDoCiclo(FECHADO);
    // Um município com projetos de dois coordenadores ganha uma resposta fora do prazo (no fim do ciclo): ela não conta
    // (V2, p. 9 e 11), e as dele contam para os dois coordenadores.
    const base = DADOS.respostas.find(
      (r) => r.ciclo === FECHADO && new Set(DADOS.municipios.find((x) => x.id === r.municipio)!.projetos.map((p) => p.coordenador)).size > 1,
    )!;
    const m = DADOS.municipios.find((x) => x.id === base.municipio)!;
    const respostas = [...DADOS.respostas, { ...base, id: 99999, respondida_em: fim, no_prazo: false, itens: [1, 1, 1, 1, 1, 1], nps: 0 }];
    await abrir({ ...DADOS, respostas });
    const z = zona(Z2);
    await user.click(within(z).getByRole('button', { name: 'Ver tabela' }));
    const noPrazo = respostas.filter((r) => r.ciclo === FECHADO && r.no_prazo && r.respondida_em <= fim);
    /** [nome, média, NPS, respostas] de cada linha da tabela do agrupamento (pelo DOM: são até 88 linhas). */
    const linhas = (): [string, string, string, number][] =>
      [...z.querySelectorAll('table tbody tr')].map((tr) => {
        const [media, nps, n] = [...tr.querySelectorAll('td')].map((td) => td.textContent);
        return [tr.querySelector('th')!.textContent, media!, nps!, Number(n)];
      });
    const soma = (): number => linhas().reduce((s, l) => s + l[3], 0);
    const texto = (v: number | null): string => (v === null ? '—' : duasCasas(v));

    // Por coordenador: as respostas no prazo dos municípios em que ele tem projeto (o projeto que chegou depois, não).
    for (const [nome, media, nps, n] of linhas()) {
      const c = DADOS.coordenadores.find((x) => x.nome === nome)!;
      const municipios = new Set(
        DADOS.municipios.filter((x) => x.projetos.some((p) => p.coordenador === c.id && (p.desde === undefined || FECHADO >= p.desde))).map((x) => x.id),
      );
      const dele = noPrazo.filter((r) => municipios.has(r.municipio));
      expect([nome, media, nps, n]).toEqual([nome, texto(mediaDaPesquisa(dele)), texto(mediaNps(dele)), dele.length]);
    }
    // Por município: cada resposta no prazo entra uma vez só; a fora do prazo, nenhuma.
    await user.click(within(z).getByRole('button', { name: 'Município' }));
    expect(soma()).toBe(noPrazo.length);
    // O filtro Projeto recorta os municípios: entram todas as respostas no prazo dos que têm o projeto.
    const nome = m.projetos[0]!.nome;
    await user.selectOptions(screen.getByRole('combobox', { name: 'Projeto' }), nome);
    const comProjeto = new Set(DADOS.municipios.filter((x) => x.projetos.some((p) => p.nome === nome)).map((x) => x.id));
    expect(soma()).toBe(noPrazo.filter((r) => comProjeto.has(r.municipio)).length);
  });

  test('o projeto que chegou depois do ciclo fechado (desde) não leva as respostas do município para o coordenador e o projeto dele', async () => {
    const user = userEvent.setup();
    const { fim } = periodoDoCiclo(FECHADO);
    const novo = DADOS.municipios.find((m) => m.projetos.some((p) => p.desde !== undefined && p.desde > FECHADO) && m.projetos.some((p) => p.desde === undefined))!;
    const projeto = novo.projetos.find((p) => p.desde !== undefined && p.desde > FECHADO)!;
    // O município novo respondeu no ciclo fechado, pelos projetos de antes.
    expect(DADOS.respostas.some((r) => r.ciclo === FECHADO && r.municipio === novo.id && r.no_prazo)).toBe(true);
    const noPrazo = DADOS.respostas.filter((r) => r.ciclo === FECHADO && r.no_prazo && r.respondida_em <= fim);
    /** As respostas no prazo dos municípios do grupo; sem município no ciclo, o grupo não tem linha (`undefined`). */
    const respostasDe = (filtro: (p: (typeof novo.projetos)[number]) => boolean): number | undefined => {
      const ids = new Set(DADOS.municipios.filter((m) => m.projetos.some((p) => (p.desde === undefined || FECHADO >= p.desde) && filtro(p))).map((m) => m.id));
      return ids.size === 0 ? undefined : noPrazo.filter((r) => ids.has(r.municipio)).length;
    };
    await abrir();
    const z = zona(Z2);
    await user.click(within(z).getByRole('button', { name: 'Ver tabela' }));
    const respostasNaLinha = (nome: string): number | undefined => {
      const tr = [...z.querySelectorAll('table tbody tr')].find((x) => x.querySelector('th')!.textContent === nome);
      return tr ? Number([...tr.querySelectorAll('td')].at(-1)!.textContent) : undefined;
    };
    const coordenador = DADOS.coordenadores.find((c) => c.id === projeto.coordenador)!;
    expect(respostasNaLinha(coordenador.nome)).toBe(respostasDe((p) => p.coordenador === coordenador.id));
    await user.click(within(z).getByRole('button', { name: 'Projeto' }));
    // No projeto novo, o município não entra: sem outro município com ele no ciclo, a linha do projeto não aparece.
    expect(respostasNaLinha(projeto.nome)).toBe(respostasDe((p) => p.nome === projeto.nome));
  });

  test('N26: "Ver tabela" mostra o ranking em tabela, com a média, o NPS e as respostas', async () => {
    const user = userEvent.setup();
    await abrir();
    const z = zona(Z2);
    await user.click(within(z).getByRole('button', { name: 'Ver tabela' }));
    const tabela = within(z).getByRole('table', { name: /Satisfação média por coordenador/ });
    // Abaixo de 360 px, quem vê lê "Resp."; o leitor de tela, sempre "Respostas".
    const cabecalhos = within(tabela).getAllByRole('columnheader');
    ['Coordenador', 'Média', 'NPS', 'Respostas'].forEach((nome, i) => expect(cabecalhos[i]).toHaveAccessibleName(nome));
    expect(within(cabecalhos[3]!).getByText('Resp.')).toHaveAttribute('aria-hidden', 'true');
    expect(within(tabela).getAllByRole('row').length).toBeGreaterThan(1);
  });
});

describe('Tela 4 · Z3, cores da rede por ciclo (T4-06, N27)', { timeout: 60000 }, () => {
  const ano = FECHADO.slice(0, 4);
  const doAno = DADOS.ciclos.filter((c) => c.startsWith(`${ano}.`) && c <= FECHADO);
  const contagem = (ciclo: string, ids?: ReadonlySet<number>): [number, number, number] => {
    const c: Record<string, number> = { verde: 0, amarelo: 0, vermelho: 0 };
    for (const s of SITUACOES) {
      if (ids && !ids.has(s.municipio)) continue;
      const x = s.ciclos.find((y) => y.ciclo === ciclo)!;
      if (!x.antes_do_projeto) c[x.decisao?.cor_publicada ?? x.resultado.cor]!++;
    }
    return [c.verde!, c.amarelo!, c.vermelho!];
  };
  const colunas = (): HTMLElement[] => within(within(zona('Cores da rede por ciclo')).getByRole('list', { name: /^Municípios por cor/ })).getAllByRole('listitem');

  test('uma coluna empilhada por ciclo do ano, com "C1"…, as contagens verde · amarelo · vermelho e a legenda', async () => {
    await abrir();
    const z = zona('Cores da rede por ciclo');
    expect(z).toHaveTextContent('Verde · amarelo · vermelho (nº de municípios)');
    expect(colunas().map((li) => li.querySelector('[data-rotulo]')!.textContent)).toEqual(doAno.map((c) => `C${c.split('.')[1]}`));
    expect(colunas().map((li) => li.querySelector('[data-contagem]')!.textContent)).toEqual(doAno.map((c) => contagem(c).join(' · ')));
    // Verde embaixo e vermelho em cima.
    const pilha = colunas()[0]!.querySelector('[data-pilha]')!;
    expect([...pilha.children].map((d) => (d as HTMLElement).dataset.cor)).toEqual(['vermelho', 'amarelo', 'verde']);
    // No computador, a Z3 fica ao lado do ranking e tem a altura dele: o gráfico cresce com o cartão, sem o vazio embaixo.
    // Abaixo do lg, os cartões empilham e a coluna tem a altura mínima.
    expect(z).toHaveClass('lg:flex', 'lg:flex-col');
    expect(within(z).getByRole('list', { name: /^Municípios por cor/ })).toHaveClass('flex-1');
    expect(pilha).toHaveClass('flex-1', 'min-h-48');
  });

  test('N27: "Ver tabela" traz as mesmas contagens por ciclo', async () => {
    const user = userEvent.setup();
    await abrir();
    const z = zona('Cores da rede por ciclo');
    await user.click(within(z).getByRole('button', { name: 'Ver tabela' }));
    const tabela = within(z).getByRole('table', { name: /Cores da rede por ciclo/ });
    expect(within(tabela).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Ciclo', 'Verde', 'Amarelo', 'Vermelho']);
    const linhas = within(tabela).getAllByRole('row').slice(1);
    expect(linhas.map((l) => within(l).getAllByRole('cell').map((c) => c.textContent).join(' · '))).toEqual(doAno.map((c) => contagem(c).join(' · ')));
  });

  test('no ciclo aberto, a coluna diz que a cor ainda é sugerida: "C4*" e a nota, também para o leitor de tela', async () => {
    const user = userEvent.setup();
    await abrir();
    const z = zona('Cores da rede por ciclo');
    expect(z).not.toHaveTextContent('a publicar');
    await escolherCiclo(user, ABERTO);
    const ultima = colunas().at(-1)!;
    expect(ultima.querySelector('[data-rotulo]')).toHaveTextContent(`C${ABERTO.split('.')[1]}*`);
    expect(ultima.querySelector('.sr-only')).toHaveTextContent(/em vermelho \(a publicar: cor sugerida\)$/);
    expect(colunas()[0]!.querySelector('[data-rotulo]')).toHaveTextContent(/^C1$/);
    expect(z).toHaveTextContent('Verde · amarelo · vermelho (nº de municípios) · * a publicar: cor sugerida');
    // motor1: com 4 ciclos no ano, as contagens ficam em linha a partir de sm; no celular, uma embaixo da outra, na ordem
    // da legenda (verde em cima), cada número no tom escuro da sua cor (4,5:1 no branco).
    const numeros = [...ultima.querySelectorAll<HTMLElement>('[data-contagem] [data-cor]')];
    expect(numeros.map((n) => n.dataset.cor)).toEqual(['verde', 'amarelo', 'vermelho']);
    for (const n of numeros) {
      expect(n.style.getPropertyValue('--tom')).toBe(VISUAL_SEMAFORO.tons[n.dataset.cor as Cor].texto);
      expect(n).toHaveClass('max-sm:text-[color:var(--tom)]');
    }
  });

  test('o Período escolhe até qual ciclo; a Gestora recorta os municípios', async () => {
    const user = userEvent.setup();
    await abrir();
    const anterior = doAno.at(-2)!;
    await escolherCiclo(user, anterior);
    expect(colunas()).toHaveLength(doAno.length - 1);
    const gestora = DADOS.pessoas[1]!;
    await user.selectOptions(screen.getByRole('combobox', { name: 'Gestora' }), String(gestora.id));
    const ids = new Set(DADOS.municipios.filter((m) => m.gestora_referencia === gestora.id).map((m) => m.id));
    expect(colunas().at(-1)!.querySelector('[data-contagem]')!.textContent).toBe(contagem(anterior, ids).join(' · '));
    // Fora do ciclo aberto, a taxa de resposta não fala de prazo.
    expect(zona('Metas do processo')).not.toHaveTextContent('pesquisa aberta');
  });
});

describe('Tela 4 · Z4 e Z5, convergência e ICA (T4-07, D10)', { timeout: 60000 }, () => {
  test('Z4: a matriz cor da pesquisa × cor das ocorrências; no ciclo fechado, Mucambo diverge', async () => {
    const user = userEvent.setup();
    await abrir();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Período' }), FECHADO);
    const z = zona('Convergência entre pesquisa e ocorrências');
    // A cor das ocorrências conta os 3 meses até o fim do ciclo (I4, Desenho V3 p. 11), e a Z1 conta só o ciclo: a
    // legenda diz isso.
    expect(z).toHaveTextContent(
      'Linhas: a cor da pesquisa (média e NPS) · colunas: a cor das ocorrências, contadas nos 3 meses até o fim do ciclo (nº de municípios)',
    );
    const matriz = within(z).getByRole('table', { name: /Cor da pesquisa × cor das ocorrências/ });
    // Cada cabeçalho diz o eixo (WCAG 1.3.1): a linha é a cor da pesquisa e a coluna, a das ocorrências. Com a matriz de
    // 28rem ou mais (container query), a cor vai na pílula (L1); abaixo, o nome da cor, que cabe na coluna. O jsdom não lê
    // o CSS: tem as duas.
    const pilulas = (cabecalhos: HTMLElement[]): (string | null)[] => cabecalhos.map((c) => c.querySelector('[data-pilula] .sem-selo')?.textContent ?? null);
    const rotulos = within(matriz).getAllByRole('rowheader');
    expect(rotulos.map((c) => c.querySelector('.sr-only')!.textContent)).toEqual(['Pesquisa', 'Pesquisa', 'Pesquisa']);
    expect(pilulas(rotulos)).toEqual(['● Verde', '● Amarelo', '● Vermelho']);
    expect(rotulos.map((c) => c.querySelector('[data-nome-da-cor]')!.textContent)).toEqual(['● Verde', '● Amarelo', '● Vermelho']);
    const colunas = within(matriz).getAllByRole('columnheader');
    expect(colunas.map((c) => c.querySelector('.sr-only')!.textContent)).toEqual(['Ocorrências', 'Ocorrências', 'Ocorrências']);
    expect(pilulas(colunas)).toEqual(['● Verde', '● Amarelo', '● Vermelho']);
    // O canto é para quem vê: fora da árvore de acessibilidade, ele não vira o cabeçalho da coluna das cores da pesquisa
    // ("Pesquisa Ocorrências, Pesquisa Verde"). Os eixos já estão em cada cabeçalho.
    const canto = matriz.querySelector('thead td')!;
    expect(canto).toHaveAttribute('aria-hidden', 'true');
    expect(canto.textContent).toBe('Pesquisa\u00a0↓ Ocorrências\u00a0→');
    const linhaVermelha = within(matriz).getAllByRole('row').at(-1)!;
    expect(within(linhaVermelha).getByRole('rowheader')).toHaveTextContent(/Vermelho$/);
    expect(within(linhaVermelha).getAllByRole('cell')[0]).toHaveTextContent('1');
    await user.click(within(z).getByRole('button', { name: 'Ver tabela' }));
    const tabela = within(z).getByRole('table', { name: /Pesquisa e ocorrências por município/ });
    // Abaixo de 360 px a coluna tem 64 px: quem vê lê "Ocorr."; o leitor de tela, "Ocorrências".
    expect(within(within(tabela).getByRole('columnheader', { name: 'Ocorrências' })).getByText('Ocorr.')).toHaveAttribute('aria-hidden', 'true');
    const mucambo = within(tabela).getByRole('link', { name: 'Mucambo-CE' });
    expect(mucambo).toHaveAttribute('href', `${R}/municipio/${idDe(HISTORIAS_SEMAFORO.divergente)}`);
    expect(mucambo.closest('tr')).toHaveTextContent('divergem');
    // Os que divergem vêm primeiro.
    expect(within(tabela).getAllByRole('row')[1]).toBe(mucambo.closest('tr'));
  });

  test('Z5: o histograma do ICA, com a faixa da meta de 70 a 130 e a tabela', async () => {
    const user = userEvent.setup();
    await abrir();
    const comCarteira = COM_ICA;
    const naMeta = comCarteira.filter((c) => c.conta.icaExibido >= 70 && c.conta.icaExibido <= 130).length;
    const z = zona('Distribuição do ICA');
    expect(z).toHaveTextContent(`${naMeta} de ${comCarteira.length} coordenadores com o ICA entre 70 e 130 (meta)`);
    const faixas = within(within(z).getByRole('list', { name: /^Coordenadores por faixa do ICA/ })).getAllByRole('listitem');
    expect(faixas.map((f) => f.querySelector('[data-rotulo]')!.textContent)).toEqual(['até 69', '70–89', '90–109', '110–130', '131 ou mais']);
    // A 360 px, "110–130" não parte no traço (cabe na coluna com 12 px); "até 69" e "131 ou mais" quebram no espaço.
    expect(faixas.map((f) => f.querySelector('[data-rotulo]')!.classList.contains('min-[360px]:whitespace-nowrap'))).toEqual([false, true, true, true, false]);
    for (const f of faixas) expect(f.querySelector('[data-rotulo]')).toHaveClass('max-sm:text-xs');
    expect(faixas.reduce((s, f) => s + Number(f.querySelector('[data-valor]')!.textContent), 0)).toBe(comCarteira.length);
    // O leitor de tela ouve uma frase por faixa; o número e o rótulo da coluna ficam fora (não soam como "3 até 69").
    const abaixo = comCarteira.filter((c) => c.conta.icaExibido < 70).length;
    expect(faixas[0]!.querySelector('.sr-only')).toHaveTextContent(`até 69: ${abaixo} ${abaixo === 1 ? 'coordenador' : 'coordenadores'}, fora da meta`);
    expect(faixas[2]!.querySelector('.sr-only')).toHaveTextContent(/^90–109: \d+ coordenador(es)?, na meta$/);
    for (const f of faixas) {
      expect(f.querySelector('[data-valor]')!.closest('[aria-hidden="true"]')).not.toBeNull();
      expect(f.querySelector('[data-rotulo]')!.closest('[aria-hidden="true"]')).not.toBeNull();
    }
    // O ICA é semestral: o Período não o recorta, e a zona diz isso.
    expect(z).toHaveTextContent('O ICA é semestral: vale o último publicado, qualquer que seja o Período.');
    await user.click(within(z).getByRole('button', { name: 'Ver tabela' }));
    const tabela = within(z).getByRole('table', { name: /Coordenadores por faixa do ICA/ });
    expect(within(tabela).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Faixa do ICA', 'Coordenadores']);
    // Cada faixa com o número e quem está nela, com o ICA de cada um.
    const ate69 = within(tabela).getByRole('rowheader', { name: 'até 69' }).closest('tr')!;
    const ate69Quem = comCarteira.filter((c) => c.conta.icaExibido < 70);
    expect(ate69).toHaveTextContent(`${ate69Quem.length}: `);
    for (const c of ate69Quem) expect(ate69).toHaveTextContent(`(${c.conta.icaExibido})`);
  });

  test('Z5: a distribuição é a do Painel do ICA, também quando a marca de inativo do cadastro muda com a tela aberta', async () => {
    const { result: painel } = renderHook(() => useIntegraDemo(), { wrapper: IntegraDemoProvider });
    await abrir();
    const daTela = (): number[] =>
      within(within(zona('Distribuição do ICA')).getByRole('list', { name: /^Coordenadores por faixa do ICA/ }))
        .getAllByRole('listitem')
        .map((f) => Number(f.querySelector('[data-valor]')!.textContent));
    const doPainel = (): number[] => {
      const icas = painel.current.resultado.coordenadores.filter((c) => !c.semMunicipios).map((c) => c.conta.icaExibido);
      const limites = [-Infinity, 69, 89, 109, 130, Infinity];
      return limites.slice(1).map((ate, i) => icas.filter((n) => n > limites[i]! && n <= ate).length);
    };
    // O setup marca como inativos os 4 suspensos do relatório; no cadastro real, nenhum está.
    const comOsSuspensos = doPainel();
    expect(daTela()).toEqual(comOsSuspensos);
    act(() => definirMunicipiosInativos([]));
    expect(doPainel()).not.toEqual(comOsSuspensos);
    expect(daTela()).toEqual(doPainel());
  });

  test('Z5: com 1 coordenador no filtro, "de 1 coordenador" no singular', async () => {
    const user = userEvent.setup();
    const comIca = new Set(COM_ICA.map((c) => c.coordenador.id));
    const coordenadores = (g: number, n: string): Set<number> =>
      new Set(
        DADOS.municipios
          .filter((m) => m.gestora_referencia === g)
          .flatMap((m) => m.projetos.flatMap((p) => (p.nome === n && p.coordenador !== null && comIca.has(p.coordenador) ? [p.coordenador] : []))),
      );
    const [gestora, nome] = DADOS.pessoas.flatMap((g) => NOMES_DE_PROJETO.map((n) => [g.id, n] as const)).find(([g, n]) => coordenadores(g, n).size === 1)!;
    await abrir();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Gestora' }), String(gestora));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Projeto' }), nome);
    expect(zona('Distribuição do ICA')).toHaveTextContent(/ · [01] de 1 coordenador com o ICA entre 70 e 130 \(meta\)/);
  });

  test('os 4 "Ver tabela" levam o título da zona na descrição, e as listas sem marcador continuam listas (Safari)', async () => {
    await abrir();
    const titulos = ['Satisfação média por coordenador', 'Cores da rede por ciclo', 'Convergência entre pesquisa e ocorrências', 'Distribuição do ICA'];
    const botoes = screen.getAllByRole('button', { name: 'Ver tabela' });
    expect(botoes).toHaveLength(titulos.length);
    botoes.forEach((b, i) => expect(b).toHaveAccessibleDescription(titulos[i]));
    for (const nome of [/^Ranking/, /^Municípios por cor/, /^Coordenadores por faixa do ICA/]) {
      expect(screen.getByRole('list', { name: nome })).toHaveAttribute('role', 'list');
    }
    expect(within(zona('Metas do processo')).getAllByRole('list')[0]).toHaveAttribute('role', 'list');
  });
});

describe('Tela 4 · "Como ler esta tela" (G8)', { timeout: 60000 }, () => {
  test('as 5 zonas numeradas e o "Por que assim"', async () => {
    await abrir();
    const detalhes = screen.getByText('Como ler esta tela').closest('details')!;
    const itens = within(within(detalhes).getByRole('list')).getAllByRole('listitem').map((i) => i.querySelector('strong')!.textContent);
    expect(itens).toEqual(['Metas:', 'Quem vai bem e quem precisa de apoio:', 'Para onde a rede caminha:', 'Pesquisa e ocorrências:', 'ICA:']);
    expect(detalhes).toHaveTextContent('Esta tela não olha um município, olha o sistema.');
  });
});
