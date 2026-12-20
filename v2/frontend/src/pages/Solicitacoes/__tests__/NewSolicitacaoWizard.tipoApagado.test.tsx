/**
 * Nova Solicitação — apagar o texto do Tipo de Evento para buscar outro (com o ComboBox de verdade).
 *
 * Num tipo sem projeto, apagar o texto da caixa não pode tirar o tipo no meio da digitação: a tela trocaria de
 * campos (voltaria o Projeto), o setor escolhido sumiria e o "Evento online" seria desmarcado sem a pessoa pedir.
 * Só ao sair da caixa vazia o tipo sai.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { renderNoRoteador } from '../../../test/comRoteador';
import { ComAcesso } from '../../../test/comAcesso';

const { getMeMock } = vi.hoisted(() => ({ getMeMock: vi.fn() }));

vi.mock('react-router', async () => {
  const actual = await vi.importActual('react-router');
  return { ...actual, useNavigate: () => vi.fn() };
});
vi.mock('../../../api/solicitacoes', () => ({ createSolicitacoesEmLote: vi.fn() }));
vi.mock('../../../api/availability', () => ({
  getMe: getMeMock,
  getGerencias: vi.fn().mockResolvedValue([]),
  checkAvailabilityMany: vi.fn().mockResolvedValue({ ok: true, results: [] }),
}));
vi.mock('../../../api/lookup', () => ({
  lookupMunicipiosWithFilters: vi.fn().mockResolvedValue([]),
  lookupProjetos: vi.fn().mockResolvedValue([]),
  lookupTiposEvento: vi.fn().mockResolvedValue([
    { id: 789, label: 'Formação', exige_projeto: true },
    { id: 900, label: 'Visita comercial', exige_projeto: false },
  ]),
  lookupUsuarios: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../../components/DateTimeRange', () => ({ default: () => null }));
vi.mock('../../../components/FormadoresPicker', () => ({ default: () => <div /> }));
vi.mock('../../../components/CoordenadoresPicker', () => ({ default: () => <div /> }));

import NewSolicitacaoWizard from '../NewSolicitacaoWizard';

const ESPERA = { timeout: 5000 };

describe('Nova Solicitação — apagar o texto do tipo sem projeto', { timeout: 30000 }, () => {
  beforeEach(() => {
    getMeMock.mockResolvedValue({
      id: 1,
      name: 'Ana Coordenadora',
      username: 'ana',
      is_superuser: false,
      lotacoes: [
        { id: 7, rotulo: 'Relacionamento' },
        { id: 8, rotulo: 'Comercial' },
      ],
    });
  });

  async function escolherTipoSetorEOnline() {
    renderNoRoteador(
      <ComAcesso policies={['create_solicitation', 'create_solicitation_without_project']}>
        <NewSolicitacaoWizard />
      </ComAcesso>,
    );
    const user = userEvent.setup();
    const tipo = await screen.findByLabelText('Tipo de Evento');
    await user.click(tipo);
    await user.click(await screen.findByTitle('Visita comercial'));
    await waitFor(() => expect(screen.getByLabelText('Setor')).not.toBeDisabled(), ESPERA);
    await user.click(screen.getByLabelText('Setor'));
    await user.click(await screen.findByTitle('Comercial'));
    await user.click(screen.getByLabelText('Evento online (Google Meet)'));
    expect(screen.getByLabelText('Evento online (Google Meet)')).toBeChecked();
    return { tipo };
  }

  test('apagar o texto não troca os campos, nem tira o setor, nem desmarca o online', async () => {
    const { tipo } = await escolherTipoSetorEOnline();

    fireEvent.change(tipo, { target: { value: '' } });

    expect(screen.queryByLabelText('Projeto')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Setor')).toBeInTheDocument();
    expect(document.querySelector('.ant-select-selection-item[title="Comercial"]')).not.toBeNull();
    expect(screen.getByLabelText('Evento online (Google Meet)')).toBeChecked();
  });

  test('sair da caixa vazia tira o tipo: o projeto volta e a região educada avisa', async () => {
    const { tipo } = await escolherTipoSetorEOnline();

    fireEvent.change(tipo, { target: { value: '' } });
    fireEvent.blur(tipo);

    expect(await screen.findByLabelText('Projeto', undefined, ESPERA)).toBeInTheDocument();
    const regiao = document.getElementById('aviso-do-tipo');
    expect(regiao?.textContent).toContain('Projeto, Nº da formação, Formadores e Coordenador voltaram ao formulário');
  });
});
