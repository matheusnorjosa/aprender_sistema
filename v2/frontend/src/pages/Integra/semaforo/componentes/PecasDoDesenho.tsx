/**
 * Peças comuns do desenho V3 do Semáforo (especificação de fidelidade de 02/12/2026, L1 a L10, G5 e G8): as mesmas em
 * todas as telas, com o texto do desenho. Cores de `VISUAL_SEMAFORO` (`visual.ts`), com o contraste conferido em
 * `__tests__/IntegraLayout.test.tsx`. Os ícones ("●", "▲", o cadeado) ficam fora do nome lido: o texto diz o que eles dizem.
 */
import { useEffect, useId, useRef, useState, useSyncExternalStore, type JSX, type ReactNode, type Ref } from 'react';
import { LockOutlined } from '@ant-design/icons';
import { Link } from 'react-router';
import { Button, type ButtonProps } from 'antd';

import { CLASSE_CAMPO } from '../../ica/componentes/estilos';
import { imprimirPagina } from '../../ica/exportar';
import { VISUAL_SEMAFORO, type TomSemaforo } from '../../visual';
import { ROTULO_COR } from '../regras';
import type { CorIndicador, Familia, SituacaoAcao } from '../tipos';

const { tons } = VISUAL_SEMAFORO;

/**
 * Pílula de cor (L1 a L3): fundo claro do tom, texto escuro em negrito. O raio de 14 px faz a pílula numa linha (o
 * navegador limita o raio à metade da altura) e um retângulo arredondado quando o texto quebra, em vez de uma bolha.
 */
export function Selo({ tom, children }: { tom: TomSemaforo; children: ReactNode }): JSX.Element {
  return (
    <span
      className="sem-selo inline-block rounded-[14px] px-2.5 py-0.5 text-sm font-semibold"
      style={{ background: tons[tom].fundo, color: tons[tom].texto }}
    >
      {children}
    </span>
  );
}

/** Selo cinza: "sugestão", "Comitê ordinário", "a cada 15 dias". */
export function SeloNeutro({ children }: { children: ReactNode }): JSX.Element {
  return <Selo tom="neutro">{children}</Selo>;
}

const TOM_DA_COR: Record<CorIndicador, TomSemaforo> = { verde: 'verde', amarelo: 'amarelo', vermelho: 'vermelho', sem_dado: 'neutro' };

/**
 * L1: "● Verde", "● Amarelo", "● Vermelho" e "— Sem dado". O texto pode trazer a contagem ("Verde 38"). Com `pendente`
 * (I3, d3 p10: o relatório do ciclo ainda pode chegar), "◷ Pendente", no cinza do sem dado e com ícone próprio.
 */
export function PilulaCor({ cor, pendente, children }: { cor: CorIndicador; pendente?: boolean; children?: ReactNode }): JSX.Element {
  return (
    <Selo tom={pendente ? 'neutro' : TOM_DA_COR[cor]}>
      {/* No desenho, a bolinha tem a altura das maiúsculas; na fonte do sistema, o "●" sai com ~0,35 em. A entrelinha
          zero deixa a bolinha maior sem aumentar a pílula. */}
      <span aria-hidden="true" className={pendente || cor === 'sem_dado' ? undefined : 'text-[1.6em] leading-[0]'}>
        {pendente ? '◷' : cor === 'sem_dado' ? '—' : '●'}
      </span>{' '}
      <span>{children ?? (pendente ? 'Pendente' : ROTULO_COR[cor])}</span>
    </Selo>
  );
}

/** Decisão do dono de 03/12, por cima do PDF: "▲ melhorou" e "▼ piorou" (o desenho tem o contrário). */
const TENDENCIA = {
  piorou: { seta: '▼', palavra: 'piorou', tom: 'vermelho' },
  melhorou: { seta: '▲', palavra: 'melhorou', tom: 'verde' },
  igual: { seta: '=', palavra: 'sem mudança', tom: 'neutro' },
  recuperacao: { seta: null, palavra: 'em recuperação', tom: 'amarelo' },
} as const;

/**
 * L2: "▼ piorou" (vermelho), "▲ melhorou" (verde) e "em recuperação" (amarelo, sem ícone). O PDF desenha ▲ piorou; vale a
 * decisão do dono de 03/12/2026, por cima do PDF: ▲ melhorou, ▼ piorou. Com `era`, a comparação dos
 * cartões da Ficha no selo cinza, "▼ era 3,8", lida "piorou, era 3,8": a seta é da situação, não do número (▼ é piorou
 * mesmo quando o número subiu, como nas ocorrências).
 */
export function Tendencia({ tipo, era }: { tipo: keyof typeof TENDENCIA; era?: string }): JSX.Element {
  const { seta, palavra, tom } = TENDENCIA[tipo];
  const icone = seta && <span aria-hidden="true">{seta}</span>;
  if (era !== undefined) {
    return (
      <Selo tom="neutro">
        {icone}
        <span className="sr-only">{palavra},</span> era {era}
      </Selo>
    );
  }
  return (
    <Selo tom={tom}>
      {icone}
      {seta && ' '}
      {palavra}
    </Selo>
  );
}

/** A seta sozinha, fora do nome lido (o quadro do mosaico e a legenda da Tela 5): o texto ao lado diz o que ela diz. */
export function SetaDaTendencia({ tipo, cor }: { tipo: 'melhorou' | 'piorou'; cor?: string }): JSX.Element {
  return (
    <span aria-hidden="true" className="shrink-0" style={cor ? { color: cor } : undefined}>
      {TENDENCIA[tipo].seta}
    </span>
  );
}

/** L3: o texto e o tom de cada situação do prazo (a planilha da tela Tarefas usa o mesmo texto). */
export const PRAZO = {
  no_prazo: { texto: 'no prazo', tom: 'verde' },
  vence_hoje: { texto: 'vence hoje', tom: 'amarelo' },
  vencida: { texto: 'vencida', tom: 'vermelho' },
  concluida: { texto: 'concluída', tom: 'neutro' },
} as const;

/** L3: "no prazo", "vence hoje", "vencida" e "concluída". O texto pode vir do desenho ("contato 48 h vence hoje"). */
export function SeloPrazo({ situacao, children }: { situacao: keyof typeof PRAZO; children?: ReactNode }): JSX.Element {
  return <Selo tom={PRAZO[situacao].tom}>{children ?? PRAZO[situacao].texto}</Selo>;
}

/** L12: a situação da ação do plano (d3 p15; i4 p09 Z3). Diferente da L3, que é a das tarefas de resposta à cor. */
const SITUACAO_ACAO = {
  atrasada: { texto: 'atrasada', tom: 'vermelho' },
  atencao: { texto: 'atenção', tom: 'amarelo' },
  no_prazo: { texto: 'no prazo', tom: 'verde' },
  concluida: { texto: 'concluída', tom: 'neutro' },
} as const satisfies Record<SituacaoAcao, { texto: string; tom: TomSemaforo }>;

export function SeloSituacaoAcao({ situacao }: { situacao: SituacaoAcao }): JSX.Element {
  return <Selo tom={SITUACAO_ACAO[situacao].tom}>{SITUACAO_ACAO[situacao].texto}</Selo>;
}

/**
 * L11: as famílias de registro (i4 p08 a p11). O fundo é o tom do desenho escurecido até a letra branca dar 4,5:1 (o
 * laranja e o verde do PDF davam menos de 3:1); o contraste é conferido nos testes.
 */
export const FAMILIAS = {
  A: { nome: 'Formação', fundo: '#218743' },
  B: { nome: 'Feedback da equipe técnica', fundo: '#2f6fd6' },
  C: { nome: 'Acompanhamento de sala', fundo: '#b35c00' },
  D: { nome: 'Avaliação', fundo: '#7c4dbd' },
  E: { nome: 'Articulação com a SME', fundo: '#3f4542' },
} as const satisfies Record<Familia, { nome: string; fundo: string }>;

/** L11: a letra da família num quadrado na cor dela. O nome lido é "Família A, Formação". */
export function SeloFamilia({ familia }: { familia: Familia }): JSX.Element {
  return (
    <span
      className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-sm font-bold text-white"
      style={{ background: FAMILIAS[familia].fundo }}
    >
      <span aria-hidden="true">{familia}</span>
      <span className="sr-only">
        Família {familia}, {FAMILIAS[familia].nome}:
      </span>
    </span>
  );
}

/** A legenda "Famílias de registro" da coluna de apresentação das telas 7.x (L11, G8). */
export function LegendaDasFamilias(): JSX.Element {
  return (
    <div className="rounded-[10px] border border-solid bg-white p-4" style={{ borderColor: VISUAL_SEMAFORO.borda }}>
      <p className="m-0 text-base font-bold">Famílias de registro</p>
      <ul className="m-0 mt-2 list-none space-y-2 p-0">
        {(Object.keys(FAMILIAS) as Familia[]).map((f) => (
          <li key={f} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-sm font-bold text-white"
              style={{ background: FAMILIAS[f].fundo }}
            >
              {f}
            </span>
            <span>
              <span className="sr-only">{f}: </span>
              {FAMILIAS[f].nome}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Botão com cara de link de texto (verde, sublinhado; L4c e L4b): baixa arquivo ou abre algo na mesma tela. */
export const CLASSE_LINK = 'sem-link cursor-pointer border-0 bg-transparent p-0 font-[inherit] underline';

export interface Filtro {
  id: string;
  rotulo: string;
  valor: string;
  /** [valor, texto]; o primeiro é o "Todas" ou "Todos". */
  opcoes: readonly (readonly [string, string])[];
  aoMudar: (valor: string) => void;
  /** Classe a mais na lista (ex.: largura máxima no computador); no lugar da largura padrão (até 12rem, a do valor). */
  classe?: string;
}

/**
 * L4a: filtros no topo, com o rótulo cinza à esquerda e a lista branca. Em linha no computador, quebram linha a 768 px
 * e ficam um embaixo do outro a 360 px (4.2). `children` vai à direita (o "Exportar"). Fechada, a lista tem a largura
 * do valor escolhido (`field-sizing`): estreita no "Todas ▾" do desenho e com o nome inteiro depois de filtrar, para a
 * pessoa ler o filtro que vale. Sem `field-sizing` (navegador antigo), fica na largura do maior nome, até 12rem, e a
 * linha quebra, o que a 4.2 aceita.
 */
export function LinhaDeFiltros({ filtros, children }: { filtros: readonly Filtro[]; children?: ReactNode }): JSX.Element {
  // Espaços de 6 px (e não 8) entre os filtros e entre o rótulo e a lista: na fonte do Linux, a 1280 px o "Exportar" do
  // Comitê passava 4 px da linha dos filtros e descia (medido em 05/12; o desenho o põe na linha deles).
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-1.5">
      {filtros.map((f) => (
        <div key={f.id} className="flex items-center gap-1.5">
          <label htmlFor={f.id} className="shrink-0 text-sm" style={{ color: tons.neutro.texto }}>
            {f.rotulo}
          </label>
          <select
            id={f.id}
            className={`${CLASSE_CAMPO} min-h-10 sm:w-auto ${f.classe ?? 'sm:max-w-[12rem] sm:[field-sizing:content]'}`}
            value={f.valor}
            onChange={(e) => f.aoMudar(e.target.value)}
          >
            {f.opcoes.map(([valor, texto]) => (
              <option key={valor} value={valor}>
                {texto}
              </option>
            ))}
          </select>
        </div>
      ))}
      {children && <div className="sm:ml-auto">{children}</div>}
    </div>
  );
}

/** L4c: "Exportar: PDF · planilha". O PDF é a impressão da página; a planilha, a tela monta. Somem na impressão. */
export function Exportar({ aoBaixarPlanilha }: { aoBaixarPlanilha: () => void }): JSX.Element {
  return (
    <p className="m-0 text-sm print:hidden" style={{ color: tons.neutro.texto }}>
      Exportar:{' '}
      <button type="button" className={CLASSE_LINK} onClick={() => imprimirPagina()}>
        PDF
      </button>
      {' · '}
      <button type="button" className={CLASSE_LINK} onClick={aoBaixarPlanilha}>
        planilha
      </button>
    </p>
  );
}

/**
 * Com `descreve` (o id do título da zona), o leitor de tela ouve de qual gráfico é a tabela; o nome fica "Ver tabela".
 * No papel o botão não tem função e some.
 */
function BotaoVerTabela({
  aberta,
  controla,
  descreve,
  aoClicar,
  ref,
}: {
  aberta: boolean;
  controla: string;
  descreve?: string;
  aoClicar: () => void;
  ref?: Ref<HTMLButtonElement>;
}): JSX.Element {
  return (
    <button
      ref={ref}
      type="button"
      className={`${CLASSE_LINK} text-sm print:hidden`}
      aria-expanded={aberta}
      aria-controls={controla}
      aria-describedby={descreve}
      onClick={aoClicar}
    >
      Ver tabela
    </button>
  );
}

/**
 * L4b: "Ver tabela" junto de cada gráfico; abre a tabela na mesma tela. Para o gráfico fora de um `CartaoZona`; dentro
 * dele, use a `tabela` do cartão, que põe o "Ver tabela" na linha do título.
 */
export function VerTabela({ children }: { children: ReactNode }): JSX.Element {
  const [aberta, setAberta] = useState(false);
  const id = useId();
  return (
    <>
      <BotaoVerTabela aberta={aberta} controla={id} aoClicar={() => setAberta((a) => !a)} />
      <div id={id} hidden={!aberta}>
        {aberta && children}
      </div>
    </>
  );
}

/**
 * L4d: o momento reservado sempre com o cadeado e o texto em vermelho ("Momento reservado · confidencial"). O cadeado é
 * o de traço do desenho (p10), na cor do texto: o emoji sai dourado e destoa do vermelho. Com `tom="neutro"`, o cadeado
 * na cor de quem está em volta: a aba da Ficha fica no cinza das outras abas (i4 p03; T2-07 pede o cadeado, não o vermelho).
 */
export function AbaConfidencial({ children, tom = 'vermelho' }: { children: ReactNode; tom?: 'vermelho' | 'neutro' }): JSX.Element {
  return (
    <span style={tom === 'vermelho' ? { color: tons.vermelho.texto } : undefined}>
      <LockOutlined aria-hidden="true" /> <span>{children}</span>
    </span>
  );
}

/** Bolinha numerada das zonas e do "Como ler" (G8): número branco no verde (ou no vermelho, na zona de risco). */
export function Bolinha({ numero, vermelha = false, className = '' }: { numero: number; vermelha?: boolean; className?: string }): JSX.Element {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex size-6 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white ${className}`}
      style={{ background: vermelha ? VISUAL_SEMAFORO.bolinhaVermelha : VISUAL_SEMAFORO.principal }}
    >
      {numero}
    </span>
  );
}

// O vermelho da borda é o da bolinha (#d34340, o #d64541 do desenho com 4,5:1): borda não é texto, e a WCAG 1.4.11 pede
// 3:1; o vinho do texto da pílula (#a52a26) escurecia sem motivo. Pelo mesmo motivo, o âmbar (#b37d00, 3,59:1 no branco)
// e não o marrom do texto da pílula amarela (#7a5000).
const BORDA_DO_DESTAQUE = {
  verde: VISUAL_SEMAFORO.destaque,
  vermelho: VISUAL_SEMAFORO.bolinhaVermelha,
  ambar: '#b37d00',
  // A zona de risco com borda rosada (p7 Z5): enfeite, como a borda de 1 px; o risco vem na bolinha vermelha e no título.
  rosa: '#f6d5d3',
} as const;

interface CartaoZonaProps {
  titulo: ReactNode;
  numero?: number;
  /**
   * L8: a zona em foco ganha borda de 2 px (verde na seleção, vermelha ou rosada no risco, âmbar no mês em destaque).
   * No risco, a bolinha do número é vermelha.
   */
  destaque?: keyof typeof BORDA_DO_DESTAQUE;
  /** O fundo do cartão, quando o desenho não o pinta de branco (a Z5 da Tela 11, a zona 4 da Tela 8). */
  fundo?: string;
  /** Controle na linha do título, logo depois dele (o agrupamento do ranking da Tela 4). */
  acao?: ReactNode;
  /** L4b: a tabela do gráfico da zona. O "Ver tabela" fica na ponta direita da linha do título e a tabela, no fim. */
  tabela?: ReactNode;
  /** Classes a mais no cartão (a Z3 da Tela 4 vira coluna flex no lg, para o gráfico crescer com o cartão). */
  className?: string;
  /** O nível do título: 3 para a zona que é parte de outra seção (as zonas do formulário da Tela 8). A aparência não muda. */
  nivel?: 2 | 3;
  /** A ajuda cinza ao lado do título (p7 Z2), fora do título: o nome da zona fica só o título. */
  ajuda?: ReactNode;
  children: ReactNode;
}

/**
 * G5: zona num cartão branco, borda de 1 px, cantos de 10 px e o título em h2, com a bolinha do número. Abrir a tabela
 * leva o foco a ela: a tela rola até lá (no gráfico comprido, ela abre longe do botão) e o leitor de tela lê a legenda.
 * O Esc dentro da tabela a fecha e devolve o foco ao "Ver tabela", sem voltar link a link pelo gráfico.
 */
export function CartaoZona({ titulo, numero, destaque, fundo, nivel = 2, ajuda, acao, tabela, className = '', children }: CartaoZonaProps): JSX.Element {
  const id = useId();
  const Titulo = nivel === 3 ? 'h3' : 'h2';
  const idDaTabela = useId();
  const [aberta, setAberta] = useState(false);
  const tabelaRef = useRef<HTMLDivElement>(null);
  const botaoRef = useRef<HTMLButtonElement>(null);
  // Só o "Ver tabela" abre a tabela: abriu, o foco vai para ela, com o começo (a legenda) no alto da tela; o `focus()`
  // sozinho centraliza a tabela comprida e deixa a legenda para trás. O jsdom dos testes não tem `scrollIntoView`.
  useEffect(() => {
    const tabelaAberta = tabelaRef.current;
    if (!aberta || !tabelaAberta) return;
    tabelaAberta.focus({ preventScroll: true });
    tabelaAberta.scrollIntoView?.({ block: 'start' });
  }, [aberta]);
  // No alto, centrada na 1ª linha (28 px): se o título quebra, a bolinha não fica entre as duas linhas.
  const tituloDaZona = (
    <Titulo id={id} className="m-0 flex items-start gap-2 text-lg font-bold">
      {numero !== undefined && <Bolinha numero={numero} vermelha={destaque === 'vermelho' || destaque === 'rosa'} className="mt-0.5" />}
      {titulo}
    </Titulo>
  );
  return (
    <section
      aria-labelledby={id}
      className={`rounded-[10px] border-solid bg-white p-4 ${className}`}
      style={{ borderWidth: destaque ? 2 : 1, borderColor: destaque ? BORDA_DO_DESTAQUE[destaque] : VISUAL_SEMAFORO.borda, backgroundColor: fundo }}
    >
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        {ajuda === undefined ? (
          tituloDaZona
        ) : (
          <div className="flex flex-wrap items-baseline gap-x-2">
            {tituloDaZona}
            <p className="m-0 text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
              {ajuda}
            </p>
          </div>
        )}
        {acao}
        {tabela !== undefined && (
          <span className="ml-auto">
            <BotaoVerTabela ref={botaoRef} aberta={aberta} controla={idDaTabela} descreve={id} aoClicar={() => setAberta((a) => !a)} />
          </span>
        )}
      </div>
      {children}
      {tabela !== undefined && (
        <div
          id={idDaTabela}
          ref={tabelaRef}
          tabIndex={-1}
          hidden={!aberta}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return;
            setAberta(false);
            botaoRef.current?.focus();
          }}
          className="mt-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-dark"
        >
          {aberta && tabela}
        </div>
      )}
    </section>
  );
}

/** L7: botão principal, cheio no verde com texto branco (o verde do tema do Semáforo, `TEMA_DO_SEMAFORO`). */
export function BotaoPrincipal(props: Omit<ButtonProps, 'type' | 'size'>): JSX.Element {
  // Desabilitado, verde-claro com o texto branco, como no desenho (i4 p02), e não o cinza do antd.
  const apagado = props.disabled
    ? { background: VISUAL_SEMAFORO.principalApagado, borderColor: VISUAL_SEMAFORO.principalApagado, color: '#fff', cursor: 'not-allowed' }
    : undefined;
  return <Button {...props} type="primary" size="large" className={`font-semibold ${props.className ?? ''}`} style={{ ...apagado, ...props.style }} />;
}

/** L7: botão secundário, fundo branco, borda verde-clara e texto verde em semi-negrito, com o peso do principal (p3 e p9). */
export function BotaoSecundario(props: Omit<ButtonProps, 'type' | 'size'>): JSX.Element {
  return (
    <Button
      {...props}
      size="large"
      className={`font-semibold ${props.className ?? ''}`}
      style={{ borderColor: VISUAL_SEMAFORO.caixaBorda, color: VISUAL_SEMAFORO.link, ...props.style }}
    />
  );
}

/** O fim da lista que abre aos poucos (`useAosPoucos`); some quando tudo aparece. */
export function BotaoMostrarMais({ visiveis, total, aoClicar }: { visiveis: number; total: number; aoClicar: () => void }): JSX.Element | null {
  if (visiveis >= total) return null;
  return (
    <div className="mt-3 text-center print:hidden">
      <BotaoSecundario onClick={aoClicar}>
        Mostrar mais ({visiveis} de {total})
      </BotaoSecundario>
    </div>
  );
}

/** L7: o link com cara de botão secundário: leva a outra tela, por isso é link e não botão. */
export function LinkBotao({ to, rotulo, children }: { to: string; rotulo?: string; children: ReactNode }): JSX.Element {
  return (
    <Link
      to={to}
      aria-label={rotulo}
      className="inline-flex min-h-10 w-full items-center justify-center rounded-lg border border-solid bg-white px-4 text-base font-semibold no-underline hover:underline"
      style={{ borderColor: VISUAL_SEMAFORO.caixaBorda, color: VISUAL_SEMAFORO.link }}
    >
      {children}
    </Link>
  );
}

/**
 * A coluna do "Como ler" (G8) abre a partir de 1700 px, o `min-[1700px]` da `TelaDoDesenho`, e não a 1600 ("~1600" no D1):
 * com o menu lateral do sistema, a 1600 px ela deixava o painel com ~925 px, menos que a 1280. As zonas desciam (Telas 6 e
 * 11), a barra verde quebrava em 2 linhas (Tela 6) e a Descrição saía da tabela da Ficha (medido em 04/12).
 */
const COMO_LER_AO_LADO = '(min-width: 1700px)';

// Fora do hook: com a função nova a cada render, o React tirava e punha o ouvinte do matchMedia em toda renderização.
function assinarComoLer(avisar: () => void): () => void {
  const midia = window.matchMedia(COMO_LER_AO_LADO);
  midia.addEventListener('change', avisar);
  return () => midia.removeEventListener('change', avisar);
}

const lerComoLer = (): boolean => window.matchMedia(COMO_LER_AO_LADO).matches;

function useComoLerAoLado(): boolean {
  return useSyncExternalStore(assinarComoLer, lerComoLer);
}

interface ComoLerProps {
  /** As zonas numeradas, na ordem: "Onde estou:" e o texto. */
  itens: readonly { titulo: string; texto: string }[];
  porQue: string;
  /** O que vem depois do "Por que assim" na coluna do PDF (a legenda "Famílias de registro" das telas 7.x). */
  extra?: ReactNode;
}

/**
 * G8 e D1: "Como ler esta tela", "Por que assim" e "Números e nomes são ilustrativos.". A partir de 1700 px, numa coluna
 * ao lado do painel, como no PDF: o cartão branco do "Como ler", embaixo dele o cartão verde-claro "Por que assim" e, solto,
 * o aviso. Abaixo disso, embaixo do painel, tudo num "Como ler esta tela" fechado.
 */
export function ComoLerEstaTela({ itens, porQue, extra }: ComoLerProps): JSX.Element {
  const aoLado = useComoLerAoLado();
  const id = useId();
  // Fechado embaixo, não há h2 acima: "Por que assim" fica em negrito, sem virar um h3 solto na última zona.
  const TituloPorQue = aoLado ? 'h3' : 'p';
  const lista = (
    // `list-none` tira a numeração do VoiceOver no Safari; o `role="list"` a devolve.
    <ol role="list" className="m-0 mt-3 list-none space-y-3 p-0">
      {itens.map((item, i) => (
        <li key={item.titulo} className="flex gap-3">
          <Bolinha numero={i + 1} />
          <span>
            <strong>{item.titulo}</strong> {item.texto}
          </span>
        </li>
      ))}
    </ol>
  );
  const porQueAssim = (
    <div className={`${aoLado ? '' : 'mt-4 '}rounded-[10px] p-4`} style={{ background: VISUAL_SEMAFORO.caixa }}>
      <TituloPorQue className="m-0 text-base font-bold" style={{ color: VISUAL_SEMAFORO.link }}>
        Por que assim
      </TituloPorQue>
      <p className="m-0 mt-2">{porQue}</p>
    </div>
  );
  const ilustrativos = (
    <p className={`m-0 ${aoLado ? '' : 'mt-3 '}text-sm`} style={{ color: VISUAL_SEMAFORO.apoio }}>
      Números e nomes são ilustrativos.
    </p>
  );
  const caixa = 'rounded-[10px] border border-solid bg-white p-4';
  if (aoLado) {
    return (
      <div className="flex flex-col gap-4">
        <aside aria-labelledby={id} className={caixa} style={{ borderColor: VISUAL_SEMAFORO.borda }}>
          <h2 id={id} className="m-0 text-lg font-bold">
            Como ler esta tela
          </h2>
          {lista}
        </aside>
        {porQueAssim}
        {extra}
        {ilustrativos}
      </div>
    );
  }
  return (
    <details className={`${caixa} mt-4`} style={{ borderColor: VISUAL_SEMAFORO.borda }}>
      <summary className="cursor-pointer text-lg font-bold">Como ler esta tela</summary>
      {lista}
      {porQueAssim}
      {extra && <div className="mt-4">{extra}</div>}
      {ilustrativos}
    </details>
  );
}
