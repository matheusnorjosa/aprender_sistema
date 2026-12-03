/**
 * Navegação do Semáforo no desenho V3 (especificação de fidelidade de 02/12/2026, tabela 1.2 e seções 2.1 e 2.2): os 7
 * perfis, o menu de cada um na ordem do desenho, a porta de entrada, o item ativo de cada rota e as telas que ainda não
 * chegaram, com o marco do plano em que entram (D16).
 *
 * O perfil é o do "Ver como" da demonstração (G9). Na versão real, ele sai do papel de quem entrou.
 */
import { createContext, useContext } from 'react';

export const RAIZ = '/integra/semaforo';

export type ChaveItem =
  | 'comite'
  | 'rede'
  | 'indicadores'
  | 'tarefas'
  | 'administracao'
  | 'gestora'
  | 'municipios'
  | 'registrar'
  | 'pedagogica'
  | 'relatorios'
  | 'coordenador'
  | 'resultados'
  | 'ocorrencia'
  | 'ocorrencias';

/** Os itens de menu (2.2): o texto do desenho e a rota, relativa a `RAIZ`. */
export const ITENS: Record<ChaveItem, { rotulo: string; rota: string }> = {
  comite: { rotulo: 'Comitê', rota: 'comite' },
  rede: { rotulo: 'Semáforo', rota: 'rede' },
  indicadores: { rotulo: 'Indicadores para a SPE', rota: 'indicadores' },
  tarefas: { rotulo: 'Tarefas', rota: 'tarefas' },
  administracao: { rotulo: 'Administração', rota: 'administracao/parametros' },
  gestora: { rotulo: 'Meu painel', rota: 'gestora' },
  municipios: { rotulo: 'Municípios', rota: 'municipios' },
  // A p10 mostra "Registrar" ativo na Tela 9.
  registrar: { rotulo: 'Registrar', rota: 'escuta/nova' },
  pedagogica: { rotulo: 'Observações', rota: 'pedagogica' },
  relatorios: { rotulo: 'Relatórios mensais', rota: 'pedagogica/relatorios' },
  coordenador: { rotulo: 'Meus relatórios', rota: 'coordenador' },
  resultados: { rotulo: 'Resultados dos meus municípios', rota: 'coordenador/resultados' },
  ocorrencia: { rotulo: 'Nova ocorrência', rota: 'ocorrencia/nova' },
  ocorrencias: { rotulo: 'Minhas ocorrências', rota: 'ocorrencias' },
};

export type ChavePerfil = 'spe' | 'gestora_referencia' | 'pedagogica' | 'coordenador' | 'relacionamento' | 'lider' | 'articulador';

export interface Perfil {
  chave: ChavePerfil;
  /** O nome no "Ver como" e no Mapa da plataforma. */
  nome: string;
  /** O selo à direita da barra (G3); o articulador não tem barra (G4). */
  selo: string | null;
  /** A tela inicial, relativa a `RAIZ`. */
  porta: string;
  menu: readonly ChaveItem[];
  /** Pode abrir a Ficha do município (L5): o coordenador e o Relacionamento não (D5). */
  abreFicha: boolean;
}

/** Tabela 1.2, na ordem dela. */
export const PERFIS: readonly Perfil[] = [
  {
    chave: 'spe',
    nome: 'SPE e gestora operacional',
    selo: 'SPE',
    porta: 'comite',
    menu: ['comite', 'rede', 'indicadores', 'tarefas', 'administracao'],
    abreFicha: true,
  },
  {
    chave: 'gestora_referencia',
    nome: 'Gestora de referência',
    selo: 'Gestora de referência',
    porta: 'gestora',
    menu: ['gestora', 'municipios', 'registrar', 'tarefas', 'rede'],
    abreFicha: true,
  },
  {
    chave: 'pedagogica',
    nome: 'Gestora pedagógica',
    selo: 'Gestora pedagógica',
    porta: 'pedagogica',
    menu: ['pedagogica', 'relatorios', 'tarefas', 'comite', 'rede', 'municipios'],
    abreFicha: true,
  },
  {
    chave: 'coordenador',
    nome: 'Coordenador pedagógico',
    selo: 'Coordenador',
    porta: 'coordenador',
    menu: ['coordenador', 'resultados'],
    abreFicha: false,
  },
  {
    chave: 'relacionamento',
    nome: 'Relacionamento e distribuidores',
    selo: 'Relacionamento',
    porta: 'ocorrencia/nova',
    menu: ['ocorrencia', 'ocorrencias'],
    abreFicha: false,
  },
  { chave: 'lider', nome: 'Líder do NFP', selo: 'Líder do NFP', porta: 'rede', menu: ['rede', 'comite', 'municipios'], abreFicha: true },
  { chave: 'articulador', nome: 'Articuladores municipais', selo: null, porta: 'pesquisa', menu: [], abreFicha: false },
];

export function perfilPorChave(chave: ChavePerfil): Perfil {
  return PERFIS.find((p) => p.chave === chave) ?? PERFIS[0]!;
}

/**
 * Que item do menu cada rota acende, na ordem de preferência. A Ficha e o plano de ação acendem "Municípios" (1.2); a
 * "Nova ocorrência" aberta pela gestora acende "Registrar" (N21); a devolutiva é lida a partir de "Meus relatórios".
 */
const ACENDE: readonly (readonly [RegExp, readonly ChaveItem[]])[] = [
  [/^comite$/, ['comite']],
  [/^rede$/, ['rede']],
  [/^indicadores$/, ['indicadores']],
  [/^tarefas$/, ['tarefas']],
  [/^administracao(\/|$)/, ['administracao']],
  [/^gestora$/, ['gestora']],
  [/^municipios?(\/|$)/, ['municipios']],
  [/^escuta\/nova$/, ['registrar']],
  [/^ocorrencia\/nova$/, ['ocorrencia', 'registrar']],
  [/^ocorrencias$/, ['ocorrencias']],
  [/^pedagogica\/relatorios$/, ['relatorios']],
  [/^pedagogica$/, ['pedagogica']],
  [/^coordenador\/resultados$/, ['resultados']],
  [/^coordenador(\/|$)/, ['coordenador']],
];

/** O item ativo do menu na rota (relativa a `RAIZ`, sem barra nas pontas); `null` quando o menu não tem o item. */
export function itemAtivo(menu: readonly ChaveItem[], caminho: string): ChaveItem | null {
  const candidatos = ACENDE.find(([padrao]) => padrao.test(caminho))?.[1] ?? [];
  return candidatos.find((c) => menu.includes(c)) ?? null;
}

/** O perfil de quem abre o endereço direto: o dono da porta; senão, o primeiro que tem o item da rota; senão, a SPE. */
export function perfilDaRota(caminho: string): ChavePerfil {
  const perfil = PERFIS.find((p) => p.porta === caminho) ?? PERFIS.find((p) => itemAtivo(p.menu, caminho) !== null);
  return perfil?.chave ?? 'spe';
}

/** "/integra/semaforo/municipio/5/" → "municipio/5". */
export function caminhoDe(pathname: string): string {
  return pathname.slice(RAIZ.length).replace(/^\/+|\/+$/g, '');
}

export interface TelaDoDesenho {
  titulo: string;
  /** A linha de cima do PDF ("Tela 5 · Líder do NFP e gestoras (consulta)"), em caixa alta na tela. */
  linhaDeCima?: string;
  /** "Pergunta que a tela responde". */
  pergunta?: string;
  /** Página do V3 com o desenho; sem ela, a tela não tem desenho no PDF e é montada só com as peças dele. */
  pagina?: number;
  /** Marco do plano em que a tela chega. */
  marco: 1 | 2 | 3 | 4;
}

/** As telas da seção 2.1 que ainda não existem no protótipo (o marco vem do plano aprovado, seção 6 da especificação). */
export const TELAS_POR_VIR = {
  rede: {
    titulo: 'Semáforo · visão geral da rede',
    linhaDeCima: 'Tela 5 · Líder do NFP e gestoras (consulta)',
    pergunta: 'como está cada município da rede agora, e o que mudou?',
    pagina: 6,
    marco: 2,
  },
  municipios: { titulo: 'Municípios', marco: 2 },
  tarefas: { titulo: 'Tarefas', marco: 2 },
  planoAcao: { titulo: 'Plano de ação', marco: 2 },
  pedagogica: {
    titulo: 'Painel da gestora pedagógica',
    linhaDeCima: 'Tela 6 · Gestora pedagógica',
    pergunta: 'quais formações preciso observar e onde minha presença é necessária?',
    pagina: 7,
    marco: 4,
  },
  relatorios: { titulo: 'Relatórios mensais', marco: 4 },
  resultados: { titulo: 'Resultados dos meus municípios', marco: 3 },
  devolutiva: { titulo: 'Ler devolutiva', marco: 3 },
  ocorrencias: { titulo: 'Minhas ocorrências', marco: 3 },
  administracao: {
    titulo: 'Administração · parâmetros do Semáforo',
    linhaDeCima: 'Tela 11 · SPE e gestora operacional',
    pergunta: 'como ajustar limites e prazos sem reprogramar o sistema?',
    pagina: 12,
    marco: 4,
  },
} as const satisfies Record<string, TelaDoDesenho>;

/** As abas da Tela 11 (`administracao/:aba`); `parametros` é a padrão. */
export const ABAS_ADMINISTRACAO: readonly string[] = ['cadastro', 'parametros', 'mensagens', 'feriados', 'auditoria'];

/** O perfil do "Ver como", escolhido na faixa da demonstração e lido pela barra e pelo Mapa. */
export const PerfilContext = createContext<{ perfil: Perfil; escolher: (chave: ChavePerfil) => void }>({
  perfil: PERFIS[0]!,
  escolher: () => undefined,
});

export function usePerfil(): { perfil: Perfil; escolher: (chave: ChavePerfil) => void } {
  return useContext(PerfilContext);
}
