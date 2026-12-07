/**
 * O registro do coordenador e do formador (telas 7.0 e 7.2): o caminho de início no município, o plano gerado pela ficha
 * E, o que cada perfil registra e a demonstração do gerador (D27).
 */
import { describe, expect, it } from 'vitest';

import { avisosDaDemonstracao, avisosDoPerfil } from '../avisos';
import { coordenadorDaDemonstracao } from '../cicloDoCoordenador';
import { previaDoIndicador3 } from '../coordenador';
import { DEMONSTRACAO_DO_COORDENADOR, gerarDadosSemaforo } from '../dados';
import { somarDiasUteisComFeriados } from '../feriados';
import {
  acaoDaEtapa,
  articulacaoLiberada,
  atividadesARegistrar,
  cicloEDia,
  confirmarAlinhamento,
  familiasDoPerfil,
  feedbackDa,
  gerarPlano,
  iniciosEmAndamento,
  iniciosNoMunicipio,
  informarAlinhamento,
  passosDoInicio,
  PRAZO_DA_ETAPA,
  prazoDe,
  PRAZOS_DO_INICIO,
  prazosDaArticulacao,
  previaDoPlano,
  previstoParaHoje,
  registrarAtividade,
  registrarContato,
  registrarEtapa,
  registrarInicio,
} from '../registroDoCoordenador';

const dados = gerarDadosSemaforo();
const hoje = dados.data_referencia;
const demo = coordenadorDaDemonstracao(dados);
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

  it('as ações 1 e 2 estão feitas, o alinhamento confirmado e o 1º contato é o "fazer agora"', () => {
    const [inicio] = iniciosNoMunicipio(dados, { municipio: novo, coordenador: demo });
    expect(inicio!.informado).toMatchObject({ data: '2026-12-02', comercial: { ordem: '2026-11-03', entrega: '2026-11-23', boas_vindas: '2026-12-02' } });
    expect(inicio!.contato.data_planejada).toBe('2026-12-09');
    expect(inicio!.contatoFeito).toBeNull();
    expect(inicio!.alinhamento).toMatchObject({ data: '2026-12-04', confirmada_em: '2026-12-03' });
    expect(passosDoInicio(inicio!, hoje)).toEqual(['fazer_agora', 'feito', 'a_seguir', 'a_seguir']);
    const meus = avisosDoPerfil(avisosDaDemonstracao(dados, []), 'coordenador', new Set([novo]), demo);
    expect(meus.map((a) => a.texto)).toContain('Campo Largo-PR entrou na sua carteira: 1º contato com a SME até 09/12.');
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
    expect(passosDoInicio(sem!, hoje)).toEqual(['fazer_agora', 'a_seguir', 'a_seguir', 'a_seguir']);
    const informado = informarAlinhamento(semAlinhamento, sem!, '2026-12-04', hoje);
    const [aConfirmar] = iniciosNoMunicipio(informado, { municipio: novo, coordenador: demo });
    expect(aConfirmar!.alinhamento?.confirmada_em).toBeNull();
    expect(passosDoInicio(aConfirmar!, hoje)[1]).toBe('a_seguir');
    const [confirmado] = iniciosNoMunicipio(confirmarAlinhamento(informado, aConfirmar!, hoje), { municipio: novo, coordenador: demo });
    expect(passosDoInicio(confirmado!, hoje)).toEqual(['fazer_agora', 'feito', 'a_seguir', 'a_seguir']);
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
    expect(passosDoInicio(gerado!, hoje)).toEqual(['fazer_agora', 'feito', 'feito', 'feito']);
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

  it.each(['2027-07-15', '2027-08-02', '2027-08-04'])('início em sala em %s: o 2º semestre começa depois do 1º, na ordem das ações, sem ação no passado', (sala) => {
    const registro = { data: hoje, modalidade: 'remota' as const, conduzido_por: 'coordenador' as const, evidencia: 'ata da reunião', houve_ocorrencia: false };
    const depois = gerarPlano(dados, inicio!, sala, registro);
    const novas = depois.acoes_plano.filter((a) => a.municipio === novo && a.coordenador === demo && a.acao >= 5);
    const data = (acao: number): string => novas.find((a) => a.acao === acao)!.data_planejada;
    expect(data(12) < data(19)).toBe(true);
    expect(data(9) < data(24)).toBe(true);
    expect(data(17) < data(22)).toBe(true);
    expect(novas.filter((a) => a.data_planejada < hoje)).toEqual([]);
    // O 2º semestre começa na 1ª semana útil de agosto seguinte ao fim do 1º: no máximo um ano depois do início em sala.
    const semestre = depois.datas_ancora.find((d) => d.municipio === novo && d.coordenador === demo && d.tipo === 'inicio_semestre')!.data;
    expect(semestre.slice(5, 7)).toBe('08');
    expect(Number(semestre.slice(0, 4)) - Number(sala.slice(0, 4))).toBeLessThanOrEqual(1);
  });

  it('dois informados do mesmo par: o mais antigo não pega o contato e a articulação do ano seguinte', () => {
    const informados = dados.datas_ancora.filter((d) => d.tipo === 'coordenador_informado');
    const doPar = (d: (typeof informados)[number]) => informados.filter((o) => o.municipio === d.municipio && o.coordenador === d.coordenador);
    const par = informados.find((d) => doPar(d).length > 1)!;
    const [antigo, novoInformado] = doPar(par).sort((a, b) => a.data.localeCompare(b.data));
    // O plano do ano do informado antigo não tem as ações 3 e 4: as do ano seguinte são do informado novo.
    const inicios = iniciosNoMunicipio(dados, { municipio: par.municipio, coordenador: par.coordenador });
    expect(inicios.map((i) => i.informado.data)).toEqual([novoInformado!.data]);
    expect(inicios.some((i) => i.informado.id === antigo!.id)).toBe(false);
    // No conjunto todo: um contato e uma articulação por início, entre o informado e o informado seguinte do par.
    const todos = iniciosNoMunicipio(dados);
    expect(new Set(todos.map((i) => i.contato.id)).size).toBe(todos.length);
    expect(new Set(todos.map((i) => i.articulacao.id)).size).toBe(todos.length);
  });
});

describe('o registro rápido (Tela 7.2)', () => {
  it('cada pessoa só vê a etapa que é sua: o formador registra A e a compilação do C; o coordenador, o resto', () => {
    expect(familiasDoPerfil('formador')).toEqual(['A', 'C']);
    expect(familiasDoPerfil('coordenador')).toEqual(['A', 'C', 'D', 'E']);
    const k = dados.cartoes.find((x) => x.coordenador === demo && x.familia === 'C')!;
    const aberto = { ...dados, cartoes: dados.cartoes.map((x) => (x.id === k.id ? { ...x, etapas: [x.etapas[0], { ...x.etapas[1], data: null }, { ...x.etapas[2], data: null }] as typeof x.etapas } : x)) };
    const doFormador = atividadesARegistrar(aberto, demo, 'formador', 'C');
    expect(doFormador.map((a) => [a.cartao?.id, a.etapa])).toContainEqual([k.id, 1]);
    expect(atividadesARegistrar(aberto, demo, 'coordenador', 'C').some((a) => a.cartao?.id === k.id)).toBe(false);
    const compilado = registrarEtapa(aberto, k, 1, hoje, 'compilação da visita', hoje);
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
    }, hoje);
    expect(antes.percentual).toBe(50);
    expect(previaDoIndicador3(depois, dados.ciclo_atual, hoje, { municipio: canarana }).percentual).toBe(100);
    expect(depois.registros.at(-1)).toMatchObject({ familia: 'A', inscritos: 32, presentes: 28, pre_preenchida_por: 'evento_do_sistema' });
    expect(atividadesARegistrar(depois, demo, 'coordenador', 'A').some((a) => a.acao.id === atividade.acao.id)).toBe(false);
  });

  it('a formação registrada noutra data leva o prazo do feedback (B) do plano para 5 dias úteis depois dela', () => {
    const { atividade } = previstoParaHoje(dados, demo, 'coordenador', hoje)!;
    const depois = registrarAtividade(dados, atividade.acao, {
      data: '2026-12-02',
      modalidade: 'remota',
      conduzido_por: 'formador',
      inscritos: 20,
      presentes: 18,
      evidencia: 'lista.jpg',
      houve_ocorrencia: false,
    }, hoje);
    const feedback = depois.acoes_plano.find((a) => a.municipio === canarana && a.coordenador === demo && a.acao === feedbackDa(atividade.acao.acao) && a.data_planejada >= atividade.acao.data_planejada)!;
    expect(prazoDe(feedback)).toBe(somarDiasUteisComFeriados('2026-12-02', PRAZOS_DO_INICIO.feedback));
    // Na véspera do prazo (5 dias úteis), a situação é "atenção".
    expect(feedback.situacao).toBe('atencao');
  });

  it('a etapa registrada leva o prazo da etapa seguinte do cartão para o mesmo prazo que a confirmação mostra', () => {
    const k = dados.cartoes.find((x) => x.coordenador === demo && x.familia === 'D')!;
    const aberto = { ...dados, cartoes: dados.cartoes.map((x) => (x.id === k.id ? { ...x, etapas: [x.etapas[0], { ...x.etapas[1], data: null }, { ...x.etapas[2], data: null }] as typeof x.etapas } : x)) };
    const depois = registrarEtapa(aberto, k, 1, hoje, 'planilha.xlsx', hoje);
    expect(prazoDe(acaoDaEtapa(depois, k, 2)!)).toBe(somarDiasUteisComFeriados(hoje, PRAZO_DA_ETAPA.D));
    expect(acaoDaEtapa(depois, k, 2)!.situacao).toBe('no_prazo');
  });

  it('a faixa do celular diz o ciclo e o dia', () => {
    expect(cicloEDia('2026.4', '2026-12-07')).toBe('Ciclo 4 · dia 49');
  });
});

describe('o início dos 32 passos (Tela 8, ações 1 e 2)', () => {
  const sobral = idDe({ nome: 'Sobral', uf: 'CE' });
  const pedido = { municipio: sobral, coordenador: demo, ordem: '2026-11-03', entrega: '2026-11-23', boas_vindas: '2026-12-04', nova_venda: false };

  it('registrar o passo 2 abre o início na 7.0: informado hoje, a ação 3 em 5 dias úteis, o projeto e o aviso no sino', () => {
    const depois = registrarInicio(dados, pedido, hoje);
    const [inicio] = iniciosNoMunicipio(depois, { municipio: sobral, coordenador: demo });
    expect(inicio!.informado).toMatchObject({ data: hoje, comercial: { ordem: '2026-11-03', entrega: '2026-11-23', boas_vindas: '2026-12-04', nova_venda: false } });
    expect(inicio!.contato).toMatchObject({ acao: 3, familia: 'E', prazo: somarDiasUteisComFeriados(hoje, 5) });
    expect(inicio!.contatoFeito).toBeNull();
    expect(inicio!.alinhamento).toBeNull();
    // Sem alinhamento, a ação 4 fica com um prazo provisório: o contato e mais a articulação virtual.
    expect(inicio!.articulacao.prazo).toBe(somarDiasUteisComFeriados(hoje, 10));
    expect(depois.municipios.find((m) => m.id === sobral)!.projetos.at(-1)).toMatchObject({ nome: 'a definir', coordenador: demo, desde: dados.ciclo_atual });
    const avisos = avisosDaDemonstracao({ ...dados, ...depois }, []);
    const carteira = new Set(depois.municipios.filter((m) => m.projetos.some((p) => p.coordenador === demo)).map((m) => m.id));
    expect(avisosDoPerfil(avisos, 'coordenador', carteira, demo).map((a) => a.texto)).toContain('Sobral-CE entrou na sua carteira: 1º contato com a SME até 14/12.');
    expect(new Set(depois.acoes_plano.map((a) => a.id)).size).toBe(depois.acoes_plano.length);
  });

  it('a data do alinhamento leva a ação 4 para 5 dias úteis depois dela', () => {
    const depois = registrarInicio(dados, pedido, hoje);
    const [inicio] = iniciosNoMunicipio(depois, { municipio: sobral, coordenador: demo });
    const [alinhado] = iniciosNoMunicipio(informarAlinhamento(depois, inicio!, '2026-12-08', hoje), { municipio: sobral, coordenador: demo });
    expect(alinhado!.articulacao).toMatchObject({ prazo: prazosDaArticulacao('2026-12-08').remota, data_planejada: prazosDaArticulacao('2026-12-08').remota });
  });

  it('nem muitos inícios para outro coordenador trocam o coordenador da porta da demonstração', () => {
    for (const c of dados.coordenadores) {
      // Um início em cada município: de longe, a maior carteira.
      const depois = dados.municipios.reduce((d, m) => ({ ...d, ...registrarInicio(d, { ...pedido, municipio: m.id, coordenador: c.id }, hoje) }), dados);
      expect(coordenadorDaDemonstracao(depois), c.nome).toBe(demo);
    }
  });
});

describe('o 1º contato e a liberação da ação 4 (Tela 7.0, desenho de 07/12)', () => {
  const doNovo = (c: Parameters<typeof iniciosNoMunicipio>[0]) => iniciosNoMunicipio(c, { municipio: novo, coordenador: demo })[0]!;
  const inicio = doNovo(dados);
  const contato = { data: hoje, canal: 'telefone' as const, com_quem: 'Secretária de Educação' };

  it('"Reunião marcada" conclui a ação 3 e guarda a data e o formato para a 4', () => {
    const depois = doNovo(registrarContato(dados, inicio, { ...contato, resultado: 'marcada', reuniao: { data: '2026-12-16', modalidade: 'presencial' } }, hoje));
    expect(depois.contato.situacao).toBe('concluida');
    expect(depois.contatoFeito).toMatchObject({ data: hoje, canal: 'telefone', evidencia: 'Secretária de Educação', reuniao_marcada: { data: '2026-12-16', modalidade: 'presencial' } });
    // Marcada para 16/12: a ação 4 espera o dia.
    expect(articulacaoLiberada(depois, hoje)).toBe(false);
    expect(articulacaoLiberada(depois, '2026-12-16')).toBe(true);
  });

  it('"Ainda sem data" conclui a ação 3 sem nada para preencher a 4', () => {
    const depois = doNovo(registrarContato(dados, inicio, { ...contato, resultado: 'sem_data' }, hoje));
    expect(depois.contato.situacao).toBe('concluida');
    expect(depois.contatoFeito).not.toBeNull();
    expect(depois.contatoFeito!.reuniao_marcada).toBeUndefined();
  });

  it('"Sem contato" registra a tentativa, e a ação 3 continua aberta', () => {
    const coletas = registrarContato(dados, inicio, { ...contato, resultado: 'sem_contato' }, hoje);
    const depois = doNovo(coletas);
    expect(depois.contatoFeito).toBeNull();
    expect(depois.contato.situacao).toBe(inicio.contato.situacao);
    expect(depois.contato.tentativas).toEqual([{ data: hoje, canal: 'telefone' }]);
    expect(coletas.registros).toHaveLength(dados.registros.length);
    expect(articulacaoLiberada(depois, hoje)).toBe(false);
    expect(doNovo(registrarContato(coletas, depois, { ...contato, resultado: 'sem_contato' }, hoje)).contato.tentativas).toHaveLength(2);
  });

  it('a ação 4 libera depois da 3 e com a data do alinhamento (a mesma exigência de `gerarPlano`)', () => {
    expect(articulacaoLiberada(inicio, hoje)).toBe(false);
    const semAlinhamento = { ...dados, datas_ancora: dados.datas_ancora.filter((d) => d.id !== inicio.alinhamento!.id) };
    const semData = doNovo(registrarContato(semAlinhamento, doNovo(semAlinhamento), { ...contato, resultado: 'sem_data' }, hoje));
    expect(articulacaoLiberada(semData, hoje)).toBe(false);
  });
});
