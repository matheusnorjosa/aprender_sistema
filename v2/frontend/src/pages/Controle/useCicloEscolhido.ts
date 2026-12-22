/**
 * O ciclo escolhido em Ciclos e Ações e na Linha do tempo (as duas telas usam o mesmo).
 *
 * Vale, nesta ordem: o do endereço (`?ciclo=`, de onde vêm os links entre as telas e o das notificações), o último
 * escolhido nesta aba (o menu não leva o ciclo no endereço) e o primeiro da lista.
 */
import { useEffect, useState } from 'react';
import { message } from 'antd';
import { useSearchParams } from 'react-router';

import { listCiclosAcoes } from '../../api/acoesNotificacao';
import { fetchAPI } from '../../api/config';
import type { CicloAcoes } from '../../types/acoesNotificacao';

export const CHAVE_ULTIMO_CICLO = 'acoes-internas:ultimo-ciclo';

function idDoCiclo(texto: string | null): number | null {
  const id = Number(texto);
  return Number.isInteger(id) && id > 0 ? id : null;
}

interface CicloEscolhido {
  ciclo: CicloAcoes | null;
  escolher: (id: number) => void;
  /** Os ciclos da busca, sempre com o escolhido (a busca troca a lista e ele pode sair dela). */
  opcoes: CicloAcoes[];
  buscar: (texto: string) => void;
  carregando: boolean;
}

export function useCicloEscolhido(): CicloEscolhido {
  const [params, setParams] = useSearchParams();
  const [pedido, setPedido] = useState<number | null>(
    () => idDoCiclo(params.get('ciclo')) ?? idDoCiclo(sessionStorage.getItem(CHAVE_ULTIMO_CICLO)),
  );
  const [escolhido, setEscolhido] = useState<CicloAcoes | null>(null);
  const [primeiro, setPrimeiro] = useState<CicloAcoes | null>(null);
  const [ciclos, setCiclos] = useState<CicloAcoes[]>([]);
  const [busca, setBusca] = useState<string>('');
  const [carregando, setCarregando] = useState<boolean>(false);

  // Busca no servidor (projeto e município): a lista traz até 100 ciclos por vez.
  useEffect(() => {
    let ignore = false;
    const timer = window.setTimeout(
      () => {
        setCarregando(true);
        listCiclosAcoes({ page_size: 100, ordering: '-ano', search: busca })
          .then((data) => {
            if (ignore) return;
            setCiclos(data.results);
            setPrimeiro((atual) => atual ?? data.results[0] ?? null);
          })
          .catch((error: unknown) => {
            if (!ignore) message.error(`Erro ao carregar ciclos: ${(error as Error).message}`);
          })
          .finally(() => {
            if (!ignore) setCarregando(false);
          });
      },
      busca ? 300 : 0,
    );
    return () => {
      ignore = true;
      window.clearTimeout(timer);
    };
  }, [busca]);

  // O ciclo pedido vem pelo id: ele pode não estar entre os 100 da lista.
  useEffect(() => {
    if (pedido === null) return;
    let ignore = false;
    fetchAPI<CicloAcoes>(`/ciclos-acoes/${pedido}/`)
      .then((encontrado) => {
        if (ignore) return;
        sessionStorage.setItem(CHAVE_ULTIMO_CICLO, String(encontrado.id));
        setEscolhido(encontrado);
        setPedido(null);
      })
      .catch((error: unknown) => {
        if (ignore) return;
        sessionStorage.removeItem(CHAVE_ULTIMO_CICLO);
        message.error(`Não foi possível abrir o ciclo pedido: ${(error as Error).message}`);
        setParams({}, { replace: true });
        setPedido(null);
      });
    return () => {
      ignore = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- setParams muda a cada navegação e refaria o pedido
  }, [pedido]);

  // Enquanto o pedido não responde, nenhum: mostrar o primeiro da lista seria mostrar o ciclo errado.
  const ciclo = escolhido ?? (pedido === null ? primeiro : null);
  const opcoes = ciclo && !ciclos.some((item) => item.id === ciclo.id) ? [ciclo, ...ciclos] : ciclos;

  const escolher = (id: number): void => {
    const novo = opcoes.find((item) => item.id === id);
    if (!novo) return;
    sessionStorage.setItem(CHAVE_ULTIMO_CICLO, String(id));
    setEscolhido(novo);
    setPedido(null);
    setParams({ ciclo: String(id) }, { replace: true });
  };

  return { ciclo, escolher, opcoes, buscar: setBusca, carregando };
}
