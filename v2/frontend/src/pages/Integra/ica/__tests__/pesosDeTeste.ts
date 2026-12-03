/**
 * Um segundo conjunto de pesos, só para os testes que comparam duas versões (Comparativo, prévia de
 * Pesos e faixas, troca de versão na sessão). Desde 03/12/2026 a demonstração tem uma versão só, a
 * revisada: a original (v5) saiu junto com o componente Estados (UFs).
 */
import type { Pesos } from '../../dados/tipos';

export const PESOS_DE_TESTE: Pesos = {
  municipios: 20,
  frentes: 20,
  turmas: 25,
  professores: 25,
  deslocamento: 10,
};
