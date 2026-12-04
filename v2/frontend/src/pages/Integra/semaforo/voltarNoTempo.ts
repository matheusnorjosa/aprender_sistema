/**
 * Para a faixa da demonstração e os testes das telas do coordenador: os dados como estariam num dia anterior ao "hoje" dela
 * (07/12/2026). Os registros e as etapas dos cartões feitos de `hoje` em diante somem, a situação de cada ação é
 * refeita para o dia (como o gerador faz), e os relatórios do ciclo enviados depois dele, as reprogramações que eles
 * deram e as ocorrências do dia em diante ficam de fora. Assim a Tela 7.1 pode ser vista no meio de um ciclo com ações
 * por fazer, como no desenho (i4 p09: dia 41 do Ciclo 3, 15/09).
 */
import { cicloDaData } from './calendario';
import { feitaEm } from './coordenador';
import type { DadosSemaforo } from './dados';
import { somarDiasUteisComFeriados } from './feriados';
import type { AcaoPlano } from './tipos';

export function voltarNoTempo(dados: DadosSemaforo, hoje: string): DadosSemaforo {
  const registros = dados.registros.filter((r) => r.data < hoje);
  const cartoes = dados.cartoes.map((k) => ({
    ...k,
    etapas: k.etapas.map((e) => (e.data !== null && e.data >= hoje ? { ...e, data: null, arquivo: null } : e)) as typeof k.etapas,
  }));
  const antes = { ...dados, registros, cartoes };
  const atencaoAte = somarDiasUteisComFeriados(hoje, 5);
  const relatorios_ciclo = dados.relatorios_ciclo.filter((r) => r.enviado_em !== null && r.enviado_em < hoje);
  // A nova data (D24) nasce da justificativa do relatório enviado: só valem as dos relatórios que já tinham saído.
  const novasDatas = new Map(relatorios_ciclo.flatMap((r) => r.justificativas.flatMap((j) => (j.nova_data === null ? [] : [[j.acao_plano, j.nova_data] as const]))));
  const acoes_plano = dados.acoes_plano.map((original) => {
    const { reprogramada_para: _depois, ...base } = original;
    const nova = novasDatas.get(original.id);
    const a: AcaoPlano = nova === undefined ? base : { ...base, reprogramada_para: nova };
    const prazo = nova ?? a.prazo;
    const situacao = feitaEm(antes, a) !== null ? 'concluida' : prazo < hoje ? 'atrasada' : prazo <= atencaoAte ? 'atencao' : 'no_prazo';
    return { ...a, situacao } as const;
  });
  return {
    ...antes,
    acoes_plano,
    ocorrencias: dados.ocorrencias.filter((o) => o.data < hoje),
    data_referencia: hoje,
    ciclo_atual: cicloDaData(hoje),
    relatorios_ciclo,
  };
}
