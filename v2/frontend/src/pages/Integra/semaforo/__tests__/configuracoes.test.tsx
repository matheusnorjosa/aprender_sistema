/**
 * Configurações do Semáforo (a Tela 11, que se chamava Administração; decisão do dono de 03/12/2026): o mesmo nome e o
 * mesmo lugar em cada ferramenta, último item do menu, só para a SPE e os superusuários (`manage_ica_pesos`, a policy das
 * Configurações do ICA). Na demonstração, o item aparece só no menu do perfil SPE, e só para quem tem a policy; quem
 * digita o endereço sem poder vê "Sem acesso a esta tela".
 */
import { screen, within } from '@testing-library/react';
import { describe, expect, test } from 'vitest';

import { gerarDadosSemaforo } from '../dados';
import { POLICIES_DA_SPE, renderTelaSemaforo } from './telaSemaforo';

const R = '/integra/semaforo';
const DADOS = gerarDadosSemaforo();
/** A gerente da Superintendência e a Diretoria: abrem a Integra e o ICA, mas não as Configurações (decisão do dono de 04/12/2026). */
const SEM_CONFIGURACOES = [
  ['gerente da Superintendência', ['access_integra', 'access_ica']],
  ['Diretoria', ['access_integra', 'access_ica']],
] as const;

describe('Semáforo — Configurações', { timeout: 20000 }, () => {
  test('SPE: "Configurações" é o último item do menu e o título começa com "Configurações"', async () => {
    renderTelaSemaforo(`${R}/configuracoes/parametros`, DADOS, POLICIES_DA_SPE);
    expect(await screen.findByRole('heading', { level: 1, name: 'Configurações · parâmetros do Semáforo' })).toBeInTheDocument();
    const links = within(screen.getByRole('navigation', { name: 'Telas do Semáforo' })).getAllByRole('link');
    expect(links.at(-1)).toHaveTextContent('Configurações');
    expect(links.at(-1)).toHaveAttribute('href', `${R}/configuracoes/parametros`);
    expect(screen.getByRole('navigation', { name: 'Áreas das configurações' })).toBeInTheDocument();
  });

  test.each(SEM_CONFIGURACOES)('%s: o menu do perfil SPE não mostra "Configurações"', async (_papel, policies) => {
    renderTelaSemaforo(`${R}/comite`, DADOS, policies);
    await screen.findByRole('heading', { level: 1, name: 'Painel do Comitê de Satisfação' });
    const menu = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
    expect(within(menu).getByRole('link', { name: 'Tarefas' })).toBeInTheDocument();
    expect(within(menu).queryByRole('link', { name: 'Configurações' })).not.toBeInTheDocument();
  });

  test.each(SEM_CONFIGURACOES.flatMap(([papel, policies]) => [`${R}/configuracoes/parametros`, `${R}/administracao/cadastro`].map((rota) => [papel, rota, policies] as const)))(
    '%s: %s mostra "Sem acesso a esta tela", com o caminho de volta',
    async (_papel, rota, policies) => {
      renderTelaSemaforo(rota, DADOS, policies);
      expect(await screen.findByRole('heading', { level: 1, name: 'Sem acesso a esta tela' })).toBeInTheDocument();
      expect(screen.getByText('Sua conta não abre esta tela do Semáforo. Se você precisa dela, fale com a SPE.')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Voltar ao Semáforo' })).toHaveAttribute('href', R);
      expect(screen.queryByRole('heading', { level: 1, name: /^Configurações/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Salvar parâmetros' })).not.toBeInTheDocument();
    },
  );
});
