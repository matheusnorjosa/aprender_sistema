/**
 * A história da coordenadora da porta (`HISTORIA_DO_COORDENADOR`): a Tela 7.1 da demonstração mostra os estados do
 * desenho (i4 p09) no ciclo em andamento, e nenhuma cor muda com ela.
 */
import { describe, expect, test } from 'vitest';

import { cartoesEmAndamento, coordenadorDaDemonstracao, estadosDasEtapas, pendencias, previasDoCoordenador, proximasAcoes } from '../cicloDoCoordenador';
import { FAMILIAS_DO_FORMADOR } from '../navegacao';
import { DEMONSTRACAO_DO_COORDENADOR, gerarDadosSemaforo, HISTORIA_DO_COORDENADOR, valoresDoCiclo, type DadosSemaforo } from '../dados';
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
    // A atividade de estudo de Canarana-BA é o "previsto para hoje" da 7.2 (`DEMONSTRACAO_DO_COORDENADOR`): 1 de 2.
    const hoje = previaDe(DEMONSTRACAO_DO_COORDENADOR.previsto_hoje);
    expect(hoje.faltam.map((a) => [a.acao, a.data_planejada])).toEqual([[31, HOJE]]);
    // Os outros continuam em 100%; o município novo (Campo Largo-PR) ainda não tem formação no ciclo.
    expect(previasDoCoordenador(DADOS, EU, HOJE).filter((p) => p.previa.percentual === 100)).toHaveLength(5);
  });

  test('Z2: os cartões que saíram do verde vêm primeiro, do menor percentual ao maior', () => {
    // Os três da história e o "previsto para hoje" da 7.2 (Canarana-BA).
    const quatro = previasDoCoordenador(DADOS, EU, HOJE).slice(0, 4);
    expect(new Set(quatro.map((p) => p.municipio.id))).toEqual(
      new Set([id(H.formacao_atrasada), id(H.formacao_prevista), id(H.visita_atrasada), id(DEMONSTRACAO_DO_COORDENADOR.previsto_hoje)]),
    );
    expect(quatro.map((p) => p.previa.percentual)).toEqual([...quatro.map((p) => p.previa.percentual)].sort((a, b) => a! - b!));
  });

  test('Z3: as 5 primeiras ações misturam famílias e situações; o formador também tem o que fazer', () => {
    const cinco = proximasAcoes(DADOS, EU).slice(0, 5);
    expect(new Set(cinco.map((a) => a.familia))).toEqual(new Set(['C', 'A', 'B']));
    expect(new Set(cinco.map((a) => a.situacao))).toEqual(new Set(['atrasada', 'atencao']));
    expect(proximasAcoes(DADOS, EU).some((a) => a.situacao === 'no_prazo')).toBe(true);
    expect(proximasAcoes(DADOS, EU, new Set(['A', 'C'])).length).toBeGreaterThan(0);
  });

  test('Z3: o que depende de uma etapa não feita não entra (o feedback da formação e as etapas 2 e 3 do cartão)', () => {
    const cianorte = id(H.formacao_atrasada);
    const guarapuava = id(H.visita_atrasada);
    const centenario = id(H.formacao_prevista);
    for (const familias of [undefined, FAMILIAS_DO_FORMADOR]) {
      const lista = proximasAcoes(DADOS, EU, familias);
      expect(lista.filter((a) => a.municipio === cianorte && a.familia === 'B')).toEqual([]);
      expect(lista.filter((a) => a.municipio === centenario && a.familia === 'B')).toEqual([]);
      expect(lista.filter((a) => a.municipio === guarapuava && [20, 21].includes(a.acao))).toEqual([]);
    }
    // A etapa 2 do cartão em andamento entra (a 1 foi feita); a 3, não.
    const mandaguari = proximasAcoes(DADOS, EU).filter((a) => a.municipio === id(H.cartao_c) && [20, 21].includes(a.acao));
    expect(mandaguari.map((a) => a.acao)).toEqual([20]);
  });

  test('Z3 e Z5 contam os mesmos feedbacks', () => {
    expect(proximasAcoes(DADOS, EU).filter((a) => a.familia === 'B')).toHaveLength(pendencias(DADOS, EU, 0).feedbacks);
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
    expect(eu).toBeDefined();
    expect(cartoesEmAndamento(outra, eu!.id)).toEqual([]);
    // A atividade de estudo de Cianorte segue registrada, e a visita de Guarapuava, na data do plano.
    const naOutra = (h: { nome: string; uf: string }): number => outra.municipios.find((m) => m.nome === h.nome && m.uf === h.uf)!.id;
    const acao = (h: { nome: string; uf: string }, n: number) =>
      outra.acoes_plano.find((a) => a.coordenador === eu!.id && a.municipio === naOutra(h) && a.acao === n && a.data_planejada.startsWith('2026'));
    const atividade = acao(H.formacao_atrasada, 31);
    expect(atividade && outra.registros.some((r) => r.acao_plano === atividade.id)).toBe(true);
    expect(acao(H.visita_atrasada, 19)?.data_planejada).not.toBe(H.visita_atrasada.data);
  });
});
