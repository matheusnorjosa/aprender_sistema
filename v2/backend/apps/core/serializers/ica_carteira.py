"""
Serializers da carteira do ICA (ICA-3a, 18/12/2026).

A leitura traz só ids, o nome exibido (`str(usuario)`, que nunca é o CPF nem o login), se a conta está ativa e a marca
de co-liderança, que o queryset anota (`ica_carteira.com_co_lideranca`). A escrita escolhe coordenador, município e
projeto por id; quem criou, encerrou e anulou são do servidor.
"""

# pyright: reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownParameterType=false, reportMissingParameterType=false, reportIncompatibleVariableOverride=false, reportIncompatibleMethodOverride=false, reportMissingTypeArgument=false, reportAttributeAccessIssue=false, reportUntypedBaseClass=false

from __future__ import annotations

from datetime import date

from rest_framework import serializers

from apps.core.models import CarteiraVinculo, Municipio, Projeto, Usuario
from apps.core.services import ica_carteira


def _escolha(texto: str) -> dict[str, dict[str, str]]:
    """A mesma mensagem para campo ausente, nulo ou que não existe."""
    return {"error_messages": {"required": texto, "null": texto, "does_not_exist": texto, "incorrect_type": texto}}


class CarteiraVinculoSerializer(serializers.ModelSerializer):
    """Leitura: a lista e o que se cria, encerra ou anula. Precisa do queryset com a marca de co-liderança."""

    coordenador_nome = serializers.SerializerMethodField()
    coordenador_ativo = serializers.BooleanField(source="coordenador.is_active", read_only=True)
    municipio_rotulo = serializers.SerializerMethodField()
    projeto_nome = serializers.CharField(source="projeto.nome", read_only=True)
    colecao = serializers.PrimaryKeyRelatedField(source="projeto.projeto_geral", read_only=True)
    colecao_nome = serializers.CharField(source="projeto.projeto_geral.nome", read_only=True, default=None)
    co_lideranca = serializers.BooleanField(read_only=True)

    class Meta:  # type: ignore[misc]
        model = CarteiraVinculo
        fields = [
            "id",
            "coordenador",
            "coordenador_nome",
            "coordenador_ativo",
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
            "anulado_em",
            "anulado_por",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields

    def get_coordenador_nome(self, obj: CarteiraVinculo) -> str:
        return str(obj.coordenador)

    def get_municipio_rotulo(self, obj: CarteiraVinculo) -> str:
        return f"{obj.municipio.nome} · {obj.municipio.uf}"


class CarteiraVinculoCriadoSerializer(CarteiraVinculoSerializer):
    """A resposta do POST: o vínculo e, na passagem do bastão, o aviso do que mudou no anterior."""

    aviso = serializers.SerializerMethodField()

    class Meta(CarteiraVinculoSerializer.Meta):  # type: ignore[misc]
        fields = [*CarteiraVinculoSerializer.Meta.fields, "aviso"]
        read_only_fields = fields

    def get_aviso(self, obj: CarteiraVinculo) -> str | None:
        return self.context.get("aviso")


class CarteiraVinculoEscritaSerializer(serializers.Serializer):
    """Criar. Sem `criado_por` e `encerrado_por` (do servidor). As regras (datas, sobreposição, conta) são do serviço."""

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

    def validate_data(self, value: date) -> date:
        if not ica_carteira.no_intervalo(value):
            raise serializers.ValidationError(ica_carteira.FORA_DO_INTERVALO)
        return value
