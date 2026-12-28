/**
 * Demandas dos municípios: indicadores, filtros, lista, detalhe (Drawer), conclusão, encaminhamento,
 * correção (adendo de 16/12/2026) e só leitura. API simulada (MSW) pelo contrato de `/api/relacionamento/`.
 */
import '@ant-design/v5-patch-for-react-19'; // como o main.tsx: sem ele, os avisos do AntD não aparecem
import { RouterProvider, createMemoryRouter } from 'react-router';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { message } from 'antd';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import DemandasPage from '../DemandasPage';
import { ComAcesso } from '../../../test/comAcesso';
import { renderNoRoteador } from '../../../test/comRoteador';
import { definirLarguraTela } from '../../../test/larguraTela';
import { server } from '../../../test/mocks/server';
import { URL_CATEGORIAS, URL_DEMANDAS, demanda, subirServidor } from './cenario';

const ESCRITA = ['access_demandas_municipio', 'manage_demandas_municipio'];
const LEITURA = ['access_demandas_municipio'];

beforeEach(() => {
  // 16/12 às 02:00 UTC é 15/12 às 23:00 em Fortaleza: "hoje" é o dia 15.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-16T02:00:00Z'));
});

afterEach(() => {
  message.destroy();
  vi.useRealTimers();
});

function montar(policies: readonly string[] = ESCRITA): ReturnType<typeof renderNoRoteador>['router'] {
  // Data router, como o App monta: o aviso de saída da correção (`useBlocker`) só funciona nele.
  const tela = (
    <ComAcesso policies={policies}>
      <DemandasPage />
    </ComAcesso>
  );
  return renderNoRoteador(tela, { em: '/relacionamento/demandas' }).router;
}

/** Espera a lista e devolve o botão que abre o detalhe da 1ª linha. */
const linha = (): Promise<HTMLElement> => screen.findByRole('button', { name: 'Sobral · CE' });

/** Esc como o navegador manda: o Drawer do AntD lê `keyCode`, que o userEvent não preenche. */
const esc = (): boolean => fireEvent.keyDown(document.activeElement!, { key: 'Escape', code: 'Escape', keyCode: 27 });

async function abrirDetalhe(user: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> {
  await user.click(await linha());
  const gaveta = await screen.findByRole('dialog');
  await within(gaveta).findByText('Demanda registrada por Ator Teste (Telefone).');
  return gaveta;
}

describe('DemandasPage — lista', () => {
  test('o detalhe da demanda leva ao histórico do município', async () => {
    const user = userEvent.setup();
    subirServidor();
    const router = montar(LEITURA);

    const gaveta = await abrirDetalhe(user);

    expect(within(gaveta).getByRole('link', { name: 'Ver histórico do município' })).toHaveAttribute(
      'href',
      '/relacionamento/municipios/10',
    );
    // O histórico recebe de onde a pessoa veio, para o Voltar trazer de novo às demandas.
    await user.click(within(gaveta).getByRole('link', { name: 'Ver histórico do município' }));
    expect(router.state.location.state).toEqual({
      voltar: { para: '/relacionamento/demandas', texto: 'Voltar às demandas' },
    });
  });

  test('pede 10 por página e mostra indicadores, contagem e linhas', async () => {
    const servidor = subirServidor();
    montar();

    await linha();
    const pedido = servidor.feitos('GET', /\/demandas\/$/)[0]!;
    expect(pedido.url.searchParams.get('page')).toBe('1');
    expect(pedido.url.searchParams.get('page_size')).toBe('10');
    expect(screen.getByText('1 demanda, da mais recente para a mais antiga')).toHaveAttribute('aria-live', 'polite');
    const indicadores = await screen.findByRole('list', { name: 'Indicadores' });
    await waitFor(() =>
      expect(within(indicadores).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
        'Em aberto7todas as áreas',
        'Prazo vencido3precisam de retorno',
        'Insatisfações em aberto2ainda sem solução',
        'Concluídas em 30 dias12registradas no período',
      ]),
    );
    expect(screen.getByRole('cell', { name: /Kit do professor chegou incompleto/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Nova demanda' })).toHaveAttribute('href', '/relacionamento/demandas/nova');
    expect(screen.getByRole('link', { name: 'Categorias' })).toHaveAttribute('href', '/relacionamento/categorias');
    expect(screen.getByRole('link', { name: 'Relatório mensal' })).toHaveAttribute('href', '/relacionamento/relatorio');
  });

  test('no celular a situação fica na célula do município, sem repetir na linha expandida', async () => {
    const user = userEvent.setup();
    definirLarguraTela(360);
    subirServidor();
    montar();

    const celula = (await linha()).closest('td')!;
    expect(within(celula).getByText('Aberta')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Expandir linha de demanda 5, Sobral · CE' }));

    const detalhe = document.querySelector('.ant-table-expanded-row')!;
    expect(detalhe).toHaveTextContent('Material e entrega');
    expect(detalhe).not.toHaveTextContent('Situação');
    expect(screen.getAllByText('Aberta')).toHaveLength(1);
  });

  test('a coluna da data é "Data do contato"', async () => {
    subirServidor();
    montar();
    await linha();

    expect(screen.getByRole('columnheader', { name: 'Data do contato' })).toBeInTheDocument();
    expect(screen.queryByText('Registrada em')).not.toBeInTheDocument();
  });

  test.each([360, 700])('abaixo de 768 px o prazo e o "Vencido" ficam na linha, sem repetir na expandida (%i px)', async (largura) => {
    const user = userEvent.setup();
    definirLarguraTela(largura);
    subirServidor({ demandas: [demanda({ prazo: '2026-12-14' })] });
    montar();

    const celula = (await linha()).closest('td')!;
    expect(within(celula).getByText('Prazo 14/12/2026')).toBeInTheDocument();
    expect(within(celula).getByText('Vencido')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Expandir linha de demanda 5, Sobral · CE' }));

    expect(document.querySelector('.ant-table-expanded-row')).not.toHaveTextContent('Prazo');
  });

  test('em dia, a linha do celular mostra o prazo sem "Vencido"', async () => {
    definirLarguraTela(360);
    subirServidor({ demandas: [demanda({ prazo: '2026-12-15' })] });
    montar();

    const celula = (await linha()).closest('td')!;
    expect(within(celula).getByText('Prazo 15/12/2026')).toBeInTheDocument();
    expect(within(celula).queryByText('Vencido')).not.toBeInTheDocument();
  });

  test('o filtro de coleção tem busca por digitação, sem acento', async () => {
    const user = userEvent.setup();
    subirServidor();
    montar();
    await linha();

    await user.type(screen.getByRole('combobox', { name: 'Coleção' }), 'matematica');

    expect(await screen.findByTitle('Matemática')).toBeInTheDocument();
    expect(screen.queryByTitle('Novo Lendo')).not.toBeInTheDocument();
  });

  test('o aviso que veio de outra tela é lido: região de status com o foco, e some do histórico', async () => {
    const user = userEvent.setup();
    subirServidor();
    const router = createMemoryRouter(
      [
        {
          path: '/relacionamento/demandas',
          element: (
            <ComAcesso policies={ESCRITA}>
              <DemandasPage />
            </ComAcesso>
          ),
        },
      ],
      { initialEntries: [{ pathname: '/relacionamento/demandas', state: { aviso: 'Demanda nº 99 registrada.' } }] },
    );
    render(<RouterProvider router={router} />);

    const aviso = await screen.findByRole('status');
    expect(aviso).toHaveTextContent('Demanda nº 99 registrada.');
    expect(aviso).toHaveFocus();
    // Recarregar a página não repete o aviso.
    await waitFor(() => expect(router.state.location.state).toBeNull());

    await user.click(screen.getByRole('button', { name: 'Fechar aviso' }));

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Demandas dos municípios' })).toHaveFocus();
  });

  test('prazo vencido conta o dia de Fortaleza, e concluída nunca vence', async () => {
    subirServidor({
      demandas: [
        demanda({ id: 1, municipio_rotulo: 'Vencida · CE', prazo: '2026-12-14' }),
        demanda({ id: 2, municipio_rotulo: 'No prazo · CE', prazo: '2026-12-15' }),
        demanda({ id: 3, municipio_rotulo: 'Concluída · CE', prazo: '2026-12-01', situacao: 'CONCLUIDA' }),
      ],
    });
    montar();

    await screen.findByRole('button', { name: 'Vencida · CE' });
    const linhaDe = (nome: string): HTMLElement => screen.getByRole('button', { name: nome }).closest('tr')!;
    expect(within(linhaDe('Vencida · CE')).getByText('Vencido')).toBeInTheDocument();
    expect(within(linhaDe('No prazo · CE')).queryByText('Vencido')).not.toBeInTheDocument();
    expect(within(linhaDe('Concluída · CE')).queryByText('Vencido')).not.toBeInTheDocument();
  });

  test('sem nenhuma demanda, o vazio leva a registrar a primeira', async () => {
    subirServidor({ demandas: [] });
    montar();

    expect(await screen.findByText('Ainda não há demandas registradas')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Registrar a primeira demanda' })).toHaveAttribute(
      'href',
      '/relacionamento/demandas/nova',
    );
  });

  test('vazio com filtro: "Limpar filtros" volta à lista inteira', async () => {
    const user = userEvent.setup();
    const servidor = subirServidor();
    montar();
    await linha();

    await user.click(screen.getByRole('combobox', { name: 'Situação' }));
    await user.click(await screen.findByTitle('Concluída'));

    expect(await screen.findByText('Nenhuma demanda com esses filtros')).toBeInTheDocument();
    expect(servidor.feitos('GET', /\/demandas\/$/).at(-1)!.url.searchParams.get('situacao')).toBe('CONCLUIDA');

    await user.click(screen.getByRole('button', { name: 'Limpar filtros' }));

    expect(await linha()).toBeInTheDocument();
    expect(servidor.feitos('GET', /\/demandas\/$/).at(-1)!.url.searchParams.has('situacao')).toBe(false);
  });

  test('"Só com prazo vencido" pede ao servidor, e desmarcar tira o filtro', async () => {
    const user = userEvent.setup();
    const servidor = subirServidor();
    montar();
    await linha();
    const ultimo = (): URLSearchParams => servidor.feitos('GET', /\/demandas\/$/).at(-1)!.url.searchParams;

    await user.click(screen.getByRole('checkbox', { name: 'Só com prazo vencido' }));
    await waitFor(() => expect(ultimo().get('vencida')).toBe('true'));
    await user.click(screen.getByRole('checkbox', { name: 'Só com prazo vencido' }));
    await waitFor(() => expect(ultimo().has('vencida')).toBe(false));
  });

  test('cada filtro vai no seu parâmetro, e o mês oferece os últimos 12', async () => {
    const user = userEvent.setup();
    const servidor = subirServidor();
    montar();
    await linha();
    const ultimo = (): URLSearchParams => servidor.feitos('GET', /\/demandas\/$/).at(-1)!.url.searchParams;

    await user.type(screen.getByRole('searchbox', { name: 'Buscar' }), 'kit');
    await waitFor(() => expect(ultimo().get('q')).toBe('kit'));

    await user.click(screen.getByRole('combobox', { name: 'Categoria' }));
    await user.click(await screen.findByTitle('Categoria antiga'));
    await waitFor(() => expect(ultimo().get('categoria')).toBe('9'));

    await user.click(screen.getByRole('combobox', { name: 'Tipo' }));
    await user.click(await screen.findByTitle('Pedido extra'));
    await waitFor(() => expect(ultimo().get('tipo')).toBe('PEDIDO_EXTRA'));

    await user.click(screen.getByRole('combobox', { name: 'Coleção' }));
    await user.click(await screen.findByTitle('Novo Lendo'));
    await waitFor(() => expect(ultimo().get('colecao')).toBe('3'));

    await user.click(screen.getByRole('combobox', { name: 'Mês' }));
    expect(await screen.findByTitle('Dezembro de 2026')).toBeInTheDocument();
    await user.click(screen.getByTitle('Novembro de 2026'));
    await waitFor(() => expect(ultimo().get('mes')).toBe('2026-11'));
    expect(ultimo().get('q')).toBe('kit');
  });

  test('erro ao carregar: o motivo e "Tentar de novo"', async () => {
    const user = userEvent.setup();
    subirServidor();
    server.use(
      http.get(URL_DEMANDAS, () => HttpResponse.json({ detail: 'Falha simulada.' }, { status: 500 }), { once: true }),
    );
    montar();

    expect(await screen.findByText('Falha simulada.')).toBeInTheDocument();
    expect(screen.queryByText('Ainda não há demandas registradas')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));

    expect(await linha()).toBeInTheDocument();
  });

  test('a falha das opções dos filtros ocupa a largura toda, fora da coluna do filtro', async () => {
    subirServidor();
    server.use(
      http.get(URL_CATEGORIAS, () => HttpResponse.json({ detail: 'Falha simulada.' }, { status: 500 })),
      http.get('/api/projetos-gerais/', () => HttpResponse.json({ detail: 'Falha simulada.' }, { status: 500 })),
    );
    montar();

    // Dentro da coluna (uns 176 px) a mensagem quebrava uma letra por linha.
    const filtros = screen.getByRole('search', { name: 'Filtros' });
    for (const texto of ['Não foi possível carregar as categorias.', 'Não foi possível carregar as coleções.']) {
      expect(await screen.findByText(texto)).toBeInTheDocument();
      expect(within(filtros).queryByText(texto)).not.toBeInTheDocument();
    }
  });

  test('a descrição na lista quebra em até 3 linhas em vez de cortar na primeira', async () => {
    subirServidor();
    montar();
    await linha();

    const descricao = screen.getByText(/nº 5 · Kit do professor chegou incompleto/);
    expect(descricao).toHaveClass('line-clamp-3');
    expect(descricao).not.toHaveClass('truncate');
  });

  test('os indicadores que não carregam avisam, sem derrubar a lista', async () => {
    subirServidor();
    server.use(http.get(`${URL_DEMANDAS}resumo/`, () => HttpResponse.json({ detail: 'Sem resumo.' }, { status: 500 })));
    montar();

    expect(await screen.findByText('Não foi possível carregar os indicadores.')).toBeInTheDocument();
    expect(await linha()).toBeInTheDocument();
  });
});

describe('DemandasPage — ações de quem escreve', () => {
  test('concluir manda só a situação e atualiza lista e indicadores', async () => {
    const user = userEvent.setup();
    const servidor = subirServidor();
    montar();
    await linha();
    const antes = servidor.feitos('GET', /\/resumo\/$/).length;

    await user.click(screen.getByRole('button', { name: 'Marcar como concluída: Sobral · CE (nº 5)' }));

    expect(await screen.findByText('Demanda nº 5 concluída.')).toBeInTheDocument();
    expect(servidor.feitos('PATCH', /\/demandas\/5\/$/).map((p) => p.corpo)).toEqual([{ situacao: 'CONCLUIDA' }]);
    await waitFor(() => expect(servidor.feitos('GET', /\/resumo\/$/).length).toBeGreaterThan(antes));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /^Marcar como concluída/ })).not.toBeInTheDocument(),
    );
  });

  test('o detalhe mostra os dados e a linha do tempo; Esc fecha e devolve o foco', async () => {
    const user = userEvent.setup();
    subirServidor();
    montar();

    const gaveta = await abrirDetalhe(user);
    expect(within(gaveta).getByText('Demanda nº 5')).toBeInTheDocument();
    expect(within(gaveta).getByText('Pessoa de Teste, Secretária de Educação')).toBeInTheDocument();
    expect(within(gaveta).getByText('Ligar de manhã')).toBeInTheDocument();
    // A data é a do contato; quem registrou é outra linha.
    expect(within(gaveta).getByText('Data do contato')).toBeInTheDocument();
    expect(within(gaveta).getByText('10/12/2026')).toBeInTheDocument();
    expect(within(gaveta).getByText('Registrada por')).toBeInTheDocument();
    expect(within(gaveta).getByText('Ator Teste')).toBeInTheDocument();
    expect(within(gaveta).queryByText('Registrada')).not.toBeInTheDocument();
    await waitFor(() => expect(gaveta.contains(document.activeElement)).toBe(true));

    esc();

    // Fechado, o AntD mantém o painel no DOM, sem a classe de aberto.
    await waitFor(() => expect(gaveta.closest('.ant-drawer')).not.toHaveClass('ant-drawer-open'));
    await waitFor(async () => expect(await linha()).toHaveFocus());
  });

  test('reabrir o detalhe busca de novo: a mudança feita na lista aparece', async () => {
    const user = userEvent.setup();
    subirServidor();
    montar();
    const gaveta = await abrirDetalhe(user);
    esc();
    await waitFor(() => expect(gaveta.closest('.ant-drawer')).not.toHaveClass('ant-drawer-open'));

    await user.click(screen.getByRole('button', { name: 'Marcar como concluída: Sobral · CE (nº 5)' }));
    await screen.findByText('Demanda nº 5 concluída.');
    await user.click(await linha());

    await waitFor(() =>
      expect(
        within(gaveta).getByRole('combobox', { name: 'Situação da demanda' }).closest('.ant-select'),
      ).toHaveTextContent('Concluída'),
    );
  });

  test('mudar a situação no detalhe grava e avisa', async () => {
    const user = userEvent.setup();
    const servidor = subirServidor();
    montar();
    const gaveta = await abrirDetalhe(user);

    await user.click(within(gaveta).getByRole('combobox', { name: 'Situação da demanda' }));
    await user.click(await screen.findByTitle('Aguardando outra área'));

    expect(await screen.findByText('Situação atualizada.')).toBeInTheDocument();
    expect(servidor.feitos('PATCH', /\/demandas\/5\/$/).map((p) => p.corpo)).toEqual([{ situacao: 'AGUARDANDO_AREA' }]);
  });

  test('encaminhamento vazio avisa e não grava; preenchido entra na linha do tempo', async () => {
    const user = userEvent.setup();
    const servidor = subirServidor();
    montar();
    const gaveta = await abrirDetalhe(user);
    const campo = within(gaveta).getByRole('textbox', { name: 'Novo encaminhamento' });

    await user.type(campo, '   ');
    await user.click(within(gaveta).getByRole('button', { name: 'Registrar encaminhamento' }));

    expect(await screen.findByText('Escreva o encaminhamento antes de registrar.')).toBeInTheDocument();
    expect(campo).toHaveFocus();
    expect(servidor.feitos('POST', /encaminhamentos/)).toEqual([]);

    await user.clear(campo);
    await user.type(campo, 'Pedi à Logística o rastreio.');
    await user.click(within(gaveta).getByRole('button', { name: 'Registrar encaminhamento' }));

    expect(await within(gaveta).findByText('Pedi à Logística o rastreio.', { selector: 'li *' })).toBeInTheDocument();
    expect(servidor.feitos('POST', /encaminhamentos/)[0]!.corpo).toEqual({ texto: 'Pedi à Logística o rastreio.' });
    expect(campo).toHaveValue('');
    const confirmacao = within(gaveta).getByRole('status');
    expect(confirmacao).toHaveTextContent('Encaminhamento registrado.');
    expect(confirmacao).toHaveFocus();
  });

  test('o 2º encaminhamento falha: a confirmação do 1º sai, o texto não gravado fica no campo; o 3º volta a confirmar', async () => {
    const user = userEvent.setup();
    subirServidor();
    montar();
    const gaveta = await abrirDetalhe(user);
    const campo = within(gaveta).getByRole('textbox', { name: 'Novo encaminhamento' });

    await user.type(campo, 'Primeiro encaminhamento.');
    await user.click(within(gaveta).getByRole('button', { name: 'Registrar encaminhamento' }));
    const anterior = await within(gaveta).findByRole('status');
    expect(anterior).toHaveTextContent('Encaminhamento registrado.');

    server.use(
      http.post(
        `${URL_DEMANDAS}:id/encaminhamentos/`,
        () => HttpResponse.json({ detail: 'Falha simulada.' }, { status: 500 }),
        { once: true },
      ),
    );
    await user.type(campo, 'Segundo encaminhamento.');
    await user.click(within(gaveta).getByRole('button', { name: 'Registrar encaminhamento' }));

    expect(await screen.findByText('Não foi possível registrar: Falha simulada.')).toBeInTheDocument();
    expect(anterior).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).toBeNull();
    expect(campo).toHaveValue('Segundo encaminhamento.');

    // O mesmo texto, de novo: agora grava, e a confirmação volta (outro elemento) com o foco.
    await user.click(within(gaveta).getByRole('button', { name: 'Registrar encaminhamento' }));

    const nova = await within(gaveta).findByRole('status');
    expect(nova).not.toBe(anterior);
    expect(nova).toHaveTextContent('Encaminhamento registrado.');
    expect(nova).toHaveFocus();
    expect(await within(gaveta).findByText('Segundo encaminhamento.', { selector: 'li *' })).toBeInTheDocument();
    expect(campo).toHaveValue('');
  });

  test('encaminhamento vazio depois de um registrado: a confirmação anterior sai, o aviso fica', async () => {
    const user = userEvent.setup();
    subirServidor();
    montar();
    const gaveta = await abrirDetalhe(user);
    const campo = within(gaveta).getByRole('textbox', { name: 'Novo encaminhamento' });

    await user.type(campo, 'Primeiro encaminhamento.');
    await user.click(within(gaveta).getByRole('button', { name: 'Registrar encaminhamento' }));
    const anterior = await within(gaveta).findByRole('status');
    // Espera o detalhe recarregar: com a gravação ainda em curso o botão ignora o clique.
    await within(gaveta).findByText('Primeiro encaminhamento.', { selector: 'li *' });

    await user.type(campo, '   ');
    await user.click(within(gaveta).getByRole('button', { name: 'Registrar encaminhamento' }));

    expect(await screen.findByText('Escreva o encaminhamento antes de registrar.')).toBeInTheDocument();
    expect(anterior).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).toBeNull();
    expect(campo).toHaveFocus();
  });
});

describe('DemandasPage — corrigir', () => {
  test('o formulário vem preenchido, grava os campos e volta ao detalhe', async () => {
    const user = userEvent.setup();
    const servidor = subirServidor();
    montar();
    const gaveta = await abrirDetalhe(user);

    await user.click(within(gaveta).getByRole('button', { name: 'Corrigir' }));

    const descricao = await within(gaveta).findByRole('textbox', { name: 'O que o município pediu ou relatou' });
    expect(descricao).toHaveValue('Kit do professor chegou incompleto');
    expect(within(gaveta).getByRole('textbox', { name: 'Cargo do contato no município' })).toHaveValue(
      'Secretária de Educação',
    );
    expect(within(gaveta).getByRole('textbox', { name: 'Pessoa de contato no município' })).toHaveValue('Pessoa de Teste');
    expect(within(gaveta).getByRole('radio', { name: 'Insatisfação' })).toBeChecked();
    expect(within(gaveta).getByRole('radio', { name: 'Telefone' })).toBeChecked();
    expect(within(gaveta).getByRole('textbox', { name: 'Data do contato' })).toHaveValue('10/12/2026');
    expect(within(gaveta).getByRole('textbox', { name: 'Prazo para retornar ao município' })).toHaveValue('20/12/2026');

    // Marcar Galpão numa correção não troca o prazo que já estava gravado.
    await user.click(within(gaveta).getByRole('checkbox', { name: 'Galpão' }));
    await user.clear(descricao);
    await user.type(descricao, 'Faltou o caderno de atividades.');
    await user.click(within(gaveta).getByRole('button', { name: 'Salvar correção' }));

    const confirmacao = await within(gaveta).findByRole('status');
    expect(confirmacao).toHaveTextContent('Demanda corrigida.');
    expect(servidor.feitos('PATCH', /\/demandas\/5\/$/).map((p) => p.corpo)).toEqual([
      {
        municipio: 10,
        colecao: 3,
        data_contato: '2026-12-10',
        canal: 'TELEFONE',
        tipo: 'INSATISFACAO',
        categoria: 1,
        descricao: 'Faltou o caderno de atividades.',
        prazo: '2026-12-20',
        areas: ['LOGISTICA', 'GALPAO'],
        contato_cargo: 'Secretária de Educação',
        contato_nome: 'Pessoa de Teste',
        observacao_interna: 'Ligar de manhã',
      },
    ]);
    expect(await within(gaveta).findByText('Faltou o caderno de atividades.')).toBeInTheDocument();
    // O foco vai para a confirmação, não para o botão: quem usa leitor de tela ouve "Demanda corrigida."
    expect(confirmacao).toHaveFocus();
  });

  test('trocar o município atualiza o título do painel', async () => {
    const user = userEvent.setup();
    subirServidor();
    montar();
    const gaveta = await abrirDetalhe(user);
    expect(gaveta).toHaveAccessibleName('Sobral · CE');

    await user.click(within(gaveta).getByRole('button', { name: 'Corrigir' }));
    await user.click(await within(gaveta).findByRole('combobox', { name: 'Município' }));
    await user.click(await screen.findByTitle('Itagi · BA'));
    await user.click(within(gaveta).getByRole('button', { name: 'Salvar correção' }));

    await screen.findByText('Demanda corrigida.');
    await waitFor(() => expect(gaveta).toHaveAccessibleName('Itagi · BA'));
  });

  test('"Cancelar" e Esc voltam ao detalhe sem gravar; o Esc do calendário só fecha o calendário', async () => {
    const user = userEvent.setup();
    const servidor = subirServidor();
    montar();
    const gaveta = await abrirDetalhe(user);

    await user.click(within(gaveta).getByRole('button', { name: 'Corrigir' }));
    await within(gaveta).findByRole('button', { name: 'Salvar correção' });
    await user.click(within(gaveta).getByRole('button', { name: 'Cancelar' }));
    expect(await within(gaveta).findByRole('button', { name: 'Corrigir' })).toHaveFocus();

    await user.click(within(gaveta).getByRole('button', { name: 'Corrigir' }));
    await within(gaveta).findByRole('button', { name: 'Salvar correção' });
    await user.click(within(gaveta).getByRole('textbox', { name: 'Data do contato' }));
    esc();
    expect(within(gaveta).getByRole('button', { name: 'Salvar correção' })).toBeInTheDocument();

    await user.click(within(gaveta).getByRole('textbox', { name: 'Cargo do contato no município' }));
    esc();

    expect(await within(gaveta).findByRole('button', { name: 'Corrigir' })).toBeInTheDocument();
    expect(servidor.feitos('PATCH', /\/demandas\//)).toEqual([]);
  });

  test('a categoria desativada que a demanda já tem continua escolhida', async () => {
    const user = userEvent.setup();
    const servidor = subirServidor({ demandas: [demanda({ categoria: 9, categoria_nome: 'Categoria antiga' })] });
    montar();
    const gaveta = await abrirDetalhe(user);

    await user.click(within(gaveta).getByRole('button', { name: 'Corrigir' }));
    expect(await within(gaveta).findByText('Categoria antiga (inativa)')).toBeInTheDocument();
    await user.click(within(gaveta).getByRole('button', { name: 'Salvar correção' }));

    await screen.findByText('Demanda corrigida.');
    expect(servidor.feitos('PATCH', /\/demandas\/5\/$/)[0]!.corpo).toMatchObject({ categoria: 9 });
  });
});

describe('DemandasPage — só leitura', () => {
  test('sem botões de escrita na lista e no detalhe', async () => {
    const user = userEvent.setup();
    const { contato_nome: _nome, observacao_interna: _obs, ...semDadosInternos } = demanda();
    subirServidor({ demandas: [semDadosInternos] });
    montar(LEITURA);
    await linha();

    expect(screen.queryByRole('link', { name: 'Nova demanda' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Categorias' })).not.toBeInTheDocument();
    // O relatório mensal é leitura: quem só lê também chega a ele daqui.
    expect(screen.getByRole('link', { name: 'Relatório mensal' })).toHaveAttribute('href', '/relacionamento/relatorio');
    expect(screen.queryByRole('button', { name: /^Marcar como concluída/ })).not.toBeInTheDocument();

    const gaveta = await abrirDetalhe(user);
    expect(within(gaveta).getByText('Secretária de Educação')).toBeInTheDocument();
    expect(within(gaveta).getByText('Aberta')).toBeInTheDocument();
    expect(within(gaveta).queryByRole('button', { name: 'Corrigir' })).not.toBeInTheDocument();
    expect(within(gaveta).queryByRole('combobox')).not.toBeInTheDocument();
    expect(within(gaveta).queryByRole('textbox')).not.toBeInTheDocument();
    expect(within(gaveta).queryByText('Observação interna')).not.toBeInTheDocument();
  });

  test('vazio de quem só lê não chama para registrar', async () => {
    subirServidor({ demandas: [] });
    montar(LEITURA);

    expect(await screen.findByText('Ainda não há demandas registradas')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Registrar a primeira demanda' })).not.toBeInTheDocument();
  });
});
