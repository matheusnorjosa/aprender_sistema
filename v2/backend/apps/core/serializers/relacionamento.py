"""
Serializers do Relacionamento (demandas e categorias, 16/12/2026).

Pessoas aparecem pelo nome (`str(usuario)`, que nunca é o CPF nem o login). Quem só lê não recebe o nome do
contato nem a observação interna (`context["pode_escrever"]`, posto pela view).
"""

# pyright: reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false, reportUnknownParameterType=false, reportMissingParameterType=false, reportIncompatibleVariableOverride=false, reportIncompatibleMethodOverride=false, reportMissingTypeArgument=false, reportAttributeAccessIssue=false, reportUntypedBaseClass=false

from __future__ import annotations

import re
import unicodedata
from datetime import date
from typing import Any

from django.db.models import Prefetch, prefetch_related_objects
from django.utils import timezone
from rest_framework import serializers

from apps.core.models import (
    CategoriaDemanda,
    DATCompra,
    Demanda,
    EncaminhamentoDemanda,
    Formacao,
    Municipio,
    Solicitacao,
    Usuario,
)
from apps.core.serializers.ano_historico import e_a_maquina, usuario_do_contexto
from apps.core.services.demanda_historico import exigir_data_do_contato_gravavel
from apps.core.services.relacionamento_historico import nome_do_produto, titulo_do_evento
from apps.core.services.solicitacao_projetos import rotulo_dos_projetos

SO_DE_QUEM_ESCREVE = ("contato_nome", "observacao_interna")
CATEGORIA_REPETIDA = "Já existe uma categoria com esse nome."
SEM_CONTATO_NO_TEXTO = "Não escreva telefone, e-mail ou CPF."

# Telefone ou CPF num texto: 8 ou mais dígitos, seguidos ou separados como se escreve um deles (espaço, ponto,
# parênteses, "+" e traços). Antes de procurar saem os números longos que não são contato: dinheiro, datas e
# intervalo de anos. ponytail: barra também outro número de 8+ dígitos escrito assim (um protocolo, ou "turmas
# 101 102 103" sem vírgula); se incomodar, exigir o formato de telefone ou CPF.
_NUMERO_LONGO = re.compile(r"\d(?:[\s().+\-\u2010-\u2015\u2212]*\d){7}")
_NAO_E_CONTATO = re.compile(
    r"R\$\s*\d+(?:\.\d{3})*(?:,\d+)?"  # R$ 12.345.678,90
    r"|(?<![\d.])\d{1,3}(?:\.\d{3})+,\d{2}(?!\d)"  # 1.234.567,89
    r"|(?<!\d)\d{1,2}(?P<sep>[./-])\d{1,2}(?P=sep)(?:\d{4}|\d{2})(?!\d)"  # 12/12/2026, 12.12.26
    r"|(?<!\d)20\d{2}-\d{2}-\d{2}(?!\d)"  # 2026-12-12
    r"|(?<!\d)20[23]\d\s*[-\u2013]\s*20[23]\d(?!\d)"  # 2025-2026
)


def _nome(usuario: Usuario | None) -> str:
    return str(usuario) if usuario is not None else "Usuário removido"


def _para_conferir(valor: str) -> str:
    """NFKC (a arroba larga vira "@", dígito largo vira dígito) e sem caracteres invisíveis (o WhatsApp os cola no telefone).
    Só para conferir: o texto é gravado como a pessoa escreveu."""
    normal = unicodedata.normalize("NFKC", valor)
    return "".join(c for c in normal if unicodedata.category(c) != "Cf")


def _sem_contato_no_texto(valor: str) -> str:
    """Texto livre: sem "@" (e-mail) e sem número de telefone ou CPF; datas, horários e valores passam."""
    texto = _para_conferir(valor)
    if "@" in texto or _NUMERO_LONGO.search(_NAO_E_CONTATO.sub("x", texto)):
        raise serializers.ValidationError(SEM_CONTATO_NO_TEXTO)
    return valor


def _sem_contato_pessoal(valor: str) -> str:
    """Do contato ficam só cargo e nome: "@" é e-mail, e 8 ou mais dígitos são telefone ou CPF."""
    texto = _para_conferir(valor)
    if "@" in texto or sum(c.isdigit() for c in texto) >= 8:
        raise serializers.ValidationError("Não informe telefone, e-mail ou CPF: só o cargo e o nome.")
    return valor


def _mensagem(texto: str) -> dict[str, dict[str, str]]:
    """A mesma mensagem para campo ausente, nulo ou em branco."""
    return {"error_messages": {"required": texto, "null": texto, "blank": texto, "invalid_choice": texto}}


def linha_do_tempo() -> Prefetch:
    """Os encaminhamentos com o autor, numa consulta só (detalhe e resposta de criar e corrigir)."""
    return Prefetch("encaminhamentos", queryset=EncaminhamentoDemanda.objects.select_related("autor"))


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
            raise serializers.ValidationError(CATEGORIA_REPETIDA)
        return value


class EncaminhamentoDemandaSerializer(serializers.ModelSerializer):
    autor = serializers.SerializerMethodField()

    class Meta:  # type: ignore[misc]
        model = EncaminhamentoDemanda
        fields = ["id", "texto", "autor", "criado_em"]

    def get_autor(self, obj: EncaminhamentoDemanda) -> str:
        return _nome(obj.autor)

    def validate_texto(self, value: str) -> str:
        return _sem_contato_no_texto(value)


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

    def validate_data_contato(self, value: date) -> date:
        if value > timezone.localdate():
            raise serializers.ValidationError("A data do contato não pode ser no futuro.")
        # Virada de ano: quem não é do histórico não lança nem leva a demanda para uma data de histórico. A máquina (uma tarefa, um
        # comando) se declara com `context={"maquina": True}`; sem o `request` e sem a marca vale o usuário nulo (recusa o histórico).
        if not e_a_maquina(self):
            exigir_data_do_contato_gravavel(
                usuario_do_contexto(self), value, anterior=getattr(self.instance, "data_contato", None)
            )
        return value

    def validate_descricao(self, value: str) -> str:
        return _sem_contato_no_texto(value)

    def validate_observacao_interna(self, value: str) -> str:
        return _sem_contato_no_texto(value)

    def validate_areas(self, value: list[str]) -> list[str]:
        return [area for area in Demanda.Area.values if area in value]  # sem repetir, na ordem da lista

    def validate_contato_cargo(self, value: str) -> str:
        return _sem_contato_pessoal(value)

    def validate_contato_nome(self, value: str) -> str:
        return _sem_contato_pessoal(value)

    def to_representation(self, instance: Demanda) -> dict[str, Any]:
        """A resposta de criar e corrigir é o detalhe."""
        prefetch_related_objects([instance], linha_do_tempo())
        return DemandaDetalheSerializer(instance, context=self.context).data


# ----------------------------------------------------------------------------
# Histórico do município (18/12/2026): o que sai de compras, formações e eventos é só o que o painel mostra.
# Nunca: observações, local, convidados, e-mail, quem gravou. Dinheiro e carga horária saem como texto ("1234.50").
# ----------------------------------------------------------------------------


class MunicipioDoHistoricoSerializer(serializers.ModelSerializer):
    class Meta:  # type: ignore[misc]
        model = Municipio
        fields = ["id", "nome", "uf", "ativo"]
        read_only_fields = fields


class CompraDoMunicipioSerializer(serializers.ModelSerializer):
    colecao = serializers.CharField(source="projeto.projeto_geral.nome", read_only=True, default=None)
    projeto = serializers.CharField(source="projeto.nome", read_only=True)
    produto = serializers.SerializerMethodField()
    tipo_compra = serializers.CharField(source="get_tipo_compra_display", read_only=True)

    class Meta:  # type: ignore[misc]
        model = DATCompra
        fields = [
            "ano_uso",
            "data_compra",
            "colecao",
            "projeto",
            "produto",
            "tipo_compra",
            "tipo",
            "quantidade",
        ]
        read_only_fields = fields

    def get_produto(self, obj: DATCompra) -> str:
        return nome_do_produto(obj)


class CompraPorAnoSerializer(serializers.Serializer):
    ano = serializers.IntegerField(allow_null=True)
    itens = serializers.IntegerField()
    quantidade = serializers.IntegerField()


class FormacaoDoMunicipioSerializer(serializers.ModelSerializer):
    ano = serializers.IntegerField(source="plano.ano", read_only=True)
    projeto = serializers.CharField(source="plano.projeto.nome", read_only=True)

    class Meta:  # type: ignore[misc]
        model = Formacao
        fields = [
            "ano",
            "projeto",
            "numero_formacao",
            "data_formacao",
            "status",
            "realizada",
            "modalidade",
            "carga_horaria",
            "formador_nome",
        ]
        read_only_fields = fields


class FormacaoPorAnoSerializer(serializers.Serializer):
    ano = serializers.IntegerField(allow_null=True)
    previstas = serializers.IntegerField()
    realizadas = serializers.IntegerField()


class EventoDoMunicipioSerializer(serializers.ModelSerializer):
    titulo = serializers.SerializerMethodField()
    tipo_evento = serializers.CharField(source="tipo_evento.nome", read_only=True)
    projetos = serializers.SerializerMethodField()
    coordenador = serializers.SerializerMethodField()
    formadores = serializers.SerializerMethodField()

    class Meta:  # type: ignore[misc]
        model = Solicitacao
        fields = [
            "id",
            "inicio",
            "fim",
            "titulo",
            "tipo_evento",
            "projetos",
            "coordenador",
            "formadores",
            "historico_marcado",
        ]
        read_only_fields = fields

    def get_titulo(self, obj: Solicitacao) -> str:
        return titulo_do_evento(obj)

    def get_projetos(self, obj: Solicitacao) -> str | None:
        return rotulo_dos_projetos(obj)

    def get_coordenador(self, obj: Solicitacao) -> str:
        # Sem responsável, vale quem criou (como em Meus Eventos). Pelo nome, nunca pelo login (CPF).
        return _nome(obj.coordenador or obj.usuario)

    def get_formadores(self, obj: Solicitacao) -> list[str]:
        # Do `Prefetch` do serviço: só os formadores com conta. Convidado externo (e-mail) não sai.
        return [_nome(p.usuario) for p in obj.participations.all()]


class ItemDaLinhaDoTempoSerializer(serializers.Serializer):
    data = serializers.DateField()
    tipo = serializers.ChoiceField(choices=["demanda", "compra", "formacao", "evento"])
    titulo = serializers.CharField()


class HistoricoMunicipioSerializer(serializers.Serializer):
    """Lê o dicionário de `services.relacionamento_historico.historico_do_municipio`."""

    municipio = MunicipioDoHistoricoSerializer()
    demandas = DemandaSerializer(many=True)  # quem só lê não recebe o nome nem a observação do contato
    compras = CompraDoMunicipioSerializer(many=True)
    compras_por_ano = CompraPorAnoSerializer(many=True)
    formacoes = FormacaoDoMunicipioSerializer(many=True)
    formacoes_por_ano = FormacaoPorAnoSerializer(many=True)
    eventos = EventoDoMunicipioSerializer(many=True)
    linha_do_tempo = ItemDaLinhaDoTempoSerializer(many=True)
