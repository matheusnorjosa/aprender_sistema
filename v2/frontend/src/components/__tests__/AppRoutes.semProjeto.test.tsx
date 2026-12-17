/**
 * AppRoutes — quem só tem a capacidade de evento sem projeto (`create_solicitation_without_project`, 17/12/2026)
 * abre Nova Solicitação e a edição do próprio evento; sem nenhuma capacidade de criar, as duas seguem fechadas.
 * É o gate de rota: o conteúdo das páginas é dos testes delas.
 */
import { MemoryRouter } from 'react-router';
import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';

import { AppRoutes } from '../AppRoutes';
import type { CurrentUser } from '../../types';
import { ComAcesso } from '../../test/comAcesso';

vi.mock('../../api/me', () => ({ getMyPolicies: vi.fn().mockResolvedValue([]) }));
vi.mock('../../pages/Solicitacoes/EditSolicitacaoPage', () => ({ default: () => 'EDIT_PAGE' }));
vi.mock('../../pages/Solicitacoes/NewSolicitacaoWizard', () => ({ default: () => 'NOVA_PAGE' }));

const USER: CurrentUser = {
  id: 1,
  username: 'tester',
  email: 'tester@test.com',
  first_name: 'Test',
  last_name: 'User',
  name: 'Test User',
  groups: [],
  setores: [],
  funcoes: [],
  gerencias: [],
  is_superuser: false,
  is_superintendencia: false,
  can_approve_super: false,
  permissions: [],
};

function abrir(rota: string, policies: readonly string[]): void {
  render(
    <MemoryRouter initialEntries={[rota]}>
      <ComAcesso policies={policies}>
        <AppRoutes user={USER} />
      </ComAcesso>
    </MemoryRouter>,
  );
}

describe('AppRoutes — evento sem projeto', () => {
  test.each([
    ['/solicitacoes/nova', 'NOVA_PAGE'],
    ['/solicitacoes/42/editar', 'EDIT_PAGE'],
  ])('só create_solicitation_without_project: %s abre', async (rota, pagina) => {
    abrir(rota, ['create_solicitation_without_project']);
    await waitFor(() => expect(screen.getByText(pagina)).toBeInTheDocument());
    expect(screen.queryByText(/Recurso indisponível/i)).not.toBeInTheDocument();
  });

  test.each(['/solicitacoes/nova', '/solicitacoes/42/editar'])('sem nenhuma capacidade de criar: %s fica fechada', async (rota) => {
    abrir(rota, ['publish_setor_solicitacao']);
    expect(await screen.findByText(/Recurso indisponível/i)).toBeInTheDocument();
  });
});
