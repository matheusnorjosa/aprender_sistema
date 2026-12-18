/**
 * "Publicar no Google" (Meus Eventos e Edição do evento): leva à tela de publicação.
 *
 * Parece link e mostra o foco do teclado (WCAG 2.4.7). O reset do AntD tira o sublinhado no foco e no mouse e o
 * contorno de `a:focus`; por isso as classes de `hover`, `focus` e `focus-visible`, que são mais fortes.
 */
import type { JSX } from 'react';
import { Link } from 'react-router';
import theme from 'antd/es/theme';

const APARENCIA =
  'underline hover:underline focus:underline focus-visible:outline focus-visible:outline-2 ' +
  'focus-visible:outline-offset-2 focus-visible:outline-current';

export function LinkPublicarNoGoogle({ nome, className = '' }: { nome?: string; className?: string }): JSX.Element {
  const { token } = theme.useToken();
  return (
    <Link
      to="/solicitacoes/publicacao"
      className={`${APARENCIA} ${className}`}
      style={{ color: token.colorLink }}
      {...(nome ? { 'aria-label': nome } : {})}
    >
      Publicar no Google
    </Link>
  );
}
