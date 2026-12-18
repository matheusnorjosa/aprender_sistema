/**
 * Os 10 atores de `apps/core/rbac/matrix.py`, como o front os recebe: o payload de `/api/me/`
 * e a lista de `/api/me/policies/`. Fonte única das linhas de base persona × tela (menu,
 * rotas e Página Inicial).
 *
 * - Grupos e vínculos espelham `_make_user_for_actor` (test_rbac_matrix_living.py): Gerente,
 *   Gerente da Superintendência, Coordenador e Apoio têm vínculo vigente de gestão; o Formador,
 *   o papel FORMADOR (PR 8 das permissões: o papel, não a função, dá o poder).
 * - `policies` foi medida no backend para esses mesmos usuários (`resolve_public_policies`,
 *   seed do RBAC, 15/10/2026, já com as 5 policies do PR 7; remedida com o PR 8, sem mudança;
 *   remedida com o PR 10, 16/10/2026: o DAT tem o vínculo EQUIPE na gerência DAT e o pacote final,
 *   a Diretoria saiu do painel do Google, e o grupo Superintendência perdeu as capacidades, o que
 *   tira do ator "Gerente da Superintendência" (que tem esse grupo) o Google, os relatórios e excluir;
 *   em produção as gerentes aprovam pelo vínculo e não têm o grupo; remedida em 19/10/2026 com
 *   RBAC_FONTE=lotacao, depois do corte do PR 12: o Controle, como o Assistente Administrativo do
 *   Controle, tem o vínculo EQUIPE na gerência CONTROLE e o pacote dá access_solicitation_approvals;
 *   a Diretoria tem o vínculo EQUIPE na DIRETORIA, sem mudança; o vínculo EQUIPE não entra em
 *   `gerencias` do /me, e quem tem o pacote que aprova recebe `can_approve_super`). Decisão de
 *   17/10/2026 (#2124): `manage_lotacao_comum` (= `manage_admin_registries`) para o superusuário e o DAT.
 *   Integra (24/11/2026, decisão Q9): `access_integra` para o superusuário, a Diretoria (pacote DIRETORIA)
 *   e a Gerente da Superintendência (vínculo GERENTE vigente); medida no backend para os 10 atores.
 *   ICA da Integra (03/12/2026): `access_ica` para o superusuário e a Gerente da Superintendência (a Diretoria
 *   não); `manage_ica_pesos` só para o superusuário (e a SPE, que não é ator da matriz).
 *   11/12/2026: `view_gcal_dashboard` (Dashboard GCal) só para o superusuário.
 *   Relacionamento (16/12/2026): `access_demandas_municipio` para o superusuário e a Diretoria (mesma regra do
 *   ICA: vínculo na gerência DIRETORIA e `access_integra`); `manage_demandas_municipio` só para o superusuário (e a
 *   função que receber a capacidade, que não é ator da matriz). Conferido na matriz do backend (`rbac/matrix.py`,
 *   `relacionamento_leitura` e `relacionamento_escrita`).
 *   Mudou o seed ou uma policy? Meça de novo e atualize aqui; o backend trava a fórmula em
 *   `test_rbac_politicas_de_tela.py`.
 *
 * Sem dado pessoal: nomes e e-mails são de teste.
 */
import type { CurrentUser, GerenciaVinculo } from '../types';

export type NomeDoAtor =
  | 'Superuser'
  | 'DAT'
  | 'Controle'
  | 'Diretoria'
  | 'Gerente da Superintendência'
  | 'Gerente pedagógico (Vidas)'
  | 'Coordenador'
  | 'Apoio de Coordenação'
  | 'Formador'
  | 'Assistente Administrativo Controle';

export interface AtorRbac {
  ator: NomeDoAtor;
  user: CurrentUser;
  policies: readonly string[];
}

const USUARIO_BASE: CurrentUser = {
  id: 1,
  username: 'ator-teste',
  email: 'ator-teste@example.invalid',
  first_name: 'Ator',
  last_name: 'Teste',
  name: 'Ator Teste',
  groups: [],
  setores: [],
  funcoes: [],
  gerencias: [],
  is_superuser: false,
  is_superintendencia: false,
  can_approve_super: false,
  permissions: [],
};

/** Payload de `/api/me/` a partir dos grupos (setor/função) e dos vínculos de gestão. */
export function usuarioDeTeste(opcoes: {
  setores?: string[];
  funcoes?: string[];
  gerencias?: GerenciaVinculo[];
  superusuario?: boolean;
  aprovador?: boolean;
}): CurrentUser {
  const setores = opcoes.setores ?? [];
  const funcoes = opcoes.funcoes ?? [];
  const superusuario = opcoes.superusuario === true;
  return {
    ...USUARIO_BASE,
    groups: [...setores, ...funcoes],
    setores,
    funcoes,
    gerencias: opcoes.gerencias ?? [],
    is_superuser: superusuario,
    is_superintendencia: superusuario || setores.includes('Superintendência'),
    can_approve_super: superusuario || opcoes.aprovador === true,
  };
}

const vinculo = (papel: string, rotulo = 'Gerência de teste'): GerenciaVinculo[] => [{ id: 4, rotulo, papeis: [papel] }];

export const ATORES_RBAC: readonly AtorRbac[] = [
  {
    ator: 'Superuser',
    user: usuarioDeTeste({ superusuario: true }),
    // O backend dá ao superusuário todas as PUBLIC_POLICY_KEYS.
    policies: [
      'access_audit_logs',
      'access_availability_blocks',
      'access_controle_section',
      'access_demandas_municipio',
      'access_ica',
      'access_integra',
      'access_monthly_availability',
      'access_solicitation_approvals',
      'access_travel',
      'create_solicitation',
      'create_solicitation_without_purchase',
      'execute_restricted_operations',
      'import_availability_blocks',
      'import_generic_spreadsheet',
      'manage_admin_registries',
      'manage_demandas_municipio',
      'manage_ica_pesos',
      'manage_internal_actions',
      'manage_lotacao_comum',
      'manage_purchases_and_materials',
      'manage_solicitacao_status',
      'publish_setor_solicitacao',
      'use_gcal',
      'view_all_availability',
      'view_compras_dashboard',
      'view_compras_pendencias',
      'view_compras_stats',
      'view_gcal_dashboard',
      'view_map_metrics',
      'view_overview_dashboard',
      'view_reports',
      'view_team_dashboard',
    ],
  },
  {
    ator: 'DAT',
    user: usuarioDeTeste({ setores: ['DAT'], aprovador: true }),
    policies: [
      'access_audit_logs',
      'access_availability_blocks',
      'access_controle_section',
      'access_monthly_availability',
      'access_solicitation_approvals',
      'access_travel',
      'create_solicitation',
      'create_solicitation_without_purchase',
      'execute_restricted_operations',
      'import_availability_blocks',
      'import_generic_spreadsheet',
      'manage_admin_registries',
      'manage_lotacao_comum',
      'manage_purchases_and_materials',
      'manage_solicitacao_status',
      'use_gcal',
      'view_all_availability',
      'view_compras_dashboard',
      'view_compras_pendencias',
      'view_compras_stats',
      'view_map_metrics',
      'view_reports',
      'view_team_dashboard',
    ],
  },
  {
    // PR 12a: vínculo EQUIPE na gerência CONTROLE (D1 de 06/10: todo o Controle aprova).
    ator: 'Controle',
    user: usuarioDeTeste({ setores: ['Controle'], aprovador: true }),
    policies: [
      'access_audit_logs',
      'access_availability_blocks',
      'access_controle_section',
      'access_monthly_availability',
      'access_solicitation_approvals',
      'access_travel',
      'import_availability_blocks',
      'import_generic_spreadsheet',
      'manage_purchases_and_materials',
      'manage_solicitacao_status',
      'use_gcal',
      'view_all_availability',
      'view_compras_pendencias',
      'view_compras_stats',
      'view_reports',
    ],
  },
  {
    ator: 'Diretoria',
    user: usuarioDeTeste({ setores: ['Diretoria'] }),
    policies: [
      'access_demandas_municipio',
      'access_integra',
      'view_compras_dashboard',
      'view_compras_pendencias',
      'view_map_metrics',
      'view_overview_dashboard',
      'view_team_dashboard',
    ],
  },
  {
    ator: 'Gerente da Superintendência',
    user: usuarioDeTeste({
      setores: ['Superintendência'],
      funcoes: ['Gerente'],
      gerencias: vinculo('GERENTE', 'Superintendência'),
      aprovador: true,
    }),
    policies: [
      'access_availability_blocks',
      'access_ica',
      'access_integra',
      'access_monthly_availability',
      'access_solicitation_approvals',
      'access_travel',
      'create_solicitation',
    ],
  },
  {
    ator: 'Gerente pedagógico (Vidas)',
    user: usuarioDeTeste({ funcoes: ['Gerente'], gerencias: vinculo('GERENTE') }),
    policies: [
      'access_availability_blocks',
      'access_monthly_availability',
      'access_travel',
      'create_solicitation',
    ],
  },
  {
    ator: 'Coordenador',
    user: usuarioDeTeste({ funcoes: ['Coordenador'], gerencias: vinculo('COORDENADOR') }),
    policies: [
      'access_availability_blocks',
      'access_monthly_availability',
      'access_travel',
      'create_solicitation',
    ],
  },
  {
    ator: 'Apoio de Coordenação',
    user: usuarioDeTeste({ funcoes: ['Apoio de Coordenação'], gerencias: vinculo('APOIO') }),
    policies: [
      'access_availability_blocks',
      'access_monthly_availability',
      'access_travel',
      'create_solicitation',
      'publish_setor_solicitacao',
    ],
  },
  {
    ator: 'Formador',
    user: usuarioDeTeste({ funcoes: ['Formador'], gerencias: vinculo('FORMADOR') }),
    policies: ['access_availability_blocks'],
  },
  {
    // PR 11: aprova pelo vínculo EQUIPE na gerência CONTROLE (pacote), não pelo par de grupos. O nome do
    // ator acompanha a persona do backend (`rbac/matrix.py`), que só muda no PR 13.
    ator: 'Assistente Administrativo Controle',
    user: usuarioDeTeste({ setores: ['Controle'], funcoes: ['Assistente Administrativo'], aprovador: true }),
    policies: [
      'access_audit_logs',
      'access_availability_blocks',
      'access_controle_section',
      'access_monthly_availability',
      'access_solicitation_approvals',
      'access_travel',
      'import_availability_blocks',
      'import_generic_spreadsheet',
      'manage_purchases_and_materials',
      'manage_solicitacao_status',
      'use_gcal',
      'view_all_availability',
      'view_compras_pendencias',
      'view_compras_stats',
      'view_reports',
    ],
  },
];

/**
 * Quem trabalha numa gerência com perfil (vínculo EQUIPE, sem grupo) recebe o pacote do perfil
 * (ADR-020) e, com ele, as policies do grupo equivalente. O `/me` não traz setor, função nem
 * vínculo de gestão (EQUIPE não entra em `gerencias`). Policies medidas no backend
 * (`test_rbac_politicas_de_tela.py::TestPersonasPorPacote`).
 */
export const PERSONAS_POR_VINCULO: readonly (Omit<AtorRbac, 'ator'> & { ator: string; equivale: NomeDoAtor })[] = [
  {
    ator: 'Ana (EQUIPE no perfil ADMIN_OPERACIONAL)',
    equivale: 'DAT',
    user: usuarioDeTeste({ aprovador: true }),
    // PR 10: o pacote final do DAT (aprova, cria, exclui, Pré-agenda). Sem `import_spreadsheet`;
    // import_generic_spreadsheet vem do run_daily_operations.
    policies: [
      'access_audit_logs',
      'access_availability_blocks',
      'access_controle_section',
      'access_monthly_availability',
      'access_solicitation_approvals',
      'access_travel',
      'create_solicitation',
      'create_solicitation_without_purchase',
      'execute_restricted_operations',
      'import_availability_blocks',
      'import_generic_spreadsheet',
      'manage_admin_registries',
      'manage_lotacao_comum',
      'manage_purchases_and_materials',
      'manage_solicitacao_status',
      'use_gcal',
      'view_all_availability',
      'view_compras_dashboard',
      'view_compras_pendencias',
      'view_compras_stats',
      'view_map_metrics',
      'view_reports',
      'view_team_dashboard',
    ],
  },
  {
    ator: 'Bruno (EQUIPE no perfil CONTROLE)',
    equivale: 'Controle',
    user: usuarioDeTeste({ aprovador: true }),
    // PR 11: o pacote CONTROLE aprova (approve_solicitation → access_solicitation_approvals).
    policies: [
      'access_audit_logs',
      'access_availability_blocks',
      'access_controle_section',
      'access_monthly_availability',
      'access_solicitation_approvals',
      'access_travel',
      'import_availability_blocks',
      'import_generic_spreadsheet',
      'manage_purchases_and_materials',
      'manage_solicitacao_status',
      'use_gcal',
      'view_all_availability',
      'view_compras_pendencias',
      'view_compras_stats',
      'view_reports',
    ],
  },
];

export function atorRbac(nome: NomeDoAtor): AtorRbac {
  const encontrado = ATORES_RBAC.find((a) => a.ator === nome);
  if (!encontrado) throw new Error(`Ator desconhecido: ${nome}`);
  return encontrado;
}
