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
import { useMemo, type JSX } from 'react';
import { useSearchParams } from 'react-router';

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
import { nomeDoMunicipio } from './componentes/corEAlerta';
import { CartaoZona, FAMILIAS, LinhaDeFiltros, Selo, SeloFamilia } from './componentes/PecasDoDesenho';
import { AvisoQuemVe } from './componentes/PecasDoRegistro';
import { nomeDoCiclo } from './dados';
import { municipiosDoCoordenador } from './pedagogica';
import { useSemaforoDemo } from './SemaforoDemoContext';
import type { Familia } from './tipos';

const { tons, forte } = VISUAL_SEMAFORO;
const APOIO = { color: VISUAL_SEMAFORO.apoio };
const BORDA = { borderColor: VISUAL_SEMAFORO.borda };
const UMA_CASA = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** A caixa cinza do desenho (v3 p08 Z3). */
function CaixaCinza({ children }: { children: string }): JSX.Element {
  return (
    <p className="m-0 mt-3 rounded-lg p-3 text-sm" style={{ background: tons.neutro.fundo, color: tons.neutro.texto }}>
      {children}
    </p>
  );
}

export function ResultadosDosMeusMunicipios(): JSX.Element {
  const { dados, observacoes, devolutivas } = useSemaforoDemo();
  const coordenador = coordenadorDaDemonstracao(dados);
  const resultado = resultadoDaPesquisa(dados, coordenador);
  const nomeDe = (id: number): string => {
    const m = dados.municipios.find((x) => x.id === id);
    return m ? nomeDoMunicipio(m) : '';
  };
  // D21 e F-5: as devolutivas da observação de formação (Tela 6) e as trimestrais (Tela 3), da mais nova à mais antiga.
  const recebidas = [
    ...observacoes
      .filter((o) => o.coordenador === coordenador && o.devolutiva.trim() !== '')
      .map((o) => ({ chave: `o${o.id}`, data: o.data, titulo: 'Observação de formação', de: `Gestora pedagógica · ${nomeDe(o.municipio)}`, texto: o.devolutiva })),
    ...devolutivas
      .filter((d) => d.coordenador === coordenador)
      .map((d) => ({ chave: `t${d.id}`, data: d.data, titulo: 'Devolutiva trimestral', de: 'Gestora de referência', texto: d.texto })),
  ].sort((a, b) => b.data.localeCompare(a.data) || a.chave.localeCompare(b.chave));

  const itens = resultado?.itens ?? null;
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
              <td className="px-2 py-2">{UMA_CASA.format(itens[i]!)}</td>
            </tr>
          ))}
          <tr>
            <th scope="row" className="px-2 py-2 font-normal">
              NPS médio
            </th>
            <td className="px-2 py-2">{resultado.nps === null ? '—' : UMA_CASA.format(resultado.nps)}</td>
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
              {ITENS_DO_RESULTADO.map((rotulo, i) => (
                <li key={rotulo} className="grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)_2.5rem] items-center gap-2 text-sm">
                  <span>{rotulo}</span>
                  <span aria-hidden="true" className="h-2.5 rounded-full" style={{ background: tons.neutro.fundo }}>
                    <span className="block h-2.5 rounded-full" style={{ width: `${((itens[i]! - 1) / 3) * 100}%`, background: forte.verde }} />
                  </span>
                  <span className="text-right font-semibold tabular-nums">
                    {UMA_CASA.format(itens[i]!)}
                    <span className="sr-only"> de 4</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="m-0 mt-3">
              NPS médio <strong className="text-lg">{resultado.nps === null ? '—' : UMA_CASA.format(resultado.nps)}</strong>{' '}
              <span style={APOIO}>· {resultado.respostas} respostas no prazo</span>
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
  const nomeDe = (id: number): string => {
    const m = dados.municipios.find((x) => x.id === id);
    return m ? nomeDoMunicipio(m) : '';
  };

  return (
    <CartaoZona titulo={`Registros do ${nomeDoCiclo(ciclo)}`}>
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
      <p className="m-0 mt-3 text-sm" style={APOIO} aria-live="polite">
        {linhas.length === 1 ? '1 registro' : `${linhas.length} registros`}
      </p>
      {linhas.length > 0 && (
        <table className="mt-2 w-full border-collapse text-left max-md:block">
          <caption className="sr-only">Registros do {nomeDoCiclo(ciclo)}</caption>
          <thead className="max-md:hidden">
            <tr className="border-0 border-b-2 border-solid" style={BORDA}>
              {['Data', 'Família', 'Ação', 'Município', 'Evidência', 'Presentes'].map((c) => (
                <th key={c} scope="col" className="px-2 py-2">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="max-md:block">
            {linhas.map((r) => (
              <tr key={r.chave} className={LINHA} style={BORDA}>
                <td className={CELULA}>
                  <NoCelular>Data:</NoCelular>
                  {formatarDia(r.data)}
                </td>
                <td className={CELULA}>
                  <NoCelular>Família:</NoCelular>
                  <SeloFamilia familia={r.familia} />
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
                  <NoCelular>Presentes:</NoCelular>
                  {r.detalhe || '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </CartaoZona>
  );
}
