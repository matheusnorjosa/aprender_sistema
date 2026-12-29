/**
 * Ajuda dos testes de ano (pedido de 21/12/2026): abre o menu de uma caixa de ano (`Select` ou `CampoAno`) e devolve
 * os anos que ele oferece, na ordem em que aparecem.
 */
import { waitFor } from '@testing-library/react';
import type userEvent from '@testing-library/user-event';

export const DE_2026_A_2036 = ['2026', '2027', '2028', '2029', '2030', '2031', '2032', '2033', '2034', '2035', '2036'];

export async function anosDoMenu(user: ReturnType<typeof userEvent.setup>, caixa: HTMLElement): Promise<string[]> {
  await user.click(caixa);
  const menu = await waitFor(() => {
    const encontrado = document.getElementById(`${caixa.id}_list`)?.closest<HTMLElement>('.ant-select-dropdown');
    if (!encontrado) throw new Error('menu de anos ainda não abriu');
    return encontrado;
  });
  return Array.from(menu.querySelectorAll('.ant-select-item-option')).map((opcao) => opcao.getAttribute('title') ?? '');
}
