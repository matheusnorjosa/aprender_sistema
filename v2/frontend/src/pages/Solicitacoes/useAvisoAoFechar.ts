/**
 * Recarregar ou fechar a aba não passa pelo roteador: com algo a perder, o aviso do próprio navegador
 * (`beforeunload`). Usado pela Nova Solicitação e pela Edição.
 */
import { useEffect } from 'react';
import { lerAvisoDoLogin, storageKeys } from '../../utils/storage';

export function useAvisoAoFechar(temOQuePerder: boolean): void {
  useEffect(() => {
    if (!temOQuePerder) return undefined;
    const aoDescarregar = (e: BeforeUnloadEvent): void => {
      // O reload do próprio app leva ao login e não é segurado: a sessão encerrada guarda o
      // motivo para o login; o "Sair" apaga o horário comum às abas (App.tsx). Com Cancelar, a
      // aba ficaria na página sem sessão e o app não a levaria mais ao login.
      if (lerAvisoDoLogin() !== null) return;
      try {
        if (localStorage.getItem(storageKeys.sessaoUltimaResposta) === null) return;
      } catch {
        // storage bloqueado: sem como saber, segue perguntando
      }
      e.preventDefault();
    };
    window.addEventListener('beforeunload', aoDescarregar);
    return () => window.removeEventListener('beforeunload', aoDescarregar);
  }, [temOQuePerder]);
}
