/**
 * Tela 2 · Ficha do município (DADOS SIMULADOS), no desenho V3 (v3_p03; V2 p17; especificação de fidelidade de
 * 02/12/2026, T2-01 a T2-11 e N11 a N14). A ficha é lida de cima para baixo como uma história:
 * 1. quem é o município: nome, UF, a cor atual (ou "Vermelho provisório desde dd/mm: aguarda o Comitê"), o ciclo em que
 *    foi publicada, a gestora de referência, os coordenadores e as coleções; e "Exportar ficha (PDF)";
 * 2. a linha do tempo das cores, um ponto por ciclo publicado, com a decisão do Comitê no mouse, no foco e no toque;
 * 3. os 5 indicadores do ciclo da cor publicada, com o valor, a cor, a comparação com o ciclo anterior ("▼ era 0") e a
 *    fonte do dado. Por decisão do dono (03/12), ▲ é melhorou e ▼ é piorou;
 * 4. o histórico em 6 abas (`?aba=`): Ocorrências, Escutas, Momento reservado (só para quem lê o momento reservado),
 *    Observações, Pesquisas e Histórico. Cada aba mostra o que os dados simulados já têm, ou "Nenhum registro neste
 *    município";
 * 5. a resposta à cor: o mesmo cartão em todas as cores, com o título e a borda da cor (D7), as tarefas da cor atual com
 *    o prazo e a situação, o que se repete, e "Abrir plano de ação".
 */
import { useEffect, useLayoutEffect, useRef, useState, type JSX, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Link, useLocation, useParams, useSearchParams } from 'react-router';
import { Alert } from 'antd';

import ResponsiveTable, { VISIVEL_A_PARTIR, type ColunaResponsiva } from '../../../components/ResponsiveTable';
import { formatarDia } from '../ica/componentes/estilos';
import { imprimirPagina } from '../ica/exportar';
import MarcaMunicipioInativo from '../MarcaMunicipioInativo';
import { VISUAL_SEMAFORO } from '../visual';
import { QUEM_LE_O_RESERVADO } from '../quemVe';
import { Abas, type Aba } from './componentes/Abas';
import { coordenadoresDoMunicipio } from './componentes/corEAlerta';
import { LinhaDoTempoDasCores, type PontoDaLinha } from './componentes/LinhaDoTempoDasCores';
import {
  AbaConfidencial,
  Bolinha,
  BotaoSecundario,
  CartaoZona,
  ComoLerEstaTela,
  PilulaCor,
  Selo,
  SeloNeutro,
  SeloPrazo,
  Tendencia,
} from './componentes/PecasDoDesenho';
import { AvisoQuemVe } from './componentes/PecasDoRegistro';
import { SituacaoDaTarefa } from './componentes/SituacaoDaTarefa';
import { cronogramaDoMunicipio, previaDoIndicador3 } from './coordenador';
import {
  cicloAnterior,
  momentosReservados,
  periodoDoCiclo,
  prazoDaPesquisaNoMunicipio,
  referenciaDoCiclo,
  valoresDoCiclo,
  type MomentoReservadoDaReuniao,
  type ReuniaoEscuta,
} from './dados';
import { RAIZ, usePerfil, type ChavePerfil } from './navegacao';
import type { Parametros } from './parametros';
import { observacoesDoMunicipio, type ObservacaoDoMunicipio } from './pedagogica';
import { daReferencia } from './rede';
import {
  duasCasas,
  estadoDaTarefa,
  GRAVIDADE,
  horasEntre,
  lista,
  mediaDaPesquisa,
  JANELA_DAS_OCORRENCIAS,
  ocorrenciasNaJanela,
  respostaPorCor,
  resumoNps,
  ROTULO_COR,
  ROTULO_TRAZIDA_POR,
  textoDaReuniao,
} from './regras';
import { AvancarStatus, AvisoDaRevisao, ReverTipo, SeloStatus, TipoOriginal, type Revisao } from './Ocorrencias';
import { reuniaoEsperandoAta, reuniaoSoParaLeitura, useSemaforoDemo } from './SemaforoDemoContext';
import type { Ciclo, Cor, CorIndicador, DecisaoComite, Indicador, Ocorrencia, OrigemOcorrencia, RespostaPesquisa, TarefaResposta, ValoresIndicadores } from './tipos';
import { voltarDaFicha } from './voltarDaFicha';

const APOIO = { color: VISUAL_SEMAFORO.textoCabecalho };
const VAZIO = 'Nenhum registro neste município';

/** "2026.4" → "C4 · 2026" (a linha do tempo, p3 Z2). */
function cicloCurto(ciclo: Ciclo): string {
  const [ano, n] = ciclo.split('.');
  return `C${n} · ${ano}`;
}

/** "AAAA-MM-DD" → "dd/mm". */
const diaMes = (data: string): string => formatarDia(data).slice(0, 5);

/**
 * Nas tabelas, "dd/mm" como no desenho; nos anos anteriores, o ano embaixo (as abas guardam todos os anos). Em duas
 * linhas, a coluna da data fica estreita e sobra espaço para a origem e a descrição.
 */
function DiaDaTabela({ data, hoje }: { data: string; hoje: string }): JSX.Element {
  return (
    <>
      <span className="block">{diaMes(data)}</span>
      {!data.startsWith(hoje.slice(0, 4)) && <span className="block">{data.slice(0, 4)}</span>}
    </>
  );
}

// ---------------------------------------------------------------- as decisões (linha do tempo e aba Histórico)

const QUEM_DECIDIU = { comite_ordinario: 'Comitê ordinário', comite_extraordinario: 'Comitê extraordinário' } as const;
const corEscrita = (cor: Cor): string => ROTULO_COR[cor].toLowerCase();

/**
 * O que a decisão fez: o vermelho na hora (decisão 38), ou o Comitê que confirmou, alterou (com a justificativa) ou,
 * depois do vermelho na hora no mesmo ciclo, o confirmou ou desfez (decisão 42).
 */
function oQueDecidiu(d: DecisaoComite, anterior: DecisaoComite | undefined, aguardaComite: boolean): string {
  if (d.origem === 'vermelho_automatico') return `vermelho na hora, sem esperar o Comitê${aguardaComite ? '; aguarda o Comitê' : ''}`;
  const depoisDoVermelhoNaHora = anterior?.origem === 'vermelho_automatico' && anterior.ciclo === d.ciclo;
  const acao = depoisDoVermelhoNaHora
    ? d.cor_publicada === 'vermelho'
      ? 'confirmou o vermelho na hora'
      : `desfez o vermelho na hora e publicou ${corEscrita(d.cor_publicada)}`
    : d.cor_publicada === d.cor_sugerida
      ? `confirmou a cor sugerida (${corEscrita(d.cor_publicada)})`
      : `alterou a cor sugerida (${corEscrita(d.cor_sugerida)}) para ${corEscrita(d.cor_publicada)}`;
  return `${QUEM_DECIDIU[d.origem]} ${acao}`;
}

interface DecisaoNaFicha {
  d: DecisaoComite;
  /** A posição na lista: a chave da linha. O Comitê pode decidir duas vezes no mesmo dia, com a mesma origem. */
  i: number;
  /** "Comitê ordinário confirmou a cor sugerida (verde)". */
  texto: string;
}

// ---------------------------------------------------------------- Z3: os 5 cartões

/** Os rótulos dos cartões do desenho (p3 Z3). */
const ROTULO_DO_CARTAO: Record<Indicador, string> = {
  media_pesquisa: 'Média da pesquisa',
  nps: 'NPS do articulador',
  cronograma: 'Cronograma cumprido',
  ocorrencias: 'Ocorrências',
  resposta_pesquisa: 'Resposta à pesquisa',
};

/** O número do cartão, escrito como na tela ("4,67", "91,67%", "1", "Sim"); `null` quando não há dado. */
function valorDoCartao(indicador: Indicador, v: ValoresIndicadores): string | null {
  switch (indicador) {
    case 'media_pesquisa':
      return v.media_pesquisa === null ? null : duasCasas(v.media_pesquisa);
    case 'nps':
      return v.nps === null ? null : duasCasas(v.nps);
    case 'cronograma':
      // O pendente não tem valor final: o cartão mostra a prévia (Z3, `contexto.previa`), e a pílula diz "Pendente".
      return v.cronograma === null ? null : `${duasCasas(v.cronograma)}%`;
    case 'ocorrencias':
      return String(v.ocorrencias.leves + v.ocorrencias.reclamacoes);
    case 'resposta_pesquisa':
      return v.resposta_pesquisa.ciclo_atual === null ? null : v.resposta_pesquisa.ciclo_atual ? 'Sim' : 'Não';
  }
}

interface ContextoDaFonte {
  respostas: number;
  /** A menor e a maior nota de recomendação do ciclo (decisão 31). */
  notas: { menor: number; maior: number } | null;
  /** "15/12" enquanto a pesquisa do ciclo está aberta. */
  pesquisaAte: string | null;
  semCoordenador: boolean;
  confirmadoNaEscuta: boolean;
  /** I3 pendente: o prazo do relatório do ciclo ("08/01") e a prévia "se o ciclo fechasse hoje" (d3 p10). */
  prazoRelatorio: string;
  previa: number | null;
}

/** Sem pesquisa no ciclo, o cartão diz de quem é a pendência (crítica T2-06, com o texto do V2 p10). */
const NAO_ENVIADA = 'pesquisa não enviada: pendência da gestora, não do município';

/** A linha cinza do cartão: de onde vem o dado ("3 respostas", "confirmado na escuta", "1 leve no trimestre"…). */
function fonteDoCartao(indicador: Indicador, v: ValoresIndicadores, c: ContextoDaFonte): string {
  const semResposta = c.pesquisaAte
    ? `pesquisa aberta até ${c.pesquisaAte}`
    : v.resposta_pesquisa.ciclo_atual === null
      ? NAO_ENVIADA
      : 'nenhuma resposta no ciclo';
  switch (indicador) {
    case 'media_pesquisa':
      return v.media_pesquisa === null ? semResposta : `${c.respostas} ${c.respostas === 1 ? 'resposta' : 'respostas'}`;
    case 'nps':
      if (v.nps === null) return semResposta;
      // Decisão 31: a média dá a cor; a menor e a maior nota vêm junto.
      return c.notas && c.notas.menor !== c.notas.maior ? `${c.respostas} respostas, de ${c.notas.menor} a ${c.notas.maior}` : `${c.respostas} ${c.respostas === 1 ? 'resposta' : 'respostas'}`;
    case 'cronograma':
      // d3 p10: o número vem dos registros do coordenador, e vale o confirmado na escuta; o sistema mostra a origem.
      // d3 p16: com o ciclo aberto, o número grande é a prévia; a linha cinza diz que é prévia e até quando.
      if (v.cronograma_pendente) return `${c.previa === null ? '' : 'prévia · '}relatório do ciclo até ${c.prazoRelatorio}`;
      if (v.cronograma !== null) return c.confirmadoNaEscuta ? 'confirmado na escuta' : 'dos registros do coordenador (fichas A e C)';
      return c.semCoordenador ? 'sem coordenador: sem registros no ciclo' : 'nada previsto no ciclo';
    case 'ocorrencias': {
      const { leves, reclamacoes } = v.ocorrencias;
      const partes = [
        ...(reclamacoes > 0 ? [`${reclamacoes} ${reclamacoes === 1 ? 'reclamação' : 'reclamações'}`] : []),
        ...(leves > 0 ? [`${leves} ${leves === 1 ? 'leve' : 'leves'}`] : []),
      ];
      // I4 (d3 p10): contam as dos 3 meses até o fim do ciclo; as de antes ficam guardadas.
      return partes.length > 0 ? `${lista(partes)} ${JANELA_DAS_OCORRENCIAS.nome}` : `nenhuma ${JANELA_DAS_OCORRENCIAS.nome}`;
    }
    case 'resposta_pesquisa': {
      const { ciclo_atual } = v.resposta_pesquisa;
      if (ciclo_atual === null) return c.pesquisaAte ? `pesquisa aberta até ${c.pesquisaAte}` : NAO_ENVIADA;
      return ciclo_atual ? 'no prazo do ciclo' : 'não respondeu no prazo';
    }
  }
}

/** A comparação com o ciclo anterior, pela cor do indicador: "▼ era 3,80" piorou, "▲" melhorou, "=" ficou. */
function Comparacao({
  indicador,
  antes,
  agora,
  valor,
}: {
  indicador: Indicador;
  antes: { cor: CorIndicador; v: ValoresIndicadores } | null;
  agora: CorIndicador;
  /** O valor do cartão agora, para não repetir "era Não" quando só a cor mudou. */
  valor: string | null;
}): JSX.Element | null {
  if (!antes || antes.cor === 'sem_dado' || agora === 'sem_dado') return null;
  const diferenca = GRAVIDADE[agora] - GRAVIDADE[antes.cor];
  const tipo = diferenca > 0 ? 'piorou' : diferenca < 0 ? 'melhorou' : 'igual';
  if (indicador === 'resposta_pesquisa' && tipo === 'igual') {
    // O desenho escreve "= respondeu", sem o "era".
    return (
      <SeloNeutro>
        <span aria-hidden="true">=</span>
        <span className="sr-only">sem mudança,</span> {antes.v.resposta_pesquisa.ciclo_atual ? 'respondeu' : 'não respondeu'}
      </SeloNeutro>
    );
  }
  const era = valorDoCartao(indicador, antes.v) ?? '';
  // O mesmo valor com outra cor ("Não" no 2º ciclo seguido sem resposta passa de amarelo a vermelho): o "era" é a cor.
  return <Tendencia tipo={tipo} era={tipo !== 'igual' && era === valor ? corEscrita(antes.cor) : era} />;
}

// ---------------------------------------------------------------- Z4 e Z5

type ChaveAba = 'ocorrencias' | 'escutas' | 'reservado' | 'observacoes' | 'pesquisas' | 'historico';

/**
 * Quem lê o momento reservado (d3 p4 e p5; decisões 62 e 78, revistas em 04/12): a gestora de referência do município,
 * a SPE e a Gerente Operacional (coluna "SPE / Oper.", um perfil só na demonstração), a Líder do NFP e a Diretoria
 * (perfil "lider"). As outras gestoras não (`daReferencia`). Na versão real, o filtro é do servidor.
 */
const LEEM_O_RESERVADO: ReadonlySet<ChavePerfil> = new Set<ChavePerfil>(['spe', 'gestora_referencia', 'lider']);

const ABAS: readonly Aba<ChaveAba>[] = [
  { chave: 'ocorrencias', rotulo: 'Ocorrências' },
  { chave: 'escutas', rotulo: 'Escutas' },
  // L4d: o cadeado também na aba da Ficha, no cinza das outras abas (i4 p03): o vermelho é da aba da Tela 9 (T9-03).
  { chave: 'reservado', rotulo: <AbaConfidencial tom="neutro">Momento reservado · restrito</AbaConfidencial> },
  { chave: 'observacoes', rotulo: 'Observações' },
  { chave: 'pesquisas', rotulo: 'Pesquisas' },
  { chave: 'historico', rotulo: 'Histórico' },
];

/**
 * Por onde a ocorrência chegou, curto como no desenho ("Escuta"). A registrada na Tela 8 diz quem a trouxe
 * ("Relacionamento" ou "Distribuidor", `trazida_por`); a simulada de antes dela, sem isso, sai com o Relacionamento.
 */
const ORIGEM: Record<OrigemOcorrencia, string> = {
  fluxo_unico: 'Relacionamento',
  reuniao_escuta: 'Escuta',
  momento_reservado: 'Momento reservado',
  ficha_coordenador: 'Ficha do coordenador',
};

function Vazio(): JSX.Element {
  return (
    <p className="m-0 py-3" style={APOIO}>
      {VAZIO}
    </p>
  );
}

const legenda = (texto: string): JSX.Element => <span className="sr-only">{texto}</span>;

/** O adjetivo do que se repete: "Acompanhamento quinzenal" (p3 Z5), "Reunião de escuta trimestral" (crítica T2-10). */
const ADJETIVO_DO_INTERVALO: Readonly<Record<string, string>> = {
  '15 dias': 'quinzenal',
  '2 meses': 'bimestral',
  'ciclo (75 dias)': 'do ciclo',
  '3 meses': 'trimestral',
  '6 meses': 'semestral',
};

/**
 * O prazo-regra da tarefa, como no nome do desenho ("· 5 dias úteis", "· no semestre"), pelos parâmetros de quando ela
 * nasceu (Tela 11).
 */
function prazoDaRegra(t: TarefaResposta, p: Parametros): string {
  const modelo = respostaPorCor(p)[t.cor].tarefas.find((x) => x.chave === t.chave);
  return modelo ? modelo.prazo_texto.replace(/^em (até )?/, '') : '';
}

/** Volta para a tela de onde a ficha foi aberta (`voltarDaFicha.ts`); sem origem, para a porta do perfil. */
function Voltar(): JSX.Element {
  const { para, rotulo } = voltarDaFicha(useLocation().state, usePerfil().perfil.porta);
  return (
    <p className="m-0">
      <Link to={para}>{rotulo}</Link>
    </p>
  );
}

/** Título de zona sem cartão (Z3 e Z4): h2 com a bolinha do número e, se houver, a ajuda, só para o leitor de tela. */
function TituloDeZona({ id, numero, children, ajuda }: { id: string; numero: number; children: string; ajuda?: string }): JSX.Element {
  return (
    <h2 id={id} className="m-0 mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-lg font-bold">
      <Bolinha numero={numero} />
      {children}
      {/* O desenho (p3 Z3) não escreve o ciclo no título; o selo da Z1 já diz o ciclo publicado. O espaço separa a ajuda
          no nome lido. */}
      {ajuda && ' '}
      {ajuda && <span className="sr-only">{ajuda}</span>}
    </h2>
  );
}

const RESPOSTA_DA_COR = { verde: 'verde', amarelo: 'ambar', vermelho: 'vermelho' } as const;

/**
 * As colunas de texto da Z4 aparecem pela largura dela, não pela da janela: o menu lateral do sistema (250 px aberto, 80
 * recolhido) e o "Como ler" à direita (Moldura, G8, a partir de 1700 px) mudam a largura do painel. A tabela tem cerca de
 * 8 px a menos que a Z4.
 * - Ocorrências: as outras 5 colunas e o "+" somam 500 px (cada uma com a palavra ou o selo mais longo dela e 16 px de
 *   espaçamento; a Resposta foi de 76 para 84 px em 05/12, pela fonte do Linux); a Descrição entra com 112 px ou mais, o bastante para "complementar." (93 px) sem partir. Com menos
 *   (abaixo de cerca de 1125 px, com o menu recolhido de 992 a 1279 px), ela vai para o "+" (medido em 04/12).
 * - Escutas: as 3 colunas de largura fixa somam 304 px; "Encaminhamentos" entra quando ela e a Ata ficam com 136 px cada.
 */
const Z4_COM_DESCRICAO = 620;
/**
 * Sem a Descrição, as 5 colunas fixas e o "+" somam 500 px e a tabela tem cerca de 8 px a menos que a Z4: abaixo de 508
 * px (de 866 a 890 px de janela, com a Z5 ao lado), a Origem também vai para o "+" (medido em 05/12).
 */
const Z4_COM_ORIGEM = 508;
const Z4_COM_ENCAMINHAMENTOS = 584;

/**
 * A largura do elemento, seguida pelo ResizeObserver (0 antes da primeira medida). A 1ª medida vem antes da pintura: a
 * tabela já abre com as colunas certas, sem pular.
 */
function useLargura(elemento: HTMLElement | null): number {
  const [largura, setLargura] = useState(0);
  useLayoutEffect(() => {
    if (!elemento) return;
    setLargura(elemento.getBoundingClientRect().width);
    const observador = new ResizeObserver(([medida]) => setLargura(medida?.contentRect.width ?? 0));
    observador.observe(elemento);
    return () => observador.disconnect();
  }, [elemento]);
  return largura;
}

/**
 * Fora do painel do desenho (G8 e A11): o "Como ler esta tela" e o "Por que assim", com os textos da p3, e as peças só
 * da demonstração, o aviso de quem vê na versão real e o "Voltar". Nada disso vai para o PDF da Ficha.
 */
export function ForaDoPainelDaFicha(): JSX.Element {
  const { parametros } = useSemaforoDemo();
  return (
    <div className="print:hidden">
      <ComoLerEstaTela
        itens={[
          {
            titulo: 'Quem é o município:',
            texto: 'nome, UF, cor atual, gestora de referência, coordenadores e coleções. Tudo o que identifica o caso, em uma linha.',
          },
          { titulo: 'De onde vem:', texto: 'um ponto por ciclo publicado. Mostra se o vermelho é novo ou se o município oscila há meses.' },
          { titulo: 'Por que tem esta cor:', texto: 'os 5 indicadores com valor, cor, comparação com o ciclo anterior e a fonte do dado.' },
          { titulo: 'O que já aconteceu:', texto: 'abas com ocorrências, escutas, observações e pesquisas. A aba do momento reservado só aparece para quem tem permissão.' },
          { titulo: 'O que está sendo feito:', texto: 'as tarefas da cor atual, com prazo e situação, e o atalho para o plano de ação.' },
        ]}
        porQue="A ficha é lida de cima para baixo como uma história: identidade, trajetória, causa, fatos e ação. Quem chega por qualquer tela encontra o caso inteiro sem montar o quebra-cabeça."
      />
      <div className="mt-4 flex flex-col gap-3">
        {/* Decisão 50: fora do texto da p3 e do painel. */}
        <p className="m-0">
          Na coluna Resposta das ocorrências: as horas corridas do registro até a resposta ao município (sábado e domingo
          contam); a meta é de {parametros.meta_resposta_horas} h corridas.
        </p>
        <AvisoQuemVe tela="municipio" />
        <Voltar />
      </div>
    </div>
  );
}

/**
 * A rota `municipio/:id` reaproveita o componente de uma Ficha para outra (pelo sino ou pelo voltar): a chave zera o
 * estado, e o aviso da revisão e o do status não passam para o município seguinte.
 */
export default function FichaMunicipio(): JSX.Element {
  const { id } = useParams();
  return <Ficha key={id} />;
}

function Ficha(): JSX.Element {
  const { id } = useParams();
  const { dados, situacoes, parametros, parametrosDaData, observacoes: observacoesDaTela6 } = useSemaforoDemo();
  const { perfil, gestoraDaDemo } = usePerfil();
  const [busca, setBusca] = useSearchParams();
  // N3: só quem chega por `?aba=escutas` (a "ata da escuta" do Comitê) vê a última ata em destaque (L8); clicar na aba
  // depois não acende o destaque.
  const destacarAta = useRef(busca.get('aba') === 'escutas').current;
  // A tela de origem (`voltarDaFicha`) segue no `state` quando a aba muda.
  const estado: unknown = useLocation().state;
  const [revisao, setRevisao] = useState<Revisao | null>(null);
  const [avisoDoStatus, setAvisoDoStatus] = useState('');
  const s = situacoes.find((x) => String(x.municipio) === id);
  const m = dados.municipios.find((x) => String(x.id) === id);
  // N11: na impressão ("Exportar ficha (PDF)" ou a do navegador), todas as abas que o perfil vê, uma embaixo da outra. O
  // `flushSync` desenha antes de o navegador montar as páginas.
  const [imprimindo, setImprimindo] = useState(false);
  const [z4, setZ4] = useState<HTMLElement | null>(null);
  const larguraDaZ4 = useLargura(z4);
  useEffect(() => {
    const antes = (): void => flushSync(() => setImprimindo(true));
    const depois = (): void => setImprimindo(false);
    window.addEventListener('beforeprint', antes);
    window.addEventListener('afterprint', depois);
    return () => {
      window.removeEventListener('beforeprint', antes);
      window.removeEventListener('afterprint', depois);
    };
  }, []);

  // O "Voltar" fica fora do painel (`ForaDoPainelDaFicha`).
  if (!s || !m) return <Alert type="warning" showIcon message="Município não encontrado." />;

  // Decisão de 04/12: a gestora que não é a de referência do município acompanha; o momento reservado, a escuta e o
  // tratamento das ocorrências ficam com a de referência. Nos outros perfis, `true`.
  const daRef = daReferencia(dados, perfil.chave, gestoraDaDemo, m);
  // T8-08: só a gestora de referência do município revê o tipo e avança o status da ocorrência (V2 p4: Ocorrências, C, E
  // e V para ela).
  const trataOcorrencia = perfil.chave === 'gestora_referencia' && daRef;
  const hoje = dados.data_referencia;
  const gestora = dados.pessoas.find((p) => p.id === m.gestora_referencia);
  const coordenadores = coordenadoresDoMunicipio(m, dados.coordenadores).map((c) => c.nome);
  const colecoes = [...new Set(m.projetos.map((p) => p.nome))];
  const vigente = s.decisao_vigente;
  // O ciclo publicado não muda: só a ocorrência do ciclo aberto é revista (os parâmetros da Tela 11 valem nele).
  const { inicio: inicioDoCiclo } = periodoDoCiclo(s.ciclos.at(-1)!.ciclo, parametros);

  // As decisões, em ordem; a última, se for o vermelho na hora, ainda aguarda o Comitê.
  const decisoesDoMunicipio = dados.decisoes.filter((d) => d.municipio === m.id);
  const decisoes: DecisaoNaFicha[] = decisoesDoMunicipio.map((d, i) => ({
    d,
    i,
    texto: oQueDecidiu(d, decisoesDoMunicipio[i - 1], s.aguardando_comite && i === decisoesDoMunicipio.length - 1),
  }));
  const frase = ({ d, texto }: DecisaoNaFicha): string =>
    `${formatarDia(d.publicada_em)}: ${texto}.${d.justificativa ? ` Justificativa: ${d.justificativa}` : ''}`;

  // Z2: um ponto por ciclo publicado (o de antes do projeto não tem cor).
  const pontos: PontoDaLinha[] = s.ciclos.flatMap((c) => {
    if (!c.decisao || c.antes_do_projeto) return [];
    const provisorio = c.decisao.origem === 'vermelho_automatico';
    return [
      {
        ciclo: cicloCurto(c.ciclo),
        cor: c.decisao.cor_publicada,
        nomeDaCor: `${corEscrita(c.decisao.cor_publicada)}${provisorio ? ' provisório' : ''}`,
        decisoes: decisoes.filter((x) => x.d.ciclo === c.ciclo).map(frase),
      },
    ];
  });

  // Z3: os indicadores do ciclo da cor publicada; sem cor publicada, os do ciclo atual.
  const doCiclo = s.ciclos.find((c) => c.ciclo === vigente?.ciclo) ?? s.ciclos.at(-1)!;
  const referenciaDe = (ciclo: Ciclo): string => referenciaDoCiclo(ciclo, hoje);
  const referencia = referenciaDe(doCiclo.ciclo);
  // Como a cor (`avaliarMunicipio`): o ciclo aberto com os parâmetros da Tela 11; o fechado, com o padrão.
  const valoresAte = (ciclo: Ciclo, ate: string): ValoresIndicadores => valoresDoCiclo(dados, m.id, ciclo, ate, parametrosDaData(ate));
  const valores = valoresAte(doCiclo.ciclo, referencia);
  const anterior = s.ciclos.find((c) => c.ciclo === cicloAnterior(doCiclo.ciclo) && !c.antes_do_projeto);
  const valoresAntes = anterior ? valoresAte(anterior.ciclo, referenciaDe(anterior.ciclo)) : null;
  const periodo = periodoDoCiclo(doCiclo.ciclo, parametrosDaData(referencia));
  const emAndamento = referencia === hoje;
  // B1b: a pesquisa do município vai até 10 dias depois do envio dele; sem envio, "não enviada".
  const prazoDaPesquisa = prazoDaPesquisaNoMunicipio(dados, m.id, doCiclo.ciclo, parametrosDaData(referencia), referencia);
  // V2 (p. 9 e p. 11): só as respostas no prazo contam, como na média e no NPS do cartão (PR B1).
  const respostasDoCiclo = dados.respostas.filter(
    (r) => r.municipio === m.id && r.ciclo === doCiclo.ciclo && r.no_prazo && r.respondida_em <= referencia,
  );
  const contexto: ContextoDaFonte = {
    respostas: respostasDoCiclo.length,
    notas: resumoNps(respostasDoCiclo),
    pesquisaAte: emAndamento && prazoDaPesquisa !== null && hoje <= prazoDaPesquisa ? diaMes(prazoDaPesquisa) : null,
    semCoordenador: m.coordenador === null,
    confirmadoNaEscuta: cronogramaDoMunicipio(dados, m.id, doCiclo.ciclo, referencia, periodo.prazo_relatorio).origem === 'confirmado_na_escuta',
    prazoRelatorio: diaMes(periodo.prazo_relatorio),
    previa: previaDoIndicador3(dados, doCiclo.ciclo, referencia, { municipio: m.id }).percentual,
  };

  // Z4
  const leReservado = LEEM_O_RESERVADO.has(perfil.chave) && daRef;
  const abas = ABAS.filter((a) => a.chave !== 'reservado' || leReservado);
  const ativa = abas.find((a) => a.chave === busca.get('aba'))?.chave ?? 'ocorrencias';
  const trocarDeAba = (chave: ChaveAba): void => {
    const nova = new URLSearchParams(busca);
    nova.set('aba', chave);
    setBusca(nova, { replace: true, state: estado });
  };
  // Decisões 62 e 78: a ocorrência do momento reservado só aparece para quem o lê (a contagem da Z3 não muda).
  const ocorrencias = dados.ocorrencias
    .filter((o) => o.municipio === m.id && (leReservado || o.origem !== 'momento_reservado'))
    .sort((a, b) => b.registrada_em.localeCompare(a.registrada_em));
  // I4 e decisão 57: as que saíram da janela de 3 meses ficam na lista, marcadas. Contam as da janela do ciclo que a Z3
  // mostra (o da cor publicada) e as do ciclo atual: sem a 1ª, a leve que deu a cor publicada pareceria fora da conta.
  const contamNaCor = new Set(
    [
      ...ocorrenciasNaJanela(ocorrencias, periodoDoCiclo(doCiclo.ciclo).fim, referencia),
      ...ocorrenciasNaJanela(ocorrencias, periodoDoCiclo(dados.ciclo_atual).fim, hoje),
    ].map((o) => o.id),
  );
  const reunioes = dados.reunioes.filter((x) => x.municipio === m.id).sort((a, b) => b.data.localeCompare(a.data));
  const ultimaAta = reunioes.find((r) => r.ata_em !== null);
  // As observações de formação: as registradas na Tela 6 (também as da amostra semestral, sem tarefa) e as tarefas
  // "observação de formação" concluídas (V2 p14), uma por registro, da mais nova à mais antiga. A decisão 94 (lida da
  // DFF) caiu no plano de 02/12: a observação nasce na Tela 6.
  const observacoes = observacoesDoMunicipio(dados, observacoesDaTela6, m.id).reverse();
  // A aba "Momento reservado": as percepções e as ocorrências com o texto, registradas na Tela 9 (V2 p. 4).
  const momentos = leReservado ? momentosReservados(dados, m.id) : [];
  // As duas abas levam à Tela 9 do município: a gestora de referência registra; a SPE, a Líder e a gestora pedagógica só
  // leem (V2 p. 4). WCAG 2.4.4: "Registrar" só quando a Tela 9 deixa registrar (a mesma regra dela): sem reunião nos
  // últimos `dias_entre_reunioes` dias (ou com uma esperando a ata) e, no momento reservado, sem ele na reunião.
  const registraEscuta = perfil.chave === 'gestora_referencia' && daRef;
  const esperandoAta = reuniaoEsperandoAta(dados.reunioes, m.id, hoje);
  const soParaLeitura = reuniaoSoParaLeitura(dados.reunioes, m.id, hoje, parametros.dias_entre_reunioes, esperandoAta);
  const registraAta = registraEscuta && !soParaLeitura;
  const registraReservado = registraEscuta && !(soParaLeitura ?? esperandoAta)?.reservado;
  const paraTela9 = `${RAIZ}/escuta/nova?municipio=${m.id}`;
  const respostas = dados.respostas.filter((x) => x.municipio === m.id && x.respondida_em <= hoje).sort((a, b) => b.respondida_em.localeCompare(a.respondida_em));
  const todasAsTarefas = dados.tarefas
    .filter((t) => t.municipio === m.id)
    .sort((a, b) => b.criada_em.localeCompare(a.criada_em) || a.prazo_em.localeCompare(b.prazo_em));

  // Z5 (D7): as tarefas da cor atual (a última de cada tipo: as abertas de antes continuam, d3 p14, regra 3), as que se
  // repetem e o plano de ação. O acompanhamento quinzenal aparece como a linha "a cada 15 dias" do desenho (`repetem`),
  // e não como cada tarefa da série.
  const cor = s.cor_vigente;
  // Desde a primeira decisão da cor atual (o vermelho na hora, antes do Comitê que o confirmou).
  const daCorAtual = dados.decisoes.filter((d) => d.municipio === m.id);
  let inicioDaCor = daCorAtual.length;
  while (inicioDaCor > 0 && daCorAtual[inicioDaCor - 1]!.cor_publicada === cor) inicioDaCor--;
  const desde = daCorAtual[inicioDaCor]?.publicada_em ?? '';
  const ultimaDeCada = new Map<string, TarefaResposta>();
  for (const t of dados.tarefas) {
    if (t.municipio !== m.id || t.cor !== cor || t.encerramento !== null || t.chave === 'acompanhamento_quinzenal') continue;
    if (t.concluida_em === null || t.criada_em >= desde) ultimaDeCada.set(t.chave, t);
  }
  const tarefasDaCor = [...ultimaDeCada.values()].sort((a, b) => a.prazo_em.localeCompare(b.prazo_em));
  // "Acompanhamento quinzenal" com o selo "a cada 15 dias", como no desenho (p3 Z5).
  const repetem = respostaPorCor(parametros)[cor].rotina.map((r) => {
    const [nome = r, cada] = r.split(' a cada ');
    const adjetivo = cada === undefined ? undefined : ADJETIVO_DO_INTERVALO[cada];
    return { nome: adjetivo ? `${nome} ${adjetivo}` : nome, cada: cada ? `a cada ${cada}` : null };
  });
  // No desenho (p3 Z5), o acompanhamento vem antes da visita técnica; a reunião de escuta fecha a lista.
  const acompanhamento = repetem.filter((r) => r.nome.startsWith('Acompanhamento'));
  const linhasDaResposta: (TarefaResposta | (typeof repetem)[number])[] = [...tarefasDaCor];
  const visita = tarefasDaCor.findIndex((t) => t.chave === 'visita_tecnica');
  linhasDaResposta.splice(visita === -1 ? linhasDaResposta.length : visita, 0, ...acompanhamento);
  linhasDaResposta.push(...repetem.filter((r) => !acompanhamento.includes(r)));
  const temPlano = dados.tarefas.some((t) => t.municipio === m.id && t.chave === 'plano_acao');

  const selo = vigente
    ? s.aguardando_comite
      ? `${ROTULO_COR[vigente.cor_publicada]} provisório desde ${diaMes(vigente.publicada_em)}: aguarda o Comitê`
      : `publicado no Ciclo ${vigente.ciclo.split('.')[1]} · ${vigente.ciclo.split('.')[0]}`
    : 'ainda sem cor publicada';

  // A Descrição na linha (cortada em 2 linhas, com o texto inteiro no "+") ou só no "+". No papel, sempre na linha, inteira.
  const descricaoNaLinha = imprimindo || larguraDaZ4 >= Z4_COM_DESCRICAO;
  const cortarDescricao = descricaoNaLinha && !imprimindo;
  const origemNoMais = !imprimindo && larguraDaZ4 > 0 && larguraDaZ4 < Z4_COM_ORIGEM;
  // O texto que a Tela 8 grava; o do momento reservado nunca aparece aqui (V2 p4).
  const textoDaDescricao = (o: Ocorrencia): ReactNode =>
    o.origem === 'momento_reservado' ? <AbaConfidencial>confidencial</AbaConfidencial> : o.descricao || '—';
  const colunasOcorrencias: ColunaResponsiva<Ocorrencia>[] = [
    // 56 px ("30/11" e o ano embaixo, 36 px): a 1024 px, com 64, a tabela passava 1 px do contêiner da Z4.
    { title: 'Data', key: 'data', width: 56, className: 'tabular-nums', render: (_v, o) => <DiaDaTabela data={o.data} hoje={hoje} /> },
    // 120 px: "Relacionamento" (99 px) não quebra no meio, nem com a Z5 em 1/3 do painel.
    {
      title: 'Origem',
      key: 'origem',
      width: 120,
      responsive: origemNoMais ? VISIVEL_A_PARTIR.detalhe : VISIVEL_A_PARTIR.md,
      render: (_v, o) => (o.trazida_por ? ROTULO_TRAZIDA_POR[o.trazida_por] : ORIGEM[o.origem]),
    },
    {
      title: 'Tipo',
      key: 'tipo',
      width: 96,
      render: (_v, o) => (
        <>
          {o.tipo === 'reclamacao' ? <Selo tom="vermelho">reclamação</Selo> : <Selo tom="amarelo">leve</Selo>}
          <TipoOriginal ocorrencia={o} />
          {!contamNaCor.has(o.id) && <span className="mt-1 block text-sm">não conta na cor</span>}
        </>
      ),
    },
    {
      title: 'Descrição',
      key: 'descricao',
      // As 6 colunas do desenho com a Z4 de 620 px ou mais (`Z4_COM_DESCRICAO`). Com menos (a 1024 px, com o menu lateral,
      // a Z4 tem 539 px), o texto ficaria com 73 px, partindo a palavra: a Descrição vai para o "+" (exceção da 4.2,
      // medida em 04/12). No PDF (N11) a coluna fica sempre: no papel não há o "+".
      ...(!descricaoNaLinha && { responsive: VISIVEL_A_PARTIR.detalhe }),
      // i4 p03: cada descrição em 1 linha. Na coluna que sobra (173 px a 1280, com o "+" dentro dela) ela ia a 5 a 7
      // linhas: na linha, até 2, e o texto inteiro no "+". O corte é só visual: o leitor de tela lê o texto todo.
      render: (_v, o) => (cortarDescricao ? <span className="line-clamp-2">{textoDaDescricao(o)}</span> : textoDaDescricao(o)),
    },
    ...(cortarDescricao
      ? [{ title: 'Descrição', key: 'descricao_inteira', responsive: VISIVEL_A_PARTIR.detalhe, render: (_v: unknown, o: Ocorrencia) => textoDaDescricao(o) }]
      : []),
    {
      title: 'Status',
      key: 'status',
      width: 104,
      responsive: VISIVEL_A_PARTIR.sm,
      // O selo da Tela 8 (T2-08): aberta, encaminhada, respondida e, no cinza do desenho, encerrada.
      render: (_v, o) => <SeloStatus ocorrencia={o} />,
    },
    {
      title: 'Resposta',
      key: 'resposta',
      // 84 px: com 76, na fonte do Linux o título partia ("Respost|a"; medido em 05/12).
      width: 84,
      className: 'tabular-nums',
      responsive: VISIVEL_A_PARTIR.sm,
      // Decisão 50: o tempo até a resposta, em horas corridas.
      render: (_v, o) => (o.respondida_em ? `${Math.round(horasEntre(o.registrada_em, o.respondida_em))} h` : '—'),
    },
    ...(trataOcorrencia
      ? [
          {
            title: 'Ações da gestora',
            key: 'acoes',
            // T2-08: o desenho tem só as 6 colunas; as ações ficam no "+", em qualquer largura.
            responsive: VISIVEL_A_PARTIR.detalhe,
            render: (_v: unknown, o: Ocorrencia) => (
              // Na linha expandida do celular, as ações encolhem com a célula: o texto do botão quebra a linha (1.4.10).
              <span className="flex min-w-0 max-w-full flex-col items-start gap-2">
                <AvancarStatus ocorrencia={o} aoMudar={setAvisoDoStatus} />
                {o.data >= inicioDoCiclo && <ReverTipo ocorrencia={o} aoRever={setRevisao} />}
              </span>
            ),
          },
        ]
      : []),
  ];
  const nomeDaOcorrencia = (o: Ocorrencia): string => `ocorrência de ${formatarDia(o.data)} às ${o.registrada_em.slice(11, 16)}`;

  const colunasEscutas: ColunaResponsiva<ReuniaoEscuta>[] = [
    { title: 'Data', key: 'data', width: 64, className: 'tabular-nums', render: (_v, x) => <DiaDaTabela data={x.data} hoje={hoje} /> },
    {
      title: 'Periodicidade',
      key: 'periodicidade',
      width: 120,
      responsive: VISIVEL_A_PARTIR.sm,
      render: (_v, x) => (x.periodicidade === 'semestral' ? 'Semestral' : 'Trimestral'),
    },
    // Decisão 48: marcada antes, ata até 5 dias úteis depois.
    {
      title: 'Ata',
      key: 'ata',
      render: (_v, x) => (
        <>
          {textoDaReuniao(x, hoje, parametrosDaData(x.data))}
          {/* O destaque (L8) não é só a borda: o leitor de tela ouve qual é a linha. */}
          {destacarAta && x.id === ultimaAta?.id && <span className="sr-only"> (última ata registrada)</span>}
        </>
      ),
    },
    {
      title: 'Cronograma confirmado',
      key: 'cronograma',
      width: 120,
      responsive: VISIVEL_A_PARTIR.md,
      render: (_v, x) => (x.ata_em === null ? '—' : x.cronograma_confirmado ? 'Sim' : 'Não'),
    },
    {
      title: 'Encaminhamentos',
      key: 'encaminhamentos',
      // Pela largura da Z4 (`Z4_COM_ENCAMINHAMENTOS`): com o "Como ler" ao lado, com 125 px, a palavra partia. No PDF, sempre.
      ...(!imprimindo && larguraDaZ4 < Z4_COM_ENCAMINHAMENTOS && { responsive: VISIVEL_A_PARTIR.detalhe }),
      render: (_v, x) => (x.encaminhamentos === '' ? '—' : x.encaminhamentos),
    },
  ];

  const colunasPesquisas: ColunaResponsiva<RespostaPesquisa>[] = [
    {
      title: 'Data',
      key: 'data',
      width: 96,
      className: 'tabular-nums',
      render: (_v, r) => (
        <>
          <DiaDaTabela data={r.respondida_em} hoje={hoje} />
          {!r.no_prazo && <span className="block text-sm">fora do prazo</span>}
        </>
      ),
    },
    { title: 'Ciclo', key: 'ciclo', width: 104, responsive: VISIVEL_A_PARTIR.sm, render: (_v, r) => cicloCurto(r.ciclo) },
    {
      title: 'Média dos itens',
      key: 'media',
      width: 96,
      className: 'tabular-nums',
      responsive: VISIVEL_A_PARTIR.sm,
      render: (_v, r) => duasCasas(mediaDaPesquisa([r]) ?? 0),
    },
    { title: 'NPS', key: 'nps', width: 72, className: 'tabular-nums', render: (_v, r) => r.nps },
    // V2 p. 7: a função, e o articulador do link (um por articulador); o nome, quando a pessoa o deu. O coordenador não
    // abre a Ficha (V2 10.6: ele vê o resultado sem identificação).
    {
      title: 'Quem respondeu',
      key: 'quem',
      responsive: VISIVEL_A_PARTIR.md,
      render: (_v, r) => (
        <>
          {[r.funcao_respondente, r.articulador].filter(Boolean).join(' · ')}
          {r.identificacao && <span className="block text-sm">{r.identificacao}</span>}
        </>
      ),
    },
    { title: 'O que precisamos melhorar', key: 'comentario', responsive: VISIVEL_A_PARTIR.xl, render: (_v, r) => r.comentario || '—' },
  ];

  const colunasObservacoes: ColunaResponsiva<ObservacaoDoMunicipio>[] = [
    { title: 'Data', key: 'data', width: 64, className: 'tabular-nums', render: (_v, o) => <DiaDaTabela data={o.data} hoje={hoje} /> },
    {
      title: 'Coordenador',
      key: 'coordenador',
      render: (_v, o) => dados.coordenadores.find((c) => c.id === o.coordenador)?.nome ?? '—',
    },
    {
      title: 'Origem',
      key: 'origem',
      render: (_v, o) => (o.origem === 'tela6' ? 'Registrada pela gestora pedagógica' : 'Tarefa concluída na tela Tarefas'),
    },
  ];

  const colunasMomentos: ColunaResponsiva<MomentoReservadoDaReuniao>[] = [
    { title: 'Data', key: 'data', width: 64, className: 'tabular-nums', render: (_v, x) => <DiaDaTabela data={x.data} hoje={hoje} /> },
    { title: 'Percepções do articulador', key: 'percepcoes', render: (_v, x) => x.percepcoes || '—' },
    {
      title: 'Ocorrências',
      key: 'ocorrencias',
      responsive: VISIVEL_A_PARTIR.md,
      render: (_v, x) =>
        x.ocorrencias.length === 0 ? (
          'nenhuma'
        ) : (
          <ul className="m-0 list-none space-y-1 p-0">
            {x.ocorrencias.map((o, i) => (
              <li key={i}>
                {o.tipo === 'reclamacao' ? <Selo tom="vermelho">reclamação</Selo> : <Selo tom="amarelo">leve</Selo>} {o.descricao}
              </li>
            ))}
          </ul>
        ),
    },
  ];

  /** O link para a Tela 9 do município, no fim das abas Escutas e Momento reservado. */
  const linkDaTela9 = (para: string, registra: boolean, registrar: string, ver: string): JSX.Element => (
    <p className="m-0 mt-3">
      <Link to={para} state={estado}>
        {registra ? registrar : ver}
      </Link>
    </p>
  );

  const colunasDecisoes: ColunaResponsiva<DecisaoNaFicha>[] = [
    { title: 'Data', key: 'data', width: 64, className: 'tabular-nums', render: (_v, x) => <DiaDaTabela data={x.d.publicada_em} hoje={hoje} /> },
    { title: 'Ciclo', key: 'ciclo', width: 104, responsive: VISIVEL_A_PARTIR.sm, render: (_v, x) => cicloCurto(x.d.ciclo) },
    { title: 'Cor', key: 'cor', width: 128, render: (_v, x) => <PilulaCor cor={x.d.cor_publicada} /> },
    { title: 'Decisão', key: 'decisao', responsive: VISIVEL_A_PARTIR.md, render: (_v, x) => `${x.texto.charAt(0).toUpperCase()}${x.texto.slice(1)}` },
    { title: 'Justificativa', key: 'justificativa', responsive: VISIVEL_A_PARTIR.xl, render: (_v, x) => x.d.justificativa ?? '—' },
  ];

  const colunasTarefas: ColunaResponsiva<TarefaResposta>[] = [
    { title: 'Tarefa', key: 'tarefa', render: (_v, t) => t.titulo },
    { title: 'Da cor', key: 'cor', width: 128, responsive: VISIVEL_A_PARTIR.md, render: (_v, t) => <PilulaCor cor={t.cor} /> },
    // De 992 a 1199 px, o histórico divide a linha com a resposta à cor: a data de criação desce para o detalhe, e o nome
    // da tarefa fica com espaço para não quebrar no meio da palavra.
    { title: 'Criada em', key: 'criada', width: 104, className: 'tabular-nums', responsive: VISIVEL_A_PARTIR.xl, render: (_v, t) => formatarDia(t.criada_em) },
    { title: 'Prazo', key: 'prazo', width: 104, className: 'tabular-nums', responsive: VISIVEL_A_PARTIR.sm, render: (_v, t) => formatarDia(t.prazo_em) },
    // 128 px: "concluída" e "em 01/12/2026" cabem numa linha cada, e a 320 px sobra para "Observação" inteira na Tarefa.
    { title: 'Situação', key: 'situacao', width: 128, render: (_v, t) => <SituacaoDaTarefa tarefa={t} hoje={hoje} /> },
  ];

  const reservadas = ocorrencias.filter((o) => o.origem === 'momento_reservado');
  const CONTEUDO_DA_ABA: Record<ChaveAba, () => JSX.Element> = {
    ocorrencias: () => (
      <>
        {ocorrencias.length === 0 ? (
          <Vazio />
        ) : (
          <ResponsiveTable<Ocorrencia>
            caption={legenda('Ocorrências')}
            rowKey="id"
            columns={colunasOcorrencias}
            // Com a Descrição cortada na linha, o "+" vai para a célula dela: a coluna própria (40 px) não existe no
            // desenho e tirava largura justamente da Descrição (i4 p03).
            {...(cortarDescricao && { expandirNaColuna: 'descricao' })}
            dataSource={ocorrencias}
            pagination={false}
            nomeDaLinha={nomeDaOcorrencia}
          />
        )}
        {/* Sempre montadas: a mudança de status e a revisão do tipo são anunciadas (WCAG 4.1.3). */}
        <div role="status" aria-label="Status da ocorrência">
          {avisoDoStatus && <p className="m-0 mt-3">{avisoDoStatus}</p>}
        </div>
        <AvisoDaRevisao revisao={revisao} />
      </>
    ),
    escutas: () => (
      <>
        {reunioes.length === 0 ? (
          <Vazio />
        ) : (
          <ResponsiveTable<ReuniaoEscuta>
            caption={legenda('Reuniões de escuta')}
            rowKey="id"
            columns={colunasEscutas}
            dataSource={reunioes}
            pagination={false}
            rowClassName={(x) => (destacarAta && x.id === ultimaAta?.id ? 'linha-destaque' : '')}
            nomeDaLinha={(x) => `reunião de ${formatarDia(x.data)}`}
          />
        )}
        {/* WCAG 2.4.4: com uma reunião esperando a ata, a Tela 9 abre essa reunião, e não uma nova. */}
        {linkDaTela9(
          paraTela9,
          registraAta,
          esperandoAta ? `Registrar a ata da reunião de ${formatarDia(esperandoAta.data)}` : 'Registrar reunião de escuta',
          'Ver a reunião de escuta',
        )}
      </>
    ),
    reservado: () => (
      <>
        <p className="m-0 mb-2 text-sm">
          <AbaConfidencial>Confidencial:</AbaConfidencial> visível só para {QUEM_LE_O_RESERVADO}. Nunca aparece para o coordenador.
        </p>
        {momentos.length === 0 && reservadas.length === 0 && <Vazio />}
        {momentos.length > 0 && (
          <ResponsiveTable<MomentoReservadoDaReuniao>
            caption={legenda('Momentos reservados, o mais recente primeiro')}
            rowKey="reuniao"
            columns={colunasMomentos}
            dataSource={momentos}
            pagination={false}
            nomeDaLinha={(x) => `momento reservado de ${formatarDia(x.data)}`}
          />
        )}
        {/* As ocorrências do momento reservado no fluxo único, com o status (o texto fica nos momentos acima). */}
        {reservadas.length > 0 && (
          <>
            {momentos.length > 0 && <h3 className="m-0 mb-2 mt-4 text-base font-bold">Ocorrências no fluxo único</h3>}
            <ResponsiveTable<Ocorrencia>
              caption={legenda('Ocorrências do momento reservado')}
              rowKey="id"
              columns={colunasOcorrencias.filter((c) => c.key !== 'origem' && c.key !== 'descricao' && c.key !== 'descricao_inteira' && c.key !== 'acoes')}
              dataSource={reservadas}
              pagination={false}
              nomeDaLinha={nomeDaOcorrencia}
            />
          </>
        )}
        {/* A Tela 9 abre já na aba do momento reservado. */}
        {linkDaTela9(`${paraTela9}&aba=reservado`, registraReservado, 'Registrar momento reservado', 'Ver o momento reservado')}
      </>
    ),
    observacoes: () =>
      observacoes.length === 0 ? (
        <Vazio />
      ) : (
        <ResponsiveTable<ObservacaoDoMunicipio>
          caption={legenda('Observações de formação')}
          rowKey="chave"
          columns={colunasObservacoes}
          dataSource={observacoes}
          pagination={false}
          nomeDaLinha={(o) => `observação de ${formatarDia(o.data)}`}
        />
      ),
    pesquisas: () =>
      respostas.length === 0 ? (
        <Vazio />
      ) : (
        <ResponsiveTable<RespostaPesquisa>
          caption={legenda('Respostas à pesquisa')}
          rowKey="id"
          columns={colunasPesquisas}
          dataSource={respostas}
          pagination={false}
          nomeDaLinha={(r) => `resposta de ${formatarDia(r.respondida_em)}, ${cicloCurto(r.ciclo)}`}
        />
      ),
    historico: () =>
      decisoes.length === 0 && todasAsTarefas.length === 0 ? (
        <Vazio />
      ) : (
        // Sem `section` nem `id`: na impressão, o conteúdo da aba existe duas vezes (o painel escondido e a cópia impressa),
        // e os ids repetiriam. Os h3 dão a estrutura.
        <div className="flex flex-col gap-4">
          <div>
            <h3 className="m-0 mb-2 text-base font-bold">Cores publicadas</h3>
            {decisoes.length === 0 ? (
              <Vazio />
            ) : (
              <ResponsiveTable<DecisaoNaFicha>
                caption={legenda('Cores publicadas, a mais recente primeiro')}
                rowKey="i"
                columns={colunasDecisoes}
                dataSource={[...decisoes].reverse()}
                pagination={false}
                nomeDaLinha={(x) => `decisão de ${formatarDia(x.d.publicada_em)}`}
              />
            )}
          </div>
          <div>
            <h3 className="m-0 mb-2 text-base font-bold">Tarefas</h3>
            {/* Decisão 57: nada some; as concluídas, canceladas e substituídas ficam aqui, com a data. */}
            {todasAsTarefas.length === 0 ? (
              <Vazio />
            ) : (
              <ResponsiveTable<TarefaResposta>
                caption={legenda('Tarefas, as mais recentes primeiro')}
                rowKey="id"
                columns={colunasTarefas}
                dataSource={todasAsTarefas}
                pagination={false}
                nomeDaLinha={(t) => `${t.titulo}, prazo ${formatarDia(t.prazo_em)}`}
              />
            )}
          </div>
        </div>
      ),
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Z1: quem é o município. */}
      {/* O botão fica à direita do nome (p3 Z1); abaixo de 576 px, desce. */}
      <div className="flex flex-wrap items-start justify-between gap-3 sm:flex-nowrap">
        <div className="min-w-0 sm:flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h2 className="m-0 flex items-baseline gap-2 text-[28px] font-bold leading-tight">
              <span className="self-center">
                <Bolinha numero={1} />
              </span>
              {m.nome}{' '}
              <span className="text-base font-normal" style={APOIO}>
                {m.uf}
              </span>
              <MarcaMunicipioInativo nome={m.nome} uf={m.uf} />
            </h2>
            <PilulaCor cor={s.cor_vigente} />
            <SeloNeutro>{selo}</SeloNeutro>
            {s.ciclos.at(-1)?.resultado.em_recuperacao && s.cor_vigente === 'amarelo' && <Tendencia tipo="recuperacao" />}
          </div>
          {/* Começa embaixo do nome, como no desenho: a bolinha (24 px) e o vão (8 px) ficam pendurados à esquerda. */}
          <p className="m-0 mt-2 sm:pl-8" style={APOIO}>
            Gestora de referência: <strong className="text-[#1f1f1f]">{gestora?.nome ?? 'não definida'}</strong> ·{' '}
            {coordenadores.length === 1 ? 'Coordenador' : 'Coordenadores'}:{' '}
            <strong className="text-[#1f1f1f]">{coordenadores.length > 0 ? coordenadores.join(', ') : 'nenhum'}</strong> · Coleções e
            projetos: <strong className="text-[#1f1f1f]">{colecoes.join(', ')}</strong>
          </p>
          {!daRef && (
            <p role="note" className="m-0 mt-2 sm:pl-8">
              Gestora de referência: <strong>{gestora?.nome ?? 'não definida'}</strong>. Você acompanha este município: o momento
              reservado, a reunião de escuta, as tarefas, os alertas, o envio da pesquisa e o tratamento das ocorrências ficam
              com ela.
            </p>
          )}
        </div>
        {/* N11: a impressão do navegador, de onde se salva o PDF. */}
        <BotaoSecundario className="shrink-0 print:hidden" onClick={imprimirPagina}>
          Exportar ficha (PDF)
        </BotaoSecundario>
      </div>

      {/* Z2 */}
      <CartaoZona
        numero={2}
        titulo={
          // A ajuda quebra linha embaixo do título no celular, em vez de espremer o título.
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span>Linha do tempo das cores</span>
            <span aria-hidden="true" className="text-sm font-normal" style={APOIO}>
              toque ou passe o mouse em um ponto para ver a decisão do Comitê
            </span>
          </span>
        }
      >
        {pontos.length === 0 ? (
          <p className="m-0" style={APOIO}>
            Nenhum ciclo publicado ainda.
          </p>
        ) : (
          // A chave remonta a linha ao trocar de Ficha sem recarregar (o sino, o Voltar do navegador): a parada do Tab
          // volta ao ponto atual do município novo.
          <LinhaDoTempoDasCores key={m.id} pontos={pontos} />
        )}
      </CartaoZona>

      {/* Z3 */}
      <section aria-labelledby="ficha-indicadores">
        <TituloDeZona
          id="ficha-indicadores"
          numero={3}
          ajuda={`${cicloCurto(doCiclo.ciclo)}${emAndamento ? `, dados até ${diaMes(hoje)}` : ''}`}
        >
          Os 5 indicadores do ciclo
        </TituloDeZona>
        {/* 4.2: em linha a 1024 e 1280 px, 3 por linha a 768 e 2 a 360 (1 a 320, onde 2 não cabem). Cada cartão ocupa 3
            linhas da grade (subgrade): com o rótulo em 2 linhas num deles, o valor e as pílulas dos outros da fileira descem
            junto. A fonte vem logo abaixo das pílulas e só desce no cartão em que elas quebram linha, como o NPS do
            desenho (p3 Z3). O `role="list"` devolve a lista ao VoiceOver do Safari. */}
        <ul role="list" className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-3 p-0 md:grid-cols-3 lg:grid-cols-5">
          {doCiclo.resultado.avaliacoes.map((a) => {
            // d3 p16 e i4 p03: o I3 pendente mostra a prévia como número (sem ela, nada previsto, fica o "—").
            const valor =
              a.indicador === 'cronograma' && valores.cronograma_pendente && contexto.previa !== null
                ? `${Math.round(contexto.previa)}%`
                : valorDoCartao(a.indicador, valores);
            const antes = anterior && valoresAntes ? { cor: anterior.resultado.avaliacoes.find((x) => x.indicador === a.indicador)!.cor, v: valoresAntes } : null;
            return (
              <li
                key={a.indicador}
                className="row-span-3 grid grid-rows-subgrid content-start gap-y-0 rounded-[10px] border border-solid bg-white p-3"
                style={{ borderColor: VISUAL_SEMAFORO.borda }}
              >
                <p className="m-0 text-sm" style={APOIO}>
                  {ROTULO_DO_CARTAO[a.indicador]}
                </p>
                <p className="m-0 mt-1 text-[28px] font-bold leading-tight tabular-nums">
                  {valor ?? (
                    <>
                      <span aria-hidden="true">—</span>
                      <span className="sr-only">sem valor</span>
                    </>
                  )}
                </p>
                <div>
                  <p className="m-0 mt-2 flex flex-wrap gap-1.5">
                    <PilulaCor cor={a.cor} pendente={a.pendente === true} />
                    <Comparacao indicador={a.indicador} antes={antes} agora={a.cor} valor={valor} />
                  </p>
                  <p className="m-0 mt-2 text-sm" style={APOIO}>
                    {fonteDoCartao(a.indicador, valores, contexto)}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Z4 à esquerda e Z5 à direita, como no desenho, a 1024 e a 1280 px (regra de ouro 3 e 4.2); sem espaço para os
          dois (abaixo de 776 px de painel), a Z5 desce. O que sobra das bases vai 3 para 1: a 1280 px a Z4 fica com cerca
          de 630 px, e as 6 abas (591 px) cabem numa linha, também a 1700, com o "Como ler" ao lado (666 px de Z4, medido em 04/12). A 1024 px, com o menu lateral, a
          linha tem 854 px: a Z4 fica com cerca de 540, as abas quebram em 2 linhas e a Descrição das ocorrências vai para o
          "+" (ela aparece pela largura da Z4, `Z4_COM_DESCRICAO`). */}
      <div className="flex flex-wrap items-start gap-4">
        <section ref={setZ4} aria-labelledby="ficha-historico" className="min-w-0 flex-[3_1_30rem]">
          <TituloDeZona id="ficha-historico" numero={4}>
            Histórico do município
          </TituloDeZona>
          {/* N3: quem chega por um link para a aba ("ata da escuta" do Comitê) cai no painel dela. Na impressão, as abas
              ficam montadas e só escondidas: ao voltar, o foco fica onde estava (WCAG 2.4.3), sem pular para o painel. */}
          <div hidden={imprimindo}>
            <Abas rotulo="Histórico do município" abas={abas} ativa={ativa} aoTrocar={trocarDeAba} focarPainel={busca.has('aba')} espalhar>
              {CONTEUDO_DA_ABA[ativa]()}
            </Abas>
          </div>
          {imprimindo &&
            abas.map((a) => (
              <section key={a.chave} className="mt-4">
                <h3 className="m-0 mb-2 text-base font-bold">{a.rotulo}</h3>
                {CONTEUDO_DA_ABA[a.chave]()}
              </section>
            ))}
        </section>

        {/* Cerca de 1/3 do painel, como no desenho (31% a 1280 px e 30% a 1920); empilhada, a largura toda. Os 17,5rem
            de base guardam "Acompanhamento" inteiro ao lado do selo "a cada 15 dias" a 1024 px (com 15rem, a Z5 ficava
            com 270 px, e o selo descia). De 1200 px em diante a base é 15rem: a Z4 ganha cerca de 30 px, o que leva a
            Descrição a 1280 e as 6 abas numa linha a 1700, e a Z5 fica com 277 px ou mais, com o selo ao lado. */}
        <div className="min-w-0 flex-[1_1_17.5rem] xl:flex-[1_1_15rem]">
          <CartaoZona numero={5} destaque={RESPOSTA_DA_COR[cor]} titulo={`Resposta ao ${corEscrita(cor)}`}>
            <ul role="list" className="m-0 list-none space-y-2.5 p-0">
              {linhasDaResposta.map((item) => {
                if (!('id' in item)) {
                  return (
                    // O selo fica ao lado do nome, como no desenho; só desce para a linha de baixo quando nem a palavra mais
                    // longa do nome cabe ao lado dele (a 320 px com o espaçamento da WCAG 1.4.12, em que ele passava da
                    // janela).
                    <li key={item.nome} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                      <span className="grow basis-[min-content]">
                        {item.nome}
                        {/* Lida entre o nome e o selo; na tela, o vão já separa. */}
                        {item.cada && <span className="sr-only">,</span>}
                      </span>
                      {item.cada && (
                        <span className="shrink-0">
                          <SeloNeutro>{item.cada}</SeloNeutro>
                        </span>
                      )}
                    </li>
                  );
                }
                const situacao = estadoDaTarefa(item, hoje);
                return (
                  <li key={item.id} className="flex items-start justify-between gap-3">
                    <span>
                      {/* T2-10 e i4 p03: na Ficha, "Plano de ação · 15 dias"; a tabela do motor e a tela Tarefas ficam com o nome do d3 p14. */}
                      {item.chave === 'plano_acao' ? 'Plano de ação' : item.titulo} · {prazoDaRegra(item, parametrosDaData(item.criada_em))}
                      <span className="sr-only">,</span>
                    </span>
                    {/* As da última leva não foram canceladas nem substituídas (filtro acima). */}
                    {situacao !== 'cancelada_comite' && situacao !== 'substituida' && situacao !== 'cancelada_spe' && situacao !== 'serie_encerrada' && (
                      <span className="shrink-0">
                        <SeloPrazo situacao={situacao} />
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
            {temPlano && (
              <p className="m-0 mt-3">
                {/* Em negrito, como no desenho; com classe, o verde e o sublinhado vêm de `sem-link` e `underline`. */}
                <Link to={`${RAIZ}/municipio/${m.id}/plano-acao`} state={estado} className="sem-link font-semibold underline">
                  Abrir plano de ação
                </Link>
              </p>
            )}
          </CartaoZona>
        </div>
      </div>
    </div>
  );
}
