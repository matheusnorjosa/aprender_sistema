/**
 * Tela 7.3 · Relatório do ciclo: conferir e enviar (Interfaces v4, p. 11; especificação de fidelidade, adendo de 03/12,
 * T7.3-01 a T7.3-08). O sistema monta o relatório no último dia do ciclo a partir dos registros do coordenador; ele
 * confere, escreve uma frase por atividade não realizada (com a nova data, que reprograma a ação para o ciclo seguinte,
 * D24) e envia. Depois do envio, só a gestora pedagógica reabre (Tela 6). DADOS SIMULADOS.
 *
 * A tela abre o último ciclo fechado em que o sistema montou o relatório do coordenador da demonstração. Os números de
 * Formações e Visitas levam aos registros do ciclo do município (N56) e o "ver os N registros do ciclo", a todos (N57).
 * Os nomes dos municípios não são link (D5).
 *
 * `RelatorioParaLeitura` é a mesma tela para a gestora pedagógica (`pedagogica/relatorios/:coordenador?ciclo=`), só com
 * os coordenadores que respondem a ela: sem campos, sem envio e sem os links para os registros, que abrem sempre os do
 * coordenador da demonstração.
 */
import { useEffect, useId, useRef, useState, type JSX, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';

import { formatarDia } from '../ica/componentes/estilos';
import { VISUAL_SEMAFORO } from '../visual';
import {
  cicloDoRelatorio,
  coordenadorDaDemonstracao,
  diasUteisParaOPrazo,
  fontesDoResumo,
  frequenciaDoCiclo,
  naoRealizadas,
  registrosDoCiclo,
  relatoriosDoCoordenador,
} from './cicloDoCoordenador';
import { ACOES_DO_PLANO, percentualDe } from './coordenador';
import { nomeDoMunicipio } from './componentes/corEAlerta';
import { Bolinha, BotaoPrincipal, CartaoZona, ComoLerEstaTela, Selo, SeloNeutro } from './componentes/PecasDoDesenho';
import { AvisoQuemVe } from './componentes/PecasDoRegistro';
import { cicloDaData, nomeDoCiclo, periodoDoCiclo } from './dados';
import { RAIZ } from './navegacao';
import { ciclosDoAno, parametrosDoRelatorio, situacaoDoRelatorio } from './pedagogica';
import { corCronograma, ROTULO_COR, somarDias } from './regras';
import { useSemaforoDemo } from './SemaforoDemoContext';
import type { Ciclo, RelatorioCiclo } from './tipos';

const { tons } = VISUAL_SEMAFORO;
const APOIO = { color: VISUAL_SEMAFORO.apoio };
const BORDA = { borderColor: VISUAL_SEMAFORO.borda };

const diaMes = (data: string): string => formatarDia(data).slice(0, 5);
const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;
const porcento = (v: number | null): string => (v === null ? '—' : `${Math.round(v)}%`);
/** O botão inativo com o texto escuro sobre o fundo claro (5,66:1), em vez de transparência (a regra do dono é AA duro). */
const DESABILITADO = { background: tons.neutro.fundo, color: tons.neutro.texto, borderColor: tons.neutro.fundo };

/** "0", "1 leve", "1 reclamação", "1 leve · 2 reclamações". */
function textoOcorrencias({ leves, reclamacoes }: RelatorioCiclo['ocorrencias']): string {
  const partes = [leves > 0 && plural(leves, 'leve', 'leves'), reclamacoes > 0 && plural(reclamacoes, 'reclamação', 'reclamações')].filter(Boolean);
  return partes.length === 0 ? '0' : partes.join(' · ');
}

/** As tabelas do desenho; abaixo de 768 px, uma linha por cartão (como na Tela 11). */
const LINHA = 'border-0 border-b border-solid align-top max-md:block max-md:py-3';
const CELULA = 'px-2 py-2.5 max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-2 max-md:px-0 max-md:py-1';

/** O nome da coluna junto do valor, só no cartão do celular, onde o cabeçalho da tabela some. */
function NoCelular({ children }: { children: ReactNode }): JSX.Element {
  return (
    <span className="font-semibold md:hidden" style={{ color: tons.neutro.texto }}>
      {children}
    </span>
  );
}

/**
 * "previstas / realizadas", com o link para os registros do município e da família (N56). O contexto vai em texto oculto
 * em volta do número: o nome do link contém o que aparece ("2 / 2"), para quem usa comando de voz (WCAG 2.5.3). O
 * "0 / 0" fica em texto: não há registro para abrir. Sem `para` (a leitura da gestora pedagógica), também.
 */
function NumeroComLink({ previstas, realizadas, para, rotulo }: { previstas: number; realizadas: number; para: string | undefined; rotulo: string }): JSX.Element {
  if (para === undefined || (previstas === 0 && realizadas === 0)) return <span>{previstas} / {realizadas}</span>;
  return (
    <Link to={para}>
      <span className="sr-only">{rotulo}, previstas / realizadas:</span> {previstas} / {realizadas}
      <span className="sr-only">; ver os registros</span>
    </Link>
  );
}

export default function RelatorioDoCiclo({ leitura }: { leitura?: { coordenador: number; ciclo: Ciclo } }): JSX.Element {
  const { dados, reaberturas, parametrosDaData, enviarRelatorioDoCiclo } = useSemaforoDemo();
  const hoje = dados.data_referencia;
  const coordenador = leitura?.coordenador ?? coordenadorDaDemonstracao(dados);
  const ciclo = leitura?.ciclo ?? cicloDoRelatorio(dados, coordenador);
  const idConferi = useId();
  const idJustifiquei = useId();
  const idMotivo = useId();
  const [conferi, setConferi] = useState(false);
  const [justifiquei, setJustifiquei] = useState(false);
  const [frases, setFrases] = useState<Record<number, { texto: string; nova: string }>>({});
  const [erros, setErros] = useState<string[]>([]);
  const [enviadoAgora, setEnviadoAgora] = useState(false);
  // Com o envio, o botão e as caixas somem: o foco vai para a confirmação, que o leitor de tela lê (WCAG 2.4.3).
  const refEnviado = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (enviadoAgora) refEnviado.current?.focus();
  }, [enviadoAgora]);

  if (ciclo === null) {
    const { fim } = periodoDoCiclo(dados.ciclo_atual);
    return (
      <p role="note" className="m-0 rounded-[10px] border border-solid p-4" style={{ background: VISUAL_SEMAFORO.caixa, borderColor: VISUAL_SEMAFORO.caixaBorda }}>
        Ainda não há relatório do ciclo para conferir. O do {nomeDoCiclo(dados.ciclo_atual)} abre em {diaMes(fim)}, no fim do ciclo.
      </p>
    );
  }

  const { inicio, fim } = periodoDoCiclo(ciclo);
  // O ciclo fechado com os parâmetros da época (os do fim dele): a Tela 11 vale do ciclo aberto em diante, como na Ficha.
  const pCiclo = parametrosDoRelatorio(ciclo, parametrosDaData);
  const prazo = periodoDoCiclo(ciclo, pCiclo).prazo_relatorio;
  const linhas = relatoriosDoCoordenador(dados, coordenador, ciclo);
  const faltam = naoRealizadas(dados, coordenador, ciclo);
  const registros = registrosDoCiclo(dados, coordenador, ciclo);
  const fontes = fontesDoResumo(registros);
  const situacao = situacaoDoRelatorio(dados, coordenador, ciclo, reaberturas, parametrosDaData);
  const enviado = situacao === 'enviado';
  const enviadoEm = linhas.map((l) => l.relatorio.enviado_em).find((e) => e !== null) ?? null;
  const diasUteis = diasUteisParaOPrazo(prazo, hoje);
  const nomeDe = (id: number): string => {
    const m = dados.municipios.find((x) => x.id === id);
    return m ? nomeDoMunicipio(m) : '';
  };

  const total = linhas.reduce(
    (s, { relatorio: r }) => ({
      formacoes_previstas: s.formacoes_previstas + r.formacoes_previstas,
      formacoes_realizadas: s.formacoes_realizadas + r.formacoes_realizadas,
      visitas_previstas: s.visitas_previstas + r.visitas_previstas,
      visitas_realizadas: s.visitas_realizadas + r.visitas_realizadas,
      avaliacoes: s.avaliacoes + r.avaliacoes,
      leves: s.leves + r.ocorrencias.leves,
      reclamacoes: s.reclamacoes + r.ocorrencias.reclamacoes,
    }),
    { formacoes_previstas: 0, formacoes_realizadas: 0, visitas_previstas: 0, visitas_realizadas: 0, avaliacoes: 0, leves: 0, reclamacoes: 0 },
  );
  const previstasTotal = total.formacoes_previstas + total.visitas_previstas;
  const realizadasTotal = total.formacoes_realizadas + total.visitas_realizadas;

  // A frase já gravada (relatório enviado) ou a que o coordenador está escrevendo.
  const gravada = (acao: number) => linhas.flatMap((l) => l.relatorio.justificativas).find((j) => j.acao_plano === acao);
  const frase = (acao: number): { texto: string; nova: string } => frases[acao] ?? { texto: gravada(acao)?.texto ?? '', nova: gravada(acao)?.nova_data ?? '' };
  const semFrase = faltam.filter((a) => frase(a.id).texto.trim() === '').length;
  // Sem nada a justificar, a 2ª confirmação não tem o que dizer e não aparece (Matheus, 22/12/2026).
  const faltaJustificar = faltam.length > 0 && !justifiquei;
  const pronto = conferi && !faltaJustificar && semFrase === 0;
  const motivo = [!conferi && 'marque "Conferi os números com os meus registros"', faltaJustificar && 'marque "Justifiquei tudo o que não foi realizado"', semFrase > 0 && `escreva ${plural(semFrase, 'justificativa', 'justificativas')}`].filter(Boolean) as string[];

  const enviar = (): void => {
    if (!pronto) return;
    const resultado = enviarRelatorioDoCiclo(
      coordenador,
      ciclo,
      faltam.map((a) => ({ acao_plano: a.id, texto: frase(a.id).texto, nova_data: frase(a.id).nova || null })),
    );
    setErros(resultado);
    if (resultado.length === 0) setEnviadoAgora(true);
  };

  const registrosDe = (municipio: number, familia: 'A' | 'C'): string | undefined =>
    leitura ? undefined : `${RAIZ}/coordenador/registros?municipio=${municipio}&familia=${familia}`;

  return (
    <div className="space-y-6">
      <section aria-labelledby="rel-z1" className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div>
          <h2 id="rel-z1" className="m-0 flex items-start gap-2 text-[22px] font-bold">
            <Bolinha numero={1} className="mt-1" />
            Relatório do {nomeDoCiclo(ciclo)}
            {leitura && ` · ${dados.coordenadores.find((c) => c.id === coordenador)?.nome ?? ''}`}
          </h2>
          <p className="m-0 ml-8 text-sm" style={APOIO}>
            {diaMes(inicio)} a {diaMes(fim)} · montado automaticamente a partir de {plural(registros.length, 'registro', 'registros')}
          </p>
        </div>
        <p className="m-0 flex flex-wrap gap-2">
          {enviado ? (
            <Selo tom="verde">enviado{enviadoEm && ` em ${diaMes(enviadoEm)}`}</Selo>
          ) : (
            <>
              {diasUteis === null ? (
                <Selo tom="vermelho">Enviar até {diaMes(prazo)} · prazo vencido</Selo>
              ) : (
                <Selo tom="amarelo">
                  Enviar até {diaMes(prazo)} · {diasUteis === 0 ? 'vence hoje' : `faltam ${plural(diasUteis, 'dia útil', 'dias úteis')}`}
                </Selo>
              )}
              {situacao === 'reaberto' ? <Selo tom="amarelo">reaberto</Selo> : <SeloNeutro>Rascunho do sistema</SeloNeutro>}
            </>
          )}
        </p>
      </section>

      <section aria-labelledby="rel-z2">
        <div className="mb-3 flex flex-wrap items-baseline gap-x-2">
          <h2 id="rel-z2" className="m-0 flex items-start gap-2 text-lg font-bold">
            <Bolinha numero={2} className="mt-0.5" />
            Resumo por município
          </h2>
          <p className="m-0 text-sm" style={APOIO}>
            previstas / realizadas{!leitura && ' · clique em um número para ver os registros'}
          </p>
        </div>
        <table className="w-full border-collapse text-left max-md:block">
          <caption className="sr-only">Resumo por município do {nomeDoCiclo(ciclo)}: formações e visitas previstas / realizadas</caption>
          <thead className="max-md:hidden">
            <tr className="border-0 border-b-2 border-solid" style={BORDA}>
              {['Município', 'Formações', 'Visitas', 'Frequência', 'Avaliações aplicadas', 'Ocorrências', 'Indicador 3'].map((c) => (
                <th key={c} scope="col" className="px-2 py-2">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="max-md:block">
            {linhas.map(({ municipio, relatorio: r }) => {
              const i3 = percentualDe(r);
              const cor = corCronograma(i3, pCiclo);
              return (
                <tr key={municipio.id} className={LINHA} style={BORDA}>
                  <th scope="row" className="px-2 py-2.5 font-semibold max-md:block max-md:px-0">
                    {nomeDoMunicipio(municipio)}
                  </th>
                  <td className={CELULA}>
                    <NoCelular>Formações:</NoCelular>
                    <NumeroComLink previstas={r.formacoes_previstas} realizadas={r.formacoes_realizadas} para={registrosDe(municipio.id, 'A')} rotulo="Formações" />
                  </td>
                  <td className={CELULA}>
                    <NoCelular>Visitas:</NoCelular>
                    <NumeroComLink previstas={r.visitas_previstas} realizadas={r.visitas_realizadas} para={registrosDe(municipio.id, 'C')} rotulo="Visitas" />
                  </td>
                  <td className={CELULA}>
                    <NoCelular>Frequência:</NoCelular>
                    {porcento(r.frequencia)}
                  </td>
                  <td className={CELULA}>
                    <NoCelular>Avaliações aplicadas:</NoCelular>
                    {r.avaliacoes}
                  </td>
                  <td className={CELULA}>
                    <NoCelular>Ocorrências:</NoCelular>
                    {textoOcorrencias(r.ocorrencias)}
                  </td>
                  <td className={CELULA}>
                    <NoCelular>Indicador 3:</NoCelular>
                    {/* O selo numa linha só (i4 p11): a 768 px, quebrava em "100% ·" e "Verde". */}
                    <span className="whitespace-nowrap">
                      <Selo tom={cor === 'sem_dado' ? 'neutro' : cor}>
                        {porcento(i3)} · {ROTULO_COR[cor]}
                      </Selo>
                    </span>
                  </td>
                </tr>
              );
            })}
            <tr className={`${LINHA} font-bold`} style={BORDA}>
              <th scope="row" className="px-2 py-2.5 max-md:block max-md:px-0">
                Total
              </th>
              <td className={CELULA}>
                <NoCelular>Formações:</NoCelular>
                {total.formacoes_previstas} / {total.formacoes_realizadas}
              </td>
              <td className={CELULA}>
                <NoCelular>Visitas:</NoCelular>
                {total.visitas_previstas} / {total.visitas_realizadas}
              </td>
              <td className={CELULA}>
                <NoCelular>Frequência:</NoCelular>
                {porcento(frequenciaDoCiclo(dados, coordenador, ciclo))}
              </td>
              <td className={CELULA}>
                <NoCelular>Avaliações aplicadas:</NoCelular>
                {total.avaliacoes}
              </td>
              <td className={CELULA}>
                <NoCelular>Ocorrências:</NoCelular>
                {total.leves + total.reclamacoes}
              </td>
              <td className={CELULA}>
                <NoCelular>Indicador 3:</NoCelular>
                {realizadasTotal} de {previstasTotal}
              </td>
            </tr>
          </tbody>
        </table>
      </section>

      <div className="grid gap-6 lg:items-start lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        {/* As 4 zonas na grade, na ordem 3, 4, 5, 6 (celular e leitor de tela); na tela larga, 3 e 5 na 1ª linha e 4 e 6 na
        2ª, com o topo alinhado (i4 p11). */}
        <CartaoZona numero={3} className="lg:col-start-1 lg:row-start-1" titulo="Não realizado: uma frase por atividade" destaque="ambar" fundo="#fffaf0">
          {faltam.length === 0 ? (
            <p className="m-0">Nada a justificar: tudo o que estava previsto no ciclo foi realizado.</p>
          ) : (
            <ul className="m-0 list-none space-y-4 p-0">
              {faltam.map((a) => {
                const f = frase(a.id);
                const idTexto = `rel-just-${a.id}`;
                const idNova = `rel-nova-${a.id}`;
                const idCiclo = `rel-nova-ciclo-${a.id}`;
                // O cabeçalho do item (município, ação e prazo) descreve os dois campos: com várias atividades, cada
                // "Justificativa" diz de qual é (WCAG 1.3.1 e 2.4.6).
                const idAcao = `rel-acao-${a.id}`;
                const dataValida = /^\d{4}-\d{2}-\d{2}$/.test(f.nova);
                const antesDeHoje = !enviado && dataValida && f.nova < hoje;
                const mudar = (parte: Partial<typeof f>): void => setFrases((x) => ({ ...x, [a.id]: { ...f, ...parte } }));
                return (
                  <li key={a.id}>
                    <p id={idAcao} className="m-0 flex flex-wrap items-center gap-2">
                      <Selo tom="vermelho">{nomeDe(a.municipio)}</Selo>
                      <strong>{ACOES_DO_PLANO[a.acao]!.nome}</strong>
                      <span style={APOIO}>prazo {diaMes(a.prazo)}</span>
                    </p>
                    {leitura ? (
                      <>
                        <p className="m-0 mt-2">{f.texto || 'Sem justificativa registrada.'}</p>
                        {f.nova && <p className="m-0 mt-1 text-sm">Nova data: {formatarDia(f.nova)}</p>}
                      </>
                    ) : (
                      <>
                        <label htmlFor={idTexto} className="mt-2 block font-semibold">
                          Justificativa <span aria-hidden="true">*</span>
                        </label>
                        <input
                          id={idTexto}
                          required
                          aria-required="true"
                          readOnly={enviado}
                          aria-describedby={idAcao}
                          className="mt-1 min-h-10 w-full rounded-md border border-solid border-[#8c8c8c] bg-white px-3"
                          placeholder={`motivo da ${a.familia === 'C' ? 'visita' : 'formação'} não realizada`}
                          value={f.texto}
                          onChange={(e) => mudar({ texto: e.target.value })}
                        />
                        <label htmlFor={idNova} className="mt-2 block font-semibold">
                          Nova data (reprogramação)
                        </label>
                        <input
                          id={idNova}
                          type="date"
                          // A nova data vem depois do fim do ciclo e não antes de hoje: a ação não nasce atrasada.
                          min={hoje > fim ? hoje : somarDias(fim, 1)}
                          readOnly={enviado}
                          aria-describedby={`${idAcao} ${idCiclo}`}
                          aria-invalid={antesDeHoje ? true : undefined}
                          className="mt-1 min-h-10 w-full rounded-md border border-solid border-[#8c8c8c] bg-white px-3"
                          value={f.nova}
                          onChange={(e) => mudar({ nova: e.target.value })}
                        />
                        {antesDeHoje ? (
                          // O erro é anunciado quando aparece, sem sair do campo.
                          <p id={idCiclo} role="alert" className="m-0 mt-1 text-sm" style={{ color: tons.vermelho.texto }}>
                            A nova data não pode ser antes de hoje ({formatarDia(hoje)}).
                          </p>
                        ) : (
                          <p id={idCiclo} className="m-0 mt-1 text-sm" style={APOIO}>
                            {dataValida && f.nova > fim
                              ? `${formatarDia(f.nova)} · entra no ${nomeDoCiclo(cicloDaData(f.nova)).replace(/ · \d+$/, '')}`
                              : 'A nova data entra no ciclo dela; neste ciclo, a atividade conta como não realizada.'}
                          </p>
                        )}
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </CartaoZona>

        <CartaoZona numero={4} className="lg:col-start-1 lg:row-start-2" titulo="De onde vêm os números">
          {fontes.length === 0 ? (
            <p className="m-0">Nenhuma formação nem visita registrada no ciclo.</p>
          ) : (
            <ul className="m-0 list-none p-0">
              {fontes.map((f) => (
                // Uma linha só a partir de 768 px, como no desenho: a origem à esquerda e o selo com os presentes à direita.
                <li key={f.chave} className="flex flex-wrap items-center justify-between gap-2 border-0 border-b border-solid py-2 md:grid md:grid-cols-[minmax(0,1fr)_auto]" style={BORDA}>
                  <span>
                    {ACOES_DO_PLANO[f.acao]!.nome.split(' · ')[0]} · {nomeDe(f.municipio)} · {diaMes(f.data)}
                  </span>
                  <span className="flex flex-wrap items-center gap-2 md:shrink-0 md:flex-nowrap md:whitespace-nowrap">
                    {f.evidencia ? <Selo tom="verde">{f.evidencia}</Selo> : <Selo tom="amarelo">evidência faltando</Selo>}
                    {f.detalhe}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {!leitura && (
            <p className="m-0 mt-3">
              <Link to={`${RAIZ}/coordenador/registros`}>ver os {plural(registros.length, 'registro', 'registros')} do ciclo</Link>
            </p>
          )}
        </CartaoZona>

        <CartaoZona numero={5} className="lg:col-start-2 lg:row-start-1" titulo={leitura ? 'Situação do envio' : 'Conferir e enviar'} destaque="verde">
          {enviado ? (
            <p ref={refEnviado} tabIndex={-1} className="m-0">
              Relatório enviado{enviadoEm && ` em ${formatarDia(enviadoEm)}`}.
            </p>
          ) : leitura ? (
            <p className="m-0">
              {situacao === 'reaberto' ? 'Relatório reaberto: aguarda o reenvio do coordenador.' : 'O coordenador ainda não enviou este relatório.'}
            </p>
          ) : (
            <>
              <p className="m-0 flex items-start gap-2">
                <input id={idConferi} type="checkbox" className="mt-1 size-4" checked={conferi} onChange={(e) => setConferi(e.target.checked)} />
                <label htmlFor={idConferi}>Conferi os números com os meus registros</label>
              </p>
              {faltam.length > 0 && (
                <p className="m-0 mt-2 flex items-start gap-2">
                  <input id={idJustifiquei} type="checkbox" className="mt-1 size-4" checked={justifiquei} onChange={(e) => setJustifiquei(e.target.checked)} />
                  <label htmlFor={idJustifiquei}>Justifiquei tudo o que não foi realizado</label>
                </p>
              )}
              <div className="mt-3">
                <BotaoPrincipal block aria-disabled={!pronto} aria-describedby={pronto ? undefined : idMotivo} onClick={enviar} style={pronto ? undefined : DESABILITADO}>
                  Enviar relatório do ciclo
                </BotaoPrincipal>
              </div>
              {!pronto && (
                <p id={idMotivo} className="m-0 mt-2 text-sm" style={{ color: tons.neutro.texto }}>
                  Para enviar, {motivo.join('; ')}.
                </p>
              )}
              {erros.length > 0 && (
                <ul role="alert" className="m-0 mt-2 pl-5 text-sm" style={{ color: tons.vermelho.texto }}>
                  {erros.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              )}
            </>
          )}
          <p className="m-0 mt-3 text-sm" style={APOIO}>
            Depois do envio, só a gestora pedagógica reabre (fica registrado na auditoria).
          </p>
        </CartaoZona>

        <CartaoZona numero={6} className="lg:col-start-2 lg:row-start-2" titulo="O que acontece depois" fundo="#f7faf8">
          <ul className="m-0 list-none space-y-2 p-0">
            {[
              'O relatório entra na consolidação do ciclo.',
              'A gestora de referência pode confirmar ou corrigir o cronograma na escuta; vale o confirmado.',
              'O Indicador 3 vai para o Comitê, junto com os outros quatro indicadores.',
            ].map((t) => (
              <li key={t} className="flex items-start gap-2">
                <span aria-hidden="true" className="mt-1.5 inline-block size-2.5 shrink-0 rounded-full" style={{ background: VISUAL_SEMAFORO.principal }} />
                {t}
              </li>
            ))}
          </ul>
        </CartaoZona>
      </div>
    </div>
  );
}

/**
 * O relatório de um coordenador, só para leitura. O endereço com um coordenador que não responde a ela, um ciclo que não
 * existe ou sem relatório montado não abre nada.
 */
export function RelatorioParaLeitura(): JSX.Element {
  const { dados, coordenadoresDaPedagogica } = useSemaforoDemo();
  const { coordenador: id } = useParams();
  const [busca] = useSearchParams();
  const coordenador = coordenadoresDaPedagogica.find((c) => String(c.id) === id);
  const ciclo = ciclosDoAno(dados).find((c) => c === busca.get('ciclo'));
  const aberto = ciclo !== undefined && dados.data_referencia <= periodoDoCiclo(ciclo).fim;
  return (
    <>
      <p className="m-0 mb-4 print:hidden">
        <Link to={`${RAIZ}/pedagogica/relatorios`}>Voltar aos relatórios</Link>
      </p>
      {coordenador && ciclo && !aberto && relatoriosDoCoordenador(dados, coordenador.id, ciclo).length > 0 ? (
        <RelatorioDoCiclo leitura={{ coordenador: coordenador.id, ciclo }} />
      ) : (
        <p role="note" className="m-0 rounded-[10px] border border-solid p-4" style={{ background: VISUAL_SEMAFORO.caixa, borderColor: VISUAL_SEMAFORO.caixaBorda }}>
          {coordenador && ciclo && aberto
            ? `O relatório do ${nomeDoCiclo(ciclo)} é montado no fim do ciclo, em ${diaMes(periodoDoCiclo(ciclo).fim)}.`
            : 'Não há relatório para mostrar neste endereço. Escolha um coordenador na lista de relatórios.'}
        </p>
      )}
    </>
  );
}

/** "Como ler esta tela" (i4 p11), a legenda das famílias e o aviso de quem vê, fora do painel. */
export function ComoLerDoRelatorio(): JSX.Element {
  const { parametros } = useSemaforoDemo();
  return (
    <div>
      <ComoLerEstaTela
        itens={[
          {
            titulo: 'Qual relatório:',
            texto: `o ciclo, o período, quantos registros o compõem e o prazo de envio (${parametros.dia_util_do_relatorio}º dia útil após o fim do ciclo).`,
          },
          {
            titulo: 'Resumo por município:',
            texto: 'formações e visitas previstas e realizadas, frequência, avaliações, ocorrências e o Indicador 3 já calculado.',
          },
          {
            titulo: 'Não realizado:',
            texto: 'a única escrita do fim do ciclo: uma frase de justificativa e a nova data, que já entra no ciclo seguinte.',
          },
          { titulo: 'Origem dos números:', texto: 'cada número abre os registros e as evidências que o sustentam.' },
          { titulo: 'Conferir e enviar:', texto: 'a confirmação dos números, a das justificativas (quando há algo a justificar) e um botão. Depois do envio, só a gestora pedagógica reabre.' },
          { titulo: 'O que acontece depois:', texto: 'o caminho do relatório até o Comitê, para o coordenador saber para que serve.' },
        ]}
        porQue="O relatório deixa de ser um documento a escrever e vira uma conferência de 10 minutos, quatro vezes por ano. O coordenador só escreve sobre o que não aconteceu."
      />
      <div className="mt-4 print:hidden">
        <AvisoQuemVe tela="ciclo-coordenador" />
      </div>
    </div>
  );
}
