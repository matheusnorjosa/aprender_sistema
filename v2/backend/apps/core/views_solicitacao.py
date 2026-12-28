"""
Solicitacao ViewSet (views ativas)

§1 Epic #459: Refactored to use service layer for approval/publish operations.
"""

# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportMissingParameterType=false, reportAttributeAccessIssue=false, reportReturnType=false, reportArgumentType=false, reportUntypedBaseClass=false, reportMissingTypeArgument=false, reportOptionalMemberAccess=false, reportCallIssue=false, reportUntypedFunctionDecorator=false, reportMissingTypeStubs=false, reportFunctionMemberAccess=false

from __future__ import annotations

import logging
from collections.abc import Mapping
from datetime import datetime
from typing import Any

from django.db.models import Case, F, IntegerField, Max, Q, QuerySet, Value, When
from django.db.models.functions import Lower
from django.utils import timezone
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.filters import OrderingFilter, SearchFilter
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from django_filters.rest_framework import DjangoFilterBackend
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import (
    OpenApiExample,
    OpenApiParameter,
    extend_schema,
    extend_schema_view,
    inline_serializer,
)

from .api_schemas import (
    COMMON_ERROR_RESPONSES,
    SOLICITACAO_BATCH_APPROVE_REQUEST,
    SOLICITACAO_BATCH_APPROVE_RESPONSE,
    SOLICITACAO_CREATE_ONLINE_EXAMPLE,
    SOLICITACAO_CREATE_PRESENCIAL_EXAMPLE,
    SOLICITACAO_CREATED_EXAMPLE,
)
from .exceptions import APIError, ValidationAPIError
from .models import AuditLog, Solicitacao
from .permissions import HasPerm, IsOwnerOrPrivileged, PodeExcluirSolicitacao
from .rbac.helpers import user_e_coordenador
from .rbac.policies import (
    CanAccessSolicitationApprovals,
    CanCreateSolicitationWithoutProject,
    CanPublishSetorSolicitacao,
    CanUseGcal,
    user_has_policy,
)
from .serializers import SolicitacaoSerializer
from .serializers.campos import ListaComTeto
from .services.availability_service import coordenador_ocupante
from .services.choque_horario import CASO_ONLINE
from .services.evento_sem_projeto import CAPACIDADE as CAPACIDADE_SEM_PROJETO
from .services.evento_sem_projeto import MSG_SO_QUEM_CRIA, q_gerencia_do_evento_in, q_rotulo_do_setor, sem_projeto
from .services.solicitacao_approval import (
    approve_solicitacao,
    batch_approve_solicitacoes,
    batch_reject_solicitacoes,
    reject_solicitacao,
)
from .services.solicitacao_availability import GuardResult, resumo_das_confirmacoes
from .services.solicitacao_create import resolve_initial_status
from .services.solicitacao_exclusao import (
    esta_no_google,
    ids_ja_decididas,
    ids_so_reprovadas_antes,
    motivo_da_decisao_agora,
    motivo_que_impede_excluir,
    tem_decisao_humana,
)
from .services.solicitacao_filtros_lista import filtrar_lista_de_eventos
from .services.solicitacao_historico import exigir_data_gravavel, exigir_evento_gravavel
from .services.solicitacao_projetos import ids_dos_projetos, q_tem_projeto
from .services.solicitacao_publish import (
    MSG_LINHA_OCUPADA,
    atualizacao_pendente_q,
    cancel_from_gcal,
)
from .services.solicitacao_publish import cancelar_na_agenda as cancelar_na_agenda_service
from .services.solicitacao_publish import (
    conteudo_no_google,
)
from .services.solicitacao_publish import preview_gcal as preview_gcal_service
from .services.solicitacao_publish import (
    publicado_no_google,
    publish_to_gcal,
    remover_do_google_agora,
    resync_to_gcal,
)
from .services.solicitacao_reenvio import reenviar_solicitacao
from .services.solicitacao_scope import (
    can_publish_solicitacao,
    participantes_fora_da_gerencia,
    projeto_fora_da_gerencia,
    projeto_fora_do_alcance_da_restrita,
    q_das_proprias,
    scope_publishable_solicitacoes,
    scope_solicitacoes,
)
from .services.visibilidade_ano import q_visivel_solicitacao
from .utils.net import get_client_ip

logger = logging.getLogger(__name__)

_AVISO_EVENTO_NAO_ACHADO_NO_GOOGLE = (
    "Evento excluído do sistema, mas ele não foi achado no Google Agenda. Se ainda aparecer lá, apague-o direto no "
    "Google Agenda."
)
# Excluir de formação cujo evento já tinha saído do Google (ou nunca chegou lá): nada foi marcado, e a tela não pode
# dizer que ele ficou lá com (CANCELADO) (revisão da rodada 6).
_AVISO_EVENTO_JA_SAIU_DO_GOOGLE = (
    "Evento excluído do sistema. Ele não estava no Google Agenda, então nada foi marcado lá."
)


class _ExtraParticipantsSerializer(serializers.Serializer):
    """
    M10-04 (#1626): valida o shape de `extra_participants` antes de materializar
    Participation.

    Sem isso, o payload era lido cru de request.data: um item não-string em
    *_emails estourava `.strip()` (500), listas gigantes não tinham limite, e
    e-mails inválidos viravam guest_email. Aqui cada lista é de tamanho limitado,
    ids são inteiros positivos e e-mails passam por EmailField (normalizados).
    `ListaComTeto`: o teto vale antes de validar cada item (revisão do F2, scan 16/10/2026).
    """

    _MAX = 200
    coordenador_id = serializers.IntegerField(required=False, allow_null=True)
    formador_ids = ListaComTeto(
        child=serializers.IntegerField(min_value=1), required=False, default=list, max_length=_MAX
    )
    formador_emails = ListaComTeto(child=serializers.EmailField(), required=False, default=list, max_length=_MAX)
    coord_acompanha_ids = ListaComTeto(
        child=serializers.IntegerField(min_value=1), required=False, default=list, max_length=_MAX
    )
    coord_acompanha_emails = ListaComTeto(child=serializers.EmailField(), required=False, default=list, max_length=_MAX)

    _MSG_COORDENADOR_REPETIDO = "O mesmo coordenador foi escolhido mais de uma vez."
    _MSG_COORDENADOR_POR_EMAIL = "Escolha os coordenadores pelo cadastro; e-mail solto não vale para coordenador."

    def validate_coord_acompanha_ids(self, value: list[int]) -> list[int]:
        """Coordenadores além do responsável (decisão do dono, 03/11/2026): sem repetir entre si."""
        if len(set(value)) != len(value):
            raise serializers.ValidationError(self._MSG_COORDENADOR_REPETIDO)
        return value

    def validate_coord_acompanha_emails(self, value: list[str]) -> list[str]:
        """Coordenador precisa do papel na gerência do projeto: convidado só por e-mail não tem."""
        if value:
            raise serializers.ValidationError(self._MSG_COORDENADOR_POR_EMAIL)
        return value


# Teto de chaves por requisição: o lote de aprovação (100) com folga de várias pessoas e choques por evento.
_MAX_CHAVES = 2000


class _ConfirmarAlertasSerializer(serializers.Serializer):
    """`confirmar_alertas` (RD-01): as chaves dos avisos de choque de horário que quem salva confirmou.

    Lista, e não sim/não: um aviso que quem salva não viu nunca é aceito.
    """

    confirmar_alertas = ListaComTeto(
        child=serializers.CharField(max_length=64), required=False, default=list, max_length=_MAX_CHAVES
    )


def _chaves_confirmadas(data: Any) -> set[str]:
    entrada = _ConfirmarAlertasSerializer(data=data)
    entrada.is_valid(raise_exception=True)
    return set(entrada.validated_data["confirmar_alertas"])


def _justificativa_da_decisao(data: Any) -> str:
    """O motivo do corpo da reprovação: `reason` ou `justificativa`. O que não é texto vale como ausente, e o
    serviço (`exigir_justificativa`) recusa com 400."""
    bruto = (data.get("reason") or data.get("justificativa")) if isinstance(data, Mapping) else None
    return bruto if isinstance(bruto, str) else ""


def _choque_online_novo(guarda: GuardResult, *, era_online: bool, ficou_online: bool) -> bool:
    """A própria edição criou o choque online: o evento passou a ser online e há aviso, ainda não confirmado, com
    outro evento que não é online. Os outros modos de a edição criar choque (data, horário, pessoas, projeto,
    município) são campo material e já voltam para aprovação. O choque antigo, nunca confirmado, não reabre a
    aprovação.
    """
    return (
        not era_online
        and ficou_online
        and any(
            a.caso == CASO_ONLINE and not a.confirmado and not a.outro_online
            for pessoa in guarda.avisos
            for a in pessoa.avisos
        )
    )


def _campos_materiais(
    solicitacao: Solicitacao, formador_ids: set[int | None], coordenador_ids: set[int | None]
) -> dict[str, Any]:
    """O que a aprovação SUPER aprovou: os projetos (M10-02/#1624; o conjunto das vagas, #2036 e VIR-17: pôr,
    trocar ou tirar o 2º ou o 3º muda, trocar a ordem das vagas não) mais data, horário, município e
    formadores (decisão do dono, 14/10/2026) e os coordenadores além do responsável (ocupam a agenda;
    decisão do dono, 03/11/2026) e o responsável que acompanha (quem ele ocupa na agenda; trocar ou
    passar a acompanhar ou não muda a agenda, decisão do dono de 04/11/2026). Observação, local e evento
    online ficam de fora. Datas comparadas como instante (o mesmo horário em outro fuso não é mudança)."""
    ocupante = coordenador_ocupante(solicitacao)
    return {
        "projetos": ids_dos_projetos(solicitacao),
        "municipio": solicitacao.municipio_id,
        "inicio": solicitacao.inicio,
        "fim": solicitacao.fim,
        "formadores": frozenset(formador_ids),
        "coordenadores": frozenset(coordenador_ids),
        "responsavel_que_acompanha": ocupante.pk if ocupante is not None else None,
    }


def _ids_no_papel(solicitacao: Solicitacao, papel: str) -> set[int | None]:
    from .models import Participation

    return set(Participation.objects.filter(solicitacao=solicitacao, role=papel).values_list("usuario_id", flat=True))


def _rebaixar_se_mudou_campo_material(
    solicitacao: Solicitacao, antes: dict[str, Any], *, sem_compra: bool = False
) -> list[str]:
    """Regra única de reaprovação (adendo da PA-04; sem ela a edição lavaria a aprovação, CP-02):
    aprovada cujo fluxo exige aprovação (`resolve_initial_status` → pendente) e que teve campo
    material mudado volta para `pendente`.
    NAO_SUPER e quem não está aprovada não mudam, salvo `sem_compra` (a edição levou o par a um sem
    compra; pedido do dono, 03/11/2026): aí o fluxo exige aprovação. Só troca o status: não toca no
    Google Agenda. `PENDING` nem chega aqui (o serializer recusa editar). No evento que está no Google
    (`publicado_no_google`) o `perform_update` desfaz a edição que o rebaixaria. Devolve os campos que
    mudaram."""
    if solicitacao.status != "aprovado":
        return []
    # Evento sem projeto (17/12/2026): não há aprovação da Superintendência a refazer; ele segue aprovado.
    if sem_projeto(solicitacao):
        return []
    if resolve_initial_status(projeto=solicitacao.projeto, sem_compra=sem_compra).status != "pendente":
        return []
    depois = _campos_materiais(
        solicitacao, _ids_no_papel(solicitacao, "FORMADOR"), _ids_no_papel(solicitacao, "COORD_ACOMPANHA")
    )
    mudaram = [campo for campo, valor in antes.items() if depois[campo] != valor]
    # Sem projeto o fluxo é NAO_SUPER (`get_fluxo`): só o M10-02 (o projeto mudou) rebaixa.
    if solicitacao.projeto_id is None and "projetos" not in mudaram:
        return []
    if mudaram:
        solicitacao.status = "pendente"
        solicitacao.save(update_fields=["status"])
    return mudaram


def _projeto_saiu_do_super_depois_da_aprovacao(solicitacao: Solicitacao, projeto_ids: set[int | None]) -> bool:
    """PA-04 (PR 10, decisão 5 do dono: troca de fluxo com registro): algum dos projetos (o de origem e
    o de destino de uma edição) teve troca de fluxo saindo do SUPER (AuditLog `model_name="Projeto"`)
    depois da última aprovação da solicitação, ou da criação dela se não há APPROVE registrado. Até 2
    consultas."""
    ids = [projeto_id for projeto_id in projeto_ids if projeto_id is not None]
    if not ids:
        return False
    ultima_aprovacao: datetime | None = AuditLog.objects.filter(
        model_name="Solicitacao", action=AuditLog.Action.APPROVE, details__solicitacao_id=solicitacao.pk
    ).aggregate(ultima=Max("created_at"))["ultima"]
    desde = max(solicitacao.created_at, ultima_aprovacao) if ultima_aprovacao else solicitacao.created_at
    return AuditLog.objects.filter(
        model_name="Projeto", details__projeto_id__in=ids, details__fluxo__old="SUPER", created_at__gte=desde
    ).exists()


def _batch_response_schema(contador: str) -> dict[str, Any]:
    """Schema OpenAPI da resposta dos lotes: contador + errors[{id, detail, code?, blocked_participants?, alertas?}].

    `code` (PR B1) vem em decisão própria, fora do escopo e conflito de agenda; neste último o item
    traz também `blocked_participants` (quem está bloqueado e por quê), como na aprovação individual.
    Na aprovação, o item `alertas_a_confirmar` traz `alertas` (choques de horário a confirmar).
    """
    return {
        "type": "object",
        "properties": {
            contador: {"type": "integer"},
            "errors": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "id": {"type": "integer"},
                        "detail": {"type": "string"},
                        "code": {
                            "type": "string",
                            "enum": [
                                "self_approval_forbidden",
                                "altered_account_approval_forbidden",
                                "approver_account_altered_by_author_forbidden",
                                "accounts_altered_by_same_person_forbidden",
                                "edited_by_approver_forbidden",
                                "out_of_approval_scope",
                                "availability_conflict",
                                "alertas_a_confirmar",
                            ],
                        },
                        "blocked_participants": {"type": "array", "items": {"type": "object"}},
                        "alertas": {"type": "array", "items": {"type": "object"}},
                    },
                    "required": ["id", "detail"],
                },
            },
        },
    }


class _SolicitacaoOrderingFilter(OrderingFilter):
    """
    `?ordering=proximidade` (tela de Aprovações): de hoje em diante, do mais próximo
    ao mais distante; depois os passados, do mais recente ao mais antigo. Nada é
    escondido — só muda a ordem. "Hoje" é o início do dia em America/Fortaleza
    (`TIME_ZONE`). Qualquer outro valor segue o `OrderingFilter` padrão (default
    `-inicio` e `ordering_fields` intactos).
    """

    PROXIMIDADE = "proximidade"

    def filter_queryset(self, request, queryset, view):
        if request.query_params.get(self.ordering_param) != self.PROXIMIDADE:
            return super().filter_queryset(request, queryset, view)
        hoje = timezone.localtime().replace(hour=0, minute=0, second=0, microsecond=0)
        return queryset.annotate(
            ja_passou=Case(When(inicio__lt=hoje, then=Value(1)), default=Value(0), output_field=IntegerField())
        ).order_by(
            "ja_passou",
            Case(When(ja_passou=0, then=F("inicio"))).asc(nulls_last=True),
            F("inicio").desc(),
            "id",
        )


# Lote de criação (decisão do dono, 28/10): a transação segura o lock de todas as pessoas do lote
# enquanto cada evento passa por escopo, compra e participantes. Subir aqui se o uso pedir.
MAX_EVENTOS_LOTE = 10


class _LoteSerializer(serializers.Serializer):
    """Corpo do POST /solicitacoes/lote/: `eventos`, lista de 1 a `MAX_EVENTOS_LOTE` objetos.

    Só o formato da lista. Cada objeto é o payload do POST de 1 evento e passa pelo
    `SolicitacaoSerializer` um a um (nunca `many=True`: a Regra 5 lê o `initial_data` do evento).
    `ListaComTeto`: lista acima do teto recusada antes de olhar os itens.
    """

    eventos = ListaComTeto(child=serializers.DictField(), min_length=1, max_length=MAX_EVENTOS_LOTE)


def _mensagens(detalhe: Any) -> list[str]:
    """As mensagens de um `ValidationError.detail` (dict, lista ou texto), achatadas em ordem."""
    if isinstance(detalhe, dict):
        return [m for valor in detalhe.values() for m in _mensagens(valor)]
    if isinstance(detalhe, list):
        return [m for valor in detalhe for m in _mensagens(valor)]
    return [str(detalhe)]


def _erro_do_evento(indice: int, exc: serializers.ValidationError | APIError) -> dict[str, Any]:
    """Erro de um evento do lote, no formato dos itens do batch-approve.

    `serializers.ValidationError` → `VALIDATION_ERROR` com `errors` por campo (as chaves de sempre do
    POST de 1 evento). `APIError` → o `code` e a mensagem dele; no conflito de agenda,
    `blocked_participants` no topo do item (como no batch-approve); no choque de horário a confirmar,
    `alertas`; senão `errors` com os detalhes.
    """
    if isinstance(exc, APIError):
        item: dict[str, Any] = {"indice": indice, "code": exc.code, "detail": exc.message}
        if exc.code == "availability_conflict":
            item["blocked_participants"] = exc.details.get("blocked_participants", [])
        elif exc.code == "alertas_a_confirmar":
            item["alertas"] = exc.details["alertas"]
        elif exc.details:
            item["errors"] = exc.details
        return item
    detalhe = exc.detail
    erros = detalhe if isinstance(detalhe, dict) else {"non_field_errors": _mensagens(detalhe)}
    return {
        "indice": indice,
        "code": "VALIDATION_ERROR",
        "detail": "; ".join(_mensagens(detalhe)) or "Erro de validação.",
        "errors": erros,
    }


class _BatchIdsSerializer(_ConfirmarAlertasSerializer):
    """
    M11-04 (#1650): valida o TIPO do corpo das ações batch-approve/batch-reject.

    Sem esta validação, `ids` chegava cru ao serviço, que só checava falsiness e
    tamanho: uma string `"8910"` era iterada por `id__in` decompondo em dígitos
    (aprova alvos não nomeados 8/9/1/0) e um int escalar estourava `len()` (500).

    Escopo deliberado: valida apenas que `ids` é uma LISTA de inteiros positivos.
    Vazio e limite (>100) continuam a cargo do serviço (`batch_*_solicitacoes`),
    preservando as mensagens de contrato ("obrigatório" / limite de 100).
    `confirmar_alertas` (RD-01) só vale no batch-approve; o batch-reject ignora.
    """

    ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        allow_empty=True,
    )


@extend_schema_view(
    list=extend_schema(
        summary="Lista solicitações",
        description="Retorna lista paginada de solicitações filtradas por status, projeto, etc.",
        parameters=[
            OpenApiParameter(
                "status", OpenApiTypes.STR, description="Filtrar por status (pendente/aprovado/reprovado)"
            ),
            OpenApiParameter(
                "flow",
                OpenApiTypes.STR,
                description=(
                    "Fluxo do projeto: `SUPER`, `NAO_SUPER` ou `SEM_PROJETO` (o evento de tipo sem projeto, do setor "
                    "de quem criou; a 3ª lista da Pré-agenda). Aceita vários, separados por vírgula."
                ),
            ),
            OpenApiParameter(
                "mine",
                OpenApiTypes.BOOL,
                description="Se true, só as próprias: criadas por ele ou de que é o responsável onde coordena",
            ),
            OpenApiParameter(
                "search", OpenApiTypes.STR, description="Busca textual em usuário, município, observações"
            ),
            OpenApiParameter(
                "ordering",
                OpenApiTypes.STR,
                description="`inicio`, `fim`, `id` (`-` inverte; default `-inicio`) ou `proximidade` (futuros, depois passados)",
            ),
            OpenApiParameter(
                "publishable",
                OpenApiTypes.BOOL,
                description="Se true, retorna só as solicitações que o usuário pode publicar no Google Agenda",
            ),
            OpenApiParameter(
                "atualizacao_pendente",
                OpenApiTypes.BOOL,
                description=(
                    "Se true, retorna só os eventos no Google com edição ainda não enviada para lá (aprovados, não "
                    "terminados e não cancelados na agenda)"
                ),
            ),
            # Tela "Todos os Eventos" (22/12/2026): `services/solicitacao_filtros_lista.py`. Só a lista lê estes.
            # Valor fora do formato é 400; id que não existe é lista vazia. Só restringem o que o escopo deixa ver.
            OpenApiParameter("projeto", OpenApiTypes.INT, description="Eventos com este projeto em qualquer das vagas"),
            OpenApiParameter("municipio", OpenApiTypes.INT, description="Eventos deste município"),
            OpenApiParameter("uf", OpenApiTypes.STR, description="UF do município do evento (duas letras)"),
            OpenApiParameter("tipo_evento", OpenApiTypes.INT, description="Eventos deste tipo"),
            OpenApiParameter("formador", OpenApiTypes.INT, description="Eventos em que a pessoa é formadora"),
            OpenApiParameter(
                "coordenador",
                OpenApiTypes.INT,
                description="Eventos em que a pessoa é a coordenadora responsável ou acompanha como coordenadora",
            ),
            OpenApiParameter(
                "gcal",
                OpenApiTypes.STR,
                enum=["sim", "nao", "cancelado", "pendente"],
                description=(
                    "Google Agenda: `sim` (na agenda, não cancelado), `nao` (fora da agenda, não cancelado), "
                    "`cancelado` (cancelado na agenda) ou `pendente` (edição que o Google ainda não mostra)"
                ),
            ),
            OpenApiParameter("online", OpenApiTypes.BOOL, description="`true` só os online, `false` só os presenciais"),
        ],
        responses={200: SolicitacaoSerializer(many=True), **COMMON_ERROR_RESPONSES},
        tags=["solicitacoes"],
    ),
    retrieve=extend_schema(
        summary="Detalhe da solicitação",
        description="Retorna detalhes completos de uma solicitação específica.",
        responses={200: SolicitacaoSerializer, **COMMON_ERROR_RESPONSES},
        tags=["solicitacoes"],
    ),
    create=extend_schema(
        summary="Criar solicitação",
        description="""Cria uma solicitação de evento.

## Fluxo
1. A tela Nova Solicitação é uma página única com um cartão por horário e envia sempre por
   `POST /api/solicitacoes/lote/` (1 a N eventos, tudo ou nada). Este endpoint cria um evento só.
2. Backend valida disponibilidade (RD-01~08) de formadores, coordenadores além do responsável e do
   responsável que acompanha.
3. Status inicial: `pendente` (SUPER, ou par sem compra) ou `aprovado` (NAO_SUPER, ou o tipo sem projeto)
   conforme PA-01 (o fluxo SUPER nunca auto-aprova).
4. `coordenador` é o responsável (sem ele, quem cria, se coordena na gerência do projeto). Só ele
   ganha a linha COORDENADOR (convite do Google); quem cadastra para outra pessoa não.
5. `projeto` é obrigatório quando o tipo de evento leva projeto. No tipo que não leva (`exige_projeto=false`
   em `/api/lookup/tipos-evento/`; a formação nunca) o evento vai sem `projeto`, `projeto_2` e `projeto_3`,
   com `gerencia` (o setor onde a função de quem cria tem a capacidade `create_solicitation_without_project`),
   nasce `aprovado`, do setor de quem criou, e leva só quem criou. A capacidade exigida é a do tipo de cada
   evento (`create_solicitation` ou `create_solicitation_without_project`; sem ela, 403).

## Exemplo curl
```bash
curl -X POST /api/solicitacoes/ \\
  -H "Content-Type: application/json" \\
  -H "X-CSRFToken: $CSRF" \\
  -d '{"municipio": 1, "projeto": 1, "tipo_evento": 1, "inicio": "2026-01-20T09:00:00-03:00",
       "fim": "2026-01-20T12:00:00-03:00", "coordenador": 7, "coordenador_acompanha": false,
       "extra_participants": {"formador_ids": [12], "coord_acompanha_ids": []}}'
```
""",
        request=SolicitacaoSerializer,
        responses={201: SolicitacaoSerializer, **COMMON_ERROR_RESPONSES},
        examples=[
            SOLICITACAO_CREATE_PRESENCIAL_EXAMPLE,
            SOLICITACAO_CREATE_ONLINE_EXAMPLE,
            SOLICITACAO_CREATED_EXAMPLE,
        ],
        tags=["solicitacoes"],
    ),
    update=extend_schema(
        summary="Atualizar solicitação",
        description="Atualiza todos os campos de uma solicitação. Requer ser o proprietário ou ter privilégio especial.",
        request=SolicitacaoSerializer,
        responses={200: SolicitacaoSerializer, **COMMON_ERROR_RESPONSES},
        tags=["solicitacoes"],
    ),
    partial_update=extend_schema(
        summary="Atualizar parcialmente",
        description="Atualiza campos específicos de uma solicitação.",
        request=SolicitacaoSerializer,
        responses={200: SolicitacaoSerializer, **COMMON_ERROR_RESPONSES},
        tags=["solicitacoes"],
    ),
    destroy=extend_schema(
        summary="Excluir solicitação",
        description=(
            "Remove uma solicitação. Requer ser o proprietário ou ter privilégio especial. Responde 204 sem corpo; "
            "200 com `aviso` quando a exclusão concluiu com algo a dizer (evento já cancelado na agenda que não foi "
            "achado no Google, ou evento de formação que não estava no Google e por isso não foi marcado)."
        ),
        responses={
            204: None,
            200: inline_serializer("SolicitacaoExclusaoAviso", fields={"aviso": serializers.CharField()}),
            **COMMON_ERROR_RESPONSES,
        },
        tags=["solicitacoes"],
    ),
)
class SolicitacaoViewSet(viewsets.ModelViewSet):
    """
    ViewSet para Solicitações de Evento.

    PA-01: o fluxo SUPER nunca auto-aprova (nasce pendente). As auto-aprovações são as explícitas de
    `resolve_initial_status`: a de projeto NAO_SUPER e, desde 17/12/2026, a do evento de tipo sem projeto
    (`TipoEvento.exige_projeto=False`, do setor de quem criou; a formação sempre leva projeto).
    PA-02 (Adaptada): aprovar/reprovar exige a policy `access_solicitation_approvals`
    (CanAccessSolicitationApprovals) — GERENTE vigente na gerência SUPERINTENDENCIA
    (vínculo), o DAT ou o Controle pela capacidade `approve_solicitation` (pacote do
    perfil, PR 10 e PR 11) ou superuser (SSOT `solicitation_approval_basis`).
    Segregação (PR B1, PR 10): ninguém decide a própria solicitação, a de autor cuja conta
    alterou nos últimos 30 dias nem a que editou em campo material; superuser pode, marcado
    no AuditLog.
    Criar: capacidade `create_solicitation`, que vem do papel vigente COORDENADOR, GERENTE ou
    APOIO (`DIREITOS_PAPEL`, PR 8) ou do pacote ADMIN_OPERACIONAL (DAT); desde o PR 9, quem
    cria pelo papel só cria em projeto da gerência onde atua (o DAT, em qualquer projeto). O evento de
    tipo sem projeto pede `create_solicitation_without_project` (17/12/2026), no setor onde a função
    de quem cria a tem. Editar: quem criou, a gestora do setor, o DAT e o superusuário (o Controle só
    exclui). Publicar no Google: Controle, DAT, a Apoio do setor e, só no evento sem projeto, quem o criou.
    """

    queryset = Solicitacao.objects.select_related(
        "usuario",
        "municipio",
        "tipo_evento",
        "projeto",
        "projeto_2",
        "projeto_3",
        "projeto__projeto_geral",
        "coordenador",
    )
    serializer_class = SolicitacaoSerializer
    permission_classes = [IsAuthenticated]

    filter_backends = [DjangoFilterBackend, SearchFilter, _SolicitacaoOrderingFilter]
    filterset_fields = []  # PR15: status handled manually in get_queryset with alias mapping
    # S5 (C10): sem `usuario__username` (o login é o CPF; buscar por pedaço dele seria oráculo).
    search_fields = [
        "usuario__first_name",
        "usuario__last_name",
        "municipio__nome",
        "observacoes",
    ]
    ordering_fields = ["inicio", "fim", "id"]
    ordering = ["-inicio"]

    def get_permissions(self):
        # Actions com permission_classes específicas definidas no decorator
        # Não sobrescrever nesses casos - usar super() para pegar do decorator
        actions_with_custom_permissions = [
            "approve",
            "reject",
            "preview_gcal",
            "publish",
            "resync_gcal",
            "cancel_gcal",
            "cancelar_na_agenda",
            "batch_approve",
            "batch_reject",
        ]
        if self.action in actions_with_custom_permissions:
            return super().get_permissions()
        if self.action in ("create", "lote"):
            # Eventos sem projeto (17/12/2026): quem só tem a capacidade nova também entra; o serializer confere a
            # capacidade do TIPO de cada evento (403 para o tipo que a pessoa não pode criar).
            return [HasPerm("create_solicitation") | HasPerm(CAPACIDADE_SEM_PROJETO)]
        if self.action in ["update", "partial_update", "reenviar"]:
            return [IsOwnerOrPrivileged()]
        if self.action == "destroy":
            return [PodeExcluirSolicitacao()]
        return [IsAuthenticated()]

    def get_queryset(self) -> QuerySet:
        # PR15: Filtro mine força filtro por usuário (mesmo para superusers)
        mine = self.request.query_params.get("mine")

        # Base queryset (permissões)
        if mine == "true":
            # Forçar filtro por usuário atual: as que criou e aquelas em que é o responsável.
            # Virada de ano: o autor do evento de 2026 também deixa de vê-lo (D1); o ano soma-se (AND) às próprias.
            qs = (
                Solicitacao.objects.filter(q_das_proprias(self.request.user), q_visivel_solicitacao(self.request.user))
                .select_related(
                    "usuario",
                    "municipio",
                    "tipo_evento",
                    "projeto",
                    "projeto_2",
                    "projeto_3",
                    "projeto__projeto_geral",
                    "gerencia",
                    "coordenador",
                    "formador_avaliado",
                )
                .prefetch_related("participations__usuario")
            )
        # M10-01 (#1623): escopo ator×gerência (SSOT `scope_solicitacoes`, regra no
        # docstring de `services/solicitacao_scope.py`). GLOBAL (superuser, `_GLOBAL_CAPS`
        # do pacote ou quem aprova por `access_solicitation_approvals`) vê tudo; GESTORA
        # não-global = papel GERENTE vigente (`_e_gestora`): as gerências dela + as
        # próprias; APOIO soma as aprovadas das gerências onde é APOIO; DEMAIS veem só
        # as próprias (`q_das_proprias`: criadas e de que é o responsável).
        else:
            # `projeto__gerencia`: o `pode_excluir` da aprovadora restrita lê a gerência do projeto SUPER
            # (`projeto_no_escopo_da_superintendencia`); sem o join, seria uma consulta por linha.
            base = Solicitacao.objects.select_related(
                "usuario",
                "municipio",
                "tipo_evento",
                "projeto",
                "projeto_2",
                "projeto_3",
                "projeto__gerencia",
                "gerencia",
                "coordenador",
                "formador_avaliado",
            ).prefetch_related("participations__usuario")
            qs = scope_solicitacoes(base, self.request.user)

        # Filtros da tela "Todos os Eventos" (22/12/2026): só a lista, e só restringem o que o escopo acima deixou ver.
        qs = filtrar_lista_de_eventos(qs, self.request.query_params, acao=self.action)

        # #1656: `?publishable=true` = só o que a pessoa pode publicar no Google (mesma
        # regra da guarda de objeto das 4 ações GCal — a lista nunca oferece o que elas recusam).
        if self.request.query_params.get("publishable") == "true":
            qs = scope_publishable_solicitacoes(qs, self.request.user)

        # Edições que o Google ainda não mostra (11/12/2026): o que quem publica tem a enviar.
        if self.request.query_params.get("atualizacao_pendente") == "true":
            qs = qs.filter(atualizacao_pendente_q())

        # PR15: Filtros adicionais via query params
        sector = self.request.query_params.get("sector")
        gerencia_id = self.request.query_params.get("gerencia_id")
        date_from = self.request.query_params.get("date_from")
        date_to = self.request.query_params.get("date_to")
        q = self.request.query_params.get("q")
        flow = self.request.query_params.get("flow")  # PR15: SUPER ou NAO_SUPER
        status_filter = self.request.query_params.get("status")  # PR15: alias em inglês

        # PR15: Mapear status alias (inglês → português)
        STATUS_MAP = {"pending": "pendente", "approved": "aprovado", "rejected": "reprovado"}

        if status_filter:
            # Aceitar tanto alias em inglês quanto português
            mapped_status = STATUS_MAP.get(status_filter, status_filter)
            qs = qs.filter(status=mapped_status)

        # PR15: Filtro por fluxo do projeto. Aceita vários, separados por vírgula: a tela de Aprovações
        # pede `SUPER,NAO_SUPER` (o NAO_SUPER pendente é o sem compra; pedido do dono, 03/11/2026).
        if flow:
            fluxos = flow.split(",")
            if "SEM_PROJETO" in fluxos:
                # Eventos sem projeto (17/12/2026): a 3ª lista da Pré-agenda. A marca é o setor próprio preenchido,
                # nunca `projeto__isnull` (o legado sem projeto dos importadores não entra).
                qs = qs.filter(
                    Q(projeto__fluxo__in=[f for f in fluxos if f != "SEM_PROJETO"]) | Q(gerencia__isnull=False)
                )
            else:
                qs = qs.filter(projeto__fluxo__in=fluxos)

        # Histórico da fila de Aprovações (Aprovadas e Reprovadas): o SUPER, ou o que teve decisão de pessoa
        # (o NAO_SUPER sem compra que foi para aprovação), sem o NAO_SUPER auto-aprovado (03/11/2026).
        if self.request.query_params.get("com_decisao") == "true":
            qs = qs.filter(Q(projeto__fluxo="SUPER") | tem_decisao_humana())

        if sector:
            # #1164: filtra por SETOR REAL (projeto.gerencia.nome_setor), não por
            # substring no nome do projeto — que fazia um projeto Fluir chamado
            # "Vidas ..." aparecer indevidamente em ?sector=Vidas.
            qs = qs.filter(
                Q(projeto__gerencia__nome_setor__iexact=sector)
                | Q(projeto__isnull=True, gerencia__nome_setor__iexact=sector)
            )

        # PR A: filtro por gerência (id) — o mesmo do resumo GCal da PreAgenda
        # (`_apply_common_filters`), para lista e KPIs contarem o mesmo conjunto.
        if gerencia_id and gerencia_id.isdecimal():  # isdigit() aceita "²", que int() rejeita
            qs = qs.filter(q_gerencia_do_evento_in({int(gerencia_id)}))

        if date_from:
            try:
                from datetime import date

                date_from_parsed = date.fromisoformat(date_from)
                qs = qs.filter(inicio__date__gte=date_from_parsed)
            except (ValueError, TypeError):
                pass  # Ignore invalid date format

        if date_to:
            try:
                from datetime import date

                date_to_parsed = date.fromisoformat(date_to)
                qs = qs.filter(inicio__date__lte=date_to_parsed)
            except (ValueError, TypeError):
                pass  # Ignore invalid date format

        if q:
            # Os dois projetos do evento (#2036): FK, então o OR não duplica linha.
            qs = qs.filter(
                Q(municipio__nome__icontains=q)
                | q_tem_projeto(nome__icontains=q)
                | Q(tipo_evento__nome__icontains=q)
                | Q(observacoes__icontains=q)
                | Q(usuario__first_name__icontains=q)
                | Q(usuario__last_name__icontains=q)
                | q_rotulo_do_setor(q)
            )

        # DEF-30 (ART-20): a edição relê a linha travada e espera a task do Google que a trava (publicação,
        # nova tentativa, cancelamento); as regras de edição do serializer (PENDING, evento no Google)
        # veem o que a task gravou, e o save da linha inteira não desfaz o PUBLISHED. Só editar: aprovar e
        # recusar são PATCH fora de transação, e o apagar tira do Google fora dela (e relê com trava no
        # `perform_destroy`). `of=self`: o select_related de FK opcional vira OUTER JOIN, e o FOR UPDATE
        # no lado nulo dá erro.
        if self.action in ("update", "partial_update"):
            qs = qs.select_for_update(of=("self",))

        return qs

    def perform_create(self, serializer):
        """
        Cria solicitação e define status baseado no fluxo do projeto:
        - SUPER: status='pendente' (requer aprovação manual)
        - NAO_SUPER: status='aprovado' (auto-aprovado)
        - par sem compra, quem cria não é isento (pedido do dono, 03/11/2026): 'pendente' em qualquer fluxo

        PR15: Suporta extra_participants para criar Participation automaticamente.

        #1452: a disponibilidade é checada para TODOS os participantes, não só para quem
        cria. Por isso a checagem roda depois de gravar as Participation, dentro da mesma
        transação: o guard lê a tabela, e um conflito desfaz o evento inteiro.
        """
        from django.db import transaction

        from .services.solicitacao_availability import enforce_solicitacao_availability

        projeto = serializer.validated_data.get("projeto")
        chaves = _chaves_confirmadas(self.request.data)
        coordenador, initial_status = self._preparar_criacao(serializer)

        with transaction.atomic():
            instance = self._gravar_evento(
                serializer, self.request.data.get("extra_participants", {}), coordenador, initial_status
            )
            guarda = enforce_solicitacao_availability(
                instance, action="create", usuario=self.request.user, confirmar_alertas=chaves, por=self.request.user.id
            )
            self._fechar_evento(instance, initial_status, confirmados=guarda.confirmados_agora)

        logger.info(
            "solicitacao_initial_status_decided",
            extra={
                "event": "solicitacao_initial_status_decided",
                "user_id": self.request.user.id,
                "solicitacao_id": instance.id,
                "projeto_id": getattr(projeto, "id", None),
                "projeto_fluxo": initial_status.fluxo,
                "initial_status": initial_status.status,
                "reason": initial_status.reason,
            },
        )

    def _preparar_criacao(self, serializer):
        """Antes de gravar: escopo do projeto (PR 9 e alcance da aprovadora), coordenador responsável e
        status inicial (PA-01). Tudo levanta `serializers.ValidationError`; nada é gravado aqui.

        Returns:
            (coordenador responsável, `InitialStatusDecision`)
        """
        # Virada de ano: criar para dentro do histórico é escrever nele (só o DAT e o superusuário gravam, com a chave de reserva ligada).
        exigir_data_gravavel(
            self.request.user, serializer.validated_data.get("inicio"), serializer.validated_data.get("fim")
        )
        projeto = serializer.validated_data.get("projeto")
        if serializer.validated_data.get("gerencia") is not None:
            # Evento sem projeto (17/12/2026): só o serializer o deixa chegar aqui (tipo sem projeto, capacidade e setor
            # conferidos). O setor é um onde a função de quem cria tem a capacidade (a restrita da Superintendência também) e
            # o responsável é quem cria: não há projeto para o escopo, nem coordenador a resolver, nem compra.
            return self.request.user, resolve_initial_status(projeto=None, sem_projeto=True)
        # PR 9: o projeto tem que ser de uma gerência onde quem cria tem papel G/C/A.
        self._assert_projeto_na_gerencia(projeto)
        self._assert_projeto_no_alcance_da_aprovadora(projeto)
        for vaga in ("projeto_2", "projeto_3"):
            self._assert_outro_projeto(serializer.validated_data.get(vaga), vaga)
        coordenador = self._resolver_coordenador_responsavel(serializer.validated_data.get("coordenador"), projeto)
        sem_compra = getattr(serializer, "par_sem_compra", False)
        return coordenador, resolve_initial_status(projeto=projeto, sem_compra=sem_compra)

    def _so_quem_cria(self, extra_participants):
        """Evento sem projeto (17/12/2026), 1ª versão: só quem cria participa. Formador ou coordenador escolhido (por id
        ou e-mail) é 400 no campo `extra_participants`; listas vazias não pedem nada."""
        if isinstance(extra_participants, dict) and any(
            extra_participants.get(chave)
            for chave in ("formador_ids", "formador_emails", "coord_acompanha_ids", "coord_acompanha_emails")
        ):
            raise serializers.ValidationError({"extra_participants": [MSG_SO_QUEM_CRIA]})

    def _gravar_evento(self, serializer, extra_participants, coordenador, initial_status):
        """Grava o evento e as Participation. Requer transação aberta (a checagem de agenda vem depois).

        `extra_participants` chega por argumento: no lote cada evento traz o seu.
        """
        from .models import Participation
        from .services.avaliacao_formador import validar_avaliacao_formador

        # ASQ-002: status inicial decidido em camada de serviço (não no model.save()).
        if serializer.validated_data.get("gerencia") is not None:
            self._so_quem_cria(extra_participants)
        instance = serializer.save(usuario=self.request.user, status=initial_status.status, coordenador=coordenador)

        # PR15: Processar extra_participants
        # M10-04 (#1626): valida o shape antes de materializar Participation —
        # mata o 500 em payload malformado, limita o tamanho e normaliza e-mails.
        if extra_participants:
            extra_serializer = _ExtraParticipantsSerializer(data=extra_participants)
            extra_serializer.is_valid(raise_exception=True)
            self._create_participants(instance, extra_serializer.validated_data)

        # Convite do Google para o responsável, mesmo que não acompanhe (decisão do dono,
        # 05/10/2026). O papel COORDENADOR não ocupa a agenda (`ENFORCED_ROLES`).
        Participation.objects.get_or_create(solicitacao=instance, usuario=coordenador, role="COORDENADOR")
        self._assert_responsavel_fora_dos_extras(instance)
        validar_avaliacao_formador(instance, criando=True, resposta_anterior=None)
        return instance

    def _fechar_evento(self, instance, initial_status, *, confirmados: list[dict[str, Any]], lote: bool = False):
        """Depois da checagem de agenda: o AuditLog de quem nasce aprovado, sem compra ou com choque confirmado.

        PA-04 (PR 10, decisão do dono de 16/10): quem tem o cadastro de projetos troca o fluxo, com
        registro. O evento que nasce aprovado porque o projeto estava NAO_SUPER fica marcado aqui; com
        o AuditLog da troca de fluxo (`ProjetoSerializer.update`) dá para achar o criado na janela.
        O evento criado num par sem compra (pendente em qualquer fluxo; pedido do dono, 03/11/2026)
        leva `sem_compra: true`; o que nasce aprovado, `sem_compra: false` (a marca da lista lê o último).
        `lote=True` (POST do lote) marca `details.lote`, como o `batch` do batch-approve.
        `confirmados`: os choques de horário confirmados na criação (RD-01), em `details.alertas_confirmados`.
        """
        details: dict[str, Any] | None = None
        if initial_status.reason == "sem_projeto":
            # Evento sem projeto (17/12/2026): nasce aprovado, do setor de quem criou; a marca fica no registro.
            details = {
                "solicitacao_id": instance.id,
                "projeto_id": None,
                "sem_projeto": True,
                "gerencia_id": instance.gerencia_id,
            }
        elif initial_status.reason == "sem_compra":
            details = {"solicitacao_id": instance.id, "projeto_id": instance.projeto_id, "sem_compra": True}
        elif initial_status.status == "aprovado":
            details = {
                "solicitacao_id": instance.id,
                "projeto_id": instance.projeto_id,
                "auto_aprovada_por_fluxo": initial_status.fluxo,
                "sem_compra": False,
            }
        if confirmados:
            details = details or {"solicitacao_id": instance.id, "projeto_id": instance.projeto_id}
            details["alertas_confirmados"] = resumo_das_confirmacoes(confirmados)
        if details is not None:
            # Evento de até três projetos (#2036, VIR-17): o 2º e o 3º só entram no registro quando existem (o de um
            # projeto fica igual).
            if instance.projeto_2_id is not None:
                details["projeto_2_id"] = instance.projeto_2_id
            if instance.projeto_3_id is not None:
                details["projeto_3_id"] = instance.projeto_3_id
            if lote:
                details["lote"] = True
            AuditLog.objects.create(
                usuario=self.request.user,
                action=AuditLog.Action.CREATE,
                model_name="Solicitacao",
                details=details,
            )

    _MSG_PARTICIPANTE_FORA_DA_GERENCIA = "Você só pode adicionar formadores/coordenadores da gerência do projeto."

    def _assert_participantes_na_gerencia(self, projeto, users):
        """PR 9 (P9-5): barra com 400 participante que não é da gerência do projeto do evento.

        Regra em `participantes_fora_da_gerencia`: entra quem tem vínculo vigente (papel ≠ EQUIPE) na
        gerência do projeto, se quem cria ou edita atua nela (G/C/A). Global/privilegiado é isento. O FE
        já filtra as opções (`/lookup/usuarios/?projeto_id=`); este é o gate de servidor. Sem `request`
        (chamada interna direta) → ator None → isento.
        """
        creator = getattr(getattr(self, "request", None), "user", None)
        offending = participantes_fora_da_gerencia(creator, projeto, users)
        if offending:
            ids = ", ".join(sorted(str(u.id) for u in offending))
            raise serializers.ValidationError(
                {"extra_participants": [f"{self._MSG_PARTICIPANTE_FORA_DA_GERENCIA} Fora do escopo (ids): {ids}."]}
            )

    _MSG_RESPONSAVEL_OBRIGATORIO = "Informe o coordenador responsável pelo evento."
    _MSG_RESPONSAVEL_FORA_DA_GERENCIA = "O coordenador responsável precisa ser coordenador da gerência do projeto."

    def _resolver_coordenador_responsavel(self, coordenador, projeto):
        """Decisão do dono (05/10/2026): UM coordenador responsável por evento.

        Informado → passa por `_assert_coordenador_na_gerencia` (ele ocupa a agenda quando acompanha;
        crítica ALTA do desenho). Não informado → quem cria, se tem o papel COORDENADOR vigente (PR 8)
        na gerência do projeto (PR 9; global/privilegiado em qualquer gerência); senão 400 (DAT, apoio,
        gerente, superusuário precisam escolher).
        """
        user = self.request.user
        if coordenador is None:
            if user_e_coordenador(user) and not self._coordenador_fora_da_gerencia(projeto, user):
                return user
            raise serializers.ValidationError({"coordenador": [self._MSG_RESPONSAVEL_OBRIGATORIO]})
        self._assert_coordenador_na_gerencia(projeto, coordenador)
        return coordenador

    def _coordenador_fora_da_gerencia(self, projeto, coordenador) -> bool:
        """PR 9: True se o responsável NÃO tem o papel COORDENADOR vigente na gerência do projeto (P9-5),
        como o seletor da tela (`role=Coordenador&projeto_id`). Vale também para quem cria se nomear;
        criador global/privilegiado é isento (`participantes_fora_da_gerencia`). Sem projeto não há
        gerência a conferir: quem cria segue podendo ser a própria responsável (como antes do PR 9)."""
        creator = getattr(getattr(self, "request", None), "user", None)
        if projeto is None and coordenador.pk == getattr(creator, "pk", None):
            return False
        return bool(participantes_fora_da_gerencia(creator, projeto, [coordenador], papeis=frozenset({"COORDENADOR"})))

    def _assert_coordenador_na_gerencia(self, projeto, coordenador):
        if self._coordenador_fora_da_gerencia(projeto, coordenador):
            raise serializers.ValidationError({"coordenador": [self._MSG_RESPONSAVEL_FORA_DA_GERENCIA]})

    _MSG_EXTRA_FORA_DA_GERENCIA = "Cada coordenador precisa ser coordenador da gerência do projeto."
    _MSG_EXTRA_E_O_RESPONSAVEL = "O coordenador responsável já está no evento; não o repita entre os demais."

    def _coordenadores_extras(self, projeto, ids):
        """Os coordenadores além do responsável (COORD_ACOMPANHA; decisão do dono, 03/11/2026), na ordem.

        Cada um precisa do papel COORDENADOR vigente (`_extras_que_nao_coordenam`). Id inexistente ou de
        pessoa inativa também é recusado. Erro no campo `coord_acompanha_ids` (a caixa da tela).
        """
        from .models import Usuario

        if not ids:
            return []
        usuarios = {u.id: u for u in Usuario.objects.filter(id__in=ids, is_active=True)}
        if len(usuarios) != len(set(ids)) or self._extras_que_nao_coordenam(projeto, list(usuarios.values())):
            raise serializers.ValidationError({"coord_acompanha_ids": [self._MSG_EXTRA_FORA_DA_GERENCIA]})
        return [usuarios[i] for i in ids]

    def _extras_que_nao_coordenam(self, projeto, usuarios):
        """Os `usuarios` que não podem ser coordenador além do responsável num evento de `projeto`.

        Quem cria precisa atuar na gerência do projeto e o extra precisa do papel COORDENADOR vigente nela
        (a regra do responsável, PR 9). Quem cria com alcance global escapa da gerência, não do papel
        (revisão de 03/11/2026): o extra precisa do papel COORDENADOR vigente em alguma gerência ativa.
        """
        from .models import EquipeGerencia

        creator = getattr(getattr(self, "request", None), "user", None)
        fora = participantes_fora_da_gerencia(creator, projeto, usuarios, papeis=frozenset({"COORDENADOR"}))
        coordenam = set(
            EquipeGerencia.vigentes_em()
            .filter(papel="COORDENADOR", gerencia__ativo=True, usuario_id__in=[u.id for u in usuarios])
            .values_list("usuario_id", flat=True)
        )
        return [u for u in usuarios if u in fora or u.id not in coordenam]

    def _assert_responsavel_fora_dos_extras(self, solicitacao):
        """O responsável (sem a FK, quem criou) não se repete entre os demais coordenadores: na criação, no
        lote, na edição da lista e ao trocar o responsável por um deles. Ser também formador do evento pode
        (decisão do dono, 03/11/2026): a pessoa conta uma vez por evento. Roda sobre o estado gravado, dentro
        do atomic → 400 desfaz."""
        from .models import Participation

        if Participation.objects.filter(
            solicitacao=solicitacao,
            role="COORD_ACOMPANHA",
            usuario__isnull=False,
            usuario_id=solicitacao.coordenador_id or solicitacao.usuario_id,
        ).exists():
            raise serializers.ValidationError({"coord_acompanha_ids": [self._MSG_EXTRA_E_O_RESPONSAVEL]})

    _MSG_PROJETO_FORA_DA_GERENCIA = "Você só pode criar ou mover solicitação para projeto da sua gerência."

    def _assert_projeto_na_gerencia(self, projeto, campo="projeto"):
        """PR 9: barra com 400 projeto sem gerência ou de gerência onde quem cria não tem papel G/C/A.

        Regra em `projeto_fora_da_gerencia` (global/privilegiado isento). Sem `request` → ator None →
        isento.
        """
        creator = getattr(getattr(self, "request", None), "user", None)
        if projeto_fora_da_gerencia(creator, projeto):
            raise serializers.ValidationError({campo: [self._MSG_PROJETO_FORA_DA_GERENCIA]})

    _ESCOPO_APROVADORA_MSG_PROJETO = (
        "Você só pode criar ou mover solicitação para projeto do fluxo SUPER da Superintendência."
    )

    def _assert_projeto_no_alcance_da_aprovadora(self, projeto, campo="projeto"):
        """Regra do dono (30/09): a aprovadora por vínculo só cria ou move solicitação para projeto
        do alcance dela (`projeto_fora_do_alcance_da_restrita`; projeto None → 400). Sem `request` →
        ator None → não restringe (como `_assert_projeto_na_gerencia`)."""
        user = getattr(getattr(self, "request", None), "user", None)
        if projeto_fora_do_alcance_da_restrita(user, projeto):
            raise serializers.ValidationError({campo: [self._ESCOPO_APROVADORA_MSG_PROJETO]})

    def _assert_outro_projeto(self, projeto, campo):
        """Evento de até três projetos (#2036, VIR-17): defesa em profundidade. O poder lê só `projeto`, e a regra
        do grupo (mesma gerência e mesmo fluxo, no serializer) já põe o 2º e o 3º no mesmo escopo; mesmo assim, o
        projeto que entra nessas vagas passa pela gerência e pelo alcance da aprovadora, com erro em `campo`. A vaga
        vazia não é conferida: o alcance trata projeto None como fora e daria 400 em todo evento de um projeto
        (furo 1 do cético). Quem chama só passa o projeto que entra no evento (criação, ou na edição o que não estava
        no evento: mudar de vaga não é entrar)."""
        if projeto is None:
            return
        self._assert_projeto_na_gerencia(projeto, campo=campo)
        self._assert_projeto_no_alcance_da_aprovadora(projeto, campo=campo)

    def _create_participants(self, solicitacao, extra):
        """
        PR15: Cria Participation entries baseado em extra_participants.

        IMPORTANTE: Mantemos o role original (FORMADOR, COORD_ACOMPANHA) mesmo para
        guest emails: o formador sem conta continua formador do evento.

        Formato esperado:
        {
            "coordenador_id": int,  # aceito e ignorado: o responsável vem do campo `coordenador`
            "formador_ids": [int, ...],
            "formador_emails": [str, ...],
            "coord_acompanha_ids": [int, ...],  # coordenadores além do responsável (03/11/2026)
        }
        `coord_acompanha_emails` com itens o `_ExtraParticipantsSerializer` recusa.
        """
        from .models import Participation, Usuario

        # PERF-SQL-02: Batch fetch all referenced users in 2 queries instead of N
        all_ids = set()
        all_ids.update(fid for fid in extra.get("formador_ids", []) if fid)
        # M10-04 (#1626): só usuários ATIVOS viram participantes por id.
        usuarios_by_id = {u.id: u for u in Usuario.objects.filter(id__in=all_ids, is_active=True)} if all_ids else {}

        all_emails = set()
        all_emails.update(e.strip().lower() for e in extra.get("formador_emails", []) if e and e.strip())
        # O e-mail cadastrado pode ter maiúscula: comparar sem diferenciar, senão a pessoa vira convidada
        # e escapa da checagem de gerência abaixo (PR 9, P9-5).
        usuarios_by_email = (
            {
                u.email.lower(): u
                for u in Usuario.objects.annotate(email_lower=Lower("email")).filter(
                    email_lower__in=all_emails, is_active=True
                )
            }
            if all_emails
            else {}
        )

        # PR 9 (P9-5): escopo pela gerência do projeto ANTES de materializar
        # qualquer Participation (perform_create é atômico → 400 desfaz tudo). Os coordenadores
        # além do responsável passam pela regra do responsável, no campo deles.
        coordenadores_extras = self._coordenadores_extras(solicitacao.projeto, extra.get("coord_acompanha_ids", []))
        self._assert_participantes_na_gerencia(
            solicitacao.projeto,
            list({u.id: u for u in (*usuarios_by_id.values(), *usuarios_by_email.values())}.values()),
        )

        # A linha COORDENADOR é só do responsável (`_gravar_evento`): quem cadastra para outra pessoa
        # não vira coordenador do evento nem recebe o convite (decisão do dono, 05/11/2026).

        # Formadores por ID
        for formador_id in extra.get("formador_ids", []):
            if formador_id:
                usuario = usuarios_by_id.get(formador_id)
                if usuario:
                    Participation.objects.get_or_create(solicitacao=solicitacao, usuario=usuario, role="FORMADOR")

        # Formadores por email (guest)
        for email in extra.get("formador_emails", []):
            if email and email.strip():
                usuario = usuarios_by_email.get(email.strip().lower())
                if usuario:
                    Participation.objects.get_or_create(solicitacao=solicitacao, usuario=usuario, role="FORMADOR")
                else:
                    # Criar como guest_email mantendo role=FORMADOR para GCal
                    Participation.objects.get_or_create(
                        solicitacao=solicitacao, guest_email=email.strip().lower(), role="FORMADOR"
                    )

        # Coordenadores além do responsável: ocupam a agenda e recebem o convite (03/11/2026).
        for usuario in coordenadores_extras:
            Participation.objects.get_or_create(solicitacao=solicitacao, usuario=usuario, role="COORD_ACOMPANHA")

    _MSG_SEM_COMPRA_NO_GOOGLE = (
        "Este evento pode estar no Google Agenda: sem compra neste município, ele voltaria para aprovação "
        "e seguiria confirmado lá. Tire o evento do Google antes de mudar o município ou o projeto."
    )

    _MSG_CHOQUE_ONLINE_NO_GOOGLE = (
        "Este evento pode estar no Google Agenda: online e com choque de horário, ele voltaria para aprovação "
        "e seguiria confirmado lá. Tire o evento do Google antes de mudar para online."
    )

    _MSG_VOLTARIA_PARA_APROVACAO = (
        "Este evento está no Google Agenda e, com essa mudança, voltaria para aprovação. Nada foi salvo. Para "
        "fazer a mudança, peça a quem publica (Controle ou DAT; no Fluir e na Gestão Escolar, também o Apoio de "
        "Coordenação) que tire o evento só do Google e depois edite aqui."
    )

    # DEF-30: teto da espera pela trava da linha (task do Google ou aprovação). Abaixo do statement_timeout
    # de produção (30 s), para a edição desistir com 400 "tente de novo", e não com o 500 do statement
    # cancelado, sem prender a thread do gunicorn enquanto o Google está lento.
    _EDICAO_LOCK_TIMEOUT = "10s"
    _MSG_EDICAO_LINHA_OCUPADA = MSG_LINHA_OCUPADA

    def get_object(self):
        """DEF-30: na edição, o teto `_EDICAO_LOCK_TIMEOUT` vale só para a leitura travada da linha. Depois
        dela o `lock_timeout` volta ao de antes: a trava dos participantes (`lock_participants`, no
        `perform_update`) espera como sempre esperou, e um lote de aprovação longo não vira recusa."""
        if self.action not in ("update", "partial_update"):
            return super().get_object()
        from django.db import connection

        with connection.cursor() as cursor:
            cursor.execute("SELECT current_setting('lock_timeout')")
            linha = cursor.fetchone()
            cursor.execute("SELECT set_config('lock_timeout', %s, true)", [self._EDICAO_LOCK_TIMEOUT])
        obj = super().get_object()
        with connection.cursor() as cursor:
            cursor.execute("SELECT set_config('lock_timeout', %s, true)", [linha[0] if linha else "0"])
        return obj

    def update(self, request, *args, **kwargs):
        """DEF-30 (ART-20): a edição inteira numa transação, para o `select_for_update` do `get_queryset`
        segurar a linha da leitura ao save (o `partial_update` passa por aqui)."""
        from django.db import OperationalError, transaction

        try:
            with transaction.atomic():
                return super().update(request, *args, **kwargs)
        except OperationalError as exc:
            # lock_not_available; `sqlstate` no psycopg 3 (dev), `pgcode` no psycopg2 (produção)
            causa = exc.__cause__
            if (getattr(causa, "sqlstate", None) or getattr(causa, "pgcode", None)) != "55P03":
                raise
            raise serializers.ValidationError({"non_field_errors": [self._MSG_EDICAO_LINHA_OCUPADA]}) from exc

    def perform_update(self, serializer):
        """
        Registra edição de solicitação no AuditLog.

        Rastreia:
        - Campos alterados (antes/depois)
        - Formadores alterados (adicionados/removidos)
        - Usuário que editou
        - IP e User-Agent

        #1452: editar data, município ou formadores realoca gente — a checagem roda depois
        das alterações, sobre o estado final, e um conflito desfaz a edição inteira.

        Reaprovação: SUPER aprovada com projeto, data, horário, município, formadores ou coordenadores
        além do responsável mudados volta para pendente (`_rebaixar_se_mudou_campo_material`; o
        AuditLog leva `reaprovacao`). A edição que leva o par a um sem compra (quem edita não é isento)
        faz o mesmo em qualquer fluxo, e o AuditLog leva também `sem_compra` (pedido do dono, 03/11/2026).
        Aprovada que não volta porque o projeto de origem ou o de destino saiu do SUPER depois da
        aprovação (troca de fluxo) fica marcada: o AuditLog leva `editada_com_fluxo_nao_super`.

        Evento que está no Google (`publicado_no_google`; 11/12/2026): a edição não escreve lá. Se ela
        deixaria o evento fora de `aprovado`, é desfeita inteira (400); se muda algo que o Google mostra,
        grava `gcal_atualizacao_pendente_em`, e quem publica envia pelo Atualizar no Google.
        """
        from django.db import transaction

        from .models import Participation, Usuario
        from .services.avaliacao_formador import pergunta_se_aplica, validar_avaliacao_formador
        from .services.solicitacao_availability import enforce_solicitacao_availability

        instance = serializer.instance
        # Virada de ano: levar a data para dentro do histórico é escrever nele. O valor de ANTES o `get_object` já
        # barrou (404); aqui vai o de DEPOIS (o que veio, ou o que já estava).
        exigir_data_gravavel(
            self.request.user,
            serializer.validated_data.get("inicio", instance.inicio),
            serializer.validated_data.get("fim", instance.fim),
        )
        if sem_projeto(instance):
            self._so_quem_cria(self.request.data.get("extra_participants", {}))

        # Mover para outro projeto: ele tem que ser de uma gerência onde quem edita tem papel G/C/A
        # (PR 9) e, para a aprovadora, do alcance dela (regra do dono, 30/09). O EditSolicitacaoPage
        # manda `projeto` em todo save: o mesmo projeto não é mover, e quem perdeu o papel na gerência
        # continua salvando a própria (análise de impacto do PR 9). Mover para OUTRA gerência também
        # revalida quem fica no evento (`_assert_pessoas_na_gerencia_do_projeto_novo`, P9-5); dentro da
        # mesma gerência ninguém entra em gerência nova, e quem fica não é revalidado (como antes do
        # PR 9). perform_update é atômico.
        projeto_final = serializer.validated_data.get("projeto", instance.projeto)
        gerencia_antiga_id = getattr(instance.projeto, "gerencia_id", None)
        mudou_projeto = False
        if "projeto" in serializer.validated_data:
            novo_projeto = serializer.validated_data["projeto"]
            if getattr(novo_projeto, "pk", None) != instance.projeto_id:
                mudou_projeto = True
                self._assert_projeto_na_gerencia(novo_projeto)
                self._assert_projeto_no_alcance_da_aprovadora(novo_projeto)
        ja_no_evento = ids_dos_projetos(instance)
        for vaga in ("projeto_2", "projeto_3"):
            novo = serializer.validated_data.get(vaga)
            if getattr(novo, "pk", None) not in ja_no_evento:
                self._assert_outro_projeto(novo, vaga)

        # Responsável: trocar passa pela gerência do projeto final; não dá para esvaziar.
        coordenador_antigo_id = instance.coordenador_id
        if "coordenador" in serializer.validated_data:
            novo_coordenador = serializer.validated_data["coordenador"]
            if getattr(novo_coordenador, "pk", None) != coordenador_antigo_id:
                if novo_coordenador is None:
                    raise serializers.ValidationError({"coordenador": [self._MSG_RESPONSAVEL_OBRIGATORIO]})
                self._assert_coordenador_na_gerencia(projeto_final, novo_coordenador)
        resposta_avaliar_anterior = instance.pretende_avaliar_formador
        avaliado_anterior_id = instance.formador_avaliado_id
        avaliar_aplicavel_antes = pergunta_se_aplica(instance)

        # Captura formadores e coordenadores além do responsável antes do update
        old_formador_ids = _ids_no_papel(instance, "FORMADOR")
        old_coord_ids = _ids_no_papel(instance, "COORD_ACOMPANHA")

        old_data = {
            "status": instance.status,
            "municipio_id": instance.municipio_id,
            "projeto_id": instance.projeto_id,
            "projeto_2_id": instance.projeto_2_id,
            "projeto_3_id": instance.projeto_3_id,
            "tipo_evento_id": instance.tipo_evento_id,
            "inicio": instance.inicio.isoformat() if instance.inicio else None,
            "fim": instance.fim.isoformat() if instance.fim else None,
            "local": instance.local,
            "observacoes": instance.observacoes,
            "is_online": instance.is_online,
            "coordenador_acompanha": instance.coordenador_acompanha,
            "coordenador_id": instance.coordenador_id,
            "pretende_avaliar_formador": instance.pretende_avaliar_formador,
            "formador_avaliado_id": instance.formador_avaliado_id,
            "tipo": instance.tipo,
            "encontro": instance.encontro,
            "segmento": instance.segmento,
            "formador_ids": list(old_formador_ids),
            "coord_acompanha_ids": list(old_coord_ids),
        }

        materiais_antes = _campos_materiais(instance, old_formador_ids, old_coord_ids)
        # O que o Google mostra hoje, lido antes do save, para saber se a edição muda alguma coisa lá.
        no_google = publicado_no_google(instance)
        google_antes = conteudo_no_google(instance) if no_google else None
        # Trava de exclusão: a edição que parte de uma SUPER `aprovado` deixa a prova no AuditLog,
        # com ou sem APPROVE (carga antiga, admin Django, data-fix) e mesmo se ela sair do SUPER.
        aprovada_como_super = instance.status == "aprovado" and getattr(instance.projeto, "fluxo", None) == "SUPER"

        # Sem compra com o evento talvez ainda no Google (resync que falhou): voltar para aprovação o
        # deixaria confirmado lá. Como na regra do publicado, tira do Google antes (revisão de 03/11/2026).
        sem_compra = getattr(serializer, "par_sem_compra", False)
        if sem_compra and instance.status == "aprovado" and esta_no_google(instance):
            raise serializers.ValidationError({"non_field_errors": [self._MSG_SEM_COMPRA_NO_GOOGLE]})

        chaves = _chaves_confirmadas(self.request.data)

        def _virou_online_com_choque(guarda: GuardResult) -> bool:
            return _choque_online_novo(guarda, era_online=old_data["is_online"], ficou_online=instance.is_online)

        def _recusar_choque_online_no_google(guarda: GuardResult) -> None:
            """RD-01: o choque online novo manda para aprovação; talvez no Google, a edição é recusada antes de
            pedir a confirmação, como no sem compra."""
            if old_data["status"] == "aprovado" and _virou_online_com_choque(guarda) and esta_no_google(instance):
                raise serializers.ValidationError({"non_field_errors": [self._MSG_CHOQUE_ONLINE_NO_GOOGLE]})

        with transaction.atomic():
            # Salva as alterações
            serializer.save()

            # Processa extra_participants se presente
            # M10-04 (#1626): valida o shape ANTES de reconciliar (espelha o create) —
            # sem isto, `{"formador_ids": "abc"}`/`{...}` era iterado cru em
            # `_update_formadores` e estourava ValueError no `id__in` (500), e listas
            # não tinham limite de tamanho. Preserva a semântica "campo ausente = não
            # mexer neste papel": o serializer preenche `default=list` nas chaves
            # ausentes, então só repassamos as que vieram no payload (senão um PATCH
            # só com formador_ids apagaria os COORD_ACOMPANHA, e vice-versa).
            extra_participants = self.request.data.get("extra_participants", {})
            if isinstance(extra_participants, dict) and (
                "formador_ids" in extra_participants or "coord_acompanha_ids" in extra_participants
            ):
                extra_serializer = _ExtraParticipantsSerializer(data=extra_participants)
                extra_serializer.is_valid(raise_exception=True)
                validated = {k: v for k, v in extra_serializer.validated_data.items() if k in extra_participants}
                self._update_formadores(instance, validated)

            if mudou_projeto and instance.projeto is not None and instance.projeto.gerencia_id != gerencia_antiga_id:
                self._assert_pessoas_na_gerencia_do_projeto_novo(instance)

            if instance.coordenador_id != coordenador_antigo_id:
                self._trocar_convite_do_responsavel(instance, coordenador_antigo_id)
            self._assert_responsavel_fora_dos_extras(instance)
            # A planilha pôs muita gente da equipe também como CONVIDADO: quem sai do evento perde essa
            # linha, senão segue convidado no Google (11/12/2026).
            saiu = (old_formador_ids | old_coord_ids | {coordenador_antigo_id or instance.usuario_id}) - (
                _ids_no_papel(instance, "FORMADOR")
                | _ids_no_papel(instance, "COORD_ACOMPANHA")
                | {instance.coordenador_id or instance.usuario_id}
            )
            convites = Participation.objects.filter(solicitacao=instance, role="CONVIDADO", usuario_id__in=saiu)
            convidados_removidos = sorted(convites.values_list("usuario_id", flat=True))
            convites.delete()

            campos_reaprovacao = _rebaixar_se_mudou_campo_material(instance, materiais_antes, sem_compra=sem_compra)
            # Guarda de raiz: no Google, o evento não pode deixar de estar aprovado por uma edição, porque o
            # sync APAGA de lá a linha não aprovada que tem o id. Antes da agenda, para não pedir a confirmação
            # de um choque numa edição que será recusada. O choque online novo, que rebaixa mais abaixo, é
            # recusado por `_recusar_choque_online_no_google`. A linha que já não estava aprovada segue editável.
            if no_google and old_data["status"] == "aprovado" and instance.status != "aprovado":
                raise serializers.ValidationError({"non_field_errors": [self._MSG_VOLTARIA_PARA_APROVACAO]})

            validar_avaliacao_formador(
                instance,
                criando=False,
                resposta_anterior=resposta_avaliar_anterior,
                avaliado_anterior_id=avaliado_anterior_id,
                aplicavel_antes=avaliar_aplicavel_antes,
            )
            guarda = enforce_solicitacao_availability(
                instance,
                action="update",
                usuario=self.request.user,
                confirmar_alertas=chaves,
                por=self.request.user.id,
                antes_de_confirmar=_recusar_choque_online_no_google,
            )
            # SUPER aprovada que virou online com choque confirmado agora: "avisa e vai para aprovação" (07/12/2026).
            if instance.status == "aprovado" and _virou_online_com_choque(guarda):
                instance.status = "pendente"
                instance.save(update_fields=["status"])
                campos_reaprovacao = ["choque_online"]

            # PR 10: o AuditLog UPDATE entra na transação da edição. Ele é a prova de "quem editou não
            # decide" (PA-02); gravado fora, um insert que falhasse deixaria a edição sem registro.
            # Coleta dados novos após save
            instance.refresh_from_db()

            if no_google and conteudo_no_google(instance) != google_antes:
                instance.gcal_atualizacao_pendente_em = timezone.now()
                instance.save(update_fields=["gcal_atualizacao_pendente_em"])

            # Captura formadores e coordenadores além do responsável novos
            new_formador_ids = _ids_no_papel(instance, "FORMADOR")
            new_coord_ids = _ids_no_papel(instance, "COORD_ACOMPANHA")

            new_data = {
                "status": instance.status,
                "municipio_id": instance.municipio_id,
                "projeto_id": instance.projeto_id,
                "projeto_2_id": instance.projeto_2_id,
                "projeto_3_id": instance.projeto_3_id,
                "tipo_evento_id": instance.tipo_evento_id,
                "inicio": instance.inicio.isoformat() if instance.inicio else None,
                "fim": instance.fim.isoformat() if instance.fim else None,
                "local": instance.local,
                "observacoes": instance.observacoes,
                "is_online": instance.is_online,
                "coordenador_acompanha": instance.coordenador_acompanha,
                "coordenador_id": instance.coordenador_id,
                "pretende_avaliar_formador": instance.pretende_avaliar_formador,
                "formador_avaliado_id": instance.formador_avaliado_id,
                "tipo": instance.tipo,
                "encontro": instance.encontro,
                "segmento": instance.segmento,
                "formador_ids": list(new_formador_ids),
                "coord_acompanha_ids": list(new_coord_ids),
            }

            # Identifica campos alterados
            changed_fields = {
                k: {"old": old_data[k], "new": new_data[k]} for k in old_data if old_data[k] != new_data[k]
            }
            if convidados_removidos:
                changed_fields["convidados_removidos"] = {"old": convidados_removidos, "new": []}

            # Se houver alterações, registra no AuditLog
            if changed_fields or guarda.confirmados_agora:
                client_ip = get_client_ip(self.request)
                details: dict[str, Any] = {
                    "solicitacao_id": instance.id,
                    "changed_fields": changed_fields,
                    "ip_address": client_ip,
                    "user_agent": self.request.META.get("HTTP_USER_AGENT", "")[:200],
                }
                if campos_reaprovacao:
                    details["reaprovacao"] = {"campos": campos_reaprovacao}
                if guarda.confirmados_agora:
                    details["alertas_confirmados"] = resumo_das_confirmacoes(guarda.confirmados_agora)
                # A marca `sem_compra` da lista lê o último CREATE/UPDATE que a grava: toda edição que
                # muda o par grava se ela foi para aprovação por falta de compra (true ou false). O
                # isento não tem o par conferido (`par_conferido`): não grava, e vale a marca anterior.
                if getattr(serializer, "par_conferido", False):
                    details["sem_compra"] = bool(sem_compra)
                if aprovada_como_super:
                    details["aprovada_como_super"] = True
                # PA-04 (decisão 5 do dono): SUPER → NAO_SUPER → edição → SUPER deixaria a aprovada com
                # data, município ou formadores novos sem reaprovação e sem registro.
                if (
                    old_data["status"] == "aprovado"
                    and not campos_reaprovacao
                    and _campos_materiais(instance, new_formador_ids, new_coord_ids) != materiais_antes
                    and _projeto_saiu_do_super_depois_da_aprovacao(
                        instance,
                        set(materiais_antes["projetos"] | ids_dos_projetos(instance)),
                    )
                ):
                    details["editada_com_fluxo_nao_super"] = True

                # AuditLog persistente
                AuditLog.objects.create(
                    usuario=self.request.user,
                    action=AuditLog.Action.UPDATE,
                    model_name="Solicitacao",
                    details=details,
                )

    def _assert_pessoas_na_gerencia_do_projeto_novo(self, solicitacao):
        """P9-5 ao mover o evento para projeto de OUTRA gerência: quem fica (formadores, coordenadores
        além do responsável e o responsável) tem que ser da gerência do projeto novo; os coordenadores, com o
        papel COORDENADOR nela (a regra do responsável, 03/11/2026). Roda sobre o estado final, dentro do
        atomic → 400 desfaz. Editar sem trocar o projeto não revalida quem já está (decisão do dono,
        15/10), nem trocar por projeto da mesma gerência. Tirar o projeto o serializer recusa (revisão do
        #2149); o evento legado sem projeto é isento, como em `projeto_fora_da_gerencia`."""
        from .models import Participation

        ficam = list(
            Participation.objects.filter(
                solicitacao=solicitacao, role__in=("FORMADOR", "COORD_ACOMPANHA"), usuario__isnull=False
            ).select_related("usuario")
        )
        self._assert_participantes_na_gerencia(solicitacao.projeto, [p.usuario for p in ficam if p.role == "FORMADOR"])
        extras = [p.usuario for p in ficam if p.role == "COORD_ACOMPANHA"]
        if self._extras_que_nao_coordenam(solicitacao.projeto, extras):
            raise serializers.ValidationError({"coord_acompanha_ids": [self._MSG_EXTRA_FORA_DA_GERENCIA]})
        if solicitacao.coordenador is not None:
            self._assert_coordenador_na_gerencia(solicitacao.projeto, solicitacao.coordenador)

    def _trocar_convite_do_responsavel(self, solicitacao, coordenador_antigo_id):
        """Troca de responsável na edição: o novo ganha o convite (papel COORDENADOR); o antigo
        perde, mesmo se for quem criou (decisão do dono, 05/11/2026). Sem FK gravada, o antigo
        responsável era quem criou. O cache de agenda do antigo é renovado aqui porque o sinal de
        Solicitacao só vê o valor novo."""
        from .models import Participation
        from .utils.cache_utils import invalidate_availability_cache

        Participation.objects.get_or_create(
            solicitacao=solicitacao, usuario_id=solicitacao.coordenador_id, role="COORDENADOR"
        )
        antigo_id = coordenador_antigo_id if coordenador_antigo_id is not None else solicitacao.usuario_id
        if antigo_id is not None and antigo_id != solicitacao.coordenador_id:
            Participation.objects.filter(solicitacao=solicitacao, usuario_id=antigo_id, role="COORDENADOR").delete()
            invalidate_availability_cache(usuario_id=antigo_id)

    def _update_formadores(self, solicitacao, extra):
        """
        Atualiza formadores e coordenadores além do responsável de uma solicitação.

        Estratégia: substituição completa, por papel
        - Remove quem não está na nova lista
        - Adiciona os novos com batch fetch (#406)

        Retorna True se houve alteração.
        """
        from .models import Participation, Usuario
        from .utils.cache_utils import invalidate_availability_cache

        changed = False
        touched: set[int] = set()

        # Reconcilia FORMADOR e COORD_ACOMPANHA (coordenadores além do responsável, 03/11/2026) por id
        # (diff-set), espelhando o create.
        for role, key in (("FORMADOR", "formador_ids"), ("COORD_ACOMPANHA", "coord_acompanha_ids")):
            if key not in extra:
                continue  # campo ausente = não mexer neste papel
            new_ids = {i for i in extra.get(key, []) if i}

            current_ids = set(
                Participation.objects.filter(solicitacao=solicitacao, role=role, usuario_id__isnull=False).values_list(
                    "usuario_id", flat=True
                )
            )

            to_remove = current_ids - new_ids
            to_add = new_ids - current_ids

            if to_remove:
                Participation.objects.filter(solicitacao=solicitacao, role=role, usuario_id__in=to_remove).delete()
                changed = True
                touched |= to_remove

            # #1656/D6: só usuários ATIVOS entram por id (o create já filtra; o update
            # não filtrava → pessoa desligada marcada ativa voltava a ser anexada).
            # Batch fetch: 1 query para todos (#406).
            if to_add:
                if role == "COORD_ACOMPANHA":
                    # A regra do responsável, só para quem entra (manter quem já está não reprova).
                    usuarios = {u.id: u for u in self._coordenadores_extras(solicitacao.projeto, sorted(to_add))}
                else:
                    usuarios = {u.id: u for u in Usuario.objects.filter(id__in=to_add, is_active=True)}
                    # PR 9 (P9-5): barra ADIÇÃO de fora da gerência do projeto (só as novas; manter
                    # quem já está não reprova). perform_update é atômico → 400 desfaz tudo.
                    self._assert_participantes_na_gerencia(solicitacao.projeto, list(usuarios.values()))
                added = [uid for uid in to_add if uid in usuarios]
                if added:
                    Participation.objects.bulk_create(
                        [Participation(solicitacao=solicitacao, usuario=usuarios[uid], role=role) for uid in added],
                        ignore_conflicts=True,
                    )
                    changed = True
                    touched |= set(added)

        # #1556: bulk_create não dispara post_save (o receiver de Participation é inerte
        # para os adds). Invalida o cache de disponibilidade explicitamente para
        # adicionados E removidos — mais robusto a refactors futuros de fast-delete.
        for usuario_id in touched:
            invalidate_availability_cache(usuario_id=usuario_id)

        return changed

    def perform_destroy(self, instance):
        """
        Exclui solicitação com validações e AuditLog.

        Regras por fluxo do projeto:
        - SUPER: Pode excluir apenas se status=pendente E não publicado no GCal
        - NAO_SUPER: Pode excluir se não publicado no GCal (auto-aprovado)
        - Já aprovada não se exclui, nem depois de voltar a pendente pela reaprovação (decisão do
          dono 15/10, adendo da PA-04). A prova é o AuditLog APPROVE (individual ou em lote) ou o
          UPDATE de uma edição que partiu de SUPER `aprovado` (`aprovada_como_super`, cobre a
          aprovada sem APPROVE: carga antiga, admin Django, data-fix; inclusive a movida para
          NAO_SUPER, que segue `aprovado`). Vale para todos na API, superusuário incluso. A
          auto-aprovação da NAO_SUPER não grava nenhum dos dois e não trava.

        - No Google (PUBLISHED, ERROR com ou sem id, ou `external_event_id` preenchido): sai dos dois
          lados numa ação só, para quem já pode tirar do Google (`can_publish_solicitacao`). ERROR
          sem id conta: a publicação que falhou pode ter criado o evento com o id determinístico. O
          Google vem primeiro e síncrono; se falhar, nada é apagado. Quem não pode recebe 400 e o
          Google não é chamado. Todas as recusas abaixo vêm antes.
        - Evento de formação no Google (com a chave `CON08_CANCELAR_NA_AGENDA` ligada; desligada, ele sai do
          Google como os outros), ou linha já cancelada na agenda (CON-08, decisão do dono de 23/11; com a
          chave desligada, só a de Cancelar confirmado, `excluir_marca_cancelado`):
          o evento não sai de lá. `remover_do_google_agora` põe "(CANCELADO) " no título e grava
          `cancelado_na_agenda`; o evento fica no Google, cancelado, e a linha sai daqui. Id adotado que o
          Google não acha (P5): com o Cancelar já concluído, a linha sai e o DELETE responde 200 com
          `aviso`; sem ele, 400 e nada é excluído. Evento que já tinha saído do Google (ou nunca chegou
          lá): nada é marcado, a linha sai e o DELETE responde 200 com `aviso` dizendo isso.
        - O delete relê a linha com lock: se uma publicação ou reenvio concorrente a pôs (de volta)
          no Google, recusa em vez de deixar o evento órfão lá. A linha marcada passa só quando o
          remover rodou nesta requisição (ela guarda o id de propósito).
        - No Google pela planilha sem adoção (`publicado_fora_do_sistema`): não se exclui (não há id
          para apagar lá, e o evento ficaria no Google).

        Quem exclui é o `PodeExcluirSolicitacao`: quem edita (`IsOwnerOrPrivileged`, que desde 14/12 inclui
        o coordenador responsável da gerência do projeto), desde 14/12 quem opera a Pré-agenda
        (`operate_preagenda`: Controle e DAT) e, desde 27/10, a Apoio de Coordenação no evento de outra
        pessoa que já está no Google, na gerência onde ela é APOIO
        (`EscritaEmSolicitacao.apoio_pode_excluir_do_google`). As recusas valem para todos.

        Registra exclusão no AuditLog antes de deletar.
        """
        from django.db import transaction
        from rest_framework.exceptions import ValidationError

        # Recusas que se sabem sem o Google, antes dele (SSOT `motivo_que_impede_excluir`, a mesma do
        # campo `pode_excluir` da lista). Recusar depois deixaria o evento fora da agenda e no sistema.
        no_google = esta_no_google(instance)
        ja_decidida = instance.pk in ids_ja_decididas([instance.pk])
        motivo = motivo_que_impede_excluir(
            instance,
            ja_decidida=ja_decidida,
            pode_tirar_do_google=no_google and can_publish_solicitacao(self.request.user, instance),
            so_reprovada_antes=ja_decidida
            and instance.status == Solicitacao.Status.PENDENTE
            and instance.pk in ids_so_reprovadas_antes([instance.pk]),
        )
        if motivo:
            raise ValidationError({"detail": motivo})

        # No Google: sai de lá primeiro (fora do atomic do delete: o NONE fica gravado e o delete vem
        # depois; se o delete falhar, sobra a linha "não publicada", que é o estado verdadeiro).
        # Evento de formação (CON-08, decisão do dono de 23/11): o remover marca "(CANCELADO) " no título e o
        # evento fica no Google; a linha sai daqui do mesmo jeito.
        removido_do_google: dict[str, Any] = {}
        aviso: str | None = None
        if no_google:
            external_event_id, resultado = remover_do_google_agora(instance, self.request.user)
            if resultado is None:
                removido_do_google = {"removido_do_google": True, "external_event_id": external_event_id}
            else:
                # O evento fica no Google com "(CANCELADO) "; no "já saiu" ele não está mais lá e nada foi marcado.
                removido_do_google = {
                    "cancelado_na_agenda": resultado != "ja_saiu",
                    "resultado": resultado,
                    "external_event_id": external_event_id,
                }
            if resultado == "nao_achado":
                # P5 (decisão do dono, 24/11/2026): linha já cancelada na agenda cujo evento sumiu do Google.
                removido_do_google["evento_nao_achado_no_google"] = True
                aviso = _AVISO_EVENTO_NAO_ACHADO_NO_GOOGLE
            elif resultado == "ja_saiu":
                aviso = _AVISO_EVENTO_JA_SAIU_DO_GOOGLE

        # Capturar dados antes da exclusão para o AuditLog
        solicitacao_data = {
            "id": instance.id,
            "municipio_id": instance.municipio_id,
            "municipio_nome": instance.municipio.nome if instance.municipio else None,
            "projeto_id": instance.projeto_id,
            "projeto_nome": instance.projeto.nome if instance.projeto else None,
            "projeto_2_id": instance.projeto_2_id,
            "projeto_2_nome": instance.projeto_2.nome if instance.projeto_2 else None,
            "projeto_3_id": instance.projeto_3_id,
            "projeto_3_nome": instance.projeto_3.nome if instance.projeto_3 else None,
            "gerencia_id": instance.gerencia_id,
            "tipo_evento_id": instance.tipo_evento_id,
            "inicio": instance.inicio.isoformat() if instance.inicio else None,
            "fim": instance.fim.isoformat() if instance.fim else None,
            "status": instance.status,
            # Virada: a carga da planilha não recria o evento que a tela apagou (lê este retrato).
            "external_hash": instance.external_hash,
        }

        client_ip = get_client_ip(self.request)

        # AuditLog + delete no MESMO atomic(): se o delete falhar, o AuditLog(DELETE)
        # é desfeito junto (senão sobra trilha "excluído" para um registro que
        # continua existindo — ATOMIC_REQUESTS=False → a request não é atômica por si).
        with transaction.atomic():
            # As checagens acima leram `instance` sem lock: uma publicação ou reenvio concorrente pode
            # ter posto o evento no Google desde então (a task trava a linha enquanto fala com o Google).
            # A linha cancelada na agenda guarda o id de propósito (o evento ficou no Google, marcado): sai, mas só
            # quando o remover rodou nesta requisição e pôs (ou conferiu) a marca. Marcada sem ele é linha que
            # alguém publicou e cancelou depois da checagem: o título pode estar sem a marca, então recusa.
            # Depois do remover, PENDING só pode ser um Cancelar concorrente, que acharia o título já marcado.
            # Desvincular antes daria a janela em que um Publicar adotaria o `asv2{id}` e tiraria a marca.
            atual = Solicitacao.objects.select_for_update().filter(pk=instance.pk).first()
            if atual is None:
                # Outro Excluir apagou a linha desde a checagem: nada a apagar e nada a auditar de novo (C-3).
                return aviso
            # Virada de ano: a data relida sob a trava, não a da leitura (o 404 de um id que não existe). O Google, quando o
            # evento está lá, já foi tocado acima: a recusa deixa a linha no sistema, como as demais recusas desta etapa.
            exigir_evento_gravavel(self.request.user, atual)
            # A decisão de outra pessoa pode ter commitado entre a checagem do começo (sem trava) e esta trava: sem reler
            # aqui, a aprovada ou reprovada era apagada junto com o registro da decisão (C1, auditoria de 08/12/2026).
            # Com o evento no Google, `remover_do_google_agora` já releu a decisão sob a trava ANTES de chamar o Google.
            # ponytail: só a decisão que chega depois dele cai aqui, e a recusa deixa a linha decidida e fora do Google
            # (Publicar refaz, salvo linha cancelada na agenda ou evento passado).
            motivo_decisao = motivo_da_decisao_agora(atual)
            if motivo_decisao:
                raise ValidationError({"detail": motivo_decisao})
            aceita_marcada = no_google and atual.cancelado_na_agenda
            if not aceita_marcada and (atual.gcal_status != "NONE" or atual.external_event_id):
                raise ValidationError(
                    {
                        "detail": "O evento mudou no Google Agenda enquanto você excluía (alguém publicou ou "
                        "reenviou agora). Nada foi excluído: recarregue a lista e tente de novo."
                    }
                )

            # Registrar exclusão no AuditLog ANTES de deletar
            AuditLog.objects.create(
                usuario=self.request.user,
                action=AuditLog.Action.DELETE,
                model_name="Solicitacao",
                details={
                    "solicitacao_data": solicitacao_data,
                    "ip_address": client_ip,
                    "user_agent": self.request.META.get("HTTP_USER_AGENT", "")[:200],
                    **removido_do_google,
                },
            )

            # Executar exclusão
            instance.delete()
        return aviso

    def destroy(self, request, *args, **kwargs):
        """204 sem corpo, como sempre; 200 com `aviso` quando a exclusão concluiu com algo a dizer (P5, já saiu)."""
        aviso = self.perform_destroy(self.get_object())
        if aviso:
            return Response({"aviso": aviso}, status=status.HTTP_200_OK)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @extend_schema(
        summary="Aprovar solicitação",
        description=(
            "Aprova uma solicitação pendente. Requer a policy access_solicitation_approvals "
            "(PA-02): gerência da Superintendência, o DAT, o Controle ou superuser. "
            "Quem criou a solicitação não a aprova: 403 com code=self_approval_forbidden "
            "(superuser pode; o AuditLog marca autoaprovacao=true). A gerência da Superintendência "
            "(vínculo) só decide projeto do fluxo SUPER da Superintendência: fora disso, 403 com "
            "code=out_of_approval_scope. Choque de horário que só avisa e que ninguém confirmou: 409 "
            "com code=alertas_a_confirmar e `errors.alertas`; repita com as chaves em `confirmar_alertas`."
        ),
        request=inline_serializer(
            "SolicitacaoAprovarRequest",
            fields={
                "reason": serializers.CharField(required=False),
                "confirmar_alertas": serializers.ListField(child=serializers.CharField(), required=False),
            },
        ),
        responses={
            200: SolicitacaoSerializer,
            400: COMMON_ERROR_RESPONSES[400],
            403: COMMON_ERROR_RESPONSES[403],
            409: {"type": "object"},
        },
        tags=["solicitacoes"],
    )
    @action(
        detail=True,
        methods=["patch"],
        permission_classes=[CanAccessSolicitationApprovals],
        url_path="approve",
    )
    def approve(self, request, pk=None):
        """Aprovar solicitação (PA-02; a própria → 403 `self_approval_forbidden`, salvo superuser)."""
        solicitacao = self.get_object()
        justificativa = request.data.get("reason") or request.data.get("justificativa", "")
        chaves = _chaves_confirmadas(request.data)

        # §1 Epic #459: Delegate to service layer
        result = approve_solicitacao(
            solicitacao=solicitacao,
            user=request.user,
            request=request,
            justificativa=justificativa,
            confirmar_alertas=chaves,
        )

        return Response(
            {
                "detail": result.message,
                "solicitacao": SolicitacaoSerializer(result.solicitacao).data,
            },
            status=status.HTTP_200_OK,
        )

    @extend_schema(
        summary="Reprovar solicitação",
        description=(
            "Reprova uma solicitação pendente. Exige o motivo (`justificativa`, ou `reason`; até 500 "
            "caracteres): sem ele, 400 com code=justificativa_obrigatoria. O motivo vai para o AuditLog e "
            "quem pediu o evento o lê. Requer a policy access_solicitation_approvals (PA-02): gerência da "
            "Superintendência, o DAT, o Controle ou superuser. Quem criou a solicitação "
            "não a reprova: 403 com code=self_approval_forbidden (superuser pode; o AuditLog "
            "marca autoaprovacao=true). A gerência da Superintendência (vínculo) só decide projeto "
            "do fluxo SUPER da Superintendência: fora disso, 403 com code=out_of_approval_scope."
        ),
        request=inline_serializer(
            "SolicitacaoReprovarRequest",
            fields={"justificativa": serializers.CharField(max_length=500)},
        ),
        responses={
            200: SolicitacaoSerializer,
            400: COMMON_ERROR_RESPONSES[400],
            403: COMMON_ERROR_RESPONSES[403],
        },
        tags=["solicitacoes"],
    )
    @action(
        detail=True,
        methods=["patch"],
        permission_classes=[CanAccessSolicitationApprovals],
        url_path="reject",
    )
    def reject(self, request, pk=None):
        """Reprovar solicitação (PA-02; a própria → 403 `self_approval_forbidden`, salvo superuser)."""
        solicitacao = self.get_object()

        # §1 Epic #459: Delegate to service layer
        result = reject_solicitacao(
            solicitacao=solicitacao,
            user=request.user,
            request=request,
            justificativa=_justificativa_da_decisao(request.data),
        )

        return Response(
            {
                "detail": result.message,
                "solicitacao": SolicitacaoSerializer(result.solicitacao).data,
            },
            status=status.HTTP_200_OK,
        )

    @extend_schema(
        summary="Reenviar solicitação reprovada",
        description=(
            "Devolve para aprovação (`pendente`) o evento reprovado POR DECISÃO DE PESSOA (não a cópia do Google "
            "nem a planilha), depois de corrigido. Só quem criou o evento ou é o coordenador responsável: outra "
            "pessoa que o enxerga toma 403 com code=reenvio_so_de_quem_criou, e quem não o enxerga, 404. Não "
            "sendo reprovada por pessoa, ou com trava do Google (as da edição), 400 com code=reenvio_indisponivel. "
            "Como na criação, o evento pendente não nasce com participante ocupado: 400 availability_conflict, ou "
            "409 alertas_a_confirmar (repita com as chaves em `confirmar_alertas`). Grava um AuditLog `UPDATE` com "
            "`reenviada=true`; a reprovação segue no histórico. Quem criou não aprova o próprio (PA-02)."
        ),
        request=inline_serializer(
            "SolicitacaoReenviarRequest",
            fields={"confirmar_alertas": serializers.ListField(child=serializers.CharField(), required=False)},
        ),
        responses={
            200: SolicitacaoSerializer,
            400: COMMON_ERROR_RESPONSES[400],
            403: COMMON_ERROR_RESPONSES[403],
            404: COMMON_ERROR_RESPONSES[404],
            409: {"type": "object"},
        },
        tags=["solicitacoes"],
    )
    @action(detail=True, methods=["post"], url_path="reenviar")
    def reenviar(self, request, pk=None):
        """Reenviar a reprovada por pessoa para aprovação (`IsOwnerOrPrivileged` + só quem criou ou responde)."""
        result = reenviar_solicitacao(
            solicitacao=self.get_object(),
            user=request.user,
            request=request,
            confirmar_alertas=_chaves_confirmadas(request.data),
        )
        return Response(
            {
                "detail": result.message,
                "solicitacao": SolicitacaoSerializer(result.solicitacao, context=self.get_serializer_context()).data,
            },
            status=status.HTTP_200_OK,
        )

    def _get_publishable_solicitacao(self):
        """`get_object()` + guarda de OBJETO por gerência (#1656 Feature 2; PR 9).

        Global (`use_gcal`: Controle/Super) publica qualquer evento; Apoio só evento
        de gerência onde ela é APOIO, inclusive o próprio; quem criou o evento sem projeto, o próprio. Fora do escopo
        → 404 (indistinguível de inexistente, alinhado ao get_object).
        """
        solicitacao = self.get_object()
        if not can_publish_solicitacao(self.request.user, solicitacao):
            from rest_framework.exceptions import NotFound

            raise NotFound()
        return solicitacao

    @action(
        detail=True,
        methods=["post"],
        # Issue #1233 (Epic 4.2.a): operações GCal usam Policy `use_gcal`
        # (Controle + Super). #1656 Feature 2: OU `publish_setor_solicitacao`
        # (Apoio de Coordenação), escopado por gerência via `scope_solicitacoes`.
        # PR B1 (decisão 5): OU a policy de aprovação — a prévia é leitura e a tela de
        # Aprovações a oferece; publicar continua exigindo `use_gcal` ou a gerência.
        permission_classes=[
            CanUseGcal
            | CanPublishSetorSolicitacao
            | CanCreateSolicitationWithoutProject
            | CanAccessSolicitationApprovals
        ],
        url_path="preview-gcal",
    )
    def preview_gcal(self, request, pk=None):
        """Preview do payload GCal sem publicar (`use_gcal`, Apoio da gerência do evento, quem criou o evento sem
        projeto, ou aprovadora)."""
        # A aprovadora enxerga toda solicitação (visão global da policy); a guarda de
        # publicabilidade por gerência só vale para quem chega pelas vias de publicação.
        if user_has_policy(request.user, "access_solicitation_approvals"):
            solicitacao = self.get_object()
        else:
            solicitacao = self._get_publishable_solicitacao()

        # §1 Epic #459: Delegate to service layer
        result = preview_gcal_service(
            solicitacao=solicitacao,
            user=request.user,
            request=request,
        )

        return Response(
            {
                "detail": result.message,
                "preview": result.preview,
            },
            status=status.HTTP_200_OK,
        )

    @action(
        detail=True,
        methods=["post"],
        # Issue #1233 (Epic 4.2.a): operações GCal usam Policy `use_gcal`
        # (Controle + Super). #1656 Feature 2: OU `publish_setor_solicitacao`
        # (Apoio de Coordenação), escopado por gerência via `scope_solicitacoes`. Eventos sem projeto (17/12/2026): OU
        # a capacidade de criá-los, que só passa a porta: o objeto é de quem criou (`can_publish_solicitacao`).
        permission_classes=[CanUseGcal | CanPublishSetorSolicitacao | CanCreateSolicitationWithoutProject],
        url_path="publish",
    )
    def publish(self, request, pk=None):
        """Publica solicitação no Google Calendar via Celery (`use_gcal`, Apoio da gerência do evento, ou quem criou o
        evento sem projeto)."""
        solicitacao = self._get_publishable_solicitacao()
        dry_run = request.data.get("dry_run", False)
        apply_blocked = request.data.get("apply_blocked", False)

        # §1 Epic #459: Delegate to service layer
        result = publish_to_gcal(
            solicitacao=solicitacao,
            user=request.user,
            request=request,
            dry_run=dry_run,
            apply_blocked=apply_blocked,
        )

        return Response(
            {
                "detail": result.message,
                "task_id": result.task_id,
                "solicitacao_id": result.solicitacao_id,
            },
            status=status.HTTP_202_ACCEPTED,
        )

    @action(
        detail=True,
        methods=["post"],
        # Issue #1233 (Epic 4.2.a): operações GCal usam Policy `use_gcal`
        # (Controle + Super). #1656 Feature 2: OU `publish_setor_solicitacao`
        # (Apoio de Coordenação), escopado por gerência via `scope_solicitacoes`. Eventos sem projeto (17/12/2026): OU
        # a capacidade de criá-los, que só passa a porta: o objeto é de quem criou (`can_publish_solicitacao`).
        permission_classes=[CanUseGcal | CanPublishSetorSolicitacao | CanCreateSolicitationWithoutProject],
        url_path="resync-gcal",
    )
    def resync_gcal(self, request, pk=None):
        """
        Republicar solicitação no Google Calendar (força UPDATE) - Fase 4.

        Permissão: `use_gcal` (global), `publish_setor_solicitacao` (gerência do evento) ou quem criou o evento sem
        projeto (`create_solicitation_without_project`, só o próprio)
        Returns: 202 Accepted (processamento assíncrono)
        """
        solicitacao = self._get_publishable_solicitacao()

        # §1 Epic #459: Delegate to service layer
        result = resync_to_gcal(
            solicitacao=solicitacao,
            user=request.user,
            request=request,
        )

        return Response(
            {
                "detail": result.message,
                "task_id": result.task_id,
                "solicitacao_id": result.solicitacao_id,
            },
            status=status.HTTP_202_ACCEPTED,
        )

    @action(
        detail=True,
        methods=["post"],
        # Issue #1233 (Epic 4.2.a): operações GCal usam Policy `use_gcal`
        # (Controle + Super). #1656 Feature 2: OU `publish_setor_solicitacao`
        # (Apoio de Coordenação), escopado por gerência via `scope_solicitacoes`. Eventos sem projeto (17/12/2026): OU
        # a capacidade de criá-los, que só passa a porta: o objeto é de quem criou (`can_publish_solicitacao`).
        permission_classes=[CanUseGcal | CanPublishSetorSolicitacao | CanCreateSolicitationWithoutProject],
        url_path="cancel-gcal",
    )
    def cancel_gcal(self, request, pk=None):
        """
        Cancelar evento no Google Calendar e limpar campos - Fase 4.

        Permissão: `use_gcal` (global), `publish_setor_solicitacao` (gerência do evento) ou quem criou o evento sem
        projeto (`create_solicitation_without_project`, só o próprio)
        Returns: 202 Accepted (processamento assíncrono)
        """
        solicitacao = self._get_publishable_solicitacao()

        # §1 Epic #459: Delegate to service layer
        result = cancel_from_gcal(
            solicitacao=solicitacao,
            user=request.user,
            request=request,
        )

        return Response(
            {
                "detail": result.message,
                "task_id": result.task_id,
                "solicitacao_id": result.solicitacao_id,
            },
            status=status.HTTP_202_ACCEPTED,
        )

    @action(
        detail=True,
        methods=["post"],
        # CON-08: o mesmo gate do cancel-gcal (quem tira do Google cancela na agenda); nenhum poder novo.
        permission_classes=[CanUseGcal | CanPublishSetorSolicitacao | CanCreateSolicitationWithoutProject],
        url_path="cancelar-na-agenda",
    )
    def cancelar_na_agenda(self, request, pk=None):
        """
        Cancelar na agenda um evento de formação: o título no Google ganha "(CANCELADO) " (CON-08).

        O evento fica no Google; a linha nunca mais é publicada, reenviada nem tirada de lá.
        Permissão: `use_gcal` (global), `publish_setor_solicitacao` (gerência do evento) ou quem criou o evento sem
        projeto (`create_solicitation_without_project`, só o próprio).
        Com a chave `CON08_CANCELAR_NA_AGENDA` desligada (o padrão), o serviço recusa com 409
        `cancelar_na_agenda_desligado`, sem gravar nada.
        Returns: 202 Accepted (processamento assíncrono)
        """
        solicitacao = self._get_publishable_solicitacao()
        result = cancelar_na_agenda_service(solicitacao=solicitacao, user=request.user, request=request)
        return Response(
            {
                "detail": result.message,
                "task_id": result.task_id,
                "solicitacao_id": result.solicitacao_id,
            },
            status=status.HTTP_202_ACCEPTED,
        )

    @extend_schema(
        summary="Aprovar em lote",
        description=(
            "Aprova múltiplas solicitações em lote (PA-05). Máx 100 por requisição. "
            "Item que não pode ser aprovado vai para errors[] e o resto segue; a solicitação "
            "do próprio aprovador sai com errors[].code=self_approval_forbidden e, para a gerência "
            "da Superintendência (vínculo), a que não é do fluxo SUPER da Superintendência sai com "
            "errors[].code=out_of_approval_scope. Item com choque de horário a confirmar sai com "
            "errors[].code=alertas_a_confirmar e errors[].alertas; repita com as chaves em `confirmar_alertas`."
        ),
        request={
            "type": "object",
            "properties": {
                "ids": {"type": "array", "items": {"type": "integer"}},
                "confirmar_alertas": {"type": "array", "items": {"type": "string"}},
            },
        },
        responses={200: _batch_response_schema("approved")},
        examples=[SOLICITACAO_BATCH_APPROVE_REQUEST, SOLICITACAO_BATCH_APPROVE_RESPONSE],
        tags=["solicitacoes"],
    )
    @action(
        detail=False,
        methods=["post"],
        permission_classes=[CanAccessSolicitationApprovals],
        url_path="batch-approve",
    )
    def batch_approve(self, request):
        """
        Aprovar múltiplas solicitações em lote.

        POST /api/solicitacoes/batch-approve/
        Body: { "ids": [1, 2, 3] }

        Response 200: { "approved": 2, "errors": [{"id": 3, "detail": "..."}] }
        (a própria solicitação: {"id": 4, "code": "self_approval_forbidden", "detail": "..."})

        Permissão: policy access_solicitation_approvals (PA-02) — gerência da
        Superintendência, o DAT, o Controle ou superuser.
        PA-05: Cada solicitação gera um AuditLog individual com batch=true.
        Limite: máximo 100 solicitações por requisição.
        """
        # M11-04 (#1650): valida o payload antes do serviço — `ids` cru deixava
        # string/int/dict passar (id__in decompunha string em dígitos; int → 500).
        input_serializer = _BatchIdsSerializer(data=request.data)
        input_serializer.is_valid(raise_exception=True)
        ids = input_serializer.validated_data["ids"]

        # §1 Epic #459: Delegate to service layer
        result = batch_approve_solicitacoes(
            ids=ids,
            user=request.user,
            request=request,
            confirmar_alertas=set(input_serializer.validated_data["confirmar_alertas"]),
        )

        return Response(
            {
                "approved": result.approved_count,
                "errors": result.errors,
            },
            status=status.HTTP_200_OK,
        )

    @extend_schema(
        summary="Reprovar em lote",
        description=(
            "Reprova múltiplas solicitações em lote (PA-05). Máx 100 por requisição. Exige o motivo "
            "(`justificativa`, ou `reason`; até 500 caracteres), o mesmo para todas: sem ele, 400 com "
            "code=justificativa_obrigatoria e nenhuma é reprovada. "
            "Item que não pode ser reprovado vai para errors[] e o resto segue; a solicitação "
            "do próprio aprovador sai com errors[].code=self_approval_forbidden e, para a gerência "
            "da Superintendência (vínculo), a que não é do fluxo SUPER da Superintendência sai com "
            "errors[].code=out_of_approval_scope."
        ),
        request=inline_serializer(
            "SolicitacaoReprovarLoteRequest",
            fields={
                "ids": serializers.ListField(child=serializers.IntegerField(min_value=1)),
                "justificativa": serializers.CharField(max_length=500),
            },
        ),
        responses={200: _batch_response_schema("rejected")},
        tags=["solicitacoes"],
    )
    @action(
        detail=False,
        methods=["post"],
        permission_classes=[CanAccessSolicitationApprovals],
        url_path="batch-reject",
    )
    def batch_reject(self, request):
        """
        Reprovar múltiplas solicitações em lote.

        POST /api/solicitacoes/batch-reject/
        Body: { "ids": [1, 2, 3], "justificativa": "motivo, o mesmo para todas" }

        Response 200: { "rejected": 2, "errors": [{"id": 3, "detail": "..."}] }
        (a própria solicitação: {"id": 4, "code": "self_approval_forbidden", "detail": "..."})

        Permissão: policy access_solicitation_approvals (PA-02) — gerência da
        Superintendência, o DAT, o Controle ou superuser.
        PA-05: Cada solicitação gera um AuditLog individual com batch=true.
        Limite: máximo 100 solicitações por requisição.
        """
        # M11-04 (#1650): mesma validação de entrada do batch-approve.
        input_serializer = _BatchIdsSerializer(data=request.data)
        input_serializer.is_valid(raise_exception=True)
        ids = input_serializer.validated_data["ids"]

        # §1 Epic #459: Delegate to service layer
        result = batch_reject_solicitacoes(
            ids=ids,
            user=request.user,
            request=request,
            justificativa=_justificativa_da_decisao(request.data),
        )

        return Response(
            {
                "rejected": result.rejected_count,
                "errors": result.errors,
            },
            status=status.HTTP_200_OK,
        )

    @extend_schema(
        summary="Criar vários eventos de uma vez",
        description=(
            f"Cria de 1 a {MAX_EVENTOS_LOTE} eventos numa transação só: tudo ou nada. Cada item de "
            "`eventos` é o mesmo payload do POST de 1 evento, com as mesmas regras por evento (escopo do "
            "projeto (obrigatório quando o tipo leva projeto; o tipo sem projeto vai com `gerencia` e nasce aprovado), "
            "compra, perguntas obrigatórias, PA-01/PA-04 e RD-01..08). Os eventos do lote se "
            "enxergam na checagem de agenda mesmo pendentes: a mesma pessoa em dois deles no mesmo horário "
            "(ou sem o intervalo de deslocamento) é erro. Qualquer erro → 400 `lote_invalido`, nada é "
            "criado e `errors.itens[]` traz `{indice, code, detail}` por evento com problema, mais "
            "`errors` (campos), `blocked_participants` (conflito de agenda, no topo do item) ou `alertas` "
            "(code=alertas_a_confirmar: choque de horário a confirmar; repita com as chaves em "
            "`confirmar_alertas`, uma lista só para o lote). Nada vai ao Google Agenda (PA-03)."
        ),
        request=inline_serializer(
            "SolicitacaoLoteRequest",
            fields={
                "eventos": SolicitacaoSerializer(many=True),
                "confirmar_alertas": serializers.ListField(child=serializers.CharField(), required=False),
            },
        ),
        responses={
            201: {
                "type": "object",
                "properties": {
                    "eventos": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "indice": {"type": "integer"},
                                "id": {"type": "integer"},
                                "status": {"type": "string", "enum": ["pendente", "aprovado"]},
                            },
                            "required": ["indice", "id", "status"],
                        },
                    }
                },
            },
            400: {
                "type": "object",
                "properties": {
                    "detail": {"type": "string"},
                    "code": {"type": "string"},
                    "errors": {
                        "type": "object",
                        "properties": {
                            "itens": {
                                "type": "array",
                                "items": {
                                    "type": "object",
                                    "properties": {
                                        "indice": {"type": "integer"},
                                        "code": {"type": "string"},
                                        "detail": {"type": "string"},
                                        "errors": {"type": "object"},
                                        "blocked_participants": {"type": "array", "items": {"type": "object"}},
                                        "alertas": {"type": "array", "items": {"type": "object"}},
                                    },
                                    "required": ["indice", "code", "detail"],
                                },
                            }
                        },
                    },
                },
            },
            **COMMON_ERROR_RESPONSES,
        },
        tags=["solicitacoes"],
    )
    @action(detail=False, methods=["post"], url_path="lote")
    def lote(self, request):
        """
        Criar vários eventos de uma vez (decisões do dono de 28/10).

        POST /api/solicitacoes/lote/
        Body: {"eventos": [<payload do POST de 1 evento>, ...], "confirmar_alertas": [...]} (1 a MAX_EVENTOS_LOTE)

        Response 201: {"eventos": [{"indice": 0, "id": 123, "status": "aprovado"}, ...]}
        Response 400 (`lote_invalido`): nada criado; `errors.itens[]` por evento com problema.

        Permissão: a mesma do POST de 1 evento (`create_solicitation`, em `get_permissions`), e o
        escopo do projeto por evento (`_preparar_criacao`): ninguém ganha poder.
        Ordem: grava cada evento (savepoint próprio; erro vira erro do evento), trava UMA vez a união
        dos participantes em ordem crescente e checa cada evento com o mapa COMPLETO do lote, para os
        irmãos se enxergarem mesmo pendentes. Qualquer erro levanta dentro do atomic: rollback total.
        As confirmações de choque só são gravadas depois de checar todos: gravar a de um irmão antes
        faria o resultado depender da ordem da lista.
        """
        from django.db import transaction

        from .services import solicitacao_availability as guard

        entrada = _LoteSerializer(data=request.data)
        entrada.is_valid(raise_exception=True)
        eventos = entrada.validated_data["eventos"]
        chaves = _chaves_confirmadas(request.data)

        erros: dict[int, dict[str, Any]] = {}
        gravados: list[tuple[int, Solicitacao, Any]] = []
        with transaction.atomic():
            for indice, item in enumerate(eventos):
                serializer = SolicitacaoSerializer(data=item, context=self.get_serializer_context())
                try:
                    serializer.is_valid(raise_exception=True)
                    coordenador, initial_status = self._preparar_criacao(serializer)
                    # Savepoint: o evento que falha no meio não deixa linha que outro evento enxergue.
                    with transaction.atomic():
                        instance = self._gravar_evento(
                            serializer, item.get("extra_participants", {}), coordenador, initial_status
                        )
                except (serializers.ValidationError, APIError) as exc:
                    erros[indice] = _erro_do_evento(indice, exc)
                    continue
                gravados.append((indice, instance, initial_status))

            mapa = {instance.pk: indice + 1 for indice, instance, _ in gravados}
            participantes = {u.id for _, instance, _ in gravados for u in guard.collect_participants(instance)[0]}
            guard.lock_participants(sorted(participantes))
            guardas: dict[int, GuardResult] = {}
            for indice, instance, _ in gravados:
                resultado = guardas[indice] = guard.check_solicitacao_availability(instance, lock=False, lote=mapa)
                if resultado.skipped_guests:
                    logger.warning(
                        "availability_guest_check_skipped",
                        extra={
                            "event": "availability_guest_check_skipped",
                            "action": "lote",
                            "solicitacao_id": instance.pk,
                            "skipped_guests": resultado.skipped_guests,
                        },
                    )
                if not resultado.ok:
                    # Mesmo log da criação avulsa (`enforce_solicitacao_availability`).
                    logger.info(
                        "availability_blocked",
                        extra={
                            "event": "availability_blocked",
                            "action": "lote",
                            "solicitacao_id": instance.pk,
                            "blocked_usuario_ids": [p.usuario_id for p in resultado.blocked],
                        },
                    )
                try:
                    guard.raise_if_blocked(resultado, usuario=request.user, action="create", confirmar_alertas=chaves)
                except APIError as exc:
                    erros[indice] = _erro_do_evento(indice, exc)

            if erros:
                itens = [erros[i] for i in sorted(erros)]
                logger.info(
                    "solicitacao_lote_recusado",
                    extra={
                        "event": "solicitacao_lote_recusado",
                        "user_id": request.user.id,
                        "n": len(eventos),
                        "indices": [i["indice"] for i in itens],
                        "codes": [i["code"] for i in itens],
                    },
                )
                verbo = "tem" if len(itens) == 1 else "têm"
                raise ValidationAPIError(
                    message=f"{len(itens)} de {len(eventos)} eventos {verbo} problema. Nada foi criado.",
                    code="lote_invalido",
                    details={"itens": itens},
                )

            for indice, instance, initial_status in gravados:
                guard.gravar_confirmacoes(instance, guardas[indice], por=request.user.id)
                self._fechar_evento(instance, initial_status, confirmados=guardas[indice].confirmados_agora, lote=True)

        for _, instance, initial_status in gravados:
            logger.info(
                "solicitacao_initial_status_decided",
                extra={
                    "event": "solicitacao_initial_status_decided",
                    "user_id": request.user.id,
                    "solicitacao_id": instance.id,
                    "projeto_id": instance.projeto_id,
                    "projeto_fluxo": initial_status.fluxo,
                    "initial_status": initial_status.status,
                    "reason": initial_status.reason,
                    "lote": True,
                },
            )
        logger.info(
            "solicitacao_lote_criado",
            extra={
                "event": "solicitacao_lote_criado",
                "user_id": request.user.id,
                "n": len(gravados),
                "ids": [instance.id for _, instance, _ in gravados],
            },
        )
        return Response(
            {
                "eventos": [
                    {"indice": indice, "id": instance.id, "status": instance.status} for indice, instance, _ in gravados
                ]
            },
            status=status.HTTP_201_CREATED,
        )
