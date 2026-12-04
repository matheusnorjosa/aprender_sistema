/**
 * Tela 6 · Painel da gestora pedagógica (desenho V3, p7; especificação de fidelidade de 02/12/2026, T6-02 a T6-07 e
 * X-04): as contas da tela, sem React. DADOS SIMULADOS.
 *
 * - Quem observar: 1 observação de formação por coordenador por semestre do calendário (V2, coleta 6); o coordenador
 *   com município em amarelo ou vermelho precisa de uma no ciclo atual (V2 p14, tarefa do amarelo), e vem primeiro.
 * - Relatórios do ciclo (i4 p07, adendo de 03/12): um por coordenador e ciclo, gerado pelo sistema a partir dos
 *   registros do dia (`relatorios_ciclo`, um por coordenador e município, montado no último dia do ciclo). Durante o
 *   ciclo, a "prévia NN%" do Indicador 3 do coordenador (`previaDoIndicador3`; D23: cor pela faixa 90/70); depois do
 *   fim, "enviado" quando ele enviou o de todos os municípios dele, e "não enviado" passado o 5º dia útil após o fim do
 *   ciclo (`PeriodoCiclo.prazo_relatorio`); "reaberto" quando a gestora pedagógica o reabriu (só ela reabre).
 * - Resposta aos vermelhos: as tarefas abertas do vermelho em que ela atua com a gestora de referência (reunião com a
 *   Secretaria, plano de ação e visita técnica), nos municípios dela.
 *
 * Os coordenadores dela são os de uma gerência (`Coordenador.gerencia`, o cadastro do ICA): na demonstração, a primeira
 * que tem município em vermelho. Na versão real, a gestora pedagógica sai de quem entrou.
 */
import type { Coordenador } from '../dados/tipos';
import { formatarDia } from '../ica/componentes/estilos';
import { previaDoIndicador3 } from './coordenador';
import { cicloAnterior, periodoDoCiclo, type DadosSemaforo, type MunicipioSemaforo, type SituacaoMunicipio } from './dados';
import { PARAMETROS_PADRAO, type Parametros } from './parametros';
import { somarDias, tarefaAberta } from './regras';
import type { Ciclo, Cor, RelatorioCiclo, TarefaResposta } from './tipos';

export type QuemConduziu = 'coordenador' | 'formador';

export interface ObservacaoFormacao {
  id: number;
  coordenador: number;
  municipio: number;
  /** AAAA-MM-DD. */
  data: string;
  formacao: string;
  quem_conduziu: QuemConduziu;
  /** Os itens do roteiro (`ROTEIRO`) marcados. */
  roteiro: string[];
  pontos_fortes: string;
  aspectos_a_melhorar: string;
  devolutiva: string;
  /** Enviar como insumo para o PDI na Plataforma DFF (na demonstração, nada sai do sistema). */
  enviar_pdi: boolean;
}

export type NovaObservacao = Omit<ObservacaoFormacao, 'id'>;

/** A reabertura de um relatório do ciclo enviado (coordenador × ciclo), que fica na auditoria. */
export interface Reabertura {
  coordenador: number;
  ciclo: Ciclo;
  motivo: string;
  /** AAAA-MM-DD. */
  em: string;
  /** AAAA-MM-DD em que o coordenador reenviou o relatório pela Tela 7.3; até lá, "reaberto". */
  reenviado_em?: string;
}

/**
 * D11: o roteiro da observação, como lista de verificação. O V2 diz "roteiro estruturado" e não lista os itens: estes
 * são sugestão, tirados dos itens da pesquisa que se veem numa formação (V2 p7).
 */
export const ROTEIRO = [
  'Objetivo da formação apresentado aos professores',
  'Pauta e tempo combinados cumpridos',
  'Uso das coleções e dos materiais',
  'Participação dos professores',
  'Encaminhamentos para a sala de aula',
] as const;

const GRAVIDADE: Record<Cor, number> = { vermelho: 0, amarelo: 1, verde: 2 };

const porNome = (a: { nome: string }, b: { nome: string }): number => a.nome.localeCompare(b.nome, 'pt-BR');

export { nomeDoMes } from './calendario';

export interface Semestre {
  inicio: string;
  fim: string;
  /** "2º semestre de 2026". */
  texto: string;
}

/** O semestre do calendário da data: janeiro a junho, ou julho a dezembro. */
export function semestreDe(data: string): Semestre {
  const ano = data.slice(0, 4);
  return data.slice(5, 7) <= '06'
    ? { inicio: `${ano}-01-01`, fim: `${ano}-06-30`, texto: `1º semestre de ${ano}` }
    : { inicio: `${ano}-07-01`, fim: `${ano}-12-31`, texto: `2º semestre de ${ano}` };
}

/** Os municípios em que o coordenador tem projeto, por nome. */
export function municipiosDoCoordenador(dados: DadosSemaforo, coordenador: number): MunicipioSemaforo[] {
  return dados.municipios.filter((m) => m.projetos.some((p) => p.coordenador === coordenador)).sort(porNome);
}

/** Os coordenadores da gestora pedagógica da demonstração, por nome. */
export function coordenadoresDaPedagogica(dados: DadosSemaforo, situacoes: readonly SituacaoMunicipio[]): Coordenador[] {
  const vermelhos = new Set(situacoes.filter((s) => s.cor_vigente === 'vermelho').map((s) => s.municipio));
  const gerencias = [...new Set(dados.coordenadores.map((c) => c.gerencia))].sort((a, b) => a - b);
  const temVermelho = (g: number) =>
    dados.coordenadores.some((c) => c.gerencia === g && municipiosDoCoordenador(dados, c.id).some((m) => vermelhos.has(m.id)));
  const gerencia = gerencias.find(temVermelho) ?? gerencias[0];
  return dados.coordenadores.filter((c) => c.gerencia === gerencia).sort(porNome);
}

export interface ObservacaoAFazer {
  coordenador: Coordenador;
  /**
   * No alerta, os municípios em amarelo e vermelho, o pior primeiro; na amostra, todos os do coordenador (verdes), por
   * nome: a amostra observa o coordenador em qualquer formação dele (V2, coleta 6), e a gestora escolhe o município.
   */
  municipios: { municipio: MunicipioSemaforo; cor: Cor }[];
  /** A pior cor entre os municípios do coordenador. */
  cor: Cor;
  motivo: string;
  /**
   * AAAA-MM-DD. No alerta, o fim do ciclo (V2 p14, "no ciclo"; p7, "até 31/12"), ou o prazo da tarefa "observação de
   * formação" do amarelo, se ele vem antes (a tarefa antiga, já vencida); na amostra, o fim do semestre.
   */
  prazo: string;
  /** AAAA-MM-DD: a observação vale a partir daqui (o início do ciclo no alerta; o do semestre na amostra). */
  desde: string;
}

const MOTIVO: Record<Cor, string> = {
  vermelho: 'Município em amarelo/vermelho: observação no ciclo',
  amarelo: 'Município em amarelo: observação no ciclo',
  verde: 'Amostra semestral',
};

/** T6-03: quem falta observar, na ordem vermelho, amarelo e verde, e por nome dentro de cada cor. */
export function observacoesAFazer(
  dados: DadosSemaforo,
  situacoes: readonly SituacaoMunicipio[],
  coordenadores: readonly Coordenador[],
  observacoes: readonly ObservacaoFormacao[],
): ObservacaoAFazer[] {
  const hoje = dados.data_referencia;
  const ciclo = periodoDoCiclo(dados.ciclo_atual);
  const semestre = semestreDe(hoje);
  const corDe = (m: MunicipioSemaforo): Cor => situacoes.find((s) => s.municipio === m.id)?.cor_vigente ?? 'verde';
  const observouDesde = (c: number, desde: string) => observacoes.some((o) => o.coordenador === c && o.data >= desde && o.data <= hoje);
  return coordenadores
    .flatMap((coordenador): ObservacaoAFazer[] => {
      const todos = municipiosDoCoordenador(dados, coordenador.id).map((municipio) => ({ municipio, cor: corDe(municipio) }));
      if (todos.length === 0) return [];
      const alerta = todos.filter((x) => x.cor !== 'verde').sort((a, b) => GRAVIDADE[a.cor] - GRAVIDADE[b.cor]);
      if (alerta.length > 0) {
        if (observouDesde(coordenador.id, ciclo.inicio)) return [];
        const cor = alerta[0]!.cor;
        const prazoDaTarefa = dados.tarefas
          .filter((t) => t.chave === 'observacao_formacao' && tarefaAberta(t) && alerta.some((x) => x.municipio.id === t.municipio))
          .map((t) => t.prazo_em)
          .sort()[0];
        // A tarefa vence 2 meses depois da publicação (`parametros.ts`), além do ciclo: a pergunta está em Para validar.
        const prazo = prazoDaTarefa !== undefined && prazoDaTarefa < ciclo.fim ? prazoDaTarefa : ciclo.fim;
        return [{ coordenador, municipios: alerta, cor, motivo: MOTIVO[cor], prazo, desde: ciclo.inicio }];
      }
      if (observouDesde(coordenador.id, semestre.inicio)) return [];
      return [{ coordenador, municipios: todos, cor: 'verde', motivo: MOTIVO.verde, prazo: semestre.fim, desde: semestre.inicio }];
    })
    .sort((a, b) => GRAVIDADE[a.cor] - GRAVIDADE[b.cor] || porNome(a.coordenador, b.coordenador));
}

/**
 * As observações já feitas na demonstração: a amostra de um coordenador não, um sim (na ordem dos nomes), no 1º
 * município dele, sete semanas depois do começo do semestre (antes do ciclo atual).
 */
export function observacoesIniciais(dados: DadosSemaforo, coordenadores: readonly Coordenador[]): ObservacaoFormacao[] {
  const data = somarDias(semestreDe(dados.data_referencia).inicio, 49);
  return coordenadores.flatMap((c, i): ObservacaoFormacao[] => {
    const municipio = municipiosDoCoordenador(dados, c.id)[0];
    if (i % 2 === 0 || !municipio) return [];
    return [
      {
        id: i + 1,
        coordenador: c.id,
        municipio: municipio.id,
        data,
        formacao: 'Formação de professores do 1º ano',
        quem_conduziu: 'coordenador',
        roteiro: [...ROTEIRO],
        pontos_fortes: 'Pauta clara e boa participação dos professores.',
        aspectos_a_melhorar: 'Mais tempo para a prática com as coleções.',
        devolutiva: 'Conversamos ao fim da formação sobre o tempo da prática.',
        enviar_pdi: true,
      },
    ];
  });
}

/** Uma observação de formação do município, como a Ficha a lista. */
export interface ObservacaoDoMunicipio {
  /** Única na lista: a origem e o id. */
  chave: string;
  /** AAAA-MM-DD. */
  data: string;
  /** O coordenador observado; a tarefa concluída pela tela Tarefas não diz qual (`null`). */
  coordenador: number | null;
  /** `tela6`: registrada na Tela 6; `tarefa`: a tarefa "observação de formação" concluída pela tela Tarefas. */
  origem: 'tela6' | 'tarefa';
}

/**
 * As observações de formação do município, da mais antiga à mais nova, uma por registro (duas no mesmo dia são duas):
 * as registradas na Tela 6 (também as da amostra semestral, que não têm tarefa a concluir) e as tarefas "observação de
 * formação" concluídas (V2 p14). A tarefa que uma observação concluiu não se repete: ela fecha no dia da observação, ou
 * no dia em que nasceu (`SemaforoDemoContext`, ação `observacao`).
 */
export function observacoesDoMunicipio(
  dados: DadosSemaforo,
  observacoes: readonly ObservacaoFormacao[],
  municipio: number,
): ObservacaoDoMunicipio[] {
  const daTela6 = observacoes.filter((o) => o.municipio === municipio);
  const tarefas = dados.tarefas.filter(
    (t) =>
      t.municipio === municipio &&
      t.chave === 'observacao_formacao' &&
      t.concluida_em !== null &&
      !daTela6.some((o) => (o.data < t.criada_em ? t.criada_em : o.data) === t.concluida_em),
  );
  return [
    ...tarefas.map((t): ObservacaoDoMunicipio => ({ chave: `tarefa-${t.id}`, data: t.concluida_em!, coordenador: null, origem: 'tarefa' })),
    ...daTela6.map((o): ObservacaoDoMunicipio => ({ chave: `tela6-${o.id}`, data: o.data, coordenador: o.coordenador, origem: 'tela6' })),
  ].sort((a, b) => a.data.localeCompare(b.data));
}

/** As datas (AAAA-MM-DD) das observações de formação do município, sem repetir, da mais antiga à mais nova. */
export function datasDasObservacoes(dados: DadosSemaforo, observacoes: readonly ObservacaoFormacao[], municipio: number): string[] {
  return [...new Set(observacoesDoMunicipio(dados, observacoes, municipio).map((o) => o.data))];
}

export type CampoObrigatorio = 'data' | 'formacao' | 'devolutiva';

/**
 * WCAG 3.3.1: o erro de cada campo, com o que fazer. `desde` é o da linha (`ObservacaoAFazer.desde`): no alerta, a
 * observação de antes do ciclo não tira a linha da lista, então não grava.
 */
export function errosDaObservacao(
  o: NovaObservacao,
  hoje: string,
  desde: string = semestreDe(hoje).inicio,
): Partial<Record<CampoObrigatorio, string>> {
  const erros: Partial<Record<CampoObrigatorio, string>> = {};
  const semestre = semestreDe(hoje);
  const ate = `de ${formatarDia(desde)} até hoje (${formatarDia(hoje)})`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(o.data)) erros.data = 'Informe a data (dia, mês e ano).';
  else if (o.data > hoje) erros.data = `A data não pode ser depois de hoje (${formatarDia(hoje)}).`;
  else if (o.data < desde) {
    erros.data =
      desde === semestre.inicio
        ? `A data precisa ser do ${semestre.texto}: ${ate}.`
        : `A observação do município em amarelo ou vermelho precisa ser deste ciclo: ${ate}.`;
  }
  if (o.formacao.trim() === '') erros.formacao = 'Escreva a formação observada.';
  if (o.devolutiva.trim() === '') erros.devolutiva = 'Escreva a devolutiva ao coordenador.';
  return erros;
}

// ---------------------------------------------------------------- relatórios do ciclo

export type SituacaoRelatorio = 'previa' | 'enviado' | 'reaberto' | 'nao_enviado' | 'no_prazo';

/** O relatório do ciclo vence no 5º dia útil após o fim do ciclo (i4 p07 e p15; Tela 11, `dia_util_do_relatorio`). */
export function prazoDoRelatorioDoCiclo(ciclo: Ciclo, p: Parametros = PARAMETROS_PADRAO): string {
  return periodoDoCiclo(ciclo, p).prazo_relatorio;
}

/**
 * A prévia do Indicador 3 do coordenador "se o ciclo fechasse hoje" (i4 p07 e p09): formações e visitas realizadas até
 * hoje ÷ previstas no ciclo, somando os municípios dele, pelos registros do coordenador. Sem nada previsto, `null`.
 */
export function previaDoCoordenador(dados: DadosSemaforo, coordenador: number, ciclo: Ciclo = dados.ciclo_atual): number | null {
  return previaDoIndicador3(dados, ciclo, dados.data_referencia, { coordenador }).percentual;
}

/** Os relatórios do ciclo do coordenador, um por município com ação do plano no ciclo (o sistema monta no fim dele). */
function relatoriosDoCiclo(dados: DadosSemaforo, coordenador: number, ciclo: Ciclo): RelatorioCiclo[] {
  return dados.relatorios_ciclo.filter((r) => r.coordenador === coordenador && r.ciclo === ciclo);
}

/** Os parâmetros que valem numa data (`SemaforoDemoContext.parametrosDaData`); sem eles, o padrão. */
export type ParametrosDaData = (data: string) => Parametros;

const SO_O_PADRAO: ParametrosDaData = () => PARAMETROS_PADRAO;

/**
 * Os parâmetros do relatório do ciclo: os que valem no fim dele. A Tela 11 vale do ciclo aberto em diante: o relatório
 * de um ciclo já fechado segue o prazo de antes, e a tela escreve o mesmo número que a conta usa.
 */
export function parametrosDoRelatorio(ciclo: Ciclo, parametrosDaData: ParametrosDaData = SO_O_PADRAO): Parametros {
  return parametrosDaData(periodoDoCiclo(ciclo).fim);
}

/**
 * O coordenador deve o relatório do ciclo: o em andamento (a prévia) ou um fechado em que o sistema montou o relatório
 * dele (alguma ação do plano no ciclo). Sem ação no ciclo, não há relatório a cobrar, e ele fica fora da lista desse
 * ciclo.
 */
export function deveRelatorio(dados: DadosSemaforo, coordenador: number, ciclo: Ciclo): boolean {
  return dados.data_referencia <= periodoDoCiclo(ciclo).fim || relatoriosDoCiclo(dados, coordenador, ciclo).length > 0;
}

/**
 * O coordenador enviou, até hoje, o relatório do ciclo de cada município dele. Sem relatório montado (sem ação no
 * ciclo), não há o que cobrar (`deveRelatorio`).
 */
function chegouTudo(dados: DadosSemaforo, coordenador: number, ciclo: Ciclo): boolean {
  const hoje = dados.data_referencia;
  return relatoriosDoCiclo(dados, coordenador, ciclo).every((r) => r.situacao === 'enviado' && r.enviado_em !== null && r.enviado_em <= hoje);
}

/**
 * O relatório do ciclo do coordenador, na data de referência dos dados: "prévia" durante o ciclo (E-7: só existe
 * durante o ciclo); depois do fim, reaberto, enviado, no prazo até o 5º dia útil após o fim e "não enviado" depois.
 */
export function situacaoDoRelatorio(
  dados: DadosSemaforo,
  coordenador: number,
  ciclo: Ciclo,
  reaberturas: readonly Reabertura[],
  parametrosDaData: ParametrosDaData = SO_O_PADRAO,
): SituacaoRelatorio {
  const hoje = dados.data_referencia;
  if (hoje <= periodoDoCiclo(ciclo).fim) return 'previa';
  // Reaberto até o coordenador reenviar pela Tela 7.3.
  if (reaberturas.some((r) => r.coordenador === coordenador && r.ciclo === ciclo && r.reenviado_em === undefined)) return 'reaberto';
  if (chegouTudo(dados, coordenador, ciclo)) return 'enviado';
  return hoje > prazoDoRelatorioDoCiclo(ciclo, parametrosDoRelatorio(ciclo, parametrosDaData)) ? 'nao_enviado' : 'no_prazo';
}

/** Os coordenadores que devem relatório: os que têm município (sem município, sem formação nem relatório). */
export function comMunicipio(dados: DadosSemaforo, coordenadores: readonly Coordenador[]): Coordenador[] {
  return coordenadores.filter((c) => municipiosDoCoordenador(dados, c.id).length > 0);
}

/**
 * X-04: os ciclos do ano de hoje, do em andamento ao primeiro (i4 p07: "todos os ciclos"). No Ciclo 1, o último ciclo
 * fechado é do ano anterior e entra também: o relatório dele ainda está em consolidação.
 */
export function ciclosDoAno(dados: DadosSemaforo): Ciclo[] {
  const ano = dados.ciclo_atual.slice(0, 4);
  const ciclos: Ciclo[] = [];
  for (let c = dados.ciclo_atual; c.startsWith(ano) || ciclos.length < 2; c = cicloAnterior(c)) ciclos.push(c);
  return ciclos;
}

/** Os relatórios de ciclos já fechados (`ciclosDoAno`) ainda não enviados (ou reabertos): um por coordenador e ciclo. */
export function relatoriosPendentes(
  dados: DadosSemaforo,
  coordenadores: readonly Coordenador[],
  reaberturas: readonly Reabertura[],
  parametrosDaData: ParametrosDaData = SO_O_PADRAO,
): { coordenador: Coordenador; ciclo: Ciclo; situacao: 'nao_enviado' | 'reaberto' }[] {
  return ciclosDoAno(dados)
    .slice(1)
    .flatMap((ciclo) =>
      comMunicipio(dados, coordenadores).flatMap((coordenador) => {
        const situacao = situacaoDoRelatorio(dados, coordenador.id, ciclo, reaberturas, parametrosDaData);
        return situacao === 'nao_enviado' || situacao === 'reaberto' ? [{ coordenador, ciclo, situacao }] : [];
      }),
    );
}

/** O cartão 2 da Z1 (i4 p07): os coordenadores com a prévia do Indicador 3 abaixo de 90% no ciclo em andamento. */
export function coordenadoresComPreviaBaixa(dados: DadosSemaforo, coordenadores: readonly Coordenador[], p: Parametros = PARAMETROS_PADRAO): Coordenador[] {
  return comMunicipio(dados, coordenadores).filter((c) => {
    const previa = previaDoCoordenador(dados, c.id);
    return previa !== null && previa < p.faixas.cronograma.verde;
  });
}

// ---------------------------------------------------------------- resposta aos vermelhos

/** As tarefas do vermelho em que a gestora pedagógica atua com a gestora de referência, com o nome curto da tela. */
export const TAREFAS_DA_PEDAGOGICA: Partial<Record<TarefaResposta['chave'], string>> = {
  reuniao_secretaria: 'reunião com a Secretaria',
  plano_acao: 'plano de ação',
  visita_tecnica: 'visita técnica',
};

/**
 * T6-07: as tarefas abertas do vermelho nos municípios dela, pelo prazo. A do município que já saiu do vermelho (Sobral,
 * em recuperação) continua até a conclusão (V2 p14, regra 3) e é dela (V2 p4, "Tarefas de resposta: E (suas)").
 */
export function respostaAosVermelhos(dados: DadosSemaforo, municipios: readonly MunicipioSemaforo[]): TarefaResposta[] {
  const ids = new Set(municipios.map((m) => m.id));
  return dados.tarefas
    .filter((t) => t.cor === 'vermelho' && ids.has(t.municipio) && TAREFAS_DA_PEDAGOGICA[t.chave] && tarefaAberta(t))
    .sort((a, b) => a.prazo_em.localeCompare(b.prazo_em));
}
