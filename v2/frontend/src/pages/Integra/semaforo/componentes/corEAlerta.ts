/**
 * Cores e alertas das telas do Semáforo (Pesquisa, Relatório mensal, Ficha e Painel da gestora).
 *
 * O documento de requisitos do Semáforo usa os mesmos tons do ICA (vermelho, amarelo e verde; ver
 * `__tests__/corEAlerta.test.ts`), então as cores vêm de `ica/componentes/estilos.ts`, com o contraste já conferido
 * lá: texto 4,5:1 sobre o fundo e barra 3:1. Toda cor vai para a tela com o nome escrito ao lado.
 */
import { COR_ESTRATO, type CorEstrato } from '../../ica/componentes/estilos';
import type { MunicipioSemaforo, SituacaoMunicipio } from '../dados';
import type { Cor, CorIndicador, DecisaoComite, ResultadoCor, TarefaResposta } from '../tipos';

export const COR_SEMAFORO: Record<CorIndicador, CorEstrato> = {
  verde: COR_ESTRATO.adequada,
  amarelo: COR_ESTRATO.atencao,
  vermelho: COR_ESTRATO.sobrecarga,
  sem_dado: { fundo: '#F0F0F0', texto: '#3D3D3D', forte: '#6B6B6B' },
};

export const CORES: readonly Cor[] = ['verde', 'amarelo', 'vermelho'];

/** "Horizonte-CE". */
export function nomeDoMunicipio(m: { nome: string; uf: string }): string {
  return `${m.nome}-${m.uf}`;
}

/**
 * De onde nasceu a tarefa: o vermelho na hora (decisão 38, o Comitê ainda confirma ou desfaz) ou a cor que o Comitê
 * publicou. A tarefa nasce no dia da decisão, com a cor dela (`tarefasDepoisDaPublicacao`).
 */
export function nasceuNaHora(tarefa: TarefaResposta, decisoes: readonly DecisaoComite[]): boolean {
  return decisoes.some(
    (d) =>
      d.municipio === tarefa.municipio &&
      d.publicada_em === tarefa.criada_em &&
      d.cor_publicada === tarefa.cor &&
      d.origem === 'vermelho_automatico',
  );
}

/** A cor sugerida do ciclo atual (o último ciclo da situação). */
export function sugeridaAgora(situacoes: readonly SituacaoMunicipio[], municipio: number): ResultadoCor | null {
  return situacoes.find((s) => s.municipio === municipio)?.ciclos.at(-1)?.resultado ?? null;
}

/**
 * Decisão 46: cada projeto do município tem o seu coordenador. Os coordenadores de todos os projetos, sem repetir,
 * na ordem dos projetos (o projeto sem coordenador fica de fora).
 */
export function coordenadoresDoMunicipio<C extends { id: number }>(m: MunicipioSemaforo | undefined, coordenadores: readonly C[]): C[] {
  const ids = [...new Set((m?.projetos ?? []).flatMap((p) => (p.coordenador === null ? [] : [p.coordenador])))];
  return ids.flatMap((id) => coordenadores.filter((c) => c.id === id));
}

/**
 * Para quem iria o alerta de piora: só o "Município passa a vermelho" tem aviso (d3 p20, seção 11, e p13), na hora,
 * para a gestora de referência, a gestora pedagógica, a SPE, a Líder do NFP e a Diretoria (a Diretoria segue a Líder,
 * decisão de 04/12). A tabela não tem linha para "passa a amarelo": sem destinatários. Na versão real, o alerta chega no
 * sistema e por e-mail institucional (decisão 83); no protótipo nada é enviado.
 */
export function destinatariosDaPiora(cor: Cor, gestora: string): string[] {
  if (cor !== 'vermelho') return [];
  return [`${gestora} (gestora de referência)`, 'Gestora pedagógica', 'SPE', 'Líder do NFP', 'Diretoria'];
}

/** O que uma tela guarda depois de tentar registrar: os erros, ou a cor de antes para comparar com a de agora. */
export type Retorno =
  | { ok: false; erros: string[] }
  | {
      ok: true;
      municipio: number;
      /** Frase do que foi registrado ("Relatório de 12/2026 registrado para Sobral-CE."). */
      titulo: string;
      /** A cor sugerida antes do registro; sem ela (registro que não mexe na cor), a tela mostra só o título. */
      antes?: ResultadoCor;
      /** Veio do momento reservado: o alerta leva só a cor, sem o conteúdo da queixa. */
      reservado?: boolean;
      /** Antes do registro, a cor em vigor já era um vermelho na hora esperando o Comitê (não foi este registro que a mudou). */
      aguardandoAntes?: boolean;
    };
