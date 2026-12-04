/**
 * Estado da sessão do Semáforo: respostas, ocorrências, relatórios e reuniões registrados na tela e as
 * decisões do Comitê ficam só na memória. Recarregar a página (um provider novo) volta ao original.
 */
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { corConfirmada, estadoInicial, reducerSemaforoDemo, SemaforoDemoProvider, useSemaforoDemo } from '../SemaforoDemoContext';
import { cronogramaDoMunicipio, relatadoAteAReuniao } from '../coordenador';
import { HISTORIAS_SEMAFORO, doSistema, gerarDadosSemaforo, periodoDoCiclo, valoresDoCiclo } from '../dados';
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
/**
 * O Comitê em curso decide a cor do município, como na Tela 1: confirma a cor e publica. As outras cores que faltam
 * confirmar no Comitê em curso são confirmadas na sugerida, porque o "Publicar Semáforo" só publica com todas.
 */
function decidir(result: { current: Valor }, id: number, cor: Cor, justificativa: string | null): void {
  act(() => {
    const v = result.current;
    for (const s of v.situacoes) {
      const doComite = v.convocados === null || v.convocados.includes(s.municipio);
      if (s.municipio !== id && doComite && corConfirmada(s, v.confirmacoes) === null) {
        v.confirmarCor(s.municipio, s.ciclos.at(-1)!.resultado.cor, null);
      }
    }
  });
  act(() => {
    expect(result.current.confirmarCor(id, cor, justificativa)).toEqual({ ok: true });
  });
  act(() => {
    expect(result.current.publicarSemaforo()).toEqual({ ok: true });
  });
}

const situacao = (v: Valor, id: number) => {
  const s = v.situacoes.find((x) => x.municipio === id);
  if (!s) throw new Error('sem situação');
  return s;
};

const RESPOSTA = {
  funcao_respondente: 'Articulador(a) municipal',
  identificacao: null,
  itens: [4, 3, 4, 3, 4, 4],
  nps: 10,
  comentario: 'Manter o ritmo das formações.',
};

describe('useSemaforoDemo', { timeout: 20000 }, () => {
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
    for (const nome of ['Jequié', 'Candeias', 'Acopiara', 'Balneário Camboriú', 'Barra de São Miguel']) {
      expect(inicial[original.municipios.find((m) => m.nome === nome)!.id], nome).toBeUndefined();
    }
    // 79 confirmações e a cor que o extraordinário de 02/12 publicou para Horizonte: "80 de 88" na Tela 1.
    expect(Object.keys(inicial)).toHaveLength(79);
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
    expect(tarefas.map((t) => t.chave)).toEqual(['contato_48h', 'reuniao_secretaria', 'plano_acao', 'devolutiva', 'visita_tecnica']);
    expect(result.current.mudouNaSessao).toBe(true);
  });

  it('ocorrência com data passada do ciclo: o vermelho na hora vale desde a data dela (as tarefas nascem nessa data)', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = verdeTranquilo(result.current);
    act(() => {
      result.current.registrarOcorrencia({ municipio: id, origem: 'fluxo_unico', tipo: 'reclamacao', data: '2026-11-27', hora: '14:30' });
    });
    expect(result.current.dados.ocorrencias.at(-1)?.registrada_em).toBe('2026-11-27T14:30:00-03:00');
    expect(situacao(result.current, id).decisao_vigente?.publicada_em).toBe('2026-11-27');
    // Publicado na sexta, o contato de 2 dias úteis venceu na terça (decisão 34).
    const contato = result.current.dados.tarefas.find((t) => t.municipio === id && t.chave === 'contato_48h');
    expect(contato).toMatchObject({ criada_em: '2026-11-27', prazo_em: '2026-12-01' });
    expect(contato && estadoDaTarefa(contato, REF)).toBe('vencida');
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

  it('rodada 5: o Comitê desfaz o vermelho na hora e a tarefa do vermelho que ele tinha substituído volta a ficar aberta (Sobral-CE)', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const sobral = idDe(HISTORIAS_SEMAFORO.em_recuperacao);
    const visita = result.current.dados.tarefas.find((t) => t.municipio === sobral && t.cor === 'vermelho' && tarefaAberta(t))!;
    expect(visita).toMatchObject({ chave: 'visita_tecnica', prazo_em: '2027-01-14' });
    act(() => {
      result.current.registrarOcorrencia({ municipio: sobral, origem: 'fluxo_unico', tipo: 'reclamacao' });
    });
    // O vermelho na hora reabre as tarefas do vermelho (decisão 43): a visita de antes fica substituída.
    expect(result.current.dados.tarefas.find((t) => t.id === visita.id)?.encerramento).toEqual({ motivo: 'substituida', em: REF });
    decidir(result, sobral, 'amarelo', 'A reclamação já foi resolvida.');
    const tarefas = result.current.dados.tarefas;
    // Decisão 42: as do vermelho desfeito ficam canceladas; a que ele tinha substituído volta como estava.
    const novas = tarefas.filter((t) => t.municipio === sobral && t.cor === 'vermelho' && t.criada_em === REF);
    expect(novas).toHaveLength(5);
    expect(novas.every((t) => t.encerramento?.motivo === 'cancelada_comite')).toBe(true);
    expect(tarefas.find((t) => t.id === visita.id)).toEqual(visita);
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

  it('Comitê: alterar a cor exige justificativa; publicar cria as tarefas quando a cor muda', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = verdeTranquilo(result.current);
    act(() => {
      result.current.registrarOcorrencia({ municipio: id, origem: 'fluxo_unico', tipo: 'reclamacao' });
    });
    expect(result.current.confirmarCor(id, 'amarelo', '  ')).toEqual({
      ok: false,
      erros: ['A cor é diferente da sugerida (Vermelho). Escreva a justificativa do Comitê.'],
    });
    // A reclamação já mudou a cor oficial na hora (decisão 38): as tarefas nasceram com ela.
    const doVermelho = () =>
      result.current.dados.tarefas.filter((t) => t.municipio === id && t.criada_em === REF && t.cor === 'vermelho');
    expect(doVermelho()).toHaveLength(5);
    decidir(result, id, 'vermelho', null);
    const s = situacao(result.current, id);
    expect(s).toMatchObject({ cor_vigente: 'vermelho', aguardando_comite: false });
    expect(s.ciclos.at(-1)?.decisao).toEqual({
      municipio: id,
      ciclo: '2026.4',
      cor_sugerida: 'vermelho',
      cor_publicada: 'vermelho',
      justificativa: null,
      publicada_em: REF,
      origem: 'comite_ordinario',
    });
    // O Comitê confirmou: as tarefas seguem, sem repetir.
    const tarefas = doVermelho();
    expect(tarefas.map((t) => t.chave)).toEqual(['contato_48h', 'reuniao_secretaria', 'plano_acao', 'devolutiva', 'visita_tecnica']);
    expect(tarefas[0]?.prazo_em).toBe('2026-12-09');

    // O ordinário publica uma vez por ciclo: a tela trava o "Publicar Semáforo", e o estado também.
    expect(result.current.publicarSemaforo()).toEqual({ ok: false, erros: ['O Semáforo deste ciclo já foi publicado.'] });
    const doCiclo = result.current.dados.decisoes.filter((d) => d.municipio === id && d.ciclo === '2026.4' && d.origem === 'comite_ordinario');
    expect(doCiclo).toHaveLength(1);
  });

  it('decisão 42: o extraordinário altera o vermelho imediato com justificativa; as abertas do vermelho ficam canceladas', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = verdeTranquilo(result.current);
    act(() => {
      result.current.registrarOcorrencia({ municipio: id, origem: 'fluxo_unico', tipo: 'reclamacao' });
    });
    act(() => {
      result.current.convocarExtraordinario();
    });
    const doVermelho = () =>
      result.current.dados.tarefas.filter((t) => t.municipio === id && t.criada_em === REF && t.cor === 'vermelho');
    expect(doVermelho()).toHaveLength(5);
    // Alterar com justificativa: a justificativa fica guardada, e as tarefas abertas do vermelho ficam canceladas.
    decidir(result, id, 'amarelo', '  Reclamação já resolvida com a Secretaria.  ');
    expect(result.current.dados.decisoes.filter((d) => d.municipio === id).at(-1)).toMatchObject({
      cor_sugerida: 'vermelho',
      cor_publicada: 'amarelo',
      justificativa: 'Reclamação já resolvida com a Secretaria.',
      origem: 'comite_extraordinario',
    });
    expect(situacao(result.current, id).cor_vigente).toBe('amarelo');
    expect(doVermelho().map((t) => estadoDaTarefa(t, REF))).toEqual(Array(5).fill('cancelada_comite'));
  });

  it('decisão 42: o Comitê extraordinário desfaz o vermelho na hora; as tarefas abertas ficam "canceladas pelo Comitê"', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = verdeTranquilo(result.current);
    act(() => {
      result.current.registrarOcorrencia({ municipio: id, origem: 'fluxo_unico', tipo: 'reclamacao', data: '2026-11-27' });
    });
    act(() => {
      result.current.convocarExtraordinario();
    });
    decidir(result, id, 'verde', 'A reclamação era de outro município.');
    const s = situacao(result.current, id);
    expect(s.cor_vigente).toBe('verde');
    expect(s.decisao_vigente).toMatchObject({ origem: 'comite_extraordinario', publicada_em: REF });
    const doVermelho = result.current.dados.tarefas.filter((t) => t.municipio === id && t.cor === 'vermelho');
    expect(doVermelho).toHaveLength(5);
    // O contato venceu em 01/12 sem registro de conclusão: na sessão nada é concluído sozinho, então também fica cancelado.
    expect(doVermelho.every((t) => t.encerramento?.motivo === 'cancelada_comite')).toBe(true);
    // Uma segunda reclamação do mesmo tipo não refaz o vermelho que o Comitê desfez.
    act(() => {
      result.current.registrarOcorrencia({ municipio: id, origem: 'fluxo_unico', tipo: 'reclamacao' });
    });
    expect(situacao(result.current, id).cor_vigente).toBe('verde');
  });

  it('dado com data passada: o vermelho na hora não fica antes da decisão em vigor, e o histórico fica em ordem', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = verdeTranquilo(result.current);
    // A cor em vigor é o verde que o Comitê ordinário publicou em 06/11.
    expect(situacao(result.current, id).decisao_vigente).toMatchObject({ origem: 'comite_ordinario', publicada_em: '2026-11-06' });
    act(() => {
      result.current.registrarOcorrencia({ municipio: id, origem: 'fluxo_unico', tipo: 'reclamacao', data: '2026-11-03' });
    });
    const doMunicipio = result.current.dados.decisoes.filter((d) => d.municipio === id);
    expect(doMunicipio.at(-1)).toMatchObject({ origem: 'vermelho_automatico', publicada_em: '2026-11-06' });
    const datas = doMunicipio.map((d) => d.publicada_em);
    expect(datas).toEqual([...datas].sort());
    const doVermelho = result.current.dados.tarefas.filter((t) => t.municipio === id && t.cor === 'vermelho');
    expect(doVermelho.map((t) => t.criada_em)).toEqual(Array(5).fill('2026-11-06'));
    // A ocorrência continua com a data em que aconteceu.
    expect(result.current.dados.ocorrencias.at(-1)).toMatchObject({ municipio: id, data: '2026-11-03' });
  });

  it('decisão 41: a SPE convoca o extraordinário uma vez por dia', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    act(() => {
      result.current.convocarExtraordinario();
    });
    act(() => {
      result.current.convocarExtraordinario();
    });
    expect(result.current.dados.comites.filter((c) => c.tipo === 'extraordinario' && c.data === REF)).toHaveLength(1);
  });

  it('Comitê: mudar a decisão no mesmo ciclo troca as tarefas, sem deixar as da cor anterior nem repetir', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = verdeTranquilo(result.current);
    const abertas = () => result.current.dados.tarefas.filter((t) => t.municipio === id && tarefaAberta(t) && t.criada_em === REF);

    // Uma reclamação põe o vermelho na hora, com as 5 tarefas (decisão 38).
    act(() => {
      result.current.registrarOcorrencia({ municipio: id, origem: 'fluxo_unico', tipo: 'reclamacao' });
    });
    expect(abertas()).toHaveLength(5);

    // O extraordinário desfaz o vermelho: a cor em vigor volta a verde e as tarefas do vermelho ficam canceladas
    // (decisão 42: continuam guardadas, com o estado).
    act(() => {
      result.current.convocarExtraordinario();
    });
    decidir(result, id, 'verde', 'A reclamação era de outro município.');
    expect(situacao(result.current, id).cor_vigente).toBe('verde');
    expect(abertas()).toEqual([]);
    expect(result.current.dados.tarefas.filter((t) => t.municipio === id && t.encerramento?.motivo === 'cancelada_comite')).toHaveLength(5);

    // O ordinário publica amarelo: nascem as tarefas do amarelo.
    decidir(result, id, 'amarelo', 'A Secretaria pediu acompanhamento.');
    expect(abertas().map((t) => t.chave)).toEqual(['contato_articulador', 'observacao_formacao']);

    // Um vermelho imediato novo (NPS 2) volta ao vermelho: as 5 tarefas do vermelho, uma vez só.
    act(() => {
      result.current.registrarResposta({ ...RESPOSTA, municipio: id, nps: 2 });
    });
    const doVermelho = () => abertas().filter((t) => t.cor === 'vermelho').map((t) => t.chave);
    expect(doVermelho()).toHaveLength(5);
    expect(new Set(doVermelho()).size).toBe(5);

    // O extraordinário troca o vermelho por amarelo: saem as do vermelho, e as do amarelo nascem de novo, no lugar das
    // abertas do amarelo (decisão 43).
    act(() => {
      result.current.convocarExtraordinario();
    });
    decidir(result, id, 'amarelo', 'A Secretaria já respondeu.');
    expect(abertas().map((t) => t.chave)).toEqual(['contato_articulador', 'observacao_formacao']);
  });

  it('Comitê: confirmar de novo a cor do vermelho extraordinário não reabre nem apaga as tarefas dele', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = idDe(HISTORIAS_SEMAFORO.vermelho_prazo_hoje);
    const antes = result.current.dados.tarefas.filter((t) => t.municipio === id);
    decidir(result, id, 'vermelho', 'Confirma o vermelho do Comitê extraordinário.');
    expect(result.current.dados.tarefas.filter((t) => t.municipio === id)).toEqual(antes);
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
describe('useSemaforoDemo — reunião de escuta da Tela 9', { timeout: 20000 }, () => {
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
