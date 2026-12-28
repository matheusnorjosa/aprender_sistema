"""
AS v2 — Relacionamento: demandas dos municípios e suas categorias (decisão de 16/12/2026).

Demanda é o que chega de um município (satisfação, insatisfação, pedido extra ou dúvida); cada uma tem uma
linha do tempo (`EncaminhamentoDemanda`, só acrescenta). Do contato no município ficam o cargo e, se a pessoa
quiser, o nome: telefone, e-mail e CPF nunca (o serializer recusa). A Expedição Aprender (21/12/2026) são as
visitas de municípios à Aprender: `VisitaExpedicao` e as três tabelas dela. Spec: `docs/specs/backend/relacionamento.spec.md`.
Type-checked with Pyright (strict mode).
"""

# pyright: reportUnknownMemberType=false, reportUnknownArgumentType=false, reportArgumentType=false, reportUnknownVariableType=false, reportAttributeAccessIssue=false

from __future__ import annotations

from django.db import models
from django.db.models.functions import Lower
from django.utils import timezone


class CategoriaDemanda(models.Model):
    """Categoria de demanda. Não se apaga: desativa (a demanda antiga continua com ela)."""

    nome = models.CharField(max_length=80, verbose_name="Nome")
    ativa = models.BooleanField(default=True, verbose_name="Ativa")
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="Criada em")

    class Meta:  # type: ignore[misc]
        verbose_name = "Categoria de demanda"
        verbose_name_plural = "Categorias de demanda"
        ordering = ["nome"]
        constraints = [models.UniqueConstraint(Lower("nome"), name="categoria_demanda_nome_unico")]

    def __str__(self) -> str:
        return self.nome


class Demanda(models.Model):
    """Uma demanda de um município. Não se apaga: corrige-se, e a correção fica na linha do tempo."""

    class Canal(models.TextChoices):
        WHATSAPP = "WHATSAPP", "WhatsApp"
        EMAIL = "EMAIL", "E-mail"
        TELEFONE = "TELEFONE", "Telefone"
        VISITA = "VISITA", "Visita"

    class Tipo(models.TextChoices):
        SATISFACAO = "SATISFACAO", "Satisfação"
        INSATISFACAO = "INSATISFACAO", "Insatisfação"
        PEDIDO_EXTRA = "PEDIDO_EXTRA", "Pedido extra"
        DUVIDA = "DUVIDA", "Dúvida"

    class Situacao(models.TextChoices):
        ABERTA = "ABERTA", "Aberta"
        EM_ANDAMENTO = "EM_ANDAMENTO", "Em andamento"
        AGUARDANDO_AREA = "AGUARDANDO_AREA", "Aguardando outra área"
        CONCLUIDA = "CONCLUIDA", "Concluída"

    class Origem(models.TextChoices):
        """De onde a demanda veio. A API grava sempre RELACIONAMENTO; as outras são das entradas do Semáforo."""

        RELACIONAMENTO = "RELACIONAMENTO", "Relacionamento"
        COMERCIAL = "COMERCIAL", "Comercial"
        COORDENADOR = "COORDENADOR", "Coordenador"
        GESTORA = "GESTORA", "Gestora"
        ESCUTA = "ESCUTA", "Escuta"

    class Area(models.TextChoices):
        PEDAGOGICO = "PEDAGOGICO", "Pedagógico"
        LOGISTICA = "LOGISTICA", "Logística"
        GALPAO = "GALPAO", "Galpão"
        SUPORTE = "SUPORTE", "Suporte"
        COMERCIAL = "COMERCIAL", "Comercial"
        FINANCEIRO = "FINANCEIRO", "Financeiro"
        DAT = "DAT", "DAT"

    municipio = models.ForeignKey(  # type: ignore[misc]
        "core.Municipio", on_delete=models.PROTECT, related_name="demandas", verbose_name="Município"
    )
    colecao = models.ForeignKey(  # type: ignore[misc]
        "core.ProjetoGeral",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="demandas",
        verbose_name="Coleção",
    )
    data_contato = models.DateField(default=timezone.localdate, verbose_name="Data do contato")
    canal = models.CharField(max_length=10, choices=Canal.choices, default=Canal.WHATSAPP, verbose_name="Como chegou")
    tipo = models.CharField(max_length=15, choices=Tipo.choices, verbose_name="Tipo")
    # Nulo no banco para as entradas de outras origens; o serializer exige.
    categoria = models.ForeignKey(  # type: ignore[misc]
        CategoriaDemanda,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="demandas",
        verbose_name="Categoria",
    )
    descricao = models.CharField(max_length=2000, verbose_name="O que o município pediu ou relatou")
    prazo = models.DateField(null=True, blank=True, verbose_name="Prazo para retornar")
    areas = models.JSONField(default=list, blank=True, verbose_name="Áreas envolvidas")
    situacao = models.CharField(
        max_length=20, choices=Situacao.choices, default=Situacao.ABERTA, verbose_name="Situação"
    )
    contato_cargo = models.CharField(max_length=120, verbose_name="Cargo do contato")
    contato_nome = models.CharField(max_length=120, blank=True, default="", verbose_name="Nome do contato")
    observacao_interna = models.CharField(max_length=1000, blank=True, default="", verbose_name="Observação interna")
    origem = models.CharField(
        max_length=15, choices=Origem.choices, default=Origem.RELACIONAMENTO, verbose_name="Origem"
    )
    registrada_por = models.ForeignKey(  # type: ignore[misc]
        "core.Usuario",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="demandas_registradas",
        verbose_name="Registrada por",
    )
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="Criada em")
    updated_at = models.DateTimeField(auto_now=True, verbose_name="Alterada em")

    class Meta:  # type: ignore[misc]
        verbose_name = "Demanda"
        verbose_name_plural = "Demandas"
        ordering = ["-data_contato", "-id"]
        indexes = [models.Index(fields=["municipio", "-data_contato"], name="demanda_municipio_data_idx")]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(canal__in=["WHATSAPP", "EMAIL", "TELEFONE", "VISITA"]), name="demanda_canal_valido"
            ),
            models.CheckConstraint(
                condition=models.Q(tipo__in=["SATISFACAO", "INSATISFACAO", "PEDIDO_EXTRA", "DUVIDA"]),
                name="demanda_tipo_valido",
            ),
            models.CheckConstraint(
                condition=models.Q(situacao__in=["ABERTA", "EM_ANDAMENTO", "AGUARDANDO_AREA", "CONCLUIDA"]),
                name="demanda_situacao_valida",
            ),
            models.CheckConstraint(
                condition=models.Q(origem__in=["RELACIONAMENTO", "COMERCIAL", "COORDENADOR", "GESTORA", "ESCUTA"]),
                name="demanda_origem_valida",
            ),
        ]

    def __str__(self) -> str:
        return f"Demanda #{self.pk} ({self.tipo}, {self.situacao})"


class EncaminhamentoDemanda(models.Model):
    """Uma linha do tempo da demanda. Só acrescenta."""

    demanda = models.ForeignKey(  # type: ignore[misc]
        Demanda, on_delete=models.CASCADE, related_name="encaminhamentos", verbose_name="Demanda"
    )
    texto = models.CharField(max_length=2000, verbose_name="Texto")
    autor = models.ForeignKey(  # type: ignore[misc]
        "core.Usuario",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="encaminhamentos_de_demanda",
        verbose_name="Autor",
    )
    criado_em = models.DateTimeField(auto_now_add=True, verbose_name="Criado em")

    class Meta:  # type: ignore[misc]
        verbose_name = "Encaminhamento de demanda"
        verbose_name_plural = "Encaminhamentos de demandas"
        ordering = ["criado_em", "id"]
        constraints = [models.CheckConstraint(condition=~models.Q(texto=""), name="encaminhamento_com_texto")]

    def __str__(self) -> str:
        return f"Encaminhamento #{self.pk} da demanda #{self.demanda_id}"


# As 10 etapas da Expedição, na ordem da pessoa do Relacionamento: (o que é, de quem é).
ETAPAS_DA_VISITA: tuple[tuple[str, str], ...] = (
    ("Parceiro informa os municípios que vão participar", "Parceiro"),
    ("Conferência: os municípios estão na área do parceiro?", "Relacionamento e Comercial"),
    ("Diretoria autoriza a visita", "Diretoria"),
    ("Parceiro compra as passagens e envia os dados dos visitantes", "Parceiro"),
    ("Hospedagem, transporte e brindes organizados", "Expedição e Relacionamento"),
    ("Programação montada pelas coleções de interesse", "Relacionamento"),
    ("Data combinada com o secretário de educação", "Relacionamento"),
    ("Equipes pedagógicas ajustam a programação e definem quem apresenta", "Pedagógico"),
    ("Divulgação e execução da visita", "Relacionamento"),
    ("Relatório da visita", "Relacionamento"),
)
ETAPA_VISITA, ETAPA_RELATORIO = 9, 10


class VisitaExpedicao(models.Model):
    """Expedição Aprender: uma visita de municípios à Aprender (21/12/2026). Não se apaga: cancela-se.

    A situação que a tela mostra sai daqui e das etapas (`situacao`); no banco só fica se foi adiada ou cancelada.
    """

    class Suspensao(models.TextChoices):
        ADIADA = "ADIADA", "Adiada"
        CANCELADA = "CANCELADA", "Cancelada"

    # Texto, e não cadastro: o sistema ainda não tem os parceiros comerciais.
    parceiro = models.CharField(max_length=120, verbose_name="Parceiro")
    data = models.DateField(null=True, blank=True, verbose_name="Data da visita")
    colecoes = models.ManyToManyField(  # type: ignore[misc]
        "core.ProjetoGeral", blank=True, related_name="visitas_expedicao", verbose_name="Coleções de interesse"
    )
    suspensao = models.CharField(
        max_length=10, choices=Suspensao.choices, blank=True, default="", verbose_name="Adiada ou cancelada"
    )
    relatorio = models.CharField(max_length=5000, blank=True, default="", verbose_name="Relatório da visita")
    registrada_por = models.ForeignKey(  # type: ignore[misc]
        "core.Usuario",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="visitas_expedicao_registradas",
        verbose_name="Registrada por",
    )
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="Criada em")
    updated_at = models.DateTimeField(auto_now=True, verbose_name="Alterada em")

    class Meta:  # type: ignore[misc]
        verbose_name = "Visita da Expedição"
        verbose_name_plural = "Visitas da Expedição"
        ordering = [models.F("data").desc(nulls_first=True), "-id"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(suspensao__in=["", "ADIADA", "CANCELADA"]), name="visita_suspensao_valida"
            )
        ]

    def __str__(self) -> str:
        return f"Visita #{self.pk}"

    @property
    def concluidas(self) -> set[int]:
        """Números das etapas concluídas (lê o prefetch, se houver)."""
        return {etapa.numero for etapa in self.etapas.all()}

    @property
    def situacao(self) -> str:
        concluidas = self.concluidas
        if ETAPA_RELATORIO in concluidas:
            return "CONCLUIDA"
        if ETAPA_VISITA in concluidas:
            return "REALIZADA"
        return self.suspensao or "EM_PREPARACAO"


class EtapaVisita(models.Model):
    """Uma etapa concluída. Etapa sem linha aqui está pendente."""

    visita = models.ForeignKey(  # type: ignore[misc]
        VisitaExpedicao, on_delete=models.CASCADE, related_name="etapas", verbose_name="Visita"
    )
    numero = models.PositiveSmallIntegerField(verbose_name="Etapa")
    concluida_em = models.DateField(verbose_name="Concluída em")

    class Meta:  # type: ignore[misc]
        verbose_name = "Etapa da visita"
        verbose_name_plural = "Etapas da visita"
        ordering = ["numero"]
        constraints = [
            models.UniqueConstraint(fields=["visita", "numero"], name="etapa_visita_unica"),
            models.CheckConstraint(condition=models.Q(numero__gte=1, numero__lte=10), name="etapa_visita_de_1_a_10"),
        ]

    def __str__(self) -> str:
        return f"Etapa {self.numero} da visita #{self.visita_id}"


class MunicipioDaVisita(models.Model):
    """Município que participa da visita e o que saiu dela. O resultado é marcado à mão (decisão de 21/12/2026)."""

    class Resultado(models.TextChoices):
        FECHADO = "FECHADO", "Fechado"
        EM_NEGOCIACAO = "EM_NEGOCIACAO", "Em negociação"
        NAO_FECHOU = "NAO_FECHOU", "Não fechou"

    visita = models.ForeignKey(  # type: ignore[misc]
        VisitaExpedicao, on_delete=models.CASCADE, related_name="municipios", verbose_name="Visita"
    )
    municipio = models.ForeignKey(  # type: ignore[misc]
        "core.Municipio", on_delete=models.PROTECT, related_name="visitas_expedicao", verbose_name="Município"
    )
    resultado = models.CharField(
        max_length=15, choices=Resultado.choices, blank=True, default="", verbose_name="Resultado"
    )
    resultado_em = models.DateField(null=True, blank=True, verbose_name="Contrato fechado em")

    class Meta:  # type: ignore[misc]
        verbose_name = "Município da visita"
        verbose_name_plural = "Municípios da visita"
        ordering = ["municipio__nome", "municipio__uf"]
        constraints = [
            models.UniqueConstraint(fields=["visita", "municipio"], name="municipio_da_visita_unico"),
            models.CheckConstraint(
                condition=models.Q(resultado="FECHADO", resultado_em__isnull=False)
                | models.Q(resultado__in=["", "EM_NEGOCIACAO", "NAO_FECHOU"], resultado_em__isnull=True),
                name="resultado_da_visita_valido",
            ),
        ]

    def __str__(self) -> str:
        return f"Município #{self.municipio_id} na visita #{self.visita_id}"


class VisitanteExpedicao(models.Model):
    """Quem vem do município. O nome some um ano depois da visita (`tasks.apagar_nomes_de_visitantes`)."""

    class Transporte(models.TextChoices):
        RODOVIARIO = "RODOVIARIO", "Rodoviário"
        AEREO = "AEREO", "Aéreo"

    visita = models.ForeignKey(  # type: ignore[misc]
        VisitaExpedicao, on_delete=models.CASCADE, related_name="visitantes", verbose_name="Visita"
    )
    municipio = models.ForeignKey(  # type: ignore[misc]
        "core.Municipio", on_delete=models.PROTECT, related_name="visitantes_expedicao", verbose_name="Município"
    )
    nome = models.CharField(max_length=120, blank=True, default="", verbose_name="Nome")
    cargo = models.CharField(max_length=120, verbose_name="Cargo")
    funcao = models.CharField(max_length=120, blank=True, default="", verbose_name="Função")
    transporte = models.CharField(
        max_length=10, choices=Transporte.choices, blank=True, default="", verbose_name="Transporte"
    )

    class Meta:  # type: ignore[misc]
        verbose_name = "Visitante da Expedição"
        verbose_name_plural = "Visitantes da Expedição"
        ordering = ["id"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(transporte__in=["", "RODOVIARIO", "AEREO"]), name="visitante_transporte_valido"
            )
        ]

    def __str__(self) -> str:
        return f"Visitante #{self.pk} da visita #{self.visita_id}"
