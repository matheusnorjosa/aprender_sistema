/**
 * Peças comuns do desenho V3 do Semáforo (especificação de fidelidade, L1 a L10 e G8): o texto exato do desenho, o
 * nome acessível e o estado de cada peça.
 */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';

import { definirLarguraTela } from '../../../../test/larguraTela';
import { VISUAL_SEMAFORO } from '../../visual';
import { Mudanca } from '../componentes/PecasDoAcompanhamento';
import {
  AbaConfidencial,
  BotaoPrincipal,
  BotaoSecundario,
  CartaoZona,
  ComoLerEstaTela,
  Exportar,
  LinhaDeFiltros,
  PilulaCor,
  SeloNeutro,
  SeloPrazo,
  Tendencia,
  VerTabela,
} from '../componentes/PecasDoDesenho';

/** A cor computada (rgb) de um hex, como o jsdom devolve no `style`. */
function rgb(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgb(${r}, ${g}, ${b})`;
}

describe('L1 — cor sempre com nome e ícone', () => {
  test.each([
    ['verde', '● Verde', 'verde'],
    ['amarelo', '● Amarelo', 'amarelo'],
    ['vermelho', '● Vermelho', 'vermelho'],
    ['sem_dado', '— Sem dado', 'neutro'],
  ] as const)('%s: "%s", com o "●" (ou "—") fora do nome lido', (cor, texto, tom) => {
    render(<PilulaCor cor={cor} />);
    const pilula = screen.getByText(texto.slice(2));
    expect(pilula.closest('.sem-selo')).toHaveTextContent(texto);
    expect(within(pilula.closest('.sem-selo') as HTMLElement).getByText(texto[0]!)).toHaveAttribute('aria-hidden', 'true');
    expect(pilula.closest('.sem-selo')).toHaveStyle({ background: rgb(VISUAL_SEMAFORO.tons[tom].fundo), color: rgb(VISUAL_SEMAFORO.tons[tom].texto) });
  });

  test('o nome pode trazer a contagem ("● Verde 38")', () => {
    render(<PilulaCor cor="verde">Verde 38</PilulaCor>);
    expect(screen.getByText('Verde 38').closest('.sem-selo')).toHaveTextContent('● Verde 38');
  });

  test('d3 p10: o "Pendente" tem ícone próprio (◷), não o "—" do sem dado, no mesmo cinza', () => {
    render(<PilulaCor cor="sem_dado" pendente />);
    const pilula = screen.getByText('Pendente').closest('.sem-selo') as HTMLElement;
    expect(pilula).toHaveTextContent('◷ Pendente');
    expect(pilula).not.toHaveTextContent('—');
    expect(within(pilula).getByText('◷')).toHaveAttribute('aria-hidden', 'true');
    expect(pilula).toHaveStyle({ background: rgb(VISUAL_SEMAFORO.tons.neutro.fundo), color: rgb(VISUAL_SEMAFORO.tons.neutro.texto) });
  });
});

describe('L2 — tendência', () => {
  test.each([
    ['piorou', '▼ piorou', 'vermelho'],
    ['melhorou', '▲ melhorou', 'verde'],
    ['recuperacao', 'em recuperação', 'amarelo'],
  ] as const)('%s: "%s" na pílula da cor', (tipo, texto, tom) => {
    const { container } = render(<Tendencia tipo={tipo} />);
    const selo = container.querySelector('.sem-selo')!;
    expect(selo).toHaveTextContent(texto);
    expect(selo).toHaveStyle({ background: rgb(VISUAL_SEMAFORO.tons[tom].fundo) });
  });

  test('comparação no selo cinza: "▼ era 3,8", lido como "piorou, era 3,8" (▼ é piorou mesmo quando o número subiu)', () => {
    const { container } = render(<Tendencia tipo="piorou" era="3,8" />);
    const selo = container.querySelector('.sem-selo')!;
    expect(selo).toHaveStyle({ background: rgb(VISUAL_SEMAFORO.tons.neutro.fundo) });
    expect(selo.textContent).toBe('▼piorou, era 3,8');
    expect(within(selo as HTMLElement).getByText('▼')).toHaveAttribute('aria-hidden', 'true');
    expect(within(selo as HTMLElement).getByText('piorou,')).toHaveClass('sr-only');
  });

  test('"= era 91%" é lido como "sem mudança, era 91%"', () => {
    const { container } = render(<Tendencia tipo="igual" era="91%" />);
    expect(container.querySelector('.sem-selo')!.textContent).toBe('=sem mudança, era 91%');
  });

  // Decisão do dono de 03/12 e L2 da especificação: a mudança desde o ciclo anterior (Comitê, Ficha, Painel da gestora e
  // Indicadores) é a pílula "▼ piorou" (vermelha) ou "▲ melhorou" (verde), em minúscula, seguida de "era <cor>".
  test.each([
    ['amarelo', 'vermelho', '▼ piorou', 'vermelho', 'era amarelo'],
    ['vermelho', 'verde', '▲ melhorou', 'verde', 'era vermelho'],
  ] as const)('mudança de %s para %s: a pílula "%s" (%s) e "%s"', (anterior, atual, pilula, tom, era) => {
    const { container } = render(<Mudanca anterior={anterior} atual={atual} />);
    const mudanca = container.firstElementChild as HTMLElement;
    expect(mudanca).toHaveTextContent(`${pilula} ${era}`);
    const selo = mudanca.querySelector('.sem-selo') as HTMLElement;
    expect(selo).toHaveTextContent(pilula);
    expect(selo).toHaveStyle({ background: rgb(VISUAL_SEMAFORO.tons[tom].fundo), color: rgb(VISUAL_SEMAFORO.tons[tom].texto) });
    expect(within(selo).getByText(pilula.slice(0, 1))).toHaveAttribute('aria-hidden', 'true');
  });

  test('sem mudança: na cor do texto, sem seta', () => {
    const { container } = render(<Mudanca anterior="verde" atual="verde" />);
    const mudanca = container.firstElementChild as HTMLElement;
    expect(mudanca).toHaveTextContent('Sem mudança');
    expect(mudanca.style.color).toBe('');
  });
});

describe('L3 — situação do prazo', () => {
  test.each([
    ['no_prazo', 'no prazo', 'verde'],
    ['vence_hoje', 'vence hoje', 'amarelo'],
    ['vencida', 'vencida', 'vermelho'],
    ['concluida', 'concluída', 'neutro'],
  ] as const)('%s: "%s"', (situacao, texto, tom) => {
    render(<SeloPrazo situacao={situacao} />);
    expect(screen.getByText(texto)).toHaveStyle({ background: rgb(VISUAL_SEMAFORO.tons[tom].fundo) });
  });

  test('o texto do selo pode vir do desenho ("contato 48 h vence hoje"); o recorrente vem em cinza', () => {
    render(
      <>
        <SeloPrazo situacao="vence_hoje">contato 48 h vence hoje</SeloPrazo>
        <SeloNeutro>a cada 15 dias</SeloNeutro>
      </>,
    );
    expect(screen.getByText('contato 48 h vence hoje')).toHaveStyle({ background: rgb(VISUAL_SEMAFORO.tons.amarelo.fundo) });
    expect(screen.getByText('a cada 15 dias')).toHaveStyle({ background: rgb(VISUAL_SEMAFORO.tons.neutro.fundo) });
  });
});

describe('L4 — sempre presentes', () => {
  test('filtros no topo: rótulo à esquerda e a lista; a escolha avisa a tela', async () => {
    const user = userEvent.setup();
    const aoMudar = vi.fn();
    render(
      <LinhaDeFiltros
        filtros={[
          { id: 'f-gestora', rotulo: 'Gestora de referência', valor: '', opcoes: [['', 'Todas'], ['7', 'Gestora 7']], aoMudar },
          { id: 'f-uf', rotulo: 'UF', valor: '', opcoes: [['', 'Todas'], ['CE', 'CE']], aoMudar: vi.fn(), classe: 'sm:max-w-[9rem]' },
        ]}
      >
        <span>à direita</span>
      </LinhaDeFiltros>,
    );
    await user.selectOptions(screen.getByLabelText('Gestora de referência'), '7');
    expect(aoMudar).toHaveBeenCalledWith('7');
    expect(screen.getByLabelText('UF')).toHaveValue('');
    // A largura é de cada filtro: a lista de nomes longos tem limite; a do Período, não.
    expect(screen.getByLabelText('UF')).toHaveClass('sm:max-w-[9rem]');
    expect(screen.getByLabelText('Gestora de referência')).not.toHaveClass('sm:max-w-[9rem]');
    expect(screen.getByText('à direita')).toBeInTheDocument();
  });

  test('"Exportar: PDF · planilha", com PDF e planilha como links de texto', async () => {
    const user = userEvent.setup();
    const aoBaixarPlanilha = vi.fn();
    const { container } = render(<Exportar aoBaixarPlanilha={aoBaixarPlanilha} />);
    expect(container).toHaveTextContent('Exportar: PDF · planilha');
    await user.click(screen.getByRole('button', { name: 'planilha' }));
    expect(aoBaixarPlanilha).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'PDF' })).toHaveClass('sem-link');
  });

  test('"Ver tabela" abre a tabela na mesma tela, com aria-expanded', async () => {
    const user = userEvent.setup();
    render(
      <VerTabela>
        <table aria-label="Ranking">
          <tbody>
            <tr>
              <td>1</td>
            </tr>
          </tbody>
        </table>
      </VerTabela>,
    );
    const botao = screen.getByRole('button', { name: 'Ver tabela' });
    expect(botao).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('table', { name: 'Ranking' })).toBeNull();
    await user.click(botao);
    expect(botao).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('table', { name: 'Ranking' })).toBeInTheDocument();
  });

  test('confidencial com cadeado: o cadeado de traço fora do nome lido e o texto em vermelho', () => {
    render(<AbaConfidencial>Momento reservado · confidencial</AbaConfidencial>);
    const texto = screen.getByText('Momento reservado · confidencial');
    expect(texto.parentElement).toHaveStyle({ color: rgb(VISUAL_SEMAFORO.tons.vermelho.texto) });
    // O ícone do antd herda a cor do texto (o emoji 🔒 sai dourado e destoa do vermelho).
    expect(texto.parentElement!.querySelector('.anticon-lock')).toHaveAttribute('aria-hidden', 'true');
  });
});

describe('G5 e L7 — zona e botões', () => {
  test('a zona é uma seção com o título em h2, a bolinha numerada e, em destaque, borda de 2 px', () => {
    render(
      <CartaoZona numero={6} titulo="Decisão · Município A" destaque="verde">
        <p>conteúdo</p>
      </CartaoZona>,
    );
    const zona = screen.getByRole('region', { name: 'Decisão · Município A' });
    expect(within(zona).getByRole('heading', { level: 2, name: 'Decisão · Município A' })).toBeInTheDocument();
    expect(within(zona).getByText('6')).toHaveAttribute('aria-hidden', 'true');
    expect(zona).toHaveStyle({ borderWidth: '2px', borderColor: rgb(VISUAL_SEMAFORO.destaque) });
  });

  test('a zona de risco tem a borda no vermelho do desenho (o da bolinha), não no vinho do texto da pílula', () => {
    render(
      <CartaoZona numero={5} titulo="Resposta ao vermelho" destaque="vermelho">
        x
      </CartaoZona>,
    );
    expect(screen.getByRole('region', { name: 'Resposta ao vermelho' })).toHaveStyle({ borderColor: rgb(VISUAL_SEMAFORO.bolinhaVermelha) });
  });

  test('D7: a zona do amarelo tem a borda âmbar (3,59:1 no branco, WCAG 1.4.11), não o marrom do texto da pílula', () => {
    render(
      <CartaoZona numero={5} titulo="Resposta ao amarelo" destaque="ambar">
        x
      </CartaoZona>,
    );
    expect(screen.getByRole('region', { name: 'Resposta ao amarelo' })).toHaveStyle({ borderColor: rgb('#b37d00') });
  });

  test('L4b na zona: o controle logo depois do título, o "Ver tabela" na ponta da linha e a tabela no fim do cartão', async () => {
    const user = userEvent.setup();
    render(
      <CartaoZona numero={3} titulo="Cores da rede por ciclo" acao={<button type="button">Média</button>} tabela={<table aria-label="Cores por ciclo" />}>
        <p>gráfico</p>
      </CartaoZona>,
    );
    const zona = screen.getByRole('region', { name: 'Cores da rede por ciclo' });
    const titulo = within(zona).getByRole('heading', { level: 2 });
    const ver = within(zona).getByRole('button', { name: 'Ver tabela' });
    // Na mesma linha do título: o controle e o "Ver tabela".
    expect(titulo.parentElement).toContainElement(within(zona).getByRole('button', { name: 'Média' }));
    expect(titulo.parentElement).toContainElement(ver);
    expect(ver).toHaveAttribute('aria-expanded', 'false');
    expect(within(zona).queryByRole('table')).toBeNull();
    await user.click(ver);
    const tabela = within(zona).getByRole('table', { name: 'Cores por ciclo' });
    expect(ver).toHaveAttribute('aria-controls', tabela.parentElement!.id);
    // A tabela vem depois do gráfico.
    expect(within(zona).getByText('gráfico').compareDocumentPosition(tabela) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test('L4b na zona: abrir a tabela leva o foco a ela (a tela rola até lá); fechar deixa o foco no botão; no papel, o botão some', async () => {
    const user = userEvent.setup();
    render(
      <CartaoZona titulo="Satisfação média por" tabela={<table aria-label="Ranking" />}>
        <p>gráfico</p>
      </CartaoZona>,
    );
    const ver = screen.getByRole('button', { name: 'Ver tabela' });
    expect(ver).toHaveClass('print:hidden');
    await user.click(ver);
    const recipiente = screen.getByRole('table', { name: 'Ranking' }).parentElement!;
    expect(recipiente).toHaveFocus();
    expect(recipiente).toHaveAttribute('tabindex', '-1');
    await user.click(ver);
    expect(ver).toHaveFocus();
    expect(ver).toHaveAttribute('aria-expanded', 'false');
  });

  test('L4b na zona: Esc dentro da tabela a fecha e devolve o foco ao "Ver tabela" (sem voltar link a link)', async () => {
    const user = userEvent.setup();
    render(
      <CartaoZona
        titulo="Satisfação média por"
        tabela={
          <table aria-label="Ranking">
            <tbody>
              <tr>
                <td>
                  <a href="#horizonte">Horizonte-CE</a>
                </td>
              </tr>
            </tbody>
          </table>
        }
      >
        <p>gráfico</p>
      </CartaoZona>,
    );
    const ver = screen.getByRole('button', { name: 'Ver tabela' });
    await user.click(ver);
    await user.tab();
    expect(screen.getByRole('link', { name: 'Horizonte-CE' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(ver).toHaveFocus();
    expect(ver).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('table', { name: 'Ranking' })).toBeNull();
  });

  test('a zona de risco com borda rosada (p7 Z5) leva a bolinha vermelha', () => {
    render(
      <CartaoZona numero={5} titulo="Resposta aos vermelhos" destaque="rosa">
        x
      </CartaoZona>,
    );
    const zona = screen.getByRole('region', { name: 'Resposta aos vermelhos' });
    expect(zona).toHaveStyle({ borderWidth: '2px', borderColor: rgb('#f6d5d3') });
    expect(within(zona).getByText('5')).toHaveStyle({ background: rgb(VISUAL_SEMAFORO.bolinhaVermelha) });
  });

  test('a zona comum tem borda de 1 px na cor do desenho', () => {
    render(<CartaoZona titulo="Pendências">x</CartaoZona>);
    expect(screen.getByRole('region', { name: 'Pendências' })).toHaveStyle({ borderWidth: '1px', borderColor: rgb(VISUAL_SEMAFORO.borda) });
  });

  test('botão principal e secundário, de 40 px', () => {
    render(
      <>
        <BotaoPrincipal>Confirmar cor</BotaoPrincipal>
        <BotaoSecundario>Registrar</BotaoSecundario>
      </>,
    );
    expect(screen.getByRole('button', { name: 'Confirmar cor' })).toHaveClass('ant-btn-primary', 'ant-btn-lg');
    expect(screen.getByRole('button', { name: 'Registrar' })).toHaveClass('ant-btn-lg');
    expect(screen.getByRole('button', { name: 'Registrar' })).not.toHaveClass('ant-btn-primary');
    // O texto dos dois em semi-negrito, como no desenho ("Exportar ficha (PDF)", p3 Z1).
    expect(screen.getByRole('button', { name: 'Confirmar cor' })).toHaveClass('font-semibold');
    expect(screen.getByRole('button', { name: 'Registrar' })).toHaveClass('font-semibold');
  });

  test('o principal desabilitado é verde-claro com o texto branco, como no desenho (i4 p02), e não o cinza do antd', () => {
    render(<BotaoPrincipal disabled>Publicar Semáforo</BotaoPrincipal>);
    expect(screen.getByRole('button', { name: 'Publicar Semáforo' })).toHaveStyle({
      backgroundColor: rgb(VISUAL_SEMAFORO.principalApagado),
      color: 'rgb(255, 255, 255)',
      cursor: 'not-allowed',
    });
  });
});

describe('G8 e D1 — "Como ler esta tela"', () => {
  const ITENS = [
    { titulo: 'Onde estou:', texto: 'ciclo, tipo de reunião e fase.' },
    { titulo: 'Visão de um olhar:', texto: 'quantos municípios em cada cor.' },
  ];

  test('abaixo de 1700 px (também de 1600 a 1699, com o menu lateral): fechado, embaixo do painel, num <details>', () => {
    act(() => definirLarguraTela(1699));
    render(<ComoLerEstaTela itens={ITENS} porQue="O Comitê decide município a município." />);
    const detalhes = screen.getByText('Como ler esta tela').closest('details');
    expect(detalhes).not.toBeNull();
    expect(detalhes).not.toHaveAttribute('open');
    expect(detalhes).toHaveTextContent('Números e nomes são ilustrativos.');
    // Fechado embaixo, sem h2 acima: "Por que assim" não vira um h3 solto na última zona.
    expect(screen.queryByRole('heading', { name: 'Por que assim' })).toBeNull();
    expect(detalhes).toHaveTextContent('Por que assim');
    // `list-none` tira a lista do VoiceOver no Safari: o `role="list"` a devolve.
    expect(detalhes?.querySelector('ol')).toHaveAttribute('role', 'list');
  });

  test('a partir de 1700 px: coluna ao lado, aberta, com as zonas numeradas; embaixo, soltos, o "Por que assim" e o aviso', () => {
    act(() => definirLarguraTela(1700));
    render(<ComoLerEstaTela itens={ITENS} porQue="O Comitê decide município a município." />);
    const lado = screen.getByRole('complementary', { name: 'Como ler esta tela' });
    expect(lado.closest('details')).toBeNull();
    const itens = within(within(lado).getByRole('list')).getAllByRole('listitem');
    expect(itens.map((i) => i.textContent)).toEqual(['1Onde estou: ciclo, tipo de reunião e fase.', '2Visão de um olhar: quantos municípios em cada cor.']);
    // Como na v3_p02: o cartão branco só com o "Como ler"; abaixo dele, o cartão verde-claro "Por que assim" e o aviso.
    const porQue = screen.getByRole('heading', { name: 'Por que assim' });
    expect(lado.contains(porQue)).toBe(false);
    expect(lado.compareDocumentPosition(porQue) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(porQue.parentElement).toHaveTextContent('O Comitê decide município a município.');
    const aviso = screen.getByText('Números e nomes são ilustrativos.');
    expect(lado.contains(aviso)).toBe(false);
    expect(porQue.parentElement!.contains(aviso)).toBe(false);
  });

  test('assina o matchMedia de 1700 px uma vez só, e não a cada render', () => {
    // Troca a propriedade, e não o mock do setup (um spyOn nele chamaria a si mesmo).
    const original = window.matchMedia;
    const assinaturas = vi.fn();
    window.matchMedia = (query) => {
      const lista = original(query);
      const assinar = lista.addEventListener.bind(lista);
      if (query === '(min-width: 1700px)') {
        lista.addEventListener = ((...args: Parameters<MediaQueryList['addEventListener']>) => {
          assinaturas();
          assinar(...args);
        }) as MediaQueryList['addEventListener'];
      }
      return lista;
    };
    try {
      const { rerender } = render(<ComoLerEstaTela itens={ITENS} porQue="Um." />);
      rerender(<ComoLerEstaTela itens={ITENS} porQue="Dois." />);
      rerender(<ComoLerEstaTela itens={ITENS} porQue="Três." />);
      expect(assinaturas).toHaveBeenCalledTimes(1);
    } finally {
      window.matchMedia = original;
    }
  });
});
