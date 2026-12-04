/**
 * O calendário dos ciclos do Semáforo (PR B2 do plano de 02/12/2026; Desenho V3, p. 15 e 16): 4 ciclos de 75 dias por
 * ano, numa tabela. O id continua 'AAAA.N' (N de 1 a 4). Funções puras, sem relógio: a data chega como argumento.
 * `dados.ts` reexporta tudo daqui, para quem já importava de lá.
 */
import { formatarDia } from '../ica/componentes/estilos';
import { somarDiasUteisComFeriados } from './feriados';
import { PARAMETROS_PADRAO, type Parametros } from './parametros';
import { emDiaUtil, prazoDaPesquisa, somarDias, somarMeses } from './regras';
import type { Ciclo } from './tipos';

/** 4 ciclos de 75 dias por ano (Desenho V3, p. 15; a Tela 11 mostra estes dois números). */
export const CICLOS_POR_ANO = 4;
export const DIAS_DO_CICLO = 75;

/**
 * O calendário dos ciclos: o 1º dia do Ciclo 1 de cada ano; os outros 3 vêm em seguida, 75 dias cada. 2026 é o exemplo
 * da demonstração (D30, deduzido das telas 7.x: só o Ciclo 3, de 06/08 a 19/10, é fixado pelo desenho; o resto é conta
 * para trás). Ano fora da tabela: 09/03. Entre o fim do Ciclo 4 (no começo de janeiro) e o Ciclo 1 seguinte não há
 * ciclo: o registro desses dias entra no ciclo seguinte (`cicloDaData`).
 */
const INICIO_DO_CICLO_1: Readonly<Record<number, string>> = { 2025: '2025-03-10', 2026: '2026-03-09', 2027: '2027-03-08' };

export interface PeriodoCiclo {
  inicio: string;
  /** O 75º dia: o Ciclo 4 termina no começo de janeiro do ano seguinte. */
  fim: string;
  /** A gestora de referência manda o link no dia 43 do ciclo (no 1º dia útil a partir dele). */
  envio_pesquisa: string;
  /** Decisão 76: último dia para responder a pesquisa no prazo, 10 dias úteis depois do envio do link. */
  prazo_pesquisa: string;
  /**
   * O relatório do ciclo do coordenador vence no 5º dia útil depois do fim, contando os feriados nacionais e do Ceará
   * (D31). Até ele, o Indicador 3 fica "pendente".
   */
  prazo_relatorio: string;
  /**
   * Provisório, só para o relatório mensal antigo (sem tela desde o PR l1-coordenador, que trouxe a Tela 7.3; sai com o motor1): os meses (AAAA-MM)
   * cujo dia 15 cai no ciclo. Assim cada mês fica num ciclo só.
   */
  meses: string[];
}

function numeroDoCiclo(ciclo: Ciclo): [number, number] {
  const [ano, n] = ciclo.split('.').map(Number) as [number, number];
  return [ano, n];
}

/** Com os parâmetros padrão, o período de cada ciclo é calculado uma vez (o gerador pede milhares de vezes). */
const periodosPadrao = new Map<Ciclo, PeriodoCiclo>();

/** `p` muda só os prazos da pesquisa e do relatório (`p.dias_uteis_pesquisa`, `p.dia_util_do_relatorio`). */
export function periodoDoCiclo(ciclo: Ciclo, p: Parametros = PARAMETROS_PADRAO): PeriodoCiclo {
  if (p === PARAMETROS_PADRAO) {
    let periodo = periodosPadrao.get(ciclo);
    if (!periodo) periodosPadrao.set(ciclo, (periodo = calcularPeriodo(ciclo, p)));
    return periodo;
  }
  return calcularPeriodo(ciclo, p);
}

function calcularPeriodo(ciclo: Ciclo, p: Parametros): PeriodoCiclo {
  const [ano, n] = numeroDoCiclo(ciclo);
  const inicio = somarDias(INICIO_DO_CICLO_1[ano] ?? `${ano}-03-09`, (n - 1) * DIAS_DO_CICLO);
  const fim = somarDias(inicio, DIAS_DO_CICLO - 1);
  const envio = emDiaUtil(somarDias(inicio, 42));
  const meses: string[] = [];
  for (let mes = `${inicio.slice(0, 7)}-15`; mes <= fim; mes = somarMeses(mes, 1)) if (mes >= inicio) meses.push(mes.slice(0, 7));
  return {
    inicio,
    fim,
    envio_pesquisa: envio,
    prazo_pesquisa: prazoDaPesquisa(envio, p),
    prazo_relatorio: somarDiasUteisComFeriados(fim, p.dia_util_do_relatorio),
    meses,
  };
}

export function cicloAnterior(ciclo: Ciclo): Ciclo {
  const [ano, n] = numeroDoCiclo(ciclo);
  return n === 1 ? `${ano - 1}.${CICLOS_POR_ANO}` : `${ano}.${n - 1}`;
}

export function cicloSeguinte(ciclo: Ciclo): Ciclo {
  const [ano, n] = numeroDoCiclo(ciclo);
  return n === CICLOS_POR_ANO ? `${ano + 1}.1` : `${ano}.${n + 1}`;
}

/**
 * O ciclo de uma data (AAAA-MM-DD). A data fora de ciclo (de janeiro ao começo de março) vai para o ciclo seguinte, o
 * Ciclo 1 do ano (E-5, revisão de 03/12).
 */
export function cicloDaData(data: string): Ciclo {
  const ano = Number(data.slice(0, 4));
  const anterior = `${ano - 1}.${CICLOS_POR_ANO}`;
  if (data <= periodoDoCiclo(anterior).fim) return anterior;
  for (let n = CICLOS_POR_ANO; n > 1; n--) if (data >= periodoDoCiclo(`${ano}.${n}`).inicio) return `${ano}.${n}`;
  return `${ano}.1`;
}

/** O ciclo como o desenho escreve (V3, p. 12): '2026.4' → 'Ciclo 4 · 2026'. */
export function nomeDoCiclo(ciclo: Ciclo): string {
  const [ano, n] = ciclo.split('.');
  return `Ciclo ${n} · ${ano}`;
}

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** O mês por extenso: '2026-12' → 'dezembro'; com o ano, 'dezembro de 2026'. */
export function nomeDoMes(mes: string, comAno = false): string {
  const nome = MESES[Number(mes.slice(5, 7)) - 1] ?? mes;
  return comAno ? `${nome} de ${mes.slice(0, 4)}` : nome;
}

/**
 * As datas do ciclo, para mostrar junto do código: '2026.4' → '20/10/2026 a 02/01/2027'. Na tela, o código sozinho
 * confunde: no ICA, o mesmo formato 'AAAA.N' é semestre.
 */
export function datasDoCiclo(ciclo: Ciclo): string {
  const { inicio, fim } = periodoDoCiclo(ciclo);
  return `${formatarDia(inicio)} a ${formatarDia(fim)}`;
}
