/**
 * PR P2: os parâmetros da Tela 11 moram no estado da demonstração e valem só no ciclo aberto. A cor sugerida dele e as
 * tarefas que nascem seguem os números novos; os ciclos fechados ficam como foram publicados.
 */
import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { PARAMETROS_PADRAO, type Parametros } from '../parametros';
import { somarDiasUteis } from '../regras';
import { ALTERACOES_DE_EXEMPLO, SemaforoDemoProvider, useSemaforoDemo } from '../SemaforoDemoContext';

const wrapper = ({ children }: { children: ReactNode }) => <SemaforoDemoProvider>{children}</SemaforoDemoProvider>;

const com = (mudar: (p: Parametros) => void): Parametros => {
  const p = structuredClone(PARAMETROS_PADRAO);
  mudar(p);
  return p;
};

describe('parâmetros da Tela 11 na demonstração', () => {
  it('começa no padrão, com as duas alterações de exemplo do desenho', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    expect(result.current.parametros).toBe(PARAMETROS_PADRAO);
    expect(result.current.alteracoes).toEqual(ALTERACOES_DE_EXEMPLO);
    expect(result.current.mudouNaSessao).toBe(false);
  });

  it('a faixa nova muda a cor sugerida do ciclo aberto e não mexe nos ciclos fechados', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const antes = result.current.situacoes;
    // Cronograma em vermelho abaixo de 999%: quem tem cronograma no ciclo aberto fica vermelho.
    const alvo = antes.find((s) => {
      const atual = s.ciclos.at(-1)!;
      const cronograma = atual.resultado.avaliacoes.find((a) => a.indicador === 'cronograma');
      return cronograma && cronograma.cor !== 'sem_dado' && cronograma.cor !== 'vermelho' && atual.resultado.cor !== 'vermelho';
    });
    expect(alvo).toBeDefined();
    const p = com((x) => {
      x.faixas.cronograma = { verde: 1000, amarelo: 999 };
    });
    act(() => result.current.salvarParametros(p, [{ oque: 'faixa amarela do cronograma', de: '70%', para: '99,9%' }], 'SPE'));
    const depois = result.current.situacoes.find((s) => s.municipio === alvo!.municipio)!;
    expect(depois.ciclos.at(-1)!.resultado.cor).toBe('vermelho');
    expect(depois.ciclos.slice(0, -1).map((c) => c.resultado)).toEqual(alvo!.ciclos.slice(0, -1).map((c) => c.resultado));
    expect(result.current.mudouNaSessao).toBe(true);
    expect(result.current.alteracoes[0]).toEqual({
      data: result.current.dados.data_referencia,
      quem: 'SPE',
      oque: 'faixa amarela do cronograma',
      de: '70%',
      para: '99,9%',
    });
  });

  it('as tarefas que nascem depois de salvar usam o prazo novo; restaurar volta ao padrão', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const hoje = result.current.dados.data_referencia;
    const p = com((x) => {
      x.prazos_tarefas.plano_acao.valor = 1;
    });
    act(() => result.current.salvarParametros(p, [{ oque: 'prazo do plano de ação', de: '15', para: '1 dias úteis' }], 'SPE'));
    const s = result.current.situacoes.find((x) => x.cor_vigente !== 'vermelho')!;
    const sugerida = s.ciclos.at(-1)!.resultado.cor;
    let ok = false;
    act(() => {
      ok = result.current.decidir(s.municipio, 'vermelho', sugerida === 'vermelho' ? null : 'Teste do prazo novo').ok;
    });
    expect(ok).toBe(true);
    const plano = result.current.dados.tarefas.filter((t) => t.municipio === s.municipio && t.chave === 'plano_acao').at(-1)!;
    expect(plano.criada_em).toBe(hoje);
    expect(plano.prazo_em).toBe(somarDiasUteis(hoje, 1));

    act(() => result.current.restaurar());
    expect(result.current.parametros).toBe(PARAMETROS_PADRAO);
    expect(result.current.alteracoes).toEqual(ALTERACOES_DE_EXEMPLO);
  });

  it('a resposta à pesquisa registrada depois de salvar usa o prazo novo da pesquisa', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const { dados } = result.current;
    // Hoje (07/12) é depois do 1º dia útil do envio (01/12): com 1 dia útil de prazo, a resposta de hoje chega fora dele.
    act(() => result.current.salvarParametros(com((x) => void (x.dias_uteis_pesquisa = 1)), [], 'SPE'));
    const m = dados.municipios.find((x) => !dados.respostas.some((r) => r.municipio === x.id && r.ciclo === dados.ciclo_atual))!;
    act(() => {
      result.current.registrarResposta({
        municipio: m.id,
        projeto: m.projetos[0]!.id,
        funcao_respondente: 'Técnico(a)',
        identificacao: null,
        itens: [3, 3, 3, 3, 3, 3],
        nps: 9,
        comentario: '',
      });
    });
    expect(result.current.dados.respostas.at(-1)).toMatchObject({ municipio: m.id, no_prazo: false });
  });
});
