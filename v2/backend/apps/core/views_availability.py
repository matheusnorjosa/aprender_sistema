"""
Availability ViewSets (views ativas)
"""

# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportMissingParameterType=false, reportAttributeAccessIssue=false, reportReturnType=false, reportArgumentType=false, reportUntypedBaseClass=false, reportMissingTypeArgument=false, reportOptionalMemberAccess=false, reportCallIssue=false, reportUntypedFunctionDecorator=false, reportMissingTypeStubs=false

from __future__ import annotations

from typing import Any

from django.db.models import Q, QuerySet
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiExample, OpenApiParameter, extend_schema

from .api_schemas import AVAILABILITY_CONFLICT_EXAMPLE, AVAILABILITY_OK_EXAMPLE, COMMON_ERROR_RESPONSES
from .models import AuditLog, AvailabilityBlock, EquipeGerencia, Municipio, Projeto, Solicitacao, Usuario
from .permissions import HasPerm
from .rbac.policies import (
    PAPEIS_ALVO_DE_BLOQUEIO,
    user_can_delegate_availability_block,
    vinculos_delegaveis_bloqueio,
)
from .serializers import AvailabilityBlockSerializer, UsuarioOptionSerializer
from .serializers.campos import ListaComTeto
from .services.agenda_historico import exigir_janela_gravavel, exigir_registro_gravavel, so_o_fim_mudou
from .services.availability_service import Aviso, check_conflicts, check_conflicts_uncached, pendentes_sobrepostos
from .services.solicitacao_historico import exigir_data_gravavel, ocultar_historico, sem_evento_de_historico
from .services.solicitacao_scope import scope_solicitacoes, scope_usuarios_por_gerencia, user_is_solicitacao_global
from .services.visibilidade_ano import q_visivel_solicitacao, q_visivel_vigente

# F3 (scan 16/10/2026): o check-many roda ~5 consultas sem cache por pessoa; o assistente manda os
# participantes de UM evento. Acima disso é abuso (a lista crua prendia o worker por minutos).
MAX_USUARIOS_CHECK_MANY = 50


class _EventoDaPreviaSerializer(serializers.Serializer):
    """O que a prévia precisa saber do evento que se está montando para o choque poder vir como aviso (C)."""

    projetos_ids = ListaComTeto(child=serializers.IntegerField(min_value=1), required=False, default=list, max_length=3)
    is_online = serializers.BooleanField(required=False, default=False)
    # O evento em edição: não conflita consigo (nem aparece como pendente de si mesmo).
    exclude_solicitacao_id = serializers.IntegerField(min_value=1, required=False)


class CheckManyBodySerializer(_EventoDaPreviaSerializer):
    """O corpo do `POST /api/availability/check-many/` (só para o esquema OpenAPI; a view lê `request.data`)."""

    usuarios_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1), max_length=MAX_USUARIOS_CHECK_MANY
    )
    inicio = serializers.DateTimeField()
    fim = serializers.DateTimeField()
    municipio_id = serializers.IntegerField(required=False)


class PendenteDeAprovacaoSerializer(serializers.Serializer):
    ref_id = serializers.IntegerField(
        required=False, help_text="Id do evento pendente. Ausente quando o evento é oculto (`oculto`)."
    )
    oculto = serializers.BooleanField(
        required=False,
        help_text="`true` quando o escopo de quem consulta esconde o evento pendente: só o horário.",
    )
    detail = serializers.CharField(
        help_text=(
            '"#id, projeto(s), cidade, horário" (o que o conflito com o aprovado mostra) do evento que quem '
            "consulta enxerga; só o horário quando `oculto`."
        )
    )


class CheckManyItemSerializer(serializers.Serializer):
    usuario_id = serializers.IntegerField()
    ok = serializers.BooleanField(help_text="Só o que barra (`conflicts`) muda o `ok`; `warnings` e `pendentes` não.")
    conflicts = serializers.ListField(child=serializers.DictField())
    warnings = serializers.ListField(child=serializers.DictField())
    pendentes = PendenteDeAprovacaoSerializer(
        many=True,
        help_text=(
            "Eventos PENDENTES de aprovação da pessoa no mesmo horário (até 5, pelo início). Só informação: "
            "se os dois forem aprovados, haverá choque. Nunca barra nem pede confirmação."
        ),
    )


class CheckManyRespostaSerializer(serializers.Serializer):
    ok = serializers.BooleanField()
    results = CheckManyItemSerializer(many=True)


def _ids_da_lista(bruto: object) -> list[int] | None:
    """`usuarios_ids` como lista de inteiros positivos sem repetição; None se a forma não serve.

    Recusa (None): não-lista, lista vazia, mais de `MAX_USUARIOS_CHECK_MANY` itens (contados ANTES de
    tirar a repetição) e item que não é inteiro positivo (texto, número quebrado, booleano).
    """
    if not isinstance(bruto, list) or not bruto or len(bruto) > MAX_USUARIOS_CHECK_MANY:
        return None
    ids: list[int] = []
    for item in bruto:
        if isinstance(item, bool) or not isinstance(item, int) or item < 1:
            return None
        ids.append(item)
    return list(dict.fromkeys(ids))


def is_privileged_user(user):
    """
    Verifica se o usuário tem permissão para acessar dados de outros usuários.

    Epic 3.2 RBAC Refactor (2026-04-23): hardcoded
    `groups.filter(name__in=["Superintendência", "Controle"])` trocado pela
    capability `view_all_availability` (renomeada de `pode_ver_todas_disponibilidades`
    nas migrations 0075/0076; grupos atribuídos por seed — SSOT em
    `functional_permissions_seed.py`).

    Semântica restrita a `view_all_availability`. NÃO incluir caps de
    create/approve solicitação aqui — esse helper governa visibilidade de
    bloqueios de terceiros em `AvailabilityBlockViewSet.get_queryset` e
    alargá-lo expõe dados sensíveis. Para consulta de conflito (RD-04 etc.)
    via /api/availability/check/, usar `can_check_availability_for_others`.

    Invariante (RBAC 3.4, #1272): `view_all_availability` é BYPASS de escopo
    aplicado DENTRO do `get_queryset`, NUNCA gate de entrada. A `permission_classes`
    do `AvailabilityBlockViewSet` permanece `[IsAuthenticated]` — mover a capability
    para lá quebraria o fluxo own-block do Formador (RD-02/RD-03: declara o próprio
    bloqueio sem ter a capability). Travado por `test_availability_privileged_invariant`.

    Roteia pela SSOT da camada de Policy (`user_has_policy`) em vez de checar a
    capability crua — `view_all_availability` é policy single-cap, então a semântica
    é idêntica (superuser bypassa em ambos; mesma capability única).
    """
    from apps.core.rbac.policies import user_has_policy

    return user_has_policy(user, "view_all_availability")


def can_check_availability_for_others(user):
    """
    D9 (PR 2 RBAC hardening, 2026-04-28): autorização específica para o
    fluxo de consulta de conflito de outro usuário via
    `/api/availability/check/` e `/api/availability/check-many/`.

    Quem precisa consultar disponibilidade de OUTRO usuário (não o próprio):
    - Privilegiado (`view_all_availability`) — Controle/DAT visão global
    - Coord/Apoio/Gerente ao criar solicitação (`create_solicitation`, do papel desde o PR 8)
    - Quem aprova pela capacidade (`approve_solicitation`, do pacote do DAT e do Controle; até o PR 8 era
      `approve_solicitation_batch`, apagada na migration 0125). A gerente da Superintendência entra pelo
      `create_solicitation` do papel GERENTE

    Este helper é deliberadamente separado de `is_privileged_user` porque
    `AvailabilityBlockViewSet.get_queryset` usa o último para decidir leitura
    de bloqueios — fluxo distinto, escopo distinto. Não unificar.
    """
    from apps.core.rbac_helpers import user_has_any_perm

    return user_has_any_perm(
        user,
        "view_all_availability",
        "create_solicitation",
        "approve_solicitation",
    )


def _alvos_no_escopo(user: Any, ids: list[int]) -> set[int]:
    """Dos `ids`, as pessoas cuja agenda `user` pode consultar no /check/ e no /check-many/.

    F4 (scan 16/10/2026), mesma regra do PR 9 (P9-1) para bloqueios e eventos de colegas:
    - global (`user_is_solicitacao_global`: superusuário, Superintendência, Controle, DAT) ou
      `view_all_availability` → todos;
    - demais (G/C/A pelo papel) → a si e quem tem vínculo vigente ≠ EQUIPE nas gerências onde `user`
      tem papel G/C/A (`scope_usuarios_por_gerencia`, o mesmo filtro do seletor de pessoas do assistente,
      então o assistente nunca manda alguém de fora).
    Quem fica de fora é tratado como inexistente pelo chamador (sem oráculo de existência).
    """
    if user_is_solicitacao_global(user) or is_privileged_user(user):
        return set(ids)
    alcance = set(scope_usuarios_por_gerencia(Usuario.objects.filter(pk__in=ids), user).values_list("pk", flat=True))
    if user.pk in ids:
        alcance.add(user.pk)
    return alcance


def _janela_no_log(inicio: Any, fim: Any) -> dict[str, str]:
    """`inicio` e `fim` do bloqueio como o AuditLog os guarda: o mesmo fuso (Fortaleza, RD-06) e o mesmo formato.

    Sem isto o mesmo registro misturava origens: o campo que o PATCH acabou de gravar vem no fuso da requisição
    e o que não mudou vem do banco, em UTC.
    """
    return {"inicio": timezone.localtime(inicio).isoformat(), "fim": timezone.localtime(fim).isoformat()}


def _detalhes_do_bloqueio_delegado(ator_id: int, block: Any, **extra: Any) -> dict[str, Any]:
    """`details` do AuditLog de criar, editar e apagar bloqueio de outra pessoa: as mesmas chaves nos três.

    Sem o motivo nem dado da pessoa (só ids). `target_formador_id` é o nome histórico do criar (já gravado e
    documentado) e fica como alias de `target_user_id`; vale também quando o alvo é coordenador.
    """
    return {
        "delegate_user_id": ator_id,
        "target_user_id": block.usuario_id,
        "target_formador_id": block.usuario_id,
        "block_id": block.pk,
        **_janela_no_log(block.inicio, block.fim),
        "origem": "delegated",
        "delegated": True,
        **extra,
    }


class AvailabilityBlockViewSet(viewsets.ModelViewSet):
    """
    ViewSet para Bloqueios de Disponibilidade.

    Formadores podem criar bloqueios para si mesmos.
    Usuario é preenchido automaticamente com request.user.
    Status é auto-aprovado (bloqueios são informações factuais).

    Permissões (conforme PLAN_multi_sector_availability.md; PR 9, P9-1):
        - Privilegiados (superusuário e quem tem `view_all_availability` pelo pacote: Controle e DAT):
          veem todos; a gerente da Superintendência segue o escopo do papel
        - Gerente, coordenadora e apoio: bloqueios das pessoas das gerências onde têm o papel
        - Demais (a formadora): só os próprios

    Escrita em nome de outra pessoa (17/12/2026, ampliada em 21/12/2026): além de superusuário, Controle e DAT
    (qualquer formador ou coordenador), a GERENTE, a COORDENADORA e o APOIO vigentes criam, editam e apagam
    bloqueio de quem tem vínculo FORMADOR ou COORDENADOR vigente nas gerências delas
    (`user_can_delegate_availability_block`). Equipe não.
    """

    queryset = AvailabilityBlock.objects.select_related("usuario", "created_by").all()
    serializer_class = AvailabilityBlockSerializer
    # Issue #1237 (Epic 1.6 fix CI E2E): Formador define os próprios bloqueios
    # (regra RD-02/RD-03 — bloqueio é fato declarado pelo formador). Escopo
    # do queryset já restringe leitura (Formador → próprios; Gerente/Coord →
    # mesma gerência; privilegiados → todos via `view_all_availability`).
    # Tentativa anterior de exigir `view_all_availability` aqui (Issue #1221)
    # quebrou J06/J07 ao bloquear formador de criar/listar próprio bloqueio.
    permission_classes = [IsAuthenticated]

    def get_queryset(self) -> QuerySet:
        user = self.request.user

        # Escopo por papel (segurança C-03: nunca AFROUXA; owner=me abaixo só NARROWS).
        if is_privileged_user(user):
            # Privilegiados (superusuário; `view_all_availability` pelo pacote: Controle e DAT) veem todos
            qs = AvailabilityBlock.objects.select_related("usuario", "created_by").all()
        elif self.action in {"update", "partial_update", "destroy"}:
            # update/delete: os próprios, mais os dos formadores e coordenadores das gerências onde é GERENTE,
            # COORDENADOR ou APOIO (17/12 e 21/12/2026). Outra gerência, colega sem papel-alvo e Equipe seguem em
            # 404 (nem a existência aparece).
            pessoas = vinculos_delegaveis_bloqueio(user).values("usuario_id")
            qs = AvailabilityBlock.objects.select_related("usuario", "created_by").filter(
                Q(usuario=user) | Q(usuario_id__in=pessoas)
            )
        else:
            # P9-1 (decisão do dono, 15/10/2026): só o papel G/C/A dá os bloqueios dos colegas.
            gerencias_ids = EquipeGerencia.gerencias_de_atuacao(user)
            if not gerencias_ids:
                # Sem gerência de atuação (a formadora), vê apenas os próprios
                qs = AvailabilityBlock.objects.select_related("usuario", "created_by").filter(usuario=user)
            else:
                # Bloqueios de usuários das suas gerências
                usuarios_na_gerencia = (
                    EquipeGerencia.vigentes_com_escopo_em()
                    .filter(gerencia_id__in=gerencias_ids)
                    .values_list("usuario_id", flat=True)
                )
                qs = AvailabilityBlock.objects.select_related("usuario", "created_by").filter(
                    usuario_id__in=usuarios_na_gerencia
                )

        # Virada de ano (PR 3): quem não é do histórico vê só o bloqueio corrente, em todos os ramos acima e nas ações de
        # escrita (o id de histórico dá o 404 de um id que não existe). É um AND: o ano só tira, nunca dá alcance.
        # Ajustes A (R2, 28/12/2026): o que começou em ano de histórico mas ainda vale (o fim é do primeiro ano visível em
        # diante) segue visível; só o que terminou antes é histórico.
        qs = qs.filter(q_visivel_vigente(user, "inicio", "fim", com_hora=True))

        # ?owner=me (MyBlocks): restringe aos do próprio requester, mesmo para quem vê todos.
        if self.request.query_params.get("owner") == "me":
            qs = qs.filter(usuario=user)

        # ?usuario_id=N (tela de Bloqueios, quem delega escolhe a pessoa): só estreita, nunca alarga o alcance.
        usuario_id = self.request.query_params.get("usuario_id")
        if usuario_id:
            qs = qs.filter(usuario_id=usuario_id) if usuario_id.isascii() and usuario_id.isdigit() else qs.none()

        return qs

    @extend_schema(
        summary="Quem posso bloquear (campos Formador e Coordenador do bloqueio)",
        description=(
            "Pessoas ativas para quem o usuário cria bloqueio em nome de outra pessoa, do papel pedido em `papel` "
            "(`FORMADOR`, o padrão, ou `COORDENADOR`; outro valor devolve lista vazia): todos os vigentes para "
            "superusuário, Controle e DAT; os das gerências onde é GERENTE, COORDENADOR ou APOIO vigente "
            "(decisões de 17/12 e 21/12/2026); vazio para os demais (bloqueiam só a própria agenda). Cada item "
            "enviado como `usuario_id` no POST é aceito."
        ),
        parameters=[
            OpenApiParameter(
                "papel",
                OpenApiTypes.STR,
                required=False,
                enum=sorted(PAPEIS_ALVO_DE_BLOQUEIO),
                description="Papel da pessoa a bloquear (padrão FORMADOR)",
            )
        ],
        responses=UsuarioOptionSerializer(many=True),
    )
    @action(detail=False, methods=["get"], pagination_class=None)
    def alvos(self, request: Request) -> Response:
        """Seletores da tela de Bloqueios: o mesmo critério do `perform_create`, para a lista nunca prometer o que dá 403."""
        user = request.user
        papel = request.query_params.get("papel", "FORMADOR")
        if papel not in PAPEIS_ALVO_DE_BLOQUEIO:
            return Response([])
        if user_can_delegate_availability_block(user):
            vinculos = EquipeGerencia.vigentes_em().filter(gerencia__ativo=True)
        else:
            vinculos = vinculos_delegaveis_bloqueio(user)
        usuarios = (
            Usuario.objects.filter(is_active=True, id__in=vinculos.filter(papel=papel).values("usuario_id"))
            .exclude(pk=user.pk)
            .order_by("first_name", "last_name")
        )
        return Response(UsuarioOptionSerializer(usuarios, many=True).data)

    def perform_create(self, serializer):
        """
        Cria bloqueio para o owner ou para um Formador delegado.

        Bloqueios são informações factuais (formador sabe quando está indisponível)
        e não requerem aprovação de terceiros. Status='aprovado' automático para
        que o bloqueio entre nas verificações de conflito (RD-02, RD-03).

        PR 13 hardening RBAC (2026-05-04):
        - Sem `usuario_id` (ou == request.user.id): comportamento original.
          `usuario = created_by = request.user`.
        - Com `usuario_id != request.user.id`: requer permissão de delegar
          (`user_can_delegate_availability_block`, com o alvo: a GERENTE, a COORDENADORA e o APOIO só alcançam o
          formador e o coordenador das gerências deles, 17/12 e 21/12/2026). Anti-enumeração: 403 é avaliado ANTES
          de qualquer lookup do target e responde igual para id inexistente e alvo fora do alcance.
          Após autorizar: valida que target é Formador ou Coordenador ativo (400 caso
          contrário), salva `usuario=target, created_by=request.user` e
          registra AuditLog `DELEGATE_BLOCK_CREATE`.
        """
        from rest_framework.exceptions import PermissionDenied, ValidationError

        from apps.core.models import AuditLog, Usuario

        request_user = self.request.user
        # Virada de ano: criar para dentro do histórico é escrever nele (só o DAT e o superusuário gravam, com a chave de reserva ligada).
        exigir_janela_gravavel(
            request_user, serializer.validated_data["inicio"], serializer.validated_data["fim"], campo="inicio"
        )
        target_id = serializer.validated_data.pop("usuario_id", None)

        # Caso 1: sem usuario_id ou self-target → fluxo original.
        if target_id is None or target_id == request_user.id:
            serializer.save(usuario=request_user, created_by=request_user, status="aprovado")
            return

        # Caso 2: delegação. Anti-enumeração: 403 ANTES de qualquer lookup.
        if not user_can_delegate_availability_block(request_user, target_id):
            raise PermissionDenied("Você não tem permissão para criar bloqueio em nome de outro usuário.")

        # Autorizado: agora podemos buscar target sem vazar enumeração.
        try:
            target = Usuario.objects.get(pk=target_id)
        except Usuario.DoesNotExist:
            raise ValidationError({"usuario_id": "Usuário alvo não encontrado."})

        if not target.is_active:
            raise ValidationError({"usuario_id": "Usuário alvo está inativo."})

        # PR 8: o alvo é quem tem o papel FORMADOR ou COORDENADOR vigente (21/12/2026; o mesmo do seletor), não o grupo.
        if not EquipeGerencia.gerencias_com_papel(target, PAPEIS_ALVO_DE_BLOQUEIO):
            raise ValidationError({"usuario_id": "Usuário alvo não tem vínculo de Formador ou Coordenador vigente."})

        block = serializer.save(usuario=target, created_by=request_user, status="aprovado")

        # AuditLog (não inclui PII desnecessária — `motivo` ficou de fora).
        AuditLog.objects.create(
            usuario=request_user,
            action=AuditLog.Action.DELEGATE_BLOCK_CREATE,
            model_name="AvailabilityBlock",
            details=_detalhes_do_bloqueio_delegado(request_user.id, block),
        )

    def _assert_can_mutate(self, instance) -> bool:
        """
        GAP-1 (auditoria object-level authz #1, 2026-09-14): mutar bloqueio de
        TERCEIRO exige o MESMO gate estreito do create delegado
        (`user_can_delegate_availability_block`).

        Antes, `get_queryset` dava `.all()` a quem tem `view_all_availability`
        (LEITURA; ex.: Controle puro) e `perform_update`/`perform_destroy` não
        checavam o alvo — então um privilegiado de leitura editava/apagava bloqueio
        alheio, assimétrico com o create (PR 13). Decisão do dono: quem não pode
        CRIAR bloqueio de terceiro também não EDITA nem APAGA.

        Retorna True quando é mutação de bloqueio de terceiro (autorizada, para
        auditar); False quando é o próprio. Levanta 403 se for de terceiro e o ator
        não for delegante. Own-block segue livre para todos.
        """
        from rest_framework.exceptions import PermissionDenied

        user = self.request.user
        if instance.usuario_id == user.pk:
            return False
        if not user_can_delegate_availability_block(user, instance.usuario_id):
            raise PermissionDenied("Você não tem permissão para editar ou apagar bloqueio de outro usuário.")
        return True

    def _audit_block_mutation(self, block, action, **extra: Any) -> None:
        """Trilha de auditoria da mutação delegada de bloqueio de terceiro (GAP-1)."""
        AuditLog.objects.create(
            usuario=self.request.user,
            action=action,
            model_name="AvailabilityBlock",
            details=_detalhes_do_bloqueio_delegado(self.request.user.pk, block, **extra),
        )

    def perform_update(self, serializer):
        """
        M08-01 (#1619): a titularidade de um bloqueio é IMUTÁVEL na edição.

        O campo write-only `usuario_id` (attname da FK) chegava intacto ao
        `ModelSerializer.update()` default (não havia `perform_update`), então um
        PATCH/PUT reatribuía o dono do bloco — transferência silenciosa para um
        usuário arbitrário, sem policy de delegação nem AuditLog. A concessão de
        titularidade existe apenas no CREATE (`perform_create`, delegação PR 13);
        editar um bloqueio altera horário/motivo, nunca o dono.

        Aqui `usuario_id` é retirado do payload (não reatribui) e uma tentativa
        de mudar o dono para outro usuário é rejeitada com 403.

        GAP-1: editar bloqueio de terceiro exige o gate de delegação (403 caso
        contrário); a edição delegada gera AuditLog `DELEGATE_BLOCK_UPDATE`.
        """
        from rest_framework.exceptions import PermissionDenied

        instance = serializer.instance
        # Virada de ano: a data lida (o corte pode ter passado desde o `get_object`: 404, antes do 403, porque o registro de
        # histórico não existe para esta pessoa) e a de depois da edição (levar a data para dentro do histórico: 400).
        exigir_registro_gravavel(self.request.user, instance.inicio, instance.fim)
        is_delegated = self._assert_can_mutate(instance)
        exigir_janela_gravavel(
            self.request.user,
            serializer.validated_data.get("inicio", instance.inicio),
            serializer.validated_data.get("fim", instance.fim),
            campo="inicio",
            campo_do_fim="fim" if so_o_fim_mudou(serializer.validated_data, instance, "inicio", "fim") else None,
            inicio_anterior=instance.inicio,
        )
        target_id = serializer.validated_data.pop("usuario_id", None)
        if target_id is not None and target_id != instance.usuario_id:
            raise PermissionDenied("Não é possível transferir a titularidade de um bloqueio pela edição.")
        antes = _janela_no_log(instance.inicio, instance.fim)  # antes do save: ele muda `instance` no lugar
        serializer.save()
        if is_delegated:
            self._audit_block_mutation(instance, AuditLog.Action.DELEGATE_BLOCK_UPDATE, antes=antes)

    def perform_destroy(self, instance):
        """
        GAP-1: apagar bloqueio de terceiro exige o gate de delegação (403 caso
        contrário); a exclusão delegada gera AuditLog `DELEGATE_BLOCK_DELETE`.
        Apagar bloqueio alheio "libera" o formador → fura RD-02/RD-03, por isso
        o gate é o mesmo do create/edit delegado.
        """
        # Virada de ano: a data lida (o corte pode ter passado desde o `get_object`): 404.
        exigir_registro_gravavel(self.request.user, instance.inicio, instance.fim)
        is_delegated = self._assert_can_mutate(instance)
        if is_delegated:
            self._audit_block_mutation(instance, AuditLog.Action.DELEGATE_BLOCK_DELETE)
        instance.delete()


class AvailabilityCheckView(APIView):
    """
    Endpoint de checagem de disponibilidade (RD-01 a RD-08).

    Ferramenta consultiva restrita a perfis Controle/Superintendência.
    Não é usada em tempo real na UX; decisões de disponibilidade são
    feitas manualmente pela Superintendência via Grade Mensal.

    GET /api/availability/check/
    Query params:
        - usuario_id (obrigatório)
        - inicio (obrigatório): ISO8601 datetime
        - fim (obrigatório): ISO8601 datetime
        - municipio_id (opcional)
    """

    # Issue #1222 (Epic 1 RBAC Access Policy Realignment): semântica correta
    # é `view_all_availability` (visualizar disponibilidades), não
    # `import_spreadsheet` (artefato do codemod Epic 5.2 que aplicou o mesmo
    # codename em múltiplas views com intent semântico diferente).
    #
    # D9 (PR 2 RBAC hardening, 2026-04-28): composition expandida — endpoint
    # de check de conflito é ferramenta consultiva usada por:
    #   - Coordenador/Apoio/Gerente: ao criar solicitação (create_solicitation)
    #   - DAT/Controle: ao aprovar (approve_solicitation, pelo pacote; o batch saiu no PR 8).
    #     A gerente da Superintendência passa pelo create_solicitation do papel GERENTE
    #   - Controle/DAT: visão global (view_all_availability)
    # Antes do PR 2, Gerente tinha view_all_availability; após D9 perdeu cap
    # global mas continua precisando do check para aprovações. Idem Coord
    # para fluxo de criação. Filtro fino (consulta própria vs outros) é
    # aplicado em runtime via `is_privileged_user`.
    # Eventos sem projeto (17/12/2026): quem só tem `create_solicitation_without_project` entra para consultar a PRÓPRIA
    # agenda (a regra de "outros" não muda: `can_check_availability_for_others` segue sem ela).
    permission_classes = [
        HasPerm("view_all_availability")
        | HasPerm("create_solicitation")
        | HasPerm("approve_solicitation")
        | HasPerm("create_solicitation_without_project")
    ]
    throttle_scope = "availability_check"

    @extend_schema(
        summary="Verificar disponibilidade",
        description=(
            "Verifica conflitos de agenda para um formador (RD-01 a RD-08). `ok` e `conflicts` trazem o que "
            "barra (X, T, P, D). `warnings` fica no contrato, mas vem vazio: o limite diário (M) não é mais emitido "
            "desde 05/10/2026."
        ),
        parameters=[
            OpenApiParameter("usuario_id", OpenApiTypes.INT, required=True, description="ID do formador"),
            OpenApiParameter("inicio", OpenApiTypes.DATETIME, required=True, description="Data/hora início (ISO8601)"),
            OpenApiParameter("fim", OpenApiTypes.DATETIME, required=True, description="Data/hora fim (ISO8601)"),
            OpenApiParameter(
                "municipio_id",
                OpenApiTypes.INT,
                required=False,
                description="ID do município (para verificar deslocamento)",
            ),
        ],
        responses={
            200: OpenApiExample(
                "Resposta",
                value={"ok": True, "conflicts": [], "warnings": []},
            ),
            400: COMMON_ERROR_RESPONSES[400],
            403: COMMON_ERROR_RESPONSES[403],
        },
        examples=[AVAILABILITY_OK_EXAMPLE, AVAILABILITY_CONFLICT_EXAMPLE],
        tags=["availability"],
    )
    def get(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        # Validar usuario_id
        usuario_id_raw = request.query_params.get("usuario_id")
        if not usuario_id_raw:
            return Response(
                {"detail": "usuario_id é obrigatório."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            usuario_id = int(usuario_id_raw)
        except (TypeError, ValueError):
            return Response(
                {"detail": "usuario_id inválido."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # F4: fora do escopo responde como inexistente (404), igual ao /availability-blocks/.
        usuario = (
            Usuario.objects.filter(pk=usuario_id).first() if _alvos_no_escopo(request.user, [usuario_id]) else None
        )
        if usuario is None:
            return Response(
                {"detail": "Usuário não encontrado."},
                status=status.HTTP_404_NOT_FOUND,
            )

        # Verificar permissão: só pode consultar próprio ou se autorizado
        # (D9 — `can_check_availability_for_others` cobre Coord criando,
        # Gerente Sup aprovando, Controle/DAT visão global).
        if usuario_id != request.user.id and not can_check_availability_for_others(request.user):
            return Response(
                {"detail": "Você não tem permissão para consultar a disponibilidade de outros usuários."},
                status=status.HTTP_403_FORBIDDEN,
            )

        # municipio_id é opcional
        municipio_id_raw = request.query_params.get("municipio_id")
        municipio = None
        if municipio_id_raw:
            try:
                municipio_id = int(municipio_id_raw)
            except (TypeError, ValueError):
                return Response(
                    {"detail": "municipio_id inválido."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            municipio = Municipio.objects.filter(pk=municipio_id).first()

        # datas
        inicio_raw = request.query_params.get("inicio")
        fim_raw = request.query_params.get("fim")
        if not inicio_raw or not fim_raw:
            return Response(
                {"detail": "inicio e fim são obrigatórios."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        inicio = parse_datetime(inicio_raw)
        fim = parse_datetime(fim_raw)
        if not inicio or not fim:
            return Response(
                {"detail": "Datas inválidas. Use ISO8601."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if fim <= inicio:
            return Response(
                {"detail": "fim deve ser posterior a inicio."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Garantir timezone-aware (RD-06)
        if timezone.is_naive(inicio):
            inicio = timezone.make_aware(inicio, timezone.utc)
        if timezone.is_naive(fim):
            fim = timezone.make_aware(fim, timezone.utc)

        # Virada de ano (R1 do #2501): uma janela de histórico, que criar e editar um evento já recusam, recebe a MESMA recusa
        # aqui (400), nunca `ok: true` com lista vazia. Antes dela o choque (que lê todos os anos) entregava a ocupação do histórico.
        exigir_data_gravavel(request.user, inicio, fim)

        # Executar checagem
        result = check_conflicts(usuario=usuario, inicio=inicio, fim=fim, municipio=municipio)

        # Virada de ano: o evento de histórico continua barrando, mas sem nome, projeto, cidade e `ref_id`.
        return Response(
            {
                "ok": result.ok,
                "conflicts": [c.__dict__ for c in ocultar_historico(request.user, result.conflicts)],
                "warnings": [w.__dict__ for w in ocultar_historico(request.user, result.warnings)],
            },
            status=status.HTTP_200_OK,
        )


class AvailabilityCheckManyView(APIView):
    """
    Endpoint de checagem de disponibilidade em lote.

    Quem pode: `view_all_availability`, `create_solicitation` ou `approve_solicitation` (Controle e DAT,
    coordenação, apoio e gerência ao criar ou editar, quem aprova). Quem não tem alcance global só consulta as
    pessoas das gerências onde atua e a si mesmo; as demais voltam como "Usuário não encontrado". É a prévia
    da Nova Solicitação e da Edição (o enforcement é o criar, o editar e o aprovar).

    POST /api/availability/check-many/
    Body: {"usuarios_ids": [1, 2], "inicio": "...", "fim": "...", "municipio_id": ...,
           "projetos_ids": [principal, ...], "is_online": false}

    Cada item de `results` traz `ok`, `conflicts` (o que barra) e `warnings` (o choque de horário que
    só avisa, C, com a `chave` que a criação aceita em `confirmar_alertas`). Sem `projetos_ids`, toda
    sobreposição é conflito. O fluxo vem do primeiro projeto da lista (o principal).

    Cada item traz também `pendentes`: os eventos PENDENTES de aprovação da pessoa no mesmo horário
    (`pendentes_sobrepostos`). É só informação, separada do resto: não muda `ok`, `conflicts` nem `warnings`,
    e o criar, o editar e o aprovar não a leem. `exclude_solicitacao_id` (opcional) tira o evento em edição.
    O pendente que o escopo de quem consulta esconde (do mesmo setor ou de outro) vem só com o horário e `oculto`.
    """

    # Issue #1222 (Epic 1 RBAC Access Policy Realignment): semântica correta
    # é `view_all_availability` (visualizar disponibilidades), não
    # `import_spreadsheet` (artefato do codemod Epic 5.2 que aplicou o mesmo
    # codename em múltiplas views com intent semântico diferente).
    #
    # D9 (PR 2 RBAC hardening, 2026-04-28): composition expandida — endpoint
    # de check de conflito é ferramenta consultiva usada por:
    #   - Coordenador/Apoio/Gerente: ao criar solicitação (create_solicitation)
    #   - DAT/Controle: ao aprovar (approve_solicitation, pelo pacote; o batch saiu no PR 8).
    #     A gerente da Superintendência passa pelo create_solicitation do papel GERENTE
    #   - Controle/DAT: visão global (view_all_availability)
    # Antes do PR 2, Gerente tinha view_all_availability; após D9 perdeu cap
    # global mas continua precisando do check para aprovações. Idem Coord
    # para fluxo de criação. Filtro fino (consulta própria vs outros) é
    # aplicado em runtime via `is_privileged_user`.
    # Eventos sem projeto (17/12/2026): só a PRÓPRIA agenda para quem tem apenas `create_solicitation_without_project`.
    permission_classes = [
        HasPerm("view_all_availability")
        | HasPerm("create_solicitation")
        | HasPerm("approve_solicitation")
        | HasPerm("create_solicitation_without_project")
    ]
    throttle_scope = "availability_check"

    @extend_schema(
        summary="Verificar disponibilidade de várias pessoas",
        request=CheckManyBodySerializer,
        responses={
            200: CheckManyRespostaSerializer,
            400: COMMON_ERROR_RESPONSES[400],
            403: COMMON_ERROR_RESPONSES[403],
        },
        tags=["availability"],
    )
    def post(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        usuarios_ids = _ids_da_lista(request.data.get("usuarios_ids"))
        if usuarios_ids is None:
            return Response(
                {
                    "detail": (
                        f"usuarios_ids deve ser uma lista não-vazia de até {MAX_USUARIOS_CHECK_MANY} ids inteiros."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Verificar permissão: filtrar IDs para apenas os permitidos
        # (D9 — `can_check_availability_for_others` cobre Coord criando,
        # Gerente Sup aprovando, Controle/DAT visão global).
        if not can_check_availability_for_others(request.user):
            # Usuário não autorizado só pode consultar ele mesmo
            unauthorized_ids = [uid for uid in usuarios_ids if uid != request.user.id]
            if unauthorized_ids:
                return Response(
                    {"detail": "Você não tem permissão para consultar a disponibilidade de outros usuários."},
                    status=status.HTTP_403_FORBIDDEN,
                )

        inicio_raw = request.data.get("inicio")
        fim_raw = request.data.get("fim")
        if not inicio_raw or not fim_raw:
            return Response(
                {"detail": "inicio e fim são obrigatórios."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        inicio = parse_datetime(inicio_raw)
        fim = parse_datetime(fim_raw)
        if not inicio or not fim:
            return Response(
                {"detail": "Datas inválidas. Use ISO8601."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if fim <= inicio:
            return Response(
                {"detail": "fim deve ser posterior a inicio."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if timezone.is_naive(inicio):
            inicio = timezone.make_aware(inicio, timezone.utc)
        if timezone.is_naive(fim):
            fim = timezone.make_aware(fim, timezone.utc)

        # Virada de ano (R1 e N1 do #2501): a mesma recusa do `check`, uma vez, antes de qualquer consulta de agenda.
        exigir_data_gravavel(request.user, inicio, fim)

        municipio_id = request.data.get("municipio_id")
        municipio = None
        if municipio_id:
            try:
                municipio = Municipio.objects.get(pk=municipio_id)
            except Municipio.DoesNotExist:
                return Response(
                    {"detail": f"Município {municipio_id} não encontrado."},
                    status=status.HTTP_404_NOT_FOUND,
                )

        entrada = _EventoDaPreviaSerializer(data=request.data)
        entrada.is_valid(raise_exception=True)
        projetos_ids = entrada.validated_data["projetos_ids"]
        excluir_id = entrada.validated_data.get("exclude_solicitacao_id")
        avaliado: Solicitacao | None = None
        if projetos_ids:
            por_id = Projeto.objects.in_bulk(projetos_ids)
            if len(por_id) < len(set(projetos_ids)):
                return Response({"detail": "Projeto não encontrado."}, status=status.HTTP_400_BAD_REQUEST)
            # Instância só para a checagem: nunca é gravada.
            vagas = dict(zip(("projeto", "projeto_2", "projeto_3"), [por_id[i] for i in projetos_ids]))
            avaliado = Solicitacao(
                inicio=inicio,
                fim=fim,
                municipio=municipio,
                is_online=entrada.validated_data["is_online"],
                **vagas,
            )

        results = []
        all_ok = True
        # F4: quem está fora do escopo volta como "Usuário não encontrado", igual a id inexistente.
        usuarios_por_id = Usuario.objects.in_bulk(sorted(_alvos_no_escopo(request.user, usuarios_ids)))
        # O pendente é informação de outra pessoa: de cada um só se mostra o que quem consulta já enxergaria.
        visiveis = scope_solicitacoes(Solicitacao.objects.all(), request.user)
        # O evento em edição sempre está no escopo de quem edita; um id fora dele não tira nada do pendente, para
        # o #id de um evento escondido não se achar por tentativa (ele sumiria da lista).
        excluir_pendente = excluir_id if excluir_id is not None and visiveis.filter(pk=excluir_id).exists() else None
        # Virada de ano: o id de um evento de histórico também não tira o evento do choque (o `ok` viraria um oráculo).
        excluir_do_choque = sem_evento_de_historico(request.user, excluir_id)
        # O pendente que o ANO esconde (o de histórico que ocupa o corrente) nem sai como `oculto`: trazia o intervalo exato.
        no_ano = q_visivel_solicitacao(request.user)

        for usuario_id in usuarios_ids:
            usuario = usuarios_por_id.get(usuario_id)
            if usuario is None:
                results.append(
                    {
                        "usuario_id": usuario_id,
                        "ok": False,
                        "conflicts": [
                            {
                                "code": "X",
                                "title": "Usuário não encontrado",
                                "detail": f"Usuário {usuario_id} não existe.",
                                "ref_id": None,
                            }
                        ],
                        "warnings": [],
                        "pendentes": [],
                    }
                )
                all_ok = False
                continue

            # #1452: lê SEM cache. Este endpoint checa participantes (formadores/
            # coordenadores), e a invalidação de cache só cobre Solicitacao.usuario_id
            # (o criador) — não há signal em Participation (`signals.py:72-93`), então
            # alocar um formador nunca invalida o cache dele. Um preview cacheado poderia
            # dizer "livre" e o enforcement (que lê uncached, PR A) recusar no submit;
            # como o wizard bloqueia o botão com base nesta resposta, a fonte precisa ser
            # a mesma do enforcement. O throttle `availability_check` (60/min) + debounce
            # no cliente cobrem o custo de não cachear.
            result = check_conflicts_uncached(
                usuario=usuario,
                inicio=inicio,
                fim=fim,
                municipio=municipio,
                exclude_solicitacao_id=excluir_do_choque,
                avaliado=avaliado,
            )

            results.append(
                {
                    "usuario_id": usuario_id,
                    "ok": result.ok,
                    "conflicts": [c.__dict__ for c in ocultar_historico(request.user, result.conflicts)],
                    "warnings": [
                        w.publico()
                        for w in ocultar_historico(request.user, [w for w in result.warnings if isinstance(w, Aviso)])
                    ],
                    # Só informação, em leitura à parte: não muda `ok` (ver `pendentes_sobrepostos`).
                    "pendentes": pendentes_sobrepostos(
                        usuario,
                        inicio,
                        fim,
                        visiveis=visiveis,
                        exclude_solicitacao_id=excluir_pendente,
                        no_ano=no_ano,
                    ),
                }
            )

            if not result.ok:
                all_ok = False

        return Response(
            {
                "ok": all_ok,
                "results": results,
            },
            status=status.HTTP_200_OK,
        )
