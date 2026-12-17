/**
 * Erro de validação só de campo chega do servidor como `{detail: "Erro de validação.", errors: {campo: [...]}}`.
 * As telas DAT mostravam só `error.message` ("Erro: Erro de validação."): o motivo se perdia. Agora ele aparece
 * no campo e no aviso (`errosDosCampos` + `mensagemDoErro`, os mesmos do AdminDAT e da Compras).
 *
 * Coordenadores serve de amostra: as outras telas DAT (Ações, Cadastros, Registros e as quatro formas do Plano)
 * usam o mesmo par no `catch` do salvar.
 */
import '@ant-design/v5-patch-for-react-19'; // sem ele o `message` estático do antd nem renderiza no React 19
import { describe, expect, test, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';

const { rowA } = vi.hoisted(() => ({
  rowA: {
    id: 11, nome: 'Ana', email: 'a@x.com', telefone: '', area: 'DAT', cargo: '',
    data_admissao: '2026-01-10', ativo: true, foto_url: null, total_municipios: 1, total_projetos: 2,
  },
}));

vi.mock('../../../api/datModule', () => ({
  listCoordenadoresDAT: vi.fn().mockResolvedValue({ results: [rowA], count: 1, next: null, previous: null }),
  getCoordenadorDAT: vi.fn().mockResolvedValue({
    ...rowA, observacoes: '', email_alternativo: '', telefone_alternativo: '',
  }),
  createCoordenadorDAT: vi.fn(),
  updateCoordenadorDAT: vi.fn(),
  deleteCoordenadorDAT: vi.fn(),
  getCoordenadorAlocacoes: vi.fn().mockResolvedValue([]),
  getAreasOptions: vi.fn().mockResolvedValue([]),
  getProjetosOptions: vi.fn().mockResolvedValue([]),
  getMunicipiosOptions: vi.fn().mockResolvedValue([]),
}));

import CoordenadoresPage from '../CoordenadoresPage';
import { updateCoordenadorDAT } from '../../../api/datModule';

// Como o `fetchAPI` monta o erro: `message` = `detail`, e o corpo inteiro em `response.data`.
const erroSoDeCampo = Object.assign(new Error('Erro de validação.'), {
  response: {
    status: 400,
    data: { detail: 'Erro de validação.', code: 'VALIDATION_ERROR', errors: { email: ['Este e-mail já está em uso.'] } },
  },
});

describe('telas DAT: o motivo do erro de campo não se perde', () => {
  beforeEach(() => vi.clearAllMocks());

  test(
    'salvar com erro só de campo mostra o motivo no campo e no aviso',
    async () => {
      vi.mocked(updateCoordenadorDAT).mockRejectedValueOnce(erroSoDeCampo);
      const user = userEvent.setup();
      render(
        <MemoryRouter>
          <CoordenadoresPage />
        </MemoryRouter>,
      );
      await user.click(await screen.findByLabelText('Visualizar como lista', {}, { timeout: 15000 }));
      const [editar] = await screen.findAllByLabelText(/^Editar: /, {}, { timeout: 15000 });
      await user.click(editar);
      await waitFor(async () => expect(await screen.findByLabelText('Nome Completo')).toHaveValue('Ana'), {
        timeout: 10000,
      });

      await user.click(screen.getByRole('button', { name: 'Salvar' }));

      expect(await screen.findByText('Este e-mail já está em uso.', {}, { timeout: 10000 })).toBeInTheDocument();
      expect(await screen.findByText('Erro: Este e-mail já está em uso.')).toBeInTheDocument();
      expect(screen.queryByText('Erro: Erro de validação.')).not.toBeInTheDocument();
    },
    45000,
  );
});
