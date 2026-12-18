"""
Seed idempotente de permissoes funcionais (RBAC configuravel).
"""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false
from __future__ import annotations

from dataclasses import dataclass

from django.contrib.auth.models import Group
from django.db import transaction

from apps.core.constants import FUNCAO_GROUPS, SETOR_GROUPS
from apps.core.models import PermissaoFuncional

# União canônica de todos os grupos RBAC base (setor + função). SSOT em
# apps.core.constants. Mesma lista usada pelo command dev_tools `seed_rbac`.
BASE_GROUP_NAMES: tuple[str, ...] = tuple(SETOR_GROUPS + [f for f in FUNCAO_GROUPS if f not in SETOR_GROUPS])


def ensure_base_groups() -> int:
    """
    Garante a existência de TODOS os grupos RBAC base (setor + função).

    Idempotente. Necessário em ambientes sem as migrations de seed RunPython
    (ex.: `pytest --no-migrations`), onde nenhuma migration cria os grupos.
    `seed_functional_permissions(assign_default_groups=True)` só cria os grupos
    que têm capability atribuída (3 dos 18 desde o PR 10, migration 0126: DAT,
    Diretoria e Controle); este helper cobre os demais (outros setores e as funções). Retorna a
    quantidade de grupos criados nesta chamada.
    """
    created = 0
    for name in BASE_GROUP_NAMES:
        _, was_created = Group.objects.get_or_create(name=name)
        if was_created:
            created += 1
    return created


@dataclass(frozen=True)
class FunctionalPermissionSeed:
    codename: str
    label: str
    description: str
    category: str
    group_names: tuple[str, ...]


# Seed canônico pós-Issue 1.4 (Epic 1 RBAC Access Policy Realignment, 2026-04-24).
# Codenames em `verb_noun` inglês conforme convenção NIST/Django/GitLab.
# Labels e descriptions capability-oriented (sem nome de setor).
# Atribuições alinhadas à intent confirmada pelo stakeholder:
#   - DAT: módulo administrativo (cadastros, importação, compras DAT)
#   - Controle: operações diárias (controle, pre-agenda, gestão availability)
#   - Diretoria: dashboards executivos
#   - Superintendência: nenhuma capacidade desde o PR 10 (migration 0126). A aprovação vem do vínculo
#     GERENTE na gerência aprovadora; `approve_solicitation` e `execute_restricted_operations` vêm do
#     pacote ADMIN_OPERACIONAL (`rbac_pacotes.PACOTE`)
#   - Funções: nenhuma capacidade desde o PR 8 (15/10/2026). Criar, editar e publicar vêm do
#     papel vigente na gerência (`rbac_pacotes.DIREITOS_PAPEL`), não do grupo de função.
# Ver v2/docs/RBAC_NAMING.md §1, §2 e §3.4 para regras vigentes.
#
# D4 do ADR-020 (PR A da arquitetura de permissões, 14/10/2026): `group_names` é A matriz
# Grupo × Capability. Ela é igual à de produção (medida em 02/10/2026: DAT com
# `view_map_metrics`; Assistente Administrativo com compras, pré-agenda e rotinas) e muda só por PR,
# junto com a migration de dados que aplica a mudança em produção (`# noqa: RBAC-migration-allowed`;
# a do PR A é a 0121, que grava estes quatro pares num banco montado só por `migrate`; a do PR 8 é a
# 0125, que tira as capacidades dos grupos de função e apaga `approve_solicitation_batch`; a do PR 10
# é a 0126, que tira `import_spreadsheet` do DAT e as duas capacidades da Superintendência).
# `rbac_diff --auditar` sai com exit 1 quando o banco difere daqui.
FUNCTIONAL_PERMISSIONS_SEED: tuple[FunctionalPermissionSeed, ...] = (
    FunctionalPermissionSeed(
        codename="approve_solicitation",
        label="Aprovar solicitações",
        description="Aprovar ou reprovar solicitações pendentes.",
        category="solicitacao",
        # PR 10: nenhum grupo (migration 0126). Vem do pacote ADMIN_OPERACIONAL (base 5 da aprovação);
        # um grupo com ela daria aprovação global a quem fosse posto nele.
        group_names=(),
    ),
    FunctionalPermissionSeed(
        codename="execute_restricted_operations",
        label="Executar operações restritas",
        description="Operações destrutivas (exclusões críticas).",
        category="solicitacao",
        group_names=(),
    ),
    FunctionalPermissionSeed(
        codename="create_solicitation",
        label="Criar solicitações de evento",
        description="Submeter novas solicitações ao fluxo de aprovação.",
        category="solicitacao",
        group_names=(),
    ),
    FunctionalPermissionSeed(
        codename="import_spreadsheet",
        label="Importar planilhas e dados",
        description="Carregar dados em massa via CSV/XLSX.",
        category="importacao",
        group_names=(),
    ),
    FunctionalPermissionSeed(
        codename="manage_admin_registries",
        label="Administrar cadastros",
        description="Gerenciar cadastros e configurações administrativas.",
        category="cadastros_administrativos",
        group_names=("DAT",),
    ),
    FunctionalPermissionSeed(
        codename="view_compras_dashboard",
        label="Visualizar dashboard de compras",
        description="Acesso ao painel de indicadores de compras.",
        category="dashboard",
        group_names=("Diretoria",),
    ),
    FunctionalPermissionSeed(
        codename="manage_purchases_and_materials",
        label="Administrar compras e materiais",
        description="Operações administrativas restritas sobre compras e materiais.",
        category="cadastros_administrativos",
        group_names=("DAT", "Controle"),
    ),
    FunctionalPermissionSeed(
        codename="operate_preagenda",
        label="Operar pré-agenda e relatórios",
        description="Pré-agenda, relatórios gerenciais e publicações operacionais.",
        category="operacao",
        group_names=("Controle",),
    ),
    FunctionalPermissionSeed(
        codename="run_daily_operations",
        label="Executar rotinas operacionais",
        description="Imports, workflow diário e conferências.",
        category="operacao",
        group_names=("Controle",),
    ),
    FunctionalPermissionSeed(
        codename="supervise_operations",
        label="Exercer supervisão gerencial",
        description="Atuação gerencial e supervisão de equipe.",
        category="supervisao",
        group_names=("Diretoria",),
    ),
    FunctionalPermissionSeed(
        codename="view_overview_dashboard",
        label="Visualizar dashboard geral",
        description="Painel executivo de visão geral.",
        category="dashboard",
        group_names=("Diretoria",),
    ),
    FunctionalPermissionSeed(
        codename="view_map_metrics",
        label="Visualizar métricas geográficas",
        description="Dashboards com distribuição por região.",
        category="dashboard",
        group_names=("Diretoria", "DAT"),
    ),
    FunctionalPermissionSeed(
        codename="edit_solicitation_as_owner_or_privileged",
        label="Editar solicitações próprias ou privilegiadas",
        description="Editar solicitações que você criou ou com privilégio.",
        category="solicitacao",
        group_names=(),
    ),
    FunctionalPermissionSeed(
        codename="manage_internal_actions",
        label="Administrar ações internas",
        description=(
            "CRUD de templates de ações, ciclos, instâncias e notificações "
            "internas. Feature em desenvolvimento — capability sem grupos e "
            "fora de todo pacote de perfil (apenas superuser bypassa por ora). "
            "Liberar = PR que põe a capacidade no pacote de um perfil (D4 do ADR-020)."
        ),
        category="cadastros_administrativos",
        group_names=(),
    ),
    FunctionalPermissionSeed(
        codename="view_all_availability",
        label="Visualizar todas as disponibilidades",
        description=(
            "Acesso transversal à grade mensal completa e bloqueios de qualquer "
            "usuário, sem restrição por escopo. Atribuída apenas a papéis com "
            "alcance organizacional amplo (operação cross-setor e suporte/"
            "validação cross-setor). Papéis restritos caem em verificação de "
            "escopo por vínculo via EquipeGerencia (autorização por dado, não "
            "por feature)."
        ),
        category="operacao",
        group_names=("Controle", "DAT"),
    ),
    FunctionalPermissionSeed(
        codename="publish_setor_solicitacao",
        label="Publicar eventos do setor na agenda",
        description=(
            "Publicar/prever/resincronizar/cancelar no Google Calendar os eventos "
            "APROVADOS do próprio setor (qualquer criador), escopado por vínculo "
            "EquipeGerencia. NÃO concede edição/exclusão de eventos de terceiros "
            "(a checagem de objeto continua em `user_can_access_solicitacao`) nem "
            "acesso aos endpoints GCal em lote (`use_gcal`). #1656 Feature 2."
        ),
        category="solicitacao",
        group_names=(),
    ),
    # Regra da compra (14/10/2026): isenção checada em `compra_elegibilidade`. Sem grupo; o PR 10 a pôs
    # no pacote ADMIN_OPERACIONAL (migration 0123 só cria a capacidade).
    FunctionalPermissionSeed(
        codename="create_solicitation_without_purchase",
        label="Criar solicitações sem compra",
        description=(
            "Criar e editar evento em município e projeto sem compra que os libere (isenção da regra da "
            "compra). Sem grupo: vem do pacote do perfil administrador operacional e do superusuário."
        ),
        category="solicitacao",
        group_names=(),
    ),
    # Integra (decisão do dono de 24/11/2026, Q9): o protótipo das ferramentas do gestor pedagógico.
    # Vem dos pacotes DIRETORIA e SPE (`rbac_pacotes.PACOTE`; a SPE não tem grupo); o grupo Diretoria do seed
    # acompanha o pacote DIRETORIA (`test_pacote_contido_no_grupo_do_seed`) e só conta no modo "uniao". A gerente da
    # Superintendência entra pelo vínculo, na policy composta `access_integra`, não por esta capacidade.
    FunctionalPermissionSeed(
        codename="access_integra",
        label="Visualizar a Integra",
        description=(
            "Abrir a Integra, a página das ferramentas do gestor pedagógico (ICA, Semáforo e DFF). No "
            "protótipo os dados são simulados na tela e nada é gravado no banco."
        ),
        category="dashboard",
        group_names=("Diretoria",),
    ),
    # Relacionamento (16/12/2026; migration 0147): sem grupo e fora de todo pacote. O superusuário a liga à
    # função de uma gerência na tela Funções; a Diretoria só lê, pela policy composta
    # `access_demandas_municipio`.
    FunctionalPermissionSeed(
        codename="create_demanda_municipio",
        label="Gerenciar demandas dos municípios",
        description=(
            "Registrar, corrigir e encaminhar as demandas que chegam dos municípios e manter as categorias de "
            "demanda. Sem grupo e fora dos pacotes: é ligada a uma função na tela Funções."
        ),
        category="operacao",
        group_names=(),
    ),
    # Eventos sem projeto (17/12/2026; migration 0149): sem grupo e fora de todo pacote e de todo direito de papel.
    # O superusuário a liga à função de um setor na tela Funções. É capacidade de EVENTO (`CAPACIDADES_DE_EVENTO`).
    FunctionalPermissionSeed(
        codename="create_solicitation_without_project",
        label="Criar evento sem projeto",
        description=(
            "Criar evento de tipo que não leva projeto (visita, reunião), do setor de quem cria, já aprovado e sem "
            "formadores. Sem grupo e fora dos pacotes: é ligada a uma função na tela Funções."
        ),
        category="solicitacao",
        group_names=(),
    ),
)


def _validate_seed() -> None:
    # Epic 4.3 (2026-04-24): dual-write terminado, apenas os 15 `verb_noun`.
    # Onda 1 C3 (2026-04-27): +1 capability `manage_internal_actions` (zero
    # grupos atribuídos por seed; só superuser bypassa). Total: 16.
    # #1656 Feature 2: +1 capability `publish_setor_solicitacao` (Apoio de
    # Coordenação). Total: 17.
    # Regra da compra (14/10/2026): +1 `create_solicitation_without_purchase` (0 grupos). Total: 18.
    # PR 8 (15/10/2026): -1 `approve_solicitation_batch` (migration 0125). Total: 17.
    # Integra (24/11/2026): +1 `access_integra` (migration 0140). Total: 18.
    # Relacionamento (16/12/2026): +1 `create_demanda_municipio` (migration 0147). Total: 19.
    # Eventos sem projeto (17/12/2026): +1 `create_solicitation_without_project` (migration 0149). Total: 20.
    if len(FUNCTIONAL_PERMISSIONS_SEED) != 20:
        raise ValueError("Seed de permissoes funcionais deve conter exatamente 20 itens.")

    seen: set[str] = set()
    for item in FUNCTIONAL_PERMISSIONS_SEED:
        if item.codename in seen:
            raise ValueError(f"Codename duplicado no seed: {item.codename}")
        seen.add(item.codename)


def seed_functional_permissions(
    *,
    verbose: bool = False,
    assign_default_groups: bool = False,
) -> dict[str, int]:
    """
    Aplica seed idempotente de permissoes funcionais.

    Por padrão, não atribui permissões a grupos automaticamente.
    Para cenários de teste/migração legada, use assign_default_groups=True.
    """

    _validate_seed()

    stats = {
        "groups_created": 0,
        "permissions_created": 0,
        "permissions_updated": 0,
        "permissions_unlinked": 0,
    }

    with transaction.atomic():
        groups_by_name: dict[str, Group] = {}
        if assign_default_groups:
            for item in FUNCTIONAL_PERMISSIONS_SEED:
                for group_name in item.group_names:
                    if group_name in groups_by_name:
                        continue
                    group, created = Group.objects.get_or_create(name=group_name)
                    groups_by_name[group_name] = group
                    if created:
                        stats["groups_created"] += 1

        for item in FUNCTIONAL_PERMISSIONS_SEED:
            perm, created = PermissaoFuncional.objects.update_or_create(
                codename=item.codename,
                defaults={
                    "label": item.label,
                    "description": item.description,
                    "category": item.category,
                    "is_system": True,
                },
            )
            if created:
                stats["permissions_created"] += 1
            else:
                stats["permissions_updated"] += 1

            if assign_default_groups:
                perm.groups.set([groups_by_name[name] for name in item.group_names])
            else:
                if perm.groups.exists():
                    stats["permissions_unlinked"] += 1
                perm.groups.clear()

            if verbose:
                if assign_default_groups:
                    print(f"[seed_functional_permissions] {item.codename}: {item.group_names}")
                else:
                    print(f"[seed_functional_permissions] {item.codename}: sem vinculo automatico")

    return stats


def functional_permissions_codenames() -> tuple[str, ...]:
    return tuple(item.codename for item in FUNCTIONAL_PERMISSIONS_SEED)


def functional_permissions_seed_snapshot() -> tuple[tuple[str, tuple[str, ...]], ...]:
    """
    Snapshot estavel para uso em testes.
    """

    return tuple((item.codename, item.group_names) for item in FUNCTIONAL_PERMISSIONS_SEED)
