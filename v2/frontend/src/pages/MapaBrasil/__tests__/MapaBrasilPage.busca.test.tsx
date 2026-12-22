/**
 * Mapa do Brasil, revisão das telas de 22/12/2026: a busca filtra municípios e estados (antes o texto não era usado), o
 * Brasil inteiro cabe no quadro em qualquer tela (o Leaflet de verdade confere o enquadramento) e as datas pedem dd/mm/aaaa.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import L, { type MapOptions } from 'leaflet';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { ReactNode } from 'react';

interface PropsDoMapa extends MapOptions {
  children: ReactNode;
  bounds?: L.LatLngBoundsExpression;
}

const { fetchAPIMock, doMapa, mapa } = vi.hoisted(() => {
  const doMapa: { props: unknown; estilo: unknown; aoLigar: unknown } = { props: null, estilo: null, aoLigar: null };
  const mapa = { flyToBounds: vi.fn(), fitBounds: vi.fn(), on: vi.fn(), off: vi.fn() };
  return { fetchAPIMock: vi.fn(), doMapa, mapa };
});

vi.mock('../../../api/config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../api/config')>();
  return { ...actual, fetchAPI: fetchAPIMock };
});

const estado = (name: string, sigla: string) => ({ type: 'Feature', properties: { name, sigla }, geometry: null });

vi.mock('../../../data/brazil-states.json', () => ({
  default: { type: 'FeatureCollection', features: [estado('Ceará', 'CE'), estado('Bahia', 'BA'), estado('Acre', 'AC')] },
}));

vi.mock('react-leaflet', () => ({
  MapContainer: (props: PropsDoMapa) => {
    doMapa.props = props;
    return <div>{props.children}</div>;
  },
  useMap: () => mapa,
  GeoJSON: ({ style, onEachFeature }: { style: unknown; onEachFeature: unknown }) => {
    doMapa.estilo = style;
    doMapa.aoLigar = onEachFeature;
    return <div>mapa</div>;
  },
}));

import MapaBrasilPage from '../MapaBrasilPage';

const uf = (sigla: string) => ({ uf: sigla, eventos: 3, projetos: 1, municipios: 1, coordenadores: 1, compras: 5 });
const municipio = (nome: string, sigla: string) => ({
  municipio: nome, uf: sigla, latitude: 0, longitude: 0, projetos: 1, eventos: 3, coordenadores: 1, compras: 5,
});

function preenchimento(sigla: string): string | undefined {
  const estilo = doMapa.estilo as (feature: ReturnType<typeof estado>) => { fillColor?: string };
  return estilo(estado('', sigla)).fillColor;
}

async function abrir(): Promise<HTMLElement> {
  render(<MapaBrasilPage />);
  await screen.findByText('mapa', {}, { timeout: 15000 });
  return screen.getByRole('textbox', { name: 'Buscar por município ou estado' });
}

function cartao(titulo: string): ReturnType<typeof within> {
  return within(screen.getByText(titulo).closest<HTMLElement>('.ant-card')!);
}

describe('MapaBrasilPage: busca e enquadramento', { timeout: 30000 }, () => {
  beforeEach(() => {
    fetchAPIMock.mockReset().mockImplementation((url: string) =>
      Promise.resolve(
        url.includes('/options/projetos/')
          ? []
          : { by_uf: [uf('CE'), uf('BA')], by_municipio: [municipio('Quixadá', 'CE'), municipio('Salvador', 'BA')] },
      ),
    );
  });

  test('buscar um município, sem acento, filtra a lista e os quadros por estado e apaga o resto do mapa', async () => {
    const campo = await abrir();
    const comEvento = preenchimento('BA');
    fireEvent.change(campo, { target: { value: 'quixada' } });

    expect(await screen.findByText('1 município em 1 estado')).toBeInTheDocument();
    expect(cartao('Eventos por Estado').queryByText('BA')).not.toBeInTheDocument();
    expect(cartao('Detalhes por Estado').getByText('CE')).toBeInTheDocument();
    expect(cartao('Detalhes por Estado').queryByText('BA')).not.toBeInTheDocument();
    expect(preenchimento('CE')).toBe(comEvento);
    expect(preenchimento('BA')).not.toBe(comEvento);

    fireEvent.click(screen.getByText('Lista'));
    expect(await screen.findByText('Quixadá-CE')).toBeInTheDocument();
    expect(screen.queryByText('Salvador-BA')).not.toBeInTheDocument();
  });

  test.each(['BA', 'bahia'])('buscar o estado por "%s" traz os municípios dele', async (texto) => {
    const campo = await abrir();
    fireEvent.click(screen.getByText('Lista'));
    fireEvent.change(campo, { target: { value: texto } });

    await waitFor(() => expect(screen.queryByText('Quixadá-CE')).not.toBeInTheDocument());
    expect(screen.getByText('Salvador-BA')).toBeInTheDocument();
  });

  test('sem resultado, a tela diz o que foi buscado', async () => {
    fireEvent.change(await abrir(), { target: { value: 'Acre' } });

    expect(within(screen.getByRole('status')).getByText('Nenhum município ou estado no mapa com “Acre”')).toBeInTheDocument();
  });

  test.each([
    ['celular', 325, 550],
    ['computador', 760, 550],
  ])('%s: o Brasil inteiro cabe no mapa ao abrir', async (_tela, largura, altura) => {
    await abrir();
    const { children: _filhos, bounds, center, zoom, ...opcoes } = doMapa.props as PropsDoMapa;
    const quadro = document.createElement('div');
    Object.defineProperties(quadro, { clientWidth: { value: largura }, clientHeight: { value: altura } });
    const leaflet = L.map(quadro, { ...opcoes, fadeAnimation: false, zoomAnimation: false });
    if (bounds) leaflet.fitBounds(bounds);
    else leaflet.setView(center!, zoom);

    const visivel = leaflet.getBounds().pad(0.001);
    expect(visivel.contains([-33.74, -53.4])).toBe(true); // Chuí (RS)
    expect(visivel.contains([5.27, -60.2])).toBe(true); // Monte Caburaí (RR)
    expect(visivel.contains([-7.15, -34.8])).toBe(true); // Ponta do Seixas (PB)
    expect(visivel.contains([-7.53, -73.98])).toBe(true); // oeste do Acre
  });

  test('ao mudar o tamanho da tela, volta ao Brasil inteiro, menos com um estado escolhido', async () => {
    await abrir();
    expect(mapa.on).toHaveBeenCalledWith('resize', expect.any(Function));
    mapa.off.mockClear();
    mapa.on.mockClear();

    const camada = { bindTooltip: vi.fn(), on: vi.fn(), getBounds: () => null };
    (doMapa.aoLigar as (feature: unknown, layer: unknown) => void)(estado('Bahia', 'BA'), camada);
    const { click } = camada.on.mock.calls[0]![0] as { click: () => void };
    act(() => click());

    expect(mapa.off).toHaveBeenCalledWith('resize', expect.any(Function));
    expect(mapa.on).not.toHaveBeenCalled();
  });

  test('título do menu, datas em dd/mm/aaaa e singular certo', async () => {
    await abrir();

    expect(screen.getByRole('heading', { level: 2, name: /Mapa do Brasil/ })).toBeInTheDocument();
    expect(screen.getAllByPlaceholderText('dd/mm/aaaa')).toHaveLength(2);
    expect(screen.getAllByText('1 município')).toHaveLength(2);
    expect(screen.getAllByText('1 projeto')).toHaveLength(2);
  });
});
