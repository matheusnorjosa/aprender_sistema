/** "Publicar no Google" (Meus Eventos e Edição do evento): leva à tela de publicação. */
import type { JSX } from 'react';
import { LinkDeTexto } from '../../components/LinkDeTexto';

export function LinkPublicarNoGoogle({ nome, className = '' }: { nome?: string; className?: string }): JSX.Element {
  return (
    <LinkDeTexto to="/solicitacoes/publicacao" className={className} {...(nome ? { 'aria-label': nome } : {})}>
      Publicar no Google
    </LinkDeTexto>
  );
}
