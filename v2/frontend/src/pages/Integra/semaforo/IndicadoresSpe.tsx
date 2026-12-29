/**
 * Tela 4 · Indicadores para a SPE (desenho V3, p. 5; V2 10.5, p. 17 e 18; especificação de fidelidade de 02/12/2026,
 * T4-01 a T4-07 e N25 a N29). A tela não olha um município, olha o processo: as 4 metas (Z1), o ranking de
 * satisfação (Z2), as cores da rede por ciclo (Z3) e, no padrão do V3, os dois indicadores que o V2 cita e o V3 não
 * desenha (D10): a convergência entre pesquisa e ocorrências (Z4) e a distribuição do ICA (Z5). Cada gráfico tem a
 * tabela a um clique ("Ver tabela") e escreve os números ao lado: a barra nunca é a única informação.
 *
 * Os filtros do topo recortam tudo: o Período escolhe o ciclo (e até qual ciclo vai a Z3), a Gestora e o Projeto, os
 * municípios. A cor de um município no ciclo é a publicada pelo Comitê; no ciclo ainda sem publicação, a sugerida,
 * como no Comitê (Tela 1). DADOS SIMULADOS: `useSemaforoDemo`; nada é enviado.
 */
import { Fragment, useEffect, useId, useMemo, useState, type CSSProperties, type JSX, type ReactNode } from 'react';
import { Link, useLocation, useNavigationType, useSearchParams } from 'react-router';

import { gerarDadosSimulados } from '../dados/gerador';
import { marcarInativos, useMunicipiosInativos, type MarcaDeInativos } from '../dados/municipiosInativos';
import { calcularEquipe, META_ICA } from '../ica/calculo';
import { formatarPrazo } from '../ica/componentes/estilos';
import { baixarCsv } from '../ica/exportar';
import { VISUAL_SEMAFORO, type TomSemaforo } from '../visual';
import { nomeDoMunicipio } from './componentes/corEAlerta';
import { TelaDoDesenho } from './componentes/Moldura';
import { AvisoQuemVe } from './componentes/PecasDoRegistro';
import { Bolinha, CartaoZona, CLASSE_LINK, ComoLerEstaTela, Exportar, LinhaDeFiltros, PilulaCor, Selo } from './componentes/PecasDoDesenho';
import { convergencia, periodoDoCiclo, prazoDaPesquisaNoMunicipio, SEMENTE_SEMAFORO, type DadosSemaforo, type MunicipioSemaforo, type ProjetoMunicipio, type SituacaoMunicipio } from './dados';
import { RAIZ, TELAS_DO_DESENHO, usePerfil } from './navegacao';
import {
  corMediaPesquisa,
  corNps,
  divergem,
  duasCasas,
  estadoDaTarefa,
  lista,
  mediaDaPesquisa,
  mediaNps,
  respondeuNoPrazo,
  resumoNps,
  reuniaoEmDia,
  ROTULO_COR,
  tempoDeResposta,
} from './regras';
import { useSemaforoDemo } from './SemaforoDemoContext';
import type { Ciclo, Cor } from './tipos';
import { useEstadoDaFicha } from './voltarDaFicha';

const { tons, forte } = VISUAL_SEMAFORO;
const CORES: readonly Cor[] = ['verde', 'amarelo', 'vermelho'];
const APOIO = { color: VISUAL_SEMAFORO.textoCabecalho };
const BORDA = { borderColor: VISUAL_SEMAFORO.borda };
/** `overflow-wrap:anywhere`: com o espaçamento de texto aumentado (WCAG 1.4.12), "Respostas" e "Ciclo 1 · 2026" quebram. */
const CELULA = 'border-0 border-b border-solid px-1 py-1.5 text-left align-top [overflow-wrap:anywhere] sm:p-2';
/** V2 10.5: taxa de resposta à pesquisa, 80% ou mais. */
const META_RESPOSTA_PCT = 80;
/** As listas do cabeçalho no computador: ~7% do painel no desenho ("Todas ▾"); assim o título e os filtros cabem numa linha. */
const LARGURA_DA_LISTA = 'sm:max-w-[9rem]';
/**
 * O Período segue a opção escolhida onde o navegador sabe ajustar a caixa ao texto (`field-sizing`, Chrome e Edge):
 * "Ciclo 4 · 2026 (aberto)" não fica cortado. Nos outros, o limite de 9rem.
 */
const LARGURA_DO_PERIODO = `${LARGURA_DA_LISTA} sm:[field-sizing:content] sm:supports-[field-sizing:content]:max-w-none`;

/** "2026.4" → "Ciclo 4 · 2026", com espaços inseparáveis (não parte na linha); curto, "C4" (o rótulo da Z3). */
const nomeDoCiclo = (c: Ciclo): string => `Ciclo ${c.split('.')[1]} · ${c.slice(0, 4)}`;
/** Na planilha, com espaço comum: quem filtra "Ciclo 4" no Excel, ou lê o arquivo num script, acha a coluna. */
const nomeDoCicloNaPlanilha = (c: Ciclo): string => nomeDoCiclo(c).replaceAll('\u00a0', ' ');
const curtoDoCiclo = (c: Ciclo): string => `C${c.split('.')[1]}`;
const pct = (n: number, total: number): number => Math.round((n * 100) / total);

/** A cor do município no ciclo: a publicada (a última decisão do ciclo); sem publicação, a sugerida. `null` antes do projeto. */
function corNoCiclo(s: SituacaoMunicipio, ciclo: Ciclo): Cor | null {
  const c = s.ciclos.find((x) => x.ciclo === ciclo);
  return !c || c.antes_do_projeto ? null : (c.decisao?.cor_publicada ?? c.resultado.cor);
}

/** A cor publicada em vigor no dia (a reunião de escuta segue ela: semestral no verde, trimestral fora dele). */
function corEmVigor(dados: DadosSemaforo, municipio: number, dia: string): Cor {
  return dados.decisoes.filter((d) => d.municipio === municipio && d.publicada_em <= dia).at(-1)?.cor_publicada ?? 'verde';
}

type SituacaoDoPlano = 'no prazo' | 'atrasado' | 'sem plano de ação';

/**
 * O plano de ação do vermelho do ciclo, olhado hoje: o último criado até a publicação da cor do ciclo (no ciclo aberto,
 * até hoje) que ainda vale (nem cancelado nem substituído). No prazo: feito até o prazo, ou aberto e ainda não vencido.
 */
function situacaoDoPlano(dados: DadosSemaforo, s: SituacaoMunicipio, ciclo: Ciclo): SituacaoDoPlano {
  const hoje = dados.data_referencia;
  const limite = s.ciclos.find((c) => c.ciclo === ciclo)?.decisao?.publicada_em ?? hoje;
  const plano = dados.tarefas
    .filter((t) => t.municipio === s.municipio && t.chave === 'plano_acao' && t.encerramento === null && t.criada_em <= limite)
    .at(-1);
  if (!plano) return 'sem plano de ação';
  const emDia = plano.concluida_em === null ? estadoDaTarefa(plano, hoje) !== 'vencida' : plano.concluida_em <= plano.prazo_em;
  return emDia ? 'no prazo' : 'atrasado';
}

// ---------------------------------------------------------------- ICA (Módulo 1)

interface IcaDoCoordenador {
  nome: string;
  ica: number;
}

/**
 * O ICA publicado do semestre (pesos em vigor) dos coordenadores com carteira, da mesma semente. O município inativo
 * segue a marca do cadastro, como no Painel do ICA (`IntegraDemoContext`): as duas telas dão o mesmo número.
 */
function lerIca(ehInativo: MarcaDeInativos['ehInativo']): { semestre: string; porCoordenador: ReadonlyMap<number, IcaDoCoordenador> } {
  const ica = gerarDadosSimulados(SEMENTE_SEMAFORO);
  const pesos = (ica.versoes_pesos.find((v) => v.id === ica.versao_vigente) ?? ica.versoes_pesos[0]!).pesos;
  const comCarteira = calcularEquipe(marcarInativos(ica.base, ehInativo), pesos).coordenadores.filter((c) => !c.semMunicipios);
  return {
    semestre: ica.semestre_atual,
    porCoordenador: new Map(comCarteira.map((c) => [c.coordenador.id, { nome: c.coordenador.nome, ica: c.conta.icaExibido }])),
  };
}

/** As faixas do histograma (o ICA é inteiro e a meta, de 70 a 130, fixa: decisão 65); a meta cobre as três do meio. */
const FAIXAS_ICA: readonly { rotulo: string; ate: number; naMeta: boolean }[] = [
  { rotulo: 'até 69', ate: META_ICA.minimo - 1, naMeta: false },
  { rotulo: '70–89', ate: 89, naMeta: true },
  { rotulo: '90–109', ate: 109, naMeta: true },
  { rotulo: '110–130', ate: META_ICA.maximo, naMeta: true },
  { rotulo: '131 ou mais', ate: Number.POSITIVE_INFINITY, naMeta: false },
];
/** Altura da coluna mais alta do histograma do ICA, em px. */
const ALTURA_DO_GRAFICO = 160;

// ---------------------------------------------------------------- peças da tela

/**
 * O segmentado do desenho: botões colados, o escolhido cheio no verde (4,55:1 com o branco). No celular, 2 por linha.
 * Borda e texto dos campos (`CLASSE_CAMPO`, 3,36:1). O foco fica por dentro do botão (2 px escuros e 2 px brancos), que o
 * `overflow-hidden` dos cantos cortaria por fora; aparece no branco e no verde. No alto contraste (forced-colors), o fundo
 * verde some: o escolhido fica sublinhado, além do negrito.
 */
function Segmentado<T extends string>({ rotulo, opcoes, valor, aoMudar }: { rotulo: string; opcoes: readonly (readonly [T, string])[]; valor: T; aoMudar: (v: T) => void }): JSX.Element {
  return (
    <div role="group" aria-label={rotulo} className="grid w-full grid-cols-2 overflow-hidden rounded-lg border border-solid border-[#8c8c8c] sm:inline-flex sm:w-auto">
      {opcoes.map(([chave, texto]) => {
        const escolhido = chave === valor;
        return (
          <button
            key={chave}
            type="button"
            aria-pressed={escolhido}
            onClick={() => aoMudar(chave)}
            className={`min-h-10 cursor-pointer border-0 px-3 text-[15px] focus-visible:shadow-[inset_0_0_0_4px_#fff] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-dark ${escolhido ? 'font-semibold text-white forced-colors:underline forced-colors:decoration-2 forced-colors:underline-offset-4' : 'bg-white text-[#1f1f1f]'}`}
            style={escolhido ? { background: VISUAL_SEMAFORO.principal } : undefined}
          >
            {texto}
          </button>
        );
      })}
    </div>
  );
}

/** A barra horizontal no trilho (metas e ranking): enfeite, o número vem escrito ao lado. */
function Barra({ fracao, cor, alta = 'h-2' }: { fracao: number; cor: string; alta?: string }): JSX.Element {
  return (
    <div aria-hidden="true" className={`${alta} w-full overflow-hidden rounded-full`} style={{ background: tons.neutro.fundo }}>
      <div data-barra className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(1, fracao)) * 100}%`, background: cor }} />
    </div>
  );
}

/**
 * O nome da cor na matriz (e na tabela da Z4 no celular): "●" e o nome no tom escuro da cor (4,5:1 no branco), sem a
 * pílula, que não cabe nas colunas da matriz no celular. Abaixo de 576 px, a bolinha fica na linha de cima nas três
 * cores (e não sozinha só em "Amarelo" e "Vermelho") e o nome, em 12 px, numa linha só: "Vermelho" cabe a 320 px.
 */
function NomeDaCor({ cor }: { cor: Cor }): JSX.Element {
  return (
    <span className="whitespace-nowrap text-sm font-semibold max-sm:text-xs" style={{ color: tons[cor].texto }}>
      <span aria-hidden="true" className="block sm:inline">
        ●
      </span>
      <span className="hidden sm:inline"> </span>
      {ROTULO_COR[cor]}
    </span>
  );
}

/**
 * A cor no cabeçalho da matriz: a pílula (L1) quando a matriz tem 28rem ou mais; abaixo, o nome da cor. Quem decide é a
 * largura da matriz (container query), e não a da janela: "● Vermelho" pede ~106 px, e a coluna, com 28rem, tem 112. Com a
 * barra de rolagem a 1280 px, ou com o "Como ler" ao lado (Moldura, G8), a matriz pode ficar abaixo disso.
 */
function CorDoEixo({ cor }: { cor: Cor }): JSX.Element {
  return (
    <>
      <span data-nome-da-cor className="[@container(min-width:28rem)]:hidden">
        <NomeDaCor cor={cor} />
      </span>
      <span data-pilula className="hidden [@container(min-width:28rem)]:inline">
        <PilulaCor cor={cor} />
      </span>
    </>
  );
}

/** Cabeçalho de coluna estreita: abaixo de 360 px, abreviado para quem vê ("Resp."); o leitor de tela lê o nome inteiro. */
function Abreviado({ curto, nome }: { curto: string; nome: string }): JSX.Element {
  return (
    <>
      <span aria-hidden="true" className="min-[360px]:hidden">
        {curto}
      </span>
      <span className="max-[359px]:sr-only">{nome}</span>
    </>
  );
}

/** O nome do município: link para a Ficha para quem abre a Ficha (L5); texto para o coordenador e o Relacionamento (D5). */
function NomeDoMunicipio({ m }: { m: MunicipioSemaforo }): JSX.Element {
  const { perfil } = usePerfil();
  const estadoDaFicha = useEstadoDaFicha();
  if (!perfil.abreFicha) return <>{nomeDoMunicipio(m)}</>;
  return (
    <Link to={`${RAIZ}/municipio/${m.id}`} state={estadoDaFicha}>
      {nomeDoMunicipio(m)}
    </Link>
  );
}

interface Meta {
  rotulo: string;
  valor: string;
  meta: string;
  /** `null` = sem dado no ciclo (selo neutro, barra vazia). */
  atingida: boolean | null;
  /** O que o leitor de tela ouve depois do selo (atingida, não atingida); sem ele, ": na meta" e ": fora da meta". */
  lido?: readonly [string, string];
  fracao: number;
  extra?: ReactNode;
}

/** T4-03: o termômetro: rótulo, número enorme, selo da meta e a barra, verdes na meta e âmbar fora dela. */
function Termometro({ m }: { m: Meta }): JSX.Element {
  const tom: TomSemaforo = m.atingida === null ? 'neutro' : m.atingida ? 'verde' : 'amarelo';
  return (
    // As 4 linhas do cartão (rótulo, número, barra e nota) seguem as da lista (subgrid): os números dos cartões lado a lado
    // ficam na mesma altura em qualquer largura, como no desenho, mesmo com o rótulo em 2, 3 ou 4 linhas.
    <li className="row-span-4 grid grid-rows-subgrid gap-0 rounded-[10px] border border-solid bg-white p-4" style={BORDA}>
      <h3 className="m-0 text-[15px] font-normal leading-snug" style={APOIO}>
        {m.rotulo}
      </h3>
      {/* A 1024 px o cartão tem ~200 px: com 28 px, o selo cabe ao lado do número, como no desenho. */}
      <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1 pt-2">
        <span className="text-[1.75rem] font-bold leading-tight tabular-nums xl:text-[2rem]">{m.valor}</span>
        <Selo tom={tom}>
          {m.meta}
          {m.atingida !== null && <span className="sr-only">{(m.lido ?? [': na meta', ': fora da meta'])[m.atingida ? 0 : 1]}</span>}
        </Selo>
      </p>
      <div className="mt-3">
        <Barra fracao={m.fracao} cor={m.atingida === null ? tons.neutro.texto : m.atingida ? forte.verde : forte.amarelo} />
      </div>
      {m.extra}
    </li>
  );
}

/**
 * "ver os 6" (V2 p. 18, "Número (x de y) com a lista"; crítica, N54): os vermelhos do ciclo, cada um com o plano. Com um
 * só, "ver o município". No papel o botão não tem função e some.
 */
function ListaDosVermelhos({ itens }: { itens: readonly { m: MunicipioSemaforo; plano: SituacaoDoPlano }[] }): JSX.Element | null {
  const [aberta, setAberta] = useState(false);
  const id = useId();
  if (itens.length === 0) return null;
  const um = itens.length === 1;
  return (
    <div className="mt-2">
      <button type="button" className={`${CLASSE_LINK} text-sm print:hidden`} aria-expanded={aberta} aria-controls={id} onClick={() => setAberta((a) => !a)}>
        {um ? 'ver o município' : `ver os ${itens.length}`}{' '}
        <span className="sr-only">{um ? 'em vermelho' : 'municípios em vermelho'}</span>
      </button>
      <ul id={id} hidden={!aberta} role="list" className="m-0 mt-2 list-none space-y-1 p-0 text-sm">
        {itens.map(({ m, plano }) => (
          <li key={m.id}>
            <NomeDoMunicipio m={m} />: plano {plano === 'sem plano de ação' ? 'de ação não cadastrado' : plano}
          </li>
        ))}
      </ul>
    </div>
  );
}

type Agrupamento = 'coordenador' | 'gestora' | 'projeto' | 'municipio';
type Medida = 'media' | 'nps';
interface Filtros {
  periodo: Ciclo;
  gestora: string;
  projeto: string;
  agrupar: Agrupamento;
  medida: Medida;
}

const AGRUPAMENTOS: readonly (readonly [Agrupamento, string])[] = [
  ['coordenador', 'Coordenador'],
  ['gestora', 'Gestora'],
  ['projeto', 'Projeto'],
  ['municipio', 'Município'],
];

interface Grupo {
  chave: string;
  rotulo: ReactNode;
  texto: string;
  /** Os municípios do grupo: a pesquisa é do município (S10, de 02/12), e as respostas dele contam em cada grupo dele. */
  municipios: ReadonlySet<number>;
}

/** O "Como ler esta tela" do desenho, com as zonas 4 e 5 no mesmo padrão (D10). */
const COMO_LER = [
  {
    titulo: 'Metas:',
    texto:
      'quatro termômetros com a meta ao lado: escutas no período, resposta à pesquisa, tempo de resposta a ocorrências e vermelhos com plano em dia.',
  },
  {
    titulo: 'Quem vai bem e quem precisa de apoio:',
    texto: 'ranking de satisfação e NPS, que troca de agrupamento: coordenador, gestora, projeto ou município.',
  },
  { titulo: 'Para onde a rede caminha:', texto: 'a proporção de cores ciclo a ciclo. Mais vermelho a cada ciclo é sinal de alerta.' },
  {
    titulo: 'Pesquisa e ocorrências:',
    texto: 'a matriz mostra se a cor da pesquisa bate com a das ocorrências. Verde de um lado e vermelho do outro pede um olhar no município.',
  },
  { titulo: 'ICA:', texto: 'quantos coordenadores estão em cada faixa do ICA (Módulo 1), com a meta entre 70 e 130.' },
] as const;

const POR_QUE =
  'Esta tela não olha um município, olha o sistema. Começa pelas metas (estamos cumprindo o combinado?) e desce para as causas: com quem e para onde a rede caminha. Cada gráfico tem a tabela a um clique.';

export default function IndicadoresSpe(): JSX.Element {
  const { dados, situacoes, parametrosDaData } = useSemaforoDemo();
  const pessoas = [...dados.pessoas].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const nomesDeProjeto = [...new Set(dados.municipios.flatMap((m) => m.projetos.map((p) => p.nome)))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  // Abre no último ciclo fechado, o já publicado: no aberto, a pesquisa ainda corre e a cor é só sugerida (T5-09). O
  // aberto fica na lista, marcado. O desenho mostra o C4 publicado; no calendário de 75 dias, o C4 · 2026 está aberto em
  // 07/12, e a zona 3 tem C1 a C3.
  const fechado = dados.ciclos.filter((c) => periodoDoCiclo(c).fim < dados.data_referencia).at(-1) ?? dados.ciclo_atual;
  // Os 5 controles também ficam na busca do endereço (como o `?gestora=` do Painel da gestora): a volta da Ficha, que
  // guarda o endereço, devolve a tela como estava. Sem o parâmetro, ou com um valor desconhecido, vale o padrão. O estado
  // da tela é que manda, e o endereço o acompanha: duas mudanças seguidas, antes de o endereço mudar (escolher o Período
  // e logo clicar em "Município"), ficam as duas.
  const [busca, setBusca] = useSearchParams();
  const padrao: Filtros = { periodo: fechado, gestora: '', projeto: '', agrupar: 'coordenador', medida: 'media' };
  const lerDaBusca = (): Filtros => {
    const pedido = <T extends string>(chave: keyof Filtros, validos: readonly T[]): T =>
      validos.find((v) => v === busca.get(chave)) ?? (padrao[chave] as T);
    return {
      periodo: pedido('periodo', dados.ciclos),
      gestora: pedido('gestora', pessoas.map((p) => String(p.id))),
      projeto: pedido('projeto', nomesDeProjeto),
      agrupar: pedido('agrupar', AGRUPAMENTOS.map(([a]) => a)),
      medida: pedido<Medida>('medida', ['media', 'nps']),
    };
  };
  const [filtros, setFiltros] = useState<Filtros>(lerDaBusca);
  // Uma navegação nova (PUSH) para a tela, como o item "Indicadores para a SPE" do menu, traz a tela do endereço: sem
  // busca, o padrão. As escritas da própria tela usam `replace` e não passam por aqui. Ajustado no desenho (e não num
  // efeito), o efeito de baixo já vê o estado novo e não regrava o endereço antigo.
  const { key: chaveDoEndereco } = useLocation();
  const tipoDeNavegacao = useNavigationType();
  const [chaveLida, setChaveLida] = useState(chaveDoEndereco);
  if (chaveDoEndereco !== chaveLida) {
    setChaveLida(chaveDoEndereco);
    if (tipoDeNavegacao === 'PUSH') setFiltros(lerDaBusca());
  }
  const mudar =
    <K extends keyof Filtros>(chave: K) =>
    (valor: Filtros[K]): void =>
      setFiltros((f) => ({ ...f, [chave]: valor }));
  const endereco = new URLSearchParams(Object.entries(filtros).filter(([k, v]) => v !== padrao[k as keyof Filtros])).toString();
  useEffect(() => {
    if (endereco !== busca.toString()) setBusca(endereco, { replace: true });
  }, [endereco, busca, setBusca]);
  const { periodo: ciclo, gestora, projeto, agrupar: agrupamento, medida } = filtros;

  const { ehInativo } = useMunicipiosInativos();
  const ica = useMemo(() => lerIca(ehInativo), [ehInativo]);

  const hoje = dados.data_referencia;
  const { inicio, fim } = periodoDoCiclo(ciclo);
  // Os parâmetros do ciclo do Período, passados a cada regra: os da Tela 11 valem do ciclo aberto em diante.
  const P = parametrosDaData(inicio);
  /** O que se sabe do ciclo: até o fim dele, ou até hoje no ciclo aberto. */
  const referencia = fim < hoje ? fim : hoje;
  const doProjeto = (p: { nome: string }): boolean => projeto === '' || p.nome === projeto;

  const municipios = dados.municipios
    .filter((m) => (gestora === '' || String(m.gestora_referencia) === gestora) && m.projetos.some(doProjeto))
    .sort((a, b) => nomeDoMunicipio(a).localeCompare(nomeDoMunicipio(b), 'pt-BR'));
  const semResultado = municipios.length === 0;
  const ids = new Set(municipios.map((m) => m.id));
  const municipio = new Map(municipios.map((m) => [m.id, m]));
  const doFiltro = situacoes.filter((s) => ids.has(s.municipio));
  const ativas = doFiltro.filter((s) => corNoCiclo(s, ciclo) !== null);
  /** Os municípios do filtro já no projeto no ciclo: o de antes do projeto não é "sem resposta" (Z2). */
  const ativosIds = new Set(ativas.map((s) => s.municipio));

  // A pesquisa é do município (S10, de 02/12): contam as respostas no prazo (V2, p. 9 e 11) dos municípios do grupo.
  const respostasDe = (municipiosDoGrupo: ReadonlySet<number>) =>
    dados.respostas.filter((r) => r.ciclo === ciclo && r.no_prazo && r.respondida_em <= referencia && municipiosDoGrupo.has(r.municipio));

  // ---- Z1: as metas do processo
  const reuniaoNoPeriodo = (s: SituacaoMunicipio): boolean =>
    reuniaoEmDia(
      dados.reunioes.filter((r) => r.municipio === s.municipio).map((r) => r.data),
      corEmVigor(dados, s.municipio, referencia),
      referencia,
      P,
    );
  const emDia = ativas.filter(reuniaoNoPeriodo).length;
  // B1b: cada município tem o seu prazo, 10 dias depois do envio dele; sem envio, não se sabe (I5 sem dado). A pesquisa
  // está aberta enquanto o prazo de algum município do filtro corre, até o último deles.
  const prazoDe = (municipio: number): string | null => prazoDaPesquisaNoMunicipio(dados, municipio, ciclo, P, referencia);
  const abertaAte = ativas.flatMap((s) => prazoDe(s.municipio) ?? []).filter((prazo) => hoje <= prazo).sort().at(-1) ?? null;
  const pesquisaAberta = abertaAte !== null;
  // S10: respondeu quando ao menos um articulador respondeu no prazo; com o prazo correndo e nada ainda, não se sabe.
  const respondeu = (s: SituacaoMunicipio): boolean | null => {
    const prazo = prazoDe(s.municipio);
    return prazo === null ? null : respondeuNoPrazo(respostasDe(new Set([s.municipio])), referencia > prazo);
  };
  const responderam = ativas.filter((s) => respondeu(s) === true).length;
  const ocorrencias = dados.ocorrencias.filter((o) => ids.has(o.municipio) && o.data >= inicio && o.data <= referencia);
  const tempo = tempoDeResposta(ocorrencias, P);
  const vermelhos = ativas
    .filter((s) => corNoCiclo(s, ciclo) === 'vermelho')
    .map((s) => ({ m: municipio.get(s.municipio)!, plano: situacaoDoPlano(dados, s, ciclo) }));
  const planosNoPrazo = vermelhos.filter((v) => v.plano === 'no prazo').length;

  const metas: Meta[] = [
    {
      rotulo: 'Reuniões de escuta no período previsto',
      valor: ativas.length === 0 ? '—' : `${pct(emDia, ativas.length)}%`,
      meta: 'meta 100%',
      atingida: ativas.length === 0 ? null : emDia === ativas.length,
      fracao: ativas.length === 0 ? 0 : emDia / ativas.length,
    },
    {
      rotulo: 'Taxa de resposta à pesquisa',
      valor: ativas.length === 0 ? '—' : `${pct(responderam, ativas.length)}%`,
      // Espaço inseparável: a 320 px, "meta" / "≥ 80%", sem o número longe do sinal (como em "meta ≤ 48 h").
      meta: `meta ≥ ${META_RESPOSTA_PCT}%`,
      // Com a pesquisa aberta, abaixo da meta ainda não é "fora da meta": o selo fica neutro até o prazo.
      atingida: ativas.length === 0 ? null : responderam * 100 >= ativas.length * META_RESPOSTA_PCT ? true : pesquisaAberta ? null : false,
      // Na meta, a barra cheia (os 84% do desenho); abaixo, o caminho até ela (a taxa ÷ 80%), como no Tempo médio.
      fracao: ativas.length === 0 ? 0 : Math.min(1, (responderam * 100) / (ativas.length * META_RESPOSTA_PCT)),
      extra: pesquisaAberta && (
        <p className="m-0 mt-2 text-sm" style={APOIO}>
          pesquisa aberta até {formatarPrazo(abertaAte, hoje)}
        </p>
      ),
    },
    {
      rotulo: 'Tempo médio de resposta a ocorrências',
      valor: tempo.media_horas === null ? '—' : `${Math.round(tempo.media_horas)} h`,
      meta: `meta ≤ ${P.meta_resposta_horas} h`,
      atingida: tempo.media_horas === null ? null : tempo.media_horas <= P.meta_resposta_horas,
      // Na meta, a barra cheia; acima dela, a meta ÷ o tempo.
      fracao: tempo.media_horas === null ? 0 : Math.min(1, P.meta_resposta_horas / tempo.media_horas),
      // Sem ocorrência no ciclo não é falha da equipe; a sem resposta fica à parte, fora da média.
      extra: (ocorrencias.length === 0 || tempo.sem_resposta > 0) && (
        <p className="m-0 mt-2 text-sm" style={APOIO}>
          {ocorrencias.length === 0
            ? 'nenhuma ocorrência no ciclo'
            : `${tempo.media_horas === null ? 'nenhuma respondida · ' : ''}${tempo.sem_resposta} sem resposta`}
        </p>
      ),
    },
    {
      rotulo: 'Vermelhos com plano de ação no prazo',
      valor: vermelhos.length === 0 ? '—' : `${planosNoPrazo} de ${vermelhos.length}`,
      meta: 'meta —',
      atingida: vermelhos.length === 0 ? null : planosNoPrazo === vermelhos.length,
      // "meta —" é "sem número de meta": o leitor de tela ouve o que a cor do selo diz, e não "na meta".
      lido: [': todos os planos no prazo', ': há plano atrasado ou sem plano'],
      fracao: vermelhos.length === 0 ? 0 : planosNoPrazo / vermelhos.length,
      extra:
        vermelhos.length === 0 ? (
          <p className="m-0 mt-2 text-sm" style={APOIO}>
            nenhum município em vermelho
          </p>
        ) : (
          <ListaDosVermelhos itens={vermelhos} />
        ),
    },
  ];

  // ---- Z2: satisfação média por agrupamento. A pesquisa é do município (S10): cada grupo junta as respostas dos
  // municípios em que ele está (o do coordenador, os em que ele tem projeto); o filtro Projeto só recorta os municípios. O
  // projeto que chegou depois do ciclo (`desde`) não leva para o coordenador e o projeto dele as respostas daquele ciclo.
  const projetosDoFiltro = municipios.flatMap((m) => m.projetos.filter(doProjeto));
  const municipiosCom = (f: (m: MunicipioSemaforo, p: ProjetoMunicipio) => boolean): ReadonlySet<number> =>
    new Set(
      municipios.filter((m) => ativosIds.has(m.id) && m.projetos.some((p) => doProjeto(p) && (p.desde === undefined || ciclo >= p.desde) && f(m, p))).map((m) => m.id),
    );
  const grupos: Grupo[] = {
    coordenador: () =>
      dados.coordenadores.map((c) => ({ chave: String(c.id), rotulo: c.nome, texto: c.nome, municipios: municipiosCom((_, p) => p.coordenador === c.id) })),
    gestora: () =>
      dados.pessoas.map((p) => ({ chave: String(p.id), rotulo: p.nome, texto: p.nome, municipios: municipiosCom((m) => m.gestora_referencia === p.id) })),
    projeto: () =>
      [...new Set(projetosDoFiltro.map((p) => p.nome))].map((nome) => ({ chave: nome, rotulo: nome, texto: nome, municipios: municipiosCom((_, p) => p.nome === nome) })),
    municipio: () =>
      municipios.filter((m) => ativosIds.has(m.id)).map((m) => ({ chave: String(m.id), rotulo: <NomeDoMunicipio m={m} />, texto: nomeDoMunicipio(m), municipios: new Set([m.id]) })),
  }[agrupamento]().filter((g) => g.municipios.size > 0);
  const linhas = grupos.map((g) => {
    const respostas = respostasDe(g.municipios);
    return { ...g, respostas: respostas.length, media: mediaDaPesquisa(respostas), nps: mediaNps(respostas) };
  });
  const valorDe = (l: (typeof linhas)[number]): number | null => (medida === 'media' ? l.media : l.nps);
  const comValor = linhas
    .filter((l) => valorDe(l) !== null)
    .sort((a, b) => valorDe(b)! - valorDe(a)! || a.texto.localeCompare(b.texto, 'pt-BR'));
  const semValor = linhas.filter((l) => valorDe(l) === null);
  const { minima, maxima } = P.nota_item;
  const faixa = P.faixas[medida === 'media' ? 'media_pesquisa' : 'nps'];
  const escala = medida === 'media' ? maxima : 10;
  const corDoValor = (v: number): Cor => (medida === 'media' ? corMediaPesquisa(v, P) : corNps(v, P)) as Cor;
  const num = (n: number): string => n.toLocaleString('pt-BR');
  // Na média, o texto do desenho (T4-04); no NPS, só a escala (a volta para a média é o segmentado, D9). Espaços
  // inseparáveis depois do "≥" e em "(0 a 10)": o sinal não fica longe do número, nem "(0" longe de "a 10)".
  const legenda =
    medida === 'media'
      ? `Escala de ${minima} a ${maxima} (verde ≥ ${num(faixa.verde)} · amarelo ≥ ${num(faixa.amarelo)}) · alternar para NPS (0 a 10)`
      : `Escala de 0 a 10 (verde ≥ ${num(faixa.verde)} · amarelo ≥ ${num(faixa.amarelo)})`;
  const nomeDoAgrupamento = AGRUPAMENTOS.find(([a]) => a === agrupamento)![1];

  // ---- Z3: cores da rede por ciclo, os ciclos do ano até o do Período
  const ciclosDoAno = dados.ciclos.filter((c) => c.slice(0, 4) === ciclo.slice(0, 4) && c <= ciclo);
  const coresPorCiclo = ciclosDoAno.map((c) => {
    const conta: Record<Cor, number> = { verde: 0, amarelo: 0, vermelho: 0 };
    for (const s of doFiltro) {
      const cor = corNoCiclo(s, c);
      if (cor) conta[cor]++;
    }
    // A publicar: há município do filtro com a cor só sugerida no ciclo (sem decisão do Comitê).
    const aPublicar = doFiltro.some((s) => {
      const x = s.ciclos.find((y) => y.ciclo === c);
      return x !== undefined && !x.antes_do_projeto && !x.decisao;
    });
    return { ciclo: c, conta, total: conta.verde + conta.amarelo + conta.vermelho, aPublicar };
  });
  const contagemEmLinha = coresPorCiclo.length <= 4;
  const A_PUBLICAR = 'a publicar: cor sugerida';

  // ---- Z4: convergência entre a pesquisa e as ocorrências no ciclo
  const conv = convergencia(doFiltro, ciclo);
  const naMatriz = (pesquisa: Cor, ocorr: Cor): number => conv.pares.filter((p) => p.pesquisa === pesquisa && p.ocorrencias === ocorr).length;
  // A diagonal (as cores batem) no verde claro; os cantos que divergem (verde × vermelho) no vermelho claro.
  const fundoDaCelula = (pesquisa: Cor, ocorr: Cor): string =>
    pesquisa === ocorr ? tons.verde.fundo : divergem(pesquisa, ocorr) ? tons.vermelho.fundo : '#ffffff';
  const paresOrdenados = [...conv.pares].sort(
    (a, b) =>
      Number(conv.divergentes.includes(b)) - Number(conv.divergentes.includes(a)) ||
      nomeDoMunicipio(municipio.get(a.municipio)!).localeCompare(nomeDoMunicipio(municipio.get(b.municipio)!), 'pt-BR'),
  );

  // ---- Z5: distribuição do ICA dos coordenadores dos municípios do filtro
  const coordenadoresDoFiltro = new Set(projetosDoFiltro.flatMap((p) => (p.coordenador === null ? [] : [p.coordenador])));
  const comIca = [...coordenadoresDoFiltro].flatMap((id) => {
    const c = ica.porCoordenador.get(id);
    return c ? [{ id, ...c, nome: dados.coordenadores.find((x) => x.id === id)?.nome ?? c.nome }] : [];
  });
  const porFaixa = FAIXAS_ICA.map((f, i) => {
    const de = i === 0 ? Number.NEGATIVE_INFINITY : FAIXAS_ICA[i - 1]!.ate;
    return { ...f, quem: comIca.filter((c) => c.ica > de && c.ica <= f.ate).sort((a, b) => a.ica - b.ica) };
  });
  const maiorFaixa = Math.max(1, ...porFaixa.map((f) => f.quem.length));
  const naMetaIca = comIca.filter((c) => c.ica >= META_ICA.minimo && c.ica <= META_ICA.maximo).length;
  const [anoIca, nSemestre] = ica.semestre.split('.');

  // ---- N25: a planilha da tela, com os filtros aplicados e o que as zonas mostram: as respostas no prazo (para refazer a
  // média de cada grupo da Z2), a cor da pesquisa e a das ocorrências (a matriz da Z4) e a cor de cada ciclo do ano (Z3).
  const parDe = new Map(conv.pares.map((p) => [p.municipio, p]));
  const nomeDaCor = (cor: Cor | null): string => (cor === null ? 'Antes do projeto' : ROTULO_COR[cor]);
  const baixarPlanilha = (): void =>
    baixarCsv(
      `semaforo_indicadores_spe_${ciclo}.csv`,
      [
        'Município',
        'UF',
        'Gestora de referência',
        'Projetos',
        'Coordenadores',
        ...ciclosDoAno.map((c) => `Cor (${nomeDoCicloNaPlanilha(c)})`),
        'Média da pesquisa',
        'NPS',
        // Decisão 31: a maior nota, a menor e a média.
        'NPS maior',
        'NPS menor',
        'Respostas no prazo',
        'Cor da pesquisa',
        'Respondeu à pesquisa',
        'Reunião de escuta no período',
        'Ocorrências no ciclo',
        'Cor das ocorrências (no trimestre)',
        'Tempo médio de resposta (h)',
        'Plano de ação do vermelho',
      ],
      municipios.map((m) => {
        const s = doFiltro.find((x) => x.municipio === m.id)!;
        const respostas = respostasDe(new Set([m.id]));
        const media = mediaDaPesquisa(respostas);
        const nps = resumoNps(respostas);
        const cor = corNoCiclo(s, ciclo);
        const r = respondeu(s);
        const doMunicipio = ocorrencias.filter((o) => o.municipio === m.id);
        const horas = tempoDeResposta(doMunicipio, P).media_horas;
        const par = parDe.get(m.id);
        return [
          m.nome,
          m.uf,
          dados.pessoas.find((p) => p.id === m.gestora_referencia)?.nome ?? '',
          lista([...new Set(m.projetos.map((p) => p.nome))]),
          lista([...new Set(m.projetos.flatMap((p) => dados.coordenadores.filter((c) => c.id === p.coordenador).map((c) => c.nome)))]),
          ...ciclosDoAno.map((c) => nomeDaCor(corNoCiclo(s, c))),
          media === null ? 'Sem dado' : duasCasas(media),
          nps === null ? 'Sem dado' : duasCasas(nps.media),
          nps === null ? 'Sem dado' : nps.maior,
          nps === null ? 'Sem dado' : nps.menor,
          cor === null ? '' : respostas.length,
          par ? ROTULO_COR[par.pesquisa] : '',
          // Antes do projeto não há pesquisa: nem "Não" nem "Sem dado".
          cor === null ? '' : r === null ? 'Sem dado' : r ? 'Sim' : 'Não',
          cor === null ? '' : reuniaoNoPeriodo(s) ? 'Sim' : 'Não',
          doMunicipio.length,
          par ? ROTULO_COR[par.ocorrencias] : '',
          horas === null ? '' : Math.round(horas),
          cor === 'vermelho' ? situacaoDoPlano(dados, s, ciclo) : '',
        ];
      }),
    );

  return (
    <>
      <TelaDoDesenho tela={TELAS_DO_DESENHO.indicadores} comoLer={<ComoLerEstaTela itens={COMO_LER} porQue={POR_QUE} />}>
        {/* T4-02: o cabeçalho do painel, com os filtros e o "Exportar" à direita. */}
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <h2 className="m-0 text-xl font-bold">Saúde do processo de acompanhamento</h2>
          {/* Cresce até a ponta: o "Exportar" (`sm:ml-auto`) encosta na direita, como no desenho. */}
          <div className="flex-auto">
            <LinhaDeFiltros
              filtros={[
                {
                  id: 'spe-periodo',
                  rotulo: 'Período',
                  valor: ciclo,
                  opcoes: [...dados.ciclos].reverse().map((c) => [c, c === dados.ciclo_atual ? `${nomeDoCiclo(c)} (aberto)` : nomeDoCiclo(c)] as const),
                  aoMudar: mudar('periodo'),
                  classe: LARGURA_DO_PERIODO,
                },
                // No desenho, as listas são estreitas ("Todas ▾"): o nome longo escolhido fica cortado na caixa, e a lista
                // aberta mostra o nome inteiro. O Período segue a opção escolhida (`LARGURA_DO_PERIODO`).
                {
                  id: 'spe-gestora',
                  rotulo: 'Gestora',
                  valor: gestora,
                  opcoes: [['', 'Todas'], ...pessoas.map((p) => [String(p.id), p.nome] as const)],
                  aoMudar: mudar('gestora'),
                  classe: LARGURA_DA_LISTA,
                },
                { id: 'spe-projeto', rotulo: 'Projeto', valor: projeto, opcoes: [['', 'Todos'], ...nomesDeProjeto.map((n) => [n, n] as const)], aoMudar: mudar('projeto'), classe: LARGURA_DA_LISTA },
              ]}
            >
              <Exportar aoBaixarPlanilha={baixarPlanilha} />
            </LinhaDeFiltros>
          </div>
        </div>

        {/* T1-17, "filtro sem resultado": o desenho não tem o estado; a frase fica no lugar das zonas, e os filtros, no alto. */}
        <p role="status" className={semResultado ? 'm-0 mt-5' : 'm-0'}>
          {semResultado && 'Nenhum município com estes filtros. Troque a gestora ou o projeto.'}
        </p>
        {!semResultado && (
          <>
            {/* Z1 (T4-03): 4 em linha no computador, 3 a 768 px e 2 no celular (4.2). */}
            <section aria-labelledby="spe-metas" className="mt-5">
              <h2 id="spe-metas" className="m-0 mb-3 flex items-center gap-2 text-lg font-bold">
                <Bolinha numero={1} />
                Metas do processo
              </h2>
              {/* `list-none` tira a lista do VoiceOver no Safari; o `role="list"` a devolve (como em `ComoLerEstaTela`). */}
              <ul role="list" className="m-0 grid list-none grid-cols-2 gap-3 p-0 md:grid-cols-3 lg:grid-cols-4">
                {metas.map((m) => (
                  <Termometro key={m.rotulo} m={m} />
                ))}
              </ul>
            </section>

            {/* A trilha `minmax(0,1fr)` também abaixo do lg: a `auto` cresce com a largura mínima da tabela aberta (320 px). */}
            <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
              {/* Z2 (T4-04, T4-05, N26, N28, N29). */}
              <CartaoZona
                numero={2}
                // O agrupamento fica no segmentado; o título lido o completa ("…por coordenador"), sem mudar o que se vê.
                titulo={
                  <>
                    Satisfação média por <span className="sr-only">{nomeDoAgrupamento.toLowerCase()}</span>
                  </>
                }
                acao={<Segmentado rotulo="Agrupar por" opcoes={AGRUPAMENTOS} valor={agrupamento} aoMudar={mudar('agrupar')} />}
                tabela={
                  <table className="w-full table-fixed border-collapse text-sm">
                    <caption className="mb-2 text-left font-semibold">
                      Satisfação média por {nomeDoAgrupamento.toLowerCase()} · {nomeDoCiclo(ciclo)}
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col" className={CELULA} style={BORDA}>
                          {nomeDoAgrupamento}
                        </th>
                        {/* Abaixo de 360 px (320 px é o zoom de 400%, WCAG 1.4.10), colunas de número mais estreitas e
                            "Resp." no cabeçalho: sobra lugar para "Maracanaú-CE" sem partir a palavra. */}
                        <th scope="col" className={`${CELULA} w-[3.4rem] max-[359px]:w-11 sm:w-16`} style={BORDA}>
                          Média
                        </th>
                        <th scope="col" className={`${CELULA} w-11 max-[359px]:w-10 sm:w-16`} style={BORDA}>
                          NPS
                        </th>
                        {/* 72 px no celular ("Respostas" tem 61): a 360 px, "Rondonópolis-MT" cabe sem partir a palavra. */}
                        <th scope="col" className={`${CELULA} w-[4.5rem] max-[359px]:w-12 sm:w-[5.25rem]`} style={BORDA}>
                          <Abreviado curto="Resp." nome="Respostas" />
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...comValor, ...semValor].map((l) => (
                        <tr key={l.chave}>
                          <th scope="row" className={`${CELULA} break-words font-normal`} style={BORDA}>
                            {l.rotulo}
                          </th>
                          <td className={`${CELULA} tabular-nums`} style={BORDA}>
                            {l.media === null ? '—' : duasCasas(l.media)}
                          </td>
                          <td className={`${CELULA} tabular-nums`} style={BORDA}>
                            {l.nps === null ? '—' : duasCasas(l.nps)}
                          </td>
                          <td className={`${CELULA} tabular-nums`} style={BORDA}>
                            {l.respostas}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                }
              >
                <Segmentado
                  rotulo="Medida"
                  opcoes={[
                    ['media', `Média ${minima} a ${maxima}`],
                    ['nps', 'NPS'],
                  ]}
                  valor={medida}
                  aoMudar={mudar('medida')}
                />
                <p className="m-0 mb-3 mt-3 text-sm" style={APOIO}>
                  {legenda}
                </p>
                {comValor.length === 0 ? (
                  <p className="m-0">Nenhuma resposta à pesquisa neste ciclo.</p>
                ) : (
                  <ol role="list" aria-label={`Ranking por ${nomeDoAgrupamento.toLowerCase()}`} className="m-0 list-none space-y-2 p-0">
                    {comValor.map((l) => {
                      const v = valorDe(l)!;
                      return (
                        <li key={l.chave} className="grid grid-cols-[minmax(0,1fr)_3rem] items-center gap-x-3 gap-y-1 sm:grid-cols-[minmax(7rem,11rem)_minmax(0,1fr)_3rem]">
                          <span data-rotulo className="col-span-2 break-words sm:col-span-1">
                            {l.rotulo}
                          </span>
                          <Barra fracao={v / escala} cor={forte[corDoValor(v)]} alta="h-3.5" />
                          <span data-valor className="text-right font-semibold tabular-nums">
                            {duasCasas(v)}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                )}
                {semValor.length > 0 && (
                  <p className="m-0 mt-3 text-sm" style={APOIO}>
                    {/* Como `lista`, mas com o rótulo: por município, o nome é o link para a Ficha (L5). */}
                    {/* Com a pesquisa aberta, o prazo ainda corre (como o "pesquisa aberta até" da Z1). */}
                    {pesquisaAberta ? `Ainda sem resposta (pesquisa aberta até ${formatarPrazo(abertaAte, hoje)}):` : 'Sem resposta no ciclo:'}{' '}
                    {semValor.map((l, i) => (
                      <Fragment key={l.chave}>
                        {i === 0 ? '' : i === semValor.length - 1 ? ' e ' : ', '}
                        {l.rotulo}
                      </Fragment>
                    ))}
                    .
                  </p>
                )}
              </CartaoZona>

              {/* Z3 (T4-06, N27): colunas empilhadas a 100%, verde embaixo e vermelho em cima. */}
              <CartaoZona
                numero={3}
                titulo="Cores da rede por ciclo"
                // No lg, ao lado do ranking: o cartão tem a altura dele, e o gráfico cresce até o fim (sem o vazio embaixo).
                className="lg:flex lg:flex-col"
                tabela={
                  <table className="w-full table-fixed border-collapse text-sm">
                    <caption className="mb-2 text-left font-semibold">Cores da rede por ciclo (nº de municípios)</caption>
                    <thead>
                      <tr>
                        {['Ciclo', 'Verde', 'Amarelo', 'Vermelho'].map((t) => (
                          <th key={t} scope="col" className={CELULA} style={BORDA}>
                            {t}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {coresPorCiclo.map(({ ciclo: c, conta, aPublicar }) => (
                        <tr key={c}>
                          <th scope="row" className={`${CELULA} font-normal`} style={BORDA}>
                            {nomeDoCiclo(c)}
                            {aPublicar && ` (${A_PUBLICAR})`}
                          </th>
                          {CORES.map((cor) => (
                            <td key={cor} className={`${CELULA} tabular-nums`} style={BORDA}>
                              {conta[cor]}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                }
              >
                <p className="m-0 text-sm" style={APOIO}>
                  Verde · amarelo · vermelho (nº de municípios)
                  {coresPorCiclo.some((x) => x.aPublicar) && ` · * ${A_PUBLICAR}`}
                </p>
                <ol role="list" aria-label="Municípios por cor em cada ciclo" className="m-0 mt-4 flex flex-1 list-none justify-around gap-2 p-0">
                  {coresPorCiclo.map(({ ciclo: c, conta, total, aPublicar }) => (
                    <li key={c} className="flex min-w-0 flex-1 flex-col items-center">
                      <span className="sr-only">
                        {nomeDoCiclo(c)}: {conta.verde} em verde, {conta.amarelo} em amarelo e {conta.vermelho} em vermelho
                        {aPublicar && ` (${A_PUBLICAR})`}
                      </span>
                      {/* 192 px (`min-h-48`, a altura de antes); no lg, cresce com o cartão. */}
                      <div data-pilha aria-hidden="true" className="flex min-h-48 w-full max-w-14 flex-1 flex-col overflow-hidden rounded-t-[3px]">
                        {(['vermelho', 'amarelo', 'verde'] as const).map((cor) => (
                          <div key={cor} data-cor={cor} style={{ height: `${total === 0 ? 0 : (conta[cor] / total) * 100}%`, background: forte[cor] }} />
                        ))}
                      </div>
                      <span aria-hidden="true" data-rotulo className="mt-2 font-bold">
                        {curtoDoCiclo(c)}
                        {aPublicar && '*'}
                      </span>
                      {/* Em linha ("42 · 14 · 4"), como no desenho, quando cabe: até 4 ciclos e a partir de 576 px. Uma
                          embaixo da outra, a ordem da legenda (verde em cima) é a contrária da coluna: cada número vai
                          no tom escuro da sua cor (4,5:1 no branco). */}
                      <span aria-hidden="true" data-contagem className="text-center text-sm tabular-nums" style={APOIO}>
                        {CORES.map((cor, i) => (
                          <Fragment key={cor}>
                            {i > 0 && <span className={contagemEmLinha ? 'hidden sm:inline' : 'hidden'}> · </span>}
                            <span
                              data-cor={cor}
                              className={contagemEmLinha ? 'block max-sm:text-[color:var(--tom)] sm:inline' : 'block text-[color:var(--tom)]'}
                              style={{ '--tom': tons[cor].texto } as CSSProperties}
                            >
                              {conta[cor]}
                            </span>
                          </Fragment>
                        ))}
                      </span>
                    </li>
                  ))}
                </ol>
              </CartaoZona>
            </div>

            <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
              {/* Z4 (T4-07, D10): a matriz da V2 10.5, cor da pesquisa × cor das ocorrências. */}
              <CartaoZona
                numero={4}
                titulo="Convergência entre pesquisa e ocorrências"
                tabela={
                  <table className="w-full table-fixed border-collapse text-sm">
                    <caption className="mb-2 text-left font-semibold">Pesquisa e ocorrências por município · {nomeDoCiclo(ciclo)}</caption>
                    <thead>
                      <tr>
                        <th scope="col" className={CELULA} style={BORDA}>
                          Município
                        </th>
                        {/* Abaixo de 576 px, as duas colunas de cor estreitas e a cor como na matriz: a pílula quebrava com a
                            bolinha sozinha, e o nome do município, no meio da palavra. Abaixo de 360 px, 64 px ("Vermelho"
                            em 12 px tem ~55). */}
                        {['Pesquisa', 'Ocorrências'].map((t) => (
                          <th key={t} scope="col" className={`${CELULA} w-[5.25rem] max-[359px]:w-16 sm:w-auto`} style={BORDA}>
                            {t === 'Ocorrências' ? <Abreviado curto="Ocorr." nome={t} /> : t}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {paresOrdenados.map((p) => (
                        <tr key={p.municipio}>
                          <th scope="row" className={`${CELULA} break-words font-normal`} style={BORDA}>
                            <NomeDoMunicipio m={municipio.get(p.municipio)!} />
                            {conv.divergentes.includes(p) && <strong className="block">divergem</strong>}
                          </th>
                          {[p.pesquisa, p.ocorrencias].map((cor, i) => (
                            <td key={i} className={CELULA} style={BORDA}>
                              <span className="sm:hidden">
                                <NomeDaCor cor={cor} />
                              </span>
                              <span className="max-sm:hidden">
                                <PilulaCor cor={cor} />
                              </span>
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                }
              >
                <p className="m-0 text-sm" style={APOIO}>
                  Linhas: a cor da pesquisa (média e NPS) · colunas: a cor das ocorrências, contadas nos 3 meses até o fim do ciclo (nº de municípios)
                </p>
                {/* A pílula ou o nome da cor no cabeçalho (`CorDoEixo`) seguem a largura da matriz (container query). */}
                <div className="[container-type:inline-size]">
                <table className="mt-3 w-full table-fixed border-collapse text-center">
                  <caption className="sr-only">Cor da pesquisa × cor das ocorrências · {nomeDoCiclo(ciclo)}</caption>
                  {/* Cada cabeçalho diz o seu eixo para o leitor de tela (WCAG 1.3.1); o canto diz para quem vê. */}
                  <thead>
                    <tr>
                      {/* O canto é só para quem vê, a partir de 576 px: fora da árvore de acessibilidade, ele não vira o
                          cabeçalho da coluna das cores da pesquisa ("Pesquisa Ocorrências, Pesquisa Verde"). O fundo e a
                          cor, os do `thead th` do Semáforo (integra.css). */}
                      <td
                        aria-hidden="true"
                        className="px-0.5 py-1 text-left align-bottom font-semibold sm:p-1"
                        style={{ background: 'var(--sem-fundo)', color: 'var(--sem-texto-cabecalho)' }}
                      >
                        <span className="hidden text-xs sm:block">
                          Pesquisa&nbsp;↓ <br />
                          Ocorrências&nbsp;→
                        </span>
                      </td>
                      {CORES.map((cor) => (
                        <th key={cor} scope="col" className="px-0.5 py-1 align-bottom sm:p-1">
                          <span className="sr-only">Ocorrências</span> <CorDoEixo cor={cor} />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {CORES.map((pesquisa) => (
                      <tr key={pesquisa}>
                        <th scope="row" className="px-0.5 py-1 text-left sm:p-1">
                          <span className="sr-only">Pesquisa</span> <CorDoEixo cor={pesquisa} />
                        </th>
                        {CORES.map((ocorr) => (
                          <td key={ocorr} className="border border-solid p-3 text-xl font-bold tabular-nums" style={{ ...BORDA, background: fundoDaCelula(pesquisa, ocorr) }}>
                            {naMatriz(pesquisa, ocorr)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
                <p className="m-0 mt-3 text-sm" style={APOIO}>
                  Na diagonal, as duas cores batem. Nos cantos, uma é verde e a outra vermelha: divergem {conv.divergentes.length} de{' '}
                  {conv.comparados} {conv.comparados === 1 ? 'município' : 'municípios'} com pesquisa no ciclo.
                </p>
              </CartaoZona>

              {/* Z5 (T4-07, D10): o histograma do ICA, com a faixa da meta (Módulo 1). */}
              <CartaoZona
                numero={5}
                titulo="Distribuição do ICA"
                tabela={
                  <table className="w-full table-fixed border-collapse text-sm">
                    <caption className="mb-2 text-left font-semibold">Coordenadores por faixa do ICA</caption>
                    <thead>
                      <tr>
                        <th scope="col" className={`${CELULA} w-[7.5rem]`} style={BORDA}>
                          Faixa do ICA
                        </th>
                        <th scope="col" className={CELULA} style={BORDA}>
                          Coordenadores
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {porFaixa.map((f) => (
                        <tr key={f.rotulo}>
                          <th scope="row" className={`${CELULA} font-normal`} style={BORDA}>
                            {f.rotulo}
                            {f.naMeta && ' (meta)'}
                          </th>
                          <td className={`${CELULA} break-words`} style={BORDA}>
                            <strong className="tabular-nums">{f.quem.length}</strong>
                            {f.quem.length > 0 && `: ${f.quem.map((c) => `${c.nome} (${c.ica})`).join(', ')}`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                }
              >
                <p className="m-0 text-sm" style={APOIO}>
                  ICA publicado do {nSemestre}º semestre de {anoIca} · {naMetaIca} de {comIca.length} {comIca.length === 1 ? 'coordenador' : 'coordenadores'} com o ICA entre {META_ICA.minimo} e{' '}
                  {META_ICA.maximo} (meta). O ICA é semestral: vale o último publicado, qualquer que seja o Período.
                </p>
                <div className="mt-3 grid grid-cols-5 gap-x-2">
                  {/* A faixa da meta, atrás das 3 colunas do meio. */}
                  <div aria-hidden="true" className="col-start-2 col-end-5 row-start-1 rounded-md" style={{ background: VISUAL_SEMAFORO.caixa }} />
                  <p aria-hidden="true" className="col-start-2 col-end-5 row-start-1 m-0 pt-1 text-center text-xs font-semibold" style={{ color: VISUAL_SEMAFORO.link }}>
                    meta: {META_ICA.minimo} a {META_ICA.maximo}
                  </p>
                  <ol role="list" aria-label="Coordenadores por faixa do ICA" className="col-start-1 col-end-6 row-start-1 m-0 grid list-none grid-cols-5 gap-x-2 p-0">
                    {porFaixa.map((f) => (
                      <li key={f.rotulo} className="flex flex-col items-center">
                        {/* Uma frase por faixa; o número e o rótulo da coluna ficam fora, para não soarem como "3 até 69". */}
                        <span className="sr-only">
                          {f.rotulo}: {f.quem.length} {f.quem.length === 1 ? 'coordenador' : 'coordenadores'}, {f.naMeta ? 'na meta' : 'fora da meta'}
                        </span>
                        <div aria-hidden="true" className="flex w-full flex-col items-center justify-end px-1 pt-6" style={{ height: ALTURA_DO_GRAFICO + 48 }}>
                          <span data-valor className="text-sm font-semibold tabular-nums">
                            {f.quem.length}
                          </span>
                          <div
                            aria-hidden="true"
                            className="w-full max-w-12 rounded-t-[3px]"
                            style={{ height: (f.quem.length / maiorFaixa) * ALTURA_DO_GRAFICO, background: f.naMeta ? forte.verde : forte.amarelo }}
                          />
                        </div>
                        {/* Abaixo de 576 px, 12 px; de 360 px em diante, "110–130" sem partir no traço (cabe na coluna de
                            ~49 px). "até 69" e "131 ou mais" quebram no espaço; a 320 px, todas podem quebrar. */}
                        <span aria-hidden="true" data-rotulo className={`mt-1 text-center text-sm max-sm:text-xs ${f.naMeta ? 'min-[360px]:whitespace-nowrap' : ''}`}>
                          {f.rotulo}
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              </CartaoZona>
            </div>
          </>
        )}
      </TelaDoDesenho>
      <div className="mt-4">
        <AvisoQuemVe tela="lider" />
      </div>
    </>
  );
}
