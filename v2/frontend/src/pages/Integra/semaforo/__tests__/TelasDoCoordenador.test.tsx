/**
 * As telas do coordenador do PR L1 (Interfaces v4; adendo de 03/12 da especificação de fidelidade): a Tela 7.1 (Painel
 * do ciclo, T7.1-01 a T7.1-08), a Tela 7.3 (Relatório do ciclo, T7.3-01 a T7.3-08), "Resultados dos meus municípios"
 * (X-05, com as devolutivas da D21) e "Registros do ciclo" (X-08).
 */
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test } from 'vitest';

import { cicloDaData, periodoDoCiclo } from '../calendario';
import { coordenadorDaDemonstracao, municipiosDoCoordenador } from '../cicloDoCoordenador';
import { gerarDadosSemaforo, type DadosSemaforo } from '../dados';
import { renderTelaSemaforo } from './telaSemaforo';
import { voltarNoTempo } from './voltarNoTempo';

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
    const titulos = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(titulos.slice(0, 6)).toEqual([
      'Ciclo 4 · 2026 · dia 49 de 75',
      '2Prévia do Indicador 3 · se o ciclo fechasse hojeformações + visitas realizadas ÷ previstas no ciclo',
      '3Próximas açõesgeradas do Plano de Ação, pela ordem do prazo',
      '4Cartões em etapas',
      '5Pendências',
      '6Relatório do ciclo · montando sozinho',
    ]);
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
    const dados = voltarNoTempo(DADOS, '2026-09-15');
    renderTelaSemaforo(`${R}/coordenador`, dados);
    const zona = await screen.findByRole('region', { name: 'Cartões em etapas' });
    const cartoes = [...(zona.querySelector(':scope > ul')?.children ?? [])] as HTMLElement[];
    expect(cartoes.length + (zona.textContent?.includes('Nenhum acompanhamento') ? 1 : 0)).toBeGreaterThan(0);
    for (const c of cartoes) {
      const etapas = within(c).getAllByRole('listitem').map((e) => e.textContent ?? '');
      expect(etapas).toHaveLength(3);
      expect(etapas.join(' ')).toMatch(/etapa de agora/);
      if (etapas[1]?.startsWith('Inserção') && etapas[1].includes('etapa de agora')) expect(c).toHaveTextContent('aguarda professor(a) da rede');
    }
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
    renderTelaSemaforo(`${R}/coordenador`, voltarNoTempo(DADOS, '2026-09-15'));
    await screen.findByRole('heading', { level: 1 });
    await user.selectOptions(screen.getByLabelText('Ver como'), 'formador');
    await user.click(screen.getByRole('button', { name: 'Abrir' }));
    await user.click(within(screen.getByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: 'Meu ciclo' }));
    const zona = await screen.findByRole('region', { name: /^Próximas ações/ });
    for (const img of within(zona).queryAllByRole('img')) expect(img).toHaveAccessibleName(/^Família [AC], /);
    expect(screen.queryByRole('region', { name: 'Pendências' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Conferir e enviar' })).toBeNull();
    expect(screen.getByText('Formador', { selector: '.sem-selo span' })).toBeInTheDocument();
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

  test('N56: os números de formações e visitas de cada município levam aos registros dele; os do Total, não', async () => {
    renderTelaSemaforo(`${R}/coordenador/relatorio`, DADOS);
    const tabela = await screen.findByRole('table');
    const [primeiro] = MEUS;
    const formacoes = within(tabela).getByRole('link', { name: new RegExp(`^Formações em ${primeiro!.nome}`) });
    expect(formacoes).toHaveAttribute('href', `${R}/coordenador/registros?municipio=${primeiro!.id}&familia=A`);
    expect(within(tabela).getByRole('link', { name: new RegExp(`^Visitas em ${primeiro!.nome}`) })).toHaveAttribute(
      'href',
      `${R}/coordenador/registros?municipio=${primeiro!.id}&familia=C`,
    );
    expect(within(within(tabela).getAllByRole('row').at(-1)!).queryAllByRole('link')).toHaveLength(0);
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

    expect(await screen.findByText('Relatório do Ciclo 4 · 2026 enviado em 07/12/2026.')).toBeInTheDocument();
    expect(screen.getByText('enviado')).toBeInTheDocument();
    expect(within(z3).getByText(/A Secretaria suspendeu a formação na semana\. Nova data: 15\/03\/2027 · entra no Ciclo 1 · 2027\./)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enviar relatório do ciclo' })).toBeNull();
  });
});

describe('Resultados dos meus municípios (X-05, D21) e Registros do ciclo (X-08)', { timeout: 30000 }, () => {
  test('X-05: as seis barras com os rótulos, o NPS médio e a caixa de confidencialidade; sem desenho no PDF', async () => {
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
    if (respostas.length >= 3) {
      expect(within(zona).getAllByRole('listitem').map((l) => l.textContent?.replace(/\d,\d{2}$/, ''))).toEqual([
        'Cumprimento do cronograma',
        'Qualidade das formações',
        'Presença e comunicação',
        'Apoio nas avaliações',
        'Uso das coleções',
        'Avanço nas aprendizagens',
      ]);
      expect(zona).toHaveTextContent(/NPS médio\d+,\d{2}/);
      expect(zona).toHaveTextContent('Sem identificação dos respondentes e sem o registro do momento reservado.');
    }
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

  test('D21: "Devolutivas recebidas" traz as observações de formação dos municípios dele, com o título e o autor', async () => {
    renderTelaSemaforo(`${R}/coordenador/resultados`, DADOS);
    const zona = await screen.findByRole('region', { name: 'Devolutivas recebidas' });
    const observacoes = DADOS.tarefas.filter((t) => MEUS.some((m) => m.id === t.municipio) && t.chave === 'observacao_formacao' && t.concluida_em !== null);
    if (observacoes.length === 0) expect(zona).toHaveTextContent('Nenhuma devolutiva recebida.');
    else {
      expect(within(zona).getAllByRole('listitem')).toHaveLength(observacoes.length);
      expect(zona).toHaveTextContent(/Observação de formação · \d{2}\/\d{2}/);
      expect(zona).toHaveTextContent('Gestora pedagógica · pontos fortes e aspectos a melhorar');
    }
  });

  test('o endereço antigo da devolutiva leva a "Resultados dos meus municípios"', async () => {
    renderTelaSemaforo(`${R}/coordenador/devolutiva/1`, DADOS);
    expect(await screen.findByRole('heading', { level: 1, name: 'Resultados dos meus municípios' })).toBeInTheDocument();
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
