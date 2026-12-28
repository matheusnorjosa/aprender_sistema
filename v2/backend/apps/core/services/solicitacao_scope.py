"""
M10-01 (#1623) — SSOT de escopo ator×gerência para Solicitacao.

Antes, quem tinha as caps `approve_solicitation` / `approve_solicitation_batch`
(concedidas ao grupo FUNÇÃO "Gerente" inteiro, não só ao aprovador composto)
via/editava/excluía solicitações de QUALQUER gerência — alcance nacional sem
escopo. Um Gerente pedagógico (não-Superintendência) não consegue aprovar (isso
exige o composite), mas conseguia ler/editar/excluir tudo. Desde o PR 8 (15/10/2026) a
gestora é o papel GERENTE vigente em gerência ativa (`_e_gestora`), não o grupo nem a
capacidade `approve_solicitation_batch` (apagada na migration 0125).

Regra:
- GLOBAL (vê tudo): superuser, Controle (`operate_preagenda`), DAT
  (`manage_admin_registries`) e quem aprova (`access_solicitation_approvals` =
  `solicitation_approval_basis`: gerente da Superintendência por vínculo ou a capacidade
  `approve_solicitation`, que o DAT e o Controle têm pelo pacote).
- GESTORA não-global (papel GERENTE vigente, `_e_gestora`): as gerências onde ela é GERENTE (PR 9; C9
  da auditoria) + as próprias.
- APOIO (`publish_setor_solicitacao`): as aprovadas das gerências onde é APOIO + as próprias (soma-se
  ao alcance da gestora, se ela também for GERENTE em outra gerência). Sem a permissão de publicar, só as
  próprias. Não edita a de outra pessoa; exclui só a que já está no Google (decisão do dono, 27/10:
  `EscritaEmSolicitacao.apoio_pode_excluir_do_google`).
- DEMAIS (Coordenador etc.): apenas as próprias.
- PRÓPRIAS (`q_das_proprias`): as que criou e, com a capacidade de editar, aquelas em que é o coordenador
  responsável (FK `coordenador`) e COORDENADOR vigente na gerência do projeto (decisão de Matheus,
  14/12/2026). Os demais coordenadores não contam.

"Meus Eventos" (`scope_meus_eventos`, 14/12/2026) é outra lista, sem a visão global: as próprias
(`q_das_proprias`), o aprovado em que a pessoa é nomeada responsável sem poder de coordenar a gerência, o
aprovado em que participa, tudo da gerência onde é GERENTE e o aprovado da gerência onde é APOIO, com ou sem
`publish_setor_solicitacao`. Essa diferença do APOIO é deliberada: `scope_solicitacoes` é o escopo de toda a
API de solicitações e segue pedindo a permissão.

PR 9 (16/10/2026): o alcance é a gerência do PROJETO (`projeto.gerencia_id`), nunca o texto do setor
(o lint V006 proíbe o setor nos arquivos de escopo). Eventos sem projeto (17/12/2026): o evento sem projeto tem o setor
próprio (`Solicitacao.gerencia`), e o alcance é o mesmo, lido por `q_gerencia_do_evento_in` e `gerencia_do_evento_id`
(`services/evento_sem_projeto`): quem criou, o global, a gestora e a Apoio do setor; a coordenadora de outro setor não vê. Cada superfície conta só o papel vigente certo em
gerência ativa (`EquipeGerencia.gerencias_com_papel`); a falta de dado nega (fail-closed).

Virada de ano (PR 2): `scope_solicitacoes` e `scope_meus_eventos` aplicam por dentro o `q_visivel_solicitacao`
(`services/visibilidade_ano.py`): quem não é do histórico (só o superusuário e o DAT são, com a chave de reserva ligada; o Controle não) vê só o ano
vigente e os seguintes (e o anterior até a data de corte). É um AND com o escopo do papel: o ano só tira, nunca dá
alcance, e vale também para as próprias e para o ramo global. Desligada, nada muda.

Consumido tanto pelo `get_queryset` do `SolicitacaoViewSet` quanto pelo
`IsOwnerOrPrivileged.has_object_permission` (mesma semântica em list e em objeto;
fora do escopo → 404, não distinguível de inexistente).

Exceção (regra do dono, 30/09): a aprovadora por vínculo (GERENTE em g1) é global para VER, mas só
escreve no alcance dela (`projeto_fora_do_alcance_da_restrita`): fluxo SUPER da Superintendência +
gerências de outro vínculo de GERENTE dela. Cria e move só para projeto desse alcance; edita e exclui
nele e nas próprias. Fora disso o objeto aparece e a escrita dá 403/400.
"""

# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportMissingTypeArgument=false

from __future__ import annotations

from collections.abc import Sequence
from functools import cached_property
from typing import Any

from django.db.models import Exists, OuterRef, Q, QuerySet, TextField
from django.db.models.fields.json import KeyTextTransform, KeyTransform
from django.db.models.functions import Cast, Coalesce
from django.utils.dateparse import parse_datetime

from apps.core.models import AuditLog, EquipeGerencia, Participation, Solicitacao
from apps.core.rbac.helpers import GERENCIA_APROVADORA_NOME
from apps.core.rbac.policies import (
    ESCOPO_SUPERINTENDENCIA_PROJETO_Q,
    aprovadora_restrita_a_superintendencia,
    projeto_no_escopo_da_superintendencia,
    user_has_policy,
)
from apps.core.rbac_helpers import user_has_any_perm
from apps.core.services.evento_sem_projeto import CAPACIDADE as CAPACIDADE_SEM_PROJETO
from apps.core.services.evento_sem_projeto import gerencia_do_evento_id, q_gerencia_do_evento_in, sem_projeto
from apps.core.services.rbac_permissions import gerencias_com_capacidade, get_user_functional_permissions
from apps.core.services.solicitacao_exclusao import esta_no_google
from apps.core.services.trilha_agenda import filtrar_linhas_da_agenda, filtrar_linhas_do_dat
from apps.core.services.visibilidade_ano import (
    historico_so_leitura_em_lote,
    q_visivel_solicitacao,
    ve_historico,
)

# `approve_solicitation` vem do pacote do DAT (PR 10) e do Controle (PR 11); nenhum grupo a tem —
# visão global legítima de quem aprova qualquer evento. `operate_preagenda`=Controle,
# `manage_admin_registries`=DAT. A gestora por gerência é o papel (`_e_gestora`).
_GLOBAL_CAPS = ("operate_preagenda", "manage_admin_registries", "approve_solicitation")

# Quem a tem e é o coordenador responsável trata o evento como próprio, mesmo criado por outra pessoa.
_EDITAR = "edit_solicitation_as_owner_or_privileged"


def _gerencias_de_coordenacao(user: Any) -> set[int]:
    """Gerências onde `user` é COORDENADOR vigente em gerência ativa: só nelas o nome de responsável dá poder.

    Quem cria com alcance global nomeia qualquer pessoa; o nome é aceito, o acesso não vem junto.
    """
    return EquipeGerencia.gerencias_com_papel(user, {"COORDENADOR"})


def q_das_proprias(user: Any) -> Q:
    """As solicitações de `user`: as que criou e, com a capacidade de editar, aquelas em que é o responsável
    e o projeto é de uma gerência que ele coordena."""
    filtro = Q(usuario=user)
    if user_has_any_perm(user, _EDITAR):
        filtro |= Q(coordenador=user) & q_gerencia_do_evento_in(_gerencias_de_coordenacao(user))
    return filtro


def user_is_solicitacao_global(user: Any) -> bool:
    """Autoridade que legitimamente enxerga TODAS as solicitações."""
    if not user or not getattr(user, "is_authenticated", False):
        return False
    if getattr(user, "is_superuser", False):
        return True
    if user_has_any_perm(user, *_GLOBAL_CAPS):
        return True
    # Quem aprova (`solicitation_approval_basis`): inclui a gerente da Superintendência por vínculo.
    return user_has_policy(user, "access_solicitation_approvals")


def tem_capacidade_global(user: Any) -> bool:
    """Controle, DAT ou Superintendência (`_GLOBAL_CAPS`; superusuário incluso): alcance de todas as gerências."""
    return user_has_any_perm(user, *_GLOBAL_CAPS)


def _gerencias_da_gestora(user: Any) -> set[int]:
    """Gerências onde `user` é GERENTE vigente em gerência ativa: o alcance da gestora (PR 8 e PR 9, C9)."""
    if not user or not getattr(user, "is_authenticated", False):
        return set()
    return EquipeGerencia.gerencias_com_papel(user, _PAPEIS_DE_GESTAO)


def _e_gestora(user: Any) -> bool:
    """Gestora de solicitação da gerência (PR 8): papel GERENTE vigente em gerência ativa."""
    return bool(_gerencias_da_gestora(user))


def _ids_dos_apagados_do_corrente(user: Any) -> list[str]:
    """Os ids (texto) dos eventos JÁ APAGADOS que eram do ano corrente para `user`, lidos do retrato da exclusão.

    O evento apagado não existe mais para o filtro de ano: só o `solicitacao_data` da linha DELETE guarda a data dele.
    Retrato sem data legível, ou com uma data que não existe (`2027-13-45`), não prova que o evento era corrente: fica de
    fora (a falta de dado nega) e não derruba a trilha. O que depende de `user` (interruptor, ano, carência, capacidade) é
    lido uma vez, antes do laço: o laço só compara datas, e o custo não cresce com as linhas de exclusão.
    """
    so_leitura = historico_so_leitura_em_lote(user)
    ids: list[str] = []
    for retrato in AuditLog.objects.filter(model_name="Solicitacao", action=AuditLog.Action.DELETE).values_list(
        "details__solicitacao_data", flat=True
    ):
        if not isinstance(retrato, dict) or retrato.get("id") is None:
            continue
        try:
            inicio = parse_datetime(str(retrato.get("inicio") or ""))
            fim = parse_datetime(str(retrato.get("fim") or ""))
        except ValueError:
            continue
        if inicio is not None and not so_leitura(inicio, fim):
            ids.append(str(retrato["id"]))
    return ids


def scope_auditoria(qs: QuerySet[AuditLog], user: Any) -> QuerySet[AuditLog]:
    """A trilha de auditoria sem as linhas dos eventos de HISTÓRICO, para quem não é do histórico (virada de ano).

    A linha de evento (`model_name="Solicitacao"`) carrega a justificativa de quem decidiu e, na exclusão, o retrato do
    evento. O evento dela é o `details.solicitacao_id` (ou o `id` do retrato da exclusão). Fica a linha cujo evento: existe e
    `user` o vê (o mesmo `q_visivel_solicitacao`), ou já foi apagado e era do ano corrente (o retrato da exclusão). Linha de
    evento que não se liga a um desses (de histórico, sem id, ou de evento que não se acha) some: a falta de dado nega. As
    linhas de bloqueio e de deslocamento (PR 3) saem pela janela do retrato, comparada no banco (`trilha_agenda`). As de compra,
    registro, cadastro, ação e plano (PR 5a) e as de ciclo, instância de ação, demanda e encaminhamento (PR 5b) saem pelo ano do retrato e da
    linha viva (`trilha_agenda.filtrar_linhas_do_dat`). Nenhum modelo com ano fica fora (`TRILHA_DOS_OUTROS_MODELOS_PENDENTE`, em
    `scripts/check_visibilidade_ano.py`, está vazia); as linhas de modelo sem ano (`CategoriaDemanda`, por exemplo) ficam como sempre.
    O painel de qualidade (`quality_metrics`) também passa por aqui. Quem é do histórico (o superusuário e o DAT, com a chave de
    reserva ligada) e o interruptor desligado recebem a trilha inteira.
    """
    if ve_historico(user):
        return qs
    id_do_evento = Coalesce(
        KeyTextTransform("solicitacao_id", "details"),
        KeyTextTransform("id", KeyTransform("solicitacao_data", "details")),
    )
    visiveis = Solicitacao.objects.filter(q_visivel_solicitacao(user)).annotate(chave=Cast("pk", TextField()))
    do_corrente = Q(evento_alvo__in=visiveis.values("chave")) | Q(evento_alvo__in=_ids_dos_apagados_do_corrente(user))
    do_evento = qs.annotate(evento_alvo=id_do_evento).filter(~Q(model_name="Solicitacao") | do_corrente)
    # PR 3: bloqueio e deslocamento pela janela do retrato, comparada no banco (nenhuma linha vai para o Python).
    # PR 5a: compra, registro, cadastro, ação e plano pelo ano do retrato e da linha viva, também no banco.
    return filtrar_linhas_do_dat(filtrar_linhas_da_agenda(do_evento, user), user)


def scope_solicitacoes(qs: QuerySet, user: Any) -> QuerySet:
    """Restringe `qs` ao escopo do `user` (ver regra no módulo) e, com a virada de ano ligada, ao ano que ele vê.

    O filtro de ano vem ANTES e vale também para o ramo global (que devolvia `qs` inteiro) e para as próprias: o autor
    do evento de 2026 também deixa de vê-lo. É um AND: o ano só tira, nunca dá alcance. Desligada, o `Q` casa tudo e a
    consulta não ganha `WHERE`.
    """
    qs = qs.filter(q_visivel_solicitacao(user))
    if user_is_solicitacao_global(user):
        return qs
    filtro = q_das_proprias(user)
    gestora = _gerencias_da_gestora(user)
    if gestora:
        filtro |= q_gerencia_do_evento_in(gestora)
    # #1656 Feature 2: Apoio de Coordenação com `publish_setor_solicitacao` enxerga
    # (para publicar/preview/resync/cancel) as solicitações APROVADAS das gerências onde é APOIO,
    # além das suas (estas em qualquer status, pois é dona). O ramo filtra `status="aprovado"` para
    # não expor PII de eventos pendentes/reprovados de terceiros (exceto na Grade Mensal da Superintendência, onde a
    # equipe com acesso vê o pendente SUPER, por decisão do Projeto de 17/12/2026). PR 9: a gerência do evento é
    # `projeto.gerencia_id` (antes era o texto do setor do projeto). Soma-se ao da gestora (GERENTE
    # em A e APOIO em B publica em B). Tier de LEITURA apenas: `user_can_access_solicitacao` (edição)
    # NÃO muda. A guarda fica AQUI de propósito: este é o escopo de toda a API de solicitações (lista,
    # detalhe, busca nas observações); a lista "Meus Eventos" (`scope_meus_eventos`) mostra o aprovado do
    # setor à Apoio sem ela, e isso não abre a leitura completa.
    if user_has_any_perm(user, "publish_setor_solicitacao"):
        apoio = _gerencias_de_apoio(user)
        if apoio:
            filtro |= q_gerencia_do_evento_in(apoio) & Q(status="aprovado")
    return qs.filter(filtro)


# Papéis de participação que põem o evento em "Meus Eventos" (05/11/2026). COORDENADOR não entra: a
# responsável é a FK `coordenador`, e quem só cadastrou para outra pessoa não participa.
_PAPEIS_DE_PARTICIPANTE = (
    Participation.Role.FORMADOR,
    Participation.Role.COORD_ACOMPANHA,
    Participation.Role.CONVIDADO,
)


def scope_meus_eventos(qs: QuerySet, user: Any) -> QuerySet:
    """A lista "Meus Eventos" (14/12/2026), anotada com `participa`, sem repetir evento.

    Não passa por `user_is_solicitacao_global`: superusuário, Controle e DAT veem aqui só o que é deles
    ou o que um vínculo de GERENTE ou APOIO alcança.
    """
    participacao = Participation.objects.filter(
        solicitacao=OuterRef("pk"), usuario=user, role__in=_PAPEIS_DE_PARTICIPANTE
    )
    # GERENTE é o ramo de `scope_solicitacoes`; o de APOIO é o mesmo, sem a guarda de `publish_setor_solicitacao`.
    # Nomeado responsável sem poder (sem vínculo de COORDENADOR vigente na gerência do projeto, ou sem a capacidade
    # de editar) só vê o APROVADO: o pendente e o reprovado são de quem tem a gerência (exceto na Grade Mensal da
    # Superintendência, onde a equipe com acesso vê o pendente SUPER, por decisão do Projeto de 17/12/2026).
    # Virada de ano: o ano que a pessoa vê soma-se (AND) ao escopo, também nas próprias e no que ela só participa.
    return (
        qs.filter(q_visivel_solicitacao(user))
        .annotate(participa=Exists(participacao))
        .filter(
            q_das_proprias(user)
            | Q(coordenador=user, status="aprovado")
            | Q(participa=True, status="aprovado")
            | q_gerencia_do_evento_in(_gerencias_da_gestora(user))
            | (q_gerencia_do_evento_in(_gerencias_de_apoio(user)) & Q(status="aprovado"))
        )
    )


def _gerencias_de_apoio(user: Any) -> set[int]:
    """Gerências onde `user` é APOIO vigente em gerência ativa: o alcance de publicação no Google (PR 9)."""
    return EquipeGerencia.gerencias_com_papel(user, {"APOIO"})


def restrita_ao_escopo_da_superintendencia(user: Any) -> bool:
    """Regra do dono (30/09): cria, edita e exclui solicitação só no escopo da Superintendência?

    É a aprovadora por vínculo (`aprovadora_restrita_a_superintendencia`) cujo alcance global vem
    SÓ da policy de aprovação. Global por outra base (Controle, DAT, `approve_solicitation`) segue
    global: o vínculo em g1 não tira o que outra base dá.
    """
    return aprovadora_restrita_a_superintendencia(user) and not tem_capacidade_global(user)


# Papéis que dão o tier do 2º vínculo da restrita: só GERENTE. Coordenadora ou apoio comum não mexe
# em solicitação alheia da gerência; as próprias dela seguem pelo caminho de dona.
_PAPEIS_DE_GESTAO = ("GERENTE",)


def _gerencias_de_gestor_sem_g1(user: Any) -> set[int]:
    """Tier de gestor da restrita: gerências dos OUTROS vínculos de GERENTE dela (`_PAPEIS_DE_GESTAO`;
    g1 fora, senão o NAO_SUPER de g1 voltaria ao alcance). Vazio se ela não é gestora (`_e_gestora`)."""
    if not _e_gestora(user):
        return set()
    return set(
        EquipeGerencia.vigentes_com_escopo_em()
        .filter(usuario=user, papel__in=_PAPEIS_DE_GESTAO)
        .exclude(gerencia__nome=GERENCIA_APROVADORA_NOME)
        .values_list("gerencia_id", flat=True)
    )


def projeto_fora_do_alcance_da_restrita(user: Any, projeto: Any) -> bool:
    """True sse `user` é restrita ao escopo da Superintendência e `projeto` está fora do alcance dela.

    Alcance = projeto do fluxo SUPER de g1, ou projeto de outra gerência onde ela tem vínculo de
    GERENTE (COORDENADOR, APOIO e FORMADOR não contam). Projeto None → fora (fail-closed). Usado para
    editar/excluir (objeto) e para criar ou mover solicitação (write-path).
    """
    return EscritaEmSolicitacao(user).fora_do_alcance_da_restrita(projeto)


def user_can_access_solicitacao(user: Any, obj: Any) -> bool:
    """True sse `user` pode editar/excluir a Solicitacao `obj` (mesma regra do queryset, salvo a
    aprovadora restrita: vê tudo, mas só escreve nas próprias e no alcance dela)."""
    return EscritaEmSolicitacao(user).no_escopo(obj)


class EscritaEmSolicitacao:
    """A regra de objeto de quem escreve (edita ou exclui) numa solicitação, com os fatos de `user`
    lidos uma vez.

    Cada fato é uma consulta preguiçosa (`cached_property`): para um objeto, o custo é o de antes; a
    lista reusa a mesma instância na página inteira (campo `pode_excluir`), e a consulta sai uma vez por
    request. Quem edita e quem exclui (`IsOwnerOrPrivileged`, `PodeExcluirSolicitacao`) leem daqui.
    """

    def __init__(self, user: Any) -> None:
        self.user = user

    @cached_property
    def capacidades(self) -> set[str]:
        return get_user_functional_permissions(self.user)

    @cached_property
    def restrita(self) -> bool:
        return restrita_ao_escopo_da_superintendencia(self.user)

    @cached_property
    def _global(self) -> bool:
        return user_is_solicitacao_global(self.user)

    @cached_property
    def _gerencias_da_gestora(self) -> set[int]:
        return _gerencias_da_gestora(self.user)

    @cached_property
    def _gerencias_de_gestor_sem_g1(self) -> set[int]:
        return _gerencias_de_gestor_sem_g1(self.user)

    @cached_property
    def _gerencias_de_coordenacao(self) -> set[int]:
        return _gerencias_de_coordenacao(self.user)

    @cached_property
    def _gerencias_de_apoio(self) -> set[int]:
        if not user_has_any_perm(self.user, "publish_setor_solicitacao"):
            return set()
        return _gerencias_de_apoio(self.user)

    def fora_do_alcance_da_restrita(self, projeto: Any) -> bool:
        """`projeto_fora_do_alcance_da_restrita`."""
        if not self.restrita:
            return False
        if projeto_no_escopo_da_superintendencia(projeto):
            return False
        gerencia_id = getattr(projeto, "gerencia_id", None)
        return gerencia_id is None or gerencia_id not in self._gerencias_de_gestor_sem_g1

    def fora_do_alcance_da_restrita_do_evento(self, obj: Any) -> bool:
        """`fora_do_alcance_da_restrita` do evento. O evento sem projeto (17/12/2026) não tem fluxo: vale o setor dele
        entre os outros vínculos de GERENTE dela (fail-closed, como o projeto sem gerência)."""
        if sem_projeto(obj):
            return self.restrita and obj.gerencia_id not in self._gerencias_de_gestor_sem_g1
        return self.fora_do_alcance_da_restrita(getattr(obj, "projeto", None))

    def no_escopo(self, obj: Any) -> bool:
        """`user_can_access_solicitacao`."""
        user = self.user
        if not user or not getattr(user, "is_authenticated", False):
            return False
        if getattr(obj, "usuario_id", None) == getattr(user, "id", None):
            return True
        gerencia_id = gerencia_do_evento_id(obj)
        if (
            getattr(obj, "coordenador_id", None) == user.id
            and gerencia_id in self._gerencias_de_coordenacao
            and _EDITAR in self.capacidades
        ):
            return True
        if self._global:
            return not self.fora_do_alcance_da_restrita_do_evento(obj)
        return gerencia_id is not None and gerencia_id in self._gerencias_da_gestora

    def apoio_pode_excluir_do_google(self, obj: Any) -> bool:
        """A Apoio exclui o evento de outra pessoa que já está no Google (decisão do dono, 27/10/2026).

        Só quando (a) o projeto é de uma gerência onde ela é APOIO vigente (com `publish_setor_solicitacao`,
        o mesmo alcance de quem tira do Google), (b) o evento está no Google (`esta_no_google`) e (c) não
        é `publicado_fora_do_sistema`, e (d) está `aprovado`. Pedido fora do Google ou não aprovado (ex.: SUPER
        pendente esperando a gerente) continua fora; editar não muda. As recusas do `perform_destroy` valem por cima.
        """
        user = self.user
        if not user or not getattr(user, "is_authenticated", False):
            return False
        if getattr(obj, "publicado_fora_do_sistema", False) or not esta_no_google(obj):
            return False
        # Só o aprovado: quem é global para ver e também é Apoio (a aprovadora da Superintendência)
        # passaria só por aqui num pendente com Event ID adotado.
        if getattr(obj, "status", None) != "aprovado":
            return False
        gerencia_id = gerencia_do_evento_id(obj)
        return gerencia_id is not None and gerencia_id in self._gerencias_de_apoio


def can_publish_solicitacao(user: Any, obj: Any) -> bool:
    """True sse `user` pode publicar/prever/resincronizar/tirar do Google/cancelar na agenda o evento GCal `obj`.

    Guarda de OBJETO das 5 @actions GCal (#1656 Feature 2; `cancelar-na-agenda` desde o CON-08). Separa
    "publicabilidade" de "visibilidade": o `scope_solicitacoes` deixa a Apoio VER as próprias (qualquer
    status) + as APROVADAS da gerência; mas PUBLICAR exige que o evento seja de uma gerência
    onde ela é APOIO, inclusive o próprio.

    - Global (`use_gcal`: superuser / Controle / Superintendência) → qualquer evento.
      ⚑ É o `use_gcal`, NÃO `user_is_solicitacao_global`: este inclui a DAT para VER tudo,
      e uma pessoa da DAT que também fosse Apoio publicaria evento de qualquer gerência.
    - `publish_setor_solicitacao` (Apoio) → só evento cujo setor (`projeto.gerencia_id`, ou o setor próprio do evento
      sem projeto, 17/12/2026) está entre as gerências onde ela é APOIO vigente (PR 9). Sem setor → False
      (fail-closed). A trava A7 (publicar só no tipo Apoio) segue.
    - Quem CRIOU o evento sem projeto (decisão do Projeto, 17/12/2026, só para este evento): publica o próprio, no
      setor onde a função dela ainda tem a capacidade de criar. É autoria mais capacidade, nunca
      `publish_setor_solicitacao`: o evento COM projeto, o legado e o evento sem projeto de outra pessoa seguem fechados.
    """
    is_global, gerencias, criadora = _publish_tier(user)
    if is_global:
        return True
    if sem_projeto(obj) and obj.usuario_id == user.pk and obj.gerencia_id in criadora:
        return True
    gerencia_id = gerencia_do_evento_id(obj)
    return gerencia_id is not None and gerencia_id in gerencias


def _publish_tier(user: Any) -> tuple[bool, frozenset[int], frozenset[int]]:
    """(global?, gerências de APOIO, setores onde cria evento sem projeto) de quem publica no GCal: SSOT da guarda de
    objeto e da lista.

    `can_publish_solicitacao` (objeto) e `scope_publishable_solicitacoes` (lista) leem
    daqui, então a lista nunca mostra evento que as 5 ações recusariam. O 3º item só vale para o PRÓPRIO evento sem
    projeto; para o global ele vem vazio, que já publica tudo.
    """
    if not user or not getattr(user, "is_authenticated", False):
        return False, frozenset(), frozenset()
    if user_has_policy(user, "use_gcal"):
        return True, frozenset(), frozenset()
    apoio = (
        frozenset(_gerencias_de_apoio(user)) if user_has_any_perm(user, "publish_setor_solicitacao") else frozenset()
    )
    # A consulta por setor só roda para quem tem a capacidade (as capacidades já vêm do cache da requisição): a lista
    # de quem não cria evento sem projeto não ganha consulta.
    criadora = (
        frozenset(gerencias_com_capacidade(user.pk, CAPACIDADE_SEM_PROJETO))
        if user_has_any_perm(user, CAPACIDADE_SEM_PROJETO)
        else frozenset()
    )
    return False, apoio, criadora


def scope_publishable_solicitacoes(qs: QuerySet, user: Any) -> QuerySet:
    """Restringe `qs` ao que `user` pode publicar no GCal (`?publishable=true`, #1656).

    Global → tudo; Apoio → eventos das gerências onde ela é APOIO vigente; quem criou evento sem projeto → os próprios,
    nos setores onde ainda cria (marca `gerencia`, nunca `projeto__isnull`); sem nenhum dos três → vazio. Mesma regra
    da guarda de objeto.
    """
    is_global, gerencias, criadora = _publish_tier(user)
    if is_global:
        return qs
    if not gerencias and not criadora:
        return qs.none()
    return qs.filter(q_gerencia_do_evento_in(gerencias) | Q(usuario=user, gerencia_id__in=criadora))


def has_publish_scope(user: Any) -> bool:
    """True sse `user` pode publicar ALGUM evento (global, APOIO vigente em alguma gerência, ou criadora de evento sem
    projeto em algum setor)."""
    is_global, gerencias, criadora = _publish_tier(user)
    return is_global or bool(gerencias) or bool(criadora)


def _gerencia_do_evento(creator: Any, projeto: Any) -> int | None:
    """Gerência do `projeto` do evento, se `creator` atua nela (papel G/C/A vigente); senão None.

    P9-5 (decisão do dono, 15/10/2026): num evento da gerência A só entram pessoas da A. Quem não atua
    na gerência do projeto (inclusive a dona de evento antigo que perdeu o papel lá) não põe ninguém.
    """
    gerencia_id = getattr(projeto, "gerencia_id", None)
    if gerencia_id is None or gerencia_id not in EquipeGerencia.gerencias_de_atuacao(creator):
        return None
    return gerencia_id


def _isento_do_escopo(creator: Any) -> bool:
    """Sem ator (chamada interna sem `request`) ou global/privilegiado: o escopo de gerência não se aplica."""
    if not creator or not getattr(creator, "is_authenticated", False):
        return True
    return user_is_solicitacao_global(creator)


def participantes_fora_da_gerencia(
    creator: Any, projeto: Any, users: Sequence[Any], papeis: frozenset[str] | None = None
) -> list[Any]:
    """Os `users` que NÃO podem entrar no evento de `projeto` criado ou editado por `creator`.

    Pode entrar quem tem vínculo vigente com escopo (papel ≠ EQUIPE; ou um dos `papeis`, se vierem) na
    gerência do projeto, desde que `creator` atue nela (`_gerencia_do_evento`). Fail-closed: projeto
    sem gerência, ou criador sem papel G/C/A lá → todos ficam fora.

    Criador global/privilegiado (`user_is_solicitacao_global`: superuser, Superintendência, Controle,
    DAT) ou ausente → isento → lista vazia.
    """
    if not users or _isento_do_escopo(creator):
        return []
    gerencia_id = _gerencia_do_evento(creator, projeto)
    if gerencia_id is None:
        return list(users)
    vinculos = EquipeGerencia.vigentes_com_escopo_em().filter(
        gerencia_id=gerencia_id, usuario_id__in=[u.id for u in users]
    )
    if papeis is not None:
        vinculos = vinculos.filter(papel__in=list(papeis))
    dentro = set(vinculos.values_list("usuario_id", flat=True))
    return [u for u in users if u.id not in dentro]


def scope_usuarios_por_gerencia(
    qs: QuerySet, user: Any, projeto: Any = None, papeis: frozenset[str] | None = None
) -> QuerySet:
    """Restringe um queryset de `Usuario` às pessoas que `user` pode pôr num evento.

    Espelho de LEITURA do `participantes_fora_da_gerencia` (write-path): alimenta o
    `/lookup/usuarios/` para o seletor da Nova Solicitação oferecer só quem o backend aceita.

    - Global/privilegiado (`user_is_solicitacao_global`) → sem filtro.
    - Com `projeto`: só a gerência do projeto, se `user` atua nela (P9-5); com `papeis`, só quem tem
      um deles NESSA gerência (o responsável é COORDENADOR da gerência do projeto, como no write-path).
    - Sem `projeto`: as gerências onde `user` tem papel G/C/A vigente.
    - Sem gerência de atuação → vazio (fail-closed).
    """
    if user_is_solicitacao_global(user):
        return qs
    if projeto is not None:
        gerencia_id = _gerencia_do_evento(user, projeto)
        gerencias = set() if gerencia_id is None else {gerencia_id}
    else:
        gerencias = EquipeGerencia.gerencias_de_atuacao(user)
    if not gerencias:
        return qs.none()
    vigentes = EquipeGerencia.vigentes_com_escopo_em().filter(gerencia_id__in=gerencias)
    if projeto is not None and papeis:
        vigentes = vigentes.filter(papel__in=list(papeis))
    return qs.filter(id__in=vigentes.values("usuario_id"))


def scope_projetos_por_gerencia(qs: QuerySet, user: Any) -> QuerySet:
    """Restringe um queryset de `Projeto` aos das gerências onde `user` tem papel G/C/A vigente.

    Alimenta o `/lookup/projetos/` da Nova Solicitação e da tela Editar.
    - Global/privilegiado (`user_is_solicitacao_global`) → sem filtro, salvo a aprovadora restrita
      (regra do dono, 30/09): só o alcance dela, o mesmo de `projeto_fora_do_alcance_da_restrita`.
    - Sem gerência de atuação → vazio; projeto sem gerência nunca entra (fail-closed).
    """
    if user_is_solicitacao_global(user):
        if restrita_ao_escopo_da_superintendencia(user):
            return qs.filter(ESCOPO_SUPERINTENDENCIA_PROJETO_Q | Q(gerencia_id__in=_gerencias_de_gestor_sem_g1(user)))
        return qs
    return qs.filter(gerencia_id__in=EquipeGerencia.gerencias_de_atuacao(user))


def projeto_fora_da_gerencia(creator: Any, projeto: Any) -> bool:
    """True sse `creator` não pode criar evento em `projeto` nem mover um evento para ele.

    Write-path do `scope_projetos_por_gerencia`. Fica fora o projeto sem gerência ou de gerência onde o
    criador não tem papel G/C/A vigente. Isentos: criador global/privilegiado, criador ausente e
    `projeto` None (o serializer cuida do obrigatório).
    """
    if projeto is None or _isento_do_escopo(creator):
        return False
    return _gerencia_do_evento(creator, projeto) is None
