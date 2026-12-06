/**
 * Monta as telas do Semáforo nos testes com as rotas do Semáforo (que trazem o estado da demonstração),
 * para que os links entre as telas (ex.: o nome no Comitê abre a ficha) funcionem. Com `dados`, as telas
 * leem esses dados em vez dos do gerador (ex.: mudar o "hoje" para ver uma tarefa vencida).
 *
 * `policies`: o que o servidor entregaria (`/api/me/policies/`). Por padrão, quem abre as Configurações do Semáforo (a
 * SPE, `manage_ica_pesos`); a trava delas é testada em `configuracoes.test.tsx`.
 */
import { MemoryRouter, Route, Routes } from 'react-router';
import { render, type RenderResult } from '@testing-library/react';

import { AcessoContext, montarAcesso } from '../../../../contexts/AcessoContext';
import type { DadosSemaforo } from '../dados';
import SemaforoRoutes from '../SemaforoRoutes';

/** As policies de quem abre todas as telas do Semáforo, inclusive as Configurações. */
export const POLICIES_DA_SPE: readonly string[] = ['access_integra', 'access_ica', 'manage_ica_pesos'];

export function renderTelaSemaforo(rota: string, dados?: DadosSemaforo, policies: readonly string[] = POLICIES_DA_SPE): RenderResult {
  return render(
    <MemoryRouter initialEntries={[rota]}>
      <AcessoContext.Provider value={montarAcesso(policies, null)}>
        <Routes>
          <Route path="/integra/semaforo/*" element={<SemaforoRoutes dados={dados} />} />
        </Routes>
      </AcessoContext.Provider>
    </MemoryRouter>,
  );
}
