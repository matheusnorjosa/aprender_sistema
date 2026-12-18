/**
 * Grade Mensal, visão da Superintendência (17/12/2026): o evento PENDENTE de aprovação marca o dia com uma
 * bolinha cinza, junto do código de sempre, e o detalhe o lista como "Pendente de aprovação". A cor sozinha
 * não basta: o botão leva o texto no nome acessível e no título, a legenda diz o que a bolinha é e o detalhe
 * escreve "Pendente de aprovação".
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';

import Grid from '../Grid';
import Legend from '../Legend';
import DetailsDrawer from '../DetailsDrawer';

type Props = Parameters<typeof Grid>[0];

function desenhar(over: Partial<Props> = {}) {
  const props: Props = {
    year: 2026,
    month: 1,
    days: [1, 2, 3],
    diasVisiveis: [0, 1, 2],
    people: [
      { id: 1, name: 'Ana Formadora', ch_month: 4.5 },
      { id: 2, name: 'Bruno Formador', ch_month: 0 },
    ],
    cells: [
      ['E', '', ''],
      ['', '', ''],
    ],
    // Ana no dia 1 (com o código E) e Bruno no dia 2 (sem código)
    pendentes: ['0:0', '1:1'],
    onSelect: vi.fn(),
    onSelectPessoa: vi.fn(),
    selected: null,
    ...over,
  };
  render(<Grid {...props} />);
  return props;
}

const celulasDe = (nome: string): HTMLElement[] =>
  within((screen.getByRole('button', { name: `Ver o mês de ${nome}` }).closest('tr')) as HTMLElement).getAllByRole(
    'cell',
  );

describe('Grid — bolinha do evento pendente', () => {
  test('o dia com código e pendente leva a bolinha, e o nome diz que há pendente', () => {
    desenhar();
    const botao = within(celulasDe('Ana Formadora')[1] as HTMLElement).getByRole('button');

    expect(botao.querySelector('[data-pendente="true"]')).not.toBeNull();
    expect(botao).toHaveTextContent('E');
    expect(botao).toHaveAccessibleName('E, 1 evento: Ana Formadora, dia 1. Há evento pendente de aprovação.');
    expect(botao).toHaveAttribute('title', '1 evento. Há evento pendente de aprovação.');
  });

  test('o dia só com pendente tem um botão com a bolinha, sem letra, que abre o detalhe', () => {
    const props = desenhar();
    const botao = within(celulasDe('Bruno Formador')[2] as HTMLElement).getByRole('button');

    expect(botao).toHaveAccessibleName('Pendente de aprovação: Bruno Formador, dia 2');
    expect(botao).toHaveAttribute('title', 'Pendente de aprovação');
    expect(botao.querySelector('[data-pendente="true"]')).not.toBeNull();
    expect(botao.textContent).toBe('');
    fireEvent.click(botao);
    expect(props.onSelect).toHaveBeenCalledWith(1, 1);
  });

  test('o dia sem pendente segue como era (nome e título de sempre, sem bolinha)', () => {
    desenhar({ cells: [['E', 'D', ''], ['', '', '']], pendentes: [] });
    const botao = within(celulasDe('Ana Formadora')[2] as HTMLElement).getByRole('button');

    expect(botao).toHaveAccessibleName('D, deslocamento: Ana Formadora, dia 2');
    expect(botao.querySelector('[data-pendente]')).toBeNull();
    expect(within(celulasDe('Ana Formadora')[1] as HTMLElement).getByRole('button')).toHaveAccessibleName(
      'E, 1 evento: Ana Formadora, dia 1',
    );
  });

  test('sem a lista `pendentes` (outra gerência) a grade é a de sempre', () => {
    desenhar({ pendentes: undefined });

    expect(document.querySelector('[data-pendente]')).toBeNull();
    expect(within(celulasDe('Ana Formadora')[1] as HTMLElement).getByRole('button')).toHaveAccessibleName(
      'E, 1 evento: Ana Formadora, dia 1',
    );
  });

  // O quadradinho continua baixo (h-4) e com o foco visível, com ou sem a bolinha.
  test('o botão só da bolinha é baixo como os outros e tem o foco visível', () => {
    desenhar();
    const botao = within(celulasDe('Bruno Formador')[2] as HTMLElement).getByRole('button');
    expect(botao).toHaveClass('h-4');
    expect(botao.className).toContain('focus-visible:outline');
  });
});

describe('Legend — pendente de aprovação', () => {
  test('com a chave `pendente` a legenda mostra a bolinha cinza e o texto', () => {
    render(<Legend legend={{ E: '1 evento', pendente: 'Pendente de aprovação' }} />);

    const item = screen.getByText('Pendente de aprovação').closest('div') as HTMLElement;
    expect(item.querySelector('[data-pendente="true"]')).not.toBeNull();
    // A chave técnica não aparece como código ("pendente - Pendente de aprovação").
    expect(screen.queryByText(/^pendente$/)).not.toBeInTheDocument();
  });

  test('sem a chave (outras gerências) a legenda não fala de pendente', () => {
    render(<Legend legend={{ E: '1 evento' }} />);
    expect(screen.queryByText(/Pendente de aprovação/)).not.toBeInTheDocument();
  });
});

describe('DetailsDrawer — evento pendente', () => {
  const PENDENTE = { id: 9, municipio: 'Crato', tipo: 'Formação', data: '2026-12-07', inicio: '08:00', fim: '12:00', pendente: true };
  const APROVADO = { id: 10, municipio: 'Juazeiro do Norte', tipo: 'Formação', data: '2026-12-07', inicio: '13:00', fim: '17:00' };

  test('no dia: o pendente leva o texto "Pendente de aprovação" e o aprovado não', () => {
    render(
      <DetailsDrawer open onClose={vi.fn()} person={{ id: 1, name: 'Maria' }} day={7} details={[APROVADO, PENDENTE]} />,
    );

    const [aprovado, pendente] = screen.getAllByRole('listitem') as [HTMLElement, HTMLElement];
    expect(within(pendente).getByText('Pendente de aprovação')).toBeInTheDocument();
    expect(within(pendente).getByText('Crato')).toBeInTheDocument();
    expect(within(aprovado).queryByText('Pendente de aprovação')).not.toBeInTheDocument();
  });

  test('no mês da pessoa: a lista de eventos também diz qual é pendente', () => {
    render(
      <DetailsDrawer
        open
        onClose={vi.fn()}
        person={{ id: 1, name: 'Maria' }}
        day={null}
        modo="pessoa"
        details={[APROVADO, PENDENTE]}
      />,
    );

    const itens = screen.getAllByRole('listitem');
    expect(itens).toHaveLength(2);
    expect(screen.getAllByText('Pendente de aprovação')).toHaveLength(1);
    expect(within(itens[1] as HTMLElement).getByText('Pendente de aprovação')).toBeInTheDocument();
  });
});
