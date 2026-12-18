"""Eventos sem projeto (17/12/2026): só esquema, nada muda enquanto ninguém criar o tipo nem ligar a capacidade.

- `TipoEvento.exige_projeto` (padrão True, `db_default=True`): todo tipo de hoje continua exigindo projeto.
- `Solicitacao.gerencia` (nulo, PROTECT): o setor do evento sem projeto; o evento legado e o evento com projeto ficam
  com ele vazio.
- CHECK `gerencia IS NULL OR projeto IS NULL`: o evento legado (com projeto, ou sem os dois) passa.

Numeração: a main termina na 0147 (as 0146 e 0147 são da API de Relacionamento, #2401, já na main); esta migração
depende dela. Quem entrar na main antes desta PR obriga a renumerar: a dependência aponta para a nova folha (senão o
Django acusa duas folhas).
"""

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("core", "0147_seed_create_demanda_municipio_capability"),
    ]

    operations = [
        migrations.AddField(
            model_name="solicitacao",
            name="gerencia",
            field=models.ForeignKey(
                blank=True,
                editable=False,
                help_text="Setor do evento sem projeto (tipo com exige_projeto desmarcado): o setor de quem criou. Só existe com o projeto vazio; o evento com projeto (e o legado) tem o setor no projeto.",
                null=True,
                on_delete=django.db.models.deletion.PROTECT,
                related_name="eventos_sem_projeto",
                to="core.gerencia",
            ),
        ),
        migrations.AddField(
            model_name="tipoevento",
            name="exige_projeto",
            field=models.BooleanField(
                db_default=True,
                default=True,
                help_text="Desmarcado: o evento deste tipo não leva projeto (visita, reunião) e é do setor de quem criou. Só quem tem a capacidade de criar evento sem projeto cria. Presencial, Online e Workshop sempre levam projeto. Só muda em tipo sem evento.",
            ),
        ),
        migrations.AddConstraint(
            model_name="solicitacao",
            constraint=models.CheckConstraint(
                condition=models.Q(("gerencia__isnull", True), ("projeto__isnull", True), _connector="OR"),
                name="solicitacao_gerencia_so_sem_projeto",
            ),
        ),
    ]
