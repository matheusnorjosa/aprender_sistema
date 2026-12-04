/**
 * As linhas da tabela de tarefas (desenho V3, p4 Z3; especificação de fidelidade de 02/12/2026, T3-04, T3-05 e X-01) e a
 * gestora de referência da demonstração. A tabela (`componentes/TabelaDeTarefas.tsx`) só desenha.
 *
 * As linhas juntam as tarefas do motor (`dados.tarefas`, Desenho V3 p. 14) com as séries que a tela calcula dos dados e
 * de `parametros.ts`: a próxima reunião de escuta, quando vence até o fim do ciclo (semestral no verde, trimestral no
 * amarelo e no vermelho: a série muda de período com a cor, decisão 13), e a pesquisa sem resposta do ciclo, que vale
 * para todas as cores e não é tarefa de cor (pergunta 10). Cada linha diz a evidência que a conclui (d3 p14).
 */
import { useCallback, useEffect } from 'react';
import { useSearchParams } from 'react-router';

import type { Pessoa } from '../dados/tipos';
import { periodoDoCiclo, valoresDoCiclo, type DadosSemaforo, type MunicipioSemaforo, type SituacaoMunicipio } from './dados';
import { usePerfil } from './navegacao';
import { gestoraDaDemonstracao } from './rede';
import { PARAMETROS_PADRAO, type Parametros } from './parametros';
import { diasUteis, periodicidadeDaCor, respostaPorCor, situacaoDaReuniao, somarMeses, tarefaAberta } from './regras';
import { useSemaforoDemo } from './SemaforoDemoContext';
import type { Cor, TarefaResposta } from './tipos';

export type TipoTarefa = 'resposta' | 'escuta' | 'pesquisa';
export type SituacaoDoPrazo = 'vencida' | 'vence_hoje' | 'no_prazo';

export interface LinhaTarefa {
  chave: string;
  tipo: TipoTarefa;
  municipio: MunicipioSemaforo;
  /** A cor em vigor do município. */
  cor: Cor;
  /** O texto da coluna Tarefa, com o prazo-regra entre parênteses ("Reunião com a Secretaria (5 dias úteis)"). */
  tarefa: string;
  /** Data (AAAA-MM-DD), ou data e hora (o prazo de 48 h, no motor do PR F); `null` = a reunião de escuta que nunca aconteceu. */
  prazo: string | null;
  situacao: SituacaoDoPrazo;
  /** "Evidência que conclui" (d3 p14). */
  evidencia: string;
  /** A tarefa do motor, nas linhas do tipo `resposta`. */
  resposta?: TarefaResposta;
}

const ORDEM: Record<SituacaoDoPrazo, number> = { vencida: 0, vence_hoje: 1, no_prazo: 2 };

/** A data do prazo, sem a hora. */
const diaDo = (prazo: string | null): string => (prazo ?? '').slice(0, 10);

function situacaoDoPrazo(prazo: string | null, hoje: string): SituacaoDoPrazo {
  if (prazo === null || diaDo(prazo) < hoje) return 'vencida';
  return diaDo(prazo) === hoje ? 'vence_hoje' : 'no_prazo';
}

/** O modelo da tarefa (d3 p14): o prazo-regra e a evidência que conclui. */
function modeloDaTarefa(t: Pick<TarefaResposta, 'cor' | 'chave'>, p: Parametros = PARAMETROS_PADRAO) {
  return respostaPorCor(p)[t.cor].tarefas.find((x) => x.chave === t.chave);
}

/**
 * O texto da coluna Tarefa (T3-05), com o prazo-regra entre parênteses, como no desenho ("(5 dias úteis)", "(48 h)").
 * Só o prazo em meses fica de fora: ele vira "no semestre" na visita técnica (T2-10). A devolutiva leva o nome do
 * desenho e do V2 p14, sem o prazo; a observação de formação, o nome do d3 p14, sem o prazo.
 */
function textoDaTarefa(t: TarefaResposta, p: Parametros): string {
  const modelo = modeloDaTarefa(t, p);
  switch (t.chave) {
    case 'devolutiva':
      return 'Devolutiva à Secretaria';
    case 'observacao_formacao':
    case 'acompanhar_comite':
      return t.titulo;
    case 'acompanhamento_quinzenal':
      return `${t.titulo} (a cada ${p.prazos_tarefas.acompanhamento_quinzenal.valor} dias)`;
    case 'visita_tecnica':
      return modelo ? `${t.titulo} (${modelo.prazo_texto})` : t.titulo;
    default:
      return modelo && modelo.prazo.tipo !== 'meses' ? `${t.titulo} (${modelo.prazo_texto.replace(/^em (até )?/, '')})` : t.titulo;
  }
}

/**
 * T3-05: a hora do prazo, com os minutos quando houver (" 17h", " 17h30"); o prazo só com o dia não tem hora (""). A
 * planilha da tela Tarefas usa a mesma, para não perder a hora que a tabela mostra.
 */
export const horaDoPrazo = (p: string): string =>
  p.length > 10 ? ` ${Number(p.slice(11, 13))}h${p.slice(14, 16) === '00' ? '' : p.slice(14, 16)}` : '';

/**
 * O município já respondeu à pesquisa do ciclo atual, pela conta do motor (o I5, "resposta à pesquisa"): a regra muda
 * num lugar só (o B1 passa a contar por município, S10).
 */
export function respondeuAPesquisa(dados: DadosSemaforo, m: MunicipioSemaforo, p: Parametros = PARAMETROS_PADRAO): boolean {
  return valoresDoCiclo(dados, m.id, dados.ciclo_atual, dados.data_referencia, p).resposta_pesquisa.ciclo_atual === true;
}

/**
 * As tarefas em aberto dos `municipios`, da mais urgente para a menos (T3-05): vencidas, as que vencem hoje e as no
 * prazo; dentro de cada uma, pelo prazo e pelo nome. No mesmo dia, as que têm hora vêm primeiro, pela hora.
 */
export function linhasDeTarefas(
  dados: DadosSemaforo,
  situacoes: readonly SituacaoMunicipio[],
  municipios: readonly MunicipioSemaforo[],
  p: Parametros = PARAMETROS_PADRAO,
): LinhaTarefa[] {
  const hoje = dados.data_referencia;
  const cores = new Map(situacoes.map((s) => [s.municipio, s.cor_vigente]));
  const corDe = (m: MunicipioSemaforo): Cor => cores.get(m.id) ?? 'verde';
  const porId = new Map(municipios.map((m) => [m.id, m]));
  const { fim, envio_pesquisa, prazo_pesquisa } = periodoDoCiclo(dados.ciclo_atual, p);
  const linhas: LinhaTarefa[] = [];

  for (const t of dados.tarefas) {
    const m = porId.get(t.municipio);
    if (!m || !tarefaAberta(t)) continue;
    const evidencia = modeloDaTarefa(t, p)?.evidencia ?? 'Registro';
    // d3 p14 ("Cor | Quem age | Tarefa criada"): a cor que criou a tarefa. A aberta segue depois da troca de cor (regra 3).
    linhas.push({ chave: `t${t.id}`, tipo: 'resposta', municipio: m, cor: t.cor, tarefa: textoDaTarefa(t, p), prazo: t.prazo_em, situacao: situacaoDoPrazo(t.prazo_em, hoje), evidencia, resposta: t });
  }

  // V2 p14: a reunião de escuta é recorrente (semestral no verde, trimestral no amarelo e no vermelho). Sem outra
  // marcada, a próxima vira tarefa quando vence até o fim do ciclo atual; a vencida também. A de depois fica para o
  // ciclo seguinte, para a lista não encher com todos os municípios.
  const limite = fim > hoje ? fim : hoje;
  for (const m of municipios) {
    const cor = corDe(m);
    const reunioes = dados.reunioes.filter((r) => r.municipio === m.id);
    if (reunioes.some((r) => situacaoDaReuniao(r, hoje) === 'agendada')) continue;
    const ultima = reunioes.reduce<string | null>((max, r) => (r.data <= hoje && (max === null || r.data > max) ? r.data : max), null);
    const prazo = ultima === null ? null : somarMeses(ultima, p.meses_entre_reunioes[cor]);
    if (prazo !== null && prazo > limite) continue;
    linhas.push({ chave: `e${m.id}`, tipo: 'escuta', municipio: m, cor, tarefa: `Reunião de escuta ${periodicidadeDaCor(cor)}`, prazo, situacao: situacaoDoPrazo(prazo, hoje), evidencia: 'Ata registrada' });
  }

  // A pesquisa do ciclo, depois do envio do link, enquanto o município não respondeu.
  if (hoje >= envio_pesquisa) {
    for (const m of municipios) {
      if (respondeuAPesquisa(dados, m, p)) continue;
      const tarefa = `Pesquisa sem resposta (${diasUteis(p.dias_uteis_pesquisa)})`;
      linhas.push({ chave: `p${m.id}`, tipo: 'pesquisa', municipio: m, cor: corDe(m), tarefa, prazo: prazo_pesquisa, situacao: situacaoDoPrazo(prazo_pesquisa, hoje), evidencia: 'Resposta do articulador' });
    }
  }

  return linhas.sort(
    (a, b) =>
      ORDEM[a.situacao] - ORDEM[b.situacao] ||
      diaDo(a.prazo).localeCompare(diaDo(b.prazo)) ||
      (b.prazo ?? '').length - (a.prazo ?? '').length ||
      (a.prazo ?? '').localeCompare(b.prazo ?? '') ||
      a.municipio.nome.localeCompare(b.municipio.nome, 'pt-BR') ||
      a.tarefa.localeCompare(b.tarefa, 'pt-BR'),
  );
}

/** O que não é da gestora de referência (d3 p14, "Quem age"): a observação de formação e acompanhar o caso no Comitê. */
export const DE_OUTROS: ReadonlySet<string> = new Set(['observacao_formacao', 'acompanhar_comite']);

export const carteiraDe = (dados: DadosSemaforo, gestora: number): MunicipioSemaforo[] =>
  dados.municipios.filter((m) => m.gestora_referencia === gestora);

/**
 * As tarefas da gestora de referência (T3-04): as de resposta à cor e a reunião de escuta da carteira. A pesquisa sem
 * resposta fica nas pendências; a observação de formação é da gestora pedagógica e dos coordenadores, e acompanhar o
 * caso é do Comitê (V2 p14).
 */
export function tarefasDaGestora(
  dados: DadosSemaforo,
  situacoes: readonly SituacaoMunicipio[],
  gestora: number,
  p: Parametros = PARAMETROS_PADRAO,
): LinhaTarefa[] {
  return linhasDeTarefas(dados, situacoes, carteiraDe(dados, gestora), p).filter(
    (l) => l.tipo !== 'pesquisa' && !DE_OUTROS.has(l.resposta?.chave ?? ''),
  );
}

/**
 * A gestora de referência da demonstração. O `?gestora=` do endereço é só a entrada: a escolhida fica na sessão
 * (`PerfilContext`), e o menu, a Ficha e um registro não a trocam. Sem nenhuma das duas, a mesma regra da Tela 5 e de
 * Municípios (`gestoraDaDemonstracao`): a primeira com tarefa vencida ou vencendo hoje. Na versão real, a carteira sai de
 * quem entrou (V2 10.4).
 */
export function useGestoraDaDemo(): { gestoras: Pessoa[]; gestora: Pessoa | undefined; escolher: (id: string) => void } {
  const { dados } = useSemaforoDemo();
  const { perfil, gestoraDaDemo: daSessao, escolherGestora } = usePerfil();
  const [busca, setBusca] = useSearchParams();
  const gestoras = dados.pessoas.filter((p) => dados.municipios.some((m) => m.gestora_referencia === p.id));
  const gestora = gestoraDaDemonstracao(dados, busca.get('gestora') ?? daSessao);
  const id = gestora === undefined ? undefined : String(gestora.id);
  // Na tela Tarefas, o `?gestora=` da SPE é filtro: só o perfil da gestora de referência grava a escolha.
  const daGestora = perfil.chave === 'gestora_referencia';
  useEffect(() => {
    if (daGestora && id !== undefined && id !== daSessao) escolherGestora(id);
  }, [daGestora, id, daSessao, escolherGestora]);
  const escolher = useCallback(
    (novo: string) => {
      escolherGestora(novo);
      setBusca({ gestora: novo }, { replace: true });
    },
    [escolherGestora, setBusca],
  );
  return { gestoras, gestora, escolher };
}

/**
 * V3 p. 8 (Z2) e V2 p. 4: na porta do coordenador, ele não escolhe quem é. Na demonstração, é o coordenador com mais
 * municípios (no empate, o de menor número). A Tela 7 e o sino usam o mesmo.
 */
export function coordenadorDaDemonstracao(dados: DadosSemaforo): number {
  const municipios = new Map<number, number>();
  for (const m of dados.municipios) {
    for (const c of new Set(m.projetos.map((p) => p.coordenador))) {
      if (c !== null) municipios.set(c, (municipios.get(c) ?? 0) + 1);
    }
  }
  return [...municipios].sort(([a, x], [b, y]) => y - x || a - b)[0]?.[0] ?? 0;
}
