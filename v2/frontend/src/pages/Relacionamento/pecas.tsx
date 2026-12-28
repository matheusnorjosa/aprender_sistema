/** Peças comuns das telas do Relacionamento: cabeçalho, avisos, link com cara de botão e etiquetas. */
import { useEffect, useRef, type JSX, type ReactNode } from 'react';
import { Alert, Button, Modal, Tag, Typography, type ButtonProps } from 'antd';
import { ArrowLeftOutlined, CloseOutlined } from '@ant-design/icons';
import { Link, useBlocker, useHref, useLinkClickHandler } from 'react-router';

import {
  RESULTADOS,
  SITUACOES,
  SITUACOES_DA_VISITA,
  TIPOS_DEMANDA,
  rotuloDe,
  type ResultadoDaVisita,
  type SituacaoDaVisita,
  type SituacaoDemanda,
  type TipoDemanda,
} from '../../api/relacionamento';
import { TEXTO_DA_TAG } from '../../components/textoDaTag';

const { Title, Text } = Typography;

/** O caminho de volta do cabeçalho; vai também no `state` do link para o município, que volta à tela de origem. */
export interface Volta {
  para: string;
  texto: string;
}

export function Cabecalho({
  id,
  titulo,
  subtitulo,
  voltar,
  children,
}: {
  id: string;
  titulo: string;
  subtitulo: string;
  /** O caminho de volta, sempre no mesmo lugar: acima do título. */
  voltar?: Volta;
  children?: ReactNode;
}): JSX.Element {
  return (
    <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
      {/* A base de 20rem deixa o subtítulo longo quebrar no lugar dos botões, que ficam no alto à direita. */}
      <div className="min-w-0 grow basis-80">
        {voltar && (
          <Link to={voltar.para} className="mb-1 inline-flex min-h-6 items-center gap-2 underline print:hidden">
            <ArrowLeftOutlined aria-hidden />
            {voltar.texto}
          </Link>
        )}
        <Title level={1} className="!m-0 !text-2xl" id={id} tabIndex={-1}>
          {titulo}
        </Title>
        <Text type="secondary">{subtitulo}</Text>
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </header>
  );
}

/** `state` da navegação que a própria gravação faz: essa não pergunta, porque nada se perde. */
export const DEPOIS_DE_GRAVAR = { gravou: true } as const;

/**
 * Pergunta antes de ir para outro endereço com texto não salvo (menu, links e o Voltar do navegador), como na Nova
 * Solicitação. O roteador só aceita um bloqueio por vez: uma tela não pode montar dois destes juntos.
 */
export function AvisoDeSaida({ quando }: { quando: boolean }): JSX.Element {
  const bloqueio = useBlocker(
    ({ currentLocation, nextLocation }) =>
      quando &&
      currentLocation.pathname !== nextLocation.pathname &&
      !(nextLocation.state as { gravou?: boolean } | null)?.gravou,
  );
  // Salvou com a pergunta aberta: não há mais o que perder, e a saída pedida segue.
  useEffect(() => {
    if (!quando && bloqueio.state === 'blocked') bloqueio.proceed();
  }, [quando, bloqueio]);
  return (
    <Modal
      open={bloqueio.state === 'blocked'}
      title="Sair sem salvar?"
      okText="Sair e descartar"
      okButtonProps={{ danger: true }}
      cancelText="Continuar preenchendo"
      cancelButtonProps={{ id: 'aviso-de-saida-continuar' }}
      // Ação que descarta: o foco começa no botão que não perde nada.
      afterOpenChange={(abriu) => abriu && document.getElementById('aviso-de-saida-continuar')?.focus()}
      maskClosable={false}
      onOk={() => bloqueio.proceed?.()}
      onCancel={() => bloqueio.reset?.()}
    >
      O que você preencheu e não salvou será perdido.
    </Modal>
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

export function Etiqueta({ cor, children }: { cor: string; children: ReactNode }): JSX.Element {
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

const COR_DA_VISITA: Record<SituacaoDaVisita, string> = {
  EM_PREPARACAO: 'blue',
  REALIZADA: 'gold',
  CONCLUIDA: 'green',
  ADIADA: 'orange',
  CANCELADA: 'default',
};

const COR_DO_RESULTADO: Record<ResultadoDaVisita, string> = {
  FECHADO: 'green',
  EM_NEGOCIACAO: 'gold',
  NAO_FECHOU: 'red',
};

export function TagDaVisita({ situacao }: { situacao: SituacaoDaVisita }): JSX.Element {
  return <Etiqueta cor={COR_DA_VISITA[situacao]}>{rotuloDe(SITUACOES_DA_VISITA, situacao)}</Etiqueta>;
}

export function TagDoResultado({ resultado }: { resultado: ResultadoDaVisita | '' }): JSX.Element {
  if (!resultado) return <Etiqueta cor="default">Sem resultado</Etiqueta>;
  return <Etiqueta cor={COR_DO_RESULTADO[resultado]}>{rotuloDe(RESULTADOS, resultado)}</Etiqueta>;
}
