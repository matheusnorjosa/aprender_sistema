/** Número no formato brasileiro: 2906 → "2.906"; com casas fixas, 2.6 → "2,6". */
export function numero(valor: number, casas = 0): string {
  return valor.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
}

/** Contagem com a palavra no número certo: (1, 'ação', 'ações') → "1 ação". */
export function contagem(total: number, singular: string, plural: string): string {
  return `${numero(total)} ${total === 1 ? singular : plural}`;
}
