/**
 * User-related TypeScript types for AS v2 Frontend
 *
 * Maps to backend serializers:
 * - UserSlimSerializer
 * - UsuarioOptionSerializer
 * - UsuarioAdminSerializer
 */

import type { ID } from './common';

/**
 * Slim user representation (UserSlimSerializer)
 * Used in nested serializers
 */
export interface UserSlim {
  id: ID;
  username: string;
  first_name: string;
  last_name: string;
  // S5: null quando é o e-mail de reserva `<cpf>@placeholder.local` ou leva CPF.
  email: string | null;
}

/**
 * User option for dropdowns (UsuarioOptionSerializer)
 * SEC-ENUM-01: email removed from backend serializer
 */
export interface UsuarioOption {
  id: ID;
  first_name: string;
  last_name: string;
}

/**
 * Gerência em que o usuário tem vínculo EquipeGerencia vigente (`/api/me/.gerencias`).
 * Só gerências ativas; dois papéis na mesma gerência viram um item.
 */
export interface GerenciaVinculo {
  id: ID;
  rotulo: string;
  papeis: string[];
}

/**
 * Full user data from /api/me/ endpoint
 */
export interface CurrentUser {
  id: ID;
  username: string;
  email: string;
  first_name: string;
  last_name: string;
  name: string;
  /** LGPD art. 18-II: dados de cadastro do próprio titular (backend sempre envia). */
  cpf?: string;
  telefone?: string;
  cargo?: string;
  groups: string[];
  setores: string[];
  funcoes: string[];
  /** Vínculos vigentes (EquipeGerencia). Fora do guard: payload antigo sem o campo não derruba o login. */
  gerencias: GerenciaVinculo[];
  /**
   * Só exibição (Perfil): rótulos das gerências de todos os vínculos vigentes, EQUIPE inclusa (DAT,
   * Controle). Não é escopo: para isso é `gerencias`. Fora do guard: payload antigo sem o campo vale [].
   */
  setores_da_lotacao?: string[];
  /**
   * Os setores em que a pessoa pode criar evento sem projeto: vínculos vigentes (Equipe inclusa) em gerência ativa
   * (`id` da gerência e o rótulo para mostrar). Fora do guard: payload antigo sem o campo vale [].
   */
  lotacoes?: Array<{ id: ID; rotulo: string }>;
  is_superuser: boolean;
  is_superintendencia: boolean;
  can_approve_super: boolean;
  permissions: string[];
  /**
   * A senha em uso foi definida por outra pessoa: o servidor só aceita a troca de senha.
   * Fora do guard: payload antigo sem o campo não derruba o login (a tela testa `=== true`).
   */
  deve_trocar_senha?: boolean;
  /**
   * F1: a senha foi redefinida por outra pessoa (rótulo de quem redefiniu + data dd/mm/aaaa).
   * Mostrado na troca obrigatória; some quando a pessoa define a própria senha. Fora do guard.
   */
  aviso_senha_redefinida?: AvisoSenhaRedefinida | null;
  /**
   * F1: redefinições da senha por outra pessoa nos últimos 30 dias, da mais nova (lidas do AuditLog).
   * Não somem com a troca de senha: quem toma a conta apaga o aviso, não o histórico. Fora do guard.
   */
  redefinicoes_senha?: AvisoSenhaRedefinida[];
}

/** F1 (scan de segurança 16/10/2026): quem redefiniu a senha e quando. */
export interface AvisoSenhaRedefinida {
  por: string;
  em: string;
}

/**
 * Runtime guard for /api/me/ payload.
 * Keeps frontend authentication bootstrap aligned with backend contract.
 */
export function isCurrentUserPayload(value: unknown): value is CurrentUser {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const payload = value as Record<string, unknown>;
  const isStringArray = (field: unknown): field is string[] =>
    Array.isArray(field) && field.every((item) => typeof item === 'string');

  return (
    typeof payload['id'] === 'number'
    && typeof payload['username'] === 'string'
    && typeof payload['email'] === 'string'
    && typeof payload['first_name'] === 'string'
    && typeof payload['last_name'] === 'string'
    && typeof payload['name'] === 'string'
    && isStringArray(payload['groups'])
    && isStringArray(payload['setores'])
    && isStringArray(payload['funcoes'])
    && typeof payload['is_superuser'] === 'boolean'
    && typeof payload['is_superintendencia'] === 'boolean'
    && typeof payload['can_approve_super'] === 'boolean'
    && isStringArray(payload['permissions'])
  );
}

/**
 * Asserts that payload matches /api/me/ minimal contract.
 */
export function assertCurrentUserPayload(value: unknown): CurrentUser {
  if (!isCurrentUserPayload(value)) {
    throw new Error('Invalid /api/me payload shape');
  }

  return value;
}

/**
 * Auth check response
 */
export interface AuthCheckResponse {
  authenticated: boolean;
  user: CurrentUser | null;
}

/**
 * Login request payload
 */
export interface LoginRequest {
  username: string;
  password: string;
}

/**
 * Login response (success)
 */
export interface LoginResponse {
  detail: string;
  user: CurrentUser;
}

/**
 * Group representation
 */
export interface Group {
  id: ID;
  name: string;
  group_type?: 'setor' | 'funcao' | null;
}
