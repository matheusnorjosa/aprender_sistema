/**
 * AppSidebar — Nova Solicitação para quem só tem a capacidade de evento sem projeto (17/12/2026).
 *
 * A capacidade `create_solicitation_without_project` (tela Funções) abre o submenu "Solicitações" com "Nova
 * Solicitação", sem precisar de `create_solicitation`. Quem tem só a de publicar continua sem ela.
 */
import { MemoryRouter } from 'react-router';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, test } from 'vitest';

import { AppSidebar } from '../AppSidebar';
import { ComAcesso } from '../../test/comAcesso';
import { resumoDoMenu } from '../../pages/AdminDAT/usuario_form_helpers';

const PROPS = {
  gcalErrorCount: 0,
  unreadNotifications: 0,
  modo: 'aberta' as const,
  sidebarCollapsed: false,
  toggleSidebar: () => {},
  colors: { sidebarBackground: '#001529', borderLight: '#303030' },
};

function filhosDeSolicitacoes(policies: readonly string[]): string[] {
  render(
    <MemoryRouter>
      <ComAcesso policies={policies}>
        <AppSidebar {...PROPS} />
      </ComAcesso>
    </MemoryRouter>,
  );
  const titulo = [...document.querySelectorAll<HTMLElement>('.ant-menu-submenu-title')].find(
    (el) => (el.textContent ?? '').trim() === 'Solicitações',
  );
  if (!titulo) return [];
  fireEvent.click(titulo);
  return ['Nova Solicitação', 'Publicar na agenda'].filter(
    (nome) => screen.queryByRole('link', { name: new RegExp(`^${nome}$`, 'i') }) !== null,
  );
}

describe('AppSidebar — evento sem projeto', () => {
  test('só create_solicitation_without_project: Nova Solicitação e Publicar na agenda (publica o próprio)', () => {
    expect(filhosDeSolicitacoes(['create_solicitation_without_project'])).toEqual([
      'Nova Solicitação',
      'Publicar na agenda',
    ]);
  });

  test('create_solicitation_without_project e publicar: Nova Solicitação e Publicar na agenda', () => {
    expect(filhosDeSolicitacoes(['create_solicitation_without_project', 'publish_setor_solicitacao'])).toEqual([
      'Nova Solicitação',
      'Publicar na agenda',
    ]);
  });

  test('sem nenhuma das duas de criar, o submenu não mostra Nova Solicitação', () => {
    expect(filhosDeSolicitacoes(['publish_setor_solicitacao'])).toEqual(['Publicar na agenda']);
  });

  test('o resumo "o que vê no menu" da tela Usuários lista Solicitações para quem só tem a capacidade nova', () => {
    expect(resumoDoMenu(['create_solicitation_without_project']).itens).toContain('Solicitações');
    expect(resumoDoMenu([]).itens).not.toContain('Solicitações');
  });
});
