/**
 * Tela 6 · Painel da gestora pedagógica (desenho V3, p7; especificação de fidelidade, T6-02 a T6-07 e X-04): as contas
 * da tela, sem React. Quem observar (1 por coordenador por semestre, com prioridade para amarelo e vermelho), a
 * situação de cada relatório mensal (enviado, reaberto, atrasado) e as tarefas de resposta aos vermelhos.
 */
import { describe, expect, test } from 'vitest';

import {
  avaliarMunicipio,
  gerarDadosSemaforo,
  HISTORIA_DOS_RELATORIOS,
  HISTORIAS_SEMAFORO,
  periodoDoCiclo,
  valoresDoCiclo,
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
  relatoriosEsperados,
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
    expect(errosDaObservacao(nova({ data: '2026-10-31' }), HOJE, CICLO.inicio).data).toBe(
      'A observação do município em amarelo ou vermelho precisa ser deste ciclo: de 01/11/2026 até hoje (07/12/2026).',
    );
    expect(errosDaObservacao(nova({ data: CICLO.inicio }), HOJE, CICLO.inicio)).toEqual({});
  });
});

describe('T6-06 e X-04 (i4 p07): relatórios do ciclo', () => {
  const [c] = COORDENADORES;
  const em = (hoje: string, dados: DadosSemaforo = DADOS): DadosSemaforo => ({ ...dados, data_referencia: hoje });

  test('o prazo é o 5º dia útil após o fim do ciclo', () => {
    // Ciclo 5: setembro e outubro; fim em 31/10 (sábado).
    expect(prazoDoRelatorioDoCiclo('2026.5')).toBe('2026-11-06');
    expect(prazoDoRelatorioDoCiclo('2026.6')).toBe('2027-01-07');
  });

  test('durante o ciclo, "prévia" (E-7): a prévia só existe com o ciclo em andamento', () => {
    expect(situacaoDoRelatorio(DADOS, c!.id, DADOS.ciclo_atual, [])).toBe('previa');
    expect(previaDoCoordenador(DADOS, c!.id)).toBe(100);
  });

  test('a prévia soma os municípios do coordenador, pelos números do sistema até o mês de hoje', () => {
    const dados: DadosSemaforo = {
      ...DADOS,
      do_sistema: DADOS.do_sistema.map((n) =>
        n.coordenador === c!.id ? { ...n, formacoes_previstas: 4, formacoes_realizadas: n.mes === '2026-11' ? 3 : 0, visitas_previstas: 1, visitas_realizadas: 1 } : n,
      ),
    };
    // Em 07/12: novembro (4 de 5) e dezembro (1 de 5), 5 de 10 em cada município; em 30/11, só novembro (4 de 5).
    expect(previaDoCoordenador(dados, c!.id)).toBe(50);
    expect(previaDoCoordenador(em('2026-11-30', dados), c!.id)).toBe(80);
    expect(coordenadoresComPreviaBaixa(dados, COORDENADORES).map((x) => x.id)).toEqual([c!.id]);
  });

  test('depois do fim: enviado com os relatórios de todos os meses; sem eles, no prazo e depois "não enviado"', () => {
    expect(situacaoDoRelatorio(DADOS, c!.id, '2026.5', [])).toBe('enviado');
    const semOutubro: DadosSemaforo = { ...DADOS, relatorios: DADOS.relatorios.filter((r) => !(r.coordenador === c!.id && r.mes === '2026-10')) };
    expect(situacaoDoRelatorio(em('2026-11-06', semOutubro), c!.id, '2026.5', [])).toBe('no_prazo');
    expect(situacaoDoRelatorio(em('2026-11-09', semOutubro), c!.id, '2026.5', [])).toBe('nao_enviado');
  });

  test('o prazo do relatório segue o parâmetro da Tela 11 vigente no fim do ciclo (o mesmo que a tela escreve)', () => {
    const semOutubro: DadosSemaforo = { ...DADOS, relatorios: DADOS.relatorios.filter((r) => !(r.coordenador === c!.id && r.mes === '2026-10')) };
    const dezDias = () => ({ ...PARAMETROS_PADRAO, dia_util_do_relatorio: 10 });
    // Com o 10º dia útil, o prazo do Ciclo 5 é 13/11: em 09/11 o relatório ainda está no prazo.
    expect(prazoDoRelatorioDoCiclo('2026.5', dezDias())).toBe('2026-11-13');
    expect(situacaoDoRelatorio(em('2026-11-09', semOutubro), c!.id, '2026.5', [], dezDias)).toBe('no_prazo');
    expect(relatoriosPendentes(em('2026-11-09', { ...semOutubro, ciclo_atual: '2026.6' }), COORDENADORES, [], dezDias)).toEqual([]);
    expect(situacaoDoRelatorio(em('2026-11-16', semOutubro), c!.id, '2026.5', [], dezDias)).toBe('nao_enviado');
  });

  test('na virada do ano, o último ciclo fechado (o Ciclo 6 do ano anterior) continua nos ciclos, até o prazo dele', () => {
    const janeiro: DadosSemaforo = { ...DADOS, data_referencia: '2027-01-05', ciclo_atual: '2027.1' };
    expect(ciclosDoAno(janeiro)).toEqual(['2027.1', '2026.6']);
  });

  test('no ciclo do sistema, "enviado" só com o relatório de cada município do coordenador nos dois meses (PR B1)', () => {
    const ju = COORDENADORES.find((x) => x.nome === HISTORIA_DOS_RELATORIOS.vence_hoje.coordenador)!;
    const depois = em('2027-01-11');
    // Dezembro não chegou de ninguém, e de novembro falta São José do Calçado-ES.
    expect(situacaoDoRelatorio(depois, ju.id, '2026.6', [])).toBe('nao_enviado');
    const todos = (['2026-11', '2026-12'] as const).flatMap((mes) =>
      relatoriosEsperados(DADOS, ju.id, mes).map((x, i) => ({ ...x, id: -1 - i - (mes === '2026-12' ? 100 : 0), coordenador: ju.id })),
    );
    expect(situacaoDoRelatorio({ ...depois, relatorios: [...DADOS.relatorios, ...todos] }, ju.id, '2026.6', [])).toBe('enviado');
  });

  test('reaberto: a gestora pedagógica reabriu o relatório do ciclo enviado (fica na auditoria)', () => {
    const reabertura = { coordenador: c!.id, ciclo: '2026.5' as const, motivo: 'Faltou a frequência.', em: HOJE };
    expect(situacaoDoRelatorio(DADOS, c!.id, '2026.5', [reabertura])).toBe('reaberto');
    expect(situacaoDoRelatorio(DADOS, c!.id, '2026.4', [reabertura])).toBe('enviado');
  });

  test('os ciclos do ano, do em andamento ao primeiro; o ciclo de janeiro conta pelo mês com relatório', () => {
    expect(ciclosDoAno(DADOS)).toEqual(['2026.6', '2026.5', '2026.4', '2026.3', '2026.2', '2026.1']);
    // Nas férias de janeiro não há relatório: o Ciclo 1 vale pelo de fevereiro.
    expect(DADOS.relatorios.some((r) => r.mes === '2026-01')).toBe(false);
    expect(situacaoDoRelatorio(DADOS, c!.id, '2026.1', [])).toBe('enviado');
  });

  test('os pendentes dos ciclos fechados do ano: um por coordenador e ciclo', () => {
    const doNome = (nome: string) => COORDENADORES.find((x) => x.nome === nome)!;
    // A história: o relatório de outubro de um coordenador não chegou; o Ciclo 5 dele não foi enviado.
    expect(relatoriosPendentes(DADOS, COORDENADORES, [])).toEqual([
      { coordenador: doNome(HISTORIA_DOS_RELATORIOS.atrasado.coordenador), ciclo: '2026.5', situacao: 'nao_enviado' },
    ]);
  });

  test('o mês devido é do coordenador, e não da rede: quem começou em março não deve o relatório do Ciclo 1', () => {
    // Um coordenador das outras gerências cujos municípios só começam depois de fevereiro (o 1º relatório dele no ano é
    // de março em diante), enquanto a rede manda os de fevereiro.
    const primeiroDoAno = (c: number) => DADOS.relatorios.filter((r) => r.coordenador === c && r.mes.startsWith('2026')).map((r) => r.mes).sort()[0];
    const tardio = DADOS.coordenadores.find((c) => municipiosDoCoordenador(DADOS, c.id).length > 0 && (primeiroDoAno(c.id) ?? '') > '2026-02')!;
    expect(tardio).toBeDefined();
    expect(DADOS.relatorios.some((r) => r.mes === '2026-02')).toBe(true);
    expect(situacaoDoRelatorio(DADOS, tardio.id, '2026.1', [])).not.toBe('nao_enviado');
    expect(deveRelatorio(DADOS, tardio.id, '2026.1')).toBe(false);
    // Com todos os coordenadores da rede, o único pendente é o da história: o Ciclo 5 sem outubro.
    const atrasado = DADOS.coordenadores.find((x) => x.nome === HISTORIA_DOS_RELATORIOS.atrasado.coordenador)!;
    expect(relatoriosPendentes(DADOS, DADOS.coordenadores, [])).toEqual([{ coordenador: atrasado, ciclo: '2026.5', situacao: 'nao_enviado' }]);
  });

  test('quem não mandou o relatório é cobrado: o mês devido vem das formações dos municípios dele, e não dos relatórios dele', () => {
    // Um coordenador que tem município com formação desde fevereiro.
    const cedo = DADOS.coordenadores.find((x) =>
      DADOS.relatorios.some((r) => r.coordenador === x.id && r.mes === '2026-02'),
    )!;
    const semJaneiroEFevereiro: DadosSemaforo = {
      ...DADOS,
      relatorios: DADOS.relatorios.filter((r) => !(r.coordenador === cedo.id && r.mes <= '2026-02' && r.mes >= '2026-01')),
    };
    expect(deveRelatorio(semJaneiroEFevereiro, cedo.id, '2026.1')).toBe(true);
    expect(situacaoDoRelatorio(semJaneiroEFevereiro, cedo.id, '2026.1', [])).toBe('nao_enviado');
    expect(relatoriosPendentes(semJaneiroEFevereiro, [cedo], [])).toContainEqual({ coordenador: cedo, ciclo: '2026.1', situacao: 'nao_enviado' });
    // Sem nenhum relatório no ano, os 5 ciclos fechados ficam pendentes.
    const semNada: DadosSemaforo = { ...DADOS, relatorios: DADOS.relatorios.filter((r) => !(r.coordenador === cedo.id && r.mes.startsWith('2026'))) };
    expect(relatoriosPendentes(semNada, [cedo], []).map((x) => x.ciclo)).toEqual(['2026.5', '2026.4', '2026.3', '2026.2', '2026.1']);
  });

  test('a história da demonstração: o Ciclo 5 de um coordenador não enviado (sem outubro) e o novembro de outro em falta (p7 Z4)', () => {
    const doNome = (nome: string) => COORDENADORES.find((x) => x.nome === nome)!;
    const atrasado = doNome(HISTORIA_DOS_RELATORIOS.atrasado.coordenador);
    const venceHoje = doNome(HISTORIA_DOS_RELATORIOS.vence_hoje.coordenador);
    expect(situacaoDoRelatorio(DADOS, atrasado.id, '2026.5', [])).toBe('nao_enviado');
    // O ciclo de novembro está em andamento: a prévia, e não o relatório que falta.
    expect(situacaoDoRelatorio(DADOS, venceHoje.id, '2026.6', [])).toBe('previa');
    // Os outros ciclos deles chegaram.
    expect(situacaoDoRelatorio(DADOS, atrasado.id, '2026.4', [])).toBe('enviado');
    expect(situacaoDoRelatorio(DADOS, venceHoje.id, '2026.5', [])).toBe('enviado');
    // De novembro, falta um município só (São José do Calçado-ES): até o relatório chegar, ele fica sem cronograma no
    // ciclo em andamento; os outros municípios dela continuam com o cronograma do ciclo no Comitê.
    const deNovembro = DADOS.relatorios.filter((r) => r.coordenador === venceHoje.id && r.mes === '2026-11');
    expect(deNovembro).toHaveLength(6);
    const { nome, uf } = HISTORIA_DOS_RELATORIOS.vence_hoje.municipio;
    for (const m of municipiosDoCoordenador(DADOS, venceHoje.id)) {
      const semRelatorio = m.nome === nome && m.uf === uf;
      expect(valoresDoCiclo(DADOS, m.id, DADOS.ciclo_atual, HOJE).cronograma === null, m.nome).toBe(semRelatorio);
    }
    // Os dois só têm municípios em verde, e a cor de 2026.5 não muda: o cronograma do ciclo sai de setembro, 100%.
    for (const c of [atrasado, venceHoje]) {
      for (const m of municipiosDoCoordenador(DADOS, c.id)) {
        expect(corDe(m.id)).toBe('verde');
        expect(valoresDoCiclo(DADOS, m.id, '2026.5', '2026-10-31').cronograma, m.nome).toBe(100);
        // Sem os relatórios tirados, a cor sugerida de cada ciclo publicado é a mesma que o gerador calculou com eles
        // (a decisão do Comitê guarda a sugerida da hora).
        const avaliados = avaliarMunicipio(DADOS, m.id).ciclos;
        const publicadas = DADOS.decisoes.filter((d) => d.municipio === m.id && d.origem === 'comite_ordinario');
        expect(publicadas.length).toBeGreaterThan(0);
        for (const d of publicadas) expect(avaliados.find((x) => x.ciclo === d.ciclo)?.resultado.cor, `${m.nome} ${d.ciclo}`).toBe(d.cor_sugerida);
      }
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
