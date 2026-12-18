"""Relacionamento (decisão de 16/12/2026): capability `create_demanda_municipio`.

Nasce SEM grupo e fora de todo pacote de perfil (`rbac_pacotes.PACOTE` está congelado): quem a liga à pessoa é o
superusuário, na tela Funções, depois do deploy. Até lá só o superusuário registra demanda. Ver
`docs/specs/backend/relacionamento.spec.md`.

Idempotente: `update_or_create`. Reverse: apaga a capacidade (e, com ela, a marca nas funções que a tiverem).
"""

from __future__ import annotations

from django.db import migrations

CODENAME = "create_demanda_municipio"
LABEL = "Gerenciar demandas dos municípios"
DESCRIPTION = (
    "Registrar, corrigir e encaminhar as demandas que chegam dos municípios e manter as categorias de demanda. "
    "Sem grupo e fora dos pacotes: é ligada a uma função na tela Funções."
)
CATEGORY = "operacao"


def forwards(apps, schema_editor):
    PermissaoFuncional = apps.get_model("core", "PermissaoFuncional")
    PermissaoFuncional.objects.update_or_create(
        codename=CODENAME,
        defaults={"label": LABEL, "description": DESCRIPTION, "category": CATEGORY, "is_system": True},
    )


def backwards(apps, schema_editor):
    PermissaoFuncional = apps.get_model("core", "PermissaoFuncional")
    PermissaoFuncional.objects.filter(codename=CODENAME).delete()


class Migration(migrations.Migration):
    dependencies = [("core", "0146_relacionamento")]
    operations = [migrations.RunPython(forwards, backwards)]
