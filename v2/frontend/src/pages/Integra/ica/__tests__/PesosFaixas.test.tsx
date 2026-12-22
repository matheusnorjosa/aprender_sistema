/**
 * Pesos e faixas (DADOS SIMULADOS): editar os pesos (soma 100% obrigatória), justificativa
 * obrigatória, nova versão na lista e resultado recalculado ao vivo. Desde 03/12/2026 não há mais a
 * configuração original (v5) nem o componente Estados (UFs).
 */
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test } from 'vitest';

import { PESOS_DE_TESTE } from './pesosDeTeste';
import { renderTelaIca } from './telaIca';

type Usuario = ReturnType<typeof userEvent.setup>;

async function abrir(): Promise<void> {
  renderTelaIca('/integra/ica/configuracoes');
  await screen.findByRole('heading', { level: 1, name: 'Configurações do ICA' });
}

async function trocarPeso(user: Usuario, rotulo: string, valor: string): Promise<void> {
  const campo = screen.getByLabelText(`${rotulo}: peso em %`);
  await user.clear(campo);
  await user.type(campo, valor);
}

function linhaDaTabela(regiao: string, texto: string): HTMLElement {
  const tabela = within(screen.getByRole('region', { name: regiao })).getByRole('table');
  return within(tabela)
    .getAllByRole('row')
    .find((l) => l.textContent?.includes(texto)) as HTMLElement;
}

describe('Pesos e faixas', { timeout: 60000 }, () => {
  test('Configurações do ICA: os pesos e as faixas, com o aviso de que a mudança não é gravada (decisão de 03/12/2026)', async () => {
    await abrir();
    expect(
      screen.getByText('Demonstração: a mudança vale até recarregar a página. Gravar de verdade entra na versão real.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Versão em vigor' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Faixas' })).toBeInTheDocument();
  });

  test('mostra a versão em vigor e os pesos dela no formulário, somando 100%', async () => {
    await abrir();
    expect(screen.getByRole('region', { name: 'Versão em vigor' })).toHaveTextContent('Configuração revisada (nov/2026)');
    expect(screen.getByLabelText('Municípios ativos: peso em %')).toHaveValue(25);
    expect(screen.getByLabelText('Tempo de deslocamento (ida e volta): peso em %')).toHaveValue(10);
    expect(screen.getByRole('status', { name: 'Soma dos pesos' })).toHaveTextContent('Soma: 100%');
  });

  test('pedido do dono (03/12/2026): sem Estados (UFs) e sem a configuração original (v5)', async () => {
    await abrir();
    expect(screen.getAllByRole('spinbutton')).toHaveLength(5);
    expect(screen.queryByLabelText('Estados (UFs): peso em %')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /configuração original/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /Comparação com a configuração original/i })).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/v5|Estados|estrato/i);
    // No protótipo os semestres passados foram refeitos com a revisada: "guardam a versão que usaram" só vale na real.
    expect(screen.getByText(/Na versão real, os semestres já calculados guardam a versão que usaram/)).toHaveTextContent(
      /no protótipo, 2025\.2 e 2026\.1 foram refeitos com a revisada \(ver Histórico\)/,
    );
  });

  test('soma diferente de 100% não salva e o resultado espera o ajuste', async () => {
    const user = userEvent.setup();
    await abrir();
    await trocarPeso(user, 'Municípios ativos', '30');
    expect(screen.getByRole('status', { name: 'Soma dos pesos' })).toHaveTextContent('Soma: 105%');
    expect(screen.getByText(/Ajuste os pesos para somarem 100%/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Justificativa da mudança'), 'Teste.');
    await user.click(screen.getByRole('button', { name: 'Salvar como nova versão' }));
    expect(screen.getByText('Os pesos precisam somar 100%. Hoje somam 105%.')).toBeInTheDocument();
  });

  test('justificativa é obrigatória', async () => {
    const user = userEvent.setup();
    await abrir();
    await trocarPeso(user, 'Municípios ativos', '30');
    await trocarPeso(user, 'Tempo de deslocamento (ida e volta)', '5');
    await user.click(screen.getByRole('button', { name: 'Salvar como nova versão' }));
    expect(screen.getByText('Escreva a justificativa da mudança.')).toBeInTheDocument();
  });

  test('peso negativo: a soma mostrada é a real e o motivo é o peso fora de 0 a 100', async () => {
    const user = userEvent.setup();
    await abrir();
    await trocarPeso(user, 'Tempo de deslocamento (ida e volta)', '-5');
    expect(screen.getByRole('status', { name: 'Soma dos pesos' })).toHaveTextContent('Soma: 85% (há peso fora de 0 a 100)');
    expect(screen.getByLabelText('Tempo de deslocamento (ida e volta): peso em %')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Municípios ativos: peso em %')).not.toHaveAttribute('aria-invalid');
  });

  test('peso com decimal: a soma mostra as casas ("99,6%") e o erro fala em português', async () => {
    const user = userEvent.setup();
    await abrir();
    await trocarPeso(user, 'Tempo de deslocamento (ida e volta)', '9.6');
    expect(screen.getByRole('status', { name: 'Soma dos pesos' })).toHaveTextContent('Soma: 99,6% (precisa dar 100%)');
    await user.type(screen.getByLabelText('Justificativa da mudança'), 'Teste.');
    await user.click(screen.getByRole('button', { name: 'Salvar como nova versão' }));
    expect(screen.getByText('Os pesos precisam somar 100%. Hoje somam 99,6%.')).toBeInTheDocument();
  });

  test('sem justificativa: o erro fica ligado ao campo e o foco vai para ele (como no Simulador)', async () => {
    const user = userEvent.setup();
    await abrir();
    await trocarPeso(user, 'Municípios ativos', '30');
    await trocarPeso(user, 'Tempo de deslocamento (ida e volta)', '5');
    await user.click(screen.getByRole('button', { name: 'Salvar como nova versão' }));
    const campo = screen.getByLabelText('Justificativa da mudança');
    expect(campo).toHaveAttribute('aria-invalid', 'true');
    const descricao = document.getElementById(campo.getAttribute('aria-describedby') ?? '');
    expect(descricao).toHaveTextContent('Escreva a justificativa da mudança.');
    expect(campo).toHaveFocus();
  });

  test('soma errada ao salvar: os cinco pesos ficam marcados e o foco vai para a mensagem', async () => {
    const user = userEvent.setup();
    await abrir();
    await trocarPeso(user, 'Municípios ativos', '30');
    await user.type(screen.getByLabelText('Justificativa da mudança'), 'Teste.');
    await user.click(screen.getByRole('button', { name: 'Salvar como nova versão' }));
    for (const rotulo of ['Municípios ativos', 'Tempo de deslocamento (ida e volta)']) {
      expect(screen.getByLabelText(`${rotulo}: peso em %`)).toHaveAttribute('aria-invalid', 'true');
    }
    expect(screen.getByLabelText('Justificativa da mudança')).not.toHaveAttribute('aria-invalid');
    expect(screen.getByText('Os pesos precisam somar 100%. Hoje somam 105%.').closest('[tabindex="-1"]')).toHaveFocus();
  });

  test('outros pesos recalculam ao vivo; salvar cria a versão nova, em vigor, com autor e justificativa', async () => {
    const user = userEvent.setup();
    await abrir();
    for (const [rotulo, peso] of [
      ['Municípios ativos', PESOS_DE_TESTE.municipios],
      ['Frentes (cada ano de cada coleção)', PESOS_DE_TESTE.frentes],
      ['Turmas de formação', PESOS_DE_TESTE.turmas],
      ['Professores em formação', PESOS_DE_TESTE.professores],
    ] as const) {
      await trocarPeso(user, rotulo, String(peso));
    }
    const previa = screen.getByRole('region', { name: 'Como fica com estes pesos' });
    expect(previa).toHaveTextContent('Mudam de carga (em vigor → rascunho):');
    expect(previa).toHaveTextContent('Valdir Maciel: 81 · Adequada → 79 · Capacidade disponível');
    // Pedido do dono (03/12/2026): "Carga" no lugar de "Estrato".
    const contagem = within(previa).getByRole('list', { name: 'Quantos em cada carga' });
    expect(within(contagem).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Sobrecarga: 3 → 3',
      'Atenção: 2 → 2',
      'Adequada: 6 → 5',
      'Capacidade disponível: 5 → 6',
      'Sem municípios: 1 → 1',
    ]);

    // O aviso de "salvou" é uma região viva que já está na tela, vazia, antes de salvar.
    const aviso = screen.getByRole('status', { name: '' });
    expect(aviso).toBeEmptyDOMElement();
    await user.type(screen.getByLabelText('Justificativa da mudança'), 'Testar outros pesos.');
    await user.click(screen.getByRole('button', { name: 'Salvar como nova versão' }));
    expect(aviso).toHaveTextContent(/Versão 2 \(demonstração\) criada e em vigor/);

    const nova = linhaDaTabela('Versões', 'Versão 2 (demonstração)');
    expect(nova).toHaveTextContent('Em vigor');
    expect(nova).toHaveTextContent('Você (demonstração)');
    expect(nova).toHaveTextContent('Testar outros pesos.');
    expect(linhaDaTabela('Versões', 'Configuração revisada (nov/2026)')).not.toHaveTextContent('Em vigor');
    expect(screen.getByRole('region', { name: 'Versão em vigor' })).toHaveTextContent('Versão 2 (demonstração)');
  });

  test('faixas: legenda com nome, valores e orientação', async () => {
    await abrir();
    expect(screen.getByRole('list', { name: 'Faixas do ICA' })).toBeInTheDocument();
    // Decisão 65: as faixas são fixas; a tela não promete mudar faixa na versão real.
    expect(screen.getByText(/as faixas ficam fixas/i)).toHaveTextContent('as faixas ficam fixas também na versão real. Só os pesos mudam.');
    expect(document.body).not.toHaveTextContent(/mudar uma faixa/i);
  });
});
