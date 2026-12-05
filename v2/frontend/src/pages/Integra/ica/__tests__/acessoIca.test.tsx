/**
 * Trava de acesso do ICA (decisão do dono de 03/12/2026, saída A): as policies `access_ica` (telas do ICA) e
 * `manage_ica_pesos` (Configurações do ICA e Comparativo) vêm do servidor (`/api/me/policies/`). Quem não tem vê uma tela
 * de "sem acesso" com o caminho de volta, e o menu esconde o que a pessoa não abre.
 */
import { screen, within } from '@testing-library/react';
import { describe, expect, test } from 'vitest';

import { renderTelaIca } from './telaIca';

/** O que o servidor entrega a cada papel (`test_rbac_access_ica.py`). */
const SO_A_INTEGRA = ['access_integra'];
const GERENTE_DA_SUPERINTENDENCIA = ['access_integra', 'access_ica'];
const SPE = ['access_integra', 'access_ica', 'manage_ica_pesos'];

const TELAS_DO_ICA = [
  '/integra/ica',
  '/integra/ica/coordenador/101',
  '/integra/ica/simulador',
  '/integra/ica/configuracoes',
  '/integra/ica/pesos',
  '/integra/ica/gerencias',
  '/integra/ica/comparativo',
  '/integra/ica/historico',
  '/integra/ica/alertas',
];

describe('ICA — trava de acesso', { timeout: 20000 }, () => {
  test.each(TELAS_DO_ICA)('sem access_ica (conta só com a Integra): %s mostra "sem acesso" e volta para a Integra', async (rota) => {
    const { unmount } = renderTelaIca(rota, SO_A_INTEGRA);
    expect(await screen.findByRole('heading', { level: 1, name: 'Sem acesso a esta tela' })).toBeInTheDocument();
    // Quem não abre o ICA não é mandado pedir acesso à SPE (decisão do dono de 03/12/2026).
    expect(screen.getByText('Sua conta não abre o ICA.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voltar para a Integra' })).toHaveAttribute('href', '/integra');
    // Nada do ICA aparece: nem o menu local, nem o aviso de quem vê, nem os dados.
    expect(screen.queryByRole('navigation', { name: 'Telas do ICA' })).not.toBeInTheDocument();
    expect(screen.queryByText(/^Na versão real, quem vê esta tela: /)).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    unmount();
  });

  test('gerente da Superintendência: abre o Painel, e o menu não mostra Pesos e faixas nem Comparativo', async () => {
    renderTelaIca('/integra/ica', GERENTE_DA_SUPERINTENDENCIA);
    expect(await screen.findByRole('heading', { level: 1, name: 'Painel do ICA' })).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Telas do ICA' });
    expect(within(nav).getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual([
      '/integra/ica',
      '/integra/ica/simulador',
      '/integra/ica/gerencias',
      '/integra/ica/historico',
      '/integra/ica/alertas',
    ]);
  });

  test.each(['/integra/ica/configuracoes', '/integra/ica/pesos', '/integra/ica/comparativo'])(
    'gerente da Superintendência: %s mostra "sem acesso" e volta para o Painel do ICA',
    async (rota) => {
      renderTelaIca(rota, GERENTE_DA_SUPERINTENDENCIA);
      expect(await screen.findByRole('heading', { level: 1, name: 'Sem acesso a esta tela' })).toBeInTheDocument();
      expect(screen.getByText('Sua conta não abre esta tela do ICA. Se você precisa dela, fale com a SPE.')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Voltar ao Painel do ICA' })).toHaveAttribute('href', '/integra/ica');
      expect(screen.queryByRole('heading', { level: 1, name: /Configurações do ICA|Comparativo de pesos/ })).not.toBeInTheDocument();
    },
  );

  test('SPE: abre as Configurações do ICA, e o menu mostra as 7 telas, com Configurações por último', async () => {
    renderTelaIca('/integra/ica/configuracoes', SPE);
    expect(await screen.findByRole('heading', { level: 1, name: 'Configurações do ICA' })).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Telas do ICA' });
    const links = within(nav).getAllByRole('link');
    expect(links).toHaveLength(7);
    expect(links.at(-1)).toHaveTextContent('Configurações');
    expect(links.at(-1)).toHaveAttribute('href', '/integra/ica/configuracoes');
    expect(links.at(-1)).toHaveAttribute('aria-current', 'page');
  });

  test('o endereço antigo /integra/ica/pesos leva às Configurações do ICA (decisão do dono de 03/12/2026)', async () => {
    renderTelaIca('/integra/ica/pesos', SPE);
    expect(await screen.findByRole('heading', { level: 1, name: 'Configurações do ICA' })).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Telas do ICA' });
    expect(within(nav).getByRole('link', { name: 'Configurações' })).toHaveAttribute('aria-current', 'page');
  });

  test('o aviso do topo diz quem abre a tela no protótipo', async () => {
    const { unmount } = renderTelaIca('/integra/ica', SPE);
    const nota = (await screen.findByText(/^Na versão real, quem vê esta tela: /)).closest('[role="note"]');
    expect(nota).toHaveTextContent(
      'No protótipo, abrem o ICA a SPE, as 5 gerentes da Superintendência, a Diretoria (como a Líder do NFP) e os superusuários.',
    );
    unmount();
    renderTelaIca('/integra/ica/comparativo', SPE);
    const notaComparativo = (await screen.findByText(/^Na versão real, quem vê esta tela: /)).closest('[role="note"]');
    // O aviso da versão real já diz "SPE e superusuários": a segunda frase não repete a primeira.
    expect(notaComparativo).toHaveTextContent(/^Na versão real, quem vê esta tela: SPE e superusuários\.\s*No protótipo também\.$/);
    expect(notaComparativo).not.toHaveTextContent(/No protótipo, abrem esta tela/);
  });
});
