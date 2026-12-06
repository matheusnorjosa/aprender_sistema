/**
 * Configurações do Deslocamento (decisão do dono de 03/12/2026): só de leitura, último item do menu, só para a SPE e os
 * superusuários (`manage_ica_pesos`, a mesma das Configurações do ICA). Quem digita o endereço sem poder vê "Sem acesso".
 */
import { screen, within } from '@testing-library/react';
import { describe, expect, test } from 'vitest';

import { FAIXAS_DESLOCAMENTO } from '../../dados/deslocamento';
import { renderTelaDeslocamento } from './telaDeslocamento';

const SPE = ['access_integra', 'access_ica', 'manage_ica_pesos'];
const GERENTE_DA_SUPERINTENDENCIA = ['access_integra', 'access_ica'];
const DIRETORIA = ['access_integra'];

describe('Deslocamento — Configurações', { timeout: 20000 }, () => {
  test('SPE: Configurações é o último item do menu', async () => {
    renderTelaDeslocamento('/integra/deslocamento', SPE);
    const menu = await screen.findByRole('navigation', { name: 'Telas do Deslocamento' });
    const links = within(menu).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual([
      'Tempos por município',
      'Como o tempo é calculado',
      'Soma por coordenador',
      'Configurações',
    ]);
    expect(links.at(-1)).toHaveAttribute('href', '/integra/deslocamento/configuracoes');
  });

  test.each([
    ['gerente da Superintendência', GERENTE_DA_SUPERINTENDENCIA],
    ['Diretoria', DIRETORIA],
  ])('%s: o menu não mostra Configurações e o endereço mostra "Sem acesso"', async (_papel, policies) => {
    const { unmount } = renderTelaDeslocamento('/integra/deslocamento', policies);
    const menu = await screen.findByRole('navigation', { name: 'Telas do Deslocamento' });
    expect(within(menu).queryByRole('link', { name: 'Configurações' })).not.toBeInTheDocument();
    unmount();
    renderTelaDeslocamento('/integra/deslocamento/configuracoes', policies);
    expect(await screen.findByRole('heading', { level: 1, name: 'Sem acesso a esta tela' })).toBeInTheDocument();
    expect(screen.getByText('Sua conta não abre esta tela do Deslocamento. Se você precisa dela, fale com a SPE.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voltar aos tempos por município' })).toHaveAttribute('href', '/integra/deslocamento');
    expect(screen.queryByRole('heading', { level: 1, name: 'Configurações do Deslocamento' })).not.toBeInTheDocument();
  });

  test('SPE: só leitura, com as faixas, o tempo do meio, o aviso da versão real e os links', async () => {
    renderTelaDeslocamento('/integra/deslocamento/configuracoes', SPE);
    expect(await screen.findByRole('heading', { level: 1, name: 'Configurações do Deslocamento' })).toBeInTheDocument();
    const menu = screen.getByRole('navigation', { name: 'Telas do Deslocamento' });
    expect(within(menu).getByRole('link', { name: 'Configurações' })).toHaveAttribute('aria-current', 'page');
    expect(
      screen.getByText('Edição na versão real: hoje estes valores vêm do relatório de deslocamento e não mudam pela tela.'),
    ).toBeInTheDocument();
    // As faixas e os limites vêm dos dados do relatório, com a mesma etiqueta das outras telas.
    const faixas = screen.getByRole('list', { name: 'Faixas e limites de ida e volta' });
    expect(within(faixas).getAllByRole('listitem').map((li) => li.textContent)).toEqual(
      FAIXAS_DESLOCAMENTO.map((f) => `${f.rotulo}: ${f.descricao}`),
    );
    expect(screen.getByRole('region', { name: 'Tempo do meio' })).toHaveTextContent('17h45 de ida e volta');
    const vejaTambem = screen.getByRole('region', { name: 'Veja também' });
    expect(within(vejaTambem).getByRole('link', { name: 'Tempos por município' })).toHaveAttribute('href', '/integra/deslocamento');
    expect(within(vejaTambem).getByRole('link', { name: 'Como o tempo é calculado' })).toHaveAttribute(
      'href',
      '/integra/deslocamento/regras',
    );
    // Só de leitura: nenhum campo e nenhum botão de salvar.
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(screen.queryAllByRole('spinbutton')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /Salvar/ })).not.toBeInTheDocument();
  });
});
