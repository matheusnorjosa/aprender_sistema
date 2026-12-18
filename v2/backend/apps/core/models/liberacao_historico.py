"""
AS v2 — Liberação do histórico (virada de ano, PR 1).

O que o DAT liberou para o Controle LER depois que um ano vira histórico: um mês (`mes` de 1 a 12) ou o ano inteiro
(`mes` nulo, que inclui os dados que só têm "ano"). Só leitura e só para o Controle: a liberação não tem
destinatário na tabela. Retirar não apaga: a linha vira registro (quem, quando e por quê), e a mesma janela pode ser
liberada de novo. A janela (ano e mês) não muda depois de criada. Spec: `docs/specs/backend/virada-de-ano.spec.md`.
Type-checked with Pyright (strict mode).
"""

# pyright: reportUnknownMemberType=false, reportUnknownArgumentType=false, reportArgumentType=false, reportUnknownVariableType=false, reportAttributeAccessIssue=false

from __future__ import annotations

from typing import Any

from django.core.exceptions import ValidationError
from django.db import models
from django.db.models.functions import Length, Trim
from django.db.models.lookups import GreaterThanOrEqual
from django.utils import timezone

# Faixa do ano liberado (e do ano fixado no `Config`): fora dela `date(ano + 1, 1, 1)` estoura numa leitura qualquer.
ANO_MINIMO = 1900
ANO_MAXIMO = 2200


class LiberacaoHistorico(models.Model):
    """Uma liberação de histórico: o mês ou o ano inteiro de `ano`, até ser retirada."""

    ano = models.PositiveSmallIntegerField(verbose_name="Ano liberado")
    mes = models.PositiveSmallIntegerField(
        null=True, blank=True, verbose_name="Mês liberado", help_text="1 a 12; vazio = o ano inteiro."
    )
    motivo = models.TextField(verbose_name="Motivo", help_text="Obrigatório, no mínimo 10 caracteres.")
    liberado_por = models.ForeignKey(  # type: ignore[misc]
        "core.Usuario", on_delete=models.PROTECT, related_name="liberacoes_de_historico", verbose_name="Liberado por"
    )
    liberado_em = models.DateTimeField(default=timezone.now, verbose_name="Liberado em")
    revogado_por = models.ForeignKey(  # type: ignore[misc]
        "core.Usuario",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="liberacoes_de_historico_retiradas",
        verbose_name="Retirado por",
    )
    revogado_em = models.DateTimeField(null=True, blank=True, verbose_name="Retirado em")
    motivo_revogacao = models.TextField(blank=True, default="", verbose_name="Motivo da retirada")

    class Meta:  # type: ignore[misc]
        verbose_name = "Liberação de histórico"
        verbose_name_plural = "Liberações de histórico"
        ordering = ["-ano", "-mes", "-id"]
        constraints = [
            # Uma liberação ATIVA por janela. `nulls_distinct=False`: o ano inteiro (`mes` nulo) também é uma só.
            models.UniqueConstraint(
                fields=["ano", "mes"],
                condition=models.Q(revogado_em__isnull=True),
                nulls_distinct=False,
                name="liberacao_historico_uma_ativa_por_janela",
            ),
            models.CheckConstraint(
                condition=models.Q(ano__gte=ANO_MINIMO, ano__lte=ANO_MAXIMO),
                name="liberacao_historico_ano_valido",
            ),
            models.CheckConstraint(
                condition=models.Q(mes__isnull=True) | models.Q(mes__gte=1, mes__lte=12),
                name="liberacao_historico_mes_valido",
            ),
            # Sem os espaços das pontas: 10 espaços não são um motivo.
            models.CheckConstraint(
                condition=GreaterThanOrEqual(Length(Trim("motivo")), 10),
                name="liberacao_historico_motivo_minimo",
            ),
            # Retirada completa ou nenhuma: quem, quando e por quê vêm juntos.
            models.CheckConstraint(
                condition=(
                    models.Q(revogado_em__isnull=True, revogado_por__isnull=True, motivo_revogacao="")
                    | (models.Q(revogado_em__isnull=False, revogado_por__isnull=False) & ~models.Q(motivo_revogacao=""))
                ),
                name="liberacao_historico_retirada_completa",
            ),
        ]

    def save(self, *args: Any, **kwargs: Any) -> None:
        """A trilha (ano e mês) não muda depois de criada: para liberar outra janela, retire esta e crie outra.

        Validação no `save`, sem trigger: um `QuerySet.update()` passa por fora (a API do PR 6 não o usa).
        """
        if not self._state.adding:
            antes = type(self).objects.filter(pk=self.pk).values_list("ano", "mes").first()
            if antes is not None and antes != (self.ano, self.mes):
                raise ValidationError(
                    "A janela (ano e mês) de uma liberação não muda depois de criada: retire e crie outra."
                )
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        janela = f"{self.mes:02d}/{self.ano}" if self.mes else f"{self.ano} inteiro"
        return f"Liberação de histórico ({janela})"
