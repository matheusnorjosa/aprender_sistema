/** O item verde do menu diz onde a pessoa está; tela fora do menu não marca nada (22/12/2026). */
import { MemoryRouter } from 'react-router';
import { render } from '@testing-library/react';
import { expect, test } from 'vitest';

import { AppSidebar } from '../AppSidebar';
import { ComAcesso } from '../../test/comAcesso';

test.each([
  ['/home', ['Página Inicial']],
  ['/solicitacoes/5/editar', ['Meus Eventos']],
  ['/perfil', []],
  ['/politica-privacidade', []],
])('em %s o menu marca %j', (rota, esperado) => {
  render(
    <MemoryRouter initialEntries={[rota]}>
      <ComAcesso policies={[]}>
        <AppSidebar
          gcalErrorCount={0}
          unreadNotifications={0}
          modo="aberta"
          sidebarCollapsed={false}
          toggleSidebar={() => {}}
          colors={{ sidebarBackground: '#001529', borderLight: '#303030' }}
        />
      </ComAcesso>
    </MemoryRouter>,
  );
  const marcados = Array.from(document.querySelectorAll('.ant-menu-item-selected')).map((el) => el.textContent);
  expect(marcados).toEqual(esperado);
});
