"""LIB-64 PR 2 (decisão do dono de 23/11 e 30/11/2026): as funções de cada setor viram dado, de 0 a 0.

Para toda gerência (inclusive as inativas), grava as 5 funções padrão com as capacidades que a conta de hoje dá
e a versão 1 (`origem="migracao"`). As capacidades vêm de uma cópia LITERAL de `PACOTE` (só EQUIPE e GERENTE) e
de `DIREITOS_PAPEL` (`services/rbac_pacotes.py`, main `0a0b127a`), inclusive o perfil SPE e o `access_integra`
da DIRETORIA. `test_funcoes_setor_migracao.py` trava a cópia igual às constantes até o PR 5.

Capacidade ausente no banco com gerência a carregar é erro: a migração não pula calada (a função nasceria com
menos poder). Idempotente: gerência que já tem função fica como está. Reverse: apaga funções e versões (o
esquema da 0142 continua).

O formato da versão é o de `services/funcoes_setor.estado_canonico` (o teste compara os dois).
"""

from __future__ import annotations

from django.db import migrations

_EVENTO = frozenset({"create_solicitation", "edit_solicitation_as_owner_or_privileged"})
PACOTE_CONGELADO: dict[str, frozenset[str]] = {
    "PADRAO": frozenset(),
    "ADMIN_OPERACIONAL": frozenset(
        {
            "manage_admin_registries",
            "manage_purchases_and_materials",
            "view_all_availability",
            "view_map_metrics",
            "create_solicitation",
            "edit_solicitation_as_owner_or_privileged",
            "approve_solicitation",
            "execute_restricted_operations",
            "operate_preagenda",
            "run_daily_operations",
            "create_solicitation_without_purchase",
        }
    ),
    "CONTROLE": frozenset(
        {
            "approve_solicitation",
            "manage_purchases_and_materials",
            "operate_preagenda",
            "run_daily_operations",
            "view_all_availability",
        }
    ),
    "APROVACAO": frozenset(),
    "DIRETORIA": frozenset(
        {
            "access_integra",
            "supervise_operations",
            "view_compras_dashboard",
            "view_map_metrics",
            "view_overview_dashboard",
        }
    ),
    "SPE": frozenset({"access_integra"}),
}
PAPEIS_COM_PACOTE_CONGELADO = frozenset({"EQUIPE", "GERENTE"})
DIREITOS_PAPEL_CONGELADO: dict[str, frozenset[str]] = {
    "FORMADOR": frozenset(),
    "EQUIPE": frozenset(),
    "COORDENADOR": _EVENTO,
    "GERENTE": _EVENTO,
    "APOIO": _EVENTO | {"publish_setor_solicitacao"},
}
TIPOS = (
    ("GERENTE", "Gerente"),
    ("COORDENADOR", "Coordenador"),
    ("APOIO", "Apoio de Coordenação"),
    ("FORMADOR", "Formador"),
    ("EQUIPE", "Equipe administrativa"),
)
MOTIVO = "LIB-64 PR 2: carga congelada das funções padrão (pacote do perfil + direitos do papel), de 0 a 0"


def _capacidades(perfil: str, papel: str) -> frozenset[str]:
    pacote = PACOTE_CONGELADO.get(perfil, frozenset()) if papel in PAPEIS_COM_PACOTE_CONGELADO else frozenset()
    return pacote | DIREITOS_PAPEL_CONGELADO[papel]


def forwards(apps, schema_editor):
    Gerencia = apps.get_model("core", "Gerencia")
    FuncaoSetor = apps.get_model("core", "FuncaoSetor")
    FuncoesSetorVersao = apps.get_model("core", "FuncoesSetorVersao")
    PermissaoFuncional = apps.get_model("core", "PermissaoFuncional")

    gerencias = [g for g in Gerencia.objects.order_by("pk") if not FuncaoSetor.objects.filter(gerencia=g).exists()]
    if not gerencias:
        return
    precisa = {c for g in gerencias for papel, _ in TIPOS for c in _capacidades(g.perfil, papel)}
    perms = {p.codename: p for p in PermissaoFuncional.objects.filter(codename__in=precisa)}
    faltam = precisa - set(perms)
    if faltam:
        raise RuntimeError(f"0143: capacidade(s) ausente(s) no banco: {sorted(faltam)}")

    for g in gerencias:
        estado = []
        for ordem, (papel, nome) in enumerate(TIPOS):
            codenames = sorted(_capacidades(g.perfil, papel))
            funcao = FuncaoSetor.objects.create(
                gerencia=g, nome=nome, papel_base=papel, padrao=True, ativa=True, ordem=ordem
            )
            funcao.capacidades.set([perms[c] for c in codenames])  # noqa: RBAC-migration-allowed
            estado.append(
                {
                    "nome": nome,
                    "papel_base": papel,
                    "padrao": True,
                    "ativa": True,
                    "ordem": ordem,
                    "capacidades": codenames,
                }
            )
        FuncoesSetorVersao.objects.create(
            gerencia=g, numero=1, estado={"funcoes": estado}, origem="migracao", motivo=MOTIVO
        )


def backwards(apps, schema_editor):
    apps.get_model("core", "FuncoesSetorVersao").objects.all().delete()
    apps.get_model("core", "FuncaoSetor").objects.all().delete()


class Migration(migrations.Migration):
    dependencies = [("core", "0142_funcao_setor")]
    operations = [migrations.RunPython(forwards, backwards)]
