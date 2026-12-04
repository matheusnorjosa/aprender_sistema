/**
 * Tipos do Semáforo de Risco Municipal (protótipo com DADOS SIMULADOS).
 *
 * Fonte: Requisitos_Modulo_Semaforo_Risco_Municipal.pdf (NFP, nov/2026). Como em `dados/tipos.ts`, os nomes
 * de campo seguem o padrão do backend (snake_case) e as datas vão em texto (AAAA-MM-DD). Nada disto existe no
 * cadastro real ainda: são as coletas e as decisões que o módulo vai guardar. `municipio` e `coordenador` são
 * ids de `MunicipioIntegra` e `Coordenador` (cadastro único com o ICA, seção 9 do PDF).
 */

export type Cor = 'verde' | 'amarelo' | 'vermelho';

/** Cor de um indicador. `sem_dado` fica fora da regra do pior e da conta da cor (decisão 79). */
export type CorIndicador = Cor | 'sem_dado';

/** Os 5 indicadores, na ordem da tabela da seção 3 do PDF. */
export type Indicador = 'media_pesquisa' | 'nps' | 'cronograma' | 'ocorrencias' | 'resposta_pesquisa';

/** Ciclo bimestral no formato 'AAAA.N', com N de 1 a 6 (como o semestre '2026.1' do ICA). */
export type Ciclo = string;

/**
 * Coleta 1: a resposta de um articulador à pesquisa de satisfação do ciclo. A pesquisa é do município (PR B1, decisão
 * S10 de 02/12/2026 e documento V2, p. 7): cada articulador responde uma vez, e todas as respostas no prazo contam.
 */
export interface RespostaPesquisa {
  id: number;
  municipio: number;
  ciclo: Ciclo;
  /** Data (AAAA-MM-DD) da resposta. */
  respondida_em: string;
  /** Respondeu dentro do prazo de resposta do ciclo. */
  no_prazo: boolean;
  funcao_respondente: string;
  /** Identificação é opcional na pesquisa (decisão 74). */
  identificacao: string | null;
  /** Os 6 itens, de 1 a 4 (B1), na ordem do PDF (cronograma, formações, coordenador, avaliações, materiais, avanço). */
  itens: readonly number[];
  /** Nota de 0 a 10. */
  nps: number;
  /** Campo aberto: "O que precisamos melhorar com urgência?". */
  comentario: string;
}

/**
 * Coleta 2: o relatório mensal do coordenador (parte que alimenta o cronograma cumprido). Um por coordenador, município
 * e mês (PR B1; documento V3, Tela 7, uma aba por município): soma os projetos dele no município.
 */
export interface RelatorioMensal {
  id: number;
  municipio: number;
  /** O coordenador que manda o relatório (o de um ou mais projetos do município). */
  coordenador: number;
  /** Mês de referência (AAAA-MM). */
  mes: string;
  formacoes_previstas: number;
  formacoes_realizadas: number;
  visitas_previstas: number;
  visitas_realizadas: number;
  /**
   * Decisão 81: por que o coordenador mudou um número que veio pré-preenchido do sistema (formações do Aprender
   * Sistema; visitas da Logística e do pedido de viagem, FRV, decisão 82). Sem mudança, fica de fora.
   */
  justificativa?: string;
}

/** Os números do cronograma: do relatório mensal, somados no ciclo, ou confirmados na reunião de escuta (Tela 9). */
export type NumerosCronograma = Pick<
  RelatorioMensal,
  'formacoes_previstas' | 'formacoes_realizadas' | 'visitas_previstas' | 'visitas_realizadas'
>;

/** Ocorrência leve: dúvida, ajuste de agenda, pedido de material. Reclamação: sobre o coordenador ou os projetos. */
export type TipoOcorrencia = 'leve' | 'reclamacao';

/** Coletas 3 (fluxo único), 4 (reunião de escuta) e 5 (momento reservado, confidencial). */
export type OrigemOcorrencia = 'fluxo_unico' | 'reuniao_escuta' | 'momento_reservado';

/** Tela 8 (V2 p8): a situação da ocorrência, nesta ordem. */
export type StatusOcorrencia = 'aberta' | 'encaminhada' | 'respondida' | 'encerrada';

/** Tela 8: por onde o município fez contato. O PDF só mostra "Telefone"; os outros estão em "Para validar". */
export type CanalOcorrencia = 'telefone' | 'whatsapp' | 'email' | 'presencial';

export interface Ocorrencia {
  id: number;
  municipio: number;
  /** Data (AAAA-MM-DD) do contato; o registro pode ser num dia depois (`registrada_em`). */
  data: string;
  /** Data e hora do registro (AAAA-MM-DDTHH:MM:SS-03:00, hora de Fortaleza). Decisão 50. */
  registrada_em: string;
  /** Data e hora da resposta ao município, no mesmo formato; `null` = ainda sem resposta. Decisão 50. */
  respondida_em: string | null;
  origem: OrigemOcorrencia;
  /** O tipo que vale nas contas: o revisto pela gestora, quando ela reviu (V2 p10). */
  tipo: TipoOcorrencia;
  // Os campos abaixo vêm da Tela 8 (V2 p5 e p8); as ocorrências registradas antes dela não os têm.
  canal?: CanalOcorrencia;
  /** No fluxo único, quem trouxe a ocorrência: o Relacionamento ou um distribuidor (a "Origem" da Tela 8, V2 p10). */
  trazida_por?: 'relacionamento' | 'distribuidor';
  /**
   * O que o município relatou, com as palavras dele (Tela 8; na Tela 9, o que foi relatado na reunião). A do momento
   * reservado fica sem: o texto é confidencial (V2 p. 4).
   */
  descricao?: string;
  /** Sem ele, sai da resposta (`statusDaOcorrencia`). */
  status?: StatusOcorrencia;
  /** Quem registrou (V2 p4: o Relacionamento e a gestora de referência criam), para "Minhas ocorrências". */
  registrada_por?: 'relacionamento' | 'gestora_referencia';
  /** A gestora de referência que registrou (o id em `pessoas`), quando a Tela 8 sabe quem é (`?gestora=`). */
  registrada_por_pessoa?: number;
  /** O tipo com que a ocorrência foi registrada, guardado quando a gestora revê o tipo (V2 p8). */
  tipo_original?: TipoOcorrencia;
  /** O dia (AAAA-MM-DD) em que a gestora de referência, a única que revê, reviu o tipo (V2 p5: "tipo revisado por"). */
  tipo_revisto_em?: string;
  /** Quando foi encaminhada, no formato de `registrada_em`: "tratada em 48 h" é a encaminhada (plano, pergunta 12). */
  encaminhada_em?: string;
  /**
   * Quando o formulário foi salvo, no formato de `registrada_em`. A respondida já no registro fica com `registrada_em`
   * no dia do contato (o tempo de resposta conta dele); "Minhas ocorrências" acompanha o que acabou de ser registrado.
   */
  lancada_em?: string;
}

/** Os valores dos 5 indicadores de um município no ciclo. `null` = sem dado. */
export interface ValoresIndicadores {
  /** Média dos 6 itens de todas as respostas no prazo do município no ciclo (1 a 4). */
  media_pesquisa: number | null;
  /** Média das notas NPS de todas as respostas no prazo do município no ciclo (0 a 10). */
  nps: number | null;
  /**
   * Formações e visitas realizadas ÷ previstas, em %, somando os relatórios de todos os coordenadores do município
   * (PR B1; antes valia o pior projeto). Sem nada previsto = sem dado.
   */
  cronograma: number | null;
  /**
   * Ocorrências desde a 1ª formação do ano no município, por tipo (nenhuma é um dado: verde). Decisão 32.
   * `fora_da_contagem`: as do ano registradas antes da 1ª formação (ou sem formação no ano), que ficam guardadas e
   * não contam na cor; a tela diz quantas são.
   */
  ocorrencias: { leves: number; reclamacoes: number; fora_da_contagem?: number };
  /**
   * Se o município respondeu no prazo: ao menos um articulador respondeu (decisão S10); `null` = pesquisa ainda no
   * prazo ou não enviada.
   */
  resposta_pesquisa: { ciclo_atual: boolean | null; ciclo_anterior: boolean | null };
}

/** Um indicador com a cor e o valor escrito para a tela ("4,2", "78%", "1 leve", "Sem dado"). */
export interface AvaliacaoIndicador {
  indicador: Indicador;
  cor: CorIndicador;
  texto: string;
}

/** Por que o município ficou com a cor. */
export type MotivoCor =
  | 'indicador_vermelho'
  | 'tres_amarelos'
  | 'pior_indicador'
  | 'em_recuperacao'
  | 'ciclo_em_andamento'
  | 'sem_alerta';

/** Um ciclo já publicado pelo Comitê, para as regras que olham para trás. */
export interface CicloPublicado {
  ciclo: Ciclo;
  /** Ciclo fechado sem nenhum indicador em amarelo ou vermelho ("sem dado" não conta). */
  limpo: boolean;
  cor_publicada: Cor;
}

/** A cor que o sistema sugere para o ciclo, com o que a explica. */
export interface ResultadoCor {
  cor: Cor;
  motivo: MotivoCor;
  /** Os indicadores que definiram a cor (os vermelhos, os amarelos); vazio quando não há alerta. */
  decisivos: Indicador[];
  avaliacoes: AvaliacaoIndicador[];
  /** Indicadores sem dado no ciclo, que ficaram fora da regra. */
  sem_dado: Indicador[];
  /** Ciclo sem nenhum indicador amarelo ou vermelho. */
  limpo: boolean;
  /** Ciclos limpos seguidos, contando o atual só se ele já fechou (para o "em recuperação"). */
  ciclos_limpos: number;
  em_recuperacao: boolean;
  /**
   * Um indicador em vermelho (decisão 38) ou três amarelos (decisão 39): a cor oficial vira vermelho na hora, sem
   * esperar o Comitê, que confirma ou desfaz depois.
   */
  vermelho_imediato: boolean;
}

/**
 * De onde veio a cor oficial: o vermelho na hora (decisões 38 e 39, sem reunião) ou o Comitê, no ordinário (data
 * marcada pela SPE, decisão 40) ou no extraordinário (convocado a critério da SPE, decisão 41).
 */
export type OrigemDecisao = 'vermelho_automatico' | 'comite_ordinario' | 'comite_extraordinario';

/**
 * Uma cor oficial publicada para o município no ciclo: pelo Comitê de Satisfação ou, no vermelho na hora, pelo
 * próprio sistema (`origem: 'vermelho_automatico'`, que o Comitê confirma ou desfaz depois).
 */
export interface DecisaoComite {
  municipio: number;
  ciclo: Ciclo;
  cor_sugerida: Cor;
  cor_publicada: Cor;
  /** Obrigatória quando a cor publicada é diferente da sugerida. */
  justificativa: string | null;
  /** Data (AAAA-MM-DD) da publicação; no vermelho automático, a data do dado que o disparou. */
  publicada_em: string;
  origem: OrigemDecisao;
}

export type ChaveTarefa =
  | 'contato_articulador'
  | 'observacao_formacao'
  | 'contato_48h'
  | 'reuniao_secretaria'
  | 'plano_acao'
  | 'devolutiva'
  | 'visita_tecnica';

/**
 * Como o prazo é contado a partir da publicação da cor: dias úteis (segunda a sexta, decisões 33 e 34) ou meses
 * ("no bimestre", "no semestre", decisão 35).
 */
export type Prazo = { tipo: 'dias_uteis'; valor: number } | { tipo: 'meses'; valor: number };

export interface ModeloTarefa {
  chave: ChaveTarefa;
  titulo: string;
  prazo: Prazo;
  /** O prazo escrito para a tela ("em 2 dias úteis", "no bimestre"). */
  prazo_texto: string;
}

/**
 * Por que uma tarefa aberta deixou de valer sem ser feita. Decisão 42: o Comitê desfez a cor (`cancelada_comite`).
 * Decisão 43: a mesma cor publicada de novo reabriu as tarefas da cor (`substituida`). V2 p14, regra 3: a SPE
 * cancelou, com justificativa (`cancelada_spe`). A tarefa fica guardada com o motivo (decisão 57: nada some).
 */
export type MotivoEncerramento = 'cancelada_comite' | 'substituida' | 'cancelada_spe';

/** Uma tarefa criada quando a cor é publicada. */
export interface TarefaResposta {
  /** Único em `DadosSemaforo.tarefas` (a mesma chave e data podem se repetir quando a cor reabre). */
  id: number;
  chave: ChaveTarefa;
  titulo: string;
  municipio: number;
  cor: Cor;
  /** Data (AAAA-MM-DD) da publicação da cor. */
  criada_em: string;
  /** Data (AAAA-MM-DD) do prazo. */
  prazo_em: string;
  /** Data (AAAA-MM-DD) da conclusão; `null` = não foi feita. */
  concluida_em: string | null;
  /** A evidência que conclui (V2 p14), escrita por quem registrou a conclusão na tela; o gerador não a preenche. */
  evidencia?: string;
  /** A tarefa aberta que deixou de valer, com o motivo e a data (e a justificativa, no cancelamento da SPE); `null` = vale. */
  encerramento: { motivo: MotivoEncerramento; em: string; justificativa?: string } | null;
}

export type EstadoTarefa = 'no_prazo' | 'vence_hoje' | 'vencida' | 'concluida' | MotivoEncerramento;

export type Mudanca = 'piorou' | 'melhorou' | 'igual' | 'sem_anterior';
