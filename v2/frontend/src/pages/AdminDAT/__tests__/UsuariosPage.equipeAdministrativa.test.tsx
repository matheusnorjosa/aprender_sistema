/**
 * Papel "Equipe administrativa" (EQUIPE) no formulário de Usuários (decisão do dono, 05/10/2026).
 *
 * - Não vem de função (grupo): o form tem uma caixa própria, hidratada de `equipe_administrativa`.
 * - O Salvar reenvia o valor hidratado (salvar sem mudar mantém o vínculo); só o superuser envia.
 * - Com a caixa marcada, a função deixa de ser obrigatória ao criar e a gerência passa a ser.
 * - O detalhe mostra o papel em pt-BR.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';

import {
  avisoDoPacote,
  buildUsuarioPayload,
  lotacaoObrigatoria,
  type UsuarioFormValues,
} from '../usuario_form_helpers';

const { USUARIOS, GERENCIAS } = vi.hoisted(() => ({
  USUARIOS: [
    {
      id: 21, username: 'suporte.teste', email: 'suporte@example.invalid', first_name: 'Suporte', last_name: 'Teste',
      cpf_masked: '***.***.000-21', is_active: true, is_superuser: false,
      groups: [], group_ids_display: [],
      gerencia_atual: { gerencia_id: 4, rotulo: 'DAT', nome_setor: 'DAT', setor_canonico: 'DAT', papel: 'EQUIPE' },
      equipe_administrativa: true,
    },
  ],
  GERENCIAS: [
    {
      id: 4, nome: 'G DAT', nome_setor: 'DAT', nome_exibicao: 'DAT', rotulo: 'DAT',
      setor_canonico: 'DAT', setor_canonico_confianca: '', gerente: null, gerente_nome: '', ativo: true,
      descricao: '', projetos_count: 0, created_at: '', updated_at: '',
    },
  ],
}));

vi.mock('../../../api/auth', () => ({
  checkAuth: vi.fn().mockResolvedValue({ authenticated: true, user: { is_superuser: true } }),
}));
vi.mock('../../../api/ops', () => ({ importUsuarios: vi.fn() }));
vi.mock('../../../api/adminDAT', () => ({
  listUsers: vi.fn().mockResolvedValue({ results: USUARIOS, count: 1, next: null, previous: null }),
  createUser: vi.fn(),
  updateUser: vi.fn().mockResolvedValue({}),
  deleteUser: vi.fn(),
  resetUserPassword: vi.fn(),
  listGroups: vi.fn().mockResolvedValue({
    results: [{ id: 2, name: 'Formador' }], count: 1, next: null, previous: null,
  }),
  getRBACMeta: vi.fn().mockResolvedValue({
    setor_groups: ['DAT'], funcao_groups: ['Formador'], categories: [], setores_produto: [],
  }),
  listGerencias: vi.fn().mockResolvedValue({ results: GERENCIAS, count: 1, next: null, previous: null }),
}));

import { updateUser } from '../../../api/adminDAT';
import UsuariosPage from '../UsuariosPage';

function renderPage() {
  return render(
    <MemoryRouter>
      <UsuariosPage />
    </MemoryRouter>,
  );
}

const BASE: UsuarioFormValues = {
  username: 'u',
  email: 'u@example.invalid',
  is_active: true,
  is_superuser: false,
  gerencia_id: 4,
  funcao_ids: [],
};
const OPCOES = { isEditing: true, cpfEditUnlocked: false, currentIsSuperuser: true };

describe('buildUsuarioPayload — equipe administrativa', () => {
  test('superuser envia o valor da caixa, marcado ou não', () => {
    expect(buildUsuarioPayload({ ...BASE, equipe_administrativa: true }, OPCOES)).toMatchObject({
      equipe_administrativa: true,
    });
    expect(buildUsuarioPayload({ ...BASE, equipe_administrativa: false }, OPCOES)).toMatchObject({
      equipe_administrativa: false,
    });
  });

  test('sem valor hidratado ou sem ser superuser, não envia (o backend mantém como está)', () => {
    expect(buildUsuarioPayload(BASE, OPCOES)).not.toHaveProperty('equipe_administrativa');
    expect(
      buildUsuarioPayload({ ...BASE, equipe_administrativa: true }, { ...OPCOES, currentIsSuperuser: false }),
    ).not.toHaveProperty('equipe_administrativa');
  });
});

describe('lotacaoObrigatoria — equipe administrativa', () => {
  test('ao criar só com a equipe, a função não é obrigatória e a gerência é', () => {
    expect(
      lotacaoObrigatoria({ currentIsSuperuser: true, isEditing: false, temLotacao: false, equipeAdministrativa: true }),
    ).toEqual({ gerencia: true, funcao: false });
  });

  test('na edição, marcar a equipe exige a gerência mesmo sem lotação', () => {
    expect(
      lotacaoObrigatoria({ currentIsSuperuser: true, isEditing: true, temLotacao: false, equipeAdministrativa: true }),
    ).toEqual({ gerencia: true, funcao: false });
  });
});

describe('avisoDoPacote (PR 11)', () => {
  test('DAT e Controle dão o pacote, inclusive aprovar; as demais (fora a Diretoria) não', () => {
    expect(avisoDoPacote({ nome: 'GERENCIA DAT' })).toMatch(/inclusive aprovar/);
    expect(avisoDoPacote({ nome: 'CONTROLE' })).toMatch(/inclusive aprovar/);
    expect(avisoDoPacote({ nome: 'SUPERINTENDENCIA' })).toBeNull();
    expect(avisoDoPacote({ nome: 'GERENCIA 2' })).toBeNull();
    expect(avisoDoPacote(undefined)).toBeNull();
  });
});

describe('UsuariosPage — equipe administrativa', () => {
  beforeEach(() => vi.clearAllMocks());

  test('o formulário mostra a caixa marcada e salvar sem mudar reenvia o papel', async () => {
    const user = userEvent.setup();
    renderPage();
    const editBtns = await screen.findAllByRole('button', { name: /editar/i }, { timeout: 15000 });
    await user.click(editBtns[0]!);
    const dialog = await screen.findByRole('dialog', {}, { timeout: 10000 });

    const caixa = within(dialog).getByRole('checkbox', { name: /equipe administrativa/i });
    expect(caixa).toBeChecked();
    // A ajuda da caixa diz o que ela dá em cada gerência com pacote, inclusive na SPE (PR 2-b da Integra).
    expect(within(dialog).getByText(/da Diretoria ou da SPE, abrir a Integra/)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /^salvar$/i }));

    await vi.waitFor(() => expect(updateUser).toHaveBeenCalled(), { timeout: 10000 });
    expect(vi.mocked(updateUser).mock.calls[0]![1]).toMatchObject({ equipe_administrativa: true, gerencia_id: 4 });
  }, 40000);

  test('desmarcar a caixa envia o papel desligado', async () => {
    const user = userEvent.setup();
    renderPage();
    const editBtns = await screen.findAllByRole('button', { name: /editar/i }, { timeout: 15000 });
    await user.click(editBtns[0]!);
    const dialog = await screen.findByRole('dialog', {}, { timeout: 10000 });

    await user.click(within(dialog).getByRole('checkbox', { name: /equipe administrativa/i }));
    await user.click(within(dialog).getByRole('button', { name: /^salvar$/i }));

    await vi.waitFor(() => expect(updateUser).toHaveBeenCalled(), { timeout: 10000 });
    expect(vi.mocked(updateUser).mock.calls[0]![1]).toMatchObject({ equipe_administrativa: false });
  }, 40000);
});
