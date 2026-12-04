/**
 * O coordenador no Semáforo (Desenho V3, p. 5 a 8 e p. 15; Interfaces v4, telas 7.0 a 7.3): o catálogo das 30 ações do
 * Plano de Ação Pedagógica, o plano de referência que o gerador da demonstração usa e as contas que saem dos registros do
 * dia (o relatório do ciclo). Funções puras, sem relógio: a data chega como argumento.
 *
 * O motor das ações (prazos, situação e lembretes, motor2) e as telas do coordenador (frente L) usam daqui o catálogo e
 * as contas; os tipos estão em `tipos.ts`.
 */
import { cicloAnterior, cicloDaData, periodoDoCiclo } from './calendario';
import { somarDiasUteisComFeriados } from './feriados';
import { PARAMETROS_PADRAO, type Parametros } from './parametros';
import { contarOcorrencias } from './regras';
import type {
  AcaoPlano,
  CartaoEtapas,
  Ciclo,
  Familia,
  Modalidade,
  NumerosCronograma,
  Ocorrencia,
  RegistroAtividade,
  RelatorioCiclo,
} from './tipos';

export interface AcaoDoCatalogo {
  familia: Familia;
  nome: string;
  /** Formação (A): a modalidade e a carga horária que o plano já traz para a ficha. */
  modalidade?: Modalidade;
  carga_horaria?: number;
}

/**
 * As 30 ações do plano, de 3 a 32 (d3 p15). As ações 1 e 2 (entrega dos materiais e boas-vindas) ficam com Comercial,
 * Logística e Relacionamento, fora do plano. A modalidade de cada formação segue as telas 7.1 e 7.2 (a 2ª e a 4ª são
 * remotas, de 3 h/aula; a atividade de estudo tem 4 h/aula, d3 p21); as outras são de referência.
 */
export const ACOES_DO_PLANO: Readonly<Record<number, AcaoDoCatalogo>> = {
  3: { familia: 'E', nome: '1º contato com a SME' },
  4: { familia: 'E', nome: 'Reunião de articulação com a SME' },
  5: { familia: 'A', nome: '1ª formação', modalidade: 'presencial', carga_horaria: 8 },
  6: { familia: 'B', nome: 'Feedback da 1ª formação' },
  7: { familia: 'A', nome: '2ª formação', modalidade: 'remota', carga_horaria: 3 },
  8: { familia: 'B', nome: 'Feedback da 2ª formação' },
  9: { familia: 'D', nome: '1ª avaliação · aplicação' },
  10: { familia: 'D', nome: '1ª avaliação · inserção' },
  11: { familia: 'D', nome: '1ª avaliação · relatório ao município' },
  12: { familia: 'C', nome: '1º acompanhamento · visita' },
  13: { familia: 'C', nome: '1º acompanhamento · compilação' },
  14: { familia: 'C', nome: '1º acompanhamento · relatório ao município' },
  15: { familia: 'A', nome: '3ª formação', modalidade: 'presencial', carga_horaria: 8 },
  16: { familia: 'B', nome: 'Feedback da 3ª formação' },
  17: { familia: 'A', nome: '4ª formação', modalidade: 'remota', carga_horaria: 3 },
  18: { familia: 'B', nome: 'Feedback da 4ª formação' },
  19: { familia: 'C', nome: '2º acompanhamento · visita' },
  20: { familia: 'C', nome: '2º acompanhamento · compilação' },
  21: { familia: 'C', nome: '2º acompanhamento · relatório ao município' },
  22: { familia: 'A', nome: '5ª formação', modalidade: 'hibrida', carga_horaria: 8 },
  23: { familia: 'B', nome: 'Feedback da 5ª formação' },
  24: { familia: 'D', nome: '2ª avaliação · aplicação' },
  25: { familia: 'D', nome: '2ª avaliação · inserção' },
  26: { familia: 'D', nome: '2ª avaliação · relatório ao município' },
  27: { familia: 'A', nome: '6ª formação', modalidade: 'remota', carga_horaria: 3 },
  28: { familia: 'B', nome: 'Feedback da 6ª formação' },
  29: { familia: 'A', nome: '7ª formação', modalidade: 'presencial', carga_horaria: 8 },
  30: { familia: 'B', nome: 'Feedback da 7ª formação' },
  31: { familia: 'A', nome: 'Atividade de estudo', modalidade: 'remota', carga_horaria: 4 },
  32: { familia: 'B', nome: 'Feedback da atividade de estudo' },
};

/** O nome de cada família, como a legenda "Famílias de registro" (i4 p08 a p11). */
export const ROTULO_FAMILIA: Readonly<Record<Familia, string>> = {
  A: 'Formação',
  B: 'Feedback da equipe técnica',
  C: 'Acompanhamento de sala',
  D: 'Avaliação',
  E: 'Articulação com a SME',
};

/** As formações do Indicador 3: as 8 da família A; a atividade de estudo (31) conta como formação (d3 p21). */
export const FORMACOES_NO_I3: ReadonlySet<number> = new Set([5, 7, 15, 17, 22, 27, 29, 31]);
/** As visitas do Indicador 3: só a visita dos acompanhamentos (12 e 19); compilação e relatório (13, 14, 20, 21) não contam. */
export const VISITAS_NO_I3: ReadonlySet<number> = new Set([12, 19]);

/** A formação de cada feedback (B): 5 dias úteis depois da formação imediatamente anterior (d3 p21: a 8 da 2ª, a 30 da 7ª). */
export const FORMACAO_DO_FEEDBACK: Readonly<Record<number, number>> = { 6: 5, 8: 7, 16: 15, 18: 17, 23: 22, 28: 27, 30: 29, 32: 31 };

/** As datas-âncora de um ano do plano (d3 p15), já com o 2º semestre. */
export interface AncorasDoAno {
  coordenador_informado: string;
  reuniao_alinhamento: string;
  inicio_em_sala: string;
  inicio_semestre: string;
}

/**
 * O plano de referência de um ano: a data de cada ação, em dias úteis com os feriados (D31), contada das datas-âncora.
 * Os prazos conhecidos vêm dos documentos: 1º contato 5 dias úteis depois de informado; articulação 5 depois do
 * alinhamento; feedback 5 depois da formação; 2ª formação 30 depois da 1ª; compilação 15 depois da visita; inserção 20
 * depois da aplicação. O resto é a "distribuição de referência" do d3 p21 (a 1ª formação 20 dias úteis depois do
 * alinhamento; as formações seguintes de 25 em 25), que o motor das ações (motor2) troca pelos prazos validados.
 */
export function planoDeReferencia(
  a: AncorasDoAno,
  prazos: Parametros['prazos_plano'] = PARAMETROS_PADRAO.prazos_plano,
  formato: 'virtual' | 'presencial' = 'virtual',
  primeiroContato: number = PARAMETROS_PADRAO.primeiro_contato_sme,
): { acao: number; data: string }[] {
  const mais = (data: string, dias: number): string => somarDiasUteisComFeriados(data, dias);
  const d: Record<number, string> = {};
  d[3] = mais(a.coordenador_informado, primeiroContato);
  d[4] = mais(a.reuniao_alinhamento, formato === 'virtual' ? prazos.articulacao_virtual : prazos.articulacao_presencial);
  d[5] = mais(a.reuniao_alinhamento, 20);
  d[7] = mais(d[5], prazos.segunda_formacao);
  d[15] = mais(d[7], 25);
  d[17] = mais(d[15], 25);
  d[9] = mais(a.inicio_em_sala, 15);
  d[10] = mais(d[9], prazos.insercao);
  d[11] = mais(d[10], 5);
  d[12] = mais(a.inicio_em_sala, 25);
  d[13] = mais(d[12], prazos.compilacao);
  d[14] = mais(d[13], 5);
  d[22] = mais(a.inicio_semestre, 5);
  d[27] = mais(d[22], 25);
  d[29] = mais(d[27], 25);
  d[31] = mais(d[29], 25);
  d[19] = mais(a.inicio_semestre, 20);
  d[20] = mais(d[19], prazos.compilacao);
  d[21] = mais(d[20], 5);
  d[24] = mais(a.inicio_semestre, 30);
  d[25] = mais(d[24], prazos.insercao);
  d[26] = mais(d[25], 5);
  for (const [feedback, formacao] of Object.entries(FORMACAO_DO_FEEDBACK)) d[Number(feedback)] = mais(d[formacao]!, prazos.feedback);
  return Object.keys(ACOES_DO_PLANO).map((n) => ({ acao: Number(n), data: d[Number(n)]! }));
}

// ---------------------------------------------------------------- as contas dos registros

/** O que as contas do coordenador leem (os campos de `DadosSemaforo`). */
export interface ColetasDoCoordenador {
  acoes_plano: readonly AcaoPlano[];
  registros: readonly RegistroAtividade[];
  cartoes: readonly CartaoEtapas[];
}

interface Indice {
  acoes: readonly AcaoPlano[];
  cartoes: readonly CartaoEtapas[];
  /** O dia em que cada ação (pelo id) foi feita: o registro (A, B, E) ou a etapa 1 do cartão (C, D). */
  feitaEm: Map<number, string>;
  /** As ações do Indicador 3 previstas em cada ciclo, por município: a chave é `município|ciclo`. */
  doIndicador3: Map<string, AcaoPlano[]>;
  /** As mesmas, de todos os municípios, por ciclo (a prévia do coordenador). */
  doCiclo: Map<Ciclo, AcaoPlano[]>;
}

const indices = new WeakMap<readonly RegistroAtividade[], Indice>();

/** Os ciclos em que a ação é prevista: o da data planejada e, reprogramada, o da nova data (D24). */
function ciclosDaAcao(a: AcaoPlano): Ciclo[] {
  const planejado = cicloDaData(a.data_planejada);
  if (a.reprogramada_para === undefined) return [planejado];
  const novo = cicloDaData(a.reprogramada_para);
  return novo === planejado ? [planejado] : [planejado, novo];
}

/** Monta uma vez por lista de registros (a demonstração pede as contas milhares de vezes). */
function indice(c: ColetasDoCoordenador): Indice {
  const guardado = indices.get(c.registros);
  if (guardado && guardado.acoes === c.acoes_plano && guardado.cartoes === c.cartoes) return guardado;
  const feitaEm = new Map<number, string>();
  const marcar = (acao: number, data: string): void => {
    const antes = feitaEm.get(acao);
    if (antes === undefined || data < antes) feitaEm.set(acao, data);
  };
  for (const r of c.registros) marcar(r.acao_plano, r.data);
  for (const k of c.cartoes) if (k.etapas[0].data !== null) marcar(k.acao_plano, k.etapas[0].data);
  const doIndicador3 = new Map<string, AcaoPlano[]>();
  const doCiclo = new Map<Ciclo, AcaoPlano[]>();
  const juntar = <K,>(mapa: Map<K, AcaoPlano[]>, chave: K, a: AcaoPlano): void => {
    const lista = mapa.get(chave);
    if (lista) lista.push(a);
    else mapa.set(chave, [a]);
  };
  for (const a of c.acoes_plano) {
    if (!FORMACOES_NO_I3.has(a.acao) && !VISITAS_NO_I3.has(a.acao)) continue;
    for (const ciclo of ciclosDaAcao(a)) {
      juntar(doIndicador3, `${a.municipio}|${ciclo}`, a);
      juntar(doCiclo, ciclo, a);
    }
  }
  const novo = { acoes: c.acoes_plano, cartoes: c.cartoes, feitaEm, doIndicador3, doCiclo };
  indices.set(c.registros, novo);
  return novo;
}

/** O dia em que a ação foi feita (registro ou etapa 1 do cartão); `null` = ainda não. */
export function feitaEm(c: ColetasDoCoordenador, acao: AcaoPlano): string | null {
  return indice(c).feitaEm.get(acao.id) ?? null;
}

export interface ContagemDoCronograma extends NumerosCronograma {
  /** As ações previstas no ciclo que não foram feitas até a data (o "Falta:" da 7.1 e o "Não realizado" da 7.3). */
  faltam: AcaoPlano[];
}

/** O dia da ação no ciclo: a nova data, se ela foi reprogramada para este ciclo; senão, a planejada. */
export function diaNoCiclo(a: AcaoPlano, ciclo: Ciclo): string {
  return a.reprogramada_para !== undefined && cicloDaData(a.reprogramada_para) === ciclo ? a.reprogramada_para : a.data_planejada;
}

function contar(ind: Indice, previstas: readonly AcaoPlano[], ciclo: Ciclo, ate: string, depoisDe: string | null): ContagemDoCronograma {
  const { fim } = periodoDoCiclo(ciclo);
  const limite = ate < fim ? ate : fim;
  // d3 p10: só conta a feita com a data dentro do ciclo. O começo é o dia seguinte ao fim do ciclo anterior: a data fora
  // de ciclo (de janeiro ao começo de março) entra no Ciclo 1 (`cicloDaData`).
  const desde = periodoDoCiclo(cicloAnterior(ciclo)).fim;
  const conta: ContagemDoCronograma = { formacoes_previstas: 0, formacoes_realizadas: 0, visitas_previstas: 0, visitas_realizadas: 0, faltam: [] };
  for (const a of previstas) {
    if (depoisDe !== null && diaNoCiclo(a, ciclo) <= depoisDe) continue;
    const dia = ind.feitaEm.get(a.id);
    const feita = dia !== undefined && dia > desde && dia <= limite;
    if (FORMACOES_NO_I3.has(a.acao)) {
      conta.formacoes_previstas++;
      if (feita) conta.formacoes_realizadas++;
    } else {
      conta.visitas_previstas++;
      if (feita) conta.visitas_realizadas++;
    }
    if (!feita) conta.faltam.push(a);
  }
  return conta;
}

/**
 * Formações e visitas do Indicador 3 previstas no ciclo e feitas até `ate` (e até o fim do ciclo), no município, de
 * um coordenador ou de todos. Prevista: a ação de formação (8, com a 31) ou de visita (12 e 19) com a data planejada no
 * ciclo, ou reprogramada para ele (D24). Feita no ciclo: o registro com data dentro do ciclo (a feita antes do começo não
 * conta nele); a reprogramada que só foi feita depois conta como não realizada no ciclo de antes. `depoisDe` conta só as previstas para depois dessa data
 * (as que a escuta ainda não confirmou).
 */
export function contarCronograma(
  c: ColetasDoCoordenador,
  municipio: number,
  ciclo: Ciclo,
  ate: string,
  coordenador: number | null = null,
  depoisDe: string | null = null,
): ContagemDoCronograma {
  const ind = indice(c);
  const previstas = (ind.doIndicador3.get(`${municipio}|${ciclo}`) ?? []).filter((a) => coordenador === null || a.coordenador === coordenador);
  return contar(ind, previstas, ciclo, ate, depoisDe);
}

/**
 * Tela 9, Z5 (coluna "Relatório"): o que os registros do coordenador trazem até a data da reunião de escuta, só das
 * formações e visitas previstas até ela. O município confirma ou corrige esses números; as previstas depois da reunião
 * entram pelos registros (`cronogramaDoMunicipio`), sem contar duas vezes.
 */
export function relatadoAteAReuniao(c: ColetasDoCoordenador, municipio: number, ciclo: Ciclo, data: string): NumerosCronograma {
  const ind = indice(c);
  const previstas = (ind.doIndicador3.get(`${municipio}|${ciclo}`) ?? []).filter((a) => diaNoCiclo(a, ciclo) <= data);
  const { faltam: _faltam, ...numeros } = contar(ind, previstas, ciclo, data, null);
  return numeros;
}

export interface PreviaDoIndicador3 extends ContagemDoCronograma {
  /** Realizadas ÷ previstas no ciclo inteiro, em %; nada previsto = `null`. A cor sai da faixa do I3 (90/70, D23). */
  percentual: number | null;
}

/**
 * A prévia do Indicador 3 "se o ciclo fechasse hoje" (d3 p10; 7.1 Z2): as feitas até hoje ÷ as previstas no ciclo
 * inteiro, recalculada a cada registro. Por município (7.1, 7.2 passo 3), por coordenador (cartão 2 da Tela 6) ou os
 * dois juntos.
 */
export function previaDoIndicador3(
  c: ColetasDoCoordenador,
  ciclo: Ciclo,
  hoje: string,
  { municipio, coordenador }: { municipio?: number; coordenador?: number },
): PreviaDoIndicador3 {
  const ind = indice(c);
  const todas = municipio === undefined ? (ind.doCiclo.get(ciclo) ?? []) : (ind.doIndicador3.get(`${municipio}|${ciclo}`) ?? []);
  const conta = contar(ind, coordenador === undefined ? todas : todas.filter((a) => a.coordenador === coordenador), ciclo, hoje, null);
  return { ...conta, percentual: percentualDe(conta) };
}

/** Realizadas ÷ previstas, em %; nada previsto = `null` (sem dado). */
export function percentualDe(n: NumerosCronograma): number | null {
  const previstas = n.formacoes_previstas + n.visitas_previstas;
  return previstas === 0 ? null : ((n.formacoes_realizadas + n.visitas_realizadas) / previstas) * 100;
}

/**
 * O relatório do ciclo do coordenador no município como o sistema o monta no último dia do ciclo (d3 p08; 7.3), em
 * rascunho: formações e visitas previstas e realizadas, a frequência (presentes ÷ inscritos das formações do ciclo), as
 * avaliações aplicadas (a etapa 1 dos cartões D feita no ciclo) e as ocorrências do município no ciclo.
 *
 * `doCiclo`: os registros e os cartões do coordenador no município com a data no ciclo e as ocorrências do município no
 * ciclo, já separados (o gerador monta centenas de relatórios e separa uma vez só). Sem ele, a conta separa aqui.
 */
export function montarRelatorioCiclo(
  c: ColetasDoCoordenador & { ocorrencias: readonly Ocorrencia[] },
  coordenador: number,
  municipio: number,
  ciclo: Ciclo,
  id: number,
  doCiclo?: { registros: readonly RegistroAtividade[]; cartoes: readonly CartaoEtapas[]; ocorrencias: readonly Ocorrencia[] },
): RelatorioCiclo {
  const { fim } = periodoDoCiclo(ciclo);
  const doPar = (x: { coordenador: number; municipio: number }): boolean => x.coordenador === coordenador && x.municipio === municipio;
  const separado = doCiclo ?? {
    registros: c.registros.filter((r) => doPar(r) && cicloDaData(r.data) === ciclo),
    cartoes: c.cartoes.filter((k) => doPar(k) && k.etapas[0].data !== null && cicloDaData(k.etapas[0].data) === ciclo),
    ocorrencias: c.ocorrencias.filter((o) => o.municipio === municipio && cicloDaData(o.data) === ciclo),
  };
  const formacoes = separado.registros.filter((r) => r.familia === 'A' && r.inscritos !== null);
  const inscritos = formacoes.reduce((s, r) => s + (r.inscritos ?? 0), 0);
  const presentes = formacoes.reduce((s, r) => s + (r.presentes ?? 0), 0);
  const { faltam: _faltam, ...numeros } = contarCronograma(c, municipio, ciclo, fim, coordenador);
  return {
    id,
    coordenador,
    municipio,
    ciclo,
    montado_em: fim,
    ...numeros,
    frequencia: inscritos === 0 ? null : (presentes / inscritos) * 100,
    avaliacoes: separado.cartoes.filter((k) => k.familia === 'D').length,
    ocorrencias: contarOcorrencias(separado.ocorrencias),
    justificativas: [],
    situacao: 'rascunho',
    enviado_em: null,
  };
}

/** A reunião de escuta, no que o Indicador 3 lê dela (`ReuniaoEscuta` em `dados.ts`). */
interface EscutaComCronograma {
  municipio: number;
  data: string;
  ata_em: string | null;
  /** Os números confirmados ou corrigidos com o município na reunião (Tela 9 Z5). */
  cronograma?: NumerosCronograma;
}

export interface CronogramaDoCiclo {
  /** O I3 em %; `null` = nada previsto no ciclo (sem dado). */
  valor: number | null;
  /** "Pendente" até o relatório do ciclo poder chegar (d3 p10). */
  pendente: boolean;
  /** De onde vem o número: o sistema mostra a origem (d3 p10). */
  origem: 'registros' | 'confirmado_na_escuta';
}

/**
 * O Indicador 3 do município no ciclo, com o que se sabia em `dataReferencia` (d3 p10 e p11): formações e visitas
 * realizadas ÷ previstas, somando os coordenadores do município, pela data dentro do ciclo.
 * - Vale o confirmado na escuta: a última reunião do ciclo com os números e a ata registrada até a data; as previstas
 *   para depois dela, até a data da conta, entram pelos registros. Com o confirmado, o número vale já no ciclo aberto,
 *   sem "Pendente", como no desenho da Tela 2 (i4 p03: "confirmado na escuta" no ciclo em vigor).
 * - Sem ele, "Pendente" durante o ciclo e, até o 5º dia útil depois do fim (`prazo_relatorio`), enquanto algum
 *   coordenador com formação ou visita prevista não enviou o relatório do ciclo.
 * - O reprogramado conta como não realizado no ciclo dele e entra no seguinte (D24).
 */
export function cronogramaDoMunicipio(
  c: ColetasDoCoordenador & { relatorios_ciclo: readonly RelatorioCiclo[]; reunioes?: readonly EscutaComCronograma[] },
  municipio: number,
  ciclo: Ciclo,
  dataReferencia: string,
  prazoRelatorio: string = periodoDoCiclo(ciclo).prazo_relatorio,
): CronogramaDoCiclo {
  const { fim } = periodoDoCiclo(ciclo);
  const previstas = indice(c).doIndicador3.get(`${municipio}|${ciclo}`) ?? [];
  const enviado = (coordenador: number): boolean =>
    c.relatorios_ciclo.some(
      (r) => r.coordenador === coordenador && r.municipio === municipio && r.ciclo === ciclo && r.situacao === 'enviado' && r.enviado_em !== null && r.enviado_em <= dataReferencia,
    );
  const pendente =
    previstas.length > 0 && (dataReferencia <= fim || (dataReferencia <= prazoRelatorio && previstas.some((a) => !enviado(a.coordenador))));
  const escuta = (c.reunioes ?? [])
    .filter((r) => r.municipio === municipio && r.cronograma !== undefined && r.ata_em !== null && r.ata_em <= dataReferencia && cicloDaData(r.data) === ciclo)
    .sort((a, b) => a.data.localeCompare(b.data))
    .at(-1);
  if (!escuta?.cronograma) return { valor: percentualDe(contarCronograma(c, municipio, ciclo, dataReferencia)), pendente, origem: 'registros' };
  // As previstas depois da reunião que já deviam ter acontecido: no ciclo aberto, só até a data da conta.
  const ind = indice(c);
  const devidas = previstas.filter((a) => diaNoCiclo(a, ciclo) > escuta.data && diaNoCiclo(a, ciclo) <= dataReferencia);
  const depois = contar(ind, devidas, ciclo, dataReferencia, null);
  const soma: NumerosCronograma = {
    formacoes_previstas: escuta.cronograma.formacoes_previstas + depois.formacoes_previstas,
    formacoes_realizadas: escuta.cronograma.formacoes_realizadas + depois.formacoes_realizadas,
    visitas_previstas: escuta.cronograma.visitas_previstas + depois.visitas_previstas,
    visitas_realizadas: escuta.cronograma.visitas_realizadas + depois.visitas_realizadas,
  };
  return { valor: percentualDe(soma), pendente: false, origem: 'confirmado_na_escuta' };
}
