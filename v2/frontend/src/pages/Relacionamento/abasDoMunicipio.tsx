/**
 * As abas do histórico do município (18/12/2026): linha do tempo, demandas, compras, formações e eventos.
 * Só leitura. Dinheiro vem como texto do servidor e aqui só se formata.
 */
import { type JSX, type ReactNode } from 'react';
import { Button, Tag, Typography } from 'antd';

import {
  type CompraDoMunicipio,
  type CompraPorAno,
  type Demanda,
  type EventoDoMunicipio,
  type FormacaoDoMunicipio,
  type FormacaoPorAno,
  type ItemDaLinhaDoTempo,
  type TipoDoItemDoTempo,
} from '../../api/relacionamento';
import ResponsiveTable, { VISIVEL_A_PARTIR, type ColunaResponsiva } from '../../components/ResponsiveTable';
import { formatFortaleza } from '../../utils/datetime';
import { dataBr, hojeFortaleza, notaDasRealizadas, reais } from './comum';
import { TagDaSituacao, TagDoTipo } from './pecas';

const { Text } = Typography;

const ROTULO_DO_ITEM: Record<TipoDoItemDoTempo, { rotulo: string; cor: string }> = {
  demanda: { rotulo: 'Demanda', cor: 'blue' },
  compra: { rotulo: 'Compra', cor: 'purple' },
  formacao: { rotulo: 'Formação', cor: 'geekblue' },
  evento: { rotulo: 'Evento', cor: 'red' },
};

const SITUACAO_DA_FORMACAO: Record<FormacaoDoMunicipio['status'], string> = {
  agendada: 'Agendada',
  realizada: 'Realizada',
  cancelada: 'Cancelada',
  reagendada: 'Reagendada',
};

const ano = (valor: number | null): string => (valor === null ? 'Sem ano' : String(valor));
const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;

function Vazio({ children }: { children: ReactNode }): JSX.Element {
  return <p className="py-4 text-center">{children}</p>;
}

export function LinhaDoTempo({ itens, haRegistros }: { itens: ItemDaLinhaDoTempo[]; haRegistros: boolean }): JSX.Element {
  if (itens.length === 0)
    return (
      <Vazio>
        {haRegistros
          ? 'Nada com data para pôr na linha do tempo: veja as outras abas.'
          : 'Ainda não há nada registrado para este município.'}
      </Vazio>
    );
  return (
    <ol aria-label="Linha do tempo" className="m-0 list-none p-0">
      {itens.map((item, i) => (
        <li
          key={i}
          className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-0 border-b border-solid border-gray-200 py-2"
        >
          <span className="w-24 shrink-0 tabular-nums">{dataBr(item.data)}</span>
          <Tag color={ROTULO_DO_ITEM[item.tipo].cor} className="m-0">
            {ROTULO_DO_ITEM[item.tipo].rotulo}
          </Tag>
          <span className="min-w-0 basis-full break-words sm:basis-0 sm:grow">{item.titulo}</span>
        </li>
      ))}
    </ol>
  );
}

export function TabelaDeDemandas({
  demandas,
  onAbrir,
}: {
  demandas: Demanda[];
  onAbrir: (demanda: Demanda) => void;
}): JSX.Element {
  const colunas: ColunaResponsiva<Demanda>[] = [
    {
      title: 'Demanda',
      key: 'demanda',
      render: (_, d) => (
        <>
          <Button
            type="link"
            className="!h-auto !whitespace-normal !p-0 text-left font-semibold"
            onClick={() => onAbrir(d)}
          >
            Demanda nº {d.id}
          </Button>
          <Text type="secondary" className="line-clamp-3 break-words">
            {[d.categoria_nome, d.descricao].filter(Boolean).join(' · ')}
          </Text>
        </>
      ),
    },
    { title: 'Tipo', key: 'tipo', width: 120, responsive: VISIVEL_A_PARTIR.sm, render: (_, d) => <TagDoTipo tipo={d.tipo} /> },
    {
      title: 'Situação',
      key: 'situacao',
      width: 150,
      responsive: VISIVEL_A_PARTIR.sm,
      render: (_, d) => <TagDaSituacao situacao={d.situacao} />,
    },
    {
      title: 'Data do contato',
      key: 'data',
      width: 130,
      responsive: VISIVEL_A_PARTIR.md,
      className: 'tabular-nums',
      render: (_, d) => dataBr(d.data_contato),
    },
  ];
  return (
    <ResponsiveTable<Demanda>
      columns={colunas}
      dataSource={demandas}
      rowKey="id"
      nomeDaLinha={(d) => `demanda ${d.id}`}
      pagination={false}
      locale={{ emptyText: <Vazio>Este município ainda não tem demandas.</Vazio> }}
    />
  );
}

/** Um resumo por ano, em lista: cada linha lê sozinha ("2026: 2 itens, 10 unidades, R$ 3.704,20"). */
function ResumoPorAno({ titulo, linhas }: { titulo: string; linhas: ReactNode[] }): JSX.Element | null {
  if (linhas.length === 0) return null;
  return (
    <ul aria-label={titulo} className="m-0 mb-4 grid list-none gap-1 p-0">
      {linhas.map((linha, i) => (
        <li key={i}>{linha}</li>
      ))}
    </ul>
  );
}

export function TabelaDeCompras({ compras, porAno }: { compras: CompraDoMunicipio[]; porAno: CompraPorAno[] }): JSX.Element {
  const colunas: ColunaResponsiva<CompraDoMunicipio>[] = [
    {
      title: 'Produto',
      key: 'produto',
      render: (_, c) => (
        <>
          <span className="break-words font-semibold">{c.produto}</span>
          <Text type="secondary" className="block break-words">
            {[c.colecao, c.projeto].filter(Boolean).join(' · ')}
          </Text>
        </>
      ),
    },
    {
      title: 'Quantidade',
      key: 'quantidade',
      width: 110,
      responsive: VISIVEL_A_PARTIR.sm,
      className: 'tabular-nums',
      render: (_, c) => c.quantidade,
    },
    { title: 'Valor total', key: 'total', width: 120, className: 'tabular-nums', render: (_, c) => reais(c.valor_total) },
    { title: 'Ano de uso', key: 'ano', width: 100, responsive: VISIVEL_A_PARTIR.md, render: (_, c) => ano(c.ano_uso) },
    {
      title: 'Data da compra',
      key: 'data',
      width: 130,
      responsive: VISIVEL_A_PARTIR.md,
      className: 'tabular-nums',
      render: (_, c) => dataBr(c.data_compra),
    },
    { title: 'Compra', key: 'tipo_compra', width: 160, responsive: VISIVEL_A_PARTIR.xxl, render: (_, c) => c.tipo_compra ?? '—' },
    { title: 'Kit de', key: 'tipo', width: 100, responsive: VISIVEL_A_PARTIR.xl, render: (_, c) => c.tipo ?? '—' },
    {
      title: 'Valor unitário',
      key: 'unitario',
      width: 130,
      responsive: VISIVEL_A_PARTIR.xxl,
      className: 'tabular-nums',
      render: (_, c) => reais(c.valor_unitario),
    },
  ];
  return (
    <>
      <ResumoPorAno
        titulo="Compras por ano"
        linhas={porAno.map((a) => (
          <>
            <strong>{ano(a.ano)}:</strong> {plural(a.itens, 'item', 'itens')}, {plural(a.quantidade, 'unidade', 'unidades')},{' '}
            {reais(a.valor_total)}
          </>
        ))}
      />
      <ResponsiveTable<CompraDoMunicipio>
        columns={colunas}
        dataSource={compras}
        rowKey={(_, i) => String(i)}
        nomeDaLinha={(c) => `compra de ${c.produto}`}
        pagination={false}
        locale={{ emptyText: <Vazio>Este município ainda não tem compras registradas.</Vazio> }}
      />
    </>
  );
}

export function TabelaDeFormacoes({
  formacoes,
  porAno,
}: {
  formacoes: FormacaoDoMunicipio[];
  porAno: FormacaoPorAno[];
}): JSX.Element {
  const colunas: ColunaResponsiva<FormacaoDoMunicipio>[] = [
    {
      title: 'Formação',
      key: 'formacao',
      render: (_, f) => (
        <>
          <span className="font-semibold">Formação {f.numero_formacao}</span>
          <Text type="secondary" className="block break-words">
            {f.projeto}
          </Text>
        </>
      ),
    },
    {
      title: 'Data',
      key: 'data',
      width: 112,
      className: 'tabular-nums',
      render: (_, f) => (f.data_formacao ? dataBr(f.data_formacao) : 'Não agendada'),
    },
    {
      title: 'Situação',
      key: 'situacao',
      width: 130,
      responsive: VISIVEL_A_PARTIR.sm,
      render: (_, f) => {
        if (f.realizada) return 'Realizada';
        // A carga deixa tudo em "agendada": só vale para a que tem data e ainda não passou.
        const passouOuSemData = !f.data_formacao || f.data_formacao < hojeFortaleza();
        return f.status === 'agendada' && passouOuSemData ? '—' : SITUACAO_DA_FORMACAO[f.status];
      },
    },
    { title: 'Ano do plano', key: 'ano', width: 120, responsive: VISIVEL_A_PARTIR.md, render: (_, f) => ano(f.ano) },
    {
      title: 'Modalidade',
      key: 'modalidade',
      width: 120,
      responsive: VISIVEL_A_PARTIR.md,
      render: (_, f) => (f.modalidade === 'online' ? 'Online' : 'Presencial'),
    },
    {
      title: 'Carga horária',
      key: 'ch',
      width: 120,
      responsive: VISIVEL_A_PARTIR.xl,
      className: 'tabular-nums',
      render: (_, f) => `${Number(f.carga_horaria).toLocaleString('pt-BR')} h`,
    },
    { title: 'Formador', key: 'formador', responsive: VISIVEL_A_PARTIR.lg, render: (_, f) => f.formador_nome || '—' },
  ];
  return (
    <>
      <ResumoPorAno
        titulo="Formações por ano"
        linhas={porAno.map((a) => (
          <>
            <strong>{ano(a.ano)}:</strong> {plural(a.previstas, 'formação', 'formações')} com data marcada
            {notaDasRealizadas(a.realizadas)}
          </>
        ))}
      />
      <ResponsiveTable<FormacaoDoMunicipio>
        columns={colunas}
        dataSource={formacoes}
        rowKey={(f) => `${f.ano}-${f.projeto}-${f.numero_formacao}`}
        nomeDaLinha={(f) => `formação ${f.numero_formacao} de ${f.projeto}`}
        pagination={false}
        locale={{ emptyText: <Vazio>Este município ainda não tem formações.</Vazio> }}
      />
    </>
  );
}

export function TabelaDeEventos({ eventos }: { eventos: EventoDoMunicipio[] }): JSX.Element {
  const colunas: ColunaResponsiva<EventoDoMunicipio>[] = [
    {
      title: 'Evento',
      key: 'evento',
      render: (_, e) => (
        <>
          <span className="break-words font-semibold">{e.titulo}</span>
          {e.historico_marcado && (
            <Tag color="gold" className="ml-2" style={{ color: '#874d00', whiteSpace: 'normal' }}>
              Registro antigo, pode estar incompleto
            </Tag>
          )}
        </>
      ),
    },
    {
      title: 'Data',
      key: 'data',
      width: 112,
      className: 'tabular-nums',
      render: (_, e) => formatFortaleza(e.inicio, 'DD/MM/YYYY HH:mm'),
    },
    { title: 'Coordenador', key: 'coordenador', width: 200, responsive: VISIVEL_A_PARTIR.md, render: (_, e) => e.coordenador },
    {
      title: 'Formadores',
      key: 'formadores',
      responsive: VISIVEL_A_PARTIR.lg,
      render: (_, e) => (e.formadores.length ? e.formadores.join(', ') : '—'),
    },
  ];
  return (
    <ResponsiveTable<EventoDoMunicipio>
      columns={colunas}
      dataSource={eventos}
      rowKey="id"
      nomeDaLinha={(e) => `evento ${e.titulo}`}
      pagination={false}
      locale={{ emptyText: <Vazio>Este município ainda não tem eventos aprovados.</Vazio> }}
    />
  );
}
