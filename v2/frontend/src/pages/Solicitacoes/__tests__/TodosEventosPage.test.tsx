/**
 * Todos os Eventos (22/12/2026): a lista de todos os eventos de todos os setores, para o superusuário e o DAT, com filtro
 * para cada informação da lista, estado no endereço e só leitura (abrir o evento; nada de Excluir, Editar ou Publicar).
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import Modal from 'antd/es/modal';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const { listSolicitacoesMock, lookupProjetosMock, lookupTiposEventoMock, lookupMunicipiosMock, lookupUsuariosMock, getGerenciasMock } =
  vi.hoisted(() => ({
    listSolicitacoesMock: vi.fn(),
    lookupProjetosMock: vi.fn(),
    lookupTiposEventoMock: vi.fn(),
    lookupMunicipiosMock: vi.fn(),
    lookupUsuariosMock: vi.fn(),
    getGerenciasMock: vi.fn(),
  }));

vi.mock('../../../api/solicitacoes', () => ({ listSolicitacoes: listSolicitacoesMock }));
vi.mock('../../../api/lookup', () => ({
  lookupProjetos: lookupProjetosMock,
  lookupTiposEvento: lookupTiposEventoMock,
  lookupMunicipiosWithFilters: lookupMunicipiosMock,
  lookupUsuarios: lookupUsuariosMock,
}));
vi.mock('../../../api/availability', () => ({ getGerencias: getGerenciasMock }));

import { ComAcesso } from '../../../test/comAcesso';
import { enderecoAtual } from '../../../test/comRoteador';
import { definirLarguraTela } from '../../../test/larguraTela';
import type { Participation, Solicitacao } from '../../../types';
import TodosEventosPage from '../TodosEventosPage';

const ENDERECO = '/solicitacoes/todos-eventos';
const BASE = { page: 1, page_size: 20, ordering: '-inicio,id' };

function pessoa(id: number, nome: string): NonNullable<Participation['usuario']> {
  return { id, first_name: nome, last_name: 'Silva', username: 'x', email: 'x@example.invalid' };
}

function participacao(role: Participation['role'], usuario: Participation['usuario']): Participation {
  return { usuario, guest_email: null, guest_nome: null, email: null, role, ch_horas: null, observacao: null };
}

function evento(id: number, municipio: string, extra: Partial<Solicitacao> = {}): Solicitacao {
  return {
    id,
    usuario: 1,
    municipio: 5,
    municipio_nome: municipio,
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
    status: 'aprovado',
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
    ...extra,
  };
}

function mostrar(eventos: Solicitacao[], count = eventos.length): void {
  listSolicitacoesMock.mockResolvedValue({ count, next: null, previous: null, results: eventos });
}

function renderEm(endereco: string = ENDERECO, policies: readonly string[] = ['manage_admin_registries']) {
  const router = createMemoryRouter([{ path: '*', element: <ComAcesso policies={policies}><TodosEventosPage /></ComAcesso> }], {
    initialEntries: [endereco],
  });
  return { ...render(<RouterProvider router={router} />), router };
}

const campo = (nome: string): HTMLElement => screen.getByLabelText(nome, { exact: true });

/** Abre a lista do campo e escolhe a opção pelo texto. */
async function escolher(nome: string, opcao: string): Promise<void> {
  fireEvent.mouseDown(campo(nome));
  fireEvent.click(await screen.findByTitle(opcao));
}

function abrirMaisFiltros(): void {
  const resumo = screen.getByText(/Mais filtros/);
  if (!resumo.closest('details')?.hasAttribute('open')) fireEvent.click(resumo);
}

describe('Todos os Eventos', { timeout: 30000 }, () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    for (const mock of [listSolicitacoesMock, lookupProjetosMock, lookupTiposEventoMock, lookupMunicipiosMock, lookupUsuariosMock, getGerenciasMock]) {
      mock.mockReset();
    }
    mostrar([]);
    lookupProjetosMock.mockResolvedValue([
      { id: 10, label: 'Vidas', kind: 'projeto' },
      { id: 12, label: 'Cataventos', kind: 'projeto' },
    ]);
    lookupTiposEventoMock.mockResolvedValue([
      { id: 2, label: 'Formação', kind: 'tipo_evento' },
      { id: 7, label: 'Reunião', kind: 'tipo_evento' },
    ]);
    getGerenciasMock.mockResolvedValue([
      { id: 3, nome: 'G3', nome_setor: 'Vidas', nome_exibicao: '', rotulo: 'Vidas', ativo: true },
      { id: 4, nome: 'G4', nome_setor: 'Fluir', nome_exibicao: '', rotulo: 'Fluir', ativo: true },
    ]);
    lookupMunicipiosMock.mockImplementation(async (params: { q?: string; municipio_id?: number }) =>
      params.municipio_id === 345
        ? [{ id: 345, label: 'Crato-CE', kind: 'municipio' }]
        : [
            { id: 345, label: 'Crato-CE', kind: 'municipio' },
            { id: 346, label: 'Sobral-CE', kind: 'municipio' },
          ],
    );
    lookupUsuariosMock.mockResolvedValue([
      { id: 21, label: 'Maria Silva', kind: 'usuario' },
      { id: 22, label: 'João Silva', kind: 'usuario' },
    ]);
  });

  test('um título, sem "Nova Solicitação", com os filtros e a lista pedida ao servidor', async () => {
    renderEm();

    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 2, name: 'Todos os Eventos' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Nova Solicitação/ })).not.toBeInTheDocument();
    expect(screen.getByRole('search', { name: 'Filtros dos eventos' })).toBeInTheDocument();
    for (const nome of ['Buscar', 'Evento a partir de', 'Evento até', 'Status', 'Setor', 'Projeto', 'Município', 'Formador']) {
      expect(campo(nome)).toBeInTheDocument();
    }
    abrirMaisFiltros();
    for (const nome of ['UF', 'Tipo de evento', 'Coordenador', 'Fluxo', 'Google Agenda', 'Modalidade']) {
      expect(campo(nome)).toBeInTheDocument();
    }
    expect(await screen.findByText('Nenhum evento encontrado.')).toBeInTheDocument();
    expect(listSolicitacoesMock).toHaveBeenCalledWith(BASE);
  });

  test('mostra as informações do evento e só oferece abrir: nada de Excluir, Editar nem Publicar', async () => {
    definirLarguraTela(1700);
    mostrar([
      evento(1, 'Crato', {
        projeto_nome: 'Vidas / Cataventos',
        coordenador: 22,
        coordenador_nome: 'Ana Coord',
        participations: [
          participacao('FORMADOR', pessoa(21, 'Maria')),
          participacao('COORD_ACOMPANHA', pessoa(23, 'Rita')),
          participacao('CONVIDADO', pessoa(24, 'Convidada')),
        ],
        status: 'pendente',
        local: 'Escola Central',
        is_online: false,
        meet_link: 'https://meet.example.invalid/abc',
        pode_excluir: true,
        pode_publicar: true,
      }),
    ]);
    renderEm();
    const linha = (await screen.findByText('Crato')).closest('tr')!;

    for (const texto of ['10/05/2026', 'Vidas / Cataventos', 'Formação', 'Escola Central', 'Maria Silva', 'Ana Coord, Rita Silva', 'Pendente']) {
      expect(linha).toHaveTextContent(texto);
    }
    expect(linha).not.toHaveTextContent('Convidada');
    expect(within(linha).queryByRole('button', { name: /Excluir|Editar|Publicar/ })).not.toBeInTheDocument();
    expect(within(linha).queryByRole('link', { name: /Publicar/ })).not.toBeInTheDocument();
    expect(within(linha).getByRole('button', { name: /^Abrir: .*Crato$/ })).toBeInTheDocument();
  });

  test('as etiquetas do Google e o evento online seguem a lista de Meus Eventos', async () => {
    definirLarguraTela(1700);
    mostrar([
      evento(1, 'Crato', { gcal_status: 'PUBLISHED', atualizacao_pendente: true }),
      evento(2, 'Sobral', { publicado_fora_do_sistema: true }),
      evento(3, 'Iguatu', { gcal_status: 'PUBLISHED', cancelado_na_agenda: true }),
      evento(4, 'Russas', { is_online: true }),
    ]);
    renderEm();
    await screen.findByText('Crato');

    expect(screen.getByText('Crato').closest('tr')).toHaveTextContent('Na agenda');
    expect(screen.getByText('Crato').closest('tr')).toHaveTextContent('Edição não enviada ao Google');
    expect(screen.getByText('Sobral').closest('tr')).toHaveTextContent('Na agenda');
    expect(screen.getByText('Iguatu').closest('tr')).toHaveTextContent('Cancelado na agenda');
    expect(screen.getByText('Iguatu').closest('tr')).not.toHaveTextContent('Na agenda');
    expect(screen.getByText('Russas').closest('tr')).toHaveTextContent('Online');
  });

  test('o evento sem projeto mostra o setor no lugar do projeto', async () => {
    definirLarguraTela(1700);
    mostrar([evento(1, 'Crato', { projeto: null, projeto_nome: null, gerencia: 3, gerencia_nome: 'Comercial' })]);
    renderEm();

    expect((await screen.findByText('Crato')).closest('tr')).toHaveTextContent('Sem projeto (Comercial)');
  });

  test('reprovada: "Ver motivo" mostra o motivo de quem reprovou, como texto', async () => {
    const informar = vi.spyOn(Modal, 'info').mockImplementation(() => ({ destroy: vi.fn(), update: vi.fn(), then: vi.fn() }) as never);
    mostrar([evento(1, 'Crato', { status: 'reprovado', motivo_reprovacao: 'Fora do prazo <b>x</b>' })]);
    renderEm();

    fireEvent.click(await screen.findByRole('button', { name: /^Ver o motivo da reprovação: .*Crato$/ }));

    expect(informar).toHaveBeenCalledTimes(1);
    const { title, content } = informar.mock.calls[0]![0];
    expect(title).toBe('Motivo da reprovação');
    const { container } = render(<>{content}</>);
    expect(screen.getByText('Fora do prazo <b>x</b>')).toBeInTheDocument();
    expect(container.querySelector('b')).toBeNull();
  });

  test('Abrir leva à tela do evento e diz como voltar para a lista com os filtros', async () => {
    mostrar([evento(7, 'Crato')]);
    const { router } = renderEm(`${ENDERECO}?uf=CE&projeto=12`);

    fireEvent.click(await screen.findByRole('button', { name: /^Abrir: .*Crato$/ }));

    await waitFor(() => expect(enderecoAtual(router)).toBe('/solicitacoes/7/editar'));
    expect(router.state.location.state).toEqual({ voltarPara: `${ENDERECO}?projeto=12&uf=CE` });
  });

  test('cada filtro vai ao servidor e ao endereço, e volta à página 1', async () => {
    mostrar([evento(1, 'Crato')], 60);
    const { router } = renderEm(`${ENDERECO}?pagina=3`);
    await screen.findByText('Crato');
    expect(listSolicitacoesMock).toHaveBeenLastCalledWith({ ...BASE, page: 3 });

    await escolher('Status', 'Aprovados');
    await waitFor(() => expect(listSolicitacoesMock).toHaveBeenLastCalledWith({ ...BASE, status: 'aprovado' }));
    expect(enderecoAtual(router)).toBe(`${ENDERECO}?status=aprovado`);

    await escolher('Setor', 'Fluir');
    await waitFor(() => expect(listSolicitacoesMock).toHaveBeenLastCalledWith({ ...BASE, status: 'aprovado', gerencia_id: '4' }));

    await escolher('Projeto', 'Cataventos');
    await waitFor(() => expect(listSolicitacoesMock).toHaveBeenLastCalledWith({ ...BASE, status: 'aprovado', gerencia_id: '4', projeto: 12 }));

    abrirMaisFiltros();
    await escolher('UF', 'CE');
    await escolher('Tipo de evento', 'Reunião');
    await escolher('Fluxo', 'Sem projeto (do setor)');
    await escolher('Google Agenda', 'Edição pendente de envio');
    await escolher('Modalidade', 'Online');
    await waitFor(() =>
      expect(listSolicitacoesMock).toHaveBeenLastCalledWith({
        ...BASE,
        status: 'aprovado',
        gerencia_id: '4',
        projeto: 12,
        uf: 'CE',
        tipo_evento: 7,
        flow: 'SEM_PROJETO',
        gcal: 'pendente',
        online: 'true',
      }),
    );
    expect(enderecoAtual(router)).toBe(
      `${ENDERECO}?status=aprovado&fluxo=SEM_PROJETO&setor=4&projeto=12&uf=CE&tipo=7&google=pendente&modalidade=online`,
    );
  });

  test('os seletores pedem também o projeto inativo e a pessoa desligada, marcados, para o evento antigo ser achável', async () => {
    lookupProjetosMock.mockResolvedValue([
      { id: 10, label: 'Vidas', kind: 'projeto' },
      { id: 13, label: 'Antigo (inativo)', kind: 'projeto' },
    ]);
    lookupUsuariosMock.mockResolvedValue([
      { id: 21, label: 'Maria Silva', kind: 'usuario' },
      { id: 23, label: 'Bia Desligada (desligado)', kind: 'usuario' },
    ]);
    mostrar([evento(1, 'Crato')]);
    renderEm();
    await screen.findByText('Crato');

    expect(lookupProjetosMock).toHaveBeenCalledWith('', { incluir_inativos: true });
    expect(lookupUsuariosMock).toHaveBeenCalled();
    for (const chamada of lookupUsuariosMock.mock.calls) {
      expect(chamada.slice(1)).toEqual(['', undefined, { incluirInativos: true }]);
    }

    fireEvent.mouseDown(campo('Projeto'));
    fireEvent.click(await screen.findByTitle('Antigo (inativo)'));
    await waitFor(() => expect(listSolicitacoesMock).toHaveBeenLastCalledWith({ ...BASE, projeto: 13 }));

    fireEvent.change(campo('Formador'), { target: { value: 'Bia' } });
    fireEvent.click(await screen.findByTitle('Bia Desligada (desligado)'));
    await waitFor(() => expect(listSolicitacoesMock).toHaveBeenLastCalledWith({ ...BASE, projeto: 13, formador: 23 }));
  });

  test('município, formador e coordenador se buscam pelo nome e vão como id', async () => {
    mostrar([evento(1, 'Crato')]);
    const { router } = renderEm();
    await screen.findByText('Crato');

    fireEvent.change(campo('Município'), { target: { value: 'Crat' } });
    fireEvent.click(await screen.findByTitle('Crato-CE'));
    await waitFor(() => expect(listSolicitacoesMock).toHaveBeenLastCalledWith({ ...BASE, municipio: 345 }));

    fireEvent.change(campo('Formador'), { target: { value: 'Mari' } });
    fireEvent.click(await screen.findByTitle('Maria Silva'));
    await waitFor(() => expect(listSolicitacoesMock).toHaveBeenLastCalledWith({ ...BASE, municipio: 345, formador: 21 }));

    abrirMaisFiltros();
    fireEvent.change(campo('Coordenador'), { target: { value: 'Joã' } });
    fireEvent.click((await screen.findAllByTitle('João Silva')).at(-1)!);
    await waitFor(() =>
      expect(listSolicitacoesMock).toHaveBeenLastCalledWith({ ...BASE, municipio: 345, formador: 21, coordenador: 22 }),
    );
    // só ids no endereço: nenhum nome de pessoa
    expect(enderecoAtual(router)).toBe(`${ENDERECO}?municipio=345&formador=21&coordenador=22`);
  });

  test('apagar o texto de um campo de busca tira o filtro', async () => {
    mostrar([evento(1, 'Crato')]);
    renderEm(`${ENDERECO}?municipio=345`);
    await screen.findByText('Crato');
    await waitFor(() => expect(campo('Município')).toHaveValue('Crato-CE'));

    fireEvent.change(campo('Município'), { target: { value: '' } });

    await waitFor(() => expect(listSolicitacoesMock).toHaveBeenLastCalledWith(BASE));
  });

  test('as datas vão como período do evento', async () => {
    renderEm();
    await screen.findByText('Nenhum evento encontrado.');

    fireEvent.change(campo('Evento a partir de'), { target: { value: '2026-05-01' } });
    fireEvent.change(campo('Evento até'), { target: { value: '2026-05-31' } });

    await waitFor(() =>
      expect(listSolicitacoesMock).toHaveBeenLastCalledWith({ ...BASE, date_from: '2026-05-01', date_to: '2026-05-31' }),
    );
    expect(campo('Evento até')).toHaveAttribute('min', '2026-05-01');
  });

  test('a busca livre espera a pessoa parar de digitar', async () => {
    const { router } = renderEm();
    await screen.findByText('Nenhum evento encontrado.');
    listSolicitacoesMock.mockClear();

    fireEvent.change(campo('Buscar'), { target: { value: 'Crato' } });

    await waitFor(() => expect(listSolicitacoesMock).toHaveBeenLastCalledWith({ ...BASE, q: 'Crato' }));
    expect(listSolicitacoesMock).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(enderecoAtual(router)).toBe(`${ENDERECO}?q=Crato`));
  });

  test('abre como o endereço pede: filtros, rótulos de quem vem só como id e "Mais filtros" aberto', async () => {
    mostrar([
      evento(1, 'Crato', {
        coordenador: 22,
        coordenador_nome: 'Joana Chefe',
        participations: [participacao('FORMADOR', pessoa(21, 'Maria'))],
      }),
    ]);
    renderEm(`${ENDERECO}?status=reprovado&projeto=12&municipio=345&formador=21&coordenador=22&uf=CE&setor=4&tipo=7&ordem=antigos&por_pagina=50`);
    await screen.findByText('Crato');

    expect(listSolicitacoesMock).toHaveBeenCalledWith({
      page: 1,
      page_size: 50,
      ordering: 'inicio,id',
      status: 'reprovado',
      gerencia_id: '4',
      projeto: 12,
      municipio: 345,
      uf: 'CE',
      tipo_evento: 7,
      formador: 21,
      coordenador: 22,
    });
    expect(screen.getByText(/Mais filtros/).closest('details')).toHaveAttribute('open');
    await waitFor(() => expect(campo('Município')).toHaveValue('Crato-CE'));
    // a pessoa que só veio como id leva o nome das linhas que o filtro trouxe
    await waitFor(() => expect(campo('Formador')).toHaveValue('Maria Silva'));
    expect(campo('Coordenador')).toHaveValue('Joana Chefe');
    expect(screen.getByTitle('Cataventos')).toBeInTheDocument();
  });

  test('endereço com valor que o servidor recusaria não vai ao servidor', async () => {
    renderEm(`${ENDERECO}?projeto=abc&municipio=-1&status=nada&uf=ZZ&formador=99999999999999999999`);
    await screen.findByText('Nenhum evento encontrado.');

    expect(listSolicitacoesMock).toHaveBeenCalledWith(BASE);
  });

  test('"Limpar filtros" só aparece com filtro, zera tudo e o endereço', async () => {
    mostrar([evento(1, 'Crato')]);
    const { router } = renderEm();
    await screen.findByText('Crato');
    expect(screen.queryByRole('button', { name: 'Limpar filtros' })).not.toBeInTheDocument();

    await escolher('Status', 'Pendentes');
    fireEvent.click(await screen.findByRole('button', { name: 'Limpar filtros' }));

    await waitFor(() => expect(listSolicitacoesMock).toHaveBeenLastCalledWith(BASE));
    expect(enderecoAtual(router)).toBe(ENDERECO);
    expect(screen.queryByRole('button', { name: 'Limpar filtros' })).not.toBeInTheDocument();
  });

  test('o vazio diz se é o filtro ou se não há evento; o total é anunciado', async () => {
    renderEm(`${ENDERECO}?uf=CE`);
    expect(await screen.findByText('Nenhum evento com estes filtros.')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Nenhum evento encontrado');
  });

  test('o total de eventos encontrados é anunciado para o leitor de tela', async () => {
    mostrar([evento(1, 'Crato')], 123);
    renderEm();

    await screen.findByText('Crato');
    expect(screen.getByRole('status')).toHaveTextContent('123 eventos encontrados');
  });

  test('ordenar pela data inverte a ordem, mantém o desempate por id e vai ao endereço', async () => {
    mostrar([evento(1, 'Crato')]);
    const { router } = renderEm();
    await screen.findByText('Crato');
    const cabecalho = screen.getByRole('columnheader', { name: /Data e horário/ });
    expect(cabecalho).toHaveAttribute('aria-sort', 'descending');

    fireEvent.click(cabecalho);

    await waitFor(() => expect(listSolicitacoesMock).toHaveBeenLastCalledWith({ ...BASE, ordering: 'inicio,id' }));
    expect(enderecoAtual(router)).toBe(`${ENDERECO}?ordem=antigos`);
    expect(screen.getByRole('columnheader', { name: /Data e horário/ })).toHaveAttribute('aria-sort', 'ascending');
  });

  test('a paginação é do servidor e a página vai ao endereço', async () => {
    mostrar([evento(1, 'Crato')], 45);
    const { router } = renderEm();
    await screen.findByText('Crato');

    fireEvent.click(screen.getByTitle('2'));

    await waitFor(() => expect(listSolicitacoesMock).toHaveBeenLastCalledWith({ ...BASE, page: 2 }));
    expect(enderecoAtual(router)).toBe(`${ENDERECO}?pagina=2`);
  });

  test('falha ao carregar: mostra o motivo e "Tentar de novo" carrega', async () => {
    listSolicitacoesMock.mockRejectedValueOnce(new Error('Servidor fora do ar'));
    mostrar([evento(1, 'Crato')]);
    renderEm();

    expect(await screen.findByText('Servidor fora do ar')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('Crato')).toBeInTheDocument();
  });

  test('o 400 do servidor mostra a mensagem dele', async () => {
    const erro = Object.assign(new Error("O filtro 'projeto' deve ser um número inteiro de 1 a 2147483647."), { status: 400 });
    listSolicitacoesMock.mockRejectedValueOnce(erro);
    renderEm();

    expect(await screen.findByText(/O filtro 'projeto' deve ser um número inteiro/)).toBeInTheDocument();
  });

  test('os filtros mudam o que o endereço pede mesmo com a pessoa já numa página adiante', async () => {
    mostrar([evento(1, 'Crato')], 100);
    const { router } = renderEm(`${ENDERECO}?pagina=4`);
    await screen.findByText('Crato');

    await act(async () => {
      await router.navigate(`${ENDERECO}?status=pendente`);
    });

    await waitFor(() => expect(listSolicitacoesMock).toHaveBeenLastCalledWith({ ...BASE, status: 'pendente' }));
    expect(campo('Status')).toBeInTheDocument();
  });
});
