/**
 * Categorias de demanda: adicionar, renomear, ativar e desativar. API simulada (MSW).
 */
import '@ant-design/v5-patch-for-react-19'; // como o main.tsx: sem ele, os avisos do AntD não aparecem
import { MemoryRouter } from 'react-router';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { message } from 'antd';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, test } from 'vitest';

import CategoriasPage from '../CategoriasPage';
import { server } from '../../../test/mocks/server';
import { URL_CATEGORIAS, subirServidor } from './cenario';

afterEach(() => message.destroy());

function montar(): void {
  render(
    <MemoryRouter initialEntries={['/relacionamento/categorias']}>
      <CategoriasPage />
    </MemoryRouter>,
  );
}

const nomeDe = (categoria: string): Promise<HTMLElement> =>
  screen.findByRole('textbox', { name: `Nome da categoria ${categoria}` });

describe('CategoriasPage', () => {
  test('lista nome, total de demandas e situação', async () => {
    subirServidor();
    montar();

    expect(await nomeDe('Material e entrega')).toHaveValue('Material e entrega');
    // A situação é etiqueta; o botão diz o que ele faz.
    const ativa = screen.getByRole('button', { name: 'Desativar a categoria Material e entrega' });
    expect(ativa).toHaveTextContent('Desativar');
    expect(ativa.closest('tr')).toHaveTextContent('AtivaDesativar');
    expect(screen.getByRole('button', { name: 'Ativar a categoria Categoria antiga' }).closest('tr')).toHaveTextContent('InativaAtivar');
    expect((await nomeDe('Material e entrega')).closest('tr')).toHaveTextContent('2');
    expect(screen.getByRole('link', { name: 'Voltar às demandas' })).toHaveAttribute('href', '/relacionamento/demandas');
  });

  test('adicionar: recusa vazio, grava o nome e volta o foco ao campo', async () => {
    const user = userEvent.setup();
    const servidor = subirServidor();
    montar();
    await nomeDe('Material e entrega');
    const campo = screen.getByRole('textbox', { name: 'Nome da nova categoria' });

    await user.click(screen.getByRole('button', { name: 'Adicionar categoria' }));
    expect(await screen.findByText('Escreva o nome da categoria.')).toBeInTheDocument();
    expect(servidor.feitos('POST', /categorias/)).toEqual([]);

    await user.type(campo, '  Elogios e sugestões ');
    await user.click(screen.getByRole('button', { name: 'Adicionar categoria' }));

    // O foco vai para a confirmação (região de status): quem usa leitor de tela ouve o resultado.
    const confirmacao = await screen.findByRole('status');
    expect(confirmacao).toHaveTextContent('Categoria “Elogios e sugestões” adicionada.');
    expect(confirmacao).toHaveFocus();
    expect(servidor.feitos('POST', /categorias/)[0]!.corpo).toEqual({ nome: 'Elogios e sugestões', ativa: true });
    expect(await nomeDe('Elogios e sugestões')).toBeInTheDocument();
    expect(campo).toHaveValue('');
  });

  test('nome repetido: a mensagem do servidor aparece no campo', async () => {
    const user = userEvent.setup();
    subirServidor();
    server.use(
      http.post(URL_CATEGORIAS, () =>
        HttpResponse.json(
          { detail: 'Erro de validação.', errors: { nome: ['Já existe uma categoria com esse nome.'] } },
          { status: 400 },
        ),
      ),
    );
    montar();
    await nomeDe('Material e entrega');

    await user.type(screen.getByRole('textbox', { name: 'Nome da nova categoria' }), 'Material e entrega{Enter}');

    expect(await screen.findByText('Já existe uma categoria com esse nome.')).toBeInTheDocument();
  });

  test('a 2ª categoria é recusada: a confirmação da 1ª sai, o erro fica no campo; a 3ª volta a confirmar', async () => {
    const user = userEvent.setup();
    subirServidor();
    montar();
    await nomeDe('Material e entrega');
    const campo = screen.getByRole('textbox', { name: 'Nome da nova categoria' });

    await user.type(campo, 'Elogios e sugestões{Enter}');
    const anterior = await screen.findByRole('status');
    expect(anterior).toHaveTextContent('Categoria “Elogios e sugestões” adicionada.');

    server.use(
      http.post(
        URL_CATEGORIAS,
        () =>
          HttpResponse.json(
            { detail: 'Erro de validação.', errors: { nome: ['Já existe uma categoria com esse nome.'] } },
            { status: 400 },
          ),
        { once: true },
      ),
    );
    await user.type(campo, 'Material e entrega{Enter}');

    expect(await screen.findByText('Já existe uma categoria com esse nome.')).toBeInTheDocument();
    expect(anterior).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).toBeNull();
    expect(campo).toHaveValue('Material e entrega');

    // A 3ª tentativa dá certo: a confirmação volta, com o texto novo e o foco.
    await user.clear(campo);
    await user.type(campo, 'Dúvidas frequentes{Enter}');

    const nova = await screen.findByRole('status');
    expect(nova).not.toBe(anterior);
    expect(nova).toHaveTextContent('Categoria “Dúvidas frequentes” adicionada.');
    expect(nova).toHaveFocus();
  });

  test('enviar o campo vazio depois de adicionar: a confirmação anterior sai, o erro fica no campo', async () => {
    const user = userEvent.setup();
    subirServidor();
    montar();
    await nomeDe('Material e entrega');

    await user.type(screen.getByRole('textbox', { name: 'Nome da nova categoria' }), 'Elogios e sugestões{Enter}');
    const anterior = await screen.findByRole('status');
    // Espera a lista recarregar: com a gravação ainda em curso o botão ignora o clique.
    await nomeDe('Elogios e sugestões');

    await user.click(screen.getByRole('button', { name: 'Adicionar categoria' }));

    expect(await screen.findByText('Escreva o nome da categoria.')).toBeInTheDocument();
    await waitFor(() => expect(anterior).not.toBeInTheDocument());
    expect(screen.queryByRole('status')).toBeNull();
  });

  test('renomear grava ao confirmar com Enter, uma vez só', async () => {
    const user = userEvent.setup();
    const servidor = subirServidor();
    montar();
    const campo = await nomeDe('Material e entrega');

    await user.clear(campo);
    await user.type(campo, 'Material e logística{Enter}');
    await user.tab();

    expect(await screen.findByText('Categoria renomeada.')).toBeInTheDocument();
    expect(servidor.feitos('PATCH', /categorias\/1\/$/).map((p) => p.corpo)).toEqual([{ nome: 'Material e logística' }]);
    expect(await nomeDe('Material e logística')).toHaveValue('Material e logística');
    // O total não some com a resposta da escrita, que não o traz.
    expect((await nomeDe('Material e logística')).closest('tr')).toHaveTextContent('2');
  });

  test('o nome quebra linha em vez de cortar, e colar com quebra vira um nome só', async () => {
    const user = userEvent.setup();
    const servidor = subirServidor();
    montar();
    const campo = await nomeDe('Material e entrega');
    // Numa linha só, a 360 px o nome aparecia cortado ("Formação e agend").
    expect(campo.tagName).toBe('TEXTAREA');

    await user.clear(campo);
    await user.paste('Material e entrega\ndas escolas');
    await user.keyboard('{Enter}');

    await waitFor(() =>
      expect(servidor.feitos('PATCH', /categorias\/1\/$/).map((p) => p.corpo)).toEqual([
        { nome: 'Material e entrega das escolas' },
      ]),
    );
  });

  test('renomear vazio ou recusado volta ao nome salvo', async () => {
    const user = userEvent.setup();
    const servidor = subirServidor();
    montar();
    const campo = await nomeDe('Material e entrega');

    await user.clear(campo);
    await user.tab();
    expect(await screen.findByText('Escreva o nome da categoria.')).toBeInTheDocument();
    expect(campo).toHaveValue('Material e entrega');
    expect(servidor.feitos('PATCH', /categorias/)).toEqual([]);

    server.use(
      http.patch(`${URL_CATEGORIAS}:id/`, () =>
        HttpResponse.json({ detail: 'Erro de validação.', errors: { nome: ['Já existe.'] } }, { status: 400 }),
      ),
    );
    await user.clear(campo);
    await user.type(campo, 'Formação e agenda{Enter}');

    expect(await screen.findByText('Não foi possível renomear: Já existe.')).toBeInTheDocument();
    await waitFor(() => expect(campo).toHaveValue('Material e entrega'));
  });

  test('desativar manda só `ativa` e o botão passa a Ativar, com o foco nele', async () => {
    const user = userEvent.setup();
    const servidor = subirServidor();
    montar();
    await nomeDe('Material e entrega');

    await user.click(screen.getByRole('button', { name: 'Desativar a categoria Material e entrega' }));

    const botao = await screen.findByRole('button', { name: 'Ativar a categoria Material e entrega' });
    expect(botao.closest('tr')).toHaveTextContent('InativaAtivar');
    expect(botao).toHaveFocus();
    expect(servidor.feitos('PATCH', /categorias\/1\/$/).map((p) => p.corpo)).toEqual([{ ativa: false }]);
    expect(await screen.findByText('Categoria “Material e entrega” desativada.')).toBeInTheDocument();
  });

  test('vazio diz o que fazer', async () => {
    subirServidor({ categorias: [] });
    montar();

    expect(await screen.findByText('Ainda não há categorias. Adicione a primeira para registrar demandas.')).toBeInTheDocument();
  });

  test('erro ao carregar: o motivo e "Tentar de novo"', async () => {
    const user = userEvent.setup();
    subirServidor();
    server.use(
      http.get(URL_CATEGORIAS, () => HttpResponse.json({ detail: 'Falha simulada.' }, { status: 500 }), { once: true }),
    );
    montar();

    expect(await screen.findByText('Falha simulada.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));

    expect(await nomeDe('Material e entrega')).toBeInTheDocument();
  });
});
