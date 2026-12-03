/**
 * Tela 11 · Administração (V3 p. 12; especificação de fidelidade T11-01 a T11-08, N46 e D13): as 5 abas como rotas,
 * as zonas do desenho com o texto exato, a coluna Vermelho que se ajusta sozinha, a conferência ao salvar e o registro
 * nas últimas alterações e na auditoria.
 */
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test } from 'vitest';

import { gerarDadosSemaforo } from '../dados';
import { renderTelaSemaforo } from './telaSemaforo';

const DADOS = gerarDadosSemaforo();
const R = '/integra/semaforo/administracao';

async function abrir(aba = 'parametros'): Promise<void> {
  renderTelaSemaforo(`${R}/${aba}`, DADOS);
  await screen.findByRole('heading', { level: 1 });
}

const abas = () => screen.getByRole('navigation', { name: 'Áreas da administração' });

describe('Tela 11 · Administração', { timeout: 20000 }, () => {
  test('T11-01 e T11-02: cabeçalho do desenho, "Administração" ativo na barra e as 5 abas (N46)', async () => {
    await abrir();
    expect(screen.getByRole('heading', { level: 1, name: 'Administração · parâmetros do Semáforo' })).toBeInTheDocument();
    expect(screen.getByText('Tela 11 · SPE e gestora operacional')).toBeInTheDocument();
    expect(screen.getByText('como ajustar limites e prazos sem reprogramar o sistema?')).toBeInTheDocument();
    const barra = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
    expect(within(barra).getByRole('link', { name: 'Administração' })).toHaveAttribute('aria-current', 'page');
    const links = within(abas()).getAllByRole('link');
    expect(links.map((l) => [l.textContent, l.getAttribute('href')])).toEqual([
      ['Cadastro único (com o ICA)', `${R}/cadastro`],
      ['Parâmetros', `${R}/parametros`],
      ['Modelos de mensagem', `${R}/mensagens`],
      ['Feriados', `${R}/feriados`],
      ['Auditoria', `${R}/auditoria`],
    ]);
    expect(within(abas()).getByRole('link', { name: 'Parâmetros' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByText(/entra no Marco/)).toBeNull();
  });

  test('T11-03 a T11-07: as zonas, as linhas e os textos do desenho', async () => {
    await abrir();
    const zonas = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(zonas).toEqual(expect.arrayContaining(['2Faixas de cor dos indicadores', '3Prazos', '4Regras do Semáforo', '5Vigência e registro']));
    const faixas = screen.getByRole('region', { name: /Faixas de cor dos indicadores/ });
    expect(within(faixas).getAllByRole('columnheader').map((c) => c.textContent)).toEqual([
      'Indicador',
      '● Verde a partir de',
      '● Amarelo a partir de',
      '● Vermelho',
    ]);
    expect(within(faixas).getAllByRole('rowheader').map((c) => c.textContent)).toEqual([
      'Média da pesquisa (escala de 1 a 5) sugestão',
      'NPS (média das notas) sugestão',
      'Cronograma cumprido (%)',
      'Ocorrências no trimestre',
      'Resposta à pesquisa',
    ]);
    expect(within(faixas).getByText('reclamação ou 2+')).toBeInTheDocument();
    expect(within(faixas).getByText('2 ciclos seguidos')).toBeInTheDocument();
    expect(screen.getByLabelText('NPS (média das notas): verde a partir de')).toHaveValue('9,0');

    const prazos = screen.getByRole('region', { name: /Prazos/ });
    expect(within(prazos).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Prazo', 'Valor', 'Contagem']);
    expect(within(prazos).getAllByRole('rowheader').map((c) => c.textContent)).toEqual([
      'Resposta à pesquisa sugestão',
      'Relatório mensal sugestão',
      'Ata da reunião de escuta sugestão',
      'Encaminhamento de ocorrência',
      'Vermelho: contato · reunião · plano · devolutiva',
      'Amarelo: contato com o articulador',
    ]);
    // D13: o prazo do vermelho em 4 campos, cada um com a sua unidade.
    for (const nome of ['do contato', 'da reunião', 'do plano', 'da devolutiva']) {
      expect(within(prazos).getByLabelText(`Vermelho: prazo ${nome}, em dias úteis`)).toBeInTheDocument();
    }

    const regras = screen.getByRole('region', { name: /Regras do Semáforo/ });
    for (const rotulo of ['Ciclos por ano', 'Duração do ciclo (dias)', 'Amarelos que valem vermelho', 'Ciclos limpos para voltar ao verde', 'Janela das ocorrências (meses)']) {
      expect(within(regras).getByLabelText(rotulo)).toBeInTheDocument();
    }
    expect(within(regras).getByLabelText('Ciclos por ano')).toHaveAttribute('readonly');

    const vigencia = screen.getByRole('region', { name: /Vigência e registro/ });
    expect(within(vigencia).getByLabelText('Novos valores valem a partir do')).toHaveDisplayValue('Ciclo 6 · 2026');
    expect(within(vigencia).getByText('Ciclos já publicados não mudam. Toda alteração fica na auditoria.')).toBeInTheDocument();
    expect(within(vigencia).getAllByRole('listitem').map((l) => l.textContent)).toEqual([
      '28/11 · SPE · prazo da pesquisa 7 → 10 dias úteis',
      '14/11 · SPE · feriado estadual incluído',
    ]);
    expect(within(vigencia).getByRole('button', { name: 'Salvar parâmetros' })).toBeInTheDocument();
    // 6 selos "sugestão": média, NPS, pesquisa, relatório, ata e a contagem do vermelho.
    expect(screen.getAllByText('sugestão')).toHaveLength(6);
  });

  test('a coluna Vermelho se ajusta sozinha ao amarelo', async () => {
    await abrir();
    const campo = screen.getByLabelText('Média da pesquisa (escala de 1 a 5): amarelo a partir de');
    expect(screen.getByText('abaixo de 3,0')).toBeInTheDocument();
    await userEvent.clear(campo);
    await userEvent.type(campo, '2,5');
    expect(screen.getByText('abaixo de 2,5')).toBeInTheDocument();
  });

  test('salvar com o amarelo acima do verde: não salva, diz o erro no campo e leva o foco a ele', async () => {
    await abrir();
    const amarelo = screen.getByLabelText('NPS (média das notas): amarelo a partir de');
    await userEvent.clear(amarelo);
    await userEvent.type(amarelo, '9,5');
    // Um erro mais abaixo na tela: o foco vai ao primeiro na ordem da tela, o do NPS.
    const amarelos = screen.getByLabelText('Amarelos que valem vermelho');
    await userEvent.clear(amarelos);
    await userEvent.type(amarelos, '9');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar parâmetros' }));
    expect(amarelo).toHaveAttribute('aria-invalid', 'true');
    expect(amarelo).toHaveAccessibleDescription('O amarelo precisa ficar abaixo do verde (9,0).');
    expect(amarelos).toHaveAccessibleDescription('Use um número inteiro de 2 a 5 (são 5 indicadores).');
    expect(amarelo).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent('Não salvou: 2 campos precisam de correção.');
  });

  test('salvar registra nas últimas alterações e na auditoria, e o valor vale nas outras telas', async () => {
    await abrir();
    const ciclos = screen.getByLabelText('Ciclos limpos para voltar ao verde');
    await userEvent.clear(ciclos);
    await userEvent.type(ciclos, '3');
    const meta = screen.getByLabelText('Encaminhamento de ocorrência: prazo, em horas corridas');
    await userEvent.clear(meta);
    await userEvent.type(meta, '24');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar parâmetros' }));
    expect(screen.getByRole('status')).toHaveTextContent('Parâmetros salvos: valem a partir do Ciclo 6 · 2026.');
    const vigencia = screen.getByRole('region', { name: /Vigência e registro/ });
    expect(within(vigencia).getAllByRole('listitem').map((l) => l.textContent).slice(0, 2)).toEqual([
      '07/12 · SPE · prazo de encaminhamento da ocorrência 48 → 24 horas corridas',
      '07/12 · SPE · ciclos limpos para voltar ao verde 2 → 3',
    ]);

    // Salvar de novo sem mudar nada não cria linha.
    await userEvent.click(screen.getByRole('button', { name: 'Salvar parâmetros' }));
    expect(screen.getByRole('status')).toHaveTextContent('Nada mudou: os valores são os que já valem.');

    await userEvent.click(within(abas()).getByRole('link', { name: 'Auditoria' }));
    await screen.findByRole('heading', { level: 1, name: 'Administração · auditoria' });
    expect(screen.getAllByText('07/12/2026')).toHaveLength(2);
    expect(screen.getByText('ciclos limpos para voltar ao verde')).toBeInTheDocument();

    // A mensagem do alerta de ocorrência lê a meta nova.
    await userEvent.click(within(abas()).getByRole('link', { name: 'Modelos de mensagem' }));
    await screen.findByRole('heading', { level: 1, name: 'Administração · modelos de mensagem' });
    expect(screen.getByText('Nova ocorrência de {município} ({tipo}). Encaminhe em até 24 h: {link}')).toBeInTheDocument();
  });

  test('T11-08: as 4 abas sem desenho, no padrão de tabela', async () => {
    await abrir('cadastro');
    expect(screen.getByRole('heading', { level: 1, name: 'Administração · cadastro único (com o ICA)' })).toBeInTheDocument();
    expect(within(abas()).getByRole('link', { name: 'Cadastro único (com o ICA)' })).toHaveAttribute('aria-current', 'page');
    const primeiro = DADOS.municipios[0]!;
    // L5: o nome do município abre a Ficha.
    expect(screen.getByRole('link', { name: `${primeiro.nome}-${primeiro.uf}` })).toHaveAttribute('href', `/integra/semaforo/municipio/${primeiro.id}`);

    await userEvent.click(within(abas()).getByRole('link', { name: 'Feriados' }));
    await screen.findByRole('heading', { level: 1, name: 'Administração · feriados' });
    expect(screen.getAllByText('Data Magna do Ceará')).toHaveLength(2);
    expect(screen.getByText('25/03/2027')).toBeInTheDocument();
  });
});
