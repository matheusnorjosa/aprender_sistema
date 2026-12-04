/**
 * O link da pesquisa do articulador (Tela 10 e N19). V2 p. 7: "link único com token, ou QR Code. O token identifica o
 * município e o ciclo"; uma resposta por token, e o link expira no fim do prazo. Um link por articulador do município
 * no ciclo (decisão S10).
 *
 * Na demonstração, o token é legível ("2026.4-5-A": ciclo, id do município e letra do articulador) e não é segredo.
 * Na versão real, ele é aleatório e fica no servidor.
 */
import { prazoDaPesquisaNoMunicipio, type DadosSemaforo, type MunicipioSemaforo } from './dados';
import { RAIZ } from './navegacao';
import type { Parametros } from './parametros';
import type { Ciclo } from './tipos';

export interface LinkDaPesquisa {
  ciclo: Ciclo;
  municipio: number;
  /** "Articulador(a) A", como em `ProjetoMunicipio.articulador`. */
  articulador: string;
}

/**
 * Aberto; já usado (uma resposta por link); vencido (passou o prazo do município no ciclo); ainda não enviado (a gestora
 * de referência não registrou o envio da pesquisa do município no ciclo, B1b).
 */
export type EstadoDoLink = 'aberto' | 'respondido' | 'vencido' | 'nao_enviado';

const TOKEN = /^(\d{4}\.[1-4])-(\d+)-([A-Z])$/;
const PREFIXO = 'Articulador(a) ';

export function tokenDoLink({ ciclo, municipio, articulador }: LinkDaPesquisa): string {
  return `${ciclo}-${municipio}-${articulador.slice(PREFIXO.length)}`;
}

/** O link do token, ou `null` quando o token não tem a forma de um link. */
export function lerToken(token: string | null): LinkDaPesquisa | null {
  const partes = token ? TOKEN.exec(token) : null;
  if (!partes) return null;
  return { ciclo: partes[1] as Ciclo, municipio: Number(partes[2]), articulador: `${PREFIXO}${partes[3]}` };
}

export const caminhoDoLink = (link: LinkDaPesquisa): string => `${RAIZ}/pesquisa?link=${tokenDoLink(link)}`;

/** Os articuladores do município, sem repetir quem acompanha dois projetos. */
export function articuladoresDe(m: MunicipioSemaforo): string[] {
  return [...new Set(m.projetos.map((p) => p.articulador))];
}

/**
 * O link de outro ciclo venceu (respondido ou não). No ciclo atual: sem o envio registrado, ainda não foi enviado; usado,
 * respondido (B1b: a maioria enviou no início do ciclo, e a lista da gestora mostra "respondeu" mesmo depois do prazo);
 * sem resposta e depois do prazo do município (10 dias depois do envio dele), venceu; senão, vale uma resposta só.
 */
export function estadoDoLink(dados: DadosSemaforo, link: LinkDaPesquisa, p: Parametros): EstadoDoLink {
  if (link.ciclo !== dados.ciclo_atual) return 'vencido';
  const prazo = prazoDaPesquisaNoMunicipio(dados, link.municipio, link.ciclo, p, dados.data_referencia);
  if (prazo === null) return 'nao_enviado';
  const usado = dados.respostas.some(
    (r) => r.municipio === link.municipio && r.ciclo === link.ciclo && r.articulador === link.articulador,
  );
  if (usado) return 'respondido';
  return dados.data_referencia > prazo ? 'vencido' : 'aberto';
}

/** O link do token, se o município e o articulador existem nos dados. */
export function linkValido(dados: DadosSemaforo, token: string | null): LinkDaPesquisa | null {
  const link = lerToken(token);
  const m = link && dados.municipios.find((x) => x.id === link.municipio);
  return link && m && articuladoresDe(m).includes(link.articulador) ? link : null;
}

/** Os links do ciclo atual, município por município, na ordem dos dados. */
export function linksDoCiclo(dados: DadosSemaforo, municipios: readonly MunicipioSemaforo[]): LinkDaPesquisa[] {
  return municipios.flatMap((m) => articuladoresDe(m).map((articulador) => ({ ciclo: dados.ciclo_atual, municipio: m.id, articulador })));
}
