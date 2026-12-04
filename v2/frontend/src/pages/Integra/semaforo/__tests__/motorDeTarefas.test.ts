/**
 * O motor de tarefas do Desenho V3 (p. 14; motor2, PR F): os prazos (48 h corridas, dias corridos, dias úteis com
 * feriados), sem tarefa repetida aberta, as abertas que continuam, a série do acompanhamento quinzenal (decisão 13) e o
 * "Acompanhar o caso no Comitê" que a decisão seguinte conclui.
 */
import { describe, expect, it } from 'vitest';

import { concluirTarefaNaLista, gerarDadosSemaforo, HISTORIAS_SEMAFORO, proximoComite, tarefasDepoisDaPublicacao } from '../dados';
import { criarTarefas, estadoDaTarefa, respostaPorCor, tarefaAberta } from '../regras';
import type { DecisaoComite, TarefaResposta } from '../tipos';

const decisao = (cor: DecisaoComite['cor_publicada'], publicada_em: string, extra: Partial<DecisaoComite> = {}): DecisaoComite => ({
  municipio: 1,
  ciclo: '2026.4',
  cor_sugerida: cor,
  cor_publicada: cor,
  justificativa: null,
  publicada_em,
  origem: 'comite_ordinario',
  ...extra,
});
const prazos = (lista: readonly TarefaResposta[]): Record<string, string> => Object.fromEntries(lista.map((t) => [t.chave, t.prazo_em]));

describe('motor de tarefas (d3 p14)', () => {
  it('a tabela: quem age, a tarefa, o prazo e a evidência que conclui, por cor', () => {
    const r = respostaPorCor();
    expect(r.verde.tarefas).toEqual([]);
    expect(r.amarelo.tarefas.map((t) => [t.titulo, t.prazo_texto, t.quem_age, t.evidencia])).toEqual([
      ['Contato com o articulador', 'em até 10 dias úteis', 'Gestora de referência', 'Registro do contato'],
      ['Observação de formação', 'no ciclo (75 dias)', 'Gestora pedagógica / coordenador(es)', 'Observação registrada'],
      ['Acompanhar o caso no Comitê', 'até o próximo Comitê', 'Comitê', 'Decisão registrada'],
    ]);
    expect(r.vermelho.tarefas.map((t) => [t.titulo, t.prazo_texto, t.evidencia])).toEqual([
      ['Contato com a Secretaria', 'em 48 h', 'Registro do contato'],
      ['Reunião com a Secretaria', 'em 5 dias', 'Ata registrada'],
      ['Plano de ação pactuado', 'em 15 dias', 'Plano cadastrado'],
      ['Devolutiva', 'em 30 dias', 'Registro da devolutiva'],
      ['Acompanhamento quinzenal', 'a cada 15 dias, até sair do vermelho', 'Registro de cada acompanhamento'],
      ['Visita técnica', 'no semestre', 'Relatório de visita'],
    ]);
  });

  it('regra 1: 48 h corridas com a hora; dias corridos e meses no fim de semana passam ao dia útil seguinte', () => {
    // Vermelho em 30/11/2026 (segunda): 48 h vão a 02/12 às 9h; 5 dias dão 05/12, um sábado, e o prazo é a segunda, 07/12.
    expect(prazos(criarTarefas('vermelho', 1, '2026-11-30', 1, undefined, { proximoComite: '2027-01-08' }))).toEqual({
      contato_48h: '2026-12-02T09:00',
      reuniao_secretaria: '2026-12-07',
      plano_acao: '2026-12-15',
      devolutiva: '2026-12-30',
      acompanhamento_quinzenal: '2026-12-15',
      // 30/05/2027 é domingo.
      visita_tecnica: '2027-05-31',
    });
  });

  it('regra 1: dias úteis com os feriados nacionais e do Ceará (20/11, Consciência Negra, não conta)', () => {
    const [contato] = criarTarefas('amarelo', 1, '2026-11-06', 1, undefined, { proximoComite: '2027-01-08' });
    expect(contato).toMatchObject({ chave: 'contato_articulador', prazo_em: '2026-11-23' });
  });

  it('o prazo com hora conta pelo dia: vence hoje até a meia-noite, vencida no dia seguinte', () => {
    const [contato] = criarTarefas('vermelho', 1, '2026-12-05', 1, undefined, { proximoComite: '2027-01-08' });
    expect(contato!.prazo_em).toBe('2026-12-07T09:00');
    expect(estadoDaTarefa(contato!, '2026-12-06')).toBe('no_prazo');
    expect(estadoDaTarefa(contato!, '2026-12-07')).toBe('vence_hoje');
    expect(estadoDaTarefa(contato!, '2026-12-08')).toBe('vencida');
  });

  it('"Próximo Comitê": depois do ordinário, o do ciclo seguinte; depois do vermelho na hora, o ordinário do mesmo ciclo', () => {
    // O relatório do Ciclo 4 · 2026 vence em 08/01/2027; o do Ciclo 1 · 2027, depois dele.
    expect(proximoComite({ ciclo: '2026.4', origem: 'vermelho_automatico' })).toBe('2027-01-08');
    expect(proximoComite({ ciclo: '2026.3', origem: 'comite_ordinario' })).toBe('2027-01-08');
  });

  it('regra 5 e regra 3: sem tarefa repetida aberta; mudar de cor não cancela as abertas', () => {
    const vermelho = decisao('vermelho', '2026-11-30', { origem: 'vermelho_automatico' });
    const depois = tarefasDepoisDaPublicacao([], null, vermelho);
    expect(depois.map((t) => t.chave)).toEqual(['contato_48h', 'reuniao_secretaria', 'plano_acao', 'devolutiva', 'acompanhamento_quinzenal', 'visita_tecnica']);

    // O Comitê publica amarelo no mesmo ciclo: as do vermelho continuam abertas, menos a série quinzenal (decisão 13).
    const amarelo = tarefasDepoisDaPublicacao(depois, vermelho, decisao('amarelo', '2026-12-07', { origem: 'comite_extraordinario', cor_sugerida: 'vermelho' }));
    const doVermelho = amarelo.filter((t) => t.cor === 'vermelho');
    expect(doVermelho.filter(tarefaAberta).map((t) => t.chave)).toEqual(['contato_48h', 'reuniao_secretaria', 'plano_acao', 'devolutiva', 'visita_tecnica']);
    expect(amarelo.find((t) => t.chave === 'acompanhamento_quinzenal')?.encerramento).toEqual({ motivo: 'serie_encerrada', em: '2026-12-07' });
    expect(amarelo.filter((t) => t.cor === 'amarelo').map((t) => t.chave)).toEqual(['contato_articulador', 'observacao_formacao', 'acompanhar_comite']);

    // De novo vermelho: só nascem as que não estão abertas (a série quinzenal recomeça).
    const outraVez = tarefasDepoisDaPublicacao(amarelo, decisao('amarelo', '2026-12-07'), decisao('vermelho', '2027-01-15', { ciclo: '2027.1' }));
    expect(outraVez.slice(amarelo.length).map((t) => t.chave)).toEqual(['acompanhamento_quinzenal']);
  });

  it('"Acompanhar o caso no Comitê" se conclui com a decisão do Comitê seguinte; o vermelho na hora não conclui', () => {
    const amarelo = decisao('amarelo', '2026-11-06', { ciclo: '2026.3' });
    const tarefas = tarefasDepoisDaPublicacao([], null, amarelo);
    const naHora = decisao('vermelho', '2026-11-30', { origem: 'vermelho_automatico' });
    const depoisDaHora = tarefasDepoisDaPublicacao(tarefas, amarelo, naHora);
    expect(depoisDaHora.find((t) => t.chave === 'acompanhar_comite')?.concluida_em).toBeNull();
    const comite = tarefasDepoisDaPublicacao(depoisDaHora, naHora, decisao('vermelho', '2026-12-02', { origem: 'comite_extraordinario', ciclo: '2026.3' }));
    expect(comite.find((t) => t.chave === 'acompanhar_comite')).toMatchObject({
      concluida_em: '2026-12-02',
      evidencia: 'Decisão registrada no Comitê de 02/12/2026',
    });
  });

  it('"Acompanhar o caso no Comitê" se conclui quando o extraordinário confirma o vermelho na hora (a mesma cor no ciclo)', () => {
    const amarelo = decisao('amarelo', '2026-10-28', { ciclo: '2026.3' });
    const naHora = decisao('vermelho', '2026-11-20', { origem: 'vermelho_automatico', ciclo: '2026.4' });
    const depoisDaHora = tarefasDepoisDaPublicacao(tarefasDepoisDaPublicacao([], null, amarelo), amarelo, naHora);
    const confirma = tarefasDepoisDaPublicacao(depoisDaHora, naHora, decisao('vermelho', '2026-11-25', { origem: 'comite_extraordinario', ciclo: '2026.4' }));
    expect(confirma).toHaveLength(depoisDaHora.length);
    expect(confirma.find((t) => t.chave === 'acompanhar_comite')).toMatchObject({ concluida_em: '2026-11-25', evidencia: 'Decisão registrada no Comitê de 25/11/2026' });
  });

  it('regra 4: o acompanhamento quinzenal concluído abre o seguinte, 15 dias depois, só enquanto o município está no vermelho', () => {
    const tarefas = criarTarefas('vermelho', 1, '2026-11-30', 1, undefined, { proximoComite: '2027-01-08' });
    const quinzenal = tarefas.find((t) => t.chave === 'acompanhamento_quinzenal')!;
    const emVermelho = concluirTarefaNaLista(tarefas, quinzenal.id, 'Visita à Secretaria.', '2026-12-14', true);
    expect(emVermelho.at(-1)).toMatchObject({ chave: 'acompanhamento_quinzenal', criada_em: '2026-12-14', prazo_em: '2026-12-30', concluida_em: null });
    expect(emVermelho.find((t) => t.id === quinzenal.id)).toMatchObject({ concluida_em: '2026-12-14', evidencia: 'Visita à Secretaria.' });
    expect(concluirTarefaNaLista(tarefas, quinzenal.id, 'Visita.', '2026-12-14', false)).toHaveLength(tarefas.length);
  });

  it('a história: o contato de 48 h de Horizonte foi feito, e a reunião com a Secretaria (5 dias, de 30/11) vence hoje', () => {
    const dados = gerarDadosSemaforo();
    const horizonte = dados.municipios.find((m) => m.nome === HISTORIAS_SEMAFORO.vermelho_prazo_hoje.nome)!.id;
    const abertas = dados.tarefas.filter((t) => t.municipio === horizonte && tarefaAberta(t));
    expect(abertas.find((t) => t.chave === 'reuniao_secretaria')).toMatchObject({ criada_em: '2026-11-30', prazo_em: '2026-12-07' });
    expect(abertas.some((t) => t.chave === 'contato_48h')).toBe(false);
    // Uma tarefa aberta de cada tipo, no máximo (regra 5).
    const porMunicipioEChave = dados.tarefas.filter(tarefaAberta).map((t) => `${t.municipio}|${t.chave}`);
    expect(new Set(porMunicipioEChave).size).toBe(porMunicipioEChave.length);
  });
});
