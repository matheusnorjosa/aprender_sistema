/**
 * Estado da sessão da demonstração do Semáforo (DADOS SIMULADOS).
 *
 * Fica só na memória da aba: respostas à pesquisa, ocorrências (e a resposta a elas), relatórios mensais,
 * reuniões de escuta (marcadas e com ata), as datas do Comitê, as decisões do Comitê, e as observações de formação e
 * as reaberturas de relatório da gestora pedagógica (Tela 6) registradas na tela entram aqui, e a cor sugerida é
 * recalculada na hora. Um vermelho na hora (um indicador em vermelho ou três amarelos)
 * muda também a cor oficial, com as tarefas (decisões 38 e 39). O provider mora nas rotas do Semáforo: sair do
 * Semáforo (ir ao ICA, por exemplo) ou recarregar a página volta ao original. Nada é gravado no banco.
 *
 * Tudo o que é registrado leva a data de "hoje" da demonstração (`dados.data_referencia`, 07/12/2026), não
 * a do relógio: assim os prazos e o ciclo batem com a história que está na tela. A data escolhida (ocorrência,
 * reunião) e o mês do relatório ficam no ciclo em andamento: o ciclo já publicado não é recalculado.
 *
 * Os parâmetros da Tela 11 (Administração, PR P2) também moram aqui: valem só no ciclo aberto (a cor sugerida dele,
 * as tarefas que nascem, os prazos dos registros novos e o das respostas à pesquisa que já estavam nele), com a lista
 * das alterações. Salvar não muda a cor em vigor: quem decide é o Comitê.
 */
/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useMemo, useReducer, useState, type JSX, type ReactNode } from 'react';
import type { Coordenador } from '../dados/tipos';
import {
  aplicarVermelhoAutomatico,
  avaliarMunicipio,
  concluirTarefaNaLista,
  destaqueNaFila,
  doSistema,
  envioDaPesquisa,
  gerarDadosSemaforo,
  NO_COMECO,
  ordenarFila,
  periodoDoCiclo,
  prazoDaPesquisaNoMunicipio,
  tarefasDepoisDaPublicacao,
  type DadosSemaforo,
  type MomentoReservado,
  type OcorrenciaDaEscuta,
  type ReuniaoComite,
  type ReuniaoEscuta,
  type SituacaoMunicipio,
} from './dados';
import { errosDoRelatorioDoCiclo } from './cicloDoCoordenador';
import { nomeDoMunicipio } from './componentes/corEAlerta';
import { diaDaConsolidacao, faseDoCiclo, type Conferencia, type FaseCiclo, type MarcosDoCiclo } from './fases';
import { articuladoresDe, estadoDoLink } from './linkDaPesquisa';
import { PARAMETROS_PADRAO, type Parametros } from './parametros';
import {
  coordenadoresDaPedagogica,
  errosDaObservacao,
  nomeDoMes,
  observacoesIniciais,
  type CampoObrigatorio,
  type NovaObservacao,
  type ObservacaoFormacao,
  type Reabertura,
} from './pedagogica';
import { comSituacaoDasAcoes } from './acoesDoCoordenador';
import { comPrazoDoContato, type ColetasDoRegistro } from './registroDoCoordenador';
import { DIAS_ENTRE_REUNIOES, lista, periodicidadeDaCor, proximaDaSerie, statusDaOcorrencia, tarefaAberta, validarDecisao } from './regras';
import type {
  AcaoDoPlanoDeAcao,
  Ciclo,
  Cor,
  JustificativaNaoRealizado,
  DecisaoComite,
  EnvioPesquisa,
  NumerosCronograma,
  Ocorrencia,
  OrigemOcorrencia,
  PlanoDeAcao,
  RelatorioMensal,
  RespostaPesquisa,
  StatusOcorrencia,
  TipoOcorrencia,
} from './tipos';

export type { FaseCiclo } from './fases';

/** As fases que a faixa da demonstração da Tela 1 deixa escolher (a publicada vem do "Publicar Semáforo"). */
export type FaseDaDemonstracao = Exclude<FaseCiclo, 'publicado'>;

/** A cor que o Comitê confirmou para o município no ciclo atual, ainda sem publicar (confirmar é separado de publicar). */
export interface Confirmacao {
  cor: Cor;
  justificativa: string | null;
  /** A cor sugerida que o Comitê viu ao confirmar: se um dado novo ou um parâmetro a muda, a confirmação cai. */
  sugerida: Cor;
}

export interface EstadoSemaforoDemo {
  /** Os dados como vieram do gerador (não mudam na sessão). */
  original: DadosSemaforo;
  /** Os dados com o que foi registrado na sessão. */
  dados: DadosSemaforo;
  /** O que foi registrado na tela do relatório mensal, do mais novo ao mais antigo. */
  anotacoes: Anotacao[];
  /** Os parâmetros que valem no ciclo aberto (Tela 11). */
  parametros: Parametros;
  /** As alterações dos parâmetros, da mais nova à mais antiga. */
  alteracoes: Alteracao[];
  /** Tela 6: as observações de formação registradas na sessão (as da demonstração ficam no provider). */
  observacoes: ObservacaoFormacao[];
  /** Tela 6: as reaberturas de relatório do ciclo, que ficam na auditoria. */
  reaberturas: Reabertura[];
  /** As cores confirmadas no Comitê e ainda não publicadas, por município. */
  confirmacoes: Readonly<Record<number, Confirmacao>>;
  /**
   * Os municípios que a SPE convocou para o Comitê extraordinário em curso (P9 e decisão 41); `null` = o Comitê em curso
   * é o ordinário. A lista é a da convocação: um vermelho imediato que chega depois espera outra convocação.
   */
  convocados: readonly number[] | null;
  /** As devolutivas trimestrais registradas na sessão (D8), da mais antiga à mais nova. */
  devolutivas: Devolutiva[];
  /** "Salvar rascunho" da Tela 9, por município. */
  rascunhos: Readonly<Record<number, RascunhoEscuta>>;
  /** As fases do ciclo atual (`fases.ts`): consolidação, a conferência da SPE e a publicação do Comitê ordinário. */
  marcos: MarcosDoCiclo;
  /** Os planos de ação cadastrados na sessão (X-06), do mais antigo ao mais novo; o último do município é o que vale. */
  planos: PlanoDeAcao[];
}

/** Plano, pergunta 15: a devolutiva trimestral que a gestora de referência registra para um coordenador. */
export interface Devolutiva {
  id: number;
  coordenador: number;
  /** Data (AAAA-MM-DD) do registro: o "hoje" da demonstração. */
  data: string;
  texto: string;
}

/** Uma linha de "Últimas alterações" e da auditoria: "28/11 · SPE · prazo da pesquisa 7 → 10 dias". */
export interface Alteracao {
  /** AAAA-MM-DD. */
  data: string;
  quem: string;
  oque: string;
  de?: string;
  para?: string;
}

/**
 * Um registro da sessão: em que formulário (cada porta mostra só as anotações dos formulários dela) e quem registrou
 * (o perfil do "Ver como"), para a auditoria da Tela 11.
 */
export interface Anotacao {
  formulario: 'relatorio' | 'ocorrencia' | 'marcar' | 'ata';
  texto: string;
  quem: string;
}

/** As duas linhas de exemplo do desenho (V3, p. 12); números e nomes são ilustrativos. */
export const ALTERACOES_DE_EXEMPLO: readonly Alteracao[] = [
  { data: '2026-11-28', quem: 'SPE', oque: 'prazo da pesquisa', de: '7 dias', para: '10 dias' },
  { data: '2026-11-14', quem: 'SPE', oque: 'feriado estadual incluído' },
];

export type AcaoSemaforoDemo =
  /** B1b: a gestora de referência registra o envio da pesquisa do município (um envio por articulador). */
  | { tipo: 'envio'; envios: readonly EnvioPesquisa[] }
  | { tipo: 'resposta'; resposta: RespostaPesquisa }
  | { tipo: 'ocorrencia'; ocorrencia: Ocorrencia }
  | { tipo: 'resposta_ocorrencia'; id: number; respondida_em: string }
  | { tipo: 'rever_tipo'; id: number; novo: TipoOcorrencia }
  | { tipo: 'status_ocorrencia'; id: number; status: StatusOcorrencia; respondida_em: string | null; encaminhada_em?: string }
  | { tipo: 'relatorio'; relatorio: RelatorioMensal }
  | { tipo: 'reuniao'; reuniao: ReuniaoEscuta }
  | { tipo: 'ata'; id: number; ata: NovaAta; ata_em: string }
  | { tipo: 'comite'; comite: ReuniaoComite }
  | { tipo: 'decisao'; decisao: DecisaoComite }
  | { tipo: 'concluir_tarefa'; id: number; evidencia: string; em: string }
  | { tipo: 'cancelar_tarefa'; id: number; justificativa: string; em: string }
  | { tipo: 'devolutiva'; devolutiva: Devolutiva }
  | { tipo: 'anotacao'; anotacao: Anotacao }
  | { tipo: 'coordenador'; mudar: (c: ColetasDoRegistro) => ColetasDoRegistro }
  | { tipo: 'parametros'; parametros: Parametros; alteracoes: readonly Alteracao[] }
  | { tipo: 'observacao'; observacao: ObservacaoFormacao }
  | { tipo: 'reabertura'; reabertura: Reabertura }
  /** Tela 7.3: o coordenador envia o relatório do ciclo (todos os municípios dele no ciclo), com as justificativas. */
  | { tipo: 'relatorio_ciclo'; coordenador: number; ciclo: Ciclo; justificativas: readonly JustificativaNaoRealizado[]; em: string }
  | { tipo: 'escuta'; reuniao: ReuniaoEscuta; ocorrencias: Ocorrencia[] }
  | { tipo: 'rascunho'; municipio: number; rascunho: RascunhoEscuta | null }
  | { tipo: 'conferencia'; conferencia: Conferencia }
  /** Só na demonstração: põe o ciclo aberto, em consolidação ou em Comitê (com `conferencia`, se ainda não houver). */
  | { tipo: 'fase_da_demonstracao'; fase: FaseDaDemonstracao; conferencia: Conferencia }
  | { tipo: 'plano'; plano: PlanoDeAcao }
  | { tipo: 'confirmacao'; municipio: number; confirmacao: Confirmacao }
  /** A SPE convoca o Comitê extraordinário com estes municípios (pergunta 9). */
  | { tipo: 'convocacao'; municipios: readonly number[] }
  /** Tira as confirmações dos municípios publicados; `ciclo` = foi o Comitê ordinário (o ciclo inteiro), em `em`. */
  | { tipo: 'publicacao'; municipios: readonly number[]; ciclo: boolean; em: string }
  | { tipo: 'restaurar' };

/**
 * V2 p14: a reunião com a Secretaria se conclui com a "Ata registrada". A ata de uma reunião no município (a Tela 9 é
 * onde ela é registrada), feita do dia em que a tarefa nasceu em diante, conclui a que está aberta.
 */
function concluirReuniaoComSecretaria(dados: DadosSemaforo, r: Pick<ReuniaoEscuta, 'municipio' | 'data'>, ataEm: string): DadosSemaforo {
  const tarefas = dados.tarefas.map((t) =>
    t.municipio === r.municipio && t.chave === 'reuniao_secretaria' && tarefaAberta(t) && r.data >= t.criada_em
      ? { ...t, concluida_em: ataEm, evidencia: `Ata da reunião de ${r.data.split('-').reverse().join('/')}` }
      : t,
  );
  return { ...dados, tarefas };
}

/**
 * O começo da demonstração. Em 07/12 o Ciclo 4 · 2026 ainda está aberto (a consolidação começa no dia 75, 02/01/2027,
 * d3 p16): a demonstração leva o ciclo ao dia 75 e abre "em consolidação", com o "Conferi: abrir o Comitê" da SPE na
 * Tela 1 (pergunta 8). Fica em "Para validar".
 *
 * E abre com o Comitê ordinário pela metade, como o "42 de 60" do desenho: a cor sugerida já vem confirmada, menos no
 * topo da fila da Tela 1 (quem espera o Comitê, mudou de cor, está em recuperação ou tem tarefa vencida ou vencendo
 * hoje; `destaqueNaFila`), nos cartões que cada coluna mostra ao abrir (os `NO_COMECO` primeiros, na ordem de
 * `pesoNaFila`: como no desenho, nenhum deles com o selo "confirmada") e em quem já tem cor publicada neste ciclo. Assim,
 * depois do "Conferi", o "Publicar Semáforo" em lote fica a poucas confirmações.
 */
export function estadoInicial(original: DadosSemaforo): EstadoSemaforoDemo {
  // Com os parâmetros padrão, os do começo da demonstração.
  // B6: a demonstração abre em consolidação: a sugerida segue as 5 regras do V3.
  const situacoes = original.municipios.map((m) => avaliarMunicipio(original, m.id, PARAMETROS_PADRAO, { cicloAtualFechado: true }));
  const nome = new Map(original.municipios.map((m) => [m.id, nomeDoMunicipio(m)]));
  const confirmacoes: Record<number, Confirmacao> = {};
  // Quantos de cada cor já passaram na fila: os `NO_COMECO` primeiros são os que a coluna mostra ao abrir.
  const vistos = new Map<Cor, number>();
  for (const s of ordenarFila(original, situacoes, (id) => nome.get(id)!)) {
    const sugerida = s.ciclos.at(-1)!.resultado.cor;
    const posicao = vistos.get(sugerida) ?? 0;
    vistos.set(sugerida, posicao + 1);
    if (posicao < NO_COMECO || Object.values(destaqueNaFila(original, s)).some(Boolean) || corConfirmada(s, {}) !== null) continue;
    confirmacoes[s.municipio] = { cor: sugerida, justificativa: null, sugerida };
  }
  return {
    original,
    dados: original,
    anotacoes: [],
    parametros: PARAMETROS_PADRAO,
    alteracoes: [...ALTERACOES_DE_EXEMPLO],
    confirmacoes,
    convocados: null,
    observacoes: [],
    reaberturas: [],
    devolutivas: [],
    rascunhos: {},
    marcos: { consolidacao_em: diaDaConsolidacao(original.ciclo_atual), conferencia: null, publicado_em: null },
    planos: [],
  };
}

export function reducerSemaforoDemo(estado: EstadoSemaforoDemo, acao: AcaoSemaforoDemo): EstadoSemaforoDemo {
  const d = estado.dados;
  // Depois de um dado novo, o vermelho na hora muda a cor oficial na data do dado (decisões 38 e 39). A cor que o Comitê
  // já tinha confirmado para o município sai: com o dado novo, ele confirma de novo, sobre a sugerida de agora.
  const comDado = (depois: DadosSemaforo, municipio: number, data: string): EstadoSemaforoDemo => ({
    ...estado,
    dados: aplicarVermelhoAutomatico(depois, municipio, data, estado.parametros),
    confirmacoes: Object.fromEntries(Object.entries(estado.confirmacoes).filter(([id]) => Number(id) !== municipio)),
  });
  switch (acao.tipo) {
    // O envio não muda a cor (o I5 passa de sem dado a pendente): não refaz o vermelho na hora nem tira a confirmação.
    case 'envio':
      return { ...estado, dados: { ...d, envios: [...d.envios, ...acao.envios] } };
    case 'resposta':
      return comDado({ ...d, respostas: [...d.respostas, acao.resposta] }, acao.resposta.municipio, acao.resposta.respondida_em);
    // B5 (d3 p13 e p14, regra 2): o vermelho na hora e as tarefas contam do dia do registro (hoje), não do dia do fato.
    case 'ocorrencia':
      return comDado({ ...d, ocorrencias: [...d.ocorrencias, acao.ocorrencia] }, acao.ocorrencia.municipio, d.data_referencia);
    case 'resposta_ocorrencia': {
      const ocorrencias = d.ocorrencias.map((o) => (o.id === acao.id ? { ...o, respondida_em: acao.respondida_em } : o));
      return { ...estado, dados: { ...d, ocorrencias } };
    }
    case 'rever_tipo': {
      const o = d.ocorrencias.find((x) => x.id === acao.id);
      if (!o) return estado;
      const ocorrencias = d.ocorrencias.map((x) =>
        x === o
          ? {
              ...x,
              tipo: acao.novo,
              tipo_original: x.tipo_original ?? x.tipo,
              tipo_revisto_em: d.data_referencia,
            }
          : x,
      );
      // Plano, pergunta 16: para leve, a sugerida é recalculada e a cor em vigor fica com o Comitê (o vermelho não cai
      // sozinho); para reclamação, é dado novo, e o vermelho na hora vale (decisão 38).
      return comDado({ ...d, ocorrencias }, o.municipio, d.data_referencia);
    }
    case 'status_ocorrencia': {
      // A resposta não muda a cor: só o tempo de resposta (decisão 50). O encaminhamento guarda quando aconteceu.
      const { status, respondida_em, encaminhada_em } = acao;
      const ocorrencias = d.ocorrencias.map((o) =>
        o.id === acao.id ? { ...o, status, respondida_em, ...(encaminhada_em && { encaminhada_em }) } : o,
      );
      return { ...estado, dados: { ...d, ocorrencias } };
    }
    case 'relatorio': {
      // O relatório do mesmo coordenador, município e mês substitui o anterior nas contas (o coordenador corrigiu).
      // Decisão 57: o anterior não some; fica em `relatorios_corrigidos`, com o dia da correção.
      const { municipio, coordenador, mes } = acao.relatorio;
      const mesmo = (r: RelatorioMensal): boolean => r.municipio === municipio && r.coordenador === coordenador && r.mes === mes;
      const corrigidos = d.relatorios.filter(mesmo).map((r) => ({ ...r, corrigido_em: d.data_referencia }));
      // A reabertura da Tela 6 é do relatório do ciclo (i4 p07): o reenvio dele é da Tela 7.3 (frente L), e não do
      // relatório mensal.
      return {
        ...comDado(
          {
            ...d,
            relatorios: [...d.relatorios.filter((r) => !mesmo(r)), acao.relatorio],
            relatorios_corrigidos: [...d.relatorios_corrigidos, ...corrigidos],
          },
          municipio,
          d.data_referencia,
        ),
      };
    }
    case 'reuniao': {
      const { reuniao } = acao;
      const dados = { ...d, reunioes: [...d.reunioes, reuniao] };
      return { ...estado, dados: reuniao.ata_em === null ? dados : concluirReuniaoComSecretaria(dados, reuniao, reuniao.ata_em) };
    }
    case 'ata': {
      const reunioes = d.reunioes.map((r) => (r.id === acao.id ? { ...r, ...acao.ata, ata_em: acao.ata_em } : r));
      const reuniao = d.reunioes.find((r) => r.id === acao.id);
      const dados = { ...d, reunioes };
      return { ...estado, dados: reuniao ? concluirReuniaoComSecretaria(dados, reuniao, acao.ata_em) : dados };
    }
    case 'comite': {
      const outros = d.comites.filter((c) => c.id !== acao.comite.id);
      return { ...estado, dados: { ...d, comites: [...outros, acao.comite] } };
    }
    case 'decisao': {
      // A decisão nova entra no registro; as tarefas seguem o d3 p14 (`tarefasDepoisDaPublicacao`): confirmar a mesma
      // cor no mesmo ciclo não mexe nelas; nascem as da cor publicada, menos as que já estão abertas (regra 5); as
      // abertas seguem até a conclusão ou o cancelamento justificado pela SPE (regra 3).
      const nova = acao.decisao;
      const anterior = d.decisoes.filter((x) => x.municipio === nova.municipio).at(-1) ?? null;
      return {
        ...estado,
        dados: {
          ...d,
          decisoes: [...d.decisoes, nova],
          tarefas: tarefasDepoisDaPublicacao(d.tarefas, anterior, nova, estado.parametros),
        },
      };
    }
    case 'concluir_tarefa': {
      // A série do acompanhamento quinzenal continua enquanto o município está no vermelho (d3 p14, regra 4).
      const municipio = d.tarefas.find((t) => t.id === acao.id)?.municipio;
      const emVermelho = d.decisoes.filter((x) => x.municipio === municipio).at(-1)?.cor_publicada === 'vermelho';
      const tarefas = concluirTarefaNaLista(d.tarefas, acao.id, acao.evidencia, acao.em, emVermelho, estado.parametros);
      return { ...estado, dados: { ...d, tarefas } };
    }
    case 'plano': {
      // d3 p14: "Plano cadastrado" conclui a tarefa do plano de ação aberta.
      const { plano } = acao;
      const evidencia = `Plano cadastrado: ${plano.acoes.length === 1 ? '1 ação' : `${plano.acoes.length} ações`}, pactuado em ${dataBr(plano.pactuado_em)}`;
      const tarefas = d.tarefas.map((t) =>
        t.municipio === plano.municipio && t.chave === 'plano_acao' && tarefaAberta(t) ? { ...t, concluida_em: plano.registrado_em, evidencia } : t,
      );
      return { ...estado, dados: { ...d, tarefas }, planos: [...estado.planos, plano] };
    }
    case 'cancelar_tarefa': {
      // V2 p14, regra 3: a SPE cancela com justificativa. Decisão 57: a tarefa fica guardada, com o motivo.
      const { justificativa, em } = acao;
      const tarefas = d.tarefas.map((t) => (t.id === acao.id ? { ...t, encerramento: { motivo: 'cancelada_spe' as const, em, justificativa } } : t));
      // d3 p14, regra 4: a série do quinzenal só acaba quando o município volta a verde; cancelar um acompanhamento
      // encerra só aquele, e no vermelho nasce o seguinte, como na conclusão.
      const cancelada = d.tarefas.find((t) => t.id === acao.id);
      const emVermelho = d.decisoes.filter((x) => x.municipio === cancelada?.municipio).at(-1)?.cor_publicada === 'vermelho';
      if (cancelada?.chave === 'acompanhamento_quinzenal' && emVermelho) {
        tarefas.push(proximaDaSerie(cancelada, proximoId(d.tarefas), em, estado.parametros));
      }
      return { ...estado, dados: { ...d, tarefas } };
    }
    case 'devolutiva':
      return { ...estado, devolutivas: [...estado.devolutivas, acao.devolutiva] };
    case 'anotacao':
      return { ...estado, anotacoes: [acao.anotacao, ...estado.anotacoes] };
    case 'coordenador': {
      const { acoes_plano, registros, cartoes, datas_ancora, municipios } = acao.mudar(d);
      return { ...estado, dados: { ...d, acoes_plano, registros, cartoes, datas_ancora, municipios } };
    }
    case 'parametros': {
      // O prazo novo da pesquisa vale também para as respostas que já estavam no ciclo aberto: o `no_prazo` delas é
      // refeito com ele, e toda tela que o lê julga igual a resposta de antes e a de depois de salvar. Os ciclos
      // fechados não mudam.
      // B1b: o prazo é o do município, 10 dias (ou o número novo) depois do envio dele.
      const respostas = d.respostas.map((r) => {
        if (r.ciclo !== d.ciclo_atual) return r;
        const prazo = prazoDaPesquisaNoMunicipio(d, r.municipio, r.ciclo, acao.parametros);
        return { ...r, no_prazo: prazo !== null && r.respondida_em <= prazo };
      });
      const acoes_plano = comPrazoDoContato(d, acao.parametros, periodoDoCiclo(d.ciclo_atual).inicio, d.data_referencia);
      const dados = { ...d, respostas, acoes_plano };
      // A cor confirmada sobre uma sugerida que o parâmetro novo mudou sai: o Comitê confirma de novo, sobre a de agora
      // (como depois de um dado novo). Sem isso, a publicação levaria a cor de antes sem a justificativa que a mudança pede.
      const confirmacoes = Object.fromEntries(
        Object.entries(estado.confirmacoes).filter(
          ([id, c]) =>
            avaliarMunicipio(dados, Number(id), acao.parametros, { cicloAtualFechado: estado.marcos.consolidacao_em !== null }).ciclos.at(-1)!.resultado
              .cor === c.sugerida,
        ),
      );
      return {
        ...estado,
        dados,
        parametros: acao.parametros,
        alteracoes: [...acao.alteracoes, ...estado.alteracoes],
        confirmacoes,
      };
    }
    case 'observacao': {
      // V2 p14: a evidência que conclui a tarefa "observação de formação" do município é a observação registrada, no
      // dia dela (nunca antes de a tarefa nascer, como no gerador).
      const { municipio, data } = acao.observacao;
      const tarefas = d.tarefas.map((t) =>
        t.chave === 'observacao_formacao' && t.municipio === municipio && tarefaAberta(t)
          ? { ...t, concluida_em: data < t.criada_em ? t.criada_em : data }
          : t,
      );
      return { ...estado, dados: { ...d, tarefas }, observacoes: [...estado.observacoes, acao.observacao] };
    }
    case 'reabertura':
      return { ...estado, reaberturas: [...estado.reaberturas, acao.reabertura] };
    case 'relatorio_ciclo': {
      // Tela 7.3 (N58): os relatórios do coordenador no ciclo ficam "enviados", cada um com as justificativas das ações
      // dele. A nova data reprograma a ação (D24): ela conta como não realizada neste ciclo e entra no da nova data, o
      // que pode mudar a cor sugerida; a cor que o Comitê já tinha confirmado nesses municípios sai. O reenvio fecha a
      // reabertura da gestora pedagógica (ela fica na auditoria, com o dia do reenvio).
      const { coordenador, ciclo, justificativas, em } = acao;
      const porAcao = new Map(justificativas.map((j) => [j.acao_plano, j]));
      const acoesDoMunicipio = new Map(d.acoes_plano.filter((a) => porAcao.has(a.id)).map((a) => [a.id, a.municipio]));
      const relatorios_ciclo = d.relatorios_ciclo.map((r) =>
        r.coordenador === coordenador && r.ciclo === ciclo
          ? {
              ...r,
              situacao: 'enviado' as const,
              enviado_em: em,
              justificativas: justificativas.filter((j) => acoesDoMunicipio.get(j.acao_plano) === r.municipio),
            }
          : r,
      );
      // No reenvio, a data apagada desfaz a reprogramação, e a mesma data não mexe na cor confirmada.
      const reprogramadas = new Set<number>();
      const acoes_plano = d.acoes_plano.map((a) => {
        if (!porAcao.has(a.id)) return a;
        const nova = porAcao.get(a.id)?.nova_data ?? undefined;
        if (nova === a.reprogramada_para) return a;
        reprogramadas.add(a.municipio);
        const { reprogramada_para: _antes, ...semData } = a;
        return nova === undefined ? semData : { ...semData, reprogramada_para: nova };
      });
      const reaberturas = estado.reaberturas.map((r) =>
        r.coordenador === coordenador && r.ciclo === ciclo && r.reenviado_em === undefined ? { ...r, reenviado_em: em } : r,
      );
      const confirmacoes = Object.fromEntries(Object.entries(estado.confirmacoes).filter(([id]) => !reprogramadas.has(Number(id))));
      return { ...estado, dados: { ...d, relatorios_ciclo, acoes_plano }, reaberturas, confirmacoes };
    }
    case 'escuta': {
      // Tela 9: a reunião (marcada, ou nova) com a ata ou o momento reservado, e as ocorrências dela, de uma vez só.
      const { reuniao, ocorrencias } = acao;
      const reunioes = d.reunioes.some((r) => r.id === reuniao.id)
        ? d.reunioes.map((r) => (r.id === reuniao.id ? reuniao : r))
        : [...d.reunioes, reuniao];
      const depois = { ...d, reunioes, ocorrencias: [...d.ocorrencias, ...ocorrencias] };
      // V2 p14: a ata que entra agora (e não o momento reservado sozinho) conclui a reunião com a Secretaria.
      const ataEm = reuniao.ata_em;
      const ataNova = ataEm !== null && !d.reunioes.some((r) => r.id === reuniao.id && r.ata_em !== null);
      // B5: as tarefas contam do registro (a ata nova, ou hoje no momento reservado), não do dia da reunião nem da ata
      // que já estava registrada.
      return ataNova
        ? comDado(concluirReuniaoComSecretaria(depois, reuniao, ataEm), reuniao.municipio, ataEm)
        : comDado(depois, reuniao.municipio, d.data_referencia);
    }
    case 'rascunho': {
      const rascunhos: Record<number, RascunhoEscuta> = { ...estado.rascunhos };
      if (acao.rascunho) rascunhos[acao.municipio] = acao.rascunho;
      else delete rascunhos[acao.municipio];
      return { ...estado, rascunhos };
    }
    case 'conferencia':
      return { ...estado, marcos: { ...estado.marcos, conferencia: acao.conferencia } };
    case 'fase_da_demonstracao': {
      const { fase } = acao;
      const conferencia = fase === 'comite' ? (estado.marcos.conferencia ?? acao.conferencia) : null;
      return { ...estado, marcos: { consolidacao_em: fase === 'aberto' ? null : diaDaConsolidacao(d.ciclo_atual), conferencia, publicado_em: null } };
    }
    case 'confirmacao':
      return { ...estado, confirmacoes: { ...estado.confirmacoes, [acao.municipio]: acao.confirmacao } };
    case 'convocacao':
      return { ...estado, convocados: acao.municipios };
    case 'publicacao': {
      const confirmacoes = { ...estado.confirmacoes };
      for (const m of acao.municipios) delete confirmacoes[m];
      // Publicado o extraordinário, o Comitê em curso volta a ser o ordinário; publicado o ordinário, o ciclo fecha.
      return acao.ciclo
        ? { ...estado, confirmacoes, marcos: { ...estado.marcos, publicado_em: acao.em } }
        : { ...estado, confirmacoes, convocados: null };
    }
    case 'restaurar':
      return estadoInicial(estado.original);
  }
}

export type Resultado = { ok: true } | { ok: false; erros: string[] };
/** Tela 9: com a reunião em que o registro entrou (a marcada, ou a nova). */
export type ResultadoDaEscuta = { ok: true; reuniao: number } | { ok: false; erros: string[] };

/** Com `articulador`, a resposta veio do link dele no ciclo atual: uma resposta por link, só no prazo (V2 p. 7). */
export type NovaResposta = Pick<RespostaPesquisa, 'municipio' | 'articulador' | 'funcao_respondente' | 'identificacao' | 'itens' | 'nps' | 'comentario'>;
/**
 * Sem `data`, vale hoje; sem `hora` (HH:MM), 09:00. `respondida_em` (AAAA-MM-DDTHH:MM, como o campo de data e
 * hora do navegador) é opcional: a resposta pode vir depois, por `responderOcorrencia`.
 */
export type NovaOcorrencia = Pick<
  Ocorrencia,
  'municipio' | 'origem' | 'tipo' | 'canal' | 'trazida_por' | 'descricao' | 'status' | 'registrada_por' | 'registrada_por_pessoa'
> & {
  data?: string;
  /**
   * O dia do registro, quando é outro que o da ocorrência: a queixa do momento reservado chega com a ata; a Tela 8
   * registra hoje o contato de outro dia.
   */
  registrada_no_dia?: string;
  hora?: string;
  respondida_em?: string | null;
};
export type NovoRelatorio = Omit<RelatorioMensal, 'id'>;
/** Reunião já feita, registrada com a ata de hoje. */
export type NovaReuniao = Omit<ReuniaoEscuta, 'id' | 'ata_em'>;
/** Reunião marcada; a ata vem depois (decisão 48). A periodicidade sai da cor em vigor (rodada 5). */
export type NovaAgenda = Pick<ReuniaoEscuta, 'municipio' | 'data'>;
export type NovaAta = Pick<ReuniaoEscuta, 'cronograma_confirmado' | 'encaminhamentos'>;

/** O que as duas partes da Tela 9 têm em comum: a reunião, a hora do registro e as ocorrências relatadas. */
interface ParteDaEscuta {
  municipio: number;
  /** A reunião marcada, ainda sem ata; `null` = a reunião entra agora, com `data`. */
  reuniao: number | null;
  data: string;
  /** HH:MM do registro: o tempo de resposta das ocorrências conta daqui (decisão 50). */
  hora: string;
  ocorrencias: readonly OcorrenciaDaEscuta[];
}

/** A aba "Reunião de escuta" da Tela 9: a ata, com os números do cronograma confirmados com o município. */
export type NovaAtaDaEscuta = ParteDaEscuta &
  Pick<ReuniaoEscuta, 'encaminhamentos'> &
  Required<Pick<ReuniaoEscuta, 'participantes' | 'coordenadores_presentes' | 'pauta' | 'ata' | 'cronograma'>>;

/** A aba "Momento reservado" da Tela 9 (D12), registrada à parte da ata (S9). */
export type NovoMomentoReservado = ParteDaEscuta & Pick<MomentoReservado, 'percepcoes'>;

/** "Salvar rascunho" da Tela 9: o formulário como está, até registrar a ata ou sair do Semáforo. */
export interface RascunhoEscuta {
  data: string;
  participantes: string;
  coordenadores_presentes: string;
  pauta: string;
  ata: string;
  encaminhamentos: string;
  /** Os números confirmados como estão escritos nos campos. */
  confirmado: Record<keyof NumerosCronograma, string>;
  ocorrencias: OcorrenciaDaEscuta[];
  percepcoes: string;
  ocorrencias_reservado: OcorrenciaDaEscuta[];
}

/** Os rótulos da Tela 9 para os números do cronograma, na ordem do desenho (p10 Z5). */
export const ROTULO_NUMERO: Record<keyof NumerosCronograma, string> = {
  formacoes_previstas: 'Formações previstas',
  formacoes_realizadas: 'Formações realizadas',
  visitas_previstas: 'Visitas previstas',
  visitas_realizadas: 'Visitas realizadas',
};

export interface ValorSemaforoDemo {
  /** Os dados com o que foi registrado na sessão. */
  dados: DadosSemaforo;
  /** A situação de cada município (cor sugerida de cada ciclo, decisão e cor em vigor), na ordem de `dados.municipios`. */
  situacoes: SituacaoMunicipio[];
  /** Algo foi registrado na sessão. */
  mudouNaSessao: boolean;
  /**
   * B1b (d3 p5 e p14): a gestora de referência registra hoje o envio da pesquisa do ciclo ao município, um link por
   * articulador. O prazo da resposta conta daqui. Um envio por ciclo.
   */
  registrarEnvio: (municipio: number) => Resultado;
  /** Entra no ciclo atual com a data de hoje; todas as respostas no prazo do município no ciclo contam (decisão S10). */
  registrarResposta: (resposta: NovaResposta) => Resultado;
  registrarOcorrencia: (ocorrencia: NovaOcorrencia) => Resultado;
  /**
   * Registra quando a ocorrência foi respondida (AAAA-MM-DDTHH:MM). Decisão 50. Sobra: sem tela desde o PR
   * l1-coordenador (só o relatório mensal antigo a chamava); sai com o motor1.
   */
  responderOcorrencia: (id: number, respondidaEm: string) => Resultado;
  /** A gestora de referência revê o tipo, só no ciclo atual; o original fica guardado (V2 p8). */
  reverTipo: (id: number, tipo: TipoOcorrencia) => Resultado;
  /**
   * O status da ocorrência (V2 p8: aberta → encaminhada → respondida → encerrada), com o momento da mudança, `em`
   * (AAAA-MM-DDTHH:MM). Respondida ou encerrada sem resposta registrada pede `em`, que vira a resposta; a encaminhada o
   * guarda (sem ele, hoje às 09:00). Depois da resposta, o status não volta.
   */
  mudarStatus: (id: number, status: StatusOcorrencia, em?: string) => Resultado;
  /**
   * O relatório é do coordenador no município (B1), que tem de coordenar um projeto dele. O do mesmo coordenador e mês
   * substitui o anterior, que fica guardado (decisão 57). Decisão 81: mudar um número que veio do sistema (`doSistema`)
   * exige a justificativa. Sobra: sem tela desde o PR l1-coordenador (a antiga Tela 7 saiu); sai com o motor1.
   */
  registrarRelatorio: (relatorio: NovoRelatorio) => Resultado;
  /** Reunião já feita, com a ata registrada hoje. */
  registrarReuniao: (reuniao: NovaReuniao) => Resultado;
  /**
   * Marca a reunião de escuta (a data pode ser depois de hoje). Sobra: sem tela desde o PR l1-coordenador (só o relatório
   * mensal antigo a chamava); marcar a reunião entra com o painel da gestora. Sai com o motor1.
   */
  agendarReuniao: (reuniao: NovaAgenda) => Resultado;
  /** Registra a ata (hoje) de uma reunião marcada, no dia dela ou depois. */
  registrarAta: (reuniao: number, ata: NovaAta) => Resultado;
  /** Tela 9: a ata (hoje) da reunião marcada, ou de uma nova; as ocorrências entram com origem "escuta". */
  registrarAtaDaEscuta: (ata: NovaAtaDaEscuta) => ResultadoDaEscuta;
  /**
   * Tela 9 (S9 e D12): o momento reservado, à parte da ata (antes ou depois dela, na mesma reunião); as ocorrências
   * entram sem o texto confidencial.
   */
  registrarMomentoReservado: (reservado: NovoMomentoReservado) => ResultadoDaEscuta;
  /** "Salvar rascunho" da Tela 9, por município (o `rascunhos` é o da Tela 6). */
  rascunhosDaEscuta: Readonly<Record<number, RascunhoEscuta>>;
  /** Guarda (ou apaga, com `null`) o rascunho da Tela 9 do município. */
  salvarRascunho: (municipio: number, rascunho: RascunhoEscuta | null) => void;
  /**
   * A SPE convoca o Comitê extraordinário para hoje (decisão 41), só com os municípios do vermelho imediato que esperam
   * o Comitê (pergunta 9). Vale em qualquer fase: o vermelho imediato não espera o fim do ciclo.
   */
  convocarExtraordinario: () => Resultado;
  /** Os planos de ação cadastrados na sessão (X-06); o último do município é o que vale. */
  planos: PlanoDeAcao[];
  /**
   * X-06: a gestora cadastra o plano de ação do município (ações, responsável, prazo e data de pactuação, d3 p05); o
   * cadastro conclui a tarefa "Plano de ação pactuado" aberta ("Plano cadastrado", d3 p14).
   */
  registrarPlanoDeAcao: (municipio: number, pactuadoEm: string, acoes: readonly AcaoDoPlanoDeAcao[], quem: string) => Resultado;
  /** A fase do ciclo atual (`fases.ts`). */
  fase: FaseCiclo;
  /** Quem conferiu e abriu o Comitê, e quando (pergunta 8); `null` = ainda não. */
  conferencia: Conferencia | null;
  /** "Conferi: abrir o Comitê": a SPE confere o ciclo em consolidação e o passa a "em Comitê" (pergunta 8). */
  conferirComite: (quem: string) => Resultado;
  /** Só na demonstração (faixa da Tela 1): mostra o ciclo aberto, em consolidação ou em Comitê, antes de publicar. */
  verFaseDaDemonstracao: (fase: FaseDaDemonstracao, quem: string) => void;
  /** As cores confirmadas e ainda não publicadas, por município. */
  confirmacoes: Readonly<Record<number, Confirmacao>>;
  /** Os municípios do Comitê extraordinário convocado; `null` = o Comitê em curso é o ordinário, com todos. */
  convocados: readonly number[] | null;
  /**
   * O Comitê confirma a cor do município, sem publicar; cor diferente da sugerida exige justificativa. Só com o Comitê
   * aberto: "em Comitê", ou no extraordinário, para os convocados.
   */
  confirmarCor: (municipio: number, cor: Cor, justificativa: string | null) => Resultado;
  /**
   * "Publicar Semáforo": publica em lote as cores do Comitê em curso, só com todas confirmadas: o ciclo inteiro no
   * ordinário (a fase passa a "publicado") e só os convocados no extraordinário (pergunta 9). As tarefas nascem aqui.
   */
  publicarSemaforo: () => Resultado;
  /** Conclui hoje a tarefa aberta com a evidência (V2 p14). A tarefa concluída não muda a cor (decisão S4 de 02/12). */
  concluirTarefa: (id: number, evidencia: string) => Resultado;
  /** V2 p14, regra 3: a SPE cancela hoje a tarefa aberta, com a justificativa; a tarefa fica guardada (decisão 57). */
  cancelarTarefa: (id: number, justificativa: string) => Resultado;
  /**
   * D8: a gestora de referência registra hoje a devolutiva trimestral para um coordenador. Fica no estado da sessão
   * (`EstadoSemaforoDemo.devolutivas`); o coordenador a lê em "Devolutivas recebidas", em Resultados dos meus municípios (D21).
   */
  registrarDevolutiva: (coordenador: number, texto: string) => Resultado;
  /** As devolutivas trimestrais registradas na sessão (D8), lidas em Resultados dos meus municípios (D21). */
  devolutivas: Devolutiva[];
  /** O que foi registrado na tela do relatório mensal, do mais novo ao mais antigo. */
  anotacoes: Anotacao[];
  /**
   * Telas 7.0 e 7.2: o registro do coordenador e do formador (fichas A a E, etapas dos cartões, datas-âncora e o plano
   * gerado). `mudar` recebe as coletas de agora e devolve as novas (`registroDoCoordenador.ts`, já conferidas pela tela).
   */
  registrarDoCoordenador: (mudar: (c: ColetasDoRegistro) => ColetasDoRegistro) => void;
  /** `formulario`: a porta mostra só as anotações dos formulários dela; `quem`: o perfil que registrou, para a auditoria. */
  anotar: (texto: string, formulario: Anotacao['formulario'], quem: string) => void;
  /** Os parâmetros do ciclo aberto (Tela 11); o padrão até alguém salvar outros. */
  parametros: Parametros;
  /**
   * Os parâmetros de um registro pela data dele: do início do ciclo aberto em diante, os da Tela 11; antes, o padrão.
   * Assim a meta nova não julga de novo uma ocorrência ou uma ata de ciclo já publicado.
   */
  parametrosDaData: (data: string) => Parametros;
  /** As alterações dos parâmetros, da mais nova à mais antiga, com as duas de exemplo do desenho no fim. */
  alteracoes: Alteracao[];
  /**
   * A Tela 11 salva os parâmetros (já conferidos por ela) para o ciclo aberto; cada mudança entra nas alterações com a
   * data de hoje e quem salvou.
   */
  salvarParametros: (parametros: Parametros, mudancas: readonly Omit<Alteracao, 'data' | 'quem'>[], quem: string) => void;
  /** Tela 6: os coordenadores da gestora pedagógica, fixos na sessão (mesmo que as cores mudem). */
  coordenadoresDaPedagogica: Coordenador[];
  /** Tela 6: as observações de formação, as da demonstração e as da sessão. */
  observacoes: ObservacaoFormacao[];
  /**
   * Tela 6: grava a observação, válida a partir de `desde` (o da linha), e conclui a tarefa "observação de formação"
   * aberta do município (V2 p14). Devolve os erros de cada campo (vazio = gravou).
   */
  registrarObservacao: (o: NovaObservacao, desde: string) => Partial<Record<CampoObrigatorio, string>>;
  /** Tela 6: as reaberturas de relatório do ciclo (auditoria). */
  reaberturas: Reabertura[];
  /**
   * Tela 7.3 (N58): envia hoje o relatório do ciclo do coordenador, com uma justificativa por ação não realizada (a nova
   * data, quando há, reprograma a ação; D24). Devolve os erros (vazio = enviou).
   */
  enviarRelatorioDoCiclo: (coordenador: number, ciclo: Ciclo, justificativas: readonly JustificativaNaoRealizado[]) => string[];
  /** Tela 6: reabre o relatório do ciclo enviado, com o motivo; devolve o erro, ou `null` quando reabriu. */
  reabrirRelatorio: (coordenador: number, ciclo: Ciclo, motivo: string) => string | null;
  /**
   * Tela 6, rascunho automático (V2 10.7): o que está escrito no registro da observação, por coordenador. Os campos
   * gravam aqui ao mudar e leem daqui ao abrir; gravar a observação apaga o do coordenador.
   */
  rascunhos: Map<number, Partial<NovaObservacao>>;
  restaurar: () => void;
}

const SemaforoDemoContext = createContext<ValorSemaforoDemo | undefined>(undefined);

/**
 * A cor confirmada do município no ciclo atual: a confirmação ainda sem publicar ou a decisão de um Comitê já publicada
 * neste ciclo. O vermelho na hora não conta: ele espera o Comitê. `null` = falta confirmar.
 */
export function corConfirmada(s: SituacaoMunicipio, confirmacoes: Readonly<Record<number, Confirmacao>>): Cor | null {
  const decisao = s.ciclos.at(-1)?.decisao;
  return confirmacoes[s.municipio]?.cor ?? (decisao && decisao.origem !== 'vermelho_automatico' ? decisao.cor_publicada : null);
}

const proximoId = (lista: readonly { id: number }[]): number => lista.reduce((max, x) => Math.max(max, x.id), 0) + 1;

const dataBr = (data: string): string => data.split('-').reverse().join('/');

const naoNegativo = (n: number): boolean => Number.isInteger(n) && n >= 0;
const notaDeItem = (n: number | undefined, { minima, maxima }: Parametros['nota_item']): boolean =>
  n !== undefined && Number.isInteger(n) && n >= minima && n <= maxima;

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATA_HORA = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;
/** Hora de Fortaleza (UTC−3, sem horário de verão). */
const FUSO = ':00-03:00';
/** Só para chamadas sem a hora (os testes do contexto): as telas pedem a hora a quem registra. */
const HORA_PADRAO = '09:00';

const DIA = 86_400_000;

/**
 * Rodada 5: a reunião de escuta é uma por vez. A reunião do município que já aconteceu (até hoje) a menos de `dias`
 * dias da data (`dias_entre_reunioes` da Tela 11); a marcada para depois de hoje não conta aqui (a Tela 9 só a avisa).
 */
export function reuniaoFeitaPerto(
  reunioes: readonly ReuniaoEscuta[],
  municipio: number,
  data: string,
  hoje: string,
  dias: number = DIAS_ENTRE_REUNIOES,
): ReuniaoEscuta | undefined {
  return reunioes.find((x) => x.municipio === municipio && x.data <= hoje && Math.abs(Date.parse(x.data) - Date.parse(data)) < dias * DIA);
}

/** A reunião do município que já aconteceu e espera a ata (a mais antiga): a Tela 9 abre nela. */
export function reuniaoEsperandoAta(reunioes: readonly ReuniaoEscuta[], municipio: number, hoje: string): ReuniaoEscuta | null {
  return reunioes.filter((r) => r.municipio === municipio && r.ata_em === null && r.data <= hoje).sort((a, b) => a.data.localeCompare(b.data))[0] ?? null;
}

/**
 * A reunião que a Tela 9 do município abre só para leitura, sem reunião nova a registrar: a com a ata de hoje ou, sem
 * reunião esperando a ata, a feita a menos de `dias` dias (a reunião é uma por vez). A Ficha usa a mesma regra para
 * dizer "Registrar" ou "Ver" no link da Tela 9 (WCAG 2.4.4).
 */
export function reuniaoSoParaLeitura(
  reunioes: readonly ReuniaoEscuta[],
  municipio: number,
  hoje: string,
  dias: number,
  esperandoAta: ReuniaoEscuta | null = reuniaoEsperandoAta(reunioes, municipio, hoje),
): ReuniaoEscuta | undefined {
  return (
    reunioes.filter((r) => r.municipio === municipio && r.ata_em === hoje).at(-1) ??
    (esperandoAta ? undefined : reuniaoFeitaPerto(reunioes, municipio, hoje, hoje, dias))
  );
}

const erroReuniaoPerto = (perto: ReuniaoEscuta, dias: number): string =>
  `Já há uma reunião de escuta em ${dataBr(perto.data)}, a menos de ${dias} dias desta data. A reunião é uma por vez: escolha uma data a ${dias} dias ou mais dela.`;

/** Tela 9: a hora do registro e a descrição de cada ocorrência relatada. */
function errosDaParte(p: ParteDaEscuta): string[] {
  const erros: string[] = [];
  if (!HORA.test(p.hora)) erros.push('Informe a hora do registro (horas e minutos).');
  if (p.ocorrencias.some((o) => o.descricao.trim() === '')) erros.push('Escreva a descrição de cada ocorrência.');
  return erros;
}

/**
 * As ocorrências relatadas na reunião (ou no momento reservado), com a data da reunião, registradas hoje na hora
 * informada. A do momento reservado vai sem a descrição: entra no indicador sem o texto confidencial (V2 p. 4).
 */
function ocorrenciasDaEscuta(p: ParteDaEscuta, data: string, origem: OrigemOcorrencia, primeiroId: number, hoje: string): Ocorrencia[] {
  return p.ocorrencias.map((o, i) => ({
    id: primeiroId + i,
    municipio: p.municipio,
    data,
    registrada_em: `${hoje}T${p.hora}${FUSO}`,
    respondida_em: null,
    origem,
    tipo: o.tipo,
    ...(origem === 'momento_reservado' ? {} : { descricao: o.descricao.trim() }),
  }));
}

interface SemaforoDemoProviderProps {
  children: ReactNode;
  /** Para testes; por padrão, `gerarDadosSemaforo()`. */
  dados?: DadosSemaforo;
}

export function SemaforoDemoProvider({ children, dados }: SemaforoDemoProviderProps): JSX.Element {
  const [estado, dispatch] = useReducer(reducerSemaforoDemo, dados, (d) => estadoInicial(d ?? gerarDadosSemaforo()));
  const { parametros } = estado;
  const atual = useMemo(() => comSituacaoDasAcoes(estado.dados, parametros), [estado.dados, parametros]);
  const hoje = atual.data_referencia;
  // O registro só entra no ciclo em andamento: com data de um ciclo já publicado, o histórico seria recalculado
  // (seção 9 do PDF: o ciclo publicado fica como o Comitê o viu).
  const cicloAtual = useMemo(() => periodoDoCiclo(atual.ciclo_atual), [atual.ciclo_atual]);

  // B6: fora da fase aberta (consolidação, Comitê, publicado), a sugerida do ciclo atual segue as 5 regras do V3.
  const cicloAtualFechado = estado.marcos.consolidacao_em !== null;
  const situacoes = useMemo(
    () => atual.municipios.map((m) => avaliarMunicipio(atual, m.id, parametros, { cicloAtualFechado })),
    [atual, parametros, cicloAtualFechado],
  );
  // Tela 6: a gestora pedagógica e as observações da demonstração saem dos dados de quando a sessão começou.
  const [pedagogica] = useState(() => {
    const coordenadores = coordenadoresDaPedagogica(atual, situacoes);
    return { coordenadores, iniciais: observacoesIniciais(atual, coordenadores) };
  });
  const observacoes = useMemo(() => [...pedagogica.iniciais, ...estado.observacoes], [pedagogica, estado.observacoes]);
  // Mudar o rascunho não redesenha a tela: os campos não são controlados.
  const [rascunhos] = useState(() => new Map<number, Partial<NovaObservacao>>());

  const errosBase = useCallback(
    (municipio: number, data?: string): string[] => {
      const erros: string[] = [];
      if (!atual.municipios.some((m) => m.id === municipio)) erros.push('Escolha um município da lista.');
      if (data !== undefined && !DATA.test(data)) erros.push('Informe a data (dia, mês e ano).');
      else if (data !== undefined && data > hoje) erros.push(`A data não pode ser depois de hoje (${dataBr(hoje)}).`);
      else if (data !== undefined && data < cicloAtual.inicio) {
        erros.push(`A data precisa ser do ciclo atual: de ${dataBr(cicloAtual.inicio)} até hoje (${dataBr(hoje)}).`);
      }
      return erros;
    },
    [atual.municipios, hoje, cicloAtual],
  );

  /** Erros da data e hora da resposta à ocorrência (decisão 50). */
  const errosDaResposta = useCallback(
    (respondidaEm: string, registradaEm: string): string[] => {
      if (!DATA_HORA.test(respondidaEm)) return ['Informe quando a ocorrência foi respondida (dia e hora).'];
      if (`${respondidaEm}${FUSO}` < registradaEm) return ['A resposta não pode ser antes do registro da ocorrência.'];
      if (respondidaEm.slice(0, 10) > hoje) return [`A resposta não pode ser depois de hoje (${dataBr(hoje)}).`];
      return [];
    },
    [hoje],
  );

  const registrarResposta = useCallback(
    (r: NovaResposta): Resultado => {
      const erros = errosBase(r.municipio);
      // V2 p. 7: a função de quem responde é um dos campos principais (só a identificação é opcional).
      if (r.funcao_respondente.trim() === '') erros.push('Escolha a sua função.');
      // WCAG 3.3.1: o erro diz qual item falta.
      const faltam = [1, 2, 3, 4, 5, 6].filter((n) => !notaDeItem(r.itens[n - 1], parametros.nota_item));
      const { minima, maxima } = parametros.nota_item;
      if (faltam.length > 0) erros.push(`Falta responder, com nota de ${minima} a ${maxima}: ${lista(faltam.map((n) => `item ${n}`))}.`);
      // -1 é a nota que ainda não foi escolhida: falta de resposta, não nota fora da faixa (WCAG 3.3.1 e 3.3.3).
      if (r.nps === -1) erros.push('Falta a nota de recomendação, de 0 a 10.');
      else if (!Number.isInteger(r.nps) || r.nps < 0 || r.nps > 10) erros.push('A nota de recomendação vai de 0 a 10.');
      if (r.articulador !== undefined) {
        // O link só existe para um articulador do município (a tela confere com `linkValido`, e a regra fica aqui também).
        const m = atual.municipios.find((x) => x.id === r.municipio);
        if (m && !articuladoresDe(m).includes(r.articulador)) erros.push('Link não encontrado.');
        const link = { ciclo: atual.ciclo_atual, municipio: r.municipio, articulador: r.articulador };
        const estado = estadoDoLink(atual, link, parametros);
        if (estado === 'respondido') erros.push('Este link já foi usado: cada link aceita uma resposta.');
        if (estado === 'vencido') {
          const prazo = prazoDaPesquisaNoMunicipio(atual, r.municipio, atual.ciclo_atual, parametros)!;
          erros.push(`Este link venceu em ${dataBr(prazo)}: a pesquisa não aceita mais respostas.`);
        }
        if (estado === 'nao_enviado') erros.push('Este link ainda não foi enviado: a gestora de referência não registrou o envio da pesquisa.');
      }
      if (erros.length > 0) return { ok: false, erros };
      const resposta: RespostaPesquisa = {
        ...r,
        itens: [...r.itens],
        id: proximoId(atual.respostas),
        ciclo: atual.ciclo_atual,
        respondida_em: hoje,
        no_prazo: hoje <= (prazoDaPesquisaNoMunicipio(atual, r.municipio, atual.ciclo_atual, parametros, hoje) ?? ''),
      };
      dispatch({ tipo: 'resposta', resposta });
      return { ok: true };
    },
    [atual, hoje, errosBase, parametros],
  );

  const registrarEnvio = useCallback(
    (municipio: number): Resultado => {
      const erros = errosBase(municipio);
      const m = atual.municipios.find((x) => x.id === municipio);
      const ja = envioDaPesquisa(atual, municipio, atual.ciclo_atual, hoje);
      if (ja !== null) erros.push(`O envio da pesquisa deste ciclo já foi registrado em ${dataBr(ja)}.`);
      if (erros.length > 0 || !m) return { ok: false, erros };
      const envios = articuladoresDe(m).map((articulador) => ({
        municipio,
        ciclo: atual.ciclo_atual,
        articulador,
        enviado_em: hoje,
        registrado_por: m.gestora_referencia,
      }));
      dispatch({ tipo: 'envio', envios });
      return { ok: true };
    },
    [atual, hoje, errosBase],
  );

  const registrarOcorrencia = useCallback(
    ({ data: dataEscolhida, registrada_no_dia, hora, respondida_em, ...o }: NovaOcorrencia): Resultado => {
      const data = dataEscolhida ?? hoje;
      const erros = errosBase(o.municipio, data);
      const horaDoRegistro = hora ?? HORA_PADRAO;
      if (!HORA.test(horaDoRegistro)) erros.push('Informe a hora do registro (horas e minutos).');
      const registrada_em = `${registrada_no_dia ?? data}T${horaDoRegistro}${FUSO}`;
      if ((o.status === 'respondida' || o.status === 'encerrada') && !respondida_em) erros.push('Informe a data da resposta.');
      if (erros.length === 0 && respondida_em) erros.push(...errosDaResposta(respondida_em, registrada_em));
      if (erros.length > 0) return { ok: false, erros };
      const ocorrencia: Ocorrencia = {
        ...o,
        data,
        registrada_em,
        respondida_em: respondida_em ? `${respondida_em}${FUSO}` : null,
        ...(o.status === 'encaminhada' && { encaminhada_em: registrada_em }),
        lancada_em: `${hoje}T${horaDoRegistro}${FUSO}`,
        id: proximoId(atual.ocorrencias),
      };
      dispatch({ tipo: 'ocorrencia', ocorrencia });
      return { ok: true };
    },
    [atual.ocorrencias, hoje, errosBase, errosDaResposta],
  );

  const responderOcorrencia = useCallback(
    (id: number, respondidaEm: string): Resultado => {
      const o = atual.ocorrencias.find((x) => x.id === id);
      if (!o) return { ok: false, erros: ['Escolha uma ocorrência da lista.'] };
      if (o.respondida_em !== null) return { ok: false, erros: ['Esta ocorrência já tem resposta.'] };
      const erros = errosDaResposta(respondidaEm, o.registrada_em);
      if (erros.length > 0) return { ok: false, erros };
      dispatch({ tipo: 'resposta_ocorrencia', id, respondida_em: `${respondidaEm}${FUSO}` });
      return { ok: true };
    },
    [atual.ocorrencias, errosDaResposta],
  );

  const reverTipo = useCallback(
    (id: number, tipo: TipoOcorrencia): Resultado => {
      const o = atual.ocorrencias.find((x) => x.id === id);
      if (!o) return { ok: false, erros: ['Escolha uma ocorrência da lista.'] };
      if (o.tipo === tipo) return { ok: false, erros: ['A ocorrência já é desse tipo.'] };
      // O plano (02/12, item 4): o ciclo publicado nunca muda. Rever uma ocorrência dele recalcularia o histórico.
      if (o.data < cicloAtual.inicio) {
        return { ok: false, erros: ['Só a ocorrência do ciclo atual pode ser revista: o ciclo publicado não muda.'] };
      }
      dispatch({ tipo: 'rever_tipo', id, novo: tipo });
      return { ok: true };
    },
    [atual.ocorrencias, cicloAtual],
  );

  const mudarStatus = useCallback(
    (id: number, status: StatusOcorrencia, em?: string): Resultado => {
      const o = atual.ocorrencias.find((x) => x.id === id);
      if (!o) return { ok: false, erros: ['Escolha uma ocorrência da lista.'] };
      if (statusDaOcorrencia(o) === 'encerrada') return { ok: false, erros: ['A ocorrência já foi encerrada.'] };
      const comResposta = status === 'respondida' || status === 'encerrada';
      if (!comResposta && o.respondida_em !== null) return { ok: false, erros: ['A ocorrência já foi respondida.'] };
      if (!comResposta || o.respondida_em !== null) {
        const encaminhada = status === 'encaminhada' && { encaminhada_em: `${em ?? `${hoje}T${HORA_PADRAO}`}${FUSO}` };
        dispatch({ tipo: 'status_ocorrencia', id, status, respondida_em: o.respondida_em, ...encaminhada });
        return { ok: true };
      }
      if (!em) return { ok: false, erros: ['Informe a data da resposta.'] };
      const erros = errosDaResposta(em, o.registrada_em);
      if (erros.length > 0) return { ok: false, erros };
      dispatch({ tipo: 'status_ocorrencia', id, status, respondida_em: `${em}${FUSO}` });
      return { ok: true };
    },
    [atual.ocorrencias, errosDaResposta, hoje],
  );

  const registrarRelatorio = useCallback(
    (r: NovoRelatorio): Resultado => {
      const erros = errosBase(r.municipio);
      // WCAG 3.3.1: a falta do coordenador vem antes dos números. Sem coordenador, o sistema não traz os números, e o
      // erro dos campos vazios esconderia a causa.
      const projetos = atual.municipios.find((m) => m.id === r.municipio)?.projetos ?? [];
      if (erros.length === 0 && projetos.every((p) => p.coordenador === null)) erros.push('Este município ainda não tem coordenador.');
      else if (erros.length === 0 && !projetos.some((p) => p.coordenador === r.coordenador)) erros.push('Escolha um coordenador do município.');
      // WCAG 3.3.1: o erro diz qual campo está errado, com o nome que a tela mostra.
      const numeros = [
        ['Formações previstas', r.formacoes_previstas],
        ['Formações realizadas', r.formacoes_realizadas],
        ['Visitas previstas', r.visitas_previstas],
        ['Visitas realizadas', r.visitas_realizadas],
      ] as const;
      for (const [rotulo, n] of numeros) {
        if (!naoNegativo(n)) erros.push(`${rotulo}: escreva um número inteiro a partir de 0.`);
      }
      if (!/^\d{4}-\d{2}$/.test(r.mes) || r.mes > hoje.slice(0, 7)) erros.push('Escolha um mês até o mês atual.');
      else if (!cicloAtual.meses.includes(r.mes)) erros.push(`Escolha um mês do ciclo atual (${cicloAtual.meses.map((m) => nomeDoMes(m, true)).join(' ou ')}).`);
      const sistema = doSistema(atual, r.municipio, r.coordenador, r.mes);
      const mudou =
        sistema !== undefined &&
        (r.formacoes_previstas !== sistema.formacoes_previstas ||
          r.formacoes_realizadas !== sistema.formacoes_realizadas ||
          r.visitas_previstas !== sistema.visitas_previstas ||
          r.visitas_realizadas !== sistema.visitas_realizadas);
      const justificativa = r.justificativa?.trim() ?? '';
      if (erros.length === 0 && mudou && justificativa === '') erros.push('Você mudou um número que veio do sistema: escreva a justificativa.');
      // V3 p. 8 ("Justificativa (realizadas abaixo do previsto)") e V2 p. 7 ("realizadas ≤ previstas, salvo justificativa").
      // Acima do previsto também pede a justificativa (V2 p. 7); se o cronograma fica limitado a 100% é do motor1.
      const abaixo = r.formacoes_realizadas < r.formacoes_previstas || r.visitas_realizadas < r.visitas_previstas;
      if (erros.length === 0 && abaixo && justificativa === '') erros.push('Realizadas abaixo do previsto: escreva a justificativa.');
      const acima = r.formacoes_realizadas > r.formacoes_previstas || r.visitas_realizadas > r.visitas_previstas;
      if (erros.length === 0 && acima && justificativa === '') erros.push('Realizadas acima do previsto: escreva a justificativa.');
      if (erros.length > 0) return { ok: false, erros };
      const relatorio: RelatorioMensal = { ...r, id: proximoId(atual.relatorios) };
      if (justificativa === '') delete relatorio.justificativa;
      else relatorio.justificativa = justificativa;
      dispatch({ tipo: 'relatorio', relatorio });
      return { ok: true };
    },
    [atual, cicloAtual, hoje, errosBase],
  );

  const registrarReuniao = useCallback(
    (r: NovaReuniao): Resultado => {
      const erros = errosBase(r.municipio, r.data);
      if (erros.length > 0) return { ok: false, erros };
      dispatch({ tipo: 'reuniao', reuniao: { ...r, ata_em: hoje, id: proximoId(atual.reunioes) } });
      return { ok: true };
    },
    [atual.reunioes, hoje, errosBase],
  );

  const agendarReuniao = useCallback(
    (r: NovaAgenda): Resultado => {
      const erros = errosBase(r.municipio);
      if (!DATA.test(r.data)) erros.push('Informe a data (dia, mês e ano).');
      else if (r.data < cicloAtual.inicio) erros.push(`A data precisa ser a partir do início do ciclo atual (${dataBr(cicloAtual.inicio)}).`);
      // Rodada 5: como nos dados simulados, uma reunião por vez (a 30 dias ou mais da outra; leitura em Para validar).
      const dias = parametros.dias_entre_reunioes;
      const perto =
        erros.length === 0
          ? atual.reunioes
              .filter((x) => x.municipio === r.municipio)
              .find((x) => Math.abs(Date.parse(x.data) - Date.parse(r.data)) < dias * DIA)
          : undefined;
      if (perto) erros.push(erroReuniaoPerto(perto, dias));
      const situacao = situacoes.find((s) => s.municipio === r.municipio);
      if (erros.length > 0 || !situacao) return { ok: false, erros };
      const reuniao: ReuniaoEscuta = {
        ...r,
        // Rodada 5: a periodicidade sai da cor em vigor, como nos dados simulados.
        periodicidade: periodicidadeDaCor(situacao.cor_vigente),
        id: proximoId(atual.reunioes),
        ata_em: null,
        cronograma_confirmado: false,
        encaminhamentos: '',
      };
      dispatch({ tipo: 'reuniao', reuniao });
      return { ok: true };
    },
    [atual.reunioes, cicloAtual, errosBase, situacoes, parametros.dias_entre_reunioes],
  );

  const registrarAta = useCallback(
    (id: number, ata: NovaAta): Resultado => {
      const r = atual.reunioes.find((x) => x.id === id);
      if (!r) return { ok: false, erros: ['Escolha uma reunião da lista.'] };
      if (r.ata_em !== null) return { ok: false, erros: ['A ata desta reunião já foi registrada.'] };
      const erros: string[] = [];
      if (r.data > hoje) erros.push(`A ata só pode ser registrada no dia da reunião ou depois (${dataBr(r.data)}).`);
      if (ata.encaminhamentos.trim() === '') erros.push('Escreva o que ficou combinado.');
      if (erros.length > 0) return { ok: false, erros };
      dispatch({ tipo: 'ata', id, ata: { ...ata, encaminhamentos: ata.encaminhamentos.trim() }, ata_em: hoje });
      return { ok: true };
    },
    [atual.reunioes, hoje],
  );

  /**
   * A reunião da Tela 9: a marcada (`reuniao`) ou uma nova, com a data escrita (do ciclo atual, até hoje). `parte` é
   * o que vai entrar nela: a ata ou o momento reservado que já entrou é recusado.
   */
  const reuniaoDaEscuta = useCallback(
    (p: ParteDaEscuta, parte: 'ata' | 'reservado'): { erros: string[]; reuniao: ReuniaoEscuta | null } => {
      if (p.reuniao === null) {
        const erros = errosBase(p.municipio, p.data);
        // Uma reunião por vez, como em "Marcar a reunião" (`agendarReuniao`).
        const dias = parametros.dias_entre_reunioes;
        const perto = erros.length === 0 ? reuniaoFeitaPerto(atual.reunioes, p.municipio, p.data, hoje, dias) : undefined;
        if (perto) erros.push(erroReuniaoPerto(perto, dias));
        const situacao = situacoes.find((s) => s.municipio === p.municipio);
        if (erros.length > 0 || !situacao) return { erros: erros.length > 0 ? erros : ['Escolha um município da lista.'], reuniao: null };
        const nova: ReuniaoEscuta = {
          id: proximoId(atual.reunioes),
          municipio: p.municipio,
          data: p.data,
          periodicidade: periodicidadeDaCor(situacao.cor_vigente),
          ata_em: null,
          cronograma_confirmado: false,
          encaminhamentos: '',
        };
        return { erros, reuniao: nova };
      }
      const r = atual.reunioes.find((x) => x.id === p.reuniao && x.municipio === p.municipio);
      if (!r) return { erros: ['Escolha uma reunião da lista.'], reuniao: null };
      if (parte === 'ata' && r.ata_em !== null) return { erros: ['A ata desta reunião já foi registrada.'], reuniao: null };
      if (parte === 'reservado' && r.reservado) return { erros: ['O momento reservado desta reunião já foi registrado.'], reuniao: null };
      if (r.data > hoje) {
        const quando = parte === 'ata' ? 'A ata só pode ser registrada no dia da reunião ou depois' : 'O momento reservado é registrado no dia da reunião';
        return { erros: [`${quando} (${dataBr(r.data)}).`], reuniao: null };
      }
      return { erros: [], reuniao: r };
    },
    [atual.reunioes, hoje, errosBase, situacoes, parametros.dias_entre_reunioes],
  );

  const registrarAtaDaEscuta = useCallback(
    (a: NovaAtaDaEscuta): ResultadoDaEscuta => {
      const { erros, reuniao } = reuniaoDaEscuta(a, 'ata');
      if (a.ata.trim() === '') erros.push('Escreva a ata: o registro do que foi conversado.');
      for (const [chave, rotulo] of Object.entries(ROTULO_NUMERO) as [keyof NumerosCronograma, string][]) {
        if (!naoNegativo(a.cronograma[chave])) erros.push(`${rotulo} (confirmado): escreva um número inteiro a partir de 0.`);
      }
      erros.push(...errosDaParte(a));
      if (erros.length > 0 || !reuniao) return { ok: false, erros };
      dispatch({
        tipo: 'escuta',
        reuniao: {
          ...reuniao,
          participantes: a.participantes.trim(),
          coordenadores_presentes: a.coordenadores_presentes.trim(),
          pauta: a.pauta.trim(),
          ata: a.ata.trim(),
          encaminhamentos: a.encaminhamentos.trim(),
          // "Vale o confirmado" (d3 p10): o município confirmou ou corrigiu o que os registros do coordenador traziam até a
          // data da reunião; as previstas depois dela entram pelos registros (`cronogramaDoMunicipio`).
          cronograma: { ...a.cronograma },
          cronograma_confirmado: true,
          ata_em: hoje,
        },
        ocorrencias: ocorrenciasDaEscuta(a, reuniao.data, 'reuniao_escuta', proximoId(atual.ocorrencias), hoje),
      });
      return { ok: true, reuniao: reuniao.id };
    },
    [atual.ocorrencias, hoje, reuniaoDaEscuta],
  );

  const registrarMomentoReservado = useCallback(
    (m: NovoMomentoReservado): ResultadoDaEscuta => {
      const { erros, reuniao } = reuniaoDaEscuta(m, 'reservado');
      if (m.percepcoes.trim() === '') erros.push('Escreva as percepções do articulador.');
      erros.push(...errosDaParte(m));
      if (erros.length > 0 || !reuniao) return { ok: false, erros };
      const relatadas = m.ocorrencias.map((o) => ({ descricao: o.descricao.trim(), tipo: o.tipo }));
      dispatch({
        tipo: 'escuta',
        reuniao: { ...reuniao, reservado: { registrado_em: hoje, percepcoes: m.percepcoes.trim(), ocorrencias: relatadas } },
        ocorrencias: ocorrenciasDaEscuta(m, reuniao.data, 'momento_reservado', proximoId(atual.ocorrencias), hoje),
      });
      return { ok: true, reuniao: reuniao.id };
    },
    [atual.ocorrencias, hoje, reuniaoDaEscuta],
  );

  const salvarRascunho = useCallback(
    (municipio: number, rascunho: RascunhoEscuta | null) => dispatch({ tipo: 'rascunho', municipio, rascunho }),
    [],
  );

  const { convocados, confirmacoes } = estado;
  const fase = faseDoCiclo(estado.marcos);

  const convocarExtraordinario = useCallback((): Resultado => {
    const aguardando = situacoes.filter((s) => s.aguardando_comite).map((s) => s.municipio);
    if (aguardando.length === 0) return { ok: false, erros: ['Nenhum município espera o Comitê: não há vermelho imediato a decidir.'] };
    const jaConvocado = atual.comites.some((c) => c.ciclo === atual.ciclo_atual && c.tipo === 'extraordinario' && c.data === hoje);
    if (!jaConvocado) {
      dispatch({
        tipo: 'comite',
        comite: { id: proximoId(atual.comites), ciclo: atual.ciclo_atual, tipo: 'extraordinario', data: hoje },
      });
    }
    // Pergunta 9: a lista fica a da convocação (quem espera o Comitê agora).
    dispatch({ tipo: 'convocacao', municipios: aguardando });
    return { ok: true };
  }, [atual.comites, atual.ciclo_atual, hoje, situacoes]);

  const conferirComite = useCallback(
    (quem: string): Resultado => {
      if (fase !== 'consolidacao') return { ok: false, erros: ['A SPE confere o ciclo em consolidação: agora a fase é outra.'] };
      dispatch({ tipo: 'conferencia', conferencia: { quem, em: `${hoje}T${HORA_PADRAO}` } });
      return { ok: true };
    },
    [fase, hoje],
  );
  const verFaseDaDemonstracao = useCallback(
    (f: FaseDaDemonstracao, quem: string) => dispatch({ tipo: 'fase_da_demonstracao', fase: f, conferencia: { quem, em: `${hoje}T${HORA_PADRAO}` } }),
    [hoje],
  );

  const confirmarCor = useCallback(
    (municipio: number, cor: Cor, justificativa: string | null): Resultado => {
      const sugerida = situacoes.find((s) => s.municipio === municipio)?.ciclos.at(-1)?.resultado.cor;
      if (!sugerida) return { ok: false, erros: ['Escolha um município da lista.'] };
      const doComite = convocados === null ? fase === 'comite' : convocados.includes(municipio);
      if (!doComite) {
        return { ok: false, erros: [convocados === null ? 'O Comitê ainda não foi aberto: a SPE confere e abre o Comitê.' : 'Este município não foi convocado para o Comitê extraordinário.'] };
      }
      const validacao = validarDecisao(sugerida, cor, justificativa);
      if (!validacao.valida) return { ok: false, erros: validacao.erros };
      const texto = justificativa?.trim() ?? '';
      dispatch({ tipo: 'confirmacao', municipio, confirmacao: { cor, justificativa: texto === '' ? null : texto, sugerida } });
      return { ok: true };
    },
    [situacoes, convocados, fase],
  );

  const publicarSemaforo = useCallback((): Resultado => {
    if (convocados === null && fase !== 'comite') {
      return { ok: false, erros: [fase === 'publicado' ? 'O Semáforo deste ciclo já foi publicado.' : 'O Comitê ainda não foi aberto.'] };
    }
    const doComite = situacoes.filter((s) => convocados === null || convocados.includes(s.municipio));
    const faltam = doComite.filter((s) => corConfirmada(s, confirmacoes) === null).length;
    if (faltam > 0) return { ok: false, erros: [`Falta confirmar ${faltam === 1 ? '1 cor' : `${faltam} cores`}.`] };
    const origem = convocados === null ? 'comite_ordinario' : 'comite_extraordinario';
    for (const s of doComite) {
      const confirmacao = confirmacoes[s.municipio];
      if (!confirmacao) continue;
      // As tarefas nascem aqui, na publicação (`tarefasDepoisDaPublicacao`).
      dispatch({
        tipo: 'decisao',
        decisao: {
          municipio: s.municipio,
          ciclo: atual.ciclo_atual,
          cor_sugerida: s.ciclos.at(-1)!.resultado.cor,
          cor_publicada: confirmacao.cor,
          justificativa: confirmacao.justificativa,
          publicada_em: hoje,
          origem,
        },
      });
    }
    dispatch({ tipo: 'publicacao', municipios: doComite.map((s) => s.municipio), ciclo: convocados === null, em: hoje });
    return { ok: true };
  }, [situacoes, convocados, fase, confirmacoes, atual.ciclo_atual, hoje]);

  const concluirTarefa = useCallback(
    (id: number, evidencia: string): Resultado => {
      const tarefa = atual.tarefas.find((t) => t.id === id);
      if (!tarefa || !tarefaAberta(tarefa)) return { ok: false, erros: ['Esta tarefa não está mais em aberto.'] };
      const texto = evidencia.trim();
      if (texto === '') return { ok: false, erros: ['Descreva a evidência: o que foi feito, quando e com quem.'] };
      dispatch({ tipo: 'concluir_tarefa', id, evidencia: texto, em: hoje });
      return { ok: true };
    },
    [atual.tarefas, hoje],
  );

  const cancelarTarefa = useCallback(
    (id: number, justificativa: string): Resultado => {
      const tarefa = atual.tarefas.find((t) => t.id === id);
      if (!tarefa || !tarefaAberta(tarefa)) return { ok: false, erros: ['Esta tarefa não está mais em aberto.'] };
      const texto = justificativa.trim();
      if (texto === '') return { ok: false, erros: ['Escreva por que a tarefa é cancelada.'] };
      dispatch({ tipo: 'cancelar_tarefa', id, justificativa: texto, em: hoje });
      return { ok: true };
    },
    [atual.tarefas, hoje],
  );

  const registrarPlanoDeAcao = useCallback(
    (municipio: number, pactuadoEm: string, acoes: readonly AcaoDoPlanoDeAcao[], quem: string): Resultado => {
      // O erro da data diz de qual campo é (WCAG 3.3.1).
      const erros = errosBase(municipio, pactuadoEm).map((e) => (e.includes('data') ? `Data de pactuação: ${e.charAt(0).toLowerCase()}${e.slice(1)}` : e));
      if (acoes.length === 0) erros.push('Escreva pelo menos uma ação.');
      // A ação toda em branco (um "+ Adicionar ação" a mais) sai sem erro; com todas em branco, a 1ª diz o que falta.
      const preenchida = (a: AcaoDoPlanoDeAcao): boolean => a.descricao.trim() !== '' || a.responsavel.trim() !== '' || a.prazo !== '';
      const usadas = acoes.some(preenchida) ? acoes.map((a, i) => ({ a, i })).filter(({ a }) => preenchida(a)) : acoes.slice(0, 1).map((a) => ({ a, i: 0 }));
      // WCAG 3.3.1: o erro diz a linha e o campo.
      usadas.forEach(({ a, i }) => {
        const n = `Ação ${i + 1}`;
        if (a.descricao.trim() === '') erros.push(`${n}: escreva a ação.`);
        if (a.responsavel.trim() === '') erros.push(`${n}: escreva o responsável.`);
        if (!DATA.test(a.prazo)) erros.push(`${n}: informe o prazo (dia, mês e ano).`);
        else if (DATA.test(pactuadoEm) && a.prazo < pactuadoEm) erros.push(`${n}: o prazo não pode ser antes da pactuação.`);
      });
      if (erros.length > 0) return { ok: false, erros };
      const limpas = usadas.map(({ a }) => ({ descricao: a.descricao.trim(), responsavel: a.responsavel.trim(), prazo: a.prazo }));
      dispatch({
        tipo: 'plano',
        plano: { id: proximoId(estado.planos), municipio, pactuado_em: pactuadoEm, acoes: limpas, registrado_por: quem, registrado_em: hoje },
      });
      return { ok: true };
    },
    [errosBase, estado.planos, hoje],
  );

  const registrarDevolutiva = useCallback(
    (coordenador: number, texto: string): Resultado => {
      const erros: string[] = [];
      if (!atual.coordenadores.some((c) => c.id === coordenador)) erros.push('Escolha o coordenador.');
      if (texto.trim() === '') erros.push('Escreva a devolutiva.');
      if (erros.length > 0) return { ok: false, erros };
      dispatch({ tipo: 'devolutiva', devolutiva: { id: proximoId(estado.devolutivas), coordenador, data: hoje, texto: texto.trim() } });
      return { ok: true };
    },
    [atual.coordenadores, estado.devolutivas, hoje],
  );

  const registrarObservacao = useCallback(
    (o: NovaObservacao, desde: string): Partial<Record<CampoObrigatorio, string>> => {
      const erros = errosDaObservacao(o, hoje, desde);
      if (Object.keys(erros).length > 0) return erros;
      const observacao = {
        ...o,
        formacao: o.formacao.trim(),
        pontos_fortes: o.pontos_fortes.trim(),
        aspectos_a_melhorar: o.aspectos_a_melhorar.trim(),
        devolutiva: o.devolutiva.trim(),
        id: proximoId(observacoes),
      };
      dispatch({ tipo: 'observacao', observacao });
      rascunhos.delete(o.coordenador);
      return {};
    },
    [hoje, observacoes, rascunhos],
  );

  const reabrirRelatorio = useCallback(
    (coordenador: number, ciclo: Ciclo, motivo: string): string | null => {
      if (motivo.trim() === '') return 'Escreva o motivo: ele fica na auditoria.';
      dispatch({ tipo: 'reabertura', reabertura: { coordenador, ciclo, motivo: motivo.trim(), em: hoje } });
      return null;
    },
    [hoje],
  );

  const enviarRelatorioDoCiclo = useCallback(
    (coordenador: number, ciclo: Ciclo, justificativas: readonly JustificativaNaoRealizado[]): string[] => {
      const erros = errosDoRelatorioDoCiclo(ciclo, justificativas, hoje);
      if (erros.length > 0) return erros;
      const limpas = justificativas.map((j) => ({ ...j, texto: j.texto.trim() }));
      dispatch({ tipo: 'relatorio_ciclo', coordenador, ciclo, justificativas: limpas, em: hoje });
      return [];
    },
    [hoje],
  );

  const anotar = useCallback(
    (texto: string, formulario: Anotacao['formulario'], quem: string) =>
      dispatch({ tipo: 'anotacao', anotacao: { formulario, texto, quem } }),
    [],
  );
  const salvarParametros = useCallback(
    (novos: Parametros, mudancas: readonly Omit<Alteracao, 'data' | 'quem'>[], quem: string) =>
      dispatch({ tipo: 'parametros', parametros: novos, alteracoes: mudancas.map((m) => ({ data: hoje, quem, ...m })) }),
    [hoje],
  );
  const restaurar = useCallback(() => {
    rascunhos.clear();
    dispatch({ tipo: 'restaurar' });
  }, [rascunhos]);
  const registrarDoCoordenador = useCallback((mudar: (c: ColetasDoRegistro) => ColetasDoRegistro) => dispatch({ tipo: 'coordenador', mudar }), []);
  const parametrosDaData = useCallback(
    (data: string): Parametros => (data >= cicloAtual.inicio ? parametros : PARAMETROS_PADRAO),
    [cicloAtual, parametros],
  );

  const valor = useMemo<ValorSemaforoDemo>(
    () => ({
      dados: atual,
      situacoes,
      mudouNaSessao:
        atual !== estado.original ||
        parametros !== PARAMETROS_PADRAO ||
        estado.observacoes.length > 0 ||
        estado.reaberturas.length > 0,
      registrarEnvio,
      registrarResposta,
      registrarOcorrencia,
      responderOcorrencia,
      reverTipo,
      mudarStatus,
      registrarRelatorio,
      registrarReuniao,
      agendarReuniao,
      registrarAta,
      registrarAtaDaEscuta,
      registrarMomentoReservado,
      rascunhosDaEscuta: estado.rascunhos,
      salvarRascunho,
      convocarExtraordinario,
      planos: estado.planos,
      registrarPlanoDeAcao,
      fase,
      conferencia: estado.marcos.conferencia,
      conferirComite,
      verFaseDaDemonstracao,
      confirmacoes,
      convocados,
      confirmarCor,
      publicarSemaforo,
      concluirTarefa,
      cancelarTarefa,
      registrarDevolutiva,
      devolutivas: estado.devolutivas,
      anotacoes: estado.anotacoes,
      anotar,
      registrarDoCoordenador,
      parametros,
      parametrosDaData,
      alteracoes: estado.alteracoes,
      salvarParametros,
      coordenadoresDaPedagogica: pedagogica.coordenadores,
      observacoes,
      registrarObservacao,
      reaberturas: estado.reaberturas,
      reabrirRelatorio,
      enviarRelatorioDoCiclo,
      rascunhos,
      restaurar,
    }),
    [
      atual,
      estado.original,
      estado.devolutivas,
      estado.anotacoes,
      parametros,
      parametrosDaData,
      estado.alteracoes,
      salvarParametros,
      estado.observacoes.length,
      estado.reaberturas,
      pedagogica,
      observacoes,
      registrarObservacao,
      reabrirRelatorio,
      enviarRelatorioDoCiclo,
      rascunhos,
      estado.rascunhos,
      registrarAtaDaEscuta,
      registrarMomentoReservado,
      salvarRascunho,
      situacoes,
      registrarEnvio,
      registrarResposta,
      registrarOcorrencia,
      responderOcorrencia,
      reverTipo,
      mudarStatus,
      registrarRelatorio,
      registrarReuniao,
      agendarReuniao,
      registrarAta,
      convocarExtraordinario,
      estado.planos,
      registrarPlanoDeAcao,
      fase,
      estado.marcos.conferencia,
      conferirComite,
      verFaseDaDemonstracao,
      confirmacoes,
      convocados,
      confirmarCor,
      publicarSemaforo,
      concluirTarefa,
      cancelarTarefa,
      registrarDevolutiva,
      anotar,
      registrarDoCoordenador,
      restaurar,
    ],
  );

  return <SemaforoDemoContext.Provider value={valor}>{children}</SemaforoDemoContext.Provider>;
}

export function useSemaforoDemo(): ValorSemaforoDemo {
  const valor = useContext(SemaforoDemoContext);
  if (!valor) throw new Error('useSemaforoDemo precisa estar dentro de <SemaforoDemoProvider>.');
  return valor;
}
