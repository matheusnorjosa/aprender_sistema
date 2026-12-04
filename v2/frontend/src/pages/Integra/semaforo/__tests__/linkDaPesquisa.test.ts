/**
 * O link da pesquisa do articulador (PR K, Tela 10 e N19): um por articulador do município no ciclo, uma resposta por
 * link e só até o prazo (V2 p. 7). DADOS SIMULADOS.
 */
import { describe, expect, test } from 'vitest';

import { cicloAnterior, gerarDadosSemaforo, periodoDoCiclo } from '../dados';
import { articuladoresDe, estadoDoLink, lerToken, linkDoToken, linksDoMunicipio, NOME_DO_ESTADO, tokenDoLink } from '../linkDaPesquisa';
import { PARAMETROS_PADRAO } from '../parametros';

const DADOS = gerarDadosSemaforo();
const CICLO = DADOS.ciclo_atual;
/** Um município com dois articuladores e nenhuma resposta no ciclo atual. */
const DOIS = DADOS.municipios.find(
  (m) => articuladoresDe(m).length > 1 && !DADOS.respostas.some((r) => r.municipio === m.id && r.ciclo === CICLO),
)!;

describe('link da pesquisa', () => {
  test('o token diz o ciclo, o município e a letra do articulador, e volta ao mesmo link', () => {
    const link = { ciclo: CICLO, municipio: 12, articulador: 'Articulador(a) B' };
    expect(tokenDoLink(link)).toBe('2026.4-12-B');
    expect(lerToken('2026.4-12-B')).toEqual(link);
    expect(lerToken('qualquer coisa')).toBeNull();
    expect(lerToken(null)).toBeNull();
  });

  test('só vale o token de um município e de um articulador que existem', () => {
    const [primeiro] = articuladoresDe(DOIS);
    expect(linkDoToken(DADOS, tokenDoLink({ ciclo: CICLO, municipio: DOIS.id, articulador: primeiro! }))).not.toBeNull();
    expect(linkDoToken(DADOS, `${CICLO}-${DOIS.id}-Z`)).toBeNull();
    expect(linkDoToken(DADOS, `${CICLO}-99999-A`)).toBeNull();
    // Link de um ciclo que ainda não começou não existe (não "venceu" numa data futura).
    expect(linkDoToken(DADOS, `2027.1-${DOIS.id}-A`)).toBeNull();
  });

  test('S10: um link por articulador, sem repetir quem acompanha dois projetos', () => {
    expect(linksDoMunicipio(DADOS, DOIS).map((l) => l.articulador)).toEqual(articuladoresDe(DOIS));
    for (const m of DADOS.municipios) expect(new Set(articuladoresDe(m)).size).toBe(articuladoresDe(m).length);
  });

  test('V2 p. 7: aberto no prazo; respondido depois da resposta daquele articulador; vencido no ciclo passado ou depois do prazo', () => {
    const [a, b] = articuladoresDe(DOIS) as [string, string];
    const link = { ciclo: CICLO, municipio: DOIS.id, articulador: a };
    expect(estadoDoLink(DADOS, link, PARAMETROS_PADRAO)).toBe('aberto');

    const resposta = { ...DADOS.respostas[0]!, id: 9999, municipio: DOIS.id, ciclo: CICLO, articulador: a };
    const comResposta = { ...DADOS, respostas: [...DADOS.respostas, resposta] };
    expect(estadoDoLink(comResposta, link, PARAMETROS_PADRAO)).toBe('respondido');
    // A resposta de um articulador não gasta o link do outro.
    expect(estadoDoLink(comResposta, { ...link, articulador: b }, PARAMETROS_PADRAO)).toBe('aberto');

    expect(estadoDoLink(DADOS, { ...link, ciclo: cicloAnterior(CICLO) }, PARAMETROS_PADRAO)).toBe('vencido');
    const depois = { ...DADOS, data_referencia: '2026-12-16' };
    expect(periodoDoCiclo(CICLO).prazo_pesquisa).toBe('2026-12-15');
    expect(estadoDoLink(depois, link, PARAMETROS_PADRAO)).toBe('vencido');
    // Depois do prazo, o link já usado continua "respondido", e não "vencido".
    expect(estadoDoLink({ ...comResposta, data_referencia: '2026-12-16' }, link, PARAMETROS_PADRAO)).toBe('respondido');
  });

  test('a situação do link tem um nome só, na faixa da demonstração e no diálogo da gestora', () => {
    expect(NOME_DO_ESTADO).toEqual({ aberto: 'aguarda resposta', respondido: 'respondido', vencido: 'expirado' });
  });

  test('as respostas simuladas dizem por qual link entraram', () => {
    for (const r of DADOS.respostas) {
      const m = DADOS.municipios.find((x) => x.id === r.municipio)!;
      expect(articuladoresDe(m)).toContain(r.articulador);
    }
  });
});
