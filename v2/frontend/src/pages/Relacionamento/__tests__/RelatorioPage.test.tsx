/**
 * Relatório mensal das demandas: leitura gerada, cartões com variação, tabelas, troca de mês, mês vazio, erro e
 * impressão. API simulada (MSW) pelo contrato de `/api/relacionamento/demandas/relatorio/`.
 */
import '@ant-design/v5-patch-for-react-19'; // como o main.tsx: sem ele, os avisos do AntD não aparecem
import { MemoryRouter, Route, Routes } from 'react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import RelatorioPage from '../RelatorioPage';
import { ComAcesso } from '../../../test/comAcesso';
import { server } from '../../../test/mocks/server';
import { URL_DEMANDAS, relatorio, subirServidor } from './cenario';

const LEITURA = ['access_demandas_municipio'];

beforeEach(() => {
  // 01/01/2027 às 02:00 UTC ainda é 31/12/2026 em Fortaleza: o mês atual é dezembro de 2026, não janeiro.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2027-01-01T02:00:00Z'));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function montar(): void {
  render(
    <MemoryRouter initialEntries={['/relacionamento/relatorio']}>
      <ComAcesso policies={LEITURA}>
        <Routes>
          <Route path="/relacionamento/relatorio" element={<RelatorioPage />} />
        </Routes>
      </ComAcesso>
    </MemoryRouter>,
  );
}

const textos = (nos: HTMLElement[]): string[] => nos.map((no) => no.textContent ?? '');

/** As linhas do corpo de uma tabela (pela legenda): cabeçalho da linha e células. */
function linhasDe(legenda: string): string[][] {
  const tabela = screen.getByRole('table', { name: legenda });
  return within(tabela)
    .getAllByRole('row')
    .slice(1)
    .map((linha) => textos([...within(linha).queryAllByRole('rowheader'), ...within(linha).queryAllByRole('cell')]));
}

describe('RelatorioPage', () => {
  test('abre no mês atual, em andamento, e escreve a leitura do mês', async () => {
    const servidor = subirServidor();
    montar();

    expect(await screen.findByRole('heading', { name: 'Dezembro de 2026 (em andamento)' })).toBeInTheDocument();
    expect(servidor.feitos('GET', /\/relatorio\/$/).map((p) => p.url.searchParams.get('mes'))).toEqual(['2026-12']);
    expect(screen.getByRole('heading', { name: 'Relatório mensal das demandas' })).toBeInTheDocument();
    expect(
      screen.getByText('Vai primeiro para a Diretoria. Só depois as estratégias seguem para as gerências e as equipes.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Em dezembro de 2026 (em andamento) foram registradas 10 demandas: 40% de satisfação, 30% de insatisfação, ' +
          '20% de pedidos extras e 10% de dúvidas. A categoria mais frequente foi “Material e entrega” (6). ' +
          'No mês anterior houve 8 demandas.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Mês' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voltar às demandas' })).toHaveAttribute('href', '/relacionamento/demandas');
  });

  test('em empate, a leitura cita todas as categorias que lideram', async () => {
    const categoria = (id: number, nome: string, total: number) => ({ categoria_id: id, nome, total, total_mes_anterior: 0 });
    subirServidor({
      relatorios: {
        '2026-12': relatorio({
          por_categoria: [categoria(1, 'Formação e agenda', 3), categoria(2, 'Material e entrega', 3), categoria(3, 'Contrato', 1)],
        }),
      },
    });
    montar();

    expect(
      await screen.findByText(
        /As categorias mais frequentes foram “Formação e agenda” e “Material e entrega” \(3 cada\)\./,
      ),
    ).toBeInTheDocument();
  });

  test('os cinco cartões trazem número, porcentagem e variação sobre o mês anterior', async () => {
    subirServidor();
    montar();

    const cartoes = await screen.findByRole('list', { name: 'Indicadores do mês' });
    expect(textos(within(cartoes).getAllByRole('listitem'))).toEqual([
      'Total de demandas10▲ +2 em relação ao mês anterior',
      'Satisfação4(40%)= igual em relação ao mês anterior',
      'Insatisfação3(30%)▲ +2 em relação ao mês anterior',
      'Pedidos extras2(20%)▼ -1 em relação ao mês anterior',
      'Dúvidas1(10%)▲ +1 em relação ao mês anterior',
    ]);
    // O símbolo não é lido: quem usa leitor de tela ouve o que ele quer dizer.
    expect(within(cartoes).getAllByRole('img', { name: 'aumento de 2' })).toHaveLength(2);
    expect(within(cartoes).getByRole('img', { name: 'queda de 1' })).toBeInTheDocument();
  });

  test('tabela por categoria: barra com porcentagem, mês anterior e variação; sem categoria e só do mês anterior', async () => {
    subirServidor();
    montar();
    await screen.findByRole('table', { name: 'Por categoria' });

    expect(linhasDe('Por categoria')).toEqual([
      // categoria, demandas (%), mês anterior (a variação repetida embaixo só aparece no celular), variação
      ['Material e entrega', '6 (60%)', '3▲ +3', '▲ +3'],
      ['Formação e agenda', '3 (30%)', '3= igual', '= igual'],
      ['Sem categoria', '1 (10%)', '0▲ +1', '▲ +1'],
      ['Categoria antiga', '0 (0%)', '2▼ -2', '▼ -2'],
    ]);
  });

  test('tabelas por coleção, municípios e áreas (com o aviso de que a soma passa de 100%)', async () => {
    subirServidor();
    montar();
    await screen.findByRole('table', { name: 'Por coleção' });

    // As insatisfações repetidas embaixo do total só aparecem no celular, onde a coluna delas some.
    expect(screen.getAllByRole('columnheader', { name: 'Insatisfações' })[0]).toHaveClass('max-sm:hidden');
    expect(linhasDe('Por coleção')).toEqual([['Novo Lendo', '7 (70%)2 insatisfações', '2']]);
    expect(screen.getByText('3 demandas não têm coleção informada.')).toBeInTheDocument(); // 7 + 3 = as 10 do mês
    expect(linhasDe('Municípios com mais demandas')).toEqual([
      ['Sobral · CE', '52 insatisfações', '2'],
      ['Itagi · BA', '21 insatisfação', '1'],
    ]);
    expect(linhasDe('Áreas envolvidas')).toEqual([
      ['Logística', '6 (60%)'],
      ['Pedagógico', '5 (50%)'],
    ]);
    expect(
      screen.getByText(
        'Uma demanda pode ter mais de uma área envolvida: por isso as porcentagens das áreas podem somar mais de 100%.',
      ),
    ).toBeInTheDocument();
  });

  test('trocar o mês pede o relatório daquele mês e não deixa os números do outro', async () => {
    const user = userEvent.setup();
    const servidor = subirServidor();
    montar();
    await screen.findByRole('table', { name: 'Por categoria' });

    await user.click(screen.getByRole('combobox', { name: 'Mês' }));
    await user.click(await screen.findByTitle('Outubro de 2026'));

    expect(await screen.findByText('Não há demandas registradas em outubro de 2026.')).toBeInTheDocument();
    expect(servidor.feitos('GET', /\/relatorio\/$/).map((p) => p.url.searchParams.get('mes'))).toEqual([
      '2026-12',
      '2026-10',
    ]);
    expect(screen.queryByText('Sobral · CE')).not.toBeInTheDocument();
    expect(screen.queryByText('Dezembro de 2026 (em andamento)', { selector: 'h2' })).not.toBeInTheDocument();
  });

  test('trocar o mês: enquanto a resposta não chega, os números do anterior não ficam na tela', async () => {
    const user = userEvent.setup();
    subirServidor();
    let liberar = (): void => {};
    const espera = new Promise<void>((ok) => {
      liberar = ok;
    });
    montar();
    await screen.findByRole('table', { name: 'Por categoria' });
    server.use(
      http.get(`${URL_DEMANDAS}relatorio/`, async () => {
        await espera;
        return HttpResponse.json(relatorio({ mes: '2026-10' }));
      }),
    );

    await user.click(screen.getByRole('combobox', { name: 'Mês' }));
    await user.click(await screen.findByTitle('Outubro de 2026'));
    expect(await screen.findByText('Carregando o relatório…')).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Por categoria' })).not.toBeInTheDocument();

    liberar();
    expect(await screen.findByRole('table', { name: 'Por categoria' })).toBeInTheDocument();
  });

  test('mês sem demandas: tudo zerado, sem variação e com o aviso em cada tabela', async () => {
    subirServidor({ relatorios: {} });
    montar();

    expect(await screen.findByText('Não há demandas registradas em dezembro de 2026 (em andamento).')).toBeInTheDocument();
    const cartoes = screen.getByRole('list', { name: 'Indicadores do mês' });
    expect(textos(within(cartoes).getAllByRole('listitem'))).toEqual([
      'Total de demandas0— sem mês anterior para comparar',
      'Satisfação0(0%)— sem mês anterior para comparar',
      'Insatisfação0(0%)— sem mês anterior para comparar',
      'Pedidos extras0(0%)— sem mês anterior para comparar',
      'Dúvidas0(0%)— sem mês anterior para comparar',
    ]);
    expect(linhasDe('Por categoria')).toEqual([['Sem demandas.']]);
    expect(linhasDe('Por coleção')).toEqual([['Sem demandas com coleção.']]);
    expect(linhasDe('Municípios com mais demandas')).toEqual([['Sem demandas.']]);
    expect(linhasDe('Áreas envolvidas')).toEqual([['Sem demandas com área.']]);
  });

  test('sem mês anterior para comparar: traço no lugar da variação e a leitura não cita o mês anterior', async () => {
    subirServidor({
      relatorios: {
        '2026-12': relatorio({
          total: 1,
          total_mes_anterior: 0,
          por_tipo: {
            SATISFACAO: { total: 0, total_mes_anterior: 0 },
            INSATISFACAO: { total: 1, total_mes_anterior: 0 },
            PEDIDO_EXTRA: { total: 0, total_mes_anterior: 0 },
            DUVIDA: { total: 0, total_mes_anterior: 0 },
          },
          por_categoria: [{ categoria_id: 1, nome: 'Material e entrega', total: 1, total_mes_anterior: 0 }],
        }),
      },
    });
    montar();

    expect(
      await screen.findByText(
        'Em dezembro de 2026 (em andamento) foi registrada 1 demanda: 0% de satisfação, 100% de insatisfação, ' +
          '0% de pedidos extras e 0% de dúvidas. A categoria mais frequente foi “Material e entrega” (1).',
      ),
    ).toBeInTheDocument();
    expect(linhasDe('Por categoria')).toEqual([['Material e entrega', '1 (100%)', '—', '—']]);
    expect(screen.getAllByText('— sem mês anterior para comparar')).toHaveLength(5);
  });

  test('erro ao carregar: o motivo e "Tentar de novo"', async () => {
    const user = userEvent.setup();
    subirServidor();
    server.use(
      http.get(`${URL_DEMANDAS}relatorio/`, () => HttpResponse.json({ detail: 'Falha simulada.' }, { status: 500 }), {
        once: true,
      }),
    );
    montar();

    expect(await screen.findByText('Falha simulada.')).toBeInTheDocument();
    expect(screen.getByText('Não foi possível carregar o relatório.')).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Por categoria' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Tentar de novo: carregar o relatório' }));

    expect(await screen.findByRole('table', { name: 'Por categoria' })).toBeInTheDocument();
    expect(screen.queryByText('Falha simulada.')).not.toBeInTheDocument();
  });

  test('enquanto carrega, avisa e não deixa imprimir', async () => {
    subirServidor();
    montar();

    expect(screen.getByText('Carregando o relatório…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Imprimir/ })).toBeDisabled();
    await screen.findByRole('table', { name: 'Por categoria' });
    expect(screen.getByRole('button', { name: /Imprimir/ })).toBeEnabled();
  });

  test('"Imprimir / salvar PDF" abre a impressão do navegador, e os controles ficam fora do papel', async () => {
    const user = userEvent.setup();
    const imprimir = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    subirServidor();
    montar();
    await screen.findByRole('table', { name: 'Por categoria' });

    const botao = screen.getByRole('button', { name: /Imprimir \/ salvar PDF/ });
    expect(botao).toHaveClass('print:hidden');
    expect(screen.getByRole('combobox', { name: 'Mês' }).closest('.print\\:hidden')).not.toBeNull();
    await user.click(botao);

    expect(imprimir).toHaveBeenCalledTimes(1);
    // A página leva a classe do CSS de impressão próprio (relatorio.css), que tira o menu e o cabeçalho.
    expect(document.querySelector('.relatorio-relacionamento')).not.toBeNull();
  });

  test('anuncia o relatório carregado para o leitor de tela', async () => {
    subirServidor();
    montar();

    expect(await screen.findByText('Relatório de Dezembro de 2026 (em andamento) carregado: 10 demandas.')).toHaveClass(
      'sr-only',
    );
  });
});
