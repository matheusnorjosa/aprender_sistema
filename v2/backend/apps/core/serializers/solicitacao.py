"""
AS v2 — Solicitacao Serializers

Serializers para Solicitacao, Participation e EventDetail.
Clausulas Petreas: PA-01 a PA-07.
Type-checked with Pyright (strict mode).
"""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false, reportAttributeAccessIssue=false, reportUntypedBaseClass=false

from __future__ import annotations

from collections import Counter
from typing import Any, cast
from zoneinfo import ZoneInfo

from django.utils import timezone
from rest_framework import exceptions, serializers  # type: ignore[attr-defined]

from drf_spectacular.utils import extend_schema_field

from apps.core.models import AuditLog, Gerencia, Participation, Projeto, Solicitacao, TipoEvento, Usuario
from apps.core.pii import email_sem_cpf, redact_cpf_deep
from apps.core.rbac.helpers import user_has_any_perm
from apps.core.rbac.permissions import IsOwnerOrPrivileged, PodeExcluirSolicitacao
from apps.core.rbac.policies import user_has_policy
from apps.core.serializers.usuario import UserSlimSerializer
from apps.core.services.avaliacao_formador import formadores_avaliaveis_ids, gerencia_pergunta
from apps.core.services.compra_elegibilidade import (
    MSG_PROJETO_EM_ESPERA,
    isento_da_regra_da_compra,
    par_liberado,
    projeto_em_espera,
    solicitacoes_com_par_liberado,
)
from apps.core.services.evento_de_formacao import (
    MSG_NUMERO_DA_FORMACAO,
    eh_evento_de_formacao,
    eh_tipo_de_formacao,
    falta_numero_da_formacao,
    numero_da_formacao,
)
from apps.core.services.evento_sem_projeto import CAPACIDADE as CAPACIDADE_SEM_PROJETO
from apps.core.services.evento_sem_projeto import (
    MSG_GERENCIA_COM_PROJETO,
    MSG_NAO_LEVA_PROJETO,
    MSG_SEM_A_CAPACIDADE_NO_SETOR,
    MSG_SETOR_NAO_MUDA,
    MSG_SO_QUEM_CRIA,
    MSG_TROCA_DE_TIPO,
    eh_tipo_sem_projeto,
    sem_projeto,
    setor_do_evento,
    tipo_exige_projeto,
)
from apps.core.services.solicitacao_approval import DECISAO_IMPEDIDA, decisoes_impedidas_na_lista
from apps.core.services.solicitacao_exclusao import (
    ids_ja_decididas,
    ids_so_reprovadas_antes,
    motivo_que_impede_excluir,
)
from apps.core.services.solicitacao_projetos import (
    MSG_SEGUNDO_SEM_PRIMEIRO,
    MSG_TERCEIRO_SEM_SEGUNDO,
    VAGAS,
    combo_nao_permitido,
    grupo_de_projetos_invalido,
    ids_dos_projetos,
    projetos_do_evento,
    rotulo_dos_projetos,
)
from apps.core.services.solicitacao_publish import (
    atualizacao_pendente,
    cancelar_na_agenda_ligado,
    excluir_marca_cancelado,
    motivo_nao_publicavel,
    publicado_no_google,
)
from apps.core.services.solicitacao_reenvio import (
    MSG_REPROVADA_SEM_EDICAO,
    MSG_REPROVADA_SO_DE_QUEM_CRIOU,
    MSG_REPROVADA_SO_QUEM_CRIOU_TROCA_O_RESPONSAVEL,
    e_de_quem_criou_ou_responde,
    motivo_que_impede_editar,
    reenviadas_com_motivo_anterior,
    reprovadas_por_pessoa,
)
from apps.core.services.solicitacao_scope import EscritaEmSolicitacao, scope_publishable_solicitacoes

_FORTALEZA = ZoneInfo("America/Fortaleza")

# D25: quem pediu não tira o evento do Google; o caminho é quem publica (desde 14/12/2026, o Apoio só no Fluir e
# na Gestão Escolar; o mesmo texto do QUEM_PUBLICA do frontend).
_COMO_TIRAR_DO_GOOGLE = (
    "peça a quem publica (Controle ou DAT; no Fluir e na Gestão Escolar, também o Apoio de Coordenação) que "
    "tire o evento só do Google"
)
_MSG_PASSADO_NO_GOOGLE = (
    "Este evento está no Google Agenda e já terminou: não dá mais para editar, porque o sistema não atualiza evento "
    "passado no Google."
)
_MSG_FIM_NO_PASSADO = "Com esse horário o evento já teria terminado, e o sistema não atualiza evento passado no Google."


def _msg_travado_no_google(o_que: str, sem_projeto_do_tipo: bool) -> str:
    # O evento sem projeto quem tira do Google é quem o publica, a própria criadora (contrato de 17/12/2026).
    como = "tire o evento só do Google em Publicar na agenda" if sem_projeto_do_tipo else _COMO_TIRAR_DO_GOOGLE
    return f"Este evento está no Google Agenda: {o_que}. Para mudar, {como} e depois edite aqui."


class ProjetoDoEventoSerializer(serializers.Serializer):
    """Um projeto do evento (#2036, VIR-17): `projetos` lista todos, na ordem das vagas."""

    id = serializers.IntegerField()
    nome = serializers.CharField()


class ParticipationNestedSerializer(serializers.ModelSerializer):
    """
    Serializer aninhado para Participation (read-only).
    Usado em SolicitacaoSerializer para expor participations.
    """

    usuario = UserSlimSerializer(read_only=True)
    guest_email = serializers.SerializerMethodField()
    email = serializers.SerializerMethodField()

    class Meta:
        model = Participation
        fields = ("usuario", "guest_email", "guest_nome", "email", "role", "ch_horas", "observacao")

    def get_guest_email(self, obj: Participation) -> str | None:
        # S5: o convidado sem conta também pode ter o e-mail de reserva ou um e-mail com CPF.
        return email_sem_cpf(getattr(obj, "guest_email", None))

    def get_email(self, obj: Participation) -> str | None:
        user_email = getattr(getattr(obj, "usuario", None), "email", None)
        # S5: sem o e-mail de reserva `<cpf>@placeholder.local` nem e-mail que leve CPF.
        return email_sem_cpf(user_email or getattr(obj, "guest_email", None))


class SolicitacaoSerializer(serializers.ModelSerializer):
    """
    Serializer for Solicitacao model.
    PA-01: Status sempre começa pendente.

    Inclui campo participations (read-only, aninhado) para expor
    múltiplos participantes com seus papéis.
    """

    participations = ParticipationNestedSerializer(many=True, read_only=True)
    fluxo = serializers.SerializerMethodField()

    # Campos legíveis para exibição (além dos IDs). S5 (auditoria 14/10, C10): sem o login, que é
    # o CPF; o nome sai em `coordenador_nome` e `str(usuario)` (nome ou "Usuario #id").
    coordenador_nome = serializers.SerializerMethodField()
    municipio_nome = serializers.CharField(source="municipio.nome", read_only=True)
    # Evento de até três projetos (#2036, VIR-17): `projeto_nome` é o rótulo "A / B / C" (o nome, com um projeto
    # só) e `projetos` lista todos. `projeto_2` e `projeto_3` são opcionais na escrita (regra do grupo em
    # `validate`); o PATCH sem a chave não mexe na vaga.
    projeto_nome = serializers.SerializerMethodField()
    projeto_2 = serializers.PrimaryKeyRelatedField(queryset=Projeto.objects.all(), required=False, allow_null=True)
    projeto_3 = serializers.PrimaryKeyRelatedField(queryset=Projeto.objects.all(), required=False, allow_null=True)
    projetos = serializers.SerializerMethodField()
    projeto_geral_nome = serializers.CharField(source="projeto.projeto_geral.nome", read_only=True, allow_null=True)
    tipo_evento_nome = serializers.CharField(source="tipo_evento.nome", read_only=True)
    # Eventos sem projeto (17/12/2026): o tipo diz se leva projeto; o evento sem projeto é do setor de quem criou.
    # `gerencia` só se escreve na criação, de tipo sem projeto (uma lotação vale sozinha; várias pedem a escolha) e
    # nunca muda depois. O queryset aceita qualquer id: quem diz o que vale é `setor_do_evento` (`opcoes_de_setor`).
    tipo_evento_exige_projeto = serializers.SerializerMethodField()
    gerencia = serializers.PrimaryKeyRelatedField(
        queryset=Gerencia.objects.all(),
        required=False,
        allow_null=True,
        help_text=(
            "Setor do evento sem projeto, só na criação e só em tipo que não leva projeto: um setor onde a função de "
            "quem cria tem a capacidade `create_solicitation_without_project` (uma opção vale sozinha; várias exigem "
            "a escolha). Nunca muda depois."
        ),
    )
    gerencia_nome = serializers.CharField(source="gerencia.rotulo", read_only=True, allow_null=True)
    sem_projeto = serializers.SerializerMethodField()
    # CON-09: o tipo é de formação (`evento_de_formacao`); a tela de edição exige o Nº da formação com ele.
    tipo_evento_de_formacao = serializers.SerializerMethodField()
    # CON-09: evento de formação sem Nº da formação válido; a Pré-agenda desabilita o Publicar com o motivo.
    falta_numero_da_formacao = serializers.SerializerMethodField()
    # Decisão do dono (05/10/2026): a resposta "pretende avaliar o formador" é lida por outro
    # sistema interno; o nome sai junto para a tela não precisar de outra chamada.
    formador_avaliado_nome = serializers.SerializerMethodField()
    # Para a tela de edição decidir se mostra a pergunta (mesma regra do backend). Só no
    # detalhe de UM evento (null na lista): na lista custaria consultas por linha.
    avaliaveis_ids = serializers.SerializerMethodField()
    projeto_pergunta_avaliar_formador = serializers.SerializerMethodField()
    # PA-02 (PR 10): por que quem lê NÃO decide esta pendente ("propria", "conta_alterada",
    # "editada_pelo_ator"); null quando decide ou não aprova. A tela de Aprovações esconde os botões.
    decisao_impedida = serializers.SerializerMethodField()
    # Quem lê pode tirar este evento do Google (`can_publish_solicitacao`)? Minhas Solicitações só
    # mostra Excluir de evento no Google a quem pode as duas coisas (a exclusão tira de lá também).
    pode_tirar_do_google = serializers.SerializerMethodField()
    # O Publicar de quem lê daria certo agora (eventos sem projeto, 17/12/2026: quem cria publica o próprio)? A mesma
    # guarda de objeto (`_publish_tier`) mais o estado que o Publicar confere. As telas mostram o botão com ele.
    pode_publicar = serializers.SerializerMethodField()
    # CON-08 B: o Excluir desta linha, no Google, marca o título com "(CANCELADO) " em vez de tirá-la de lá
    # (`excluir_marca_cancelado`, a decisão do servidor nos dois estados da chave). Na linha não marcada, só com a
    # chave ligada; na marcada, com a chave ligada ou com o Cancelar confirmado. Falso na linha marcada é a que o
    # Tirar só do Google aceita. As telas usam ele para os textos do Excluir e para o "Cancelar evento".
    exclui_marcando_cancelado = serializers.SerializerMethodField()
    # A chave `CON08_CANCELAR_NA_AGENDA` (igual em toda linha): só com ela o servidor aceita o Cancelar evento e o
    # refazer da linha "Erro ao cancelar". Publicar na agenda também a usa no texto do topo.
    cancelar_na_agenda_ligado = serializers.SerializerMethodField()
    # Quem lê pode excluir esta linha? A regra do DELETE: quem (`PodeExcluirSolicitacao`, com a Apoio no
    # evento de outra pessoa que está no Google) e as recusas que se sabem sem o Google
    # (`motivo_que_impede_excluir`). Publicar na agenda só mostra Excluir com ele.
    pode_excluir = serializers.SerializerMethodField()
    # Por que esta linha não se exclui, quando a recusa se sabe sem o Google (`motivo_que_impede_excluir`,
    # texto fixo, sem dado pessoal); null quando não há recusa. Minhas Solicitações mostra o motivo.
    motivo_de_nao_excluir = serializers.SerializerMethodField()
    # O par (município, projeto) não tem compra que o libere (`compra_elegibilidade`); a tela de
    # Aprovações marca a linha "Sem compra" (pedido do dono, 03/11/2026). Uma consulta para a página.
    sem_compra = serializers.SerializerMethodField()
    # RD-01 (07/12/2026): os choques de horário confirmados neste evento, com o nome de quem confirmou (a fila
    # de aprovações mostra). Campo calculado, então só leitura; a impressão gravada não sai.
    alertas_confirmados = serializers.SerializerMethodField()
    # Edição de evento no Google que ainda não foi enviada para lá (11/12/2026): quem publica usa Atualizar no
    # Google. A regra é `atualizacao_pendente` (a mesma do filtro `?atualizacao_pendente=true`).
    atualizacao_pendente = serializers.SerializerMethodField()
    # Reprovada por decisão de pessoa (17/12/2026): o motivo de quem reprovou (último AuditLog REJECT; dado de gestão,
    # lido por quem enxerga o evento) e se QUEM LÊ pode corrigi-la e reenviá-la (quem criou ou é o responsável).
    motivo_reprovacao = serializers.SerializerMethodField()
    pode_reenviar = serializers.SerializerMethodField()
    # Pendente reenviada (decisão do Projeto, 17/12/2026): quem decide de novo vê a marca e o ÚLTIMO motivo da reprovação
    # anterior (sem CPF). Só acrescentados: `motivo_reprovacao` segue sendo só da reprovada. Mesma visão do evento.
    reenviada = serializers.SerializerMethodField()
    motivo_reprovacao_anterior = serializers.SerializerMethodField()

    class Meta:
        model = Solicitacao
        fields = [
            "id",
            "usuario",
            "municipio",
            "municipio_nome",
            "projeto",
            "projeto_nome",
            "projeto_2",
            "projeto_3",
            "projetos",
            "projeto_geral_nome",
            "tipo_evento",
            "tipo_evento_nome",
            "tipo_evento_exige_projeto",
            "gerencia",
            "gerencia_nome",
            "sem_projeto",
            "tipo_evento_de_formacao",
            "falta_numero_da_formacao",
            "tipo",
            "encontro",
            "segmento",
            "segmento_norm",
            "segmento_norm_confianca",
            "coordenador_acompanha",
            "coordenador",
            "coordenador_nome",
            "pretende_avaliar_formador",
            "formador_avaliado",
            "formador_avaliado_nome",
            "avaliaveis_ids",
            "projeto_pergunta_avaliar_formador",
            "decisao_impedida",
            "pode_tirar_do_google",
            "pode_publicar",
            "exclui_marcando_cancelado",
            "cancelar_na_agenda_ligado",
            "pode_excluir",
            "motivo_de_nao_excluir",
            "sem_compra",
            "alertas_confirmados",
            "motivo_reprovacao",
            "pode_reenviar",
            "reenviada",
            "motivo_reprovacao_anterior",
            "inicio",
            "fim",
            "status",
            "observacoes",
            "local",
            # PR19: Modalidade online/presencial (gera Meet apenas quando online)
            "is_online",
            "external_event_id",
            "created_at",
            "updated_at",
            "participations",
            "fluxo",
            # PR14: Campos GCal para rastreamento de sincronização
            "gcal_status",
            "gcal_last_sync_at",
            "gcal_last_error",
            "atualizacao_pendente",
            # Virada (16/10/2026): no Google pela planilha e não adotado → a tela não oferece Publicar.
            "publicado_fora_do_sistema",
            # CON-08: cancelado na agenda ("(CANCELADO) " no título do Google) → a tela não publica nem tira.
            "cancelado_na_agenda",
            # VIR-17 D: histórico (dado até HISTORICO_ATE, não confiável); marcado pelo roteiro de produção.
            "historico_marcado",
            "historico_marcado_em",
            "historico_marcado_motivo",
            # gcal_payload_hash removed: internal implementation detail
            # PR19/RF06: Google Meet link
            "meet_link",
        ]
        read_only_fields = [
            "id",
            "usuario",
            "status",
            "external_event_id",
            "created_at",
            "updated_at",
            # #1896: segmento_norm/confianca vêm do de-para do import (sem entrada-direta) → read-only
            "segmento_norm",
            "segmento_norm_confianca",
            # PR14: Campos GCal são gerenciados pelo sistema
            "gcal_status",
            "gcal_last_sync_at",
            "gcal_last_error",
            "publicado_fora_do_sistema",
            "cancelado_na_agenda",
            "historico_marcado",
            "historico_marcado_em",
            "historico_marcado_motivo",
            # gcal_payload_hash removed: internal implementation detail
            # PR19/RF06: Google Meet link (gerado automaticamente)
            "meet_link",
        ]
        # Projeto obrigatório na escrita (revisão do #2149): sem ele o evento nascia pendente e pulava
        # a regra da compra e o escopo de gerência do projeto. O FK segue `null=True` por causa do dado
        # legado e dos importadores, que gravam pelo ORM. PATCH sem a chave não é afetado. Só o tipo que não leva
        # projeto (17/12/2026) o dispensa: `to_internal_value` relaxa o campo para ele, e o esquema gerado
        # (OpenAPI) mostra `required` porque o relaxamento é de execução; o `help_text` diz a exceção.
        # Município idem, para todos (isentos inclusive): sem ele a Regra 4 não tinha par para conferir.
        extra_kwargs = {
            "projeto": {
                "required": True,
                "allow_null": False,
                "help_text": (
                    "Obrigatório quando o tipo de evento leva projeto (`exige_projeto`). No tipo que não leva "
                    "(evento sem projeto) não vai: ausente ou null; com valor, 400."
                ),
                "error_messages": {
                    "required": "Informe o projeto do evento.",
                    "null": "Informe o projeto do evento.",
                },
            },
            "municipio": {
                "required": True,
                "allow_null": False,
                "error_messages": {
                    "required": "Informe o município do evento.",
                    "null": "Informe o município do evento.",
                },
            },
        }

    def _tipo_do_payload(self, data: Any) -> TipoEvento | None:
        """O tipo de evento que a escrita vai gravar: o do payload ou, sem ele (PATCH), o do evento. None quando não dá
        para dizer (sem tipo, id inválido ou inexistente): o erro do campo `tipo_evento` fala por si."""
        instance = self.instance if isinstance(self.instance, Solicitacao) else None
        bruto = data.get("tipo_evento") if hasattr(data, "get") else None
        if bruto in (None, ""):
            return instance.tipo_evento if instance is not None else None  # type: ignore[no-any-return]
        try:
            return TipoEvento.objects.filter(pk=int(bruto)).first()
        except (TypeError, ValueError):
            return None

    def to_internal_value(self, data: Any) -> Any:
        """Tipo que não leva projeto (eventos sem projeto, 17/12/2026): o projeto deixa de ser obrigatório no campo.

        Decidido aqui, e não no `validate`, para o evento COM projeto seguir com os erros de campo de sempre (projeto
        e município faltando voltam juntos): só o tipo sem projeto relaxa `required`/`allow_null`. Na criação, ainda
        antes de olhar os outros campos, quem não tem a capacidade do tipo recebe 403: a de sempre (`create_solicitation`)
        para o tipo que leva projeto e `create_solicitation_without_project` para o que não leva.
        """
        tipo = self._tipo_do_payload(data)
        sem_projeto_do_tipo = eh_tipo_sem_projeto(tipo)
        if sem_projeto_do_tipo:
            self.fields["projeto"].required = False
            self.fields["projeto"].allow_null = True
        request = cast(Any, self.context.get("request"))
        if self.instance is None and tipo is not None and request is not None:
            precisa = CAPACIDADE_SEM_PROJETO if sem_projeto_do_tipo else "create_solicitation"
            if not user_has_any_perm(getattr(request, "user", None), precisa):
                raise exceptions.PermissionDenied(
                    "Você não pode criar evento sem projeto."
                    if sem_projeto_do_tipo
                    else "Você não pode criar evento deste tipo."
                )
        return super().to_internal_value(data)

    def get_tipo_evento_exige_projeto(self, obj: Solicitacao) -> bool:
        return tipo_exige_projeto(obj.tipo_evento)

    def get_sem_projeto(self, obj: Solicitacao) -> bool:
        return sem_projeto(obj)

    def get_fluxo(self, obj: Solicitacao) -> str:
        """Retorna fluxo do projeto (SUPER ou NAO_SUPER), fallback para NAO_SUPER."""
        if obj.projeto:
            return obj.projeto.fluxo
        return "NAO_SUPER"  # PR15: Fallback para solicitações sem projeto

    def get_coordenador_nome(self, obj: Solicitacao) -> str | None:
        """
        Retorna nome completo do coordenador (first_name + last_name).
        Prioriza: coordenador field -> usuario (fallback para ETL imports).
        """
        user = cast("Usuario | None", obj.coordenador or obj.usuario)
        return str(user) if user else None

    def get_formador_avaliado_nome(self, obj: Solicitacao) -> str | None:
        user = obj.formador_avaliado
        if user is None:
            return None
        return str(user)

    def _um_evento(self) -> bool:
        """True fora de listagem (detalhe, criar, editar): os campos de apoio à tela só saem aqui."""
        view = cast(object, self.context.get("view"))
        parent: object = getattr(self, "parent", None)
        return getattr(view, "action", None) != "list" and not isinstance(parent, serializers.ListSerializer)

    def get_avaliaveis_ids(self, obj: Solicitacao) -> list[int] | None:
        return sorted(formadores_avaliaveis_ids(obj)) if self._um_evento() else None

    def get_projeto_nome(self, obj: Solicitacao) -> str | None:
        return rotulo_dos_projetos(obj)

    @extend_schema_field(ProjetoDoEventoSerializer(many=True))
    def get_projetos(self, obj: Solicitacao) -> list[dict[str, Any]]:
        return [{"id": p.pk, "nome": p.nome} for p in projetos_do_evento(obj)]

    def get_projeto_pergunta_avaliar_formador(self, obj: Solicitacao) -> bool | None:
        return gerencia_pergunta(obj) if self._um_evento() else None

    def get_decisao_impedida(self, obj: Solicitacao) -> str | None:
        """Impedimento de decisão de quem lê (PA-02), calculado uma vez para a página inteira.

        Só para quem aprova e não é superusuário, e só em pendente. A lista calcula todos os ids da
        página de uma vez (`decisoes_impedidas_na_lista`: a segregação e, para a aprovadora por vínculo,
        o que está fora do escopo dela; número de consultas constante), guardados no contexto.
        """
        if obj.status != Solicitacao.Status.PENDENTE:
            return None
        request: Any = self.context.get("request")
        user: Any = getattr(request, "user", None)
        if user is None or getattr(user, "is_superuser", False):
            return None
        calculados: dict[int, str | None] | None = cast(Any, self.context.get("_decisao_impedida"))
        if calculados is None or obj.pk not in calculados:
            calculados = calculados or {}
            ids = self._ids_da_pagina(obj)
            impedidos: dict[int, str] = {}
            if user_has_policy(user, "access_solicitation_approvals"):
                impedidos = decisoes_impedidas_na_lista(user, Solicitacao.objects.filter(id__in=ids))
            calculados.update({sol_id: DECISAO_IMPEDIDA.get(impedidos.get(sol_id, "")) for sol_id in ids})
            self.context["_decisao_impedida"] = calculados
        return calculados[obj.pk]

    def _ids_da_pagina(self, obj: Solicitacao) -> set[int]:
        """Ids da página que está sendo serializada (só `obj` fora de listagem)."""
        return {int(o.pk) for o in self._pagina(obj)}

    def _pagina(self, obj: Solicitacao) -> list[Solicitacao]:
        """Solicitações da página que está sendo serializada, com `obj` (só ele fora de listagem)."""
        parent: object = getattr(self, "parent", None)
        pagina: Any = getattr(parent, "instance", None) if isinstance(parent, serializers.ListSerializer) else None
        objs: list[Solicitacao] = list(pagina) if pagina is not None else []
        if all(o.pk != obj.pk for o in objs):
            objs.append(obj)
        return objs

    def get_pode_tirar_do_google(self, obj: Solicitacao) -> bool:
        """`can_publish_solicitacao` de quem lê, para a página inteira numa consulta só.

        Lê a mesma regra da guarda de objeto (`scope_publishable_solicitacoes`, que usa o mesmo
        `_publish_tier`): o escopo de publicação sai uma vez por request, guardado no contexto.
        """
        calculados: dict[int, bool] | None = cast(Any, self.context.get("_pode_tirar_do_google"))
        if calculados is None or obj.pk not in calculados:
            calculados = calculados or {}
            request: Any = self.context.get("request")
            ids = self._ids_da_pagina(obj)
            ids_publicaveis: Any = scope_publishable_solicitacoes(
                Solicitacao.objects.filter(id__in=ids), getattr(request, "user", None)
            ).values_list("id", flat=True)
            publicaveis: set[int] = set(ids_publicaveis)
            calculados.update({sol_id: sol_id in publicaveis for sol_id in ids})
            self.context["_pode_tirar_do_google"] = calculados
        return calculados[obj.pk]

    def get_pode_publicar(self, obj: Solicitacao) -> bool:
        """O que `publish_to_gcal` confere antes de enfileirar (guarda de objeto, aprovado, `motivo_nao_publicavel`),
        sem a conexão da conta Google, que é do `/integrations/google/status/`."""
        return (
            obj.status == Solicitacao.Status.APROVADO
            and motivo_nao_publicavel(obj) is None
            and self.get_pode_tirar_do_google(obj)  # o mesmo `_publish_tier`, calculado uma vez para a página
        )

    def get_pode_excluir(self, obj: Solicitacao) -> bool:
        """O DELETE de quem lê daria certo (salvo o Google recusar)? Para a página inteira de uma vez.

        Mesma regra do `destroy`: `PodeExcluirSolicitacao.permite` com uma `EscritaEmSolicitacao` só (os
        fatos de quem lê saem uma vez) e `motivo_que_impede_excluir`, com a aprovação da página numa
        consulta (`ids_ja_decididas`) e o `pode_tirar_do_google` já calculado.
        """
        calculados: dict[int, bool] | None = cast(Any, self.context.get("_pode_excluir"))
        if calculados is None or obj.pk not in calculados:
            calculados = calculados or {}
            request: Any = self.context.get("request")
            user: Any = getattr(request, "user", None)
            pagina = self._pagina(obj)
            motivos: dict[int, str | None] = cast(Any, self.context.setdefault("_motivo_de_nao_excluir", {}))
            if user is None or not getattr(user, "is_authenticated", False):
                calculados.update({o.pk: False for o in pagina})
                motivos.update({o.pk: None for o in pagina})
            else:
                permissao = PodeExcluirSolicitacao()
                escrita = EscritaEmSolicitacao(user)
                decididas = ids_ja_decididas(o.pk for o in pagina)
                so_reprovadas = ids_so_reprovadas_antes(
                    [o.pk for o in pagina if o.pk in decididas and o.status == Solicitacao.Status.PENDENTE]
                )
                for o in pagina:
                    motivo = motivo_que_impede_excluir(
                        o,
                        ja_decidida=o.pk in decididas,
                        pode_tirar_do_google=self.get_pode_tirar_do_google(o),
                        so_reprovada_antes=o.pk in so_reprovadas,
                    )
                    calculados[o.pk] = motivo is None and permissao.permite(user, o, escrita)
                    motivos[o.pk] = motivo
            self.context["_pode_excluir"] = calculados
        return calculados[obj.pk]

    def get_motivo_de_nao_excluir(self, obj: Solicitacao) -> str | None:
        """Calculado junto com `pode_excluir`, para a página inteira."""
        self.get_pode_excluir(obj)
        return cast(dict[int, str | None], self.context["_motivo_de_nao_excluir"])[obj.pk]

    def get_alertas_confirmados(self, obj: Solicitacao) -> list[dict[str, Any]]:
        """Uma consulta de nomes para a página inteira, e nenhuma quando não há confirmação."""
        if not obj.alertas_confirmados:
            return []
        nomes: dict[int, str] | None = cast(Any, self.context.get("_quem_confirmou"))
        if nomes is None:
            ids = {
                e.get("por")
                for o in self._pagina(obj)
                for e in cast("list[dict[str, Any]]", o.alertas_confirmados or [])
            }
            nomes = {u.pk: str(u) for u in Usuario.objects.filter(pk__in=[i for i in ids if i is not None])}
            self.context["_quem_confirmou"] = nomes
        return [
            {
                "usuario_id": e.get("usuario_id"),
                "outro_id": e.get("outro_id"),
                "caso": e.get("caso"),
                "por": e.get("por"),
                "por_nome": nomes.get(e.get("por") or 0),
                "em": e.get("em"),
            }
            for e in cast("list[dict[str, Any]]", obj.alertas_confirmados)
        ]

    def get_sem_compra(self, obj: Solicitacao) -> bool:
        """O evento foi para aprovação por falta de compra (pela última marca) ou, sem marca, o par de hoje.

        A marca é o último `AuditLog` `CREATE`/`UPDATE` com `details.sem_compra` (true ou false: a criação e
        toda edição que muda o par a gravam). A compra que entra antes da decisão não apaga a explicação da
        fila, e a edição para um par com compra a apaga. Sem marca (evento antigo), vale o par de hoje
        (`solicitacoes_com_par_liberado`; sem município ou sem projeto não há par). Duas consultas por página.
        """
        calculados: dict[int, bool] | None = cast(Any, self.context.get("_sem_compra"))
        if calculados is None or obj.pk not in calculados:
            calculados = calculados or {}
            pagina = self._pagina(obj)
            com_par = {o.pk for o in pagina if o.municipio_id is not None and o.projeto_id is not None}
            liberados: set[int] = set(
                solicitacoes_com_par_liberado(Solicitacao.objects.filter(pk__in=com_par)).values_list("pk", flat=True)
            )
            marcas: dict[int, bool] = {}
            for sol_id, marca in (
                AuditLog.objects.filter(
                    model_name="Solicitacao",
                    action__in=(AuditLog.Action.CREATE, AuditLog.Action.UPDATE),
                    details__solicitacao_id__in=[o.pk for o in pagina],
                    details__has_key="sem_compra",
                )
                .order_by("created_at", "pk")
                .values_list("details__solicitacao_id", "details__sem_compra")
            ):
                marcas[int(sol_id)] = marca is True  # a última vence
            calculados.update({o.pk: marcas.get(o.pk, o.pk in com_par and o.pk not in liberados) for o in pagina})
            self.context["_sem_compra"] = calculados
        return calculados[obj.pk]

    def get_atualizacao_pendente(self, obj: Solicitacao) -> bool:
        return atualizacao_pendente(obj)

    def _reprovadas_por_pessoa(self, obj: Solicitacao) -> dict[int, str]:
        """{id: motivo} das reprovadas por decisão de pessoa da página inteira (`reprovadas_por_pessoa`)."""
        calculadas: dict[int, str] | None = cast(Any, self.context.get("_reprovadas_por_pessoa"))
        if calculadas is None:
            calculadas = reprovadas_por_pessoa(
                o.pk for o in self._pagina(obj) if o.status == Solicitacao.Status.REPROVADO
            )
            self.context["_reprovadas_por_pessoa"] = calculadas
        return calculadas

    def get_motivo_reprovacao(self, obj: Solicitacao) -> str | None:
        return self._reprovadas_por_pessoa(obj).get(obj.pk) or None

    def _reenviadas(self, obj: Solicitacao) -> dict[int, str]:
        """{id: motivo anterior} das pendentes reenviadas da página inteira (`reenviadas_com_motivo_anterior`)."""
        calculadas: dict[int, str] | None = cast(Any, self.context.get("_reenviadas"))
        if calculadas is None:
            calculadas = reenviadas_com_motivo_anterior(
                o.pk for o in self._pagina(obj) if o.status == Solicitacao.Status.PENDENTE
            )
            self.context["_reenviadas"] = calculadas
        return calculadas

    def get_reenviada(self, obj: Solicitacao) -> bool:
        return obj.status == Solicitacao.Status.PENDENTE and obj.pk in self._reenviadas(obj)

    def get_motivo_reprovacao_anterior(self, obj: Solicitacao) -> str | None:
        return self._reenviadas(obj).get(obj.pk) or None

    def get_pode_reenviar(self, obj: Solicitacao) -> bool:
        """O PATCH e o `reenviar` de quem lê dariam certo: reprovada por pessoa, sem trava do Google, e quem lê criou o
        evento ou é o responsável (a gerência só decide, PA-02) e pode editá-lo (`IsOwnerOrPrivileged`)."""
        request: Any = self.context.get("request")
        user: Any = getattr(request, "user", None)
        if (
            user is None
            or not getattr(user, "is_authenticated", False)
            or obj.pk not in self._reprovadas_por_pessoa(obj)
            or motivo_que_impede_editar(obj) is not None
            or not e_de_quem_criou_ou_responde(user, obj)
        ):
            return False
        return IsOwnerOrPrivileged().permite(user, obj, EscritaEmSolicitacao(user))

    def get_exclui_marcando_cancelado(self, obj: Solicitacao) -> bool:
        return excluir_marca_cancelado(obj)

    def get_cancelar_na_agenda_ligado(self, obj: Solicitacao) -> bool:
        return cancelar_na_agenda_ligado()

    def get_tipo_evento_de_formacao(self, obj: Solicitacao) -> bool:
        return eh_evento_de_formacao(obj)

    def get_falta_numero_da_formacao(self, obj: Solicitacao) -> bool:
        return falta_numero_da_formacao(obj)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        """
        Validações para criação e edição de solicitações.

        Regras:
        1. Permite PATCH parcial: se apenas um dos campos vier no payload,
           usa o valor atual da instância para validar o intervalo.
        2. Bloqueia a edição durante a sincronização (PENDING), a do evento que está no Google pela planilha
           (`publicado_fora_do_sistema`) e a do cancelado na agenda (`cancelado_na_agenda`, CON-08; nem em
           ERROR). O publicado pelo sistema se edita, com limites (`_conferir_edicao_no_google`).
        3. Bloqueia edição de solicitações reprovadas, salvo as reprovadas por decisão de pessoa, que quem criou
           (ou é o responsável) corrige e reenvia. Nelas valem as travas do reenvio (`motivo_que_impede_editar`),
           inclusive a do publicado no Google.
        4. Confere a compra que libera o par município+projeto (regra única em
           `services/compra_elegibilidade`) na criação e quando o VALOR de município ou de
           projeto muda na edição. Par sem compra não é mais recusado (pedido do dono, 03/11/2026):
           fica marcado em `self.par_sem_compra`, e a view manda o evento para aprovação. O projeto
           "em espera" (sem compra em município nenhum) segue sem receber evento: 400 em `projeto`. Isentos
           (superuser e a capacidade de isenção) não são conferidos nem marcados. Para quem não é
           isento, município vazio não pula a regra: o campo é obrigatório na escrita (Meta) e o
           evento antigo sem município não troca de projeto sem informar o município.
        5. Na criação, `coordenador_acompanha` é obrigatório (decisão do dono, 05/10/2026):
           o padrão do model (False) esconderia a falta da resposta. Null o campo já recusa.
        6. Evento de mais de um projeto (#2036, VIR-17 F: no máximo dois, só nos combos): a regra do grupo e a do
           combo (`_conferir_projetos`) e, na Regra 4, o
           conjunto dos projetos no lugar do projeto (todos cobertos; o 2º ou o 3º "em espera" dá 400 na vaga dele).
        7. Nº da formação (CON-09): `_conferir_numero_da_formacao`.
        8. Evento sem projeto (17/12/2026): `_conferir_evento_sem_projeto`. O tipo diz se leva projeto; o tipo que não
           leva é do setor de quem cria, tem só quem criou e já nasce aprovado (a view decide o status).
        """
        instance = getattr(self, "instance", None)

        # Regra 2: o que não se edita por causa do Google Agenda.
        if instance is not None:
            # Evento no Google pela planilha (carga da virada): o sistema não tem o id dele, então
            # mudar aqui não muda a agenda (decisão do dono, 19/10/2026).
            if getattr(instance, "publicado_fora_do_sistema", False):
                raise serializers.ValidationError(
                    {
                        "non_field_errors": [
                            "Este evento está no Google Agenda pela planilha e o sistema não o adotou: mudar aqui não "
                            "muda a agenda. Ajuste no Google, ou peça a adoção."
                        ]
                    }
                )
            # CON-08: cancelado na agenda não se edita, nem em ERROR: o evento fica no Google como cancelado.
            if getattr(instance, "cancelado_na_agenda", False):
                raise serializers.ValidationError(
                    {"non_field_errors": ["Este evento foi cancelado na agenda: não se edita nem se publica de novo."]}
                )
            # M10-03 (#1625): PENDING = task Celery de publish/resync/cancel já
            # enfileirada. Editar nessa janela faz a task publicar o conteúdo
            # corrente em vez do snapshot aprovado (TOCTOU / drift).
            if getattr(instance, "gcal_status", None) == "PENDING":
                raise serializers.ValidationError(
                    {
                        "non_field_errors": [
                            "Não é possível editar enquanto a sincronização com o Google Calendar está "
                            "em andamento. Aguarde a conclusão da publicação."
                        ]
                    }
                )

            # Regra 3: a reprovada POR DECISÃO DE PESSOA se corrige (17/12/2026), só por quem criou ou é o
            # responsável, e se reenvia por `reenviar`; a reprovada pela cópia do Google ou pela planilha não se edita.
            # Nela valem as travas do reenvio (`motivo_que_impede_editar`), inclusive a do publicado no Google: o
            # `reenviar` a recusaria depois de a correção já estar gravada.
            if getattr(instance, "status", None) == "reprovado":
                trava = motivo_que_impede_editar(instance)
                if trava is not None:
                    raise serializers.ValidationError({"non_field_errors": [trava]})
                if instance.pk not in reprovadas_por_pessoa([instance.pk]):
                    raise serializers.ValidationError({"non_field_errors": [MSG_REPROVADA_SEM_EDICAO]})
                request = cast(Any, self.context.get("request"))
                user = cast(Any, getattr(request, "user", None))
                if not e_de_quem_criou_ou_responde(user, instance):
                    raise serializers.ValidationError({"non_field_errors": [MSG_REPROVADA_SO_DE_QUEM_CRIOU]})
                # O reenvio relê o responsável: quem só responde e o troca grava a edição e toma 403 no reenvio.
                if (
                    "coordenador" in attrs
                    and getattr(attrs["coordenador"], "pk", None) != instance.coordenador_id
                    and not (user.is_superuser or user.pk == instance.usuario_id)
                ):
                    raise serializers.ValidationError(
                        {"coordenador": [MSG_REPROVADA_SO_QUEM_CRIOU_TROCA_O_RESPONSAVEL]}
                    )

        # Regra 8: antes da regra do projeto, para o erro do tipo sem projeto ser o dele, e antes da trava do Google,
        # que mandaria tirar do Google para fazer uma troca que esta regra recusa de qualquer jeito.
        sem_projeto_do_tipo = self._conferir_evento_sem_projeto(attrs, instance)

        if instance is not None and publicado_no_google(instance):
            self._conferir_edicao_no_google(attrs, instance)

        # Regra 4: Elegibilidade de compra por município+projeto.
        # Aplica na criação e quando o VALOR de município ou de projeto muda num
        # update. (#1738: a checagem era create-only, então um PATCH trocando o par
        # para um sem compra contornava a regra.) Compara valor, não presença da
        # chave: a tela de edição manda os dois campos em todo salvamento, e salvar
        # com o mesmo par não é reatribuição — preserva a edição de solicitações
        # antigas cujo par não tem compra. A regra (DATCompra, coleção, nome geral) e a isenção
        # (superuser ou capacidade) moram em `compra_elegibilidade`. Sem compra não recusa: marca
        # (`par_sem_compra`) para a view mandar o evento para aprovação (pedido do dono, 03/11/2026).
        projeto, projeto_2, projeto_3 = self._conferir_projetos(attrs, instance)
        self.par_sem_compra = False
        self.par_conferido = False  # o par foi conferido (quem não é isento, par novo): a view grava a marca
        request = cast(Any, self.context.get("request"))
        user = getattr(request, "user", None)
        if not isento_da_regra_da_compra(user):
            municipio = attrs.get("municipio", getattr(instance, "municipio", None))
            # Evento de até três projetos (#2036, VIR-17): o par muda quando muda o CONJUNTO de projetos (trocar a
            # ordem das vagas não é reatribuir), e o evento só sai sem a marca com todos cobertos (a leitura da
            # lista, `solicitacoes_com_par_liberado`, diz o mesmo; decisão do dono de 08/11/2026).
            projetos = [p for p in (projeto, projeto_2, projeto_3) if p is not None]
            reatribui_par = (
                instance is None
                or getattr(municipio, "pk", None) != instance.municipio_id
                or frozenset(p.pk for p in projetos) != ids_dos_projetos(instance)
            )
            if reatribui_par and projeto is not None:
                # Evento antigo sem município (gravado pelo ORM) num PATCH que só troca o projeto:
                # sem o par não há o que conferir, então não pula a regra.
                if municipio is None:
                    raise serializers.ValidationError({"municipio": "Informe o município do evento."})
                for campo, p in zip(VAGAS, (projeto, projeto_2, projeto_3)):
                    if p is not None and projeto_em_espera(p):
                        raise serializers.ValidationError({campo: MSG_PROJETO_EM_ESPERA})
                self.par_sem_compra = not all(par_liberado(municipio.pk, p) for p in projetos)
                self.par_conferido = True

        # Regra 1: Validação de intervalo (fim > inicio)
        inicio = attrs.get("inicio", getattr(instance, "inicio", None))
        fim = attrs.get("fim", getattr(instance, "fim", None))

        # só valida se os dois forem conhecidos
        if inicio is not None and fim is not None:
            if fim <= inicio:
                raise serializers.ValidationError({"fim": "O fim do evento deve ser posterior ao início."})

        # Regra 5 (o evento sem projeto tem sempre o responsável acompanhando: `_conferir_evento_sem_projeto`)
        if (
            instance is None
            and not sem_projeto_do_tipo
            and "coordenador_acompanha" not in getattr(self, "initial_data", {})
        ):
            raise serializers.ValidationError(
                {"coordenador_acompanha": ["Informe se o coordenador responsável vai acompanhar o evento."]}
            )

        # Regra 7
        self._conferir_numero_da_formacao(attrs, instance, fim)

        return super().validate(attrs)

    def _conferir_edicao_no_google(self, attrs: dict[str, Any], instance: Solicitacao) -> None:
        """Evento que está no Google Agenda (`publicado_no_google`; decisão do dono, 11/12/2026).

        O que já terminou não se edita, nem se leva o fim para o passado: o reenvio recusa evento passado, e a
        mudança nunca chegaria lá. A data (em Fortaleza), o município, os projetos, o tipo e a modalidade não
        mudam, com erro no campo. Compara VALOR, porque a tela de edição manda todos os campos em todo
        salvamento; trocar a ordem das vagas de projeto não é mudar.
        """
        agora = timezone.now()
        if instance.fim < agora:
            raise serializers.ValidationError({"non_field_errors": [_MSG_PASSADO_NO_GOOGLE]})
        if attrs.get("fim", instance.fim) < agora:
            raise serializers.ValidationError({"fim": [_MSG_FIM_NO_PASSADO]})

        travados: dict[str, str] = {}
        for campo in ("inicio", "fim"):
            gravado = getattr(instance, campo).astimezone(_FORTALEZA).date()
            if campo in attrs and attrs[campo].astimezone(_FORTALEZA).date() != gravado:
                travados[campo] = "a data não muda (o horário, no mesmo dia, pode mudar)"
        if "municipio" in attrs and attrs["municipio"].pk != instance.municipio_id:
            travados["municipio"] = "o município não muda"
        if "tipo_evento" in attrs and attrs["tipo_evento"].pk != instance.tipo_evento_id:
            travados["tipo_evento"] = "o tipo de evento não muda"
        if "is_online" in attrs and attrs["is_online"] != instance.is_online:
            travados["is_online"] = "a modalidade (online ou presencial) não muda"
        gravados = {vaga: getattr(instance, f"{vaga}_id") for vaga in VAGAS}
        novos = {
            vaga: getattr(attrs[vaga], "pk", None) if vaga in attrs else gravado for vaga, gravado in gravados.items()
        }
        if Counter(novos.values()) != Counter(gravados.values()):
            travados.update({vaga: "o projeto não muda" for vaga in VAGAS if novos[vaga] != gravados[vaga]})

        if travados:
            raise serializers.ValidationError(
                {
                    campo: [_msg_travado_no_google(o_que, eh_tipo_sem_projeto(instance.tipo_evento))]
                    for campo, o_que in travados.items()
                }
            )

    def _conferir_evento_sem_projeto(self, attrs: dict[str, Any], instance: Any) -> bool:
        """Eventos sem projeto (contrato de 17/12/2026): a Regra 8. Devolve se o tipo final do evento não leva projeto.

        - A fronteira não se cruza na edição: nem de tipo que leva projeto para o que não leva, nem o contrário.
        - Tipo que não leva projeto (`eh_tipo_sem_projeto`; o de formação leva sempre, qualquer que seja a flag): sem
          `projeto`, `projeto_2` e `projeto_3` (null vale como ausente); na criação o setor sai de `setor_do_evento` (uma
          lotação com a capacidade vale sozinha, várias pedem a escolha, fora da lista é 400 e vínculo sem a capacidade
          naquele setor é 403) e o responsável é quem cria, acompanhando.
          O setor não muda depois.
        - Tipo que leva projeto: o setor é o do projeto, então `gerencia` não vem.
        """
        tipo = attrs.get("tipo_evento", getattr(instance, "tipo_evento", None))
        if tipo is None:
            return False  # o erro do campo `tipo_evento` já saiu
        if instance is not None and tipo_exige_projeto(tipo) != tipo_exige_projeto(instance.tipo_evento):
            raise serializers.ValidationError({"tipo_evento": [MSG_TROCA_DE_TIPO]})
        if tipo_exige_projeto(tipo):
            if attrs.get("gerencia") is not None:
                raise serializers.ValidationError({"gerencia": [MSG_GERENCIA_COM_PROJETO]})
            attrs.pop("gerencia", None)
            return False
        erros = {vaga: [MSG_NAO_LEVA_PROJETO] for vaga in VAGAS if attrs.get(vaga) is not None}
        if erros:
            raise serializers.ValidationError(erros)
        user = getattr(cast(Any, self.context.get("request")), "user", None)
        responsavel = (instance.coordenador or instance.usuario) if instance is not None else user
        outro = attrs.get("coordenador")
        if outro is not None and outro != responsavel:
            raise serializers.ValidationError({"coordenador": [MSG_SO_QUEM_CRIA]})
        if instance is None:
            setor, erro = setor_do_evento(user, attrs.get("gerencia"))
            if erro == MSG_SEM_A_CAPACIDADE_NO_SETOR:
                raise exceptions.PermissionDenied(erro)  # 403 também no lote: nada é criado
            if erro is not None:
                raise serializers.ValidationError({"gerencia": [erro]})
            attrs["gerencia"] = setor
        else:
            if attrs.get("gerencia") not in (None, instance.gerencia):
                raise serializers.ValidationError({"gerencia": [MSG_SETOR_NAO_MUDA]})
            attrs.pop("gerencia", None)
        attrs["coordenador_acompanha"] = True
        return True

    def _conferir_numero_da_formacao(self, attrs: dict[str, Any], instance: Any, fim: Any) -> None:
        """CON-09 (plano aprovado pelo dono em 23/11/2026): evento de formação (`evento_de_formacao`) leva o Nº da
        formação, só o número de 1 a 999, guardado só com algarismos ("3º" vira "3").

        Vale no estado final do evento (o tipo e o número que chegam, senão os gravados), ao criar e ao editar
        evento que ainda não terminou: a tela de edição manda todos os campos em todo salvamento. Evento que já
        terminou não vai ao Google e edita sem o número. Tipo que não é de formação segue com o campo livre."""
        tipo = attrs.get("tipo_evento", getattr(instance, "tipo_evento", None))
        if not eh_tipo_de_formacao(getattr(tipo, "nome", None)):
            return
        numero = numero_da_formacao(attrs["encontro"] if "encontro" in attrs else getattr(instance, "encontro", None))
        if numero is not None:
            if "encontro" in attrs:
                attrs["encontro"] = numero
            return
        if instance is None or fim is None or fim >= timezone.now():
            raise serializers.ValidationError({"encontro": [MSG_NUMERO_DA_FORMACAO]})

    def _conferir_projetos(self, attrs: dict[str, Any], instance: Any) -> tuple[Any, Any, Any]:
        """Evento de mais de um projeto (#2036 e VIR-17; decisões do dono de 08/11, 23/11 e 02/12/2026): os
        projetos finais, conferidos, na ordem das vagas.

        - Trocar a ordem das vagas não muda nada: o conjunto é o mesmo, e a ordem gravada fica (sem `changed_fields`
          falso, que impediria quem salvou de decidir, PA-02, nem reaprovação, PA-04).
        - Quando o valor de alguma vaga muda, o grupo passa pela regra (`grupo_de_projetos_invalido`: o mesmo
          projeto, gerência vazia, outra gerência ou outro fluxo), e o 2º não fica sem o 1º. O par (1º e 2º) é
          conferido primeiro, com erro em `projeto_2`; com o par válido, o erro do grupo vai em `projeto_3` quando o
          3º veio no payload e mudou, senão em `projeto_2`. Vale também para quem é isento da compra.
        - Com o grupo válido, os projetos têm de formar um combo da lista (`combo_nao_permitido`, VIR-17 F): no
          máximo dois, e o par só nos combos. O erro vai em `projeto_3` quando há o 3º, senão em `projeto_2`. O
          evento antigo com par fora da lista segue editável enquanto o conjunto não muda.
        - O 3º não fica sem o 2º (erro em `projeto_2`): tirar o 2º com o 3º gravado dá 400, e não o 500 da
          constraint `solicitacao_projeto_3_valido`. A API é explícita: o cliente manda as duas vagas.
        """
        projetos = tuple(attrs.get(vaga, getattr(instance, vaga, None)) for vaga in VAGAS)
        projeto, projeto_2, projeto_3 = projetos
        if projeto_3 is not None and projeto_2 is None:
            raise serializers.ValidationError({"projeto_2": MSG_TERCEIRO_SEM_SEGUNDO})
        ids = tuple(getattr(p, "pk", None) for p in projetos)
        gravados = tuple(getattr(instance, f"{vaga}_id", None) for vaga in VAGAS)
        if instance is not None and ids != gravados and Counter(ids) == Counter(gravados):
            for vaga in VAGAS:
                attrs[vaga] = getattr(instance, vaga)
            return instance.projeto, instance.projeto_2, instance.projeto_3
        if ids != gravados and projeto_2 is not None:
            # O par (1º e 2º) primeiro: o defeito nele é do 2º, mesmo com o 3º no payload.
            motivo = MSG_SEGUNDO_SEM_PRIMEIRO if projeto is None else grupo_de_projetos_invalido(projeto, projeto_2)
            if motivo:
                raise serializers.ValidationError({"projeto_2": motivo})
            motivo = grupo_de_projetos_invalido(projeto, projeto_2, projeto_3) if projeto_3 is not None else None
            if motivo:
                campo = "projeto_3" if "projeto_3" in attrs and ids[2] != gravados[2] else "projeto_2"
                raise serializers.ValidationError({campo: motivo})
            motivo = combo_nao_permitido(*(p for p in projetos if p is not None))
            if motivo:
                raise serializers.ValidationError({"projeto_3" if projeto_3 is not None else "projeto_2": motivo})
        return projeto, projeto_2, projeto_3


# ================================================================
# Issue #98 - Event Detail with AuditLog Timeline
# ================================================================


class AuditLogTimelineSerializer(serializers.ModelSerializer):
    """
    Serializer para AuditLog na timeline de eventos.

    Expõe apenas campos relevantes para exibição no Drawer:
    - id, action, details, created_at
    - usuario (nome completo ou "Sistema")

    Usado em EventDetailSerializer para timeline.
    """

    usuario_nome = serializers.SerializerMethodField()

    class Meta:
        model = AuditLog
        fields = [
            "id",
            "action",
            "usuario_nome",
            "details",
            "created_at",
        ]
        read_only_fields = fields

    def get_usuario_nome(self, obj: AuditLog) -> str:
        """Retorna nome do usuário ou 'Sistema' se null."""
        return str(obj.usuario) if obj.usuario else "Sistema"

    def to_representation(self, instance: AuditLog) -> dict[str, Any]:
        # S5: quem vê a timeline não administra contas; o `error` de linha antiga levava o login (CPF).
        data = cast(dict[str, Any], super().to_representation(instance))
        data["details"] = redact_cpf_deep(data["details"])
        return data


class EventDetailSerializer(serializers.ModelSerializer):
    """
    Serializer para detalhes completos de um evento GCal (Issue #98).

    Campos expostos:
    - Dados do evento: id, municipio_nome, projeto_nome, tipo_evento_nome,
      inicio, fim, usuario_nome, coordenador_nome, fluxo (nomes; nunca o login, que é o CPF)
    - Dados GCal: gcal_status, external_event_id, gcal_last_sync_at,
      gcal_last_error, meet_link, cancelado_na_agenda, updated_at
    - participations: Lista de participantes (read-only)
    - timeline: Últimos 20 AuditLog relacionados (actions GCal), ordenado desc

    Note: gcal_payload_hash removed (internal implementation detail)

    Permissions: CanUseGcal (policy `use_gcal`)
    Endpoint: GET /api/gcal/dashboard/events/{id}/detail/
    """

    # Eventos sem projeto (17/12/2026): o setor do evento (nulo no evento com projeto), como na lista e em Meus Eventos.
    gerencia_nome = serializers.CharField(source="gerencia.rotulo", read_only=True, allow_null=True)

    # Campos legíveis (nomes em vez de IDs). `projeto_nome`: o rótulo "A / B" do evento de dois projetos.
    municipio_nome = serializers.CharField(source="municipio.nome", read_only=True)
    projeto_nome = serializers.SerializerMethodField()
    tipo_evento_nome = serializers.CharField(source="tipo_evento.nome", read_only=True)
    usuario_nome = serializers.SerializerMethodField()
    coordenador_nome = serializers.SerializerMethodField()
    fluxo = serializers.SerializerMethodField()

    # Participations (aninhado)
    participations = ParticipationNestedSerializer(many=True, read_only=True)

    # Timeline de AuditLog (últimos 20, ordenado desc)
    timeline = serializers.SerializerMethodField()

    class Meta:
        model = Solicitacao
        fields = [
            "id",
            "municipio_nome",
            "projeto_nome",
            "gerencia_nome",
            "tipo_evento_nome",
            "inicio",
            "fim",
            "usuario_nome",
            "coordenador_nome",
            "fluxo",
            "gcal_status",
            "external_event_id",
            "gcal_last_sync_at",
            "gcal_last_error",
            "meet_link",
            # gcal_payload_hash removed: internal implementation detail
            "cancelado_na_agenda",  # CON-08: a tela não diz "Publicado" nem oferece Atualizar e Reenviar
            "updated_at",
            "participations",
            "timeline",
        ]
        read_only_fields = fields

    def get_projeto_nome(self, obj: Solicitacao) -> str | None:
        return rotulo_dos_projetos(obj)

    def get_usuario_nome(self, obj: Solicitacao) -> str | None:
        """Nome de quem criou a solicitação (ou "Usuario #id")."""
        usuario = cast("Usuario | None", obj.usuario)
        return str(usuario) if usuario else None

    def get_coordenador_nome(self, obj: Solicitacao) -> str | None:
        """Nome do coordenador (ou de quem criou, se o coordenador é nulo)."""
        user = cast("Usuario | None", obj.coordenador or obj.usuario)
        return str(user) if user else None

    def get_fluxo(self, obj: Solicitacao) -> str:
        """Retorna fluxo do projeto (SUPER ou NAO_SUPER)."""
        return obj.projeto.fluxo if obj.projeto else "NAO_SUPER"

    def get_timeline(self, obj: Solicitacao) -> list[dict[str, Any]]:
        """
        Retorna últimos 20 AuditLog relacionados ao evento.

        Filtro por actions GCal relevantes:
        - PUBLISH_GCAL_REQUESTED
        - PUBLISH_GCAL
        - PUBLISH_GCAL_ERROR (inclusive o da nova tentativa automática, operation=retry)
        - GCAL_RETRY_SUCCESS (a nova tentativa automática concluída: publicou, apagou ou não mudou nada)
        - CANCEL_GCAL
        - CANCEL_GCAL_REQUESTED
        - CANCELAR_NA_AGENDA_REQUESTED / CANCELAR_NA_AGENDA (CON-08: título marcado com "(CANCELADO) ")
        - RESYNC_GCAL_REQUESTED
        - GOOGLE_CONNECT
        - GOOGLE_DISCONNECT
        - GOOGLE_REFRESH_TOKEN
        - GCAL_COPIA_GOOGLE (horário ou cancelamento copiado do Google)

        Ordenado por created_at desc (mais recentes primeiro).
        Limite: 20 registros.
        """
        # Ações GCal relevantes para timeline
        gcal_actions = [
            "PUBLISH_GCAL_REQUESTED",
            "PUBLISH_GCAL",
            "PUBLISH_GCAL_ERROR",
            "GCAL_RETRY_SUCCESS",
            "CANCEL_GCAL",
            "CANCEL_GCAL_REQUESTED",
            "CANCELAR_NA_AGENDA_REQUESTED",
            "CANCELAR_NA_AGENDA",
            "RESYNC_GCAL_REQUESTED",
            "GOOGLE_CONNECT",
            "GOOGLE_DISCONNECT",
            "GOOGLE_REFRESH_TOKEN",
            "GCAL_COPIA_GOOGLE",
        ]

        # Buscar logs relacionados ao evento (via details.solicitacao_id ou model_name)
        logs = (
            AuditLog.objects.filter(action__in=gcal_actions, details__solicitacao_id=obj.id)
            .select_related("usuario")
            .order_by("-created_at")[:20]
        )

        # Serializar — `.data` em DRF retorna ReturnList | ReturnDict | Any;
        # com many=True é sempre ReturnList (subclasse de list).
        return cast(list[dict[str, Any]], AuditLogTimelineSerializer(logs, many=True).data)
