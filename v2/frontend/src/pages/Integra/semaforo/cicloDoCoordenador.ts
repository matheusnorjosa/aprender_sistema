/**
 * O que as telas do coordenador (Interfaces v4, Telas 7.1 e 7.3, e as telas sem desenho "Resultados dos meus
 * municípios" e "Registros do ciclo") leem dos dados: o coordenador da demonstração, o dia do ciclo, as próximas ações,
 * os cartões em etapas, as pendências e os registros do ciclo. Funções puras, sem relógio: "hoje" chega como argumento.
 * As contas do Indicador 3 e do relatório do ciclo são as do motor1 (`coordenador.ts`); aqui só se escolhe e se ordena.
 */
import { cicloDaData, periodoDoCiclo } from './calendario';
import { ACOES_DO_PLANO, contarCronograma, FORMACOES_NO_I3, feitaEm, type ColetasDoCoordenador } from './coordenador';
import type { DadosSemaforo } from './dados';
import { ehDiaUtil } from './feriados';
import { PARAMETROS_PADRAO, type Parametros } from './parametros';
import { corCronograma, duasCasas, somarDias } from './regras';
import type { AcaoPlano, CartaoEtapas, Ciclo, Familia, RelatorioCiclo } from './tipos';

/**
 * Na demonstração, o coordenador das telas 7.x (a versão real usa quem entrou): o que tem o número de municípios mais
 * perto dos 3 do desenho (i4 p09 e p11); no empate, o de menor número.
 */
export function coordenadorDaDemonstracao(dados: Pick<DadosSemaforo, 'municipios'>): number {
  const municipios = new Map<number, number>();
  for (const m of dados.municipios) {
    for (const c of new Set(m.projetos.map((p) => p.coordenador))) if (c !== null) municipios.set(c, (municipios.get(c) ?? 0) + 1);
  }
  return [...municipios].sort(([a, x], [b, y]) => Math.abs(x - 3) - Math.abs(y - 3) || a - b)[0]?.[0] ?? 0;
}

/** Os municípios em que o coordenador tem projeto, pelo nome. */
export function municipiosDoCoordenador<M extends DadosSemaforo['municipios'][number]>(dados: { municipios: readonly M[] }, coordenador: number): M[] {
  return dados.municipios.filter((m) => m.projetos.some((p) => p.coordenador === coordenador)).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

/**
 * O município da Tela 7.0 no Mapa (i4 p08, "Novo município na sua carteira"): o do coordenador com o "coordenador
 * informado" mais recente (D27: na demonstração a data vem do gerador). Sem data-âncora, o primeiro dele.
 */
export function municipioNovoDaDemonstracao(dados: Pick<DadosSemaforo, 'municipios' | 'datas_ancora'>, coordenador: number): number | null {
  const ultima = dados.datas_ancora
    .filter((a) => a.coordenador === coordenador && a.tipo === 'coordenador_informado')
    .sort((a, b) => a.data.localeCompare(b.data))
    .at(-1);
  return ultima?.municipio ?? municipiosDoCoordenador(dados, coordenador)[0]?.id ?? null;
}

const UM_DIA = 86_400_000;
const dias = (de: string, ate: string): number => Math.round((Date.parse(ate) - Date.parse(de)) / UM_DIA);

/** 7.1 Z1: o dia de hoje no ciclo (1 a 75) e quantos dias faltam para o fim. */
export function diaDoCiclo(ciclo: Ciclo, hoje: string): { dia: number; total: number; faltam: number } {
  const { inicio, fim } = periodoDoCiclo(ciclo);
  const total = dias(inicio, fim) + 1;
  const dia = Math.min(total, Math.max(1, dias(inicio, hoje) + 1));
  return { dia, total, faltam: Math.max(0, dias(hoje, fim)) };
}

/** 7.3 Z1: os dias úteis (com os feriados, D31) depois de hoje até o prazo, contando o dia do prazo. */
export function diasUteisAte(hoje: string, prazo: string): number {
  let n = 0;
  for (let d = somarDias(hoje, 1); d <= prazo; d = somarDias(d, 1)) if (ehDiaUtil(d)) n++;
  return n;
}

/**
 * O nome curto da ação, como as telas escrevem a ação-mãe dos cartões e o "Falta:" da 7.1: "2º acompanhamento · visita"
 * → "2º acompanhamento"; "2ª avaliação · aplicação" → "2ª avaliação". A formação remota leva a modalidade ("4ª formação
 * remota"), como no desenho.
 */
export function nomeCurto(acao: Pick<AcaoPlano, 'acao' | 'modalidade'>): string {
  const base = nomeBase(acao.acao);
  return ACOES_DO_PLANO[acao.acao]?.familia === 'A' && acao.modalidade === 'remota' ? `${base} remota` : base;
}

/** O nome da ação sem a etapa-mãe: "2º acompanhamento · visita" → "2º acompanhamento" (7.3 Z4). */
export function nomeBase(numero: number): string {
  return (ACOES_DO_PLANO[numero]?.nome ?? `Ação ${numero}`).replace(/ · (visita|aplicação)$/, '');
}

const MODALIDADE = { presencial: 'presencial', hibrida: 'presencial ou híbrida', remota: 'remota' } as const;

/** O nome da ação na lista "Próximas ações" (7.1 Z3): "4ª formação · remota · 3 h/aula". */
export function nomeNaLista(acao: Pick<AcaoPlano, 'acao' | 'modalidade' | 'carga_horaria'>): string {
  const nome = ACOES_DO_PLANO[acao.acao]?.nome ?? `Ação ${acao.acao}`;
  if (acao.modalidade === undefined) return nome;
  return `${nome} · ${MODALIDADE[acao.modalidade]}${acao.carga_horaria === undefined ? '' : ` · ${acao.carga_horaria} h/aula`}`;
}

/**
 * O percentual como o desenho escreve ("67%"); com 2 casas (decisão 30) só quando o inteiro arredondado mudaria a cor
 * da faixa do Indicador 3 (89,6% não pode aparecer como "90%", que é verde).
 */
export function textoPercentual(valor: number, p: Parametros = PARAMETROS_PADRAO): string {
  const inteiro = Math.round(valor);
  return corCronograma(inteiro, p) === corCronograma(valor, p) ? `${inteiro}%` : `${duasCasas(valor)}%`;
}

/** O prazo que vale para a ação: a nova data, se ela foi reprogramada (D24); senão, o do plano. */
export const prazoDaAcao = (a: AcaoPlano): string => a.reprogramada_para ?? a.prazo;

/**
 * As etapas 2 dos cartões C e D (compilação e inserção) são de outra pessoa (formador, professor(a) da rede) e aparecem
 * nos cartões em etapas (Z4), não nas próximas ações do coordenador (Z3).
 */
const ETAPA_DE_OUTRA_PESSOA: ReadonlySet<number> = new Set([10, 13, 20, 25]);

/**
 * D19: o formador vê em "Meu ciclo" os cartões do acompanhamento de sala (C), que ele conduz com o coordenador (F-1 e
 * F-3). Se o dono decidir outra coisa, basta esta lista.
 */
export const FAMILIAS_DO_FORMADOR: readonly Familia[] = ['A', 'C'];

/**
 * D19 e T7.2-06: as ações que o formador conduz, e só elas: as formações do Indicador 3 e, do acompanhamento de sala, a
 * visita (12 e 19) e a compilação (13 e 20), que é a etapa dele. O relatório ao município (14 e 21) é do coordenador.
 */
export const ACOES_DO_FORMADOR: ReadonlySet<number> = new Set([...FORMACOES_NO_I3, 12, 13, 19, 20]);

/**
 * 7.1 Z3: as ações do Plano de Ação ainda não feitas no ciclo, do início ao fim dele, pela ordem do prazo (as dos ciclos
 * anteriores já foram justificadas no relatório daquele ciclo; as dos seguintes entram quando ele chegar). `acoes`
 * recorta por ação (o formador, D19): com ela, a etapa 2 de cada um aparece para quem a faz.
 */
export function proximasAcoes(c: Pick<DadosSemaforo, 'acoes_plano'>, coordenador: number, ciclo: Ciclo, acoes?: ReadonlySet<number>): AcaoPlano[] {
  const { inicio, fim } = periodoDoCiclo(ciclo);
  return c.acoes_plano
    .filter(
      (a) =>
        a.coordenador === coordenador &&
        a.situacao !== 'concluida' &&
        (acoes === undefined ? !ETAPA_DE_OUTRA_PESSOA.has(a.acao) : acoes.has(a.acao)) &&
        prazoDaAcao(a) >= inicio &&
        prazoDaAcao(a) <= fim,
    )
    .sort((a, b) => prazoDaAcao(a).localeCompare(prazoDaAcao(b)) || a.municipio - b.municipio || a.acao - b.acao);
}

export interface CartaoEmAndamento {
  cartao: CartaoEtapas;
  /** A ação-mãe (a visita ou a aplicação). */
  mae: AcaoPlano;
  /** A etapa de agora: 0, 1 ou 2 (a primeira ainda não feita). */
  atual: 0 | 1 | 2;
}

/**
 * 7.1 Z4: os cartões C e D do coordenador ainda abertos: a etapa 1 já feita, ou prevista até o fim do ciclo de hoje e
 * dentro dele.
 */
export function cartoesEmAndamento(c: Pick<DadosSemaforo, 'acoes_plano' | 'cartoes'>, coordenador: number, ciclo: Ciclo): CartaoEmAndamento[] {
  const { inicio, fim } = periodoDoCiclo(ciclo);
  const acoes = new Map(c.acoes_plano.map((a) => [a.id, a]));
  const lista: CartaoEmAndamento[] = [];
  for (const cartao of c.cartoes) {
    const mae = acoes.get(cartao.acao_plano);
    if (cartao.coordenador !== coordenador || !mae || cartao.etapas[2].data !== null) continue;
    const comecou = cartao.etapas[0].data !== null;
    if (!comecou && (prazoDaAcao(mae) < inicio || prazoDaAcao(mae) > fim)) continue;
    const atual = cartao.etapas.findIndex((e) => e.data === null) as 0 | 1 | 2;
    lista.push({ cartao, mae, atual });
  }
  return lista.sort((a, b) => prazoDaAcao(a.mae).localeCompare(prazoDaAcao(b.mae)));
}

/** O feedback (B) e a formação de que ele vem (d3 p15; a 8 conta da 2ª formação e a 30 da 7ª, F-9). */
const FORMACAO_DO_FEEDBACK: Readonly<Record<number, number>> = { 6: 5, 8: 7, 16: 15, 18: 17, 23: 22, 28: 27, 30: 29, 32: 31 };

export interface Pendencias {
  feedbacks: number;
  visitas: number;
  evidencias: number;
  justificativas: number;
}

/**
 * 7.1 Z5, só do ciclo: os feedbacks abertos (a formação já foi feita e o feedback não), as visitas atrasadas (ações 12
 * e 19), as evidências que faltam nos registros e as justificativas que faltam nos relatórios do ciclo não enviados.
 */
export function pendencias(c: ColetasDoCoordenador & Pick<DadosSemaforo, 'relatorios_ciclo'>, coordenador: number, ciclo: Ciclo): Pendencias {
  const { inicio, fim } = periodoDoCiclo(ciclo);
  const doCoordenador = c.acoes_plano.filter(
    (a) => a.coordenador === coordenador && a.situacao !== 'concluida' && prazoDaAcao(a) >= inicio && prazoDaAcao(a) <= fim,
  );
  // A formação do mesmo plano: a mais recente planejada até o feedback (a do ano passado não abre o feedback deste ano).
  const formacaoDo = (fb: AcaoPlano): AcaoPlano | undefined =>
    c.acoes_plano
      .filter((f) => f.coordenador === coordenador && f.municipio === fb.municipio && f.acao === FORMACAO_DO_FEEDBACK[fb.acao] && f.data_planejada <= fb.data_planejada)
      .sort((x, y) => x.data_planejada.localeCompare(y.data_planejada))
      .at(-1);
  const feedbacks = doCoordenador.filter((a) => {
    const formacao = a.familia === 'B' ? formacaoDo(a) : undefined;
    return formacao !== undefined && feitaEm(c, formacao) !== null;
  }).length;
  const visitas = doCoordenador.filter((a) => (a.acao === 12 || a.acao === 19) && a.situacao === 'atrasada').length;
  const evidencias = c.registros.filter((r) => r.coordenador === coordenador && r.evidencia === null && cicloDaData(r.data) === ciclo).length;
  const justificativas = c.relatorios_ciclo
    .filter((r) => r.coordenador === coordenador && r.situacao !== 'enviado')
    .reduce((soma, r) => soma + Math.max(0, contarCronograma(c, r.municipio, r.ciclo, periodoDoCiclo(r.ciclo).fim, coordenador).faltam.length - r.justificativas.length), 0);
  return { feedbacks, visitas, evidencias, justificativas };
}

export interface RegistroDoCiclo {
  /** Chave única na lista. */
  chave: string;
  data: string;
  familia: Familia;
  /** O número da ação no plano (3 a 32). */
  numero: number;
  /** O nome da ação (o da etapa, nos cartões). */
  acao: string;
  municipio: number;
  /** "foto da lista", "print da sala", "visita"; `null` = faltando. */
  evidencia: string | null;
  /** "26 de 30 presentes" na formação; `null` nas outras. */
  presentes: string | null;
  /** Conta no Indicador 3: a formação (A) e a visita (etapa 1 dos cartões C). */
  noIndicador3: boolean;
  /** Na visita: a compilação (etapa 2) já foi feita (7.3 Z4, "compilação concluída"). */
  compilacaoFeita?: boolean;
}

/**
 * Os registros do coordenador no ciclo, do mais novo ao mais antigo: os do dia (fichas A, B e E) e cada etapa feita dos
 * cartões C e D. É deles que o relatório do ciclo é montado (7.3 Z1, "a partir de N registros"; X-08).
 */
export function registrosDoCiclo(c: Pick<DadosSemaforo, 'registros' | 'cartoes'>, coordenador: number, ciclo: Ciclo): RegistroDoCiclo[] {
  const lista: RegistroDoCiclo[] = [];
  for (const r of c.registros) {
    if (r.coordenador !== coordenador || cicloDaData(r.data) !== ciclo) continue;
    lista.push({
      chave: `r${r.id}`,
      data: r.data,
      familia: r.familia,
      numero: r.acao,
      acao: nomeNaLista({ acao: r.acao, ...(r.familia === 'A' && r.modalidade !== null && { modalidade: r.modalidade }) }),
      municipio: r.municipio,
      evidencia: r.evidencia,
      presentes: r.inscritos === null || r.presentes === null ? null : `${r.presentes} de ${r.inscritos} presentes`,
      noIndicador3: r.familia === 'A',
    });
  }
  for (const k of c.cartoes) {
    if (k.coordenador !== coordenador) continue;
    for (const e of k.etapas) {
      if (e.data === null || cicloDaData(e.data) !== ciclo) continue;
      const visita = k.familia === 'C' && e.etapa === 1;
      lista.push({
        chave: `k${k.id}-${e.etapa}`,
        data: e.data,
        familia: k.familia,
        numero: e.acao,
        acao: ACOES_DO_PLANO[e.acao]?.nome ?? `Ação ${e.acao}`,
        municipio: k.municipio,
        evidencia: e.arquivo ?? (e.etapa === 1 ? (k.familia === 'C' ? 'visita' : 'aplicação') : null),
        presentes: null,
        noIndicador3: visita,
        ...(visita && { compilacaoFeita: k.etapas[1].data !== null }),
      });
    }
  }
  return lista.sort((a, b) => b.data.localeCompare(a.data) || a.chave.localeCompare(b.chave));
}

/** O relatório do coordenador no município e ciclo já gravado (enviado, reaberto ou rascunho), se houver. */
export function relatorioGravado(c: Pick<DadosSemaforo, 'relatorios_ciclo'>, coordenador: number, municipio: number, ciclo: Ciclo): RelatorioCiclo | undefined {
  return c.relatorios_ciclo.find((r) => r.coordenador === coordenador && r.municipio === municipio && r.ciclo === ciclo);
}
