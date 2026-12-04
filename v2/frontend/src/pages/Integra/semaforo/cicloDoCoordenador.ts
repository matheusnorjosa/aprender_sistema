/**
 * As contas das telas do coordenador (Interfaces v4, telas 7.1 e 7.3, e "Resultados dos meus municípios"), sem React.
 * Leem o grupo "Coordenador" do modelo de dados (`acoes_plano`, `registros`, `cartoes`, `relatorios_ciclo`) e as contas
 * do motor (`coordenador.ts`). DADOS SIMULADOS; funções puras, a data chega como argumento.
 */
import {
  ACOES_DO_PLANO,
  contarCronograma,
  feitaEm,
  FORMACAO_DO_FEEDBACK,
  FORMACOES_NO_I3,
  previaDoIndicador3,
  VISITAS_NO_I3,
  type PreviaDoIndicador3,
} from './coordenador';
import { cicloAnterior, cicloDaData, ETAPAS_DO_CARTAO, periodoDoCiclo, type DadosSemaforo, type MunicipioSemaforo } from './dados';
import { ehDiaUtil, somarDiasUteisComFeriados } from './feriados';
import { municipiosDoCoordenador } from './pedagogica';
import { somarDias } from './regras';
import type { AcaoPlano, CartaoEtapas, Ciclo, Familia, JustificativaNaoRealizado, RegistroAtividade, RelatorioCiclo, RespostaPesquisa } from './tipos';

/**
 * Na demonstração, o coordenador da porta é o que tem mais municípios (no empate, o de menor número), como na tela
 * antiga. Na versão real, é quem entrou.
 */
export function coordenadorDaDemonstracao(dados: Pick<DadosSemaforo, 'municipios'>): number {
  const municipios = new Map<number, number>();
  for (const m of dados.municipios) {
    for (const c of new Set(m.projetos.map((p) => p.coordenador))) {
      if (c !== null) municipios.set(c, (municipios.get(c) ?? 0) + 1);
    }
  }
  return [...municipios].sort(([a, x], [b, y]) => y - x || a - b)[0]?.[0] ?? 0;
}

/** O nome da ação como as telas 7.x escrevem: "4ª formação · remota · 3 h/aula" na formação; o nome do plano nas outras. */
export function nomeDaAcao(a: Pick<AcaoPlano, 'acao' | 'modalidade' | 'carga_horaria'>): string {
  const { nome } = ACOES_DO_PLANO[a.acao]!;
  if (a.modalidade === undefined) return nome;
  const modalidade = a.modalidade === 'hibrida' ? 'híbrida' : a.modalidade;
  return `${nome} · ${modalidade}${a.carga_horaria === undefined ? '' : ` · ${a.carga_horaria} h/aula`}`;
}

/** "2º acompanhamento · visita" → "2º acompanhamento": o nome do cartão em etapas (7.1 Z4). */
export function nomeDoCartao(acao: number): string {
  return ACOES_DO_PLANO[acao]!.nome.split(' · ')[0]!;
}

/** Quantos dias úteis (com os feriados) há depois de `de` até `ate`, contando `ate`; 0 se `ate` não vem depois. */
export function diasUteisEntre(de: string, ate: string): number {
  let n = 0;
  for (let d = somarDias(de, 1); d <= ate; d = somarDias(d, 1)) if (ehDiaUtil(d)) n++;
  return n;
}

// ---------------------------------------------------------------- Tela 7.1

export interface DiaDoCiclo {
  ciclo: Ciclo;
  inicio: string;
  fim: string;
  /** 1 a 75. */
  dia: number;
  total: number;
  /** Dias corridos até o fim, sem contar hoje. */
  faltam: number;
}

/** 7.1 Z1: onde estou no ciclo. */
export function diaDoCiclo(ciclo: Ciclo, hoje: string): DiaDoCiclo {
  const { inicio, fim } = periodoDoCiclo(ciclo);
  const dias = (a: string, b: string): number => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
  const total = dias(inicio, fim) + 1;
  const dia = Math.min(Math.max(dias(inicio, hoje) + 1, 1), total);
  return { ciclo, inicio, fim, dia, total, faltam: total - dia };
}

/** O fim do prazo de cada etapa do cartão C (7.1 Z4): a compilação vence 15 dias úteis depois da visita (d3 p15). */
export function prazoDaCompilacao(visita: string): string {
  return somarDiasUteisComFeriados(visita, 15);
}

export interface PreviaDoMunicipio {
  municipio: MunicipioSemaforo;
  previa: PreviaDoIndicador3;
}

/**
 * 7.1 Z2: a prévia do Indicador 3 de cada município do coordenador, se o ciclo fechasse hoje. Do menor percentual ao
 * maior (os que saíram do verde primeiro, como no i4 p09), sem prévia por último; no empate, pelo nome.
 */
export function previasDoCoordenador(dados: DadosSemaforo, coordenador: number, hoje: string): PreviaDoMunicipio[] {
  return municipiosDoCoordenador(dados, coordenador)
    .map((municipio) => ({
      municipio,
      previa: previaDoIndicador3(dados, dados.ciclo_atual, hoje, { municipio: municipio.id, coordenador }),
    }))
    .sort((a, b) => (a.previa.percentual ?? 101) - (b.previa.percentual ?? 101));
}

/** A ação foi feita: o registro, a etapa 1 do cartão, ou a situação que o motor das ações gravou. */
function feita(dados: DadosSemaforo, a: AcaoPlano): boolean {
  return a.situacao === 'concluida' || feitaEm(dados, a) !== null;
}

/**
 * A ação de que cada uma depende: o feedback (B) da formação dele (d3 p21) e as etapas 2 e 3 dos cartões C e D da etapa
 * anterior (a etapa seguinte só depois da anterior, T7.1-05).
 */
const DEPENDE_DE: ReadonlyMap<number, number> = new Map([
  ...Object.entries(FORMACAO_DO_FEEDBACK).map(([b, formacao]) => [Number(b), formacao] as const),
  ...Object.entries(ETAPAS_DO_CARTAO).flatMap(([mae, [segunda, terceira]]) => [[segunda, Number(mae)] as const, [terceira, segunda] as const]),
]);

/**
 * 7.1 Z3: as ações do plano do ano ainda não feitas, pela ordem do prazo (as atrasadas primeiro), sem as que esperam uma
 * ação não feita (`DEPENDE_DE`): o feedback da formação que não aconteceu não entra. Só o plano do ano do ciclo em
 * andamento: o do ano anterior fecha com ele. `familias` recorta as ações do formador (D19).
 */
export function proximasAcoes(dados: DadosSemaforo, coordenador: number, familias?: ReadonlySet<string>): AcaoPlano[] {
  const ano = dados.ciclo_atual.slice(0, 4);
  const doAno = dados.acoes_plano.filter((a) => a.coordenador === coordenador && a.data_planejada.startsWith(ano));
  const feitas = new Set(doAno.filter((a) => feita(dados, a)).map((a) => `${a.municipio}|${a.acao}`));
  const liberada = (a: AcaoPlano): boolean => {
    const antes = DEPENDE_DE.get(a.acao);
    return antes === undefined || feitas.has(`${a.municipio}|${antes}`);
  };
  return doAno
    .filter((a) => (!familias || familias.has(a.familia)) && !feitas.has(`${a.municipio}|${a.acao}`) && liberada(a))
    .sort((a, b) => a.prazo.localeCompare(b.prazo) || a.municipio - b.municipio || a.acao - b.acao);
}

export type EstadoDaEtapa = 'feita' | 'atual' | 'a_seguir';

/** 7.1 Z4: os cartões em andamento (etapa 1 feita e etapa 3 por fazer), do mais antigo ao mais novo. */
export function cartoesEmAndamento(dados: DadosSemaforo, coordenador: number, familias?: ReadonlySet<string>): CartaoEtapas[] {
  return dados.cartoes
    .filter((k) => k.coordenador === coordenador && k.etapas[0].data !== null && k.etapas[2].data === null && (!familias || familias.has(k.familia)))
    .sort((a, b) => (a.etapas[0].data ?? '').localeCompare(b.etapas[0].data ?? ''));
}

/** O estado de cada etapa do cartão: feita, a atual (a primeira por fazer) e as seguintes. */
export function estadosDasEtapas(k: CartaoEtapas): [EstadoDaEtapa, EstadoDaEtapa, EstadoDaEtapa] {
  const atual = k.etapas.findIndex((e) => e.data === null);
  return k.etapas.map((e, i) => (e.data !== null ? 'feita' : i === atual ? 'atual' : 'a_seguir')) as [EstadoDaEtapa, EstadoDaEtapa, EstadoDaEtapa];
}

export interface Pendencias {
  feedbacks: number;
  visitas_atrasadas: number;
  evidencias: number;
  justificativas: number;
}

/**
 * 7.1 Z5: os feedbacks (B) abertos (os da Z3: só os da formação que já aconteceu); as visitas (12 e 19) atrasadas; os
 * registros do ano sem evidência; e as justificativas que faltam no relatório do ciclo que espera o envio (`naoRealizadas`).
 */
export function pendencias(dados: DadosSemaforo, coordenador: number, naoRealizadas: number): Pendencias {
  const abertas = proximasAcoes(dados, coordenador);
  const ano = dados.ciclo_atual.slice(0, 4);
  return {
    feedbacks: abertas.filter((a) => a.familia === 'B').length,
    visitas_atrasadas: abertas.filter((a) => VISITAS_NO_I3.has(a.acao) && a.situacao === 'atrasada').length,
    evidencias: dados.registros.filter((r) => r.coordenador === coordenador && r.data.startsWith(ano) && r.evidencia === null).length,
    justificativas: naoRealizadas,
  };
}

// ---------------------------------------------------------------- Tela 7.3

/**
 * O ciclo do relatório que a 7.3 abre: o último ciclo fechado em que o sistema montou o relatório do coordenador. Sem
 * nenhum, `null` (a 7.3 diz quando abre).
 */
export function cicloDoRelatorio(dados: DadosSemaforo, coordenador: number): Ciclo | null {
  const ciclos = new Set(dados.relatorios_ciclo.filter((r) => r.coordenador === coordenador).map((r) => r.ciclo));
  for (let c = cicloAnterior(dados.ciclo_atual), i = 0; i < 8; c = cicloAnterior(c), i++) if (ciclos.has(c)) return c;
  return null;
}

/** Os relatórios do coordenador no ciclo, um por município, pelo nome do município. */
export function relatoriosDoCoordenador(dados: DadosSemaforo, coordenador: number, ciclo: Ciclo): { municipio: MunicipioSemaforo; relatorio: RelatorioCiclo }[] {
  return municipiosDoCoordenador(dados, coordenador).flatMap((municipio) => {
    const relatorio = dados.relatorios_ciclo.find((r) => r.coordenador === coordenador && r.municipio === municipio.id && r.ciclo === ciclo);
    return relatorio ? [{ municipio, relatorio }] : [];
  });
}

/** 7.3 Z3: as formações e visitas do Indicador 3 previstas no ciclo e não realizadas, por município e prazo. */
export function naoRealizadas(dados: DadosSemaforo, coordenador: number, ciclo: Ciclo): AcaoPlano[] {
  const { fim } = periodoDoCiclo(ciclo);
  return relatoriosDoCoordenador(dados, coordenador, ciclo)
    .flatMap(({ municipio }) => contarCronograma(dados, municipio.id, ciclo, fim, coordenador).faltam)
    .sort((a, b) => a.prazo.localeCompare(b.prazo));
}

/** Uma linha de "De onde vêm os números" e dos registros do ciclo (X-08): o registro do dia ou a visita do cartão. */
export interface Fonte {
  chave: string;
  data: string;
  familia: Familia;
  acao: number;
  municipio: number;
  /** "foto da lista", "print da sala", "visita"; `null` = evidência faltando. */
  evidencia: string | null;
  /** "26 de 30 presentes"; na visita, a etapa seguinte ("compilação concluída"). */
  detalhe: string;
}

function fonteDoRegistro(r: RegistroAtividade): Fonte {
  return {
    chave: `r${r.id}`,
    data: r.data,
    familia: r.familia,
    acao: r.acao,
    municipio: r.municipio,
    evidencia: r.evidencia,
    detalhe: r.presentes !== null && r.inscritos !== null ? `${r.presentes} de ${r.inscritos} presentes` : '',
  };
}

function fonteDoCartao(k: CartaoEtapas): Fonte {
  const [visita, segunda] = k.etapas;
  const nome = k.familia === 'C' ? 'compilação' : 'inserção';
  return {
    chave: `k${k.id}`,
    data: visita.data!,
    familia: k.familia,
    acao: visita.acao,
    municipio: k.municipio,
    evidencia: k.familia === 'C' ? 'visita' : 'aplicação',
    detalhe: segunda.data !== null ? `${nome} concluída` : `${nome} a fazer`,
  };
}

/** Os registros do coordenador com a data no ciclo (fichas A, B e E e a etapa 1 dos cartões C e D), do mais novo ao mais antigo. */
export function registrosDoCiclo(dados: DadosSemaforo, coordenador: number, ciclo: Ciclo): Fonte[] {
  const doCiclo = (data: string | null): boolean => data !== null && cicloDaData(data) === ciclo;
  return [
    ...dados.registros.filter((r) => r.coordenador === coordenador && doCiclo(r.data)).map(fonteDoRegistro),
    ...dados.cartoes.filter((k) => k.coordenador === coordenador && doCiclo(k.etapas[0].data)).map(fonteDoCartao),
  ].sort((a, b) => b.data.localeCompare(a.data) || a.chave.localeCompare(b.chave));
}

/** 7.3 Z4: as fontes dos números do Indicador 3 (as formações e as visitas que contam), do mais novo ao mais antigo. */
export function fontesDoIndicador3(fontes: readonly Fonte[]): Fonte[] {
  return fontes.filter((f) => FORMACOES_NO_I3.has(f.acao) || VISITAS_NO_I3.has(f.acao));
}

/**
 * 7.3 Z4: três linhas que mostram as duas origens do Indicador 3, como no desenho: as 2 formações (A) mais recentes e a
 * visita (C) mais recente; faltando uma família, as outras fontes completam, da mais nova à mais antiga.
 */
export function fontesDoResumo(fontes: readonly Fonte[]): Fonte[] {
  const doI3 = fontesDoIndicador3(fontes);
  const escolhidas = [...doI3.filter((f) => f.familia === 'A').slice(0, 2), ...doI3.filter((f) => f.familia === 'C').slice(0, 1)];
  return [...escolhidas, ...doI3.filter((f) => !escolhidas.includes(f))].slice(0, 3);
}

/** A frequência do ciclo (presentes ÷ inscritos das formações), em %; sem formação com inscritos, `null`. */
export function frequenciaDoCiclo(dados: DadosSemaforo, coordenador: number, ciclo: Ciclo): number | null {
  const formacoes = dados.registros.filter((r) => r.coordenador === coordenador && r.familia === 'A' && r.inscritos !== null && cicloDaData(r.data) === ciclo);
  const inscritos = formacoes.reduce((s, r) => s + (r.inscritos ?? 0), 0);
  const presentes = formacoes.reduce((s, r) => s + (r.presentes ?? 0), 0);
  return inscritos === 0 ? null : (presentes / inscritos) * 100;
}

const dia = (data: string): string => data.split('-').reverse().join('/');

/**
 * N58: o que impede o envio do relatório do ciclo. A nova data (D24) vem depois do fim do ciclo e não antes de hoje: a
 * ação reprogramada para um dia que já passou nasceria atrasada.
 */
export function errosDoRelatorioDoCiclo(ciclo: Ciclo, justificativas: readonly JustificativaNaoRealizado[], hoje: string): string[] {
  const { fim } = periodoDoCiclo(ciclo);
  const erros: string[] = [];
  if (hoje <= fim) erros.push(`O relatório do ciclo só abre para conferência depois do fim do ciclo (${dia(fim)}).`);
  if (justificativas.some((j) => j.texto.trim() === '')) erros.push('Escreva a justificativa de cada atividade não realizada.');
  if (justificativas.some((j) => j.nova_data !== null && j.nova_data <= fim)) erros.push(`A nova data precisa ser depois do fim do ciclo (${dia(fim)}).`);
  if (justificativas.some((j) => j.nova_data !== null && j.nova_data > fim && j.nova_data < hoje)) erros.push(`A nova data não pode ser antes de hoje (${dia(hoje)}).`);
  return erros;
}

/** O prazo do relatório em dias úteis a partir de hoje (o selo "faltam N dias úteis"); `null` = vencido. */
export function diasUteisParaOPrazo(prazo: string, hoje: string): number | null {
  return hoje > prazo ? null : diasUteisEntre(hoje, prazo);
}

// ---------------------------------------------------------------- Resultados dos meus municípios

/** Pergunta 20 do plano: o agregado só aparece com 3 respostas ou mais, para ninguém adivinhar quem respondeu. */
export const MINIMO_DE_RESPOSTAS = 3;

/** Os 6 itens da pesquisa com os rótulos exatos da antiga v3 p08 Z3, na ordem do PDF. */
export const ITENS_DO_RESULTADO = [
  'Cumprimento do cronograma',
  'Qualidade das formações',
  'Presença e comunicação',
  'Apoio nas avaliações',
  'Uso das coleções',
  'Avanço nas aprendizagens',
] as const;

export interface ResultadoDaPesquisa {
  ciclo: Ciclo;
  respostas: number;
  /** A média de cada item, de 1 a 4; `null` com menos de 3 respostas. */
  itens: number[] | null;
  nps: number | null;
}

/**
 * X-05: o resultado juntado da pesquisa nos municípios do coordenador, no último ciclo com o prazo da pesquisa
 * encerrado (as respostas no prazo). Sem o momento reservado e sem quem respondeu; com menos de 3 respostas, nada.
 */
export function resultadoDaPesquisa(dados: DadosSemaforo, coordenador: number): ResultadoDaPesquisa | null {
  const hoje = dados.data_referencia;
  const ciclo = [...dados.ciclos].reverse().find((c) => periodoDoCiclo(c).prazo_pesquisa < hoje);
  if (ciclo === undefined) return null;
  // Só os municípios em que ele já estava no ciclo: o projeto que chegou depois (`desde`) não traz as respostas de antes.
  const meus = new Set(
    municipiosDoCoordenador(dados, coordenador)
      .filter((m) => m.projetos.some((p) => p.coordenador === coordenador && (p.desde === undefined || p.desde <= ciclo)))
      .map((m) => m.id),
  );
  const respostas: RespostaPesquisa[] = dados.respostas.filter((r) => r.ciclo === ciclo && r.no_prazo && meus.has(r.municipio));
  if (respostas.length < MINIMO_DE_RESPOSTAS) return { ciclo, respostas: respostas.length, itens: null, nps: null };
  const media = (ns: readonly number[]): number => ns.reduce((s, n) => s + n, 0) / ns.length;
  return {
    ciclo,
    respostas: respostas.length,
    itens: ITENS_DO_RESULTADO.map((_, i) => media(respostas.map((r) => r.itens[i] ?? 0))),
    nps: media(respostas.map((r) => r.nps)),
  };
}
