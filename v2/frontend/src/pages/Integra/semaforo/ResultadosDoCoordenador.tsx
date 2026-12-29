/**
 * As duas telas do coordenador sem desenho no PDF, montadas só com as peças do desenho (especificação de fidelidade,
 * adendo de 03/12). DADOS SIMULADOS.
 *
 * - X-05 · Resultados dos meus municípios (`coordenador/resultados`): a forma da antiga v3 p08 Z3 ("Como meus municípios
 *   avaliam"), o agregado da pesquisa só com 3 respostas ou mais (pergunta 20), e o bloco "Devolutivas recebidas" com as
 *   devolutivas da observação de formação (Tela 6) e a trimestral (Tela 3) (D21 e F-5).
 * - X-08 · Registros do ciclo (`coordenador/registros?municipio=&familia=`): os registros do ciclo do relatório da 7.3,
 *   filtráveis por município e família (N56 e N57).
 *
 * Os nomes dos municípios não são link (D5).
 */
import { useMemo, useRef, type JSX } from 'react';
import { Link, useSearchParams } from 'react-router';

import { formatarDia } from '../ica/componentes/estilos';
import { VISUAL_SEMAFORO } from '../visual';
import {
  cicloDoRelatorio,
  coordenadorDaDemonstracao,
  ITENS_DO_RESULTADO,
  registrosDoCiclo,
  resultadoDaPesquisa,
} from './cicloDoCoordenador';
import { ACOES_DO_PLANO } from './coordenador';
import { useAosPoucos } from './componentes/aosPoucos';
import { nomeDoMunicipio } from './componentes/corEAlerta';
import { BotaoMostrarMais, BotaoSecundario, CartaoZona, FAMILIAS, LinhaDeFiltros, PilulaCor, Selo, SeloFamilia } from './componentes/PecasDoDesenho';
import { AvisoQuemVe } from './componentes/PecasDoRegistro';
import { HISTORIA_DO_COORDENADOR, nomeDoCiclo, periodoDoCiclo } from './dados';
import { RAIZ } from './navegacao';
import { municipiosDoCoordenador } from './pedagogica';
import { corMediaPesquisa, corNps, duasCasas, ROTULO_COR } from './regras';
import { useSemaforoDemo } from './SemaforoDemoContext';
import type { CorIndicador, Familia } from './tipos';

const { tons, forte } = VISUAL_SEMAFORO;
const APOIO = { color: VISUAL_SEMAFORO.apoio };
const BORDA = { borderColor: VISUAL_SEMAFORO.borda };
const COR_FORTE: Record<CorIndicador, string> = { verde: forte.verde, amarelo: forte.amarelo, vermelho: forte.vermelho, sem_dado: VISUAL_SEMAFORO.apoio };

/** A caixa cinza do desenho (v3 p08 Z3). */
function CaixaCinza({ children }: { children: string }): JSX.Element {
  return (
    <p className="m-0 mt-3 rounded-lg p-3 text-sm" style={{ background: tons.neutro.fundo, color: tons.neutro.texto }}>
      {children}
    </p>
  );
}

export function ResultadosDosMeusMunicipios(): JSX.Element {
  const { dados, parametrosDaData, observacoes, devolutivas } = useSemaforoDemo();
  const coordenador = coordenadorDaDemonstracao(dados);
  const resultado = resultadoDaPesquisa(dados, coordenador);
  const nomeDe = (id: number): string => {
    const m = dados.municipios.find((x) => x.id === id);
    return m ? nomeDoMunicipio(m) : '';
  };
  // A trimestral que a coordenadora da história já recebeu no Ciclo 3 (só na demonstração; as da sessão vêm depois).
  const daHistoria =
    dados.coordenadores.find((c) => c.id === coordenador)?.nome === HISTORIA_DO_COORDENADOR.coordenador
      ? [{ id: 0, coordenador, ...HISTORIA_DO_COORDENADOR.devolutiva_trimestral }]
      : [];
  // D21 e F-5: as devolutivas da observação de formação (Tela 6) e as trimestrais (Tela 3), da mais nova à mais antiga.
  const recebidas = [
    ...observacoes
      .filter((o) => o.coordenador === coordenador && o.devolutiva.trim() !== '')
      .map((o) => ({ chave: `o${o.id}`, data: o.data, titulo: 'Observação de formação', de: `Gestora pedagógica · ${nomeDe(o.municipio)}`, texto: o.devolutiva })),
    ...[...daHistoria, ...devolutivas]
      .filter((d) => d.coordenador === coordenador)
      .map((d) => ({ chave: `t${d.id}`, data: d.data, titulo: 'Devolutiva trimestral', de: 'Gestora de referência', texto: d.texto })),
  ].sort((a, b) => b.data.localeCompare(a.data) || a.chave.localeCompare(b.chave));

  const itens = resultado?.itens ?? null;
  // O ciclo fechado com as faixas da época (as do fim dele), como na Ficha: a Tela 11 vale do ciclo aberto em diante.
  const pCiclo = parametrosDaData(periodoDoCiclo(resultado?.ciclo ?? dados.ciclo_atual).fim);
  const faixa = pCiclo.faixas.media_pesquisa;
  const tabela =
    itens && resultado ? (
      <table className="w-full border-collapse text-left text-sm">
        <caption className="sr-only">Como meus municípios avaliam, {nomeDoCiclo(resultado.ciclo)}, escala de 1 a 4</caption>
        <thead>
          <tr>
            <th scope="col" className="px-2 py-2">
              Item
            </th>
            <th scope="col" className="px-2 py-2">
              Média (1 a 4)
            </th>
          </tr>
        </thead>
        <tbody>
          {ITENS_DO_RESULTADO.map((rotulo, i) => (
            <tr key={rotulo} className="border-0 border-b border-solid" style={BORDA}>
              <th scope="row" className="px-2 py-2 font-normal">
                {rotulo}
              </th>
              <td className="px-2 py-2">{duasCasas(itens[i]!)}</td>
            </tr>
          ))}
          <tr>
            <th scope="row" className="px-2 py-2 font-normal">
              NPS médio
            </th>
            <td className="px-2 py-2">{resultado.nps === null ? '—' : duasCasas(resultado.nps)}</td>
          </tr>
        </tbody>
      </table>
    ) : undefined;

  return (
    <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
      <CartaoZona
        numero={1}
        titulo="Como meus municípios avaliam"
        ajuda={resultado ? `Resultado agregado do ${nomeDoCiclo(resultado.ciclo)} · escala de 1 a 4` : 'Resultado agregado do ciclo · escala de 1 a 4'}
        {...(tabela && { tabela })}
      >
        {itens && resultado ? (
          <>
            <ul className="m-0 list-none space-y-2 p-0">
              {ITENS_DO_RESULTADO.map((rotulo, i) => {
                const cor = corMediaPesquisa(itens[i]!, pCiclo);
                return (
                  // No celular, a barra tem ao menos 4rem para comparar as médias; o rótulo fica com o resto e quebra.
                  <li
                    key={rotulo}
                    className="grid grid-cols-[minmax(0,1fr)_minmax(4rem,1fr)_3rem] items-center gap-2 text-sm sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)_3rem]"
                  >
                    <span>{rotulo}</span>
                    <span aria-hidden="true" className="h-2.5 rounded-full" style={{ background: tons.neutro.fundo }}>
                      {/* v3 p08 Z3: a barra na escala de 0 a 4 e com a cor da faixa da média da pesquisa. */}
                      <span className="block h-2.5 rounded-full" style={{ width: `${(itens[i]! / 4) * 100}%`, background: COR_FORTE[cor] }} />
                    </span>
                    <span className="text-right font-semibold tabular-nums">
                      {duasCasas(itens[i]!)}
                      {/* A faixa também em texto (WCAG 1.4.1): a barra é só enfeite. */}
                      <span className="sr-only"> de 4, {ROTULO_COR[cor]}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
            {/* Para quem enxerga, a faixa de cada cor das barras (WCAG 1.4.1: a cor não fica sozinha). */}
            <p className="m-0 mt-2 text-sm" style={APOIO}>
              Barras: verde a partir de {duasCasas(faixa.verde)} · amarelo a partir de {duasCasas(faixa.amarelo)} · vermelho abaixo de {duasCasas(faixa.amarelo)}
            </p>
            {/* v3 p08 Z3: o NPS médio numa pílula com a cor da faixa, à direita. */}
            <p className="m-0 mt-3 flex flex-wrap items-center justify-between gap-2">
              <span>
                NPS médio <span style={APOIO}>· {resultado.respostas} respostas no prazo</span>
              </span>
              {resultado.nps !== null && (
                <PilulaCor cor={corNps(resultado.nps, pCiclo)}>{`${ROTULO_COR[corNps(resultado.nps, pCiclo)]} ${duasCasas(resultado.nps)}`}</PilulaCor>
              )}
            </p>
            <CaixaCinza>Sem identificação dos respondentes e sem o registro do momento reservado.</CaixaCinza>
          </>
        ) : (
          // Pergunta 20: com menos de 3 respostas (`MINIMO_DE_RESPOSTAS`), nada aparece, para ninguém adivinhar quem respondeu.
          <CaixaCinza>Ainda não há respostas suficientes para mostrar sem identificar quem respondeu.</CaixaCinza>
        )}
      </CartaoZona>

      <CartaoZona numero={2} titulo="Devolutivas recebidas">
        {recebidas.length === 0 ? (
          <p className="m-0">Nenhuma devolutiva recebida.</p>
        ) : (
          <ul className="m-0 list-none space-y-3 p-0">
            {recebidas.map((d) => (
              <li key={d.chave} className="border-0 border-b border-solid pb-3" style={BORDA}>
                <strong className="block">
                  {d.titulo} · {formatarDia(d.data).slice(0, 5)}
                </strong>
                <span className="block text-sm" style={{ color: tons.neutro.texto }}>
                  {d.de}
                </span>
                <p className="m-0 mt-1">{d.texto}</p>
              </li>
            ))}
          </ul>
        )}
      </CartaoZona>
    </div>
  );
}

/** Quem vê, fora do painel (como nas telas 7.1 e 7.3). */
export function AvisoDoCoordenador(): JSX.Element {
  return (
    <div className="mt-4 print:hidden">
      <AvisoQuemVe tela="ciclo-coordenador" />
    </div>
  );
}

const LINHA = 'border-0 border-b border-solid align-top max-md:block max-md:py-3';
const CELULA = 'px-2 py-2.5 max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-2 max-md:px-0 max-md:py-1';

function NoCelular({ children }: { children: string }): JSX.Element {
  return (
    <span className="font-semibold md:hidden" style={{ color: tons.neutro.texto }}>
      {children}
    </span>
  );
}

export function RegistrosDoCiclo(): JSX.Element {
  const { dados } = useSemaforoDemo();
  const [busca, setBusca] = useSearchParams();
  const coordenador = coordenadorDaDemonstracao(dados);
  const ciclo = cicloDoRelatorio(dados, coordenador) ?? dados.ciclo_atual;
  const todos = useMemo(() => registrosDoCiclo(dados, coordenador, ciclo), [dados, coordenador, ciclo]);
  const municipios = municipiosDoCoordenador(dados, coordenador);
  const municipio = busca.get('municipio') ?? '';
  const familia = busca.get('familia') ?? '';
  const filtrar = (chave: string, valor: string): void =>
    setBusca(
      (b) => {
        const nova = new URLSearchParams(b);
        if (valor === '') nova.delete(chave);
        else nova.set(chave, valor);
        return nova;
      },
      { replace: true },
    );
  const linhas = todos.filter((r) => (municipio === '' || String(r.municipio) === municipio) && (familia === '' || r.familia === familia));
  const { visiveis, lista, mostrarMais } = useAosPoucos<(typeof linhas)[number], HTMLTableSectionElement>(linhas);
  const contagem = useRef<HTMLParagraphElement>(null);
  const nomeDe = (id: number): string => {
    const m = dados.municipios.find((x) => x.id === id);
    return m ? nomeDoMunicipio(m) : '';
  };

  return (
    <CartaoZona titulo={`Registros do ${nomeDoCiclo(ciclo)}`}>
      <p className="m-0 mb-3 print:hidden">
        <Link to={`${RAIZ}/coordenador/relatorio`}>Voltar ao relatório do ciclo</Link>
      </p>
      <LinhaDeFiltros
        filtros={[
          {
            id: 'registros-municipio',
            rotulo: 'Município',
            valor: municipio,
            opcoes: [['', 'Todos'], ...municipios.map((m) => [String(m.id), nomeDoMunicipio(m)] as const)],
            aoMudar: (v) => filtrar('municipio', v),
          },
          {
            id: 'registros-familia',
            rotulo: 'Família',
            valor: familia,
            opcoes: [['', 'Todas'], ...(Object.keys(FAMILIAS) as Familia[]).map((f) => [f, `${f} · ${FAMILIAS[f].nome}`] as const)],
            aoMudar: (v) => filtrar('familia', v),
          },
        ]}
      />
      <p ref={contagem} tabIndex={-1} className="m-0 mt-3 text-sm" style={APOIO} aria-live="polite">
        {linhas.length === 1 ? '1 registro' : `${linhas.length} registros`}
      </p>
      {linhas.length === 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <p className="m-0">{todos.length === 0 ? 'Nenhum registro neste ciclo.' : 'Nenhum registro do ciclo com estes filtros.'}</p>
          {todos.length > 0 && (
            <BotaoSecundario
              onClick={() => {
                // O botão some com o clique: o foco vai para a contagem.
                contagem.current?.focus();
                setBusca({}, { replace: true });
              }}
            >
              Limpar filtros
            </BotaoSecundario>
          )}
        </div>
      )}
      {linhas.length > 0 && (
        <table className="mt-2 w-full border-collapse text-left max-md:block">
          <caption className="sr-only">Registros do {nomeDoCiclo(ciclo)}</caption>
          <thead className="max-md:hidden">
            <tr className="border-0 border-b-2 border-solid" style={BORDA}>
              {['Data', 'Família', 'Ação', 'Município', 'Evidência', 'Resultado'].map((c) => (
                <th key={c} scope="col" className="px-2 py-2">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody ref={lista} className="max-md:block">
            {visiveis.map((r) => (
              <tr key={r.chave} className={LINHA} style={BORDA}>
                <td className={CELULA}>
                  <NoCelular>Data:</NoCelular>
                  {formatarDia(r.data)}
                </td>
                <td className={CELULA}>
                  <NoCelular>Família:</NoCelular>
                  <span className="inline-flex items-center gap-2">
                    <SeloFamilia familia={r.familia} />
                    {/* O nome ao lado da letra, para quem enxerga; o leitor de tela já ouve o nome no selo. */}
                    <span aria-hidden="true">{FAMILIAS[r.familia].nome}</span>
                  </span>
                </td>
                <th scope="row" className={`${CELULA} font-semibold`}>
                  {ACOES_DO_PLANO[r.acao]!.nome}
                </th>
                <td className={CELULA}>
                  <NoCelular>Município:</NoCelular>
                  {nomeDe(r.municipio)}
                </td>
                <td className={CELULA}>
                  <NoCelular>Evidência:</NoCelular>
                  {r.evidencia ? <Selo tom="verde">{r.evidencia}</Selo> : <Selo tom="amarelo">evidência faltando</Selo>}
                </td>
                <td className={CELULA}>
                  <NoCelular>Resultado:</NoCelular>
                  {r.detalhe || '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <BotaoMostrarMais visiveis={visiveis.length} total={linhas.length} aoClicar={mostrarMais} />
    </CartaoZona>
  );
}
