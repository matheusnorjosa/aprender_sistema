/**
 * O campo de resposta de um ponto da pauta "Para validar no dia 21". Reusa o feedback do sistema, sem tabela nem API
 * novas: cada resposta é um feedback do tipo sugestão, com o título do ponto na primeira linha do comentário. A página
 * e as respostas são temporárias.
 */
import { useId, useState, type FormEvent, type JSX } from 'react';
import { Button, Input, Typography } from 'antd';
import type { ErroHttp } from '../../api/config';
import { COMENTARIO_MAX, enviarFeedback } from '../../api/feedback';

function mensagemDeErro(falha: unknown): string {
  if ((falha as ErroHttp).status === 429) {
    return 'Muitas respostas em pouco tempo. Espere alguns minutos e envie de novo. O seu texto continua no campo.';
  }
  return `Não foi possível enviar a resposta. O seu texto continua no campo. ${(falha as Error).message}`;
}

/** `idDoTitulo`: o elemento com o título do ponto, que entra no nome acessível do campo. */
export function RespostaDoPonto({ titulo, idDoTitulo }: { titulo: string; idDoTitulo: string }): JSX.Element {
  const id = useId();
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [enviada, setEnviada] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const prefixo = `[Para validar] ${titulo}\n`;

  const enviar = async (evento: FormEvent): Promise<void> => {
    evento.preventDefault();
    setEnviando(true);
    setEnviada(false);
    setErro(null);
    try {
      await enviarFeedback({
        nota: 5,
        tipo: 'SUGESTAO',
        comentario: `${prefixo}${texto.trim()}`,
        pagina: '/integra/para-validar',
      });
      setTexto('');
      setEnviada(true);
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <form onSubmit={(e) => void enviar(e)} className="mt-3">
      <label id={`${id}-rotulo`} htmlFor={id} className="mb-1 block font-semibold">
        Sua resposta
      </label>
      <Input.TextArea
        id={id}
        aria-labelledby={`${id}-rotulo ${idDoTitulo}`}
        rows={2}
        maxLength={COMENTARIO_MAX - prefixo.length}
        value={texto}
        readOnly={enviando}
        onChange={(e) => {
          setTexto(e.target.value);
          setEnviada(false);
        }}
      />
      <Button type="primary" htmlType="submit" className="mt-2" loading={enviando} disabled={enviando || texto.trim() === ''}>
        Enviar resposta
      </Button>
      <div aria-live="polite">{enviada && <p className="m-0 mt-1">Resposta enviada.</p>}</div>
      {erro !== null && (
        <p role="alert" className="m-0 mt-1">
          <Typography.Text type="danger">{erro}</Typography.Text>
        </p>
      )}
    </form>
  );
}
