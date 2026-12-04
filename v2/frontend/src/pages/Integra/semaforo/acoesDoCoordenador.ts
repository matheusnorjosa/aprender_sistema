/**
 * O motor das ações do coordenador (Desenho V3, p. 15, V-21 da comparação de 03/12; motor2): separado das tarefas da
 * cor. A situação de cada uma das 30 ações do Plano de Ação Pedagógica (3 a 32, `ACOES_DO_PLANO`) é recalculada pela
 * rotina diária; o gerador da demonstração (`dados.ts`) a usa na data de referência. Os prazos saem das 4 datas-âncora
 * (`planoDeReferencia`, em `coordenador.ts`); o cadastro da ficha E e os prazos do 1º contato e da articulação chegam com
 * a Tela 7.0 (frente L). Funções puras, sem relógio: a data chega como argumento.
 */
import { somarDiasUteisComFeriados } from './feriados';
import { PARAMETROS_PADRAO, type Parametros } from './parametros';
import type { SituacaoAcao } from './tipos';

/**
 * A situação da ação (d3 p15; L12): concluída (registro com evidência), atrasada (passou do prazo), atenção (faltam até
 * `p.acoes_atencao` dias úteis, 5 no padrão) ou no prazo.
 */
export function situacaoDaAcao(prazo: string, feitaEm: string | null, hoje: string, p: Parametros = PARAMETROS_PADRAO): SituacaoAcao {
  if (feitaEm !== null) return 'concluida';
  if (prazo < hoje) return 'atrasada';
  return prazo <= somarDiasUteisComFeriados(hoje, p.acoes_atencao) ? 'atencao' : 'no_prazo';
}
