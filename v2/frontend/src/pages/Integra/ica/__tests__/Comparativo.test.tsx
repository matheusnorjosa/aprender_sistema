/** ICA — Comparativo de pesos (DADOS SIMULADOS do gerador). */
import type { JSX } from 'react';
import { MemoryRouter } from 'react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { IntegraDemoProvider, useIntegraDemo } from '../../dados/IntegraDemoContext';
import { gerarDadosSimulados } from '../../dados/gerador';
import { compararPesos, PESOS_REVISADOS } from '../calculo';
import Comparativo from '../Comparativo';
import * as exportar from '../exportar';
import { PESOS_DE_TESTE } from './pesosDeTeste';

const DADOS = gerarDadosSimulados();
/** Desde 03/12/2026 a demonstração tem uma versão só: a comparação usa a revisada (A) e uma versão criada (B). */
const COMPARACAO = compararPesos(DADOS.base, PESOS_REVISADOS, PESOS_DE_TESTE);

/** Cria uma versão de pesos na sessão, como a tela "Pesos e faixas" faria. */
function CriarVersao(): JSX.Element {
  const { trocarPesos } = useIntegraDemo();
  return (
    <button
      type="button"
      onClick={() => trocarPesos(PESOS_DE_TESTE, 'Teste')}
    >
      criar versão
    </button>
  );
}

async function renderizarComDuasVersoes(): Promise<void> {
  renderizar();
  await userEvent.click(await screen.findByRole('button', { name: 'criar versão' }));
}

function renderizar(): void {
  render(
    <MemoryRouter>
      <IntegraDemoProvider dados={gerarDadosSimulados()}>
        <CriarVersao />
        <Comparativo />
      </IntegraDemoProvider>
    </MemoryRouter>,
  );
}

describe('ICA — Comparativo de pesos', { timeout: 60000 }, () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('com uma versão só (a v5 saiu em 03/12/2026), a tela só aponta onde criar outra', async () => {
    const baixar = vi.spyOn(exportar, 'baixarCsv').mockImplementation(() => undefined);
    renderizar();
    expect(await screen.findByRole('heading', { level: 1, name: 'Comparativo de pesos' })).toBeInTheDocument();
    // Sem o que comparar, nada da comparação aparece: nem campos, nem a linha "A: … · B: …", nem tabelas,
    // nem a planilha (que repetiria a versão com ela mesma).
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByText(/^A:/)).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Quem muda de carga' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Baixar planilha/ })).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/ICA com a versão|Pesos das duas versões|Mesma carga/);
    expect(baixar).not.toHaveBeenCalled();
    // O aviso aparece sempre que a tela abre: status (educado), não alert (interrompe o leitor de tela).
    expect(screen.getByRole('status')).toHaveTextContent(/Só existe uma versão de pesos/);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Configurações do ICA' })).toHaveAttribute('href', '/integra/ica/configuracoes');
    expect(document.body).not.toHaveTextContent(/v5|Estados|estrato/i);
  });

  test('com uma versão criada: A é a revisada e B a nova (vigente)', async () => {
    await renderizarComDuasVersoes();
    expect(screen.getByLabelText('Versão A')).toHaveValue('revisada-2026-11');
    expect(screen.getByLabelText('Versão B')).toHaveValue('sessao-2');
    expect(screen.queryByText(/Só existe uma versão de pesos/)).not.toBeInTheDocument();
  });

  test('os pesos das duas versões lado a lado, sem Estados (UFs)', async () => {
    await renderizarComDuasVersoes();
    const tabela = await screen.findByRole('table', { name: /Pesos das duas versões/i });
    const turmas = within(tabela).getByText('Turmas de formação').closest('tr') as HTMLElement;
    expect(turmas).toHaveTextContent('20%');
    expect(turmas).toHaveTextContent('25%');
    expect(within(tabela).queryByText('Estados (UFs)')).not.toBeInTheDocument();
  });

  test('quem muda de carga aparece em destaque, com o antes e o depois escritos', async () => {
    await renderizarComDuasVersoes();
    const n = COMPARACAO.mudaramDeEstrato.length;
    expect(n).toBeGreaterThan(0);
    // Pedido do dono (03/12/2026): "Carga" no lugar de "Estrato".
    const destaque = await screen.findByRole('region', { name: 'Quem muda de carga' });
    expect(destaque).toHaveTextContent(`${n} ${n === 1 ? 'coordenador muda' : 'coordenadores mudam'} de carga`);
    for (const l of COMPARACAO.mudaramDeEstrato) {
      const item = within(destaque).getByText(l.nome).closest('li') as HTMLElement;
      expect(item).toHaveTextContent(`${l.antes.conta.icaExibido} · `);
      expect(item).toHaveTextContent(`${l.depois.conta.icaExibido} · `);
    }
    // Com os pesos de teste, Valdir sai de Adequada e vai para Capacidade disponível.
    const valdir = within(destaque).getByText('Valdir Maciel').closest('li') as HTMLElement;
    expect(valdir).toHaveTextContent(/Adequada.*Capacidade disponível/);
  });

  test('tabela com todos os coordenadores: ICA nas duas versões, variação e se muda de carga', async () => {
    await renderizarComDuasVersoes();
    const tabela = await screen.findByRole('table', { name: /ICA de cada coordenador/i });
    for (const l of COMPARACAO.linhas) {
      const linha = within(tabela).getByText(l.nome).closest('tr') as HTMLElement;
      expect(linha).toHaveTextContent(l.mudouEstrato ? /Muda de carga/ : /Mesma carga/);
    }
  });

  test('escolher a mesma versão nos dois lados avisa que são iguais', async () => {
    await renderizarComDuasVersoes();
    await userEvent.selectOptions(await screen.findByLabelText('Versão A'), 'sessao-2');
    expect(screen.getByText(/As duas versões são a mesma/i)).toBeInTheDocument();
  });

  test('a versão criada na sessão entra na lista e passa a ser a B (vigente)', async () => {
    renderizar();
    await userEvent.click(await screen.findByRole('button', { name: 'criar versão' }));
    const b = screen.getByLabelText('Versão B');
    expect(within(b).getByRole('option', { name: /Versão 2 \(demonstração\)/ })).toBeInTheDocument();
    expect(b).toHaveValue('sessao-2');
  });

  test('baixar planilha: uma linha por coordenador', async () => {
    const baixar = vi.spyOn(exportar, 'baixarCsv').mockImplementation(() => undefined);
    await renderizarComDuasVersoes();
    await userEvent.click(await screen.findByRole('button', { name: /Baixar planilha/i }));
    const [nome, cabecalho, linhas] = baixar.mock.calls[0]!;
    expect(nome).toBe('ica_comparativo_de_pesos.csv');
    expect(cabecalho).toEqual(expect.arrayContaining(['Carga (A)', 'Carga (B)', 'Muda de carga']));
    expect(linhas).toHaveLength(COMPARACAO.linhas.length);
  });
});
