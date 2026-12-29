/**
 * CampoAno (pedido de 21/12/2026): no lugar do campo de número do ano (2020 a 2100), uma caixa que SUGERE
 * 2026 a 2036 e deixa digitar qualquer ano de 2020 a 2100. O valor no formulário continua sendo número.
 */
import { useState, type JSX } from 'react';
import { Form } from 'antd';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';

import { REGRA_DO_ANO } from '../../utils/anos';
import CampoAno from '../CampoAno';

function Formulario({ inicial, aoSalvar }: { inicial?: number; aoSalvar: (valores: { ano?: number | null }) => void }): JSX.Element {
  return (
    <Form layout="vertical" initialValues={{ ano: inicial }} onFinish={aoSalvar}>
      <Form.Item name="ano" label="Ano" rules={[{ required: true, message: 'Informe o ano' }, REGRA_DO_ANO]}>
        <CampoAno placeholder="Ex: 2026" />
      </Form.Item>
      <button type="submit">Salvar</button>
    </Form>
  );
}

function montar(inicial?: number): ReturnType<typeof vi.fn> {
  const aoSalvar = vi.fn();
  render(<Formulario {...(inicial !== undefined && { inicial })} aoSalvar={aoSalvar} />);
  return aoSalvar;
}

const campo = (): HTMLInputElement => screen.getByRole('combobox', { name: 'Ano' });
const salvar = (user: ReturnType<typeof userEvent.setup>): Promise<void> => user.click(screen.getByRole('button', { name: 'Salvar' }));

/** Os anos oferecidos no menu aberto. */
async function ofertados(user: ReturnType<typeof userEvent.setup>): Promise<string[]> {
  await user.click(campo());
  const menu = await waitFor(() => {
    const lista = document.getElementById(`${campo().id}_list`)?.closest<HTMLElement>('.ant-select-dropdown');
    expect(lista).toBeTruthy();
    return lista!;
  });
  return Array.from(menu.querySelectorAll('.ant-select-item-option')).map((opcao) => opcao.getAttribute('title') ?? '');
}

describe('CampoAno', () => {
  test('oferece 2026 a 2036, e só isso', async () => {
    const user = userEvent.setup();
    montar(2026);

    expect(await ofertados(user)).toEqual(['2026', '2027', '2028', '2029', '2030', '2031', '2032', '2033', '2034', '2035', '2036']);
  });

  test('escolher 2030 na lista grava o número 2030', async () => {
    const user = userEvent.setup();
    const aoSalvar = montar(2026);
    await ofertados(user);

    await user.click(screen.getByTitle('2030'));
    await salvar(user);

    await waitFor(() => expect(aoSalvar).toHaveBeenCalledTimes(1));
    expect(aoSalvar.mock.calls[0]?.[0]).toEqual({ ano: 2030 });
    expect(campo()).toHaveValue('2030');
  });

  test('digitar 2050, fora da lista mas dentro de 2020 a 2100, grava o número 2050', async () => {
    const user = userEvent.setup();
    const aoSalvar = montar();

    await user.type(campo(), '2050');
    expect(campo()).toHaveValue('2050');
    await salvar(user);

    await waitFor(() => expect(aoSalvar).toHaveBeenCalledTimes(1));
    expect(aoSalvar.mock.calls[0]?.[0]).toEqual({ ano: 2050 });
  });

  test('2101 e 2019 são recusados, com o aviso da faixa', async () => {
    const user = userEvent.setup();
    const aoSalvar = montar();

    await user.type(campo(), '2101');
    await salvar(user);
    expect(await screen.findByText('Informe um ano de 2020 a 2100')).toBeInTheDocument();

    await user.clear(campo());
    await user.type(campo(), '2019');
    await salvar(user);
    expect(await screen.findByText('Informe um ano de 2020 a 2100')).toBeInTheDocument();

    expect(aoSalvar).not.toHaveBeenCalled();
  });

  test('2020 e 2100 (os limites) passam', async () => {
    const user = userEvent.setup();
    const aoSalvar = montar();

    await user.type(campo(), '2020');
    await salvar(user);
    await waitFor(() => expect(aoSalvar).toHaveBeenCalledTimes(1));
    expect(aoSalvar.mock.calls[0]?.[0]).toEqual({ ano: 2020 });

    await user.clear(campo());
    await user.type(campo(), '2100');
    await salvar(user);
    await waitFor(() => expect(aoSalvar).toHaveBeenCalledTimes(2));
    expect(aoSalvar.mock.calls[1]?.[0]).toEqual({ ano: 2100 });
  });

  test('Enter depois de digitar fica com o que foi digitado (não troca pelo 1º ano do menu)', async () => {
    const user = userEvent.setup();
    const aoSalvar = montar();

    // O Enter dentro do formulário já envia: vale 2050, não o 2026 que está no topo do menu.
    await user.type(campo(), '2050{Enter}');
    await waitFor(() => expect(aoSalvar).toHaveBeenCalledTimes(1));
    expect(aoSalvar.mock.calls[0]?.[0]).toEqual({ ano: 2050 });
    expect(campo()).toHaveValue('2050');

    // Pela metade ("203"), o Enter não troca por ano nenhum e não envia: o campo segue como está.
    await user.clear(campo());
    await user.type(campo(), '203{Enter}');
    expect(campo()).toHaveValue('203');
    expect(await screen.findByText('Informe o ano')).toBeInTheDocument();
    expect(aoSalvar).toHaveBeenCalledTimes(1);

    await user.type(campo(), '0{Enter}');
    await waitFor(() => expect(aoSalvar).toHaveBeenCalledTimes(2));
    expect(aoSalvar.mock.calls[1]?.[0]).toEqual({ ano: 2030 });
  });

  test('vazio, ou com menos de 4 dígitos, cai no "obrigatório" de sempre', async () => {
    const user = userEvent.setup();
    const aoSalvar = montar();

    await salvar(user);
    expect(await screen.findByText('Informe o ano')).toBeInTheDocument();

    await user.type(campo(), '20');
    await salvar(user);
    expect(await screen.findByText('Informe o ano')).toBeInTheDocument();
    expect(aoSalvar).not.toHaveBeenCalled();
  });

  test('letras e símbolos não entram, e passando de 4 dígitos o resto é cortado', async () => {
    const user = userEvent.setup();
    montar();

    await user.type(campo(), '20ab5-0x9');

    expect(campo()).toHaveValue('2050');
  });

  test('registro com ano antigo (2025): o valor aparece, entra na lista e é gravado como está', async () => {
    const user = userEvent.setup();
    const aoSalvar = montar(2025);

    expect(campo()).toHaveValue('2025');
    expect(await ofertados(user)).toEqual(['2025', '2026', '2027', '2028', '2029', '2030', '2031', '2032', '2033', '2034', '2035', '2036']);
    await user.keyboard('{Escape}');
    await salvar(user);

    await waitFor(() => expect(aoSalvar).toHaveBeenCalledTimes(1));
    expect(aoSalvar.mock.calls[0]?.[0]).toEqual({ ano: 2025 });
  });

  test('o valor mudado de fora (reabrir o formulário com outro registro) aparece no campo', () => {
    function Troca(): JSX.Element {
      const [form] = Form.useForm();
      const [, forcar] = useState(0);
      return (
        <Form form={form} initialValues={{ ano: 2026 }}>
          <Form.Item name="ano" label="Ano">
            <CampoAno />
          </Form.Item>
          <button
            type="button"
            onClick={() => {
              form.setFieldsValue({ ano: 2031 });
              forcar((n) => n + 1);
            }}
          >
            Outro registro
          </button>
        </Form>
      );
    }
    render(<Troca />);
    expect(campo()).toHaveValue('2026');

    fireEvent.click(screen.getByRole('button', { name: 'Outro registro' }));

    expect(campo()).toHaveValue('2031');
  });

  test('o rótulo "Ano" encontra o campo (acessível por leitor de tela)', () => {
    montar(2026);
    expect(within(document.body).getByLabelText('Ano')).toBe(campo());
  });
});
