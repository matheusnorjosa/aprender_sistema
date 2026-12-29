/**
 * /dashboards/compras, revisão das telas de 22/12/2026: os filtros ficam na tela durante a carga (e a resposta velha não
 * vale), o gráfico por ano tem nome, ordem e valor em toda barra, a contagem diz que são pares de município e projeto,
 * os decimais levam vírgula e o CSV abre no Excel com acentos e cabeçalho em português.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { ComAcesso } from '../../../test/comAcesso';
import { definirLarguraTela } from '../../../test/larguraTela';

const { dashboard, pendencias } = vi.hoisted(() => ({
  dashboard: {
    kpis: {
      municipios_atendidos: 2, total_municipios_referencia: 80, cobertura_percentual: 2.5, total_itens: 5,
      total_entregue: 0, total_disponivel: 5, produtos_diferentes: 1, colecoes_diferentes: 1,
    },
    por_colecao: [{ colecao: 'Novo Lendo', quantidade: 880, percentual: 49.3 }],
    top_produtos: [],
    top_municipios: [],
    top_frequencia: [
      { municipio: 'Sobral', uf: 'CE', compras: 3, quantidade: 9 },
      { municipio: 'Crato', uf: 'CE', compras: 1, quantidade: 3 },
    ],
    // A ordem do servidor: `-ano_uso`, com o nulo primeiro.
    por_ano: [{ ano_uso: null, quantidade: 81 }, { ano_uso: 2026, quantidade: 1400 }, { ano_uso: 2025, quantidade: 305 }],
    por_tipo_compra: [
      { tipo_compra: 'Primeira compra', quantidade: 1400 },
      { tipo_compra: 'Compra adicional 1', quantidade: 1 },
    ],
  },
  pendencias: (municipio: string) => ({
    total_com_compra: 9, total_com_evento: 2, total_pendentes: 7, percentual_pendentes: 77.8,
    pendentes: [
      {
        municipio_id: 1, municipio, uf: 'CE', projeto_id: 2, projeto: 'Alfabetização', total_itens: 4,
        total_compras: 1, ultima_compra: null,
      },
    ],
  }),
}));

vi.mock('../../../api/datModule', () => ({
  getComprasDashboard: vi.fn(),
  getComprasPendencias: vi.fn(),
  getProdutosOptions: vi.fn().mockResolvedValue([{ id: 7, nome: 'Kit Ficticio' }]),
  getProjetosOptions: vi.fn().mockResolvedValue([]),
}));

import { getComprasDashboard, getComprasPendencias } from '../../../api/datModule';
import ComprasDashboardPage from '../ComprasDashboardPage';

async function abrir(): Promise<void> {
  render(
    <MemoryRouter>
      <ComAcesso policies={['view_compras_dashboard', 'view_compras_pendencias']}>
        <ComprasDashboardPage />
      </ComAcesso>
    </MemoryRouter>,
  );
  await screen.findByText('Iguatu', {}, { timeout: 15000 });
}

function escolher(placeholder: string, opcao: string): void {
  const select = screen.getByText(placeholder, { selector: '.ant-select-selection-placeholder' }).closest('.ant-select');
  fireEvent.mouseDown(select!.querySelector('.ant-select-selector')!);
  fireEvent.click(screen.getByTitle(opcao));
}

type Pendencias = Awaited<ReturnType<typeof getComprasPendencias>>;

describe('ComprasDashboardPage: revisão das telas', { timeout: 25000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getComprasDashboard).mockResolvedValue(dashboard as never);
    vi.mocked(getComprasPendencias).mockResolvedValue(pendencias('Iguatu'));
  });

  test('ao filtrar, os filtros e o título ficam na tela, e a resposta da escolha anterior não vale', async () => {
    await abrir();
    const responder: Array<(valor: Pendencias) => void> = [];
    vi.mocked(getComprasPendencias).mockImplementation(() => new Promise((resolve) => responder.push(resolve)));

    escolher('Produto', 'Kit Ficticio');
    await waitFor(() => expect(responder).toHaveLength(1));
    expect(screen.getByRole('heading', { level: 2, name: 'Dashboard de Compras' })).toBeInTheDocument();
    escolher('Tipo de Compra', 'Compra adicional 1');
    await waitFor(() => expect(responder).toHaveLength(2));

    responder[1]!(pendencias('Resposta nova'));
    expect(await screen.findByText('Resposta nova')).toBeInTheDocument();
    responder[0]!(pendencias('Resposta velha'));
    await Promise.resolve();
    expect(screen.queryByText('Resposta velha')).not.toBeInTheDocument();
  });

  test('no erro, os filtros continuam na tela para desfazer a escolha', async () => {
    await abrir();
    vi.mocked(getComprasPendencias).mockRejectedValue(new Error('Filtro recusado'));
    escolher('Produto', 'Kit Ficticio');

    expect(await screen.findByText('Filtro recusado')).toBeInTheDocument();
    expect(screen.getByText('Kit Ficticio', { selector: '.ant-select-selection-item' })).toBeInTheDocument();
    expect(screen.queryByText('Iguatu')).not.toBeInTheDocument();
  });

  test('compras por ano: do mais antigo ao mais novo, "Sem ano" no fim e a quantidade em cada barra', async () => {
    await abrir();
    const barras = Array.from(document.querySelectorAll('.mini-bar'));

    expect(barras.map((barra) => barra.querySelector('.mini-bar-label')?.textContent)).toEqual(['2025', '2026', 'Sem ano']);
    expect(barras.map((barra) => barra.querySelector('.mini-bar-value')?.textContent)).toEqual(['305', '1.400', '81']);
  });

  test('a contagem diz a unidade, com vírgula nos decimais e o singular certo', async () => {
    await abrir();

    expect(screen.getByText(/9 pares de município e projeto com compra · 2 com evento/)).toHaveTextContent(
      '7 pendentes (77,8%)',
    );
    expect(screen.getByText('880 (49,3%)')).toBeInTheDocument();
    expect(screen.getByText(/de 80 \(2,5%\)/)).toBeInTheDocument();
    expect(screen.getByText('1 compra')).toBeInTheDocument();
    expect(screen.getByText('1.400 itens')).toBeInTheDocument();
    expect(screen.getByText('1 item')).toBeInTheDocument();
  });

  test('"Quem compra mais vezes" tem uma cor só, sem a legenda de percentual, e o gráfico por ano não repete o título', async () => {
    await abrir();
    const cor = (municipio: string) =>
      screen.getByText(municipio).closest('.bar-row')!.querySelector<HTMLElement>('.bar-fill')!.style.background;

    expect(cor('Crato')).not.toBe('');
    expect(cor('Crato')).toBe(cor('Sobral'));
    expect(screen.queryByText('Percentual')).not.toBeInTheDocument();
    expect(screen.queryByText('Distribuição anual do volume comprado')).not.toBeInTheDocument();
  });

  test('no celular, o projeto aparece embaixo do município', async () => {
    definirLarguraTela(360);
    await abrir();

    expect(screen.getByText('Iguatu').closest('td')).toHaveTextContent('Alfabetização');
  });

  test('o CSV leva a marca UTF-8 e o cabeçalho em português', async () => {
    const criar = vi.fn((_blob: Blob) => 'blob:csv');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: criar, revokeObjectURL: vi.fn() }));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    await abrir();
    fireEvent.click(screen.getByRole('button', { name: /Exportar CSV/ }));

    const bytes = new Uint8Array(await lerBytes(criar.mock.calls[0]![0]));
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes).split('\n')).toEqual([
      'ID do município;Município;UF;ID do projeto;Projeto;Itens;Compras;Última compra',
      '1;Iguatu;CE;2;Alfabetização;4;1;',
    ]);
  });
});

/** Os bytes do arquivo: `Blob.text()` tiraria a marca UTF-8 do começo. */
function lerBytes(blob: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(leitor.result as ArrayBuffer);
    leitor.onerror = () => reject(new Error('não leu o arquivo'));
    leitor.readAsArrayBuffer(blob);
  });
}
