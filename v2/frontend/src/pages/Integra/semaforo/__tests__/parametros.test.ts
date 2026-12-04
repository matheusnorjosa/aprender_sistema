/**
 * PR A do plano do Semáforo (02/12/2026): os números das regras moram num objeto só, com valor padrão. Sem argumento,
 * valem os números padrão; com outro objeto, a regra segue o número novo (a tela 11 vai editar esses números).
 * PR B1: o padrão passa à escala de 1 a 4 do documento V2 (p. 7), com as faixas 3,25 e 2,5 na média da pesquisa.
 */
import { describe, expect, it } from 'vitest';
import type { ValoresIndicadores } from '../tipos';
import { PARAMETROS_PADRAO, type Parametros } from '../parametros';
import {
  RESPOSTA_POR_COR,
  avaliarIndicadores,
  classificar,
  corCronograma,
  corNps,
  corOcorrencias,
  criarTarefas,
  explicarCor,
  limites,
  prazoDaAta,
  prazoDaPesquisa,
  prazoDoRelatorio,
  respostaPorCor,
  reuniaoEmDia,
  situacaoDaReuniao,
  tempoDeResposta,
  textoDaReuniao,
} from '../regras';

const VERDE: ValoresIndicadores = {
  media_pesquisa: 3.5,
  nps: 9.5,
  cronograma: 95,
  ocorrencias: { leves: 0, reclamacoes: 0 },
  resposta_pesquisa: { ciclo_atual: true, ciclo_anterior: true },
};

const com = (mudanca: Partial<Parametros>): Parametros => ({ ...PARAMETROS_PADRAO, ...mudanca });

describe('PARAMETROS_PADRAO', () => {
  it('tem os números do B1 (escala de 1 a 4, faixas 3,25 e 2,5), nenhum a mais e nenhum a menos', () => {
    expect(PARAMETROS_PADRAO).toEqual({
      faixas: {
        media_pesquisa: { verde: 3.25, amarelo: 2.5 },
        nps: { verde: 9, amarelo: 7 },
        cronograma: { verde: 90, amarelo: 70 },
      },
      leves_para_vermelho: 2,
      amarelos_para_vermelho: 3,
      ciclos_para_voltar_ao_verde: 2,
      nota_item: { minima: 1, maxima: 4 },
      dias_pesquisa: 10,
      dia_util_do_relatorio: 5,
      // i4 p15 (Tela 11): os dois prazos novos, com o padrão 5.
      dias_uteis_atencao_do_plano: 5,
      dias_uteis_primeiro_contato_sme: 5,
      dias_uteis_ata: 5,
      meta_resposta_horas: 48,
      meses_entre_reunioes: { verde: 6, amarelo: 3, vermelho: 3 },
      dias_entre_reunioes: 30,
      // Motor de tarefas do Desenho V3 (p. 14; motor2): horas e dias corridos, dias úteis com feriados.
      prazos_tarefas: {
        contato_articulador: { tipo: 'dias_uteis', valor: 10 },
        observacao_formacao: { tipo: 'dias', valor: 75 },
        acompanhar_comite: { tipo: 'comite', valor: 1 },
        contato_48h: { tipo: 'horas', valor: 48 },
        reuniao_secretaria: { tipo: 'dias', valor: 5 },
        plano_acao: { tipo: 'dias', valor: 15 },
        devolutiva: { tipo: 'dias', valor: 30 },
        acompanhamento_quinzenal: { tipo: 'dias', valor: 15 },
        visita_tecnica: { tipo: 'meses', valor: 6 },
      },
      // O motor das ações do coordenador (d3 p15; D28: sem campo na Tela 11, menos os dois de cima).
      primeiro_contato_sme: 5,
      acoes_atencao: 5,
      prazos_plano: { articulacao_virtual: 5, articulacao_presencial: 10, feedback: 5, segunda_formacao: 30, compilacao: 15, insercao: 20 },
    });
  });

  it('está congelado, até o fundo: ninguém muda o padrão por engano (revisão do PR A)', () => {
    expect(Object.isFrozen(PARAMETROS_PADRAO)).toBe(true);
    expect(Object.isFrozen(PARAMETROS_PADRAO.faixas.nps)).toBe(true);
    expect(Object.isFrozen(PARAMETROS_PADRAO.prazos_tarefas.plano_acao)).toBe(true);
    expect(() => {
      (PARAMETROS_PADRAO.faixas.nps as { verde: number }).verde = 1;
    }).toThrow(TypeError);
  });
});

describe('outro Parametros muda a regra; sem argumento, nada muda', () => {
  it('faixa de I1 de antes do B1 (4,0 e 3,0): média 3,5 passa de verde a amarelo', () => {
    const p = com({ faixas: { ...PARAMETROS_PADRAO.faixas, media_pesquisa: { verde: 4, amarelo: 3 } } });
    const v = { ...VERDE, media_pesquisa: 3.5 };
    expect(classificar(v, []).cor).toBe('verde');
    expect(classificar(v, [], {}, p).cor).toBe('amarelo');
    expect(avaliarIndicadores({ ...v, media_pesquisa: 2.6 }, p)[0]?.cor).toBe('vermelho');
  });

  it('4 amarelos para o vermelho: 3 amarelos ficam amarelo', () => {
    const v = { ...VERDE, media_pesquisa: 3, nps: 8, cronograma: 80 };
    expect(classificar(v, []).cor).toBe('vermelho');
    expect(classificar(v, [], {}, com({ amarelos_para_vermelho: 4 })).cor).toBe('amarelo');
  });

  it('3 ciclos limpos para voltar ao verde', () => {
    const historico = [{ ciclo: '2026.4', limpo: false, cor_publicada: 'amarelo' as const }, { ciclo: '2026.5', limpo: true, cor_publicada: 'amarelo' as const }];
    expect(classificar(VERDE, historico).cor).toBe('verde');
    const p = com({ ciclos_para_voltar_ao_verde: 3 });
    const r = classificar(VERDE, historico, {}, p);
    expect(r.cor).toBe('amarelo');
    expect(explicarCor(r, p)).toBe('Amarelo, em recuperação: 2 de 3 ciclos sem alerta para voltar ao verde.');
  });

  it('ocorrências: com 3 leves para o vermelho, 2 leves ficam amarelo', () => {
    expect(corOcorrencias({ leves: 2, reclamacoes: 0 })).toBe('vermelho');
    expect(corOcorrencias({ leves: 2, reclamacoes: 0 }, com({ leves_para_vermelho: 3 }))).toBe('amarelo');
  });

  it('sem argumento, os textos montados dos números são os de antes do PR A', () => {
    expect(limites().ocorrencias).toEqual({
      verde: 'Nenhuma',
      amarelo: 'Uma ocorrência leve',
      vermelho: 'Reclamação sobre o coordenador ou os projetos, ou duas ou mais ocorrências',
    });
    expect(RESPOSTA_POR_COR.amarelo.tarefas.map((t) => [t.prazo, t.prazo_texto])).toEqual([
      [{ tipo: 'dias_uteis', valor: 10 }, 'em até 10 dias úteis'],
      [{ tipo: 'dias', valor: 75 }, 'no ciclo (75 dias)'],
      [{ tipo: 'comite', valor: 1 }, 'até o próximo Comitê'],
    ]);
    expect(RESPOSTA_POR_COR.vermelho.o_que_fazer.startsWith('Contato com a Secretaria em 48 h, reunião')).toBe(true);
  });

  it('o texto da régua segue os números', () => {
    const p = com({
      faixas: { media_pesquisa: { verde: 4, amarelo: 3 }, nps: { verde: 8, amarelo: 6.5 }, cronograma: { verde: 85, amarelo: 60 } },
      leves_para_vermelho: 3,
    });
    expect(limites().media_pesquisa).toEqual({ verde: '3,25 ou mais', amarelo: '2,5 a menos de 3,25', vermelho: 'menos de 2,5' });
    expect(limites(p).media_pesquisa).toEqual({ verde: '4,0 ou mais', amarelo: '3,0 a menos de 4,0', vermelho: 'menos de 3,0' });
    expect(limites(p).nps).toEqual({ verde: 'média 8,0 ou mais', amarelo: 'média de 6,5 a menos de 8,0', vermelho: 'média menos de 6,5' });
    expect(limites(p).cronograma).toEqual({ verde: '85% ou mais', amarelo: '60% a menos de 85%', vermelho: 'menos de 60%' });
    expect(limites(p).ocorrencias.vermelho).toBe('Reclamação sobre o coordenador ou os projetos, ou três ou mais ocorrências');
  });

  // Revisão do PR A (03/12, achado 1): cada função que recebe `p` repassa o número, e não o padrão.
  it('NPS e cronograma seguem as faixas de p', () => {
    const p = com({ faixas: { ...PARAMETROS_PADRAO.faixas, nps: { verde: 8, amarelo: 6 }, cronograma: { verde: 85, amarelo: 60 } } });
    expect([corNps(8), corNps(8, p)]).toEqual(['amarelo', 'verde']);
    expect([corNps(6.5), corNps(6.5, p)]).toEqual(['vermelho', 'amarelo']);
    expect([corCronograma(87), corCronograma(87, p)]).toEqual(['amarelo', 'verde']);
    expect([corCronograma(65), corCronograma(65, p)]).toEqual(['vermelho', 'amarelo']);
  });

  it('avaliarIndicadores repassa p às ocorrências: com 3 leves para o vermelho, 2 leves ficam amarelo', () => {
    const v = { ...VERDE, ocorrencias: { leves: 2, reclamacoes: 0 } };
    expect(avaliarIndicadores(v)[3]?.cor).toBe('vermelho');
    expect(avaliarIndicadores(v, com({ leves_para_vermelho: 3 }))[3]?.cor).toBe('amarelo');
  });

  it('a situação e o texto da reunião seguem o prazo da ata de p', () => {
    // Reunião na segunda, 02/03/2026; hoje é quarta, 04/03. Com 5 dias úteis, a ata vai até 09/03; com 1, até 03/03.
    const reuniao = { data: '2026-03-02', ata_em: null };
    const p = com({ dias_uteis_ata: 1 });
    expect(situacaoDaReuniao(reuniao, '2026-03-04')).toBe('ata_a_registrar');
    expect(situacaoDaReuniao(reuniao, '2026-03-04', p)).toBe('ata_atrasada');
    expect(textoDaReuniao(reuniao, '2026-03-04')).toBe('Ata a registrar até 09/03/2026');
    expect(textoDaReuniao(reuniao, '2026-03-04', p)).toBe('Ata atrasada: o prazo era 03/03/2026');
  });

  it('explicarCor no ciclo em andamento, em recuperação, diz os ciclos de p', () => {
    const p = com({ ciclos_para_voltar_ao_verde: 3 });
    const semPesquisa = { ...VERDE, media_pesquisa: null, nps: null, resposta_pesquisa: { ciclo_atual: null, ciclo_anterior: true } };
    const historico = [{ ciclo: '2026.4', limpo: false, cor_publicada: 'vermelho' as const }, { ciclo: '2026.5', limpo: true, cor_publicada: 'amarelo' as const }];
    const r = classificar(semPesquisa, historico, { cicloFechado: false }, p);
    expect(r).toMatchObject({ cor: 'amarelo', motivo: 'ciclo_em_andamento', em_recuperacao: true });
    expect(explicarCor(r, p)).toBe(
      'Amarelo, em recuperação: 1 de 3 ciclos sem alerta para voltar ao verde. O ciclo em andamento só conta quando fechar.',
    );
  });

  it('respostaPorCor segue os prazos e as reuniões de p', () => {
    const prazos = {
      ...PARAMETROS_PADRAO.prazos_tarefas,
      contato_articulador: { tipo: 'dias_uteis' as const, valor: 5 },
      contato_48h: { tipo: 'horas' as const, valor: 24 },
    };
    const r = respostaPorCor(com({ prazos_tarefas: prazos, meses_entre_reunioes: { verde: 12, amarelo: 4, vermelho: 2 } }));
    expect(r.amarelo.tarefas[0]).toMatchObject({ prazo: { tipo: 'dias_uteis', valor: 5 }, prazo_texto: 'em até 5 dias úteis' });
    expect(r.vermelho.o_que_fazer.startsWith('Contato com a Secretaria em 24 h, reunião')).toBe(true);
    expect([r.verde.rotina.at(-1), r.amarelo.rotina, r.vermelho.rotina.at(-1)]).toEqual([
      'Reunião de escuta a cada 12 meses',
      ['Reunião de escuta a cada 4 meses'],
      'Reunião de escuta a cada 2 meses',
    ]);
  });

  it('prazos da pesquisa, do relatório, da ata, das tarefas e das reuniões', () => {
    // 02/03/2026 é segunda-feira.
    // A pesquisa conta dias corridos (d3 p11): 02/03 + 5 = 07/03, um sábado.
    expect(prazoDaPesquisa('2026-03-02', com({ dias_pesquisa: 5 }))).toBe('2026-03-07');
    expect(prazoDoRelatorio('2026-11', com({ dia_util_do_relatorio: 1 }))).toBe('2026-12-01');
    expect(prazoDaAta('2026-03-02', com({ dias_uteis_ata: 1 }))).toBe('2026-03-03');
    const prazos = { ...PARAMETROS_PADRAO.prazos_tarefas, contato_48h: { tipo: 'horas' as const, valor: 24 } };
    expect(criarTarefas('vermelho', 7, '2026-11-24', 1, com({ prazos_tarefas: prazos }), { proximoComite: '2027-01-08' })[0]?.prazo_em).toBe('2026-11-25T09:00');
    const meses = { verde: 12, amarelo: 3, vermelho: 3 };
    expect(reuniaoEmDia(['2026-01-10'], 'verde', '2026-11-24')).toBe(false);
    expect(reuniaoEmDia(['2026-01-10'], 'verde', '2026-11-24', com({ meses_entre_reunioes: meses }))).toBe(true);
  });

  it('textos nas bordas: sem "De uma a nenhuma", sem "1 meses", sem número misturado com extenso', () => {
    expect(limites(com({ leves_para_vermelho: 1 })).ocorrencias.amarelo).toBe('Não há: uma ocorrência leve já dá vermelho');
    expect(limites(com({ leves_para_vermelho: 7 })).ocorrencias.amarelo).toBe('De 1 a 6 ocorrências leves');
    expect(limites(com({ leves_para_vermelho: 4 })).ocorrencias.amarelo).toBe('De uma a três ocorrências leves');
    const mensal = respostaPorCor(com({ meses_entre_reunioes: { verde: 1, amarelo: 1, vermelho: 4 } }));
    expect(mensal.verde.rotina).toContain('Reunião de escuta a cada mês');
    expect(mensal.verde.o_que_fazer).toBe('Manter a reunião mensal de escuta e a pesquisa a cada ciclo');
    expect(mensal.vermelho.o_que_fazer).toContain('reunião de escuta a cada 4 meses e acompanhamento');
    const prazos = { ...PARAMETROS_PADRAO.prazos_tarefas, observacao_formacao: { tipo: 'meses' as const, valor: 1 } };
    expect(respostaPorCor(com({ prazos_tarefas: prazos })).amarelo.tarefas[1]?.prazo_texto).toBe('em 1 mês');
  });

  it('os textos fixos do verde e do vermelho seguem os números (revisão do PR A)', () => {
    expect(RESPOSTA_POR_COR.verde.o_que_fazer).toBe('Manter a reunião semestral de escuta e a pesquisa a cada ciclo');
    expect(RESPOSTA_POR_COR.vermelho.o_que_fazer).toContain('visita técnica no semestre, reunião de escuta trimestral e acompanhamento');
    const p = com({ meses_entre_reunioes: { verde: 12, amarelo: 3, vermelho: 2 } });
    expect(respostaPorCor(p).verde.o_que_fazer).toBe('Manter a reunião anual de escuta e a pesquisa a cada ciclo');
    expect(respostaPorCor(p).vermelho.o_que_fazer).toContain('reunião de escuta bimestral e acompanhamento');
  });

  it('criarTarefas tira os títulos e os prazos de respostaPorCor(p)', () => {
    const prazos = { ...PARAMETROS_PADRAO.prazos_tarefas, plano_acao: { tipo: 'dias_uteis' as const, valor: 1 } };
    const tarefas = criarTarefas('vermelho', 7, '2026-11-24', 1, com({ prazos_tarefas: prazos }), { proximoComite: '2027-01-08' });
    expect(tarefas.map((t) => t.titulo)).toEqual(respostaPorCor().vermelho.tarefas.map((t) => t.titulo));
    expect(tarefas.find((t) => t.chave === 'plano_acao')?.prazo_em).toBe('2026-11-25');
  });

  it('meta de resposta à ocorrência', () => {
    const o = {
      id: 1,
      municipio: 1,
      data: '2026-11-02',
      registrada_em: '2026-11-02T09:00:00-03:00',
      respondida_em: '2026-11-04T09:00:00-03:00',
      origem: 'fluxo_unico' as const,
      tipo: 'leve' as const,
    };
    expect(tempoDeResposta([o]).dentro_da_meta).toBe(1);
    expect(tempoDeResposta([o], com({ meta_resposta_horas: 24 })).dentro_da_meta).toBe(0);
  });
});
