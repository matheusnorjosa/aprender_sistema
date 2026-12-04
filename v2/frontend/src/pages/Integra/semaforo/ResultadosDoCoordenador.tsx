/**
 * "Resultados dos meus municípios" (`coordenador/resultados`; X-05 do adendo de 03/12): sem desenho no PDF de telas
 * (i4), montada com a forma da antiga v3 p08 Z3 e Z4 e só com as peças do desenho.
 *
 * - "Como meus municípios avaliam": as seis barras com os rótulos exatos, o NPS médio e a caixa "Sem identificação dos
 *   respondentes e sem o registro do momento reservado.". Só aparece com 3 respostas ou mais (plano, pergunta 20):
 *   com menos, ninguém pode adivinhar quem respondeu. É o último ciclo fechado, juntando os municípios do coordenador.
 * - "Devolutivas recebidas" (D21, aprovada pelo dono em 03/12): as observações de formação da gestora pedagógica e a
 *   devolutiva trimestral da gestora de referência (F-5, D8), aqui mesmo, sem tela própria de leitura.
 */
import type { JSX } from 'react';

import { formatarDia } from '../ica/componentes/estilos';
import { VISUAL_SEMAFORO } from '../visual';
import { nomeDoCiclo } from './calendario';
import { coordenadorDaDemonstracao, municipiosDoCoordenador } from './cicloDoCoordenador';
import { nomeDoMunicipio } from './componentes/corEAlerta';
import { CartaoZona, Selo } from './componentes/PecasDoDesenho';
import { corMediaPesquisa, corNps, duasCasas, mediaNps } from './regras';
import { useSemaforoDemo } from './SemaforoDemoContext';
import type { CorIndicador } from './tipos';

/** Os seis itens da pesquisa, na ordem e com o texto da antiga v3 p08 Z3. */
export const ITENS_DA_AVALIACAO = [
  'Cumprimento do cronograma',
  'Qualidade das formações',
  'Presença e comunicação',
  'Apoio nas avaliações',
  'Uso das coleções',
  'Avanço nas aprendizagens',
] as const;

/** Plano, pergunta 20: com menos de 3 respostas, o agregado não aparece. */
export const MINIMO_DE_RESPOSTAS = 3;

const COR_FORTE: Record<CorIndicador, string> = { verde: '#2aac55', amarelo: '#e3a008', vermelho: VISUAL_SEMAFORO.bolinhaVermelha, sem_dado: '#8c8c8c' };
const TOM: Record<CorIndicador, 'verde' | 'amarelo' | 'vermelho' | 'neutro'> = { verde: 'verde', amarelo: 'amarelo', vermelho: 'vermelho', sem_dado: 'neutro' };

function CaixaCinza({ children }: { children: string }): JSX.Element {
  return (
    <p className="m-0 mt-3 rounded-lg p-3 text-sm" style={{ background: VISUAL_SEMAFORO.fundo, color: VISUAL_SEMAFORO.tons.neutro.texto }}>
      {children}
    </p>
  );
}

export default function ResultadosDoCoordenador(): JSX.Element {
  const { dados, parametros, devolutivas } = useSemaforoDemo();
  const coordenador = coordenadorDaDemonstracao(dados);
  const meus = new Set(municipiosDoCoordenador(dados, coordenador).map((m) => m.id));
  // O último ciclo fechado: o do ciclo em andamento ainda está recebendo respostas.
  const ciclo = dados.ciclos.at(-2) ?? dados.ciclo_atual;
  const respostas = dados.respostas.filter((r) => meus.has(r.municipio) && r.ciclo === ciclo && r.no_prazo);
  const suficiente = respostas.length >= MINIMO_DE_RESPOSTAS;
  const nps = mediaNps(respostas);

  const nomeDe = (id: number): string => {
    const m = dados.municipios.find((x) => x.id === id);
    return m ? nomeDoMunicipio(m) : '';
  };
  const devolutivasRecebidas = [
    ...dados.tarefas
      .filter((t) => meus.has(t.municipio) && t.chave === 'observacao_formacao' && t.concluida_em !== null)
      .map((t) => ({
        chave: `o${t.id}`,
        data: t.concluida_em ?? '',
        titulo: 'Observação de formação',
        autor: `${nomeDe(t.municipio)} · Gestora pedagógica · pontos fortes e aspectos a melhorar`,
        texto: null as string | null,
      })),
    ...devolutivas
      .filter((d) => d.coordenador === coordenador)
      .map((d) => ({ chave: `d${d.id}`, data: d.data, titulo: 'Devolutiva trimestral', autor: 'Gestora de referência', texto: d.texto })),
  ].sort((a, b) => b.data.localeCompare(a.data));

  return (
    <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
      <CartaoZona numero={1} titulo="Como meus municípios avaliam">
        <p className="m-0 text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
          Resultado agregado do {nomeDoCiclo(ciclo)} · escala de 1 a 4
        </p>
        {suficiente ? (
          <>
            <ul role="list" className="m-0 mt-3 grid list-none gap-2 p-0">
              {ITENS_DA_AVALIACAO.map((rotulo, i) => {
                const valor = respostas.reduce((s, r) => s + (r.itens[i] ?? 0), 0) / respostas.length;
                const cor = corMediaPesquisa(valor, parametros);
                return (
                  <li key={rotulo} className="grid grid-cols-[minmax(0,1fr)_minmax(4rem,8rem)_3rem] items-center gap-3">
                    <span>{rotulo}</span>
                    <span aria-hidden="true" className="h-2 rounded-full" style={{ background: VISUAL_SEMAFORO.tons.neutro.fundo }}>
                      <span className="block h-2 rounded-full" style={{ width: `${(valor / 4) * 100}%`, background: COR_FORTE[cor] }} />
                    </span>
                    <span className="text-right font-semibold tabular-nums">{duasCasas(valor)}</span>
                  </li>
                );
              })}
            </ul>
            <p className="m-0 mt-3 flex items-center justify-between gap-2 border-0 border-t border-solid pt-3" style={{ borderColor: VISUAL_SEMAFORO.borda }}>
              <span>NPS médio</span>
              {nps === null ? <Selo tom="neutro">— Sem dado</Selo> : <Selo tom={TOM[corNps(nps, parametros)]}>{duasCasas(nps)}</Selo>}
            </p>
            <CaixaCinza>Sem identificação dos respondentes e sem o registro do momento reservado.</CaixaCinza>
          </>
        ) : (
          <CaixaCinza>Ainda não há respostas suficientes para mostrar sem identificar quem respondeu</CaixaCinza>
        )}
      </CartaoZona>

      <CartaoZona numero={2} titulo="Devolutivas recebidas">
        {devolutivasRecebidas.length === 0 ? (
          <p className="m-0">Nenhuma devolutiva recebida.</p>
        ) : (
          <ul role="list" className="m-0 list-none p-0">
            {devolutivasRecebidas.map((d) => (
              <li key={d.chave} className="border-0 border-b border-solid py-2 last:border-b-0" style={{ borderColor: VISUAL_SEMAFORO.borda }}>
                <strong className="block">
                  {d.titulo} · {formatarDia(d.data).slice(0, 5)}
                </strong>
                <span className="block" style={{ color: VISUAL_SEMAFORO.apoio }}>
                  {d.autor}
                </span>
                {d.texto && <span className="mt-1 block">{d.texto}</span>}
              </li>
            ))}
          </ul>
        )}
      </CartaoZona>
    </div>
  );
}
