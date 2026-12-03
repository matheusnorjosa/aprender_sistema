/**
 * Z2 da Ficha (p3; T2-05 e N12): a linha do tempo das cores, um ponto por ciclo publicado sobre a linha, com o ciclo e
 * o nome da cor embaixo. O ponto atual é maior e tem o anel verde. A ideia é a da `LinhaDoTempo.tsx` do 1º PR, sem o pin
 * e sem as marcas de tarefa, feita em HTML e CSS, sem biblioteca de gráfico.
 *
 * A decisão do Comitê aparece ao passar o mouse, no foco do teclado e no toque: cada ponto é um botão, e o balão abre
 * embaixo da linha (Esc, tocar fora ou sair com o mouse fecham; clicar no balão não). O leitor de tela ouve a decisão
 * como descrição do botão; a aba Histórico repete todas. O Tab para num ponto só (o atual, de início), e as setas, o
 * Home e o End andam entre eles, como nas abas: o histórico ganha 6 ciclos por ano. Os pontos ficam numa grade que
 * quebra linha quando não cabem (a 360 px, três por linha): nada rola para o lado. As cores cheias são as do desenho;
 * o amarelo dá 2,26:1 no branco e fica assim (especificação, 4.1), porque o nome da cor vem escrito embaixo de cada
 * ponto.
 */
import { useEffect, useId, useRef, useState, type JSX } from 'react';

import { VISUAL_SEMAFORO } from '../../visual';
import type { Cor } from '../tipos';
import { PASSO } from './setas';

/** As cores cheias dos pontos, as do desenho (p3 Z2). */
const COR_DO_PONTO: Record<Cor, string> = { verde: '#2aac55', amarelo: '#e3a008', vermelho: '#d64541' };

export interface PontoDaLinha {
  /** "C4 · 2026". */
  ciclo: string;
  cor: Cor;
  /** O nome escrito embaixo do ponto: "vermelho", "vermelho provisório". */
  nomeDaCor: string;
  /** As decisões do ciclo, em ordem, uma frase cada. */
  decisoes: readonly string[];
}

export function LinhaDoTempoDasCores({ pontos }: { pontos: readonly PontoDaLinha[] }): JSX.Element {
  const base = useId();
  const caixa = useRef<HTMLDivElement>(null);
  const balao = useRef<HTMLDivElement>(null);
  const focado = useRef<number | null>(null);
  // O mouse está sobre a linha ou o balão: clicar no balão tira o foco do ponto, mas não o fecha.
  const sobre = useRef(false);
  const [ativo, setAtivo] = useState<number | null>(null);
  // A parada do Tab: o último ponto focado; de início, o atual.
  const [parada, setParada] = useState(pontos.length - 1);
  const aberto = ativo === null ? undefined : pontos[ativo];

  // Tocar fora fecha o balão: pelo click, que o arrasto para rolar a tela não gera (o pointerdown, sim). O Esc fecha de
  // qualquer lugar, mesmo com o foco fora da linha (WCAG 1.4.13).
  useEffect(() => {
    if (ativo === null) return undefined;
    const fora = (e: MouseEvent): void => {
      if (!caixa.current?.contains(e.target as Node)) setAtivo(null);
    };
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setAtivo(null);
    };
    document.addEventListener('click', fora);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('click', fora);
      document.removeEventListener('keydown', esc);
    };
  }, [ativo]);

  // No foco e no toque, o balão aberto perto do pé da tela rola para dentro dela. O jsdom não tem scrollIntoView.
  const mostrarBalao = (): void => {
    requestAnimationFrame(() => balao.current?.scrollIntoView?.({ block: 'nearest' }));
  };

  return (
    <div
      ref={caixa}
      className="relative"
      onMouseEnter={() => {
        sobre.current = true;
      }}
      // Ao sair com o mouse, fica o ponto que tem o foco (ou nenhum).
      onMouseLeave={() => {
        sobre.current = false;
        setAtivo(focado.current);
      }}
    >
      {/* `list-none` tira a lista (e o nome dela) do VoiceOver no Safari; o `role="list"` a devolve. */}
      <ol
        role="list"
        aria-label="Ciclos publicados; use as setas"
        className="m-0 grid list-none p-0"
        style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(4.75rem, 1fr))' }}
      >
        {pontos.map((p, i) => {
          const atual = i === pontos.length - 1;
          // Como no desenho: o ponto com cerca de 1,5 vez a altura do rótulo, e o atual com o mesmo miolo mais o anel.
          const tamanho = atual ? 24 : 22;
          return (
            <li key={p.ciclo} className="relative" onMouseEnter={() => setAtivo(i)}>
              {/* A linha passa pelo centro dos pontos: 8 px de cima mais metade da caixa de 32 px. Nas pontas, passa só 1/4
                  da coluna além do 1º e do último ponto, como no desenho. */}
              <span
                aria-hidden="true"
                className="absolute top-[23px] h-0.5"
                style={{ background: VISUAL_SEMAFORO.borda, left: i === 0 ? '25%' : 0, right: i === pontos.length - 1 ? '25%' : 0 }}
              />
              <button
                type="button"
                aria-describedby={`${base}-decisao-${i}`}
                tabIndex={i === parada ? 0 : -1}
                onKeyDown={(e) => {
                  const passo = PASSO[e.key];
                  if (!passo) return;
                  e.preventDefault();
                  e.currentTarget.closest('ol')?.querySelectorAll('button')[passo(i, pontos.length)]?.focus();
                }}
                onFocus={() => {
                  focado.current = i;
                  setParada(i);
                  setAtivo(i);
                  mostrarBalao();
                }}
                onBlur={() => {
                  focado.current = null;
                  if (!sobre.current) setAtivo(null);
                }}
                onClick={() => {
                  setAtivo(i);
                  mostrarBalao();
                }}
                // O contorno de foco por dentro: o balão encosta na base do botão e cobriria o lado de baixo.
                className="relative flex w-full cursor-pointer flex-col items-center border-0 bg-transparent px-0 pb-1 pt-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary-dark"
              >
                <span aria-hidden="true" className="flex h-8 items-center">
                  <span
                    className="block rounded-full"
                    style={{
                      width: tamanho,
                      height: tamanho,
                      background: COR_DO_PONTO[p.cor],
                      // O anel verde do ponto atual, com a folga branca do desenho.
                      boxShadow: atual ? `0 0 0 2px #fff, 0 0 0 5px ${VISUAL_SEMAFORO.destaque}` : undefined,
                    }}
                  />
                </span>
                <span className="mt-1 text-sm font-bold">{p.ciclo}</span>
                <span className="sr-only">,</span>
                <span className="text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
                  {p.nomeDaCor}
                </span>
                {atual && <span className="sr-only">, cor atual</span>}
              </button>
              <span id={`${base}-decisao-${i}`} hidden>
                {p.decisoes.join(' ')}
              </span>
            </li>
          );
        })}
      </ol>
      {aberto && (
        // O mesmo texto da descrição de cada botão: o leitor de tela já o ouve no foco. Encosta na linha (sem margem): no
        // vão, o mouse a caminho do balão sairia da caixa e o fecharia (WCAG 1.4.13).
        <div
          ref={balao}
          aria-hidden="true"
          data-balao
          className="absolute inset-x-0 top-full z-10 rounded-lg border border-solid bg-white p-3 text-sm shadow-md"
          style={{ borderColor: VISUAL_SEMAFORO.caixaBorda }}
        >
          <p className="m-0 font-bold">
            {aberto.ciclo} · {aberto.nomeDaCor}
          </p>
          <ul className="m-0 mt-1 list-none space-y-1 p-0">
            {/* A chave é a posição: duas decisões iguais no mesmo dia dão a mesma frase. */}
            {aberto.decisoes.map((d, i) => (
              <li key={i}>{d}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
