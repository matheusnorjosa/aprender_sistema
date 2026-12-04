/**
 * Peças das telas do coordenador (Interfaces v4, i4 p08 a p11; adendo de 03/12 da especificação de fidelidade): o selo
 * da família (L11), a situação da ação do plano (L12), a legenda "Famílias de registro", as etapas dos cartões C e D e
 * a caixa "Ver o ciclo em 15/09" da faixa da demonstração.
 */
import { useId, type JSX } from 'react';
import { useSearchParams } from 'react-router';

import { formatarDia } from '../../ica/componentes/estilos';
import { VISUAL_SEMAFORO } from '../../visual';
import { diaDoCiclo } from '../cicloDoCoordenador';
import { cicloDaData, nomeDoCiclo } from '../calendario';
import { ROTULO_FAMILIA } from '../coordenador';
import { DIA_DO_DESENHO } from '../diaDoDesenho';
import type { Familia, SituacaoAcao } from '../tipos';
import { Selo } from './PecasDoDesenho';

/**
 * L11: a letra branca num quadrado da cor da família. As cores do desenho escurecidas até 4,5:1 com o branco (conferido
 * em `src/pages/Integra/__tests__/IntegraLayout.test.tsx`): A verde, B azul, C laranja, D roxo, E cinza-escuro.
 */
export const COR_FAMILIA = {
  A: VISUAL_SEMAFORO.principal,
  B: '#2f6fdb',
  C: '#b45309',
  D: '#7c3aed',
  E: '#4b5563',
} as const satisfies Record<Familia, string>;

/** L11: o selo da família. A letra fica fora do nome lido quando o texto ao lado já diz a família (`decorativo`). */
export function SeloFamilia({ familia, decorativo = false }: { familia: Familia; decorativo?: boolean }): JSX.Element {
  return (
    <span
      {...(decorativo ? { 'aria-hidden': true } : { role: 'img', 'aria-label': `Família ${familia}, ${ROTULO_FAMILIA[familia]}` })}
      className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-sm font-bold text-white"
      style={{ background: COR_FAMILIA[familia] }}
    >
      {familia}
    </span>
  );
}

/** L12: a situação da ação do Plano de Ação (d3 p15), diferente da situação das tarefas (L3). */
export const SITUACAO_DA_ACAO = {
  atrasada: { texto: 'atrasada', tom: 'vermelho' },
  atencao: { texto: 'atenção', tom: 'amarelo' },
  no_prazo: { texto: 'no prazo', tom: 'verde' },
  concluida: { texto: 'concluída', tom: 'neutro' },
} as const satisfies Record<SituacaoAcao, { texto: string; tom: 'vermelho' | 'amarelo' | 'verde' | 'neutro' }>;

export function SeloSituacaoDaAcao({ situacao }: { situacao: SituacaoAcao }): JSX.Element {
  const { texto, tom } = SITUACAO_DA_ACAO[situacao];
  return <Selo tom={tom}>{texto}</Selo>;
}

/** A legenda "Famílias de registro" da coluna de apresentação (G8; i4 p08 a p11). */
export function LegendaFamilias(): JSX.Element {
  return (
    <section aria-labelledby="legenda-familias" className="mt-4 rounded-[10px] border border-solid bg-white p-4" style={{ borderColor: VISUAL_SEMAFORO.borda }}>
      <h2 id="legenda-familias" className="m-0 text-base font-bold">
        Famílias de registro
      </h2>
      <ul className="m-0 mt-3 list-none space-y-2 p-0">
        {(Object.keys(ROTULO_FAMILIA) as Familia[]).map((f) => (
          <li key={f} className="flex items-center gap-2">
            <SeloFamilia familia={f} decorativo />
            <span>
              <span className="sr-only">{f}: </span>
              {ROTULO_FAMILIA[f]}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export type EstadoDaEtapa = 'feita' | 'atual' | 'a_seguir';

const ROTULO_ESTADO: Record<EstadoDaEtapa, string> = { feita: 'feita', atual: 'etapa de agora', a_seguir: 'a seguir' };

/** As 3 etapas de um cartão C ou D (7.1 Z4): ✓ feita, • a de agora (âmbar) e ○ a seguir, com o nome embaixo. */
export function EtapasDoCartao({ etapas }: { etapas: readonly { nome: string; estado: EstadoDaEtapa; nota?: string | undefined }[] }): JSX.Element {
  const { tons } = VISUAL_SEMAFORO;
  return (
    <ol role="list" className="m-0 grid list-none grid-cols-3 gap-2 p-0 text-center">
      {etapas.map((e) => (
        <li key={e.nome} className="flex min-w-0 flex-col items-center gap-1">
          <span
            aria-hidden="true"
            className="inline-flex size-8 items-center justify-center rounded-full border-2 border-solid text-base font-bold"
            style={
              e.estado === 'feita'
                ? { background: VISUAL_SEMAFORO.principal, borderColor: VISUAL_SEMAFORO.principal, color: '#fff' }
                : e.estado === 'atual'
                  ? { background: tons.amarelo.fundo, borderColor: '#b37d00', color: tons.amarelo.texto }
                  : { background: '#fff', borderColor: '#8c8c8c', color: tons.neutro.texto }
            }
          >
            {e.estado === 'feita' ? '✓' : e.estado === 'atual' ? '•' : '○'}
          </span>
          <span className="text-sm" style={{ color: tons.neutro.texto }}>
            {e.nome}
            <span className="sr-only">, {ROTULO_ESTADO[e.estado]}</span>
          </span>
          {e.nota && (
            <span className="text-sm font-semibold" style={{ color: tons.amarelo.texto }}>
              {e.nota}
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

/**
 * A caixa da faixa da demonstração que mostra as telas do coordenador no dia do desenho (`?dia=`, `useDadosDoDia`). O
 * "hoje" da demonstração (07/12) tem tudo registrado até ontem: sem ela, a 7.1 sai toda verde e sem cartões.
 */
export function VerNoDiaDoDesenho(): JSX.Element {
  const [busca, setBusca] = useSearchParams();
  const id = useId();
  const ciclo = cicloDaData(DIA_DO_DESENHO);
  const dia = formatarDia(DIA_DO_DESENHO).slice(0, 5);
  const marcado = busca.get('dia') === DIA_DO_DESENHO;
  return (
    <p className="m-0">
      <label htmlFor={id} className="inline-flex items-center gap-2 font-semibold">
        <input
          id={id}
          type="checkbox"
          className="size-5 shrink-0"
          checked={marcado}
          onChange={(e) => {
            const nova = new URLSearchParams(busca);
            if (e.target.checked) nova.set('dia', DIA_DO_DESENHO);
            else nova.delete('dia');
            setBusca(nova, { replace: true });
          }}
        />
        Ver o ciclo em {dia} (dia {diaDoCiclo(ciclo, DIA_DO_DESENHO).dia} do {nomeDoCiclo(ciclo)}, como no desenho)
      </label>{' '}
      Hoje, na demonstração, tudo o que estava previsto até ontem já foi registrado. Marque para ver a tela como estava em {dia}: os
      registros daquele dia em diante saem da conta, e nada é gravado.
      {/* A tela inteira muda sem sair do lugar: o leitor de tela fica sabendo (lido só quando muda). */}
      <span role="status" className="sr-only">
        {marcado ? `Mostrando o ciclo como estava em ${dia}.` : 'Mostrando o ciclo de hoje.'}
      </span>
    </p>
  );
}
