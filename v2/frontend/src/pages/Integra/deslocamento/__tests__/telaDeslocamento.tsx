/**
 * Monta as telas do Deslocamento nos testes: o estado da demonstração (carteiras simuladas) e as rotas
 * do Deslocamento, para que o menu local e os links entre as telas funcionem.
 *
 * `policies`: o que o servidor entregaria (`/api/me/policies/`). Por padrão, quem abre o ICA (o nome do coordenador
 * vira link para a ficha dele); sem `access_ica`, o nome fica em texto (03/12/2026).
 */
import { MemoryRouter, Route, Routes } from 'react-router';
import { render, type RenderResult } from '@testing-library/react';

import { AcessoContext, montarAcesso } from '../../../../contexts/AcessoContext';
import { IntegraDemoProvider } from '../../dados/IntegraDemoContext';
import DeslocamentoRoutes from '../DeslocamentoRoutes';

export function renderTelaDeslocamento(
  rota: string,
  policies: readonly string[] = ['access_integra', 'access_ica'],
): RenderResult {
  return render(
    <MemoryRouter initialEntries={[rota]}>
      <AcessoContext.Provider value={montarAcesso(policies, null)}>
        <IntegraDemoProvider>
          <Routes>
            <Route path="/integra/deslocamento/*" element={<DeslocamentoRoutes />} />
            <Route path="/integra/ica/*" element={<p>Tela do ICA</p>} />
          </Routes>
        </IntegraDemoProvider>
      </AcessoContext.Provider>
    </MemoryRouter>,
  );
}
