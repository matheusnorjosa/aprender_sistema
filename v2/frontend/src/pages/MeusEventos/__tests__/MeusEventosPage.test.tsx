import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { MemoryRouter } from 'react-router';

const { getMyEventsMock } = vi.hoisted(() => ({
  getMyEventsMock: vi.fn(),
}));

vi.mock('../../../api/me', () => ({
  getMyEvents: getMyEventsMock,
}));

vi.mock('../../../components/MeetLink', () => ({
  MeetLink: ({ href }: { href: string | null }) =>
    href ? <a href={href}>Entrar na reunião</a> : null,
}));

import { definirLarguraTela } from '../../../test/larguraTela';
import MeusEventosPage from '../MeusEventosPage';
import type { MeEvent } from '../../../api/me';
import type { PaginatedResponse } from '../../../types/common';

function renderPage() {
  return render(
    <MemoryRouter>
      <MeusEventosPage />
    </MemoryRouter>
  );
}

function makeEvent(overrides: Partial<MeEvent> = {}): MeEvent {
  return {
    id: 1,
    inicio: '2026-05-10T13:00:00Z',
    fim: '2026-05-10T17:00:00Z',
    municipio_nome: 'Salvador',
    projeto_nome: 'Vidas',
    tipo_evento_nome: 'Formação',
    local: 'Escola Municipal X',
    formadores: ['Ana Vidas', 'Bruno Fluir'],
    // #1945: a coluna passou a ler `participantes` (inclui quem saiu por guest_nome).
    participantes: [
      { role: 'FORMADOR', nome: 'Ana Vidas' },
      { role: 'FORMADOR', nome: 'Bruno Fluir' },
    ],
    coordenador_nome: null,
    is_online: false,
    meet_link: null,
    status: 'aprovado',
    gcal_status: 'NONE',
    cancelado_na_agenda: false,
    publicado_fora_do_sistema: false,
    meu_papel: 'participo',
    acoes: null,
    ...overrides,
  };
}

function makePage(items: MeEvent[]): PaginatedResponse<MeEvent> {
  return { count: items.length, next: null, previous: null, results: items };
}

describe('MeusEventosPage', () => {
  beforeEach(() => {
    getMyEventsMock.mockReset();
  });

  test('renderiza título da página', async () => {
    getMyEventsMock.mockResolvedValueOnce(makePage([]));
    renderPage();
    expect(await screen.findByRole('heading', { name: /meus eventos/i })).toBeInTheDocument();
  });

  // Sem frase sob o título (pedido de Matheus, 18/12/2026).
  test('não mostra frase explicativa sob o título', async () => {
    getMyEventsMock.mockResolvedValueOnce(makePage([]));
    renderPage();
    expect(await screen.findByRole('heading', { name: /meus eventos/i })).toBeInTheDocument();
    expect(screen.queryByText(/os eventos que você criou/i)).not.toBeInTheDocument();
  });

  test('exibe eventos retornados pela API com municipio, projeto e formadores', async () => {
    getMyEventsMock.mockResolvedValueOnce(
      makePage([
        makeEvent({ id: 10, municipio_nome: 'Salvador', projeto_nome: 'Vidas' }),
        makeEvent({ id: 11, municipio_nome: 'Fortaleza', projeto_nome: 'Fluir' }),
      ])
    );
    renderPage();

    expect(await screen.findByText('Salvador')).toBeInTheDocument();
    expect(await screen.findByText('Fortaleza')).toBeInTheDocument();
    expect(await screen.findByText('Vidas')).toBeInTheDocument();
    expect(await screen.findByText('Fluir')).toBeInTheDocument();
    // formadores juntados por vírgula
    expect(await screen.findAllByText('Ana Vidas, Bruno Fluir')).toHaveLength(2);
  });

  // #1945: a coluna Formadores usa `participantes` (não o `formadores` legado) → inclui quem
  // saiu (guest_nome, sem FK) e filtra o papel FORMADOR (coordenadores não entram).
  test('coluna Formadores inclui quem saiu (guest_nome) e ignora não-formadores', async () => {
    getMyEventsMock.mockResolvedValueOnce(
      makePage([
        makeEvent({
          id: 50,
          participantes: [
            { role: 'FORMADOR', nome: 'Carla Ativa' },
            { role: 'FORMADOR', nome: 'Diego Saiu' }, // convidado que saiu, preservado por nome
            { role: 'COORDENADOR', nome: 'Elis Coord' }, // não-formador → fora
          ],
        }),
      ])
    );
    renderPage();

    expect(await screen.findByText('Carla Ativa, Diego Saiu')).toBeInTheDocument();
    expect(screen.queryByText(/Elis Coord/)).not.toBeInTheDocument();
  });

  // Vários coordenadores (03/11/2026): coluna Coordenador(es) = responsável (`coordenador_nome`) +
  // extras (COORD_ACOMPANHA). A participação COORDENADOR é quem criou, não entra.
  test('coluna Coordenador(es) mostra o responsável e os extras', async () => {
    getMyEventsMock.mockResolvedValueOnce(
      makePage([
        makeEvent({
          id: 60,
          coordenador_nome: 'Rita Resp',
          participantes: [
            { role: 'FORMADOR', nome: 'Ana Vidas' },
            { role: 'COORDENADOR', nome: 'Quem Criou' },
            { role: 'COORD_ACOMPANHA', nome: 'Beto Extra' },
          ],
        }),
      ])
    );
    renderPage();
    expect(await screen.findByRole('columnheader', { name: 'Coordenador(es)' })).toBeInTheDocument();
    expect(await screen.findByText('Rita Resp, Beto Extra')).toBeInTheDocument();
    expect(screen.queryByText(/Quem Criou/)).not.toBeInTheDocument();
  });

  test('coluna Coordenador(es) sem extra mostra só o responsável', async () => {
    getMyEventsMock.mockResolvedValueOnce(makePage([makeEvent({ id: 61, coordenador_nome: 'Sol Sozinha' })]));
    renderPage();
    expect(await screen.findByText('Sol Sozinha')).toBeInTheDocument();
  });

  test('mostra empty state quando não há eventos', async () => {
    getMyEventsMock.mockResolvedValueOnce(makePage([]));
    renderPage();
    expect(await screen.findByText(/você não tem eventos agendados/i)).toBeInTheDocument();
  });

  test('exibe tag "Online" para eventos com is_online=true', async () => {
    getMyEventsMock.mockResolvedValueOnce(
      makePage([makeEvent({ id: 20, is_online: true, local: '' })])
    );
    renderPage();
    expect(await screen.findByText('Online')).toBeInTheDocument();
  });

  test('renderiza link Meet quando meet_link existe', async () => {
    definirLarguraTela(1600); // a Reunião entra na linha a partir daqui; abaixo, na linha expandida
    getMyEventsMock.mockResolvedValueOnce(
      makePage([
        makeEvent({
          id: 30,
          is_online: true,
          meet_link: 'https://meet.google.com/abc-defg-hij',
        }),
      ])
    );
    renderPage();
    expect(await screen.findByRole('link', { name: /entrar na reunião/i })).toHaveAttribute(
      'href',
      'https://meet.google.com/abc-defg-hij'
    );
  });

  test('chama getMyEvents com page=1 e page_size=20 no carregamento inicial', async () => {
    getMyEventsMock.mockResolvedValueOnce(makePage([]));
    renderPage();
    await waitFor(() => {
      expect(getMyEventsMock).toHaveBeenCalledWith({ page: 1, page_size: 20 });
    });
  });

  // RD-06 (#1719): horário do evento é exibido fixando America/Fortaleza,
  // não no fuso do navegador nem em UTC cru.
  test('exibe horário do evento em America/Fortaleza, não em UTC', async () => {
    // 13:00Z / 17:00Z → 10:00 / 14:00 em America/Fortaleza (UTC-3, sem DST)
    getMyEventsMock.mockResolvedValueOnce(
      makePage([makeEvent({ id: 40, inicio: '2026-05-10T13:00:00Z', fim: '2026-05-10T17:00:00Z' })])
    );
    renderPage();

    // horário no fuso de Fortaleza...
    expect(await screen.findByText(/10:00/)).toBeInTheDocument();
    expect(screen.getByText(/14:00/)).toBeInTheDocument();
    // ...e nunca o horário UTC cru (regressão RD-06)
    expect(screen.queryByText(/13:00/)).not.toBeInTheDocument();
    expect(screen.queryByText(/17:00/)).not.toBeInTheDocument();
  });

  // Item 36 (19/10/2026): a falha não vira "você não tem eventos".
  test('falha ao carregar mostra o motivo e "Tentar de novo", não o vazio', async () => {
    getMyEventsMock
      .mockRejectedValueOnce(new Error('Servidor indisponível.'))
      .mockResolvedValueOnce(makePage([makeEvent({ id: 60, municipio_nome: 'Crato' })]));
    renderPage();
    expect(await screen.findByText('Não foi possível carregar a lista.')).toBeInTheDocument();
    expect(screen.getByText('Servidor indisponível.')).toBeInTheDocument();
    expect(screen.queryByText(/você não tem eventos agendados/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('Crato')).toBeInTheDocument();
  });

  // Item 36: sem rolagem horizontal; no celular, o que não cabe vai para a linha expandida.
  test('no celular, Local e Reunião vão para a linha expandida', async () => {
    getMyEventsMock.mockResolvedValueOnce(
      makePage([makeEvent({ id: 70, municipio_nome: 'Salvador', local: 'Escola Municipal X' })])
    );
    renderPage();
    await screen.findByText('Salvador');
    act(() => definirLarguraTela(360));
    expect(screen.queryByRole('columnheader', { name: 'Local' })).not.toBeInTheDocument();
    expect(screen.queryByText('Escola Municipal X')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Expandir linha de 10/05/2026 · Salvador' }));
    expect(await screen.findByText('Escola Municipal X')).toBeInTheDocument();
  });
  // Ensaio r3 (28/10/2026), a 390 px: "Total: 1 eventos" e "Reunião:" vazio.
  test.each([
    [1, 'Total: 1 evento'],
    [2, 'Total: 2 eventos'],
  ])('o total concorda com o número (%i)', async (quantos, texto) => {
    const eventos = Array.from({ length: quantos }, (_, i) => makeEvent({ id: 80 + i }));
    getMyEventsMock.mockResolvedValueOnce(makePage(eventos));
    renderPage();
    expect(await screen.findByText(texto)).toBeInTheDocument();
  });

  test('sem link, a Reunião mostra "—", como as outras colunas vazias', async () => {
    getMyEventsMock.mockResolvedValueOnce(makePage([makeEvent({ id: 90, municipio_nome: 'Salvador', meet_link: null })]));
    renderPage();
    await screen.findByText('Salvador');
    act(() => definirLarguraTela(360));
    fireEvent.click(screen.getByRole('button', { name: 'Expandir linha de 10/05/2026 · Salvador' }));
    const rotulo = await screen.findByText('Reunião');
    const item = rotulo.closest('.ant-descriptions-item');
    expect(item?.querySelector('.ant-descriptions-item-content')?.textContent).toBe('—');
  });

  // CON-08 B, revisão da rodada 4: o evento cancelado na agenda segue aprovado; sem a etiqueta, o formador o via
  // como agendado. A etiqueta fica na coluna da data, que aparece em qualquer largura.
  test('evento cancelado na agenda mostra a etiqueta, também no celular', async () => {
    getMyEventsMock.mockResolvedValueOnce(
      makePage([
        makeEvent({ id: 100, municipio_nome: 'Crato', cancelado_na_agenda: true, gcal_status: 'PUBLISHED' }),
        makeEvent({ id: 101, municipio_nome: 'Sobral', cancelado_na_agenda: false, gcal_status: 'PUBLISHED' }),
      ])
    );
    renderPage();
    await screen.findByText('Crato');
    act(() => definirLarguraTela(360));
    const linhaCancelada = screen.getByText('Crato').closest('tr');
    const linhaNormal = screen.getByText('Sobral').closest('tr');
    expect(linhaCancelada).toHaveTextContent('Cancelado na agenda');
    expect(linhaNormal).not.toHaveTextContent('Cancelado na agenda');
    // Revisão da rodada 6: a coluna da data tem largura fixa e a Tag do AntD não quebra linha (nowrap); sem isto a
    // etiqueta passa por cima do município no celular. O jsdom não mede, então o teste confere o estilo que quebra.
    expect(screen.getByText('Cancelado na agenda').closest('.ant-tag')).toHaveStyle({ whiteSpace: 'normal' });
  });

  // Revisão da rodada 6: a marca vem do pedido, antes do Google. Na fila ou no Cancelar que falhou, o evento segue
  // ativo lá, e a etiqueta não pode dizer "Cancelado na agenda".
  test.each([
    ['PENDING', 'Cancelando…'],
    ['ERROR', 'Erro ao cancelar'],
  ] as const)('evento marcado em %s mostra "%s", não "Cancelado na agenda"', async (gcal_status, etiqueta) => {
    getMyEventsMock.mockResolvedValueOnce(
      makePage([makeEvent({ id: 102, municipio_nome: 'Iguatu', cancelado_na_agenda: true, gcal_status })])
    );
    renderPage();
    await screen.findByText('Iguatu');
    const linha = screen.getByText('Iguatu').closest('tr');
    expect(linha).toHaveTextContent(etiqueta);
    expect(linha).not.toHaveTextContent('Cancelado na agenda');
  });
});
