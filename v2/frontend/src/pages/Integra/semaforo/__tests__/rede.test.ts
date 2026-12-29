/**
 * As contas da Tela 5 (Semáforo, visão geral da rede; especificação de fidelidade de 02/12/2026, T5-01 a T5-10 e
 * D14): os ciclos publicados, a cor de cada município no ciclo escolhido, a ordem dos quadros, o motivo, a tendência,
 * a cor provisória e os encontros de balanço anual.
 */
import { describe, expect, test } from 'vitest';

import { avaliarMunicipio, gerarDadosSemaforo, HISTORIAS_SEMAFORO, type DadosSemaforo } from '../dados';
import { ciclosPublicados, encontrosDeBalanco, gestoraDaDemonstracao, motivoCurto, retratoDaRede, rotuloDoCiclo } from '../rede';
import type { ResultadoCor } from '../tipos';

const DADOS = gerarDadosSemaforo();
const situacoes = (d: DadosSemaforo) => d.municipios.map((m) => avaliarMunicipio(d, m.id));
const idDe = (h: { nome: string; uf: string }): number => DADOS.municipios.find((m) => m.nome === h.nome && m.uf === h.uf)!.id;

describe('ciclos publicados (T5-02: o filtro Ciclo só tem ciclo publicado)', () => {
  test('só os ciclos com a publicação do Comitê ordinário, do mais novo ao mais antigo, com o dia', () => {
    const publicados = ciclosPublicados(DADOS);
    expect(publicados.map((p) => p.ciclo)).toEqual(['2026.3', '2026.2', '2026.1', '2025.4', '2025.3', '2025.2']);
    // O ciclo em andamento tem o vermelho na hora e o Comitê extraordinário, mas ainda não foi publicado.
    expect(publicados.map((p) => p.ciclo)).not.toContain(DADOS.ciclo_atual);
    expect(publicados[0]!.publicado_em).toBe('2026-11-06');
  });

  test('"Ciclo N · AAAA", como no desenho', () => {
    expect(rotuloDoCiclo('2026.3')).toBe('Ciclo 3 · 2026');
    expect(rotuloDoCiclo('2025.2')).toBe('Ciclo 2 · 2025');
  });
});

describe('retrato da rede', () => {
  const s = situacoes(DADOS);
  const atual = retratoDaRede(DADOS, s, '2026.3');

  test('no último ciclo publicado vale a cor em vigor agora, com o que o Comitê extraordinário já publicou', () => {
    expect(atual).toHaveLength(DADOS.municipios.length);
    for (const q of atual) expect(q.cor, q.municipio.nome).toBe(s.find((x) => x.municipio === q.municipio.id)!.cor_vigente);
    // Horizonte: vermelho pela reclamação de 30/11, confirmado no extraordinário de 02/12.
    const horizonte = atual.find((q) => q.municipio.id === idDe(HISTORIAS_SEMAFORO.vermelho_prazo_hoje))!;
    expect(horizonte).toMatchObject({ cor: 'vermelho', motivo: 'reclamação', provisorio_desde: null });
  });

  test('D14: vermelho, amarelo e verde; dentro de cada cor, pelo nome', () => {
    const ordem = { vermelho: 0, amarelo: 1, verde: 2 };
    const esperado = [...atual].sort(
      (a, b) => ordem[a.cor] - ordem[b.cor] || a.municipio.nome.localeCompare(b.municipio.nome, 'pt-BR'),
    );
    expect(atual.map((q) => q.municipio.id)).toEqual(esperado.map((q) => q.municipio.id));
    expect(atual[0]!.cor).toBe('vermelho');
    expect(atual.at(-1)!.cor).toBe('verde');
  });

  test('T5-04: o quadro verde não tem motivo; o amarelo e o vermelho têm', () => {
    for (const q of atual) {
      if (q.cor === 'verde') expect(q.motivo, q.municipio.nome).toBeNull();
      else expect(q.motivo, q.municipio.nome).toMatch(/\S/);
    }
  });

  test('em recuperação e a cor que o Comitê mudou têm o motivo escrito', () => {
    const sobral = atual.find((q) => q.municipio.id === idDe(HISTORIAS_SEMAFORO.em_recuperacao))!;
    expect(sobral).toMatchObject({ cor: 'amarelo', motivo: 'em recuperação', em_recuperacao: true });
    // Maringá: o Comitê publicou verde no lugar do amarelo sugerido em 2026.5.
    const maringa = atual.find((q) => q.municipio.id === idDe(HISTORIAS_SEMAFORO.alterada_pelo_comite))!;
    expect(maringa).toMatchObject({ cor: 'verde', motivo: null });
  });

  test('a tendência compara com a cor em vigor no ciclo publicado anterior; a cor que mudou depois, com a do ciclo mostrado', () => {
    const anterior = new Map(retratoDaRede(DADOS, s, '2026.2').map((q) => [q.municipio.id, q.cor]));
    const doCicloMostrado = new Map(DADOS.decisoes.filter((d) => d.ciclo <= '2026.3').map((d) => [d.municipio, d.cor_publicada]));
    const mudouDepois = new Set(DADOS.decisoes.filter((d) => d.ciclo > '2026.3').map((d) => d.municipio));
    for (const q of atual) {
      const base = mudouDepois.has(q.municipio.id) ? doCicloMostrado : anterior;
      expect(q.anterior, q.municipio.nome).toBe(base.get(q.municipio.id) ?? null);
      const peso = { verde: 0, amarelo: 1, vermelho: 2 };
      const esperada = q.anterior === null ? 'sem_anterior' : peso[q.cor] > peso[q.anterior] ? 'piorou' : peso[q.cor] < peso[q.anterior] ? 'melhorou' : 'igual';
      expect(q.mudanca, q.municipio.nome).toBe(esperada);
    }
    expect(atual.some((q) => q.mudanca === 'piorou')).toBe(true);
    expect(atual.some((q) => q.mudanca === 'melhorou')).toBe(true);
  });

  test('Horizonte: o extraordinário de 02/12 compara com o amarelo publicado em 06/11, como a Ficha ("Piorou: era amarelo")', () => {
    const horizonte = atual.find((q) => q.municipio.id === idDe(HISTORIAS_SEMAFORO.vermelho_prazo_hoje))!;
    expect(horizonte).toMatchObject({ cor: 'vermelho', anterior: 'amarelo', mudanca: 'piorou' });
  });

  test('num ciclo antigo vale a cor publicada naquele ciclo; o primeiro publicado não tem tendência', () => {
    const antigo = retratoDaRede(DADOS, s, '2025.2');
    for (const q of antigo) {
      const publicada = DADOS.decisoes.filter((d) => d.municipio === q.municipio.id && d.ciclo <= '2025.2').at(-1)!;
      expect(q.cor).toBe(publicada.cor_publicada);
      expect(q.mudanca).toBe('sem_anterior');
    }
    // O município cujo projeto começou depois (Itaquiraí-MS) não estava na rede publicada em 2025.6.
    expect(antigo.length).toBeLessThan(DADOS.municipios.length);
  });

  test('T5-09: o vermelho na hora que aguarda o Comitê fica marcado como provisório, com o dia', () => {
    const alvo = atual.find((q) => q.cor === 'verde')!.municipio.id;
    const comProvisorio: DadosSemaforo = {
      ...DADOS,
      decisoes: [
        ...DADOS.decisoes,
        {
          municipio: alvo,
          ciclo: DADOS.ciclo_atual,
          cor_sugerida: 'vermelho',
          cor_publicada: 'vermelho',
          justificativa: null,
          publicada_em: '2026-12-03',
          origem: 'vermelho_automatico',
        },
      ],
    };
    const retrato = retratoDaRede(comProvisorio, situacoes(comProvisorio), '2026.3');
    expect(retrato.find((q) => q.municipio.id === alvo)).toMatchObject({ cor: 'vermelho', provisorio_desde: '2026-12-03', mudanca: 'piorou' });
    // No ciclo publicado de antes, a cor é a daquele ciclo, sem a marca.
    const antes = retratoDaRede(comProvisorio, situacoes(comProvisorio), '2026.2').find((q) => q.municipio.id === alvo)!;
    expect(antes.provisorio_desde).toBeNull();
  });
});

describe('T5-02 e T5-09: a cor que o Comitê ordinário confirma no ciclo em andamento ainda não foi publicada', () => {
  const s = situacoes(DADOS);
  const atual = retratoDaRede(DADOS, s, '2026.3');
  const alvo = atual.find((q) => q.cor === 'verde')!.municipio.id;
  const decisao = (cor: 'verde' | 'amarelo' | 'vermelho', origem: 'comite_ordinario' | 'vermelho_automatico', publicada_em: string) => ({
    municipio: alvo,
    ciclo: DADOS.ciclo_atual,
    cor_sugerida: cor,
    cor_publicada: cor,
    justificativa: null,
    publicada_em,
    origem,
  });

  test('uma confirmação não publica o ciclo: o último publicado e a rede inteira ficam como estavam', () => {
    const comConfirmacao: DadosSemaforo = { ...DADOS, decisoes: [...DADOS.decisoes, decisao('amarelo', 'comite_ordinario', '2026-12-07')] };
    expect(ciclosPublicados(comConfirmacao)).toEqual(ciclosPublicados(DADOS));
    expect(retratoDaRede(comConfirmacao, situacoes(comConfirmacao), '2026.3')).toEqual(atual);
  });

  test('o vermelho na hora que o Comitê já confirmou ou desfez: a cor segue a publicada até o ciclo sair, sem a marca "aguarda o Comitê" (como a Ficha e o sino)', () => {
    for (const corDoComite of ['vermelho', 'amarelo'] as const) {
      const decidido: DadosSemaforo = {
        ...DADOS,
        decisoes: [...DADOS.decisoes, decisao('vermelho', 'vermelho_automatico', '2026-12-03'), decisao(corDoComite, 'comite_ordinario', '2026-12-07')],
      };
      const quadro = retratoDaRede(decidido, situacoes(decidido), '2026.3').find((q) => q.municipio.id === alvo);
      expect(quadro).toMatchObject({ cor: 'vermelho', provisorio_desde: null, anterior: 'verde', mudanca: 'piorou' });
    }
  });
});

describe('motivo do quadro, em poucas palavras (T5-04)', () => {
  const base: ResultadoCor = {
    cor: 'vermelho',
    motivo: 'indicador_vermelho',
    decisivos: ['nps'],
    avaliacoes: [
      { indicador: 'media_pesquisa', cor: 'verde', texto: '3,50' },
      { indicador: 'nps', cor: 'vermelho', texto: '5,80' },
      { indicador: 'cronograma', cor: 'amarelo', texto: '78%' },
      { indicador: 'ocorrencias', cor: 'amarelo', texto: '1 leve' },
      { indicador: 'resposta_pesquisa', cor: 'amarelo', texto: 'Não respondeu neste ciclo' },
    ],
    sem_dado: [],
    limpo: false,
    ciclos_limpos: 0,
    em_recuperacao: false,
    vermelho_imediato: true,
  };

  test.each([
    [['nps'], 'NPS 5,80'],
    [['media_pesquisa'], 'média 3,50'],
    [['cronograma'], 'cronograma 78%'],
    [['ocorrencias'], '1 ocorrência leve'],
    [['resposta_pesquisa'], '1 ciclo sem resposta'],
  ] as const)('%s → "%s"', (decisivos, texto) => {
    expect(motivoCurto(base.cor, { ...base, decisivos: [...decisivos] })).toBe(texto);
  });

  test.each([
    ['1 reclamação', 'reclamação'],
    ['2 reclamações', '2 reclamações'],
    ['1 reclamação e 2 leves', 'reclamação e 2 ocorrências leves'],
  ])('ocorrências "%s" → "%s": uma reclamação sem o número, como no desenho', (texto, curto) => {
    const avaliacoes = base.avaliacoes.map((a) => (a.indicador === 'ocorrencias' ? { ...a, cor: 'vermelho' as const, texto } : a));
    expect(motivoCurto('vermelho', { ...base, decisivos: ['ocorrencias'], avaliacoes })).toBe(curto);
  });

  test('pesquisa sem resposta: o vermelho diz 2 ciclos', () => {
    const avaliacoes = base.avaliacoes.map((a) =>
      a.indicador === 'resposta_pesquisa' ? { ...a, cor: 'vermelho' as const, texto: 'Não respondeu em dois ciclos seguidos' } : a,
    );
    expect(motivoCurto('vermelho', { ...base, decisivos: ['resposta_pesquisa'], avaliacoes })).toBe('2 ciclos sem resposta');
  });

  test('mais de um indicador: a contagem ("3 amarelos")', () => {
    expect(motivoCurto('vermelho', { ...base, motivo: 'tres_amarelos', decisivos: ['cronograma', 'ocorrencias', 'resposta_pesquisa'] })).toBe('3 amarelos');
    expect(motivoCurto('vermelho', { ...base, decisivos: ['nps', 'media_pesquisa'] })).toBe('2 vermelhos');
  });

  test('a cor publicada diferente da sugerida é decisão do Comitê; o verde não tem motivo', () => {
    expect(motivoCurto('amarelo', base)).toBe('decisão do Comitê');
    expect(motivoCurto('verde', base)).toBeNull();
  });
});

describe('encontros de balanço anual (T5-06)', () => {
  const encontros = encontrosDeBalanco(DADOS);

  test('um por município, sempre o mesmo para os mesmos dados', () => {
    expect(encontros.map((e) => e.municipio)).toEqual(DADOS.municipios.map((m) => m.id));
    expect(encontrosDeBalanco(DADOS)).toEqual(encontros);
  });

  test('os três casos: realizado no ano, agendado depois de hoje e a agendar', () => {
    const hoje = DADOS.data_referencia;
    const realizados = encontros.filter((e) => e.data !== null && e.data <= hoje);
    const agendados = encontros.filter((e) => e.data !== null && e.data > hoje);
    const agendar = encontros.filter((e) => e.data === null);
    expect(realizados.length).toBeGreaterThan(encontros.length / 2);
    expect(agendados.length).toBeGreaterThan(0);
    expect(agendar.length).toBeGreaterThan(0);
    for (const e of encontros) if (e.data) expect(e.data.slice(0, 4)).toBe(hoje.slice(0, 4));
  });
});

describe('a gestora de referência da demonstração (Tela 3, Tela 5 e Municípios)', () => {
  const comCarteira = (d: Pick<DadosSemaforo, 'municipios'>, id: number) => d.municipios.some((m) => m.gestora_referencia === id);

  test('só vale quem tem carteira: o ?gestora= de quem não tem cai na gestora padrão, como no painel dela', () => {
    const padrao = gestoraDaDemonstracao(DADOS, null)!;
    expect(comCarteira(DADOS, padrao.id)).toBe(true);
    const outra = DADOS.pessoas.find((p) => p.id !== padrao.id && comCarteira(DADOS, p.id))!;
    expect(gestoraDaDemonstracao(DADOS, String(outra.id))).toBe(outra);
    // Sem a carteira dela, o pedido não vale.
    const semCarteira = { ...DADOS, municipios: DADOS.municipios.filter((m) => m.gestora_referencia !== outra.id) };
    expect(gestoraDaDemonstracao(semCarteira, String(outra.id))).toBe(padrao);
  });

  test('sem tarefa urgente em nenhuma carteira, a primeira gestora que tem carteira', () => {
    const primeiraComCarteira = DADOS.pessoas.find((p) => comCarteira(DADOS, p.id))!;
    const semPrimeira = { ...DADOS, tarefas: [], pessoas: [{ id: 999999, nome: 'Sem carteira' }, ...DADOS.pessoas] };
    expect(gestoraDaDemonstracao(semPrimeira, null)).toBe(primeiraComCarteira);
  });
});
