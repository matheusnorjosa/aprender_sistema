/**
 * EditSolicitacaoPage — sair sem salvar pergunta antes, a volta é para a tela de origem (com o filtro e a página) e o
 * que falta preencher aparece no próprio campo. O formulário é o de verdade; só a API é de mentira.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const { getSolicitacaoMock, updateSolicitacaoMock, reenviarSolicitacaoMock } = vi.hoisted(() => ({
  getSolicitacaoMock: vi.fn(),
  updateSolicitacaoMock: vi.fn(),
  reenviarSolicitacaoMock: vi.fn(),
}));

vi.mock('../../../api/solicitacoes', () => ({
  getSolicitacao: getSolicitacaoMock,
  updateSolicitacao: updateSolicitacaoMock,
  reenviarSolicitacao: reenviarSolicitacaoMock,
}));
vi.mock('../../../api/lookup', () => ({
  lookupMunicipiosWithFilters: vi.fn().mockResolvedValue([]),
  lookupProjetos: vi.fn().mockResolvedValue([]),
  lookupTiposEvento: vi.fn().mockResolvedValue([]),
  lookupUsuarios: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../../hooks/useAvailabilityPreview', () => ({ useAvailabilityPreview: () => ({ status: 'ocioso' }) }));

import message from 'antd/es/message';
import { ComAcesso } from '../../../test/comAcesso';
import { enderecoAtual } from '../../../test/comRoteador';
import EditSolicitacaoPage from '../EditSolicitacaoPage';

const ORIGEM = '/solicitacoes/meus-eventos?status=reprovado&pagina=3';
const SOLICITACAO = {
  id: 42,
  usuario: 1,
  coordenador: 1,
  coordenador_nome: 'Carla Dias',
  coordenador_acompanha: false,
  municipio: 5,
  municipio_nome: 'Sobral',
  projeto: 10,
  projeto_nome: 'Vidas',
  tipo_evento: 2,
  tipo_evento_nome: 'Visita',
  inicio: '2099-10-10T12:00:00Z',
  fim: '2099-10-10T15:00:00Z',
  status: 'pendente',
  fluxo: 'NAO_SUPER',
  gcal_status: 'NONE',
  participations: [
    { role: 'FORMADOR', usuario: { id: 7, username: 'formador1', first_name: 'Ana', last_name: 'Lima', email: '' } },
  ],
};

async function abrir(state: unknown = { voltarPara: ORIGEM }): Promise<ReturnType<typeof createMemoryRouter>> {
  const router = createMemoryRouter(
    [
      { path: '/solicitacoes/:id/editar', element: <ComAcesso policies={[]}><EditSolicitacaoPage /></ComAcesso> },
      { path: '*', element: <p>Outra página</p> },
    ],
    { initialEntries: [{ pathname: '/solicitacoes/42/editar', state }] },
  );
  render(<RouterProvider router={router} />);
  await screen.findByText('Editar Solicitação #42');
  return router;
}

const clicar = (nome: RegExp | string): void => {
  fireEvent.click(screen.getByRole('button', { name: nome }));
};
const mudarSegmento = (): void => {
  fireEvent.change(screen.getByLabelText('Segmento'), { target: { value: 'Fundamental I' } });
};

beforeEach(() => {
  getSolicitacaoMock.mockReset().mockResolvedValue(SOLICITACAO);
  updateSolicitacaoMock.mockReset().mockResolvedValue(SOLICITACAO);
  reenviarSolicitacaoMock.mockReset().mockResolvedValue(SOLICITACAO);
  vi.spyOn(message, 'success').mockImplementation(vi.fn());
  vi.spyOn(message, 'error').mockImplementation(vi.fn());
});

describe('EditSolicitacaoPage — sair', { timeout: 30000 }, () => {
  test('sem mudança, sai direto para a tela de origem, com o filtro e a página', async () => {
    const router = await abrir();
    clicar('Voltar sem salvar');

    await screen.findByText('Outra página');
    expect(enderecoAtual(router)).toBe(ORIGEM);
  });

  test('aberta direto pelo endereço, volta para Meus Eventos', async () => {
    const router = await abrir(null);
    clicar('Voltar sem salvar');

    await screen.findByText('Outra página');
    expect(enderecoAtual(router)).toBe('/solicitacoes/meus-eventos');
  });

  test('com mudança, pergunta começando em "Continuar editando"; continuar mantém o que foi digitado', async () => {
    const router = await abrir();
    mudarSegmento();
    clicar('Voltar sem salvar');

    const dialogo = await screen.findByRole('dialog', { name: 'Sair sem salvar?' });
    const continuar = within(dialogo).getByRole('button', { name: 'Continuar editando' });
    await waitFor(() => expect(continuar).toHaveFocus());
    fireEvent.click(continuar);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(enderecoAtual(router)).toBe('/solicitacoes/42/editar');
    expect(screen.getByLabelText('Segmento')).toHaveValue('Fundamental I');

    // Qualquer saída pergunta (menu, Voltar do navegador), não só o botão.
    void router.navigate('/home');
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Sair e descartar' }));
    await screen.findByText('Outra página');
    expect(enderecoAtual(router)).toBe('/home');
  });

  test('desfazer a mudança deixa sair sem pergunta', async () => {
    await abrir();
    mudarSegmento();
    fireEvent.change(screen.getByLabelText('Segmento'), { target: { value: '' } });
    clicar('Voltar sem salvar');

    expect(await screen.findByText('Outra página')).toBeInTheDocument();
  });

  test('mudar o horário e voltar ao mesmo instante não é mudança', async () => {
    getSolicitacaoMock.mockResolvedValue({ ...SOLICITACAO, inicio: '2099-10-10T09:00:00-03:00', fim: '2099-10-10T12:00:00-03:00' });
    await abrir();
    fireEvent.change(screen.getByLabelText('Início'), { target: { value: '08:00' } });
    fireEvent.change(screen.getByLabelText('Início'), { target: { value: '09:00' } });
    clicar('Voltar sem salvar');

    expect(await screen.findByText('Outra página')).toBeInTheDocument();
  });

  test('depois de salvar, volta para a origem sem perguntar', async () => {
    const router = await abrir();
    mudarSegmento();
    clicar(/Salvar Alterações/);

    await screen.findByText('Outra página');
    expect(updateSolicitacaoMock).toHaveBeenCalledTimes(1);
    expect(enderecoAtual(router)).toBe(ORIGEM);
  });

  test('salvou mas o reenvio falhou: sair não diz que a mudança será perdida', async () => {
    getSolicitacaoMock.mockResolvedValue({ ...SOLICITACAO, status: 'reprovado', pode_reenviar: true });
    reenviarSolicitacaoMock.mockRejectedValue(new Error('Tente de novo.'));
    await abrir();
    mudarSegmento();
    clicar(/Salvar e reenviar/);
    await waitFor(() => expect(message.error).toHaveBeenCalledWith(expect.stringMatching(/reenvio para aprovação falhou/)));
    // O aviso sai antes de a tela terminar de gravar.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Voltar sem salvar' })).toBeEnabled());
    await waitFor(() => expect(screen.getByRole('button', { name: /Salvar e reenviar/ })).not.toHaveClass('ant-btn-loading'));

    clicar('Voltar sem salvar');
    expect(await screen.findByText('Outra página')).toBeInTheDocument();
  });
});

describe('EditSolicitacaoPage — campos', { timeout: 30000 }, () => {
  test('os obrigatórios têm asterisco, e o que falta aparece no próprio campo ao salvar', async () => {
    getSolicitacaoMock.mockResolvedValue({ ...SOLICITACAO, projeto: null, projeto_nome: null, municipio: null, projetos: [{}] });
    await abrir();
    for (const rotulo of ['Projeto', 'Tipo de Evento', 'Município', 'Formadores', 'Coordenador(es)']) {
      expect(screen.getByText(rotulo, { selector: 'label' })).toHaveClass('ant-form-item-required');
    }
    for (const rotulo of ['Data', 'Início', 'Fim']) {
      expect(screen.getByLabelText(rotulo)).toHaveAttribute('aria-required', 'true');
    }
    expect(screen.queryByText('Selecione um projeto.')).not.toBeInTheDocument();

    clicar(/Salvar Alterações/);

    expect(await screen.findByText('Selecione um município.')).toBeInTheDocument();
    expect(screen.getByLabelText('Projeto')).toHaveAccessibleDescription(/Selecione um projeto\./);
    expect(screen.getByLabelText('Projeto')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByText('Selecione um tipo de evento.')).not.toBeInTheDocument();
    expect(updateSolicitacaoMock).not.toHaveBeenCalled();
  });

  test('a pergunta sobre avaliar o formador, sem resposta, também mostra o erro no campo', async () => {
    getSolicitacaoMock.mockResolvedValue({
      ...SOLICITACAO,
      pretende_avaliar_formador: true,
      formador_avaliado: null,
      avaliaveis_ids: [7],
    });
    await abrir();
    clicar(/Salvar Alterações/);

    expect(await screen.findByText('Escolha o formador que você pretende avaliar.')).toBeInTheDocument();
    expect(screen.getByLabelText('Qual formador você pretende avaliar?')).toHaveAccessibleDescription(
      'Escolha o formador que você pretende avaliar.',
    );
    expect(updateSolicitacaoMock).not.toHaveBeenCalled();
  });

  test('a modalidade é ajuda do campo, sem caixas de aviso', async () => {
    await abrir();

    expect(screen.getByText('Evento presencial: nenhum link de reunião será gerado.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText('Editando solicitação')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: /Evento online/ }));
    expect(screen.getByText(/Link do Google Meet será gerado/)).toBeInTheDocument();
  });
});
