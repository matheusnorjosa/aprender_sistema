/**
 * Municípios (18/12/2026): escolher o município e abrir o histórico dele.
 */
import '@ant-design/v5-patch-for-react-19'; // como o main.tsx: sem ele, os avisos do AntD não aparecem
import { MemoryRouter, Route, Routes } from 'react-router';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, test } from 'vitest';

import MunicipiosPage from '../MunicipiosPage';
import { ComAcesso } from '../../../test/comAcesso';
import { apiUrl } from '../../../test/mocks/handlers';
import { server } from '../../../test/mocks/server';
import { MUNICIPIOS, URL_MUNICIPIOS, subirServidor } from './cenario';

function montar(): void {
  render(
    <MemoryRouter initialEntries={['/relacionamento/municipios']}>
      <ComAcesso policies={['access_demandas_municipio']}>
        <Routes>
          <Route path="/relacionamento/municipios" element={<MunicipiosPage />} />
          <Route path="/relacionamento/municipios/:id" element={<p>Histórico do município</p>} />
        </Routes>
      </ComAcesso>
    </MemoryRouter>,
  );
}

describe('MunicipiosPage', () => {
  test('busca o município sem acento e abre o histórico dele', async () => {
    const user = userEvent.setup();
    subirServidor();
    montar();

    expect(screen.getByRole('heading', { name: 'Municípios' })).toBeInTheDocument();
    await user.click(screen.getByRole('combobox', { name: 'Município' }));
    await user.type(screen.getByRole('combobox', { name: 'Município' }), 'ITAGI');
    await user.click(await screen.findByTitle('Itagi · BA'));

    expect(await screen.findByText('Histórico do município')).toBeInTheDocument();
  });

  test('só oferece os municípios que o Relacionamento devolve (com compra ou demanda), não o cadastro inteiro', async () => {
    const user = userEvent.setup();
    subirServidor();
    server.use(
      http.get(URL_MUNICIPIOS, () => HttpResponse.json([MUNICIPIOS[1]])),
      http.get(apiUrl('/options/municipios/'), () => HttpResponse.json(MUNICIPIOS)),
    );
    montar();

    await user.click(screen.getByRole('combobox', { name: 'Município' }));
    expect(await screen.findByTitle('Itagi · BA')).toBeInTheDocument();
    expect(screen.queryByTitle('Sobral · CE')).not.toBeInTheDocument();
  });

  test('erro ao carregar os municípios: o motivo e "Tentar de novo"', async () => {
    const user = userEvent.setup();
    subirServidor();
    server.use(
      http.get(URL_MUNICIPIOS, () => HttpResponse.json({ detail: 'Falha simulada.' }, { status: 500 }), {
        once: true,
      }),
    );
    montar();

    expect(await screen.findByText('Falha simulada.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo: carregar os municípios' }));
    expect(screen.queryByText('Falha simulada.')).not.toBeInTheDocument();
    await user.click(screen.getByRole('combobox', { name: 'Município' }));
    expect(await screen.findByTitle('Sobral · CE')).toBeInTheDocument();
  });
});
