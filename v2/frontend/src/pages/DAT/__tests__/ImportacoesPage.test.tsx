/**
 * Tests da página /dat/importacoes (PR-B do plano DAT-Imports, 2026-04-29).
 *
 * Cobertura:
 * - Header com título canônico
 * - 3 categorias renderizadas (Cadastros base, Operacional, Disponibilidade)
 * - 8 cards de upload (cada um com label esperado)
 *
 * Não cobre (escopo de outros PRs):
 * - Guard da rota: só superusuário (`podeImportarPelaTela` em AppRoutes.tsx, decisão do dono de
 *   02/10/2026); coberto em AppRoutes.access-by-profile.test.tsx (bloco Importação pela tela)
 * - Lógica de upload em si (já coberta pelos testes de `ImportUploader`)
 * - Backend gate de cada endpoint (PR-A1 cobre)
 */

import { render, screen, within } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';

import ImportacoesPage from '../ImportacoesPage';

// Mock dos imports — não fazem fetch real durante render
vi.mock('../../../api/ops', () => ({
  importAcoes: vi.fn(),
  importBloqueios: vi.fn(),
  importCadastros: vi.fn(),
  importDeslocamentos: vi.fn(),
  importEquipeGerencia: vi.fn(),
  importMunicipios: vi.fn(),
  importProdutos: vi.fn(),
  importUsuarios: vi.fn(),
}));

describe('ImportacoesPage — DAT > Importações (PR-B)', () => {
  test('renderiza header canônico', () => {
    render(<ImportacoesPage />);
    expect(
      screen.getByRole('heading', { level: 2, name: /DAT.*Importações/i }),
    ).toBeInTheDocument();
  });

  test('diz que o acesso é só do superusuário (decisão do dono de 02/10/2026)', () => {
    render(<ImportacoesPage />);
    expect(screen.getByText(/Acesso restrito ao superusuário\./)).toBeInTheDocument();
    expect(screen.queryByText(/DAT e superusuários/)).not.toBeInTheDocument();
  });

  test('renderiza 3 categorias com títulos corretos', () => {
    render(<ImportacoesPage />);
    expect(screen.getByRole('heading', { level: 3, name: 'Cadastros base' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Operacional' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Disponibilidade' })).toBeInTheDocument();
  });

  test('Cadastros base contém 5 cards (Usuários, Municípios, Coleções, Cadastros DAT, Vínculos)', () => {
    render(<ImportacoesPage />);
    const section = screen.getByRole('region', { name: 'Cadastros base' });
    expect(within(section).getByText(/Importar USUÁRIOS/)).toBeInTheDocument();
    expect(within(section).getByText(/Importar MUNICÍPIOS/)).toBeInTheDocument();
    // Coleção é a família do projeto (06/10/2026): não há mais importação própria de coleções.
    expect(within(section).queryByText(/Importar COLEÇÕES/)).not.toBeInTheDocument();
    expect(within(section).getByText(/Importar CADASTROS DAT/)).toBeInTheDocument();
    expect(within(section).getByText(/Importar VÍNCULOS/)).toBeInTheDocument();
  });

  test('Vínculos: a instrução cita as colunas que o importador lê (equipe_gerencia_import._normalize_row)', () => {
    render(<ImportacoesPage />);
    const texto = screen.getByText(/usuario_cpf ou usuario_email/);
    expect(texto).toHaveTextContent('para APOIO, também coordenador_supervisor');
    expect(screen.queryByText(/usuario \(cpf ou email\)/)).not.toBeInTheDocument();
  });

  test('Operacional contém 2 cards (Ações, Produtos)', () => {
    render(<ImportacoesPage />);
    const section = screen.getByRole('region', { name: 'Operacional' });
    // A lista antiga de compras saiu de uso (G29, decisão do dono de 05/11/2026): a atual é a de
    // Gestão de Compras (DATCompra), que não tem importação pela tela.
    expect(within(section).queryByText(/Importar COMPRAS/)).not.toBeInTheDocument();
    // A importação de eventos pela tela saiu (#1628, decisão do dono de 07/11/2026): o evento nasce
    // só pela Nova Solicitação e pela carga única da virada.
    expect(within(section).queryByText(/Importar EVENTOS/)).not.toBeInTheDocument();
    expect(within(section).getByText(/Importar AÇÕES/)).toBeInTheDocument();
    expect(within(section).getByText(/Importar PRODUTOS/)).toBeInTheDocument();
  });

  test('Disponibilidade contém 2 cards (Bloqueios, Deslocamentos)', () => {
    render(<ImportacoesPage />);
    const section = screen.getByRole('region', { name: 'Disponibilidade' });
    expect(within(section).getByText(/Importar BLOQUEIOS/)).toBeInTheDocument();
    expect(within(section).getByText(/Importar DESLOCAMENTOS/)).toBeInTheDocument();
  });

  test('total de 8 cards de import (4 + 2 + 2)', () => {
    render(<ImportacoesPage />);
    // Cada card tem um label começando com "Importar X".
    const cardLabels = screen.getAllByText(/^Importar [A-Z]/);
    expect(cardLabels).toHaveLength(8);
  });
});
