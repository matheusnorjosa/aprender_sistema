/**
 * O que as telas do coordenador (Interfaces v4, 7.1 e 7.3; X-05 e X-08) leem dos dados: o coordenador da demonstração,
 * o dia do ciclo, as próximas ações, os cartões em etapas, as pendências e os registros do ciclo.
 */
import { describe, expect, it } from 'vitest';

import {
  ACOES_DO_FORMADOR,
  cartoesEmAndamento,
  coordenadorDaDemonstracao,
  diaDoCiclo,
  diasUteisAte,
  municipioNovoDaDemonstracao,
  municipiosDoCoordenador,
  nomeBase,
  nomeCurto,
  nomeNaLista,
  pendencias,
  prazoDaAcao,
  proximasAcoes,
  registrosDoCiclo,
  textoPercentual,
} from '../cicloDoCoordenador';
import { cicloDaData, periodoDoCiclo } from '../calendario';
import { feitaEm, previaDoIndicador3 } from '../coordenador';
import { gerarDadosSemaforo } from '../dados';
import { DIA_DO_DESENHO } from '../diaDoDesenho';
import { voltarNoTempo } from '../voltarNoTempo';

const DADOS = gerarDadosSemaforo();
const EU = coordenadorDaDemonstracao(DADOS);
/** O dia do desenho da 7.1 (i4 p09): dia 41 do Ciclo 3 · 2026. */
const NO_DESENHO = voltarNoTempo(DADOS, DIA_DO_DESENHO);

describe('o coordenador da demonstração', () => {
  it('é o que tem o número de municípios mais perto dos 3 do desenho; no empate, o de menor número', () => {
    const contagem = new Map<number, number>();
    for (const m of DADOS.municipios) for (const c of new Set(m.projetos.map((p) => p.coordenador))) if (c !== null) contagem.set(c, (contagem.get(c) ?? 0) + 1);
    const melhor = Math.min(...[...contagem.values()].map((n) => Math.abs(n - 3)));
    const empatados = [...contagem].filter(([, n]) => Math.abs(n - 3) === melhor).map(([c]) => c);
    expect(EU).toBe(Math.min(...empatados));
    expect(municipiosDoCoordenador(DADOS, EU)).toHaveLength(contagem.get(EU)!);
  });

  it('os municípios dele vêm pelo nome, e o "município novo" da Tela 7.0 é um deles (D27)', () => {
    const nomes = municipiosDoCoordenador(DADOS, EU).map((m) => m.nome);
    expect(nomes).toEqual([...nomes].sort((a, b) => a.localeCompare(b, 'pt-BR')));
    expect(municipiosDoCoordenador(DADOS, EU).map((m) => m.id)).toContain(municipioNovoDaDemonstracao(DADOS, EU));
  });
});

describe('voltarNoTempo: o dia do desenho sem o que aconteceu depois dele', () => {
  const ciclo = NO_DESENHO.ciclo_atual;
  const depois = DADOS.relatorios_ciclo.filter((r) => r.enviado_em !== null && r.enviado_em >= DIA_DO_DESENHO);
  const reprogramadasDepois = new Set(depois.flatMap((r) => r.justificativas.filter((j) => j.nova_data !== null).map((j) => j.acao_plano)));

  it('a nova data que só um relatório enviado depois do dia deu some: a ação volta ao prazo do plano', () => {
    expect(reprogramadasDepois.size).toBeGreaterThan(0);
    const mantidas = new Map(
      NO_DESENHO.relatorios_ciclo.flatMap((r) => r.justificativas.flatMap((j) => (j.nova_data === null ? [] : [[j.acao_plano, j.nova_data] as const]))),
    );
    for (const a of NO_DESENHO.acoes_plano) expect(a.reprogramada_para, String(a.id)).toBe(mantidas.get(a.id));
  });

  it('i4 p09: a 6ª formação que depois foi reprogramada aparece nas Próximas ações com o prazo do plano, em "atenção"', () => {
    const minhas = NO_DESENHO.acoes_plano.filter((a) => a.coordenador === EU && reprogramadasDepois.has(a.id) && cicloDaData(a.prazo) === ciclo);
    expect(minhas.length).toBeGreaterThan(0);
    const acoes = proximasAcoes(NO_DESENHO, EU, ciclo);
    for (const a of minhas) expect(acoes.find((x) => x.id === a.id)).toMatchObject({ prazo: a.prazo, situacao: 'atencao' });
  });

  it('as ocorrências do dia em diante saem da conta', () => {
    expect(DADOS.ocorrencias.some((o) => o.data >= DIA_DO_DESENHO)).toBe(true);
    expect(NO_DESENHO.ocorrencias.every((o) => o.data < DIA_DO_DESENHO)).toBe(true);
  });
});

describe('Z1 da 7.1 e da 7.3: o dia do ciclo e os dias úteis até o prazo', () => {
  it('15/09 é o dia 41 de 75 do Ciclo 3 · 2026, e faltam 34 dias (i4 p09)', () => {
    expect(periodoDoCiclo('2026.3')).toMatchObject({ inicio: '2026-08-06', fim: '2026-10-19' });
    expect(diaDoCiclo('2026.3', '2026-09-15')).toEqual({ dia: 41, total: 75, faltam: 34 });
    expect(diaDoCiclo('2026.4', '2026-12-07')).toMatchObject({ dia: 49, total: 75 });
  });

  it('dias úteis depois de hoje até o prazo, com o dia do prazo e sem o fim de semana', () => {
    expect(diasUteisAte('2026-12-07', '2026-12-11')).toBe(4);
    expect(diasUteisAte('2026-12-11', '2026-12-14')).toBe(1);
    expect(diasUteisAte('2026-12-14', '2026-12-14')).toBe(0);
  });
});

describe('os nomes das ações como as telas escrevem', () => {
  it('a lista tem a modalidade e a carga; o "Falta:" e o cartão, o nome curto', () => {
    expect(nomeNaLista({ acao: 17, modalidade: 'remota', carga_horaria: 3 })).toBe('4ª formação · remota · 3 h/aula');
    expect(nomeNaLista({ acao: 22, modalidade: 'hibrida', carga_horaria: 8 })).toBe('5ª formação · presencial ou híbrida · 8 h/aula');
    expect(nomeNaLista({ acao: 19 })).toBe('2º acompanhamento · visita');
    expect(nomeCurto({ acao: 19 })).toBe('2º acompanhamento');
    expect(nomeCurto({ acao: 17, modalidade: 'remota' })).toBe('4ª formação remota');
    expect(nomeCurto({ acao: 22, modalidade: 'hibrida' })).toBe('5ª formação');
    expect(nomeBase(24)).toBe('2ª avaliação');
  });

  it('decisão 30: o inteiro do desenho, com 2 casas só quando o arredondado trocaria a cor', () => {
    expect(textoPercentual((2 / 3) * 100)).toBe('67%');
    expect(textoPercentual(100)).toBe('100%');
    expect(textoPercentual(89.6)).toBe('89,60%');
    expect(textoPercentual(69.7)).toBe('69,70%');
  });
});

describe('Z3 e Z4 da 7.1 no dia do desenho (15/09)', () => {
  const ciclo = NO_DESENHO.ciclo_atual;
  const { inicio, fim } = periodoDoCiclo(ciclo);

  it('próximas ações: só as não feitas do ciclo, do início ao fim dele, pela ordem do prazo, sem a etapa 2 dos cartões', () => {
    const acoes = proximasAcoes(NO_DESENHO, EU, ciclo);
    expect(acoes.length).toBeGreaterThan(0);
    for (const a of acoes) {
      expect(a.coordenador).toBe(EU);
      expect(a.situacao).not.toBe('concluida');
      // A tela diz "Nenhuma ação a fazer até o fim do ciclo": as do ciclo seguinte (19/10 em diante) ficam de fora.
      expect(prazoDaAcao(a) >= inicio && prazoDaAcao(a) <= fim, `${a.acao} ${prazoDaAcao(a)}`).toBe(true);
      expect([10, 13, 20, 25]).not.toContain(a.acao);
    }
    const prazos = acoes.map(prazoDaAcao);
    expect(prazos).toEqual([...prazos].sort());
  });

  it('a demonstração no dia do desenho tem o que o i4 p09 mostra: prévia abaixo de 90%, cartões C e D e as famílias A a D', () => {
    const previas = municipiosDoCoordenador(NO_DESENHO, EU).map((m) => previaDoIndicador3(NO_DESENHO, ciclo, DIA_DO_DESENHO, { municipio: m.id, coordenador: EU }));
    expect(previas.some((p) => p.percentual !== null && p.percentual < 90)).toBe(true);
    const cartoes = cartoesEmAndamento(NO_DESENHO, EU, ciclo).map((k) => k.cartao.familia);
    expect(cartoes).toContain('C');
    expect(cartoes).toContain('D');
    const familias = new Set(proximasAcoes(NO_DESENHO, EU, ciclo).map((a) => a.familia));
    for (const f of ['A', 'B', 'C', 'D'] as const) expect(familias, f).toContain(f);
  });

  it('D19 e T7.2-06: o formador vê as ações que conduz, com a compilação (etapa dele) e sem o relatório ao município', () => {
    const doFormador = proximasAcoes(NO_DESENHO, EU, ciclo, ACOES_DO_FORMADOR);
    expect(doFormador.length).toBeGreaterThan(0);
    expect(doFormador.every((a) => ACOES_DO_FORMADOR.has(a.acao))).toBe(true);
    expect(doFormador.some((a) => a.acao === 14 || a.acao === 21)).toBe(false);
    // O cartão C do desenho está na compilação: ela aparece para o formador, e não para o coordenador.
    expect(doFormador.some((a) => a.acao === 13 || a.acao === 20)).toBe(true);
    expect(proximasAcoes(NO_DESENHO, EU, ciclo).some((a) => a.acao === 13 || a.acao === 20)).toBe(false);
  });

  it('cartões em etapas: os abertos, com a etapa de agora sendo a primeira não feita', () => {
    const todos = DADOS.municipios.flatMap((m) => m.projetos.map((p) => p.coordenador)).filter((c): c is number => c !== null);
    const cartoes = [...new Set(todos)].flatMap((c) => cartoesEmAndamento(NO_DESENHO, c, ciclo));
    expect(cartoes.length).toBeGreaterThan(0);
    for (const { cartao, atual } of cartoes) {
      expect(cartao.etapas[2].data).toBeNull();
      expect(cartao.etapas[atual].data).toBeNull();
      for (let i = 0; i < atual; i++) expect(cartao.etapas[i]!.data).not.toBeNull();
    }
  });

  it('no "hoje" da demonstração (07/12), tudo do Ciclo 4 até ontem já foi feito: nada atrasado no ciclo', () => {
    const acoes = proximasAcoes(DADOS, EU, DADOS.ciclo_atual);
    expect(acoes.every((a) => a.situacao !== 'atrasada')).toBe(true);
  });
});

describe('Z5 da 7.1: as pendências', () => {
  it('o feedback só está aberto depois da formação dele, do mesmo ano: em 15/09 a 6ª formação de 2026 ainda não aconteceu', () => {
    const ciclo = NO_DESENHO.ciclo_atual;
    // A 6ª formação de 2025 foi feita; ela não abre o feedback da de 2026.
    expect(pendencias(NO_DESENHO, EU, ciclo)).toMatchObject({ feedbacks: 0, evidencias: 0, justificativas: 0 });
    const formacoes = NO_DESENHO.acoes_plano.filter((a) => a.coordenador === EU && a.acao === 27 && cicloDaData(a.data_planejada) === ciclo);
    expect(formacoes.length).toBeGreaterThan(0);
    const modelo = NO_DESENHO.registros.find((r) => r.coordenador === EU && r.familia === 'A')!;
    const feitas = {
      ...NO_DESENHO,
      registros: [...NO_DESENHO.registros, ...formacoes.map((a, i) => ({ ...modelo, id: -1 - i, acao_plano: a.id, municipio: a.municipio, data: '2026-09-14' }))],
    };
    expect(pendencias(feitas, EU, ciclo).feedbacks).toBe(formacoes.length);
  });

  it('um registro sem evidência no ciclo vira "evidência faltando"', () => {
    const ciclo = DADOS.ciclo_atual;
    const alvo = DADOS.registros.find((r) => r.coordenador === EU && periodoDoCiclo(ciclo).inicio <= r.data)!;
    const sem = { ...DADOS, registros: DADOS.registros.map((r) => (r === alvo ? { ...r, evidencia: null } : r)) };
    expect(pendencias(sem, EU, ciclo).evidencias).toBe(1);
  });
});

describe('os registros do ciclo (7.3 Z1 e Z4; X-08)', () => {
  it('os registros do dia e as etapas feitas dos cartões, do mais novo ao mais antigo, só do coordenador e do ciclo', () => {
    const ciclo = '2026.3';
    const lista = registrosDoCiclo(DADOS, EU, ciclo);
    const { inicio, fim } = periodoDoCiclo(ciclo);
    expect(lista.length).toBeGreaterThan(0);
    for (const r of lista) {
      expect(r.data >= inicio && r.data <= fim).toBe(true);
    }
    expect(lista.map((r) => r.data)).toEqual([...lista.map((r) => r.data)].sort().reverse());
    // A formação traz os presentes; a visita conta no I3 e diz se a compilação já foi feita.
    const formacao = lista.find((r) => r.familia === 'A');
    if (formacao) expect(formacao.presentes).toMatch(/^\d+ de \d+ presentes$/);
    for (const v of lista.filter((r) => r.familia === 'C' && r.noIndicador3)) expect(typeof v.compilacaoFeita).toBe('boolean');
    const doDia = DADOS.registros.filter((r) => r.coordenador === EU && r.data >= inicio && r.data <= fim).length;
    expect(lista.filter((r) => r.chave.startsWith('r'))).toHaveLength(doDia);
  });

  it('a ação feita no ciclo está entre os registros dele', () => {
    const ciclo = '2026.3';
    const { inicio, fim } = periodoDoCiclo(ciclo);
    const feita = DADOS.acoes_plano.find((a) => a.coordenador === EU && a.familia === 'A' && (feitaEm(DADOS, a) ?? '') >= inicio && (feitaEm(DADOS, a) ?? '') <= fim);
    if (feita) expect(registrosDoCiclo(DADOS, EU, ciclo).some((r) => r.numero === feita.acao && r.municipio === feita.municipio)).toBe(true);
  });
});
