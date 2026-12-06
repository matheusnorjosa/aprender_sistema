/**
 * B1b da lista de 04/12: o envio da pesquisa é registrado por município (d3 p5, "EnvioPesquisa"; d3 p10, I5 sem dado
 * quando a pesquisa não foi enviada; d3 p14, "Enviar a pesquisa do ciclo · Início de cada ciclo · Envio registrado").
 * O prazo de 10 dias conta do envio do município. Na demonstração de 07/12, a maioria enviou no início do ciclo, alguns
 * enviaram atrasado (a pesquisa deles está aberta) e algum não enviou (I5 sem dado).
 */
import { act, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, test } from 'vitest';

import { avaliarMunicipio, envioDaPesquisa, gerarDadosSemaforo, HISTORIAS_SEMAFORO, periodoDoCiclo, type MunicipioSemaforo } from '../dados';
import { linhasDeTarefas } from '../listaDeTarefas';
import { daReferencia } from '../rede';
import { prazoDaPesquisa } from '../regras';
import { SemaforoDemoProvider, useSemaforoDemo } from '../SemaforoDemoContext';
import { renderTelaSemaforo } from './telaSemaforo';

const DADOS = gerarDadosSemaforo();
const HOJE = DADOS.data_referencia;
const ATUAL = DADOS.ciclo_atual;
const INICIO = periodoDoCiclo(ATUAL).inicio;
const envio = (m: MunicipioSemaforo): string | null => envioDaPesquisa(DADOS, m.id, ATUAL, HOJE);
const SEM_ENVIO = DADOS.municipios.filter((m) => envio(m) === null);
const ATRASADOS = DADOS.municipios.filter((m) => (envio(m) ?? '') > INICIO);
const HORIZONTE = DADOS.municipios.find((m) => m.nome === HISTORIAS_SEMAFORO.vermelho_prazo_hoje.nome)!;
const wrapper = ({ children }: { children: ReactNode }) => <SemaforoDemoProvider>{children}</SemaforoDemoProvider>;
const i5 = (m: MunicipioSemaforo) =>
  avaliarMunicipio(DADOS, m.id)
    .ciclos.at(-1)!
    .resultado.avaliacoes.find((a) => a.indicador === 'resposta_pesquisa')!;

describe('B1b: envio da pesquisa por município', () => {
  it('na demonstração de 07/12: a maioria enviou no início do ciclo; alguns atrasados, com a pesquisa aberta; algum sem envio, com o I5 sem dado', () => {
    expect(DADOS.municipios.filter((m) => envio(m) === INICIO).length).toBeGreaterThan(DADOS.municipios.length * 0.8);
    expect(ATRASADOS.length).toBeGreaterThan(1);
    expect(ATRASADOS.every((m) => prazoDaPesquisa(envio(m)!) >= HOJE)).toBe(true);
    expect(ATRASADOS.map((m) => i5(m).pendente)).toEqual(ATRASADOS.map(() => true));
    expect(SEM_ENVIO.length).toBeGreaterThan(0);
    for (const m of SEM_ENVIO) expect(i5(m)).toEqual({ indicador: 'resposta_pesquisa', cor: 'sem_dado', texto: 'Sem dado' });
    // Jequié (sem resposta em dois ciclos) enviou atrasado, em 01/12: a pesquisa vai até 11/12.
    const jequie = DADOS.municipios.find((m) => m.nome === HISTORIAS_SEMAFORO.sem_resposta_dois_ciclos.nome)!;
    expect(envio(jequie)).toBe('2026-12-01');
    // Os atrasados e quem não enviou são das histórias (em 01/12, como antes do B1b) ou da carteira de uma gestora que não
    // é a da Tela 3 (a de Horizonte), com os dois atrasados de fora das histórias e o sem envio.
    const daHistoria = (m: MunicipioSemaforo) => Object.values(HISTORIAS_SEMAFORO).some((h) => h.nome === m.nome && h.uf === m.uf);
    for (const m of ATRASADOS.filter(daHistoria)) expect(envio(m)).toBe('2026-12-01');
    const foraDasHistorias = [...ATRASADOS, ...SEM_ENVIO].filter((m) => !daHistoria(m));
    expect(foraDasHistorias).toHaveLength(3);
    expect(new Set(foraDasHistorias.map((m) => m.gestora_referencia)).size).toBe(1);
    expect(foraDasHistorias[0]!.gestora_referencia).not.toBe(HORIZONTE.gestora_referencia);
    // Cada envio é de um articulador do município e foi registrado pela gestora de referência dele.
    for (const e of DADOS.envios.filter((x) => x.ciclo === ATUAL)) {
      const m = DADOS.municipios.find((x) => x.id === e.municipio)!;
      expect(m.projetos.map((p) => p.articulador)).toContain(e.articulador);
      expect(e.registrado_por).toBe(m.gestora_referencia);
    }
  });

  it('depois do prazo do município, a pesquisa sem resposta continua na lista, vencida: o painel conta o município e o link dele leva a ela', () => {
    // Jequié enviou em 01/12 e não respondeu: o prazo acaba em 11/12. Em 12/12, a linha fica, como "vencida".
    const jequie = DADOS.municipios.find((m) => m.nome === HISTORIAS_SEMAFORO.sem_resposta_dois_ciclos.nome)!;
    const depoisDoPrazo = ({ children }: { children: ReactNode }) => (
      <SemaforoDemoProvider dados={{ ...DADOS, data_referencia: '2026-12-12' }}>{children}</SemaforoDemoProvider>
    );
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper: depoisDoPrazo });
    const linhas = linhasDeTarefas(result.current.dados, result.current.situacoes, [jequie]);
    expect(linhas.find((l) => l.tipo === 'pesquisa')).toMatchObject({ prazo: '2026-12-11', situacao: 'vencida' });
  });

  it('"Enviar a pesquisa do ciclo" vence no início do ciclo; registrar o envio conclui a tarefa e abre o prazo de 10 dias', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const m = SEM_ENVIO[0]!;
    const linhas = () => linhasDeTarefas(result.current.dados, result.current.situacoes, [m]);
    expect(linhas().find((l) => l.tipo === 'envio')).toMatchObject({
      tarefa: 'Enviar a pesquisa do ciclo',
      prazo: INICIO,
      situacao: 'vencida',
      evidencia: 'Envio registrado',
    });
    expect(linhas().some((l) => l.tipo === 'pesquisa')).toBe(false);
    act(() => {
      expect(result.current.registrarEnvio(m.id)).toEqual({ ok: true });
    });
    expect(linhas().some((l) => l.tipo === 'envio')).toBe(false);
    expect(linhas().find((l) => l.tipo === 'pesquisa')).toMatchObject({ prazo: '2026-12-17', situacao: 'no_prazo', evidencia: 'Resposta do articulador' });
    const articuladores = [...new Set(m.projetos.map((p) => p.articulador))];
    expect(result.current.dados.envios.filter((e) => e.municipio === m.id && e.ciclo === ATUAL)).toEqual(
      articuladores.map((articulador) => ({ municipio: m.id, ciclo: ATUAL, articulador, enviado_em: HOJE, registrado_por: m.gestora_referencia })),
    );
    // Com o envio, o I5 sai de "sem dado" e fica pendente até o prazo.
    const s = result.current.situacoes.find((x) => x.municipio === m.id)!;
    expect(s.ciclos.at(-1)!.resultado.avaliacoes.find((a) => a.indicador === 'resposta_pesquisa')).toMatchObject({ pendente: true });
    // O envio do ciclo é registrado uma vez.
    act(() => {
      expect(result.current.registrarEnvio(m.id)).toEqual({ ok: false, erros: ['O envio da pesquisa deste ciclo já foi registrado em 07/12/2026.'] });
    });
  });

  it('só a gestora de referência do município registra: as outras gestoras acompanham; os outros perfis seguem a matriz', () => {
    const m = SEM_ENVIO[0]!;
    const outra = DADOS.pessoas.find((p) => p.id !== m.gestora_referencia && DADOS.municipios.some((x) => x.gestora_referencia === p.id))!;
    expect(daReferencia(DADOS, 'gestora_referencia', String(m.gestora_referencia), m)).toBe(true);
    expect(daReferencia(DADOS, 'gestora_referencia', String(outra.id), m)).toBe(false);
    expect(daReferencia(DADOS, 'spe', null, m)).toBe(true);
  });
});

describe('B1b: o "Registrar envio" no diálogo dos links do painel da gestora', { timeout: 30000 }, () => {
  test('aparece só nos municípios sem envio da carteira dela; registrar mostra o envio e o prazo', async () => {
    const m = SEM_ENVIO[0]!;
    renderTelaSemaforo(`/integra/semaforo/gestora?gestora=${m.gestora_referencia}`);
    await screen.findByRole('heading', { level: 1, name: 'Painel da gestora de referência' });
    await userEvent.click(screen.getByRole('button', { name: 'Enviar pesquisa do ciclo' }));
    const dialogo = await screen.findByRole('dialog', { name: /^Links da pesquisa/ });
    const botoes = within(dialogo).getAllByRole('button', { name: /^Registrar envio: / });
    const carteiraSemEnvio = SEM_ENVIO.filter((x) => x.gestora_referencia === m.gestora_referencia);
    expect(botoes.map((b) => b.getAttribute('aria-label'))).toEqual(
      [...carteiraSemEnvio].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')).map((x) => `Registrar envio: ${x.nome}-${x.uf}`),
    );
    expect(within(dialogo).getAllByText('envio não registrado').length).toBeGreaterThan(0);
    await userEvent.click(within(dialogo).getByRole('button', { name: `Registrar envio: ${m.nome}-${m.uf}` }));
    expect(within(dialogo).queryByRole('button', { name: `Registrar envio: ${m.nome}-${m.uf}` })).toBeNull();
    expect(within(dialogo).getAllByText(/^envio em 07\/12 · resposta até 17\/12$/).length).toBeGreaterThan(0);
  });
});
