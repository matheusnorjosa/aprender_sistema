/**
 * Nova demanda: validação com foco no 1º erro, prazo sugerido (1 dia; 7 com Logística ou Galpão),
 * payload do contrato, erro do servidor no campo e categorias vazias. API simulada (MSW).
 */
import '@ant-design/v5-patch-for-react-19'; // como o main.tsx: sem ele, os avisos do AntD não aparecem
import type { JSX } from 'react';
import { RouterProvider, createMemoryRouter, useLocation } from 'react-router';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { message } from 'antd';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import NovaDemandaPage from '../NovaDemandaPage';
import { server } from '../../../test/mocks/server';
import { URL_CATEGORIAS, URL_DEMANDAS, subirServidor } from './cenario';

beforeEach(() => {
  // 16/12 às 02:00 UTC é 15/12 às 23:00 em Fortaleza: "hoje" é o dia 15.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-16T02:00:00Z'));
});

afterEach(() => {
  message.destroy();
  vi.useRealTimers();
});

function ListaDeDemandas(): JSX.Element {
  const { state } = useLocation();
  return <p>Lista de demandas: {JSON.stringify(state)}</p>;
}

function montar(): void {
  // Data router, como o App monta: o aviso de saída (`useBlocker`) só funciona nele.
  const router = createMemoryRouter(
    [
      { path: '/relacionamento/demandas/nova', element: <NovaDemandaPage /> },
      { path: '/relacionamento/demandas', element: <ListaDeDemandas /> },
    ],
    { initialEntries: ['/relacionamento/demandas/nova'] },
  );
  render(<RouterProvider router={router} />);
}

type Usuario = ReturnType<typeof userEvent.setup>;

const campo = (nome: string): HTMLElement => screen.getByRole('textbox', { name: nome });
const prazo = (): HTMLElement => campo('Prazo para retornar ao município');
const salvar = (): HTMLElement => screen.getByRole('button', { name: 'Salvar demanda' });

async function escolher(user: Usuario, combobox: string, opcao: string): Promise<void> {
  await user.click(screen.getByRole('combobox', { name: combobox }));
  await user.click(await screen.findByTitle(opcao));
}

async function preencherOEssencial(user: Usuario): Promise<void> {
  await escolher(user, 'Município', 'Sobral · CE');
  await user.click(screen.getByRole('radio', { name: 'Pedido extra' }));
  await escolher(user, 'Categoria', 'Material e entrega');
  await user.type(campo('O que o município pediu ou relatou'), '  Reposição de livros.  ');
  await user.type(campo('Cargo do contato no município'), 'Secretária de Educação');
}

/** A tela pronta: as opções chegaram. */
async function pronta(): Promise<void> {
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Categoria' })).toBeEnabled());
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Município' })).toBeEnabled());
}

describe('NovaDemandaPage', () => {
  test('começa com hoje de Fortaleza, WhatsApp e prazo de um dia', async () => {
    subirServidor();
    montar();
    await pronta();

    expect(campo('Data do contato')).toHaveValue('15/12/2026');
    expect(prazo()).toHaveValue('16/12/2026');
    expect(screen.getByRole('radio', { name: 'WhatsApp' })).toBeChecked();
    expect(screen.getByText('Prazo imediato, como de costume.')).toBeInTheDocument();
    // Os grupos têm nome: o leitor de tela diz a que pergunta cada opção responde.
    expect(screen.getByRole('radiogroup', { name: 'Como chegou' })).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: 'Tipo' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Áreas envolvidas' })).toBeInTheDocument();
  });

  test('salvar vazio mostra as mensagens, foca o primeiro erro e não grava', async () => {
    const user = userEvent.setup();
    const servidor = subirServidor();
    montar();
    await pronta();

    await user.click(salvar());

    for (const texto of [
      'Escolha o município.',
      'Escolha o tipo da demanda.',
      'Escolha a categoria.',
      'Descreva o que o município pediu ou relatou.',
      'Informe o cargo do contato no município.',
    ]) {
      expect(await screen.findByText(texto)).toBeInTheDocument();
    }
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Município' })).toHaveFocus());
    expect(servidor.feitos('POST', /demandas/)).toEqual([]);
  });

  test('com o município escolhido, o 1º erro é o tipo: o foco vai na primeira opção', async () => {
    const user = userEvent.setup();
    subirServidor();
    montar();
    await pronta();
    await escolher(user, 'Município', 'Sobral · CE');

    await user.click(salvar());

    await waitFor(() => expect(screen.getByRole('radio', { name: 'Satisfação' })).toHaveFocus());
  });

  test('Logística ou Galpão sobe o prazo para 7 dias, até a pessoa mexer nele', async () => {
    const user = userEvent.setup();
    subirServidor();
    montar();
    await pronta();

    await user.click(screen.getByRole('checkbox', { name: 'Logística' }));
    expect(prazo()).toHaveValue('22/12/2026');
    expect(screen.getByText('Com Logística ou Galpão o prazo costuma ser maior: sugerimos 7 dias.')).toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: 'Logística' }));
    expect(prazo()).toHaveValue('16/12/2026');

    await user.clear(prazo());
    await user.type(prazo(), '30/12/2026{Enter}');
    await user.click(screen.getByRole('checkbox', { name: 'Galpão' }));
    expect(prazo()).toHaveValue('30/12/2026');
  });

  test('grava o contrato da criação e volta à lista com o aviso', async () => {
    const user = userEvent.setup();
    const servidor = subirServidor();
    montar();
    await pronta();
    await preencherOEssencial(user);
    await user.click(screen.getByRole('checkbox', { name: 'Galpão' }));
    await user.click(screen.getByRole('checkbox', { name: 'DAT' }));

    await user.click(salvar());

    // O aviso vai junto na navegação: a lista o mostra e leva o foco até ele.
    expect(await screen.findByText('Lista de demandas: {"gravou":true,"aviso":"Demanda nº 99 registrada."}')).toBeInTheDocument();
    expect(servidor.feitos('POST', /\/demandas\/$/).map((p) => p.corpo)).toEqual([
      {
        municipio: 10,
        colecao: null,
        data_contato: '2026-12-15',
        canal: 'WHATSAPP',
        tipo: 'PEDIDO_EXTRA',
        categoria: 1,
        descricao: 'Reposição de livros.',
        prazo: '2026-12-22',
        areas: ['GALPAO', 'DAT'],
        contato_cargo: 'Secretária de Educação',
        contato_nome: '',
        observacao_interna: '',
      },
    ]);
  });

  test('o erro do servidor aparece no campo, sem sair da tela', async () => {
    const user = userEvent.setup();
    subirServidor();
    server.use(
      http.post(URL_DEMANDAS, () =>
        HttpResponse.json(
          {
            detail: 'Erro de validação.',
            errors: { contato_nome: ['Não informe telefone, e-mail ou CPF: só o cargo e o nome.'] },
          },
          { status: 400 },
        ),
      ),
    );
    montar();
    await pronta();
    await preencherOEssencial(user);
    await user.type(campo('Pessoa de contato no município'), '85999998888');

    await user.click(salvar());

    expect(await screen.findByText('Não informe telefone, e-mail ou CPF: só o cargo e o nome.')).toBeInTheDocument();
    await waitFor(() => expect(campo('Pessoa de contato no município')).toHaveFocus());
    expect(screen.queryByText(/^Lista de demandas/)).not.toBeInTheDocument();
    expect(campo('O que o município pediu ou relatou')).toHaveValue('  Reposição de livros.  ');
  });

  test('o erro do servidor sai quando a pessoa corrige o campo', async () => {
    const user = userEvent.setup();
    subirServidor();
    server.use(
      http.post(URL_DEMANDAS, () =>
        HttpResponse.json(
          {
            detail: 'Erro de validação.',
            errors: {
              data_contato: ['A data do contato não pode ser no futuro.'],
              contato_nome: ['Não informe telefone, e-mail ou CPF: só o cargo e o nome.'],
              observacao_interna: ['Não escreva telefone, e-mail ou CPF.'],
            },
          },
          { status: 400 },
        ),
      ),
    );
    montar();
    await pronta();
    await preencherOEssencial(user);
    await user.click(salvar());
    expect(await screen.findByText('A data do contato não pode ser no futuro.')).toBeInTheDocument();

    await user.clear(campo('Data do contato'));
    await user.type(campo('Data do contato'), '14/12/2026{Enter}');
    await user.type(campo('Pessoa de contato no município'), 'Maria');
    await user.type(campo('Observação interna'), 'Retornar à tarde.');

    // Campo sem regra no formulário: sem limpar, o erro ficaria vermelho depois de corrigido.
    await waitFor(() => {
      expect(screen.queryByText('A data do contato não pode ser no futuro.')).not.toBeInTheDocument();
      expect(screen.queryByText('Não informe telefone, e-mail ou CPF: só o cargo e o nome.')).not.toBeInTheDocument();
      expect(screen.queryByText('Não escreva telefone, e-mail ou CPF.')).not.toBeInTheDocument();
    });
  });

  test('erro em "Mais detalhes" abre o bloco mesmo quando o primeiro erro está fora dele', async () => {
    const user = userEvent.setup();
    subirServidor();
    server.use(
      http.post(URL_DEMANDAS, () =>
        HttpResponse.json(
          {
            detail: 'Erro de validação.',
            errors: {
              descricao: ['Não escreva telefone, e-mail ou CPF.'],
              contato_nome: ['Não informe telefone, e-mail ou CPF: só o cargo e o nome.'],
            },
          },
          { status: 400 },
        ),
      ),
    );
    montar();
    await pronta();
    await preencherOEssencial(user);
    const detalhes = campo('Pessoa de contato no município').closest('details')!;
    expect(detalhes).not.toHaveAttribute('open');

    await user.click(salvar());

    await waitFor(() => expect(detalhes).toHaveAttribute('open'));
    await waitFor(() => expect(campo('O que o município pediu ou relatou')).toHaveFocus());
  });

  test('Enter no campo de data confirma a data e não envia o formulário', async () => {
    const user = userEvent.setup();
    const servidor = subirServidor();
    montar();
    await pronta();
    await preencherOEssencial(user);

    await user.clear(campo('Data do contato'));
    await user.type(campo('Data do contato'), '14/12/2026{Enter}');
    // O envio do formulário é assíncrono: dá tempo de ele acontecer antes de conferir que não houve.
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(servidor.feitos('POST', /demandas/)).toEqual([]);
    expect(campo('Data do contato')).toHaveValue('14/12/2026');
  });

  test('o calendário do contato não oferece data futura, e a mensagem do servidor segue valendo', async () => {
    const user = userEvent.setup();
    subirServidor();
    server.use(
      http.post(URL_DEMANDAS, () =>
        HttpResponse.json(
          { detail: 'Erro de validação.', errors: { data_contato: ['A data do contato não pode ser futura.'] } },
          { status: 400 },
        ),
      ),
    );
    montar();
    await pronta();

    await user.click(campo('Data do contato'));
    const celula = (dia: string): Element => document.querySelector(`td[title="${dia}"]`)!;
    expect(celula('2026-12-15')).not.toHaveClass('ant-picker-cell-disabled');
    expect(celula('2026-12-16')).toHaveClass('ant-picker-cell-disabled');
    await user.keyboard('{Escape}');

    await preencherOEssencial(user);
    await user.click(salvar());
    expect(await screen.findByText('A data do contato não pode ser futura.')).toBeInTheDocument();
  });

  test('a coleção tem busca por digitação, sem acento', async () => {
    const user = userEvent.setup();
    subirServidor();
    montar();
    await pronta();

    await user.type(screen.getByRole('combobox', { name: 'Coleção' }), 'matematica');

    expect(await screen.findByTitle('Matemática')).toBeInTheDocument();
    expect(screen.queryByTitle('Novo Lendo')).not.toBeInTheDocument();
  });

  test('só as categorias ativas entram na lista', async () => {
    const user = userEvent.setup();
    subirServidor();
    montar();
    await pronta();

    await user.click(screen.getByRole('combobox', { name: 'Categoria' }));

    expect(await screen.findByTitle('Formação e agenda')).toBeInTheDocument();
    expect(screen.queryByTitle(/Categoria antiga/)).not.toBeInTheDocument();
  });

  test('sem categoria ativa, aponta para "Gerenciar categorias"', async () => {
    subirServidor({ categorias: [{ id: 9, nome: 'Categoria antiga', ativa: false }] });
    montar();

    expect(await screen.findByText(/Ainda não há categoria ativa/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Gerenciar categorias/ })).toHaveAttribute('href', '/relacionamento/categorias');
  });

  test('"Gerenciar categorias" abre em outra aba, e na volta a categoria criada lá já está na lista', async () => {
    const user = userEvent.setup();
    subirServidor();
    montar();
    await pronta();
    const link = screen.getByRole('link', { name: 'Gerenciar categorias (abre em outra aba)' });
    expect(link).toHaveAttribute('target', '_blank');
    fireEvent.click(link);
    server.use(http.get(URL_CATEGORIAS, () => HttpResponse.json([{ id: 20, nome: 'Criada na outra aba', ativa: true }])));

    fireEvent.focus(window);
    await pronta();
    await user.click(screen.getByRole('combobox', { name: 'Categoria' }));
    expect(await screen.findByTitle('Criada na outra aba')).toBeInTheDocument();

    // Cada volta relê, não só a primeira.
    server.use(http.get(URL_CATEGORIAS, () => HttpResponse.json([{ id: 21, nome: 'Criada depois', ativa: true }])));
    fireEvent.focus(window);
    expect(await screen.findByTitle('Criada depois')).toBeInTheDocument();
  });

  test('sair com algo preenchido pergunta antes', async () => {
    const user = userEvent.setup();
    subirServidor();
    montar();
    await pronta();
    await user.type(campo('O que o município pediu ou relatou'), 'Reposição');

    await user.click(screen.getByRole('link', { name: 'Voltar às demandas' }));
    const aviso = await screen.findByRole('dialog', { name: 'Sair sem salvar?' });
    await user.click(within(aviso).getByRole('button', { name: 'Continuar preenchendo' }));
    expect(screen.getByDisplayValue('Reposição')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cancelar', hidden: true }));
    await user.click(await screen.findByRole('button', { name: 'Sair e descartar' }));
    expect(await screen.findByText(/^Lista de demandas/)).toBeInTheDocument();
  });

  test('sair enquanto grava também pergunta; se gravou, a pergunta some', async () => {
    const user = userEvent.setup();
    subirServidor();
    let responder: () => void = () => undefined;
    const espera = new Promise<void>((resolve) => {
      responder = resolve;
    });
    server.use(
      http.post(URL_DEMANDAS, async () => {
        await espera;
        return HttpResponse.json({ id: 99 }, { status: 201 });
      }),
    );
    montar();
    await pronta();
    await preencherOEssencial(user);
    await user.click(salvar());
    await user.click(screen.getByRole('link', { name: 'Voltar às demandas' }));
    expect(await screen.findByRole('dialog', { name: 'Sair sem salvar?' })).toBeInTheDocument();

    responder();
    expect(await screen.findByText(/"aviso":"Demanda nº 99 registrada\."/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('sem mexer em nada, o Voltar sai sem perguntar', async () => {
    const user = userEvent.setup();
    subirServidor();
    montar();
    await pronta();
    await user.click(screen.getByRole('link', { name: 'Voltar às demandas' }));
    expect(await screen.findByText(/^Lista de demandas/)).toBeInTheDocument();
  });

  test('município que não carrega avisa e deixa tentar de novo', async () => {
    const user = userEvent.setup();
    subirServidor();
    server.use(
      http.get('/api/options/municipios/', () => HttpResponse.json({ detail: 'Falha simulada.' }, { status: 500 }), {
        once: true,
      }),
    );
    montar();

    expect(await screen.findByText('Não foi possível carregar os municípios.')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Município' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Tentar de novo: carregar os municípios' }));

    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Município' })).toBeEnabled());
  });
});
