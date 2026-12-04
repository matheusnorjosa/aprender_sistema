/**
 * A história da coordenadora da porta (`HISTORIA_DO_COORDENADOR`): a Tela 7.1 da demonstração mostra os estados do
 * desenho (i4 p09) no ciclo em andamento, e nenhuma cor muda com ela.
 */
import { describe, expect, test } from 'vitest';

import { cartoesEmAndamento, coordenadorDaDemonstracao, estadosDasEtapas, pendencias, previasDoCoordenador, proximasAcoes } from '../cicloDoCoordenador';
import { gerarDadosSemaforo, HISTORIA_DO_COORDENADOR, valoresDoCiclo, type DadosSemaforo } from '../dados';
import { PARAMETROS_PADRAO } from '../parametros';
import { corCronograma } from '../regras';

const DADOS = gerarDadosSemaforo();
const HOJE = DADOS.data_referencia;
const EU = coordenadorDaDemonstracao(DADOS);
const H = HISTORIA_DO_COORDENADOR;
const id = (h: { nome: string; uf: string }): number => DADOS.municipios.find((m) => m.nome === h.nome && m.uf === h.uf)!.id;
const previaDe = (h: { nome: string; uf: string }) => previasDoCoordenador(DADOS, EU, HOJE).find((p) => p.municipio.id === id(h))!.previa;

describe('a história da coordenadora da porta (i4 p09), só na semente da demonstração', () => {
  test('é a coordenadora que a demonstração abre', () => {
    expect(DADOS.coordenadores.find((c) => c.id === EU)?.nome).toBe(H.coordenador);
  });

  test('Z2: a prévia sai do verde com o que falta, vencido e previsto', () => {
    const atrasada = previaDe(H.formacao_atrasada);
    expect(corCronograma(atrasada.percentual, PARAMETROS_PADRAO)).toBe('vermelho');
    expect(atrasada.faltam.map((a) => [a.acao, a.situacao])).toEqual([[31, 'atrasada']]);
    const prevista = previaDe(H.formacao_prevista);
    expect(prevista.faltam.map((a) => [a.acao, a.data_planejada, a.situacao])).toEqual([[31, H.formacao_prevista.data, 'no_prazo']]);
    const visita = previaDe(H.visita_atrasada);
    expect(Math.round(visita.percentual!)).toBe(67);
    expect(visita.faltam.map((a) => [a.acao, a.data_planejada, a.situacao])).toEqual([[19, H.visita_atrasada.data, 'atrasada']]);
    // Os outros continuam em 100%.
    expect(previasDoCoordenador(DADOS, EU, HOJE).filter((p) => p.previa.percentual === 100)).toHaveLength(6);
  });

  test('Z3: as 5 primeiras ações misturam famílias e situações; o formador também tem o que fazer', () => {
    const cinco = proximasAcoes(DADOS, EU).slice(0, 5);
    expect(new Set(cinco.map((a) => a.familia))).toEqual(new Set(['C', 'A', 'B']));
    expect(new Set(cinco.map((a) => a.situacao))).toEqual(new Set(['atrasada', 'atencao']));
    expect(proximasAcoes(DADOS, EU).some((a) => a.situacao === 'no_prazo')).toBe(true);
    expect(proximasAcoes(DADOS, EU, new Set(['A', 'C'])).length).toBeGreaterThan(0);
  });

  test('Z4: um cartão C e um D com a etapa 1 feita e a 2 atual', () => {
    const cartoes = cartoesEmAndamento(DADOS, EU);
    expect(cartoes.map((k) => [k.familia, k.municipio, k.etapas[0].data])).toEqual([
      ['D', id(H.cartao_d), H.cartao_d.data],
      ['C', id(H.cartao_c), H.cartao_c.data],
    ]);
    for (const k of cartoes) expect(estadosDasEtapas(k)).toEqual(['feita', 'atual', 'a_seguir']);
  });

  test('Z5: 1 visita atrasada e 1 evidência faltando', () => {
    expect(pendencias(DADOS, EU, 0)).toMatchObject({ visitas_atrasadas: 1, evidencias: 1 });
  });

  test('nenhuma cor muda: o I3 do ciclo em andamento segue pendente e o do Ciclo 3 segue em 100%', () => {
    for (const h of [H.formacao_atrasada, H.formacao_prevista, H.visita_atrasada, H.cartao_c, H.cartao_d]) {
      expect(valoresDoCiclo(DADOS, id(h), DADOS.ciclo_atual, HOJE).cronograma, h.nome).toBeNull();
      expect(valoresDoCiclo(DADOS, id(h), '2026.3', HOJE).cronograma, h.nome).toBe(100);
    }
  });

  test('outra semente não leva a história', () => {
    const outra: DadosSemaforo = gerarDadosSemaforo(7);
    const eu = outra.coordenadores.find((c) => c.nome === H.coordenador);
    if (eu) expect(cartoesEmAndamento(outra, eu.id)).toEqual([]);
  });
});
