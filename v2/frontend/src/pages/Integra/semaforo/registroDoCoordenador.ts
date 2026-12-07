/**
 * O registro do coordenador e do formador (Interfaces v4, telas 7.0 e 7.2; Desenho V3, p. 7, 8, 15 e 19): o caminho de
 * início no município (1º contato, alinhamento, articulação com a SME e plano gerado), a ficha de cada família e o que
 * cada perfil registra. Funções puras, sem relógio: o "hoje" chega como argumento, e cada registro devolve as coletas
 * novas do coordenador (o contexto da demonstração só as guarda).
 *
 * O plano nasce com o `planoDeReferencia` do motor1, e a situação de cada ação aberta sai do motor das ações do
 * coordenador (`situacaoDaAcao`, motor2). O coordenador da porta é o das telas 7.1 e 7.3 (`coordenadorDaDemonstracao`).
 */
import { situacaoDaAcao } from './acoesDoCoordenador';
import { cicloDaData } from './calendario';
import { diaDoCiclo } from './cicloDoCoordenador';
import { ACOES_DO_PLANO, planoDeReferencia } from './coordenador';
import { ETAPAS_DO_CARTAO, type DadosSemaforo } from './dados';
import { somarDiasUteisComFeriados } from './feriados';
import { FAMILIAS_DO_FORMADOR } from './navegacao';
import { PARAMETROS_PADRAO, type Parametros } from './parametros';
import { emDiaUtil } from './regras';
import type { AcaoPlano, AcoesDoComercial, CanalOcorrencia, CartaoEtapas, Conducao, DataAncora, Familia, Modalidade, RegistroAtividade, ResponsavelEtapa } from './tipos';

/** O que o registro do coordenador muda nos dados. */
export type ColetasDoRegistro = Pick<DadosSemaforo, 'acoes_plano' | 'registros' | 'cartoes' | 'datas_ancora' | 'municipios'>;

/** Os prazos fixos do caminho de início, em dias úteis (i4 p08; d3 p19). O do 1º contato é parâmetro (Tela 11). */
export const PRAZOS_DO_INICIO = {
  /** Reunião de articulação: depois do alinhamento, conforme o formato. */
  articulacao: { remota: 5, presencial: 10 },
  /** Feedback (B): depois da formação. */
  feedback: 5,
} as const;

// ---------------------------------------------------------------- quem registra o quê

/** As famílias da 7.2 (a B abre pela confirmação da formação, F-8). */
const FAMILIAS_A_REGISTRAR: readonly Familia[] = ['A', 'C', 'D', 'E'];

/**
 * "Cada pessoa só vê a etapa que é sua" (i4 p10 Z5; d3 p15; F-1). O formador registra a formação (A) e a compilação do
 * acompanhamento (C, etapa 2). O coordenador registra o resto: a visita e o relatório (C), as três etapas da avaliação
 * (D, com a inserção do professor(a) da rede, que não tem login na demonstração, D20) e a articulação (E). O feedback (B)
 * abre pela confirmação da formação (F-8). A chave é texto para valer também com o perfil Formador (D19), que chega com
 * o "Ver como" de 8 perfis; as famílias do formador são as do "Meu ciclo" dele (`FAMILIAS_DO_FORMADOR`).
 */
export function familiasDoPerfil(perfil: string): readonly Familia[] {
  return ehFormador(perfil) ? FAMILIAS_A_REGISTRAR.filter((f) => FAMILIAS_DO_FORMADOR.has(f)) : FAMILIAS_A_REGISTRAR;
}

/** O perfil Formador (D19); o feedback (B) é só do coordenador (F-3). */
export const ehFormador = (perfil: string): boolean => perfil === 'formador';

function registraEtapa(perfil: string, responsavel: ResponsavelEtapa): boolean {
  return ehFormador(perfil) ? responsavel === 'formador' : responsavel !== 'formador';
}

/** O responsável de cada etapa, como no gerador (d3 p15): a aplicação da avaliação é do município. */
function responsaveis(familia: 'C' | 'D'): [ResponsavelEtapa, ResponsavelEtapa, ResponsavelEtapa] {
  return familia === 'C' ? ['coordenador', 'formador', 'coordenador'] : ['municipio', 'professor_rede', 'coordenador'];
}

/** O prazo de cada etapa seguinte do cartão, em dias úteis depois da anterior (i4 p09 Z4). */
export const PRAZO_DA_ETAPA: Readonly<Record<'C' | 'D', number>> = { C: 15, D: 20 };

/** O feedback (B) de cada formação é a ação seguinte do plano (6 da 5, 8 da 7… 32 da 31). */
export const feedbackDa = (acaoFormacao: number): number => acaoFormacao + 1;

export interface AtividadeARegistrar {
  acao: AcaoPlano;
  /** A etapa do cartão (C e D); nas famílias A, B e E, `null`. */
  cartao: CartaoEtapas | null;
  etapa: 0 | 1 | 2 | null;
}

/**
 * O que a pessoa tem a registrar, pela ordem do prazo: as formações (A) e as articulações (E) ainda não feitas e, nos
 * cartões C e D, a primeira etapa aberta, se for dela. O feedback (B) só entra pela ação (`acao`), depois da formação.
 */
export function atividadesARegistrar(c: ColetasDoRegistro, coordenador: number, perfil: string, familia?: Familia): AtividadeARegistrar[] {
  const familias = familiasDoPerfil(perfil);
  const feitas = new Set(c.registros.map((r) => r.acao_plano));
  const lista: AtividadeARegistrar[] = [];
  for (const a of c.acoes_plano) {
    if (a.coordenador !== coordenador || (familia !== undefined && a.familia !== familia) || !familias.includes(a.familia)) continue;
    if ((a.familia === 'A' || a.familia === 'E') && !feitas.has(a.id)) lista.push({ acao: a, cartao: null, etapa: null });
  }
  for (const k of c.cartoes) {
    if (k.coordenador !== coordenador || (familia !== undefined && k.familia !== familia) || !familias.includes(k.familia)) continue;
    const i = k.etapas.findIndex((e) => e.data === null);
    if (i < 0 || !registraEtapa(perfil, k.etapas[i]!.responsavel)) continue;
    const acao = acaoDaEtapa(c, k, i as 0 | 1 | 2);
    if (acao) lista.push({ acao, cartao: k, etapa: i as 0 | 1 | 2 });
  }
  return lista.sort((a, b) => prazoDe(a.acao).localeCompare(prazoDe(b.acao)) || a.acao.id - b.acao.id);
}

/** O prazo que vale: a nova data, se a ação foi reprogramada (D24). */
export const prazoDe = (a: AcaoPlano): string => a.reprogramada_para ?? a.prazo;

/** A ação do plano de uma etapa do cartão: a do mesmo plano (município, coordenador e ano da ação-mãe). */
export function acaoDaEtapa(c: Pick<ColetasDoRegistro, 'acoes_plano'>, k: CartaoEtapas, etapa: 0 | 1 | 2): AcaoPlano | undefined {
  const mae = c.acoes_plano.find((a) => a.id === k.acao_plano);
  if (!mae || etapa === 0) return mae;
  const numero = k.etapas[etapa].acao;
  return c.acoes_plano
    .filter((a) => a.municipio === k.municipio && a.coordenador === k.coordenador && a.acao === numero && a.data_planejada >= mae.data_planejada)
    .sort((a, b) => a.data_planejada.localeCompare(b.data_planejada))[0];
}

export type QuandoPrevisto = { tipo: 'hoje' } | { tipo: 'atrasada'; desde: string } | { tipo: 'proxima'; em: string };

/** "Previsto para hoje" (i4 p10, celular 1): a primeira atividade da lista e quando ela era prevista. */
export function previstoParaHoje(
  c: ColetasDoRegistro,
  coordenador: number,
  perfil: string,
  hoje: string,
): { atividade: AtividadeARegistrar; quando: QuandoPrevisto } | null {
  const lista = atividadesARegistrar(c, coordenador, perfil);
  const atividade = lista.find((x) => prazoDe(x.acao) === hoje) ?? lista[0];
  if (!atividade) return null;
  const prazo = prazoDe(atividade.acao);
  const quando: QuandoPrevisto = prazo === hoje ? { tipo: 'hoje' } : prazo < hoje ? { tipo: 'atrasada', desde: prazo } : { tipo: 'proxima', em: prazo };
  return { atividade, quando };
}

// ---------------------------------------------------------------- o caminho de início no município (Tela 7.0)

export interface InicioNoMunicipio {
  municipio: number;
  coordenador: number;
  /** O dia em que o coordenador foi informado pelos gestores de relacionamento e comercial (D27). */
  informado: DataAncora;
  /** A reunião de alinhamento: a data-âncora que a gestora de referência cria e o coordenador confirma (E-4). */
  alinhamento: DataAncora | null;
  /** O início do trabalho em sala, informado na ficha E da articulação. */
  inicioEmSala: DataAncora | null;
  /** Ações 3 (1º contato) e 4 (articulação) do plano. */
  contato: AcaoPlano;
  articulacao: AcaoPlano;
  contatoFeito: RegistroAtividade | null;
  articulacaoFeita: RegistroAtividade | null;
}

/**
 * Os inícios do município (um por coordenador e ano do plano), do mais novo ao mais antigo: o dia em que o coordenador
 * foi informado e as ações 3 e 4 do mesmo plano (a primeira de cada uma a partir desse dia e antes do informado seguinte
 * do mesmo par, que abre o início do ano seguinte).
 */
export function iniciosNoMunicipio(c: ColetasDoRegistro, filtro: { municipio?: number; coordenador?: number } = {}): InicioNoMunicipio[] {
  const lista: InicioNoMunicipio[] = [];
  const doPar = (x: { municipio: number; coordenador: number }, d: DataAncora): boolean => x.municipio === d.municipio && x.coordenador === d.coordenador;
  for (const informado of c.datas_ancora) {
    if (informado.tipo !== 'coordenador_informado') continue;
    if ((filtro.municipio !== undefined && informado.municipio !== filtro.municipio) || (filtro.coordenador !== undefined && informado.coordenador !== filtro.coordenador)) continue;
    const seguinte = c.datas_ancora
      .filter((d) => d.tipo === 'coordenador_informado' && doPar(d, informado) && d.data > informado.data)
      .reduce<string | null>((min, d) => (min === null || d.data < min ? d.data : min), null);
    const primeira = <T extends { municipio: number; coordenador: number }>(itens: readonly T[], ok: (x: T) => boolean, data: (x: T) => string): T | null =>
      itens
        .filter((x) => doPar(x, informado) && ok(x) && data(x) >= informado.data && (seguinte === null || data(x) < seguinte))
        .sort((a, b) => data(a).localeCompare(data(b)))[0] ?? null;
    const contato = primeira(c.acoes_plano, (a) => a.acao === 3, (a) => a.data_planejada);
    const articulacao = primeira(c.acoes_plano, (a) => a.acao === 4, (a) => a.data_planejada);
    if (!contato || !articulacao) continue;
    const ancora = (tipo: DataAncora['tipo']): DataAncora | null => primeira(c.datas_ancora, (d) => d.tipo === tipo, (d) => d.data);
    lista.push({
      municipio: informado.municipio,
      coordenador: informado.coordenador,
      informado,
      alinhamento: ancora('reuniao_alinhamento'),
      inicioEmSala: ancora('inicio_em_sala'),
      contato,
      articulacao,
      contatoFeito: c.registros.find((r) => r.acao_plano === contato.id) ?? null,
      articulacaoFeita: c.registros.find((r) => r.acao_plano === articulacao.id) ?? null,
    });
  }
  return lista.sort((a, b) => b.informado.data.localeCompare(a.informado.data));
}

/** Os inícios em andamento: o plano ainda não foi gerado (a articulação não foi registrada). */
export function iniciosEmAndamento(c: ColetasDoRegistro, filtro: { municipio?: number; coordenador?: number } = {}): InicioNoMunicipio[] {
  return iniciosNoMunicipio(c, filtro).filter((i) => i.articulacaoFeita === null);
}

export type SituacaoDoPasso = 'feito' | 'fazer_agora' | 'a_seguir';

/** A situação dos 4 passos (i4 p08 Z2): feito, o primeiro que falta ("fazer agora") e os de depois ("a seguir"). */
export function passosDoInicio(i: InicioNoMunicipio, hoje: string): [SituacaoDoPasso, SituacaoDoPasso, SituacaoDoPasso, SituacaoDoPasso] {
  const alinhado = i.alinhamento !== null && i.alinhamento.confirmada_em !== null && i.alinhamento.data <= hoje;
  const feitos = [i.contatoFeito !== null, alinhado, i.articulacaoFeita !== null, i.articulacaoFeita !== null];
  const primeiro = feitos.indexOf(false);
  return feitos.map((f, k) => (f ? 'feito' : k === primeiro ? 'fazer_agora' : 'a_seguir')) as [SituacaoDoPasso, SituacaoDoPasso, SituacaoDoPasso, SituacaoDoPasso];
}

/** Os prazos da articulação: 5 dias úteis depois do alinhamento se virtual, 10 se presencial (d3 p19). */
export function prazosDaArticulacao(alinhamento: string): { remota: string; presencial: string } {
  return {
    remota: somarDiasUteisComFeriados(alinhamento, PRAZOS_DO_INICIO.articulacao.remota),
    presencial: somarDiasUteisComFeriados(alinhamento, PRAZOS_DO_INICIO.articulacao.presencial),
  };
}

/**
 * A prévia do plano (i4 p08 Z4): a 1ª e a 2ª formação do plano de referência, que contam só do alinhamento (a conta é a
 * mesma de `gerarPlano`).
 */
export function previaDoPlano(alinhamento: string): { primeira: string; segunda: string } {
  const plano = planoDeReferencia({ coordenador_informado: alinhamento, reuniao_alinhamento: alinhamento, inicio_em_sala: alinhamento, inicio_semestre: alinhamento });
  const data = (acao: number): string => plano.find((p) => p.acao === acao)!.data;
  return { primeira: data(5), segunda: data(7) };
}

export type ResultadoDoContato = 'marcada' | 'sem_data' | 'sem_contato';

export interface PrimeiroContato {
  data: string;
  canal: CanalOcorrencia;
  com_quem: string;
  resultado: ResultadoDoContato;
  /** Só com a reunião marcada. */
  reuniao?: { data: string; modalidade: Modalidade };
}

const proximo = (lista: readonly { id: number }[]): number => lista.reduce((max, x) => Math.max(max, x.id), 0) + 1;

/** Os prazos contados do dia em que o coordenador foi informado: o do 1º contato e o provisório da articulação. */
function prazosDoInformado(informado: string, p: Parametros): [contato: string, articulacao: string] {
  const dias = p.dias_uteis_primeiro_contato_sme;
  return [somarDiasUteisComFeriados(informado, dias), somarDiasUteisComFeriados(informado, dias + p.prazos_plano.articulacao_virtual)];
}

/** Tela 11: o prazo novo do 1º contato vale para os inícios do ciclo aberto que ainda esperam por ele. */
export function comPrazoDoContato(c: ColetasDoRegistro, p: Parametros, desde: string, hoje: string): AcaoPlano[] {
  const novos = new Map<number, string>();
  for (const i of iniciosEmAndamento(c)) {
    if (i.contatoFeito || i.informado.data < desde) continue;
    const [contato, articulacao] = prazosDoInformado(i.informado.data, p);
    novos.set(i.contato.id, contato);
    if (!i.alinhamento) novos.set(i.articulacao.id, articulacao);
  }
  return c.acoes_plano.map((a) => {
    const prazo = novos.get(a.id);
    return prazo === undefined ? a : { ...a, data_planejada: prazo, prazo, situacao: situacaoDaAcao(prazo, null, hoje) };
  });
}

/**
 * Tela 8, passo 2: as ações 1 e 2 feitas, o coordenador é avisado (hoje) e o início aparece na Tela 7.0, com a ação 3
 * no prazo da Tela 11. Sem a data do alinhamento, a ação 4 fica com um prazo provisório (o contato e mais a articulação
 * virtual), que `informarAlinhamento` troca. O coordenador sem projeto no município ganha um, "a definir": é por ele que
 * a carteira e o sino acham o município.
 */
export function registrarInicio(
  c: ColetasDoRegistro,
  { municipio, coordenador, ...comercial }: AcoesDoComercial & { municipio: number; coordenador: number },
  hoje: string,
  p: Parametros = PARAMETROS_PADRAO,
): ColetasDoRegistro {
  const [prazoDoContato, prazoDaArticulacao] = prazosDoInformado(hoje, p);
  const informado: DataAncora = { id: proximo(c.datas_ancora), municipio, coordenador, tipo: 'coordenador_informado', data: hoje, comercial };
  const id = proximo(c.acoes_plano);
  const acao = (numero: 3 | 4, prazo: string): AcaoPlano => ({
    id: id + numero - 3,
    municipio,
    coordenador,
    acao: numero,
    familia: 'E',
    data_planejada: prazo,
    prazo,
    situacao: situacaoDaAcao(prazo, null, hoje),
  });
  const idDoProjeto = c.municipios.flatMap((m) => m.projetos).reduce((max, p) => Math.max(max, p.id), 20000) + 1;
  return {
    ...c,
    datas_ancora: [...c.datas_ancora, informado],
    acoes_plano: [...c.acoes_plano, acao(3, prazoDoContato), acao(4, prazoDaArticulacao)],
    municipios: c.municipios.map((m) =>
      m.id !== municipio || m.projetos.some((p) => p.coordenador === coordenador)
        ? m
        : { ...m, projetos: [...m.projetos, { id: idDoProjeto, nome: 'a definir', coordenador, articulador: m.projetos[0]!.articulador, desde: cicloDaData(hoje) }] },
    ),
  };
}

/** E-4: a gestora de referência cria a data do alinhamento; o coordenador confirma depois. O prazo da ação 4 sai dela. */
export function informarAlinhamento(c: ColetasDoRegistro, i: InicioNoMunicipio, data: string, hoje: string): ColetasDoRegistro {
  const ancora: DataAncora = { id: proximo(c.datas_ancora), municipio: i.municipio, coordenador: i.coordenador, tipo: 'reuniao_alinhamento', data, confirmada_em: null };
  const prazo = prazosDaArticulacao(data).remota;
  return {
    ...c,
    datas_ancora: [...c.datas_ancora, ancora],
    acoes_plano: c.acoes_plano.map((a) => (a.id === i.articulacao.id ? { ...a, data_planejada: prazo, prazo, situacao: situacaoDaAcao(prazo, null, hoje) } : a)),
  };
}

/** E-4: o coordenador confirma a data do alinhamento que a gestora criou. */
export function confirmarAlinhamento(c: ColetasDoRegistro, i: InicioNoMunicipio, hoje: string): ColetasDoRegistro {
  const id = i.alinhamento?.id;
  return { ...c, datas_ancora: c.datas_ancora.map((d) => (d.id === id ? { ...d, confirmada_em: hoje } : d)) };
}

/**
 * O dia que a ação 4 ainda espera: o da reunião marcada no 1º contato ou o do alinhamento (o mais tarde), se for depois
 * de hoje. Marcar para depois é o normal, não um erro. Sem a ação 3 ou sem o alinhamento, não há dia a esperar.
 */
export function articulacaoAguarda(i: InicioNoMunicipio, hoje: string): { oQue: 'reuniao' | 'alinhamento'; data: string } | null {
  if (!i.contatoFeito || !i.alinhamento) return null;
  const reuniao = i.contatoFeito.reuniao_marcada?.data ?? '';
  const alinhamento = i.alinhamento.data;
  const espera = reuniao >= alinhamento ? ({ oQue: 'reuniao', data: reuniao } as const) : ({ oQue: 'alinhamento', data: alinhamento } as const);
  return espera.data > hoje ? espera : null;
}

/** A ação 4 libera depois da 3, com a data do alinhamento (de onde o plano conta, `gerarPlano`) e sem dia a esperar. */
export const articulacaoLiberada = (i: InicioNoMunicipio, hoje: string): boolean =>
  i.contatoFeito !== null && i.alinhamento !== null && articulacaoAguarda(i, hoje) === null;

/** A reunião de articulação não vem antes do alinhamento nem do 1º contato: a data mínima é a maior das duas. */
export function articulacaoDesde(i: InicioNoMunicipio): { data: string; oQue: string } {
  const alinhamento = i.alinhamento?.data ?? i.informado.data;
  const contato = i.contatoFeito?.data ?? '';
  return contato > alinhamento ? { data: contato, oQue: 'o 1º contato' } : { data: alinhamento, oQue: 'o alinhamento' };
}

export interface DadosDoRegistro {
  data: string;
  modalidade: Modalidade | null;
  conduzido_por: Conducao;
  inscritos?: number | null;
  presentes?: number | null;
  evidencia: string;
  houve_ocorrencia: boolean;
  pre_preenchida_por?: 'evento_do_sistema';
}

/** A ação seguinte ganha o prazo contado do dia do registro (o mesmo que a confirmação mostra), e a situação dele. */
function comPrazo(acoes: readonly AcaoPlano[], seguinte: AcaoPlano | undefined, prazo: string, hoje: string): AcaoPlano[] {
  return seguinte ? acoes.map((a) => (a.id === seguinte.id ? { ...a, prazo, situacao: situacaoDaAcao(prazo, null, hoje) } : a)) : [...acoes];
}

/** O feedback (B) da formação: a ação seguinte do mesmo plano (o mesmo par, a partir da data da formação). */
export function feedbackDaFormacao(c: Pick<ColetasDoRegistro, 'acoes_plano'>, formacao: AcaoPlano): AcaoPlano | undefined {
  return c.acoes_plano
    .filter((a) => a.municipio === formacao.municipio && a.coordenador === formacao.coordenador && a.acao === feedbackDa(formacao.acao) && a.data_planejada >= formacao.data_planejada)
    .sort((a, b) => a.data_planejada.localeCompare(b.data_planejada))[0];
}

/**
 * Grava o registro do dia de uma ação das famílias A, B ou E e marca a ação como concluída. Na formação (A), o feedback
 * dela (B) vence 5 dias úteis depois do dia registrado.
 */
export function registrarAtividade(c: ColetasDoRegistro, acao: AcaoPlano, r: DadosDoRegistro, hoje: string): ColetasDoRegistro {
  if (acao.familia === 'C' || acao.familia === 'D') throw new Error('As famílias C e D se registram por etapa do cartão.');
  const registro: RegistroAtividade = {
    id: proximo(c.registros),
    acao_plano: acao.id,
    municipio: acao.municipio,
    coordenador: acao.coordenador,
    acao: acao.acao,
    familia: acao.familia,
    data: r.data,
    modalidade: r.modalidade,
    conduzido_por: r.conduzido_por,
    inscritos: r.inscritos ?? null,
    presentes: r.presentes ?? null,
    evidencia: r.evidencia,
    houve_ocorrencia: r.houve_ocorrencia,
    ...(r.pre_preenchida_por && { pre_preenchida_por: r.pre_preenchida_por }),
  };
  const acoes = concluir(c.acoes_plano, acao.id);
  const feedback = acao.familia === 'A' ? feedbackDaFormacao(c, acao) : undefined;
  return { ...c, registros: [...c.registros, registro], acoes_plano: comPrazo(acoes, feedback, somarDiasUteisComFeriados(r.data, PRAZOS_DO_INICIO.feedback), hoje) };
}

const concluir = (acoes: readonly AcaoPlano[], id: number): AcaoPlano[] => acoes.map((a) => (a.id === id ? { ...a, situacao: 'concluida' as const } : a));

/**
 * Tela 7.0, ação 3: o 1º contato com a SME. "Sem contato" guarda só a tentativa, e a ação continua aberta; os outros
 * dois resultados a concluem, e a reunião marcada fica guardada para a ação 4.
 */
export function registrarContato(c: ColetasDoRegistro, i: InicioNoMunicipio, x: PrimeiroContato, hoje: string): ColetasDoRegistro {
  const { data, canal } = x;
  if (x.resultado === 'sem_contato') {
    return { ...c, acoes_plano: c.acoes_plano.map((a) => (a.id === i.contato.id ? { ...a, tentativas: [...(a.tentativas ?? []), { data, canal }] } : a)) };
  }
  const depois = registrarAtividade(
    c,
    i.contato,
    { data, modalidade: canal === 'presencial' ? 'presencial' : 'remota', conduzido_por: 'coordenador', evidencia: x.com_quem, houve_ocorrencia: false },
    hoje,
  );
  return {
    ...depois,
    registros: depois.registros.map((r, k) => (k === depois.registros.length - 1 ? { ...r, canal, ...(x.reuniao && { reuniao_marcada: x.reuniao }) } : r)),
  };
}

/**
 * Registra a etapa do cartão C ou D (a visita, a compilação, a aplicação…), com o arquivo dela. A etapa seguinte vence
 * 15 (C) ou 20 (D) dias úteis depois do dia registrado (`PRAZO_DA_ETAPA`).
 */
export function registrarEtapa(c: ColetasDoRegistro, cartao: CartaoEtapas, etapa: 0 | 1 | 2, data: string, arquivo: string, hoje: string): ColetasDoRegistro {
  const acao = acaoDaEtapa(c, cartao, etapa);
  const seguinte = etapa < 2 ? acaoDaEtapa(c, cartao, (etapa + 1) as 1 | 2) : undefined;
  const cartoes = c.cartoes.map((k) =>
    k.id === cartao.id ? { ...k, etapas: k.etapas.map((e, n) => (n === etapa ? { ...e, data, arquivo } : e)) as CartaoEtapas['etapas'] } : k,
  );
  const acoes = acao ? concluir(c.acoes_plano, acao.id) : c.acoes_plano;
  return { ...c, cartoes, acoes_plano: comPrazo(acoes, seguinte, somarDiasUteisComFeriados(data, PRAZO_DA_ETAPA[cartao.familia]), hoje) };
}

/**
 * N48: a ficha E da reunião de articulação grava o registro, a data do início em sala e gera o plano: as ações 5 a 32 com
 * as datas contadas das datas-âncora (`planoDeReferencia`) e os cartões C e D. O 2º semestre começa na 1ª semana útil
 * de agosto, como no gerador: a primeira depois da última ação do 1º semestre (5 a 18). Assim o 2º acompanhamento vem
 * depois do 1º, e um plano gerado não nasce com ações no passado.
 */
export function gerarPlano(c: ColetasDoRegistro, i: InicioNoMunicipio, inicioEmSala: string, r: DadosDoRegistro): ColetasDoRegistro {
  if (!i.alinhamento) throw new Error('O plano precisa da data do alinhamento.');
  // A articulação é da família E: o registro não muda o prazo de outra ação.
  const comRegistro = registrarAtividade(c, i.articulacao, r, r.data);
  const doPlano = { coordenador_informado: i.informado.data, reuniao_alinhamento: i.alinhamento.data, inicio_em_sala: inicioEmSala };
  // O 1º semestre não depende do início do 2º: conta-se com um início qualquer.
  const fimDo1o = planoDeReferencia({ ...doPlano, inicio_semestre: inicioEmSala })
    .filter((p) => p.acao >= 5 && p.acao <= 18)
    .reduce((max, p) => (p.data > max ? p.data : max), inicioEmSala);
  let ano = Number(inicioEmSala.slice(0, 4));
  while (emDiaUtil(`${ano}-08-03`) <= fimDo1o) ano++;
  const inicio_semestre = emDiaUtil(`${ano}-08-03`);
  const plano = planoDeReferencia({ ...doPlano, inicio_semestre });
  let id = proximo(c.acoes_plano);
  const novas: AcaoPlano[] = plano
    .filter((p) => p.acao !== 3 && p.acao !== 4)
    .map(({ acao, data }) => {
      const { familia, modalidade, carga_horaria } = ACOES_DO_PLANO[acao]!;
      return {
        id: id++,
        municipio: i.municipio,
        coordenador: i.coordenador,
        acao,
        familia,
        data_planejada: data,
        prazo: data,
        situacao: 'no_prazo',
        ...(modalidade && { modalidade, carga_horaria }),
      };
    });
  let idCartao = proximo(c.cartoes);
  const cartoes: CartaoEtapas[] = Object.entries(ETAPAS_DO_CARTAO).flatMap(([mae, [segunda, terceira]]) => {
    const a = novas.find((x) => x.acao === Number(mae));
    if (!a) return [];
    const familia = a.familia === 'C' ? 'C' : 'D';
    const [r1, r2, r3] = responsaveis(familia);
    return [
      {
        id: idCartao++,
        acao_plano: a.id,
        municipio: i.municipio,
        coordenador: i.coordenador,
        familia,
        etapas: [
          { etapa: 1, acao: a.acao, responsavel: r1, data: null, arquivo: null },
          { etapa: 2, acao: segunda, responsavel: r2, data: null, arquivo: null },
          { etapa: 3, acao: terceira, responsavel: r3, data: null, arquivo: null },
        ],
        ...(familia === 'C' && { pre_preenchida_por: 'pedido_de_viagem' as const }),
      },
    ];
  });
  let idAncora = proximo(c.datas_ancora);
  const ancoras: DataAncora[] = [
    { id: idAncora++, municipio: i.municipio, coordenador: i.coordenador, tipo: 'inicio_em_sala', data: inicioEmSala },
    { id: idAncora++, municipio: i.municipio, coordenador: i.coordenador, tipo: 'inicio_semestre', data: inicio_semestre },
  ];
  return {
    ...comRegistro,
    acoes_plano: [...comRegistro.acoes_plano, ...novas],
    cartoes: [...comRegistro.cartoes, ...cartoes],
    datas_ancora: [...comRegistro.datas_ancora, ...ancoras],
  };
}

/** "Ciclo 4 · dia 49" (i4 p10, a faixa de cada celular). */
export function cicloEDia(ciclo: string, hoje: string): string {
  return `Ciclo ${ciclo.split('.')[1]} · dia ${diaDoCiclo(ciclo, hoje).dia}`;
}

/** O nome da ação como o celular escreve ("4ª formação", "2º acompanhamento · visita"). */
export const nomeDaAcao = (a: Pick<AcaoPlano, 'acao'>): string => ACOES_DO_PLANO[a.acao]?.nome ?? `Ação ${a.acao}`;
