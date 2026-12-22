/**
 * Tests: useCapabilities + computeCapabilities (Issue #1269, RBAC 3.1).
 *
 * `useCapabilities` responde "o que o usuário pode fazer", derivado
 * EXCLUSIVAMENTE de `policies` (subset das PUBLIC_POLICY_KEYS do backend). Sem
 * fallback legacy, sem organograma. É a fonte de verdade de autorização no
 * frontend (o backend continua autoritativo).
 */
import { describe, test, expect } from 'vitest';
import { computeCapabilities } from '../useCapabilities';

describe('computeCapabilities — can() genérico', () => {
  test('policies vazias → can(qualquer) é false', () => {
    const caps = computeCapabilities([]);
    expect(caps.can('access_solicitation_approvals')).toBe(false);
    expect(caps.can('create_solicitation')).toBe(false);
  });

  test('policy presente → can(policy) true; ausente → false', () => {
    const caps = computeCapabilities(['use_gcal']);
    expect(caps.can('use_gcal')).toBe(true);
    expect(caps.can('view_reports')).toBe(false);
  });

  test('policies expostas via .policies', () => {
    expect(computeCapabilities(['use_gcal']).policies).toEqual(['use_gcal']);
  });
});

describe('computeCapabilities — flags nomeadas por ator', () => {
  test('anônimo (sem policies) → todas as capabilities false', () => {
    const caps = computeCapabilities([]);
    expect(caps.canAccessApprovals).toBe(false);
    expect(caps.canCreateSolicitation).toBe(false);
    expect(caps.canManageInternalActions).toBe(false);
    expect(caps.canViewOverviewDashboard).toBe(false);
    expect(caps.canViewComprasDashboard).toBe(false);
    expect(caps.canUseGcal).toBe(false);
  });

  test('Apoio de Coordenação → canPublishSetorSolicitacao, sem canUseGcal', () => {
    // Publica os eventos aprovados do PRÓPRIO setor (#1656); não opera a Pré-agenda.
    const caps = computeCapabilities(['create_solicitation', 'publish_setor_solicitacao']);
    expect(caps.canPublishSetorSolicitacao).toBe(true);
    expect(caps.canUseGcal).toBe(false);
  });

  test('cada uma das 32 flags reflete exatamente sua policy', () => {
    const CASES: ReadonlyArray<readonly [keyof ReturnType<typeof computeCapabilities>, string]> = [
      ['canAccessAuditLogs', 'access_audit_logs'],
      ['canAccessApprovals', 'access_solicitation_approvals'],
      ['canCreateSolicitation', 'create_solicitation'],
      ['canManageSolicitacaoStatus', 'manage_solicitacao_status'],
      ['canViewComprasDashboard', 'view_compras_dashboard'],
      ['canViewComprasPendencias', 'view_compras_pendencias'],
      ['canViewComprasStats', 'view_compras_stats'],
      ['canViewOverviewDashboard', 'view_overview_dashboard'],
      ['canViewMapMetrics', 'view_map_metrics'],
      ['canViewReports', 'view_reports'],
      ['canUseGcal', 'use_gcal'],
      ['canViewAllAvailability', 'view_all_availability'],
      ['canImportAvailabilityBlocks', 'import_availability_blocks'],
      ['canImportGenericSpreadsheet', 'import_generic_spreadsheet'],
      ['canManageAdminRegistries', 'manage_admin_registries'],
      ['canManageInternalActions', 'manage_internal_actions'],
      ['canManagePurchasesAndMaterials', 'manage_purchases_and_materials'],
      ['canAccessControleSection', 'access_controle_section'],
      ['canViewTeamDashboard', 'view_team_dashboard'],
      ['canViewGcalDashboard', 'view_gcal_dashboard'],
      ['canPublishSetorSolicitacao', 'publish_setor_solicitacao'],
      ['canAccessMonthlyAvailability', 'access_monthly_availability'],
      ['canAccessAvailabilityBlocks', 'access_availability_blocks'],
      ['canAccessTravel', 'access_travel'],
      ['canExecuteRestrictedOperations', 'execute_restricted_operations'],
      ['canCreateSolicitationWithoutPurchase', 'create_solicitation_without_purchase'],
      // Evento sem projeto (17/12/2026).
      ['canCreateSolicitationWithoutProject', 'create_solicitation_without_project'],
      ['canManageLotacaoComum', 'manage_lotacao_comum'],
      ['canAccessIntegra', 'access_integra'],
      // ICA da Integra (03/12/2026).
      ['canAccessIca', 'access_ica'],
      ['canManageIcaPesos', 'manage_ica_pesos'],
      // Relacionamento (16/12/2026).
      ['canAccessDemandasMunicipio', 'access_demandas_municipio'],
      ['canManageDemandasMunicipio', 'manage_demandas_municipio'],
    ];
    // Uma flag por PUBLIC_POLICY_KEY do backend (test_rbac_policies_contract.py: 33 chaves).
    expect(CASES).toHaveLength(33);
    const flags = Object.keys(computeCapabilities([])).filter((k) => k.startsWith('can') && k !== 'can');
    expect(flags.sort()).toEqual(CASES.map(([flag]) => String(flag)).sort());
    for (const [flag, policy] of CASES) {
      const caps = computeCapabilities([policy]);
      expect(caps[flag], `${String(flag)} deve refletir ${policy}`).toBe(true);
    }
  });
});
