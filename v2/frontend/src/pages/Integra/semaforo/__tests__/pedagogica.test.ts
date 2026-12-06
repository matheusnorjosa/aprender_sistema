/**
 * Tela 6 · Painel da gestora pedagógica (desenho V3, p7; especificação de fidelidade, T6-02 a T6-07 e X-04): as contas
 * da tela, sem React. Quem observar (1 por coordenador por semestre, com prioridade para amarelo e vermelho), a
 * situação de cada relatório do ciclo (prévia, enviado, reaberto, não enviado) e as tarefas de resposta aos vermelhos.
 */
import { describe, expect, test } from 'vitest';

import { previaDoIndicador3 } from '../coordenador';
import {
  avaliarMunicipio,
  cicloDaData,
  gerarDadosSemaforo,
  HISTORIA_DO_COORDENADOR,
  HISTORIA_DOS_RELATORIOS,
  HISTORIAS_SEMAFORO,
  periodoDoCiclo,
  type DadosSemaforo,
} from '../dados';
import {
  coordenadoresDaPedagogica,
  datasDasObservacoes,
  deveRelatorio,
  errosDaObservacao,
  ciclosDoAno,
  coordenadoresComPreviaBaixa,
  municipiosDoCoordenador,
  nomeDoMes,
  observacoesAFazer,
  observacoesDoMunicipio,
  observacoesIniciais,
  prazoDoRelatorioDoCiclo,
  previaDoCoordenador,
  relatoriosPendentes,
  respostaAosVermelhos,
  semestreDe,
  situacaoDoRelatorio,
  type NovaObservacao,
  type ObservacaoFormacao,
} from '../pedagogica';
import { PARAMETROS_PADRAO } from '../parametros';

const DADOS = gerarDadosSemaforo();
const SITUACOES = DADOS.municipios.map((m) => avaliarMunicipio(DADOS, m.id));
const HOJE = DADOS.data_referencia;
const doMunicipio = (h: { nome: string; uf: string }) => DADOS.municipios.find((m) => m.nome === h.nome && m.uf === h.uf)!;
const HORIZONTE = doMunicipio(HISTORIAS_SEMAFORO.vermelho_prazo_hoje);
const SOBRAL = doMunicipio(HISTORIAS_SEMAFORO.em_recuperacao);
const COORDENADORES = coordenadoresDaPedagogica(DADOS, SITUACOES);
const CICLO = periodoDoCiclo(DADOS.ciclo_atual);
const corDe = (id: number) => SITUACOES.find((s) => s.municipio === id)!.cor_vigente;

const observacao = (coordenador: number, municipio: number, data: string): ObservacaoFormacao => ({
  id: 1,
  coordenador,
  municipio,
  data,
  formacao: 'Formação do 1º ano',
  quem_conduziu: 'coordenador',
  roteiro: [],
  pontos_fortes: '',
  aspectos_a_melhorar: '',
  devolutiva: 'Boa condução.',
  enviar_pdi: true,
});

describe('a gestora pedagógica da demonstração e o semestre do calendário', () => {
  test('o semestre do calendário: 1º de janeiro a junho, 2º de julho a dezembro', () => {
    expect(semestreDe('2026-12-07')).toEqual({ inicio: '2026-07-01', fim: '2026-12-31', texto: '2º semestre de 2026' });
    expect(semestreDe('2027-03-10')).toEqual({ inicio: '2027-01-01', fim: '2027-06-30', texto: '1º semestre de 2027' });
  });

  test('os coordenadores dela são os de uma gerência só: a primeira com município em vermelho (Horizonte)', () => {
    expect(COORDENADORES.length).toBeGreaterThan(1);
    expect(new Set(COORDENADORES.map((c) => c.gerencia)).size).toBe(1);
    expect(COORDENADORES.some((c) => municipiosDoCoordenador(DADOS, c.id).some((m) => m.id === HORIZONTE.id))).toBe(true);
    const nomes = COORDENADORES.map((c) => c.nome);
    expect(nomes).toEqual([...nomes].sort((a, b) => a.localeCompare(b, 'pt-BR')));
  });

  test('o nome do mês por extenso, com ou sem o ano', () => {
    expect(nomeDoMes('2026-11')).toBe('novembro');
    expect(nomeDoMes('2025-12', true)).toBe('dezembro de 2025');
  });
});

describe('T6-03: observações de formação a fazer', () => {
  const linhas = observacoesAFazer(DADOS, SITUACOES, COORDENADORES, []);

  test('sem nenhuma observação, todos os coordenadores entram, na ordem vermelho, amarelo e verde', () => {
    expect(linhas.map((l) => l.coordenador.id).sort()).toEqual(COORDENADORES.map((c) => c.id).sort());
    const ordem = { vermelho: 0, amarelo: 1, verde: 2 } as const;
    const gravidades = linhas.map((l) => ordem[l.cor]);
    expect(gravidades).toEqual([...gravidades].sort((a, b) => a - b));
    expect(linhas[0]!.cor).toBe('vermelho');
  });

  test('o motivo e os municípios: em alerta, os do alerta, o pior primeiro; na amostra, todos os do coordenador (em verde)', () => {
    const vermelha = linhas[0]!;
    expect(vermelha.motivo).toBe('Município em amarelo/vermelho: observação no ciclo');
    expect(vermelha.municipios[0]!.municipio.id).toBe(HORIZONTE.id);
    expect(vermelha.municipios.every(({ municipio, cor }) => cor !== 'verde' && corDe(municipio.id) === cor)).toBe(true);
    for (const l of linhas.filter((x) => x.cor === 'amarelo')) expect(l.motivo).toBe('Município em amarelo: observação no ciclo');
    const amostras = linhas.filter((x) => x.cor === 'verde');
    expect(amostras.length).toBeGreaterThan(0);
    for (const l of amostras) {
      expect(l.motivo).toBe('Amostra semestral');
      // A amostra observa o coordenador em qualquer formação dele (V2, coleta 6): a gestora escolhe o município na Z3.
      expect(l.municipios.map((x) => x.municipio.id)).toEqual(municipiosDoCoordenador(DADOS, l.coordenador.id).map((m) => m.id));
      expect(l.municipios.every((x) => x.cor === 'verde')).toBe(true);
      expect(l.prazo).toBe('2026-12-31');
      expect(l.desde).toBe('2026-07-01');
    }
  });

  test('no alerta, vale a observação do ciclo, e o prazo é o fim do ciclo (V2 p14 "no ciclo"; p7 "até 31/12"), ou o da tarefa, se vence antes', () => {
    for (const l of linhas.filter((x) => x.cor !== 'verde')) {
      expect(l.desde).toBe(CICLO.inicio);
      // A tarefa "observação de formação" nasceu na publicação de 06/11, com prazo de 2 meses (06/01): passa do ciclo.
      expect(l.prazo).toBe(CICLO.fim);
    }
    const semTarefa = observacoesAFazer({ ...DADOS, tarefas: [] }, SITUACOES, COORDENADORES, []);
    expect(semTarefa[0]!.prazo).toBe(CICLO.fim);
    // A tarefa aberta de um ciclo antigo, já vencida, continua vencida.
    const doAlerta = DADOS.tarefas.find(
      (t) => t.chave === 'observacao_formacao' && linhas[0]!.municipios.some((x) => x.municipio.id === t.municipio),
    )!;
    const antiga = { ...doAlerta, id: -1, prazo_em: '2026-11-11' };
    expect(observacoesAFazer({ ...DADOS, tarefas: [...DADOS.tarefas, antiga] }, SITUACOES, COORDENADORES, [])[0]!.prazo).toBe('2026-11-11');
  });

  test('1 por coordenador por semestre: a do semestre tira a amostra; no alerta, só a observação do ciclo vale', () => {
    const verde = linhas.find((l) => l.cor === 'verde')!.coordenador.id;
    const vermelho = linhas[0]!.coordenador.id;
    // Antes do ciclo atual, mas dentro do semestre.
    const antesDoCiclo = '2026-08-19';
    const comAntigas = observacoesAFazer(DADOS, SITUACOES, COORDENADORES, [
      observacao(verde, municipiosDoCoordenador(DADOS, verde)[0]!.id, antesDoCiclo),
      observacao(vermelho, HORIZONTE.id, antesDoCiclo),
    ]);
    expect(comAntigas.some((l) => l.coordenador.id === verde)).toBe(false);
    expect(comAntigas.some((l) => l.coordenador.id === vermelho)).toBe(true);
    // Plano aprovado de 02/12 e p7 Z2: 1 por coordenador. Uma observação no ciclo, em qualquer município dele, tira a
    // linha (a observação por município da V2 p14 é pergunta em Para validar).
    expect(linhas[0]!.municipios.length).toBeGreaterThan(1);
    const noCiclo = observacoesAFazer(DADOS, SITUACOES, COORDENADORES, [observacao(vermelho, HORIZONTE.id, HOJE)]);
    expect(noCiclo.some((l) => l.coordenador.id === vermelho)).toBe(false);
    // A do semestre anterior não conta.
    const doOutroSemestre = observacoesAFazer(DADOS, SITUACOES, COORDENADORES, [observacao(verde, HORIZONTE.id, '2026-05-20')]);
    expect(doOutroSemestre.some((l) => l.coordenador.id === verde)).toBe(true);
  });

  test('as observações já feitas na demonstração: a amostra de um coordenador não, um sim, antes do ciclo atual', () => {
    const iniciais = observacoesIniciais(DADOS, COORDENADORES);
    expect(iniciais.map((o) => o.coordenador)).toEqual(COORDENADORES.filter((_, i) => i % 2 === 1).map((c) => c.id));
    for (const o of iniciais) {
      expect(o.data >= '2026-07-01' && o.data < CICLO.inicio).toBe(true);
      expect(municipiosDoCoordenador(DADOS, o.coordenador).some((m) => m.id === o.municipio)).toBe(true);
    }
    expect(new Set(iniciais.map((o) => o.id)).size).toBe(iniciais.length);
  });

  test('as datas das observações do município: as da Tela 6 (também a amostra, sem tarefa) e as tarefas concluídas, sem repetir', () => {
    const tarefa = DADOS.tarefas.find((t) => t.chave === 'observacao_formacao' && t.concluida_em !== null)!;
    const coordenador = COORDENADORES[0]!.id;
    const datas = datasDasObservacoes(DADOS, [
      observacao(coordenador, tarefa.municipio, '2026-11-20'),
      // A mesma data da tarefa concluída (a observação que a concluiu) não se repete.
      observacao(coordenador, tarefa.municipio, tarefa.concluida_em!),
      // A de outro município fica de fora.
      observacao(coordenador, DADOS.municipios.find((m) => m.id !== tarefa.municipio)!.id, '2026-11-21'),
    ], tarefa.municipio);
    const concluidas = DADOS.tarefas
      .filter((t) => t.municipio === tarefa.municipio && t.chave === 'observacao_formacao' && t.concluida_em !== null)
      .map((t) => t.concluida_em!);
    expect(datas).toEqual([...new Set([...concluidas, '2026-11-20'])].sort());
    // A observação de antes de a tarefa nascer fecha a tarefa no dia em que ela nasceu: uma data só, a da observação.
    const nascida = { ...tarefa, criada_em: '2026-11-06', concluida_em: '2026-11-06' };
    const soAObservacao = datasDasObservacoes({ ...DADOS, tarefas: [nascida] }, [observacao(coordenador, tarefa.municipio, '2026-11-03')], tarefa.municipio);
    expect(soAObservacao).toEqual(['2026-11-03']);
  });

  test('as observações do município na Ficha: duas no mesmo dia são duas, com o coordenador e a origem de cada uma', () => {
    const tarefa = DADOS.tarefas.find((t) => t.chave === 'observacao_formacao' && t.concluida_em !== null)!;
    const [a, b] = COORDENADORES;
    const lista = observacoesDoMunicipio(
      DADOS,
      [
        { ...observacao(a!.id, tarefa.municipio, '2026-11-20'), id: 1 },
        { ...observacao(b!.id, tarefa.municipio, '2026-11-20'), id: 2 },
      ],
      tarefa.municipio,
    );
    const doDia = lista.filter((o) => o.data === '2026-11-20');
    expect(doDia.map((o) => [o.coordenador, o.origem])).toEqual([
      [a!.id, 'tela6'],
      [b!.id, 'tela6'],
    ]);
    // A tarefa concluída pela tela Tarefas tem a origem dela, sem coordenador; as chaves não se repetem.
    expect(lista.find((o) => o.data === tarefa.concluida_em)).toMatchObject({ origem: 'tarefa', coordenador: null });
    expect(new Set(lista.map((o) => o.chave)).size).toBe(lista.length);
  });
});

describe('T6-04: o registro da observação', () => {
  const nova = (mudar: Partial<NovaObservacao>): NovaObservacao => {
    const { id: _id, ...resto } = observacao(1, 1, HOJE);
    return { ...resto, ...mudar };
  };

  test('completa, não tem erro', () => {
    expect(errosDaObservacao(nova({}), HOJE)).toEqual({});
  });

  test('a formação observada e a devolutiva ao coordenador são obrigatórias', () => {
    expect(errosDaObservacao(nova({ formacao: '  ', devolutiva: '' }), HOJE)).toEqual({
      formacao: 'Escreva a formação observada.',
      devolutiva: 'Escreva a devolutiva ao coordenador.',
    });
  });

  test('a data é do semestre, até hoje', () => {
    expect(errosDaObservacao(nova({ data: '' }), HOJE).data).toBe('Informe a data (dia, mês e ano).');
    expect(errosDaObservacao(nova({ data: '2026-12-08' }), HOJE).data).toBe('A data não pode ser depois de hoje (07/12/2026).');
    expect(errosDaObservacao(nova({ data: '2026-06-30' }), HOJE).data).toBe(
      'A data precisa ser do 2º semestre de 2026: de 01/07/2026 até hoje (07/12/2026).',
    );
  });

  test('no alerta, a data é do ciclo atual: a de antes dele não tira a linha da lista, então dá erro', () => {
    expect(errosDaObservacao(nova({ data: '2026-10-19' }), HOJE, CICLO.inicio).data).toBe(
      'A observação do município em amarelo ou vermelho precisa ser deste ciclo: de 20/10/2026 até hoje (07/12/2026).',
    );
    expect(errosDaObservacao(nova({ data: CICLO.inicio }), HOJE, CICLO.inicio)).toEqual({});
  });
});

describe('T6-06 e X-04 (i4 p07): relatórios do ciclo', () => {
  const [c] = COORDENADORES;
  const em = (hoje: string, dados: DadosSemaforo = DADOS): DadosSemaforo => ({ ...dados, data_referencia: hoje });
  /** Os relatórios do ciclo do coordenador (todos, ou só os do município) voltam a rascunho: não enviados. */
  const semEnviar = (coordenador: number, ciclo: string, municipio?: number): DadosSemaforo => ({
    ...DADOS,
    relatorios_ciclo: DADOS.relatorios_ciclo.map((r) =>
      r.coordenador === coordenador && r.ciclo === ciclo && (municipio === undefined || r.municipio === municipio)
        ? { ...r, situacao: 'rascunho', enviado_em: null }
        : r,
    ),
  });

  test('o prazo é o 5º dia útil após o fim do ciclo, o mesmo do calendário', () => {
    // Ciclo 3 · 2026: de 06/08 a 19/10 (segunda-feira); Ciclo 4 · 2026: até 02/01/2027 (i4 p07: "Prazo: ... (26/10)").
    expect(prazoDoRelatorioDoCiclo('2026.3')).toBe('2026-10-26');
    expect(prazoDoRelatorioDoCiclo('2026.4')).toBe('2027-01-08');
    expect(prazoDoRelatorioDoCiclo('2026.4')).toBe(periodoDoCiclo('2026.4').prazo_relatorio);
  });

  test('durante o ciclo, "prévia" (E-7): a prévia só existe com o ciclo em andamento', () => {
    expect(situacaoDoRelatorio(DADOS, c!.id, DADOS.ciclo_atual, [])).toBe('previa');
    expect(previaDoCoordenador(DADOS, c!.id)).toBe(100);
  });

  test('a prévia é a do Indicador 3 do coordenador pelos registros dele (previaDoIndicador3), somando os municípios', () => {
    expect(previaDoCoordenador(DADOS, c!.id)).toBe(previaDoIndicador3(DADOS, DADOS.ciclo_atual, HOJE, { coordenador: c!.id }).percentual);
    // Sem os registros e os cartões do ciclo em andamento, nada do previsto foi feito: a prévia cai, e ele entra no cartão 2.
    const noCiclo = (data: string | null) => data !== null && cicloDaData(data) === DADOS.ciclo_atual;
    const semRegistros: DadosSemaforo = {
      ...DADOS,
      registros: DADOS.registros.filter((r) => !(r.coordenador === c!.id && noCiclo(r.data))),
      cartoes: DADOS.cartoes.filter((k) => !(k.coordenador === c!.id && noCiclo(k.etapas[0].data))),
    };
    expect(previaDoCoordenador(semRegistros, c!.id)).toBe(0);
    // Na demonstração, só a coordenadora da história do Ciclo 4 (`HISTORIA_DO_COORDENADOR`) já está abaixo de 90%.
    const daHistoria = COORDENADORES.filter((x) => x.nome === HISTORIA_DO_COORDENADOR.coordenador).map((x) => x.id);
    expect(coordenadoresComPreviaBaixa(DADOS, COORDENADORES).map((x) => x.id)).toEqual(daHistoria);
    expect(coordenadoresComPreviaBaixa(semRegistros, COORDENADORES).map((x) => x.id).sort()).toEqual([...daHistoria, c!.id].sort());
  });

  test('depois do fim: enviado com o relatório de cada município; sem ele, no prazo e depois "não enviado"', () => {
    expect(situacaoDoRelatorio(DADOS, c!.id, '2026.3', [])).toBe('enviado');
    const semEnviado = semEnviar(c!.id, '2026.3');
    expect(situacaoDoRelatorio(em('2026-10-26', semEnviado), c!.id, '2026.3', [])).toBe('no_prazo');
    expect(situacaoDoRelatorio(em('2026-10-27', semEnviado), c!.id, '2026.3', [])).toBe('nao_enviado');
    // Basta um município sem o relatório enviado.
    const um = DADOS.relatorios_ciclo.find((r) => r.coordenador === c!.id && r.ciclo === '2026.3')!;
    expect(situacaoDoRelatorio(semEnviar(c!.id, '2026.3', um.municipio), c!.id, '2026.3', [])).toBe('nao_enviado');
    // O enviado depois da data da conta ainda não chegou.
    const depois: DadosSemaforo = {
      ...DADOS,
      relatorios_ciclo: DADOS.relatorios_ciclo.map((r) => (r.id === um.id ? { ...r, enviado_em: '2026-10-26' } : r)),
    };
    expect(situacaoDoRelatorio(em('2026-10-23', depois), c!.id, '2026.3', [])).toBe('no_prazo');
  });

  test('o prazo do relatório segue o parâmetro da Tela 11 vigente no fim do ciclo (o mesmo que a tela escreve)', () => {
    const semEnviado = semEnviar(c!.id, '2026.3');
    const dezDias = () => ({ ...PARAMETROS_PADRAO, dia_util_do_relatorio: 10 });
    const prazo = prazoDoRelatorioDoCiclo('2026.3', dezDias());
    expect(prazo > '2026-10-26').toBe(true);
    // Com o 10º dia útil, em 27/10 o relatório ainda está no prazo; no dia seguinte ao prazo, "não enviado".
    expect(situacaoDoRelatorio(em('2026-10-27', semEnviado), c!.id, '2026.3', [], dezDias)).toBe('no_prazo');
    expect(relatoriosPendentes(em('2026-10-27', { ...semEnviado, ciclo_atual: '2026.4' }), [c!], [], dezDias)).toEqual([]);
    const seguinte = new Date(`${prazo}T12:00:00Z`);
    seguinte.setUTCDate(seguinte.getUTCDate() + 1);
    expect(situacaoDoRelatorio(em(seguinte.toISOString().slice(0, 10), semEnviado), c!.id, '2026.3', [], dezDias)).toBe('nao_enviado');
  });

  test('na virada do ano, o último ciclo fechado (o Ciclo 4 do ano anterior) continua nos ciclos, até o prazo dele', () => {
    const janeiro: DadosSemaforo = { ...DADOS, data_referencia: '2027-01-05', ciclo_atual: '2027.1' };
    expect(ciclosDoAno(janeiro)).toEqual(['2027.1', '2026.4']);
  });

  test('reaberto: a gestora pedagógica reabriu o relatório do ciclo enviado (fica na auditoria)', () => {
    const reabertura = { coordenador: c!.id, ciclo: '2026.3' as const, motivo: 'Faltou a frequência.', em: HOJE };
    expect(situacaoDoRelatorio(DADOS, c!.id, '2026.3', [reabertura])).toBe('reaberto');
    expect(situacaoDoRelatorio(DADOS, c!.id, '2026.2', [reabertura])).toBe('enviado');
  });

  test('os ciclos do ano, do em andamento ao primeiro', () => {
    expect(ciclosDoAno(DADOS)).toEqual(['2026.4', '2026.3', '2026.2', '2026.1']);
  });

  test('o relatório devido vem do que o sistema montou: sem relatório do ciclo (sem ação no ciclo), nada a cobrar', () => {
    const semCiclo1: DadosSemaforo = { ...DADOS, relatorios_ciclo: DADOS.relatorios_ciclo.filter((r) => !(r.coordenador === c!.id && r.ciclo === '2026.1')) };
    expect(deveRelatorio(semCiclo1, c!.id, '2026.1')).toBe(false);
    expect(relatoriosPendentes(semCiclo1, [c!], [])).toEqual([]);
    // O ciclo em andamento é sempre devido (a prévia).
    expect(deveRelatorio(semCiclo1, c!.id, DADOS.ciclo_atual)).toBe(true);
    // Quem não enviou nenhum é cobrado em cada ciclo fechado do ano.
    const nenhum: DadosSemaforo = {
      ...DADOS,
      relatorios_ciclo: DADOS.relatorios_ciclo.map((r) => (r.coordenador === c!.id ? { ...r, situacao: 'rascunho', enviado_em: null } : r)),
    };
    expect(relatoriosPendentes(nenhum, [c!], []).map((x) => x.ciclo)).toEqual(
      ['2026.3', '2026.2', '2026.1'].filter((ciclo) => deveRelatorio(DADOS, c!.id, ciclo)),
    );
  });

  test('a história da demonstração: o Ciclo 3 · 2026 de um coordenador não enviado (p7 Z4), e só ele', () => {
    const doNome = (nome: string) => COORDENADORES.find((x) => x.nome === nome)!;
    const atrasado = doNome(HISTORIA_DOS_RELATORIOS.atrasado.coordenador);
    expect(situacaoDoRelatorio(DADOS, atrasado.id, '2026.3', [])).toBe('nao_enviado');
    expect(situacaoDoRelatorio(DADOS, atrasado.id, '2026.2', [])).toBe('enviado');
    expect(situacaoDoRelatorio(DADOS, atrasado.id, DADOS.ciclo_atual, [])).toBe('previa');
    // Com todos os coordenadores da rede, o único pendente é o da história.
    const daRede = DADOS.coordenadores.find((x) => x.id === atrasado.id)!;
    expect(relatoriosPendentes(DADOS, DADOS.coordenadores, [])).toEqual([{ coordenador: daRede, ciclo: '2026.3', situacao: 'nao_enviado' }]);
    // O I3 do Ciclo 3 já conta pelos registros depois do prazo (26/10): a cor de cada ciclo é a mesma com o relatório
    // enviado, e a sugerida de cada ciclo publicado é a que o Comitê viu.
    const comTodos: DadosSemaforo = {
      ...DADOS,
      relatorios_ciclo: DADOS.relatorios_ciclo.map((r) => ({ ...r, situacao: 'enviado', enviado_em: r.enviado_em ?? r.montado_em })),
    };
    for (const m of municipiosDoCoordenador(DADOS, atrasado.id)) {
      expect(corDe(m.id)).toBe('verde');
      const avaliados = avaliarMunicipio(DADOS, m.id).ciclos;
      expect(avaliarMunicipio(comTodos, m.id).ciclos.map((x) => x.resultado.cor), m.nome).toEqual(avaliados.map((x) => x.resultado.cor));
      const publicadas = DADOS.decisoes.filter((d) => d.municipio === m.id && d.origem === 'comite_ordinario');
      expect(publicadas.length).toBeGreaterThan(0);
      for (const d of publicadas) expect(avaliados.find((x) => x.ciclo === d.ciclo)?.resultado.cor, `${m.nome} ${d.ciclo}`).toBe(d.cor_sugerida);
    }
  });
});

describe('T6-07: resposta aos vermelhos', () => {
  test('as tarefas abertas do vermelho em que ela atua com a gestora de referência, pelo prazo, nos municípios dela', () => {
    const municipios = [...new Map(COORDENADORES.flatMap((c) => municipiosDoCoordenador(DADOS, c.id)).map((m) => [m.id, m])).values()];
    const tarefas = respostaAosVermelhos(DADOS, municipios);
    expect(tarefas.every((t) => t.cor === 'vermelho' && ['reuniao_secretaria', 'plano_acao', 'visita_tecnica'].includes(t.chave))).toBe(true);
    expect(tarefas.map((t) => t.prazo_em)).toEqual(tarefas.map((t) => t.prazo_em).sort());
    const deHorizonte = tarefas.filter((t) => t.municipio === HORIZONTE.id).map((t) => t.chave);
    expect(deHorizonte).toEqual(['reuniao_secretaria', 'plano_acao', 'visita_tecnica']);
    expect(tarefas.find((t) => t.chave === 'reuniao_secretaria')!.prazo_em).toBe(HOJE);
    // Sobral saiu do vermelho (amarelo "em recuperação"), mas a visita técnica dele segue aberta até a conclusão (V2
    // p14, regra 3), e é dela (V2 p4, "Tarefas de resposta: E (suas)"): fica na Z5.
    expect(municipios.some((m) => m.id === SOBRAL.id)).toBe(true);
    expect(corDe(SOBRAL.id)).toBe('amarelo');
    expect(tarefas.filter((t) => t.municipio === SOBRAL.id).map((t) => t.chave)).toEqual(['visita_tecnica']);
  });
});
