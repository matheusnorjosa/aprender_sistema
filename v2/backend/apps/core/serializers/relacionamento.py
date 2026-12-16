"""
Serializers do Relacionamento (demandas e categorias, 16/12/2026).

Pessoas aparecem pelo nome (`str(usuario)`, que nunca é o CPF nem o login). Quem só lê não recebe o nome do
contato nem a observação interna (`context["pode_escrever"]`, posto pela view).
"""

# pyright: reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownParameterType=false, reportMissingParameterType=false, reportIncompatibleVariableOverride=false, reportIncompatibleMethodOverride=false, reportMissingTypeArgument=false, reportAttributeAccessIssue=false, reportUntypedBaseClass=false

from __future__ import annotations

from typing import Any

from rest_framework import serializers

from apps.core.models import CategoriaDemanda, Demanda, EncaminhamentoDemanda, Usuario

SO_DE_QUEM_ESCREVE = ("contato_nome", "observacao_interna")


def _nome(usuario: Usuario | None) -> str:
    return str(usuario) if usuario is not None else "Usuário removido"


def _sem_contato_pessoal(valor: str) -> str:
    """Do contato ficam só cargo e nome: "@" é e-mail, e 8 ou mais dígitos são telefone ou CPF."""
    if "@" in valor or sum(c.isdigit() for c in valor) >= 8:
        raise serializers.ValidationError("Não informe telefone, e-mail ou CPF: só o cargo e o nome.")
    return valor


def _mensagem(texto: str) -> dict[str, dict[str, str]]:
    """A mesma mensagem para campo ausente, nulo ou em branco."""
    return {"error_messages": {"required": texto, "null": texto, "blank": texto, "invalid_choice": texto}}


class CategoriaDemandaSerializer(serializers.ModelSerializer):
    # A contagem vem anotada na queryset; categoria recém-criada ainda não tem demanda.
    total_demandas = serializers.IntegerField(read_only=True, default=0)

    class Meta:  # type: ignore[misc]
        model = CategoriaDemanda
        fields = ["id", "nome", "ativa", "total_demandas"]

    def validate_nome(self, value: str) -> str:
        repetidas = CategoriaDemanda.objects.filter(nome__iexact=value)
        if self.instance is not None:
            repetidas = repetidas.exclude(pk=self.instance.pk)
        if repetidas.exists():
            raise serializers.ValidationError("Já existe uma categoria com esse nome.")
        return value


class EncaminhamentoDemandaSerializer(serializers.ModelSerializer):
    autor = serializers.SerializerMethodField()

    class Meta:  # type: ignore[misc]
        model = EncaminhamentoDemanda
        fields = ["id", "texto", "autor", "criado_em"]

    def get_autor(self, obj: EncaminhamentoDemanda) -> str:
        return _nome(obj.autor)


class DemandaSerializer(serializers.ModelSerializer):
    """Leitura da lista."""

    municipio_rotulo = serializers.SerializerMethodField()
    categoria_nome = serializers.CharField(source="categoria.nome", read_only=True, default=None)
    colecao_nome = serializers.CharField(source="colecao.nome", read_only=True, default=None)
    registrada_por = serializers.SerializerMethodField()
    areas = serializers.ListField(child=serializers.CharField(), read_only=True)

    class Meta:  # type: ignore[misc]
        model = Demanda
        fields = [
            "id",
            "municipio",
            "municipio_rotulo",
            "colecao",
            "colecao_nome",
            "data_contato",
            "canal",
            "tipo",
            "categoria",
            "categoria_nome",
            "descricao",
            "prazo",
            "areas",
            "situacao",
            "contato_cargo",
            "contato_nome",
            "observacao_interna",
            "origem",
            "registrada_por",
            "created_at",
            "updated_at",
        ]

    def get_municipio_rotulo(self, obj: Demanda) -> str:
        return f"{obj.municipio.nome} · {obj.municipio.uf}"

    def get_registrada_por(self, obj: Demanda) -> str:
        return _nome(obj.registrada_por)

    def to_representation(self, instance: Demanda) -> dict[str, Any]:
        dados = super().to_representation(instance)
        if not self.context.get("pode_escrever"):
            for campo in SO_DE_QUEM_ESCREVE:
                dados.pop(campo, None)
        return dados


class DemandaDetalheSerializer(DemandaSerializer):
    encaminhamentos = EncaminhamentoDemandaSerializer(many=True, read_only=True)

    class Meta(DemandaSerializer.Meta):  # type: ignore[misc]
        fields = [*DemandaSerializer.Meta.fields, "encaminhamentos"]


class DemandaEscritaSerializer(serializers.ModelSerializer):
    """Criar e corrigir. `origem` e `registrada_por` não entram: são do servidor e nunca mudam."""

    areas = serializers.ListField(child=serializers.ChoiceField(choices=Demanda.Area.choices), required=False)

    class Meta:  # type: ignore[misc]
        model = Demanda
        fields = [
            "municipio",
            "colecao",
            "data_contato",
            "canal",
            "tipo",
            "categoria",
            "descricao",
            "prazo",
            "areas",
            "contato_cargo",
            "contato_nome",
            "observacao_interna",
            # Só na correção: ao criar, o servidor decide (a view sobrescreve).
            "situacao",
        ]
        extra_kwargs = {
            "municipio": _mensagem("Escolha o município."),
            "tipo": _mensagem("Escolha o tipo da demanda."),
            "categoria": {"required": True, "allow_null": False, **_mensagem("Escolha a categoria.")},
            "descricao": _mensagem("Descreva o que o município pediu ou relatou."),
            "contato_cargo": _mensagem("Informe o cargo do contato no município."),
        }

    def validate_categoria(self, value: CategoriaDemanda) -> CategoriaDemanda:
        # A categoria que a demanda já tem continua aceita mesmo se desativada depois.
        if not value.ativa and value.pk != getattr(self.instance, "categoria_id", None):
            raise serializers.ValidationError("Essa categoria está desativada. Escolha outra.")
        return value

    def validate_areas(self, value: list[str]) -> list[str]:
        return [area for area in Demanda.Area.values if area in value]  # sem repetir, na ordem da lista

    def validate_contato_cargo(self, value: str) -> str:
        return _sem_contato_pessoal(value)

    def validate_contato_nome(self, value: str) -> str:
        return _sem_contato_pessoal(value)

    def to_representation(self, instance: Demanda) -> dict[str, Any]:
        """A resposta de criar e corrigir é o detalhe."""
        return DemandaDetalheSerializer(instance, context=self.context).data
