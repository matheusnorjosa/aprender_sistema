/**
 * Regras do Semáforo de Risco Municipal. Funções puras: nada aqui lê a hora do relógio; a data de
 * referência sempre chega como argumento (texto AAAA-MM-DD).
 *
 * Fonte: Requisitos_Modulo_Semaforo_Risco_Municipal.pdf (NFP, nov/2026).
 * - Seção 3: os 5 indicadores e seus limites; indicador sem dado fica fora da regra do pior (decisão 79).
 * - Seção 4: vale o pior; vermelho imediato; 3 amarelos valem vermelho; volta ao verde só depois de
 *   2 ciclos seguidos sem alerta ("em recuperação"); o Comitê confirma a cor e justifica se alterar.
 * - Seção 5: tarefas e prazos por cor, contados a partir da publicação.
 * - Seção 7: a seta desde o ciclo anterior. O PDF desenha ▲ piorou e ▼ melhorou; vale a decisão do dono de 03/12/2026,
 *   por cima do PDF: ▲ melhorou, ▼ piorou.
 *
 * Decisões do dono de 25/11/2026 (números de `liberacao/relatorios/integra_decisoes_2026-11-24.md`):
 * - 30: a cor de média, NPS e cronograma sai do número exato (3,24 é amarelo; 89,9% é amarelo, como nos casos de
 *   prova do documento V2, p. 21); a tela mostra 2 casas, para o número que aparece ser o que deu a cor.
 * - 31: NPS é a média das notas (decisão do PDF), e a tela mostra também a maior e a menor; 8,5 é amarelo.
 * - 32: as ocorrências contavam desde a 1ª formação do ano; o plano de 02/12 trocou pela janela de 3 meses até o fim do
 *   ciclo (`ocorrenciasNaJanela`). Nada é apagado.
 * - 33, 34 e 37 caíram com o plano de 02/12 (pergunta 3): os prazos das tarefas seguem o Desenho V3 (p. 14): contato
 *   com a Secretaria em 48 h corridas, reunião em 5 dias, plano em 15 e devolutiva em 30 dias corridos, e os dias
 *   úteis com os feriados nacionais e do Ceará. 35: "no semestre" são 6 meses depois da publicação; o prazo em dias ou
 *   meses que cai no fim de semana ou no feriado passa para o dia útil seguinte (leitura em Para validar).
 * - 38 e 39: um vermelho ou três amarelos mudam a cor na hora (`vermelho_imediato`).
 * - 42 e 43 caíram (d3 p14, regras 3 e 5): as abertas continuam até a conclusão ou o cancelamento justificado pela SPE,
 *   e não nasce tarefa repetida enquanto houver outra igual aberta.
 * - 48: ata da reunião de escuta até 5 dias úteis depois. 49: convergência. 50: tempo de resposta (meta 48 h).
 *
 * PR B1 (documentos V2 e V3 de 02/12/2026): a pesquisa vai de 1 a 4, com as faixas 3,25 e 2,5 (`parametros.ts`), e é
 * do município, como o relatório mensal (decisão S10: as decisões 46 e 51, por projeto, caíram).
 *
 * Decisões de 26/11/2026: 76, o articulador responde em até 10 dias úteis depois do envio do link; 77, o relatório
 * mensal vence no 5º dia útil do mês seguinte. A 94 (a observação de formação registrada na DFF) caiu no plano de 02/12,
 * pergunta 3: a observação nasce no sistema, na Tela 6.
 */
import { formatarDia } from '../ica/componentes/estilos';
import { emDiaUtilComFeriados, somarDiasUteisComFeriados } from './feriados';
import { type Faixa, type Parametros, PARAMETROS_PADRAO } from './parametros';
import type {
  AvaliacaoIndicador,
  ChaveTarefa,
  CicloPublicado,
  Cor,
  CorIndicador,
  EstadoTarefa,
  Indicador,
  ModeloTarefa,
  Mudanca,
  Ocorrencia,
  OrigemOcorrencia,
  Prazo,
  RespostaPesquisa,
  ResultadoCor,
  StatusOcorrencia,
  TarefaResposta,
  ValoresIndicadores,
} from './tipos';

export const INDICADORES: readonly Indicador[] = ['media_pesquisa', 'nps', 'cronograma', 'ocorrencias', 'resposta_pesquisa'];

export const ROTULO_INDICADOR: Record<Indicador, string> = {
  media_pesquisa: 'Média da pesquisa do articulador',
  nps: 'Nota NPS do articulador',
  cronograma: 'Cronograma cumprido',
  // S12 (02/12/2026): conta o fluxo único, a reunião de escuta e o momento reservado.
  ocorrencias: 'Ocorrências',
  resposta_pesquisa: 'Resposta à pesquisa',
};

/** Por onde a ocorrência chegou: o mesmo nome no formulário e na ficha do município. */
export const ROTULO_ORIGEM: Record<OrigemOcorrencia, string> = {
  fluxo_unico: 'Relacionamento ou distribuidor',
  reuniao_escuta: 'Reunião de escuta (na conversa aberta)',
  momento_reservado: 'Momento reservado (confidencial)',
  ficha_coordenador: 'Ficha do coordenador ("Houve ocorrência?")',
};

/** Tela 8 (V2 p10): quem trouxe a ocorrência do fluxo único, a "Origem" do formulário. */
export const ROTULO_TRAZIDA_POR: Readonly<Record<NonNullable<Ocorrencia['trazida_por']>, string>> = {
  relacionamento: 'Relacionamento',
  distribuidor: 'Distribuidor',
};

/** "Relacionamento", "Distribuidor"; as de antes da Tela 8, pela origem. O mesmo nome na Tela 8, em "Minhas ocorrências" e na Ficha. */
export function textoOrigem(o: Ocorrencia): string {
  return o.trazida_por ? ROTULO_TRAZIDA_POR[o.trazida_por] : ROTULO_ORIGEM[o.origem];
}

export const ROTULO_COR: Record<CorIndicador, string> = {
  verde: 'Verde',
  amarelo: 'Amarelo',
  vermelho: 'Vermelho',
  sem_dado: 'Sem dado',
};

const EXTENSO = ['nenhuma', 'uma', 'duas', 'três', 'quatro', 'cinco'];
const porExtenso = (n: number): string => EXTENSO[n] ?? String(n);
/** "dois amarelos", "três amarelos": no masculino ("duas" é de ocorrência). De 2 a 5 na Tela 11. */
export const amarelosPorExtenso = (n: number): string => `${n === 2 ? 'dois' : porExtenso(n)} amarelos`;
/** "1 dia útil", "5 dias úteis". */
export const diasUteis = (n: number): string => `${n} ${n === 1 ? 'dia útil' : 'dias úteis'}`;
/** "1 dia", "10 dias" (dias corridos). */
export const diasCorridos = (n: number): string => `${n} ${n === 1 ? 'dia' : 'dias'}`;
/** "a cada mês", "a cada 3 meses". */
export const cadaMeses = (n: number): string => (n === 1 ? 'a cada mês' : `a cada ${n} meses`);
/** O nome do período em meses, quando ele tem nome ("trimestral"); senão, `null`. */
const NOME_DO_PERIODO: Readonly<Record<number, string>> = { 1: 'mensal', 2: 'bimestral', 3: 'trimestral', 6: 'semestral', 12: 'anual' };
/** "4,0", "3,25", "2,5". */
const decimal = (n: number): string => n.toLocaleString('pt-BR', { minimumFractionDigits: 1 });

/**
 * Os limites da seção 3 do PDF, para a tela mostrar a régua de cada indicador, escritos a partir dos números de
 * `p`. Sem buraco entre as faixas, porque a cor sai do número exato (decisão 30): 3,24 fica em "2,5 a menos de 3,25".
 */
export function limites(p: Parametros = PARAMETROS_PADRAO): Record<Indicador, Record<Cor, string>> {
  const { media_pesquisa: m, nps: n, cronograma: c } = p.faixas;
  const pct = (x: number): string => `${x.toLocaleString('pt-BR')}%`;
  const leves = p.leves_para_vermelho - 1;
  return {
    media_pesquisa: {
      verde: `${decimal(m.verde)} ou mais`,
      amarelo: `${decimal(m.amarelo)} a menos de ${decimal(m.verde)}`,
      vermelho: `menos de ${decimal(m.amarelo)}`,
    },
    nps: {
      verde: `média ${decimal(n.verde)} ou mais`,
      amarelo: `média de ${decimal(n.amarelo)} a menos de ${decimal(n.verde)}`,
      vermelho: `média menos de ${decimal(n.amarelo)}`,
    },
    cronograma: { verde: `${pct(c.verde)} ou mais`, amarelo: `${pct(c.amarelo)} a menos de ${pct(c.verde)}`, vermelho: `menos de ${pct(c.amarelo)}` },
    ocorrencias: {
      verde: 'Nenhuma',
      // Com 1 leve para o vermelho, não há amarelo; acima de 5, tudo em algarismos ("De 1 a 6"), sem misturar.
      amarelo:
        leves < 1
          ? 'Não há: uma ocorrência leve já dá vermelho'
          : leves === 1
            ? 'Uma ocorrência leve'
            : leves < EXTENSO.length
              ? `De uma a ${porExtenso(leves)} ocorrências leves`
              : `De 1 a ${leves} ocorrências leves`,
      vermelho: `Reclamação sobre o coordenador ou os projetos, ou ${porExtenso(p.leves_para_vermelho)} ou mais ocorrências`,
    },
    resposta_pesquisa: {
      verde: 'Respondeu no prazo',
      amarelo: 'Não respondeu em um ciclo',
      vermelho: 'Não respondeu em dois ciclos seguidos',
    },
  };
}

/**
 * O número com 2 casas, como a tela mostra a média, o NPS e o cronograma ("3,24"). Decisão 30. O mesmo formato de
 * `formatarNumero(valor, 2)`, criado uma vez: o gerador e a avaliação dos 88 municípios chamam milhares de vezes, e o
 * `toLocaleString` com opções monta o formato a cada chamada.
 */
const DUAS_CASAS = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Corta na 2ª casa, sem arredondar (decisão 30): 3,245 é amarelo e aparece "3,24", não "3,25". O 1e-9 segura o ponto flutuante (0,29 × 100 = 28,999…). */
export function duasCasas(valor: number): string {
  return DUAS_CASAS.format(Math.trunc(valor * 100 + 1e-9) / 100);
}

function media(numeros: readonly number[]): number | null {
  return numeros.length === 0 ? null : numeros.reduce((s, n) => s + n, 0) / numeros.length;
}

/** "a", "a e b", "a, b e c". */
export function lista(itens: readonly string[]): string {
  return itens.length <= 1 ? (itens[0] ?? '') : `${itens.slice(0, -1).join(', ')} e ${itens[itens.length - 1]}`;
}

// ---------------------------------------------------------------- seção 3: cor de cada indicador

// Decisão 30: as três cores abaixo saem do número exato, sem arredondar.

function corDaFaixa(valor: number | null, f: Faixa): CorIndicador {
  if (valor === null) return 'sem_dado';
  return valor >= f.verde ? 'verde' : valor >= f.amarelo ? 'amarelo' : 'vermelho';
}

export function corMediaPesquisa(valor: number | null, p: Parametros = PARAMETROS_PADRAO): CorIndicador {
  return corDaFaixa(valor, p.faixas.media_pesquisa);
}

export function corNps(valor: number | null, p: Parametros = PARAMETROS_PADRAO): CorIndicador {
  return corDaFaixa(valor, p.faixas.nps);
}

export function corCronograma(percentual: number | null, p: Parametros = PARAMETROS_PADRAO): CorIndicador {
  return corDaFaixa(percentual, p.faixas.cronograma);
}

/** Ocorrência é contínua: nenhuma na janela é um dado (verde), nunca "sem dado". */
export function corOcorrencias(
  { leves, reclamacoes }: ValoresIndicadores['ocorrencias'],
  p: Parametros = PARAMETROS_PADRAO,
): Cor {
  if (reclamacoes > 0 || leves >= p.leves_para_vermelho) return 'vermelho';
  return leves > 0 ? 'amarelo' : 'verde';
}

export function corRespostaPesquisa({ ciclo_atual, ciclo_anterior }: ValoresIndicadores['resposta_pesquisa']): CorIndicador {
  if (ciclo_atual === null) return 'sem_dado';
  if (ciclo_atual) return 'verde';
  return ciclo_anterior === false ? 'vermelho' : 'amarelo';
}

// ---------------------------------------------------------------- seção 3: valores a partir das coletas

/** Média dos 6 itens das respostas (as no prazo, escolhidas por quem chama); sem resposta, sem dado. */
export function mediaDaPesquisa(respostas: readonly RespostaPesquisa[]): number | null {
  return media(respostas.flatMap((r) => r.itens));
}

/** Média das notas NPS do ciclo (o PDF adota a média, não o NPS clássico de promotores − detratores). */
export function mediaNps(respostas: readonly RespostaPesquisa[]): number | null {
  return media(respostas.map((r) => r.nps));
}

export interface ResumoNps {
  maior: number;
  menor: number;
  /** A média, que dá a cor. */
  media: number;
}

/** Decisão 31: a maior nota, a menor e a média do ciclo; sem resposta, `null`. */
export function resumoNps(respostas: readonly RespostaPesquisa[]): ResumoNps | null {
  const notas = respostas.map((r) => r.nps);
  const m = media(notas);
  return m === null ? null : { maior: Math.max(...notas), menor: Math.min(...notas), media: m };
}

/** "Maior 9, menor 8, média 8,50". */
export function textoResumoNps({ maior, menor, media: m }: ResumoNps): string {
  return `Maior ${maior}, menor ${menor}, média ${duasCasas(m)}`;
}

/**
 * O município respondeu quando ao menos um articulador respondeu no prazo (decisão S10). Com o prazo ainda aberto e
 * nenhuma resposta no prazo, ainda não se sabe: `null` (sem dado).
 */
export function respondeuNoPrazo(respostas: readonly RespostaPesquisa[], prazoEncerrado: boolean): boolean | null {
  if (respostas.some((r) => r.no_prazo)) return true;
  return prazoEncerrado ? false : null;
}

/**
 * I4 (Desenho V3, p. 10 e 11): a janela das ocorrências é de 3 meses até o fim do ciclo ("no trimestre"). A Tela 11
 * mostra este valor sem edição.
 */
export const JANELA_DAS_OCORRENCIAS = { meses: 3, nome: 'no trimestre' } as const;

/**
 * As ocorrências que contam no I4 do ciclo que termina em `fimDoCiclo`, com o que se sabia em `dataReferencia`: as dos 3
 * meses até o fim do ciclo (`c.fim - meses(3)` a `c.fim`, d3 p11), de todas as origens, inclusive a ficha do coordenador
 * (F-6), pelo tipo em vigor (o revisado pela gestora). Nada é apagado (decisão 57): a ocorrência mais antiga só sai da
 * conta. Substitui a contagem do ano da decisão 32 (plano de 02/12: "ocorrências dos últimos 3 meses").
 */
export function ocorrenciasNaJanela(ocorrencias: readonly Ocorrencia[], fimDoCiclo: string, dataReferencia: string): Ocorrencia[] {
  const inicio = somarMeses(fimDoCiclo, -JANELA_DAS_OCORRENCIAS.meses);
  const ate = dataReferencia < fimDoCiclo ? dataReferencia : fimDoCiclo;
  return ocorrencias.filter((o) => o.data > inicio && o.data <= ate);
}

export function contarOcorrencias(ocorrencias: readonly Ocorrencia[]): ValoresIndicadores['ocorrencias'] {
  const reclamacoes = ocorrencias.filter((o) => o.tipo === 'reclamacao').length;
  return { leves: ocorrencias.length - reclamacoes, reclamacoes };
}

// ---------------------------------------------------------------- seção 3: os 5 indicadores juntos

function textoOcorrencias({ leves, reclamacoes }: ValoresIndicadores['ocorrencias']): string {
  const partes: string[] = [];
  if (reclamacoes > 0) partes.push(`${reclamacoes} ${reclamacoes === 1 ? 'reclamação' : 'reclamações'}`);
  if (leves > 0) partes.push(`${leves} ${leves === 1 ? 'leve' : 'leves'}`);
  return partes.length > 0 ? lista(partes) : 'Nenhuma';
}

function textoResposta({ ciclo_atual, ciclo_anterior }: ValoresIndicadores['resposta_pesquisa']): string {
  if (ciclo_atual === null) return 'Sem dado';
  if (ciclo_atual) return 'Respondeu no prazo';
  return ciclo_anterior === false ? 'Não respondeu em dois ciclos seguidos' : 'Não respondeu neste ciclo';
}

/** Os 5 indicadores, na ordem do PDF, com a cor e o valor escrito para a tela. */
export function avaliarIndicadores(v: ValoresIndicadores, p: Parametros = PARAMETROS_PADRAO): AvaliacaoIndicador[] {
  return [
    {
      indicador: 'media_pesquisa',
      cor: corMediaPesquisa(v.media_pesquisa, p),
      texto: v.media_pesquisa === null ? 'Sem dado' : duasCasas(v.media_pesquisa),
    },
    { indicador: 'nps', cor: corNps(v.nps, p), texto: v.nps === null ? 'Sem dado' : duasCasas(v.nps) },
    // I3 "pendente" (d3 p10): o relatório do ciclo ainda pode chegar; fica fora da regra, como o sem dado.
    v.cronograma_pendente
      ? { indicador: 'cronograma', cor: 'sem_dado', texto: 'Pendente', pendente: true }
      : {
          indicador: 'cronograma',
          cor: corCronograma(v.cronograma, p),
          texto: v.cronograma === null ? 'Sem dado' : `${duasCasas(v.cronograma)}%`,
        },
    { indicador: 'ocorrencias', cor: corOcorrencias(v.ocorrencias, p), texto: textoOcorrencias(v.ocorrencias) },
    // I5 "pendente" (d3 p10): a pesquisa foi enviada e o prazo não acabou; o "sem dado" é a pesquisa não enviada.
    v.resposta_pendente
      ? { indicador: 'resposta_pesquisa', cor: 'sem_dado', texto: 'Pendente', pendente: true }
      : {
          indicador: 'resposta_pesquisa',
          cor: corRespostaPesquisa(v.resposta_pesquisa),
          texto: textoResposta(v.resposta_pesquisa),
        },
  ];
}

// ---------------------------------------------------------------- seção 4: a cor do município

/**
 * A cor sugerida do ciclo. `historico` são os ciclos já publicados, seguidos, do mais antigo para o último.
 *
 * Ordem das regras: um vermelho → vermelho (imediato); `p.amarelos_para_vermelho` amarelos ou mais (3, no padrão)
 * → vermelho; algum amarelo → amarelo; ciclo limpo depois de amarelo ou vermelho publicado → amarelo "em
 * recuperação" até somar `p.ciclos_para_voltar_ao_verde` ciclos limpos seguidos (2, no padrão); senão, verde.
 * Indicador sem dado não conta em nenhuma regra.
 *
 * "Vermelho imediato": esta função vale a qualquer momento do ciclo, não só no fim; a tela chama de novo
 * quando chega um dado, e `vermelho_imediato` diz que a cor mudou por um indicador em vermelho (decisão 38) ou
 * pelos amarelos que valem vermelho (decisão 39). A cor oficial muda na hora (`aplicarVermelhoAutomatico`, em `dados.ts`).
 *
 * Ciclo em andamento (`cicloFechado: false`): a cor só muda na hora para piorar (um vermelho, ou um amarelo
 * sobre verde publicado); o ciclo ainda não conta como ciclo sem alerta (a pesquisa pode nem ter fechado).
 * Sem alerta, ou com amarelo sobre vermelho publicado, continua a cor publicada.
 */
export function classificar(
  valores: ValoresIndicadores,
  historico: readonly CicloPublicado[],
  { cicloFechado = true }: { cicloFechado?: boolean } = {},
  p: Parametros = PARAMETROS_PADRAO,
): ResultadoCor {
  const avaliacoes = avaliarIndicadores(valores, p);
  const com = (cor: CorIndicador) => avaliacoes.filter((a) => a.cor === cor).map((a) => a.indicador);
  const vermelhos = com('vermelho');
  const amarelos = com('amarelo');
  const limpo = vermelhos.length === 0 && amarelos.length === 0;

  let ciclos_limpos = 0;
  if (limpo) {
    ciclos_limpos = cicloFechado ? 1 : 0;
    for (let i = historico.length - 1; i >= 0 && historico[i]!.limpo; i--) ciclos_limpos++;
  }

  const vermelho_imediato = vermelhos.length > 0 || amarelos.length >= p.amarelos_para_vermelho;
  const base = { avaliacoes, sem_dado: com('sem_dado'), limpo, ciclos_limpos, vermelho_imediato };
  if (vermelhos.length > 0) {
    return { ...base, cor: 'vermelho', motivo: 'indicador_vermelho', decisivos: vermelhos, em_recuperacao: false };
  }
  if (amarelos.length >= p.amarelos_para_vermelho) {
    return { ...base, cor: 'vermelho', motivo: 'tres_amarelos', decisivos: amarelos, em_recuperacao: false };
  }
  const anterior = historico[historico.length - 1]?.cor_publicada;
  if (amarelos.length > 0) {
    // No meio do ciclo a cor só muda para piorar: sair do vermelho espera o ciclo fechar.
    if (!cicloFechado && anterior === 'vermelho') {
      return { ...base, cor: 'vermelho', motivo: 'ciclo_em_andamento', decisivos: amarelos, em_recuperacao: false };
    }
    return { ...base, cor: 'amarelo', motivo: 'pior_indicador', decisivos: amarelos, em_recuperacao: false };
  }
  if (!cicloFechado && anterior !== undefined && anterior !== 'verde') {
    const em_recuperacao = anterior === 'amarelo' && ciclos_limpos > 0;
    return { ...base, cor: anterior, motivo: 'ciclo_em_andamento', decisivos: [], em_recuperacao };
  }
  if (anterior !== undefined && anterior !== 'verde' && ciclos_limpos < p.ciclos_para_voltar_ao_verde) {
    return { ...base, cor: 'amarelo', motivo: 'em_recuperacao', decisivos: [], em_recuperacao: true };
  }
  return { ...base, cor: 'verde', motivo: 'sem_alerta', decisivos: [], em_recuperacao: false };
}

/** Por que a cor, em uma frase para a tela. */
export function explicarCor(r: ResultadoCor, p: Parametros = PARAMETROS_PADRAO): string {
  const nomes = lista(r.decisivos.map((i) => ROTULO_INDICADOR[i]));
  switch (r.motivo) {
    case 'indicador_vermelho':
      return `Vermelho: ${nomes} em vermelho.`;
    case 'tres_amarelos':
      return `Vermelho: ${r.decisivos.length} indicadores em amarelo no mesmo ciclo (${nomes}).`;
    case 'pior_indicador':
      return `Amarelo: ${nomes} em amarelo.`;
    case 'em_recuperacao':
      return `Amarelo, em recuperação: ${r.ciclos_limpos} de ${p.ciclos_para_voltar_ao_verde} ciclos sem alerta para voltar ao verde.`;
    case 'ciclo_em_andamento': {
      const fecho = 'O ciclo em andamento só conta quando fechar.';
      if (r.em_recuperacao) {
        return `Amarelo, em recuperação: ${r.ciclos_limpos} de ${p.ciclos_para_voltar_ao_verde} ciclos sem alerta para voltar ao verde. ${fecho}`;
      }
      const motivo = r.decisivos.length > 0 ? ` (${nomes} em amarelo)` : '';
      return `${ROTULO_COR[r.cor]}: continua a cor publicada${motivo}. ${fecho}`;
    }
    case 'sem_alerta':
      return 'Verde: nenhum indicador em amarelo ou vermelho.';
  }
}

/**
 * O aviso dos indicadores que ficaram fora da regra; `null` quando todos têm dado. O pendente tem frase própria, com o
 * que ele espera (o d3 p10 separa "pendente" de "sem dado"): o I3, o relatório do ciclo; o I5, o prazo da pesquisa.
 */
export function textoSemDado(r: ResultadoCor): string | null {
  const pendente = (i: Indicador): boolean => r.avaliacoes.find((a) => a.indicador === i)?.pendente === true;
  const rotulos = (de: Indicador[]): string => lista(de.map((i) => ROTULO_INDICADOR[i]));
  const pendentes = r.sem_dado.filter(pendente);
  const semDado = r.sem_dado.filter((i) => !pendente(i));
  const frases = [
    ...(pendentes.includes('cronograma') ? [`Pendente até o relatório do ciclo, fora da regra: ${ROTULO_INDICADOR.cronograma}.`] : []),
    ...(pendentes.includes('resposta_pesquisa') ? [`Pendente até o prazo da pesquisa, fora da regra: ${ROTULO_INDICADOR.resposta_pesquisa}.`] : []),
    ...(semDado.length > 0 ? [`Sem dado neste ciclo, fora da regra: ${rotulos(semDado)}.`] : []),
  ];
  return frases.length > 0 ? frases.join(' ') : null;
}

/** O Comitê confirma a cor sugerida ou a altera; alterar exige justificativa (seção 4, "Atualização"). */
export function validarDecisao(
  sugerida: Cor,
  confirmada: Cor,
  justificativa: string | null,
): { valida: boolean; alterada: boolean; erros: string[] } {
  const alterada = sugerida !== confirmada;
  const erros =
    alterada && !justificativa?.trim()
      ? [`A cor é diferente da sugerida (${ROTULO_COR[sugerida]}). Escreva a justificativa do Comitê.`]
      : [];
  return { valida: erros.length === 0, alterada, erros };
}

/** A ordem das cores, da melhor para a pior: a seta da Ficha e a do Comitê saem dela. */
export const GRAVIDADE: Record<Cor, number> = { verde: 0, amarelo: 1, vermelho: 2 };

/** Mudança da cor publicada desde o ciclo anterior (▲ melhorou, ▼ piorou: decisão do dono de 03/12), com o texto escrito. */
export function mudancaEntreCiclos(
  anterior: Cor | null,
  atual: Cor,
): { mudanca: Mudanca; seta: '▲' | '▼' | ''; texto: string } {
  if (anterior === null) return { mudanca: 'sem_anterior', seta: '', texto: 'Primeiro ciclo' };
  const diferenca = GRAVIDADE[atual] - GRAVIDADE[anterior];
  if (diferenca > 0) return { mudanca: 'piorou', seta: '▼', texto: `Piorou: era ${anterior}` };
  if (diferenca < 0) return { mudanca: 'melhorou', seta: '▲', texto: `Melhorou: era ${anterior}` };
  return { mudanca: 'igual', seta: '', texto: 'Sem mudança' };
}

/**
 * O ciclo conta como "sem alerta" para a volta ao verde (decisão 45, contada da cor publicada): os dados não têm
 * alerta e o Comitê não publicou uma cor pior que a sugerida. Com o vermelho ou o amarelo publicado sobre dados
 * limpos, a contagem começa no ciclo seguinte.
 */
export function cicloSemAlerta(resultado: ResultadoCor, publicada: Cor): boolean {
  return resultado.limpo && piorCor(publicada, resultado.cor) === resultado.cor;
}

// ---------------------------------------------------------------- seção 5: resposta a cada cor

export interface RespostaDaCor {
  quem_age: string;
  o_que_fazer: string;
  /** Tarefas com prazo, criadas quando a cor é publicada. */
  tarefas: readonly ModeloTarefa[];
  /** O que passa a se repetir (sem prazo único). */
  rotina: readonly string[];
}

/** "em 48 h", "em 5 dias", "em até 10 dias úteis", "no ciclo (75 dias)", "no semestre", "até o próximo Comitê". */
function textoDoPrazo(prazo: Prazo, ate: boolean): string {
  const ou = (um: string, varios: string): string => (prazo.valor === 1 ? um : varios);
  switch (prazo.tipo) {
    case 'horas':
      return `em ${prazo.valor} h`;
    case 'dias':
      // A observação de formação: "No ciclo (75 dias)" (d3 p14).
      return prazo.valor === 75 ? 'no ciclo (75 dias)' : `em ${prazo.valor} ${ou('dia', 'dias')}`;
    case 'dias_uteis':
      return `em ${ate ? 'até ' : ''}${prazo.valor} ${ou('dia útil', 'dias úteis')}`;
    case 'comite':
      return 'até o próximo Comitê';
    case 'meses':
      if (prazo.valor === 2) return 'no bimestre';
      if (prazo.valor === 6) return 'no semestre';
      return `em ${prazo.valor} ${ou('mês', 'meses')}`;
  }
}

/** "reunião de escuta trimestral", ou "reunião de escuta a cada 4 meses" quando o período não tem nome. */
function reuniaoDeEscuta(meses: number): string {
  return `reunião de escuta ${NOME_DO_PERIODO[meses] ?? cadaMeses(meses)}`;
}

/**
 * A linha "Enviar a pesquisa do ciclo" do d3 p14 (B1b de 04/12): não nasce da publicação da cor. Vale em todo ciclo e
 * em todas as cores (pergunta 10): a lista de tarefas a mostra no município sem envio registrado (`listaDeTarefas`), e o
 * envio registrado a conclui.
 */
export const ENVIO_DA_PESQUISA = {
  titulo: 'Enviar a pesquisa do ciclo',
  quem_age: 'Gestora de referência',
  prazo_texto: 'no início de cada ciclo',
  evidencia: 'Envio registrado',
} as const;

/**
 * A tabela do motor de tarefas (Desenho V3, p. 14), com os prazos e as reuniões de `p`: quem age, a tarefa, o prazo e a
 * evidência que conclui. Enviar a pesquisa do ciclo (`ENVIO_DA_PESQUISA`) é a rotina do ciclo, e não tarefa da cor: a
 * lista de tarefas a mostra no município sem envio, e a pesquisa enviada e sem resposta, até o prazo. A reunião de escuta (semestral no verde,
 * trimestral no amarelo e no vermelho) é a série calculada das reuniões (`listaDeTarefas`), e muda de período quando a
 * cor muda (decisão 13).
 */
export function respostaPorCor(p: Parametros = PARAMETROS_PADRAO): Record<Cor, RespostaDaCor> {
  const tarefa = (chave: ChaveTarefa, titulo: string, quem_age: string, evidencia: string, ate = false): ModeloTarefa => {
    const prazo = p.prazos_tarefas[chave];
    return { chave, titulo, prazo, prazo_texto: textoDoPrazo(prazo, ate), quem_age, evidencia };
  };
  const GR = 'Gestora de referência';
  const DUAS = 'Gestora de ref. e gestora pedagógica';
  const escuta = (cor: Cor): string => `Reunião de escuta ${cadaMeses(p.meses_entre_reunioes[cor])}`;
  const verde = NOME_DO_PERIODO[p.meses_entre_reunioes.verde];
  return {
    verde: {
      quem_age: 'Gestora de referência',
      o_que_fazer: `Manter a reunião ${verde ? `${verde} de escuta` : `de escuta ${cadaMeses(p.meses_entre_reunioes.verde)}`} e a pesquisa a cada ciclo`,
      tarefas: [],
      rotina: ['Enviar a pesquisa a cada ciclo (75 dias)', escuta('verde')],
    },
    amarelo: {
      quem_age: 'Gestora de referência e coordenador(es)',
      o_que_fazer: 'Conversar com o articulador, observar uma formação e acompanhar o caso no Comitê',
      tarefas: [
        tarefa('contato_articulador', 'Contato com o articulador', GR, 'Registro do contato', true),
        // Plano de 02/12 (pergunta 3; a decisão 94 caiu): a gestora pedagógica registra a observação na Tela 6, e ela
        // conclui esta tarefa (V2 p14). O nome é o da V2 p14.
        tarefa('observacao_formacao', 'Observação de formação', 'Gestora pedagógica / coordenador(es)', 'Observação registrada'),
        tarefa('acompanhar_comite', 'Acompanhar o caso no Comitê', 'Comitê', 'Decisão registrada'),
      ],
      rotina: [escuta('amarelo')],
    },
    vermelho: {
      quem_age: 'Gestora de referência e gestora pedagógica',
      // Plano de 02/12 (pergunta 3): no vermelho vale o "Contato com a Secretaria · 48 h" do desenho; as decisões 34 e
      // 37 (2 dias úteis, com o articulador) caíram.
      o_que_fazer: `Contato com a Secretaria ${textoDoPrazo(p.prazos_tarefas.contato_48h, false)}, reunião com a Secretaria, plano de ação pactuado, devolutiva, visita técnica ${textoDoPrazo(p.prazos_tarefas.visita_tecnica, false)}, ${reuniaoDeEscuta(p.meses_entre_reunioes.vermelho)} e acompanhamento até a saída do vermelho`,
      tarefas: [
        tarefa('contato_48h', 'Contato com a Secretaria', GR, 'Registro do contato'),
        tarefa('reuniao_secretaria', 'Reunião com a Secretaria', DUAS, 'Ata registrada'),
        tarefa('plano_acao', 'Plano de ação pactuado', DUAS, 'Plano cadastrado'),
        tarefa('devolutiva', 'Devolutiva', GR, 'Registro da devolutiva'),
        {
          ...tarefa('acompanhamento_quinzenal', 'Acompanhamento quinzenal', GR, 'Registro de cada acompanhamento'),
          prazo_texto: `a cada ${p.prazos_tarefas.acompanhamento_quinzenal.valor} dias, até sair do vermelho`,
          recorrente: true,
        },
        tarefa('visita_tecnica', 'Visita técnica', DUAS, 'Relatório de visita'),
      ],
      rotina: ['Acompanhamento a cada 15 dias', escuta('vermelho')],
    },
  };
}

/** A tabela com os números padrão. As telas usam `respostaPorCor(parametros)`, com os parâmetros do contexto (PR P2). */
export const RESPOSTA_POR_COR = respostaPorCor();

/** Houve reunião de escuta dentro do período da cor (seção 5: `p.meses_entre_reunioes`), contado para trás. */
export function reuniaoEmDia(
  datas: readonly string[],
  cor: Cor,
  dataReferencia: string,
  p: Parametros = PARAMETROS_PADRAO,
): boolean {
  const inicio = somarMeses(dataReferencia, -p.meses_entre_reunioes[cor]);
  return datas.some((d) => d > inicio && d <= dataReferencia);
}

// As contas de data usam só o dia (AAAA-MM-DD) em UTC: sem hora, o fuso do navegador não muda o resultado.
function paraData(texto: string): Date {
  const [ano, mes, dia] = texto.split('-').map(Number);
  return new Date(Date.UTC(ano!, mes! - 1, dia));
}

function paraTexto(data: Date): string {
  return data.toISOString().slice(0, 10);
}

export function somarDias(data: string, dias: number): string {
  const d = paraData(data);
  d.setUTCDate(d.getUTCDate() + dias);
  return paraTexto(d);
}

/**
 * Dias úteis de segunda a sexta, sem descontar feriado; o dia de partida não conta. Os prazos das tarefas e da ata
 * descontam os feriados (`somarDiasUteisComFeriados`, d3 p14, regra 1); esta fica para as datas simuladas da
 * demonstração, o prazo da pesquisa (`prazoDaPesquisa`, Para validar), o relatório mensal antigo (`prazoDoRelatorio`) e
 * `emDiaUtil`.
 */
export function somarDiasUteis(data: string, dias: number): string {
  const d = paraData(data);
  let faltam = dias;
  while (faltam > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const semana = d.getUTCDay();
    if (semana !== 0 && semana !== 6) faltam--;
  }
  return paraTexto(d);
}

/** O próprio dia, se for de segunda a sexta; senão, a segunda-feira seguinte. */
export function emDiaUtil(data: string): string {
  return somarDiasUteis(somarDias(data, -1), 1);
}

/** Soma meses; o dia que não existe no mês de chegada vira o último dia dele (31/12 + 2 meses = 28/02). */
export function somarMeses(data: string, meses: number): string {
  const [ano, mes, dia] = data.split('-').map(Number);
  const ultimoDia = new Date(Date.UTC(ano!, mes! - 1 + meses + 1, 0)).getUTCDate();
  return paraTexto(new Date(Date.UTC(ano!, mes! - 1 + meses, Math.min(dia!, ultimoDia))));
}

/** A hora em que a publicação conta para o prazo em horas: a publicação guarda só o dia (hora de Fortaleza). */
export const HORA_DA_PUBLICACAO = '09:00';

/**
 * O prazo a partir da publicação (d3 p14, regra 1): "48 h" em horas corridas, com a hora; "dias" corridos e "meses" que
 * caem em fim de semana ou feriado passam para o dia útil seguinte (rodada 3, leitura em Para validar); "dias úteis" com
 * os feriados nacionais e do Ceará. O próximo Comitê vem de quem chama (`proximoComite`).
 */
export function prazoEm(prazo: Prazo, publicadaEm: string, proximoComite: string): string {
  switch (prazo.tipo) {
    case 'horas': {
      const fim = new Date(Date.parse(`${publicadaEm}T${HORA_DA_PUBLICACAO}:00Z`) + prazo.valor * 3_600_000);
      return fim.toISOString().slice(0, 16);
    }
    case 'dias':
      return emDiaUtilComFeriados(somarDias(publicadaEm, prazo.valor));
    case 'dias_uteis':
      return somarDiasUteisComFeriados(publicadaEm, prazo.valor);
    case 'meses':
      return emDiaUtilComFeriados(somarMeses(publicadaEm, prazo.valor));
    case 'comite':
      return proximoComite;
  }
}

/**
 * As tarefas da resposta à cor publicada, com prazo contado a partir da data de publicação, menos as `jaAbertas` (d3
 * p14, regra 5: não cria outra tarefa do mesmo tipo se já houver uma aberta). Os ids começam em `primeiroId` (quem
 * guarda a lista passa o próximo id livre). `proximoComite` é o prazo de "Acompanhar o caso no Comitê".
 */
export function criarTarefas(
  cor: Cor,
  municipio: number,
  publicadaEm: string,
  primeiroId = 1,
  p: Parametros = PARAMETROS_PADRAO,
  { jaAbertas = new Set<ChaveTarefa>(), proximoComite }: { jaAbertas?: ReadonlySet<ChaveTarefa>; proximoComite: string },
): TarefaResposta[] {
  return respostaPorCor(p)
    [cor].tarefas.filter((t) => !jaAbertas.has(t.chave))
    .map((t, i) => ({
      id: primeiroId + i,
      chave: t.chave,
      titulo: t.titulo,
      municipio,
      cor,
      criada_em: publicadaEm,
      prazo_em: prazoEm(p.prazos_tarefas[t.chave], publicadaEm, proximoComite),
      concluida_em: null,
      encerramento: null,
    }));
}

/**
 * A próxima tarefa da série (d3 p14, regra 4): o acompanhamento quinzenal concluído abre o seguinte, 15 dias depois do
 * prazo do anterior, criado no dia da conclusão.
 */
export function proximaDaSerie(t: TarefaResposta, id: number, concluidaEm: string, p: Parametros = PARAMETROS_PADRAO): TarefaResposta {
  return {
    ...t,
    id,
    criada_em: concluidaEm,
    prazo_em: emDiaUtilComFeriados(somarDias(t.prazo_em.slice(0, 10), p.prazos_tarefas[t.chave].valor)),
    concluida_em: null,
    encerramento: null,
  };
}

/**
 * Situação da tarefa na data de referência (d3 p14: calculada diariamente): no prazo, vence hoje, vencida, concluída,
 * ou o motivo de ter deixado de valer. O prazo com hora conta pelo dia. A feita continua feita mesmo depois.
 */
export function estadoDaTarefa(t: TarefaResposta, dataReferencia: string): EstadoTarefa {
  if (t.concluida_em !== null) return 'concluida';
  if (t.encerramento !== null) return t.encerramento.motivo;
  const dia = t.prazo_em.slice(0, 10);
  if (dataReferencia < dia) return 'no_prazo';
  return dataReferencia === dia ? 'vence_hoje' : 'vencida';
}

/** A tarefa ainda está para fazer: nem concluída, nem cancelada, nem substituída. */
export function tarefaAberta(t: TarefaResposta): boolean {
  return t.concluida_em === null && t.encerramento === null;
}

// ---------------------------------------------------------------- decisão 48: a ata da reunião de escuta

export type SituacaoReuniao = 'agendada' | 'ata_a_registrar' | 'ata_atrasada' | 'realizada';

/** A reunião de escuta é semestral no verde e trimestral no amarelo e no vermelho (seção 5 do PDF). */
export function periodicidadeDaCor(cor: Cor): 'semestral' | 'trimestral' {
  return cor === 'verde' ? 'semestral' : 'trimestral';
}

/** Rodada 5: uma reunião de escuta por vez; a seguinte fica a 30 dias ou mais (leitura em Para validar). */
export const DIAS_ENTRE_REUNIOES = PARAMETROS_PADRAO.dias_entre_reunioes;

/**
 * O último dia para registrar a ata: 5 dias úteis depois da reunião (`p.dias_uteis_ata`), descontando os feriados
 * nacionais e do Ceará (d3 p14, regra 1: "dias úteis" com feriados).
 */
export function prazoDaAta(dataReuniao: string, p: Parametros = PARAMETROS_PADRAO): string {
  return somarDiasUteisComFeriados(dataReuniao, p.dias_uteis_ata);
}

/**
 * O último dia para o articulador responder: 10 dias corridos depois do envio do link (d3 p11 e p21, sugestão "10 dias
 * após o envio"; os 10 dias úteis da decisão 76 caíram na releitura de 04/12).
 */
export function prazoDaPesquisa(envio: string, p: Parametros = PARAMETROS_PADRAO): string {
  return somarDias(envio, p.dias_pesquisa);
}

/**
 * Provisório, só para o relatório mensal antigo (sem tela desde o PR l1-coordenador, que trouxe a Tela 7.3; sai com o motor1): a decisão 77 caiu
 * (d3 p22); o relatório agora é do ciclo e vence no 5º dia útil depois do fim (`periodoDoCiclo(...).prazo_relatorio`).
 */
export function prazoDoRelatorio(mes: string, p: Parametros = PARAMETROS_PADRAO): string {
  return somarDiasUteis(somarDias(somarMeses(`${mes}-01`, 1), -1), p.dia_util_do_relatorio);
}

/**
 * A reunião é marcada antes e a ata registrada depois: com a ata, realizada; antes do dia, agendada; do dia da
 * reunião até o prazo, ata a registrar; passado o prazo sem ata, ata atrasada.
 */
export function situacaoDaReuniao(
  reuniao: { data: string; ata_em: string | null },
  hoje: string,
  p: Parametros = PARAMETROS_PADRAO,
): SituacaoReuniao {
  if (reuniao.ata_em !== null) return 'realizada';
  if (hoje < reuniao.data) return 'agendada';
  return hoje <= prazoDaAta(reuniao.data, p) ? 'ata_a_registrar' : 'ata_atrasada';
}

/** A situação da reunião escrita para a tela, com o prazo da ata ("Ata a registrar até 04/12/2026"). */
export function textoDaReuniao(
  reuniao: { data: string; ata_em: string | null },
  hoje: string,
  p: Parametros = PARAMETROS_PADRAO,
): string {
  const prazo = formatarDia(prazoDaAta(reuniao.data, p));
  switch (situacaoDaReuniao(reuniao, hoje, p)) {
    case 'agendada':
      return 'Agendada';
    case 'ata_a_registrar':
      return `Ata a registrar até ${prazo}`;
    case 'ata_atrasada':
      return `Ata atrasada: o prazo era ${prazo}`;
    case 'realizada':
      return `Ata registrada em ${formatarDia(reuniao.ata_em ?? '')}`;
  }
}

// ---------------------------------------------------------------- decisão 50: o tempo de resposta às ocorrências

/** Meta de resposta à ocorrência, em horas, no padrão. As telas usam `parametros.meta_resposta_horas` (PR P2). */
export const META_RESPOSTA_HORAS = PARAMETROS_PADRAO.meta_resposta_horas;

/** Horas entre duas datas com hora e fuso (AAAA-MM-DDTHH:MM:SS-03:00). */
export function horasEntre(inicio: string, fim: string): number {
  return (Date.parse(fim) - Date.parse(inicio)) / 3_600_000;
}

export interface TempoDeResposta {
  /** Média das horas das ocorrências respondidas; `null` = nenhuma respondida. */
  media_horas: number | null;
  respondidas: number;
  sem_resposta: number;
  /** Respondidas em até 48 h. */
  dentro_da_meta: number;
  fora_da_meta: number;
}

/** As horas para a tela, com o minuto arredondado: "54 h", "2 h 30 min". */
export function textoHoras(horas: number): string {
  const minutos = Math.round(horas * 60);
  const resto = minutos % 60;
  return resto === 0 ? `${minutos / 60} h` : `${Math.floor(minutos / 60)} h ${resto} min`;
}

/** "2026-11-30T10:15:00-03:00" → "30/11/2026 às 10:15" (a hora gravada já é a de Fortaleza). */
export function textoDataHora(dataHora: string): string {
  return `${formatarDia(dataHora.slice(0, 10))} às ${dataHora.slice(11, 16)}`;
}

export function tempoDeResposta(ocorrencias: readonly Ocorrencia[], p: Parametros = PARAMETROS_PADRAO): TempoDeResposta {
  const horas = ocorrencias.flatMap((o) => (o.respondida_em === null ? [] : [horasEntre(o.registrada_em, o.respondida_em)]));
  const dentro = horas.filter((h) => h <= p.meta_resposta_horas).length;
  return {
    media_horas: media(horas),
    respondidas: horas.length,
    sem_resposta: ocorrencias.length - horas.length,
    dentro_da_meta: dentro,
    fora_da_meta: horas.length - dentro,
  };
}

/**
 * Tela 8 (V2 p8): aberta → encaminhada → respondida → encerrada. A resposta registrada depois (ou a ocorrência de antes
 * da Tela 8, sem status) já conta como respondida; a encerrada fica encerrada.
 */
export function statusDaOcorrencia(o: Ocorrencia): StatusOcorrencia {
  if (o.status === 'encerrada') return 'encerrada';
  return o.respondida_em === null ? (o.status ?? 'aberta') : 'respondida';
}

// ---------------------------------------------------------------- decisão 49: pesquisa × ocorrências

const GRAVIDADE_INDICADOR: Record<CorIndicador, number> = { sem_dado: -1, ...GRAVIDADE };

/** A pior de duas cores; "sem dado" perde para qualquer cor. */
export function piorCor(a: CorIndicador, b: CorIndicador): CorIndicador {
  return GRAVIDADE_INDICADOR[b] > GRAVIDADE_INDICADOR[a] ? b : a;
}

/** A cor da pesquisa: a pior entre a média e o NPS ("sem dado" só quando os dois não têm dado). */
export function corDaPesquisa(media: CorIndicador, nps: CorIndicador): CorIndicador {
  return piorCor(media, nps);
}

/** Pesquisa e ocorrências divergem quando uma está verde e a outra vermelha. */
export function divergem(pesquisa: Cor, ocorrencias: Cor): boolean {
  return (pesquisa === 'verde' && ocorrencias === 'vermelho') || (pesquisa === 'vermelho' && ocorrencias === 'verde');
}
