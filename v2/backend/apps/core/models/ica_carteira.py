"""
AS v2 — ICA: a carteira (ICA-3a, 18/12/2026).

`CarteiraVinculo` diz quem cuida de qual município e projeto, com início e fim. É a futura fonte única da carteira
(decisões de Matheus de 18/12: tabela nova, só dela, que nasce vazia e é digitada pela tela em 2027, sem importação).
Não se apaga: encerra-se (`valid_to`) e, se foi digitado errado, anula-se (`anulado_em`). As cinco FK são PROTECT (e a
de quem anulou também). A regra de sobreposição e a marca de co-liderança (calculada, sem coluna) moram em
`services/ica_carteira.py`. Spec: `docs/specs/backend/integra-ica.spec.md`.
Type-checked with Pyright (strict mode).
"""

# pyright: reportUnknownMemberType=false, reportUnknownArgumentType=false, reportArgumentType=false, reportUnknownVariableType=false, reportAttributeAccessIssue=false

from __future__ import annotations

from django.db import models
from django.utils import timezone


class CarteiraVinculo(models.Model):
    """Um coordenador cuida de um projeto num município, de `valid_from` a `valid_to` (inclusive; vazio = aberto)."""

    coordenador = models.ForeignKey(  # type: ignore[misc]
        "core.Usuario", on_delete=models.PROTECT, related_name="carteira_vinculos", verbose_name="Coordenador"
    )
    municipio = models.ForeignKey(  # type: ignore[misc]
        "core.Municipio", on_delete=models.PROTECT, related_name="carteira_vinculos", verbose_name="Município"
    )
    projeto = models.ForeignKey(  # type: ignore[misc]
        "core.Projeto", on_delete=models.PROTECT, related_name="carteira_vinculos", verbose_name="Projeto"
    )
    valid_from = models.DateField(default=timezone.localdate, verbose_name="Início (inclusive)")
    valid_to = models.DateField(null=True, blank=True, verbose_name="Fim (inclusive; vazio = aberto)")
    criado_por = models.ForeignKey(  # type: ignore[misc]
        "core.Usuario", on_delete=models.PROTECT, related_name="carteira_vinculos_criados", verbose_name="Criado por"
    )
    encerrado_por = models.ForeignKey(  # type: ignore[misc]
        "core.Usuario",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="carteira_vinculos_encerrados",
        verbose_name="Encerrado por",
    )
    # Vínculo digitado errado: fica gravado e não conta em nada (vigência, sobreposição, co-liderança, cálculo).
    anulado_em = models.DateTimeField(null=True, blank=True, verbose_name="Anulado em")
    anulado_por = models.ForeignKey(  # type: ignore[misc]
        "core.Usuario",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="carteira_vinculos_anulados",
        verbose_name="Anulado por",
    )
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="Criado em")
    updated_at = models.DateTimeField(auto_now=True, verbose_name="Alterado em")

    class Meta:  # type: ignore[misc]
        verbose_name = "Vínculo da carteira"
        verbose_name_plural = "Vínculos da carteira"
        constraints = [
            models.CheckConstraint(
                condition=models.Q(valid_to__isnull=True) | models.Q(valid_to__gte=models.F("valid_from")),
                name="carteira_vinculo_janela_valida",
            ),
            # Um só vínculo aberto (e não anulado) por coordenador, município e projeto. Janelas fechadas que se cruzam não têm
            # constraint no banco (seria ExclusionConstraint, que pede btree_gist): quem recusa é o serviço.
            models.UniqueConstraint(
                fields=["coordenador", "municipio", "projeto"],
                condition=models.Q(valid_to__isnull=True, anulado_em__isnull=True),
                name="carteira_vinculo_aberto_unico",
            ),
        ]

    def __str__(self) -> str:
        return f"Vínculo #{self.pk} da carteira"
