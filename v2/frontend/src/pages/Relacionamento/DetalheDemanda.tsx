/**
 * Detalhe de uma demanda, num Drawer: dados, situação, linha do tempo, novo encaminhamento e
 * "Corrigir" (o mesmo formulário da Nova demanda, preenchido). Quem só lê não muda nada.
 *
 * Corrigindo, o X e o Esc voltam ao detalhe (não fecham o painel), e o clique no fundo não faz nada.
 */
import { useCallback, useEffect, useRef, useState, type JSX } from 'react';
import { Alert, Button, Descriptions, Drawer, Input, Select, Skeleton, Tag, Typography, message } from 'antd';
import type { TextAreaRef } from 'antd/es/input/TextArea';
import { EditOutlined } from '@ant-design/icons';
import { Link } from 'react-router';

import {
  AREAS,
  CANAIS,
  ENCAMINHAMENTO_MAX,
  ORIGENS,
  SITUACOES,
  atualizarDemanda,
  getDemanda,
  registrarEncaminhamento,
  rotuloDe,
  type Demanda,
  type DemandaDetalhe as Detalhada,
  type DemandaPayload,
  type SituacaoDemanda,
} from '../../api/relacionamento';
import { formatFortaleza } from '../../utils/datetime';
import { mensagemDoErro } from '../AdminDAT/usuario_form_helpers';
import { dataBr, estaVencida, useCarga } from './comum';
import FormularioDemanda from './FormularioDemanda';
import { Confirmacao, TagDaSituacao, TagDoTipo, type Volta } from './pecas';

const { Text } = Typography;

interface Props {
  /** A linha escolhida na lista (objeto novo a cada abertura); fica depois de fechar, para o conteúdo não sumir na animação. */
  demanda: Demanda | null;
  aberto: boolean;
  podeEscrever: boolean;
  /** Link "Ver histórico do município" (some na própria página do histórico). */
  mostrarMunicipio?: boolean;
  onFechar: () => void;
  /** Algo foi gravado: a lista e os indicadores precisam recarregar. */
  onMudou: () => void;
}

export default function DetalheDemanda({
  demanda,
  aberto,
  podeEscrever,
  mostrarMunicipio = true,
  onFechar,
  onMudou,
}: Props): JSX.Element {
  const [corrigindo, setCorrigindo] = useState(false);
  const corpo = useRef<HTMLDivElement>(null);
  // Depende do objeto, não do id: cada abertura busca de novo (a lista pode ter mudado a demanda).
  const buscar = useCallback(() => (demanda ? getDemanda(demanda.id) : Promise.resolve(null)), [demanda]);
  const carga = useCarga<Detalhada | null>(buscar, null);
  // O detalhe de outra demanda não aparece enquanto o novo carrega.
  const detalhe = demanda && carga.dados?.id === demanda.id ? carga.dados : null;

  return (
    <Drawer
      title={detalhe?.municipio_rotulo ?? demanda?.municipio_rotulo ?? 'Demanda'}
      open={aberto}
      onClose={() => (corrigindo ? setCorrigindo(false) : onFechar())}
      maskClosable={!corrigindo}
      width={640}
      // Sem isto o foco fica na linha da lista, atrás do painel (o autoFocus do AntD não pega na 1ª abertura).
      afterOpenChange={(abriu) => {
        if (abriu && !corpo.current?.closest('[role="dialog"]')?.contains(document.activeElement)) corpo.current?.focus();
      }}
    >
      <div ref={corpo} tabIndex={-1} className="outline-none">
        {carga.erro && !carga.carregando && (
          <Alert
            type="error"
            showIcon
            className="mb-4"
            message="Não foi possível carregar a demanda."
            description={carga.erro}
            action={
              <Button size="small" onClick={() => void carga.recarregar()}>
                Tentar de novo
              </Button>
            }
          />
        )}
        {detalhe ? (
          <Conteudo
            key={detalhe.id}
            demanda={detalhe}
            recarregar={carga.recarregar}
            podeEscrever={podeEscrever}
            mostrarMunicipio={mostrarMunicipio}
            corrigindo={corrigindo}
            onCorrigir={setCorrigindo}
            onMudou={onMudou}
          />
        ) : (
          !carga.erro && <Skeleton active />
        )}
      </div>
    </Drawer>
  );
}

function Conteudo({
  demanda,
  recarregar,
  podeEscrever,
  mostrarMunicipio,
  corrigindo,
  onCorrigir,
  onMudou,
}: {
  demanda: Detalhada;
  recarregar: () => Promise<boolean>;
  podeEscrever: boolean;
  mostrarMunicipio: boolean;
  corrigindo: boolean;
  onCorrigir: (corrigindo: boolean) => void;
  onMudou: () => void;
}): JSX.Element {
  const { id } = demanda;
  const [salvandoSituacao, setSalvandoSituacao] = useState(false);
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  // Confirmação de uma gravação, no lugar onde a pessoa estava (a `n` nova faz a mensagem receber o foco de novo).
  const [confirmacao, setConfirmacao] = useState<{ onde: 'topo' | 'encaminhamento'; texto: string; n: number } | null>(null);
  const confirmacoes = useRef(0);
  const confirmar = (onde: 'topo' | 'encaminhamento', texto: string): void =>
    setConfirmacao({ onde, texto, n: ++confirmacoes.current });
  const campoEncaminhamento = useRef<TextAreaRef>(null);
  const botaoCorrigir = useRef<HTMLButtonElement>(null);
  const tituloDaCorrecao = useRef<HTMLHeadingElement>(null);
  const estavaCorrigindo = useRef(false);
  const salvouACorrecao = useRef(false);

  // O foco acompanha a troca: entra no título da correção; ao cancelar volta ao "Corrigir"; ao salvar vai
  // para a confirmação (que o pega ao entrar na tela).
  useEffect(() => {
    if (corrigindo) tituloDaCorrecao.current?.focus();
    else if (estavaCorrigindo.current && !salvouACorrecao.current) botaoCorrigir.current?.focus();
    salvouACorrecao.current = false;
    estavaCorrigindo.current = corrigindo;
  }, [corrigindo]);

  /** Recarrega o detalhe (quem chama espera, para o valor novo não piscar) e avisa a lista. */
  const atualizar = async (): Promise<void> => {
    onMudou();
    await recarregar();
  };

  const mudarSituacao = async (situacao: SituacaoDemanda): Promise<void> => {
    setSalvandoSituacao(true);
    try {
      await atualizarDemanda(id, { situacao });
      message.success('Situação atualizada.');
      await atualizar();
    } catch (error) {
      message.error(`Não foi possível mudar a situação: ${mensagemDoErro(error)}`);
    } finally {
      setSalvandoSituacao(false);
    }
  };

  const registrar = async (): Promise<void> => {
    // A confirmação do registro anterior sai: se esta tentativa falhar (ou vier vazia), o verde não pode ficar ao lado do texto não gravado.
    setConfirmacao(null);
    if (!texto.trim()) {
      message.warning('Escreva o encaminhamento antes de registrar.');
      campoEncaminhamento.current?.focus();
      return;
    }
    setEnviando(true);
    try {
      await registrarEncaminhamento(id, texto.trim());
      setTexto('');
      confirmar('encaminhamento', 'Encaminhamento registrado.');
      await atualizar();
    } catch (error) {
      message.error(`Não foi possível registrar: ${mensagemDoErro(error)}`);
    } finally {
      setEnviando(false);
    }
  };

  const salvarCorrecao = async (payload: DemandaPayload): Promise<void> => {
    await atualizarDemanda(id, payload);
    await atualizar();
    salvouACorrecao.current = true;
    confirmar('topo', 'Demanda corrigida.');
    onCorrigir(false);
  };

  if (corrigindo) {
    return (
      <>
        <h2 ref={tituloDaCorrecao} tabIndex={-1} className="mb-4 text-base font-semibold">
          Corrigir demanda nº {id}
        </h2>
        <FormularioDemanda
          inicial={demanda}
          textoSalvar="Salvar correção"
          onSalvar={salvarCorrecao}
          onCancelar={() => onCorrigir(false)}
        />
      </>
    );
  }

  const contato = [demanda.contato_nome, demanda.contato_cargo].filter(Boolean).join(', ');

  return (
    <div className="flex flex-col gap-6">
      {confirmacao?.onde === 'topo' && <Confirmacao key={confirmacao.n} texto={confirmacao.texto} className="" />}
      <section>
        <Text type="secondary" className="block mb-2">
          Demanda nº {id}
        </Text>
        <div className="flex flex-wrap items-center gap-y-1">
          <TagDoTipo tipo={demanda.tipo} />
          {demanda.categoria_nome && <Tag style={{ whiteSpace: 'normal' }}>{demanda.categoria_nome}</Tag>}
          {estaVencida(demanda) && <Tag color="red">Prazo vencido</Tag>}
        </div>
        <p className="mt-3 whitespace-pre-wrap break-words font-semibold">{demanda.descricao}</p>
      </section>

      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="m-0 text-base font-semibold">Dados da demanda</h2>
          {podeEscrever && (
            <Button
              ref={botaoCorrigir}
              size="large"
              icon={<EditOutlined aria-hidden="true" />}
              onClick={() => {
                setConfirmacao(null);
                onCorrigir(true);
              }}
            >
              Corrigir
            </Button>
          )}
        </div>
        <Descriptions
          size="small"
          column={1}
          items={[
            {
              key: 'municipio',
              label: 'Município',
              children: (
                <>
                  {demanda.municipio_rotulo}
                  {mostrarMunicipio && (
                    <>
                      {' · '}
                      <Link
                        to={`/relacionamento/municipios/${demanda.municipio}`}
                        state={{ voltar: { para: '/relacionamento/demandas', texto: 'Voltar às demandas' } satisfies Volta }}
                      >
                        Ver histórico do município
                      </Link>
                    </>
                  )}
                </>
              ),
            },
            {
              key: 'situacao',
              label: 'Situação',
              children: podeEscrever ? (
                <Select<SituacaoDemanda>
                  aria-label="Situação da demanda"
                  value={demanda.situacao}
                  options={[...SITUACOES]}
                  onChange={(situacao) => void mudarSituacao(situacao)}
                  loading={salvandoSituacao}
                  disabled={salvandoSituacao}
                  className="w-full max-w-64"
                />
              ) : (
                <TagDaSituacao situacao={demanda.situacao} />
              ),
            },
            { key: 'colecao', label: 'Coleção', children: demanda.colecao_nome ?? 'Não se aplica' },
            { key: 'canal', label: 'Canal', children: rotuloDe(CANAIS, demanda.canal) },
            { key: 'contato', label: 'Contato no município', children: contato },
            ...(demanda.observacao_interna
              ? [{ key: 'obs', label: 'Observação interna', children: demanda.observacao_interna }]
              : []),
            { key: 'data', label: 'Data do contato', children: dataBr(demanda.data_contato) },
            { key: 'registrada', label: 'Registrada por', children: demanda.registrada_por },
            { key: 'prazo', label: 'Prazo', children: dataBr(demanda.prazo) },
            {
              key: 'areas',
              label: 'Áreas envolvidas',
              children: demanda.areas.length ? demanda.areas.map((a) => rotuloDe(AREAS, a)).join(', ') : 'Nenhuma',
            },
            ...(demanda.origem !== 'RELACIONAMENTO'
              ? [{ key: 'origem', label: 'Origem', children: rotuloDe(ORIGENS, demanda.origem) }]
              : []),
          ]}
        />
      </section>

      <section>
        <h2 className="mb-3 text-base font-semibold">Encaminhamentos</h2>
        <ol className="m-0 list-none border-0 border-l-2 border-solid border-gray-200 pl-4">
          {demanda.encaminhamentos.map((e) => (
            <li key={e.id} className="mb-3">
              <time dateTime={e.criado_em} className="block text-xs text-gray-600">
                {formatFortaleza(e.criado_em)}
              </time>
              <span className="whitespace-pre-wrap break-words">{e.texto}</span>
            </li>
          ))}
        </ol>
        {podeEscrever && (
          <div className="mt-2 flex flex-col items-start gap-2">
            <label htmlFor="novo-encaminhamento">Novo encaminhamento</label>
            <Input.TextArea
              id="novo-encaminhamento"
              ref={campoEncaminhamento}
              rows={2}
              maxLength={ENCAMINHAMENTO_MAX}
              value={texto}
              onChange={(evento) => setTexto(evento.target.value)}
              placeholder="Ex.: Pedi à Logística o rastreio do envio."
            />
            <Button type="primary" size="large" loading={enviando} onClick={() => void registrar()}>
              Registrar encaminhamento
            </Button>
            {confirmacao?.onde === 'encaminhamento' && (
              <Confirmacao key={confirmacao.n} texto={confirmacao.texto} className="w-full" />
            )}
          </div>
        )}
      </section>
    </div>
  );
}
