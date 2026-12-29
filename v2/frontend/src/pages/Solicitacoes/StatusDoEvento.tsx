/**
 * O que a coluna Status de "Todos os Eventos" mostra, com as mesmas etiquetas de Meus Eventos
 * (`MySolicitacoesPage`): o status, "Na agenda" ou "Cancelado na agenda" (a etiqueta do cancelamento vem do estado do
 * Google, `gcalRowActions`), a edição que o Google ainda não mostra e, na reprovada, "Ver motivo".
 * Em Todos os Eventos é só leitura: "Publicar no Google" é de quem publica e não aparece. Meus Eventos usa o mesmo
 * componente e põe o link de publicar em `children`.
 */
import type { JSX, ReactNode } from 'react';
import Button from 'antd/es/button';
import Space from 'antd/es/space';
import Tag from 'antd/es/tag';

import { TEXTO_DA_TAG } from '../../components/textoDaTag';
import { gcalRowActions } from '../../utils/gcalRowActions';
import type { GCalStatus, Solicitacao, SolicitacaoStatus } from '../../types';

const COR_DO_STATUS: Record<SolicitacaoStatus, string> = {
  pendente: 'orange',
  aprovado: 'green',
  reprovado: 'red',
};

const ROTULO_DO_STATUS: Record<SolicitacaoStatus, string> = {
  pendente: 'Pendente',
  aprovado: 'Aprovado',
  reprovado: 'Reprovado',
};

// Cores de preset que passam no AA (components/textoDaTag.ts): blue e red; o resto fica neutro.
const COR_DO_CANCELADO = { processing: 'blue', error: 'red', default: undefined, success: undefined } as const;

type EventoDaEtiqueta = Pick<
  Solicitacao,
  | 'status'
  | 'gcal_status'
  | 'cancelado_na_agenda'
  | 'publicado_fora_do_sistema'
  | 'atualizacao_pendente'
  | 'motivo_reprovacao'
>;

function EtiquetaDoCancelado({ gcalStatus }: { gcalStatus: GCalStatus }): JSX.Element {
  const { tag } = gcalRowActions(
    { gcal_status: gcalStatus, external_event_id: null, cancelado_na_agenda: true },
    { ready: true },
  );
  const cor = COR_DO_CANCELADO[tag.color];
  return (
    // A coluna Status é estreita: a etiqueta quebra linha em vez de passar por baixo da coluna ao lado.
    <Tag {...(cor ? { color: cor } : {})} style={{ whiteSpace: 'normal', marginInlineEnd: 0 }}>
      {tag.label}
    </Tag>
  );
}

interface StatusDoEventoProps {
  evento: EventoDaEtiqueta;
  /** Quem a linha é ("10/05/2026 · Crato"): completa o nome do botão "Ver motivo". */
  nome: string;
  onVerMotivo: (motivo: string) => void;
  /** O que só uma lista acrescenta no fim da coluna (Meus Eventos: o link "Publicar no Google"). */
  children?: ReactNode;
}

export function StatusDoEvento({ evento, nome, onVerMotivo, children }: StatusDoEventoProps): JSX.Element {
  const cor = COR_DO_STATUS[evento.status];
  return (
    <Space direction="vertical" size={4}>
      <Tag color={cor} style={{ marginInlineEnd: 0, color: TEXTO_DA_TAG[cor] }}>
        {ROTULO_DO_STATUS[evento.status] || evento.status}
      </Tag>
      {evento.cancelado_na_agenda ? (
        // Pelo estado, como em Publicar na agenda: "Cancelado" só depois que o Google confirmou.
        <EtiquetaDoCancelado gcalStatus={evento.gcal_status} />
      ) : evento.publicado_fora_do_sistema || evento.gcal_status === 'PUBLISHED' ? (
        <Tag color="blue" style={{ marginInlineEnd: 0 }}>
          Na agenda
        </Tag>
      ) : null}
      {evento.atualizacao_pendente ? (
        <Tag style={{ whiteSpace: 'normal', marginInlineEnd: 0 }}>Edição não enviada ao Google</Tag>
      ) : null}
      {evento.status === 'reprovado' && evento.motivo_reprovacao ? (
        // Alvo de 40px de altura, como o resto dos controles novos; o texto do motivo vai num diálogo.
        <Button
          type="link"
          className="h-10 px-0"
          aria-label={`Ver o motivo da reprovação: ${nome}`}
          onClick={() => onVerMotivo(evento.motivo_reprovacao ?? '')}
        >
          Ver motivo
        </Button>
      ) : null}
      {children}
    </Space>
  );
}
