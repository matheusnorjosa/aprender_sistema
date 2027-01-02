"""
DATCoordenador Serializers - §10 Epic #459

Coordinator management serializers.
Extracted from serializers/dat_module.py.
"""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false, reportAttributeAccessIssue=false, reportUntypedBaseClass=false, reportUnknownParameterType=false, reportUnknownArgumentType=false

from __future__ import annotations

from rest_framework import serializers  # type: ignore[attr-defined]

from apps.core.models import DATCoordenador
from apps.core.serializers.ano_historico import e_a_maquina, usuario_do_contexto
from apps.core.services.dat_historico import acoes_do_coordenador


def _total_de_acoes(
    serializer: serializers.BaseSerializer[DATCoordenador], coordenador: DATCoordenador, campo: str
) -> int:
    """Municípios ou projetos distintos das ações do coordenador que QUEM LÊ vê (virada de ano, PR 5a): o cartão não pode
    contar a ação de histórico que a lista de alocações esconde. A máquina se declara (`context={"maquina": True}`) e conta todas; sem o
    `request` e sem a marca vale o usuário nulo (só o corrente)."""
    acoes = acoes_do_coordenador(coordenador, usuario_do_contexto(serializer), maquina=e_a_maquina(serializer))
    return acoes.values(campo).distinct().count()


class DATCoordenadorSerializer(serializers.ModelSerializer["DATCoordenador"]):
    """Full serializer for DATCoordenador (CRUD)."""

    # Computed fields
    total_municipios = serializers.SerializerMethodField()
    total_projetos = serializers.SerializerMethodField()

    # Audit names
    created_by_nome = serializers.CharField(source="created_by.get_full_name", read_only=True)

    class Meta:
        model = DATCoordenador
        fields = [
            "id",
            "nome",
            "email",
            "email_alternativo",
            "telefone",
            "telefone_alternativo",
            "area",
            "cargo",
            "ativo",
            "data_admissao",
            "foto_url",
            "observacoes",
            # Computed
            "total_municipios",
            "total_projetos",
            # Audit
            "created_by",
            "created_by_nome",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "created_by", "created_at", "updated_at"]

    def get_total_municipios(self, obj: DATCoordenador) -> int:
        return _total_de_acoes(self, obj, "municipio")

    def get_total_projetos(self, obj: DATCoordenador) -> int:
        return _total_de_acoes(self, obj, "projeto")


class DATCoordenadorOptionSerializer(serializers.ModelSerializer["DATCoordenador"]):
    """Minimal serializer for DATCoordenador (dropdowns)."""

    class Meta:
        model = DATCoordenador
        fields = ["id", "nome", "area", "ativo"]


class DATCoordenadorListSerializer(serializers.ModelSerializer["DATCoordenador"]):
    """List serializer for DATCoordenador (table view)."""

    total_municipios = serializers.SerializerMethodField()
    total_projetos = serializers.SerializerMethodField()

    class Meta:
        model = DATCoordenador
        fields = [
            "id",
            "nome",
            "email",
            "telefone",
            "area",
            "cargo",
            "data_admissao",
            "ativo",
            "foto_url",
            "total_municipios",
            "total_projetos",
        ]

    def get_total_municipios(self, obj: DATCoordenador) -> int:
        return _total_de_acoes(self, obj, "municipio")

    def get_total_projetos(self, obj: DATCoordenador) -> int:
        return _total_de_acoes(self, obj, "projeto")
