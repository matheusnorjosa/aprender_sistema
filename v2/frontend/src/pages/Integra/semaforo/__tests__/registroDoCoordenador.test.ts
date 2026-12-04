/**
 * O registro do coordenador e do formador (telas 7.0 e 7.2): o caminho de início no município, o plano gerado pela ficha
 * E, o que cada perfil registra e a demonstração do gerador (D27).
 */
import { describe, expect, it } from 'vitest';

import { previaDoIndicador3 } from '../coordenador';
import { DEMONSTRACAO_DO_COORDENADOR, gerarDadosSemaforo } from '../dados';
import {
  atividadesARegistrar,
  cicloEDia,
  confirmarAlinhamento,
  coordenadorComMaisMunicipios,
  familiasDoPerfil,
  gerarPlano,
  iniciosEmAndamento,
  iniciosNoMunicipio,
  informarAlinhamento,
  passosDoInicio,
  prazosDaArticulacao,
  previaDoPlano,
  previstoParaHoje,
  registrarAtividade,
  registrarEtapa,
} from '../registroDoCoordenador';

const dados = gerarDadosSemaforo();
const hoje = dados.data_referencia;
const demo = coordenadorComMaisMunicipios(dados.municipios);
const idDe = ({ nome, uf }: { nome: string; uf: string }): number => dados.municipios.find((m) => m.nome === nome && m.uf === uf)!.id;
const novo = idDe(DEMONSTRACAO_DO_COORDENADOR.municipio_novo);
const canarana = idDe(DEMONSTRACAO_DO_COORDENADOR.previsto_hoje);

describe('a demonstração do gerador (D27)', () => {
  it('o município novo entra na carteira com o projeto novo e um só início em andamento', () => {
    const m = dados.municipios.find((x) => x.id === novo)!;
    // O id que o e2e da Integra abre (`MUNICIPIO_NOVO` em `e2e/checklist/integra-telas.spec.ts`).
    expect(novo).toBe(72);
    expect(m.projetos.at(-1)).toMatchObject({ id: 20001, nome: 'TEMA', coordenador: demo, desde: dados.ciclo_atual });
    expect(iniciosEmAndamento(dados).map((i) => [i.municipio, i.coordenador])).toEqual([[novo, demo]]);
  });

  it('o 1º contato está feito, o alinhamento confirmado e a articulação é o "fazer agora"', () => {
    const [inicio] = iniciosNoMunicipio(dados, { municipio: novo, coordenador: demo });
    expect(inicio!.informado.data).toBe('2026-11-23');
    expect(inicio!.contato.data_planejada).toBe('2026-11-30');
    expect(inicio!.contatoFeito?.data).toBe('2026-11-26');
    expect(inicio!.alinhamento).toMatchObject({ data: '2026-12-04', confirmada_em: '2026-12-01' });
    expect(passosDoInicio(inicio!, hoje)).toEqual(['feito', 'feito', 'fazer_agora', 'a_seguir']);
    expect(prazosDaArticulacao('2026-12-04')).toEqual({ remota: '2026-12-11', presencial: '2026-12-18' });
  });

  it('a atividade de estudo de Canarana fica para hoje: é o "previsto para hoje" da 7.2', () => {
    const previsto = previstoParaHoje(dados, demo, 'coordenador', hoje);
    expect(previsto?.quando).toEqual({ tipo: 'hoje' });
    expect(previsto?.atividade.acao).toMatchObject({ municipio: canarana, acao: 31, familia: 'A', modalidade: 'remota', carga_horaria: 4 });
  });
});

describe('o caminho de início (Tela 7.0)', () => {
  const [inicio] = iniciosNoMunicipio(dados, { municipio: novo, coordenador: demo });

  it('a prévia do plano conta os dias úteis com os feriados nacionais e do Ceará (D31 e E-6)', () => {
    // No PDF, 10/03/2026 → 08/04 (ilustrativo); com 19/03, 25/03 e a Sexta-feira Santa, 10/04.
    expect(previaDoPlano('2026-03-10').primeira).toBe('2026-04-10');
    expect(previaDoPlano('2026-12-04')).toEqual({ primeira: '2027-01-05', segunda: '2027-02-18' });
  });

  it('a gestora cria o alinhamento, o coordenador confirma (E-4); sem confirmar, o passo 2 é o "fazer agora"', () => {
    const semAlinhamento = { ...dados, datas_ancora: dados.datas_ancora.filter((d) => d.id !== inicio!.alinhamento!.id) };
    const [sem] = iniciosNoMunicipio(semAlinhamento, { municipio: novo, coordenador: demo });
    expect(passosDoInicio(sem!, hoje)).toEqual(['feito', 'fazer_agora', 'a_seguir', 'a_seguir']);
    const informado = informarAlinhamento(semAlinhamento, sem!, '2026-12-04');
    const [aConfirmar] = iniciosNoMunicipio(informado, { municipio: novo, coordenador: demo });
    expect(aConfirmar!.alinhamento?.confirmada_em).toBeNull();
    expect(passosDoInicio(aConfirmar!, hoje)[1]).toBe('fazer_agora');
    const [confirmado] = iniciosNoMunicipio(confirmarAlinhamento(informado, aConfirmar!, hoje), { municipio: novo, coordenador: demo });
    expect(passosDoInicio(confirmado!, hoje)).toEqual(['feito', 'feito', 'fazer_agora', 'a_seguir']);
  });

  it('a ficha E da articulação gera o plano: ações 5 a 32 com data, os 4 cartões e as datas-âncora (N48)', () => {
    const depois = gerarPlano(dados, inicio!, '2027-02-08', {
      data: hoje,
      modalidade: 'remota',
      conduzido_por: 'coordenador',
      evidencia: 'ata da reunião',
      houve_ocorrencia: false,
    });
    const doPlano = depois.acoes_plano.filter((a) => a.municipio === novo && a.coordenador === demo);
    expect(doPlano.map((a) => a.acao).sort((a, b) => a - b)).toEqual(Array.from({ length: 30 }, (_, i) => i + 3));
    expect(doPlano.find((a) => a.acao === 5)?.data_planejada).toBe('2027-01-05');
    expect(doPlano.find((a) => a.acao === 4)?.situacao).toBe('concluida');
    expect(depois.cartoes.filter((k) => k.municipio === novo && k.coordenador === demo)).toHaveLength(4);
    expect(depois.datas_ancora.filter((d) => d.municipio === novo && d.coordenador === demo).map((d) => d.tipo)).toEqual([
      'coordenador_informado',
      'reuniao_alinhamento',
      'inicio_em_sala',
      'inicio_semestre',
    ]);
    const [gerado] = iniciosNoMunicipio(depois, { municipio: novo, coordenador: demo });
    expect(passosDoInicio(gerado!, hoje)).toEqual(['feito', 'feito', 'feito', 'feito']);
    expect(iniciosEmAndamento(depois)).toEqual([]);
    expect(new Set(depois.acoes_plano.map((a) => a.id)).size).toBe(depois.acoes_plano.length);
  });

  it('o início em sala depois de agosto leva o 2º semestre para o ano seguinte: nenhuma ação nasce no passado nem pesa no Ciclo 4', () => {
    const registro = { data: hoje, modalidade: 'remota' as const, conduzido_por: 'coordenador' as const, evidencia: 'ata da reunião', houve_ocorrencia: false };
    const depois = gerarPlano(dados, inicio!, '2026-12-14', registro);
    const novas = depois.acoes_plano.filter((a) => a.municipio === novo && a.coordenador === demo && a.acao >= 5);
    expect(novas).toHaveLength(28);
    expect(novas.filter((a) => a.data_planejada < hoje)).toEqual([]);
    const data = (acao: number): string => novas.find((a) => a.acao === acao)!.data_planejada;
    expect(data(22) > data(17)).toBe(true);
    expect(depois.datas_ancora.filter((d) => d.municipio === novo && d.coordenador === demo && d.tipo === 'inicio_semestre').map((d) => d.data)).toEqual(['2027-08-03']);
    const previstas = (c: typeof dados): number => {
      const p = previaDoIndicador3(c, dados.ciclo_atual, hoje, { municipio: novo });
      return p.formacoes_previstas + p.visitas_previstas;
    };
    expect(previstas({ ...dados, ...depois })).toBe(previstas(dados));
  });
});

describe('o registro rápido (Tela 7.2)', () => {
  it('cada pessoa só vê a etapa que é sua: o formador registra A e a compilação do C; o coordenador, o resto', () => {
    expect(familiasDoPerfil('formador')).toEqual(['A', 'C']);
    expect(familiasDoPerfil('coordenador')).toEqual(['A', 'C', 'D', 'E']);
    const k = dados.cartoes.find((x) => x.coordenador === demo && x.familia === 'C')!;
    const aberto = { ...dados, cartoes: dados.cartoes.map((x) => (x.id === k.id ? { ...x, etapas: [x.etapas[0], { ...x.etapas[1], data: null }, { ...x.etapas[2], data: null }] as typeof x.etapas } : x)) };
    const doFormador = atividadesARegistrar(aberto, demo, 'formador', 'C');
    expect(doFormador.map((a) => [a.cartao?.id, a.etapa])).toEqual([[k.id, 1]]);
    expect(atividadesARegistrar(aberto, demo, 'coordenador', 'C').some((a) => a.cartao?.id === k.id)).toBe(false);
    const compilado = registrarEtapa(aberto, k, 1, hoje, 'compilação da visita');
    expect(atividadesARegistrar(compilado, demo, 'coordenador', 'C').find((a) => a.cartao?.id === k.id)?.etapa).toBe(2);
  });

  it('a ficha A sobe a prévia do Indicador 3 de Canarana de 50% para 100% e abre o feedback (B)', () => {
    const { atividade } = previstoParaHoje(dados, demo, 'coordenador', hoje)!;
    const antes = previaDoIndicador3(dados, dados.ciclo_atual, hoje, { municipio: canarana });
    const depois = registrarAtividade(dados, atividade.acao, {
      data: hoje,
      modalidade: 'remota',
      conduzido_por: 'formador',
      inscritos: 32,
      presentes: 28,
      evidencia: 'lista.jpg',
      houve_ocorrencia: false,
      pre_preenchida_por: 'evento_do_sistema',
    });
    expect(antes.percentual).toBe(50);
    expect(previaDoIndicador3(depois, dados.ciclo_atual, hoje, { municipio: canarana }).percentual).toBe(100);
    expect(depois.registros.at(-1)).toMatchObject({ familia: 'A', inscritos: 32, presentes: 28, pre_preenchida_por: 'evento_do_sistema' });
    expect(atividadesARegistrar(depois, demo, 'coordenador', 'A').some((a) => a.acao.id === atividade.acao.id)).toBe(false);
  });

  it('a faixa do celular diz o ciclo e o dia', () => {
    expect(cicloEDia('2026.4', '2026-12-07')).toBe('Ciclo 4 · dia 49');
  });
});
