/**
 * Gerador dos DADOS SIMULADOS do Semáforo de Risco Municipal. Determinístico: a mesma semente dá sempre a
 * mesma demonstração (o PRNG do ICA, nunca Math.random). Nada é lido nem gravado no banco.
 *
 * Municípios REAIS: os do relatório de deslocamento (`dados/deslocamento.ts`), sem os de ações suspensas.
 * Pessoas FICTÍCIAS: os coordenadores e as gestoras de referência são os da lista fixa do ICA
 * (`dados/gerador.ts`), cadastro único da seção 9 do PDF: o município que também está no ICA leva o id, os
 * projetos (um por atendimento: município × coleção × coordenador) e a gestora de referência de lá (ver
 * `gerarDadosSemaforo`). Os articuladores não têm nome ("Articulador(a) A").
 *
 * "Hoje" da demonstração: segunda-feira, 07/12/2026 (`DATA_REFERENCIA_SEMAFORO`), no dia 49 do Ciclo 4 · 2026
 * (20/10/2026 a 02/01/2027). A reunião de validação passou para 21/12/2026 (decisão do dono de 04/12); o "hoje" da
 * demonstração continua 07/12. O envio da pesquisa é registrado por município (B1b): a maioria em 20/10, alguns
 * atrasados (30/11, 01/12 e 03/12) e um sem envio; o prazo é de 10 dias corridos depois do envio de cada um
 * (`prazoDaPesquisa`). O histórico tem 6 ciclos de 75 dias fechados (2025.2 a 2026.3), cada um
 * publicado pelo Comitê ordinário numa sexta-feira, na data marcada pela SPE (decisão 40).
 *
 * A história pronta (garantida por `__tests__/dados.test.ts`) está em `HISTORIAS_SEMAFORO`. Fora dela, o
 * PRNG sorteia um perfil por município e, em alguns ciclos, um único alerta amarelo; as cores sugeridas
 * saem das regras (`regras.ts`), nunca escritas à mão. O vermelho na hora (decisões 38 e 39) também sai das
 * regras, com a data do dado que o disparou.
 */
import { criarPrng, gerarDadosSimulados, SEMENTE_DEMO } from '../dados/gerador';
import { DESLOCAMENTO_MUNICIPIOS } from '../dados/deslocamento';
import type { Coordenador, Pessoa } from '../dados/tipos';
import type { UFCode } from '@/types/organizacao';
import {
  cicloSemAlerta,
  classificar,
  DIAS_ENTRE_REUNIOES,
  contarOcorrencias,
  corDaPesquisa,
  criarTarefas,
  divergem,
  emDiaUtil,
  estadoDaTarefa,
  mediaDaPesquisa,
  mediaNps,
  mudancaEntreCiclos,
  ocorrenciasNaJanela,
  periodicidadeDaCor,
  prazoDaPesquisa,
  proximaDaSerie,
  respondeuNoPrazo,
  somarDias,
  somarDiasUteis,
  tarefaAberta,
} from './regras';
import { PARAMETROS_PADRAO, type Parametros } from './parametros';
import { cicloAnterior, cicloDaData, cicloSeguinte, periodoDoCiclo } from './calendario';
import {
  ACOES_DO_PLANO,
  contarCronograma,
  cronogramaDoMunicipio,
  feitaEm,
  FORMACAO_DO_FEEDBACK,
  FORMACOES_NO_I3,
  montarRelatorioCiclo,
  planoDeReferencia,
  relatadoAteAReuniao,
  VISITAS_NO_I3,
  type AncorasDoAno,
} from './coordenador';
import { situacaoDaAcao } from './acoesDoCoordenador';
import { diaUtilAnterior, somarDiasUteisComFeriados } from './feriados';
import type {
  AcaoPlano,
  CartaoEtapas,
  ChaveTarefa,
  Ciclo,
  CicloPublicado,
  Cor,
  DataAncora,
  DecisaoComite,
  EnvioPesquisa,
  Indicador,
  NumerosCronograma,
  Ocorrencia,
  RegistroAtividade,
  RelatorioCiclo,
  RelatorioMensal,
  RespostaPesquisa,
  ResultadoCor,
  TarefaResposta,
  TipoOcorrencia,
  ValoresIndicadores,
} from './tipos';

export const SEMENTE_SEMAFORO = SEMENTE_DEMO;
/** O "hoje" fixo da demonstração (segunda-feira da reunião de validação). */
export const DATA_REFERENCIA_SEMAFORO = '2026-12-07';
export const CICLO_ATUAL_SEMAFORO: Ciclo = '2026.4';

/** O coordenador da porta, fixado na geração dos dados. Na versão real, é quem entrou. */
export function coordenadorDaDemonstracao(dados: Pick<DadosSemaforo, 'coordenador_da_porta'>): number {
  return dados.coordenador_da_porta;
}

/**
 * Na demonstração, a porta é de quem tem mais municípios na semente (no empate, o de menor número), como na tela antiga.
 * Só o gerador conta: um início registrado na Tela 8 não troca a porta.
 */
function coordenadorComMaisMunicipios(doGerador: readonly MunicipioSemaforo[]): number {
  const municipios = new Map<number, number>();
  for (const m of doGerador) {
    for (const c of new Set(m.projetos.map((p) => p.coordenador))) {
      if (c !== null) municipios.set(c, (municipios.get(c) ?? 0) + 1);
    }
  }
  return [...municipios].sort(([a, x], [b, y]) => y - x || a - b)[0]?.[0] ?? 0;
}

/**
 * O que as telas 7.0 e 7.2 mostram na demonstração (D27), na carteira do coordenador da porta, o com mais municípios
 * (`coordenadorDaDemonstracao`). Sem sorteio, e depois do sorteio dos registros: o resto dos dados da semente não muda.
 * - `previsto_hoje`: a atividade de estudo de Canarana fica para hoje (i4 p10, "Previsto para hoje"), e o feedback dela,
 *   5 dias úteis depois. A prévia do Indicador 3 de Canarana sobe de 50% para 100% ao registrar.
 * - `municipio_novo`: Campo Largo entra na carteira com um projeto novo (TEMA). As ações 1 e 2 foram feitas (materiais em
 *   23/11, boas-vindas em 02/12, quando o coordenador foi informado), e a gestora de referência criou o alinhamento de
 *   04/12, que ele confirmou em 03/12 (E-4). O 1º contato com a SME é o "fazer agora" da Tela 7.0, e o aviso do município
 *   novo está no sino do coordenador.
 */
export const DEMONSTRACAO_DO_COORDENADOR = {
  previsto_hoje: { nome: 'Canarana', uf: 'BA', acao: 31 },
  municipio_novo: {
    nome: 'Campo Largo',
    uf: 'PR',
    projeto: { id: 20001, nome: 'TEMA' },
    informado: '2026-12-02',
    comercial: { ordem: '2026-11-03', entrega: '2026-11-23', boas_vindas: '2026-12-02', nova_venda: false },
    alinhamento: '2026-12-04',
    confirmado: '2026-12-03',
  },
} as const;

/**
 * Um projeto da Aprender Editora contratado pelo município, coordenado por um coordenador (decisão 46). Desde o PR B1, o
 * projeto não tem cronograma nem pesquisa próprios: o relatório mensal é do coordenador no município, e a pesquisa é do
 * município (decisão S10).
 */
export interface ProjetoMunicipio {
  /** No ICA, o id do `Atendimento` (município × coleção × coordenador); fora do ICA, acima de 10000. */
  id: number;
  /** O nome da coleção do projeto ("NOVO LENDO"). */
  nome: string;
  /** id do `Coordenador`; `null` = projeto ainda sem coordenador (sem relatório mensal). */
  coordenador: number | null;
  /**
   * Quem acompanha o projeto na Secretaria, sem nome ("Articulador(a) A"); pode ser o mesmo em dois projetos. A pesquisa
   * vai a cada articulador do município, que responde uma vez (decisão S10).
   */
  articulador: string;
  /**
   * O ciclo em que o projeto começou, quando foi depois do primeiro ciclo dos dados (Itaquiraí-MS, 2026.4). Sem ele,
   * o projeto existe desde antes do histórico. Antes desse ciclo, o projeto não tem coleta nem cor.
   */
  desde?: Ciclo;
}

/** Município monitorado (`Municipio`: id, nome, uf) com quem responde por ele. */
export interface MunicipioSemaforo {
  id: number;
  nome: string;
  uf: UFCode;
  /**
   * id do coordenador do primeiro projeto que tem coordenador; `null` = nenhum projeto com coordenador. Para ver
   * cada projeto, use `projetos`.
   */
  coordenador: number | null;
  /** id da gestora de referência (`Pessoa`); é ela quem manda o link da pesquisa, sem o coordenador (decisão 73). */
  gestora_referencia: number;
  /** Os projetos do município (pelo menos um). */
  projetos: ProjetoMunicipio[];
}

/**
 * Coleta 4: a reunião de escuta com o município (semestral no verde, trimestral no amarelo e no vermelho). É
 * marcada antes e a ata é registrada até 5 dias úteis depois (decisão 48; ver `situacaoDaReuniao`).
 */
export interface ReuniaoEscuta {
  id: number;
  municipio: number;
  /** Data (AAAA-MM-DD) marcada para a reunião. */
  data: string;
  periodicidade: 'semestral' | 'trimestral';
  /** Data (AAAA-MM-DD) em que a ata foi registrada; `null` = ata ainda não registrada. */
  ata_em: string | null;
  /** O município confirmou o cronograma na reunião (vem na ata). */
  cronograma_confirmado: boolean;
  /**
   * Os números do ciclo confirmados ou corrigidos com o município na reunião (Tela 9 Z5): no Indicador 3, vale o
   * confirmado (`cronogramaDoMunicipio`). Sem eles, valem os registros do coordenador.
   */
  cronograma?: NumerosCronograma;
  /** O que ficou combinado, sem nomes de pessoas (vem na ata). */
  encaminhamentos: string;
  // Tela 9 (desenho V3, p. 10): a ata registrada ali traz também estes campos.
  participantes?: string;
  coordenadores_presentes?: string;
  pauta?: string;
  /** O registro do que foi conversado. */
  ata?: string;
  /** S9 e D12: o momento reservado, registrado à parte da ata, no dia da reunião. Confidencial (V2 p. 4). */
  reservado?: MomentoReservado;
}

/** Uma ocorrência relatada na reunião de escuta ou no momento reservado (N44). */
export interface OcorrenciaDaEscuta {
  descricao: string;
  tipo: TipoOcorrencia;
}

export interface MomentoReservado {
  /** Data (AAAA-MM-DD) do registro. */
  registrado_em: string;
  /** Percepções do articulador (confidencial). */
  percepcoes: string;
  /** Com o texto, só aqui: as ocorrências que entram no indicador não levam a descrição. */
  ocorrencias: OcorrenciaDaEscuta[];
}

export type TipoComite = 'ordinario' | 'extraordinario';

/**
 * Uma reunião do Comitê de Satisfação. O ordinário tem a data marcada pela SPE a cada ciclo (decisão 40); o
 * extraordinário é convocado a critério da SPE (decisão 41).
 */
export interface ReuniaoComite {
  id: number;
  /** O ciclo que o Comitê decide. */
  ciclo: Ciclo;
  tipo: TipoComite;
  /** Data (AAAA-MM-DD) marcada pela SPE. */
  data: string;
}

/** Um relatório mensal que o coordenador corrigiu: a versão anterior, com o dia da correção (AAAA-MM-DD). */
export type RelatorioCorrigido = RelatorioMensal & { corrigido_em: string };

/** Tudo o que o Semáforo lê. Hoje vem do gerador; na versão real, da API do Aprender Sistema. */
export interface DadosSemaforo {
  origem: 'simulado' | 'aprender_sistema';
  /** O "hoje" das contas (AAAA-MM-DD): tarefas, pesquisa no prazo, ocorrências do ano. */
  data_referencia: string;
  ciclo_atual: Ciclo;
  /** Do mais antigo ao atual (o último está em andamento). */
  ciclos: Ciclo[];
  municipios: MunicipioSemaforo[];
  coordenadores: Coordenador[];
  /** O coordenador da porta da demonstração (`coordenadorDaDemonstracao`). */
  coordenador_da_porta: number;
  /** As gestoras de referência. */
  pessoas: Pessoa[];
  /**
   * B1b (d3 p5 e p14): o envio da pesquisa de cada município no ciclo, um por articulador, registrado pela gestora de
   * referência. O prazo da resposta conta dele (`prazoDaPesquisaNoMunicipio`); sem envio, o I5 fica sem dado.
   */
  envios: EnvioPesquisa[];
  respostas: RespostaPesquisa[];
  /**
   * Provisório até as Telas 7.0 a 7.3 (frente L): o relatório mensal antigo, que a Tela 6 ainda lê (a tela do
   * coordenador que o lia saiu no PR l1-coordenador; sai com o motor1). O gerador o monta dos registros do coordenador (`relatoriosMensaisProvisorios`); nenhuma cor lê daqui (o
   * relatório agora é do ciclo, `relatorios_ciclo`).
   */
  relatorios: RelatorioMensal[];
  /**
   * Decisão 57: as versões anteriores dos relatórios corrigidos (mesmo coordenador, município e mês), com o dia da
   * correção. Ficam guardadas e fora das contas, que leem só `relatorios`.
   */
  relatorios_corrigidos: RelatorioCorrigido[];
  /**
   * Provisório (decisões 81 e 82, revistas pela D22): os números do mês que o relatório mensal antigo traz
   * pré-preenchidos, nos meses do ciclo atual, tirados dos registros do coordenador (`relatoriosMensaisProvisorios`).
   */
  do_sistema: NumerosDoMes[];
  ocorrencias: Ocorrencia[];
  // O grupo "Coordenador" do modelo de dados (Desenho V3, p. 5 e 6): o plano, os registros do dia e o relatório do ciclo.
  /** As datas-âncora do plano de cada coordenador no município, um ano por vez. */
  datas_ancora: DataAncora[];
  /** As 30 ações do plano de cada coordenador no município, por ano. */
  acoes_plano: AcaoPlano[];
  /** Os registros do dia das famílias A, B e E. */
  registros: RegistroAtividade[];
  /** Os cartões em 3 etapas das famílias C e D. */
  cartoes: CartaoEtapas[];
  /** Os relatórios do ciclo dos ciclos fechados (o do ciclo atual é montado no último dia dele). */
  relatorios_ciclo: RelatorioCiclo[];
  reunioes: ReuniaoEscuta[];
  /** As reuniões do Comitê marcadas ou convocadas pela SPE. */
  comites: ReuniaoComite[];
  /**
   * Na ordem em que foram publicadas: a última de cada município é a cor em vigor. Inclui o vermelho na hora
   * (`origem: 'vermelho_automatico'`).
   */
  decisoes: DecisaoComite[];
  /** Todas as tarefas, inclusive as concluídas, canceladas e substituídas (decisão 57: nada some). */
  tarefas: TarefaResposta[];
}

/** Os números de um coordenador num município e mês: o que o sistema traz para o relatório mensal. */
export type NumerosDoMes = Omit<RelatorioMensal, 'id' | 'justificativa'>;

/** Decisões 81 e 82: os números do sistema para o relatório do coordenador no município e mês (AAAA-MM); sem dado, `undefined`. */
export function doSistema(
  dados: Pick<DadosSemaforo, 'do_sistema'>,
  municipio: number,
  coordenador: number,
  mes: string,
): NumerosDoMes | undefined {
  return dados.do_sistema.find((x) => x.municipio === municipio && x.coordenador === coordenador && x.mes === mes);
}

/** Os municípios da história pronta da demonstração. */
export const HISTORIAS_SEMAFORO = {
  /**
   * Reclamação em 30/11: vermelho na hora, com as tarefas nascendo em 30/11; o Comitê extraordinário, convocado
   * pela SPE, confirmou em 02/12. A reunião com a Secretaria (5 dias corridos: 05/12 é sábado, e o
   * protótipo passa para a segunda, leitura em Para validar) vence hoje. A reclamação foi
   * respondida em 54 h (fora da meta de 48 h) e a ata da reunião de escuta de 04/12 ainda está por registrar.
   */
  vermelho_prazo_hoje: { nome: 'Horizonte', uf: 'CE' },
  /**
   * Reclamação na quinta-feira 03/12, registrada pela gestora de referência e respondida em 54 h, como a de Horizonte
   * (o tempo médio do ciclo na Tela 4 segue em 54 h): vermelho na hora, ainda sem Comitê (a faixa "Vermelho imediato"
   * da Tela 1, como no desenho). O contato de 48 h corridas (d3 p14) venceu em 05/12 e foi feito em 04/12. Ibaretama
   * (gerência 2, sem outra ocorrência) não cruza com as histórias da Tela 6 (alertas da gerência 1) nem com as "Minhas
   * ocorrências" do Relacionamento (Tela 8).
   */
  vermelho_aguarda_comite: { nome: 'Ibaretama', uf: 'CE' },
  /** Vermelho em 2026.2, ciclo limpo em 2026.3: amarelo "em recuperação" (1 de 2). A ata da reunião de 27/11 está atrasada. */
  em_recuperacao: { nome: 'Sobral', uf: 'CE' },
  /** Sem resposta à pesquisa em 2026.2 e 2026.3: vermelho pela resposta. Tem uma reunião de escuta agendada. */
  sem_resposta_dois_ciclos: { nome: 'Jequié', uf: 'BA' },
  /**
   * Um pedido de material em 2026.3 sugeriu amarelo; o Comitê publicou verde, com justificativa. Pela janela de 3 meses
   * até o fim do ciclo (I4), a ocorrência de setembro já não conta no ciclo atual; um novo pedido, de 12/11, faz a
   * sugerida voltar a amarelo.
   */
  alterada_pelo_comite: { nome: 'Maringá', uf: 'PR' },
  /**
   * NPS em vermelho em 2026.2 e de novo em 2026.3, sem nenhuma ocorrência: a pesquisa e as ocorrências divergem (decisão
   * 49). O vermelho publicado de novo reabre as tarefas do vermelho, e a visita técnica de 2026.2, ainda aberta, fica
   * "substituída" (decisão 43).
   */
  divergente: { nome: 'Mucambo', uf: 'CE' },
  /**
   * Amarelo desde 2026.3, na carteira da gestora de Horizonte (Tela 3): o contato com o articulador (10 dias úteis, até
   * 20/11) ficou por fazer, e uma ocorrência leve registrada no domingo (06/12, 2h) está sem resposta, 31 h de 48 h às
   * 9h de hoje. A ocorrência não muda a cor: o município já está amarelo.
   */
  ocorrencia_a_tratar: { nome: 'Candeias', uf: 'BA' },
  /**
   * Amarelos desde 2026.3, na mesma carteira (Tela 3): a reunião de escuta trimestral depois do amarelo ainda não foi
   * marcada. A última foi a semestral de setembro (21/09 e 28/09), e a próxima vence em 21/12 e 28/12, no prazo: as 2
   * "Reuniões de escuta a agendar" do desenho.
   */
  escuta_a_agendar: { nome: 'Alto Santo', uf: 'CE' },
  escuta_no_fim_do_ciclo: { nome: 'Aracati', uf: 'CE' },
} as const satisfies Record<string, { nome: string; uf: UFCode }>;

/**
 * Os relatórios que não chegaram, por coordenador (nome do cadastro simulado do ICA, da gerência da gestora
 * pedagógica). Só na semente da demonstração; garantida por `__tests__/pedagogica.test.ts`.
 * - `atrasado`: o relatório do Ciclo 3 · 2026 (06/08 a 19/10) de um coordenador ficou em rascunho, e o prazo (26/10)
 *   passou: "não enviado" na Tela 6 (i4 p07, Z4). O I3 do ciclo já conta pelos registros depois do prazo, e os
 *   municípios dele são verdes: a cor não muda.
 * - `vence_hoje`: o relatório mensal provisório (sem tela desde o PR l1-coordenador; sai com o motor1) de novembro de um
 *   município de outro coordenador vence hoje (07/12); os dos outros municípios dele chegaram. Nenhuma cor lê o
 *   relatório mensal.
 */
export const HISTORIA_DOS_RELATORIOS = {
  atrasado: { coordenador: 'Lucinéia Barreto', ciclo: '2026.3' },
  vence_hoje: { coordenador: 'Jucélia Montenegro', mes: '2026-11', municipio: { nome: 'São José do Calçado', uf: 'ES' } },
} as const;

/**
 * A história da coordenadora da porta (a do relatório atrasado; Tela 7.1, i4 p09) no ciclo em andamento, que ainda não
 * foi publicado: sem ela, a 7.1 da demonstração sai toda verde e sem cartão em andamento. Só na semente da
 * demonstração; garantida por `__tests__/historiaDoCoordenador.test.ts`. Nenhuma cor publicada muda: as datas que saem
 * do Ciclo 3 levam uma visita e uma aplicação já feitas, e o I3 do Ciclo 3 desses municípios fica em 100%.
 */
export const HISTORIA_DO_COORDENADOR = {
  coordenador: HISTORIA_DOS_RELATORIOS.atrasado.coordenador,
  /** A atividade de estudo de 30/11 não aconteceu: 1 de 2, "prazo vencido". */
  formacao_atrasada: { nome: 'Cianorte', uf: 'PR' },
  /** A atividade de estudo foi planejada para 16/12, com o feedback 5 dias úteis depois: 1 de 2, "prevista para 16/12". */
  formacao_prevista: { nome: 'Centenário do Sul', uf: 'PR', data: '2026-12-16' },
  /** O 2º acompanhamento ficou para 23/11 e a visita não aconteceu: "1 visita atrasada", 2 de 3. */
  visita_atrasada: { nome: 'Guarapuava', uf: 'PR', data: '2026-11-23' },
  /** O 2º acompanhamento foi em 19/11: a visita feita e a compilação com o formador (o cartão C em andamento). */
  cartao_c: { nome: 'Mandaguari', uf: 'PR', data: '2026-11-19' },
  /** A 2ª avaliação foi aplicada em 17/11: a inserção aguarda o professor(a) da rede (o cartão D em andamento). */
  cartao_d: { nome: 'Bom Jesus da Lapa', uf: 'BA', data: '2026-11-17' },
  /** A atividade de estudo de 03/12 foi registrada sem a evidência: "1 evidência faltando". */
  sem_evidencia: { nome: 'Mandaguari', uf: 'PR' },
  /** D21 e F-5: a devolutiva trimestral que a gestora de referência deixou no fim do Ciclo 3, em "Devolutivas recebidas". */
  devolutiva_trimestral: {
    data: '2026-10-30',
    texto: 'Ciclo 3 com as formações no prazo. Para o Ciclo 4, registrar a evidência no mesmo dia da atividade.',
  },
} as const;

// ---------------------------------------------------------------- ciclos (o calendário mora em `calendario.ts`)

export {
  CICLOS_POR_ANO,
  DIAS_DO_CICLO,
  cicloAnterior,
  cicloDaData,
  datasDoCiclo,
  nomeDoCiclo,
  nomeDoMes,
  periodoDoCiclo,
  type PeriodoCiclo,
} from './calendario';

// ---------------------------------------------------------------- a cor de cada ciclo, a partir das coletas

export type ColetasSemaforo = Pick<
  DadosSemaforo,
  'ciclos' | 'municipios' | 'envios' | 'respostas' | 'ocorrencias' | 'acoes_plano' | 'registros' | 'cartoes' | 'relatorios_ciclo'
> &
  Partial<Pick<DadosSemaforo, 'reunioes'>>;

/** Um momento reservado registrado na Tela 9, com a reunião em que entrou. Confidencial (V2 p. 4). */
export type MomentoReservadoDaReuniao = MomentoReservado & { reuniao: number; data: string };

/**
 * A aba "Momento reservado" da Ficha (só para quem o lê): os momentos reservados do município, da reunião mais nova à
 * mais antiga, com as percepções e as ocorrências com o texto. A Tela 9 e a Ficha leem daqui a mesma coisa.
 */
export function momentosReservados(coletas: Partial<Pick<DadosSemaforo, 'reunioes'>>, municipio: number): MomentoReservadoDaReuniao[] {
  return (coletas.reunioes ?? [])
    .filter((r) => r.municipio === municipio)
    .sort((a, b) => b.data.localeCompare(a.data))
    .flatMap((r) => (r.reservado ? [{ reuniao: r.id, data: r.data, ...r.reservado }] : []));
}

/** O primeiro envio de cada município e ciclo, por lista de envios (a lista não muda: o contexto troca por outra). */
const PRIMEIRO_ENVIO = new WeakMap<readonly EnvioPesquisa[], Map<string, string>>();

/**
 * O dia (AAAA-MM-DD) em que a gestora de referência registrou o envio da pesquisa do município no ciclo (o primeiro, se
 * os links saíram em dias diferentes), se foi até `ate`; sem envio, `null` (B1b; d3 p5 e p10).
 */
export function envioDaPesquisa(coletas: Pick<DadosSemaforo, 'envios'>, municipio: number, ciclo: Ciclo, ate?: string): string | null {
  let primeiro = PRIMEIRO_ENVIO.get(coletas.envios);
  if (!primeiro) {
    primeiro = new Map();
    for (const e of coletas.envios) {
      const chave = `${e.municipio}|${e.ciclo}`;
      const antes = primeiro.get(chave);
      if (antes === undefined || e.enviado_em < antes) primeiro.set(chave, e.enviado_em);
    }
    PRIMEIRO_ENVIO.set(coletas.envios, primeiro);
  }
  const envio = primeiro.get(`${municipio}|${ciclo}`) ?? null;
  return envio !== null && (ate === undefined || envio <= ate) ? envio : null;
}

/** O último dia para o município responder a pesquisa do ciclo: 10 dias depois do envio dele (d3 p11); sem envio, `null`. */
export function prazoDaPesquisaNoMunicipio(
  coletas: Pick<DadosSemaforo, 'envios'>,
  municipio: number,
  ciclo: Ciclo,
  p: Parametros = PARAMETROS_PADRAO,
  ate?: string,
): string | null {
  const envio = envioDaPesquisa(coletas, municipio, ciclo, ate);
  return envio === null ? null : prazoDaPesquisa(envio, p);
}

/**
 * A data das contas de um ciclo, vista de `hoje`: o próprio hoje enquanto o ciclo está aberto e até o prazo do
 * relatório do ciclo (o Indicador 3 ainda pode mudar); depois, o dia seguinte a esse prazo, e o ciclo não muda mais.
 */
export function referenciaDoCiclo(ciclo: Ciclo, hoje: string, p: Parametros = PARAMETROS_PADRAO): string {
  const { prazo_relatorio } = periodoDoCiclo(ciclo, p);
  return hoje <= prazo_relatorio ? hoje : somarDias(prazo_relatorio, 1);
}

/**
 * Os 5 indicadores do município no ciclo, com o que se sabia na data de referência (`referenciaDoCiclo`: no ciclo
 * fechado, o dia seguinte ao prazo do relatório do ciclo; no ciclo atual, o "hoje" da demonstração).
 *
 * PR B1 (decisão S10 e documentos V2 e V3 de 02/12/2026): tudo por município. A média e o NPS juntam as respostas no
 * prazo de todos os articuladores; o município respondeu quando ao menos um respondeu no prazo (e a pesquisa foi enviada).
 * PR C (motor1, Desenho V3 p. 9 a 11): o cronograma (I3) soma os registros de todos os coordenadores pela data dentro do
 * ciclo, vale o confirmado na escuta e fica "pendente" até o prazo do relatório do ciclo (`cronogramaDoMunicipio`); as
 * ocorrências (I4) são as dos 3 meses até o fim do ciclo, de todas as origens. Rodada 4: antes do primeiro projeto do
 * município (`ProjetoMunicipio.desde`), a resposta à pesquisa fica sem dado.
 */
export function valoresDoCiclo(
  coletas: ColetasSemaforo,
  municipio: number,
  ciclo: Ciclo,
  dataReferencia: string,
  p: Parametros = PARAMETROS_PADRAO,
): ValoresIndicadores {
  const { fim, prazo_relatorio } = periodoDoCiclo(ciclo, p);
  const anterior = cicloAnterior(ciclo);
  const projetos = coletas.municipios.find((m) => m.id === municipio)?.projetos ?? [];
  const comecou = (c: Ciclo): boolean => projetos.some((p) => p.desde === undefined || c >= p.desde);
  const doMunicipio = coletas.respostas.filter((r) => r.municipio === municipio);
  // V2 (p. 9 e p. 11): só as respostas no prazo contam, na média, no NPS e na resposta à pesquisa.
  const respostas = doMunicipio.filter((r) => r.ciclo === ciclo && r.no_prazo && r.respondida_em <= dataReferencia);
  const ocorrencias = coletas.ocorrencias.filter((o) => o.municipio === municipio);
  const cronograma = cronogramaDoMunicipio(coletas, municipio, ciclo, dataReferencia, prazo_relatorio);
  // B1b (d3 p10): a pesquisa conta como enviada só com o envio do município no ciclo, até a data de referência.
  const prazo = prazoDaPesquisaNoMunicipio(coletas, municipio, ciclo, p, dataReferencia);
  const enviada = comecou(ciclo) && prazo !== null;
  const respondeu = enviada ? respondeuNoPrazo(respostas, dataReferencia > prazo) : null;
  return {
    media_pesquisa: mediaDaPesquisa(respostas),
    nps: mediaNps(respostas),
    // Pendente não tem valor final: a tela mostra a prévia à parte (`previaDoIndicador3`).
    cronograma: cronograma.pendente ? null : cronograma.valor,
    ...(cronograma.pendente && { cronograma_pendente: true }),
    ocorrencias: contarOcorrencias(ocorrenciasNaJanela(ocorrencias, fim, dataReferencia)),
    resposta_pesquisa: {
      // I5: sem dado sem o envio do município (pendência da gestora, não do município) e antes do projeto.
      ciclo_atual: respondeu,
      // Antes do primeiro ciclo dos dados, ou do município, ou sem envio nele, não se sabe (não é "não respondeu").
      ciclo_anterior:
        coletas.ciclos.includes(anterior) && comecou(anterior) && envioDaPesquisa(coletas, municipio, anterior) !== null
          ? respondeuNoPrazo(doMunicipio.filter((r) => r.ciclo === anterior), true)
          : null,
    },
    // I5 "pendente" (d3 p10): enviada, ainda sem resposta no prazo e com o prazo aberto.
    ...(enviada && respondeu === null && { resposta_pendente: true }),
  };
}

export interface CicloAvaliado {
  ciclo: Ciclo;
  /** A cor que as regras sugerem com os dados do ciclo. */
  resultado: ResultadoCor;
  /** A última decisão do ciclo (do Comitê ou o vermelho na hora); `null` = ainda não publicada. */
  decisao: DecisaoComite | null;
  /**
   * Rodada 4: o ciclo é de antes do primeiro projeto do município (`ProjetoMunicipio.desde`). Não tem coleta nem cor:
   * a tela não mostra a cor sugerida dele.
   */
  antes_do_projeto: boolean;
}

export interface SituacaoMunicipio {
  municipio: number;
  /** Todos os ciclos, do mais antigo ao atual (o atual com os dados até a data de referência). */
  ciclos: CicloAvaliado[];
  /** A última decisão publicada (de qualquer ciclo) e a cor que está em vigor. */
  decisao_vigente: DecisaoComite | null;
  cor_vigente: Cor;
  /** A cor em vigor é um vermelho na hora que o Comitê ainda não confirmou nem desfez (decisão 38). */
  aguardando_comite: boolean;
}

/**
 * A situação do município: a cor sugerida de cada ciclo, o que foi publicado e a cor em vigor. `p` (a Tela 11) vale só
 * no ciclo aberto; os ciclos fechados ficam com o padrão, como foram publicados.
 *
 * B6 (S3 do dono, de 02/12; d3 p13): `cicloAtualFechado` diz que o ciclo atual já saiu da fase aberta (em consolidação,
 * em Comitê ou publicado). Aí a sugerida dele segue as 5 regras do V3, como num ciclo fechado; a "cor mantida até o
 * ciclo fechar" (`ciclo_em_andamento`) fica só na prévia, com o ciclo aberto.
 */
export function avaliarMunicipio(
  dados: DadosSemaforo,
  municipio: number,
  p: Parametros = PARAMETROS_PADRAO,
  { cicloAtualFechado = false }: { cicloAtualFechado?: boolean } = {},
): SituacaoMunicipio {
  const decisoes = dados.decisoes.filter((d) => d.municipio === municipio);
  const projetos = dados.municipios.find((m) => m.id === municipio)?.projetos ?? [];
  const historico: CicloPublicado[] = [];
  const ciclos = dados.ciclos.map((ciclo): CicloAvaliado => {
    const cicloFechadoPelaData = periodoDoCiclo(ciclo).fim < dados.data_referencia;
    const cicloFechado = cicloFechadoPelaData || (ciclo === dados.ciclo_atual && cicloAtualFechado);
    const doCiclo = cicloFechadoPelaData ? PARAMETROS_PADRAO : p;
    const referencia = referenciaDoCiclo(ciclo, dados.data_referencia, doCiclo);
    const resultado = classificar(valoresDoCiclo(dados, municipio, ciclo, referencia, doCiclo), historico, { cicloFechado }, doCiclo);
    const decisao = decisoes.filter((d) => d.ciclo === ciclo).at(-1) ?? null;
    if (decisao) {
      historico.push({ ciclo, limpo: cicloFechado && cicloSemAlerta(resultado, decisao.cor_publicada), cor_publicada: decisao.cor_publicada });
    }
    const antes_do_projeto = projetos.length > 0 && projetos.every((p) => p.desde !== undefined && ciclo < p.desde);
    return { ciclo, resultado, decisao, antes_do_projeto };
  });
  const decisao_vigente = decisoes.at(-1) ?? null;
  return {
    municipio,
    ciclos,
    decisao_vigente,
    cor_vigente: decisao_vigente?.cor_publicada ?? 'verde',
    aguardando_comite: decisao_vigente?.origem === 'vermelho_automatico',
  };
}

/** O que põe o município no topo da fila do Comitê (Tela 1), do que pesa mais ao que pesa menos. */
export interface DestaqueNaFila {
  aguardando: boolean;
  /** A cor sugerida agora não é a publicada no ciclo anterior. */
  mudou: boolean;
  recuperacao: boolean;
  /** Tem tarefa aberta vencida ou vencendo hoje. */
  urgente: boolean;
}

export function destaqueNaFila(dados: DadosSemaforo, s: SituacaoMunicipio): DestaqueNaFila {
  const n = s.ciclos.length;
  const r = s.ciclos[n - 1]!.resultado;
  const anterior = s.ciclos[n - 2]?.decisao?.cor_publicada ?? null;
  return {
    aguardando: s.aguardando_comite,
    mudou: ['piorou', 'melhorou'].includes(mudancaEntreCiclos(anterior, r.cor).mudanca),
    recuperacao: r.em_recuperacao,
    urgente: dados.tarefas.some(
      (t) => t.municipio === s.municipio && tarefaAberta(t) && ['vence_hoje', 'vencida'].includes(estadoDaTarefa(t, dados.data_referencia)),
    ),
  };
}

/** Quantos cartões cada coluna da Tela 1 mostra antes do "+ N municípios" (A3; o desenho mostra 2 ou 3). */
export const NO_COMECO = 3;

/**
 * O peso do município na fila do Comitê (Tela 1; menor vem antes), como no desenho: no topo de cada cor, quem espera o
 * Comitê, quem mudou de cor, quem está em recuperação e quem tem tarefa vencida ou vencendo hoje, nessa ordem
 * (`destaqueNaFila`); depois, quem tem todos os indicadores com dado (o verde do desenho abre com "Todos os indicadores
 * verdes"), quem só tem o I3 "pendente" (o relatório do ciclo ainda pode chegar, d3 p10) e, por último, quem tem
 * indicador sem dado. O empate fica com o nome. A Tela 1 e o começo da demonstração (`estadoInicial`) usam a mesma ordem.
 */
export function pesoNaFila(dados: DadosSemaforo, s: SituacaoMunicipio): number {
  const d = destaqueNaFila(dados, s);
  const r = s.ciclos.at(-1)!.resultado;
  const pendentes = r.avaliacoes.filter((a) => a.pendente === true).length;
  const fora = r.sem_dado.length > pendentes ? 0.5 : pendentes > 0 ? 0.25 : 0;
  return (d.aguardando ? 0 : 8) + (d.mudou ? 0 : 4) + (d.recuperacao ? 0 : 2) + (d.urgente ? 0 : 1) + fora;
}

/**
 * A fila do Comitê (Tela 1): as situações na ordem de `pesoNaFila` e, no empate, pelo nome (`nome`, pelo id do
 * município). A Tela 1 e o começo da demonstração (`estadoInicial`) usam esta mesma ordem.
 */
export function ordenarFila(
  dados: DadosSemaforo,
  situacoes: readonly SituacaoMunicipio[],
  nome: (municipio: number) => string,
): SituacaoMunicipio[] {
  const peso = new Map(situacoes.map((s) => [s.municipio, pesoNaFila(dados, s)]));
  return [...situacoes].sort((a, b) => peso.get(a.municipio)! - peso.get(b.municipio)! || nome(a.municipio).localeCompare(nome(b.municipio), 'pt-BR'));
}

const proximoId = (lista: readonly { id: number }[]): number => lista.reduce((max, x) => Math.max(max, x.id), 0) + 1;

/**
 * O prazo de "Acompanhar o caso no Comitê" (d3 p14, "Próximo Comitê"): o Comitê seguinte ao da publicação. Depois do
 * ordinário, é o do ciclo seguinte; depois do vermelho na hora ou do extraordinário, o ordinário do mesmo ciclo. O
 * ordinário se reúne depois do prazo do relatório do ciclo, que é o dia usado aqui.
 */
export function proximoComite(decisao: Pick<DecisaoComite, 'ciclo' | 'origem'>): string {
  return periodoDoCiclo(decisao.origem === 'comite_ordinario' ? cicloSeguinte(decisao.ciclo) : decisao.ciclo).prazo_relatorio;
}

/**
 * As tarefas depois de uma publicação (Desenho V3, p. 14). `anterior` é a cor que valia antes (a última decisão do
 * município). Nenhuma tarefa é apagada (decisão 57):
 * - mesma cor no mesmo ciclo (o Comitê confirma o vermelho na hora, ou repete a decisão): nada nasce nem se encerra, e
 *   só o "Acompanhar o caso no Comitê" se conclui;
 * - a decisão de um Comitê conclui o "Acompanhar o caso no Comitê" aberto ("Decisão registrada");
 * - fora do vermelho, a série do acompanhamento quinzenal acaba (regra 4 e decisão 13): a aberta fica "série
 *   encerrada";
 * - nascem as tarefas da cor publicada, menos as que já estão abertas (regra 5). As abertas de antes continuam até a
 *   conclusão ou o cancelamento justificado pela SPE (regra 3): caem as decisões 42 e 43.
 */
export function tarefasDepoisDaPublicacao(
  tarefas: readonly TarefaResposta[],
  anterior: DecisaoComite | null,
  nova: DecisaoComite,
  p: Parametros = PARAMETROS_PADRAO,
): TarefaResposta[] {
  const dia = nova.publicada_em.split('-').reverse().join('/');
  // A decisão de um Comitê conclui o "Acompanhar o caso no Comitê", também quando confirma a mesma cor (o vermelho na
  // hora que o extraordinário confirma).
  const concluiAcompanhar = (t: TarefaResposta): boolean =>
    nova.origem !== 'vermelho_automatico' && t.municipio === nova.municipio && tarefaAberta(t) && t.chave === 'acompanhar_comite' && t.criada_em < nova.publicada_em;
  const concluir = (t: TarefaResposta): TarefaResposta => ({ ...t, concluida_em: nova.publicada_em, evidencia: `Decisão registrada no Comitê de ${dia}` });
  if (anterior && anterior.ciclo === nova.ciclo && anterior.cor_publicada === nova.cor_publicada) {
    return tarefas.map((t) => (concluiAcompanhar(t) ? concluir(t) : t));
  }
  const atualizadas = tarefas.map((t): TarefaResposta => {
    if (t.municipio !== nova.municipio || !tarefaAberta(t)) return t;
    if (concluiAcompanhar(t)) return concluir(t);
    if (t.chave === 'acompanhamento_quinzenal' && nova.cor_publicada !== 'vermelho') {
      return { ...t, encerramento: { motivo: 'serie_encerrada', em: nova.publicada_em } };
    }
    return t;
  });
  const jaAbertas = new Set(atualizadas.filter((t) => t.municipio === nova.municipio && tarefaAberta(t)).map((t) => t.chave));
  const novas = criarTarefas(nova.cor_publicada, nova.municipio, nova.publicada_em, proximoId(tarefas), p, {
    jaAbertas,
    proximoComite: proximoComite(nova),
  });
  return [...atualizadas, ...novas];
}

/**
 * Conclui hoje a tarefa com a evidência (V2 p14). A série do acompanhamento quinzenal continua enquanto o município está
 * no vermelho (`emVermelho`): a concluída abre a seguinte (d3 p14, regra 4).
 */
export function concluirTarefaNaLista(
  tarefas: readonly TarefaResposta[],
  id: number,
  evidencia: string | undefined,
  em: string,
  emVermelho: boolean,
  p: Parametros = PARAMETROS_PADRAO,
): TarefaResposta[] {
  const t = tarefas.find((x) => x.id === id);
  if (!t) return [...tarefas];
  const concluida: TarefaResposta = { ...t, concluida_em: em, ...(evidencia !== undefined && { evidencia }) };
  const lista = tarefas.map((x) => (x.id === id ? concluida : x));
  return t.chave === 'acompanhamento_quinzenal' && emVermelho ? [...lista, proximaDaSerie(t, proximoId(tarefas), em, p)] : lista;
}

/**
 * Decisões 38 e 39: um indicador em vermelho ou três amarelos mudam a cor oficial na hora, sem esperar o Comitê.
 * Depois de registrar um dado em `depois` (no dia do registro, `data`), publica o vermelho na hora (com as tarefas
 * nascendo nesse dia, ou no dia da decisão em vigor, se ela for depois), se a cor em vigor ainda não é vermelho.
 *
 * B4 (d3 p13): o vermelho provisório volta a cada coleta. Se o Comitê desfez o vermelho e a sugerida continua vermelha,
 * qualquer registro novo do município refaz o vermelho na hora (a regra das decisões 38 e 42, "só um alerta novo",
 * caiu na releitura de 04/12).
 */
export function aplicarVermelhoAutomatico(
  depois: DadosSemaforo,
  municipio: number,
  data: string,
  p: Parametros = PARAMETROS_PADRAO,
): DadosSemaforo {
  const s = avaliarMunicipio(depois, municipio, p);
  const atual = s.ciclos.at(-1);
  if (!atual?.resultado.vermelho_imediato || s.cor_vigente === 'vermelho') return depois;
  // As tarefas contam do registro (d3 p13 e p14, regra 2): quem chama passa o dia do registro. O `vigente > data`
  // fica só para a ordem das decisões: o vermelho não entra antes da decisão em vigor.
  const vigente = s.decisao_vigente?.publicada_em;
  const decisao: DecisaoComite = {
    municipio,
    ciclo: atual.ciclo,
    cor_sugerida: 'vermelho',
    cor_publicada: 'vermelho',
    justificativa: null,
    publicada_em: vigente !== undefined && vigente > data ? vigente : data,
    origem: 'vermelho_automatico',
  };
  return {
    ...depois,
    decisoes: [...depois.decisoes, decisao],
    tarefas: tarefasDepoisDaPublicacao(depois.tarefas, s.decisao_vigente, decisao, p),
  };
}

// ---------------------------------------------------------------- decisão 49: convergência

export interface Convergencia {
  /** Municípios com pesquisa no ciclo (sem pesquisa, não há o que comparar). */
  comparados: number;
  /** Cada município comparado, com as duas cores (a matriz da Tela 4). */
  pares: { municipio: number; pesquisa: Cor; ocorrencias: Cor }[];
  /** Pesquisa verde e ocorrências vermelhas, ou o contrário. */
  divergentes: { municipio: number; pesquisa: Cor; ocorrencias: Cor }[];
}

/**
 * No ciclo, compara para cada município a cor da pesquisa (a pior entre a média e o NPS) com a cor das ocorrências.
 * Divergem quando uma é verde e a outra vermelha.
 */
export function convergencia(situacoes: readonly SituacaoMunicipio[], ciclo: Ciclo): Convergencia {
  const pares: Convergencia['pares'] = [];
  for (const s of situacoes) {
    const avaliacoes = s.ciclos.find((c) => c.ciclo === ciclo)?.resultado.avaliacoes ?? [];
    const cor = (i: Indicador) => avaliacoes.find((a) => a.indicador === i)?.cor ?? 'sem_dado';
    const pesquisa = corDaPesquisa(cor('media_pesquisa'), cor('nps'));
    const ocorrencias = cor('ocorrencias');
    if (pesquisa === 'sem_dado' || ocorrencias === 'sem_dado') continue;
    pares.push({ municipio: s.municipio, pesquisa, ocorrencias });
  }
  return { comparados: pares.length, pares, divergentes: pares.filter((p) => divergem(p.pesquisa, p.ocorrencias)) };
}

// ---------------------------------------------------------------- o gerador

/**
 * Os ciclos fechados e a sexta-feira em que o Comitê ordinário publicou cada um (data marcada pela SPE), depois do
 * prazo do relatório do ciclo (5º dia útil depois do fim).
 */
const PUBLICACAO: Readonly<Record<Ciclo, string>> = {
  '2025.2': '2025-08-22',
  '2025.3': '2025-11-07',
  '2025.4': '2026-01-16',
  '2026.1': '2026-06-05',
  '2026.2': '2026-08-21',
  '2026.3': '2026-11-06',
};
const CICLOS_FECHADOS = Object.keys(PUBLICACAO);
/** Comitê extraordinário convocado pela SPE para o vermelho na hora de Horizonte (quarta-feira). */
const EXTRAORDINARIA = '2026-12-02';
/** O Comitê ordinário do ciclo atual, marcado pela SPE (sexta-feira depois do prazo do relatório, 08/01/2027). */
const ORDINARIO_DO_CICLO_ATUAL = '2027-01-15';

type Nivel = 'amarelo' | 'vermelho';
/** O alerta planejado de um município num ciclo; o resto do ciclo sai verde. */
type Plano = Partial<Record<Indicador, Nivel>>;

const H = HISTORIAS_SEMAFORO;
const chave = (h: { nome: string; uf: string }) => `${h.nome}-${h.uf}`;
const PLANOS_DA_HISTORIA: Record<string, Record<Ciclo, Plano>> = {
  // Horizonte tem um coordenador e 3 formações e visitas previstas no ciclo: faltar uma já daria vermelho (`amareloPossivel`).
  [chave(H.vermelho_prazo_hoje)]: { '2026.3': { nps: 'amarelo' } },
  [chave(H.em_recuperacao)]: { '2026.2': { media_pesquisa: 'vermelho' } },
  [chave(H.sem_resposta_dois_ciclos)]: { '2026.2': { resposta_pesquisa: 'amarelo' }, '2026.3': { resposta_pesquisa: 'amarelo' } },
  [chave(H.alterada_pelo_comite)]: { '2026.3': { ocorrencias: 'amarelo' } },
  [chave(H.divergente)]: { '2026.2': { nps: 'vermelho' }, '2026.3': { nps: 'vermelho' } },
  [chave(H.ocorrencia_a_tratar)]: { '2026.3': { nps: 'amarelo' } },
  [chave(H.escuta_a_agendar)]: { '2026.3': { resposta_pesquisa: 'amarelo' } },
  [chave(H.escuta_no_fim_do_ciclo)]: { '2026.3': { cronograma: 'amarelo' } },
};
const ALTERACAO_DO_COMITE = {
  municipio: chave(H.alterada_pelo_comite),
  ciclo: '2026.3',
  cor: 'verde' as Cor,
  justificativa: 'A ocorrência foi um pedido de material, entregue na mesma semana. A Secretaria confirmou que está tudo em dia.',
};
/** A reclamação de Horizonte: registrada numa segunda-feira e respondida 54 h depois (fora da meta de 48 h). */
const RECLAMACAO_DA_HISTORIA = {
  registrada_em: '2026-11-30T10:15:00-03:00',
  respondida_em: '2026-12-02T16:15:00-03:00',
  trazida_por: 'relacionamento',
  descricao: 'Queixa sobre a aplicação do projeto: a formação começou sem o material dos professores.',
} as const;
/** A reclamação de Ibaretama, que espera o Comitê: registrada pela gestora de referência, respondida 54 h depois. */
const RECLAMACAO_SEM_COMITE = {
  registrada_em: '2026-12-03T09:30:00-03:00',
  respondida_em: '2026-12-05T15:30:00-03:00',
  registrada_por: 'gestora_referencia',
  descricao: 'Queixa sobre a formação: o encontro de 02/12 foi cancelado sem aviso.',
} as const;
/**
 * Os dois contatos mais novos do Relacionamento, ainda sem resposta, são os selos âmbar e cinza da zona 5 da Tela 8
 * (v3_p09, T8-07), em dois municípios diferentes, como os do desenho: a leve aberta de Candeias (06/12, a "ocorrência a
 * tratar" do painel da gestora, PR H) e esta, encaminhada, em Petrolina. Petrolina fica fora das histórias e da pauta
 * do Comitê: está no amarelo publicado, com todos os indicadores do ciclo atual em verde, e não tem outra ocorrência. A
 * leve deixa o I4 em amarelo e a cor continua amarela, pela janela de 3 meses com todas as origens (plano de 02/12,
 * PR C); a frase da cor diz a verdade ("Amarelo: Ocorrências … em amarelo"). Era Aquiraz até o motor1: com os ciclos de
 * 75 dias, Aquiraz ficou no verde publicado e com uma leve em abril, e a leve de dezembro mudaria a cor dele. Num
 * vermelho da pauta, a leve entraria na frase do vermelho e pareceria o motivo dele (Jequié e Mucambo, até a revisão de
 * 03/12). Em Horizonte ou em Candeias, uma leve a mais daria vermelho (2 leves já são vermelho).
 */
const CONTATOS_SEM_RESPOSTA = [
  {
    municipio: 'Petrolina-PE',
    data: '2026-12-03',
    registrada_em: '2026-12-03T14:20:00-03:00',
    encaminhada_em: '2026-12-03T16:05:00-03:00',
    status: 'encaminhada',
    trazida_por: 'relacionamento',
    descricao: 'Pedido de material complementar.',
  },
] as const;
/** As descrições das ocorrências leves simuladas: os exemplos do desenho (v3_p03 e p09). */
const DESCRICOES_LEVES = [
  'Pedido de material complementar.',
  'Ajuste de agenda da formação.',
  'Dúvida sobre o envio dos kits.',
  'Pediu para remarcar a formação.',
] as const;

const ALERTAS_SORTEAVEIS: readonly Indicador[] = ['media_pesquisa', 'nps', 'cronograma', 'ocorrencias', 'resposta_pesquisa'];
const LETRAS = ['A', 'B', 'C', 'D', 'E', 'F'];

/** V2 (p. 7, "Com quem") e V3 (p. 11): quem responde a pesquisa escolhe uma destas funções. */
export const FUNCOES_RESPONDENTE = ['Diretor(a) de ensino', 'Técnico(a) que acompanha os projetos', 'Secretário(a)'] as const;
const COMENTARIOS = {
  verde: [
    'Manter o ritmo das formações.',
    'Os professores elogiaram as últimas formações.',
    'Seria bom receber os materiais um pouco antes.',
    'Nada urgente no momento.',
  ],
  amarelo: [
    'Precisamos ajustar o calendário das formações.',
    'Alguns materiais chegaram atrasados.',
    'As devolutivas das avaliações demoraram.',
  ],
  vermelho: ['As formações não estão acontecendo como combinado.', 'Falta retorno da equipe sobre as avaliações.'],
};
const ENCAMINHAMENTOS = {
  semestral: ['Cronograma do semestre confirmado.', 'Agenda das próximas formações combinada.'],
  trimestral: ['Plano de acompanhamento revisto com a Secretaria.', 'Novas datas de formação combinadas.'],
};

/** Data e hora de Fortaleza (UTC−3, sem horário de verão) no formato das ocorrências. */
function comHora(data: string, hora: number, minuto: number): string {
  return `${data}T${String(hora).padStart(2, '0')}:${String(minuto).padStart(2, '0')}:00-03:00`;
}

function somarHoras(dataHora: string, horas: number): string {
  const fortaleza = new Date(Date.parse(dataHora) + (horas - 3) * 3_600_000);
  return `${fortaleza.toISOString().slice(0, 19)}-03:00`;
}

// ---------------------------------------------------------------- o coordenador: plano e registros simulados

/** O primeiro dia dos dados: o do ciclo fechado mais antigo. Ação do plano antes dele fica fora. */
const INICIO_DOS_DADOS = periodoDoCiclo(CICLOS_FECHADOS[0]!).inicio;
const ANOS_DO_PLANO = [2025, 2026] as const;

/**
 * Um cronograma amarelo (de 70% a menos de 90%) só existe deixando de fazer pelo menos uma ação de `previstas`: com 3
 * previstas ou menos, faltar uma já dá vermelho ("peso do Indicador 3 com poucas atividades", d3 p21).
 */
export function amareloPossivel(previstas: number): boolean {
  const faltam = Math.floor(previstas / 10) + 1;
  return previstas > 0 && (previstas - faltam) / previstas >= 0.7;
}

/** As ações do plano de um coordenador num município e ano, pelo número da ação. */
interface PlanoDoAno {
  municipio: number;
  coordenador: number;
  acoes: Map<number, AcaoPlano>;
}

/**
 * O plano de referência de cada coordenador em cada município, para 2025 e 2026 (`planoDeReferencia`), com as
 * datas-âncora sorteadas: o início do trabalho em sala de fevereiro a abril (janeiro é férias), o alinhamento duas
 * semanas antes, o coordenador informado três semanas antes dele e o 2º semestre na 1ª semana de agosto. Na versão real,
 * a gestora de referência cria as datas e o plano nasce da ficha E (motor2).
 */
function planejarCoordenadores(municipios: readonly MunicipioSemaforo[], rng: () => number, cicloDeEntrada: ReadonlyMap<number, Ciclo>) {
  const datas_ancora: DataAncora[] = [];
  const acoes_plano: AcaoPlano[] = [];
  const planos: PlanoDoAno[] = [];
  const doIndicador3 = new Map<string, AcaoPlano[]>();
  const dia = (n: number): string => String(n).padStart(2, '0');
  for (const m of municipios) {
    for (const coordenador of new Set(m.projetos.flatMap((p) => (p.coordenador === null ? [] : [p.coordenador])))) {
      const entradas = m.projetos.filter((p) => p.coordenador === coordenador).map((p) => cicloDeEntrada.get(p.id) ?? '');
      const desde = entradas.includes('') ? INICIO_DOS_DADOS : periodoDoCiclo(entradas.sort()[0]!).inicio;
      for (const ano of ANOS_DO_PLANO) {
        const inicio_em_sala = emDiaUtil(`${ano}-${dia(2 + Math.floor(rng() * 3))}-${dia(2 + Math.floor(rng() * 19))}`);
        const reuniao_alinhamento = emDiaUtil(somarDias(inicio_em_sala, -14));
        const ancoras: AncorasDoAno = {
          coordenador_informado: emDiaUtil(somarDias(reuniao_alinhamento, -21)),
          reuniao_alinhamento,
          inicio_em_sala,
          inicio_semestre: emDiaUtil(`${ano}-08-${dia(3 + Math.floor(rng() * 5))}`),
        };
        for (const tipo of ['coordenador_informado', 'reuniao_alinhamento', 'inicio_em_sala', 'inicio_semestre'] as const) {
          datas_ancora.push({ id: datas_ancora.length + 1, municipio: m.id, coordenador, tipo, data: ancoras[tipo] });
        }
        const doAno: PlanoDoAno = { municipio: m.id, coordenador, acoes: new Map() };
        for (const { acao, data } of planoDeReferencia(ancoras)) {
          if (data < desde) continue;
          const { familia, modalidade, carga_horaria } = ACOES_DO_PLANO[acao]!;
          const a: AcaoPlano = {
            id: acoes_plano.length + 1,
            municipio: m.id,
            coordenador,
            acao,
            familia,
            data_planejada: data,
            prazo: data,
            situacao: 'no_prazo',
            ...(modalidade && { modalidade, carga_horaria }),
          };
          acoes_plano.push(a);
          doAno.acoes.set(acao, a);
          if (FORMACOES_NO_I3.has(acao) || VISITAS_NO_I3.has(acao)) {
            const chave = `${m.id}|${cicloDaData(data)}`;
            doIndicador3.set(chave, [...(doIndicador3.get(chave) ?? []), a]);
          }
        }
        planos.push(doAno);
      }
    }
  }
  return {
    datas_ancora,
    acoes_plano,
    planos,
    /** As formações e visitas do Indicador 3 planejadas no ciclo, no município (todos os coordenadores). */
    previstasNoCiclo: (municipio: number, ciclo: Ciclo): AcaoPlano[] => doIndicador3.get(`${municipio}|${ciclo}`) ?? [],
  };
}

/** As etapas 2 e 3 dos cartões C e D, pela ação de que dependem (o feedback de cada formação: `FORMACAO_DO_FEEDBACK`). */
export const ETAPAS_DO_CARTAO: Readonly<Record<number, readonly [number, number]>> = { 12: [13, 14], 19: [20, 21], 9: [10, 11], 24: [25, 26] };

/**
 * Aplica `HISTORIA_DO_COORDENADOR` depois de `registrarCoordenadores`, sem mexer no sorteio: os registros saem como
 * antes, e só os da história caem. Muda as datas do plano 2026 da coordenadora, os cartões e a situação das ações tocadas.
 */
function aplicarHistoriaDoCoordenador(
  acoes_plano: readonly AcaoPlano[],
  registros: readonly RegistroAtividade[],
  cartoes: CartaoEtapas[],
  coordenador: number,
  municipioDe: (h: { nome: string; uf: string }) => number,
  hoje: string,
): RegistroAtividade[] {
  const h = HISTORIA_DO_COORDENADOR;
  const acao = (municipio: number, n: number): AcaoPlano =>
    acoes_plano.find((a) => a.coordenador === coordenador && a.municipio === municipio && a.acao === n && a.data_planejada.startsWith('2026'))!;
  const tocadas: [AcaoPlano, boolean][] = [];
  const replanejar = (a: AcaoPlano, data: string, feita: boolean): void => {
    a.data_planejada = data;
    a.prazo = data;
    tocadas.push([a, feita]);
  };
  const tirar = new Set<number>();
  const atrasada = acao(municipioDe(h.formacao_atrasada), 31);
  tirar.add(atrasada.id);
  tocadas.push([atrasada, false]);
  const prevista = municipioDe(h.formacao_prevista);
  for (const [n, data] of [[31, h.formacao_prevista.data], [32, somarDiasUteisComFeriados(h.formacao_prevista.data, 5)]] as const) {
    const a = acao(prevista, n);
    tirar.add(a.id);
    replanejar(a, data, false);
  }
  // O cartão: a etapa 1 no dia da história (ou por fazer) e as seguintes nos prazos do plano (d3 p15), por fazer.
  const replanejarCartao = ({ nome, uf, data }: { nome: string; uf: string; data: string }, mae: 19 | 24, feita: boolean): void => {
    const municipio = municipioDe({ nome, uf });
    const [segunda, terceira] = ETAPAS_DO_CARTAO[mae]!;
    const a = acao(municipio, mae);
    const dataDaSegunda = somarDiasUteisComFeriados(data, mae === 19 ? 15 : 20);
    replanejar(a, data, feita);
    replanejar(acao(municipio, segunda), dataDaSegunda, false);
    replanejar(acao(municipio, terceira), somarDiasUteisComFeriados(dataDaSegunda, 5), false);
    const k = cartoes.find((x) => x.acao_plano === a.id)!;
    k.etapas = [{ ...k.etapas[0], data: feita ? data : null }, { ...k.etapas[1], data: null, arquivo: null }, { ...k.etapas[2], data: null, arquivo: null }];
  };
  replanejarCartao(h.visita_atrasada, 19, false);
  replanejarCartao(h.cartao_c, 19, true);
  replanejarCartao(h.cartao_d, 24, true);
  // A situação pelo motor das ações (`situacaoDaAcao`), como em `registrarCoordenadores`.
  for (const [a, feita] of tocadas) a.situacao = situacaoDaAcao(a.reprogramada_para ?? a.prazo, feita ? a.data_planejada : null, hoje);
  const semEvidencia = acao(municipioDe(h.sem_evidencia), 31);
  // B9: sem a evidência, a ação não aparece como concluída (o I3 a conta pelo registro).
  semEvidencia.situacao = situacaoDaAcao(semEvidencia.reprogramada_para ?? semEvidencia.prazo, null, hoje);
  return registros.filter((r) => !tirar.has(r.acao_plano)).map((r) => (r.acao_plano === semEvidencia.id ? { ...r, evidencia: null } : r));
}

/**
 * i4 p09 e d3 p20: o coordenador com mais municípios (o da demonstração, `coordenadorDaDemonstracao`) deixa sem fazer o
 * feedback que venceu no último dia útil antes de hoje, e o sino mostra a ação atrasada (também à gestora pedagógica). O
 * feedback não entra no Indicador 3: a cor não muda. Sem sorteio, para não mudar o resto dos dados da semente.
 */
function feedbackAtrasadoDaHistoria(planos: readonly PlanoDoAno[], hoje: string): number | undefined {
  const municipios = new Map<number, Set<number>>();
  for (const p of planos) municipios.set(p.coordenador, (municipios.get(p.coordenador) ?? new Set<number>()).add(p.municipio));
  const coordenador = [...municipios].sort(([a, x], [b, y]) => y.size - x.size || a - b)[0]?.[0];
  const vespera = diaUtilAnterior(hoje);
  return planos
    .filter((p) => p.coordenador === coordenador)
    .flatMap((p) => [...p.acoes.values()])
    .find((a) => a.familia === 'B' && a.prazo === vespera)?.id;
}

/**
 * Os registros do dia, os cartões e a situação de cada ação, até a véspera de `hoje`. Cada ação é feita na data
 * planejada; no ciclo com o cronograma amarelo, as últimas formações ou visitas previstas não acontecem (as que bastam
 * para o amarelo). Na história, uma delas é reprogramada para o ciclo seguinte e feita lá (`reprogramar`, D24). A ficha
 * A vem pré-preenchida pelo evento do Aprender Sistema, e a visita, pelo pedido de viagem (D22).
 */
function registrarCoordenadores(
  doCoordenador: ReturnType<typeof planejarCoordenadores>,
  planosDosCiclos: ReadonlyMap<string, Plano>,
  reprogramar: { municipio: number; ciclo: Ciclo; para: string } | null,
  hoje: string,
  rng: () => number,
) {
  const naoFeitas = new Set<number>();
  for (const [chave, plano] of planosDosCiclos) {
    if (plano.cronograma !== 'amarelo') continue;
    const [municipio, ciclo] = chave.split('|') as [string, Ciclo];
    const previstas = [...doCoordenador.previstasNoCiclo(Number(municipio), ciclo)].sort((a, b) => a.data_planejada.localeCompare(b.data_planejada));
    if (!amareloPossivel(previstas.length)) continue;
    const faltam = previstas.slice(previstas.length - (Math.floor(previstas.length / 10) + 1));
    for (const a of faltam) naoFeitas.add(a.id);
    if (reprogramar && reprogramar.municipio === Number(municipio) && reprogramar.ciclo === ciclo) faltam[0]!.reprogramada_para = reprogramar.para;
  }

  const feedbackAtrasado = feedbackAtrasadoDaHistoria(doCoordenador.planos, hoje);
  const registros: RegistroAtividade[] = [];
  const cartoes: CartaoEtapas[] = [];
  const feita = new Map<number, string>();
  /** O dia em que a ação foi feita, ou `null`: a data planejada (ou a nova, se reprogramada), antes de hoje. */
  const dataFeita = (a: AcaoPlano): string | null => {
    const data = naoFeitas.has(a.id) ? (a.reprogramada_para ?? null) : a.data_planejada;
    return data !== null && data < hoje ? data : null;
  };
  for (const { municipio, coordenador, acoes } of doCoordenador.planos) {
    for (const a of acoes.values()) {
      const base = { acao_plano: a.id, municipio, coordenador, acao: a.acao };
      if (a.familia === 'A' || a.familia === 'E') {
        const data = dataFeita(a);
        if (data === null) continue;
        feita.set(a.id, data);
        const inscritos = a.familia === 'A' ? 20 + Math.floor(rng() * 15) : null;
        registros.push({
          id: registros.length + 1,
          ...base,
          familia: a.familia,
          data,
          modalidade: a.modalidade ?? 'remota',
          conduzido_por: a.familia === 'A' && rng() < 0.8 ? 'formador' : 'coordenador',
          inscritos,
          presentes: inscritos === null ? null : inscritos - Math.floor(rng() * 6),
          evidencia: a.familia === 'E' ? (a.acao === 3 ? 'registro do contato' : 'ata da reunião') : a.modalidade === 'remota' ? 'print da sala' : 'foto da lista',
          houve_ocorrencia: false,
          ...(a.familia === 'A' && { pre_preenchida_por: 'evento_do_sistema' as const }),
        });
      } else if (a.familia === 'B') {
        const formacao = acoes.get(FORMACAO_DO_FEEDBACK[a.acao]!);
        const depoisDe = formacao ? feita.get(formacao.id) : undefined;
        if (depoisDe === undefined || a.data_planejada >= hoje || a.id === feedbackAtrasado) continue;
        const data = a.data_planejada > depoisDe ? a.data_planejada : depoisDe;
        feita.set(a.id, data);
        registros.push({ id: registros.length + 1, ...base, familia: 'B', data, modalidade: null, conduzido_por: 'coordenador', inscritos: null, presentes: null, evidencia: 'feedback em 3 frases', houve_ocorrencia: false });
      }
    }
    // Os cartões em 3 etapas: a etapa seguinte só depois da anterior.
    for (const [mae, [segunda, terceira]] of Object.entries(ETAPAS_DO_CARTAO)) {
      const a = acoes.get(Number(mae));
      if (!a) continue;
      const etapa1 = dataFeita(a);
      const depois = (acao: number, antes: string | null): string | null => {
        const planejada = acoes.get(acao)?.data_planejada;
        return antes === null || planejada === undefined || planejada >= hoje ? null : planejada > antes ? planejada : antes;
      };
      const etapa2 = depois(segunda, etapa1);
      const etapa3 = depois(terceira, etapa2);
      for (const [acao, data] of [[a.acao, etapa1], [segunda, etapa2], [terceira, etapa3]] as const) {
        const desta = acoes.get(acao);
        if (desta && data !== null) feita.set(desta.id, data);
      }
      const c = a.familia === 'C';
      cartoes.push({
        id: cartoes.length + 1,
        acao_plano: a.id,
        municipio,
        coordenador,
        familia: c ? 'C' : 'D',
        etapas: [
          { etapa: 1, acao: a.acao, responsavel: c ? 'coordenador' : 'municipio', data: etapa1, arquivo: null },
          { etapa: 2, acao: segunda, responsavel: c ? 'formador' : 'professor_rede', data: etapa2, arquivo: etapa2 && (c ? 'compilação da visita' : 'planilha de notas') },
          { etapa: 3, acao: terceira, responsavel: 'coordenador', data: etapa3, arquivo: etapa3 && 'relatório ao município' },
        ],
        ...(c && { pre_preenchida_por: 'pedido_de_viagem' as const }),
      });
    }
  }
  // i4 p09 ("1 evidência faltando", a pendência da 7.1): a formação mais recente fica sem a evidência. Sem sorteio.
  const maisRecente = registros.filter((r) => r.familia === 'A').reduce<RegistroAtividade | undefined>((a, r) => (!a || r.data >= a.data ? r : a), undefined);
  if (maisRecente) maisRecente.evidencia = null;
  // A situação na data de referência (d3 p15): a rotina diária do motor das ações (`situacaoDaAcao`). B9: sem a
  // evidência, a ação não aparece como concluída; o I3 continua contando pelo registro (`coordenador.ts`).
  const semEvidencia = new Set(registros.filter((r) => r.evidencia === null).map((r) => r.acao_plano));
  for (const a of doCoordenador.acoes_plano) {
    a.situacao = situacaoDaAcao(a.reprogramada_para ?? a.prazo, semEvidencia.has(a.id) ? null : (feita.get(a.id) ?? null), hoje);
  }
  return { registros, cartoes };
}

/**
 * Provisório até as Telas 7.0 a 7.3 (frente L): os relatórios mensais que a Tela 6 ainda lê (a tela antiga do coordenador
 * saiu no PR l1-coordenador; sai com o motor1), montados dos registros do coordenador, sem sorteio. Um por coordenador, município e
 * mês de ciclo (`PeriodoCiclo.meses`), do mês da 1ª ação dele no município até o mês antes de `hoje`: as formações e as
 * visitas do Indicador 3 planejadas no mês e as já feitas. `do_sistema` traz os mesmos números nos meses do ciclo atual
 * (decisões 81 e 82). Nenhuma cor lê daqui: o I3 conta os registros (`cronogramaDoMunicipio`).
 */
function relatoriosMensaisProvisorios(
  c: Pick<DadosSemaforo, 'acoes_plano' | 'registros' | 'cartoes'>,
  ciclos: readonly Ciclo[],
  cicloAtual: Ciclo,
  hoje: string,
): { relatorios: RelatorioMensal[]; do_sistema: NumerosDoMes[] } {
  const zero = (): NumerosCronograma => ({ formacoes_previstas: 0, formacoes_realizadas: 0, visitas_previstas: 0, visitas_realizadas: 0 });
  const pares = new Map<string, { municipio: number; coordenador: number; desde: string; meses: Map<string, NumerosCronograma> }>();
  for (const a of c.acoes_plano) {
    const chavePar = `${a.coordenador}|${a.municipio}`;
    let par = pares.get(chavePar);
    if (!par) pares.set(chavePar, (par = { municipio: a.municipio, coordenador: a.coordenador, desde: a.data_planejada.slice(0, 7), meses: new Map() }));
    if (a.data_planejada.slice(0, 7) < par.desde) par.desde = a.data_planejada.slice(0, 7);
    const formacao = FORMACOES_NO_I3.has(a.acao);
    if (!formacao && !VISITAS_NO_I3.has(a.acao)) continue;
    const mes = a.data_planejada.slice(0, 7);
    let n = par.meses.get(mes);
    if (!n) par.meses.set(mes, (n = zero()));
    const feita = feitaEm(c, a) !== null;
    if (formacao) {
      n.formacoes_previstas++;
      if (feita) n.formacoes_realizadas++;
    } else {
      n.visitas_previstas++;
      if (feita) n.visitas_realizadas++;
    }
  }
  const mesesDeCiclo = [...new Set(ciclos.flatMap((ciclo) => periodoDoCiclo(ciclo).meses))].sort();
  const doAtual = periodoDoCiclo(cicloAtual).meses;
  const relatorios: RelatorioMensal[] = [];
  const do_sistema: NumerosDoMes[] = [];
  for (const par of pares.values()) {
    for (const mes of mesesDeCiclo) {
      if (mes < par.desde) continue;
      const numeros = { municipio: par.municipio, coordenador: par.coordenador, mes, ...(par.meses.get(mes) ?? zero()) };
      if (mes < hoje.slice(0, 7)) relatorios.push({ ...numeros, id: relatorios.length + 1 });
      if (doAtual.includes(mes)) do_sistema.push(numeros);
    }
  }
  return { relatorios, do_sistema };
}

/**
 * Os relatórios do ciclo dos ciclos fechados, de cada coordenador em cada município com ação no ciclo, enviados até o
 * prazo, com a justificativa de cada não realizado (e a nova data do reprogramado, D24).
 */
function relatoriosDosCiclos(
  coletas: Pick<DadosSemaforo, 'acoes_plano' | 'registros' | 'cartoes' | 'ocorrencias'>,
  planos: readonly PlanoDoAno[],
  ciclos: readonly Ciclo[],
  rng: () => number,
): RelatorioCiclo[] {
  const relatorios: RelatorioCiclo[] = [];
  const pares = new Map<string, { municipio: number; coordenador: number; ciclos: Set<Ciclo> }>();
  for (const p of planos) {
    const chave = `${p.municipio}|${p.coordenador}`;
    const par = pares.get(chave) ?? { municipio: p.municipio, coordenador: p.coordenador, ciclos: new Set<Ciclo>() };
    for (const a of p.acoes.values()) par.ciclos.add(cicloDaData(a.data_planejada));
    pares.set(chave, par);
  }
  // Os registros, os cartões e as ocorrências separados uma vez por coordenador, município e ciclo (pela data).
  const juntar = <T,>(mapa: Map<string, T[]>, chave: string, x: T): void => {
    const lista = mapa.get(chave);
    if (lista) lista.push(x);
    else mapa.set(chave, [x]);
  };
  const registros = new Map<string, RegistroAtividade[]>();
  const cartoes = new Map<string, CartaoEtapas[]>();
  const ocorrencias = new Map<string, Ocorrencia[]>();
  for (const r of coletas.registros) juntar(registros, `${r.coordenador}|${r.municipio}|${cicloDaData(r.data)}`, r);
  for (const k of coletas.cartoes) if (k.etapas[0].data !== null) juntar(cartoes, `${k.coordenador}|${k.municipio}|${cicloDaData(k.etapas[0].data)}`, k);
  for (const o of coletas.ocorrencias) juntar(ocorrencias, `${o.municipio}|${cicloDaData(o.data)}`, o);
  for (const ciclo of ciclos) {
    const { fim } = periodoDoCiclo(ciclo);
    for (const { municipio, coordenador, ciclos: comAcao } of pares.values()) {
      if (!comAcao.has(ciclo)) continue;
      const chave = `${coordenador}|${municipio}|${ciclo}`;
      const r = montarRelatorioCiclo(coletas, coordenador, municipio, ciclo, relatorios.length + 1, {
        registros: registros.get(chave) ?? [],
        cartoes: cartoes.get(chave) ?? [],
        ocorrencias: ocorrencias.get(`${municipio}|${ciclo}`) ?? [],
      });
      const { faltam } = contarCronograma(coletas, municipio, ciclo, fim, coordenador);
      r.justificativas = faltam.map((a) => ({
        acao_plano: a.id,
        texto: a.reprogramada_para ? 'O município pediu outra data por causa da agenda da rede.' : 'A Secretaria suspendeu a atividade na semana.',
        nova_data: a.reprogramada_para ?? null,
      }));
      r.situacao = 'enviado';
      r.enviado_em = somarDiasUteisComFeriados(fim, 1 + Math.floor(rng() * 4));
      relatorios.push(r);
    }
  }
  return relatorios;
}

export function gerarDadosSemaforo(semente: number = SEMENTE_SEMAFORO): DadosSemaforo {
  const rng = criarPrng(semente);
  const inteiro = (min: number, max: number) => min + Math.floor(rng() * (max - min + 1));
  const sortear = <T>(lista: readonly T[]): T => lista[Math.floor(rng() * lista.length)] as T;
  const dia = (mes: string, d: number) => `${mes}-${String(d).padStart(2, '0')}`;

  const ica = gerarDadosSimulados(semente);
  const comCarteira = ica.base.coordenadores.filter((c) => ica.base.atendimentos.some((a) => a.coordenador === c.id));
  const idsGestoras = new Set(ica.base.municipios.map((m) => m.gestora_referencia));
  const pessoas = ica.pessoas.filter((p) => idsGestoras.has(p.id));
  const nomeDaColecao = (id: number) => ica.colecoes.find((c) => c.id === id)?.nome ?? 'Projeto';

  // Rodada 3: o projeto que entrou no ICA depois (Itaquiraí-MS, novo no semestre 2026.2) começa no ciclo do 1º dia do
  // semestre em que entrou (`desde`; 01/07/2026 cai no Ciclo 2). Só fica guardado o de quem entrou depois do primeiro
  // ciclo dos dados.
  const cicloDeEntrada = new Map<number, Ciclo>();
  for (const a of ica.base.atendimentos) {
    const semestre = ica.historico.find((h) => h.base.atendimentos.some((x) => x.id === a.id))?.semestre;
    const ciclo = semestre ? cicloDaData(`${semestre.slice(0, 4)}-${semestre.endsWith('.1') ? '01' : '07'}-01`) : '';
    if (ciclo > CICLOS_FECHADOS[0]!) cicloDeEntrada.set(a.id, ciclo);
  }

  // Cadastro único (seção 9 do PDF): o município que está no ICA leva o id, os projetos (um por atendimento) e a
  // gestora de referência de lá. Fora do ICA, id acima de 1000 (não colide), um projeto simulado com o
  // coordenador da carteira do estado (o relatório vem em ordem de UF) e gestora sorteada.
  const reais = DESLOCAMENTO_MUNICIPIOS.filter((m) => !m.acoes_suspensas);
  const municipios: MunicipioSemaforo[] = reais.map((m, i) => {
    const noIca = ica.base.municipios.find((x) => x.nome === m.nome && x.uf === m.uf);
    const contratos = noIca ? ica.base.atendimentos.filter((a) => a.municipio === noIca.id) : [];
    const porEstado = comCarteira[Math.floor((i * comCarteira.length) / reais.length)]!.id;
    const sorteada = sortear(pessoas).id;
    const base =
      contratos.length > 0
        ? contratos.map((a) => {
            const desde = cicloDeEntrada.get(a.id);
            return { id: a.id, nome: nomeDaColecao(a.projeto_geral), coordenador: a.coordenador, ...(desde !== undefined && { desde }) };
          })
        : [{ id: 10001 + i, nome: sortear(ica.colecoes).nome, coordenador: porEstado }];
    // Decisão 51: cada projeto pode ter o seu articulador; às vezes é o mesmo para todos.
    const mesmoArticulador = base.length > 1 && rng() < 0.5;
    const projetos = base.map((p, k) => ({ ...p, articulador: `Articulador(a) ${LETRAS[mesmoArticulador ? 0 : k]}` }));
    return {
      id: noIca?.id ?? 1001 + i,
      nome: m.nome,
      uf: m.uf,
      coordenador: projetos.find((p) => p.coordenador !== null)?.coordenador ?? null,
      gestora_referencia: noIca?.gestora_referencia ?? sorteada,
      projetos,
    };
  });
  const coordenadores = comCarteira.filter((c) => municipios.some((m) => m.projetos.some((p) => p.coordenador === c.id)));

  // O plano de cada coordenador no município (`acoes_plano`), antes das coletas: o cronograma em amarelo só é sorteado
  // onde o número de formações e visitas previstas no ciclo permite um amarelo (ver `amareloPossivel`).
  const doCoordenador = planejarCoordenadores(municipios, criarPrng(semente + 1), cicloDeEntrada);
  const planosDosCiclos = new Map<string, Plano>();

  const envios: EnvioPesquisa[] = [];
  /** O prazo da pesquisa de cada município e ciclo, pelo envio (B1b): a resposta é "no prazo" até ele. */
  const prazoDoEnvio = new Map<string, string>();
  /** A gestora de referência registra o envio do link a cada articulador do município (d3 p5). */
  const enviar = (m: MunicipioSemaforo, ciclo: Ciclo, enviado_em: string) => {
    for (const articulador of new Set(m.projetos.map((p) => p.articulador))) {
      envios.push({ municipio: m.id, ciclo, articulador, enviado_em, registrado_por: m.gestora_referencia });
    }
    prazoDoEnvio.set(`${m.id}|${ciclo}`, prazoDaPesquisa(enviado_em));
  };
  const respostas: RespostaPesquisa[] = [];
  const ocorrencias: Ocorrencia[] = [];
  const reunioes: ReuniaoEscuta[] = [];
  // Rodada 4: contador próprio. Com `reunioes.length + 1`, a reunião tirada abaixo fazia o id se repetir.
  let ultimaReuniao = 0;
  const idDaReuniao = () => ++ultimaReuniao;
  /** As reuniões que a história pede (Horizonte e Jequié): ficam quando outra cai perto delas. */
  const daHistoria = new Set<ReuniaoEscuta>();
  const decisoes: DecisaoComite[] = [];
  let tarefas: TarefaResposta[] = [];

  /**
   * Uma resposta por articulador do município no ciclo (B1, decisão S10), cada uma num dia sorteado por `quando`. O
   * sorteio continua um por projeto, como antes, para não mudar o resto dos dados da semente: o articulador de dois
   * projetos fica com a resposta do primeiro. `r` é o sorteio usado (B1b: as respostas novas do ciclo atual vêm de outro,
   * para não mudar o resto dos dados da semente). O envio do município no ciclo vem antes (`enviar`).
   */
  const responder = (m: MunicipioSemaforo, ciclo: Ciclo, quando: () => string, plano: Plano, r: () => number = rng) => {
    const inteiro = (min: number, max: number) => min + Math.floor(r() * (max - min + 1));
    const sortear = <T,>(lista: readonly T[]): T => lista[Math.floor(r() * lista.length)] as T;
    const prazo = prazoDoEnvio.get(`${m.id}|${ciclo}`)!;
    const media = plano.media_pesquisa ?? 'verde';
    const nps = plano.nps ?? 'verde';
    const responderam = new Set<string>();
    for (const p of m.projetos) {
      const data = quando();
      // B1: escala de 1 a 4 (faixas 3,25 e 2,5). Verde de 3,33 a 4; amarelo de 2,5 a 3; vermelho de 1,5 a 2. Os
      // sorteios são os de antes (mesma quantidade, na mesma ordem), para não mudar o resto dos dados da semente.
      const itens = Array.from({ length: 6 }, (_, i) =>
        media === 'verde' ? (r() < 0.55 || i < 2 ? 4 : 3) : media === 'amarelo' ? (i < 3 || r() < 0.5 ? 3 : 2) : i < 3 || r() < 0.5 ? 2 : 1,
      );
      const nota = nps === 'verde' ? inteiro(9, 10) : nps === 'amarelo' ? inteiro(7, 8) : inteiro(5, 6);
      const comentario = sortear(COMENTARIOS[media === 'verde' ? nps : media]);
      if (responderam.has(p.articulador)) continue;
      responderam.add(p.articulador);
      respostas.push({
        id: respostas.length + 1,
        municipio: m.id,
        ciclo,
        respondida_em: data,
        no_prazo: data <= prazo,
        // Pela ordem da resposta, sem sorteio novo: o resto dos dados da semente não muda.
        funcao_respondente: FUNCOES_RESPONDENTE[respostas.length % FUNCOES_RESPONDENTE.length] ?? FUNCOES_RESPONDENTE[0],
        articulador: p.articulador,
        identificacao: null,
        itens,
        nps: nota,
        comentario,
      });
    }
  };

  // As ocorrências simuladas são do fluxo único: quem registrou foi o Relacionamento ("Minhas ocorrências" dele, X-03).
  // Quem trouxe e a descrição saem da posição na lista, sem sorteio, para não mudar o resto dos dados da semente.
  const registrarOcorrencia = (o: Omit<Ocorrencia, 'id'>) =>
    ocorrencias.push({
      trazida_por: ocorrencias.length % 2 === 0 ? 'relacionamento' : 'distribuidor',
      descricao: DESCRICOES_LEVES[ocorrencias.length % DESCRICOES_LEVES.length]!,
      registrada_por: 'relacionamento',
      ...o,
      id: ocorrencias.length + 1,
    });

  // B1b: a pesquisa do ciclo atual. A maioria mandou o link no início do ciclo (20/10) e respondeu no prazo. Atrasados,
  // com a pesquisa aberta em 07/12: os municípios das histórias sem resposta sorteada (Jequié, Horizonte…), em 01/12, que
  // seguem como as histórias contam ("sem dado" na média e no NPS, I5 pendente), e os dois primeiros sem resposta
  // sorteada na carteira de outra gestora (a primeira que não é a da Tela 3, para o painel da Tela 3 não mudar). O
  // terceiro dessa carteira não mandou: o I5 dele fica sem dado, e a tarefa "Enviar a pesquisa do ciclo" está vencida. As
  // respostas que o sorteio de antes não tinha vêm de outro sorteio (`rngDaPesquisa`).
  const gestoraDaTela3 = municipios.find((m) => chave(m) === chave(H.vermelho_prazo_hoje))!.gestora_referencia;
  const gestoraDosAtrasos = pessoas.find((p) => p.id !== gestoraDaTela3 && municipios.some((m) => m.gestora_referencia === p.id))!.id;
  const ENVIO_DAS_HISTORIAS = '2026-12-01';
  const ENVIOS_ATRASADOS: readonly (string | null)[] = ['2026-11-30', '2026-12-03', null];
  let atrasados = 0;
  const rngDaPesquisa = criarPrng(semente + 3);
  const naHistoria = (m: MunicipioSemaforo): boolean => Object.values(H).some((h) => chave(h) === chave(m));

  // 1. As coletas de cada município, ciclo a ciclo.
  for (const m of municipios) {
    const historia = PLANOS_DA_HISTORIA[`${m.nome}-${m.uf}`];
    const chanceDeAlerta = rng() < 0.7 ? 0.05 : 0.3;
    let semRespostaAntes = false;

    for (const ciclo of CICLOS_FECHADOS) {
      const { inicio } = periodoDoCiclo(ciclo);
      // B1b: nos ciclos fechados, o envio registrado fica no dia 43, o dia fixo que a demonstração usava. No início do
      // ciclo, as respostas de 2026.2 viriam antes do Comitê de 2026.1 (05/06), o vermelho na hora de Sobral e de Mucambo
      // iria para 06/06 e a visita técnica deles venceria hoje: a história da demonstração mudaria. Só o ciclo atual
      // segue o d3 p14 (início do ciclo).
      const envio_previsto = emDiaUtil(somarDias(inicio, 42));
      enviar(m, ciclo, envio_previsto);
      let plano: Plano = historia?.[ciclo] ?? {};
      // Nada sorteado no penúltimo ciclo: um amarelo ali viraria outro "em recuperação" no último publicado,
      // e a história tem um só.
      if (!historia && ciclo !== CICLOS_FECHADOS.at(-2) && rng() < chanceDeAlerta) {
        // Um só amarelo por ciclo; sem resposta duas vezes seguidas daria vermelho (fica para a história).
        const opcoes = ALERTAS_SORTEAVEIS.filter(
          (i) =>
            !(semRespostaAntes && i === 'resposta_pesquisa') &&
            !(i === 'cronograma' && !amareloPossivel(doCoordenador.previstasNoCiclo(m.id, ciclo).length)),
        );
        plano = { [sortear(opcoes)]: 'amarelo' };
      }
      semRespostaAntes = plano.resposta_pesquisa !== undefined;
      planosDosCiclos.set(`${m.id}|${ciclo}`, plano);

      // A resposta fica entre o envio do link e o prazo (10 dias corridos, d3 p11): de 0 a 10 dias depois do envio.
      if (!semRespostaAntes) responder(m, ciclo, () => somarDias(envio_previsto, Math.min(inteiro(3, 18), 13) - 3), plano);
      if (plano.ocorrencias) {
        // No meio do ciclo (dias 38 a 42): conta no I4 deste ciclo e, pela janela de 3 meses, já não no seguinte.
        const data = somarDias(inicio, 35 + inteiro(2, 6));
        const registrada_em = comHora(data, inteiro(8, 16), sortear([0, 15, 30, 45]));
        registrarOcorrencia({
          municipio: m.id,
          data,
          registrada_em,
          respondida_em: somarHoras(registrada_em, inteiro(2, 40)),
          origem: 'fluxo_unico',
          tipo: 'leve',
        });
      }
    }

    // Ciclo atual (2026.4, de 20/10/2026 a 02/01/2027): o envio de cada município (ver `ENVIOS_ATRASADOS`).
    const sem_resposta = `${m.nome}-${m.uf}` === chave(H.sem_resposta_dois_ciclos);
    const sorteado = !sem_resposta && rng() < 0.5;
    const { envio_previsto } = periodoDoCiclo(CICLO_ATUAL_SEMAFORO);
    let envio: string | null = envio_previsto;
    if (!sorteado && naHistoria(m)) envio = ENVIO_DAS_HISTORIAS;
    else if (!sorteado && m.gestora_referencia === gestoraDosAtrasos && atrasados < ENVIOS_ATRASADOS.length) {
      envio = ENVIOS_ATRASADOS[atrasados++]!;
    }
    if (envio !== null) enviar(m, CICLO_ATUAL_SEMAFORO, envio);
    // O sorteio de antes continua (a mesma quantidade, na mesma ordem); quem enviou no início e não tinha resposta
    // sorteada responde no prazo, pelo sorteio da pesquisa.
    if (sorteado) responder(m, CICLO_ATUAL_SEMAFORO, () => somarDias(envio_previsto, inteiro(1, 7) - 1), {});
    else if (envio === envio_previsto) {
      responder(m, CICLO_ATUAL_SEMAFORO, () => somarDias(envio_previsto, Math.floor(rngDaPesquisa() * 10)), {}, rngDaPesquisa);
    }
    const reclamacao = { [chave(H.vermelho_prazo_hoje)]: RECLAMACAO_DA_HISTORIA, [chave(H.vermelho_aguarda_comite)]: RECLAMACAO_SEM_COMITE }[
      `${m.nome}-${m.uf}`
    ];
    if (reclamacao) {
      registrarOcorrencia({
        municipio: m.id,
        data: reclamacao.registrada_em.slice(0, 10),
        ...reclamacao,
        origem: 'fluxo_unico',
        tipo: 'reclamacao',
      });
    }
    if (`${m.nome}-${m.uf}` === chave(H.alterada_pelo_comite)) {
      // Um novo pedido de material, já no ciclo atual: a sugerida volta a amarelo.
      registrarOcorrencia({
        municipio: m.id,
        data: '2026-11-12',
        registrada_em: '2026-11-12T10:30:00-03:00',
        // Respondido em 30 min: dentro de qualquer meta da Tela 11.
        respondida_em: '2026-11-12T11:00:00-03:00',
        origem: 'fluxo_unico',
        tipo: 'leve',
      });
    }

    // Reuniões semestrais de escuta (março e setembro), num dia útil, com a ata em até 4 dias úteis.
    for (const mes of ['2026-03', '2026-09']) {
      const data = emDiaUtil(dia(mes, inteiro(10, 26)));
      reunioes.push({
        id: idDaReuniao(),
        municipio: m.id,
        data,
        periodicidade: 'semestral',
        ata_em: somarDiasUteis(data, inteiro(1, 4)),
        cronograma_confirmado: rng() < 0.9,
        encaminhamentos: sortear(ENCAMINHAMENTOS.semestral),
      });
    }
  }

  // A ocorrência de Candeias, ainda sem resposta. Entra depois das outras para não mudar o id de nenhuma.
  registrarOcorrencia({
    municipio: municipios.find((m) => `${m.nome}-${m.uf}` === chave(H.ocorrencia_a_tratar))!.id,
    data: '2026-12-06',
    registrada_em: '2026-12-06T02:00:00-03:00',
    respondida_em: null,
    origem: 'fluxo_unico',
    tipo: 'leve',
  });

  // Rodada 3: o projeto que entrou no ICA depois (Itaquiraí-MS) não tem coleta nem cor antes do ciclo em que
  // começou. As coletas são sorteadas antes e tiradas aqui, para não mudar o resto dos dados da semente.
  // Ciclo vazio = desde sempre (o projeto que está fora do ICA ou que já estava no retrato mais antigo).
  const entradaDoProjeto = (projeto: number): Ciclo => cicloDeEntrada.get(projeto) ?? '';
  const entradaDoMunicipio = (municipio: number): Ciclo =>
    municipios.find((m) => m.id === municipio)!.projetos.map((p) => entradaDoProjeto(p.id)).sort()[0] ?? '';
  const inicioDe = (ciclo: Ciclo): string => (ciclo === '' ? '' : periodoDoCiclo(ciclo).inicio);
  const tirar = <T,>(lista: T[], antes: (x: T) => boolean) => lista.splice(0, lista.length, ...lista.filter((x) => !antes(x)));
  // B1: a pesquisa e o relatório são do município, que começa com o seu primeiro projeto.
  tirar(envios, (e) => e.ciclo < entradaDoMunicipio(e.municipio));
  tirar(respostas, (r) => r.ciclo < entradaDoMunicipio(r.municipio));
  tirar(reunioes, (r) => r.data < inicioDe(entradaDoMunicipio(r.municipio)));

  // V2 p8: a leve mais recente já foi encerrada (a resposta fica guardada: o tempo de resposta não muda). As outras
  // ficam respondidas, menos os dois contatos sem resposta, que entram no fim (os ids e o resto não mudam).
  const leveMaisRecente = ocorrencias
    .filter((o) => o.tipo === 'leve' && o.respondida_em !== null)
    .sort((a, b) => b.registrada_em.localeCompare(a.registrada_em))[0];
  if (leveMaisRecente) leveMaisRecente.status = 'encerrada';
  // A leve de Maringá é o pedido de material da justificativa do Comitê (ALTERACAO_DO_COMITE), não o texto do rodízio.
  const maringa = municipios.find((m) => `${m.nome}-${m.uf}` === ALTERACAO_DO_COMITE.municipio);
  const leveDeMaringa = ocorrencias.find((o) => o.municipio === maringa?.id && o.tipo === 'leve');
  if (leveDeMaringa) leveDeMaringa.descricao = 'Pedido de material complementar.';
  for (const { municipio, ...o } of CONTATOS_SEM_RESPOSTA) {
    const m = municipios.find((x) => `${x.nome}-${x.uf}` === municipio);
    if (m) registrarOcorrencia({ ...o, municipio: m.id, respondida_em: null, origem: 'fluxo_unico', tipo: 'leve' });
  }

  // O que o coordenador fez: os registros do dia, os cartões e o relatório de cada ciclo fechado. A história de Aracati
  // (cronograma amarelo em 2026.3) reprograma a formação que faltou (a 6ª, de 21/09) para 03/11 (D24; o i4 p11 desenha o caso com uma visita).
  const coordenadorDemo = coordenadorComMaisMunicipios(municipios);
  const rngDoCoordenador = criarPrng(semente + 2);
  const aracati = municipios.find((m) => `${m.nome}-${m.uf}` === chave(H.escuta_no_fim_do_ciclo))!.id;
  const registrados = registrarCoordenadores(
    doCoordenador,
    planosDosCiclos,
    { municipio: aracati, ciclo: '2026.3', para: '2026-11-03' },
    DATA_REFERENCIA_SEMAFORO,
    rngDoCoordenador,
  );
  const { cartoes } = registrados;
  // A história da coordenadora da porta (`HISTORIA_DO_COORDENADOR`), só na semente da demonstração, antes dos relatórios
  // e das cores: tudo o que vem depois lê os dados já com ela.
  const registros =
    semente !== SEMENTE_SEMAFORO
      ? registrados.registros
      : aplicarHistoriaDoCoordenador(
          doCoordenador.acoes_plano,
          registrados.registros,
          cartoes,
          coordenadores.find((c) => c.nome === HISTORIA_DO_COORDENADOR.coordenador)!.id,
          (h) => municipios.find((m) => m.nome === h.nome && m.uf === h.uf)!.id,
          DATA_REFERENCIA_SEMAFORO,
        );
  // Depois do sorteio dos registros, para não mudar nenhum deles (só o da atividade que fica para hoje sai).
  adiarParaHoje(doCoordenador.acoes_plano, registros, municipios, coordenadorDemo);
  const relatorios_ciclo = relatoriosDosCiclos(
    { acoes_plano: doCoordenador.acoes_plano, registros, cartoes, ocorrencias },
    doCoordenador.planos,
    CICLOS_FECHADOS,
    rngDoCoordenador,
  );

  const mensais = relatoriosMensaisProvisorios(
    { acoes_plano: doCoordenador.acoes_plano, registros, cartoes },
    [...CICLOS_FECHADOS, CICLO_ATUAL_SEMAFORO],
    CICLO_ATUAL_SEMAFORO,
    DATA_REFERENCIA_SEMAFORO,
  );

  // 2. A cor oficial de cada ciclo: o vermelho na hora, na data do dado, e o Comitê ordinário no fim do ciclo.
  const coletas: ColetasSemaforo = {
    ciclos: [...CICLOS_FECHADOS, CICLO_ATUAL_SEMAFORO],
    municipios,
    envios,
    respostas,
    ocorrencias,
    acoes_plano: doCoordenador.acoes_plano,
    registros,
    cartoes,
    relatorios_ciclo,
  };
  const ehDaHistoria = (m: MunicipioSemaforo, h: { nome: string; uf: string }) => `${m.nome}-${m.uf}` === chave(h);

  for (const m of municipios) {
    const historico: CicloPublicado[] = [];
    const doMunicipio: DecisaoComite[] = [];

    /**
     * O que venceu antes da data foi feito na véspera do prazo (ou no dia em que nasceu), menos a tarefa `menos`. O
     * acompanhamento quinzenal feito abre o seguinte enquanto o município está no vermelho (como `concluirTarefaNaLista`).
     */
    const concluirAte = (data: string, menos: ChaveTarefa | null = null) => {
      const emVermelho = doMunicipio.at(-1)?.cor_publicada === 'vermelho';
      // Uma passada: a seguinte da série entra no fim da lista e é vista nesta mesma passada.
      for (let i = 0; i < tarefas.length; i++) {
        const t = tarefas[i]!;
        if (t.municipio !== m.id || !tarefaAberta(t) || t.prazo_em.slice(0, 10) >= data || t.chave === menos) continue;
        const vespera = somarDias(t.prazo_em.slice(0, 10), -1);
        const em = vespera < t.criada_em ? t.criada_em : vespera;
        tarefas[i] = { ...t, concluida_em: em };
        if (t.chave === 'acompanhamento_quinzenal' && emVermelho) tarefas.push(proximaDaSerie(t, proximoId(tarefas), em));
      }
    };

    const publicar = (decisao: DecisaoComite) => {
      concluirAte(decisao.publicada_em);
      const anterior = doMunicipio.at(-1) ?? null;
      const confirmacao = anterior?.ciclo === decisao.ciclo && anterior.cor_publicada === decisao.cor_publicada;
      tarefas = tarefasDepoisDaPublicacao(tarefas, anterior, decisao);
      decisoes.push(decisao);
      doMunicipio.push(decisao);
      // Reunião de escuta trimestral 3 semanas depois da cor nova (a confirmação não marca outra).
      const data = emDiaUtil(somarDias(decisao.publicada_em, 21));
      if (decisao.cor_publicada !== 'verde' && !confirmacao && data <= DATA_REFERENCIA_SEMAFORO) {
        const ata = somarDiasUteis(data, inteiro(1, 4));
        reunioes.push({
          id: idDaReuniao(),
          municipio: m.id,
          data,
          periodicidade: 'trimestral',
          // A ata de Sobral (27/11) passou do prazo de 5 dias úteis sem registro: "ata atrasada".
          ata_em: (ehDaHistoria(m, H.em_recuperacao) && decisao.ciclo === '2026.3') || ata > DATA_REFERENCIA_SEMAFORO ? null : ata,
          cronograma_confirmado: true,
          encaminhamentos: sortear(ENCAMINHAMENTOS.trimestral),
        });
      }
    };

    /** O primeiro dia em que o ciclo ficou em vermelho na hora (até `ate`), depois da última publicação. */
    const dataDoVermelhoNaHora = (ciclo: Ciclo, ate: string): string | null => {
      const aberto = { cicloFechado: false };
      if (!classificar(valoresDoCiclo(coletas, m.id, ciclo, ate), historico, aberto).vermelho_imediato) return null;
      const { inicio } = periodoDoCiclo(ciclo);
      const prazoDaPesquisaDele = prazoDaPesquisaNoMunicipio(coletas, m.id, ciclo);
      const ultima = doMunicipio.at(-1)?.publicada_em;
      const desde = ultima !== undefined && ultima >= inicio ? somarDias(ultima, 1) : inicio;
      const candidatas = [
        desde,
        ...(prazoDaPesquisaDele === null ? [] : [somarDias(prazoDaPesquisaDele, 1)]),
        ...respostas.filter((r) => r.municipio === m.id && r.ciclo === ciclo).map((r) => r.respondida_em),
        ...ocorrencias.filter((o) => o.municipio === m.id).map((o) => o.data),
      ];
      const datas = [...new Set(candidatas)].filter((d) => d >= desde && d <= ate).sort();
      return datas.find((d) => classificar(valoresDoCiclo(coletas, m.id, ciclo, d), historico, aberto).vermelho_imediato) ?? null;
    };

    const vermelhoNaHora = (ciclo: Ciclo, ate: string) => {
      if (doMunicipio.at(-1)?.cor_publicada === 'vermelho') return;
      const data = dataDoVermelhoNaHora(ciclo, ate);
      if (data === null) return;
      publicar({
        municipio: m.id,
        ciclo,
        cor_sugerida: 'vermelho',
        cor_publicada: 'vermelho',
        justificativa: null,
        publicada_em: data,
        origem: 'vermelho_automatico',
      });
    };

    for (const ciclo of CICLOS_FECHADOS) {
      if (ciclo < entradaDoMunicipio(m.id)) continue;
      vermelhoNaHora(ciclo, periodoDoCiclo(ciclo).fim);
      // O Comitê ordinário decide depois do prazo do relatório do ciclo, com o Indicador 3 fechado.
      const resultado = classificar(valoresDoCiclo(coletas, m.id, ciclo, referenciaDoCiclo(ciclo, DATA_REFERENCIA_SEMAFORO)), historico);
      const alterada = ALTERACAO_DO_COMITE.municipio === `${m.nome}-${m.uf}` && ALTERACAO_DO_COMITE.ciclo === ciclo;
      publicar({
        municipio: m.id,
        ciclo,
        cor_sugerida: resultado.cor,
        cor_publicada: alterada ? ALTERACAO_DO_COMITE.cor : resultado.cor,
        justificativa: alterada ? ALTERACAO_DO_COMITE.justificativa : null,
        publicada_em: PUBLICACAO[ciclo]!,
        origem: 'comite_ordinario',
      });
      const publicada = doMunicipio.at(-1)!.cor_publicada;
      historico.push({ ciclo, limpo: cicloSemAlerta(resultado, publicada), cor_publicada: publicada });
    }

    vermelhoNaHora(CICLO_ATUAL_SEMAFORO, DATA_REFERENCIA_SEMAFORO);
    if (ehDaHistoria(m, H.vermelho_prazo_hoje)) {
      // A SPE convocou o Comitê extraordinário, que confirmou o vermelho na hora: as tarefas seguem.
      const valores = valoresDoCiclo(coletas, m.id, CICLO_ATUAL_SEMAFORO, EXTRAORDINARIA);
      const resultado = classificar(valores, historico, { cicloFechado: false });
      publicar({
        municipio: m.id,
        ciclo: CICLO_ATUAL_SEMAFORO,
        cor_sugerida: resultado.cor,
        cor_publicada: resultado.cor,
        justificativa: null,
        publicada_em: EXTRAORDINARIA,
        origem: 'comite_extraordinario',
      });
      // Reunião de escuta depois da reclamação; a ata ainda está no prazo (até 11/12). A trimestral de 27/11, marcada
      // depois do amarelo, sai no fim (rodada 4: uma reunião por vez).
      const depoisDaReclamacao: ReuniaoEscuta = {
        id: idDaReuniao(),
        municipio: m.id,
        data: '2026-12-04',
        periodicidade: 'trimestral',
        ata_em: null,
        cronograma_confirmado: false,
        encaminhamentos: '',
      };
      reunioes.push(depoisDaReclamacao);
      daHistoria.add(depoisDaReclamacao);
    }
    if (ehDaHistoria(m, H.sem_resposta_dois_ciclos)) {
      // Reunião de escuta já marcada, ainda por acontecer.
      const agendada: ReuniaoEscuta = {
        id: idDaReuniao(),
        municipio: m.id,
        data: '2026-12-10',
        periodicidade: 'trimestral',
        ata_em: null,
        cronograma_confirmado: false,
        encaminhamentos: '',
      };
      reunioes.push(agendada);
      daHistoria.add(agendada);
    }
    // Candeias deixou o contato com o articulador por fazer: a tarefa vencida da demonstração.
    concluirAte(DATA_REFERENCIA_SEMAFORO, ehDaHistoria(m, H.ocorrencia_a_tratar) ? 'contato_articulador' : null);
  }

  // A trimestral depois do amarelo de Alto Santo e de Aracati não foi marcada. Sai no fim, para não mudar o id nem o
  // sorteio de nada.
  const semTrimestral = new Set(
    municipios.filter((m) => ehDaHistoria(m, H.escuta_a_agendar) || ehDaHistoria(m, H.escuta_no_fim_do_ciclo)).map((m) => m.id),
  );
  tirar(reunioes, (r) => semTrimestral.has(r.municipio) && r.data >= PUBLICACAO['2026.3']!);

  // A semestral de setembro de 2025 de quem já estava no projeto: sem ela, o Período da Tela 4 mostrava as escutas dos
  // ciclos de 2025 e do Ciclo 1 · 2026 quase a 0%, por falta de dado. Sem sorteio, para não mudar o resto da semente: o dia
  // (um dos 20 dias úteis a partir de 01/09) e o encaminhamento saem do id, e a Ficha não repete a mesma reunião em todo
  // município.
  for (const m of municipios) {
    const data = somarDiasUteis('2025-09-01', m.id % 20);
    if (data < inicioDe(entradaDoMunicipio(m.id))) continue;
    reunioes.push({
      id: idDaReuniao(),
      municipio: m.id,
      data,
      periodicidade: 'semestral',
      ata_em: somarDiasUteis(data, 2),
      cronograma_confirmado: true,
      encaminhamentos: ENCAMINHAMENTOS.semestral[m.id % ENCAMINHAMENTOS.semestral.length]!,
    });
  }

  // Rodada 4: uma reunião de escuta por vez. A semestral de março e de setembro é sorteada antes das cores; quando
  // duas caem a menos de 30 dias uma da outra, fica a da história, depois a trimestral (a que a cor pediu), depois a
  // mais antiga. A periodicidade vem da cor em vigor no dia: semestral no verde, trimestral no amarelo e no vermelho.
  const prioridade = (r: ReuniaoEscuta) => (daHistoria.has(r) ? 2 : r.periodicidade === 'trimestral' ? 1 : 0);
  const TRINTA_DIAS = DIAS_ENTRE_REUNIOES * 86_400_000;
  const ficam: ReuniaoEscuta[] = [];
  for (const r of [...reunioes].sort((a, b) => prioridade(b) - prioridade(a) || a.data.localeCompare(b.data))) {
    const perto = ficam.some((x) => x.municipio === r.municipio && Math.abs(Date.parse(x.data) - Date.parse(r.data)) < TRINTA_DIAS);
    if (!perto) ficam.push(r);
  }
  const corNoDia = (r: ReuniaoEscuta): Cor =>
    decisoes.filter((d) => d.municipio === r.municipio && d.publicada_em <= r.data).at(-1)?.cor_publicada ?? 'verde';
  const periodicas = reunioes
    .filter((r) => ficam.includes(r))
    .map((r): ReuniaoEscuta => {
      const periodicidade = periodicidadeDaCor(corNoDia(r));
      // O encaminhamento sorteado troca pelo da mesma posição na lista da periodicidade certa.
      const posicao = ENCAMINHAMENTOS[r.periodicidade].indexOf(r.encaminhamentos);
      const encaminhamentos = posicao < 0 ? r.encaminhamentos : ENCAMINHAMENTOS[periodicidade][posicao]!;
      // d3 p10 ("vale o valor confirmado; o sistema mostra a origem"): a escuta com a ata e o cronograma confirmado
      // grava os números que os registros do coordenador traziam até a reunião, sem correção (Tela 9 Z5).
      const confirmado =
        r.ata_em !== null && r.cronograma_confirmado && r.cronograma === undefined
          ? { cronograma: relatadoAteAReuniao({ acoes_plano: doCoordenador.acoes_plano, registros, cartoes }, r.municipio, cicloDaData(r.data), r.data) }
          : {};
      return { ...r, periodicidade, encaminhamentos, ...confirmado };
    });
  reunioes.splice(0, reunioes.length, ...periodicas);

  const nomeDoCoordenador = (id: number): string | undefined => coordenadores.find((c) => c.id === id)?.nome;
  const comites: ReuniaoComite[] = [
    ...CICLOS_FECHADOS.map((ciclo, i): ReuniaoComite => ({ id: i + 1, ciclo, tipo: 'ordinario', data: PUBLICACAO[ciclo]! })),
    { id: CICLOS_FECHADOS.length + 1, ciclo: CICLO_ATUAL_SEMAFORO, tipo: 'extraordinario', data: EXTRAORDINARIA },
    { id: CICLOS_FECHADOS.length + 2, ciclo: CICLO_ATUAL_SEMAFORO, tipo: 'ordinario', data: ORDINARIO_DO_CICLO_ATUAL },
  ];
  // Depois de tudo, para não mudar nenhuma coleta, cor ou id de antes.
  const novo = municipioNovo(municipios, coordenadorDemo, doCoordenador);

  return {
    origem: 'simulado',
    data_referencia: DATA_REFERENCIA_SEMAFORO,
    ciclo_atual: CICLO_ATUAL_SEMAFORO,
    ciclos: coletas.ciclos,
    municipios,
    coordenadores: coordenadores.map((c) => ({ ...c })),
    coordenador_da_porta: coordenadorDemo,
    pessoas: pessoas.map((p) => ({ ...p })),
    envios,
    respostas,
    // A história dos relatórios que não chegaram sai no fim (ver `HISTORIA_DOS_RELATORIOS`), e o que o sistema sabe do
    // mês (`do_sistema`) continua. Só na semente da demonstração, a única em que isso foi conferido.
    relatorios:
      semente !== SEMENTE_SEMAFORO
        ? mensais.relatorios
        : mensais.relatorios.filter((r) => {
            const h = HISTORIA_DOS_RELATORIOS.vence_hoje;
            if (r.mes !== h.mes || nomeDoCoordenador(r.coordenador) !== h.coordenador) return true;
            const m = municipios.find((x) => x.id === r.municipio);
            return m === undefined || chave(m) !== chave(h.municipio);
          }),
    relatorios_corrigidos: [],
    do_sistema: mensais.do_sistema,
    ocorrencias,
    datas_ancora: [...doCoordenador.datas_ancora, ...novo.datas_ancora],
    acoes_plano: [...doCoordenador.acoes_plano, ...novo.acoes_plano],
    registros,
    cartoes,
    // A história do relatório do ciclo não enviado (`HISTORIA_DOS_RELATORIOS.atrasado`) sai no fim, como a do mensal: as
    // cores do gerador foram calculadas com ele enviado, e depois do prazo o I3 do ciclo não lê o relatório.
    relatorios_ciclo:
      semente !== SEMENTE_SEMAFORO
        ? relatorios_ciclo
        : relatorios_ciclo.map((r) =>
            r.ciclo === HISTORIA_DOS_RELATORIOS.atrasado.ciclo && nomeDoCoordenador(r.coordenador) === HISTORIA_DOS_RELATORIOS.atrasado.coordenador
              ? { ...r, situacao: 'rascunho', enviado_em: null }
              : r,
          ),
    reunioes,
    comites,
    decisoes,
    tarefas,
  };
}

/**
 * `DEMONSTRACAO_DO_COORDENADOR.previsto_hoje`: a ação fica para hoje e o feedback dela, 5 dias úteis depois; os
 * registros das duas saem, e a situação volta a ser a de uma ação aberta (a mesma conta de `registrarCoordenadores`).
 * Roda depois do sorteio dos registros: o resto da semente não muda.
 */
function adiarParaHoje(acoes: AcaoPlano[], registros: RegistroAtividade[], municipios: readonly MunicipioSemaforo[], coordenador: number): void {
  const { nome, uf, acao } = DEMONSTRACAO_DO_COORDENADOR.previsto_hoje;
  const municipio = municipios.find((m) => m.nome === nome && m.uf === uf)?.id;
  const ano = DATA_REFERENCIA_SEMAFORO.slice(0, 4);
  const atencaoAte = somarDiasUteisComFeriados(DATA_REFERENCIA_SEMAFORO, 5);
  for (const a of acoes) {
    if (a.municipio !== municipio || a.coordenador !== coordenador || !a.data_planejada.startsWith(ano)) continue;
    if (a.acao !== acao && a.acao !== acao + 1) continue;
    a.data_planejada = a.prazo = a.acao === acao ? DATA_REFERENCIA_SEMAFORO : atencaoAte;
    a.situacao = a.prazo <= atencaoAte ? 'atencao' : 'no_prazo';
    const i = registros.findIndex((r) => r.acao_plano === a.id);
    if (i >= 0) registros.splice(i, 1);
  }
}

/**
 * `DEMONSTRACAO_DO_COORDENADOR.municipio_novo`: o projeto novo, as datas-âncora (informado e alinhamento) e as ações 3 e
 * 4 do plano, ainda abertas. O resto do plano nasce da reunião de articulação (Tela 7.0).
 */
function municipioNovo(
  municipios: MunicipioSemaforo[],
  coordenador: number,
  c: { datas_ancora: readonly DataAncora[]; acoes_plano: readonly AcaoPlano[] },
): { datas_ancora: DataAncora[]; acoes_plano: AcaoPlano[] } {
  const n = DEMONSTRACAO_DO_COORDENADOR.municipio_novo;
  const m = municipios.find((x) => x.nome === n.nome && x.uf === n.uf);
  if (!m) return { datas_ancora: [], acoes_plano: [] };
  // O articulador do projeto novo é o do primeiro projeto: a pesquisa do município não ganha respondente.
  m.projetos.push({ id: n.projeto.id, nome: n.projeto.nome, coordenador, articulador: m.projetos[0]!.articulador, desde: CICLO_ATUAL_SEMAFORO });
  const ancora = (k: number, tipo: DataAncora['tipo'], data: string, extra: Partial<DataAncora> = {}): DataAncora => ({
    id: c.datas_ancora.length + k,
    municipio: m.id,
    coordenador,
    tipo,
    data,
    ...extra,
  });
  const acao = (k: number, numero: 3 | 4, data: string, situacao: AcaoPlano['situacao']): AcaoPlano => ({
    id: c.acoes_plano.length + k,
    municipio: m.id,
    coordenador,
    acao: numero,
    familia: 'E',
    data_planejada: data,
    prazo: data,
    situacao,
  });
  // A 5 dias úteis do prazo, "atenção": o 1º contato, 5 dias úteis depois de informado; a articulação, 5 depois do
  // alinhamento (virtual).
  const contato = acao(1, 3, somarDiasUteisComFeriados(n.informado, 5), 'atencao');
  const articulacao = acao(2, 4, somarDiasUteisComFeriados(n.alinhamento, 5), 'atencao');
  return {
    datas_ancora: [
      ancora(1, 'coordenador_informado', n.informado, { comercial: { ...n.comercial } }),
      ancora(2, 'reuniao_alinhamento', n.alinhamento, { confirmada_em: n.confirmado }),
    ],
    acoes_plano: [contato, articulacao],
  };
}
