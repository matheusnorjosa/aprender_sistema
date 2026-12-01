"""
Funções de cada setor (LIB-64 PR 2, ADR-020 emendado): o único lugar que grava `FuncaoSetor` e
`FuncoesSetorVersao` fora das migrações (lint V003/V004).

- `criar_funcoes_padrao`: as 5 funções padrão de uma gerência, com as capacidades do perfil (o pacote
  congelado de `rbac_pacotes` para EQUIPE e GERENTE mais os direitos do papel) e uma versão. Chamada pelo sinal
  de criação da gerência, pelos seeds e pelo ajudante de teste. Mudar o perfil depois não muda poder.
- `estado_canonico`: o retrato das funções de uma gerência, sem dado pessoal (é o que a versão guarda).
- `divergencias_de_versao`, `gerencias_sem_funcoes_padrao`, `travas_violadas`: o que `rbac_diff --auditar` e a
  auditoria diária acusam.

Não importa `apps.core.rbac`: `rbac/__init__` → `helpers` → `rbac_permissions` fecharia um ciclo de import.
"""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportAttributeAccessIssue=false
from __future__ import annotations

from typing import Any

from django.db import transaction

from apps.core.models import FuncaoSetor, FuncoesSetorVersao, Gerencia, NotificacaoInterna, PermissaoFuncional, Usuario
from apps.core.models.acoes_notificacao import (
    NivelNotificacaoChoices,
    PrioridadeNotificacaoChoices,
    TipoNotificacaoChoices,
)
from apps.core.services.rbac_pacotes import DIREITOS_PAPEL, PACOTE, PAPEIS_COM_PACOTE, TECNICAS

# Os 5 tipos (papéis do vínculo), com o nome padrão da função e a ordem na tela.
TIPOS: tuple[tuple[str, str], ...] = (
    ("GERENTE", "Gerente"),
    ("COORDENADOR", "Coordenador"),
    ("APOIO", "Apoio de Coordenação"),
    ("FORMADOR", "Formador"),
    ("EQUIPE", "Equipe administrativa"),
)
PAPEIS: tuple[str, ...] = tuple(papel for papel, _ in TIPOS)

# Trava da PA-02: aprovar só em EQUIPE e GERENTE destas gerências (pelo `nome`, que a tela não muda).
APROVAR = "approve_solicitation"
GERENCIAS_QUE_APROVAM: frozenset[str] = frozenset({"GERENCIA DAT", "CONTROLE"})


def capacidades_padrao(perfil: str, papel: str) -> frozenset[str]:
    """Capacidades da função padrão do `papel` numa gerência de `perfil`: a conta de antes do PR 2."""
    pacote = PACOTE.get(perfil, frozenset()) if papel in PAPEIS_COM_PACOTE else frozenset()
    return pacote | DIREITOS_PAPEL.get(papel, frozenset())


def estado_canonico(gerencia: Gerencia) -> dict[str, Any]:
    """As funções da gerência como JSON estável (ordem fixa, capacidades ordenadas), sem dado pessoal."""
    funcoes: list[dict[str, Any]] = []
    for funcao in (
        FuncaoSetor.objects.filter(gerencia=gerencia)
        .prefetch_related("capacidades")
        .order_by("ordem", "papel_base", "nome")
    ):
        funcoes.append(
            {
                "nome": funcao.nome,
                "papel_base": funcao.papel_base,
                "padrao": funcao.padrao,
                "ativa": funcao.ativa,
                "ordem": funcao.ordem,
                "capacidades": sorted(c.codename for c in funcao.capacidades.all()),
            }
        )
    return {"funcoes": funcoes}


def ultima_versao(gerencia: Gerencia) -> FuncoesSetorVersao | None:
    return FuncoesSetorVersao.objects.filter(gerencia=gerencia).order_by("-numero").first()


def gravar_versao_se_mudou(gerencia: Gerencia, *, origem: str, motivo: str = "", autor: Any = None) -> bool:
    """Grava a próxima versão se o estado difere da última (ou se não há versão). Devolve se gravou."""
    estado = estado_canonico(gerencia)
    ultima = ultima_versao(gerencia)
    if ultima is not None and ultima.estado == estado:
        return False
    FuncoesSetorVersao.objects.create(
        gerencia=gerencia,
        numero=(ultima.numero + 1) if ultima is not None else 1,
        estado=estado,
        autor=autor,
        motivo=motivo,
        origem=origem,
    )
    return True


@transaction.atomic
def criar_funcoes_padrao(gerencia: Gerencia, *, origem: str = FuncoesSetorVersao.Origem.CRIACAO) -> None:
    """Grava as 5 funções padrão com as capacidades do perfil de agora e a versão, se mudou.

    Capacidade que falte no banco é erro, não pula calado: a função nasceria com menos poder.
    """
    perfil = str(gerencia.perfil)
    alvo = {papel: capacidades_padrao(perfil, papel) for papel in PAPEIS}
    precisa = set().union(*alvo.values())
    perms = {p.codename: p for p in PermissaoFuncional.objects.filter(codename__in=precisa)}
    faltam = precisa - set(perms)
    if faltam:
        raise RuntimeError(f"funções do setor: capacidade(s) ausente(s) no banco: {sorted(faltam)}")
    for ordem, (papel, nome) in enumerate(TIPOS):
        funcao, _ = FuncaoSetor.objects.update_or_create(
            gerencia=gerencia, papel_base=papel, padrao=True, defaults={"nome": nome, "ativa": True, "ordem": ordem}
        )
        funcao.capacidades.set([perms[c] for c in sorted(alvo[papel])])
    gravar_versao_se_mudou(gerencia, origem=origem, motivo=f"funções padrão do perfil {perfil}")


def divergencias_de_versao() -> list[list[str]]:
    """Gerência cujas funções diferem da última versão (ou sem versão): mudança por fora."""
    saida: list[list[str]] = []
    for gerencia in Gerencia.objects.order_by("nome"):
        ultima = ultima_versao(gerencia)
        if ultima is None:
            saida.append([gerencia.nome, "sem versão"])
        elif ultima.estado != estado_canonico(gerencia):
            saida.append([gerencia.nome, f"difere da versão {ultima.numero}"])
    return saida


def notificar_superusuarios(divergencias: list[list[str]]) -> int:
    """Uma notificação interna por divergência para cada superusuário ativo (decisão do dono de 01/12/2026).

    Mesmo caminho das notificações de ações (`NotificacaoInterna`, `get_or_create`), sem canal novo. A chave é o
    título, que leva o nome interno da gerência e o tipo da divergência ("difere da versão N"): enquanto a mesma
    diferença continuar, não repete; registrada a versão nova, a próxima diferença traz outro número e avisa de
    novo. Sem dado pessoal. Devolve quantas criou.
    """
    criadas = 0
    superusuarios = list(Usuario.objects.filter(is_superuser=True, is_active=True))
    for nome, motivo in divergencias:
        titulo = f"Funções do setor mudaram por fora: {nome} ({motivo})"
        mensagem = (
            f"As funções da gerência {nome} não batem com a última versão registrada ({motivo}). "
            "Confira com rbac_diff --auditar."
        )
        for usuario in superusuarios:
            _, criada = NotificacaoInterna.objects.get_or_create(
                destinatario=usuario,
                titulo=titulo,
                defaults={
                    "mensagem": mensagem,
                    "tipo": TipoNotificacaoChoices.ESCALONAMENTO,
                    "nivel": NivelNotificacaoChoices.DAT,
                    "prioridade": PrioridadeNotificacaoChoices.ALTA,
                },
            )
            criadas += int(criada)
    return criadas


def gerencias_sem_funcoes_padrao() -> list[list[str]]:
    """Gerência sem alguma das 5 funções padrão."""
    tem: dict[int, set[str]] = {}
    for gid, papel in FuncaoSetor.objects.filter(padrao=True).values_list("gerencia_id", "papel_base"):
        tem.setdefault(gid, set()).add(papel)
    return [
        [nome, ", ".join(p for p in PAPEIS if p not in tem.get(gid, set()))]
        for gid, nome in Gerencia.objects.order_by("nome").values_list("id", "nome")
        if set(PAPEIS) - tem.get(gid, set())
    ]


def travas_violadas() -> dict[str, list[list[str]]]:
    """Capacidade técnica em função (nunca) e aprovar fora de EQUIPE/GERENTE do DAT e do Controle (PA-02)."""
    tecnica: list[list[str]] = []
    aprovar: list[list[str]] = []
    pares = FuncaoSetor.objects.filter(capacidades__codename__in=TECNICAS | {APROVAR}).values_list(
        "gerencia__nome", "papel_base", "nome", "capacidades__codename"
    )
    for gerencia_nome, papel, nome, codename in pares.order_by("gerencia__nome", "papel_base", "nome"):
        if codename in TECNICAS:
            tecnica.append([gerencia_nome, f"{nome} ({papel}): {codename}"])
        elif gerencia_nome not in GERENCIAS_QUE_APROVAM or papel not in PAPEIS_COM_PACOTE:
            aprovar.append([gerencia_nome, f"{nome} ({papel}): {codename}"])
    return {"trava_tecnica": tecnica, "trava_aprovar": aprovar}
