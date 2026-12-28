/**
 * Rotas medidas pelos specs `sem-rolagem-horizontal.spec.ts` (360 e 768 px) e
 * `sem-rolagem-horizontal.desktop.spec.ts` (1024 e 1280 px) (Programa C, C0).
 *
 * Dados puros, sem import do Playwright: o teste de cobertura do Vitest
 * (`src/components/__tests__/AppRoutes.semRolagemHorizontal.test.ts`) importa
 * este arquivo e compara com os `path` de `AppRoutes.tsx`. Rota nova no
 * AppRoutes sem entrada aqui reprova o Vitest.
 */

/** Larguras de tela medidas (px). 1024 = notebook de 1366 px com escala de 125%. */
export const LARGURAS = [360, 768, 1024, 1280] as const;
export type Largura = (typeof LARGURAS)[number];

/**
 * Perfis usados na medição. Todos vêm de `seed_frontend_contract_data`
 * (o seed que o job `[nightly] checklist` da CI noturna roda), senha `testpass123`.
 */
export const PERFIS = {
  coordenador: 'coord_vidas@test.com',
  controle: 'controle_e2e@test.com',
  dat: 'dat_matrix@test.com',
  aprovador: 'super_e2e@test.com',
  // Único jeito de abrir as rotas cuja policy não está no pacote nem nos direitos
  // do papel de nenhum perfil do seed (o poder vem da lotação, não do grupo):
  // manage_internal_actions só o superuser tem; view_overview_dashboard é do
  // pacote DIRETORIA, sem usuário no seed E2E. O /mapa-brasil (view_map_metrics)
  // também abre para `dat` (pacote ADMIN_OPERACIONAL) e é medido como superusuário.
  superusuario: 'admin_matrix@test.com',
} as const;
export type Perfil = keyof typeof PERFIS;
export const SENHA_PERFIS = 'testpass123';

/**
 * Textos semeados por `seed_frontend_contract_data` (backend) que as telas têm de mostrar.
 * O Vitest confere que cada um existe no seed, para a medição não depender de um texto
 * que o backend deixou de criar.
 */
/**
 * A Grade Mensal mostra o nome curto (primeiro e último, como a planilha; 27/11/2026): a pessoa do seed
 * aparece na linha como "Aaa Figueiredo" (o nome inteiro fica no title e no nome acessível do botão).
 * Fora de TEXTOS_DO_SEED de propósito: não é um trecho contínuo do nome gravado no seed.
 */
export const PESSOA_NA_GRADE = 'Aaa Figueiredo';

export const TEXTOS_DO_SEED = {
  municipio: 'Aaa São Sebastião dos Campos Gerais',
  pessoa: 'Aaa Maria Aparecida da Conceição',
  projeto: 'Aaa Alfabetização e Letramento',
  projetoGeral: 'Aaa Alfabetização na Idade Certa',
  produto: 'Aaa Kit Pedagógico de Alfabetização',
  tipoEvento: 'Aaa Formação Presencial com Oficina',
  categoriaDemanda: 'Aaa Material Pedagógico',
  parceiro: 'Aaa Distribuidora de Livros',
  gerencia: 'Aaa Gerência de Formação Continuada',
  grupo: 'Aaa Grupo de Teste de Largura',
  coordenadorDat: 'Aaa Coordenadora Regional Josefa',
  acao: 'Aaa Enviar à secretaria municipal',
  notificacao: 'Prazo da ação se aproxima',
  motivoBloqueio: 'Participação no seminário estadual',
  /** Motivo da versão das funções de "AAA LARGURA E2E" (491 letras, com uma URL sem espaço). */
  motivoFuncoes: 'Aaa ajuste das permissões pedido',
} as const;
const T = TEXTOS_DO_SEED;

/** Prova de que a tela carregou dados: `texto` visível dentro de `em` (seletor CSS em `main`). */
export interface DadosDaTela {
  em: string;
  texto: string;
  /** Procura `em` na página inteira: o Drawer e o Modal do AntD vão por portal para fora de `main`. */
  foraDeMain?: boolean;
}

/** Vista alternativa da mesma rota (outra aba, modo lista...), medida com chave própria. */
export interface EstadoDaTela {
  /** Chave em PENDENTES: `${path}#${nome}`. */
  nome: string;
  /** Seletor Playwright do controle que troca a vista; vários, em sequência, quando a vista pede mais de um clique. */
  clicar: string | readonly string[];
  dados: DadosDaTela;
  /** Mede esta vista com outro perfil (o da rota é o padrão): o que ele vê ao clicar muda por perfil. */
  perfil?: Perfil;
  /** Só nestas larguras (a vista não existe nas outras). Sem ele, em todas. */
  larguras?: readonly Largura[];
}

export interface RotaMedida {
  /** O `path` exatamente como está em AppRoutes.tsx. */
  path: string;
  /** Perfil que consegue abrir a rota (e que vê linhas nas tabelas dela). */
  perfil: Perfil;
  /**
   * Outros perfis com que a rota também é medida (mesma chave em PENDENTES): tela cujo conteúdo muda
   * por perfil (G30: os cartões da Home).
   */
  outrosPerfis?: readonly Perfil[];
  /** Rota com parâmetro: o spec descobre o id pela API antes de navegar. */
  parametro?: 'solicitacaoEditavel' | 'municipioDoSeed' | 'visitaDoSeed';
  /** Título próprio da tela (h1-h5, heading ou título de Card dentro de `main`). */
  marco: string;
  /** Nas telas com tabela ou lista: a linha com o texto do seed. */
  dados?: DadosDaTela;
  estados?: readonly EstadoDaTela[];
  /**
   * Relógio do navegador fixo nesta data e hora (ISO 8601), para tela que desenha "o mês de hoje":
   * sem ele, a medição muda com o dia em que a CI roda. Travado no ratchet do Vitest.
   */
  relogio?: string;
  /**
   * Larguras em que a rota (e as vistas dela) NÃO é medida. O motivo fica em NAO_MEDIDOS, com a
   * chave `${path} @ ${largura}px`. Travado no ratchet do Vitest: não é atalho para tirar tela da medição.
   */
  naoMedirEm?: readonly Largura[];
}

const LINHA = '.ant-table-row';

/**
 * Vista "expandida" do ResponsiveTable: abre a linha com `textoDaLinha` e espera o rótulo de
 * uma coluna escondida (`rotulo`) na linha expandida. `larguras`: onde há coluna escondida.
 */
function expandida(textoDaLinha: string, rotulo: string, larguras?: readonly Largura[]): EstadoDaTela {
  return {
    nome: 'expandida',
    clicar: `${LINHA}:has-text("${textoDaLinha}") .ant-table-row-expand-icon`,
    dados: { em: '.ant-table-expanded-row', texto: rotulo },
    ...(larguras && { larguras }),
  };
}

export const ROTAS_MEDIDAS: readonly RotaMedida[] = [
  // G30: os cartões da Home mudam por perfil; medida também com o aprovador e o superusuário.
  { path: '/', perfil: 'controle', marco: 'Página Inicial', outrosPerfis: ['aprovador', 'superusuario'] },
  // G30: as tabelas dos dashboards e do mapa são o ResponsiveTable; a vista "expandida" é medida
  // nas larguras em que há coluna escondida (a 1ª linha com o texto do seed).
  {
    path: '/dashboards',
    perfil: 'superusuario',
    marco: 'Dashboard Geral',
    dados: { em: LINHA, texto: T.pessoa },
    // Posição (< 576) e Progresso (< 768) vão para a linha expandida.
    estados: [expandida(T.pessoa, 'Posição', [360])],
  },
  {
    path: '/dashboards/compras',
    perfil: 'dat',
    marco: 'Dashboard de Compras',
    dados: { em: LINHA, texto: T.municipio },
    // As duas tabelas escondem "Compras" abaixo de 992 px (pendências: também Itens, Projeto e Última
    // compra; quem compra mais: Entregues e Comparativo): o rótulo vale para a que tiver a 1ª linha.
    estados: [expandida(T.municipio, 'Compras', [360, 768])],
  },
  {
    path: '/dashboards/equipe',
    perfil: 'dat',
    marco: 'Dashboard da Equipe',
    dados: { em: LINHA, texto: T.pessoa },
    // Detalhamento: Horas (< 992) e Municípios (< 1200).
    estados: [expandida(T.pessoa, 'Municípios', [360, 768, 1024])],
  },
  {
    path: '/dashboards/gcal',
    perfil: 'superusuario',
    marco: 'Dashboard Google Calendar',
    dados: { em: LINHA, texto: T.municipio },
    // "Os 5 com mais eventos" esconde Erros (< 768) e Eventos esconde Erro (< 992): "Erro" está na linha
    // expandida das duas, seja qual for a 1ª linha com o município.
    estados: [expandida(T.municipio, 'Erro', [360])],
  },
  {
    path: '/mapa-brasil',
    perfil: 'superusuario',
    marco: 'Mapa do Brasil',
    dados: { em: LINHA, texto: 'BA' },
    estados: [
      { nome: 'lista', clicar: 'label.ant-radio-button-wrapper:has-text("Lista")', dados: { em: '.ant-list-item', texto: T.municipio } },
      // G30: Detalhes por Estado; Municípios (< 576) e Coordenadores e Compras (< 768).
      expandida('BA', 'Coordenadores', [360]),
    ],
  },
  {
    path: '/solicitacoes/nova',
    perfil: 'coordenador',
    marco: 'Nova Solicitação',
    // Página única desde 28/10/2026: o cartão do evento inteiro já está na tela, com os campos opcionais
    // à vista (14/12/2026).
    dados: { em: 'label', texto: 'Segmento' },
  },
  {
    path: '/solicitacoes/publicacao',
    perfil: 'superusuario',
    marco: 'Publicar na agenda do Google',
    dados: { em: LINHA, texto: T.municipio },
  },
  {
    path: '/solicitacoes/:id/editar',
    perfil: 'coordenador',
    parametro: 'solicitacaoEditavel',
    marco: 'Editar Solicitação',
    dados: { em: 'form', texto: T.pessoa },
  },
  { path: '/solicitacoes/aprovacoes', perfil: 'aprovador', marco: 'Aprovações', dados: { em: LINHA, texto: T.municipio } },
  {
    path: '/solicitacoes/disponibilidade',
    perfil: 'controle',
    marco: 'Grade Mensal de Disponibilidade',
    dados: { em: 'tr', texto: PESSOA_NA_GRADE },
    // A Grade desenha o mês de hoje do navegador. Desde o C4 (05/11/2026), abaixo de 1280 px ela
    // mostra uma semana (com ‹ ›) e, a partir de 1280, o mês inteiro, com a coluna do dia sem
    // largura fixa (table-fixed): a largura não depende mais de haver evento. O relógio fica em
    // 15/01/2026 para medir sempre o mesmo mês de 31 dias (o pior caso a 1280) e a mesma semana
    // (12 a 18/01). O seed só cria eventos relativos ao dia em que roda e não tem evento nesse
    // mês: a Grade com evento todo dia e o detalhe do dia são medidos por `registrarGradeComEvento`
    // (medicao.ts), que injeta os códigos e o detalhe na resposta real do seed por page.route.
    // Evento em data fixa direto no seed fica para um PR de backend.
    relogio: '2026-01-15T12:00:00-03:00',
  },
  {
    path: '/solicitacoes/bloqueios',
    perfil: 'coordenador',
    marco: 'Bloqueios',
    // G30: o Motivo só entra na linha a partir de md; o status (o seed é aprovado) fica na linha
    // em toda largura. A 360 px, o motivo longo do seed é medido na linha expandida.
    dados: { em: LINHA, texto: 'Aprovado' },
    estados: [expandida('Aprovado', T.motivoBloqueio, [360])],
  },
  {
    path: '/solicitacoes/deslocamentos',
    perfil: 'controle',
    marco: 'Deslocamentos',
    // G30: o formador fica na linha em toda largura (a Origem, com o município do seed, só de lg); a
    // Observação só entra na linha de xxl: há linha expandida em toda largura.
    dados: { em: LINHA, texto: T.pessoa },
    estados: [expandida(T.pessoa, 'Observação')],
  },
  {
    path: '/solicitacoes/meus-eventos',
    perfil: 'coordenador',
    marco: 'Meus Eventos',
    dados: { em: LINHA, texto: T.municipio },
    // Lista única (14/12/2026). Item 36: Município (< 576, vai junto da data), Meu papel (< 576),
    // Projeto (< 768), Local e Formadores (< 1200) e Tipo e Reunião (< 1600) vão para a linha
    // expandida: há linha expandida em toda largura.
    estados: [expandida(T.municipio, 'Reunião')],
  },
  {
    // Todos os Eventos (22/12/2026): só o superusuário e o DAT (manage_admin_registries); medida com o DAT.
    path: '/solicitacoes/todos-eventos',
    perfil: 'dat',
    marco: 'Todos os Eventos',
    dados: { em: LINHA, texto: T.municipio },
    // As mesmas colunas de Meus Eventos, sem "Meu papel": Município (< 576, vai junto da data), Projeto (< 768),
    // Local, Formadores e Coordenador(es) (< 1200) e Tipo e Reunião (< 1600) vão para a linha expandida: há linha
    // expandida em toda largura.
    estados: [expandida(T.municipio, 'Reunião')],
  },
  { path: '/perfil', perfil: 'coordenador', marco: 'Meu perfil' },
  { path: '/politica-privacidade', perfil: 'coordenador', marco: 'Política de Privacidade' },
  {
    path: '/controle/acoes',
    perfil: 'controle',
    marco: 'Gestão de Ações',
    dados: { em: LINHA, texto: T.municipio },
    // Item 38: Coordenador (< 768), o fluxo e a Coleção (< 992) e Área, Progresso e Observações
    // (< 1600) vão para a linha expandida: há linha expandida em toda largura.
    estados: [expandida(T.municipio, 'Observações')],
  },
  {
    path: '/controle/compras',
    perfil: 'controle',
    marco: 'Gestão de Compras/Materiais',
    dados: { em: LINHA, texto: T.produto },
    // Item 38: Status, Quantidade e Disponível (< 576), Município e Ano Uso (< 768), Projeto e
    // Coleção (< 992) e UF, Data Compra, Utilizado e Tipo Compra (< 1600) vão para a linha
    // expandida: há linha expandida em toda largura.
    estados: [expandida(T.produto, 'Tipo Compra')],
  },
  {
    path: '/controle/coordenadores',
    perfil: 'controle',
    marco: 'Gestão de Coordenadores',
    dados: { em: '.ant-card', texto: T.coordenadorDat },
    estados: [
      { nome: 'lista', clicar: 'button[aria-label="Visualizar como lista"]', dados: { em: LINHA, texto: T.coordenadorDat } },
      {
        nome: 'area',
        clicar: 'button[aria-label="Visualizar por área"]',
        dados: { em: 'section[aria-label="Lista de coordenadores"]', texto: T.coordenadorDat },
      },
    ],
  },
  {
    path: '/controle/plano-formacoes',
    perfil: 'controle',
    marco: 'Plano Anual',
    dados: { em: LINHA, texto: T.municipio },
    // G30: F1-F15, A1-A2 e P1-P3 viraram a coluna Progresso; a edição de cada célula fica na linha
    // aberta (Formações, Acompanhamentos e Provas nunca entram na linha): há linha expandida em toda largura.
    estados: [expandida(T.municipio, 'Formações')],
  },
  { path: '/controle/pre-agenda', perfil: 'controle', marco: 'Pré-agenda', dados: { em: LINHA, texto: T.municipio } },
  {
    path: '/acoes-notificacao',
    perfil: 'superusuario',
    marco: 'Ciclos e Ações',
    dados: { em: LINHA, texto: T.acao },
    // G30: Ordem e Estado (< 576), Vencimento (< 768), Âncora (< 992) e Realização (< 1200) vão para
    // a linha expandida.
    estados: [expandida(T.acao, 'Realização', [360, 768, 1024])],
  },
  {
    path: '/acoes-notificacao/timeline',
    perfil: 'superusuario',
    marco: 'Linha do tempo',
    dados: { em: '.ant-timeline-item', texto: T.acao },
  },
  {
    path: '/notificacoes-internas',
    perfil: 'superusuario',
    marco: 'Notificações Internas',
    dados: { em: LINHA, texto: T.notificacao },
    // G30: a mensagem nunca entra na linha (e o Tipo só de 1600 px): há linha expandida em toda largura.
    estados: [expandida(T.notificacao, 'Mensagem')],
  },
  { path: '/dat/admin', perfil: 'dat', marco: 'Admin DAT' },
  {
    path: '/dat/admin/usuarios',
    perfil: 'dat',
    marco: 'Usuários',
    dados: { em: LINHA, texto: T.pessoa },
    estados: [
      // O que some da linha (E-mail < 768, Setor < 992, Função < 1200) vai para a linha expandida.
      {
        nome: 'expandida',
        clicar: `${LINHA}:has-text("${T.pessoa}") .ant-table-row-expand-icon`,
        dados: { em: '.ant-table-expanded-row', texto: 'Função' },
        larguras: [360, 768, 1024],
      },
      // O Drawer de detalhe vai por portal para fora de main.
      {
        nome: 'detalhe',
        clicar: `${LINHA}:has-text("${T.pessoa}") button[aria-label^="Ver detalhes de"]`,
        dados: { em: '.ant-drawer-body', texto: T.pessoa, foraDeMain: true },
      },
    ],
  },
  {
    path: '/dat/admin/municipios',
    perfil: 'dat',
    marco: 'Municípios',
    dados: { em: LINHA, texto: T.municipio },
    // C2: UF (< 576) e IBGE (< 768) vão para a linha expandida.
    estados: [expandida(T.municipio, 'IBGE', [360])],
  },
  {
    path: '/dat/admin/projetos',
    perfil: 'dat',
    marco: 'Projetos',
    dados: { em: LINHA, texto: T.projeto },
    // Código (< 576), Setor (< 768), Coleção (< 992) e Fluxo (< 1200) vão para a linha expandida.
    estados: [expandida(T.projeto, 'Fluxo', [360, 768, 1024])],
  },
  {
    path: '/dat/admin/grupos',
    // Superusuário: só ele vê a coluna Ações (P0-1). Setores e funções, o mesmo componente,
    // são medidos com o DAT, sem a coluna e com o aviso "Somente superusuário".
    perfil: 'superusuario',
    marco: 'Grupos RBAC',
    dados: { em: LINHA, texto: T.grupo },
    // C2: Tipo (< 576), Usuários (< 768) e Permissões funcionais (< 992) vão para a linha expandida.
    estados: [expandida(T.grupo, 'Capacidades guardadas (não valem hoje)', [360, 768])],
  },
  // LIB-64 PR 2: Setores lista as gerências (a do seed, inativa e de texto longo) e abre as funções num modal.
  // PR 3: o superusuário abre o modal de edição (caixas, travas, motivo) e o histórico (motivo de até 500 letras);
  // o DAT, o modal só de leitura, que é outro componente (Tags em linha). A prévia (quem ganha e quem perde) não é
  // medida aqui: o botão some na janela de congelamento (A10, 21/12 a 04/01), e a medida reprovaria nesses dias.
  {
    path: '/dat/admin/setores',
    perfil: 'superusuario',
    marco: 'Setores',
    dados: { em: LINHA, texto: T.gerencia },
    estados: [
      {
        nome: 'funcoes',
        clicar: `${LINHA}:has-text("${T.gerencia}") button[aria-label^="Editar as funções de"]`,
        dados: { em: '.ant-modal-body', texto: 'Equipe administrativa', foraDeMain: true },
      },
      {
        nome: 'historico',
        clicar: [
          `${LINHA}:has-text("${T.gerencia}") button[aria-label^="Editar as funções de"]`,
          '.ant-modal-body button:has-text("Ver o histórico")',
        ],
        dados: { em: '.ant-modal-body ol[aria-label="Versões"]', texto: T.motivoFuncoes, foraDeMain: true },
      },
      {
        nome: 'leitura',
        perfil: 'dat',
        clicar: `${LINHA}:has-text("${T.gerencia}") button[aria-label^="Ver as funções de"]`,
        dados: { em: '.ant-modal-body', texto: 'Equipe administrativa', foraDeMain: true },
      },
    ],
  },
  // Funções lista só os grupos classificados (seed_rbac): não há texto longo a semear.
  {
    path: '/dat/admin/funcoes',
    perfil: 'dat',
    marco: 'Funções',
    dados: { em: LINHA, texto: 'Coordenador' },
    estados: [expandida('Coordenador', 'Capacidades guardadas (não valem hoje)', [360, 768])],
  },
  {
    path: '/dat/admin/gerencias',
    perfil: 'dat',
    marco: 'Gerências',
    dados: { em: LINHA, texto: T.gerencia },
    // C2: Rótulo nas planilhas só entra na linha a partir de 1600 px: há linha expandida em toda largura.
    estados: [expandida(T.gerencia, 'Rótulo nas planilhas')],
  },
  {
    path: '/dat/admin/produtos',
    perfil: 'dat',
    marco: 'Produtos',
    dados: { em: LINHA, texto: T.produto },
    // C2: a Descrição só entra na linha a partir de 1600 px: há linha expandida em toda largura.
    estados: [expandida(T.produto, 'Descrição')],
  },
  {
    path: '/dat/admin/projetos-gerais',
    perfil: 'dat',
    marco: 'Coleções',
    dados: { em: LINHA, texto: T.projetoGeral },
    // C2: Usa AVALIAR e Projetos (< 992) e Cálculo de códigos (< 768) vão para a linha expandida.
    estados: [expandida(T.projetoGeral, 'Usa AVALIAR', [360, 768])],
  },
  { path: '/dat/admin/configuracoes', perfil: 'dat', marco: 'Configurações do Sistema' },
  // Integra (24/11/2026): o '/integra/*' do AppRoutes, aberto tal qual, cai no "endereço desconhecido" da
  // Integra e volta para a página dela (a página dos cartões). As telas filhas (ICA, Semáforo, Deslocamento,
  // Para validar) não são rotas do AppRoutes: são medidas, com o axe, em `integra-telas.spec.ts`.
  { path: '/integra/*', perfil: 'superusuario', marco: 'Integra' },
  // Relacionamento (16/12/2026): desde 20/12 o seed cria uma demanda (no município de nome longo), que a lista
  // mostra; mede indicadores, filtros, formulário e a tabela. A capacidade não está em nenhum perfil do seed: superusuário.
  { path: '/relacionamento/demandas', perfil: 'superusuario', marco: 'Demandas dos municípios' },
  { path: '/relacionamento/demandas/nova', perfil: 'superusuario', marco: 'Nova demanda' },
  { path: '/relacionamento/categorias', perfil: 'superusuario', marco: 'Categorias de demanda' },
  { path: '/relacionamento/relatorio', perfil: 'superusuario', marco: 'Relatório mensal das demandas' },
  { path: '/relacionamento/municipios', perfil: 'superusuario', marco: 'Municípios' },
  // O histórico de um município do seed (o primeiro de /api/options/municipios/, o de nome longo, que tem uma linha
  // em cada aba). O título só ganha o "·" entre o nome e a UF quando o histórico chega: o marco prova que carregou.
  // Cada aba com dados é uma vista medida (20/12/2026).
  {
    path: '/relacionamento/municipios/:id',
    perfil: 'superusuario',
    parametro: 'municipioDoSeed',
    marco: '·',
    dados: { em: '.ant-tabs-tabpane-active', texto: T.produto },
    estados: [
      { nome: 'demandas', clicar: '.ant-tabs-tab:has-text("Demandas")', dados: { em: '.ant-tabs-tabpane-active', texto: T.categoriaDemanda } },
      { nome: 'compras', clicar: '.ant-tabs-tab:has-text("Compras")', dados: { em: '.ant-tabs-tabpane-active', texto: T.produto } },
      { nome: 'formacoes', clicar: '.ant-tabs-tab:has-text("Formações")', dados: { em: '.ant-tabs-tabpane-active', texto: 'Formação 1' } },
      { nome: 'eventos', clicar: '.ant-tabs-tab:has-text("Eventos")', dados: { em: '.ant-tabs-tabpane-active', texto: T.tipoEvento } },
    ],
  },
  // Expedição Aprender (21/12/2026): o seed cria uma visita que já aconteceu, com nomes longos.
  { path: '/relacionamento/expedicoes', perfil: 'superusuario', marco: 'Expedição Aprender', dados: { em: LINHA, texto: T.parceiro } },
  { path: '/relacionamento/expedicoes/nova', perfil: 'superusuario', marco: 'Nova visita' },
  { path: '/relacionamento/expedicoes/boletim', perfil: 'superusuario', marco: 'Boletim de eficiência' },
  { path: '/relacionamento/expedicoes/:id', perfil: 'superusuario', parametro: 'visitaDoSeed', marco: 'Visita com' },
  // Feedback de uso (11/11/2026): o seed não cria feedback; mede os filtros e a tabela vazia.
  { path: '/dat/admin/feedbacks', perfil: 'dat', marco: 'Feedbacks' },
  // Importação pela tela: só superusuário (decisão do dono, 02/10/2026).
  { path: '/dat/admin/equipe-gerencia', perfil: 'superusuario', marco: 'Importação de Vínculos' },
  {
    path: '/dat/cadastros',
    perfil: 'dat',
    marco: 'Gestão de Cadastros em Plataformas',
    dados: { em: LINHA, texto: T.municipio },
    // As etapas entram na linha a partir de md: a linha expandida só existe abaixo disso.
    estados: [expandida(T.municipio, 'Criação Curso', [360])],
  },
  { path: '/dat/importacoes', perfil: 'superusuario', marco: 'DAT > Importações' },
  {
    path: '/dat/registros',
    perfil: 'dat',
    marco: 'Listagem de Registros DAT',
    dados: { em: LINHA, texto: T.municipio },
    // Item 38: as etapas de detalhe e as observações do FORMAR e do AVALIAR (< 1600) vão para a
    // linha expandida: há linha expandida em toda largura.
    estados: [expandida(T.municipio, 'Obs. AVALIAR')],
  },
];

/** Chave de uma medição em PENDENTES: o path, ou `path#estado` para uma vista alternativa. */
export function chaveDe(rota: RotaMedida, estado?: EstadoDaTela): string {
  return estado ? `${rota.path}#${estado.nome}` : rota.path;
}

/**
 * Telas e estados que o spec NÃO mede, com o motivo. É documentação da lacuna: cada item
 * sai daqui quando passar a ser medido (de preferência no PR do Programa C que mexe na tela).
 */
export const NAO_MEDIDOS: Readonly<Record<string, string>> = {
  '/controle/plano-formacoes (Calendário e Resumo)': 'placeholders "em desenvolvimento", sem conteúdo',
  '/controle/pre-agenda (modo Google)': 'a tabela de eventos do Google exige OAuth',
  '/solicitacoes/nova (avisos de agenda)':
    'aparecem só depois de escolher projeto, formadores e um horário com conflito na agenda; a pergunta ' +
    'de avaliar o formador é medida desde o G30 (#avaliar, com o lookup interceptado)',
  '/solicitacoes/:id/editar (campo Combo)':
    'aparece só num evento de projeto com parceiro de combo ou com dois projetos, e o seed não tem combo; ' +
    'nem a rolagem nem o axe passam por ele (VIR-17 F)',
  '/mapa-brasil (municípios do estado clicado)': 'exige clicar numa região do mapa',
  '/dat/cadastros (aba AVALIAR)': 'o seed só tem cadastro FORMAR',
  'ImportUploader depois da validação':
    'exige upload de planilha e validação no backend (importações, vínculos, municípios)',
  'Modais e drawers de edição':
    'exigem abrir o formulário de cada tela; o AntD limita modal e drawer à largura da tela. O Drawer de ' +
    'detalhe de Usuários (C1) é medido (/dat/admin/usuarios#detalhe); cada PR do Programa C que criar um ' +
    'drawer de detalhe declara a vista dele (o detalhe do dia da Grade, desde o C4: ' +
    '/solicitacoes/disponibilidade#detalhe, em registrarGradeComEvento)',
};

/**
 * Paths do AppRoutes que NÃO são medidos, com o destino que cobre cada um.
 * - `redirect`: `<Navigate to=...>`; a tela medida é a do destino.
 * - `alias`: renderiza o MESMO componente de página do destino, com o mesmo
 *   gate e sem ler a URL; medir de novo só dobraria o custo.
 * O teste de cobertura confere as duas afirmações no código do AppRoutes.
 */
export const ROTAS_NAO_MEDIDAS: Readonly<Record<string, { tipo: 'redirect' | 'alias'; destino: string }>> = {
  '/home': { tipo: 'alias', destino: '/' },
  '/compras-materiais': { tipo: 'alias', destino: '/controle/compras' },
  '/dat/compras-materiais': { tipo: 'alias', destino: '/controle/compras' },
  '/pre-agenda': { tipo: 'alias', destino: '/controle/pre-agenda' },
  '/dat/coordenadores': { tipo: 'alias', destino: '/controle/coordenadores' },
  '/aprovacoes': { tipo: 'redirect', destino: '/solicitacoes/aprovacoes' },
  '/disponibilidade': { tipo: 'redirect', destino: '/solicitacoes/disponibilidade' },
  '/bloqueios': { tipo: 'redirect', destino: '/solicitacoes/bloqueios' },
  '/deslocamentos': { tipo: 'redirect', destino: '/solicitacoes/deslocamentos' },
  '/meus-eventos': { tipo: 'redirect', destino: '/solicitacoes/meus-eventos' },
  // Endereço antigo de Minhas Solicitações: a própria página leva para o novo, com a busca.
  '/solicitacoes/minhas': { tipo: 'alias', destino: '/solicitacoes/meus-eventos' },
  '/dat/importacao': { tipo: 'redirect', destino: '/dat/importacoes' },
  // Endereço desconhecido (inclui o '/login' de quem acabou de entrar) vai para a Página Inicial.
  '*': { tipo: 'redirect', destino: '/' },
};

/** A tela de login não é rota do AppRoutes (aparece em qualquer URL sem sessão), mas também é medida. */
export const TELA_LOGIN = 'login';

/**
 * A troca obrigatória de senha também não é rota do AppRoutes: ocupa o lugar do sistema quando o
 * /api/me/ diz `deve_trocar_senha` (G30). Medida com o /api/me/ interceptado; sem header com "Sair".
 */
export const TELA_TROCA_DE_SENHA = 'troca-de-senha';
export const MARCO_TROCA_DE_SENHA = 'Defina sua senha';

/**
 * DÍVIDA MEDIDA: rota × largura que TEM rolagem horizontal hoje.
 * Chave = `path` de ROTAS_MEDIDAS (ou TELA_LOGIN, TELA_TROCA_DE_SENHA, `/solicitacoes/nova#avaliar`).
 *
 * Cada combinação listada roda com `test.fail`: o teste passa enquanto a tela
 * ainda rola. Quando um PR do Programa C (C1..C7) conserta a tela, o teste
 * passa a falhar com "Expected to fail, but passed" e obriga a tirar a
 * combinação daqui. A lista só encolhe; o C7 a zera.
 *
 * Medida em 2026-09-29 (main acd04afd, seed com textos longos): 126 combinações em 34
 * chaves (31 das 42 rotas; 3 são vistas alternativas). Rola a página, rola por dentro ou
 * corta sem reticências. A 1280 px (com a barra de rolagem de 15 px) ainda falham 26 chaves.
 * Diferenças só do Linux da CI (fonte) ficam em PENDENTES_SO_LINUX, no fim do arquivo.
 * C1 (30/09/2026): saíram 9 — as 4 de /dat/admin/usuarios (o piloto) e 5 que a sidebar nova
 * liberou (sobreposta abaixo de 992 px dá 250 px a mais a 768; recolhida dá 170 px a mais a
 * 1024): Mapa e Mapa "Lista" a 768, edição de solicitação a 768, Coordenadores "Por área" a
 * 768 e Notificações Internas a 1024. Ficam 117. As vistas novas de Usuários, "expandida"
 * (360 a 1024) e "detalhe" (o Drawer), são medidas e não rolam.
 * C2 (30/09/2026): saíram 27, todas as combinações de /dat/admin/grupos, /setores, /funcoes,
 * /gerencias, /municipios e /produtos (4 cada) e de /dat/admin/projetos-gerais (3). Ficam 90.
 * A vista "expandida" de cada uma é medida e não rola.
 * Projetos (01/10/2026, marca de série): saíram as 3 de /dat/admin/projetos. Ficam 87. A vista
 * "expandida" é medida e não rola.
 * Meus Eventos (item 36, 19/10/2026): saíram as 4 de /solicitacoes/meus-eventos. Ficam 83. A
 * vista "expandida" é medida e não rola.
 * Minhas Solicitações (item 36, 19/10/2026): saíram as 4 de /solicitacoes/minhas. Ficam 79. A
 * vista "expandida" é medida e não rola.
 * Aprovações, Publicar na agenda e Pré-agenda (19/10/2026, item 36): saíram as 4 de
 * /solicitacoes/aprovacoes, as 4 de /solicitacoes/publicacao e as 4 de /controle/pre-agenda. Ficam 67.
 * Gestão de Ações e Registros de Turmas (item 38, 20/10/2026): saíram as 4 de /controle/acoes e
 * as 4 de /dat/registros. Ficam 59. A vista "expandida" de cada uma é medida e não rola.
 * Gestão de Compras (item 38, 26/10/2026): saíram as 4 de /controle/compras. Ficam 55. A vista
 * "expandida" é medida e não rola.
 * Edição de solicitação (03/11/2026, caixa única de coordenadores): saiu /solicitacoes/:id/editar
 * @ 360. Ficam 54.
 * C4, Grade Mensal (05/11/2026, semana com ‹ › abaixo de 1280 px): saíram as 3 de
 * /solicitacoes/disponibilidade. Ficam 51. A Grade com evento todo dia (#com-evento) e o detalhe
 * do dia (#detalhe) são medidos nas 4 larguras e não rolam.
 * G30 (06/11/2026): saíram as 4 de /solicitacoes/bloqueios (ResponsiveTable; a lista divide a
 * largura com o formulário só a partir de 1600 px). Ficam 47. A vista "expandida" é medida a 360.
 * G30: saíram as 4 de /solicitacoes/deslocamentos. Ficam 43. A vista "expandida" é medida.
 * G30: saíram as 4 de /dat/cadastros (a "expandida" é medida) e as 9 de /controle/coordenadores
 * (cartões, "Lista" e "Por área": a área longa quebra linha, e cabeçalho e filtros também). Ficam 30.
 * G30: saíram as 4 de /controle/plano-formacoes (a matriz de 27 colunas virou a coluna Progresso e a
 * edição foi para a linha aberta, medida como "expandida"). Ficam 26.
 * G30: saíram as 3 de /dashboards, as 4 de /dashboards/compras e de /dashboards/equipe, as 3 de
 * /dashboards/gcal e as 3 de /mapa-brasil e de /mapa-brasil#lista (as tabelas são o ResponsiveTable;
 * no Mapa, os cartões por estado só dividem a largura a partir de 1600 px). Ficam 6.
 * G30: saíram as 4 de /acoes-notificacao e as 2 de /notificacoes-internas. PENDENTES zerou.
 * O ratchet do Vitest (semRolagemHorizontal.pendentes.test.ts) trava a lista: nada novo
 * entra e o tamanho só desce.
 */
export const PENDENTES: Readonly<Record<string, readonly Largura[]>> = {
};

/**
 * DÍVIDA MEDIDA SÓ NA REFERÊNCIA: combinações que rolam no Chromium Linux da CI (a medição
 * de referência da trava) e não no Windows. As fontes do Linux (Liberation/DejaVu) são mais
 * largas que a Segoe UI, e estas tabelas passam do limite por poucos px. O spec só as marca
 * como falha esperada quando `process.platform === 'linux'`; no Windows elas passam e não
 * dão "Expected to fail, but passed". Mesmo ratchet de PENDENTES (linha de base e teto), e
 * uma combinação não pode estar nas duas listas.
 */
export const PENDENTES_SO_LINUX: Readonly<Record<string, readonly Largura[]>> = {
  // G30 (06/11/2026): saíram /dashboards e /dashboards/gcal a 1280 px (Top 5 Coordenadores, +18 px, e
  // tabela de eventos, +4 px, na CI de 29/09/2026): as duas tabelas são o ResponsiveTable.
};
