/**
 * Histórico do município (18/12/2026): cartões, linha do tempo e as abas de demandas, compras, formações e
 * eventos. API simulada (MSW) pelo contrato de `/api/relacionamento/municipios/{id}/`.
 */
import '@ant-design/v5-patch-for-react-19'; // como o main.tsx: sem ele, os avisos do AntD não aparecem
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import MunicipioPage from '../MunicipioPage';
import { ComAcesso } from '../../../test/comAcesso';
import { server } from '../../../test/mocks/server';
import { HISTORICO_VAZIO, URL_MUNICIPIOS, historico, subirServidor } from './cenario';

const LEITURA = ['access_demandas_municipio'];

beforeEach(() => {
  // 16/12 às 02:00 UTC é 15/12 às 23:00 em Fortaleza: "hoje" é 15/12/2026 (o evento de 20/12 ainda não aconteceu).
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-16T02:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

function montar(id = 10, policies: readonly string[] = LEITURA): void {
  render(
    <MemoryRouter initialEntries={[`/relacionamento/municipios/${id}`]}>
      <ComAcesso policies={policies}>
        <Routes>
          <Route path="/relacionamento/municipios/:id" element={<MunicipioPage />} />
          <Route path="/relacionamento/municipios" element={<p>Lista de municípios</p>} />
        </Routes>
        <Link to="/relacionamento/municipios/11">Ir para o 11</Link>
      </ComAcesso>
    </MemoryRouter>,
  );
}

const textos = (nos: HTMLElement[]): string[] => nos.map((no) => no.textContent ?? '');

describe('MunicipioPage', () => {
  test('mostra o município, os quatro cartões e a linha do tempo', async () => {
    const servidor = subirServidor();
    montar();

    expect(await screen.findByRole('heading', { name: 'Sobral · CE' })).toBeInTheDocument();
    expect(servidor.feitos('GET', /\/municipios\/10\/$/)).toHaveLength(1);
    const resumo = screen.getByRole('list', { name: 'Resumo do município' });
    expect(textos(within(resumo).getAllByRole('listitem'))).toEqual([
      'Demandas em aberto1de 1 no total',
      'Anos com compra12 itens comprados',
      'Formações em 20261com data marcada, 1 marcada como realizada',
      'Último evento10/12/2026Acompanhamento · Matemática 2',
    ]);

    const linha = screen.getByRole('list', { name: 'Linha do tempo' });
    expect(textos(within(linha).getAllByRole('listitem'))).toEqual([
      '20/12/2026EventoFormação · Novo Lendo 1',
      '10/12/2026DemandaDemanda nº 5: Insatisfação, Material e entrega',
      '05/04/2026FormaçãoFormação 1 · Novo Lendo 1 · Realizada',
      '10/03/2026CompraCompra de Kit do Professor',
    ]);
    expect(screen.getByRole('link', { name: 'Outro município' })).toHaveAttribute('href', '/relacionamento/municipios');
    // Sem tela de origem, a volta é para a busca.
    expect(screen.getByRole('link', { name: 'Voltar aos municípios' })).toHaveAttribute('href', '/relacionamento/municipios');
  });

  test('na linha do tempo, a demanda abre o detalhe e a visita leva à página dela', async () => {
    const user = userEvent.setup();
    const base = historico();
    const visita = { id: 7, data: '2026-12-11', tipo: 'visita', titulo: 'Visita à Aprender com Parceiro A' } as const;
    subirServidor({ historicos: { 10: { ...base, linha_do_tempo: [visita, ...base.linha_do_tempo] } } });
    montar();

    expect(await screen.findByRole('link', { name: visita.titulo })).toHaveAttribute('href', '/relacionamento/expedicoes/7');
    await user.click(screen.getByRole('button', { name: /^Demanda nº 5:/ }));
    expect(await within(await screen.findByRole('dialog')).findByText('Demanda registrada por Ator Teste (Telefone).')).toBeInTheDocument();
  });

  test('as abas levam os números de cada seção no nome', async () => {
    subirServidor();
    montar();
    await screen.findByRole('heading', { name: 'Sobral · CE' });

    expect(textos(screen.getAllByRole('tab'))).toEqual([
      'Linha do tempo',
      'Demandas (1)',
      'Compras (2)',
      'Formações (2)',
      'Eventos (2)',
    ]);
  });

  test('demandas: abre o detalhe de sempre, sem o link para este mesmo histórico', async () => {
    const user = userEvent.setup();
    subirServidor();
    montar();
    await screen.findByRole('heading', { name: 'Sobral · CE' });

    await user.click(screen.getByRole('tab', { name: 'Demandas (1)' }));
    await user.click(await screen.findByRole('button', { name: 'Demanda nº 5' }));

    const gaveta = await screen.findByRole('dialog');
    expect(await within(gaveta).findByText('Demanda registrada por Ator Teste (Telefone).')).toBeInTheDocument();
    expect(within(gaveta).queryByRole('link', { name: 'Ver histórico do município' })).not.toBeInTheDocument();
    // Quem só lê não corrige nem muda nada.
    expect(within(gaveta).queryByRole('button', { name: /Corrigir/ })).not.toBeInTheDocument();
  });

  test('compras: totais por ano, a compra sem ano e nenhum valor em dinheiro', async () => {
    const user = userEvent.setup();
    subirServidor();
    montar();
    await screen.findByRole('heading', { name: 'Sobral · CE' });

    await user.click(screen.getByRole('tab', { name: 'Compras (2)' }));

    const porAno = await screen.findByRole('list', { name: 'Compras por ano' });
    expect(textos(within(porAno).getAllByRole('listitem'))).toEqual(['2026: 1 item, 3 unidades', 'Sem ano: 1 item, 3 unidades']);
    const tabela = screen.getByRole('table');
    // A compra não registra valor desde 18/12/2026: nem coluna, nem total, nem no detalhe da linha.
    expect(textos(within(tabela).getAllByRole('columnheader')).join(' ')).not.toMatch(/Valor/);
    await user.click(within(tabela).getAllByRole('button', { name: /Expandir linha de compra de/ })[0]);
    expect(await within(tabela).findByText('Caderno do aluno')).toBeInTheDocument();
    expect(screen.queryByText(/R\$/)).not.toBeInTheDocument();
    expect(within(tabela).getByText('Sem ano')).toBeInTheDocument();
  });

  test('compras: quantidade grande com o ponto de milhar, no resumo e na tabela', async () => {
    const user = userEvent.setup();
    const base = historico();
    subirServidor({
      historicos: {
        10: {
          ...base,
          compras: [{ ...base.compras[0], quantidade: 15757 }],
          compras_por_ano: [{ ano: 2026, itens: 1, quantidade: 15757 }],
        },
      },
    });
    montar();
    await screen.findByRole('heading', { name: 'Sobral · CE' });

    await user.click(screen.getByRole('tab', { name: 'Compras (1)' }));

    const porAno = await screen.findByRole('list', { name: 'Compras por ano' });
    expect(textos(within(porAno).getAllByRole('listitem'))).toEqual(['2026: 1 item, 15.757 unidades']);
    expect(within(screen.getByRole('table')).getByText('15.757')).toBeInTheDocument();
  });

  test('formações: "Não agendada" quando não há data, e o total por ano', async () => {
    const user = userEvent.setup();
    subirServidor();
    montar();
    await screen.findByRole('heading', { name: 'Sobral · CE' });

    await user.click(screen.getByRole('tab', { name: 'Formações (2)' }));

    const tabela = await screen.findByRole('table');
    expect(within(tabela).getByText('Não agendada')).toBeInTheDocument();
    expect(within(tabela).queryByText('Agendada')).not.toBeInTheDocument(); // não se contradiz na coluna Situação
    expect(within(tabela).getByText('05/04/2026')).toBeInTheDocument();
    const porAno = screen.getByRole('list', { name: 'Formações por ano' });
    expect(textos(within(porAno).getAllByRole('listitem'))).toEqual(['2026: 1 formação com data marcada, 1 marcada como realizada']);
  });

  test('eventos: data de Fortaleza, equipe e o aviso do registro antigo', async () => {
    const user = userEvent.setup();
    subirServidor();
    montar();
    await screen.findByRole('heading', { name: 'Sobral · CE' });

    await user.click(screen.getByRole('tab', { name: 'Eventos (2)' }));

    const tabela = await screen.findByRole('table');
    expect(within(tabela).getByText('20/12/2026 09:00')).toBeInTheDocument();
    expect(within(tabela).getByText('Coordenadora Teste')).toBeInTheDocument();
    expect(within(tabela).getByText('Formadora Teste')).toBeInTheDocument();
    // Só o evento antigo leva o aviso.
    expect(within(tabela).getAllByText('Registro antigo, pode estar incompleto')).toHaveLength(1);
  });

  test('município inativo abre, com a etiqueta; sem nada registrado, mostra cartões zerados e avisos', async () => {
    const user = userEvent.setup();
    subirServidor();
    montar(11);

    expect(await screen.findByRole('heading', { name: 'Itagi · BA' })).toBeInTheDocument();
    expect(screen.getByText('Município inativo')).toBeInTheDocument();
    expect(screen.getByText('Ainda não há nada registrado para este município.')).toBeInTheDocument();
    const resumo = screen.getByRole('list', { name: 'Resumo do município' });
    expect(textos(within(resumo).getAllByRole('listitem'))).toEqual([
      'Demandas em aberto0de 0 no total',
      'Anos com compra00 itens comprados',
      'Formações em 20260com data marcada',
      'Último evento—nenhum evento aprovado até hoje',
    ]);
    await user.click(screen.getByRole('tab', { name: 'Compras (0)' }));
    expect(await screen.findByText('Este município ainda não tem compras registradas.')).toBeInTheDocument();
  });

  test('município que não existe: o motivo e "Tentar de novo"', async () => {
    const user = userEvent.setup();
    subirServidor({ historicos: {} });
    montar(999);

    expect(await screen.findByText('Recurso não encontrado.')).toBeInTheDocument();
    expect(screen.getByText('Não foi possível carregar o histórico do município.')).toBeInTheDocument();
    server.use(http.get(`${URL_MUNICIPIOS}:id/`, () => HttpResponse.json({ detail: 'Falha simulada.' }, { status: 500 })));
    await user.click(screen.getByRole('button', { name: 'Tentar de novo: carregar o histórico do município' }));
    expect(await screen.findByText('Falha simulada.')).toBeInTheDocument();
  });

  test('enquanto carrega, avisa', async () => {
    subirServidor();
    montar();

    expect(screen.getByText('Carregando o histórico do município…')).toBeInTheDocument();
    await screen.findByRole('heading', { name: 'Sobral · CE' });
    expect(screen.queryByText('Carregando o histórico do município…')).not.toBeInTheDocument();
  });

  test('trocar de município: enquanto a resposta não chega, o histórico do anterior não fica na tela', async () => {
    const user = userEvent.setup();
    subirServidor();
    let liberar = (): void => {};
    const espera = new Promise<void>((ok) => {
      liberar = ok;
    });
    montar();
    await screen.findByRole('heading', { name: 'Sobral · CE' });
    server.use(
      http.get(`${URL_MUNICIPIOS}11/`, async () => {
        await espera;
        return HttpResponse.json(historico({ municipio: { id: 11, nome: 'Itagi', uf: 'BA', ativo: true } }));
      }),
    );

    await user.click(screen.getByRole('link', { name: 'Ir para o 11' }));
    expect(screen.queryByRole('heading', { name: 'Sobral · CE' })).not.toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Linha do tempo' })).not.toBeInTheDocument();

    liberar();
    expect(await screen.findByRole('heading', { name: 'Itagi · BA' })).toBeInTheDocument();
  });

  test('formação que já passou sem marca de realizada: nem "Agendada" nem "0 realizadas"', async () => {
    const user = userEvent.setup();
    const base = historico();
    const passada = { ...base.formacoes[0], status: 'agendada' as const, realizada: false };
    const futura = { ...passada, numero_formacao: 3, data_formacao: '2026-12-15' }; // hoje ainda vale
    server.use(
      http.get(`${URL_MUNICIPIOS}10/`, () =>
        HttpResponse.json({
          ...base,
          formacoes: [passada, futura],
          formacoes_por_ano: [{ ano: 2026, previstas: 2, realizadas: 0 }],
          linha_do_tempo: [],
        }),
      ),
    );
    montar();
    await screen.findByRole('heading', { name: 'Sobral · CE' });
    expect(screen.getByText('com data marcada')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Formações (2)' }));
    expect(await screen.findByText('2 formações com data marcada', { exact: false })).toBeInTheDocument();
    expect(screen.queryByText(/realizada/i)).not.toBeInTheDocument();
    expect(screen.getAllByText('Agendada')).toHaveLength(1);
  });
});
  test('vazio de cada aba', async () => {
    const user = userEvent.setup();
    subirServidor();
    montar(11);
    await screen.findByRole('heading', { name: 'Itagi · BA' });

    for (const [aba, texto] of [
      ['Demandas (0)', 'Este município ainda não tem demandas.'],
      ['Formações (0)', 'Este município ainda não tem formações.'],
      ['Eventos (0)', 'Este município ainda não tem eventos aprovados.'],
    ]) {
      await user.click(screen.getByRole('tab', { name: aba }));
      expect(await screen.findByText(texto)).toBeInTheDocument();
    }
  });

  test('só registros sem data: a linha do tempo manda ver as abas, não diz que não há nada', async () => {
    const base = historico();
    server.use(
      http.get(`${URL_MUNICIPIOS}10/`, () =>
        HttpResponse.json({ ...HISTORICO_VAZIO, municipio: base.municipio, compras: [base.compras[1]], linha_do_tempo: [] }),
      ),
    );
    montar();
    expect(await screen.findByText('Nada com data para pôr na linha do tempo: veja as outras abas.')).toBeInTheDocument();
    expect(screen.queryByText('Ainda não há nada registrado para este município.')).not.toBeInTheDocument();
  });

  test('"Tentar de novo" que dá certo troca o erro pelo histórico', async () => {
    const user = userEvent.setup();
    subirServidor();
    server.use(
      http.get(`${URL_MUNICIPIOS}10/`, () => HttpResponse.json({ detail: 'Falha simulada.' }, { status: 500 }), { once: true }),
    );
    montar();
    expect(await screen.findByText('Falha simulada.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Tentar de novo: carregar o histórico do município' }));
    expect(await screen.findByRole('heading', { name: 'Sobral · CE' })).toBeInTheDocument();
    expect(screen.queryByText('Falha simulada.')).not.toBeInTheDocument();
  });

  test('do município que deu erro para outro: o erro não fica enquanto o novo carrega', async () => {
    const user = userEvent.setup();
    subirServidor();
    let liberar = (): void => {};
    const espera = new Promise<void>((ok) => {
      liberar = ok;
    });
    server.use(http.get(`${URL_MUNICIPIOS}10/`, () => HttpResponse.json({ detail: 'Falha simulada.' }, { status: 500 })));
    server.use(
      http.get(`${URL_MUNICIPIOS}11/`, async () => {
        await espera;
        return HttpResponse.json(HISTORICO_VAZIO);
      }),
    );
    montar();
    expect(await screen.findByText('Falha simulada.')).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Ir para o 11' }));
    expect(screen.queryByText('Falha simulada.')).not.toBeInTheDocument();
    expect(screen.getByText('Carregando o histórico do município…')).toBeInTheDocument();

    liberar();
    expect(await screen.findByRole('heading', { name: 'Itagi · BA' })).toBeInTheDocument();
  });

