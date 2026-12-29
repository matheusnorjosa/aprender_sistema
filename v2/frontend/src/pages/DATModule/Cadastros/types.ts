/**
 * Shared types for Cadastros page modules.
 */

import type { ID } from '../../../types';

/**
 * Cadastro record interface.
 * Kept in a dedicated module to avoid circular imports between view helpers.
 */
export interface CadastroRecord {
  id: ID;
  projeto_geral_nome: string;
  municipio_nome: string;
  // Ano, UF, datas e quantidades só vêm no detalhe (DATCadastroListSerializer): na lista, aparecem se vierem.
  uf?: string;
  ano?: number | null;
  status_criacao_curso?: string;
  data_criacao_curso?: string;
  status_chaves?: string;
  data_chaves?: string;
  status_instrucoes?: string;
  data_instrucoes?: string;
  status_envio?: string;
  data_envio?: string;
  status_recebidos?: string;
  quantidade_recebidos?: number;
  status_validados?: string;
  quantidade_validados?: number;
  status_importados?: string;
  quantidade_importados?: number;
  [key: string]: unknown;
}
