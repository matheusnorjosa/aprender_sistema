/**
 * As telas do coordenador do PR L1 (Interfaces v4; adendo de 03/12 da especificação de fidelidade): a Tela 7.1 (Painel
 * do ciclo, T7.1-01 a T7.1-08), a Tela 7.3 (Relatório do ciclo, T7.3-01 a T7.3-08), "Resultados dos meus municípios"
 * (X-05, com as devolutivas da D21) e "Registros do ciclo" (X-08).
 */
import type { JSX, ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test } from 'vitest';

import { cicloDaData, periodoDoCiclo } from '../calendario';
import { coordenadorDaDemonstracao, municipiosDoCoordenador } from '../cicloDoCoordenador';
import { gerarDadosSemaforo, type DadosSemaforo } from '../dados';
import { DIA_DO_DESENHO } from '../diaDoDesenho';
import ResultadosDoCoordenador from '../ResultadosDoCoordenador';
import { SemaforoDemoProvider, useSemaforoDemo } from '../SemaforoDemoContext';
import { voltarNoTempo } from '../voltarNoTempo';
import { renderTelaSemaforo } from './telaSemaforo';

const R = '/integra/semaforo';
const DADOS = gerarDadosSemaforo();
const EU = coordenadorDaDemonstracao(DADOS);
const MEUS = municipiosDoCoordenador(DADOS, EU);
const CICLO = DADOS.ciclo_atual;
const { inicio, fim } = periodoDoCiclo(CICLO);

/** Os dados com a 1ª formação do coordenador no ciclo sem registro: ela fica "não realizada" na 7.3. */
function comFormacaoNaoFeita(): { dados: DadosSemaforo; acao: number; municipio: number } {
  const registro = DADOS.registros.find((r) => r.coordenador === EU && r.familia === 'A' && r.data >= inicio && r.data <= fim)!;
  const acoes_plano = DADOS.acoes_plano.map((a) => (a.id === registro.acao_plano ? { ...a, situacao: 'atrasada' as const } : a));
  return { dados: { ...DADOS, registros: DADOS.registros.filter((r) => r !== registro), acoes_plano }, acao: registro.acao_plano, municipio: registro.municipio };
}

describe('Tela 7.1 · Painel do ciclo do coordenador (i4 p09)', { timeout: 30000 }, () => {
  test('T7.1-01 e T7.1-02: cabeçalho literal, "Meu ciclo" ativo e o dia do ciclo com as datas e o prazo do relatório', async () => {
    renderTelaSemaforo(`${R}/coordenador`, DADOS);
    const h1 = await screen.findByRole('heading', { level: 1, name: 'Painel do ciclo do coordenador' });
    expect(h1.previousElementSibling).toHaveTextContent('Tela 7.1 · Coordenador pedagógico · Proposta potencializada');
    // D25: sem selo de sugestão nas telas 7.x.
    expect(screen.queryByText(/sugestão/i)).toBeNull();
    const nav = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
    expect(within(nav).getByRole('link', { name: 'Meu ciclo' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', { level: 2, name: 'Ciclo 4 · 2026 · dia 49 de 75' })).toBeInTheDocument();
    expect(screen.getByText(/^20\/10 a 02\/01 · hoje, 07\/12 · relatório do ciclo até 08\/01 \(5º dia útil após o fim\)$/)).toBeInTheDocument();
    expect(screen.getByText('metade · revisar prévia')).toBeInTheDocument();
    expect(screen.getByText('faltam 26 dias')).toBeInTheDocument();
  });

  test('T7.1-03 a T7.1-07: as 6 zonas, na ordem, e a legenda das famílias', async () => {
    renderTelaSemaforo(`${R}/coordenador`, DADOS);
    await screen.findByRole('heading', { level: 1 });
    // O nome de cada título é só o título: a ajuda cinza fica ao lado, fora do h2.
    const titulos = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(titulos.slice(0, 6)).toEqual([
      'Ciclo 4 · 2026 · dia 49 de 75',
      '2Prévia do Indicador 3 · se o ciclo fechasse hoje',
      '3Próximas ações',
      '4Cartões em etapas',
      '5Pendências',
      '6Relatório do ciclo · montando sozinho',
    ]);
    expect(screen.getByText('formações + visitas realizadas ÷ previstas no ciclo')).toBeInTheDocument();
    expect(screen.getByText('geradas do Plano de Ação, pela ordem do prazo')).toBeInTheDocument();
    const legenda = screen.getByRole('region', { name: 'Famílias de registro' });
    // A letra do selo fica fora do nome lido; o texto diz a família.
    expect(within(legenda).getAllByRole('listitem').map((l) => l.textContent?.slice(1))).toEqual([
      'A: Formação',
      'B: Feedback da equipe técnica',
      'C: Acompanhamento de sala',
      'D: Avaliação',
      'E: Articulação com a SME',
    ]);
  });

  test('T7.1-03: um cartão por município com formação ou visita no ciclo, com a cor, o número escrito e o "Falta:"', async () => {
    renderTelaSemaforo(`${R}/coordenador`, DADOS);
    const zona = await screen.findByRole('region', { name: /^Prévia do Indicador 3/ });
    const cartoes = within(zona).getAllByRole('listitem');
    expect(cartoes.length).toBeGreaterThan(0);
    for (const c of cartoes) {
      expect(c).toHaveTextContent(/\d+%\d+ de \d+ realizadas?/);
      expect(c).toHaveTextContent(/(Verde|Amarelo|Vermelho)/);
      expect(c).toHaveTextContent(/Falta: |Nada falta/);
    }
    // D5: os nomes dos municípios não são link para a Ficha.
    expect(screen.queryAllByRole('link').filter((l) => /\/municipio\//.test(l.getAttribute('href') ?? ''))).toHaveLength(0);
  });

  test('T7.1-03: a formação que não aconteceu deixa a prévia vermelha e aparece em "Falta:", com o prazo vencido', async () => {
    const { dados, municipio } = comFormacaoNaoFeita();
    renderTelaSemaforo(`${R}/coordenador`, dados);
    const zona = await screen.findByRole('region', { name: /^Prévia do Indicador 3/ });
    const nome = MEUS.find((m) => m.id === municipio)!.nome;
    const cartao = within(zona).getAllByRole('listitem').find((c) => c.textContent?.includes(nome))!;
    expect(cartao).toHaveTextContent('Vermelho');
    expect(cartao).toHaveTextContent(/Falta: .*formação.*, prazo vencido em \d{2}\/\d{2}/);
  });

  test('T7.1-04 (N49): cada ação tem a família, a situação e o "Registrar" que leva à 7.2 com a ação', async () => {
    renderTelaSemaforo(`${R}/coordenador`, voltarNoTempo(DADOS, '2026-09-15'));
    const zona = await screen.findByRole('region', { name: /^Próximas ações/ });
    const linhas = within(zona).getAllByRole('listitem');
    expect(linhas.length).toBeGreaterThan(0);
    for (const l of linhas) {
      expect(within(l).getByRole('img', { name: /^Família [A-E], / })).toBeInTheDocument();
      expect(l).toHaveTextContent(/(atrasada|atenção|no prazo)/);
      const registrar = within(l).getByRole('link', { name: /^Registrar: / });
      expect(registrar.getAttribute('href')).toMatch(/^\/integra\/semaforo\/coordenador\/registrar\?acao=\d+$/);
    }
  });

  test('T7.1-05: os cartões em etapas mostram a etapa feita, a de agora e a seguinte; D20 na inserção', async () => {
    // Em 25/09, a avaliação já foi aplicada e a inserção é a etapa de agora (a do professor(a) da rede).
    renderTelaSemaforo(`${R}/coordenador`, voltarNoTempo(DADOS, '2026-09-25'));
    const zona = await screen.findByRole('region', { name: 'Cartões em etapas' });
    const cartoes = [...(zona.querySelector(':scope > ul')?.children ?? [])] as HTMLElement[];
    expect(cartoes.length).toBeGreaterThan(0);
    for (const c of cartoes) {
      const etapas = within(c).getAllByRole('listitem').map((e) => e.textContent ?? '');
      expect(etapas).toHaveLength(3);
      expect(etapas.join(' ')).toMatch(/etapa de agora/);
    }
    const insercao = cartoes.find((c) => within(c).getAllByRole('listitem')[1]?.textContent?.includes('Inserção · prof. da rede, etapa de agora'));
    expect(insercao).toBeDefined();
    expect(insercao).toHaveTextContent('aguarda professor(a) da rede');
    expect(insercao).toHaveTextContent('Inserção até 20 dias úteis após a consolidação');
  });

  test('faixa da demonstração: "Ver o ciclo em 15/09" mostra a 7.1 no dia do desenho, com cartões e prévias abaixo de 90%', async () => {
    const user = userEvent.setup();
    renderTelaSemaforo(`${R}/coordenador`, DADOS);
    const caixa = await screen.findByRole('checkbox', { name: 'Ver o ciclo em 15/09 (dia 41 do Ciclo 3 · 2026, como no desenho)' });
    expect(caixa).not.toBeChecked();
    // Em 07/12, tudo o que estava previsto até ontem foi feito: 100% e nenhum cartão (por isso a caixa existe).
    expect(screen.getByText('Nenhum acompanhamento ou avaliação em andamento.')).toBeInTheDocument();
    await user.click(caixa);
    expect(caixa).toBeChecked();
    expect(screen.getByRole('heading', { level: 2, name: 'Ciclo 3 · 2026 · dia 41 de 75' })).toBeInTheDocument();
    expect(screen.getByText(/^06\/08 a 19\/10 · hoje, 15\/09 · /)).toBeInTheDocument();
    const previa = screen.getByRole('region', { name: /^Prévia do Indicador 3/ });
    expect(within(previa).getAllByText(/^(Vermelho|Amarelo)$/).length).toBeGreaterThan(0);
    expect(previa).toHaveTextContent(/Falta: .*, prevista para \d{2}\/\d{2}/);
    // A reprogramação que só veio no relatório de 21/10 não aparece em 15/09: nenhum "Falta:" passa do fim do ciclo (19/10).
    for (const [, d, m] of (previa.textContent ?? '').matchAll(/prevista para (\d{2})\/(\d{2})/g)) expect(`2026-${m}-${d}` <= '2026-10-19', `${d}/${m}`).toBe(true);
    // A troca da tela inteira é anunciada a quem usa leitor de tela.
    expect(screen.getByRole('status')).toHaveTextContent('Mostrando o ciclo como estava em 15/09.');
    const cartoes = screen.getByRole('region', { name: 'Cartões em etapas' });
    expect(within(cartoes).getAllByRole('img', { name: /^Família C, / }).length).toBeGreaterThan(0);
    expect(within(cartoes).getAllByRole('img', { name: /^Família D, / }).length).toBeGreaterThan(0);
    const acoes = screen.getByRole('region', { name: 'Próximas ações' });
    for (const f of ['A', 'B', 'C', 'D']) expect(within(acoes).getAllByRole('img', { name: new RegExp(`^Família ${f}, `) }).length).toBeGreaterThan(0);
    await user.click(caixa);
    expect(screen.getByRole('heading', { level: 2, name: 'Ciclo 4 · 2026 · dia 49 de 75' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Mostrando o ciclo de hoje.');
  });

  test('no dia do desenho, o menu leva o dia: "Relatório do ciclo" abre o Ciclo 3, e não o de hoje', async () => {
    const user = userEvent.setup();
    renderTelaSemaforo(`${R}/coordenador?dia=${DIA_DO_DESENHO}`, DADOS);
    await screen.findByRole('heading', { level: 2, name: 'Ciclo 3 · 2026 · dia 41 de 75' });
    const nav = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
    expect(within(nav).getByRole('link', { name: 'Meu ciclo' })).toHaveAttribute('href', `${R}/coordenador?dia=${DIA_DO_DESENHO}`);
    expect(within(nav).getByRole('link', { name: 'Resultados dos meus municípios' })).toHaveAttribute('href', `${R}/coordenador/resultados`);
    await user.click(within(nav).getByRole('link', { name: 'Relatório do ciclo' }));
    expect(await screen.findByRole('heading', { level: 2, name: 'Relatório do Ciclo 3 · 2026' })).toBeInTheDocument();
  });

  test('T7.1-07: o "Conferir e enviar" desabilitado é o verde-claro do desenho, com o motivo na descrição', async () => {
    renderTelaSemaforo(`${R}/coordenador`, DADOS);
    expect(await screen.findByRole('button', { name: 'Conferir e enviar' })).toHaveStyle({ background: '#a7dcb8', color: '#fff' });
  });

  test('T7.1-07 (N50): "Conferir e enviar" fica desabilitado até o fim do ciclo, com o motivo em texto', async () => {
    renderTelaSemaforo(`${R}/coordenador`, DADOS);
    const botao = await screen.findByRole('button', { name: 'Conferir e enviar' });
    expect(botao).toBeDisabled();
    expect(botao).toHaveAccessibleDescription('Abre para conferência em 02/01.');
    expect(screen.getByText(/^\d+ de \d+ formações e visitas previstas já registradas\./)).toBeInTheDocument();
  });

  test('T7.1-07: no fim do ciclo, "Conferir e enviar" é o link para a 7.3', async () => {
    renderTelaSemaforo(`${R}/coordenador`, { ...DADOS, data_referencia: fim });
    expect(await screen.findByRole('link', { name: 'Conferir e enviar' })).toHaveAttribute('href', `${R}/coordenador/relatorio`);
  });

  test('D19: o formador vê o mesmo ciclo só com as ações que conduz (A e C), sem pendências e sem relatório', async () => {
    const user = userEvent.setup();
    renderTelaSemaforo(`${R}/coordenador`, voltarNoTempo(DADOS, DIA_DO_DESENHO));
    await screen.findByRole('heading', { level: 1 });
    await user.selectOptions(screen.getByLabelText('Ver como'), 'formador');
    await user.click(screen.getByRole('button', { name: 'Abrir' }));
    await user.click(within(screen.getByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: 'Meu ciclo' }));
    const zona = await screen.findByRole('region', { name: /^Próximas ações/ });
    const nomes = within(zona).getAllByRole('link', { name: /^Registrar: / }).map((l) => l.textContent ?? '');
    expect(nomes.length).toBeGreaterThan(0);
    for (const img of within(zona).queryAllByRole('img')) expect(img).toHaveAccessibleName(/^Família [AC], /);
    // T7.2-06: a compilação é a etapa do formador; o relatório ao município é do coordenador.
    expect(nomes.some((n) => /compilação/.test(n))).toBe(true);
    expect(nomes.some((n) => /relatório ao município/.test(n))).toBe(false);
    expect(screen.queryByRole('region', { name: 'Pendências' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Conferir e enviar' })).toBeNull();
    expect(screen.getByText('Formador', { selector: '.sem-selo span' })).toBeInTheDocument();
    // O "Como ler" dele para na zona 4: as Pendências e o Relatório do ciclo não estão na tela.
    const comoLer = screen.getByText('Cartões em etapas:').closest('ol, ul')!;
    expect(comoLer).not.toHaveTextContent('Pendências:');
    expect(comoLer).not.toHaveTextContent('Relatório do ciclo:');
  });
});

describe('Tela 7.3 · Relatório do ciclo: conferir e enviar (i4 p11)', { timeout: 30000 }, () => {
  test('T7.3-01 a T7.3-03: cabeçalho, Z1 com o prazo e o rascunho, e o resumo por município com o Total', async () => {
    renderTelaSemaforo(`${R}/coordenador/relatorio`, DADOS);
    const h1 = await screen.findByRole('heading', { level: 1, name: 'Relatório do ciclo: conferir e enviar' });
    expect(h1.previousElementSibling).toHaveTextContent('Tela 7.3 · Coordenador pedagógico · Fim do ciclo');
    expect(within(screen.getByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: 'Relatório do ciclo' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Relatório do Ciclo 4 · 2026' })).toBeInTheDocument();
    expect(screen.getByText(/^20\/10 a 02\/01 · montado automaticamente a partir de \d+ registros?$/)).toBeInTheDocument();
    expect(screen.getByText(/^Enviar até 08\/01 · faltam \d+ dias úteis$/)).toBeInTheDocument();
    expect(screen.getByText('Rascunho do sistema')).toBeInTheDocument();
    const tabela = screen.getByRole('table');
    expect(within(tabela).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(
      expect.arrayContaining(['Município', 'Formações', 'Visitas', 'Frequência', 'Avaliações aplicadas', 'Ocorrências', 'Indicador 3']),
    );
    const linhas = within(tabela).getAllByRole('row').slice(1);
    expect(linhas).toHaveLength(MEUS.length + 1);
    expect(linhas.at(-1)).toHaveTextContent(/^Total/);
    expect(linhas.at(-1)).toHaveTextContent(/\d+ de \d+/);
  });

  test('N56: os números de formações e visitas de cada município levam aos registros dele; os do Total e o "0 / 0", não', async () => {
    renderTelaSemaforo(`${R}/coordenador/relatorio`, DADOS);
    const tabela = await screen.findByRole('table');
    const [primeiro] = MEUS;
    // WCAG 2.5.3: o nome do link começa pelo número que se vê ("3 / 3"); o resto é só para o leitor de tela.
    const formacoes = within(tabela).getByRole('link', { name: new RegExp(`^\\d+ / \\d+: Formações em ${primeiro!.nome}`) });
    expect(formacoes).toHaveAttribute('href', `${R}/coordenador/registros?municipio=${primeiro!.id}&familia=A`);
    expect(formacoes).toHaveAccessibleName(new RegExp(`Formações em ${primeiro!.nome}.*, previstas / realizadas\\. Ver os registros$`));
    // Em 07/12 nenhum município tem visita no Ciclo 4: o "0 / 0" fica em texto, sem levar a uma lista vazia.
    expect(within(tabela).queryAllByRole('link', { name: /Visitas em/ })).toHaveLength(0);
    expect(within(tabela).getAllByText('0 / 0').length).toBeGreaterThan(0);
    expect(within(within(tabela).getAllByRole('row').at(-1)!).queryAllByRole('link')).toHaveLength(0);
  });

  test('N56 no dia do desenho: a visita tem link, e o link leva os registros daquele dia', async () => {
    renderTelaSemaforo(`${R}/coordenador/relatorio?dia=${DIA_DO_DESENHO}`, DADOS);
    expect(await screen.findByRole('heading', { level: 2, name: 'Relatório do Ciclo 3 · 2026' })).toBeInTheDocument();
    const visita = within(screen.getByRole('table')).getAllByRole('link', { name: /Visitas em/ })[0]!;
    expect(visita.getAttribute('href')).toMatch(new RegExp(`familia=C&i3=1&dia=${DIA_DO_DESENHO}$`));
    expect(screen.getByRole('link', { name: /^ver os \d+ registros do ciclo$/ })).toHaveAttribute('href', `${R}/coordenador/registros?dia=${DIA_DO_DESENHO}`);
  });

  test('T7.3-05 a T7.3-07 (N57): de onde vêm os números, o "ver os N registros" e o que acontece depois', async () => {
    renderTelaSemaforo(`${R}/coordenador/relatorio`, DADOS);
    expect(await screen.findByRole('link', { name: /^ver os \d+ registros do ciclo$/ })).toHaveAttribute('href', `${R}/coordenador/registros`);
    const depois = screen.getByRole('region', { name: 'O que acontece depois' });
    expect(within(depois).getAllByRole('listitem').map((l) => l.textContent)).toEqual([
      'O relatório entra na consolidação do ciclo.',
      'A gestora de referência pode confirmar ou corrigir o cronograma na escuta; vale o confirmado.',
      'O Indicador 3 vai para o Comitê, junto com os outros quatro indicadores.',
    ]);
  });

  test('T7.3-06: antes do fim do ciclo, o envio fica desabilitado com o motivo', async () => {
    renderTelaSemaforo(`${R}/coordenador/relatorio`, DADOS);
    const enviar = await screen.findByRole('button', { name: 'Enviar relatório do ciclo' });
    expect(enviar).toBeDisabled();
    expect(enviar).toHaveAccessibleDescription('O envio abre no fim do ciclo, em 02/01/2027.');
  });

  test('T7.3-04, T7.3-06 e N58 (D24): justificar, reprogramar, confirmar e enviar; o envio grava e reprograma', async () => {
    const user = userEvent.setup();
    const { dados } = comFormacaoNaoFeita();
    renderTelaSemaforo(`${R}/coordenador/relatorio?simular=fim`, dados);
    const z3 = await screen.findByRole('region', { name: 'Não realizado: uma frase por atividade' });
    expect(within(z3).getByText(/^prazo \d{2}\/\d{2}$/)).toBeInTheDocument();
    const enviar = screen.getByRole('button', { name: 'Enviar relatório do ciclo' });
    expect(enviar).toBeDisabled();
    expect(enviar).toHaveAccessibleDescription(/marque as duas confirmações e escreva a justificativa/);

    await user.type(within(z3).getByRole('textbox', { name: /Justificativa/ }), 'A Secretaria suspendeu a formação na semana.');
    const novaData = within(z3).getByLabelText('Nova data (reprogramação)');
    // E-5: entre o fim do Ciclo 4 (02/01) e o Ciclo 1 seguinte não há ciclo; a data vai para o seguinte.
    fireEvent.change(novaData, { target: { value: '2027-01-12' } });
    expect(within(z3).getByText(`entra no Ciclo ${cicloDaData('2027-01-12').split('.')[1]} · 2027`)).toBeInTheDocument();
    fireEvent.change(novaData, { target: { value: '2027-03-15' } });
    expect(within(z3).getByText('entra no Ciclo 1 · 2027')).toBeInTheDocument();
    await user.click(screen.getByLabelText('Conferi os números com os meus registros'));
    expect(enviar).toBeDisabled();
    await user.click(screen.getByLabelText('Justifiquei tudo o que não foi realizado'));
    expect(enviar).toBeEnabled();
    await user.click(enviar);

    const aviso = await screen.findByText('Relatório do Ciclo 4 · 2026 enviado em 07/12/2026.');
    // WCAG 2.4.3: o botão sumiu; o foco vai para o aviso, e não para o topo da página.
    expect(aviso).toHaveFocus();
    // A confirmação aparece uma vez só.
    expect(screen.queryByText('Enviado em 07/12/2026.')).toBeNull();
    expect(screen.getByText('enviado')).toBeInTheDocument();
    expect(within(z3).getByText(/A Secretaria suspendeu a formação na semana\. Nova data: 15\/03\/2027 · entra no Ciclo 1 · 2027\./)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enviar relatório do ciclo' })).toBeNull();

    // T7.1-07: depois do envio, a 7.1 diz que foi enviado e não oferece mais "Conferir e enviar".
    await user.click(within(screen.getByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: 'Meu ciclo' }));
    const relatorio = await screen.findByRole('region', { name: /^Relatório do ciclo/ });
    expect(within(relatorio).getByText('enviado')).toBeInTheDocument();
    expect(relatorio).toHaveTextContent('Enviado em 07/12. Só a gestora pedagógica reabre.');
    expect(within(relatorio).getByRole('link', { name: 'Ver o relatório' })).toHaveAttribute('href', `${R}/coordenador/relatorio`);
    expect(screen.queryByRole('button', { name: 'Conferir e enviar' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Conferir e enviar' })).toBeNull();
    // D24: a nova data é do ciclo seguinte; no "Falta:" deste ciclo vale o prazo dele, como na 7.3.
    const previa = screen.getByRole('region', { name: /^Prévia do Indicador 3/ });
    expect(previa).not.toHaveTextContent('15/03');
    expect(previa).toHaveTextContent(/Falta: .*formação.*, prazo vencido em \d{2}\/\d{2}/);
  });

  test('T7.3-04 (WCAG 1.3.1 e 3.3.1): os campos de cada atividade dizem o município e a ação; a nova data começa amanhã', async () => {
    const user = userEvent.setup();
    const { dados, municipio } = comFormacaoNaoFeita();
    renderTelaSemaforo(`${R}/coordenador/relatorio?simular=fim`, dados);
    const z3 = await screen.findByRole('region', { name: 'Não realizado: uma frase por atividade' });
    const nome = MEUS.find((m) => m.id === municipio)!.nome;
    const texto = within(z3).getByRole('textbox', { name: /Justificativa/ });
    expect(texto).toHaveAccessibleDescription(new RegExp(`${nome}.*formação.*prazo \\d{2}/\\d{2}`));
    const data = within(z3).getByLabelText('Nova data (reprogramação)');
    expect(data).toHaveAccessibleDescription(new RegExp(`^${nome}.*opcional; a nova data entra no ciclo dela$`));
    // i4 p11: a nova data já entra no ciclo seguinte; o campo começa no dia depois do fim do ciclo (02/01).
    expect(data).toHaveAttribute('min', '2027-01-03');
    expect(texto).toHaveAttribute('aria-invalid', 'false');
    expect(within(z3).queryByText('Escreva a justificativa desta atividade.')).toBeNull();
    await user.click(screen.getByLabelText('Conferi os números com os meus registros'));
    await user.click(screen.getByLabelText('Justifiquei tudo o que não foi realizado'));
    expect(texto).toHaveAttribute('aria-invalid', 'true');
    // WCAG 3.3.1 e 1.4.1: quem enxerga também vê qual campo falta, em texto ao lado dele.
    expect(within(z3).getByText('Escreva a justificativa desta atividade.')).toBeVisible();
    expect(texto).toHaveAccessibleDescription(/Escreva a justificativa desta atividade\.$/);
    // i4 p11: a bolinha da Z3 é âmbar, com o número escuro (o branco no âmbar não chega a 4,5:1).
    const bolinha = within(z3).getByText('3');
    expect(bolinha).toHaveStyle({ background: '#e3a008', color: '#1f1f1f' });
  });

  test('T7.3-04 e T7.3-06: com "Simular o fim do ciclo", a prevista de hoje até o fim também tem de ser justificada', async () => {
    // Em 01/12, a 7ª formação (03/12) ainda não aconteceu; no fim do ciclo, ela entra no não realizado.
    const user = userEvent.setup();
    renderTelaSemaforo(`${R}/coordenador/relatorio?simular=fim`, voltarNoTempo(DADOS, '2026-12-01'));
    const z3 = await screen.findByRole('region', { name: 'Não realizado: uma frase por atividade' });
    expect(z3).not.toHaveTextContent('Nada a justificar');
    expect(within(z3).getAllByText(/^prazo 03\/12$/).length).toBeGreaterThan(0);
    await user.click(screen.getByLabelText('Conferi os números com os meus registros'));
    await user.click(screen.getByLabelText('Justifiquei tudo o que não foi realizado'));
    const enviar = screen.getByRole('button', { name: 'Enviar relatório do ciclo' });
    expect(enviar).toBeDisabled();
    for (const campo of within(z3).getAllByRole('textbox', { name: /Justificativa/ })) await user.type(campo, 'A formação passou para janeiro.');
    expect(enviar).toBeEnabled();
  });

  test('no dia do desenho, a 7.3 mostra o ciclo de então e não deixa enviar', async () => {
    renderTelaSemaforo(`${R}/coordenador/relatorio?dia=${DIA_DO_DESENHO}&simular=fim`, DADOS);
    expect(await screen.findByRole('heading', { level: 2, name: 'Relatório do Ciclo 3 · 2026' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /^Ver o ciclo em 15\/09/ })).toBeChecked();
    const z3 = screen.getByRole('region', { name: 'Não realizado: uma frase por atividade' });
    expect(within(z3).getAllByRole('textbox', { name: /Justificativa/ }).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Enviar relatório do ciclo' })).toHaveAccessibleDescription(
      'Em 15/09, a tela só mostra como era: desmarque "Ver o ciclo em 15/09" para enviar.',
    );
    // WCAG 3.3.2: a caixa de cima não promete o envio que a de baixo bloqueia.
    expect(screen.getByText(/Marque para ver a conferência como no fim do ciclo; para enviar, desmarque "Ver o ciclo em 15\/09"\./)).toBeInTheDocument();
    expect(screen.queryByText(/Marque para conferir e enviar o relatório antes disso/)).toBeNull();
    // i4 p11 Z4: a amostra mistura formações e visita (até 2 e 1), e não três linhas da mesma ação.
    const z4 = screen.getByRole('region', { name: 'De onde vêm os números' });
    const amostra = within(z4).getAllByRole('listitem').map((l) => l.textContent ?? '');
    expect(amostra.some((t) => /formação/.test(t))).toBe(true);
    expect(amostra.some((t) => /acompanhamento/.test(t))).toBe(true);
  });

  test('N56: o número de visitas abre só as visitas, as que contam no Indicador 3', async () => {
    const user = userEvent.setup();
    renderTelaSemaforo(`${R}/coordenador/relatorio?dia=${DIA_DO_DESENHO}`, DADOS);
    const tabela = await screen.findByRole('table');
    const visita = within(tabela).getAllByRole('link', { name: /Visitas em/ })[0]!;
    expect(visita.getAttribute('href')).toContain('i3=1');
    const realizadas = Number(/^\d+ \/ (\d+)/.exec(visita.textContent ?? '')![1]);
    await user.click(visita);
    await screen.findByRole('heading', { level: 1, name: 'Registros do ciclo' });
    const linhas = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(linhas).toHaveLength(realizadas);
  });

  test('N58 (D24): a ação reprogramada no envio deixa de estar "atrasada"', () => {
    const { dados, acao } = comFormacaoNaoFeita();
    const wrapper = ({ children }: { children: ReactNode }): JSX.Element => <SemaforoDemoProvider dados={dados}>{children}</SemaforoDemoProvider>;
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    expect(result.current.dados.acoes_plano.find((a) => a.id === acao)?.situacao).toBe('atrasada');
    act(() => {
      expect(result.current.enviarRelatorioCiclo(EU, CICLO, [{ acao_plano: acao, texto: 'Reprogramada.', nova_data: '2027-03-15' }])).toEqual({ ok: true });
    });
    expect(result.current.dados.acoes_plano.find((a) => a.id === acao)).toMatchObject({ reprogramada_para: '2027-03-15', situacao: 'no_prazo' });
  });
});

describe('Resultados dos meus municípios (X-05, D21) e Registros do ciclo (X-08)', { timeout: 30000 }, () => {
  test('X-05: as seis barras com os rótulos, o NPS médio e a caixa de confidencialidade; sem desenho no PDF; a cor com o nome', async () => {
    renderTelaSemaforo(`${R}/coordenador/resultados`, DADOS);
    const h1 = await screen.findByRole('heading', { level: 1, name: 'Resultados dos meus municípios' });
    expect(h1.previousElementSibling).toHaveTextContent('Sem desenho no PDF');
    expect(within(screen.getByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: 'Resultados dos meus municípios' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    const zona = screen.getByRole('region', { name: 'Como meus municípios avaliam' });
    expect(zona).toHaveTextContent('Resultado agregado do Ciclo 3 · 2026 · escala de 1 a 4');
    const respostas = DADOS.respostas.filter((r) => MEUS.some((m) => m.id === r.municipio) && r.ciclo === '2026.3' && r.no_prazo);
    expect(respostas.length).toBeGreaterThanOrEqual(3);
    // WCAG 1.4.1: cada barra diz a cor por escrito, para quem não a vê.
    expect(within(zona).getAllByRole('listitem').map((l) => l.textContent?.replace(/\d,\d{2} · (Verde|Amarelo|Vermelho)$/, ''))).toEqual([
      'Cumprimento do cronograma',
      'Qualidade das formações',
      'Presença e comunicação',
      'Apoio nas avaliações',
      'Uso das coleções',
      'Avanço nas aprendizagens',
    ]);
    expect(zona).toHaveTextContent(/NPS médio\d+,\d{2} · (Verde|Amarelo|Vermelho)/);
    expect(zona).toHaveTextContent('Sem identificação dos respondentes e sem o registro do momento reservado.');
  });

  test('pergunta 20: com menos de 3 respostas, nada do agregado aparece', async () => {
    const poucas = DADOS.respostas.filter((r) => !(MEUS.some((m) => m.id === r.municipio) && r.ciclo === '2026.3')).concat(
      DADOS.respostas.filter((r) => MEUS.some((m) => m.id === r.municipio) && r.ciclo === '2026.3' && r.no_prazo).slice(0, 2),
    );
    renderTelaSemaforo(`${R}/coordenador/resultados`, { ...DADOS, respostas: poucas });
    const zona = await screen.findByRole('region', { name: 'Como meus municípios avaliam' });
    expect(zona).toHaveTextContent('Ainda não há respostas suficientes para mostrar sem identificar quem respondeu');
    expect(zona).not.toHaveTextContent('NPS médio');
    expect(within(zona).queryAllByRole('listitem')).toHaveLength(0);
  });

  test('D21 e X-07: a observação feita na Tela 6 para ele aparece com o texto da devolutiva; a de outro coordenador do mesmo município, não', async () => {
    const user = userEvent.setup();
    // Um município do coordenador com outro coordenador também.
    const dividido = MEUS.find((m) => m.projetos.some((p) => p.coordenador !== null && p.coordenador !== EU));
    const outro = dividido?.projetos.find((p) => p.coordenador !== null && p.coordenador !== EU)?.coordenador ?? EU + 1;
    const municipio = dividido ?? MEUS[0]!;
    const nova = (coordenador: number, devolutiva: string) => ({
      coordenador,
      municipio: municipio.id,
      data: '2026-12-04',
      formacao: 'Leitura compartilhada',
      quem_conduziu: 'coordenador' as const,
      roteiro: [],
      pontos_fortes: '',
      aspectos_a_melhorar: '',
      devolutiva,
      enviar_pdi: false,
    });
    function Tela6(): JSX.Element {
      const { registrarObservacao } = useSemaforoDemo();
      const desde = periodoDoCiclo(CICLO).inicio;
      return (
        <>
          <button type="button" onClick={() => registrarObservacao(nova(EU, 'Boa condução, com a turma toda participando.'), desde)}>
            Para ele
          </button>
          <button type="button" onClick={() => registrarObservacao(nova(outro, 'Texto para o outro coordenador.'), desde)}>
            Para o outro
          </button>
          <button type="button" onClick={() => registrarObservacao({ ...nova(EU, 'A do ano passado.'), data: '2025-10-21' }, '2025-01-01')}>
            Do ano passado
          </button>
        </>
      );
    }
    render(
      <MemoryRouter>
        <SemaforoDemoProvider dados={DADOS}>
          <Tela6 />
          <ResultadosDoCoordenador />
        </SemaforoDemoProvider>
      </MemoryRouter>,
    );
    const zona = screen.getByRole('region', { name: 'Devolutivas recebidas' });
    const antes = within(zona).queryAllByRole('listitem').length;
    await user.click(screen.getByRole('button', { name: 'Para ele' }));
    await user.click(screen.getByRole('button', { name: 'Para o outro' }));
    await user.click(screen.getByRole('button', { name: 'Do ano passado' }));
    expect(within(zona).getAllByRole('listitem')).toHaveLength(antes + 2);
    const item = within(zona).getAllByRole('listitem').find((i) => i.textContent?.includes('Boa condução'))!;
    // A data vem com o ano: a lista cobre mais de um ano.
    expect(item).toHaveTextContent(`Observação de formação · 04/12/2026${municipio.nome}-${municipio.uf} · Gestora pedagógica · Leitura compartilhada`);
    expect(item).toHaveTextContent('Boa condução, com a turma toda participando.');
    expect(zona).not.toHaveTextContent('Texto para o outro coordenador.');
    // A de 2025 vem depois, com o ano: sem ele, 21/10 parecia mais nova que 04/12.
    const datas = within(zona)
      .getAllByRole('listitem')
      .map((i) => /· (\d{2})\/(\d{2})\/(\d{4})/.exec(i.textContent ?? ''))
      .map((m) => (m ? `${m[3]}-${m[2]}-${m[1]}` : ''));
    expect(datas).toContain('2025-10-21');
    expect(datas).toEqual([...datas].sort().reverse());
  });

  test('D21: na demonstração, o coordenador já tem uma observação de formação com a devolutiva da gestora pedagógica', async () => {
    renderTelaSemaforo(`${R}/coordenador/resultados`, DADOS);
    const zona = await screen.findByRole('region', { name: 'Devolutivas recebidas' });
    const item = within(zona).getAllByRole('listitem').find((i) => i.textContent?.includes('Observação de formação'));
    expect(item).toBeDefined();
    expect(item).toHaveTextContent(/Gestora pedagógica · .+\S/);
  });

  test('o endereço antigo da devolutiva leva a "Resultados dos meus municípios"', async () => {
    renderTelaSemaforo(`${R}/coordenador/devolutiva/1`, DADOS);
    expect(await screen.findByRole('heading', { level: 1, name: 'Resultados dos meus municípios' })).toBeInTheDocument();
  });

  test('X-08: um município ou família que não é das opções, no endereço, vale "Todos": o filtro na tela é o aplicado', async () => {
    const fora = DADOS.municipios.find((m) => !MEUS.some((x) => x.id === m.id))!;
    renderTelaSemaforo(`${R}/coordenador/registros?municipio=${fora.id}&familia=Z&dia=${DIA_DO_DESENHO}`, DADOS);
    await screen.findByRole('heading', { level: 1, name: 'Registros do ciclo' });
    expect(screen.getByLabelText('Município')).toHaveValue('');
    expect(screen.getByLabelText('Família')).toHaveValue('');
    expect(screen.getByText(/^Ciclo 3 · 2026: (\d+) registros no ciclo; \1 com os filtros\.$/)).toBeInTheDocument();
  });

  test('X-08: a tabela dos registros do ciclo, filtrada pelo endereço (N56), com "Relatório do ciclo" aceso como subtela', async () => {
    const [primeiro] = MEUS;
    renderTelaSemaforo(`${R}/coordenador/registros?municipio=${primeiro!.id}&familia=A`, DADOS);
    await screen.findByRole('heading', { level: 1, name: 'Registros do ciclo' });
    expect(within(screen.getByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: 'Relatório do ciclo' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    expect(screen.getByLabelText('Município')).toHaveValue(String(primeiro!.id));
    expect(screen.getByLabelText('Família')).toHaveValue('A');
    const linhas = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    for (const l of linhas) {
      if (l.textContent?.includes('Nenhum registro')) continue;
      expect(within(l).getByRole('img', { name: /^Família A, / })).toBeInTheDocument();
    }
  });
});
