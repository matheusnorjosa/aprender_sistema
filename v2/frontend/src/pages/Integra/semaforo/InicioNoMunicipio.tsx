/**
 * Tela 7.0 · Início no município: da chegada ao plano (desenho de 07/12/2026, p. 8; Desenho V3, p. 19, 10.6) →
 * `coordenador/inicio/:id`, com DADOS SIMULADOS.
 *
 * Do aviso de chegada ao plano numa tela só: quem informou e as ações 1 e 2 já feitas na Tela 8 (Z1); as ações 3 (1º
 * contato) e 4 (reunião de articulação), registradas pelo coordenador ou pela gestora de referência (Z2); a linha do tempo
 * com os prazos (Z3), a prévia do plano (Z4) e o que acontece ao registrar (Z5). A data do alinhamento continua dentro da
 * Z3: a gestora de referência (ou a SPE, d3 p4) a cria e o coordenador a confirma (E-4). A gestora abre esta tela pela
 * lista Tarefas (D27), só nos municípios da carteira dela; a SPE e a gestora pedagógica consultam (F-2).
 *
 * O nome do município não é link: o coordenador não abre a Ficha (D5).
 */
import { useEffect, useId, useRef, useState, type FormEvent, type JSX, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';

import { CLASSE_CAMPO, CLASSE_ROTULO, formatarDia } from '../ica/componentes/estilos';
import { VISUAL_SEMAFORO, type TomSemaforo } from '../visual';
import { periodoDoCiclo } from './calendario';
import { coordenadorDaDemonstracao } from './cicloDoCoordenador';
import { nomeDoMunicipio } from './componentes/corEAlerta';
import {
  CAMPO_DA_FICHA,
  ErroDoCampo,
  faltasDaOcorrencia,
  HouveOcorrencia,
  SEM_OCORRENCIA,
  SeloFamilia,
  useOcorrenciaDaFicha,
  type OcorrenciaDaFicha,
} from './componentes/PecasDoCoordenador';
import { Bolinha, BotaoPrincipal, BotaoSecundario, CartaoZona, ComoLerEstaTela, Selo, SeloPrazo } from './componentes/PecasDoDesenho';
import { situacaoDoPrazo, useGestoraDaDemo } from './listaDeTarefas';
import { RAIZ, usePerfil } from './navegacao';
import {
  articulacaoAguarda,
  articulacaoDesde,
  articulacaoLiberada,
  confirmarAlinhamento,
  gerarPlano,
  informarAlinhamento,
  iniciosNoMunicipio,
  passosDoInicio,
  prazosDaArticulacao,
  PRAZOS_DO_INICIO,
  previaDoPlano,
  registrarContato,
  type InicioNoMunicipio as Inicio,
  type ResultadoDoContato,
} from './registroDoCoordenador';
import { ROTULO_CANAL } from './regras';
import { useSemaforoDemo } from './SemaforoDemoContext';
import type { CanalOcorrencia } from './tipos';

type Formato = 'remota' | 'presencial';

const curta = (data: string): string => formatarDia(data).slice(0, 5);
const FORMATO: Readonly<Record<Formato, string>> = { remota: 'Virtual', presencial: 'Presencial' };
const RESULTADOS: Readonly<Record<ResultadoDoContato, string>> = {
  marcada: 'Reunião de articulação marcada',
  sem_data: 'Ainda sem data',
  sem_contato: 'Sem contato',
};
const QUEM = 'Coordenador(a) / gestor(a) de referência';
const APOIO = { color: VISUAL_SEMAFORO.apoio };
/** O que falta na data de um registro: vazia, depois de hoje ou antes do que o permite. */
function faltaNaData(data: string, hoje: string, desde: string, oQue: string): string | false {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return 'Informe a data (dia, mês e ano).';
  if (data > hoje) return `A data não pode ser depois de hoje (${formatarDia(hoje)}).`;
  return data < desde && `A data não pode ser antes de ${formatarDia(desde)} (${oQue}).`;
}

/** Um campo com o rótulo em cima e o erro embaixo (WCAG 3.3.1); o controle usa o `id` de `ligar`. */
function Campo({ id, rotulo, erro, children }: { id: string; rotulo: string; erro?: string | undefined; children: ReactNode }): JSX.Element {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={CLASSE_ROTULO}>
        {rotulo}
      </label>
      {children}
      {erro && <ErroDoCampo id={`${id}-erro`}>{erro}</ErroDoCampo>}
    </div>
  );
}

const marcarErro = (id: string, erro: string | undefined) => (erro ? { 'aria-invalid': true, 'aria-describedby': `${id}-erro` } : {});

/** O foco vai ao primeiro campo com erro (WCAG 3.3.1), depois que o React marca o `aria-invalid`. */
function focarOErro(form: HTMLFormElement): void {
  window.setTimeout(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(), 0);
}

/** O cartão de uma ação (3 ou 4): o selo da família, o título, a situação, quem faz e até quando. */
function CartaoDaAcao({
  titulo,
  selo,
  tom,
  prazo,
  destaque = false,
  children,
}: {
  titulo: string;
  selo: ReactNode;
  tom: TomSemaforo;
  prazo: string;
  destaque?: boolean;
  children: ReactNode;
}): JSX.Element {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="min-w-0 rounded-[10px] border border-solid p-3"
      style={{ borderColor: destaque ? '#b37d00' : VISUAL_SEMAFORO.borda, background: destaque ? VISUAL_SEMAFORO.linhaOcorrencia : '#fff' }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <SeloFamilia familia="E" tamanho={26} />
        <h3 id={id} className="m-0 min-w-0 text-base font-bold">
          {titulo}
        </h3>
        <span className="ml-auto">
          <Selo tom={tom}>{selo}</Selo>
        </span>
      </div>
      <p className="m-0 mb-3 mt-1 text-sm" style={APOIO}>
        {QUEM} · <span aria-hidden="true">⏱</span> <em style={{ color: VISUAL_SEMAFORO.link }}>{prazo}</em>
      </p>
      {children}
    </section>
  );
}

/** Ação 3: o 1º contato com a SME. "Sem contato" registra a tentativa e a ação continua aberta. */
function FormularioDoContato({ inicio, aoRegistrar }: { inicio: Inicio; aoRegistrar: (aviso: string) => void }): JSX.Element {
  const { dados, registrarDoCoordenador } = useSemaforoDemo();
  const { perfil } = usePerfil();
  const hoje = dados.data_referencia;
  const id = useId();
  const [data, setData] = useState('');
  const [canal, setCanal] = useState<CanalOcorrencia>('telefone');
  const [comQuem, setComQuem] = useState('');
  const [resultado, setResultado] = useState<ResultadoDoContato>('marcada');
  const [reuniao, setReuniao] = useState('');
  const [formato, setFormato] = useState<Formato>('remota');
  const [tentou, setTentou] = useState(false);
  const marcada = resultado === 'marcada';
  const exigeQuem = resultado !== 'sem_contato';
  const faltas = {
    data: faltaNaData(data, hoje, inicio.informado.data, 'o dia em que o coordenador foi informado'),
    comQuem: exigeQuem && comQuem.trim() === '' && 'Diga com quem falou na SME.',
    reuniao: marcada && (reuniao === '' ? 'Informe a data da reunião.' : reuniao < data && 'A reunião não pode ser antes do contato.'),
  };
  const erro = (campo: keyof typeof faltas): string | undefined => (tentou && faltas[campo]) || undefined;

  const enviar = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    setTentou(true);
    if (Object.values(faltas).some(Boolean)) {
      focarOErro(e.currentTarget);
      return;
    }
    registrarDoCoordenador((c) =>
      registrarContato(c, inicio, { data, canal, com_quem: comQuem.trim(), resultado, ...(marcada && { reuniao: { data: reuniao, modalidade: formato } }) }, hoje),
    );
    // Sem contato, o formulário fica e recomeça; nos outros, ele dá lugar ao resumo.
    setData('');
    setTentou(false);
    const gestora = dados.pessoas.find((p) => p.id === dados.municipios.find((m) => m.id === inicio.municipio)?.gestora_referencia)?.nome;
    aoRegistrar(
      resultado === 'sem_contato'
        ? `Tentativa de contato registrada em ${curta(data)} (sem contato). A ação 3 continua aberta.`
        : `1º contato com a SME registrado em ${curta(data)}.${marcada ? ' A ação 4 já abre com a data e o formato.' : ''}${
            perfil.chave === 'coordenador' && gestora ? ` O(A) gestor(a) de referência, ${gestora}, seria avisado(a) agora; no protótipo, nada é enviado.` : ''
          }`,
    );
  };

  return (
    <form noValidate onSubmit={enviar} className="space-y-3">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] items-start gap-3">
        <Campo id={`${id}-data`} rotulo="Data do contato *" erro={erro('data')}>
          <input id={`${id}-data`} type="date" max={hoje} className={CAMPO_DA_FICHA} value={data} onChange={(e) => setData(e.target.value)} aria-required="true" {...marcarErro(`${id}-data`, erro('data'))} />
        </Campo>
        <Campo id={`${id}-canal`} rotulo="Canal *">
          <select id={`${id}-canal`} className={CAMPO_DA_FICHA} value={canal} onChange={(e) => setCanal(e.target.value as CanalOcorrencia)} aria-required="true">
            {Object.entries(ROTULO_CANAL).map(([valor, texto]) => (
              <option key={valor} value={valor}>
                {texto}
              </option>
            ))}
          </select>
        </Campo>
        <Campo id={`${id}-quem`} rotulo={exigeQuem ? 'Com quem falou na SME *' : 'Com quem falou na SME'} erro={erro('comQuem')}>
          <input id={`${id}-quem`} className={CAMPO_DA_FICHA} placeholder="Nome e cargo" value={comQuem} onChange={(e) => setComQuem(e.target.value)} aria-required={exigeQuem || undefined} {...marcarErro(`${id}-quem`, erro('comQuem'))} />
        </Campo>
      </div>
      <fieldset className="m-0 min-w-0 border-0 p-0 text-sm">
        <legend className={`${CLASSE_ROTULO} float-left mr-3 flex min-h-11 items-center`}>Resultado *</legend>
        {(Object.keys(RESULTADOS) as ResultadoDoContato[]).map((r) => (
          <label key={r} className="mr-3 inline-flex min-h-11 cursor-pointer items-center gap-1.5">
            <input type="radio" className="size-4 shrink-0" name={`${id}-resultado`} checked={resultado === r} onChange={() => setResultado(r)} />
            {RESULTADOS[r]}
          </label>
        ))}
      </fieldset>
      {marcada && (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] items-end gap-3">
          <Campo id={`${id}-reuniao`} rotulo="Data da reunião de articulação *" erro={erro('reuniao')}>
            <input id={`${id}-reuniao`} type="date" min={data} className={CAMPO_DA_FICHA} value={reuniao} onChange={(e) => setReuniao(e.target.value)} aria-required="true" {...marcarErro(`${id}-reuniao`, erro('reuniao'))} />
          </Campo>
          <Campo id={`${id}-formato`} rotulo="Formato">
            <select id={`${id}-formato`} className={CAMPO_DA_FICHA} value={formato} onChange={(e) => setFormato(e.target.value as Formato)}>
              {Object.entries(FORMATO).map(([valor, texto]) => (
                <option key={valor} value={valor}>
                  {texto}
                </option>
              ))}
            </select>
          </Campo>
          <p className="m-0 text-sm italic" style={APOIO}>
            A data e o formato já seguem preenchidos para a ação 4.
          </p>
        </div>
      )}
      <div className="flex justify-end">
        <BotaoPrincipal htmlType="submit" className="min-h-11">
          Registrar 1º contato
        </BotaoPrincipal>
      </div>
    </form>
  );
}

/**
 * Ação 4: a reunião de articulação, que grava o início em sala e gera o plano (N48). Travada até a ação 3, a data do
 * alinhamento e o dia dele e o da reunião marcada (`articulacaoLiberada`); com a reunião marcada no 1º contato, abre com
 * a data e o formato dela.
 */
function FormularioDaArticulacao({ inicio, aoRegistrar }: { inicio: Inicio; aoRegistrar: (aviso: string) => void }): JSX.Element {
  const { dados, registrarDoCoordenador } = useSemaforoDemo();
  const ocorrenciaDaFicha = useOcorrenciaDaFicha();
  const hoje = dados.data_referencia;
  const id = useId();
  const marcada = inicio.contatoFeito?.reuniao_marcada;
  const [data, setData] = useState(marcada?.data ?? '');
  const [formato, setFormato] = useState<Formato>(marcada?.modalidade === 'presencial' ? 'presencial' : 'remota');
  const [sala, setSala] = useState('');
  const [linha, setLinha] = useState('');
  const [ocorrencia, setOcorrencia] = useState<OcorrenciaDaFicha>(SEM_OCORRENCIA);
  const [tentou, setTentou] = useState(false);
  const [erroGeral, setErroGeral] = useState<string[]>([]);
  const liberada = articulacaoLiberada(inicio, hoje);
  const espera = articulacaoAguarda(inicio, hoje);
  const desde = articulacaoDesde(inicio);
  const faltas = {
    data: faltaNaData(data, hoje, desde.data, desde.oQue),
    sala: sala === '' ? 'Informe o início do trabalho em sala com o material.' : sala < data && 'O início em sala não pode ser antes da reunião.',
  };
  const erro = (campo: keyof typeof faltas): string | undefined => (tentou && faltas[campo]) || undefined;

  const enviar = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    setTentou(true);
    if (Object.values(faltas).some(Boolean) || Object.keys(faltasDaOcorrencia(ocorrencia)).length > 0) {
      focarOErro(e.currentTarget);
      return;
    }
    const oc = ocorrenciaDaFicha(inicio.municipio, data, ocorrencia);
    if (!oc.ok) {
      setErroGeral(oc.erros);
      return;
    }
    registrarDoCoordenador((c) =>
      gerarPlano(c, inicio, sala, { data, modalidade: formato, conduzido_por: 'coordenador', evidencia: linha.trim() || 'ata da reunião', houve_ocorrencia: ocorrencia.houve }),
    );
    aoRegistrar(
      `Reunião de articulação registrada em ${formatarDia(data)}, com o início em sala em ${formatarDia(sala)}. O plano do município foi gerado.${oc.aviso ? ` ${oc.aviso}` : ''}`,
    );
  };

  return (
    <form noValidate onSubmit={enviar}>
      {!liberada && (
        <p id={`${id}-trava`} className="m-0 mb-3 text-sm">
          {espera === null ? (
            <>
              Libera depois do 1º contato (ação 3) e com a data da reunião de alinhamento, informada em &quot;Prazos e situação&quot;: o plano conta
              as datas a partir dela.
            </>
          ) : (
            `${
              espera.oQue === 'reuniao'
                ? `A reunião de articulação está marcada para ${formatarDia(espera.data)}. O registro libera nesse dia, já com a data e o formato`
                : `A reunião de alinhamento está marcada para ${formatarDia(espera.data)}. O registro da articulação libera nesse dia`
            }; nesta demonstração, hoje é ${formatarDia(hoje)}.`
          )}
        </p>
      )}
      <fieldset disabled={!liberada} className="m-0 min-w-0 space-y-3 border-0 p-0">
        <div className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] items-start gap-3">
          <Campo id={`${id}-data`} rotulo="Data *" erro={erro('data')}>
            <input id={`${id}-data`} type="date" min={desde.data} max={hoje} className={CAMPO_DA_FICHA} value={data} onChange={(e) => setData(e.target.value)} aria-required="true" {...marcarErro(`${id}-data`, erro('data'))} />
          </Campo>
          <Campo id={`${id}-formato`} rotulo="Formato *">
            <select id={`${id}-formato`} className={CAMPO_DA_FICHA} value={formato} onChange={(e) => setFormato(e.target.value as Formato)} aria-required="true">
              {Object.entries(FORMATO).map(([valor, texto]) => (
                <option key={valor} value={valor}>
                  {texto}
                </option>
              ))}
            </select>
          </Campo>
          <Campo id={`${id}-sala`} rotulo="Início do trabalho em sala *" erro={erro('sala')}>
            <input id={`${id}-sala`} type="date" min={data} className={CAMPO_DA_FICHA} value={sala} onChange={(e) => setSala(e.target.value)} aria-required="true" {...marcarErro(`${id}-sala`, erro('sala'))} />
          </Campo>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-[1_1_18rem]">
            <label htmlFor={`${id}-linha`} className={CLASSE_ROTULO}>
              Quem participou pela SME e o que foi pactuado (uma linha)
            </label>
            <input
              id={`${id}-linha`}
              className={CAMPO_DA_FICHA}
              value={linha}
              maxLength={140}
              placeholder="[participantes e cronograma pactuado]"
              onChange={(e) => setLinha(e.target.value)}
            />
          </div>
          {/* Aberta, a ocorrência ganha a linha inteira. */}
          <div className={`min-w-0 ${ocorrencia.houve ? 'basis-full' : ''}`}>
            <HouveOcorrencia valor={ocorrencia} aoMudar={setOcorrencia} mostrarErros={tentou} />
          </div>
        </div>
        {erroGeral.length > 0 && (
          <div role="alert">
            {erroGeral.map((x, i) => (
              <ErroDoCampo key={x} id={`${id}-geral-${i}`}>
                {x}
              </ErroDoCampo>
            ))}
          </div>
        )}
        <div className="flex justify-end">
          <BotaoPrincipal htmlType="submit" className="min-h-11" disabled={!liberada} {...(!liberada && { 'aria-describedby': `${id}-trava` })}>
            Registrar e gerar o plano
          </BotaoPrincipal>
        </div>
      </fieldset>
    </form>
  );
}

/**
 * A data do alinhamento (E-4): a gestora cria; o coordenador confirma a que ela criou. O botão some ao confirmar, e o
 * foco fica no item da linha do tempo (WCAG 2.4.3).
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
          if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || data < inicio.informado.data) {
            setErro(`Informe uma data a partir de ${formatarDia(inicio.informado.data)}.`);
            focarDepois(() => document.getElementById('inicio-alinhamento'));
            return;
          }
          registrarDoCoordenador((c) => informarAlinhamento(c, inicio, data, hoje));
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
        {erro && <ErroDoCampo id="inicio-alinhamento-erro">{erro}</ErroDoCampo>}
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
          const item = e.currentTarget.closest('li');
          registrarDoCoordenador((c) => confirmarAlinhamento(c, inicio, hoje));
          focarDepois(() => item);
        }}
      >
        Confirmar a data
      </BotaoSecundario>
    );
  }
  return null;
}

interface ItemDoTempo {
  titulo: string;
  detalhe: string;
  feito: boolean;
  /** O prazo da ação ainda aberta, para o selo. */
  prazo?: string | undefined;
  extra?: ReactNode;
}

/** Z3: a linha do tempo do início, na vertical. Feito em verde, o primeiro que falta em âmbar, o resto em cinza. */
function LinhaDoInicio({ itens, hoje }: { itens: readonly ItemDoTempo[]; hoje: string }): JSX.Element {
  const atual = itens.findIndex((i) => !i.feito);
  return (
    <ol className="m-0 list-none p-0">
      {itens.map((item, k) => (
        <li
          key={item.titulo}
          // Fora da ordem do Tab: recebe o foco quando o botão dele some (o "Confirmar a data", WCAG 2.4.3).
          tabIndex={-1}
          className="relative flex gap-3 pb-3 last:pb-0"
          {...(k === atual && { 'aria-current': 'step' as const })}
        >
          {/* O fio entre as bolinhas: enfeite. */}
          {k < itens.length - 1 && <span aria-hidden="true" className="absolute bottom-0 left-[10px] top-6 w-px" style={{ background: VISUAL_SEMAFORO.caixaBorda }} />}
          <span
            aria-hidden="true"
            className="mt-0.5 inline-flex size-[22px] shrink-0 items-center justify-center rounded-full border-2 border-solid text-xs font-bold text-white"
            style={{
              borderColor: item.feito ? VISUAL_SEMAFORO.principal : k === atual ? '#b37d00' : VISUAL_SEMAFORO.borda,
              background: item.feito ? VISUAL_SEMAFORO.principal : k === atual ? '#e3a008' : '#fff',
            }}
          >
            {item.feito ? '✓' : ''}
          </span>
          <div className="min-w-0">
            <p className="m-0 font-semibold">
              {item.titulo}{' '}
              {/* O selo só no passo de agora, como no desenho; nos outros, só quando vence. */}
              {!item.feito && item.prazo !== undefined && (k === atual || item.prazo < hoje) && (
                <SeloPrazo situacao={situacaoDoPrazo(item.prazo, hoje)} />
              )}
              {item.feito && <span className="sr-only">: feito</span>}
            </p>
            <p className="m-0 text-sm" style={APOIO}>
              {item.detalhe}
            </p>
            {item.extra}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** "Como ler esta tela" e "Por que assim" (desenho de 07/12, p. 8, coluna da direita), com o texto do PDF. */
export function ComoLerInicio(): JSX.Element {
  return (
    <ComoLerEstaTela
      itens={[
        { titulo: 'Qual município:', texto: 'o aviso de chegada, quem informou, quem acompanha e as ações 1 e 2 já feitas na Tela 8.' },
        {
          titulo: 'Seus registros:',
          texto:
            'as duas ações do coordenador, uma abaixo da outra. A ação 3 fica aberta; a ação 4 libera depois dela, já com a data e o formato combinados.',
        },
        { titulo: 'Prazos e situação:', texto: 'a linha do tempo do início, do que já foi feito até o plano, com o prazo de cada etapa.' },
        { titulo: 'Prévia do plano:', texto: 'as primeiras datas que o sistema vai calcular a partir do alinhamento e do início em sala.' },
        { titulo: 'O que acontece:', texto: 'quem é avisado e o que abre a cada registro.' },
      ]}
      porQue="Uma tela só, do aviso de chegada ao plano gerado. O coordenador não troca de página nem digita duas vezes: o que registra no 1º contato já preenche a reunião de articulação, e os prazos ficam sempre à vista. A articulação não conta no Indicador 3, mas fixa as datas de que todo o plano depende."
    />
  );
}

/** A chave refaz a tela quando o `:id` muda: a confirmação e o que ficou preenchido são de um município só. */
export default function InicioNoMunicipio(): JSX.Element {
  const { id } = useParams();
  return <TelaDoInicio key={id} />;
}

function TelaDoInicio(): JSX.Element {
  const { dados, parametrosDaData } = useSemaforoDemo();
  const { perfil } = usePerfil();
  const gestoraDaDemo = useGestoraDaDemo().gestora;
  const daGestora = perfil.chave === 'gestora_referencia';
  const ehCoordenador = perfil.chave === 'coordenador';
  // As ações 3 e 4 são do coordenador ou da gestora de referência; a SPE e a gestora pedagógica consultam (F-2).
  const registra = ehCoordenador || daGestora;
  // d3 p4: as datas-âncora são "E, V" da SPE e da gestora operacional (o perfil "spe"), em qualquer município.
  const editaAncora = daGestora || perfil.chave === 'spe';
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
  const [aviso, setAviso] = useState('');
  // WCAG 2.4.3: o formulário some (ou recomeça) ao registrar; o foco vai para o que ele gravou.
  const refAviso = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (aviso) refAviso.current?.focus();
  }, [aviso]);

  if (!m || !inicio) {
    return (
      <p role="note" className="m-0 rounded-[10px] border border-solid p-4" style={{ background: VISUAL_SEMAFORO.caixa, borderColor: VISUAL_SEMAFORO.caixaBorda }}>
        Este município não tem início no município em andamento{registra ? ' na sua carteira' : ''}.{' '}
        <Link to={`${RAIZ}/${ehCoordenador ? 'coordenador' : 'tarefas'}`}>{ehCoordenador ? 'Voltar ao meu ciclo' : 'Voltar às Tarefas'}</Link>
      </p>
    );
  }

  const hoje = dados.data_referencia;
  const nomeCoordenador = dados.coordenadores.find((c) => c.id === inicio.coordenador)?.nome ?? 'o coordenador';
  const gestora = dados.pessoas.find((p) => p.id === m.gestora_referencia)?.nome ?? '—';
  const projeto = m.projetos.filter((p) => p.coordenador === inicio.coordenador).map((p) => p.nome).join(', ') || '—';
  const comercial = inicio.informado.comercial;
  const tipo = comercial?.nova_venda ? 'Nova venda' : 'Novo município';
  const { contatoFeito, articulacaoFeita, alinhamento } = inicio;
  const prazos = alinhamento ? prazosDaArticulacao(alinhamento.data) : null;
  const previa = alinhamento ? previaDoPlano(alinhamento.data) : null;
  const marcada = contatoFeito?.reuniao_marcada;
  const liberada = articulacaoLiberada(inicio, hoje);
  const espera = articulacaoAguarda(inicio, hoje);
  const seloDaAcao4 = articulacaoFeita
    ? 'feita'
    : !contatoFeito
      ? 'libera após a ação 3'
      : !alinhamento
        ? 'aguarda o alinhamento'
        : espera === null
          ? 'fazer agora'
          : espera.oQue === 'reuniao'
            ? `aguarda a reunião de ${curta(espera.data)}`
            : `aguarda o alinhamento (${curta(espera.data)})`;
  const tentativas = inicio.contato.tentativas ?? [];
  // As ações que o N48 gerou (5 a 32): as do par criadas depois da articulação, sem olhar a data delas.
  const plano = articulacaoFeita
    ? dados.acoes_plano.filter((a) => a.municipio === inicio.municipio && a.coordenador === inicio.coordenador && a.id > inicio.articulacao.id && a.acao >= 5)
    : [];
  const azul = VISUAL_SEMAFORO.azul;

  const itens: ItemDoTempo[] = [
    ...(comercial
      ? [{ titulo: 'Ações 1 e 2 · Relacionamento e Comercial', detalhe: `concluídas em ${curta(comercial.boas_vindas)}`, feito: true }]
      : []),
    {
      titulo: 'Ação 3 · 1º contato',
      detalhe: contatoFeito
        ? `feito em ${curta(contatoFeito.data)}`
        : `até ${curta(inicio.contato.prazo)} · ${parametrosDaData(inicio.informado.data).dias_uteis_primeiro_contato_sme} dias úteis após ser informado`,
      feito: contatoFeito !== null,
      prazo: inicio.contato.prazo,
    },
    {
      titulo: 'Reunião de alinhamento',
      detalhe: `${alinhamento ? curta(alinhamento.data) : 'a informar'} · data-âncora informada pela gestão`,
      // Com a reunião de articulação registrada, a data já foi usada: o plano nasceu dela.
      feito: passosDoInicio(inicio, hoje)[1] === 'feito' || articulacaoFeita !== null,
      extra: !articulacaoFeita && (ehCoordenador || editaAncora) && <AcaoDoAlinhamento inicio={inicio} daGestora={editaAncora} />,
    },
    {
      titulo: 'Ação 4 · Reunião de articulação',
      detalhe: articulacaoFeita
        ? `feita em ${curta(articulacaoFeita.data)}`
        : `${PRAZOS_DO_INICIO.articulacao.remota} dias úteis após o alinhamento (virtual) ou ${PRAZOS_DO_INICIO.articulacao.presencial} (presencial)`,
      feito: articulacaoFeita !== null,
      prazo: alinhamento ? inicio.articulacao.prazo : undefined,
    },
    {
      titulo: 'Plano do município',
      detalhe: 'automático, ao registrar a ação 4',
      feito: articulacaoFeita !== null,
    },
  ];

  return (
    <div className="space-y-4">
      {/* Z1: o aviso de chegada. */}
      <section aria-labelledby="inicio-z1" className="flex items-start gap-3 rounded-[10px] border border-dashed p-3" style={{ borderColor: azul.borda, background: azul.fundo }}>
        <span className="pt-1">
          <Bolinha numero={1} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h2 id="inicio-z1" className="m-0 min-w-0 text-lg font-bold">
              <span aria-hidden="true">🔔 </span>
              {tipo}
              {ehCoordenador ? ' na sua carteira' : ` na carteira de ${nomeCoordenador}`}: <span style={{ color: azul.texto }}>{nomeDoMunicipio(m)}</span>
            </h2>
            <span className="rounded-[14px] bg-white px-2.5 py-0.5 text-sm font-semibold" style={{ color: azul.texto }}>
              {tipo}
            </span>
            <span className="ml-auto">
              <Selo tom="amarelo">Atividade inicial · antes de qualquer formação</Selo>
            </span>
          </div>
          <p className="m-0 mt-1 text-sm" style={{ color: azul.texto }}>
            Informado em {formatarDia(inicio.informado.data)} pela Gerência de Relacionamento (Tela 8) · gestor(a) de referência: {gestora} ·
            coleção/projeto: {projeto}
          </p>
          {comercial && (
            <p className="m-0 mt-2 flex flex-wrap items-center gap-2 text-sm">
              Já feito pelo Relacionamento e Comercial:
              <Selo tom="verde">
                <span aria-hidden="true">✓ </span>Ação 1 · materiais entregues {curta(comercial.entrega)}
              </Selo>
              <Selo tom="verde">
                <span aria-hidden="true">✓ </span>Ação 2 · boas-vindas {curta(comercial.boas_vindas)}
              </Selo>
            </p>
          )}
        </div>
      </section>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        {/* Z2: as ações 3 e 4. */}
        <CartaoZona numero={2} titulo="Seus registros de início" ajuda="família E · Articulação com a SME · ações 3 e 4 do Plano de Ação">
          {/* WCAG 2.4.3 e 4.1.3: o foco vem para o que o formulário gravou, que é lido por ele. */}
          <div ref={refAviso} tabIndex={-1} className="outline-none">
            {aviso && <p className="m-0 mb-3 font-semibold">{aviso}</p>}
          </div>
          {!registra && (
            <p className="m-0 mb-3">
              As ações 3 e 4 são registradas pelo coordenador ou pela gestora de referência. Aqui você acompanha o caminho e as datas-âncora.
            </p>
          )}
          <div className="space-y-3">
            <CartaoDaAcao
              titulo="Ação 3 · 1º contato com a SME"
              selo={contatoFeito ? 'feito' : 'fazer agora'}
              tom={contatoFeito ? 'verde' : 'amarelo'}
              prazo={`até ${curta(inicio.contato.prazo)}`}
              destaque={!contatoFeito}
            >
              {tentativas.length > 0 && (
                <p className="m-0 mb-3 text-sm">
                  Tentativas sem contato: {tentativas.map((t) => `${curta(t.data)} (${ROTULO_CANAL[t.canal]})`).join(', ')}.
                </p>
              )}
              {contatoFeito ? (
                <p className="m-0">
                  Registrado em {formatarDia(contatoFeito.data)}
                  {contatoFeito.canal && ` (${ROTULO_CANAL[contatoFeito.canal]})`}.{' '}
                  {marcada
                    ? `Reunião de articulação marcada para ${curta(marcada.data)} (${FORMATO[marcada.modalidade === 'presencial' ? 'presencial' : 'remota'].toLowerCase()}).`
                    : 'Reunião de articulação ainda sem data.'}
                </p>
              ) : (
                registra && <FormularioDoContato inicio={inicio} aoRegistrar={setAviso} />
              )}
            </CartaoDaAcao>
            <CartaoDaAcao
              titulo="Ação 4 · Reunião de articulação com a SME"
              selo={seloDaAcao4}
              tom={articulacaoFeita ? 'verde' : liberada ? 'amarelo' : 'neutro'}
              prazo={prazos ? `até ${curta(prazos.remota)} (virtual) ou ${curta(prazos.presencial)} (presencial)` : 'depois do alinhamento'}
              destaque={!articulacaoFeita && liberada}
            >
              {articulacaoFeita ? (
                <p className="m-0">
                  Registrada em {formatarDia(articulacaoFeita.data)}, com o início em sala em{' '}
                  {inicio.inicioEmSala ? formatarDia(inicio.inicioEmSala.data) : '—'}.
                </p>
              ) : (
                // A chave refaz o formulário quando o 1º contato é registrado: é aí que a data e o formato chegam.
                registra && <FormularioDaArticulacao key={contatoFeito?.id ?? 0} inicio={inicio} aoRegistrar={setAviso} />
              )}
            </CartaoDaAcao>
          </div>
        </CartaoZona>

        <div className="space-y-4">
          <CartaoZona numero={3} titulo="Prazos e situação">
            <LinhaDoInicio itens={itens} hoje={hoje} />
          </CartaoZona>

          <CartaoZona numero={4} titulo="Prévia do plano" ajuda="aparece ao registrar a ação 4">
            <ul className="m-0 list-none space-y-2 p-0">
              {(
                [
                  ['A', 'Ação 5 · 1ª formação', previa ? <strong key="d">até {curta(previa.primeira)}</strong> : 'depois do alinhamento'],
                  ['B', 'Ação 6 · feedback', `${PRAZOS_DO_INICIO.feedback} dias úteis depois`],
                  ['A', 'Ação 7 · 2ª formação', '30 dias úteis após a 1ª'],
                ] as const
              ).map(([familia, nome, quando]) => (
                // Sem caber numa linha, o prazo desce e fica à direita.
                <li key={nome} className="flex flex-wrap items-baseline gap-x-2">
                  <SeloFamilia familia={familia} tamanho={24} />
                  <span>{nome}</span>
                  <span className="ml-auto text-right">{quando}</span>
                </li>
              ))}
            </ul>
            <p className="m-0 mt-3 text-sm" style={APOIO}>
              As ações 5 a 32 seguem no Painel do ciclo (Tela 7.1).
            </p>
            {plano.length > 0 && (
              <p className="m-0 mt-3 font-semibold">
                Plano gerado: {plano.length} ações com data. {ehCoordenador && <Link to={`${RAIZ}/coordenador`}>Ver no meu ciclo</Link>}
              </p>
            )}
          </CartaoZona>

          <CartaoZona numero={5} titulo="O que acontece ao registrar" fundo={VISUAL_SEMAFORO.fundo}>
            <ul className="m-0 list-none space-y-2 p-0">
              {(
                [
                  ['#2aac55', 'Ação 3:', 'o(a) gestor(a) de referência é avisado(a) e a ação 4 já abre com data e formato.'],
                  ['#2aac55', 'Ação 4:', 'o plano é gerado e o município entra no Painel do ciclo.'],
                  ['#e3a008', 'Prazo vencido:', 'a ação aparece como vencida para você e para o(a) gestor(a) de referência.'],
                ] as const
              ).map(([cor, quando, texto]) => (
                <li key={quando} className="flex gap-2">
                  <span aria-hidden="true" className="mt-[5px] inline-block size-3 shrink-0 rounded-full" style={{ background: cor }} />
                  <span>
                    <strong>{quando}</strong> {texto}
                  </span>
                </li>
              ))}
            </ul>
          </CartaoZona>
        </div>
      </div>
    </div>
  );
}
