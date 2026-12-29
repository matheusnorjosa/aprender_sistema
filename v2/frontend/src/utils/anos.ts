/**
 * Anos oferecidos nas caixas de seleção da tela (pedido de 21/12/2026): de 2026 a 2036, para os anos futuros já
 * estarem prontos. Só a lista que se mostra muda; o que o servidor aceita não (2020 a 2100, `ANO_MINIMO_ACEITO` e
 * `ANO_MAXIMO_ACEITO`). Fonte única: nenhuma tela monta lista de ano por conta própria.
 */

export const ANO_INICIAL = 2026;
export const ANO_FINAL = 2036;

/** O que o servidor aceita nos campos de ano digitáveis (Ações, Cadastros, Registros e Plano). */
export const ANO_MINIMO_ACEITO = 2020;
export const ANO_MAXIMO_ACEITO = 2100;

export interface OpcaoDeAno {
  value: number;
  label: string;
}

export type OrdemDosAnos = 'crescente' | 'decrescente';

/**
 * As opções de um `Select` de ano: 2026 a 2036. Se `atual` (o valor do registro editado ou do filtro) está fora da
 * faixa, ele entra também, no seu lugar da ordem: a caixa nunca fica em branco nem perde o valor ao salvar.
 */
export function opcoesDeAno(atual?: number | null, ordem: OrdemDosAnos = 'crescente'): OpcaoDeAno[] {
  const anos = new Set<number>();
  for (let ano = ANO_INICIAL; ano <= ANO_FINAL; ano += 1) anos.add(ano);
  if (typeof atual === 'number' && Number.isInteger(atual)) anos.add(atual);
  const ordenados = [...anos].sort((a, b) => (ordem === 'crescente' ? a - b : b - a));
  return ordenados.map((ano) => ({ value: ano, label: String(ano) }));
}

/** Regra de formulário (`rules` do AntD) do ano digitado: inteiro de 2020 a 2100. Vai junto da de obrigatório. */
export const REGRA_DO_ANO = {
  type: 'number',
  min: ANO_MINIMO_ACEITO,
  max: ANO_MAXIMO_ACEITO,
  message: `Informe um ano de ${ANO_MINIMO_ACEITO} a ${ANO_MAXIMO_ACEITO}`,
} as const;

/** Ano inteiro de 2020 a 2100: a mesma faixa que o servidor aceita. */
export function anoDentroDoAceito(ano: number | null | undefined): ano is number {
  return typeof ano === 'number' && Number.isInteger(ano) && ano >= ANO_MINIMO_ACEITO && ano <= ANO_MAXIMO_ACEITO;
}

/** O ano de um texto digitado: só com 4 dígitos (o resto, como "20" no meio da digitação, ainda não é ano). */
export function anoDigitado(texto: string): number | null {
  const digitos = texto.replace(/\D/g, '');
  return digitos.length === 4 ? Number(digitos) : null;
}
