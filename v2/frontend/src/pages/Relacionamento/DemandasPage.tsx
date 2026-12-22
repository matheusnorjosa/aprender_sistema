/**
 * Demandas dos municípios (módulo Relacionamento, 1ª entrega; decisões de 16/12/2026): indicadores,
 * filtros, lista paginada no servidor (mais recentes primeiro) e o detalhe num Drawer.
 *
 * Lê quem tem `access_demandas_municipio` (a Diretoria, só leitura); registrar, concluir, encaminhar e
 * corrigir são de `manage_demandas_municipio`.
 */
import { useCallback, useEffect, useRef, useState, type JSX, type ReactNode } from 'react';
import {
  Button,
  Card,
  Checkbox,
  Grid,
  Input,
  Select,
  Tag,
  Typography,
  message,
  theme,
  type InputRef,
  type RefSelectProps,
} from 'antd';
import { CheckOutlined, EyeOutlined } from '@ant-design/icons';
import { useLocation, useNavigate } from 'react-router';

import {
  AREAS,
  SITUACOES,
  TIPOS_DEMANDA,
  atualizarDemanda,
  getResumoDemandas,
  listCategorias,
  listDemandas,
  rotuloDe,
  type CategoriaDemanda,
  type Demanda,
  type DemandaFiltros,
  type ResumoDemandas,
  type SituacaoDemanda,
  type TipoDemanda,
} from '../../api/relacionamento';
import type { ErroHttp } from '../../api/config';
import { getProjetosGeraisOptions, type ProjetoGeralOption } from '../../api/datModule';
import { AcoesLinha, larguraAcoesLinha, type AcaoDaLinha } from '../../components/AcoesLinha';
import { FalhaAoCarregar } from '../../components/FalhaAoCarregar';
import ResponsiveTable, { VISIVEL_A_PARTIR, type ColunaResponsiva } from '../../components/ResponsiveTable';
import { PAGE_SIZES } from '../../constants';
import { useAcesso } from '../../contexts/AcessoContext';
import type { ID, PaginatedResponse } from '../../types';
import { mensagemDoErro } from '../AdminDAT/usuario_form_helpers';
import { dataBr, estaVencida, filtrarOpcao, ultimos12Meses, useCarga } from './comum';
import DetalheDemanda from './DetalheDemanda';
import { BotaoLink, Cabecalho, Confirmacao, TagDaSituacao, TagDoTipo } from './pecas';

const { Text } = Typography;

const TAMANHO = PAGE_SIZES.SMALL;
const ESPERA_DA_BUSCA_MS = 350;

const SEM_DEMANDAS: PaginatedResponse<Demanda> = { count: 0, next: null, previous: null, results: [] };
const SEM_CATEGORIAS: CategoriaDemanda[] = [];
const SEM_COLECOES: ProjetoGeralOption[] = [];

const NOVA = '/relacionamento/demandas/nova';

const INDICADORES: ReadonlyArray<{ campo: keyof ResumoDemandas; rotulo: string; nota: string }> = [
  { campo: 'em_aberto', rotulo: 'Em aberto', nota: 'todas as áreas' },
  { campo: 'prazo_vencido', rotulo: 'Prazo vencido', nota: 'precisam de retorno' },
  { campo: 'insatisfacoes_em_aberto', rotulo: 'Insatisfações em aberto', nota: 'ainda sem solução' },
  { campo: 'concluidas_30_dias', rotulo: 'Concluídas em 30 dias', nota: 'registradas no período' },
];

function Vazio({ titulo, texto, children }: { titulo: string; texto?: string | undefined; children?: ReactNode }): JSX.Element {
  return (
    <div className="py-6 text-center">
      <p className="m-0 text-base font-semibold">{titulo}</p>
      {texto && <p className="mt-1">{texto}</p>}
      {children}
    </div>
  );
}

export default function DemandasPage(): JSX.Element {
  const { caps } = useAcesso();
  const podeEscrever = caps.canManageDemandasMunicipio;
  const telas = Grid.useBreakpoint();
  // Celular (< 576 px): a situação vai para a célula do município, e as ações para o menu.
  const compacto = !telas.sm;
  // Abaixo de 768 px o prazo (e o "Vencido") também vai para a célula: não precisa abrir o "+".
  const prazoNaCelula = !telas.md;
  const { token } = theme.useToken();
  const [busca, setBusca] = useState('');
  const [filtros, setFiltros] = useState<DemandaFiltros>({});
  const [pagina, setPagina] = useState(1);
  const [selecionada, setSelecionada] = useState<Demanda | null>(null);
  const [detalheAberto, setDetalheAberto] = useState(false);
  // O aviso de outra tela (Nova demanda registrada) vem na navegação e sai do histórico: recarregar não o repete.
  const { pathname, state: estado } = useLocation() as { pathname: string; state: { aviso?: string } | null };
  const navigate = useNavigate();
  const [aviso, setAviso] = useState<string | null>(() => estado?.aviso ?? null);
  const veioAviso = useRef(aviso !== null);
  useEffect(() => {
    if (!veioAviso.current) return;
    veioAviso.current = false;
    void navigate(pathname, { replace: true, state: null });
  }, [navigate, pathname]);
  const campoDaBusca = useRef<InputRef>(null);
  const campoCategoria = useRef<RefSelectProps>(null);
  const campoColecao = useRef<RefSelectProps>(null);

  const buscar = useCallback(async () => {
    const pedir = (page: number) => listDemandas({ ...filtros, page, page_size: TAMANHO });
    try {
      return await pedir(pagina);
    } catch (error) {
      // Concluir com filtro pode esvaziar a última página (404 do paginador): volta à primeira.
      if ((error as ErroHttp).status !== 404 || pagina === 1) throw error;
      setPagina(1);
      return pedir(1);
    }
  }, [filtros, pagina]);
  const lista = useCarga(buscar, SEM_DEMANDAS);
  const resumo = useCarga<ResumoDemandas | null>(getResumoDemandas, null);
  const categorias = useCarga(listCategorias, SEM_CATEGORIAS);
  const colecoes = useCarga(getProjetosGeraisOptions, SEM_COLECOES);

  const filtrar = (parte: DemandaFiltros): void => {
    setFiltros((atuais) => ({ ...atuais, ...parte }));
    setPagina(1);
  };

  useEffect(() => {
    const q = busca.trim() || undefined;
    if (q === filtros.q) return undefined;
    const espera = setTimeout(() => filtrar({ q }), ESPERA_DA_BUSCA_MS);
    return () => clearTimeout(espera);
  }, [busca, filtros.q]);

  const limparFiltros = (): void => {
    setBusca('');
    setFiltros({});
    setPagina(1);
    campoDaBusca.current?.focus();
  };

  const atualizar = (): void => {
    void lista.recarregar();
    void resumo.recarregar();
  };

  const abrir = (demanda: Demanda): void => {
    // Cópia: cada abertura é um objeto novo, e o detalhe busca de novo.
    setSelecionada({ ...demanda });
    setDetalheAberto(true);
  };

  const concluir = async (demanda: Demanda): Promise<void> => {
    try {
      await atualizarDemanda(demanda.id, { situacao: 'CONCLUIDA' });
      message.success(`Demanda nº ${demanda.id} concluída.`);
      // O botão de concluir some da linha: o foco fica no município dela.
      document.getElementById(`demanda-${demanda.id}`)?.focus();
      atualizar();
    } catch (error) {
      message.error(`Não foi possível concluir a demanda: ${mensagemDoErro(error)}`);
    }
  };

  const acoesDe = (demanda: Demanda): AcaoDaLinha[] => [
    { chave: 'ver', rotulo: 'Ver detalhes', icone: <EyeOutlined />, onClick: () => abrir(demanda) },
    ...(podeEscrever && demanda.situacao !== 'CONCLUIDA'
      ? [{ chave: 'concluir', rotulo: 'Marcar como concluída', icone: <CheckOutlined />, onClick: () => void concluir(demanda) }]
      : []),
  ];

  const colunas: ColunaResponsiva<Demanda>[] = [
    {
      title: 'Município',
      key: 'municipio',
      render: (_, demanda) => (
        <>
          <Button
            type="link"
            id={`demanda-${demanda.id}`}
            className="!h-auto !whitespace-normal !p-0 text-left font-semibold"
            style={{ color: token.colorPrimary }}
            onClick={() => abrir(demanda)}
          >
            {demanda.municipio_rotulo}
          </Button>
          <Text type="secondary" className="line-clamp-3 break-words">
            nº {demanda.id} · {demanda.descricao}
          </Text>
          {(compacto || prazoNaCelula) && (
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
              {compacto && <TagDaSituacao situacao={demanda.situacao} />}
              {prazoNaCelula && (
                <>
                  <span className="tabular-nums">Prazo {dataBr(demanda.prazo)}</span>
                  {estaVencida(demanda) && <Tag color="red">Vencido</Tag>}
                </>
              )}
            </div>
          )}
        </>
      ),
    },
    {
      title: 'Categoria',
      key: 'categoria',
      responsive: VISIVEL_A_PARTIR.lg,
      render: (_, demanda) => demanda.categoria_nome ?? '—',
    },
    {
      title: 'Tipo',
      key: 'tipo',
      width: 120,
      responsive: VISIVEL_A_PARTIR.sm,
      render: (_, demanda) => <TagDoTipo tipo={demanda.tipo} />,
    },
    // No celular a situação já está na célula do município: a coluna repetiria na linha expandida.
    ...(compacto
      ? []
      : [
          {
            title: 'Situação',
            key: 'situacao',
            width: 140,
            render: (_: unknown, demanda: Demanda) => <TagDaSituacao situacao={demanda.situacao} />,
          },
        ]),
    // Abaixo de 768 px o prazo já está na célula do município: a coluna repetiria na linha expandida.
    ...(prazoNaCelula
      ? []
      : [
          {
            title: 'Prazo',
            key: 'prazo',
            width: 120,
            render: (_: unknown, demanda: Demanda) => (
              <span className="tabular-nums">
                {dataBr(demanda.prazo)} {estaVencida(demanda) && <Tag color="red">Vencido</Tag>}
              </span>
            ),
          },
        ]),
    {
      title: 'Data do contato',
      key: 'data',
      width: 130,
      responsive: VISIVEL_A_PARTIR.xl,
      className: 'tabular-nums',
      render: (_, demanda) => dataBr(demanda.data_contato),
    },
    {
      title: 'Áreas envolvidas',
      key: 'areas',
      responsive: VISIVEL_A_PARTIR.xxl,
      render: (_, demanda) => (demanda.areas.length ? demanda.areas.map((a) => rotuloDe(AREAS, a)).join(', ') : '—'),
    },
    {
      title: <span className="sr-only">Ações</span>,
      key: 'acoes',
      width: larguraAcoesLinha(2, compacto),
      render: (_, demanda) => (
        <AcoesLinha acoes={acoesDe(demanda)} alvo={`${demanda.municipio_rotulo} (nº ${demanda.id})`} compacto={compacto} />
      ),
    },
  ];

  const comFiltro = busca.trim() !== '' || Object.values(filtros).some((v) => v !== undefined);
  const { count } = lista.dados;

  return (
    <section className="p-3 sm:p-6 bg-gray-100" style={{ minHeight: 'calc(100vh - 64px)' }} aria-labelledby="demandas-titulo">
      <Card styles={{ body: { padding: compacto ? 12 : 24 } }}>
        <Cabecalho
          id="demandas-titulo"
          titulo="Demandas dos municípios"
          subtitulo="Tudo o que chega por WhatsApp, e-mail, telefone ou visita, num só lugar, com categoria, áreas envolvidas e prazo."
        >
          <BotaoLink para="/relacionamento/relatorio" size="large">
            Relatório mensal
          </BotaoLink>
          {podeEscrever && (
            <>
              <BotaoLink para="/relacionamento/categorias" size="large">
                Categorias
              </BotaoLink>
              <BotaoLink para={NOVA} type="primary" size="large">
                Nova demanda
              </BotaoLink>
            </>
          )}
        </Cabecalho>

        {aviso && (
          <Confirmacao
            texto={aviso}
            onFechar={() => {
              setAviso(null);
              document.getElementById('demandas-titulo')?.focus();
            }}
          />
        )}

        {resumo.erro ? (
          <FalhaAoCarregar
            oque="os indicadores"
            erro={resumo.erro}
            onTentarDeNovo={resumo.recarregar}
            campo={campoDaBusca}
            className="mb-4"
          />
        ) : (
          <ul aria-label="Indicadores" className="m-0 mb-4 grid list-none grid-cols-2 gap-3 p-0 lg:grid-cols-4">
            {INDICADORES.map((i) => (
              <li key={i.campo}>
                <Card size="small" className="h-full" loading={!resumo.dados}>
                  <div>{i.rotulo}</div>
                  <div className="text-2xl font-semibold tabular-nums">{resumo.dados?.[i.campo]}</div>
                  <Text type="secondary">{i.nota}</Text>
                </Card>
              </li>
            ))}
          </ul>
        )}

        <div
          role="search"
          aria-label="Filtros"
          className="mb-4 grid grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-3"
        >
          <div className="sm:col-span-2">
            <label htmlFor="filtro-busca" className="mb-1 block">
              Buscar
            </label>
            <Input
              id="filtro-busca"
              ref={campoDaBusca}
              type="search"
              value={busca}
              onChange={(evento) => setBusca(evento.target.value)}
              placeholder="Município, assunto ou número da demanda"
            />
          </div>
          <div>
            <label htmlFor="filtro-categoria" className="mb-1 block">
              Categoria
            </label>
            <Select<ID>
              id="filtro-categoria"
              ref={campoCategoria}
              allowClear
              placeholder="Todas"
              className="w-full"
              value={filtros.categoria ?? null}
              onChange={(categoria) => filtrar({ categoria })}
              loading={categorias.carregando}
              disabled={categorias.erro !== null}
              options={categorias.dados.map((c) => ({ value: c.id, label: c.nome }))}
            />
          </div>
          <div>
            <label htmlFor="filtro-tipo" className="mb-1 block">
              Tipo
            </label>
            <Select<TipoDemanda>
              id="filtro-tipo"
              allowClear
              placeholder="Todos"
              className="w-full"
              value={filtros.tipo ?? null}
              onChange={(tipo) => filtrar({ tipo })}
              options={[...TIPOS_DEMANDA]}
            />
          </div>
          <div>
            <label htmlFor="filtro-situacao" className="mb-1 block">
              Situação
            </label>
            <Select<SituacaoDemanda>
              id="filtro-situacao"
              allowClear
              placeholder="Todas"
              className="w-full"
              value={filtros.situacao ?? null}
              onChange={(situacao) => filtrar({ situacao })}
              options={[...SITUACOES]}
            />
          </div>
          <div>
            <label htmlFor="filtro-colecao" className="mb-1 block">
              Coleção
            </label>
            <Select<ID>
              id="filtro-colecao"
              ref={campoColecao}
              showSearch
              allowClear
              placeholder="Todas"
              filterOption={filtrarOpcao}
              className="w-full"
              value={filtros.colecao ?? null}
              onChange={(colecao) => filtrar({ colecao })}
              loading={colecoes.carregando}
              disabled={colecoes.erro !== null}
              options={colecoes.dados.map((c) => ({ value: c.id, label: c.nome }))}
            />
          </div>
          <div>
            <label htmlFor="filtro-mes" className="mb-1 block">
              Mês
            </label>
            <Select<string>
              id="filtro-mes"
              allowClear
              placeholder="Todos"
              className="w-full"
              value={filtros.mes ?? null}
              onChange={(mes) => filtrar({ mes })}
              options={ultimos12Meses()}
            />
          </div>
          <Checkbox
            className="min-h-8 items-center self-end"
            checked={filtros.vencida === true}
            onChange={(evento) => filtrar({ vencida: evento.target.checked || undefined })}
          >
            Só com prazo vencido
          </Checkbox>
        </div>

        {/* Fora da grade: na coluna de um filtro a mensagem quebrava uma letra por linha. */}
        {categorias.erro && (
          <FalhaAoCarregar
            oque="as categorias"
            erro={categorias.erro}
            onTentarDeNovo={categorias.recarregar}
            campo={campoCategoria}
            className="mb-4"
          />
        )}
        {colecoes.erro && (
          <FalhaAoCarregar
            oque="as coleções"
            erro={colecoes.erro}
            onTentarDeNovo={colecoes.recarregar}
            campo={campoColecao}
            className="mb-4"
          />
        )}

        <p aria-live="polite" className="mb-2 tabular-nums">
          {lista.erro || (lista.carregando && count === 0)
            ? ''
            : `${count} ${count === 1 ? 'demanda' : 'demandas'}, da mais recente para a mais antiga`}
        </p>
        <ResponsiveTable<Demanda>
          columns={colunas}
          dataSource={lista.dados.results}
          rowKey="id"
          nomeDaLinha={(demanda) => `demanda ${demanda.id}, ${demanda.municipio_rotulo}`}
          loading={lista.carregando}
          erro={lista.erro}
          onTentarDeNovo={() => void lista.recarregar()}
          locale={{
            emptyText: lista.carregando ? (
              ' '
            ) : comFiltro ? (
              <Vazio
                titulo="Nenhuma demanda com esses filtros"
                texto="Tente outro mês ou categoria, ou limpe os filtros para ver todas."
              >
                <Button size="large" className="mt-2" onClick={limparFiltros}>
                  Limpar filtros
                </Button>
              </Vazio>
            ) : (
              <Vazio
                titulo="Ainda não há demandas registradas"
                texto={
                  podeEscrever
                    ? 'Registre a primeira demanda de um município. Ela fica na lista, com prazo e áreas envolvidas.'
                    : undefined
                }
              >
                {podeEscrever && (
                  <BotaoLink para={NOVA} type="primary" size="large" className="mt-2">
                    Registrar a primeira demanda
                  </BotaoLink>
                )}
              </Vazio>
            ),
          }}
          pagination={{ current: pagina, pageSize: TAMANHO, total: count, showSizeChanger: false }}
          onChange={(nova) => setPagina(nova.current ?? 1)}
        />
      </Card>

      <DetalheDemanda
        demanda={selecionada}
        aberto={detalheAberto}
        podeEscrever={podeEscrever}
        onFechar={() => setDetalheAberto(false)}
        onMudou={atualizar}
      />
    </section>
  );
}
