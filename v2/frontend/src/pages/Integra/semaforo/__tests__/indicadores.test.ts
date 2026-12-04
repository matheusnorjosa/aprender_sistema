/**
 * PR C do plano (motor1): os 5 indicadores como no Desenho V3 (p. 9 a 11, 21 e 23). O I3 conta os registros do
 * coordenador pela data dentro do ciclo, vale o confirmado na escuta e fica "pendente" até o 5º dia útil depois do fim;
 * o I4 conta os 3 meses até o fim do ciclo, de todas as origens; o I5 fica sem dado antes do envio da pesquisa.
 */
import { describe, expect, it } from 'vitest';
import { periodoDoCiclo } from '../calendario';
import { cronogramaDoMunicipio, previaDoIndicador3, relatadoAteAReuniao } from '../coordenador';
import { prazoDaPesquisaNoMunicipio, valoresDoCiclo, type ColetasSemaforo, type MunicipioSemaforo, type ReuniaoEscuta } from '../dados';
import { avaliarIndicadores, ocorrenciasNaJanela } from '../regras';
import type { AcaoPlano, CartaoEtapas, Ocorrencia, RegistroAtividade, RelatorioCiclo, RespostaPesquisa } from '../tipos';

const C3 = '2026.3'; // de 06/08 a 19/10/2026; relatório do ciclo até 26/10
const DEPOIS_DO_PRAZO = '2026-10-27';

const m: MunicipioSemaforo = {
  id: 7,
  nome: 'Teste',
  uf: 'CE',
  coordenador: 101,
  gestora_referencia: 1,
  projetos: [
    { id: 1, nome: 'NOVO LENDO', coordenador: 101, articulador: 'Articulador(a) A' },
    { id: 2, nome: 'TEMA', coordenador: 102, articulador: 'Articulador(a) B' },
  ],
};

let id = 0;
const acao = (coordenador: number, numero: number, data: string, extra: Partial<AcaoPlano> = {}): AcaoPlano => ({
  id: ++id,
  municipio: 7,
  coordenador,
  acao: numero,
  familia: [12, 13, 14, 19, 20, 21].includes(numero) ? 'C' : 'A',
  data_planejada: data,
  prazo: data,
  situacao: 'no_prazo',
  ...extra,
});
const formacao = (a: AcaoPlano, data = a.data_planejada): RegistroAtividade => ({
  id: a.id,
  acao_plano: a.id,
  municipio: a.municipio,
  coordenador: a.coordenador,
  acao: a.acao,
  familia: 'A',
  data,
  modalidade: 'presencial',
  conduzido_por: 'formador',
  inscritos: 30,
  presentes: 27,
  evidencia: 'foto da lista',
  houve_ocorrencia: false,
});
const visita = (a: AcaoPlano, data: string | null = a.data_planejada): CartaoEtapas => ({
  id: a.id,
  acao_plano: a.id,
  municipio: a.municipio,
  coordenador: a.coordenador,
  familia: 'C',
  etapas: [
    { etapa: 1, acao: a.acao, responsavel: 'coordenador', data, arquivo: null },
    { etapa: 2, acao: a.acao + 1, responsavel: 'formador', data: null, arquivo: null },
    { etapa: 3, acao: a.acao + 2, responsavel: 'coordenador', data: null, arquivo: null },
  ],
});
const enviado = (coordenador: number, enviado_em = '2026-10-23'): RelatorioCiclo => ({
  id: coordenador,
  coordenador,
  municipio: 7,
  ciclo: C3,
  montado_em: '2026-10-19',
  formacoes_previstas: 0,
  formacoes_realizadas: 0,
  visitas_previstas: 0,
  visitas_realizadas: 0,
  frequencia: null,
  avaliacoes: 0,
  ocorrencias: { leves: 0, reclamacoes: 0 },
  justificativas: [],
  situacao: 'enviado',
  enviado_em,
});

// O coordenador 101: 5ª e 6ª formações e o 2º acompanhamento (visita, 12/19, mais a compilação, 20, que não conta). O
// 102: a 5ª formação e a atividade de estudo (31, conta como formação), que não aconteceu.
const quinta101 = acao(101, 22, '2026-08-17');
const sexta101 = acao(101, 27, '2026-09-21');
const visita101 = acao(101, 19, '2026-09-01');
const compilacao101 = acao(101, 20, '2026-09-22');
const quinta102 = acao(102, 22, '2026-08-20');
const estudo102 = acao(102, 31, '2026-10-05');
const acoes = [quinta101, sexta101, visita101, compilacao101, quinta102, estudo102];

function coletas(extra: Partial<ColetasSemaforo> = {}): ColetasSemaforo {
  return {
    ciclos: ['2026.2', C3],
    municipios: [m],
    respostas: [],
    // O link de cada ciclo saiu no dia registrado pela gestora (B1b).
    envios: [
      { municipio: 7, ciclo: '2026.2', articulador: 'Articulador(a) A', enviado_em: '2026-05-25', registrado_por: 1 },
      { municipio: 7, ciclo: C3, articulador: 'Articulador(a) A', enviado_em: '2026-09-17', registrado_por: 1 },
    ],
    ocorrencias: [],
    acoes_plano: acoes,
    registros: [formacao(quinta101), formacao(sexta101), formacao(quinta102)],
    cartoes: [visita(visita101)],
    relatorios_ciclo: [enviado(101), enviado(102)],
    ...extra,
  };
}

describe('I3 · cronograma cumprido pelos registros do coordenador (d3 p10)', () => {
  it('formações (A, com a 31) + visitas (só 12 e 19) realizadas ÷ previstas, somando os coordenadores: 4 de 5 = 80%', () => {
    const v = valoresDoCiclo(coletas(), 7, C3, DEPOIS_DO_PRAZO);
    expect(v.cronograma).toBe(80);
    expect(v.cronograma_pendente).toBeUndefined();
    expect(avaliarIndicadores(v).find((x) => x.indicador === 'cronograma')).toMatchObject({ cor: 'amarelo', texto: '80,00%' });
  });

  it('a visita conta pela etapa 1 do cartão C; sem a visita feita, 3 de 5', () => {
    expect(valoresDoCiclo(coletas({ cartoes: [visita(visita101, null)] }), 7, C3, DEPOIS_DO_PRAZO).cronograma).toBe(60);
  });

  it('nada previsto no ciclo: sem dado, e não pendente', () => {
    const v = valoresDoCiclo(coletas({ acoes_plano: [] }), 7, C3, '2026-09-01');
    expect([v.cronograma, v.cronograma_pendente]).toEqual([null, undefined]);
  });

  it('"pendente" durante o ciclo e até o 5º dia útil depois do fim, enquanto falta um relatório do ciclo; fora da regra', () => {
    const semUm = coletas({ relatorios_ciclo: [enviado(101)] });
    expect(periodoDoCiclo(C3).prazo_relatorio).toBe('2026-10-26');
    // Durante o ciclo, mesmo com todos os relatórios (que só existem depois do fim).
    expect(valoresDoCiclo(coletas(), 7, C3, '2026-10-19').cronograma_pendente).toBe(true);
    expect(valoresDoCiclo(semUm, 7, C3, '2026-10-26').cronograma_pendente).toBe(true);
    // Todos enviados antes do prazo: já vale.
    expect(valoresDoCiclo(coletas(), 7, C3, '2026-10-23').cronograma_pendente).toBeUndefined();
    // Passado o prazo, vale com o que foi registrado, mesmo sem o relatório.
    expect(valoresDoCiclo(semUm, 7, C3, DEPOIS_DO_PRAZO)).toMatchObject({ cronograma: 80 });
    // Pendente fica fora da regra, como o sem dado, e a tela escreve "Pendente".
    const pendente = valoresDoCiclo(semUm, 7, C3, '2026-10-20');
    expect(avaliarIndicadores(pendente).find((a) => a.indicador === 'cronograma')).toEqual({ indicador: 'cronograma', cor: 'sem_dado', texto: 'Pendente', pendente: true });
  });

  it('vale o confirmado na escuta; as previstas para depois dela entram pelos registros', () => {
    const escuta: ReuniaoEscuta = {
      id: 1,
      municipio: 7,
      data: '2026-09-10',
      periodicidade: 'semestral',
      ata_em: '2026-09-11',
      cronograma_confirmado: true,
      encaminhamentos: '',
      // Até 10/09: o município confirmou 2 formações (das 2 previstas) e corrigiu a visita para não realizada.
      cronograma: { formacoes_previstas: 2, formacoes_realizadas: 2, visitas_previstas: 1, visitas_realizadas: 0 },
    };
    const c = coletas({ reunioes: [escuta] });
    // Confirmado (2 de 3) + depois da escuta: a 6ª formação de 101 (feita) e a 31 de 102 (não feita): 3 de 5.
    expect(cronogramaDoMunicipio(c, 7, C3, DEPOIS_DO_PRAZO)).toEqual({ valor: 60, pendente: false, origem: 'confirmado_na_escuta' });
    // A ata registrada depois da data da conta ainda não vale.
    expect(cronogramaDoMunicipio(c, 7, C3, '2026-09-10').origem).toBe('registros');
    // Desenho da Tela 2 (i4 p03): com a escuta confirmada, o ciclo aberto mostra o valor confirmado, sem "Pendente". Depois
    // dela entram só as previstas até a data da conta: em 20/09, a 6ª formação de 101 (21/09) ainda não venceu (2 de 3).
    const aberto = cronogramaDoMunicipio(c, 7, C3, '2026-09-20');
    expect(aberto).toMatchObject({ pendente: false, origem: 'confirmado_na_escuta' });
    expect(aberto.valor).toBeCloseTo((2 / 3) * 100, 5);
    // Fechado o ciclo, antes do prazo do relatório: o confirmado com todas as previstas, também sem "Pendente".
    expect(cronogramaDoMunicipio(c, 7, C3, '2026-10-20')).toEqual({ valor: 60, pendente: false, origem: 'confirmado_na_escuta' });
  });

  it('Tela 9 (Z5): o relatado é o que os registros trazem até a reunião; confirmado sem correção, o I3 não muda', () => {
    const c = coletas();
    // Até 10/09: a 5ª formação dos dois (17/08 e 20/08, feitas) e a visita de 101 (01/09, feita).
    const relatado = relatadoAteAReuniao(c, 7, C3, '2026-09-10');
    expect(relatado).toEqual({ formacoes_previstas: 2, formacoes_realizadas: 2, visitas_previstas: 1, visitas_realizadas: 1 });
    const escuta: ReuniaoEscuta = {
      id: 1,
      municipio: 7,
      data: '2026-09-10',
      periodicidade: 'semestral',
      ata_em: '2026-09-11',
      cronograma_confirmado: true,
      encaminhamentos: '',
      cronograma: relatado,
    };
    // As previstas depois da reunião não entram duas vezes: 4 de 5, como pelos registros.
    expect(cronogramaDoMunicipio(coletas({ reunioes: [escuta] }), 7, C3, DEPOIS_DO_PRAZO)).toEqual({ valor: 80, pendente: false, origem: 'confirmado_na_escuta' });
  });

  it('pela data dentro do ciclo: a formação feita depois do fim do ciclo não conta nele', () => {
    const tarde = coletas({ registros: [formacao(quinta101), formacao(sexta101), formacao(quinta102), formacao(estudo102, '2026-10-21')] });
    expect(valoresDoCiclo(tarde, 7, C3, DEPOIS_DO_PRAZO).cronograma).toBe(80);
  });

  it('pela data dentro do ciclo: a formação prevista no ciclo e feita antes do começo dele não conta nele', () => {
    // O Ciclo 3 · 2026 começa em 06/08; feita em 05/08, a formação é do Ciclo 2.
    const cedo = coletas({ registros: [formacao(quinta101), formacao(sexta101), formacao(quinta102), formacao(estudo102, '2026-08-05')] });
    expect(valoresDoCiclo(cedo, 7, C3, DEPOIS_DO_PRAZO).cronograma).toBe(80);
    const noPrimeiroDia = coletas({ registros: [formacao(quinta101), formacao(sexta101), formacao(quinta102), formacao(estudo102, '2026-08-06')] });
    expect(valoresDoCiclo(noPrimeiroDia, 7, C3, DEPOIS_DO_PRAZO).cronograma).toBe(100);
  });

  it('d3 p23, "atividade reprogramada para o ciclo seguinte" (D24): conta como não realizada no ciclo e entra como prevista no seguinte', () => {
    const reprogramada = { ...estudo102, reprogramada_para: '2026-11-03' };
    const c = coletas({
      acoes_plano: [quinta101, sexta101, visita101, compilacao101, quinta102, reprogramada],
      registros: [formacao(quinta101), formacao(sexta101), formacao(quinta102), formacao(reprogramada, '2026-11-03')],
      relatorios_ciclo: [enviado(101), enviado(102)],
    });
    expect(valoresDoCiclo(c, 7, C3, DEPOIS_DO_PRAZO).cronograma).toBe(80);
    // No Ciclo 4, ela é a única prevista do município, e foi feita: 1 de 1.
    expect(previaDoIndicador3(c, '2026.4', '2026-12-07', { municipio: 7 })).toMatchObject({ formacoes_previstas: 1, formacoes_realizadas: 1, percentual: 100 });
  });
});

describe('prévia do I3, "se o ciclo fechasse hoje" (d3 p10; 7.1 Z2 e cartão 2 da Tela 6)', () => {
  it('feitas até hoje ÷ previstas no ciclo inteiro, por município e por coordenador, com o que falta', () => {
    const c = coletas();
    // Em 25/08: só as duas 5ª formações (17 e 20/08) estão feitas, de 5 previstas.
    const municipio = previaDoIndicador3(c, C3, '2026-08-25', { municipio: 7 });
    expect([municipio.percentual, municipio.faltam.map((a) => a.acao)]).toEqual([40, [27, 19, 31]]);
    expect(previaDoIndicador3(c, C3, '2026-08-25', { coordenador: 102 }).percentual).toBe(50);
    expect(previaDoIndicador3(c, C3, '2026-08-25', { municipio: 7, coordenador: 101 }).percentual).toBeCloseTo(33.33, 2);
  });

  it('recalculada a cada registro', () => {
    const antes = previaDoIndicador3(coletas(), C3, '2026-10-10', { coordenador: 102 });
    const depois = previaDoIndicador3(
      coletas({ registros: [formacao(quinta101), formacao(sexta101), formacao(quinta102), formacao(estudo102, '2026-10-06')] }),
      C3,
      '2026-10-10',
      { coordenador: 102 },
    );
    expect([antes.percentual, depois.percentual]).toEqual([50, 100]);
  });
});

describe('I4 · ocorrências nos 3 meses até o fim do ciclo (d3 p10 e p11)', () => {
  const ocorrencia = (data: string, origem: Ocorrencia['origem'], tipo: Ocorrencia['tipo'] = 'leve'): Ocorrencia => ({
    id: ++id,
    municipio: 7,
    data,
    registrada_em: `${data}T10:00:00-03:00`,
    respondida_em: null,
    origem,
    tipo,
  });

  it('a janela vai de "fim − 3 meses" (exclusive) até o fim; no ciclo aberto, até a data da conta', () => {
    const lista = [ocorrencia('2026-07-19', 'fluxo_unico'), ocorrencia('2026-07-20', 'fluxo_unico'), ocorrencia('2026-10-19', 'fluxo_unico'), ocorrencia('2026-10-20', 'fluxo_unico')];
    expect(ocorrenciasNaJanela(lista, '2026-10-19', DEPOIS_DO_PRAZO).map((o) => o.data)).toEqual(['2026-07-20', '2026-10-19']);
    expect(ocorrenciasNaJanela(lista, '2026-10-19', '2026-08-01').map((o) => o.data)).toEqual(['2026-07-20']);
  });

  it('todas as origens, inclusive a ficha do coordenador (F-6), pelo tipo em vigor (o revisado)', () => {
    const lista = [ocorrencia('2026-09-01', 'reuniao_escuta'), ocorrencia('2026-09-02', 'momento_reservado'), ocorrencia('2026-09-03', 'ficha_coordenador', 'reclamacao')];
    expect(valoresDoCiclo(coletas({ ocorrencias: lista }), 7, C3, DEPOIS_DO_PRAZO).ocorrencias).toEqual({ leves: 2, reclamacoes: 1 });
  });

  it('a ocorrência de outro ano dentro da janela conta (não zera mais em janeiro)', () => {
    const virada = [ocorrencia('2026-12-20', 'fluxo_unico')];
    // Ciclo 4 de 2026 termina em 02/01/2027.
    expect(valoresDoCiclo(coletas({ ocorrencias: virada }), 7, '2026.4', '2027-01-20').ocorrencias).toEqual({ leves: 1, reclamacoes: 0 });
  });
});

describe('I5 · resposta à pesquisa (d3 p10)', () => {
  const resposta = (ciclo: string, respondida_em: string, no_prazo = true): RespostaPesquisa => ({
    id: ++id,
    municipio: 7,
    ciclo,
    respondida_em,
    no_prazo,
    funcao_respondente: 'Secretário(a)',
    identificacao: null,
    itens: [4, 4, 4, 4, 4, 4],
    nps: 10,
    comentario: '',
  });

  it('sem dado antes de a gestora mandar o link; depois, respondeu se ao menos um articulador respondeu no prazo', () => {
    expect(prazoDaPesquisaNoMunicipio(coletas(), 7, C3)).toBe('2026-09-27');
    const c = coletas({ respostas: [resposta('2026.2', '2026-07-10'), resposta(C3, '2026-09-20', false), resposta(C3, '2026-09-25')] });
    expect(valoresDoCiclo(c, 7, C3, '2026-09-16').resposta_pesquisa.ciclo_atual).toBeNull();
    // Enviada e ainda no prazo, sem resposta: ainda não se sabe, e o I5 fica "pendente" (não "sem dado").
    expect(valoresDoCiclo(coletas(), 7, C3, '2026-09-20').resposta_pesquisa.ciclo_atual).toBeNull();
    expect(avaliarIndicadores(valoresDoCiclo(coletas(), 7, C3, '2026-09-20'))[4]).toMatchObject({ cor: 'sem_dado', pendente: true });
    expect(avaliarIndicadores(valoresDoCiclo(coletas(), 7, C3, '2026-09-16'))[4]).toEqual({ indicador: 'resposta_pesquisa', cor: 'sem_dado', texto: 'Sem dado' });
    expect(valoresDoCiclo(c, 7, C3, DEPOIS_DO_PRAZO).resposta_pesquisa).toEqual({ ciclo_atual: true, ciclo_anterior: true });
    // I1 e I2 só com as respostas no prazo.
    expect(valoresDoCiclo(c, 7, C3, DEPOIS_DO_PRAZO)).toMatchObject({ media_pesquisa: 4, nps: 10 });
    expect(valoresDoCiclo(coletas(), 7, C3, DEPOIS_DO_PRAZO).resposta_pesquisa).toEqual({ ciclo_atual: false, ciclo_anterior: false });
  });
});
