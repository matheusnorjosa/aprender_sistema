/**
 * Tela 6 · Painel da gestora pedagógica (desenho V3, p7; especificação de fidelidade de 02/12/2026, T6-02 a T6-07 e
 * X-04): as contas da tela, sem React. DADOS SIMULADOS.
 *
 * - Quem observar: 1 observação de formação por coordenador por semestre do calendário (V2, coleta 6); o coordenador
 *   com município em amarelo ou vermelho precisa de uma no ciclo atual (V2 p14, tarefa do amarelo), e vem primeiro.
 * - Relatórios mensais: um por coordenador e município (PR B1). Enviado quando chegaram os de todos os municípios do
 *   coordenador no mês; faltando algum, no prazo até o 5º dia útil do mês seguinte, "vence hoje" no dia e atrasado depois; "reaberto"
 *   quando a gestora pedagógica o reabriu (só ela reabre).
 * - Resposta aos vermelhos: as tarefas abertas do vermelho em que ela atua com a gestora de referência (reunião com a
 *   Secretaria, plano de ação e visita técnica), nos municípios dela.
 *
 * Os coordenadores dela são os de uma gerência (`Coordenador.gerencia`, o cadastro do ICA): na demonstração, a primeira
 * que tem município em vermelho. Na versão real, a gestora pedagógica sai de quem entrou.
 */
import type { Coordenador } from '../dados/tipos';
import { formatarDia } from '../ica/componentes/estilos';
import { periodoDoCiclo, type DadosSemaforo, type MunicipioSemaforo, type NumerosDoMes, type SituacaoMunicipio } from './dados';
import { prazoDoRelatorio, somarDias, somarMeses, tarefaAberta } from './regras';
import type { Cor, TarefaResposta } from './tipos';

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

/** A reabertura de um relatório enviado, que fica na auditoria. */
export interface Reabertura {
  coordenador: number;
  /** AAAA-MM. */
  mes: string;
  motivo: string;
  /** AAAA-MM-DD. */
  em: string;
  /** Os municípios cujo relatório o coordenador já reenviou depois da reabertura. */
  reenviados?: number[];
  /**
   * AAAA-MM-DD: o coordenador reenviou os relatórios de todos os municípios (`relatoriosEsperados`) depois da reabertura
   * (volta a "enviado"; a reabertura fica).
   */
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

/** "novembro"; com o ano, "novembro de 2026". */
export function nomeDoMes(mes: string, comAno = false): string {
  return new Date(`${mes}-01T12:00:00Z`).toLocaleDateString('pt-BR', { month: 'long', ...(comAno && { year: 'numeric' }), timeZone: 'UTC' });
}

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

/**
 * As datas (AAAA-MM-DD) das observações de formação do município, da mais antiga à mais nova: as registradas na Tela 6
 * (também as da amostra semestral, que não têm tarefa a concluir) e as tarefas "observação de formação" concluídas
 * (V2 p14). A tarefa que uma observação concluiu não se repete: ela fecha no dia da observação, ou no dia em que nasceu
 * (`SemaforoDemoContext`, ação `observacao`).
 */
export function datasDasObservacoes(dados: DadosSemaforo, observacoes: readonly ObservacaoFormacao[], municipio: number): string[] {
  const doMunicipio = observacoes.filter((o) => o.municipio === municipio).map((o) => o.data);
  const tarefas = dados.tarefas.flatMap((t) =>
    t.municipio === municipio &&
    t.chave === 'observacao_formacao' &&
    t.concluida_em !== null &&
    !doMunicipio.some((d) => (d < t.criada_em ? t.criada_em : d) === t.concluida_em)
      ? [t.concluida_em]
      : [],
  );
  return [...new Set([...tarefas, ...doMunicipio])].sort();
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

// ---------------------------------------------------------------- relatórios mensais

export type SituacaoRelatorio = 'enviado' | 'reaberto' | 'atrasado' | 'vence_hoje' | 'no_prazo';

/**
 * PR B1: os relatórios que o coordenador deve no mês, um por município dele: os que o sistema conhece no mês
 * (`do_sistema`, decisões 81 e 82, só nos meses do ciclo em andamento). Fora dele, nenhum.
 */
export function relatoriosEsperados(dados: DadosSemaforo, coordenador: number, mes: string): NumerosDoMes[] {
  return dados.do_sistema.filter((n) => n.mes === mes && n.coordenador === coordenador);
}

/** PR B1: dos relatórios esperados do coordenador no mês (`relatoriosEsperados`), quantos já chegaram. */
export function municipiosEnviados(dados: DadosSemaforo, coordenador: number, mes: string): { enviados: number; esperados: number } {
  const chegaram = dados.relatorios.filter((r) => r.coordenador === coordenador && r.mes === mes);
  const esperados = relatoriosEsperados(dados, coordenador, mes);
  const enviados = esperados.filter((n) => chegaram.some((r) => r.municipio === n.municipio)).length;
  // No mês sem esperados (antes do ciclo em andamento), conta o que chegou.
  return esperados.length > 0 ? { enviados, esperados: esperados.length } : { enviados: chegaram.length, esperados: 0 };
}

/**
 * O relatório do coordenador no mês (AAAA-MM), na data de referência dos dados. Enviado quando chegou o de cada município
 * esperado (`relatoriosEsperados`); no mês sem esperados (antes do ciclo em andamento), quando chegou algum.
 */
export function situacaoDoRelatorio(
  dados: DadosSemaforo,
  coordenador: number,
  mes: string,
  reaberturas: readonly Reabertura[],
): SituacaoRelatorio {
  if (reaberturas.some((r) => r.coordenador === coordenador && r.mes === mes && !r.reenviado_em)) return 'reaberto';
  const { enviados, esperados } = municipiosEnviados(dados, coordenador, mes);
  if (esperados > 0 ? enviados === esperados : enviados > 0) return 'enviado';
  const prazo = prazoDoRelatorio(mes);
  const hoje = dados.data_referencia;
  return hoje > prazo ? 'atrasado' : hoje === prazo ? 'vence_hoje' : 'no_prazo';
}

/** O mês do resumo (T6-06): o anterior ao de hoje. */
export function mesDoResumo(hoje: string): string {
  return somarMeses(hoje, -1).slice(0, 7);
}

/**
 * X-04: os meses em que algum dos coordenadores mandou relatório, mais o do resumo, do mais novo ao mais antigo. O mês
 * sem relatório de ninguém (as férias de janeiro) fica de fora: sem formação, não há relatório a mandar.
 */
export function mesesDosRelatorios(dados: DadosSemaforo, coordenadores: readonly Coordenador[]): string[] {
  const ids = new Set(coordenadores.map((c) => c.id));
  const resumo = mesDoResumo(dados.data_referencia);
  const meses = new Set([resumo, ...dados.relatorios.filter((r) => ids.has(r.coordenador)).map((r) => r.mes)]);
  return [...meses].filter((m) => m <= resumo).sort().reverse();
}

/** "Relatórios mensais atrasados" no semestre de hoje: um por coordenador e mês, do mês mais novo ao mais antigo. */
export function relatoriosAtrasados(
  dados: DadosSemaforo,
  coordenadores: readonly Coordenador[],
  reaberturas: readonly Reabertura[],
): { coordenador: Coordenador; mes: string }[] {
  const desde = semestreDe(dados.data_referencia).inicio.slice(0, 7);
  return mesesDosRelatorios(dados, coordenadores)
    .filter((m) => m >= desde)
    .flatMap((mes) =>
      coordenadores.filter((c) => situacaoDoRelatorio(dados, c.id, mes, reaberturas) === 'atrasado').map((coordenador) => ({ coordenador, mes })),
    );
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
