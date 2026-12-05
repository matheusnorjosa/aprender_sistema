/**
 * As linhas da tabela de tarefas (desenho V3, p4 Z3; especificação de fidelidade de 02/12/2026, T3-04, T3-05 e X-01) e a
 * gestora de referência da demonstração. A tabela (`componentes/TabelaDeTarefas.tsx`) só desenha.
 *
 * As linhas juntam as tarefas do motor (`dados.tarefas`, Desenho V3 p. 14) com as séries que a tela calcula dos dados e
 * de `parametros.ts`: a próxima reunião de escuta, quando vence até o fim do ciclo (semestral no verde, trimestral no
 * amarelo e no vermelho: a série muda de período com a cor, decisão 13), e a pesquisa do ciclo, que vale para todas as
 * cores e não é tarefa de cor (pergunta 10): "Enviar a pesquisa do ciclo" no município sem envio registrado (d3 p14,
 * B1b) e, depois do envio, a pesquisa sem resposta até o prazo. Cada linha diz a evidência que a conclui (d3 p14).
 */
import { useCallback, useEffect } from 'react';
import { useSearchParams } from 'react-router';

import type { Pessoa } from '../dados/tipos';
import { envioDaPesquisa, periodoDoCiclo, valoresDoCiclo, type DadosSemaforo, type MunicipioSemaforo, type SituacaoMunicipio } from './dados';
import { usePerfil } from './navegacao';
import { gestoraDaDemonstracao } from './rede';
import { PARAMETROS_PADRAO, type Parametros } from './parametros';
import { cadaMeses, diasCorridos, diasUteis, ENVIO_DA_PESQUISA, periodicidadeDaCor, prazoDaPesquisa, respostaPorCor, situacaoDaReuniao, somarMeses, tarefaAberta } from './regras';
import { useSemaforoDemo } from './SemaforoDemoContext';
import type { Cor, Prazo, TarefaResposta } from './tipos';

/** `inicio`: o 1º contato com a SME de um município novo, que a gestora de referência abre na Tela 7.0 (D27). */
export type TipoTarefa = 'resposta' | 'escuta' | 'envio' | 'pesquisa' | 'inicio';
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

export function situacaoDoPrazo(prazo: string | null, hoje: string): SituacaoDoPrazo {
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
  const { fim, envio_previsto } = periodoDoCiclo(dados.ciclo_atual, p);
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

  // A pesquisa do ciclo (B1b): sem envio registrado, "Enviar a pesquisa do ciclo", que vence no início do ciclo (d3 p14);
  // com o envio, a pesquisa sem resposta, com o prazo do município (10 dias depois do envio dele); depois do prazo, a
  // linha fica, vencida, como o painel da gestora conta ("prazo encerrado").
  for (const m of municipios) {
    const envio = envioDaPesquisa(dados, m.id, dados.ciclo_atual, hoje);
    if (envio === null) {
      const { titulo: tarefa, evidencia } = ENVIO_DA_PESQUISA;
      linhas.push({ chave: `n${m.id}`, tipo: 'envio', municipio: m, cor: corDe(m), tarefa, prazo: envio_previsto, situacao: situacaoDoPrazo(envio_previsto, hoje), evidencia });
      continue;
    }
    const prazo = prazoDaPesquisa(envio, p);
    if (respondeuAPesquisa(dados, m, p)) continue;
    const tarefa = `Pesquisa sem resposta (${diasCorridos(p.dias_pesquisa)})`;
    linhas.push({ chave: `p${m.id}`, tipo: 'pesquisa', municipio: m, cor: corDe(m), tarefa, prazo, situacao: situacaoDoPrazo(prazo, hoje), evidencia: 'Resposta do articulador' });
  }

  return linhas.sort(porUrgencia);
}

/** O que não é da gestora de referência (d3 p14, "Quem age"): a observação de formação e acompanhar o caso no Comitê. */
export const DE_OUTROS: ReadonlySet<string> = new Set(['observacao_formacao', 'acompanhar_comite']);

/** A ordem da lista (T3-05): a situação, o dia do prazo, a hora, o nome do município e o da tarefa. */
export const porUrgencia = (a: LinhaTarefa, b: LinhaTarefa): number =>
  ORDEM[a.situacao] - ORDEM[b.situacao] ||
  diaDo(a.prazo).localeCompare(diaDo(b.prazo)) ||
  (b.prazo ?? '').length - (a.prazo ?? '').length ||
  (a.prazo ?? '').localeCompare(b.prazo ?? '') ||
  a.municipio.nome.localeCompare(b.municipio.nome, 'pt-BR') ||
  a.tarefa.localeCompare(b.tarefa, 'pt-BR');

export const carteiraDe = (dados: DadosSemaforo, gestora: number): MunicipioSemaforo[] =>
  dados.municipios.filter((m) => m.gestora_referencia === gestora);

/**
 * As tarefas da gestora de referência (T3-04): as de resposta à cor, a reunião de escuta e o envio da pesquisa (B1b) da
 * carteira. A pesquisa sem resposta fica nas pendências; a observação de formação é da gestora pedagógica e dos coordenadores, e acompanhar o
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

// O coordenador da porta (a Tela 7 e o sino usam o mesmo) mora com as contas das telas do coordenador.
export { coordenadorDaDemonstracao } from './cicloDoCoordenador';

/** Uma linha da tabela "Resposta a cada cor: motor de tarefas" (d3 p14). */
export interface LinhaDaRespostaACadaCor {
  cor: Cor;
  quem: string;
  tarefa: string;
  prazo: string;
  evidencia: string;
}

/** O prazo como na coluna do d3 p14: "48 h", "5 dias", "10 dias úteis", "No ciclo (75 dias)", "No semestre", "Próximo Comitê". */
function prazoDaTabela(prazo: Prazo): string {
  switch (prazo.tipo) {
    case 'horas':
      return `${prazo.valor} h`;
    case 'dias':
      return prazo.valor === 75 ? 'No ciclo (75 dias)' : `${prazo.valor} ${prazo.valor === 1 ? 'dia' : 'dias'}`;
    case 'dias_uteis':
      return diasUteis(prazo.valor);
    case 'comite':
      return 'Próximo Comitê';
    case 'meses':
      return prazo.valor === 6 ? 'No semestre' : `Em ${prazo.valor} ${prazo.valor === 1 ? 'mês' : 'meses'}`;
  }
}

/**
 * As linhas do d3 p14, na ordem dele, com os prazos e as reuniões de `p` (a Tela 11). A 1ª linha, enviar a pesquisa do
 * ciclo, vale para todas as cores (pergunta 10) e não é tarefa de cor no motor: a pesquisa sem resposta aparece na lista
 * de tarefas, no tipo dela. A reunião de escuta é a série calculada (`linhasDeTarefas`); o nome do d3 p14 ("passa a
 * trimestral", "semestral") só vale com o período do desenho, e com outro a linha diz "a cada N meses".
 */
export function linhasDaRespostaACadaCor(p: Parametros = PARAMETROS_PADRAO): LinhaDaRespostaACadaCor[] {
  const tabela = respostaPorCor(p);
  const daCor = (cor: Cor): LinhaDaRespostaACadaCor[] =>
    tabela[cor].tarefas.map((t) => ({
      cor,
      quem: t.quem_age,
      tarefa: t.chave === 'devolutiva' ? 'Devolutiva à Secretaria' : t.titulo,
      prazo: t.chave === 'acompanhamento_quinzenal' ? `A cada ${prazoDaTabela(t.prazo)}, até sair do vermelho` : prazoDaTabela(t.prazo),
      evidencia: t.evidencia,
    }));
  const escuta = (cor: Cor, doDesenho: string, meses: number): LinhaDaRespostaACadaCor => {
    const n = p.meses_entre_reunioes[cor];
    const tarefa = n === meses ? doDesenho : `Reunião de escuta ${cadaMeses(n)}`;
    const prazo = cor === 'verde' && n === 6 ? 'Dentro do semestre' : `A${cadaMeses(n).slice(1)}`;
    return { cor, quem: 'Gestora de referência', tarefa, prazo, evidencia: 'Ata registrada' };
  };
  const amarelo = daCor('amarelo');
  const comite = amarelo.filter((l) => l.tarefa === 'Acompanhar o caso no Comitê');
  return [
    { cor: 'verde', quem: 'Gestora de referência', tarefa: 'Enviar a pesquisa do ciclo', prazo: 'Início de cada ciclo', evidencia: 'Envio registrado' },
    escuta('verde', 'Reunião de escuta semestral', 6),
    ...amarelo.filter((l) => !comite.includes(l)),
    escuta('amarelo', 'Reunião de escuta passa a trimestral', 3),
    ...comite,
    ...daCor('vermelho'),
    escuta('vermelho', 'Reunião de escuta trimestral', 3),
  ];
}
