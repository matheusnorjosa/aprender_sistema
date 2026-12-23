/**
 * Boletim de eficiência da Expedição Aprender (21/12/2026): das visitas que aconteceram no ano, quantos municípios
 * fecharam em até um ano. Só contagens. O navegador imprime ou salva em PDF, como o relatório mensal.
 */
import { useCallback, useRef, useState, type JSX } from 'react';
import { Button, Card, Select, Skeleton, Typography, type RefSelectProps } from 'antd';
import { PrinterOutlined } from '@ant-design/icons';
import { Link } from 'react-router';

import { getBoletimDasVisitas, type BoletimDasVisitas } from '../../api/relacionamento';
import { FalhaAoCarregar } from '../../components/FalhaAoCarregar';
import { dataBr, hojeFortaleza, plural, useCarga } from './comum';
import { Cabecalho } from './pecas';
import './relatorio.css';

const { Title, Text } = Typography;

const ANOS = 5; // o ano corrente e os quatro anteriores
const CELULA = 'px-2 py-2';
// No celular as três colunas de número somem: os números vão para baixo do nome da visita.
const CELULA_DO_NUMERO = `${CELULA} max-sm:hidden`;

const porcento = (n: number | null): string => (n === null ? '—' : `${n}%`);

function Boletim({ b }: { b: BoletimDasVisitas }): JSX.Element {
  const { total: t } = b;
  if (t.visitas === 0) return <p className="py-6 text-center">Nenhuma visita aconteceu em {b.ano}.</p>;
  const cartoes: ReadonlyArray<{ rotulo: string; valor: string; nota: string }> = [
    { rotulo: 'Visitas', valor: String(t.visitas), nota: 'que aconteceram no ano' },
    { rotulo: 'Municípios', valor: String(t.municipios), nota: 'que vieram à Aprender' },
    { rotulo: 'Fechados', valor: String(t.fechados), nota: 'em até um ano da visita' },
    { rotulo: 'Conversão', valor: porcento(t.conversao), nota: 'fechados sobre os que vieram' },
  ];
  const situacoes: ReadonlyArray<[string, number]> = [
    ['Fechados em até um ano', t.fechados],
    ['Fechados depois de um ano (fora da conversão)', t.fechados_depois],
    ['Em negociação', t.em_negociacao],
    ['Não fecharam', t.nao_fecharam],
    ['Ainda sem resultado', t.sem_resultado],
  ];
  return (
    <>
      <Title level={2} className="!mb-3 !text-xl">
        Visitas de {b.ano}
      </Title>
      <ul aria-label="Indicadores do ano" className="m-0 mb-6 grid list-none grid-cols-2 gap-3 p-0 lg:grid-cols-4">
        {cartoes.map((c) => (
          <li key={c.rotulo}>
            <Card size="small" className="h-full">
              <div>{c.rotulo}</div>
              <div className="text-2xl font-semibold tabular-nums">{c.valor}</div>
              <Text type="secondary">{c.nota}</Text>
            </Card>
          </li>
        ))}
      </ul>

      <section className="mb-6">
        <h3 className="mb-1 text-base font-semibold">No que deu, por município</h3>
        <dl className="m-0 max-w-xl">
          {situacoes.map(([rotulo, n]) => (
            <div key={rotulo} className="flex justify-between gap-3 border-0 border-b border-solid border-gray-200 py-2">
              <dt>{rotulo}</dt>
              <dd className="m-0 font-semibold tabular-nums">{n}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="mb-4">
        <table className="w-full border-collapse text-left">
          <caption className="mb-1 text-left text-base font-semibold">Visita por visita</caption>
          <thead>
            <tr className="border-0 border-b-2 border-solid border-gray-300">
              <th scope="col" className={`${CELULA} font-semibold`}>
                Visita
              </th>
              {['Municípios', 'Fechados', 'Conversão'].map((c) => (
                <th key={c} scope="col" className={`${CELULA_DO_NUMERO} font-semibold`}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {b.visitas.map((v) => (
              <tr key={v.id} className="border-0 border-b border-solid border-gray-200 align-top">
                <th scope="row" className={`${CELULA} font-normal [overflow-wrap:anywhere]`}>
                  <Link to={`/relacionamento/expedicoes/${v.id}`} className="font-semibold underline">
                    {v.parceiro}
                  </Link>
                  <div className="tabular-nums">
                    {dataBr(v.data)} · conta até {dataBr(v.apuracao_ate)}
                  </div>
                  <div className="tabular-nums sm:hidden">
                    {plural(v.municipios, 'município', 'municípios')} · {plural(v.fechados, 'fechado', 'fechados')} · conversão{' '}
                    {porcento(v.conversao)}
                  </div>
                </th>
                <td className={`${CELULA_DO_NUMERO} tabular-nums`}>{v.municipios}</td>
                <td className={`${CELULA_DO_NUMERO} tabular-nums`}>{v.fechados}</td>
                <td className={`${CELULA_DO_NUMERO} tabular-nums`}>{porcento(v.conversao)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <p className="mb-0 text-sm">
        A venda conta como resultado da visita até um ano depois dela: enquanto o prazo corre, a conversão ainda pode
        subir. Um município que veio em duas visitas conta nas duas.
      </p>
    </>
  );
}

export default function BoletimPage(): JSX.Element {
  const [anoAtual] = useState(() => Number(hojeFortaleza().slice(0, 4)));
  const [ano, setAno] = useState(anoAtual);
  const campoDoAno = useRef<RefSelectProps>(null);
  const buscar = useCallback(() => getBoletimDasVisitas(ano), [ano]);
  const carga = useCarga<BoletimDasVisitas | null>(buscar, null);
  // Trocou o ano e a resposta ainda não chegou: os números de antes não ficam sob o ano novo.
  const boletim = carga.dados?.ano === ano ? carga.dados : null;

  return (
    <section
      className="relatorio-relacionamento p-3 sm:p-6 bg-gray-100"
      style={{ minHeight: 'calc(100vh - 64px)' }}
      aria-labelledby="boletim-titulo"
    >
      <Card>
        <Cabecalho
          id="boletim-titulo"
          titulo="Boletim de eficiência da Expedição Aprender"
          subtitulo="Dos municípios que vieram conhecer a Aprender, quantos fecharam."
          voltar={{ para: '/relacionamento/expedicoes', texto: 'Voltar às visitas' }}
        >
          <Button
            size="large"
            icon={<PrinterOutlined />}
            className="print:hidden"
            disabled={!boletim}
            onClick={() => window.print()}
          >
            Imprimir / salvar PDF
          </Button>
        </Cabecalho>
        <div className="mb-4 max-w-xs print:hidden">
          <label htmlFor="boletim-ano" className="mb-1 block">
            Ano da visita
          </label>
          <Select<number>
            id="boletim-ano"
            ref={campoDoAno}
            className="w-full"
            value={ano}
            onChange={setAno}
            options={Array.from({ length: ANOS }, (_, i) => ({
              value: anoAtual - i,
              label: String(anoAtual - i),
            }))}
          />
        </div>
        {carga.erro ? (
          <FalhaAoCarregar oque="o boletim" erro={carga.erro} onTentarDeNovo={carga.recarregar} campo={campoDoAno} />
        ) : boletim ? (
          <>
            <p role="status" className="sr-only">{`Boletim de ${ano} carregado.`}</p>
            <Boletim b={boletim} />
          </>
        ) : (
          <div role="status">
            <Skeleton active paragraph={{ rows: 6 }} />
            <span className="sr-only">Carregando o boletim…</span>
          </div>
        )}
      </Card>
    </section>
  );
}
