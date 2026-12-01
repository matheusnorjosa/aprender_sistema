"""
AS v2 — Funções de cada setor (LIB-64, ADR-020 emendado em 01/12/2026).

`FuncaoSetor`: as funções de uma gerência (setor = gerência). Cada uma tem nome, tipo (`papel_base`, um dos 5
papéis do vínculo) e as capacidades que dá. A conta do acesso (`rbac_permissions.capacidades_sem_cache`) soma,
por vínculo vigente em gerência ativa, as capacidades da função padrão do papel naquela gerência.

`FuncoesSetorVersao`: o histórico das funções de uma gerência, só acrescenta. Cada versão guarda o estado
canônico (`services/funcoes_setor.estado_canonico`), sem dado pessoal. A auditoria diária e o
`rbac_diff --auditar` comparam as tabelas com a última versão: diferença é mudança por fora.

Quem grava: só `services/funcoes_setor.py` (lint V003/V004) e migração de dados com
`# noqa: RBAC-migration-allowed`. Sem admin.
"""

from __future__ import annotations

from django.db import models
from django.db.models.functions import Lower

from apps.core.models.organizacao import EquipeGerencia, Gerencia
from apps.core.models.permissao_funcional import PermissaoFuncional


class FuncaoSetor(models.Model):
    """Uma função de uma gerência: nome, tipo (`papel_base`) e as capacidades que dá."""

    gerencia = models.ForeignKey(  # type: ignore[misc]
        Gerencia,
        on_delete=models.CASCADE,
        related_name="funcoes_setor",
        help_text="Gerência (setor) dona da função.",
    )
    nome = models.CharField(max_length=80, help_text="Nome da função na tela.")
    papel_base = models.CharField(
        max_length=15,
        choices=EquipeGerencia.PAPEL_CHOICES,
        help_text="Tipo da função: decide listas, escopo e a PA-02. As capacidades vêm da função.",
    )
    capacidades = models.ManyToManyField(  # type: ignore[misc]
        PermissaoFuncional,
        related_name="funcoes_setor",
        blank=True,
        help_text="Capacidades que a função dá a quem tem vínculo vigente com este papel nesta gerência.",
    )
    padrao = models.BooleanField(
        default=True,
        help_text="Função padrão do tipo nesta gerência: a que o vínculo com esse papel recebe.",
    )
    ativa = models.BooleanField(default=True)
    ordem = models.PositiveSmallIntegerField(default=0)

    class Meta:  # type: ignore[misc]
        db_table = "core_funcao_setor"
        verbose_name = "Função do setor"
        verbose_name_plural = "Funções do setor"
        ordering = ["gerencia", "ordem", "nome"]
        constraints = [
            models.UniqueConstraint(Lower("nome"), "gerencia", name="unique_funcao_setor_nome_por_gerencia"),
            models.UniqueConstraint(
                fields=["gerencia", "papel_base"],
                condition=models.Q(padrao=True),
                name="unique_funcao_setor_padrao_por_papel",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.nome} (g{self.gerencia_id}, {self.papel_base})"  # type: ignore[attr-defined]


class FuncoesSetorVersao(models.Model):
    """Versão das funções de uma gerência. Só acrescenta; nunca é alterada. Sai só junto com a gerência, e
    excluir gerência grava registro (e, na reservada, é só do superusuário)."""

    class Origem(models.TextChoices):
        MIGRACAO = "migracao", "Migração"
        CRIACAO = "criacao", "Criação da gerência"
        SEED = "seed", "Seed"
        TELA = "tela", "Tela"
        RESTAURACAO = "restauracao", "Restauração"

    gerencia = models.ForeignKey(  # type: ignore[misc]
        Gerencia,
        on_delete=models.CASCADE,
        related_name="versoes_funcoes",
    )
    numero = models.PositiveIntegerField()
    estado = models.JSONField(help_text="Estado canônico das funções (sem dado pessoal).")  # type: ignore[misc]
    autor = models.ForeignKey(  # type: ignore[misc]
        "core.Usuario",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )
    criada_em = models.DateTimeField(auto_now_add=True)
    motivo = models.TextField(blank=True, default="")
    origem = models.CharField(max_length=20, choices=Origem.choices)
    restaura_versao = models.PositiveIntegerField(null=True, blank=True)

    class Meta:  # type: ignore[misc]
        db_table = "core_funcoes_setor_versao"
        verbose_name = "Versão das funções do setor"
        verbose_name_plural = "Versões das funções do setor"
        ordering = ["gerencia", "numero"]
        constraints = [
            models.UniqueConstraint(fields=["gerencia", "numero"], name="unique_funcoes_setor_versao_numero"),
        ]

    def __str__(self) -> str:
        return f"g{self.gerencia_id} v{self.numero}"  # type: ignore[attr-defined]
