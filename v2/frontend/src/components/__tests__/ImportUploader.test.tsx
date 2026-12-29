/**
 * Tests: ImportUploader (componente reutilizável de upload de importação)
 *
 * Cobertura (presença/estado, sem fluxo assíncrono):
 * - UI de upload renderiza (área/dragger + input de arquivo)
 * - Título/label e textos-guia
 * - Descrição opcional (presente/ausente)
 * - Estado inicial: sem botões de validar/importar/nova importação
 * - Callbacks (onDryRun/onApply) não disparam na montagem
 * - Recusa do .xls (escolhido ou arrastado), que o servidor não lê
 *
 * Nota: o componente recebe onDryRun/onApply por props (callbacks injetados) e
 * não importa nenhum cliente de API nem faz fetch no mount — logo não há
 * promise pendente no teardown (sem risco de EnvironmentTeardownError). Por
 * isso não é necessário vi.mock de '../../api/*'.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, test, expect, vi, afterEach } from 'vitest';
import ImportUploader, {
  type ApplyResult,
  type ValidationResult,
} from '../ImportUploader';

const makeDryRun = () =>
  vi.fn((_file: File): Promise<ValidationResult> => Promise.resolve({ stats: {} }));

const makeApply = () =>
  vi.fn((_file: File): Promise<ApplyResult> => Promise.resolve({ stats: {} }));

describe('ImportUploader', () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  test('renderiza o título com o label', () => {
    render(
      <ImportUploader
        label="Importar Compras"
        onDryRun={makeDryRun()}
        onApply={makeApply()}
      />,
    );

    expect(screen.getByText('Importar Compras')).toBeInTheDocument();
  });

  test('renderiza a área de upload e os textos-guia', () => {
    const { container } = render(
      <ImportUploader
        label="Importar Compras"
        onDryRun={makeDryRun()}
        onApply={makeApply()}
      />,
    );

    // Passo 1 (seleção de arquivo) e textos de orientação do dragger
    expect(screen.getByText('1. Selecione o arquivo')).toBeInTheDocument();
    expect(screen.getByText('Clique ou arraste o arquivo aqui')).toBeInTheDocument();
    expect(screen.getByText('Formatos aceitos: CSV, XLSX')).toBeInTheDocument();

    // Input de arquivo presente e restrito aos formatos aceitos
    const input = container.querySelector('input[type="file"]');
    expect(input).not.toBeNull();
    expect(input).toHaveAttribute('accept', '.csv,.xlsx');
  });

  test.each(['escolhido', 'arrastado'] as const)('.xls %s é recusado com o que fazer', async (como) => {
    const { container } = render(
      <ImportUploader label="Importar Compras" onDryRun={makeDryRun()} onApply={makeApply()} />,
    );
    // O campo é recriado a cada escolha.
    const escolher = (files: File[]) =>
      fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files } });
    escolher([new File(['x'], 'nova.xlsx')]);
    expect(await screen.findByRole('button', { name: /Validar Importação/ })).toBeInTheDocument();

    const files = [new File(['x'], 'antiga.XLS')];
    if (como === 'escolhido') escolher(files);
    else fireEvent.drop(screen.getByText('Clique ou arraste o arquivo aqui'), { dataTransfer: { files, items: [] } });

    expect(await screen.findByText('Salve a planilha como .xlsx e envie de novo.')).toBeInTheDocument();
    // Nem o arquivo recusado nem o anterior ficam prontos para validar.
    await waitFor(() => expect(screen.queryByRole('button', { name: /Validar Importação/ })).not.toBeInTheDocument());
    expect(screen.queryByText(/antiga|nova\.xlsx/)).not.toBeInTheDocument();

    escolher([new File(['x'], 'nova.xlsx')]);
    expect(await screen.findByRole('button', { name: /Validar Importação/ })).toBeInTheDocument();
    expect(screen.queryByText('Salve a planilha como .xlsx e envie de novo.')).not.toBeInTheDocument();
  });

  test('renderiza a descrição quando fornecida', () => {
    render(
      <ImportUploader
        label="Importar Compras"
        description="Envie a planilha exportada do sistema."
        onDryRun={makeDryRun()}
        onApply={makeApply()}
      />,
    );

    expect(
      screen.getByText('Envie a planilha exportada do sistema.'),
    ).toBeInTheDocument();
  });

  test('não renderiza descrição quando ausente', () => {
    render(
      <ImportUploader
        label="Importar Compras"
        onDryRun={makeDryRun()}
        onApply={makeApply()}
      />,
    );

    expect(
      screen.queryByText('Envie a planilha exportada do sistema.'),
    ).not.toBeInTheDocument();
  });

  test('estado inicial: sem botões de validar, importar ou nova importação', () => {
    render(
      <ImportUploader
        label="Importar Compras"
        onDryRun={makeDryRun()}
        onApply={makeApply()}
      />,
    );

    // Sem arquivo selecionado, o passo 2 (validar) ainda não aparece
    expect(
      screen.queryByRole('button', { name: /Validar Importação/i }),
    ).not.toBeInTheDocument();
    // Nada validado/aplicado → sem botão de aplicar nem de reset
    expect(
      screen.queryByRole('button', { name: /Realizar Importação/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Nova Importação/i }),
    ).not.toBeInTheDocument();
  });

  test('não chama onDryRun nem onApply na montagem', () => {
    const onDryRun = makeDryRun();
    const onApply = makeApply();

    render(
      <ImportUploader label="Importar Compras" onDryRun={onDryRun} onApply={onApply} />,
    );

    expect(onDryRun).not.toHaveBeenCalled();
    expect(onApply).not.toHaveBeenCalled();
  });
});
