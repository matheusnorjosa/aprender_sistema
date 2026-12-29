/** A importação de vínculos tem caminho de volta para DAT > Importações, onde fica o mesmo cartão. */
import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { MemoryRouter } from 'react-router';

vi.mock('../../../api/ops', () => ({ importEquipeGerencia: vi.fn() }));

import EquipeGerenciaImportPage from '../EquipeGerenciaImportPage';

test('tem link de volta para Importações', () => {
  render(
    <MemoryRouter>
      <EquipeGerenciaImportPage />
    </MemoryRouter>,
  );
  expect(screen.getByRole('link', { name: /Voltar para Importações/ })).toHaveAttribute('href', '/dat/importacoes');
});
