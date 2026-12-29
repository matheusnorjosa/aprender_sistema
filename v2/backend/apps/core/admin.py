from __future__ import annotations

import csv
import logging
from pathlib import Path
from typing import Any

from django import forms
from django.conf import settings
from django.contrib import admin
from django.db import transaction
from django.db.models import QuerySet
from django.http import HttpRequest, HttpResponse

# Fase 1 - Plano DAT/GCal: Admin restrito a superusers
from .admin_site import admin_site
from .models import (
    AcaoDAT,
    AcaoInstancia,
    AcaoTemplate,
    AcaoTemplateExecutor,
    AuditLog,
    AvailabilityBlock,
    CicloAcoes,
    Deslocamento,
    FeriadoLocal,
    Municipio,
    NotificacaoInterna,
    Participation,
    PermissaoFuncional,
    Projeto,
    RegistroAncora,
    RegistroConclusaoAcao,
    Solicitacao,
    TipoEvento,
    Usuario,
)
from .rbac.helpers import MSG_FLUXO_SUPER_SO_NA_SUPERINTENDENCIA, fluxo_super_fora_da_superintendencia
from .services.acoes_internas_exclusao import apagar_acao, apagar_ciclo
from .services.evento_sem_projeto import (
    MSG_CRIAR_SEM_PROJETO_NO_ADMIN,
    MSG_EVENTO_SEM_PROJETO_NO_ADMIN,
    MSG_TROCA_DE_TIPO,
    eh_tipo_sem_projeto,
    sem_projeto,
    tipo_exige_projeto,
)
from .services.solicitacao_projetos import (
    MSG_SEGUNDO_SEM_PRIMEIRO,
    combo_nao_permitido,
    grupo_de_projetos_invalido,
    mudanca_de_grupo_bloqueada,
)
from .utils.csv_sanitize import sanitize_csv_value
from .utils.net import get_client_ip

# pyright: reportMissingTypeArgument=false, reportAttributeAccessIssue=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false


class CPFFilter(admin.SimpleListFilter):
    """Filtro para CPF ausente/preenchido."""

    title = "CPF"
    parameter_name = "cpf_status"

    def lookups(self, request: HttpRequest, model_admin: Any) -> list[tuple[Any, str]]:
        return [
            ("missing", "Ausente"),
            ("filled", "Preenchido"),
        ]

    def queryset(self, request: HttpRequest, queryset: QuerySet[Any]) -> QuerySet[Any] | None:
        if self.value() == "missing":
            return queryset.filter(cpf__isnull=True) | queryset.filter(cpf="")
        if self.value() == "filled":
            return queryset.exclude(cpf__isnull=True).exclude(cpf="")
        return queryset


class UsuarioAdmin(admin.ModelAdmin):
    list_display = ("username", "email", "cpf", "cargo", "is_active")
    search_fields = ("username", "email", "cpf", "first_name", "last_name")
    list_filter = ("is_active", "is_staff", "cargo", CPFFilter)
    actions = ["export_usuarios_sem_cpf"]

    @admin.action(description="Exportar usuários sem CPF (CSV)")
    def export_usuarios_sem_cpf(self, request: HttpRequest, queryset: QuerySet[Usuario]) -> HttpResponse:
        """Exporta usuários sem CPF para CSV."""
        # Filtrar apenas usuários sem CPF no queryset selecionado
        usuarios_sem_cpf = queryset.filter(cpf__isnull=True) | queryset.filter(cpf="")

        # Gerar CSV em memória
        response = HttpResponse(content_type="text/csv")
        response["Content-Disposition"] = 'attachment; filename="usuarios_sem_cpf.csv"'

        writer = csv.writer(response)
        writer.writerow(["Username", "Email", "Nome Completo", "CPF", "Cargo", "Ativo"])

        for user in usuarios_sem_cpf:
            nome_completo = f"{user.first_name} {user.last_name}".strip()
            writer.writerow(
                [
                    sanitize_csv_value(user.username),
                    sanitize_csv_value(user.email),
                    sanitize_csv_value(nome_completo),
                    user.cpf or "",
                    sanitize_csv_value(user.cargo or ""),
                    "Sim" if user.is_active else "Não",
                ]
            )

        # Também salvar em out_etl para auditoria
        try:
            out_dir = Path(settings.IMPORT_OUTPUT_DIR)
            out_dir.mkdir(parents=True, exist_ok=True)
            csv_path = out_dir / "usuarios_sem_cpf.csv"

            with open(csv_path, "w", newline="", encoding="utf-8") as f:
                writer_file = csv.writer(f)
                writer_file.writerow(["Username", "Email", "Nome Completo", "CPF", "Cargo", "Ativo"])
                for user in usuarios_sem_cpf:
                    nome_completo = f"{user.first_name} {user.last_name}".strip()
                    writer_file.writerow(
                        [
                            sanitize_csv_value(user.username),
                            sanitize_csv_value(user.email),
                            sanitize_csv_value(nome_completo),
                            user.cpf or "",
                            sanitize_csv_value(user.cargo or ""),
                            "Sim" if user.is_active else "Não",
                        ]
                    )
        except Exception as e:
            # Se falhar ao salvar em out_etl, apenas retornar o CSV via HTTP
            logger = logging.getLogger(__name__)
            logger.warning(f"Failed to save audit file to {settings.IMPORT_OUTPUT_DIR}: {e}")

        return response

    def save_model(self, request: HttpRequest, obj: Usuario, form: Any, change: bool) -> None:
        """
        #1672: audita flips de flags de privilégio (is_superuser/is_staff/is_active)
        feitos pelo Django admin — caminho superuser-only que antes não deixava
        trilha (contraste com a mutação equivalente via API, que gera auditoria).
        Mudança de grupos vai pelo `save_related` (m2m). O change_view do admin já
        roda em `transaction.atomic()`, então o on_commit reflete o commit real.
        """
        from apps.core.services.audit import auditar_privilege_flags

        before: dict[str, Any] = {}
        if change and obj.pk:
            before = Usuario.objects.filter(pk=obj.pk).values("is_superuser", "is_staff", "is_active").first() or {}
        super().save_model(request, obj, form, change)
        # SSOT com o path REST (#1618): mesma logica before/after + contrato de details,
        # para os dois caminhos (Admin e API) nao voltarem a divergir.
        auditar_privilege_flags(actor=request.user, target_user=obj, before=(before or None), via="django_admin")

    def save_related(self, request: HttpRequest, form: Any, formsets: Any, change: bool) -> None:
        """
        #1672: audita mudança de grupos (membership = privilégio) feita pelo Django
        admin. Captura before/after e delega a `auditar_assign_groups` — mesma trilha
        ASSIGN_GROUPS emitida pela API REST.
        """
        from apps.core.services.audit import auditar_assign_groups

        obj: Usuario = form.instance
        before_group_ids = set(obj.groups.values_list("pk", flat=True)) if obj.pk else set()
        super().save_related(request, form, formsets, change)
        after_group_ids = set(obj.groups.values_list("pk", flat=True))
        auditar_assign_groups(
            actor=request.user,
            target_user=obj,
            before_group_ids=before_group_ids,
            after_group_ids=after_group_ids,
        )


class MunicipioAdmin(admin.ModelAdmin):
    list_display = ("nome", "uf", "ativo")
    search_fields = ("nome", "uf")
    list_filter = ("uf", "ativo")


class ProjetoAdminForm(forms.ModelForm):  # type: ignore[type-arg]
    """
    PR 7 hardening RBAC (2026-04-30): força escolha explícita de `fluxo` no
    admin. Antes, como o field model tem `default="NAO_SUPER"`, o admin
    pre-selecionava o default sem exigir confirmação. O formulário agora
    exige escolha explícita (sem valor inicial), evitando criação
    silenciosa com fluxo padrão.
    """

    fluxo = forms.ChoiceField(
        choices=Projeto.FLUXO_CHOICES,
        required=True,
        label="Fluxo de aprovação",
        help_text="Obrigatório. SUPER: requer aprovação da Superintendência. NAO_SUPER: auto-aprovado.",
    )

    class Meta:  # type: ignore[misc]
        model = Projeto
        fields = "__all__"

    def clean(self) -> dict[str, Any]:
        """Regra do dono (30/09): fluxo SUPER só em projeto da gerência Superintendência.

        #2036, regra 10: projeto em evento de mais de um projeto não muda de gerência nem de fluxo. O erro vai
        no campo que mudou. `self.instance` ainda tem os valores gravados (o form só os copia depois do clean).
        """
        cleaned: dict[str, Any] = super().clean() or {}
        if fluxo_super_fora_da_superintendencia(cleaned.get("fluxo"), cleaned.get("gerencia")):
            self.add_error("fluxo", MSG_FLUXO_SUPER_SO_NA_SUPERINTENDENCIA)
        if self.instance.pk and "fluxo" in cleaned and "gerencia" in cleaned:
            gerencia_id = getattr(cleaned["gerencia"], "pk", None)
            bloqueio = mudanca_de_grupo_bloqueada(self.instance, gerencia_id=gerencia_id, fluxo=cleaned["fluxo"])
            if bloqueio:
                self.add_error("gerencia" if gerencia_id != self.instance.gerencia_id else "fluxo", bloqueio)
        return cleaned


class ProjetoAdmin(admin.ModelAdmin):
    form = ProjetoAdminForm
    list_display = ("nome", "fluxo", "ativo")
    search_fields = ("nome", "descricao")
    list_filter = ("fluxo", "ativo")


class TipoEventoAdminForm(forms.ModelForm):  # type: ignore[type-arg]
    """Eventos sem projeto (17/12/2026): o tipo de formação nunca deixa de exigir projeto (`TipoEvento.clean`, que o
    form chama) e a marca `exige_projeto` só muda em tipo que ainda não tem evento: com evento, ela reescreveria o que
    o tipo significa para eventos já criados."""

    class Meta:  # type: ignore[misc]
        model = TipoEvento
        fields = "__all__"

    def clean(self) -> dict[str, Any]:
        cleaned: dict[str, Any] = super().clean() or {}
        if self.instance.pk and "exige_projeto" in self.changed_data and self.instance.solicitacoes.exists():
            self.add_error(
                "exige_projeto", "Já existe evento deste tipo: a marca só muda em tipo sem evento. Crie outro tipo."
            )
        return cleaned


class TipoEventoAdmin(admin.ModelAdmin):
    form = TipoEventoAdminForm
    list_display = ("nome", "exige_projeto", "cor", "descricao")
    search_fields = ("nome", "descricao")
    list_filter = ()


class AvailabilityBlockAdmin(admin.ModelAdmin):
    list_display = ("usuario", "tipo", "inicio", "fim", "status", "created_at")
    search_fields = ("usuario__username", "usuario__email", "motivo")
    list_filter = ("tipo", "status", "created_at")
    readonly_fields = ("created_at", "updated_at")
    date_hierarchy = "inicio"


class SolicitacaoAdminForm(forms.ModelForm):  # type: ignore[type-arg]
    """#2036 e VIR-17: trocar o `projeto` de evento de mais de um projeto confere o grupo (regra 2) e o combo
    (`combo_nao_permitido`, VIR-17 F). Sem isso, o mesmo projeto do 2º ou do 3º daria IntegrityError (500) e um
    projeto de outra gerência, ou fora dos combos, furaria a regra.
    `projeto_2` e `projeto_3` são somente leitura aqui; eles mudam pela API ou pela carga da virada."""

    class Meta:  # type: ignore[misc]
        model = Solicitacao
        fields = "__all__"

    def _conferir_fronteira_do_projeto(self, cleaned: dict[str, Any]) -> None:
        """Eventos sem projeto (17/12/2026): o admin não cruza a fronteira que a API não cruza. `gerencia` é
        `editable=False` (fora do formulário), então o Django não confere o CHECK `gerencia IS NULL OR projeto IS NULL`:
        projeto no evento sem projeto estourava IntegrityError (500). O mesmo vale para o tipo (leva x não leva
        projeto). Na criação (tela "adicionar"), tipo que não leva projeto não entra: com projeto seria o evento que a API
        recusa, e sem projeto ficaria sem setor. Roda antes da troca de campos do `instance`, então ele ainda é o evento
        de antes."""
        evento = self.instance
        tipo = cleaned.get("tipo_evento")
        if evento.pk is None:
            if eh_tipo_sem_projeto(tipo):
                self.add_error("tipo_evento", MSG_CRIAR_SEM_PROJETO_NO_ADMIN)
            return
        if sem_projeto(evento) and cleaned.get("projeto") is not None:
            self.add_error("projeto", MSG_EVENTO_SEM_PROJETO_NO_ADMIN)
        if "tipo_evento" in self.changed_data and tipo is not None:
            if tipo_exige_projeto(tipo) != tipo_exige_projeto(evento.tipo_evento):
                self.add_error("tipo_evento", MSG_TROCA_DE_TIPO)

    def clean(self) -> dict[str, Any]:
        cleaned: dict[str, Any] = super().clean() or {}
        self._conferir_fronteira_do_projeto(cleaned)
        outros = [p for p in (self.instance.projeto_2, self.instance.projeto_3) if p is not None]
        if not outros or "projeto" not in self.changed_data or "projeto" not in cleaned:
            return cleaned
        projeto = cleaned["projeto"]
        if projeto is None:
            erro = MSG_SEGUNDO_SEM_PRIMEIRO
        else:
            erro = grupo_de_projetos_invalido(projeto, *outros) or combo_nao_permitido(projeto, *outros)
        if erro:
            self.add_error("projeto", erro)
        return cleaned


class SolicitacaoAdmin(admin.ModelAdmin):
    form = SolicitacaoAdminForm
    list_display = (
        "usuario",
        "tipo_evento",
        "municipio",
        "inicio",
        "fim",
        "status",
        "created_at",
    )
    search_fields = (
        "usuario__username",
        "usuario__email",
        "tipo_evento__nome",
        "observacoes",
    )
    list_filter = ("status", "tipo_evento", "created_at")
    readonly_fields = ("created_at", "updated_at", "external_event_id", "projeto_2", "projeto_3")
    date_hierarchy = "inicio"

    def save_model(self, request: HttpRequest, obj: Solicitacao, form: Any, change: bool) -> None:
        """PA-05: o admin segue liberado (saída de emergência), mas mudar o `status` deixa registro.

        `UPDATE`, não `APPROVE`/`REJECT`: esses contam como decisão de pessoa (trava do Excluir, contadores).
        `imediato=True`: o admin roda dentro do atomic da requisição, então registro e mudança entram juntos.
        """
        from apps.core.services.audit import registrar_auditoria

        super().save_model(request, obj, form, change)
        if not change:
            return
        # Trava do Excluir (PA-04): a SUPER aprovada que muda de status OU de projeto deixa a prova no AuditLog, como
        # a edição pela API (`aprovada_como_super`, com ou sem troca de status). Sem ela, a aprovada sem `APPROVE`
        # (carga antiga, data-fix) e devolvida a `pendente`, ou movida para NAO_SUPER, voltava a ser excluível.
        # O fluxo é o de ANTES da gravação (o admin pode trocar o projeto na mesma tela).
        era_super_aprovada = (
            form.initial.get("status") == Solicitacao.Status.APROVADO and self._fluxo_antes(form, obj) == "SUPER"
        )
        status_mudou = "status" in form.changed_data
        projeto_mudou = "projeto" in form.changed_data
        if status_mudou or (projeto_mudou and era_super_aprovada):
            changed_fields: dict[str, Any] = {}
            if status_mudou:
                changed_fields["status"] = {"old": form.initial["status"], "new": obj.status}
            if projeto_mudou:
                changed_fields["projeto"] = {"old": form.initial.get("projeto"), "new": obj.projeto_id}
            details: dict[str, Any] = {
                "solicitacao_id": obj.pk,
                "changed_fields": changed_fields,
                "via": "django_admin",
            }
            if era_super_aprovada:
                details["aprovada_como_super"] = True
            registrar_auditoria(
                actor=request.user,
                action=AuditLog.Action.UPDATE,
                model_name="Solicitacao",
                details=details,
                imediato=True,
            )

    @staticmethod
    def _fluxo_antes(form: Any, obj: Solicitacao) -> str | None:
        if "projeto" not in form.changed_data:
            return getattr(obj.projeto, "fluxo", None)
        return Projeto.objects.filter(pk=form.initial.get("projeto")).values_list("fluxo", flat=True).first()

    @staticmethod
    def _retrato_do_excluido(sol: Solicitacao) -> dict[str, Any]:
        """As chaves do retrato do `perform_destroy` que a carga da virada lê (`external_hash`, ou município,
        projeto e início quando ele falta). Sem os nomes: seria uma consulta por linha no excluir em massa."""
        return {
            "id": sol.pk,
            "municipio_id": sol.municipio_id,
            "projeto_id": sol.projeto_id,
            "projeto_2_id": sol.projeto_2_id,
            "projeto_3_id": sol.projeto_3_id,
            "gerencia_id": sol.gerencia_id,
            "tipo_evento_id": sol.tipo_evento_id,
            "inicio": sol.inicio.isoformat() if sol.inicio else None,
            "fim": sol.fim.isoformat() if sol.fim else None,
            "status": sol.status,
            "external_hash": sol.external_hash,
        }

    def _auditar_exclusao(self, request: HttpRequest, sol: Solicitacao) -> None:
        """Excluir pelo admin segue liberado (saída de emergência), mas deixa o mesmo `AuditLog` `DELETE` da API.
        Sem ele a carga da virada recriava o evento apagado, e a exclusão não tinha autor nem retrato."""
        from apps.core.services.audit import registrar_auditoria

        registrar_auditoria(
            actor=request.user,
            action=AuditLog.Action.DELETE,
            model_name="Solicitacao",
            details={
                "solicitacao_id": sol.pk,
                "solicitacao_data": self._retrato_do_excluido(sol),
                "ip_address": get_client_ip(request),
                "user_agent": request.META.get("HTTP_USER_AGENT", "")[:200],
                "via": "django_admin",
            },
            imediato=True,
        )

    def delete_model(self, request: HttpRequest, obj: Solicitacao) -> None:
        with transaction.atomic():
            self._auditar_exclusao(request, obj)
            super().delete_model(request, obj)

    def delete_queryset(self, request: HttpRequest, queryset: QuerySet[Solicitacao]) -> None:
        with transaction.atomic():
            for sol in queryset:
                self._auditar_exclusao(request, sol)
            super().delete_queryset(request, queryset)


class ParticipationAdmin(admin.ModelAdmin):
    list_display = ("solicitacao", "usuario", "role", "ch_horas", "created_at")
    list_filter = ("role",)
    search_fields = (
        "usuario__email",
        "usuario__first_name",
        "usuario__last_name",
        "guest_email",
        "solicitacao__id",
    )
    autocomplete_fields = ("usuario", "solicitacao")
    list_select_related = ("solicitacao", "usuario")


class DeslocamentoAdmin(admin.ModelAdmin):
    list_display = ("usuario", "origem", "destino", "start_date", "end_date")
    list_filter = ("usuario", "start_date")
    search_fields = ("origem", "destino", "usuario__username")
    autocomplete_fields = ("usuario",)
    list_select_related = ("usuario",)
    date_hierarchy = "start_date"


class AcaoDATAdmin(admin.ModelAdmin):
    list_display = ("municipio", "projeto", "tipo_acao", "responsavel", "data_registro")
    list_filter = ("projeto", "tipo_acao")
    search_fields = ("municipio__nome", "projeto__nome", "tipo_acao", "responsavel__email")
    autocomplete_fields = ("municipio", "projeto", "responsavel")
    list_select_related = ("municipio", "projeto", "responsavel")
    date_hierarchy = "data_registro"


class AuditLogAdmin(admin.ModelAdmin):
    """
    AuditLog Admin - Somente Leitura

    Registro de auditoria para rastreamento de ações críticas (RF07).
    Não permite edição/exclusão via admin.
    """

    list_display = ("id", "usuario", "action", "model_name", "created_at")
    list_filter = ("action", "model_name", "created_at")
    search_fields = ("usuario__username", "usuario__email", "action", "model_name")
    readonly_fields = ("usuario", "action", "model_name", "details", "created_at")
    date_hierarchy = "created_at"
    list_select_related = ("usuario",)

    def has_add_permission(self, request: HttpRequest) -> bool:
        """Desabilita adição manual de logs de auditoria."""
        return False

    def has_change_permission(self, request: HttpRequest, obj: AuditLog | None = None) -> bool:
        """Desabilita edição de logs de auditoria."""
        return False

    def has_delete_permission(self, request: HttpRequest, obj: AuditLog | None = None) -> bool:
        """Desabilita exclusão de logs de auditoria."""
        return False


class AcaoTemplateAdmin(admin.ModelAdmin):
    list_display = ("ordem", "nome", "tipo_ancora", "dias_prazo_uteis", "ativo")
    list_filter = ("tipo_ancora", "ativo")
    search_fields = ("nome", "descricao_prazo", "ref_evento_externo")
    ordering = ("ordem",)


class AcaoTemplateExecutorAdmin(admin.ModelAdmin):
    list_display = ("acao_template", "group", "ativo", "created_at")
    list_filter = ("ativo", "group")
    search_fields = ("acao_template__nome", "group__name")
    autocomplete_fields = ("acao_template",)
    list_select_related = ("acao_template", "group")


class CicloAcoesAdmin(admin.ModelAdmin):
    list_display = ("projeto", "municipio", "semestre", "ano", "status", "created_at")
    list_filter = ("semestre", "status", "ano")
    search_fields = ("projeto__nome", "municipio__nome")
    autocomplete_fields = ("projeto", "municipio", "created_by")
    list_select_related = ("projeto", "municipio", "created_by")

    # Virada de ano (ajustes B): a exclusão pelo admin passa pelo mesmo serviço da API, que apaga os avisos do ciclo de histórico (sem
    # eles a caixa guardaria avisos sem ação, para sempre) e grava a linha de auditoria.
    def delete_model(self, request: HttpRequest, obj: CicloAcoes) -> None:
        apagar_ciclo(obj, ator=request.user, origem="django_admin")

    def delete_queryset(self, request: HttpRequest, queryset: QuerySet[CicloAcoes]) -> None:
        with transaction.atomic():
            for ciclo in queryset:
                apagar_ciclo(ciclo, ator=request.user, origem="django_admin")


class AcaoInstanciaAdmin(admin.ModelAdmin):
    list_display = ("ciclo", "ordem", "estado", "data_ancora", "data_vencimento", "data_realizacao")
    list_filter = ("estado",)
    search_fields = ("ciclo__projeto__nome", "ciclo__municipio__nome", "template__nome")
    autocomplete_fields = ("ciclo", "template", "concluida_por")
    list_select_related = ("ciclo", "template", "concluida_por")

    def delete_model(self, request: HttpRequest, obj: AcaoInstancia) -> None:
        apagar_acao(obj)

    def delete_queryset(self, request: HttpRequest, queryset: QuerySet[AcaoInstancia]) -> None:
        with transaction.atomic():
            for acao in queryset.select_related("ciclo"):
                apagar_acao(acao)


class RegistroAncoraAdmin(admin.ModelAdmin):
    list_display = ("acao_instancia", "data_ancora", "registrado_por", "created_at")
    list_filter = ("data_ancora",)
    search_fields = ("acao_instancia__template__nome", "registrado_por__username")
    autocomplete_fields = ("acao_instancia", "registrado_por")
    list_select_related = ("acao_instancia", "registrado_por")


class RegistroConclusaoAcaoAdmin(admin.ModelAdmin):
    list_display = ("acao_instancia", "data_realizacao", "registrado_por", "created_at")
    list_filter = ("data_realizacao",)
    search_fields = ("acao_instancia__template__nome", "registrado_por__username")
    autocomplete_fields = ("acao_instancia", "registrado_por")
    list_select_related = ("acao_instancia", "registrado_por")


class FeriadoLocalAdmin(admin.ModelAdmin):
    list_display = ("data", "nome", "abrangencia", "ativo")
    list_filter = ("abrangencia", "ativo")
    search_fields = ("nome",)
    ordering = ("data",)


class NotificacaoInternaAdmin(admin.ModelAdmin):
    list_display = ("destinatario", "tipo", "nivel", "prioridade", "lida", "referencia_data", "created_at")
    list_filter = ("tipo", "nivel", "prioridade", "lida")
    search_fields = ("destinatario__username", "titulo", "mensagem")
    autocomplete_fields = ("destinatario", "acao_instancia")
    list_select_related = ("destinatario", "acao_instancia")


class PermissaoFuncionalAdmin(admin.ModelAdmin):
    """
    Capacidades no Admin: só leitura (D4 do ADR-020, PR A da arquitetura de permissões).

    Decisão D4 (a): a matriz Grupo × Capability muda só por PR, numa migration de dados com
    `# noqa: RBAC-migration-allowed` (precedente: `0111_seed_publish_setor_capability`). Isso
    substitui a D17 (2026-05-04), que fazia do Admin o lugar da atribuição e deixou o banco de
    produção diferente do seed. `rbac_diff --auditar` compara os dois
    (`v2/docs/RBAC_NAMING.md` e `v2/docs/rbac_authorization_matrix.md` §6).

    Guardas:
    - `has_add_permission` / `has_change_permission` / `has_delete_permission` desabilitados.
      Capability codenames são SSOT em `apps/core/services/functional_permissions_seed.py`
      (17 itens validados em `_validate_seed`), que também é a matriz Grupo × Capability.
    - O superusuário continua vendo cada capacidade e os grupos dela.
    """

    list_display = ("category", "codename", "label", "groups_count")
    list_filter = ("category", "is_system")
    search_fields = ("codename", "label")
    ordering = ("category", "label")
    readonly_fields = (
        "codename",
        "label",
        "description",
        "category",
        "is_system",
        "created_at",
        "updated_at",
    )
    fields = (
        "codename",
        "label",
        "description",
        "category",
        "is_system",
        "groups",
        "created_at",
        "updated_at",
    )
    filter_horizontal = ("groups",)

    @admin.display(description="Grupos atribuídos", ordering="codename")
    def groups_count(self, obj: PermissaoFuncional) -> int:
        return obj.groups.count()

    def has_add_permission(self, request: HttpRequest) -> bool:
        # SSOT é o seed (17 itens). Add via Admin violaria `_validate_seed`.
        return False

    def has_delete_permission(self, request: HttpRequest, obj: PermissaoFuncional | None = None) -> bool:
        # Remover capability quebraria policies hardcoded em ACCESS_POLICIES.
        return False

    def has_change_permission(self, request: HttpRequest, obj: PermissaoFuncional | None = None) -> bool:
        # D4: a matriz Grupo × Capability muda só por PR (migration), nunca pelo Admin.
        return False


# Registro funcional (evita problemas de importação circular com decoradores)
admin_site.register(PermissaoFuncional, PermissaoFuncionalAdmin)
admin_site.register(Usuario, UsuarioAdmin)
admin_site.register(Municipio, MunicipioAdmin)
admin_site.register(Projeto, ProjetoAdmin)
admin_site.register(TipoEvento, TipoEventoAdmin)
admin_site.register(AvailabilityBlock, AvailabilityBlockAdmin)
admin_site.register(Solicitacao, SolicitacaoAdmin)
admin_site.register(Participation, ParticipationAdmin)
admin_site.register(Deslocamento, DeslocamentoAdmin)
admin_site.register(AcaoDAT, AcaoDATAdmin)
admin_site.register(AuditLog, AuditLogAdmin)
admin_site.register(AcaoTemplate, AcaoTemplateAdmin)
admin_site.register(AcaoTemplateExecutor, AcaoTemplateExecutorAdmin)
admin_site.register(CicloAcoes, CicloAcoesAdmin)
admin_site.register(AcaoInstancia, AcaoInstanciaAdmin)
admin_site.register(RegistroAncora, RegistroAncoraAdmin)
admin_site.register(RegistroConclusaoAcao, RegistroConclusaoAcaoAdmin)
admin_site.register(FeriadoLocal, FeriadoLocalAdmin)
admin_site.register(NotificacaoInterna, NotificacaoInternaAdmin)
