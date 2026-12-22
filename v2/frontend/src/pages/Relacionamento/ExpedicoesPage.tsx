/**
 * Expedição Aprender (21/12/2026): as visitas de municípios à Aprender, trazidas por um parceiro. Indicadores,
 * filtro por situação e a lista; cada visita tem a página dela. Lê quem lê as demandas; escreve quem as escreve.
 */
import { useRef, useState, type JSX } from 'react';
import { Card, Grid, Input, Select, Typography, type InputRef } from 'antd';
import { Link } from 'react-router';

import {
  SITUACOES_DA_VISITA,
  TOTAL_DE_ETAPAS,
  listVisitas,
  type SituacaoDaVisita,
  type Visita,
} from '../../api/relacionamento';
import ResponsiveTable, { VISIVEL_A_PARTIR, type ColunaResponsiva } from '../../components/ResponsiveTable';
import { useAcesso } from '../../contexts/AcessoContext';
import { dataBr, filtrarOpcao, useCarga } from './comum';
import { BotaoLink, Cabecalho, TagDaVisita } from './pecas';

const { Text } = Typography;

const SEM_VISITAS: Visita[] = [];
const BASE = '/relacionamento/expedicoes';

const INDICADORES: ReadonlyArray<{ rotulo: string; nota: string; conta: (v: Visita) => number }> = [
  { rotulo: 'Em preparação', nota: 'visitas por acontecer', conta: (v) => Number(v.situacao === 'EM_PREPARACAO') },
  { rotulo: 'Falta o relatório', nota: 'visitas que já aconteceram', conta: (v) => Number(v.situacao === 'REALIZADA') },
  {
    rotulo: 'Sem resultado',
    nota: 'municípios que já visitaram',
    conta: (v) => (jaAconteceu(v) ? v.municipios.filter((m) => !m.resultado).length : 0),
  },
  { rotulo: 'Fechados', nota: 'municípios com contrato', conta: (v) => v.municipios.filter((m) => m.resultado === 'FECHADO').length },
];

const jaAconteceu = (v: Visita): boolean => v.situacao === 'REALIZADA' || v.situacao === 'CONCLUIDA';

const andamento = (v: Visita): string =>
  v.etapa_atual === null ? 'Todas as etapas concluídas' : `Etapa ${v.etapa_atual} de ${TOTAL_DE_ETAPAS}`;

export default function ExpedicoesPage(): JSX.Element {
  const { caps } = useAcesso();
  const podeEscrever = caps.canManageDemandasMunicipio;
  const compacto = !Grid.useBreakpoint().sm;
  const [busca, setBusca] = useState('');
  const [situacao, setSituacao] = useState<SituacaoDaVisita | null>(null);
  const campoDaBusca = useRef<InputRef>(null);
  const visitas = useCarga(listVisitas, SEM_VISITAS);

  const filtradas = visitas.dados.filter(
    (v) =>
      (!situacao || v.situacao === situacao) &&
      filtrarOpcao(busca.trim(), { label: [v.parceiro, ...v.municipios.map((m) => m.rotulo)].join(' ') }),
  );
  const comFiltro = busca.trim() !== '' || situacao !== null;

  const colunas: ColunaResponsiva<Visita>[] = [
    {
      title: 'Visita',
      key: 'visita',
      render: (_, v) => (
        <>
          <Link to={`${BASE}/${v.id}`} className="break-words font-semibold underline">
            {v.parceiro}
          </Link>
          <Text type="secondary" className="line-clamp-3 break-words">
            {v.municipios.map((m) => m.rotulo).join(', ')}
          </Text>
          {compacto && (
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
              <TagDaVisita situacao={v.situacao} />
              <span className="tabular-nums">{v.data ? dataBr(v.data) : 'Data a combinar'}</span>
            </div>
          )}
        </>
      ),
    },
    // No celular, a data e a situação já estão na célula da visita: as colunas repetiriam na linha expandida.
    ...(compacto
      ? []
      : ([
          {
            title: 'Data',
            key: 'data',
            width: 120,
            render: (_, v) => <span className="tabular-nums">{v.data ? dataBr(v.data) : 'A combinar'}</span>,
          },
          { title: 'Situação', key: 'situacao', width: 170, render: (_, v) => <TagDaVisita situacao={v.situacao} /> },
        ] satisfies ColunaResponsiva<Visita>[])),
    { title: 'Andamento', key: 'andamento', width: 170, responsive: VISIVEL_A_PARTIR.lg, render: (_, v) => andamento(v) },
    {
      title: 'Visitantes',
      key: 'visitantes',
      width: 110,
      responsive: VISIVEL_A_PARTIR.xl,
      className: 'tabular-nums',
      render: (_, v) => String(v.total_visitantes),
    },
  ];

  return (
    <section className="p-3 sm:p-6 bg-gray-100" style={{ minHeight: 'calc(100vh - 64px)' }} aria-labelledby="expedicoes-titulo">
      <Card styles={{ body: { padding: compacto ? 12 : 24 } }}>
        <Cabecalho
          id="expedicoes-titulo"
          titulo="Expedição Aprender"
          subtitulo="As visitas de municípios à Aprender: quem vem, em que etapa está e no que deu."
        >
          <BotaoLink para={`${BASE}/boletim`} size="large">
            Boletim de eficiência
          </BotaoLink>
          {podeEscrever && (
            <BotaoLink para={`${BASE}/nova`} type="primary" size="large">
              Nova visita
            </BotaoLink>
          )}
        </Cabecalho>

        {!visitas.erro && (
          <ul aria-label="Indicadores" className="m-0 mb-4 grid list-none grid-cols-2 gap-3 p-0 lg:grid-cols-4">
            {INDICADORES.map((i) => (
              <li key={i.rotulo}>
                <Card size="small" className="h-full" loading={visitas.carregando && visitas.dados.length === 0}>
                  <div>{i.rotulo}</div>
                  <div className="text-2xl font-semibold tabular-nums">
                    {visitas.dados.reduce((soma, v) => soma + i.conta(v), 0)}
                  </div>
                  <Text type="secondary">{i.nota}</Text>
                </Card>
              </li>
            ))}
          </ul>
        )}

        <div role="search" aria-label="Filtros" className="mb-4 grid grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] gap-3">
          <div>
            <label htmlFor="visitas-busca" className="mb-1 block">
              Buscar
            </label>
            <Input
              id="visitas-busca"
              ref={campoDaBusca}
              type="search"
              value={busca}
              onChange={(evento) => setBusca(evento.target.value)}
              placeholder="Parceiro ou município"
            />
          </div>
          <div>
            <label htmlFor="visitas-situacao" className="mb-1 block">
              Situação
            </label>
            <Select<SituacaoDaVisita | null>
              id="visitas-situacao"
              allowClear
              placeholder="Todas"
              className="w-full"
              value={situacao}
              onChange={(valor) => setSituacao(valor ?? null)}
              options={[...SITUACOES_DA_VISITA]}
            />
          </div>
        </div>
        <p role="status" className="sr-only">
          {visitas.carregando || visitas.erro ? '' : `${filtradas.length} de ${visitas.dados.length} visitas na lista.`}
        </p>

        <ResponsiveTable<Visita>
          columns={colunas}
          dataSource={filtradas}
          rowKey="id"
          nomeDaLinha={(v) => v.parceiro}
          loading={visitas.carregando && visitas.dados.length === 0}
          erro={visitas.erro}
          onTentarDeNovo={() => void visitas.recarregar()}
          pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }}
          locale={{
            emptyText: visitas.carregando
              ? ' '
              : comFiltro
                ? 'Nenhuma visita com esses filtros.'
                : `Ainda não há visitas registradas.${podeEscrever ? ' Use “Nova visita” para registrar a primeira.' : ''}`,
          }}
        />
      </Card>
    </section>
  );
}
