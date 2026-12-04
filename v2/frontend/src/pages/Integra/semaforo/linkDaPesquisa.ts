/**
 * O link da pesquisa do articulador (PR K: Tela 10 e N19). V2 p. 7: "link único com token, ou QR Code. O token
 * identifica o município e o ciclo"; uma resposta por token, e o link expira no fim do prazo. Há um link por
 * articulador do município no ciclo (decisão S10).
 *
 * Na demonstração, o token é legível ("2026.4-12-B": ciclo, id do município e letra do articulador) e não é segredo. Na
 * versão real, ele é aleatório e fica no servidor.
 */
import { periodoDoCiclo, type DadosSemaforo, type MunicipioSemaforo } from './dados';
import { RAIZ } from './navegacao';
import type { Parametros } from './parametros';
import type { Ciclo } from './tipos';

export interface LinkDaPesquisa {
  ciclo: Ciclo;
  municipio: number;
  /** "Articulador(a) A", como em `ProjetoMunicipio.articulador`. */
  articulador: string;
}

/** Aberto; já usado (uma resposta por link); vencido (de outro ciclo, ou depois do prazo). */
export type EstadoDoLink = 'aberto' | 'respondido' | 'vencido';

/** O nome da situação do link, o mesmo na faixa da demonstração e no diálogo da gestora. */
// "expirado", a palavra do desenho (V3 p. 11 e V2 p. 7); o tipo continua `vencido` no código.
export const NOME_DO_ESTADO: Record<EstadoDoLink, string> = { aberto: 'aguarda resposta', respondido: 'respondido', vencido: 'expirado' };

const PREFIXO = 'Articulador(a) ';
const TOKEN = /^(\d{4}\.[1-4])-(\d+)-([A-Z])$/;

export const tokenDoLink = ({ ciclo, municipio, articulador }: LinkDaPesquisa): string =>
  `${ciclo}-${municipio}-${articulador.slice(PREFIXO.length)}`;

export function lerToken(token: string | null): LinkDaPesquisa | null {
  const partes = token === null ? null : TOKEN.exec(token);
  if (!partes) return null;
  return { ciclo: partes[1] as Ciclo, municipio: Number(partes[2]), articulador: `${PREFIXO}${partes[3]}` };
}

/** O endereço que o articulador abre (o QR Code leva a ele). */
export const caminhoDoLink = (link: LinkDaPesquisa): string => `${RAIZ}/pesquisa?link=${tokenDoLink(link)}`;

/** Os articuladores do município, sem repetir quem acompanha dois projetos. */
export const articuladoresDe = (m: MunicipioSemaforo): string[] => [...new Set(m.projetos.map((p) => p.articulador))];

/** O link do token, se o município e o articulador existem nos dados e o ciclo já começou ("AAAA.N" compara como texto). */
export function linkDoToken(dados: DadosSemaforo, token: string | null): LinkDaPesquisa | null {
  const link = lerToken(token);
  if (!link || link.ciclo > dados.ciclo_atual) return null;
  const m = dados.municipios.find((x) => x.id === link.municipio);
  return m && articuladoresDe(m).includes(link.articulador) ? link : null;
}

/** Os links do ciclo atual de um município, um por articulador. */
export const linksDoMunicipio = (dados: DadosSemaforo, m: MunicipioSemaforo): LinkDaPesquisa[] =>
  articuladoresDe(m).map((articulador) => ({ ciclo: dados.ciclo_atual, municipio: m.id, articulador }));

/** O link de outro ciclo venceu; o do ciclo atual já usado fica "respondido", também depois do prazo. */
export function estadoDoLink(dados: DadosSemaforo, link: LinkDaPesquisa, p: Parametros): EstadoDoLink {
  if (link.ciclo !== dados.ciclo_atual) return 'vencido';
  const usado = dados.respostas.some((r) => r.municipio === link.municipio && r.ciclo === link.ciclo && r.articulador === link.articulador);
  if (usado) return 'respondido';
  return dados.data_referencia > periodoDoCiclo(link.ciclo, p).prazo_pesquisa ? 'vencido' : 'aberto';
}
