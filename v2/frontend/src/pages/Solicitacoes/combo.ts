/**
 * Combo do evento (VIR-17 F, decisão do dono de 02/12/2026): o evento de dois projetos só existe nos combos da
 * planilha. A regra mora no servidor (`combo_nao_permitido`); a tela pergunta ao lookup quem é o parceiro.
 * O que está aqui é da edição: na Nova Solicitação o combo é uma opção do campo Projeto (`para_criacao`).
 */
import { useEffect, useState } from 'react';
import type { LookupItem } from '../../components/ComboBox';
import type { ID } from '../../types';

/** A ajuda do campo Combo: os combos que existem (a lista do servidor, `COMBOS_DE_PROJETOS`). */
export const AJUDA_DO_COMBO =
  'Só nos combos: Uni Duni Tê com Cataventos ou com Projeto Miudezas e Descobertas, e Novo Lendo com PROJETO AMMA. ' +
  'Fora deles, lance um evento para cada projeto.';

/**
 * O 1º projeto tem parceiro de combo? Pergunta ao lookup do campo Combo (`mesmo_grupo_de`). Se a pergunta falha,
 * o campo aparece: o ComboBox mostra o motivo e oferece "Tentar de novo". Enquanto a resposta do projeto novo não
 * chega, vale a última: o parceiro que sobe para o 1º não tira o campo Combo da tela com o foco indo para ele.
 */
export function useTemParceiroDeCombo(
  lookupDoParceiro: (q: string) => Promise<LookupItem[]>,
  projetoId: ID | undefined,
): boolean {
  const [tem, setTem] = useState(false);
  useEffect(() => {
    if (projetoId == null) return undefined;
    let vale = true;
    lookupDoParceiro('')
      .then((itens) => {
        if (vale) setTem(itens.length > 0);
      })
      .catch(() => {
        if (vale) setTem(true);
      });
    return () => {
      vale = false;
    };
  }, [lookupDoParceiro, projetoId]);
  return tem;
}
