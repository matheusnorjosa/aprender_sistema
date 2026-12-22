"""
AS v2 — Solicitacao Models

Models de solicitacao de eventos: Solicitacao, Participation.
Clausulas Petreas: PA-01 a PA-07, RD-06.
Type-checked with Pyright (strict mode).
"""

from __future__ import annotations

from datetime import date
from typing import TYPE_CHECKING, Any

from django.conf import settings
from django.db import models
from django.utils import timezone

if TYPE_CHECKING:
    from apps.core.models.organizacao import Municipio, Projeto, TipoEvento
    from apps.core.models.usuario import Usuario

# VIR-17 D: último dia do histórico (dado não confiável), no horário de Fortaleza. Usam esta data o roteiro de
# produção (eventos que já existem) e a carga da virada (eventos que ela cria).
HISTORICO_ATE = date(2026, 12, 31)


class Solicitacao(models.Model):
    """
    Solicitacao de evento (pre-agenda).

    PA-01: Status inicial = pendente (NUNCA auto-aprovar).
    PA-02: Apenas Superintendencia pode aprovar/reprovar.
    PA-03: Integracoes externas so executam APOS aprovacao.
    RD-06: Armazena UTC, compara em America/Fortaleza.
    """

    class Status(models.TextChoices):
        """Status do fluxo de aprovacao (PA-01..PA-07).

        Use Solicitacao.Status.APROVADO em vez de literal "aprovado" em
        codigo novo. Valores preservados (zero migration de dados).
        Refs: audit 2026-05 finding B3.
        """

        PENDENTE = "pendente", "Pendente"
        APROVADO = "aprovado", "Aprovado"
        REPROVADO = "reprovado", "Reprovado"

    STATUS_CHOICES = Status.choices

    class GCalStatus(models.TextChoices):
        """Status de sincronizacao com Google Calendar."""

        NONE = "NONE", "Nao publicado"
        PENDING = "PENDING", "Aguardando publicacao"
        PUBLISHED = "PUBLISHED", "Publicado"
        ERROR = "ERROR", "Erro na publicacao"

    usuario = models.ForeignKey(  # type: ignore[misc]
        "core.Usuario", on_delete=models.PROTECT, related_name="solicitacoes"
    )
    municipio = models.ForeignKey(  # type: ignore[misc]
        "core.Municipio",
        on_delete=models.PROTECT,
        related_name="solicitacoes",
        null=True,
        blank=True,
        help_text="Municipio onde ocorrera o evento",
    )
    projeto = models.ForeignKey(  # type: ignore[misc]
        "core.Projeto",
        on_delete=models.PROTECT,
        related_name="solicitacoes",
        null=True,
        blank=True,
        help_text="Um dos projetos do evento (os outros, se houver, ficam em projeto_2 e projeto_3)",
    )
    # #2036 e VIR-17: evento de mais de um projeto. As vagas valem igual (sem principal); mesma gerência e mesmo
    # fluxo.
    projeto_2 = models.ForeignKey(  # type: ignore[misc]
        "core.Projeto",
        on_delete=models.PROTECT,
        related_name="solicitacoes_2",
        null=True,
        blank=True,
        verbose_name="Outro projeto",
        help_text=(
            "Evento de mais de um projeto. As vagas valem igual; mesma gerência e mesmo fluxo "
            "(regra em services/solicitacao_projetos)."
        ),
    )
    # VIR-17 (23/11/2026): evento de até três projetos. A 3ª vaga é igual à 2ª e só existe com ela.
    projeto_3 = models.ForeignKey(  # type: ignore[misc]
        "core.Projeto",
        on_delete=models.PROTECT,
        related_name="solicitacoes_3",
        null=True,
        blank=True,
        verbose_name="Terceiro projeto",
        help_text=(
            "Evento de três projetos. Só com o 2º; os três diferentes, da mesma gerência e do mesmo fluxo "
            "(regra em services/solicitacao_projetos)."
        ),
    )
    tipo_evento = models.ForeignKey(  # type: ignore[misc]
        "core.TipoEvento", on_delete=models.PROTECT, related_name="solicitacoes"
    )
    # Eventos sem projeto (17/12/2026): o setor do evento que não tem projeto. É a MARCA do evento novo (só a API
    # preenche; o legado sem projeto, dos importadores, fica com ele vazio): nenhum filtro usa `projeto__isnull`.
    # Leitura única em `services/evento_sem_projeto`.
    gerencia = models.ForeignKey(  # type: ignore[misc]
        "core.Gerencia",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        editable=False,
        related_name="eventos_sem_projeto",
        help_text=(
            "Setor do evento sem projeto (tipo com exige_projeto desmarcado): o setor de quem criou. Só existe com o "
            "projeto vazio; o evento com projeto (e o legado) tem o setor no projeto."
        ),
    )

    inicio = models.DateTimeField(help_text="Inicio do evento (UTC)")
    fim = models.DateTimeField(help_text="Fim do evento (UTC)")

    status = models.CharField(
        max_length=10,
        choices=STATUS_CHOICES,
        default="pendente",
        help_text="PA-01: Sempre comeca pendente",
    )

    # S6 (auditoria 14/10, C5): teto de 5000 (o mesmo da descrição do GCal). Validado pela API;
    # TextField segue sem limite no banco (sem migração de tipo, nenhum dado existente perdido).
    observacoes = models.TextField(blank=True, max_length=5000, help_text="Observacoes adicionais sobre o evento")

    local = models.CharField(
        max_length=300,
        blank=True,
        verbose_name="Local do Evento",
        help_text="Endereco ou local especifico do evento (ex: Escola Municipal X, Sala 5)",
    )

    # Reservado para integracao idempotente com Google Calendar (RF05/RF06)
    external_event_id = models.CharField(
        max_length=255,
        null=True,
        blank=True,
        help_text="ID do evento no Google Calendar (para idempotencia)",
    )

    # Hash unico para idempotencia de ETL (importacao de planilhas)
    external_hash = models.CharField(
        max_length=64,
        null=True,
        blank=True,
        unique=True,
        db_index=True,
        help_text="Hash SHA1 para identificar evento de fonte externa (ETL)",
    )

    # Observabilidade de sincronizacao (para debugging e monitoramento)
    last_synced_at = models.DateTimeField(
        null=True,
        blank=True,
        help_text="Ultima vez que sync foi executado (sucesso ou falha)",
    )
    last_sync_action = models.CharField(
        max_length=10,
        null=True,
        blank=True,
        choices=[
            ("CREATE", "Create"),
            ("UPDATE", "Update"),
            ("ADOPT", "Adopt"),
            ("DELETE", "Delete"),
            ("SKIP", "Skip"),
        ],
        help_text="Ultima acao de sync executada",
    )
    last_sync_error = models.TextField(
        null=True,
        blank=True,
        help_text="Mensagem de erro da ultima tentativa de sync (se houver)",
    )

    # Campos de negocio adicionais (PR-08)
    tipo = models.CharField(
        max_length=50,
        null=True,
        blank=True,
        help_text="Tipo de solicitacao (ex: evento, reuniao)",
    )
    encontro = models.CharField(
        max_length=100,
        null=True,
        blank=True,
        help_text="Identificacao do encontro (ex: Encontro 1)",
    )
    segmento = models.CharField(
        max_length=100,
        null=True,
        blank=True,
        help_text="Segmento educacional (ex: Fundamental I, Fundamental II)",
    )
    segmento_norm = models.CharField(
        max_length=100,
        blank=True,
        default="",
        db_index=True,
        help_text=(
            "Segmento canônico (de-para do sheets.banco: v15 mapeia 275 grafias → 57 valores). "
            "Populado por IMPORT a partir da coluna `segmento_norm` do contrato; o `segmento` cru fica "
            "intacto. Autoritativo do import (sem entrada-direta), espelhando `Gerencia.setor_canonico`."
        ),
    )
    segmento_norm_confianca = models.CharField(
        max_length=30,
        blank=True,
        default="",
        help_text=(
            "Confiança do de-para que atribuiu `segmento_norm` — sinal de qualidade populado por IMPORT, "
            "SEM entrada-direta (read-only na API), espelhando `Gerencia.setor_canonico_confianca`."
        ),
    )
    coordenador_acompanha = models.BooleanField(
        default=False,
        help_text=(
            "Resposta a 'O coordenador responsável vai acompanhar o evento?'. True: a agenda do "
            "coordenador responsável é conferida (RD-01..04) como a dos formadores (decisão do dono, "
            "05/10/2026). Obrigatória na criação pela API; os eventos antigos ficam como estão."
        ),
    )
    pretende_avaliar_formador = models.BooleanField(
        null=True,
        blank=True,
        default=None,
        help_text=(
            "Resposta a 'Você pretende avaliar o formador nesse evento?'. None = não perguntado ou não "
            "informado (eventos antigos, gerência que não pergunta, evento sem formador avaliável)."
        ),
    )
    formador_avaliado = models.ForeignKey(  # type: ignore[misc]
        "core.Usuario",
        # PROTECT como Participation.usuario: o avaliado é sempre um FORMADOR do evento, cuja
        # participação já impede apagar a pessoa. SET_NULL deixaria "Sim" sem formador.
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="eventos_como_avaliado",
        help_text="Formador que quem criou pretende avaliar (só com pretende_avaliar_formador=True).",
    )
    coordenador = models.ForeignKey(  # type: ignore[misc]
        "core.Usuario",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="eventos_coordenados",
        help_text="Coordenador responsavel pelo evento",
    )
    solicitante_procedencia = models.CharField(
        max_length=30,
        blank=True,
        default="",
        help_text=(
            "Import (v16.4): como o solicitante/coordenador do evento foi resolvido — coluna_n, "
            "coluna_n_escada (fato), constante_da_aba, cargo_unico (inferencia). Vazio = entrada direta."
        ),
    )
    formadores = models.ManyToManyField(  # type: ignore[misc]
        "core.Usuario",
        blank=True,
        related_name="eventos_como_formador",
        help_text="Formadores que participam do evento",
    )

    # Campos de rastreamento de publicacao Google Calendar (PR14)
    gcal_status = models.CharField(
        max_length=16,
        choices=GCalStatus.choices,
        default=GCalStatus.NONE,
        db_index=True,
        verbose_name="Status GCal",
        help_text="Status de sincronizacao com Google Calendar",
    )
    gcal_last_sync_at = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name="Ultimo sync GCal",
        help_text="Timestamp da ultima tentativa de sincronizacao com GCal",
    )
    gcal_last_error = models.TextField(
        null=True,
        blank=True,
        verbose_name="Ultimo erro GCal",
        help_text="Mensagem de erro da ultima tentativa de publicacao",
    )
    gcal_payload_hash = models.CharField(
        max_length=64,
        null=True,
        blank=True,
        help_text="SHA1 do payload aplicado no GCal (drift detection)",
    )
    # Editar evento que está no Google (11/12/2026) não escreve lá: este instante diz que o Google ainda mostra o
    # conteúdo antigo. Sai quando um envio dá certo ou o evento sai do Google (`mark_gcal`, `desvincular_do_google`).
    # Não dá para derivar de `updated_at`: falha e pedido de envio também carimbam `gcal_last_sync_at`.
    gcal_atualizacao_pendente_em = models.DateTimeField(null=True, blank=True, editable=False)
    gcal_pedido = models.CharField(
        max_length=32,
        blank=True,
        default="",
        db_default="",
        editable=False,
        help_text=(
            "Identificador do último pedido de publicar, reenviar, reaplicar ou cancelar no Google. "
            "A tarefa só age se o identificador dela for este."
        ),
    )
    publicado_fora_do_sistema = models.BooleanField(
        db_default=False,
        default=False,
        verbose_name="Publicado fora do sistema",
        help_text=(
            "Está no Google Agenda pela planilha (sheet2gcal) e o sistema não o adotou: publicar daria um "
            "segundo evento, então o sistema não cria. Ligado pela carga da virada; a adoção do Event ID desliga."
        ),
    )
    cancelado_na_agenda = models.BooleanField(
        db_default=False,
        default=False,
        editable=False,
        verbose_name="Cancelado na agenda",
        help_text=(
            "Evento de formação cancelado na agenda (CON-08): o título no Google ganha '(CANCELADO) ' e o evento fica "
            "lá. Gravado no pedido; com a marca, a linha não é publicada, reenviada nem tirada do Google. Pela tela "
            "não há desfazer: só a tarefa do Cancelar tira a marca, quando o Event ID adotado não é achado no Google "
            "e nenhum Cancelar anterior terminou."
        ),
    )
    # VIR-17 D (plano mestre de 30/11/2026): evento até HISTORICO_ATE é histórico, dado não confiável. A marca vem
    # do roteiro de produção (`.update()`, sem mexer em `updated_at` nem no hash do Google), para o que já existe,
    # e da carga da virada, para o que ela cria (VIR-17 D PR 2).
    # Fora dos formulários: mexer pelo admin gravaria um LogEntry e travaria o evento na virada.
    historico_marcado = models.BooleanField(
        db_default=False,
        default=False,
        editable=False,
        verbose_name="Histórico (não confiável)",
    )
    historico_marcado_em = models.DateTimeField(null=True, blank=True, editable=False)
    historico_marcado_motivo = models.CharField(max_length=40, blank=True, default="", db_default="", editable=False)
    # RD-01 com aviso (decisões do dono de 02/12 e 07/12/2026): os choques de horário que alguém confirmou neste
    # evento, um por pessoa e outro evento: {usuario_id, outro_id, caso, impressao, por, em}. A entrada só vale
    # enquanto `impressao` for o retrato atual dos dois eventos (`services/choque_horario.py`), conferido na
    # leitura. Só os caminhos que passam pelo guard (criar, lote, editar, aprovar, aprovar em lote) escrevem aqui.
    alertas_confirmados = models.JSONField(  # type: ignore[misc]
        db_default=[],
        default=list,
        blank=True,
        editable=False,
        verbose_name="Choques de horário confirmados",
    )
    is_online = models.BooleanField(
        default=False,
        verbose_name="Evento online",
        help_text="Evento online? Gera link do Google Meet no APPLY.",
    )
    meet_link = models.URLField(
        max_length=500,
        null=True,
        blank=True,
        verbose_name="Link do Google Meet",
        help_text="Link do Google Meet gerado automaticamente (RF06)",
    )

    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:  # type: ignore[misc]
        db_table = "core_solicitacao"
        verbose_name = "Solicitacao de Evento"
        verbose_name_plural = "Solicitacoes de Evento"
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["usuario", "inicio"]),
            models.Index(fields=["usuario", "fim"]),
            models.Index(fields=["status"]),
            models.Index(fields=["external_event_id"]),
            # Indice para sync incremental eficiente
            models.Index(fields=["status", "inicio", "fim", "updated_at"]),
            # Indice para queries de sync incremental por timestamp
            models.Index(fields=["updated_at", "last_synced_at"]),
            # Indice composto para queries do painel GCal (PR14)
            models.Index(fields=["gcal_status", "status"]),
            # #929: Indice para filtro por usuario + status (listagens paginadas)
            models.Index(fields=["usuario", "status"], name="idx_solic_usuario_status"),
            # #929: Indice para availability checks por municipio + intervalo
            models.Index(fields=["municipio", "inicio", "fim"], name="idx_solic_mun_intervalo"),
        ]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(fim__gt=models.F("inicio")),
                name="solicitacao_fim_gt_inicio",
            ),
            # Issue #136: Check constraint for status choices
            models.CheckConstraint(
                condition=models.Q(status__in=["pendente", "aprovado", "reprovado"]),
                name="solicitacao_status_valid",
            ),
            # Issue #136: Check constraint for gcal_status choices
            models.CheckConstraint(
                condition=models.Q(gcal_status__in=["NONE", "PENDING", "PUBLISHED", "ERROR"]),
                name="solicitacao_gcal_status_valid",
            ),
            # #2036: o 2º projeto só com o 1º, e diferente dele. Gerência e fluxo iguais é regra de aplicação
            # (`grupo_de_projetos_invalido`), conferida pelo `compliance_audit`.
            models.CheckConstraint(
                condition=models.Q(projeto_2__isnull=True)
                | (models.Q(projeto__isnull=False) & ~models.Q(projeto_2=models.F("projeto"))),
                name="solicitacao_projeto_2_valido",
            ),
            # VIR-17: o 3º só com o 2º (e, pela constraint acima, com o 1º), e diferente dos dois.
            models.CheckConstraint(
                condition=models.Q(projeto_3__isnull=True)
                | (
                    models.Q(projeto_2__isnull=False)
                    & ~models.Q(projeto_3=models.F("projeto"))
                    & ~models.Q(projeto_3=models.F("projeto_2"))
                ),
                name="solicitacao_projeto_3_valido",
            ),
            # Eventos sem projeto: o setor próprio só existe sem projeto (o legado, sem os dois, passa).
            models.CheckConstraint(
                condition=models.Q(gerencia__isnull=True) | models.Q(projeto__isnull=True),
                name="solicitacao_gerencia_so_sem_projeto",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.usuario.get_full_name()} - {self.tipo_evento.nome} ({self.inicio.strftime('%d/%m/%Y %H:%M')})"  # type: ignore[reportUnknownMemberType]

    def mark_gcal(
        self,
        *,
        status: str,
        payload_hash: str | None = None,
        error: str | None = None,
        sync_at: Any = None,
        meet_link: str | None = None,
    ) -> None:
        """
        Atualiza campos de rastreamento GCal (PR14, PR19).

        Args:
            status: Um dos valores de GCalStatus (NONE, PENDING, PUBLISHED, ERROR)
            payload_hash: SHA1 do payload aplicado (opcional)
            error: Mensagem de erro (truncada para 500 chars)
            sync_at: Timestamp do sync (default: timezone.now())
            meet_link: URL do Google Meet gerado automaticamente (RF06, opcional)

        Usage:
            solicitacao.mark_gcal(
                status=Solicitacao.GCalStatus.PUBLISHED,
                payload_hash="abc123...",
                meet_link="https://meet.google.com/abc-defg-hij",
                error=""
            )
        """
        if sync_at is None:
            sync_at = timezone.now()

        self.gcal_status = status
        self.gcal_payload_hash = payload_hash
        self.gcal_last_error = error[:500] if error else ""
        self.gcal_last_sync_at = sync_at

        # RF06: Atualizar meet_link se fornecido
        if meet_link is not None:
            self.meet_link = meet_link

        update_fields = [
            "gcal_status",
            "gcal_payload_hash",
            "gcal_last_error",
            "gcal_last_sync_at",
        ]

        if meet_link is not None:
            update_fields.append("meet_link")

        # PUBLISHED: o Google tem o conteúdo atual. NONE: o evento saiu de lá. PENDING e ERROR mantêm a marca.
        if status in (self.GCalStatus.PUBLISHED, self.GCalStatus.NONE):
            self.gcal_atualizacao_pendente_em = None
            update_fields.append("gcal_atualizacao_pendente_em")

        self.save(update_fields=update_fields)


class Participation(models.Model):
    """
    Participacao de usuarios em eventos (Solicitacoes).

    Permite representar multiplos papeis:
    - COORDENADOR: Coordenador do evento
    - FORMADOR: Formador/instrutor do evento
    - COORD_ACOMPANHA: Coordenador que acompanha (nao coordena)
    - CONVIDADO: Convidado/participante

    Unicidade: (solicitacao, usuario, role)
    """

    class Role(models.TextChoices):
        COORDENADOR = "COORDENADOR", "Coordenador"
        FORMADOR = "FORMADOR", "Formador"
        COORD_ACOMPANHA = "COORD_ACOMPANHA", "Coord. Acompanha"
        CONVIDADO = "CONVIDADO", "Convidado"

    solicitacao = models.ForeignKey(  # type: ignore[misc]
        "core.Solicitacao",
        on_delete=models.CASCADE,
        related_name="participations",
        verbose_name="Solicitacao",
    )
    # Usuario ou guest_email e obrigatorio (pelo menos um deve estar preenchido)
    usuario = models.ForeignKey(  # type: ignore[misc]
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="event_participations",
        null=True,
        blank=True,
        verbose_name="Usuario",
    )
    # Convidado externo identificado por e-mail quando nao ha usuario cadastrado
    guest_email = models.EmailField(null=True, blank=True, verbose_name="E-mail do convidado")
    # Nome livre quando NEM usuario NEM guest_email resolvem (import v15: pessoa que saiu /
    # sem e-mail — o nome e PRESERVADO, nao descartado; RELAY 50). Ultima identidade possivel.
    guest_nome = models.CharField(max_length=200, blank=True, default="", verbose_name="Nome do convidado")
    role = models.CharField(
        max_length=20,
        choices=Role.choices,
        verbose_name="Papel",
    )
    ch_horas = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True, verbose_name="CH (horas)")
    observacao = models.TextField(null=True, blank=True, verbose_name="Observacao")

    created_at = models.DateTimeField(auto_now_add=True, verbose_name="Criado em")
    updated_at = models.DateTimeField(auto_now=True, verbose_name="Atualizado em")

    class Meta:  # type: ignore[misc]
        db_table = "core_participation"
        verbose_name = "Participacao"
        verbose_name_plural = "Participacoes"
        ordering = ["solicitacao_id", "role", "usuario_id"]
        constraints = [
            # Pelo menos uma identidade: usuario OU guest_email OU guest_nome (D1, #1896).
            models.CheckConstraint(
                name="core_participation_user_or_email",
                condition=(
                    models.Q(usuario__isnull=False) | models.Q(guest_email__isnull=False) | ~models.Q(guest_nome="")
                ),
            ),
            # Unicidade por usuario (quando usuario existe)
            models.UniqueConstraint(
                fields=["solicitacao", "usuario", "role"],
                name="core_participation_unique_user",
                condition=models.Q(usuario__isnull=False),
            ),
            # Unicidade por convidado externo (quando email de convidado existe)
            models.UniqueConstraint(
                fields=["solicitacao", "guest_email", "role"],
                name="core_participation_unique_guest",
                condition=models.Q(guest_email__isnull=False),
            ),
            # Unicidade por nome livre (nome-only: sem usuario nem email) — idempotencia do import
            models.UniqueConstraint(
                fields=["solicitacao", "guest_nome", "role"],
                name="core_participation_unique_nome",
                condition=(
                    models.Q(usuario__isnull=True) & models.Q(guest_email__isnull=True) & ~models.Q(guest_nome="")
                ),
            ),
            # role dentro de Role.choices — CHECK no banco (integridade, auditoria #4): o import
            # grava por ORM direto sem full_clean, e `choices` so valida no Python. Espelha os 5
            # enums ja protegidos na migration 0032. Lista literal (como a 0032) — se Role mudar,
            # makemigrations exige nova migration.
            models.CheckConstraint(
                name="core_participation_role_valid",
                condition=models.Q(role__in=["COORDENADOR", "FORMADOR", "COORD_ACOMPANHA", "CONVIDADO"]),
            ),
        ]
        indexes = [
            models.Index(fields=["solicitacao", "role"]),
            models.Index(fields=["usuario", "role"]),
            models.Index(fields=["guest_email"]),
            # #929: Indice para verificar participacao em solicitacao especifica
            models.Index(fields=["solicitacao", "usuario"], name="idx_part_solic_usuario"),
        ]

    def __str__(self) -> str:
        return f"{self.solicitacao_id} - {self.usuario or self.guest_email} ({self.get_role_display()})"  # type: ignore[attr-defined]
