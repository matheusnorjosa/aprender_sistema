/**
 * O ⚠️ ao lado do nome do município INATIVO (pedido do dono de 03/12/2026): "Município Inativo" ao passar o mouse e
 * ao focar pelo teclado ou tocar (fica aberto enquanto o ⚠️ tiver foco; Esc fecha o aviso). Município ativo não
 * ganha nada.
 *
 * A marca vem do cadastro real (`dados/municipiosInativos.ts`). Para usar em qualquer tela da Integra (ICA,
 * Deslocamento e, depois, Semáforo), logo depois do nome: `{m.nome}-{m.uf}<MarcaMunicipioInativo nome={m.nome} uf={m.uf} />`.
 * Não ponha dentro de `<label>` nem de link: o ⚠️ recebe foco próprio.
 *
 * Na impressão, sai "(inativo)" escrito ao lado, porque o papel não mostra o aviso.
 */
import { useEffect, useRef, useState, type JSX } from 'react';
import { Tooltip } from 'antd';

import { useMunicipiosInativos } from './dados/municipiosInativos';

export const TEXTO_INATIVO = 'Município Inativo';

export default function MarcaMunicipioInativo({ nome, uf }: { nome: string; uf: string }): JSX.Element | null {
  const { ehInativo } = useMunicipiosInativos();
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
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
      {/* Espaço de texto, e não margem, para o nome acessível da célula não grudar ("Itagi-BA Município Inativo"). */}
      {' '}
      {/* O aviso fica fora do leitor de tela: o nome já vem do aria-label, e o antd o ligaria como descrição repetida. */}
      <Tooltip
        title={<span aria-hidden="true">{TEXTO_INATIVO}</span>}
        trigger={['hover', 'focus']}
        open={aberto}
        // Com o foco no ⚠️, o mouse sair (ou o mouseleave que o toque dispara no celular) não fecha o aviso (WCAG 1.4.13).
        onOpenChange={(v) => setAberto(v || document.activeElement === ref.current)}
      >
        {/* Alvo de 24 px para o dedo no celular (WCAG 2.2, 2.5.8), sem mudar o desenho do ícone. */}
        <span
          ref={ref}
          role="img"
          aria-label={TEXTO_INATIVO}
          tabIndex={0}
          onBlur={() => setAberto(false)}
          className="inline-block min-h-6 min-w-6 cursor-help rounded-sm text-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-dark"
        >
          ⚠️
        </span>
      </Tooltip>
      <span className="hidden print:inline"> (inativo)</span>
    </>
  );
}

/**
 * A marca dentro de um link ou botão (o quadro do mosaico, o cartão do Comitê), onde o ⚠️ não pode ter foco próprio: o
 * ícone só para a vista, e "Município Inativo" para o leitor de tela no nome do controle. Num controle com `aria-label`,
 * some o texto ao rótulo (`TEXTO_INATIVO`).
 */
export function MarcaInativoNoControle({ nome, uf }: { nome: string; uf: string }): JSX.Element | null {
  const { ehInativo } = useMunicipiosInativos();
  if (!ehInativo(nome, uf)) return null;
  return (
    <>
      {' '}
      <span aria-hidden="true">⚠️</span>
      <span className="sr-only">{TEXTO_INATIVO}</span>
      <span className="hidden print:inline"> (inativo)</span>
    </>
  );
}
