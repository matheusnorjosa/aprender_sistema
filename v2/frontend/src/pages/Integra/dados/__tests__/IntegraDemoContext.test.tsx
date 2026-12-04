/**
 * Estado da sessão da demonstração: pesos com versão, remanejamento (propor → aprovar → aplicar),
 * alertas calculados e volta ao original. Nada é gravado: recarregar a página volta ao começo.
 */
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { formatFortaleza } from '../../../../utils/datetime';
import { PESOS_REVISADOS, type ResultadoEquipe } from '../../ica/calculo';
import { PESOS_DE_TESTE } from '../../ica/__tests__/pesosDeTeste';
import { IntegraDemoProvider, estadoInicial, reducerIntegraDemo, useIntegraDemo } from '../IntegraDemoContext';
import { gerarDadosSimulados } from '../gerador';
import { definirMunicipiosInativos } from '../municipiosInativos';

const dados = gerarDadosSimulados();
const wrapper = ({ children }: { children: ReactNode }) => <IntegraDemoProvider>{children}</IntegraDemoProvider>;
const AUTOR = 'Você (demonstração)';
/** Município da Lucinéia (101) que ela divide com a Rosimeire (103). */
const PONTA_GROSSA = dados.base.municipios.find((m) => m.nome === 'Ponta Grossa')!.id;

/** Um movimento válido: o primeiro município ativo da coordenadora mais carregada vai para a recém-chegada. */
function movimentoValido() {
  const de = 101;
  const a = dados.base.atendimentos.find(
    (x) => x.coordenador === de && dados.base.municipios.find((m) => m.id === x.municipio)?.status === 'ativo',
  );
  if (!a) throw new Error('sem atendimento');
  return { municipioId: a.municipio, deCoordenadorId: de, paraCoordenadorId: 117 };
}

describe('useIntegraDemo', { timeout: 20000 }, () => {
  it('fora do provider avisa com erro claro', () => {
    expect(() => renderHook(() => useIntegraDemo())).toThrow(/IntegraDemoProvider/);
  });

  it('começa com os dados da fonte, a versão revisada e o resultado calculado', () => {
    const { result } = renderHook(() => useIntegraDemo(), { wrapper });
    expect(result.current.dados).toEqual(dados);
    expect(result.current.versaoVigente.id).toBe('revisada-2026-11');
    expect(result.current.pesos).toEqual(PESOS_REVISADOS);
    expect(result.current.resultado.porEstrato).toEqual({ sobrecarga: 3, atencao: 2, adequada: 6, capacidade: 5 });
    expect(result.current.resultado.semMunicipios).toBe(1);
    expect(result.current.historico.map((h) => h.semestre)).toEqual(['2025.2', '2026.1', '2026.2']);
    // 03/12/2026: sem a v5, os semestres anteriores foram refeitos com a revisada (o Histórico avisa).
    expect(result.current.historico.map((h) => h.versao.id)).toEqual(['revisada-2026-11', 'revisada-2026-11', 'revisada-2026-11']);
    expect(result.current.historico.map((h) => h.refeitoNoPrototipo)).toEqual([true, true, false]);
    // Decisão 69: os 3 em Sobrecarga recebem o alerta a cada recálculo, mesmo já estando lá em 2026.1,
    // e não recebem também o "fora da meta" (sem alerta duplo).
    const sobrecarga = result.current.alertas.filter((a) => a.tipo === 'sobrecarga');
    expect(sobrecarga.map((a) => a.coordenadorId)).toEqual([101, 102, 103]);
    expect(sobrecarga.every((a) => / está em Sobrecarga \(\d+\)$/.test(a.titulo))).toBe(true);
    const foraDaMeta = result.current.alertas.filter((a) => a.tipo === 'fora_da_meta').map((a) => a.coordenadorId);
    expect(foraDaMeta.some((id) => [101, 102, 103].includes(id ?? 0))).toBe(false);
  });

  it('decisão 69: quem entra em Sobrecarga recebe o alerta, e quem continua lá também', () => {
    const { result } = renderHook(() => useIntegraDemo(), { wrapper });
    let id = '';
    act(() => {
      // Ponta Grossa-PR sai da Lucinéia (já em Sobrecarga) e vai para a Heloísa (Atenção no 2026.2 publicado).
      const r = result.current.proporRemanejamento([{ municipioId: PONTA_GROSSA, deCoordenadorId: 101, paraCoordenadorId: 104 }], 'teste');
      if (r.ok) id = r.id;
    });
    act(() => result.current.aprovarRemanejamento(id));
    act(() => {
      result.current.aplicarRemanejamento(id);
    });
    const sobrecarga = result.current.alertas.filter((a) => a.tipo === 'sobrecarga');
    // Lucinéia (101) continua em Sobrecarga e recebe de novo; Heloísa (104) chega lá.
    expect(sobrecarga.map((a) => a.titulo)).toContain('Heloísa Pimentel está em Sobrecarga (134)');
    expect(sobrecarga.map((a) => a.coordenadorId)).toEqual(expect.arrayContaining([101, 104]));
    expect(sobrecarga.every((a) => a.quemReceberia.join(' | ').match(/^SPE \| Gestora pedagógica \(.+\) \| Líder do NFP$/))).toBe(true);
  });

  it('depois de mudar a carteira, quem chega à Sobrecarga recebe o alerta "está em Sobrecarga"', () => {
    const { result } = renderHook(() => useIntegraDemo(), { wrapper });
    const mandaguari = dados.base.municipios.find((m) => m.nome === 'Mandaguari');
    if (!mandaguari) throw new Error('sem Mandaguari');
    // Jucélia (107): Atenção no 2026.2 publicado; com Mandaguari, chega à Sobrecarga.
    let id = '';
    act(() => {
      const r = result.current.proporRemanejamento([{ municipioId: mandaguari.id, deCoordenadorId: 101, paraCoordenadorId: 107 }], 'teste');
      if (r.ok) id = r.id;
    });
    act(() => result.current.aprovarRemanejamento(id));
    act(() => {
      result.current.aplicarRemanejamento(id);
    });
    const sobrecarga = result.current.alertas.filter((a) => a.tipo === 'sobrecarga').map((a) => a.titulo);
    expect(sobrecarga).toContain('Jucélia Montenegro está em Sobrecarga (135)');
  });

  it('depois de trocar os pesos, quem passa de 130 recebe o alerta de Sobrecarga', () => {
    const { result } = renderHook(() => useIntegraDemo(), { wrapper });
    // Peso só no deslocamento: Rogério (110, Adequada no 2026.2 publicado) passa de 130.
    act(() => {
      result.current.trocarPesos({ municipios: 0, frentes: 0, turmas: 0, professores: 0, deslocamento: 100 }, 'teste');
    });
    const rogerio = result.current.resultado.coordenadores.find((r) => r.coordenador.id === 110);
    expect(rogerio?.conta.estrato).toBe('sobrecarga');
    const alertados = result.current.alertas.filter((a) => a.tipo === 'sobrecarga').map((a) => a.coordenadorId);
    expect(alertados).toContain(110);
  });

  it('trocar pesos exige soma 100 e justificativa; a versão nova vira a vigente', () => {
    const { result } = renderHook(() => useIntegraDemo(), { wrapper });
    let r = result.current.trocarPesos({ ...PESOS_REVISADOS, municipios: 30 }, 'teste');
    expect(r.ok).toBe(false);
    r = result.current.trocarPesos(PESOS_DE_TESTE, '   ');
    expect(r).toEqual({ ok: false, erros: ['Escreva a justificativa da mudança.'] });
    act(() => {
      r = result.current.trocarPesos(PESOS_DE_TESTE, 'Testar outros pesos');
    });
    expect(r.ok).toBe(true);
    expect(result.current.versoesPesos).toHaveLength(2);
    expect(result.current.versaoVigente.autor).toBe(AUTOR);
    expect(result.current.versaoVigente.justificativa).toBe('Testar outros pesos');
    expect(result.current.pesos).toEqual(PESOS_DE_TESTE);
  });

  it('remanejamento: propor → aprovar → aplicar muda a carteira e recalcula', () => {
    const { result } = renderHook(() => useIntegraDemo(), { wrapper });
    const antes = result.current.resultado.coordenadores.find((c) => c.coordenador.id === 117);
    expect(antes?.semMunicipios).toBe(true);

    expect(result.current.proporRemanejamento([], 'x').ok).toBe(false);
    expect(result.current.proporRemanejamento([movimentoValido()], '').ok).toBe(false);
    const invalido = { municipioId: 9999, deCoordenadorId: 101, paraCoordenadorId: 117 };
    expect(result.current.proporRemanejamento([invalido], 'x').ok).toBe(false);

    let id = '';
    act(() => {
      const r = result.current.proporRemanejamento([movimentoValido()], 'Dar a primeira carteira à recém-chegada');
      if (r.ok) id = r.id;
    });
    expect(id).not.toBe('');
    const proposto = result.current.remanejamentos.find((r) => r.id === id);
    expect(proposto).toMatchObject({ status: 'proposto', proposto_por: AUTOR, aprovado_em: null });
    // Proposto ainda não muda nada.
    expect(result.current.resultado.coordenadores.find((c) => c.coordenador.id === 117)?.semMunicipios).toBe(true);

    // Aplicar antes de aprovar não faz nada.
    act(() => {
      result.current.aplicarRemanejamento(id);
    });
    expect(result.current.remanejamentos.find((r) => r.id === id)?.status).toBe('proposto');

    act(() => result.current.aprovarRemanejamento(id));
    expect(result.current.remanejamentos.find((r) => r.id === id)).toMatchObject({ status: 'aprovado', aprovado_por: AUTOR });

    act(() => {
      result.current.aplicarRemanejamento(id);
    });
    // Decisão 71: sem data escolhida, passa a valer hoje (dia de Fortaleza).
    const hoje = formatFortaleza(new Date(), 'YYYY-MM-DD');
    expect(result.current.remanejamentos.find((r) => r.id === id)).toMatchObject({
      status: 'aplicado',
      semestre: dados.semestre_atual,
      vigencia_em: hoje,
    });
    expect(result.current.resultado.coordenadores.find((c) => c.coordenador.id === 117)?.semMunicipios).toBe(false);
    // O histórico e os dados originais não mudam.
    expect(result.current.dados).toEqual(dados);
  });

  it('decisão 71: a SPE escolhe a data em que o remanejamento passa a valer; data passada é recusada', () => {
    const { result } = renderHook(() => useIntegraDemo(), { wrapper });
    let id = '';
    act(() => {
      const r = result.current.proporRemanejamento([movimentoValido()], 'teste');
      if (r.ok) id = r.id;
    });
    act(() => result.current.aprovarRemanejamento(id));
    const respostas: ReturnType<typeof result.current.aplicarRemanejamento>[] = [];
    act(() => {
      respostas.push(result.current.aplicarRemanejamento(id, '2020-01-01'));
    });
    expect(respostas[0]).toEqual({ ok: false, erros: ['Escolha a data em que passa a valer: hoje ou depois.'] });
    expect(result.current.remanejamentos.find((r) => r.id === id)).toMatchObject({ status: 'aprovado', vigencia_em: null });

    act(() => {
      respostas.push(result.current.aplicarRemanejamento(id, '2030-02-01'));
    });
    expect(respostas[1]).toEqual({ ok: true });
    // No protótipo, a carteira muda na hora: o remanejamento é do semestre da sessão, e a data só diz quando vale.
    expect(result.current.remanejamentos.find((r) => r.id === id)).toMatchObject({
      status: 'aplicado',
      vigencia_em: '2030-02-01',
      semestre: dados.semestre_atual,
    });
    // No protótipo, a carteira muda na hora (na versão real, muda na data escolhida).
    expect(result.current.resultado.coordenadores.find((c) => c.coordenador.id === 117)?.semMunicipios).toBe(false);
  });

  it('proposta que ficou velha não é aplicada: nada muda e a resposta diz por quê', () => {
    const { result } = renderHook(() => useIntegraDemo(), { wrapper });
    // Duas propostas para o mesmo município (Ponta Grossa-PR, da Lucinéia): cada uma é válida quando é feita.
    const ids: string[] = [];
    for (const destino of [104, 105]) {
      act(() => {
        const r = result.current.proporRemanejamento([{ municipioId: PONTA_GROSSA, deCoordenadorId: 101, paraCoordenadorId: destino }], 'teste');
        if (r.ok) ids.push(r.id);
      });
    }
    const [a, b] = ids as [string, string];
    act(() => result.current.aprovarRemanejamento(a));
    act(() => result.current.aprovarRemanejamento(b));
    act(() => {
      expect(result.current.aplicarRemanejamento(a)).toEqual({ ok: true });
    });
    const baseDepoisDeA = result.current.base;

    const respostas: ReturnType<typeof result.current.aplicarRemanejamento>[] = [];
    act(() => {
      respostas.push(result.current.aplicarRemanejamento(b));
    });
    const [resposta] = respostas;
    expect(resposta?.ok).toBe(false);
    expect(resposta && !resposta.ok ? resposta.erros : []).toEqual([
      'Esta proposta ficou velha: Ponta Grossa-PR já não está com Lucinéia Barreto. Proponha de novo a partir da carteira de agora.',
    ]);
    expect(result.current.base).toBe(baseDepoisDeA);
    expect(result.current.remanejamentos.find((r) => r.id === b)).toMatchObject({ status: 'aprovado', aplicado_em: null });
  });

  it('proposta velha com município inativo: a mensagem leva o ⚠️ escrito (03/12)', () => {
    definirMunicipiosInativos([{ id: 1, nome: 'Ponta Grossa', uf: 'PR' }]);
    const { result } = renderHook(() => useIntegraDemo(), { wrapper });
    const ids: string[] = [];
    for (const destino of [104, 105]) {
      act(() => {
        const r = result.current.proporRemanejamento([{ municipioId: PONTA_GROSSA, deCoordenadorId: 101, paraCoordenadorId: destino }], 'teste');
        if (r.ok) ids.push(r.id);
      });
    }
    const [a, b] = ids as [string, string];
    act(() => result.current.aprovarRemanejamento(a));
    act(() => result.current.aprovarRemanejamento(b));
    act(() => {
      result.current.aplicarRemanejamento(a);
    });
    const respostas: ReturnType<typeof result.current.aplicarRemanejamento>[] = [];
    act(() => {
      respostas.push(result.current.aplicarRemanejamento(b));
    });
    const [resposta] = respostas;
    expect(resposta && !resposta.ok ? resposta.erros : []).toEqual([
      'Esta proposta ficou velha: Ponta Grossa-PR ⚠️ (Município Inativo) já não está com Lucinéia Barreto. Proponha de novo a partir da carteira de agora.',
    ]);
  });

  it('duas propostas no mesmo município em cadeia: a segunda, feita antes da primeira valer, é recusada', () => {
    const { result } = renderHook(() => useIntegraDemo(), { wrapper });
    const beloJardim = dados.base.municipios.find((m) => m.nome === 'Belo Jardim' && m.uf === 'PE')!.id;
    const ica = (id: number) => result.current.resultado.coordenadores.find((c) => c.coordenador.id === id)?.conta.icaExibido;
    // P1: Belo Jardim de 106 para 111. P2 (com a base ainda intacta): Belo Jardim de 111 para 104.
    const ids: string[] = [];
    for (const [de, para] of [[106, 111], [111, 104]] as const) {
      act(() => {
        const r = result.current.proporRemanejamento([{ municipioId: beloJardim, deCoordenadorId: de, paraCoordenadorId: para }], 'teste');
        if (!r.ok) throw new Error(r.erros.join(' '));
        ids.push(r.id);
      });
    }
    const [p1, p2] = ids as [string, string];
    act(() => result.current.aprovarRemanejamento(p1));
    act(() => result.current.aprovarRemanejamento(p2));
    act(() => {
      expect(result.current.aplicarRemanejamento(p1)).toEqual({ ok: true });
    });
    const baseDepoisDeP1 = result.current.base;
    const icaDe104 = ica(104);

    const respostas: ReturnType<typeof result.current.aplicarRemanejamento>[] = [];
    act(() => {
      respostas.push(result.current.aplicarRemanejamento(p2));
    });
    const [resposta] = respostas;
    expect(resposta && !resposta.ok ? resposta.erros : []).toEqual([
      'Esta proposta ficou velha: a carteira de Socorro Bezerra Lins em Belo Jardim-PE mudou depois da proposta. Proponha de novo a partir da carteira de agora.',
    ]);
    // Nada mudou: a P2 não levou o que a P1 acabou de entregar.
    expect(result.current.base).toBe(baseDepoisDeP1);
    expect(ica(104)).toBe(icaDe104);
    expect(result.current.remanejamentos.find((r) => r.id === p2)).toMatchObject({ status: 'aprovado', aplicado_em: null });
  });

  it('restaurar volta tudo ao original', () => {
    const { result } = renderHook(() => useIntegraDemo(), { wrapper });
    act(() => {
      result.current.trocarPesos(PESOS_DE_TESTE, 'teste');
    });
    act(() => result.current.restaurar());
    expect(result.current.versoesPesos).toHaveLength(1);
    expect(result.current.pesos).toEqual(PESOS_REVISADOS);
    expect(result.current.base).toEqual(dados.base);
  });
});

describe('reducerIntegraDemo', () => {
  it('é puro: não altera o estado recebido', () => {
    const inicial = estadoInicial(dados);
    const copia = structuredClone(inicial);
    reducerIntegraDemo(inicial, {
      tipo: 'propor_remanejamento',
      id: 'r1',
      movimentos: [movimentoValido()],
      justificativa: 'x',
      em: '2026-11-24T10:00:00-03:00',
    });
    expect(inicial).toEqual(copia);
  });

  it('propor guarda em cada movimento os atendimentos que ele move, tirados da carteira de agora', () => {
    const inicial = estadoInicial(dados);
    const m = movimentoValido();
    const depois = reducerIntegraDemo(inicial, {
      tipo: 'propor_remanejamento',
      id: 'r1',
      movimentos: [m],
      justificativa: 'x',
      em: '2026-11-24T10:00:00-03:00',
    });
    const esperados = dados.base.atendimentos
      .filter((a) => a.municipio === m.municipioId && a.coordenador === m.deCoordenadorId)
      .map((a) => a.id);
    expect(esperados.length).toBeGreaterThan(0);
    expect(depois.remanejamentos.at(-1)?.movimentos).toEqual([{ ...m, atendimentos: esperados }]);
  });

  it('aplicar proposta com movimento que já não vale devolve o estado como está', () => {
    const aprovada = (id: string, para: number) => ({
      id,
      movimentos: [{ municipioId: PONTA_GROSSA, deCoordenadorId: 101, paraCoordenadorId: para }],
      justificativa: 'x',
      status: 'aprovado' as const,
      proposto_por: AUTOR,
      proposto_em: '2026-11-24T10:00:00-03:00',
      aprovado_por: AUTOR,
      aprovado_em: '2026-11-24T10:00:00-03:00',
      aplicado_em: null,
      semestre: null,
      vigencia_em: null,
    });
    const inicial = estadoInicial(dados);
    const comDuas = { ...inicial, remanejamentos: [...inicial.remanejamentos, aprovada('a', 104), aprovada('b', 105)] };
    const depoisDeA = reducerIntegraDemo(comDuas, { tipo: 'aplicar_remanejamento', id: 'a', em: '2026-11-24T11:00:00-03:00', vigencia_em: '2026-11-24' });
    expect(
      reducerIntegraDemo(depoisDeA, { tipo: 'aplicar_remanejamento', id: 'b', em: '2026-11-24T12:00:00-03:00', vigencia_em: '2026-11-24' }),
    ).toBe(depoisDeA);
  });

  it('a marca do cadastro decide quem está inativo na carteira de agora; o histórico fica como foi', () => {
    act(() => definirMunicipiosInativos([{ id: 9, nome: 'Milagres', uf: 'CE' }]));
    const { result } = renderHook(() => useIntegraDemo(), { wrapper });
    const linha = (nome: string) =>
      result.current.resultado.coordenadores.flatMap((r) => r.carteira).find((l) => l.municipio.nome === nome);
    expect(linha('Milagres')?.ativo).toBe(false);
    // Itagi-BA é inativo só no dado de teste do gerador: fora da marca do cadastro, conta.
    expect(linha('Itagi')?.ativo).toBe(true);
    expect(result.current.base.municipios.find((m) => m.nome === 'Milagres')?.status).toBe('suspenso');
    expect(result.current.mudouNaSessao).toBe(false);
    const anterior = result.current.historico[1]?.resultado.coordenadores.flatMap((r) => r.carteira);
    expect(anterior?.find((l) => l.municipio.nome === 'Milagres')?.ativo).toBe(true);

    act(() => definirMunicipiosInativos([]));
    expect(linha('Milagres')?.ativo).toBe(true);
  });

  it('o semestre atual do histórico segue a mesma marca do cadastro que o ICA de agora', () => {
    act(() => definirMunicipiosInativos([{ id: 9, nome: 'Milagres', uf: 'CE' }]));
    const { result } = renderHook(() => useIntegraDemo(), { wrapper });
    const atual = result.current.historico.at(-1);
    expect(atual?.semestre).toBe(dados.semestre_atual);
    const ica = (r: ResultadoEquipe | undefined, id: number) => r?.coordenadores.find((c) => c.coordenador.id === id)?.conta.icaExato;
    expect(ica(atual?.resultado, 114)).toBe(ica(result.current.resultado, 114));
    const carteira = atual?.resultado.coordenadores.flatMap((r) => r.carteira);
    expect(carteira?.find((l) => l.municipio.nome === 'Itagi')?.ativo).toBe(true);
    expect(carteira?.find((l) => l.municipio.nome === 'Milagres')?.ativo).toBe(false);
    // Os semestres passados ficam como foram calculados.
    const anterior = result.current.historico[1]?.resultado.coordenadores.flatMap((r) => r.carteira);
    expect(anterior?.find((l) => l.municipio.nome === 'Milagres')?.ativo).toBe(true);
  });
});
