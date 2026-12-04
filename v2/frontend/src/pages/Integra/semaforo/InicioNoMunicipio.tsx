/**
 * Tela 7.0 · Início no município: articulação com a SME (Interfaces v4, p. 8; Desenho V3, p. 19, 10.6) →
 * `coordenador/inicio/:id`, com DADOS SIMULADOS.
 *
 * O que o coordenador faz primeiro quando recebe um município novo: os 4 passos do caminho de início (1º contato até 5
 * dias úteis depois de ser informado; reunião de alinhamento; reunião de articulação até 5 dias úteis se virtual ou 10 se
 * presencial; plano gerado), a ficha E, a prévia do plano e "Por que vem primeiro". A gestora de referência cria as
 * datas-âncora e o coordenador as confirma (E-4); ela abre esta tela pela lista Tarefas (D27), com a barra dela, só nos
 * municípios da carteira dela. A SPE e a gestora pedagógica, que também têm "Tarefas", só consultam (F-2).
 *
 * Na demonstração, o município novo e o dia em que o coordenador foi informado vêm do gerador
 * (`DEMONSTRACAO_DO_COORDENADOR`). O nome do município não é link: o coordenador não abre a Ficha (D5).
 */
import { useEffect, useRef, useState, type JSX, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';

import { CLASSE_CAMPO, CLASSE_ROTULO, formatarDia } from '../ica/componentes/estilos';
import { VISUAL_SEMAFORO } from '../visual';
import { nomeDoMunicipio } from './componentes/corEAlerta';
import { FichaE, type RegistroDaFichaE } from './componentes/PecasDoCoordenador';
import { Bolinha, BotaoSecundario, CartaoZona, ComoLerEstaTela, Selo, SeloFamilia } from './componentes/PecasDoDesenho';
import { periodoDoCiclo } from './calendario';
import { coordenadorDaDemonstracao } from './cicloDoCoordenador';
import { somarDiasUteisComFeriados } from './feriados';
import { useGestoraDaDemo } from './listaDeTarefas';
import { RAIZ, usePerfil } from './navegacao';
import {
  confirmarAlinhamento,
  informarAlinhamento,
  iniciosNoMunicipio,
  passosDoInicio,
  prazosDaArticulacao,
  previaDoPlano,
  PRAZOS_DO_INICIO,
  type InicioNoMunicipio as Inicio,
  type SituacaoDoPasso,
} from './registroDoCoordenador';
import { PARAMETROS_PADRAO } from './parametros';
import { useSemaforoDemo } from './SemaforoDemoContext';

const curta = (data: string): string => formatarDia(data).slice(0, 5);
const ITEM_DA_PREVIA = 'flex flex-wrap items-baseline gap-x-2';

/** O estilo de cada situação do passo (i4 p08 Z2): verde feito, âmbar "fazer agora" (destacado) e cinza "a seguir". */
const SITUACAO: Readonly<Record<SituacaoDoPasso, { texto: string; tom: 'verde' | 'amarelo' | 'neutro'; borda: string; fundo: string }>> = {
  feito: { texto: '✓ feito', tom: 'verde', borda: VISUAL_SEMAFORO.destaque, fundo: VISUAL_SEMAFORO.caixa },
  fazer_agora: { texto: 'fazer agora', tom: 'amarelo', borda: '#b37d00', fundo: '#fffbf0' },
  a_seguir: { texto: 'a seguir', tom: 'neutro', borda: VISUAL_SEMAFORO.borda, fundo: '#fff' },
};

function Passo({
  numero,
  titulo,
  quem,
  prazo,
  situacao,
  children,
}: {
  numero: number;
  titulo: string;
  quem: string;
  prazo: string;
  situacao: SituacaoDoPasso;
  children?: ReactNode;
}): JSX.Element {
  const s = SITUACAO[situacao];
  return (
    <li
      // Fora da ordem do Tab: recebe o foco quando o botão dele some (o "Confirmar a data", WCAG 2.4.3).
      tabIndex={-1}
      className="flex min-w-0 flex-col gap-1 rounded-[10px] border-2 border-solid p-3"
      style={{ borderColor: s.borda, background: s.fundo }}
      {...(situacao === 'fazer_agora' && { 'aria-current': 'step' as const })}
    >
      <span className="text-sm font-bold uppercase tracking-wide" style={{ color: VISUAL_SEMAFORO.textoCabecalho }}>
        Passo {numero}
      </span>
      <span className="font-bold">{titulo}</span>
      <span className="text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
        {quem}
      </span>
      <span className="text-sm">
        <strong>Prazo:</strong> {prazo}
      </span>
      <span className="mt-auto pt-1 [&>.sem-selo]:block">
        <Selo tom={s.tom}>
          {situacao === 'feito' ? (
            <>
              <span aria-hidden="true">✓</span> feito
            </>
          ) : (
            s.texto
          )}
        </Selo>
      </span>
      {children}
    </li>
  );
}

/** A seta entre os passos: para o lado a partir de 1024 px (a fila de 4), para baixo antes (um passo embaixo do outro). Enfeite. */
function Seta(): JSX.Element {
  return (
    <li aria-hidden="true" className="flex items-center justify-center text-xl font-bold lg:px-1" style={{ color: VISUAL_SEMAFORO.destaque }}>
      <span className="lg:hidden">↓</span>
      <span className="hidden lg:inline">→</span>
    </li>
  );
}

/**
 * Passo 2 (E-4): a gestora cria a data do alinhamento; o coordenador confirma a que ela criou. O botão some ao
 * confirmar, e o foco fica no passo (WCAG 2.4.3).
 */
function AcaoDoAlinhamento({ inicio, daGestora }: { inicio: Inicio; daGestora: boolean }): JSX.Element | null {
  const { dados, registrarDoCoordenador } = useSemaforoDemo();
  const [data, setData] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const hoje = dados.data_referencia;
  const focarDepois = (seletor: () => HTMLElement | null): void => {
    window.setTimeout(() => seletor()?.focus(), 0);
  };
  if (inicio.alinhamento === null && daGestora) {
    return (
      <form
        className="mt-2 space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          const passo = e.currentTarget.closest('li');
          if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || data < inicio.informado.data) {
            setErro(`Informe uma data a partir de ${formatarDia(inicio.informado.data)}.`);
            focarDepois(() => document.getElementById('inicio-alinhamento'));
            return;
          }
          registrarDoCoordenador((c) => informarAlinhamento(c, inicio, data));
          // O formulário some ("Aguarda a confirmação"): o foco fica no passo (WCAG 2.4.3).
          focarDepois(() => passo);
        }}
      >
        <label htmlFor="inicio-alinhamento" className={CLASSE_ROTULO}>
          Data do alinhamento
        </label>
        <input
          id="inicio-alinhamento"
          type="date"
          className={`${CLASSE_CAMPO} min-h-11`}
          value={data}
          onChange={(e) => setData(e.target.value)}
          aria-invalid={erro ? true : undefined}
          aria-describedby={erro ? 'inicio-alinhamento-erro' : undefined}
        />
        {erro && (
          <p id="inicio-alinhamento-erro" className="m-0 text-sm font-semibold" style={{ color: VISUAL_SEMAFORO.tons.vermelho.texto }}>
            {erro}
          </p>
        )}
        <BotaoSecundario htmlType="submit" className="min-h-11 w-full">
          Informar a data
        </BotaoSecundario>
      </form>
    );
  }
  if (inicio.alinhamento !== null && inicio.alinhamento.confirmada_em === null) {
    return daGestora ? (
      <p className="m-0 mt-1 text-sm">Aguarda a confirmação do coordenador.</p>
    ) : (
      <BotaoSecundario
        className="mt-2 min-h-11 w-full"
        onClick={(e) => {
          const passo = e.currentTarget.closest('li');
          registrarDoCoordenador((c) => confirmarAlinhamento(c, inicio, hoje));
          focarDepois(() => passo);
        }}
      >
        Confirmar a data
      </BotaoSecundario>
    );
  }
  return null;
}

/** "Como ler esta tela" e "Por que assim" (i4 p08, coluna da direita), com o texto do PDF. */
export function ComoLerInicio(): JSX.Element {
  return (
    <ComoLerEstaTela
      itens={[
        {
          titulo: 'Qual município:',
          texto:
            'o município que acabou de entrar na carteira, a data em que o coordenador foi informado pelos gestores de relacionamento e comercial e quem acompanha junto.',
        },
        {
          titulo: 'Caminho de início:',
          texto: 'quatro passos em ordem, com prazo e situação: 1º contato, alinhamento, reunião de articulação e plano gerado.',
        },
        {
          titulo: 'Ficha E:',
          texto: 'o registro da reunião com a SME: tipo, data, formato, participantes, uma linha de registro e a data de início em sala.',
        },
        { titulo: 'Prévia do plano:', texto: 'as primeiras ações já com data, calculadas a partir das datas-âncora.' },
        { titulo: 'Por que vem primeiro:', texto: 'a articulação abre o plano e alimenta o Painel do ciclo (Tela 7.1).' },
      ]}
      porQue="A articulação com a SME é a porta de entrada do trabalho no município. Por isso ela ganha uma tela própria, antes do Painel do ciclo: ao registrar a reunião, o coordenador já vê o plano do município se montar com as datas."
    />
  );
}

export default function InicioNoMunicipio(): JSX.Element {
  const { dados, parametrosDaData } = useSemaforoDemo();
  const { perfil } = usePerfil();
  const gestoraDaDemo = useGestoraDaDemo().gestora;
  const daGestora = perfil.chave === 'gestora_referencia';
  // F-2: registra quem é do caminho (o coordenador e a gestora de referência); a SPE e a gestora pedagógica consultam.
  const ehCoordenador = perfil.chave === 'coordenador';
  const municipio = Number(useParams()['id']);
  const m = dados.municipios.find((x) => x.id === municipio);
  // O coordenador vê o início dele; os outros, o do município. Só o início em andamento, ou o que terminou neste ciclo (o
  // plano gerado agora): um município da carteira desde antes não é "novo".
  const coordenador = ehCoordenador ? coordenadorDaDemonstracao(dados) : undefined;
  const inicioDoCiclo = periodoDoCiclo(dados.ciclo_atual).inicio;
  const inicios = iniciosNoMunicipio(dados, { municipio, ...(coordenador !== undefined && { coordenador }) }).filter(
    (i) => i.articulacaoFeita === null || i.articulacaoFeita.data >= inicioDoCiclo,
  );
  // A gestora de referência só abre o início dos municípios da carteira dela (V2 p4, "E (suas)").
  const inicio = daGestora && m?.gestora_referencia !== gestoraDaDemo?.id ? undefined : (inicios.find((i) => i.articulacaoFeita === null) ?? inicios[0]);
  const [inicioEmSala, setInicioEmSala] = useState('');
  const [feito, setFeito] = useState<RegistroDaFichaE | null>(null);
  // WCAG 2.4.3: a ficha some (ou recomeça) ao registrar; o foco vai para o que ela gravou.
  const refFeito = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (feito) refFeito.current?.focus();
  }, [feito]);

  // D19: o formador registra a formação e a compilação (Tela 7.2); a 7.0 é do coordenador e da gestora de referência.
  if (perfil.chave === 'formador') {
    return (
      <p role="note" className="m-0 rounded-[10px] border border-solid p-4" style={{ background: VISUAL_SEMAFORO.caixa, borderColor: VISUAL_SEMAFORO.caixaBorda }}>
        O início no município é do coordenador e da gestora de referência. <Link to={`${RAIZ}/coordenador`}>Voltar ao meu ciclo</Link>
      </p>
    );
  }
  if (!m || !inicio) {
    return (
      <p role="note" className="m-0 rounded-[10px] border border-solid p-4" style={{ background: VISUAL_SEMAFORO.caixa, borderColor: VISUAL_SEMAFORO.caixaBorda }}>
        Este município não tem início no município em andamento{ehCoordenador || daGestora ? ' na sua carteira' : ''}.{' '}
        <Link to={`${RAIZ}/${ehCoordenador ? 'coordenador' : 'tarefas'}`}>{ehCoordenador ? 'Voltar ao meu ciclo' : 'Voltar às Tarefas'}</Link>
      </p>
    );
  }

  const hoje = dados.data_referencia;
  const passos = passosDoInicio(inicio, hoje);
  // O prazo do 1º contato é o da Tela 11 em vigor no dia em que o coordenador foi informado.
  const diasDoContato = parametrosDaData(inicio.informado.data).dias_uteis_primeiro_contato_sme;
  const nomeCoordenador = dados.coordenadores.find((c) => c.id === inicio.coordenador)?.nome ?? 'o coordenador';
  const gestora = dados.pessoas.find((p) => p.id === m.gestora_referencia)?.nome ?? '—';
  const projeto = m.projetos.filter((p) => p.coordenador === inicio.coordenador).map((p) => p.nome).join(', ') || '—';
  const prazos = inicio.alinhamento ? prazosDaArticulacao(inicio.alinhamento.data) : null;
  const sala = inicio.inicioEmSala?.data ?? (inicioEmSala || null);
  const previa = inicio.alinhamento ? previaDoPlano(inicio.alinhamento.data) : null;
  const articulacaoRegistrada = inicio.articulacaoFeita
    ? `Reunião de articulação registrada em ${formatarDia(inicio.articulacaoFeita.data)}, com o início em sala em ${inicio.inicioEmSala ? formatarDia(inicio.inicioEmSala.data) : '—'}.`
    : '';
  // As ações que o N48 gerou (5 a 32): as do par criadas depois da articulação, sem olhar a data delas.
  const plano = inicio.articulacaoFeita
    ? dados.acoes_plano.filter((a) => a.municipio === inicio.municipio && a.coordenador === inicio.coordenador && a.id > inicio.articulacao.id && a.acao >= 5)
    : [];

  return (
    <div className="space-y-5">
      {/* Z1: o município novo. */}
      <section aria-labelledby="inicio-z1" className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 gap-3">
          <span className="pt-1">
            <Bolinha numero={1} />
          </span>
          <div className="min-w-0">
            <h2 id="inicio-z1" className="m-0 text-xl font-bold">
              {ehCoordenador ? 'Novo município na sua carteira' : `Novo município na carteira de ${nomeCoordenador}`}: {nomeDoMunicipio(m)}
            </h2>
            <p className="m-0 mt-1 text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
              {ehCoordenador ? 'Você foi informado' : `${nomeCoordenador} foi informado(a)`} em {formatarDia(inicio.informado.data)} pelos gestores de
              relacionamento e comercial · gestora de referência: {gestora} · coleção/projeto: {projeto}
            </p>
          </div>
        </div>
        <span className="ml-auto">
          <Selo tom="amarelo">Atividade inicial · antes de qualquer formação</Selo>
        </span>
      </section>

      {/* Z2: os 4 passos. */}
      <section aria-labelledby="inicio-z2">
        <h2 id="inicio-z2" className="m-0 mb-3 flex flex-wrap items-baseline gap-x-2 text-lg font-bold">
          <Bolinha numero={2} />
          Caminho de início no município
          <span className="text-sm font-normal" style={{ color: VISUAL_SEMAFORO.apoio }}>
            família E · Articulação com a SME (ações 3 e 4 do Plano de Ação)
          </span>
        </h2>
        <ol className="m-0 grid list-none gap-2 p-0 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto_minmax(0,1fr)_auto_minmax(0,1fr)]">
          <Passo
            numero={1}
            titulo="1º contato com a SME"
            quem="Coordenador / gestora de referência"
            prazo={`até ${curta(somarDiasUteisComFeriados(inicio.informado.data, diasDoContato))} (${diasDoContato} dias úteis após ser informado pelos gestores de relacionamento e comercial)`}
            situacao={passos[0]}
          />
          <Seta />
          <Passo
            numero={2}
            titulo="Reunião de alinhamento"
            quem="Data-âncora informada pela gestão"
            prazo={inicio.alinhamento ? curta(inicio.alinhamento.data) : 'a informar'}
            situacao={passos[1]}
          >
            {(ehCoordenador || daGestora) && <AcaoDoAlinhamento inicio={inicio} daGestora={daGestora} />}
          </Passo>
          <Seta />
          <Passo
            numero={3}
            titulo="Reunião de articulação com a SME"
            quem="Virtual ou presencial, com a Secretaria"
            prazo={prazos ? `até ${curta(prazos.remota)} (virtual) ou ${curta(prazos.presencial)} (presencial)` : 'depois do alinhamento'}
            situacao={passos[2]}
          />
          <Seta />
          <Passo numero={4} titulo="Plano do município gerado" quem="As próximas ações ganham datas" prazo="automático, ao registrar o passo 3" situacao={passos[3]} />
        </ol>
      </section>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        {/* Z3: a ficha E. */}
        <CartaoZona
          numero={3}
          destaque="verde"
          titulo={
            <span className="inline-flex items-center gap-2">
              <SeloFamilia familia="E" tamanho={26} enfeite />
              {/* O título diz o que a ficha grava: sem o 1º contato, é ele (e o botão "Registrar o 1º contato"). */}
              Ficha E · {inicio.contatoFeito === null ? '1º contato com a SME' : 'Reunião de articulação com a SME'}
            </span>
          }
        >
          {/*
            WCAG 2.4.3 e 4.1.3: a ficha some (ou recomeça) ao registrar, e o foco vem para o que ela gravou, que é lido por
            ele. Sem `role="status"`: com os dois, o leitor de tela lia duas vezes (como o aviso da tela Tarefas).
          */}
          <div ref={refFeito} tabIndex={-1} className="outline-none">
            {feito && (
              <p className="m-0 mb-3 font-semibold">
                {feito.tipo === 'reuniao' ? `${articulacaoRegistrada} O plano do município foi gerado.` : `1º contato com a SME registrado em ${curta(feito.data)}.`}
                {feito.aviso && <span className="mt-1 block font-normal">{feito.aviso}</span>}
              </p>
            )}
          </div>
          {inicio.articulacaoFeita ? (
            // Logo depois do registro, a frase já está no aviso de cima (que recebe o foco): uma vez só.
            feito?.tipo !== 'reuniao' && <p className="m-0">{articulacaoRegistrada}</p>
          ) : !ehCoordenador && !daGestora ? (
            <p className="m-0">
              A reunião de articulação com a SME é registrada pelo coordenador. Aqui você acompanha o caminho e as datas-âncora.
            </p>
          ) : (
            <FichaE
              // A ficha recomeça quando o passo muda (do 1º contato para a reunião, que abre com o alinhamento confirmado).
              key={`${inicio.contatoFeito?.id ?? 0}-${passos[1]}`}
              inicio={inicio}
              soContato={!ehCoordenador}
              aoMudarInicioEmSala={setInicioEmSala}
              aoRegistrar={setFeito}
            />
          )}
        </CartaoZona>

        <div className="space-y-4">
          {/* Z4: a prévia do plano. */}
          <CartaoZona numero={4} titulo="Prévia do plano gerado">
            {previa ? (
              <>
                <p className="m-0 mb-3 text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
                  Datas calculadas a partir do alinhamento ({curta(inicio.alinhamento!.data)}) e do início em sala ({sala ? curta(sala) : 'a informar'})
                </p>
                <ul className="m-0 list-none space-y-2 p-0">
                  {/*
                    Cada nome fica numa linha, como no i4 p08: sem espaço, o prazo curto desce inteiro (`flex-wrap`), o da 2ª
                    formação quebra à direita, e o nome só quebra no "·" quando nem ele cabe sozinho.
                  */}
                  <li className={ITEM_DA_PREVIA}>
                    <SeloFamilia familia="A" enfeite />
                    <span>
                      {/* O "·" abre o 2º pedaço: quando falta espaço, a linha nova começa nele, e nenhuma termina nele. */}
                      <span className="whitespace-nowrap">1ª formação</span> <span className="whitespace-nowrap">· presencial ou híbrida</span>
                    </span>
                    <strong className="ml-auto shrink-0">até {curta(previa.primeira)}</strong>
                  </li>
                  <li className={ITEM_DA_PREVIA}>
                    <span className="w-6 shrink-0" />
                    <span style={{ color: VISUAL_SEMAFORO.apoio }}>
                      <span className="whitespace-nowrap">Feedback</span> <span className="whitespace-nowrap">· {PRAZOS_DO_INICIO.feedback} dias úteis depois</span>
                    </span>
                    <span className="ml-auto shrink-0" style={{ color: VISUAL_SEMAFORO.apoio }}>
                      automático
                    </span>
                  </li>
                  <li className={ITEM_DA_PREVIA}>
                    <SeloFamilia familia="A" enfeite />
                    <span>
                      <span className="whitespace-nowrap">2ª formação</span> <span className="whitespace-nowrap">· remota</span>
                    </span>
                    <span className="min-w-0 flex-1 text-right" style={{ color: VISUAL_SEMAFORO.apoio }}>
                      {/* Quebra em "após a 1ª", e não deixa o "1ª" sozinho na 2ª linha. */}
                      {PARAMETROS_PADRAO.prazos_plano.segunda_formacao} dias úteis <span className="whitespace-nowrap">após a 1ª</span>
                    </span>
                  </li>
                </ul>
                <p className="m-0 mt-3 text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
                  A 1ª avaliação e o 1º acompanhamento são contados a partir do início do trabalho em sala.
                </p>
                {plano.length > 0 && (
                  <p className="m-0 mt-3 font-semibold">
                    Plano gerado: {plano.length} ações com data.{' '}
                    {ehCoordenador && <Link to={`${RAIZ}/coordenador`}>Ver no meu ciclo</Link>}
                  </p>
                )}
              </>
            ) : (
              <p className="m-0">As datas saem do alinhamento, que a gestora de referência informa no passo 2.</p>
            )}
          </CartaoZona>

          {/* Z5: por que vem primeiro. */}
          <CartaoZona numero={5} titulo="Por que vem primeiro" fundo={VISUAL_SEMAFORO.fundo}>
            <p className="m-0">
              A articulação não conta no Indicador 3, mas é ela que fixa as datas de que todo o plano depende. Sem ela, o painel do ciclo não tem previsto.
            </p>
          </CartaoZona>
        </div>
      </div>
    </div>
  );
}
