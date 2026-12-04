/**
 * Os feriados nacionais e do Ceará do ano, os mesmos de `backend/apps/core/services/business_calendar_service.py`
 * (sem os de Fortaleza): a lista da aba "Feriados" da Tela 11. Os prazos das tarefas da cor (d3 p14, regra 1; motor2) e
 * os do ciclo (D31) os descontam (`somarDiasUteisComFeriados`).
 */
export interface Feriado {
  /** AAAA-MM-DD. */
  data: string;
  nome: string;
  abrangencia: 'Nacional' | 'Ceará';
}

/** Domingo de Páscoa (algoritmo de Meeus, o mesmo do backend). */
function pascoa(ano: number): Date {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(ano, mes - 1, dia));
}

const texto = (d: Date): string => d.toISOString().slice(0, 10);
const dePascoa = (p: Date, dias: number): string => texto(new Date(p.getTime() + dias * 86_400_000));

/** Os feriados do ano, em ordem de data. */
export function feriadosDoAno(ano: number): Feriado[] {
  const p = pascoa(ano);
  const fixo = (mes: number, dia: number): string => `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
  const lista: Feriado[] = [
    { data: fixo(1, 1), nome: 'Confraternização Universal', abrangencia: 'Nacional' },
    { data: dePascoa(p, -48), nome: 'Carnaval (segunda-feira)', abrangencia: 'Nacional' },
    { data: dePascoa(p, -47), nome: 'Carnaval (terça-feira)', abrangencia: 'Nacional' },
    { data: fixo(3, 19), nome: 'São José', abrangencia: 'Ceará' },
    { data: fixo(3, 25), nome: 'Data Magna do Ceará', abrangencia: 'Ceará' },
    { data: dePascoa(p, -2), nome: 'Paixão de Cristo', abrangencia: 'Nacional' },
    { data: fixo(4, 21), nome: 'Tiradentes', abrangencia: 'Nacional' },
    { data: fixo(5, 1), nome: 'Dia do Trabalho', abrangencia: 'Nacional' },
    { data: dePascoa(p, 60), nome: 'Corpus Christi', abrangencia: 'Nacional' },
    { data: fixo(9, 7), nome: 'Independência do Brasil', abrangencia: 'Nacional' },
    { data: fixo(10, 12), nome: 'Nossa Senhora Aparecida', abrangencia: 'Nacional' },
    { data: fixo(11, 2), nome: 'Finados', abrangencia: 'Nacional' },
    { data: fixo(11, 15), nome: 'Proclamação da República', abrangencia: 'Nacional' },
    { data: fixo(11, 20), nome: 'Dia da Consciência Negra', abrangencia: 'Nacional' },
    { data: fixo(12, 25), nome: 'Natal', abrangencia: 'Nacional' },
  ];
  return lista.sort((x, y) => x.data.localeCompare(y.data));
}

const doAno = new Map<number, Set<string>>();

/** De segunda a sexta e fora dos feriados nacionais e do Ceará. */
export function ehDiaUtil(data: string): boolean {
  const semana = new Date(`${data}T00:00:00Z`).getUTCDay();
  if (semana === 0 || semana === 6) return false;
  const ano = Number(data.slice(0, 4));
  let datas = doAno.get(ano);
  if (!datas) doAno.set(ano, (datas = new Set(feriadosDoAno(ano).map((f) => f.data))));
  return !datas.has(data);
}

/** Os dias úteis de cada ano, em ordem, e a posição de cada dia do ano entre eles (a conta pede milhares de vezes). */
const uteisDoAno = new Map<number, { uteis: string[]; antes: Map<string, number> }>();

function calendarioDoAno(ano: number): { uteis: string[]; antes: Map<string, number> } {
  let c = uteisDoAno.get(ano);
  if (c) return c;
  c = { uteis: [], antes: new Map() };
  for (let t = Date.UTC(ano, 0, 1); new Date(t).getUTCFullYear() === ano; t += 86_400_000) {
    const d = texto(new Date(t));
    // Quantos dias úteis do ano vêm antes deste dia (ele não conta).
    c.antes.set(d, c.uteis.length);
    if (ehDiaUtil(d)) c.uteis.push(d);
  }
  uteisDoAno.set(ano, c);
  return c;
}

/** O último dia útil antes de `data` (com os feriados): na segunda, a sexta. */
export function diaUtilAnterior(data: string): string {
  const dia = new Date(`${data}T00:00:00Z`);
  do dia.setUTCDate(dia.getUTCDate() - 1);
  while (!ehDiaUtil(dia.toISOString().slice(0, 10)));
  return dia.toISOString().slice(0, 10);
}

/** O próprio dia, se for dia útil; senão, o dia útil seguinte (com os feriados). */
export function emDiaUtilComFeriados(data: string): string {
  return ehDiaUtil(data) ? data : somarDiasUteisComFeriados(data, 1);
}

/**
 * Dias úteis com os feriados (D31): o prazo do relatório do ciclo (5º dia útil depois do fim, 19/10/2026 → 26/10) e o
 * "pendente" do Indicador 3. O dia de partida não conta.
 */
export function somarDiasUteisComFeriados(data: string, dias: number): string {
  let ano = Number(data.slice(0, 4));
  const { antes } = calendarioDoAno(ano);
  let { uteis } = calendarioDoAno(ano);
  // A posição do primeiro dia útil depois de `data`.
  let i = antes.get(data)! + (ehDiaUtil(data) ? 1 : 0) + dias - 1;
  while (i >= uteis.length) {
    i -= uteis.length;
    ({ uteis } = calendarioDoAno(++ano));
  }
  return uteis[i]!;
}
