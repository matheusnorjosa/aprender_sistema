/**
 * As contas da Tela 5, Semáforo · visão geral da rede (v3_p06; especificação de fidelidade de 02/12/2026, T5-01 a
 * T5-10, X-02 e D14), também usadas pela tela Municípios, que é o modo Lista dela.
 *
 * O Semáforo só mostra o que já foi publicado (T5-09). No último ciclo publicado pelo Comitê ordinário vale a cor em
 * vigor agora: o que o Comitê extraordinário publicou depois entra, e o vermelho na hora que ainda aguarda o Comitê
 * entra marcado como provisório. A cor que o Comitê ordinário confirma no ciclo em andamento só entra quando o ciclo é
 * publicado. Num ciclo antigo, vale a cor que estava em vigor no fim dele.
 */
import { criarPrng } from '../dados/gerador';
import type { Pessoa } from '../dados/tipos';
import type { ChavePerfil } from './navegacao';
import { SEMENTE_SEMAFORO, type CicloAvaliado, type DadosSemaforo, type MunicipioSemaforo, type SituacaoMunicipio } from './dados';
import { emDiaUtil, estadoDaTarefa, mudancaEntreCiclos, somarDiasUteis } from './regras';
import type { Ciclo, Cor, CorIndicador, DecisaoComite, Indicador, Mudanca, ResultadoCor } from './tipos';

export interface CicloNaRede {
  ciclo: Ciclo;
  /** Dia (AAAA-MM-DD) em que o Comitê ordinário publicou o ciclo. */
  publicado_em: string;
}

/**
 * A decisão já está publicada: o vermelho na hora e o Comitê extraordinário valem no dia; o Comitê ordinário, só
 * quando o ciclo dele é publicado. ponytail: até o PR D ("Publicar Semáforo", N9), o ciclo em andamento nunca está
 * publicado; quando o D/E entrarem, `d.ciclo < ciclo_atual` dá lugar à marca de ciclo publicado que eles criarem.
 * Na junção com o E: o `publicarSemaforo` dele grava `comite_ordinario` no ciclo em andamento e marca `publicado` no
 * estado da demonstração; sem trocar esta regra por essa marca, o Comitê publica e a Tela 5 fica no ciclo antigo. O
 * teste T5-09 de `VisaoDaRede.test.tsx` ("não publica o ciclo em andamento") usa o fluxo antigo do Comitê e muda junto.
 */
function publicada(d: DecisaoComite, cicloAtual: Ciclo): boolean {
  return d.origem !== 'comite_ordinario' || d.ciclo < cicloAtual;
}

/** Os ciclos publicados pelo Comitê ordinário, do mais novo ao mais antigo (o filtro Ciclo, T5-02). */
export function ciclosPublicados(dados: Pick<DadosSemaforo, 'decisoes' | 'ciclo_atual'>): CicloNaRede[] {
  const datas = new Map<Ciclo, string>();
  for (const d of dados.decisoes) {
    if (d.origem === 'comite_ordinario' && publicada(d, dados.ciclo_atual) && d.publicada_em > (datas.get(d.ciclo) ?? '')) {
      datas.set(d.ciclo, d.publicada_em);
    }
  }
  return [...datas].map(([ciclo, publicado_em]) => ({ ciclo, publicado_em })).sort((a, b) => b.ciclo.localeCompare(a.ciclo));
}

/**
 * A gestora de referência que a demonstração mostra (na versão real, quem entrou), entre as que têm carteira: a do
 * `?gestora=`; sem ela, a primeira com tarefa que vence hoje ou já venceu; sem nenhuma assim, a primeira. A mesma no
 * painel dela (Tela 3) e no recorte da carteira (Tela 5 e Municípios), que pela V2 p4 é o escopo dela.
 */
export function gestoraDaDemonstracao(
  dados: Pick<DadosSemaforo, 'pessoas' | 'municipios' | 'tarefas' | 'data_referencia'>,
  pedida: string | null,
): Pessoa | undefined {
  const gestoras = dados.pessoas.filter((p) => dados.municipios.some((m) => m.gestora_referencia === p.id));
  const urgente = (p: Pessoa): boolean =>
    dados.tarefas.some(
      (t) =>
        ['vence_hoje', 'vencida'].includes(estadoDaTarefa(t, dados.data_referencia)) &&
        dados.municipios.some((m) => m.id === t.municipio && m.gestora_referencia === p.id),
    );
  return gestoras.find((p) => String(p.id) === pedida) ?? gestoras.find(urgente) ?? gestoras[0];
}

/**
 * Decisão de 04/12: cada município tem 1 gestora de referência, a que faz o contato; as outras gestoras veem todos os
 * municípios e acompanham. O que é só dela (momento reservado, tarefas, alertas, escuta, envio da pesquisa e tratar
 * ocorrência) vale quando a gestora da sessão (`gestoraDaSessao`, a do "Ver como") é a do município. Nos outros perfis,
 * `true`: eles seguem a matriz do d3 p5. Na versão real, quem entrou decide, e o filtro é do servidor.
 */
export function daReferencia(
  dados: Parameters<typeof gestoraDaDemonstracao>[0],
  perfil: ChavePerfil,
  gestoraDaSessao: string | null,
  m: Pick<MunicipioSemaforo, 'gestora_referencia'>,
): boolean {
  return perfil !== 'gestora_referencia' || gestoraDaDemonstracao(dados, gestoraDaSessao)?.id === m.gestora_referencia;
}

/** '2026.4' → 'Ciclo 4 · 2026', como no desenho: o mesmo `nomeDoCiclo` do calendário. */
export { nomeDoCiclo as rotuloDoCiclo } from './calendario';

/** Um quadro do mosaico, ou uma linha da lista. */
export interface QuadroDaRede {
  municipio: MunicipioSemaforo;
  cor: Cor;
  /** O motivo da cor em poucas palavras ("NPS 5,80", "3 amarelos"); `null` no verde (T5-04). */
  motivo: string | null;
  /** A cor em vigor no ciclo publicado anterior; `null` no primeiro. */
  anterior: Cor | null;
  mudanca: Mudanca;
  em_recuperacao: boolean;
  /** O vermelho na hora que aguarda o Comitê: o dia (AAAA-MM-DD) em que a cor mudou (T5-09). */
  provisorio_desde: string | null;
}

const CURTO: Record<Indicador, (texto: string, cor: CorIndicador) => string> = {
  media_pesquisa: (t) => `média ${t}`,
  nps: (t) => `NPS ${t}`,
  cronograma: (t) => `cronograma ${t}`,
  // Como no desenho: "1 leve" → "1 ocorrência leve" e "1 reclamação" → "reclamação" (a reclamação se diz sozinha);
  // de 2 para cima, o número fica ("2 reclamações").
  ocorrencias: (t) =>
    t.replace(/^1 reclamação/, 'reclamação').replace(/\bleves?\b/, (l) => (l === 'leve' ? 'ocorrência leve' : 'ocorrências leves')),
  // `corRespostaPesquisa`: o vermelho é o 2º ciclo seguido.
  resposta_pesquisa: (_t, cor) => (cor === 'vermelho' ? '2 ciclos sem resposta' : '1 ciclo sem resposta'),
};

/** O motivo do quadro (T5-04): o indicador que decidiu, a contagem quando foram vários, ou a decisão do Comitê. */
export function motivoCurto(cor: Cor, r: ResultadoCor): string | null {
  if (cor === 'verde') return null;
  if (r.cor !== cor) return 'decisão do Comitê';
  if (r.em_recuperacao) return 'em recuperação';
  if (r.decisivos.length > 1) return `${r.decisivos.length} ${r.motivo === 'indicador_vermelho' ? 'vermelhos' : 'amarelos'}`;
  const decisivo = r.avaliacoes.find((a) => a.indicador === r.decisivos[0]);
  return decisivo ? CURTO[decisivo.indicador](decisivo.texto, decisivo.cor) : null;
}

const GRAVIDADE: Record<Cor, number> = { vermelho: 0, amarelo: 1, verde: 2 };

/** O ciclo com a última decisão até `ate` (inclusive): a cor em vigor no fim dele. */
function emVigor(s: SituacaoMunicipio, ate: Ciclo): (CicloAvaliado & { decisao: NonNullable<CicloAvaliado['decisao']> }) | null {
  const c = s.ciclos.filter((x) => x.ciclo <= ate && x.decisao !== null).at(-1);
  return c?.decisao ? { ...c, decisao: c.decisao } : null;
}

/**
 * A cor em vigor agora, só com o que já foi publicado: a última decisão publicada do município, com o resultado do ciclo
 * dela. Pela decisão, e não pelo ciclo: o vermelho na hora confirmado no Comitê ordinário continua a cor em vigor até o
 * ciclo ser publicado.
 */
function publicadaAgora(dados: DadosSemaforo, s: SituacaoMunicipio): ReturnType<typeof emVigor> {
  const decisao = dados.decisoes.filter((d) => d.municipio === s.municipio && publicada(d, dados.ciclo_atual)).at(-1);
  const c = decisao && s.ciclos.find((x) => x.ciclo === decisao.ciclo);
  return decisao && c ? { ...c, decisao } : null;
}

/**
 * A rede no ciclo publicado `ciclo`, em quadros na ordem da D14: vermelho, amarelo e verde, e pelo nome dentro de cada
 * cor. Fica de fora o município que ainda não tinha cor publicada naquele ciclo.
 */
export function retratoDaRede(dados: DadosSemaforo, situacoes: readonly SituacaoMunicipio[], ciclo: Ciclo): QuadroDaRede[] {
  const publicados = ciclosPublicados(dados).map((p) => p.ciclo);
  const i = publicados.indexOf(ciclo);
  const agora = i === 0;
  const anterior = publicados[i + 1];
  const quadros = dados.municipios.flatMap((municipio): QuadroDaRede[] => {
    const s = situacoes.find((x) => x.municipio === municipio.id);
    const vigente = s && (agora ? publicadaAgora(dados, s) : emVigor(s, ciclo));
    if (!s || !vigente) return [];
    const cor = vigente.decisao.cor_publicada;
    // A cor que mudou depois da publicação mostrada (extraordinário, vermelho na hora) compara com a publicada nela,
    // como a Ficha ("Piorou: era amarelo"); as outras, com o ciclo publicado anterior.
    const base = vigente.ciclo > ciclo ? ciclo : anterior;
    const corAnterior = base === undefined ? null : (emVigor(s, base)?.decisao.cor_publicada ?? null);
    return [
      {
        municipio,
        cor,
        motivo: motivoCurto(cor, vigente.resultado),
        anterior: corAnterior,
        mudanca: mudancaEntreCiclos(corAnterior, cor).mudanca,
        em_recuperacao: cor === 'amarelo' && vigente.resultado.em_recuperacao,
        // A marca sai quando o Comitê decide, como na Ficha e no sino; a cor continua a publicada até o ciclo sair.
        provisorio_desde: agora && vigente.decisao.origem === 'vermelho_automatico' && s.aguardando_comite ? vigente.decisao.publicada_em : null,
      },
    ];
  });
  return quadros.sort((a, b) => GRAVIDADE[a.cor] - GRAVIDADE[b.cor] || a.municipio.nome.localeCompare(b.municipio.nome, 'pt-BR'));
}

/** O encontro de balanço anual com o(a) secretário(a) (T5-06): o dia, ou `null` quando ainda falta agendar. */
export interface EncontroBalanco {
  municipio: number;
  /** AAAA-MM-DD: até hoje, realizado; depois de hoje, agendado. */
  data: string | null;
}

/**
 * Os encontros de balanço do ano de `data_referencia` (DADOS SIMULADOS). Ainda não estão no gerador
 * (`gerarDadosSemaforo`): uma sequência própria do PRNG, para não mudar o resto dos dados da semente. Na versão real,
 * vêm do registro que a gestora de referência e a Líder do NFP fazem do encontro.
 */
export function encontrosDeBalanco(dados: Pick<DadosSemaforo, 'municipios' | 'data_referencia'>): EncontroBalanco[] {
  const rng = criarPrng(SEMENTE_SEMAFORO + 6);
  const hoje = dados.data_referencia;
  const ano = hoje.slice(0, 4);
  return dados.municipios.map((m) => {
    const sorteio = rng();
    const realizado = emDiaUtil(`${ano}-${String(3 + Math.floor(rng() * 9)).padStart(2, '0')}-${String(1 + Math.floor(rng() * 27)).padStart(2, '0')}`);
    const agendado = somarDiasUteis(hoje, 1 + Math.floor(rng() * 12));
    return { municipio: m.id, data: sorteio < 0.72 ? realizado : sorteio < 0.86 ? agendado : null };
  });
}
