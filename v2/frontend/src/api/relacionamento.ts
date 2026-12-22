/**
 * API Client - Relacionamento: demandas dos municípios e categorias (1ª entrega, decisões de 16/12/2026).
 *
 * Leitura: policy `access_demandas_municipio`; escrita: `manage_demandas_municipio`. Quem só lê não recebe
 * `contato_nome` nem `observacao_interna`. Espelha `apps/core/serializers/relacionamento.py`.
 */
import { buildUrl, fetchAPI, type QueryParams } from './config';
import { unwrapList } from './unwrapList';
import type { ID, ISODate, ISODateTime, MunicipioOption, PaginatedResponse } from '../types';

export type CanalDemanda = 'WHATSAPP' | 'EMAIL' | 'TELEFONE' | 'VISITA';
export type TipoDemanda = 'SATISFACAO' | 'INSATISFACAO' | 'PEDIDO_EXTRA' | 'DUVIDA';
export type SituacaoDemanda = 'ABERTA' | 'EM_ANDAMENTO' | 'AGUARDANDO_AREA' | 'CONCLUIDA';
export type AreaDemanda = 'PEDAGOGICO' | 'LOGISTICA' | 'GALPAO' | 'SUPORTE' | 'COMERCIAL' | 'FINANCEIRO' | 'DAT';
export type OrigemDemanda = 'RELACIONAMENTO' | 'COMERCIAL' | 'COORDENADOR' | 'GESTORA' | 'ESCUTA';

type Opcoes<V extends string> = ReadonlyArray<{ value: V; label: string }>;

/** Rótulos de tela, na ordem em que aparecem. */
export const CANAIS: Opcoes<CanalDemanda> = [
  { value: 'WHATSAPP', label: 'WhatsApp' },
  { value: 'EMAIL', label: 'E-mail' },
  { value: 'TELEFONE', label: 'Telefone' },
  { value: 'VISITA', label: 'Visita' },
];

export const TIPOS_DEMANDA: Opcoes<TipoDemanda> = [
  { value: 'SATISFACAO', label: 'Satisfação' },
  { value: 'INSATISFACAO', label: 'Insatisfação' },
  { value: 'PEDIDO_EXTRA', label: 'Pedido extra' },
  { value: 'DUVIDA', label: 'Dúvida' },
];

export const SITUACOES: Opcoes<SituacaoDemanda> = [
  { value: 'ABERTA', label: 'Aberta' },
  { value: 'EM_ANDAMENTO', label: 'Em andamento' },
  { value: 'AGUARDANDO_AREA', label: 'Aguardando outra área' },
  { value: 'CONCLUIDA', label: 'Concluída' },
];

export const AREAS: Opcoes<AreaDemanda> = [
  { value: 'PEDAGOGICO', label: 'Pedagógico' },
  { value: 'LOGISTICA', label: 'Logística' },
  { value: 'GALPAO', label: 'Galpão' },
  { value: 'SUPORTE', label: 'Suporte' },
  { value: 'COMERCIAL', label: 'Comercial' },
  { value: 'FINANCEIRO', label: 'Financeiro' },
  { value: 'DAT', label: 'DAT' },
];

export const ORIGENS: Opcoes<OrigemDemanda> = [
  { value: 'RELACIONAMENTO', label: 'Relacionamento' },
  { value: 'COMERCIAL', label: 'Comercial' },
  { value: 'COORDENADOR', label: 'Coordenador' },
  { value: 'GESTORA', label: 'Gestora' },
  { value: 'ESCUTA', label: 'Escuta' },
];

export function rotuloDe<V extends string>(opcoes: Opcoes<V>, valor: V): string {
  return opcoes.find((o) => o.value === valor)?.label ?? valor;
}

/** Limites do modelo (o servidor é quem recusa). */
export const DESCRICAO_MAX = 2000;
export const CONTATO_MAX = 120;
export const OBSERVACAO_MAX = 1000;
export const ENCAMINHAMENTO_MAX = 2000;
export const NOME_CATEGORIA_MAX = 80;

/** Campos que a pessoa preenche: criação e correção. `origem` e quem registrou são do servidor. */
export interface DemandaPayload {
  municipio: ID;
  colecao: ID | null;
  data_contato: ISODate;
  canal: CanalDemanda;
  tipo: TipoDemanda;
  categoria: ID;
  descricao: string;
  prazo: ISODate | null;
  areas: AreaDemanda[];
  contato_cargo: string;
  contato_nome: string;
  observacao_interna: string;
}

export interface Demanda extends Omit<DemandaPayload, 'categoria' | 'contato_nome' | 'observacao_interna'> {
  id: ID;
  /** "Município · UF". */
  municipio_rotulo: string;
  colecao_nome: string | null;
  categoria: ID | null;
  categoria_nome: string | null;
  situacao: SituacaoDemanda;
  origem: OrigemDemanda;
  /** Nome de quem registrou (nunca CPF ou login); "Usuário removido" se a conta saiu. */
  registrada_por: string;
  /** Só chega para quem escreve. */
  contato_nome?: string;
  observacao_interna?: string;
}

export interface Encaminhamento {
  id: ID;
  texto: string;
  autor: string;
  criado_em: ISODateTime;
}

export interface DemandaDetalhe extends Demanda {
  encaminhamentos: Encaminhamento[];
}

export interface ResumoDemandas {
  em_aberto: number;
  prazo_vencido: number;
  insatisfacoes_em_aberto: number;
  concluidas_30_dias: number;
}

/** Contagem de um tipo (ou do total) no mês do relatório e no anterior. */
export interface ContagemDoTipo {
  total: number;
  total_mes_anterior: number;
}

/**
 * Relatório mensal: só contagens, sem texto nem pessoa. Agrupa pela data do contato (não há data de
 * conclusão). `mes` e `mes_anterior` vêm em AAAA-MM.
 */
export interface RelatorioMensal extends ContagemDoTipo {
  mes: string;
  mes_anterior: string;
  por_tipo: Record<TipoDemanda, ContagemDoTipo>;
  /** `categoria_id` é nulo na linha "Sem categoria". Inclui a que só teve demanda no mês anterior (total 0). */
  por_categoria: Array<{ categoria_id: ID | null; nome: string; total: number; total_mes_anterior: number }>;
  por_colecao: Array<{ colecao_id: ID; nome: string; total: number; insatisfacoes: number }>;
  /** Os 8 com mais demandas no mês. */
  por_municipio: Array<{ municipio_id: ID; rotulo: string; total: number; insatisfacoes: number }>;
  /** Cada área da demanda conta uma vez: a soma pode passar do total. */
  por_area: Array<{ area: AreaDemanda; total: number }>;
}

export interface CompraDoMunicipio {
  /** `null` = "Sem ano". */
  ano_uso: number | null;
  data_compra: ISODate | null;
  colecao: string | null;
  projeto: string;
  /** O produto cadastrado ou, se não estiver, a descrição escrita na compra. */
  produto: string;
  /** Rótulo ("Primeira compra"). */
  tipo_compra: string | null;
  tipo: 'Aluno' | 'Professor' | null;
  quantidade: number;
}

export interface CompraPorAno {
  ano: number | null;
  itens: number;
  quantidade: number;
}

export interface FormacaoDoMunicipio {
  ano: number | null;
  projeto: string;
  numero_formacao: number;
  /** `null` = "não agendada". */
  data_formacao: ISODate | null;
  status: 'agendada' | 'realizada' | 'cancelada' | 'reagendada';
  realizada: boolean;
  modalidade: 'presencial' | 'online';
  carga_horaria: string;
  formador_nome: string;
}

export interface FormacaoPorAno {
  ano: number | null;
  /** As que têm data. */
  previstas: number;
  realizadas: number;
}

export interface EventoDoMunicipio {
  id: ID;
  inicio: ISODateTime;
  fim: ISODateTime;
  titulo: string;
  tipo_evento: string;
  projetos: string | null;
  coordenador: string;
  formadores: string[];
  /** Registro antigo (até a virada): pode estar incompleto. */
  historico_marcado: boolean;
}

export type TipoDoItemDoTempo = 'demanda' | 'compra' | 'formacao' | 'evento' | 'visita';

export interface ItemDaLinhaDoTempo {
  /** O id da demanda, da visita...: único só dentro do tipo. */
  id: ID;
  data: ISODate;
  tipo: TipoDoItemDoTempo;
  titulo: string;
}

/** Tudo do município (18/12/2026): quem lê as demandas lê também compras, formações e eventos. */
export interface HistoricoMunicipio {
  municipio: { id: ID; nome: string; uf: string; ativo: boolean };
  /** Sem `contato_nome` nem `observacao_interna` para quem só lê. */
  demandas: Demanda[];
  compras: CompraDoMunicipio[];
  compras_por_ano: CompraPorAno[];
  formacoes: FormacaoDoMunicipio[];
  formacoes_por_ano: FormacaoPorAno[];
  eventos: EventoDoMunicipio[];
  linha_do_tempo: ItemDaLinhaDoTempo[];
}

export interface CategoriaDemanda {
  id: ID;
  nome: string;
  ativa: boolean;
  total_demandas?: number;
}

export interface DemandaFiltros {
  q?: string | undefined;
  categoria?: ID | undefined;
  tipo?: TipoDemanda | undefined;
  situacao?: SituacaoDemanda | undefined;
  colecao?: ID | undefined;
  /** AAAA-MM. */
  mes?: string | undefined;
  /** Em aberto e com o prazo passado, como o indicador "Prazo vencido". */
  vencida?: true | undefined;
  page?: number;
  page_size?: number;
}

const DEMANDAS = '/relacionamento/demandas/';
const CATEGORIAS = '/relacionamento/categorias/';

export async function listDemandas(filtros: DemandaFiltros = {}): Promise<PaginatedResponse<Demanda>> {
  return fetchAPI(buildUrl(DEMANDAS, filtros as QueryParams));
}

export async function getResumoDemandas(): Promise<ResumoDemandas> {
  return fetchAPI(`${DEMANDAS}resumo/`);
}

/** `mes` em AAAA-MM. */
export async function getRelatorioMensal(mes: string): Promise<RelatorioMensal> {
  return fetchAPI(buildUrl(`${DEMANDAS}relatorio/`, { mes }));
}

/** Os municípios da busca: só os que têm compra ou alguma demanda (21/12/2026); o inativo também vem. */
export async function getMunicipiosDoRelacionamento(): Promise<MunicipioOption[]> {
  return fetchAPI('/relacionamento/municipios/');
}

export async function getHistoricoMunicipio(id: ID): Promise<HistoricoMunicipio> {
  return fetchAPI(`/relacionamento/municipios/${id}/`);
}

export async function getDemanda(id: ID): Promise<DemandaDetalhe> {
  return fetchAPI(`${DEMANDAS}${id}/`);
}

export async function criarDemanda(payload: DemandaPayload): Promise<Demanda> {
  return fetchAPI(DEMANDAS, { method: 'POST', body: JSON.stringify(payload) });
}

/** Correção (os campos da criação) ou só `{ situacao }`. */
export async function atualizarDemanda(
  id: ID,
  dados: DemandaPayload | { situacao: SituacaoDemanda },
): Promise<Demanda> {
  return fetchAPI(`${DEMANDAS}${id}/`, { method: 'PATCH', body: JSON.stringify(dados) });
}

export async function registrarEncaminhamento(id: ID, texto: string): Promise<unknown> {
  return fetchAPI(`${DEMANDAS}${id}/encaminhamentos/`, { method: 'POST', body: JSON.stringify({ texto }) });
}

export async function listCategorias(): Promise<CategoriaDemanda[]> {
  return unwrapList(await fetchAPI<CategoriaDemanda[] | PaginatedResponse<CategoriaDemanda>>(CATEGORIAS));
}

export async function criarCategoria(nome: string): Promise<CategoriaDemanda> {
  return fetchAPI(CATEGORIAS, { method: 'POST', body: JSON.stringify({ nome, ativa: true }) });
}

export async function atualizarCategoria(
  id: ID,
  dados: { nome: string } | { ativa: boolean },
): Promise<CategoriaDemanda> {
  return fetchAPI(`${CATEGORIAS}${id}/`, { method: 'PATCH', body: JSON.stringify(dados) });
}

// ---------------------------------------------------------------------------------------------------
// Expedição Aprender (21/12/2026): as visitas de municípios à Aprender. Mesmas policies das demandas.
// ---------------------------------------------------------------------------------------------------

/** Sai das etapas e da suspensão, no servidor. */
export type SituacaoDaVisita = 'EM_PREPARACAO' | 'ADIADA' | 'CANCELADA' | 'REALIZADA' | 'CONCLUIDA';
export type Suspensao = '' | 'ADIADA' | 'CANCELADA';
export type ResultadoDaVisita = 'FECHADO' | 'EM_NEGOCIACAO' | 'NAO_FECHOU';
export type Transporte = 'RODOVIARIO' | 'AEREO';

export const SITUACOES_DA_VISITA: Opcoes<SituacaoDaVisita> = [
  { value: 'EM_PREPARACAO', label: 'Em preparação' },
  { value: 'REALIZADA', label: 'Realizada, falta o relatório' },
  { value: 'CONCLUIDA', label: 'Concluída' },
  { value: 'ADIADA', label: 'Adiada' },
  { value: 'CANCELADA', label: 'Cancelada' },
];

export const RESULTADOS: Opcoes<ResultadoDaVisita> = [
  { value: 'FECHADO', label: 'Fechado' },
  { value: 'EM_NEGOCIACAO', label: 'Em negociação' },
  { value: 'NAO_FECHOU', label: 'Não fechou' },
];

export const TRANSPORTES: Opcoes<Transporte> = [
  { value: 'RODOVIARIO', label: 'Rodoviário' },
  { value: 'AEREO', label: 'Aéreo' },
];

export const TOTAL_DE_ETAPAS = 10;
/** A visita em si: concluída, abre o resultado dos municípios. */
export const ETAPA_VISITA = 9;
export const ETAPA_RELATORIO = 10;
export const RELATORIO_MAX = 5000;

export interface MunicipioDaVisita {
  municipio: ID;
  /** "Município · UF". */
  rotulo: string;
  resultado: ResultadoDaVisita | '';
  /** O dia do contrato, só no "Fechado". */
  resultado_em: ISODate | null;
}

export interface VisitantePayload {
  nome: string;
  cargo: string;
  funcao: string;
  municipio: ID;
  transporte: Transporte | '';
}

/** O nome só chega para quem escreve; um ano depois da visita ele é apagado (vem vazio). */
export type Visitante = Omit<VisitantePayload, 'nome'> & { nome?: string };

export interface EtapaDaVisita {
  numero: number;
  titulo: string;
  responsavel: string;
  concluida_em: ISODate | null;
}

export interface Visita {
  id: ID;
  parceiro: string;
  /** `null` = "a combinar". */
  data: ISODate | null;
  situacao: SituacaoDaVisita;
  /** A primeira pendente; `null` com todas concluídas. */
  etapa_atual: number | null;
  municipios: MunicipioDaVisita[];
  total_visitantes: number;
}

export interface VisitaDetalhe extends Visita {
  colecoes: Array<{ id: ID; nome: string }>;
  visitantes: Visitante[];
  etapas: EtapaDaVisita[];
  relatorio: string;
  registrada_por: string;
  created_at: ISODateTime;
}

export interface VisitaPayload {
  parceiro: string;
  data: ISODate | null;
  colecoes: ID[];
  municipios: ID[];
}

/** `visitantes` vai sempre inteira. */
export type CorrecaoDaVisita = Partial<
  VisitaPayload & { visitantes: VisitantePayload[]; suspensao: Suspensao; relatorio: string }
>;

export interface ContagemDoBoletim {
  municipios: number;
  /** Em até um ano da visita. */
  fechados: number;
  fechados_depois: number;
  em_negociacao: number;
  nao_fecharam: number;
  sem_resultado: number;
  /** % de fechados em até um ano; `null` sem município. */
  conversao: number | null;
}

export interface BoletimDasVisitas {
  ano: number;
  total: ContagemDoBoletim & { visitas: number };
  visitas: Array<ContagemDoBoletim & { id: ID; parceiro: string; data: ISODate; apuracao_ate: ISODate }>;
}

const EXPEDICOES = '/relacionamento/expedicoes/';

export async function listVisitas(): Promise<Visita[]> {
  return fetchAPI(EXPEDICOES);
}

export async function getVisita(id: ID): Promise<VisitaDetalhe> {
  return fetchAPI(`${EXPEDICOES}${id}/`);
}

/** Os nomes de parceiro já usados, para sugerir. */
export async function getParceirosDasVisitas(): Promise<string[]> {
  return fetchAPI(`${EXPEDICOES}parceiros/`);
}

export async function getBoletimDasVisitas(ano: number): Promise<BoletimDasVisitas> {
  return fetchAPI(buildUrl(`${EXPEDICOES}boletim/`, { ano }));
}

export async function criarVisita(payload: VisitaPayload): Promise<VisitaDetalhe> {
  return fetchAPI(EXPEDICOES, { method: 'POST', body: JSON.stringify(payload) });
}

export async function atualizarVisita(id: ID, dados: CorrecaoDaVisita): Promise<VisitaDetalhe> {
  return fetchAPI(`${EXPEDICOES}${id}/`, { method: 'PATCH', body: JSON.stringify(dados) });
}

/** Conclui a etapa no dia informado, ou a reabre (`null`). */
export async function marcarEtapa(id: ID, numero: number, concluida_em: ISODate | null): Promise<VisitaDetalhe> {
  return fetchAPI(`${EXPEDICOES}${id}/etapa/`, { method: 'POST', body: JSON.stringify({ numero, concluida_em }) });
}

export async function marcarResultado(
  id: ID,
  dados: { municipio: ID; resultado: ResultadoDaVisita | ''; resultado_em: ISODate | null },
): Promise<VisitaDetalhe> {
  return fetchAPI(`${EXPEDICOES}${id}/resultado/`, { method: 'POST', body: JSON.stringify(dados) });
}
