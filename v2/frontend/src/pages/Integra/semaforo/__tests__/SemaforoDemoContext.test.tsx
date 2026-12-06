/**
 * Estado da sessão do Semáforo: respostas, ocorrências, relatórios e reuniões registrados na tela e as
 * decisões do Comitê ficam só na memória. Recarregar a página (um provider novo) volta ao original.
 */
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { estadoInicial, reducerSemaforoDemo, SemaforoDemoProvider, useSemaforoDemo } from '../SemaforoDemoContext';
import { cronogramaDoMunicipio, relatadoAteAReuniao } from '../coordenador';
import { HISTORIAS_SEMAFORO, doSistema, gerarDadosSemaforo, periodoDoCiclo, valoresDoCiclo } from '../dados';
import { articuladoresDe } from '../linkDaPesquisa';
import { situacaoDoRelatorio } from '../pedagogica';
import { estadoDaTarefa, tarefaAberta } from '../regras';
import type { Cor } from '../tipos';

const original = gerarDadosSemaforo();
const REF = original.data_referencia;
const wrapper = ({ children }: { children: ReactNode }) => <SemaforoDemoProvider>{children}</SemaforoDemoProvider>;

function idDe(h: { nome: string; uf: string }): number {
  const m = original.municipios.find((x) => x.nome === h.nome && x.uf === h.uf);
  if (!m) throw new Error('fora da lista');
  return m.id;
}

type Valor = ReturnType<typeof useSemaforoDemo>;

/**
 * Um município verde, sem nada em aberto no ciclo atual e sem resposta à pesquisa no ciclo: o ponto de partida dos
 * testes de registro.
 */
function verdeTranquilo(v: Valor): number {
  const respondeu = new Set(v.dados.respostas.filter((r) => r.ciclo === v.dados.ciclo_atual).map((r) => r.municipio));
  const candidatos = new Set(
    v.dados.municipios
      .filter((m) => m.projetos[0]?.coordenador != null && !respondeu.has(m.id))
      .map((m) => m.id),
  );
  const s = v.situacoes.find(
    (x) =>
      candidatos.has(x.municipio) &&
      x.cor_vigente === 'verde' &&
      x.ciclos.at(-1)?.resultado.cor === 'verde' &&
      x.ciclos.at(-1)?.decisao === null,
  );
  if (!s) throw new Error('sem município verde');
  return s.municipio;
}

const coordenadorDe = (v: Valor, id: number): number => v.dados.municipios.find((m) => m.id === id)!.coordenador!;
const situacao = (v: Valor, id: number) => {
  const s = v.situacoes.find((x) => x.municipio === id);
  if (!s) throw new Error('sem situação');
  return s;
};

type Retorno = { ok: true } | { ok: false; erros: string[] };

/**
 * O Comitê extraordinário (decisão 41 e pergunta 9): a SPE convoca quem espera o Comitê, confirma a cor e publica. Os
 * outros convocados (Ibaretama, que espera o Comitê desde 03/12) ficam com a sugerida, porque o "Publicar Semáforo" só
 * publica com todas.
 */
function decidirNoExtraordinario(result: { current: Valor }, id: number, cor: Cor, justificativa: string | null): Retorno {
  let r: Retorno = { ok: true };
  act(() => {
    r = result.current.convocarExtraordinario();
  });
  if (!r.ok) return r;
  for (const s of result.current.situacoes) {
    if (s.municipio === id || !result.current.convocados?.includes(s.municipio)) continue;
    act(() => {
      result.current.confirmarCor(s.municipio, s.ciclos.at(-1)!.resultado.cor, null);
    });
  }
  act(() => {
    r = result.current.confirmarCor(id, cor, justificativa);
  });
  if (!r.ok) return r;
  act(() => {
    r = result.current.publicarSemaforo();
  });
  return r;
}

/**
 * O Comitê ordinário inteiro: a SPE confere o ciclo em consolidação (a demonstração abre nele), confirma a sugerida de
 * quem falta (ou a cor de `escolhas`) e publica.
 */
function publicarNoOrdinario(result: { current: Valor }, escolhas: Record<number, [Cor, string | null]> = {}): Retorno {
  if (result.current.fase === 'consolidacao') {
    act(() => {
      result.current.conferirComite('SPE');
    });
  }
  for (const s of result.current.situacoes) {
    const escolha = escolhas[s.municipio];
    if (!escolha && s.ciclos.at(-1)?.decisao && s.ciclos.at(-1)?.decisao?.origem !== 'vermelho_automatico') continue;
    act(() => {
      result.current.confirmarCor(s.municipio, escolha?.[0] ?? (s.aguardando_comite ? 'vermelho' : s.ciclos.at(-1)!.resultado.cor), escolha?.[1] ?? null);
    });
  }
  let r: Retorno = { ok: true };
  act(() => {
    r = result.current.publicarSemaforo();
  });
  return r;
}

const RESPOSTA = {
  funcao_respondente: 'Articulador(a) municipal',
  identificacao: null,
  itens: [4, 3, 4, 3, 4, 4],
  nps: 10,
  comentario: 'Manter o ritmo das formações.',
};

describe('useSemaforoDemo', { timeout: 60000 }, () => {
  it('fora do provider avisa com erro claro', () => {
    expect(() => renderHook(() => useSemaforoDemo())).toThrow(/SemaforoDemoProvider/);
  });

  it('começa com os dados gerados e a situação de cada município', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    expect(result.current.dados).toEqual(original);
    expect(result.current.mudouNaSessao).toBe(false);
    expect(result.current.situacoes).toHaveLength(original.municipios.length);
    expect(situacao(result.current, idDe(HISTORIAS_SEMAFORO.vermelho_prazo_hoje)).cor_vigente).toBe('vermelho');
  });

  it('o Comitê ordinário começa pela metade: a sugerida já confirmada, menos no topo da fila; restaurar volta a isso', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const inicial = result.current.confirmacoes;
    // Esperam o Comitê, mudaram de cor, estão em recuperação ou já têm a cor publicada neste ciclo: falta confirmar.
    for (const h of ['vermelho_aguarda_comite', 'vermelho_prazo_hoje', 'em_recuperacao', 'alterada_pelo_comite'] as const) {
      expect(inicial[idDe(HISTORIAS_SEMAFORO[h])], h).toBeUndefined();
    }
    // Os 3 primeiros de cada cor na fila da Tela 1 (`pesoNaFila`, depois o nome) aparecem ao abrir: sem o selo
    // "confirmada", como no desenho.
    // Mucambo, com a devolutiva vencendo hoje, fica entre os 3 primeiros do vermelho.
    // B6: na consolidação, Sobral (amarelo → verde) abre a coluna Verde, seguido de Acopiara e Aquiraz; os amarelos
    // publicados sem alerta no ciclo ficam em recuperação e entram no topo da fila.
    for (const nome of ['Mucambo', 'Candeias', 'Sobral', 'Acopiara', 'Aquiraz', 'Alto Santo', 'Aracati']) {
      expect(inicial[original.municipios.find((m) => m.nome === nome)!.id], nome).toBeUndefined();
    }
    // 69 confirmações e a cor que o extraordinário de 02/12 publicou para Horizonte: "70 de 88" na Tela 1.
    expect(Object.keys(inicial)).toHaveLength(69);
    const id = verdeTranquilo(result.current);
    expect(inicial[id]).toEqual({ cor: 'verde', justificativa: null, sugerida: 'verde' });
    act(() => {
      result.current.confirmarCor(idDe(HISTORIAS_SEMAFORO.vermelho_aguarda_comite), 'vermelho', null);
    });
    act(() => result.current.restaurar());
    expect(result.current.confirmacoes).toEqual(inicial);
  });

  it('ocorrência: uma reclamação muda a cor sugerida e a cor oficial na hora (decisão 38), com as tarefas', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = verdeTranquilo(result.current);
    expect(result.current.registrarOcorrencia({ municipio: 9999, origem: 'fluxo_unico', tipo: 'leve' }).ok).toBe(false);
    expect(
      result.current.registrarOcorrencia({ municipio: id, origem: 'fluxo_unico', tipo: 'leve', data: '2026-12-08' }),
    ).toEqual({ ok: false, erros: ['A data não pode ser depois de hoje (07/12/2026).'] });

    let r: { ok: boolean } = { ok: false };
    act(() => {
      r = result.current.registrarOcorrencia({ municipio: id, origem: 'momento_reservado', tipo: 'reclamacao' });
    });
    expect(r.ok).toBe(true);
    const nova = result.current.dados.ocorrencias.at(-1);
    expect(nova).toMatchObject({
      municipio: id,
      data: REF,
      registrada_em: `${REF}T09:00:00-03:00`,
      respondida_em: null,
      origem: 'momento_reservado',
      tipo: 'reclamacao',
    });
    expect(nova?.id).toBe(Math.max(...original.ocorrencias.map((o) => o.id)) + 1);
    const s = situacao(result.current, id);
    expect(s.ciclos.at(-1)?.resultado).toMatchObject({ cor: 'vermelho', vermelho_imediato: true, decisivos: ['ocorrencias'] });
    expect(s).toMatchObject({ cor_vigente: 'vermelho', aguardando_comite: true });
    expect(s.decisao_vigente).toMatchObject({ origem: 'vermelho_automatico', publicada_em: REF });
    const tarefas = result.current.dados.tarefas.filter((t) => t.municipio === id && t.criada_em === REF);
    expect(tarefas.map((t) => t.chave)).toEqual(['contato_48h', 'reuniao_secretaria', 'plano_acao', 'devolutiva', 'acompanhamento_quinzenal', 'visita_tecnica']);
    expect(result.current.mudouNaSessao).toBe(true);
  });

  it('B5: ocorrência com data passada do ciclo: o vermelho na hora e as tarefas contam do registro (hoje), e não do dia do fato', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = verdeTranquilo(result.current);
    act(() => {
      result.current.registrarOcorrencia({ municipio: id, origem: 'fluxo_unico', tipo: 'reclamacao', data: '2026-11-27', hora: '14:30' });
    });
    expect(result.current.dados.ocorrencias.at(-1)?.registrada_em).toBe('2026-11-27T14:30:00-03:00');
    expect(situacao(result.current, id).decisao_vigente?.publicada_em).toBe(REF);
    // d3 p14: o contato com a Secretaria vence em 48 h corridas, com a hora (a publicação conta às 9h), do registro.
    const contato = result.current.dados.tarefas.find((t) => t.municipio === id && t.chave === 'contato_48h');
    expect(contato).toMatchObject({ criada_em: REF, prazo_em: '2026-12-09T09:00' });
    expect(contato && estadoDaTarefa(contato, REF)).toBe('no_prazo');
  });

  it('decisão 50: a ocorrência guarda quando foi respondida (na hora do registro ou depois)', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = verdeTranquilo(result.current);
    const base = { municipio: id, origem: 'fluxo_unico' as const, tipo: 'leve' as const, data: '2026-12-01', hora: '10:00' };
    expect(result.current.registrarOcorrencia({ ...base, hora: '25:00' })).toEqual({
      ok: false,
      erros: ['Informe a hora do registro (horas e minutos).'],
    });
    expect(result.current.registrarOcorrencia({ ...base, respondida_em: '2026-12-01T09:00' })).toEqual({
      ok: false,
      erros: ['A resposta não pode ser antes do registro da ocorrência.'],
    });
    expect(result.current.registrarOcorrencia({ ...base, respondida_em: '2026-12-08T09:00' })).toEqual({
      ok: false,
      erros: ['A resposta não pode ser depois de hoje (07/12/2026).'],
    });
    act(() => {
      result.current.registrarOcorrencia({ ...base, respondida_em: '2026-12-03T16:00' });
    });
    expect(result.current.dados.ocorrencias.at(-1)?.respondida_em).toBe('2026-12-03T16:00:00-03:00');

    act(() => {
      result.current.registrarOcorrencia({ ...base, data: REF });
    });
    const semResposta = result.current.dados.ocorrencias.at(-1)!;
    expect(semResposta.respondida_em).toBeNull();
    act(() => {
      result.current.responderOcorrencia(semResposta.id, `${REF}T11:30`);
    });
    expect(result.current.dados.ocorrencias.find((o) => o.id === semResposta.id)?.respondida_em).toBe(`${REF}T11:30:00-03:00`);
    expect(result.current.responderOcorrencia(semResposta.id, `${REF}T12:00`)).toEqual({
      ok: false,
      erros: ['Esta ocorrência já tem resposta.'],
    });
  });

  it('resposta à pesquisa: valida itens e nota; entra no ciclo atual, no prazo, com a data de hoje', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = idDe(HISTORIAS_SEMAFORO.sem_resposta_dois_ciclos);
    const ruim = result.current.registrarResposta({ ...RESPOSTA, municipio: id, itens: [4, 3, 5], nps: 11 });
    expect(ruim).toEqual({
      ok: false,
      erros: ['Falta responder, com nota de 1 a 4: item 3, item 4, item 5 e item 6.', 'A nota de recomendação vai de 0 a 10.'],
    });
    expect(situacao(result.current, id).ciclos.at(-1)?.resultado.avaliacoes.at(-1)?.cor).toBe('sem_dado');
    // Revisão do B1 (WCAG 3.3.1): sem a nota escolhida (-1), o erro diz que ela falta, não que está fora da faixa.
    expect(result.current.registrarResposta({ ...RESPOSTA, municipio: id, nps: -1 })).toEqual({
      ok: false,
      erros: ['Falta a nota de recomendação, de 0 a 10.'],
    });
    act(() => {
      result.current.registrarResposta({ ...RESPOSTA, municipio: id });
    });
    expect(result.current.dados.respostas.at(-1)).toMatchObject({
      municipio: id,
      ciclo: '2026.4',
      respondida_em: REF,
      no_prazo: true,
      nps: 10,
    });
    const resposta = situacao(result.current, id).ciclos.at(-1)?.resultado.avaliacoes.find((a) => a.indicador === 'resposta_pesquisa');
    expect(resposta?.cor).toBe('verde');
  });

  it('V2 p. 7 e V3 p. 11: a função de quem responde é obrigatória', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = verdeTranquilo(result.current);
    expect(result.current.registrarResposta({ ...RESPOSTA, municipio: id, funcao_respondente: '' })).toEqual({
      ok: false,
      erros: ['Escolha a sua função.'],
    });
  });

  it('V2 p. 7: uma resposta por link; o mesmo articulador não responde de novo, e outro do município responde', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    // Um município com dois articuladores, sem resposta no ciclo.
    const { dados } = result.current;
    const m = dados.municipios.find(
      (x) => articuladoresDe(x).length > 1 && !dados.respostas.some((r) => r.municipio === x.id && r.ciclo === dados.ciclo_atual),
    )!;
    const [a, b] = articuladoresDe(m);
    const resposta = { ...RESPOSTA, municipio: m.id, articulador: a };
    act(() => {
      expect(result.current.registrarResposta(resposta)).toEqual({ ok: true });
    });
    expect(result.current.dados.respostas.at(-1)?.articulador).toBe(a);
    expect(result.current.registrarResposta(resposta)).toEqual({ ok: false, erros: ['Este link já foi usado: cada link aceita uma resposta.'] });
    act(() => {
      expect(result.current.registrarResposta({ ...resposta, articulador: b })).toEqual({ ok: true });
    });
    // O link de um articulador que o município não tem não existe: o contexto recusa, e não só a tela.
    expect(result.current.registrarResposta({ ...resposta, articulador: 'Articulador(a) Z' })).toEqual({ ok: false, erros: ['Link não encontrado.'] });
  });

  it('V2 p. 7: depois do prazo do ciclo, o link venceu e não aceita resposta', () => {
    const depoisDoPrazo = ({ children }: { children: ReactNode }) => (
      <SemaforoDemoProvider dados={{ ...original, data_referencia: '2026-12-12' }}>{children}</SemaforoDemoProvider>
    );
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper: depoisDoPrazo });
    // B1b: o prazo é o do município, 10 dias depois do envio dele. Jequié enviou em 01/12 e não respondeu.
    const id = original.municipios.find((m) => m.nome === HISTORIAS_SEMAFORO.sem_resposta_dois_ciclos.nome)!.id;
    expect(result.current.registrarResposta({ ...RESPOSTA, municipio: id, articulador: 'Articulador(a) A' })).toEqual({
      ok: false,
      erros: ['Este link venceu em 11/12/2026: a pesquisa não aceita mais respostas.'],
    });
  });

  it('B1 (S10): a pesquisa é do município; a segunda resposta no ciclo entra, e a média e o NPS juntam as duas', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = verdeTranquilo(result.current);
    let r: unknown;
    act(() => {
      r = result.current.registrarResposta({ ...RESPOSTA, municipio: id, itens: [4, 4, 4, 4, 4, 4], nps: 10 });
    });
    expect(r).toEqual({ ok: true });
    act(() => {
      r = result.current.registrarResposta({ ...RESPOSTA, municipio: id, itens: [3, 3, 3, 3, 3, 3], nps: 8 });
    });
    expect(r).toEqual({ ok: true });
    expect(result.current.dados.respostas.filter((x) => x.municipio === id && x.ciclo === '2026.4')).toHaveLength(2);
    const avaliacoes = situacao(result.current, id).ciclos.at(-1)!.resultado.avaliacoes;
    expect(avaliacoes.slice(0, 2).map((a) => [a.texto, a.cor])).toEqual([
      ['3,50', 'verde'],
      ['9,00', 'verde'],
    ]);
  });

  it('decisão 38: uma resposta com nota de recomendação em vermelho muda a cor oficial na hora', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = verdeTranquilo(result.current);
    act(() => {
      result.current.registrarResposta({ ...RESPOSTA, municipio: id, nps: 2 });
    });
    expect(situacao(result.current, id)).toMatchObject({ cor_vigente: 'vermelho', aguardando_comite: true });
  });

  it('B1: relatório mensal do coordenador no município; o do mesmo coordenador e mês substitui o anterior', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = verdeTranquilo(result.current);
    const coordenador = coordenadorDe(result.current, id);
    const base = {
      municipio: id,
      coordenador,
      mes: '2026-12',
      formacoes_previstas: 4,
      formacoes_realizadas: 1,
      visitas_previstas: 2,
      visitas_realizadas: 0,
      // Decisão 81: os números são outros que os do sistema; a justificativa vai junto.
      justificativa: 'Duas formações foram adiadas pela Secretaria.',
    };
    expect(result.current.registrarRelatorio({ ...base, coordenador: 999999 })).toEqual({ ok: false, erros: ['Escolha um coordenador do município.'] });
    // WCAG 3.3.1: o erro diz qual campo está errado, com o nome que a tela mostra.
    expect(result.current.registrarRelatorio({ ...base, visitas_realizadas: -1 })).toEqual({
      ok: false,
      erros: ['Visitas realizadas: escreva um número inteiro a partir de 0.'],
    });
    expect(result.current.registrarRelatorio({ ...base, formacoes_previstas: Number.NaN, visitas_previstas: 1.5 })).toEqual({
      ok: false,
      erros: [
        'Formações previstas: escreva um número inteiro a partir de 0.',
        'Visitas previstas: escreva um número inteiro a partir de 0.',
      ],
    });
    act(() => {
      result.current.registrarRelatorio(base);
    });
    act(() => {
      result.current.registrarRelatorio({ ...base, formacoes_realizadas: 4, visitas_realizadas: 2 });
    });
    const dezembro = result.current.dados.relatorios.filter((r) => r.municipio === id && r.mes === '2026-12');
    expect(dezembro).toEqual([expect.objectContaining({ coordenador, formacoes_realizadas: 4, visitas_realizadas: 2 })]);
    expect(dezembro[0]).not.toHaveProperty('projeto');
    // Decisão 57: corrigir não apaga. A versão anterior fica guardada, fora das contas, com o dia da correção.
    expect(result.current.dados.relatorios_corrigidos).toEqual([
      expect.objectContaining({ municipio: id, coordenador, mes: '2026-12', formacoes_realizadas: base.formacoes_realizadas, corrigido_em: REF }),
    ]);
  });

  it('decisões 81 e 82 (provisório, até a Tela 7.3): o relatório confere o que veio do sistema; mudar um número exige a justificativa', () => {
    // O gerador não traz mais os números do mês (motor1): o teste os põe na mão.
    const primeiro = renderHook(() => useSemaforoDemo(), { wrapper }).result.current;
    const id = verdeTranquilo(primeiro);
    const coordenador = coordenadorDe(primeiro, id);
    const sistema = { municipio: id, coordenador, mes: '2026-12', formacoes_previstas: 4, formacoes_realizadas: 4, visitas_previstas: 1, visitas_realizadas: 1 };
    const comSistema = ({ children }: { children: ReactNode }) => (
      <SemaforoDemoProvider dados={{ ...original, do_sistema: [sistema] }}>{children}</SemaforoDemoProvider>
    );
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper: comSistema });
    expect(doSistema(result.current.dados, id, coordenador, '2026-12')).toEqual(sistema);
    let r: unknown;
    act(() => {
      r = result.current.registrarRelatorio(sistema);
    });
    expect(r).toEqual({ ok: true });
    const mudado = { ...sistema, formacoes_realizadas: sistema.formacoes_realizadas - 1 };
    const erro = 'Você mudou um número que veio do sistema: escreva a justificativa.';
    expect(result.current.registrarRelatorio(mudado)).toEqual({ ok: false, erros: [erro] });
    expect(result.current.registrarRelatorio({ ...mudado, justificativa: '   ' })).toEqual({ ok: false, erros: [erro] });
    act(() => {
      r = result.current.registrarRelatorio({ ...mudado, justificativa: '  A Secretaria adiou uma formação.  ' });
    });
    expect(r).toEqual({ ok: true });
    expect(result.current.dados.relatorios.find((x) => x.municipio === id && x.coordenador === coordenador && x.mes === '2026-12')).toMatchObject({
      formacoes_realizadas: sistema.formacoes_realizadas - 1,
      justificativa: 'A Secretaria adiou uma formação.',
    });
  });

  it('V3 p. 8 e V2 p. 7: realizadas abaixo do previsto pedem a justificativa, mesmo sem número do sistema', () => {
    const semSistema = ({ children }: { children: ReactNode }) => (
      <SemaforoDemoProvider dados={{ ...original, do_sistema: [] }}>{children}</SemaforoDemoProvider>
    );
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper: semSistema });
    const id = verdeTranquilo(result.current);
    const relatorio = {
      municipio: id,
      coordenador: coordenadorDe(result.current, id),
      mes: '2026-12',
      formacoes_previstas: 4,
      formacoes_realizadas: 3,
      visitas_previstas: 2,
      visitas_realizadas: 2,
    };
    const erro = 'Realizadas abaixo do previsto: escreva a justificativa.';
    expect(result.current.registrarRelatorio(relatorio)).toEqual({ ok: false, erros: [erro] });
    expect(result.current.registrarRelatorio({ ...relatorio, formacoes_realizadas: 4, visitas_realizadas: 1 })).toEqual({ ok: false, erros: [erro] });
    let r: unknown;
    act(() => {
      r = result.current.registrarRelatorio({ ...relatorio, justificativa: 'Uma formação foi adiada pela Secretaria.' });
    });
    expect(r).toEqual({ ok: true });
  });

  it('V2 p. 7 ("realizadas ≤ previstas, salvo justificativa"): realizadas acima do previsto também pedem a justificativa', () => {
    const semSistema = ({ children }: { children: ReactNode }) => (
      <SemaforoDemoProvider dados={{ ...original, do_sistema: [] }}>{children}</SemaforoDemoProvider>
    );
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper: semSistema });
    const id = verdeTranquilo(result.current);
    const relatorio = {
      municipio: id,
      coordenador: coordenadorDe(result.current, id),
      mes: '2026-12',
      formacoes_previstas: 5,
      formacoes_realizadas: 8,
      visitas_previstas: 2,
      visitas_realizadas: 2,
    };
    const erro = 'Realizadas acima do previsto: escreva a justificativa.';
    expect(result.current.registrarRelatorio(relatorio)).toEqual({ ok: false, erros: [erro] });
    expect(result.current.registrarRelatorio({ ...relatorio, formacoes_realizadas: 5, visitas_realizadas: 3 })).toEqual({ ok: false, erros: [erro] });
    let r: unknown;
    act(() => {
      r = result.current.registrarRelatorio({ ...relatorio, justificativa: 'Reposição da formação adiada em novembro.' });
    });
    expect(r).toEqual({ ok: true });
  });

  it('B1: município sem coordenador não tem relatório mensal', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const m = original.municipios.find((x) => x.coordenador === null)!;
    const relatorio = { municipio: m.id, coordenador: original.coordenadores[0]!.id, mes: '2026-12', formacoes_previstas: 4, formacoes_realizadas: 4, visitas_previstas: 1, visitas_realizadas: 1 };
    expect(result.current.registrarRelatorio(relatorio)).toEqual({ ok: false, erros: ['Este município ainda não tem coordenador.'] });
  });

  it('reunião de escuta já feita: registra com a ata de hoje, com data até hoje', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = verdeTranquilo(result.current);
    const reuniao = { municipio: id, data: REF, periodicidade: 'semestral' as const, cronograma_confirmado: true, encaminhamentos: 'Agenda de 2027 combinada.' };
    expect(result.current.registrarReuniao({ ...reuniao, data: '2027-01-10' }).ok).toBe(false);
    act(() => {
      result.current.registrarReuniao(reuniao);
    });
    expect(result.current.dados.reunioes.at(-1)).toMatchObject({ ...reuniao, ata_em: REF });
  });

  it('decisão 48: a reunião é marcada antes (pode ser depois de hoje) e a ata registrada depois dela', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = verdeTranquilo(result.current);
    act(() => {
      result.current.agendarReuniao({ municipio: id, data: '2026-12-15' });
    });
    const agendada = result.current.dados.reunioes.at(-1)!;
    // Rodada 5: a periodicidade vem da cor em vigor (verde: semestral), como nos dados simulados.
    expect(agendada).toMatchObject({ municipio: id, data: '2026-12-15', periodicidade: 'semestral', ata_em: null, encaminhamentos: '' });
    const ata = { cronograma_confirmado: true, encaminhamentos: 'Cronograma confirmado.' };
    expect(result.current.registrarAta(agendada.id, ata)).toEqual({
      ok: false,
      erros: ['A ata só pode ser registrada no dia da reunião ou depois (15/12/2026).'],
    });
    expect(result.current.registrarAta(agendada.id, { ...ata, encaminhamentos: '  ' })).toEqual({
      ok: false,
      erros: ['A ata só pode ser registrada no dia da reunião ou depois (15/12/2026).', 'Escreva o que ficou combinado.'],
    });

    // A reunião de Horizonte de 04/12 está com a ata por registrar.
    const horizonte = idDe(HISTORIAS_SEMAFORO.vermelho_prazo_hoje);
    const aRegistrar = result.current.dados.reunioes.find((r) => r.municipio === horizonte && r.ata_em === null)!;
    act(() => {
      result.current.registrarAta(aRegistrar.id, ata);
    });
    expect(result.current.dados.reunioes.find((r) => r.id === aRegistrar.id)).toMatchObject({ ...ata, ata_em: REF });
    expect(result.current.registrarAta(aRegistrar.id, ata)).toEqual({ ok: false, erros: ['A ata desta reunião já foi registrada.'] });
  });

  it('rodada 5: a reunião marcada tira a periodicidade da cor em vigor, e fica uma reunião por vez (30 dias)', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    // Horizonte-CE está vermelho e tem a reunião de 04/12: a próxima, a 30 dias ou mais, é trimestral.
    const horizonte = idDe(HISTORIAS_SEMAFORO.vermelho_prazo_hoje);
    expect(result.current.agendarReuniao({ municipio: horizonte, data: '2026-12-15' })).toEqual({
      ok: false,
      erros: ['Já há uma reunião de escuta em 04/12/2026, a menos de 30 dias desta data. A reunião é uma por vez: escolha uma data a 30 dias ou mais dela.'],
    });
    act(() => {
      result.current.agendarReuniao({ municipio: horizonte, data: '2027-01-11' });
    });
    expect(result.current.dados.reunioes.at(-1)).toMatchObject({ municipio: horizonte, data: '2027-01-11', periodicidade: 'trimestral' });
    // Jequié-BA já tem a reunião de 10/12 marcada: outra em 11/12 é recusada.
    const jequie = original.municipios.find((m) => m.nome === 'Jequié')!.id;
    expect(result.current.agendarReuniao({ municipio: jequie, data: '2026-12-11' }).ok).toBe(false);
  });

  it('d3 p14, regras 3 e 5: o vermelho na hora não repete a visita aberta de Sobral; desfeito, as abertas continuam e a série quinzenal acaba', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const sobral = idDe(HISTORIAS_SEMAFORO.em_recuperacao);
    const visita = result.current.dados.tarefas.find((t) => t.municipio === sobral && t.cor === 'vermelho' && tarefaAberta(t))!;
    expect(visita).toMatchObject({ chave: 'visita_tecnica', prazo_em: '2027-01-14' });
    act(() => {
      result.current.registrarOcorrencia({ municipio: sobral, origem: 'fluxo_unico', tipo: 'reclamacao' });
    });
    // A visita de antes continua aberta, e não nasce outra.
    const novas = () => result.current.dados.tarefas.filter((t) => t.municipio === sobral && t.cor === 'vermelho' && t.criada_em === REF);
    expect(novas().map((t) => t.chave)).toEqual(['contato_48h', 'reuniao_secretaria', 'plano_acao', 'devolutiva', 'acompanhamento_quinzenal']);
    expect(result.current.dados.tarefas.find((t) => t.id === visita.id)).toEqual(visita);
    expect(decidirNoExtraordinario(result, sobral, 'amarelo', 'A reclamação já foi resolvida.').ok).toBe(true);
    expect(novas().map((t) => t.encerramento?.motivo ?? 'aberta')).toEqual(['aberta', 'aberta', 'aberta', 'aberta', 'serie_encerrada']);
    expect(result.current.dados.tarefas.find((t) => t.id === visita.id)).toEqual(visita);
  });

  it('data antes do ciclo atual é recusada: o ciclo já publicado não muda (seção 9: histórico preservado)', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = idDe(HISTORIAS_SEMAFORO.em_recuperacao);
    const antes = situacao(result.current, id).ciclos;
    const erro = 'A data precisa ser do ciclo atual: de 20/10/2026 até hoje (07/12/2026).';

    // 03/09/2026 fica no ciclo 2026.3, já publicado pelo Comitê.
    expect(
      result.current.registrarOcorrencia({ municipio: id, origem: 'fluxo_unico', tipo: 'leve', data: '2026-09-03' }),
    ).toEqual({ ok: false, erros: [erro] });
    const reuniao = { municipio: id, periodicidade: 'trimestral' as const, cronograma_confirmado: true, encaminhamentos: 'Datas revistas.' };
    expect(result.current.registrarReuniao({ ...reuniao, data: '2026-10-19' })).toEqual({ ok: false, erros: [erro] });
    const relatorio = {
      municipio: id,
      coordenador: coordenadorDe(result.current, id),
      formacoes_previstas: 4,
      formacoes_realizadas: 0,
      visitas_previstas: 2,
      visitas_realizadas: 0,
    };
    expect(result.current.registrarRelatorio({ ...relatorio, mes: '2026-09' })).toEqual({
      ok: false,
      // Os meses aceitos, não as datas do ciclo: outubro tem dias no ciclo, mas o dia 15 dele cai no Ciclo 3.
      erros: ['Escolha um mês do ciclo atual (novembro de 2026 ou dezembro de 2026).'],
    });
    expect(situacao(result.current, id).ciclos).toEqual(antes);
    expect(result.current.mudouNaSessao).toBe(false);

    // O primeiro dia do ciclo atual vale.
    let r: { ok: boolean } = { ok: false };
    act(() => {
      r = result.current.registrarReuniao({ ...reuniao, data: '2026-10-20' });
    });
    expect(r.ok).toBe(true);
  });

  it('Comitê: alterar a cor exige justificativa; publicar o vermelho confirmado não repete as tarefas dele', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = verdeTranquilo(result.current);
    act(() => {
      result.current.registrarOcorrencia({ municipio: id, origem: 'fluxo_unico', tipo: 'reclamacao' });
    });
    act(() => {
      result.current.convocarExtraordinario();
    });
    expect(result.current.confirmarCor(id, 'amarelo', '  ')).toEqual({
      ok: false,
      erros: ['A cor é diferente da sugerida (Vermelho). Escreva a justificativa do Comitê.'],
    });
    // A reclamação já mudou a cor oficial na hora (decisão 38): as tarefas nasceram com ela.
    const doVermelho = () =>
      result.current.dados.tarefas.filter((t) => t.municipio === id && t.criada_em === REF && t.cor === 'vermelho');
    expect(doVermelho()).toHaveLength(6);
    expect(decidirNoExtraordinario(result, id, 'vermelho', null).ok).toBe(true);
    const s = situacao(result.current, id);
    expect(s).toMatchObject({ cor_vigente: 'vermelho', aguardando_comite: false });
    expect(s.ciclos.at(-1)?.decisao).toEqual({
      municipio: id,
      ciclo: '2026.4',
      cor_sugerida: 'vermelho',
      cor_publicada: 'vermelho',
      justificativa: null,
      publicada_em: REF,
      origem: 'comite_extraordinario',
    });
    // O Comitê confirmou: as tarefas seguem, sem repetir.
    expect(doVermelho().map((t) => t.chave)).toEqual(['contato_48h', 'reuniao_secretaria', 'plano_acao', 'devolutiva', 'acompanhamento_quinzenal', 'visita_tecnica']);
  });

  it('d3 p14, regra 3: o Comitê extraordinário desfaz o vermelho na hora; as tarefas abertas continuam', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = verdeTranquilo(result.current);
    act(() => {
      result.current.registrarOcorrencia({ municipio: id, origem: 'fluxo_unico', tipo: 'reclamacao', data: '2026-11-27' });
    });
    expect(decidirNoExtraordinario(result, id, 'verde', 'A reclamação era de outro município.').ok).toBe(true);
    const s = situacao(result.current, id);
    expect(s.cor_vigente).toBe('verde');
    expect(s.decisao_vigente).toMatchObject({ origem: 'comite_extraordinario', publicada_em: REF });
    const doVermelho = result.current.dados.tarefas.filter((t) => t.municipio === id && t.cor === 'vermelho');
    expect(doVermelho).toHaveLength(6);
    // A decisão 42 caiu: só a série do acompanhamento quinzenal acaba ao sair do vermelho (pergunta 13).
    expect(doVermelho.filter((t) => t.encerramento !== null).map((t) => [t.chave, t.encerramento?.motivo])).toEqual([['acompanhamento_quinzenal', 'serie_encerrada']]);
    // B4 (d3 p13): com a sugerida ainda vermelha, a próxima reclamação refaz o vermelho provisório que o Comitê desfez.
    act(() => {
      result.current.registrarOcorrencia({ municipio: id, origem: 'fluxo_unico', tipo: 'reclamacao' });
    });
    expect(situacao(result.current, id)).toMatchObject({ cor_vigente: 'vermelho', aguardando_comite: true });
  });

  it('B5: dado com data passada: o vermelho na hora conta do registro (hoje), e o histórico fica em ordem', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = verdeTranquilo(result.current);
    // A cor em vigor é o verde que o Comitê ordinário publicou em 06/11.
    expect(situacao(result.current, id).decisao_vigente).toMatchObject({ origem: 'comite_ordinario', publicada_em: '2026-11-06' });
    act(() => {
      result.current.registrarOcorrencia({ municipio: id, origem: 'fluxo_unico', tipo: 'reclamacao', data: '2026-11-03' });
    });
    const doMunicipio = result.current.dados.decisoes.filter((d) => d.municipio === id);
    expect(doMunicipio.at(-1)).toMatchObject({ origem: 'vermelho_automatico', publicada_em: REF });
    const datas = doMunicipio.map((d) => d.publicada_em);
    expect(datas).toEqual([...datas].sort());
    const doVermelho = result.current.dados.tarefas.filter((t) => t.municipio === id && t.cor === 'vermelho');
    expect(doVermelho.map((t) => t.criada_em)).toEqual(Array(6).fill(REF));
    // A ocorrência continua com a data em que aconteceu.
    expect(result.current.dados.ocorrencias.at(-1)).toMatchObject({ municipio: id, data: '2026-11-03' });
  });

  it('decisão 41 e pergunta 9: a SPE convoca o extraordinário só com quem espera o Comitê, e ele publica só esses', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    // Sem vermelho imediato esperando o Comitê, não há o que convocar.
    const ibaretama = idDe(HISTORIAS_SEMAFORO.vermelho_aguarda_comite);
    const semImediato = renderHook(() => useSemaforoDemo(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <SemaforoDemoProvider
          dados={{ ...original, decisoes: original.decisoes.filter((d) => !(d.municipio === ibaretama && d.origem === 'vermelho_automatico')) }}
        >
          {children}
        </SemaforoDemoProvider>
      ),
    }).result;
    expect(semImediato.current.convocarExtraordinario()).toEqual({
      ok: false,
      erros: ['Nenhum município espera o Comitê: não há vermelho imediato a decidir.'],
    });
    const id = verdeTranquilo(result.current);
    const outro = result.current.situacoes.find((s) => s.municipio !== id && !s.aguardando_comite)!.municipio;
    act(() => {
      result.current.registrarOcorrencia({ municipio: id, origem: 'fluxo_unico', tipo: 'reclamacao' });
    });
    act(() => {
      result.current.convocarExtraordinario();
    });
    act(() => {
      result.current.convocarExtraordinario();
    });
    expect(result.current.dados.comites.filter((c) => c.tipo === 'extraordinario' && c.data === REF)).toHaveLength(1);
    // Os dois que esperam o Comitê: Ibaretama (03/12) e o vermelho de agora.
    const porId = (a: number, b: number): number => a - b;
    expect([...(result.current.convocados ?? [])].sort(porId)).toEqual([ibaretama, id].sort(porId));
    // Quem não foi convocado não entra neste Comitê; a fase do ciclo não muda.
    expect(result.current.confirmarCor(outro, 'verde', null)).toEqual({
      ok: false,
      erros: ['Este município não foi convocado para o Comitê extraordinário.'],
    });
    expect(result.current.publicarSemaforo()).toEqual({ ok: false, erros: ['Falta confirmar 2 cores.'] });
    act(() => {
      result.current.confirmarCor(id, 'vermelho', null);
    });
    act(() => {
      result.current.confirmarCor(ibaretama, 'vermelho', null);
    });
    const antes = result.current.dados.decisoes.length;
    act(() => {
      result.current.publicarSemaforo();
    });
    const publicadas = result.current.dados.decisoes.slice(antes);
    expect(publicadas.map((d) => d.municipio).sort(porId)).toEqual([ibaretama, id].sort(porId));
    expect(publicadas.every((d) => d.origem === 'comite_extraordinario')).toBe(true);
    expect(result.current.convocados).toBeNull();
    expect(result.current.fase).toBe('consolidacao');
  });

  it('PR D: em consolidação, a SPE confere e abre o Comitê; confirmar é separado de publicar, e publicar é em lote', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = verdeTranquilo(result.current);
    // d3 p16: em 07/12 o ciclo ainda estaria aberto; a demonstração abre com ele no dia 75 (02/01/2027), em consolidação.
    expect(result.current.fase).toBe('consolidacao');
    expect(result.current.conferencia).toBeNull();
    // Antes de a SPE conferir, o Comitê não confirma nem publica.
    expect(result.current.confirmarCor(id, 'verde', null)).toEqual({
      ok: false,
      erros: ['O Comitê ainda não foi aberto: a SPE confere e abre o Comitê.'],
    });
    expect(result.current.publicarSemaforo()).toEqual({ ok: false, erros: ['O Comitê ainda não foi aberto.'] });
    act(() => {
      result.current.conferirComite('SPE');
    });
    expect(result.current.fase).toBe('comite');
    expect(result.current.conferencia).toEqual({ quem: 'SPE', em: `${REF}T09:00` });
    expect(result.current.conferirComite('SPE').ok).toBe(false);

    // Confirmar não publica: a cor em vigor e as tarefas ficam como estavam.
    const tarefas = result.current.dados.tarefas;
    act(() => {
      result.current.confirmarCor(id, 'amarelo', 'Pedido da Secretaria em reunião.');
    });
    expect(result.current.confirmacoes[id]).toEqual({ cor: 'amarelo', justificativa: 'Pedido da Secretaria em reunião.', sugerida: 'verde' });
    expect(situacao(result.current, id).cor_vigente).toBe('verde');
    expect(result.current.dados.tarefas).toBe(tarefas);
    expect(result.current.publicarSemaforo().ok).toBe(false);

    // Um dado novo tira a confirmação do município: o Comitê confirma de novo, sobre a sugerida de agora.
    act(() => {
      result.current.registrarOcorrencia({ municipio: id, origem: 'fluxo_unico', tipo: 'leve' });
    });
    expect(result.current.confirmacoes[id]).toBeUndefined();

    // Todas confirmadas: publica de uma vez; as tarefas nascem na publicação; depois, nada mais se edita.
    const antes = result.current.dados.decisoes.length;
    expect(publicarNoOrdinario(result, { [id]: ['amarelo', null] })).toEqual({ ok: true });
    expect(result.current.fase).toBe('publicado');
    expect(result.current.confirmacoes).toEqual({});
    const novas = result.current.dados.decisoes.slice(antes);
    expect(novas.every((d) => d.origem === 'comite_ordinario' && d.publicada_em === REF)).toBe(true);
    expect(situacao(result.current, id).cor_vigente).toBe('amarelo');
    expect(result.current.dados.tarefas.filter((t) => t.municipio === id && t.criada_em === REF).map((t) => t.cor)).toContain('amarelo');
    expect(result.current.confirmarCor(id, 'verde', 'Mudou de ideia.').ok).toBe(false);
    expect(result.current.publicarSemaforo()).toEqual({ ok: false, erros: ['O Semáforo deste ciclo já foi publicado.'] });

    act(() => result.current.restaurar());
    expect(result.current.fase).toBe('consolidacao');
    expect(result.current.conferencia).toBeNull();
  });

  it('Comitê ordinário: a cor que um Comitê já publicou neste ciclo conta como confirmada e não é publicada de novo', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = idDe(HISTORIAS_SEMAFORO.vermelho_prazo_hoje);
    const antes = result.current.dados.tarefas.filter((t) => t.municipio === id);
    const decisoes = result.current.dados.decisoes.filter((d) => d.municipio === id);
    expect(publicarNoOrdinario(result).ok).toBe(true);
    expect(result.current.dados.decisoes.filter((d) => d.municipio === id)).toEqual(decisoes);
    expect(result.current.dados.tarefas.filter((t) => t.municipio === id)).toEqual(antes);
  });

  it('X-06 e d3 p14: cadastrar o plano de ação (ações, responsável, prazo, pactuação) conclui a tarefa "Plano de ação pactuado"', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const horizonte = idDe(HISTORIAS_SEMAFORO.vermelho_prazo_hoje);
    const tarefa = () => result.current.dados.tarefas.find((t) => t.municipio === horizonte && t.chave === 'plano_acao')!;
    expect(tarefaAberta(tarefa())).toBe(true);
    // WCAG 3.3.1: cada erro diz a ação e o campo.
    expect(result.current.registrarPlanoDeAcao(horizonte, '', [{ descricao: '', responsavel: 'SME', prazo: '2026-12-01' }], 'Gestora de referência')).toEqual({
      ok: false,
      erros: ['Data de pactuação: informe a data (dia, mês e ano).', 'Ação 1: escreva a ação.'],
    });
    expect(result.current.registrarPlanoDeAcao(horizonte, '2026-12-04', [{ descricao: 'Formar a equipe da SME', responsavel: 'SME', prazo: '2026-12-01' }], 'Gestora de referência').erros).toEqual(['Ação 1: o prazo não pode ser antes da pactuação.']);
    expect(result.current.registrarPlanoDeAcao(horizonte, '2026-12-04', [], 'Gestora de referência').erros).toEqual(['Escreva pelo menos uma ação.']);
    act(() => {
      result.current.registrarPlanoDeAcao(
        horizonte,
        '2026-12-04',
        [
          { descricao: '  Reunião com os diretores  ', responsavel: 'Gestora de referência', prazo: '2026-12-15' },
          { descricao: 'Nova formação dos professores', responsavel: 'Coordenador', prazo: '2027-02-10' },
        ],
        'Gestora de referência',
      );
    });
    expect(result.current.planos.at(-1)).toMatchObject({ municipio: horizonte, pactuado_em: '2026-12-04', registrado_em: REF, registrado_por: 'Gestora de referência' });
    expect(result.current.planos.at(-1)!.acoes[0]!.descricao).toBe('Reunião com os diretores');
    expect(tarefa()).toMatchObject({ concluida_em: REF, evidencia: 'Plano cadastrado: 2 ações, pactuado em 04/12/2026' });
  });

  it('d3 p14, regra 4: concluir o acompanhamento quinzenal abre o seguinte enquanto o município está no vermelho', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const horizonte = idDe(HISTORIAS_SEMAFORO.vermelho_prazo_hoje);
    const abertos = () => result.current.dados.tarefas.filter((t) => t.municipio === horizonte && t.chave === 'acompanhamento_quinzenal' && tarefaAberta(t));
    const [quinzenal] = abertos();
    expect(quinzenal).toMatchObject({ prazo_em: '2026-12-15' });
    act(() => {
      result.current.concluirTarefa(quinzenal!.id, 'Conversa com a Secretaria sobre a reclamação.');
    });
    expect(abertos()).toEqual([expect.objectContaining({ criada_em: REF, prazo_em: '2026-12-30' })]);
  });

  it('V2 p14: concluir guarda a evidência; a SPE cancela a tarefa aberta só com justificativa, e a tarefa fica guardada', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const [primeira, segunda] = result.current.dados.tarefas.filter(tarefaAberta);
    let r: ReturnType<Valor['concluirTarefa']> = { ok: true };
    act(() => {
      r = result.current.concluirTarefa(primeira!.id, '  Ata da reunião de 07/12.  ');
    });
    expect(r.ok).toBe(true);
    expect(result.current.dados.tarefas.find((t) => t.id === primeira!.id)).toMatchObject({ concluida_em: REF, evidencia: 'Ata da reunião de 07/12.' });

    act(() => {
      r = result.current.cancelarTarefa(segunda!.id, '   ');
    });
    expect(r).toEqual({ ok: false, erros: ['Escreva por que a tarefa é cancelada.'] });
    act(() => {
      r = result.current.cancelarTarefa(segunda!.id, ' O município trocou de gestora. ');
    });
    expect(r.ok).toBe(true);
    const cancelada = result.current.dados.tarefas.find((t) => t.id === segunda!.id)!;
    expect(cancelada).toMatchObject({ concluida_em: null, encerramento: { motivo: 'cancelada_spe', em: REF, justificativa: 'O município trocou de gestora.' } });
    expect(estadoDaTarefa(cancelada, REF)).toBe('cancelada_spe');
    act(() => {
      r = result.current.cancelarTarefa(segunda!.id, 'De novo.');
    });
    expect(r).toEqual({ ok: false, erros: ['Esta tarefa não está mais em aberto.'] });
  });

  it('V2 p14: a ata da reunião no município conclui a reunião com a Secretaria aberta, com a ata como evidência', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const horizonte = idDe(HISTORIAS_SEMAFORO.vermelho_prazo_hoje);
    const daSecretaria = () => result.current.dados.tarefas.find((t) => t.municipio === horizonte && t.chave === 'reuniao_secretaria')!;
    expect(tarefaAberta(daSecretaria())).toBe(true);
    // A reunião de antes da tarefa não a conclui.
    act(() => {
      result.current.registrarReuniao({ municipio: horizonte, data: '2026-11-20', periodicidade: 'trimestral', cronograma_confirmado: true, encaminhamentos: 'Antes do vermelho.' });
    });
    expect(tarefaAberta(daSecretaria())).toBe(true);
    // A de 04/12, marcada, com a ata registrada hoje: conclui.
    const marcada = result.current.dados.reunioes.find((r) => r.municipio === horizonte && r.ata_em === null && r.data <= REF)!;
    expect(marcada.data).toBe('2026-12-04');
    act(() => {
      result.current.registrarAta(marcada.id, { cronograma_confirmado: true, encaminhamentos: 'Plano de ação combinado com a Secretaria.' });
    });
    expect(daSecretaria()).toMatchObject({ concluida_em: REF, evidencia: 'Ata da reunião de 04/12/2026' });
    // As outras tarefas do município seguem abertas.
    expect(result.current.dados.tarefas.some((t) => t.municipio === horizonte && t.chave === 'plano_acao' && tarefaAberta(t))).toBe(true);
  });

  it('D8: a devolutiva trimestral fica no estado da sessão até o painel do coordenador lê-la (PR L); restaurar limpa', () => {
    const inicio = estadoInicial(original);
    const devolutiva = { id: 1, coordenador: original.coordenadores[0]!.id, data: REF, texto: 'Formações no prazo.' };
    const depois = reducerSemaforoDemo(inicio, { tipo: 'devolutiva', devolutiva });
    expect(depois.devolutivas).toEqual([devolutiva]);
    // O valor do contexto também a traz, para o painel do coordenador (PR L) ler.
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    act(() => {
      result.current.registrarDevolutiva(devolutiva.coordenador, ' Formações no prazo. ');
    });
    expect(result.current.devolutivas).toEqual([devolutiva]);
    expect(reducerSemaforoDemo(depois, { tipo: 'restaurar' }).devolutivas).toEqual([]);
  });

  it('P9 e decisão 41: o extraordinário fica com quem a SPE convocou; o vermelho imediato novo espera outra convocação', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const chorozinho = idDe(HISTORIAS_SEMAFORO.vermelho_aguarda_comite);
    const id = verdeTranquilo(result.current);
    const vermelhoNovo = () => result.current.registrarResposta({ ...RESPOSTA, municipio: id, nps: 2 });
    act(() => {
      result.current.convocarExtraordinario();
    });
    expect(result.current.convocados).toEqual([chorozinho]);
    // Com o extraordinário aberto, o vermelho imediato novo não entra sozinho na lista.
    act(() => {
      vermelhoNovo();
    });
    expect(situacao(result.current, id).aguardando_comite).toBe(true);
    expect(result.current.convocados).toEqual([chorozinho]);
    act(() => {
      result.current.confirmarCor(chorozinho, 'vermelho', null);
    });
    act(() => {
      result.current.publicarSemaforo();
    });
    // Publicado o extraordinário, volta o ordinário, mesmo com outro município esperando o Comitê.
    expect(result.current.convocados).toBeNull();
    act(() => {
      result.current.convocarExtraordinario();
    });
    expect(result.current.convocados).toEqual([id]);
    act(() => result.current.restaurar());
    expect(result.current.convocados).toBeNull();
  });

  it('Comitê: um dado novo tira a cor confirmada do município, e o Comitê confirma de novo com a sugerida de agora', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = verdeTranquilo(result.current);
    act(() => {
      result.current.confirmarCor(id, 'verde', null);
    });
    expect(result.current.confirmacoes[id]).toEqual({ cor: 'verde', justificativa: null, sugerida: 'verde' });
    act(() => {
      result.current.registrarResposta({ ...RESPOSTA, municipio: id, nps: 2 });
    });
    expect(result.current.confirmacoes[id]).toBeUndefined();
    expect(situacao(result.current, id).ciclos.at(-1)!.resultado.cor).toBe('vermelho');
  });

  it('restaurar volta ao original; recarregar a página (provider novo) também', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = verdeTranquilo(result.current);
    act(() => {
      result.current.registrarOcorrencia({ municipio: id, origem: 'fluxo_unico', tipo: 'leve' });
      result.current.anotar('Ocorrência leve', 'ocorrencia', 'Coordenador');
    });
    // Cada anotação guarda o formulário de origem (a porta mostra só as dela; o coordenador nunca vê a ata) e quem registrou.
    expect(result.current.anotacoes).toEqual([{ formulario: 'ocorrencia', texto: 'Ocorrência leve', quem: 'Coordenador' }]);
    const outra = renderHook(() => useSemaforoDemo(), { wrapper });
    expect(outra.result.current.dados).toEqual(original);
    expect(outra.result.current.anotacoes).toEqual([]);
    act(() => result.current.restaurar());
    expect(result.current.dados).toEqual(original);
    expect(result.current.anotacoes).toEqual([]);
    expect(result.current.mudouNaSessao).toBe(false);
  });

  it('Tela 6: a observação conclui a tarefa "observação de formação" do município (V2 p14); a reabertura fecha com o reenvio; restaurar zera', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const tarefa = result.current.dados.tarefas.find((t) => t.chave === 'observacao_formacao' && tarefaAberta(t))!;
    const coordenador = result.current.dados.municipios.find((m) => m.id === tarefa.municipio)!.projetos[0]!.coordenador!;
    const iniciais = result.current.observacoes.length;
    expect(iniciais).toBeGreaterThan(0);
    const nova = {
      coordenador,
      municipio: tarefa.municipio,
      // A observação de um dia do ciclo, antes de hoje: a tarefa conclui nesse dia (nunca antes de ela nascer).
      data: '2026-11-20',
      formacao: '  Leitura compartilhada ',
      quem_conduziu: 'coordenador' as const,
      roteiro: [],
      pontos_fortes: '',
      aspectos_a_melhorar: '',
      devolutiva: 'Boa condução.',
      enviar_pdi: true,
    };
    const desde = periodoDoCiclo(original.ciclo_atual).inicio;
    let erros = {};
    act(() => {
      erros = result.current.registrarObservacao({ ...nova, devolutiva: ' ' }, desde);
    });
    expect(erros).toEqual({ devolutiva: 'Escreva a devolutiva ao coordenador.' });
    expect(result.current.observacoes).toHaveLength(iniciais);
    result.current.rascunhos.set(coordenador, { formacao: 'rascunho' });
    act(() => {
      erros = result.current.registrarObservacao(nova, desde);
    });
    expect(erros).toEqual({});
    expect(result.current.observacoes.at(-1)).toMatchObject({ formacao: 'Leitura compartilhada', municipio: tarefa.municipio });
    expect(tarefa.criada_em <= '2026-11-20').toBe(true);
    expect(result.current.dados.tarefas.find((t) => t.id === tarefa.id)!.concluida_em).toBe('2026-11-20');
    // Gravou: o rascunho daquele coordenador sai.
    expect(result.current.rascunhos.has(coordenador)).toBe(false);
    expect(result.current.mudouNaSessao).toBe(true);

    // i4 p07: a reabertura é do relatório do ciclo (coordenador × ciclo). O reenvio é da Tela 7.3 (frente L): o
    // relatório mensal reenviado não fecha a reabertura.
    const dono = result.current.coordenadoresDaPedagogica.find((c) => c.nome === 'Cleidiane Rocha')!.id;
    expect(situacaoDoRelatorio(result.current.dados, dono, '2026.3', result.current.reaberturas)).toBe('enviado');
    expect(result.current.reabrirRelatorio(dono, '2026.3', ' ')).toBe('Escreva o motivo: ele fica na auditoria.');
    act(() => {
      expect(result.current.reabrirRelatorio(dono, '2026.3', ' Faltou a frequência. ')).toBeNull();
    });
    expect(result.current.reaberturas).toEqual([{ coordenador: dono, ciclo: '2026.3', motivo: 'Faltou a frequência.', em: REF }]);
    expect(situacaoDoRelatorio(result.current.dados, dono, '2026.3', result.current.reaberturas)).toBe('reaberto');
    const { id: _id, ...relatorio } = result.current.dados.relatorios.find((r) => r.coordenador === dono && r.mes === '2026-11')!;
    act(() => {
      expect(result.current.registrarRelatorio(relatorio)).toEqual({ ok: true });
    });
    expect(situacaoDoRelatorio(result.current.dados, dono, '2026.3', result.current.reaberturas)).toBe('reaberto');

    result.current.rascunhos.set(coordenador, { formacao: 'outro rascunho' });
    act(() => result.current.restaurar());
    expect(result.current.observacoes).toHaveLength(iniciais);
    expect(result.current.reaberturas).toEqual([]);
    expect(result.current.rascunhos.size).toBe(0);
    expect(result.current.mudouNaSessao).toBe(false);
  });
});

/** Tela 9: a ata da reunião de escuta e o momento reservado (S9: no mesmo dia da reunião, à parte da ata). */
describe('useSemaforoDemo — reunião de escuta da Tela 9', { timeout: 60000 }, () => {
  const NUMEROS = { formacoes_previstas: 8, formacoes_realizadas: 6, visitas_previstas: 4, visitas_realizadas: 3 };
  const ATA = {
    hora: '16:10',
    participantes: 'Articulador(a), técnico(a)',
    coordenadores_presentes: 'Coordenador 4',
    pauta: 'Cronograma do ciclo · formações · uso das coleções · encaminhamentos',
    ata: 'A rede pediu a agenda de 2027.',
    encaminhamentos: 'Mandar a agenda até sexta.',
    cronograma: NUMEROS,
    ocorrencias: [] as { descricao: string; tipo: 'leve' | 'reclamacao' }[],
  };

  it('V2 p14: a ata registrada na Tela 9 conclui a reunião com a Secretaria aberta; o momento reservado sozinho, não', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const horizonte = idDe(HISTORIAS_SEMAFORO.vermelho_prazo_hoje);
    const marcada = result.current.dados.reunioes.find((r) => r.municipio === horizonte && r.ata_em === null)!;
    const daSecretaria = () =>
      result.current.dados.tarefas.find((t) => t.municipio === horizonte && t.chave === 'reuniao_secretaria')!;
    expect(tarefaAberta(daSecretaria())).toBe(true);
    act(() => {
      result.current.registrarMomentoReservado({ municipio: horizonte, reuniao: marcada.id, data: marcada.data, hora: '16:10', percepcoes: 'Tudo bem.', ocorrencias: [] });
    });
    expect(tarefaAberta(daSecretaria())).toBe(true);
    act(() => {
      result.current.registrarAtaDaEscuta({ ...ATA, municipio: horizonte, reuniao: marcada.id, data: marcada.data });
    });
    expect(daSecretaria()).toMatchObject({ concluida_em: REF, evidencia: 'Ata da reunião de 04/12/2026' });
  });

  it('a ata da reunião marcada entra com a pauta, os números confirmados e as ocorrências, cada uma com o seu id', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const horizonte = idDe(HISTORIAS_SEMAFORO.vermelho_prazo_hoje);
    const marcada = result.current.dados.reunioes.find((r) => r.municipio === horizonte && r.ata_em === null)!;
    const antes = result.current.dados.ocorrencias.length;
    const ocorrencias = [
      { descricao: 'Ajuste de agenda da formação de dezembro', tipo: 'leve' as const },
      { descricao: 'Material atrasado', tipo: 'leve' as const },
    ];
    let r: { ok: boolean } = { ok: false };
    act(() => {
      r = result.current.registrarAtaDaEscuta({ ...ATA, municipio: horizonte, reuniao: marcada.id, data: marcada.data, ocorrencias });
    });
    // Devolve a reunião: a Tela 9 fica nela depois da ata (o momento reservado ainda pode entrar).
    expect(r).toEqual({ ok: true, reuniao: marcada.id });
    expect(result.current.dados.reunioes.find((x) => x.id === marcada.id)).toMatchObject({
      ata_em: REF,
      cronograma_confirmado: true,
      cronograma: NUMEROS,
      ata: ATA.ata,
      pauta: ATA.pauta,
      participantes: ATA.participantes,
      coordenadores_presentes: ATA.coordenadores_presentes,
      encaminhamentos: ATA.encaminhamentos,
    });
    const novas = result.current.dados.ocorrencias.slice(antes);
    expect(novas.map((o) => [o.origem, o.tipo, o.descricao, o.data, o.registrada_em])).toEqual([
      ['reuniao_escuta', 'leve', 'Ajuste de agenda da formação de dezembro', '2026-12-04', '2026-12-07T16:10:00-03:00'],
      ['reuniao_escuta', 'leve', 'Material atrasado', '2026-12-04', '2026-12-07T16:10:00-03:00'],
    ]);
    expect(new Set(result.current.dados.ocorrencias.map((o) => o.id)).size).toBe(result.current.dados.ocorrencias.length);
    expect(
      result.current.registrarAtaDaEscuta({ ...ATA, municipio: horizonte, reuniao: marcada.id, data: marcada.data }),
    ).toEqual({ ok: false, erros: ['A ata desta reunião já foi registrada.'] });
    // S9: o momento reservado entra depois da ata, na mesma reunião, sem criar outra.
    const total = result.current.dados.reunioes.length;
    act(() => {
      r = result.current.registrarMomentoReservado({ ...ATA, municipio: horizonte, reuniao: marcada.id, data: marcada.data, percepcoes: 'Nada a relatar.' });
    });
    expect(r).toEqual({ ok: true, reuniao: marcada.id });
    expect(result.current.dados.reunioes).toHaveLength(total);
    expect(result.current.dados.reunioes.find((x) => x.id === marcada.id)?.reservado?.percepcoes).toBe('Nada a relatar.');
  });

  it('sem reunião marcada, a reunião entra com a data escrita; vale o confirmado: 9 de 12 deixa o verde amarelo', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = verdeTranquilo(result.current);
    const total = result.current.dados.reunioes.length;
    act(() => {
      result.current.registrarAtaDaEscuta({ ...ATA, municipio: id, reuniao: null, data: REF });
    });
    expect(result.current.dados.reunioes).toHaveLength(total + 1);
    expect(result.current.dados.reunioes.at(-1)).toMatchObject({ municipio: id, data: REF, periodicidade: 'semestral', ata_em: REF });
    const atual = situacao(result.current, id).ciclos.at(-1)!.resultado;
    expect(atual.avaliacoes.find((a) => a.indicador === 'cronograma')).toMatchObject({ cor: 'amarelo' });
  });

  it('vale o confirmado na reunião; o relatório mensal que chega depois não muda o I3 (motor1: o I3 conta os registros)', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const horizonte = idDe(HISTORIAS_SEMAFORO.vermelho_prazo_hoje);
    const d = result.current.dados;
    const marcada = d.reunioes.find((r) => r.municipio === horizonte && r.ata_em === null)!;
    // A coluna "Relatório" da Tela 9: os registros do coordenador até a data da reunião.
    const relatado = relatadoAteAReuniao(d, horizonte, d.ciclo_atual, marcada.data);
    act(() => {
      result.current.registrarAtaDaEscuta({ ...ATA, municipio: horizonte, reuniao: marcada.id, data: marcada.data, cronograma: relatado });
    });
    expect(result.current.dados.reunioes.find((r) => r.id === marcada.id)?.cronograma).toEqual(relatado);
    const cronograma = (): number | null => valoresDoCiclo(result.current.dados, horizonte, d.ciclo_atual, REF).cronograma;
    const confirmado = cronograma();
    expect(confirmado).not.toBeNull();
    expect(confirmado).toBe(cronogramaDoMunicipio(result.current.dados, horizonte, d.ciclo_atual, REF).valor);
    // O relatório mensal antigo (provisório até as Telas 7.x) fica guardado e não entra na conta.
    const coordenador = d.municipios.find((m) => m.id === horizonte)!.projetos[0]!.coordenador!;
    act(() => {
      result.current.registrarRelatorio({
        municipio: horizonte,
        coordenador,
        mes: '2026-12',
        formacoes_previstas: 9,
        formacoes_realizadas: 0,
        visitas_previstas: 1,
        visitas_realizadas: 0,
        justificativa: 'Formações de dezembro remarcadas.',
      });
    });
    expect(cronograma()).toBe(confirmado);
  });

  it('recusa com o motivo: ata vazia, número confirmado que não é inteiro, data depois de hoje e reunião ainda por acontecer', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = verdeTranquilo(result.current);
    expect(
      result.current.registrarAtaDaEscuta({
        ...ATA,
        municipio: id,
        reuniao: null,
        data: '2026-12-08',
        ata: '  ',
        cronograma: { ...NUMEROS, visitas_realizadas: Number.NaN },
      }),
    ).toEqual({
      ok: false,
      erros: [
        'A data não pode ser depois de hoje (07/12/2026).',
        'Escreva a ata: o registro do que foi conversado.',
        'Visitas realizadas (confirmado): escreva um número inteiro a partir de 0.',
      ],
    });
    const jequie = original.municipios.find((m) => m.nome === 'Jequié')!.id;
    const agendada = result.current.dados.reunioes.find((r) => r.municipio === jequie && r.ata_em === null)!;
    expect(result.current.registrarAtaDaEscuta({ ...ATA, municipio: jequie, reuniao: agendada.id, data: agendada.data })).toEqual({
      ok: false,
      erros: ['A ata só pode ser registrada no dia da reunião ou depois (10/12/2026).'],
    });
    expect(result.current.mudouNaSessao).toBe(false);
  });

  it('B5 (d3 p13 e p14, regra 2): o reservado da reunião de 27/11 registrado em 04/12 com uma reclamação: as tarefas contam de 04/12', () => {
    const emQuatro = ({ children }: { children: ReactNode }) => (
      <SemaforoDemoProvider dados={{ ...original, data_referencia: '2026-12-04' }}>{children}</SemaforoDemoProvider>
    );
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper: emQuatro });
    const id = verdeTranquilo(result.current);
    act(() => {
      const r = result.current.registrarMomentoReservado({
        municipio: id,
        reuniao: null,
        data: '2026-11-27',
        hora: '10:00',
        percepcoes: 'O articulador relatou a formação cancelada.',
        ocorrencias: [{ descricao: 'Formação cancelada sem aviso', tipo: 'reclamacao' }],
      });
      expect(r.ok).toBe(true);
    });
    const s = result.current.situacoes.find((x) => x.municipio === id)!;
    expect(s.decisao_vigente).toMatchObject({ origem: 'vermelho_automatico', publicada_em: '2026-12-04' });
    const tarefas = result.current.dados.tarefas.filter((t) => t.municipio === id && t.criada_em === '2026-12-04');
    expect(tarefas.find((t) => t.chave === 'contato_48h')?.prazo_em).toBe('2026-12-06T09:00');
    expect(tarefas.filter((t) => estadoDaTarefa(t, '2026-12-04') === 'vencida')).toEqual([]);
  });

  it('B5 (d3 p13 e p14, regra 2): o reservado de uma reunião com a ata de 27/11 registrado hoje: o vermelho e as tarefas contam de hoje, não da ata', () => {
    const id = verdeTranquilo(renderHook(() => useSemaforoDemo(), { wrapper }).result.current);
    const { reservado: _sem, ...modelo } = original.reunioes.find((r) => r.ata_em !== null)!;
    const comAta = { ...modelo, id: Math.max(...original.reunioes.map((r) => r.id)) + 1, municipio: id, data: '2026-11-27', ata_em: '2026-11-27' };
    const comAAta = ({ children }: { children: ReactNode }) => (
      <SemaforoDemoProvider dados={{ ...original, reunioes: [...original.reunioes, comAta] }}>{children}</SemaforoDemoProvider>
    );
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper: comAAta });
    act(() => {
      const r = result.current.registrarMomentoReservado({
        municipio: id,
        reuniao: comAta.id,
        data: '2026-11-27',
        hora: '10:00',
        percepcoes: 'O articulador relatou a formação cancelada.',
        ocorrencias: [{ descricao: 'Formação cancelada sem aviso', tipo: 'reclamacao' }],
      });
      expect(r.ok).toBe(true);
    });
    const s = result.current.situacoes.find((x) => x.municipio === id)!;
    expect(s.decisao_vigente).toMatchObject({ origem: 'vermelho_automatico', publicada_em: REF });
    const tarefas = result.current.dados.tarefas.filter((t) => t.municipio === id && t.criada_em === REF);
    expect(tarefas.find((t) => t.chave === 'contato_48h')?.prazo_em).toBeDefined();
    expect(tarefas.filter((t) => estadoDaTarefa(t, REF) === 'vencida')).toEqual([]);
  });

  it('S9: o momento reservado entra à parte da ata; as ocorrências contam sem o texto confidencial', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = verdeTranquilo(result.current);
    const antes = result.current.dados.ocorrencias.length;
    const reservado = {
      municipio: id,
      reuniao: null,
      data: REF,
      hora: '17:00',
      percepcoes: 'O articulador sente falta do coordenador nas escolas.',
      ocorrencias: [{ descricao: 'Coordenador faltou a duas formações', tipo: 'reclamacao' as const }],
    };
    expect(result.current.registrarMomentoReservado({ ...reservado, percepcoes: ' ' })).toEqual({
      ok: false,
      erros: ['Escreva as percepções do articulador.'],
    });
    act(() => {
      result.current.registrarMomentoReservado(reservado);
    });
    const reuniao = result.current.dados.reunioes.at(-1)!;
    expect(reuniao).toMatchObject({ municipio: id, data: REF, ata_em: null });
    expect(reuniao.reservado).toEqual({ registrado_em: REF, percepcoes: reservado.percepcoes, ocorrencias: reservado.ocorrencias });
    const [nova] = result.current.dados.ocorrencias.slice(antes);
    expect(nova).toMatchObject({ origem: 'momento_reservado', tipo: 'reclamacao', registrada_em: '2026-12-07T17:00:00-03:00' });
    expect(nova).not.toHaveProperty('descricao');
    // Decisão 38: a reclamação deixa o município vermelho na hora.
    expect(situacao(result.current, id).cor_vigente).toBe('vermelho');
    expect(result.current.registrarMomentoReservado({ ...reservado, reuniao: reuniao.id })).toEqual({
      ok: false,
      erros: ['O momento reservado desta reunião já foi registrado.'],
    });
    // A ata vem depois, na mesma reunião.
    let r: { ok: boolean } = { ok: false };
    act(() => {
      r = result.current.registrarAtaDaEscuta({ ...ATA, municipio: id, reuniao: reuniao.id, data: reuniao.data });
    });
    expect(r.ok).toBe(true);
    expect(result.current.dados.reunioes.find((x) => x.id === reuniao.id)).toMatchObject({ ata_em: REF, reservado: reuniao.reservado });
  });

  it('o rascunho fica por município até ser apagado; restaurar também apaga', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const rascunho = {
      data: REF,
      participantes: '',
      coordenadores_presentes: '',
      pauta: '',
      ata: 'Metade da ata.',
      encaminhamentos: '',
      confirmado: { formacoes_previstas: '8', formacoes_realizadas: '', visitas_previstas: '4', visitas_realizadas: '3' },
      ocorrencias: [],
      percepcoes: '',
      ocorrencias_reservado: [],
    };
    act(() => result.current.salvarRascunho(7, rascunho));
    expect(result.current.rascunhosDaEscuta[7]).toEqual(rascunho);
    act(() => result.current.salvarRascunho(7, null));
    expect(result.current.rascunhosDaEscuta[7]).toBeUndefined();
    act(() => result.current.salvarRascunho(7, rascunho));
    act(() => result.current.restaurar());
    expect(result.current.rascunhosDaEscuta).toEqual({});
  });
});
