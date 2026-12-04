/**
 * O link da pesquisa (V2 p. 7): o token identifica o ciclo, o município e o articulador; uma resposta por link, e o link
 * expira no fim do prazo do ciclo.
 */
import { describe, expect, test } from 'vitest';

import { gerarDadosSemaforo } from '../dados';
import { articuladoresDe, caminhoDoLink, estadoDoLink, lerToken, linkValido, tokenDoLink } from '../linkDaPesquisa';
import { PARAMETROS_PADRAO } from '../parametros';

const DADOS = gerarDadosSemaforo();
const P = PARAMETROS_PADRAO;

describe('link da pesquisa', () => {
  test('o token vai e volta, e o caminho abre a Tela 10', () => {
    const link = { ciclo: '2026.4', municipio: 5, articulador: 'Articulador(a) B' } as const;
    expect(tokenDoLink(link)).toBe('2026.4-5-B');
    expect(lerToken('2026.4-5-B')).toEqual(link);
    expect(caminhoDoLink(link)).toBe('/integra/semaforo/pesquisa?link=2026.4-5-B');
    for (const ruim of [null, '', '2026.5-5-B', '2026.4-x-B', '2026.4-5-b', '2026.4-5-B-1']) expect(lerToken(ruim)).toBeNull();
  });

  test('o link só vale para um articulador que o município tem', () => {
    const m = DADOS.municipios[0]!;
    const [primeiro] = articuladoresDe(m);
    expect(linkValido(DADOS, `2026.4-${m.id}-${primeiro!.slice(-1)}`)).not.toBeNull();
    expect(linkValido(DADOS, `2026.4-${m.id}-Z`)).toBeNull();
    expect(linkValido(DADOS, '2026.4-999999-A')).toBeNull();
  });

  test('o gerador guarda o articulador de cada resposta: o link dele no ciclo fica "respondido"', () => {
    const r = DADOS.respostas.find((x) => x.ciclo === DADOS.ciclo_atual)!;
    expect(r.articulador).toMatch(/^Articulador\(a\) [A-F]$/);
    expect(estadoDoLink(DADOS, { ciclo: r.ciclo, municipio: r.municipio, articulador: r.articulador! }, P)).toBe('respondido');
  });

  test('o link de outro ciclo, ou depois do prazo, venceu; dentro do prazo e sem resposta, está aberto', () => {
    const respondeu = new Set(DADOS.respostas.filter((r) => r.ciclo === DADOS.ciclo_atual).map((r) => `${r.municipio}|${r.articulador}`));
    const m = DADOS.municipios.find((x) => articuladoresDe(x).some((a) => !respondeu.has(`${x.id}|${a}`)))!;
    const articulador = articuladoresDe(m).find((a) => !respondeu.has(`${m.id}|${a}`))!;
    const link = { ciclo: DADOS.ciclo_atual, municipio: m.id, articulador };
    expect(estadoDoLink(DADOS, link, P)).toBe('aberto');
    expect(estadoDoLink(DADOS, { ...link, ciclo: '2026.3' }, P)).toBe('vencido');
    // O prazo do Ciclo 4 · 2026 é 11/12/2026 (10 dias depois do envio de 01/12).
    expect(estadoDoLink({ ...DADOS, data_referencia: '2026-12-11' }, link, P)).toBe('aberto');
    expect(estadoDoLink({ ...DADOS, data_referencia: '2026-12-12' }, link, P)).toBe('vencido');
  });
});
