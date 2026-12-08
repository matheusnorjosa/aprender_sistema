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

/** Ciclo de 75 dias no formato 'AAAA.N', com N de 1 a 4 (como o semestre '2026.1' do ICA; calendário em `periodoDoCiclo`). */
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
  /**
   * O articulador do link ("Articulador(a) A"): uma resposta por link (V2 p. 7; `linkDaPesquisa.ts`). Sem ele, a
   * resposta não veio de um link (os dados montados à mão nos testes).
   */
  articulador?: string;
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
 * O envio da pesquisa do ciclo (d3 p5 e p6, "EnvioPesquisa"; B1b da lista de 04/12): a gestora de referência registra
 * que mandou o link a cada articulador do município. O prazo da resposta conta deste dia (10 dias, d3 p11). Sem envio no
 * ciclo, o I5 fica sem dado (d3 p10: "pendência da gestora, não do município").
 */
export interface EnvioPesquisa {
  municipio: number;
  ciclo: Ciclo;
  /** O articulador do link ("Articulador(a) A"), como em `RespostaPesquisa.articulador`. */
  articulador: string;
  /** Dia (AAAA-MM-DD) do envio. */
  enviado_em: string;
  /** Quem registrou: o id da gestora de referência do município. */
  registrado_por: number;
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

/** Formações e visitas previstas e realizadas: o que entra no Indicador 3 (cronograma cumprido). */
export interface NumerosCronograma {
  formacoes_previstas: number;
  formacoes_realizadas: number;
  visitas_previstas: number;
  visitas_realizadas: number;
}

// ---------------------------------------------------------------- o grupo "Coordenador" do modelo de dados
// Desenho V3, p. 5 e 6 (V-18 e F-4 da comparação de 03/12): o registro do dia substitui o relatório mensal. As telas
// 7.0 a 7.3 (frente L) e o motor das ações (motor2) usam estes tipos; o Indicador 3 conta por eles (`coordenador.ts`).

/** As 5 famílias de registro do Plano de Ação Pedagógica (d3 p15; selo L11). */
export type Familia = 'A' | 'B' | 'C' | 'D' | 'E';

/** Os 4 tipos de data-âncora, a base dos prazos do plano (d3 p05). */
export type TipoDataAncora = 'coordenador_informado' | 'reuniao_alinhamento' | 'inicio_em_sala' | 'inicio_semestre';

/** Na demonstração, a gestora de referência cria as datas-âncora e a SPE edita (E-4, matriz d3 p04). */
export interface DataAncora {
  id: number;
  municipio: number;
  /** O coordenador do plano que a data ancora (cada coordenador tem o seu plano no município). */
  coordenador: number;
  tipo: TipoDataAncora;
  /** AAAA-MM-DD. */
  data: string;
  /**
   * E-4: o coordenador confirma a data que a gestora de referência criou (Tela 7.0, passo 2). `null` = ainda não
   * confirmou; sem o campo, a data já veio confirmada (o plano de referência do gerador).
   */
  confirmada_em?: string | null;
  /** Só no `coordenador_informado` que veio da Tela 8: as ações 1 e 2, do Comercial e do Relacionamento. */
  comercial?: AcoesDoComercial;
}

/** Ações 1 (entrega dos materiais) e 2 (boas-vindas), registradas na Tela 8; datas AAAA-MM-DD. */
export interface AcoesDoComercial {
  ordem: string;
  entrega: string;
  boas_vindas: string;
  /** "Nova venda" (município que já é da carteira) em vez de "Novo município". */
  nova_venda: boolean;
}

/** A situação da ação do plano (d3 p15; L12): separada da situação das tarefas de resposta à cor. */
export type SituacaoAcao = 'no_prazo' | 'atencao' | 'atrasada' | 'concluida';

/** Como a formação acontece (7.2: "presencial, híbrida ou remota"); a articulação com a SME é presencial ou remota. */
export type Modalidade = 'presencial' | 'hibrida' | 'remota';

/** Uma das 30 ações do Plano de Ação Pedagógica do coordenador no município (ações 3 a 32; d3 p05 e p15). */
export interface AcaoPlano {
  id: number;
  municipio: number;
  coordenador: number;
  /** O número da ação no plano, de 3 a 32 (`ACOES_DO_PLANO`). */
  acao: number;
  familia: Familia;
  /** AAAA-MM-DD. O ciclo desta data é o ciclo em que a ação é prevista (Indicador 3, "pela data dentro do ciclo"). */
  data_planejada: string;
  /** AAAA-MM-DD: o prazo calculado a partir das datas-âncora. */
  prazo: string;
  /** Gravada pelo motor das ações (motor2) a cada dia; o gerador grava a da data de referência. */
  situacao: SituacaoAcao;
  /**
   * D24: a nova data que o coordenador deu ao não realizado, no relatório do ciclo. A ação conta como não realizada no
   * ciclo da data planejada e entra como prevista no ciclo da nova data.
   */
  reprogramada_para?: string;
  /** Tela 7.0, ação 3: as tentativas "Sem contato". A ação continua aberta, e elas não são registro de atividade. */
  tentativas?: readonly { data: string; canal: CanalOcorrencia }[];
  /** Família A: o que já vem do plano para a ficha (7.2: "Já preenchido pelo plano: presencial · 8 h/aula"). */
  modalidade?: Modalidade;
  carga_horaria?: number;
}

/** Quem conduziu a atividade (ficha A: "Formador | Coordenador"). */
export type Conducao = 'formador' | 'coordenador';

/**
 * O registro do dia de uma atividade das famílias A (formação), B (feedback) e E (articulação com a SME): fichas A, B e
 * E. Uma evidência por atividade.
 */
export interface RegistroAtividade {
  id: number;
  /** A ação do plano registrada (`AcaoPlano.id`). */
  acao_plano: number;
  municipio: number;
  coordenador: number;
  /** O número da ação (3 a 32), repetido da ação do plano para filtrar sem buscar. */
  acao: number;
  familia: 'A' | 'B' | 'E';
  /** AAAA-MM-DD: o dia em que a atividade aconteceu. É esta data que põe a formação num ciclo. */
  data: string;
  /** A e E; o feedback (B) não tem. */
  modalidade: Modalidade | null;
  conduzido_por: Conducao;
  /** Só na formação (A): a frequência é presentes ÷ inscritos. */
  inscritos: number | null;
  presentes: number | null;
  /** A evidência ("foto da lista", "print da sala"); `null` = evidência faltando (pendência da 7.1). */
  evidencia: string | null;
  /** D26: "Houve ocorrência?". Quando sim, a ocorrência entra no fluxo único com a origem `ficha_coordenador`. */
  houve_ocorrencia: boolean;
  /** Tela 7.0, ação 3: por onde foi o 1º contato com a SME. */
  canal?: CanalOcorrencia;
  /** Tela 7.0, ação 3 com a "Reunião de articulação marcada": já preenche a ação 4. */
  reuniao_marcada?: { data: string; modalidade: Modalidade };
  /** D22: a ficha A veio pré-preenchida com o evento do Aprender Sistema (data, modalidade, horas, formador). */
  pre_preenchida_por?: 'evento_do_sistema';
}

/** Quem faz cada etapa do cartão (d3 p15). O professor(a) da rede não tem login na demonstração (D20). */
export type ResponsavelEtapa = 'coordenador' | 'formador' | 'professor_rede' | 'municipio';

export interface EtapaCartao {
  etapa: 1 | 2 | 3;
  /** O número da ação da etapa (12 → 13 → 14; 9 → 10 → 11). */
  acao: number;
  responsavel: ResponsavelEtapa;
  /** AAAA-MM-DD em que a etapa foi feita; `null` = ainda não. */
  data: string | null;
  /** O arquivo da etapa (a compilação, o relatório ao município); `null` = sem arquivo. */
  arquivo: string | null;
}

/**
 * O cartão em 3 etapas das famílias C (acompanhamento de sala: visita → compilação → relatório ao município) e D
 * (avaliação: aplicação → inserção → relatório ao município). A etapa 1 da C é a visita que conta no Indicador 3 (só as
 * ações 12 e 19); a etapa 1 da D é a avaliação aplicada do relatório do ciclo.
 */
export interface CartaoEtapas {
  id: number;
  /** A ação-mãe (`AcaoPlano.id` da 12 ou 19, na C; da 9 ou 24, na D). */
  acao_plano: number;
  municipio: number;
  coordenador: number;
  familia: 'C' | 'D';
  etapas: [EtapaCartao, EtapaCartao, EtapaCartao];
  /** D22: a visita (C) veio pré-preenchida com o pedido de viagem. */
  pre_preenchida_por?: 'pedido_de_viagem';
}

export type SituacaoRelatorioCiclo = 'rascunho' | 'enviado' | 'reaberto';

/** A frase do não realizado (7.3 Z3): a justificativa é obrigatória, e a nova data reprograma a ação (D24). */
export interface JustificativaNaoRealizado {
  acao_plano: number;
  texto: string;
  /** AAAA-MM-DD; `null` = sem reprogramação. */
  nova_data: string | null;
}

/**
 * O relatório do ciclo do coordenador no município (no lugar do relatório mensal): montado pelo sistema no último dia do
 * ciclo a partir dos registros; o coordenador confere, justifica só o não realizado e envia até o 5º dia útil depois do
 * fim. Depois do envio, só a gestora pedagógica reabre.
 */
export interface RelatorioCiclo extends NumerosCronograma {
  id: number;
  coordenador: number;
  municipio: number;
  ciclo: Ciclo;
  /** AAAA-MM-DD: o último dia do ciclo. */
  montado_em: string;
  /** Presentes ÷ inscritos das formações do ciclo, em %; `null` = nenhuma formação com inscritos. */
  frequencia: number | null;
  /** Avaliações aplicadas: a etapa 1 dos cartões D feita no ciclo. */
  avaliacoes: number;
  /** As ocorrências do município com data no ciclo. */
  ocorrencias: { leves: number; reclamacoes: number };
  justificativas: JustificativaNaoRealizado[];
  situacao: SituacaoRelatorioCiclo;
  /** AAAA-MM-DD do envio; `null` = ainda não enviado. */
  enviado_em: string | null;
}

/** Ocorrência leve: dúvida, ajuste de agenda, pedido de material. Reclamação: sobre o coordenador ou os projetos. */
export type TipoOcorrencia = 'leve' | 'reclamacao';

/**
 * Coletas 3 (fluxo único), 4 (reunião de escuta) e 5 (momento reservado, confidencial), e a ficha do coordenador ("Houve
 * ocorrência?" das fichas A a E, D26; F-6: também conta no Indicador 4).
 */
export type OrigemOcorrencia = 'fluxo_unico' | 'reuniao_escuta' | 'momento_reservado' | 'ficha_coordenador';

/** Tela 8 (V2 p8): a situação da ocorrência, nesta ordem. */
export type StatusOcorrencia = 'aberta' | 'encaminhada' | 'respondida' | 'encerrada';

/** Telas 8 e 7.0: por onde foi o contato. O PDF só mostra "Telefone"; os outros estão em "Para validar". */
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
  /** No fluxo único, quem trouxe a ocorrência: o Relacionamento ou o Comercial (a chave segue "distribuidor", V2 p10). */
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
   * I3: formações e visitas realizadas ÷ previstas no ciclo, em %, somando os coordenadores do município, pelos
   * registros do dia (`coordenador.ts`); vale o confirmado na escuta. Nada previsto = sem dado.
   */
  cronograma: number | null;
  /**
   * I3 "pendente" (d3 p10): durante o ciclo e, sem todos os relatórios do ciclo enviados, até o 5º dia útil depois do
   * fim. Fica fora da regra, como o sem dado; durante o ciclo vale a prévia (`previaDoIndicador3`).
   */
  cronograma_pendente?: boolean;
  /** I4: as ocorrências dos 3 meses até o fim do ciclo, por tipo (nenhuma é um dado: verde). */
  ocorrencias: { leves: number; reclamacoes: number };
  /**
   * I5: se o município respondeu no prazo: ao menos um articulador respondeu (decisão S10); `null` = pesquisa ainda não
   * enviada ou ainda no prazo.
   */
  resposta_pesquisa: { ciclo_atual: boolean | null; ciclo_anterior: boolean | null };
  /**
   * I5 "pendente": a pesquisa do ciclo foi enviada e o prazo não acabou. O d3 p10 deixa o "sem dado" só para a pesquisa
   * não enviada (pendência da gestora, não do município). Fica fora da regra, como o sem dado.
   */
  resposta_pendente?: boolean;
}

/** Um indicador com a cor e o valor escrito para a tela ("4,2", "78%", "1 leve", "Sem dado"). */
export interface AvaliacaoIndicador {
  indicador: Indicador;
  cor: CorIndicador;
  texto: string;
  /**
   * "Pendente" (d3 p10): o I3 enquanto o relatório do ciclo pode chegar e o I5 com a pesquisa enviada e ainda no prazo.
   * Separa o pendente do sem dado sem ler o texto.
   */
  pendente?: boolean;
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

/** As tarefas da resposta à cor (Desenho V3, p. 14). A chave `contato_48h` é o contato com a Secretaria, no vermelho. */
export type ChaveTarefa =
  | 'contato_articulador'
  | 'observacao_formacao'
  | 'acompanhar_comite'
  | 'contato_48h'
  | 'reuniao_secretaria'
  | 'plano_acao'
  | 'devolutiva'
  | 'acompanhamento_quinzenal'
  | 'visita_tecnica';

/**
 * Como o prazo é contado a partir da publicação da cor (d3 p14, regra 1): "48 h" em horas corridas, "dias" em dias
 * corridos, "dias úteis" com os feriados nacionais e do Ceará, meses ("no semestre") e o próximo Comitê.
 */
export type Prazo =
  | { tipo: 'horas'; valor: number }
  | { tipo: 'dias'; valor: number }
  | { tipo: 'dias_uteis'; valor: number }
  | { tipo: 'meses'; valor: number }
  /** "Próximo Comitê": o valor é sempre 1. */
  | { tipo: 'comite'; valor: number };

export interface ModeloTarefa {
  chave: ChaveTarefa;
  titulo: string;
  prazo: Prazo;
  /** O prazo escrito para a tela ("em 10 dias úteis", "em 48 h", "a cada 15 dias", "no semestre"). */
  prazo_texto: string;
  /** "Quem age" (d3 p14). */
  quem_age: string;
  /** "Evidência que conclui" (d3 p14). */
  evidencia: string;
  /** Gerada em série (d3 p14, regra 4): a concluída abre a seguinte, até a série acabar (decisão 13). */
  recorrente?: true;
}

/**
 * Por que uma tarefa aberta deixou de valer sem ser feita. V2 p14, regra 3: a SPE cancelou, com justificativa
 * (`cancelada_spe`); regra 4 e decisão 13: a série do acompanhamento quinzenal acabou ao sair do vermelho
 * (`serie_encerrada`). A tarefa fica guardada com o motivo (decisão 57: nada some). `cancelada_comite` (decisão 42) e
 * `substituida` (decisão 43) caíram com o plano de 02/12 (as abertas continuam): só a história antiga os tem.
 */
export type MotivoEncerramento = 'cancelada_comite' | 'substituida' | 'cancelada_spe' | 'serie_encerrada';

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
  /** Data (AAAA-MM-DD) do prazo; no prazo em horas ("48 h"), com a hora (AAAA-MM-DDTHH:MM, Fortaleza). */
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

/** Uma ação do plano de ação do município (d3 p05: "ações, responsáveis, prazos"). */
export interface AcaoDoPlanoDeAcao {
  descricao: string;
  responsavel: string;
  /** AAAA-MM-DD. */
  prazo: string;
}

/**
 * O plano de ação pactuado com a Secretaria no vermelho (d3 p05 e p15, "entidade própria"; X-06). Cadastrá-lo conclui a
 * tarefa "Plano de ação pactuado" (evidência "Plano cadastrado", d3 p14).
 */
export interface PlanoDeAcao {
  id: number;
  municipio: number;
  /** AAAA-MM-DD da pactuação com a Secretaria. */
  pactuado_em: string;
  acoes: AcaoDoPlanoDeAcao[];
  /** O perfil que cadastrou e o dia (AAAA-MM-DD). */
  registrado_por: string;
  registrado_em: string;
}
