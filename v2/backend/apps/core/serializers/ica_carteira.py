"""
Serializers da carteira do ICA (ICA-3a, 18/12/2026).

A leitura traz só ids e o nome exibido (`str(usuario)`, que nunca é o CPF nem o login). A escrita escolhe
coordenador, município e projeto por id; quem criou e quem encerrou são do servidor.
"""

# pyright: reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownParameterType=false, reportMissingParameterType=false, reportIncompatibleVariableOverride=false, reportIncompatibleMethodOverride=false, reportMissingTypeArgument=false, reportAttributeAccessIssue=false, reportUntypedBaseClass=false

from __future__ import annotations

from rest_framework import serializers

from apps.core.models import CarteiraVinculo, Municipio, Projeto, Usuario


def _escolha(texto: str) -> dict[str, dict[str, str]]:
    """A mesma mensagem para campo ausente, nulo ou que não existe."""
    return {"error_messages": {"required": texto, "null": texto, "does_not_exist": texto, "incorrect_type": texto}}


class CarteiraVinculoSerializer(serializers.ModelSerializer):
    """Leitura: a lista, o que se cria e o que se encerra."""

    coordenador_nome = serializers.SerializerMethodField()
    municipio_rotulo = serializers.SerializerMethodField()
    projeto_nome = serializers.CharField(source="projeto.nome", read_only=True)
    colecao = serializers.PrimaryKeyRelatedField(source="projeto.projeto_geral", read_only=True)
    colecao_nome = serializers.CharField(source="projeto.projeto_geral.nome", read_only=True, default=None)

    class Meta:  # type: ignore[misc]
        model = CarteiraVinculo
        fields = [
            "id",
            "coordenador",
            "coordenador_nome",
            "municipio",
            "municipio_rotulo",
            "projeto",
            "projeto_nome",
            "colecao",
            "colecao_nome",
            "valid_from",
            "valid_to",
            "co_lideranca",
            "criado_por",
            "encerrado_por",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields

    def get_coordenador_nome(self, obj: CarteiraVinculo) -> str:
        return str(obj.coordenador)

    def get_municipio_rotulo(self, obj: CarteiraVinculo) -> str:
        return f"{obj.municipio.nome} · {obj.municipio.uf}"


class CarteiraVinculoEscritaSerializer(serializers.Serializer):
    """Criar. Sem `criado_por` e `encerrado_por` (do servidor). A regra de sobreposição é do serviço."""

    coordenador = serializers.PrimaryKeyRelatedField(
        queryset=Usuario.objects.all(), **_escolha("Escolha o coordenador.")
    )
    municipio = serializers.PrimaryKeyRelatedField(queryset=Municipio.objects.all(), **_escolha("Escolha o município."))
    projeto = serializers.PrimaryKeyRelatedField(queryset=Projeto.objects.all(), **_escolha("Escolha o projeto."))
    valid_from = serializers.DateField(required=False)
    valid_to = serializers.DateField(required=False, allow_null=True)
    co_lideranca = serializers.BooleanField(default=False)


class DataOpcionalSerializer(serializers.Serializer):
    """`?data=AAAA-MM-DD` da leitura e `{"data": ...}` do encerramento; sem ela vale hoje."""

    data = serializers.DateField(required=False)
