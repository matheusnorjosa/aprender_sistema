/**
 * Plano de ação (X-06; motor2): o cadastro próprio do plano (ações, responsável, prazo e data de pactuação, d3 p05), que
 * conclui a tarefa "Plano de ação pactuado" (d3 p14). Sem desenho no PDF.
 */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, test } from 'vitest';

import { definirLarguraTela } from '../../../../test/larguraTela';
import { gerarDadosSemaforo, HISTORIAS_SEMAFORO } from '../dados';
import { PerfilContext, perfilPorChave } from '../navegacao';
import PlanoDeAcao from '../PlanoDeAcao';
import { gestoraDaDemonstracao } from '../rede';
import { SemaforoDemoProvider } from '../SemaforoDemoContext';
import { renderTelaSemaforo } from './telaSemaforo';

const DADOS = gerarDadosSemaforo();
const HORIZONTE = DADOS.municipios.find((m) => m.nome === HISTORIAS_SEMAFORO.vermelho_prazo_hoje.nome)!;
const ROTA = `/integra/semaforo/municipio/${HORIZONTE.id}/plano-acao`;

describe('Plano de ação (X-06)', { timeout: 20000 }, () => {
  test('a gestora cadastra o plano: os erros dizem o campo; cadastrado, a tabela mostra as ações e a tarefa fica concluída', async () => {
    const user = userEvent.setup();
    renderTelaSemaforo(ROTA);
    await screen.findByRole('heading', { level: 1, name: 'Plano de ação' });
    const plano = screen.getByRole('region', { name: 'Plano de ação · Horizonte-CE' });
    expect(plano).toHaveTextContent('Nenhum plano cadastrado.');
    const cadastro = screen.getByRole('region', { name: 'Cadastrar o plano' });

    await user.click(within(cadastro).getByRole('button', { name: 'Cadastrar plano' }));
    // O resumo recebe o foco (sem role="alert", para não ser lido duas vezes); cada campo leva o próprio erro.
    const resumo = within(cadastro).getByText('Corrija para cadastrar:').parentElement!;
    expect(resumo).toHaveTextContent('Data de pactuação: informe a data (dia, mês e ano).');
    expect(resumo).toHaveTextContent('Ação 1: escreva a ação.');
    expect(resumo).toHaveFocus();
    expect(within(cadastro).queryByRole('alert')).not.toBeInTheDocument();
    expect(within(cadastro).getByLabelText('Ação 1: o que fazer')).toHaveAttribute('aria-invalid', 'true');
    expect(within(cadastro).getByLabelText('Ação 1: o que fazer')).toHaveAccessibleDescription('Ação 1: escreva a ação.');
    expect(within(cadastro).getByLabelText('Ação 1: Responsável')).toHaveAccessibleDescription('Ação 1: escreva o responsável.');
    expect(within(cadastro).getByLabelText('Data de pactuação com a Secretaria')).toHaveAccessibleDescription('Data de pactuação: informe a data (dia, mês e ano).');

    await user.type(within(cadastro).getByLabelText('Data de pactuação com a Secretaria'), '2026-12-04');
    await user.type(within(cadastro).getByLabelText('Ação 1: o que fazer'), 'Reunião com os diretores');
    await user.type(within(cadastro).getByLabelText('Ação 1: Responsável'), 'Gestora de referência');
    await user.type(within(cadastro).getByLabelText('Ação 1: Prazo'), '2026-12-15');
    await user.click(within(cadastro).getByRole('button', { name: '+ Adicionar ação' }));
    // O foco vai para o campo da ação nova.
    expect(within(cadastro).getByLabelText('Ação 2: o que fazer')).toHaveFocus();
    await user.type(within(cadastro).getByLabelText('Ação 2: o que fazer'), 'Nova formação dos professores');
    await user.type(within(cadastro).getByLabelText('Ação 2: Responsável'), 'Coordenador');
    await user.type(within(cadastro).getByLabelText('Ação 2: Prazo'), '2027-02-10');
    await user.click(within(cadastro).getByRole('button', { name: 'Cadastrar plano' }));

    expect(screen.getByText('Plano cadastrado para Horizonte-CE. A tarefa "Plano de ação pactuado" foi concluída com ele.')).toHaveFocus();
    expect(plano).toHaveTextContent('Pactuado com a Secretaria em 04/12/2026 · cadastrado por Gestora de referência em 07/12/2026');
    expect(plano).toHaveTextContent('concluída');
    const tabela = within(plano).getByRole('table', { name: 'Ações do plano de ação de Horizonte-CE' });
    // X-06: as colunas ações, responsável e prazo; a data de pactuação fica na linha de cima, uma vez.
    expect(within(tabela).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Ações', 'Responsável', 'Prazo']);
    const linhas = within(tabela).getAllByRole('row').slice(1);
    expect(linhas.map((l) => l.textContent)).toEqual(['Reunião com os diretoresGestora de referência15/12/2026', 'Nova formação dos professoresCoordenador10/02/2027']);
    // 4.2: abaixo de 768 px, uma lista de cartões, sem a tabela.
    act(() => definirLarguraTela(640));
    expect(within(plano).queryByRole('table')).not.toBeInTheDocument();
    const cartoes = within(within(plano).getByRole('list', { name: 'Ações do plano de ação de Horizonte-CE' })).getAllByRole('listitem');
    expect(cartoes.map((c) => c.textContent)).toEqual([
      'AçõesReunião com os diretoresResponsávelGestora de referênciaPrazo15/12/2026',
      'AçõesNova formação dos professoresResponsávelCoordenadorPrazo10/02/2027',
    ]);
  });

  test('um "+ Adicionar ação" a mais não trava o cadastro: a ação em branco sai, ou se remove pelo botão', async () => {
    const user = userEvent.setup();
    renderTelaSemaforo(ROTA);
    const cadastro = await screen.findByRole('region', { name: 'Cadastrar o plano' });
    expect(within(cadastro).queryByRole('button', { name: /^Remover/ })).not.toBeInTheDocument();
    await user.type(within(cadastro).getByLabelText('Data de pactuação com a Secretaria'), '2026-12-04');
    await user.type(within(cadastro).getByLabelText('Ação 1: o que fazer'), 'Reunião com os diretores');
    await user.type(within(cadastro).getByLabelText('Ação 1: Responsável'), 'Gestora de referência');
    await user.type(within(cadastro).getByLabelText('Ação 1: Prazo'), '2026-12-15');
    await user.click(within(cadastro).getByRole('button', { name: '+ Adicionar ação' }));
    await user.click(within(cadastro).getByRole('button', { name: '+ Adicionar ação' }));
    // Remover a 3ª leva o foco à 2ª.
    await user.click(within(cadastro).getByRole('button', { name: 'Remover a ação 3' }));
    expect(within(cadastro).queryByLabelText('Ação 3: o que fazer')).not.toBeInTheDocument();
    expect(within(cadastro).getByLabelText('Ação 2: o que fazer')).toHaveFocus();
    // A 2ª, em branco, sai no cadastro.
    await user.click(within(cadastro).getByRole('button', { name: 'Cadastrar plano' }));
    expect(screen.getByText('Plano cadastrado para Horizonte-CE. A tarefa "Plano de ação pactuado" foi concluída com ele.')).toHaveFocus();
    const plano = screen.getByRole('region', { name: 'Plano de ação · Horizonte-CE' });
    expect(within(within(plano).getByRole('table')).getAllByRole('row').slice(1)).toHaveLength(1);
  });

  test('WCAG 4.1.3: o 2º cadastro seguido também leva o foco ao aviso', async () => {
    const user = userEvent.setup();
    renderTelaSemaforo(ROTA);
    const cadastro = await screen.findByRole('region', { name: 'Cadastrar o plano' });
    const cadastrar = async (acao: string): Promise<void> => {
      const regiao = screen.getByRole('region', { name: /^Cadastrar (o|um novo) plano$/ });
      await user.type(within(regiao).getByLabelText('Data de pactuação com a Secretaria'), '2026-12-04');
      await user.type(within(regiao).getByLabelText('Ação 1: o que fazer'), acao);
      await user.type(within(regiao).getByLabelText('Ação 1: Responsável'), 'Gestora de referência');
      await user.type(within(regiao).getByLabelText('Ação 1: Prazo'), '2026-12-15');
      await user.click(within(regiao).getByRole('button', { name: 'Cadastrar plano' }));
    };
    expect(cadastro).toBeInTheDocument();
    await cadastrar('Reunião com os diretores');
    const aviso = screen.getByText(/^Plano cadastrado para Horizonte-CE/);
    expect(aviso).toHaveFocus();
    await cadastrar('Nova formação dos professores');
    expect(screen.getByText(/^Plano cadastrado para Horizonte-CE/)).toHaveFocus();
  });

  test('a gestora de referência de fora da carteira não cadastra; a da carteira, sim', async () => {
    const telaComo = (gestora: number) =>
      render(
        <MemoryRouter initialEntries={[ROTA]}>
          <PerfilContext.Provider value={{ perfil: perfilPorChave('gestora_referencia'), escolher: () => undefined, gestoraDaDemo: String(gestora), escolherGestora: () => undefined }}>
            <SemaforoDemoProvider dados={DADOS}>
              <Routes>
                <Route path="/integra/semaforo/municipio/:id/plano-acao" element={<PlanoDeAcao />} />
              </Routes>
            </SemaforoDemoProvider>
          </PerfilContext.Provider>
        </MemoryRouter>,
      );
    const outra = DADOS.municipios.find((m) => m.gestora_referencia !== HORIZONTE.gestora_referencia)!.gestora_referencia;
    const { unmount } = telaComo(outra);
    expect(screen.queryByRole('region', { name: 'Cadastrar o plano' })).not.toBeInTheDocument();
    expect(screen.getByText(/^Este município não é da sua carteira/)).toBeInTheDocument();
    unmount();
    telaComo(HORIZONTE.gestora_referencia);
    expect(screen.getByRole('region', { name: 'Cadastrar o plano' })).toBeInTheDocument();
    expect(screen.queryByText(/^Este município não é da sua carteira/)).not.toBeInTheDocument();
  });

  test('decisão de 04/12: sem gestora escolhida, vale a gestora padrão da demonstração (a mesma regra da Ficha)', () => {
    const padrao = gestoraDaDemonstracao(DADOS, null)!.id;
    const deOutra = DADOS.tarefas.find(
      (t) => t.chave === 'plano_acao' && DADOS.municipios.find((m) => m.id === t.municipio)!.gestora_referencia !== padrao,
    )!.municipio;
    render(
      <MemoryRouter initialEntries={[`/integra/semaforo/municipio/${deOutra}/plano-acao`]}>
        <PerfilContext.Provider value={{ perfil: perfilPorChave('gestora_referencia'), escolher: () => undefined, gestoraDaDemo: null, escolherGestora: () => undefined }}>
          <SemaforoDemoProvider dados={DADOS}>
            <Routes>
              <Route path="/integra/semaforo/municipio/:id/plano-acao" element={<PlanoDeAcao />} />
            </Routes>
          </SemaforoDemoProvider>
        </PerfilContext.Provider>
      </MemoryRouter>,
    );
    expect(screen.queryByRole('region', { name: 'Cadastrar o plano' })).not.toBeInTheDocument();
    expect(screen.getByText(/^Este município não é da sua carteira/)).toBeInTheDocument();
  });
});
