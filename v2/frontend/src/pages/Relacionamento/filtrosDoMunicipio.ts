/**
 * Filtros das abas do histórico do município (21/12/2026): busca por texto (sem acento nem maiúscula), campos de uma
 * escolha e período. Tudo no navegador, sobre as linhas que a aba já carrega: o servidor não muda. Cada aba declara
 * o que a busca procura, qual é a data da linha e quais campos filtram (`DescricaoDaAba`).
 */
import { useMemo, useState, type Dispatch, type SetStateAction } from 'react';

import { numero, plural, semAcento } from './comum';

export interface Opcao {
  value: string;
  label: string;
}

export interface CampoDoFiltro<T> {
  chave: string;
  rotulo: string;
  /** O que o campo diz sem escolha ("Todos"). */
  todos: string;
  /** O que a linha tem neste campo; a linha com mais de um valor (vários formadores) casa por qualquer um. */
  valores: (registro: T) => string[];
  /** Opções fixas, ou calculadas das linhas (ex.: os anos de 2026 a 2036, mais "Sem ano" se houver). Sem elas, saem dos próprios dados. */
  opcoes?: ReadonlyArray<Opcao> | ((registros: readonly T[]) => Opcao[]);
  /** Ordem das opções tiradas dos dados (padrão: alfabética, sem ligar para o acento). */
  ordem?: (a: string, b: string) => number;
}

export interface DescricaoDaAba<T> {
  /** Parte dos ids e nome da aba nos filtros. */
  id: string;
  /** Nome da região de busca ("Filtros das compras"). */
  titulo: string;
  unidade: readonly [um: string, varios: string];
  /** "Nenhuma compra": abre a frase do vazio com filtro. */
  nenhum: string;
  /** Exemplo do que a busca procura. */
  busca: string;
  /** Nome da data que o período filtra ("Data da compra"). */
  periodo: string;
  /** Tudo o que a busca por texto procura na linha. */
  texto: (registro: T) => string;
  /** AAAA-MM-DD da linha (o dia de Fortaleza); `null` = sem data. */
  dia: (registro: T) => string | null;
  campos: ReadonlyArray<CampoDoFiltro<T>>;
}

export interface Filtros {
  texto: string;
  /** AAAA-MM-DD ou vazio. */
  de: string;
  ate: string;
  /** Campo (`chave`) → valor escolhido; o campo sem escolha não está aqui. */
  escolhas: Readonly<Record<string, string>>;
}

export const SEM_FILTROS: Filtros = { texto: '', de: '', ate: '', escolhas: {} };

/** As palavras da busca, sem acento nem maiúscula: a linha precisa ter todas, em qualquer ordem. */
const palavras = (texto: string): string[] => semAcento(texto).split(/\s+/).filter(Boolean);

export const haFiltro = (f: Filtros): boolean =>
  palavras(f.texto).length > 0 || f.de !== '' || f.ate !== '' || Object.keys(f.escolhas).length > 0;

export function filtrar<T>(registros: readonly T[], aba: DescricaoDaAba<T>, f: Filtros): T[] {
  const termos = palavras(f.texto);
  const escolhidos = aba.campos.filter((campo) => f.escolhas[campo.chave] !== undefined);
  const comPeriodo = f.de !== '' || f.ate !== '';
  return registros.filter((registro) => {
    if (termos.length > 0) {
      const alvo = semAcento(aba.texto(registro));
      if (!termos.every((termo) => alvo.includes(termo))) return false;
    }
    if (!escolhidos.every((campo) => campo.valores(registro).includes(f.escolhas[campo.chave] ?? ''))) return false;
    if (comPeriodo) {
      // Sem data não está em período nenhum.
      const dia = aba.dia(registro);
      if (dia === null || (f.de !== '' && dia < f.de) || (f.ate !== '' && dia > f.ate)) return false;
    }
    return true;
  });
}

const ALFABETICA = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true }).compare;

export function opcoesDoCampo<T>(registros: readonly T[], campo: CampoDoFiltro<T>): Opcao[] {
  if (typeof campo.opcoes === 'function') return campo.opcoes(registros);
  if (campo.opcoes) return [...campo.opcoes];
  const valores = new Set(registros.flatMap((registro) => campo.valores(registro)));
  return [...valores].sort(campo.ordem ?? ALFABETICA).map((valor) => ({ value: valor, label: valor }));
}

export interface FiltroDaAba<T> {
  aba: DescricaoDaAba<T>;
  /** Todas as linhas da aba. */
  registros: readonly T[];
  filtros: Filtros;
  setFiltros: Dispatch<SetStateAction<Filtros>>;
  /** As que passam nos filtros. */
  filtrados: T[];
  ativo: boolean;
}

export function useFiltroDaAba<T>(registros: readonly T[], aba: DescricaoDaAba<T>): FiltroDaAba<T> {
  const [filtros, setFiltros] = useState<Filtros>(SEM_FILTROS);
  const filtrados = useMemo(() => filtrar(registros, aba, filtros), [registros, aba, filtros]);
  return { aba, registros, filtros, setFiltros, filtrados, ativo: haFiltro(filtros) };
}

type Contagem = { ativo: boolean; registros: readonly unknown[]; filtrados: readonly unknown[] };

/** "Compras (10)" ou, com filtro, "Compras (3 de 10)". */
export const rotuloDaAba = (nome: string, { ativo, registros, filtrados }: Contagem): string =>
  `${nome} (${ativo ? `${filtrados.length} de ${registros.length}` : registros.length})`;

/** O aviso da aba: "10 compras" ou "3 de 10 compras", mais quantas, entre as que passam nos outros filtros, ficaram de fora do período por não terem data. */
export function textoDaContagem<T>({ aba, registros, filtros, filtrados, ativo }: FiltroDaAba<T>): string {
  const [um, varios] = aba.unidade;
  const total = plural(registros.length, um, varios);
  const base = ativo ? `${numero(filtrados.length)} de ${total}` : total;
  // As sem data que passariam nos outros filtros: é o que o período tirou da lista.
  const semData =
    filtros.de || filtros.ate
      ? filtrar(registros, aba, { ...filtros, de: '', ate: '' }).filter((registro) => aba.dia(registro) === null).length
      : 0;
  return semData === 0 ? base : `${base}. ${semData} sem data ${semData === 1 ? 'não entra' : 'não entram'} no período.`;
}
