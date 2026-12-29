/**
 * ApprovalsPage — "Editar" na linha pendente (decisão de Matheus, 22/12/2026).
 *
 * Só o DAT e o superusuário têm: o servidor deixa os dois salvarem o evento de qualquer pessoa. A gerente da
 * Superintendência e o Controle não (17/12/2026: ela decide, e quem corrige é quem pediu). Quem edita campo material
 * deixa de decidir (PA-02): a tela avisa antes de abrir a edição.
 */
import { act, render, screen, within } from '@testing-library/react';
import userEventLib from '@testing-library/user-event';
import { Modal } from 'antd';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../../api/solicitacoes', () => ({
  listSolicitacoes: vi.fn(),
  approveSolicitacao: vi.fn(),
  rejectSolicitacao: vi.fn(),
  previewSolicitacao: vi.fn(),
  approveSolicitacoesBatch: vi.fn(),
  rejectSolicitacoesBatch: vi.fn(),
}));
vi.mock('../../../api/availability', () => ({ getMe: vi.fn() }));
vi.mock('../../../hooks/usePolling', () => ({ usePolling: () => ({ pausado: false, pausar: () => undefined }) }));

import { getMe } from '../../../api/availability';
import { listSolicitacoes } from '../../../api/solicitacoes';
import { AcessoContext, montarAcesso } from '../../../contexts/AcessoContext';
import type { CurrentUser, Solicitacao } from '../../../types';
import ApprovalsPage from '../ApprovalsPage';

vi.setConfig({ testTimeout: 20_000 });

// A animação do menu do antd deixa `pointer-events: none`, e no jsdom ela não termina.
const userEvent = userEventLib.setup({ pointerEventsCheck: 0 });

const APROVA = ['access_solicitation_approvals'];
const DAT = [...APROVA, 'manage_admin_registries'];
const GERENTE = [...APROVA, 'create_solicitation'];

function linha(extra: Partial<Solicitacao> = {}): Solicitacao {
  return {
    id: 7,
    municipio_nome: 'Sobral',
    projeto_nome: 'Projeto X',
    inicio: '2026-08-25T13:00:00Z',
    fim: '2026-08-25T15:00:00Z',
    status: 'pendente',
    participations: [],
    ...extra,
  } as unknown as Solicitacao;
}

function Edicao(): React.JSX.Element {
  const { pathname, state } = useLocation();
  return <p>{`edicao ${pathname} volta ${(state as { voltarPara: string }).voltarPara}`}</p>;
}

async function abrir(policies: readonly string[], row = linha(), superusuario = false, endereco = '/solicitacoes/aprovacoes'): Promise<void> {
  const eu = { id: 99, is_superuser: superusuario } as unknown as CurrentUser;
  vi.mocked(getMe).mockResolvedValue(eu);
  vi.mocked(listSolicitacoes).mockResolvedValue({ count: 60, next: null, previous: null, results: [row] });
  render(
    <AcessoContext.Provider value={montarAcesso(policies, eu)}>
      <MemoryRouter initialEntries={[endereco]}>
        <Routes>
          <Route path="/solicitacoes/aprovacoes" element={<ApprovalsPage />} />
          <Route path="/solicitacoes/:id/editar" element={<Edicao />} />
        </Routes>
      </MemoryRouter>
    </AcessoContext.Provider>,
  );
  await screen.findByText('Sobral');
}

/** Os rótulos das ações da linha, com as do menu "Mais ações". */
async function acoesDaLinha(): Promise<string[]> {
  const naLinha = screen.getAllByRole('button', { name: /: 25\/08\/2026/ }).map((b) => b.getAttribute('aria-label') ?? '');
  const mais = screen.queryByRole('button', { name: /^Mais ações/ });
  if (mais === null) return naLinha;
  await userEvent.click(mais);
  const menu = await screen.findByRole('menu');
  return [...naLinha, ...within(menu).getAllByRole('menuitem').map((i) => i.textContent ?? '')];
}

async function clicarEditar(): Promise<void> {
  const naLinha = screen.queryByRole('button', { name: /^Editar/ });
  if (naLinha !== null) {
    await userEvent.click(naLinha);
    return;
  }
  await acoesDaLinha();
  await userEvent.click(screen.getByRole('menuitem', { name: 'Editar' }));
}

describe('ApprovalsPage: Editar', () => {
  // O Modal.confirm é estático e não monta no jsdom deste projeto: o teste lê a configuração dele.
  const confirmacao = vi.spyOn(Modal, 'confirm');
  beforeEach(() => {
    vi.clearAllMocks();
    confirmacao.mockReturnValue({ destroy: () => undefined, update: () => undefined });
  });

  test.each([
    ['o Controle', APROVA],
    ['a gerente da Superintendência', GERENTE],
  ])('%s não tem Editar', async (_quem, policies) => {
    await abrir(policies);

    const acoes = await acoesDaLinha();
    expect(acoes.some((a) => a.startsWith('Aprovar'))).toBe(true);
    expect(acoes.some((a) => a.startsWith('Editar'))).toBe(false);
  });

  test('a já decidida não tem Editar, nem para o DAT', async () => {
    await abrir(DAT, linha({ status: 'aprovado' }));

    expect((await acoesDaLinha()).some((a) => a.startsWith('Editar'))).toBe(false);
  });

  test('o DAT lê o aviso, com o foco no Cancelar, e só depois abre a edição', async () => {
    await abrir(DAT);
    await clicarEditar();

    const aviso = confirmacao.mock.calls[0]?.[0];
    expect(aviso).toMatchObject({
      title: 'Editar pode impedir você de decidir',
      okText: 'Editar mesmo assim',
      cancelText: 'Cancelar',
      autoFocusButton: 'cancel',
    });
    const { container } = render(<>{aviso?.content}</>);
    expect(container).toHaveTextContent('25/08/2026 10:00 · Sobral · Projeto X');
    expect(container).toHaveTextContent('ou se o responsável acompanha, você não poderá mais aprovar nem reprovar');
    expect(screen.queryByText(/^edicao/)).not.toBeInTheDocument();

    act(() => void aviso?.onOk?.());
    expect(await screen.findByText('edicao /solicitacoes/7/editar volta /solicitacoes/aprovacoes')).toBeInTheDocument();
  });

  test('quem já não decide a linha abre a edição sem o aviso', async () => {
    await abrir(DAT, linha({ decisao_impedida: 'editada_pelo_ator' }));
    await clicarEditar();

    expect(await screen.findByText(/^edicao \/solicitacoes\/7\/editar/)).toBeInTheDocument();
    expect(confirmacao).not.toHaveBeenCalled();
  });

  test('o superusuário decide mesmo depois de editar: abre sem o aviso', async () => {
    await abrir(DAT, linha(), true);
    await clicarEditar();

    expect(await screen.findByText(/^edicao \/solicitacoes\/7\/editar/)).toBeInTheDocument();
    expect(confirmacao).not.toHaveBeenCalled();
  });

  test('a volta traz a busca, a página e o tamanho', async () => {
    const endereco = '/solicitacoes/aprovacoes?q=sobral&pagina=2&por_pagina=50';
    await abrir(DAT, linha({ decisao_impedida: 'propria' }), false, endereco);

    expect(listSolicitacoes).toHaveBeenCalledWith(expect.objectContaining({ q: 'sobral', page: 2, page_size: 50 }));
    expect(screen.getByRole('searchbox', { name: 'Buscar solicitações' })).toHaveValue('sobral');
    await clicarEditar();
    expect(await screen.findByText(`edicao /solicitacoes/7/editar volta ${endereco}`)).toBeInTheDocument();
  });

  test('endereço com página ou tamanho inválido cai no padrão', async () => {
    await abrir(DAT, linha(), false, '/solicitacoes/aprovacoes?pagina=-3&por_pagina=9999');

    expect(listSolicitacoes).toHaveBeenCalledWith(expect.objectContaining({ page: 1, page_size: 20 }));
  });
});
