/**
 * Tela 7.1 · Painel do ciclo do coordenador (Interfaces v4, p. 9; especificação de fidelidade, adendo de 03/12, T7.1-01
 * a T7.1-08): onde estou no ciclo (Z1), a prévia do Indicador 3 por município (Z2), as próximas ações do Plano de Ação
 * (Z3), os cartões em etapas (Z4), as pendências (Z5) e o relatório do ciclo "montando sozinho" (Z6). DADOS SIMULADOS.
 *
 * - A porta do coordenador. O formador (D19) entra aqui pelo "Meu ciclo" e vê só as ações e os cartões que conduz
 *   (famílias A e C); sem pendências e sem relatório, que são do coordenador.
 * - Os nomes dos municípios não são link: o coordenador e o formador não abrem a Ficha (D5).
 * - O "Registrar" de cada ação leva à Tela 7.2 com a ação (N49); o "Conferir e enviar" leva à Tela 7.3 e fica
 *   desabilitado até o fim do ciclo, com o motivo em texto (N50). Se o relatório do ciclo que fechou ainda espera o envio
 *   (no prazo, vencido ou reaberto), a Z6 avisa com o prazo e o botão já leva à 7.3.
 * - O professor(a) da rede não tem login na demonstração (D20): a etapa dele aparece como "aguarda professor(a) da
 *   rede", e o coordenador registra a conclusão.
 */
import { useId, useState, type JSX, type ReactNode } from 'react';
import { Link } from 'react-router';

import { formatarDia } from '../ica/componentes/estilos';
import { VISUAL_SEMAFORO } from '../visual';
import {
  cartoesEmAndamento,
  coordenadorDaDemonstracao,
  cicloDoRelatorio,
  diaDoCiclo,
  estadosDasEtapas,
  naoRealizadas,
  nomeDaAcao,
  nomeDoCartao,
  pendencias,
  prazoDaCompilacao,
  previasDoCoordenador,
  proximasAcoes,
  type EstadoDaEtapa,
} from './cicloDoCoordenador';
import { nomeDoMunicipio } from './componentes/corEAlerta';
import { Bolinha, CartaoZona, ComoLerEstaTela, LegendaDasFamilias, PilulaCor, Selo, SeloFamilia, SeloSituacaoAcao } from './componentes/PecasDoDesenho';
import { AvisoQuemVe } from './componentes/PecasDoRegistro';
import { nomeDoCiclo, periodoDoCiclo } from './dados';
import { FAMILIAS_DO_FORMADOR, RAIZ, usePerfil } from './navegacao';
import { parametrosDoRelatorio, prazoDoRelatorioDoCiclo, situacaoDoRelatorio } from './pedagogica';
import { iniciosEmAndamento } from './registroDoCoordenador';
import { corCronograma } from './regras';
import { useSemaforoDemo } from './SemaforoDemoContext';
import type { CartaoEtapas, CorIndicador, ResponsavelEtapa } from './tipos';

const { tons, forte } = VISUAL_SEMAFORO;
const APOIO = { color: VISUAL_SEMAFORO.apoio };

/** "dd/mm". */
const diaMes = (data: string): string => formatarDia(data).slice(0, 5);

/** A ação "prevista para hoje" e a de prazo vencido, como a Z2 e a Z3 escrevem. */
function quando(data: string, hoje: string): string {
  return data === hoje ? 'hoje' : diaMes(data);
}

/** O número e o título da zona, com a ajuda cinza ao lado (as zonas 1 a 4 do desenho não têm cartão em volta). */
function TituloDaZona({ id, numero, ajuda, children }: { id: string; numero: number; ajuda?: ReactNode; children: ReactNode }): JSX.Element {
  return (
    <div className="mb-3 flex flex-wrap items-baseline gap-x-2 gap-y-1">
      <h2 id={id} className="m-0 flex items-start gap-2 text-lg font-bold">
        <Bolinha numero={numero} className="mt-0.5" />
        {children}
      </h2>
      {ajuda && (
        <p className="m-0 text-sm" style={APOIO}>
          {ajuda}
        </p>
      )}
    </div>
  );
}

/** A barra de progresso (Z1 e Z2): enfeite; o número vem escrito ao lado. */
function Barra({ fracao, cor, marca }: { fracao: number; cor: string; marca?: number }): JSX.Element {
  return (
    <div aria-hidden="true" className="relative h-2 w-full rounded-full" style={{ background: tons.neutro.fundo }}>
      <div className="h-2 rounded-full" style={{ width: `${Math.round(Math.min(Math.max(fracao, 0), 1) * 100)}%`, background: cor }} />
      {marca !== undefined && <div className="absolute -top-1 h-4 w-0.5" style={{ left: `${marca * 100}%`, background: '#1f1f1f' }} />}
    </div>
  );
}

const COR_FORTE: Record<CorIndicador, string> = { verde: forte.verde, amarelo: forte.amarelo, vermelho: forte.vermelho, sem_dado: VISUAL_SEMAFORO.apoio };

/** O nome de quem faz a etapa do cartão, como o desenho escreve embaixo do passo. */
const QUEM_FAZ: Record<ResponsavelEtapa, string | null> = { coordenador: null, municipio: null, formador: 'formador', professor_rede: 'prof. da rede' };

/** Os 3 passos de cada família (7.1 Z4). */
const PASSOS: Record<CartaoEtapas['familia'], readonly [string, string, string]> = {
  C: ['Visita', 'Compilação', 'Relatório ao município'],
  D: ['Aplicada', 'Inserção', 'Relatório ao município'],
};

const ESTADO: Record<EstadoDaEtapa, { icone: string; lido: string; fundo: string; borda: string; texto: string }> = {
  feita: { icone: '✓', lido: 'feita', fundo: VISUAL_SEMAFORO.principal, borda: VISUAL_SEMAFORO.principal, texto: '#fff' },
  atual: { icone: '•', lido: 'agora', fundo: tons.amarelo.fundo, borda: '#b37d00', texto: tons.amarelo.texto },
  a_seguir: { icone: '○', lido: 'a seguir', fundo: '#fff', borda: '#8c8c8c', texto: tons.neutro.texto },
};

function CartaoEmEtapas({ cartao, nomeDoMunicipioDoCartao }: { cartao: CartaoEtapas; nomeDoMunicipioDoCartao: string }): JSX.Element {
  const id = useId();
  const estados = estadosDasEtapas(cartao);
  const atual = cartao.etapas.find((e) => e.data === null);
  const visita = cartao.etapas[0].data!;
  // A nota fala da etapa atual: o prazo da 2ª etapa (T7.1-05); na 3ª, o desenho não traz prazo.
  const nota =
    atual?.etapa === 3
      ? 'Relatório ao município a fazer'
      : cartao.familia === 'C'
        ? `Compilação até ${diaMes(prazoDaCompilacao(visita))} (15 dias úteis)`
        : 'Inserção até 20 dias úteis após a consolidação';
  return (
    <section aria-labelledby={id} className="rounded-[10px] border border-solid bg-white p-4" style={{ borderColor: VISUAL_SEMAFORO.borda }}>
      <h3 id={id} className="m-0 flex items-center gap-2 text-base font-bold">
        {/* O espaço separa, no leitor de tela, o "Família C, …:" do título (o gap só afasta na tela). */}
        <SeloFamilia familia={cartao.familia} />{' '}
        {nomeDoCartao(cartao.etapas[0].acao)} · {nomeDoMunicipioDoCartao}
      </h3>
      <ol className="m-0 mt-3 grid list-none grid-cols-3 gap-2 p-0 text-center">
        {cartao.etapas.map((etapa, i) => {
          const e = ESTADO[estados[i]!];
          const quem = QUEM_FAZ[etapa.responsavel];
          return (
            <li key={etapa.etapa} className="flex flex-col items-center gap-1">
              <span
                aria-hidden="true"
                className="inline-flex size-7 items-center justify-center rounded-full border-2 border-solid text-sm font-bold"
                style={{ background: e.fundo, borderColor: e.borda, color: e.texto }}
              >
                {e.icone}
              </span>
              <span className="text-sm" style={{ color: tons.neutro.texto }}>
                {PASSOS[cartao.familia][i]}
                {quem && ` · ${quem}`}
                <span className="sr-only">: {e.lido}</span>
              </span>
            </li>
          );
        })}
      </ol>
      <p className="m-0 mt-2 text-sm" style={{ color: tons.neutro.texto }}>
        {nota}
        {/* D20: o professor(a) da rede não entra no sistema; o coordenador registra a etapa por ele. */}
        {atual?.responsavel === 'professor_rede' && ' · aguarda professor(a) da rede'}
      </p>
    </section>
  );
}

/** "1 feedback aberto", "2 feedbacks abertos". */
const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;

/** Quantas ações a Z3 mostra antes do "+ N ações" (o desenho mostra 5). */
const NO_COMECO = 5;

export default function PainelDoCiclo(): JSX.Element {
  const { dados, parametros, reaberturas, parametrosDaData } = useSemaforoDemo();
  const { perfil } = usePerfil();
  const formador = perfil.chave === 'formador';
  const familias = formador ? FAMILIAS_DO_FORMADOR : undefined;
  const hoje = dados.data_referencia;
  const coordenador = coordenadorDaDemonstracao(dados);
  const nomeDe = (id: number): string => {
    const m = dados.municipios.find((x) => x.id === id);
    return m ? nomeDoMunicipio(m) : '';
  };
  const ciclo = diaDoCiclo(dados.ciclo_atual, hoje);
  const previas = previasDoCoordenador(dados, coordenador, hoje);
  // O município novo, ainda sem plano, começa pela Tela 7.0 (d3 p17: "em município novo, Início no município").
  const emInicio = new Set(formador ? [] : iniciosEmAndamento(dados, { coordenador }).map((i) => i.municipio));
  const acoes = proximasAcoes(dados, coordenador, familias);
  const cartoes = cartoesEmAndamento(dados, coordenador, familias);
  const [todas, setTodas] = useState(false);
  const idLista = useId();
  const idMotivo = useId();
  const idAviso = useId();
  // O relatório do ciclo fechado que ainda espera o envio: as justificativas que faltam (Z5) e o aviso com o prazo (Z6).
  const cicloFechado = cicloDoRelatorio(dados, coordenador);
  const situacaoDoFechado = cicloFechado === null ? null : situacaoDoRelatorio(dados, coordenador, cicloFechado, reaberturas, parametrosDaData);
  const esperaEnvio = situacaoDoFechado === 'nao_enviado' || situacaoDoFechado === 'no_prazo' || situacaoDoFechado === 'reaberto';
  const p = pendencias(dados, coordenador, esperaEnvio && cicloFechado ? naoRealizadas(dados, coordenador, cicloFechado).length : 0);
  const avisoDoFechado =
    esperaEnvio && cicloFechado
      ? situacaoDoFechado === 'reaberto'
        ? { tom: tons.amarelo.texto, texto: `Relatório do ${nomeDoCiclo(cicloFechado)} foi reaberto e aguarda o reenvio` }
        : {
            tom: situacaoDoFechado === 'nao_enviado' ? tons.vermelho.texto : tons.amarelo.texto,
            texto: `Relatório do ${nomeDoCiclo(cicloFechado)} aguarda envio · prazo ${situacaoDoFechado === 'nao_enviado' ? 'vencido em' : 'até'} ${diaMes(prazoDoRelatorioDoCiclo(cicloFechado, parametrosDoRelatorio(cicloFechado, parametrosDaData)))}`,
          }
      : null;
  const previstas = previas.reduce((s, x) => s + x.previa.formacoes_previstas + x.previa.visitas_previstas, 0);
  const registradas = previas.reduce((s, x) => s + x.previa.formacoes_realizadas + x.previa.visitas_realizadas, 0);
  const abre = hoje > ciclo.fim;

  return (
    <div className="space-y-6">
      <section aria-labelledby="ciclo-z1" className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:items-center">
        <div>
          <h2 id="ciclo-z1" className="m-0 flex items-start gap-2 text-[22px] font-bold">
            <Bolinha numero={1} className="mt-1" />
            {nomeDoCiclo(ciclo.ciclo)} · dia {ciclo.dia} de {ciclo.total}
          </h2>
          <p className="m-0 ml-8 text-sm" style={APOIO}>
            {diaMes(ciclo.inicio)} a {diaMes(ciclo.fim)} · hoje, {diaMes(hoje)} · relatório do ciclo até {diaMes(periodoDoCiclo(ciclo.ciclo, parametros).prazo_relatorio)} (
            {parametros.dia_util_do_relatorio}º dia útil após o fim)
          </p>
        </div>
        <div>
          <Barra fracao={ciclo.dia / ciclo.total} cor={forte.verde} marca={0.5} />
          {/* A coluna do meio fica com o que sobra e quebra a linha se não couber: no celular, não cobre "faltam N dias". */}
          <p className="m-0 mt-1 grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-2 text-sm" style={APOIO}>
            <span>início</span>
            <span className="text-center">metade · revisar prévia</span>
            <span className="text-right">faltam {plural(ciclo.faltam, 'dia', 'dias')}</span>
          </p>
        </div>
      </section>

      <section aria-labelledby="ciclo-z2">
        <TituloDaZona id="ciclo-z2" numero={2} ajuda="formações + visitas realizadas ÷ previstas no ciclo">
          Prévia do Indicador 3 · se o ciclo fechasse hoje
        </TituloDaZona>
        <ul className="m-0 grid list-none gap-3 p-0 md:grid-cols-2 xl:grid-cols-3">
          {previas.map(({ municipio, previa }) => {
            const cor = corCronograma(previa.percentual, parametros);
            const total = previa.formacoes_previstas + previa.visitas_previstas;
            const feitas = previa.formacoes_realizadas + previa.visitas_realizadas;
            const proxima = [...previa.faltam].sort((a, b) => (a.reprogramada_para ?? a.data_planejada).localeCompare(b.reprogramada_para ?? b.data_planejada))[0];
            const data = proxima && (proxima.reprogramada_para ?? proxima.data_planejada);
            return (
              <li
                key={municipio.id}
                aria-labelledby={`ciclo-previa-${municipio.id}`}
                className="rounded-[10px] border border-solid bg-white p-4"
                style={{ borderColor: VISUAL_SEMAFORO.borda, borderTop: `4px solid ${COR_FORTE[cor]}` }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 id={`ciclo-previa-${municipio.id}`} className="m-0 text-base font-bold">
                    {nomeDoMunicipio(municipio)}
                  </h3>
                  <PilulaCor cor={cor} />
                </div>
                <p className="m-0 mt-2 flex flex-wrap items-baseline gap-x-2">
                  <strong className="text-[32px] leading-tight">{previa.percentual === null ? '—' : `${Math.round(previa.percentual)}%`}</strong>
                  <span style={APOIO}>{total === 0 ? 'nada previsto no ciclo' : `${feitas} de ${total} realizadas`}</span>
                </p>
                <div className="mt-2">
                  <Barra fracao={total === 0 ? 0 : feitas / total} cor={COR_FORTE[cor]} />
                </div>
                <p className="m-0 mt-2 text-sm" style={{ color: tons.neutro.texto }}>
                  {proxima && data
                    ? `Falta: ${nomeDaAcao(proxima)}${data < hoje ? `, prazo vencido em ${diaMes(data)}` : data === hoje ? ', prevista para hoje' : `, prevista para ${diaMes(data)}`}${previa.faltam.length > 1 ? ` (e mais ${previa.faltam.length - 1})` : ''}`
                    : total === 0 && emInicio.has(municipio.id)
                      ? <>Município novo: comece pelo <Link to={`${RAIZ}/coordenador/inicio/${municipio.id}`}>início no município</Link>.</>
                      : total === 0
                        ? 'Sem formação nem visita prevista neste ciclo.'
                        : 'Nada falta: tudo o que estava previsto no ciclo foi registrado.'}
                </p>
              </li>
            );
          })}
        </ul>
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <section aria-labelledby="ciclo-z3">
          <TituloDaZona id="ciclo-z3" numero={3} ajuda="geradas do Plano de Ação, pela ordem do prazo">
            Próximas ações
          </TituloDaZona>
          {acoes.length === 0 ? (
            <p className="m-0">Nenhuma ação aberta: tudo o que o plano previa até aqui foi registrado.</p>
          ) : (
            <>
              <ul id={idLista} className="m-0 list-none p-0">
                {(todas ? acoes : acoes.slice(0, NO_COMECO)).map((a) => {
                  const nome = nomeDaAcao(a);
                  const municipio = nomeDe(a.municipio);
                  return (
                    <li
                      key={a.id}
                      className="flex flex-wrap items-center gap-x-3 gap-y-2 border-0 border-b border-solid py-3 sm:grid sm:grid-cols-[minmax(0,1fr)_3rem_6rem_auto]"
                      style={{ borderColor: VISUAL_SEMAFORO.borda }}
                    >
                      <span className="flex min-w-0 basis-full items-start gap-2 sm:basis-auto">
                        <SeloFamilia familia={a.familia} />
                        <span className="min-w-0">
                          <strong className="block">{nome}</strong>
                          <span className="block text-sm" style={APOIO}>
                            {municipio}
                          </span>
                        </span>
                      </span>
                      <span className="tabular-nums">
                        <span className="sr-only">Prazo: </span>
                        {quando(a.prazo, hoje)}
                      </span>
                      <span className="sm:text-center">
                        <SeloSituacaoAcao situacao={a.situacao} />
                      </span>
                      <Link
                        to={`${RAIZ}/coordenador/registrar?acao=${a.id}`}
                        className="inline-flex min-h-10 items-center rounded-lg px-4 font-semibold text-white no-underline hover:underline"
                        style={{ background: VISUAL_SEMAFORO.principal }}
                      >
                        Registrar
                        <span className="sr-only">
                          : {nome}, {municipio}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
              {acoes.length > NO_COMECO && (
                <button
                  type="button"
                  className="sem-link mt-2 cursor-pointer border-0 bg-transparent p-0 font-[inherit] underline"
                  aria-expanded={todas}
                  aria-controls={idLista}
                  onClick={() => setTodas((t) => !t)}
                >
                  {todas ? 'Mostrar só as 5 primeiras' : `+ ${plural(acoes.length - NO_COMECO, 'ação', 'ações')}`}
                </button>
              )}
            </>
          )}
        </section>

        <section aria-labelledby="ciclo-z4">
          <TituloDaZona id="ciclo-z4" numero={4}>
            Cartões em etapas
          </TituloDaZona>
          {cartoes.length === 0 ? (
            <p className="m-0">Nenhum cartão em andamento: os acompanhamentos e as avaliações do ciclo já chegaram ao relatório ao município.</p>
          ) : (
            <div className="space-y-3">
              {cartoes.map((k) => (
                <CartaoEmEtapas key={k.id} cartao={k} nomeDoMunicipioDoCartao={nomeDe(k.municipio)} />
              ))}
            </div>
          )}
        </section>
      </div>

      {!formador && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
          <CartaoZona numero={5} titulo="Pendências">
            <p className="m-0 flex flex-wrap gap-2">
              <Selo tom={p.feedbacks > 0 ? 'amarelo' : 'neutro'}>{plural(p.feedbacks, 'feedback aberto', 'feedbacks abertos')}</Selo>
              <Selo tom={p.visitas_atrasadas > 0 ? 'vermelho' : 'neutro'}>{plural(p.visitas_atrasadas, 'visita atrasada', 'visitas atrasadas')}</Selo>
              <Selo tom={p.evidencias > 0 ? 'amarelo' : 'neutro'}>{plural(p.evidencias, 'evidência faltando', 'evidências faltando')}</Selo>
              <Selo tom={p.justificativas > 0 ? 'amarelo' : 'neutro'}>{plural(p.justificativas, 'justificativa', 'justificativas')}</Selo>
            </p>
          </CartaoZona>
          <section
            aria-labelledby="ciclo-z6"
            className="flex flex-wrap items-center gap-4 rounded-[10px] border border-solid p-4"
            style={{ borderColor: VISUAL_SEMAFORO.borda, background: '#f7faf8' }}
          >
            <div className="min-w-0 flex-[1_1_16rem]">
              {/* A bolinha dentro do título, como nas zonas 1 a 5: no celular, não fica sozinha numa linha. */}
              <h2 id="ciclo-z6" className="m-0 flex items-start gap-2 text-lg font-bold">
                <Bolinha numero={6} className="mt-0.5" />
                Relatório do ciclo · montando sozinho
              </h2>
              {/* O relatório do ciclo que fechou e não foi enviado vem primeiro: é o que o coordenador precisa fazer agora. */}
              {avisoDoFechado && (
                <p id={idAviso} className="m-0 ml-8 font-semibold" style={{ color: avisoDoFechado.tom }}>
                  {avisoDoFechado.texto}
                </p>
              )}
              <p id={idMotivo} className="m-0 ml-8 text-sm" style={APOIO}>
                {registradas} de {previstas} formações e visitas previstas já registradas.{' '}
                {abre ? 'Já está aberto para conferência.' : `O relatório do ${nomeDoCiclo(ciclo.ciclo)} abre para conferência em ${diaMes(ciclo.fim)}.`}
              </p>
            </div>
            {abre || avisoDoFechado ? (
              <Link
                to={`${RAIZ}/coordenador/relatorio`}
                // Com o aviso, o leitor de tela ouve de qual ciclo é o relatório que o botão abre.
                aria-describedby={avisoDoFechado ? idAviso : undefined}
                className="inline-flex min-h-10 items-center rounded-lg px-4 font-semibold text-white no-underline hover:underline"
                style={{ background: VISUAL_SEMAFORO.principal }}
              >
                Conferir e enviar
              </Link>
            ) : (
              // Desabilitado, mas focável: o leitor de tela ouve o motivo (N50).
              <button
                type="button"
                aria-disabled="true"
                aria-describedby={idMotivo}
                className="min-h-10 cursor-not-allowed rounded-lg border-0 px-4 font-semibold"
                // Fundo claro e texto escuro (5,66:1): o desenho tem a letra branca sobre o verde-claro (1,3:1), e a regra do
                // dono é AA duro, também no controle inativo.
                style={{ background: tons.neutro.fundo, color: tons.neutro.texto }}
              >
                Conferir e enviar
              </button>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

/** "Como ler esta tela" (i4 p09), a legenda das famílias e o aviso de quem vê, fora do painel. */
export function ComoLerDoCiclo(): JSX.Element {
  // O formador não vê as zonas 5 e 6 (D19): o "Como ler" dele para na 4.
  const { perfil } = usePerfil();
  const itens = [
    {
      titulo: 'Onde estou no ciclo:',
      texto: 'o número do ciclo, o dia de hoje e a data de entrega do relatório. O marco da metade lembra de revisar a prévia.',
    },
    { titulo: 'Prévia do Indicador 3:', texto: 'a cor que cada município teria se o ciclo fechasse hoje, e o que falta para chegar a 90%.' },
    { titulo: 'Próximas ações:', texto: 'as ações do Plano de Ação em ordem de prazo, com a família (A a E) e o botão para registrar.' },
    { titulo: 'Cartões em etapas:', texto: 'acompanhamento de sala e avaliação avançam em três passos; mostra quem precisa agir agora.' },
    { titulo: 'Pendências:', texto: 'feedbacks abertos, atrasos e evidências faltando, em uma linha.' },
    { titulo: 'Relatório do ciclo:', texto: 'vai se montando sozinho com os registros e só abre para conferência no fim do ciclo.' },
  ];
  return (
    <div>
      <ComoLerEstaTela
        itens={perfil.chave === 'formador' ? itens.slice(0, 4) : itens}
        porQue="A antiga Tela 7 mostrava o que entregar. Esta mostra o caminho até o verde: o coordenador vê a prévia do indicador durante o ciclo e consegue reagir antes do Comitê. A planilha de controle deixa de existir."
        extra={<LegendaDasFamilias />}
      />
      <div className="mt-4 print:hidden">
        <AvisoQuemVe tela="ciclo-coordenador" />
      </div>
    </div>
  );
}
