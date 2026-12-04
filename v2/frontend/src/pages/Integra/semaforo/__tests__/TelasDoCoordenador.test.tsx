/**
 * Telas do coordenador no Interfaces v4 (especificação de fidelidade, adendo de 03/12): a Tela 7.1 (Painel do ciclo,
 * T7.1-01 a T7.1-08), a Tela 7.3 (Relatório do ciclo: conferir e enviar, T7.3-01 a T7.3-08), Resultados dos meus
 * municípios (X-05, com as devolutivas da D21) e Registros do ciclo (X-08); o formador (D19) e o professor(a) da rede
 * sem login (D20).
 */
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test } from 'vitest';

import { FAMILIAS } from '../componentes/PecasDoDesenho';
import {
  cicloDoRelatorio,
  coordenadorDaDemonstracao,
  diaDoCiclo,
  diasUteisEntre,
  naoRealizadas,
  nomeDaAcao,
  proximasAcoes,
  resultadoDaPesquisa,
} from '../cicloDoCoordenador';
import { contarCronograma, previaDoIndicador3 } from '../coordenador';
import { cicloDaData, gerarDadosSemaforo, HISTORIA_DOS_RELATORIOS, periodoDoCiclo, type DadosSemaforo } from '../dados';
import { municipiosDoCoordenador } from '../pedagogica';
import { renderTelaSemaforo } from './telaSemaforo';

const R = '/integra/semaforo';
const DADOS = gerarDadosSemaforo();
const EU = coordenadorDaDemonstracao(DADOS);
const MEUS = municipiosDoCoordenador(DADOS, EU);
const nomeDe = (m: { nome: string; uf: string }): string => `${m.nome}-${m.uf}`;
const zona = (nome: RegExp | string): HTMLElement => screen.getByRole('region', { name: nome });

/** O 1º município dele sem os registros das formações do ciclo em andamento: a prévia cai, e a Z2 diz o que falta. */
function semFormacoesNoCiclo(dados: DadosSemaforo): DadosSemaforo {
  const alvo = MEUS[0]!.id;
  return {
    ...dados,
    registros: dados.registros.filter((r) => !(r.coordenador === EU && r.municipio === alvo && r.familia === 'A' && cicloDaData(r.data) === dados.ciclo_atual)),
  };
}

/** Um cartão C e um D do coordenador voltam para a etapa 2 (a compilação do formador e a inserção do professor(a) da rede). */
function comCartoesEmAndamento(dados: DadosSemaforo): DadosSemaforo {
  const meus = dados.cartoes.filter((k) => k.coordenador === EU && k.etapas[0].data !== null);
  const c = meus.filter((k) => k.familia === 'C').at(-1)!;
  const d = meus.filter((k) => k.familia === 'D').at(-1)!;
  const abrir = (k: typeof c): typeof c => ({ ...k, etapas: [k.etapas[0], { ...k.etapas[1], data: null }, { ...k.etapas[2], data: null }] });
  return { ...dados, cartoes: dados.cartoes.map((k) => (k.id === c.id || k.id === d.id ? abrir(k) : k)) };
}

/** Uma formação do ciclo do relatório (Ciclo 3) sem registro: ela vira "não realizado" na 7.3. */
function comNaoRealizado(dados: DadosSemaforo): { dados: DadosSemaforo; acao: number } {
  const ciclo = cicloDoRelatorio(dados, EU)!;
  const r = dados.registros.find((x) => x.coordenador === EU && x.familia === 'A' && cicloDaData(x.data) === ciclo && x.acao !== 31)!;
  return { dados: { ...dados, registros: dados.registros.filter((x) => x.id !== r.id) }, acao: r.acao_plano };
}

function luminancia(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
const contraste = (a: string, b: string): number => {
  const [x, y] = [luminancia(a), luminancia(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};

describe('as contas das telas do coordenador', () => {
  test('a demonstração abre com a coordenadora da história do relatório não enviado do Ciclo 3', () => {
    expect(DADOS.coordenadores.find((c) => c.id === EU)?.nome).toBe(HISTORIA_DOS_RELATORIOS.atrasado.coordenador);
    expect(cicloDoRelatorio(DADOS, EU)).toBe(HISTORIA_DOS_RELATORIOS.atrasado.ciclo);
  });

  test('T7.1-02: o dia do ciclo, a data do relatório e quantos dias faltam', () => {
    expect(diaDoCiclo('2026.4', '2026-12-07')).toEqual({ ciclo: '2026.4', inicio: '2026-10-20', fim: '2027-01-02', prazo_relatorio: '2027-01-08', dia: 49, total: 75, faltam: 26 });
    expect(diaDoCiclo('2026.3', '2026-09-15')).toMatchObject({ dia: 41, faltam: 34 });
    // Antes e depois do ciclo, o dia fica nas pontas.
    expect(diaDoCiclo('2026.4', '2026-10-01').dia).toBe(1);
    expect(diaDoCiclo('2026.4', '2027-02-01').dia).toBe(75);
  });

  test('dias úteis até o prazo contam os feriados (D31)', () => {
    // 07/09 é feriado: de sexta 04/09 a terça 08/09 há 1 dia útil.
    expect(diasUteisEntre('2026-09-04', '2026-09-08')).toBe(1);
    expect(diasUteisEntre('2026-10-19', '2026-10-26')).toBe(5);
    expect(diasUteisEntre('2026-10-26', '2026-10-19')).toBe(0);
  });

  test('o nome da ação: a formação leva a modalidade e a carga do plano', () => {
    expect(nomeDaAcao({ acao: 17, modalidade: 'remota', carga_horaria: 3 })).toBe('4ª formação · remota · 3 h/aula');
    expect(nomeDaAcao({ acao: 22, modalidade: 'hibrida', carga_horaria: 8 })).toBe('5ª formação · híbrida · 8 h/aula');
    expect(nomeDaAcao({ acao: 19 })).toBe('2º acompanhamento · visita');
  });

  test('T7.1-04: as próximas ações são as do plano do ano ainda não feitas, pela ordem do prazo; o formador vê só A e C', () => {
    const acoes = proximasAcoes(DADOS, EU);
    expect(acoes.length).toBeGreaterThan(0);
    expect(acoes.every((a) => a.data_planejada.startsWith('2026') && a.situacao !== 'concluida')).toBe(true);
    expect(acoes.map((a) => a.prazo)).toEqual([...acoes.map((a) => a.prazo)].sort());
    expect(proximasAcoes(DADOS, EU, new Set(['A', 'C'])).every((a) => a.familia === 'A' || a.familia === 'C')).toBe(true);
  });

  test('T7.3-04: o não realizado é a formação ou a visita prevista no ciclo sem registro', () => {
    expect(naoRealizadas(DADOS, EU, '2026.3')).toEqual([]);
    const { dados, acao } = comNaoRealizado(DADOS);
    expect(naoRealizadas(dados, EU, '2026.3').map((a) => a.id)).toEqual([acao]);
  });

  test('X-05 e pergunta 20: o agregado só com 3 respostas ou mais', () => {
    const resultado = resultadoDaPesquisa(DADOS, EU)!;
    expect(resultado.ciclo).toBe('2026.3');
    expect(resultado.respostas).toBeGreaterThanOrEqual(3);
    expect(resultado.itens).toHaveLength(6);
    const ids = new Set(MEUS.map((m) => m.id));
    const poucas = { ...DADOS, respostas: DADOS.respostas.filter((r) => !ids.has(r.municipio) || r.ciclo !== '2026.3').concat(DADOS.respostas.filter((r) => ids.has(r.municipio) && r.ciclo === '2026.3' && r.no_prazo).slice(0, 2)) };
    expect(resultadoDaPesquisa(poucas, EU)).toEqual({ ciclo: '2026.3', respostas: 2, itens: null, nps: null });
  });

  test('L11: a letra branca dá 4,5:1 no fundo de cada família', () => {
    for (const [familia, { fundo }] of Object.entries(FAMILIAS)) expect(contraste('#ffffff', fundo), familia).toBeGreaterThanOrEqual(4.5);
  });
});

describe('Tela 7.1 · Painel do ciclo do coordenador', { timeout: 30000 }, () => {
  test('T7.1-01 e T7.1-02: a barra com "Meu ciclo" ativo e onde estou no ciclo, com o número escrito', async () => {
    renderTelaSemaforo(`${R}/coordenador`, DADOS);
    await screen.findByRole('heading', { level: 1, name: 'Painel do ciclo do coordenador' });
    const nav = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
    expect(within(nav).getAllByRole('link').map((l) => l.textContent)).toEqual(['Meu ciclo', 'Registrar', 'Relatório do ciclo', 'Resultados dos meus municípios']);
    expect(within(nav).getByRole('link', { name: 'Meu ciclo' })).toHaveAttribute('aria-current', 'page');
    const z1 = zona('Ciclo 4 · 2026 · dia 49 de 75');
    expect(z1).toHaveTextContent('20/10 a 02/01 · hoje, 07/12 · relatório do ciclo até 08/01 (5º dia útil após o fim)');
    expect(z1).toHaveTextContent('iníciometade · revisar préviafaltam 26 dias');
  });

  test('T7.1-03: a prévia do Indicador 3 por município, com a cor pela faixa 90/70 e o que falta', async () => {
    const dados = semFormacoesNoCiclo(DADOS);
    renderTelaSemaforo(`${R}/coordenador`, dados);
    const z2 = await screen.findByRole('region', { name: /Prévia do Indicador 3 · se o ciclo fechasse hoje/ });
    const cartoes = within(z2).getAllByRole('listitem');
    expect(cartoes).toHaveLength(MEUS.length);
    const primeiro = within(z2).getByRole('listitem', { name: nomeDe(MEUS[0]!) });
    const previa = previaDoIndicador3(dados, dados.ciclo_atual, dados.data_referencia, { municipio: MEUS[0]!.id, coordenador: EU });
    expect(previa.formacoes_realizadas).toBe(0);
    expect(primeiro).toHaveTextContent('● Vermelho');
    expect(primeiro).toHaveTextContent(`0%0 de ${previa.formacoes_previstas + previa.visitas_previstas} realizadas`);
    expect(primeiro).toHaveTextContent(/Falta: \d+ª formação · .+, prazo vencido em \d\d\/\d\d/);
    // Nos outros, tudo o que estava previsto já foi registrado.
    expect(within(z2).getByRole('listitem', { name: nomeDe(MEUS[1]!) })).toHaveTextContent(/● Verde100%.*Nada falta/);
  });

  test('T7.1-04 e N49: as próximas ações com a família, a situação e o "Registrar" que leva à 7.2 com a ação', async () => {
    const user = userEvent.setup();
    renderTelaSemaforo(`${R}/coordenador`, DADOS);
    const z3 = await screen.findByRole('region', { name: /Próximas ações/ });
    const acoes = proximasAcoes(DADOS, EU);
    const linhas = within(z3).getAllByRole('listitem');
    expect(linhas).toHaveLength(Math.min(5, acoes.length));
    const primeira = acoes[0]!;
    expect(linhas[0]).toHaveTextContent(`Família ${primeira.familia}, ${FAMILIAS[primeira.familia].nome}:`);
    expect(linhas[0]).toHaveTextContent(nomeDaAcao(primeira));
    expect(within(linhas[0]!).getByRole('link', { name: /^Registrar/ })).toHaveAttribute('href', `${R}/coordenador/registrar?acao=${primeira.id}`);
    // Os nomes dos municípios não são link (D5): o único link da linha é o "Registrar".
    expect(within(linhas[0]!).getAllByRole('link')).toHaveLength(1);
    if (acoes.length > 5) {
      const mais = within(z3).getByRole('button', { name: `+ ${acoes.length - 5} ${acoes.length - 5 === 1 ? 'ação' : 'ações'}` });
      expect(mais).toHaveAttribute('aria-expanded', 'false');
      await user.click(mais);
      expect(within(z3).getAllByRole('listitem')).toHaveLength(acoes.length);
    }
  });

  test('T7.1-05 e D20: os cartões em etapas mostram quem age agora; a inserção aguarda o professor(a) da rede', async () => {
    renderTelaSemaforo(`${R}/coordenador`, comCartoesEmAndamento(DADOS));
    const z4 = await screen.findByRole('region', { name: /Cartões em etapas/ });
    const acompanhamento = within(z4).getByRole('region', { name: /acompanhamento · / });
    expect(acompanhamento).toHaveTextContent('Visita: feita');
    expect(acompanhamento).toHaveTextContent('Compilação · formador: agora');
    expect(acompanhamento).toHaveTextContent('Relatório ao município: a seguir');
    expect(acompanhamento).toHaveTextContent(/Compilação até \d\d\/\d\d \(15 dias úteis\)/);
    const avaliacao = within(z4).getByRole('region', { name: /avaliação · / });
    expect(avaliacao).toHaveTextContent('Inserção · prof. da rede: agora');
    expect(avaliacao).toHaveTextContent('Inserção até 20 dias úteis após a consolidação · aguarda professor(a) da rede');
  });

  test('T7.1-06 e T7.1-07: as pendências com o plural certo e o "Conferir e enviar" desabilitado, com o motivo', async () => {
    renderTelaSemaforo(`${R}/coordenador`, DADOS);
    const z5 = await screen.findByRole('region', { name: /Pendências/ });
    expect(z5).toHaveTextContent(/\d+ feedbacks? abertos?/);
    expect(z5).toHaveTextContent(/0 visitas atrasadas/);
    expect(z5).toHaveTextContent(/0 evidências faltando/);
    // O relatório do Ciclo 3 da coordenadora espera o envio, sem nada a justificar.
    expect(z5).toHaveTextContent(/0 justificativas/);
    const z6 = zona('Relatório do ciclo · montando sozinho');
    expect(z6).toHaveTextContent(/(\d+) de \1 formações e visitas previstas já registradas\. Abre para conferência em 02\/01\./);
    const botao = within(z6).getByRole('button', { name: 'Conferir e enviar' });
    expect(botao).toHaveAttribute('aria-disabled', 'true');
    expect(botao).toHaveAccessibleDescription(/Abre para conferência em 02\/01\./);
  });

  test('o "Como ler" do PDF e a legenda "Famílias de registro"', async () => {
    renderTelaSemaforo(`${R}/coordenador`, DADOS);
    await screen.findByRole('heading', { level: 1, name: 'Painel do ciclo do coordenador' });
    expect(screen.getByText('Onde estou no ciclo:')).toBeInTheDocument();
    expect(screen.getByText(/A antiga Tela 7 mostrava o que entregar\./)).toBeInTheDocument();
    expect(screen.getByText('Famílias de registro')).toBeInTheDocument();
    for (const { nome } of Object.values(FAMILIAS)) expect(screen.getAllByText(nome).length).toBeGreaterThan(0);
  });

  test('D19: o formador vê só as ações e os cartões que conduz, sem pendências e sem relatório', async () => {
    const user = userEvent.setup();
    renderTelaSemaforo(`${R}/coordenador`, comCartoesEmAndamento(DADOS));
    await screen.findByRole('heading', { level: 1, name: 'Painel do ciclo do coordenador' });
    await user.selectOptions(screen.getByLabelText('Ver como'), 'formador');
    await user.click(screen.getByRole('button', { name: 'Abrir' }));
    await screen.findByRole('heading', { level: 1, name: 'Registro rápido da atividade, no celular' });
    await user.click(within(screen.getByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: 'Meu ciclo' }));
    await screen.findByRole('heading', { level: 1, name: 'Painel do ciclo do coordenador' });
    expect(screen.getByText('Formador', { selector: '.sem-selo span' })).toBeInTheDocument();
    const z4 = zona(/Cartões em etapas/);
    expect(within(z4).queryByRole('region', { name: /avaliação · / })).toBeNull();
    expect(within(z4).getByRole('region', { name: /acompanhamento · / })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /Pendências/ })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Relatório do ciclo · montando sozinho' })).toBeNull();
  });
});

describe('Tela 7.3 · Relatório do ciclo: conferir e enviar', { timeout: 30000 }, () => {
  test('T7.3-01 a T7.3-03: o relatório do Ciclo 3, os selos e o resumo por município com os links para os registros', async () => {
    renderTelaSemaforo(`${R}/coordenador/relatorio`, DADOS);
    await screen.findByRole('heading', { level: 1, name: 'Relatório do ciclo: conferir e enviar' });
    const nav = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
    expect(within(nav).getByRole('link', { name: 'Relatório do ciclo' })).toHaveAttribute('aria-current', 'page');
    const z1 = zona('Relatório do Ciclo 3 · 2026');
    expect(z1).toHaveTextContent(/06\/08 a 19\/10 · montado automaticamente a partir de \d+ registros/);
    // O prazo (26/10) passou e o relatório ainda está em rascunho: a história do "não enviado" da Tela 6.
    expect(z1).toHaveTextContent('Enviar até 26/10 · prazo vencido');
    expect(z1).toHaveTextContent('Rascunho do sistema');
    const tabela = within(zona(/Resumo por município/)).getByRole('table');
    expect(within(tabela).getAllByRole('columnheader').map((c) => c.textContent)).toEqual([
      'Município',
      'Formações',
      'Visitas',
      'Frequência',
      'Avaliações aplicadas',
      'Ocorrências',
      'Indicador 3',
    ]);
    const linha = within(tabela).getByRole('row', { name: new RegExp(`^${nomeDe(MEUS[0]!)}`) });
    const formacoes = within(linha).getByRole('link', { name: /^Formações: / });
    expect(formacoes).toHaveAttribute('href', `${R}/coordenador/registros?municipio=${MEUS[0]!.id}&familia=A`);
    expect(within(linha).getByRole('link', { name: /^Visitas: / })).toHaveAttribute('href', `${R}/coordenador/registros?municipio=${MEUS[0]!.id}&familia=C`);
    expect(linha).toHaveTextContent('100% · Verde');
    const total = within(tabela).getByRole('row', { name: /^Total/ });
    expect(within(total).queryByRole('link')).toBeNull();
    expect(total).toHaveTextContent(/(\d+) de \1$/);
  });

  test('T7.3-05 e N57: de onde vêm os números, com a evidência, e o link para todos os registros do ciclo', async () => {
    renderTelaSemaforo(`${R}/coordenador/relatorio`, DADOS);
    const z4 = await screen.findByRole('region', { name: /De onde vêm os números/ });
    expect(within(z4).getAllByRole('listitem')).toHaveLength(3);
    expect(within(z4).getByRole('link', { name: /^ver os \d+ registros do ciclo$/ })).toHaveAttribute('href', `${R}/coordenador/registros`);
  });

  test('T7.3-04, T7.3-06 e N58: a justificativa é obrigatória, as 2 confirmações liberam o envio, e a nova data reprograma (D24)', async () => {
    const user = userEvent.setup();
    const { dados } = comNaoRealizado(DADOS);
    renderTelaSemaforo(`${R}/coordenador/relatorio`, dados);
    const z3 = await screen.findByRole('region', { name: /Não realizado: uma frase por atividade/ });
    const justificativa = within(z3).getByLabelText(/^Justificativa/);
    expect(justificativa).toBeRequired();
    const z5 = zona(/Conferir e enviar/);
    const enviar = within(z5).getByRole('button', { name: 'Enviar relatório do ciclo' });
    expect(enviar).toHaveAttribute('aria-disabled', 'true');
    expect(enviar).toHaveAccessibleDescription(/marque "Conferi os números com os meus registros".*escreva 1 justificativa/);
    await user.click(enviar);
    expect(z1Selo()).toHaveTextContent('Rascunho do sistema');

    await user.type(justificativa, 'A Secretaria pediu para adiar.');
    await user.type(within(z3).getByLabelText('Nova data (reprogramação)'), '2026-11-10');
    expect(z3).toHaveTextContent('10/11/2026 · entra no Ciclo 4');
    await user.click(within(z5).getByLabelText('Conferi os números com os meus registros'));
    await user.click(within(z5).getByLabelText('Justifiquei tudo o que não foi realizado'));
    expect(enviar).toHaveAttribute('aria-disabled', 'false');
    await user.click(enviar);
    expect(await within(z5).findByRole('status')).toHaveTextContent('Relatório enviado em 07/12/2026.');
    expect(z1Selo()).toHaveTextContent('enviado em 07/12');
    expect(within(z3).getByLabelText(/^Justificativa/)).toHaveAttribute('readonly');

    // Na Tela 6, o relatório do Ciclo 3 da coordenadora passa a "enviado"; a ação entra no Ciclo 4 (D24).
    await user.selectOptions(screen.getByLabelText('Ver como'), 'pedagogica');
    await user.click(screen.getByRole('button', { name: 'Abrir' }));
    await screen.findByRole('heading', { level: 1, name: 'Painel da gestora pedagógica' });
    const z4 = zona('Relatórios do ciclo · Ciclo 3');
    const dela = within(z4)
      .getAllByRole('listitem')
      .find((i) => i.textContent?.startsWith(HISTORIA_DOS_RELATORIOS.atrasado.coordenador))!;
    expect(dela).toHaveTextContent('enviado');
    expect(dela).not.toHaveTextContent('não enviado');
  });

  test('T7.3-07 e T7.3-08: o que acontece depois e o "Por que assim" do PDF', async () => {
    renderTelaSemaforo(`${R}/coordenador/relatorio`, DADOS);
    const z6 = await screen.findByRole('region', { name: /O que acontece depois/ });
    expect(within(z6).getAllByRole('listitem').map((l) => l.textContent)).toEqual([
      'O relatório entra na consolidação do ciclo.',
      'A gestora de referência pode confirmar ou corrigir o cronograma na escuta; vale o confirmado.',
      'O Indicador 3 vai para o Comitê, junto com os outros quatro indicadores.',
    ]);
    expect(screen.getByText(/O coordenador só escreve sobre o que não aconteceu\./)).toBeInTheDocument();
  });
});

/** Os selos da Z1 da 7.3. */
function z1Selo(): HTMLElement {
  return zona(/^Relatório do Ciclo/).querySelector('[aria-live]') as HTMLElement;
}

describe('Resultados dos meus municípios (X-05) e Registros do ciclo (X-08)', { timeout: 30000 }, () => {
  test('o agregado da pesquisa com os 6 itens do desenho, o NPS médio e a caixa de anonimato', async () => {
    renderTelaSemaforo(`${R}/coordenador/resultados`, DADOS);
    await screen.findByRole('heading', { level: 1, name: 'Resultados dos meus municípios' });
    const z1 = zona(/Como meus municípios avaliam/);
    expect(z1).toHaveTextContent('Resultado agregado do Ciclo 3 · 2026 · escala de 1 a 4');
    for (const rotulo of ['Cumprimento do cronograma', 'Qualidade das formações', 'Presença e comunicação', 'Apoio nas avaliações', 'Uso das coleções', 'Avanço nas aprendizagens']) {
      expect(within(z1).getByText(rotulo)).toBeInTheDocument();
    }
    expect(z1).toHaveTextContent(/NPS médio \d+,\d/);
    expect(z1).toHaveTextContent('Sem identificação dos respondentes e sem o registro do momento reservado.');
    expect(within(z1).getByRole('button', { name: 'Ver tabela' })).toBeInTheDocument();
  });

  test('pergunta 20: com menos de 3 respostas, nada aparece', async () => {
    const ids = new Set(MEUS.map((m) => m.id));
    renderTelaSemaforo(`${R}/coordenador/resultados`, { ...DADOS, respostas: DADOS.respostas.filter((r) => !ids.has(r.municipio)) });
    const z1 = await screen.findByRole('region', { name: /Como meus municípios avaliam/ });
    expect(z1).toHaveTextContent('Ainda não há respostas suficientes para mostrar sem identificar quem respondeu.');
    expect(within(z1).queryByText('Cumprimento do cronograma')).toBeNull();
  });

  test('D21: as devolutivas da observação de formação chegam com o texto, sem link para a Ficha', async () => {
    renderTelaSemaforo(`${R}/coordenador/resultados`, DADOS);
    const z2 = await screen.findByRole('region', { name: /Devolutivas recebidas/ });
    const itens = within(z2).getAllByRole('listitem');
    expect(itens.length).toBeGreaterThan(0);
    expect(itens[0]).toHaveTextContent(/^Observação de formação · \d\d\/\d\dGestora pedagógica · /);
    expect(within(z2).queryByRole('link')).toBeNull();
  });

  test('X-08: os registros do ciclo, filtrados pelo município e pela família do endereço (N56)', async () => {
    const user = userEvent.setup();
    const ciclo = cicloDoRelatorio(DADOS, EU)!;
    const m = MEUS[0]!;
    renderTelaSemaforo(`${R}/coordenador/registros?municipio=${m.id}&familia=A`, DADOS);
    await screen.findByRole('heading', { level: 1, name: 'Registros do ciclo' });
    expect(screen.getByLabelText('Município')).toHaveValue(String(m.id));
    expect(screen.getByLabelText('Família')).toHaveValue('A');
    const formacoes = contarCronograma(DADOS, m.id, ciclo, periodoDoCiclo(ciclo).fim, EU).formacoes_realizadas;
    const linhas = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    // As formações do ciclo (as do Indicador 3 e as outras da família A).
    expect(linhas.length).toBeGreaterThanOrEqual(formacoes);
    for (const l of linhas) expect(l).toHaveTextContent(nomeDe(m));
    await user.selectOptions(screen.getByLabelText('Família'), '');
    expect(within(screen.getByRole('table')).getAllByRole('row').length - 1).toBeGreaterThan(linhas.length);
  });
});
