/**
 * Integra (protótipo para a validação de 07/12/2026): moldura, página com os 7 cartões e rotas.
 *
 * A rota `/integra/*` é aberta pelo AppRoutes só com a policy `access_integra` (o gate está em
 * `AppRoutes.access-by-profile.test.tsx`); aqui a moldura é montada direto.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { MemoryRouter, Route, Routes } from 'react-router';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { EXTERNAL_URLS } from '../../../constants/urls';
import { AcessoContext, montarAcesso } from '../../../contexts/AcessoContext';
import { BRAND_COLORS } from '../../../contexts/ThemeContext';
import IntegraLayout from '../IntegraLayout';
import { FAMILIAS } from '../semaforo/componentes/PecasDoDesenho';
import { QUEM_VE, type ChaveTela } from '../quemVe';
import { TEMA_DO_SEMAFORO, VISUAL_DFF, VISUAL_SEMAFORO } from '../visual';

/** O que o servidor entregaria a quem abre todas as telas do ICA (a SPE); a trava do ICA está em `acessoIca.test.tsx`. */
const POLICIES_DA_SPE = ['access_integra', 'access_ica', 'manage_ica_pesos'];

function renderIntegra(rota: string, policies: readonly string[] = POLICIES_DA_SPE): void {
  render(
    <MemoryRouter initialEntries={[rota]}>
      <AcessoContext.Provider value={montarAcesso(policies, null)}>
        <Routes>
          <Route path="/integra/*" element={<IntegraLayout />} />
        </Routes>
      </AcessoContext.Provider>
    </MemoryRouter>,
  );
}

const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../integra.css'), 'utf-8');

describe('Integra — moldura e página', { timeout: 60000 }, () => {
  test('o cabeçalho preso das tabelas longas para abaixo da faixa: a moldura guarda a altura medida dela', async () => {
    const altura = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(58);
    renderIntegra('/integra');
    const faixa = (await screen.findByText('DADOS SIMULADOS')).closest('p')!;
    altura.mockRestore();
    expect(faixa.closest<HTMLElement>('.integra')!.style.getPropertyValue('--integra-altura-faixa')).toBe('58px');
    expect(css).toMatch(/@media screen[^{]*\{[^@]*\.integra-cabecalho-preso \.ant-table-thead > tr > th \{\s*position: sticky;[^}]*var\(--integra-altura-faixa/);
  });

  test('o título focado só por programa não mostra contorno; o dos links continua', () => {
    expect(css).toMatch(/\.integra h1\[tabindex='-1'\]:focus \{\s*outline: none;/);
    expect(css).toMatch(/\.integra a:focus-visible,[^{]*\{\s*outline: 2px solid/);
  });

  test('a faixa DADOS SIMULADOS aparece como nota em toda tela da Integra', async () => {
    for (const rota of ['/integra', '/integra/ica', '/integra/semaforo', '/integra/deslocamento', '/integra/para-validar']) {
      const { unmount } = render(
        <MemoryRouter initialEntries={[rota]}>
          <Routes>
            <Route path="/integra/*" element={<IntegraLayout />} />
          </Routes>
        </MemoryRouter>,
      );
      // As telas do Semáforo e do Deslocamento têm outra nota (quem vê na versão real): acha a faixa pelo texto.
      const nota = (await screen.findByText('DADOS SIMULADOS')).closest('[role="note"]');
      expect(nota).not.toBeNull();
      // A pauta do dia 21 grava as respostas: só ela não diz "Nada é gravado".
      if (rota === '/integra/para-validar') expect(nota).not.toHaveTextContent(/nada é gravado/i);
      else expect(nota).toHaveTextContent(/nada é gravado/i);
      // Os municípios e os tempos de deslocamento vêm do relatório real: a faixa não os chama de gerados, e não
      // chama de reais os tempos que o relatório diz que são estimativas.
      expect(nota).toHaveTextContent(/municípios reais; tempos estimados pelo relatório/);
      expect(nota).not.toHaveTextContent(/tempos de deslocamento são reais/);
      // A faixa fica presa no topo e a folga do `scroll-padding-top` (integra.css) foi medida para um texto deste
      // tamanho: 3 linhas a 360 px e 1 a partir de 768 px. Texto mais longo faz a faixa cobrir o título de destino
      // e o campo focado (WCAG 2.4.11). A explicação longa fica no parágrafo da página da Integra.
      expect(nota?.textContent?.length ?? 0).toBeLessThanOrEqual(100);
      unmount();
    }
  });

  test('a página da Integra diz o que é simulado e o que é real', async () => {
    renderIntegra('/integra');
    expect(
      await screen.findByText(
        'As ferramentas do gestor pedagógico num lugar só. As pessoas e os números destas telas são simulados; os municípios são reais, e os tempos de deslocamento são as estimativas do relatório da Coordenação Pedagógica.',
      ),
    ).toBeInTheDocument();
  });

  test('os 7 cartões: ICA, Semáforo, Deslocamento, DFF, Formar, Avaliar e Tríade (decisões 84 e 86)', async () => {
    renderIntegra('/integra');
    expect(await screen.findByText('ICA')).toBeInTheDocument();
    const ica = screen.getByRole('link', { name: /ICA/ });
    expect(ica).toHaveAttribute('href', '/integra/ica');
    // O cartão da DFF também cita o Semáforo: o do Semáforo é o que começa por ele.
    expect(screen.getByRole('link', { name: /^Semáforo/ })).toHaveAttribute('href', '/integra/semaforo');
    // Cada link é buscado uma vez só: getByRole calcula o nome de todos os links e pesa na CI.
    const deslocamento = screen.getByRole('link', { name: /Mobiliza/ });
    expect(deslocamento).toHaveAttribute('href', '/integra/deslocamento');
    // O Deslocamento soma o tempo de referência de ida e volta; "viagens" são as registradas na tela de viagens.
    expect(deslocamento).toHaveTextContent(/ida e volta/);
    expect(deslocamento).not.toHaveTextContent(/viagens/);
    const dff = screen.getByRole('link', { name: /DFF/ });
    // A observação de formação não é feita na DFF: o cartão começa pelo PDI.
    expect(dff).toHaveTextContent(/PDI, no endereço de sempre/);
    expect(dff).not.toHaveTextContent(/Observação de formação e PDI/);
    // Plano de 02/12 (pergunta 3): a observação nasce no Semáforo e vai para o PDI na DFF (a decisão 94 caiu).
    expect(dff).toHaveTextContent(/a observação de formação nasce no Semáforo \(Tela 6\)/);
    expect(dff).not.toHaveTextContent(/decisão 94/);
    expect(screen.getByRole('link', { name: /^Formar/ })).toHaveAttribute('href', EXTERNAL_URLS.FORMAR_PLATFORM);
    expect(screen.getByRole('link', { name: /^Avaliar/ })).toHaveAttribute('href', EXTERNAL_URLS.AVALIAR_PLATFORM);
    // Decisão 86: era "Avaliação do Coordenador".
    expect(screen.getByText('Tríade')).toBeInTheDocument();
    expect(screen.queryByText('Avaliação do Coordenador')).not.toBeInTheDocument();
    expect(screen.queryByText(/chega na próxima entrega/i)).not.toBeInTheDocument();
    const titulos = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(titulos).toEqual(['ICA', 'Semáforo de Risco Municipal', 'Mobiliza', 'DFF', 'Formar', 'Avaliar', 'Tríade']);
  });

  test('sem o ICA (conta só com a Integra, decisão do dono de 03/12/2026): 6 cartões, sem o do ICA', async () => {
    renderIntegra('/integra', ['access_integra']);
    await screen.findByText('Tríade');
    const titulos = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(titulos).toEqual(['Semáforo de Risco Municipal', 'Mobiliza', 'DFF', 'Formar', 'Avaliar', 'Tríade']);
    expect(screen.queryByRole('link', { name: /ICA/ })).not.toBeInTheDocument();
  });

  test.each([
    ['DFF', EXTERNAL_URLS.DFF_PLATFORM],
    ['Formar', EXTERNAL_URLS.FORMAR_PLATFORM],
    ['Avaliar', EXTERNAL_URLS.AVALIAR_PLATFORM],
  ])('%s abre em outra aba, com aviso no nome do link e sem passar a janela de origem', async (nome, href) => {
    renderIntegra('/integra');
    const link = await screen.findByRole('link', { name: new RegExp(`^${nome}.*abre em outra aba`, 'i') });
    expect(link).toHaveAttribute('href', href);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link.getAttribute('rel')?.split(' ').sort()).toEqual(['noopener', 'noreferrer']);
  });

  test('Tríade (a Avaliação do Coordenador, decisão 86) está desativada e avisa "em breve"', async () => {
    renderIntegra('/integra');
    const titulo = await screen.findByText('Tríade');
    const cartao = titulo.closest('[aria-disabled]');
    expect(cartao).not.toBeNull();
    expect(cartao).toHaveAttribute('aria-disabled', 'true');
    expect(within(cartao as HTMLElement).getByText(/em breve/i)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Tríade/ })).not.toBeInTheDocument();
  });

  // A reunião de validação passou de 07/12 para 21/12/2026 (decisão do dono de 04/12).
  test('link para a tela "Para validar no dia 21"', async () => {
    renderIntegra('/integra');
    const link = await screen.findByRole('link', { name: /Para validar no dia 21/i });
    expect(link).toHaveAttribute('href', '/integra/para-validar');
  });

  test('Semáforo: abre o Mapa da plataforma, com o "Ver como" e o caminho de volta para a Integra', async () => {
    renderIntegra('/integra/semaforo');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Mapa da plataforma: quem entra, por qual porta e para quê' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Ver como')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Integra' })).toHaveAttribute('href', '/integra');
  });

  test('Deslocamento: abre os tempos por município, com o caminho de volta para a Integra', async () => {
    renderIntegra('/integra/deslocamento');
    expect(await screen.findByRole('heading', { level: 1, name: 'Tempos de deslocamento' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Telas do Mobiliza' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Integra' })).toHaveAttribute('href', '/integra');
  });

  test('endereço desconhecido dentro da Integra volta para a página da Integra', async () => {
    renderIntegra('/integra/nao-existe');
    expect(await screen.findByText('Tríade')).toBeInTheDocument();
  });
});

describe('Integra — telas do ICA', { timeout: 60000 }, () => {
  /** [rota, título, chave do aviso de quem vê na versão real]. */
  const TELAS: readonly (readonly [string, string, ChaveTela])[] = [
    ['/integra/ica', 'Painel do ICA', 'painel'],
    ['/integra/ica/coordenador/101', 'Ficha do coordenador', 'coordenador'],
    ['/integra/ica/simulador', 'Simulador de remanejamento', 'simulador'],
    ['/integra/ica/configuracoes', 'Configurações do ICA', 'pesos'],
    ['/integra/ica/gerencias', 'Visão por gerência', 'gerencias'],
    ['/integra/ica/comparativo', 'Comparativo de pesos', 'comparativo'],
    ['/integra/ica/historico', 'Histórico semestral', 'historico'],
    ['/integra/ica/alertas', 'Alertas', 'alertas'],
  ];

  test.each(TELAS)('%s mostra "%s" e o aviso de quem vê', async (rota, titulo, chave) => {
    renderIntegra(rota);
    expect(await screen.findByRole('heading', { level: 1, name: titulo })).toBeInTheDocument();
    const aviso = screen.getByText(QUEM_VE[chave].aviso);
    expect(aviso.closest('[role="note"]')).not.toBeNull();
    // Um aviso só por tela.
    expect(screen.getAllByText(/^Na versão real, quem vê esta tela: /)).toHaveLength(1);
  });

  test('a ficha do smoke é de verdade (id que existe), não o "não encontrado"', async () => {
    renderIntegra('/integra/ica/coordenador/101');
    expect(await screen.findByRole('heading', { level: 2, name: 'Lucinéia Barreto' })).toBeInTheDocument();
    expect(screen.queryByText('Coordenador não encontrado.')).not.toBeInTheDocument();
  });

  test('menu local do ICA: um link por tela (a ficha abre pelo painel) e a atual marcada', async () => {
    renderIntegra('/integra/ica/configuracoes');
    const nav = await screen.findByRole('navigation', { name: 'Telas do ICA' });
    const links = within(nav).getAllByRole('link');
    // Configurações é o último item em cada ferramenta (decisão do dono de 03/12/2026).
    expect(links.map((l) => l.getAttribute('href'))).toEqual([
      '/integra/ica',
      '/integra/ica/simulador',
      '/integra/ica/gerencias',
      '/integra/ica/comparativo',
      '/integra/ica/historico',
      '/integra/ica/alertas',
      '/integra/ica/configuracoes',
    ]);
    expect(within(nav).getByRole('link', { name: 'Configurações' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'Painel' })).not.toHaveAttribute('aria-current');
  });

  test('endereço desconhecido dentro do ICA volta para o painel', async () => {
    renderIntegra('/integra/ica/nao-existe');
    expect(await screen.findByRole('heading', { level: 1, name: 'Painel do ICA' })).toBeInTheDocument();
  });
});

describe('Integra — telas do Semáforo e do Deslocamento', { timeout: 60000 }, () => {
  /**
   * [rota, título, chave do aviso de quem vê, ou o próprio aviso]. O Mapa do Semáforo e as telas que ainda não chegaram
   * (D16) não têm aviso. As rotas antigas `lider` e `relatorio-mensal` levam às novas, `indicadores` e `coordenador`. As
   * telas do coordenador (7.1, 7.3, Resultados e Registros) dividem o aviso `ciclo-coordenador`; a Tela 8 (PR I) tem a
   * matriz própria.
   */
  const TELAS: readonly (readonly [string, string, ChaveTela | { aviso: string } | null])[] = [
    ['/integra/semaforo', 'Mapa da plataforma: quem entra, por qual porta e para quê', null],
    ['/integra/semaforo/comite', 'Painel do Comitê de Satisfação', 'comite'],
    ['/integra/semaforo/municipio/5', 'Ficha do município', 'municipio'],
    ['/integra/semaforo/municipio/5/plano-acao', 'Plano de ação', null],
    ['/integra/semaforo/gestora', 'Painel da gestora de referência', 'gestora'],
    [
      '/integra/semaforo/pesquisa',
      'Pesquisa de satisfação no celular',
      // V3 p. 11: a tela é só de quem responde ("sem acesso ao sistema"); a matriz QUEM_VE.pesquisa fica no Para validar.
      {
        aviso:
          'Na versão real, esta tela é só de quem responde (diretor(a) de ensino, técnico(a) que acompanha os projetos ou secretário(a)): abre pelo link ou QR Code que a gestora de referência envia a cada articulador, sem passar pelo coordenador, e ele responde sem conta, uma vez por ciclo. A SPE, a Gerente Operacional, as gestoras, a Líder do NFP, a Diretoria e os superusuários veem as respostas na aba Pesquisas da Ficha.',
      },
    ],
    ['/integra/semaforo/indicadores', 'Indicadores para a SPE', 'lider'],
    ['/integra/semaforo/lider', 'Indicadores para a SPE', 'lider'],
    ['/integra/semaforo/rede', 'Semáforo · visão geral da rede', null],
    ['/integra/semaforo/municipios', 'Municípios', null],
    ['/integra/semaforo/tarefas', 'Tarefas', null],
    ['/integra/semaforo/pedagogica', 'Painel da gestora pedagógica', null],
    ['/integra/semaforo/pedagogica/relatorios', 'Relatórios do ciclo', null],
    ['/integra/semaforo/coordenador', 'Painel do ciclo do coordenador', 'ciclo-coordenador'],
    ['/integra/semaforo/relatorio-mensal', 'Painel do ciclo do coordenador', 'ciclo-coordenador'],
    ['/integra/semaforo/coordenador/relatorio', 'Relatório do ciclo: conferir e enviar', 'ciclo-coordenador'],
    ['/integra/semaforo/coordenador/resultados', 'Resultados dos meus municípios', 'ciclo-coordenador'],
    ['/integra/semaforo/coordenador/registros', 'Registros do ciclo', 'ciclo-coordenador'],
    ['/integra/semaforo/coordenador/devolutiva/1', 'Resultados dos meus municípios', 'ciclo-coordenador'],
    ['/integra/semaforo/ocorrencia/nova', 'Registro de ocorrência', 'ocorrencia'],
    ['/integra/semaforo/ocorrencias', 'Minhas ocorrências', 'ocorrencias'],
    ['/integra/semaforo/escuta/nova', 'Registro da reunião de escuta e do momento reservado', 'escuta'],
    ['/integra/semaforo/configuracoes/parametros', 'Configurações · parâmetros do Semáforo', null],
    ['/integra/deslocamento', 'Tempos de deslocamento', 'deslocamento'],
    ['/integra/deslocamento/regras', 'Como o tempo é calculado', 'deslocamento'],
    ['/integra/deslocamento/coordenadores', 'Soma por coordenador', 'deslocamento'],
    ['/integra/deslocamento/configuracoes', 'Configurações do Mobiliza', 'deslocamento'],
  ];

  test.each(TELAS)('%s mostra "%s", a faixa e o aviso de quem vê', async (rota, titulo, chave) => {
    renderIntegra(rota);
    expect(await screen.findByRole('heading', { level: 1, name: titulo })).toBeInTheDocument();
    expect(screen.getByText('DADOS SIMULADOS')).toBeInTheDocument();
    if (chave) expect(screen.getByText(typeof chave === 'string' ? QUEM_VE[chave].aviso : chave.aviso)).toBeInTheDocument();
  });

  test('menu local do Deslocamento leva às 4 telas, com Configurações por último (SPE)', async () => {
    renderIntegra('/integra/deslocamento/regras');
    const nav = await screen.findByRole('navigation', { name: 'Telas do Mobiliza' });
    expect(within(nav).getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual([
      '/integra/deslocamento',
      '/integra/deslocamento/regras',
      '/integra/deslocamento/coordenadores',
      '/integra/deslocamento/configuracoes',
    ]);
  });

  test('endereço desconhecido dentro do Deslocamento volta para os tempos por município', async () => {
    renderIntegra('/integra/deslocamento/nao-existe');
    expect(await screen.findByRole('heading', { level: 1, name: 'Tempos de deslocamento' })).toBeInTheDocument();
  });
});

describe('Integra — troca de tela', { timeout: 60000 }, () => {
  const scrollToOriginal = window.scrollTo;
  afterEach(() => {
    window.scrollTo = scrollToOriginal;
  });

  test('o nome no Painel abre a Ficha no topo, com o foco no título; "Voltar ao painel" também', async () => {
    const rolar = vi.fn();
    window.scrollTo = rolar;
    const user = userEvent.setup();
    renderIntegra('/integra/ica');
    const lista = await screen.findByRole('list', { name: 'ICA por coordenador' });
    // Ao abrir a tela pela primeira vez, o foco não é tirado de onde está.
    expect(screen.getByRole('heading', { level: 1, name: 'Painel do ICA' })).not.toHaveFocus();
    expect(rolar).not.toHaveBeenCalled();

    await user.click(within(lista).getAllByRole('link')[0] as HTMLElement);
    const ficha = await screen.findByRole('heading', { level: 1, name: 'Ficha do coordenador' });
    await waitFor(() => expect(ficha).toHaveFocus());
    expect(rolar).toHaveBeenCalledWith(0, 0);

    rolar.mockClear();
    await user.click(screen.getAllByRole('link', { name: 'Voltar ao painel' })[1]!);
    const painel = await screen.findByRole('heading', { level: 1, name: 'Painel do ICA' });
    await waitFor(() => expect(painel).toHaveFocus());
    expect(rolar).toHaveBeenCalledWith(0, 0);
  });
});

describe('Integra — Para validar no dia 21', { timeout: 60000 }, () => {
  test('a tela abre com o título', async () => {
    renderIntegra('/integra/para-validar');
    expect(await screen.findByRole('heading', { level: 1, name: /Para validar no dia 21/i })).toBeInTheDocument();
  });
});

/** Contraste WCAG entre duas cores #RRGGBB. */
function contraste(a: string, b: string): number {
  const lum = (hex: string): number => {
    const canais = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const [r, g, bl] = canais.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m) as [number, number];
  return (x + 0.05) / (y + 0.05);
}

// Decisão do dono (26/11/2026): as telas da Integra ganham o desenho do DFF, com o fundo verde-claro só nela.
describe('Integra — desenho do DFF', { timeout: 60000 }, () => {
  test('a moldura leva o fundo verde-claro do DFF (tema claro)', async () => {
    renderIntegra('/integra');
    await screen.findByRole('heading', { level: 1, name: 'Integra' });
    const moldura = document.querySelector<HTMLElement>('.integra');
    expect(moldura).toHaveClass('integra-dff');
    expect(moldura?.style.getPropertyValue('--integra-fundo')).toBe('#d8edcb');
  });

  test('as telas das ferramentas ficam num cartão branco; a página da Integra, com os cartões direto no fundo', async () => {
    renderIntegra('/integra/ica');
    const painel = await screen.findByRole('heading', { level: 1, name: 'Painel do ICA' });
    expect(painel.closest('.integra-cartao')).not.toBeNull();
    cleanup();
    renderIntegra('/integra');
    const integra = await screen.findByRole('heading', { level: 1, name: 'Integra' });
    expect(integra.closest('.integra-cartao')).toBeNull();
  });

  test('os 7 cartões levam o bloco de ícone do DFF: fundo verde-claro e o ícone no verde da marca, 3:1', async () => {
    renderIntegra('/integra');
    await screen.findByText('ICA');
    const titulos = screen.getAllByRole('heading', { level: 2 });
    expect(titulos).toHaveLength(7);
    for (const titulo of titulos) {
      const bloco = titulo.closest('.ant-card')?.querySelector<HTMLElement>('[aria-hidden="true"]');
      expect(bloco?.style.backgroundColor, titulo.textContent ?? '').toBe('rgb(216, 237, 203)');
      expect(bloco?.style.color, titulo.textContent ?? '').toBe('rgb(5, 84, 65)');
    }
    expect(contraste(BRAND_COLORS.primary, VISUAL_DFF.fundo)).toBeGreaterThanOrEqual(3);
  });

  test('contraste: texto no fundo verde-claro e cabeçalho da tabela, 4,5:1', () => {
    // A página da Integra põe o título (texto do antd, #1f1f1f) e o texto de apoio (#595959) direto no verde-claro.
    expect(contraste('#1f1f1f', VISUAL_DFF.fundo)).toBeGreaterThanOrEqual(4.5);
    expect(contraste('#595959', VISUAL_DFF.fundo)).toBeGreaterThanOrEqual(4.5);
    expect(contraste(VISUAL_DFF.textoCabecalho, VISUAL_DFF.cabecalho)).toBeGreaterThanOrEqual(4.5);
    expect(contraste(VISUAL_DFF.textoCabecalho, '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });
});

// Especificação de fidelidade de 02/12/2026, seção 4.1: os pares do desenho V3 do Semáforo e as correções.
describe('Integra — paleta do desenho V3 do Semáforo', () => {
  const S = VISUAL_SEMAFORO;
  const BRANCO = '#ffffff';

  test('os pares do desenho que reprovam no AA ficam de fora (a razão da correção)', () => {
    // Botão principal e item ativo branco no #2aac55; bolinha vermelha #d64541; texto de apoio #939895.
    expect(contraste(BRANCO, '#2aac55')).toBeLessThan(4.5);
    expect(contraste(BRANCO, '#d64541')).toBeLessThan(4.5);
    // O #d34440 que a especificação propôs dá 4,496: arredondado parece 4,5, mas reprova.
    expect(contraste(BRANCO, '#d34440')).toBeLessThan(4.5);
    expect(contraste('#939895', BRANCO)).toBeLessThan(4.5);
    expect(contraste('#2aac55', BRANCO)).toBeLessThan(3);
    for (const cor of Object.values(S).filter((v) => typeof v === 'string')) {
      expect(['#2aac55', '#d64541', '#d34440', '#939895']).not.toContain(cor);
    }
  });

  test('texto 4,5:1: menu e botão principal em branco, item ativo e selo do perfil, link, apoio, caixas e tabela', () => {
    expect(contraste(BRANCO, S.barra)).toBeGreaterThanOrEqual(4.5);
    expect(contraste(BRANCO, S.principal)).toBeGreaterThanOrEqual(4.5);
    expect(contraste(BRANCO, S.bolinhaVermelha)).toBeGreaterThanOrEqual(4.5);
    expect(contraste(S.ativoTexto, S.ativoFundo)).toBeGreaterThanOrEqual(4.5);
    for (const fundo of [BRANCO, S.fundo, S.caixa]) {
      expect(contraste(S.link, fundo), fundo).toBeGreaterThanOrEqual(4.5);
      expect(contraste(S.apoio, fundo), fundo).toBeGreaterThanOrEqual(4.5);
      expect(contraste(S.textoCabecalho, fundo), fundo).toBeGreaterThanOrEqual(4.5);
    }
    // O link verde na faixa da demonstração (o âmbar claro da DADOS SIMULADOS).
    expect(contraste(S.link, '#FFF4CE')).toBeGreaterThanOrEqual(4.5);
  });

  test('Tela 9 (p10 Z4 e Z6): o texto no cartão do momento reservado e na linha da ocorrência, nova ou relatada', () => {
    const TEXTO = '#1f1f1f';
    expect(contraste(S.tons.neutro.texto, S.reservadoFundo)).toBeGreaterThanOrEqual(4.5);
    expect(contraste(TEXTO, S.reservadoFundo)).toBeGreaterThanOrEqual(4.5);
    // A linha nova traz a ajuda do tipo (apoio) e o erro (vermelho) no fundo creme.
    for (const cor of [TEXTO, S.apoio, S.tons.vermelho.texto]) {
      expect(contraste(cor, S.linhaOcorrencia), cor).toBeGreaterThanOrEqual(4.5);
    }
  });

  test('pílulas de cor, tendência e prazo (L1 a L3): texto 4,5:1 no fundo do tom', () => {
    for (const [tom, { fundo, texto }] of Object.entries(S.tons)) {
      expect(contraste(texto, fundo), tom).toBeGreaterThanOrEqual(4.5);
    }
  });

  test('selo de família (L11, telas 7.0 a 7.3): a letra branca com 4,5:1 em cada cor; o azul, o laranja e o roxo do desenho não chegam', () => {
    for (const [familia, { fundo }] of Object.entries(FAMILIAS)) expect(contraste(BRANCO, fundo), familia).toBeGreaterThanOrEqual(4.5);
    for (const doDesenho of ['#4f86e8', '#e3a008', '#9b5de5']) expect(contraste(BRANCO, doDesenho), doDesenho).toBeLessThan(4.5);
  });

  test('quadro do mosaico (Tela 5): o motivo em cinza no fundo da cor; o cinza de apoio não serve ali', () => {
    for (const tom of ['verde', 'amarelo', 'vermelho'] as const) {
      expect(contraste(S.textoCabecalho, S.tons[tom].fundo), tom).toBeGreaterThanOrEqual(4.5);
    }
    // O #6b716d dá 4,11 no rosa e 4,40 no verde-claro.
  });

  test('não texto 3:1: pílula ativa contra a barra, borda de seleção, rádio e caixa de marcar no branco', () => {
    expect(contraste(S.ativoFundo, S.barra)).toBeGreaterThanOrEqual(3);
    expect(contraste(S.destaque, BRANCO)).toBeGreaterThanOrEqual(3);
    expect(contraste(S.link, BRANCO)).toBeGreaterThanOrEqual(3);
    // O contorno de foco branco na barra (integra.css).
    expect(contraste(BRANCO, S.barra)).toBeGreaterThanOrEqual(3);
    // O contorno de foco dos botões do antd (integra.css): o verde-escuro do sistema (--as-primary-dark), e não o
    // #7dad88 que o antd tira do verde do tema, com 2 px de afastamento sobre o branco, o fundo e a caixa verde-clara.
    expect(contraste('#7dad88', BRANCO)).toBeLessThan(3);
    for (const fundo of [BRANCO, S.fundo, S.caixa]) expect(contraste('#033a2d', fundo), fundo).toBeGreaterThanOrEqual(3);
    // O verde principal como borda de destaque, no fundo da página e na caixa verde-clara.
    expect(contraste(S.principal, S.fundo)).toBeGreaterThanOrEqual(3);
    expect(contraste(S.principal, S.caixa)).toBeGreaterThanOrEqual(3);
  });

  test('WCAG 1.4.11: o contorno de foco dos botões do antd (colorPrimaryBorder) tem 3:1 no branco e no fundo da página', () => {
    // O antd deriva o contorno do colorPrimary: do #218743 sai o #7dad88, 2,56:1 no branco.
    expect(contraste('#7dad88', BRANCO)).toBeLessThan(3);
    const contorno = TEMA_DO_SEMAFORO.token?.colorPrimaryBorder;
    expect(contorno).toMatch(/^#[0-9a-f]{6}$/i);
    for (const fundo of [BRANCO, S.fundo]) expect(contraste(contorno!, fundo), fundo).toBeGreaterThanOrEqual(3);
  });

  test('o botão principal mantém 4,5:1 com o texto branco com o mouse em cima e apertado (o antd clareia o hover)', () => {
    const { colorPrimary, colorPrimaryHover, colorPrimaryActive } = TEMA_DO_SEMAFORO.token ?? {};
    for (const cor of [colorPrimary, colorPrimaryHover, colorPrimaryActive]) {
      expect(cor).toMatch(/^#[0-9a-f]{6}$/i);
      expect(contraste(BRANCO, cor!), cor).toBeGreaterThanOrEqual(4.5);
    }
  });

  test('o anel de foco do antd (colorPrimaryBorder) dá 3:1 no branco (1.4.11); o calculado do #218743 dava 2,56', () => {
    const { colorPrimaryBorder } = TEMA_DO_SEMAFORO.token ?? {};
    expect(colorPrimaryBorder).toMatch(/^#[0-9a-f]{6}$/i);
    expect(contraste(colorPrimaryBorder!, BRANCO)).toBeGreaterThanOrEqual(3);
  });
});
