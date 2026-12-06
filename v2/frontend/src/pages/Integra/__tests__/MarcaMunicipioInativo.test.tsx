/**
 * O ⚠️ ao lado do município inativo (03/12/2026): "Município Inativo" ao passar o mouse e ao focar pelo teclado.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test } from 'vitest';

import { definirMunicipiosInativos } from '../dados/municipiosInativos';
import MarcaMunicipioInativo from '../MarcaMunicipioInativo';

beforeEach(() => definirMunicipiosInativos([{ id: 1, nome: 'Itagi', uf: 'BA' }]));

describe('MarcaMunicipioInativo', () => {
  test('município ativo não ganha marca', () => {
    const { container } = render(<MarcaMunicipioInativo nome="Fortaleza" uf="CE" />);
    expect(container).toBeEmptyDOMElement();
  });

  test('o inativo ganha o ⚠️ com nome acessível, casado sem acento e sem caixa', () => {
    render(<MarcaMunicipioInativo nome="ITAGI" uf="ba" />);
    const marca = screen.getByRole('img', { name: 'Município Inativo' });
    expect(marca).toHaveTextContent('⚠️');
  });

  test('na tabela, o nome da célula separa o município da marca com espaço', () => {
    render(
      <table>
        <tbody>
          <tr>
            <td>
              Itagi-BA
              <MarcaMunicipioInativo nome="Itagi" uf="BA" />
            </td>
          </tr>
        </tbody>
      </table>,
    );
    expect(screen.getByRole('cell')).toHaveAccessibleName(/^Itagi-BA Município Inativo/);
  });

  test('pelo teclado: focar mostra o aviso e Esc fecha', async () => {
    const user = userEvent.setup();
    render(<MarcaMunicipioInativo nome="Itagi" uf="BA" />);
    await user.tab();
    const marca = screen.getByRole('img', { name: 'Município Inativo' });
    expect(marca).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Município Inativo');
    // Com o aviso aberto, o leitor de tela diz "Município Inativo" uma vez só (o nome), sem repetir na descrição.
    expect(marca).toHaveAccessibleName('Município Inativo');
    expect(marca).toHaveAccessibleDescription('');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument());
  });

  test('com foco no ⚠️, o mouse passar e sair não fecha o aviso (WCAG 1.4.13; toque no celular)', async () => {
    const user = userEvent.setup();
    render(<MarcaMunicipioInativo nome="Itagi" uf="BA" />);
    await user.tab();
    const marca = screen.getByRole('img', { name: 'Município Inativo' });
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Município Inativo');
    await user.hover(marca);
    await user.unhover(marca);
    // O antd fecharia aqui; o foco continua no ⚠️, então o aviso fica.
    await new Promise((r) => setTimeout(r, 300));
    expect(marca).toHaveFocus();
    expect(screen.getByRole('tooltip')).toBeVisible();
    // Sair do foco fecha.
    await user.tab();
    await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument());
  });

  test('com o mouse: passar por cima mostra o aviso', async () => {
    const user = userEvent.setup();
    render(<MarcaMunicipioInativo nome="Itagi" uf="BA" />);
    await user.hover(screen.getByRole('img', { name: 'Município Inativo' }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Município Inativo');
  });

  test('aberto só pelo mouse, sem foco no ⚠️: Esc também fecha (WCAG 1.4.13)', async () => {
    const user = userEvent.setup();
    render(<MarcaMunicipioInativo nome="Itagi" uf="BA" />);
    const marca = screen.getByRole('img', { name: 'Município Inativo' });
    await user.hover(marca);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Município Inativo');
    expect(marca).not.toHaveFocus();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument());
  });
});
