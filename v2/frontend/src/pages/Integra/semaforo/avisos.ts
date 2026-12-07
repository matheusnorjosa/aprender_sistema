/**
 * Os avisos simulados do Semáforo (Desenho V3, p. 20, "Alertas e notificações"; D18 e V-25 da comparação de 03/12;
 * motor2, PR F2). Nada é enviado: a demonstração mostra, no sino da barra verde, o que "seria enviado para" cada perfil,
 * sempre com o link para o município ou a tarefa. Funções puras, sem relógio: o "hoje" é o da demonstração.
 *
 * As rotinas simuladas (d3 p15): a diária (prazos das tarefas e das ações, lembretes da véspera e do vencimento, prévia
 * do Indicador 3), a de hora em hora (ocorrência sem tratamento em 48 h), a do ciclo (metade e fim do ciclo, relatório)
 * e o evento ao salvar. A mensal ficou sem rotina do coordenador: o relatório passou a ser por ciclo.
 */
import { DIAS_DO_CICLO, periodoDoCiclo } from './calendario';
import { ACOES_DO_PLANO, previaDoIndicador3 } from './coordenador';
import { envioDaPesquisa, type DadosSemaforo, type SituacaoMunicipio } from './dados';
import { somarDiasUteisComFeriados } from './feriados';
import type { ChavePerfil } from './navegacao';
import { PARAMETROS_PADRAO, type Parametros } from './parametros';
import { horasEntre, respondeuNoPrazo, respostaPorCor, somarDias, somarMeses, tarefaAberta } from './regras';
import type { Cor } from './tipos';

/**
 * Quem recebe: os perfis da demonstração, o formador (8º perfil, D19) e a Diretoria (decisão de 04/12: segue a Líder do
 * NFP; no "Ver como", o perfil "Líder do NFP e Diretoria").
 */
export type Destinatario = ChavePerfil | 'formador' | 'diretoria';

export type Gatilho =
  | 'vermelho'
  | 'ocorrencia'
  | 'prazo_da_cor'
  | 'pesquisa'
  | 'relatorio'
  | 'acao'
  | 'previa'
  | 'fim_do_ciclo'
  | 'metade_do_ciclo'
  | 'municipio_novo'
  | 'escuta';

/** A tabela 11 do d3 p20 (com a "metade do ciclo", D29): a situação, quem recebe, quando e o gatilho técnico. */
export const GATILHOS: Readonly<Record<Gatilho, { situacao: string; quem: string; quando: string; tecnico: string }>> = {
  vermelho: {
    situacao: 'Município passa a vermelho',
    quem: 'Gestora de referência, gestora pedagógica, SPE, Líder do NFP e Diretoria',
    quando: 'Na hora',
    tecnico: 'Indicador vermelho ou acúmulo de 3 amarelos',
  },
  ocorrencia: {
    situacao: 'Ocorrência registrada',
    quem: 'Gestora de referência',
    // Pergunta 12: "tratada em 48 h" é a encaminhada. Até o PR I trazer o status "encaminhada", o lembrete conta até a
    // resposta (Para validar).
    quando: 'Na hora; lembrete se não tratada em 48 h',
    tecnico: 'Evento ao salvar + job de hora em hora',
  },
  prazo_da_cor: { situacao: 'Prazo de resposta à cor vencendo ou vencido', quem: 'Responsável pela tarefa e SPE', quando: 'Um dia antes e no vencimento', tecnico: 'Job diário' },
  pesquisa: { situacao: 'Pesquisa sem resposta', quem: 'Gestora de referência', quando: 'Na metade e no fim do prazo', tecnico: 'Job diário (dias 5 e 10)' },
  relatorio: { situacao: 'Relatório do ciclo não enviado', quem: 'Coordenador e gestora pedagógica', quando: 'No dia seguinte ao prazo', tecnico: 'Job diário (6º dia útil após o fim do ciclo)' },
  acao: {
    situacao: 'Ação do Plano de Ação vencendo ou atrasada',
    quem: 'Coordenador ou formador; gestora pedagógica se atrasada',
    // F-7: a véspera e o vencimento; o "dia seguinte ao prazo" do d3 p20 é o aviso de atrasada (Para validar).
    quando: 'Na véspera, no vencimento e no dia seguinte ao prazo',
    tecnico: 'Job diário',
  },
  previa: { situacao: 'Prévia do Indicador 3 abaixo de 90%', quem: 'Coordenador e gestora pedagógica', quando: 'Durante o ciclo', tecnico: 'Recálculo a cada registro' },
  fim_do_ciclo: { situacao: 'Fim do ciclo se aproximando', quem: 'Coordenador', quando: '5 dias antes do fim do ciclo', tecnico: 'Job diário' },
  metade_do_ciclo: { situacao: 'Metade do ciclo', quem: 'Coordenador', quando: 'Na metade do ciclo (revisar a prévia)', tecnico: 'Job diário' },
  municipio_novo: {
    situacao: 'Município novo na carteira',
    quem: 'Coordenador',
    quando: 'Ao ser informado pelos gestores de relacionamento e comercial',
    tecnico: 'Evento; inicia o prazo do 1º contato',
  },
  escuta: { situacao: 'Reunião de escuta fora do período', quem: 'Gestora de referência e SPE', quando: '30 dias antes do fim do período', tecnico: 'Job diário' },
};

export interface Aviso {
  /** Único na lista. */
  id: string;
  gatilho: Gatilho;
  /** O nome da situação quando leva um número da Tela 11; sem ele, o de `GATILHOS`. */
  situacao?: string;
  /** AAAA-MM-DD em que o evento ou a rotina disparou. */
  data: string;
  /** O que aconteceu, numa frase ("Horizonte-CE passou a vermelho em 30/11."). */
  texto: string;
  destinatarios: readonly Destinatario[];
  /** O município do aviso: a carteira da gestora e o link para a Ficha (ou, para quem não a abre, a tela dele). */
  municipio?: number;
  /** O coordenador do aviso (as ações, a prévia, o relatório e o município novo). */
  coordenador?: number;
  /** O texto que o próprio coordenador lê, sem o nome dele ("O seu relatório…"). */
  textoDoCoordenador?: string;
  /** A aba da Ficha, quando o aviso é de uma parte dela ("ocorrencias"). */
  aba?: string;
}

/** Os avisos das duas últimas semanas: o que o sino mostra como "novos". */
export const DIAS_DO_SINO = 14;

const br = (data: string): string => data.split('-').reverse().join('/').slice(0, 5);

/** "Gestora de referência", "Gestora de ref. e gestora pedagógica"… (quem age, d3 p14) → os perfis que recebem. */
function perfisDeQuemAge(quem: string): Destinatario[] {
  const lista: Destinatario[] = [];
  if (/referência|ref\./.test(quem)) lista.push('gestora_referencia');
  if (/pedagógica/.test(quem)) lista.push('pedagogica');
  if (/coordenador/.test(quem)) lista.push('coordenador');
  if (/Comitê/.test(quem)) lista.push('spe');
  return lista;
}

/**
 * Os avisos que as rotinas e os eventos teriam mandado de `hoje − DIAS_DO_SINO` até `hoje`, do mais novo ao mais antigo.
 * `situacoes` dá a cor em vigor; `p`, os parâmetros do ciclo aberto.
 */
export function avisosDaDemonstracao(dados: DadosSemaforo, situacoes: readonly SituacaoMunicipio[], p: Parametros = PARAMETROS_PADRAO): Aviso[] {
  const hoje = dados.data_referencia;
  const desde = somarDias(hoje, -DIAS_DO_SINO);
  const naJanela = (d: string): boolean => d > desde && d <= hoje;
  const nome = new Map(dados.municipios.map((m) => [m.id, `${m.nome}-${m.uf}`]));
  const nomeCoord = new Map(dados.coordenadores.map((c) => [c.id, c.nome]));
  const avisos: Aviso[] = [];
  const cor = new Map<number, Cor>(situacoes.map((s) => [s.municipio, s.cor_vigente]));
  const aguardando = new Map(situacoes.flatMap((s) => (s.aguardando_comite && s.decisao_vigente ? [[s.municipio, s.decisao_vigente] as const] : [])));

  // 1. Município passa a vermelho (na hora): a decisão que pôs o vermelho, vinda de outra cor.
  const ultimaCor = new Map<number, Cor>();
  for (const d of dados.decisoes) {
    const antes = ultimaCor.get(d.municipio);
    ultimaCor.set(d.municipio, d.cor_publicada);
    if (d.cor_publicada !== 'vermelho' || antes === 'vermelho' || !naJanela(d.publicada_em)) continue;
    avisos.push({
      id: `vermelho-${d.municipio}-${d.publicada_em}`,
      gatilho: 'vermelho',
      data: d.publicada_em,
      // Pergunta 17: a cor provisória diz o mesmo em todas as telas.
      texto: aguardando.get(d.municipio) === d
        ? `${nome.get(d.municipio)}: Vermelho provisório desde ${br(d.publicada_em)}: aguarda o Comitê.`
        : `${nome.get(d.municipio)} passou a vermelho em ${br(d.publicada_em)}.`,
      destinatarios: ['gestora_referencia', 'pedagogica', 'spe', 'lider', 'diretoria'],
      municipio: d.municipio,
    });
  }

  // 2. Ocorrência registrada (na hora) e o lembrete de 48 h sem tratamento (de hora em hora; às 9h de hoje). O momento
  // reservado é confidencial: não vira aviso.
  const agora = `${hoje}T09:00:00-03:00`;
  for (const o of dados.ocorrencias) {
    if (o.origem === 'momento_reservado') continue;
    const tipo = o.tipo === 'leve' ? 'leve' : 'reclamação';
    if (naJanela(o.registrada_em.slice(0, 10))) {
      avisos.push({
        id: `ocorrencia-${o.id}`,
        gatilho: 'ocorrencia',
        data: o.registrada_em.slice(0, 10),
        texto: `Nova ocorrência de ${nome.get(o.municipio)} (${tipo}), registrada em ${br(o.registrada_em.slice(0, 10))}.`,
        destinatarios: ['gestora_referencia'],
        municipio: o.municipio,
        aba: 'ocorrencias',
      });
    }
    // TODO PR I: trocar respondida_em por encaminhada_em (pergunta 12: "tratada em 48 h" é a encaminhada).
    if (o.respondida_em === null && horasEntre(o.registrada_em, agora) >= p.meta_resposta_horas) {
      avisos.push({
        id: `ocorrencia-48h-${o.id}`,
        gatilho: 'ocorrencia',
        data: hoje,
        texto: `Ocorrência de ${nome.get(o.municipio)} sem tratamento há mais de ${p.meta_resposta_horas} h.`,
        destinatarios: ['gestora_referencia'],
        municipio: o.municipio,
        aba: 'ocorrencias',
      });
    }
  }

  // 3. Prazo de resposta à cor: um dia antes e no vencimento, em dia corrido (B8; d3 p20), ao responsável e à SPE. O
  // prazo de 48 h que vence no domingo é avisado no sábado.
  const amanha = somarDias(hoje, 1);
  for (const t of dados.tarefas) {
    const dia = t.prazo_em.slice(0, 10);
    if (!tarefaAberta(t) || !(dia === hoje || (dia > hoje && dia <= amanha))) continue;
    const quem = respostaPorCor(p)[t.cor].tarefas.find((x) => x.chave === t.chave)?.quem_age ?? 'Gestora de referência';
    avisos.push({
      id: `prazo-${t.id}`,
      gatilho: 'prazo_da_cor',
      data: hoje,
      texto: `${t.titulo} de ${nome.get(t.municipio)} ${dia === hoje ? 'vence hoje' : `vence em ${br(dia)}`}.`,
      destinatarios: [...new Set<Destinatario>([...perfisDeQuemAge(quem), 'spe'])],
      municipio: t.municipio,
    });
  }

  // 4. Pesquisa sem resposta: na metade e no fim do prazo (dias 5 e 10 corridos depois do envio do município, B1b).
  const ciclo = periodoDoCiclo(dados.ciclo_atual, p);
  for (const m of dados.municipios) {
    const envio = envioDaPesquisa(dados, m.id, dados.ciclo_atual, hoje);
    if (envio === null) continue;
    for (const dias of [Math.round(p.dias_pesquisa / 2), p.dias_pesquisa]) {
      const dia = somarDias(envio, dias);
      if (!naJanela(dia)) continue;
      const respostas = dados.respostas.filter((r) => r.municipio === m.id && r.ciclo === dados.ciclo_atual && r.respondida_em <= dia);
      if (respondeuNoPrazo(respostas, false)) continue;
      avisos.push({
        id: `pesquisa-${m.id}-${dias}`,
        gatilho: 'pesquisa',
        data: dia,
        texto: `${nome.get(m.id)} ainda não respondeu a pesquisa do ciclo (dia ${dias} de ${p.dias_pesquisa}).`,
        destinatarios: ['gestora_referencia'],
        municipio: m.id,
      });
    }
  }

  // 5. Relatório do ciclo não enviado: no 6º dia útil depois do fim do ciclo.
  for (const r of dados.relatorios_ciclo) {
    const dia = somarDiasUteisComFeriados(periodoDoCiclo(r.ciclo, p).prazo_relatorio, 1);
    if (r.situacao === 'enviado' || !naJanela(dia)) continue;
    avisos.push({
      id: `relatorio-${r.id}`,
      gatilho: 'relatorio',
      data: dia,
      texto: `O relatório do ciclo de ${nomeCoord.get(r.coordenador)} em ${nome.get(r.municipio)} não foi enviado.`,
      textoDoCoordenador: `O seu relatório do ciclo em ${nome.get(r.municipio)} não foi enviado.`,
      destinatarios: ['coordenador', 'pedagogica'],
      municipio: r.municipio,
      coordenador: r.coordenador,
    });
  }

  // 6. Ação do Plano de Ação: na véspera e no vencimento (F-7), ao coordenador ou ao formador (formação e
  // acompanhamento); no dia seguinte ao prazo, atrasada, também à gestora pedagógica. Em dia corrido (B8): a que venceu
  // na sexta sai no sábado, e o sino a guarda pelas duas semanas, como os outros avisos.
  for (const a of dados.acoes_plano) {
    if (a.situacao === 'concluida') continue;
    const prazo = a.reprogramada_para ?? a.prazo;
    const quem: Destinatario[] = a.familia === 'A' || a.familia === 'C' ? ['coordenador', 'formador'] : ['coordenador'];
    const atrasadaEm = somarDias(prazo, 1);
    const quando = prazo === hoje ? 'vence hoje' : prazo === amanha ? `vence em ${br(prazo)}` : prazo < hoje && naJanela(atrasadaEm) ? 'está atrasada' : null;
    if (quando === null) continue;
    // A ação pelo nome, como no i4 p09 ("Feedback da 4ª formação"), e não pelo número.
    const acao = ACOES_DO_PLANO[a.acao]?.nome ?? `Ação ${a.acao}`;
    avisos.push({
      id: `acao-${a.id}`,
      gatilho: 'acao',
      data: quando === 'está atrasada' ? atrasadaEm : hoje,
      texto: `${acao} em ${nome.get(a.municipio)} ${quando} (coordenador: ${nomeCoord.get(a.coordenador)}).`,
      textoDoCoordenador: `${acao} em ${nome.get(a.municipio)} ${quando}.`,
      destinatarios: quando === 'está atrasada' ? [...quem, 'pedagogica'] : quem,
      municipio: a.municipio,
      coordenador: a.coordenador,
    });
  }

  // 7. Prévia do Indicador 3 abaixo de 90% (recalculada a cada registro): um aviso por coordenador, com os municípios.
  if (hoje <= ciclo.fim) {
    const pares = new Map<number, Set<number>>();
    for (const a of dados.acoes_plano) {
      if (a.data_planejada < ciclo.inicio || a.data_planejada > ciclo.fim) continue;
      pares.set(a.coordenador, (pares.get(a.coordenador) ?? new Set()).add(a.municipio));
    }
    for (const [coordenador, municipios] of pares) {
      const abaixo = [...municipios].filter((m) => {
        const { percentual } = previaDoIndicador3(dados, dados.ciclo_atual, hoje, { municipio: m, coordenador });
        return percentual !== null && percentual < p.faixas.cronograma.verde;
      });
      if (abaixo.length === 0) continue;
      const onde = `abaixo de ${p.faixas.cronograma.verde}% em ${abaixo.length === 1 ? nome.get(abaixo[0]!) : `${abaixo.length} municípios`}.`;
      avisos.push({
        id: `previa-${coordenador}`,
        gatilho: 'previa',
        situacao: `Prévia do Indicador 3 abaixo de ${p.faixas.cronograma.verde}%`,
        data: hoje,
        texto: `Prévia do Indicador 3 de ${nomeCoord.get(coordenador)} ${onde}`,
        textoDoCoordenador: `A sua prévia do Indicador 3 está ${onde}`,
        destinatarios: ['coordenador', 'pedagogica'],
        coordenador,
        ...(abaixo.length === 1 && { municipio: abaixo[0]! }),
      });
    }
  }

  // 8 e 9. A rotina do ciclo lembra o coordenador na metade (D29) e 5 dias antes do fim.
  // O dia 38 de 75: a marca "metade · revisar prévia" da Tela 7.1.
  const metade = somarDias(ciclo.inicio, Math.floor(DIAS_DO_CICLO / 2));
  if (naJanela(metade)) {
    avisos.push({ id: 'metade-do-ciclo', gatilho: 'metade_do_ciclo', data: metade, texto: `Metade do ciclo: revise a prévia do Indicador 3. O ciclo termina em ${br(ciclo.fim)}.`, destinatarios: ['coordenador'] });
  }
  const cincoAntes = somarDias(ciclo.fim, -5);
  if (naJanela(cincoAntes)) {
    avisos.push({ id: 'fim-do-ciclo', gatilho: 'fim_do_ciclo', data: cincoAntes, texto: `Faltam 5 dias para o fim do ciclo (${br(ciclo.fim)}).`, destinatarios: ['coordenador'] });
  }

  // 10. Município novo na carteira: ao ser informado; começa o prazo do 1º contato (Tela 11).
  for (const d of dados.datas_ancora) {
    if (d.tipo !== 'coordenador_informado' || !naJanela(d.data)) continue;
    avisos.push({
      id: `novo-${d.id}`,
      gatilho: 'municipio_novo',
      data: d.data,
      texto: `${nome.get(d.municipio)} entrou na carteira de ${nomeCoord.get(d.coordenador)}: 1º contato com a SME até ${br(somarDiasUteisComFeriados(d.data, p.dias_uteis_primeiro_contato_sme))}.`,
      textoDoCoordenador: `${nome.get(d.municipio)} entrou na sua carteira: 1º contato com a SME até ${br(somarDiasUteisComFeriados(d.data, p.dias_uteis_primeiro_contato_sme))}.`,
      destinatarios: ['coordenador'],
      municipio: d.municipio,
      coordenador: d.coordenador,
    });
  }

  // 11. Reunião de escuta fora do período: 30 dias antes do fim do período da cor, sem outra reunião marcada.
  for (const m of dados.municipios) {
    const reunioes = dados.reunioes.filter((r) => r.municipio === m.id);
    if (reunioes.some((r) => r.data > hoje)) continue;
    const ultima = reunioes.reduce<string | null>((max, r) => (max === null || r.data > max ? r.data : max), null);
    if (ultima === null) continue;
    const fim = somarMeses(ultima, p.meses_entre_reunioes[cor.get(m.id) ?? 'verde']);
    const dia = somarDias(fim, -30);
    if (!naJanela(dia)) continue;
    avisos.push({
      id: `escuta-${m.id}`,
      gatilho: 'escuta',
      data: dia,
      texto: `A reunião de escuta de ${nome.get(m.id)} precisa acontecer até ${br(fim)}.`,
      destinatarios: ['gestora_referencia', 'spe'],
      municipio: m.id,
    });
  }

  return avisos.sort((a, b) => b.data.localeCompare(a.data) || a.id.localeCompare(b.id));
}

/**
 * Os avisos de um perfil. A gestora de referência e o coordenador recebem só os dos municípios deles (`carteira`), quando
 * a demonstração os conhece; o coordenador (`coordenador`), só os avisos dele, com o texto sem o nome dele (d3 p20: quem
 * recebe é o responsável pela ação). Os avisos sem município nem coordenador (metade e fim do ciclo) valem para todos.
 */
export function avisosDoPerfil(
  avisos: readonly Aviso[],
  perfil: Destinatario,
  carteira: ReadonlySet<number> | null = null,
  coordenador: number | null = null,
): Aviso[] {
  const recortado = perfil === 'gestora_referencia' || perfil === 'coordenador';
  return avisos
    .filter(
      (a) =>
        a.destinatarios.includes(perfil) &&
        !(recortado && carteira !== null && a.municipio !== undefined && !carteira.has(a.municipio)) &&
        !(perfil === 'coordenador' && coordenador !== null && a.coordenador !== undefined && a.coordenador !== coordenador),
    )
    .map((a) => (perfil === 'coordenador' && coordenador !== null && a.textoDoCoordenador ? { ...a, texto: a.textoDoCoordenador } : a));
}
