/**
 * Minhas Solicitações — item 36 (19/10/2026). Desde 14/12/2026 é a lista de "Meus Eventos"; a busca, o
 * filtro de status, as ações e os motivos de quem criou seguem os mesmos.
 *
 * - Paginação no servidor (antes: as 100 primeiras, paginadas no cliente; da 6ª página em diante, vazio).
 * - Falha ao carregar: o motivo e "Tentar de novo", não as linhas da carga anterior.
 * - Busca: espera a pessoa parar de digitar e só a resposta mais recente vale.
 * - Excluir cita a solicitação e começa no Cancelar.
 * - Evento já no Google Agenda: a tela diz o motivo e a quem pedir, por um botão que o teclado alcança.
 * - Sem rolagem horizontal: no celular, as ações vão para "Mais ações".
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { Link, MemoryRouter } from 'react-router';
import Modal from 'antd/es/modal';
import message from 'antd/es/message';

const { listSolicitacoesMock, deleteSolicitacaoMock } = vi.hoisted(() => ({
  listSolicitacoesMock: vi.fn(),
  deleteSolicitacaoMock: vi.fn(),
}));

vi.mock('../../../api/solicitacoes', () => ({
  deleteSolicitacao: deleteSolicitacaoMock,
}));

// A lista passou a ler /me/events/ (14/12/2026): as linhas destes testes chegam por lá, como quem criou.
vi.mock('../../../api/me', async () => {
  const { comoMeusEventos } = await import('../../../test/meuEvento');
  return { getMyEvents: async (filtros: unknown) => comoMeusEventos(await listSolicitacoesMock(filtros)) };
});

vi.mock('../../../components/MeetLink', () => ({
  MeetLink: ({ href }: { href: string | null }) => (href ? <a href={href}>Entrar na reunião</a> : null),
}));

import { definirLarguraTela } from '../../../test/larguraTela';
import MySolicitacoesPage from '../MySolicitacoesPage';
import { ComAcesso } from '../../../test/comAcesso';
import type { Solicitacao } from '../../../types';

function renderPage(endereco = '/solicitacoes/meus-eventos') {
  return render(
    <MemoryRouter initialEntries={[endereco]}>
      <Link to="/solicitacoes/meus-eventos">menu</Link>
      <ComAcesso policies={['create_solicitation']}>
        <MySolicitacoesPage />
      </ComAcesso>
    </MemoryRouter>
  );
}

function makeSolic(overrides: Partial<Solicitacao> = {}): Solicitacao {
  return {
    id: 1,
    usuario: 1,
    municipio: 5,
    municipio_nome: 'Juazeiro do Norte',
    projeto: 10,
    projeto_nome: 'Vidas',
    tipo_evento: 2,
    tipo_evento_nome: 'Formação',
    tipo: null,
    encontro: null,
    segmento: null,
    coordenador_acompanha: false,
    coordenador: null,
    coordenador_nome: null,
    inicio: '2026-05-10T13:00:00Z',
    fim: '2026-05-10T17:00:00Z',
    status: 'pendente',
    observacoes: null,
    local: null,
    is_online: false,
    external_event_id: null,
    created_at: '2026-05-01T12:00:00Z',
    updated_at: '2026-05-01T12:00:00Z',
    participations: [],
    fluxo: 'NAO_SUPER',
    gcal_status: 'NONE',
    gcal_last_sync_at: null,
    gcal_last_error: null,
    meet_link: null,
    ...overrides,
  };
}

function pagina(itens: Solicitacao[], count = itens.length) {
  return { count, next: null, previous: null, results: itens };
}

describe('MySolicitacoesPage — item 36', { timeout: 20000 }, () => {
  beforeEach(() => {
    listSolicitacoesMock.mockReset();
    deleteSolicitacaoMock.mockReset();
  });

  test('o endereço pede uma página que não existe: vai direto à primeira', async () => {
    listSolicitacoesMock.mockImplementation(async ({ page }: { page: number }) => {
      if (page > 1) throw Object.assign(new Error('Página inválida.'), { status: 404 });
      return pagina([makeSolic({ municipio_nome: 'Crato' })]);
    });
    renderPage('/solicitacoes/meus-eventos?pagina=500');

    expect(await screen.findByText(/Crato/)).toBeInTheDocument();
    expect(listSolicitacoesMock).toHaveBeenCalledTimes(2);
  });

  test('"Meus Eventos" no menu, com a lista filtrada, tira o filtro da lista também', async () => {
    listSolicitacoesMock.mockResolvedValue(pagina([makeSolic({ municipio_nome: 'Crato' })]));
    renderPage('/solicitacoes/meus-eventos?status=reprovado');
    await screen.findByText(/Crato/);
    expect(listSolicitacoesMock).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'reprovado' }));

    fireEvent.click(screen.getByRole('link', { name: 'menu' }));

    await waitFor(() =>
      expect(listSolicitacoesMock).toHaveBeenLastCalledWith(expect.not.objectContaining({ status: 'reprovado' })),
    );
  });

  test('pagina no servidor: a página 2 é pedida ao backend', async () => {
    listSolicitacoesMock.mockResolvedValue(pagina([makeSolic()], 150));
    renderPage();
    await waitFor(() =>
      expect(listSolicitacoesMock).toHaveBeenCalledWith({ page: 1, page_size: 20 })
    );
    fireEvent.click(await screen.findByTitle('2'));
    await waitFor(() =>
      expect(listSolicitacoesMock).toHaveBeenLastCalledWith({ page: 2, page_size: 20 })
    );
  });

  test('falha ao carregar mostra o motivo e "Tentar de novo", sem as linhas antigas', async () => {
    listSolicitacoesMock
      .mockResolvedValueOnce(pagina([makeSolic({ municipio_nome: 'Crato' })]))
      .mockRejectedValueOnce(new Error('Servidor indisponível.'))
      .mockResolvedValueOnce(pagina([makeSolic({ municipio_nome: 'Sobral' })]));
    renderPage();
    expect(await screen.findByText('Crato')).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Filtrar por status' }));
    fireEvent.click(await screen.findByTitle('Reprovadas'));
    expect(await screen.findByText('Não foi possível carregar a lista.')).toBeInTheDocument();
    expect(screen.getByText('Servidor indisponível.')).toBeInTheDocument();
    expect(screen.queryByText('Crato')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('Sobral')).toBeInTheDocument();
  });

  test('busca: espera parar de digitar e a resposta antiga não toma o lugar da nova', async () => {
    let soltarInicial: (v: unknown) => void = () => {};
    listSolicitacoesMock
      .mockImplementationOnce(() => new Promise((resolve) => { soltarInicial = resolve; }))
      .mockResolvedValue(pagina([makeSolic({ municipio_nome: 'Crato' })]));
    renderPage();
    const busca = screen.getByRole('searchbox', { name: 'Buscar solicitações' });
    fireEvent.change(busca, { target: { value: 'Cr' } });
    fireEvent.change(busca, { target: { value: 'Crato' } });
    expect(await screen.findByText('Crato')).toBeInTheDocument();
    expect(listSolicitacoesMock).not.toHaveBeenCalledWith(expect.objectContaining({ q: 'Cr' }));
    expect(listSolicitacoesMock).toHaveBeenLastCalledWith({ q: 'Crato', page: 1, page_size: 20 });

    // A carga inicial (sem busca) chega depois: não pode substituir o resultado da busca.
    await act(async () => soltarInicial(pagina([makeSolic({ municipio_nome: 'Fortaleza' })])));
    expect(screen.queryByText('Fortaleza')).not.toBeInTheDocument();
    expect(screen.getByText('Crato')).toBeInTheDocument();
  });

  // Revisão de 03/11 (sem compra): o NAO_SUPER também passa por decisão, e a decidida não se exclui.
  // Quem sabe é o servidor (`pode_excluir`); a tela não deduz pelo fluxo.
  test.each([
    ['aprovado', 'Já houve decisão sobre esta solicitação e ela não pode ser excluída. Para tirá-la, fale com a administração do sistema.'],
    ['reprovado', 'Já houve decisão sobre esta solicitação e ela não pode ser excluída. Para tirá-la, fale com a administração do sistema.'],
    ['pendente', 'Já houve decisão sobre esta solicitação e ela não pode ser excluída. Para tirá-la, peça a reprovação a quem aprova.'],
  ] as const)('NAO_SUPER %s com pode_excluir=false e sem motivo do servidor: o texto genérico', async (status, motivo) => {
    const informar = vi
      .spyOn(Modal, 'info')
      .mockImplementation(() => ({ destroy: vi.fn(), update: vi.fn(), then: vi.fn() }) as never);
    listSolicitacoesMock.mockResolvedValue(
      pagina([makeSolic({ id: 7, municipio_nome: 'Crato', status, pode_excluir: false })]),
    );
    renderPage();
    await screen.findByText('Crato');
    expect(screen.queryByRole('button', { name: 'Excluir: 10/05/2026 · Crato' })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: /^Por que não dá para/ }));
    expect(String(informar.mock.calls[0]![0].content)).toContain(motivo);
    informar.mockRestore();
  });

  test('com o motivo do servidor (ex.: sincronização com o Google), a tela mostra esse motivo', async () => {
    const informar = vi
      .spyOn(Modal, 'info')
      .mockImplementation(() => ({ destroy: vi.fn(), update: vi.fn(), then: vi.fn() }) as never);
    const motivo = 'Não é possível excluir enquanto a sincronização com o Google Calendar está em andamento. Aguarde a conclusão.';
    listSolicitacoesMock.mockResolvedValue(
      pagina([makeSolic({ id: 7, municipio_nome: 'Crato', status: 'aprovado', pode_excluir: false, motivo_de_nao_excluir: motivo })]),
    );
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /^Por que não dá para/ }));
    const conteudo = String(informar.mock.calls[0]![0].content);
    expect(conteudo).toContain(motivo);
    expect(conteudo).not.toContain('Já houve decisão');
    informar.mockRestore();
  });

  test('Excluir cita a solicitação e começa no Cancelar', async () => {
    const confirmar = vi
      .spyOn(Modal, 'confirm')
      .mockImplementation(() => ({ destroy: vi.fn(), update: vi.fn(), then: vi.fn() }) as never);
    listSolicitacoesMock.mockResolvedValue(pagina([makeSolic({ id: 7, municipio_nome: 'Crato', projeto_nome: 'Vidas' })]));
    deleteSolicitacaoMock.mockResolvedValue(undefined);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Excluir: 10/05/2026 · Crato' }));
    expect(confirmar).toHaveBeenCalledTimes(1);
    const opcoes = confirmar.mock.calls[0]![0];
    expect(opcoes).toMatchObject({ autoFocusButton: 'cancel', okText: 'Sim, excluir', cancelText: 'Cancelar' });
    expect(String(opcoes.content)).toContain('10/05/2026 10:00 · Crato · Vidas');
    await act(async () => {
      await opcoes.onOk?.();
    });
    expect(deleteSolicitacaoMock).toHaveBeenCalledWith(7);
    confirmar.mockRestore();
  });

  // P5 (decisão do dono, 24/11/2026): a exclusão que conclui com aviso (evento cancelado na agenda que o Google não
  // achou) mostra o aviso do servidor no lugar da mensagem de sucesso.
  test('Excluir com aviso do servidor mostra o aviso, não o sucesso', async () => {
    const confirmar = vi
      .spyOn(Modal, 'confirm')
      .mockImplementation(() => ({ destroy: vi.fn(), update: vi.fn(), then: vi.fn() }) as never);
    const sucesso = vi.spyOn(message, 'success').mockImplementation(vi.fn());
    const alerta = vi.spyOn(message, 'warning').mockImplementation(vi.fn());
    const aviso = 'Evento excluído do sistema, mas ele não foi achado no Google Agenda.';
    listSolicitacoesMock.mockResolvedValue(pagina([makeSolic({ id: 7, municipio_nome: 'Crato' })]));
    deleteSolicitacaoMock.mockResolvedValue(aviso);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Excluir: 10/05/2026 · Crato' }));
    await act(async () => {
      await confirmar.mock.calls[0]![0].onOk?.();
    });
    expect(alerta).toHaveBeenCalledWith(aviso);
    expect(sucesso).not.toHaveBeenCalled();
    confirmar.mockRestore();
    sucesso.mockRestore();
    alerta.mockRestore();
  });

  test('depois de excluir, o foco fica na lista mesmo com a recarga ainda em andamento', async () => {
    const confirmar = vi
      .spyOn(Modal, 'confirm')
      .mockImplementation(() => ({ destroy: vi.fn(), update: vi.fn(), then: vi.fn() }) as never);
    listSolicitacoesMock
      .mockResolvedValueOnce(pagina([makeSolic({ id: 7, municipio_nome: 'Crato' })]))
      .mockImplementation(() => new Promise(() => {})); // rede lenta: a recarga não chega
    deleteSolicitacaoMock.mockResolvedValue(undefined);
    renderPage();
    const excluir = await screen.findByRole('button', { name: 'Excluir: 10/05/2026 · Crato' });
    const lista = screen.getByRole('region', { name: 'Lista de eventos' });

    // Cancelar: o rc-dialog devolve o foco ao Excluir (focusTriggerAfterClose) e ele fica lá.
    excluir.focus();
    fireEvent.click(excluir);
    act(() => confirmar.mock.calls[0]![0].afterClose?.());
    expect(document.activeElement).toBe(excluir);

    // Sim, excluir: ao fim da animação de saída o rc-dialog devolve o foco ao Excluir da linha que
    // vai sair e só então chama afterClose; o foco tem de terminar na lista.
    fireEvent.click(excluir);
    const opcoes = confirmar.mock.calls[1]![0];
    await act(async () => {
      await opcoes.onOk?.();
    });
    expect(deleteSolicitacaoMock).toHaveBeenCalledWith(7);
    excluir.focus();
    act(() => opcoes.afterClose?.());
    expect(document.activeElement).toBe(lista);
    confirmar.mockRestore();
  });

  // 11/12/2026: o evento no Google se edita; o motivo fala só da exclusão.
  test('evento já no Google Agenda: com Editar, sem Excluir, e o motivo diz a quem pedir para excluir', async () => {
    const informar = vi
      .spyOn(Modal, 'info')
      .mockImplementation(() => ({ destroy: vi.fn(), update: vi.fn(), then: vi.fn() }) as never);
    listSolicitacoesMock.mockResolvedValue(
      pagina([
        makeSolic({
          id: 8,
          municipio_nome: 'Crato',
          status: 'aprovado',
          gcal_status: 'PUBLISHED',
          external_event_id: 'asv28',
          inicio: '2099-05-10T13:00:00Z',
          fim: '2099-05-10T17:00:00Z',
        }),
      ])
    );
    renderPage();
    expect(await screen.findByText('Na agenda')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Editar: 10/05/2099 · Crato' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Excluir:/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Por que não dá para excluir: 10/05/2099 · Crato' }));
    expect(informar).toHaveBeenCalledTimes(1);
    const texto = String(informar.mock.calls[0]![0].content);
    expect(texto).toContain('já está no Google Agenda');
    expect(texto).not.toContain('editar');
    // Desde 14/12 o Apoio só publica no Fluir e na Gestão Escolar; a linha não traz o setor, o texto vale para todos.
    // Excluir dos dois lados: o Controle e o DAT (Pré-agenda) ou o Apoio que publica.
    expect(texto).toContain(
      'Para excluir, peça ao Controle ou ao DAT (no Fluir e na Gestão Escolar, também ao Apoio de Coordenação) que exclua o evento (ele sai do Google e do sistema).'
    );
    expect(texto).not.toContain('da sua gerência');
    // A tela não sabe se a solicitação já passou por uma aprovação (AuditLog APPROVE ou
    // `aprovada_como_super`), e o servidor recusa excluir essa, aqui e na tela do Apoio
    // (`motivo_que_impede_excluir`): o motivo não promete a exclusão e dá a saída se lá não der.
    expect(texto).not.toMatch(/consegue editar e excluir/);
    expect(texto).toContain('Se não der, fale com a administração do sistema.');
    // Ao lado da etiqueta "Aprovado", falar de "solicitação que já passou por uma aprovação" faz a
    // pessoa concluir que excluir é impossível e que o conselho do Apoio não vale.
    expect(texto).not.toMatch(/passou por uma aprovação/);
    // "Cancelar a publicação" não é o nome de nenhuma ação.
    expect(texto).not.toMatch(/cancele a publicação/);
    informar.mockRestore();
  });

  test('evento passado já no Google Agenda: não manda pedir ao Apoio o que a tela dela não faz', async () => {
    const informar = vi
      .spyOn(Modal, 'info')
      .mockImplementation(() => ({ destroy: vi.fn(), update: vi.fn(), then: vi.fn() }) as never);
    listSolicitacoesMock.mockResolvedValue(
      pagina([
        makeSolic({ id: 8, municipio_nome: 'Crato', status: 'aprovado', gcal_status: 'PUBLISHED', external_event_id: 'asv28' }),
      ])
    );
    renderPage();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Por que não dá para editar nem excluir: 10/05/2026 · Crato' })
    );
    const texto = String(informar.mock.calls[0]![0].content);
    // Publicar na agenda só lista evento de hoje em diante.
    expect(texto).toContain('não dá para editá-lo nem excluí-lo aqui');
    expect(texto).toContain('fale com a administração do sistema');
    expect(texto).not.toMatch(/quem publica|ao DAT/);
    informar.mockRestore();
  });

  test('evento no Google Agenda pela planilha: sem Editar/Excluir, com o motivo próprio', async () => {
    const informar = vi
      .spyOn(Modal, 'info')
      .mockImplementation(() => ({ destroy: vi.fn(), update: vi.fn(), then: vi.fn() }) as never);
    listSolicitacoesMock.mockResolvedValue(
      pagina([
        makeSolic({
          id: 10,
          municipio_nome: 'Crato',
          status: 'aprovado',
          gcal_status: 'NONE',
          publicado_fora_do_sistema: true,
        }),
      ])
    );
    renderPage();
    expect(await screen.findByText('Na agenda')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Editar:/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Excluir:/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Por que não dá para editar nem excluir: 10/05/2026 · Crato' }));
    const texto = String(informar.mock.calls[0]![0].content);
    expect(texto).toContain('já está no Google Agenda pela planilha');
    expect(texto).toContain('Para mudar, peça a quem publica (Controle ou DAT; no Fluir e na Gestão Escolar, também o Apoio de Coordenação).');
    // A publicação não foi feita pelo sistema: não há o que cancelar aqui.
    expect(texto).not.toMatch(/cancele a publicação/);
    informar.mockRestore();
  });

  test('SUPER aprovada no Google Agenda: o motivo não promete excluir depois de cancelar', async () => {
    const informar = vi
      .spyOn(Modal, 'info')
      .mockImplementation(() => ({ destroy: vi.fn(), update: vi.fn(), then: vi.fn() }) as never);
    listSolicitacoesMock.mockResolvedValue(
      pagina([
        makeSolic({ id: 9, municipio_nome: 'Crato', fluxo: 'SUPER', status: 'aprovado', gcal_status: 'PUBLISHED' }),
      ])
    );
    renderPage();
    expect(await screen.findByText('Na agenda')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Por que não dá para editar nem excluir: 10/05/2026 · Crato' }));
    const texto = String(informar.mock.calls[0]![0].content);
    expect(texto).not.toMatch(/excluir aqui/);
    expect(texto).toContain('Solicitações do fluxo Superintendência só podem ser excluídas enquanto estão pendentes.');
    // A saída real, a mesma que o backend dá ao recusar a exclusão (perform_destroy).
    expect(texto).toContain('fale com a administração do sistema');
    informar.mockRestore();
  });

  test('SUPER aprovada, futura e com id no Google: edita, e o motivo é só o da exclusão da SUPER', async () => {
    const informar = vi
      .spyOn(Modal, 'info')
      .mockImplementation(() => ({ destroy: vi.fn(), update: vi.fn(), then: vi.fn() }) as never);
    listSolicitacoesMock.mockResolvedValue(
      pagina([
        makeSolic({
          id: 9,
          municipio_nome: 'Crato',
          fluxo: 'SUPER',
          status: 'aprovado',
          gcal_status: 'PUBLISHED',
          external_event_id: 'asv29',
          inicio: '2099-05-10T13:00:00Z',
          fim: '2099-05-10T17:00:00Z',
        }),
      ])
    );
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Por que não dá para excluir: 10/05/2099 · Crato' }));
    expect(screen.getByRole('button', { name: 'Editar: 10/05/2099 · Crato' })).toBeInTheDocument();
    expect(String(informar.mock.calls[0]![0].content)).toBe(
      'Solicitações do fluxo Superintendência só podem ser excluídas enquanto estão pendentes. Para tirar o evento, fale com a administração do sistema.'
    );
    informar.mockRestore();
  });

  test('publicado sem o id do Google, para quem não pode tirar de lá: edita, e para excluir é a administração', async () => {
    const informar = vi
      .spyOn(Modal, 'info')
      .mockImplementation(() => ({ destroy: vi.fn(), update: vi.fn(), then: vi.fn() }) as never);
    listSolicitacoesMock.mockResolvedValue(
      pagina([
        makeSolic({
          id: 9,
          municipio_nome: 'Crato',
          status: 'aprovado',
          gcal_status: 'PUBLISHED',
          inicio: '2099-05-10T13:00:00Z',
          fim: '2099-05-10T17:00:00Z',
        }),
      ])
    );
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Por que não dá para excluir: 10/05/2099 · Crato' }));
    expect(screen.getByRole('button', { name: 'Editar: 10/05/2099 · Crato' })).toBeInTheDocument();
    expect(String(informar.mock.calls[0]![0].content)).toBe(
      'Este evento já está no Google Agenda. Para excluir, fale com a administração do sistema.'
    );
    informar.mockRestore();
  });

  test('no celular, as ações vão para "Mais ações" e o município fica junto da data', async () => {
    listSolicitacoesMock.mockResolvedValue(pagina([makeSolic({ municipio_nome: 'Crato' })]));
    renderPage();
    await screen.findByText('Crato');
    act(() => definirLarguraTela(360));
    expect(screen.getByRole('button', { name: 'Mais ações: 10/05/2026 · Crato' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Município' })).not.toBeInTheDocument();
    expect(screen.getByText('Crato')).toBeInTheDocument();
  });
});

// Excluir um evento no Google tira dos dois lados (opção A do dono: sem poder novo). Quem vê Excluir
// num evento no Google é quem já pode excluir E já pode tirar do Google (`pode_tirar_do_google`).
describe('MySolicitacoesPage — Excluir sai do sistema e do Google', { timeout: 20000 }, () => {
  beforeEach(() => {
    listSolicitacoesMock.mockReset();
    deleteSolicitacaoMock.mockReset();
  });

  test.each([
    {
      caso: 'publicado, com Meet',
      row: { gcal_status: 'PUBLISHED' as const, external_event_id: 'evt-1', meet_link: 'https://meet.google.com/abc-defg-hij' },
      texto: 'Ele sai do sistema e do Google Agenda, junto com o link do Meet. Não dá para desfazer.',
    },
    {
      caso: 'publicado, presencial (sem Meet)',
      row: { gcal_status: 'PUBLISHED' as const, external_event_id: 'evt-1', meet_link: null },
      texto: 'Ele sai do sistema e do Google Agenda. Não dá para desfazer.',
    },
    {
      caso: 'erro com o evento ainda no Google',
      row: { gcal_status: 'ERROR' as const, external_event_id: 'evt-1' },
      texto: 'Ele sai do sistema e do Google Agenda, se estiver lá. Não dá para desfazer.',
    },
    {
      // A publicação que falhou pode ter criado o evento no Google sem gravar o id.
      caso: 'erro sem id',
      row: { gcal_status: 'ERROR' as const, external_event_id: null },
      texto: 'Ele sai do sistema e do Google Agenda, se estiver lá. Não dá para desfazer.',
    },
  ])('$caso, para quem pode tirar do Google: Excluir aparece e avisa que sai do Google também', async ({ row, texto }) => {
    const confirmar = vi
      .spyOn(Modal, 'confirm')
      .mockImplementation(() => ({ destroy: vi.fn(), update: vi.fn(), then: vi.fn() }) as never);
    listSolicitacoesMock.mockResolvedValue(
      pagina([
        makeSolic({ id: 7, municipio_nome: 'Crato', projeto_nome: 'Vidas', status: 'aprovado', pode_tirar_do_google: true, ...row }),
      ])
    );
    deleteSolicitacaoMock.mockResolvedValue(undefined);
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Excluir: 10/05/2026 · Crato' }));
    const opcoes = confirmar.mock.calls[0]![0];
    expect(opcoes.title).toBe('Excluir evento?');
    expect(String(opcoes.content)).toBe(`10/05/2026 10:00 · Crato · Vidas. ${texto}`);
    expect(opcoes).toMatchObject({ autoFocusButton: 'cancel', okText: 'Sim, excluir', cancelText: 'Cancelar' });
    await act(async () => {
      await opcoes.onOk?.();
    });
    expect(deleteSolicitacaoMock).toHaveBeenCalledWith(7);
    confirmar.mockRestore();
  });

  test('publicado que já passou, para quem pode tirar do Google: não edita nem manda para Publicar na agenda', async () => {
    listSolicitacoesMock.mockResolvedValue(
      pagina([
        makeSolic({
          id: 9,
          municipio_nome: 'Crato',
          status: 'aprovado',
          gcal_status: 'PUBLISHED',
          external_event_id: 'asv29',
          pode_tirar_do_google: true,
        }),
      ])
    );
    renderPage();
    const botao = await screen.findByRole('button', { name: /^Por que não dá para editar: .* · Crato$/ });
    const informar = vi
      .spyOn(Modal, 'info')
      .mockImplementation(() => ({ destroy: vi.fn(), update: vi.fn(), then: vi.fn() }) as never);
    fireEvent.click(botao);
    const texto = String(informar.mock.calls[0]![0].content);
    // A tela Publicar na agenda não lista evento passado nem oferece tirar do Google sem o id.
    expect(texto).not.toContain('Publicar na agenda');
    expect(texto).toContain('administração do sistema');
    informar.mockRestore();
  });

  test.each([
    ['com o id', 'asv28'],
    ['sem o id', null],
  ])('publicado futuro %s, para quem pode tirar do Google: Editar e Excluir, sem motivo nenhum', async (_caso, external_event_id) => {
    listSolicitacoesMock.mockResolvedValue(
      pagina([
        makeSolic({
          id: 8,
          municipio_nome: 'Crato',
          status: 'aprovado',
          gcal_status: 'PUBLISHED',
          external_event_id,
          inicio: '2099-05-10T13:00:00Z',
          fim: '2099-05-10T17:00:00Z',
          pode_tirar_do_google: true,
        }),
      ])
    );
    renderPage();
    expect(await screen.findByRole('button', { name: 'Editar: 10/05/2099 · Crato' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Excluir: 10/05/2099 · Crato' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Por que não dá para/ })).not.toBeInTheDocument();
  });

  // A saída indicada tem de existir. Com id, aprovado: "Tirar só do Google" (Publicar na agenda, de hoje em diante,
  // da gerência da Apoio) e "Remover do Google Agenda" (Pré-agenda, do Controle e do DAT, em ERROR também e no evento
  // que já terminou, desde a revisão da rodada 5). Sem id, nenhuma tela tira o evento do Google. Depois de tirado, o
  // servidor ainda recusa excluir o que teve decisão: a exclusão não se promete.
  test.each([
    {
      caso: 'com id, evento futuro',
      external_event_id: 'evt-1',
      fim: '2099-05-10T17:00:00Z',
      saida:
        'Para excluir, peça a quem publica (Controle ou DAT; no Fluir e na Gestão Escolar, também o Apoio de Coordenação) que tire o evento só do Google; depois disso, exclua aqui. Se não der, fale com a administração do sistema.',
      controle: true,
      editavel: true,
    },
    {
      caso: 'com id, evento que já terminou',
      external_event_id: 'evt-1',
      fim: '2026-05-10T17:00:00Z',
      saida:
        'Para excluir, peça ao Controle ou ao DAT, na Pré-agenda, que remova o evento do Google Agenda; depois disso, exclua aqui. Se não der, fale com a administração do sistema.',
      controle: true,
      editavel: false,
    },
    {
      caso: 'sem id',
      external_event_id: null,
      fim: '2099-05-10T17:00:00Z',
      saida: 'Para excluir, fale com a administração do sistema.',
      controle: false,
      editavel: true,
    },
  ])('erro $caso, para quem não pode tirar do Google: sem Excluir, e o motivo dá uma saída que existe', async ({ external_event_id, fim, saida, controle, editavel }) => {
    listSolicitacoesMock.mockResolvedValue(
      pagina([
        makeSolic({
          id: 8,
          municipio_nome: 'Crato',
          status: 'aprovado',
          gcal_status: 'ERROR',
          external_event_id,
          fim,
          pode_tirar_do_google: false,
        }),
      ])
    );
    renderPage();
    expect(await screen.findByText('Crato')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Excluir:/ })).not.toBeInTheDocument();
    // Em ERROR a edição continua aberta, e o motivo explica só a exclusão. O que já terminou e tem o id está
    // no Google: não se edita mais (11/12/2026).
    expect(screen.queryByRole('button', { name: 'Editar: 10/05/2026 · Crato' }) !== null).toBe(editavel);
    const informar = vi
      .spyOn(Modal, 'info')
      .mockImplementation(() => ({ destroy: vi.fn(), update: vi.fn(), then: vi.fn() }) as never);
    const titulo = editavel ? 'Por que não dá para excluir' : 'Por que não dá para editar nem excluir';
    fireEvent.click(screen.getByRole('button', { name: `${titulo}: 10/05/2026 · Crato` }));
    const texto = String(informar.mock.calls[0]![0].content);
    expect(texto).toContain('Este evento pode estar no Google Agenda, e excluir aqui também o tiraria de lá.');
    expect(texto).toContain(saida);
    // Sem id, a Pré-agenda também não tem o Remover: o Controle não entra no texto.
    if (!controle) expect(texto).not.toContain('Controle');
    if (editavel) expect(texto).not.toContain('editar');
    else expect(texto).toContain('Este evento está no Google Agenda e já terminou: não dá mais para editar.');
    informar.mockRestore();
  });

  // Publicar na agenda só lista 'aprovado': a ERROR editada (volta a pendente, PA-04) ou reprovada não
  // aparece lá, então o Apoio não tem onde tirá-la do Google.
  test.each([
    { caso: 'pendente', fluxo: 'NAO_SUPER' as const, status: 'pendente' as const },
    { caso: 'reprovada', fluxo: 'NAO_SUPER' as const, status: 'reprovado' as const },
    { caso: 'SUPER que voltou a pendente', fluxo: 'SUPER' as const, status: 'pendente' as const },
  ])('erro com id, $caso, para quem não pode tirar do Google: não manda pedir ao Apoio', async ({ fluxo, status }) => {
    listSolicitacoesMock.mockResolvedValue(
      pagina([
        makeSolic({
          id: 8,
          municipio_nome: 'Crato',
          fluxo,
          status,
          gcal_status: 'ERROR',
          external_event_id: 'evt-1',
          fim: '2099-05-10T17:00:00Z',
          pode_tirar_do_google: false,
        }),
      ])
    );
    renderPage();
    expect(await screen.findByText('Crato')).toBeInTheDocument();
    const informar = vi
      .spyOn(Modal, 'info')
      .mockImplementation(() => ({ destroy: vi.fn(), update: vi.fn(), then: vi.fn() }) as never);
    fireEvent.click(screen.getByRole('button', { name: /^Por que não dá para .*: 10\/05\/2026 · Crato$/ }));
    const texto = String(informar.mock.calls[0]![0].content);
    expect(texto).not.toMatch(/quem publica|ao DAT/);
    expect(texto).toContain('Para excluir, fale com a administração do sistema.');
    informar.mockRestore();
  });

  test('SUPER aprovada em erro com id, para quem não pode tirar do Google: o motivo não se contradiz', async () => {
    listSolicitacoesMock.mockResolvedValue(
      pagina([
        makeSolic({
          id: 8,
          municipio_nome: 'Crato',
          fluxo: 'SUPER',
          status: 'aprovado',
          gcal_status: 'ERROR',
          external_event_id: 'evt-1',
          fim: '2099-05-10T17:00:00Z',
          pode_tirar_do_google: false,
        }),
      ])
    );
    renderPage();
    expect(await screen.findByText('Crato')).toBeInTheDocument();
    const informar = vi
      .spyOn(Modal, 'info')
      .mockImplementation(() => ({ destroy: vi.fn(), update: vi.fn(), then: vi.fn() }) as never);
    fireEvent.click(screen.getByRole('button', { name: /^Por que não dá para .*: 10\/05\/2026 · Crato$/ }));
    const texto = String(informar.mock.calls[0]![0].content);
    // Tirar do Google não devolve a exclusão a uma SUPER fora de pendente: nada de "excluir aqui".
    expect(texto).not.toMatch(/excluir aqui/);
    expect(texto).toContain('Solicitações do fluxo Superintendência só podem ser excluídas enquanto estão pendentes.');
    expect(texto).toContain('fale com a administração do sistema');
    informar.mockRestore();
  });

  test('na planilha (não adotado): sem Excluir mesmo para quem pode tirar do Google', async () => {
    listSolicitacoesMock.mockResolvedValue(
      pagina([
        makeSolic({
          id: 10,
          municipio_nome: 'Crato',
          status: 'aprovado',
          gcal_status: 'NONE',
          publicado_fora_do_sistema: true,
          pode_tirar_do_google: true,
        }),
      ])
    );
    renderPage();
    expect(await screen.findByText('Na agenda')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Excluir:/ })).not.toBeInTheDocument();
  });

  test('fora do Google, a confirmação continua a de sempre', async () => {
    const confirmar = vi
      .spyOn(Modal, 'confirm')
      .mockImplementation(() => ({ destroy: vi.fn(), update: vi.fn(), then: vi.fn() }) as never);
    listSolicitacoesMock.mockResolvedValue(
      pagina([makeSolic({ id: 7, municipio_nome: 'Crato', projeto_nome: 'Vidas', pode_tirar_do_google: true })])
    );
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Excluir: 10/05/2026 · Crato' }));
    const opcoes = confirmar.mock.calls[0]![0];
    expect(opcoes.title).toBe('Excluir solicitação?');
    expect(String(opcoes.content)).toBe('10/05/2026 10:00 · Crato · Vidas. Esta ação não pode ser desfeita.');
    confirmar.mockRestore();
  });
});

// CON-08 B (objeção C1-1): a linha cancelada na agenda diz isso, e não manda pedir que tire do Google.
describe('MySolicitacoesPage — evento cancelado na agenda', { timeout: 20000 }, () => {
  beforeEach(() => {
    listSolicitacoesMock.mockReset();
    deleteSolicitacaoMock.mockReset();
  });

  // A etiqueta segue o estado, como em Publicar na agenda: só diz "Cancelado" quando o Google confirmou. O servidor
  // manda `exclui_marcando_cancelado: true` na linha marcada com a chave ligada, e também com ela desligada quando o
  // Cancelar terminou (inclusive a linha em ERROR, triagem dos baixos).
  test.each([
    ['PUBLISHED', 'Cancelado na agenda'],
    ['ERROR', 'Erro ao cancelar'],
  ] as const)(
    '%s: etiqueta "%s", sem Editar, e o motivo novo',
    async (gcal_status, etiqueta) => {
      const informar = vi
        .spyOn(Modal, 'info')
        .mockImplementation(() => ({ destroy: vi.fn(), update: vi.fn(), then: vi.fn() }) as never);
      listSolicitacoesMock.mockResolvedValue(
        pagina([
          makeSolic({
            id: 9,
            municipio_nome: 'Crato',
            status: 'aprovado',
            gcal_status,
            external_event_id: 'asv29',
            tipo_evento_de_formacao: true,
            cancelado_na_agenda: true,
            exclui_marcando_cancelado: true,
            inicio: '2099-05-10T13:00:00Z',
            fim: '2099-05-10T17:00:00Z',
          }),
        ])
      );
      renderPage();
      expect(await screen.findByText(etiqueta)).toBeInTheDocument();
      // Revisão da rodada 6: a coluna Status tem 104 px e a Tag do AntD não quebra linha (nowrap); sem isto a etiqueta
      // fica por baixo dos botões de Ações. O jsdom não mede, então o teste confere o estilo que quebra.
      expect(screen.getByText(etiqueta).closest('.ant-tag')).toHaveStyle({ whiteSpace: 'normal' });
      if (gcal_status === 'ERROR') expect(screen.queryByText('Cancelado na agenda')).not.toBeInTheDocument();
      expect(screen.queryByText('Na agenda')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Editar:/ })).not.toBeInTheDocument();
      // Revisão da rodada 2: o nome exato do botão, e o texto responde também o "nem excluir".
      fireEvent.click(screen.getByRole('button', { name: 'Por que não dá para editar nem excluir: 10/05/2099 · Crato' }));
      const texto = String(informar.mock.calls[0]![0].content);
      expect(texto).toContain('Este evento foi cancelado na agenda: não se edita nem se publica de novo.');
      expect(texto).toContain(
        'Para excluir, peça ao Controle ou ao DAT (no Fluir e na Gestão Escolar, também ao Apoio de Coordenação) que exclua o evento (ele sai do sistema e fica no Google Agenda com (CANCELADO) no título). Se não der, fale com a administração do sistema.'
      );
      expect(texto).not.toContain('tire o evento só do Google');
      expect(texto).not.toContain('tire-o do Google');
      informar.mockRestore();
    }
  );

  test('cancelamento pedido e ainda não confirmado (PENDING): "Cancelando…", não "Cancelado na agenda"', async () => {
    listSolicitacoesMock.mockResolvedValue(
      pagina([
        makeSolic({
          id: 9,
          municipio_nome: 'Crato',
          status: 'aprovado',
          gcal_status: 'PENDING',
          external_event_id: 'asv29',
          tipo_evento_de_formacao: true,
          cancelado_na_agenda: true,
          exclui_marcando_cancelado: true,
          inicio: '2099-05-10T13:00:00Z',
          fim: '2099-05-10T17:00:00Z',
        }),
      ])
    );
    renderPage();
    expect(await screen.findByText('Cancelando…')).toBeInTheDocument();
    expect(screen.queryByText('Cancelado na agenda')).not.toBeInTheDocument();
  });

  // Revisão da rodada 2: Publicar na agenda só lista aprovado de hoje em diante; fora disso, a saída é a administração.
  test('cancelado na agenda, evento que já terminou, sem poder tirar do Google: para excluir, a administração', async () => {
    const informar = vi
      .spyOn(Modal, 'info')
      .mockImplementation(() => ({ destroy: vi.fn(), update: vi.fn(), then: vi.fn() }) as never);
    listSolicitacoesMock.mockResolvedValue(
      pagina([
        makeSolic({
          id: 9,
          municipio_nome: 'Crato',
          status: 'aprovado',
          gcal_status: 'PUBLISHED',
          external_event_id: 'asv29',
          tipo_evento_de_formacao: true,
          cancelado_na_agenda: true,
          exclui_marcando_cancelado: true,
          inicio: '2020-05-10T13:00:00Z',
          fim: '2020-05-10T17:00:00Z',
        }),
      ])
    );
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /^Por que não dá para editar nem excluir: / }));
    const texto = String(informar.mock.calls[0]![0].content);
    expect(texto).toContain('Este evento foi cancelado na agenda: não se edita nem se publica de novo.');
    expect(texto).toContain('Para excluir, fale com a administração do sistema.');
    expect(texto).not.toMatch(/quem publica|ao DAT/);
    informar.mockRestore();
  });

  // Revisão da rodada 1: o Excluir de formação não tira do Google, marca "(CANCELADO) " (decisão P2 do dono).
  test.each([
    {
      gcal_status: 'PUBLISHED' as const,
      botao: 'Por que não dá para excluir: 10/05/2099 · Crato',
      novo: 'que exclua o evento (ele sai do sistema e fica no Google Agenda com (CANCELADO) no título)',
      antigo: '(ele sai do Google e do sistema)',
    },
    {
      gcal_status: 'ERROR' as const,
      botao: 'Por que não dá para excluir: 10/05/2099 · Crato',
      novo: 'Este evento pode estar no Google Agenda, e excluir aqui também o marcaria como cancelado lá, com (CANCELADO) no título.',
      antigo: 'excluir aqui também o tiraria de lá',
    },
  ])('formação $gcal_status não cancelada, sem poder tirar do Google: o motivo diz (CANCELADO)', async ({ gcal_status, botao, novo, antigo }) => {
    const informar = vi
      .spyOn(Modal, 'info')
      .mockImplementation(() => ({ destroy: vi.fn(), update: vi.fn(), then: vi.fn() }) as never);
    listSolicitacoesMock.mockResolvedValue(
      pagina([
        makeSolic({
          id: 9,
          municipio_nome: 'Crato',
          status: 'aprovado',
          gcal_status,
          external_event_id: 'asv29',
          tipo_evento_de_formacao: true,
          exclui_marcando_cancelado: true, // a chave do CON-08 B ligada no servidor
          pode_tirar_do_google: false,
          inicio: '2099-05-10T13:00:00Z',
          fim: '2099-05-10T17:00:00Z',
        }),
      ])
    );
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: botao }));
    const texto = String(informar.mock.calls[0]![0].content);
    expect(texto).toContain(novo);
    expect(texto).not.toContain(antigo);
    informar.mockRestore();
  });

  // Chave do CON-08 B desligada no servidor: o Excluir de formação volta a tirar do Google, e o motivo diz isso.
  test.each([
    {
      gcal_status: 'PUBLISHED' as const,
      botao: 'Por que não dá para excluir: 10/05/2099 · Crato',
      antigo: 'que exclua o evento (ele sai do Google e do sistema)',
    },
    {
      gcal_status: 'ERROR' as const,
      botao: 'Por que não dá para excluir: 10/05/2099 · Crato',
      antigo: 'Este evento pode estar no Google Agenda, e excluir aqui também o tiraria de lá.',
    },
  ])('chave desligada: formação $gcal_status sem poder tirar do Google, o motivo de antes', async ({ gcal_status, botao, antigo }) => {
    const informar = vi
      .spyOn(Modal, 'info')
      .mockImplementation(() => ({ destroy: vi.fn(), update: vi.fn(), then: vi.fn() }) as never);
    listSolicitacoesMock.mockResolvedValue(
      pagina([
        makeSolic({
          id: 9,
          municipio_nome: 'Crato',
          status: 'aprovado',
          gcal_status,
          external_event_id: 'asv29',
          tipo_evento_de_formacao: true,
          exclui_marcando_cancelado: false,
          pode_tirar_do_google: false,
          inicio: '2099-05-10T13:00:00Z',
          fim: '2099-05-10T17:00:00Z',
        }),
      ])
    );
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: botao }));
    const texto = String(informar.mock.calls[0]![0].content);
    expect(texto).toContain(antigo);
    expect(texto).not.toContain('(CANCELADO)');
    informar.mockRestore();
  });

  // Revisão da rodada 1 da chave: o Cancelar falhou antes do Google e a chave desligou. O Excluir tira o
  // evento do Google (o servidor não põe a marca com a chave desligada), e o motivo não promete o (CANCELADO).
  test('chave desligada: linha marcada em erro sem poder tirar do Google, o Excluir tira dos dois lados', async () => {
    const informar = vi
      .spyOn(Modal, 'info')
      .mockImplementation(() => ({ destroy: vi.fn(), update: vi.fn(), then: vi.fn() }) as never);
    listSolicitacoesMock.mockResolvedValue(
      pagina([
        makeSolic({
          id: 9,
          municipio_nome: 'Crato',
          status: 'aprovado',
          gcal_status: 'ERROR',
          external_event_id: 'asv29',
          tipo_evento_de_formacao: true,
          cancelado_na_agenda: true,
          exclui_marcando_cancelado: false,
          pode_tirar_do_google: false,
          inicio: '2099-05-10T13:00:00Z',
          fim: '2099-05-10T17:00:00Z',
        }),
      ])
    );
    renderPage();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Por que não dá para editar nem excluir: 10/05/2099 · Crato' })
    );
    const texto = String(informar.mock.calls[0]![0].content);
    expect(texto).toContain(
      'Para excluir, peça ao Controle ou ao DAT (no Fluir e na Gestão Escolar, também ao Apoio de Coordenação) que exclua o evento (ele sai do sistema e do Google Agenda).'
    );
    expect(texto).not.toContain('(CANCELADO)');
    informar.mockRestore();
  });
});
