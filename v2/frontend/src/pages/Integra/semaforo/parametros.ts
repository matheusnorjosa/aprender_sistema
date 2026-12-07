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
  /** Dias corridos para o articulador responder, depois do envio do link (d3 p11 e p21, sugestão: "10 dias após o envio"). */
  dias_pesquisa: number;
  /**
   * O relatório do ciclo do coordenador vence neste dia útil depois do fim do ciclo, com feriados (d3 p08 e p21); até
   * ele, o Indicador 3 fica "pendente". A decisão 77 (5º dia útil do mês seguinte) caiu.
   */
  dia_util_do_relatorio: number;
  /** Ações do Plano de Ação: ficam em "atenção" este número de dias úteis antes do prazo (i4 p15; lido pelo motor2). */
  dias_uteis_atencao_do_plano: number;
  /** 1º contato com a SME: dias úteis depois de o coordenador ser informado pelos gestores de relacionamento e comercial (i4 p15; Tela 7.0). */
  dias_uteis_primeiro_contato_sme: number;
  /** Dias úteis para registrar a ata depois da reunião de escuta (decisão 48). */
  dias_uteis_ata: number;
  /** Meta de resposta à ocorrência, em horas corridas (decisão 50). */
  meta_resposta_horas: number;
  /** Meses entre as reuniões de escuta, por cor (seção 5). */
  meses_entre_reunioes: Record<Cor, number>;
  /** Uma reunião de escuta por vez: a seguinte fica a este número de dias ou mais (rodada 5). */
  dias_entre_reunioes: number;
  /**
   * Prazo de cada tarefa, contado da publicação da cor (d3 p14, regra 1; plano de 02/12, pergunta 3: caem as decisões
   * 33, 34 e 37). O acompanhamento quinzenal é o intervalo da série.
   */
  prazos_tarefas: Record<ChaveTarefa, Prazo>;
  /** 1º contato com a SME: dias úteis depois de o coordenador ser informado pelos gestores de relacionamento e comercial (i4 p15). */
  primeiro_contato_sme: number;
  /** Ações do Plano de Ação: "atenção" a até estes dias úteis do prazo (d3 p15; i4 p15). */
  acoes_atencao: number;
  /**
   * Os prazos do plano do coordenador, em dias úteis (d3 p15 e telas 7.0 a 7.3). D28: ficam aqui, sem campo na Tela 11.
   * A inserção conta da aplicação da avaliação.
   */
  prazos_plano: {
    articulacao_virtual: number;
    articulacao_presencial: number;
    feedback: number;
    segunda_formacao: number;
    compilacao: number;
    insercao: number;
    /** Ação 1 (Tela 8): entrega dos materiais, depois da ordem de fornecimento. */
    materiais: number;
    /** Ação 2 (Tela 8): boas-vindas, depois da entrega. */
    boas_vindas: number;
  };
}

/** Congela o objeto e tudo dentro dele: o padrão não muda por engano (revisão do PR A). */
function congelar<T extends object>(objeto: T): T {
  for (const valor of Object.values(objeto)) if (typeof valor === 'object' && valor !== null) congelar(valor as object);
  return Object.freeze(objeto);
}

export const PARAMETROS_PADRAO: Parametros = congelar({
  faixas: {
    // PR B1: a escala de 1 a 4 e as faixas do documento V2 (p. 7 e p. 9).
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
  dias_uteis_atencao_do_plano: 5,
  dias_uteis_primeiro_contato_sme: 5,
  dias_uteis_ata: 5,
  meta_resposta_horas: 48,
  meses_entre_reunioes: { verde: 6, amarelo: 3, vermelho: 3 },
  dias_entre_reunioes: 30,
  prazos_tarefas: {
    contato_articulador: { tipo: 'dias_uteis', valor: 10 },
    // "No ciclo (75 dias)".
    observacao_formacao: { tipo: 'dias', valor: 75 },
    acompanhar_comite: { tipo: 'comite', valor: 1 },
    contato_48h: { tipo: 'horas', valor: 48 },
    reuniao_secretaria: { tipo: 'dias', valor: 5 },
    plano_acao: { tipo: 'dias', valor: 15 },
    devolutiva: { tipo: 'dias', valor: 30 },
    acompanhamento_quinzenal: { tipo: 'dias', valor: 15 },
    visita_tecnica: { tipo: 'meses', valor: 6 },
  },
  primeiro_contato_sme: 5,
  acoes_atencao: 5,
  prazos_plano: { articulacao_virtual: 5, articulacao_presencial: 10, feedback: 5, segunda_formacao: 30, compilacao: 15, insercao: 20, materiais: 21, boas_vindas: 7 },
});
