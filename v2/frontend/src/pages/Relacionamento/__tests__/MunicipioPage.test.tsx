/**
 * Histórico do município (18/12/2026): cartões, linha do tempo e as abas de demandas, compras, formações e
 * eventos. API simulada (MSW) pelo contrato de `/api/relacionamento/municipios/{id}/`.
 */
import '@ant-design/v5-patch-for-react-19'; // como o main.tsx: sem ele, os avisos do AntD não aparecem
import { MemoryRouter, Route, Routes } from 'react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import MunicipioPage from '../MunicipioPage';
import { ComAcesso } from '../../../test/comAcesso';
import { server } from '../../../test/mocks/server';
import { URL_MUNICIPIOS, subirServidor } from './cenario';

const LEITURA = ['access_demandas_municipio'];
const RS = (valor: string): string => `R$\u00a0${valor}`;
/** O Testing Library junta o espaço sem quebra com o comum ao comparar o texto da tela. */
const NA_TELA = (valor: string): string => `R$ ${valor}`;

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
      'Formações em 20261 de 1realizadas, das que têm data',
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

  test('compras: valores em reais pelo texto do servidor, totais por ano e a compra sem ano', async () => {
    const user = userEvent.setup();
    subirServidor();
    montar();
    await screen.findByRole('heading', { name: 'Sobral · CE' });

    await user.click(screen.getByRole('tab', { name: 'Compras (2)' }));

    const porAno = await screen.findByRole('list', { name: 'Compras por ano' });
    expect(textos(within(porAno).getAllByRole('listitem'))).toEqual([
      `2026: 1 item, 3 unidades, ${RS('3.703,50')}`,
      `Sem ano: 1 item, 3 unidades, ${RS('0,30')}`,
    ]);
    const tabela = screen.getByRole('table');
    expect(within(tabela).getByText(NA_TELA('3.703,50'))).toBeInTheDocument();
    expect(within(tabela).getByText(NA_TELA('1.234,50'))).toBeInTheDocument();
    expect(within(tabela).getByText('Caderno do aluno')).toBeInTheDocument();
    expect(within(tabela).getByText('Sem ano')).toBeInTheDocument();
  });

  test('formações: "Não agendada" quando não há data, e o total por ano', async () => {
    const user = userEvent.setup();
    subirServidor();
    montar();
    await screen.findByRole('heading', { name: 'Sobral · CE' });

    await user.click(screen.getByRole('tab', { name: 'Formações (2)' }));

    const tabela = await screen.findByRole('table');
    expect(within(tabela).getByText('Não agendada')).toBeInTheDocument();
    expect(within(tabela).getByText('05/04/2026')).toBeInTheDocument();
    const porAno = screen.getByRole('list', { name: 'Formações por ano' });
    expect(textos(within(porAno).getAllByRole('listitem'))).toEqual(['2026: 1 de 1 prevista realizadas']);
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
      'Formações em 20260 de 0realizadas, das que têm data',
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
});
