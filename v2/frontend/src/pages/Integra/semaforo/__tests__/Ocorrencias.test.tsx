/**
 * PR I do Semáforo: a Tela 8 · Registro de ocorrência (v3_p09; especificação de fidelidade, T8-01 a T8-08), "Minhas
 * ocorrências" (X-03, sem desenho), o "Cancelar" e o "Registrar ocorrência" (N42), a ocorrência aberta pela gestora
 * (N21) e a revisão do tipo na Ficha, que guarda o original e não tira o vermelho sozinha (plano, pergunta 16).
 */
import type { JSX, ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, test, vi } from 'vitest';

import { definirLarguraTela } from '../../../../test/larguraTela';

import { avaliarMunicipio, coordenadorDaDemonstracao, gerarDadosSemaforo, HISTORIAS_SEMAFORO, periodoDoCiclo, type DadosSemaforo } from '../dados';
import { PerfilContext, perfilPorChave } from '../navegacao';
import RegistroDeOcorrencia from '../Ocorrencias';
import { gestoraDaDemonstracao } from '../rede';
import { explicarCor, statusDaOcorrencia, textoDataHora } from '../regras';
import SemaforoRoutes from '../SemaforoRoutes';
import { SemaforoDemoProvider, useSemaforoDemo } from '../SemaforoDemoContext';
import type { Ocorrencia } from '../tipos';

const R = '/integra/semaforo';
const DADOS = gerarDadosSemaforo();
const HOJE = DADOS.data_referencia;
const idDe = (h: { nome: string; uf: string }): number => DADOS.municipios.find((m) => m.nome === h.nome && m.uf === h.uf)!.id;
const HORIZONTE = idDe(HISTORIAS_SEMAFORO.vermelho_prazo_hoje);
const SOBRAL = idDe({ nome: 'Sobral', uf: 'CE' });
/** A gestora de referência de Sobral e a carteira dela (V2 p4: "Sua carteira"). */
const GESTORA_DE_SOBRAL = DADOS.municipios.find((m) => m.id === SOBRAL)!.gestora_referencia;
const CARTEIRA_DE_SOBRAL = DADOS.municipios.filter((m) => m.gestora_referencia === GESTORA_DE_SOBRAL).map((m) => `${m.nome}-${m.uf}`);
const DE_OUTRA_GESTORA = DADOS.municipios.find((m) => m.gestora_referencia !== GESTORA_DE_SOBRAL)!;
/** Os dois municípios dos contatos sem resposta: amarelos, fora das histórias e da pauta do Comitê. */
const CANDEIAS = idDe({ nome: 'Candeias', uf: 'BA' });
const PETROLINA = idDe({ nome: 'Petrolina', uf: 'PE' });
const RECLAMACAO_DE_HORIZONTE = DADOS.ocorrencias.find((o) => o.municipio === HORIZONTE && o.tipo === 'reclamacao')!;
const INICIO_DO_CICLO = periodoDoCiclo(DADOS.ciclo_atual).inicio;
/** Uma ocorrência de 2026 num ciclo já publicado, ainda não encerrada. */
const DE_CICLO_FECHADO = DADOS.ocorrencias.find((o) => o.data < INICIO_DO_CICLO && o.data.startsWith('2026-') && o.status !== 'encerrada')!;
/** A linha da tabela que tem o texto (a data, por exemplo). */
const linhaCom = (tabela: HTMLElement, texto: string): HTMLElement => within(tabela).getAllByRole('row').find((r) => r.textContent?.includes(texto))!;
/** Os dados com a reclamação de Horizonte trocada (a revisão do tipo, o status, a origem). */
const comHorizonte = (campos: Partial<Ocorrencia>): DadosSemaforo => ({
  ...DADOS,
  ocorrencias: DADOS.ocorrencias.map((o) => (o.id === RECLAMACAO_DE_HORIZONTE.id ? { ...o, ...campos } : o)),
});

const wrapper = ({ children }: { children: ReactNode }) => <SemaforoDemoProvider dados={DADOS}>{children}</SemaforoDemoProvider>;

/** Um município verde, sem ocorrência no ano e sem nada esperando o Comitê: o ponto de partida dos registros. */
function verdeSemOcorrencia(v: ReturnType<typeof useSemaforoDemo>): number {
  const comOcorrencia = new Set(v.dados.ocorrencias.map((o) => o.municipio));
  const s = v.situacoes.find(
    (x) =>
      !comOcorrencia.has(x.municipio) &&
      x.cor_vigente === 'verde' &&
      x.ciclos.at(-1)?.resultado.cor === 'verde' &&
      v.dados.municipios.find((m) => m.id === x.municipio)?.projetos[0]?.coordenador != null,
  );
  if (!s) throw new Error('sem município verde');
  return s.municipio;
}

/** O endereço atual e um botão que abre a Tela 8 sem trocar o perfil (como o "Registrar ocorrência" da Tela 3, N21). */
function Ferramentas(): JSX.Element {
  const { pathname } = useLocation();
  const navegar = useNavigate();
  return (
    <>
      <output aria-label="Endereço">{pathname}</output>
      <button type="button" onClick={() => void navegar(`${R}/ocorrencia/nova`)}>
        Ir à nova ocorrência
      </button>
      {/* O "Registrar ocorrência" do painel da gestora (N21) leva quem ela é, como o próprio painel (`?gestora=`). */}
      <button type="button" onClick={() => void navegar(`${R}/ocorrencia/nova?gestora=${GESTORA_DE_SOBRAL}`)}>
        Ir à nova ocorrência da gestora de Sobral
      </button>
      <button type="button" onClick={() => void navegar(`${R}/municipio/${SOBRAL}`)}>
        Ir à Ficha de Sobral
      </button>
    </>
  );
}

function abrir(rota: string, dados: DadosSemaforo = DADOS): void {
  render(
    <MemoryRouter initialEntries={[rota]}>
      <Routes>
        <Route
          path={`${R}/*`}
          element={
            <>
              <SemaforoRoutes dados={dados} />
              <Ferramentas />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

const zona = (nome: RegExp | string): HTMLElement => screen.getByRole('region', { name: nome });

async function preencher(user: ReturnType<typeof userEvent.setup>, municipio: string, tipo: 'Leve' | 'Reclamação'): Promise<void> {
  await user.type(screen.getByLabelText('Município'), municipio);
  await user.click(screen.getByRole('radio', { name: tipo }));
  await user.type(screen.getByLabelText('Descrição'), 'Pediu para remarcar a formação de sexta.');
}

describe('regra: o status da ocorrência (V2 p8: aberta → encaminhada → respondida → encerrada)', () => {
  const base: Ocorrencia = { id: 1, municipio: 1, data: HOJE, registrada_em: `${HOJE}T09:00:00-03:00`, respondida_em: null, origem: 'fluxo_unico', tipo: 'leve' };
  test.each([
    ['sem status e sem resposta', {}, 'aberta'],
    ['sem status, com resposta (as ocorrências de antes da Tela 8)', { respondida_em: `${HOJE}T10:00:00-03:00` }, 'respondida'],
    ['encaminhada', { status: 'encaminhada' as const }, 'encaminhada'],
    ['aberta e respondida depois, pela lista de respostas', { status: 'aberta' as const, respondida_em: `${HOJE}T10:00:00-03:00` }, 'respondida'],
    ['encerrada', { status: 'encerrada' as const, respondida_em: `${HOJE}T10:00:00-03:00` }, 'encerrada'],
  ] as const)('%s → %s', (_caso, campos, status) => {
    expect(statusDaOcorrencia({ ...base, ...campos })).toBe(status);
  });
});

describe('estado da demonstração: registrar pela Tela 8 e rever o tipo', { timeout: 60000 }, () => {
  it('guarda o canal, quem trouxe, a descrição, o status e quem registrou', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = verdeSemOcorrencia(result.current);
    act(() => {
      result.current.registrarOcorrencia({
        municipio: id,
        origem: 'fluxo_unico',
        tipo: 'leve',
        canal: 'whatsapp',
        trazida_por: 'distribuidor',
        descricao: 'Faltou material.',
        status: 'encaminhada',
        registrada_por: 'relacionamento',
      });
    });
    const nova = result.current.dados.ocorrencias.at(-1)!;
    expect(nova).toMatchObject({
      municipio: id,
      canal: 'whatsapp',
      trazida_por: 'distribuidor',
      descricao: 'Faltou material.',
      status: 'encaminhada',
      registrada_por: 'relacionamento',
      respondida_em: null,
    });
    // Plano, pergunta 12: "tratada em 48 h" é a encaminhada; registrada já encaminhada, foi tratada no registro.
    expect(nova.encaminhada_em).toBe(nova.registrada_em);
  });

  it('respondida ou encerrada pede a data da resposta', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = verdeSemOcorrencia(result.current);
    for (const status of ['respondida', 'encerrada'] as const) {
      expect(result.current.registrarOcorrencia({ municipio: id, origem: 'fluxo_unico', tipo: 'leve', status })).toEqual({
        ok: false,
        erros: ['Informe a data da resposta.'],
      });
    }
  });

  it('pergunta 16: rever uma reclamação para leve guarda o original, recalcula a sugerida e NÃO tira o vermelho', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const antes = result.current.situacoes.find((s) => s.municipio === HORIZONTE)!;
    expect(antes.cor_vigente).toBe('vermelho');
    expect(antes.ciclos.at(-1)?.resultado.decisivos).toContain('ocorrencias');
    let r: { ok: boolean } = { ok: false };
    act(() => {
      r = result.current.reverTipo(RECLAMACAO_DE_HORIZONTE.id, 'leve');
    });
    expect(r.ok).toBe(true);
    // V2 p5: "tipo revisado por".
    expect(result.current.dados.ocorrencias.find((o) => o.id === RECLAMACAO_DE_HORIZONTE.id)).toMatchObject({
      tipo: 'leve',
      tipo_original: 'reclamacao',
      tipo_revisto_em: HOJE,
    });
    const depois = result.current.situacoes.find((s) => s.municipio === HORIZONTE)!;
    // A sugerida sai do tipo revisto (V2 p10: "usa o tipo revisado pela gestora"); a cor em vigor fica com o Comitê.
    expect(depois.ciclos.at(-1)?.resultado.avaliacoes.find((a) => a.indicador === 'ocorrencias')?.cor).toBe('amarelo');
    expect(depois.cor_vigente).toBe('vermelho');
    expect(result.current.dados.decisoes).toEqual(DADOS.decisoes);
    // Rever de novo para reclamação mantém o tipo registrado como o original.
    act(() => {
      result.current.reverTipo(RECLAMACAO_DE_HORIZONTE.id, 'reclamacao');
    });
    expect(result.current.dados.ocorrencias.find((o) => o.id === RECLAMACAO_DE_HORIZONTE.id)).toMatchObject({
      tipo: 'reclamacao',
      tipo_original: 'reclamacao',
    });
  });

  it('o ciclo publicado nunca muda: rever uma ocorrência de ciclo fechado é recusado, e o histórico fica igual', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const cores = (): string[] => result.current.situacoes.find((s) => s.municipio === DE_CICLO_FECHADO.municipio)!.ciclos.map((c) => c.resultado.cor);
    const antes = cores();
    let r: unknown;
    act(() => {
      r = result.current.reverTipo(DE_CICLO_FECHADO.id, DE_CICLO_FECHADO.tipo === 'leve' ? 'reclamacao' : 'leve');
    });
    expect(r).toEqual({ ok: false, erros: ['Só a ocorrência do ciclo atual pode ser revista: o ciclo publicado não muda.'] });
    expect(cores()).toEqual(antes);
    expect(result.current.mudouNaSessao).toBe(false);
  });

  it('rever uma leve para reclamação é dado novo: o vermelho na hora vale (decisão 38)', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = verdeSemOcorrencia(result.current);
    act(() => {
      result.current.registrarOcorrencia({ municipio: id, origem: 'fluxo_unico', tipo: 'leve' });
    });
    const nova = result.current.dados.ocorrencias.at(-1)!;
    expect(result.current.situacoes.find((s) => s.municipio === id)?.cor_vigente).toBe('verde');
    act(() => {
      result.current.reverTipo(nova.id, 'reclamacao');
    });
    expect(result.current.situacoes.find((s) => s.municipio === id)).toMatchObject({ cor_vigente: 'vermelho', aguardando_comite: true });
  });

  it('pergunta 16 no vermelho provisório: rever para leve recalcula a sugerida e o vermelho fica esperando o Comitê', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = verdeSemOcorrencia(result.current);
    act(() => {
      result.current.registrarOcorrencia({ municipio: id, origem: 'fluxo_unico', tipo: 'reclamacao' });
    });
    const nova = result.current.dados.ocorrencias.at(-1)!;
    act(() => {
      result.current.reverTipo(nova.id, 'leve');
    });
    const s = result.current.situacoes.find((x) => x.municipio === id)!;
    expect(s.ciclos.at(-1)?.resultado.cor).toBe('amarelo');
    expect(s).toMatchObject({ cor_vigente: 'vermelho', aguardando_comite: true });
  });

  it('V2 p8: o status anda para a frente (encaminhada, respondida com a data, encerrada) e não volta', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    const id = verdeSemOcorrencia(result.current);
    act(() => {
      result.current.registrarOcorrencia({ municipio: id, origem: 'fluxo_unico', tipo: 'leve', status: 'aberta' });
    });
    const nova = result.current.dados.ocorrencias.at(-1)!;
    const atual = (): Ocorrencia => result.current.dados.ocorrencias.find((o) => o.id === nova.id)!;
    let r: unknown;
    act(() => {
      r = result.current.mudarStatus(nova.id, 'encaminhada', `${HOJE}T09:30`);
    });
    expect(r).toEqual({ ok: true });
    expect(statusDaOcorrencia(atual())).toBe('encaminhada');
    expect(atual().respondida_em).toBeNull();
    // Plano, pergunta 12: o encaminhamento guarda quando aconteceu (o relógio das 48 h precisa dele).
    expect(atual().encaminhada_em).toBe(`${HOJE}T09:30:00-03:00`);
    expect(result.current.mudarStatus(nova.id, 'respondida')).toEqual({ ok: false, erros: ['Informe a data da resposta.'] });
    act(() => {
      r = result.current.mudarStatus(nova.id, 'respondida', `${HOJE}T10:00`);
    });
    expect(r).toEqual({ ok: true });
    expect(atual()).toMatchObject({ status: 'respondida', respondida_em: `${HOJE}T10:00:00-03:00`, encaminhada_em: `${HOJE}T09:30:00-03:00` });
    expect(result.current.mudarStatus(nova.id, 'encaminhada')).toEqual({ ok: false, erros: ['A ocorrência já foi respondida.'] });
    act(() => {
      r = result.current.mudarStatus(nova.id, 'encerrada');
    });
    expect(r).toEqual({ ok: true });
    expect(statusDaOcorrencia(atual())).toBe('encerrada');
    expect(atual().respondida_em).toBe(`${HOJE}T10:00:00-03:00`);
    // Encerrada, não volta a respondida.
    expect(result.current.mudarStatus(nova.id, 'respondida')).toEqual({ ok: false, erros: ['A ocorrência já foi encerrada.'] });
    expect(result.current.mudarStatus(999_999, 'encerrada')).toEqual({ ok: false, erros: ['Escolha uma ocorrência da lista.'] });
  });

  it('recusa ocorrência que não existe e o tipo que ela já tem', () => {
    const { result } = renderHook(() => useSemaforoDemo(), { wrapper });
    expect(result.current.reverTipo(999_999, 'leve')).toEqual({ ok: false, erros: ['Escolha uma ocorrência da lista.'] });
    expect(result.current.reverTipo(RECLAMACAO_DE_HORIZONTE.id, 'reclamacao')).toEqual({
      ok: false,
      erros: ['A ocorrência já é desse tipo.'],
    });
  });
});

describe('os dados simulados de "Minhas ocorrências" (X-03)', () => {
  test('as do fluxo único trazem quem trouxe (Relacionamento ou distribuidor) e a descrição', () => {
    const doFluxo = DADOS.ocorrencias.filter((o) => o.origem === 'fluxo_unico');
    expect(doFluxo.length).toBeGreaterThan(3);
    for (const o of doFluxo) {
      expect(['relacionamento', 'distribuidor'], String(o.id)).toContain(o.trazida_por);
      expect(o.descricao, String(o.id)).toMatch(/\S/);
    }
    expect(new Set(doFluxo.map((o) => o.trazida_por))).toEqual(new Set(['relacionamento', 'distribuidor']));
    expect(RECLAMACAO_DE_HORIZONTE.trazida_por).toBe('relacionamento');
  });

  test('a leve respondida mais recente já foi encerrada, com a resposta guardada (o tempo de resposta não muda)', () => {
    const encerradas = DADOS.ocorrencias.filter((o) => o.status === 'encerrada');
    expect(encerradas).toHaveLength(1);
    expect(encerradas[0]).toMatchObject({ tipo: 'leve' });
    expect(encerradas[0]!.respondida_em).not.toBeNull();
    const leves = DADOS.ocorrencias.filter((o) => o.tipo === 'leve' && o.respondida_em !== null);
    expect(encerradas[0]!.registrada_em).toBe(leves.map((o) => o.registrada_em).sort().at(-1));
  });

  test('T8-07: os dois contatos mais novos, sem resposta (encaminhada e aberta), em dois amarelos fora da pauta; nenhuma cor muda', () => {
    const semResposta = DADOS.ocorrencias.filter((o) => o.respondida_em === null);
    expect(semResposta.map((o) => [o.municipio, o.data, statusDaOcorrencia(o), o.registrada_por])).toEqual([
      [CANDEIAS, '2026-12-06', 'aberta', 'relacionamento'],
      [PETROLINA, '2026-12-03', 'encaminhada', 'relacionamento'],
    ]);
    // Tratada em 48 h = encaminhada (plano, pergunta 12).
    expect(semResposta[1]!.encaminhada_em).toBe('2026-12-03T16:05:00-03:00');
    // A de Candeias é a "ocorrência a tratar" do painel da gestora (PR H); Petrolina fica fora das histórias.
    const historias = Object.values(HISTORIAS_SEMAFORO).map(idDe);
    expect(historias).toContain(CANDEIAS);
    expect(historias).not.toContain(PETROLINA);
    // Não dependem da decisão 32, que o plano derruba (PR C: janela de 3 meses, todas as origens): os dois municípios
    // têm formação no ano, e nenhuma outra ocorrência no ano. 1 leve dá amarelo, e o amarelo publicado continua.
    for (const o of semResposta) {
      expect(DADOS.ocorrencias.filter((x) => x.municipio === o.municipio && x.data >= '2026-01-01'), String(o.municipio)).toEqual([o]);
      expect(DADOS.municipios.find((m) => m.id === o.municipio)?.coordenador, String(o.municipio)).not.toBeNull();
    }
    const sem = { ...DADOS, ocorrencias: DADOS.ocorrencias.filter((o) => o.respondida_em !== null) };
    // A cor em vigor, a cor de cada ciclo (o atual também) e, nos fechados, o motivo e o indicador que definiu a cor.
    const cores = (d: DadosSemaforo) =>
      d.municipios.map((m) => {
        const s = avaliarMunicipio(d, m.id);
        return [
          s.cor_vigente,
          s.decisao_vigente,
          s.aguardando_comite,
          ...s.ciclos.map((c, i) => [c.resultado.cor, ...(i < s.ciclos.length - 1 ? [c.resultado.motivo, c.resultado.decisivos] : [])]),
        ];
      });
    expect(cores(DADOS)).toEqual(cores(sem));
    // A pauta do Comitê (os vermelhos) diz o mesmo com e sem os contatos: o vermelho não parece vir das ocorrências.
    const frasesDosVermelhos = (d: DadosSemaforo): string[] =>
      d.municipios
        .map((m) => avaliarMunicipio(d, m.id))
        .filter((s) => s.cor_vigente === 'vermelho')
        .map((s) => explicarCor(s.ciclos.at(-1)!.resultado));
    expect(frasesDosVermelhos(DADOS)).toEqual(frasesDosVermelhos(sem));
    // No ciclo em andamento, a leve é o motivo do amarelo, e o amarelo é o que o Comitê já tinha publicado.
    for (const id of [CANDEIAS, PETROLINA]) {
      const s = avaliarMunicipio(DADOS, id);
      expect(s.cor_vigente).toBe('amarelo');
      expect(s.ciclos.at(-1)!.resultado).toMatchObject({ cor: 'amarelo', motivo: 'pior_indicador', decisivos: ['ocorrencias'] });
      // S12 (PR J): o indicador se chama só "Ocorrências".
      expect(explicarCor(s.ciclos.at(-1)!.resultado)).toBe('Amarelo: Ocorrências em amarelo.');
    }
  });
});

describe('Tela 8 · Registro de ocorrência (v3_p09)', { timeout: 30000 }, () => {
  test('T8-02: "Nova ocorrência" e a Z1 "De onde veio", com o município buscado pelo nome', async () => {
    abrir(`${R}/ocorrencia/nova`);
    expect(await screen.findByRole('heading', { level: 2, name: 'Nova ocorrência' })).toBeInTheDocument();
    // As zonas 1 a 3 são partes do formulário: um nível abaixo do "Nova ocorrência".
    for (const z of ['De onde veio', /^Que tipo de ocorrência é\?/, 'O que foi relatado']) {
      expect(screen.getByRole('heading', { level: 3, name: z })).toBeInTheDocument();
    }
    const z1 = zona('De onde veio');
    const municipio = within(z1).getByLabelText('Município');
    expect(municipio).toHaveAttribute('type', 'text');
    // O autocompletar do navegador: a lista dos municípios pelo nome.
    const lista = document.getElementById(municipio.getAttribute('list') ?? '');
    expect(lista?.tagName).toBe('DATALIST');
    expect([...(lista?.querySelectorAll('option') ?? [])].map((o) => o.value)).toContain('Horizonte-CE');
    expect(within(z1).getByLabelText('Data do contato')).toHaveValue(HOJE);
    const canal = within(z1).getByLabelText('Canal');
    expect(within(canal).getAllByRole('option').map((o) => o.textContent)).toEqual(['Telefone', 'WhatsApp', 'E-mail', 'Presencial']);
    const origem = within(z1).getByLabelText('Origem');
    // V2 p10: Relacionamento e Comercial (antes, "distribuidor"); escuta e momento reservado vêm da Tela 9.
    expect(within(origem).getAllByRole('option').map((o) => o.textContent)).toEqual(['Relacionamento', 'Comercial']);
  });

  test('T8-03: dois cartões-rádio num radiogroup, com o exemplo e o efeito na cor; o escolhido ganha a cor do efeito', async () => {
    const user = userEvent.setup();
    abrir(`${R}/ocorrencia/nova`);
    const z2 = await screen.findByRole('region', { name: /^Que tipo de ocorrência é\? a gestora de referência pode rever depois$/ });
    expect(z2).toHaveTextContent('a gestora de referência pode rever depois');
    const grupo = within(z2).getByRole('radiogroup', { name: 'Que tipo de ocorrência é?' });
    const [leve, reclamacao] = within(grupo).getAllByRole('radio');
    expect(leve).toHaveAccessibleName('Leve');
    expect(leve).toHaveAccessibleDescription('Dúvida, ajuste de agenda ou pedido de material. 1 leve no trimestre = amarelo');
    expect(reclamacao).toHaveAccessibleName('Reclamação');
    expect(reclamacao).toHaveAccessibleDescription(
      'Qualquer queixa sobre o coordenador ou a aplicação dos projetos. 1 reclamação = vermelho',
    );
    // Ninguém escolhe por quem registra: o tipo é obrigatório.
    expect(leve).not.toBeChecked();
    expect(reclamacao).not.toBeChecked();
    await user.click(reclamacao!);
    expect(reclamacao).toBeChecked();
    expect(reclamacao!.closest('label')).toHaveAttribute('data-escolhido');
    expect(leve!.closest('label')).not.toHaveAttribute('data-escolhido');
    // O foco por Tab contorna o cartão inteiro, com o verde-escuro de 2 px dos outros campos (WCAG 2.4.7).
    for (const radio of [leve!, reclamacao!]) {
      expect(radio.closest('label')).toHaveClass('has-[:focus-visible]:outline-2', 'has-[:focus-visible]:outline-primary-dark');
    }
  });

  test('T8-04 e T8-05: o responsável preenchido sozinho; o status nesta ordem; a data da resposta só se respondida ou encerrada', async () => {
    const user = userEvent.setup();
    abrir(`${R}/ocorrencia/nova`);
    const z3 = await screen.findByRole('region', { name: 'O que foi relatado' });
    expect(within(z3).getByLabelText('Descrição')).toHaveAttribute('placeholder', '[o que o município relatou, com as palavras dele]');
    // Somente leitura e com o texto quebrando a linha (WCAG 1.4.10): um <output>, não um <input> que corta o nome longo.
    const responsavel = within(z3).getByLabelText('Responsável pelo encaminhamento');
    expect(responsavel.tagName).toBe('OUTPUT');
    expect(responsavel).toHaveClass('break-words');
    expect(responsavel).toHaveTextContent('Escolha o município');
    await user.type(screen.getByLabelText('Município'), 'horizonte');
    expect(responsavel).toHaveTextContent(/^Gestora de referência de Horizonte-CE$/);
    const status = within(z3).getByLabelText('Status');
    expect(within(status).getAllByRole('option').map((o) => o.textContent)).toEqual(['Aberta', 'Encaminhada', 'Respondida', 'Encerrada']);
    expect(status).toHaveValue('aberta');
    expect(within(z3).queryByLabelText('Data da resposta')).toBeNull();
    await user.selectOptions(status, 'encaminhada');
    expect(within(z3).queryByLabelText('Data da resposta')).toBeNull();
    await user.selectOptions(status, 'respondida');
    expect(within(z3).getByLabelText('Data da resposta')).toHaveValue(HOJE);
    // As duas datas são obrigatórias, como os outros campos (o leitor de tela diz "obrigatório").
    expect(within(z3).getByLabelText('Data da resposta')).toBeRequired();
    expect(screen.getByLabelText('Data do contato')).toBeRequired();
    await user.selectOptions(status, 'encerrada');
    expect(within(z3).getByLabelText('Data da resposta')).toBeInTheDocument();
    expect(within(z3).getByRole('button', { name: 'Cancelar' })).toBeInTheDocument();
    expect(within(z3).getByRole('button', { name: 'Registrar ocorrência' })).toBeInTheDocument();
  });

  test('T8-06: "O que acontece ao registrar", com os 3 itens do desenho', async () => {
    abrir(`${R}/ocorrencia/nova`);
    const z4 = await screen.findByRole('region', { name: 'O que acontece ao registrar' });
    // O fundo cinza do desenho: o da página.
    expect(z4).toHaveStyle({ backgroundColor: 'rgb(247, 250, 248)' });
    const itens = within(z4).getAllByRole('listitem');
    expect(itens.map((li) => li.textContent)).toEqual([
      'Na hora: a gestora de referência recebe o aviso.',
      'Na hora: o indicador de ocorrências do município é recalculado. Se ficar vermelho, o Semáforo muda imediatamente.',
      'Em 48 h: se ninguém tratar, o sistema lembra a gestora.',
    ]);
    // A bolinha do desenho é um círculo cheio de 12 px (verde, verde e âmbar), não o caractere "●".
    // O verde do desenho (#2aac55): a bolinha é enfeite (`aria-hidden`), e o "Na hora:" está escrito ao lado.
    expect(itens.map((li) => (li.firstElementChild as HTMLElement).style.background)).toEqual([
      'rgb(42, 172, 85)',
      'rgb(42, 172, 85)',
      'rgb(227, 160, 8)',
    ]);
    for (const li of itens) expect(li.firstElementChild).toHaveClass('size-3', 'rounded-full');
  });

  test('T8-07: "Minhas ocorrências" traz as 3 últimas, da mais antiga para a mais nova, com os 3 selos do desenho e o nome sem link (D5)', async () => {
    abrir(`${R}/ocorrencia/nova`);
    const z5 = await screen.findByRole('region', { name: 'Minhas ocorrências' });
    const itens = within(z5).getAllByRole('listitem');
    expect(itens.map((li) => li.textContent)).toEqual([
      'Horizonte-CE · 30/11respondida',
      'Petrolina-PE · 03/12encaminhada',
      'Candeias-BA · 06/12aberta',
    ]);
    // p9 Z5: respondida verde, encaminhada âmbar e aberta cinza, já ao abrir a tela.
    const fundos = itens.map((li) => getComputedStyle(li.querySelector('.sem-selo')!).backgroundColor);
    expect(new Set(fundos).size).toBe(3);
    expect(within(z5).queryByRole('link')).toBeNull();
  });

  test('Z5: a respondida com o contato no 1º dia do ciclo entra nas 3 últimas registradas (acompanhar o que acabou de registrar)', async () => {
    const user = userEvent.setup();
    abrir(`${R}/ocorrencia/nova`);
    await screen.findByRole('heading', { level: 2, name: 'Nova ocorrência' });
    await preencher(user, 'Sobral-CE', 'Leve');
    const data = screen.getByLabelText('Data do contato');
    await user.clear(data);
    await user.type(data, INICIO_DO_CICLO);
    await user.selectOptions(screen.getByLabelText('Status'), 'respondida');
    const resposta = screen.getByLabelText('Data da resposta');
    await user.clear(resposta);
    await user.type(resposta, INICIO_DO_CICLO);
    await user.click(screen.getByRole('button', { name: 'Registrar ocorrência' }));
    expect(screen.queryByRole('alert')).toBeNull();
    // As 3 últimas registradas, na ordem da data do contato que a lista mostra.
    expect(within(zona('Minhas ocorrências')).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      `Sobral-CE · ${INICIO_DO_CICLO.slice(8, 10)}/${INICIO_DO_CICLO.slice(5, 7)}respondida`,
      'Petrolina-PE · 03/12encaminhada',
      'Candeias-BA · 06/12aberta',
    ]);
  });

  test('Z5 e X-03: a aberta com o contato de outro dia fica na ordem da data do contato, nas duas listas', async () => {
    const user = userEvent.setup();
    abrir(`${R}/ocorrencia/nova`);
    await screen.findByRole('heading', { level: 2, name: 'Nova ocorrência' });
    await preencher(user, 'Sobral-CE', 'Leve');
    const data = screen.getByLabelText('Data do contato');
    await user.clear(data);
    await user.type(data, '2026-12-01');
    await user.click(screen.getByRole('button', { name: 'Registrar ocorrência' }));
    expect(within(zona('Minhas ocorrências')).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Sobral-CE · 01/12aberta',
      'Petrolina-PE · 03/12encaminhada',
      'Candeias-BA · 06/12aberta',
    ]);
    await user.click(within(screen.getByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: 'Minhas ocorrências' }));
    await screen.findByRole('heading', { level: 1, name: 'Minhas ocorrências' });
    const datas = within(screen.getByRole('table')).getAllByRole('row').slice(1, 4).map((r) => within(r).getAllByRole('cell')[0]?.textContent);
    expect(datas).toEqual(['06/12/2026', '03/12/2026', '01/12/2026']);
  });

  test('o "Como ler esta tela" (G8): as 6 zonas e o "Por que assim"', async () => {
    abrir(`${R}/ocorrencia/nova`);
    await screen.findByRole('heading', { level: 1, name: 'Registro de ocorrência' });
    const comoLer = screen.getByText('Como ler esta tela').closest('details, aside') as HTMLElement;
    expect(within(comoLer).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      '1De onde veio: município, data, canal e origem. O município é buscado pelo nome.',
      '2Que tipo é: duas opções grandes, com exemplos e o efeito no Semáforo, para a pessoa escolher com segurança.',
      '3O que foi relatado: descrição livre. O responsável é preenchido sozinho: a gestora de referência do município.',
      '4O que acontece depois: mostra quem é avisado, o recálculo do indicador e o lembrete de 48 h.',
      '5Minhas ocorrências: acompanhamento do que a pessoa já registrou.',
      '6Início dos 32 passos: registro das ações 1 e 2 de um novo município ou de uma nova venda. Ao concluir as boas-vindas, a ação 3 abre para o coordenador na Tela 7.0.',
    ]);
    expect(comoLer).toHaveTextContent(
      'Quem registra não é da área pedagógica e não deve ter dúvida. Por isso o tipo vem com exemplos e consequência visível. O início dos 32 passos fica aqui porque as ações 1 e 2 são do Relacionamento e do Comercial: a tela entrega o município ao coordenador com o prazo já correndo.',
    );
  });

  test('N42: "Registrar ocorrência" sem nada diz o que falta', async () => {
    const user = userEvent.setup();
    abrir(`${R}/ocorrencia/nova`);
    await user.click(await screen.findByRole('button', { name: 'Registrar ocorrência' }));
    const alerta = screen.getByRole('alert');
    expect(within(alerta).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Escolha um município da lista.',
      'Escolha o tipo: leve ou reclamação.',
      'Escreva o que o município relatou.',
    ]);
  });

  test('os erros acompanham a correção, marcam os campos e levam o foco ao primeiro (WCAG 3.3.1, 3.3.2 e 4.1.3)', async () => {
    const user = userEvent.setup();
    abrir(`${R}/ocorrencia/nova`);
    const municipio = await screen.findByLabelText('Município');
    const descricao = screen.getByLabelText('Descrição');
    const grupo = screen.getByRole('radiogroup', { name: 'Que tipo de ocorrência é?' });
    expect(municipio).toBeRequired();
    expect(descricao).toBeRequired();
    expect(grupo).toHaveAttribute('aria-required', 'true');
    for (const campo of [municipio, descricao, grupo]) expect(campo).not.toHaveAttribute('aria-invalid');
    await user.click(screen.getByRole('button', { name: 'Registrar ocorrência' }));
    expect(municipio).toHaveFocus();
    for (const campo of [municipio, descricao, grupo]) expect(campo).toHaveAttribute('aria-invalid', 'true');
    // Cada campo é descrito só pelo seu erro, não pela lista inteira.
    expect(municipio).toHaveAccessibleDescription('Escolha um município da lista.');
    expect(descricao).toHaveAccessibleDescription('Escreva o que o município relatou.');
    expect(grupo).toHaveAccessibleDescription('Escolha o tipo: leve ou reclamação.');
    // O rádio que recebe o foco quando falta o tipo também leva o erro.
    const leve = screen.getByRole('radio', { name: 'Leve' });
    expect(leve).toHaveAttribute('aria-invalid', 'true');
    expect(leve).toHaveAccessibleDescription('Dúvida, ajuste de agenda ou pedido de material. 1 leve no trimestre = amarelo Escolha o tipo: leve ou reclamação.');
    // O erro fica escrito embaixo do próprio campo: no celular, o "Falta corrigir" fica fora da tela.
    for (const campo of [municipio, descricao]) {
      const erro = document.getElementById(campo.getAttribute('aria-describedby') ?? '');
      expect(erro?.parentElement, campo.id).toContainElement(campo);
    }
    expect(grupo.nextElementSibling).toHaveAttribute('id', grupo.getAttribute('aria-describedby'));
    expect(grupo.nextElementSibling).toHaveTextContent('Escolha o tipo: leve ou reclamação.');
    // O "Falta corrigir" continua como resumo, sem repetir os ids dos erros.
    for (const li of within(screen.getByRole('alert')).getAllByRole('listitem')) expect(li).not.toHaveAttribute('id');
    await user.type(municipio, 'Sobral-CE');
    await user.click(screen.getByRole('radio', { name: 'Leve' }));
    // O aviso encolhe conforme a pessoa corrige, sem esperar o próximo envio.
    expect(within(screen.getByRole('alert')).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Escreva o que o município relatou.',
    ]);
    expect(municipio).not.toHaveAttribute('aria-invalid');
    expect(grupo).not.toHaveAttribute('aria-invalid');
    expect(leve).not.toHaveAttribute('aria-invalid');
    expect(leve).toHaveAccessibleDescription('Dúvida, ajuste de agenda ou pedido de material. 1 leve no trimestre = amarelo');
    expect(descricao).toHaveAttribute('aria-invalid', 'true');
    // Reenviar com o mesmo erro leva o foco ao campo que falta.
    await user.click(screen.getByRole('button', { name: 'Registrar ocorrência' }));
    expect(descricao).toHaveFocus();
    await user.type(descricao, 'Pediu para remarcar a formação.');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('N42: "Registrar ocorrência" grava; a ocorrência sobe em "Minhas ocorrências" e o formulário fica limpo', async () => {
    const user = userEvent.setup();
    abrir(`${R}/ocorrencia/nova`);
    await screen.findByRole('heading', { level: 2, name: 'Nova ocorrência' });
    await preencher(user, 'Sobral-CE', 'Leve');
    await user.selectOptions(screen.getByLabelText('Status'), 'encaminhada');
    await user.click(screen.getByRole('button', { name: 'Registrar ocorrência' }));
    expect(screen.queryByRole('alert')).toBeNull();
    const retorno = screen.getByRole('status', { name: 'Registro da ocorrência' });
    expect(retorno).toHaveTextContent('Ocorrência registrada: Sobral-CE · 07/12.');
    expect(retorno).toHaveTextContent(/\(gestora de referência\) seria avisada agora/);
    // D5: o Relacionamento não ganha link para a Ficha, nem no retorno.
    expect(document.querySelector(`a[href^="${R}/municipio/"]`)).toBeNull();
    // A mais nova fica embaixo (p9 Z5).
    expect(within(zona('Minhas ocorrências')).getAllByRole('listitem').at(-1)).toHaveTextContent('Sobral-CE · 07/12encaminhada');
    expect(screen.getByLabelText('Município')).toHaveValue('');
    expect(screen.getByLabelText('Descrição')).toHaveValue('');
    expect(screen.getByRole('radio', { name: 'Leve' })).not.toBeChecked();
    expect(screen.getByLabelText('Status')).toHaveValue('aberta');
  });

  test('N42 e Z4: o Relacionamento não vê a cor do município (V2 p4: "Cor sugerida / publicada", sem acesso)', async () => {
    const user = userEvent.setup();
    abrir(`${R}/ocorrencia/nova`);
    await screen.findByRole('heading', { level: 2, name: 'Nova ocorrência' });
    await preencher(user, 'Sobral-CE', 'Reclamação');
    await user.click(screen.getByRole('button', { name: 'Registrar ocorrência' }));
    const retorno = screen.getByRole('status', { name: 'Registro da ocorrência' });
    expect(retorno).toHaveTextContent('O indicador de ocorrências do município foi recalculado.');
    expect(retorno).not.toHaveTextContent(/Vermelho|Amarelo|Verde|Cor /);
    expect(retorno.querySelector('.sem-selo')).toBeNull();
  });

  test('N21 e Z4: para a gestora, a reclamação muda o Semáforo na hora, com o vermelho provisório (pergunta 17)', async () => {
    const user = userEvent.setup();
    abrir(`${R}/gestora`);
    await screen.findByRole('heading', { level: 1, name: 'Painel da gestora de referência' });
    await user.click(screen.getByRole('button', { name: 'Ir à nova ocorrência' }));
    await screen.findByRole('heading', { level: 1, name: 'Registro de ocorrência' });
    // Sobral está em amarelo "em recuperação": uma reclamação deixa o indicador vermelho.
    await preencher(user, 'Sobral-CE', 'Reclamação');
    await user.selectOptions(screen.getByLabelText('Origem'), 'relacionamento');
    await user.click(screen.getByRole('button', { name: 'Registrar ocorrência' }));
    expect(screen.getByRole('status', { name: 'Registro da ocorrência' })).toHaveTextContent(
      'O indicador de ocorrências ficou vermelho e o Semáforo mudou na hora: Vermelho provisório desde 07/12: aguarda o Comitê.',
    );
  });

  test('N42: "Cancelar" descarta o que foi preenchido', async () => {
    const user = userEvent.setup();
    abrir(`${R}/ocorrencia/nova`);
    await screen.findByRole('heading', { level: 2, name: 'Nova ocorrência' });
    await preencher(user, 'Sobral-CE', 'Reclamação');
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByLabelText('Município')).toHaveValue('');
    expect(screen.getByLabelText('Descrição')).toHaveValue('');
    expect(screen.getByRole('radio', { name: 'Reclamação' })).not.toBeChecked();
    expect(within(zona('Minhas ocorrências')).getAllByRole('listitem')[0]).toHaveTextContent('Horizonte-CE · 30/11');
  });

  test('WCAG 3.3.1: a data do contato fora do ciclo marca o campo e leva o foco a ele (o formulário é noValidate)', async () => {
    const user = userEvent.setup();
    abrir(`${R}/ocorrencia/nova`);
    await screen.findByRole('heading', { level: 2, name: 'Nova ocorrência' });
    await preencher(user, 'Sobral-CE', 'Leve');
    const data = screen.getByLabelText('Data do contato');
    await user.clear(data);
    await user.type(data, '2020-01-01');
    await user.click(screen.getByRole('button', { name: 'Registrar ocorrência' }));
    const erro = `A data do contato precisa ser do ciclo atual: de ${INICIO_DO_CICLO.slice(8, 10)}/${INICIO_DO_CICLO.slice(5, 7)} até hoje.`;
    expect(within(screen.getByRole('alert')).getAllByRole('listitem').map((li) => li.textContent)).toEqual([erro]);
    expect(data).toHaveFocus();
    expect(data).toHaveAttribute('aria-invalid', 'true');
    expect(data).toHaveAccessibleDescription(erro);
  });

  test('WCAG 3.3.1: a data da resposta antes do contato marca o campo e leva o foco a ele', async () => {
    const user = userEvent.setup();
    abrir(`${R}/ocorrencia/nova`);
    await screen.findByRole('heading', { level: 2, name: 'Nova ocorrência' });
    await preencher(user, 'Sobral-CE', 'Leve');
    await user.selectOptions(screen.getByLabelText('Status'), 'respondida');
    const resposta = screen.getByLabelText('Data da resposta');
    await user.clear(resposta);
    await user.type(resposta, INICIO_DO_CICLO);
    const data = screen.getByLabelText('Data do contato');
    await user.clear(data);
    await user.type(data, HOJE);
    await user.click(screen.getByRole('button', { name: 'Registrar ocorrência' }));
    expect(within(screen.getByRole('alert')).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'A data da resposta vai do dia do contato até hoje.',
    ]);
    expect(resposta).toHaveFocus();
    expect(resposta).toHaveAttribute('aria-invalid', 'true');
    expect(resposta).toHaveAccessibleDescription('A data da resposta vai do dia do contato até hoje.');
  });

  test('V2 p8, "ao salvar, inicia as 48 h": o contato de outro dia fica registrado hoje, e a Ficha mostra o dia do contato', async () => {
    const user = userEvent.setup();
    abrir(`${R}/gestora`);
    await screen.findByRole('heading', { level: 1, name: 'Painel da gestora de referência' });
    await user.click(screen.getByRole('button', { name: 'Ir à nova ocorrência' }));
    await screen.findByRole('heading', { level: 1, name: 'Registro de ocorrência' });
    await preencher(user, 'Sobral-CE', 'Leve');
    await user.selectOptions(screen.getByLabelText('Origem'), 'relacionamento');
    const data = screen.getByLabelText('Data do contato');
    await user.clear(data);
    await user.type(data, '2026-12-01');
    await user.click(screen.getByRole('button', { name: 'Registrar ocorrência' }));
    await user.click(screen.getByRole('button', { name: 'Ir à Ficha de Sobral' }));
    await screen.findByRole('heading', { level: 1, name: 'Ficha do município' });
    // A Ficha mostra o dia do contato; o registro (hoje, com a hora de agora) dá o nome do botão de expandir a linha.
    const linha = linhaCom(screen.getByRole('table', { name: 'Ocorrências' }), '01/12');
    expect(linha).toHaveTextContent(/^01\/12/);
  });

  test('N21: aberta pela gestora, a tela fica no menu dela com "Registrar" ativo, e "Minhas ocorrências" mostra as dela', async () => {
    const user = userEvent.setup();
    abrir(`${R}/gestora`);
    await screen.findByRole('heading', { level: 1, name: 'Painel da gestora de referência' });
    await user.click(screen.getByRole('button', { name: 'Ir à nova ocorrência' }));
    await screen.findByRole('heading', { level: 1, name: 'Registro de ocorrência' });
    const nav = screen.getByRole('navigation', { name: 'Telas do Semáforo' });
    expect(within(nav).getByRole('link', { name: 'Registrar' })).toHaveAttribute('aria-current', 'true');
    expect(screen.getByText('Gestora de referência', { selector: '.sem-selo span' })).toBeInTheDocument();
    expect(within(zona('Minhas ocorrências')).getByText('Você ainda não registrou nenhuma ocorrência.')).toBeInTheDocument();
    // A gestora recebe o contato direto: a origem não vem marcada como Relacionamento (fica para validar no dia 7).
    const origem = screen.getByLabelText('Origem');
    expect(origem).toHaveValue('');
    expect(origem).toBeRequired();
    await preencher(user, 'Sobral-CE', 'Leve');
    await user.click(screen.getByRole('button', { name: 'Registrar ocorrência' }));
    expect(within(screen.getByRole('alert')).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Escolha a origem.']);
    expect(origem).toHaveFocus();
    await user.selectOptions(origem, 'distribuidor');
    await user.click(screen.getByRole('button', { name: 'Registrar ocorrência' }));
    expect(within(zona('Minhas ocorrências')).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Sobral-CE · 07/12aberta']);
    // L5: para quem abre a Ficha, o nome do município é link para ela (a D5 tira o link só do Relacionamento).
    const ficha = `${R}/municipio/${SOBRAL}`;
    expect(within(zona('Minhas ocorrências')).getByRole('link', { name: 'Sobral-CE' })).toHaveAttribute('href', ficha);
    expect(within(screen.getByRole('status', { name: 'Registro da ocorrência' })).getByRole('link', { name: 'Sobral-CE' })).toHaveAttribute('href', ficha);
    await user.click(within(zona('Minhas ocorrências')).getByRole('link', { name: 'Sobral-CE' }));
    expect(await screen.findByRole('link', { name: 'Voltar ao registro de ocorrência' })).toHaveAttribute('href', `${R}/ocorrencia/nova`);
  });

  test('V2 p4: a gestora que chega pelo painel dela (?gestora=) só acha a carteira dela, e a zona 5 só mostra o que ela registrou', async () => {
    const user = userEvent.setup();
    abrir(`${R}/gestora`);
    await screen.findByRole('heading', { level: 1, name: 'Painel da gestora de referência' });
    await user.click(screen.getByRole('button', { name: 'Ir à nova ocorrência da gestora de Sobral' }));
    await screen.findByRole('heading', { level: 1, name: 'Registro de ocorrência' });
    const lista = screen.getByLabelText('Município').getAttribute('list')!;
    const opcoes = [...document.getElementById(lista)!.querySelectorAll('option')].map((o) => o.getAttribute('value'));
    expect(opcoes.length).toBeGreaterThan(0);
    expect([...opcoes].sort()).toEqual([...CARTEIRA_DE_SOBRAL].sort());
    expect(within(zona('Minhas ocorrências')).getByText('Você ainda não registrou nenhuma ocorrência.')).toBeInTheDocument();
    // O município de outra gestora não é achado.
    await preencher(user, `${DE_OUTRA_GESTORA.nome}-${DE_OUTRA_GESTORA.uf}`, 'Leve');
    await user.selectOptions(screen.getByLabelText('Origem'), 'distribuidor');
    await user.click(screen.getByRole('button', { name: 'Registrar ocorrência' }));
    expect(within(screen.getByRole('alert')).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Escolha um município da lista.']);
    const municipio = screen.getByLabelText('Município');
    await user.clear(municipio);
    await user.type(municipio, 'Sobral-CE');
    await user.click(screen.getByRole('button', { name: 'Registrar ocorrência' }));
    expect(within(zona('Minhas ocorrências')).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Sobral-CE · 07/12aberta']);
  });

  test('a gestora de referência que registra no município dela não "seria avisada": as 48 h começam agora', async () => {
    const user = userEvent.setup();
    abrir(`${R}/gestora`);
    await screen.findByRole('heading', { level: 1, name: 'Painel da gestora de referência' });
    await user.click(screen.getByRole('button', { name: 'Ir à nova ocorrência da gestora de Sobral' }));
    await screen.findByRole('heading', { level: 1, name: 'Registro de ocorrência' });
    await preencher(user, 'Sobral-CE', 'Leve');
    await user.selectOptions(screen.getByLabelText('Origem'), 'distribuidor');
    await user.click(screen.getByRole('button', { name: 'Registrar ocorrência' }));
    const retorno = screen.getByRole('status', { name: 'Registro da ocorrência' });
    expect(retorno).toHaveTextContent('Na hora: você é a gestora de referência deste município; as 48 h começam agora.');
    expect(retorno).not.toHaveTextContent('seria avisada');
  });

  test('N21: o "Registrar ocorrência" do painel não leva a gestora no endereço; a Tela 8 usa a escolhida no painel', async () => {
    const user = userEvent.setup();
    abrir(`${R}/gestora?gestora=${GESTORA_DE_SOBRAL}`);
    await screen.findByRole('heading', { level: 1, name: 'Painel da gestora de referência' });
    await user.click(screen.getByRole('link', { name: 'Registrar ocorrência' }));
    await screen.findByRole('heading', { level: 1, name: 'Registro de ocorrência' });
    const lista = screen.getByLabelText('Município').getAttribute('list')!;
    const opcoes = [...document.getElementById(lista)!.querySelectorAll('option')].map((o) => o.getAttribute('value'));
    expect([...opcoes].sort()).toEqual([...CARTEIRA_DE_SOBRAL].sort());
  });

  test('decisão de 04/12 (C4): a gestora sem ?gestora e sem painel acha só a carteira da gestora padrão da demonstração', () => {
    const padrao = gestoraDaDemonstracao(DADOS, null)!;
    const carteira = DADOS.municipios.filter((m) => m.gestora_referencia === padrao.id).map((m) => `${m.nome}-${m.uf}`);
    render(
      <MemoryRouter initialEntries={[`${R}/ocorrencia/nova`]}>
        <SemaforoDemoProvider dados={DADOS}>
          <PerfilContext.Provider
            value={{ perfil: perfilPorChave('gestora_referencia'), escolher: () => undefined, gestoraDaDemo: null, escolherGestora: () => undefined }}
          >
            <RegistroDeOcorrencia />
          </PerfilContext.Provider>
        </SemaforoDemoProvider>
      </MemoryRouter>,
    );
    const lista = screen.getByLabelText('Município').getAttribute('list')!;
    const opcoes = [...document.getElementById(lista)!.querySelectorAll('option')].map((o) => o.getAttribute('value'));
    expect(carteira.length).toBeLessThan(DADOS.municipios.length);
    expect([...opcoes].sort()).toEqual([...carteira].sort());
  });
});

describe('X-03 · Minhas ocorrências (sem desenho)', { timeout: 30000 }, () => {
  test('a tabela da T2-08 só com o que a pessoa registrou, da mais nova para a mais antiga', async () => {
    abrir(`${R}/ocorrencias`);
    await screen.findByRole('heading', { level: 1, name: 'Minhas ocorrências' });
    expect(screen.queryByText(/entra no Marco/)).toBeNull();
    // Pela navegação, a tela é só do Relacionamento: a gestora de referência vê as dela na zona 5 da Tela 8.
    expect(document.body).toHaveTextContent('Na versão real, quem vê esta tela: Relacionamento e superusuários.');
    expect(document.body).not.toHaveTextContent(/quem vê esta tela: Gerentes Pedagógicas/);
    const tabela = screen.getByRole('table');
    const titulos = within(tabela).getAllByRole('columnheader').map((c) => c.textContent);
    for (const t of ['Data', 'Município', 'Status']) expect(titulos).toContain(t);
    const linhas = within(tabela).getAllByRole('row').slice(1);
    const minhas = DADOS.ocorrencias.filter((o) => o.registrada_por === 'relacionamento');
    expect(minhas.length).toBeGreaterThan(3);
    expect(linhas).toHaveLength(minhas.length);
    // Da data do contato mais nova para a mais antiga (a coluna mostrada).
    expect(linhas[0]).toHaveTextContent('Candeias-BA');
    expect(linhas[1]).toHaveTextContent('Petrolina-PE');
    // D5: o Relacionamento não abre a Ficha.
    expect(within(tabela).queryByRole('link')).toBeNull();
  });

  test('X-03 sem desenho: a origem curta, a descrição e o tempo de resposta em horas, como a T2-08', async () => {
    abrir(`${R}/ocorrencias`);
    await screen.findByRole('heading', { level: 1, name: 'Minhas ocorrências' });
    // A marca de tela sem desenho fica no "Para validar", como nas outras telas sem desenho.
    expect(screen.queryByText(/Tela sem desenho no PDF/)).toBeNull();
    const tabela = screen.getByRole('table');
    const titulos = within(tabela).getAllByRole('columnheader').map((c) => c.textContent);
    const celula = (linha: HTMLElement, titulo: string): HTMLElement => within(linha).getAllByRole('cell')[titulos.indexOf(titulo)]!;
    const reclamacao = linhaCom(tabela, '30/11/2026');
    expect(celula(reclamacao, 'Origem')).toHaveTextContent(/^Relacionamento$/);
    expect(celula(reclamacao, 'Descrição')).toHaveTextContent(RECLAMACAO_DE_HORIZONTE.descricao!);
    // Registrada em 30/11 às 10:15 e respondida em 02/12 às 16:15.
    expect(celula(reclamacao, 'Resposta')).toHaveTextContent(/^54 h$/);
    // A mais nova, aberta, ainda não tem resposta.
    expect(celula(within(tabela).getAllByRole('row')[1]!, 'Resposta')).toHaveTextContent(/^—$/);
    expect(tabela).not.toHaveTextContent(/Relacionamento ou Comercial/);
  });

  test('a 1024 px, a Descrição fica na tabela e a Origem vai para a linha expandida (4.2 e T2-08)', async () => {
    definirLarguraTela(1024);
    abrir(`${R}/ocorrencias`);
    await screen.findByRole('heading', { level: 1, name: 'Minhas ocorrências' });
    const titulos = within(screen.getByRole('table')).getAllByRole('columnheader').map((c) => c.textContent);
    expect(titulos).toContain('Descrição');
    expect(titulos).not.toContain('Origem');
  });

  test('duas ocorrências do mesmo município no mesmo dia: os botões de expandir têm nomes diferentes', async () => {
    definirLarguraTela(1024);
    const outra = { ...RECLAMACAO_DE_HORIZONTE, id: 99_999, registrada_em: '2026-11-30T15:00:00-03:00' };
    abrir(`${R}/ocorrencias`, { ...DADOS, ocorrencias: [...DADOS.ocorrencias, outra] });
    await screen.findByRole('heading', { level: 1, name: 'Minhas ocorrências' });
    const nomes = within(screen.getByRole('table'))
      .getAllByRole('button', { name: /^Expandir linha de / })
      .map((b) => b.getAttribute('aria-label'));
    expect(new Set(nomes).size).toBe(nomes.length);
    expect(nomes).toContain('Expandir linha de Horizonte-CE, 30/11/2026, registrada em 30/11/2026 às 15:00');
  });

  test('o tipo revisto pela gestora aparece com o original, quem reviu e quando (V2 p5: "tipo revisado por")', async () => {
    abrir(`${R}/ocorrencias`, comHorizonte({ tipo: 'leve', tipo_original: 'reclamacao', tipo_revisto_em: HOJE }));
    await screen.findByRole('heading', { level: 1, name: 'Minhas ocorrências' });
    expect(linhaCom(screen.getByRole('table'), '30/11/2026')).toHaveTextContent('leveera reclamação · revista pela gestora em 07/12');
  });

  test('a ocorrência registrada na Tela 8 aparece primeiro, com o tipo e o status em selo', async () => {
    const user = userEvent.setup();
    abrir(`${R}/ocorrencia/nova`);
    await screen.findByRole('heading', { level: 2, name: 'Nova ocorrência' });
    await preencher(user, 'Sobral-CE', 'Reclamação');
    await user.click(screen.getByRole('button', { name: 'Registrar ocorrência' }));
    await user.click(within(screen.getByRole('navigation', { name: 'Telas do Semáforo' })).getByRole('link', { name: 'Minhas ocorrências' }));
    await screen.findByRole('heading', { level: 1, name: 'Minhas ocorrências' });
    const primeira = within(screen.getByRole('table')).getAllByRole('row')[1]!;
    expect(primeira).toHaveTextContent('07/12/2026');
    expect(primeira).toHaveTextContent('Sobral-CE');
    expect(primeira).toHaveTextContent('reclamação');
    expect(primeira).toHaveTextContent('aberta');
  });
});

describe('T8-08 · a gestora revê o tipo na aba de ocorrências da Ficha', { timeout: 30000 }, () => {
  // T2-08: as "Ações da gestora" ficam na linha expandida, em qualquer largura (o desenho tem só as 6 colunas).
  beforeEach(() => definirLarguraTela(1600));
  const DE_30_11 = 'ocorrência de 30/11/2026 às 10:15';
  /** Abre o "+" da linha da ocorrência, onde ficam as ações da gestora. */
  async function abrirAcoes(user: ReturnType<typeof userEvent.setup>, de: string | RegExp = DE_30_11): Promise<void> {
    await user.click(screen.getByRole('button', { name: typeof de === 'string' ? `Expandir linha de ${de}` : de }));
  }

  test('a gestora de referência revê a reclamação para leve: o original fica escrito e o vermelho não cai', async () => {
    const user = userEvent.setup();
    abrir(`${R}/municipio/${HORIZONTE}`);
    await screen.findByRole('heading', { level: 1, name: 'Ficha do município' });
    await abrirAcoes(user);
    await user.click(screen.getByRole('button', { name: /^Rever para leve a ocorrência de 30\/11\/2026 às 10:15/ }));
    const aviso = screen.getByRole('status', { name: 'Revisão do tipo' });
    expect(aviso).toHaveTextContent('Tipo revisto: a ocorrência de 30/11/2026 às 10:15 era reclamação e agora é leve. O tipo original fica guardado.');
    // L1: a cor em vigor na pílula, com o nome e o ícone.
    expect(aviso).toHaveTextContent('Cor em vigor: ● Vermelho. O vermelho não cai sozinho: a SPE seria avisada e o Comitê decide.');
    expect(within(aviso).getAllByText('Vermelho').map((el) => el.closest('.sem-selo'))).not.toContain(null);
    expect(screen.getByText('era reclamação · revista pela gestora em 07/12')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Rever para reclamação a ocorrência de 30\/11\/2026 às 10:15/ })).toBeInTheDocument();
  });

  test('pergunta 17: rever para leve num vermelho provisório diz o texto único do provisório', async () => {
    const user = userEvent.setup();
    abrir(`${R}/gestora`);
    await screen.findByRole('heading', { level: 1, name: 'Painel da gestora de referência' });
    await user.click(screen.getByRole('button', { name: 'Ir à nova ocorrência' }));
    await screen.findByRole('heading', { level: 1, name: 'Registro de ocorrência' });
    await preencher(user, 'Sobral-CE', 'Reclamação');
    await user.selectOptions(screen.getByLabelText('Origem'), 'relacionamento');
    await user.click(screen.getByRole('button', { name: 'Registrar ocorrência' }));
    await user.click(screen.getByRole('button', { name: 'Ir à Ficha de Sobral' }));
    await screen.findByRole('heading', { level: 1, name: 'Ficha do município' });
    await abrirAcoes(user, /^Expandir linha de ocorrência de 07\/12\/2026/);
    await user.click(screen.getByRole('button', { name: /^Rever para leve a ocorrência de 07\/12\/2026/ }));
    expect(screen.getByRole('status', { name: 'Revisão do tipo' })).toHaveTextContent(
      'Cor em vigor: Vermelho provisório desde 07/12: aguarda o Comitê. O vermelho não cai sozinho: a SPE seria avisada e o Comitê decide.',
    );
  });

  test('a Ficha mostra a origem que a Tela 8 gravou (Comercial), não o rótulo genérico', async () => {
    abrir(`${R}/municipio/${HORIZONTE}`, comHorizonte({ trazida_por: 'distribuidor' }));
    await screen.findByRole('heading', { level: 1, name: 'Ficha do município' });
    expect(linhaCom(screen.getByRole('table', { name: 'Ocorrências' }), '30/11')).toHaveTextContent('Comercial');
  });

  test('V2 p8: a gestora de referência avança o status na linha (encaminhar, marcar respondida, encerrar)', async () => {
    const user = userEvent.setup();
    abrir(`${R}/municipio/${HORIZONTE}`, comHorizonte({ status: 'aberta', respondida_em: null }));
    await screen.findByRole('heading', { level: 1, name: 'Ficha do município' });
    const linha = (): HTMLElement => linhaCom(screen.getByRole('table', { name: 'Ocorrências' }), '30/11');
    // As ações ficam na linha expandida, logo abaixo da linha.
    const acoes = (): HTMLElement => linha().nextElementSibling as HTMLElement;
    const de = 'a ocorrência de 30/11/2026 às 10:15';
    // O 1º selo da linha é o do tipo; o 2º, o da coluna Status.
    const status = (): Element | undefined => linha().querySelectorAll('.sem-selo')[1];
    const resposta = (): HTMLElement => within(linha()).getAllByRole('cell').at(-1)!;
    expect(status()).toHaveTextContent('aberta');
    await abrirAcoes(user);
    await user.click(within(acoes()).getByRole('button', { name: `Encaminhar ${de}` }));
    expect(status()).toHaveTextContent('encaminhada');
    expect(resposta()).toHaveTextContent(/^—$/);
    await user.click(within(acoes()).getByRole('button', { name: `Marcar respondida ${de}` }));
    expect(status()).toHaveTextContent('respondida');
    // Decisão 50: as horas corridas de 30/11 às 10:15 até hoje.
    expect(resposta()).toHaveTextContent(/^\d+ h$/);
    await user.click(within(acoes()).getByRole('button', { name: `Encerrar ${de}` }));
    expect(status()).toHaveTextContent('encerrada');
    expect(within(acoes()).queryByRole('button', { name: /^(Encaminhar|Marcar respondida|Encerrar) / })).toBeNull();
  });

  test('WCAG 2.4.3 e 4.1.3: pelo teclado, cada mudança de status é anunciada, e o "Encerrar" leva o foco ao selo', async () => {
    const user = userEvent.setup();
    abrir(`${R}/municipio/${HORIZONTE}`, comHorizonte({ status: 'aberta', respondida_em: null }));
    await screen.findByRole('heading', { level: 1, name: 'Ficha do município' });
    const aviso = screen.getByRole('status', { name: 'Status da ocorrência' });
    expect(aviso).toBeEmptyDOMElement();
    const de = 'a ocorrência de 30/11/2026 às 10:15';
    await abrirAcoes(user);
    screen.getByRole('button', { name: `Encaminhar ${de}` }).focus();
    await user.keyboard('{Enter}');
    expect(aviso).toHaveTextContent('Ocorrência de 30/11/2026 às 10:15: encaminhada.');
    // O botão fica no lugar, com o próximo passo: o foco segue nele.
    expect(document.activeElement).toHaveAccessibleName(`Marcar respondida ${de}`);
    await user.keyboard('{Enter}');
    expect(aviso).toHaveTextContent('Ocorrência de 30/11/2026 às 10:15: respondida.');
    expect(document.activeElement).toHaveAccessibleName(`Encerrar ${de}`);
    await user.keyboard('{Enter}');
    // Encerrada, o botão some; o foco vai para o selo da mesma linha, e não para o começo da página.
    expect(screen.queryByRole('button', { name: `Encerrar ${de}` })).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toHaveTextContent(/^encerrada$/);
    // O selo das ações, na linha expandida da mesma ocorrência.
    expect(linhaCom(screen.getByRole('table', { name: 'Ocorrências' }), '30/11').nextElementSibling).toContainElement(document.activeElement as HTMLElement);
    expect(aviso).toHaveTextContent('Ocorrência de 30/11/2026 às 10:15: encerrada.');
  });

  test('o ciclo publicado nunca muda: a ocorrência de um ciclo fechado não tem "Rever", só o status', async () => {
    const user = userEvent.setup();
    // Decisão de 04/12 (C1): as ações são da gestora de referência do município; aqui, a gestora padrão da demonstração.
    const padrao = gestoraDaDemonstracao(DADOS, null)!.id;
    const fechada = DADOS.ocorrencias.find(
      (o) =>
        o.data < INICIO_DO_CICLO &&
        o.data.startsWith('2026-') &&
        o.status !== 'encerrada' &&
        DADOS.municipios.find((m) => m.id === o.municipio)!.gestora_referencia === padrao,
    )!;
    abrir(`${R}/municipio/${fechada.municipio}`);
    await screen.findByRole('heading', { level: 1, name: 'Ficha do município' });
    const de = `a ocorrência de ${textoDataHora(fechada.registrada_em)}`;
    await abrirAcoes(user, `ocorrência de ${textoDataHora(fechada.registrada_em)}`);
    expect(screen.getByRole('button', { name: `Encerrar ${de}` })).toBeInTheDocument();
    expect(screen.queryAllByRole('button').filter((b) => /^Rever para /.test(b.getAttribute('aria-label') ?? '') && b.getAttribute('aria-label')!.endsWith(de))).toEqual([]);
  });

  test('quem não é a gestora de referência só lê (V2 p4: C, E, V só para ela)', async () => {
    const user = userEvent.setup();
    abrir(`${R}/comite`);
    await screen.findByRole('heading', { level: 1, name: 'Painel do Comitê de Satisfação' });
    // Na Tela 1, o cartão abre a decisão (zona 6), e o nome no título dela leva à Ficha.
    await user.click(screen.getByRole('button', { name: /^Horizonte-CE / }));
    const daFicha = screen.getAllByRole('link').find((l) => l.getAttribute('href') === `${R}/municipio/${HORIZONTE}`)!;
    await user.click(daFicha);
    await screen.findByRole('heading', { level: 1, name: 'Ficha do município' });
    expect(screen.queryByRole('button', { name: /^Rever para/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^(Encaminhar|Marcar respondida|Encerrar) / })).toBeNull();
  });

  test('o aviso da revisão e o do status não passam para a Ficha de outro município', async () => {
    const user = userEvent.setup();
    abrir(`${R}/municipio/${HORIZONTE}`);
    await screen.findByRole('heading', { level: 1, name: 'Ficha do município' });
    await abrirAcoes(user);
    await user.click(screen.getByRole('button', { name: /^Rever para leve a ocorrência de 30\/11\/2026 às 10:15/ }));
    await user.click(screen.getByRole('button', { name: /^Encerrar a ocorrência de 30\/11\/2026 às 10:15/ }));
    expect(screen.getByRole('status', { name: 'Revisão do tipo' })).not.toBeEmptyDOMElement();
    expect(screen.getByRole('status', { name: 'Status da ocorrência' })).not.toBeEmptyDOMElement();
    await user.click(screen.getByRole('button', { name: 'Ir à Ficha de Sobral' }));
    await screen.findByText(/^Sobral/, { selector: 'h2' });
    expect(screen.getByRole('status', { name: 'Revisão do tipo' })).toBeEmptyDOMElement();
    expect(screen.getByRole('status', { name: 'Status da ocorrência' })).toBeEmptyDOMElement();
  });

  test('no celular, o retorno da revisão e do status rola para a tela; o foco fica no botão', async () => {
    const user = userEvent.setup();
    const rolar = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = rolar;
    try {
      abrir(`${R}/municipio/${HORIZONTE}`, comHorizonte({ status: 'aberta', respondida_em: null }));
      await screen.findByRole('heading', { level: 1, name: 'Ficha do município' });
      await abrirAcoes(user);
      await user.click(screen.getByRole('button', { name: /^Rever para leve a ocorrência de 30\/11\/2026 às 10:15/ }));
      expect(rolar).toHaveBeenLastCalledWith({ block: 'nearest' });
      expect(rolar.mock.contexts.at(-1)).toBe(screen.getByRole('status', { name: 'Revisão do tipo' }));
      await user.click(screen.getByRole('button', { name: /^Encaminhar a ocorrência de 30\/11\/2026 às 10:15/ }));
      expect(rolar.mock.contexts.at(-1)).toBe(screen.getByRole('status', { name: 'Status da ocorrência' }));
      expect(document.activeElement).toHaveAccessibleName(/^Marcar respondida a ocorrência de 30\/11\/2026 às 10:15/);
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });
});

describe('Tela 8 · "Início dos 32 passos" (zona 6, desenho p. 12)', { timeout: 20000 }, () => {
  const campo = (nome: string): HTMLElement => within(zona('Início dos 32 passos')).getByLabelText(nome);

  test('os 3 passos com quem faz e o prazo; o 3º só se lê', async () => {
    abrir(`${R}/ocorrencia/nova`);
    await screen.findByRole('heading', { level: 1, name: 'Registro de ocorrência' });
    const z6 = zona('Início dos 32 passos');
    expect(z6).toHaveTextContent('novo município ou nova venda · ações 1 e 2 do Plano de Ação');
    expect(within(z6).getByRole('group', { name: 'Entrega dos materiais' })).toHaveTextContent('Comercial / Logística⏱ até 21 dias úteis após a ordem de fornecimento');
    expect(within(z6).getByRole('group', { name: 'Boas-vindas' })).toHaveTextContent('Comercial / Gerência de Relacionamento⏱ até 7 dias úteis após a entrega');
    expect(z6).toHaveTextContent('⏱ até 5 dias úteis após o coordenador ser informado');
    expect(z6).toHaveTextContent(
      'Abre na Tela 7.0 do coordenador quando o passo 2 é registrado. As ações 3 a 32 seguem nas telas da coordenação pedagógica.',
    );
    expect(z6).toHaveTextContent('Ao registrar o passo 2, o coordenador é avisado e o prazo do passo 3 começa a contar.');
    expect(within(z6).getByRole('button', { name: 'Novo município' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(z6).getByRole('button', { name: 'Nova venda' })).toHaveAttribute('aria-pressed', 'false');
    expect(within(z6).getByPlaceholderText('Município: digite o nome')).toHaveAccessibleName('Cidade: digite o nome');
    // O e2e acha o campo da zona 1 por `getByLabel('Município')`, que casa pedaços de nome: nenhum outro pode ter.
    const nomeados = [...document.querySelectorAll('label, [aria-label], [aria-labelledby]')].map(
      (el) => el.getAttribute('aria-label') ?? el.getAttribute('aria-labelledby')?.split(' ').map((i) => document.getElementById(i)?.textContent).join(' ') ?? el.textContent ?? '',
    );
    expect(nomeados.filter((n) => /munic/i.test(n))).toEqual(['Município']);
  });

  test('"Registrar início" sem nada marca os campos e leva o foco ao primeiro', async () => {
    const user = userEvent.setup();
    abrir(`${R}/ocorrencia/nova`);
    await user.click(await screen.findByRole('button', { name: 'Registrar início' }));
    expect(campo('Cidade: digite o nome')).toHaveAccessibleDescription('Escolha um município da lista.');
    expect(campo('Ordem de fornec.')).toHaveAttribute('aria-invalid', 'true');
    expect(campo('Coordenador(a)')).toHaveAccessibleDescription('Escolha o(a) coordenador(a).');
    await waitFor(() => expect(campo('Cidade: digite o nome')).toHaveFocus());
  });

  test('registrar o passo 2 diz quem seria avisado e abre o município no sino do coordenador; de novo, não duplica', async () => {
    const user = userEvent.setup();
    abrir(`${R}/ocorrencia/nova`);
    await screen.findByRole('heading', { level: 1, name: 'Registro de ocorrência' });
    const eu = DADOS.coordenadores.find((c) => c.id === coordenadorDaDemonstracao(DADOS))!;
    const preencherInicio = async (): Promise<void> => {
      await user.type(campo('Cidade: digite o nome'), 'Sobral');
      await user.type(campo('Ordem de fornec.'), '2026-11-03');
      await user.type(campo('Entrega'), '2026-11-23');
      await user.type(campo('Data'), '2026-12-04');
      await user.selectOptions(campo('Coordenador(a)'), String(eu.id));
      await user.click(screen.getByRole('button', { name: 'Registrar início' }));
    };
    await preencherInicio();
    expect(screen.getByRole('status', { name: 'Registro do início' })).toHaveTextContent(
      `Início registrado: Sobral-CE (novo município). ${eu.nome} seria avisado(a) agora, com o 1º contato com a SME até 14/12; no protótipo, nada é enviado.`,
    );
    expect(campo('Cidade: digite o nome')).toHaveValue('');
    await preencherInicio();
    expect(campo('Coordenador(a)')).toHaveAccessibleDescription('Já há um início em andamento neste município com este(a) coordenador(a).');
    await user.click(screen.getByRole('button', { name: 'Ir à Ficha de Sobral' }));
  });

  test('a entrega não pode ser antes da ordem, nem as boas-vindas antes da entrega', async () => {
    const user = userEvent.setup();
    abrir(`${R}/ocorrencia/nova`);
    await screen.findByRole('heading', { level: 1, name: 'Registro de ocorrência' });
    await user.type(campo('Ordem de fornec.'), '2026-11-20');
    await user.type(campo('Entrega'), '2026-11-10');
    await user.type(campo('Data'), '2026-11-05');
    await user.click(screen.getByRole('button', { name: 'Registrar início' }));
    expect(campo('Entrega')).toHaveAccessibleDescription('A entrega não pode ser antes da ordem de fornecimento.');
    expect(campo('Data')).toHaveAccessibleDescription('As boas-vindas não podem ser antes da entrega.');
  });

  test('a gestora de referência, que também abre a Tela 8, não vê a zona 6', async () => {
    abrir(`${R}/gestora`);
    await screen.findByRole('heading', { level: 1, name: 'Painel da gestora de referência' });
    await userEvent.click(screen.getByRole('button', { name: 'Ir à nova ocorrência' }));
    await screen.findByRole('heading', { level: 1, name: 'Registro de ocorrência' });
    expect(screen.queryByRole('region', { name: 'Início dos 32 passos' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Início dos 32 passos:/)).not.toBeInTheDocument();
  });
});
