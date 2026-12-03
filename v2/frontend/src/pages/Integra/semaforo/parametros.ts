/**
 * Os números das regras do Semáforo num lugar só (PR A do plano de 02/12/2026). As funções de `regras.ts` recebem
 * `p: Parametros = PARAMETROS_PADRAO` como último argumento: sem ele, valem os números de hoje. A Tela 11
 * (Administração, PR P2) edita uma cópia destes valores, que vale só no ciclo aberto (`SemaforoDemoContext`); o padrão
 * fica congelado e é o que vale nos ciclos já fechados.
 *
 * Fica fixo no código, e não aqui: a ordem das regras, "sem dado fica fora" e a faixa fechada embaixo (≥).
 */
import type { ChaveTarefa, Cor, Prazo } from './tipos';

/** A partir de `verde`, verde; a partir de `amarelo`, amarelo; abaixo, vermelho. */
export interface Faixa {
  verde: number;
  amarelo: number;
}

export interface Parametros {
  /** I1 (média da pesquisa), I2 (NPS) e I3 (cronograma, em %). */
  faixas: Record<'media_pesquisa' | 'nps' | 'cronograma', Faixa>;
  /** I4: ocorrências leves que já dão vermelho (uma reclamação sempre dá). */
  leves_para_vermelho: number;
  /** Amarelos no mesmo ciclo que valem vermelho. */
  amarelos_para_vermelho: number;
  /** Ciclos seguidos sem alerta para voltar ao verde. */
  ciclos_para_voltar_ao_verde: number;
  /** A nota de cada item da pesquisa. */
  nota_item: { minima: number; maxima: number };
  /** Dias úteis para o articulador responder, depois do envio do link (decisão 76). */
  dias_uteis_pesquisa: number;
  /** O relatório do mês vence neste dia útil do mês seguinte (decisão 77). */
  dia_util_do_relatorio: number;
  /** Dias úteis para registrar a ata depois da reunião de escuta (decisão 48). */
  dias_uteis_ata: number;
  /** Meta de resposta à ocorrência, em horas corridas (decisão 50). */
  meta_resposta_horas: number;
  /** Meses entre as reuniões de escuta, por cor (seção 5). */
  meses_entre_reunioes: Record<Cor, number>;
  /** Uma reunião de escuta por vez: a seguinte fica a este número de dias ou mais (rodada 5). */
  dias_entre_reunioes: number;
  /** Prazo de cada tarefa, contado da publicação da cor (decisões 33 a 35). */
  prazos_tarefas: Record<ChaveTarefa, Prazo>;
  /**
   * O ritmo do plano aprovado de 02/12 (4 ciclos de 75 dias por ano; ocorrências dos últimos 3 meses), que a Tela 11
   * mostra. Ainda não entram na conta: ela usa o ciclo de 2 meses e as ocorrências do ano até o calendário dos ciclos
   * (PR B2) e o I4 de 3 meses (PR C) passarem a ler estes números. Por isso a Tela 11 os mostra sem edição.
   */
  ciclos_por_ano: number;
  dias_do_ciclo: number;
  meses_janela_ocorrencias: number;
}

/** Congela o objeto e tudo dentro dele: o padrão não muda por engano (revisão do PR A). */
function congelar<T extends object>(objeto: T): T {
  for (const valor of Object.values(objeto)) if (typeof valor === 'object' && valor !== null) congelar(valor as object);
  return Object.freeze(objeto);
}

export const PARAMETROS_PADRAO: Parametros = congelar({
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
  ciclos_por_ano: 4,
  dias_do_ciclo: 75,
  meses_janela_ocorrencias: 3,
});
