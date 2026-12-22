/**
 * Admin DAT - Setores (LIB-64 PR 2 e 3): setor = gerência.
 *
 * Lista as gerências, inclusive as inativas, com a situação. Cada linha abre as funções daquela gerência: o nome, o
 * tipo (papel do vínculo) e as permissões de cada uma. É delas que vem o acesso de quem está lotado na gerência.
 * O DAT só vê (olho). O superusuário edita (lápis, PR 3): marca as permissões, vê quem ganha e quem perde, escreve
 * o motivo e salva uma versão nova; o histórico deixa voltar para uma versão. As travas vêm do servidor. Criar ou
 * excluir setor é na tela Gerências.
 */

import { useEffect, useRef, useState, type JSX, type Ref } from 'react';
import { flushSync } from 'react-dom';
import { Alert, Button, Card, Checkbox, Grid, Input, Modal, Spin, Tag, Tooltip, Typography } from 'antd';
import { EditOutlined, EyeOutlined } from '@ant-design/icons';
import { Link } from 'react-router';
import {
  getFuncoesDoSetor,
  historicoDasFuncoes,
  listGerencias,
  previaDasFuncoes,
  salvarFuncoesDoSetor,
} from '../../api/adminDAT';
import type {
  EdicaoDasFuncoes,
  FuncoesDoSetorResposta,
  GerenciaRecord,
  PreviaDasFuncoes,
  VersaoDasFuncoes,
} from '../../api/adminDAT';
import ResponsiveTable, { type ColunaResponsiva } from '../../components/ResponsiveTable';
import { larguraAcoesLinha } from '../../components/AcoesLinha';
import { TEXTO_DA_TAG } from '../../components/textoDaTag';
import { useAcesso } from '../../contexts/AcessoContext';
import { mensagemDoErro } from './usuario_form_helpers';

const { Title, Text, Paragraph } = Typography;

const TIPO: Record<string, string> = {
  GERENTE: 'Gerente',
  COORDENADOR: 'Coordenador',
  APOIO: 'Apoio de Coordenação',
  FORMADOR: 'Formador',
  EQUIPE: 'Equipe administrativa',
};

/** A9: o motivo precisa de pelo menos 10 letras (o servidor confere igual). */
const LETRAS_DO_MOTIVO = 10;

function Situacao({ ativo }: { ativo: boolean }): JSX.Element {
  const cor = ativo ? 'green' : 'red';
  return (
    <Tag color={cor} style={{ marginInlineEnd: 0, color: TEXTO_DA_TAG[cor] }}>
      {ativo ? 'Ativo' : 'Inativo'}
    </Tag>
  );
}

function dataDeFortaleza(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza', dateStyle: 'short', timeStyle: 'short' });
}

/** As funções só para ver (DAT). */
function LeituraDeFuncoes({ dados }: { dados: FuncoesDoSetorResposta }): JSX.Element {
  return (
    <ul className="m-0 list-none p-0">
      {dados.itens.map((funcao) => (
        <li key={funcao.id} className="mb-3">
          <Text strong>{funcao.nome}</Text>{' '}
          <Text type="secondary">(tipo: {TIPO[funcao.papel_base] ?? funcao.papel_base})</Text>
          {!funcao.ativa && <Tag className="ml-2">Desativada</Tag>}
          <div className="mt-1 flex flex-wrap gap-1">
            {funcao.capacidades.length === 0 ? (
              <Text type="secondary">Nenhuma permissão</Text>
            ) : (
              funcao.capacidades.map((c) => (
                <Tag key={c.codename} className="whitespace-normal" style={{ marginInlineEnd: 0 }}>
                  {c.label}
                </Tag>
              ))
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

interface Previa {
  resultado: PreviaDasFuncoes;
  corpo: EdicaoDasFuncoes;
  /** As caixas marcadas quando a prévia foi feita: mexer depois exige prévia nova. */
  chave: string;
}

interface QuemGanhaQuemPerdeProps {
  previa: Previa;
  rotulo: Record<string, string>;
  /** Para levar o foco à prévia ("Voltar para a versão", lá embaixo no histórico). */
  ref: Ref<HTMLDivElement>;
}

function QuemGanhaQuemPerde({ previa, rotulo, ref }: QuemGanhaQuemPerdeProps): JSX.Element {
  const { resultado, corpo } = previa;
  const nomes = (codenames: string[]): string => codenames.map((c) => rotulo[c] ?? c).join(', ');
  return (
    <div ref={ref} tabIndex={-1} className="mt-3 rounded border border-solid border-gray-200 p-3">
      {'restaura_versao' in corpo && <Paragraph strong>Voltar para a versão {corpo.restaura_versao}:</Paragraph>}
      {resultado.mudancas.length === 0 ? (
        <Text>
          {'restaura_versao' in corpo
            ? `Nada muda: a versão ${corpo.restaura_versao} é igual às funções salvas agora.`
            : 'Nada muda: as permissões marcadas são as de agora.'}
        </Text>
      ) : (
        <>
          <Text strong>O que muda nas funções</Text>
          <ul className="mb-2 mt-1 pl-5">
            {resultado.mudancas.map((m) => (
              <li key={m.funcao_id}>
                {m.nome}
                {m.ganha.length > 0 && `, ganha: ${nomes(m.ganha)}`}
                {m.perde.length > 0 && `, perde: ${nomes(m.perde)}`}
              </li>
            ))}
          </ul>
          <Text strong>Quem ganha e quem perde acesso</Text>
          {resultado.pessoas.length === 0 ? (
            <Paragraph className="mb-2">Ninguém lotado agora ganha nem perde acesso.</Paragraph>
          ) : (
            <ul className="mb-2 mt-1 pl-5">
              {resultado.pessoas.map((p) => (
                <li key={p.uid} className="break-words">
                  <Text strong>{p.nome}</Text>
                  {p.superusuario && ' (superusuário: o acesso real não muda)'}
                  {p.ganha.length > 0 && <div>{`ganha: ${p.ganha.map((c) => c.label).join(', ')}`}</div>}
                  {p.perde.length > 0 && <div>{`perde: ${p.perde.map((c) => c.label).join(', ')}`}</div>}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {resultado.avisos.length > 0 && (
        <ul className="mb-0 mt-1 pl-5">
          {resultado.avisos.map((aviso) => (
            <li key={aviso}>{aviso}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface EdicaoProps {
  dados: FuncoesDoSetorResposta;
  onSalvo: (versao: number) => void;
  onRecarregar: () => void;
}

/** O superusuário marca as permissões, vê a prévia, escreve o motivo e salva (LIB-64 PR 3). */
function EdicaoDeFuncoes({ dados, onSalvo, onRecarregar }: EdicaoProps): JSX.Element {
  const gerenciaId = dados.gerencia.id;
  const disponiveis = dados.capacidades_disponiveis ?? [];
  const rotulo = Object.fromEntries(disponiveis.map((c) => [c.codename, c.label]));
  const congelada = dados.congelada ?? null;
  const [marcadas, setMarcadas] = useState<Record<number, string[]>>(() =>
    Object.fromEntries(dados.itens.map((f) => [f.id, f.capacidades.map((c) => c.codename)])),
  );
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [motivo, setMotivo] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  /** A mensagem do 409 no salvar: fica, com "Recarregar as funções", até recarregar (ver de novo não a tira). */
  const [conflito, setConflito] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [historico, setHistorico] = useState<VersaoDasFuncoes[] | null>(null);
  const previaRef = useRef<HTMLDivElement>(null);
  const recarregarRef = useRef<HTMLButtonElement>(null);

  const corpoAtual: EdicaoDasFuncoes = {
    itens: dados.itens.map((f) => ({ id: f.id, capacidades: [...(marcadas[f.id] ?? [])].sort() })),
  };
  const chaveAtual = JSON.stringify(corpoAtual);
  const letras = (motivo.match(/\p{L}/gu) ?? []).length;
  const previaValida = previa !== null && previa.chave === chaveAtual;
  // Congelada (A10), a única prévia possível é a volta para a versão atual; o servidor recusa o resto.
  const podeSalvar =
    previaValida &&
    previa.resultado.mudancas.length > 0 &&
    letras >= LETRAS_DO_MOTIVO;

  const verPrevia = async (corpo: EdicaoDasFuncoes, focar = false): Promise<void> => {
    setErro(null);
    setOcupado(true);
    try {
      const resultado = await previaDasFuncoes(gerenciaId, corpo);
      flushSync(() => setPrevia({ resultado, corpo, chave: chaveAtual }));
      if (focar) previaRef.current?.focus();
    } catch (e) {
      // A prévia anterior não vale mais e o Salvar desliga. No 409 (mudança por fora), a saída é o histórico.
      setPrevia(null);
      setErro(mensagemDoErro(e));
    } finally {
      setOcupado(false);
    }
  };

  const salvar = async (): Promise<void> => {
    if (!previa) return;
    setErro(null);
    setOcupado(true);
    try {
      const salvo = await salvarFuncoesDoSetor(gerenciaId, {
        ...previa.corpo,
        versao_esperada: dados.versao,
        motivo: motivo.trim(),
        hash_previa: previa.resultado.hash,
      });
      setPrevia(null);
      setMotivo('');
      setHistorico(null);
      onSalvo(salvo.versao);
    } catch (e) {
      const conflitou = (e as { status?: number }).status === 409;
      flushSync(() => {
        if (conflitou) {
          setPrevia(null); // a prévia não vale mais: o Salvar desliga até ver de novo ou recarregar
          setConflito(mensagemDoErro(e));
        } else {
          setErro(mensagemDoErro(e));
        }
      });
      // O Salvar desligou com o foco nele: o foco vai para a saída, senão cai fora do painel (WCAG 2.4.3).
      if (conflitou) recarregarRef.current?.focus();
    } finally {
      setOcupado(false);
    }
  };

  const abrirHistorico = async (): Promise<void> => {
    setErro(null);
    try {
      setHistorico(await historicoDasFuncoes(gerenciaId));
    } catch (e) {
      setErro(mensagemDoErro(e));
    }
  };

  return (
    <>
      {congelada && <Alert className="mb-3" type="warning" showIcon message={congelada} />}
      {/* Congelada, as caixas ficariam todas desabilitadas, com rótulo em cinza claro: a leitura é pelas etiquetas. */}
      {congelada && <LeituraDeFuncoes dados={dados} />}
      {!congelada && dados.itens.map((funcao) => (
        <fieldset key={funcao.id} className="m-0 mb-3 min-w-0 border-0 p-0">
          <legend className="mb-1">
            <Text strong>{funcao.nome}</Text>{' '}
            <Text type="secondary">(tipo: {TIPO[funcao.papel_base] ?? funcao.papel_base})</Text>
            {!funcao.ativa && (
              <>
                <Tag className="ml-2">Desativada</Tag>
                <Text type="secondary" className="block text-xs">
                  Enquanto desativada, não dá permissão a ninguém.
                </Text>
              </>
            )}
          </legend>
          <Checkbox.Group
            className="flex flex-col gap-1"
            value={marcadas[funcao.id] ?? []}
            onChange={(valores) => setMarcadas((atual) => ({ ...atual, [funcao.id]: valores.map(String) }))}
          >
            {disponiveis.map((c) => {
              const trava = funcao.travas?.[c.codename];
              return (
                <Checkbox key={c.codename} value={c.codename} disabled={Boolean(trava)}>
                  {/* Text, com cor própria: no span, travada herdaria o cinza da caixa desabilitada (1,83:1). */}
                  <Text className="break-words">{c.label}</Text>
                  {c.mexe_na_agenda && <Tag className="ml-2">mexe na agenda</Tag>}
                  {trava && (
                    <Text type="secondary" className="block text-xs">
                      {trava}
                    </Text>
                  )}
                </Checkbox>
              );
            })}
          </Checkbox.Group>
        </fieldset>
      ))}
      {!congelada && (
        <Button onClick={() => void verPrevia(corpoAtual)} loading={ocupado}>
          Ver quem ganha e quem perde
        </Button>
      )}
      {/* Sempre na página: o leitor de tela só anuncia mudança em região que já estava lá (WCAG 4.1.3). */}
      <div role="status">
        {previa && !previaValida && (
          <Text className="mt-3 block">
            {'restaura_versao' in previa.corpo
              ? `Você mexeu nas caixas: a volta para a versão ${previa.corpo.restaura_versao} não vale mais. Para voltar, use o histórico de novo; para salvar as caixas, veja quem ganha e quem perde.`
              : 'Você mudou as caixas: veja de novo quem ganha e quem perde.'}
          </Text>
        )}
        {previaValida && <QuemGanhaQuemPerde ref={previaRef} previa={previa} rotulo={rotulo} />}
      </div>
      {(!congelada || previa) && (
        <>
          <label htmlFor="motivo-das-funcoes" className="mt-3 block font-semibold">
            Motivo
          </label>
          <Text type="secondary" id="motivo-das-funcoes-ajuda" className="block">
            Obrigatório, com pelo menos 10 letras. Não escreva nome nem CPF.
          </Text>
          <Input.TextArea
            id="motivo-das-funcoes"
            aria-describedby="motivo-das-funcoes-ajuda"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            maxLength={500}
            autoSize={{ minRows: 2 }}
          />
          {/* `loading`, não `disabled`, durante o envio: o botão não perde o foco (WCAG 2.4.3). */}
          <Button
            className="mt-2"
            type="primary"
            disabled={!podeSalvar}
            loading={ocupado}
            onClick={() => void salvar()}
          >
            Salvar
          </Button>
        </>
      )}
      {conflito && (
        <Alert
          className="mt-3"
          type="error"
          showIcon
          message={conflito}
          action={
            <Button ref={recarregarRef} size="small" onClick={onRecarregar}>
              Recarregar as funções
            </Button>
          }
        />
      )}
      {erro && <Alert className="mt-3" type="error" showIcon message={erro} />}
      <div className="mt-4">
        <Button onClick={() => void abrirHistorico()}>Ver o histórico</Button>
        {historico && (
          <ol aria-label="Versões" className="mt-2 pl-5">
            {historico.map((v) => (
              <li key={v.numero} className="mb-2 break-words">
                <Text strong>Versão {v.numero}</Text>
                {` · ${dataDeFortaleza(v.criada_em)} · ${v.autor ?? 'sistema'} · ${v.origem_label}`}
                {v.restaura_versao !== null && ` (volta da versão ${v.restaura_versao})`}
                {v.motivo && <div>{v.motivo}</div>}
                {/* Também na versão atual: desfaz o que mudou por fora dela (o servidor recusa editar antes).
                    Congelada (A10), só nela: repõe o estado que o ensaio da carga mediu. */}
                {(!congelada || v.numero === dados.versao) && (
                  <Button
                    type="link"
                    size="small"
                    className="p-0"
                    onClick={() => void verPrevia({ restaura_versao: v.numero }, true)}
                  >
                    Voltar para a versão {v.numero}
                  </Button>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>
    </>
  );
}

interface PainelProps {
  gerencia: GerenciaRecord;
  edita: boolean;
  open: boolean;
  onFechar: () => void;
  /** Depois da animação de saída: o Modal já devolveu o foco ao botão que o abriu (WCAG 2.4.3). */
  afterClose: () => void;
}

/** As funções da gerência: só leitura para o DAT, edição para o superusuário. */
function PainelDeFuncoes({ gerencia, edita, open, onFechar, afterClose }: PainelProps): JSX.Element {
  const [dados, setDados] = useState<FuncoesDoSetorResposta | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [recarga, setRecarga] = useState(0);
  /** Conta as cargas: a edição remonta a cada uma (a recarga depois de um 409 pode trazer a mesma versão). */
  const [carga, setCarga] = useState(0);
  const [aviso, setAviso] = useState<string | null>(null);
  const avisoRef = useRef<HTMLParagraphElement>(null);
  /** O aviso que entra quando a carga responde; até lá, o aviso diz só que está carregando. */
  const avisoDaCarga = useRef<string | null>(null);
  const tentarRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    getFuncoesDoSetor(gerencia.id)
      .then((novos) => {
        setDados(novos);
        setCarga((n) => n + 1);
        if (avisoDaCarga.current !== null) setAviso(avisoDaCarga.current);
        avisoDaCarga.current = null;
      })
      .catch((e: unknown) => {
        // A recarga não aconteceu: o "carregando" sai, e o foco que estava nele vai para o "Tentar de novo".
        const carregando = avisoDaCarga.current !== null;
        const focoNoAviso = document.activeElement === avisoRef.current;
        avisoDaCarga.current = null;
        flushSync(() => {
          // Sem a carga, a edição velha sai: salvar com a versão de antes daria um 409 falso.
          setDados(null);
          setErro(mensagemDoErro(e));
          if (carregando) setAviso(null);
        });
        if (carregando && focoNoAviso) tentarRef.current?.focus();
      });
  }, [gerencia.id, recarga]);

  // Sem função, não há caixa para marcar nem prévia possível (o servidor recusa sem versão).
  const editando = edita && dados?.capacidades_disponiveis !== undefined && dados.itens.length > 0;
  const recarregar = (): void => {
    setErro(null);
    setRecarga((n) => n + 1);
  };
  // Salvar, recarregar depois do 409 ou tentar de novo: o botão focado some (a edição é remontada com a carga nova,
  // ou o erro sai). O foco vai para este aviso, que fica fora da parte remontada (WCAG 2.4.3). `depois`: o texto
  // quando a carga responder (o de `agora` diz que está carregando); sem ele, `agora` já é verdade.
  const avisarERecarregar = (agora: string, depois: string | null = null): void => {
    avisoDaCarga.current = depois;
    flushSync(() => setAviso(agora));
    avisoRef.current?.focus();
    recarregar();
  };

  return (
    <Modal
      open={open}
      title={`Funções de ${gerencia.rotulo}`}
      onCancel={onFechar}
      afterClose={afterClose}
      footer={<Button onClick={onFechar}>Fechar</Button>}
      width={640}
    >
      {/* Sem função, o superusuário não marca nada: o aviso abaixo diz o conserto. */}
      {!(edita && dados?.itens.length === 0) && (
        <Paragraph type="secondary">
          {!edita
            ? 'Aqui é só para ver: só o superusuário muda estas funções. Cada pessoa lotada nesta gerência recebe as permissões da função do papel dela.'
            : dados?.congelada
              ? 'Por enquanto dá só para ver as funções e o histórico, e voltar para a versão atual se algo mudou por fora dela.'
              : 'Marque as permissões de cada função. Antes de salvar, veja quem ganha e quem perde. A permissão vale no sistema inteiro, não só neste setor. Exceção: "Criar evento sem projeto" vale só no setor onde a função a tem.'}
        </Paragraph>
      )}
      {aviso !== null && (
        <p ref={avisoRef} tabIndex={-1} className="mb-3 font-semibold">
          {aviso}
        </p>
      )}
      {erro && (
        <Alert
          type="error"
          showIcon
          message={`Não foi possível carregar as funções. ${erro}`}
          action={
            <Button
              ref={tentarRef}
              size="small"
              onClick={() => avisarERecarregar('Carregando as funções de novo.', 'Funções carregadas.')}
            >
              Tentar de novo
            </Button>
          }
        />
      )}
      {!erro && !dados && (
        <div role="status" className="flex items-center gap-2">
          <Spin size="small" />
          <Text type="secondary">Carregando as funções</Text>
        </div>
      )}
      {dados && (
        <>
          {!dados.gerencia.ativo && (
            <Alert
              className="mb-3"
              type="warning"
              showIcon
              message="Gerência inativa: ninguém lotado nela recebe estas permissões."
            />
          )}
          {dados.itens.length === 0 && (
            <Alert
              className="mb-3"
              type="warning"
              showIcon
              message={
                edita
                  ? 'Esta gerência não tem funções: ninguém lotado nela recebe permissões. A tela não cria funções: rode no servidor o comando semear_funcoes_setor, que grava as funções padrão (sem --aplicar ele só mostra o que faria).'
                  : 'Esta gerência não tem funções: ninguém lotado nela recebe permissões. Avise o superusuário.'
              }
            />
          )}
          {editando ? (
            // Por carga, não por versão: com a mesma versão, as caixas ficariam com o estado de antes.
            <EdicaoDeFuncoes
              key={carga}
              dados={dados}
              onSalvo={(versao) => avisarERecarregar(`Funções salvas: versão ${versao}.`)}
              onRecarregar={() =>
                avisarERecarregar(
                  'Recarregando as funções.',
                  'Funções recarregadas: veja de novo quem ganha e quem perde.',
                )
              }
            />
          ) : (
            <LeituraDeFuncoes dados={dados} />
          )}
          <Paragraph type="secondary" className="mb-0 mt-3">
            Regras fixas, que não vêm destas funções: o tipo decide em que listas e telas de escopo a pessoa
            aparece (Grade, Disponibilidade, Bloqueios).
            {gerencia.nome === 'SUPERINTENDENCIA' &&
              ' A gerente da Superintendência aprova os eventos SUPER e abre a Integra pelo vínculo.'}
          </Paragraph>
        </>
      )}
    </Modal>
  );
}

export default function SetoresPage(): JSX.Element {
  const { ehSuperusuario } = useAcesso();
  const [gerencias, setGerencias] = useState<GerenciaRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  // O painel fica montado até a animação de saída acabar (`afterClose`), para o foco voltar ao botão da linha.
  const [aberta, setAberta] = useState<GerenciaRecord | null>(null);
  const [visivel, setVisivel] = useState(false);
  const compacto = !Grid.useBreakpoint().sm;

  const carregar = async (): Promise<void> => {
    setLoading(true);
    try {
      // Sem filtro de ativo: as inativas também aparecem, com a situação.
      const data = await listGerencias({ ordering: 'rotulo_ordem', page_size: 100 });
      setGerencias(data.results);
      setErro(null);
    } catch (e) {
      setErro(mensagemDoErro(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void carregar();
  }, []);

  const acao = ehSuperusuario ? 'Editar as funções' : 'Ver as funções';
  const columns: ColunaResponsiva<GerenciaRecord>[] = [
    {
      title: 'Setor',
      dataIndex: 'rotulo',
      key: 'rotulo',
      render: (_, g) => <Text className="min-w-0 max-w-full break-words">{g.rotulo}</Text>,
    },
    { title: 'Situação', dataIndex: 'ativo', key: 'ativo', width: 88, render: (_, g) => <Situacao ativo={g.ativo} /> },
    {
      title: 'Funções',
      key: 'acoes',
      // Piso para o título "Funções" não quebrar no meio da palavra (o botão sozinho pediria 64 px).
      width: Math.max(larguraAcoesLinha(1, compacto), 88),
      render: (_, g) => (
        <Tooltip title={acao} trigger={['hover', 'focus']}>
          <Button
            type="link"
            size="small"
            icon={ehSuperusuario ? <EditOutlined /> : <EyeOutlined />}
            aria-label={`${acao} de ${g.rotulo}`}
            onClick={() => {
              setAberta(g);
              setVisivel(true);
            }}
          />
        </Tooltip>
      ),
    },
  ];

  return (
    <section className="p-6 bg-gray-100" style={{ minHeight: 'calc(100vh - 64px)' }} aria-labelledby="setores-title">
      <nav className="mb-4" aria-label="Navegação">
        <Link to="/dat/admin">&larr; Voltar para Admin DAT</Link>
      </nav>
      <Card>
        <header className="mb-4">
          <Title level={3} className="m-0" id="setores-title">
            Setores
          </Title>
          <Text type="secondary">
            Cada setor é uma gerência. As funções dela dizem o que cada pessoa lotada ali pode fazer.
          </Text>
        </header>
        <ResponsiveTable<GerenciaRecord>
          columns={columns}
          dataSource={gerencias}
          rowKey="id"
          nomeDaLinha={(g) => g.rotulo}
          loading={loading}
          erro={erro}
          onTentarDeNovo={() => void carregar()}
          pagination={false}
        />
      </Card>
      {aberta && (
        <PainelDeFuncoes
          key={aberta.id}
          gerencia={aberta}
          edita={ehSuperusuario}
          open={visivel}
          onFechar={() => setVisivel(false)}
          afterClose={() => setAberta(null)}
        />
      )}
    </section>
  );
}
