/**
 * EditSolicitacaoPage — evento que está no Google Agenda (PUBLISHED, ou ERROR com o id de lá; 11/12/2026).
 *
 * Salvar não escreve no Google: quem publica (Apoio ou Controle) confirma a atualização. Data, município,
 * projetos, tipo e modalidade ficam travados, com o motivo na tela; o horário muda.
 *
 * ComboBox e DateTimeRange são os reais, para conferir o que fica desabilitado.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import message from 'antd/es/message';

const { getSolicitacaoMock, updateSolicitacaoMock, lookupProjetosMock } = vi.hoisted(() => ({
  getSolicitacaoMock: vi.fn(),
  updateSolicitacaoMock: vi.fn(),
  lookupProjetosMock: vi.fn(),
}));

vi.mock('../../../api/solicitacoes', () => ({
  getSolicitacao: getSolicitacaoMock,
  updateSolicitacao: updateSolicitacaoMock,
}));
vi.mock('../../../api/lookup', () => ({
  lookupMunicipiosWithFilters: vi.fn().mockResolvedValue([]),
  lookupProjetos: lookupProjetosMock,
  lookupTiposEvento: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../../components/FormadoresPicker', () => ({ default: () => null }));
vi.mock('../../../components/CoordenadoresPicker', () => ({ default: () => null }));

import EditSolicitacaoPage from '../EditSolicitacaoPage';
import { RoteadorDeDados } from './roteadorDeDados';

const SOLICITACAO = {
  id: 42,
  usuario: 1,
  municipio: 5,
  municipio_nome: 'Sobral',
  projeto: 10,
  projeto_nome: 'Vidas',
  tipo_evento: 2,
  tipo_evento_nome: 'Reunião',
  coordenador: 1,
  coordenador_nome: 'Ana Coordenadora',
  coordenador_acompanha: false,
  inicio: '2099-10-10T12:00:00Z',
  fim: '2099-10-10T15:00:00Z',
  status: 'aprovado',
  fluxo: 'NAO_SUPER',
  gcal_status: 'PUBLISHED',
  external_event_id: 'g-1',
  is_online: false,
  participations: [{ role: 'FORMADOR', usuario: { id: 99, first_name: 'Bruno', last_name: 'Formador' } }],
};

const AVISO = 'Este evento está no Google Agenda';
const TRAVADO = 'Não muda enquanto o evento está no Google Agenda.';
const DATA_TRAVADA = 'A data não muda enquanto o evento está no Google Agenda. O horário pode mudar.';

async function abrir(solicitacao: Record<string, unknown> = SOLICITACAO): Promise<void> {
  getSolicitacaoMock.mockResolvedValue(solicitacao);
  render(
    <RoteadorDeDados initialEntries={['/solicitacoes/42/editar']}>
      <Routes>
        <Route path="/solicitacoes/:id/editar" element={<EditSolicitacaoPage />} />
      </Routes>
    </RoteadorDeDados>,
  );
  await screen.findByText('Editar Solicitação #42');
}

function salvar(): void {
  fireEvent.click(screen.getByText('Salvar Alterações'));
}

describe('EditSolicitacaoPage — evento no Google Agenda', { timeout: 20000 }, () => {
  beforeEach(() => {
    getSolicitacaoMock.mockReset();
    updateSolicitacaoMock.mockReset();
    lookupProjetosMock.mockReset().mockResolvedValue([]);
    vi.spyOn(message, 'success').mockImplementation(vi.fn()).mockClear();
    vi.spyOn(message, 'error').mockImplementation(vi.fn()).mockClear();
  });

  test.each(['PUBLISHED', 'ERROR'])('%s com o id: o formulário abre e avisa quem atualiza a agenda', async (gcal_status) => {
    await abrir({ ...SOLICITACAO, gcal_status });
    expect(screen.getByText(AVISO)).toBeInTheDocument();
    expect(
      screen.getByText(
        'Depois de salvar, quem publica (Controle ou DAT; no Fluir e na Gestão Escolar, também o Apoio de Coordenação) atualiza a agenda. Para mudar um campo travado, peça a um deles que tire o evento só do Google.',
      ),
    ).toBeInTheDocument();
  });

  test('projeto, combo, tipo, município e modalidade ficam travados, com o motivo ligado a cada campo', async () => {
    await abrir({ ...SOLICITACAO, projeto_2: 11, projetos: [{ id: 10, nome: 'Vidas' }, { id: 11, nome: 'Fluir' }] });
    for (const campo of [
      screen.getByLabelText('Projeto'),
      screen.getByLabelText('Combo'),
      screen.getByLabelText('Tipo de Evento'),
      screen.getByLabelText('Município'),
      screen.getByRole('checkbox', { name: 'Evento online (Google Meet)' }),
    ]) {
      expect(campo).toBeDisabled();
      expect(campo).toHaveAccessibleDescription(TRAVADO);
    }
    expect(screen.getAllByText(TRAVADO)).toHaveLength(5);
  });

  test('a data fica travada e o horário continua editável', async () => {
    await abrir();
    expect(screen.getByLabelText('Data')).toBeDisabled();
    expect(screen.getByLabelText('Data')).toHaveAccessibleDescription(DATA_TRAVADA);
    expect(screen.getByLabelText('Início')).toBeEnabled();
    expect(screen.getByLabelText('Fim')).toBeEnabled();
  });

  test('sem 2º projeto gravado, o Combo não aparece, mesmo havendo parceiro', async () => {
    lookupProjetosMock.mockResolvedValue([{ id: 11, label: 'Fluir' }]);
    await abrir();
    await waitFor(() => expect(lookupProjetosMock).toHaveBeenCalled());
    expect(screen.queryByLabelText('Combo')).not.toBeInTheDocument();
  });

  test('ERROR sem o id do Google (a publicação não criou o evento): sem aviso e sem trava', async () => {
    await abrir({ ...SOLICITACAO, gcal_status: 'ERROR', external_event_id: null });
    expect(screen.queryByText(AVISO)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Município')).toBeEnabled();
    expect(screen.getByLabelText('Data')).toBeEnabled();
    expect(screen.queryByText(TRAVADO)).not.toBeInTheDocument();
  });

  test('salvou com atualização pendente: diz que a agenda muda quando quem publica confirmar', async () => {
    updateSolicitacaoMock.mockResolvedValue({ ...SOLICITACAO, atualizacao_pendente: true });
    await abrir();
    salvar();
    await waitFor(() =>
      expect(message.success).toHaveBeenCalledWith(
        'Solicitação salva. A agenda do Google muda quando quem publica (Controle ou DAT; no Fluir e na Gestão Escolar, também o Apoio de Coordenação) confirmar.',
        8,
      ),
    );
  });

  test('salvou o que a agenda não mostra (sem pendência): a mensagem de sempre', async () => {
    updateSolicitacaoMock.mockResolvedValue({ ...SOLICITACAO, atualizacao_pendente: false });
    await abrir();
    salvar();
    await waitFor(() => expect(message.success).toHaveBeenCalledWith('Solicitação atualizada com sucesso!'));
  });

  test('vários campos recusados juntos: todas as frases do servidor, cada uma uma vez', async () => {
    const data = 'Este evento está no Google Agenda: a data não muda (o horário, no mesmo dia, pode mudar).';
    const fim = 'Com esse horário o evento já teria terminado, e o sistema não atualiza evento passado no Google.';
    updateSolicitacaoMock.mockRejectedValue({
      response: {
        status: 400,
        data: { code: 'INVALID', detail: 'Erro de validação.', errors: { inicio: [data], fim: [data], municipio: [fim] } },
      },
    });
    await abrir();
    salvar();
    await waitFor(() => expect(message.error).toHaveBeenCalledWith(`${data} ${fim}`, 10));
  });

  test('SUPER aprovada no Google: a mudança que voltaria para aprovação avisa que não será salva', async () => {
    await abrir({ ...SOLICITACAO, fluxo: 'SUPER' });
    fireEvent.click(screen.getByRole('radio', { name: 'Sim' }));
    expect(
      await screen.findByText(
        'Esta mudança voltaria o evento para aprovação e não será salva, porque ele está no Google Agenda.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('Esta mudança volta o evento para aprovação.')).not.toBeInTheDocument();
  });
});
