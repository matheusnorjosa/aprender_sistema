/**
 * Telas do coordenador no Interfaces v4 (especificação de fidelidade, adendo de 03/12): a Tela 7.1 (Painel do ciclo,
 * T7.1-01 a T7.1-08), a Tela 7.3 (Relatório do ciclo: conferir e enviar, T7.3-01 a T7.3-08), Resultados dos meus
 * municípios (X-05, com as devolutivas da D21) e Registros do ciclo (X-08); o formador (D19) e o professor(a) da rede
 * sem login (D20).
 */
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test } from 'vitest';

import { VISUAL_SEMAFORO } from '../../visual';
import { FAMILIAS } from '../componentes/PecasDoDesenho';
import {
  cicloDoRelatorio,
  coordenadorDaDemonstracao,
  diaDoCiclo,
  diasUteisEntre,
  errosDoRelatorioDoCiclo,
  naoRealizadas,
  nomeDaAcao,
  proximasAcoes,
  resultadoDaPesquisa,
} from '../cicloDoCoordenador';
import { ACOES_DO_PLANO, contarCronograma, previaDoIndicador3 } from '../coordenador';
import { cicloDaData, gerarDadosSemaforo, HISTORIA_DO_COORDENADOR, HISTORIA_DOS_RELATORIOS, periodoDoCiclo, type DadosSemaforo } from '../dados';
import { municipiosDoCoordenador, situacaoDoRelatorio } from '../pedagogica';
import { estadoInicial, reducerSemaforoDemo, type Confirmacao } from '../SemaforoDemoContext';
import { renderTelaSemaforo } from './telaSemaforo';

const R = '/integra/semaforo';
const DADOS = gerarDadosSemaforo();
const EU = coordenadorDaDemonstracao(DADOS);
const MEUS = municipiosDoCoordenador(DADOS, EU);
/** Os municípios dela desde antes do ciclo atual: o município novo da 7.0 (Campo Largo-PR, D27) não tem Ciclo 3. */
const DE_ANTES = MEUS.filter((m) => m.projetos.some((p) => p.coordenador === EU && p.desde === undefined));
const nomeDe = (m: { nome: string; uf: string }): string => `${m.nome}-${m.uf}`;
const zona = (nome: RegExp | string): HTMLElement => screen.getByRole('region', { name: nome });

/** O 1º município dele sem os registros das formações do ciclo em andamento: a prévia cai, e a Z2 diz o que falta. */
function semFormacoesNoCiclo(dados: DadosSemaforo): DadosSemaforo {
  const alvo = DE_ANTES[0]!.id;
  return {
    ...dados,
    registros: dados.registros.filter((r) => !(r.coordenador === EU && r.municipio === alvo && r.familia === 'A' && cicloDaData(r.data) === dados.ciclo_atual)),
  };
}

/** O cartão C da história (`HISTORIA_DO_COORDENADOR.cartao_c`) com a compilação feita: a etapa atual é a 3ª. */
function comCompilacaoFeita(dados: DadosSemaforo): DadosSemaforo {
  const { nome, uf } = HISTORIA_DO_COORDENADOR.cartao_c;
  const municipio = dados.municipios.find((m) => m.nome === nome && m.uf === uf)!.id;
  return {
    ...dados,
    cartoes: dados.cartoes.map((k) =>
      k.coordenador === EU && k.municipio === municipio && k.familia === 'C' && k.etapas[0].data !== null && k.etapas[1].data === null
        ? { ...k, etapas: [k.etapas[0], { ...k.etapas[1], data: '2026-12-01' }, k.etapas[2]] }
        : k,
    ),
  };
}

/** Uma formação do ciclo do relatório (Ciclo 3) sem registro: ela vira "não realizado" na 7.3. `municipio` escolhe onde. */
function comNaoRealizado(dados: DadosSemaforo, municipio?: number): { dados: DadosSemaforo; acao: number } {
  const ciclo = cicloDoRelatorio(dados, EU)!;
  const r = dados.registros.find(
    (x) => x.coordenador === EU && x.familia === 'A' && cicloDaData(x.data) === ciclo && x.acao !== 31 && (municipio === undefined || x.municipio === municipio),
  )!;
  return { dados: { ...dados, registros: dados.registros.filter((x) => x.id !== r.id) }, acao: r.acao_plano };
}

/** Duas formações não realizadas no Ciclo 3, uma no 1º e outra no 2º município dela. */
function comDoisNaoRealizados(dados: DadosSemaforo): { dados: DadosSemaforo; acoes: [number, number] } {
  const um = comNaoRealizado(dados, DE_ANTES[0]!.id);
  const dois = comNaoRealizado(um.dados, DE_ANTES[1]!.id);
  return { dados: dois.dados, acoes: [um.acao, dois.acao] };
}

/** O relatório do Ciclo 3 da coordenadora enviado no prazo: a 7.1 não tem relatório para cobrar. */
function comCiclo3Enviado(dados: DadosSemaforo): DadosSemaforo {
  const ciclo = cicloDoRelatorio(dados, EU)!;
  return {
    ...dados,
    relatorios_ciclo: dados.relatorios_ciclo.map((r) => (r.coordenador === EU && r.ciclo === ciclo ? { ...r, situacao: 'enviado', enviado_em: '2026-10-22' } : r)),
  };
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
    expect(diaDoCiclo('2026.4', '2026-12-07')).toEqual({ ciclo: '2026.4', inicio: '2026-10-20', fim: '2027-01-02', dia: 49, total: 75, faltam: 26 });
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

  test('N58: a nova data não pode ser no ciclo que fechou nem antes de hoje (a ação nasceria atrasada)', () => {
    const j = (nova_data: string | null, texto = 'A Secretaria pediu para adiar.') => [{ acao_plano: 1, texto, nova_data }];
    // O Ciclo 3 termina em 19/10; hoje, 07/12.
    expect(errosDoRelatorioDoCiclo('2026.3', j('2026-10-19'), '2026-12-07')).toEqual(['A nova data precisa ser depois do fim do ciclo (19/10/2026).']);
    expect(errosDoRelatorioDoCiclo('2026.3', j('2026-10-25'), '2026-12-07')).toEqual(['A nova data não pode ser antes de hoje (07/12/2026).']);
    expect(errosDoRelatorioDoCiclo('2026.3', j('2026-12-07'), '2026-12-07')).toEqual([]);
    expect(errosDoRelatorioDoCiclo('2026.3', j(null), '2026-12-07')).toEqual([]);
    expect(errosDoRelatorioDoCiclo('2026.3', j(null, ' '), '2026-12-07')).toEqual(['Escreva a justificativa de cada atividade não realizada.']);
    expect(errosDoRelatorioDoCiclo('2026.4', j(null), '2026-12-07')).toEqual([
      'O relatório do ciclo só abre para conferência depois do fim do ciclo (02/01/2027).',
    ]);
  });
});

describe('o envio do relatório do ciclo (N58 e D24), no estado da demonstração', () => {
  const { dados, acoes } = comDoisNaoRealizados(DADOS);
  const [reprogramada, semNovaData] = acoes;
  const [m1, m2] = [DE_ANTES[0]!.id, DE_ANTES[1]!.id];
  const hoje = dados.data_referencia;
  const confirmada: Confirmacao = { cor: 'verde', justificativa: null, sugerida: 'verde' };
  const antes = {
    ...estadoInicial(dados),
    confirmacoes: { [m1]: confirmada, [m2]: confirmada },
    reaberturas: [{ coordenador: EU, ciclo: '2026.3', motivo: 'Faltou a evidência da 5ª formação.', em: '2026-11-02' }],
  };
  const depois = reducerSemaforoDemo(antes, {
    tipo: 'relatorio_ciclo',
    coordenador: EU,
    ciclo: '2026.3',
    justificativas: [
      { acao_plano: reprogramada, texto: 'A Secretaria pediu para adiar.', nova_data: '2026-12-10' },
      { acao_plano: semNovaData, texto: 'Choveu e a escola fechou.', nova_data: null },
    ],
    em: hoje,
  });

  test('a ação reprogramada entra no Ciclo 4 e continua "não realizada" no Ciclo 3', () => {
    const previa = (d: DadosSemaforo) => previaDoIndicador3(d, '2026.4', hoje, { municipio: m1, coordenador: EU });
    expect(previa(depois.dados).formacoes_previstas).toBe(previa(antes.dados).formacoes_previstas + 1);
    expect(previa(depois.dados).faltam.map((a) => a.id)).toContain(reprogramada);
    expect(naoRealizadas(depois.dados, EU, '2026.3').map((a) => a.id)).toEqual(expect.arrayContaining([reprogramada, semNovaData]));
  });

  test('o reenvio fecha a reabertura da gestora pedagógica, com o dia do reenvio', () => {
    expect(situacaoDoRelatorio(antes.dados, EU, '2026.3', antes.reaberturas)).toBe('reaberto');
    expect(situacaoDoRelatorio(depois.dados, EU, '2026.3', depois.reaberturas)).toBe('enviado');
    expect(depois.reaberturas).toEqual([{ ...antes.reaberturas[0], reenviado_em: hoje }]);
  });

  test('sai só a cor confirmada do município com a ação reprogramada', () => {
    expect(depois.confirmacoes).not.toHaveProperty(String(m1));
    expect(depois.confirmacoes[m2]).toEqual(confirmada);
  });

  test('no reenvio, apagar a nova data desfaz a reprogramação', () => {
    const reenviado = reducerSemaforoDemo(depois, {
      tipo: 'relatorio_ciclo',
      coordenador: EU,
      ciclo: '2026.3',
      justificativas: [
        { acao_plano: reprogramada, texto: 'A Secretaria pediu para adiar.', nova_data: null },
        { acao_plano: semNovaData, texto: 'Choveu e a escola fechou.', nova_data: null },
      ],
      em: hoje,
    });
    expect(reenviado.dados.acoes_plano.find((a) => a.id === reprogramada)).not.toHaveProperty('reprogramada_para');
  });

  test('no reenvio com a mesma data, a cor confirmada fica', () => {
    const reenviado = reducerSemaforoDemo(
      { ...depois, confirmacoes: { ...depois.confirmacoes, [m1]: confirmada } },
      {
        tipo: 'relatorio_ciclo',
        coordenador: EU,
        ciclo: '2026.3',
        justificativas: [
          { acao_plano: reprogramada, texto: 'A Secretaria pediu para adiar.', nova_data: '2026-12-10' },
          { acao_plano: semNovaData, texto: 'Choveu e a escola fechou.', nova_data: null },
        ],
        em: hoje,
      },
    );
    expect(reenviado.confirmacoes[m1]).toEqual(confirmada);
    expect(reenviado.dados.acoes_plano.find((a) => a.id === reprogramada)?.reprogramada_para).toBe('2026-12-10');
  });

  test('cada relatório guarda só as justificativas do próprio município', () => {
    const doCiclo = depois.dados.relatorios_ciclo.filter((r) => r.coordenador === EU && r.ciclo === '2026.3');
    expect(doCiclo.every((r) => r.situacao === 'enviado' && r.enviado_em === hoje)).toBe(true);
    const de = (m: number) => doCiclo.find((r) => r.municipio === m)!.justificativas.map((j) => j.acao_plano);
    expect(de(m1)).toEqual([reprogramada]);
    expect(de(m2)).toEqual([semNovaData]);
    expect(doCiclo.filter((r) => r.municipio !== m1 && r.municipio !== m2).every((r) => r.justificativas.length === 0)).toBe(true);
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
    const primeiro = within(z2).getByRole('listitem', { name: nomeDe(DE_ANTES[0]!) });
    const previa = previaDoIndicador3(dados, dados.ciclo_atual, dados.data_referencia, { municipio: DE_ANTES[0]!.id, coordenador: EU });
    expect(previa.formacoes_realizadas).toBe(0);
    expect(primeiro).toHaveTextContent('● Vermelho');
    expect(primeiro).toHaveTextContent(`0%0 de ${previa.formacoes_previstas + previa.visitas_previstas} realizadas`);
    expect(primeiro).toHaveTextContent(/Falta: \d+ª formação · .+, prazo vencido em \d\d\/\d\d/);
    // Nos outros sem pendência da história, tudo o que estava previsto já foi registrado.
    const emDia = DE_ANTES.slice(1).find((m) => previaDoIndicador3(dados, dados.ciclo_atual, dados.data_referencia, { municipio: m.id, coordenador: EU }).percentual === 100)!;
    expect(within(z2).getByRole('listitem', { name: nomeDe(emDia) })).toHaveTextContent(/● Verde100%.*Nada falta/);
  });

  test('a história da demonstração (i4 p09): prévias vermelhas com o que falta, vencido e previsto, e as pendências', async () => {
    renderTelaSemaforo(`${R}/coordenador`, DADOS);
    const z2 = await screen.findByRole('region', { name: /Prévia do Indicador 3 · se o ciclo fechasse hoje/ });
    const cartao = (h: { nome: string; uf: string }): HTMLElement => within(z2).getByRole('listitem', { name: nomeDe(h) });
    expect(cartao(HISTORIA_DO_COORDENADOR.formacao_atrasada)).toHaveTextContent('● Vermelho50%1 de 2 realizadas');
    expect(cartao(HISTORIA_DO_COORDENADOR.formacao_atrasada)).toHaveTextContent('Falta: Atividade de estudo · remota · 4 h/aula, prazo vencido em 30/11');
    expect(cartao(HISTORIA_DO_COORDENADOR.formacao_prevista)).toHaveTextContent('prevista para 16/12');
    expect(cartao(HISTORIA_DO_COORDENADOR.visita_atrasada)).toHaveTextContent('67%2 de 3 realizadas');
    expect(cartao(HISTORIA_DO_COORDENADOR.visita_atrasada)).toHaveTextContent('Falta: 2º acompanhamento · visita, prazo vencido em 23/11');
    // Os que saíram do verde vêm primeiro (i4 p09).
    expect(within(z2).getAllByRole('listitem').slice(0, 3).every((li) => li.textContent.includes('● Vermelho'))).toBe(true);
    const z5 = zona(/Pendências/);
    expect(z5).toHaveTextContent('1 visita atrasada');
    expect(z5).toHaveTextContent('1 evidência faltando');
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
    renderTelaSemaforo(`${R}/coordenador`, DADOS);
    const z4 = await screen.findByRole('region', { name: /Cartões em etapas/ });
    const acompanhamento = within(z4).getByRole('region', { name: /acompanhamento · / });
    // O leitor de tela lê a família e o título com o espaço entre eles.
    expect(
      within(acompanhamento).getByRole('heading', { name: `Família C, ${FAMILIAS.C.nome}: 2º acompanhamento · ${nomeDe(HISTORIA_DO_COORDENADOR.cartao_c)}` }),
    ).toBeInTheDocument();
    expect(acompanhamento).toHaveTextContent('Visita: feita');
    expect(acompanhamento).toHaveTextContent('Compilação · formador: agora');
    expect(acompanhamento).toHaveTextContent('Relatório ao município: a seguir');
    expect(acompanhamento).toHaveTextContent(/Compilação até \d\d\/\d\d \(15 dias úteis\)/);
    const avaliacao = within(z4).getByRole('region', { name: /avaliação · / });
    expect(avaliacao).toHaveTextContent('Inserção · prof. da rede: agora');
    expect(avaliacao).toHaveTextContent('Inserção até 20 dias úteis após a consolidação · aguarda professor(a) da rede');
  });

  test('T7.1-05: com a compilação feita, a nota fala da etapa atual, o relatório ao município', async () => {
    renderTelaSemaforo(`${R}/coordenador`, comCompilacaoFeita(DADOS));
    const z4 = await screen.findByRole('region', { name: /Cartões em etapas/ });
    const acompanhamento = within(z4).getByRole('region', { name: /acompanhamento · / });
    expect(acompanhamento).toHaveTextContent('Relatório ao município: agora');
    expect(acompanhamento).toHaveTextContent('Relatório ao município a fazer');
    expect(acompanhamento).not.toHaveTextContent('Compilação até');
  });

  test('T7.1-06 e T7.1-07: as pendências com o plural certo e o "Conferir e enviar" desabilitado, com o motivo', async () => {
    renderTelaSemaforo(`${R}/coordenador`, comCiclo3Enviado(DADOS));
    const z5 = await screen.findByRole('region', { name: /Pendências/ });
    expect(z5).toHaveTextContent(/\d+ feedbacks? abertos?/);
    expect(z5).toHaveTextContent(/1 visita atrasada/);
    expect(z5).toHaveTextContent(/1 evidência faltando/);
    expect(z5).toHaveTextContent(/0 justificativas/);
    const z6 = zona('Relatório do ciclo · montando sozinho');
    expect(z6).not.toHaveTextContent('aguarda envio');
    expect(z6).toHaveTextContent(/\d+ de \d+ formações e visitas previstas já registradas\. O relatório do Ciclo 4 · 2026 abre para conferência em 02\/01\./);
    const botao = within(z6).getByRole('button', { name: 'Conferir e enviar' });
    expect(botao).toHaveAttribute('aria-disabled', 'true');
    expect(botao).toHaveAccessibleDescription(/O relatório do Ciclo 4 · 2026 abre para conferência em 02\/01\./);
    // O texto do botão desabilitado com 4,5:1 sobre o fundo claro (a regra do dono é AA duro).
    expect(contraste(VISUAL_SEMAFORO.tons.neutro.texto, VISUAL_SEMAFORO.tons.neutro.fundo)).toBeGreaterThanOrEqual(4.5);
    expect(botao).toHaveStyle({ color: VISUAL_SEMAFORO.tons.neutro.texto, background: VISUAL_SEMAFORO.tons.neutro.fundo });
  });

  test('Z6: o relatório do ciclo anterior que ainda não foi enviado aparece na porta, com o prazo e o link para a 7.3', async () => {
    // O relatório do Ciclo 3 da coordenadora venceu em 26/10 sem envio, sem nada a justificar (0 justificativas).
    renderTelaSemaforo(`${R}/coordenador`, DADOS);
    const z6 = await screen.findByRole('region', { name: 'Relatório do ciclo · montando sozinho' });
    expect(z6).toHaveTextContent('Relatório do Ciclo 3 · 2026 aguarda envio · prazo vencido em 26/10');
    expect(within(z6).queryByRole('button')).toBeNull();
    const link = within(z6).getByRole('link', { name: 'Conferir e enviar' });
    expect(link).toHaveAttribute('href', `${R}/coordenador/relatorio`);
    // O leitor de tela ouve de qual ciclo é o relatório que o botão abre.
    expect(link).toHaveAccessibleDescription('Relatório do Ciclo 3 · 2026 aguarda envio · prazo vencido em 26/10');
    // O do ciclo atual continua se montando, como linha de apoio, com o nome do ciclo.
    expect(z6).toHaveTextContent(/formações e visitas previstas já registradas\. O relatório do Ciclo 4 · 2026 abre para conferência em 02\/01\./);
  });

  test('Z6: ainda no prazo, o aviso diz até quando', async () => {
    renderTelaSemaforo(`${R}/coordenador`, { ...DADOS, data_referencia: '2026-10-22' });
    const z6 = await screen.findByRole('region', { name: 'Relatório do ciclo · montando sozinho' });
    expect(z6).toHaveTextContent('Relatório do Ciclo 3 · 2026 aguarda envio · prazo até 26/10');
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
    renderTelaSemaforo(`${R}/coordenador`, DADOS);
    await screen.findByRole('heading', { level: 1, name: 'Painel do ciclo do coordenador' });
    await user.selectOptions(screen.getByLabelText('Ver como'), 'formador');
    await user.click(screen.getByRole('button', { name: 'Abrir' }));
    await screen.findByRole('heading', { level: 1, name: 'Registro rápido da atividade' });
    await user.click(within(screen.getByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: 'Meu ciclo' }));
    await screen.findByRole('heading', { level: 1, name: 'Painel do ciclo do coordenador' });
    expect(screen.getByText('Formador', { selector: '.sem-selo span' })).toBeInTheDocument();
    const z4 = zona(/Cartões em etapas/);
    expect(within(z4).queryByRole('region', { name: /avaliação · / })).toBeNull();
    expect(within(z4).getByRole('region', { name: /acompanhamento · / })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /Pendências/ })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Relatório do ciclo · montando sozinho' })).toBeNull();
    // O "Como ler" fala só das zonas que ele vê (1 a 4).
    expect(screen.getByText('Cartões em etapas:')).toBeInTheDocument();
    expect(screen.queryByText('Pendências:')).toBeNull();
    expect(screen.queryByText('Relatório do ciclo:')).toBeNull();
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
    // WCAG 2.5.3: o nome do link contém o número que aparece ("2 / 2"), para quem usa comando de voz.
    const formacoes = within(linha).getByRole('link', { name: /^Formações, previstas \/ realizadas: \d+ \/ \d+; ver os registros$/ });
    expect(formacoes).toHaveAttribute('href', `${R}/coordenador/registros?municipio=${MEUS[0]!.id}&familia=A`);
    expect(within(linha).getByRole('link', { name: /^Visitas, previstas \/ realizadas: / })).toHaveAttribute('href', `${R}/coordenador/registros?municipio=${MEUS[0]!.id}&familia=C`);
    expect(linha).toHaveTextContent('100% · Verde');
    const total = within(tabela).getByRole('row', { name: /^Total/ });
    expect(within(total).queryByRole('link')).toBeNull();
    // O "0 / 0" não tem registro para abrir: fica em texto.
    expect(within(tabela).getAllByText('0 / 0', { selector: 'td span' }).length).toBeGreaterThan(0);
    expect(within(tabela).queryByRole('link', { name: /: 0 \/ 0;/ })).toBeNull();
    expect(total).toHaveTextContent(/(\d+) de \1$/);
  });

  test('T7.3-05 e N57: de onde vêm os números, com a evidência, e o link para todos os registros do ciclo', async () => {
    renderTelaSemaforo(`${R}/coordenador/relatorio`, DADOS);
    const z4 = await screen.findByRole('region', { name: /De onde vêm os números/ });
    const itens = within(z4).getAllByRole('listitem');
    expect(itens).toHaveLength(3);
    // Como no desenho, as origens se misturam: as 2 formações mais recentes e a visita mais recente (o I3 soma as duas).
    expect(itens.map((i) => i.textContent?.match(/^\d+[ªº] (formação|acompanhamento)/)?.[1])).toEqual(['formação', 'formação', 'acompanhamento']);
    expect(within(z4).getByRole('link', { name: /^ver os \d+ registros do ciclo$/ })).toHaveAttribute('href', `${R}/coordenador/registros`);
  });

  test('T7.3-04, T7.3-06 e N58: a justificativa é obrigatória, as 2 confirmações liberam o envio, e a nova data reprograma (D24)', async () => {
    const user = userEvent.setup();
    const { dados, acao } = comNaoRealizado(DADOS);
    renderTelaSemaforo(`${R}/coordenador/relatorio`, dados);
    const z3 = await screen.findByRole('region', { name: /Não realizado: uma frase por atividade/ });
    const justificativa = within(z3).getByLabelText(/^Justificativa/);
    expect(justificativa).toBeRequired();
    // O texto de exemplo diz o tipo da atividade, como no desenho ("motivo da visita não realizada").
    expect(justificativa).toHaveAttribute('placeholder', 'motivo da formação não realizada');
    const z5 = zona(/Conferir e enviar/);
    const enviar = within(z5).getByRole('button', { name: 'Enviar relatório do ciclo' });
    expect(enviar).toHaveAttribute('aria-disabled', 'true');
    expect(enviar).toHaveAccessibleDescription(/marque "Conferi os números com os meus registros".*escreva 1 justificativa/);
    // Desabilitado sem transparência: o texto escuro sobre o fundo claro dá 4,5:1.
    expect(enviar).toHaveStyle({ color: VISUAL_SEMAFORO.tons.neutro.texto, background: VISUAL_SEMAFORO.tons.neutro.fundo });
    await user.click(enviar);
    expect(zona(/^Relatório do Ciclo/)).toHaveTextContent('Rascunho do sistema');

    await user.type(justificativa, 'A Secretaria pediu para adiar.');
    // Uma data que já passou (no Ciclo 4 em andamento) faria a ação nascer atrasada: o aviso vem antes do envio.
    const nova = within(z3).getByLabelText('Nova data (reprogramação)');
    expect(nova).toHaveAttribute('min', dados.data_referencia);
    await user.type(nova, '2026-11-10');
    expect(nova).toHaveAccessibleDescription(/A nova data não pode ser antes de hoje \(07\/12\/2026\)\./);
    // O campo fica inválido e o erro é anunciado quando aparece.
    expect(nova).toHaveAttribute('aria-invalid', 'true');
    expect(within(z3).getByRole('alert')).toHaveTextContent('A nova data não pode ser antes de hoje (07/12/2026).');
    await user.click(within(z5).getByLabelText('Conferi os números com os meus registros'));
    await user.click(within(z5).getByLabelText('Justifiquei tudo o que não foi realizado'));
    expect(enviar).toHaveAttribute('aria-disabled', 'false');
    await user.click(enviar);
    expect(within(z5).getByRole('alert')).toHaveTextContent('A nova data não pode ser antes de hoje (07/12/2026).');
    expect(zona(/^Relatório do Ciclo/)).toHaveTextContent('Rascunho do sistema');

    await user.clear(nova);
    await user.type(nova, '2026-12-10');
    expect(z3).toHaveTextContent('10/12/2026 · entra no Ciclo 4');
    expect(nova).not.toHaveAttribute('aria-invalid');
    await user.click(enviar);
    // O botão some com o envio: o foco vai para a confirmação, que o leitor de tela lê (WCAG 2.4.3).
    expect(within(z5).getByText('Relatório enviado em 07/12/2026.')).toHaveFocus();
    expect(zona(/^Relatório do Ciclo/)).toHaveTextContent('enviado em 07/12');
    expect(within(z3).getByLabelText(/^Justificativa/)).toHaveAttribute('readonly');
    expect(dados.acoes_plano.find((a) => a.id === acao)?.reprogramada_para).toBeUndefined();

    // Na Tela 6, o relatório do Ciclo 3 da coordenadora passa a "enviado".
    await user.selectOptions(screen.getByLabelText('Ver como'), 'pedagogica');
    await user.click(screen.getByRole('button', { name: 'Abrir' }));
    await screen.findByRole('heading', { level: 1, name: 'Painel da gestora pedagógica' });
    const dela = (): HTMLElement =>
      within(zona('Relatórios do ciclo · Ciclo 3'))
        .getAllByRole('listitem')
        .find((i) => i.textContent?.startsWith(HISTORIA_DOS_RELATORIOS.atrasado.coordenador))!;
    expect(dela()).toHaveTextContent('enviado');
    expect(dela()).not.toHaveTextContent('não enviado');

    // A gestora pedagógica reabre; a 7.1 da coordenadora avisa, e o reenvio fica na linha da Tela 6, com o dia.
    await user.click(within(dela()).getByRole('button', { name: /^Reabrir o relatório de / }));
    await user.type(within(dela()).getByLabelText('Motivo da reabertura (obrigatório)'), 'Faltou a evidência.');
    await user.click(within(dela()).getByRole('button', { name: 'Reabrir relatório' }));
    expect(dela()).toHaveTextContent('reaberto');
    await user.selectOptions(screen.getByLabelText('Ver como'), 'coordenador');
    await user.click(screen.getByRole('button', { name: 'Abrir' }));
    const z6 = await screen.findByRole('region', { name: 'Relatório do ciclo · montando sozinho' });
    expect(z6).toHaveTextContent('Relatório do Ciclo 3 · 2026 foi reaberto e aguarda o reenvio');
    await user.click(within(z6).getByRole('link', { name: 'Conferir e enviar' }));
    await screen.findByRole('heading', { level: 1, name: 'Relatório do ciclo: conferir e enviar' });
    await user.click(screen.getByLabelText('Conferi os números com os meus registros'));
    await user.click(screen.getByLabelText('Justifiquei tudo o que não foi realizado'));
    await user.click(screen.getByRole('button', { name: 'Enviar relatório do ciclo' }));
    await user.selectOptions(screen.getByLabelText('Ver como'), 'pedagogica');
    await user.click(screen.getByRole('button', { name: 'Abrir' }));
    await screen.findByRole('heading', { level: 1, name: 'Painel da gestora pedagógica' });
    expect(dela()).toHaveTextContent('Reaberto em 07/12/2026 pela gestora pedagógica: Faltou a evidência. · reenviado pelo coordenador em 07/12/2026');
  });

  test('sem nada a justificar, só "Conferi os números" libera o envio (Matheus, 22/12/2026)', async () => {
    const user = userEvent.setup();
    renderTelaSemaforo(`${R}/coordenador/relatorio`, DADOS);
    expect(await screen.findByText(/^Nada a justificar/)).toBeInTheDocument();
    const z5 = zona(/Conferir e enviar/);
    expect(within(z5).getAllByRole('checkbox')).toHaveLength(1);
    const enviar = within(z5).getByRole('button', { name: 'Enviar relatório do ciclo' });
    expect(enviar).toHaveAttribute('aria-disabled', 'true');
    expect(enviar).toHaveAccessibleDescription('Para enviar, marque "Conferi os números com os meus registros".');

    await user.click(within(z5).getByLabelText('Conferi os números com os meus registros'));
    expect(enviar).toHaveAttribute('aria-disabled', 'false');
    await user.click(enviar);
    expect(within(z5).getByText('Relatório enviado em 07/12/2026.')).toHaveFocus();
  });

  test('WCAG 1.3.1: com 2 atividades não realizadas, cada campo diz de qual ação e município é', async () => {
    const { dados, acoes } = comDoisNaoRealizados(DADOS);
    renderTelaSemaforo(`${R}/coordenador/relatorio`, dados);
    const z3 = await screen.findByRole('region', { name: /Não realizado: uma frase por atividade/ });
    expect(within(z3).getAllByRole('textbox')).toHaveLength(2);
    const literal = (t: string): RegExp => new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    for (const id of acoes) {
      const a = dados.acoes_plano.find((x) => x.id === id)!;
      const municipio = nomeDe(MEUS.find((m) => m.id === a.municipio)!);
      for (const campo of [within(z3).getAllByLabelText(/^Justificativa/), within(z3).getAllByLabelText('Nova data (reprogramação)')].map((cs) =>
        cs.find((c) => c.id.endsWith(`-${id}`))!,
      )) {
        expect(campo).toHaveAccessibleDescription(literal(municipio));
        expect(campo).toHaveAccessibleDescription(literal(ACOES_DO_PLANO[a.acao]!.nome));
      }
    }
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

describe('Resultados dos meus municípios (X-05) e Registros do ciclo (X-08)', { timeout: 30000 }, () => {
  test('o agregado da pesquisa com os 6 itens do desenho, o NPS médio e a caixa de anonimato', async () => {
    renderTelaSemaforo(`${R}/coordenador/resultados`, DADOS);
    await screen.findByRole('heading', { level: 1, name: 'Resultados dos meus municípios' });
    const z1 = zona(/Como meus municípios avaliam/);
    expect(z1).toHaveTextContent('Resultado agregado do Ciclo 3 · 2026 · escala de 1 a 4');
    for (const rotulo of ['Cumprimento do cronograma', 'Qualidade das formações', 'Presença e comunicação', 'Apoio nas avaliações', 'Uso das coleções', 'Avanço nas aprendizagens']) {
      expect(within(z1).getByText(rotulo)).toBeInTheDocument();
    }
    expect(z1).toHaveTextContent(/NPS médio · \d+ respostas no prazo● (Verde|Amarelo|Vermelho) \d+,\d\d/);
    expect(z1).toHaveTextContent('Sem identificação dos respondentes e sem o registro do momento reservado.');
    expect(within(z1).getByRole('button', { name: 'Ver tabela' })).toBeInTheDocument();
  });

  test('v3 p08 Z3: a barra tem a cor da faixa, o NPS vem numa pílula com o nome da cor, e o número tem 2 casas (decisão 30)', async () => {
    const user = userEvent.setup();
    const ids = new Set(MEUS.map((m) => m.id));
    const minhas = DADOS.respostas.filter((r) => ids.has(r.municipio) && r.ciclo === '2026.3' && r.no_prazo).slice(0, 3);
    // 3 respostas: o 1º item com 3, 3 e 2 (média 2,666…: "2,66", âmbar); os outros com 4 (verde); NPS 8, 8 e 9 (8,333…: âmbar).
    const notas = [3, 3, 2];
    const respostas = [
      ...DADOS.respostas.filter((r) => !ids.has(r.municipio) || r.ciclo !== '2026.3'),
      ...minhas.map((r, i) => ({ ...r, itens: [notas[i]!, 4, 4, 4, 4, 4], nps: i === 2 ? 9 : 8 })),
    ];
    renderTelaSemaforo(`${R}/coordenador/resultados`, { ...DADOS, respostas });
    const z1 = await screen.findByRole('region', { name: /Como meus municípios avaliam/ });
    const item = (rotulo: string): HTMLElement => within(z1).getByText(rotulo).closest('li')!;
    const barra = (rotulo: string): HTMLElement => item(rotulo).querySelector('[aria-hidden="true"] > span')!;
    // A faixa também em texto (WCAG 1.4.1): o leitor de tela ouve "Amarelo".
    expect(item('Cumprimento do cronograma')).toHaveTextContent('2,66 de 4, Amarelo');
    expect(item('Qualidade das formações')).toHaveTextContent('4,00 de 4, Verde');
    expect(z1).toHaveTextContent('Barras: verde a partir de 3,25 · amarelo a partir de 2,50 · vermelho abaixo de 2,50');
    expect(barra('Cumprimento do cronograma')).toHaveStyle({ background: VISUAL_SEMAFORO.forte.amarelo, width: `${(8 / 3 / 4) * 100}%` });
    expect(barra('Qualidade das formações')).toHaveStyle({ background: VISUAL_SEMAFORO.forte.verde, width: '100%' });
    const nps = within(z1).getByText('Amarelo 8,33');
    expect(nps.closest('.sem-selo')).toHaveStyle({ color: VISUAL_SEMAFORO.tons.amarelo.texto });
    // A tabela do "Ver tabela" mostra as mesmas 2 casas.
    await user.click(within(z1).getByRole('button', { name: 'Ver tabela' }));
    const tabela = within(z1).getByRole('table');
    expect(within(tabela).getByRole('row', { name: /^Cumprimento do cronograma/ })).toHaveTextContent('2,66');
    expect(within(tabela).getByRole('row', { name: /^NPS médio/ })).toHaveTextContent('8,33');
  });

  test('pergunta 20: com menos de 3 respostas, nada aparece', async () => {
    const ids = new Set(MEUS.map((m) => m.id));
    renderTelaSemaforo(`${R}/coordenador/resultados`, { ...DADOS, respostas: DADOS.respostas.filter((r) => !ids.has(r.municipio)) });
    const z1 = await screen.findByRole('region', { name: /Como meus municípios avaliam/ });
    expect(z1).toHaveTextContent('Ainda não há respostas suficientes para mostrar sem identificar quem respondeu.');
    expect(within(z1).queryByText('Cumprimento do cronograma')).toBeNull();
  });

  test('D21 e F-5: a devolutiva trimestral e a da observação de formação chegam com o texto, da mais nova à mais antiga, sem link para a Ficha', async () => {
    renderTelaSemaforo(`${R}/coordenador/resultados`, DADOS);
    const z2 = await screen.findByRole('region', { name: /Devolutivas recebidas/ });
    const itens = within(z2).getAllByRole('listitem');
    const { data, texto } = HISTORIA_DO_COORDENADOR.devolutiva_trimestral;
    expect(itens[0]).toHaveTextContent(`Devolutiva trimestral · ${data.slice(8)}/${data.slice(5, 7)}Gestora de referência${texto}`);
    expect(itens[1]).toHaveTextContent(/^Observação de formação · \d\d\/\d\dGestora pedagógica · /);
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
    // A família aparece com o nome ao lado da letra, para quem enxerga (no leitor de tela, uma vez só).
    expect(within(linhas[0]!).getByText(FAMILIAS.A.nome, { selector: '[aria-hidden="true"]' })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Família'), '');
    expect(within(screen.getByRole('table')).getAllByRole('row').length - 1).toBeGreaterThan(linhas.length);
    // A coluna traz presença, etapa concluída ou nada, conforme a família.
    expect(screen.getByRole('columnheader', { name: 'Resultado' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voltar ao relatório do ciclo' })).toHaveAttribute('href', `${R}/coordenador/relatorio`);
  });

  test('X-08: 20 registros e o "Mostrar mais"; filtro sem resultado diz isso e oferece "Limpar filtros"', async () => {
    const user = userEvent.setup();
    renderTelaSemaforo(`${R}/coordenador/registros?municipio=0`, DADOS);
    expect(await screen.findByText('Nenhum registro do ciclo com estes filtros.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    expect(screen.getByText(/^\d+ registros$/)).toHaveFocus();
    const linhas = () => within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(linhas()).toHaveLength(20);
    await user.click(screen.getByRole('button', { name: /^Mostrar mais \(20 de \d+\)$/ }));
    expect(linhas().length).toBeGreaterThan(20);
    expect(linhas()[20]).toHaveFocus();
  });
});
