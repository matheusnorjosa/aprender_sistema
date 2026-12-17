/** Peças comuns das telas do Relacionamento: cabeçalho, link com cara de botão e etiquetas. */
import { useEffect, useRef, type JSX, type ReactNode } from 'react';
import { Alert, Button, Tag, Typography, type ButtonProps } from 'antd';
import { CloseOutlined } from '@ant-design/icons';
import { useHref, useLinkClickHandler } from 'react-router';

import {
  SITUACOES,
  TIPOS_DEMANDA,
  rotuloDe,
  type SituacaoDemanda,
  type TipoDemanda,
} from '../../api/relacionamento';
import { TEXTO_DA_TAG } from '../../components/textoDaTag';

const { Title, Text } = Typography;

export function Cabecalho({
  id,
  titulo,
  subtitulo,
  children,
}: {
  id: string;
  titulo: string;
  subtitulo: string;
  children?: ReactNode;
}): JSX.Element {
  return (
    <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <Title level={3} className="!m-0" id={id} tabIndex={-1}>
          {titulo}
        </Title>
        <Text type="secondary">{subtitulo}</Text>
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </header>
  );
}

/**
 * Confirma que uma gravação deu certo. Entra na tela com o foco: o toast do AntD não é região viva, então
 * o leitor de tela só ouviria a mensagem se ela recebesse o foco, e quem usa o teclado não perde o lugar.
 * Para mostrar de novo a mesma mensagem, troque a `key`.
 */
export function Confirmacao({
  texto,
  onFechar,
  className = 'mb-4',
}: {
  texto: string;
  onFechar?: () => void;
  className?: string;
}): JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <div ref={ref} role="status" tabIndex={-1} className={className}>
      {/* `presentation`: a região de status já é a que anuncia; o `alert` do AntD anunciaria duas vezes. */}
      <Alert
        role="presentation"
        type="success"
        showIcon
        message={texto}
        {...(onFechar && { closable: { closeIcon: <CloseOutlined />, 'aria-label': 'Fechar aviso' }, onClose: onFechar })}
      />
    </div>
  );
}

/** Um link de verdade (`<a href>`, abre em outra aba) com a aparência do botão do AntD. */
export function BotaoLink({ para, ...props }: Omit<ButtonProps, 'href' | 'onClick'> & { para: string }): JSX.Element {
  const href = useHref(para);
  const aoClicar = useLinkClickHandler<HTMLElement>(para);
  return <Button {...props} href={href} onClick={aoClicar} />;
}

const COR_DO_TIPO: Record<TipoDemanda, string> = {
  SATISFACAO: 'green',
  INSATISFACAO: 'red',
  PEDIDO_EXTRA: 'blue',
  DUVIDA: 'default',
};

const COR_DA_SITUACAO: Record<SituacaoDemanda, string> = {
  ABERTA: 'gold',
  EM_ANDAMENTO: 'blue',
  AGUARDANDO_AREA: 'default',
  CONCLUIDA: 'green',
};

function Etiqueta({ cor, children }: { cor: string; children: ReactNode }): JSX.Element {
  return (
    <Tag color={cor} style={{ color: TEXTO_DA_TAG[cor], whiteSpace: 'normal' }}>
      {children}
    </Tag>
  );
}

export function TagDoTipo({ tipo }: { tipo: TipoDemanda }): JSX.Element {
  return <Etiqueta cor={COR_DO_TIPO[tipo]}>{rotuloDe(TIPOS_DEMANDA, tipo)}</Etiqueta>;
}

export function TagDaSituacao({ situacao }: { situacao: SituacaoDemanda }): JSX.Element {
  return <Etiqueta cor={COR_DA_SITUACAO[situacao]}>{rotuloDe(SITUACOES, situacao)}</Etiqueta>;
}
