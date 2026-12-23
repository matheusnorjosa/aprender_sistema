/**
 * Relatório mensal das demandas (policy `access_demandas_municipio`): o que o Relacionamento leva primeiro à
 * Diretoria. Só contagens, sem texto nem pessoa, agrupadas pela data do contato (não há data de conclusão).
 * "Imprimir / salvar PDF" é a impressão do navegador, com o CSS próprio de `relatorio.css`.
 */
import { useCallback, useMemo, useRef, useState, type JSX, type ReactNode } from 'react';
import { Button, Card, Select, Skeleton, Typography, type RefSelectProps } from 'antd';
import { PrinterOutlined } from '@ant-design/icons';

import {
  AREAS,
  getRelatorioMensal,
  rotuloDe,
  type RelatorioMensal,
  type TipoDemanda,
} from '../../api/relacionamento';
import { FalhaAoCarregar } from '../../components/FalhaAoCarregar';
import { hojeFortaleza, plural, ultimos12Meses, useCarga } from './comum';
import { Cabecalho } from './pecas';
import './relatorio.css';

const { Text, Title } = Typography;

const CARTOES: ReadonlyArray<{ tipo: TipoDemanda | null; rotulo: string }> = [
  { tipo: null, rotulo: 'Total de demandas' },
  { tipo: 'SATISFACAO', rotulo: 'Satisfação' },
  { tipo: 'INSATISFACAO', rotulo: 'Insatisfação' },
  { tipo: 'PEDIDO_EXTRA', rotulo: 'Pedidos extras' },
  { tipo: 'DUVIDA', rotulo: 'Dúvidas' },
];

const pct = (n: number, total: number): number => (total ? Math.round((n * 100) / total) : 0);
const LISTA = new Intl.ListFormat('pt-BR', { type: 'conjunction' });
const quantas = (n: number): string => `${n} ${n === 1 ? 'demanda' : 'demandas'}`;

/** O parágrafo de leitura: o que a Diretoria lê antes dos números. */
function leitura(r: RelatorioMensal, mes: string): string {
  if (!r.total) return `Não há demandas registradas em ${mes}.`;
  const p = (tipo: TipoDemanda): number => pct(r.por_tipo[tipo].total, r.total);
  // Em empate, todas as que lideram: uma só daria a entender que as outras tiveram menos.
  const maior = r.por_categoria[0]?.total;
  const lideres = r.por_categoria.filter((c) => c.total === maior).map((c) => `“${c.nome}”`);
  return [
    `Em ${mes} ${r.total === 1 ? 'foi registrada' : 'foram registradas'} ${quantas(r.total)}:`,
    `${p('SATISFACAO')}% de satisfação, ${p('INSATISFACAO')}% de insatisfação,`,
    `${p('PEDIDO_EXTRA')}% de pedidos extras e ${p('DUVIDA')}% de dúvidas.`,
    lideres.length === 1 && `A categoria mais frequente foi ${lideres[0]} (${maior}).`,
    lideres.length > 1 && `As categorias mais frequentes foram ${LISTA.format(lideres)} (${maior} cada).`,
    r.total_mes_anterior > 0 && `No mês anterior houve ${quantas(r.total_mes_anterior)}.`,
  ]
    .filter(Boolean)
    .join(' ');
}

/** ▲ +n, ▼ -n ou igual; "—" sem mês anterior para comparar. O símbolo não é lido: o `aria-label` diz o que é. */
function Variacao({ atual, anterior, comparar }: { atual: number; anterior: number; comparar: boolean }): JSX.Element {
  if (!comparar) return <span role="img" aria-label="sem mês anterior para comparar">—</span>;
  const dif = atual - anterior;
  if (dif === 0) return <span>= igual</span>;
  return dif > 0 ? (
    <span role="img" aria-label={`aumento de ${dif}`}>{`▲ +${dif}`}</span>
  ) : (
    <span role="img" aria-label={`queda de ${-dif}`}>{`▼ -${-dif}`}</span>
  );
}

/** A barra é só enfeite (`aria-hidden`): o número vem escrito ao lado. */
function Barra({ valor, maximo, children }: { valor: number; maximo: number; children: ReactNode }): JSX.Element {
  return (
    <>
      <div className="mb-1 h-2 w-full rounded bg-gray-200" aria-hidden="true">
        <div className="h-2 rounded bg-primary-dark" style={{ width: `${pct(valor, maximo)}%` }} />
      </div>
      <span className="tabular-nums">{children}</span>
    </>
  );
}

interface ColunaDaTabela {
  rotulo: string;
  /** Só do cabeçalho; a célula leva a dela. */
  className?: string;
}

function Tabela({
  titulo,
  colunas,
  vazio,
  linhas,
}: {
  titulo: string;
  colunas: ColunaDaTabela[];
  vazio: string;
  linhas: ReactNode[];
}): JSX.Element {
  return (
    <section className="mb-6">
      <table className="w-full border-collapse text-left">
        <caption className="mb-1 text-left text-base font-semibold">{titulo}</caption>
        <thead>
          <tr className="border-0 border-b-2 border-solid border-gray-300">
            {colunas.map((c) => (
              <th key={c.rotulo} scope="col" className={`${NUMERO} font-semibold ${c.className ?? ''}`}>
                {c.rotulo}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {linhas.length > 0 ? (
            linhas
          ) : (
            <tr>
              <td colSpan={colunas.length} className="px-2 py-3">
                {vazio}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </section>
  );
}

const LINHA = 'border-0 border-b border-solid border-gray-200 align-top';
// Cabeçalho e número não quebram no meio da palavra; só o nome quebra, para a tabela caber no celular.
const NUMERO = 'px-1 py-2 sm:px-2';
const NOME = `${NUMERO} font-normal [overflow-wrap:anywhere]`;
const CELULA_DA_BARRA = `${NUMERO} w-2/5`;
// No celular a coluna Insatisfações some: o número vai para baixo do total de demandas.
const COLUNAS_COM_INSATISFACOES: ColunaDaTabela[] = [
  { rotulo: 'Demandas' },
  { rotulo: 'Insatisfações', className: 'max-sm:hidden' },
];

function InsatisfacoesNoCelular({ n }: { n: number }): JSX.Element {
  return <div className="tabular-nums sm:hidden">{plural(n, 'insatisfação', 'insatisfações')}</div>;
}

function Relatorio({ r, mes }: { r: RelatorioMensal; mes: string }): JSX.Element {
  const comparar = r.total_mes_anterior > 0;
  const maior = (valores: number[]): number => Math.max(0, ...valores);
  const maiorCategoria = maior(r.por_categoria.map((c) => c.total));
  const maiorColecao = maior(r.por_colecao.map((c) => c.total));
  const semColecao = r.total - r.por_colecao.reduce((soma, c) => soma + c.total, 0);
  const maiorMunicipio = maior(r.por_municipio.map((m) => m.total));
  const maiorArea = maior(r.por_area.map((a) => a.total));

  return (
    <>
      <Title level={2} className="!mb-1 !text-xl">
        {mes}
      </Title>
      <p className="mb-4">{leitura(r, mes.toLowerCase())}</p>

      <ul aria-label="Indicadores do mês" className="m-0 mb-6 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-3 lg:grid-cols-5">
        {CARTOES.map(({ tipo, rotulo }) => {
          const c = tipo ? r.por_tipo[tipo] : r;
          return (
            <li key={rotulo}>
              <Card size="small" className="h-full">
                <div>{rotulo}</div>
                <div className="text-2xl font-semibold tabular-nums">
                  {c.total}
                  {tipo && <small className="ml-1 text-sm font-normal">({pct(c.total, r.total)}%)</small>}
                </div>
                <Text type="secondary">
                  {comparar ? (
                    <>
                      <Variacao atual={c.total} anterior={c.total_mes_anterior} comparar /> em relação ao mês anterior
                    </>
                  ) : (
                    '— sem mês anterior para comparar'
                  )}
                </Text>
              </Card>
            </li>
          );
        })}
      </ul>

      <Tabela
        titulo="Por categoria"
        colunas={[
          { rotulo: 'Categoria' },
          { rotulo: 'Demandas' },
          { rotulo: 'Mês anterior' },
          { rotulo: 'Variação', className: 'max-sm:hidden' },
        ]}
        vazio="Sem demandas."
        linhas={r.por_categoria.map((c) => (
          <tr key={String(c.categoria_id)} className={LINHA}>
            <th scope="row" className={NOME}>
              {c.nome}
            </th>
            <td className={CELULA_DA_BARRA}>
              <Barra valor={c.total} maximo={maiorCategoria}>
                {c.total} ({pct(c.total, r.total)}%)
              </Barra>
            </td>
            <td className={`${NUMERO} tabular-nums`}>
              {comparar ? c.total_mes_anterior : '—'}
              {/* No celular a coluna Variação some: o sinal vai para baixo do número. */}
              {comparar && (
                <div className="sm:hidden">
                  <Variacao atual={c.total} anterior={c.total_mes_anterior} comparar />
                </div>
              )}
            </td>
            <td className={`${NUMERO} tabular-nums max-sm:hidden`}>
              <Variacao atual={c.total} anterior={c.total_mes_anterior} comparar={comparar} />
            </td>
          </tr>
        ))}
      />

      <Tabela
        titulo="Por coleção"
        colunas={[{ rotulo: 'Coleção' }, ...COLUNAS_COM_INSATISFACOES]}
        vazio="Sem demandas com coleção."
        linhas={r.por_colecao.map((c) => (
          <tr key={c.colecao_id} className={LINHA}>
            <th scope="row" className={NOME}>
              {c.nome}
            </th>
            <td className={CELULA_DA_BARRA}>
              <Barra valor={c.total} maximo={maiorColecao}>
                {c.total} ({pct(c.total, r.total)}%)
              </Barra>
              <InsatisfacoesNoCelular n={c.insatisfacoes} />
            </td>
            <td className={`${NUMERO} tabular-nums max-sm:hidden`}>{c.insatisfacoes}</td>
          </tr>
        ))}
      />
      {r.por_colecao.length > 0 && semColecao > 0 && (
        <p className="mb-6">
          {semColecao === 1 ? '1 demanda não tem coleção informada.' : `${semColecao} demandas não têm coleção informada.`}
        </p>
      )}

      <Tabela
        titulo="Municípios com mais demandas"
        colunas={[{ rotulo: 'Município' }, ...COLUNAS_COM_INSATISFACOES]}
        vazio="Sem demandas."
        linhas={r.por_municipio.map((m) => (
          <tr key={m.municipio_id} className={LINHA}>
            <th scope="row" className={NOME}>
              {m.rotulo}
            </th>
            <td className={CELULA_DA_BARRA}>
              <Barra valor={m.total} maximo={maiorMunicipio}>
                {m.total}
              </Barra>
              <InsatisfacoesNoCelular n={m.insatisfacoes} />
            </td>
            <td className={`${NUMERO} tabular-nums max-sm:hidden`}>{m.insatisfacoes}</td>
          </tr>
        ))}
      />

      <Tabela
        titulo="Áreas envolvidas"
        colunas={[{ rotulo: 'Área' }, { rotulo: 'Demandas em que atuou' }]}
        vazio="Sem demandas com área."
        linhas={r.por_area.map((a) => (
          <tr key={a.area} className={LINHA}>
            <th scope="row" className={NOME}>
              {rotuloDe(AREAS, a.area)}
            </th>
            <td className={CELULA_DA_BARRA}>
              <Barra valor={a.total} maximo={maiorArea}>
                {a.total} ({pct(a.total, r.total)}%)
              </Barra>
            </td>
          </tr>
        ))}
      />
      <p className="mb-0 text-sm">
        Uma demanda pode ter mais de uma área envolvida: por isso as porcentagens das áreas podem somar mais de 100%.
      </p>
    </>
  );
}

export default function RelatorioPage(): JSX.Element {
  const [mesAtual] = useState(() => hojeFortaleza().slice(0, 7));
  const [mes, setMes] = useState(mesAtual);
  const campoDoMes = useRef<RefSelectProps>(null);
  const opcoes = useMemo(
    () =>
      ultimos12Meses().map((m) => ({ ...m, label: m.value === mesAtual ? `${m.label} (em andamento)` : m.label })),
    [mesAtual],
  );
  const rotuloDoMes = opcoes.find((o) => o.value === mes)?.label ?? mes;

  const buscar = useCallback(() => getRelatorioMensal(mes), [mes]);
  const carga = useCarga<RelatorioMensal | null>(buscar, null);
  // Trocou o mês e a resposta ainda não chegou: os números de antes não ficam sob o mês novo.
  const relatorio = carga.dados?.mes === mes ? carga.dados : null;

  return (
    <section
      className="relatorio-relacionamento p-3 sm:p-6 bg-gray-100"
      style={{ minHeight: 'calc(100vh - 64px)' }}
      aria-labelledby="relatorio-titulo"
    >
      <Card>
        <Cabecalho
          id="relatorio-titulo"
          titulo="Relatório mensal das demandas"
          subtitulo="Vai primeiro para a Diretoria. Só depois as estratégias seguem para as gerências e as equipes."
          voltar={{ para: '/relacionamento/demandas', texto: 'Voltar às demandas' }}
        >
          <Button
            size="large"
            icon={<PrinterOutlined />}
            className="print:hidden"
            disabled={!relatorio}
            onClick={() => window.print()}
          >
            Imprimir / salvar PDF
          </Button>
        </Cabecalho>

        <div className="mb-4 max-w-xs print:hidden">
          <label htmlFor="relatorio-mes" className="mb-1 block">
            Mês
          </label>
          <Select<string>
            id="relatorio-mes"
            ref={campoDoMes}
            className="w-full"
            value={mes}
            onChange={setMes}
            options={opcoes}
          />
        </div>

        {carga.erro ? (
          <FalhaAoCarregar oque="o relatório" erro={carga.erro} onTentarDeNovo={carga.recarregar} campo={campoDoMes} />
        ) : relatorio ? (
          <>
            <p role="status" className="sr-only">
              {`Relatório de ${rotuloDoMes} carregado: ${quantas(relatorio.total)}.`}
            </p>
            <Relatorio r={relatorio} mes={rotuloDoMes} />
          </>
        ) : (
          <div role="status">
            <Skeleton active paragraph={{ rows: 8 }} />
            <span className="sr-only">Carregando o relatório…</span>
          </div>
        )}
      </Card>
    </section>
  );
}
