/**
 * As abas do histórico do município (18/12/2026): linha do tempo, demandas, compras, formações e eventos.
 * Só leitura. Dinheiro vem como texto do servidor e aqui só se formata.
 * Desde 21/12/2026 cada aba tem filtros (busca por texto, as colunas que filtram e período), no navegador.
 */
import { useMemo, type JSX, type ReactNode } from 'react';
import { Button, Tabs, Tag, Typography } from 'antd';
import { Link } from 'react-router';

import {
  SITUACOES,
  TIPOS_DEMANDA,
  rotuloDe,
  type CompraDoMunicipio,
  type CompraPorAno,
  type Demanda,
  type EventoDoMunicipio,
  type FormacaoDoMunicipio,
  type FormacaoPorAno,
  type HistoricoMunicipio,
  type ItemDaLinhaDoTempo,
  type TipoDoItemDoTempo,
} from '../../api/relacionamento';
import ResponsiveTable, { VISIVEL_A_PARTIR, type ColunaResponsiva } from '../../components/ResponsiveTable';
import { opcoesDeAno } from '../../utils/anos';
import { formatFortaleza } from '../../utils/datetime';
import BarraDeFiltros from './BarraDeFiltros';
import { dataBr, hojeFortaleza, notaDasRealizadas, numero, plural } from './comum';
import { rotuloDaAba, useFiltroDaAba, type DescricaoDaAba, type FiltroDaAba, type Opcao } from './filtrosDoMunicipio';
import { TagDaSituacao, TagDoTipo, type Volta } from './pecas';

const { Text } = Typography;

const ROTULO_DO_ITEM: Record<TipoDoItemDoTempo, { rotulo: string; cor: string }> = {
  demanda: { rotulo: 'Demanda', cor: 'blue' },
  compra: { rotulo: 'Compra', cor: 'purple' },
  formacao: { rotulo: 'Formação', cor: 'geekblue' },
  evento: { rotulo: 'Evento', cor: 'red' },
  visita: { rotulo: 'Visita', cor: 'magenta' },
};

const SITUACAO_DA_FORMACAO: Record<FormacaoDoMunicipio['status'], string> = {
  agendada: 'Agendada',
  realizada: 'Realizada',
  cancelada: 'Cancelada',
  reagendada: 'Reagendada',
};

const ano = (valor: number | null): string => (valor === null ? 'Sem ano' : String(valor));

/** O que a coluna "Situação" mostra: "—" quando a situação não diz nada (a carga deixa tudo em "agendada"). */
function situacaoDaFormacao(f: FormacaoDoMunicipio): string {
  if (f.realizada) return 'Realizada';
  // Só vale "Agendada" para a que tem data e ainda não passou.
  const passouOuSemData = !f.data_formacao || f.data_formacao < hojeFortaleza();
  return f.status === 'agendada' && passouOuSemData ? '—' : SITUACAO_DA_FORMACAO[f.status];
}

const modalidade = (f: FormacaoDoMunicipio): string => (f.modalidade === 'online' ? 'Online' : 'Presencial');

// O que a linha não diz num campo de filtro vira uma opção com nome, para dar para escolher "sem".
const SEM_CATEGORIA = 'Sem categoria';
const SEM_FORMADOR = 'Sem formador';
const SEM_INFORMACAO = 'Sem informação';
const SEM_SITUACAO = 'Sem situação';

/** Do ano mais novo ao mais antigo, com "Sem ano" no fim. */
const maisNovoPrimeiro = (a: number | null, b: number | null): number => (a === null ? 1 : b === null ? -1 : b - a);

/**
 * As opções do filtro de ano: sempre 2036 a 2026 (pedido de 21/12/2026), e não só os anos que as linhas têm; "Sem ano"
 * no fim, só se alguma linha não tem ano. A linha de outro ano (2025) segue na tabela e entra em "Todos".
 */
const opcoesDoAno =
  <T,>(anoDe: (registro: T) => number | null) =>
  (registros: readonly T[]): Opcao[] => [
    ...opcoesDeAno(undefined, 'decrescente').map(({ label }) => ({ value: label, label })),
    ...(registros.some((registro) => anoDe(registro) === null) ? [{ value: ano(null), label: ano(null) }] : []),
  ];

const ABA_LINHA_DO_TEMPO: DescricaoDaAba<ItemDaLinhaDoTempo> = {
  id: 'linha',
  titulo: 'Filtros da linha do tempo',
  unidade: ['item', 'itens'],
  nenhum: 'Nenhum item',
  busca: 'Palavra do título',
  periodo: 'Data',
  texto: (i) => `${ROTULO_DO_ITEM[i.tipo].rotulo} ${i.titulo}`,
  dia: (i) => i.data,
  campos: [
    {
      chave: 'tipo',
      rotulo: 'Tipo',
      todos: 'Todos',
      valores: (i) => [i.tipo],
      opcoes: Object.entries(ROTULO_DO_ITEM).map(([value, { rotulo }]) => ({ value, label: rotulo })),
    },
  ],
};

const ABA_DEMANDAS: DescricaoDaAba<Demanda> = {
  id: 'demandas',
  titulo: 'Filtros das demandas',
  unidade: ['demanda', 'demandas'],
  nenhum: 'Nenhuma demanda',
  busca: 'Número, categoria ou assunto',
  periodo: 'Data do contato',
  texto: (d) =>
    [`Demanda nº ${d.id}`, d.categoria_nome, d.descricao, rotuloDe(TIPOS_DEMANDA, d.tipo), rotuloDe(SITUACOES, d.situacao)].join(' '),
  dia: (d) => d.data_contato,
  campos: [
    { chave: 'tipo', rotulo: 'Tipo', todos: 'Todos', valores: (d) => [d.tipo], opcoes: TIPOS_DEMANDA },
    { chave: 'situacao', rotulo: 'Situação', todos: 'Todas', valores: (d) => [d.situacao], opcoes: SITUACOES },
    { chave: 'categoria', rotulo: 'Categoria', todos: 'Todas', valores: (d) => [d.categoria_nome ?? SEM_CATEGORIA] },
  ],
};

const ABA_COMPRAS: DescricaoDaAba<CompraDoMunicipio> = {
  id: 'compras',
  titulo: 'Filtros das compras',
  unidade: ['compra', 'compras'],
  nenhum: 'Nenhuma compra',
  busca: 'Produto, coleção, projeto ou tipo',
  periodo: 'Data da compra',
  // Também o que a tabela esconde no celular (tipo da compra, kit de), para a busca achar igual em toda largura.
  texto: (c) => [c.produto, c.colecao, c.projeto, c.tipo_compra, c.tipo].filter(Boolean).join(' '),
  dia: (c) => c.data_compra,
  campos: [
    { chave: 'projeto', rotulo: 'Projeto', todos: 'Todos', valores: (c) => [c.projeto] },
    { chave: 'ano', rotulo: 'Ano de uso', todos: 'Todos', valores: (c) => [ano(c.ano_uso)], opcoes: opcoesDoAno((c) => c.ano_uso) },
    { chave: 'tipo_compra', rotulo: 'Tipo da compra', todos: 'Todos', valores: (c) => [c.tipo_compra ?? SEM_INFORMACAO] },
    { chave: 'tipo', rotulo: 'Kit de', todos: 'Todos', valores: (c) => [c.tipo ?? SEM_INFORMACAO] },
  ],
};

const ABA_FORMACOES: DescricaoDaAba<FormacaoDoMunicipio> = {
  id: 'formacoes',
  titulo: 'Filtros das formações',
  unidade: ['formação', 'formações'],
  nenhum: 'Nenhuma formação',
  busca: 'Projeto, número ou formador',
  periodo: 'Data da formação',
  texto: (f) =>
    [`Formação ${f.numero_formacao}`, f.projeto, f.formador_nome, situacaoDaFormacao(f), modalidade(f), ano(f.ano)].join(' '),
  dia: (f) => f.data_formacao,
  campos: [
    { chave: 'projeto', rotulo: 'Projeto', todos: 'Todos', valores: (f) => [f.projeto] },
    { chave: 'ano', rotulo: 'Ano do plano', todos: 'Todos', valores: (f) => [ano(f.ano)], opcoes: opcoesDoAno((f) => f.ano) },
    {
      chave: 'situacao',
      rotulo: 'Situação',
      todos: 'Todas',
      // O que a coluna mostra, não o `status` cru: a carga deixa tudo em "agendada" e a coluna põe "—" no que não vale.
      valores: (f) => [situacaoDaFormacao(f) === '—' ? SEM_SITUACAO : situacaoDaFormacao(f)],
    },
    {
      chave: 'modalidade',
      rotulo: 'Modalidade',
      todos: 'Todas',
      valores: (f) => [f.modalidade],
      opcoes: [
        { value: 'presencial', label: 'Presencial' },
        { value: 'online', label: 'Online' },
      ],
    },
    { chave: 'formador', rotulo: 'Formador', todos: 'Todos', valores: (f) => [f.formador_nome || SEM_FORMADOR] },
  ],
};

const ABA_EVENTOS: DescricaoDaAba<EventoDoMunicipio> = {
  id: 'eventos',
  titulo: 'Filtros dos eventos',
  unidade: ['evento', 'eventos'],
  nenhum: 'Nenhum evento',
  busca: 'Título, coordenador ou formador',
  periodo: 'Data do evento',
  texto: (e) => [e.titulo, e.coordenador, ...e.formadores].join(' '),
  // O dia de Fortaleza (RD-06): 01:30 UTC ainda é o dia anterior.
  dia: (e) => formatFortaleza(e.inicio, 'YYYY-MM-DD') || null,
  campos: [
    { chave: 'tipo', rotulo: 'Tipo de evento', todos: 'Todos', valores: (e) => [e.tipo_evento] },
    { chave: 'coordenador', rotulo: 'Coordenador', todos: 'Todos', valores: (e) => [e.coordenador] },
    { chave: 'formador', rotulo: 'Formador', todos: 'Todos', valores: (e) => (e.formadores.length ? e.formadores : [SEM_FORMADOR]) },
  ],
};

/** O resumo por ano de quem filtrou: o do servidor vale para a lista inteira, e com filtro ele não bateria com a tabela. */
function comprasPorAno(compras: readonly CompraDoMunicipio[]): CompraPorAno[] {
  const anos = new Map<number | null, CompraPorAno>();
  for (const c of compras) {
    const atual = anos.get(c.ano_uso) ?? { ano: c.ano_uso, itens: 0, quantidade: 0 };
    anos.set(c.ano_uso, { ...atual, itens: atual.itens + 1, quantidade: atual.quantidade + c.quantidade });
  }
  return [...anos.values()].sort((a, b) => maisNovoPrimeiro(a.ano, b.ano));
}

/** Como o servidor: só conta a formação que tem data. */
function formacoesPorAno(formacoes: readonly FormacaoDoMunicipio[]): FormacaoPorAno[] {
  const anos = new Map<number | null, FormacaoPorAno>();
  for (const f of formacoes) {
    const atual = anos.get(f.ano) ?? { ano: f.ano, previstas: 0, realizadas: 0 };
    const comData = f.data_formacao !== null;
    anos.set(f.ano, {
      ...atual,
      previstas: atual.previstas + (comData ? 1 : 0),
      realizadas: atual.realizadas + (comData && f.realizada ? 1 : 0),
    });
  }
  return [...anos.values()].sort((a, b) => maisNovoPrimeiro(a.ano, b.ano));
}

function Vazio({ children }: { children: ReactNode }): JSX.Element {
  return <p className="py-4 text-center">{children}</p>;
}

/** Com filtro, o vazio é do filtro; sem filtro, é o da aba. */
const textoDoVazio = (filtro: { ativo: boolean; aba: { nenhum: string } }, semRegistro: string): string =>
  filtro.ativo ? `${filtro.aba.nenhum} com esses filtros.` : semRegistro;

export function LinhaDoTempo({
  filtro,
  haRegistros,
  conteudo,
}: {
  filtro: FiltroDaAba<ItemDaLinhaDoTempo>;
  haRegistros: boolean;
  /** O título do item: abre a demanda ou a visita; os outros não têm página própria. */
  conteudo: (item: ItemDaLinhaDoTempo) => ReactNode;
}): JSX.Element {
  if (filtro.registros.length === 0)
    return (
      <Vazio>
        {haRegistros
          ? 'Nada com data para pôr na linha do tempo: veja as outras abas.'
          : 'Ainda não há nada registrado para este município.'}
      </Vazio>
    );
  return (
    <>
      <BarraDeFiltros filtro={filtro} />
      {filtro.filtrados.length === 0 ? (
        <Vazio>{textoDoVazio(filtro, '')}</Vazio>
      ) : (
        <ol aria-label="Linha do tempo" className="m-0 list-none p-0">
          {filtro.filtrados.map((item) => (
            <li
              key={`${item.tipo}-${item.id}`}
              className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-0 border-b border-solid border-gray-200 py-2"
            >
              <span className="w-24 shrink-0 tabular-nums">{dataBr(item.data)}</span>
              <Tag color={ROTULO_DO_ITEM[item.tipo].cor} className="m-0">
                {ROTULO_DO_ITEM[item.tipo].rotulo}
              </Tag>
              <span className="min-w-0 basis-full break-words sm:basis-0 sm:grow">{conteudo(item)}</span>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

export function TabelaDeDemandas({
  filtro,
  onAbrir,
}: {
  filtro: FiltroDaAba<Demanda>;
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
    <>
      {filtro.registros.length > 0 && <BarraDeFiltros filtro={filtro} />}
      <ResponsiveTable<Demanda>
        columns={colunas}
        dataSource={filtro.filtrados}
        rowKey="id"
        nomeDaLinha={(d) => `demanda ${d.id}`}
        pagination={false}
        locale={{ emptyText: <Vazio>{textoDoVazio(filtro, 'Este município ainda não tem demandas.')}</Vazio> }}
      />
    </>
  );
}

/** Um resumo por ano, em lista: cada linha lê sozinha ("2026: 2 itens, 10 unidades"). */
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

export function TabelaDeCompras({
  filtro,
  porAno,
}: {
  filtro: FiltroDaAba<CompraDoMunicipio>;
  porAno: CompraPorAno[];
}): JSX.Element {
  // A compra não tem id: a linha é conhecida pelo lugar na lista inteira, que não muda quando o filtro muda
  // (senão a linha aberta no "+" passaria para outra compra).
  const lugar = useMemo(() => new Map(filtro.registros.map((c, i) => [c, i])), [filtro.registros]);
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
      render: (_, c) => numero(c.quantidade),
    },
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
  ];
  return (
    <>
      {filtro.registros.length > 0 && <BarraDeFiltros filtro={filtro} />}
      <ResumoPorAno
        titulo="Compras por ano"
        linhas={(filtro.ativo ? comprasPorAno(filtro.filtrados) : porAno).map((a) => (
          <>
            <strong>{ano(a.ano)}:</strong> {plural(a.itens, 'item', 'itens')}, {plural(a.quantidade, 'unidade', 'unidades')}
          </>
        ))}
      />
      <ResponsiveTable<CompraDoMunicipio>
        columns={colunas}
        dataSource={filtro.filtrados}
        rowKey={(c) => String(lugar.get(c))}
        nomeDaLinha={(c) => `compra de ${c.produto}`}
        pagination={false}
        locale={{ emptyText: <Vazio>{textoDoVazio(filtro, 'Este município ainda não tem compras registradas.')}</Vazio> }}
      />
    </>
  );
}

export function TabelaDeFormacoes({
  filtro,
  porAno,
}: {
  filtro: FiltroDaAba<FormacaoDoMunicipio>;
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
      render: (_, f) => situacaoDaFormacao(f),
    },
    { title: 'Ano do plano', key: 'ano', width: 120, responsive: VISIVEL_A_PARTIR.md, render: (_, f) => ano(f.ano) },
    {
      title: 'Modalidade',
      key: 'modalidade',
      width: 120,
      responsive: VISIVEL_A_PARTIR.md,
      render: (_, f) => modalidade(f),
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
      {filtro.registros.length > 0 && <BarraDeFiltros filtro={filtro} />}
      <ResumoPorAno
        titulo="Formações por ano"
        linhas={(filtro.ativo ? formacoesPorAno(filtro.filtrados) : porAno).map((a) => (
          <>
            <strong>{ano(a.ano)}:</strong> {plural(a.previstas, 'formação', 'formações')} com data marcada
            {notaDasRealizadas(a.realizadas)}
          </>
        ))}
      />
      <ResponsiveTable<FormacaoDoMunicipio>
        columns={colunas}
        dataSource={filtro.filtrados}
        rowKey={(f) => `${f.ano}-${f.projeto}-${f.numero_formacao}`}
        nomeDaLinha={(f) => `formação ${f.numero_formacao} de ${f.projeto}`}
        pagination={false}
        locale={{ emptyText: <Vazio>{textoDoVazio(filtro, 'Este município ainda não tem formações.')}</Vazio> }}
      />
    </>
  );
}

export function TabelaDeEventos({ filtro }: { filtro: FiltroDaAba<EventoDoMunicipio> }): JSX.Element {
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
    <>
      {filtro.registros.length > 0 && <BarraDeFiltros filtro={filtro} />}
      <ResponsiveTable<EventoDoMunicipio>
        columns={colunas}
        dataSource={filtro.filtrados}
        rowKey="id"
        nomeDaLinha={(e) => `evento ${e.titulo}`}
        pagination={false}
        locale={{ emptyText: <Vazio>{textoDoVazio(filtro, 'Este município ainda não tem eventos aprovados.')}</Vazio> }}
      />
    </>
  );
}

/**
 * As cinco abas. Os filtros ficam aqui, e não em cada tabela, porque o número no nome da aba acompanha o filtro e
 * porque a aba que já foi aberta guarda o que a pessoa filtrou. Quem monta isto troca a `key` quando o município muda.
 */
export function AbasDoMunicipio({
  historico,
  onAbrir,
}: {
  historico: HistoricoMunicipio;
  onAbrir: (demanda: Demanda) => void;
}): JSX.Element {
  const linha = useFiltroDaAba(historico.linha_do_tempo, ABA_LINHA_DO_TEMPO);
  const demandas = useFiltroDaAba(historico.demandas, ABA_DEMANDAS);
  const compras = useFiltroDaAba(historico.compras, ABA_COMPRAS);
  const formacoes = useFiltroDaAba(historico.formacoes, ABA_FORMACOES);
  const eventos = useFiltroDaAba(historico.eventos, ABA_EVENTOS);
  const haRegistros = demandas.registros.length + compras.registros.length + formacoes.registros.length + eventos.registros.length > 0;
  const tituloDoItem = (item: ItemDaLinhaDoTempo): ReactNode => {
    if (item.tipo === 'visita') {
      const voltar: Volta = { para: `/relacionamento/municipios/${historico.municipio.id}`, texto: 'Voltar ao município' };
      return (
        <Link to={`/relacionamento/expedicoes/${item.id}`} state={{ voltar }} className="underline">
          {item.titulo}
        </Link>
      );
    }
    const demanda = item.tipo === 'demanda' && historico.demandas.find((d) => d.id === item.id);
    if (!demanda) return item.titulo;
    return (
      <Button type="link" className="!h-auto !whitespace-normal !p-0 text-left underline" onClick={() => onAbrir(demanda)}>
        {item.titulo}
      </Button>
    );
  };
  return (
    <Tabs
      // No celular e no tablet (abaixo de 992 px) as cinco abas não cabem numa linha, ainda mais com o "3 de 10" do
      // filtro no nome: quebram em duas, sem o menu "mais" do AntD, que fica dentro do tablist e o axe reprova
      // (aria-required-children).
      className="max-lg:[&_.ant-tabs-ink-bar]:hidden max-lg:[&_.ant-tabs-nav-list]:flex-wrap max-lg:[&_.ant-tabs-nav-list]:gap-x-5 max-lg:[&_.ant-tabs-tab+.ant-tabs-tab]:!ml-0 max-lg:[&_.ant-tabs-tab]:!py-2 max-lg:[&_.ant-tabs-tab-active]:font-semibold max-lg:[&_.ant-tabs-tab-active]:underline"
      items={[
        { key: 'linha', label: 'Linha do tempo', children: <LinhaDoTempo filtro={linha} haRegistros={haRegistros} conteudo={tituloDoItem} /> },
        {
          key: 'demandas',
          label: rotuloDaAba('Demandas', demandas),
          children: <TabelaDeDemandas filtro={demandas} onAbrir={onAbrir} />,
        },
        {
          key: 'compras',
          label: rotuloDaAba('Compras', compras),
          children: <TabelaDeCompras filtro={compras} porAno={historico.compras_por_ano} />,
        },
        {
          key: 'formacoes',
          label: rotuloDaAba('Formações', formacoes),
          children: <TabelaDeFormacoes filtro={formacoes} porAno={historico.formacoes_por_ano} />,
        },
        { key: 'eventos', label: rotuloDaAba('Eventos', eventos), children: <TabelaDeEventos filtro={eventos} /> },
      ]}
    />
  );
}
