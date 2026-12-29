/**
 * Link do roteador no meio de um texto: na cor de link do tema, sublinhado e com o foco do teclado à vista (WCAG
 * 1.4.1 e 2.4.7). O reset do Tailwind deixa o `<a>` na cor do texto e sem sublinhado, e o do AntD tira o sublinhado
 * no foco e no mouse e o contorno de `a:focus`; por isso as classes de `hover`, `focus` e `focus-visible`.
 */
import type { JSX } from 'react';
import { Link, type LinkProps } from 'react-router';
import theme from 'antd/es/theme';

const APARENCIA =
  'underline hover:underline focus:underline focus-visible:outline focus-visible:outline-2 ' +
  'focus-visible:outline-offset-2 focus-visible:outline-current';

export function LinkDeTexto({ className = '', ...props }: Omit<LinkProps, 'style'>): JSX.Element {
  const { token } = theme.useToken();
  return <Link {...props} className={`${APARENCIA} ${className}`} style={{ color: token.colorLink }} />;
}
