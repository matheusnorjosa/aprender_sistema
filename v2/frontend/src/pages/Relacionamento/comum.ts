/**
 * Datas e carga de dados das telas do Relacionamento. "Hoje" é sempre o dia de Fortaleza (CP-03); as
 * datas da demanda são dias (AAAA-MM-DD), sem conversão de fuso.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import dayjs from 'dayjs';

import type { Demanda, Visita } from '../../api/relacionamento';
import { FORTALEZA_TZ } from '../../utils/datetime';
import { mensagemDoErro } from '../AdminDAT/usuario_form_helpers';

/** AAAA-MM-DD de hoje em Fortaleza. */
export function hojeFortaleza(): string {
  return dayjs().tz(FORTALEZA_TZ).format('YYYY-MM-DD');
}

export const semAcento = (texto: string): string => texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** `filterOption` dos Select com busca por digitação: ignora acento e caixa. */
export const filtrarOpcao = (digitado: string, opcao?: { label?: ReactNode }): boolean =>
  semAcento(String(opcao?.label ?? '')).includes(semAcento(digitado));

/** 15757 → "15.757": quantidades de compra passam de mil. */
export const numero = (n: number): string => n.toLocaleString('pt-BR');
export const plural = (n: number, um: string, varios: string): string => `${numero(n)} ${n === 1 ? um : varios}`;

export function dataBr(dia: string | null): string {
  return dia ? `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}` : '—';
}

/** A visita adiada guarda a data antiga, que não vale mais: ela aparece só como lembrança. */
export function dataDaVisita(visita: Pick<Visita, 'data' | 'situacao'>, aCombinar = 'A combinar'): string {
  if (!visita.data) return aCombinar;
  return visita.situacao === 'ADIADA' ? `${aCombinar} (era ${dataBr(visita.data)})` : dataBr(visita.data);
}

export function estaVencida(demanda: Pick<Demanda, 'situacao' | 'prazo'>): boolean {
  return demanda.situacao !== 'CONCLUIDA' && demanda.prazo !== null && demanda.prazo < hojeFortaleza();
}

const MESES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

/** O mês corrente e os 11 anteriores, para o filtro. */
export function ultimos12Meses(): { value: string; label: string }[] {
  const primeiroDia = dayjs(hojeFortaleza()).startOf('month');
  return Array.from({ length: 12 }, (_, i) => {
    const mes = primeiroDia.subtract(i, 'month');
    return { value: mes.format('YYYY-MM'), label: `${MESES[mes.month()]} de ${mes.year()}` };
  });
}

/**
 * Carrega `buscar` ao montar e sempre que ela mudar. Só a resposta do pedido mais recente vale. O erro fica até
 * uma carga dar certo ou `buscar` mudar (no "Tentar de novo" ele fica, para o foco não sumir com o botão). `buscar` precisa ser estável (função do módulo ou `useCallback`).
 */
export function useCarga<T>(buscar: () => Promise<T>, inicial: T) {
  const [dados, setDados] = useState<T>(inicial);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const pedido = useRef(0);

  const recarregar = useCallback(async (): Promise<boolean> => {
    const este = ++pedido.current;
    setCarregando(true);
    try {
      const resposta = await buscar();
      if (este !== pedido.current) return false;
      setDados(resposta);
      setErro(null);
      return true;
    } catch (error) {
      if (este === pedido.current) setErro(mensagemDoErro(error));
      return false;
    } finally {
      if (este === pedido.current) setCarregando(false);
    }
  }, [buscar]);

  useEffect(() => {
    setErro(null); // outra busca (outro município, outro mês): o erro da anterior não fica na tela
    void recarregar();
  }, [recarregar]);

  return { dados, setDados, erro, carregando, recarregar };
}

/** "Realizada" é marcada à mão e a carga não a traz: o zero não quer dizer que nada aconteceu, então não aparece. */
export const notaDasRealizadas = (n: number): string =>
  n === 0 ? '' : `, ${n} ${n === 1 ? 'marcada como realizada' : 'marcadas como realizadas'}`;
