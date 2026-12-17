/**
 * AvailabilityConflictAlert — mostra os participantes bloqueados e o motivo de cada um (#1452).
 *
 * Apresentacional puro (sem fetch). Serve três pontos: o aviso antecipado na Nova Solicitação
 * (a partir de `useAvailabilityPreview`), o erro 400 do submit (`blocked_participants`
 * do backend) e, pela `ListaDeBloqueados`, o erro ao aprovar na tela de Aprovações. O texto
 * do conflito (`title`/`detail`) vem verbatim do backend — o `code` só define a cor da tag,
 * para não criar uma segunda fonte de verdade das regras RD.
 */

import { JSX, useId } from 'react';
import Alert from 'antd/es/alert';
import Checkbox from 'antd/es/checkbox';
import Tag from 'antd/es/tag';

import type { BlockedParticipant, ConflictDetail } from '../types';
import type { AlertaDeChoque, AvisoDeAgenda, AvisoDePendente } from '../types/availability';

/** Cor da tag por código de conflito (RD-01..08). Só estética. */
const COR_POR_CODIGO: Record<ConflictDetail['code'], string> = {
  X: 'red', // sobreposição de evento
  T: 'volcano', // bloqueio total
  P: 'orange', // bloqueio parcial
  D: 'gold', // deslocamento
  C: 'purple', // choque de horário que só avisa
  M: 'geekblue', // antigo limite diário: o backend não emite desde 05/10/2026; fica para resposta antiga
};

const ORIENTACAO_PADRAO =
  'Remova o participante em conflito ou escolha outra data ou horário.';

export interface ListaDeBloqueadosProps {
  bloqueados: BlockedParticipant[];
  /** O que a pessoa pode fazer agora. O padrão é o da Nova Solicitação (tudo na mesma página). */
  orientacao?: string;
}

/**
 * Quem está bloqueado e por quê: a tag traz o motivo por extenso (`title`) e, ao lado, o
 * detalhe quando o backend manda. Sem moldura: quem usa decide o contêiner (Alert, Modal).
 */
export function ListaDeBloqueados({
  bloqueados,
  orientacao = ORIENTACAO_PADRAO,
}: ListaDeBloqueadosProps): JSX.Element {
  return (
    <ul className="list-none pl-0 m-0">
      {bloqueados.map((p) => (
        <li key={p.usuario_id} className="mb-2">
          <strong>{p.usuario_nome}</strong>
          <div className="mt-1">
            {p.conflicts.map((c, i) => (
              <div key={`${p.usuario_id}-${i}`} className="text-sm">
                <Tag color={COR_POR_CODIGO[c.code] ?? 'default'}>{c.title || c.code}</Tag>
                {c.detail ? <span>{c.detail}</span> : null}
              </div>
            ))}
          </div>
        </li>
      ))}
      <li className="text-sm text-gray-500">{orientacao}</li>
    </ul>
  );
}

export interface AvailabilityConflictAlertProps {
  bloqueados: BlockedParticipant[];
  /** id do bloco, para `aria-describedby` do botão desabilitado. */
  id?: string;
  /**
   * `false` quando outra região da tela já anuncia o conflito (o resumo do topo da Nova Solicitação,
   * no envio de vários eventos): o bloco aparece sem `role="alert"`.
   */
  regiaoViva?: boolean;
}

export default function AvailabilityConflictAlert({
  bloqueados,
  id,
  regiaoViva = true,
}: AvailabilityConflictAlertProps): JSX.Element | null {
  if (bloqueados.length === 0) return null;

  return (
    <Alert
      {...(id !== undefined && { id })}
      type="error"
      showIcon
      role={regiaoViva ? 'alert' : 'none'}
      className="mb-4"
      message="Não é possível criar o evento"
      description={<ListaDeBloqueados bloqueados={bloqueados} />}
    />
  );
}

/** Quem tem o choque e o texto do servidor. Sem moldura: quem usa decide o contêiner. */
export function ListaDeChoques({ alertas, id }: { alertas: AlertaDeChoque[]; id?: string }): JSX.Element {
  return (
    <ul id={id} className="list-none pl-0 mt-0 mb-2">
      {alertas.map((a) => (
        <li key={a.chave} className="mb-2 break-words">
          <strong>{a.usuario_nome}</strong>
          <div className="text-sm">{a.detail}</div>
        </li>
      ))}
    </ul>
  );
}

export interface ChoqueAConfirmarProps {
  alertas: AlertaDeChoque[];
  /** Chaves já confirmadas: a caixa só fica marcada com todas as da lista. */
  confirmadas: ReadonlySet<string>;
  onConfirmar: (chaves: string[], confirmado: boolean) => void;
  /** id do bloco, para `aria-describedby` do botão desabilitado. */
  id?: string;
}

/**
 * Choque de horário que só avisa (RD-01, 07/12/2026): salva depois de "Confirmo que é assim".
 * Um aviso novo muda a lista e desmarca a caixa: nada é aceito sem ser visto.
 *
 * A região viva (`aria-live`) fica sempre montada, como em `AvisosDeAgenda`; sem `role="status"`, para a
 * tela ter uma região de status só.
 */
export function ChoqueAConfirmar({ alertas, confirmadas, onConfirmar, id }: ChoqueAConfirmarProps): JSX.Element {
  const idDaLista = useId();
  const chaves = alertas.map((a) => a.chave);
  return (
    <div aria-live="polite">
      {alertas.length > 0 && (
        <Alert
          {...(id !== undefined && { id })}
          type="warning"
          showIcon
          role="none"
          className="mb-4"
          message="Choque de horário: confirme para continuar"
          description={
            <>
              <ListaDeChoques alertas={alertas} id={idDaLista} />
              <Checkbox
                aria-describedby={idDaLista}
                checked={chaves.every((c) => confirmadas.has(c))}
                onChange={(e) => onConfirmar(chaves, e.target.checked)}
              >
                Confirmo que é assim
              </Checkbox>
            </>
          }
        />
      )}
    </div>
  );
}

export interface PendentesDeAprovacaoProps {
  pendentes: AvisoDePendente[];
}

/**
 * A pessoa já está em outro evento PENDENTE de aprovação no mesmo horário: se os dois forem aprovados, haverá
 * choque. Só informa: amarelo (aviso, não o vermelho do bloqueio), sem caixa de confirmação e sem travar
 * quem cria ou salva. O `detail` vem pronto do servidor: "#id, projeto(s), cidade, horário", ou só o horário
 * quando o evento é oculto (`oculto`: o escopo de quem consulta o esconde, seja do mesmo setor ou de outro).
 *
 * A região viva (`aria-live`) fica sempre montada, como em `ChoqueAConfirmar`, e sem `role="status"`: a tela
 * tem uma região de status só (a de `AvisosDeAgenda`).
 */
export function PendentesDeAprovacao({ pendentes }: PendentesDeAprovacaoProps): JSX.Element {
  return (
    <div aria-live="polite">
      {pendentes.length > 0 && (
        <Alert
          type="warning"
          showIcon
          role="none"
          className="mb-4"
          message="Evento pendente no mesmo horário: isso não impede o evento"
          description={
            <ul className="list-none pl-0 m-0">
              {pendentes.map((p, i) => (
                <li key={`${p.usuario_id}-${p.ref_id ?? 'oculto'}-${i}`} className="mb-2 text-sm break-words">
                  Atenção: <strong>{p.usuario_nome}</strong>
                  {p.oculto === true
                    ? ` já está em um evento pendente que você não acompanha, no mesmo horário (${p.detail}). Se os dois forem aprovados, haverá choque.`
                    : ` já está em um evento pendente de aprovação no mesmo horário (${p.detail}). Se os dois forem aprovados, haverá choque.`}
                </li>
              ))}
            </ul>
          }
        />
      )}
    </div>
  );
}

export interface AvisosDeAgendaProps {
  avisos: AvisoDeAgenda[];
}

/**
 * Aviso que NÃO impede o evento, vindo em `warnings` do backend. O choque de horário ('C') não
 * entra aqui (pede confirmação, `ChoqueAConfirmar`); hoje o backend não manda outro aviso (o
 * limite diário M saiu em 05/10/2026), e o componente continua mostrando o que vier, para uma
 * resposta antiga não quebrar a tela.
 *
 * Diferente do bloqueio em tudo o que a pessoa percebe: é informação (azul, `role="status"`,
 * lido sem interromper), diz no título que não impede e não manda remover ninguém. O texto
 * de cada aviso (`title`/`detail`) vem pronto do backend.
 *
 * A região viva fica sempre montada (vazia e sem ocupar espaço quando não há aviso): leitor
 * de tela só anuncia o que entra numa região que já estava na página. Quem usa deve manter
 * o componente montado e variar só `avisos`.
 */
export function AvisosDeAgenda({ avisos }: AvisosDeAgendaProps): JSX.Element {
  return (
    <div role="status">
      {avisos.length > 0 && (
        <Alert
          type="info"
          showIcon
          role="none"
          className="mb-4"
          message="Aviso de agenda: isso não impede o evento"
          description={
            <ul className="list-none pl-0 m-0">
              {avisos.map((p) => (
                <li key={p.usuario_id} className="mb-2">
                  <strong>{p.usuario_nome}</strong>
                  {p.warnings.map((w, i) => (
                    <div key={`${p.usuario_id}-${i}`} className="text-sm">
                      {w.title}
                      {w.detail ? `. ${w.detail}` : null}
                    </div>
                  ))}
                </li>
              ))}
            </ul>
          }
        />
      )}
    </div>
  );
}
