/**
 * A tabela "Resposta a cada cor: motor de tarefas" do Desenho V3 (d3 p14), com a coluna "Evidência que conclui": a
 * referência da tela Tarefas (X-01, sem desenho no PDF), e, embaixo dela, a "Situação da tarefa" e as "Regras do motor"
 * do d3 p14, com o texto e os selos de sugestão do desenho. Os prazos saem dos parâmetros do ciclo aberto (Tela 11).
 * Abaixo de 768 px, uma linha por cartão, sem rolar para o lado (4.2). Os papéis ARIA explícitos mantêm a leitura de tabela
 * quando o `display: block` a desfaz (VoiceOver/Safari).
 */
import type { JSX, ReactNode } from 'react';

import { VISUAL_SEMAFORO } from '../../visual';
import { linhasDaRespostaACadaCor } from '../listaDeTarefas';
import { useSemaforoDemo } from '../SemaforoDemoContext';
import { CartaoZona, PilulaCor, Selo } from './PecasDoDesenho';

const COLUNAS = ['Cor', 'Quem age', 'Tarefa criada', 'Prazo', 'Evidência que conclui'] as const;

/** d3 p14, "Situação da tarefa (calculada diariamente)". */
const SITUACOES: readonly (readonly [string, string])[] = [
  ['No prazo', 'hoje < prazo'],
  ['Vence hoje', 'hoje = prazo'],
  ['Vencida', 'hoje > prazo, não concluída'],
  ['Concluída', 'evidência registrada'],
];

/** d3 p14, "Regras do motor": os itens 1 a 3 com o selo "sugestão" do desenho. */
const regrasDoMotor = (horasDoContato: number): readonly { nome: string; texto: string; sugestao?: true }[] => [
  { nome: 'Contagem de prazos', texto: `"dias úteis" com feriados nacionais e estaduais; "${horasDoContato} h" em horas corridas; "dias" em dias corridos`, sugestao: true },
  { nome: 'Vermelho imediato', texto: 'as tarefas são criadas no momento em que o indicador fica vermelho, sem esperar o Comitê', sugestao: true },
  { nome: 'Mudança de cor', texto: 'cria as tarefas da nova cor; as abertas continuam até a conclusão ou o cancelamento justificado pela SPE', sugestao: true },
  { nome: 'Recorrência', texto: 'acompanhamento quinzenal e escuta trimestral gerados em série, encerrados quando o município volta a verde' },
  { nome: 'Sem duplicidade', texto: 'não cria outra tarefa do mesmo tipo se já houver uma aberta' },
];

/** O subtítulo do d3 p14, com a barra verde à esquerda. */
function Subtitulo({ children }: { children: ReactNode }): JSX.Element {
  return (
    <h3 className="m-0 mb-2 mt-5 border-0 border-l-4 border-solid pl-2 text-base font-bold" style={{ borderColor: VISUAL_SEMAFORO.principal }}>
      {children}
    </h3>
  );
}

function Rotulo({ children }: { children: ReactNode }): JSX.Element {
  return (
    <span className="font-semibold md:hidden" style={{ color: VISUAL_SEMAFORO.tons.neutro.texto }}>
      {children}:{' '}
    </span>
  );
}

export function RespostaACadaCor(): JSX.Element {
  const { parametros } = useSemaforoDemo();
  const linhas = linhasDaRespostaACadaCor(parametros);
  const borda = { borderColor: VISUAL_SEMAFORO.borda };
  return (
    <CartaoZona titulo="Resposta a cada cor: motor de tarefas">
      <p className="m-0 mb-3 text-sm">
        Quando a cor é publicada, o sistema cria automaticamente as tarefas da resposta, com prazos contados a partir da
        publicação, e acompanha o cumprimento.
      </p>
      <table role="table" className="w-full border-collapse text-left text-sm max-md:block">
        <caption className="sr-only">Resposta a cada cor: tarefas, prazos e evidências</caption>
        <thead className="max-md:hidden">
          <tr className="border-0 border-b-2 border-solid" style={borda}>
            {COLUNAS.map((c) => (
              <th key={c} scope="col" className="px-2 py-2">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup" className="max-md:block">
          {linhas.map((l) => (
            <tr key={`${l.cor}-${l.tarefa}`} role="row" className="border-0 border-b border-solid align-top max-md:block max-md:py-3" style={borda}>
              <td role="cell" className="whitespace-nowrap px-2 py-2 max-md:block max-md:px-0 max-md:py-1">
                <PilulaCor cor={l.cor} />
              </td>
              <td role="cell" className="px-2 py-2 max-md:block max-md:px-0 max-md:py-1">
                <Rotulo>Quem age</Rotulo>
                {l.quem}
              </td>
              <th scope="row" role="rowheader" className="px-2 py-2 font-normal max-md:block max-md:px-0 max-md:py-1">
                <Rotulo>Tarefa criada</Rotulo>
                {l.tarefa}
              </th>
              <td role="cell" className="px-2 py-2 max-md:block max-md:px-0 max-md:py-1">
                <Rotulo>Prazo</Rotulo>
                {l.prazo}
              </td>
              <td role="cell" className="px-2 py-2 max-md:block max-md:px-0 max-md:py-1">
                <Rotulo>Evidência que conclui</Rotulo>
                {l.evidencia}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Subtitulo>Situação da tarefa (calculada diariamente)</Subtitulo>
      <p className="m-0 text-sm">
        {SITUACOES.map(([nome, regra], i) => (
          <span key={nome}>
            {i > 0 && ' · '}
            <strong>{nome}</strong> ({regra})
          </span>
        ))}
        .
      </p>
      <Subtitulo>Regras do motor</Subtitulo>
      <ol className="m-0 space-y-1 pl-6 text-sm">
        {regrasDoMotor(parametros.prazos_tarefas.contato_48h.valor).map((r) => (
          <li key={r.nome}>
            <strong>{r.nome}:</strong> {r.texto}
            {r.sugestao && (
              <>
                {' '}
                <Selo tom="amarelo">sugestão</Selo>
              </>
            )}
            .
          </li>
        ))}
      </ol>
    </CartaoZona>
  );
}
