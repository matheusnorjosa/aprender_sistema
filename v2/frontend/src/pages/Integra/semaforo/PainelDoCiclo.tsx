/**
 * Tela 7.1 · Painel do ciclo do coordenador (Interfaces v4, i4 p09; adendo de 03/12 da especificação de fidelidade,
 * T7.1-01 a T7.1-08), a porta do coordenador: onde ele está no ciclo, a prévia do Indicador 3 de cada município, as
 * próximas ações do Plano de Ação, os cartões em etapas, as pendências e o relatório do ciclo que se monta sozinho.
 *
 * Os números saem dos registros do dia (motor1, `coordenador.ts`): nada é digitado aqui. Os nomes dos municípios não
 * são link (D5). O formador (D19) vê a mesma tela recortada no que ele conduz (`ACOES_DO_FORMADOR` e os cartões C), sem
 * as pendências e sem o relatório, que são do coordenador. Na demonstração, a faixa mostra a tela no dia do desenho
 * (`useDadosDoDia`).
 */
import { useId, type JSX, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Button } from 'antd';

import { formatarDia } from '../ica/componentes/estilos';
import { VISUAL_SEMAFORO } from '../visual';
import { nomeDoCiclo, periodoDoCiclo } from './calendario';
import {
  ACOES_DO_FORMADOR,
  cartoesEmAndamento,
  coordenadorDaDemonstracao,
  diaDoCiclo,
  FAMILIAS_DO_FORMADOR,
  municipiosDoCoordenador,
  nomeCurto,
  nomeNaLista,
  pendencias,
  prazoDaAcao,
  proximasAcoes,
  relatorioGravado,
  textoPercentual,
  type CartaoEmAndamento,
} from './cicloDoCoordenador';
import { diaNoCiclo, previaDoIndicador3, type PreviaDoIndicador3 } from './coordenador';
import type { DadosSemaforo } from './dados';
import { useDadosDoDia } from './diaDoDesenho';
import { somarDiasUteisComFeriados } from './feriados';
import { Bolinha, ComoLerEstaTela, PilulaCor, Selo } from './componentes/PecasDoDesenho';
import {
  EtapasDoCartao,
  LegendaFamilias,
  SeloFamilia,
  SeloSituacaoDaAcao,
  type EstadoDaEtapa,
} from './componentes/PecasDoCoordenador';
import { RAIZ, usePerfil } from './navegacao';
import { corCronograma } from './regras';
import { useSemaforoDemo } from './SemaforoDemoContext';
import type { CorIndicador, Ciclo } from './tipos';
import { nomeDoMunicipio } from './componentes/corEAlerta';

const { tons } = VISUAL_SEMAFORO;
const diaMes = (data: string): string => formatarDia(data).slice(0, 5);
/** As cores fortes do desenho na barra e na borda de cima do cartão: o número vem escrito ao lado (4.1). */
const COR_FORTE: Record<CorIndicador, string> = { verde: '#2aac55', amarelo: '#e3a008', vermelho: VISUAL_SEMAFORO.bolinhaVermelha, sem_dado: '#8c8c8c' };

/**
 * Uma zona do painel sem cartão em volta (Z1 a Z4 do desenho): a bolinha e o título em h2 e, ao lado, fora do nome do
 * título, a ajuda cinza.
 */
function Zona({ numero, titulo, ajuda, children }: { numero: number; titulo: string; ajuda?: string; children: ReactNode }): JSX.Element {
  const id = useId();
  return (
    <section aria-labelledby={id} className="min-w-0">
      <div className="mb-3 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <h2 id={id} className="m-0 flex items-baseline gap-2 text-lg font-bold">
          <Bolinha numero={numero} />
          <span>{titulo}</span>
        </h2>
        {ajuda && (
          <span className="text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
            {ajuda}
          </span>
        )}
      </div>
      {children}
    </section>
  );
}

/** Uma barra de progresso desenhada; o valor vem sempre escrito ao lado (4.1), então a barra fica fora do nome lido. */
function Barra({ fracao, cor, marca }: { fracao: number; cor: string; marca?: number }): JSX.Element {
  return (
    <div aria-hidden="true" className="relative h-2 rounded-full" style={{ background: tons.neutro.fundo }}>
      <div className="h-2 rounded-full" style={{ width: `${Math.min(100, Math.max(0, fracao * 100))}%`, background: cor }} />
      {marca !== undefined && <div className="absolute -top-1 h-4 w-0.5" style={{ left: `${marca * 100}%`, background: '#1f1f1f' }} />}
    </div>
  );
}

/** T7.1-02: "Ciclo N · AAAA · dia D de 75", as datas, o prazo do relatório e a barra com as 3 marcas. */
function OndeEstou({ ciclo, hoje }: { ciclo: Ciclo; hoje: string }): JSX.Element {
  const { parametros } = useSemaforoDemo();
  const { inicio, fim, prazo_relatorio } = periodoDoCiclo(ciclo, parametros);
  const { dia, total, faltam } = diaDoCiclo(ciclo, hoje);
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-center">
      <div className="flex gap-2">
        <Bolinha numero={1} />
        <div className="min-w-0">
          <h2 id={id} className="m-0 text-[22px] font-bold leading-tight">
            {nomeDoCiclo(ciclo)} · dia {dia} de {total}
          </h2>
          <p className="m-0 text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
            {diaMes(inicio)} a {diaMes(fim)} · hoje, {diaMes(hoje)} · relatório do ciclo até {diaMes(prazo_relatorio)} ({parametros.dia_util_do_relatorio}º dia útil após o
            fim)
          </p>
        </div>
      </div>
      <div>
        <Barra fracao={dia / total} cor="#2aac55" marca={0.5} />
        {/* Três colunas iguais: o rótulo do meio fica embaixo da marca de 50%, qualquer que seja a largura das pontas. */}
        <p className="m-0 mt-1 grid grid-cols-3 gap-2 text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
          <span>início</span>
          <span className="text-center">metade · revisar prévia</span>
          <span className="text-right">{faltam === 1 ? 'falta 1 dia' : `faltam ${faltam} dias`}</span>
        </p>
      </div>
    </section>
  );
}

/**
 * "Falta: 5ª formação, prevista para 02/10", "… prevista para hoje", "… prazo vencido em 12/09". A data é a do ciclo,
 * como na 7.3: a reprogramada para o ciclo seguinte (D24) continua com o prazo vencido neste.
 */
function textoFalta(previa: PreviaDoIndicador3, hoje: string, ciclo: Ciclo): string {
  const proxima = [...previa.faltam].sort((a, b) => diaNoCiclo(a, ciclo).localeCompare(diaNoCiclo(b, ciclo)))[0];
  if (!proxima) return 'Nada falta: todas as previstas do ciclo já foram registradas.';
  const data = diaNoCiclo(proxima, ciclo);
  const quando = data < hoje ? `prazo vencido em ${diaMes(data)}` : data === hoje ? 'prevista para hoje' : `prevista para ${diaMes(data)}`;
  return `Falta: ${nomeCurto(proxima)}, ${quando}`;
}

/** T7.1-03: um cartão por município com formação ou visita prevista no ciclo. */
function PreviaDoIndicador({
  municipios,
  hoje,
  ciclo,
}: {
  municipios: readonly { id: number; nome: string; uf: string; previa: PreviaDoIndicador3 }[];
  hoje: string;
  ciclo: Ciclo;
}): JSX.Element {
  const { parametros } = useSemaforoDemo();
  if (municipios.length === 0) return <p className="m-0">Nenhuma formação ou visita prevista neste ciclo.</p>;
  return (
    <ul role="list" className="m-0 grid list-none gap-3 p-0" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(16rem, 100%), 1fr))' }}>
      {municipios.map((m) => {
        const cor = corCronograma(m.previa.percentual, parametros);
        const previstas = m.previa.formacoes_previstas + m.previa.visitas_previstas;
        const realizadas = m.previa.formacoes_realizadas + m.previa.visitas_realizadas;
        return (
          <li
            key={m.id}
            className="rounded-[10px] border border-solid bg-white p-4"
            style={{ borderColor: VISUAL_SEMAFORO.borda, borderTopWidth: 4, borderTopColor: COR_FORTE[cor] }}
          >
            <p className="m-0 flex flex-wrap items-center justify-between gap-2">
              <strong>{nomeDoMunicipio(m)}</strong>
              <PilulaCor cor={cor} />
            </p>
            <p className="m-0 mt-1 flex flex-wrap items-baseline gap-x-2">
              <span className="text-[30px] font-bold leading-tight">{m.previa.percentual === null ? '—' : textoPercentual(m.previa.percentual, parametros)}</span>
              <span className="text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
                {realizadas} de {previstas} {realizadas === 1 ? 'realizada' : 'realizadas'}
              </span>
            </p>
            <div className="mt-2">
              <Barra fracao={previstas === 0 ? 0 : realizadas / previstas} cor={COR_FORTE[cor]} />
            </div>
            <p className="m-0 mt-2 text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
              {textoFalta(m.previa, hoje, ciclo)}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

/** T7.1-04: a lista "Próximas ações", com a família, a ação, o município, a data, a situação e o "Registrar" (N49). */
function ProximasAcoes({ acoes, hoje, nomeDe }: { acoes: ReturnType<typeof proximasAcoes>; hoje: string; nomeDe: (id: number) => string }): JSX.Element {
  if (acoes.length === 0) return <p className="m-0">Nenhuma ação a fazer até o fim do ciclo.</p>;
  return (
    <ul role="list" className="m-0 list-none p-0">
      {acoes.map((a) => {
        const nome = nomeNaLista(a);
        const data = prazoDaAcao(a);
        return (
          // No computador, uma linha só, como no desenho; no celular, a data, a situação e o botão descem para baixo do nome.
          <li
            key={a.id}
            className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 border-0 border-b border-solid py-3 sm:grid-cols-[auto_minmax(0,1fr)_minmax(3rem,max-content)_minmax(5.5rem,max-content)_auto]"
            style={{ borderColor: VISUAL_SEMAFORO.borda }}
          >
            <SeloFamilia familia={a.familia} />
            <span className="min-w-0">
              <strong className="block">{nome}</strong>
              <span className="block text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
                {nomeDe(a.municipio)}
              </span>
            </span>
            <span className="col-start-2 flex flex-wrap items-center gap-3 sm:contents">
              <span className="tabular-nums">{data === hoje ? 'hoje' : diaMes(data)}</span>
              <span>
                <SeloSituacaoDaAcao situacao={a.situacao} />
              </span>
              <Link
                to={`${RAIZ}/coordenador/registrar?acao=${a.id}`}
                className="inline-flex min-h-10 items-center rounded-lg px-4 font-semibold text-white no-underline hover:underline"
                style={{ background: VISUAL_SEMAFORO.principal }}
              >
                Registrar<span className="sr-only">: {nome}, {nomeDe(a.municipio)}</span>
              </Link>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** As etapas de cada família (i4 p09 Z4) e a nota de prazo da etapa de agora. */
function etapasDe({ cartao, atual }: CartaoEmAndamento): { nome: string; estado: EstadoDaEtapa; nota?: string | undefined }[] {
  const c = cartao.familia === 'C';
  const nomes = c ? ['Visita', 'Compilação · formador', 'Relatório ao município'] : ['Aplicada', 'Inserção · prof. da rede', 'Relatório ao município'];
  return nomes.map((nome, i) => ({
    nome,
    estado: i < atual ? 'feita' : i === atual ? 'atual' : 'a_seguir',
    // D20: o professor(a) da rede não tem login na demonstração; o coordenador registra a etapa por ele.
    nota: i === atual && i === 1 && !c ? 'aguarda professor(a) da rede' : undefined,
  }));
}

/** A nota de prazo do cartão: "Compilação até 22/09 (15 dias úteis)", "Inserção até 20 dias úteis após a consolidação". */
function notaDoCartao({ cartao, atual }: CartaoEmAndamento): string | null {
  const feitaAntes = atual > 0 ? (cartao.etapas[atual - 1]?.data ?? null) : null;
  if (atual === 1 && cartao.familia === 'C' && feitaAntes) return `Compilação até ${diaMes(somarDiasUteisComFeriados(feitaAntes, 15))} (15 dias úteis)`;
  if (atual === 1 && cartao.familia === 'D') return 'Inserção até 20 dias úteis após a consolidação';
  if (atual === 2 && feitaAntes) return `Relatório ao município até ${diaMes(somarDiasUteisComFeriados(feitaAntes, 5))} (5 dias úteis)`;
  return null;
}

/** T7.1-05: os cartões C e D em 3 etapas. */
function CartoesEmEtapas({ cartoes, nomeDe }: { cartoes: readonly CartaoEmAndamento[]; nomeDe: (id: number) => string }): JSX.Element {
  if (cartoes.length === 0) return <p className="m-0">Nenhum acompanhamento ou avaliação em andamento.</p>;
  return (
    <ul role="list" className="m-0 grid list-none gap-3 p-0">
      {cartoes.map((k) => {
        const nota = notaDoCartao(k);
        return (
          <li key={k.cartao.id} className="rounded-[10px] border border-solid bg-white p-4" style={{ borderColor: VISUAL_SEMAFORO.borda }}>
            <p className="m-0 mb-3 flex items-center gap-2 font-bold">
              <SeloFamilia familia={k.cartao.familia} />
              {nomeCurto(k.mae)} · {nomeDe(k.cartao.municipio)}
            </p>
            <EtapasDoCartao etapas={etapasDe(k)} />
            {nota && (
              <p className="m-0 mt-3 text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
                {nota}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;

/** T7.1-06: as pendências numa linha, com o plural certo. Zero fica em cinza. */
function Pendencias({ p }: { p: ReturnType<typeof pendencias> }): JSX.Element {
  const itens = [
    [p.feedbacks, plural(p.feedbacks, 'feedback aberto', 'feedbacks abertos'), 'amarelo'],
    [p.visitas, plural(p.visitas, 'visita atrasada', 'visitas atrasadas'), 'vermelho'],
    [p.evidencias, plural(p.evidencias, 'evidência faltando', 'evidências faltando'), 'amarelo'],
    [p.justificativas, plural(p.justificativas, 'justificativa', 'justificativas'), 'amarelo'],
  ] as const;
  return (
    <ul role="list" className="m-0 flex list-none flex-wrap gap-2 p-0">
      {itens.map(([n, texto, tom]) => (
        <li key={texto}>
          <Selo tom={n === 0 ? 'neutro' : tom}>{texto}</Selo>
        </li>
      ))}
    </ul>
  );
}

/**
 * T7.1-07: o relatório do ciclo que se monta sozinho; o "Conferir e enviar" (N50) só abre no fim do ciclo. Depois do
 * envio (7.3), ele diz quando foi enviado e leva só a ler: reabrir é da gestora pedagógica.
 */
function RelatorioMontando({ dados, coordenador }: { dados: DadosSemaforo; coordenador: number }): JSX.Element {
  const hoje = dados.data_referencia;
  const ciclo = dados.ciclo_atual;
  const { fim } = periodoDoCiclo(ciclo);
  const aberto = hoje >= fim;
  const id = useId();
  const motivo = useId();
  const previa = previaDoIndicador3(dados, ciclo, hoje, { coordenador });
  const registradas = previa.formacoes_realizadas + previa.visitas_realizadas;
  const previstas = previa.formacoes_previstas + previa.visitas_previstas;
  const gravados = municipiosDoCoordenador(dados, coordenador).map((m) => relatorioGravado(dados, coordenador, m.id, ciclo));
  const enviadoEm = gravados.length > 0 && gravados.every((r) => r?.situacao === 'enviado') ? gravados.map((r) => r?.enviado_em ?? '').sort().at(-1) : undefined;
  if (enviadoEm !== undefined) {
    return (
      <section aria-labelledby={id} className="flex flex-wrap items-center gap-4 rounded-[10px] border border-solid p-4" style={{ borderColor: VISUAL_SEMAFORO.borda, background: VISUAL_SEMAFORO.fundo }}>
        <div className="min-w-0 flex-1 basis-64">
          <h2 id={id} className="m-0 flex flex-wrap items-baseline gap-2 text-lg font-bold">
            <Bolinha numero={6} />
            Relatório do ciclo
            <Selo tom="verde">enviado</Selo>
          </h2>
          <p className="m-0 text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
            Enviado em {diaMes(enviadoEm)}. Só a gestora pedagógica reabre.
          </p>
        </div>
        <Link
          to={`${RAIZ}/coordenador/relatorio`}
          className="inline-flex min-h-10 items-center rounded-lg border border-solid bg-white px-4 font-semibold no-underline hover:underline"
          style={{ borderColor: VISUAL_SEMAFORO.caixaBorda, color: VISUAL_SEMAFORO.link }}
        >
          Ver o relatório
        </Link>
      </section>
    );
  }
  return (
    <section aria-labelledby={id} className="flex flex-wrap items-center gap-4 rounded-[10px] border border-solid p-4" style={{ borderColor: VISUAL_SEMAFORO.borda, background: VISUAL_SEMAFORO.fundo }}>
      <div className="min-w-0 flex-1 basis-64">
        <h2 id={id} className="m-0 flex items-baseline gap-2 text-lg font-bold">
          <Bolinha numero={6} />
          Relatório do ciclo · montando sozinho
        </h2>
        <p className="m-0 text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
          {registradas} de {previstas} formações e visitas previstas já registradas.{' '}
          <span id={motivo}>{aberto ? `Aberto para conferência desde ${diaMes(fim)}.` : `Abre para conferência em ${diaMes(fim)}.`}</span>
        </p>
      </div>
      {aberto ? (
        <Link
          to={`${RAIZ}/coordenador/relatorio`}
          className="inline-flex min-h-10 items-center rounded-lg px-4 font-semibold text-white no-underline hover:underline"
          style={{ background: VISUAL_SEMAFORO.principal }}
        >
          Conferir e enviar
        </Link>
      ) : (
        // i4 p09 Z6: o verde-claro do desenho, com o texto branco (o botão desabilitado fica fora da WCAG 1.4.3; o motivo
        // está escrito ao lado e na descrição).
        <Button size="large" disabled aria-describedby={motivo} className="font-semibold" style={{ background: '#a7dcb8', color: '#fff', borderColor: 'transparent' }}>
          Conferir e enviar
        </Button>
      )}
    </section>
  );
}

export default function PainelDoCiclo(): JSX.Element {
  const { dados } = useDadosDoDia();
  const { perfil } = usePerfil();
  const formador = perfil.chave === 'formador';
  const hoje = dados.data_referencia;
  const ciclo = dados.ciclo_atual;
  const coordenador = coordenadorDaDemonstracao(dados);
  const municipios = municipiosDoCoordenador(dados, coordenador)
    .map((m) => ({ ...m, previa: previaDoIndicador3(dados, ciclo, hoje, { municipio: m.id, coordenador }) }))
    .filter((m) => m.previa.formacoes_previstas + m.previa.visitas_previstas > 0);
  const nomeDe = (id: number): string => {
    const m = dados.municipios.find((x) => x.id === id);
    return m ? nomeDoMunicipio(m) : '';
  };
  const acoes = proximasAcoes(dados, coordenador, ciclo, formador ? ACOES_DO_FORMADOR : undefined);
  const cartoes = cartoesEmAndamento(dados, coordenador, ciclo).filter((k) => !formador || FAMILIAS_DO_FORMADOR.includes(k.cartao.familia));
  const nome = dados.coordenadores.find((c) => c.id === coordenador)?.nome;

  return (
    <div className="grid gap-6">
      {nome && (
        <p className="sr-only">
          {formador ? `Formador que trabalha com o coordenador ${nome}` : `Coordenador ${nome}`}, na demonstração.
        </p>
      )}
      <OndeEstou ciclo={ciclo} hoje={hoje} />
      <Zona numero={2} titulo="Prévia do Indicador 3 · se o ciclo fechasse hoje" ajuda="formações + visitas realizadas ÷ previstas no ciclo">
        <PreviaDoIndicador municipios={municipios} hoje={hoje} ciclo={ciclo} />
      </Zona>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] xl:items-start">
        <Zona numero={3} titulo="Próximas ações" ajuda="geradas do Plano de Ação, pela ordem do prazo">
          <ProximasAcoes acoes={acoes} hoje={hoje} nomeDe={nomeDe} />
        </Zona>
        <Zona numero={4} titulo="Cartões em etapas">
          <CartoesEmEtapas cartoes={cartoes} nomeDe={nomeDe} />
        </Zona>
      </div>
      {!formador && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] lg:items-stretch">
          <section aria-labelledby="pendencias-titulo" className="rounded-[10px] border border-solid bg-white p-4" style={{ borderColor: VISUAL_SEMAFORO.borda }}>
            <h2 id="pendencias-titulo" className="m-0 mb-3 flex items-baseline gap-2 text-lg font-bold">
              <Bolinha numero={5} />
              Pendências
            </h2>
            <Pendencias p={pendencias(dados, coordenador, ciclo)} />
          </section>
          <RelatorioMontando dados={dados} coordenador={coordenador} />
        </div>
      )}
    </div>
  );
}

/** O "Como ler" da 7.1, zona a zona, com o texto do PDF (i4 p09). */
const ITENS_DO_COMO_LER = [
  {
    titulo: 'Onde estou no ciclo:',
    texto: 'o número do ciclo, o dia de hoje e a data de entrega do relatório. O marco da metade lembra de revisar a prévia.',
  },
  {
    titulo: 'Prévia do Indicador 3:',
    texto: 'a cor que cada município teria se o ciclo fechasse hoje, e o que falta para chegar a 90%.',
  },
  {
    titulo: 'Próximas ações:',
    texto: 'as ações do Plano de Ação em ordem de prazo, com a família (A a E) e o botão para registrar.',
  },
  {
    titulo: 'Cartões em etapas:',
    texto: 'acompanhamento de sala e avaliação avançam em três passos; mostra quem precisa agir agora.',
  },
  { titulo: 'Pendências:', texto: 'feedbacks abertos, atrasos e evidências faltando, em uma linha.' },
  {
    titulo: 'Relatório do ciclo:',
    texto: 'vai se montando sozinho com os registros e só abre para conferência no fim do ciclo.',
  },
] as const;

/**
 * G8: "Como ler esta tela", "Por que assim" e a legenda "Famílias de registro" (i4 p09), com o texto do PDF. O formador
 * não tem as zonas 5 e 6: o "Como ler" dele para na 4.
 */
export function ComoLerPainelDoCiclo(): JSX.Element {
  const { perfil } = usePerfil();
  const itens = ITENS_DO_COMO_LER.slice(0, perfil.chave === 'formador' ? 4 : undefined);
  return (
    <div>
      <ComoLerEstaTela
        itens={itens}
        porQue="A antiga Tela 7 mostrava o que entregar. Esta mostra o caminho até o verde: o coordenador vê a prévia do indicador durante o ciclo e consegue reagir antes do Comitê. A planilha de controle deixa de existir."
      />
      <LegendaFamilias />
    </div>
  );
}
