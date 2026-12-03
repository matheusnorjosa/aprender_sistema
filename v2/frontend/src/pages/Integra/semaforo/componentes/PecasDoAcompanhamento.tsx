/**
 * Peças das telas de acompanhamento do Semáforo (Comitê, Painel da gestora): a cor com o nome escrito e um rótulo
 * ("Sugerida: Vermelho") e a seta de mudança. A Ficha do município usa as peças do desenho V3 (`PecasDoDesenho`).
 * O aviso de quem vê a tela vem de `PecasDoRegistro`.
 *
 * Cores: `COR_SEMAFORO` (os pares fundo/texto das faixas do ICA, texto acima de 4,5:1, conferido em
 * `ica/__tests__/componentes.test.tsx`); a borda na cor do texto marca a etiqueta no fundo branco.
 */
import type { JSX } from 'react';

import { mudancaEntreCiclos, ROTULO_COR } from '../regras';
import type { Cor, CorIndicador } from '../tipos';
import { COR_SEMAFORO as COR_ETIQUETA } from './corEAlerta';

const CLASSE_ETIQUETA = 'inline-block rounded border px-1.5 text-sm font-semibold whitespace-nowrap';

/** A cor com o nome escrito ("Vermelho"); com `rotulo`, "Sugerida: Vermelho". */
export function CorComNome({ cor, rotulo }: { cor: CorIndicador; rotulo?: string }): JSX.Element {
  const { fundo, texto } = COR_ETIQUETA[cor];
  return (
    <span className={CLASSE_ETIQUETA} style={{ background: fundo, color: texto, borderColor: texto }}>
      {rotulo ? `${rotulo}: ` : ''}
      {ROTULO_COR[cor]}
    </span>
  );
}

/** "▼ Piorou: era amarelo", "▲ Melhorou: era vermelho", "Sem mudança" (a seta não é lida: o texto diz). */
export function Mudanca({ anterior, atual }: { anterior: Cor | null; atual: Cor }): JSX.Element {
  const { seta, texto } = mudancaEntreCiclos(anterior, atual);
  return (
    <span>
      {seta && <span aria-hidden="true">{seta} </span>}
      {texto}
    </span>
  );
}
