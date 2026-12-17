/**
 * EventosAnterioresModal — "Carregar de um evento que já aconteceu" (Nova Solicitação, 17/12/2026).
 *
 * Abre depois de escolher o município e o projeto e lista os eventos aprovados e já realizados daquele projeto
 * naquele município, do mais novo para o mais antigo, um cartão por evento (lista, não tabela: sem rolagem
 * horizontal). Escolhido um, a página preenche o formulário (`CartaoEvento.carregarEvento`); aqui só se lista.
 *
 * É um diálogo de verdade (antd Modal): o foco entra nele, Tab não sai, Esc fecha e o foco volta ao botão que o
 * abriu. Estados de carregando, vazio e erro (com "Tentar de novo"). Quem não pôde voltar do evento (pessoa
 * inativa ou fora do setor) aparece num aviso, com o nome e o motivo.
 */

import { useCallback, useEffect, useRef, useState, type JSX, type ReactNode } from 'react';
import Button from 'antd/es/button';
import Modal from 'antd/es/modal';
import Spin from 'antd/es/spin';
import Tag from 'antd/es/tag';

import { listarEventosAnteriores, type EventoAnterior, type EventosAnteriores } from '../../api/solicitacoes';
import { FalhaAoCarregar } from '../../components/FalhaAoCarregar';
import logger from '../../utils/logger';
import type { ID } from '../../types';
import { dataDoEvento, responsavelFicouDeFora, textosDeQuemFicouDeFora } from './eventoAnterior';

/** O que a lista mostra do município e do projeto (o que a pessoa escolheu no cartão). */
interface Rotulado {
  id: ID;
  label: string;
}

export interface EventosAnterioresModalProps {
  open: boolean;
  onClose: () => void;
  municipio: Rotulado;
  projeto: Rotulado;
  /** A outra metade do combo; a lista traz os eventos de qualquer um dos dois. */
  projeto2?: Rotulado | null | undefined;
  /** `proximos` é o Nº da formação seguinte por tipo, que o servidor calcula junto com a lista. */
  onEscolher: (evento: EventoAnterior, proximos: EventosAnteriores['proximo_numero_por_tipo']) => void;
}

type Estado =
  | { fase: 'carregando' }
  | { fase: 'erro'; mensagem: string }
  | { fase: 'ok'; dados: EventosAnteriores };

function Campo({ rotulo, children }: { rotulo: string; children: ReactNode }): JSX.Element {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-gray-600">{rotulo}</dt>
      <dd className="m-0 break-words text-gray-900">{children}</dd>
    </div>
  );
}

/** "Maria, João" ou "—" quando ninguém volta daquele papel. */
const nomes = (pessoas: Array<{ nome: string }>): string => (pessoas.length > 0 ? pessoas.map((p) => p.nome).join(', ') : '—');

function CartaoDoEvento({ evento, onEscolher }: { evento: EventoAnterior; onEscolher: () => void }): JSX.Element {
  const data = dataDoEvento(evento);
  const naoVoltam = textosDeQuemFicouDeFora(evento.fora);
  const titulo = [evento.encontro ? `Formação nº ${evento.encontro}` : null, evento.tipo_evento.nome].filter(Boolean).join(' · ');
  return (
    <li className="min-w-0 rounded-lg border border-solid border-gray-300 p-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-base font-semibold text-gray-900">{data}</span>
        {evento.historico && <Tag className="m-0">Histórico</Tag>}
        {evento.is_online && <Tag className="m-0">Online</Tag>}
      </div>
      <p className="mb-0 mt-1 break-words text-gray-900">{titulo}</p>
      <dl className="m-0 mt-2 grid grid-cols-1 gap-y-1">
        <Campo rotulo="Projetos">{evento.projetos.map((p) => p.nome).join(' / ')}</Campo>
        {evento.segmento && <Campo rotulo="Segmento">{evento.segmento}</Campo>}
        {evento.local && <Campo rotulo="Local">{evento.local}</Campo>}
        <Campo rotulo={`Formadores (${evento.quantidade_formadores})`}>{nomes(evento.formadores)}</Campo>
        <Campo rotulo={`Coordenadores (${evento.quantidade_coordenadores})`}>{nomes(evento.coordenadores)}</Campo>
      </dl>
      {naoVoltam.length > 0 && (
        <div className="mt-2 break-words text-sm text-amber-800">
          <p className="m-0">Não serão carregados:</p>
          <ul className="m-0 list-disc pl-5">
            {naoVoltam.map((texto, indice) => (
              // O texto se repete com homônimos (mesmo nome, papel e motivo): a posição desempata.
              <li key={`${indice}-${texto}`}>{texto}</li>
            ))}
          </ul>
          {responsavelFicouDeFora(evento) && <p className="m-0">Você escolhe o coordenador responsável.</p>}
        </div>
      )}
      {/* O nome acessível começa pelo texto à vista e diz de qual evento é. */}
      <Button type="primary" className="mt-3" aria-label={`Carregar este evento, de ${data}`} onClick={onEscolher}>
        Carregar este evento
      </Button>
    </li>
  );
}

export default function EventosAnterioresModal({
  open,
  onClose,
  municipio,
  projeto,
  projeto2,
  onEscolher,
}: EventosAnterioresModalProps): JSX.Element {
  const [estado, setEstado] = useState<Estado>({ fase: 'carregando' });
  // Só a resposta mais nova vale (trocar de projeto ou reabrir não deixa a lista antiga aparecer).
  const sequencia = useRef(0);
  const campo = useRef<HTMLDivElement>(null);
  const projeto2Id = projeto2?.id;

  /** Busca e devolve se carregou. No "Tentar de novo" o erro fica na tela até a resposta (o foco não se perde). */
  const carregar = useCallback(
    async (primeira: boolean): Promise<boolean> => {
      const vez = ++sequencia.current;
      if (primeira) setEstado({ fase: 'carregando' });
      try {
        const dados = await listarEventosAnteriores({ municipioId: municipio.id, projetoId: projeto.id, projeto2Id });
        if (vez === sequencia.current) setEstado({ fase: 'ok', dados });
        return true;
      } catch (erro) {
        logger.error('Erro ao carregar os eventos anteriores:', erro);
        if (vez === sequencia.current) {
          setEstado({ fase: 'erro', mensagem: (erro as Error).message || 'Tente de novo em instantes.' });
        }
        return false;
      }
    },
    [municipio.id, projeto.id, projeto2Id],
  );

  useEffect(() => {
    if (open) void carregar(true);
  }, [open, carregar]);

  const onde = `${projeto2 ? `${projeto.label} / ${projeto2.label}` : projeto.label}, em ${municipio.label}`;

  return (
    <Modal
      open={open}
      onCancel={onClose}
      // O recuo à direita do título evita que ele passe por baixo do "x" no celular.
      title={<span className="block pr-8">Carregar de um evento que já aconteceu</span>}
      footer={<Button onClick={onClose}>Fechar</Button>}
      width={720}
      destroyOnHidden
      styles={{ body: { maxHeight: '65vh', overflowY: 'auto' } }}
    >
      <p className="mt-0 break-words">
        Eventos aprovados e já realizados de <strong>{onde}</strong>, do mais novo para o mais antigo. Escolha um para
        repetir o tipo de evento, o segmento e as pessoas. O local, a data, o horário e o Nº da formação você preenche
        agora.
      </p>
      <div ref={campo} tabIndex={-1} className="outline-none">
        {estado.fase === 'carregando' && (
          <div role="status" className="flex items-center gap-2 py-4">
            <Spin size="small" />
            <span>Carregando os eventos…</span>
          </div>
        )}
        {estado.fase === 'erro' && (
          <FalhaAoCarregar
            oque="os eventos anteriores"
            erro={estado.mensagem}
            onTentarDeNovo={() => carregar(false)}
            campo={campo}
          />
        )}
        {estado.fase === 'ok' && estado.dados.eventos.length === 0 && (
          <p className="py-4">
            Nenhum evento que já aconteceu foi encontrado para esse projeto e município. Só aparecem os eventos aprovados e
            já realizados. Preencha o evento à mão.
          </p>
        )}
        {estado.fase === 'ok' && estado.dados.eventos.length > 0 && (
          <>
            <ul aria-label="Eventos que já aconteceram" className="m-0 flex list-none flex-col gap-3 p-0">
              {estado.dados.eventos.map((evento) => (
                <CartaoDoEvento
                  key={evento.id}
                  evento={evento}
                  onEscolher={() => onEscolher(evento, estado.dados.proximo_numero_por_tipo)}
                />
              ))}
            </ul>
            {estado.dados.tem_mais && (
              <p className="mb-0 mt-3">Mostrando os {estado.dados.eventos.length} eventos mais recentes.</p>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
