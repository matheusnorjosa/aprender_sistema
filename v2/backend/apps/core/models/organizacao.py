"""
AS v2 — Organizacao Models

Models organizacionais: Municipio, Gerencia, EquipeGerencia, ProjetoGeral, Projeto, TipoEvento, Produto.
SSOT: Substitui IMPORTRANGE de planilhas organizacionais.
Type-checked with Pyright (strict mode).
"""

from __future__ import annotations

from collections.abc import Iterable
from datetime import date
from decimal import Decimal
from typing import TYPE_CHECKING, Any

from django.core.exceptions import ValidationError
from django.db import models
from django.utils import timezone

if TYPE_CHECKING:
    from apps.core.models.usuario import Usuario


class ProjetoGeral(models.Model):
    """
    Agrupa projetos relacionados e define regras de negócio para cálculo de códigos.

    Exemplo:
    - ProjetoGeral: "VIDA E LINGUAGEM"
      - Projetos específicos: VIDA E LINGUAGEM 6, 7, 8, 9
      - usa_avaliar: True (usa plataforma AVALIAR)
      - tipo_calculo: por_professor, multiplicador: 1.1

    Regras de cálculo de códigos FORMAR:
    - por_aluno: ceil(qtde_alunos / divisor_aluno)
    - por_professor: ceil(qtde_professores * multiplicador_professor)
    - nao_aplicavel: não gera códigos

    Ref: SPEC_DAT_REGISTROS.md seção 2.1
    """

    TIPO_CALCULO_CHOICES = [
        ("por_aluno", "Por Aluno (qtde_alunos / divisor)"),
        ("por_professor", "Por Professor (qtde_professores * multiplicador)"),
        ("nao_aplicavel", "Não Aplicável (não gera códigos)"),
    ]

    nome = models.CharField(
        max_length=100, unique=True, db_index=True, help_text="Ex: ACERTA MATEMÁTICA, VIDA E LINGUAGEM"
    )
    usa_avaliar = models.BooleanField(default=False, help_text="Se o projeto utiliza a plataforma AVALIAR")
    tipo_calculo_codigos = models.CharField(
        max_length=15,
        choices=TIPO_CALCULO_CHOICES,
        default="por_professor",
        help_text="Como calcular número de códigos FORMAR",
    )
    divisor_aluno = models.PositiveIntegerField(
        default=20, help_text="Divisor quando tipo = por_aluno (ex: 200 alunos / 20 = 10 códigos)"
    )
    multiplicador_professor = models.DecimalField(
        max_digits=3,
        decimal_places=2,
        default=Decimal("1.1"),
        help_text="Multiplicador quando tipo = por_professor (ex: 10 professores * 1.1 = 11 códigos)",
    )
    ativo = models.BooleanField(default=True)
    descricao = models.TextField(blank=True, help_text="Descrição adicional do projeto geral")
    nome_na_agenda = models.CharField(
        max_length=100,
        blank=True,
        default="",
        help_text="Nome entre colchetes no título do evento no Google; vazio = nome da coleção em maiúsculas",
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:  # type: ignore[misc]
        db_table = "core_projeto_geral"
        # Na tela a família se chama coleção (decisão do dono, 06/10/2026); o nome no código fica.
        verbose_name = "Coleção"
        verbose_name_plural = "Coleções"
        ordering = ["nome"]

    def __str__(self) -> str:
        avaliar = "✅" if self.usa_avaliar else "⭕"
        return f"{self.nome} {avaliar}"


class Municipio(models.Model):
    """SSOT: Substitui IMPORTRANGE de Municipios"""

    nome = models.CharField(max_length=100, db_index=True)
    uf = models.CharField(max_length=2)
    ibge_code = models.CharField(
        max_length=7,
        null=True,
        blank=True,
        unique=True,
        db_index=True,
        verbose_name="Codigo IBGE",
        help_text="Codigo IBGE de 7 digitos do municipio",
    )
    ativo = models.BooleanField(default=True)

    # Coordenadas geograficas para visualizacao em mapa
    latitude = models.DecimalField(
        max_digits=9, decimal_places=6, null=True, blank=True, help_text="Latitude em graus decimais (-90 a 90)"
    )
    longitude = models.DecimalField(
        max_digits=9, decimal_places=6, null=True, blank=True, help_text="Longitude em graus decimais (-180 a 180)"
    )

    class Meta:  # type: ignore[misc]
        db_table = "core_municipio"
        verbose_name = "Municipio"
        verbose_name_plural = "Municipios"
        ordering = ["nome"]
        constraints = [
            models.UniqueConstraint(fields=["nome", "uf"], name="unique_municipio_nome_uf"),
            models.CheckConstraint(
                condition=models.Q(latitude__gte=-90, latitude__lte=90) | models.Q(latitude__isnull=True),
                name="latitude_range",
            ),
            models.CheckConstraint(
                condition=models.Q(longitude__gte=-180, longitude__lte=180) | models.Q(longitude__isnull=True),
                name="longitude_range",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.nome}-{self.uf}"


class MunicipioReferencia(models.Model):
    """
    Lista de referência de municípios (fonte externa).

    Usado para métricas de cobertura nacional e validações de consistência.
    """

    codigo_externo = models.CharField(
        max_length=20,
        db_index=True,
        help_text="ID do município na fonte externa (não confundir com IBGE)",
    )
    nome = models.CharField(max_length=100)
    uf = models.CharField(max_length=2)
    fonte = models.CharField(max_length=50, default="sistemasaprender", db_index=True)
    ativo = models.BooleanField(default=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:  # type: ignore[misc]
        db_table = "core_municipio_referencia"
        verbose_name = "Municipio Referencia"
        verbose_name_plural = "Municipios Referencia"
        ordering = ["uf", "nome"]
        constraints = [
            models.UniqueConstraint(
                fields=["fonte", "codigo_externo"],
                name="unique_municipio_ref_codigo_fonte",
            ),
            models.UniqueConstraint(
                fields=["fonte", "nome", "uf"],
                name="unique_municipio_ref_nome_uf_fonte",
            ),
        ]
        indexes = [
            models.Index(fields=["nome", "uf"]),
        ]

    def __str__(self) -> str:
        return f"{self.nome}-{self.uf} ({self.fonte})"


class Gerencia(models.Model):
    """
    Gerencia organizacional (GERENCIA 2, GERENCIA 3, SUPERINTENDENCIA, etc.).

    Cada gerencia agrupa projetos relacionados e pode ter um gerente responsavel.

    Examples:
        - GERENCIA 2 -> Setor "Vidas" (VIDA E CIENCIAS, LINGUAGEM, MATEMATICA)
        - GERENCIA 3 -> Setor "Fluir" (FLUIR DAS EMOCOES)
        - GERENCIA 4 -> Setor "ACerta" (ACERTA MATEMATICA, PORTUGUES, ECS)
        - SUPERINTENDENCIA -> Setor "Super" (projetos SUPER que requerem aprovacao)
        - GERENCIA INDIVIDUAL -> Setor "Individual" (projetos com gerencia individual)

    Attributes (um papel por campo — PLANOS_LIBERACAO_2026-09-29 §0):
        nome (str): código interno (seed e aprovação do PR B); ninguém altera pela tela
        nome_setor (str): rótulo nas planilhas (chave do import); import ou admin
        setor_canonico (str): gate de escopo (Wave 1); import ou admin
        nome_exibicao (str): nome que a tela mostra; admin (GerenciasPage)
        rotulo (property): `nome_exibicao or nome_setor` — nunca cai para `nome`
        gerente (FK Usuario): Gerente responsavel pela gerencia (nullable)
        ativo (bool): Se a gerencia esta ativa
        perfil (str): só semeia as funções do setor na criação e reserva o nome (LIB-64 PR 2); fora da API
        descricao (str): Descricao adicional
    """

    class Perfil(models.TextChoices):
        """Perfil da gerência (ADR-020). O pacote (congelado) de cada um fica em `services/rbac_pacotes.py`."""

        PADRAO = "PADRAO", "Padrão"
        ADMIN_OPERACIONAL = "ADMIN_OPERACIONAL", "Administração operacional"
        CONTROLE = "CONTROLE", "Controle"
        APROVACAO = "APROVACAO", "Aprovação"
        DIRETORIA = "DIRETORIA", "Diretoria"
        SPE = "SPE", "SPE"

    nome = models.CharField(
        max_length=50,
        unique=True,
        db_index=True,
        help_text=(
            "Código interno da gerência (ex: GERENCIA 2, SUPERINTENDENCIA). Chave técnica do seed e da "
            "aprovação (PR B); não é alterado pela tela nem exibido como nome do setor."
        ),
    )
    nome_setor = models.CharField(
        max_length=100,
        help_text=(
            "Rótulo do setor nas planilhas (ex: Vidas, ACerta, Fluir). Chave de casamento do import "
            "(export-contract, equipe de gerência); alterado pelo import ou pelo admin."
        ),
    )
    nome_exibicao = models.CharField(
        max_length=100,
        blank=True,
        default="",
        help_text=(
            "Nome do setor que a tela mostra (ex: Superativar). Vazio = usa `nome_setor`. "
            "Alterado pelo admin (Gerências); nenhum import grava este campo."
        ),
    )
    setor_canonico = models.CharField(
        max_length=100,
        blank=True,
        default="",
        db_index=True,
        help_text=(
            "Setor canônico da PESSOA, no vocabulário de setor-de-PRODUTO (do de-para do sheets.banco, "
            "ex.: Vidas, Fluir, Superativar, GESTÃO ESCOLAR) — NÃO os 13 grupos RBAC (SETOR_GROUPS). "
            "Compara por igualdade com Projeto.setor no gate de participação/grade (#1893/#1898); "
            "igualdade de nome_setor barrava ~46%, este campo canoniza os dois lados."
        ),
    )
    setor_canonico_confianca = models.CharField(
        max_length=30,
        blank=True,
        default="",
        help_text=(
            "Confiança do de-para v15 que atribuiu `setor_canonico` (RELAY 50, item 8) — ÚNICO "
            "sinal de qualidade, populado por IMPORT, SEM entrada-direta. Exibido na conferência "
            "para o humano priorizar as atribuições de baixa confiança; o usuário não digita este "
            "campo (read-only na API)."
        ),
    )
    gerente = models.ForeignKey(  # type: ignore[misc]
        "core.Usuario",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="gerencias_gerenciadas",
        help_text="Gerente responsavel pela gerencia",
    )
    ativo = models.BooleanField(default=True)
    perfil = models.CharField(
        max_length=20,
        choices=Perfil.choices,
        default=Perfil.PADRAO,
        help_text=(
            "Perfil do lugar (ADR-020). Desde o LIB-64 PR 2 só semeia as funções do setor quando a "
            "gerência é criada (`services/funcoes_setor.py`) e reserva o nome; mudá-lo depois não muda "
            "poder. Fora da API; só o superusuário grava, por script auditado."
        ),
    )
    descricao = models.TextField(blank=True)
    pergunta_avaliar_formador = models.BooleanField(
        default=True,
        help_text=(
            "Nova Solicitação de projeto desta gerência pergunta 'Você pretende avaliar o formador nesse "
            "evento?'. False = a gerência não usa a pergunta (decisão do dono, 05/10/2026)."
        ),
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:  # type: ignore[misc]
        db_table = "core_gerencia"
        verbose_name = "Gerencia"
        verbose_name_plural = "Gerencias"
        ordering = ["nome"]

    def __str__(self) -> str:
        return f"{self.nome} ({self.nome_setor})"

    @property
    def rotulo(self) -> str:
        """Nome do setor na tela: `nome_exibicao` ou, vazio, `nome_setor`. Nunca cai para `nome`."""
        return self.nome_exibicao or self.nome_setor


class EquipeGerencia(models.Model):
    """
    Hierarquia de equipe dentro de uma gerencia.

    Define a estrutura organizacional: quem pertence a qual setor e qual papel exerce.

    Hierarquia tipica:
    Gerente (1) -> Coordenador (N) -> Apoio de Coordenacao (N) -> Formadores (N)

    Example:
        GERENCIA 2 (Vidas):
        - Gerente: Joao Silva (papel=GERENTE)
        - Coordenador: Maria Santos (papel=COORDENADOR)
          - Apoio: Ana Costa (papel=APOIO, coordenador_supervisor=Maria)
        - Formadores: Carlos, Luiza, Rafael (papel=FORMADOR)

    Nota sobre Gerencias Individuais:
        Para projetos com gerencia individual (ex: A COR DA GENTE),
        a mesma pessoa pode ter multiplos registros com papeis diferentes
        (GERENTE + COORDENADOR + FORMADOR).
    """

    PAPEL_CHOICES = [
        ("GERENTE", "Gerente"),
        ("COORDENADOR", "Coordenador"),
        ("APOIO", "Apoio de Coordenacao"),
        ("FORMADOR", "Formador"),
        # Só diz "trabalha neste setor" (DAT, Controle e outros): nenhum efeito em lista nem escopo,
        # e não vem nem dá grupo. Recebe as capacidades da função EQUIPE da gerência (LIB-64 PR 2).
        # Ver `specs/backend/rbac.spec.md`.
        ("EQUIPE", "Equipe administrativa"),
    ]
    PAPEL_EQUIPE = "EQUIPE"

    gerencia = models.ForeignKey(  # type: ignore[misc]
        Gerencia,
        on_delete=models.PROTECT,
        related_name="equipes",
        help_text="Gerencia/setor ao qual o usuario pertence",
    )
    usuario = models.ForeignKey(  # type: ignore[misc]
        "core.Usuario",
        on_delete=models.PROTECT,
        related_name="equipes",
        help_text="Usuario membro da equipe",
    )
    papel = models.CharField(
        max_length=15,
        choices=PAPEL_CHOICES,
        help_text="Papel do usuario nesta gerencia",
    )
    coordenador_supervisor = models.ForeignKey(  # type: ignore[misc]
        "core.Usuario",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="apoios_supervisionados",
        help_text="Coordenador que este apoio auxilia (apenas para papel APOIO)",
    )
    ativo = models.BooleanField(
        default=True,
        help_text="Se esta atribuicao esta ativa",
    )
    valid_from = models.DateField(
        default=timezone.localdate,
        help_text="Início da vigência do vínculo (inclusive).",
    )
    valid_to = models.DateField(
        null=True,
        blank=True,
        help_text="Fim da vigência (inclusive); NULL = janela aberta / vigente.",
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:  # type: ignore[misc]
        db_table = "core_equipe_gerencia"
        verbose_name = "Equipe de Gerencia"
        verbose_name_plural = "Equipes de Gerencias"
        ordering = ["gerencia", "papel", "usuario"]
        constraints = [
            models.UniqueConstraint(
                fields=["gerencia", "usuario", "papel"],
                name="unique_equipe_gerencia_usuario_papel",
            ),
            models.CheckConstraint(
                condition=(models.Q(valid_to__isnull=True) | models.Q(valid_to__gte=models.F("valid_from"))),
                name="equipe_gerencia_valid_window",
                violation_error_message="valid_to deve ser vazio ou >= valid_from",
            ),
        ]
        indexes = [
            # ASQ-004: hot path do grid mensal filtra por (gerencia, papel, ativo).
            # O UniqueConstraint em (gerencia, usuario, papel) cobre lookups
            # compostos mas não começa por (gerencia, papel) — este índice
            # evita o seq scan com centenas de membros.
            models.Index(
                fields=["gerencia", "papel", "ativo"],
                name="idx_equipe_ger_papel_ativo",
            ),
        ]

    @classmethod
    def vigentes_em(cls, hoje: date | None = None) -> models.QuerySet["EquipeGerencia"]:
        """Vínculos VIGENTES na data ``hoje`` (default: hoje em Fortaleza, RD-06) — SSOT de vigência.

        Vigente = kill-switch ``ativo`` ligado E a data cai dentro da janela
        ``[valid_from, valid_to]`` (``valid_to`` NULL = janela aberta). O ``hoje`` é
        resolvido AQUI (nunca como default de parâmetro) para não congelar no import.
        Uso: ``EquipeGerencia.vigentes_em().filter(...)``.
        """
        if hoje is None:
            hoje = timezone.localdate()
        return EquipeGerencia.objects.filter(ativo=True, valid_from__lte=hoje).filter(
            models.Q(valid_to__isnull=True) | models.Q(valid_to__gte=hoje)
        )

    @classmethod
    def vigentes_com_escopo_em(cls, hoje: date | None = None) -> models.QuerySet["EquipeGerencia"]:
        """Vínculos vigentes que dão ESCOPO (leitura por gerência/setor, listas, permissão): todos menos EQUIPE.

        SSOT para todo ponto que usa o vínculo como "a pessoa atua nesta gerência" para autorizar ou
        listar. O papel EQUIPE ("Equipe administrativa") só registra onde a pessoa trabalha.
        """
        return cls.vigentes_em(hoje).exclude(papel=cls.PAPEL_EQUIPE)  # type: ignore[reportUnknownMemberType]

    @classmethod
    def gerencias_com_papel(cls, usuario: Any, papeis: Iterable[str], hoje: date | None = None) -> set[int]:
        """Ids das gerências ATIVAS onde `usuario` tem vínculo VIGENTE com um dos `papeis` (PR 8: o papel dá o poder).

        SSOT do papel vigente: mesma regra do `/api/me/.gerencias` (`views_basic._gerencias_do_vinculo`).
        `usuario` é o objeto ou o id. Os direitos do papel (`rbac_permissions.capacidades_sem_cache`)
        aplicam a mesma regra numa consulta só.
        """
        return set(
            cls.vigentes_em(hoje)
            .filter(usuario=usuario, papel__in=list(papeis), gerencia__ativo=True)
            .values_list("gerencia_id", flat=True)
        )

    # PR 9 das permissões: papéis que atuam PELA gerência (G/C/A). Dão o alcance da gerência: projetos e
    # pessoas do evento, Grade, formadores nas opções, painel e bloqueios/deslocamentos dos colegas.
    # FORMADOR fica de fora: vê só o que é dele (P9-1). Ver `specs/backend/rbac.spec.md`.
    PAPEIS_DE_ATUACAO: frozenset[str] = frozenset({"GERENTE", "COORDENADOR", "APOIO"})

    @classmethod
    def gerencias_de_atuacao(cls, usuario: Any, hoje: date | None = None) -> set[int]:
        """Gerências ativas onde `usuario` tem papel G/C/A vigente (`PAPEIS_DE_ATUACAO`): o alcance do PR 9."""
        return cls.gerencias_com_papel(usuario, cls.PAPEIS_DE_ATUACAO, hoje)

    def __str__(self) -> str:
        papel = self.get_papel_display()  # type: ignore[reportUnknownMemberType,reportAttributeAccessIssue]
        return f"{self.usuario.get_full_name() or self.usuario.username} - {papel} ({self.gerencia.nome_setor})"  # type: ignore[reportUnknownMemberType]


class Projeto(models.Model):
    """SSOT: Substitui IMPORTRANGE de Projetos"""

    FLUXO_CHOICES = [
        ("SUPER", "Superintendencia"),
        ("NAO_SUPER", "Nao-Superintendencia"),
    ]

    nome = models.CharField(max_length=200, unique=True, db_index=True)
    codigo = models.CharField(
        max_length=50,
        null=False,
        blank=True,
        default="",
        db_index=True,
        help_text="Codigo unico do projeto (ex: ACERTA, NLENDO). Unique apenas quando preenchido.",
    )
    fluxo = models.CharField(
        max_length=12,
        choices=FLUXO_CHOICES,
        default="NAO_SUPER",
        db_index=True,
        help_text="SUPER: requer aprovacao da Superintendencia. NAO_SUPER: auto-aprovado.",
    )
    descricao = models.TextField(blank=True)
    ativo = models.BooleanField(default=True)
    setor = models.CharField(
        max_length=100,
        blank=True,
        default="",
        db_index=True,
        help_text=(
            "Setor do projeto, no vocabulário de setor-de-PRODUTO (do de-para do sheets.banco, ex.: "
            "Vidas, Fluir, Superativar, GESTÃO ESCOLAR) — NÃO os 13 grupos RBAC. Eixo de autorização "
            "por setor (#1893/#1898); compara por igualdade com Gerencia.setor_canonico. Autoritativo; "
            "enquanto vazio, o serializer deriva de gerencia.nome_setor (fallback, sem regressão)."
        ),
    )
    sem_operacao = models.BooleanField(
        default=False,
        db_index=True,
        help_text=(
            "Marcador v15 (do de-para do sheets.banco, #1897) de projeto SEM operação — variante de "
            "catálogo que não gera eventos/operação. Autoritativo do import, SEM entrada-direta."
        ),
    )
    eh_serie = models.BooleanField(
        default=False,
        help_text=(
            "Série/variante de um projeto (ex.: A COR DA GENTE 3): não entra na Nova Solicitação; no Plano "
            "Anual só aparece se já tiver plano; continua em Compras e DAT. Editável na tela Projetos. O import marca só ao "
            "criar o projeto e nunca altera a marca de um projeto existente."
        ),
    )
    eh_nome_geral = models.BooleanField(
        default=False,
        help_text=(
            "Nome geral: vale compra de qualquer projeto da mesma gerência (no mesmo município) para "
            "liberar este projeto na Nova Solicitação. Não combina com série. Editável na tela Projetos."
        ),
    )

    # Issue #145: Hierarquia organizacional
    gerencia = models.ForeignKey(  # type: ignore[misc]
        "core.Gerencia",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="projetos",
        help_text="Gerencia a qual o projeto pertence (ex: GERENCIA 2 - Vidas)",
    )

    # DAT Registros: Agrupamento por projeto geral
    projeto_geral = models.ForeignKey(  # type: ignore[misc]
        "core.ProjetoGeral",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="projetos_especificos",
        help_text="Projeto geral pai (ex: VIDA E LINGUAGEM para VIDA E LINGUAGEM 6)",
    )

    is_test = models.BooleanField(
        default=False,
        help_text="Marca projeto como teste (nao exibir em producao)",
    )

    class Meta:  # type: ignore[misc]
        db_table = "core_projeto"
        verbose_name = "Projeto"
        verbose_name_plural = "Projetos"
        ordering = ["nome"]
        constraints = [
            models.UniqueConstraint(
                fields=["codigo"],
                condition=~models.Q(codigo=""),
                name="unique_projeto_codigo_nonempty",
            ),
            # Issue #136: Check constraint for fluxo choices
            models.CheckConstraint(
                condition=models.Q(fluxo__in=["SUPER", "NAO_SUPER"]),
                name="projeto_fluxo_valid",
            ),
            # Regra da compra (14/10/2026): nome geral é o projeto de evento que cobre a gerência; série
            # é kit de coleção. As duas marcas juntas não fazem sentido.
            models.CheckConstraint(
                condition=~models.Q(eh_serie=True, eh_nome_geral=True),
                name="projeto_serie_nao_e_nome_geral",
            ),
        ]

    def __str__(self) -> str:
        return self.nome


class TipoEvento(models.Model):
    """SSOT: Substitui IMPORTRANGE de Tipos de Evento"""

    nome = models.CharField(max_length=100, unique=True, db_index=True)
    descricao = models.TextField(blank=True)
    cor = models.CharField(max_length=7, blank=True, help_text="Cor hex (#RRGGBB)")
    # Eventos sem projeto (17/12/2026): o TIPO diz se o evento leva projeto. Todo tipo de hoje exige (nada que existe
    # muda); tipo de formação nunca deixa de exigir (`clean`; o serializer confere o nome na criação).
    exige_projeto = models.BooleanField(
        default=True,
        db_default=True,
        help_text=(
            "Desmarcado: o evento deste tipo não leva projeto (visita, reunião) e é do setor de quem criou. Só quem "
            "tem a capacidade de criar evento sem projeto cria. Presencial, Online e Workshop sempre levam projeto. "
            "Só muda em tipo sem evento."
        ),
    )

    class Meta:  # type: ignore[misc]
        db_table = "core_tipo_evento"
        verbose_name = "Tipo de Evento"
        verbose_name_plural = "Tipos de Evento"
        ordering = ["nome"]

    def clean(self) -> None:
        """Tipo de formação (Presencial, Online, Workshop) sempre leva projeto: a Superintendência aprova pelo projeto
        e o DFF reconhece a formação pelo título do evento (`services/evento_de_formacao`)."""
        from apps.core.services.evento_de_formacao import eh_tipo_de_formacao

        if not self.exige_projeto and eh_tipo_de_formacao(self.nome):
            raise ValidationError(
                {"exige_projeto": "Tipo de formação (Presencial, Online e Workshop) sempre leva projeto."}
            )

    def __str__(self) -> str:
        return self.nome


class Produto(models.Model):
    """
    SSOT: Produtos disponiveis (substitui produtos.xlsx).

    Fonte: produtos.xlsx (139 produtos)
    Cross-ref: Compras.xlsx (valida codigos)

    Relacionamentos:
        - Produto -> Projeto (many-to-one, obrigatorio)
        - DATCompra -> Produto (many-to-one, opcional)

    Exemplo:
        NL-C1 -> "Novo Lendo - Colecao 1" -> Projeto "Novo Lendo"
    """

    codigo = models.CharField(max_length=50, unique=True, db_index=True, help_text="Codigo unico (ex: NL-C1, GE-KB)")
    nome = models.CharField(max_length=200, help_text="Nome completo do produto")
    descricao = models.TextField(blank=True, help_text="Descricao detalhada")
    projeto: models.ForeignKey[Projeto] = models.ForeignKey(  # type: ignore[assignment]
        "core.Projeto", on_delete=models.PROTECT, related_name="produtos", help_text="Projeto vinculado"
    )
    ativo = models.BooleanField(default=True, help_text="Produto disponivel")

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:  # type: ignore[misc]
        db_table = "core_produto"
        verbose_name = "Produto"
        verbose_name_plural = "Produtos"
        ordering = ["codigo"]
        indexes = [
            models.Index(fields=["codigo", "ativo"]),
            models.Index(fields=["projeto"]),
        ]

    def __str__(self) -> str:
        return f"{self.codigo} - {self.nome}"
