/**
 * Marca "Município Inativo" da Integra (pedido do dono de 03/12/2026, itens 7 e 8).
 *
 * Um lugar só para informar: o cadastro REAL (`Municipio.ativo`, caixa "Município ativo" em Cadastros > Municípios,
 * `/dat/admin/municipios`). A Integra lê os inativos UMA vez por entrada na Integra em
 * `GET /api/integra/municipios-inativos/` (só id, nome e UF; a mesma regra de acesso da Integra) e guarda aqui.
 * Trocar de tela dentro da Integra não lê de novo; sair dela (ex.: para Cadastros > Municípios) e voltar pelo menu,
 * sim, sem precisar recarregar a página.
 *
 * Casa com os municípios da Integra pelo nome e pela UF, sem acento, sem diferença de maiúscula e de espaço. O que
 * não casa é ativo (ex.: "Amigos do Bem (Mauriti)", que não é linha do cadastro). Se a leitura falhar, todos ficam
 * ativos e o erro vai para o log; a próxima tela que montar tenta de novo. Até a lista chegar, todos contam como ativos:
 * a primeira pintura do ICA sai sem a marca e é refeita em seguida.
 *
 * Como usar (ICA e Deslocamento hoje; Semáforo, DFF e Tríade depois):
 * - ao lado do nome do município: `<MarcaMunicipioInativo nome={m.nome} uf={m.uf} />` (`../MarcaMunicipioInativo`);
 * - quando a tela precisa da regra: `useMunicipiosInativos().ehInativo(nome, uf)`.
 *
 * No ICA, o inativo é o status `'suspenso'` da carteira (`marcarInativos`): fica na carteira e não pesa. A palavra na
 * tela é "Inativo". Nos testes, `src/test/setup.ts` põe como inativos os 4 municípios com ações suspensas no relatório
 * (o mesmo dado de teste do gerador).
 */
import { useSyncExternalStore } from 'react';

import { fetchAPI } from '../../../api/config';
import logger from '../../../utils/logger';
import type { BaseIca } from './tipos';

export interface MunicipioInativo {
  id: number;
  nome: string;
  uf: string;
}

const URL_MUNICIPIOS_INATIVOS = '/integra/municipios-inativos/';

/** Nome e UF normalizados: sem acento, minúsculas, um espaço entre as palavras. */
export function chaveDoMunicipio(nome: string, uf: string): string {
  const semAcento = nome.normalize('NFD').replace(/\p{Diacritic}/gu, '');
  return `${semAcento.trim().replace(/\s+/g, ' ').toLowerCase()}|${uf.trim().toUpperCase()}`;
}

export interface MarcaDeInativos {
  ehInativo: (nome: string, uf: string) => boolean;
}

function criarMarca(lista: readonly MunicipioInativo[]): MarcaDeInativos {
  const chaves = new Set(lista.map((m) => chaveDoMunicipio(m.nome, m.uf)));
  return { ehInativo: (nome, uf) => chaves.has(chaveDoMunicipio(nome, uf)) };
}

const VAZIA = criarMarca([]);
let marca: MarcaDeInativos = VAZIA;
let lida = false;
let pedido: Promise<void> | null = null;
const ouvintes = new Set<() => void>();

/** Guarda a lista e avisa as telas abertas. A leitura da API usa; os testes também. */
export function definirMunicipiosInativos(lista: readonly MunicipioInativo[]): void {
  marca = criarMarca(lista);
  ouvintes.forEach((avisar) => avisar());
}

/** Volta ao começo (nada lido). Só para testes. */
export function esquecerMunicipiosInativos(): void {
  marca = VAZIA;
  lida = false;
  pedido = null;
  ouvintes.forEach((avisar) => avisar());
}

function carregar(): void {
  if (lida || pedido) return;
  pedido = fetchAPI<MunicipioInativo[]>(URL_MUNICIPIOS_INATIVOS).then(
    (lista) => {
      lida = true;
      pedido = null;
      definirMunicipiosInativos(lista);
    },
    (erro: unknown) => {
      logger.error('Integra: não deu para ler os municípios inativos do cadastro; todos ficam ativos.', erro);
      pedido = null;
    },
  );
}

function assinar(avisar: () => void): () => void {
  ouvintes.add(avisar);
  carregar();
  return () => {
    ouvintes.delete(avisar);
    // Saiu da Integra (nenhuma tela usando): a próxima entrada lê de novo. A marca atual fica até lá, para não piscar.
    if (ouvintes.size === 0) lida = false;
  };
}

/** A marca do cadastro. A primeira tela que usa dispara a leitura; as outras reaproveitam. */
export function useMunicipiosInativos(): MarcaDeInativos {
  return useSyncExternalStore(assinar, () => marca);
}

/** O status da carteira do ICA vem da marca do cadastro: inativo vira `'suspenso'` (fica na carteira, sem peso). */
export function marcarInativos(base: BaseIca, ehInativo: MarcaDeInativos['ehInativo']): BaseIca {
  return {
    ...base,
    municipios: base.municipios.map((m) => {
      const status = ehInativo(m.nome, m.uf) ? 'suspenso' : 'ativo';
      return status === m.status ? m : { ...m, status };
    }),
  };
}
