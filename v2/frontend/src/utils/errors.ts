/**
 * Error utilities for consistent error handling across the frontend.
 */

import type { FormInstance } from 'antd';

/**
 * Extract HTTP status code from various error shapes (fetch, custom).
 */
export function getErrorStatus(error: unknown): number | undefined {
  if (typeof error === 'object' && error !== null) {
    const err = error as Record<string, unknown>;
    if (typeof err['status'] === 'number') return err['status'];
    if (typeof err['response'] === 'object' && err['response'] !== null) {
      const resp = err['response'] as Record<string, unknown>;
      if (typeof resp['status'] === 'number') return resp['status'];
    }
  }
  return undefined;
}

/**
 * Check if an error is an authentication/authorization error (401 or 403).
 */
export function isAuthError(error: unknown): boolean {
  const status = getErrorStatus(error);
  return status === 401 || status === 403;
}

/**
 * #2071: texto do erro de API para o usuário. A validação do backend chega como
 * `{detail: "Erro de validação.", errors: {campo: [...]}}`; o motivo está em `errors`.
 */
export function mensagemDoErro(error: unknown): string {
  const err = error as Error & { response?: { data?: { errors?: Record<string, unknown> } } };
  const errors = err.response?.data?.errors;
  if (errors && typeof errors === 'object') {
    const textos = Object.values(errors).flatMap((v) => (Array.isArray(v) ? v.map(String) : [String(v)]));
    if (textos.length > 0) return textos.join(' ');
  }
  return err.message;
}

/**
 * C2: os erros de validação do backend (`errors: {campo: [...]}`) no formato do `form.setFields`,
 * para a mensagem aparecer no campo a corrigir (ex.: código repetido), e não só num toast.
 */
export function errosDosCampos<Valores>(error: unknown): Parameters<FormInstance<Valores>['setFields']>[0] {
  const errors = (error as { response?: { data?: { errors?: unknown } } }).response?.data?.errors;
  if (!errors || typeof errors !== 'object') return [];
  // O nome vem do backend: um campo que o formulário não tem só não aparece.
  return Object.entries(errors).map(([name, v]) => ({
    name: name as Parameters<FormInstance<Valores>['setFields']>[0][number]['name'],
    errors: Array.isArray(v) ? v.map(String) : [String(v)],
  }));
}
