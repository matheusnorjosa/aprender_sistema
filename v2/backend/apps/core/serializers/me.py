"""
AS v2 — Me Serializers

Serializers minimais para endpoints `/api/me/*` (perfil e participações
do usuário autenticado).

Issue #1224 (Epic 2 RBAC Access Policy Realignment): a página "Meus Eventos"
(uma lista só desde 14/12/2026). Formador é o caso primário, mas qualquer user
autenticado pode chamar.

Type-checked with Pyright (strict mode).
"""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false, reportAttributeAccessIssue=false, reportUntypedBaseClass=false

from __future__ import annotations

from typing import cast

from rest_framework import serializers
from rest_framework.request import Request

from drf_spectacular.utils import extend_schema_field

from apps.core.models import Participation, Solicitacao, Usuario
from apps.core.pii import email_sem_cpf
from apps.core.services.evento_sem_projeto import sem_projeto
from apps.core.services.solicitacao_projetos import rotulo_dos_projetos

# Os campos de `SolicitacaoSerializer` que a tela lê para Editar, Excluir e os motivos.
CAMPOS_DAS_ACOES = (
    "pode_excluir",
    "motivo_de_nao_excluir",
    "pode_tirar_do_google",
    "pode_publicar",
    "exclui_marcando_cancelado",
    "pode_reenviar",
    "fluxo",
    "external_event_id",
)


class AcoesDoEventoSerializer(serializers.Serializer):
    """Só para o schema: o que dá para fazer na linha que a pessoa criou ou em que é responsável."""

    pode_editar = serializers.BooleanField()
    pode_excluir = serializers.BooleanField()
    motivo_de_nao_excluir = serializers.CharField(allow_null=True)
    pode_tirar_do_google = serializers.BooleanField()
    pode_publicar = serializers.BooleanField()
    exclui_marcando_cancelado = serializers.BooleanField()
    pode_reenviar = serializers.BooleanField()
    fluxo = serializers.CharField()
    external_event_id = serializers.CharField(allow_null=True)


class MeEventSerializer(serializers.ModelSerializer):
    """
    Serializer minimal para evento na lista "Meus Eventos".

    Campos derivados (`*_nome`, `formadores`) ficam fora do model — o frontend
    só precisa rótulos para exibição em lista (não edição).
    """

    municipio_nome = serializers.CharField(source="municipio.nome", read_only=True, default=None)
    projeto_nome = serializers.SerializerMethodField()  # "A / B" no evento de dois projetos (#2036)
    tipo_evento_nome = serializers.CharField(source="tipo_evento.nome", read_only=True, default=None)
    formadores = serializers.SerializerMethodField()
    participantes = serializers.SerializerMethodField()
    # Vários coordenadores (03/11/2026): o responsável (`coordenador`; nulo, quem criou), como o
    # `coordenador_nome` das listas de solicitação. `str(Usuario)` = nome ou "Usuario #id", nunca o
    # login (CPF). Os extras vêm em `participantes` (papel COORD_ACOMPANHA).
    coordenador_nome = serializers.SerializerMethodField()
    # Eventos sem projeto (17/12/2026): o setor do evento e a marca, para a lista mostrar o setor sem projeto.
    gerencia_nome = serializers.CharField(source="gerencia.rotulo", read_only=True, allow_null=True)
    sem_projeto = serializers.SerializerMethodField()
    # Por que a linha está na lista: "criei", "criei_participo", "responsavel", "participo" ou "setor".
    meu_papel = serializers.SerializerMethodField()
    # Só nas linhas que a pessoa criou ou em que é responsável; a view calcula a página inteira.
    acoes = serializers.SerializerMethodField()
    # O motivo de quem reprovou (17/12/2026), nas reprovadas por decisão de pessoa: lê quem enxerga o evento (criou,
    # é responsável ou é gerente do setor), que é quem a lista já mostra. A view calcula a página inteira.
    motivo_reprovacao = serializers.SerializerMethodField()

    class Meta:
        model = Solicitacao
        fields = [
            "id",
            "inicio",
            "fim",
            "municipio_nome",
            "projeto_nome",
            "tipo_evento_nome",
            "gerencia_nome",
            "sem_projeto",
            "local",
            "formadores",
            "participantes",
            "coordenador_nome",
            "is_online",
            "meet_link",
            "status",
            "cancelado_na_agenda",  # CON-08: segue aprovado, mas cancelado na agenda (etiqueta em Meus Eventos)
            "gcal_status",  # a etiqueta diz "Cancelando…" ou "Erro ao cancelar" antes da confirmação (rodada 6)
            "publicado_fora_do_sistema",  # a etiqueta "Na agenda" e o motivo de não editar
            "meu_papel",
            "acoes",
            "motivo_reprovacao",
        ]
        read_only_fields = fields

    def get_sem_projeto(self, obj: Solicitacao) -> bool:
        return sem_projeto(obj)

    def get_meu_papel(self, obj: Solicitacao) -> str | None:
        request = cast("Request | None", self.context.get("request"))
        if request is None:
            return None
        eu = request.user.pk
        participa = bool(getattr(obj, "participa", False))  # anotado por `scope_meus_eventos`
        if obj.usuario_id == eu:
            # Vai ao evento que criou: participa, ou é a responsável (nula = quem criou) e acompanha.
            vai = participa or ((obj.coordenador_id or eu) == eu and bool(obj.coordenador_acompanha))
            return "criei_participo" if vai else "criei"
        if obj.coordenador_id == eu:
            return "responsavel"
        return "participo" if participa else "setor"

    @extend_schema_field(AcoesDoEventoSerializer(allow_null=True))
    def get_acoes(self, obj: Solicitacao) -> dict[str, object] | None:
        return cast("dict[int, dict[str, object]]", self.context.get("acoes", {})).get(obj.pk)

    def get_motivo_reprovacao(self, obj: Solicitacao) -> str | None:
        return cast("dict[int, str]", self.context.get("motivos", {})).get(obj.pk) or None

    def get_projeto_nome(self, obj: Solicitacao) -> str | None:
        return rotulo_dos_projetos(obj)

    def get_formadores(self, obj: Solicitacao) -> list[str]:
        """Lista nomes dos participantes com role=FORMADOR (ordem estável).

        Filtra em Python sobre `participations.all()`: a view faz o `Prefetch` (já ordenado pelo banco) e um
        `.filter()` no manager ignoraria o prefetch (2 consultas por linha).
        """
        return [
            f"{p.usuario.first_name} {p.usuario.last_name}".strip()
            for p in obj.participations.all()
            if p.role == Participation.Role.FORMADOR and p.usuario_id is not None
        ]

    def get_coordenador_nome(self, obj: Solicitacao) -> str | None:
        user = cast("Usuario | None", obj.coordenador or obj.usuario)
        return str(user) if user else None

    def get_participantes(self, obj: Solicitacao) -> list[dict[str, str]]:
        """[{role, nome}] de TODAS as participations (todos os papéis). `nome` na cascata
        usuario → guest_nome → guest_email (não deixa quem saiu virar nome em branco). O FE filtra
        o papel que quiser (ex.: FORMADOR), reaproveitando o padrão das outras telas."""
        parts = obj.participations.all()  # do `Prefetch` da view, já na ordem; `.order_by()` aqui refaria a consulta
        result: list[dict[str, str]] = []
        for p in parts:
            if p.usuario_id:
                nome = f"{p.usuario.first_name} {p.usuario.last_name}".strip() or f"Usuario #{p.usuario_id}"
            else:
                # S5: sem o e-mail de reserva `<cpf>@placeholder.local` nem e-mail que leve CPF.
                nome = (p.guest_nome or "").strip() or (email_sem_cpf(cast("str | None", p.guest_email)) or "").strip()
            result.append({"role": p.role, "nome": nome})
        return result
