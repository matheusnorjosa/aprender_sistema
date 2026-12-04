/**
 * Os feriados nacionais e do Ceará do ano, os mesmos de `backend/apps/core/services/business_calendar_service.py`
 * (sem os de Fortaleza): a lista da aba "Feriados" da Tela 11. A conta dos prazos ainda não os desconta (decisão 33);
 * os dias úteis com feriado entram com as tarefas do plano (PR F).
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
