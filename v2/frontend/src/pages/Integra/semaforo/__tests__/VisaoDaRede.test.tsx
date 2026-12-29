/**
 * Tela 5, Semáforo · visão geral da rede (v3_p06), e a tela Municípios, que é o modo Lista dela (X-02). Especificação
 * de fidelidade de 02/12/2026: T5-01 a T5-10, D14, links N30 a N34 e a decisão do dono de 03/12 ("▲ melhorou",
 * "▼ piorou").
 */
import type { JSX } from 'react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test } from 'vitest';

import { definirLarguraTela } from '../../../../test/larguraTela';
import { avaliarMunicipio, gerarDadosSemaforo, type DadosSemaforo } from '../dados';
import { ciclosPublicados, encontrosDeBalanco, gestoraDaDemonstracao, retratoDaRede, rotuloDoCiclo } from '../rede';
import SemaforoRoutes from '../SemaforoRoutes';

const R = '/integra/semaforo';
const DADOS = gerarDadosSemaforo();
const SITUACOES = DADOS.municipios.map((m) => avaliarMunicipio(DADOS, m.id));
const [ULTIMO, PENULTIMO] = ciclosPublicados(DADOS);
const RETRATO = retratoDaRede(DADOS, SITUACOES, ULTIMO!.ciclo);
const contar = (cor: string, quadros = RETRATO) => quadros.filter((q) => q.cor === cor).length;
const nome = (m: { nome: string; uf: string }) => `${m.nome}-${m.uf}`;
/** O texto do link sem o word joiner (U+2060) que prende a UF ao nome (T5-10): ele não aparece nem é lido. */
const semJuncao = (l: Element): string => (l.textContent ?? '').replace(/\u2060/g, '');

/** O botão Voltar do navegador (POP), preso ao roteador da última montagem. */
let voltarDoNavegador = (): void => {};

/** O endereço e, em `data-chave`, a entrada do histórico: cada navegação, mesmo para o mesmo endereço, troca a chave. */
function Endereco(): JSX.Element {
  const { pathname, search, key } = useLocation();
  const navegar = useNavigate();
  voltarDoNavegador = () => void navegar(-1);
  return (
    <output aria-label="Endereço" data-chave={key}>
      {`${pathname}${search}`}
    </output>
  );
}

function abrir(rota: string, dados: DadosSemaforo = DADOS): void {
  render(
    <MemoryRouter initialEntries={[rota]}>
      <Routes>
        <Route
          path={`${R}/*`}
          element={
            <>
              <SemaforoRoutes dados={dados} />
              <Endereco />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

const endereco = (): string => screen.getByRole('status', { name: 'Endereço' }).textContent ?? '';
const entradaDoHistorico = (): string | undefined => screen.getByRole('status', { name: 'Endereço' }).dataset['chave'];
const ROTULO = { verde: 'Verde', amarelo: 'Amarelo', vermelho: 'Vermelho' } as const;
/** "2026-12-03" → "03/12". */
const diaMes = (data: string): string => data.slice(8, 10) + '/' + data.slice(5, 7);
const mosaico = (): HTMLElement => screen.getByRole('region', { name: 'Cada quadro é um município. Clique para abrir a ficha (Tela 2).' });
// Por seletor, e não por getAllByRole: calcular o papel de 88 links a cada busca deixava o teste lento na CI.
const quadros = (): HTMLElement[] => [...within(mosaico()).getByRole('list').querySelectorAll<HTMLElement>('a')];
const linksDaTabela = (): (string | null)[] => [...screen.getByRole('table').querySelectorAll('a')].map((l) => l.getAttribute('href'));

describe('Tela 5 — cabeçalho, Z1 e Z2', { timeout: 60000 }, () => {
  test('T5-01: linha de cima, título e pergunta; a Líder entra com "Semáforo" ativo', async () => {
    abrir(`${R}/rede`);
    const titulo = await screen.findByRole('heading', { level: 1, name: 'Semáforo · visão geral da rede' });
    expect(titulo.previousElementSibling).toHaveTextContent('Tela 5 · Líder do NFP e gestoras (consulta)');
    expect(screen.getByText('Pergunta que a tela responde:').closest('p')).toHaveTextContent(
      'Pergunta que a tela responde: como está cada município da rede agora, e o que mudou?',
    );
    const nav = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
    expect(within(nav).getByRole('link', { name: 'Semáforo' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByText(/entra no Marco/)).toBeNull();
  });

  test('T5-02: o ciclo publicado, o dia, o segmentado Mosaico | Lista e os 6 filtros; Ciclo só com ciclo publicado', async () => {
    abrir(`${R}/rede`);
    await screen.findByRole('heading', { level: 1 });
    const z1 = screen.getByRole('heading', { level: 2, name: `Semáforo publicado · ${rotuloDoCiclo(ULTIMO!.ciclo)}` });
    expect(z1).toHaveTextContent('Semáforo publicado · Ciclo 3 · 2026');
    expect(screen.getByText('publicado em 06/11')).toBeInTheDocument();
    const modo = screen.getByRole('group', { name: 'Ver a rede em' });
    expect(within(modo).getByRole('button', { name: 'Mosaico' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(modo).getByRole('button', { name: 'Lista' })).toHaveAttribute('aria-pressed', 'false');
    for (const rotulo of ['Gestora de referência', 'Coordenador', 'Projeto', 'UF', 'Cor', 'Ciclo']) {
      expect(screen.getByLabelText(rotulo).tagName, rotulo).toBe('SELECT');
    }
    const ciclos = within(screen.getByLabelText('Ciclo')).getAllByRole('option').map((o) => o.textContent);
    expect(ciclos).toEqual(ciclosPublicados(DADOS).map((p) => rotuloDoCiclo(p.ciclo)));
    expect(ciclos).not.toContain(rotuloDoCiclo(DADOS.ciclo_atual));
  });

  test('T5-02: as listas de nome (Gestora, Coordenador e Projeto) têm largura máxima no computador, para os 6 filtros caberem numa linha', async () => {
    abrir(`${R}/rede`);
    await screen.findByRole('heading', { level: 1 });
    for (const rotulo of ['Gestora de referência', 'Coordenador', 'Projeto']) expect(screen.getByLabelText(rotulo), rotulo).toHaveClass('sm:max-w-[8.5rem]');
    for (const rotulo of ['UF', 'Cor', 'Ciclo']) expect(screen.getByLabelText(rotulo), rotulo).not.toHaveClass('sm:max-w-[8.5rem]');
  });

  test('T5-03: as pílulas com a contagem e a legenda "▲ melhorou · ▼ piorou" (decisão do dono de 03/12)', async () => {
    abrir(`${R}/rede`);
    await screen.findByRole('heading', { level: 1 });
    const leitura = screen.getByRole('region', { name: 'Leitura rápida' });
    expect(leitura).toHaveTextContent(
      `● Verde ${contar('verde')}● Amarelo ${contar('amarelo')}● Vermelho ${contar('vermelho')}▲ melhorou · ▼ piorou em relação ao ciclo anterior`,
    );
    // A legenda é lida (só as setas ficam escondidas): o leitor de tela ouve "em relação ao ciclo anterior", que o
    // "piorou" do nome de cada quadro não diz.
    const legenda = within(leitura).getByText(/em relação ao ciclo anterior/);
    expect(legenda).not.toHaveAttribute('aria-hidden');
    for (const seta of within(legenda).getAllByText(/[▲▼]/)) expect(seta).toHaveAttribute('aria-hidden', 'true');
  });

  test('N33: o botão inativo do Mosaico | Lista tem o texto escuro do painel, como no PDF', async () => {
    abrir(`${R}/rede`);
    await screen.findByRole('heading', { level: 1 });
    const modo = screen.getByRole('group', { name: 'Ver a rede em' });
    expect(within(modo).getByRole('button', { name: 'Lista' })).toHaveStyle({ color: '#1f1f1f' });
  });

  test('N33: apertar o botão que já está ativo não cria um passo morto no Voltar do navegador', async () => {
    const user = userEvent.setup();
    abrir(`${R}/rede`);
    await screen.findByRole('heading', { level: 1 });
    const modo = screen.getByRole('group', { name: 'Ver a rede em' });
    const antes = entradaDoHistorico();
    await user.click(within(modo).getByRole('button', { name: 'Mosaico' }));
    expect(endereco()).toBe(`${R}/rede`);
    expect(entradaDoHistorico()).toBe(antes);

    await user.click(within(modo).getByRole('button', { name: 'Lista' }));
    const naLista = entradaDoHistorico();
    expect(naLista).not.toBe(antes);
    await user.click(within(modo).getByRole('button', { name: 'Lista' }));
    expect(endereco()).toBe(`${R}/rede?modo=lista`);
    expect(entradaDoHistorico()).toBe(naLista);
  });
});

describe('Tela 5 — Z3, o mosaico', { timeout: 60000 }, () => {
  test('T5-04, T5-05 e D14: 24 quadros, vermelho, amarelo e verde, cada um um link só para a Ficha (N30)', async () => {
    abrir(`${R}/rede`);
    await screen.findByRole('heading', { level: 1 });
    const links = quadros();
    expect(links).toHaveLength(24);
    expect(links.map((l) => l.getAttribute('href'))).toEqual(RETRATO.slice(0, 24).map((q) => `${R}/municipio/${q.municipio.id}`));
    expect(screen.getByText(/^Mostrando 24 de/).closest('p')).toHaveTextContent(`Mostrando 24 de ${RETRATO.length} · ver todos`);
  });

  test('T5-04: no quadro, o nome, a cor escrita, a seta de tendência e o motivo; o verde sem motivo', async () => {
    abrir(`${R}/rede`);
    await screen.findByRole('heading', { level: 1 });
    const links = quadros();
    RETRATO.slice(0, 24).forEach((q, i) => {
      const link = links[i]!;
      expect(semJuncao(link)).toContain(nome(q.municipio));
      expect(link).toHaveTextContent(`● ${q.cor === 'verde' ? 'Verde' : q.cor === 'amarelo' ? 'Amarelo' : 'Vermelho'}`);
      if (q.motivo) expect(link).toHaveTextContent(q.motivo);
      // ▲ melhorou e ▼ piorou (decisão do dono, por cima do PDF); a seta não é lida, a palavra é.
      const tendencia = q.mudanca === 'melhorou' || q.mudanca === 'piorou' ? q.mudanca : null;
      if (tendencia) expect(within(link).getByText(tendencia === 'melhorou' ? '▲' : '▼')).toHaveAttribute('aria-hidden', 'true');
      else expect(link.textContent).not.toMatch(/[▲▼]/);
      // O nome lido segue o texto que aparece (quem usa comando de voz fala o que lê), com a tendência no fim.
      const provisorio = q.provisorio_desde && `Vermelho provisório desde ${diaMes(q.provisorio_desde)}: aguarda o Comitê`;
      expect(link).toHaveAccessibleName([nome(q.municipio), ROTULO[q.cor], q.motivo, provisorio, tendencia].filter(Boolean).join(', '));
    });
    // O verde não tem motivo: o nome lido termina na cor (ou na tendência).
    const verde = RETRATO.findIndex((q) => q.cor === 'verde' && q.mudanca !== 'melhorou');
    if (verde >= 0 && verde < 24) expect(links[verde]).toHaveAccessibleName(`${nome(RETRATO[verde]!.municipio)}, Verde`);
    // Um quadro com motivo e tendência: "Horizonte-CE, Vermelho, reclamação, piorou".
    expect(RETRATO.slice(0, 24).some((q) => q.motivo && q.mudanca === 'piorou')).toBe(true);
  });

  test('T5-10: a UF fica presa ao nome pelo word joiner (U+2060), sem nowrap, que fazia o nome passar da borda com o espaçamento da WCAG 1.4.12', async () => {
    abrir(`${R}/rede?todos=1`);
    await screen.findByRole('heading', { level: 1 });
    quadros().forEach((l, i) => {
      const { nome: n, uf } = RETRATO[i]!.municipio;
      expect(l.querySelector('.font-bold')!.textContent).toBe(`${n}-\u2060${uf}`);
      expect(l.querySelector('.whitespace-nowrap')).toBeNull();
    });
  });

  test('N31: "ver todos" abre os 60 (aqui, todos os municípios) no mosaico, em ?todos=1, e o foco vai para o 25º', async () => {
    const user = userEvent.setup();
    abrir(`${R}/rede`);
    await screen.findByRole('heading', { level: 1 });
    await user.click(screen.getByRole('link', { name: 'ver todos' }));
    expect(endereco()).toBe(`${R}/rede?todos=1`);
    expect(quadros()).toHaveLength(RETRATO.length);
    expect(quadros()[24]).toHaveFocus();
    expect(screen.getByText(/^Mostrando/).closest('p')).toHaveTextContent(`Mostrando ${RETRATO.length} de ${RETRATO.length}`);
    expect(screen.queryByRole('link', { name: 'ver todos' })).toBeNull();
  });

  test('N30: clicar no quadro abre a Ficha, que volta ao Semáforo', async () => {
    const user = userEvent.setup();
    abrir(`${R}/rede`);
    await screen.findByRole('heading', { level: 1 });
    await user.click(quadros()[0]!);
    await screen.findByRole('heading', { level: 1, name: 'Ficha do município' });
    expect(endereco()).toBe(`${R}/municipio/${RETRATO[0]!.municipio.id}`);
    expect(screen.getByRole('link', { name: 'Voltar ao Semáforo' })).toHaveAttribute('href', `${R}/rede`);
  });

  test('T5-09: a cor provisória aparece marcada no quadro', async () => {
    const alvo = RETRATO.find((q) => q.cor === 'verde')!.municipio;
    const dados: DadosSemaforo = {
      ...DADOS,
      decisoes: [
        ...DADOS.decisoes,
        {
          municipio: alvo.id,
          ciclo: DADOS.ciclo_atual,
          cor_sugerida: 'vermelho',
          cor_publicada: 'vermelho',
          justificativa: null,
          publicada_em: '2026-12-03',
          origem: 'vermelho_automatico',
        },
      ],
    };
    abrir(`${R}/rede`, dados);
    await screen.findByRole('heading', { level: 1 });
    const quadro = quadros().find((l) => l.getAttribute('href') === `${R}/municipio/${alvo.id}`)!;
    expect(quadro).toHaveTextContent('Vermelho provisório desde 03/12: aguarda o Comitê');
    // Era verde: a tendência vem por último, depois do texto que aparece.
    expect(quadro).toHaveAccessibleName(/, Vermelho provisório desde 03\/12: aguarda o Comitê, piorou$/);
  });
});

describe('Tela 5 — filtros (L4a)', { timeout: 60000 }, () => {
  test('UF e Cor recortam as pílulas, o mosaico e o "Mostrando"', async () => {
    const user = userEvent.setup();
    abrir(`${R}/rede`);
    await screen.findByRole('heading', { level: 1 });
    await user.selectOptions(screen.getByLabelText('UF'), 'CE');
    const doCeara = RETRATO.filter((q) => q.municipio.uf === 'CE');
    expect(screen.getByRole('region', { name: 'Leitura rápida' })).toHaveTextContent(`● Verde ${contar('verde', doCeara)}`);
    expect(screen.getByText(/^Mostrando/).closest('p')).toHaveTextContent(`Mostrando ${Math.min(24, doCeara.length)} de ${doCeara.length}`);
    expect(endereco()).toBe(`${R}/rede?uf=CE`);

    await user.selectOptions(screen.getByLabelText('Cor'), 'amarelo');
    const amarelos = doCeara.filter((q) => q.cor === 'amarelo');
    expect(quadros()).toHaveLength(amarelos.length);
    for (const l of quadros()) expect(l).toHaveTextContent('● Amarelo');
  });

  test('WCAG 4.1.3: o resultado do filtro é anunciado (role="status"), com o foco ainda no filtro', async () => {
    const user = userEvent.setup();
    abrir(`${R}/rede`);
    await screen.findByRole('heading', { level: 1 });
    const resumo = (lista: typeof RETRATO) =>
      `${lista.length} municípios: ${contar('vermelho', lista)} no vermelho, ${contar('amarelo', lista)} no amarelo, ${contar('verde', lista)} no verde.`;
    const status = screen.getByText(resumo(RETRATO));
    expect(status).toHaveAttribute('role', 'status');
    await user.selectOptions(screen.getByLabelText('UF'), 'CE');
    expect(status).toHaveTextContent(resumo(RETRATO.filter((q) => q.municipio.uf === 'CE')));
    expect(screen.getByLabelText('UF')).toHaveFocus();
    await user.selectOptions(screen.getByLabelText('Cor'), 'vermelho');
    await user.selectOptions(screen.getByLabelText('UF'), 'RS');
    expect(status).toHaveTextContent('Nenhum município com esses filtros.');
  });

  test('T5-09: uma cor confirmada no Comitê não publica o ciclo em andamento', async () => {
    const user = userEvent.setup();
    abrir(`${R}/comite`);
    // Na Tela 1, a SPE confere e abre o Comitê; confirmar a cor (zona 6) não publica: quem publica é o "Publicar
    // Semáforo", com todas confirmadas.
    await user.click(await screen.findByRole('button', { name: 'Conferi: abrir o Comitê' }));
    await user.click(await screen.findByRole('button', { name: /^Maringá-PR / }));
    await user.click(within(screen.getByRole('region', { name: 'Decisão · Maringá-PR' })).getByRole('button', { name: 'Confirmar cor' }));
    await user.click(within(screen.getByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: 'Semáforo' }));
    expect(await screen.findByRole('heading', { level: 2, name: 'Semáforo publicado · Ciclo 3 · 2026' })).toBeInTheDocument();
    expect(screen.getByText('publicado em 06/11')).toBeInTheDocument();
    expect(within(screen.getByLabelText('Ciclo')).getAllByRole('option')[0]).toHaveTextContent('Ciclo 3 · 2026');
  });

  test('Ciclo: outro ciclo publicado troca o título, o dia e as cores', async () => {
    const user = userEvent.setup();
    abrir(`${R}/rede`);
    await screen.findByRole('heading', { level: 1 });
    await user.selectOptions(screen.getByLabelText('Ciclo'), PENULTIMO!.ciclo);
    expect(screen.getByRole('heading', { level: 2, name: `Semáforo publicado · ${rotuloDoCiclo(PENULTIMO!.ciclo)}` })).toBeInTheDocument();
    const [ano, mes, dia] = PENULTIMO!.publicado_em.split('-');
    expect(ano).toBe('2026');
    expect(screen.getByText(`publicado em ${dia}/${mes}`)).toBeInTheDocument();
    const antes = retratoDaRede(DADOS, SITUACOES, PENULTIMO!.ciclo);
    expect(screen.getByRole('region', { name: 'Leitura rápida' })).toHaveTextContent(`● Vermelho ${contar('vermelho', antes)}`);
  });

  test('sem resultado: o aviso no lugar dos quadros', async () => {
    abrir(`${R}/rede?uf=RS&cor=vermelho`);
    await screen.findByRole('heading', { level: 1 });
    expect(within(mosaico()).getByText('Nenhum município com esses filtros.')).toBeInTheDocument();
  });

  test('sem resultado: as zonas 4 e 5 dizem o mesmo, e não que todos os encontros já aconteceram', async () => {
    abrir(`${R}/rede?uf=RS&cor=vermelho`);
    await screen.findByRole('heading', { level: 1 });
    const z4 = screen.getByRole('region', { name: 'Encontros de balanço anual' });
    expect(within(z4).getByText('Nenhum município com esses filtros.')).toBeInTheDocument();
    expect(z4).not.toHaveTextContent('Todos os encontros do ano já aconteceram.');
    expect(z4).not.toHaveTextContent('Realizados');
    const z5 = screen.getByRole('region', { name: 'Mudaram de cor' });
    expect(within(z5).getByText('Nenhum município com esses filtros.')).toBeInTheDocument();
    expect(z5).not.toHaveTextContent('Nenhum município mudou de cor.');
  });
});

describe('Tela 5 — Z4 e Z5', { timeout: 60000 }, () => {
  test('T5-06: encontros de balanço anual, "Realizados X de Y" com a barra e a lista com "agendar" ou o dia', async () => {
    abrir(`${R}/rede`);
    await screen.findByRole('heading', { level: 1 });
    const z4 = screen.getByRole('region', { name: 'Encontros de balanço anual' });
    expect(z4).toHaveTextContent('Com o(a) secretário(a), conduzidos pela gestora de referência e pela Líder do NFP');
    const encontros = encontrosDeBalanco(DADOS);
    const realizados = encontros.filter((e) => e.data !== null && e.data <= DADOS.data_referencia).length;
    expect(z4).toHaveTextContent(`Realizados${realizados} de ${encontros.length}`);
    const linhas = within(within(z4).getByRole('list')).getAllByRole('listitem');
    expect(linhas.length).toBeGreaterThan(0);
    // O leitor de tela ouve o que o selo é (WCAG 1.3.1): "encontro em 18/12" ou "encontro a agendar"; na tela, só o selo.
    for (const l of linhas) expect(l).toHaveTextContent(/encontro (em \d{2}\/\d{2}|a agendar)$/);
    for (const l of linhas) expect(l.querySelector('.sem-selo')!.firstChild).toHaveClass('sr-only');
    // N34: o nome é link para a Ficha. Só leitura: nenhum botão de registrar.
    expect(within(linhas[0]!).getByRole('link')).toHaveAttribute('href', expect.stringMatching(/\/municipio\/\d+$/));
    expect(within(z4).queryByRole('button', { name: /registrar|agendar/i })).toBeNull();
  });

  test('T5-06: a zona 4 segue todos os filtros, inclusive a Cor', async () => {
    abrir(`${R}/rede?cor=vermelho`);
    await screen.findByRole('heading', { level: 1 });
    const z4 = screen.getByRole('region', { name: 'Encontros de balanço anual' });
    const vermelhos = new Set(RETRATO.filter((q) => q.cor === 'vermelho').map((q) => q.municipio.id));
    const realizados = encontrosDeBalanco(DADOS).filter((e) => vermelhos.has(e.municipio) && e.data !== null && e.data <= DADOS.data_referencia).length;
    expect(z4).toHaveTextContent(`Realizados${realizados} de ${vermelhos.size}`);
  });

  test('T5-06: a ajuda é a do PDF; o ano dos encontros só aparece com um ciclo de outro ano no filtro', async () => {
    const ajuda = () => within(screen.getByRole('region', { name: 'Encontros de balanço anual' })).getByText(/^Com o\(a\) secretário\(a\)/);
    abrir(`${R}/rede`);
    await screen.findByRole('heading', { level: 1 });
    expect(ajuda().textContent).toBe('Com o(a) secretário(a), conduzidos pela gestora de referência e pela Líder do NFP');

    const de2025 = ciclosPublicados(DADOS).find((p) => p.ciclo.startsWith('2025'))!;
    await userEvent.setup().selectOptions(screen.getByLabelText('Ciclo'), de2025.ciclo);
    expect(ajuda().textContent).toBe('Com o(a) secretário(a), conduzidos pela gestora de referência e pela Líder do NFP, em 2026');
  });

  test('T5-06 e A4: os que faltam seguem a ordem do mosaico (vermelho primeiro), com "agendar" e a data misturados, como no PDF', async () => {
    const user = userEvent.setup();
    abrir(`${R}/rede`);
    await screen.findByRole('heading', { level: 1 });
    const z4 = screen.getByRole('region', { name: 'Encontros de balanço anual' });
    const encontros = encontrosDeBalanco(DADOS);
    const faltam = RETRATO.filter((q) => {
      const data = encontros.find((e) => e.municipio === q.municipio.id)?.data;
      return data === null || (data !== undefined && data > DADOS.data_referencia);
    });
    const nomes = () => within(within(z4).getByRole('list')).getAllByRole('link').map(semJuncao);
    expect(nomes()).toEqual(faltam.slice(0, 3).map((q) => nome(q.municipio)));
    const selos = within(within(z4).getByRole('list')).getAllByRole('listitem').map((l) => (/agendar$/.test(l.textContent ?? '') ? 'agendar' : 'dia'));
    expect(new Set(selos)).toEqual(new Set(['agendar', 'dia']));
    await user.click(within(z4).getByRole('button', { name: `ver os ${faltam.length} que faltam` }));
    expect(nomes()).toEqual(faltam.map((q) => nome(q.municipio)));
  });

  test('T5-07 e A2: "Mudaram de cor" com as duas cores escritas, cada uma na sua pílula, e "ver as N mudanças" (N32)', async () => {
    const user = userEvent.setup();
    abrir(`${R}/rede`);
    await screen.findByRole('heading', { level: 1 });
    const z5 = screen.getByRole('region', { name: 'Mudaram de cor' });
    const mudaram = RETRATO.filter((q) => q.mudanca === 'piorou' || q.mudanca === 'melhorou');
    const linhas = () => within(within(z5).getByRole('list')).getAllByRole('listitem');
    expect(linhas()).toHaveLength(Math.min(3, mudaram.length));
    const primeira = linhas()[0]!;
    const pilulas = primeira.querySelectorAll('.sem-selo');
    expect(pilulas).toHaveLength(2);
    // Sem bolinha, como na imagem (A2); a seta entre elas não é lida, o "para" é.
    for (const p of pilulas) expect(p.textContent).toMatch(/^(Verde|Amarelo|Vermelho)$/);
    expect(primeira).toHaveTextContent(/→/);
    expect(within(primeira).getByRole('link')).toHaveAttribute('href', expect.stringMatching(/\/municipio\/\d+$/));
    // Primeiro quem piorou.
    expect(mudaram.find((q) => nome(q.municipio) === semJuncao(within(primeira).getByRole('link')))!.mudanca).toBe('piorou');

    const mais = within(z5).getByRole('button', { name: `ver as ${mudaram.length} mudanças` });
    expect(mais).toHaveAttribute('aria-expanded', 'false');
    await user.click(mais);
    expect(linhas()).toHaveLength(mudaram.length);
    expect(within(z5).getByRole('button', { name: 'ver menos' })).toHaveAttribute('aria-expanded', 'true');
    // Os itens novos aparecem acima do botão: o foco vai para o primeiro deles, e o próximo Tab não os pula.
    expect(within(linhas()[3]!).getByRole('link')).toHaveFocus();
  });
});

describe('Tela 5 — modo Lista (T5-08, N33) e a tela Municípios (X-02)', { timeout: 60000 }, () => {
  const COLUNAS = ['Município', 'Cor', 'Tendência', 'Motivo', 'Gestora', 'Coordenador'];
  const LINHA_DA_ZONA_3 = 'Cada linha é um município. Clique no nome para abrir a ficha (Tela 2).';

  test('"Lista" leva a ?modo=lista: a tabela com as 6 colunas e, como no mosaico, 24 linhas até "ver todos"', async () => {
    const user = userEvent.setup();
    abrir(`${R}/rede`);
    await screen.findByRole('heading', { level: 1 });
    await user.click(screen.getByRole('button', { name: 'Lista' }));
    expect(endereco()).toBe(`${R}/rede?modo=lista`);
    expect(screen.getByRole('button', { name: 'Lista' })).toHaveAttribute('aria-pressed', 'true');
    const tabela = screen.getByRole('table');
    expect(within(tabela).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(COLUNAS);
    // As zonas 4 e 5 ficam a 24 linhas do topo, e não depois da rede inteira.
    expect(linksDaTabela()).toHaveLength(24);
    expect(screen.getByText(/^Mostrando/).closest('p')).toHaveTextContent(`Mostrando 24 de ${RETRATO.length} · ver todos`);
    await user.click(screen.getByRole('link', { name: 'ver todos' }));
    expect(endereco()).toBe(`${R}/rede?modo=lista&todos=1`);
    expect(linksDaTabela()).toHaveLength(RETRATO.length);
    expect(screen.getByRole('table').querySelectorAll('a')[24]).toHaveFocus();
    expect(screen.queryByRole('link', { name: 'ver todos' })).toBeNull();
    expect(screen.queryByRole('region', { name: /^Cada quadro/ })).toBeNull();
    // A zona 3 continua numerada, como no "Como ler esta tela" (1, 2, 3, 4 e 5).
    expect(screen.getByText(LINHA_DA_ZONA_3)).toBeInTheDocument();
    // Z4 e Z5 continuam, abaixo da tabela.
    expect(screen.getByRole('region', { name: 'Mudaram de cor' })).toBeInTheDocument();
  });

  test('a 1024 px a tabela tem as 6 colunas (4.2), sem nenhuma no "+"', async () => {
    abrir(`${R}/rede?modo=lista`);
    await screen.findByRole('heading', { level: 1 });
    act(() => definirLarguraTela(1024));
    expect(within(screen.getByRole('table')).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(COLUNAS);
  });

  test('no celular, um cartão por município com os mesmos rótulos (4.2)', async () => {
    abrir(`${R}/rede?modo=lista&todos=1`);
    await screen.findByRole('heading', { level: 1 });
    act(() => definirLarguraTela(360));
    expect(screen.queryByRole('table')).toBeNull();
    const cartoes = within(screen.getByRole('list', { name: 'Municípios da rede' })).getAllByRole('listitem');
    expect(cartoes).toHaveLength(RETRATO.length);
    const termos = within(cartoes[0]!).getAllByRole('term').map((t) => t.textContent);
    expect(termos).toEqual(COLUNAS.slice(1));
  });

  test('X-02: Municípios é a mesma lista, com "Municípios" ativo e sem mosaico, balanço nem mudanças; a Líder vê a rede inteira', async () => {
    const user = userEvent.setup();
    abrir(`${R}/rede`);
    await screen.findByRole('heading', { level: 1 });
    const nav = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
    await user.click(within(nav).getByRole('link', { name: 'Municípios' }));
    await screen.findByRole('heading', { level: 1, name: 'Municípios' });
    expect(within(nav).getByRole('link', { name: 'Municípios' })).toHaveAttribute('aria-current', 'page');
    // A tela Municípios é a lista inteira, sem o corte de 24.
    expect(linksDaTabela()).toHaveLength(RETRATO.length);
    expect(screen.queryByRole('link', { name: 'ver todos' })).toBeNull();
    expect(screen.queryByText(/^Mostrando/)).toBeNull();
    expect(screen.queryByRole('group', { name: 'Ver a rede em' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Encontros de balanço anual' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Mudaram de cor' })).toBeNull();
    expect(screen.queryByText(LINHA_DA_ZONA_3)).toBeNull();
    expect(screen.queryByText(/entra no Marco/)).toBeNull();
  });
});

describe('Municípios — busca pelo nome', { timeout: 60000 }, () => {
  test('acha sem acento nem maiúscula, fica no endereço, diz o vazio e o menu limpa', async () => {
    const user = userEvent.setup();
    abrir(`${R}/municipios`);
    await screen.findByRole('heading', { level: 1, name: 'Municípios' });
    const campo = screen.getByRole('searchbox', { name: 'Buscar município' });
    // Antes dos filtros, na leitura e no Tab.
    expect(campo.compareDocumentPosition(screen.getByLabelText('Gestora de referência')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await user.type(campo, 'JEQUIE');
    expect(linksDaTabela()).toEqual([`${R}/municipio/${RETRATO.find((q) => q.municipio.nome === 'Jequié')!.municipio.id}`]);
    expect(endereco()).toBe(`${R}/municipios?nome=JEQUIE`);
    await user.type(campo, 'zz');
    expect(campo).toHaveValue('JEQUIEzz');
    expect(screen.getAllByText('Nenhum município com essa busca e esses filtros.')).toHaveLength(2);
    await user.click(within(screen.getByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: 'Municípios' }));
    expect(linksDaTabela()).toHaveLength(RETRATO.length);
    expect(campo).toHaveValue('');
  });

  test('o "voltar" do navegador com o foco no campo devolve a busca de antes ao campo e à lista', async () => {
    const user = userEvent.setup();
    abrir(`${R}/municipios?nome=jequie`);
    await screen.findByRole('heading', { level: 1, name: 'Municípios' });
    const campo = screen.getByRole('searchbox', { name: 'Buscar município' });
    await user.click(within(screen.getByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: 'Municípios' }));
    await user.type(campo, 'sobral');
    expect(campo).toHaveFocus();
    act(() => voltarDoNavegador());
    expect(endereco()).toBe(`${R}/municipios?nome=jequie`);
    expect(campo).toHaveValue('jequie');
    expect(linksDaTabela()).toHaveLength(1);
  });

  test('a volta da Ficha chega com a busca preenchida; a Tela 5 não tem o campo e ignora o nome do endereço', async () => {
    abrir(`${R}/municipios?nome=jequi%C3%A9-ba`);
    await screen.findByRole('heading', { level: 1, name: 'Municípios' });
    expect(screen.getByRole('searchbox', { name: 'Buscar município' })).toHaveValue('jequié-ba');
    expect(linksDaTabela()).toHaveLength(1);
    cleanup();
    abrir(`${R}/rede?nome=jequie`);
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(quadros()).toHaveLength(24);
  });
});

describe('Tela 5 e Municípios — todas as gestoras veem a rede inteira (decisão de 04/12, C3)', { timeout: 60000 }, () => {
  const GESTORA = gestoraDaDemonstracao(DADOS, null)!;
  const daCarteira = (id: number) => RETRATO.filter((q) => q.municipio.gestora_referencia === id).map((q) => `${R}/municipio/${q.municipio.id}`);
  const escolhaDoPainel = (): HTMLSelectElement => screen.getByLabelText<HTMLSelectElement>('Gestora de referência');
  const OUTRA = DADOS.pessoas.find((p) => p.id !== GESTORA.id && daCarteira(p.id).length > 0)!;
  const COLUNAS = ['Município', 'Cor', 'Tendência', 'Motivo', 'Gestora', 'Coordenador'];
  const nav = () => screen.getByRole('navigation', { name: 'Telas do Semáforo' });
  const abrirFicha = async (user: ReturnType<typeof userEvent.setup>, href: string): Promise<void> => {
    await user.click(screen.getByRole('table').querySelector<HTMLElement>(`a[href="${href}"]`)!);
    await screen.findByRole('heading', { level: 1, name: 'Ficha do município' });
  };

  test('sem ?gestora, "Municípios" e "Semáforo" mostram a rede inteira, com o filtro e a coluna Gestora, sem o selo de carteira', async () => {
    const user = userEvent.setup();
    abrir(`${R}/gestora`);
    await screen.findByRole('heading', { level: 1, name: 'Painel da gestora de referência' });
    expect(Number(escolhaDoPainel().value)).toBe(GESTORA.id);
    await user.click(within(nav()).getByRole('link', { name: 'Municípios' }));
    await screen.findByRole('heading', { level: 1, name: 'Municípios' });
    expect(linksDaTabela()).toHaveLength(RETRATO.length);
    expect(linksDaTabela()).toEqual(expect.arrayContaining(daCarteira(OUTRA.id)));
    expect(screen.getByLabelText('Gestora de referência')).toHaveValue('');
    expect(within(screen.getByRole('table')).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(COLUNAS);
    expect(screen.queryByText(/^carteira de /)).toBeNull();

    await user.click(within(nav()).getByRole('link', { name: 'Semáforo' }));
    await screen.findByRole('heading', { level: 1, name: 'Semáforo · visão geral da rede' });
    expect(screen.getByText(/^Mostrando/).closest('p')).toHaveTextContent(`Mostrando 24 de ${RETRATO.length}`);
    expect(screen.getByLabelText('Gestora de referência')).toBeInTheDocument();
    expect(screen.queryByText(/^carteira de /)).toBeNull();
  });

  test('a gestora usa o filtro "Gestora de referência" como a Líder', async () => {
    const user = userEvent.setup();
    abrir(`${R}/gestora`);
    await screen.findByRole('heading', { level: 1, name: 'Painel da gestora de referência' });
    await user.click(within(nav()).getByRole('link', { name: 'Municípios' }));
    await screen.findByRole('heading', { level: 1, name: 'Municípios' });
    await user.selectOptions(screen.getByLabelText('Gestora de referência'), String(OUTRA.id));
    expect(endereco()).toBe(`${R}/municipios?gestora=${OUTRA.id}`);
    expect(linksDaTabela()).toEqual(daCarteira(OUTRA.id));
  });

  test('clicar num município de outra gestora abre a Ficha só para acompanhar (C1); no da carteira dela, sem o aviso', async () => {
    const user = userEvent.setup();
    abrir(`${R}/gestora`);
    await screen.findByRole('heading', { level: 1, name: 'Painel da gestora de referência' });
    await user.click(within(nav()).getByRole('link', { name: 'Municípios' }));
    await screen.findByRole('heading', { level: 1, name: 'Municípios' });
    await abrirFicha(user, daCarteira(OUTRA.id)[0]!);
    expect(screen.getByText(/Você acompanha este município/)).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Momento reservado · restrito' })).toBeNull();

    await user.click(within(nav()).getByRole('link', { name: 'Municípios' }));
    await screen.findByRole('heading', { level: 1, name: 'Municípios' });
    await abrirFicha(user, daCarteira(GESTORA.id)[0]!);
    expect(screen.queryByText(/Você acompanha este município/)).toBeNull();
    expect(screen.getByRole('tab', { name: 'Momento reservado · restrito' })).toBeInTheDocument();
  });

  test('o filtro "Gestora de referência" que a Líder escolhe na Tela 5 não vira a gestora da demonstração', async () => {
    const user = userEvent.setup();
    abrir(`${R}/rede`);
    await screen.findByRole('heading', { level: 1 });
    await user.selectOptions(screen.getByLabelText('Gestora de referência'), String(OUTRA.id));
    expect(endereco()).toBe(`${R}/rede?gestora=${OUTRA.id}`);
    await user.selectOptions(screen.getByLabelText('Ver como'), 'Gestora de referência');
    await user.click(screen.getByRole('button', { name: 'Abrir' }));
    await screen.findByRole('heading', { level: 1, name: 'Painel da gestora de referência' });
    expect(endereco()).toBe(`${R}/gestora`);
    expect(escolhaDoPainel().value).toBe(String(GESTORA.id));
    // Voltando pelo navegador à Tela 5, o ?gestora= é só o filtro, à mostra: a gestora da sessão não muda.
    act(() => voltarDoNavegador());
    await screen.findByRole('heading', { level: 1, name: 'Semáforo · visão geral da rede' });
    expect(screen.getByLabelText('Gestora de referência')).toHaveValue(String(OUTRA.id));
    expect(quadros().map((l) => l.getAttribute('href'))).toEqual(daCarteira(OUTRA.id).slice(0, 24));
    await user.click(within(nav()).getByRole('link', { name: 'Meu painel' }));
    await screen.findByRole('heading', { level: 1, name: 'Painel da gestora de referência' });
    expect(escolhaDoPainel().value).toBe(String(GESTORA.id));
  });

  test('a gestora escolhida no painel (ou pelo ?gestora=) é a da sessão: na Ficha de um município dela, sem o aviso; "Meu painel" a mantém', async () => {
    const user = userEvent.setup();
    abrir(`${R}/gestora?gestora=${OUTRA.id}`);
    await screen.findByRole('heading', { level: 1, name: 'Painel da gestora de referência' });
    await user.click(within(nav()).getByRole('link', { name: 'Municípios' }));
    await screen.findByRole('heading', { level: 1, name: 'Municípios' });
    expect(endereco()).toBe(`${R}/municipios`);
    expect(linksDaTabela()).toHaveLength(RETRATO.length);
    await abrirFicha(user, daCarteira(OUTRA.id)[0]!);
    expect(screen.queryByText(/Você acompanha este município/)).toBeNull();
    await user.click(within(nav()).getByRole('link', { name: 'Meu painel' }));
    await screen.findByRole('heading', { level: 1, name: 'Painel da gestora de referência' });
    expect(escolhaDoPainel().value).toBe(String(OUTRA.id));
  });
});
