"""Eventos sem projeto (17/12/2026): capacidade `create_solicitation_without_project`.

Nasce SEM grupo e fora de todo pacote de perfil e de todo direito de papel (`rbac_pacotes` está congelado): quem a liga
à função de um setor é o superusuário, na tela Funções, depois do deploy e depois das telas. Até lá só o superusuário
cria evento sem projeto. É capacidade de evento (`CAPACIDADES_DE_EVENTO`): não é poder administrativo. Ver
`docs/specs/backend/evento-sem-projeto.spec.md`.

Idempotente: `update_or_create`. Reverse: apaga a capacidade (e, com ela, a marca nas funções que a tiverem).
"""

from __future__ import annotations

from django.db import migrations

CODENAME = "create_solicitation_without_project"
LABEL = "Criar evento sem projeto"
DESCRIPTION = (
    "Criar evento de tipo que não leva projeto (visita, reunião), do setor de quem cria, já aprovado e sem formadores. "
    "Sem grupo e fora dos pacotes: é ligada a uma função na tela Funções."
)
CATEGORY = "solicitacao"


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
    dependencies = [("core", "0149_evento_sem_projeto")]
    operations = [migrations.RunPython(forwards, backwards)]
