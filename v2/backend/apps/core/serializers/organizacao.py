"""
AS v2 — Organizacao Serializers

Serializers para Municipio, ProjetoGeral, Projeto, Gerencia, TipoEvento, Produto.
Type-checked with Pyright (strict mode).
"""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false, reportAttributeAccessIssue=false, reportUntypedBaseClass=false, reportReturnType=false

from __future__ import annotations

from typing import Any

from django.db import transaction
from django.db.models import Value
from django.db.models.functions import Coalesce, NullIf
from rest_framework import serializers  # type: ignore[attr-defined]

from apps.core.constants import SETORES_PRODUTO
from apps.core.models import AuditLog, Gerencia, Municipio, Produto, Projeto, ProjetoGeral, TipoEvento
from apps.core.rbac.helpers import (
    GERENCIA_APROVADORA_NOME,
    MSG_FLUXO_SUPER_SO_NA_SUPERINTENDENCIA,
    fluxo_super_fora_da_superintendencia,
)
from apps.core.services.compra_elegibilidade import projetos_liberados
from apps.core.services.equipe_gerencia import SETORES_RESERVADOS, grupos_com_capacidade
from apps.core.services.equipe_gerencia_import import (
    gerencia_reservada,
    gerencia_so_do_superusuario,
    travar_gerencia,
)
from apps.core.services.rbac_pacotes import PERFIL_PERMITIDO
from apps.core.services.solicitacao_projetos import mudanca_de_grupo_bloqueada

# Nomes de `PERFIL_PERMITIDO` sem diferenciar maiúsculas: nem outro `nome` nem outro rótulo de tela os imita.
_NOMES_RESERVADOS: frozenset[str] = frozenset(nome.casefold() for nome in PERFIL_PERMITIDO)
_ATIVAR_SO_SUPERUSUARIO = "Só o superusuário ativa ou desativa esta gerência: ela define permissões de acesso."


class MunicipioSerializer(serializers.ModelSerializer):
    """
    Full serializer for Municipio model (Admin CRUD).
    """

    class Meta:
        model = Municipio
        fields = ["id", "nome", "uf", "ibge_code", "ativo"]
        read_only_fields = ["id"]

    def validate_uf(self, value: str) -> str:
        return (value or "").strip().upper()

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        """ISS-1658: recusa a cópia que só muda acento ou caixa (a chave do importador da virada, #2210)."""
        from apps.core.services.municipios_import import municipio_com_mesma_chave

        instance = getattr(self, "instance", None)
        nome = attrs.get("nome", getattr(instance, "nome", ""))
        uf = attrs.get("uf", getattr(instance, "uf", ""))
        igual = municipio_com_mesma_chave(nome, uf, excluir_id=getattr(instance, "pk", None))
        if igual is not None:
            raise serializers.ValidationError(
                {
                    "nome": [
                        f"Já existe o município {igual.nome} - {igual.uf} (mesmo nome, sem contar acento e maiúsculas)."
                    ]
                }
            )
        return attrs


class MunicipioOptionSerializer(serializers.ModelSerializer):
    """
    Minimal serializer for Municipio (dropdowns/selects).
    """

    class Meta:
        model = Municipio
        fields = ["id", "nome", "uf"]


class ProjetoGeralSerializer(serializers.ModelSerializer["ProjetoGeral"]):
    """
    Full serializer for ProjetoGeral model (Admin CRUD).

    Ref: SPEC_DAT_REGISTROS.md seção 2.1
    """

    projetos_count = serializers.IntegerField(read_only=True, required=False)

    class Meta:
        model = ProjetoGeral
        fields = [
            "id",
            "nome",
            "usa_avaliar",
            "tipo_calculo_codigos",
            "divisor_aluno",
            "multiplicador_professor",
            "ativo",
            "descricao",
            "nome_na_agenda",
            "projetos_count",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["created_at", "updated_at"]


class ProjetoGeralOptionSerializer(serializers.ModelSerializer):
    """
    Minimal serializer for ProjetoGeral (dropdowns/selects).
    """

    class Meta:
        model = ProjetoGeral
        fields = ["id", "nome", "usa_avaliar", "tipo_calculo_codigos"]


class ProjetoSerializer(serializers.ModelSerializer):
    """
    Full serializer for Projeto model (Admin CRUD).

    PR 7 hardening RBAC (2026-04-30): `fluxo` é obrigatório explicitamente
    no payload da API. Antes o field model tinha `default="NAO_SUPER"`,
    o que silenciosamente assumia esse valor quando ausente — o serializer
    agora exige escolha explícita (`SUPER` ou `NAO_SUPER`) na criação. O
    default do model permanece para uso interno (fixtures de teste, ORM
    direto), mas a API/Admin não dependem mais dele.
    """

    gerencia_nome = serializers.CharField(source="gerencia.rotulo", read_only=True, allow_null=True)
    # `setor` NÃO é declarado aqui: o ModelSerializer o gera do campo model `Projeto.setor`
    # (CharField gravável, read devolve o valor ARMAZENADO). A derivação vai para `setor_efetivo`
    # (read-only) — assim o modal de edição liga no raw sem contaminá-lo (guarda anti-M17).
    setor_efetivo = serializers.SerializerMethodField()
    projeto_geral_nome = serializers.CharField(source="projeto_geral.nome", read_only=True, allow_null=True)

    # PR 7 (2026-04-30): explícito + required=True (não consome default do
    # model). DRF respeita choices e devolve 400 com mensagem padrão.
    fluxo = serializers.ChoiceField(choices=Projeto.FLUXO_CHOICES, required=True)
    # D41 (lote C, 06/11/2026): sem compra que o libere em município nenhum, o projeto some da Nova
    # Solicitação; a tela mostra a etiqueta "Em espera".
    em_espera = serializers.SerializerMethodField()

    def get_em_espera(self, obj: Projeto) -> bool:
        """Uma consulta por requisição (o contexto é o mesmo para a lista toda), sem N+1."""
        liberados: set[int] | None = self.context.get("_projetos_liberados")
        if liberados is None:
            liberados = set(projetos_liberados(Projeto.objects.all()).values_list("pk", flat=True))
            self.context["_projetos_liberados"] = liberados
        return obj.pk not in liberados

    def get_setor_efetivo(self, obj: Projeto) -> str:
        """Setor EFETIVO para EXIBIÇÃO: campo canônico do model (`Projeto.setor`, do de-para v15)
        quando preenchido; senão deriva de `gerencia.nome_setor` (fallback sem regressão #1893).
        Read-only: a grade exibe este; o form de conferência grava no raw `setor`."""
        return obj.setor or (obj.gerencia.nome_setor if obj.gerencia else "")

    class Meta:
        model = Projeto
        fields = [
            "id",
            "nome",
            "codigo",
            "fluxo",
            "ativo",
            "gerencia",
            "gerencia_nome",
            "projeto_geral",
            "projeto_geral_nome",
            "setor",
            "setor_efetivo",
            "sem_operacao",
            "eh_serie",
            "eh_nome_geral",
            "is_test",
            "em_espera",
        ]
        # sem_operacao: autoritativo do import (#1897), sem entrada-direta → read-only.
        read_only_fields = ["id", "sem_operacao"]

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        """Regra do dono (30/09): fluxo SUPER só em projeto da gerência Superintendência (g1).

        Vale quando o payload grava `fluxo` ou `gerencia` (estado final = payload + instância); um
        PATCH só de outros campos não é barrado por dado antigo. O erro vem no campo `gerencia`, onde a
        ProjetosPage o mostra; o de série com nome geral, em `eh_nome_geral` (lote C, 06/11/2026).

        #2036, regra 10: mudar o valor da gerência ou do fluxo de projeto que está em evento de dois
        projetos dá 400 no campo `gerencia` (`mudanca_de_grupo_bloqueada`).
        """
        if "fluxo" in attrs or "gerencia" in attrs:
            instance = getattr(self, "instance", None)
            fluxo = attrs.get("fluxo", getattr(instance, "fluxo", None))
            gerencia = attrs.get("gerencia", getattr(instance, "gerencia", None))
            if fluxo_super_fora_da_superintendencia(fluxo, gerencia):
                raise serializers.ValidationError({"gerencia": MSG_FLUXO_SUPER_SO_NA_SUPERINTENDENCIA})
            # #2036, regra 10: projeto em evento com outro não muda de gerência nem de fluxo.
            if instance is not None:
                bloqueio = mudanca_de_grupo_bloqueada(instance, gerencia_id=getattr(gerencia, "pk", None), fluxo=fluxo)
                if bloqueio:
                    raise serializers.ValidationError({"gerencia": bloqueio})
        # Regra da compra: a constraint `projeto_serie_nao_e_nome_geral` vira 400, não 500.
        instance = getattr(self, "instance", None)
        eh_serie = attrs.get("eh_serie", getattr(instance, "eh_serie", False))
        if eh_serie and attrs.get("eh_nome_geral", getattr(instance, "eh_nome_geral", False)):
            raise serializers.ValidationError(
                {"eh_nome_geral": "Série não pode ser nome geral: desmarque uma das duas."}
            )
        return attrs

    @transaction.atomic
    def update(self, instance: Projeto, validated_data: dict[str, Any]) -> Projeto:
        """PA-04 (PR 10, decisão do dono de 16/10): o DAT troca o fluxo do projeto, com registro.

        Toda troca de `fluxo` grava `AuditLog` `UPDATE` (`model_name="Projeto"`) na mesma transação.
        Salvar com o mesmo fluxo não grava nada.
        """
        fluxo_antes = instance.fluxo
        projeto = super().update(instance, validated_data)
        if projeto.fluxo != fluxo_antes:
            request: Any = self.context.get("request")
            AuditLog.objects.create(
                usuario=getattr(request, "user", None),
                action=AuditLog.Action.UPDATE,
                model_name="Projeto",
                details={"projeto_id": projeto.pk, "fluxo": {"old": fluxo_antes, "new": projeto.fluxo}},
            )
        return projeto


class ProjetoOptionSerializer(serializers.ModelSerializer):
    """
    Minimal serializer for Projeto (dropdowns/selects).
    """

    class Meta:
        model = Projeto
        fields = ["id", "nome", "codigo"]


class GerenciaSerializer(serializers.ModelSerializer["Gerencia"]):
    """
    Serializer para modelo Gerencia.

    Fields:
        - id, nome, nome_setor, nome_exibicao, gerente (nested), ativo
        - rotulo (read-only): nome que a tela mostra (`nome_exibicao or nome_setor`)
        - projetos_count (annotated, read-only)
    """

    gerente_nome = serializers.CharField(source="gerente.get_full_name", read_only=True, allow_null=True)
    projetos_count = serializers.IntegerField(read_only=True, required=False)
    rotulo = serializers.CharField(read_only=True)
    # Lotar nela, em qualquer papel, é só do superusuário (DAT, Controle, Diretoria; 17/10/2026). A tela de
    # Usuários a esconde do DAT.
    lotacao_reservada = serializers.SerializerMethodField()

    class Meta:  # type: ignore[misc]
        model = Gerencia
        fields = [
            "id",
            "nome",
            "nome_setor",
            "nome_exibicao",
            "rotulo",
            "setor_canonico",
            "setor_canonico_confianca",
            "gerente",
            "gerente_nome",
            "ativo",
            "descricao",
            # Decisão do dono (05/10/2026): False = a Nova Solicitação não pergunta se a pessoa
            # pretende avaliar o formador (vale a gerência do PROJETO do evento).
            "pergunta_avaliar_formador",
            "lotacao_reservada",
            "projetos_count",
            "created_at",
            "updated_at",
        ]
        # setor_canonico_confianca: sinal importado do de-para (RELAY 50, item 8), SEM entrada-direta →
        # read-only. Fora da tela desde o C2b; o campo segue na API.
        read_only_fields = ["created_at", "updated_at", "setor_canonico_confianca"]

    def get_lotacao_reservada(self, obj: Gerencia) -> bool:
        return gerencia_reservada(obj)

    def validate_ativo(self, value: bool) -> bool:
        """LIB-64 PR 2 (decisão do dono de 30/11/2026): gerência inativa não dá poder a ninguém lotado nela.

        Por isso ativar ou desativar uma gerência reservada (DAT, Controle, Diretoria, SPE e a aprovadora,
        Superintendência) é só do superusuário. Salvar sem mudar o `ativo` passa (a tela reenvia tudo).
        """
        instance: Any = self.instance
        if instance is None or bool(value) == instance.ativo:
            return value
        request: Any = self.context.get("request")
        if gerencia_so_do_superusuario(instance) and not getattr(getattr(request, "user", None), "is_superuser", False):
            raise serializers.ValidationError(_ATIVAR_SO_SUPERUSUARIO)
        return value

    @transaction.atomic
    def create(self, validated_data: dict[str, Any]) -> Gerencia:
        """A gerência e as 5 funções padrão (sinal de criação) entram juntas ou não entram."""
        return super().create(validated_data)

    @transaction.atomic
    def update(self, instance: Gerencia, validated_data: dict[str, Any]) -> Gerencia:
        """Toda troca de `ativo` grava `AuditLog` UPDATE (`model_name="Gerencia"`): ela liga e desliga poder.

        `validate_ativo` leu sem trava. Quem não é superusuário decide de novo com a gerência travada, a mesma linha
        que `editar_funcoes` trava: reativar logo depois de uma função ganhar poder daria esse poder a quem está
        lotado nela (corrida com a A3).
        """
        ativo_antes = instance.ativo
        request: Any = self.context.get("request")
        if "ativo" in validated_data and bool(validated_data["ativo"]) != ativo_antes:
            if not getattr(getattr(request, "user", None), "is_superuser", False):
                travar_gerencia(instance)
                if gerencia_so_do_superusuario(instance):
                    raise serializers.ValidationError({"ativo": [_ATIVAR_SO_SUPERUSUARIO]})
        gerencia = super().update(instance, validated_data)
        if gerencia.ativo != ativo_antes:
            AuditLog.objects.create(
                usuario=getattr(request, "user", None),
                action=AuditLog.Action.UPDATE,
                model_name="Gerencia",
                details={"gerencia_id": gerencia.pk, "ativo": {"old": ativo_antes, "new": gerencia.ativo}},
            )
        return gerencia

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        """Cada setor tem uma gerência só (D03, D74; lote C, 06/11/2026).

        Gerência ATIVA (estado final = payload + instância) não pode ter o `setor_canonico` (não vazio) nem o
        rótulo de tela (`nome_exibicao` ou, vazio, `nome_setor`; sem diferenciar maiúsculas) de OUTRA gerência
        ativa. O erro vem no campo que o define. Confere ao criar, ao reativar e quando o setor ou o rótulo
        mudam: salvar sem mudá-los não é barrado por dado antigo (a tela reenvia tudo). Sem constraint no
        banco por agora (só depois de medir).
        """
        instance: Any = self.instance

        def final(campo: str, padrao: Any) -> Any:
            return attrs.get(campo, getattr(instance, campo) if instance is not None else padrao)

        if not final("ativo", True):
            return attrs
        novo = instance is None or not instance.ativo
        outras = Gerencia.objects.filter(ativo=True)
        if instance is not None:
            outras = outras.exclude(pk=instance.pk)
        setor = (final("setor_canonico", "") or "").strip()
        conferir_setor = setor and (novo or setor != instance.setor_canonico)
        outra = outras.filter(setor_canonico=setor).first() if conferir_setor else None
        campo = "setor_canonico"
        if outra is None:
            nome_exibicao = (final("nome_exibicao", "") or "").strip()
            rotulo = nome_exibicao or (final("nome_setor", "") or "").strip()
            campo = "nome_exibicao" if nome_exibicao else "nome_setor"
            conferir_rotulo = rotulo and (novo or rotulo.casefold() != instance.rotulo.strip().casefold())
            outra = (
                outras.annotate(_rotulo=Coalesce(NullIf("nome_exibicao", Value("")), "nome_setor"))
                .filter(_rotulo__iexact=rotulo)
                .first()
                if conferir_rotulo
                else None
            )
        if outra is not None:
            raise serializers.ValidationError(
                {campo: f"Já existe a gerência {outra.rotulo} para este setor. Cada setor tem uma gerência só."}
            )
        return attrs

    def _valida_rotulo_reservado(self, campo: str, value: str) -> None:
        """PR 2-b da Integra: o rótulo de tela não imita uma gerência de nome reservado (`PERFIL_PERMITIDO`).

        Uma gerência-isca exibida como "SPE" apareceria ao lado da SPE de verdade na lista de lotação, sem
        ser reservada. Vale sem diferenciar maiúsculas, ao criar e quando o campo muda (dado antigo não trava
        o salvar). A própria gerência reservada pode usar o rótulo do seu nome ("SPE" na gerência SPE).
        """
        instance: Any = self.instance
        rotulo = (value or "").strip().casefold()
        if not rotulo or rotulo not in _NOMES_RESERVADOS:
            return
        if instance is not None and rotulo == (getattr(instance, campo, "") or "").strip().casefold():
            return
        dados: Any = self.initial_data
        nome = dados.get("nome", getattr(instance, "nome", ""))
        if rotulo == str(nome or "").strip().casefold():
            return
        raise serializers.ValidationError(
            f"'{value}' é o nome de uma gerência reservada e não pode ser o rótulo de outra."
        )

    def validate_nome_exibicao(self, value: str) -> str:
        self._valida_rotulo_reservado("nome_exibicao", value)
        return value

    def validate_nome_setor(self, value: str) -> str:
        self._valida_rotulo_reservado("nome_setor", value)
        return value

    def validate_nome(self, value: str) -> str:
        """PR B1 (anti-escalada): `nome` da gerência aprovadora é chave de autorização.

        GERENTE vigente em `GERENCIA_APROVADORA_NOME` aprova solicitações. Renomear g1
        desligaria as aprovações; dar esse nome a outra gerência ligaria o poder de aprovar
        para os GERENTEs dela. Rótulo de tela é `nome_exibicao` (editável; `rotulo`).

        ADR-020 (PR A): gerência com perfil ≠ PADRAO também não muda de `nome` pela tela, porque
        `rbac_diff --auditar` reconhece a gerência pelo `nome` (`PERFIL_PERMITIDO`). `perfil` fica
        fora de `fields`: a API não o lê nem o grava. Os nomes de `PERFIL_PERMITIDO` valem como o da
        aprovadora mesmo com perfil PADRAO (a 0120 não grava perfil): não saem da gerência nem vão
        para outra, senão o perfil gravado pelo nome cairia na gerência errada.
        """
        instance: Any = self.instance
        atual = getattr(instance, "nome", None)
        if atual == GERENCIA_APROVADORA_NOME and value != atual:
            raise serializers.ValidationError(
                "O nome desta gerência não pode ser alterado: ele define quem aprova solicitações."
            )
        com_perfil = instance is not None and (instance.perfil != Gerencia.Perfil.PADRAO or atual in PERFIL_PERMITIDO)
        if com_perfil and value != atual:
            raise serializers.ValidationError(
                "O nome desta gerência não pode ser alterado: ela define permissões de acesso."
            )
        # Sem diferenciar maiúsculas (PR 2-b da Integra): "Spe" ao lado de "SPE" seria uma gerência-isca.
        nome_cf = value.strip().casefold()
        if nome_cf in _NOMES_RESERVADOS and atual != value:
            raise serializers.ValidationError(f"O nome '{value}' é reservado: ele define permissões de acesso.")
        if nome_cf == GERENCIA_APROVADORA_NOME.casefold() and atual != value:
            raise serializers.ValidationError(
                f"O nome '{GERENCIA_APROVADORA_NOME}' é reservado à gerência que aprova solicitações."
            )
        return value

    def validate_setor_canonico(self, value: str) -> str:
        """S3 (auditoria 14/10, C4): `setor_canonico` não pode virar nome de grupo com poder.

        O valor atual sempre passa: a tela reenvia o setor ao salvar, e valores de produção fora da
        lista (ex.: 'SOU DA PAZ', 'DAT') não podem travar o salvar. Valor NOVO só se for vazio,
        de `SETORES_PRODUTO` ou já gravado em alguma gerência, e nunca nome de grupo com capacidade
        funcional (a lotação pela tela derivava esse grupo; `setor_group_for` também o recusa).
        """
        instance: Any = self.instance
        atual = getattr(instance, "setor_canonico", None)
        if value == atual or not value:
            return value
        # PR 10: a Superintendência perdeu as capacidades (0126), mas é setor reservado
        # (`SETORES_RESERVADOS`), que `setor_group_for` também recusa.
        if value in grupos_com_capacidade() or value in SETORES_RESERVADOS:
            raise serializers.ValidationError(
                f"'{value}' é nome de grupo com permissões e não pode ser o setor de uma gerência."
            )
        em_uso = set(Gerencia.objects.exclude(setor_canonico="").values_list("setor_canonico", flat=True))
        if value not in set(SETORES_PRODUTO) | em_uso:
            raise serializers.ValidationError(f"Setor '{value}' desconhecido. Escolha um setor da lista.")
        return value


class TipoEventoOptionSerializer(serializers.ModelSerializer):
    """
    Minimal serializer for TipoEvento (dropdowns/selects).
    """

    class Meta:
        model = TipoEvento
        fields = ["id", "nome"]


class ProdutoSerializer(serializers.ModelSerializer["Produto"]):
    """
    Serializer para modelo Produto.
    """

    projeto_nome = serializers.CharField(source="projeto.nome", read_only=True)

    class Meta:
        model = Produto
        fields = [
            "id",
            "codigo",
            "nome",
            "descricao",
            "projeto",
            "projeto_nome",
            "ativo",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["created_at", "updated_at"]


class ProdutoOptionSerializer(serializers.ModelSerializer["Produto"]):
    """
    Serializer minimalista para dropdowns de Produto.
    """

    class Meta:
        model = Produto
        fields = ["id", "nome", "codigo"]
