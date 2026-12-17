/**
 * ReprovarComMotivoModal - a reprovação pede o motivo (17/12/2026).
 *
 * Uma só para a reprovação individual e para a em lote: o que vai ser reprovado, a caixa do motivo (obrigatória, até
 * 500 caracteres, com contador) e o erro ligado à caixa para o leitor de tela. Quem pediu o evento lê este texto em
 * Meus Eventos para corrigir e reenviar, e a tela diz isso. Se o servidor recusar, a caixa segue aberta com o texto.
 *
 * Quem a usa a monta só enquanto há reprovação em curso (cada abertura começa com a caixa vazia) e a desmonta no
 * `aoFechar`, depois de fechada: assim o antd devolve o foco a quem a abriu (WCAG 2.4.3). O foco entra no campo
 * quando a caixa termina de abrir; o `autoFocus` do React rodava antes de o portal anexar a caixa e não fazia nada.
 */
import { useId, useRef, useState, type ComponentRef, type JSX, type ReactNode } from 'react';
import { Alert, Input, Modal, Typography } from 'antd';

/** O mesmo teto do servidor (`MAX_JUSTIFICATIVA`). */
export const MAX_MOTIVO = 500;

interface Props {
  /** Falso enquanto a caixa fecha: o conteúdo segue na tela até o fim da animação. */
  aberta: boolean;
  titulo: string;
  /** O que vai ser reprovado, como a confirmação já dizia (o evento, ou a lista do lote). */
  descricao: ReactNode;
  /**
   * Recebe o motivo sem as pontas em branco. Se lançar, a mensagem aparece na caixa e ela não fecha. Se resolver, quem
   * a usa a fecha: o Reprovar fica em "carregando" até ela sair, senão um clique a mais na animação de saída reprovaria
   * de novo.
   */
  onConfirmar: (motivo: string) => Promise<void>;
  onCancelar: () => void;
  /** A caixa terminou de fechar (e o foco já voltou): quem a usa a desmonta. */
  aoFechar: () => void;
}

export default function ReprovarComMotivoModal({
  aberta,
  titulo,
  descricao,
  onConfirmar,
  onCancelar,
  aoFechar,
}: Props): JSX.Element {
  const campoRef = useRef<ComponentRef<typeof Input.TextArea>>(null);
  const base = useId();
  const campoId = `${base}-motivo`;
  const ajudaId = `${base}-ajuda`;
  const erroId = `${base}-erro`;
  const [motivo, setMotivo] = useState<string>('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState<boolean>(false);

  const confirmar = async (): Promise<void> => {
    const texto = motivo.trim();
    if (!texto) {
      setErro('Informe o motivo da reprovação.');
      return;
    }
    setErro(null);
    setEnviando(true);
    try {
      await onConfirmar(texto);
    } catch (error) {
      setErro((error as Error).message || 'Não foi possível reprovar. Tente de novo.');
      setEnviando(false);
    }
  };

  return (
    <Modal
      open={aberta}
      centered
      title={titulo}
      okText="Reprovar"
      okButtonProps={{ danger: true }}
      cancelText="Cancelar"
      confirmLoading={enviando}
      maskClosable={false}
      onOk={() => void confirmar()}
      onCancel={() => {
        if (!enviando) onCancelar();
      }}
      afterOpenChange={(abriu) => {
        if (abriu) campoRef.current?.focus();
      }}
      afterClose={aoFechar}
    >
      {descricao}
      <div className="mt-3">
        <label htmlFor={campoId} className="block mb-1 font-medium">
          Motivo da reprovação <span aria-hidden="true">*</span>
        </label>
        <Typography.Paragraph id={ajudaId} type="secondary" className="mb-2">
          Quem pediu o evento lê este motivo em Meus Eventos para corrigir e reenviar.
        </Typography.Paragraph>
        <Input.TextArea
          ref={campoRef}
          id={campoId}
          value={motivo}
          onChange={(e) => {
            setMotivo(e.target.value);
            if (erro) setErro(null);
          }}
          rows={4}
          maxLength={MAX_MOTIVO}
          showCount
          aria-required="true"
          aria-invalid={erro !== null}
          aria-describedby={erro !== null ? `${ajudaId} ${erroId}` : ajudaId}
          status={erro !== null ? 'error' : ''}
        />
        {erro !== null && <Alert id={erroId} type="error" showIcon role="alert" message={erro} className="mt-2" />}
      </div>
    </Modal>
  );
}
