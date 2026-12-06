/**
 * O grupo "Coordenador" do modelo de dados (Desenho V3, p. 5 a 8 e p. 15): o catálogo das 30 ações, o plano de
 * referência, os registros do dia que o gerador cria e o relatório do ciclo montado a partir deles.
 */
import { describe, expect, it } from 'vitest';
import { periodoDoCiclo } from '../calendario';
import { ACOES_DO_PLANO, contarCronograma, montarRelatorioCiclo, planoDeReferencia, type ColetasDoCoordenador } from '../coordenador';
import {
  amareloPossivel,
  DATA_REFERENCIA_SEMAFORO,
  DEMONSTRACAO_DO_COORDENADOR,
  gerarDadosSemaforo,
  HISTORIA_DO_COORDENADOR,
  HISTORIA_DOS_RELATORIOS,
  HISTORIAS_SEMAFORO,
} from '../dados';
import { somarDiasUteisComFeriados } from '../feriados';
import type { AcaoPlano, CartaoEtapas, Ocorrencia, RegistroAtividade } from '../tipos';

const dados = gerarDadosSemaforo();
const REF = DATA_REFERENCIA_SEMAFORO;

describe('o catálogo das ações do plano (d3 p15)', () => {
  it('30 ações, de 3 a 32, em 5 famílias: E 2, A 8, B 8, C 6, D 6', () => {
    const numeros = Object.keys(ACOES_DO_PLANO).map(Number);
    expect(numeros).toEqual(Array.from({ length: 30 }, (_, i) => i + 3));
    const porFamilia: Record<string, number[]> = {};
    for (const n of numeros) (porFamilia[ACOES_DO_PLANO[n]!.familia] ??= []).push(n);
    expect(porFamilia).toEqual({
      E: [3, 4],
      A: [5, 7, 15, 17, 22, 27, 29, 31],
      B: [6, 8, 16, 18, 23, 28, 30, 32],
      D: [9, 10, 11, 24, 25, 26],
      C: [12, 13, 14, 19, 20, 21],
    });
    // A atividade de estudo tem 4 h/aula (d3 p21); a 2ª e a 4ª formações são remotas, de 3 h/aula (telas 7.1 e 7.0).
    expect(ACOES_DO_PLANO[31]).toMatchObject({ modalidade: 'remota', carga_horaria: 4 });
    expect([ACOES_DO_PLANO[7]?.modalidade, ACOES_DO_PLANO[17]?.carga_horaria]).toEqual(['remota', 3]);
  });

  it('o plano de referência segue os prazos conhecidos, em dias úteis com feriados (D31)', () => {
    const ancoras = { coordenador_informado: '2026-02-16', reuniao_alinhamento: '2026-03-09', inicio_em_sala: '2026-03-23', inicio_semestre: '2026-08-03' };
    const d = Object.fromEntries(planoDeReferencia(ancoras).map((x) => [x.acao, x.data]));
    expect(Object.keys(d)).toHaveLength(30);
    expect(d[3]).toBe(somarDiasUteisComFeriados('2026-02-16', 5));
    expect(d[7]).toBe(somarDiasUteisComFeriados(d[5]!, 30));
    expect(d[13]).toBe(somarDiasUteisComFeriados(d[12]!, 15));
    expect(d[10]).toBe(somarDiasUteisComFeriados(d[9]!, 20));
    // F-9: o feedback da 8 conta da 2ª formação; o da 30, da 7ª.
    expect([d[8], d[30]]).toEqual([somarDiasUteisComFeriados(d[7]!, 5), somarDiasUteisComFeriados(d[29]!, 5)]);
  });
});

describe('o peso do Indicador 3 com poucas atividades (d3 p21)', () => {
  it.each([
    [1, false],
    [3, false],
    [4, true],
    [6, true],
    [10, true],
  ])('%i previstas: amarelo possível = %s', (previstas, possivel) => {
    expect(amareloPossivel(previstas)).toBe(possivel);
  });
});

describe('os registros simulados', () => {
  it('nada registrado de hoje em diante; ids únicos; cada registro aponta para uma ação do seu município e coordenador', () => {
    const acoes = new Map(dados.acoes_plano.map((a) => [a.id, a]));
    for (const lista of [dados.acoes_plano, dados.registros, dados.cartoes, dados.relatorios_ciclo, dados.datas_ancora]) {
      expect(new Set(lista.map((x) => x.id)).size).toBe(lista.length);
    }
    for (const r of dados.registros) {
      expect(r.data < REF).toBe(true);
      const a = acoes.get(r.acao_plano)!;
      expect([a.municipio, a.coordenador, a.acao, a.familia]).toEqual([r.municipio, r.coordenador, r.acao, r.familia]);
    }
    for (const k of dados.cartoes) for (const e of k.etapas) if (e.data !== null) expect(e.data < REF).toBe(true);
  });

  it('D22: a ficha A vem pré-preenchida pelo evento do sistema e a visita, pelo pedido de viagem; frequência sem passar de 100%', () => {
    const formacoes = dados.registros.filter((r) => r.familia === 'A');
    expect(formacoes.length).toBeGreaterThan(0);
    for (const r of formacoes) {
      expect(r.pre_preenchida_por).toBe('evento_do_sistema');
      expect(r.presentes!).toBeLessThanOrEqual(r.inscritos!);
    }
    expect(dados.cartoes.filter((k) => k.familia === 'C').every((k) => k.pre_preenchida_por === 'pedido_de_viagem')).toBe(true);
    // As famílias da 7.2 e do modelo: A, B e E em registros; C e D em cartões.
    expect(new Set(dados.registros.map((r) => r.familia))).toEqual(new Set(['A', 'B', 'E']));
    expect(new Set(dados.cartoes.map((k) => k.familia))).toEqual(new Set(['C', 'D']));
  });

  it('i4 p09: a evidência faltando na formação mais recente do ciclo atual e na da história da coordenadora (a pendência da 7.1)', () => {
    const faltando = dados.registros.filter((r) => r.evidencia === null);
    // A formação mais recente de todas e a atividade de estudo de `HISTORIA_DO_COORDENADOR.sem_evidencia`.
    expect(faltando).toHaveLength(2);
    for (const r of faltando) {
      expect(r).toMatchObject({ familia: 'A' });
      expect(r.data >= periodoDoCiclo(dados.ciclo_atual).inicio).toBe(true);
    }
    const daHistoria = dados.coordenadores.find((c) => c.nome === HISTORIA_DO_COORDENADOR.coordenador)!.id;
    expect(faltando.filter((r) => r.coordenador === daHistoria)).toHaveLength(1);
  });

  it('a etapa seguinte do cartão só vem depois da anterior', () => {
    for (const k of dados.cartoes) {
      const [a, b, c] = k.etapas.map((e) => e.data);
      if (b !== null) expect(a !== null && a <= b).toBe(true);
      if (c !== null) expect(b !== null && b <= c).toBe(true);
    }
  });

  it('as datas-âncora: 4 tipos por coordenador, município e ano', () => {
    const tipos = new Set(dados.datas_ancora.map((d) => d.tipo));
    expect(tipos).toEqual(new Set(['coordenador_informado', 'reuniao_alinhamento', 'inicio_em_sala', 'inicio_semestre']));
    // O município novo da demonstração (D27) tem só 2 até a ficha E da Tela 7.0: o informado e o alinhamento.
    const { nome, uf } = DEMONSTRACAO_DO_COORDENADOR.municipio_novo;
    const novo = dados.municipios.find((m) => m.nome === nome && m.uf === uf)!.projetos.at(-1)!;
    const doNovo = (d: { municipio: number; coordenador: number }) => d.coordenador === novo.coordenador && dados.municipios.find((m) => m.id === d.municipio)?.nome === nome;
    expect(dados.datas_ancora.filter(doNovo).map((d) => d.tipo)).toEqual(['coordenador_informado', 'reuniao_alinhamento']);
    expect(dados.datas_ancora.filter((d) => !doNovo(d)).length % 4).toBe(0);
  });

  it('D24: em Aracati-CE, a formação que faltou em 2026.3 foi reprogramada para 03/11 e feita lá', () => {
    const { nome, uf } = HISTORIAS_SEMAFORO.escuta_no_fim_do_ciclo;
    const m = dados.municipios.find((x) => x.nome === nome && x.uf === uf)!;
    const reprogramadas = dados.acoes_plano.filter((a) => a.reprogramada_para !== undefined);
    expect(reprogramadas).toEqual([expect.objectContaining({ municipio: m.id, reprogramada_para: '2026-11-03', situacao: 'concluida' })]);
    const relatorio = dados.relatorios_ciclo.find((r) => r.ciclo === '2026.3' && r.justificativas.some((j) => j.nova_data === '2026-11-03'))!;
    expect(relatorio).toMatchObject({ municipio: m.id, situacao: 'enviado' });
  });
});

describe('o relatório do ciclo (d3 p06 e p08; 7.3)', () => {
  it('um por coordenador, município e ciclo fechado, enviado até o 5º dia útil depois do fim; nenhum do ciclo atual', () => {
    const chaves = dados.relatorios_ciclo.map((r) => `${r.coordenador}|${r.municipio}|${r.ciclo}`);
    expect(new Set(chaves).size).toBe(chaves.length);
    expect(dados.relatorios_ciclo.some((r) => r.ciclo === dados.ciclo_atual)).toBe(false);
    // A história da Tela 6 (`HISTORIA_DOS_RELATORIOS.atrasado`): os do Ciclo 3 · 2026 de um coordenador ficaram em rascunho.
    const atrasado = dados.coordenadores.find((c) => c.nome === HISTORIA_DOS_RELATORIOS.atrasado.coordenador)!.id;
    const daHistoria = (r: { coordenador: number; ciclo: string }) => r.coordenador === atrasado && r.ciclo === HISTORIA_DOS_RELATORIOS.atrasado.ciclo;
    expect(dados.relatorios_ciclo.filter((r) => r.situacao !== 'enviado').every(daHistoria)).toBe(true);
    expect(dados.relatorios_ciclo.filter(daHistoria).every((r) => r.situacao === 'rascunho' && r.enviado_em === null)).toBe(true);
    for (const r of dados.relatorios_ciclo) {
      const { fim, prazo_relatorio } = periodoDoCiclo(r.ciclo);
      expect(r.montado_em).toBe(fim);
      if (daHistoria(r)) continue;
      expect(r.enviado_em! > fim && r.enviado_em! <= prazo_relatorio).toBe(true);
      // Justifica só o não realizado.
      const faltam = r.formacoes_previstas + r.visitas_previstas - r.formacoes_realizadas - r.visitas_realizadas;
      expect(r.justificativas).toHaveLength(faltam);
    }
  });

  // Um caso pequeno, montado à mão: 2 formações e 1 visita previstas no Ciclo 3 de 2026; uma formação feita.
  const acao = (id: number, numero: number, data: string, familia: AcaoPlano['familia']): AcaoPlano => ({
    id,
    municipio: 7,
    coordenador: 101,
    acao: numero,
    familia,
    data_planejada: data,
    prazo: data,
    situacao: 'no_prazo',
  });
  const acoes = [acao(1, 22, '2026-08-17', 'A'), acao(2, 27, '2026-09-21', 'A'), acao(3, 19, '2026-09-01', 'C'), acao(4, 24, '2026-09-14', 'D')];
  const registro: RegistroAtividade = {
    id: 1,
    acao_plano: 1,
    municipio: 7,
    coordenador: 101,
    acao: 22,
    familia: 'A',
    data: '2026-08-17',
    modalidade: 'presencial',
    conduzido_por: 'formador',
    inscritos: 30,
    presentes: 26,
    evidencia: 'foto da lista',
    houve_ocorrencia: false,
  };
  const avaliacao: CartaoEtapas = {
    id: 1,
    acao_plano: 4,
    municipio: 7,
    coordenador: 101,
    familia: 'D',
    etapas: [
      { etapa: 1, acao: 24, responsavel: 'municipio', data: '2026-09-14', arquivo: null },
      { etapa: 2, acao: 25, responsavel: 'professor_rede', data: null, arquivo: null },
      { etapa: 3, acao: 26, responsavel: 'coordenador', data: null, arquivo: null },
    ],
  };
  const leve: Ocorrencia = {
    id: 1,
    municipio: 7,
    data: '2026-09-02',
    registrada_em: '2026-09-02T10:00:00-03:00',
    respondida_em: null,
    origem: 'ficha_coordenador',
    tipo: 'leve',
  };
  const coletas: ColetasDoCoordenador & { ocorrencias: Ocorrencia[] } = { acoes_plano: acoes, registros: [registro], cartoes: [avaliacao], ocorrencias: [leve] };

  it('frequência = presentes ÷ inscritos; avaliações = etapa 1 dos cartões D; ocorrências do ciclo; previstas e realizadas', () => {
    expect(montarRelatorioCiclo(coletas, 101, 7, '2026.3', 9)).toMatchObject({
      id: 9,
      montado_em: '2026-10-19',
      formacoes_previstas: 2,
      formacoes_realizadas: 1,
      visitas_previstas: 1,
      visitas_realizadas: 0,
      frequencia: (26 / 30) * 100,
      avaliacoes: 1,
      ocorrencias: { leves: 1, reclamacoes: 0 },
      situacao: 'rascunho',
      enviado_em: null,
    });
  });

  it('o que falta é o que não foi feito até a data (o "Falta:" da 7.1)', () => {
    expect(contarCronograma(coletas, 7, '2026.3', '2026-10-19').faltam.map((a) => a.acao)).toEqual([27, 19]);
  });
});
