/**
 * Navegação do Semáforo no desenho V3 (especificação de fidelidade de 02/12/2026, tabela 1.2 e seções 2.1 e 2.2, com o
 * adendo de 03/12 do Interfaces v4): os 8 perfis (o Formador entrou pela D19), o menu de cada um na ordem do desenho, a
 * porta de entrada, o item ativo de cada rota e as telas que ainda não chegaram, com o marco do plano em que entram (D16).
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
  | 'registrarCiclo'
  | 'relatorioCiclo'
  | 'resultados'
  | 'ocorrencia'
  | 'ocorrencias';

/** Os itens de menu (2.2): o texto do desenho e a rota, relativa a `RAIZ`. */
export const ITENS: Record<ChaveItem, { rotulo: string; rota: string }> = {
  comite: { rotulo: 'Comitê', rota: 'comite' },
  rede: { rotulo: 'Semáforo', rota: 'rede' },
  indicadores: { rotulo: 'Indicadores para a SPE', rota: 'indicadores' },
  tarefas: { rotulo: 'Tarefas', rota: 'tarefas' },
  // A Tela 11 se chama Configurações desde a decisão do dono de 03/12/2026 (o mesmo nome em cada ferramenta da Integra).
  administracao: { rotulo: 'Configurações', rota: 'configuracoes/parametros' },
  gestora: { rotulo: 'Meu painel', rota: 'gestora' },
  municipios: { rotulo: 'Municípios', rota: 'municipios' },
  // A p10 mostra "Registrar" ativo na Tela 9.
  registrar: { rotulo: 'Registrar', rota: 'escuta/nova' },
  pedagogica: { rotulo: 'Observações', rota: 'pedagogica' },
  relatorios: { rotulo: 'Relatórios do ciclo', rota: 'pedagogica/relatorios' },
  // O menu do coordenador no Interfaces v4 (i4 p08 a p11; d3 p17): "Meu ciclo · Registrar · Relatório do ciclo ·
  // Resultados dos meus municípios". O "Registrar" dele leva à Tela 7.2, e não à Tela 9 da gestora.
  coordenador: { rotulo: 'Meu ciclo', rota: 'coordenador' },
  registrarCiclo: { rotulo: 'Registrar', rota: 'coordenador/registrar' },
  relatorioCiclo: { rotulo: 'Relatório do ciclo', rota: 'coordenador/relatorio' },
  resultados: { rotulo: 'Resultados dos meus municípios', rota: 'coordenador/resultados' },
  ocorrencia: { rotulo: 'Nova ocorrência', rota: 'ocorrencia/nova' },
  ocorrencias: { rotulo: 'Minhas ocorrências', rota: 'ocorrencias' },
};

export type ChavePerfil =
  | 'spe'
  | 'gestora_referencia'
  | 'pedagogica'
  | 'coordenador'
  | 'formador'
  | 'relacionamento'
  | 'lider'
  | 'articulador';

export interface Perfil {
  chave: ChavePerfil;
  /** O nome no "Ver como" e no Mapa da plataforma. */
  nome: string;
  /** O selo à direita da barra (G3); o articulador não tem barra (G4). */
  selo: string | null;
  /** A tela inicial, relativa a `RAIZ`. */
  porta: string;
  menu: readonly ChaveItem[];
  /**
   * Pode abrir a Ficha do município (L5) e ver a cor dele: o coordenador, o formador, o Relacionamento e o articulador
   * não (D5, estendida ao formador pela D19; d3 p4 e p5, a matriz tem "—" nas linhas da Ficha e da cor sugerida e publicada).
   */
  abreFicha: boolean;
}

/** Tabela 1.2, na ordem dela; o Formador (D19) logo depois do coordenador, com quem divide o cartão do Mapa (i4 p01). */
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
    menu: ['coordenador', 'registrarCiclo', 'relatorioCiclo', 'resultados'],
    abreFicha: false,
  },
  // D19 (aprovada em 03/12): porta na Tela 7.2, menu "Meu ciclo · Registrar", selo "Formador", sem a Ficha. No "Meu
  // ciclo", só as ações que ele conduz (`FAMILIAS_DO_FORMADOR`). Sem "Relatório do ciclo" e sem "Resultados".
  {
    chave: 'formador',
    nome: 'Formador',
    selo: 'Formador',
    porta: 'coordenador/registrar',
    menu: ['coordenador', 'registrarCiclo'],
    abreFicha: false,
  },
  {
    chave: 'relacionamento',
    nome: 'Relacionamento e Comercial',
    selo: 'Relacionamento',
    porta: 'ocorrencia/nova',
    menu: ['ocorrencia', 'ocorrencias'],
    abreFicha: false,
  },
  // Decisão do dono de 04/12/2026: a Diretoria tem os mesmos acessos da Líder do NFP; o "Ver como" mostra as duas juntas.
  { chave: 'lider', nome: 'Líder do NFP e Diretoria', selo: 'Líder do NFP', porta: 'rede', menu: ['rede', 'comite', 'municipios'], abreFicha: true },
  { chave: 'articulador', nome: 'Articuladores municipais', selo: null, porta: 'pesquisa', menu: [], abreFicha: false },
];

/**
 * As famílias de registro que o formador conduz (F-1: a formação, A, e o acompanhamento de sala, C, são "formador /
 * coordenador"; o feedback, B, é só do coordenador). Na Tela 7.1, o formador vê só as ações e os cartões delas (D19).
 */
export const FAMILIAS_DO_FORMADOR: ReadonlySet<string> = new Set(['A', 'C']);

export function perfilPorChave(chave: ChavePerfil): Perfil {
  return PERFIS.find((p) => p.chave === chave) ?? PERFIS[0]!;
}

/**
 * Que item do menu cada rota acende, na ordem de preferência. A Ficha e o plano de ação acendem "Municípios" (1.2); a
 * "Nova ocorrência" aberta pela gestora acende "Registrar" (N21); os registros do ciclo (X-08), abertos dos números da
 * Tela 7.3, acendem "Relatório do ciclo"; o início no município (7.0) acende "Meu ciclo".
 */
const ACENDE: readonly (readonly [RegExp, readonly ChaveItem[]])[] = [
  [/^comite$/, ['comite']],
  [/^rede$/, ['rede']],
  [/^indicadores$/, ['indicadores']],
  [/^tarefas$/, ['tarefas']],
  [/^configuracoes(\/|$)/, ['administracao']],
  [/^gestora$/, ['gestora']],
  [/^municipios?(\/|$)/, ['municipios']],
  [/^escuta\/nova$/, ['registrar']],
  [/^ocorrencia\/nova$/, ['ocorrencia', 'registrar']],
  [/^ocorrencias$/, ['ocorrencias']],
  [/^pedagogica\/relatorios$/, ['relatorios']],
  [/^pedagogica$/, ['pedagogica']],
  [/^coordenador\/resultados$/, ['resultados']],
  [/^coordenador\/registrar$/, ['registrarCiclo']],
  [/^coordenador\/(relatorio|registros)$/, ['relatorioCiclo']],
  // Tela 7.0: do coordenador; a gestora de referência a abre pela lista Tarefas (D27).
  [/^coordenador\/inicio\//, ['coordenador', 'tarefas']],
  [/^coordenador(\/|$)/, ['coordenador']],
];

/** O item ativo do menu na rota (relativa a `RAIZ`, sem barra nas pontas); `null` quando o menu não tem o item. */
export function itemAtivo(menu: readonly ChaveItem[], caminho: string): ChaveItem | null {
  const candidatos = ACENDE.find(([padrao]) => padrao.test(caminho))?.[1] ?? [];
  return candidatos.find((c) => menu.includes(c)) ?? null;
}

/**
 * A rota é a própria tela do item (`aria-current="page"`) ou uma subtela dele (`"true"`): a Ficha e o plano de ação em
 * "Municípios", os registros do ciclo em "Relatório do ciclo", a ocorrência da gestora em "Registrar". "Configurações" é a seção
 * em todas as abas, também nas Parâmetros, para onde ele leva: fica com o `"true"`, e o `"page"` é só da aba ativa da Z1
 * (sem ele, o leitor de tela dizia "página atual" duas vezes).
 */
export function ehPropriaTela(chave: ChaveItem, caminho: string): boolean {
  return chave !== 'administracao' && caminho === ITENS[chave].rota;
}

/** As rotas do protótipo anterior e a rota nova para onde elas levam. */
const ROTAS_ANTIGAS: Readonly<Record<string, string>> = {
  lider: 'indicadores',
  'relatorio-mensal': 'coordenador',
  // D21: a devolutiva é lida no bloco "Devolutivas recebidas" de Resultados dos meus municípios.
  'coordenador/devolutiva': 'coordenador/resultados',
};

/**
 * O perfil de quem abre o endereço direto: o dono da porta; senão, o primeiro que tem o item preferido da rota (a Tela
 * 7.0 é do coordenador, mesmo que a SPE também tenha "Tarefas"); senão, o primeiro com algum item dela; senão, a SPE.
 */
export function perfilDaRota(endereco: string): ChavePerfil {
  const caminho = ROTAS_ANTIGAS[endereco] ?? ROTAS_ANTIGAS[endereco.replace(/\/[^/]+$/, '')] ?? endereco;
  const preferido = ACENDE.find(([padrao]) => padrao.test(caminho))?.[1][0];
  const perfil =
    PERFIS.find((p) => p.porta === caminho) ??
    PERFIS.find((p) => preferido !== undefined && p.menu.includes(preferido)) ??
    PERFIS.find((p) => itemAtivo(p.menu, caminho) !== null);
  return perfil?.chave ?? 'spe';
}

/** d3 p5: quem lê a Tela 9 sem registrar (só a gestora de referência registra, pelo "Registrar" do menu). */
const LEEM_A_ESCUTA: readonly ChavePerfil[] = ['spe', 'lider', 'pedagogica'];

/**
 * O perfil continua servindo na rota: o Mapa vale para todos; fora dele, a porta, um item do menu, a Ficha, para
 * quem abre a Ficha, ou a Tela 9, para quem a lê. Usado no "voltar" do navegador: o perfil que não serve dá lugar ao
 * da rota (`perfilDaRota`).
 */
export function perfilServe(perfil: Perfil, caminho: string): boolean {
  return (
    caminho === '' ||
    caminho === perfil.porta ||
    itemAtivo(perfil.menu, caminho) !== null ||
    (perfil.abreFicha && caminho.startsWith('municipio/')) ||
    (caminho === 'escuta/nova' && LEEM_A_ESCUTA.includes(perfil.chave))
  );
}

/** "/integra/semaforo/municipio/5/" → "municipio/5". */
export function caminhoDe(pathname: string): string {
  return pathname.slice(RAIZ.length).replace(/^\/+|\/+$/g, '');
}

export interface DadosDaTela {
  titulo: string;
  /** A linha de cima do PDF ("Tela 5 · Líder do NFP e gestoras (consulta)"), em caixa alta na tela. */
  linhaDeCima?: string;
  /** "Pergunta que a tela responde". */
  pergunta?: string;
  /**
   * Página do PDF de telas com o desenho (V3; as telas 7.x, do Interfaces v4); sem ela, a tela não tem desenho no PDF e
   * é montada só com as peças dele.
   */
  pagina?: number | undefined;
  /** Marco do plano em que a tela chega; sem ele, a tela já existe. */
  marco?: 1 | 2 | 3 | 4;
  /**
   * De 1280 px para cima, a caixa da pergunta fica sempre à direita, e é o título longo que quebra (T9-01: "O título vem
   * em 2 linhas"). Só nas Telas 9 e 11; nas outras, o título fica numa linha e a caixa desce quando não cabe (i4 p02).
   */
  caixaAoLado?: boolean;
}

/**
 * O cabeçalho do desenho (G7) das telas que já existem: a linha de cima, o título e a pergunta da página do PDF. As
 * que já existiam no protótipo continuam com o conteúdo de antes até o PR dela (Comitê no E, Ficha no G, e assim por
 * diante); a Tela 5 e a lista de Municípios chegaram no PR N.
 */
export const TELAS_DO_DESENHO = {
  comite: {
    titulo: 'Painel do Comitê de Satisfação',
    linhaDeCima: 'Tela 1 · SPE e gestora operacional (gestoras pedagógicas participam)',
    pergunta: 'qual cor cada município recebe neste ciclo, e por quê?',
    pagina: 2,
  },
  ficha: {
    titulo: 'Ficha do município',
    linhaDeCima: 'Tela 2 · Gestoras, SPE e Líder do NFP',
    pergunta: 'o que está acontecendo com este município, desde quando e o que está sendo feito?',
    pagina: 3,
  },
  // X-06: sem desenho no PDF; consulta e cadastro (motor2).
  planoAcao: { titulo: 'Plano de ação', linhaDeCima: 'Sem desenho no PDF · montada com as peças do desenho' },
  gestora: {
    titulo: 'Painel da gestora de referência',
    linhaDeCima: 'Tela 3 · Gestora de referência (cerca de 15 municípios)',
    pergunta: 'o que eu preciso fazer, e em qual município, primeiro?',
    pagina: 4,
  },
  // X-01: sem desenho no PDF, montada só com as peças dele (marcada assim, como "Para validar" promete).
  tarefas: { titulo: 'Tarefas', linhaDeCima: 'Sem desenho no PDF · montada com as peças do desenho' },
  indicadores: {
    titulo: 'Indicadores para a SPE',
    linhaDeCima: 'Tela 4 · SPE',
    pergunta: 'o processo de acompanhamento está funcionando como foi combinado?',
    pagina: 5,
  },
  rede: {
    titulo: 'Semáforo · visão geral da rede',
    linhaDeCima: 'Tela 5 · Líder do NFP e gestoras (consulta)',
    pergunta: 'como está cada município da rede agora, e o que mudou?',
    pagina: 6,
  },
  // Sem desenho no PDF: é o modo Lista da Tela 5 (X-02).
  municipios: { titulo: 'Municípios' },
  // Telas 7.0 e 7.2 (Interfaces v4, p. 8 e 10; a página é a do i4). A 7.0 segue o desenho de 07/12/2026 (p. 8).
  inicio: {
    titulo: 'Início no município: da chegada ao plano',
    linhaDeCima: 'Tela 7.0 · Coordenador e gestora de referência · Início no município',
    pergunta: 'chegou um município novo: o que faço, em que ordem e até quando?',
    pagina: 8,
  },
  registrar: {
    titulo: 'Registro rápido da atividade',
    linhaDeCima: 'Tela 7.2 · Coordenador e formador · No celular',
    pergunta: 'como registro o que fiz hoje em menos de 2 minutos?',
    pagina: 10,
  },
  // A antiga Tela 7 (v3 p08) saiu (V-08) e virou as telas 7.0 a 7.3 do Interfaces v4. A linha de cima é literal, sem
  // selo de sugestão (D25): o "a validar" fica em "Para validar".
  coordenador: {
    titulo: 'Painel do ciclo do coordenador',
    linhaDeCima: 'Tela 7.1 · Coordenador pedagógico · Proposta potencializada',
    pergunta: 'o que preciso fazer para meus municípios fecharem o ciclo no verde?',
    pagina: 9,
  },
  relatorioCiclo: {
    titulo: 'Relatório do ciclo: conferir e enviar',
    linhaDeCima: 'Tela 7.3 · Coordenador pedagógico · Fim do ciclo',
    pergunta: 'os números do ciclo estão certos e posso enviar?',
    pagina: 11,
  },
  // X-05: sem desenho no Interfaces v4; a forma da antiga v3 p08 Z3, com as devolutivas (D21).
  // A pergunta é a parte desta tela na da v3 p08 ("o que eu tenho a enviar e como meu trabalho está sendo percebido?").
  resultados: {
    titulo: 'Resultados dos meus municípios',
    linhaDeCima: 'Sem desenho no PDF · montada com as peças do desenho',
    pergunta: 'como meu trabalho está sendo percebido?',
  },
  // X-08: sem desenho no PDF; os números da Tela 7.3 levam a ela (N56 e N57).
  registros: { titulo: 'Registros do ciclo', linhaDeCima: 'Sem desenho no PDF · montada com as peças do desenho' },
  ocorrencia: {
    titulo: 'Registro de ocorrência',
    linhaDeCima: 'Tela 8 · Relacionamento e Comercial',
    pergunta: 'recebi um contato do município ou um município novo: como registro em menos de um minuto?',
    pagina: 9,
  },
  // X-03: sem desenho no PDF, montada só com as peças dele.
  ocorrencias: { titulo: 'Minhas ocorrências' },
  escuta: {
    titulo: 'Registro da reunião de escuta e do momento reservado',
    linhaDeCima: 'Tela 9 · Gestora de referência',
    pergunta: 'o que o município disse na reunião, e o cronograma confere com o que foi relatado?',
    pagina: 10,
    caixaAoLado: true,
  },
  pesquisa: {
    titulo: 'Pesquisa de satisfação no celular',
    linhaDeCima: 'Tela 10 · Articuladores municipais (sem acesso ao sistema)',
    pergunta: 'como o articulador avalia a parceria em poucos minutos, pelo celular?',
    pagina: 11,
  },
  administracao: {
    titulo: 'Configurações · parâmetros do Semáforo',
    // A linha de cima segue o documento (decisão do dono de 07/12/2026). Só o texto: a trava da rota não muda
    // (`manage_ica_pesos`, SPE e superusuários), e o nome "Configurações" continua sendo exceção ao desenho.
    linhaDeCima: 'Tela 11 · SPE e gestora operacional',
    pergunta: 'como ajustar limites e prazos sem reprogramar o sistema?',
    pagina: 12,
    caixaAoLado: true,
  },
  pedagogica: {
    titulo: 'Painel da gestora pedagógica',
    linhaDeCima: 'Tela 6 · Gestora pedagógica',
    pergunta: 'quais formações preciso observar e onde minha presença é necessária?',
    pagina: 7,
  },
  // Sem desenho no PDF (X-04): a zona 4 da Tela 6 com todos os ciclos do ano.
  relatorios: { titulo: 'Relatórios do ciclo' },
} as const satisfies Record<string, DadosDaTela>;

/** As telas da seção 2.1 que ainda não existem no protótipo (o marco vem do plano aprovado, seção 6 da especificação). */
export const TELAS_POR_VIR = {
  // Nenhuma no Marco 1: as telas 7.0 e 7.2 do Interfaces v4 (i4 p08 e p10) chegaram com a frente l2.
} as const satisfies Record<string, DadosDaTela & { marco: number }>;

/**
 * As abas da Tela 11 (`configuracoes/:aba`, p12 Z1), na ordem do desenho: o texto da aba e o nome que entra no título;
 * `parametros` é a padrão e a única desenhada. As outras 4 não têm desenho no PDF (D17).
 */
export const ABAS_ADMINISTRACAO = {
  cadastro: { aba: 'Cadastro único (com o ICA)', titulo: 'cadastro único (com o ICA)' },
  parametros: { aba: 'Parâmetros', titulo: 'parâmetros do Semáforo' },
  mensagens: { aba: 'Modelos de mensagem', titulo: 'modelos de mensagem' },
  feriados: { aba: 'Feriados', titulo: 'feriados' },
  auditoria: { aba: 'Auditoria', titulo: 'auditoria' },
} as const;

export type AbaAdministracao = keyof typeof ABAS_ADMINISTRACAO;

/**
 * O perfil do "Ver como", escolhido na faixa da demonstração e lido pela barra e pelo Mapa; e a gestora de referência
 * da demonstração (o id do último `?gestora=` com o perfil dela), que o painel dela, a Tela 5 e Municípios usam quando
 * o endereço não traz a gestora: o menu e a Ficha não levam a busca do endereço.
 */
export interface PerfilDaDemonstracao {
  perfil: Perfil;
  escolher: (chave: ChavePerfil) => void;
  gestoraDaDemo: string | null;
  /** Grava a gestora escolhida no painel dela ou na tela Tarefas (`useGestoraDaDemo`), para o menu e a Ficha não a trocarem. */
  escolherGestora: (id: string) => void;
}

export const PerfilContext = createContext<PerfilDaDemonstracao>({
  perfil: PERFIS[0]!,
  escolher: () => undefined,
  gestoraDaDemo: null,
  escolherGestora: () => undefined,
});

export function usePerfil(): PerfilDaDemonstracao {
  return useContext(PerfilContext);
}
