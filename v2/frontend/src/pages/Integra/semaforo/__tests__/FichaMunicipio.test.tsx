/**
 * Tela 2 · Ficha do município no desenho V3 (v3_p03; especificação de fidelidade de 02/12/2026, T2-01 a T2-11 e N11 a
 * N14): quem é o município, a linha do tempo das cores, os 5 indicadores com "era X", o histórico em 6 abas e a resposta
 * à cor. Seta de tendência pela decisão do dono de 03/12: ▲ melhorou, ▼ piorou.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { definirLarguraTela } from '../../../../test/larguraTela';
import { QUEM_VE } from '../../quemVe';
import { avaliarMunicipio, gerarDadosSemaforo, HISTORIAS_SEMAFORO, type DadosSemaforo } from '../dados';
import FichaMunicipio from '../FichaMunicipio';
import { PerfilContext, perfilPorChave, type ChavePerfil } from '../navegacao';
import { gestoraDaDemonstracao } from '../rede';
import type { NovaObservacao } from '../pedagogica';
import { SemaforoDemoProvider, useSemaforoDemo } from '../SemaforoDemoContext';
import { voltarDaFicha } from '../voltarDaFicha';
import { renderTelaSemaforo } from './telaSemaforo';

const DADOS = gerarDadosSemaforo();
const idDe = (h: { nome: string; uf: string }): number => DADOS.municipios.find((m) => m.nome === h.nome && m.uf === h.uf)!.id;
const R = '/integra/semaforo';
const ID_HORIZONTE = idDe(HISTORIAS_SEMAFORO.vermelho_prazo_hoje);
const HORIZONTE = `${R}/municipio/${ID_HORIZONTE}`;
/** A lista da linha do tempo; o nome segue com a dica das setas para o leitor de tela. */
const LINHA = /^Ciclos publicados/;

async function abrir(rota: string, dados: DadosSemaforo = DADOS): Promise<void> {
  renderTelaSemaforo(rota, dados);
  await screen.findByRole('heading', { level: 1, name: 'Ficha do município' });
}

/** Horizonte-CE antes do Comitê extraordinário de 02/12: o vermelho na hora de 30/11 ainda aguarda o Comitê. */
function semOExtraordinario(): DadosSemaforo {
  const extraordinario = DADOS.decisoes.filter((d) => d.municipio === ID_HORIZONTE).at(-1)!;
  return { ...DADOS, decisoes: DADOS.decisoes.filter((d) => d !== extraordinario) };
}

function Endereco(): JSX.Element {
  const { search } = useLocation();
  return <output data-testid="endereco">{search}</output>;
}

/** Horizonte-CE com uma queixa no momento reservado da reunião de 04/12. */
const COM_RESERVADA: DadosSemaforo = {
  ...DADOS,
  ocorrencias: [
    ...DADOS.ocorrencias,
    { id: 9101, municipio: ID_HORIZONTE, data: '2026-12-04', registrada_em: '2026-12-04T15:20:00-03:00', respondida_em: null, origem: 'momento_reservado', tipo: 'leve' },
  ],
};

/** A Ficha sozinha, com o perfil escolhido (o "Ver como" da demonstração) e o endereço à mostra. */
function renderComPerfil(chave: ChavePerfil, id = ID_HORIZONTE, busca = '', dados = DADOS): void {
  render(
    <MemoryRouter initialEntries={[`/ficha/${id}${busca}`]}>
      <SemaforoDemoProvider dados={dados}>
        <PerfilContext.Provider value={{ perfil: perfilPorChave(chave), escolher: () => undefined }}>
          <Routes>
            <Route path="/ficha/:id" element={<><FichaMunicipio /><Endereco /></>} />
          </Routes>
        </PerfilContext.Provider>
      </SemaforoDemoProvider>
    </MemoryRouter>,
  );
}

function linhas(nomeDaTabela: string | RegExp): string[] {
  return within(screen.getByRole('table', { name: nomeDaTabela }))
    .getAllByRole('row')
    .slice(1)
    .map((l) => l.textContent ?? '');
}

const cartao = (rotulo: string): HTMLElement => screen.getByText(rotulo, { selector: 'li p' }).closest('li')!;

/** O ResizeObserver do setup (não avisa nada): volta depois de cada teste que mede a Z4. */
const RESIZE_OBSERVER_DO_SETUP = globalThis.ResizeObserver;
afterEach(() => {
  globalThis.ResizeObserver = RESIZE_OBSERVER_DO_SETUP;
});

/**
 * A largura da Z4, que escolhe as colunas das tabelas dela (o jsdom não tem layout). Medidas na prévia em 04/12: 539 px a
 * 1024, 633 a 1280 e 753 a 1440; com o "Como ler" à direita (a partir de 1700 px), a Z4 fica mais estreita.
 */
function larguraDaZ4(px: number): void {
  globalThis.ResizeObserver = class {
    private readonly avisar: ResizeObserverCallback;
    constructor(avisar: ResizeObserverCallback) {
      this.avisar = avisar;
    }
    observe(alvo: Element): void {
      this.avisar([{ target: alvo, contentRect: { width: px } } as unknown as ResizeObserverEntry], this);
    }
    unobserve(): void {}
    disconnect(): void {}
  };
}

describe('Ficha do município — Z1, quem é o município (T2-02 a T2-04, N11)', { timeout: 60000 }, () => {
  test('o nome em h2 com a UF em cinza, a cor atual, o ciclo publicado e a linha da gestora, dos coordenadores e das coleções', async () => {
    await abrir(HORIZONTE);
    const m = DADOS.municipios.find((x) => x.id === ID_HORIZONTE)!;
    expect(screen.getByRole('heading', { level: 2, name: 'Horizonte CE' })).toBeInTheDocument();
    const z1 = screen.getByRole('heading', { level: 2, name: 'Horizonte CE' }).parentElement!;
    expect(z1).toHaveTextContent('● Vermelho');
    expect(z1).toHaveTextContent('publicado no Ciclo 4 · 2026');
    const gestora = DADOS.pessoas.find((p) => p.id === m.gestora_referencia)!.nome;
    const coordenador = DADOS.coordenadores.find((c) => c.id === m.coordenador)!.nome;
    expect(screen.getByText(/^Gestora de referência:/)).toHaveTextContent(
      `Gestora de referência: ${gestora} · Coordenador: ${coordenador} · Coleções e projetos: ${m.projetos.map((p) => p.nome).join(', ')}`,
    );
    // T2-02: a Ficha acende "Municípios" no menu da gestora de referência (subtela: aria-current="true").
    expect(screen.getByRole('link', { name: 'Municípios' })).toHaveAttribute('aria-current', 'true');
  });

  test('cor provisória: "Vermelho provisório desde 30/11: aguarda o Comitê"', async () => {
    const dados = semOExtraordinario();
    expect(avaliarMunicipio(dados, ID_HORIZONTE).aguardando_comite).toBe(true);
    await abrir(HORIZONTE, dados);
    expect(screen.getByText('Vermelho provisório desde 30/11: aguarda o Comitê')).toBeInTheDocument();
    expect(screen.queryByText(/publicado no Ciclo/)).toBeNull();
  });

  test('o selo "em recuperação" quando é o caso (V2 p17)', async () => {
    // B6: na consolidação, o amarelo publicado sem alerta no ciclo fica em recuperação (Alto Santo, 1 de 2), e Sobral
    // soma o 2º ciclo limpo: volta ao verde, sem o selo.
    await abrir(`${R}/municipio/${idDe(HISTORIAS_SEMAFORO.escuta_a_agendar)}`);
    expect(screen.getByRole('heading', { level: 2, name: 'Alto Santo CE' }).parentElement).toHaveTextContent('● Amarelopublicado no Ciclo 3 · 2026em recuperação');
  });

  test('N11: "Exportar ficha (PDF)" abre a impressão do navegador', async () => {
    const imprimir = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    await abrir(HORIZONTE);
    await userEvent.click(screen.getByRole('button', { name: 'Exportar ficha (PDF)' }));
    expect(imprimir).toHaveBeenCalledOnce();
    imprimir.mockRestore();
  });

  test.each([
    ['gestora_referencia', ['Ocorrências', 'Escutas', 'Momento reservado · restrito', 'Observações', 'Pesquisas', 'Histórico']],
    ['pedagogica', ['Ocorrências', 'Escutas', 'Observações', 'Pesquisas', 'Histórico']],
  ] as const)('N11: na impressão, a Ficha leva todas as abas que o perfil vê, sem a fileira de abas (%s)', (perfil, titulos) => {
    renderComPerfil(perfil);
    act(() => {
      window.dispatchEvent(new Event('beforeprint'));
    });
    expect(screen.queryByRole('tablist')).toBeNull();
    // O cadeado é um ícone (`LockOutlined`), fora do texto.
    const h3 = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent?.trim());
    expect(h3.filter((t) => !['Cores publicadas', 'Tarefas'].includes(t ?? ''))).toEqual(titulos);
    expect(screen.getByRole('table', { name: 'Reuniões de escuta' })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Respostas à pesquisa' })).toBeInTheDocument();
    act(() => {
      window.dispatchEvent(new Event('afterprint'));
    });
    expect(screen.getByRole('tablist')).toBeInTheDocument();
  });

  test('N11: o PDF leva a Descrição das ocorrências e os Encaminhamentos das escutas, mesmo com a Z4 estreita na tela', () => {
    // No papel não há "+" nem linha expandida: a coluna escondida pela largura da tela sumiria do PDF.
    larguraDaZ4(400);
    renderComPerfil('gestora_referencia', ID_HORIZONTE);
    act(() => {
      window.dispatchEvent(new Event('beforeprint'));
    });
    const cabecalhos = (nome: string): (string | null)[] =>
      within(screen.getByRole('table', { name: nome }))
        .getAllByRole('columnheader')
        .map((c) => c.textContent);
    expect(cabecalhos('Ocorrências')).toContain('Descrição');
    expect(cabecalhos('Reuniões de escuta')).toContain('Encaminhamentos');
    act(() => {
      window.dispatchEvent(new Event('afterprint'));
    });
  });

  test('N11: na impressão com a aba Histórico ativa, nenhum id fica repetido', () => {
    renderComPerfil('gestora_referencia', ID_HORIZONTE, '?aba=historico');
    act(() => {
      window.dispatchEvent(new Event('beforeprint'));
    });
    const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    act(() => {
      window.dispatchEvent(new Event('afterprint'));
    });
  });

  test('N11 e WCAG 2.4.3: depois da impressão, o foco fica em "Exportar ficha (PDF)", mesmo com a aba no endereço', () => {
    renderComPerfil('gestora_referencia', ID_HORIZONTE, '?aba=escutas');
    const exportar = screen.getByRole('button', { name: 'Exportar ficha (PDF)' });
    act(() => exportar.focus());
    act(() => {
      window.dispatchEvent(new Event('beforeprint'));
    });
    act(() => {
      window.dispatchEvent(new Event('afterprint'));
    });
    expect(exportar).toHaveFocus();
  });
});

describe('Ficha do município — Z2, linha do tempo das cores (T2-05, N12)', { timeout: 60000 }, () => {
  test('um ponto por ciclo publicado, com o ciclo e o nome da cor; o atual é o último', async () => {
    await abrir(HORIZONTE);
    expect(screen.getByRole('heading', { level: 2, name: 'Linha do tempo das cores' })).toBeInTheDocument();
    expect(screen.getByText('toque ou passe o mouse em um ponto para ver a decisão do Comitê')).toBeInTheDocument();
    const pontos = within(screen.getByRole('list', { name: LINHA })).getAllByRole('button');
    expect(pontos.map((p) => p.textContent)).toEqual([
      'C2 · 2025,verde',
      'C3 · 2025,verde',
      'C4 · 2025,verde',
      'C1 · 2026,verde',
      'C2 · 2026,verde',
      'C3 · 2026,amarelo',
      'C4 · 2026,vermelho, cor atual',
    ]);
  });

  test('a decisão do Comitê é a descrição de cada ponto (leitor de tela), inclusive o vermelho na hora confirmado', async () => {
    await abrir(HORIZONTE);
    const [primeiro, , , , , , atual] = within(screen.getByRole('list', { name: LINHA })).getAllByRole('button');
    expect(primeiro).toHaveAccessibleDescription('22/08/2025: Comitê ordinário confirmou a cor sugerida (verde).');
    expect(atual).toHaveAccessibleDescription(
      '30/11/2026: vermelho na hora, sem esperar o Comitê. 02/12/2026: Comitê extraordinário confirmou o vermelho na hora.',
    );
  });

  test('a decisão aparece no foco do teclado, no toque e no mouse; Esc fecha', async () => {
    const user = userEvent.setup();
    await abrir(HORIZONTE);
    const lista = screen.getByRole('list', { name: LINHA });
    const pontos = within(lista).getAllByRole('button');
    const balao = (): HTMLElement | null => document.querySelector('[data-balao]');
    expect(balao()).toBeNull();

    act(() => pontos[5]!.focus());
    expect(balao()).toHaveTextContent('C3 · 2026 · amarelo06/11/2026: Comitê ordinário confirmou a cor sugerida (amarelo).');
    await user.keyboard('{Escape}');
    expect(balao()).toBeNull();

    await user.click(pontos[0]!);
    expect(balao()).toHaveTextContent('C2 · 2025 · verde');

    await user.hover(pontos[6]!);
    expect(balao()).toHaveTextContent('C4 · 2026 · vermelho');
  });

  test('clicar ou tocar no balão não o fecha: dá para ler e selecionar o texto da decisão', async () => {
    const user = userEvent.setup();
    await abrir(HORIZONTE);
    const pontos = within(screen.getByRole('list', { name: LINHA })).getAllByRole('button');
    await user.click(pontos[5]!);
    await user.click(document.querySelector<HTMLElement>('[data-balao]')!);
    expect(document.querySelector('[data-balao]')).toHaveTextContent('C3 · 2026 · amarelo');
  });

  test('no toque, arrastar o dedo para rolar não fecha o balão; tocar fora fecha', async () => {
    const user = userEvent.setup();
    await abrir(HORIZONTE);
    const pontos = within(screen.getByRole('list', { name: LINHA })).getAllByRole('button');
    await user.click(pontos[5]!);
    // O começo do arrasto é um pointerdown fora da linha do tempo; rolar não gera click.
    fireEvent.pointerDown(document.body);
    expect(document.querySelector('[data-balao]')).toHaveTextContent('C3 · 2026 · amarelo');
    await user.click(document.body);
    expect(document.querySelector('[data-balao]')).toBeNull();
  });

  test('o balão aberto pelo foco ou pelo toque rola para dentro da tela', async () => {
    const rolar = vi.fn();
    // O jsdom não tem scrollIntoView.
    Element.prototype.scrollIntoView = rolar;
    try {
      await abrir(HORIZONTE);
      act(() => within(screen.getByRole('list', { name: LINHA })).getAllByRole('button').at(-1)!.focus());
      await waitFor(() => expect(rolar).toHaveBeenCalledWith({ block: 'nearest' }));
      expect((rolar.mock.contexts[0] as HTMLElement).hasAttribute('data-balao')).toBe(true);
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });

  test('VoiceOver (Safari): a linha do tempo, os cartões da Z3 e a Z5 continuam listas, com role="list"', async () => {
    await abrir(HORIZONTE);
    expect(screen.getByRole('list', { name: LINHA })).toHaveAttribute('role', 'list');
    expect(cartao('Média da pesquisa').parentElement).toHaveAttribute('role', 'list');
    expect(within(screen.getByRole('region', { name: 'Resposta ao vermelho' })).getByRole('list')).toHaveAttribute('role', 'list');
  });

  test('WCAG 2.1.1: ao trocar de Ficha sem recarregar a página, o Tab volta a parar no ponto atual', async () => {
    const user = userEvent.setup();
    const pontosDe = (id: number): number => avaliarMunicipio(DADOS, id).ciclos.filter((c) => c.decisao && !c.antes_do_projeto).length;
    const outro = DADOS.municipios.find((m) => pontosDe(m.id) > 1 && pontosDe(m.id) < pontosDe(ID_HORIZONTE))!;
    function Navegar(): JSX.Element {
      const navegar = useNavigate();
      return (
        <>
          <button type="button" onClick={() => void navegar(`/ficha/${ID_HORIZONTE}`)}>
            ir para Horizonte
          </button>
          <button type="button" onClick={() => void navegar(-1)}>
            voltar
          </button>
        </>
      );
    }
    render(
      <MemoryRouter initialEntries={[`/ficha/${outro.id}`]}>
        <SemaforoDemoProvider dados={DADOS}>
          <PerfilContext.Provider value={{ perfil: perfilPorChave('gestora_referencia'), escolher: () => undefined }}>
            <Routes>
              <Route path="/ficha/:id" element={<><FichaMunicipio /><Navegar /></>} />
            </Routes>
          </PerfilContext.Provider>
        </SemaforoDemoProvider>
      </MemoryRouter>,
    );
    const pontos = (): HTMLElement[] => within(screen.getByRole('list', { name: LINHA })).getAllByRole('button');
    const soOAtual = (n: number): number[] => [...Array<number>(n - 1).fill(-1), 0];
    expect(pontos().map((p) => p.tabIndex)).toEqual(soOAtual(pontosDe(outro.id)));
    await user.click(screen.getByRole('button', { name: 'ir para Horizonte' }));
    await screen.findByRole('heading', { level: 2, name: 'Horizonte CE' });
    expect(pontos().map((p) => p.tabIndex)).toEqual(soOAtual(pontosDe(ID_HORIZONTE)));
    // A parada vai para o primeiro ponto; na volta, a Ficha de antes para de novo no atual dela.
    act(() => pontos().at(-1)!.focus());
    await user.keyboard('{Home}');
    await user.click(screen.getByRole('button', { name: 'voltar' }));
    await screen.findByRole('heading', { level: 2, name: `${outro.nome} ${outro.uf}` });
    expect(pontos().map((p) => p.tabIndex)).toEqual(soOAtual(pontosDe(outro.id)));
  });

  test('o Tab para num ponto só (o atual); as setas, o Home e o End andam entre os pontos e abrem o balão', async () => {
    const user = userEvent.setup();
    await abrir(HORIZONTE);
    const pontos = within(screen.getByRole('list', { name: LINHA })).getAllByRole('button');
    expect(pontos.map((p) => p.tabIndex)).toEqual([-1, -1, -1, -1, -1, -1, 0]);
    act(() => pontos[6]!.focus());
    await user.keyboard('{ArrowLeft}');
    expect(pontos[5]).toHaveFocus();
    expect(document.querySelector('[data-balao]')).toHaveTextContent('C3 · 2026 · amarelo');
    // A parada do Tab vai junto com o foco.
    expect(pontos.map((p) => p.tabIndex)).toEqual([-1, -1, -1, -1, -1, 0, -1]);
    await user.keyboard('{Home}');
    expect(pontos[0]).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(pontos[6]).toHaveFocus();
    await user.keyboard('{End}');
    expect(pontos[6]).toHaveFocus();
  });

  test('WCAG 1.4.13: Esc fecha o balão aberto pelo mouse, com o foco fora da linha do tempo', async () => {
    const user = userEvent.setup();
    await abrir(HORIZONTE);
    const pontos = within(screen.getByRole('list', { name: LINHA })).getAllByRole('button');
    await user.hover(pontos[3]!);
    expect(document.querySelector('[data-balao]')).not.toBeNull();
    expect(document.body).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(document.querySelector('[data-balao]')).toBeNull();
  });

  test('a cor alterada pelo Comitê vem com a justificativa', async () => {
    await abrir(`${R}/municipio/${idDe(HISTORIAS_SEMAFORO.alterada_pelo_comite)}`);
    const atual = within(screen.getByRole('list', { name: LINHA })).getAllByRole('button').at(-1)!;
    expect(atual).toHaveTextContent('C3 · 2026,verde, cor atual');
    expect(atual).toHaveAccessibleDescription(/^06\/11\/2026: Comitê ordinário alterou a cor sugerida \(amarelo\) para verde\. Justificativa: A ocorrência foi um pedido de material/);
  });

  test('o vermelho na hora que aguarda o Comitê aparece como "vermelho provisório"', async () => {
    await abrir(HORIZONTE, semOExtraordinario());
    const atual = within(screen.getByRole('list', { name: LINHA })).getAllByRole('button').at(-1)!;
    expect(atual).toHaveTextContent('C4 · 2026,vermelho provisório, cor atual');
    expect(atual).toHaveAccessibleDescription('30/11/2026: vermelho na hora, sem esperar o Comitê; aguarda o Comitê.');
  });

  test('o ciclo de antes do projeto não tem ponto (Itaquiraí-MS começou em 2026.4)', async () => {
    await abrir(`${R}/municipio/${DADOS.municipios.find((m) => m.coordenador === null)!.id}`);
    const pontos = within(screen.getByRole('list', { name: LINHA })).getAllByRole('button');
    expect(pontos.map((p) => p.textContent)).toEqual(['C2 · 2026,verde', 'C3 · 2026,verde, cor atual']);
  });
});

describe('Ficha do município — Z3, os 5 indicadores do ciclo (T2-06)', { timeout: 60000 }, () => {
  test('5 cartões na ordem do desenho, do ciclo da cor publicada', async () => {
    await abrir(HORIZONTE);
    expect(screen.getByRole('heading', { level: 2, name: 'Os 5 indicadores do ciclo C4 · 2026, dados até 07/12' })).toBeInTheDocument();
    // O desenho (p3 Z3) só escreve "Os 5 indicadores do ciclo": o ciclo fica para o leitor de tela.
    expect(screen.getByText('C4 · 2026, dados até 07/12')).toHaveClass('sr-only');
    const rotulos = ['Média da pesquisa', 'NPS do articulador', 'Cronograma cumprido', 'Ocorrências', 'Resposta à pesquisa'];
    expect(within(cartao('Média da pesquisa').parentElement!).getAllByRole('listitem').map((li) => li.firstChild?.textContent)).toEqual(rotulos);
  });

  test('valor, cor, "era X" com a seta da decisão do dono (▲ melhorou, ▼ piorou) e a fonte', async () => {
    await abrir(HORIZONTE);
    // d3 p10 e p16: no ciclo aberto, o cronograma fica pendente até o relatório do ciclo (08/01), e o número grande é a
    // prévia "se o ciclo fechasse hoje" (i4 p03: número no cartão do ciclo em vigor). A pílula diz "◷ Pendente", nunca
    // "— Sem dado".
    expect(cartao('Cronograma cumprido')).toHaveTextContent(/^Cronograma cumprido100%◷ Pendenteprévia · relatório do ciclo até 08\/01$/);
    expect(cartao('Cronograma cumprido')).not.toHaveTextContent('Sem dado');
    // Uma reclamação: de verde (nenhuma) a vermelho, piorou.
    expect(cartao('Ocorrências')).toHaveTextContent('Ocorrências1● Vermelho▼piorou, era 01 reclamação no trimestre');
    // A pesquisa do ciclo atual ainda está aberta: a média sem dado, com o motivo, e sem comparação. O "—" grande não é
    // lido como "travessão": o leitor de tela ouve "sem valor".
    expect(cartao('Média da pesquisa')).toHaveTextContent('Média da pesquisa—sem valor— Sem dadopesquisa aberta até 11/12');
    expect(within(cartao('Média da pesquisa')).getAllByText('—')[0]).toHaveAttribute('aria-hidden', 'true');
    expect(within(cartao('Média da pesquisa')).getByText('sem valor')).toHaveClass('sr-only');
    // d3 p10: o I5 com a pesquisa enviada (01/12) e ainda no prazo é "pendente"; "sem dado" é só a pesquisa não enviada.
    expect(cartao('Resposta à pesquisa')).toHaveTextContent('Resposta à pesquisa—sem valor◷ Pendentepesquisa aberta até 11/12');
    expect(cartao('Resposta à pesquisa')).not.toHaveTextContent('Sem dado');
  });

  test('"= respondeu", o número de respostas e "no prazo do ciclo" (ciclo publicado e fechado)', async () => {
    await abrir(`${R}/municipio/${idDe(HISTORIAS_SEMAFORO.em_recuperacao)}`);
    expect(screen.getByRole('heading', { level: 2, name: 'Os 5 indicadores do ciclo C3 · 2026' })).toBeInTheDocument();
    expect(cartao('Resposta à pesquisa')).toHaveTextContent('Resposta à pesquisaSim● Verde=sem mudança, respondeuno prazo do ciclo');
    expect(cartao('Média da pesquisa')).toHaveTextContent(/^Média da pesquisa\d,\d\d● Verde.*1 resposta$/);
    // Sobral saiu do vermelho (2026.4) para o amarelo em recuperação: a média voltou a verde.
    expect(cartao('Média da pesquisa')).toHaveTextContent('▲melhorou, era');
  });

  test('decisão 31: no NPS, a menor e a maior nota junto do número de respostas', async () => {
    // Desde o B1, só as respostas no prazo contam (V2 p. 9 e p. 11): um município com 2 respostas no prazo, de notas
    // diferentes, no ciclo da cor publicada.
    const alvo = DADOS.municipios.find((m) => {
      const ciclo = avaliarMunicipio(DADOS, m.id).decisao_vigente?.ciclo;
      const notas = DADOS.respostas.filter((r) => r.municipio === m.id && r.ciclo === ciclo && r.no_prazo).map((r) => r.nps);
      return notas.length === 2 && notas[0] !== notas[1];
    })!;
    const notas = DADOS.respostas
      .filter((r) => r.municipio === alvo.id && r.ciclo === avaliarMunicipio(DADOS, alvo.id).decisao_vigente?.ciclo && r.no_prazo)
      .map((r) => r.nps);
    await abrir(`${R}/municipio/${alvo.id}`);
    expect(cartao('NPS do articulador')).toHaveTextContent(new RegExp(`2 respostas, de ${Math.min(...notas)} a ${Math.max(...notas)}$`));
  });

  test('T2-06: sem pesquisa no ciclo, o cartão diz de quem é a pendência (V2 p10)', async () => {
    const id = idDe(HISTORIAS_SEMAFORO.em_recuperacao);
    const dados: DadosSemaforo = {
      ...DADOS,
      municipios: DADOS.municipios.map((m) => (m.id === id ? { ...m, projetos: [] } : m)),
      respostas: DADOS.respostas.filter((r) => r.municipio !== id),
    };
    await abrir(`${R}/municipio/${id}`, dados);
    const NAO_ENVIADA = 'pesquisa não enviada: pendência da gestora, não do município';
    expect(cartao('Média da pesquisa')).toHaveTextContent(NAO_ENVIADA);
    expect(cartao('Resposta à pesquisa')).toHaveTextContent(NAO_ENVIADA);
    // A pesquisa não enviada é "sem dado", e não "pendente" (d3 p10).
    expect(cartao('Resposta à pesquisa')).toHaveTextContent('— Sem dado');
    expect(cartao('Resposta à pesquisa')).not.toHaveTextContent('Pendente');
  });

  test('o cronograma do ciclo fechado diz a origem: a escuta semestral de setembro confirmou os números (d3 p10, i4 p03)', async () => {
    await abrir(`${R}/municipio/${idDe(HISTORIAS_SEMAFORO.sem_resposta_dois_ciclos)}`);
    expect(cartao('Cronograma cumprido')).toHaveTextContent('confirmado na escuta');
    // O valor não mudou ("Não" nos dois ciclos); a cor piorou no 2º ciclo seguido sem resposta: o "era" é a cor.
    expect(cartao('Resposta à pesquisa')).toHaveTextContent('Resposta à pesquisaNão● Vermelho▼piorou, era amarelonão respondeu no prazo');
  });
});

describe('Ficha do município — Z4, histórico em 6 abas (T2-07 a T2-09, N13)', { timeout: 60000 }, () => {
  const ABAS = ['Ocorrências', 'Escutas', 'Momento reservado · restrito', 'Observações', 'Pesquisas', 'Histórico'];

  test('as 6 abas na ordem do desenho, com o cadeado no momento reservado; Ocorrências aberta', async () => {
    await abrir(HORIZONTE);
    const abas = within(screen.getByRole('tablist', { name: 'Histórico do município' })).getAllByRole('tab');
    expect(abas.map((a) => a.textContent?.trim())).toEqual(ABAS);
    expect(abas[0]).toHaveAttribute('aria-selected', 'true');
    // O cadeado de traço do desenho, fora do nome lido.
    expect(abas[2]!.querySelector('.anticon-lock')).toHaveAttribute('aria-hidden', 'true');
  });

  test('i4 p03: a aba do momento reservado no cinza das outras, sem o vermelho da Tela 9', async () => {
    await abrir(HORIZONTE);
    const reservado = screen.getByRole('tab', { name: 'Momento reservado · restrito' });
    expect(reservado).toHaveStyle({ color: 'rgb(88, 96, 91)' });
    // Nada dentro dela pinta o texto: a cor é a da aba.
    expect(reservado.querySelector('[style*="color"]')).toBeNull();
  });

  test('L9: a aba ativa em verde; as outras no cinza do desenho, não em preto', async () => {
    await abrir(HORIZONTE);
    expect(screen.getByRole('tab', { selected: true })).toHaveStyle({ color: 'rgb(30, 122, 61)' });
    expect(screen.getByRole('tab', { name: 'Escutas' })).toHaveStyle({ color: 'rgb(88, 96, 91)' });
  });

  test.each([
    ['spe', true],
    ['gestora_referencia', true],
    ['lider', true],
    ['pedagogica', false],
  ] as const)('a aba do momento reservado só existe para quem lê o momento reservado: %s → %s', (perfil, ve) => {
    renderComPerfil(perfil, ID_HORIZONTE, '?aba=reservado');
    const nomes = within(screen.getByRole('tablist')).getAllByRole('tab').map((a) => a.textContent?.trim());
    expect(nomes.includes('Momento reservado · restrito')).toBe(ve);
    // Pedido pelo endereço sem permissão, abre Ocorrências.
    expect(screen.getByRole('tab', { selected: true })).toHaveTextContent(ve ? 'Momento reservado' : 'Ocorrências');
  });

  test('trocar de aba muda o ?aba= do endereço; as setas andam entre as abas', async () => {
    const user = userEvent.setup();
    renderComPerfil('gestora_referencia');
    await user.click(screen.getByRole('tab', { name: 'Escutas' }));
    expect(screen.getByTestId('endereco')).toHaveTextContent('?aba=escutas');
    expect(screen.getByRole('tab', { name: 'Escutas' })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Momento reservado');
    expect(screen.getByTestId('endereco')).toHaveTextContent('?aba=reservado');
    await user.keyboard('{End}');
    expect(screen.getByRole('tab', { name: 'Histórico' })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Ocorrências' })).toHaveAttribute('aria-selected', 'true');
  });

  test('as setas: a aba nova já está selecionada quando recebe o foco, e o passo sai da aba focada', () => {
    renderComPerfil('gestora_referencia');
    const abas = within(screen.getByRole('tablist')).getAllByRole('tab');
    // O leitor de tela anuncia a aba no foco: nesse instante ela já tem de estar selecionada.
    const noFoco: string[] = [];
    abas.forEach((a) => a.addEventListener('focus', () => noFoco.push(`${a.textContent} ${a.getAttribute('aria-selected')}`)));
    act(() => abas[0]!.focus());
    fireEvent.keyDown(abas[0]!, { key: 'ArrowRight' });
    expect(noFoco.at(-1)).toBe('Escutas true');
    // Com a tecla repetida, a seta chega à aba focada antes de o endereço mudar: a próxima é a seguinte à focada.
    act(() => abas[3]!.focus());
    fireEvent.keyDown(abas[3]!, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Pesquisas');
    expect(screen.getByTestId('endereco')).toHaveTextContent('?aba=pesquisas');
  });

  test('Ocorrências a 1024 px (menu lateral aberto, Z4 com 539 px): a Descrição vai para o "+", sem partir palavra numa coluna estreita', async () => {
    definirLarguraTela(1024);
    larguraDaZ4(539);
    await abrir(HORIZONTE);
    const tabela = screen.getByRole('table', { name: 'Ocorrências' });
    expect(within(tabela).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Detalhes', 'Data', 'Origem', 'Tipo', 'Status', 'Resposta']);
  });

  test('Ocorrências a 1280 px: as colunas do desenho, o tipo e o status em selo e a resposta em horas', async () => {
    // As 6 colunas do desenho (4.2): a 1280 px a Z4 tem 633 px, e a Descrição fica com cerca de 130.
    definirLarguraTela(1280);
    larguraDaZ4(633);
    await abrir(HORIZONTE);
    const tabela = screen.getByRole('table', { name: 'Ocorrências' });
    // T2-08: só as 6 colunas do desenho, sem a coluna do "+" (ele fica na célula da Descrição, que ganha a largura dela);
    // as ações da gestora de referência ficam no "+", em qualquer largura.
    expect(within(tabela).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Data', 'Origem', 'Tipo', 'Descrição', 'Status', 'Resposta']);
    // Decisão 50: 54 h da reclamação de 30/11 até a resposta de 02/12.
    expect(linhas('Ocorrências')).toEqual([
      '30/11RelacionamentoreclamaçãoQueixa sobre a aplicação do projeto: a formação começou sem o material dos professores.respondida54 h',
    ]);
  });

  test('Ocorrências: a largura da Z4 é medida antes da pintura, sem esperar o ResizeObserver (a tabela não pula)', () => {
    // O ResizeObserver do setup nunca avisa: só a 1ª medida, a do `getBoundingClientRect`, traz a Descrição.
    const medir = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 842 } as DOMRect);
    renderComPerfil('gestora_referencia', ID_HORIZONTE);
    expect(within(screen.getByRole('table', { name: 'Ocorrências' })).getByRole('columnheader', { name: 'Descrição' })).toBeInTheDocument();
    medir.mockRestore();
  });

  test('Ocorrências com a Z4 de 620 px ou mais: a Descrição na linha em até 2 linhas, e o texto inteiro no "+" (i4 p03)', async () => {
    // No desenho cada descrição ocupa 1 linha. Numa coluna estreita ela ia a 5 a 7 linhas (medido na prévia em 04/12):
    // na linha, até 2 linhas (`line-clamp-2`); o texto inteiro fica no "+", com as ações da gestora.
    const user = userEvent.setup();
    definirLarguraTela(1280);
    larguraDaZ4(633);
    await abrir(HORIZONTE);
    const tabela = screen.getByRole('table', { name: 'Ocorrências' });
    const texto = /^Queixa sobre a aplicação do projeto: a formação começou sem o material dos professores\.$/;
    // O jsdom não tem layout: aqui só a classe. Quem mede o corte (2 linhas, texto maior que a caixa) é o e2e da Ficha.
    expect(within(tabela).getByText(texto)).toHaveClass('line-clamp-2');
    const mais = within(tabela).getByRole('button', { name: /^Expandir linha de ocorrência de 30\/11\/2026/ });
    // O "+" na célula da Descrição, logo depois do texto cortado.
    expect(mais.closest('td')).toHaveTextContent(texto);
    expect(mais).toHaveAttribute('aria-expanded', 'false');
    await user.click(mais);
    expect(mais).toHaveAttribute('aria-expanded', 'true');
    const detalhe = within(tabela).getByText('Ações da gestora').closest<HTMLElement>('tr.ant-table-expanded-row')!;
    expect(within(detalhe).getByText('Descrição')).toBeInTheDocument();
    expect(within(detalhe).getByText(texto)).not.toHaveClass('line-clamp-2');
  });

  test('Ocorrências com a Z4 abaixo de 620 px (591, com o menu recolhido a ~1100 px): a Descrição vai para o "+", inteira', async () => {
    const user = userEvent.setup();
    definirLarguraTela(1100);
    larguraDaZ4(591);
    await abrir(HORIZONTE);
    const tabela = screen.getByRole('table', { name: 'Ocorrências' });
    expect(within(tabela).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Detalhes', 'Data', 'Origem', 'Tipo', 'Status', 'Resposta']);
    await user.click(within(tabela).getByRole('button', { name: /^Expandir linha de ocorrência de 30\/11\/2026/ }));
    const detalhe = within(tabela).getByText('Ações da gestora').closest<HTMLElement>('tr.ant-table-expanded-row')!;
    // Uma vez só, sem corte.
    expect(within(detalhe).getAllByText(/^Queixa sobre a aplicação do projeto/)).toHaveLength(1);
    expect(within(detalhe).getByText(/^Queixa sobre a aplicação do projeto/)).not.toHaveClass('line-clamp-2');
    expect(within(detalhe).getByRole('button', { name: /^Rever para leve a ocorrência de 30\/11\/2026/ })).toBeInTheDocument();
  });

  test('Ocorrências com a Z4 abaixo de 508 px (480, a 866 px de janela): a Origem também vai para o "+", e as colunas fixas cabem', async () => {
    const user = userEvent.setup();
    definirLarguraTela(866);
    larguraDaZ4(480);
    await abrir(HORIZONTE);
    const tabela = screen.getByRole('table', { name: 'Ocorrências' });
    expect(within(tabela).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Detalhes', 'Data', 'Tipo', 'Status', 'Resposta']);
    await user.click(within(tabela).getByRole('button', { name: /^Expandir linha de ocorrência de 30\/11\/2026/ }));
    const detalhe = within(tabela).getByText('Ações da gestora').closest<HTMLElement>('tr.ant-table-expanded-row')!;
    expect(within(detalhe).getByText('Origem')).toBeInTheDocument();
  });

  test('T2-08: com a descrição e o encerramento da Tela 8, a Descrição mostra o texto e a encerrada vem no selo cinza', async () => {
    const daTela8 = {
      id: 9102,
      municipio: ID_HORIZONTE,
      data: '2026-12-03',
      registrada_em: '2026-12-03T09:00:00-03:00',
      respondida_em: '2026-12-03T11:00:00-03:00',
      origem: 'fluxo_unico' as const,
      tipo: 'leve' as const,
      descricao: 'Pedido de material complementar',
      status: 'encerrada' as const,
    };
    larguraDaZ4(842);
    await abrir(HORIZONTE, { ...DADOS, ocorrencias: [...DADOS.ocorrencias, daTela8] });
    expect(linhas('Ocorrências')).toEqual([
      '03/12RelacionamentolevePedido de material complementarencerrada2 h',
      '30/11RelacionamentoreclamaçãoQueixa sobre a aplicação do projeto: a formação começou sem o material dos professores.respondida54 h',
    ]);
  });

  test('decisão 50: a resposta conta horas corridas, com a meta de 48 h, numa nota fora do "Como ler" e do painel', async () => {
    await abrir(HORIZONTE);
    const nota = screen.getByText(/^Na coluna Resposta das ocorrências: as horas corridas/);
    expect(nota).toHaveTextContent('a meta é de 48 h corridas');
    expect(nota.closest('details')).toBeNull();
    expect(screen.getByRole('tabpanel')).not.toHaveTextContent('48 h corridas');
  });

  test('N3: aberta numa aba pelo endereço ("ata da escuta" do Comitê), o foco vai para o painel da aba', async () => {
    await abrir(`${HORIZONTE}?aba=escutas`);
    expect(screen.getByRole('tabpanel')).toHaveFocus();
  });

  test('N3: sem aba no endereço, o foco fica onde estava', async () => {
    await abrir(HORIZONTE);
    expect(screen.getByRole('tabpanel')).not.toHaveFocus();
  });

  test('decisões 32 e 57: a ocorrência do ano anterior fica na lista, marcada "não conta na cor"', async () => {
    const antiga = DADOS.ocorrencias.find((o) => o.data < '2026-01-01')!;
    await abrir(`${R}/municipio/${antiga.municipio}`);
    const [dia, mes] = antiga.data.split('-').reverse();
    expect(linhas('Ocorrências').find((l) => l.startsWith(`${dia}/${mes}2025`))).toMatch(/levenão conta na cor/);
  });

  test('Maringá: a Z3 mostra o C3 · 2026 publicado, e a leve de setembro que conta nele não aparece como "não conta na cor"', async () => {
    const id = idDe(HISTORIAS_SEMAFORO.alterada_pelo_comite);
    await abrir(`${R}/municipio/${id}`);
    expect(cartao('Ocorrências')).toHaveTextContent('1 leve no trimestre');
    const doMunicipio = DADOS.ocorrencias.filter((o) => o.municipio === id && o.data >= '2026-07-20');
    expect(doMunicipio.length).toBeGreaterThan(0);
    for (const o of doMunicipio) {
      const [, mes, dia] = o.data.split('-');
      expect(linhas('Ocorrências').find((l) => l.startsWith(`${dia}/${mes}`))).not.toMatch(/não conta na cor/);
    }
  });

  test('a ocorrência do momento reservado entra na lista sem o texto, e na aba dele', async () => {
    const user = userEvent.setup();
    larguraDaZ4(842);
    await abrir(HORIZONTE, COM_RESERVADA);
    expect(linhas('Ocorrências')[0]).toBe('04/12Momento reservadoleve confidencialaberta—');
    await user.click(screen.getByRole('tab', { name: 'Momento reservado · restrito' }));
    expect(screen.getByText(/visível só para a gestora de referência do município, a SPE, a Gerente Operacional, a Líder do NFP, a Diretoria e os superusuários/)).toBeInTheDocument();
    expect(linhas('Ocorrências do momento reservado')).toEqual(['04/12leveaberta—']);
  });

  /** Horizonte com o momento reservado registrado na Tela 9 em duas reuniões: a de 22/09 e a de 04/12. */
  function comMomentos(): DadosSemaforo {
    const reservado = (data: string, percepcoes: string, descricao: string) => ({
      registrado_em: data,
      percepcoes,
      ocorrencias: [{ descricao, tipo: 'leve' as const }],
    });
    return {
      ...DADOS,
      reunioes: DADOS.reunioes.map((r) =>
        r.municipio !== ID_HORIZONTE
          ? r
          : r.data === '2026-12-04'
            ? { ...r, reservado: reservado(r.data, 'O articulador está satisfeito com a pauta nova.', 'Sala sem projetor na última formação.') }
            : r.data === '2026-09-22'
              ? { ...r, reservado: reservado(r.data, 'Pediu mais visitas à escola do campo.', 'Material chegou atrasado.') }
              : r,
      ),
    };
  }

  test('j-escuta 7: a aba "Momento reservado" mostra as percepções e as ocorrências com o texto, da reunião mais nova à mais antiga', async () => {
    const user = userEvent.setup();
    await abrir(HORIZONTE, comMomentos());
    await user.click(screen.getByRole('tab', { name: 'Momento reservado · restrito' }));
    expect(linhas('Momentos reservados, o mais recente primeiro')).toEqual([
      '04/12O articulador está satisfeito com a pauta nova.leve Sala sem projetor na última formação.',
      '22/09Pediu mais visitas à escola do campo.leve Material chegou atrasado.',
    ]);
    // A gestora de referência (o perfil de quem abre a Ficha pelo endereço): o momento reservado da reunião de 04/12 já
    // está registrado, e a próxima reunião só entra daqui a 30 dias; a Tela 9 abre só para leitura, na aba dele.
    expect(within(screen.getByRole('tabpanel')).getByRole('link', { name: 'Ver o momento reservado' })).toHaveAttribute(
      'href',
      `${R}/escuta/nova?municipio=${ID_HORIZONTE}&aba=reservado`,
    );
  });

  test.each(['pedagogica', 'coordenador'] as const)('j-escuta 7: %s não vê o texto do momento reservado em lugar nenhum da Ficha', (perfil) => {
    renderComPerfil(perfil, ID_HORIZONTE, '?aba=reservado', comMomentos());
    expect(screen.queryByText(/O articulador está satisfeito/)).toBeNull();
    expect(screen.queryByText(/Sala sem projetor/)).toBeNull();
  });

  test.each([
    ['lider', 'reservado', 'Ver o momento reservado', '&aba=reservado'],
    ['spe', 'reservado', 'Ver o momento reservado', '&aba=reservado'],
    ['pedagogica', 'escutas', 'Ver a reunião de escuta', ''],
    ['spe', 'escutas', 'Ver a reunião de escuta', ''],
  ] as const)('j-escuta 2: a Ficha é a porta da Tela 9 para %s (aba %s), sem o número da tela no nome do link', (perfil, aba, nome, daAba) => {
    renderComPerfil(perfil, ID_HORIZONTE, `?aba=${aba}`);
    expect(within(screen.getByRole('tabpanel')).getByRole('link', { name: nome })).toHaveAttribute(
      'href',
      `${R}/escuta/nova?municipio=${ID_HORIZONTE}${daAba}`,
    );
  });

  test('j-escuta 2 (WCAG 2.4.4): "Registrar…" só quando a Tela 9 deixa registrar; com a reunião de 27/11, "Ver…"', () => {
    // Município 34: a última reunião (27/11) tem a ata; a próxima só entra a partir de 27/12 (a reunião é uma por vez).
    const ultima = DADOS.reunioes.filter((r) => r.municipio === 34).sort((a, b) => b.data.localeCompare(a.data))[0]!;
    expect([ultima.data, ultima.ata_em !== null]).toEqual(['2026-11-27', true]);
    renderComPerfil('gestora_referencia', 34, '?aba=escutas');
    expect(within(screen.getByRole('tabpanel')).getByRole('link', { name: 'Ver a reunião de escuta' })).toBeInTheDocument();
    cleanup();
    // Sem reunião nos últimos 30 dias, ela registra a reunião nova.
    const semReuniao: DadosSemaforo = { ...DADOS, reunioes: DADOS.reunioes.filter((r) => r.municipio !== 34) };
    renderComPerfil('gestora_referencia', 34, '?aba=escutas', semReuniao);
    expect(within(screen.getByRole('tabpanel')).getByRole('link', { name: 'Registrar reunião de escuta' })).toBeInTheDocument();
    cleanup();
    renderComPerfil('gestora_referencia', 34, '?aba=reservado', semReuniao);
    expect(within(screen.getByRole('tabpanel')).getByRole('link', { name: 'Registrar momento reservado' })).toHaveAttribute(
      'href',
      `${R}/escuta/nova?municipio=34&aba=reservado`,
    );
  });

  test('WCAG 2.4.4: o link do momento reservado abre a Tela 9 já na aba dele', async () => {
    const user = userEvent.setup();
    await abrir(`${HORIZONTE}?aba=reservado`);
    await user.click(within(screen.getByRole('tabpanel')).getByRole('link', { name: /momento reservado$/ }));
    await screen.findByRole('heading', { level: 1, name: 'Registro da reunião de escuta e do momento reservado' });
    expect(screen.getByRole('tab', { name: /Momento reservado/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: /Reunião de escuta/ })).toHaveAttribute('aria-selected', 'false');
  });

  test('decisões 62 e 78: quem não lê o momento reservado não vê a ocorrência dele em Ocorrências', () => {
    larguraDaZ4(842);
    renderComPerfil('pedagogica', ID_HORIZONTE, '', COM_RESERVADA);
    expect(linhas('Ocorrências')).toEqual(['30/11RelacionamentoreclamaçãoQueixa sobre a aplicação do projeto: a formação começou sem o material dos professores.respondida54 h']);
  });

  test('m-pedagogica 0 e 3: a observação registrada na Tela 6 num município sem tarefa (a amostra) aparece na aba Observações', async () => {
    const id = DADOS.municipios.find((m) => !DADOS.tarefas.some((t) => t.municipio === m.id && t.chave === 'observacao_formacao'))!.id;
    const observacao: NovaObservacao = {
      coordenador: DADOS.coordenadores[0]!.id,
      municipio: id,
      data: '2026-11-18',
      formacao: 'Formação de professores do 1º ano',
      quem_conduziu: 'coordenador',
      roteiro: [],
      pontos_fortes: '',
      aspectos_a_melhorar: '',
      devolutiva: 'Boa condução.',
      enviar_pdi: true,
    };
    /** O "Concluir observação" da Tela 6, sem a tela. */
    function ConcluirNaTela6(): JSX.Element {
      const { registrarObservacao } = useSemaforoDemo();
      return (
        <button type="button" onClick={() => registrarObservacao(observacao, '2026-07-01')}>
          concluir
        </button>
      );
    }
    render(
      <MemoryRouter initialEntries={[`/ficha/${id}?aba=observacoes`]}>
        <SemaforoDemoProvider dados={DADOS}>
          <PerfilContext.Provider value={{ perfil: perfilPorChave('gestora_referencia'), escolher: () => undefined }}>
            <Routes>
              <Route path="/ficha/:id" element={<><FichaMunicipio /><ConcluirNaTela6 /></>} />
            </Routes>
          </PerfilContext.Provider>
        </SemaforoDemoProvider>
      </MemoryRouter>,
    );
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Nenhum registro neste município');
    await userEvent.click(screen.getByRole('button', { name: 'concluir' }));
    expect(linhas('Observações de formação')).toEqual([`18/11${DADOS.coordenadores[0]!.nome}Registrada pela gestora pedagógica`]);
    // Duas observações no mesmo dia são duas linhas (antes, a data repetida virava uma).
    await userEvent.click(screen.getByRole('button', { name: 'concluir' }));
    expect(linhas('Observações de formação')).toHaveLength(2);
  });

  test('Observações: as observações de formação feitas, as mesmas que o Histórico dá como concluídas (V2 p14)', async () => {
    const user = userEvent.setup();
    const id = DADOS.tarefas.find((t) => t.chave === 'observacao_formacao' && t.concluida_em !== null)!.municipio;
    await abrir(`${R}/municipio/${id}?aba=historico`);
    const concluidas = linhas('Tarefas, as mais recentes primeiro')
      .filter((l) => l.startsWith('Observação de formação'))
      .flatMap((l) => /concluída em (\d\d)\/(\d\d)\/(\d{4})/.exec(l)?.slice(1) ?? [])
      .join(' ');
    expect(concluidas).not.toBe('');
    await user.click(screen.getByRole('tab', { name: 'Observações' }));
    const lidas = linhas('Observações de formação').map((l) => {
      const [, dia, mes, ano] = /^(\d\d)\/(\d\d)(\d{4})?.*(Registrada pela gestora pedagógica|Tarefa concluída na tela Tarefas)$/.exec(l) ?? [];
      return `${dia} ${mes} ${ano ?? '2026'}`;
    });
    expect(lidas.join(' ')).toBe(concluidas);
  });

  test('aba sem registros: "Nenhum registro neste município"', async () => {
    await abrir(`${HORIZONTE}?aba=observacoes`);
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Nenhum registro neste município');
  });

  test('Escutas: a reunião com a situação da ata (decisão 48)', async () => {
    await abrir(`${HORIZONTE}?aba=escutas`);
    const reunioes = linhas('Reuniões de escuta');
    // A última é a semestral de setembro de 2025, de quem já estava no projeto (a Tela 4 conta as escutas desde lá); o
    // dia sai do id do município (Horizonte: 08/09/2025), e não é o mesmo em toda Ficha.
    expect(reunioes).toHaveLength(4);
    expect(reunioes[0]).toMatch(/^04\/12Trimestral.*Ata a registrar até 11\/12\/2026/);
    expect(reunioes[3]).toMatch(/^08\/092025Semestral.*Ata registrada em 10\/09\/2025/);
    expect(reunioes[1]).toMatch(/^22\/09Semestral.*Ata registrada em/);
  });

  test('Escutas: "Encaminhamentos" na linha só com espaço na Z4 (a 1024 px, com 539 px, partia a palavra); senão, no "+"', async () => {
    const cabecalhos = (): (string | null)[] =>
      within(screen.getByRole('table', { name: 'Reuniões de escuta' }))
        .getAllByRole('columnheader')
        .map((c) => c.textContent);
    definirLarguraTela(1024);
    larguraDaZ4(539);
    await abrir(`${HORIZONTE}?aba=escutas`);
    expect(cabecalhos()).toEqual(['Detalhes', 'Data', 'Periodicidade', 'Ata', 'Cronograma confirmado']);
    cleanup();
    definirLarguraTela(1600);
    larguraDaZ4(591);
    await abrir(`${HORIZONTE}?aba=escutas`);
    expect(cabecalhos()).toEqual(['Data', 'Periodicidade', 'Ata', 'Cronograma confirmado', 'Encaminhamentos']);
  });

  test('WCAG 2.4.4: com a reunião de 04/12 esperando a ata, o link diz que registra a ata dela, e não uma reunião nova', () => {
    renderComPerfil('gestora_referencia', ID_HORIZONTE, '?aba=escutas');
    expect(within(screen.getByRole('tabpanel')).getByRole('link', { name: 'Registrar a ata da reunião de 04/12/2026' })).toHaveAttribute(
      'href',
      `${R}/escuta/nova?municipio=${ID_HORIZONTE}`,
    );
  });

  test('N3: chegando por ?aba=escutas, a última ata registrada fica em destaque (L8)', async () => {
    await abrir(`${HORIZONTE}?aba=escutas`);
    const linhasDaTabela = within(screen.getByRole('table', { name: 'Reuniões de escuta' })).getAllByRole('row').slice(1);
    // A de 04/12 ainda não tem ata; a de 22/09 é a última registrada (a semestral de 2025 é a 4ª).
    expect(linhasDaTabela.map((l) => l.classList.contains('linha-destaque'))).toEqual([false, true, false, false]);
    // Não só a borda (WCAG 1.3.1 e 1.4.1): o leitor de tela ouve qual é a linha.
    expect(linhasDaTabela[1]).toHaveTextContent('(última ata registrada)');
  });

  test('N3: o destaque é de quem chega pelo link; clicar na aba Escutas não o acende', async () => {
    const user = userEvent.setup();
    await abrir(HORIZONTE);
    await user.click(screen.getByRole('tab', { name: 'Escutas' }));
    const linhasDaTabela = within(screen.getByRole('table', { name: 'Reuniões de escuta' })).getAllByRole('row').slice(1);
    expect(linhasDaTabela.some((l) => l.classList.contains('linha-destaque'))).toBe(false);
    expect(screen.queryByText('(última ata registrada)')).toBeNull();
  });

  test('Pesquisas: cada resposta, com o ciclo, a média dos itens e a nota', async () => {
    await abrir(`${HORIZONTE}?aba=pesquisas`);
    const respostas = linhas('Respostas à pesquisa');
    expect(respostas).toHaveLength(DADOS.respostas.filter((r) => r.municipio === ID_HORIZONTE).length);
    expect(respostas[0]).toMatch(/^22\/09C3 · 2026\d,\d\d7/);
    expect(respostas.at(-1)).toMatch(/^\d\d\/072025C2 · 2025/);
    // Um link por articulador: a função e o articulador do link distinguem as respostas do mesmo ciclo (V2 p. 7).
    const tabela = screen.getByRole('table', { name: 'Respostas à pesquisa' });
    expect(within(tabela).getByRole('columnheader', { name: 'Quem respondeu' })).toBeInTheDocument();
    const primeira = DADOS.respostas.filter((r) => r.municipio === ID_HORIZONTE).at(-1)!;
    expect(within(tabela).getAllByText(`${primeira.funcao_respondente} · ${primeira.articulador}`).length).toBeGreaterThan(0);
  });

  test('Histórico: todas as cores publicadas e todas as tarefas, com as que deixaram de valer (decisão 57)', async () => {
    await abrir(`${HORIZONTE}?aba=historico`);
    const cores = linhas('Cores publicadas, a mais recente primeiro');
    expect(cores).toHaveLength(DADOS.decisoes.filter((d) => d.municipio === ID_HORIZONTE).length);
    expect(cores[0]).toBe('02/12C4 · 2026● VermelhoComitê extraordinário confirmou o vermelho na hora—');
    expect(cores[1]).toBe('30/11C4 · 2026● VermelhoVermelho na hora, sem esperar o Comitê—');
    expect(linhas('Tarefas, as mais recentes primeiro').find((t) => t.startsWith('Contato com a Secretaria'))).toMatch(/concluída em 01\/12\/2026/);
    // O selo leva só a palavra, e a data vai embaixo dele: a pílula não quebra em duas linhas na coluna de 128 px.
    const linha = within(screen.getByRole('table', { name: 'Tarefas, as mais recentes primeiro' }))
      .getAllByRole('row')
      .find((l) => l.textContent?.startsWith('Contato com a Secretaria'))!;
    expect(within(linha).getByText('concluída')).toBeInTheDocument();
    expect(within(linha).getByText('em 01/12/2026')).toBeInTheDocument();
  });

  test('duas decisões do Comitê no mesmo dia: duas linhas, sem chave repetida, e expandir abre só uma', async () => {
    const erro = vi.spyOn(console, 'error');
    const id = idDe(HISTORIAS_SEMAFORO.alterada_pelo_comite);
    const doMunicipio = DADOS.decisoes.filter((d) => d.municipio === id);
    const dados: DadosSemaforo = { ...DADOS, decisoes: [...DADOS.decisoes, { ...doMunicipio.at(-1)! }] };
    definirLarguraTela(360);
    await abrir(`${R}/municipio/${id}?aba=historico`, dados);
    const tabela = screen.getByRole('table', { name: 'Cores publicadas, a mais recente primeiro' });
    expect(linhas('Cores publicadas, a mais recente primeiro')).toHaveLength(doMunicipio.length + 1);
    await userEvent.click(within(tabela).getAllByRole('button', { name: /^Expandir linha de decisão/ })[0]!);
    expect(tabela.querySelectorAll('.ant-table-expanded-row')).toHaveLength(1);
    // O balão do ponto atual lista as duas.
    act(() => within(screen.getByRole('list', { name: LINHA })).getAllByRole('button').at(-1)!.focus());
    expect(document.querySelectorAll('[data-balao] li')).toHaveLength(2);
    expect(erro.mock.calls.flat().join(' ')).not.toMatch(/same key/);
    erro.mockRestore();
  });

  test('Histórico: a série quinzenal encerrada ao sair do vermelho fica, com a data (pergunta 13 e decisão 57)', async () => {
    const id = DADOS.tarefas.find((t) => t.encerramento?.motivo === 'serie_encerrada')!.municipio;
    await abrir(`${R}/municipio/${id}?aba=historico`);
    expect(linhas('Tarefas, as mais recentes primeiro').some((t) => /série encerrada em \d\d\/\d\d\/\d{4}/.test(t))).toBe(true);
  });
});

describe('Ficha do município — Z5, resposta à cor (T2-10, T2-11, N14)', { timeout: 60000 }, () => {
  test('no vermelho: "Resposta ao vermelho", as tarefas com o prazo-regra e o selo, o que se repete e o plano de ação', async () => {
    await abrir(HORIZONTE);
    const z5 = screen.getByRole('region', { name: 'Resposta ao vermelho' });
    const itens = within(z5).getAllByRole('listitem').map((li) => li.textContent);
    expect(itens).toEqual([
      // A vírgula só para o leitor de tela, entre a regra do prazo e a situação.
      // T2-10 e d3 p14: "Contato com a Secretaria · 48 h" (plano, pergunta 3), e os dias corridos.
      'Contato com a Secretaria · 48 h,concluída',
      'Reunião com a Secretaria · 5 dias,vence hoje',
      'Plano de ação · 15 dias,no prazo',
      'Devolutiva · 30 dias,no prazo',
      // Na ordem do desenho (p3 Z5), com o adjetivo; a reunião de escuta trimestral é a 7ª da crítica (T2-10).
      'Acompanhamento quinzenal,a cada 15 dias',
      'Visita técnica · no semestre,no prazo',
      'Reunião de escuta trimestral,a cada 3 meses',
    ]);
    expect(within(z5).getByRole('link', { name: 'Abrir plano de ação' })).toHaveAttribute('href', `${HORIZONTE}/plano-acao`);
  });

  test('a tarefa com o prazo passado e em aberto fica "vencida"', async () => {
    await abrir(HORIZONTE, { ...DADOS, data_referencia: '2026-12-08' });
    const itens = within(screen.getByRole('region', { name: 'Resposta ao vermelho' })).getAllByRole('listitem');
    expect(itens.find((li) => li.textContent?.startsWith('Reunião com a Secretaria · 5 dias'))).toHaveTextContent('vencida');
  });

  test.each([
    [
      HISTORIAS_SEMAFORO.em_recuperacao,
      'Resposta ao amarelo',
      [
        'Contato com o articulador · 10 dias úteis,concluída',
        'Acompanhar o caso no Comitê · até o próximo Comitê,no prazo',
        'Observação de formação · no ciclo (75 dias),no prazo',
        'Reunião de escuta trimestral,a cada 3 meses',
      ],
    ],
    [HISTORIAS_SEMAFORO.alterada_pelo_comite, 'Resposta ao verde', ['Enviar a pesquisa do ciclo,a cada ciclo (75 dias)', 'Reunião de escuta semestral,a cada 6 meses']],
  ])('D7: no amarelo e no verde, o mesmo cartão com o título da cor (%o)', async (historia, titulo, itens) => {
    await abrir(`${R}/municipio/${idDe(historia)}`);
    const z5 = screen.getByRole('region', { name: titulo });
    expect(within(z5).getAllByRole('listitem').map((li) => li.textContent)).toEqual(itens);
  });

  test('sem vermelho na história, não há plano de ação a abrir', async () => {
    await abrir(`${R}/municipio/${idDe(HISTORIAS_SEMAFORO.alterada_pelo_comite)}`);
    expect(screen.queryByRole('link', { name: 'Abrir plano de ação' })).toBeNull();
  });

  test('N14: "Abrir plano de ação" leva à consulta do plano (X-06), com o prazo do plano e a volta para a Ficha', async () => {
    const user = userEvent.setup();
    await abrir(HORIZONTE);
    await user.click(screen.getByRole('link', { name: 'Abrir plano de ação' }));
    await screen.findByRole('heading', { level: 1, name: 'Plano de ação' });
    const plano = screen.getByRole('region', { name: 'Plano de ação · Horizonte-CE' });
    // D3 p14: 15 dias corridos desde o vermelho na hora de 30/11.
    expect(plano).toHaveTextContent('Prazo para pactuar o plano: 15/12/2026 no prazo');
    expect(plano).toHaveTextContent('Nenhum plano cadastrado.');
    // Quem cadastra são as gestoras (d3 p14): a Ficha aberta pelo endereço é a da gestora de referência.
    expect(screen.getByRole('region', { name: 'Cadastrar o plano' })).toBeInTheDocument();
    expect(within(plano).queryByRole('table')).toBeNull();
    // Pedido do dono (07/12): sem a linha "Sem desenho no PDF".
    expect(screen.queryByText(/Sem desenho no PDF/)).toBeNull();
    // O aviso de quem vê é o do plano (d3 p14: as gestoras registram), fora do painel, como na Ficha (A11).
    expect(screen.getByText(QUEM_VE.planoAcao.aviso).closest('.sem-painel')).toBeNull();
    expect(screen.queryByText(/entra no Marco/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Municípios' })).toHaveAttribute('aria-current', 'true');
    await user.click(screen.getByRole('link', { name: 'Ficha de Horizonte-CE' }));
    await screen.findByRole('heading', { level: 1, name: 'Ficha do município' });
  });
});

describe('Ficha do município — o resto da tela', { timeout: 60000 }, () => {
  test('G8: "Como ler esta tela" com os 5 itens e o "Por que assim" da p3', async () => {
    await abrir(HORIZONTE);
    const comoLer = screen.getByText('Como ler esta tela').closest('details')!;
    expect(within(comoLer).getAllByRole('listitem').map((li) => li.querySelector('strong')?.textContent)).toEqual([
      'Quem é o município:',
      'De onde vem:',
      'Por que tem esta cor:',
      'O que já aconteceu:',
      'O que está sendo feito:',
    ]);
    // O texto da p3, sem nada a mais (a nota da decisão 50 fica à parte).
    expect(within(comoLer).getAllByRole('listitem')[3]).toHaveTextContent(
      /^4O que já aconteceu: abas com ocorrências, escutas, observações e pesquisas\. A aba do momento reservado só aparece para quem tem permissão\.$/,
    );
    expect(comoLer).toHaveTextContent('A ficha é lida de cima para baixo como uma história');
  });

  test('A11: o aviso de quem vê na versão real e o "Voltar" ficam fora do painel do desenho, e o "Como ler" não vai para o PDF', async () => {
    await abrir(HORIZONTE);
    const aviso = screen.getByText(QUEM_VE.municipio.aviso);
    expect(aviso.closest('.sem-painel')).toBeNull();
    expect(screen.getByRole('link', { name: 'Voltar ao painel da gestora' }).closest('.sem-painel')).toBeNull();
    expect(screen.getByText('Como ler esta tela').closest('.print\\:hidden')).not.toBeNull();
  });

  test('a 360 px, as larguras fixas de cada tabela cabem nos 310 px do histórico', async () => {
    definirLarguraTela(360);
    for (const aba of ['ocorrencias', 'escutas', 'pesquisas', 'historico']) {
      const { unmount } = renderTelaSemaforo(`${HORIZONTE}?aba=${aba}`, DADOS);
      await screen.findByRole('heading', { level: 1, name: 'Ficha do município' });
      for (const tabela of screen.getAllByRole('table')) {
        const fixas = [...tabela.querySelectorAll('colgroup col')].reduce((soma, col) => soma + (parseFloat((col as HTMLElement).style.width) || 0), 0);
        expect(fixas, `${aba}: ${tabela.querySelector('caption')?.textContent ?? ''}`).toBeLessThanOrEqual(310);
      }
      unmount();
    }
  });

  test('município que não existe: avisa e volta à porta do perfil (a gestora de referência, no endereço aberto direto)', async () => {
    await abrir(`${R}/municipio/99999`);
    expect(screen.getByText('Município não encontrado.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voltar ao painel da gestora' })).toHaveAttribute('href', `${R}/gestora`);
  });
});

/** A ficha abre de várias telas; o link de volta leva à tela de onde ela foi aberta, com o endereço completo. */
describe('Ficha do município: voltar para a tela de origem', { timeout: 60000 }, () => {
  const GESTORA = DADOS.municipios.find((m) => m.id === ID_HORIZONTE)!.gestora_referencia;
  type Usuario = ReturnType<typeof userEvent.setup>;
  const verOsVermelhos = async (user: Usuario): Promise<void> =>
    user.click(await screen.findByRole('button', { name: /^ver (os \d+ municípios|o município) em vermelho$/ }));
  const ORIGENS: readonly [string, string, ((user: Usuario) => Promise<void>) | null][] = [
    [`${R}/comite`, 'Voltar ao Comitê', null],
    [`${R}/gestora?gestora=${GESTORA}`, 'Voltar ao painel da gestora', null],
    // Tela 4: os nomes ficam na lista dos vermelhos ("ver os N"), no agrupamento por município e nas tabelas.
    [`${R}/indicadores`, 'Voltar aos indicadores para a SPE', verOsVermelhos],
    // O Mapa não leva à Ficha; o coordenador, o Relacionamento e o articulador não a abrem (D5): o Registrar da gestora, sim.
    [`${R}/escuta/nova?municipio=${ID_HORIZONTE}`, 'Voltar ao registro da reunião de escuta', null],
    // Tela 11: a SPE volta à aba de onde abriu a Ficha, e não ao Comitê.
    [`${R}/configuracoes/cadastro`, 'Voltar ao cadastro único', null],
    [`${R}/configuracoes/auditoria`, 'Voltar à auditoria', null],
  ];

  test.each(ORIGENS)('aberta de %s: "%s"', async (origem, rotulo, preparar) => {
    const user = userEvent.setup();
    renderTelaSemaforo(origem, DADOS);
    if (preparar) await preparar(user);
    const links = await screen.findAllByRole('link');
    const daFicha = links.find((l) => /^\/integra\/semaforo\/municipio\/\d+$/.test(l.getAttribute('href') ?? ''));
    expect(daFicha, 'a tela não tem link para a ficha').toBeDefined();
    await user.click(daFicha!);
    await screen.findByRole('heading', { level: 1, name: 'Ficha do município' });
    const voltar = screen.getAllByRole('link', { name: rotulo });
    expect(voltar.length).toBeGreaterThan(0);
    // O Comitê volta também ao município da decisão de onde a Ficha abriu (N4: o foco vai ao cartão dele).
    const municipio = /\d+$/.exec(daFicha!.getAttribute('href')!)![0];
    const volta = rotulo === 'Voltar ao Comitê' ? `${origem}?municipio=${municipio}` : origem;
    for (const v of voltar) expect(v).toHaveAttribute('href', volta);
    if (rotulo !== 'Voltar ao Comitê') expect(screen.queryByRole('link', { name: 'Voltar ao Comitê' })).toBeNull();
  });

  test('trocar de aba não perde a tela de origem', async () => {
    const user = userEvent.setup();
    renderTelaSemaforo(`${R}/indicadores`, DADOS);
    await verOsVermelhos(user);
    const daFicha = (await screen.findAllByRole('link')).find((l) => /^\/integra\/semaforo\/municipio\/\d+$/.test(l.getAttribute('href') ?? ''))!;
    await user.click(daFicha);
    await user.click(await screen.findByRole('tab', { name: 'Escutas' }));
    expect(screen.getByRole('link', { name: 'Voltar aos indicadores para a SPE' })).toHaveAttribute('href', `${R}/indicadores`);
  });

  test('ida e volta pelo plano de ação não perde a tela de origem', async () => {
    const user = userEvent.setup();
    const origem = `${R}/gestora?gestora=${GESTORA}`;
    renderTelaSemaforo(origem, DADOS);
    const daFicha = (await screen.findAllByRole('link')).find((l) => l.getAttribute('href') === HORIZONTE)!;
    await user.click(daFicha);
    await user.click(await screen.findByRole('link', { name: 'Abrir plano de ação' }));
    await user.click(await screen.findByRole('link', { name: 'Ficha de Horizonte-CE' }));
    await screen.findByRole('heading', { level: 1, name: 'Ficha do município' });
    expect(screen.getByRole('link', { name: 'Voltar ao painel da gestora' })).toHaveAttribute('href', origem);
  });

  test.each([
    ['spe', 'Voltar ao Comitê', `${R}/comite`],
    ['gestora_referencia', 'Voltar ao painel da gestora', `${R}/gestora`],
  ] as const)('aberta direto pelo endereço (sem origem), com o perfil %s: "%s", a porta do perfil', (perfil, rotulo, para) => {
    expect(voltarDaFicha(null, perfilPorChave(perfil).porta)).toEqual({ para, rotulo });
  });

  test('a porta que não está na lista de telas de origem volta ao Comitê', () => {
    expect(voltarDaFicha(null, 'porta-sem-rotulo')).toEqual({ para: `${R}/comite`, rotulo: 'Voltar ao Comitê' });
  });
});

describe('Ficha do município — a gestora que não é a de referência acompanha (decisão de 04/12, C1)', { timeout: 60000 }, () => {
  /** A gestora padrão da demonstração (a da sessão sem escolha) e um município de outra gestora. */
  const GESTORA_A = gestoraDaDemonstracao(DADOS, null)!;
  const ID_DE_B = idDe(HISTORIAS_SEMAFORO.vermelho_aguarda_comite);
  const GESTORA_B = DADOS.municipios.find((m) => m.id === ID_DE_B)!.gestora_referencia;
  const NOME_DE_B = DADOS.pessoas.find((p) => p.id === GESTORA_B)!.nome;
  const AVISO = /Você acompanha este município/;

  /** O município de B com um momento reservado na última reunião, a ocorrência dele e uma ocorrência comum. */
  function comReservadoEmB(): DadosSemaforo {
    const ultima = DADOS.reunioes.filter((r) => r.municipio === ID_DE_B).sort((a, b) => b.data.localeCompare(a.data))[0]!;
    return {
      ...DADOS,
      reunioes: DADOS.reunioes.map((r) =>
        r === ultima
          ? { ...r, reservado: { registrado_em: r.data, percepcoes: 'Percepção confidencial do articulador.', ocorrencias: [{ descricao: 'Queixa confidencial.', tipo: 'leve' as const }] } }
          : r,
      ),
      ocorrencias: [
        ...DADOS.ocorrencias,
        { id: 9201, municipio: ID_DE_B, data: '2026-12-03', registrada_em: '2026-12-03T10:00:00-03:00', respondida_em: null, origem: 'momento_reservado', tipo: 'leve' },
        {
          id: 9202,
          municipio: ID_DE_B,
          data: '2026-12-02',
          registrada_em: '2026-12-02T09:00:00-03:00',
          respondida_em: null,
          origem: 'fluxo_unico',
          tipo: 'leve',
          descricao: 'Ocorrência comum do município.',
          status: 'aberta',
        },
      ],
    };
  }

  /** A Ficha com a gestora de referência da sessão escolhida (`gestora`: o id; `null`, a padrão). */
  function renderComGestora(id: number, gestora: string | null, busca = '', dados = comReservadoEmB()): void {
    render(
      <MemoryRouter initialEntries={[`/ficha/${id}${busca}`]}>
        <SemaforoDemoProvider dados={dados}>
          <PerfilContext.Provider
            value={{ perfil: perfilPorChave('gestora_referencia'), escolher: () => undefined, gestoraDaDemo: gestora, escolherGestora: () => undefined }}
          >
            <Routes>
              <Route path="/ficha/:id" element={<FichaMunicipio />} />
            </Routes>
          </PerfilContext.Provider>
        </SemaforoDemoProvider>
      </MemoryRouter>,
    );
  }

  test('os dados de teste: o município é de outra gestora, com reunião registrada', () => {
    expect(GESTORA_B).not.toBe(GESTORA_A.id);
    expect(DADOS.reunioes.some((r) => r.municipio === ID_DE_B)).toBe(true);
  });

  test('a gestora A na Ficha do município de B: sem o momento reservado, sem as ações e sem registrar; com o aviso', async () => {
    const user = userEvent.setup();
    larguraDaZ4(842);
    renderComGestora(ID_DE_B, null, '?aba=reservado');
    // O aviso diz quem é a gestora de referência.
    const aviso = screen.getByRole('note');
    expect(aviso).toHaveTextContent(AVISO);
    expect(aviso).toHaveTextContent(`Gestora de referência: ${NOME_DE_B}.`);
    // A lista inteira da decisão de 04/12 (item 2): o que fica só com a gestora de referência.
    expect(aviso).toHaveTextContent(
      'Você acompanha este município: o momento reservado, a reunião de escuta, as tarefas, os alertas, o envio da pesquisa e o tratamento das ocorrências ficam com ela.',
    );
    // Sem a aba do momento reservado (pedida pelo endereço, abre Ocorrências).
    const abas = within(screen.getByRole('tablist')).getAllByRole('tab').map((a) => a.textContent?.trim());
    expect(abas).toEqual(['Ocorrências', 'Escutas', 'Observações', 'Pesquisas', 'Histórico']);
    expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Ocorrências');
    // As ocorrências, sem a que veio do momento reservado e sem a coluna "Ações da gestora".
    const ocorrencias = linhas('Ocorrências');
    expect(ocorrencias.some((l) => l.includes('Ocorrência comum do município.'))).toBe(true);
    expect(ocorrencias.some((l) => l.includes('Momento reservado') || l.includes('confidencial'))).toBe(false);
    await user.click(screen.getByRole('button', { name: /^Expandir linha de ocorrência de 02\/12\/2026/ }));
    expect(screen.getByText('Ocorrência comum do município.', { selector: 'tr.ant-table-expanded-row *' })).toBeInTheDocument();
    expect(screen.queryByText('Ações da gestora')).toBeNull();
    // Os indicadores e o histórico continuam.
    expect(screen.getByRole('heading', { name: /Os 5 indicadores do ciclo/ })).toBeInTheDocument();
    // Em nenhum lugar, o texto do momento reservado.
    expect(screen.queryByText(/Percepção confidencial|Queixa confidencial/)).toBeNull();
    // A escuta: só "Ver", nunca "Registrar".
    await user.click(screen.getByRole('tab', { name: 'Escutas' }));
    const painel = screen.getByRole('tabpanel');
    expect(within(painel).getByRole('link', { name: 'Ver a reunião de escuta' })).toHaveAttribute('href', `${R}/escuta/nova?municipio=${ID_DE_B}`);
    expect(within(painel).queryByRole('link', { name: /^Registrar/ })).toBeNull();
    await user.click(screen.getByRole('tab', { name: 'Histórico' }));
    expect(within(screen.getByRole('tabpanel')).getByRole('heading', { name: 'Cores publicadas' })).toBeInTheDocument();
  });

  test('a gestora B, a de referência, no mesmo município: o momento reservado, as ações e o registro, sem o aviso', async () => {
    const user = userEvent.setup();
    larguraDaZ4(842);
    renderComGestora(ID_DE_B, String(GESTORA_B), '?aba=reservado');
    expect(screen.queryByText(AVISO)).toBeNull();
    expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Momento reservado');
    expect(screen.getByText('Percepção confidencial do articulador.')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Ocorrências' }));
    expect(linhas('Ocorrências').some((l) => l.includes('Momento reservado'))).toBe(true);
    await user.click(screen.getByRole('button', { name: /^Expandir linha de ocorrência de 02\/12\/2026/ }));
    expect(screen.getByText('Ações da gestora')).toBeInTheDocument();
  });

  test('a gestora A no município dela: tudo aparece, sem o aviso', () => {
    renderComGestora(ID_HORIZONTE, null, '?aba=reservado', COM_RESERVADA);
    expect(screen.queryByText(AVISO)).toBeNull();
    expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Momento reservado');
  });

  test.each(['spe', 'lider', 'pedagogica'] as const)('%s não recebe o aviso de quem acompanha', (perfil) => {
    renderComPerfil(perfil, ID_DE_B, '', comReservadoEmB());
    expect(screen.queryByText(AVISO)).toBeNull();
  });
});
