/**
 * ReprovarComMotivoModal: depois que o servidor aceita a reprovação, a caixa fica montada até a animação de saída
 * terminar (`afterClose`). Nesse intervalo o Reprovar não pode voltar a aceitar clique: um segundo clique ou Enter
 * reprovaria de novo (o servidor recusa e o erro aparecia na tela).
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';

import ReprovarComMotivoModal from '../ReprovarComMotivoModal';

const MOTIVO = 'Troque o formador: ele já tem outro compromisso nesse dia.';

function caixa(onConfirmar: (motivo: string) => Promise<void>): void {
  render(
    <ReprovarComMotivoModal
      aberta
      titulo="Confirmar reprovação"
      descricao={<p>Reprovar o evento?</p>}
      onConfirmar={onConfirmar}
      onCancelar={vi.fn()}
      aoFechar={vi.fn()}
    />,
  );
}

describe('ReprovarComMotivoModal', () => {
  test('depois que o servidor aceita, um segundo clique no Reprovar não reprova de novo', async () => {
    const onConfirmar = vi.fn().mockResolvedValue(undefined);
    caixa(onConfirmar);

    const dialogo = await screen.findByRole('dialog');
    fireEvent.change(within(dialogo).getByRole('textbox', { name: /Motivo da reprovação/ }), { target: { value: MOTIVO } });
    const reprovar = within(dialogo).getByRole('button', { name: 'Reprovar' });
    fireEvent.click(reprovar);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(onConfirmar).toHaveBeenCalledTimes(1);

    fireEvent.click(reprovar);
    fireEvent.click(reprovar);
    await act(async () => {
      await Promise.resolve();
    });

    expect(onConfirmar).toHaveBeenCalledTimes(1);
  });

  test('se o servidor recusa, o Reprovar volta a aceitar o clique (a pessoa corrige e tenta de novo)', async () => {
    const onConfirmar = vi.fn().mockRejectedValueOnce(new Error('Solicitação já está reprovada.')).mockResolvedValue(undefined);
    caixa(onConfirmar);

    const dialogo = await screen.findByRole('dialog');
    fireEvent.change(within(dialogo).getByRole('textbox', { name: /Motivo da reprovação/ }), { target: { value: MOTIVO } });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Reprovar' }));
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent('Solicitação já está reprovada.');

    fireEvent.click(within(dialogo).getByRole('button', { name: 'Reprovar' }));
    await act(async () => {
      await Promise.resolve();
    });

    expect(onConfirmar).toHaveBeenCalledTimes(2);
  });
});
