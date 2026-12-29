"""
AS v2 — DATRegistro Serializers

Serializers para modelo DATRegistro (acompanhamento de turmas).
Type-checked with Pyright (strict mode).

Ref: v2/docs/SPEC_DAT_REGISTROS.md
"""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false, reportAttributeAccessIssue=false, reportUntypedBaseClass=false, reportUnknownArgumentType=false

from __future__ import annotations

from typing import Any

from rest_framework import serializers  # type: ignore[attr-defined]

from apps.core.models import DATRegistro
from apps.core.serializers.ano_historico import ano_gravavel


class DATRegistroListSerializer(serializers.ModelSerializer["DATRegistro"]):
    """
    Serializer for listing DATRegistro records.

    Optimized for table view with nested fields.
    """

    municipio_nome = serializers.CharField(source="municipio.nome", read_only=True)
    municipio_uf = serializers.CharField(source="municipio.uf", read_only=True)
    projeto_geral_nome = serializers.CharField(source="projeto_geral.nome", read_only=True)
    projeto_nome = serializers.CharField(source="projeto.nome", read_only=True)
    created_by_nome = serializers.CharField(source="created_by.get_full_name", read_only=True)
    status_geral = serializers.CharField(read_only=True)
    turma_formar_url = serializers.CharField(read_only=True)

    class Meta:
        model = DATRegistro
        fields = [
            "id",
            # Dados Básicos
            "municipio",
            "municipio_nome",
            "municipio_uf",
            "projeto_geral",
            "projeto_geral_nome",
            "projeto",
            "projeto_nome",
            "ano",
            "aluno_qtde",
            "professor_qtde",
            "numeros_da_compra",
            # FORMAR
            "reuniao_dat",
            "turma_formar_id",
            "turma_formar_status",
            "turma_formar_url",
            "nr_codigos",
            "chaves_inscricao_status",
            "chaves_inscricao_data",
            "instrucoes_status",
            "instrucoes_data",
            "envio_codigos_status",
            "envio_codigos_data",
            "obs_formar",
            # AVALIAR
            "usa_avaliar",
            "alunos_recebidos_status",
            "alunos_recebidos_datas",
            "alunos_validados_status",
            "alunos_validados_datas",
            "alunos_importados_status",
            "alunos_importados_datas",
            "obs_avaliar",
            # Status
            "status_geral",
            # Auditoria
            "created_by",
            "created_by_nome",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "nr_codigos",
            "numeros_da_compra",
            "usa_avaliar",
            "status_geral",
            "turma_formar_url",
            "created_at",
            "updated_at",
        ]


class DATRegistroCreateSerializer(serializers.ModelSerializer["DATRegistro"]):
    """
    Serializer for creating DATRegistro records.

    Handles validation and auto-sets created_by from request.user.
    """

    class Meta:
        model = DATRegistro
        fields = [
            # ID (returned after create)
            "id",
            # Dados Básicos (required)
            "municipio",
            "projeto_geral",
            "projeto",
            "ano",
            "aluno_qtde",
            "professor_qtde",
            # FORMAR (optional on create)
            "reuniao_dat",
            "turma_formar_id",
            "turma_formar_status",
            "chaves_inscricao_status",
            "chaves_inscricao_data",
            "instrucoes_status",
            "instrucoes_data",
            "envio_codigos_status",
            "envio_codigos_data",
            "obs_formar",
            # AVALIAR (optional on create)
            "alunos_recebidos_status",
            "alunos_recebidos_datas",
            "alunos_validados_status",
            "alunos_validados_datas",
            "alunos_importados_status",
            "alunos_importados_datas",
            "obs_avaliar",
            # ETL
            "external_hash",
        ]
        # #2189: a chave de identidade só o importador grava (pelo ORM); pela API ela é ignorada.
        read_only_fields = ["id", "external_hash"]

    def validate_ano(self, value: int | None) -> int | None:
        """Virada de ano: quem não é do histórico não grava o ano de histórico (antes dos validadores de unicidade)."""
        return ano_gravavel(self, value)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        """
        Validate that projeto belongs to projeto_geral.

        Also validates that professor_qtde is provided for por_professor calculation.
        """
        projeto_geral = attrs.get("projeto_geral")
        projeto = attrs.get("projeto")

        # Check projeto belongs to projeto_geral (if projeto has projeto_geral set)
        if projeto and projeto.projeto_geral and projeto_geral:
            if projeto.projeto_geral_id != projeto_geral.id:
                raise serializers.ValidationError(
                    {"projeto": f"Projeto '{projeto.nome}' não pertence à coleção '{projeto_geral.nome}'."}
                )

        # Check professor_qtde for por_professor calculation
        if projeto_geral and projeto_geral.tipo_calculo_codigos == "por_professor":
            if not attrs.get("professor_qtde"):
                raise serializers.ValidationError(
                    {
                        "professor_qtde": "Quantidade de professores é obrigatória para projetos com cálculo por professor."
                    }
                )

        return attrs

    def create(self, validated_data: dict[str, Any]) -> DATRegistro:
        """Create DATRegistro with created_by from request."""
        request = self.context.get("request")
        if request and hasattr(request, "user"):
            validated_data["created_by"] = request.user
        return super().create(validated_data)


class DATRegistroUpdateSerializer(serializers.ModelSerializer["DATRegistro"]):
    """
    Serializer for updating DATRegistro records.

    Excludes municipio/projeto (immutable after creation).
    """

    class Meta:
        model = DATRegistro
        fields = [
            # Dados Básicos (editable)
            "ano",
            "aluno_qtde",
            "professor_qtde",
            # FORMAR
            "reuniao_dat",
            "turma_formar_id",
            "turma_formar_status",
            "chaves_inscricao_status",
            "chaves_inscricao_data",
            "instrucoes_status",
            "instrucoes_data",
            "envio_codigos_status",
            "envio_codigos_data",
            "obs_formar",
            # AVALIAR
            "alunos_recebidos_status",
            "alunos_recebidos_datas",
            "alunos_validados_status",
            "alunos_validados_datas",
            "alunos_importados_status",
            "alunos_importados_datas",
            "obs_avaliar",
        ]

    def validate_ano(self, value: int | None) -> int | None:
        """Virada de ano: quem não é do histórico não grava o ano de histórico (antes dos validadores de unicidade)."""
        return ano_gravavel(self, value)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        """Validate professor_qtde for por_professor calculation."""
        instance = self.instance
        if instance and "ano" in attrs and attrs["ano"] != instance.ano:
            # O serializer de edição não leva município e projeto (imutáveis), então o DRF não monta o validador de unicidade e a
            # `unique_dat_registro_municipio_projeto_ano` estourava no banco (500). Roda depois do `validate_ano`, que recusa o ano de histórico
            # a quem não é do histórico: o 400 abaixo nunca diz que existe uma linha de histórico.
            if (
                DATRegistro.objects.filter(
                    municipio_id=instance.municipio_id,
                    projeto_geral_id=instance.projeto_geral_id,
                    projeto_id=instance.projeto_id,
                    ano=attrs["ano"],
                )
                .exclude(pk=instance.pk)
                .exists()
            ):
                raise serializers.ValidationError(
                    {"ano": "Já existe um registro deste município e projeto para esse ano."}
                )
        if instance and instance.numeros_da_compra:
            # Registro criado pela compra: alunos e professores vêm das compras (`DATRegistro.save`), então o
            # que a tela enviar é ignorado e a exigência de professor_qtde não vale.
            attrs.pop("aluno_qtde", None)
            attrs.pop("professor_qtde", None)
            return attrs
        if instance and instance.projeto_geral:
            if instance.projeto_geral.tipo_calculo_codigos == "por_professor":
                professor_qtde = attrs.get("professor_qtde", instance.professor_qtde)
                if not professor_qtde:
                    raise serializers.ValidationError(
                        {
                            "professor_qtde": "Quantidade de professores é obrigatória para projetos com cálculo por professor."
                        }
                    )
        return attrs

    def update(self, instance: DATRegistro, validated_data: dict[str, Any]) -> DATRegistro:
        """Update DATRegistro with updated_by from request."""
        request = self.context.get("request")
        if request and hasattr(request, "user"):
            validated_data["updated_by"] = request.user
        return super().update(instance, validated_data)


class DATRegistroDetailSerializer(DATRegistroListSerializer):
    """
    Full serializer for DATRegistro detail view.

    Includes all fields from list plus additional nested data.
    """

    updated_by_nome = serializers.CharField(source="updated_by.get_full_name", read_only=True, allow_null=True)

    class Meta(DATRegistroListSerializer.Meta):
        fields = DATRegistroListSerializer.Meta.fields + [
            "updated_by",
            "updated_by_nome",
            "external_hash",
        ]
