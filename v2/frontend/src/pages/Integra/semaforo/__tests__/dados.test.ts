/**
 * Dados simulados do Semáforo: determinísticos, sobre os municípios reais do relatório de deslocamento,
 * com as pessoas fictícias do ICA, e com a história pronta da demonstração de 07/12/2026:
 * um vermelho com prazo vencendo hoje, um em recuperação, um que não respondeu a pesquisa em dois
 * ciclos, uma cor que o Comitê alterou com justificativa, um município em que pesquisa e ocorrências divergem e um
 * amarelo com o contato vencido e uma ocorrência sem resposta.
 */
import { describe, expect, it } from 'vitest';
import { contarNomesReais, guardaDeNomesReaisAtiva } from '../../__tests__/nomesReais';
import { DESLOCAMENTO_MUNICIPIOS } from '../../dados/deslocamento';
import { gerarDadosSimulados } from '../../dados/gerador';
import {
  CICLO_ATUAL_SEMAFORO,
  DATA_REFERENCIA_SEMAFORO,
  DEMONSTRACAO_DO_COORDENADOR,
  FUNCOES_RESPONDENTE,
  HISTORIA_DO_COORDENADOR,
  HISTORIA_DOS_RELATORIOS,
  HISTORIAS_SEMAFORO,
  aplicarVermelhoAutomatico,
  avaliarMunicipio,
  CICLOS_POR_ANO,
  DIAS_DO_CICLO,
  cicloAnterior,
  cicloDaData,
  convergencia,
  datasDoCiclo,
  doSistema,
  envioDaPesquisa,
  gerarDadosSemaforo,
  momentosReservados,
  nomeDoCiclo,
  periodoDoCiclo,
  prazoDaPesquisaNoMunicipio,
  tarefasDepoisDaPublicacao,
  valoresDoCiclo,
  type ColetasSemaforo,
  type DadosSemaforo,
  type MunicipioSemaforo,
  type ReuniaoEscuta,
} from '../dados';
import {
  avaliarIndicadores,
  classificar,
  criarTarefas,
  estadoDaTarefa,
  horasEntre,
  reuniaoEmDia,
  situacaoDaReuniao,
  somarDiasUteis,
  tarefaAberta,
  tempoDeResposta,
  validarDecisao,
} from '../regras';
import { nomeDoMunicipio } from '../componentes/corEAlerta';
import { cronogramaDoMunicipio, feitaEm } from '../coordenador';
import { PARAMETROS_PADRAO } from '../parametros';
import { somarDiasUteisComFeriados } from '../feriados';
import { tarefasDaGestora } from '../listaDeTarefas';
import { coordenadorDaDemonstracao } from '../cicloDoCoordenador';
import { atividadesARegistrar } from '../registroDoCoordenador';
import type { DecisaoComite, EnvioPesquisa, RespostaPesquisa } from '../tipos';

const dados = gerarDadosSemaforo();
const ica = gerarDadosSimulados();
const REF = DATA_REFERENCIA_SEMAFORO;
const DATA = /^\d{4}-\d{2}-\d{2}$/;
const DATA_HORA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00-03:00$/;

function municipio(h: { nome: string; uf: string }) {
  const m = dados.municipios.find((x) => x.nome === h.nome && x.uf === h.uf);
  if (!m) throw new Error(`fora da lista: ${h.nome}-${h.uf}`);
  return m;
}

const situacoes = dados.municipios.map((m) => avaliarMunicipio(dados, m.id));

describe('B2: 4 ciclos de 75 dias por ano, numa tabela de calendário', () => {
  it('D30: o calendário de exemplo de 2026 (C1 09/03, C2 23/05, C3 06/08, C4 20/10), 75 dias cada', () => {
    const datas = ['2026.1', '2026.2', '2026.3', '2026.4'].map((c) => [periodoDoCiclo(c).inicio, periodoDoCiclo(c).fim]);
    expect(datas).toEqual([
      ['2026-03-09', '2026-05-22'],
      ['2026-05-23', '2026-08-05'],
      ['2026-08-06', '2026-10-19'],
      ['2026-10-20', '2027-01-02'],
    ]);
    for (const [inicio, fim] of datas) expect((Date.parse(fim!) - Date.parse(inicio!)) / 86_400_000 + 1).toBe(DIAS_DO_CICLO);
    expect([CICLOS_POR_ANO, DIAS_DO_CICLO]).toEqual([4, 75]);
  });

  it('o ciclo atual: envio da pesquisa previsto no início (d3 p14) e relatório do ciclo no 5º dia útil depois do fim', () => {
    // O prazo da resposta é de cada município, 10 dias depois do envio dele (B1b, `prazoDaPesquisaNoMunicipio`).
    expect(periodoDoCiclo('2026.4')).toEqual({
      inicio: '2026-10-20',
      fim: '2027-01-02',
      envio_previsto: '2026-10-20',
      prazo_relatorio: '2027-01-08',
      meses: ['2026-11', '2026-12'],
    });
    // i4 p09 e p11: o Ciclo 3 termina numa segunda (19/10) e o relatório vence em 26/10.
    expect(periodoDoCiclo('2026.3').prazo_relatorio).toBe('2026-10-26');
  });

  it('D31: o prazo do relatório desconta os feriados nacionais e do Ceará', () => {
    // C3 de 2025 termina em 20/10/2025 (segunda); sem feriado, o 5º dia útil é 27/10.
    expect(periodoDoCiclo('2025.3').prazo_relatorio).toBe('2025-10-27');
    // C1 de 2026 termina em 22/05/2026 (sexta): de 25 a 29/05, sem feriado.
    expect(periodoDoCiclo('2026.1').prazo_relatorio).toBe('2026-05-29');
    // Com feriado no meio: o 5º dia útil depois de 14/04/2026 pula Tiradentes (21/04).
    expect(somarDiasUteisComFeriados('2026-04-14', 5)).toBe('2026-04-22');
    // E o 07/09: a "compilação até 22/09" do desenho vira 23/09 (D31).
    expect(somarDiasUteisComFeriados('2026-09-01', 15)).toBe('2026-09-23');
  });

  it('o ciclo anterior passa de ano no Ciclo 1', () => {
    expect(cicloAnterior('2026.1')).toBe('2025.4');
    expect(cicloAnterior('2026.4')).toBe('2026.3');
  });

  it('E-5: a data fora de ciclo (de janeiro ao começo de março) vai para o ciclo seguinte', () => {
    expect(cicloDaData('2026-10-19')).toBe('2026.3');
    expect(cicloDaData('2026-10-20')).toBe('2026.4');
    // O Ciclo 4 de 2026 termina em 02/01/2027.
    expect(cicloDaData('2027-01-02')).toBe('2026.4');
    expect(cicloDaData('2027-01-03')).toBe('2027.1');
    expect(cicloDaData('2026-02-15')).toBe('2026.1');
    expect(cicloDaData('2026-03-09')).toBe('2026.1');
  });

  it('o nome do ciclo e as datas, para a tela: no ICA o mesmo formato "AAAA.N" quer dizer semestre', () => {
    expect(nomeDoCiclo('2026.4')).toBe('Ciclo 4 · 2026');
    expect(datasDoCiclo('2026.4')).toBe('20/10/2026 a 02/01/2027');
  });
});

describe('gerarDadosSemaforo', () => {
  it('é determinístico (semente fixa) e é simulado', () => {
    expect(gerarDadosSemaforo()).toEqual(dados);
    expect(dados.origem).toBe('simulado');
  });

  it('a demonstração das telas 7.0 e 7.2 (D27) não muda o sorteio: os registros fora dela e os relatórios dos ciclos fechados são os de antes', () => {
    // Somas da semente da base sem a demonstração (integra/semaforo-marco-1, com o motor1 e a história da 7.1). Canarana
    // muda pela atividade de hoje, e Campo Largo ganha o 1º contato da coordenadora da demonstração.
    const novo = municipio(DEMONSTRACAO_DO_COORDENADOR.municipio_novo).id;
    const fora = dados.registros.filter(
      (r) => r.municipio !== municipio(DEMONSTRACAO_DO_COORDENADOR.previsto_hoje).id && !(r.municipio === novo && r.familia === 'E' && r.data >= '2026-11-23'),
    );
    expect([fora.length, fora.reduce((s, r) => s + (r.inscritos ?? 0), 0), fora.reduce((s, r) => s + (r.presentes ?? 0), 0)]).toEqual([2867, 36896, 33427]);
    expect(fora.filter((r) => r.conduzido_por === 'formador')).toHaveLength(1094);
    expect(dados.relatorios_ciclo).toHaveLength(588);
    // O relatório do ciclo ainda em rascunho (`HISTORIA_DOS_RELATORIOS.atrasado`) não tem envio: soma 0.
    expect(dados.relatorios_ciclo.reduce((s, r) => s + Number((r.enviado_em ?? '').slice(8, 10)), 0)).toBe(9130);
    expect(new Set(dados.registros.map((r) => r.id)).size).toBe(dados.registros.length);
  });

  it('a 7.2 tem o que registrar nas famílias C e D, pela história da coordenadora da porta (a mesma da 7.1)', () => {
    const demo = coordenadorDaDemonstracao(dados);
    const H = HISTORIA_DO_COORDENADOR;
    const onde = (lista: ReturnType<typeof atividadesARegistrar>) => lista.map((a) => [a.cartao!.municipio, a.etapa]);
    // O coordenador: a visita atrasada do 2º acompanhamento (C) e a inserção da avaliação pelo professor(a) da rede (D, D20).
    expect(onde(atividadesARegistrar(dados, demo, 'coordenador', 'C'))).toEqual([[municipio(H.visita_atrasada).id, 0]]);
    expect(onde(atividadesARegistrar(dados, demo, 'coordenador', 'D'))).toEqual([[municipio(H.cartao_d).id, 1]]);
    // O formador: a compilação do 2º acompanhamento de Mandaguari, depois da visita feita.
    expect(onde(atividadesARegistrar(dados, demo, 'formador', 'C'))).toEqual([[municipio(H.cartao_c).id, 1]]);
    for (const a of atividadesARegistrar(dados, demo, 'coordenador')) expect(a.acao.situacao).not.toBe('concluida');
  });

  it('a "hoje" da demonstração é 07/12/2026 (segunda-feira), no ciclo 2026.4, depois de 6 ciclos de histórico', () => {
    expect(REF).toBe('2026-12-07');
    expect(new Date(`${REF}T00:00:00Z`).getUTCDay()).toBe(1);
    expect(dados.data_referencia).toBe(REF);
    expect(CICLO_ATUAL_SEMAFORO).toBe('2026.4');
    expect(dados.ciclo_atual).toBe('2026.4');
    expect(dados.ciclos).toEqual(['2025.2', '2025.3', '2025.4', '2026.1', '2026.2', '2026.3', '2026.4']);
  });

  it('municípios reais do relatório de deslocamento, sem os de ações suspensas, ids únicos', () => {
    const esperados = DESLOCAMENTO_MUNICIPIOS.filter((m) => !m.acoes_suspensas).map((m) => `${m.nome}-${m.uf}`);
    expect(dados.municipios.map((m) => `${m.nome}-${m.uf}`)).toEqual(esperados);
    expect(new Set(dados.municipios.map((m) => m.id)).size).toBe(dados.municipios.length);
  });

  it('pessoas fictícias: coordenadores e gestoras de referência são os da lista fixa do ICA', () => {
    const coordenadoresIca = new Set(ica.base.coordenadores.map((c) => `${c.id}:${c.nome}`));
    const pessoasIca = new Set(ica.pessoas.map((p) => `${p.id}:${p.nome}`));
    expect(dados.coordenadores.every((c) => coordenadoresIca.has(`${c.id}:${c.nome}`))).toBe(true);
    expect(dados.pessoas.every((p) => pessoasIca.has(`${p.id}:${p.nome}`))).toBe(true);
    const coordenadores = new Set(dados.coordenadores.map((c) => c.id));
    const pessoas = new Set(dados.pessoas.map((p) => p.id));
    for (const m of dados.municipios) {
      if (m.coordenador !== null) expect(coordenadores.has(m.coordenador)).toBe(true);
      for (const p of m.projetos) if (p.coordenador !== null) expect(coordenadores.has(p.coordenador)).toBe(true);
      expect(pessoas.has(m.gestora_referencia)).toBe(true);
    }
    // A pesquisa só identifica por função; ninguém assina com nome.
    expect(dados.respostas.every((r) => r.identificacao === null)).toBe(true);
    // V2 p. 7, "Com quem": as respostas simuladas vêm das 3 funções da pesquisa, e só delas.
    expect(new Set(dados.respostas.map((r) => r.funcao_respondente))).toEqual(new Set(FUNCOES_RESPONDENTE));
  });

  it('cadastro único com o ICA: município que está no ICA tem o mesmo id, coordenador e gestora de referência', () => {
    for (const m of dados.municipios) {
      const noIca = ica.base.municipios.find((x) => x.nome === m.nome && x.uf === m.uf);
      if (!noIca) {
        // Fora do ICA: id em outra faixa, para não colidir com um id do ICA.
        expect(m.id).toBeGreaterThan(1000);
        continue;
      }
      expect(m.id).toBe(noIca.id);
      if (noIca.gestora_referencia !== null) expect(m.gestora_referencia).toBe(noIca.gestora_referencia);
      const doIca = ica.base.atendimentos.filter((a) => a.municipio === noIca.id).map((a) => a.coordenador);
      if (doIca.length > 0) expect(m.coordenador).toBe(doIca.find((c) => c !== null) ?? null);
    }
  });

  it.skipIf(!guardaDeNomesReaisAtiva)('nenhum nome da ata nem dos PDFs em nenhum texto (guarda local)', () => {
    expect(contarNomesReais(JSON.stringify({ ...dados, municipios: dados.municipios.map((m) => m.projetos) }))).toBe(0);
  });

  it('formatos das coletas: datas AAAA-MM-DD, 6 itens de 1 a 4 (B1), nota de 0 a 10, nada registrado depois de hoje', () => {
    for (const r of dados.respostas) {
      expect(r.respondida_em).toMatch(DATA);
      expect(r.respondida_em <= REF).toBe(true);
      expect(r.itens).toHaveLength(6);
      expect(r.itens.every((i) => Number.isInteger(i) && i >= 1 && i <= 4)).toBe(true);
      expect(Number.isInteger(r.nps) && r.nps >= 0 && r.nps <= 10).toBe(true);
      expect(r.respondida_em <= prazoDaPesquisaNoMunicipio(dados, r.municipio, r.ciclo)!).toBe(r.no_prazo);
      // Ninguém responde antes de a gestora registrar o envio do link (B1b).
      expect(r.respondida_em >= envioDaPesquisa(dados, r.municipio, r.ciclo)!).toBe(true);
    }
    for (const o of dados.ocorrencias) expect(o.data <= REF && DATA.test(o.data)).toBe(true);
    // A reunião agendada pode ser depois de hoje (decisão 48); a ata, nunca.
    for (const r of dados.reunioes) {
      expect(r.data).toMatch(DATA);
      if (r.ata_em !== null) expect(r.data <= r.ata_em && r.ata_em <= REF).toBe(true);
    }
    for (const r of dados.relatorios) {
      expect(r.mes).toMatch(/^\d{4}-\d{2}$/);
      expect(r.formacoes_realizadas).toBeLessThanOrEqual(r.formacoes_previstas);
      expect(r.visitas_realizadas).toBeLessThanOrEqual(r.visitas_previstas);
    }
  });

  it('decisões 81 e 82: o sistema traz as formações e as visitas de cada coordenador no município nos 2 meses do ciclo atual; novembro bate com o relatório entregue', () => {
    const novembro = dados.relatorios.filter((r) => r.mes === '2026-11');
    expect(novembro.length).toBeGreaterThan(0);
    // O sistema sabe o mês também do município cujo relatório de novembro ainda não chegou (vence hoje, na história).
    const { municipio: h, coordenador } = HISTORIA_DOS_RELATORIOS.vence_hoje;
    const semRelatorio = dados.municipios.find((m) => m.nome === h.nome && m.uf === h.uf)!.id;
    const quem = dados.coordenadores.find((c) => c.nome === coordenador)!.id;
    expect(novembro.some((r) => r.municipio === semRelatorio && r.coordenador === quem)).toBe(false);
    expect(dados.do_sistema).toHaveLength(2 * (novembro.length + 1));
    expect(doSistema(dados, semRelatorio, quem, '2026-11')).toBeDefined();
    // A história dos relatórios só vale na semente da demonstração: a "cor não muda" só foi conferida nela.
    const outra = gerarDadosSemaforo(3);
    const nomeEm3 = (id: number) => outra.coordenadores.find((c) => c.id === id)?.nome;
    const daHistoria = outra.relatorios.filter((r) =>
      Object.values(HISTORIA_DOS_RELATORIOS).some((h) => r.mes === h.mes && nomeEm3(r.coordenador) === h.coordenador),
    );
    expect(daHistoria.length).toBeGreaterThan(0);
    for (const r of novembro) {
      const { municipio, coordenador, formacoes_previstas, formacoes_realizadas, visitas_previstas, visitas_realizadas } = r;
      expect(doSistema(dados, municipio, coordenador, '2026-11')).toMatchObject({ formacoes_previstas, formacoes_realizadas, visitas_previstas, visitas_realizadas });
      expect(doSistema(dados, municipio, coordenador, '2026-12')).toMatchObject({ municipio, coordenador, mes: '2026-12' });
    }
    expect(doSistema(dados, novembro[0]!.municipio, 999999, '2026-12')).toBeUndefined();
  });

  it('o Comitê publicou os 6 ciclos fechados de todos; a cor sugerida guardada é a das regras', () => {
    // Rodada 3: o projeto novo no ICA em 2026.2 (Itaquiraí-MS) só tem cor publicada a partir de 2026.4.
    const novo = dados.municipios.find((m) => m.nome === 'Itaquiraí' && m.uf === 'MS')!.id;
    for (const s of situacoes) {
      const fechados = s.ciclos.slice(0, 6).filter((c) => s.municipio !== novo || c.ciclo >= '2026.2');
      expect(fechados.every((c) => c.decisao !== null)).toBe(true);
      for (const c of fechados) {
        expect(c.decisao?.origem).toBe('comite_ordinario');
        expect(c.decisao?.cor_sugerida).toBe(c.resultado.cor);
      }
    }
    for (const d of dados.decisoes) {
      expect(validarDecisao(d.cor_sugerida, d.cor_publicada, d.justificativa).valida).toBe(true);
      expect(d.publicada_em).toMatch(DATA);
    }
  });

  it('B1: na escala de 1 a 4, a média da pesquisa dos ciclos fechados tem municípios verdes, amarelos e vermelhos', () => {
    const fechados = situacoes.flatMap((s) => s.ciclos.slice(0, -1).map((c) => c.resultado.avaliacoes[0]!));
    for (const cor of ['verde', 'amarelo', 'vermelho'] as const) {
      expect(fechados.some((a) => a.indicador === 'media_pesquisa' && a.cor === cor), cor).toBe(true);
    }
    // E nenhuma média sai da escala.
    const medias = fechados.filter((a) => a.cor !== 'sem_dado').map((a) => Number(a.texto.replace(',', '.')));
    expect(medias.every((m) => m >= 1 && m <= 4)).toBe(true);
  });

  it('a maioria fica verde, com alguns amarelos e poucos vermelhos', () => {
    const porCor = { verde: 0, amarelo: 0, vermelho: 0 };
    for (const s of situacoes) porCor[s.cor_vigente] += 1;
    expect(porCor.verde / situacoes.length).toBeGreaterThanOrEqual(0.6);
    expect(porCor.amarelo).toBeGreaterThanOrEqual(3);
    expect(porCor.vermelho).toBeGreaterThanOrEqual(2);
    expect(porCor.vermelho).toBeLessThanOrEqual(5);
  });

  it('tarefas: ids únicos; as de prazo passado que valem foram concluídas (menos o contato de Candeias); duas vencem hoje (as das histórias)', () => {
    expect(dados.tarefas.length).toBeGreaterThan(0);
    expect(new Set(dados.tarefas.map((t) => t.id)).size).toBe(dados.tarefas.length);
    const candeias = municipio(HISTORIAS_SEMAFORO.ocorrencia_a_tratar).id;
    for (const t of dados.tarefas) {
      if (t.encerramento !== null) {
        // Encerrada quando ainda estava aberta (a série quinzenal, ao sair do vermelho): fica guardada, sem conclusão (decisão 57).
        expect(t.concluida_em).toBeNull();
        expect(t.encerramento.em >= t.criada_em && t.encerramento.em <= t.prazo_em).toBe(true);
      } else if (t.prazo_em < REF && !(t.municipio === candeias && t.chave === 'contato_articulador')) {
        expect(t.concluida_em).not.toBeNull();
        expect(t.concluida_em! >= t.criada_em && t.concluida_em! <= t.prazo_em).toBe(true);
      } else if (t.chave === 'acompanhar_comite' && t.concluida_em !== null) {
        // "Acompanhar o caso no Comitê" se conclui com a decisão do Comitê seguinte, antes do prazo.
        expect(t.evidencia).toMatch(/^Decisão registrada no Comitê de /);
      } else {
        expect(t.concluida_em).toBeNull();
      }
    }
    // A reunião com a Secretaria de Horizonte e a devolutiva de Mucambo (06/12 é domingo).
    expect(dados.tarefas.filter((t) => estadoDaTarefa(t, REF) === 'vence_hoje')).toHaveLength(2);
  });

  it('B9 (i4 p09): a ação com a evidência faltando não aparece como concluída, e o I3 ainda a conta como realizada', () => {
    const semEvidencia = dados.registros.filter((r) => r.evidencia === null);
    expect(semEvidencia.length).toBeGreaterThan(0);
    for (const r of semEvidencia) {
      const a = dados.acoes_plano.find((x) => x.id === r.acao_plano)!;
      expect(a.situacao, `ação ${a.id}`).not.toBe('concluida');
      // coordenador.ts conta pelo registro: a ação feita sem a evidência entra no cronograma.
      expect(feitaEm(dados, a)).toBe(r.data);
    }
  });

  it('as decisões de cada município estão em ordem de data (a última é a cor em vigor)', () => {
    for (const m of dados.municipios) {
      const datas = dados.decisoes.filter((d) => d.municipio === m.id).map((d) => d.publicada_em);
      expect(datas).toEqual([...datas].sort());
    }
  });
});

describe('projetos dentro do município; relatório e pesquisa por município (B1)', () => {
  it('cada município tem os seus projetos; no ICA, um por atendimento (município × coleção × coordenador)', () => {
    for (const m of dados.municipios) {
      expect(m.projetos.length).toBeGreaterThan(0);
      const doIca = ica.base.atendimentos.filter((a) => a.municipio === m.id);
      if (doIca.length > 0) {
        // O projeto novo da demonstração das telas 7.0 e 7.2 (D27) ainda não está no ICA: pôr no gerador do ICA mudaria
        // o sorteio dele e as carteiras das telas do ICA. A divergência está em "Para validar" (Município novo na demonstração).
        const doCadastro = m.projetos.filter((p) => p.id !== DEMONSTRACAO_DO_COORDENADOR.municipio_novo.projeto.id);
        expect(doCadastro.map((p) => [p.id, p.coordenador])).toEqual(doIca.map((a) => [a.id, a.coordenador]));
      }
      expect(m.coordenador).toBe(m.projetos.find((p) => p.coordenador !== null)?.coordenador ?? null);
    }
    const maisDeUmCoordenador = dados.municipios.filter((m) => new Set(m.projetos.map((p) => p.coordenador)).size > 1);
    // 11 do ICA e Campo Largo-PR, com o projeto novo da demonstração (D27).
    expect(maisDeUmCoordenador).toHaveLength(12);
    expect(municipio({ nome: 'Maringá', uf: 'PR' }).projetos.map((p) => p.nome)).toEqual(['NOVO LENDO', 'TEMA', 'AMMA']);
  });

  it('o articulador não tem nome; num município com vários projetos pode ser o mesmo ou um por projeto', () => {
    const todos = dados.municipios.flatMap((m) => m.projetos.map((p) => p.articulador));
    expect(todos.every((a) => /^Articulador\(a\) [A-F]$/.test(a))).toBe(true);
    const varios = dados.municipios.filter((m) => m.projetos.length > 1);
    const mesmo = (m: MunicipioSemaforo) => new Set(m.projetos.map((p) => p.articulador)).size === 1;
    expect(varios.some(mesmo)).toBe(true);
    expect(varios.some((m) => !mesmo(m))).toBe(true);
  });

  it('relatório do ciclo por coordenador: um por coordenador, município e ciclo fechado; sem coordenador, nenhum', () => {
    for (const r of dados.relatorios_ciclo) {
      expect(dados.municipios.find((m) => m.id === r.municipio)?.projetos.some((p) => p.coordenador === r.coordenador)).toBe(true);
    }
    // Maranguape-CE tem 3 projetos de 2 coordenadores (um deles com 2 projetos): 2 relatórios no ciclo.
    const maranguape = municipio({ nome: 'Maranguape', uf: 'CE' });
    expect(new Set(maranguape.projetos.map((p) => p.coordenador)).size).toBe(2);
    expect(dados.relatorios_ciclo.filter((r) => r.municipio === maranguape.id && r.ciclo === '2026.3')).toHaveLength(2);
    // Município sem coordenador não tem plano nem relatório: o cronograma dele fica "sem dado".
    const semCoordenador = dados.municipios.filter((m) => m.coordenador === null).map((m) => m.id);
    expect(semCoordenador.length).toBeGreaterThan(0);
    expect(dados.acoes_plano.filter((a) => semCoordenador.includes(a.municipio))).toEqual([]);
  });

  it('rodada 3: o projeto novo no ICA em 2026.2 (Itaquiraí-MS, sem coordenador) só tem coleta e cor a partir de jul/2026 (ciclo 2026.2)', () => {
    const m = dados.municipios.find((x) => x.nome === 'Itaquiraí' && x.uf === 'MS')!;
    const projetos = new Set(m.projetos.map((p) => p.id));
    // No ICA, o projeto só aparece no retrato de 2026.2.
    expect(ica.historico.filter((h) => h.base.atendimentos.some((a) => projetos.has(a.id))).map((h) => h.semestre)).toEqual(['2026.2']);
    expect(dados.respostas.filter((r) => r.municipio === m.id && r.ciclo < '2026.2')).toEqual([]);
    expect(dados.reunioes.filter((r) => r.municipio === m.id && r.data < '2026-07-01')).toEqual([]);
    const ciclosPublicados = dados.decisoes.filter((d) => d.municipio === m.id).map((d) => d.ciclo);
    expect(ciclosPublicados.length).toBeGreaterThan(0);
    expect(ciclosPublicados.every((c) => c >= '2026.2')).toBe(true);
  });

  it('B1 (S10): a pesquisa é do município: uma resposta por articulador no ciclo, sem projeto', () => {
    expect(dados.respostas.some((r) => 'projeto' in r)).toBe(false);
    for (const m of dados.municipios) {
      const articuladores = new Set(m.projetos.map((p) => p.articulador)).size;
      for (const ciclo of dados.ciclos) {
        expect(dados.respostas.filter((r) => r.municipio === m.id && r.ciclo === ciclo).length).toBeLessThanOrEqual(articuladores);
      }
    }
    // Iracema-CE: dois projetos com o mesmo articulador, que responde uma vez por ciclo.
    const iracema = municipio({ nome: 'Iracema', uf: 'CE' });
    expect(iracema.projetos.map((p) => p.articulador)).toEqual(['Articulador(a) A', 'Articulador(a) A']);
    expect(dados.respostas.filter((r) => r.municipio === iracema.id && r.ciclo === '2026.3')).toHaveLength(1);
    // Pereiro-CE: dois articuladores, duas respostas no ciclo.
    const pereiro = municipio({ nome: 'Pereiro', uf: 'CE' });
    expect(dados.respostas.filter((r) => r.municipio === pereiro.id && r.ciclo === '2026.3')).toHaveLength(2);
  });

  describe('B1: o município conta qualquer articulador na pesquisa (o cronograma por coordenador está em indicadores.test.ts)', () => {
    const projetos = [
      { id: 1, nome: 'NOVO LENDO', coordenador: 101, articulador: 'Articulador(a) A' },
      { id: 2, nome: 'TEMA', coordenador: 102, articulador: 'Articulador(a) B' },
    ];
    const m: MunicipioSemaforo = { id: 7, nome: 'Teste', uf: 'CE', coordenador: 101, gestora_referencia: 1, projetos };
    let id = 0;
    const resp = (ciclo: string, nota: number, nps: number, no_prazo = true): RespostaPesquisa => ({
      id: ++id,
      municipio: 7,
      ciclo,
      respondida_em: '2026-09-25',
      no_prazo,
      funcao_respondente: 'Articulador(a) municipal',
      identificacao: null,
      itens: [nota, nota, nota, nota, nota, nota],
      nps,
      comentario: '',
    });
    const envio = (ciclo: string, enviado_em: string): EnvioPesquisa => ({ municipio: 7, ciclo, articulador: 'Articulador(a) A', enviado_em, registrado_por: 1 });
    // O link de cada ciclo saiu no dia registrado pela gestora (B1b): 2026.3 em 17/09, com o prazo em 27/09.
    const ENVIOS = [envio('2026.2', '2026-05-25'), envio('2026.3', '2026-09-17')];
    const coletas = (respostas: RespostaPesquisa[], envios: EnvioPesquisa[] = ENVIOS): ColetasSemaforo => ({
      ciclos: ['2026.2', '2026.3'],
      municipios: [m],
      respostas,
      envios,
      ocorrencias: [],
      acoes_plano: [],
      registros: [],
      cartoes: [],
      relatorios_ciclo: [],
    });

    it('S10: o município respondeu quando ao menos um articulador respondeu no prazo; a média e o NPS são de todas as respostas no prazo', () => {
      const respostas = [resp('2026.3', 4, 10), resp('2026.3', 2, 6), resp('2026.2', 3, 9, false)];
      const v = valoresDoCiclo(coletas(respostas), 7, '2026.3', '2026-10-27');
      expect(v.resposta_pesquisa).toEqual({ ciclo_atual: true, ciclo_anterior: false });
      expect([v.media_pesquisa, v.nps]).toEqual([3, 8]);
      // Um articulador fora do prazo e outro no prazo: o município respondeu.
      const umNoPrazo = [resp('2026.3', 4, 10, false), resp('2026.3', 4, 10), resp('2026.2', 4, 10)];
      expect(valoresDoCiclo(coletas(umNoPrazo), 7, '2026.3', '2026-10-27').resposta_pesquisa).toEqual({ ciclo_atual: true, ciclo_anterior: true });
      expect(valoresDoCiclo(coletas([]), 7, '2026.3', '2026-10-27').resposta_pesquisa).toEqual({ ciclo_atual: false, ciclo_anterior: false });
    });

    it('município sem envio no ciclo: I5 sem dado (d3 p10), mesmo depois do prazo e com resposta', () => {
      const semEnvio = coletas([resp('2026.3', 4, 10)], [envio('2026.2', '2026-05-25')]);
      expect(valoresDoCiclo(semEnvio, 7, '2026.3', '2026-10-27').resposta_pesquisa.ciclo_atual).toBeNull();
      expect(valoresDoCiclo(semEnvio, 7, '2026.3', '2026-10-27').resposta_pendente).toBeUndefined();
      expect(avaliarIndicadores(valoresDoCiclo(semEnvio, 7, '2026.3', '2026-10-27'))[4]).toEqual({ indicador: 'resposta_pesquisa', cor: 'sem_dado', texto: 'Sem dado' });
      // Sem envio no ciclo anterior, o anterior também fica sem dado (não é "não respondeu").
      const semAnterior = coletas([], [envio('2026.3', '2026-09-17')]);
      expect(valoresDoCiclo(semAnterior, 7, '2026.3', '2026-10-27').resposta_pesquisa).toEqual({ ciclo_atual: false, ciclo_anterior: null });
      // O prazo conta do envio do município: o envio atrasado de 10/10 dá prazo até 20/10.
      const atrasado = coletas([], [envio('2026.2', '2026-05-25'), envio('2026.3', '2026-10-10')]);
      expect(prazoDaPesquisaNoMunicipio(atrasado, 7, '2026.3')).toBe('2026-10-20');
      expect(valoresDoCiclo(atrasado, 7, '2026.3', '2026-10-20').resposta_pendente).toBe(true);
      expect(valoresDoCiclo(atrasado, 7, '2026.3', '2026-10-21').resposta_pesquisa.ciclo_atual).toBe(false);
    });

    it('I5 "pendente" (d3 p10): enviada e ainda no prazo, sem resposta; antes do envio, sem dado (sem a marca)', () => {
      const [envio_pesquisa, prazo_pesquisa] = ['2026-09-17', '2026-09-27'];
      expect(valoresDoCiclo(coletas([]), 7, '2026.3', envio_pesquisa).resposta_pendente).toBe(true);
      expect(valoresDoCiclo(coletas([]), 7, '2026.3', prazo_pesquisa).resposta_pendente).toBe(true);
      expect(valoresDoCiclo(coletas([]), 7, '2026.3', '2026-09-01').resposta_pendente).toBeUndefined();
      // Respondeu no prazo, ou o prazo passou: não é mais pendente.
      expect(valoresDoCiclo(coletas([resp('2026.3', 4, 10)]), 7, '2026.3', prazo_pesquisa).resposta_pendente).toBeUndefined();
      expect(valoresDoCiclo(coletas([]), 7, '2026.3', '2026-10-27').resposta_pendente).toBeUndefined();
    });

    it('V2 (p. 9 e p. 11): a resposta fora do prazo não entra na média nem no NPS', () => {
      const respostas = [resp('2026.3', 4, 10), resp('2026.3', 1, 0, false)];
      const v = valoresDoCiclo(coletas(respostas), 7, '2026.3', '2026-10-27');
      expect([v.media_pesquisa, v.nps]).toEqual([4, 10]);
      // Só fora do prazo: o município não respondeu, e a média e o NPS ficam sem dado.
      const soAtrasada = valoresDoCiclo(coletas([resp('2026.3', 1, 0, false)]), 7, '2026.3', '2026-10-27');
      expect([soAtrasada.media_pesquisa, soAtrasada.nps]).toEqual([null, null]);
    });
  });
});

describe('I4: as ocorrências dos 3 meses até o fim do ciclo (a contagem do ano da decisão 32 saiu)', () => {
  it('a ocorrência leve de Maringá de setembro (2026.3) já não conta no ciclo atual; a de 12/11 conta; o histórico fica (decisão 57)', () => {
    const m = municipio(HISTORIAS_SEMAFORO.alterada_pelo_comite);
    const ciclos = avaliarMunicipio(dados, m.id).ciclos;
    expect(ciclos.find((c) => c.ciclo === '2026.3')?.resultado.avaliacoes.find((a) => a.indicador === 'ocorrencias')).toMatchObject({ cor: 'amarelo', texto: '1 leve' });
    expect(ciclos.at(-1)?.resultado.avaliacoes.find((a) => a.indicador === 'ocorrencias')).toMatchObject({ cor: 'amarelo', texto: '1 leve' });
    expect(dados.ocorrencias.filter((o) => o.municipio === m.id).map((o) => o.data)).toEqual([expect.stringMatching(/^2026-09-/), '2026-11-12']);
  });

  it('a descrição da leve de Maringá é a da justificativa do Comitê: um pedido de material', () => {
    const m = municipio(HISTORIAS_SEMAFORO.alterada_pelo_comite);
    const leve = dados.ocorrencias.find((o) => o.municipio === m.id && o.tipo === 'leve');
    expect(leve?.descricao).toMatch(/material/);
    expect(dados.decisoes.find((d) => d.municipio === m.id && d.justificativa?.includes('pedido de material'))).toBeDefined();
  });

  it('a reclamação no município sem coordenador conta como em qualquer outro (sem formação no ano, antes não contava)', () => {
    const m = dados.municipios.find((x) => x.coordenador === null)!;
    const com: DadosSemaforo = {
      ...dados,
      ocorrencias: [
        ...dados.ocorrencias,
        { id: dados.ocorrencias.length + 1, municipio: m.id, data: REF, registrada_em: `${REF}T09:00:00-03:00`, respondida_em: null, origem: 'fluxo_unico', tipo: 'reclamacao' },
      ],
    };
    expect(avaliarMunicipio(com, m.id).ciclos.at(-1)?.resultado.avaliacoes.find((a) => a.indicador === 'ocorrencias')).toEqual({
      indicador: 'ocorrencias',
      cor: 'vermelho',
      texto: '1 reclamação',
    });
  });

  it('I3 no ciclo atual: "pendente" (o relatório do ciclo vence em 08/01/2027), salvo onde a escuta do ciclo confirmou os números', () => {
    let confirmados = 0;
    for (const s of situacoes) {
      const cronograma = s.ciclos.at(-1)!.resultado.avaliacoes.find((a) => a.indicador === 'cronograma')!;
      const origem = cronogramaDoMunicipio(dados, s.municipio, dados.ciclo_atual, REF).origem;
      if (origem === 'confirmado_na_escuta') {
        confirmados++;
        expect(cronograma.texto).toMatch(/%$/);
      } else expect(['Pendente', 'Sem dado']).toContain(cronograma.texto);
    }
    expect(confirmados).toBeGreaterThan(0);
  });
});

describe('decisão 50: a ocorrência guarda quando foi registrada e quando foi respondida', () => {
  it('data e hora de Fortaleza; a resposta vem depois do registro; o dia do registro é a data', () => {
    for (const o of dados.ocorrencias) {
      expect(o.registrada_em).toMatch(DATA_HORA);
      expect(o.registrada_em.slice(0, 10)).toBe(o.data);
      if (o.respondida_em !== null) {
        expect(o.respondida_em).toMatch(DATA_HORA);
        expect(horasEntre(o.registrada_em, o.respondida_em)).toBeGreaterThan(0);
      }
    }
  });

  it('só as reclamações de Horizonte e de Ibaretama passaram da meta (54 h cada)', () => {
    const t = tempoDeResposta(dados.ocorrencias);
    expect(t.fora_da_meta).toBe(2);
    for (const h of [HISTORIAS_SEMAFORO.vermelho_prazo_hoje, HISTORIAS_SEMAFORO.vermelho_aguarda_comite]) {
      const reclamacao = dados.ocorrencias.find((o) => o.municipio === municipio(h).id && o.tipo === 'reclamacao');
      expect(horasEntre(reclamacao!.registrada_em, reclamacao!.respondida_em!)).toBe(54);
    }
  });
});

describe('decisão 48: reunião marcada antes, ata em até 5 dias úteis', () => {
  const situacaoDe = (h: { nome: string; uf: string }) =>
    dados.reunioes.filter((r) => r.municipio === municipio(h).id).map((r) => situacaoDaReuniao(r, REF));

  it('a ata registrada fica dentro de 5 dias úteis', () => {
    for (const r of dados.reunioes) if (r.ata_em !== null) expect(r.ata_em <= somarDiasUteis(r.data, 5)).toBe(true);
  });

  it('Sobral: ata atrasada; Horizonte: ata a registrar; Jequié: reunião agendada; as demais, realizadas', () => {
    expect(situacaoDe(HISTORIAS_SEMAFORO.em_recuperacao)).toContain('ata_atrasada');
    expect(situacaoDe(HISTORIAS_SEMAFORO.vermelho_prazo_hoje)).toContain('ata_a_registrar');
    expect(situacaoDe(HISTORIAS_SEMAFORO.sem_resposta_dois_ciclos)).toContain('agendada');
    const contagem = dados.reunioes.map((r) => situacaoDaReuniao(r, REF)).filter((s) => s !== 'realizada');
    expect(contagem.sort()).toEqual(['agendada', 'ata_a_registrar', 'ata_atrasada']);
  });

  it('a semestral de setembro de 2025 (de quem já estava no projeto) não cai no mesmo dia nem com o mesmo encaminhamento em todo município', () => {
    const setembro = dados.reunioes.filter((r) => r.data.startsWith('2025-09') && r.periodicidade === 'semestral');
    expect(setembro.length).toBeGreaterThan(20);
    // Espalhada pelo mês: nenhum dia junta mais de um décimo dos municípios (antes, todos em 15/09/2025).
    const porDia = new Map<string, number>();
    for (const r of setembro) porDia.set(r.data, (porDia.get(r.data) ?? 0) + 1);
    expect(Math.max(...porDia.values())).toBeLessThanOrEqual(Math.ceil(setembro.length / 10));
    expect(new Set(setembro.map((r) => r.encaminhamentos)).size).toBeGreaterThan(1);
  });
});

describe('decisões 40 e 41: o Comitê ordinário em data marcada pela SPE; o extraordinário a critério da SPE', () => {
  it('um ordinário por ciclo fechado, na data em que publicou; o do ciclo atual já está marcado', () => {
    const ordinarios = dados.comites.filter((c) => c.tipo === 'ordinario');
    expect(ordinarios.map((c) => c.ciclo)).toEqual(dados.ciclos);
    for (const d of dados.decisoes.filter((x) => x.origem === 'comite_ordinario')) {
      expect(ordinarios.find((c) => c.ciclo === d.ciclo)?.data).toBe(d.publicada_em);
    }
    // O Ciclo 4 termina em 02/01/2027 e o relatório do ciclo vence em 08/01: o Comitê fica para a sexta seguinte.
    expect(ordinarios.at(-1)?.data).toBe('2027-01-15');
    expect(dados.comites.filter((c) => c.tipo === 'extraordinario')).toEqual([
      expect.objectContaining({ ciclo: '2026.4', data: '2026-12-02' }),
    ]);
  });
});

describe('a história da demonstração', () => {
  it('vermelho na hora por reclamação em 03/12, ainda sem Comitê: a faixa da Tela 1 e o contato de 48 h corridas, já feito', () => {
    const m = municipio(HISTORIAS_SEMAFORO.vermelho_aguarda_comite);
    const s = avaliarMunicipio(dados, m.id);
    expect(s.aguardando_comite).toBe(true);
    expect(s.decisao_vigente).toMatchObject({ cor_publicada: 'vermelho', origem: 'vermelho_automatico', publicada_em: '2026-12-03' });
    expect(s.ciclos.at(-1)?.resultado).toMatchObject({ cor: 'vermelho', motivo: 'indicador_vermelho', decisivos: ['ocorrencias'] });
    const contato = dados.tarefas.find((t) => t.municipio === m.id && t.chave === 'contato_48h');
    // d3 p14: 48 h corridas de 03/12 vencem em 05/12; a gestora fez o contato em 04/12.
    expect(contato).toMatchObject({ prazo_em: '2026-12-05T09:00', concluida_em: '2026-12-04' });
    expect(contato && estadoDaTarefa(contato, REF)).toBe('concluida');
    // O único que espera o Comitê: Horizonte já foi confirmado pelo extraordinário de 02/12.
    expect(situacoes.filter((x) => x.aguardando_comite).map((x) => x.municipio)).toEqual([m.id]);
  });

  it('vermelho na hora por reclamação em 30/11, confirmado pelo Comitê extraordinário; a reunião com a Secretaria vence hoje', () => {
    const m = municipio(HISTORIAS_SEMAFORO.vermelho_prazo_hoje);
    const s = avaliarMunicipio(dados, m.id);
    const atual = s.ciclos.at(-1);
    expect(atual?.ciclo).toBe('2026.4');
    expect(atual?.resultado.cor).toBe('vermelho');
    expect(atual?.resultado.vermelho_imediato).toBe(true);
    expect(atual?.resultado.decisivos).toEqual(['ocorrencias']);
    // Decisão 38: a cor oficial mudou na hora (30/11); o Comitê extraordinário confirmou depois (02/12).
    expect(dados.decisoes.filter((d) => d.municipio === m.id && d.ciclo === '2026.4')).toEqual([
      expect.objectContaining({ origem: 'vermelho_automatico', cor_publicada: 'vermelho', publicada_em: '2026-11-30' }),
      expect.objectContaining({ origem: 'comite_extraordinario', cor_sugerida: 'vermelho', cor_publicada: 'vermelho', publicada_em: '2026-12-02' }),
    ]);
    expect(atual?.decisao).toMatchObject({ origem: 'comite_extraordinario', publicada_em: '2026-12-02' });
    expect(s).toMatchObject({ cor_vigente: 'vermelho', aguardando_comite: false });
    expect(s.ciclos[5]?.decisao?.cor_publicada).toBe('amarelo');

    // As tarefas nasceram com o vermelho na hora; a confirmação não as repetiu.
    const doVermelho = dados.tarefas.filter((t) => t.municipio === m.id && t.cor === 'vermelho');
    expect(doVermelho.map((t) => [t.chave, t.criada_em])).toEqual([
      ['contato_48h', '2026-11-30'],
      ['reuniao_secretaria', '2026-11-30'],
      ['plano_acao', '2026-11-30'],
      ['devolutiva', '2026-11-30'],
      ['acompanhamento_quinzenal', '2026-11-30'],
      ['visita_tecnica', '2026-11-30'],
    ]);
    // d3 p14: 5 dias corridos de 30/11 dão 05/12, um sábado: a reunião vence na segunda, hoje.
    const hoje = dados.tarefas.filter((t) => t.municipio === m.id && estadoDaTarefa(t, REF) === 'vence_hoje');
    expect(hoje).toEqual([
      expect.objectContaining({ municipio: m.id, chave: 'reuniao_secretaria', criada_em: '2026-11-30', prazo_em: REF }),
    ]);
    const contato = doVermelho.find((t) => t.chave === 'contato_48h');
    // 48 h corridas, com a hora: feito na véspera.
    expect(contato).toMatchObject({ prazo_em: '2026-12-02T09:00', concluida_em: '2026-12-01' });
  });

  it('em recuperação: vermelho na hora em 2026.2, ciclo limpo em 2026.3, publicado amarelo "em recuperação"', () => {
    const m = municipio(HISTORIAS_SEMAFORO.em_recuperacao);
    const s = avaliarMunicipio(dados, m.id);
    const de2026_4 = dados.decisoes.filter((d) => d.municipio === m.id && d.ciclo === '2026.2');
    expect(de2026_4.map((d) => [d.origem, d.cor_publicada])).toEqual([
      ['vermelho_automatico', 'vermelho'],
      ['comite_ordinario', 'vermelho'],
    ]);
    // O vermelho veio da pesquisa: na data da primeira resposta, antes do Comitê de 11/09.
    const datas = dados.respostas.filter((r) => r.municipio === m.id && r.ciclo === '2026.2').map((r) => r.respondida_em);
    expect(m.projetos).toHaveLength(2);
    expect(de2026_4[0]?.publicada_em).toBe([...datas].sort()[0]);
    expect(de2026_4[0]!.publicada_em < '2026-09-11').toBe(true);
    expect(s.ciclos[4]?.decisao?.cor_publicada).toBe('vermelho');
    expect(s.ciclos[5]?.resultado).toMatchObject({ cor: 'amarelo', motivo: 'em_recuperacao', ciclos_limpos: 1 });
    expect(s.ciclos[5]?.decisao?.cor_publicada).toBe('amarelo');
    expect(s.cor_vigente).toBe('amarelo');
    // É o único "em recuperação" publicado: a história não se perde no meio de outros.
    expect(situacoes.filter((x) => x.ciclos[5]?.resultado.em_recuperacao).map((x) => x.municipio)).toEqual([m.id]);
  });

  it('não respondeu a pesquisa em 2026.2 nem em 2026.3: vermelho pela resposta, na hora em que o prazo passou', () => {
    const m = municipio(HISTORIAS_SEMAFORO.sem_resposta_dois_ciclos);
    expect(dados.respostas.filter((r) => r.municipio === m.id && ['2026.2', '2026.3'].includes(r.ciclo))).toEqual([]);
    const s = avaliarMunicipio(dados, m.id);
    expect(s.ciclos[4]?.resultado.cor).toBe('amarelo');
    const c5 = s.ciclos[5]?.resultado;
    expect(c5?.cor).toBe('vermelho');
    expect(c5?.decisivos).toEqual(['resposta_pesquisa']);
    expect(c5?.avaliacoes.find((a) => a.indicador === 'resposta_pesquisa')?.texto).toBe('Não respondeu em dois ciclos seguidos');
    expect(s.cor_vigente).toBe('vermelho');
    // O link de 2026.3 saiu no dia 43 do ciclo (17/09, quinta) e o prazo venceu em 27/09 (10 dias corridos, d3 p11); o
    // vermelho vale no dia seguinte, 28/09.
    expect(dados.decisoes.find((d) => d.municipio === m.id && d.origem === 'vermelho_automatico')).toMatchObject({
      ciclo: '2026.3',
      publicada_em: '2026-09-28',
    });
  });

  it('B6 (S3 do dono; d3 p13): na consolidação, a sugerida do ciclo atual segue as 5 regras do V3, sem "cor mantida"', () => {
    const fechado = (id: number) => avaliarMunicipio(dados, id, undefined, { cicloAtualFechado: true }).ciclos.at(-1)!.resultado;
    for (const m of dados.municipios) expect(fechado(m.id).motivo, m.nome).not.toBe('ciclo_em_andamento');
    // Jequié: vermelho publicado e sem alerta no ciclo (o I5 ainda pendente): amarelo em recuperação.
    const jequie = municipio(HISTORIAS_SEMAFORO.sem_resposta_dois_ciclos).id;
    expect(fechado(jequie)).toMatchObject({ cor: 'amarelo', motivo: 'em_recuperacao', em_recuperacao: true });
    // Na fase aberta (a prévia), a cor publicada continua até o ciclo fechar.
    expect(avaliarMunicipio(dados, jequie).ciclos.at(-1)!.resultado.motivo).toBe('ciclo_em_andamento');
    // Os parâmetros da Tela 11 continuam valendo no ciclo atual (a data diz o que é ciclo fechado).
    const p = { ...PARAMETROS_PADRAO, faixas: { ...PARAMETROS_PADRAO.faixas, nps: { verde: 11, amarelo: 10.5 } } };
    const comNps = dados.municipios.find((m) => avaliarMunicipio(dados, m.id).ciclos.at(-1)!.resultado.avaliacoes[1]!.cor === 'verde')!;
    expect(avaliarMunicipio(dados, comNps.id, p, { cicloAtualFechado: true }).ciclos.at(-1)!.resultado.avaliacoes[1]!.cor).toBe('vermelho');
  });

  it('ciclo atual em andamento (pesquisa até 11/12) não conta como ciclo sem alerta', () => {
    // Sem resposta em 2026.4 até hoje: segue vermelho, não "melhorou".
    const jequie = avaliarMunicipio(dados, municipio(HISTORIAS_SEMAFORO.sem_resposta_dois_ciclos).id).ciclos.at(-1)?.resultado;
    expect(jequie).toMatchObject({ cor: 'vermelho', motivo: 'ciclo_em_andamento', em_recuperacao: false });
    // 1 ciclo fechado sem alerta (2026.3): segue amarelo em recuperação, não verde.
    const sobral = avaliarMunicipio(dados, municipio(HISTORIAS_SEMAFORO.em_recuperacao).id).ciclos.at(-1)?.resultado;
    expect(sobral).toMatchObject({ cor: 'amarelo', motivo: 'ciclo_em_andamento', em_recuperacao: true, ciclos_limpos: 1 });
    // Antes das decisões de 25/11 eram 2/8/78. Agora: Mucambo é o 3º vermelho (decisão 49), Ibaretama (reclamação de
    // 03/12) é o 4º, e quem teve ocorrência leve nos 3 meses até o fim do ciclo segue amarelo (I4, motor1).
    const porCor = (cor: string) => situacoes.filter((x) => x.ciclos.at(-1)?.resultado.cor === cor).length;
    expect([porCor('vermelho'), porCor('amarelo'), porCor('verde')]).toEqual([4, 14, 70]);
    const pelaOcorrenciaDoAno = situacoes.filter((x) => {
      const r = x.ciclos.at(-1)?.resultado;
      return r?.cor === 'amarelo' && r.decisivos.includes('ocorrencias');
    });
    expect(pelaOcorrenciaDoAno.length).toBeGreaterThan(0);
  });

  it('d3 p10 e i4 p03: a escuta confirmada traz os números; em C3 · 2026, há cronograma "confirmado na escuta"', () => {
    const confirmadas = dados.reunioes.filter((r) => r.ata_em !== null && r.cronograma_confirmado);
    expect(confirmadas.length).toBeGreaterThan(0);
    expect(confirmadas.every((r) => r.cronograma !== undefined)).toBe(true);
    expect(dados.reunioes.filter((r) => !r.cronograma_confirmado).every((r) => r.cronograma === undefined)).toBe(true);
    const origens = dados.municipios.map((m) => cronogramaDoMunicipio(dados, m.id, '2026.3', REF).origem);
    expect(origens).toContain('confirmado_na_escuta');
    expect(origens).toContain('registros');
  });

  it('o Comitê alterou uma cor sugerida, com justificativa', () => {
    const m = municipio(HISTORIAS_SEMAFORO.alterada_pelo_comite);
    const d = avaliarMunicipio(dados, m.id).ciclos[5]?.decisao;
    expect(d).toMatchObject({ cor_sugerida: 'amarelo', cor_publicada: 'verde' });
    expect(d?.justificativa?.trim()).not.toBe('');
    const alteradas = dados.decisoes.filter((x) => x.cor_sugerida !== x.cor_publicada);
    expect(alteradas).toEqual([d]);
  });

  it('decisão 49: no último ciclo fechado, só Mucambo diverge (NPS vermelho, nenhuma ocorrência)', () => {
    const fechado = dados.ciclos.filter((x) => periodoDoCiclo(x).fim < dados.data_referencia).at(-1);
    expect(fechado).toBe('2026.3');
    const c = convergencia(situacoes, '2026.3');
    expect(c.divergentes).toEqual([
      { municipio: municipio(HISTORIAS_SEMAFORO.divergente).id, pesquisa: 'vermelho', ocorrencias: 'verde' },
    ]);
    // Quem não respondeu (Jequié e os que tiveram "sem resposta" sorteado) fica fora da comparação.
    const comPesquisa = new Set(dados.respostas.filter((r) => r.ciclo === '2026.3').map((r) => r.municipio));
    expect(comPesquisa.has(municipio(HISTORIAS_SEMAFORO.sem_resposta_dois_ciclos).id)).toBe(false);
    expect(c.comparados).toBe(comPesquisa.size);
    // Os pares são a matriz da Tela 4: um por município comparado.
    expect(c.pares).toHaveLength(c.comparados);
    expect(c.pares).toContainEqual(c.divergentes[0]);
  });

  it('decisão 49 na Tela 4: o ciclo escolhido no Período; no ciclo aberto, só quem já respondeu entra', () => {
    const c = convergencia(situacoes, dados.ciclo_atual);
    const responderam = new Set(dados.respostas.filter((r) => r.ciclo === dados.ciclo_atual).map((r) => r.municipio));
    expect(c.comparados).toBe(responderam.size);
    expect(c.pares.every((p) => responderam.has(p.municipio))).toBe(true);
  });

  it('Candeias (Tela 3): o contato do amarelo venceu em 23/11 (20/11 é feriado) e a ocorrência de domingo está sem resposta (31 h de 48 h)', () => {
    const m = municipio(HISTORIAS_SEMAFORO.ocorrencia_a_tratar);
    expect(m.gestora_referencia).toBe(municipio(HISTORIAS_SEMAFORO.vermelho_prazo_hoje).gestora_referencia);
    const contato = dados.tarefas.find((t) => t.municipio === m.id && t.chave === 'contato_articulador');
    expect(contato).toMatchObject({ prazo_em: '2026-11-23', concluida_em: null, encerramento: null });
    expect(estadoDaTarefa(contato!, REF)).toBe('vencida');
    // A única tarefa vencida da demonstração e o único contato em aberto da carteira dela (o encaminhado de Petrolina,
    // da zona 5 da Tela 8, é de outra carteira).
    expect(dados.tarefas.filter((t) => estadoDaTarefa(t, REF) === 'vencida')).toEqual([contato]);
    const daCarteira = new Set(dados.municipios.filter((x) => x.gestora_referencia === m.gestora_referencia).map((x) => x.id));
    const abertas = dados.ocorrencias.filter((o) => o.respondida_em === null && daCarteira.has(o.municipio));
    expect(abertas).toEqual([expect.objectContaining({ municipio: m.id, tipo: 'leve', registrada_em: '2026-12-06T02:00:00-03:00' })]);
    expect(horasEntre(abertas[0]!.registrada_em, `${REF}T09:00:00-03:00`)).toBe(31);
    // A ocorrência não muda a cor: o município segue amarelo, e o ciclo atual também sai amarelo.
    const s = avaliarMunicipio(dados, m.id);
    expect(s.cor_vigente).toBe('amarelo');
    expect(s.ciclos.at(-1)?.resultado.cor).toBe('amarelo');
    expect(dados.decisoes.filter((d) => d.municipio === m.id && d.ciclo === CICLO_ATUAL_SEMAFORO)).toEqual([]);
  });

  it('Alto Santo e Aracati (Tela 3): a trimestral depois do amarelo não foi marcada; a reunião de escuta a agendar vence no ciclo', () => {
    const gestora = municipio(HISTORIAS_SEMAFORO.vermelho_prazo_hoje).gestora_referencia;
    const escuta = tarefasDaGestora(dados, situacoes, gestora).filter((l) => l.tipo === 'escuta');
    // Como no desenho (p4 Z3 e Z4): 2 reuniões a agendar, "Reunião de escuta trimestral", no prazo.
    expect(escuta.map((l) => [nomeDoMunicipio(l.municipio), l.tarefa, l.prazo, l.situacao])).toEqual([
      ['Alto Santo-CE', 'Reunião de escuta trimestral', '2026-12-23', 'no_prazo'],
      ['Aracati-CE', 'Reunião de escuta trimestral', '2026-12-28', 'no_prazo'],
    ]);
    for (const h of [HISTORIAS_SEMAFORO.escuta_a_agendar, HISTORIAS_SEMAFORO.escuta_no_fim_do_ciclo]) {
      const m = municipio(h);
      expect(m.gestora_referencia).toBe(gestora);
      expect(avaliarMunicipio(dados, m.id).cor_vigente).toBe('amarelo');
      // A última é a semestral de setembro, dentro dos 3 meses do amarelo: a Líder (Tela 4) ainda a conta em dia.
      const datas = dados.reunioes.filter((r) => r.municipio === m.id).map((r) => r.data);
      expect(datas.filter((d) => d >= '2026-10-01')).toEqual([]);
      expect(reuniaoEmDia(datas, 'amarelo', REF)).toBe(true);
    }
  });
});

describe('decisão 45 (rodada 3): a volta ao verde conta da cor publicada', () => {
  // Um município verde nos ciclos 2026.2 e 2026.3, com os dados limpos nos dois.
  const s = situacoes.find((x) =>
    ['2026.2', '2026.3'].every((c) => {
      const ciclo = x.ciclos.find((y) => y.ciclo === c);
      return ciclo?.resultado.limpo && ciclo.resultado.cor === 'verde' && ciclo.decisao?.cor_publicada === 'verde';
    }),
  )!;
  const ultimaDe2026_4 = dados.decisoes.filter((d) => d.municipio === s.municipio && d.ciclo === '2026.2').at(-1)!;

  it.each(['vermelho', 'amarelo'] as const)('o Comitê publica %s com os dados limpos: o ciclo seguinte limpo fica amarelo "em recuperação 1 de 2"', (cor) => {
    const alterado: DadosSemaforo = {
      ...dados,
      decisoes: dados.decisoes.map((d) => (d === ultimaDe2026_4 ? { ...d, cor_publicada: cor, justificativa: 'O Comitê subiu a cor.' } : d)),
    };
    const seguinte = avaliarMunicipio(alterado, s.municipio).ciclos.find((c) => c.ciclo === '2026.3')!.resultado;
    expect(seguinte.limpo).toBe(true);
    expect(seguinte.ciclos_limpos).toBe(1);
    expect(seguinte.cor).toBe('amarelo');
    expect(seguinte.em_recuperacao).toBe(true);
  });
});

describe('decisões 38, 39, 42 e 43: a cor oficial e as tarefas', () => {
  const decisao = (parcial: Partial<DecisaoComite>): DecisaoComite => ({
    municipio: 7,
    ciclo: '2026.4',
    cor_sugerida: 'vermelho',
    cor_publicada: 'vermelho',
    justificativa: null,
    publicada_em: '2026-11-30',
    origem: 'vermelho_automatico',
    ...parcial,
  });
  const automatico = decisao({});
  const tarefasDoVermelho = tarefasDepoisDaPublicacao([], decisao({ ciclo: '2026.3', cor_publicada: 'amarelo', cor_sugerida: 'amarelo', origem: 'comite_ordinario' }), automatico);

  it('o vermelho na hora cria as tarefas na data do dado', () => {
    expect(tarefasDoVermelho.map((t) => [t.chave, t.criada_em, t.id])).toEqual([
      ['contato_48h', '2026-11-30', 1],
      ['reuniao_secretaria', '2026-11-30', 2],
      ['plano_acao', '2026-11-30', 3],
      ['devolutiva', '2026-11-30', 4],
      ['acompanhamento_quinzenal', '2026-11-30', 5],
      ['visita_tecnica', '2026-11-30', 6],
    ]);
  });

  it('o Comitê confirma: as tarefas seguem (nada muda)', () => {
    const confirma = decisao({ origem: 'comite_extraordinario', publicada_em: '2026-12-02' });
    expect(tarefasDepoisDaPublicacao(tarefasDoVermelho, automatico, confirma)).toEqual(tarefasDoVermelho);
  });

  it('d3 p14, regra 3: o Comitê desfaz o vermelho; as abertas continuam, a série quinzenal acaba e nascem as da cor nova', () => {
    const feita = { ...tarefasDoVermelho[0]!, concluida_em: '2026-12-01' };
    const antes = [feita, ...tarefasDoVermelho.slice(1)];
    const desfaz = decisao({ origem: 'comite_extraordinario', cor_publicada: 'amarelo', justificativa: 'Resolvido.', publicada_em: '2026-12-02' });
    const depois = tarefasDepoisDaPublicacao(antes, automatico, desfaz);
    expect(depois[0]).toEqual(feita);
    expect(depois.slice(1, 6).map((t) => [t.chave, t.encerramento?.motivo ?? 'aberta'])).toEqual([
      ['reuniao_secretaria', 'aberta'],
      ['plano_acao', 'aberta'],
      ['devolutiva', 'aberta'],
      ['acompanhamento_quinzenal', 'serie_encerrada'],
      ['visita_tecnica', 'aberta'],
    ]);
    expect(depois.slice(6).map((t) => [t.chave, t.cor, t.id])).toEqual([
      ['contato_articulador', 'amarelo', 7],
      ['observacao_formacao', 'amarelo', 8],
      ['acompanhar_comite', 'amarelo', 9],
    ]);
    // Nada sumiu (decisão 57).
    expect(depois).toHaveLength(antes.length + 3);
  });

  it('d3 p14, regra 5: a mesma cor publicada de novo no ciclo seguinte não repete a tarefa aberta', () => {
    const amarelo5 = decisao({ ciclo: '2026.3', cor_sugerida: 'amarelo', cor_publicada: 'amarelo', origem: 'comite_ordinario', publicada_em: '2026-11-06' });
    const antes = tarefasDepoisDaPublicacao([], null, amarelo5);
    const amarelo6 = { ...amarelo5, ciclo: '2026.4', publicada_em: '2027-01-08' };
    const depois = tarefasDepoisDaPublicacao(antes, amarelo5, amarelo6);
    // O Comitê de 08/01 conclui o "Acompanhar o caso no Comitê" e abre outro; as outras duas seguem as de antes.
    expect(depois.filter(tarefaAberta).map((t) => [t.chave, t.criada_em])).toEqual([
      ['contato_articulador', '2026-11-06'],
      ['observacao_formacao', '2026-11-06'],
      ['acompanhar_comite', '2027-01-08'],
    ]);
    expect(depois.find((t) => t.chave === 'acompanhar_comite')).toMatchObject({ concluida_em: '2027-01-08', evidencia: 'Decisão registrada no Comitê de 08/01/2027' });
    expect(new Set(depois.map((t) => t.id)).size).toBe(4);
  });

  describe('aplicarVermelhoAutomatico (o registro de um dado na sessão)', () => {
    const tranquilo = situacoes.find((s) => s.cor_vigente === 'verde' && s.ciclos.at(-1)?.resultado.cor === 'verde')!.municipio;
    const comReclamacao = (d: DadosSemaforo, data: string, tipo: 'leve' | 'reclamacao' = 'reclamacao'): DadosSemaforo => ({
      ...d,
      ocorrencias: [
        ...d.ocorrencias,
        {
          id: d.ocorrencias.length + 1000,
          municipio: tranquilo,
          data,
          registrada_em: `${data}T09:00:00-03:00`,
          respondida_em: null,
          origem: 'fluxo_unico',
          tipo,
        },
      ],
    });

    it('uma reclamação muda a cor oficial na hora, com as tarefas nascendo na data dela', () => {
      const depois = aplicarVermelhoAutomatico(comReclamacao(dados, '2026-12-03'), tranquilo, '2026-12-03');
      const s = avaliarMunicipio(depois, tranquilo);
      expect(s).toMatchObject({ cor_vigente: 'vermelho', aguardando_comite: true });
      expect(s.decisao_vigente).toMatchObject({ origem: 'vermelho_automatico', publicada_em: '2026-12-03', ciclo: '2026.4' });
      expect(depois.tarefas.filter((t) => t.municipio === tranquilo && t.criada_em === '2026-12-03')).toHaveLength(6);
    });

    it('sem vermelho na hora, nada muda', () => {
      const comLeve = comReclamacao(dados, '2026-12-03', 'leve');
      expect(aplicarVermelhoAutomatico(comLeve, tranquilo, '2026-12-03')).toBe(comLeve);
    });

    it('depois que o Comitê desfez, qualquer registro novo com a sugerida vermelha refaz o vermelho provisório (d3 p13)', () => {
      const vermelho = aplicarVermelhoAutomatico(comReclamacao(dados, '2026-12-03'), tranquilo, '2026-12-03');
      const desfeito: DadosSemaforo = {
        ...vermelho,
        decisoes: [
          ...vermelho.decisoes,
          decisao({ municipio: tranquilo, origem: 'comite_extraordinario', cor_publicada: 'amarelo', justificativa: 'Resolvido.', publicada_em: REF }),
        ],
      };
      expect(avaliarMunicipio(desfeito, tranquilo).cor_vigente).toBe('amarelo');
      // Uma ocorrência nova com o I4 ainda vermelho (o mesmo alerta de antes): o vermelho provisório volta, com as tarefas.
      const outra = comReclamacao(desfeito, REF);
      const deNovo = aplicarVermelhoAutomatico(outra, tranquilo, REF);
      expect(avaliarMunicipio(deNovo, tranquilo).decisao_vigente).toMatchObject({ origem: 'vermelho_automatico', publicada_em: REF });
      expect(deNovo.decisoes.filter((d) => d.municipio === tranquilo && d.origem === 'vermelho_automatico')).toHaveLength(2);
    });
  });

  it('criarTarefas e tarefasDepoisDaPublicacao dão ids seguidos a partir do maior', () => {
    expect(criarTarefas('amarelo', 1, REF, 10, undefined, { proximoComite: '2027-01-08' }).map((t) => t.id)).toEqual([10, 11, 12]);
  });
});

describe('os ids que o e2e da Integra usa (e2e/checklist/integra-telas.spec.ts)', () => {
  it('a ficha do vermelho com prazo hoje abre pelo id 5; o coordenador 101 tem municípios para mover e o 117 não tem', () => {
    const h = HISTORIAS_SEMAFORO.vermelho_prazo_hoje;
    expect(dados.municipios.find((m) => m.nome === h.nome && m.uf === h.uf)?.id).toBe(5);
    const carteira = (id: number) => ica.base.atendimentos.filter((a) => a.coordenador === id);
    expect(carteira(101).length).toBeGreaterThan(0);
    expect(carteira(117)).toEqual([]);
  });
});

describe('reuniões de escuta simuladas caem em dia útil (decisões 33, 34 e 48: os prazos contam em dias úteis)', () => {
  it('nenhuma reunião de escuta cai em sábado ou domingo', () => {
    const fimDeSemana = dados.reunioes.filter((r) => [0, 6].includes(new Date(`${r.data}T00:00:00Z`).getUTCDay()));
    expect(fimDeSemana.map((r) => r.data)).toEqual([]);
  });
});

describe('leitura do protótipo (Para validar): sair do vermelho pelo ciclo não encerra as tarefas do vermelho', () => {
  it('Sobral-CE, amarelo em recuperação, continua com a visita técnica do vermelho aberta até 14/01/2027 (decisão 57: nada some)', () => {
    const sobral = municipio(HISTORIAS_SEMAFORO.em_recuperacao);
    expect(avaliarMunicipio(dados, sobral.id).cor_vigente).toBe('amarelo');
    const abertas = dados.tarefas.filter((t) => t.municipio === sobral.id && t.cor === 'vermelho' && tarefaAberta(t));
    // O vermelho na hora veio com a 1ª resposta à pesquisa de 2026.2 (o link saiu em 06/07).
    expect(abertas.map((t) => [t.chave, t.criada_em, t.prazo_em])).toEqual([['visita_tecnica', '2026-07-14', '2027-01-14']]);
  });

  it('I4 e decisão 39 (Para validar): a ocorrência leve dos últimos dias do ciclo anterior ainda é um amarelo no ciclo atual; com a média e o NPS em amarelo, são três', () => {
    // A janela do Ciclo 4 (fim em 02/01/2027) começa em 03/10/2026, ainda no Ciclo 3 (até 19/10).
    const tranquilo = situacoes.find((s) => s.cor_vigente === 'verde' && s.ciclos.at(-1)?.resultado.cor === 'verde')!.municipio;
    const com: DadosSemaforo = {
      ...dados,
      ocorrencias: [
        ...dados.ocorrencias,
        { id: 99001, municipio: tranquilo, data: '2026-10-10', registrada_em: '2026-10-10T09:00:00-03:00', respondida_em: '2026-10-10T11:00:00-03:00', origem: 'fluxo_unico', tipo: 'leve' },
      ],
    };
    const atual = avaliarMunicipio(com, tranquilo).ciclos.at(-1)!.resultado;
    expect(atual.avaliacoes.find((a) => a.indicador === 'ocorrencias')).toMatchObject({ cor: 'amarelo', texto: '1 leve' });
    // A ocorrência de outro ciclo entra como um dos três amarelos "do mesmo ciclo" (Para validar).
    const r = classificar(
      {
        media_pesquisa: 3,
        nps: 8,
        cronograma: 100,
        ocorrencias: { leves: 1, reclamacoes: 0 },
        resposta_pesquisa: { ciclo_atual: true, ciclo_anterior: true },
      },
      [],
    );
    expect(r).toMatchObject({ cor: 'vermelho', motivo: 'tres_amarelos' });
  });

  it('d3 p14 (plano, pergunta 3): a devolutiva de Horizonte-CE (30/11) vence em 30 dias corridos, 30/12/2026', () => {
    const horizonte = municipio(HISTORIAS_SEMAFORO.vermelho_prazo_hoje);
    const devolutiva = dados.tarefas.find((t) => t.municipio === horizonte.id && t.chave === 'devolutiva' && tarefaAberta(t));
    expect(devolutiva).toMatchObject({ criada_em: '2026-11-30', prazo_em: '2026-12-30' });
  });
});

describe('rodada 4: correções dos dados simulados', () => {
  const ITAQUIRAI = { nome: 'Itaquiraí', uf: 'MS' };

  it('d3 p14: a cor publicada em 31/12/2026 dá a observação no ciclo (75 dias): 16/03/2027', () => {
    const observacao = criarTarefas('amarelo', 1, '2026-12-31', 1, undefined, { proximoComite: '2027-01-08' }).find((t) => t.chave === 'observacao_formacao');
    expect(observacao?.prazo_em).toBe('2027-03-16');
  });

  it('Itaquiraí-MS: antes do 1º ciclo do projeto (2026.2) não há cor sugerida; no 1º ciclo, o ciclo anterior fica sem dado', () => {
    const m = municipio(ITAQUIRAI);
    expect(m.projetos.map((p) => p.desde)).toEqual(m.projetos.map(() => '2026.2'));
    const ciclos = avaliarMunicipio(dados, m.id).ciclos;
    expect(ciclos.filter((c) => c.antes_do_projeto).map((c) => c.ciclo)).toEqual(['2025.2', '2025.3', '2025.4', '2026.1']);
    // Antes do projeto, não respondeu é "sem dado"; no 1º ciclo, o ciclo anterior também.
    expect(valoresDoCiclo(dados, m.id, '2026.1', periodoDoCiclo('2026.1').fim).resposta_pesquisa).toEqual({ ciclo_atual: null, ciclo_anterior: null });
    expect(valoresDoCiclo(dados, m.id, '2026.2', periodoDoCiclo('2026.2').fim).resposta_pesquisa.ciclo_anterior).toBeNull();
    // Os outros municípios têm projeto desde antes do histórico.
    const outros = situacoes.filter((s) => s.municipio !== m.id);
    expect(outros.flatMap((s) => s.ciclos.filter((c) => c.antes_do_projeto))).toEqual([]);
  });

  it('os ids de reuniões, respostas, relatórios, ocorrências e tarefas são únicos', () => {
    for (const lista of [dados.reunioes, dados.respostas, dados.relatorios, dados.ocorrencias, dados.tarefas]) {
      const ids = lista.map((x) => x.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('nenhum município tem duas reuniões de escuta a menos de 30 dias uma da outra', () => {
    const perto: string[] = [];
    for (const m of dados.municipios) {
      const datas = dados.reunioes.filter((r) => r.municipio === m.id).map((r) => r.data).sort();
      for (let i = 1; i < datas.length; i++) {
        const dias = (Date.parse(datas[i]!) - Date.parse(datas[i - 1]!)) / 86_400_000;
        if (dias < 30) perto.push(`${m.nome}-${m.uf}: ${datas[i - 1]} e ${datas[i]}`);
      }
    }
    expect(perto).toEqual([]);
  });

  it('a periodicidade da reunião vem da cor em vigor no dia: semestral no verde, trimestral no amarelo e no vermelho', () => {
    for (const r of dados.reunioes) {
      const cor = dados.decisoes.filter((d) => d.municipio === r.municipio && d.publicada_em <= r.data).at(-1)?.cor_publicada ?? 'verde';
      expect(r.periodicidade, `${r.municipio} ${r.data}`).toBe(cor === 'verde' ? 'semestral' : 'trimestral');
    }
  });

  it('Horizonte-CE: uma reunião de escuta só depois da reclamação, a de 04/12, com a ata a registrar', () => {
    const h = municipio(HISTORIAS_SEMAFORO.vermelho_prazo_hoje);
    const recentes = dados.reunioes.filter((r) => r.municipio === h.id && r.data >= '2026-11-01');
    expect(recentes.map((r) => [r.data, r.ata_em])).toEqual([['2026-12-04', null]]);
  });
});

describe('momentosReservados: o que a Tela 9 registrou no momento reservado, para a aba da Ficha', () => {
  const base = { municipio: 7, periodicidade: 'trimestral', ata_em: null, cronograma_confirmado: false, encaminhamentos: '' } as const;
  const reservado = (registrado_em: string, percepcoes: string) => ({ registrado_em, percepcoes, ocorrencias: [{ descricao: 'Pediu outro horário', tipo: 'leve' as const }] });
  const reunioes: ReuniaoEscuta[] = [
    { ...base, id: 1, data: '2026-08-10', reservado: reservado('2026-08-10', 'Antiga') },
    { ...base, id: 2, data: '2026-11-20', reservado: reservado('2026-11-20', 'Nova') },
    { ...base, id: 3, data: '2026-11-25' },
    { ...base, id: 4, municipio: 8, data: '2026-11-21', reservado: reservado('2026-11-21', 'Outro município') },
  ];

  it('lista só as reuniões do município com o momento reservado registrado, da mais nova à mais antiga', () => {
    expect(momentosReservados({ reunioes }, 7)).toEqual([
      { reuniao: 2, data: '2026-11-20', ...reservado('2026-11-20', 'Nova') },
      { reuniao: 1, data: '2026-08-10', ...reservado('2026-08-10', 'Antiga') },
    ]);
  });

  it('sem reuniões, nada', () => {
    expect(momentosReservados({}, 7)).toEqual([]);
  });
});
