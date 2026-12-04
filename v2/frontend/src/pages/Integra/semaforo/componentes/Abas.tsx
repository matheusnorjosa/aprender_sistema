/**
 * L9 do desenho V3 (p3 Z4, p8 Z2, p10 Z2, p12 Z1): a aba ativa com o texto verde em negrito e o sublinhado verde
 * grosso, e um fio cinza sob todas. Segue o padrão de abas do WAI-ARIA: as setas, o Home e o End andam entre as abas e
 * já as abrem; o Tab vai da aba ativa para o painel. Sem espaço, as abas quebram linha em vez de rolar para o lado (4.2).
 */
import { useEffect, useId, useRef, useState, type JSX, type KeyboardEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';

import { VISUAL_SEMAFORO } from '../../visual';
import { PASSO } from './setas';

export interface Aba<C extends string> {
  chave: C;
  rotulo: ReactNode;
}

interface AbasProps<C extends string> {
  /** O nome da lista de abas, para o leitor de tela. */
  rotulo: string;
  abas: readonly Aba<C>[];
  ativa: C;
  aoTrocar: (chave: C) => void;
  /** O conteúdo da aba ativa. */
  children: ReactNode;
  /** Ao abrir a tela, leva o foco (e a rolagem) ao painel: quem chega por um link para a aba (N3). */
  focarPainel?: boolean;
  /** A partir de 992 px, as abas vão de uma borda à outra da fileira (a Ficha, p3 Z4); embaixo disso, ficam à esquerda. */
  espalhar?: boolean;
}

export function Abas<C extends string>({ rotulo, abas, ativa, aoTrocar, children, focarPainel = false, espalhar = false }: AbasProps<C>): JSX.Element {
  const base = useId();
  const botoes = useRef(new Map<C, HTMLButtonElement>());
  const painel = useRef<HTMLDivElement>(null);
  // Só na montagem (o valor de então): trocar de aba depois não tira o foco da aba.
  const focarNaMontagem = useRef(focarPainel);
  useEffect(() => {
    if (focarNaMontagem.current) painel.current?.focus();
  }, []);
  const idDaAba = (chave: C): string => `${base}-aba-${chave}`;
  // A aba marcada já como selecionada antes do foco: o leitor de tela anuncia a aba no foco, e a `ativa` só muda no
  // render seguinte (vem do endereço).
  const [marcada, setMarcada] = useState(ativa);
  useEffect(() => setMarcada(ativa), [ativa]);

  const aoTeclar = (e: KeyboardEvent<HTMLDivElement>): void => {
    const passo = PASSO[e.key];
    if (!passo) return;
    e.preventDefault();
    // O passo sai da aba focada: com a tecla repetida, a `ativa` ainda pode ser a de antes.
    const focada = abas.findIndex((a) => botoes.current.get(a.chave) === e.target);
    const proxima = abas[passo(focada === -1 ? abas.findIndex((a) => a.chave === marcada) : focada, abas.length)]!.chave;
    flushSync(() => setMarcada(proxima));
    botoes.current.get(proxima)?.focus();
    aoTrocar(proxima);
  };

  return (
    <div>
      <div
        role="tablist"
        aria-label={rotulo}
        onKeyDown={aoTeclar}
        className={`flex flex-wrap border-0 border-b border-solid ${espalhar ? 'lg:justify-between' : ''}`}
        style={{ borderColor: VISUAL_SEMAFORO.borda }}
      >
        {abas.map(({ chave, rotulo: texto }) => {
          const atual = chave === marcada;
          return (
            <button
              key={chave}
              ref={(el) => {
                if (el) botoes.current.set(chave, el);
                else botoes.current.delete(chave);
              }}
              type="button"
              role="tab"
              id={idDaAba(chave)}
              aria-selected={atual}
              aria-controls={`${base}-painel`}
              tabIndex={atual ? 0 : -1}
              onClick={() => aoTrocar(chave)}
              className={`-mb-px min-h-10 cursor-pointer border-0 border-b-[3px] border-solid bg-transparent px-1.5 py-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary-dark ${atual ? 'font-bold' : ''}`}
              style={{
                borderBottomColor: atual ? VISUAL_SEMAFORO.destaque : 'transparent',
                // As inativas no cinza do desenho (p3 Z4, p12 Z1); a do momento reservado fica vermelha (`AbaConfidencial`).
                color: atual ? VISUAL_SEMAFORO.link : VISUAL_SEMAFORO.textoCabecalho,
                // O fio cinza sob cada aba, no último pixel dela (o mesmo da borda da fileira): quando as abas quebram
                // linha, as de cima também ficam sobre o fio, e o sublinhado da ativa não fica solto.
                ...(atual ? {} : { backgroundImage: `linear-gradient(to top, ${VISUAL_SEMAFORO.borda} 1px, transparent 1px)`, backgroundOrigin: 'border-box' }),
              }}
            >
              {texto}
            </button>
          );
        })}
      </div>
      {/* O anel de foco do painel (quem chega pelo link da aba, N3) fica 4 px longe do conteúdo: colado, ele tapava a
          borda do destaque (L8). O vão fica dentro do painel, para o anel não cobrir o fio das abas. */}
      <div
        ref={painel}
        role="tabpanel"
        id={`${base}-painel`}
        aria-labelledby={idDaAba(marcada)}
        tabIndex={0}
        className="px-1 pb-1 pt-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-dark"
      >
        {children}
      </div>
    </div>
  );
}
