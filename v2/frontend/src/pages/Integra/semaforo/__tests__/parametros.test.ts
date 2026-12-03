/**
 * PR A do plano do Semáforo (02/12/2026): os números das regras moram num objeto só, com valor padrão. Sem argumento,
 * tudo continua igual; com outro objeto, a regra segue o número novo (a tela 11 vai editar esses números).
 */
import { describe, expect, it } from 'vitest';
import type { ValoresIndicadores } from '../tipos';
import { PARAMETROS_PADRAO, type Parametros } from '../parametros';
import {
  RESPOSTA_POR_COR,
  avaliarIndicadores,
  classificar,
  corOcorrencias,
  criarTarefas,
  explicarCor,
  limites,
  prazoDaAta,
  prazoDaPesquisa,
  prazoDoRelatorio,
  reuniaoEmDia,
  tempoDeResposta,
} from '../regras';

const VERDE: ValoresIndicadores = {
  media_pesquisa: 4.5,
  nps: 9.5,
  cronograma: 95,
  ocorrencias: { leves: 0, reclamacoes: 0 },
  resposta_pesquisa: { ciclo_atual: true, ciclo_anterior: true },
};

const com = (mudanca: Partial<Parametros>): Parametros => ({ ...PARAMETROS_PADRAO, ...mudanca });

describe('PARAMETROS_PADRAO', () => {
  it('tem os números de hoje (02/12/2026), nenhum a mais e nenhum a menos', () => {
    expect(PARAMETROS_PADRAO).toEqual({
      faixas: {
        media_pesquisa: { verde: 4, amarelo: 3 },
        nps: { verde: 9, amarelo: 7 },
        cronograma: { verde: 90, amarelo: 70 },
      },
      leves_para_vermelho: 2,
      amarelos_para_vermelho: 3,
      ciclos_para_voltar_ao_verde: 2,
      nota_item: { minima: 1, maxima: 5 },
      dias_uteis_pesquisa: 10,
      dia_util_do_relatorio: 5,
      dias_uteis_ata: 5,
      meta_resposta_horas: 48,
      meses_entre_reunioes: { verde: 6, amarelo: 3, vermelho: 3 },
      dias_entre_reunioes: 30,
      prazos_tarefas: {
        contato_articulador: { tipo: 'dias_uteis', valor: 10 },
        observacao_formacao: { tipo: 'meses', valor: 2 },
        contato_48h: { tipo: 'dias_uteis', valor: 2 },
        reuniao_secretaria: { tipo: 'dias_uteis', valor: 5 },
        plano_acao: { tipo: 'dias_uteis', valor: 15 },
        devolutiva: { tipo: 'dias_uteis', valor: 30 },
        visita_tecnica: { tipo: 'meses', valor: 6 },
      },
    });
  });
});

describe('outro Parametros muda a regra; sem argumento, nada muda', () => {
  it('faixa de I1 em 3,25 (V2): média 3,5 passa de amarelo a verde', () => {
    const p = com({ faixas: { ...PARAMETROS_PADRAO.faixas, media_pesquisa: { verde: 3.25, amarelo: 2.5 } } });
    const v = { ...VERDE, media_pesquisa: 3.5 };
    expect(classificar(v, []).cor).toBe('amarelo');
    expect(classificar(v, [], {}, p).cor).toBe('verde');
    expect(avaliarIndicadores({ ...v, media_pesquisa: 2.6 }, p)[0]?.cor).toBe('amarelo');
  });

  it('4 amarelos para o vermelho: 3 amarelos ficam amarelo', () => {
    const v = { ...VERDE, media_pesquisa: 3.5, nps: 8, cronograma: 80 };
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
      [{ tipo: 'meses', valor: 2 }, 'no bimestre'],
    ]);
    expect(RESPOSTA_POR_COR.vermelho.o_que_fazer.startsWith('Contato com o articulador municipal em 2 dias úteis, reunião')).toBe(true);
  });

  it('o texto da régua segue os números', () => {
    const p = com({
      faixas: { media_pesquisa: { verde: 3.25, amarelo: 2.5 }, nps: { verde: 9, amarelo: 7 }, cronograma: { verde: 85, amarelo: 60 } },
      leves_para_vermelho: 3,
    });
    expect(limites(p).media_pesquisa).toEqual({ verde: '3,25 ou mais', amarelo: '2,5 a menos de 3,25', vermelho: 'menos de 2,5' });
    expect(limites(p).cronograma).toEqual({ verde: '85% ou mais', amarelo: '60% a menos de 85%', vermelho: 'menos de 60%' });
    expect(limites(p).ocorrencias.vermelho).toBe('Reclamação sobre o coordenador ou os projetos, ou três ou mais ocorrências');
  });

  it('prazos da pesquisa, do relatório, da ata, das tarefas e das reuniões', () => {
    // 02/03/2026 é segunda-feira.
    expect(prazoDaPesquisa('2026-03-02', com({ dias_uteis_pesquisa: 5 }))).toBe('2026-03-09');
    expect(prazoDoRelatorio('2026-11', com({ dia_util_do_relatorio: 1 }))).toBe('2026-12-01');
    expect(prazoDaAta('2026-03-02', com({ dias_uteis_ata: 1 }))).toBe('2026-03-03');
    const prazos = { ...PARAMETROS_PADRAO.prazos_tarefas, contato_48h: { tipo: 'dias_uteis' as const, valor: 1 } };
    expect(criarTarefas('vermelho', 7, '2026-11-24', 1, com({ prazos_tarefas: prazos }))[0]?.prazo_em).toBe('2026-11-25');
    const meses = { verde: 12, amarelo: 3, vermelho: 3 };
    expect(reuniaoEmDia(['2026-01-10'], 'verde', '2026-11-24')).toBe(false);
    expect(reuniaoEmDia(['2026-01-10'], 'verde', '2026-11-24', com({ meses_entre_reunioes: meses }))).toBe(true);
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
