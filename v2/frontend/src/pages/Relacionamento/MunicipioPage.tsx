/**
 * Histórico do município (18/12/2026, decisão de Matheus): demandas, compras, formações e eventos num lugar só,
 * para quem já lê as demandas (`access_demandas_municipio`). Só leitura; as demandas abrem o detalhe de sempre.
 */
import { useCallback, useRef, useState, type JSX } from 'react';
import dayjs from 'dayjs';
import { Card, Skeleton, Tabs, Tag, Typography } from 'antd';
import { useParams } from 'react-router';

import { getHistoricoMunicipio, type Demanda, type HistoricoMunicipio } from '../../api/relacionamento';
import { FalhaAoCarregar } from '../../components/FalhaAoCarregar';
import { useAcesso } from '../../contexts/AcessoContext';
import { formatFortaleza } from '../../utils/datetime';
import { LinhaDoTempo, TabelaDeCompras, TabelaDeDemandas, TabelaDeEventos, TabelaDeFormacoes } from './abasDoMunicipio';
import { hojeFortaleza, notaDasRealizadas, useCarga } from './comum';
import DetalheDemanda from './DetalheDemanda';
import { BotaoLink, Cabecalho } from './pecas';

const { Text } = Typography;

/** O último evento que já começou (a lista vem do mais novo para o mais antigo, e inclui os que ainda vão acontecer). */
function ultimoEvento(historico: HistoricoMunicipio) {
  const agora = dayjs();
  return historico.eventos.find((e) => !dayjs(e.inicio).isAfter(agora));
}

function Indicadores({ historico }: { historico: HistoricoMunicipio }): JSX.Element {
  const emAberto = historico.demandas.filter((d) => d.situacao !== 'CONCLUIDA').length;
  const anosComCompra = historico.compras_por_ano.filter((a) => a.ano !== null).length;
  const anoAtual = Number(hojeFortaleza().slice(0, 4));
  const formacoes = historico.formacoes_por_ano.find((a) => a.ano === anoAtual);
  const evento = ultimoEvento(historico);
  const cartoes: ReadonlyArray<{ rotulo: string; valor: string; nota: string }> = [
    { rotulo: 'Demandas em aberto', valor: String(emAberto), nota: `de ${historico.demandas.length} no total` },
    { rotulo: 'Anos com compra', valor: String(anosComCompra), nota: historico.compras.length === 1 ? '1 item comprado' : `${historico.compras.length} itens comprados` },
    {
      rotulo: `Formações em ${anoAtual}`,
      valor: String(formacoes?.previstas ?? 0),
      nota: `com data marcada${notaDasRealizadas(formacoes?.realizadas ?? 0)}`,
    },
    {
      rotulo: 'Último evento',
      valor: evento ? formatFortaleza(evento.inicio, 'DD/MM/YYYY') : '—',
      nota: evento ? evento.titulo : 'nenhum evento aprovado até hoje',
    },
  ];
  return (
    <ul aria-label="Resumo do município" className="m-0 mb-4 grid list-none grid-cols-2 gap-3 p-0 lg:grid-cols-4">
      {cartoes.map((c) => (
        <li key={c.rotulo}>
          <Card size="small" className="h-full">
            <div>{c.rotulo}</div>
            <div className="text-2xl font-semibold tabular-nums">{c.valor}</div>
            <Text type="secondary" className="break-words">
              {c.nota}
            </Text>
          </Card>
        </li>
      ))}
    </ul>
  );
}

export default function MunicipioPage(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  const { caps } = useAcesso();
  const [selecionada, setSelecionada] = useState<Demanda | null>(null);
  const [detalheAberto, setDetalheAberto] = useState(false);
  const titulo = useRef({ focus: () => document.getElementById('municipio-titulo')?.focus() });

  const buscar = useCallback(() => getHistoricoMunicipio(Number(id)), [id]);
  const carga = useCarga<HistoricoMunicipio | null>(buscar, null);
  // Trocou de município e a resposta ainda não chegou: o histórico do outro não fica sob o nome novo.
  const historico = carga.dados?.municipio.id === Number(id) ? carga.dados : null;

  const abrir = (demanda: Demanda): void => {
    setSelecionada({ ...demanda }); // objeto novo a cada abertura: o detalhe busca de novo
    setDetalheAberto(true);
  };

  const { municipio } = historico ?? {};
  return (
    <section
      className="p-3 sm:p-6 bg-gray-100"
      style={{ minHeight: 'calc(100vh - 64px)' }}
      aria-labelledby="municipio-titulo"
    >
      <Card>
        <Cabecalho
          id="municipio-titulo"
          titulo={municipio ? `${municipio.nome} · ${municipio.uf}` : 'Município'}
          subtitulo="Demandas, compras, formações e eventos deste município, num lugar só."
        >
          {municipio && !municipio.ativo && <Tag className="m-0 self-center">Município inativo</Tag>}
          <BotaoLink para="/relacionamento/municipios" size="large">
            Outro município
          </BotaoLink>
        </Cabecalho>

        {carga.erro ? (
          <FalhaAoCarregar
            oque="o histórico do município"
            erro={carga.erro}
            onTentarDeNovo={carga.recarregar}
            campo={titulo}
          />
        ) : historico ? (
          <>
            <Indicadores historico={historico} />
            <Tabs
              // No celular as cinco abas não cabem numa linha: quebram em duas, sem o menu "mais" do AntD, que fica
              // dentro do tablist e o axe reprova (aria-required-children).
              className="max-sm:[&_.ant-tabs-ink-bar]:hidden max-sm:[&_.ant-tabs-nav-list]:flex-wrap max-sm:[&_.ant-tabs-nav-list]:gap-x-5 max-sm:[&_.ant-tabs-tab+.ant-tabs-tab]:!ml-0 max-sm:[&_.ant-tabs-tab]:!py-2 max-sm:[&_.ant-tabs-tab-active]:font-semibold max-sm:[&_.ant-tabs-tab-active]:underline"
              items={[
                {
                  key: 'linha',
                  label: 'Linha do tempo',
                  children: (
                    <LinhaDoTempo
                      itens={historico.linha_do_tempo}
                      haRegistros={
                        historico.demandas.length + historico.compras.length + historico.formacoes.length + historico.eventos.length > 0
                      }
                    />
                  ),
                },
                {
                  key: 'demandas',
                  label: `Demandas (${historico.demandas.length})`,
                  children: <TabelaDeDemandas demandas={historico.demandas} onAbrir={abrir} />,
                },
                {
                  key: 'compras',
                  label: `Compras (${historico.compras.length})`,
                  children: <TabelaDeCompras compras={historico.compras} porAno={historico.compras_por_ano} />,
                },
                {
                  key: 'formacoes',
                  label: `Formações (${historico.formacoes.length})`,
                  children: <TabelaDeFormacoes formacoes={historico.formacoes} porAno={historico.formacoes_por_ano} />,
                },
                {
                  key: 'eventos',
                  label: `Eventos (${historico.eventos.length})`,
                  children: <TabelaDeEventos eventos={historico.eventos} />,
                },
              ]}
            />
          </>
        ) : (
          <div role="status">
            <Skeleton active paragraph={{ rows: 8 }} />
            <span className="sr-only">Carregando o histórico do município…</span>
          </div>
        )}
      </Card>

      <DetalheDemanda
        demanda={selecionada}
        aberto={detalheAberto}
        podeEscrever={caps.canManageDemandasMunicipio}
        mostrarMunicipio={false}
        onFechar={() => setDetalheAberto(false)}
        onMudou={() => void carga.recarregar()}
      />
    </section>
  );
}
