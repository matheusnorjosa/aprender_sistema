/**
 * Monta as telas do ICA nos testes: o estado da demonstração (dados simulados) e as rotas do ICA,
 * para que os links entre as telas (ex.: o nome no painel abre a ficha) funcionem.
 *
 * `policies`: o que o servidor entregaria (`/api/me/policies/`). Por padrão, quem abre todas as telas do ICA (a SPE);
 * a trava de cada papel é testada em `acessoIca.test.tsx`.
 */
import { MemoryRouter, Route, Routes } from 'react-router';
import { render, type RenderResult } from '@testing-library/react';

import { AcessoContext, montarAcesso } from '../../../../contexts/AcessoContext';
import { IntegraDemoProvider } from '../../dados/IntegraDemoContext';
import IcaRoutes from '../IcaRoutes';

/** As policies de quem abre todas as telas do ICA. */
export const POLICIES_DO_ICA: readonly string[] = ['access_integra', 'access_ica', 'manage_ica_pesos'];

export function renderTelaIca(rota: string, policies: readonly string[] = POLICIES_DO_ICA): RenderResult {
  return render(
    <MemoryRouter initialEntries={[rota]}>
      <AcessoContext.Provider value={montarAcesso(policies, null)}>
        <IntegraDemoProvider>
          <Routes>
            <Route path="/integra/ica/*" element={<IcaRoutes />} />
          </Routes>
        </IntegraDemoProvider>
      </AcessoContext.Provider>
    </MemoryRouter>,
  );
}
