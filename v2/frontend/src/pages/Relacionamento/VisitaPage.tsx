/**
 * Uma visita da Expedição Aprender: os dados, as 10 etapas, o resultado de cada município, os visitantes e o
 * relatório. Quem só lê (Diretoria) não muda nada e não recebe o nome dos visitantes. As regras (a visita antes do
 * relatório, o resultado só depois da visita) são do servidor: a recusa aparece no diálogo, com o motivo.
 */
import { useCallback, useEffect, useRef, useState, type JSX, type ReactNode } from 'react';
import { Alert, Button, Card, DatePicker, Descriptions, Form, Input, Modal, Radio, Select, Skeleton, Typography, message } from 'antd';
import { CheckCircleFilled, DeleteOutlined, EditOutlined } from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import { Link, useLocation, useNavigate, useParams } from 'react-router';

import {
  CONTATO_MAX,
  ETAPA_VISITA,
  RELATORIO_MAX,
  RESULTADOS,
  TRANSPORTES,
  atualizarVisita,
  getVisita,
  marcarEtapa,
  marcarResultado,
  rotuloDe,
  type CorrecaoDaVisita,
  type EtapaDaVisita,
  type MunicipioDaVisita,
  type ResultadoDaVisita,
  type Suspensao,
  type Visitante,
  type VisitantePayload,
  type VisitaDetalhe,
} from '../../api/relacionamento';
import { AcoesLinha, larguraAcoesLinha } from '../../components/AcoesLinha';
import { FalhaAoCarregar } from '../../components/FalhaAoCarregar';
import ResponsiveTable, { VISIVEL_A_PARTIR, type ColunaResponsiva } from '../../components/ResponsiveTable';
import { useAcesso } from '../../contexts/AcessoContext';
import type { ID } from '../../types';
import { mensagemDoErro } from '../AdminDAT/usuario_form_helpers';
import { dataBr, dataDaVisita, hojeFortaleza, useCarga } from './comum';
import FormularioVisita from './FormularioVisita';
import { AvisoDeSaida, Cabecalho, Confirmacao, TagDaVisita, TagDoResultado, type Volta } from './pecas';

const { Text } = Typography;

const LISTA = '/relacionamento/expedicoes';
const iso = (dia: Dayjs): string => dia.format('YYYY-MM-DD');
const depoisDeHoje = (dia: Dayjs): boolean => dia.isAfter(hojeFortaleza(), 'day');

interface DaVisita {
  visita: VisitaDetalhe;
  podeEscrever: boolean;
  /** Põe na tela o que o servidor devolveu. */
  onMudou: (visita: VisitaDetalhe) => void;
}

function Bloco({ id, titulo, acao, children }: { id: string; titulo: string; acao?: ReactNode; children: ReactNode }): JSX.Element {
  return (
    <section aria-labelledby={id} className="mb-6">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 id={id} tabIndex={-1} className="m-0 text-lg font-semibold">
          {titulo}
        </h2>
        {acao}
      </div>
      {children}
    </section>
  );
}

/** Diálogo de gravação: o motivo da recusa fica nele, e ele só fecha quando dá certo. */
function Dialogo({
  titulo,
  textoOk,
  salvar,
  onFechar,
  children,
}: {
  titulo: string;
  textoOk: string;
  /** `false`: o formulário tem campo faltando (ele mesmo mostra). */
  salvar: () => Promise<boolean>;
  onFechar: () => void;
  children: ReactNode;
}): JSX.Element {
  const [aberto, setAberto] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const confirmar = async (): Promise<void> => {
    setSalvando(true);
    setErro(null);
    try {
      if (await salvar()) setAberto(false);
    } catch (error) {
      setErro(mensagemDoErro(error));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Modal
      open={aberto}
      title={titulo}
      okText={textoOk}
      cancelText="Cancelar"
      confirmLoading={salvando}
      maskClosable={false}
      onOk={() => void confirmar()}
      onCancel={() => setAberto(false)}
      afterClose={onFechar} // sai só depois da animação: o foco volta para o botão que abriu
    >
      {children}
      {erro && <Alert type="error" showIcon className="mt-3" message={erro} />}
    </Modal>
  );
}

function DialogoDaEtapa({ visita, etapa, onMudou, onFechar }: Omit<DaVisita, 'podeEscrever'> & { etapa: EtapaDaVisita; onFechar: () => void }): JSX.Element {
  // A etapa da visita acontece no dia da visita; as outras, em geral, hoje.
  const [dia, setDia] = useState<Dayjs>(() => {
    const hoje = hojeFortaleza();
    return dayjs(etapa.numero === ETAPA_VISITA && visita.data && visita.data < hoje ? visita.data : hoje);
  });
  return (
    <Dialogo
      titulo={`Concluir a etapa ${etapa.numero}`}
      textoOk="Concluir etapa"
      onFechar={onFechar}
      salvar={async () => {
        onMudou(await marcarEtapa(visita.id, etapa.numero, iso(dia)));
        message.success(`Etapa ${etapa.numero} concluída.`);
        return true;
      }}
    >
      <p>{etapa.titulo}.</p>
      <label htmlFor="etapa-dia" className="mb-1 block">
        Dia em que foi concluída
      </label>
      <DatePicker
        id="etapa-dia"
        format="DD/MM/YYYY"
        className="w-full"
        allowClear={false}
        value={dia}
        onChange={(novo: Dayjs | null) => novo && setDia(novo)}
        disabledDate={depoisDeHoje}
      />
    </Dialogo>
  );
}

function Etapas({ visita, podeEscrever, onMudou }: DaVisita): JSX.Element {
  const [concluindo, setConcluindo] = useState<EtapaDaVisita | null>(null);
  const [reabrindo, setReabrindo] = useState<number | null>(null);
  const cancelada = visita.situacao === 'CANCELADA';

  const reabrir = async (etapa: EtapaDaVisita): Promise<void> => {
    setReabrindo(etapa.numero);
    try {
      onMudou(await marcarEtapa(visita.id, etapa.numero, null));
      message.success(`Etapa ${etapa.numero} reaberta.`);
    } catch (error) {
      message.error(`Não foi possível reabrir a etapa: ${mensagemDoErro(error)}`);
    } finally {
      setReabrindo(null);
    }
  };

  const feitas = visita.etapas.filter((e) => e.concluida_em).length;
  return (
    <Bloco id="visita-etapas" titulo={`Etapas (${feitas} de ${visita.etapas.length})`}>
      <ol className="m-0 list-none p-0">
        {visita.etapas.map((e) => {
          const atual = e.numero === visita.etapa_atual && !cancelada;
          return (
            <li
              key={e.numero}
              className={`flex items-center gap-x-3 border-0 border-b border-solid border-gray-200 px-2 py-2 ${atual ? 'bg-gray-100' : ''}`}
              {...(atual && { 'aria-current': 'step' as const })}
            >
              <span className="w-6 shrink-0 text-center font-semibold tabular-nums">
                {e.concluida_em ? <CheckCircleFilled className="text-primary-dark" aria-hidden /> : e.numero}
              </span>
              <div className="min-w-0 flex-1 break-words">
                <div className={atual ? 'font-semibold' : ''}>
                  {e.concluida_em && <span className="sr-only">Etapa {e.numero}: </span>}
                  {e.titulo}
                </div>
                <Text type="secondary">
                  {e.responsavel}
                  {e.concluida_em ? ` · concluída em ${dataBr(e.concluida_em)}` : atual ? ' · próxima etapa' : ''}
                </Text>
              </div>
              {podeEscrever && !cancelada && (
                <Button
                  type={e.concluida_em ? 'text' : atual ? 'primary' : 'default'}
                  aria-label={`${e.concluida_em ? 'Reabrir' : 'Concluir'} a etapa ${e.numero}: ${e.titulo}`}
                  loading={reabrindo === e.numero}
                  onClick={() => (e.concluida_em ? void reabrir(e) : setConcluindo(e))}
                >
                  {e.concluida_em ? 'Reabrir' : 'Concluir'}
                </Button>
              )}
            </li>
          );
        })}
      </ol>
      {concluindo && (
        <DialogoDaEtapa visita={visita} etapa={concluindo} onMudou={onMudou} onFechar={() => setConcluindo(null)} />
      )}
    </Bloco>
  );
}

function DialogoDoResultado({ visita, municipio, onMudou, onFechar }: Omit<DaVisita, 'podeEscrever'> & { municipio: MunicipioDaVisita; onFechar: () => void }): JSX.Element {
  const [resultado, setResultado] = useState<ResultadoDaVisita | ''>(municipio.resultado);
  const [dia, setDia] = useState<Dayjs | null>(municipio.resultado_em ? dayjs(municipio.resultado_em) : null);
  return (
    <Dialogo
      titulo={`Resultado: ${municipio.rotulo}`}
      textoOk="Salvar resultado"
      onFechar={onFechar}
      salvar={async () => {
        onMudou(
          await marcarResultado(visita.id, {
            municipio: municipio.municipio,
            resultado,
            resultado_em: resultado === 'FECHADO' && dia ? iso(dia) : null,
          }),
        );
        message.success(`Resultado de ${municipio.rotulo} salvo.`);
        return true;
      }}
    >
      <p id="resultado-pergunta" className="mb-2">
        No que deu a visita deste município?
      </p>
      <Radio.Group
        {...{ role: 'radiogroup', 'aria-labelledby': 'resultado-pergunta' }}
        className="mb-3 flex flex-col gap-2"
        value={resultado}
        onChange={(evento) => setResultado(evento.target.value as ResultadoDaVisita | '')}
        options={[...RESULTADOS, { value: '', label: 'Ainda sem resultado' }]}
      />
      {resultado === 'FECHADO' && (
        <>
          <label htmlFor="resultado-dia" className="mb-1 block">
            Dia em que o contrato foi fechado
          </label>
          <DatePicker
            id="resultado-dia"
            format="DD/MM/YYYY"
            className="w-full"
            value={dia}
            onChange={setDia}
            disabledDate={(d) => depoisDeHoje(d) || (visita.data !== null && d.isBefore(visita.data, 'day'))}
          />
        </>
      )}
    </Dialogo>
  );
}

function Municipios({ visita, podeEscrever, onMudou }: DaVisita): JSX.Element {
  const [marcando, setMarcando] = useState<MunicipioDaVisita | null>(null);
  const aconteceu = visita.situacao === 'REALIZADA' || visita.situacao === 'CONCLUIDA';
  return (
    <Bloco id="visita-municipios" titulo={`Municípios (${visita.municipios.length})`}>
      {!aconteceu && <p className="mb-2">O resultado de cada município entra depois que a etapa {ETAPA_VISITA}, a da visita, é concluída.</p>}
      <ul className="m-0 list-none p-0">
        {visita.municipios.map((m) => (
          <li
            key={m.municipio}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 border-0 border-b border-solid border-gray-200 py-2"
          >
            <Link
              to={`/relacionamento/municipios/${m.municipio}`}
              state={{ voltar: { para: `${LISTA}/${visita.id}`, texto: 'Voltar à visita' } satisfies Volta }}
              className="min-w-0 basis-full break-words underline"
            >
              {m.rotulo}
            </Link>
            {aconteceu && (
              <span>
                <TagDoResultado resultado={m.resultado} />
                {m.resultado_em && <span className="tabular-nums">em {dataBr(m.resultado_em)}</span>}
              </span>
            )}
            {aconteceu && podeEscrever && (
              <Button aria-label={`${m.resultado ? 'Mudar' : 'Marcar'} o resultado de ${m.rotulo}`} onClick={() => setMarcando(m)}>
                {m.resultado ? 'Mudar' : 'Marcar resultado'}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {marcando && (
        <DialogoDoResultado visita={visita} municipio={marcando} onMudou={onMudou} onFechar={() => setMarcando(null)} />
      )}
    </Bloco>
  );
}

function DialogoDoVisitante({
  visita,
  indice,
  onMudou,
  onFechar,
}: Omit<DaVisita, 'podeEscrever'> & { /** `null`: um novo. */ indice: number | null; onFechar: () => void }): JSX.Element {
  const [form] = Form.useForm<Partial<VisitantePayload>>();
  const atual = indice === null ? undefined : visita.visitantes[indice];
  const unico = visita.municipios.length === 1 ? visita.municipios[0]?.municipio : undefined;
  return (
    <Dialogo
      titulo={atual ? 'Corrigir visitante' : 'Novo visitante'}
      textoOk="Salvar visitante"
      onFechar={onFechar}
      salvar={async () => {
        const v = await form.validateFields().catch(() => null);
        if (!v) return false;
        const novo: VisitantePayload = {
          nome: v.nome?.trim() ?? '',
          cargo: v.cargo?.trim() ?? '',
          funcao: v.funcao?.trim() ?? '',
          municipio: v.municipio as ID,
          transporte: v.transporte ?? '',
        };
        onMudou(await gravarVisitantes(visita, atual ? visita.visitantes.map((x, i) => (i === indice ? novo : x)) : [...visita.visitantes, novo]));
        message.success('Visitante salvo.');
        return true;
      }}
    >
      <Form form={form} name="visitante" layout="vertical" initialValues={atual ?? { municipio: unico, transporte: '' }}>
        <Form.Item label="Nome" name="nome" rules={[{ required: true, whitespace: true, message: 'Informe o nome do visitante.' }]}>
          <Input maxLength={CONTATO_MAX} autoComplete="off" />
        </Form.Item>
        <Form.Item
          label="Cargo"
          name="cargo"
          rules={[{ required: true, whitespace: true, message: 'Informe o cargo do visitante.' }]}
          extra="Nunca escreva telefone, e-mail ou CPF."
        >
          <Input maxLength={CONTATO_MAX} placeholder="Ex.: Secretária de Educação" autoComplete="off" />
        </Form.Item>
        <Form.Item label="Função na visita" name="funcao">
          <Input maxLength={CONTATO_MAX} placeholder="Ex.: acompanha a parte pedagógica" autoComplete="off" />
        </Form.Item>
        <Form.Item label="Município" name="municipio" rules={[{ required: true, message: 'Escolha o município do visitante.' }]}>
          <Select placeholder="Selecione" options={visita.municipios.map((m) => ({ value: m.municipio, label: m.rotulo }))} />
        </Form.Item>
        <Form.Item label="Transporte" name="transporte">
          <Select options={[{ value: '', label: 'A definir' }, ...TRANSPORTES]} />
        </Form.Item>
      </Form>
    </Dialogo>
  );
}

// ponytail: a lista vai inteira; duas pessoas incluindo visitantes na mesma visita ao mesmo tempo, vale a última.
// Se isso acontecer no dia a dia, criar uma rota por visitante.
const gravarVisitantes = (visita: VisitaDetalhe, lista: Visitante[]): Promise<VisitaDetalhe> =>
  atualizarVisita(visita.id, { visitantes: lista.map((v) => ({ ...v, nome: v.nome ?? '' })) });

type LinhaDeVisitante = Visitante & { indice: number };

function Visitantes({ visita, podeEscrever, onMudou }: DaVisita): JSX.Element {
  const [editando, setEditando] = useState<{ indice: number | null } | null>(null);
  // Um ano depois da visita os nomes são apagados, e o servidor não aceita mais visitantes.
  const nomesApagados = visita.visitantes.some((v) => v.nome === '');
  const podeMudar = podeEscrever && !nomesApagados;
  const quem = (v: LinhaDeVisitante): string => v.nome || v.cargo;
  const municipioDe = (id: ID): string => visita.municipios.find((m) => m.municipio === id)?.rotulo ?? '—';

  const tirar = (linha: LinhaDeVisitante): void => {
    Modal.confirm({
      title: `Tirar ${quem(linha)} da visita?`,
      content: 'O nome sai do sistema. Se for engano, é preciso incluir de novo.',
      okText: 'Tirar',
      okType: 'danger',
      cancelText: 'Voltar',
      autoFocusButton: 'cancel',
      onOk: async () => {
        try {
          onMudou(await gravarVisitantes(visita, visita.visitantes.filter((_, i) => i !== linha.indice)));
          message.success('Visitante tirado da visita.');
          document.getElementById('visita-visitantes')?.focus();
        } catch (error) {
          message.error(`Não foi possível tirar o visitante: ${mensagemDoErro(error)}`);
        }
      },
    });
  };

  const colunas: ColunaResponsiva<LinhaDeVisitante>[] = [
    {
      title: podeEscrever ? 'Visitante' : 'Cargo',
      key: 'quem',
      render: (_, v) =>
        podeEscrever ? (
          <>
            <div className="break-words font-semibold">{v.nome || 'Nome apagado'}</div>
            <Text type="secondary" className="break-words">
              {v.cargo}
            </Text>
          </>
        ) : (
          v.cargo
        ),
    },
    { title: 'Função', key: 'funcao', responsive: VISIVEL_A_PARTIR.lg, render: (_, v) => v.funcao || '—' },
    { title: 'Município', key: 'municipio', responsive: VISIVEL_A_PARTIR.md, render: (_, v) => municipioDe(v.municipio) },
    {
      title: 'Transporte',
      key: 'transporte',
      width: 120,
      responsive: VISIVEL_A_PARTIR.sm,
      render: (_, v) => (v.transporte ? rotuloDe(TRANSPORTES, v.transporte) : 'A definir'),
    },
    ...(podeMudar
      ? ([
          {
            title: <span className="sr-only">Ações</span>,
            key: 'acoes',
            width: larguraAcoesLinha(2),
            render: (_, v) => (
              <AcoesLinha
                alvo={quem(v)}
                acoes={[
                  { chave: 'corrigir', rotulo: 'Corrigir', icone: <EditOutlined />, onClick: () => setEditando({ indice: v.indice }) },
                  { chave: 'tirar', rotulo: 'Tirar da visita', icone: <DeleteOutlined />, perigo: true, onClick: () => tirar(v) },
                ]}
              />
            ),
          },
        ] satisfies ColunaResponsiva<LinhaDeVisitante>[])
      : []),
  ];

  return (
    <Bloco
      id="visita-visitantes"
      titulo={`Visitantes (${visita.visitantes.length})`}
      acao={podeMudar && <Button onClick={() => setEditando({ indice: null })}>Incluir visitante</Button>}
    >
      {podeEscrever && (
        <p className="mb-2">
          {nomesApagados
            ? 'Os nomes foram apagados um ano depois da visita. O cargo e o município ficam.'
            : 'Um ano depois da visita os nomes são apagados sozinhos; o cargo e o município ficam.'}
        </p>
      )}
      <ResponsiveTable<LinhaDeVisitante>
        columns={colunas}
        dataSource={visita.visitantes.map((v, indice) => ({ ...v, indice }))}
        rowKey="indice"
        nomeDaLinha={quem}
        pagination={false}
        locale={{ emptyText: 'Ainda não há visitantes. Eles costumam entrar na etapa 4, quando o parceiro envia os dados.' }}
      />
      {editando && (
        <DialogoDoVisitante visita={visita} indice={editando.indice} onMudou={onMudou} onFechar={() => setEditando(null)} />
      )}
    </Bloco>
  );
}

function Relatorio({
  visita,
  podeEscrever,
  onMudou,
  rascunho,
  onRascunho,
}: DaVisita & {
  /** O texto ainda não salvo; `null`: vale o da visita. Fica na página, para não sumir quando "Corrigir dados" abre. */
  rascunho: string | null;
  onRascunho: (texto: string | null) => void;
}): JSX.Element {
  const texto = rascunho ?? visita.relatorio;
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const salvar = async (): Promise<void> => {
    setSalvando(true);
    setErro(null);
    try {
      const nova = await atualizarVisita(visita.id, { relatorio: texto.trim() });
      onRascunho(null);
      onMudou(nova);
      message.success('Relatório salvo.');
    } catch (error) {
      setErro(mensagemDoErro(error));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Bloco id="visita-relatorio" titulo="Relatório da visita">
      {podeEscrever ? (
        <>
          <p id="visita-relatorio-dica" className="mb-2">
            Como foi, o que chamou a atenção e os próximos passos. Sem telefone, e-mail ou CPF. Com o texto salvo, dá para
            concluir a etapa 10.
          </p>
          <Input.TextArea
            aria-labelledby="visita-relatorio"
            aria-describedby="visita-relatorio-dica"
            rows={6}
            maxLength={RELATORIO_MAX}
            value={texto}
            onChange={(evento) => onRascunho(evento.target.value)}
          />
          {erro && <Alert type="error" showIcon className="mt-3" message={erro} />}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button type="primary" loading={salvando} disabled={texto.trim() === visita.relatorio} onClick={() => void salvar()}>
              Salvar relatório
            </Button>
            {texto.trim() !== visita.relatorio && <Text type="secondary">Há mudanças ainda não salvas.</Text>}
          </div>
        </>
      ) : (
        <p className="whitespace-pre-wrap break-words">{visita.relatorio || 'O relatório ainda não foi escrito.'}</p>
      )}
    </Bloco>
  );
}

const SUSPENDER: Record<Exclude<Suspensao, ''>, { titulo: string; texto: string; ok: string; pronto: string }> = {
  ADIADA: {
    titulo: 'Adiar a visita?',
    texto: 'As etapas ficam como estão. Quando houver data nova, use “Retomar visita” e corrija a data.',
    ok: 'Adiar visita',
    pronto: 'Visita adiada.',
  },
  CANCELADA: {
    titulo: 'Cancelar a visita?',
    texto: 'Ela continua na lista como cancelada, e as etapas não mudam mais. Dá para retomar depois.',
    ok: 'Cancelar visita',
    pronto: 'Visita cancelada.',
  },
};

export default function VisitaPage(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  const { caps } = useAcesso();
  const podeEscrever = caps.canManageDemandasMunicipio;
  const [corrigindo, setCorrigindo] = useState(false);
  const [rascunho, setRascunho] = useState<{ visita: ID; texto: string } | null>(null);
  // O aviso da Nova visita vem na navegação e sai do histórico: recarregar não o repete.
  const { pathname, state: estado } = useLocation() as {
    pathname: string;
    state: { aviso?: string; voltar?: Volta } | null;
  };
  const navigate = useNavigate();
  const [aviso, setAviso] = useState<string | null>(() => estado?.aviso ?? null);
  const veioAviso = useRef(aviso !== null);
  useEffect(() => {
    if (!veioAviso.current) return;
    veioAviso.current = false;
    void navigate(pathname, { replace: true, state: null });
  }, [navigate, pathname]);

  const titulo = useRef({ focus: () => document.getElementById('visita-titulo')?.focus() });
  const buscar = useCallback(() => getVisita(Number(id)), [id]);
  const carga = useCarga<VisitaDetalhe | null>(buscar, null);
  const visita = carga.dados?.id === Number(id) ? carga.dados : null;

  const mudar = async (dados: CorrecaoDaVisita, pronto: string): Promise<void> => {
    if (!visita) return;
    carga.setDados(await atualizarVisita(visita.id, dados));
    message.success(pronto);
  };

  const suspender = (suspensao: Suspensao): void => {
    const falhou = (error: unknown): void => void message.error(`Não foi possível mudar a visita: ${mensagemDoErro(error)}`);
    if (!suspensao) {
      void mudar({ suspensao }, 'Visita retomada.').then(() => titulo.current.focus(), falhou);
      return;
    }
    const textos = SUSPENDER[suspensao];
    Modal.confirm({
      title: textos.titulo,
      content: textos.texto,
      okText: textos.ok,
      okButtonProps: { danger: suspensao === 'CANCELADA' },
      cancelText: 'Voltar',
      autoFocusButton: 'cancel',
      onOk: () => mudar({ suspensao }, textos.pronto).then(() => titulo.current.focus(), falhou),
    });
  };

  // O rascunho é da visita em que foi escrito: em outra visita, não vale.
  const relatorioNaoSalvo = visita && rascunho?.visita === visita.id ? rascunho.texto : null;
  const faltaSalvarRelatorio = relatorioNaoSalvo !== null && relatorioNaoSalvo.trim() !== visita?.relatorio;

  const partes = visita && { visita, podeEscrever, onMudou: (nova: VisitaDetalhe) => carga.setDados(nova) };
  const suspensa = visita?.situacao === 'ADIADA' || visita?.situacao === 'CANCELADA';
  const aberta = visita?.situacao === 'EM_PREPARACAO' || suspensa;

  return (
    <section className="p-3 sm:p-6 bg-gray-100" style={{ minHeight: 'calc(100vh - 64px)' }} aria-labelledby="visita-titulo">
      <Card>
        <Cabecalho
          id="visita-titulo"
          titulo={visita ? `Visita com ${visita.parceiro}` : 'Visita'}
          subtitulo={visita ? `Data da visita: ${dataDaVisita(visita, 'a combinar')}` : 'Expedição Aprender'}
          voltar={estado?.voltar ?? { para: LISTA, texto: 'Voltar às visitas' }}
        >
          {visita && !corrigindo && (
            <>
              <span className="self-center">
                <TagDaVisita situacao={visita.situacao} />
              </span>
              {podeEscrever && (
                <>
                  <Button icon={<EditOutlined aria-hidden aria-label="" />} onClick={() => setCorrigindo(true)}>
                    Corrigir dados
                  </Button>
                  {suspensa && <Button onClick={() => suspender('')}>Retomar visita</Button>}
                  {visita.situacao === 'EM_PREPARACAO' && <Button onClick={() => suspender('ADIADA')}>Adiar</Button>}
                  {aberta && visita.situacao !== 'CANCELADA' && (
                    <Button danger onClick={() => suspender('CANCELADA')}>
                      Cancelar visita
                    </Button>
                  )}
                </>
              )}
            </>
          )}
        </Cabecalho>

        {aviso && (
          <Confirmacao
            texto={aviso}
            onFechar={() => {
              setAviso(null);
              titulo.current.focus();
            }}
          />
        )}

        {carga.erro ? (
          <FalhaAoCarregar oque="a visita" erro={carga.erro} onTentarDeNovo={carga.recarregar} campo={titulo} />
        ) : !visita || !partes ? (
          <div role="status">
            <Skeleton active paragraph={{ rows: 8 }} />
            <span className="sr-only">Carregando a visita…</span>
          </div>
        ) : corrigindo ? (
          <FormularioVisita
            inicial={visita}
            faltaSalvarFora={faltaSalvarRelatorio}
            textoSalvar="Salvar correção"
            onSalvar={async (dados) => {
              await mudar(dados, 'Visita corrigida.');
              setCorrigindo(false);
              titulo.current.focus();
            }}
            onCancelar={() => {
              setCorrigindo(false);
              titulo.current.focus();
            }}
          />
        ) : (
          <div key={visita.id}>
            <AvisoDeSaida quando={faltaSalvarRelatorio} />
            <Descriptions
              size="small"
              column={1}
              className="mb-6"
              items={[
                {
                  key: 'colecoes',
                  label: 'Coleções de interesse',
                  children: visita.colecoes.map((c) => c.nome).join(', ') || 'Ainda não informadas',
                },
                { key: 'registro', label: 'Registrada por', children: visita.registrada_por },
              ]}
            />
            <div className="grid gap-x-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <Etapas {...partes} />
              <Municipios {...partes} />
            </div>
            <Visitantes {...partes} />
            <Relatorio
              {...partes}
              rascunho={relatorioNaoSalvo}
              onRascunho={(texto) => setRascunho(texto === null ? null : { visita: visita.id, texto })}
            />
          </div>
        )}
      </Card>
    </section>
  );
}
