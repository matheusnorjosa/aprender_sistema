/** Os avisos simulados do sino (Desenho V3, p. 20; D18, V-25 e D29; motor2, PR F2). */
import { describe, expect, it } from 'vitest';

import { avisosDaDemonstracao, avisosDoPerfil, GATILHOS, type Gatilho } from '../avisos';
import { ACOES_DO_PLANO } from '../coordenador';
import { avaliarMunicipio, gerarDadosSemaforo, HISTORIAS_SEMAFORO, type DadosSemaforo } from '../dados';
import { coordenadorDaDemonstracao } from '../listaDeTarefas';

const DADOS = gerarDadosSemaforo();
const avisos = (d: DadosSemaforo = DADOS) => avisosDaDemonstracao(d, d.municipios.map((m) => avaliarMunicipio(d, m.id)));
const doGatilho = (g: Gatilho, d?: DadosSemaforo) => avisos(d).filter((a) => a.gatilho === g);
const idDe = (h: { nome: string }) => DADOS.municipios.find((m) => m.nome === h.nome)!.id;

describe('avisos (d3 p20)', () => {
  it('a tabela tem as 10 situações do desenho e a "metade do ciclo" (D29), com quem recebe e quando', () => {
    expect(Object.values(GATILHOS).map((g) => g.situacao)).toEqual([
      'Município passa a vermelho',
      'Ocorrência registrada',
      'Prazo de resposta à cor vencendo ou vencido',
      'Pesquisa sem resposta',
      'Relatório do ciclo não enviado',
      'Ação do Plano de Ação vencendo ou atrasada',
      'Prévia do Indicador 3 abaixo de 90%',
      'Fim do ciclo se aproximando',
      'Metade do ciclo',
      'Município novo na carteira',
      'Reunião de escuta fora do período',
    ]);
    expect(GATILHOS.relatorio).toMatchObject({ quem: 'Coordenador e gestora pedagógica', tecnico: 'Job diário (6º dia útil após o fim do ciclo)' });
  });

  it('em 07/12: os vermelhos de Ibaretama e Horizonte, a reunião que vence hoje, a metade do ciclo e as ações da véspera, do mais novo ao mais antigo', () => {
    const lista = avisos();
    expect(lista.map((a) => a.data)).toEqual([...lista.map((a) => a.data)].sort().reverse());
    const horizonte = idDe(HISTORIAS_SEMAFORO.vermelho_prazo_hoje);
    expect(doGatilho('vermelho')).toEqual([
      expect.objectContaining({ municipio: idDe(HISTORIAS_SEMAFORO.vermelho_aguarda_comite), data: '2026-12-03', texto: 'Ibaretama-CE: Vermelho provisório desde 03/12: aguarda o Comitê.' }),
      expect.objectContaining({
        municipio: horizonte,
        data: '2026-11-30',
        texto: 'Horizonte-CE passou a vermelho em 30/11.',
        // B3: a Diretoria segue a Líder do NFP (decisão de 04/12).
        destinatarios: ['gestora_referencia', 'pedagogica', 'spe', 'lider', 'diretoria'],
      }),
    ]);
    // Um dia antes e no vencimento, ao responsável e à SPE: a reunião com a Secretaria é das duas gestoras.
    expect(doGatilho('prazo_da_cor').find((a) => a.municipio === horizonte)).toMatchObject({
      texto: 'Reunião com a Secretaria de Horizonte-CE vence hoje.',
      destinatarios: ['gestora_referencia', 'pedagogica', 'spe'],
    });
    // D29: o dia 38 do Ciclo 4 · 2026 (de 20/10) é 26/11.
    expect(doGatilho('metade_do_ciclo')).toEqual([expect.objectContaining({ data: '2026-11-26', destinatarios: ['coordenador'] })]);
    // F-7: na véspera e no vencimento, ao coordenador (e ao formador, na formação e no acompanhamento).
    const acoes = doGatilho('acao');
    expect(acoes.length).toBeGreaterThan(0);
    for (const a of acoes) expect(a.texto).toMatch(/(vence (hoje|em 08\/12)|está atrasada) \(coordenador: [^)]+\)\.$/);
    // O momento reservado é confidencial: não vira aviso.
    expect(avisos().some((a) => a.texto.includes('momento reservado'))).toBe(false);
  });

  it('ocorrência registrada na hora e o lembrete quando ninguém trata em 48 h (job de hora em hora)', () => {
    const candeias = idDe(HISTORIAS_SEMAFORO.ocorrencia_a_tratar);
    // 07/12 às 9h: a de Candeias (06/12, 2h) tem 31 h.
    expect(doGatilho('ocorrencia').filter((a) => a.municipio === candeias).map((a) => a.id)).toEqual([expect.stringMatching(/^ocorrencia-\d+$/)]);
    const amanha = { ...DADOS, data_referencia: '2026-12-08' };
    expect(doGatilho('ocorrencia', amanha).find((a) => a.id.startsWith('ocorrencia-48h'))).toMatchObject({
      municipio: candeias,
      texto: 'Ocorrência de Candeias-BA sem tratamento há mais de 48 h.',
      destinatarios: ['gestora_referencia'],
    });
  });

  it('pesquisa sem resposta nos dias 5 e 10 corridos depois do envio (01/12 → 06/12 e 11/12), à gestora de referência', () => {
    const jequie = idDe(HISTORIAS_SEMAFORO.sem_resposta_dois_ciclos);
    expect(doGatilho('pesquisa', { ...DADOS, data_referencia: '2026-12-05' }).filter((a) => a.municipio === jequie)).toEqual([]);
    expect(doGatilho('pesquisa').find((a) => a.municipio === jequie)).toMatchObject({
      data: '2026-12-06',
      texto: 'Jequié-BA ainda não respondeu a pesquisa do ciclo (dia 5 de 10).',
      destinatarios: ['gestora_referencia'],
    });
    expect(doGatilho('pesquisa', { ...DADOS, data_referencia: '2026-12-11' }).filter((a) => a.municipio === jequie).map((a) => a.data)).toEqual([
      '2026-12-11',
      '2026-12-06',
    ]);
  });

  it('fim do ciclo em 5 dias (28/12) ao coordenador', () => {
    expect(doGatilho('fim_do_ciclo', { ...DADOS, data_referencia: '2026-12-28' })).toEqual([
      expect.objectContaining({ data: '2026-12-28', texto: 'Faltam 5 dias para o fim do ciclo (02/01).', destinatarios: ['coordenador'] }),
    ]);
  });

  it('por perfil: a gestora de referência recebe só a carteira dela; o Relacionamento, nenhum da tabela', () => {
    const lista = avisos();
    const horizonte = DADOS.municipios.find((m) => m.id === idDe(HISTORIAS_SEMAFORO.vermelho_prazo_hoje))!;
    const carteira = new Set(DADOS.municipios.filter((m) => m.gestora_referencia === horizonte.gestora_referencia).map((m) => m.id));
    const daGestora = avisosDoPerfil(lista, 'gestora_referencia', carteira);
    expect(daGestora.length).toBeGreaterThan(0);
    expect(daGestora.every((a) => a.municipio === undefined || carteira.has(a.municipio))).toBe(true);
    expect(avisosDoPerfil(lista, 'relacionamento')).toEqual([]);
    expect(avisosDoPerfil(lista, 'spe').every((a) => a.destinatarios.includes('spe'))).toBe(true);
  });

  it('o coordenador recebe só os avisos dele e dos municípios dele, com a ação pelo nome e sem o próprio nome (d3 p20, i4 p09)', () => {
    const lista = avisos();
    const eu = coordenadorDaDemonstracao(DADOS);
    const meus = new Set(DADOS.municipios.filter((m) => m.projetos.some((p) => p.coordenador === eu)).map((m) => m.id));
    // Há avisos de ação de outros coordenadores, e nenhum chega a ele.
    expect(lista.some((a) => a.gatilho === 'acao' && a.coordenador !== eu)).toBe(true);
    const doCoordenador = avisosDoPerfil(lista, 'coordenador', meus, eu);
    expect(doCoordenador.length).toBeGreaterThan(0);
    expect(doCoordenador.every((a) => a.coordenador === undefined || a.coordenador === eu)).toBe(true);
    expect(doCoordenador.every((a) => a.municipio === undefined || meus.has(a.municipio))).toBe(true);
    const nomeDele = DADOS.coordenadores.find((c) => c.id === eu)!.nome;
    expect(doCoordenador.some((a) => a.texto.includes(nomeDele))).toBe(false);
    // A ação pelo nome do catálogo, e não "Ação 32".
    const acao = lista.find((a) => a.gatilho === 'acao')!;
    const nomeDaAcao = ACOES_DO_PLANO[DADOS.acoes_plano.find((x) => `acao-${x.id}` === acao.id)!.acao]!.nome;
    expect(acao.texto.startsWith(nomeDaAcao)).toBe(true);
    expect(lista.some((a) => /^Ação \d+ /.test(a.texto))).toBe(false);
  });

  it('B8: a ação vencida na sexta sai como atrasada no sábado, em dia corrido, ao coordenador e à gestora pedagógica (d3 p20)', () => {
    // 04/12/2026 é sexta; 05/12, sábado.
    const a = { ...DADOS.acoes_plano[0]!, prazo: '2026-12-04', reprogramada_para: undefined, situacao: 'atrasada' as const };
    const sabado = { ...DADOS, data_referencia: '2026-12-05', acoes_plano: [a] };
    expect(doGatilho('acao', sabado)).toEqual([
      expect.objectContaining({ id: `acao-${a.id}`, texto: expect.stringMatching(/está atrasada/), destinatarios: expect.arrayContaining(['coordenador', 'pedagogica']) }),
    ]);
    // Na sexta, ainda não; na segunda, o sino guarda o aviso de sábado (a mesma data), sem outro.
    expect(doGatilho('acao', { ...sabado, data_referencia: '2026-12-04' }).map((x) => x.texto)).toEqual([expect.stringMatching(/vence hoje/)]);
    expect(doGatilho('acao', { ...DADOS, acoes_plano: [a] })).toEqual([expect.objectContaining({ id: `acao-${a.id}`, data: '2026-12-05' })]);
  });

  it('na demonstração, o coordenador tem um feedback atrasado no sino, e a gestora pedagógica também o recebe (i4 p09)', () => {
    const lista = avisos();
    const eu = coordenadorDaDemonstracao(DADOS);
    const meus = new Set(DADOS.municipios.filter((m) => m.projetos.some((p) => p.coordenador === eu)).map((m) => m.id));
    const atrasadas = avisosDoPerfil(lista, 'coordenador', meus, eu).filter((a) => a.gatilho === 'acao' && /está atrasada/.test(a.texto));
    // B8: o aviso de atrasada sai no dia seguinte ao prazo (dia corrido) e fica no sino as duas semanas: o feedback da
    // véspera útil (sexta, 04/12) foi avisado no sábado, 05/12.
    expect(atrasadas.some((a) => a.data === '2026-12-05' && a.texto.startsWith('Feedback'))).toBe(true);
    const daPedagogica = avisosDoPerfil(lista, 'pedagogica').map((a) => a.id);
    for (const a of atrasadas) expect(daPedagogica).toContain(a.id);
  });

  it('B8: o prazo de 48 h que vence no domingo 13/12 às 9h é avisado no sábado 12/12, a véspera em dia corrido', () => {
    const t = DADOS.tarefas.find((x) => x.concluida_em === null && x.encerramento === null)!;
    const tarefas = [{ ...t, prazo_em: '2026-12-13T09:00' }];
    expect(doGatilho('prazo_da_cor', { ...DADOS, data_referencia: '2026-12-12', tarefas }).map((a) => a.texto)).toEqual([expect.stringMatching(/vence em 13\/12\.$/)]);
    expect(doGatilho('prazo_da_cor', { ...DADOS, data_referencia: '2026-12-11', tarefas })).toEqual([]);
    // Numa sexta (11/12), a tarefa de segunda (14/12) ainda não avisa.
    expect(doGatilho('prazo_da_cor', { ...DADOS, data_referencia: '2026-12-11', tarefas: [{ ...t, prazo_em: '2026-12-14' }] })).toEqual([]);
  });
});
