"""
AS v2 — Usuario Serializers

Serializers para Usuario e Group.
Type-checked with Pyright (strict mode).
"""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportAttributeAccessIssue=false, reportUntypedBaseClass=false

from __future__ import annotations

from typing import Any, cast

from django.contrib.auth import get_user_model
from django.contrib.auth.hashers import check_password
from django.contrib.auth.models import Group
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone
from rest_framework import serializers  # type: ignore[attr-defined]

from apps.core.constants import FUNCAO_GROUPS, RESERVED_GROUPS, SETOR_GROUPS
from apps.core.models import AuditLog, EquipeGerencia, Gerencia, GroupClassificacao, PermissaoFuncional
from apps.core.pii import email_sem_cpf, redact_username
from apps.core.rbac import can_admin_mutate_target
from apps.core.rbac.policies import solicitation_approval_basis, user_has_policy
from apps.core.services.audit import (
    auditar_assign_groups,
    auditar_privilege_flags,
    auditar_reset_senha,
    registrar_auditoria,
)
from apps.core.services.equipe_gerencia import (
    PAPEL_EQUIPE,
    PAPEL_POR_FUNCAO,
    encerrar_gerente_aprovador,
    encerrar_lotacao,
    papeis_de_grupos,
    setor_group_for,
    sync_user_lotacao,
    tem_equipe_administrativa,
)
from apps.core.services.equipe_gerencia_import import (
    gerencia_reservada,
    lotacao_reservada,
    reativar_e_so_do_superusuario,
    tem_lotacao_reservada,
    travar_gerencias_de,
)
from apps.core.services.rbac_permissions import invalidate_user_functional_permissions_cache
from apps.core.services.rbac_service import get_assignable_group_names, nomes_grupos_funcao

# Sentinela: distingue "campo não enviado" de "enviado como null" no PATCH parcial.
_UNSET: Any = object()

_LOTAR_SO_SUPERUSUARIO = (
    "Lotar no DAT, no Controle, na Diretoria, na SPE, como Gerente da Superintendência ou numa função com "
    "permissão administrativa (tela Setores) só o superusuário pode."
)
_LOTACAO_DELA_SO_SUPERUSUARIO = (
    "Esta pessoa trabalha no DAT, no Controle, na Diretoria ou na SPE, é Gerente da Superintendência ou está numa "
    "função com permissão administrativa (tela Setores): a lotação dela só o superusuário altera."
)
_REATIVAR_SO_SUPERUSUARIO = (
    "Esta pessoa continua lotada numa função com permissão administrativa (tela Setores): reativar a conta só o "
    "superusuário pode."
)


def _vinculo_exibido(user: Any) -> Any:
    """O vínculo vigente que o form de Usuários mostra (e reenvia no save): o primeiro por id, preferindo
    gerência ativa (senão um vínculo antigo em gerência desativada viraria a lotação editada).

    Prefere vínculo com escopo (papel de função); o EQUIPE só aparece quando é o único vigente.
    """
    for vigentes in (EquipeGerencia.vigentes_com_escopo_em, EquipeGerencia.vigentes_em):
        vinculo = vigentes().filter(usuario=user).select_related("gerencia").order_by("-gerencia__ativo", "id").first()
        if vinculo is not None:
            return vinculo
    return None


def _lotacao_vigente(user: Any) -> list[list[Any]]:
    """Os vínculos vigentes de `user` como `[[gerencia_id, papel], ...]` ordenados (auditoria da lotação)."""
    return sorted(
        [gid, papel]
        for gid, papel in EquipeGerencia.vigentes_em().filter(usuario=user).values_list("gerencia_id", "papel")
    )


def grupos_resultantes(antes: list[Group], enviados: list[Group] | None, funcoes: set[str]) -> list[Group]:
    """Os grupos da conta depois de um salvar com `group_ids` (#2071), antes do grupo de setor da gerência.

    Os grupos que não são de FUNÇÃO (`funcoes`) ficam; os enviados entram. `enviados=None` (o form não
    mandou `group_ids`) mantém tudo. Usada por `_apply_lotacao` e pela trava da própria conta (LIB-64).
    """
    final = [g for g in antes if enviados is None or g.name not in funcoes]
    if enviados is not None:
        final += [g for g in enviados if g not in final]
    return final


class UserSlimSerializer(serializers.ModelSerializer):
    """
    Serializer slim para Usuario (usado em aninhamentos).
    Retorna apenas id, nome e email.
    """

    # S5: sem o e-mail de reserva `<cpf>@placeholder.local` nem e-mail que leve CPF.
    email = serializers.SerializerMethodField()

    class Meta:
        model = get_user_model()
        fields = ("id", "first_name", "last_name", "email")

    def get_email(self, obj: Any) -> str | None:
        return email_sem_cpf(obj.email)


class GerenciaVinculoSerializer(serializers.Serializer):  # type: ignore[misc]
    """Gerência em que o usuário tem vínculo vigente (item de `/api/me/.gerencias`)."""

    id = serializers.IntegerField()
    rotulo = serializers.CharField()
    papeis = serializers.ListField(child=serializers.CharField())


class LotacaoSerializer(serializers.Serializer):  # type: ignore[misc]
    """Setor onde o usuário trabalha (item de `/api/me/.lotacoes`; eventos sem projeto, 17/12/2026)."""

    id = serializers.IntegerField()
    rotulo = serializers.CharField()


class AvisoSenhaRedefinidaSerializer(serializers.Serializer):  # type: ignore[misc]
    """F1: aviso à pessoa cuja senha foi redefinida por outra (rótulo de quem redefiniu + data)."""

    por = serializers.CharField()
    em = serializers.CharField()


class CurrentUserSerializer(serializers.Serializer):  # type: ignore[misc]
    """
    Response serializer for authenticated user payload (/api/me/).
    """

    id = serializers.IntegerField()
    username = serializers.CharField()
    email = serializers.EmailField(allow_blank=True, required=False)
    first_name = serializers.CharField(allow_blank=True, required=False)
    last_name = serializers.CharField(allow_blank=True, required=False)
    name = serializers.CharField()
    # LGPD art. 18-II (acesso): o titular confirma os proprios dados de cadastro.
    cpf = serializers.CharField()
    telefone = serializers.CharField(allow_blank=True, required=False)
    cargo = serializers.CharField(allow_blank=True, required=False)
    groups = serializers.ListField(child=serializers.CharField())
    setores = serializers.ListField(child=serializers.CharField())
    funcoes = serializers.ListField(child=serializers.CharField())
    # PR A: vínculos EquipeGerencia vigentes em gerência ativa (escolha de gerência na Grade).
    gerencias = GerenciaVinculoSerializer(many=True)
    # Eventos sem projeto (17/12/2026): os setores de todos os vínculos vigentes em gerência ativa, EQUIPE inclusa.
    lotacoes = LotacaoSerializer(many=True)
    is_superuser = serializers.BooleanField()
    is_superintendencia = serializers.BooleanField()
    can_approve_super = serializers.BooleanField()
    permissions = serializers.ListField(child=serializers.CharField())
    # Senha em uso foi definida por outra pessoa: a tela só mostra a troca de senha.
    deve_trocar_senha = serializers.BooleanField()
    # F1: quem redefiniu a senha e quando ({"por": rótulo, "em": "dd/mm/aaaa"}); null sem aviso.
    aviso_senha_redefinida = AvisoSenhaRedefinidaSerializer(allow_null=True)
    # F1: redefinições por outra pessoa nos últimos 30 dias (AuditLog); não some com a troca de senha.
    redefinicoes_senha = AvisoSenhaRedefinidaSerializer(many=True)


class MeContactUpdateSerializer(serializers.Serializer):  # type: ignore[misc]
    """PATCH /api/me/ — autocorreção de contato pelo titular (LGPD art. 18-III).

    Apenas `telefone` é autocorrigível. Identidade (cpf), organização (cargo, groups)
    e privilégio (is_superuser/is_staff) ficam de fora: são dados que o titular não
    define sozinho. Campos não declarados aqui são simplesmente ignorados no PATCH.
    """

    telefone = serializers.CharField(max_length=20, allow_blank=True, trim_whitespace=True)


class UsuarioOptionSerializer(serializers.ModelSerializer):
    """
    Minimal serializer for Usuario (dropdowns/selects).
    SEC-ENUM-01: email removed to prevent user enumeration.
    """

    class Meta:
        model = get_user_model()
        fields = ["id", "first_name", "last_name"]


class UsuarioAdminSerializer(serializers.ModelSerializer):
    """
    Full serializer for Usuario (Admin CRUD).
    Includes groups and permissions for DAT admin operations.

    P1.1 Security Hardening:
    - is_staff remains read-only
    - Groups whitelist: dynamic (SETOR_GROUPS + FUNCAO_GROUPS + functional permissions)
    - Users cannot modify their own groups

    RBAC funcional (Issue #829):
    - is_superuser é editável apenas por superuser
    - auto-demotion de superuser é bloqueada
    - último superuser ativo é protegido

    API Design:
    - groups (read-only): Retorna nomes dos grupos (ex: ["DAT", "Coordenador"])
    - group_ids (write-only): Aceita IDs dos grupos para escrita
    """

    # Read-only: retorna nomes dos grupos para a API/frontend
    groups = serializers.StringRelatedField(many=True, read_only=True)

    # Read-only: retorna IDs dos grupos para edição no frontend
    group_ids_display = serializers.SerializerMethodField()

    # Write-only: aceita IDs dos grupos para criar/atualizar (P1.1)
    group_ids = serializers.PrimaryKeyRelatedField(
        many=True,
        queryset=Group.objects.all(),
        required=False,
        allow_empty=True,
        write_only=True,
        source="groups",  # Maps to the same field in the model
    )

    password = serializers.CharField(write_only=True, required=False)

    # Lotação (EquipeGerencia): gerencia_id (write) cria/atualiza o vínculo de gerência
    # a partir da Gerência + Função; gerencia_atual (read) hidrata o form no EDIT.
    gerencia_id = serializers.PrimaryKeyRelatedField(
        queryset=Gerencia.objects.all(), required=False, allow_null=True, write_only=True
    )
    gerencia_atual = serializers.SerializerMethodField()
    # Papel EQUIPE ("Equipe administrativa") na gerência do form: não vem de função (grupo), o form
    # marca à parte. Ausente = não mexer. A leitura sai em `to_representation`.
    equipe_administrativa = serializers.BooleanField(required=False, write_only=True)
    # Vínculo reservado vigente (DAT, Controle, Diretoria, Gerente da Superintendência): a lotação desta
    # conta só o superusuário altera; a tela trava os campos para o DAT (17/10/2026).
    lotacao_reservada = serializers.SerializerMethodField()
    # Definido em `validate`: o DAT (`manage_lotacao_comum`) muda a lotação dentro da regra.
    _lotacao_comum: bool = False

    def to_representation(self, instance: Any) -> dict[str, Any]:
        data = super().to_representation(instance)
        data["equipe_administrativa"] = tem_equipe_administrativa(instance)
        # D15: o e-mail de reserva `<cpf>@placeholder.local` (e e-mail que leve CPF) chega vazio; a tela
        # mostra "Sem e-mail" e o form vem vazio para o DAT preencher. O salvar sem e-mail mantém o gravado.
        data["email"] = email_sem_cpf(instance.email) or ""
        return data

    def validate_gerencia_id(self, value: Any) -> Any:
        """PR A: gerência inativa não vira lotação nova; reenviar a lotação exibida é permitido.

        O form reenvia a gerência atual em toda edição — desativar a gerência não pode
        travar a edição de quem está lotado nela. "Atual" = a mesma de `get_gerencia_atual`.
        """
        if value is None or value.ativo:
            return value
        atual = self.get_gerencia_atual(self.instance) if self.instance is not None else None
        if atual is not None and atual["gerencia_id"] == value.pk:
            return value
        raise serializers.ValidationError("Gerência inativa: escolha uma gerência ativa.")

    # CPF mascarado para list views (LGPD compliance)
    cpf_masked = serializers.SerializerMethodField()

    def get_group_ids_display(self, obj: Any) -> list[int]:
        """Return group IDs for frontend editing."""
        return [g.id for g in obj.groups.all()]

    def get_gerencia_atual(self, obj: Any) -> dict[str, Any] | None:
        """Gerência vigente do usuário (para hidratar o form no EDIT). None se não há vínculo."""
        v = _vinculo_exibido(obj)
        if v is None:
            return None
        return {
            "gerencia_id": v.gerencia_id,
            "rotulo": v.gerencia.rotulo,
            "nome_setor": v.gerencia.nome_setor,
            "setor_canonico": v.gerencia.setor_canonico,
            "papel": v.papel,
        }

    def get_lotacao_reservada(self, obj: Any) -> bool:
        return tem_lotacao_reservada(obj)

    def get_cpf_masked(self, obj: Any) -> str | None:
        """
        Return masked CPF for LGPD compliance.

        Format: ***.***XXX-XX (shows only last 6 digits)
        """
        cpf = getattr(obj, "cpf", None)
        if not cpf or len(cpf) < 6:
            return cpf
        # Keep only last 6 characters visible
        return f"***.***.{cpf[-6:]}"

    class Meta:
        model = get_user_model()
        fields = [
            "id",
            "username",
            "email",
            "password",
            "first_name",
            "last_name",
            "telefone",
            "cargo",
            "cpf",  # Full CPF (write-only for create/update)
            "cpf_masked",  # Masked CPF for display (LGPD)
            "is_active",
            "is_staff",
            "is_superuser",
            "groups",  # Read-only (nomes)
            "group_ids",  # Write-only (IDs para criar/editar)
            "group_ids_display",  # Read-only (IDs para popular form de edição)
            "gerencia_id",  # Write-only (cria/atualiza vínculo EquipeGerencia)
            "gerencia_atual",  # Read-only (hidrata a gerência atual no EDIT)
            "equipe_administrativa",  # Papel EQUIPE na gerência do form (lido em to_representation)
            "lotacao_reservada",  # Read-only (a lotação desta conta só o superusuário altera)
            "date_joined",
            "last_login",
        ]
        # P1.1: is_staff permanece read-only
        # LGPD: CPF is write-only (use cpf_masked for display)
        read_only_fields = ["id", "date_joined", "last_login", "is_staff"]
        extra_kwargs = {
            "password": {"write_only": True},
            "cpf": {"write_only": True},  # LGPD: don't expose full CPF in responses
            # D14: o login é o CPF; ao criar, o servidor o grava (`_login_igual_ao_cpf`).
            "username": {"required": False},
        }

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        """
        Regras de segurança para operações sensíveis de admin.
        """
        attrs = super().validate(attrs)
        attrs_typed = cast(dict[str, object], attrs)

        request: Any = self.context.get("request")
        request_user: Any = getattr(request, "user", None)
        instance: Any = self.instance

        # P0-0 (Tier-0, auditoria 2026-07-17): um não-superuser nunca altera uma
        # conta que já é superuser. Defense-in-depth — a queryset de
        # `UsuarioAdminViewSet` já retorna 404 antes daqui; esta checagem
        # protege qualquer reuso futuro do serializer fora daquela view.
        if (
            instance is not None
            and getattr(instance, "is_superuser", False)
            and not (request_user and getattr(request_user, "is_superuser", False))
        ):
            raise serializers.ValidationError(
                {"detail": "Você não tem permissão para alterar uma conta de superusuário."}
            )

        # M07-01/M07-02 (#1616/#1617; S4 do PR 10): defense-in-depth ator×alvo — SSOT
        # `can_admin_mutate_target` (desde 16/10/2026 só a conta de superusuário é protegida).
        # A view (`UsuarioAdminViewSet.get_object`) barra antes daqui; esta checagem protege
        # reuso do serializer fora daquela view.
        if instance is not None and request_user is not None and not can_admin_mutate_target(request_user, instance):
            raise serializers.ValidationError({"detail": "Você não tem permissão para alterar esta conta."})

        current_is_superuser = bool(getattr(instance, "is_superuser", False)) if instance is not None else False
        current_is_active = bool(getattr(instance, "is_active", True)) if instance is not None else True
        target_is_superuser = (
            bool(attrs_typed["is_superuser"]) if "is_superuser" in attrs_typed else current_is_superuser
        )
        target_is_active = bool(attrs_typed["is_active"]) if "is_active" in attrs_typed else current_is_active
        incoming_is_superuser = "is_superuser" in attrs_typed

        # Apenas superuser pode alterar is_superuser.
        if incoming_is_superuser and (not request_user or not getattr(request_user, "is_superuser", False)):
            raise serializers.ValidationError(
                {"is_superuser": "Apenas superusuários podem alterar o campo is_superuser."}
            )

        if instance and getattr(instance, "is_superuser", False):
            # Bloqueia auto-demotion de superuser.
            if (
                request_user
                and getattr(request_user, "id", None) == getattr(instance, "id", None)
                and incoming_is_superuser
                and not target_is_superuser
            ):
                raise serializers.ValidationError(
                    {"is_superuser": "Você não pode remover seu próprio privilégio de superusuário."}
                )

            # Protege o último superuser ativo.
            removing_superuser = getattr(instance, "is_superuser", False) and not target_is_superuser
            deactivating_superuser = getattr(instance, "is_superuser", False) and not target_is_active
            if removing_superuser or deactivating_superuser:
                UserModel = get_user_model()
                has_other_active_superuser = (
                    UserModel.objects.filter(is_superuser=True, is_active=True).exclude(pk=instance.pk).exists()
                )
                if not has_other_active_superuser:
                    message = "Não é possível remover ou desativar o último superusuário ativo."
                    if removing_superuser:
                        raise serializers.ValidationError({"is_superuser": message})
                    raise serializers.ValidationError({"is_active": message})

        # LIB-64 PR 3 (A3): desativar a conta não encerra a lotação. Reativar quem está numa função que ganhou poder
        # pela tela daria esse poder por um não superusuário, e a prévia das funções não mostrou a pessoa.
        if (
            instance is not None
            and not current_is_active
            and target_is_active
            and not self._actor_is_superuser()
            and reativar_e_so_do_superusuario(instance)
        ):
            raise serializers.ValidationError({"is_active": _REATIVAR_SO_SUPERUSUARIO})

        # Decisão do dono de 17/10/2026: o DAT (`manage_lotacao_comum`) lota nas gerências comuns. Sem a
        # policy, a lotação de não-superuser segue ignorada; com ela, a mudança fora da regra é 400.
        self._lotacao_comum = (
            not self._actor_is_superuser()
            and user_has_policy(request_user, "manage_lotacao_comum")
            and self._valida_lotacao_comum(attrs_typed)
        )

        # Marcar "Equipe administrativa" precisa de uma gerência (o vínculo é nela). Só vale para quem
        # lota: de outro ator o campo é ignorado, como a lotação toda.
        if (
            attrs_typed.get("equipe_administrativa")
            and attrs_typed.get("gerencia_id") is None
            and (self._actor_is_superuser() or self._lotacao_comum)
            and not (instance is not None and tem_equipe_administrativa(instance))
        ):
            raise serializers.ValidationError({"gerencia_id": "Escolha a gerência da equipe administrativa."})

        self._login_igual_ao_cpf(attrs_typed)
        return attrs

    def _login_igual_ao_cpf(self, attrs: dict[str, object]) -> None:
        """D14: o login é o CPF (lote C do alinhamento, 06/11/2026).

        Criar grava `username = cpf` (o login pedido é ignorado). Trocar o CPF leva o login junto quando ele
        era o CPF antigo e o pedido não o troca por outro; vai no mesmo `update`, então na mesma transação e
        no mesmo registro de auditoria (`campos`). Login que já é de outra conta: 400 no CPF (o banco
        recusaria com 500).
        """
        instance: Any = self.instance
        cpf = attrs.get("cpf")
        if not cpf:
            return
        if instance is None:
            attrs["username"] = cpf
        elif (
            cpf != instance.cpf
            and instance.username == instance.cpf
            and attrs.get("username", instance.username) == instance.username
        ):
            attrs["username"] = cpf
        else:
            return
        outras = get_user_model().objects.filter(username=attrs["username"])
        if instance is not None:
            outras = outras.exclude(pk=instance.pk)
        if outras.exists():
            raise serializers.ValidationError({"cpf": "Este CPF já é o login de outra conta."})

    def validate_group_ids(self, value: list[Group]) -> list[Group]:
        """
        P1.1: Validate group_ids against whitelist and self-modification.

        Rules:
        - Only groups in ALLOWED_GROUPS can be assigned
        - Users cannot modify their own groups: LIB-64 (23/11/2026) — vale para o conjunto FINAL
          (`grupos_resultantes`). O form reenvia as funções em todo salvar; reenviar as mesmas não muda nada.
        """
        request = self.context.get("request")
        instance = self.instance  # None for create, User object for update

        # Check if user is trying to modify their own groups (P1.1)
        if instance and request and instance.id == request.user.id:
            antes = list(instance.groups.all())
            final = grupos_resultantes(antes, value, nomes_grupos_funcao())
            if {g.pk for g in final} != {g.pk for g in antes}:
                raise serializers.ValidationError("Você não pode modificar seus próprios grupos.")

        allowed_groups = get_assignable_group_names()

        # Validate groups against dynamic whitelist (P1.1/#832)
        for group in value:
            if group.name not in allowed_groups:
                allowed_list = ", ".join(sorted(allowed_groups))
                raise serializers.ValidationError(f"Grupo '{group.name}' não permitido. Grupos válidos: {allowed_list}")

        return value

    def _actor_is_superuser(self) -> bool:
        request: Any = self.context.get("request")
        actor: Any = getattr(request, "user", None)
        return bool(actor and getattr(actor, "is_superuser", False))

    def _actor(self) -> Any:
        return getattr(self.context.get("request"), "user", None)

    def _valida_lotacao_comum(self, attrs: dict[str, object]) -> bool:
        """Lotação pelo DAT (decisão do dono de 17/10/2026). False: o salvar não muda a lotação (o form
        reenvia tudo, #2071) e nada é aplicado. True: muda e pode. 400 com o motivo quando não pode.

        Mexe só nas funções de `PAPEL_POR_FUNCAO`, em gerência comum (`lotacao_reservada`), em conta que
        não é a própria e não tem vínculo reservado vigente (protege também o encerramento).
        """
        instance: Any = self.instance
        antes: set[Any] = set(instance.groups.all()) if instance is not None else set()
        funcoes = nomes_grupos_funcao()
        funcoes_antes = {g for g in antes if g.name in funcoes}
        enviados: set[Any] | None = set(cast(list[Any], attrs["groups"])) if "groups" in attrs else None
        mexidos = (enviados - antes) | (funcoes_antes - enviados) if enviados is not None else set()
        gerencia: Any = attrs.get("gerencia_id")
        exibido = _vinculo_exibido(instance) if instance is not None else None
        nova_gerencia = gerencia is not None and (exibido is None or exibido.gerencia_id != gerencia.pk)
        equipe_antes = instance is not None and tem_equipe_administrativa(instance)
        equipe = attrs.get("equipe_administrativa")
        equipe_depois = equipe_antes if equipe is None else bool(equipe)
        if not (mexidos or nova_gerencia or equipe_depois != equipe_antes):
            return False

        if instance is not None and instance.pk == getattr(self._actor(), "pk", None):
            raise serializers.ValidationError({"gerencia_id": "A sua própria lotação só o superusuário altera."})
        if instance is not None and tem_lotacao_reservada(instance):
            raise serializers.ValidationError({"gerencia_id": _LOTACAO_DELA_SO_SUPERUSUARIO})
        fora = sorted(g.name for g in mexidos if g.name not in PAPEL_POR_FUNCAO)
        if fora:
            raise serializers.ValidationError({"group_ids": f"Só o superusuário dá ou tira: {', '.join(fora)}."})
        # Sem `gerencia_id`, a gerência exibida: é a que o próximo salvar do form reenvia (e sincroniza).
        alvo = gerencia if gerencia is not None else (exibido.gerencia if exibido is not None else None)
        if alvo is not None:
            papeis = papeis_de_grupos(enviados if enviados is not None else funcoes_antes)
            papeis |= {PAPEL_EQUIPE} if equipe_depois else set()
            if gerencia_reservada(alvo) or any(lotacao_reservada(alvo, p) for p in papeis):
                raise serializers.ValidationError({"gerencia_id": _LOTAR_SO_SUPERUSUARIO})
        return True

    def _apply_lotacao(
        self, user: Any, groups: Any, gerencia: Any, actor: Any, before_group_ids: Any, equipe: bool | None = None
    ) -> None:
        """Aplica grupos + vínculo de gerência (chamado por create/update; superuser ou o DAT dentro da regra).

        #2071 — o salvar mexe só no que o form mudou (o form mostra as FUNÇÕES e UMA gerência):
        - `group_ids` substitui só os grupos de FUNÇÃO; os demais (setor, permissão funcional) ficam.
        - O grupo de setor derivado da gerência (`setor_group_for`, nome == `setor_canonico`) entra e
          sai só quando a gerência muda (ou na primeira lotação); a gerência aprovadora não deriva grupo.
          Só com função que tem papel (`papeis_de_grupos`); o papel EQUIPE nunca dá grupo.
        - A lotação `EquipeGerencia` só é re-sincronizada quando a gerência ou os PAPÉIS mudam. Aí o form
          é a fonte: encerra os outros vínculos; sem papel nenhum, encerra todos (revoga a aprovação).
        - `groups=None` = não mexer nas funções; `gerencia` ausente/`_UNSET`/None = não mexer na lotação.
        - O papel EQUIPE não vem de função: `equipe` (o campo `equipe_administrativa`) o põe ou tira;
          None = manter como está. Ele entra nos papéis de antes e de depois, então salvar sem mudar não
          o apaga e dar ou tirar uma função o mantém.
        - PR B1: audita a concessão/revogação do poder de aprovar solicitações (vínculo GERENTE
          na gerência aprovadora ou, desde o PR 11, vínculo EQUIPE/GERENTE no DAT ou no Controle) —
          antes/depois de grupos + vínculo.
        - Audita a mudança dos vínculos vigentes (`UPDATE` de `Usuario` com `lotacao_antes`/`lotacao_depois`;
          17/10/2026), que entra na segregação da PA-02.
        """
        has_gerencia = gerencia is not None and gerencia is not _UNSET
        decide_de_novo = not getattr(actor, "is_superuser", False)
        if decide_de_novo:
            # O DAT: a validação leu sem trava. Decide de novo, antes de mexer, com as gerências de antes e a de
            # destino travadas, as linhas que `editar_funcoes` trava: a função de onde a pessoa sai ou para onde vai
            # pode ter acabado de ganhar poder (A3).
            travar_gerencias_de(user, *([gerencia] if has_gerencia else []))
            if tem_lotacao_reservada(user):
                raise serializers.ValidationError({"gerencia_id": _LOTACAO_DELA_SO_SUPERUSUARIO})
        base_antes = solicitation_approval_basis(user)
        lotacao_antes = _lotacao_vigente(user)
        aprovava = base_antes is not None
        funcoes = nomes_grupos_funcao()
        antes = list(user.groups.all())
        exibido = _vinculo_exibido(user)
        anterior = exibido.gerencia if exibido is not None else None
        nova_lotacao = has_gerencia and (anterior is None or anterior.pk != gerencia.pk)

        final = grupos_resultantes(antes, groups, funcoes)
        # O grupo de setor só vem de lotação com papel de FUNÇÃO (FORMADOR/COORDENADOR/APOIO/GERENTE): o papel
        # EQUIPE nunca concede grupo, e sem função com papel não há lotação que o explique.
        if nova_lotacao and papeis_de_grupos(final):
            setor_antigo = setor_group_for(anterior, com_capacidade=True) if anterior is not None else None
            setor_novo = setor_group_for(gerencia)
            if (
                setor_antigo is not None
                and setor_antigo != setor_novo
                and (groups is None or setor_antigo not in groups)
            ):
                final = [g for g in final if g != setor_antigo]
            if setor_novo is not None and setor_novo not in final:
                final.append(setor_novo)
        if {g.pk for g in final} != {g.pk for g in antes}:
            user.groups.set(final)
        # #1672: atribuicao de grupos (privilegio) auditada (no-op sem delta).
        auditar_assign_groups(
            actor=actor,
            target_user=user,
            before_group_ids=before_group_ids,
            after_group_ids=[g.pk for g in final],
            imediato=True,
        )
        equipe_antes = tem_equipe_administrativa(user)
        equipe_depois = equipe_antes if equipe is None else equipe
        papeis = papeis_de_grupos(final) | ({PAPEL_EQUIPE} if equipe_depois else set())
        papeis_antes = papeis_de_grupos(antes) | ({PAPEL_EQUIPE} if equipe_antes else set())
        # O vínculo GERENTE na gerência aprovadora exige a função Gerente (tirada aqui ou na tela de Grupos).
        # Encerrá-lo conta como mudança de papel: a lotação exibida é refeita com os papéis que ficaram.
        encerrou_gerente = (
            groups is not None and "Gerente" not in {g.name for g in final} and encerrar_gerente_aprovador(user)
        )
        if papeis_antes and not papeis:
            # Tirou todas as funções com papel (com ou sem gerência): encerra a lotação e, com ela,
            # o poder de aprovar de quem era GERENTE na gerência aprovadora.
            encerrar_lotacao(user)
        elif has_gerencia and papeis and (nova_lotacao or papeis != papeis_antes or encerrou_gerente):
            # O destino já está travado (início do método): decide de novo com os papéis finais.
            if decide_de_novo and (gerencia_reservada(gerencia) or any(lotacao_reservada(gerencia, p) for p in papeis)):
                raise serializers.ValidationError({"gerencia_id": _LOTAR_SO_SUPERUSUARIO})
            sync_user_lotacao(user, gerencia, papeis)
        lotacao_depois = _lotacao_vigente(user)
        if lotacao_depois != lotacao_antes:
            registrar_auditoria(
                actor=actor,
                action=AuditLog.Action.UPDATE,
                # `Usuario`: a segregação da PA-02 (`contas_alteradas_por`) lê só esse model_name, e mudar a
                # lotação de alguém conta como alterar a conta dele.
                model_name="Usuario",
                details={"target_user_id": user.pk, "lotacao_antes": lotacao_antes, "lotacao_depois": lotacao_depois},
                imediato=True,
            )
        # PR 10: a base `capacidade_aprovar` lê as capacidades pelo cache, que o `base_antes` acabou
        # de preencher e os sinais só limpam no commit. Limpa antes de ler o "depois" e de novo depois,
        # para não deixar no cache um estado que a transação ainda pode desfazer.
        invalidate_user_functional_permissions_cache(user.pk)
        base = solicitation_approval_basis(user)
        invalidate_user_functional_permissions_cache(user.pk)
        aprova = base is not None
        if aprova != aprovava:
            registrar_auditoria(
                actor=actor,
                action=AuditLog.Action.USER_PRIVILEGE_CHANGED,
                model_name="Usuario",
                details={
                    "target_user_id": user.pk,
                    "autoridade_aprovacao": "concedida" if aprova else "revogada",
                },
                imediato=True,
            )

    @staticmethod
    def _definir_senha_por_admin(user: Any, password: str, actor: Any, *, contexto: str) -> None:
        """Grava a senha definida por esta API (criar usuário / redefinir senha) e audita (#1672).

        Senha dada por OUTRA pessoa liga `deve_trocar_senha`: a dona da conta entra com ela e
        só usa o sistema depois de escolher a própria. Quem muda a PRÓPRIA senha por esta rota
        (ator == alvo) não é marcado. Sem ator identificável, marca (lado seguro). É o único
        lugar da API que liga a marca; o campo fica fora de `Meta.fields`, então não é gravável
        por PATCH/POST.
        """
        user.set_password(password)
        if actor is None or actor.pk != user.pk:
            user.deve_trocar_senha = True
        # F1 (scan 16/10/2026): redefinir a senha de conta existente de OUTRA pessoa deixa o aviso
        # "Sua senha foi redefinida por <rótulo> em dd/mm/aaaa" para o próximo acesso dela.
        if contexto == "update" and actor is not None and actor.pk != user.pk:
            user.senha_redefinida_por = actor
            user.senha_redefinida_em = timezone.now()
        user.save()
        # Item 38: a senha nova vale na hora; sem isto, os erros de antes mantinham a conta bloqueada.
        # No commit: se o salvar for recusado depois (ex.: `_apply_lotacao`), a senha volta e o bloqueio fica.
        # Import local: views_auth -> views.utils -> pacote views -> serializers (ciclo).
        from apps.core.views_auth import limpar_bloqueio_da_conta

        transaction.on_commit(lambda: limpar_bloqueio_da_conta(user), robust=True)
        auditar_reset_senha(actor=actor, target_user=user, contexto=contexto, imediato=True)

    @transaction.atomic
    def create(self, validated_data: dict[str, Any]) -> Any:
        """Create user with hashed password, groups e vínculo de gerência.

        PR 10 (D2): os registros da conta (`registrar_auditoria(..., imediato=True)`) entram na mesma
        transação; se o insert falhar, a conta não é criada (a segregação por histórico lê esses registros).
        """
        groups = validated_data.pop("groups", None)
        gerencia = validated_data.pop("gerencia_id", None)
        equipe = validated_data.pop("equipe_administrativa", None)
        password = validated_data.pop("password", None)

        user = super().create(validated_data)
        actor = self._actor()

        # M07-03 (#1618): a criacao e a concessao inicial de flags auditam igual ao
        # Django Admin (antes o path REST so auditava senha e grupos).
        registrar_auditoria(
            actor=actor,
            action=AuditLog.Action.CREATE,
            model_name="Usuario",
            details={"target_user_id": user.pk, "target_username": redact_username(user.username)},
            imediato=True,
        )
        auditar_privilege_flags(actor=actor, target_user=user, before=None, via="rest_api", imediato=True)

        if password:
            self._definir_senha_por_admin(user, password, actor, contexto="create")
        else:
            # P27: conta sem senha no formulário fica sem senha (o campo vazio contava como utilizável).
            user.set_unusable_password()
            user.save(update_fields=["password"])

        # P0-1 Tier-0 (D-1=2a): membership + lotação são do superuser. Desde 17/10/2026 o DAT
        # (`manage_lotacao_comum`) lota nas gerências comuns, validado em `_valida_lotacao_comum`;
        # de qualquer outro não-superuser, group_ids / gerencia_id são ignorados.
        if self._actor_is_superuser() or self._lotacao_comum:
            self._apply_lotacao(user, groups, gerencia, actor, before_group_ids=[], equipe=equipe)

        return user

    @transaction.atomic
    def update(self, instance: Any, validated_data: dict[str, Any]) -> Any:
        """Update user, hash password e sincroniza lotação de gerência (atômico: #2071 pode recusar).

        PR 10 (D2): o `UPDATE` do AuditLog lista só os campos cadastrais que MUDARAM (o formulário manda
        todos em todo salvar; salvar sem mudança não grava nada), e os registros da conta entram na
        mesma transação (`imediato=True`).
        """
        groups = validated_data.pop("groups", None)
        # _UNSET distingue "não enviado" (não mexe no vínculo) de enviado (PATCH parcial).
        gerencia = validated_data.pop("gerencia_id", _UNSET)
        equipe = validated_data.pop("equipe_administrativa", None)
        password = validated_data.pop("password", None)
        actor = self._actor()
        # LIB-64 (SEG-2/SEG-3): na própria conta, `group_ids` só é validado (`validate_group_ids` já provou que
        # o conjunto final não muda) e não é aplicado. Assim o salvar não dispara o que deriva das funções
        # (`encerrar_gerente_aprovador`, re-sincronizar a lotação) nem grava a partir dos grupos lidos na
        # validação, fora desta transação. Limite: se o salvar também troca a gerência, a lotação recalcula os
        # grupos a partir do retrato lido antes (ver rbac.spec.md, "Os próprios grupos").
        if actor is not None and actor.pk == instance.pk:
            groups = None
        before_group_ids = set(instance.groups.values_list("pk", flat=True))
        # M07-03 (#1618): snapshot dos flags ANTES do super().update (DRF muta a instance
        # in-place — ler depois daria before==after e nada auditaria).
        before_flags = {f: bool(getattr(instance, f)) for f in ("is_superuser", "is_staff", "is_active")}
        # A3: a validação leu sem trava. Decide de novo com as gerências da pessoa travadas (corrida com
        # `editar_funcoes`): a função pode ter ganhado poder no meio.
        if (
            not before_flags["is_active"]
            and validated_data.get("is_active")
            and not self._actor_is_superuser()
            and reativar_e_so_do_superusuario(instance, travar=True)
        ):
            raise serializers.ValidationError({"is_active": _REATIVAR_SO_SUPERUSUARIO})
        cadastrais_antes = {
            k: getattr(instance, k, None) for k in validated_data if k not in ("is_superuser", "is_staff", "is_active")
        }

        user = super().update(instance, validated_data)
        cadastral_keys = sorted(k for k, antes in cadastrais_antes.items() if getattr(user, k, None) != antes)

        # #1894: desativação decidida NO SISTEMA (admin) é LOCAL -> marca `desativado_localmente`
        # para o import never-reactivate (o import nunca liga False->True com a flag). Reativar
        # (ação humana) limpa a flag. Reage só à TRANSIÇÃO real de is_active.
        was_active = before_flags["is_active"]
        if was_active and not user.is_active and not user.desativado_localmente:
            user.desativado_localmente = True
            user.save(update_fields=["desativado_localmente"])
        elif not was_active and user.is_active and user.desativado_localmente:
            user.desativado_localmente = False
            user.save(update_fields=["desativado_localmente"])

        # M07-03: flip de privilegio via REST (activate/deactivate/promote) audita igual ao Admin.
        auditar_privilege_flags(actor=actor, target_user=user, before=before_flags, via="rest_api", imediato=True)
        # M07-03: alteracao cadastral — so os NOMES dos campos que mudaram (nunca valores/PII).
        if cadastral_keys:
            registrar_auditoria(
                actor=actor,
                action=AuditLog.Action.UPDATE,
                model_name="Usuario",
                details={
                    "target_user_id": user.pk,
                    "target_username": redact_username(user.username),
                    "campos": cadastral_keys,
                },
                imediato=True,
            )

        if password:
            self._definir_senha_por_admin(user, password, actor, contexto="update")

        # P0-1 Tier-0 (D-1=2a): membership + lotação são do superuser e, nas gerências comuns, do
        # DAT (ver create()). De outro não-superuser, group_ids / gerencia_id são ignorados.
        if self._actor_is_superuser() or self._lotacao_comum:
            self._apply_lotacao(user, groups, gerencia, actor, before_group_ids=before_group_ids, equipe=equipe)

        return user

    def validate_password(self, value: str) -> str:
        """
        Validate password using Django's password validators.
        Enforces minimum length of 8 characters and Django's AUTH_PASSWORD_VALIDATORS.
        """
        if value:
            # Minimum length check
            if len(value) < 8:
                raise serializers.ValidationError("A senha deve ter no mínimo 8 caracteres.")

            # Use Django's validate_password for consistent policy
            try:
                validate_password(value)
            except ValidationError as e:
                raise serializers.ValidationError(list(e.messages))

        return value


class ChangePasswordSerializer(serializers.Serializer):
    """Troca de senha self-service (POST /api/me/change-password/).

    Valida a senha atual (``check_password`` do usuario no contexto) e a nova senha
    com os validadores do Django (``AUTH_PASSWORD_VALIDATORS``) COM o usuario — sem ele a
    regra de semelhanca com nome/CPF/e-mail nao roda. Recusa tambem a volta a senha recebida
    de outra pessoa (``Usuario.senha_recebida_hash``). NAO persiste — a view chama
    ``set_password`` + ``update_session_auth_hash``.
    """

    old_password = serializers.CharField(write_only=True, trim_whitespace=False)
    new_password = serializers.CharField(write_only=True, trim_whitespace=False)

    def validate_new_password(self, value: str) -> str:
        if len(value) < 8:
            raise serializers.ValidationError("A senha deve ter no minimo 8 caracteres.")
        return value

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        request = self.context.get("request")
        user = request.user if request is not None else None
        if user is None or not user.check_password(attrs["old_password"]):
            raise serializers.ValidationError({"old_password": "Senha atual incorreta."})
        if attrs["old_password"] == attrs["new_password"]:
            raise serializers.ValidationError({"new_password": "A nova senha deve ser diferente da senha atual."})
        # A senha recebida e a mesma para todos: voltar a ela deixaria a conta aberta e sem a marca.
        recebida = user.senha_recebida_hash
        if recebida and check_password(attrs["new_password"], recebida):
            raise serializers.ValidationError(
                {"new_password": "Esta é a senha que você recebeu no primeiro acesso. Escolha outra."}
            )
        try:
            validate_password(attrs["new_password"], user=user)
        except ValidationError as e:
            raise serializers.ValidationError({"new_password": list(e.messages)})
        return attrs


class GroupSerializer(serializers.ModelSerializer):
    """
    Serializer for Django Group model (Admin CRUD).

    Used by Admin DAT for managing user groups/sectors.
    GAP-002 (resolved): Created in Phase 1 Iteration 2.
    """

    permissions = serializers.SerializerMethodField(read_only=True)
    user_count = serializers.SerializerMethodField(read_only=True)
    permissoes_funcionais = serializers.SerializerMethodField(read_only=True)
    group_type = serializers.SerializerMethodField(read_only=True)
    group_type_input = serializers.ChoiceField(
        choices=GroupClassificacao.Tipo.choices,
        required=False,
        allow_null=True,
        write_only=True,
    )
    # D4 (ADR-020): a matriz Grupo×Capacidade muda só por PR (migration com
    # `# noqa: RBAC-migration-allowed`). O campo segue aceito para a aba aberta com o bundle
    # antigo (manda `[]` ao criar e os ids atuais ao editar), mas nunca grava.
    permissao_funcional_ids = serializers.PrimaryKeyRelatedField(
        many=True,
        queryset=PermissaoFuncional.objects.all(),
        required=False,
        allow_empty=True,
        write_only=True,
        source="permissoes_funcionais",
    )

    class Meta:
        model = Group
        fields = [
            "id",
            "name",
            "permissions",
            "user_count",
            "permissoes_funcionais",
            "group_type",
            "group_type_input",
            "permissao_funcional_ids",
        ]
        read_only_fields = ["id", "permissions", "user_count"]

    def get_permissions(self, obj: Group) -> list[str]:
        """Return list of permission codenames."""
        return [f"{p.content_type.app_label}.{p.codename}" for p in obj.permissions.all()]

    def get_user_count(self, obj: Group) -> int:
        """Return count of users in this group."""
        return obj.user_set.count()

    def get_permissoes_funcionais(self, obj: Group) -> list[dict[str, Any]]:
        return [
            {
                "id": permissao.id,
                "codename": permissao.codename,
                "label": permissao.label,
                "category": permissao.category,
            }
            for permissao in obj.permissoes_funcionais.all().order_by("category", "label")
        ]

    def get_group_type(self, obj: Group) -> str | None:
        classificacao = getattr(obj, "rbac_classificacao", None)
        if classificacao is not None:
            return cast(str, classificacao.tipo)
        if obj.name in SETOR_GROUPS:
            return GroupClassificacao.Tipo.SETOR
        if obj.name in FUNCAO_GROUPS:
            return GroupClassificacao.Tipo.FUNCAO
        return None

    def validate_name(self, value: str) -> str:
        instance = self.instance
        if instance and instance.name in RESERVED_GROUPS and value != instance.name:
            request: Any = self.context.get("request")
            confirmed = False
            if request is not None:
                confirmed = str(request.query_params.get("confirm_reserved", "")).lower() == "true"
            if not confirmed:
                raise serializers.ValidationError(
                    "Grupo reservado. Para renomear, use ?confirm_reserved=true na requisição."
                )
        return value

    def validate_permissao_funcional_ids(self, value: list[PermissaoFuncional]) -> list[PermissaoFuncional]:
        """D4: 400 só quando o conjunto enviado difere do atual (o de um grupo novo é vazio)."""
        instance: Group | None = self.instance
        atual = set(instance.permissoes_funcionais.values_list("pk", flat=True)) if instance is not None else set()
        if {p.pk for p in value} != atual:
            raise serializers.ValidationError(
                "As capacidades de um grupo não mudam pela tela: capacidades mudam por PR."
            )
        return value

    def create(self, validated_data: dict[str, Any]) -> Group:
        group_type = validated_data.pop("group_type_input", None)
        validated_data.pop("permissoes_funcionais", None)  # D4: validado igual ao atual, nunca grava
        instance = super().create(validated_data)
        if group_type:
            GroupClassificacao.objects.update_or_create(group=instance, defaults={"tipo": group_type})
        return instance

    def update(self, instance: Group, validated_data: dict[str, Any]) -> Group:
        group_type = validated_data.pop("group_type_input", None)
        validated_data.pop("permissoes_funcionais", None)  # D4: validado igual ao atual, nunca grava
        instance = super().update(instance, validated_data)
        if group_type:
            GroupClassificacao.objects.update_or_create(group=instance, defaults={"tipo": group_type})
        return instance


class PermissaoFuncionalSerializer(serializers.ModelSerializer):
    groups = serializers.SerializerMethodField(read_only=True)

    class Meta:
        model = PermissaoFuncional
        fields = [
            "id",
            "codename",
            "label",
            "description",
            "category",
            "is_system",
            "groups",
        ]
        read_only_fields = fields

    def get_groups(self, obj: PermissaoFuncional) -> list[dict[str, Any]]:
        return [{"id": group.id, "name": group.name} for group in obj.groups.all().order_by("name")]
