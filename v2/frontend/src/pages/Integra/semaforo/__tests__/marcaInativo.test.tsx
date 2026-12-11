/**
 * A marca "Município Inativo" no Semáforo, igual à do ICA (pedido do dono de 03/12/2026): o cadastro real diz quem é
 * inativo (`dados/municipiosInativos.ts`), e o ⚠️ vai ao lado do nome do município na Ficha, na Visão da rede (lista e
 * mosaico), no Comitê e no painel da gestora de referência. Dentro de link ou botão, o ⚠️ não tem foco próprio e o
 * "Município Inativo" entra no nome do controle.
 */
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test } from 'vitest';

import { definirMunicipiosInativos } from '../../dados/municipiosInativos';
import { gerarDadosSemaforo, HISTORIAS_SEMAFORO } from '../dados';
import { renderTelaSemaforo } from './telaSemaforo';

const DADOS = gerarDadosSemaforo();
const R = '/integra/semaforo';
const HORIZONTE = DADOS.municipios.find((m) => m.nome === HISTORIAS_SEMAFORO.vermelho_prazo_hoje.nome && m.uf === HISTORIAS_SEMAFORO.vermelho_prazo_hoje.uf)!;
const inativar = (nome: string, uf: string): void => act(() => definirMunicipiosInativos([{ id: 1, nome, uf }]));

describe('Semáforo: a marca de município inativo', { timeout: 20000 }, () => {
  test('Ficha do município: o ⚠️ no título da Z1, com foco próprio; ativo não ganha marca', async () => {
    renderTelaSemaforo(`${R}/municipio/${HORIZONTE.id}`, DADOS);
    const titulo = await screen.findByRole('heading', { level: 2, name: /Horizonte/ });
    expect(within(titulo).queryByRole('img', { name: 'Município Inativo' })).toBeNull();
    inativar('Horizonte', 'CE');
    expect(within(titulo).getByRole('img', { name: 'Município Inativo' })).toHaveAttribute('tabindex', '0');
  });

  test('Visão da rede: no mosaico, o quadro (um link só) diz "Município Inativo" no nome, sem foco a mais; na lista, o ⚠️ fica fora do link', async () => {
    const user = userEvent.setup();
    inativar('Horizonte', 'CE');
    renderTelaSemaforo(`${R}/rede`, DADOS);
    const quadro = await screen.findByRole('link', { name: /^Horizonte-CE, Município Inativo, / });
    expect(within(quadro).queryByRole('img')).toBeNull();
    expect(quadro.querySelector('[tabindex]')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Lista' }));
    const link = within(screen.getByRole('table')).getByRole('link', { name: /^Horizonte-.?CE$/ });
    const marca = within(link.parentElement!).getByRole('img', { name: 'Município Inativo' });
    expect(link).not.toContainElement(marca);
  });

  test('Visão da rede: nas listas da Z4 e da Z5, o ⚠️ vai junto do nome, num item só da linha (não no meio dela)', async () => {
    renderTelaSemaforo(`${R}/rede`, DADOS);
    for (const zona of ['Encontros de balanço anual', 'Mudaram de cor']) {
      const regiao = await screen.findByRole('region', { name: zona });
      const item = regiao.querySelector('li')!;
      const link = within(item).getAllByRole('link')[0]!;
      const [, nome, uf] = /^(.+)-⁠?([A-Z]{2})$/.exec(link.textContent)!;
      inativar(nome!, uf!);
      const marca = within(item).getByRole('img', { name: 'Município Inativo' });
      const filhoComONome = [...item.children].find((filho) => filho.contains(link))!;
      expect(filhoComONome).toContainElement(marca);
      expect(link).not.toContainElement(marca);
    }
  });

  test('Comitê: o cartão (um botão) diz "Município Inativo" no nome, e a Z6 mostra o ⚠️ fora do link', async () => {
    const user = userEvent.setup();
    renderTelaSemaforo(`${R}/comite`, DADOS);
    await screen.findByRole('heading', { level: 2, name: 'Ciclo 4 · 2026' });
    await user.click(screen.getByRole('button', { name: 'Conferi: abrir o Comitê' }));
    const zona4 = screen.getByRole('region', { name: 'Municípios agrupados pela cor sugerida' });
    // O 1º cartão visível pelo seletor, e não pelo papel: o `getAllByRole('button')` calculava a acessibilidade dos
    // 88 cartões, e o teste passou dos 20 s nas 3 tentativas da noturna de 11/12 (a88bb25e). O nome acessível do
    // cartão continua conferido abaixo, no `toHaveAccessibleName`.
    const cartao = [...zona4.querySelectorAll('button')].find(
      (b) => !b.closest('[hidden], [aria-hidden="true"]') && b.querySelector('span.font-bold'),
    )!;
    const [, nome, uf] = /^(.+)-([A-Z]{2})$/.exec(cartao.querySelector('span.font-bold')!.textContent)!;
    inativar(nome!, uf!);
    expect(cartao).toHaveAccessibleName(new RegExp(`^${nome}-${uf}\\s*Município Inativo`));
    expect(within(cartao).queryByRole('img')).toBeNull();
    await user.click(cartao);
    const decisao = screen.getByRole('heading', { name: new RegExp(`Decisão · ${nome}-${uf}`) });
    expect(within(decisao).getByRole('img', { name: 'Município Inativo' })).toBeInTheDocument();
  });

  test('painel da gestora de referência: o ⚠️ ao lado do nome na carteira, fora do link', async () => {
    inativar('Horizonte', 'CE');
    renderTelaSemaforo(`${R}/gestora`, DADOS);
    await screen.findByRole('heading', { level: 1, name: 'Painel da gestora de referência' });
    const link = screen.getAllByRole('link', { name: /^Horizonte-.?CE$/ })[0]!;
    const item = link.closest('li')!;
    expect(within(item).getByRole('img', { name: 'Município Inativo' })).toBeInTheDocument();
    expect(link).not.toContainElement(within(item).getByRole('img', { name: 'Município Inativo' }));
  });
});
