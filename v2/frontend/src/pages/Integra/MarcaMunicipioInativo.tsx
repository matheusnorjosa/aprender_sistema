/**
 * O ⚠️ ao lado do nome do município INATIVO (pedido do dono de 03/12/2026): "Município Inativo" ao passar o mouse e
 * ao focar pelo teclado (Esc fecha o aviso). Município ativo não ganha nada.
 *
 * A marca vem do cadastro real (`dados/municipiosInativos.ts`). Para usar em qualquer tela da Integra (ICA,
 * Deslocamento e, depois, Semáforo), logo depois do nome: `{m.nome}-{m.uf}<MarcaMunicipioInativo nome={m.nome} uf={m.uf} />`.
 * Não ponha dentro de `<label>` nem de link: o ⚠️ recebe foco próprio.
 *
 * Na impressão, sai "(inativo)" escrito ao lado, porque o papel não mostra o aviso.
 */
import { useEffect, useState, type JSX } from 'react';
import { Tooltip } from 'antd';

import { useMunicipiosInativos } from './dados/municipiosInativos';

const TEXTO_INATIVO = 'Município Inativo';

export default function MarcaMunicipioInativo({ nome, uf }: { nome: string; uf: string }): JSX.Element | null {
  const { ehInativo } = useMunicipiosInativos();
  const [aberto, setAberto] = useState(false);
  // Esc fecha o aviso aberto pelo mouse também, sem foco no ⚠️ (WCAG 1.4.13); o antd não fecha sozinho.
  useEffect(() => {
    if (!aberto) return;
    const fechar = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setAberto(false);
    };
    document.addEventListener('keydown', fechar);
    return () => document.removeEventListener('keydown', fechar);
  }, [aberto]);
  if (!ehInativo(nome, uf)) return null;
  return (
    <>
      <Tooltip title={TEXTO_INATIVO} trigger={['hover', 'focus']} open={aberto} onOpenChange={setAberto}>
        <span
          role="img"
          aria-label={TEXTO_INATIVO}
          tabIndex={0}
          className="ml-1 cursor-help rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-dark"
        >
          ⚠️
        </span>
      </Tooltip>
      <span className="hidden print:inline"> (inativo)</span>
    </>
  );
}
