/**
 * Tela 9 · Registro da reunião de escuta e do momento reservado (desenho V3, p. 10; especificação de fidelidade de
 * 02/12/2026, itens T9-01 a T9-09, N43, N44 e D12). DADOS SIMULADOS: o que é registrado entra no estado da sessão
 * (`useSemaforoDemo`) e a cor do município é recalculada na hora.
 *
 * - Z1: a reunião do município do endereço (`?municipio=`, o "Atas a registrar"): a marcada que já aconteceu, ainda sem
 *   ata (a mais antiga), ou uma nova, com a data escrita; a marcada para depois de hoje fica num aviso. Sem município no
 *   endereço (o menu "Registrar"), abre como na p10: uma reunião nova de hoje, no primeiro município da carteira da
 *   gestora (V2 p. 4; `?gestora=`) sem reunião esperando a ata nem reunião a menos de `dias_entre_reunioes` dias (Tela 11) (a
 *   reunião é uma por vez). O registro prende o município no endereço.
 * - Z2: duas abas; a do momento reservado, com o cadeado, só para quem o lê (V2 p. 4: a gestora de referência, a SPE
 *   e a Líder do NFP). Só a gestora de referência registra; os outros só veem. A gestora que abre pelo endereço um
 *   município de outra carteira acompanha (decisão de 04/12): sem a aba do momento reservado e sem registrar.
 * - Z3 a Z5: a pauta e a ata, as ocorrências da reunião (fluxo único, origem "escuta") e o cronograma, registros do
 *   coordenador × confirmado: vale o confirmado (`valoresDoCiclo`). Desde o i4 p13, os números são os dos registros do
 *   coordenador no ciclo (fichas A e C); até o motor novo (motor1), a conta ainda lê os relatórios mensais.
 * - Z6: a regra do momento reservado, como aviso nas duas abas. Ele é escrito na aba dele (D12) e registrado à parte
 *   da ata, no dia da reunião (S9): o que foi escrito ali e não registrado não entra com a ata.
 * - Registrada a ata, a reunião fica na tela, com as Z3 a Z5 só para leitura (a Z5 com o cronograma em vigor), e o
 *   momento reservado dela ainda pode entrar. Outra reunião no mesmo município só depois de `dias_entre_reunioes` dias (Tela 11):
 *   o município com reunião feita há menos tempo (o filtro, o `?municipio=`) abre essa reunião, só para leitura, com a
 *   data em que a próxima pode entrar.
 */
import { useEffect, useId, useRef, useState, type FormEvent, type JSX, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { LockOutlined } from '@ant-design/icons';

import { CLASSE_CAMPO, CLASSE_ROTULO, formatarDia } from '../ica/componentes/estilos';
import { VISUAL_SEMAFORO } from '../visual';
import { coordenadoresDoMunicipio, nomeDoMunicipio, sugeridaAgora, type Retorno } from './componentes/corEAlerta';
import {
  AbaConfidencial,
  Bolinha,
  BotaoPrincipal,
  BotaoSecundario,
  CartaoZona,
  ComoLerEstaTela,
  LinhaDeFiltros,
  PilulaCor,
  Selo,
  SeloNeutro,
  SeloPrazo,
} from './componentes/PecasDoDesenho';
import { AvisoQuemVe, RetornoDoRegistro } from './componentes/PecasDoRegistro';
import { cronogramaDoMunicipio, percentualDe, relatadoAteAReuniao } from './coordenador';
import {
  periodoDoCiclo,
  type MunicipioSemaforo,
  type OcorrenciaDaEscuta,
  type ReuniaoEscuta,
} from './dados';
import { RAIZ, usePerfil, type ChavePerfil } from './navegacao';
import { gestoraDaDemonstracao } from './rede';
import { corCronograma, diasUteis, duasCasas, periodicidadeDaCor, prazoDaAta, ROTULO_COR, somarDias } from './regras';
import {
  reuniaoEsperandoAta,
  reuniaoFeitaPerto,
  reuniaoSoParaLeitura,
  ROTULO_NUMERO,
  useSemaforoDemo,
  type RascunhoEscuta,
  type ResultadoDaEscuta,
} from './SemaforoDemoContext';
import type { NumerosCronograma, TipoOcorrencia } from './tipos';
import { useEstadoDaFicha } from './voltarDaFicha';

const { apoio, tons } = VISUAL_SEMAFORO;

const COMO_LER = [
  { titulo: 'Que reunião é esta:', texto: 'município, cor atual (que define se a escuta é semestral ou trimestral), duração e prazo da ata.' },
  { titulo: 'Duas partes, duas abas:', texto: 'a reunião aberta e o momento reservado, este com cadeado e acesso restrito.' },
  { titulo: 'Pauta e ata:', texto: 'o registro da conversa e os encaminhamentos.' },
  { titulo: 'Ocorrências:', texto: 'o que surgiu na reunião vira ocorrência no fluxo único, com origem “escuta”.' },
  { titulo: 'Confirmar o cronograma:', texto: 'os números do coordenador lado a lado com o que o município confirma. Vale o confirmado.' },
  { titulo: 'Momento reservado:', texto: 'a regra de confidencialidade fica escrita na própria tela.' },
];

/** G8: o "Como ler esta tela" e o "Por que assim" da p10, e o aviso de quem vê na versão real. */
export function ComoLerEscuta(): JSX.Element {
  return (
    <div>
      <ComoLerEstaTela
        itens={COMO_LER}
        porQue="A reunião de escuta é a fonte mais rica do Semáforo: confirma números, revela ocorrências e traz a voz do município. A tela segue a ordem da reunião e separa visualmente o que é confidencial."
      />
      <div className="mt-4">
        <AvisoQuemVe tela="escuta" />
      </div>
    </div>
  );
}

/** A pauta-padrão do desenho (p10 Z3). */
const PAUTA_PADRAO = 'Cronograma do ciclo · formações · uso das coleções · encaminhamentos';
/** Quem participa da reunião pelo município (V2: "articulador e técnicos"). */
const PARTICIPANTES_PADRAO = 'Articulador(a), técnico(a)';
/** O formato da escuta (V2, coleta 4: "online, 45 min"). */
const FORMATO = 'online · 45 min';
/** V2 p. 4: quem lê o momento reservado. */
const LEEM_O_RESERVADO: readonly ChavePerfil[] = ['gestora_referencia', 'spe', 'lider'];
const CHAVES = Object.keys(ROTULO_NUMERO) as (keyof NumerosCronograma)[];
const DATA = /^\d{4}-\d{2}-\d{2}$/;
/** Campo desligado (quem só vê) com o fundo cinza: sem ele, parece editável. */
const DESLIGADO = 'disabled:bg-[#eef0ee]';
/** O campo recusado com a borda vermelha (`tons.vermelho.texto`, 6,9:1 no branco; WCAG 1.4.11), além do aria-invalid. */
const INVALIDO = 'aria-[invalid=true]:border-2 aria-[invalid=true]:border-[#a52a26]';
const CAMPO = `${CLASSE_CAMPO} min-h-10 ${DESLIGADO} ${INVALIDO}`;

/**
 * Na tabela do cronograma, a palavra só parte com o espaçamento de texto da WCAG 1.4.12: a largura mínima (em em) fica
 * um pouco acima da palavra mais longa com a letra normal e abaixo dela com o espaçamento. Sem isso, a tabela passava
 * da borda do cartão (27 px a 1024 e 20 a 320 px; medido em 04/12).
 */
const PARTE_SO_ESPACADA = '[overflow-wrap:anywhere]';
/**
 * As Z3 e Z4 à esquerda e a Z5 à direita, 2:1. De 1280 px em diante, a Z5 tem ao menos 21rem: na fonte do Linux, com o
 * 1fr (308 px a 1280 e 323 a 1700, com o "Como ler" ao lado), "Visitas realizadas" (109 px) e "Registros" (65 px) não
 * cabiam juntos na tabela do cronograma e quebravam (medido em 05/12).
 */
const COLUNAS_DA_REUNIAO = 'grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,2fr)_minmax(21rem,1fr)] lg:items-start';
const CAMPO_BLOCO = `${CLASSE_CAMPO} block ${DESLIGADO} ${INVALIDO}`;
/** O contorno de foco dos campos e das abas, para o que não tem um (o "Remover" e o aviso que recebe o foco). */
const FOCO = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-dark';

/** A hora de agora em Fortaleza (HH:MM): o registro é feito agora, e o tempo de resposta conta daqui (decisão 50). */
const horaAgora = (): string =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Fortaleza', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());

/** Quantas formações e visitas a conta prevê. */
const previstasAte = (n: NumerosCronograma): number => n.formacoes_previstas + n.visitas_previstas;

const comoTexto = (n: NumerosCronograma): RascunhoEscuta['confirmado'] => ({
  formacoes_previstas: String(n.formacoes_previstas),
  formacoes_realizadas: String(n.formacoes_realizadas),
  visitas_previstas: String(n.visitas_previstas),
  visitas_realizadas: String(n.visitas_realizadas),
});

/** O campo vazio vira NaN: o contexto recusa com o nome do campo. */
const comoNumeros = (c: RascunhoEscuta['confirmado']): NumerosCronograma => {
  const n = (t: string): number => (t.trim() === '' ? Number.NaN : Number(t));
  return {
    formacoes_previstas: n(c.formacoes_previstas),
    formacoes_realizadas: n(c.formacoes_realizadas),
    visitas_previstas: n(c.visitas_previstas),
    visitas_realizadas: n(c.visitas_realizadas),
  };
};

const numeroValido = (n: number): boolean => Number.isInteger(n) && n >= 0;

function Campo({ id, rotulo, children }: { id: string; rotulo: string; children: ReactNode }): JSX.Element {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={CLASSE_ROTULO}>
        {rotulo}
      </label>
      {children}
    </div>
  );
}

/** Uma linha de ocorrência (p10 Z4): fundo creme, a descrição e o selo do tipo; `children` vai no fim (o "Remover"). */
function LinhaOcorrencia({ ocorrencia, children }: { ocorrencia: OcorrenciaDaEscuta; children?: ReactNode }): JSX.Element {
  return (
    <li className="flex flex-wrap items-center gap-2 rounded-lg px-3 py-2" style={{ background: VISUAL_SEMAFORO.linhaOcorrencia }}>
      <span className="min-w-0 flex-1 break-words">{ocorrencia.descricao}</span>
      {/* O leitor de tela lia "Coordenador faltou reclamação" numa frase só. */}
      <span className="sr-only">, tipo: </span>
      <Selo tom={ocorrencia.tipo === 'leve' ? 'amarelo' : 'vermelho'}>{ocorrencia.tipo === 'leve' ? 'leve' : 'reclamação'}</Selo>
      {children}
    </li>
  );
}

interface ListaProps {
  rotulo: string;
  itens: readonly OcorrenciaDaEscuta[];
  aoMudar: (itens: OcorrenciaDaEscuta[]) => void;
  /** Quem não registra vê a lista sem "+ Adicionar ocorrência" e sem "Remover". */
  somenteLeitura: boolean;
}

/** N44: as ocorrências relatadas e o "+ Adicionar ocorrência", que abre a linha nova na própria lista (descrição e tipo). */
function ListaDeOcorrencias({ rotulo, itens, aoMudar, somenteLeitura }: ListaProps): JSX.Element {
  const id = useId();
  const [aberto, setAberto] = useState(false);
  const [descricao, setDescricao] = useState('');
  const [tipo, setTipo] = useState<TipoOcorrencia>('leve');
  const [erro, setErro] = useState(false);
  const fechar = (): void => {
    setAberto(false);
    setDescricao('');
    setTipo('leve');
    setErro(false);
    document.getElementById(`${id}-mais`)?.focus();
  };
  const adicionar = (): void => {
    if (descricao.trim() === '') {
      setErro(true);
      return;
    }
    aoMudar([...itens, { descricao: descricao.trim(), tipo }]);
    fechar();
  };
  return (
    <>
      {itens.length === 0 && !aberto ? (
        // O desenho não escreve a lista vazia: só o leitor de tela ouve.
        <p className="sr-only">Nenhuma ocorrência até agora.</p>
      ) : (
        // role="list": com list-none, o VoiceOver do Safari deixa de anunciar a lista.
        <ul role="list" aria-label={rotulo} className="m-0 mb-3 list-none space-y-2 p-0">
          {itens.map((o, i) => (
            <LinhaOcorrencia key={`${i}-${o.descricao}`} ocorrencia={o}>
              {!somenteLeitura && (
                <button
                  type="button"
                  aria-label={`Remover: ${o.descricao}`}
                  className={`sem-link min-h-10 cursor-pointer border-0 bg-transparent px-1 text-sm underline ${FOCO}`}
                  onClick={() => {
                    aoMudar(itens.filter((_, j) => j !== i));
                    document.getElementById(`${id}-mais`)?.focus();
                  }}
                >
                  Remover
                </button>
              )}
            </LinhaOcorrencia>
          ))}
          {aberto && (
            // A linha nova, com o fundo das outras: a descrição no lugar do texto e o tipo no lugar do selo. Enter ou
            // "Adicionar" confirma; Esc fecha.
            <li
              id={`${id}-nova`}
              className="rounded-lg px-3 py-2"
              style={{ background: VISUAL_SEMAFORO.linhaOcorrencia }}
              onKeyDown={(e) => {
                if (e.key !== 'Escape') return;
                e.preventDefault();
                fechar();
              }}
            >
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor={`${id}-descricao`} className="sr-only">
                  Descrição da ocorrência
                </label>
                <input
                  id={`${id}-descricao`}
                  className={`${CAMPO} min-w-0 flex-1 basis-56 placeholder:text-[#6b716d]`}
                  // WCAG 2.5.3: o exemplo visível é o mesmo nome lido (quem usa comando de voz fala o que vê).
                  placeholder="Descrição da ocorrência"
                  // A linha nova só existe aberta: o foco vai para ela ao abrir (e volta ao botão ao fechar).
                  autoFocus
                  value={descricao}
                  aria-invalid={erro || undefined}
                  aria-describedby={erro ? `${id}-erro` : undefined}
                  onChange={(e) => setDescricao(e.target.value)}
                  // Enter adiciona a ocorrência, e não envia o formulário da ata.
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return;
                    e.preventDefault();
                    adicionar();
                  }}
                />
                <label htmlFor={`${id}-tipo`} className="sr-only">
                  Tipo
                </label>
                <select
                  id={`${id}-tipo`}
                  className={`${CAMPO} sm:w-auto`}
                  value={tipo}
                  aria-describedby={`${id}-tipo-ajuda`}
                  onChange={(e) => setTipo(e.target.value as TipoOcorrencia)}
                >
                  <option value="leve">Leve</option>
                  <option value="reclamacao">Reclamação</option>
                </select>
                <BotaoSecundario onClick={adicionar}>Adicionar</BotaoSecundario>
              </div>
              {/* V2 p. 8: o tipo com a ajuda na tela; a reclamação deixa o município vermelho na hora. */}
              <p id={`${id}-tipo-ajuda`} className="m-0 mt-2 text-sm" style={{ color: apoio }}>
                Leve: dúvida, ajuste de agenda ou pedido de material. Reclamação: qualquer queixa sobre o coordenador ou a
                aplicação dos projetos.
              </p>
              {erro && (
                <p id={`${id}-erro`} role="alert" className="m-0 mt-2 text-sm font-semibold" style={{ color: tons.vermelho.texto }}>
                  Escreva a descrição da ocorrência.
                </p>
              )}
            </li>
          )}
        </ul>
      )}
      {!somenteLeitura && (
        // Com a linha aberta, o botão leva à descrição e não descarta o que foi escrito: cancelar é com o Esc.
        <BotaoSecundario
          id={`${id}-mais`}
          aria-expanded={aberto}
          // Só aponta para a linha nova quando ela existe.
          aria-controls={aberto ? `${id}-nova` : undefined}
          onClick={() => (aberto ? document.getElementById(`${id}-descricao`)?.focus() : setAberto(true))}
        >
          + Adicionar ocorrência
        </BotaoSecundario>
      )}
    </>
  );
}

interface ZonaCronogramaProps {
  /** O prefixo dos ids da tabela (o rótulo de cada campo junta a linha e a coluna). */
  id: string;
  relatado: NumerosCronograma;
  /** Os números da coluna "Confirmado" (o que está escrito nos campos, ou o que a ata registrou). */
  confirmado: NumerosCronograma | undefined;
  /** O campo de cada número; sem ele, a coluna mostra o número registrado, só para leitura. */
  campo?: (chave: keyof NumerosCronograma) => ReactNode;
  /**
   * Só para leitura: o cronograma em vigor (I3, `cronogramaDoMunicipio`), o confirmado com as formações e visitas
   * previstas depois da reunião (`depois`), que entram pelos registros do coordenador.
   */
  emVigor?: { percentual: number | null; depois: number };
}

/** Z5: registros × confirmado e o "Cronograma cumprido" do confirmado (vale o confirmado). */
function ZonaCronograma({ id, relatado, confirmado, campo, emVigor }: ZonaCronogramaProps): JSX.Element {
  const { parametros } = useSemaforoDemo();
  const percentual = emVigor
    ? emVigor.percentual
    : confirmado && Object.values(confirmado).every(numeroValido)
      ? percentualDe(confirmado)
      : null;
  const cor = corCronograma(percentual, parametros);
  return (
    <CartaoZona numero={5} titulo="Confirmar o cronograma" destaque="verde">
      <p className="m-0 mb-3 text-sm" style={{ color: apoio }}>
        {campo
          ? 'Números dos registros do coordenador no ciclo (fichas A e C). Confirme ou corrija com o município.'
          : confirmado
            ? 'Números confirmados com o município na reunião.'
            : 'A reunião não confirmou os números: vale o que os registros do coordenador trazem.'}
      </p>
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr>
            <th scope="col" className="py-2 pl-0 pr-2 text-left">
              <span className="sr-only">Número</span>
            </th>
            {/* 5.5em: com 5em, "Registros" partia na fonte do Linux (65 px de texto e 62 de espaço; 05/12). */}
            <th scope="col" className={`px-1 py-2 text-left ${PARTE_SO_ESPACADA} min-w-[5.5em]`}>
              Registros
            </th>
            <th scope="col" id={`${id}-confirmado`} className={`px-1 py-2 text-left ${PARTE_SO_ESPACADA} min-w-[6.25em]`}>
              Confirmado
            </th>
          </tr>
        </thead>
        <tbody>
          {CHAVES.map((chave) => (
            <tr key={chave} className="border-0 border-t border-solid" style={{ borderColor: VISUAL_SEMAFORO.borda }}>
              <th scope="row" id={`${id}-${chave}`} className={`py-2 pl-0 pr-2 text-left align-top font-normal ${PARTE_SO_ESPACADA} min-w-[5.75em]`}>
                {/* i4 p13: a coluna dos rótulos mais estreita, "Formações / previstas" em 2 linhas; "Visitas previstas"
                    cabe numa de 1280 px em diante. A 1024 px, com o menu lateral e a
                    coluna do cartão estreita, os 4 rótulos quebram em 2 linhas (exceção da 4.2): presos numa linha, a
                    tabela passava da borda do cartão. As colunas "Registros" e "Confirmado" ficam com 4 px de cada lado
                    (o campo, com 56 px), para sobrar espaço ao rótulo. De 1440 px em diante (T9-06), o rótulo fica com
                    no máximo 7rem e o campo com 96 px, como no desenho: "Formações / previstas" em 2 linhas. */}
                <span className="block max-w-[8.5rem] min-[1440px]:max-w-[7rem]">{ROTULO_NUMERO[chave]}</span>
              </th>
              {/* No desenho, o rótulo e o número dos registros ficam no alto da linha, lado a lado. */}
              <td className="px-1 py-2 align-top tabular-nums">{relatado[chave]}</td>
              {/* Só para leitura, o confirmado fica no alto, como os registros. */}
              <td className={`px-1 py-2 tabular-nums ${campo ? '' : 'align-top'}`}>{campo ? campo(chave) : (confirmado?.[chave] ?? '—')}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {/* A partir de lg, o selo fica na linha do rótulo, como no desenho; sem espaço, quebra o rótulo, nunca a pílula. */}
      <p className="m-0 mt-3 flex flex-wrap items-center justify-between gap-2 lg:flex-nowrap">
        <span className="min-w-0">Cronograma cumprido</span>
        <span className="shrink-0 whitespace-nowrap">
          {percentual === null || cor === 'sem_dado' ? (
            <PilulaCor cor="sem_dado" />
          ) : (
            <Selo tom={cor}>
              {/* As 2 casas da decisão 30, como na Ficha e no Comitê ("89,90%"): o número que aparece é o que deu a cor. */}
              <span className="tabular-nums">{duasCasas(percentual)}%</span> ·{' '}
              {ROTULO_COR[cor].toLowerCase()}
            </Selo>
          )}
        </span>
      </p>
      {emVigor && emVigor.depois > 0 && (
        <p className="m-0 mt-2 text-sm" style={{ color: apoio }}>
          Inclui {emVigor.depois === 1 ? '1 formação ou visita prevista' : `${emVigor.depois} formações e visitas previstas`} depois da reunião,
          pelos registros do coordenador.
        </p>
      )}
    </CartaoZona>
  );
}

/** Z6: a regra do momento reservado, nas duas abas (D12). */
function AvisoReservado(): JSX.Element {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="rounded-[10px] border border-solid p-4"
      style={{ background: VISUAL_SEMAFORO.reservadoFundo, borderColor: VISUAL_SEMAFORO.reservadoBorda }}
    >
      <h2 id={id} className="m-0 mb-2 flex items-center gap-2 text-lg font-bold">
        <Bolinha numero={6} vermelha />
        {/* O cadeado de traço do desenho, na cor do texto (o emoji sai dourado). */}
        <LockOutlined aria-hidden="true" />
        Momento reservado
      </h2>
      <p className="m-0">
        15 min ao final, só com o articulador, <strong>sem o coordenador</strong>. Registro no mesmo dia.
      </p>
      <p className="m-0 mt-2 text-sm" style={{ color: tons.neutro.texto }}>
        Visível só para a gestora de referência, a SPE e a Líder do NFP. Nunca aparece para o coordenador.
      </p>
    </section>
  );
}

type Aba = 'reuniao' | 'reservado';

/** O que a ata registrada mostra na Z3, só para leitura (os campos que vieram preenchidos). */
const RESUMO_DA_ATA = [
  ['participantes', 'Participantes do município'],
  ['coordenadores_presentes', 'Coordenador(es) presentes na parte da pauta'],
  ['pauta', 'Pauta'],
  ['ata', 'Ata'],
  ['encaminhamentos', 'Encaminhamentos'],
] as const;

interface FormularioProps {
  municipio: MunicipioSemaforo;
  /** A reunião marcada que já aconteceu, ainda sem ata; `null` = a reunião é nova. */
  reuniao: ReuniaoEscuta | null;
  /** A data da reunião marcada para depois de hoje: a ata dela só abre nesse dia. */
  marcada: string | null;
  retorno: Retorno | null;
  aoRegistrar: (retorno: Retorno) => void;
  /** Trocar de aba tira o erro: os campos dele ficaram na outra aba. */
  aoTrocarDeAba: () => void;
  /**
   * A gestora da sessão não é a de referência do município (decisão de 04/12): ela acompanha, sem a aba do momento
   * reservado e sem registrar.
   */
  acompanha: boolean;
}

/** A reunião de um município: Z1 e as duas abas. Montado de novo a cada município (`key`), partindo do rascunho. */
function FormularioEscuta({ municipio, reuniao: semAta, marcada, retorno, aoRegistrar, aoTrocarDeAba, acompanha }: FormularioProps): JSX.Element {
  const { dados, situacoes, rascunhosDaEscuta, registrarAtaDaEscuta, registrarMomentoReservado, salvarRascunho, parametros, parametrosDaData } =
    useSemaforoDemo();
  const dias = parametros.dias_entre_reunioes;
  const { perfil } = usePerfil();
  const estadoDaFicha = useEstadoDaFicha();
  const id = useId();
  const hoje = dados.data_referencia;
  // Z5, coluna "Registros": o que os registros do coordenador trazem até a data da reunião (`relatadoAteAReuniao`).
  const relatadoEm = (data: string): NumerosCronograma => relatadoAteAReuniao(dados, municipio.id, dados.ciclo_atual, data);
  const padrao = (): RascunhoEscuta => ({
    data: hoje,
    participantes: PARTICIPANTES_PADRAO,
    coordenadores_presentes: coordenadoresDoMunicipio(municipio, dados.coordenadores)
      .map((c) => c.nome)
      .join(', '),
    pauta: PAUTA_PADRAO,
    ata: '',
    encaminhamentos: '',
    confirmado: comoTexto(relatadoEm(semAta?.data ?? hoje)),
    ocorrencias: [],
    percepcoes: '',
    ocorrencias_reservado: [],
  });
  const [form, setForm] = useState<RascunhoEscuta>(() => rascunhosDaEscuta[municipio.id] ?? padrao());
  // O link "momento reservado" da Ficha (`?aba=reservado`) abre a Tela 9 já na aba dele, para quem o lê (WCAG 2.4.4).
  const [busca] = useSearchParams();
  const leReservado = LEEM_O_RESERVADO.includes(perfil.chave) && !acompanha;
  const [aba, setAba] = useState<Aba>(() => (busca.get('aba') === 'reservado' && leReservado ? 'reservado' : 'reuniao'));
  const [avisoRascunho, setAvisoRascunho] = useState('');
  // O registro recusado (a ata ou o momento reservado): os campos errados ficam marcados enquanto o erro estiver na tela
  // (WCAG 3.3.1).
  const [tentou, setTentou] = useState<'ata' | 'reservado' | null>(null);
  // A reunião com a ata de hoje fica na tela, só para leitura: o momento reservado dela ainda entra nela (S9), e outra
  // reunião no município só depois de `dias_entre_reunioes` dias (Tela 11). Sem reunião esperando a ata, a que já aconteceu há
  // menos tempo (com a ata) também abre assim: a reunião nova de hoje seria recusada, e nenhuma data do campo serviria.
  const [registrada, setRegistrada] = useState<number | null>(() => reuniaoSoParaLeitura(dados.reunioes, municipio.id, hoje, dias, semAta)?.id ?? null);
  const reuniao = dados.reunioes.find((r) => r.id === registrada) ?? semAta;
  const ataEm = reuniao?.ata_em ?? null;
  const mudar = (parte: Partial<RascunhoEscuta>): void => setForm((f) => ({ ...f, ...parte }));

  // Sair do município (o filtro, o link da Ficha) guarda o que foi escrito, como o "Salvar rascunho". Sem nada escrito,
  // não guarda (`mudar` cria outro objeto).
  const inicial = useRef(form);
  const ultimo = useRef(form);
  ultimo.current = form;
  useEffect(
    () => () => {
      if (ultimo.current !== inicial.current) salvarRascunho(municipio.id, ultimo.current);
    },
    [municipio.id, salvarRascunho],
  );

  // O botão do registro some com ele: o foco vai para o que foi registrado (WCAG 2.4.3).
  const focar = useRef<string | null>(null);
  useEffect(() => {
    if (focar.current === null) return;
    document.getElementById(focar.current)?.focus();
    focar.current = null;
  });

  const situacao = situacoes.find((s) => s.municipio === municipio.id);
  const cor = situacao?.cor_vigente ?? 'verde';
  const data = reuniao?.data ?? form.data;
  // O prazo da ata da Tela 11 vale da reunião do ciclo aberto em diante (`parametrosDaData`).
  const diasDaAta = (DATA.test(data) ? parametrosDaData(data) : parametros).dias_uteis_ata;
  const prazo = DATA.test(data) ? prazoDaAta(data, parametrosDaData(data)) : null;
  const situacaoDoPrazo = prazo === null || hoje < prazo ? null : hoje === prazo ? 'vence_hoje' : 'vencida';
  const numeros = comoNumeros(form.confirmado);
  const abas: readonly Aba[] = leReservado ? ['reuniao', 'reservado'] : ['reuniao'];
  // V2 p. 4: só a gestora de referência do município registra; a SPE, a Líder, a gestora pedagógica e as outras gestoras
  // só veem.
  const registra = perfil.chave === 'gestora_referencia' && !acompanha;
  const reservadoEscrito = form.percepcoes.trim() !== '' || form.ocorrencias_reservado.length > 0;
  const erroNaTela = tentou === (aba === 'reuniao' ? 'ata' : 'reservado') && retorno !== null && !retorno.ok;
  /** Os atributos do campo que o "Registrar ata" recusou: marcado e ligado à lista de erros. */
  const marcado = (invalido: boolean): { 'aria-invalid'?: true; 'aria-describedby'?: string } =>
    erroNaTela && invalido ? { 'aria-invalid': true, 'aria-describedby': `${id}-erros` } : {};

  /** O registro com a cor de antes, para o retorno mostrar "antes → agora" (`RetornoDoRegistro`); devolve a reunião. */
  const registrar = (acao: () => ResultadoDaEscuta, titulo: string, reservado: boolean): number | null => {
    const antes = sugeridaAgora(situacoes, municipio.id);
    const aguardandoAntes = situacao?.aguardando_comite ?? false;
    const r = acao();
    if (!r.ok) {
      setTentou(reservado ? 'reservado' : 'ata');
      aoRegistrar({ ok: false, erros: r.erros });
      return null;
    }
    aoRegistrar({ ok: true, municipio: municipio.id, titulo, reservado, aguardandoAntes, ...(antes && { antes }) });
    setAvisoRascunho('');
    return r.reuniao;
  };

  const nome = nomeDoMunicipio(municipio);

  const registrarAta = (e: FormEvent): void => {
    e.preventDefault();
    // S9: o momento reservado não entra com a ata.
    if (reservadoEscrito && !reuniao?.reservado) {
      setTentou(null);
      aoRegistrar({ ok: false, erros: ['Registre antes o momento reservado, na aba "Momento reservado · confidencial": ele não entra com a ata.'] });
      return;
    }
    const { participantes, coordenadores_presentes, pauta, ata, encaminhamentos, ocorrencias } = form;
    const feita = registrar(
      () =>
        registrarAtaDaEscuta({
          municipio: municipio.id,
          reuniao: reuniao?.id ?? null,
          data,
          hora: horaAgora(),
          participantes,
          coordenadores_presentes,
          pauta,
          ata,
          encaminhamentos,
          cronograma: numeros,
          ocorrencias,
        }),
      `Ata da reunião de ${formatarDia(data)} registrada para ${nome}.`,
      false,
    );
    if (feita === null) return;
    salvarRascunho(municipio.id, null);
    const novo = padrao();
    inicial.current = novo;
    setForm(novo);
    setRegistrada(feita);
    focar.current = `${id}-ata-feita`;
  };

  const registrarReservado = (e: FormEvent): void => {
    e.preventDefault();
    const dias = DATA.test(data) ? Math.round((Date.parse(hoje) - Date.parse(data)) / 86_400_000) : 0;
    const atraso = dias > 0 ? ` O registro é no mesmo dia da reunião: este entrou ${dias === 1 ? '1 dia' : `${dias} dias`} depois.` : '';
    const feita = registrar(
      () =>
        registrarMomentoReservado({
          municipio: municipio.id,
          reuniao: reuniao?.id ?? null,
          data,
          hora: horaAgora(),
          percepcoes: form.percepcoes,
          ocorrencias: form.ocorrencias_reservado,
        }),
      `Momento reservado da reunião de ${formatarDia(data)} registrado para ${nome}.${atraso}`,
      true,
    );
    if (feita === null) return;
    mudar({ percepcoes: '', ocorrencias_reservado: [] });
    focar.current = `${id}-reservado-feito`;
  };

  const salvar = (): void => {
    salvarRascunho(municipio.id, form);
    setAvisoRascunho('Rascunho salvo. Ele fica guardado enquanto você estiver no Semáforo.');
  };

  const trocarAba = (nova: Aba): void => {
    if (nova === aba) return;
    setAba(nova);
    aoTrocarDeAba();
  };

  /** N43: as setas, Home e End trocam de aba (padrão de abas do WAI-ARIA). */
  const teclar = (e: KeyboardEvent<HTMLButtonElement>): void => {
    const i = abas.indexOf(aba);
    const destinos: Record<string, number> = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: abas.length - 1 };
    const proxima = destinos[e.key];
    if (proxima === undefined) return;
    e.preventDefault();
    const nova = abas[(proxima + abas.length) % abas.length]!;
    trocarAba(nova);
    document.getElementById(`${id}-aba-${nova}`)?.focus();
  };

  const botoes = (principal: string): JSX.Element => (
    <div>
      {/* A 320 px com o espaçamento de texto da WCAG 1.4.12, "Registrar momento reservado" passava da tela: o texto do
          botão quebra a linha (o BotaoPrincipal do desenho fixa a classe, por isso o seletor no contêiner). */}
      <div className="flex flex-wrap justify-end gap-3 [&_.ant-btn]:h-auto [&_.ant-btn]:min-h-10 [&_.ant-btn]:max-w-full [&_.ant-btn]:whitespace-normal">
        <BotaoSecundario onClick={salvar}>Salvar rascunho</BotaoSecundario>
        <BotaoPrincipal htmlType="submit">{principal}</BotaoPrincipal>
      </div>
      <p aria-live="polite" className="m-0 mt-2 text-right text-sm" style={{ color: apoio }}>
        {avisoRascunho}
      </p>
    </div>
  );

  const notaDaZ4 = (
    <p className="m-0 mt-3 text-sm" style={{ color: apoio }}>
      Cada ocorrência entra no fluxo único com origem “escuta” e conta no indicador do município.
    </p>
  );

  const abaReuniao =
    reuniao && ataEm !== null ? (
      // A reunião registrada: as Z3 a Z5 do desenho, só para leitura.
      <div className={COLUNAS_DA_REUNIAO}>
        <div className="min-w-0 space-y-4">
          <CartaoZona numero={3} titulo="Pauta e ata">
            <p id={`${id}-ata-feita`} tabIndex={-1} className={`m-0 font-semibold ${FOCO}`}>
              Ata da reunião de {formatarDia(reuniao.data)} registrada em {formatarDia(ataEm)}.
            </p>
            <dl className="m-0 mt-3 space-y-2">
              {RESUMO_DA_ATA.filter(([campo]) => reuniao[campo]).map(([campo, rotulo]) => (
                <div key={campo}>
                  <dt className="font-semibold">{rotulo}</dt>
                  <dd className="m-0 whitespace-pre-line break-words">{reuniao[campo]}</dd>
                </div>
              ))}
            </dl>
          </CartaoZona>
          <CartaoZona numero={4} titulo="Ocorrências identificadas na reunião">
            <ListaDeOcorrencias
              rotulo="Ocorrências da reunião"
              itens={dados.ocorrencias
                .filter((o) => o.municipio === reuniao.municipio && o.origem === 'reuniao_escuta' && o.data === reuniao.data)
                .map((o) => ({ descricao: o.descricao ?? '', tipo: o.tipo }))}
              aoMudar={() => undefined}
              somenteLeitura
            />
            {notaDaZ4}
          </CartaoZona>
        </div>
        <div className="min-w-0 space-y-4">
          {/* A coluna "Registros" é a que a reunião viu; o selo é o cronograma em vigor, o que dá a cor (I3). */}
          <ZonaCronograma
            id={id}
            relatado={relatadoEm(reuniao.data)}
            confirmado={reuniao.cronograma}
            emVigor={{
              percentual: cronogramaDoMunicipio(dados, municipio.id, dados.ciclo_atual, hoje).valor,
              // As previstas entre a reunião e hoje, que entram pelos registros (`cronogramaDoMunicipio`).
              depois: previstasAte(relatadoEm(hoje)) - previstasAte(relatadoEm(reuniao.data)),
            }}
          />
          <AvisoReservado />
        </div>
      </div>
    ) : (
      <form onSubmit={registrarAta} noValidate>
        {/* Quem só vê: os campos ficam desligados, e os botões de registrar saem. */}
        <fieldset
          disabled={!registra}
          className={`m-0 min-w-0 border-0 p-0 ${COLUNAS_DA_REUNIAO}`}
        >
          <div className="min-w-0 space-y-4">
            <CartaoZona numero={3} titulo="Pauta e ata">
              <div className="space-y-3">
                <Campo id={`${id}-pauta`} rotulo="Pauta">
                  <textarea id={`${id}-pauta`} rows={2} className={CAMPO_BLOCO} value={form.pauta} onChange={(e) => mudar({ pauta: e.target.value })} />
                </Campo>
                <Campo id={`${id}-ata`} rotulo="Ata">
                  <textarea
                    id={`${id}-ata`}
                    rows={3}
                    placeholder="[registro do que foi conversado]"
                    className={`${CAMPO_BLOCO} placeholder:text-[#6b716d]`}
                    value={form.ata}
                    {...marcado(form.ata.trim() === '')}
                    onChange={(e) => mudar({ ata: e.target.value })}
                  />
                </Campo>
                <Campo id={`${id}-encaminhamentos`} rotulo="Encaminhamentos">
                  <textarea
                    id={`${id}-encaminhamentos`}
                    rows={2}
                    className={CAMPO_BLOCO}
                    value={form.encaminhamentos}
                    onChange={(e) => mudar({ encaminhamentos: e.target.value })}
                  />
                </Campo>
              </div>
            </CartaoZona>
            <CartaoZona numero={4} titulo="Ocorrências identificadas na reunião">
              <ListaDeOcorrencias
                rotulo="Ocorrências da reunião"
                itens={form.ocorrencias}
                aoMudar={(ocorrencias) => mudar({ ocorrencias })}
                somenteLeitura={!registra}
              />
              {notaDaZ4}
            </CartaoZona>
          </div>
          <div className="min-w-0 space-y-4">
            <ZonaCronograma
              id={id}
              relatado={relatadoEm(DATA.test(data) ? data : hoje)}
              confirmado={numeros}
              campo={(chave) => (
                <input
                  type="number"
                  min={0}
                  step={1}
                  inputMode="numeric"
                  aria-labelledby={`${id}-${chave} ${id}-confirmado`}
                  className={`${CAMPO} max-w-14 tabular-nums min-[1440px]:max-w-24`}
                  value={form.confirmado[chave]}
                  {...marcado(!numeroValido(numeros[chave]))}
                  onChange={(e) => mudar({ confirmado: { ...form.confirmado, [chave]: e.target.value } })}
                  // Enter confirma o número, e não envia a ata: o registro não se desfaz.
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.preventDefault();
                  }}
                />
              )}
            />
            <AvisoReservado />
            {registra && botoes('Registrar ata')}
          </div>
        </fieldset>
      </form>
    );

  const registrado = reuniao?.reservado;
  const abaReservado = (
    <form onSubmit={registrarReservado} noValidate className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:items-start">
      <div className="min-w-0 space-y-4">
        <CartaoZona titulo="Registro do momento reservado">
          {registrado ? (
            <div className="space-y-3">
              <p id={`${id}-reservado-feito`} tabIndex={-1} className={`m-0 font-semibold ${FOCO}`}>
                Registrado em {formatarDia(registrado.registrado_em)}.
              </p>
              <p className="m-0 whitespace-pre-line break-words">
                <strong>Percepções do articulador:</strong> {registrado.percepcoes}
              </p>
              {registrado.ocorrencias.length > 0 && (
                <ul role="list" aria-label="Ocorrências do momento reservado" className="m-0 list-none space-y-2 p-0">
                  {registrado.ocorrencias.map((o, i) => (
                    <LinhaOcorrencia key={`${i}-${o.descricao}`} ocorrencia={o} />
                  ))}
                </ul>
              )}
            </div>
          ) : !registra ? (
            <p className="m-0">Nenhum momento reservado registrado nesta reunião.</p>
          ) : (
            <div className="space-y-3">
              <Campo id={`${id}-percepcoes`} rotulo="Percepções do articulador (confidencial)">
                <textarea
                  id={`${id}-percepcoes`}
                  rows={4}
                  className={CAMPO_BLOCO}
                  value={form.percepcoes}
                  {...marcado(form.percepcoes.trim() === '')}
                  onChange={(e) => mudar({ percepcoes: e.target.value })}
                />
              </Campo>
              <h3 className="m-0 text-base font-bold">Ocorrências</h3>
              <ListaDeOcorrencias
                rotulo="Ocorrências do momento reservado"
                itens={form.ocorrencias_reservado}
                aoMudar={(ocorrencias_reservado) => mudar({ ocorrencias_reservado })}
                somenteLeitura={false}
              />
            </div>
          )}
          <p className="m-0 mt-3 text-sm" style={{ color: apoio }}>
            As ocorrências entram no indicador do município sem o texto: o que foi dito fica só aqui.
          </p>
        </CartaoZona>
      </div>
      <div className="min-w-0 space-y-4">
        <AvisoReservado />
      </div>
      {/* Embaixo das duas colunas: o par fica lado a lado, à direita, como na p10. */}
      {registra && !registrado && <div className="lg:col-span-2">{botoes('Registrar momento reservado')}</div>}
    </form>
  );

  const ROTULO_DA_ABA: Record<Aba, ReactNode> = {
    reuniao: 'Reunião de escuta',
    reservado: <AbaConfidencial>Momento reservado · confidencial</AbaConfidencial>,
  };
  // A sigla presa ao nome: a 360 px, o título quebra nos espaços, e não no hífen ("Sobral-" / "CE").
  const nomeNoTitulo = (
    <>
      {municipio.nome}
      <span className="whitespace-nowrap">-{municipio.uf}</span>
    </>
  );

  return (
    <>
      {/* Z1 */}
      <section aria-labelledby={`${id}-z1`} className="mb-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h2 id={`${id}-z1`} className="m-0 flex items-center gap-2 text-xl font-bold">
            <Bolinha numero={1} />
            <span>
              Reunião de escuta ·{' '}
              {/* L5 e D5: o nome abre a Ficha, para quem a abre. */}
              {perfil.abreFicha ? (
                <Link to={`${RAIZ}/municipio/${municipio.id}`} state={estadoDaFicha}>
                  {nomeNoTitulo}
                </Link>
              ) : (
                nomeNoTitulo
              )}
            </span>
          </h2>
          <PilulaCor cor={cor}>{`${ROTULO_COR[cor]}: escuta ${periodicidadeDaCor(cor)}`}</PilulaCor>
          <SeloNeutro>{FORMATO}</SeloNeutro>
          <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
            {reuniao && ataEm !== null ? (
              <p className="m-0 text-sm" style={{ color: apoio }}>
                Reunião de <strong>{formatarDia(reuniao.data).slice(0, 5)}</strong> · ata registrada em{' '}
                <strong>{formatarDia(ataEm).slice(0, 5)}</strong>
              </p>
            ) : (
              <>
                <p className="m-0 text-sm" style={{ color: apoio }}>
                  Ata até <strong>{prazo === null ? '—' : formatarDia(prazo).slice(0, 5)}</strong> ({diasUteis(diasDaAta)})
                </p>
                {situacaoDoPrazo && <SeloPrazo situacao={situacaoDoPrazo} />}
              </>
            )}
          </div>
        </div>
        {reuniao && ataEm !== null && (
          <p role="note" className="m-0 mt-2 text-sm" style={{ color: apoio }}>
            Última reunião em {formatarDia(reuniao.data).slice(0, 5)}. A próxima pode ser registrada a partir de{' '}
            {formatarDia(somarDias(reuniao.data, dias)).slice(0, 5)}: a reunião é uma por vez.
          </p>
        )}
        {marcada && (
          <p role="note" className="m-0 mt-2 text-sm" style={{ color: apoio }}>
            Reunião marcada para {formatarDia(marcada)}: a ata e o momento reservado dela abrem nesse dia. Aqui entra uma reunião
            já feita.
          </p>
        )}
        {ataEm === null && (
          // A 768 px o rótulo dos coordenadores quebra em 2 linhas: os campos se alinham por baixo.
          <fieldset disabled={!registra} className="m-0 mt-3 grid min-w-0 gap-3 border-0 p-0 md:grid-cols-3 md:items-end">
            <Campo id={`${id}-data`} rotulo="Data">
              {/* A reunião que já existe tem a data (fica cinza, só para leitura); a nova é do ciclo atual, até hoje. */}
              <input
                id={`${id}-data`}
                type="date"
                className={CAMPO}
                style={reuniao ? { background: tons.neutro.fundo } : undefined}
                value={data}
                readOnly={reuniao !== null}
                aria-describedby={reuniao ? `${id}-data-registrada` : undefined}
                min={periodoDoCiclo(dados.ciclo_atual).inicio}
                max={hoje}
                onChange={(e) => mudar({ data: e.target.value })}
              />
            </Campo>
            {reuniao && (
              // Fora do desenho: só o leitor de tela ouve, logo depois da Data; o fundo cinza já mostra que ela não muda.
              <p id={`${id}-data-registrada`} className="sr-only">
                A data desta reunião já está registrada: não muda aqui.
              </p>
            )}
            <Campo id={`${id}-participantes`} rotulo="Participantes do município">
              <input id={`${id}-participantes`} className={CAMPO} value={form.participantes} onChange={(e) => mudar({ participantes: e.target.value })} />
            </Campo>
            <Campo id={`${id}-coordenadores`} rotulo="Coordenador(es) presentes na parte da pauta">
              <input
                id={`${id}-coordenadores`}
                className={CAMPO}
                value={form.coordenadores_presentes}
                onChange={(e) => mudar({ coordenadores_presentes: e.target.value })}
              />
            </Campo>
          </fieldset>
        )}
      </section>

      {!registra && (
        <p role="note" className="m-0 mb-4 text-sm" style={{ color: apoio }}>
          {acompanha ? (
            <>
              Gestora de referência: <strong>{dados.pessoas.find((p) => p.id === municipio.gestora_referencia)?.nome ?? 'não definida'}</strong>.
              Você acompanha este município: a reunião de escuta e o momento reservado ficam com ela.
            </>
          ) : (
            'Só a gestora de referência registra a reunião de escuta e o momento reservado (V2 p. 4): aqui você só vê.'
          )}
        </p>
      )}

      {/* Z2: as abas (L9), com o fio cinza embaixo de todas. */}
      <div className="mb-4 flex items-start gap-3 border-0 border-b border-solid" style={{ borderColor: VISUAL_SEMAFORO.borda }}>
        <span className="mt-2">
          <Bolinha numero={2} />
        </span>
        <div role="tablist" aria-label="Partes da reunião" className="flex flex-wrap gap-x-2">
          {abas.map((a) => {
            const ativa = a === aba;
            // L9 e L4d: a aba ativa sublinhada em verde; a do momento reservado, em vermelho, como o texto dela.
            const sublinhado = a === 'reservado' ? tons.vermelho.texto : VISUAL_SEMAFORO.destaque;
            return (
              <button
                key={a}
                id={`${id}-aba-${a}`}
                type="button"
                role="tab"
                aria-selected={ativa}
                aria-controls={`${id}-painel-${a}`}
                tabIndex={ativa ? 0 : -1}
                onClick={() => trocarAba(a)}
                onKeyDown={teclar}
                // text-left: a 360 px o rótulo do momento reservado quebra em 2 linhas, alinhado à esquerda.
                className={`-mb-px min-h-10 cursor-pointer border-0 border-b-[3px] border-solid bg-transparent px-3 py-2 text-left text-base ${FOCO}`}
                style={{
                  borderBottomColor: ativa ? sublinhado : 'transparent',
                  color: ativa ? VISUAL_SEMAFORO.link : undefined,
                  fontWeight: ativa ? 700 : 400,
                }}
              >
                {ROTULO_DA_ABA[a]}
              </button>
            );
          })}
        </div>
      </div>
      {abas.map((a) => (
        // APG: o painel entra no Tab, para quem chega pela aba ouvir o que ela mostra quando não há campo nela.
        <div key={a} id={`${id}-painel-${a}`} role="tabpanel" aria-labelledby={`${id}-aba-${a}`} hidden={a !== aba} tabIndex={0} className={FOCO}>
          {a === aba && (a === 'reuniao' ? abaReuniao : abaReservado)}
        </div>
      ))}
      <RetornoDoRegistro retorno={retorno} idDoErro={`${id}-erros`} />
    </>
  );
}

/** A tela: o município (filtro no topo, L4a) e a reunião dele. */
export default function RegistroEscuta(): JSX.Element {
  const { dados, parametros } = useSemaforoDemo();
  const { perfil, gestoraDaDemo } = usePerfil();
  const [busca, setBusca] = useSearchParams();
  const [retorno, setRetorno] = useState<{ municipio: number; retorno: Retorno } | null>(null);
  const hoje = dados.data_referencia;
  const ordenados = [...dados.municipios].sort((a, b) => nomeDoMunicipio(a).localeCompare(nomeDoMunicipio(b), 'pt-BR'));
  const semAta = dados.reunioes.filter((r) => r.ata_em === null).sort((a, b) => a.data.localeCompare(b.data));
  // Depois de um registro, o município dele vale até o endereço chegar (a troca do endereço vem numa transição, depois
  // dos dados: sem isso, a tela pulava para outro município e voltava, perdendo o foco e o retorno).
  const pedido =
    dados.municipios.find((m) => m.id === Number(busca.get('municipio'))) ?? dados.municipios.find((m) => m.id === retorno?.municipio);
  // V2 p. 4: a gestora de referência trabalha na carteira dela (cerca de 15 municípios). No perfil dela, a carteira é a da
  // sessão (`gestoraDaDemonstracao`, a mesma do painel e da Ficha), também quando o endereço pede o município de outra
  // (decisão de 04/12: ela acompanha, só para leitura). Nos outros perfis, a do município pedido, a do endereço
  // (`?gestora=`) ou, sem nenhum, a da ata mais urgente.
  const gestoraPedida = Number(busca.get('gestora'));
  const urgente = dados.municipios.find((m) => m.id === semAta.find((r) => r.data <= hoje)?.municipio);
  const daSessao = perfil.chave === 'gestora_referencia' ? gestoraDaDemonstracao(dados, busca.get('gestora') ?? gestoraDaDemo)?.id : undefined;
  const gestora =
    daSessao ??
    pedido?.gestora_referencia ??
    (ordenados.some((m) => m.gestora_referencia === gestoraPedida) ? gestoraPedida : (urgente ?? ordenados[0]!).gestora_referencia);
  const carteira = ordenados.filter((m) => m.gestora_referencia === gestora);
  // Sem município pedido (o menu "Registrar"), a reunião nova de hoje, como na p10: o primeiro município da carteira sem
  // reunião esperando a ata e sem reunião a menos de `dias_entre_reunioes` dias (Tela 11) (uma por vez). A reunião marcada abre
  // pelo endereço ("Atas a registrar").
  const livre = (m: MunicipioSemaforo): boolean =>
    !semAta.some((r) => r.municipio === m.id) && !reuniaoFeitaPerto(dados.reunioes, m.id, hoje, hoje, parametros.dias_entre_reunioes);
  const municipio = pedido ?? carteira.find(livre) ?? carteira[0]!;
  const acompanha = daSessao !== undefined && municipio.gestora_referencia !== daSessao;
  // Trocar de município não perde a gestora do endereço (`?gestora=`): é ela que diz de quem é a carteira.
  const paraOMunicipio = (id: string): Record<string, string> => {
    const g = busca.get('gestora');
    return g === null ? { municipio: id } : { municipio: id, gestora: g };
  };
  const doMunicipio = semAta.filter((r) => r.municipio === municipio.id);
  return (
    <>
      {/* Fora do desenho (p10): leva o ponto "seletor de município" em Para validar. */}
      <div className="mb-4">
        <LinhaDeFiltros
          filtros={[
            {
              id: 'escuta-municipio',
              rotulo: 'Município',
              valor: String(municipio.id),
              // O município de outra carteira, aberto pelo endereço, fica no seletor enquanto está na tela.
              opcoes: (acompanha ? [municipio, ...carteira] : carteira).map((m) => [String(m.id), nomeDoMunicipio(m)] as const),
              aoMudar: (valor) => setBusca(paraOMunicipio(valor), { replace: true }),
            },
          ]}
        />
      </div>
      <FormularioEscuta
        key={municipio.id}
        municipio={municipio}
        // A marcada para depois de hoje não trava a tela: entra uma reunião já feita, e a marcada fica no aviso.
        reuniao={reuniaoEsperandoAta(dados.reunioes, municipio.id, hoje)}
        marcada={doMunicipio.find((r) => r.data > hoje)?.data ?? null}
        retorno={retorno?.municipio === municipio.id ? retorno.retorno : null}
        aoRegistrar={(r) => {
          setRetorno({ municipio: municipio.id, retorno: r });
          // Sem ?municipio=, o município fica no endereço, e a tela nele.
          if (busca.get('municipio') !== String(municipio.id)) setBusca(paraOMunicipio(String(municipio.id)), { replace: true });
        }}
        aoTrocarDeAba={() => setRetorno((r) => (r && !r.retorno.ok ? null : r))}
        acompanha={acompanha}
      />
    </>
  );
}
