/**
 * Tela 5, Semáforo · visão geral da rede (v3_p06), e a tela Municípios, que é o modo Lista dela (X-02, sem desenho
 * no PDF). Especificação de fidelidade de 02/12/2026: T5-01 a T5-10, D14 e os links N30 a N34.
 *
 * Só leitura: a Líder do NFP e as gestoras consultam a rede publicada; pela decisão de 04/12, a gestora de referência
 * também vê a rede inteira, com o filtro e a coluna Gestora (as ações ficam só na carteira dela, na Ficha). O ciclo, o modo e os filtros ficam no endereço (`?ciclo=`, `?modo=lista`, `?todos=1`, `?uf=`…), para a Ficha
 * voltar à mesma rede. Cada quadro e cada nome abrem a Ficha (L5): só quem abre a Ficha tem esta tela no menu.
 *
 * Arranjo (4.2): o mosaico e a coluna das zonas 4 e 5 ficam lado a lado enquanto o painel tem largura para os dois
 * (a 1024 e a 1280 px); abaixo disso, a coluna desce. O mosaico põe tantos quadros por linha quantos cabem com o nome
 * inteiro, até os 6 do desenho: 4 a 1280 px, 3 a 1024 e 2 no celular. Os 6 por linha só cabem com o mosaico a partir de ~860 px
 * (de ~1545 a 1599 px e de novo perto de 1920 px, com o Como ler ao lado): os nomes reais ("Presidente Tancredo
 * Neves-BA") são bem maiores que "Município 23". A exceção fica: o layout foi deixado a cargo do desenvolvimento
 * (14/12/2026).
 */
import { useEffect, useId, useMemo, useRef, useState, type JSX, type ReactNode } from 'react';
import { Link, useLocation, useNavigationType, useSearchParams } from 'react-router';
import { Grid } from 'antd';

import ResponsiveTable, { VISIVEL_A_PARTIR, type ColunaResponsiva } from '../../../components/ResponsiveTable';
import { CLASSE_CAMPO, formatarDia } from '../ica/componentes/estilos';
import { useMunicipiosInativos } from '../dados/municipiosInativos';
import { semAcento } from '../../Relacionamento/comum';
import MarcaMunicipioInativo, { MarcaInativoNoControle, TEXTO_INATIVO } from '../MarcaMunicipioInativo';
import { VISUAL_SEMAFORO } from '../visual';
import { coordenadoresDoMunicipio, nomeDoMunicipio } from './componentes/corEAlerta';
import { AvisoQuemVe } from './componentes/PecasDoRegistro';
import {
  Bolinha,
  CartaoZona,
  CLASSE_LINK,
  ComoLerEstaTela,
  LinhaDeFiltros,
  PilulaCor,
  Selo,
  SeloNeutro,
  SetaDaTendencia,
  Tendencia,
  type Filtro,
} from './componentes/PecasDoDesenho';
import type { MunicipioSemaforo } from './dados';
import { RAIZ } from './navegacao';
import { ciclosPublicados, encontrosDeBalanco, retratoDaRede, rotuloDoCiclo, type QuadroDaRede } from './rede';
import { ROTULO_COR } from './regras';
import { useSemaforoDemo } from './SemaforoDemoContext';
import { useEstadoDaFicha } from './voltarDaFicha';

const { tons } = VISUAL_SEMAFORO;
/** T5-05: o mosaico mostra 24 quadros até "ver todos". */
const NO_MOSAICO = 24;
const APOIO = { color: VISUAL_SEMAFORO.textoCabecalho };

/** "06/11". */
const diaMes = (data: string): string => formatarDia(data).slice(0, 5);

/** O texto da cor provisória, igual em todas as telas (plano, pergunta 17). */
const textoProvisorio = (desde: string): string => `Vermelho provisório desde ${diaMes(desde)}: aguarda o Comitê`;

/** A tendência que vira seta e palavra: só quem mudou de cor. */
const mudou = (q: QuadroDaRede): 'melhorou' | 'piorou' | null => (q.mudanca === 'melhorou' || q.mudanca === 'piorou' ? q.mudanca : null);

/**
 * "Alto Santo-CE", com a UF presa à última palavra: ela não desce sozinha para a outra linha ("Felixlândia" / "-MG";
 * T5-10). Pelo word joiner (U+2060), que impede a quebra depois do hífen e não é lido; sem `nowrap`, que fazia o nome
 * passar da borda do quadro com o espaçamento de texto da WCAG 1.4.12.
 */
function NomeComUf({ municipio }: { municipio: MunicipioSemaforo }): JSX.Element {
  return <>{`${municipio.nome}-\u2060${municipio.uf}`}</>;
}

/**
 * O nome do município: link para a Ficha (L5). Num `<span>` só com o ⚠️: nas listas com `justify-between` (Z4 e Z5),
 * o par conta como um item, e o ⚠️ fica colado ao nome em vez de ir para o meio da linha.
 */
function NomeDoMunicipio({ municipio }: { municipio: MunicipioSemaforo }): JSX.Element {
  const estado = useEstadoDaFicha();
  return (
    <span>
      <Link to={`${RAIZ}/municipio/${municipio.id}`} state={estado}>
        <NomeComUf municipio={municipio} />
      </Link>
      {/* Fora do link: o ⚠️ tem foco próprio. */}
      <MarcaMunicipioInativo nome={municipio.nome} uf={municipio.uf} />
    </span>
  );
}

/**
 * T5-04 e N30: o quadro inteiro é um link só para a Ficha, com o fundo claro da cor, o nome, a seta no canto (na cor do
 * texto, separada do nome, T5-10), "● Cor" e o motivo em cinza; o verde não tem motivo. O nome lido segue o texto que
 * aparece (quem usa comando de voz fala o que lê) e termina no que a seta diz.
 */
function Quadro({ q }: { q: QuadroDaRede }): JSX.Element {
  const estado = useEstadoDaFicha();
  const { fundo, texto } = tons[q.cor];
  const tendencia = mudou(q);
  const provisorio = q.provisorio_desde && textoProvisorio(q.provisorio_desde);
  const { ehInativo } = useMunicipiosInativos();
  const inativo = ehInativo(q.municipio.nome, q.municipio.uf) && TEXTO_INATIVO;
  const nomeLido = [nomeDoMunicipio(q.municipio), inativo, ROTULO_COR[q.cor], q.motivo, provisorio, tendencia].filter(Boolean).join(', ');
  return (
    // A borda transparente só aparece no alto contraste do Windows, onde o fundo some; com ela, 7 px por dentro dão os
    // mesmos 8 px de margem. Abaixo de 360 px (o zoom de 400%), 4 px dos lados: com 8, "Rondonópolis-MT" passava 4 px
    // da linha e quebrava no meio da palavra (T5-10).
    <Link
      to={`${RAIZ}/municipio/${q.municipio.id}`}
      state={estado}
      aria-label={nomeLido}
      className="group block h-full rounded-lg border border-solid border-transparent px-[3px] py-[7px] text-[15px] leading-snug text-[#1f1f1f] no-underline min-[360px]:px-[7px]"
      style={{ background: fundo }}
    >
      <span className="flex flex-wrap items-start justify-between gap-x-1">
        {/* 14 px: "Rondonópolis-MT" e "Felixlândia-MG", com a seta, cabem numa linha no quadro de 4 por linha a 1280 px.
            Base 0 e crescer: a largura mínima do nome é a da palavra mais longa, então o nome de várias palavras quebra
            entre as palavras e a seta fica no alto, na 1ª linha, como no desenho. A seta só desce quando a palavra mais
            longa não cabe com ela ("Indianópolis-MG"). max-w-full e break-word: o nome nunca passa do quadro, e só a
            palavra que não cabe nem sozinha (o espaçamento de texto da WCAG 1.4.12) parte dentro dele. */}
        <span className="max-w-full grow basis-0 text-[14px] font-bold [overflow-wrap:break-word] group-hover:underline">
          <NomeComUf municipio={q.municipio} />
          <MarcaInativoNoControle nome={q.municipio.nome} uf={q.municipio.uf} />
        </span>
        {tendencia && (
          <span className="ml-auto">
            <SetaDaTendencia tipo={tendencia} cor={texto} />
          </span>
        )}
      </span>
      {/* 13 px, abaixo do nome, como no desenho (o nome é ~1,2 vez a cor e o motivo). */}
      <span className="block text-[13px] font-semibold" style={{ color: texto }}>
        <span aria-hidden="true" className="text-[1.6em] leading-[0]">
          ●
        </span>{' '}
        {ROTULO_COR[q.cor]}
      </span>
      {q.motivo && (
        <span className="block text-[13px]" style={APOIO}>
          {q.motivo}
        </span>
      )}
      {provisorio && (
        <span className="mt-1 block text-[13px] font-semibold" style={{ color: texto }}>
          {provisorio}
        </span>
      )}
    </Link>
  );
}

/**
 * T5-05 e N31: os 24 primeiros, com "Mostrando 24 de N · ver todos", no mosaico e na lista; assim as zonas 4 e 5 ficam
 * perto do topo também na lista. "ver todos" some ao abrir os outros: o foco vai para o primeiro que apareceu, não para o
 * começo da página.
 */
function AteVerTodos({
  quadros,
  todos,
  children,
}: {
  quadros: readonly QuadroDaRede[];
  todos: boolean;
  children: (mostrados: readonly QuadroDaRede[]) => ReactNode;
}): JSX.Element {
  const { pathname, search } = useLocation();
  const caixa = useRef<HTMLDivElement>(null);
  const focarDepois = useRef(false);
  const mostrados = todos ? quadros : quadros.slice(0, NO_MOSAICO);
  const comTodos = new URLSearchParams(search);
  comTodos.set('todos', '1');

  useEffect(() => {
    if (!todos || !focarDepois.current) return;
    focarDepois.current = false;
    // Um link por quadro ou por linha: o 25º é o primeiro que apareceu.
    caixa.current?.querySelectorAll('a')[NO_MOSAICO]?.focus();
  }, [todos]);

  return (
    <div ref={caixa}>
      {children(mostrados)}
      <p className="m-0 mt-3 text-sm" style={APOIO}>
        Mostrando {mostrados.length} de {quadros.length}
        {mostrados.length < quadros.length && (
          <>
            {' · '}
            <Link to={{ pathname, search: `?${comTodos.toString()}` }} onClick={() => (focarDepois.current = true)}>
              ver todos
            </Link>
          </>
        )}
      </p>
    </div>
  );
}

/** Z3: o mosaico (T5-04 e T5-05). */
function Mosaico({ quadros, todos }: { quadros: readonly QuadroDaRede[]; todos: boolean }): JSX.Element {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <p id={id} className="m-0 mb-3 flex items-center gap-2" style={APOIO}>
        <Bolinha numero={3} />
        Cada quadro é um município. Clique para abrir a ficha (Tela 2).
      </p>
      <AteVerTodos quadros={quadros} todos={todos}>
        {(mostrados) =>
          mostrados.length === 0 ? (
            <p className="m-0">Nenhum município com esses filtros.</p>
          ) : (
            <ul
              className="m-0 grid list-none gap-2 p-0"
              // Tantos por linha quantos cabem sem cortar o nome (8,5rem: quase todo nome real fica inteiro, com a seta ao
              // lado); nunca menos de 2, como no celular (4.2), nem mais de 6, como no desenho (os 2,5rem são os 5 espaços).
              // Os quadros são iguais no desenho, também o verde sem motivo: toda linha tem pelo menos a altura do maior
              // quadro comum (nome em 2 linhas e motivo, 92 px medidos no Windows de 320 a 1920 px). Só a linha de um
              // vermelho provisório cresce; com '1fr', ele esticava todas.
              style={{
                gridTemplateColumns: 'repeat(auto-fill, minmax(max(min(8.5rem, calc(50% - 0.25rem)), calc((100% - 2.5rem) / 6)), 1fr))',
                gridAutoRows: 'minmax(5.75rem, auto)',
              }}
            >
              {mostrados.map((q) => (
                <li key={q.municipio.id}>
                  <Quadro q={q} />
                </li>
              ))}
            </ul>
          )
        }
      </AteVerTodos>
    </section>
  );
}

/** A tendência na lista: a seta com a palavra, "em recuperação" ou "sem mudança"; no primeiro ciclo, nada. */
function TendenciaDaLinha({ q }: { q: QuadroDaRede }): JSX.Element {
  const tendencia = mudou(q);
  if (tendencia) return <Tendencia tipo={tendencia} />;
  if (q.em_recuperacao) return <Tendencia tipo="recuperacao" />;
  if (q.mudanca === 'igual') return <Tendencia tipo="igual" />;
  return <span>—</span>;
}

/** A cor, com a marca da cor provisória embaixo (T5-09). */
function CorDaLinha({ q }: { q: QuadroDaRede }): JSX.Element {
  return (
    <>
      <PilulaCor cor={q.cor} />
      {q.provisorio_desde && (
        <span className="mt-1 block text-[13px] font-semibold" style={{ color: tons.vermelho.texto }}>
          {textoProvisorio(q.provisorio_desde)}
        </span>
      )}
    </>
  );
}

/**
 * T5-08 e X-02: a lista, com as colunas Município, Cor, Tendência, Motivo, Gestora e Coordenador. Tabela a partir de
 * 576 px, inteira de 992 px para cima (a 768, Gestora e Coordenador vão para a linha expandida); abaixo de 576, um
 * cartão por município com os mesmos rótulos (4.2).
 */
function ListaDaRede({ quadros, vazio }: { quadros: readonly QuadroDaRede[]; vazio: string }): JSX.Element {
  const { dados } = useSemaforoDemo();
  const celular = Grid.useBreakpoint().sm !== true;
  const gestora = (m: MunicipioSemaforo): string => dados.pessoas.find((p) => p.id === m.gestora_referencia)?.nome ?? '—';
  const coordenadores = (m: MunicipioSemaforo): string =>
    coordenadoresDoMunicipio(m, dados.coordenadores)
      .map((c) => c.nome)
      .join(', ') || '—';
  const campos: readonly { titulo: string; valor: (q: QuadroDaRede) => ReactNode; coluna?: Partial<ColunaResponsiva<QuadroDaRede>> }[] = [
    { titulo: 'Cor', valor: (q) => <CorDaLinha q={q} />, coluna: { width: 120 } },
    { titulo: 'Tendência', valor: (q) => <TendenciaDaLinha q={q} />, coluna: { width: 140, responsive: VISIVEL_A_PARTIR.sm } },
    { titulo: 'Motivo', valor: (q) => q.motivo ?? '—', coluna: { responsive: VISIVEL_A_PARTIR.md } },
    // A 1024 e a 1280 px, a tabela inteira (4.2).
    { titulo: 'Gestora', valor: (q) => gestora(q.municipio), coluna: { responsive: VISIVEL_A_PARTIR.lg } },
    { titulo: 'Coordenador', valor: (q) => coordenadores(q.municipio), coluna: { responsive: VISIVEL_A_PARTIR.lg } },
  ];

  if (quadros.length === 0) return <p className="m-0">{vazio}</p>;
  if (celular) {
    return (
      <ul aria-label="Municípios da rede" className="m-0 list-none space-y-2 p-0">
        {quadros.map((q) => (
          <li key={q.municipio.id} className="rounded-[10px] border border-solid bg-white p-3" style={{ borderColor: VISUAL_SEMAFORO.borda }}>
            <p className="m-0 font-bold">
              <NomeDoMunicipio municipio={q.municipio} />
            </p>
            <dl className="m-0 mt-2 grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1">
              {campos.map((c) => (
                <div key={c.titulo} className="contents">
                  <dt className="text-sm" style={APOIO}>
                    {c.titulo}
                  </dt>
                  <dd className="m-0">{c.valor(q)}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    );
  }
  const colunas: ColunaResponsiva<QuadroDaRede>[] = [
    { key: 'municipio', title: 'Município', render: (_v, q) => <NomeDoMunicipio municipio={q.municipio} /> },
    ...campos.map((c) => ({ key: c.titulo, title: c.titulo, render: (_v: unknown, q: QuadroDaRede) => c.valor(q), ...c.coluna })),
  ];
  return (
    <ResponsiveTable<QuadroDaRede>
      aria-label="Municípios da rede"
      columns={colunas}
      dataSource={[...quadros]}
      rowKey={(q) => q.municipio.id}
      nomeDaLinha={(q) => nomeDoMunicipio(q.municipio)}
      pagination={false}
    />
  );
}

/** Lista que mostra 3 e abre o resto ali mesmo (N32), com o botão de texto que diz quantos são. */
function ListaComMais({ itens, mais }: { itens: readonly ReactNode[]; mais: string }): JSX.Element {
  const [aberta, setAberta] = useState(false);
  const id = useId();
  const lista = useRef<HTMLUListElement>(null);
  const focar = useRef(false);

  // Os itens novos aparecem acima do botão: o foco vai para o primeiro deles, como no "ver todos" do mosaico.
  useEffect(() => {
    if (!aberta || !focar.current) return;
    focar.current = false;
    lista.current?.querySelectorAll('li')[3]?.querySelector('a')?.focus();
  }, [aberta]);

  return (
    <>
      <ul ref={lista} id={id} className="m-0 mt-3 list-none space-y-2 p-0">
        {aberta ? itens : itens.slice(0, 3)}
      </ul>
      {itens.length > 3 && (
        <button
          type="button"
          // O mesmo contorno de foco dos quadros e do Mosaico | Lista (o CLASSE_LINK da moldura não tem).
          className={`${CLASSE_LINK} mt-3 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-dark`}
          aria-expanded={aberta}
          aria-controls={id}
          onClick={() => {
            focar.current = !aberta;
            setAberta((a) => !a);
          }}
        >
          {aberta ? 'ver menos' : mais}
        </button>
      )}
    </>
  );
}

/** Z4 (T5-06): os encontros de balanço do ano, só leitura: "Realizados X de Y", a barra e os que faltam. */
function BalancoAnual({ municipios, anoDoCiclo }: { municipios: readonly MunicipioSemaforo[]; anoDoCiclo: string }): JSX.Element {
  const { dados } = useSemaforoDemo();
  const hoje = dados.data_referencia;
  const encontros = useMemo(() => encontrosDeBalanco(dados), [dados]);
  const doFiltro = municipios.flatMap((m) => {
    const e = encontros.find((x) => x.municipio === m.id);
    return e ? [{ municipio: m, data: e.data }] : [];
  });
  const realizados = doFiltro.filter((e) => e.data !== null && e.data <= hoje).length;
  // Na ordem do mosaico (D14), para não esconder vermelho (A4): "agendar" e o dia ficam misturados, como no desenho.
  const pendentes = doFiltro.filter((e) => e.data === null || e.data > hoje);
  const percentual = doFiltro.length === 0 ? 0 : (realizados / doFiltro.length) * 100;
  return (
    <CartaoZona titulo="Encontros de balanço anual" numero={4}>
      {/* O texto do PDF. Os encontros são os do ano de hoje: com um ciclo de outro ano no filtro Ciclo, a ajuda diz o ano. */}
      <p className="m-0 text-sm" style={APOIO}>
        Com o(a) secretário(a), conduzidos pela gestora de referência e pela Líder do NFP
        {anoDoCiclo !== hoje.slice(0, 4) && `, em ${hoje.slice(0, 4)}`}
      </p>
      {/* Sem município no filtro, o mesmo aviso do mosaico: "Realizados 0 de 0" e "todos já aconteceram" seriam falsos. */}
      {doFiltro.length === 0 ? (
        <p className="m-0 mt-3 text-sm">Nenhum município com esses filtros.</p>
      ) : (
        <>
          <p className="m-0 mt-3 flex justify-between gap-2">
            <span>Realizados</span>
            <strong className="tabular-nums">
              {realizados} de {doFiltro.length}
            </strong>
          </p>
          {/* O número está escrito ao lado: a barra é enfeite (4.1). */}
          <div aria-hidden="true" className="mt-1 h-2 overflow-hidden rounded-full" style={{ background: tons.neutro.fundo }}>
            <div className="h-full rounded-full" style={{ width: `${percentual}%`, background: VISUAL_SEMAFORO.destaque }} />
          </div>
          {pendentes.length === 0 ? (
            <p className="m-0 mt-3 text-sm">Todos os encontros do ano já aconteceram.</p>
          ) : (
            <ListaComMais
              mais={`ver os ${pendentes.length} que faltam`}
              itens={pendentes.map((e) => (
                <li key={e.municipio.id} className="flex items-center justify-between gap-2">
                  <NomeDoMunicipio municipio={e.municipio} />
                  {/* WCAG 1.3.1: quem ouve recebe o que o selo é; na tela, só o selo, como no desenho. */}
                  {e.data === null ? (
                    <Selo tom="amarelo">
                      <span className="sr-only">encontro a </span>agendar
                    </Selo>
                  ) : (
                    <Selo tom="verde">
                      <span className="sr-only">encontro em </span>
                      {diaMes(e.data)}
                    </Selo>
                  )}
                </li>
              ))}
            />
          )}
        </>
      )}
    </CartaoZona>
  );
}

/** Z5 (T5-07 e A2): quem mudou de cor desde o ciclo anterior, com as duas cores, cada uma na sua pílula, sem bolinha. */
function MudaramDeCor({ quadros, temAnterior }: { quadros: readonly QuadroDaRede[]; temAnterior: boolean }): JSX.Element {
  // Primeiro quem piorou; dentro, a ordem dos quadros (o vermelho primeiro, depois pelo nome).
  const mudaram = [...quadros.filter((q) => q.mudanca === 'piorou'), ...quadros.filter((q) => q.mudanca === 'melhorou')];
  return (
    <CartaoZona titulo="Mudaram de cor" numero={5}>
      {!temAnterior ? (
        <p className="m-0 text-sm">Primeiro ciclo publicado: não há ciclo anterior para comparar.</p>
      ) : quadros.length === 0 ? (
        <p className="m-0 text-sm">Nenhum município com esses filtros.</p>
      ) : mudaram.length === 0 ? (
        <p className="m-0 text-sm">Nenhum município mudou de cor.</p>
      ) : (
        <ListaComMais
          mais={`ver as ${mudaram.length} mudanças`}
          itens={mudaram.map((q) => (
            <li key={q.municipio.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <NomeDoMunicipio municipio={q.municipio} />
              <span className="inline-flex items-center gap-1.5">
                <Selo tom={q.anterior!}>{ROTULO_COR[q.anterior!]}</Selo>
                <span aria-hidden="true">→</span>
                <span className="sr-only"> para </span>
                <Selo tom={q.cor}>{ROTULO_COR[q.cor]}</Selo>
              </span>
            </li>
          ))}
        />
      )}
    </CartaoZona>
  );
}

/** T5-02 e N33: [Mosaico | Lista], os dois botões colados; o ativo cheio de verde. */
function MosaicoOuLista({ lista, aoTrocar }: { lista: boolean; aoTrocar: (lista: boolean) => void }): JSX.Element {
  return (
    // Sem overflow-hidden: ele cortava o contorno de foco do botão ativo (WCAG 2.4.7); os cantos vêm de cada botão.
    <div role="group" aria-label="Ver a rede em" className="inline-flex rounded-lg border border-solid sm:ml-auto" style={{ borderColor: VISUAL_SEMAFORO.caixaBorda }}>
      {[false, true].map((ehLista) => {
        const ativo = ehLista === lista;
        return (
          <button
            key={String(ehLista)}
            type="button"
            aria-pressed={ativo}
            // O ativo não navega: senão o Voltar do navegador ganha um passo que fica na mesma tela.
            onClick={() => {
              if (!ativo) aoTrocar(ehLista);
            }}
            // No alto contraste do Windows o fundo verde some: o ativo fica sublinhado.
            className="min-h-10 cursor-pointer border-0 px-4 text-[15px] font-semibold first:rounded-l-[7px] last:rounded-r-[7px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-dark forced-colors:aria-pressed:underline forced-colors:aria-pressed:decoration-2"
            style={ativo ? { background: VISUAL_SEMAFORO.principal, color: '#fff' } : { background: '#fff', color: '#1f1f1f' }}
          >
            {ehLista ? 'Lista' : 'Mosaico'}
          </button>
        );
      })}
    </div>
  );
}

/**
 * T5-02: as listas de nome (Gestora, Coordenador e Projeto) com a largura de "Todas ▾" no computador, como no desenho:
 * sem isso, cada uma toma a largura do nome mais longo e o Ciclo desce para a 2ª linha mesmo a 1920 px. Fechada, a lista
 * corta só o fim de um nome longo; aberta, mostra o nome inteiro. No celular, cada lista ocupa a linha.
 */
const NOME_CURTO = 'sm:max-w-[8.5rem]';

const CORES_DO_FILTRO = [
  ['vermelho', 'Vermelho'],
  ['amarelo', 'Amarelo'],
  ['verde', 'Verde'],
] as const;

/** A rede publicada (Tela 5); com `somenteLista`, a tela Municípios: só a busca, os filtros e a lista (X-02). */
export default function VisaoDaRede({ somenteLista = false }: { somenteLista?: boolean }): JSX.Element {
  const { dados, situacoes } = useSemaforoDemo();
  const [busca, setBusca] = useSearchParams();
  const publicados = useMemo(() => ciclosPublicados(dados), [dados]);
  const ciclo = publicados.find((p) => p.ciclo === busca.get('ciclo')) ?? publicados[0];
  const retrato = useMemo(() => (ciclo ? retratoDaRede(dados, situacoes, ciclo.ciclo) : []), [dados, situacoes, ciclo]);

  const opcoes = useMemo(() => {
    const porNome = (a: readonly [string, string], b: readonly [string, string]) => a[1].localeCompare(b[1], 'pt-BR');
    const projetos = [...new Set(dados.municipios.flatMap((m) => m.projetos.map((p) => p.nome)))];
    return {
      gestora: dados.pessoas.map((p) => [String(p.id), p.nome] as const).sort(porNome),
      coordenador: dados.coordenadores.map((c) => [String(c.id), c.nome] as const).sort(porNome),
      projeto: projetos.map((p) => [p, p] as const).sort(porNome),
      uf: [...new Set(dados.municipios.map((m) => m.uf))].map((uf) => [uf, uf] as const).sort(porNome),
      cor: CORES_DO_FILTRO,
    };
  }, [dados]);
  /** O valor do filtro no endereço, só se ele existe na lista; senão, "Todas". */
  const valor = (chave: keyof typeof opcoes): string => {
    const v = busca.get(chave) ?? '';
    return opcoes[chave].some(([x]) => x === v) ? v : '';
  };
  const mudar = (chave: string, novo: string | null, empilhar = false): void => {
    setBusca(
      (atual) => {
        const proxima = new URLSearchParams(atual);
        if (novo) proxima.set(chave, novo);
        else proxima.delete(chave);
        return proxima;
      },
      { replace: !empilhar },
    );
  };

  // A busca por nome só na tela Municípios, que mostra a lista inteira. O campo não é controlado: o endereço só muda
  // depois da tecla, e controlado por ele o campo perderia letras. Quando o endereço muda por fora (o menu, ou o
  // "voltar" do navegador com o foco ainda no campo), acerta.
  const nome = somenteLista ? (busca.get('nome') ?? '') : '';
  const campoNome = useRef<HTMLInputElement>(null);
  const tipo = useNavigationType();
  useEffect(() => {
    if (campoNome.current && (tipo === 'POP' || campoNome.current !== document.activeElement)) campoNome.current.value = nome;
  }, [nome, tipo]);

  if (!ciclo) return <p className="m-0">Nenhum ciclo publicado ainda.</p>;

  // Decisão de 04/12: todas as gestoras consultam a rede inteira, com o filtro "Gestora de referência" (antes, a gestora
  // de referência via só a carteira dela, V2 p4).
  const filtro = {
    gestora: valor('gestora'),
    coordenador: valor('coordenador'),
    projeto: valor('projeto'),
    uf: valor('uf'),
    cor: valor('cor'),
  };
  const daRede = (m: MunicipioSemaforo): boolean =>
    (!filtro.gestora || String(m.gestora_referencia) === filtro.gestora) &&
    (!filtro.coordenador || m.projetos.some((p) => String(p.coordenador) === filtro.coordenador)) &&
    (!filtro.projeto || m.projetos.some((p) => p.nome === filtro.projeto)) &&
    (!filtro.uf || m.uf === filtro.uf);
  const visiveis = retrato.filter(
    (q) => daRede(q.municipio) && (!filtro.cor || q.cor === filtro.cor) && semAcento(nomeDoMunicipio(q.municipio)).includes(semAcento(nome.trim())),
  );
  const lista = somenteLista || busca.get('modo') === 'lista';
  const todos = busca.get('todos') === '1';
  const temAnterior = publicados.indexOf(ciclo) < publicados.length - 1;

  const comTodas = (chave: keyof typeof opcoes, todas: string) => [['', todas] as const, ...opcoes[chave]];
  const filtros: Filtro[] = [
    { id: 'rede-gestora', rotulo: 'Gestora de referência', valor: filtro.gestora, opcoes: comTodas('gestora', 'Todas'), aoMudar: (v) => mudar('gestora', v), classe: NOME_CURTO },
    { id: 'rede-coordenador', rotulo: 'Coordenador', valor: filtro.coordenador, opcoes: comTodas('coordenador', 'Todos'), aoMudar: (v) => mudar('coordenador', v), classe: NOME_CURTO },
    { id: 'rede-projeto', rotulo: 'Projeto', valor: filtro.projeto, opcoes: comTodas('projeto', 'Todos'), aoMudar: (v) => mudar('projeto', v), classe: NOME_CURTO },
    { id: 'rede-uf', rotulo: 'UF', valor: filtro.uf, opcoes: comTodas('uf', 'Todas'), aoMudar: (v) => mudar('uf', v) },
    { id: 'rede-cor', rotulo: 'Cor', valor: filtro.cor, opcoes: comTodas('cor', 'Todas'), aoMudar: (v) => mudar('cor', v) },
    {
      id: 'rede-ciclo',
      rotulo: 'Ciclo',
      valor: ciclo.ciclo,
      opcoes: publicados.map((p) => [p.ciclo, rotuloDoCiclo(p.ciclo)] as const),
      // O último publicado é o padrão: fica fora do endereço.
      aoMudar: (v) => mudar('ciclo', v === publicados[0]!.ciclo ? null : v),
    },
  ];
  const contagem = (cor: 'verde' | 'amarelo' | 'vermelho'): number => visiveis.filter((q) => q.cor === cor).length;
  const n = visiveis.length;
  const vazio = nome.trim() ? 'Nenhum município com essa busca e esses filtros.' : 'Nenhum município com esses filtros.';

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="m-0 flex items-center gap-2 text-[22px] font-bold">
          {!somenteLista && <Bolinha numero={1} />}
          <span>
            Semáforo publicado · <span className="whitespace-nowrap">{rotuloDoCiclo(ciclo.ciclo)}</span>
          </span>
        </h2>
        <SeloNeutro>publicado em {diaMes(ciclo.publicado_em)}</SeloNeutro>
        {!somenteLista && <MosaicoOuLista lista={lista} aoTrocar={(ehLista) => mudar('modo', ehLista ? 'lista' : null, true)} />}
      </div>
      <div className="mt-3">
        {somenteLista && (
          <div className="mb-2 flex flex-col gap-1.5 sm:flex-row sm:items-center">
            <label htmlFor="rede-nome" className="shrink-0 text-sm" style={{ color: tons.neutro.texto }}>
              Buscar município
            </label>
            <input
              ref={campoNome}
              id="rede-nome"
              type="search"
              autoComplete="off"
              className={`${CLASSE_CAMPO} min-h-10 sm:max-w-xs`}
              defaultValue={nome}
              onChange={(e) => mudar('nome', e.target.value)}
            />
          </div>
        )}
        <LinhaDeFiltros filtros={filtros} />
      </div>
      {/* WCAG 4.1.3: o foco fica no filtro, e o leitor de tela ouve o resultado. */}
      <p role="status" className="sr-only">
        {n === 0
          ? vazio
          : `${n} ${n === 1 ? 'município' : 'municípios'}: ${contagem('vermelho')} no vermelho, ${contagem('amarelo')} no amarelo, ${contagem('verde')} no verde.`}
      </p>

      <section aria-label="Leitura rápida" className="mt-4 flex flex-wrap items-center gap-2">
        {!somenteLista && <Bolinha numero={2} />}
        <PilulaCor cor="verde">Verde {contagem('verde')}</PilulaCor>
        <PilulaCor cor="amarelo">Amarelo {contagem('amarelo')}</PilulaCor>
        <PilulaCor cor="vermelho">Vermelho {contagem('vermelho')}</PilulaCor>
        {/* As setas não são lidas (o nome de cada quadro já diz "piorou"); o resto é, para o leitor de tela ouvir "em
            relação ao ciclo anterior". */}
        <span className="text-sm" style={APOIO}>
          <SetaDaTendencia tipo="melhorou" /> melhorou · <SetaDaTendencia tipo="piorou" /> piorou em relação ao ciclo anterior
        </span>
      </section>

      {/* No mosaico, as zonas 4 e 5 ficam na coluna ao lado, como no desenho, enquanto o painel tem 31rem + 20,5rem (a
          1024 px ele tem ~854 px); a coluna larga assim põe "nome  [Verde] → [Vermelho]" numa linha só. Quando a coluna
          desce (a 768 px), as duas zonas ficam lado a lado, se couberem (4.2). A lista, que o desenho não tem, precisa da
          largura das 6 colunas: as zonas 4 e 5 descem, lado a lado, depois das 24 linhas do "ver todos" (como no mosaico).
          A tela Municípios (X-02) é a lista inteira. */}
      <div className={`mt-4 flex flex-wrap items-start gap-4 ${lista ? 'flex-col' : ''}`}>
        <div className={lista ? 'w-full min-w-0' : 'min-w-0 grow-[999] basis-[31rem]'}>
          {lista ? (
            <>
              {/* A zona 3, como no "Como ler esta tela": a tela continua com as zonas 1 a 5. */}
              {!somenteLista && (
                <p className="m-0 mb-3 flex items-center gap-2" style={APOIO}>
                  <Bolinha numero={3} />
                  Cada linha é um município. Clique no nome para abrir a ficha (Tela 2).
                </p>
              )}
              {somenteLista ? (
                <ListaDaRede quadros={visiveis} vazio={vazio} />
              ) : (
                <AteVerTodos quadros={visiveis} todos={todos}>
                  {(mostrados) => <ListaDaRede quadros={mostrados} vazio={vazio} />}
                </AteVerTodos>
              )}
            </>
          ) : (
            <Mosaico quadros={visiveis} todos={todos} />
          )}
        </div>
        {!somenteLista && (
          <div
            className={lista ? 'grid w-full min-w-0 items-start gap-4 md:grid-cols-2' : 'grid min-w-0 grow basis-[20.5rem] items-start gap-4'}
            style={lista ? undefined : { gridTemplateColumns: 'repeat(auto-fit, minmax(min(18rem, 100%), 1fr))' }}
          >
            <BalancoAnual municipios={visiveis.map((q) => q.municipio)} anoDoCiclo={ciclo.ciclo.slice(0, 4)} />
            <MudaramDeCor quadros={visiveis} temAnterior={temAnterior} />
          </div>
        )}
      </div>
      <div className="mt-6">
        <AvisoQuemVe tela="rede" />
      </div>
    </div>
  );
}

/** G8 e D1: o "Como ler esta tela" e o "Por que assim" da p6, com o texto do PDF. */
export function ComoLerARede(): JSX.Element {
  return (
    <ComoLerEstaTela
      itens={[
        {
          titulo: 'Qual Semáforo estou vendo:',
          texto: 'o ciclo publicado e a data. Alterna entre mosaico e lista, e os filtros recortam a rede.',
        },
        { titulo: 'Leitura rápida:', texto: 'quantos municípios em cada cor, com a legenda da tendência.' },
        {
          titulo: 'A rede inteira:',
          texto: 'cada quadro é um município: cor, nome, motivo da cor e seta de tendência. Clicar abre a ficha.',
        },
        { titulo: 'Balanço anual:', texto: 'o encontro com o(a) secretário(a) que a Líder conduz com a gestora de referência.' },
        { titulo: 'O que mudou:', texto: 'os municípios que trocaram de cor desde o ciclo anterior.' },
      ]}
      porQue="Quem só consulta precisa de panorama, não de formulários. O mosaico mostra a rede inteira de um olhar, e o detalhe fica a um clique, na ficha."
    />
  );
}
