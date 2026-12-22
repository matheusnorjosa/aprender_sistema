/**
 * Lista longa aos poucos: 20 itens e o "Mostrar mais" (`BotaoMostrarMais`, em `PecasDoDesenho`). No papel, a lista sai
 * inteira.
 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';

const POR_VEZ = 20;

/**
 * Verdadeiro enquanto a página é impressa (o PDF do "Exportar" ou o Ctrl+P): a tabela sai inteira, sem a paginação. O
 * `flushSync` põe as linhas na página antes de o navegador montar o papel.
 */
export function useImprimindo(): boolean {
  const [imprimindo, setImprimindo] = useState(false);
  useEffect(() => {
    const antes = (): void => flushSync(() => setImprimindo(true));
    const depois = (): void => setImprimindo(false);
    window.addEventListener('beforeprint', antes);
    window.addEventListener('afterprint', depois);
    return () => {
      window.removeEventListener('beforeprint', antes);
      window.removeEventListener('afterprint', depois);
    };
  }, []);
  return imprimindo;
}

/** `lista` vai no elemento cujos filhos são os itens: ao mostrar mais, o foco vai para o 1º item novo (WCAG 2.4.3). */
export function useAosPoucos<T, E extends HTMLElement>(itens: readonly T[]): { visiveis: readonly T[]; lista: RefObject<E | null>; mostrarMais: () => void } {
  const imprimindo = useImprimindo();
  const [limite, setLimite] = useState(POR_VEZ);
  const lista = useRef<E>(null);
  const mostrarMais = (): void => {
    flushSync(() => setLimite(limite + POR_VEZ));
    const novo = lista.current?.children[limite];
    if (!(novo instanceof HTMLElement)) return;
    novo.tabIndex = -1;
    novo.focus();
  };
  return { visiveis: imprimindo ? itens : itens.slice(0, limite), lista, mostrarMais };
}
