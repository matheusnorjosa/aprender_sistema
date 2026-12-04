/** Os avisos simulados do sino (Desenho V3, p. 20; D18, V-25 e D29; motor2, PR F2). */
import { describe, expect, it } from 'vitest';

import { avisosDaDemonstracao, avisosDoPerfil, GATILHOS, type Gatilho } from '../avisos';
import { ACOES_DO_PLANO } from '../coordenador';
import { avaliarMunicipio, gerarDadosSemaforo, HISTORIAS_SEMAFORO, type DadosSemaforo } from '../dados';
import { PARAMETROS_PADRAO } from '../parametros';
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
      expect.objectContaining({ municipio: horizonte, data: '2026-11-30', texto: 'Horizonte-CE passou a vermelho em 30/11.', destinatarios: ['gestora_referencia', 'pedagogica', 'spe', 'lider'] }),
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

  it('pesquisa sem resposta no dia 5 depois do envio (01/12 → 08/12), à gestora de referência', () => {
    const jequie = idDe(HISTORIAS_SEMAFORO.sem_resposta_dois_ciclos);
    expect(doGatilho('pesquisa')).toEqual([]);
    expect(doGatilho('pesquisa', { ...DADOS, data_referencia: '2026-12-08' }).find((a) => a.municipio === jequie)).toMatchObject({
      texto: 'Jequié-BA ainda não respondeu a pesquisa do ciclo (dia 5 de 10).',
      destinatarios: ['gestora_referencia'],
    });
  });

  it('município novo: o prazo do 1º contato é o da Tela 11, o mesmo da Tela 7.0', () => {
    const p = { ...PARAMETROS_PADRAO, dias_uteis_primeiro_contato_sme: 3 };
    // No dia seguinte ao informado (23/11), o aviso está no sino.
    const d = { ...DADOS, data_referencia: '2026-11-24' };
    const novo = avisosDaDemonstracao(d, d.municipios.map((m) => avaliarMunicipio(d, m.id)), p).find((a) => a.gatilho === 'municipio_novo')!;
    // Informado em 23/11 (segunda-feira): 3 dias úteis dão 26/11, e não o 30/11 do padrão (5).
    expect(novo.texto).toMatch(/1º contato com a SME até 26\/11/);
    expect(novo.textoDoCoordenador).toMatch(/1º contato com a SME até 26\/11/);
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

  it('ação atrasada: na segunda, sai a que venceu na sexta, ao coordenador e à gestora pedagógica (d3 p20)', () => {
    // 07/12/2026 é segunda; nenhuma ação vence no domingo, e a da sexta (04/12) seria esquecida.
    const a = { ...DADOS.acoes_plano[0]!, prazo: '2026-12-04', reprogramada_para: undefined, situacao: 'atrasada' as const };
    const dados = { ...DADOS, acoes_plano: [a] };
    expect(doGatilho('acao', dados)).toEqual([
      expect.objectContaining({ id: `acao-${a.id}`, texto: expect.stringMatching(/está atrasada/), destinatarios: expect.arrayContaining(['coordenador', 'pedagogica']) }),
    ]);
    // A de quinta (03/12) já foi avisada na sexta: não repete na segunda.
    expect(doGatilho('acao', { ...dados, acoes_plano: [{ ...a, prazo: '2026-12-03' }] })).toEqual([]);
  });

  it('na demonstração, o coordenador tem um feedback atrasado no sino, e a gestora pedagógica também o recebe (i4 p09)', () => {
    const lista = avisos();
    const eu = coordenadorDaDemonstracao(DADOS);
    const meus = new Set(DADOS.municipios.filter((m) => m.projetos.some((p) => p.coordenador === eu)).map((m) => m.id));
    const atrasadas = avisosDoPerfil(lista, 'coordenador', meus, eu).filter((a) => a.gatilho === 'acao' && /está atrasada/.test(a.texto));
    expect(atrasadas).toHaveLength(1);
    expect(avisosDoPerfil(lista, 'pedagogica').map((a) => a.id)).toContain(atrasadas[0]!.id);
  });

  it('o prazo de 48 h que vence no domingo é avisado na sexta, a véspera útil', () => {
    const t = DADOS.tarefas.find((x) => x.concluida_em === null && x.encerramento === null)!;
    // 11/12/2026 é sexta; o prazo, domingo 13/12 às 9h.
    const dados = { ...DADOS, data_referencia: '2026-12-11', tarefas: [{ ...t, prazo_em: '2026-12-13T09:00' }] };
    expect(doGatilho('prazo_da_cor', dados).map((a) => a.texto)).toEqual([expect.stringMatching(/vence em 13\/12\.$/)]);
  });
});
