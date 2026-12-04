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
 * "Hoje" da demonstração: segunda-feira, 07/12/2026 (`DATA_REFERENCIA_SEMAFORO`), dia da reunião de
 * validação, no meio do ciclo 2026.6 (nov–dez), com a pesquisa ainda no prazo (link enviado em 01/12, resposta até
 * 15/12: decisão 76). O histórico tem
 * 6 ciclos bimestrais fechados (2025.6 a 2026.5), cada um publicado pelo Comitê ordinário numa sexta-feira,
 * na data marcada pela SPE (decisão 40).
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
  ocorrenciasForaDaContagem,
  corDaPesquisa,
  criarTarefas,
  divergem,
  emDiaUtil,
  estadoDaTarefa,
  mediaDaPesquisa,
  mediaNps,
  mudancaEntreCiclos,
  ocorrenciasDoAno,
  percentualCronograma,
  periodicidadeDaCor,
  prazoDaPesquisa,
  respondeuNoPrazo,
  somarDias,
  somarDiasUteis,
  somarMeses,
  tarefaAberta,
} from './regras';
import { PARAMETROS_PADRAO, type Parametros } from './parametros';
import type {
  ChaveTarefa,
  Ciclo,
  CicloPublicado,
  Cor,
  DecisaoComite,
  Indicador,
  NumerosCronograma,
  Ocorrencia,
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
export const CICLO_ATUAL_SEMAFORO: Ciclo = '2026.6';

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
  /**
   * O mês (AAAA-MM) em que as formações do ano começam no município, pelo cronograma (decisão 32; janeiro é férias).
   * Antes dele, no mesmo ano, não há formação nem relatório devido. Ausente = desde janeiro.
   */
  inicio_das_formacoes?: string;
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
  /** O que ficou combinado, sem nomes de pessoas (vem na ata). */
  encaminhamentos: string;
  // Tela 9 (desenho V3, p. 10): a ata registrada ali traz também estes campos.
  participantes?: string;
  coordenadores_presentes?: string;
  pauta?: string;
  /** O registro do que foi conversado. */
  ata?: string;
  /** Os números confirmados com o município: no cronograma do ciclo, vale o confirmado (`valoresDoCiclo`). */
  cronograma?: NumerosCronograma;
  /**
   * Os relatórios (`chaveDoRelatorio`) da coluna "Relatório" quando a ata foi registrada: o confirmado vale por eles, e
   * os que chegam depois somam.
   */
  relatorios_na_escuta?: string[];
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
  /** As gestoras de referência. */
  pessoas: Pessoa[];
  respostas: RespostaPesquisa[];
  relatorios: RelatorioMensal[];
  /**
   * Decisão 57: as versões anteriores dos relatórios corrigidos (mesmo coordenador, município e mês), com o dia da
   * correção. Ficam guardadas e fora das contas, que leem só `relatorios`.
   */
  relatorios_corrigidos: RelatorioCorrigido[];
  /**
   * Decisões 81 e 82: o que o sistema sabe de cada coordenador em cada município e mês do ciclo atual, e que o relatório
   * mensal traz pré-preenchido: as formações (do Aprender Sistema) e as visitas (da Logística e do pedido de viagem, FRV).
   */
  do_sistema: NumerosDoMes[];
  ocorrencias: Ocorrencia[];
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
   * pela SPE, confirmou em 02/12. A reunião com a Secretaria (5 dias úteis) vence hoje. A reclamação foi
   * respondida em 54 h (fora da meta de 48 h) e a ata da reunião de escuta de 04/12 ainda está por registrar.
   */
  vermelho_prazo_hoje: { nome: 'Horizonte', uf: 'CE' },
  /**
   * Reclamação na quinta-feira 03/12, registrada pela gestora de referência e respondida em 54 h, como a de Horizonte
   * (o tempo médio do ciclo na Tela 4 segue em 54 h): vermelho na hora, ainda sem Comitê (a faixa "Vermelho imediato"
   * da Tela 1, como no desenho). O contato de 48 h (2 dias úteis) vence hoje; com 48 h corridas (PR F), a data da
   * história passa a 05/12. Ibaretama (gerência 2, sem outra ocorrência) não cruza com as histórias da Tela 6 (alertas
   * da gerência 1) nem com as "Minhas ocorrências" do Relacionamento (Tela 8).
   */
  vermelho_aguarda_comite: { nome: 'Ibaretama', uf: 'CE' },
  /** Vermelho em 2026.4, ciclo limpo em 2026.5: amarelo "em recuperação" (1 de 2). A ata da reunião de 27/11 está atrasada. */
  em_recuperacao: { nome: 'Sobral', uf: 'CE' },
  /** Sem resposta à pesquisa em 2026.4 e 2026.5: vermelho pela resposta. Tem uma reunião de escuta agendada. */
  sem_resposta_dois_ciclos: { nome: 'Jequié', uf: 'BA' },
  /**
   * Um pedido de material em 2026.5 sugeriu amarelo; o Comitê publicou verde, com justificativa. Com a contagem do
   * ano (decisão 32), a mesma ocorrência continua contando até dezembro: no ciclo atual, a sugerida volta a amarelo, e
   * o Comitê teria de alterar de novo (ponto "a régua de 1 e 2 vale o ano inteiro?" na Para validar).
   */
  alterada_pelo_comite: { nome: 'Maringá', uf: 'PR' },
  /** NPS em vermelho em 2026.5 sem nenhuma ocorrência: a pesquisa e as ocorrências divergem (decisão 49). */
  divergente: { nome: 'Mucambo', uf: 'CE' },
  /**
   * Amarelo desde 2026.5, na carteira da gestora de Horizonte (Tela 3): o contato com o articulador (10 dias úteis, até
   * 20/11) ficou por fazer, e uma ocorrência leve registrada no domingo (06/12, 2h) está sem resposta, 31 h de 48 h às
   * 9h de hoje. A ocorrência não muda a cor: o município já está amarelo.
   */
  ocorrencia_a_tratar: { nome: 'Candeias', uf: 'BA' },
  /**
   * Amarelos desde 2026.5, na mesma carteira (Tela 3): a reunião de escuta trimestral depois do amarelo ainda não foi
   * marcada. A última foi a semestral de setembro (21/09 e 28/09), e a próxima vence em 21/12 e 28/12, no prazo: as 2
   * "Reuniões de escuta a agendar" do desenho.
   */
  escuta_a_agendar: { nome: 'Alto Santo', uf: 'CE' },
  escuta_no_fim_do_ciclo: { nome: 'Aracati', uf: 'CE' },
} as const satisfies Record<string, { nome: string; uf: UFCode }>;

/**
 * Tela 6 (p7, Z1 e Z4): os relatórios mensais que não chegaram, por coordenador (nome do cadastro simulado do ICA, da
 * gerência da gestora pedagógica). Os de outubro de um coordenador passaram do prazo (06/11); o de novembro de um
 * município de outro vence hoje (07/12): o relatório é por coordenador e município (PR B1), e os dos outros municípios
 * dele em novembro chegaram. Os dois coordenadores só têm municípios em verde: sem outubro, o cronograma de 2026.5 sai
 * de setembro e a cor não muda. Só na semente da demonstração; garantida por `__tests__/pedagogica.test.ts`.
 */
export const HISTORIA_DOS_RELATORIOS = {
  atrasado: { coordenador: 'Lucinéia Barreto', mes: '2026-10' },
  vence_hoje: { coordenador: 'Jucélia Montenegro', mes: '2026-11', municipio: { nome: 'São José do Calçado', uf: 'ES' } },
} as const;

// ---------------------------------------------------------------- ciclos

export interface PeriodoCiclo {
  inicio: string;
  fim: string;
  /** Decisões 73 e 76: a gestora de referência manda o link no 1º dia útil do segundo mês. */
  envio_pesquisa: string;
  /** Decisão 76: último dia para responder a pesquisa no prazo, 10 dias úteis depois do envio do link. */
  prazo_pesquisa: string;
  /** Os dois meses (AAAA-MM) do ciclo. */
  meses: [string, string];
}

/** `p` muda só o prazo da pesquisa (`p.dias_uteis_pesquisa`); sem ele, o padrão. */
export function periodoDoCiclo(ciclo: Ciclo, p: Parametros = PARAMETROS_PADRAO): PeriodoCiclo {
  const [ano, n] = ciclo.split('.').map(Number) as [number, number];
  const mes = (m: number) => `${ano}-${String(m).padStart(2, '0')}`;
  const meses: [string, string] = [mes(2 * n - 1), mes(2 * n)];
  const envio = emDiaUtil(`${meses[1]}-01`);
  return {
    inicio: `${meses[0]}-01`,
    fim: somarDias(somarMeses(`${meses[1]}-01`, 1), -1),
    envio_pesquisa: envio,
    prazo_pesquisa: prazoDaPesquisa(envio, p),
    meses,
  };
}

/** 6 ciclos de 2 meses no ano. A Tela 11 mostra este número: o calendário novo dos ciclos muda aqui e em `periodoDoCiclo`. */
export const CICLOS_POR_ANO = 6;

export function cicloAnterior(ciclo: Ciclo): Ciclo {
  const [ano, n] = ciclo.split('.').map(Number) as [number, number];
  return n === 1 ? `${ano - 1}.${CICLOS_POR_ANO}` : `${ano}.${n - 1}`;
}

/** O ciclo como o desenho escreve (V3, p. 12): '2026.6' → 'Ciclo 6 · 2026'. */
export function nomeDoCiclo(ciclo: Ciclo): string {
  const [ano, n] = ciclo.split('.');
  return `Ciclo ${n} · ${ano}`;
}

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** O mês por extenso: '2026-12' → 'dezembro'. */
export function nomeDoMes(mes: string): string {
  return MESES[Number(mes.slice(5)) - 1] ?? mes;
}

/**
 * Os meses do ciclo, para mostrar junto do código: '2026.6' → 'novembro e dezembro de 2026'. Na tela, o código
 * sozinho confunde: no ICA, o mesmo formato 'AAAA.N' é semestre.
 */
export function mesesDoCiclo(ciclo: Ciclo): string {
  const [primeiro, segundo] = periodoDoCiclo(ciclo).meses.map((m) => MESES[Number(m.slice(5)) - 1]);
  return `${primeiro} e ${segundo} de ${ciclo.slice(0, 4)}`;
}

/** Os meses do ciclo, curtos, para tabela e gráfico: '2026.5' → 'set–out 2026'. */
export function mesesCurtosDoCiclo(ciclo: Ciclo): string {
  const [primeiro, segundo] = periodoDoCiclo(ciclo).meses.map((m) => MESES[Number(m.slice(5)) - 1]!.slice(0, 3));
  return `${primeiro}–${segundo} ${ciclo.slice(0, 4)}`;
}

// ---------------------------------------------------------------- a cor de cada ciclo, a partir das coletas

/** Sem `reunioes` (o gerador, ao sortear a história), o cronograma é só o dos relatórios. */
export type ColetasSemaforo = Pick<DadosSemaforo, 'ciclos' | 'municipios' | 'respostas' | 'relatorios' | 'ocorrencias'> &
  Partial<Pick<DadosSemaforo, 'reunioes'>>;

/** Tela 9, coluna "Relatório": os relatórios mensais do município nos meses do ciclo, somados (todos os projetos). */
export function relatadoNoCiclo(coletas: Pick<DadosSemaforo, 'relatorios'>, municipio: number, ciclo: Ciclo): NumerosCronograma {
  const { meses } = periodoDoCiclo(ciclo);
  const soma: NumerosCronograma = { formacoes_previstas: 0, formacoes_realizadas: 0, visitas_previstas: 0, visitas_realizadas: 0 };
  for (const r of coletas.relatorios) {
    if (r.municipio !== municipio || !meses.includes(r.mes)) continue;
    soma.formacoes_previstas += r.formacoes_previstas;
    soma.formacoes_realizadas += r.formacoes_realizadas;
    soma.visitas_previstas += r.visitas_previstas;
    soma.visitas_realizadas += r.visitas_realizadas;
  }
  return soma;
}

/** O relatório do coordenador no município e no mês (B1): a correção de um relatório (outro `id`) tem a mesma chave. */
export const chaveDoRelatorio = (r: Pick<RelatorioMensal, 'coordenador' | 'mes'>): string => `${r.coordenador}/${r.mes}`;

/**
 * "Vale o confirmado" (Tela 9; plano, I3): a última ata do ciclo, registrada até a data de referência, que confirmou o
 * cronograma com números; sem ela, `undefined`. A ata sem números (a do gerador, a do relatório mensal) não apaga o
 * confirmado de uma reunião anterior.
 */
export function confirmadoNaEscuta(coletas: ColetasSemaforo, municipio: number, ciclo: Ciclo, dataReferencia: string): ReuniaoEscuta | undefined {
  const { inicio, fim } = periodoDoCiclo(ciclo);
  return (coletas.reunioes ?? [])
    .filter(
      (r) =>
        r.cronograma !== undefined &&
        r.municipio === municipio &&
        r.data >= inicio &&
        r.data <= fim &&
        r.ata_em !== null &&
        r.ata_em <= dataReferencia,
    )
    .sort((a, b) => a.data.localeCompare(b.data))
    .at(-1);
}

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

/**
 * Os 5 indicadores do município no ciclo, com o que se sabia na data de referência. Num ciclo fechado,
 * a data de referência é o fim do ciclo; no ciclo atual, é o "hoje" da demonstração.
 *
 * PR B1 (decisão S10 e documentos V2 e V3 de 02/12/2026): tudo por município. A média e o NPS juntam as respostas no
 * prazo de todos os articuladores; o município respondeu quando ao menos um respondeu no prazo; o cronograma soma os relatórios
 * de todos os coordenadores, salvo o confirmado na escuta (Tela 9, `confirmadoNaEscuta`), que vale com os relatórios que
 * chegaram depois da ata. As ocorrências contam desde a 1ª formação do ano no município (decisão 32). Rodada 4:
 * antes do primeiro projeto do município (`ProjetoMunicipio.desde`), a resposta à pesquisa fica sem dado.
 */
export function valoresDoCiclo(
  coletas: ColetasSemaforo,
  municipio: number,
  ciclo: Ciclo,
  dataReferencia: string,
  p: Parametros = PARAMETROS_PADRAO,
): ValoresIndicadores {
  const { meses, prazo_pesquisa } = periodoDoCiclo(ciclo, p);
  const anterior = cicloAnterior(ciclo);
  const projetos = coletas.municipios.find((m) => m.id === municipio)?.projetos ?? [];
  const comecou = (c: Ciclo): boolean => projetos.some((p) => p.desde === undefined || c >= p.desde);
  const doMunicipio = coletas.respostas.filter((r) => r.municipio === municipio);
  // V2 (p. 9 e p. 11): só as respostas no prazo contam, na média, no NPS e na resposta à pesquisa.
  const respostas = doMunicipio.filter((r) => r.ciclo === ciclo && r.no_prazo && r.respondida_em <= dataReferencia);
  const relatoriosDoMunicipio = coletas.relatorios.filter((r) => r.municipio === municipio);
  const ocorrencias = coletas.ocorrencias.filter((o) => o.municipio === municipio);
  const fora = ocorrenciasForaDaContagem(ocorrencias, relatoriosDoMunicipio, dataReferencia).length;
  const doCiclo = relatoriosDoMunicipio.filter((r) => meses.includes(r.mes));
  // Confirmado na escuta, vale o confirmado (I3 do plano): a escuta confirma os relatórios que viu; os que chegam depois
  // da ata somam a ele.
  const escuta = confirmadoNaEscuta(coletas, municipio, ciclo, dataReferencia);
  const vistos = escuta?.relatorios_na_escuta ?? [];
  return {
    media_pesquisa: mediaDaPesquisa(respostas),
    nps: mediaNps(respostas),
    cronograma: escuta?.cronograma
      ? percentualCronograma([escuta.cronograma, ...doCiclo.filter((r) => !vistos.includes(chaveDoRelatorio(r)))])
      : percentualCronograma(doCiclo),
    ocorrencias: { ...contarOcorrencias(ocorrenciasDoAno(ocorrencias, relatoriosDoMunicipio, dataReferencia)), fora_da_contagem: fora },
    resposta_pesquisa: {
      ciclo_atual: comecou(ciclo) ? respondeuNoPrazo(respostas, dataReferencia > prazo_pesquisa) : null,
      // Antes do primeiro ciclo dos dados, ou do município, não se sabe (não é "não respondeu").
      ciclo_anterior:
        coletas.ciclos.includes(anterior) && comecou(anterior)
          ? respondeuNoPrazo(doMunicipio.filter((r) => r.ciclo === anterior), true)
          : null,
    },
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
 */
export function avaliarMunicipio(dados: DadosSemaforo, municipio: number, p: Parametros = PARAMETROS_PADRAO): SituacaoMunicipio {
  const decisoes = dados.decisoes.filter((d) => d.municipio === municipio);
  const projetos = dados.municipios.find((m) => m.id === municipio)?.projetos ?? [];
  const historico: CicloPublicado[] = [];
  const ciclos = dados.ciclos.map((ciclo): CicloAvaliado => {
    const { fim } = periodoDoCiclo(ciclo);
    const cicloFechado = fim < dados.data_referencia;
    const referencia = cicloFechado ? fim : dados.data_referencia;
    const doCiclo = cicloFechado ? PARAMETROS_PADRAO : p;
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
 * verdes"). O empate fica com o nome. A Tela 1 e o começo da demonstração (`estadoInicial`) usam a mesma ordem.
 */
export function pesoNaFila(dados: DadosSemaforo, s: SituacaoMunicipio): number {
  const d = destaqueNaFila(dados, s);
  const semDado = s.ciclos.at(-1)!.resultado.sem_dado.length > 0;
  return (d.aguardando ? 0 : 8) + (d.mudou ? 0 : 4) + (d.recuperacao ? 0 : 2) + (d.urgente ? 0 : 1) + (semDado ? 0.5 : 0);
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
 * As tarefas depois de uma publicação (seção 5). `anterior` é a cor que valia antes (a última decisão do
 * município). Nenhuma tarefa é apagada (decisão 57):
 * - mesma cor no mesmo ciclo (o Comitê confirma o vermelho na hora, ou repete a decisão): nada muda;
 * - o Comitê desfaz um vermelho no mesmo ciclo (o vermelho na hora, ou o que ele mesmo publicou): as abertas do
 *   vermelho ficam "canceladas pelo Comitê"; as feitas continuam feitas (decisão 42). A decisão 42 fala só do
 *   vermelho: quando o Comitê muda um amarelo no mesmo ciclo, as abertas do amarelo continuam abertas;
 * - nascem as tarefas da cor publicada, e as abertas da mesma cor que vinham de antes ficam "substituídas": a
 *   mesma cor publicada de novo reabre todas as tarefas da cor (decisão 43).
 * - rodada 5: ao desfazer o vermelho, as tarefas do vermelho que ele tinha substituído voltam a ficar abertas, como
 *   estavam antes dele (leitura em Para validar; o vermelho desfeito não deixa o município sem elas).
 */
export function tarefasDepoisDaPublicacao(
  tarefas: readonly TarefaResposta[],
  anterior: DecisaoComite | null,
  nova: DecisaoComite,
  p: Parametros = PARAMETROS_PADRAO,
): TarefaResposta[] {
  if (anterior && anterior.ciclo === nova.ciclo && anterior.cor_publicada === nova.cor_publicada) return [...tarefas];
  const desfazVermelho =
    anterior?.ciclo === nova.ciclo && anterior.cor_publicada === 'vermelho' && nova.origem !== 'vermelho_automatico';
  const corDesfeita = desfazVermelho ? 'vermelho' : null;
  const encerrar = (t: TarefaResposta, motivo: 'cancelada_comite' | 'substituida'): TarefaResposta => ({
    ...t,
    encerramento: { motivo, em: nova.publicada_em },
  });
  const substituidaPeloDesfeito = (t: TarefaResposta): boolean =>
    desfazVermelho && t.cor === 'vermelho' && t.encerramento?.motivo === 'substituida' && t.encerramento.em === anterior.publicada_em;
  const atualizadas = tarefas.map((t) => {
    if (t.municipio !== nova.municipio) return t;
    if (substituidaPeloDesfeito(t)) return { ...t, encerramento: null };
    if (!tarefaAberta(t)) return t;
    if (t.cor === corDesfeita) return encerrar(t, 'cancelada_comite');
    if (t.cor === nova.cor_publicada) return encerrar(t, 'substituida');
    return t;
  });
  return [...atualizadas, ...criarTarefas(nova.cor_publicada, nova.municipio, nova.publicada_em, proximoId(tarefas), p)];
}

/** Indicador e cor de cada indicador decisivo ("ocorrencias:vermelho"). */
function alertasDecisivos(r: ResultadoCor): string[] {
  return r.avaliacoes.filter((a) => r.decisivos.includes(a.indicador)).map((a) => `${a.indicador}:${a.cor}`);
}

/**
 * Decisões 38 e 39: um indicador em vermelho ou três amarelos mudam a cor oficial na hora, sem esperar o Comitê.
 * Depois de registrar um dado em `depois` (com a data `data`), publica o vermelho na hora (com as tarefas
 * nascendo nessa data, ou no dia da decisão em vigor, se ela for depois), se a cor em vigor ainda não é vermelho.
 *
 * O mesmo alerta que já estava lá antes do registro não volta a disparar: se o Comitê desfez o vermelho, só um
 * alerta novo (outro indicador, ou um indicador que piorou) muda a cor de novo.
 */
export function aplicarVermelhoAutomatico(
  antes: DadosSemaforo,
  depois: DadosSemaforo,
  municipio: number,
  data: string,
  p: Parametros = PARAMETROS_PADRAO,
): DadosSemaforo {
  const s = avaliarMunicipio(depois, municipio, p);
  const atual = s.ciclos.at(-1);
  if (!atual?.resultado.vermelho_imediato || s.cor_vigente === 'vermelho') return depois;
  const anterior = avaliarMunicipio(antes, municipio, p).ciclos.at(-1)?.resultado;
  if (anterior?.vermelho_imediato) {
    const jaHavia = new Set(alertasDecisivos(anterior));
    if (alertasDecisivos(atual.resultado).every((a) => jaHavia.has(a))) return depois;
  }
  // O dado registrado com atraso não põe o vermelho antes da decisão em vigor: o histórico fica em ordem. Se as
  // tarefas contam do dia do dado ou do dia do registro fica para o dono (Para validar).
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

/** Os ciclos fechados e a sexta-feira em que o Comitê ordinário publicou cada um (data marcada pela SPE). */
const PUBLICACAO: Readonly<Record<Ciclo, string>> = {
  '2025.6': '2026-01-09',
  '2026.1': '2026-03-06',
  '2026.2': '2026-05-08',
  '2026.3': '2026-07-10',
  '2026.4': '2026-09-11',
  '2026.5': '2026-11-06',
};
const CICLOS_FECHADOS = Object.keys(PUBLICACAO);
/** Comitê extraordinário convocado pela SPE para o vermelho na hora de Horizonte (quarta-feira). */
const EXTRAORDINARIA = '2026-12-02';
/** O Comitê ordinário do ciclo atual, marcado pela SPE (sexta-feira depois do fim do ciclo). */
const ORDINARIO_DO_CICLO_ATUAL = '2027-01-08';

type Nivel = 'amarelo' | 'vermelho';
/** O alerta planejado de um município num ciclo; o resto do ciclo sai verde. */
type Plano = Partial<Record<Indicador, Nivel>>;

const H = HISTORIAS_SEMAFORO;
const chave = (h: { nome: string; uf: string }) => `${h.nome}-${h.uf}`;
const PLANOS_DA_HISTORIA: Record<string, Record<Ciclo, Plano>> = {
  [chave(H.vermelho_prazo_hoje)]: { '2026.5': { cronograma: 'amarelo' } },
  [chave(H.em_recuperacao)]: { '2026.4': { media_pesquisa: 'vermelho' } },
  [chave(H.sem_resposta_dois_ciclos)]: { '2026.4': { resposta_pesquisa: 'amarelo' }, '2026.5': { resposta_pesquisa: 'amarelo' } },
  [chave(H.alterada_pelo_comite)]: { '2026.5': { ocorrencias: 'amarelo' } },
  [chave(H.divergente)]: { '2026.5': { nps: 'vermelho' } },
};
const ALTERACAO_DO_COMITE = {
  municipio: chave(H.alterada_pelo_comite),
  ciclo: '2026.5',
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
 * tratar" do painel da gestora, PR H) e esta, encaminhada, em Aquiraz. Aquiraz fica fora das histórias e da pauta do
 * Comitê: está no amarelo publicado, com todos os indicadores do ciclo atual em verde, e não tem outra ocorrência no ano.
 * A leve deixa o I4 em amarelo e a cor continua amarela, pela contagem do ano (decisão 32) e pela janela de 3 meses com
 * todas as origens (plano de 02/12, PR C); a frase da cor diz a verdade ("Amarelo: Ocorrências … em amarelo"). Num
 * vermelho da pauta, a leve entraria na frase do vermelho e pareceria o motivo dele (Jequié e Mucambo, até a revisão de
 * 03/12). Em Horizonte ou em Candeias, uma leve a mais daria vermelho (2 leves já são vermelho).
 */
const CONTATOS_SEM_RESPOSTA = [
  {
    municipio: 'Aquiraz-CE',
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
/** O mês em que as formações do ano começam no município (janeiro é férias). */
const INICIO_DAS_FORMACOES_2026 = ['2026-02', '2026-03', '2026-04'];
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

  // Rodada 3: o projeto que entrou no ICA depois (Itaquiraí-MS, novo em 2026.2) começa no 1º ciclo do semestre em
  // que entrou (`desde`). Só fica guardado o de quem entrou depois do primeiro ciclo dos dados.
  const cicloDeEntrada = new Map<number, Ciclo>();
  for (const a of ica.base.atendimentos) {
    const semestre = ica.historico.find((h) => h.base.atendimentos.some((x) => x.id === a.id))?.semestre;
    const ciclo = semestre ? `${semestre.slice(0, 4)}.${semestre.endsWith('.1') ? 1 : 4}` : '';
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

  const respostas: RespostaPesquisa[] = [];
  const relatorios: RelatorioMensal[] = [];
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
   * projetos fica com a resposta do primeiro.
   */
  const responder = (m: MunicipioSemaforo, ciclo: Ciclo, quando: () => string, plano: Plano) => {
    const media = plano.media_pesquisa ?? 'verde';
    const nps = plano.nps ?? 'verde';
    const responderam = new Set<string>();
    for (const p of m.projetos) {
      const data = quando();
      // B1: escala de 1 a 4 (faixas 3,25 e 2,5). Verde de 3,33 a 4; amarelo de 2,5 a 3; vermelho de 1,5 a 2. Os
      // sorteios são os de antes (mesma quantidade, na mesma ordem), para não mudar o resto dos dados da semente.
      const itens = Array.from({ length: 6 }, (_, i) =>
        media === 'verde' ? (rng() < 0.55 || i < 2 ? 4 : 3) : media === 'amarelo' ? (i < 3 || rng() < 0.5 ? 3 : 2) : i < 3 || rng() < 0.5 ? 2 : 1,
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
        no_prazo: data <= periodoDoCiclo(ciclo).prazo_pesquisa,
        // Pela ordem da resposta, sem sorteio novo: o resto dos dados da semente não muda.
        funcao_respondente: FUNCOES_RESPONDENTE[respostas.length % FUNCOES_RESPONDENTE.length] ?? FUNCOES_RESPONDENTE[0],
        identificacao: null,
        itens,
        nps: nota,
        comentario,
      });
    }
  };

  /**
   * Um relatório por coordenador e mês no município (B1; documento V3, Tela 7), somando os projetos dele ali. Os
   * números continuam sorteados por projeto, como antes, para não mudar o resto dos dados da semente. No cronograma
   * amarelo, cada projeto deixa de fazer uma formação por mês: 4 a 6 previstas, 1 a menos (75% a 83%).
   */
  const relatar = (m: MunicipioSemaforo, plano: Plano, meses: readonly string[]) => {
    const doCiclo = new Map<string, Omit<RelatorioMensal, 'id'>>();
    for (const p of m.projetos) {
      const coordenador = p.coordenador;
      if (coordenador === null) continue;
      for (const mes of meses) {
        const formacoes = inteiro(3, 4);
        const visitas = inteiro(1, 2);
        const realizadas = plano.cronograma === 'amarelo' ? formacoes - 1 : formacoes;
        const r = doCiclo.get(`${coordenador}/${mes}`);
        doCiclo.set(`${coordenador}/${mes}`, {
          municipio: m.id,
          coordenador,
          mes,
          formacoes_previstas: (r?.formacoes_previstas ?? 0) + formacoes,
          formacoes_realizadas: (r?.formacoes_realizadas ?? 0) + realizadas,
          visitas_previstas: (r?.visitas_previstas ?? 0) + visitas,
          visitas_realizadas: (r?.visitas_realizadas ?? 0) + visitas,
        });
      }
    }
    for (const r of doCiclo.values()) relatorios.push({ ...r, id: relatorios.length + 1 });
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

  // 1. As coletas de cada município, ciclo a ciclo.
  for (const m of municipios) {
    const historia = PLANOS_DA_HISTORIA[`${m.nome}-${m.uf}`];
    const chanceDeAlerta = rng() < 0.7 ? 0.05 : 0.3;
    // Decisão 32: as formações de 2026 começam num mês diferente em cada município.
    const inicio2026 = sortear(INICIO_DAS_FORMACOES_2026);
    m.inicio_das_formacoes = inicio2026;
    let semRespostaAntes = false;
    // Ocorrências contam o ano todo: uma segunda no mesmo ano daria vermelho (fica para a história).
    const anosComOcorrencia = new Set<string>();

    for (const ciclo of CICLOS_FECHADOS) {
      const { meses } = periodoDoCiclo(ciclo);
      let plano: Plano = historia?.[ciclo] ?? {};
      // Nada sorteado no penúltimo ciclo: um amarelo ali viraria outro "em recuperação" no último publicado,
      // e a história tem um só.
      if (!historia && ciclo !== CICLOS_FECHADOS.at(-2) && rng() < chanceDeAlerta) {
        // Um só amarelo por ciclo; sem resposta duas vezes seguidas daria vermelho (fica para a história).
        const opcoes = ALERTAS_SORTEAVEIS.filter(
          (i) => !(semRespostaAntes && i === 'resposta_pesquisa') && !(i === 'ocorrencias' && anosComOcorrencia.has(ciclo.slice(0, 4))),
        );
        plano = { [sortear(opcoes)]: 'amarelo' };
        // Decisão 32: antes da 1ª formação do ano, a ocorrência não conta, e o amarelo sorteado sumiria sem aviso. Em
        // 2026.1, o 2º mês (fevereiro) pode vir antes do início das formações do município; e o município só com
        // projeto sem coordenador não tem relatório, nem formação. Nesses casos o ciclo fica verde. Não consome
        // sorteio, para não mudar o resto dos dados da semente.
        const antesDaFormacao = meses[1].startsWith('2026-') && meses[1] < inicio2026;
        if (plano.ocorrencias && (antesDaFormacao || m.coordenador === null)) plano = {};
      }
      semRespostaAntes = plano.resposta_pesquisa !== undefined;

      // Decisão 76: a resposta fica entre o envio do link (no máximo dia 3) e o prazo (no mínimo dia 15). O dia
      // sorteado depois do 14 fica no 14: o sorteio não muda, e as datas da história ficam as mesmas.
      if (!semRespostaAntes) responder(m, ciclo, () => dia(meses[1], Math.min(inteiro(3, 18), 14)), plano);
      relatar(
        m,
        plano,
        meses.filter((mes) => !mes.startsWith('2026-') || mes >= inicio2026),
      );
      if (plano.ocorrencias) {
        anosComOcorrencia.add(ciclo.slice(0, 4));
        // No segundo mês do ciclo, depois do início das formações do ano no município (garantido acima).
        const data = dia(meses[1], inteiro(2, 6));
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

    // Ciclo atual (nov–dez/2026): relatório de novembro entregue; a pesquisa está aberta até 15/12 (decisão 76).
    relatar(m, {}, ['2026-11']);
    const sem_resposta = `${m.nome}-${m.uf}` === chave(H.sem_resposta_dois_ciclos);
    if (!sem_resposta && rng() < 0.5) responder(m, CICLO_ATUAL_SEMAFORO, () => dia('2026-12', inteiro(1, 7)), {});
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
  tirar(respostas, (r) => r.ciclo < entradaDoMunicipio(r.municipio));
  tirar(relatorios, (r) => `${r.mes}-01` < inicioDe(entradaDoMunicipio(r.municipio)));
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

  // Decisões 81 e 82: o que o sistema traz para o relatório de cada coordenador no município, no ciclo atual. Novembro é
  // o que foi entregue; dezembro segue o ritmo de novembro (sem sorteio, para não mudar o resto dos dados da semente).
  const do_sistema: NumerosDoMes[] = relatorios
    .filter((r) => r.mes === periodoDoCiclo(CICLO_ATUAL_SEMAFORO).meses[0])
    .flatMap((r) =>
      periodoDoCiclo(CICLO_ATUAL_SEMAFORO).meses.map((mes) => ({
        municipio: r.municipio,
        coordenador: r.coordenador,
        mes,
        formacoes_previstas: r.formacoes_previstas,
        formacoes_realizadas: r.formacoes_realizadas,
        visitas_previstas: r.visitas_previstas,
        visitas_realizadas: r.visitas_realizadas,
      })),
    );

  // 2. A cor oficial de cada ciclo: o vermelho na hora, na data do dado, e o Comitê ordinário no fim do ciclo.
  const coletas: ColetasSemaforo = { ciclos: [...CICLOS_FECHADOS, CICLO_ATUAL_SEMAFORO], municipios, respostas, relatorios, ocorrencias };
  const ehDaHistoria = (m: MunicipioSemaforo, h: { nome: string; uf: string }) => `${m.nome}-${m.uf}` === chave(h);

  for (const m of municipios) {
    const historico: CicloPublicado[] = [];
    const doMunicipio: DecisaoComite[] = [];

    /** O que venceu antes da data foi feito na véspera do prazo (ou no dia em que nasceu), menos a tarefa `menos`. */
    const concluirAte = (data: string, menos: ChaveTarefa | null = null) => {
      tarefas = tarefas.map((t) => {
        if (t.municipio !== m.id || !tarefaAberta(t) || t.prazo_em >= data || t.chave === menos) return t;
        const vespera = somarDias(t.prazo_em, -1);
        return { ...t, concluida_em: vespera < t.criada_em ? t.criada_em : vespera };
      });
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
          ata_em: (ehDaHistoria(m, H.em_recuperacao) && decisao.ciclo === '2026.5') || ata > DATA_REFERENCIA_SEMAFORO ? null : ata,
          cronograma_confirmado: true,
          encaminhamentos: sortear(ENCAMINHAMENTOS.trimestral),
        });
      }
    };

    /** O primeiro dia em que o ciclo ficou em vermelho na hora (até `ate`), depois da última publicação. */
    const dataDoVermelhoNaHora = (ciclo: Ciclo, ate: string): string | null => {
      const aberto = { cicloFechado: false };
      if (!classificar(valoresDoCiclo(coletas, m.id, ciclo, ate), historico, aberto).vermelho_imediato) return null;
      const { inicio, prazo_pesquisa } = periodoDoCiclo(ciclo);
      const ultima = doMunicipio.at(-1)?.publicada_em;
      const desde = ultima !== undefined && ultima >= inicio ? somarDias(ultima, 1) : inicio;
      const candidatas = [
        desde,
        somarDias(prazo_pesquisa, 1),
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
      const { fim } = periodoDoCiclo(ciclo);
      vermelhoNaHora(ciclo, fim);
      const resultado = classificar(valoresDoCiclo(coletas, m.id, ciclo, fim), historico);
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
  tirar(reunioes, (r) => semTrimestral.has(r.municipio) && r.data >= PUBLICACAO['2026.5']!);

  // A semestral de setembro de 2025 de quem já estava no projeto: sem ela, o Período da Tela 4 mostrava as escutas de
  // Ciclo 6 · 2025 e Ciclo 1 · 2026 a 0% e 10%, por falta de dado. Sem sorteio, para não mudar o resto da semente: o dia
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
      return { ...r, periodicidade, encaminhamentos };
    });
  reunioes.splice(0, reunioes.length, ...periodicas);

  const comites: ReuniaoComite[] = [
    ...CICLOS_FECHADOS.map((ciclo, i): ReuniaoComite => ({ id: i + 1, ciclo, tipo: 'ordinario', data: PUBLICACAO[ciclo]! })),
    { id: CICLOS_FECHADOS.length + 1, ciclo: CICLO_ATUAL_SEMAFORO, tipo: 'extraordinario', data: EXTRAORDINARIA },
    { id: CICLOS_FECHADOS.length + 2, ciclo: CICLO_ATUAL_SEMAFORO, tipo: 'ordinario', data: ORDINARIO_DO_CICLO_ATUAL },
  ];

  return {
    origem: 'simulado',
    data_referencia: DATA_REFERENCIA_SEMAFORO,
    ciclo_atual: CICLO_ATUAL_SEMAFORO,
    ciclos: coletas.ciclos,
    municipios,
    coordenadores: coordenadores.map((c) => ({ ...c })),
    pessoas: pessoas.map((p) => ({ ...p })),
    respostas,
    // A história dos relatórios que não chegaram sai no fim: as cores já calculadas são as mesmas sem eles (ver
    // `HISTORIA_DOS_RELATORIOS`), e o que o sistema sabe do mês (`do_sistema`) continua. Só na semente da
    // demonstração, a única em que isso foi conferido.
    relatorios:
      semente !== SEMENTE_SEMAFORO
        ? relatorios
        : relatorios.filter(
            (r) =>
              !Object.values(HISTORIA_DOS_RELATORIOS).some((h) => {
                if (r.mes !== h.mes || coordenadores.find((c) => c.id === r.coordenador)?.nome !== h.coordenador) return false;
                if (!('municipio' in h)) return true;
                const m = municipios.find((x) => x.id === r.municipio);
                return m !== undefined && chave(m) === chave(h.municipio);
              }),
          ),
    relatorios_corrigidos: [],
    do_sistema,
    ocorrencias,
    reunioes,
    comites,
    decisoes,
    tarefas,
  };
}
